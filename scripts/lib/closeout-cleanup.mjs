// closeout-cleanup.mjs — the checks and removals behind scripts/closeout-cleanup.mjs.
//
// Local Git, GitHub and holder checks go through the injected `run`. The optional Herdr implementation reads native
// evidence under the repository lock. An absent tool, a failed run, unrecognised output or an unresolved path
// retains the target it was checking. Forced deletion is limited to a merged job's worktree, on Linux where the mount
// table is read, the exact verified merged-PR job branch and the exact tip of a helper branch whose work is proven landed.

import { spawnSync } from 'node:child_process';
import {
  constants,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, parse, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { herdrCommand, readRecord } from './board-claim.mjs';
import { containerLiveness, dockerSnapshot } from './closeout-docker.mjs';
import {
  findMountAtOrBelow,
  inspectListenerUse,
  inspectTargetUse,
  namesPath,
  readMountPoints,
  UNREADABLE_MOUNT_TABLE,
  UNSUPPORTED_PLATFORM_REASON,
} from './closeout-target-use.mjs';
import { gitEnvironment, githubRepositoryOf, isGithubRepository } from './factory-sync.mjs';
import { coordinatedHomeProjects, enrolledClone, homeRepositories, launchableEntryAt, localHomeProject } from './home-project.mjs';
import { recordJobEvent } from './job-history.mjs';
import { FULL_COMMIT, JOB_BRANCH_REF, jobBranchCards, parseWorktreeList, readOf, registeredJobWorktrees } from './job-cards.mjs';
import { hasPublishedReceipt, readable, readFetchedSettings } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { atOrBelow, pathRelation, relates } from './process-inspection.mjs';
import { LOCAL_HERDR_TERMINAL } from './runtimes.mjs';
import { processesUsing, runFolderPrefix, stopProcesses } from './run-folder.mjs';
import { LINEAR_IDENTIFIER } from './tracker.mjs';

const POSITIVE_INTEGER = /^[1-9]\d*$/;
// eslint-disable-next-line no-control-regex -- a path argument holding a control character is refused
const CONTROL = /[\u0000-\u001f\u007f]/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const DATA_VOLUME = '/System/Volumes/Data';
const ABOVE_FIRMLINKS = new Set([DATA_VOLUME, '/System/Volumes', '/System']);
// eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, on Windows every canonicalPath run ends in retention
const realpath = process.platform === 'darwin' ? macRealpath : realpathSync;

// macOS's own call returns the on-disk letter case and Unicode form, which Node's JS version keeps as given. The Data
// volume's spelling of a firmlinked folder is that same folder, and a bind at that volume or above it holds every one.
function macRealpath(path) {
  const resolved = realpathSync.native(path);
  if (ABOVE_FIRMLINKS.has(resolved)) return '/';
  if (!resolved.startsWith(`${DATA_VOLUME}/`)) return resolved;
  const plain = resolved.slice(DATA_VOLUME.length);
  const plainStat = statSync(plain, { bigint: true, throwIfNoEntry: false });
  const resolvedStat = statSync(resolved, { bigint: true });
  return plainStat?.dev === resolvedStat.dev && plainStat?.ino === resolvedStat.ino ? plain : resolved;
}

function parsePr(value) {
  try {
    const url = new URL(value);
    const path = /^\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/pull\/([1-9]\d*)$/.exec(url.pathname);
    if (!path || url.origin !== 'https://github.com' || url.username || url.password || url.port ||
      value !== `https://github.com${url.pathname}`) return null;
    return { repository: `${path[1]}/${path[2]}`, number: path[3] };
  } catch {
    return null;
  }
}

// One external command, no shell and no working directory: { absent: true } when it is not installed,
// { failed: <code or signal> } when it could not finish, else { status, stdout, stderr }.
/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
export function runCommand(command, args, { env } = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    env,
  });
  const error = /** @type {NodeJS.ErrnoException | undefined} */ (result.error);
  if (error?.code === 'ENOENT') return { absent: true };
  if (error) return { failed: errorReason(error) };
  if (result.signal) return { failed: result.signal };
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// The seams of a job run in this process, each one a dependency may replace; null when git is not available. The
// default command path is the verifier checkout's scripts/closeout-cleanup.mjs, beside this file's folder.
export function jobSeams(dependencies = {}) {
  const git = dependencies.git ?? resolveGit();
  if (!git) return null;
  return {
    run: dependencies.run ?? runCommand,
    platform: dependencies.platform ?? process.platform,
    cwd: dependencies.cwd ?? process.cwd(),
    // The environment the job history recorder reads; undefined leaves it the process environment.
    env: dependencies.env,
    home: dependencies.home ?? homedir(),
    codexHome: dependencies.codexHome ?? process.env.CODEX_HOME ?? '',
    tomlParserPath:
      dependencies.tomlParserPath ??
      fileURLToPath(new URL('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs', import.meta.url)),
    pid: dependencies.pid ?? process.pid,
    scriptPath: dependencies.scriptPath ?? fileURLToPath(new URL('../closeout-cleanup.mjs', import.meta.url)),
    git,
    tmpdir: dependencies.tmpdir,
    // The user whose entries in the temporary folder the sweep reads; undefined, as on Windows, when none is known.
    uid: 'uid' in dependencies ? dependencies.uid : process.getuid?.(),
    procRoot: dependencies.procRoot,
    kill: dependencies.kill,
    sleep: dependencies.sleep,
    // Read by endFinishedJobProcesses, which defaults them from merge-watch.mjs: the process table, rows
    // { pid, ppid, started, args }, and the merge watch state directory.
    processTable: dependencies.processTable,
    watchStateDir: dependencies.watchStateDir,
  };
}

function resolveGit() {
  const command = gitExecutable();
  if (!command) return null;
  try {
    return { command, env: gitEnvironment() };
  } catch {
    return null;
  }
}

/** @typedef {import('./job-cards.mjs').WorktreeRecord} WorktreeRecord */

const unique = (values) => [...new Set(values)];
// A thrown file system or process error's code, else its message.
const errorReason = (/** @type {unknown} */ error) => {
  const thrown = /** @type {NodeJS.ErrnoException} */ (error);
  return thrown.code ?? thrown.message;
};
const isCleanAbsolute = (path) =>
  isAbsolute(path) && path === normalize(path) && (path === '/' || !path.endsWith('/')) && !CONTROL.test(path);
const isCleanRelative = (path) =>
  !isAbsolute(path) && path === normalize(path) && path !== '.' && path !== '..' && !path.startsWith('../') &&
  !CONTROL.test(path);

// { issue, scratch } for a job, { issue, helpers } for a job's helpers, { sweep } for every job, or { check } for a
// read-only check of paths, duplicates dropped in order, or { error } for anything else.
/** @returns {{ error?: string, sweep?: true, check?: string[], issue?: string, scratch?: string[], helpers?: true }} */
export function parseCleanupArgs(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        scratch: { type: 'string', multiple: true },
        check: { type: 'string', multiple: true },
        sweep: { type: 'boolean' },
        helpers: { type: 'boolean' },
      },
    });
  } catch (error) {
    return { error: /** @type {Error} */ (error).message };
  }
  const { positionals, values } = parsed;
  if (values.helpers) {
    if (args.length !== 2 || positionals.length !== 1 || !POSITIVE_INTEGER.test(positionals[0])) {
      return { error: '--helpers takes one issue number and no other flag' };
    }
    return { issue: positionals[0], helpers: true };
  }
  if (values.sweep) {
    if (args.length !== 1) return { error: '--sweep takes no issue number and no other flag' };
    return { sweep: true };
  }
  if (values.check) {
    if (positionals.length || values.scratch) return { error: '--check takes no issue number and no other flag' };
    const check = unique(values.check);
    const badCheck = check.find((path) => !isCleanAbsolute(path));
    if (badCheck !== undefined) return { error: `--check needs a normalized absolute path: ${JSON.stringify(badCheck)}` };
    return { check };
  }
  if (positionals.length !== 1 || !(POSITIVE_INTEGER.test(positionals[0]) || LINEAR_IDENTIFIER.test(positionals[0]))) {
    return { error: 'expected exactly one issue number or Linear issue ID' };
  }
  const scratch = unique(values.scratch ?? []);
  const badScratch = scratch.find((path) => !isCleanAbsolute(path));
  if (badScratch !== undefined) return { error: `--scratch needs a normalized absolute path: ${JSON.stringify(badScratch)}` };
  return { issue: positionals[0], scratch };
}

// Subprocess text as one report line: its first non-blank line, at most 200 characters.
function firstLine(text) {
  return (text.split('\n').map((line) => line.trimEnd()).find(Boolean) ?? '').slice(0, 200);
}

function describe(result) {
  if (result.absent) return 'not installed';
  if (result.failed) return `failed: ${result.failed}`;
  return firstLine(result.stderr) || `exit status ${result.status}`;
}

function createReport() {
  const lines = [];
  const retentions = [];
  let removed = 0;
  let retained = 0;
  return {
    removed(kind, subject) {
      removed += 1;
      lines.push(`removed ${kind} ${subject}`);
    },
    retained(kind, subject, reason) {
      retained += 1;
      retentions.push({ kind, subject });
      lines.push(`retained ${kind} ${subject}: ${reason}`);
    },
    absent(kind, subject) {
      lines.push(`absent ${kind} ${subject}`);
    },
    line(text) {
      lines.push(text);
    },
    hasRetentions() {
      return retained > 0;
    },
    finish() {
      lines.push(removed || retained ? `closeout-cleanup: ${removed} removed, ${retained} retained` : 'closeout-cleanup: nothing to do');
      return { lines, retentions, exitCode: retained ? 4 : removed ? 0 : 3 };
    },
  };
}

const failure = (message) => ({ lines: [`closeout-cleanup: ${message}`], exitCode: 1 });

// The reason the whole run retains every target, or null: the job branch is the main worktree's, the command is
// the job worktree's own copy, or the platform has no in-use check.
function wholeRunRefusal(mainRecord, job, worktree, seams) {
  if (mainRecord.branch === `refs/heads/${job}`) return `${job} is checked out in the main worktree ${mainRecord.path}`;
  if (worktree) {
    const script = canonicalPath(seams.scriptPath);
    if (script.unresolved !== undefined) return `the command's own path could not be resolved: ${script.unresolved}`;
    if (worktree.canonical && atOrBelow(script.path, worktree.canonical)) {
      return "this is the job worktree's copy of the command; run the verifier checkout's copy";
    }
  }
  if (seams.platform === 'win32') return UNSUPPORTED_PLATFORM_REASON;
  return null;
}

/** @typedef {{ path: string, retained: string | null, canonical?: string }} JobWorktree */
// A target in the temporary folder: its path and the device:inode it was read with, null when unreadable; a worktree's
// recorded HEAD and the named entry holding it; a held worktree's reason this card cannot remove it.
/** @typedef {{ path: string, identity: string | null, head?: string, entry?: TemporaryTarget, reason?: string }} TemporaryTarget */

const CLASSES = ['open', 'merged-pr', 'direct', 'nothing-own', 'unmerged', 'unknown'];
const NO_RECEIPTS = 'no test receipts in the published record';
const REMOVABLE = new Set(['merged-pr', 'direct', 'nothing-own']);
const CHANGED = 'changed since the sweep read it';

// The job's branch tip, null when absent, and the raw and parsed worktree registry, or { failure } on an unreadable read.
/** @returns {{ failure: string } | { listing: string, records: WorktreeRecord[], tip: string | null }} */
function readInventory(job, git, platform) {
  const listing = git('worktree', 'list', '--porcelain', '-z');
  if (listing.status !== 0) return { failure: `could not read the worktree list: ${describe(listing)}` };
  const records = parseWorktreeList(listing.stdout, platform);
  if (!records) return { failure: 'could not read the worktree list: an unreadable record' };
  const ref = git('rev-parse', '--verify', '--quiet', `refs/heads/${job}`);
  if (ref.status === 1 && ref.stdout === '') return { listing: listing.stdout, records, tip: null };
  if (ref.status !== 0 || ref.stdout.trim() === '') return { failure: `could not read the branch ${job}: ${describe(ref)}` };
  return { listing: listing.stdout, records, tip: ref.stdout.trim() };
}

// The job's worktree record among the linked ones: the one on its branch, else the detached one registered at `path`,
// the folder the sweep's inventory found it in.
function jobRecord(linked, job, path, platform) {
  const at = (/** @type {WorktreeRecord} */ record) => 'detached' in record && (platform === 'win32' ? win32.normalize(record.path) : record.path) === path;
  return linked.find(({ branch }) => branch === `refs/heads/${job}`) ?? (path === undefined ? undefined : linked.find(at));
}

// A one-card sweep runs cleanup in the repository transaction that verifies its local proof.
export async function sweepJob(request, seams) {
  const display = (reason) => heldSingle(request, reason);
  const initial = inspectJob(request, seams);
  if ('failure' in initial) return failure(initial.failure);
  if ('held' in initial) return display(initial.held);
  if (initial.refusal) return prepareJob(request, seams, initial).finish();
  return repositoryCleanup(seams, initial.records[0].path, async (operating, scope) => {
    const job = prepareJob(request, operating, scope ? undefined : initial);
    const admitted = scope && job.local ? await admitLocalJob(scope, job, operating, outerProtection()) : job;
    return admitted.result ?? admitted.finish();
  }, display);
}

// A mid-job run retires the card's helpers whose work its own job branch holds, in the same repository transaction, and
// never reads the card or removes the job's worktree or branch. A job branch that moves before an effect retains it.
export async function retireJobHelpers(request, seams) {
  const job = `job/${request.issue}`;
  const display = (reason) => heldSingle(request, reason, `helpers of ${job}`);
  const initial = inspectJob(request, seams);
  if ('failure' in initial) return failure(initial.failure);
  if ('held' in initial) return display(initial.held);
  return repositoryCleanup(seams, initial.records[0].path, async (operating, scope) => {
    // Under the lock the inventory is read again, so a change made while waiting for it is seen.
    const inventory = scope ? inspectJob(request, operating) : initial;
    if ('failure' in inventory) return failure(inventory.failure);
    if ('held' in inventory) return display(inventory.held);
    const { helpers, records, refusal } = inventory;
    const issue = Number(request.issue);
    const own = 'byCard' in helpers ? helpers.byCard.get(issue) ?? [] : [];
    const report = createReport();
    if (refusal) {
      retainHelperTargets(helpers, own, records, report, refusal);
      return report.finish();
    }
    const git = gitCommand(operating);
    const tip = () => observedLine(git('rev-parse', '--verify', '--quiet', `refs/heads/${job}`));
    const commit = tip();
    if (!commit || !FULL_COMMIT.test(commit)) {
      retainHelperTargets(helpers, own, records, report, `${job} could not be read`);
      return report.finish();
    }
    const recheck = () => (tip() === commit ? null : `${job} moved during the check`);
    const docker = own.length ? dockerSnapshot(operating) : null;
    retireHelpers(issue, helpers, { commit, recheck },
      { seams: operating, git, records, docker, note: report.line, proof: recheck }, report, { notes: true });
    return report.finish();
  }, display);
}

// Whether the job's worktree is still registered at `path` with HEAD `head`, its branch at `tip` and each of its
// temporary worktrees at its path with its HEAD, as the sweep read them: the recheck before any of the job's processes
// is signalled and before any of its removals.
function unchangedSince(job, { path, head, tip, temporary }, requestPath, git, platform) {
  const again = readInventory(job, git, platform);
  if (!('records' in again)) return false;
  const now = jobRecord(again.records.slice(1), job, requestPath, platform);
  return again.tip === tip && now?.path === path && now?.HEAD === head &&
    temporary.every((target) => again.records.some((record) => record.path === target.path && record.HEAD === target.head));
}

/**
 * @typedef {{ issue: string, cls: string, path?: string, repository?: string | null, unchanged: () => boolean,
 *   backgroundDeliveryHold: () => string | null | undefined }} ClassedJob
 */

function inspectJob(request, seams) {
  const job = `job/${request.issue}`;
  const inventory = readInventory(job, gitCommand(seams), seams.platform);
  if ('failure' in inventory) return inventory;
  const helpers = readHelpers(gitCommand(seams));
  const [mainRecord, ...linked] = inventory.records;
  let path = request.path;
  if (path === undefined && !request.temporary) {
    try {
      path = registeredJobWorktrees(seams.root ?? mainRecord.path, () => inventory.listing, seams.platform).get(Number(request.issue))?.path;
    } catch (error) {
      return { held: errorReason(error) };
    }
  }
  const record = jobRecord(linked, job, path, seams.platform);
  /** @type {JobWorktree | undefined} */
  const worktree = record && { path: record.path, retained: null };
  if (worktree) {
    const canonical = canonicalPath(worktree.path);
    if (canonical.unresolved) worktree.retained = `could not be resolved: ${canonical.unresolved}`;
    if (canonical.path) worktree.canonical = canonical.path;
  }
  return { ...inventory, helpers, path, record, worktree, refusal: wholeRunRefusal(mainRecord, job, worktree, seams) };
}

