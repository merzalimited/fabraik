// herdr-binding.mjs: Codex bind records, job launch marks, the checks that tie a live Codex job to its binding and a bound
// job's placement in the Herdr roster. It loads
// without coordinator.mjs, so the cleanup, the guards and review read a job's binding without the whole coordinator.

import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { LAUNCH_PROGRAM, readRecord } from './board-claim.mjs';
import { coordinatorTerminals } from './herdr-roster.mjs';
import { FULL_COMMIT } from './job-cards.mjs';
import { isCanonicalLeadFolder, managedPath, readManagedRecord } from './pre-approved-run.mjs';
import { CODEX_ROOT_THREAD, LOCAL_HERDR_TERMINAL } from './runtimes.mjs';

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */

// A claim's run start, a whole-second UTC time; herdr-cleanup.mjs and scripts/pre-approved-run.mjs keep their own copies.
export const RUN_START = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// Version 2 binds an enrolled project's job launched at its home: `root` is the home, `projectRoot` the project's clone.
// Version 3 binds a standalone job, launched at its own project's root, to its workflow version; version 1 records none.
const BIND_FIELDS = new Map([
  [1, 'card,parentAddress,repositoryId,root,runStart,terminalAddress,terminalCreatedMs,threadId,version'],
  [2, 'card,parentAddress,projectRoot,repositoryId,root,runStart,spaceId,tabId,terminalAddress,terminalCreatedMs,threadId,version,workflow'],
  [3, 'card,parentAddress,repositoryId,root,runStart,terminalAddress,terminalCreatedMs,threadId,version,workflow'],
]);

// Both the host writer and the reader locate the acknowledgment from the canonical root and native address.
export function codexBindingPath(root, address, env = process.env) {
  if (process.platform !== 'linux') throw new Error('Codex bind records require Linux');
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the bind root is canonical
  if (!managedPath(root) || realpathSync(root) !== root) throw new Error('Codex bind root is not canonical');
  if (typeof address !== 'string' || !LOCAL_HERDR_TERMINAL.test(address)) throw new Error('Codex bind terminal address is not local');

  const state = env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  if (!managedPath(state)) throw new Error('Codex bind state path must be physical and absolute');
  const key = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  return join(state, 'fabraik-lead', 'codex-delivery', `bind-${key}.json`);
}

// The host acknowledgment for this canonical root and address, or an error naming the unavailable check.
export function readCodexBinding({ root, address, env = process.env }) {
  const path = codexBindingPath(root, address, env);
  const delivery = dirname(path);
  const lead = dirname(delivery);
  let binding;
  try {
    for (const folder of [lead, delivery]) {
      if (!isCanonicalLeadFolder(folder)) throw new Error(`${basename(folder)} must be an owned, physical 0700 directory`);
    }
    // Name link refusals before the checked reader independently verifies the opened file's identity and permissions.
    const entry = lstatSync(path);
    if (entry.isSymbolicLink()) throw new Error('record is a symbolic link');
    if (entry.isFile() && entry.nlink !== 1) throw new Error('record is not a single-link file');
    binding = readManagedRecord(path);
  } catch (error) {
    const cause = /** @type {Error} */ (error).message;
    throw new Error(`Codex bind record could not be read: ${cause}`);
  }
  return validateCodexBinding(binding, root, address);
}

const CODEX_BINDING_WAIT_MS = 120_000;

/** @param {{ root: string, address: string, wait: boolean, env?: NodeJS.ProcessEnv, now?: () => number, delay?: (ms: number) => Promise<void> }} options
 * @returns {Promise<CodexBinding | null>} */
export async function observeCodexBinding({ root, address, wait, env = process.env, now = () => performance.now(), delay: pause = delay }) {
  const path = codexBindingPath(root, address, env);
  const delivery = dirname(path);
  const folders = [dirname(delivery), delivery];
  const deadline = now() + CODEX_BINDING_WAIT_MS;
  for (;;) {
    if (lstatSync(path, { throwIfNoEntry: false })) return readCodexBinding({ root, address, env });
    // A missing record can still sit below an unsafe directory, which must fail before any wait.
    for (const folder of folders) {
      if (!lstatSync(folder, { throwIfNoEntry: false })) break;
      if (!isCanonicalLeadFolder(folder)) throw new Error(`${basename(folder)} must be an owned, physical 0700 directory`);
    }
    const remaining = deadline - now();
    if (!wait || remaining <= 0) return null;
    await pause(Math.min(100, remaining));
  }
}

/** @typedef {{ version: 1 | 2 | 3, root: string, repositoryId: string, card: number, runStart: string, terminalAddress: string, terminalCreatedMs: number, parentAddress: string, threadId: string, projectRoot?: string, spaceId?: string, tabId?: string, workflow?: string }} CodexBinding */

