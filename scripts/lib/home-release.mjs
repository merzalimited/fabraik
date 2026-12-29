// home-release.mjs — a Home's lock selects an attested release or canonical Git. A release cache is keyed by
// the asset digest and holds read-only files. Both release lock and cache are judged against what loadRelease attests.
//   parseLock(bytes): the lock record, or throws `lock <field> <cause>`.
//   renderLock(record): the lock's bytes for a record, in its fixed key order.
//   lockProblem(lock, release): the first lock field that differs from the release, as a sentence, or null.
//   cacheRoot(env, platform, home): the folder every release cache folder sits in, or throws naming why there is none.
//   cacheParentProblem(root): why the folders holding the cache root cannot be used, as a sentence, or null.
//   buildCache({ release, root, platform }): publishes the release's cache folder under `root` atomically, or reuses
//     one already there that verifies; returns { folder, built }, `built` saying whether this run published it.
//   verifyCache({ release, folder, platform }): every way `folder` differs from the release, as { path, cause }[];
//     what it cannot read is a finding, never a throw.
//   localReadEnv(env): `env` for a Git read of a Home: no replacement view, no lazy fetch, and every pathspec literal.
//   gitRunFailure(run): the cause of a Git run that could not be spawned or was ended by a signal, or null.
//   requireNoFetch(env): throws where Git cannot be run, or is older than 2.45 and so cannot refuse a lazy fetch.
//   unbornHead(git): whether HEAD is a symbolic ref to a branch Git's own existence check finds absent, read through
//     `git`, a runner for one Git command in the Home; a symbolic ref outside refs/heads/ is no branch; needs Git 2.43
//     or later, which the floor guarantees; a read Git cannot make answers false.
//   committedLockState(root, env, lock): 'untracked' where HEAD is unborn or commits no lock, 'irregular' where it
//     commits the lock as other than a regular file, else 'differs' or 'same' as its record compares with `lock`; reads
//     only local objects, with no replacement view, and throws where HEAD names no commit or Git cannot read them.
// Read-only only catches accidents; integrity rests on verifyCache against the attested release. Known limits:
// Windows folders cannot be made read-only, and Windows keeps no executable bit, so neither is judged there.

import { spawnSync } from 'node:child_process';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { TextDecoder, isDeepStrictEqual } from 'node:util';
import { quote, receiptProblem, requireReleaseRepository } from './fabraik-release.mjs';
import { isRecord, kindOf } from '../../src/scripts/lib/runtimes.mjs';

export const LOCK_PATH = '.agents/fabraik-lock.json';
const LOCK_LIMIT = 4096;
const RELEASE_FIELDS = ['canonical', 'tag', 'commit', 'id', 'assetId', 'digest'];
const COMMIT = /^[0-9a-f]{40}$/;
const CACHE_PATH = 'fabraik/releases';
// A rename that fails for one of these found the final folder name already taken.
const TAKEN = ['EEXIST', 'ENOTEMPTY', 'EPERM', 'ENOTDIR'];

const lockError = (field, cause) => new Error(`lock ${field} ${cause}`);

/** @param {Buffer} bytes */
export function parseLock(bytes) {
  if (bytes.length > LOCK_LIMIT) throw new Error(`lock is larger than ${LOCK_LIMIT} bytes`);
  let record;
  try {
    record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('lock is not UTF-8 JSON');
  }
  if (!isRecord(record)) throw new Error('lock must hold one JSON object');
  const { version, mode = 'release', canonical, tag, commit, id, assetId, digest } = record;
  if (version !== 1 && version !== 2) throw lockError('version', 'must be 1 or 2');
  if (mode !== 'release' && mode !== 'git') throw lockError('mode', 'must be release or git');
  const keys = mode === 'git' ? ['version', 'canonical'] : ['version', ...RELEASE_FIELDS];
  if (version === 2 && Object.hasOwn(record, 'mode')) keys.push('mode');
  const unknown = Object.keys(record).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw new Error(`lock has an unknown key ${quote(unknown)}`);
  const absent = keys.find((key) => !Object.hasOwn(record, key));
  if (absent !== undefined) throw new Error(`lock lacks the key ${quote(absent)}`);
  if (mode === 'git') {
    if (canonical !== 'merzalimited/fabraik') throw lockError('canonical', 'must be merzalimited/fabraik in Git mode');
    return { version, mode, canonical };
  }
  try {
    requireReleaseRepository(canonical);
  } catch {
    throw lockError('canonical', 'must name a supported canonical release repository');
  }
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw lockError('commit', 'must be 40 lowercase hex digits');
  const problem = receiptProblem({ tag, id, assetId, digest });
  if (problem !== null) throw lockError(problem.field, problem.cause);
  return { version, ...(version === 2 ? { mode } : {}), canonical, tag, commit, id, assetId, digest };
}

