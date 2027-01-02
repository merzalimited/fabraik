// Job startup and the ordinary Bash hooks witness the original checkout before cleanup can claim its identity.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { herdrCommand, jobTerminalListing, LAUNCH_PROGRAM, readRecord } from './board-claim.mjs';
import { lockLeadFile } from './cap-lock.mjs';
import { nativeBindIdentity } from './checkout-context.mjs';
import { checkedBindingIdentity, checkedCodexPlacement, checkedHomeBinding, checkedHomeJobCheckout, checkedStandaloneBinding,
  jobLaunchMarks, readCodexBinding } from './herdr-binding.mjs';
import { checkedJobCheckout, deliveryProcessStart, integrationGitDir } from './herdr-checkout.mjs';
import { coordinatorTerminals, foregroundProgram, herdrLaunchArgv, listSpaces } from './herdr-roster.mjs';
import { gitEnvironment, longRealpath } from './factory-sync.mjs';
import { isGitHubLogin, runGh } from './gh-exec.mjs';
import { deliveryOriginSlug, localHomeProject } from './home-project.mjs';
import { readOrigin } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { nativeCodexLaunch, proveCodexRecord } from './process-inspection.mjs';
import { isCanonicalLeadFolder, managedPath, readManagedRecordSnapshot, readWorktreeRecords } from './pre-approved-run.mjs';
import { CLAUDE_SESSION, EFFORT_LEVELS, LOCAL_HERDR_TERMINAL, MODEL_NAME } from './runtimes.mjs';
import { STORE, verifyJobPin } from './workflow-pin.mjs';

const hash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const RUN_START = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const FULL_COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const WITNESS_KEY = /^[a-f0-9]{64}$/;
const generationKey = (address, created, parent, folder) => hash(JSON.stringify([address, created, parent, folder]));
// The labels a resumed session's replacement must carry with the same values as the records it replaces. A home's
// Coordinator resumes its projects' jobs by them, so they change only with this home coordinator contract.
export const RESUMED_LABELS = ['fabraik.card', 'fabraik.session', 'fabraik.runstart', 'fabraik.workflow', 'fabraik.model', 'fabraik.effort'];

function directoryIdentity(path) {
  const entry = lstatSync(path, { bigint: true });
  if (!managedPath(path) || !entry.isDirectory() || realpathSync.native(path) !== path || entry.ino <= 0n) {
    throw new Error('the checkout or Git administration directory is not physical');
  }
  return { path, dev: String(entry.dev), ino: String(entry.ino),
    birthtimeNs: entry.birthtimeNs > 0n ? String(entry.birthtimeNs) : null };
}

function createPrivateFolder(path) {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
  }
}

function accountState(path) {
  if (!managedPath(path)) throw new Error('the witness state path must be physical and absolute');
  if (!lstatSync(path, { throwIfNoEntry: false })) {
    accountState(dirname(path));
    createPrivateFolder(path);
  }
  const entry = lstatSync(path);
  if (!entry.isDirectory() || realpathSync.native(path) !== path || entry.uid !== process.getuid?.()
      || (entry.mode & 0o022) !== 0) throw new Error('the witness state directory is not physical and account-owned');
}

// The account's state folder and, outermost first, the private folders that lead to `root`'s witnesses.
function witnessFolders(root) {
  const state = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  const lead = join(state, 'fabraik-lead');
  const cleanup = join(lead, 'cleanup');
  const folder = join(cleanup, hash(root));
  return { state, folders: [lead, cleanup, folder], folder };
}

function requireLeadFolder(path) {
  if (!isCanonicalLeadFolder(path)) throw new Error(`${basename(path)} must be an owned, physical 0700 directory`);
}

function witnessFolder(root) {
  const { state, folders, folder } = witnessFolders(root);
  accountState(state);
  for (const path of folders) {
    createPrivateFolder(path);
    requireLeadFolder(path);
  }
  return folder;
}