/** @returns {CodexBinding} */
export function validateCodexBinding(binding, root, address) {
  if (!binding || typeof binding !== 'object' || Object.keys(binding).sort().join(',') !== BIND_FIELDS.get(binding.version)) {
    throw new Error('Codex bind record has an invalid schema or version');
  }
  if (binding.root !== root) throw new Error('Codex bind record has a different root');
  if (binding.version === 2) {
    const { projectRoot, spaceId, tabId } = binding;
    let canonical = false;
    try {
      canonical = managedPath(projectRoot) && realpathSync.native(projectRoot) === projectRoot;
    } catch {
      // A project root that cannot be resolved is not canonical.
    }
    if (!canonical || projectRoot === root) throw new Error('Codex bind record has an invalid project root');
    if (typeof spaceId !== 'string' || !spaceId || typeof tabId !== 'string' || !tabId) {
      throw new Error('Codex bind record has an invalid project space or job tab');
    }
  }
  if (binding.version !== 1 && (typeof binding.workflow !== 'string' || !FULL_COMMIT.test(binding.workflow))) {
    throw new Error('Codex bind record has an invalid workflow commit');
  }
  if (binding.terminalAddress !== address) throw new Error('Codex bind record has a different terminal address');
  if (typeof binding.repositoryId !== 'string' || !/^[A-Za-z0-9_+/=-]+$/.test(binding.repositoryId)) {
    throw new Error('Codex bind record has an invalid repository ID');
  }
  if (!Number.isSafeInteger(binding.card) || binding.card < 1) throw new Error('Codex bind record has an invalid card');
  const run = typeof binding.runStart === 'string' && RUN_START.test(binding.runStart) ? Date.parse(binding.runStart) : NaN;
  if (!Number.isFinite(run) || new Date(run).toISOString() !== binding.runStart.replace('Z', '.000Z')) {
    throw new Error('Codex bind record has an invalid UTC run start');
  }
  if (!Number.isSafeInteger(binding.terminalCreatedMs) || binding.terminalCreatedMs < 1) {
    throw new Error('Codex bind record has an invalid terminal creation time');
  }
  if (typeof binding.parentAddress !== 'string' || !LOCAL_HERDR_TERMINAL.test(binding.parentAddress) || binding.parentAddress === address) {
    throw new Error('Codex bind record has an invalid parent address');
  }
  if (typeof binding.threadId !== 'string' || !CODEX_ROOT_THREAD.test(binding.threadId)) throw new Error('Codex bind record has an invalid root thread');
  return binding;
}

// The shell's inherited values locate and correlate the host acknowledgment. Herdr supplies the current terminal identity.
/** @param {{ root: string, hc: HerdrCommand }} options */
export async function readLiveCodexBinding({ root, hc }) {
  const { HC_TERMINAL_ID: address, CODEX_THREAD_ID: thread } = process.env;
  if (!address || !LOCAL_HERDR_TERMINAL.test(address)) throw new Error('HC_TERMINAL_ID must name a local terminal');
  if (!thread || !CODEX_ROOT_THREAD.test(thread)) throw new Error('CODEX_THREAD_ID must name a canonical root thread');
  const live = await readRecord(hc, address, 'read the live terminal for binding', (record) => record);
  if (live?.address !== address) throw new Error('Herdr reported a different terminal address');
  if (live.state !== 'live') throw new Error('the Herdr terminal is not live');
  if (live.cwd !== root) throw new Error('the live Herdr cwd does not match the canonical root');
  const labels = live.labels;
  if (labels?.['fabraik.role'] !== 'job') throw new Error('the live Herdr role is not job');
  if (labels['fabraik.runtime'] !== 'codex') throw new Error('the live Herdr runtime is not Codex');

  const binding = readCodexBinding({ root, address });
  if (live.created_ms !== binding.terminalCreatedMs) throw new Error('the live Herdr terminal creation time differs from the bind record');
  if (live.parent !== binding.parentAddress) throw new Error('the live Herdr parent differs from the bind record');
  if (labels['fabraik.card'] !== String(binding.card)) throw new Error('the live Herdr card differs from the bind record');
  if (labels['fabraik.runstart'] !== binding.runStart) throw new Error('the live Herdr run start differs from the bind record');
  if (thread !== binding.threadId) throw new Error('CODEX_THREAD_ID differs from the bind record thread');
  return binding;
}

// The binding must record this live job, its launch and the root thread; a mismatch throws.
export function checkedBindingIdentity(binding, job, thread) {
  if (binding.card !== job.card || binding.runStart !== job.runStart || binding.terminalCreatedMs !== job.created
      || binding.parentAddress !== job.parent || binding.threadId !== thread) throw new Error('binding identity mismatch');
}

// Whether `commit` is a full commit and `workflowRoot` its canonical path in the workflow store at `root`.
export async function namesStoredVersion(root, commit, workflowRoot) {
  const { workflowStore } = await import('./workflow-pin.mjs');
  return typeof commit === 'string' && FULL_COMMIT.test(commit) && workflowRoot === join(workflowStore(root), commit);
}

