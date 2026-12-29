// Resolves Git checkout identity for the checkout guard rules, the home job worktrees and the app run connection, and
// reads the native Codex job identity off its Herdr record.
// Git decides whether a directory is the root checkout or a linked worktree. In the root checkout,
// --git-dir and --git-common-dir name the same .git directory. A linked worktree has a private
// Git directory under the shared common directory. The guard takes this context as an injected input.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { githubRepositoryOf, gitEnvironment, gitRunner, longRealpath, MANIFEST_PATH } from './factory-sync.mjs';
import { listedProjects } from './home-project.mjs';
import { sameFolder } from './job-cards.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { kindOf, LOCAL_HERDR_TERMINAL, SETTINGS_PATH } from './runtimes.mjs';

const isMainWorkingTree = (dir) => {
  // By path on Windows, whose bare-name search reaches the working directory first.
  const git = gitExecutable();
  if (!git) throw new Error('no git.exe in an absolute PATH entry');
  const [gitDir, commonDir] = execFileSync(
    git,
    ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim().split('\n');
  return gitDir === commonDir;
};

const FABRAIK_MARKERS = [SETTINGS_PATH, MANIFEST_PATH];

// Whether anything stands at `path`. A parent that is a file holds nothing.
const present = (path) => {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOTDIR') return false;
    throw error;
  }
};
// A disk that ignores letter case resolves a path without correcting its spelling, so off Windows the disk itself is asked.
const sameDirectory = (path, other) => {
  if (process.platform === 'win32') return sameFolder(longRealpath(path), longRealpath(other), process.platform);
  const [one, two] = [path, other].map((folder) => statSync(folder, { bigint: true }));
  return one.dev === two.dev && one.ino === two.ino;
};

// No read uses an inherited index, follows a replacement or starts a file monitor.
function checkoutReader(dir) {
  const git = gitRunner(dir);
  return (folder, ...args) => git(['--no-replace-objects', '-c', 'core.fsmonitor=false', '-C', folder, ...args]).replace(/\r?\n$/, '');
}

// Nested clones and linked worktrees have their own top level even when they live under Home.
export function isHomeRootCheckout(dir, operatingRoot) {
  try {
    const read = checkoutReader(dir);
    return sameDirectory(read(dir, 'rev-parse', '--show-toplevel'), operatingRoot);
  } catch {
    // A directory created earlier in the submitted command may not yet exist.
    return false;
  }
}