// Local cleanup in two steps: the job's inventory and class, then `finish(retention)`, its removals, with `retention`, when
// given, retaining its worktree. `item` is the classed job, whose `unchanged` rereads whether its worktree and branch
// are still those it was classed with. `request.temporary` carries the sweep's attributable temporary targets.
// Without it a job worktree in the temporary folder retains every target. The card's helpers count among its targets,
// and `request.enrolled` marks a job bound to its Home, whose helpers are left to it. `request.preflight(path)`, given in
// a Home sweep, is why a worktree's Git settings forbid a read in it, or null; it runs before each Git read entering a
// helper and each place check's git ls-files.
function prepareJob(request, seams, inventory = inspectJob(request, seams)) {
  const job = `job/${request.issue}`;
  const gitArgs = (args) => (seams.root ? ['-C', seams.root, ...args] : args);
  const git = gitCommand(seams);
  if ('failure' in inventory) {
    const failed = failure(inventory.failure);
    return { finish: () => failed };
  }
  if ('held' in inventory) return { finish: () => heldSingle(request, inventory.held) };
  const { records, tip, record, worktree, helpers } = inventory;
  const branchPresent = tip !== null;
  const ownHelpers = 'byCard' in helpers ? helpers.byCard.get(Number(request.issue)) ?? [] : [];
  // Called only once the job has a worktree.
  const retainWorktree = (/** @type {string} */ reason) => {
    /** @type {JobWorktree} */ (worktree).retained ??= reason;
  };
  /** @type {{ root: string, entries: TemporaryTarget[], worktrees: TemporaryTarget[], conflicts: TemporaryTarget[] }} */
  const temporary = request.temporary ?? { root: temporaryRoot(seams).canonical, entries: [], worktrees: [], conflicts: [] };
  // A job worktree in the temporary folder is one of its temporary worktrees, held to their checks.
  const inTemporary = Boolean(worktree?.canonical) && atOrBelow(/** @type {string} */ (worktree?.canonical), temporary.root);
  const ownTarget = [...temporary.worktrees, ...temporary.conflicts].find(({ path }) => path === worktree?.path);
  const ownConflict = temporary.conflicts.find(({ path }) => path === worktree?.path);
  const extras = temporary.worktrees.filter(({ path }) => path !== worktree?.path);
  const conflicts = temporary.conflicts.filter(({ path }) => path !== worktree?.path);
  const temporaryTargets = [...temporary.entries, ...extras, ...conflicts];

  /** @type {{ issue: string, subject: string, cls?: string, reason?: string, proof?: string, line?: string }} */
  const sweep = { issue: request.issue, subject: worktree ? worktree.path : branchPresent || !temporaryTargets.length ? job : temporaryTargets[0].path };
  const finish = () => ({ ...report.finish(), sweep });
  const report = createReport();
  const retainAll = (reason) => {
    for (const path of request.scratch) report.retained('scratch', path, reason);
    if (worktree) report.retained('worktree', worktree.path, ownConflict?.reason ?? reason);
    for (const { path } of temporary.entries) report.retained('temporary', path, reason);
    for (const { path } of extras) report.retained('temporary worktree', path, reason);
    for (const { path, reason: held } of conflicts) report.retained('temporary worktree', path, /** @type {string} */ (held));
    if (branchPresent) report.retained('branch', job, reason);
    retainHelperTargets(helpers, ownHelpers, records, report, reason);
    return finish();
  };
  const present = Boolean(worktree || branchPresent || temporaryTargets.length || ownHelpers.length);
  const refusal = inventory.refusal ??
    (inTemporary && !request.temporary ? 'it lies in the temporary folder, which only the cleanup sweep removes' : null) ??
    (ownConflict?.reason === NO_TEMPORARY_HOME ? NO_TEMPORARY_HOME : null);
  const head = record?.HEAD;
  /** @type {Awaited<ReturnType<typeof import('./herdr-cleanup.mjs').localCleanupProof>>} */
  let proof;
  const proofHold = (verify = proof?.verify) => {
    try {
      verify?.();
      return null;
    } catch (error) {
      return /** @type {Error} */ (error).message;
    }
  };
  const branchProofHold = () => proofHold(proof?.verifyBranch);
  const unchanged = () => !proofHold() && unchangedSince(job, { path: record?.path, head, tip, temporary: extras }, inventory.path, git, seams.platform);
  const classedJob = (cls, facts = {}) => present ? {
    issue: request.issue, cls, path: record?.path, repository: facts.repository, unchanged,
    // Undefined means there is no witnessed delivery to recheck.
    backgroundDeliveryHold: () => proof?.verifyDelivery && proofHold(proof.verifyDelivery),
  } : undefined;
  const hold = (reason, preserveClass = false) => heldSingle(request, reason, sweep.subject, preserveClass ? sweep.cls : undefined);
  const local = {
    card: Number(request.issue), path: record?.path,
    commits: { head: head ?? null, tip, temporary: extras.map(({ path, head }) => ({ path, head })).sort((a, b) => a.path.localeCompare(b.path)) },
    get paths() {
      if (ownConflict?.reason === NO_TEMPORARY_HOME) throw new Error(NO_TEMPORARY_HOME);
      const outer = worktree?.canonical && codexOuterFolder(worktree, seams);
      if (outer && (outer.unusable || outer.unreadable)) throw new Error('the original Codex outer folder cannot be identified');
      if (temporary.conflicts.length) throw new Error('a temporary target is attributed to two cards');
      return [
        ...temporary.entries.map(({ path, identity }) => ({ kind: 'temporary', path, expected: identity, required: true })),
        ...extras.map(({ path, identity }) => ({ kind: 'temporary worktree', path, expected: identity, required: true })),
        ...request.scratch.map((path) => ({ kind: 'scratch', path })),
        ...(outer ? [{ kind: 'outer folder', path: outer.path }] : []),
        ...(worktree?.canonical ? runFolderPaths(worktree.canonical, seams).map((path) => ({ kind: 'run folder', path, required: true })) : []),
      ];
    },
    selector: /** @type {ReturnType<typeof cleanupSelector>} */ (undefined),
    effects: false,
    classify: (original) => {
      const evidence = deriveJob({ issue: request.issue, job, head: original.head, tip: original.tip,
        temporaryHeads: original.temporary.map(({ head }) => head) }, git, seams.run);
      return cleanupSelector(classifyJob(evidence), evidence);
    },
    assertLocalAbsent(checkpoint) {
      const listing = git('worktree', 'list', '--porcelain', '-z');
      const current = completeCommand(listing) && parseWorktreeList(listing.stdout, seams.platform);
      if (!current) throw new Error('the final Git worktree inventory is unreadable');
      const registered = registeredJobWorktrees(seams.root, () => listing.stdout, seams.platform);
      const paths = new Set([checkpoint.targets.worktree.path, ...checkpoint.targets.paths.map(({ path }) => path),
        ...checkpoint.commits.temporary.map(({ path }) => path)]);
      const ref = `refs/heads/${job}`;
      if (registered.has(Number(request.issue)) || current.some(({ path, branch }) => paths.has(path) || branch === ref)) {
        throw new Error('the original worktree or job branch is still registered');
      }
      const branch = git('rev-parse', '--verify', '--quiet', ref);
      if (branch.status !== 1 || branch.stdout !== '' || branch.stderr !== '') throw new Error('Git did not confirm that the job branch is absent');
    },
  };
  const settled = (result, item) => ({ item, local, hold, finish: () => result });
  if (refusal) {
    if (present) Object.assign(sweep, { cls: 'unknown', reason: refusal });
    return settled(retainAll(refusal), classedJob('unknown'));
  }

  /** @type {{ cls: string, reason?: string, proof?: string, unrecorded?: boolean } | null} */
  let classed = null;
  /** @type {ReturnType<typeof deriveJob> | undefined} */
  let facts;
  /** @type {ClassedJob | undefined} */
  let item;
  if (present) {
    facts = deriveJob({ issue: request.issue, job, head: record && head, tip, temporaryHeads: extras.map((target) => target.head) }, git, seams.run);
    classed = classifyJob(facts);
    item = classedJob(classed.cls, facts);
    Object.assign(sweep, classed);
    if (classed.cls === 'unmerged') sweep.line = unmergedLine(request.issue, job, record, tip, seams.root);
    if (classed.cls === 'open') {
      const untouched = [...temporary.entries.map(({ path }) => `untouched temporary ${path}`), ...extras.map(({ path }) => `untouched temporary worktree ${path}`)];
      if (!temporary.conflicts.length) return settled({ lines: untouched, retentions: [], exitCode: 0, sweep }, item);
      for (const line of untouched) report.line(line);
      for (const { path, reason } of temporary.conflicts) report.retained(path === worktree?.path ? 'worktree' : 'temporary worktree', path, reason);
      return settled(finish(), item);
    }
    if (!REMOVABLE.has(classed.cls)) return settled(retainAll(classed.reason), item);
  }
  local.selector = facts && cleanupSelector(classed, facts);
  local.effects = present || request.scratch.length > 0;
  /** @param {string} [retention] */
  const removeJob = (retention) => {
    /** @type {string | null} */
    let held = null;
    const proofFailure = proofHold(proof?.verifyDelivery) ?? proofHold();
    if (proofFailure) return hold(proofFailure);
    if (classed) {
      if (!unchanged()) {
        sweep.reason = CHANGED;
        return retainAll(CHANGED);
      }
      if (retention && worktree) retainWorktree(retention);
      // A job worktree in the temporary folder is held when another card claims it or it is not the folder the sweep read.
      held = inTemporary ? ownConflict?.reason ?? replacedSince(ownTarget) : null;
      if (held) retainWorktree(held);
      // A removal waits for the record: the worktree, and so its branch, stays until the published record carries receipts.
      if (classed.unrecorded && (worktree || temporaryTargets.length)) {
        sweep.reason = NO_RECEIPTS;
        if (worktree) retainWorktree(NO_RECEIPTS);
      }
    }

    const docker = worktree || request.scratch.length || temporaryTargets.length ? dockerSnapshot(seams) : null;
    if (docker?.absent) report.line('skipped containers: docker is not installed');

    let containers = { gone: new Set(), clean: false };
    if (worktree?.canonical && !held) {
      containers = worktreeChecks(/** @type {JobWorktree & { canonical: string }} */ (worktree), record, docker, seams, report, retainWorktree);
    }

    const context = { seams, git, records, worktree, docker, containers, note: report.line, preflight: request.preflight };
    if (worktree?.canonical && !held) {
      // A retained run folder keeps the worktree, so a later closeout can still compute the folder's prefix from it.
      const runFolderRetained = removeRunFolders(worktree.canonical, context, report, proof?.paths.filter(({ kind }) => kind === 'run folder').map(({ path }) => path));
      if (runFolderRetained) retainWorktree(runFolderRetained);
    }
    for (const path of request.scratch) {
      if (classed?.cls === 'merged-pr' && classed.unrecorded) {
        report.retained('scratch', path, NO_RECEIPTS);
        continue;
      }
      const original = proof?.paths.find((entry) => entry.kind === 'scratch' && entry.path === path)?.identity;
      const expected = original && `${original.dev}:${original.ino}`;
      const { absent, retained, forms } = removeScratch(path, context, expected,
        proof && (() => proofHold(() => proof?.verifyScratch(path))));
      if (absent) {
        report.absent('scratch', path);
      } else if (!retained) {
        report.removed('scratch', path);
      } else {
        report.retained('scratch', path, retained);
        // Removing the worktree would delete a retained target inside it.
        const places = worktree ? [worktree.path, ...(worktree.canonical ? [worktree.canonical] : [])] : [];
        if (forms && relates(forms, places, ['equal', 'below'])) retainWorktree(`holds retained scratch ${path}`);
      }
    }
    // The helpers go before the job checkout, which is kept while one of its own helpers is.
    if (classed || 'unreadable' in helpers) {
      const delivered = classed?.cls === 'merged-pr' ? facts?.pulls?.[0]?.headRefOid : undefined;
      const holds = retireHelpers(Number(request.issue), helpers, {
        commit: ownHelpers.length ? (delivered ?? fetchedMain(git)) : null, recheck: () => null,
      }, { ...context, proof: branchPresent ? branchProofHold : () => proofHold() }, report, {
        notes: !request.temporary,
        hold: classed?.unrecorded ? NO_RECEIPTS : request.enrolled ? ENROLLED_HELPERS : undefined,
      });
      if (worktree && holds.length) retainWorktree(holds[0]);
    }

    // A merged job's own files keep nothing on Linux, where the mount table is read, outside the temporary folder;
    // removeWorktree reads the HEAD again before the removal.
    const forced = (classed?.cls === 'merged-pr' || classed?.cls === 'direct') && seams.platform === 'linux' && !inTemporary;
    /** @type {Map<string, string>} */
    const stopped = new Map();
    if (worktree && !worktree.retained) {
      const inUse = useChecks(worktree.path, [worktree.path, worktree.canonical], true, true, context, stopped);
      if (inUse) retainWorktree(inUse.reason);
    }
    const codexFolder = worktree && !worktree.retained ? codexOuterFolder(worktree, seams) : null;
    if (worktree && !worktree.retained) {
      const contents = inTemporary ? () => temporaryContents(worktree.path, ownTarget?.identity, seams, { allowGit: true }) : undefined;
      // The snapshot is always taken when the job has a worktree.
      removeWorktree(context, retainWorktree, () => proofHold() ?? /** @type {NonNullable<typeof docker>} */ (docker).verify(), { forced, head, contents }, stopped);
    }
    if (!worktree) report.absent('worktree', job);
    else if (worktree.retained) report.retained('worktree', worktree.path, worktree.retained);
    else {
      report.removed('worktree', worktree.path);
      // Removal can expose a replacement branch before the next local effect.
      const branchFailure = branchPresent && branchProofHold();
      if (branchFailure) {
        sweep.reason = branchFailure;
        report.retained('branch', job, branchFailure);
        return finish();
      }
    }
    // Judged before the branch, so a retained outer folder stops the merged PR exception below.
    if (codexFolder && !(/** @type {JobWorktree} */ (worktree)).retained) removeCodexOuterFolder(codexFolder, context, report);
    if (classed && temporaryTargets.length) {
      const finished = /** @type {NonNullable<typeof facts>} */ (facts);
      removeTemporary({ entries: temporary.entries, worktrees: extras, conflicts }, {
        unrecorded: Boolean(classed.unrecorded),
        reach: finished.extraReach ?? {},
        delivered: classed.cls === 'merged-pr' ? finished.pulls?.[0]?.headRefOid : undefined,
        own: [worktree?.path, ...temporary.worktrees.map(({ path }) => path), ...temporary.conflicts.map(({ path }) => path)],
      }, context, report);
    }

    if (!branchPresent) {
      report.absent('branch', job);
    } else if (worktree?.retained) {
      report.retained('branch', job, 'its worktree is retained');
    } else {
      const unverified = docker?.failure ? `docker failed: ${docker.failure}` : docker?.verify();
      if (unverified) report.retained('branch', job, unverified);
      else if (classed?.cls === 'merged-pr') {
        const branchFailure = branchProofHold();
        if (branchFailure) {
          report.retained('branch', job, branchFailure);
          return finish();
        }
        // The merged PR class proves the inventoried tip is the delivered head.
        const currentTip = observedLine(git('rev-parse', '--verify', '--quiet', `refs/heads/${job}`));
        if (currentTip !== tip) {
          report.retained('branch', job, 'branch tip does not match the delivered head');
          return finish();
        }
        const deletion = seams.run(seams.git.command, gitArgs(['branch', '-d', job]), { env: { ...seams.git.env, LC_ALL: 'C' } });
        if (deletion.status === 0) report.removed('branch', job);
        else if (!report.hasRetentions() && notFullyMerged(deletion, job)) {
          const reason = removeExactBranch(job, tip, MERGED_PR_BRANCH, context, branchProofHold);
          if (reason) report.retained('branch', job, reason);
          else {
            report.line(`verified merged PR exception for branch ${job}`);
            report.removed('branch', job);
          }
        } else report.retained('branch', job, describe(deletion));
      } else {
        const removal = classed?.cls === 'nothing-own' ? NOTHING_OWN_BRANCH : INVENTORIED_BRANCH;
        const reason = removeExactBranch(job, tip, removal, context, branchProofHold);
        if (reason) report.retained('branch', job, reason);
        else report.removed('branch', job);
      }
    }
    // The closeout is recorded only when local cleanup removed the job's worktree and branch and retained nothing.
    if (worktree && branchPresent && !report.hasRetentions()) {
      // The origin deriveJob read through the command's own seam is handed over, so the recorder reads none of its own.
      recordJobEvent('closeout', { root: seams.root ?? seams.cwd, issue: Number(request.issue), repository: facts?.repository ? { value: facts.repository, source: 'observed' } : undefined }, { env: seams.env });
    }
    return finish();
  };
  return { item, local, hold, finish: removeJob,
    protect(verified) {
      proof = verified;
    } };
}

// The checks a worktree passes before its in-use checks, the job worktree's and each temporary worktree's: Docker
// readable, the command not running inside it, its registration not prunable and no server listening from it; the
// containers bound in it are then removed. Returns removeWorktreeContainers' result, or no container settled.
/** @param {JobWorktree & { canonical: string }} worktree @param {WorktreeRecord | undefined} record */
function worktreeChecks(worktree, record, docker, seams, report, retainWorktree) {
  if (docker?.failure) retainWorktree(`docker failed: ${docker.failure}`);
  const cwd = canonicalPath(seams.cwd);
  if (cwd.unresolved !== undefined) retainWorktree(`the working directory could not be resolved: ${cwd.unresolved}`);
  else if (atOrBelow(cwd.path, worktree.canonical)) retainWorktree('the command runs inside it');
  if (record?.prunable !== undefined) retainWorktree('run `git worktree prune`, then this command again');
  if (!worktree.retained) {
    const listener = inspectListenerUse(seams.run, [worktree.path, worktree.canonical]);
    if (listener) retainWorktree(listener);
  }
  return docker?.records ? removeWorktreeContainers(docker, worktree, report, retainWorktree) : { gone: new Set(), clean: false };
}

function notFullyMerged(result, job) {
  if (result.status !== 1 || result.stdout !== '') return false;
  const error = `error: the branch '${job}' is not fully merged`;
  const advice = `If you are sure you want to delete it, run 'git branch -D ${job}'`;
  return [
    `error: The branch '${job}' is not fully merged.\n${advice}.\n`,
    `${error}.\n${advice}\n`,
    `${error}\nhint: ${advice}\nhint: Disable this message with "git config advice.forceDeleteBranch false"\n`,
    `${error}\nhint: ${advice}\nhint: Disable this message with "git config set advice.forceDeleteBranch false"\n`,
    `${error}\nhint: ${advice}\n`,
    `${error}\n`,
  ].includes(result.stderr);
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const observedLine = (result) => completeCommand(result) ? completeLine(result.stdout) : null;
const originLine = (git) => observedLine(git('remote', 'get-url', 'origin'));
const fetchedMain = (git) => {
  const main = observedLine(git('rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main'));
  return main && COMMIT.test(main) ? main : null;
};
// Whether a commit is in fetched main: 'yes', 'no', or null when ancestry could not be read.
const ancestry = (git, commit, main) => {
  const read = git('merge-base', '--is-ancestor', commit, main);
  if (read.stdout !== '' || read.stderr !== '') return null;
  return read.status === 0 ? 'yes' : read.status === 1 ? 'no' : null;
};
const ghEnvironment = () => ({ ...process.env, GH_PROMPT_DISABLED: '1' });
const readJson = (result) => {
  if (!completeCommand(result)) return undefined;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return undefined;
  }
};
const MERGED_PR_FIELDS = 'url,number,state,headRefName,headRefOid,mergeCommit,isCrossRepository,baseRefName,mergedAt,body';

function readCardState(issue, repository, run) {
  const card = readJson(run('gh', ['issue', 'view', issue, '--repo', `github.com/${repository}`, '--json', 'state,stateReason'],
    { env: ghEnvironment() }));
  return isObject(card) && ['OPEN', 'CLOSED'].includes(card.state) ? card.state : undefined;
}