// A standalone job's version 3 binding, its label and its launch mark name one workflow version; beside a version 1
// binding neither the label nor the mark exists. A mismatch throws.
export async function checkedStandaloneBinding(binding, job, launch, root) {
  if (binding.version === 1 && job.workflow === undefined && launch.workflowRoot === undefined) return;
  if (binding.version !== 3 || job.workflow !== binding.workflow || !await namesStoredVersion(root, binding.workflow, launch.workflowRoot)) {
    throw new Error('standalone binding mismatch');
  }
}

// A version 2 binding must match the job's labels and its launch marks; a mismatch throws.
export async function checkedHomeBinding(binding, job, launch, root) {
  if (binding.version !== 2 || job.space !== binding.spaceId || job.tab !== binding.tabId || job.workflow !== binding.workflow
      || job.repository !== binding.repositoryId || launch.repositoryId !== binding.repositoryId
      || !await namesStoredVersion(root, binding.workflow, launch.workflowRoot)) {
    throw new Error('home binding mismatch');
  }
}

// The home-launched job's registered worktree: the project's `job/<card>` branch checked out at the home's
// worktrees/<name>/job-<card>, with `git` reading the project's clone.
export async function checkedHomeJobCheckout(root, projectRoot, card, repositoryId, git) {
  const { checkedJobCheckout } = await import('./herdr-checkout.mjs');
  const { homeProjectUse } = await import('./home-project.mjs');
  const checkout = checkedJobCheckout(projectRoot, card, git);
  const answer = homeProjectUse({ home: root, find: { job: checkout.worktree } });
  if (answer.use !== 'usable' || answer.job.worktree !== checkout.worktree || answer.job.entry.repositoryId !== repositoryId
      || projectRoot !== join(root, 'projects', answer.job.entry.name)
      || checkout.worktree !== join(root, 'worktrees', answer.job.entry.name, `job-${card}`)) throw new Error('unverified home job worktree');
  return checkout;
}

// A home's Codex job stays where it was bound: the native roster, not its labels, lists its terminal exactly once, in the
// bound tab of the bound project space. A `finished` job (one Herdr dropped with its tab, whose `herdr.tab` label names
// its bound tab; the caller passes `finished` only then) is also placed where that read
// lists no tab with the bound tab ID in the bound space, every tab of that space lists its terminals readably and none
// lists the job; its replacement then launches in a tab the start opens. Returns the project space the read listed.
/** @param {CodexBinding} binding @param {{ herdrApp: HerdrCommand, hc: HerdrCommand, finished?: boolean }} options */
export async function checkedCodexPlacement(binding, { herdrApp, hc, finished = false }) {
  const { terminalAddress: address, projectRoot, spaceId, tabId } = binding;
  const { space } = await coordinatorTerminals({ root: /** @type {string} */ (projectRoot), coordinatorRoot: binding.root, herdrApp, hc });
  const holding = (space?.tabs ?? []).flatMap(({ id, terminals }) => (Array.isArray(terminals) ? terminals : [])
    .filter((entry) => entry?.terminal === address).map(() => id));
  const listedOnce = holding.length === 1 && holding[0] === tabId;
  const removed = finished && space?.id === spaceId && holding.length === 0 && !space.tabs.some(({ id }) => id === tabId);
  if (removed) {
    const unreadable = space.tabs.find(({ terminals }) => !Array.isArray(terminals) || !terminals.every((entry) => typeof entry?.terminal === 'string' && entry.terminal !== ''));
    if (unreadable) throw new Error(`the Codex job at ${address} cannot be placed: herdr-app ls lists tab ${unreadable.id} of space ${spaceId} with terminals this command does not read`);
  }
  if (space?.id !== spaceId || !(listedOnce || removed)) {
    throw new Error(`the Codex job at ${address} is not listed once in its bound tab ${tabId} of space ${spaceId}`);
  }
  return space;
}

export const WORKFLOW_ROOT_MARK = 'FABRAIK_WORKFLOW_ROOT=';

// The launch marks of a job; only a job pinned to a workflow version carries its workflow root `workflowRoot`, and
// only a job a home starts for an enrolled project the GitHub id `repositoryId` of the repository it is bound to.
export const jobLaunchMarks = (card, runStart, workflowRoot, repositoryId) => [LAUNCH_PROGRAM, `PRE_APPROVED_RUN_SESSION=${runStart}`,
  `PRE_APPROVED_RUN_CARD=${card}`, ...(repositoryId === undefined ? [] : [`PRE_APPROVED_RUN_REPO=${repositoryId}`]), 'FABRAIK_COORDINATED_JOB=1',
  ...(workflowRoot === undefined ? [] : [`${WORKFLOW_ROOT_MARK}${workflowRoot}`])];