// Whether Fabraik manages the main working tree holding `dir`: it is the repository of `operatingRoot`, the root the hook
// runs for; it holds a Fabraik settings file or manifest on disk, in the index or in HEAD; or a Home of the hook's own lists
// it, recognised by its folder: the hook's main checkout, or the Home whose projects/ holds that checkout; a listed
// clone that is gone lists nothing.
// Throws where a read fails, where the target's configuration sets core.worktree, where the target's .agents is a link,
// which could lead to a network location, and where the hook has no Home of its own, since a clone a Home enrolls carries
// no Fabraik file. Known limit: nothing above the target is looked at, so a clone only another Home lists reads as
// unmanaged, wherever it stands, as does another folder opening a listed project's Git directory.
function isManaged(dir, operatingRoot) {
  // Each of these makes the command act on another repository, or on its refs or files.
  const redirected = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_REFERENCE_BACKEND'].find((name) => process.env[name] !== undefined);
  if (redirected) throw new Error(`${redirected} is set, so the command may act on another repository`);
  const read = checkoutReader(dir);
  const commonDir = (folder) => read(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const ownCommonDir = commonDir(operatingRoot);
  const targetCommonDir = commonDir(dir);
  if (sameDirectory(targetCommonDir, ownCommonDir)) return true;
  // The setting can name any folder, and the reads below would judge that one.
  if (/^core\.worktree$/m.test(read(dir, 'config', '--list', '--name-only'))) throw new Error('its configuration sets core.worktree, so its files may be in another folder');
  const top = read(dir, 'rev-parse', '--show-toplevel');
  const agents = join(top, '.agents');
  if (lstatSync(agents, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${agents} is a link, which the guard does not follow`);
  if (FABRAIK_MARKERS.some((path) => present(join(top, path)))) return true;
  // The reads that can open an object fetch none: a Git older than 2.45 rejects the option, so the refusal stands.
  const readTop = (...args) => read(top, '--no-lazy-fetch', ...args);
  if (readTop('ls-files', '--', ...FABRAIK_MARKERS) !== '') return true;
  let born = true;
  try {
    readTop('rev-parse', '--verify', '--quiet', 'HEAD');
  } catch (error) {
    if (/** @type {{ status?: number }} */ (error).status !== 1) throw error;
    const branch = readTop('symbolic-ref', 'HEAD');
    try {
      readTop('show-ref', '--exists', branch);
    } catch (absent) {
      // git show-ref documents exit 2 for a missing reference; a damaged branch file answers otherwise.
      if (/** @type {{ status?: number }} */ (absent).status !== 2) throw absent;
      born = false;
    }
  }
  if (born && readTop('ls-tree', '--full-tree', '--name-only', 'HEAD', '--', ...FABRAIK_MARKERS) !== '') return true;
  // A separate Git directory does not stand in its checkout, so only a linked worktree's root is derived from it.
  const ownRoot = isMainWorkingTree(operatingRoot) ? operatingRoot : dirname(ownCommonDir);
  const ownHomes = basename(dirname(ownRoot)) === 'projects' ? [ownRoot, dirname(dirname(ownRoot))] : [ownRoot];
  const lists = ownHomes.map((home) => listedProjects(home)).filter((list) => list !== null);
  if (lists.length === 0) throw new Error(`${ownRoot} is no Home and is in no Home's projects folder, so no project list says whether a Home enrolls it`);
  // `.git` is looked for because a listed folder that is gone, a link to a missing one included, cannot be compared.
  // Not join, which would drop a link before `..` that the disk follows.
  return lists.flat().some(({ path }) => present(`${path}/.git`) && sameDirectory(path, top));
}

// Returns { checkout } for blockReason, carrying the platform whose path rules the walk resolves
// with, or { unresolved } naming why the hook's working directory could not be read (git missing,
// not a repository, a directory that does not exist). The hook then applies every other rule and
// says on stderr that this one was not applied: the guard is an accident-catcher, and wedging
// every Bash call on an unreadable directory is the wrong failure.
// With `operatingRoot`, the root the hook runs for, isUnmanaged answers whether Fabraik manages none of the repository at a
// root checkout. A failure to tell answers false, so the refusal stands, and its cause goes to stderr.
export function checkoutContext(cwd, operatingRoot) {
  try {
    isMainWorkingTree(cwd);
  } catch {
    return { unresolved: `git cannot resolve the working directory ${cwd}` };
  }
  const isRootCheckout = (dir) => {
    // A directory git cannot read (a typo, a removed worktree, a path outside any repository) is
    // not the root checkout. That is the honest answer for the directory named; whether the shell
    // actually got there is the walk's business, and it names the `;`-chained failed cd as its
    // fail-open residual.
    try {
      return isMainWorkingTree(dir);
    } catch {
      return false;
    }
  };
  const isUnmanaged = (dir) => {
    if (operatingRoot === undefined) return false;
    try {
      return !isManaged(dir, operatingRoot);
    } catch (error) {
      console.error(`git guard: cannot tell whether Fabraik manages the repository at ${dir}, so the integration-checkout rule applies: ${/** @type {Error} */ (error).message.slice(0, 400)}`);
      return false;
    }
  };
  return { checkout: { cwd, isRootCheckout, isUnmanaged, platform: process.platform } };
}

const JOB_BRANCH = /^refs\/heads\/job\/[1-9]\d*$/;
const FULL_COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

// The names below `folder` that are real directories; a link or any other kind is skipped, never followed, and an
// unreadable or missing folder holds none.
function realFolders(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

const isRealFolder = (path) => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
};

// The home job worktrees under `root`, as { path, head, branch, repository }: each candidate at
// worktrees/<project>/<job> or projects/<project>/.claude/worktrees/<job> that is its own worktree top, a linked
// worktree sharing the git common directory of the clone at projects/<project>, on a job/<n> branch at a full commit,
// with a github.com origin.
// Local git only, in an environment no inherited GIT_DIR can redirect; any failed read skips its candidate, so a
// repository without the layout finds none. The guard binds the home ready and merge forms to these.
export function homeJobWorktrees(root) {
  const candidates = [];
  const worktrees = join(root, 'worktrees');
  if (isRealFolder(worktrees)) {
    for (const project of realFolders(worktrees)) {
      for (const job of realFolders(join(worktrees, project))) candidates.push({ project, path: join(worktrees, project, job) });
    }
  }
  const projects = join(root, 'projects');
  if (isRealFolder(projects)) {
    for (const project of realFolders(projects)) {
      const jobs = join(projects, project, '.claude', 'worktrees');
      if (!isRealFolder(join(projects, project, '.claude')) || !isRealFolder(jobs)) continue;
      for (const job of realFolders(jobs)) candidates.push({ project, path: join(jobs, job) });
    }
  }
  const git = gitExecutable();
  if (candidates.length === 0 || !git) return [];
  let env;
  try {
    env = gitEnvironment();
  } catch {
    return [];
  }
  const read = (path, args) => execFileSync(git, ['-C', path, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  return candidates.flatMap(({ project, path }) => {
    try {
      const [top, commonDir, head] = read(path, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir', 'HEAD']).split(/\r?\n/);
      const branch = read(path, ['symbolic-ref', '--quiet', 'HEAD']);
      const repository = githubRepositoryOf(read(path, ['remote', 'get-url', 'origin']));
      const linkedToClone = longRealpath(top) === longRealpath(path)
        && longRealpath(commonDir) === longRealpath(join(root, 'projects', project, '.git'));
      return linkedToClone && JOB_BRANCH.test(branch) && FULL_COMMIT.test(head) && repository !== null ? [{ path, head, branch, repository }] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Whether cleanup may be approved: the payload and process directories must both be the installed root, Git must
 * identify it as a main working tree, and its cleanup helper must be a real file. Returns { trusted, cause }, where
 * cause names the failed check when trusted is false.
 */
export function cleanupTrust(installedRoot, payloadCwd, processCwd) {
  let trusted = false;
  let cause = 'payload cwd is missing or is not a string';
  try {
    if (typeof payloadCwd === 'string' && payloadCwd.length > 0) {
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, installed root, compared with cwds from the same launch spelling
      const root = realpathSync(installedRoot);
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, payload cwd, compared with the installed root from the same launch spelling
      const cwd = realpathSync(payloadCwd);
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, process cwd, compared with the installed root from the same launch spelling
      const resolvedProcessCwd = realpathSync(processCwd);
      const context = checkoutContext(root);
      const helper = join(root, 'scripts/closeout-cleanup.mjs');
      if (cwd !== root || resolvedProcessCwd !== root) cause = 'payload and process cwd must both be the installed root';
      else if (!context.checkout?.isRootCheckout(root)) cause = 'Git cannot identify the installed root as a main working tree';
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the cleanup helper is not redirected
      else if (realpathSync(helper) !== helper || !statSync(helper).isFile()) cause = 'cleanup helper is redirected or is not a file';
      else trusted = true;
    }
  } catch {
    cause = 'installed root, cwd or cleanup helper could not be resolved';
  }
  return { trusted, cause };
}

export const CODEX_APP_RUN_UNAVAILABLE = 'a native app run connection is unavailable: ask the coordinator to inspect its designation and binding';
const APP_RUN_STEM = 'fabraik-app-run';
const MAX_APP_RUN_BYTES = 4096;
const APP_RUN_FIELDS = ['sessionId', 'kind', 'runStart', 'card'];
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UTC_SECOND = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

// The identity of the Codex job launched at `root`, read off its native Herdr record; anything less throws.
export function nativeBindIdentity(terminal, root) {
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

export function isCodexAppRunRecord(record) {
  if (!record || typeof record !== 'object' || Object.keys(record).length !== APP_RUN_FIELDS.length ||
      !APP_RUN_FIELDS.every((name) => Object.hasOwn(record, name))) return false;
  const { sessionId, kind, runStart, card } = record;
  if (typeof sessionId !== 'string' || sessionId.length !== 36 || !SESSION_UUID.test(sessionId) ||
      kind !== 'pre-approved' || !Number.isSafeInteger(card) || card <= 0 ||
      typeof runStart !== 'string' || !UTC_SECOND.test(runStart)) return false;
  const time = Date.parse(runStart);
  return Number.isFinite(time) && new Date(time).toISOString() === `${runStart.slice(0, -1)}.000Z`;
}

export function codexAppRunDesignationPath(operatingRoot, worktree) {
  const digest = createHash('sha256').update(worktree, 'utf8').digest('hex');
  return join(operatingRoot, '.git', APP_RUN_STEM, `${digest}.session`);
}

export const codexAppRunBindingPath = (gitDir) => join(gitDir, `${APP_RUN_STEM}.json`);

// `worktree` is the canonical session path, never the submitted command's working directory.
export function resolveCodexAppWorktree(worktree, operatingRoot, env = process.env) {
  const git = gitExecutable({ env });
  if (!git) throw new Error('Git is unavailable');
  const output = execFileSync(git, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], {
    cwd: worktree, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, maxBuffer: 16 * 1024,
  });
  const paths = output.replace(/\r?\n$/, '').split(/\r?\n/);
  if (paths.length !== 3 || !paths.every(isAbsolute)) throw new Error('Git worktree paths are unavailable');
  const [gitDir, commonDir, topLevel] = paths.map((path) => realpathSync.native(path));
  return { gitDir, linked: topLevel === worktree && gitDir !== commonDir && commonDir === join(realpathSync.native(operatingRoot), '.git') };
}

// A contained read that could not be made: the step it was making and why.
export class ContainedReadError extends Error {
  constructor(step, cause) {
    super(`could not ${step}: ${cause}`);
    this.step = step;
    this.cause = cause;
  }
}

// Opens without following a final link or waiting on a special file.
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function lstatIfPresent(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
    throw new ContainedReadError(`read ${path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
  }
}

// One file under a root as { path, entry }, entry null where it or a folder above it is absent. A folder below the root
// that is not a real directory, or a file that is not regular, refuses before anything reads or changes it, so nothing
// follows a link out of the root (as runtimes.mjs checkContained walks).
export function containedEntry(root, segments) {
  const path = join(root, ...segments);
  let folder = root;
  for (const name of segments.slice(0, -1)) {
    folder = join(folder, name);
    const stat = lstatIfPresent(folder);
    if (stat === null) return { path, entry: null };
    if (!stat.isDirectory()) throw new ContainedReadError(`use ${path}`, `${folder} is ${kindOf(stat)}, not a directory`);
  }
  const entry = lstatIfPresent(path);
  if (entry !== null && !entry.isFile()) throw new ContainedReadError(`use ${path}`, `it is ${kindOf(entry)}, not a regular file`);
  return { path, entry };
}

// A checked file's text, read through a descriptor that must still be that entry (readAppRunFile).
export function readContainedEntry({ path, entry }) {
  let fd;
  try {
    fd = openSync(path, READ_FLAGS);
  } catch (error) {
    throw new ContainedReadError(`read ${path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino) {
      throw new ContainedReadError(`read ${path}`, 'it changed while it was read');
    }
    return readFileSync(fd, 'utf8');
  } catch (error) {
    if (error instanceof ContainedReadError) throw error;
    throw new ContainedReadError(`read ${path}`, /** @type {NodeJS.ErrnoException} */ (error).code);
  } finally {
    closeSync(fd);
  }
}

function statIfPresent(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error;
    return null;
  }
}

function readAppRunFile(path) {
  const entry = statIfPresent(path);
  if (entry === null) return null;
  if (!entry.isFile() || entry.nlink !== 1 || entry.size > MAX_APP_RUN_BYTES) throw new Error('Invalid app run file');
  // Check the opened entry as well so replacement after lstat cannot redirect the read.
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.nlink !== 1 || file.size > MAX_APP_RUN_BYTES || file.dev !== entry.dev || file.ino !== entry.ino) {
      throw new Error('Invalid app run file');
    }
    const bytes = Buffer.alloc(MAX_APP_RUN_BYTES + 1);
    const length = readSync(fd, bytes, 0, bytes.length, 0);
    if (length !== file.size) throw new Error('App run file changed during read');
    return bytes.subarray(0, length).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

// Null is affirmative exclusion of both entries; any failure to establish the pair stays unavailable. The retired
// product manager mark still counts as a mark, so a bound session that carries it stays unavailable.
export function readAppRunConnection({ sessionCwd, sessionId, reportedCwd, env = process.env, operatingRoot }) {
  const unavailable = { runUnavailable: CODEX_APP_RUN_UNAVAILABLE };
  try {
    const worktree = realpathSync.native(sessionCwd);
    const designationPath = codexAppRunDesignationPath(operatingRoot, worktree);
    const designationDir = statIfPresent(dirname(designationPath));
    if (designationDir && !designationDir.isDirectory()) return unavailable;
    const designation = designationDir === null ? null : readAppRunFile(designationPath);
    const { gitDir, linked } = resolveCodexAppWorktree(worktree, operatingRoot, env);
    const binding = readAppRunFile(codexAppRunBindingPath(gitDir));
    if (designation === null && binding === null) return null;
    if (designation === null || binding === null || !linked ||
        env.PRODUCT_MANAGER_RUN_SESSION !== undefined || env.PRE_APPROVED_RUN_SESSION !== undefined) return unavailable;
    const record = JSON.parse(binding);
    if (!isCodexAppRunRecord(record) || designation !== `${record.sessionId}\n` || sessionId !== record.sessionId ||
        typeof reportedCwd !== 'string' || !isAbsolute(reportedCwd) || realpathSync.native(reportedCwd) !== worktree) return unavailable;
    return { ...record, worktree };
  } catch {
    return unavailable;
  }
}