// What the sweep reads of one card, in the repository the clone's origin names, reading only as far as its class
// needs: { repository } alone when origin names none; `card` is the card's state, undefined when unreadable; `pulls`
// the merged pull requests of the job branch, undefined when unreadable; `main` fetched main's commit or null; `reach`
// each present commit's ancestry in main; `extraReach` each temporary worktree HEAD's; `mergeIn` the one candidate's
// merge commit ancestry; `direct` the commit the direct route reads, the job's HEAD or tip, else the one temporary
// worktree HEAD in main whose message carries `Closes #<issue>`, and `closes` whether it does; `deliveryUnknown` why the
// temporary worktree HEADs name no one such commit. The sweep never fetches.
function deriveJob({ issue, job, head, tip, temporaryHeads }, git, run) {
  const repository = githubRepositoryOf(originLine(git));
  if (!repository) return { repository };
  const state = readCardState(issue, repository, run);
  const facts = { repository, issue, job, head, tip, card: state };
  if (state !== 'CLOSED') return facts;
  const pulls = readJson(run('gh', ['pr', 'list', '--repo', `github.com/${repository}`, '--head', job, '--state', 'merged',
    '--json', MERGED_PR_FIELDS], { env: ghEnvironment() }));
  const main = fetchedMain(git);
  Object.assign(facts, { pulls: Array.isArray(pulls) ? pulls : undefined, main });
  if (!main) return facts;
  const inMain = (commit) => (COMMIT.test(commit) ? ancestry(git, commit, main) : null);
  const commits = unique([head, tip].filter((commit) => commit != null));
  facts.reach = Object.fromEntries(commits.map((commit) => [commit, inMain(commit)]));
  facts.extraReach = Object.fromEntries(unique(temporaryHeads).map((commit) => [commit, commit in facts.reach ? facts.reach[commit] : inMain(commit)]));
  const [candidate] = facts.pulls ?? [];
  if (facts.pulls?.length === 1 && isObject(candidate) && typeof candidate.mergeCommit?.oid === 'string' && COMMIT.test(candidate.mergeCommit.oid)) {
    facts.mergeIn = ancestry(git, candidate.mergeCommit.oid, main);
  }
  const closing = (message) => completeCommand(message) && message.stdout.split('\n').includes(`Closes #${issue}`);
  let direct = head ?? tip;
  let message;
  if (direct == null) {
    const delivered = [];
    for (const commit of Object.keys(facts.extraReach).filter((key) => facts.extraReach[key] === 'yes')) {
      const read = git('log', '-1', '--format=%B', commit);
      if (!completeCommand(read)) return { ...facts, deliveryUnknown: "its temporary checkout's commit message could not be read" };
      if (closing(read)) delivered.push({ commit, read });
    }
    if (delivered.length > 1) return { ...facts, deliveryUnknown: 'its temporary checkouts name more than one delivery' };
    direct = delivered[0]?.commit;
    message = delivered[0]?.read;
  } else if (facts.reach[direct] === 'yes') message = git('log', '-1', '--format=%B', direct);
  if (message) {
    facts.direct = direct;
    facts.unreadableMessage = !completeCommand(message);
    facts.closes = closing(message);
    // The direct push's record: its Pushed checks line and a run-log receipt, both outside comments and fences.
    facts.recorded = facts.closes && readable(message.stdout).split('\n').some((line) => line.startsWith('Pushed checks:')) &&
      hasPublishedReceipt(message.stdout);
  }
  return facts;
}

// Classify from supplied local commits and read-only Git and GitHub observations.
/** @param {{ issue: string, head?: string, tip?: string, temporaryHeads?: string[] }} request */
export function classifyCard({ issue, head, tip, temporaryHeads = [] }, { git, run }) {
  if (head == null && tip == null && temporaryHeads.length === 0) {
    return { cls: 'unknown', reason: 'its local commits are unavailable' };
  }
  return classifyJob(deriveJob({ issue, job: `job/${issue}`, head, tip, temporaryHeads }, git, run));
}

// Whether the one merged pull request is this job's, in the origin's repository, merged into fetched main.
function verifiedCandidate(pr, { repository, job, mergeIn }) {
  const link = isObject(pr) && typeof pr.url === 'string' ? parsePr(pr.url) : null;
  return Boolean(link && isGithubRepository(`https://github.com/${repository}`, link.repository) &&
    link.number === String(pr.number) && pr.state === 'MERGED' && pr.isCrossRepository === false &&
    pr.headRefName === job && pr.baseRefName === 'main' && typeof pr.headRefOid === 'string' && COMMIT.test(pr.headRefOid) &&
    validMergeTimestamp(pr.mergedAt) && mergeIn === 'yes');
}

// The card's class from deriveJob's facts, the first that holds: { cls, reason } to hold it, or { cls, proof } naming
// what makes a finished job's removal safe.
export function classifyJob(facts) {
  const unknown = (reason) => ({ cls: 'unknown', reason });
  if (!facts.repository) return unknown('origin names no GitHub repository');
  if (!facts.card) return unknown('its card could not be read');
  if (facts.card === 'OPEN') return { cls: 'open', reason: 'its card is open' };
  if (!facts.pulls) return unknown('its merged pull requests could not be read');
  if (!facts.main) return unknown('fetched main is unavailable');
  const reach = Object.values(facts.reach);
  if (reach.includes(null)) return unknown('its ancestry in fetched main could not be read');
  if (facts.deliveryUnknown) return unknown(facts.deliveryUnknown);
  if (facts.pulls.length > 1) return unknown(`${facts.pulls.length} merged pull requests name its branch`);
  const [pr] = facts.pulls;
  const one = facts.pulls.length === 1;
  if (one && !verifiedCandidate(pr, facts)) return unknown('its merged pull request does not verify this job in this repository');
  if (one && [facts.head, facts.tip].every((commit) => commit == null || commit === pr.headRefOid)) {
    return { cls: 'merged-pr', proof: `merged pull request ${pr.url}`, unrecorded: typeof pr.body !== 'string' || !hasPublishedReceipt(pr.body) };
  }
  if (facts.unreadableMessage) return unknown('its commit message could not be read');
  if (facts.closes && reach.every((answer) => answer === 'yes')) {
    return { cls: 'direct', proof: `commit ${facts.direct} in fetched main`, unrecorded: !facts.recorded };
  }
  if (reach.every((answer) => answer === 'yes')) return { cls: 'nothing-own', proof: 'no commits of its own outside fetched main' };
  return { cls: 'unmerged', reason: 'it has commits outside fetched main' };
}

function cleanupSelector(classed, facts) {
  if (classed?.unrecorded || Object.values(facts.extraReach ?? {}).includes(null)) return undefined;
  if (classed?.cls === 'merged-pr') {
    const { url, number, headRefName, headRefOid, baseRefName, mergeCommit, mergedAt } = facts.pulls[0];
    return { cls: classed.cls, url, number, headRefName, headRefOid, baseRefName, mergeCommit: mergeCommit.oid, mergedAt };
  }
  if (classed?.cls === 'direct') return { cls: classed.cls, commit: facts.direct };
  if (classed?.cls === 'nothing-own') return { cls: classed.cls };
  return undefined;
}

