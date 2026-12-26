// Codex hook adapters: provider payload shapes, Herdr bindings and question identity, and builder handoff records.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ContainedReadError, containedEntry, readAppRunConnection, readContainedEntry } from './checkout-context.mjs';
import { heldCoordinatorIdentity } from './owner-menu.mjs';
import { ghExecutable, gitExecutable } from './posix-shell.mjs';
import { nativeCodexLaunch, proveCodexRecord, UTC_SECOND } from './process-inspection.mjs';
import { CODEX_ROOT_THREAD, coordinatorRuntimesOf, LOCAL_HERDR_TERMINAL } from './runtimes.mjs';
import { CODEX_HERDR_UNAVAILABLE } from './unsafe-git.mjs';

/** @type {(options: { sessionCwd, payload, env?, operatingRoot }) => ReturnType<typeof readAppRunConnection>} */
export function readCodexAppRun({ sessionCwd, payload, env, operatingRoot }) {
  return readAppRunConnection({ sessionCwd, sessionId: payload?.session_id, reportedCwd: payload?.cwd, env, operatingRoot });
}

export const CODEX_HERDR_BIND = 'node scripts/coordinator.mjs bind-job';

/** @param {NodeJS.Signals} [killSignal] */
function hostRead(command, args, cwd, env, timeout = 5000, killSignal = 'SIGTERM') {
  return spawnSync(command, args, {
    cwd, env, encoding: 'utf8', timeout, killSignal, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function nativeTerminal(address, root, env, killSignal) {
  const reply = hostRead('hc', ['get', address, '--json'], root, env, 5000, killSignal);
  if (reply.error || reply.status !== 0) throw new Error('hc get failed');
  const terminal = JSON.parse(reply.stdout);
  if (terminal?.address !== address || terminal.state !== 'live') throw new Error('unverified terminal');
  return terminal;
}

// Whether the launcher's environment words carry the repository mark, a home's alone, so a home launch nativeCodexLaunch
// cannot read is no standalone job.
function carriesHomeMark(argv) {
  if (!Array.isArray(argv)) return false;
  const words = argv.slice(1);
  const end = words.findIndex((word) => typeof word !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  return words.slice(0, end < 0 ? words.length : end).some((word) => word.startsWith('PRE_APPROVED_RUN_REPO='));
}

function checkedNativeBindingCard({ address, parent, created_ms: created, cwd }, root, env) {
  if (cwd !== root || typeof parent !== 'string' || !LOCAL_HERDR_TERMINAL.test(parent) || !Number.isSafeInteger(created)) {
    return undefined;
  }
  try {
    // The standalone guard loads the optional binding module only when it needs to check a binding.
    const { readCodexBinding } = createRequire(import.meta.url)('./herdr-binding.mjs');
    const binding = readCodexBinding({ root, address, env });
    if (binding.parentAddress === parent && binding.terminalCreatedMs === created) return binding.card;
  } catch {
    // Without current native launch or binding evidence this lookup cannot distinguish a job.
  }
  return undefined;
}

// The guard's synchronous roster read correlates a suspected child without running the Coordinator's bind checks.
function matchesNativeJobRoster({ address, parent, labels, cwd }, card, root, env) {
  if (cwd !== root || realpathSync.native(root) !== root
      || typeof parent !== 'string' || !LOCAL_HERDR_TERMINAL.test(parent) || parent === address) return false;
  const reply = hostRead('herdr-app', ['ls'], root, env);
  if (reply.error || reply.status !== 0) return false;
  let spaces;
  try {
    spaces = JSON.parse(reply.stdout)?.spaces;
  } catch {
    return false;
  }
  if (!Array.isArray(spaces)) return false;
  const projects = spaces.filter((space) => space?.folder === root && space.machine === null);
  if (projects.length !== 1) return false;
  const [{ id, tabs }] = projects;
  if (typeof id !== 'string' || !id || (labels['herdr.space'] !== undefined && labels['herdr.space'] !== id)
      || !Array.isArray(tabs)) return false;
  const matchesSlot = (name, terminalAddress, expectedId) => {
    const slots = tabs.filter((tab) => tab?.name === name);
    return slots.length === 1 && typeof slots[0].id === 'string' && slots[0].id
      && (expectedId === undefined || slots[0].id === expectedId)
      && Array.isArray(slots[0].terminals)
      && slots[0].terminals.filter((entry) => entry?.terminal === terminalAddress).length === 1;
  };
  return matchesSlot('Coordinator', parent, undefined) && matchesSlot(`job ${card}`, address, labels['herdr.tab']);
}

// The default Herdr core has a terminal address without a session name. Tool input cannot supply either.
export function readCodexHerdrTerminal({ env = process.env, operatingRoot }) {
  const { HC_SESSION: session, HC_TERMINAL_ID: address } = env;
  if (session === undefined && address === undefined) return null;
  const unverified = { runUnavailable: `${CODEX_HERDR_UNAVAILABLE}: the native terminal identity could not be verified` };
  if ((session !== undefined && !session.trim()) || !address || !LOCAL_HERDR_TERMINAL.test(address)) return unverified;

  try {
    const terminal = nativeTerminal(address, operatingRoot, env);
    const { labels, foreground } = terminal;
    if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return unverified;
    if (!Object.keys(labels).some((name) => name.startsWith('fabraik.'))) {
      const card = nativeCodexLaunch(terminal.argv)?.card ?? checkedNativeBindingCard(terminal, operatingRoot, env);
      if (card === undefined) return null;
      // Lost labels cannot let a suspected child publish without the owner's verified choice.
      const matchesRoster = matchesNativeJobRoster(terminal, card, operatingRoot, env);
      return { runUnavailable: matchesRoster ? CODEX_HERDR_UNAVAILABLE
        : `${CODEX_HERDR_UNAVAILABLE}: the native project or job roster could not be verified` };
    }
    if (labels['fabraik.role'] !== 'job') return unverified;
    const runtime = labels['fabraik.runtime'];
    if (foreground?.name === 'claude' && (runtime === undefined || runtime === 'claude')) return null;
    if (runtime !== 'codex' || (foreground != null && foreground.name !== 'codex') ||
        terminal.cwd !== operatingRoot || realpathSync.native(operatingRoot) !== operatingRoot) {
      return unverified;
    }
    return { terminal, runUnavailable: CODEX_HERDR_UNAVAILABLE };
  } catch {
    return unverified;
  }
}

function nativeBindIdentity(terminal, root) {
  const { address, parent, created_ms: created, pid, labels } = terminal;
  const card = Number(labels?.['fabraik.card']);
  const runStart = labels?.['fabraik.runstart'];
  const instant = typeof runStart === 'string' && UTC_SECOND.test(runStart) ? Date.parse(runStart) : NaN;
  const space = labels?.['fabraik.space'];
  const tab = labels?.['herdr.tab'];
  if (terminal.cwd !== root || labels?.['fabraik.role'] !== 'job' || labels['fabraik.runtime'] !== 'codex'
      || typeof parent !== 'string' || !LOCAL_HERDR_TERMINAL.test(parent) || parent === address
      || !Number.isSafeInteger(created) || created < 1 || !Number.isSafeInteger(pid) || pid < 1
      || !Number.isSafeInteger(card) || card < 1 || labels['fabraik.card'] !== String(card)
      || !Number.isFinite(instant) || new Date(instant).toISOString() !== runStart.replace('Z', '.000Z')
      || typeof space !== 'string' || !space || labels['herdr.space'] !== space
      || typeof tab !== 'string' || !tab) throw new Error('unverified Herdr job identity');
  return { address, parent, created, pid, card, runStart, space, tab,
    repository: labels['fabraik.repository'], workflow: labels['fabraik.workflow'] };
}

function nativeBindRollout(payload, root, sessionCwd, env) {
  const input = payload?.tool_input;
  if (payload?.hook_event_name !== 'PreToolUse' || payload.tool_name !== 'Bash' ||
      input?.command !== CODEX_HERDR_BIND || Object.hasOwn(input, 'cmd') ||
      sessionCwd !== root || payload.cwd !== root || codexCwdForGuard(payload) !== root ||
      (Object.hasOwn(input, 'workdir') && input.workdir !== root)) {
    throw new Error('unverified Bash hook payload');
  }
  return nativeRollout(payload, env);
}

function nativeRootThread(payload) {
  const thread = payload?.session_id;
  if (typeof payload?.tool_use_id !== 'string' || !payload.tool_use_id.trim() ||
      Object.hasOwn(payload, 'agent_id') || Object.hasOwn(payload, 'agent_type') ||
      typeof thread !== 'string' || !CODEX_ROOT_THREAD.test(thread)) {
    throw new Error('unverified native root callback');
  }
  return thread;
}

// A child thread's callback carries its root's session and its own thread, distinct from that session.
function nativeChildThread(payload) {
  const { tool_use_id: use, session_id: thread, agent_id: child, agent_type: type } = payload;
  if (typeof use !== 'string' || !use.trim() || typeof type !== 'string'
      || typeof thread !== 'string' || !CODEX_ROOT_THREAD.test(thread)
      || typeof child !== 'string' || !CODEX_ROOT_THREAD.test(child) || child === thread) {
    throw new Error('unverified native child callback');
  }
  return child;
}

// The callback's session thread and its own rollout, named by `rolloutThread`: the root's, or for `child` the child's.
function nativeRollout(payload, env, child = false) {
  const thread = child ? payload.session_id : nativeRootThread(payload);
  const rolloutThread = child ? nativeChildThread(payload) : thread;
  const rollout = payload.transcript_path;
  if (typeof rollout !== 'string' || !isAbsolute(rollout)) throw new Error('unverified native callback rollout');
  const home = codexHomeOf(env);
  containedRollout(home, rolloutThread, rollout);
  return { thread, rollout, home, rolloutThread };
}

const codexHomeOf = (env) => env.CODEX_HOME ?? join(homedir(), '.codex');

// A thread's rollout lies under the Codex home's sessions folder, each the canonical path it names.
function containedRollout(home, thread, rollout) {
  const sessions = join(home, 'sessions');
  const path = new RegExp(`^([0-9]{4})/([0-9]{2})/([0-9]{2})/rollout-\\1-\\2-\\3T[0-9]{2}-[0-9]{2}-[0-9]{2}-${thread}\\.jsonl$`);
  if (!isAbsolute(home) || realpathSync.native(home) !== home || realpathSync.native(sessions) !== sessions
      || !rollout.startsWith(`${sessions}${sep}`) || !path.test(rollout.slice(sessions.length + 1))
      || realpathSync.native(rollout) !== rollout) throw new Error('unverified provider rollout path');
}

// The hook's proof adds the callback thread's rollout, kept inside the Codex home as a single-link file the user owns.
function proveCodexJob(native, { thread, rollout, home, rolloutThread }) {
  const verifyRecord = proveCodexRecord({ native, codexHome: home, thread });
  const ownedRollout = () => {
    containedRollout(home, rolloutThread, rollout);
    const named = lstatSync(rollout);
    if (!named.isFile() || named.nlink !== 1 || named.uid !== process.getuid?.()) throw new Error('unverified provider rollout');
    return { dev: named.dev, ino: named.ino };
  };
  const proven = ownedRollout();
  return () => {
    verifyRecord();
    if (!isDeepStrictEqual(ownedRollout(), proven)) throw new Error('the callback rollout changed');
  };
}

function hostRepositoryReads(root, env, killSignal) {
  const read = (executable, args, readEnv, timeout) => {
    if (!executable) throw new Error('host executable unavailable');
    const reply = hostRead(executable, args, root, readEnv, timeout, killSignal);
    if (reply.error || reply.status !== 0) throw new Error('host read failed');
    return reply.stdout;
  };
  const gitEnv = { ...env, GIT_TERMINAL_PROMPT: '0' };
  const gitPath = gitExecutable({ env: gitEnv });
  const git = (args) => read(gitPath, args, gitEnv, 5000);
  // Use the repository-environment query from gitEnvironment with the same deadline as the other hook reads.
  for (const name of git(['rev-parse', '--local-env-vars']).trim().split('\n')) delete gitEnv[name];
  return { git, exec: (args) => read(ghExecutable({ env }), args, env, 10_000) };
}

export const codexQuestionGit = (cwd, env) => hostRepositoryReads(cwd, env, 'SIGKILL').git;

function nativeDeliveryEvent(payload) {
  const { hook_event_name: event, tool_name: tool } = payload ?? {};
  return event === 'PreToolUse' && tool === 'Bash';
}

const inWorktree = (path, worktree) => typeof path === 'string' && (path === worktree || path.startsWith(`${worktree}${sep}`));
const physicalDirectory = (path) => realpathSync.native(path) === path && lstatSync(path).isDirectory();

export function checkedDeliveryCwd(payload, { root, worktree }) {
  if (!nativeDeliveryEvent(payload)) return false;
  const { cwd } = payload;

  // Keep the binding from authorizing a Bash command in a different checkout.
  const workdir = codexCwdForGuard(payload);
  if ((cwd !== root && !inWorktree(cwd, worktree)) || !inWorktree(workdir, worktree)) return false;

  try {
    return physicalDirectory(workdir) && (cwd === workdir || physicalDirectory(cwd));
  } catch {
    return false;
  }
}

// A native question is asked from the Home root or from any physical folder of the job's registered worktree.
function checkedQuestionCwd(cwd, { root, worktree }) {
  if (cwd === root) return true;
  try {
    return inWorktree(cwd, worktree) && (cwd === worktree || physicalDirectory(cwd));
  } catch {
    return false;
  }
}

/** @typedef {{ admin: string, git: (args: string[]) => string, verify: () => void }} CheckoutObservation */

// Publication reads the checked acknowledgment. Its original parent remains the child's parent
// after the Coordinator exits, so the reader looks up no new Coordinator. A failure's `cause` names the proof that failed,
// 'launch' or 'checkout', and `worktree` the job's worktree where checkedNativeJob's error carries it.
export async function readCodexHerdrDeliveryBinding({ herdr, payload, operatingRoot: root, env = process.env, observeCheckout = /** @type {((value: CheckoutObservation) => void) | undefined} */ (undefined) }) {
  try {
    const terminal = herdr?.terminal;
    if (process.platform !== 'linux' || !terminal) throw new Error('the live Codex Herdr job identity or binding is missing');
    return await checkedNativeJob(terminal, payload, root, env, (worktree) => checkedDeliveryCwd(payload, { root, worktree }),
      'the Bash working directory could not be verified', { eventAllowed: nativeDeliveryEvent(payload), observeCheckout });
  } catch (error) {
    const { message, cause = 'launch', bound, worktree } = /** @type {Error & { bound?: { card: number, project: string }, worktree?: string }} */ (error);
    throw Object.assign(new Error(`${CODEX_HERDR_UNAVAILABLE}: ${message}`, { cause }), { bound, worktree });
  }
}

// Whether a home launched this job for an enrolled project: its native launch carries the repository mark, read
// or not. A workflow root mark alone is a standalone job's.
export const homeCodexLaunch = (terminal) => nativeCodexLaunch(terminal?.argv)?.repositoryId !== undefined || carriesHomeMark(terminal?.argv);

// Herdr's own reads, run at `root`, in the form the Coordinator's roster readers take.
const herdrRead = (program, root, env, killSignal) => async (args) => {
  const result = hostRead(program, args, root, env, 5000, killSignal);
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: '' };
};

// The binding must record this live job, its launch and the root thread; a mismatch throws.
function checkedBindingIdentity(binding, job, thread) {
  if (binding.card !== job.card || binding.runStart !== job.runStart || binding.terminalCreatedMs !== job.created
      || binding.parentAddress !== job.parent || binding.threadId !== thread) throw new Error('binding identity mismatch');
}

// Whether `commit` is a full commit and `workflowRoot` its canonical path in the workflow store at `root`.
async function namesStoredVersion(root, commit, workflowRoot) {
  const { FULL_COMMIT } = await import('./job-cards.mjs');
  const { workflowStore } = await import('./workflow-pin.mjs');
  return typeof commit === 'string' && FULL_COMMIT.test(commit) && workflowRoot === join(workflowStore(root), commit);
}

// A standalone job's version 3 binding, its label and its launch mark name one workflow version; beside a version 1
// binding neither the label nor the mark exists. A mismatch throws.
async function checkedStandaloneBinding(binding, job, launch, root) {
  if (binding.version === 1 && job.workflow === undefined && launch.workflowRoot === undefined) return;
  if (binding.version !== 3 || job.workflow !== binding.workflow || !await namesStoredVersion(root, binding.workflow, launch.workflowRoot)) {
    throw new Error('standalone binding mismatch');
  }
}

// A version 2 binding must match the job's labels and its launch marks; a mismatch throws.
async function checkedHomeBinding(binding, job, launch, root) {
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
  const { homeJobOf } = await import('./home-project.mjs');
  const checkout = checkedJobCheckout(projectRoot, card, git);
  const homeJob = homeJobOf(checkout.worktree, root);
  if (!homeJob || homeJob.worktree !== checkout.worktree || homeJob.entry.repositoryId !== repositoryId
      || projectRoot !== join(root, 'projects', homeJob.entry.name)
      || checkout.worktree !== join(root, 'worktrees', homeJob.entry.name, `job-${card}`)) throw new Error('unverified home job worktree');
  return checkout;
}

const CHILD_CHECK = "the native child thread, its spawn edge from the bound root thread or that thread's writer lock could not be verified";
const CHILD_PUBLISHES_NOTHING = `${CODEX_HERDR_UNAVAILABLE}: a child thread publishes nothing; its root job thread delivers`;

// Throws unless the Codex home's index records the root thread's one spawn edge to the child. The home must lie outside
// the Home, the job worktree and every clone the project list names at the verified workflow commit, each compared
// physically; the Home's working list is never read, because a job can write it, and replacement objects are disabled.
async function checkedSpawnEdge(root, worktree, workflow, { home, thread, rolloutThread }, { env, killSignal }) {
  const { longRealpath } = await import('./factory-sync.mjs');
  const { projectsFromListBytes } = await import('./home-project.mjs');
  const { nativeSpawnEdge } = await import('./review-pair-native.mjs');
  const list = hostRepositoryReads(root, env, killSignal).git(['--no-replace-objects', 'cat-file', 'blob', `${workflow}:.agents/home-projects.json`]);
  const clones = projectsFromListBytes(list, (cause) => new Error(cause), root).map(({ path }) => path).filter((path) => existsSync(path));
  nativeSpawnEdge(longRealpath(home), [root, worktree, ...clones].map((path) => longRealpath(path)), thread, rolloutThread);
}

// The launch proof, then the checkout proof. The launch proof is the live native job, its launch, root callback and
// checked binding; for a standalone job also the workflow version its binding, label and launch mark share or all lack, and
// for a home-launched job the version 2 binding's labels, launch marks and native roster placement.
// The checkout proof adds the job worktree registered for the project's clone, which for a home-launched job is the
// home's worktrees/<name>/job-<N>, and `validCwd`. A failure throws its check with `cause` naming the proof that failed;
// a home-launched job's failed checkout proof carries `bound`, its binding's card and enrolled project name, which
// is '' where the bound project is not directly under the home's projects folder, and so does its successful proof, so
// the bound holds before and after the worktree exists. A failed checkout proof also carries `worktree` once `validCwd` has
// passed, so the caller can tell a job whose checkout was found from one with none.
// A home-launched job's child thread passes only as a direct child of the bound root thread, proven by that thread's one
// spawn edge in the Codex home's index, and is strictly narrower: every failure is a launch refusal, it hands nothing to
// `observeCheckout`, and its proof carries `runUnavailable`, so it publishes nothing.
async function checkedNativeJob(terminal, payload, root, env, validCwd, cwdProblem, { eventAllowed = true, killSignal = 'SIGTERM', observeCheckout = /** @type {((value: CheckoutObservation) => void) | undefined} */ (undefined) } = {}) {
  let check = 'the live Codex Herdr job identity or binding is missing';
  let proof = 'launch';
  let bound;
  let provenWorktree;
  try {
    const home = homeCodexLaunch(terminal);
    const child = home && (Object.hasOwn(payload ?? {}, 'agent_id') || Object.hasOwn(payload ?? {}, 'agent_type'));
    const job = nativeBindIdentity(terminal, root);
    const launch = nativeCodexLaunch(terminal.argv);
    if (launch?.card !== job.card || launch.runStart !== job.runStart) throw new Error('unverified native launch');

    check = child ? CHILD_CHECK : 'the native root callback or its thread writer lock could not be verified';
    if (!eventAllowed) throw new Error('unexpected native event');
    const rollout = nativeRollout(payload, env, child);
    const { thread } = rollout;
    const verifyProcess = proveCodexJob(terminal, rollout);
    verifyProcess();

    check = 'the checked binding does not match the live native job, launch or root thread';
    const { checkedCodexPlacement, readCodexBinding } = await import('./herdr-binding.mjs');
    const readBinding = () => readCodexBinding({ root, address: job.address, env });
    const binding = readBinding();
    checkedBindingIdentity(binding, job, thread);
    let projectRoot = root;
    if (home) {
      check = 'the home job binding does not match its labels, launch marks or native roster placement';
      await checkedHomeBinding(binding, job, launch, root);
      // Labels alone never place the job: the native roster must list it in its bound tab.
      await checkedCodexPlacement(binding, { herdrApp: herdrRead('herdr-app', root, env, killSignal), hc: herdrRead('hc', root, env, killSignal) });
      projectRoot = /** @type {string} */ (binding.projectRoot);
      bound = { card: job.card, project: dirname(projectRoot) === join(root, 'projects') ? basename(projectRoot) : '' };
    } else {
      await checkedStandaloneBinding(binding, job, launch, root);
    }

    // A child has no checkout fallback: its checkout proof failing refuses its launch.
    proof = child ? 'launch' : 'checkout';
    check = 'the canonical Git integration root or registered job worktree could not be verified';
    const { git } = hostRepositoryReads(projectRoot, env, killSignal);
    const { worktree, admin } = home
      ? await checkedHomeJobCheckout(root, projectRoot, job.card, binding.repositoryId, git)
      : (await import('./herdr-checkout.mjs')).checkedJobCheckout(projectRoot, job.card, git);

    check = cwdProblem;
    if (!validCwd(worktree)) throw new Error(check);
    provenWorktree = worktree;

    check = 'the native process, thread writer lock or checked binding changed during verification';
    const verify = () => {
      verifyProcess();
      if (!isDeepStrictEqual(readBinding(), binding)) throw new Error('binding changed');
    };
    verify();
    if (child) {
      check = CHILD_CHECK;
      await checkedSpawnEdge(root, worktree, binding.workflow, rollout, { env, killSignal });
      return { ...binding, worktree, bound, runUnavailable: CHILD_PUBLISHES_NOTHING };
    }
    observeCheckout?.({ admin, git, verify });
    // The shared publication check compares the bound origin ID against the worktree's live origin.
    const verified = { ...binding, worktree, ...(bound && { bound }) };
    const { workflow } = binding;
    if (workflow === undefined) return verified;
    const { workflowDrift } = await import('./workflow-pin.mjs');
    // Why this pinned job may publish nothing but its withdrawal, or '' while its shared contracts match its version.
    const contractHold = () => {
      const drifted = workflowDrift({ cwd: root, commit: workflow, root, runtime: 'codex' }).join(', ');
      return drifted && `its shared contracts ${drifted} differ from its workflow version ${workflow}, so it only withdraws with gh pr ready <n> --undo`;
    };
    return { ...verified, contractHold };
  } catch {
    throw Object.assign(new Error(check, { cause: proof }), proof === 'checkout' ? { bound, worktree: provenWorktree } : {});
  }
}

// The proof job startup registers a witness on: checkedNativeJob's order without its payload checks, on one native read.
// Startup is the caller, so nothing here proves a root callback; `thread` is its shell's thread, proven by the writer lock
// the job's process holds. `operatingRoot` is the job's launch folder.
export async function readCodexRegistrationProof({ address, thread, operatingRoot: root, env = process.env }) {
  const terminal = nativeTerminal(address, root, env);
  const job = nativeBindIdentity(terminal, root);
  const launch = nativeCodexLaunch(terminal.argv);
  if (launch?.card !== job.card || launch.runStart !== job.runStart) throw new Error('unverified native launch');
  const { foreground, pid } = terminal;
  if (foreground != null && foreground.pid !== pid) throw new Error('unverified Codex job foreground');
  const verifyProcess = proveCodexRecord({ native: terminal, codexHome: codexHomeOf(env), thread });

  const { checkedCodexPlacement, readCodexBinding } = await import('./herdr-binding.mjs');
  const readBinding = () => readCodexBinding({ root, address: job.address, env });
  const binding = readBinding();
  checkedBindingIdentity(binding, job, thread);
  const home = homeCodexLaunch(terminal);
  let projectRoot = root;
  if (home) {
    await checkedHomeBinding(binding, job, launch, root);
    await checkedCodexPlacement(binding, { herdrApp: herdrRead('herdr-app', root, env), hc: herdrRead('hc', root, env) });
    projectRoot = /** @type {string} */ (binding.projectRoot);
  } else {
    await checkedStandaloneBinding(binding, job, launch, root);
  }
  const { git } = hostRepositoryReads(projectRoot, env);
  const { admin } = home
    ? await checkedHomeJobCheckout(root, projectRoot, job.card, binding.repositoryId, git)
    : (await import('./herdr-checkout.mjs')).checkedJobCheckout(projectRoot, job.card, git);
  const verify = () => {
    verifyProcess();
    if (!isDeepStrictEqual(readBinding(), binding)) throw new Error('binding changed');
  };
  return { binding, pid, admin, git, verify };
}

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */
/**
 * @param {{ input: any, env: NodeJS.ProcessEnv, operatingRoot: string, hc: HerdrCommand, herdrApp: HerdrCommand, platform?: string }} options any because input is the hook's parsed JSON, read field by field
 * @returns {Promise<import('./owner-menu.mjs').CodexQuestionIdentity | undefined>}
 */
export async function readCodexQuestionIdentity({ input, env, operatingRoot: root, hc, herdrApp, platform = process.platform }) {
  const address = env.HC_TERMINAL_ID;
  if (!address || !LOCAL_HERDR_TERMINAL.test(address) || input?.hook_event_name !== 'PreToolUse' || input.tool_name !== 'request_user_input'
      || typeof input.turn_id !== 'string' || !input.turn_id.trim()) return undefined;
  try {
    const thread = nativeRootThread(input);
    if (env.CODEX_THREAD_ID !== undefined && env.CODEX_THREAD_ID !== thread) return undefined;
    if (env.FABRAIK_COORDINATED_JOB === '1') {
      if (platform !== 'linux') return undefined;
      const terminal = nativeTerminal(address, root, env, 'SIGKILL');
      const binding = await checkedNativeJob(terminal, input, root, env,
        (worktree) => checkedQuestionCwd(input.cwd, { root, worktree }), 'the native question is outside its registered checkout', { killSignal: 'SIGKILL' });
      const card = String(binding.card);
      if (env.PRE_APPROVED_RUN_CARD !== card || env.PRE_APPROVED_RUN_SESSION !== binding.runStart) return undefined;
      return { role: 'job', terminal: address, terminalPid: terminal.pid, terminalCreatedMs: binding.terminalCreatedMs,
        repository: root, card, worktree: binding.worktree };
    }
    if (env.FABRAIK_COORDINATED_COORDINATOR !== '1') return undefined;
    return await heldCoordinatorIdentity({ root, cwd: input.cwd, address, hc, herdrApp, platform, runtime: 'codex' });
  } catch {
    return undefined;
  }
}

function createBindingFolder(folder, isCanonicalLeadFolder) {
  try {
    mkdirSync(folder, { mode: 0o700 });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
  }
  if (!isCanonicalLeadFolder(folder)) throw new Error('unverified private binding folder');
}

function prepareBindingFolders(lead, delivery, isCanonicalLeadFolder) {
  const state = dirname(lead);
  const base = lstatSync(state);
  if (!base.isDirectory() || base.uid !== process.getuid?.() || (base.mode & 0o022) !== 0
      || realpathSync.native(state) !== state) throw new Error('unverified state root');
  createBindingFolder(lead, isCanonicalLeadFolder);
  createBindingFolder(delivery, isCanonicalLeadFolder);
}

// The receipt lock serializes compare-and-replace for this private state, independent of the project cap.
function writeCodexBinding(path, record, { readBinding, isCanonicalLeadFolder, verifyProcess }) {
  const delivery = dirname(path);
  const lead = dirname(delivery);
  if (!isCanonicalLeadFolder(lead) || !isCanonicalLeadFolder(delivery)) throw new Error('unverified binding folders');
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry) {
    const existing = readBinding();
    if (existing.terminalCreatedMs === record.terminalCreatedMs) {
      if (!isDeepStrictEqual(existing, record)) throw new Error('conflicting same-generation binding');
      verifyProcess();
      return;
    }
  }
  const temporary = join(delivery, `.${basename(path)}.${randomBytes(8).toString('hex')}`);
  const descriptor = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    let written;
    try {
      writeFileSync(descriptor, `${JSON.stringify(record)}\n`);
      written = fstatSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    verifyProcess();
    const now = lstatSync(path, { throwIfNoEntry: false });
    const next = lstatSync(temporary);
    if (!isCanonicalLeadFolder(lead) || !isCanonicalLeadFolder(delivery)
        || now?.dev !== entry?.dev || now?.ino !== entry?.ino
        || next.dev !== written.dev || next.ino !== written.ino || !next.isFile() || next.nlink !== 1
        || next.uid !== process.getuid?.() || (next.mode & 0o7777) !== 0o600) throw new Error('binding file identity changed');
    renameSync(temporary, path);
  } catch (error) {
    unlinkSync(temporary);
    throw error;
  }
}

// This callback records identity only. A confirmed bind does not change the guard's publication outcome.
export async function bindCodexHerdrJob({ herdr, payload, operatingRoot: root, sessionCwd, env = process.env }) {
  let check = 'the root Bash callback and provider-named transcript could not be verified';
  try {
    if (process.platform !== 'linux' || !herdr.terminal) return `${CODEX_HERDR_UNAVAILABLE}: native Codex terminal identity is required`;
    const rollout = nativeBindRollout(payload, root, sessionCwd, env);
    const { thread } = rollout;
    check = 'the addressed live Herdr job and launch identity could not be verified';
    const terminal = herdr.terminal;
    const job = nativeBindIdentity(terminal, root);
    const launch = nativeCodexLaunch(terminal.argv);
    if (launch?.card !== job.card || launch.runStart !== job.runStart) throw new Error('unverified native launch');
    check = 'the live Codex job process and its root thread writer lock could not be verified';
    const verifyProcess = proveCodexJob(terminal, rollout);
    verifyProcess();

    check = 'the native project space, job tab and Coordinator parent could not be verified';
    // The launch scope must agree with placement: a standalone job's space is the root's, a home-launched job's the clone's.
    const home = launch.repositoryId !== undefined;
    const { coordinatorTerminals, listSpaces, COORDINATOR_PROGRAMS } = await import('./herdr-roster.mjs');
    const { codexBindingPath, readCodexBinding } = await import('./herdr-binding.mjs');
    const { integrationGitDir } = await import('./herdr-checkout.mjs');
    const herdrApp = herdrRead('herdr-app', root, env);
    const hc = herdrRead('hc', root, env);
    let folder = root;
    if (home) {
      const spaces = (await listSpaces(herdrApp)).filter(({ id, machine }) => id === job.space && machine === null);
      if (spaces.length !== 1) throw new Error('unverified project space');
      [{ folder }] = spaces;
      if (folder === root || realpathSync.native(folder) !== folder) throw new Error('unverified project folder');
    }
    const { space, terminals } = await coordinatorTerminals({ root: folder, coordinatorRoot: root, herdrApp, hc });
    const running = terminals.filter(({ running }) => running);
    const [parent] = running;
    const runtime = COORDINATOR_PROGRAMS.get(parent?.foregroundName);
    const tabs = space?.tabs.filter(({ name }) => name === `job ${job.card}`);
    if (space?.id !== job.space || running.length !== 1 || parent.address !== job.parent
        || !runtime || tabs?.length !== 1 || tabs[0].id !== job.tab
        || !Array.isArray(tabs[0].terminals) || tabs[0].terminals.filter(({ terminal }) => terminal === job.address).length !== 1) {
      throw new Error('unverified project or Coordinator identity');
    }
    // A Coordinator running in the project's own space would also claim this project's jobs.
    if (home && (await coordinatorTerminals({ root: folder, herdrApp, hc })).terminals.some(({ running }) => running)) {
      throw new Error('a project-space Coordinator is running');
    }

    check = 'the Git integration root or installed Coordinator runtime could not be verified';
    const { readCoordinator } = await import('./merge-evidence.mjs');
    const { git, exec } = hostRepositoryReads(root, env);
    integrationGitDir(root, git);
    const { installed, ...coordinator } = readCoordinator({ git, herdr: true, includeInstalled: true });
    if (!coordinatorRuntimesOf(coordinator, installed).includes(runtime)) {
      throw new Error('unverified integration root or Coordinator runtime');
    }
    if (!installed.includes('codex')) return `${CODEX_HERDR_UNAVAILABLE}: Codex is not installed on fetched main`;

    let entry;
    if (home) {
      check = 'the enrolled project or the home workflow pin could not be verified';
      const { launchableEntryAt } = await import('./home-project.mjs');
      entry = launchableEntryAt(root, folder, installed);
    } else {
      if (launch.workflowRoot === undefined) {
        return `${CODEX_HERDR_UNAVAILABLE}: this Codex job has no recorded workflow version; resume it through the coordinator`;
      }
      check = "the job's workflow version could not be verified";
    }
    if (!await namesStoredVersion(root, job.workflow, launch.workflowRoot)) throw new Error('unverified workflow pin');

    check = 'the canonical origin repository could not be verified';
    const { checkedOriginRepository, isCanonicalLeadFolder } = await import('./pre-approved-run.mjs');
    verifyProcess();
    const { repository } = checkedOriginRepository({ ...(home ? hostRepositoryReads(folder, env) : { git, exec }),
      changedMessage: 'origin changed during Codex binding' });
    if (!/^[A-Za-z0-9_+/=-]+$/.test(repository.id)) throw new Error('unverified repository ID');
    if (home && (repository.id !== entry.repositoryId || repository.id !== job.repository || repository.id !== launch.repositoryId)) {
      throw new Error('unverified project repository');
    }

    check = 'the private acknowledgment could not be recorded without replacing conflicting state';
    const { capLock } = await import('./cap-lock.mjs');
    verifyProcess();
    const path = codexBindingPath(root, job.address, env);
    const delivery = dirname(path);
    prepareBindingFolders(dirname(delivery), delivery, isCanonicalLeadFolder);
    const identity = {
      root, repositoryId: repository.id, card: job.card, runStart: job.runStart,
      terminalAddress: job.address, terminalCreatedMs: job.created, parentAddress: job.parent, threadId: thread,
    };
    const record = home
      ? { version: 2, ...identity, projectRoot: folder, spaceId: job.space, tabId: job.tab, workflow: job.workflow }
      : { version: 3, ...identity, workflow: job.workflow };
    await capLock(delivery, async () => writeCodexBinding(path, record, {
      readBinding: () => readCodexBinding({ root, address: job.address, env }), isCanonicalLeadFolder, verifyProcess,
    }));
    return '';
  } catch {
    return `${CODEX_HERDR_UNAVAILABLE}: ${check}`;
  }
}

export function codexCommandForGuard(toolInput) {
  if (typeof toolInput?.cmd === 'string') return toolInput.cmd;
  if (typeof toolInput?.command === 'string') return toolInput.command;
  return '';
}

// The explicit command working directory when the tool input names one, else the callback's reported cwd.
export function codexCwdForGuard(payload) {
  if (typeof payload?.tool_input?.workdir === 'string') return payload.tool_input.workdir;
  if (typeof payload?.cwd === 'string') return payload.cwd;
  return '';
}

const UNBOUND = 'no builder handoff is bound to this builder thread: stop and report that the coordinator must dispatch it through .agents/templates/builder-handoff.md';
const UNBOUND_NOTICE = 'No builder handoff is bound to this builder thread, so every tool call will be refused: stop and report that the coordinator must dispatch it through .agents/templates/builder-handoff.md.\n';
const BOUND = 'Your builder handoff, checked against .agents/templates/builder-handoff.md and bound to this builder thread:\n\n';
const BAD_TASK = "a Codex builder dispatch needs a task_name of letters, digits, '-' and '_' only";
const BAD_IDS = "the builder handoff guard needs a session_id and agent_id of letters, digits, '-' and '_' only";
const NO_SOURCE = (task) => `a Codex builder dispatch needs its filled handoff saved as .claude/worklog/handoffs/${task}.md in the job worktree, as .agents/templates/builder-handoff.md says`;
const AMBIGUOUS = (task, paths) => `the builder handoff .claude/worklog/handoffs/${task}.md is saved in more than one worktree: ${paths}`;
const PENDING = (path) => `an earlier builder dispatch in this session has not started its builder: remove ${path} if that dispatch failed`;

export const HANDOFF_DIRS = ['.claude', 'worklog', 'handoffs'];
const RECORD_ID = /^[A-Za-z0-9_-]+$/;
const SPAWN_TOOLS = new Set(['collaborationspawn_agent', 'spawn_agent']);
const ALLOW = Object.freeze({ status: 0, stdout: '', stderr: '' });
const NOTE = Object.freeze({ status: 0, stdout: UNBOUND_NOTICE, stderr: '' });
const refusal = (reason) => ({ status: 2, stdout: '', stderr: `Blocked: ${reason}.\n` });
const isRecordId = (value) => typeof value === 'string' && RECORD_ID.test(value);

// A record or worktree listing the handoff guard could not use: enforce and gate refuse with it, bind prints NOTE.
class HandoffRecordError extends Error {
  constructor(step, cause) {
    super(`the builder handoff guard could not ${step}: ${cause}`);
  }
}

function parsePayload(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// The Codex delegation and builder handoff guard: what PreToolUse and SubagentStart print and their status. A builder
// start that bound a handoff also returns it as `bound`, for the hook to record.
// The worktree listing runs with `env` and the `git` executable, both injectable so tests can double them. A Codex job a
// Home launched for an enrolled project finds its handoffs only in its own job worktree, proven from the Home at
// `operatingRoot`, the Home that installed this hook.
/** @returns {Promise<{ status: number, stdout: string, stderr: string, bound?: { worktree: string, session: string, builder: string, text: string } }>} */
export async function codexHandoffHook(raw, { env = process.env, git = gitExecutable({ env }), operatingRoot } = /** @type {{ env?: NodeJS.ProcessEnv, git?: string | null, operatingRoot?: string }} */ ({})) {
  // Loaded here, not at the top, so the unsafe-git guard that imports this module never loads the handoff checker.
  const { BUILDER_SEATS, checkHandoff, helperSeatProblem } = await import('./handoff-check.mjs');
  const p = parsePayload(raw);
  const readable = p !== null && typeof p === 'object' && !Array.isArray(p);
  if (!readable) return refusal('agent handoff payload is unreadable');
  const builderThread = BUILDER_SEATS.includes(p.agent_type);
  const listing = { env, git, operatingRoot };
  if (p.hook_event_name === 'SubagentStart') return builderThread ? bindBuilderThread(p, listing) : ALLOW;
  const spawnTool = SPAWN_TOOLS.has(p.tool_name);
  const childType = p.tool_input?.agent_type;
  if (spawnTool) {
    // Keep review decisions on the assigned seat when a direct launch has no native agent identity.
    const directReviewer = env.FABRAIK_CODEX_DIRECT_REVIEWER === '1'
      && !Object.hasOwn(p, 'agent_type') && !Object.hasOwn(p, 'agent_id');
    const helperProblem = helperSeatProblem(directReviewer ? 'reviewer' : p.agent_type, childType);
    if (helperProblem) return refusal(helperProblem);
  }
  if (builderThread) return enforceBuilderThread(p, listing, checkHandoff);
  if (spawnTool && BUILDER_SEATS.includes(childType)) return gateBuilderDispatch(p, listing, checkHandoff);
  return ALLOW;
}

// The worktrees a handoff is looked up in. A standalone or Home-board job lists its checkout's worktrees. An enrolled
// project's job, by its home launch, even one whose terminal fails verification, or its repository mark, has only its
// bound job worktree, each proof holding or the lookup refuses. A session whose workflow root mark its native launch does
// not confirm meets the same proofs.
async function handoffWorktrees(p, listing) {
  const { env, operatingRoot } = listing;
  const terminal = operatingRoot === undefined ? undefined : readCodexHerdrTerminal({ env, operatingRoot })?.terminal;
  let launched = terminal;
  if (!terminal && operatingRoot !== undefined && env.HC_TERMINAL_ID) {
    try { launched = nativeTerminal(env.HC_TERMINAL_ID, operatingRoot, env); } catch { /* no live terminal to read */ }
  }
  const marked = env.PRE_APPROVED_RUN_REPO !== undefined
    || (env.FABRAIK_WORKFLOW_ROOT !== undefined && nativeCodexLaunch(launched?.argv)?.workflowRoot !== env.FABRAIK_WORKFLOW_ROOT);
  if (!homeCodexLaunch(launched) && !marked) return listWorktrees(p.cwd, listing);
  try {
    if (!terminal) throw new Error('no live Herdr job');
    const job = nativeBindIdentity(terminal, operatingRoot);
    const launch = nativeCodexLaunch(terminal.argv);
    if (launch?.card !== job.card || launch.runStart !== job.runStart) throw new Error('unverified native launch');
    const { readCodexBinding } = await import('./herdr-binding.mjs');
    const binding = readCodexBinding({ root: operatingRoot, address: job.address, env });
    checkedBindingIdentity(binding, job, p.session_id);
    await checkedHomeBinding(binding, job, launch, operatingRoot);
    const { git: read } = hostRepositoryReads(binding.projectRoot, env, 'SIGTERM');
    const { worktree } = await checkedHomeJobCheckout(operatingRoot, binding.projectRoot, job.card, binding.repositoryId, read);
    return [{ path: worktree }];
  } catch {
    throw new HandoffRecordError("find this Home job's worktree", 'its launch, binding or registered job worktree could not be verified');
  }
}

async function listWorktrees(cwd, { env, git }) {
  if (typeof cwd !== 'string') throw new HandoffRecordError('list the worktrees', 'the hook payload carries no string cwd');
  // Null on Windows when no absolute PATH entry holds git.exe; a bare name would search the worktree first.
  if (git === null) throw new HandoffRecordError('list the worktrees', 'no git.exe in an absolute PATH entry');
  // Loaded only on a builder path, so every other tool call skips the job-cards module and its imports.
  const { parseWorktreeList } = await import('./job-cards.mjs');
  const listed = spawnSync(git, ['worktree', 'list', '--porcelain', '-z'], { cwd, env, encoding: 'utf8' });
  if (listed.error) throw new HandoffRecordError('list the worktrees', /** @type {NodeJS.ErrnoException} */ (listed.error).code);
  if (listed.status !== 0) throw new HandoffRecordError('list the worktrees', `git exited ${listed.status ?? listed.signal}`);
  const worktrees = parseWorktreeList(listed.stdout);
  if (worktrees === null) throw new HandoffRecordError('list the worktrees', 'git printed an unreadable worktree list');
  return worktrees;
}

// Each worktree's copy of one record, as { path, text, worktree } with the worktree's listing, in worktree-list order.
function findRecords(worktrees, names) {
  try {
    return worktrees
      .map((worktree) => ({ worktree, record: containedEntry(worktree.path, [...HANDOFF_DIRS, ...names]) }))
      .filter(({ record }) => record.entry !== null)
      .map(({ worktree, record }) => ({ path: record.path, text: readContainedEntry(record), worktree }));
  } catch (error) {
    if (error instanceof ContainedReadError) throw new HandoffRecordError(error.step, error.cause);
    throw error;
  }
}

// Writes a new record; false when one is already there.
function createRecord(path, text) {
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (error) {
    throw new HandoffRecordError(`write ${path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
  }
  try {
    writeFileSync(path, text, { flag: 'wx' });
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') return false;
    throw new HandoffRecordError(`write ${path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
  }
}

// A builder thread acts only on the one bound record that passes the shared check.
async function enforceBuilderThread(p, listing, checkHandoff) {
  if (!isRecordId(p.session_id) || !isRecordId(p.agent_id)) return refusal(BAD_IDS);
  try {
    const bound = findRecords(await handoffWorktrees(p, listing), [p.session_id, `${p.agent_id}.md`]);
    if (bound.length !== 1) return refusal(UNBOUND);
    const result = checkHandoff({ subagent_type: p.agent_type, prompt: bound[0].text });
    return result.ok ? ALLOW : refusal(result.reason);
  } catch (error) {
    if (error instanceof HandoffRecordError) return refusal(error.message);
    throw error;
  }
}

// A starting builder takes this session's one pending record as its own and is shown it; SubagentStart cannot block.
async function bindBuilderThread(p, listing) {
  if (!isRecordId(p.session_id) || !isRecordId(p.agent_id)) return NOTE;
  try {
    const pending = findRecords(await handoffWorktrees(p, listing), [p.session_id, 'pending.md']);
    if (pending.length !== 1) return NOTE;
    const [{ path, text, worktree }] = pending;
    try {
      renameSync(path, join(dirname(path), `${p.agent_id}.md`));
    } catch {
      return NOTE;
    }
    return { status: 0, stdout: BOUND + text, stderr: '', bound: { worktree: worktree.path, session: p.session_id, builder: p.agent_id, text } };
  } catch (error) {
    if (error instanceof HandoffRecordError) return NOTE;
    throw error;
  }
}

// A builder dispatch passes only with one saved handoff that passes the shared check, and that handoff becomes pending.
async function gateBuilderDispatch(p, listing, checkHandoff) {
  const task = p.tool_input.task_name;
  if (!isRecordId(task)) return refusal(BAD_TASK);
  if (!isRecordId(p.session_id)) return refusal(BAD_IDS);
  try {
    const worktrees = await handoffWorktrees(p, listing);
    const sources = findRecords(worktrees, [`${task}.md`]);
    if (sources.length === 0) return refusal(NO_SOURCE(task));
    if (sources.length > 1) return refusal(AMBIGUOUS(task, sources.map(({ path }) => path).join(', ')));
    // This lookup also checked the folders the pending record below is written under.
    const waiting = findRecords(worktrees, [p.session_id, 'pending.md']);
    if (waiting.length > 0) return refusal(PENDING(waiting[0].path));
    const [source] = sources;
    const result = checkHandoff({ subagent_type: p.tool_input.agent_type, prompt: source.text });
    if (!result.ok) return refusal(result.reason);
    const pending = join(dirname(source.path), p.session_id, 'pending.md');
    if (!createRecord(pending, source.text)) return refusal(PENDING(pending));
    try {
      unlinkSync(source.path);
    } catch (error) {
      try {
        unlinkSync(pending);
      } catch (cleanup) {
        throw new HandoffRecordError(`remove ${pending}`, /** @type {NodeJS.ErrnoException} */ (cleanup).code);
      }
      throw new HandoffRecordError(`remove ${source.path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
    }
    return ALLOW;
  } catch (error) {
    if (error instanceof HandoffRecordError) return refusal(error.message);
    throw error;
  }
}
