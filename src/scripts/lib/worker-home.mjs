// worker-home.mjs — makes Git safe in a process that works from a worker's Home, fetches `main` into that Home or a clone,
// judges the Home, and builds the read-only copy of the reviewed commit that worker preparation and retirement run from.
//
// It imports only `node:` modules, so it can be sent whole to a worker.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// The only folders a program is taken from, in the order Git is looked for.
const PROGRAM_FOLDERS = ['/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'];
const PROGRAM_TIMEOUT_MS = 60_000;
// Two fetches and the rest of a preparation must fit in the 90 seconds the Coordinator gives the worker.
const FETCH_TIMEOUT_MS = 25_000;
const FETCHED_MAIN = 'refs/remotes/origin/main';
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

// The files that decide what a Home's sessions may do and which code they run, and the attribute and ignore files that decide how Git writes
// those out and which changes its status shows; one in a deeper compared folder is compared with that folder. Any other file, such as a wiki
// page, may differ between two reviewed commits.
const COMPARED_FOLDERS = ['scripts', '.claude/hooks', '.claude/agents', '.codex/hooks', '.codex/rules', '.codex/agents', '.agents/plugins', '.githooks'];
const COMPARED_FILES = ['.claude/settings.json', '.claude/settings.local.json', '.codex/hooks.json', '.codex/config.toml', '.agents/home-projects.json',
  '.agents/factory-settings.json', ...['', '.claude/', '.codex/', '.agents/'].flatMap((folder) => [`${folder}.gitattributes`, `${folder}.gitignore`])];
const COMPARED_PATHS = [...COMPARED_FOLDERS, ...COMPARED_FILES];
// What a save of a Codex seat changes, in the Home's settings and in the seat's own file.
const SEAT_SETTINGS = ['model', 'model_reasoning_effort'];

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// The Home settings in `bytes` without the Codex seats' model and effort, or a throw where they are not exact JSON text.
/** @param {Buffer} bytes */
function settingsBesideSeats(bytes) {
  const text = bytes.toString('utf8');
  // Decoding turns every invalid byte into this character, which would hide a difference.
  if (text.includes('\ufffd')) throw new Error('the settings may not be valid UTF-8');
  const settings = JSON.parse(text);
  // A save that removes the last override can leave its empty holders behind.
  const dropEmpty = (/** @type {unknown} */ holder, /** @type {string} */ key) => {
    if (isRecord(holder) && isRecord(holder[key]) && Object.keys(holder[key]).length === 0) delete holder[key];
  };
  const codex = settings.seats?.codex;
  for (const [name, seat] of Object.entries(isRecord(codex) ? codex : {})) {
    if (isRecord(seat)) for (const setting of SEAT_SETTINGS) if (typeof seat[setting] === 'string') delete seat[setting];
    dropEmpty(codex, name);
  }
  dropEmpty(settings.seats, 'codex');
  dropEmpty(settings, 'seats');
  return settings;
}

// The lines of a Codex seat file with its model and effort values taken out, or a throw where they are not in the form a save writes. The
// rules are those of settingsBlock and lineForm in seat-settings.mjs, repeated because this module imports only `node:` modules.
/** @param {Buffer} bytes */
function seatLinesBesideSettings(bytes) {
  // One byte per character, so that bytes which are not valid UTF-8 still differ.
  const lines = bytes.toString('latin1').split('\n');
  const charter = lines.findIndex((line) => line.startsWith('developer_instructions'));
  if (charter === -1) throw new Error('the seat file has no developer_instructions');
  for (const name of SEAT_SETTINGS) {
    const mention = new RegExp(`^${name}\\s*=`);
    const mentions = [...lines.slice(0, charter).keys()].filter((at) => mention.test(lines[at]));
    if (mentions.length > 1) throw new Error('the seat file sets one setting twice');
    for (const at of mentions) {
      if (!new RegExp(`^${name} = "[A-Za-z0-9][\\w.-]*"$`).test(lines[at])) throw new Error('the seat file sets a setting in another form');
      lines[at] = name;
    }
  }
  return lines;
}