// The unmerged card's line: each held target with its commit, and the exact commands that keep or drop them, run in
// the clone at `root` when given. A detached worktree beside the branch is kept on a branch of its own.
function unmergedLine(issue, job, record, tip, root) {
  const operand = (path) => /^[A-Za-z0-9_./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
  const git = root ? `git -C ${operand(root)}` : 'git';
  const path = record?.path;
  const held = [...(tip ? [`branch ${job} at ${tip}`] : []), ...(path ? [`worktree ${path} at ${record.HEAD}`] : [])];
  const keepBranch = `${git} branch -m ${job} kept/${issue}`;
  const checkout = path && `git -C ${operand(path)}`;
  const keep = !path ? keepBranch
    : !('detached' in record) ? `${checkout} branch -m ${job} kept/${issue}`
      : tip ? `${keepBranch} && ${checkout} switch -c kept/${issue}-detached` : `${checkout} switch -c kept/${issue}`;
  const drop = [...(path ? [`${git} worktree remove ${operand(path)}`] : []), ...(tip ? [`${git} branch -D ${job}`] : [])].join(' && ');
  return `sweep #${issue} unmerged: held: ${held.join(' and ')}; keep: ${keep} | drop: ${drop}`;
}

const indent = (line) => `  ${line}`;

// A classed card's line: an unmerged card's keep-or-drop line, else what the sweep did with it and why.
function cardLine({ sweep, exitCode, retentions }) {
  if (sweep.line) return sweep.line;
  const card = `sweep #${sweep.issue} ${sweep.cls}: `;
  if (sweep.cls === 'open') return `${card}untouched: ${sweep.subject}: ${sweep.reason}`;
  return exitCode === 4 ? `${card}held: ${sweep.subject}: ${sweep.reason ?? `${retentions.length} target(s) retained`}`
    : `${card}removed: ${sweep.subject}: ${sweep.proof}`;
}

// The sweep's closing lines: the count of each class and of outer folders with a line, then complete, or incomplete
// with how many held items it left, how many projects it could not sweep, how many background items it did not end and
// how many temporary items it held unattributed and for which jobs it held native cleanup. It also returns whether
// the sweep is incomplete, the one answer the closing line and the exit code share.
function summaryLines(classes, outer, left, unswept = 0, unresolved = 0, temporary = 0, nativeHeld = new Map()) {
  const jobs = CLASSES.reduce((sum, cls) => sum + classes[cls], 0);
  const incomplete = Boolean(left || unswept || unresolved || temporary || nativeHeld.size);
  const addresses = [...nativeHeld.values()];
  const heldNames = [...nativeHeld].map(([card, address]) => (addresses.filter((held) => held === address).length > 1 ? `job/${card}` : address));
  const lines = [
    `cleanup sweep: ${jobs} job(s): ${CLASSES.map((cls) => `${classes[cls]} ${cls}`).join(', ')}; ${outer} outer folder(s)`,
    incomplete ? `cleanup sweep: incomplete, ${left} finished job(s) left${unswept ? `, ${unswept} project(s) not swept` : ''}${
      unresolved ? `; ${unresolved} background item(s) not ended` : ''}${temporary ? `; ${temporary} temporary item(s) held` : ''}${
      nativeHeld.size ? `; native cleanup held for ${nativeHeld.size} job(s): ${heldNames.join(', ')}` : ''}`
      : 'cleanup sweep: complete, 0 finished jobs left',
  ];
  return { lines, incomplete };
}

function heldSingle(request, reason, subject = `job/${request.issue}`, cls = 'unknown') {
  const report = createReport();
  report.retained('job', subject, reason);
  return { ...report.finish(), sweep: { issue: request.issue, subject, cls, reason } };
}

// A one-card sweep's report: the card's line, its cleanup lines indented beneath it, then the summary.
export function sweepReport(result) {
  const { sweep } = result;
  const classes = Object.fromEntries(CLASSES.map((cls) => [cls, sweep.cls === cls ? 1 : 0]));
  return [...(sweep.cls ? [cardLine(result)] : []), ...result.lines.map(indent), ...summaryLines(classes, 0, result.exitCode === 4 ? 1 : 0).lines];
}

/**
 * `held` is each line of a temporary item held unattributed, printed once however many repositories read it.
 * `outcomes` uses the integration root to distinguish repositories that have the same card number.
 * @typedef {{ classes: Record<string, number>, outer: number, left: number, unswept: number, unresolved: number, held: Set<string>, lines: string[], nativeHolds: Map<number, string>, outcomes: Map<string, Map<number, SweepCardOutcome>> }} SweepTally
 */

/** @typedef {{ local?: ReturnType<typeof heldSingle> | ReturnType<typeof failure>, native?: 'retired' | { held: string } }} SweepCardOutcome */
/** @typedef {{ liveStopAllowed: (record: unknown, runtime: 'claude' | 'codex') => boolean, print: (line: string) => void }} CleanupWake */
/** @typedef {{ root: string, project?: string, authorize: () => Promise<void>, liveStopAllowed: CleanupWake['liveStopAllowed'] }} SweepSelection */
/** @typedef {CleanupWake & Pick<SweepSelection, 'authorize'>} SweepWake */

// Ordinary sweeps traverse the home and its enrolled clones. A verified wake sweeps one repository and its
// attributable targets, carrying native outcomes separately from the local counts.
/** @param {SweepSelection} [selection] */
export async function sweepJobs(seams, selection) {
  /** @type {SweepTally} */
  const tally = { classes: Object.fromEntries(CLASSES.map((cls) => [cls, 0])), outer: 0, left: 0, unswept: 0, unresolved: 0,
    held: new Set(), lines: [], nativeHolds: new Map(), outcomes: new Map() };
  const wake = selection && { authorize: selection.authorize, liveStopAllowed: selection.liveStopAllowed, print: (line) => tally.lines.push(line) };
  const outer = outerProtection();
  if (selection?.project !== undefined) {
    const project = coordinatedHomeProjects(selection.root).find(({ name }) => name === selection.project);
    if (!project) return failure(`no coordinated project is named "${selection.project}"`);
    await sweepProject(project.name, project.root, selection.root, seams, tally, undefined, outer, wake);
  } else {
    const initial = readJobInventory(seams);
    if ('failure' in initial) return failure(initial.failure);
    if (selection && selection.root !== initial.main) return failure('the selected integration root changed before the sweep');
    await repositoryCleanup(seams, initial.main, async (operating, scope) => {
      const inventory = scope ? readJobInventory(operating) : initial;
      if ('failure' in inventory) throw new Error(inventory.failure);
      const folder = readTemporaryFolder(operating, inventory.main, tally);
      await sweepCards(inventory, operating, tally, readTemporary(folder, folder.origin, inventory, operating.uid), scope, outer);
      if (!wake) {
        let projects = [];
        try {
          projects = coordinatedHomeProjects(inventory.main);
        } catch (error) {
          outer.unknown ??= "the home's projects could not verify their cleanup targets";
          tally.unswept += 1;
          tally.lines.push(`cleanup sweep: the home's projects could not be read: ${errorReason(error)}`);
        }
        for (const { name, root } of projects) await sweepProject(name, root, inventory.main, operating, tally, folder, outer);
        sweepOuterFolders(inventory.records, operating, tally, outer);
      }
      scope?.verifyRoot();
    }, (reason) => {
      const folder = readTemporaryFolder(seams, initial.main, tally);
      const temporary = readTemporary(folder, folder.origin, initial, seams.uid);
      for (const line of temporary.held) holdTemporary(tally, line);
      const cards = cleanupCards(initial, temporary);
      for (const card of cards) tallyJob(tally, initial.main, card, heldSingle({ issue: String(card) }, reason, initial.worktrees.get(card)?.path));
      if (!cards.length) {
        tally.left += 1;
        tally.lines.push(`cleanup sweep: repository ${initial.main}: held: ${reason}`);
      }
      if (!wake) sweepOuterFolders(initial.records, seams, tally, { ...outer, unknown: reason });
    }, wake);
  }
  const summary = summaryLines(tally.classes, tally.outer, tally.left, tally.unswept, tally.unresolved, tally.held.size, tally.nativeHolds);
  return {
    lines: [...tally.lines, ...summary.lines],
    exitCode: summary.incomplete ? 4 : 0,
    ...(wake && { outcomes: tally.outcomes }),
  };
}

// A git runner for the job-cards reads, in the clone at `seams.root` when given: a command's output, or a throw naming
// why it did not exit 0.
const gitCommand = (seams) => (...args) => seams.run(seams.git.command, seams.root ? ['-C', seams.root, ...args] : args, { env: seams.git.env });

const gitReader = (seams) => (args) => {
  const result = gitCommand(seams)(...args);
  if (result.status !== 0) throw new Error(describe(result));
  return result.stdout;
};

// The fetched settings that govern cleanup: those of the clone at `seams.root`, or of the home at `home` where given.
function cleanupSettings(seams, home) {
  try {
    const git = gitCommand(home === undefined ? seams : { ...seams, root: home });
    const { herdr, runtimes } = readFetchedSettings({ git(args) {
      const result = git(...args);
      if (!completeCommand(result)) throw new Error('the fetched settings could not be read');
      return result.stdout;
    } });
    return { enabled: herdr === true, runtimes };
  } catch (error) {
    return { reason: /** @type {Error} */ (error).message };
  }
}

const HOME_SWEEP_ONLY = "an enrolled project's job is removed only by the Home's project sweep";
const HOME_HERDR_OFF = "an enrolled project's job is removed only on its Herdr witness, which the Home's fetched main does not enable";

// The one boundary every cleanup command crosses. `launch`, which only the Home's project sweep passes for an entry that
// records a repositoryId, makes the Home the policy source and launch folder: the entry must pass launchableEntry, and
// removal takes the Herdr witness path or holds, never ordinary cleanup. Without it, a clone of a launchable entry holds,
// so a Home-launched job leaves only through its Home's project sweep; so does one whose Home cannot be read or whose
// entry records a repositoryId but fails a launch check. Only a legacy entry with no repositoryId keeps ordinary cleanup.
/** @param {SweepWake} [wake] @param {{ home: string, repositoryId: string }} [launch] */
async function repositoryCleanup(seams, expectedRoot, work, held, wake, launch) {
  const homeRuntimes = (home) => {
    const read = cleanupSettings(seams, home);
    if (read.reason) throw new Error(read.reason);
    return read.runtimes;
  };
  if (!launch) {
    let enrolled;
    try {
      enrolled = enrolledClone(expectedRoot, homeRuntimes);
    } catch (error) {
      return held(`${HOME_SWEEP_ONLY}: ${errorReason(error)}`);
    }
    if (enrolled) return held(HOME_SWEEP_ONLY);
  }
  const settings = cleanupSettings(seams, launch?.home);
  if (launch) {
    if (settings.reason) return held(`${HOME_HERDR_OFF}: ${settings.reason}`);
    try {
      launchableEntryAt(launch.home, expectedRoot, settings.runtimes);
    } catch (error) {
      return held(errorReason(error));
    }
    if (!settings.enabled) return held(HOME_HERDR_OFF);
  }
  if (settings.reason) return held(settings.reason);
  if (!settings.enabled) return work(seams);
  const location = canonicalPath(expectedRoot);
  if (!location.path) return held(`the repository integration root could not be resolved: ${location.unresolved}`);
  let implementation;
  try {
    implementation = await import('./herdr-cleanup.mjs');
  } catch {
    return held('Herdr is enabled but its cleanup implementation is unavailable; install the Herdr add-on files, then retry');
  }
  const operating = { ...seams, root: location.path };
  if (wake) {
    try {
      await wake.authorize();
    } catch (error) {
      return held(errorReason(error));
    }
  }
  const nativeWake = wake && { liveStopAllowed: wake.liveStopAllowed, print: wake.print };
  return implementation.withLocalCleanup(location.path, gitReader(operating), async (scope) => {
    const fresh = cleanupSettings(operating, launch?.home);
    if (!fresh.enabled) throw new Error(fresh.reason ?? 'Herdr enablement changed while waiting for the repository lock');
    await wake?.authorize();
    return work(operating, { ...scope, proof: implementation.localCleanupProof, enrolled: Boolean(launch) });
  }, held, nativeWake, launch && { root: launch.home, repositoryId: launch.repositoryId });
}

// `enrolled` marks a scope bound to its Home by the project sweep of an entry that records a repositoryId.
/** @typedef {import('./herdr-cleanup.mjs').LocalCleanupScope & { proof: typeof import('./herdr-cleanup.mjs').localCleanupProof, enrolled: boolean }} CleanupScope */

/** @returns {{ paths: Map<string, string>, unknown?: string }} */
const outerProtection = () => ({ paths: new Map() });

// Admit a job's local removal on its Herdr cleanup proof. A job with no proof keeps ordinary cleanup, except an enrolled
// project's, which holds because its original terminal generation could not be proven.
async function admitLocalJob(scope, job, seams, outer, wake) {
  let identified = false;
  const reserve = (path) => {
    const target = canonicalPath(path).path ?? path;
    outer.paths.set(target, 'it belongs to an associated Herdr checkout and needs its original cleanup proof');
    identified = true;
  };
  try {
    const proof = await scope.proof(scope, job.local, gitReader(seams), reserve);
    if (!proof) {
      if (scope.enrolled) throw new Error("the enrolled job's original terminal generation could not be proven");
      if (wake?.pending) throw new Error('the pending cleanup record has no verified original generation');
      return job;
    }
    job.protect?.(proof);
    if (wake && (job.local.effects || !wake.hasLocal)) {
      await proof.beforeLocal?.();
      return { ...job, retire: proof.retire };
    }
    if (wake?.pending) wake.hold('the pending cleanup has no admitted local result');
    return job;
  } catch (error) {
    const reason = /** @type {Error} */ (error).message;
    if (!identified) outer.unknown ??= `a Herdr cleanup candidate is held: ${reason}`;
    wake?.hold(reason);
    if (!job.local.effects || (wake && !wake.hasLocal)) return { ...job, item: undefined };
    return { result: job.hold(reason, Boolean(wake)) };
  }
}

// A repository's job inventory: { main, records, worktrees, cards, helpers, helperCards } with its main worktree's path,
// every registered worktree, its job worktrees by card, `layouts` adding job folders, its job branches' cards, its helper
// branches and the cards they name; or { failure }.
function readJobInventory(seams, layouts = []) {
  const git = gitReader(seams);
  try {
    const listing = readOf('the worktrees', () => git(['worktree', 'list', '--porcelain', '-z']));
    const records = parseWorktreeList(listing, seams.platform);
    if (!records) throw new Error('the worktrees could not be read: git worktree list printed an unreadable registry');
    const main = records[0].path;
    // registeredJobWorktrees reads only the worktree list, which is read already.
    const worktrees = registeredJobWorktrees(seams.root ?? main, () => listing, seams.platform, layouts);
    const helpers = readHelpers(gitCommand(seams));
    if ('unreadable' in helpers) throw new Error(`the helper branches could not be read: ${helpers.unreadable}`);
    return { main, records, worktrees, cards: jobBranchCards(git), helpers, helperCards: [...helpers.byCard.keys()] };
  } catch (error) {
    return { failure: errorReason(error) };
  }
}

function cleanupCards({ worktrees, cards, helperCards }, temporary) {
  return [...new Set([...worktrees.keys(), ...cards, ...helperCards, ...temporary.byCard.keys(), ...temporary.worktrees.keys(), ...temporary.conflicts.keys()])].sort((a, b) => a - b);
}

function cardOutcome(tally, root, card) {
  let cards = tally.outcomes.get(root);
  if (!cards) tally.outcomes.set(root, cards = new Map());
  let outcome = cards.get(card);
  if (!outcome) cards.set(card, outcome = {});
  return outcome;
}

function tallyJob(tally, root, card, result) {
  cardOutcome(tally, root, card).local = result;
  if (!('sweep' in result)) {
    tally.classes.unknown += 1;
    tally.left += 1;
    tally.lines.push(`sweep #${card} unknown: held: job/${card}: ${result.lines.join('; ').replace(/^closeout-cleanup: /, '')}`);
  } else if (result.sweep.cls) {
    tally.classes[result.sweep.cls] += 1;
    if (result.exitCode === 4) tally.left += 1;
    tally.lines.push(cardLine(result), ...result.lines.map(indent));
  }
}

// Native-only legacy records have no checkout left to classify. The issue read is solely diagnostic.
async function reportLegacyWake(scope, card, run, hold) {
  const state = readCardState(String(card), scope.origin, run);
  if (state === 'OPEN') return;
  if (state !== 'CLOSED') return hold('the legacy native record has no readable closed card');
  const address = scope.native.addressForCard(card);
  if (!address) return hold('the closed card has no unambiguous original native generation');
  try {
    const record = await readRecord(herdrCommand('hc', 5_000), address, 'identify the legacy cleanup record', (raw) => raw);
    if (record?.address !== address || record.cwd !== scope.root.path || !['live', 'finished'].includes(record.state)) {
      throw new Error('the legacy native record has no verified identity for this repository');
    }
    hold('the closed card has no original local cleanup checkpoint');
  } catch (error) {
    hold(errorReason(error));
  }
}

// Classify and admit each card before background cleanup, then run local removals and any proved native retirement.
/** @param {CleanupScope} [scope] @param {(path: string) => string | null} [helperPreflight] */
async function sweepCards(inventory, seams, tally, temporary, scope, outer = outerProtection(), helperPreflight) {
  const { main, records, worktrees, helpers } = inventory;
  for (const line of temporary.held) holdTemporary(tally, line);
  // Once per repository: a card's own run in a sweep prints no helper notes.
  tally.lines.push(...unattributedHelperLines(helpers, records));
  const targets = (/** @type {Map<number, TemporaryTarget[]>} */ map, /** @type {number} */ card) => map.get(card) ?? [];
  const cards = new Set(cleanupCards(inventory, temporary));
  const pending = new Set(scope?.pendingCards);
  const hold = (card, path, reason) => {
    const recorded = scope?.native.addressForCard(card, path);
    const address = typeof recorded === 'string' && LOCAL_HERDR_TERMINAL.test(recorded) ? recorded : `job/${card}`;
    tally.lines.push(`sweep record ${address}: held: ${reason}`);
    tally.nativeHolds.set(card, address);
    cardOutcome(tally, main, card).native = { held: reason };
  };
  const jobs = [];
  for (const card of [...new Set([...cards, ...pending])].sort((a, b) => a - b)) {
    const path = worktrees.get(card)?.path;
    const job = prepareJob({ issue: String(card), scratch: [], path, enrolled: Boolean(scope?.enrolled), preflight: helperPreflight, temporary: {
      root: temporary.root, entries: targets(temporary.byCard, card), worktrees: targets(temporary.worktrees, card), conflicts: targets(temporary.conflicts, card),
    } }, seams);
    const hasLocal = cards.has(card);
    const wake = scope?.wake && { hasLocal, pending: pending.has(card), hold: (reason) => hold(card, path, reason) };
    if (scope && !job.local) {
      outer.unknown ??= `the cleanup targets of #${card} could not be read`;
      wake?.hold(outer.unknown);
    }
    const admitted = scope && job.local && (!wake || wake.pending || job.local.effects)
      ? await admitLocalJob(scope, job, seams, outer, wake) : job;
    jobs.push({ card, path, hasLocal, job: admitted });
  }
  // Ordinary cleanup still protects a marker-only outer folder after its Git targets disappear.
  for (const card of scope?.native.cards ?? []) {
    if (cards.has(card) || pending.has(card)) continue;
    if (scope?.wake) await reportLegacyWake(scope, card, seams.run, (reason) => hold(card, undefined, reason));
    else await admitLocalJob(scope, { local: { card }, hold: () => undefined }, seams, outer);
  }
  const items = jobs.flatMap(({ job: { item } }) => (item ? [item] : []));
  // No process is signalled in a temporary worktree whose attribution is held.
  const claimed = new Set([...temporary.conflicts.values()].flat().map(({ path }) => path));
  const background = await endFinishedJobProcesses(items.find(({ repository }) => repository)?.repository, items, records, seams, claimed);
  tally.lines.push(...background.lines);
  tally.unresolved += background.unresolved;
  for (const { card, path, hasLocal, job } of jobs) {
    const issue = String(card);
    const blocked = background.blocked.get(issue);
    const local = hasLocal
      ? job.result ?? (blocked ? job.hold(blocked, Boolean(scope?.wake)) : job.finish(background.retain.get(issue)))
      : undefined;
    if (local) tallyJob(tally, main, card, local);
    if (!job.retire) continue;
    if (local?.exitCode === 4) {
      hold(card, path, 'local cleanup retained the original targets');
      continue;
    }
    try {
      await job.retire();
      cardOutcome(tally, main, card).native = 'retired';
    } catch (error) {
      hold(card, path, errorReason(error));
    }
  }
}

const BACKGROUND_NOT_CHECKED = 'sweep background processes: not checked: working folders are read only on Linux';
const RECORD_ROLES = /** @type {const} */ (['watch', 'launcher', 'forwarder']);
const RECORD_NOT_CLEARED = 'its merge watch record is not cleared';
const ENDED_UNATTRIBUTED = "its merge watch has ended and no finished job's process it names was running; run node scripts/merge-watch.mjs <pull request> in the job that ran it";

// The background processes of one repository's classed jobs, after every job is classed and before any removal. Only
// Linux shows a process's working folder, so elsewhere it reads nothing and prints one line. On Linux, with `repo` the
// GitHub repository the jobs' origin names: a process is a target only when its working folder lies in a finished job's
// worktree, the deepest registered worktree (`records`) there, and either the repository's merge watch record names its
// pid and start time and its arguments fit the recorded role, or it is a delivery hold, and that worktree is not one of
// `claimed`, the temporary worktrees whose attribution is held. Each job's targets are ended only
// after rechecking physical identity and any witnessed delivery, and only while each still has the start time and
// arguments read. Recovery checks the original record and hook when a named process is ended or the attributed watch
// exits during delivery verification. A failed recovery retains the worktree. A recorded process no finished job owns
// and a dead record nothing ended are reported. `blocked` holds all remaining effects for a job whose witnessed
// delivery verification failed.
/** @param {string | null | undefined} repo @param {ClassedJob[]} items @param {WorktreeRecord[]} records @param {Set<string>} claimed */
async function endFinishedJobProcesses(repo, items, records, seams, claimed) {
  /** @type {Map<string, string>} */
  const retain = new Map();
  /** @type {Map<string, string>} */
  const blocked = new Map();
  if (seams.platform !== 'linux') return { lines: [BACKGROUND_NOT_CHECKED], unresolved: 0, retain, blocked };
  // Known limit: with no classifiable job the origin is not read, and the next merge watch's start reports a stale record.
  if (!repo) return { lines: [], unresolved: 0, retain, blocked };
  // Loaded here: a static import closes the cycle merge-watch -> pre-approved-run -> closeout-cleanup.
  const watch = await import('./merge-watch.mjs');
  const readTable = seams.processTable ?? (() => watch.platformProcessTable(seams.platform));
  const stateDir = seams.watchStateDir ?? watch.defaultStateDir();
  let rows;
  let retained;
  try {
    rows = readTable();
    retained = watch.readRetainedWatch(stateDir, repo, rows, seams.platform);
  } catch (error) {
    return { lines: [`sweep background processes: held: ${errorReason(error)}`], unresolved: 1, retain, blocked };
  }
  const lines = [];
  let unresolved = 0;
  const procRoot = seams.procRoot ?? '/proc';
  const worktrees = records.map(({ path }) => ({ path: canonicalPath(path).path ?? path, item: claimed.has(path) ? undefined : items.find((item) => item.path === path) }));
  // A process's working folder, or `deleted` or `unreadable`, and the job whose worktree is the deepest there.
  const place = (pid) => {
    let folder;
    try {
      folder = readlinkSync(join(procRoot, String(pid), 'cwd'));
    } catch {
      return { folder: 'unreadable' };
    }
    if (folder.endsWith(' (deleted)')) return { folder: 'deleted' };
    const [deepest] = worktrees.filter(({ path }) => atOrBelow(folder, path)).sort((a, b) => b.path.length - a.path.length);
    return { folder, item: deepest?.item };
  };
  const roleOf = (row) => RECORD_ROLES.find((role) => retained?.identities[role]?.pid === row.pid &&
    retained.identities[role].started === row.started && watch.argsFit(role, row.args, repo))
    ?? (watch.isHoldDelivery(row.args) ? 'hold' : undefined);
  const finished = (item) => Boolean(item && REMOVABLE.has(item.cls));
  const named = ({ row, role, item }) => `sweep process pid ${row.pid} (${role}) of #${item.issue}`;

  const targets = [];
  for (const row of rows) {
    const role = roleOf(row);
    if (!role) continue;
    const { folder, item } = place(row.pid);
    if (finished(item)) targets.push({ row, role, item });
    else if (role !== 'hold' && !retained?.live && !item) {
      unresolved += 1;
      lines.push(`sweep process pid ${row.pid} (${role}): held: not attributable to a finished job: ${folder}`);
    }
  }
  /** @type {Map<ClassedJob, boolean>} */
  const rechecked = new Map();
  const ending = targets.filter((target) => {
    if (!rechecked.has(target.item)) rechecked.set(target.item, target.item.unchanged());
    if (rechecked.get(target.item)) return true;
    unresolved += 1;
    lines.push(`${named(target)}: held: ${CHANGED}`);
    return false;
  });
  const byPid = new Map(ending.map((target) => [target.row.pid, target]));
  const blockBackground = (item, reason) => {
    blocked.set(item.issue, reason);
    throw new Error(reason);
  };
  const requireBackgroundDelivery = (item) => {
    const reason = blocked.get(item.issue) ?? item.backgroundDeliveryHold();
    if (reason) blockBackground(item, reason);
    return reason === null;
  };
  const withheld = new Set();
  let unsignalledWatch;
  let watchSignalAttempted = false;
  const eligible = (pid) => !blocked.has(byPid.get(pid).item.issue) && !withheld.has(pid);
  const matchingPlace = (row, target) => row.started === target.row.started && row.args === target.row.args
    ? place(row.pid) : undefined;
  // The eligible targets still running with the start time and arguments read, in the same job's worktree.
  const rescan = () => {
    let fresh;
    try {
      fresh = readTable();
    } catch {
      return 'unchecked';
    }
    return fresh.filter((row) => {
      const target = byPid.get(row.pid);
      return target && eligible(row.pid) && matchingPlace(row, target)?.item === target.item;
    }).map(({ pid }) => pid);
  };
  const kill = seams.kill ?? ((pid, signal) => process.kill(pid, signal));
  const { stopped: signalledAndGone, survivors } = byPid.size
    ? stopProcesses([...byPid.keys()], {
      kill(pid, signal) {
        const target = byPid.get(pid);
        if (requireBackgroundDelivery(target.item)) {
          // The provider lookup may outlast either the original checkout or the process found by stopProcesses.
          if (!target.item.unchanged()) blockBackground(target.item, CHANGED);
          let row;
          try {
            row = readTable().find((row) => row.pid === pid);
          } catch (error) {
            blockBackground(target.item, `could not recheck the process table: ${errorReason(error)}`);
          }
          const position = row && matchingPlace(row, target);
          if (position?.folder === 'unreadable') blockBackground(target.item, 'could not recheck the background process working folder');
          if (position?.item !== target.item) {
            if (target.role === 'watch' && !watchSignalAttempted && (!row || row.started !== target.row.started)) {
              unsignalledWatch = target;
            }
            withheld.add(pid);
            throw new Error('the attributed background process changed before the signal');
          }
        }
        if (target.role === 'watch') watchSignalAttempted = true;
        kill(pid, signal);
      },
      sleep: seams.sleep, processesUsing: rescan,
    })
    : { stopped: [], survivors: [] };
  // Exclusion after a delivery refusal is not evidence that even an earlier signalled process exited.
  const stopped = signalledAndGone.filter(eligible);
  for (const pid of stopped) lines.push(`${named(byPid.get(pid))}: ended`);
  for (const pid of survivors.filter(eligible)) {
    unresolved += 1;
    lines.push(`${named(byPid.get(pid))}: held: still running after SIGKILL`);
  }

  if (retained) {
    const recordPath = watch.watchRecordPath(stateDir, repo);
    const recoveryTargets = stopped.map((pid) => byPid.get(pid)).filter(({ role }) => role !== 'hold');
    if (unsignalledWatch && !blocked.has(unsignalledWatch.item.issue)) recoveryTargets.push(unsignalledWatch);
    if (!recoveryTargets.length) {
      if (!retained.live && !ending.some(({ role, item }) => role !== 'hold' && blocked.has(item.issue))) {
        unresolved += 1;
        lines.push(`sweep watch record ${recordPath}: held: ${ENDED_UNATTRIBUTED}`);
      }
    } else {
      const owners = new Set(recoveryTargets.map(({ item }) => item));
      const watchOptions = {
        ghExec: async (args) => {
          const result = seams.run('gh', args, { env: { ...process.env, GH_HOST: 'github.com' } });
          if (result.status === 0) return result.stdout;
          throw Object.assign(new Error(describe(result)), result.absent ? { code: 'ENOENT' } : { stdout: result.stdout, stderr: result.stderr });
        },
        repo, stateDir, platform: seams.platform, sleep: seams.sleep, readProcessTable: readTable, expected: retained.snapshot,
        endProcess: () => Promise.reject(new Error('a process the watch record names still runs')),
        verifyBeforeHookDelete() {
          for (const item of owners) requireBackgroundDelivery(item);
        },
      };
      try {
        if (retained.live && recoveryTargets.some(({ role }) => role === 'watch')) {
          const fresh = readTable();
          if (!fresh.some((row) => roleOf(row) === 'watch') && !watch.readRetainedWatch(stateDir, repo, fresh, seams.platform)) {
            await watch.verifyDisappearedWatch(watchOptions);
            return { lines, unresolved, retain, blocked };
          }
        }
        await watch.clearRetainedWatch(watchOptions);
        lines.push(`sweep watch record of ${repo}: cleared, its forwarding webhook removed`);
      } catch (error) {
        unresolved += 1;
        lines.push(`sweep watch record ${recordPath}: held: ${errorReason(error)}`);
        for (const item of owners) retain.set(item.issue, RECORD_NOT_CLEARED);
      }
    }
  }
  return { lines, unresolved, retain, blocked };
}

// A coordinated clone of the home at `home`: the preflight in the clone, its entry's checks, its inventory with the
// home's job folder for it, its targets in the temporary `folder`, the preflight again in each job worktree and each
// worktree registered in the temporary folder, the latter only while it is the folder read, then its jobs with every git command run in the clone and the preflight again before
// each Git read entering a helper or a place check's worktree. A hold, failed read or throw prints its cause naming the clone and counts the project not swept.
// Only the scoped project sweep, the one given `wake`, binds a clone whose entry records a repositoryId to its Home; the
// unscoped sweep counts such a project not swept, wherever its clone lives, before any read in the clone's job worktrees,
// so only `sweep --project` removes its jobs.
/** @param {SweepWake} [wake] */
async function sweepProject(name, clone, home, seams, tally, folder, outer, wake) {
  const notSwept = (cause) => {
    outer.unknown ??= `project ${name} could not verify its cleanup targets: ${cause}`;
    tally.unswept += 1;
    tally.lines.push(`cleanup sweep: project ${name} at ${clone}: not swept: ${cause}`);
  };
  try {
    const held = preflight(clone, seams);
    if (held) return notSwept(held);
    const { repository, repositoryId } = localHomeProject({ home, name, git: gitReader(seams) });
    if (!wake && repositoryId !== undefined) return notSwept(HOME_SWEEP_ONLY);
    const project = { ...seams, root: clone };
    await repositoryCleanup(project, clone, async (operating, scope) => {
      if (scope && scope.origin !== repository.toLowerCase()) return notSwept('the selected clone origin changed while waiting for its cleanup lock');
      const inventory = readJobInventory(operating, [join(home, 'worktrees', name)]);
      if ('failure' in inventory) return notSwept(inventory.failure);
      if (wake && inventory.main !== operating.root) return notSwept('the enrolled checkout is not its integration root');
      const freshFolder = scope || !folder ? readTemporaryFolder(seams, home, tally) : folder;
      const temporary = readTemporary(freshFolder, repository, inventory, seams.uid);
      for (const path of unique([...[...inventory.worktrees.values()].map((worktree) => worktree.path), ...temporary.identities.keys()])) {
        const where = temporary.identities.has(path) ? 'temporary' : 'job';
        // Known limit: a temporary worktree replaced between this check and its preflight's own git reads is not seen.
        if (where === 'temporary' && identityAt(path) !== temporary.identities.get(path)) return notSwept(`in its temporary worktree ${path}: ${REPLACED}`);
        const worktreeHeld = preflight(path, seams);
        if (worktreeHeld) return notSwept(`in its ${where} worktree ${path}: ${worktreeHeld}`);
      }
      await sweepCards(inventory, operating, tally, temporary, scope, outer, (path) => preflight(path, seams));
      scope?.verifyRoot();
    }, notSwept, wake, repositoryId !== undefined ? { home, repositoryId } : undefined);
  } catch (error) {
    notSwept(errorReason(error));
  }
}

const PREFLIGHT_CONFIG = [['--get', 'core.hooksPath'], ['--get-regexp', '^hook\\.'], ['--get', 'core.fsmonitor']];

// These reads come first so neither startup nor the sweep can activate the project's hooks or file monitor.
// Return the failed check, or null when hook and submodule configuration passes.
export function homeConfigPreflight(readGit, { strict = false } = {}) {
  const failed = (message, read) => strict ? message : `${message}: ${describe(read)}`;
  for (const key of PREFLIGHT_CONFIG) {
    const read = readGit('config', '--show-origin', '-z', ...key);
    if (read.status === 0) return `git config ${key.join(' ')} is set`;
    if (read.status !== 1 || (strict && (read.stdout !== '' || read.stderr !== ''))) {
      return failed(`git config ${key.join(' ')} could not be read`, read);
    }
  }
  for (const [name, allowed] of /** @type {Array<[string, (entry: string) => boolean]>} */ ([['hooks', (entry) => entry.endsWith('.sample')], ['modules', () => false]])) {
    const read = readGit('rev-parse', '--path-format=absolute', '--git-path', name);
    const path = strict ? homeGitPath(read) : read.status === 0 ? completeLine(read.stdout) : null;
    if (!path) return failed(`git rev-parse --git-path ${name} could not be read`, read);
    let entries;
    try {
      entries = readdirSync(path);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
      return `its ${name} folder ${path} could not be read: ${errorReason(error)}`;
    }
    const found = entries.filter((entry) => !allowed(entry)).sort();
    if (found.length) return `its ${name} folder ${path} ${holds(found)}`;
  }
  return null;
}

function preflight(folder, seams) {
  const git = (...args) => seams.run(seams.git.command, ['-C', folder, ...args], { env: seams.git.env });
  const held = homeConfigPreflight(git);
  if (held) return held;
  if (lstatSync(join(folder, '.gitmodules'), { throwIfNoEntry: false })) return 'it has a .gitmodules file';
  const index = git('ls-files', '--stage', '-z');
  if (index.status !== 0) return `git ls-files --stage could not be read: ${describe(index)}`;
  if (index.stdout.split('\0').some((entry) => entry.startsWith('160000 '))) return 'git ls-files --stage lists a submodule';
  return null;
}

// A marker-only outer folder this young may be a Codex start that has not yet registered its worktree.
const SETTLED_MS = 60 * 60 * 1000;

// The Codex outer folders this repository answers for: each direct child of Codex's worktree root that holds the
// marker and none of `records`, the worktrees registered when the sweep began. One holding a checkout whose .git file
// names this repository's common folder is held; one holding only its marker is removed as removeCodexOuterFolder
// checks once it and its marker are unchanged for SETTLED_MS, and held while younger; any other names no repository
// this sweep answers for, or none it can read, and gets no line.
function sweepOuterFolders(records, seams, tally, protection) {
  const setting = codexWorktreeRoot(seams);
  if (!setting) return;
  const unswept = (reason) => {
    tally.left += 1;
    tally.lines.push(`sweep outer folders: held: ${reason}`);
  };
  if (!setting.root) return unswept(`Codex's worktree root setting is unusable: ${setting.unusable}`);
  let names;
  try {
    names = readdirSync(setting.root).sort();
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return;
    return unswept(`${setting.root} could not be read: ${errorReason(error)}`);
  }
  const line = (path, verdict) => {
    tally.outer += 1;
    tally.lines.push(`sweep outer folder ${path}: ${verdict}`);
  };
  const held = (path, reason) => {
    tally.left += 1;
    line(path, `held: ${reason}`);
  };
  const registered = records.map(({ path }) => canonicalPath(path).path ?? path);
  let common;
  let docker;
  for (const name of names) {
    const path = join(setting.root, name);
    let before;
    let entries;
    let marker;
    try {
      before = lstatSync(path);
      if (!before.isDirectory()) continue;
      entries = readdirSync(path);
      if (!entries.includes(CODEX_MARKER)) continue;
      marker = lstatSync(join(path, CODEX_MARKER));
    } catch {
      continue;
    }
    if (registered.some((worktree) => atOrBelow(worktree, path))) continue;
    const checkouts = entries.filter((entry) => entry !== CODEX_MARKER).map((entry) => checkoutCommonDir(join(path, entry))).filter(Boolean);
    if (checkouts.length) {
      common ??= readCommonDir(seams);
      if (common.unreadable) held(path, `this repository's common folder could not be read: ${common.unreadable}`);
      else if (checkouts.includes(common.path)) held(path, 'its worktree is no longer registered');
      continue;
    }
    if (entries.length > 1) continue;
    const proofHold = protection.paths.get(path) ?? protection.unknown;
    if (proofHold) {
      held(path, proofHold);
      continue;
    }
    if (seams.platform === 'win32') {
      held(path, UNSUPPORTED_PLATFORM_REASON);
      continue;
    }
    if (Date.now() - Math.max(before.mtimeMs, marker.mtimeMs) < SETTLED_MS) {
      held(path, 'it holds only its marker and changed within the last hour, as a Codex worktree still starting does');
      continue;
    }
    docker ??= dockerSnapshot(seams);
    const notes = [];
    const report = {
      retained: (_kind, _subject, reason) => held(path, reason),
      removed: () => line(path, 'removed: it held only its marker, unchanged for an hour'),
    };
    removeCodexOuterFolder({ path, forms: [path], before, settledMarker: marker }, { seams, docker, containers: { gone: new Set() }, note: (text) => notes.push(text) }, report);
    tally.lines.push(...notes.map(indent));
  }
}

// The canonical common folder a checkout's .git file names, read without following a link, or null when the folder
// holds no such file or it names no linked worktree.
function checkoutCommonDir(checkout) {
  try {
    const file = join(checkout, '.git');
    if (!lstatSync(file).isFile()) return null;
    const gitdir = /^gitdir: (.+)$/.exec(readFileSync(file, 'utf8').trimEnd())?.[1];
    if (!gitdir) return null;
    const worktree = resolve(checkout, gitdir);
    if (basename(dirname(worktree)) !== 'worktrees') return null;
    const common = dirname(dirname(worktree));
    return canonicalPath(common).path ?? common;
  } catch {
    return null;
  }
}

// This repository's common folder, canonical: { path }, or { unreadable } with why.
function readCommonDir(seams) {
  return commonDirOf(seams.run(seams.git.command, COMMON_DIR, { env: seams.git.env }));
}

const COMMON_DIR = ['rev-parse', '--path-format=absolute', '--git-common-dir'];

// The canonical common folder a `rev-parse` of COMMON_DIR printed: { path }, or { unreadable } with why.
function commonDirOf(read) {
  const path = completeCommand(read) ? completeLine(read.stdout) : null;
  if (!path) return { unreadable: describe(read) };
  const canonical = canonicalPath(path);
  return canonical.path ? { path: canonical.path } : { unreadable: canonical.unresolved };
}

const MERGED_PR_BRANCH = { label: 'merged PR exception', expected: 'the delivered head' };
const INVENTORIED_BRANCH = { label: 'exact branch removal', expected: 'the commit the sweep read' };
const NOTHING_OWN_BRANCH = { ...INVENTORIED_BRANCH, ordinary: true };

function ordinaryBranchOptions(git, job) {
  const main = 'refs/remotes/origin/main';
  const key = `branch.${job}`;
  const configured = git('config', '--null', '--get-all', `${key}.merge`);
  if (configured.status === 1 && configured.stdout === '' && configured.stderr === '') {
    return ['-c', `${key}.remote=.`, '-c', `${key}.merge=${main}`];
  }
  const source = completeCommand(configured) && configured.stdout.endsWith('\0') && configured.stdout.split('\0', 1)[0];
  if (!source) return null;
  // Git uses the first merge value. A command-local remote redirects that source without rewriting configuration.
  const remote = 'closeout-cleanup-upstream';
  const options = ['-c', `${key}.remote=${remote}`, '-c', `remote.${remote}.fetch=${source}:${main}`];
  return observedLine(git(...options, 'rev-parse', '--symbolic-full-name', `${job}@{upstream}`)) === main ? options : null;
}

// Why `branch` is reserved, as Git's `branch -D` refuses it: checked out by a worktree, or named by a rebase or bisect
// in progress in any worktree's administrative folder, a rebase's update-refs list included; else null. The folders
// are those of the repository `git` runs in. A listing or folder that cannot be read reserves it.
function branchReservation(branch, git) {
  const ref = `refs/heads/${branch}`;
  const listing = git('worktree', 'list', '--porcelain', '-z');
  const records = completeCommand(listing) && parseWorktreeList(listing.stdout);
  if (!records || records.some((record) => record.branch === ref)) return 'branch worktree occupancy is not clear';
  const common = commonDirOf(git(...COMMON_DIR));
  if (common.unreadable !== undefined) return `this repository's common folder could not be read: ${common.unreadable}`;
  const linked = join(/** @type {string} */ (common.path), 'worktrees');
  const absent = (error) => /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT';
  let folders;
  try {
    folders = [common.path, ...readdirSync(linked).map((name) => join(linked, name))];
  } catch (error) {
    if (!absent(error)) return `${linked} could not be read: ${errorReason(error)}`;
    folders = [common.path];
  }
  for (const folder of folders) {
    for (const file of ['rebase-merge/head-name', 'rebase-apply/head-name', 'BISECT_START', 'rebase-merge/update-refs']) {
      let text;
      try {
        text = readFileSync(join(folder, file), 'utf8');
      } catch (error) {
        if (absent(error)) continue;
        return `${join(folder, file)} could not be read: ${errorReason(error)}`;
      }
      const named = file.endsWith('update-refs') ? text.split('\n').includes(ref) : [ref, branch].includes(text.trim());
      if (named) return `a rebase or bisect in progress names it in ${folder}`;
    }
  }
  return null;
}

// Only this exact branch tip is disposable; squash ancestry cannot establish head identity. With `compare`, Git's
// compare-and-delete removes the branch only while it still holds `expected`, so a branch that moved before it is kept.
// With `onReserved`, a rebase, bisect or checkout reservation that keeps the branch is passed to it.
function removeExactBranch(job, expected, { label, expected: name, ordinary = false, compare = false, onReserved = /** @type {((reason: string) => void) | undefined} */ (undefined) }, { git, docker }, branchProofHold) {
  const tip = () => observedLine(git('rev-parse', '--verify', `refs/heads/${job}`));
  if (tip() !== expected) return `${label}: branch tip does not match ${name}`;
  const listing = git('worktree', 'list', '--porcelain', '-z');
  const records = completeCommand(listing) && parseWorktreeList(listing.stdout);
  if (!records || records.some(({ branch }) => branch === `refs/heads/${job}`)) return `${label}: branch worktree occupancy is not clear`;
  const unverified = docker?.failure ? `docker failed: ${docker.failure}` : docker?.verify();
  if (unverified) return unverified;
  const options = ordinary ? ordinaryBranchOptions(git, job) : [];
  if (!options) return `${label}: branch upstream could not be verified as fetched main`;
  if (tip() !== expected) return `${label}: branch tip changed before deletion`;
  const branchFailure = branchProofHold();
  if (branchFailure) return branchFailure;
  if (compare) {
    // Known limit: a checkout that starts after this read loses no commit, since the tip is proven landed.
    const reserved = branchReservation(job, git);
    if (reserved) {
      onReserved?.(reserved);
      return `${label}: ${reserved}`;
    }
    // --no-deref deletes the ref itself, never a branch it has turned into a symbolic link to.
    const deletion = git('update-ref', '--no-deref', '-d', `refs/heads/${job}`, expected);
    if (!completeCommand(deletion)) return `${label}: moved before its deletion or could not be deleted: ${describe(deletion)}`;
  } else {
    const deletion = ordinary ? git(...options, 'branch', '-d', '--', job) : git('branch', '-D', '--', job);
    // Ordinary deletion can succeed with a warning when local HEAD trails its selected upstream.
    if (ordinary ? deletion.status !== 0 : !completeCommand(deletion)) return `${label}: exact branch deletion failed`;
  }
  const absent = git('rev-parse', '--verify', '--quiet', `refs/heads/${job}`);
  if (absent.status !== 1 || absent.stdout !== '' || absent.stderr !== '') return `${label}: branch absence could not be verified`;
  return null;
}

function validMergeTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}