function witnessSnapshot(path) {
  try {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw witnessFault(new Error(`${basename(path)} is a symbolic link`), 'linked');
    }
    return readManagedRecordSnapshot(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
}

const nativeId = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

// A hidden finished generation could own a target that otherwise appears safe to remove.
export async function readCleanupTerminals(hc, labels = []) {
  const { terminals, hiddenFinished } = await jobTerminalListing(hc, labels, true);
  if (hiddenFinished !== 0) throw new Error('the native terminal inventory is incomplete: hc ls did not confirm zero hidden finished records');
  return terminals;
}

function terminalPlacements(spaces, wake) {
  return spaces.flatMap((space) => space.tabs.flatMap((tab) => {
    if (!nativeId(space.id) || !nativeId(tab.id) || !Array.isArray(tab.terminals)
        || tab.terminals.some((entry) => !nativeId(entry?.terminal) || !nativeId(entry?.pane))) {
      throw new Error(`herdr-app ls has an unreadable ${wake ? '' : 'local '}terminal placement`);
    }
    return tab.terminals.map(({ terminal, pane }) => ({ space, tab, address: terminal, pane }));
  }));
}

const cardOfTab = ({ tab }) => Number(/^job ([1-9]\d*)$/.exec(tab.name)?.[1]);
const cardOfTerminal = ({ name, labels }) => Number(labels?.['fabraik.card'] ?? /-job-([1-9]\d*)$/.exec(name)?.[1]);
const placementOf = ({ space, tab, pane }) => ({ space: space.id, tab: tab.id, pane });
const validRunStart = (value) => typeof value === 'string' && RUN_START.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value.replace('Z', '.000Z');

// `launchRoot` is the folder the job was launched in: the Home for an enrolled project's sweep, `root` otherwise.
async function readNativeGeneration(hc, root, launchRoot, card, address, listed, placement, { stopping = false } = {}) {
  const native = await readRecord(hc, address, 'verify the cleanup generation', (value) => value);
  const { labels, parent, created_ms: created, cwd, state } = native ?? {};
  const finishing = stopping && listed.state === 'live' && state === 'finished';
  if (native?.address !== address || native.keep !== true || cwd !== launchRoot || listed.cwd !== cwd || listed.parent !== parent
      || !['live', 'finished'].includes(state) || (listed.state !== state && !finishing) || !positiveInteger(created)
      || !LOCAL_HERDR_TERMINAL.test(parent) || parent === address
      || (listed.created_ms !== undefined && listed.created_ms !== created)
      || labels?.['fabraik.role'] !== 'job' || labels['fabraik.card'] !== String(card)
      || labels['herdr.space'] !== placement.space || labels['fabraik.space'] !== placement.space || labels['herdr.tab'] !== placement.tab) {
    throw new Error('the native record does not match the associated cleanup generation');
  }
  const runStart = labels['fabraik.runstart'];
  if (!validRunStart(runStart)) throw new Error('the native generation has no valid run start');
  const runtime = labels['fabraik.runtime'] === 'codex' ? 'codex' : 'claude';
  let sessionId = labels['fabraik.session'];
  if (runtime === 'codex') {
    // A home's Codex job is bound where it was launched, and its version 2 binding names the clone it works in.
    const binding = readCodexBinding({ root: launchRoot, address });
    if (sessionId !== undefined || (binding.version === 2 ? binding.projectRoot : binding.root) !== root || binding.card !== card || binding.terminalCreatedMs !== created
        || binding.parentAddress !== parent || binding.runStart !== runStart) throw new Error('the native generation conflicts with the Codex binding');
    sessionId = binding.threadId;
  } else if (labels['fabraik.runtime'] !== undefined || !CLAUDE_SESSION.test(sessionId ?? '')) {
    throw new Error('the native generation has no authenticated runtime session');
  }
  return { raw: native, finished: listed.state === 'finished' && state === 'finished',
    generation: generationKey(address, created, parent, cwd), placement, fields: {
    version: 1, root, card, terminalAddress: address, terminalCreatedMs: created, parentAddress: parent,
    launchFolder: cwd, runStart, runtime, sessionId,
  } };
}

async function readNativeInventory(root, launch, herdrApp, hc, wake) {
  const [spaces, terminals] = wake ? await readWakeInventories(herdrApp, hc)
    : [await listSpaces(herdrApp), await readCleanupTerminals(hc)];
  const local = spaces.filter(({ machine }) => machine === null);
  const project = local.filter(({ folder }) => folder === root);
  if (project.length > 1 || terminals.some(({ address, cwd, state }) => LOCAL_HERDR_TERMINAL.test(address)
      && (!managedPath(cwd) || !['live', 'finished'].includes(state)))) {
    throw new Error('the native terminal inventory has ambiguous or unreadable local records');
  }
  const placements = terminalPlacements(wake ? spaces : local, wake);
  const scope = placements.filter(({ space }) => space === project[0]);
  const tabs = spaces.flatMap((space) => space.tabs.map((tab) => ({ space, tab })));
  const unique = (ids) => ids.every(nativeId) && new Set(ids).size === ids.length;
  if (wake && (!unique(spaces.map(({ id }) => id)) || !unique(tabs.map(({ tab }) => tab.id))
      || !unique(placements.map(({ address }) => address)) || !unique(placements.map(({ pane }) => pane))
      || !unique(terminals.map(({ address }) => address)))) {
    throw new Error('the native inventories do not have globally unique identities');
  }
  // A terminal launched in the job's launch folder; at a Home, only one hc's label filter lists with the enrolled project's
  // repository ID, so another project's job of the same card number is never a candidate.
  const labelled = launch.repositoryId === undefined ? undefined
    : new Set((await readCleanupTerminals(hc, [`fabraik.repository=${launch.repositoryId}`])).map(({ address }) => address));
  const launchedHere = (row) => row.cwd === launch.root && (labelled === undefined || labelled.has(row.address));
  const addressesForCard = (card, path) => new Set([
    ...terminals.filter((row) => (launchedHere(row) || row.cwd === path) && cardOfTerminal(row) === card),
    ...scope.filter((entry) => cardOfTab(entry) === card),
  ].map(({ address }) => address));
  return { spaces, terminals, project: project[0], placements, scope, tabs, launchedHere, addressesForCard };
}

async function readWakeInventories(herdrApp, hc) {
  // Read both even when one source fails, so an effect's other readback is still observed.
  const [app, core] = await Promise.allSettled([listSpaces(herdrApp), readCleanupTerminals(hc)]);
  if (app.status === 'rejected') throw app.reason;
  if (core.status === 'rejected') throw core.reason;
  return /** @type {const} */ ([app.value, core.value]);
}

/** @param {{ root: string, repositoryId?: string }} launch */
async function localNativeInventory(root, launch, wake) {
  const hc = herdrCommand('hc', 5000);
  const herdrApp = herdrCommand('herdr-app', 5000);
  const inventory = () => readNativeInventory(root, launch, herdrApp, hc, wake);
  const { spaces, terminals, project, placements, scope, launchedHere, addressesForCard } = await inventory();
  const here = terminals.filter(launchedHere);
  return {
    cards: new Set([...scope.map(cardOfTab), ...here.map(cardOfTerminal)].filter(positiveInteger)),
    addressForCard(card, path) {
      const addresses = addressesForCard(card, path);
      return addresses.size === 1 ? [...addresses][0] : undefined;
    },
    async match(card, path, pending) {
      const addresses = addressesForCard(card, path);
      if (!addresses.size && !pending) return undefined;
      const [address] = addresses;
      const found = placements.filter((entry) => entry.address === address);
      const [place] = found;
      const listed = terminals.filter((entry) => entry.address === address);
      if (addresses.size !== 1 || !LOCAL_HERDR_TERMINAL.test(address) || listed.length !== 1 || found.length !== 1
          || place.space !== project || cardOfTab(place) !== card || placements.filter(({ pane }) => pane === place.pane).length !== 1
          || spaces.filter(({ id }) => id === place.space.id).length !== 1
          || spaces.flatMap(({ tabs }) => tabs).filter(({ id }) => id === place.tab.id).length !== 1) {
        throw new Error('the associated native generation and pane do not have a unique placement');
      }
      return readNativeGeneration(hc, root, launch.root, card, address, listed[0], placementOf(place));
    },
    inspect: (checkpoint, witness, options) => inspectWakeGeneration(inventory, hc, launch.root, checkpoint, witness, options),
    hc,
    herdrApp,
  };
}

const agreesWithWitness = (match, witness) => Object.entries(match.fields).every(([key, value]) => witness[key] === value);

async function inspectWakeGeneration(inventory, hc, launchRoot, checkpoint, witness, { stopping = false } = {}) {
  const address = witness.terminalAddress;
  const { placement, card, generation } = checkpoint;
  const { spaces, terminals, placements, tabs, project, addressesForCard } = await inventory();
  const refuse = () => new Error('the saved native generation or pane has been replaced or is ambiguous');
  const candidates = addressesForCard(card, witness.worktree.path);
  const related = placements.filter((entry) => entry.address === address || entry.pane === placement.pane);
  const [place] = related;
  const savedTab = tabs.find(({ tab }) => tab.id === placement.tab);
  if ([...candidates].some((candidate) => candidate !== address)
      || (savedTab && (savedTab.space !== project || savedTab.space.id !== placement.space || cardOfTab(savedTab) !== card))
      || related.length > 1 || (place && (place.address !== address || place.space !== project
        || !isDeepStrictEqual(placementOf(place), placement)))) throw refuse();

  const listed = terminals.find((row) => row.address === address);
  if (!listed) {
    if (stopping) throw new Error('the original generation is missing after hc kill');
    if (place) throw refuse();
    return { place, raw: undefined, spaces, terminals, placements, project, savedTab };
  }
  // The pane can disappear before the just-stopped record settles.
  if (!place && listed.state !== 'finished' && !stopping) throw refuse();
  const match = await readNativeGeneration(hc, witness.root, launchRoot, card, address, listed, placement, { stopping });
  if (match.generation !== generation || !agreesWithWitness(match, witness)) throw refuse();
  return { place, raw: match.raw, finished: match.finished, spaces, terminals, placements, project, savedTab };
}

function requireNoLiveDescendants({ terminals, placements, project }, { terminalAddress: address, parentAddress, root, worktree }) {
  const records = new Map(terminals.map((row) => [row.address, row]));
  // Wake mode refuses duplicate placement addresses, so each address has at most one space.
  const spaceOf = new Map(placements.map(({ address: placed, space }) => [placed, space]));
  const ownFolder = (folder) => [root, worktree.path].some((path) => folder === path || folder.startsWith(path + sep));
  const lineage = new Set();
  for (let up = parentAddress; up != null && !lineage.has(up); up = records.get(up)?.parent) lineage.add(up);
  for (const row of terminals) {
    if (row.address === address || row.state === 'finished') continue;
    const seen = new Set([row.address]);
    const chain = [row];
    let parent = row.parent;
    while (parent != null) {
      if (parent === address) {
        throw new Error(`native descendant ${row.address} is live or unreadable`);
      }
      // Known limit: a working folder spelled through a symbolic link into the project is compared as spelled, not resolved.
      // Herdr places a terminal independently of its parent, so an orphan's placement clears it only when nothing on its chain touches this project or the job's own ancestry.
      if (typeof parent === 'string' && LOCAL_HERDR_TERMINAL.test(parent) && !records.has(parent) && spaceOf.get(row.address)?.machine === null
          && spaceOf.get(parent) !== project && !lineage.has(parent)
          && chain.every((r) => LOCAL_HERDR_TERMINAL.test(r.address))
          && !chain.some((r) => ownFolder(r.cwd) || spaceOf.get(r.address) === project
            || lineage.has(r.address))) break;
      const ancestor = records.get(parent);
      if (!nativeId(parent) || !ancestor || seen.has(parent)) {
        throw new Error(`the native parent chain of ${row.address} is unreadable`);
      }
      seen.add(parent);
      chain.push(ancestor);
      parent = ancestor.parent;
    }
  }
}

// A job's live proofs carry its worktree path as a label. Herdr removes each one when it ends, so the sweep only reads them.
async function readEndedProofs(hc, { worktree }) {
  const proofs = await readCleanupTerminals(hc, [`fabraik.proof=${worktree.path}`]);
  const open = proofs.find(({ state }) => state !== 'finished');
  if (open) throw new Error(`live proof ${open.address} has not ended or is unreadable`);
  return proofs;
}

function nativeFailure(command, result) {
  if (result.code !== 0) throw new Error(`${command} failed: ${result.stderr.trim() || `exit ${result.code}`}`);
}

async function observeNativeEffect(command, args, inspect) {
  let readback;
  try {
    nativeFailure(args[0], await command(args));
  } finally {
    readback = await inspect();
  }
  return readback;
}

// The physical identity can remain in the record after the named entry has been removed.
const validIdentity = (entry) => entry && Object.keys(entry).length === 4 && managedPath(entry.path)
  && typeof entry.dev === 'string' && /^(?:0|[1-9]\d*)$/.test(entry.dev)
  && typeof entry.ino === 'string' && /^[1-9]\d*$/.test(entry.ino)
  && (entry.birthtimeNs === null || typeof entry.birthtimeNs === 'string' && /^[1-9]\d*$/.test(entry.birthtimeNs));

function targetIdentity(path) {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!entry) return null;
  const physical = entry.isSymbolicLink() ? join(longRealpath(dirname(path)), basename(path)) : longRealpath(path);
  if (!managedPath(path) || physical !== path || entry.ino <= 0n) throw new Error(`the cleanup target ${path} has no physical identity`);
  return { path, dev: String(entry.dev), ino: String(entry.ino), birthtimeNs: entry.birthtimeNs > 0n ? String(entry.birthtimeNs) : null };
}

function branchIdentity(git, card, tip) {
  const path = git(['rev-parse', '--path-format=absolute', '--git-path', `logs/refs/heads/job/${card}`]).trim();
  if (!managedPath(path)) throw new Error('the job branch reflog path is unreadable');
  const identity = targetIdentity(path);
  if (!identity && tip === null) return null;
  if (!identity || tip === null || identity.birthtimeNs === null) throw new Error('the job branch incarnation is unavailable');
  const entry = lstatSync(path, { bigint: true });
  if (!entry.isFile() || entry.nlink !== 1n) throw new Error('the job branch reflog is linked or is not a regular file');
  const digest = createHash('sha256').update(readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW })).digest('hex');
  if (!isDeepStrictEqual(targetIdentity(path), identity)) throw new Error('the job branch reflog changed during its read');
  return { identity, digest };
}