// Whether the compared files of both commits are regular files, whole in the Home's own store and equal but for the Codex seats' model and
// effort, and each `.claude/settings.json` is a JSON object, as contractChanges in workflow-pin.mjs needs.
/** @param {string} home @param {string} commit @param {string} head */
function hasEqualGuards(home, commit, head) {
  try {
    const [named, held] = [commit, head].map((id) => treeEntries(home, id, COMPARED_PATHS));
    const entries = [...named, ...held];
    if (!entries.every(({ mode }) => FILE_MODES.has(mode))) return false;
    // Git lists a folder at a compared file's path as the files inside it, which pass the rule above.
    if (entries.some(({ path }) => COMPARED_FILES.some((file) => path.startsWith(`${file}/`)))) return false;
    // Read even where both commits are one, since Git's status does not show a missing or damaged object.
    const blobs = readBlobs(home, entries.map(({ object }) => object));
    const isJsonObject = (/** @type {string} */ id) => isRecord(JSON.parse(String(blobs.get(id))));
    if (!entries.every(({ object, path }) => path !== '.claude/settings.json' || isJsonObject(object))) return false;
    const heldAt = new Map(held.map((entry) => [entry.path, entry]));
    return named.length === held.length && named.every(({ mode, object, path }) => {
      const other = heldAt.get(path);
      if (other?.mode !== mode) return false;
      if (other.object === object) return true;
      const beside = path === '.agents/factory-settings.json' ? settingsBesideSeats
        : path.startsWith('.codex/agents/') ? seatLinesBesideSettings : undefined;
      if (!beside) return false;
      const [one, two] = [object, other.object].map((id) => beside(/** @type {Buffer} */ (blobs.get(id))));
      return isDeepStrictEqual(one, two);
    });
  } catch {
    return false;
  }
}

/**
 * Judges whether `home` can stand for the reviewed `commit`: on `main`, at `head` where given, with both commits on its fetched
 * `origin/main`, equal compared files, no change, no index flag that could hide one and no submodule. `code` is null where it can, and
 * `head` is the commit it is at, or null where it is not on `main`. It only reads. Call it only after secureHomeGit(home) passed.
 * @param {string} home
 * @param {string} commit
 * @param {string} [head]
 * @returns {{ code: 'home-commit' | 'home-differs' | 'home-changed' | null, head: string | null }}
 */
