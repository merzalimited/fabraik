// worker-home.mjs — makes Git safe in a process that works from a worker's Home, judges that Home, and builds the
// read-only copy of the reviewed commit that worker preparation and retirement run from.
//
// It imports only `node:` modules, so it can be sent whole to a worker.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// The only folders a program is taken from, in the order Git is looked for.
const PROGRAM_FOLDERS = ['/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'];
const PROGRAM_TIMEOUT_MS = 60_000;
const LINK_MODE = '120000';
const FILE_MODES = new Map([['100644', 0o644], ['100755', 0o755]]);
// An empty, `.` or `..` part would write outside the copy, and a `.git` part would redirect a Git run inside it.
const UNSAFE_PATH = /(?:^|\/)(?:\.{0,2}|\.git)(?:\/|$)/i;

// One Git run: its exit status and output. The status is null where it did not exit, or printed to stderr, since a
// read that only warns may be incomplete.
/** @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
export function runGit(args, env = process.env) {
  const { status, stdout, stderr, error } = spawnSync('git', args, { encoding: 'utf8', env, timeout: PROGRAM_TIMEOUT_MS, maxBuffer: Infinity });
  return error || stderr !== '' ? { status: null, stdout: '' } : { status, stdout };
}

// The bytes one Git run printed, of any length, or a throw where runGit would give no status or a failure.
/** @param {string[]} args @param {string} [input] */
function gitBytes(args, input) {
  const { status, stdout, stderr, error } = spawnSync('git', args, { input, timeout: PROGRAM_TIMEOUT_MS, maxBuffer: Infinity });
  if (error || status !== 0 || stderr.length > 0) throw new Error('a Git read failed');
  return stdout;
}

function isOwnCheckout(home) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, secureHomeGit refuses Windows first
    return realpathSync(home) === home && lstatSync(join(home, '.git')).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Secures this process's own environment, so every program it starts later inherits it. Call it before any program.
 * @param {string} home
 * @returns {'platform' | 'home-commit' | undefined}
 */