/** @typedef {{ liveStopAllowed: (raw: unknown, witness: { runtime: 'claude' | 'codex', sessionId?: string }, selector: { cls?: string } | undefined) => (() => void) | undefined, print: (line: string) => void }} CleanupWake */
/** @typedef {{ folder: string, root: ReturnType<typeof directoryIdentity>, launchRoot: string, origin: string, native: Awaited<ReturnType<typeof localNativeInventory>>, verifyRoot: () => string, wake?: CleanupWake, pendingCards?: number[] }} LocalCleanupScope */

// The same lock protects the first durable record and the existing local effect checks. `launch`, given only for an
// enrolled project's Home sweep, names the Home its jobs were launched in and the repository ID their terminals carry.
/** @param {CleanupWake} [wake] @param {{ root: string, repositoryId: string }} [launch] */
export async function withLocalCleanup(root, git, work, held, wake, launch) {
  try {
    const first = directoryIdentity(root);
    const folder = witnessFolder(root);
    const lock = await lockLeadFile(join(folder, 'cleanup.lock'));
    if (!lock) throw new Error('the repository cleanup.lock is held');
    try {
      const verifyRoot = () => {
        lock.check();
        if (!isCanonicalLeadFolder(folder)) throw new Error('the cleanup state directory is no longer owned and private');
        if (!isDeepStrictEqual(first, directoryIdentity(root))) throw new Error('the integration root identity changed');
        integrationGitDir(root, git);
        return deliveryOriginSlug(readOrigin({ git })).toLowerCase();
      };
      const origin = verifyRoot();
      const launchRoot = launch?.root ?? root;
      const native = await localNativeInventory(root, launch ?? { root }, wake);
      const pendingCards = wake && readdirSync(folder).map((name) => Number(/^card-([1-9]\d*)\.json$/.exec(name)?.[1])).filter(positiveInteger);
      return await work({ folder, root: first, launchRoot, origin, native, verifyRoot, ...(wake && { wake, pendingCards }) });
    } finally {
      lock.release();
    }
  } catch (error) {
    return held(/** @type {Error} */ (error).message);
  }
}