export function judgeReviewedHome(home, commit, head) {
  const { status, stdout } = runGit(['-C', home, 'rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
  const [at, branch] = stdout.split('\n');
  if (status !== 0 || branch !== 'refs/heads/main') return { code: 'home-commit', head: null };
  const isFetched = (/** @type {string} */ id) => runGit(['-C', home, 'merge-base', '--is-ancestor', id, FETCHED_MAIN]).status === 0;
  if ((head !== undefined && at !== head) || ![commit, at].every(isFetched)) return { code: 'home-commit', head: at };
  if (!hasEqualGuards(home, commit, at)) return { code: 'home-differs', head: at };
  // Last, so that a file changed while the rest was read is still caught.
  return { code: isUnchanged(home) ? null : 'home-changed', head: at };
}

/** @param {string} home */
function isUnchanged(home) {
  const env = workerGitEnvironment(home);
  if (!env) return false;
  const state = runGit(['-C', home, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=dirty'], env);
  if (state.status !== 0 || state.stdout !== '') return false;
  // Status reports no edit to an entry marked assume-unchanged, a lower-case tag here, or skip-worktree, tag S, and the run above none
  // inside a submodule, mode 160000.
  const index = runGit(['-C', home, 'ls-files', '-v', '--stage', '-z'], env);
  return index.status === 0 && index.stdout.split('\0').every((entry) => entry === '' || (entry.startsWith('H ') && !entry.startsWith('H 160000 ')));
}

// The names of the settings in force in `folder` that match `pattern`, or undefined where they cannot be read.
/** @param {string} folder @param {RegExp} pattern @param {NodeJS.ProcessEnv} [env] */
function settingNames(folder, pattern, env) {
  // Every name is listed and matched here, because Git's own match leaves out a name that is not valid text in the locale.
  const { status, stdout } = runGit(['-C', folder, 'config', '--list', '--name-only', '-z'], env);
  if (status !== 0) return undefined;
  const names = stdout.split('\0').filter((name) => pattern.test(name));
  // Decoding turns every invalid byte into this character, so an override would name another setting.
  return names.some((name) => name.includes('\ufffd')) ? undefined : names;
}

// The settings that turn off every hook in force in `folder`, its hook files and its configured hook commands, or undefined where those
// commands cannot be read. A setting can apply to one Git folder alone, so `env` names the same one as the runs these settings are for.
/** @param {string} folder @param {NodeJS.ProcessEnv} [env] */
function hookOverrides(folder, env) {
  const commands = settingNames(folder, /^hook\..*\.command$/s, env);
  return commands && [['core.hooksPath', '/dev/null'], ...commands.map((name) => [name.replace(/command$/, 'enabled'), 'false'])];
}

// This process's environment with the settings `overrides` above those of every configuration file.
/** @param {string[][]} overrides @returns {NodeJS.ProcessEnv} */
const overridingEnvironment = (overrides) => ({
  ...process.env,
  GIT_CONFIG_COUNT: String(overrides.length),
  ...Object.fromEntries(overrides.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
});

// Git commands that inspect, update or remove a checkout must run no hook, file monitor or filter from the project.
export function workerGitEnvironment(home) {
  const hooks = hookOverrides(home);
  // Filters are overridden rather than refused, because Git Large File Storage installs one for the whole account even where no
  // file uses it.
  const filters = settingNames(home, /^filter\..*\.(clean|process)$/s);
  return hooks && filters && overridingEnvironment([['core.fsmonitor', 'false'], ...hooks, ...filters.map((name) => [name, ''])]);
}

// Whether the checkout `folder` keeps its objects, refs and their logs in its own Git folder: none of the four forms that lead a write or a
// read elsewhere, a symbolic link, an alternates file, or a ref-storage setting. It throws where a folder cannot be read.
/** @param {string} folder */
function hasOwnStorage(folder) {
  const store = join(folder, '.git');
  if (!lstatSync(join(store, 'objects')).isDirectory() || lstatSync(join(store, 'objects', 'info', 'alternates'), { throwIfNoEntry: false })) return false;
  const holdsLink = (/** @type {string} */ path) => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    return stat?.isSymbolicLink() || (stat?.isDirectory() && readdirSync(path, { recursive: true, withFileTypes: true }).some((entry) => entry.isSymbolicLink()));
  };
  if (['packed-refs', 'objects', 'refs', 'logs'].some((name) => holdsLink(join(store, name)))) return false;
  // Exit 1 means the setting is not there.
  return runGit(['-C', folder, 'config', '--get', 'extensions.refStorage']).status === 1;
}

/**
 * Fetches `main` of `address` into the checkout `folder` and returns its commit, or undefined where the storage leads elsewhere or any step
 * fails. It writes only new objects, `refs/remotes/origin/main` and that ref's log, and nothing where the commit has not moved. The fetch runs
 * in an empty Git folder of its own, so no address, program or other setting of `folder` acts on it, and no hook runs at any level.
 * @param {string} folder
 * @param {string} address
 * @returns {string | undefined}
 */
export function fetchMain(folder, address) {
  const read = (/** @type {string[]} */ args, /** @type {NodeJS.ProcessEnv} */ env) => {
    const { status, stdout } = runGit(args, env);
    if (status !== 0) throw new Error('a Git run of the fetch failed');
    return stdout.trimEnd();
  };
  try {
    const env = hasOwnStorage(folder) ? workerGitEnvironment(folder) : undefined;
    if (!env) return undefined;
    // Empty where the ref does not exist, which update-ref below then requires.
    const tracked = read(['-C', folder, 'for-each-ref', '--format=%(objectname)', FETCHED_MAIN], env);
    const apart = mkdtempSync(join(tmpdir(), 'fabraik-fetch-'));
    try {
      // `git init` itself can run a hook, and the hooks in force in the folder cannot be listed before it is a repository, so this run reads no
      // system or account configuration.
      read(['-C', apart, 'init', '--quiet', '--bare', '--template=', '--object-format=sha1'],
        { ...overridingEnvironment([['core.hooksPath', '/dev/null']]), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
      const within = { GIT_DIR: apart, GIT_OBJECT_DIRECTORY: join(folder, '.git', 'objects'), GIT_TERMINAL_PROMPT: '0' };
      // Listed from the current folder, as the runs below start there. GIT_DIR also serves an account whose safe.bareRepository is `explicit`.
      const hooks = hookOverrides('.', { ...process.env, ...within });
      if (!hooks) return undefined;
      const into = { ...overridingEnvironment(hooks), ...within };
      // Named here so that only objects the checkout lacks travel.
      if (tracked) read(['update-ref', 'refs/fabraik/tracked', tracked], into);
      // Git's text may hold a credential, so it goes nowhere.
      const { status } = spawnSync('git', ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--no-recurse-submodules',
        address, '+refs/heads/main:refs/fabraik/fetched'], { env: into, stdio: 'ignore', timeout: FETCH_TIMEOUT_MS });
      if (status !== 0) return undefined;
      const fetched = read(['rev-parse', '--verify', 'refs/fabraik/fetched^{commit}'], into);
      if (fetched !== tracked) read(['-C', folder, 'update-ref', '--no-deref', FETCHED_MAIN, fetched, tracked], env);
      return fetched;
    } finally {
      rmSync(apart, { recursive: true, force: true });
    }
  } catch {
    return undefined;
  }
}

// The entries of the commit's tree, or only those at or below `paths` where any are given.
/** @param {string} home @param {string} commit @param {string[]} [paths] */
function treeEntries(home, commit, paths = []) {
  const listing = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(gitBytes(['-C', home, 'ls-tree', '--full-tree', '-r', '-z', commit, '--', ...paths]));
  return listing.split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, , object] = line.slice(0, tab).split(' ');
    return { mode, object, path: line.slice(tab + 1) };
  });
}

// The bytes of each blob in `objects` by its ID, or a throw where one is missing, is no blob or does not hash to its ID.
/** @param {string} home @param {string[]} objects */
function readBlobs(home, objects) {
  const wanted = [...new Set(objects)];
  const output = gitBytes(['-C', home, 'cat-file', '--batch'], wanted.map((object) => `${object}\n`).join(''));
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  let at = 0;
  for (const object of wanted) {
    // Each record is `<id> blob <size>`, the content and one closing newline. A missing object has no size.
    const start = output.indexOf('\n', at) + 1;
    const [, type, size] = output.toString('utf8', at, start).split(' ');
    const end = start + Number(size);
    const bytes = output.subarray(start, end);
    const hash = createHash(object.length === 64 ? 'sha256' : 'sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (type !== 'blob' || hash !== object) throw new Error('a blob does not match its ID');
    blobs.set(object, bytes);
    at = end + 1;
  }
  return blobs;
}

// Writes the commit's tree into the empty folder `into` from Git's objects alone, and returns the folders it implies.
/** @param {string} home @param {string} commit @param {string} into */
function writeCommitTree(home, commit, into) {
  const tree = treeEntries(home, commit);
  for (const { mode, path } of tree) {
    // Any other mode is a gitlink, whose content this repository does not hold.
    if (mode !== LINK_MODE && !FILE_MODES.has(mode)) throw new Error('the tree holds an entry that is neither a file nor a link');
    if (UNSAFE_PATH.test(path)) throw new Error('the tree holds an unsafe path');
  }
  // Links are made last, so no file is ever written through one.
  tree.sort((a, b) => Number(a.mode === LINK_MODE) - Number(b.mode === LINK_MODE));
  /** @type {Set<string>} */
  const folders = new Set();
  for (const { path } of tree) {
    for (let folder = dirname(path); folder !== '.'; folder = dirname(folder)) folders.add(folder);
  }
  for (const folder of folders) mkdirSync(join(into, folder), { recursive: true });

  const blobs = readBlobs(home, tree.map(({ object }) => object));
  for (const { mode, object, path } of tree) {
    const bytes = /** @type {Buffer} */ (blobs.get(object));
    if (mode === LINK_MODE) symlinkSync(bytes, join(into, path));
    else writeFileSync(join(into, path), bytes, { flag: 'wx', mode: FILE_MODES.get(mode) });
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
// It never changes a pin that is already there, and deletes only the staging folder it made itself. Where `head` is given, as for a
// retirement, the Home must be at exactly that commit and the pin must already be there.
/** @param {string} home @param {string} commit @param {string} store @param {string} pin @param {string} [head] */
async function publishPin(home, commit, store, pin, head) {
  /** @type {string | undefined} */
  let staging;
  try {
    if (head !== undefined) {
      if (!lstatSync(store).isDirectory() || !lstatSync(pin).isDirectory()) return 'pin-damaged';
    } else mkdirSync(store, { recursive: true });
    staging = mkdtempSync(join(store, `${commit}.staging-`));
    const folders = writeCommitTree(home, commit, staging);
    const { verifyWorkflowSnapshot } = await import(pathToFileURL(join(staging, 'scripts', 'lib', 'workflow-pin.mjs')).href);
    /** @param {string} dir */
    const verify = (dir) => verifyWorkflowSnapshot({ cwd: home, commit, dir });
    verify(staging);
    const { code } = judgeReviewedHome(home, commit, head);
    if (code) return code;
    if (head !== undefined) return isIntactPin(pin, folders, verify) ? undefined : 'pin-damaged';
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

/** @param {string} address @param {string} home @param {string} project @param {string} card @param {string} commit */
async function prepareFromPin(address, home, project, card, commit) {
  const refused = (/** @type {string} */ code) => ({ ready: false, code });
  const unsafe = secureHomeGit(home);
  if (unsafe) return refused(unsafe);
  // Run rather than looked for, because a program that is present may still not start.
  if (spawnSync('gh', ['--version'], { timeout: PROGRAM_TIMEOUT_MS }).status !== 0) return refused('github-cli');
  // Before the reviewed commit is looked for, so that a Home behind its remote gains it.
  if (fetchMain(home, address) === undefined) return refused('home-fetch');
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
 * one JSON line: `request` and the verdict, ready or a refusal code. The Home's `main` is fetched from `address`, the Coordinator's own,
 * never from one the Home names. An exception's text may hold a credential, so it is reported as `internal` alone.
 * @param {string} request
 * @param {string} address
 * @param {string} home
 * @param {string} project
 * @param {string} card
 * @param {string} commit
 */
export async function reportPreparation(request, address, home, project, card, commit) {
  let verdict;
  try {
    verdict = await prepareFromPin(address, home, project, card, commit);
  } catch {
    verdict = { ready: false, code: 'internal' };
  }
  process.stdout.write(`${JSON.stringify({ request, ...verdict })}\n`);
}

/**
 * Judges this worker's Home against the reviewed `commit` and prints one JSON line: `request`, the `code` of judgeReviewedHome or
 * secureHomeGit, null where the Home is sound, and its `head`. An exception is reported as `internal` alone, as above.
 * @param {string} request
 * @param {string} home
 * @param {string} commit
 */
export function reportHome(request, home, commit) {
  /** @type {{ code: string | null, head: string | null }} */
  let verdict;
  try {
    const unsafe = secureHomeGit(home);
    verdict = unsafe ? { code: unsafe, head: null } : judgeReviewedHome(home, commit);
  } catch {
    verdict = { code: 'internal', head: null };
  }
  process.stdout.write(`${JSON.stringify({ request, ...verdict })}\n`);
}

/**
 * Retires the job launched from `commit` and prints one JSON line: `request` and the verdict. It verifies the existing launch pin from a
 * fresh staging copy, never installs or repairs one, and refuses unless the Home is at exactly `head`, the commit the Coordinator confirmed.
 * @param {string} request
 * @param {string} home
 * @param {string} project
 * @param {string} card
 * @param {string} commit
 * @param {string} head
 * @param {string} expected
 */
export async function reportRetirement(request, home, project, card, commit, head, expected) {
  let verdict;
  try {
    const store = join(home, '.git', 'fabraik-workflow');
    const pin = join(store, commit);
    const problem = secureHomeGit(home) ?? await publishPin(home, commit, store, pin, head);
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