export function secureHomeGit(home) {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return 'platform';
  if (!isOwnCheckout(home)) return 'home-commit';
  // BOARD_TOOLKIT_GH replaces the `gh` command, and DEVELOPER_DIR redirects Apple's /usr/bin/git.
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_') || name === 'BOARD_TOOLKIT_GH' || name === 'DEVELOPER_DIR') delete process.env[name];
  }
  // PATH is set before the first probe, because an installed Git can be a wrapper that finds its own helpers through it.
  // gh starts the pager an inherited setting names; GH_PAGER outranks PAGER and gh's own configuration file.
  Object.assign(process.env, { GH_PAGER: 'cat', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', PATH: PROGRAM_FOLDERS.join(':') });
  // A Git older than 2.45 refuses --no-lazy-fetch.
  const chosen = PROGRAM_FOLDERS.find((folder) => spawnSync(join(folder, 'git'), ['--no-lazy-fetch', 'version'], { timeout: PROGRAM_TIMEOUT_MS }).status === 0);
  if (chosen === undefined) return 'platform';
  // Later callers start plain `git`, so the folder that passed comes first: Apple's can be older than Homebrew's.
  process.env.PATH = [chosen, ...PROGRAM_FOLDERS.filter((folder) => folder !== chosen)].join(':');
  // core.worktree and .git/commondir can each point Git at another checkout or store, which would vouch for this one.
  const { status, stdout } = runGit(['-C', home, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']);
  return status === 0 && stdout === `${home}\n${join(home, '.git')}\n` ? undefined : 'home-commit';
}

/**
 * Whether `home` is on `main` at `commit` with no change and no index flag that could hide one. Call it only after
 * secureHomeGit(home) passed.
 * @param {string} home
 * @param {string} commit
 * @returns {'home-commit' | 'home-changed' | undefined}
 */
export function reviewedHomeProblem(home, commit) {
  const head = runGit(['-C', home, 'rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
  if (head.status !== 0 || head.stdout !== `${commit}\nrefs/heads/main\n`) return 'home-commit';
  const env = workerGitEnvironment(home);
  if (!env) return 'home-changed';
  const state = runGit(['-C', home, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=dirty'], env);
  if (state.status !== 0 || state.stdout !== '') return 'home-changed';
  // Status reports no edit to an entry marked assume-unchanged, a lower-case tag here, or skip-worktree, tag S.
  const index = runGit(['-C', home, 'ls-files', '-v', '-z'], env);
  const plain = index.status === 0 && index.stdout.split('\0').every((entry) => entry === '' || entry.startsWith('H '));
  return plain ? undefined : 'home-changed';
}

// Git commands that inspect or remove a checkout must not run a filter from the project.
export function workerGitEnvironment(home) {
  // These reads would run a configured filter or file monitor. They are overridden rather than refused, because Git Large
  // File Storage installs a filter for the whole account even where no file uses it.
  const filters = runGit(['-C', home, 'config', '--name-only', '-z', '--get-regexp', '^filter\\..*\\.(clean|process)$']);
  // Exit 1 means no filter is configured.
  if (filters.status !== 0 && filters.status !== 1) return undefined;
  const overrides = [['core.fsmonitor', 'false'], ['core.hooksPath', '/dev/null'],
    ...filters.stdout.split('\0').filter(Boolean).map((name) => [name, ''])];
  return {
    ...process.env,
    GIT_CONFIG_COUNT: String(overrides.length),
    ...Object.fromEntries(overrides.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
  };
}

// Writes the commit's tree into the empty folder `into` from Git's objects alone, and returns the folders it implies.
/** @param {string} home @param {string} commit @param {string} into */
function writeCommitTree(home, commit, into) {
  const listing = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(gitBytes(['-C', home, 'ls-tree', '--full-tree', '-r', '-z', commit]));
  const tree = listing.split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, , object] = line.slice(0, tab).split(' ');
    const path = line.slice(tab + 1);
    // Any other mode is a gitlink, whose content this repository does not hold.
    if (mode !== LINK_MODE && !FILE_MODES.has(mode)) throw new Error('the tree holds an entry that is neither a file nor a link');
    if (UNSAFE_PATH.test(path)) throw new Error('the tree holds an unsafe path');
    return { mode, object, path };
  });
  // Links are made last, so no file is ever written through one.
  tree.sort((a, b) => Number(a.mode === LINK_MODE) - Number(b.mode === LINK_MODE));
  /** @type {Set<string>} */
  const folders = new Set();
  for (const { path } of tree) {
    for (let folder = dirname(path); folder !== '.'; folder = dirname(folder)) folders.add(folder);
  }
  for (const folder of folders) mkdirSync(join(into, folder), { recursive: true });

  const blobs = gitBytes(['-C', home, 'cat-file', '--batch'], tree.map(({ object }) => `${object}\n`).join(''));
  const format = commit.length === 64 ? 'sha256' : 'sha1';
  let at = 0;
  for (const { mode, object, path } of tree) {
    // Each record is `<id> blob <size>`, the content and one closing newline. A missing blob has no size, so it fails the hash.
    const start = blobs.indexOf('\n', at) + 1;
    const end = start + Number(blobs.toString('utf8', at, start).split(' ')[2]);
    const bytes = blobs.subarray(start, end);
    if (createHash(format).update(`blob ${bytes.length}\0`).update(bytes).digest('hex') !== object) throw new Error('a blob does not match its ID');
    if (mode === LINK_MODE) symlinkSync(bytes, join(into, path));
    else writeFileSync(join(into, path), bytes, { flag: 'wx', mode: FILE_MODES.get(mode) });
    at = end + 1;
  }
  return folders;
}

// Turns the write bits of `path` and all it holds on, for the owner, or off. Repeated from workflow-pin.mjs, which keeps its
// own private and is a shared contract of every pinned job.
/** @param {string} path @param {boolean} on */
function setWritable(path, on) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  if (on) chmodSync(path, (stat.mode & 0o7777) | 0o200);
  if (stat.isDirectory()) for (const name of readdirSync(path)) setWritable(join(path, name), on);
  if (!on) chmodSync(path, stat.mode & 0o7555);
}

// Whether `pin` is a real folder that `verify` passes, holding no folder but `folders` and nothing that can be written.
/** @param {string} pin @param {Set<string>} folders @param {(dir: string) => void} verify */
function isIntactPin(pin, folders, verify) {
  // Checked before anything reads through the path, which would follow a link.
  if (!lstatSync(pin).isDirectory()) return false;
  try {
    verify(pin);
    const entries = readdirSync(pin, { recursive: true, withFileTypes: true }).map((entry) => ({ entry, path: join(entry.parentPath, entry.name) }));
    return entries.every(({ entry, path }) => !entry.isDirectory() || folders.has(relative(pin, path)))
      && [pin, ...entries.filter(({ entry }) => !entry.isSymbolicLink()).map(({ path }) => path)].every((path) => (lstatSync(path).mode & 0o222) === 0);
  } catch {
    return false;
  }
}

// Makes sure `pin` in `store` is an intact read-only copy of the commit's tree, and returns the refusal code where it is not.
// It never changes a pin that is already there, and deletes only the staging folder it made itself.
/** @param {string} home @param {string} commit @param {string} store @param {string} pin */
async function publishPin(home, commit, store, pin, existingOnly = false) {
  /** @type {string | undefined} */
  let staging;
  try {
    if (existingOnly) {
      if (!lstatSync(store).isDirectory() || !lstatSync(pin).isDirectory()) return 'pin-damaged';
    } else mkdirSync(store, { recursive: true });
    staging = mkdtempSync(join(store, `${commit}.staging-`));
    const folders = writeCommitTree(home, commit, staging);
    const { verifyWorkflowSnapshot } = await import(pathToFileURL(join(staging, 'scripts', 'lib', 'workflow-pin.mjs')).href);
    /** @param {string} dir */
    const verify = (dir) => verifyWorkflowSnapshot({ cwd: home, commit, dir });
    verify(staging);
    const problem = reviewedHomeProblem(home, commit);
    if (problem) return problem;
    if (existingOnly) return isIntactPin(pin, folders, verify) ? undefined : 'pin-damaged';
    setWritable(staging, false);
    // macOS renames only a folder that is itself writable, so the top one stays so until it is in place. A copy left
    // that way by a preparation that stopped is refused as damaged.
    chmodSync(staging, 0o700);
    try {
      mkdirSync(pin);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
      return isIntactPin(pin, folders, verify) ? undefined : 'pin-damaged';
    }
    // A rename replaces an empty folder, so it can only take the one just made. Where it fails, that folder stays.
    renameSync(staging, pin);
    chmodSync(pin, 0o500);
    return undefined;
  } catch {
    return 'pin-failed';
  } finally {
    if (staging !== undefined && lstatSync(staging, { throwIfNoEntry: false })) {
      setWritable(staging, true);
      rmSync(staging, { recursive: true });
    }
  }
}

/** @param {string} home @param {string} project @param {string} card @param {string} commit */
async function prepareFromPin(home, project, card, commit) {
  const refused = (/** @type {string} */ code) => ({ ready: false, code });
  const unsafe = secureHomeGit(home);
  if (unsafe) return refused(unsafe);
  // Run rather than looked for, because a program that is present may still not start.
  if (spawnSync('gh', ['--version'], { timeout: PROGRAM_TIMEOUT_MS }).status !== 0) return refused('github-cli');
  if (runGit(['-C', home, 'cat-file', '-e', `${commit}^{commit}`]).status !== 0) return refused('home-commit');
  const store = join(home, '.git', 'fabraik-workflow');
  if (lstatSync(store, { throwIfNoEntry: false })?.isDirectory() === false) return refused('pin-damaged');
  const pin = join(store, commit);
  const problem = await publishPin(home, commit, store, pin);
  if (problem) return refused(problem);
  const { prepareWorkerJob } = await import(pathToFileURL(join(pin, 'scripts', 'lib', 'worker-preparation.mjs')).href);
  return prepareWorkerJob({ home, pin, project, card, commit });
}

/**
 * Prepares `card` of `project` on this worker from a verified copy of `commit`, never from the live Home's files, and prints
 * one JSON line: `request` and the verdict, ready or a refusal code. An exception's text may hold a credential, so it is
 * reported as `internal` alone.
 * @param {string} request
 * @param {string} home
 * @param {string} project
 * @param {string} card
 * @param {string} commit
 */
export async function reportPreparation(request, home, project, card, commit) {
  let verdict;
  try {
    verdict = await prepareFromPin(home, project, card, commit);
  } catch {
    verdict = { ready: false, code: 'internal' };
  }
  process.stdout.write(`${JSON.stringify({ request, ...verdict })}\n`);
}

// Retirement verifies the existing launch pin from a fresh staging copy. It never installs or repairs one.
export async function reportRetirement(request, home, project, card, commit, expected) {
  let verdict;
  try {
    const store = join(home, '.git', 'fabraik-workflow');
    const pin = join(store, commit);
    const problem = secureHomeGit(home) ?? await publishPin(home, commit, store, pin, true);
    if (problem) verdict = { retired: false, code: problem };
    else {
      const { retireWorkerJob } = await import(pathToFileURL(join(pin, 'scripts', 'lib', 'worker-preparation.mjs')).href);
      verdict = await retireWorkerJob({ home, pin, project, card, commit, expected: JSON.parse(expected) });
    }
  } catch {
    verdict = { retired: false, code: 'internal' };
  }
  process.stdout.write(`${JSON.stringify({ request, ...verdict })}\n`);
}