// Check mode: reads whether anything uses each path and removes nothing, making no call to the version control tool.
// One line per path, then a summary; exit 4 when any path is in use or could not be checked.
export function checkPaths(paths, seams) {
  const tally = { unused: 0, absent: 0, 'in use': 0, unverifiable: 0 };
  let docker;
  const lines = paths.map((path) => {
    const { verb, reason } = checkPath(path, seams, () => (docker ??= dockerSnapshot(seams)));
    tally[verb] += 1;
    return `${verb} path ${path}${reason ? `: ${reason}` : ''}`;
  });
  lines.push(`closeout-cleanup: ${tally.unused} unused, ${tally.absent} absent, ${tally['in use']} in use, ${tally.unverifiable} unverifiable`);
  return { lines, exitCode: tally['in use'] || tally.unverifiable ? 4 : 0 };
}

// One path's verdict: { verb: 'unused' | 'absent' | 'in use' | 'unverifiable', reason }. Only a completed check
// that found nothing says unused, its reason naming each idle shell passed over; the Docker snapshot is taken only
// when a path gets that far.
function checkPath(path, seams, snapshot) {
  const target = readTarget(path);
  if (target.absent) return { verb: 'absent' };
  if (target.retained) return { verb: 'unverifiable', reason: target.retained };
  if (seams.platform === 'win32') return { verb: 'unverifiable', reason: UNSUPPORTED_PLATFORM_REASON };
  const notes = [];
  const held = useChecks(path, target.forms, false, target.before.isDirectory(), {
    seams, docker: snapshot(), containers: { gone: new Set() }, note: (text) => notes.push(text),
  });
  if (!held) return { verb: 'unused', reason: notes.join(', ') };
  return { verb: held.inUse ? 'in use' : 'unverifiable', reason: held.reason };
}

const completeCommand = (result) => result.status === 0 && result.stderr === '';
const completeLine = (text) => typeof text === 'string' && text.endsWith('\n') && !text.slice(0, -1).includes('\n') ? text.slice(0, -1) : null;

export function homeGitLine(read) {
  if (!completeCommand(read)) return null;
  const line = completeLine(read.stdout)?.replace(/\r$/, '');
  return line && !CONTROL.test(line) ? line : null;
}

export function homeGitPath(read) {
  const path = homeGitLine(read);
  // A single leading separator on Windows names the current drive rather than a fully qualified path.
  return path && isAbsolute(path) && (process.platform !== 'win32' || parse(path).root.length > 1) ? path : null;
}

// A path's canonical form, its longest existing prefix resolved plus the missing suffix: { path }, or { unresolved }
// with the error code when a link, a permission or a malformed path prevents it.
function canonicalPath(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path !== normalize(path)) {
    return { unresolved: 'not a normalized absolute path' };
  }
  const missing = [];
  for (let prefix = path; ; prefix = dirname(prefix)) {
    try {
      return { path: join(realpath(prefix), ...missing) };
    } catch (error) {
      const { code } = /** @type {NodeJS.ErrnoException} */ (error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return { unresolved: errorReason(error) };
      missing.unshift(basename(prefix));
    }
  }
}

const CODEX_MARKER = '.codex-worktree-name';
const holds = (entries) => `holds ${JSON.stringify(entries[0])}${entries.length > 1 ? ` and ${entries.length - 1} more` : ''}`;

const CODEX_ROOT_KEY = 'git-worktree-root';
// Rust's str::trim, which Codex applies to the root: Unicode White_Space at either end, so U+0085 goes and U+FEFF stays.
const RUST_TRIM = /^\p{White_Space}+|\p{White_Space}+$/gu;

// The vendored TOML parser: { parse }, or { unavailable } with why it could not be loaded.
function loadTomlParser(path) {
  try {
    return { parse: createRequire(import.meta.url)(path).parse };
  } catch (error) {
    return { unavailable: errorReason(error) };
  }
}

// Codex's worktree root setting in its user settings file: {} when nothing is at the path or the file names no root
// or a blank one, { root } with the trimmed value, or { unusable } with why the file or its value cannot be used.
function codexRootSetting(file, parserPath) {
  let stat;
  try {
    stat = statSync(file);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' && !lstatSync(file, { throwIfNoEntry: false })) return {};
    return { unusable: `config.toml could not be read: ${errorReason(error)}` };
  }
  if (!stat.isFile()) return { unusable: 'config.toml is not a regular file' };
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    return { unusable: `config.toml could not be read: ${errorReason(error)}` };
  }
  const parser = loadTomlParser(parserPath);
  if (parser.unavailable) return { unusable: `the TOML parser could not be loaded: ${parser.unavailable}` };
  let config;
  try {
    config = parser.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { unusable: 'config.toml is not valid TOML' };
  }
  if (!Object.hasOwn(config, 'desktop')) return {};
  // A TOML table parses to an object with no prototype; an array, a date or any other value does not.
  if (Object.getPrototypeOf(config.desktop) !== null) return { unusable: 'desktop is not a table' };
  if (!Object.hasOwn(config.desktop, CODEX_ROOT_KEY)) return {};
  const value = config.desktop[CODEX_ROOT_KEY];
  if (typeof value !== 'string') return { unusable: 'its value is not a string' };
  const root = value.replace(RUST_TRIM, '');
  if (root === '') return {};
  if (!isCleanAbsolute(root)) return { unusable: 'its value is not a normalized absolute path' };
  return { root };
}