export function renderLock(record) {
  const { version = 1, mode, canonical, tag, commit, id, assetId, digest } = record;
  return `${JSON.stringify({ version, mode, canonical, tag, commit, id, assetId, digest }, null, 2)}\n`;
}

export function lockProblem(lock, release) {
  if (lock.mode === 'git') return 'a Git lock does not select a release';
  const expected = { canonical: release.manifest.canonical, commit: release.commit, ...release.metadata };
  const field = RELEASE_FIELDS.find((key) => lock[key] !== expected[key]);
  return field === undefined ? null : `lock ${field} differs from the canonical release (${lock[field]}, release ${expected[field]})`;
}

const READ_VARIABLES = ['GIT_NO_REPLACE_OBJECTS', 'GIT_NO_LAZY_FETCH', 'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];

// A pathspec preference the caller set would make Git read the lock path as a pattern, or reject it. Windows reads
// variable names in any case, so every spelling is removed, on every platform, before the three are set.
/** @param {Record<string, string | undefined>} env */
export function localReadEnv(env) {
  const kept = Object.entries(env).filter(([name]) => !READ_VARIABLES.includes(name.toUpperCase()));
  return { ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' };
}

// The error code, or the signal, of a Git run that could not be spawned or was ended by a signal; null for any run
// that ended with an exit status.
/** @param {{ error?: Error, status: number | null, signal: string | null }} run */
export function gitRunFailure(run) {
  if (run.error === undefined && run.status !== null) return null;
  return String(/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.signal);
}

// A Git older than 2.45 rejects --no-lazy-fetch and ignores GIT_NO_LAZY_FETCH, so it cannot refuse a lazy fetch, and a
// read of a missing object could fetch it. Such a Git is refused before any read of a Home.
/** @param {Record<string, string | undefined>} env */
export function requireNoFetch(env) {
  const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { env });
  if (probe.status === 0) return;
  const cause = gitRunFailure(probe);
  if (cause !== null) throw new Error(`Git could not be run (${cause})`);
  throw new Error('Git 2.45 or later is needed to read a Home without fetching');
}

// Git's output naming a ref or a path, without the line ending Git adds; any other trailing character is the name's.
// Bytes that do not survive a UTF-8 round trip name nothing this code can pass back to Git, so they yield null.
/** @param {import('node:child_process').SpawnSyncReturns<Buffer>} run */
const named = (run) => {
  const bytes = run.stdout.subarray(0, run.stdout.at(-1) === 0x0a ? -1 : run.stdout.length);
  const name = bytes.toString();
  return Buffer.from(name).equals(bytes) ? name : null;
};

// HEAD is unborn where it is a symbolic ref, named in UTF-8, to a branch the ref store does not list. Git's own
// existence check decides: `show-ref --exists` exits 2 only where the branch is absent. It needs Git 2.43 or later,
// which the 2.45 floor guarantees.
/** @param {(args: string[]) => import('node:child_process').SpawnSyncReturns<Buffer>} git */
export function unbornHead(git) {
  const target = git(['symbolic-ref', '-q', 'HEAD']);
  if (target.status !== 0) return false;
  const ref = named(target);
  if (ref === null || !ref.startsWith('refs/heads/')) return false;
  const listed = git(['for-each-ref', '--format=%(refname)', ref]);
  if (listed.status !== 0 || listed.stdout.length > 0) return false;
  return git(['show-ref', '--exists', ref]).status === 2;
}

// Records, not bytes: a checkout that converts line endings changes the bytes, not the lock. The lock is found by its
// entry in HEAD's tree, so a missing tree throws instead of reading as untracked, and its mode shows a symlink.
/** @param {string} root @param {Record<string, string | undefined>} env @param {Record<string, unknown>} lock */
export function committedLockState(root, env, lock) {
  const read = localReadEnv(env);
  requireNoFetch(read);
  /** @param {string[]} args */
  const git = (args) => spawnSync('git', ['-C', root, ...args], { env: read });
  const failure = (run) => new Error(`Git could not read the lock committed at HEAD (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.toString().trim().split('\n')[0] || `exit ${run.status}`)})`);
  const head = git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (head.status === 1 && head.error === undefined) {
    if (unbornHead(git)) return 'untracked';
    throw new Error('HEAD does not resolve to a commit');
  }
  if (head.status !== 0) throw failure(head);
  const entry = git(['ls-tree', '-z', head.stdout.toString().trim(), '--', LOCK_PATH]);
  if (entry.status !== 0) throw failure(entry);
  const listed = entry.stdout.toString();
  if (listed === '') return 'untracked';
  // `<mode> SP <type> SP <object> TAB <path>`
  const [mode, , oid] = listed.slice(0, listed.indexOf('\t')).split(' ');
  if (mode !== '100644' && mode !== '100755') return 'irregular';
  const blob = git(['cat-file', 'blob', oid]);
  if (blob.status !== 0) throw failure(blob);
  let committed;
  try {
    committed = parseLock(blob.stdout);
  } catch {
    return 'differs';
  }
  return isDeepStrictEqual(committed, lock) ? 'same' : 'differs';
}

// The platform rule of cacheRoot in static-checks.mjs, under another folder.
// static-checks.mjs and job-evidence.mjs (releaseFolder) each keep their own copy: the first because its wire fixture
// copies only its own modules, the second because it is a shared file and adopters do not receive this one.
/** @param {Record<string, string | undefined>} env @param {string} platform @param {string} home */
export function cacheRoot(env, platform, home) {
  let base;
  if (platform === 'win32') {
    if (!env.LOCALAPPDATA) throw new Error('LOCALAPPDATA is not set, so the release cache has no home');
    base = env.LOCALAPPDATA;
  } else {
    base = platform === 'darwin' ? join(home, 'Library', 'Caches') : env.XDG_CACHE_HOME || join(home, '.cache');
  }
  if (!isAbsolute(base)) throw new Error(`the release cache base ${quote(base)} is not an absolute path`);
  return join(base, ...CACHE_PATH.split('/'));
}

// Every folder a release file sits in, relative to the cache folder, parents before children.
function releaseFolders(release) {
  const folders = new Set();
  for (const { path } of release.manifest.entries) {
    const parts = path.split('/');
    for (let at = 1; at < parts.length; at += 1) folders.add(parts.slice(0, at).join('/'));
  }
  return [...folders].sort();
}

const readCause = (error) => `cannot be read (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message})`;

export function verifyCache({ release, folder, platform }) {
  let top;
  try {
    top = lstatSync(folder, { throwIfNoEntry: false });
  } catch (error) {
    return [{ path: '.', cause: readCause(error) }];
  }
  if (top?.isSymbolicLink()) return [{ path: '.', cause: 'a link, not a folder' }];
  if (top === undefined || !top.isDirectory()) return [{ path: '.', cause: top === undefined ? 'missing' : 'not a folder' }];
  const posix = platform !== 'win32';
  const entries = new Map(release.manifest.entries.map((entry) => [entry.path, entry]));
  const folders = new Set(releaseFolders(release));
  /** @type {{ path: string, cause: string }[]} */
  const findings = [];
  const seen = new Set();
  // Folders whose contents could not be listed: their entries are unread, not missing.
  const unread = [];
  const judgeFile = (path, full, stat) => {
    if (!stat.isFile()) return findings.push({ path, cause: 'not a regular file' });
    try {
      if (!readFileSync(full).equals(release.files.get(path))) findings.push({ path, cause: 'bytes differ from the release' });
    } catch (error) {
      findings.push({ path, cause: readCause(error) });
    }
    if (stat.mode & 0o222) findings.push({ path, cause: 'writable' });
    if (posix && (stat.mode & 0o111) !== (entries.get(path).executable ? 0o111 : 0)) findings.push({ path, cause: 'executable bit differs' });
  };
  // `stat` is the folder's own, read without following a link.
  const walk = (path, full, stat) => {
    if (posix && stat.mode & 0o222) findings.push({ path, cause: 'folder writable' });
    let names;
    try {
      names = readdirSync(full, { encoding: 'buffer' }).map((bytes) => ({ bytes, name: bytes.toString() })).sort((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
    } catch (error) {
      findings.push({ path, cause: readCause(error) });
      unread.push(path);
      return;
    }
    for (const { bytes, name } of names) {
      const child = path === '.' ? name : `${path}/${name}`;
      // Bytes that do not survive a UTF-8 round trip cannot be matched to a release path, so the entry is not judged.
      if (!Buffer.from(name).equals(bytes)) {
        findings.push({ path: child, cause: 'name is not UTF-8' });
        continue;
      }
      const childFull = join(full, name);
      const isFolder = folders.has(child);
      if (!isFolder && !entries.has(child)) {
        findings.push({ path: child, cause: 'not in the release' });
        continue;
      }
      let childStat;
      try {
        childStat = lstatSync(childFull);
      } catch (error) {
        findings.push({ path: child, cause: readCause(error) });
        if (isFolder) unread.push(child);
        else seen.add(child);
        continue;
      }
      if (!isFolder) {
        seen.add(child);
        judgeFile(child, childFull, childStat);
      } else if (childStat.isDirectory()) walk(child, childFull, childStat);
      else findings.push({ path: child, cause: 'not a folder' });
    }
  };
  walk('.', folder, top);
  for (const path of entries.keys()) {
    if (!seen.has(path) && !unread.some((under) => under === '.' || path.startsWith(`${under}/`))) findings.push({ path, cause: 'missing' });
  }
  return findings;
}

// Gives every folder and file beneath `root` its write bit back, following no link, so the tree can be removed.
function makeWritable(root) {
  const stat = lstatSync(root, { throwIfNoEntry: false });
  if (stat === undefined || stat.isSymbolicLink()) return;
  if (!stat.isDirectory()) {
    chmodSync(root, 0o644);
    return;
  }
  chmodSync(root, 0o755);
  for (const name of readdirSync(root)) makeWritable(join(root, name));
}

function discard(staging) {
  try {
    makeWritable(staging);
    rmSync(staging, { recursive: true, force: true });
  } catch (error) {
    throw new Error(`the staging folder ${staging} could not be removed (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message}); make it writable and remove it`);
  }
}

const describe = ({ path, cause }) => `${path} ${cause}`;

// `root` is the cache root; its parent `fabraik` and `root` itself must each be absent or a real folder.
export function cacheParentProblem(root) {
  for (const folder of [dirname(root), root]) {
    let stat;
    try {
      stat = lstatSync(folder, { throwIfNoEntry: false });
    } catch (error) {
      return `${quote(folder)} cannot be read (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message}); restore read access to it`;
    }
    if (stat === undefined) return null;
    if (!stat.isDirectory()) return `${quote(folder)} is ${kindOf(stat)}, not a folder; replace it with a real folder, removing nothing through it`;
  }
  return null;
}

export function buildCache({ release, root, platform }) {
  const name = release.metadata.digest.replace(':', '-');
  const folder = join(root, name);
  // Refuses a link or a file at `fabraik` or `fabraik/releases`; the base itself is the user's own folder.
  const parentProblem = cacheParentProblem(root);
  if (parentProblem !== null) throw new Error(parentProblem);
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, '.staging-'));
  try {
    for (const { path, executable } of release.manifest.entries) {
      const file = join(staging, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, release.files.get(path), { flag: 'wx' });
      chmodSync(file, executable ? 0o555 : 0o444);
    }
    // Children before parents, then the top, so the staged tree is in its final state before it is verified.
    for (const path of releaseFolders(release).reverse()) chmodSync(join(staging, path), 0o555);
    chmodSync(staging, 0o555);
    const problems = verifyCache({ release, folder: staging, platform });
    if (problems.length > 0) throw new Error(`the staged cache does not verify (${describe(problems[0])})`);
  } catch (error) {
    discard(staging);
    throw error;
  }
  try {
    renameSync(staging, folder);
    return { folder, built: true };
  } catch (error) {
    discard(staging);
    const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? '';
    // macOS answers a rename over an existing read-only folder with EACCES; with nothing there it is a real denial.
    const taken = TAKEN.includes(code) || (code === 'EACCES' && lstatSync(folder, { throwIfNoEntry: false }) !== undefined);
    if (!taken) throw error;
  }
  const problems = verifyCache({ release, folder, platform });
  if (problems[0]?.cause === 'missing' && problems[0].path === '.') {
    throw new Error(`the cache folder ${folder} changed during the update; run again`);
  }
  if (problems[0]?.cause === 'a link, not a folder') {
    throw new Error(`the cache folder ${folder} is a link; remove the link itself, removing nothing through it, and run again`);
  }
  if (problems.length > 0) {
    throw new Error(`the cache folder ${folder} is already taken and does not verify (${describe(problems[0])}); make it writable, remove it, and run again`);
  }
  return { folder, built: false };
}