function linkedAdmin(root, path, git) {
  const [top, admin, common, ...extra] = git(['-C', path, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir']).trimEnd().split('\n');
  if (extra.length || top !== path || common !== join(root, '.git') || admin === common || admin === path || !managedPath(admin)) {
    throw new Error('the checkout and its Git administration directory have an unverified association');
  }
  return admin;
}

const optionalCommit = (commit) => commit === null || typeof commit === 'string' && FULL_COMMIT.test(commit);
const validTemporaryCommit = (entry) => managedPath(entry?.path) && typeof entry.head === 'string' && FULL_COMMIT.test(entry.head);
const targetKey = ({ kind, path }) => `${kind}\0${path}`;

function validateCheckpoint(pending, scope, card, match, witness) {
  const { commits, targets } = pending;
  if (pending.version !== 1 || pending.card !== card || pending.origin !== scope.origin || !isDeepStrictEqual(pending.root, scope.root)
      || pending.generation !== match.generation || !isDeepStrictEqual(pending.placement, match.placement)) {
    throw new Error('the pending checkpoint conflicts with the repository, origin or native placement');
  }
  if (!optionalCommit(commits?.head) || !optionalCommit(commits?.tip) || !Array.isArray(commits.temporary)
      || !commits.temporary.every(validTemporaryCommit) || new Set(commits.temporary.map(({ path }) => path)).size !== commits.temporary.length
      || !isDeepStrictEqual(targets?.worktree, witness.worktree) || !isDeepStrictEqual(targets?.gitAdmin, witness.gitAdmin)
      || (commits.tip === null ? targets.branch !== null : !validIdentity(targets.branch?.identity) || !WITNESS_KEY.test(targets.branch.digest))
      || !Array.isArray(targets.paths) || !targets.paths.every((entry) => entry && ['temporary', 'temporary worktree', 'scratch', 'outer folder', 'run folder'].includes(entry.kind)
        && validIdentity(entry.identity) && entry.identity.path === entry.path)
      || new Set(targets.paths.map(targetKey)).size !== targets.paths.length) throw new Error('the pending checkpoint has an invalid target or commit record');
}

function validWakeWitness(witness, scope, card, generation) {
  const { terminalAddress: address, terminalCreatedMs: created, parentAddress: parent, launchFolder: folder } = witness;
  return witness.version === 1 && witness.root === scope.root.path && witness.card === card && folder === scope.launchRoot
    && typeof address === 'string' && LOCAL_HERDR_TERMINAL.test(address) && positiveInteger(created)
    && typeof parent === 'string' && LOCAL_HERDR_TERMINAL.test(parent) && parent !== address
    && validRunStart(witness.runStart) && (witness.runtime === 'claude' ? CLAUDE_SESSION.test(witness.sessionId)
      : witness.runtime === 'codex' && nativeId(witness.sessionId))
    && generationKey(address, created, parent, folder) === generation;
}

export function wakeRetirement({ wake, native, checkpoint, witness, verifyBefore, verifyAbsent, clear }) {
  const { terminalAddress: address } = witness;
  const { placement } = checkpoint;
  const inspect = () => native.inspect(checkpoint, witness);
  const stopped = (phase) => {
    if (phase.raw && phase.raw.state !== 'finished') throw new Error('the original generation is still live');
    return phase;
  };

  return {
    async beforeLocal() {
      verifyBefore();
      await readEndedProofs(native.hc, witness);
      const phase = await inspect();
      if (phase.raw?.state !== 'live') {
        requireNoLiveDescendants(phase, witness);
        return;
      }
      const report = await native.hc(['read', address, '--lines', '40']);
      nativeFailure('hc read', report);
      if (report.stdout.trim()) wake.print(report.stdout.trim());
      const current = await inspect();
      if (!current.raw) throw new Error('the live generation disappeared before it could be stopped');
      const recheck = current.raw.state === 'live' ? wake.liveStopAllowed(current.raw, witness, checkpoint.selector) : undefined;
      if (current.raw.state === 'live' && !recheck) throw new Error('the live job has no verified idle or done runtime or restored shell');
      requireNoLiveDescendants(current, witness);
      if (current.raw.state === 'finished') return;
      // Known limit: the delivery checks run after the status read above, so a job that starts working during them is
      // still stopped (#465).
      verifyBefore();
      // A live job's admission proof is checked again directly before the stop.
      try {
        recheck?.();
      } catch {
        throw new Error("the live job's process proof no longer holds before its stop");
      }
      const inspectStopping = () => native.inspect(checkpoint, witness, { stopping: true });
      let after = await observeNativeEffect(native.hc, ['kill', address], inspectStopping);
      for (let rereads = 0; !after.finished && rereads < 2; rereads++) {
        await delay(250);
        after = await inspectStopping();
      }
      if (!after.finished) throw new Error('the original generation is still live');
      requireNoLiveDescendants(after, witness);
      wake.print(`sweep terminal ${address}: stopped`);
    },
    async retire() {
      const proofs = await readEndedProofs(native.hc, witness);
      let phase = stopped(await inspect());
      requireNoLiveDescendants(phase, witness);
      if (phase.place) {
        if (!phase.place.space.tabs.some(({ id }) => id !== placement.tab)) {
          throw new Error('closing the saved pane could close the last tab in its space');
        }
        const action = ['do', 'pane.close', JSON.stringify({ pane: placement.pane })];
        verifyAbsent();
        phase = stopped(await observeNativeEffect(native.herdrApp, action, inspect));
        if (phase.place) throw new Error('pane.close did not remove the saved pane');
        wake.print(phase.savedTab ? `sweep pane ${placement.pane}: closed; retained other content in tab ${placement.tab}`
          : `sweep pane ${placement.pane}: closed`);
      }
      if (phase.raw) {
        phase = stopped(await inspect());
        if (phase.place) throw new Error('the saved pane reappeared before native record removal');
        if (phase.raw) {
          requireNoLiveDescendants(phase, witness);
          verifyAbsent();
          phase = stopped(await observeNativeEffect(native.hc, ['rm', address], inspect));
        }
      }
      if (phase.place || phase.raw) throw new Error('the native inventories did not confirm retirement');
      const final = await inspect();
      if (final.place || final.raw) throw new Error('the saved native generation or pane reappeared before proof clearance');
      requireNoLiveDescendants(final, witness);
      const kept = proofs.length === 0 ? proofs : await readEndedProofs(native.hc, witness);
      verifyAbsent();
      clear();
      wake.print(`sweep terminal ${address}: retired`);
      for (const { address: proof } of kept) {
        wake.print(`sweep proof ${proof}: kept: finished record; remove it with hc rm ${proof}`);
      }
      for (const { id, folder, machine } of final.spaces) {
        if (machine === null && folder === witness.worktree.path) wake.print(`sweep space ${id}: kept: still open at ${folder}`);
      }
    },
  };
}

// Re-read an authenticated witness even on retries, since the checkpoint's path cannot vouch for the original checkout.
/** @param {LocalCleanupScope} scope */
export async function localCleanupProof(scope, observation, git, reserveOuter) {
  const { card, path, commits, selector, classify } = observation;
  const { folder, root, origin, native, verifyRoot, wake } = scope;
  const pendingPath = join(folder, `card-${card}.json`);
  const saved = witnessSnapshot(pendingPath);
  if (saved && (!saved.value || typeof saved.value !== 'object' || !WITNESS_KEY.test(saved.value.generation))) {
    throw new Error('the pending checkpoint has an invalid generation');
  }
  const replay = wake && saved;
  const match = replay ? undefined : await native.match(card, path, saved);
  if (!match && !replay) return undefined;

  const generation = replay ? replay.value.generation : match?.generation;
  const witnessPath = join(folder, `witness-${generation}.json`);
  let witnessed;
  try {
    witnessed = witnessSnapshot(witnessPath);
  } catch (error) {
    if (/** @type {{ witnessFault?: string }} */ (error).witnessFault === 'linked') {
      throw new Error('the original checkout witness is a symbolic link');
    }
    throw new Error('the original checkout witness is unreadable or malformed');
  }
  if (!witnessed) throw new Error('the original checkout witness is missing for this terminal generation. See Owner-approved manual cleanup');
  const witness = witnessed.value;
  if (!witness || Object.keys(witness).length !== 13) throw new Error('the original checkout witness is unreadable or malformed');
  if (witness.origin !== origin) throw new Error('the original checkout witness does not match the repository origin');
  if (!validIdentity(witness.worktree)) throw new Error('the original checkout witness has an invalid worktree identity');
  if (!validIdentity(witness.gitAdmin)) throw new Error('the original checkout witness has an invalid Git administration directory identity');
  if ((match && !agreesWithWitness(match, witness))
      || (replay && !validWakeWitness(witness, scope, card, generation))) {
    throw new Error('the original checkout witness does not match this terminal generation');
  }
  const placement = replay ? replay.value.placement : match?.placement;
  if (replay && (!placement || Object.keys(placement).length !== 3
      || ![placement.space, placement.tab, placement.pane].every(nativeId))) {
    throw new Error('the pending checkpoint has an invalid native placement');
  }
  if (saved) validateCheckpoint(saved.value, scope, card, { generation, placement }, witness);
  reserveOuter(dirname(witness.worktree.path));
  for (const { kind, path } of saved?.value.targets.paths ?? []) if (kind === 'outer folder') reserveOuter(path);
  if (!observation.effects && !replay) return undefined;
  if (!selector && !saved) throw new Error('the associated cleanup has no fresh delivery and receipt proof');

  if (path === undefined && !saved || path !== undefined && path !== witness.worktree.path) {
    throw new Error('the witnessed checkout is unavailable or does not match the registered worktree');
  }
  if (!optionalCommit(commits.head) || !optionalCommit(commits.tip) || !commits.temporary.every(validTemporaryCommit)) {
    throw new Error('the original cleanup commits could not be read');
  }

  const requireSame = (before, after, subject) => {
    if (!isDeepStrictEqual(before, after)) throw new Error(`${subject} identity changed from the original cleanup proof`);
  };
  const requireSnapshot = (path, expected) => {
    const state = witnessSnapshot(path);
    if (!state || state.dev !== expected.dev || state.ino !== expected.ino || !state.bytes.equals(expected.bytes)) {
      throw new Error(`${basename(path)} changed after it was checked`);
    }
  };
  const verifyRepository = () => {
    if (verifyRoot() !== origin) throw new Error('the integration root origin changed');
    requireSnapshot(witnessPath, witnessed);
  };
  const physical = () => {
    verifyRepository();
    if (path === undefined) {
      if (targetIdentity(witness.worktree.path) || targetIdentity(witness.gitAdmin.path)) {
        throw new Error('an original checkout or Git administration identity survives without its registration');
      }
    } else {
      requireSame(witness.worktree, directoryIdentity(path), 'the checkout');
      requireSame(witness.gitAdmin, directoryIdentity(linkedAdmin(root.path, path, git)), 'the checkout Git administration directory');
    }
    return branchIdentity(git, card, commits.tip);
  };
  const branch = physical();
  const current = observation.paths.flatMap((entry) => {
    const identity = targetIdentity(entry.path);
    if (!identity) {
      if (entry.required) throw new Error(`${entry.kind} ${entry.path} has no readable identity`);
      return [];
    }
    if (entry.expected !== undefined && `${identity.dev}:${identity.ino}` !== entry.expected) {
      throw new Error(`${entry.kind} ${entry.path} changed identity`);
    }
    if (identity.birthtimeNs === null) throw new Error(`${entry.kind} ${entry.path} has no readable incarnation`);
    return [{ kind: entry.kind, path: entry.path, identity }];
  });
  const proposed = { version: 1, root, origin, card, generation, placement, commits, selector,
    targets: { worktree: witness.worktree, gitAdmin: witness.gitAdmin, branch, paths: current } };
  const checkpoint = saved?.value ?? proposed;
  if (wake && (typeof checkpoint.commits.head !== 'string' || !FULL_COMMIT.test(checkpoint.commits.head))) {
    throw new Error('the pending checkpoint has no original registered HEAD');
  }
  const prior = new Map(checkpoint.targets.paths.map((entry) => [targetKey(entry), entry.identity]));
  const verify = () => {
    requireSame(branch, physical(), 'the job branch reflog');
    for (const { path, identity } of checkpoint.targets.paths) {
      const present = targetIdentity(path);
      if (present) requireSame(identity, present, path);
    }
  };
  const verifyDelivery = () => {
    const fresh = classify(checkpoint.commits);
    if (!fresh || !isDeepStrictEqual(checkpoint.selector, fresh)) throw new Error('fresh delivery proof conflicts with the original cleanup checkpoint');
  };
  if (saved) {
    if (commits.head !== null && commits.head !== checkpoint.commits.head || commits.tip !== null && commits.tip !== checkpoint.commits.tip) {
      throw new Error('the registered HEAD or branch tip conflicts with the original cleanup commits');
    }
    if (branch) requireSame(checkpoint.targets.branch, branch, 'the job branch reflog');
    for (const entry of commits.temporary) {
      if (!checkpoint.commits.temporary.some((original) => isDeepStrictEqual(entry, original))) {
        throw new Error(`temporary worktree ${entry.path} is outside the original cleanup commits`);
      }
    }
    for (const entry of current) requireSame(prior.get(targetKey(entry)), entry.identity, entry.path);
    verifyDelivery();
    requireSnapshot(pendingPath, saved);
  }
  const settled = saved ?? publishCleanupRecord(pendingPath, Buffer.from(`${JSON.stringify(proposed)}\n`, 'utf8'), () => {
    verifyDelivery();
    verify();
  });
  const verifyLocal = () => {
    requireSnapshot(pendingPath, settled);
    verify();
  };
  const verifyAbsent = () => {
    verifyDelivery();
    verifyRepository();
    requireSnapshot(pendingPath, settled);
    observation.assertLocalAbsent(checkpoint);
    const { worktree, gitAdmin, branch, paths } = checkpoint.targets;
    for (const { path } of [worktree, gitAdmin, ...paths, ...(branch ? [branch.identity] : [])]) {
      if (targetIdentity(path)) throw new Error(`the original local cleanup target ${path} is still present`);
    }
  };
  return {
    paths: current,
    verifyDelivery,
    verify: verifyLocal,
    verifyScratch(path) {
      requireSnapshot(pendingPath, settled);
      const present = targetIdentity(path);
      if (present) requireSame(prior.get(targetKey({ kind: 'scratch', path })), present, path);
    },
    verifyBranch() {
      requireSnapshot(pendingPath, settled);
      verifyRepository();
      const originalTip = checkpoint.commits.tip;
      const tip = git(['rev-parse', '--verify', `refs/heads/job/${card}`]);
      if (tip !== `${originalTip}\n`) throw new Error('the job branch tip changed from the original cleanup proof');
      requireSame(checkpoint.targets.branch, branchIdentity(git, card, originalTip), 'the job branch reflog');
    },
    ...(wake && wakeRetirement({ wake, native, checkpoint, witness, verifyAbsent,
      verifyBefore() {
        verifyDelivery();
        verifyLocal();
      },
      clear() {
        const dir = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        try {
          verifyRepository();
          requireSnapshot(pendingPath, settled);
          unlinkSync(pendingPath);
          unlinkSync(witnessPath);
          fsyncSync(dir);
        } finally {
          closeSync(dir);
        }
      },
    })),
  };
}

// `witnessFault` names a known failure in code, so a caller can report it without printing anything the error holds.
const witnessFault = (error, fault) => Object.assign(error, { witnessFault: fault });

const WITNESS_CAUSES = new Map([
  ['native', 'the native Claude job or Bash event could not be verified'],
  ['launch', 'the Claude launch does not match its session and marks'],
  ['process', 'the Claude job process could not be verified'],
  ['ancestry', 'startup is not a descendant of the job process'],
  ['pin', 'the active Claude workflow pin could not be verified'],
  ['parent', 'the native Claude job parent could not be verified'],
  ['placement', 'the native Claude job and parent placement could not be verified'],
  ['checkout', 'the registered job checkout could not be verified'],
  ['changed', 'the checkout or Git administration directory changed'],
  ['generation', 'the job changed during registration'],
  ['lock', 'another cleanup holds the lock'],
  ['locking', 'the cleanup lock could not be verified'],
  ['existing', 'an existing witness is unreadable or conflicts'],
  ['publication', 'the checkout witness could not be published'],
]);

export const witnessCause = (fault) => WITNESS_CAUSES.get(fault);

/** @returns {never} */
function failWitness(fault) {
  throw witnessFault(new Error(witnessCause(fault)), fault);
}

// Preserve the original error for other callers. Claude reports only the fixed cause for the failed check.
/** @template T @param {string} fault @param {() => T} check @returns {T} */
function witnessCheck(fault, check) {
  try {
    return check();
  } catch (error) {
    throw witnessFault(error, fault);
  }
}

export function publishCleanupRecord(path, bytes, verify) {
  let present;
  try {
    present = witnessSnapshot(path);
  } catch (error) {
    throw witnessFault(/** @type {Error} */ (error), 'existing');
  }
  if (present) {
    if (!present.bytes.equals(bytes)) throw witnessFault(new Error(`an existing ${basename(path)} conflicts with this cleanup observation`), 'existing');
    return present;
  }

  const folder = dirname(path);
  const tmp = join(folder, `.${basename(path)}.${randomUUID()}`);
  const dir = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  let file;
  let published;
  try {
    file = openSync(tmp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    writeFileSync(file, bytes);
    fsyncSync(file);
    const { dev, ino } = fstatSync(file, { bigint: true });
    verify();
    const namedFolder = lstatSync(folder, { bigint: true });
    const openedFolder = fstatSync(dir, { bigint: true });
    if (namedFolder.dev !== openedFolder.dev || namedFolder.ino !== openedFolder.ino
        || lstatSync(path, { throwIfNoEntry: false })) throw new Error('the cleanup record destination changed during publication');
    renameSync(tmp, path);
    published = { dev, ino };
    fsyncSync(dir);
    const readback = readManagedRecordSnapshot(path);
    if (readback.dev !== dev || readback.ino !== ino || !readback.bytes.equals(bytes)) throw new Error('cleanup record readback changed');
    return readback;
  } catch (error) {
    // A failed publication leaves no record of our own, and never removes a replacement.
    if (published) {
      const named = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (named && named.dev === published.dev && named.ino === published.ino) {
        unlinkSync(path);
        fsyncSync(dir);
      }
    }
    throw error;
  } finally {
    if (file !== undefined) {
      closeSync(file);
      if (!published) unlinkSync(tmp);
    }
    closeSync(dir);
  }
}

function checkoutRecord(git, root, worktree, admin) {
  const origin = deliveryOriginSlug(readOrigin({ git })).toLowerCase();
  const jobOrigin = deliveryOriginSlug(readOrigin({ git: (args) => git(['-C', worktree, ...args]) })).toLowerCase();
  if (!/^[a-z0-9._-]+\/[a-z0-9._-]+$/.test(origin) || jobOrigin !== origin) {
    throw new Error('the checkout origin does not match the integration root');
  }
  const checkout = directoryIdentity(worktree);
  const gitAdmin = directoryIdentity(admin);
  if (checkout.dev === gitAdmin.dev && checkout.ino === gitAdmin.ino) throw new Error('the Git administration directory aliases the checkout');
  return { root, origin, checkout, gitAdmin };
}

// The witness of a job's checkout as it stands now: the file name of its generation, the exact bytes of its record and the
// `observed` checkout they hold.
function checkoutWitness({ root, card, terminalAddress, terminalCreatedMs, parentAddress, launchFolder, runStart, runtime, sessionId },
  { worktree, admin, git }) {
  const observed = checkoutRecord(git, root, worktree, admin);
  const { origin, checkout, gitAdmin } = observed;
  const record = { version: 1, root, origin, card, terminalAddress, terminalCreatedMs, parentAddress, launchFolder,
    runStart, runtime, sessionId, worktree: checkout, gitAdmin };
  return { name: `witness-${generationKey(terminalAddress, terminalCreatedMs, parentAddress, launchFolder)}.json`,
    bytes: Buffer.from(`${JSON.stringify(record)}\n`, 'utf8'), observed };
}

// Startup alone passes `expected`, the checkout and Git administration directory identities it took before verifying them,
// and `confirm`, its second proof of the job, awaited under the lock before the record is published.
/** @typedef {{ worktree: string, admin: string, git: (args: string[]) => string, verify: () => void,
 *   expected?: ReturnType<typeof directoryIdentity>[], confirm?: () => Promise<void> }} CheckoutWitnessObservation */
async function recordCheckoutWitness(job, /** @type {CheckoutWitnessObservation} */ { worktree, admin, git, verify, expected, confirm }) {
  const { root, card } = job;
  const { name, bytes, observed } = witnessCheck('checkout', () => checkoutWitness(job, { worktree, admin, git }));
  if (expected && !isDeepStrictEqual([observed.checkout, observed.gitAdmin], expected)) {
    failWitness('changed');
  }
  verify();

  const folder = witnessFolder(root);
  const lock = await lockLeadFile(join(folder, 'cleanup.lock'), job.runtime === 'claude' && confirm ? {} : { waitMs: 0 })
    .catch((error) => { throw witnessFault(error, 'locking'); });
  if (!lock) throw witnessFault(new Error('the repository cleanup lock is held'), 'lock');
  try {
    const recheck = () => {
      witnessCheck('locking', () => lock.check());
      witnessCheck('changed', () => {
        const current = checkedJobCheckout(root, card, git);
        if (worktree !== current.worktree || admin !== current.admin
            || !isDeepStrictEqual(checkoutRecord(git, root, worktree, admin), observed)) {
          throw new Error('the checkout or Git administration directory changed');
        }
      });
      verify();
    };
    recheck();
    if (confirm) await confirm();
    publishCleanupRecord(join(folder, name), bytes, recheck);
  } finally {
    lock.release();
  }
}

const codexWitnessJob = ({ root, projectRoot = root, card, terminalAddress, terminalCreatedMs, parentAddress, runStart, threadId }) => ({
  root: projectRoot, card, terminalAddress, terminalCreatedMs, parentAddress, launchFolder: root, runStart, runtime: 'codex', sessionId: threadId });

export async function recordCodexCheckoutWitness(binding, observation) {
  await recordCheckoutWitness(codexWitnessJob(binding), { ...observation, worktree: binding.worktree });
}

// Throws unless the saved witness of the bound job is, byte for byte, the record its HEAD check would write now for
// `worktree`, which must be its card's registered checkout. `git` is bound to the integration clone. Only reads: it
// creates no folder and takes no lock.
/** @param {import('./herdr-binding.mjs').CodexBinding} binding @param {{ worktree: string, git: (args: string[]) => string }} options */
export function verifyCodexCheckoutWitness(binding, { worktree, git }) {
  const job = codexWitnessJob(binding);
  const { worktree: registered, admin } = checkedJobCheckout(job.root, job.card, git);
  if (registered !== worktree) throw new Error('the job worktree is not the registered checkout');
  const { name, bytes } = checkoutWitness(job, { worktree, admin, git });
  const { folders, folder } = witnessFolders(job.root);
  folders.forEach(requireLeadFolder);
  if (!witnessSnapshot(join(folder, name))?.bytes.equals(bytes)) throw new Error('the checkout witness is missing or does not match');
}

function claudeProcess(pid, folder, argv) {
  const start = deliveryProcessStart(pid);
  const proc = `/proc/${pid}`;
  const binary = readlinkSync(join(proc, 'exe'));
  const cwd = join(proc, 'cwd');
  const actualArgv = readFileSync(join(proc, 'cmdline'), 'utf8').replace(/\0$/, '').split('\0');
  const actual = statSync(cwd, { bigint: true });
  const expected = statSync(folder, { bigint: true });
  if (statSync(proc).uid !== process.getuid?.() || basename(binary) !== 'claude' || realpathSync.native(binary) !== binary
      || basename(actualArgv[0]) !== 'claude' || !isDeepStrictEqual(actualArgv.slice(1), argv.slice(1))
      || readlinkSync(cwd) !== folder || actual.dev !== expected.dev || actual.ino !== expected.ino) {
    throw new Error('the Claude foreground process does not match its native launch and working folder');
  }
  return start;
}

// Local Git at the integration clone, for a witness.
function witnessGit(root) {
  const env = gitEnvironment(5000);
  const executable = gitExecutable({ env });
  if (!executable) throw new Error('local Git is unavailable');
  return (args) => execFileSync(executable, args, { cwd: root, env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
}

// The live Claude job in this terminal, with its registered checkout `worktree`, its Claude process working in `folder`.
// `asks` judges the job's session against the caller's request and `runs` the pinned workflow root against its code.
async function claudeCheckoutProof({ root, launchRoot, worktree, code, marks, folder, asks = (_sessionId) => true, runs = (_pinRoot) => true }) {
  const address = process.env.HC_TERMINAL_ID;
  const hc = herdrCommand('hc', 5000);
  const terminal = await readRecord(hc, address, 'verify the witness job', (value) => value).catch(() => failWitness('native'));
  const { labels, parent, pid, foreground, created_ms: created, cwd: launchFolder, argv } = terminal ?? {};
  const card = Number(marks.boundCard);
  const { preApprovedStart: runStart } = marks;
  const sessionId = labels?.['fabraik.session'];
  const spaceId = labels?.['fabraik.space'];
  const tabId = labels?.['herdr.tab'];
  if (terminal?.address !== address || terminal.state !== 'live' || terminal.keep !== true || launchFolder !== launchRoot
      || !positiveInteger(pid) || !positiveInteger(created) || !positiveInteger(card) || marks.boundCard !== String(card)
      || !RUN_START.test(runStart) || !Number.isFinite(Date.parse(runStart)) || labels?.['fabraik.role'] !== 'job'
      || labels['fabraik.runtime'] !== undefined || labels['fabraik.runstart'] !== runStart || labels['fabraik.card'] !== String(card)
      || !CLAUDE_SESSION.test(sessionId ?? '') || !asks(sessionId)
      || typeof parent !== 'string' || !LOCAL_HERDR_TERMINAL.test(parent) || parent === address
      || typeof spaceId !== 'string' || !spaceId || labels['herdr.space'] !== spaceId || typeof tabId !== 'string' || !tabId
      || terminal.status?.app !== 'claude-code' || foreground?.name !== 'claude' || foreground.pid !== pid
      || foreground.cwd !== folder) failWitness('native');

  const prefix = jobLaunchMarks(card, runStart, code, marks.boundRepository);
  if (!Array.isArray(argv)) failWitness('launch');
  const launch = argv.slice(prefix.length + 2);
  const [program, mode, auto, sessionFlag, launchedSession, separator, prompt] = launch;
  const current = foreground.argv;
  if (!isDeepStrictEqual(argv.slice(0, prefix.length + 2), [...prefix, `ANTHROPIC_MODEL=${labels['fabraik.model']}`,
    `CLAUDE_CODE_EFFORT_LEVEL=${labels['fabraik.effort']}`])
      || program !== 'claude' || mode !== '--permission-mode' || auto !== 'auto'
      || (sessionFlag !== '--session-id' && sessionFlag !== '--resume') || launchedSession !== sessionId
      || separator !== '--' || typeof prompt !== 'string' || launch.length !== 7
      || !Array.isArray(current) || typeof current[0] !== 'string' || basename(current[0]) !== 'claude'
      || !isDeepStrictEqual(current.slice(1), launch.slice(1))) failWitness('launch');

  const processStart = () => witnessCheck('process', () => claudeProcess(pid, folder, current));
  const start = processStart();
  const verify = () => {
    if (processStart() !== start) failWitness('process');
  };

  witnessCheck('pin', () => {
    const pin = verifyJobPin({ env: process.env, cwd: worktree, drift: false });
    if (!runs(pin.root) || pin.commit !== labels['fabraik.workflow']) failWitness('pin');
  });

  const lead = await readRecord(hc, parent, 'verify the witness parent', (value) => value).catch(() => failWitness('parent'));
  const leadLaunch = Array.isArray(lead?.argv) ? herdrLaunchArgv(lead.argv) : [];
  const leadEnd = leadLaunch.findIndex((word, index) => index > 0 && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  const leadEnv = leadLaunch.slice(1, leadEnd < 0 ? undefined : leadEnd);
  if (lead?.address !== parent || !positiveInteger(lead.created_ms) || lead.created_ms > created
      || !managedPath(lead.cwd) || (lead.state !== 'live' && lead.state !== 'finished')
      || leadLaunch[0] !== LAUNCH_PROGRAM || !leadEnv.includes('FABRAIK_COORDINATED_COORDINATOR=1')) {
    failWitness('parent');
  }
  const { space, terminals } = await coordinatorTerminals({ root, coordinatorRoot: lead.cwd, herdrApp: herdrCommand('herdr-app', 5000), hc })
    .catch(() => failWitness('placement'));
  const tabs = space?.tabs.filter(({ name }) => name === `job ${card}`);
  const parentRecord = terminals.find((entry) => entry?.address === parent);
  if (space?.id !== spaceId || space.folder !== root || !parentRecord || parentRecord.createdMs !== lead.created_ms
      || parentRecord.state !== lead.state || tabs?.length !== 1 || tabs[0].id !== tabId
      || !Array.isArray(tabs[0].terminals) || tabs[0].terminals.filter((entry) => entry?.terminal === address).length !== 1) {
    failWitness('placement');
  }

  const git = witnessCheck('checkout', () => witnessGit(root));
  const { worktree: registered, admin } = witnessCheck('checkout', () => checkedJobCheckout(root, card, git));
  if (registered !== worktree) failWitness('checkout');
  return { pid, job: { root, card, terminalAddress: address, terminalCreatedMs: created, parentAddress: parent,
    launchFolder, runStart, runtime: 'claude', sessionId }, observation: { worktree, admin, git, verify } };
}

// The live Codex job in this terminal, with its bound checkout `worktree`: the checks of the adapter's checkedNativeJob
// without its payload ones. Startup is the caller, so nothing here proves a root callback; the thread is its shell's,
// proven by the writer lock the job's process holds.
async function codexCheckoutProof({ launchRoot, worktree }) {
  const address = process.env.HC_TERMINAL_ID;
  const hc = herdrCommand('hc', 5000);
  const terminal = await readRecord(hc, address, 'verify the witness job', (value) => value);
  if (terminal?.address !== address || terminal.state !== 'live') throw new Error('unverified terminal');
  const job = nativeBindIdentity(terminal, launchRoot);
  const launch = nativeCodexLaunch(terminal.argv);
  if (launch?.card !== job.card || launch.runStart !== job.runStart) throw new Error('unverified native launch');
  const { foreground, pid } = terminal;
  if (foreground != null && foreground.pid !== pid) throw new Error('unverified Codex job foreground');
  const thread = process.env.CODEX_THREAD_ID;
  const verifyProcess = proveCodexRecord({ native: terminal, codexHome: process.env.CODEX_HOME ?? join(homedir(), '.codex'), thread });

  const readBinding = () => readCodexBinding({ root: launchRoot, address: job.address });
  const binding = readBinding();
  checkedBindingIdentity(binding, job, thread);
  const home = launch.repositoryId !== undefined;
  let projectRoot = launchRoot;
  if (home) {
    await checkedHomeBinding(binding, job, launch, launchRoot);
    await checkedCodexPlacement(binding, { herdrApp: herdrCommand('herdr-app', 5000), hc });
    projectRoot = /** @type {string} */ (binding.projectRoot);
  } else {
    await checkedStandaloneBinding(binding, job, launch, launchRoot);
  }
  const git = witnessGit(projectRoot);
  const { admin } = home
    ? await checkedHomeJobCheckout(launchRoot, projectRoot, job.card, binding.repositoryId, git)
    : checkedJobCheckout(projectRoot, job.card, git);
  const verify = () => {
    verifyProcess();
    if (!isDeepStrictEqual(readBinding(), binding)) throw new Error('binding changed');
  };
  return { pid, job: codexWitnessJob(binding), observation: { worktree, admin, git, verify } };
}

// `root` is the integration clone, `launchRoot` the folder the job was launched in (a Home for an enrolled project's job,
// otherwise `root`) and `worktree` the job checkout the read named; the Claude process works in `payload.cwd`.
export async function recordClaudeCheckoutWitness({ root, launchRoot, worktree, code, payload, marks }) {
  if (Object.hasOwn(payload, 'agent_id') || Object.hasOwn(payload, 'agent_type') || !CLAUDE_SESSION.test(payload.session_id ?? '')
      || typeof payload.tool_use_id !== 'string' || !payload.tool_use_id.trim() || worktree === root) return;
  try {
    const { job, observation } = await claudeCheckoutProof({ root, launchRoot, worktree, code, marks, folder: payload.cwd,
      asks: (sessionId) => payload.session_id === sessionId,
      runs: (pinRoot) => pinRoot === code && isAbsolute(code) && realpathSync.native(code) === code });
    await recordCheckoutWitness(job, observation);
  } catch (error) {
    // A failed native proof alone cannot tell us whether the read even named this job's checkout.
    const git = witnessGit(root);
    try {
      if (checkedJobCheckout(root, marks.boundCard, git).worktree !== worktree) return;
    } catch {
      // A rebase can detach the job branch. Its registered path can identify a diagnostic, never prove a witness.
      if (!/^[1-9]\d*$/.test(marks.boundCard)) return;
      const folder = `job-${marks.boundCard}`;
      const expected = launchRoot === root ? join(root, '.claude', 'worktrees', folder) : join(launchRoot, 'worktrees', basename(root), folder);
      if (worktree !== expected || !readWorktreeRecords(git).some(({ path, branch }) => path === worktree && branch === undefined)) return;
      return witnessCause('checkout');
    }
    return witnessCause(/** @type {{ witnessFault?: string }} */ (error).witnessFault ?? 'publication');
  }
}

// Whether this process descends from `pid`. queue.mjs holds its own walk, because it is standalone.
function descendsFrom(pid) {
  for (let current = process.ppid; current > 1;) {
    if (current === pid) return true;
    const stat = readFileSync(`/proc/${current}/stat`, 'utf8');
    current = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
  }
  return false;
}

// The identities of the checkout `worktree` and of its Git administration directory as they stand now.
export const registrationIdentities = ({ root, worktree }) =>
  witnessCheck('checkout', () => [worktree, linkedAdmin(root, worktree, witnessGit(root))].map(directoryIdentity));

// Records, for the checkout `worktree` that job startup has just created and verified, the witness its HEAD check would.
// Startup cannot tell a root session from its child, so the live job and the checkout are what it proves. `expected` holds
// the registrationIdentities startup took before that verification, so a checkout replaced since records nothing. `root` is
// the integration clone and `launchRoot` the folder the job was launched in.
export async function recordRegistrationCheckoutWitness({ root, launchRoot, worktree, runtime, expected }) {
  const address = process.env.HC_TERMINAL_ID;
  if (!address || !LOCAL_HERDR_TERMINAL.test(address)) throw witnessFault(new Error('HC_TERMINAL_ID must name a local terminal'), 'native');
  const claudeProof = () => claudeCheckoutProof({ root, launchRoot, worktree, code: process.env.FABRAIK_WORKFLOW_ROOT, folder: launchRoot,
    marks: { boundCard: process.env.PRE_APPROVED_RUN_CARD, preApprovedStart: process.env.PRE_APPROVED_RUN_SESSION,
      boundRepository: process.env.PRE_APPROVED_RUN_REPO } });
  const prove = async () => {
    const proof = await (runtime === 'codex' ? codexCheckoutProof({ launchRoot, worktree }) : claudeProof());
    if (!witnessCheck('process', () => descendsFrom(proof.pid))) failWitness('ancestry');
    return proof;
  };
  const proven = await prove();
  await recordCheckoutWitness(proven.job, { ...proven.observation, expected, confirm: async () => {
    if (!isDeepStrictEqual((await prove()).job, proven.job)) failWitness('generation');
  } });
}

// hc names are unique among live terminals and 1-32 of a-z 0-9 - _; the folder is cut to leave room for `suffix`.
export const jobTerminalName = (root, suffix) => basename(root).toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 32 - suffix.length) + suffix;

// The prompt of a job the home launches at its root for its enrolled project `name`.
export const homeJobPrompt = (card, name) => `Run the resume skill for card #${card} of the Home project ${name} as a Herdr job, from the Home root.`;

// The launch words of a job on a worker: its workflow root names the commit its code comes from, and the Home mark names `homeCommit`, the
// commit the worker's Home was confirmed at, which its claim requires.
export function placedJobArgv(home, project, labels, login, homeCommit) {
  const { 'fabraik.card': card, 'fabraik.runstart': start, 'fabraik.workflow': commit, 'fabraik.repository': repository,
    'fabraik.session': session, 'fabraik.model': model, 'fabraik.effort': effort } = labels;
  return [...jobLaunchMarks(card, start, `${home}/.git/${STORE}/${commit}`, repository), 'GH_HOST=github.com', `FABRAIK_ADMITTED_LOGIN=${login}`,
    `FABRAIK_ADMITTED_HOME_COMMIT=${homeCommit}`, `ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`,
    'claude', '--permission-mode', 'auto', '--session-id', session, '--', homeJobPrompt(card, project)];
}

// Only stable launch fields travel from the Coordinator. Herdr's worker-local address has no machine prefix.
export function checkedWorkerLaunch(record, { address, home, project, repositoryId, card, commit }) {
  const { argv, labels, cwd, name, created_ms } = record;
  const [login, homeCommit] = ['FABRAIK_ADMITTED_LOGIN=', 'FABRAIK_ADMITTED_HOME_COMMIT='].map((mark) => argv?.find((word) => word.startsWith(mark))?.slice(mark.length));
  if (!LOCAL_HERDR_TERMINAL.test(address) || record.address !== address || cwd !== home
      || name !== jobTerminalName(project, `-job-${card}`) || !positiveInteger(created_ms)
      || labels?.['fabraik.role'] !== 'job' || Object.hasOwn(labels, 'fabraik.runtime') || labels['fabraik.card'] !== String(card)
      || !nativeId(repositoryId) || labels['fabraik.repository'] !== repositoryId || labels['fabraik.workflow'] !== commit
      || !validRunStart(labels['fabraik.runstart']) || !CLAUDE_SESSION.test(labels['fabraik.session'])
      || !nativeId(labels['fabraik.model']) || !MODEL_NAME.test(labels['fabraik.model']) || !EFFORT_LEVELS.includes(labels['fabraik.effort'])
      || !['fabraik.space', 'herdr.space', 'herdr.tab'].every((key) => nativeId(labels[key]))
      || !isGitHubLogin(login) || !FULL_COMMIT.test(homeCommit) || !isDeepStrictEqual(argv, placedJobArgv(home, project, labels, login, homeCommit))) {
    throw new Error('the worker launch does not match its placement');
  }
  const keys = [...RESUMED_LABELS, 'fabraik.role', 'fabraik.repository', 'fabraik.space', 'herdr.space', 'herdr.tab'];
  return { address, argv, labels: Object.fromEntries(keys.map((key) => [key, labels[key]])), cwd, name, created_ms };
}

function workerHerdr() {
  const local = join(homedir(), '.local', 'bin', 'hc');
  return herdrCommand(lstatSync(local, { throwIfNoEntry: false }) ? local : 'hc', 5000);
}

async function workerTerminal(hc, job) {
  const { address, repositoryId, card } = job;
  const rows = await readCleanupTerminals(hc, ['fabraik.role=job', `fabraik.repository=${repositoryId}`, `fabraik.card=${card}`]);
  const [row] = rows;
  if (rows.length !== 1 || row.address !== address) throw new Error('ambiguous worker inventory');
  const raw = await readRecord(hc, address, 'verify the worker generation', (value) => value);
  if (row.state !== raw.state || row.cwd !== raw.cwd || row.name !== raw.name
      || (row.created_ms !== undefined && row.created_ms !== raw.created_ms)) throw new Error('worker inventory changed');
  return { raw, generation: checkedWorkerLaunch(raw, job) };
}

// GitHub supplies the signed-in account and repository identity in the same response as the card and its claims.
// A second merged pull already disqualifies the branch, so a longer pull list never needs another page.
const WORKER_QUERY = `query($owner:String!, $name:String!, $card:Int!, $branch:String!, $after:String) {
  viewer { login }
  repository(owner:$owner, name:$name) {
    id nameWithOwner
    issue(number:$card) {
      number state
      comments(first:100, after:$after) {
        totalCount pageInfo { hasNextPage endCursor } nodes { id url author { login } createdAt body }
      }
    }
    pullRequests(first:2, headRefName:$branch, states:[MERGED]) {
      totalCount pageInfo { hasNextPage } nodes { number url state isCrossRepository headRefName headRefOid baseRefName mergedAt mergeCommit { oid } }
    }
  }
}`;

function workerDelivery({ repository, repositoryId, card }, expected) {
  const [owner, name] = repository.split('/');
  const job = `job/${card}`;
  const comments = [];
  let first;
  let after;
  do {
    const response = JSON.parse(runGh(['api', 'graphql', '--hostname', 'github.com', '-f', `query=${WORKER_QUERY}`,
      '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `card=${card}`, '-f', `branch=${job}`, ...(after ? ['-f', `after=${after}`] : [])],
    { ...process.env, GH_PROMPT_DISABLED: '1' }));
    const { viewer, repository: repo } = response.data;
    const { issue, pullRequests: pulls } = repo;
    const page = issue.comments;
    const login = viewer.login;
    if (response.errors || !isGitHubLogin(login) || !expected.argv.some((word) => word.toLowerCase() === `fabraik_admitted_login=${login.toLowerCase()}`)
        || repo.id !== repositoryId || repo.nameWithOwner.toLowerCase() !== repository.toLowerCase() || issue.number !== Number(card)
        || !Array.isArray(page.nodes) || !Number.isSafeInteger(page.totalCount) || typeof page.pageInfo.hasNextPage !== 'boolean'
        || !Array.isArray(pulls.nodes) || pulls.nodes.length !== pulls.totalCount || pulls.pageInfo.hasNextPage !== false) throw new Error('incomplete worker delivery');
    const current = { login, repositoryId, repository, job, issue: String(card), card: issue.state, pulls: pulls.nodes, count: page.totalCount };
    first ??= current;
    if (!isDeepStrictEqual(first, current)) throw new Error('worker delivery changed while paging');
    comments.push(...page.nodes);
    after = page.pageInfo.hasNextPage && page.pageInfo.endCursor;
    if (page.pageInfo.hasNextPage && (!nativeId(after) || !page.nodes.length || comments.length >= first.count)) throw new Error('incomplete worker claims');
  } while (after);
  if (comments.length !== first.count || new Set(comments.map(({ id }) => id)).size !== first.count) throw new Error('incomplete worker comments');
  return { ...first, comments, hostname: hostname(), expected, platform: process.platform };
}

const workerKey = ({ address, created_ms, cwd }) => generationKey(address, created_ms, null, cwd);
const recordBytes = (record) => Buffer.from(`${JSON.stringify(record)}\n`);

export async function recordWorkerCheckout({ root, home, worktree, expected, env }) {
  const { workerClaim } = await import('./closeout-cleanup.mjs');
  const address = env.HC_TERMINAL_ID;
  const card = Number(env.PRE_APPROVED_RUN_CARD);
  const project = basename(root);
  const { commit, root: pin } = verifyJobPin({ env, cwd: home, drift: false });
  const { repository, repositoryId, root: clone } = localHomeProject({ home, listHome: pin, name: project });
  if (!positiveInteger(card) || !LOCAL_HERDR_TERMINAL.test(address) || !repositoryId || clone !== root
      || root !== join(home, 'projects', project) || worktree !== join(home, 'worktrees', project, `job-${card}`)) throw new Error('invalid worker startup');
  const job = { address, home, project, repository, repositoryId, card, commit };
  const git = witnessGit(root);
  const hc = workerHerdr();
  const folder = witnessFolder(root);
  const lock = await lockLeadFile(join(folder, 'cleanup.lock'), { waitMs: 0 });
  if (!lock) throw witnessFault(new Error('the repository cleanup lock is held'), 'lock');
  try {
    const live = async () => {
      const { raw, generation } = await workerTerminal(hc, job);
      if (raw.state !== 'live' || foregroundProgram(raw) !== 'claude' || raw.status?.app !== 'claude-code'
          || !generation.argv.slice(1, generation.argv.indexOf('claude')).every((word) => {
            const at = word.indexOf('=');
            return env[word.slice(0, at)] === word.slice(at + 1);
          })) throw new Error('the live worker job does not match the startup environment');
      return generation;
    };
    const generation = await live();
    const delivery = workerDelivery(job, generation);
    const claim = workerClaim(delivery, delivery);
    if (!claim || delivery.card !== 'OPEN' || !isDeepStrictEqual(await live(), generation)) throw new Error('unverified worker claim');
    const [checkout, admin] = expected;
    const reflog = branchIdentity(git, card, git(['rev-parse', 'refs/heads/job/' + card]).trim())?.identity;
    const verify = () => {
      lock.check();
      const current = checkedJobCheckout(root, card, git);
      if (current.worktree !== worktree || current.admin !== admin.path || !isDeepStrictEqual(expected, registrationIdentities({ root, worktree }))
          || !reflog || !isDeepStrictEqual(targetIdentity(reflog.path), reflog)) throw new Error('the worker checkout changed');
    };
    verify();
    const witness = { generation, repository, repositoryId, claim, checkout, admin, reflog, platform: process.platform };
    publishCleanupRecord(join(folder, `worker-${workerKey(generation)}.json`), recordBytes(witness), verify);
  } finally {
    lock.release();
  }
}

// Unfiltered branch reads distinguish absence from a symbolic ref or a Git error. The reflog identifies the
// branch even if another job reuses its name and commit.
function workerTargets({ root, card, worktree, git, repository }, witness, workerContentsSafe) {
  const branch = `refs/heads/job/${card}`;
  integrationGitDir(root, git);
  if (deliveryOriginSlug(readOrigin({ git })).toLowerCase() !== repository.toLowerCase()) throw new Error('worker origin changed');
  const refs = git(['for-each-ref', '--format=%(refname)%00%(objecttype)%00%(objectname)%00%(symref)', branch]);
  const tip = refs === '' ? null : refs.split('\0')[2];
  if (refs && (!FULL_COMMIT.test(tip) || refs !== `${branch}\0commit\0${tip}\0\n`)) throw new Error('not a direct job branch');
  const reflog = branchIdentity(git, card, tip);
  if (reflog && !isDeepStrictEqual(reflog.identity, witness.reflog)) throw new Error('worker branch changed');
  const records = readWorktreeRecords(git).filter((record) => record.path === worktree || record.branch === `job/${card}`);
  if (!lstatSync(worktree, { throwIfNoEntry: false })) {
    if (records.length || lstatSync(witness.admin.path, { throwIfNoEntry: false })) throw new Error('worker checkout still registered');
    return { tip, reflog, checkout: false };
  }
  const [record] = records;
  if (!tip || records.length !== 1 || record.path !== worktree || record.head !== tip || record.branch !== `job/${card}`
      || !isDeepStrictEqual(directoryIdentity(worktree), witness.checkout) || !isDeepStrictEqual(directoryIdentity(witness.admin.path), witness.admin)
      || linkedAdmin(root, worktree, git) !== witness.admin.path) throw new Error('worker checkout changed');
  const read = (...args) => git(['-C', worktree, ...args]);
  if (read('symbolic-ref', '--no-recurse', 'HEAD') !== `${branch}\n` || read('rev-parse', 'HEAD') !== `${tip}\n`
      || !workerContentsSafe(worktree)) throw new Error('unsafe worker checkout');
  const index = read('ls-files', '-v', '-z');
  let status = read('status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching', '--ignore-submodules=none');
  // Plain worktree removal also deletes ignored entries. Only the real, root install of a tracked package is disposable.
  if (status === '!! node_modules/\0' && index.split('\0').includes('H package.json')
      && lstatSync(join(worktree, 'package.json')).isFile() && lstatSync(join(worktree, 'node_modules')).isDirectory()) status = '';
  return { tip, reflog, checkout: true, status, index, head: record.head };
}

// Every attempt must see the original launch and claim. Only an immutable receipt of a verified clean delivery
// permits a missing checkout or branch, and the terminal must outlast both Git effects.
export async function retireWorkerCheckout(job) {
  const { classifyJob, classifyWorkerDelivery, workerContentsSafe } = await import('./closeout-cleanup.mjs');
  const { root, repository, repositoryId, expected, address, worktree, card, git } = job;
  const hc = workerHerdr();
  const folder = witnessFolder(root);
  const lock = await lockLeadFile(join(folder, 'cleanup.lock'), { waitMs: 0 });
  if (!lock) return { retired: false, code: 'lock' };
  let code = 'witness';
  try {
    const key = workerKey(expected);
    const path = join(folder, `worker-${key}.json`);
    const pending = join(folder, `retire-${key}.json`);
    const original = readManagedRecordSnapshot(path);
    const witness = original.value;
    if (!isDeepStrictEqual(witness.generation, expected) || witness.platform !== process.platform || witness.repository !== repository
        || witness.repositoryId !== repositoryId || !validIdentity(witness.checkout) || witness.checkout.path !== worktree
        || !validIdentity(witness.admin) || !validIdentity(witness.reflog) || !witness.claim) throw new Error('wrong worker witness');
    let saved = witnessSnapshot(pending);
    const verify = () => {
      lock.check();
      requireLeadFolder(folder);
      if (!isDeepStrictEqual(readManagedRecordSnapshot(path), original) || !isDeepStrictEqual(witnessSnapshot(pending), saved)) {
        throw new Error('worker proof changed');
      }
    };
    const inspect = async () => {
      code = 'delivery';
      const delivery = workerDelivery(job, expected);
      code = 'checkout';
      const targets = workerTargets(job, witness, workerContentsSafe);
      const { checkout, tip, reflog } = targets;
      const prior = saved?.value;
      if (!checkout && (!prior || !FULL_COMMIT.test(prior.head) || !isDeepStrictEqual(prior.reflog?.identity, witness.reflog))) {
        throw new Error('unproven missing checkout');
      }
      const head = checkout ? targets.head : prior.head;
      code = 'generation';
      const { raw, generation } = await workerTerminal(hc, job);
      if (!isDeepStrictEqual(generation, expected) || (!checkout && raw.state !== 'finished')) throw new Error('worker generation changed');
      const facts = { ...delivery, head, tip: tip ?? head };
      const proof = { ...delivery, ...targets, claim: witness.claim, terminal: raw };
      const result = checkout ? classifyJob(facts, proof) : classifyWorkerDelivery(facts, proof);
      if (result.cls !== 'merged-pr') {
        code = result.reason === 'worker checkout' ? 'checkout' : result.reason === 'worker activity' ? 'activity' : 'delivery';
        throw new Error('worker job held');
      }
      const receipt = { witness: hash(original.bytes), head, reflog: reflog ?? prior.reflog, pull: delivery.pulls[0] };
      code = 'checkpoint';
      verify();
      saved = publishCleanupRecord(pending, recordBytes(receipt), verify);
      return { checkout, tip, live: raw.state === 'live' };
    };
    let current = await inspect();
    if (current.live) {
      code = 'stop';
      await observeNativeEffect(hc, ['kill', address], async () => {
        const { raw, generation } = await workerTerminal(hc, job);
        if (raw.state !== 'finished' || !isDeepStrictEqual(generation, expected)) throw new Error('worker did not finish');
      });
      current = await inspect();
      if (current.live) throw new Error('worker is still live');
    }
    if (current.checkout) {
      code = 'remove';
      git(['worktree', 'remove', '--', worktree]);
      current = await inspect();
      if (current.checkout || !current.tip) throw new Error('unexpected worker removal');
    }
    if (current.tip) {
      code = 'branch';
      git(['update-ref', '--no-deref', '-d', `refs/heads/job/${card}`, current.tip]);
      current = await inspect();
      if (current.checkout || current.tip) throw new Error('worker branch remains');
    }
    code = 'terminal';
    await observeNativeEffect(hc, ['rm', address], async () => {
      if ((await readCleanupTerminals(hc)).some((row) => row.address === address)) throw new Error('worker terminal remains');
    });
    verify();
    unlinkSync(pending);
    unlinkSync(path);
    return { retired: true };
  } catch {
    return { retired: false, code };
  } finally {
    lock.release();
  }
}