// Codex's worktree root for the session, read from its user settings file alone, never its other configuration
// layers: the [desktop] root of $CODEX_HOME/config.toml, else $CODEX_HOME/worktrees, with ~/.codex for an empty
// CODEX_HOME. { root } canonical; { unusable } with why the setting names no root, a CODEX_HOME (or the home folder
// standing in for an empty one) that is not a normalized absolute path included; null only when the default root
// cannot be resolved, which no resolved worktree can sit inside.
/** @returns {{ root?: string, unusable?: string } | null} */
function codexWorktreeRoot({ codexHome, home, tomlParserPath }) {
  const source = codexHome === '' ? home : codexHome;
  if (!isCleanAbsolute(source)) {
    return { unusable: `${codexHome === '' ? 'the home folder' : 'CODEX_HOME'} is not a normalized absolute path` };
  }
  const base = codexHome === '' ? join(source, '.codex') : source;
  const setting = codexRootSetting(join(base, 'config.toml'), tomlParserPath);
  if (setting.unusable) return setting;
  if (setting.root) {
    const resolved = canonicalPath(setting.root);
    return resolved.path ? { root: resolved.path } : { unusable: `its value could not be resolved: ${resolved.unresolved}` };
  }
  const root = canonicalPath(join(base, 'worktrees')).path;
  return root ? { root } : null;
}

// The job worktree's parent when it sits directly inside Codex's worktree root, read before the worktree is removed
// so its removal can tell the same folder from a replacement: { path, forms, before } or { path, forms, unreadable },
// with `unusable` when the settings of Codex name no usable root, which makes every parent a candidate so that a marked
// one is retained; null for any other parent.
function codexOuterFolder(worktree, seams) {
  const path = dirname(worktree.canonical);
  const { root, unusable } = codexWorktreeRoot(seams) ?? {};
  if (!unusable && (!root || dirname(path) !== root)) return null;
  const forms = unique([dirname(worktree.path), path]);
  try {
    return { path, forms, before: lstatSync(path), unusable };
  } catch (error) {
    return { path, forms, unreadable: errorReason(error), unusable };
  }
}

// What the outer folder holds, read without following a link: { marker } with the marker's lstat when it holds only
// Codex's empty marker, { unmarked: true } when the marker is missing, or { reason } to retain it.
function outerContents(path) {
  let entries;
  let marker;
  try {
    entries = readdirSync(path);
    if (!entries.includes(CODEX_MARKER)) return { unmarked: true };
    marker = lstatSync(join(path, CODEX_MARKER));
  } catch (error) {
    return { reason: `could not be read: ${errorReason(error)}` };
  }
  const others = entries.filter((entry) => entry !== CODEX_MARKER).sort();
  if (others.length) return { reason: holds(others) };
  if (!marker.isFile() || marker.size !== 0) return { reason: `its ${CODEX_MARKER} is not an empty file` };
  return { marker };
}

// Removes the Codex folder around a removed worktree when it holds only Codex's empty marker, nothing uses it, the
// Docker proof still holds, every stopped container the checks passed over is still stopped and, read again after the
// checks, it is the folder read before the removal and still holds only the same empty marker: the marker, then the
// folder, never recursively. An orphan folder and its marker must also match the observations that passed the age
// check to leave a newly started job alone. An unmarked folder is left silently unless it lost that marker. A marked
// folder is retained while the root setting of Codex is unusable.
/**
 * @param {{ path: string, forms: string[], before?: import('node:fs').Stats, settledMarker?: import('node:fs').Stats, unreadable?: string, unusable?: string }} folder
 */
function removeCodexOuterFolder({ path, forms, before, settledMarker, unreadable, unusable }, context, report) {
  const retain = (reason) => report.retained('outer folder', path, reason);
  if (unreadable) return retain(`could not be read: ${unreadable}`);
  const first = outerContents(path);
  if (first.unmarked) return settledMarker ? retain('its settled marker changed during the checks') : undefined;
  if (unusable) return retain(`Codex's worktree root setting is unusable: ${unusable}`);
  if (first.reason) return retain(first.reason);
  /** @type {Map<string, string>} */
  const stopped = new Map();
  const held = useChecks(path, forms, false, true, context, stopped)?.reason ?? context.docker.verify();
  if (held) return retain(held);
  const running = stoppedRetention(stopped, context.docker);
  if (running) return retain(running);
  let after;
  try {
    after = lstatSync(path);
  } catch (error) {
    return retain(`could not be read again: ${errorReason(error)}`);
  }
  if (!sameEntry(before, after) || (settledMarker && before?.mtimeMs !== after.mtimeMs)) {
    return retain('it changed during the checks');
  }
  const last = outerContents(path);
  if (!last.marker || !sameEntry(first.marker, last.marker)) return retain(last.reason ?? 'it changed during the checks');
  if (settledMarker && (!sameEntry(settledMarker, last.marker) || settledMarker.mtimeMs !== last.marker.mtimeMs)) {
    return retain('its settled marker changed during the checks');
  }
  try {
    unlinkSync(join(path, CODEX_MARKER));
  } catch (error) {
    return retain(`removal failed: ${errorReason(error)}`);
  }
  try {
    rmdirSync(path);
  } catch (error) {
    // Restored so the next sweep still finds a folder holding only its marker.
    const failed = `removal failed: ${errorReason(error)}`;
    try {
      writeFileSync(join(path, CODEX_MARKER), '', { flag: 'wx' });
    } catch (restore) {
      return retain(`${failed}; its ${CODEX_MARKER} could not be restored: ${errorReason(restore)}`);
    }
    return retain(`${failed}; its ${CODEX_MARKER} was restored`);
  }
  report.removed('outer folder', path);
}

const canonicalSources = (docker, record) => docker.sources(record).map((source) =>
  'hostPath' in source ? canonicalPath(source.hostPath) : source);

// A container whose process may still reach a parent folder of the target: every record not read as stopped.
const holdsFromAbove = (record, sources, forms) => containerLiveness(record) !== 'stopped' &&
  relates(sources.map(({ path }) => path).filter(Boolean), forms, ['above']);

const unreadableState = (short) => `container ${short} has a state that could not be read`;
const unresolvedSource = (short, { unresolved }) => `container ${short} has a bind source that could not be resolved: ${unresolved}`;

// Stops and removes each container bound at or below the worktree, except a live one that is also bound above it,
// which is left running for containerRetention to hold; an unresolved source, which stops the container from being
// touched at all, a failed removal or, on Docker Desktop, a mount field naming the worktree where no source lies at or
// below it retains the worktree. "No such container" naming the container's own ID means it is already gone. Returns
// { gone, clean, unresolved }: the IDs no longer present, whether every container was settled with no such retention,
// and the first unresolved source's reason, undefined when none.
function removeWorktreeContainers(docker, worktree, report, retainWorktree) {
  const gone = new Set();
  let clean = true;
  let unresolvedReason;
  const retainUnverified = (short) => {
    const unverified = docker.verify();
    if (!unverified) return false;
    clean = false;
    report.retained('container', short, unverified);
    retainWorktree(unverified);
    return true;
  };
  for (const record of docker.records) {
    const unverified = docker.verify();
    if (unverified) {
      clean = false;
      retainWorktree(unverified);
      report.line(`unverifiable remaining container relationships: ${unverified}`);
      break;
    }
    const short = record.Id.slice(0, 12);
    const sources = canonicalSources(docker, record);
    const unresolved = sources.find(({ unresolved }) => unresolved);
    if (unresolved) {
      clean = false;
      report.retained('container', short, `a bind source could not be resolved: ${unresolved.unresolved}`);
      const reason = unresolvedSource(short, unresolved);
      unresolvedReason ??= reason;
      retainWorktree(reason);
      continue;
    }
    const boundBelow = sources.some(({ path }) => path && atOrBelow(path, worktree.canonical));
    if (!boundBelow || holdsFromAbove(record, sources, [worktree.canonical])) {
      if (!boundBelow && docker.readsBindNames && containerLiveness(record) !== 'stopped' && recordNames(
        [record.Mounts, record.HostConfig?.Binds, record.HostConfig?.Mounts, docker.volumeDevices(record)],
        [worktree.path, worktree.canonical],
      )) {
        const reason = `container ${short} names it in a mount field no host path matched`;
        clean = false;
        report.retained('container', short, reason);
        retainWorktree(reason);
      }
      continue;
    }
    const steps = record.State?.Running === true ? ['stop', 'rm'] : ['rm'];
    for (const step of steps) {
      if (retainUnverified(short)) break;
      const result = docker.containerStep(step, record.Id);
      if (result.outcome === 'done') {
        if (step === 'rm') {
          gone.add(record.Id);
          report.removed('container', short);
        }
        continue;
      }
      if (result.outcome === 'vanished') {
        gone.add(record.Id);
        report.absent('container', short);
      } else {
        clean = false;
        report.retained('container', short, `docker ${step} failed: ${result.description}`);
        retainWorktree(`container ${short} could not be removed`);
      }
      break;
    }
  }
  return { gone, clean, unresolved: unresolvedReason };
}

// The entries of `git status --porcelain -z`, each { code, path }, a rename's or copy's source dropped; null when
// any entry is unreadable.
export function parseStatusEntries(stdout) {
  const fields = stdout.split('\0');
  if (fields.pop() !== '') return null;
  const entries = [];
  for (let index = 0; index < fields.length; index += 1) {
    const entry = /^([ MTADRCU?!]{2}) (.+)$/s.exec(fields[index]);
    if (!entry) return null;
    const [, code, path] = entry;
    if (/[RC]/.test(code) && !fields[(index += 1)]) return null;
    entries.push({ code, path });
  }
  return entries;
}

// A standalone ignored link, or { retained } on an unsafe observation. A null reason leaves an ordinary entry
// held by the existing status diagnostic.
function readIgnoredLink(relative, worktree, records) {
  const path = join(worktree.path, relative);
  const target = readTarget(path);
  const retained = (reason) => ({ retained: `ignored entry ${relative}: ${reason}` });
  if (target.absent) return retained('could not be read: ENOENT');
  if (target.retained) return retained(target.retained);
  if (!target.before.isSymbolicLink()) return { retained: null };
  if (target.canonical !== join(worktree.canonical, relative)) return retained('has a symbolic-link parent');
  try {
    const linkText = readlinkSync(path);
    const destination = resolve(dirname(path), linkText);
    const resolved = realpath(path);
    if (relates([destination, resolved], [worktree.path, worktree.canonical], ['equal', 'below'])) {
      return retained('points inside its worktree');
    }
    for (const { path: other } of records.slice(1).filter(({ path }) => path !== worktree.path)) {
      let canonical;
      try {
        canonical = realpath(other);
      } catch (error) {
        return retained(`could not resolve another linked worktree ${other}: ${errorReason(error)}`);
      }
      if (relates([destination, resolved], [other, canonical], ['equal', 'below'])) {
        return retained(`points into another linked worktree ${other}`);
      }
    }
    return { before: target.before, linkText, target: resolved };
  } catch (error) {
    return retained(`could not resolve its target: ${errorReason(error)}`);
  }
}

// Removal deletes ignored entries, and an ordinary removal edits hidden by index flags too, without refusing, so verify
// both. In `forced` mode, a merged job's on Linux, the job's own files keep nothing; in ordinary mode untracked entries,
// tracked changes and index flags hold it, and ignored entries hold it only off Linux, where no mount table is read.
// An unsafe ignored link, an ignored independent checkout, or a mount at or below the worktree holds it; a registered
// worktree holds a removal of ignored entries too. Forced removal still refuses a locked worktree. `head` is the HEAD the sweep
// read; the worktree must still be at it just before the removal. `stopped` holds the stopped containers the in-use
// check passed over, each read again just before the removal. `contents`, a temporary worktree's, is its final check,
// the last before the removal command: the reason to retain it, or null. `preflight`, a Home sweep helper's, is the
// first check, before any Git read enters the worktree.
function removeWorktree({ git, worktree, records, seams, docker }, retainWorktree, verify, { forced, head, contents, preflight = /** @type {(() => string | null) | undefined} */ (undefined) }, stopped) {
  const refused = preflight?.();
  if (refused) return retainWorktree(`its preflight: ${refused}`);
  const status = git('-C', worktree.path, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching');
  if (status.status !== 0) return retainWorktree(`git status failed: ${describe(status)}`);
  const entries = parseStatusEntries(status.stdout);
  if (!entries) return retainWorktree('git status printed an unreadable entry');
  const links = [];
  const held = [];
  let ignored = false;
  for (const { code, path } of entries) {
    if (code === '!!' && !path.endsWith('/') && isCleanRelative(path)) {
      const link = readIgnoredLink(path, worktree, records);
      if (link.retained) return retainWorktree(link.retained);
      if (link.before) {
        links.push({ relative: path, ...link });
        continue;
      }
    }
    if (forced) continue;
    if (code === '!!' && seams.platform === 'linux') {
      ignored = true;
      continue;
    }
    held.push(`"${code} ${path}"`);
  }
  if (held.length) {
    const more = held.length > 5 ? ` and ${held.length - 5} more` : '';
    return retainWorktree(`git status lists ${held.slice(0, 5).join(', ')}${more}`);
  }
  if (!forced) {
    const index = git('-C', worktree.path, 'ls-files', '-v', '-z');
    if (index.status !== 0) return retainWorktree(`could not read git index flags: ${describe(index)}`);
    if (index.stderr !== '' || index.stdout !== '' && (!index.stdout.endsWith('\0') ||
      !index.stdout.slice(0, -1).split('\0').every((record) => record.startsWith('H ') && record.length > 2))) {
      return retainWorktree('git index flags are hidden or unreadable; inspect git ls-files -v, resolve index flags and review local changes before retrying');
    }
  }
  const unverified = verify();
  if (unverified) return retainWorktree(unverified);
  for (const link of links) {
    const after = readIgnoredLink(link.relative, worktree, records);
    if (after.retained) return retainWorktree(after.retained);
    if (!after.before || after.before.dev !== link.before.dev || after.before.ino !== link.before.ino ||
      after.linkText !== link.linkText || after.target !== link.target) {
      return retainWorktree(`ignored link ${link.relative}: changed during the checks`);
    }
  }
  if (forced || ignored) {
    for (const { path } of records.filter((other) => other.path !== worktree.path)) {
      const resolved = pathForms(path);
      if (resolved.unresolved) return retainWorktree(`could not be compared with the registered worktree ${path}: ${resolved.unresolved}`);
      if (relates(resolved.forms, [worktree.path, worktree.canonical], ['equal', 'below'])) {
        return retainWorktree(`holds the registered worktree ${path}`);
      }
    }
  }
  if (observedLine(git('-C', worktree.path, 'rev-parse', 'HEAD')) !== head) {
    return retainWorktree(`its HEAD ${CHANGED}`);
  }
  const running = stoppedRetention(stopped, docker);
  if (running) return retainWorktree(running);
  const unsafe = contents ? contents() : worktreeContents(worktree, seams, ignored);
  if (unsafe) return retainWorktree(unsafe);
  // A single --force removes untracked and modified files but never a locked worktree.
  const removal = git('worktree', 'remove', ...(forced ? ['--force'] : []), worktree.path);
  if (removal.status !== 0) return retainWorktree(describe(removal));
  const listing = git('worktree', 'list', '--porcelain', '-z');
  const remaining = listing.status === 0 ? parseWorktreeList(listing.stdout) : null;
  if (!remaining) return retainWorktree(`could not confirm its removal: ${listing.status === 0 ? 'an unreadable record' : describe(listing)}`);
  if (remaining.some(({ path }) => path === worktree.path)) return retainWorktree('git still registers it after its removal');
  return undefined;
}

// Any removal can delete what a mount exposes, even when Git reports a clean worktree.
function worktreeContents(worktree, seams, ignored) {
  const mounts = readMountPoints(seams.run, seams.platform);
  if (!mounts) return UNREADABLE_MOUNT_TABLE;
  const mount = findMountAtOrBelow(mounts, [worktree.path, worktree.canonical]);
  if (mount) return `mount ${mount} is at or below it`;
  return ignored ? checkoutWithin(worktree.path, true) : null;
}

function runFolderPaths(canonicalRoot, seams) {
  const folder = seams.tmpdir ?? tmpdir();
  const prefix = runFolderPrefix(canonicalRoot);
  return readdirSync(folder).filter((entry) => entry.startsWith(prefix)).sort().map((entry) => join(folder, entry));
}

// Stop carriers before the scratch checks. A surviving carrier retains the run folder and its worktree.
/** @param {string[]} [verifiedPaths] */
function removeRunFolders(canonicalRoot, context, report, verifiedPaths) {
  const { tmpdir: folder = tmpdir(), procRoot, platform, kill, sleep } = context.seams;
  let entries;
  try {
    entries = verifiedPaths ?? runFolderPaths(canonicalRoot, context.seams);
  } catch (error) {
    report.retained('run folders', folder, `could not be read: ${errorReason(error)}`);
    return `its run folders in ${folder} could not be read`;
  }
  /** @type {string | null} */
  let worktreeRetained = null;
  for (const path of entries) {
    const scan = () => processesUsing(path, { platform, procRoot });
    const carriers = scan();
    /** @type {string | null} */
    let retained = null;
    if (carriers !== 'unchecked' && carriers.length) {
      const { stopped, survivors } = stopProcesses(carriers, { kill, processesUsing: scan, sleep });
      for (const pid of stopped) report.line(`stopped pid ${pid}`);
      if (survivors.length) retained = `still carried after SIGKILL by pid ${survivors.join(', pid ')}`;
    }
    if (!retained) {
      const scratch = removeScratch(path, context);
      if (scratch.absent) report.absent('run folder', path);
      else if (!scratch.retained) report.removed('run folder', path);
      retained = scratch.retained ?? null;
    }
    if (retained) {
      report.retained('run folder', path, retained);
      worktreeRetained ??= `its run folder ${path} is retained`;
    }
  }
  return worktreeRetained;
}

// One named scratch target, stopping at the first check that fails: { absent: true }, or { retained, forms } where
// retained is the reason it was kept or null once it is removed, and forms are the target as given and canonical.
// `expected`, when given, is the device:inode the sweep read. Every stopped container the checks passed
// over only because it was stopped has its state read again just before the removal. `contents` is the final proof
// check for a temporary or Herdr target: the reason to retain it, or null.
function removeScratch(path, context, expected, contents = /** @type {() => string | null} */ (() => null)) {
  const target = readTarget(path);
  if (target.absent || target.retained) return target;
  const { before, canonical, forms } = target;
  if (expected !== undefined && identityOf(before) !== expected) return { retained: REPLACED, forms };
  const inside = Boolean(context.worktree?.canonical) && atOrBelow(canonical, context.worktree.canonical);
  /** @type {Map<string, string>} */
  const stopped = new Map();
  const retained = placeRetention(forms, context) ??
    useChecks(path, forms, inside, before.isDirectory(), context, stopped)?.reason ??
    stoppedRetention(stopped, context.docker) ?? context.docker.verify() ?? contents() ?? removal(path, before);
  return { retained, forms };
}

const REPLACED = 'it was replaced since it was recorded';
const identityOf = ({ dev, ino }) => `${dev}:${ino}`;
const identityAt = (path) => {
  try {
    return identityOf(lstatSync(path));
  } catch {
    return null;
  }
};

// REPLACED when a temporary worktree's entry or its own folder is no longer the one the sweep read, else null.
/** @param {TemporaryTarget | undefined} target */
const replacedSince = (target) => ([target?.entry, target].some((pin) => pin && identityAt(pin.path) !== pin.identity) ? REPLACED : null);

// The system temporary folder, the one the run folders are read in, as given and canonical.
function temporaryRoot(seams) {
  const root = seams.tmpdir ?? tmpdir();
  const given = resolve(root);
  return { root, canonical: canonicalPath(given).path ?? given };
}

// runFolderPrefix's form: such a folder is removeRunFolders' to judge.
const RUN_FOLDER = /^fabraik-run-[0-9a-f]{12}-/;

// A temporary item held unattributed, its line printed once however many repositories read it.
function holdTemporary(tally, line) {
  if (!tally.held.has(line)) tally.lines.push(line);
  tally.held.add(line);
}

// The temporary folder as the sweep reads it, once: each direct child that is a directory or a regular file, not a run
// folder, and owned by `seams.uid` where that is known, with `origin` the repository the checkout at `main` names and
// `known` the repositories its home lists, both read only when there is such a child. A listing, origin or home list
// that cannot be read prints the folder's held line and leaves no child to attribute.
// Known limit: a session whose TMPDIR differs from the sweeping session's is not read.
/** @param {SweepTally} tally */
function readTemporaryFolder(seams, main, tally) {
  const { root, canonical } = temporaryRoot(seams);
  /** @type {{ root: string, canonical: string, entries: { name: string, path: string, stat: import('node:fs').Stats }[], known: string[] | null, origin: string | null }} */
  const folder = { root, canonical, entries: [], known: null, origin: null };
  const held = (cause) => {
    folder.entries = [];
    holdTemporary(tally, `sweep temporary folder ${root}: held: ${cause}`);
    return folder;
  };
  let names;
  try {
    names = readdirSync(root).sort();
  } catch (error) {
    return held(`could not be read: ${errorReason(error)}`);
  }
  for (const name of names.filter((entry) => !RUN_FOLDER.test(entry))) {
    const path = join(root, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (stat.isDirectory() || stat.isFile()) && (seams.uid === undefined || stat.uid === seams.uid)) folder.entries.push({ name, path, stat });
  }
  if (!folder.entries.length) return folder;
  try {
    folder.origin = githubRepositoryOf(gitReader(seams)(['remote', 'get-url', 'origin']).trim());
    folder.known = knownRepositories(main, folder.origin);
  } catch (error) {
    return held(errorReason(error));
  }
  return folder;
}

// The repositories whose names can meet in the temporary folder, as the home at `main` knows them: `origin` and every
// project its list names; null where `main` keeps no list, so no name there can be told from another repository's.
function knownRepositories(main, origin) {
  const listed = homeRepositories(main);
  return listed && unique([...(origin ? [origin] : []), ...listed]);
}

const AMBIGUOUS = 'its name could name more than one job';
const NO_TEMPORARY_HOME = 'no home lists the repositories that could share its name';

// The card a temporary entry's name gives it in `repository`, `<name>-<card>` then its end or a separator, for the
// repository's name in any letter case: { card }, or { held } with the reason the name cannot be tied to one job, or
// null when it names no job of `repository`. The number must not be the user id, and among `known` no other repository
// may share the name or match the entry.
function temporaryCard(name, repository, known, uid) {
  const nameOf = (identity) => identity.slice(identity.indexOf('/') + 1).toLowerCase();
  const pattern = (identity) => new RegExp(`^${nameOf(identity).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')}-([1-9]\\d*)(?:[-._].*)?$`, 'i');
  const match = pattern(repository).exec(name);
  if (!match) return null;
  if (uid === undefined) return { held: 'its owner could not be read' };
  if (known === null) return { held: NO_TEMPORARY_HOME };
  const card = Number(match[1]);
  const others = known.filter((identity) => identity.toLowerCase() !== repository.toLowerCase());
  if (card === uid || others.some((identity) => nameOf(identity) === nameOf(repository) || pattern(identity).test(name))) return { held: AMBIGUOUS };
  return { card };
}

// The targets in the temporary folder of the repository `repository`, whose inventory holds `records` and its job
// `worktrees`: `byCard` the entries named for each card; `worktrees` each card's worktrees registered there, in an entry
// named for it or, in none, on its job branch; `conflicts` each card's worktrees held because they have no home list
// or their entry and branch name different cards; `held` the lines of entries whose name cannot name one
// job and of worktrees no card claims; `identities` every worktree registered there, pinned to its device:inode, null
// when it cannot be read.
/** @returns {{ root: string, byCard: Map<number, TemporaryTarget[]>, worktrees: Map<number, TemporaryTarget[]>, conflicts: Map<number, TemporaryTarget[]>, held: string[], identities: Map<string, string | null> }} */
function readTemporary(folder, repository, { records, worktrees: jobWorktrees }, uid) {
  const result = { root: folder.canonical, byCard: new Map(), worktrees: new Map(), conflicts: new Map(), held: /** @type {string[]} */ ([]), identities: new Map() };
  const add = (/** @type {Map<number, TemporaryTarget[]>} */ map, /** @type {number} */ card, /** @type {TemporaryTarget} */ target) => map.set(card, [...(map.get(card) ?? []), target]);
  /** @type {Map<string, { card: number, target: TemporaryTarget }>} */
  const named = new Map();
  for (const { name, path, stat } of folder.entries) {
    const attributed = repository ? temporaryCard(name, repository, folder.known, uid) : null;
    if (!attributed) continue;
    if ('held' in attributed) {
      result.held.push(`sweep temporary ${path}: held: ${attributed.held}`);
      continue;
    }
    const target = { path, identity: identityOf(stat) };
    named.set(name, { card: attributed.card, target });
    add(result.byCard, attributed.card, target);
  }
  for (const record of records.slice(1)) {
    const canonical = canonicalPath(record.path).path ?? record.path;
    if (!atOrBelow(canonical, folder.canonical)) continue;
    const identity = identityAt(record.path);
    result.identities.set(record.path, identity);
    const own = Number(JOB_BRANCH_REF.exec(record.branch ?? '')?.[1]) || [...jobWorktrees].find(([, worktree]) => worktree.path === record.path)?.[0];
    const entry = named.get(relative(folder.canonical, canonical).split(sep)[0]);
    const target = { path: record.path, identity, head: record.HEAD, ...(entry ? { entry: entry.target } : {}) };
    if (own && folder.known === null) {
      add(result.conflicts, own, { ...target, reason: NO_TEMPORARY_HOME });
    } else if (entry && own && own !== entry.card) {
      add(result.conflicts, entry.card, { ...target, reason: `its branch job/${own} names another card` });
      add(result.conflicts, own, { ...target, reason: `its folder in the temporary folder is named for #${entry.card}` });
    } else if (entry || own) {
      add(result.worktrees, entry?.card ?? /** @type {number} */ (own), target);
    } else {
      result.held.push(`sweep temporary worktree ${record.path}: held: no job's card names its folder in the temporary folder`);
    }
  }
  return result;
}

const CHECKOUT_INSIDE = 'it holds a git repository or checkout';

// The final check of a temporary entry or worktree, the last before its removal: the reason to retain it, or null. It
// must still be the entry `identity` names; off Linux a folder is held, since no mount table is read there; a mount at
// or below it holds it; then a walk of everything below it, never following a link, holds it on a `.git` at any depth,
// with `allowGit` a worktree's own top-level `.git` file aside, or on an entry it cannot read.
// Known limit: a change made between this check and the removal is not seen, as with removal's own recheck.
function temporaryContents(path, identity, seams, { allowGit }) {
  if (identityAt(path) !== identity) return REPLACED;
  const top = lstatSync(path);
  if (top.isDirectory() && seams.platform !== 'linux') return 'a mount inside it cannot be ruled out off Linux';
  const mounts = readMountPoints(seams.run, seams.platform);
  if (!mounts) return UNREADABLE_MOUNT_TABLE;
  const resolved = pathForms(path);
  if (resolved.unresolved) return `could not be resolved: ${resolved.unresolved}`;
  if (findMountAtOrBelow(mounts, resolved.forms)) return 'a filesystem is mounted inside it';
  return top.isDirectory() ? checkoutWithin(path, allowGit) : null;
}

// A nested Git checkout may hold local commits even if Git ignores the entire folder. Never follow links.
function checkoutWithin(path, allowGit) {
  for (const folders = [path]; folders.length;) {
    const folder = /** @type {string} */ (folders.pop());
    try {
      for (const name of readdirSync(folder)) {
        const stat = lstatSync(join(folder, name));
        if (name === '.git' && !(allowGit && folder === path && stat.isFile())) return CHECKOUT_INSIDE;
        if (stat.isDirectory()) folders.push(join(folder, name));
      }
    } catch (error) {
      return `its contents could not be read: ${errorReason(error)}`;
    }
  }
  return null;
}

// A finished job's targets in the temporary folder, after its worktree: each worktree another card claims retained with
// its reason; with no receipts in the published record every other target retained; else each temporary worktree as
// removeTemporaryWorktree says, then, against the worktree list read again, each entry as named scratch is, with
// temporaryContents its final check. An entry that is one of the job's worktrees, `own`, has its line already.
function removeTemporary({ entries, worktrees, conflicts }, { unrecorded, reach, delivered, own }, context, report) {
  for (const { path, reason } of conflicts) report.retained('temporary worktree', path, reason);
  if (unrecorded) {
    for (const { path } of entries) report.retained('temporary', path, NO_RECEIPTS);
    for (const { path } of worktrees) report.retained('temporary worktree', path, NO_RECEIPTS);
    return;
  }
  for (const target of worktrees) {
    const retained = removeTemporaryWorktree(target, reach, delivered, context, report);
    if (retained) report.retained('temporary worktree', target.path, retained);
    else report.removed('temporary worktree', target.path);
  }
  const listing = context.git('worktree', 'list', '--porcelain', '-z');
  const records = listing.status === 0 ? parseWorktreeList(listing.stdout) : null;
  for (const { path, identity } of entries.filter((entry) => !own.includes(entry.path))) {
    if (!records) {
      report.retained('temporary', path, 'could not read the worktree list');
      continue;
    }
    const { absent, retained } = removeScratch(path, { ...context, records }, identity,
      () => temporaryContents(path, identity, context.seams, { allowGit: false }));
    if (absent) report.absent('temporary', path);
    else if (retained) report.retained('temporary', path, retained);
    else report.removed('temporary', path);
  }
}

// One temporary worktree of a finished job: the reason it is retained, or null once git has removed it. Before any
// command there it must still be the folder, in the entry, the sweep read, and its HEAD in fetched main or the verified
// merged head `delivered`; then it passes the job worktree's checks and is removed in ordinary mode, temporaryContents
// its final check.
/** @param {TemporaryTarget} target @param {Record<string, string | null>} reach @param {string | undefined} delivered */
function removeTemporaryWorktree(target, reach, delivered, context, report) {
  const replaced = replacedSince(target);
  if (replaced) return replaced;
  const inMain = target.head === undefined ? null : reach[target.head];
  if (inMain !== 'yes' && target.head !== delivered) {
    return inMain === 'no' ? 'it has commits outside fetched main' : 'its ancestry in fetched main could not be read';
  }
  const canonical = canonicalPath(target.path);
  if (canonical.unresolved) return `could not be resolved: ${canonical.unresolved}`;
  /** @type {JobWorktree & { canonical: string }} */
  const worktree = { path: target.path, retained: null, canonical: /** @type {string} */ (canonical.path) };
  const retain = (/** @type {string} */ reason) => {
    worktree.retained ??= reason;
  };
  const record = context.records.find(({ path }) => path === target.path);
  const own = { ...context, worktree, containers: worktreeChecks(worktree, record, context.docker, context.seams, report, retain) };
  const runFolderRetained = removeRunFolders(worktree.canonical, own, report);
  if (runFolderRetained) retain(runFolderRetained);
  /** @type {Map<string, string>} */
  const stopped = new Map();
  if (!worktree.retained) {
    const inUse = useChecks(target.path, [target.path, worktree.canonical], true, true, own, stopped);
    if (inUse) retain(inUse.reason);
  }
  if (!worktree.retained) {
    const contents = () => temporaryContents(target.path, target.identity, context.seams, { allowGit: true });
    removeWorktree(own, retain, context.docker.verify, { forced: false, head: target.head, contents }, stopped);
  }
  return worktree.retained;
}

// Claude Code's helper branches, each holding one isolated helper's work on its own worktree under the main checkout.
const HELPER_PREFIX = 'refs/heads/worktree-agent-';
const HELPER_REFS = `${HELPER_PREFIX}*`;
const HELPER_REF = /^refs\/heads\/worktree-agent-([A-Za-z0-9][A-Za-z0-9_-]*)$/;
const HELPER_FOLDER = /^agent-[A-Za-z0-9][A-Za-z0-9_-]*$/;
// The subject of the commit a builder hands its helper's work over with, which names the card.
const TRANSPORT_SUBJECT = /^transport: job\/([1-9]\d*) \S/;
const TREE_FORMAT = '%(objectmode) %(objecttype) %(objectname)%x09%(path)';
// Derived from the sources it fingerprints, so a helper's copy is landed wherever its sources are.
const DERIVED_MANIFEST = '.agents/factory-manifest.json';
const HELPER_BRANCH = { label: 'helper branch', expected: 'the commit proven landed', compare: true };
const ENROLLED_HELPERS = "an enrolled project's helpers are left to its Home";

/** @typedef {{ id: string, branch: string, ref: string, tip: string }} Helper */

// The helper branches in one read: { byCard, unattributed }, the helpers a transport commit at the tip ties to each
// card and those it ties to none, or { unreadable } with why the listing could not be read. A symbolic ref is no helper.
/** @returns {{ byCard: Map<number, Helper[]>, unattributed: Helper[] } | { unreadable: string }} */
function readHelpers(git) {
  const read = git('for-each-ref', '--format=%(refname)%00%(symref)%00%(objectname)%00%(contents:subject)', HELPER_REFS);
  if (!completeCommand(read)) return { unreadable: describe(read) };
  const unreadable = { unreadable: 'git for-each-ref printed an unreadable record' };
  if (read.stdout !== '' && !read.stdout.endsWith('\n')) return unreadable;
  /** @type {Map<number, Helper[]>} */
  const byCard = new Map();
  const unattributed = [];
  for (const line of read.stdout.split('\n').slice(0, -1)) {
    const fields = line.split('\0');
    if (fields.length !== 4) return unreadable;
    const [ref, symref, tip, subject] = fields;
    // The glob lists only refs under its prefix, so a record outside it is unreadable.
    if (!FULL_COMMIT.test(tip) || !ref.startsWith(HELPER_PREFIX)) return unreadable;
    // A symbolic ref, whose deletion would follow it, or a branch the glob lists outside the helper pattern, such as
    // worktree-agent-recovery.v2, is no helper: left untouched.
    const id = HELPER_REF.exec(ref)?.[1];
    if (symref !== '' || !id) continue;
    const helper = { id, branch: `worktree-agent-${id}`, ref, tip };
    const card = Number(TRANSPORT_SUBJECT.exec(subject)?.[1]);
    if (card) byCard.set(card, [...(byCard.get(card) ?? []), helper]);
    else unattributed.push(helper);
  }
  return { byCard, unattributed };
}

const helperFolder = (records) => join(records[0].path, '.claude', 'worktrees');
// The registered worktrees in Claude Code's helper folder.
const helperRecords = (records) => records.slice(1).filter(({ path }) => dirname(path) === helperFolder(records) && HELPER_FOLDER.test(basename(path)));

// Each of the card's helpers retained with `reason`, or the unreadable listing retained with its cause.
function retainHelperTargets(helpers, own, records, report, reason) {
  if ('unreadable' in helpers) return report.retained('helper branches', HELPER_REFS, helpers.unreadable);
  for (const { branch, ref } of own) {
    const registered = records.find((record) => record.branch === ref);
    if (registered) report.retained('helper worktree', registered.path, reason);
    report.retained('helper branch', branch, reason);
  }
}

// Retires the card `issue`'s helpers whose work `target.commit` holds, each only once every check passes, and notes, with
// `options.notes`, each helper no transport commit ties to a card. `target.recheck()` is the caller's reason to stop
// before each effect, or null. `context` carries the git runner, the seams, the worktree records, the Docker inventory the branch deletion verifies, the note
// sink and `proof`, the branch proof callback. `options.hold` retains every helper with its reason. Returns why the job's own
// worktree is kept, one reason per kept helper or an unreadable listing.
/**
 * @param {number} issue
 * @param {ReturnType<typeof readHelpers>} helpers
 * @param {{ commit: string | null, recheck: () => string | null }} target
 * @param {{ notes: boolean, hold?: string }} options
 * @returns {string[]}
 */
function retireHelpers(issue, helpers, target, context, report, options) {
  const { records } = context;
  if ('unreadable' in helpers) {
    report.retained('helper branches', HELPER_REFS, helpers.unreadable);
    return ['its helper branches could not be read'];
  }
  if (options.notes) for (const line of unattributedHelperLines(helpers, records)) report.line(line);
  const holds = [];
  for (const helper of helpers.byCard.get(issue) ?? []) {
    const path = join(helperFolder(records), `agent-${helper.id}`);
    const held = retireHelper(helper, path, target, context, report, options.hold);
    if (held) holds.push(held);
  }
  return holds;
}

// A note for each helper branch no transport commit ties to a card and each helper worktree no helper branch lists.
/** @param {{ byCard: Map<number, Helper[]>, unattributed: Helper[] }} helpers */
function unattributedHelperLines(helpers, records) {
  const listed = new Set([...[...helpers.byCard.values()].flat(), ...helpers.unattributed].map(({ ref }) => ref));
  const own = new Set([...helpers.byCard.values()].flat().map(({ id }) => join(helperFolder(records), `agent-${id}`)));
  return [
    ...helpers.unattributed.map(({ branch, tip }) => `unattributed helper branch ${branch} at ${tip}: no transport commit names a card; left in place`),
    ...helperRecords(records).filter(({ path, branch }) => !listed.has(branch) && !(branch === undefined && own.has(path))).map(({ path }) => `unattributed helper worktree ${path}: no helper branch names a card; left in place`),
  ];
}

// One helper, in order: the run's hold, its landed check, its registration, its read-only holds, its unlock, its
// worktree and branch removals. Returns why the job's own worktree is kept: its registered worktree is kept, wherever
// its branch is checked out or detached at its own path, or its branch is reserved by a rebase, bisect or checkout;
// else null.
/** @param {Helper} helper @param {string} path */
function retireHelper(helper, path, target, context, report, hold) {
  const record = context.records.find(({ branch }) => branch === helper.ref);
  // With no worktree on its branch, a detached registration at the helper's own path, as a rebase, bisect or checkout
  // in it leaves it, is still that helper's: it and its branch are kept while it remains.
  const own = record ?? context.records.find((entry) => entry.path === path && entry.branch === undefined);
  const registered = own?.path === path;
  // A rebase or bisect naming the branch may run in the helper moved off its path, so it keeps the job's worktree.
  // Known limit: a helper moved off its path and detached with nothing naming its branch is not seen; no commit or
  // file is lost, only its link.
  const kept = (reserved) => reserved && `its helper branch ${helper.branch} is kept: ${reserved}`;
  const held = (reserved) => (own ? `its helper worktree ${own.path} is retained` : kept(reserved));
  const retain = (reason) => {
    if (registered) report.retained('helper worktree', path, reason);
    report.retained('helper branch', helper.branch, registered ? 'its worktree is retained' : reason);
    return held(own ? null : branchReservation(helper.branch, context.git));
  };
  if (hold) return retain(hold);
  const unlanded = helperLanded(context.git, helper.tip, target.commit);
  if (unlanded) return retain(unlanded);
  if (own && !registered) return retain(`its branch is checked out at ${own.path}`);
  if (own !== record) return retain(`its HEAD is not on ${helper.branch}`);
  if (record) {
    if (record.HEAD !== helper.tip) return retain('its HEAD does not match its branch tip');
    if (record.prunable !== undefined) return retain('run `git worktree prune`, then this command again');
    if (retireHelperWorktree(helper, record, target, context, report, retain)) return held(null);
  }
  /** @type {string | null} */
  let reserved = null;
  const reason = removeExactBranch(helper.branch, helper.tip, { ...HELPER_BRANCH, onReserved: (why) => { reserved = why; } }, context, context.proof);
  if (!reason) {
    report.removed('helper branch', helper.branch);
    return null;
  }
  report.retained('helper branch', helper.branch, reason);
  return kept(reserved);
}

// Null when one commit in `target`'s history since its common point with `tip` holds every entry the helper changed,
// with the helper's mode and content, together; else its work is not proven landed and why.
function helperLanded(git, tip, target) {
  const unproven = (detail) => `its work is not proven landed: ${detail}`;
  if (!target) return unproven('the delivered history could not be read');
  const base = git('merge-base', tip, target);
  const common = completeCommand(base) ? completeLine(base.stdout) : null;
  if (!common || !FULL_COMMIT.test(common)) return unproven(`git merge-base could not be read: ${describe(base)}`);
  const diff = git('diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', common, tip);
  const names = completeCommand(diff) && (diff.stdout === '' || diff.stdout.endsWith('\0')) ? diff.stdout.split('\0').slice(0, -1) : null;
  if (!names || names.includes('')) return unproven(`git diff could not be read: ${describe(diff)}`);
  const paths = names.filter((name) => name !== DERIVED_MANIFEST);
  if (paths.some((name) => name.includes('�') || Buffer.from(name, 'utf8').toString('utf8') !== name)) return unproven('a changed path is not valid UTF-8');
  // A helper that changed nothing else holds no work of its own.
  if (!paths.length) return null;
  const entries = (commit) => {
    const read = git('--literal-pathspecs', 'ls-tree', '-z', '--full-tree', `--format=${TREE_FORMAT}`, commit, '--', ...paths);
    return completeCommand(read) ? read.stdout : null;
  };
  const own = entries(tip);
  if (own === null) return unproven('git ls-tree could not be read');
  const history = git('--literal-pathspecs', 'rev-list', '--full-history', `${common}..${target}`, '--', ...paths);
  const commits = completeCommand(history) && (history.stdout === '' || history.stdout.endsWith('\n')) ? history.stdout.split('\n').slice(0, -1) : null;
  if (!commits || !commits.every((commit) => FULL_COMMIT.test(commit))) return unproven(`git rev-list could not be read: ${describe(history)}`);
  for (const commit of commits) {
    const at = entries(commit);
    if (at === null) return unproven('git ls-tree could not be read');
    if (at === own) return null;
  }
  return unproven('no commit in the delivered history holds its changed entries together');
}

// The first reason a helper worktree is held, mutating nothing: the command running inside it, a listener serving it,
// a run folder of it, a process using it, a failed preflight, a rebase, bisect or merge in progress in it, contents not proven disposable, then, as the last read, a container in a
// fresh Docker inventory. Else { docker }, that inventory.
/**
 * @param {{ path: string, canonical: string, forms: string[] }} helper
 * @returns {{ reason: string } | { docker: ReturnType<typeof dockerSnapshot> }}
 */
function helperHold(helper, context) {
  const { seams, note } = context;
  const cwd = canonicalPath(seams.cwd);
  if (cwd.unresolved !== undefined) return { reason: `the working directory could not be resolved: ${cwd.unresolved}` };
  if (atOrBelow(cwd.path, helper.canonical)) return { reason: 'the command runs inside it' };
  const listener = inspectListenerUse(seams.run, helper.forms);
  if (listener) return { reason: listener };
  let runFolders;
  try {
    runFolders = runFolderPaths(helper.canonical, seams);
  } catch (error) {
    return { reason: `its run folders could not be read: ${errorReason(error)}` };
  }
  if (runFolders.length) return { reason: `its run folder ${runFolders[0]} exists` };
  const use = inspectTargetUse({ path: helper.path, forms: helper.forms, directory: true, run: seams.run, pid: seams.pid, note });
  if (use) return { reason: use.reason };
  const refused = context.preflight?.(helper.path);
  if (refused) return { reason: `its preflight: ${refused}` };
  const operation = helperOperation(helper, context.git);
  if (operation) return { reason: operation };
  const contents = helperContents(helper, context);
  if (contents) return { reason: contents };
  const docker = dockerSnapshot(seams);
  /** @type {Map<string, string>} */
  const stopped = new Map();
  const container = containerRetention(helper.forms, false, { docker, containers: { gone: new Set(), clean: true } }, stopped);
  if (container) return { reason: container.reason };
  const [passedOver] = stopped.values();
  if (passedOver) return { reason: passedOver };
  return { docker };
}

// Why removing the helper would erase a rebase, apply, bisect or autostashed merge in progress in it: a marker in its own Git folder,
// read by its metadata alone, or a folder or marker that cannot be read; else null.
function helperOperation(helper, git) {
  const read = git('-C', helper.path, 'rev-parse', '--absolute-git-dir');
  const folder = completeCommand(read) ? completeLine(read.stdout) : null;
  if (!folder || !isAbsolute(folder)) return `its Git folder could not be read: ${describe(read)}`;
  for (const marker of ['rebase-merge', 'rebase-apply', 'BISECT_START', 'MERGE_AUTOSTASH']) {
    const path = join(folder, marker);
    try {
      if (lstatSync(path, { throwIfNoEntry: false })) return `a rebase, bisect or merge is in progress in it: ${path} exists`;
    } catch (error) {
      return `${path} could not be read: ${errorReason(error)}`;
    }
  }
  return null;
}

// Why a helper's contents are not proven disposable, or null when git status lists nothing, its index flags hide
// nothing, and no other registered worktree, no mount and no nested checkout lies at or below it.
/** @returns {string | null} */
function helperContents(helper, { git, records, seams }) {
  // Forcing file-mode comparison exposes executable-bit differences, and the helper is kept when Git reports one.
  const status = git('-C', helper.path, '-c', 'core.fileMode=true', 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching');
  if (status.status !== 0) return `git status failed: ${describe(status)}`;
  const entries = parseStatusEntries(status.stdout);
  if (!entries) return 'git status printed an unreadable entry';
  const [first] = entries;
  if (first) return first.code === '!!' ? `its ignored entry "${first.path}" is not proven disposable` : `git status lists "${first.code} ${first.path}"`;
  // removeWorktree reads the same flags; its copy stays inside the removal it guards.
  const index = git('-C', helper.path, 'ls-files', '-v', '-z');
  if (index.status !== 0) return `could not read git index flags: ${describe(index)}`;
  if (index.stderr !== '' || index.stdout !== '' && (!index.stdout.endsWith('\0') ||
    !index.stdout.slice(0, -1).split('\0').every((entry) => entry.startsWith('H ') && entry.length > 2))) {
    return 'git index flags are hidden or unreadable';
  }
  for (const { path } of records.filter((other) => other.path !== helper.path)) {
    const resolved = pathForms(path);
    if (resolved.unresolved) return `could not be compared with the registered worktree ${path}: ${resolved.unresolved}`;
    if (relates(resolved.forms, helper.forms, ['equal', 'below'])) return `holds the registered worktree ${path}`;
  }
  return worktreeContents(helper, seams, true);
}

// A registered helper worktree's removal once its read-only holds pass: its unlock, then the caller's recheck and the
// worktree's removal, never forced, whose final check runs a full helperHold and the recheck again. `retain` reports a
// failure; a worktree it unlocked is then locked again. Returns whether the worktree is kept.
/** @param {Helper} helper @param {WorktreeRecord} record */
function retireHelperWorktree(helper, record, target, context, report, retain) {
  const { git, seams } = context;
  const { path, locked } = record;
  const canonical = canonicalPath(path);
  if (canonical.unresolved !== undefined) return retain(`could not be resolved: ${canonical.unresolved}`);
  const helperPath = { path, canonical: /** @type {string} */ (canonical.path), forms: unique([path, /** @type {string} */ (canonical.path)]) };
  // Known limit: a helper replaced between a preflight and the git read after it is not seen.
  const hold = () => helperHold(helperPath, context);
  const held = hold();
  if ('reason' in held) return retain(held.reason);
  const registry = () => {
    const listing = git('worktree', 'list', '--porcelain', '-z');
    return completeCommand(listing) ? parseWorktreeList(listing.stdout, seams.platform) : null;
  };
  const kept = (reason) => {
    retain(reason);
    if (locked !== undefined && (registry() ?? [record]).some((entry) => entry.path === path)) {
      const relock = git('worktree', 'lock', ...(locked ? ['--reason', locked] : []), path);
      report.line(completeCommand(relock) ? `relocked helper worktree ${path}` : `could not relock helper worktree ${path}: ${describe(relock)}`);
    }
    return true;
  };
  if (locked !== undefined) {
    const unlock = git('worktree', 'unlock', path);
    if (!completeCommand(unlock)) return retain(`git worktree unlock failed: ${describe(unlock)}`);
    report.line(`unlocked helper worktree ${path}`);
    const now = registry()?.find((entry) => entry.path === path);
    if (!now || now.branch !== helper.ref || now.HEAD !== helper.tip || now.locked !== undefined) return kept(`its registration ${CHANGED}`);
  }
  const stop = target.recheck();
  if (stop) return kept(stop);
  /** @type {string | null} */
  let retained = null;
  const own = { git, worktree: { ...helperPath, retained: null }, records: context.records, seams, docker: held.docker };
  removeWorktree(own, (reason) => {
    retained ??= reason;
  }, () => null, { forced: false, head: helper.tip, preflight: context.preflight && (() => context.preflight(path)), contents: () => {
    const last = hold();
    return 'reason' in last ? last.reason : target.recheck();
  } }, new Map());
  if (retained) return kept(retained);
  report.removed('helper worktree', path);
  return false;
}

// Each stopped ID maps to the reason its container would hold the target when live.
function stoppedRetention(stopped, docker) {
  const ids = [...stopped.keys()];
  if (!ids.length) return null;
  const state = docker.reinspectStopped(ids);
  if (!state) return null;
  if ('unverifiable' in state) return `the state of a stopped container could not be read again: ${state.unverifiable}`;
  return state.liveness === 'live' ? stopped.get(state.id) : unreadableState(state.id.slice(0, 12));
}

// A target read for the first time: { absent: true }, { retained, forms } when it cannot be read or resolved, else
// { before, canonical, forms } with its lstat, its canonical path and both forms of it.
function readTarget(path) {
  let before;
  try {
    before = lstatSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return { absent: true };
    return { retained: `could not be read: ${errorReason(error)}`, forms: [path] };
  }
  let canonical;
  try {
    // A link stays named as itself, since removing it removes the link; anything else takes its on-disk spelling whole.
    canonical = before.isSymbolicLink() ? join(realpath(dirname(path)), basename(path)) : realpath(path);
  } catch (error) {
    return { retained: `could not be resolved: ${errorReason(error)}`, forms: [path] };
  }
  return { before, canonical, forms: unique([path, canonical]) };
}

// Whether anything uses the target, in the order a removal checks: { reason, inUse } for the first container,
// lsof or process check that holds it (inUse when it found a use, else it could not tell), or null. A sitting shell
// leading its terminal's foreground with no child is passed over with a note. `stopped`, when given, collects as
// containerRetention says the stopped containers passed over.
function useChecks(path, forms, inside, directory, { seams, docker, containers, note }, stopped) {
  return containerRetention(forms, inside, { docker, containers }, stopped)
    ?? inspectTargetUse({ path, forms, directory, run: seams.run, pid: seams.pid, note });
}

const unverifiable = (reason) => ({ reason, inUse: false });
const found = (reason) => ({ reason, inUse: true });

// A path as given and canonical, { forms }, or { unresolved } with the reason it could not be resolved.
function pathForms(path) {
  const canonical = canonicalPath(path);
  return canonical.unresolved ? canonical : { forms: unique([path, canonical.path]) };
}

// The reason the target's place forbids its removal, or null: it holds the home or the working directory or a
// registered worktree, or a worktree it lies in fails the preflight or git tracks something at or below it there.
function placeRetention(forms, { seams, git, records, preflight }) {
  for (const [place, reason] of [[seams.home, 'holds the home directory'], [seams.cwd, 'holds the working directory']]) {
    const resolved = pathForms(place);
    if (resolved.unresolved) return `could not be compared with ${place}: ${resolved.unresolved}`;
    if (relates(resolved.forms, forms, ['equal', 'below'])) return reason;
  }
  const worktrees = [];
  for (const { path } of records) {
    const resolved = pathForms(path);
    if (resolved.unresolved) return `could not be compared with the registered worktree ${path}: ${resolved.unresolved}`;
    if (relates(resolved.forms, forms, ['equal', 'below'])) return `holds the registered worktree ${path}`;
    worktrees.push({ path, places: resolved.forms });
  }
  for (const { path, places } of worktrees) {
    const within = places.flatMap((place) => forms.filter((form) => pathRelation(form, place) === 'below').map((form) => relative(place, form)));
    for (const target of unique(within)) {
      const held = preflight?.(path);
      if (held) return `its worktree ${path}: ${held}`;
      const listed = git('--literal-pathspecs', '-C', path, 'ls-files', '-z', '--', target);
      if (listed.status !== 0) return `git ls-files failed: ${describe(listed)}`;
      if (listed.stdout !== '') return 'holds tracked files';
    }
  }
  return null;
}

// The hold a container puts on the target, or null. Inside the job worktree step 5 already removed every
// container bound there unless it met a problem, so of the containers left only a live one bound above holds the
// target; outside it, every live container still present is read whole. When `stopped` is given, each stopped container
// passed over that would hold the target when live, or whose bind source is unresolved, is added to it with that hold's
// reason.
function containerRetention(forms, inside, { docker, containers }, stopped) {
  if (docker.absent) return null;
  if (docker.failure) return unverifiable(`docker failed: ${docker.failure}`);
  const unverified = docker.verify();
  if (unverified) return unverifiable(unverified);
  if (inside && !containers.clean) return unverifiable(containers.unresolved ?? 'a container bound in the job worktree was not removed');
  for (const record of docker.records.filter(({ Id }) => !containers.gone.has(Id))) {
    const short = record.Id.slice(0, 12);
    const sources = canonicalSources(docker, record);
    if (inside) {
      const reason = `container ${short} binds a parent folder of it`;
      if (holdsFromAbove(record, sources, forms)) return containerLiveness(record) === 'live' ? found(reason) : unverifiable(unreadableState(short));
      // Only a stopped container gets here bound above the target.
      if (relates(sources.map(({ path }) => path).filter(Boolean), forms, ['above'])) stopped?.set(record.Id, reason);
      continue;
    }
    const unresolved = sources.find(({ unresolved }) => unresolved);
    if (unresolved && containerLiveness(record) !== 'stopped') return unverifiable(unresolvedSource(short, unresolved));
    if (unresolved) stopped?.set(record.Id, unresolvedSource(short, unresolved));
    const holder = relates(sources.map(({ path }) => path).filter(Boolean), forms, ['equal', 'below', 'above']) ? 'binds' :
      recordNames([record, docker.volumeDevices(record)], forms) ? 'names' : null;
    if (!holder) continue;
    const liveness = containerLiveness(record);
    if (liveness === 'live') return found(`container ${short} ${holder} it`);
    if (liveness === 'unreadable') return unverifiable(unreadableState(short));
    stopped?.set(record.Id, `container ${short} ${holder} it`);
  }
  return null;
}

// Whether any key or string in a container record, walked whole, names one of the paths.
function recordNames(value, forms) {
  if (typeof value === 'string') return forms.some((form) => namesPath(value, form));
  if (Array.isArray(value)) return value.some((item) => recordNames(item, forms));
  if (isObject(value)) return Object.entries(value).some(([key, item]) => recordNames(key, forms) || recordNames(item, forms));
  return false;
}

// Whether a path still names the entry first read there: the same device, inode and file type.
const sameEntry = (before, after) =>
  after.dev === before.dev && after.ino === before.ino && (after.mode & constants.S_IFMT) === (before.mode & constants.S_IFMT);

// Removes the target unless it changed since it was first read; a link is removed, never followed.
function removal(path, before) {
  let after;
  try {
    after = lstatSync(path);
  } catch (error) {
    return `could not be read again: ${errorReason(error)}`;
  }
  if (!sameEntry(before, after)) return 'it changed during the checks';
  try {
    if (before.isDirectory()) rmSync(path, { recursive: true });
    else unlinkSync(path);
  } catch (error) {
    const partly = before.isDirectory() ? '; some contents may already be gone' : '';
    return `removal failed: ${errorReason(error)}${partly}`;
  }
  return null;
}
