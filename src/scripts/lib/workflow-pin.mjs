// workflow-pin.mjs: chooses the workflow version a job runs and writes that commit's tree. A fresh start takes local
// main only when fetched origin/main already holds it, so a job never runs workflow code that has not landed.
// Every git call ignores replace objects, which would otherwise let a local ref rewrite what a commit names. Nothing
// here fetches; the caller fetches first.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gitEnvironment } from './factory-sync.mjs';
import { homeProjectUse, jobHome } from './home-project.mjs';
import { nativeCodexLaunch } from './process-inspection.mjs';
import { LOCAL_HERDR_TERMINAL, SEAT_ROLE_ENV } from './runtimes.mjs';

/** @type {NodeJS.ProcessEnv | undefined} */
let gitEnv;
// Read on first use, so loading this module runs no git.
const env = () => (gitEnv ??= { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' });
// A workflow tree is far smaller; the bound stops a runaway read before it exhausts memory.
const MAX_OUTPUT = 64 * 1024 * 1024;
const SYMLINK_MODE = '120000';
const MAX_LINK_HOPS = 40;
const FILE_MODES = new Map([['100644', 0o644], ['100755', 0o755]]);
const SETTINGS = '.claude/settings.json';
export const STORE = 'fabraik-workflow';
// A full object ID in either object format, sha1 or sha256.
const COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// The shared contract whose change a retained delivery receipt holds for the owner.
export const DELIVERY_LANE_CONTRACT = 'scripts/lib/delivery-lane-contract.test.mjs';
// The marker naming what a workflow version's code supports; a version without it supports nothing it names.
const CAPABILITIES = 'scripts/lib/workflow-capabilities.json';
// The capability of a version whose own Codex hooks act on the root checkout when they run from its snapshot.
const CODEX_HOOK_DISPATCH = 'codex-hook-dispatch';
const PIN_MODULE = 'scripts/lib/workflow-pin.mjs';
// Names the workflow snapshot whose guards a direct Codex reviewer's hooks run.
export const REVIEW_WORKFLOW_ROOT_ENV = 'FABRAIK_REVIEW_WORKFLOW_ROOT';
// The hooks it chooses for: the guards and the recorder of a reviewer's tool calls.
const REVIEWER_HOOKS = new Set(['block-unsafe-git.mjs', 'check-builder-handoff.mjs', 'record-factory-dispatch.mjs']);
// The paths every open Claude job shares with the root checkout; of the settings file only its `hooks` value.
const CLAUDE_SHARED_CONTRACTS = [SETTINGS, PIN_MODULE, DELIVERY_LANE_CONTRACT];
// The paths every open Codex job shares with the root checkout: what runs there before a workflow version is chosen,
// and the delivery lane.
export const CODEX_SHARED_CONTRACTS = [
  '.codex/hooks.json',
  '.codex/hooks/block-unsafe-git.mjs',
  '.codex/hooks/check-builder-handoff.mjs',
  '.codex/hooks/owner-menu.mjs',
  '.codex/hooks/record-factory-dispatch.mjs',
  '.codex/hooks/verify-green.mjs',
  '.codex/hooks/verify-green.sh',
  PIN_MODULE,
  'scripts/lib/process-inspection.mjs',
  'scripts/lib/posix-shell.mjs',
  DELIVERY_LANE_CONTRACT,
];
/** @typedef {'claude' | 'codex'} JobRuntime */
/** @type {Record<JobRuntime, string[]>} */
const SHARED_CONTRACTS = { claude: CLAUDE_SHARED_CONTRACTS, codex: CODEX_SHARED_CONTRACTS };

/**
 * @param {string} cwd
 * @param {string[]} args
 */
const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: env() });

/**
 * Runs git with raw byte output, so no blob is decoded as text.
 * @param {string} cwd
 * @param {string[]} args
 * @param {Buffer} [input]
 * @param {number} [maxBuffer]
 * @returns {Buffer}
 */
const gitBytes = (cwd, args, input, maxBuffer = MAX_OUTPUT) => {
  const run = spawnSync('git', args, { cwd, encoding: 'buffer', env: env(), input, maxBuffer });
  if (run.status !== 0) throw new Error(`${cwd}: git ${args[0]} failed (${run.error?.message ?? run.stderr.toString('utf8').trim()})`);
  return run.stdout;
};

/**
 * @param {string} cwd
 * @param {string} ref
 * @returns {string}
 */
const resolve = (cwd, ref) => {
  const run = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]);
  if (run.status !== 0) throw new Error(`${cwd}: cannot resolve ${ref} (${run.error?.message ?? run.stderr.trim()})`);
  return run.stdout.trim();
};

/**
 * Whether `commit` is an ancestor of fetched origin/main, the reviewed main; throws when git cannot compare them, as for
 * a commit it cannot read.
 * @param {{ cwd: string, commit: string }} options
 * @returns {boolean}
 */
export function onReviewedMain({ cwd, commit }) {
  const origin = resolve(cwd, 'refs/remotes/origin/main');
  const ancestry = git(cwd, ['merge-base', '--is-ancestor', '--end-of-options', commit, origin]);
  if (ancestry.status === 0 || ancestry.status === 1) return ancestry.status === 0;
  throw new Error(`${cwd}: cannot compare ${commit} with origin/main ${origin} (${ancestry.error?.message ?? ancestry.stderr.trim()})`);
}

/**
 * Returns local main's commit when it is an ancestor of fetched origin/main, and throws otherwise.
 * @param {{ cwd: string }} options
 * @returns {string}
 */
export function selectWorkflowVersion({ cwd }) {
  const main = resolve(cwd, 'refs/heads/main');
  if (!onReviewedMain({ cwd, commit: main })) throw new Error(`${cwd}: local main ${main} is not on origin/main`);
  return main;
}

/**
 * Whether the checkout at `cwd` has `commit` checked out with no tracked file changed in its index or working tree;
 * throws when git cannot read its status.
 * @param {{ cwd: string, commit: string }} options
 * @returns {boolean}
 */
export function checkoutAtVersion({ cwd, commit }) {
  if (resolve(cwd, 'HEAD') !== commit) return false;
  const status = git(cwd, ['status', '--porcelain', '-z', '--untracked-files=no']);
  if (status.status !== 0) throw new Error(`${cwd}: cannot read the checkout's status (${status.error?.message ?? status.stderr.trim()})`);
  return status.stdout === '';
}

/**
 * Returns whether `bytes` are valid UTF-8, so decoding them to a string loses nothing.
 * @param {Buffer} bytes
 * @returns {boolean}
 */
const isUtf8 = (bytes) => Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes);

/**
 * Lists every entry of a commit's tree as `git ls-tree --full-tree -r -z` prints it, with paths from the root whatever
 * folder the call runs in. Throws before anything is written when a path is not valid UTF-8, since the snapshot could
 * not write its bytes exactly.
 * @param {string} cwd
 * @param {string} commit
 * @returns {{ mode: string, object: string, path: string }[]}
 */
const listTree = (cwd, commit) => gitBytes(cwd, ['ls-tree', '--full-tree', '-r', '-z', '--end-of-options', `${commit}^{commit}`])
  .toString('latin1').split('\0').filter(Boolean).map((raw) => {
    const bytes = Buffer.from(raw, 'latin1');
    const line = bytes.toString('utf8');
    if (!isUtf8(bytes)) throw new Error(`${cwd}: path ${line.slice(line.indexOf('\t') + 1)} in ${commit} is not valid UTF-8`);
    const tab = line.indexOf('\t');
    const [mode, , object] = line.slice(0, tab).split(' ');
    return { mode, object, path: line.slice(tab + 1) };
  });

/**
 * Reads every named blob's literal bytes with `git cat-file --batch`, in batches whose output stays within
 * `maxOutput`; a blob larger than that gets a read of its own.
 * @param {string} cwd
 * @param {string[]} objects
 * @param {number} [maxOutput]
 * @returns {Map<string, Buffer>}
 */
export const readBlobs = (cwd, objects, maxOutput = MAX_OUTPUT) => {
  const unique = [...new Set(objects)];
  const request = Buffer.from(unique.map((object) => `${object}\n`).join(''));
  const heads = gitBytes(cwd, ['cat-file', '--batch-check'], request).toString('utf8').split('\n').slice(0, unique.length);
  // Each record is its header line, the content and one closing newline.
  const lengths = heads.map((head) => head.length + Number(head.split(' ')[2]) + 2);
  const blobs = new Map();
  for (let first = 0; first < unique.length;) {
    let last = first + 1;
    let total = lengths[first];
    while (last < unique.length && total + lengths[last] <= maxOutput) total += lengths[last++];
    const batch = unique.slice(first, last);
    const output = gitBytes(cwd, ['cat-file', '--batch'], Buffer.from(batch.map((object) => `${object}\n`).join('')), Math.max(total, maxOutput));
    let at = 0;
    for (const object of batch) {
      const end = output.indexOf(0x0a, at);
      const header = output.subarray(at, end).toString('utf8');
      const [id, type, size] = header.split(' ');
      if (id !== object || type !== 'blob') throw new Error(`${cwd}: object ${object} is not a readable blob (${header})`);
      blobs.set(object, output.subarray(end + 1, end + 1 + Number(size)));
      at = end + 2 + Number(size);
    }
    first = last;
  }
  return blobs;
};

/**
 * Writes the commit's tree into the existing empty directory `into`: regular files with their literal bytes and
 * mode, symbolic links with the blob as their target. Throws before writing when an entry has any other mode, such
 * as a gitlink.
 * @param {{ cwd: string, commit: string, into: string }} options
 */
export function workflowSnapshot({ cwd, commit, into }) {
  const tree = listTree(cwd, commit);
  for (const { mode, path } of tree) {
    if (mode !== SYMLINK_MODE && !FILE_MODES.has(mode)) throw new Error(`${join(into, path)}: cannot snapshot mode ${mode} from ${commit}`);
  }
  const blobs = readBlobs(cwd, tree.map((entry) => entry.object));
  for (const { mode, object, path } of tree) {
    const target = join(into, path);
    const bytes = /** @type {Buffer} */ (blobs.get(object));
    const fileMode = FILE_MODES.get(mode);
    try {
      mkdirSync(dirname(target), { recursive: true });
      if (fileMode === undefined) {
        symlinkSync(bytes, target);
      } else {
        writeFileSync(target, bytes, { flag: 'wx', mode: fileMode });
        // The creation mode passes through the umask; set it exactly.
        chmodSync(target, fileMode);
      }
    } catch (error) {
      throw new Error(`${target}: cannot write ${object} (${/** @type {Error} */ (error).message})`);
    }
  }
}

/**
 * Lists every non-directory entry under `dir` as a `/`-separated relative path, never following a symbolic link.
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]}
 */
const listSnapshot = (dir, prefix = '') => readdirSync(join(dir, prefix), { withFileTypes: true, encoding: 'buffer' }).flatMap((entry) => {
  const name = entry.name.toString('utf8');
  if (!isUtf8(entry.name)) throw new Error(`${dir}: entry ${name} is not valid UTF-8`);
  const path = prefix === '' ? name : `${prefix}/${name}`;
  return entry.isDirectory() ? listSnapshot(dir, path) : [path];
});

/**
 * Returns the git mode a snapshot entry's lstat implies, or undefined for a kind a tree cannot hold. Windows keeps no
 * execute bit, so there a regular file stands for whichever file mode the tree names, `expected`.
 * @param {import('node:fs').Stats} stat
 * @param {string} expected
 * @param {NodeJS.Platform} platform
 * @returns {string | undefined}
 */
const snapshotMode = (stat, expected, platform) => {
  if (stat.isSymbolicLink()) return SYMLINK_MODE;
  if (!stat.isFile()) return undefined;
  if (platform === 'win32' && FILE_MODES.has(expected)) return expected;
  return (stat.mode & 0o100) === 0 ? '100644' : '100755';
};

/**
 * Hashes bytes as a git blob ID in the repository's object format, `sha1` or `sha256`.
 * @param {string} format
 * @param {Buffer} bytes
 * @returns {string}
 */
const blobId = (format, bytes) => createHash(format).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/**
 * Returns whether the symbolic link at `path` under `dir` resolves inside `dir`, following every tracked link on the
 * way, so a chained relative link is judged by where it ends and not by how it is written. A component that does not
 * exist is taken as written, and a loop of links is taken as an escape. On Windows `\` also separates a target, and one
 * that starts with a drive letter is an escape, as one that starts with a separator, a UNC or rooted target, is anywhere.
 * @param {string} dir
 * @param {string} path the link's `/`-separated path from `dir`
 * @param {NodeJS.Platform} platform
 * @returns {boolean}
 */
const linkStaysInside = (dir, path, platform) => {
  const parts = (target) => target.split(platform === 'win32' ? /[\\/]/ : '/');
  const rooted = ([first]) => first === '' || (platform === 'win32' && /^[A-Za-z]:/.test(first));
  const resolved = path.split('/').slice(0, -1);
  const pending = parts(readlinkSync(join(dir, path)));
  if (rooted(pending)) return false;
  for (let hops = 0; pending.length > 0;) {
    const part = /** @type {string} */ (pending.shift());
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (resolved.length === 0) return false;
      resolved.pop();
      continue;
    }
    resolved.push(part);
    if (lstatSync(join(dir, ...resolved), { throwIfNoEntry: false })?.isSymbolicLink()) {
      const target = parts(readlinkSync(join(dir, ...resolved)));
      hops += 1;
      if (hops > MAX_LINK_HOPS || rooted(target)) return false;
      resolved.pop();
      pending.unshift(...target);
    }
  }
  return true;
};

/**
 * Throws when `dir` holds a path the commit's tree lacks or lacks one it holds, or when a path's mode or content
 * differs from the tree's.
 * @param {{ cwd: string, commit: string, dir: string, platform?: NodeJS.Platform }} options
 */
export function verifyWorkflowSnapshot({ cwd, commit, dir, platform = process.platform }) {
  const tree = listTree(cwd, commit);
  const expected = new Set(tree.map((entry) => entry.path));
  const actual = new Set(listSnapshot(dir));
  for (const path of actual) {
    if (!expected.has(path)) throw new Error(`${join(dir, path)}: not in the tree of ${commit}`);
  }
  for (const path of expected) {
    if (!actual.has(path)) throw new Error(`${join(dir, path)}: missing from the snapshot of ${commit}`);
  }
  const format = gitBytes(cwd, ['rev-parse', '--show-object-format']).toString('utf8').trim();
  for (const { mode, object, path } of tree) {
    const target = join(dir, path);
    const found = snapshotMode(lstatSync(target), mode, platform);
    if (found !== mode) throw new Error(`${target}: mode ${found ?? 'of an unsupported kind'} differs from ${mode} in ${commit}`);
    const bytes = mode === SYMLINK_MODE ? readlinkSync(target, { encoding: 'buffer' }) : readFileSync(target);
    const id = blobId(format, bytes);
    if (id !== object) throw new Error(`${target}: content ${id} differs from ${object} in ${commit}`);
    if (mode === SYMLINK_MODE && !linkStaysInside(dir, path, platform)) throw new Error(`${target}: link ${bytes.toString('utf8')} resolves outside the snapshot of ${commit}`);
  }
}

/**
 * Turns the write bits of `path` and, for a directory, of everything under it on or off. Symbolic links are left as
 * they are, since their own mode means nothing.
 * @param {string} path
 * @param {boolean} on
 */
const setWritable = (path, on) => {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  // A directory regains its write bit before its entries change and loses it only after.
  if (on) chmodSync(path, (stat.mode & 0o7777) | 0o200);
  if (stat.isDirectory()) for (const name of readdirSync(path)) setWritable(join(path, name), on);
  if (!on) chmodSync(path, stat.mode & 0o7555);
};

/**
 * @param {string} path
 * @returns {boolean}
 */
const occupied = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/**
 * @param {string} cwd
 * @returns {string}
 */
const commonDir = (cwd) => gitBytes(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']).toString('utf8').trim();

/**
 * The snapshot store of the repository at `cwd`, `<common-dir>/fabraik-workflow`, which holds each commit's copy.
 * @param {string} cwd
 * @returns {string}
 */
export const workflowStore = (cwd) => join(commonDir(cwd), STORE);

/**
 * Restores `<common-dir>/fabraik-workflow/<commit>` to a verified, read-only copy of the commit's tree. The fresh copy
 * is written and verified in a staging directory inside the store before anything at the canonical path moves; a copy
 * already there is kept at the lowest unused `<commit>.damaged-<n>`. Prints the kept path, then the canonical path.
 * Throws an Error naming the canonical path and the cause when the commit cannot be copied, verified or installed,
 * putting a moved copy back at the canonical path and then removing the staging directory; when that restore fails too,
 * the copy stays at its kept path and the Error names both paths, and a staging directory that cannot be removed stays
 * and is named. Every other store entry stays as it was.
 * @param {{ cwd: string, commit: string }} options
 */
export function repairWorkflowSnapshot({ cwd, commit }) {
  const store = workflowStore(cwd);
  const canonical = join(store, commit);
  /** @type {string | undefined} */
  let staging;
  /** @type {string | undefined} */
  let kept;
  try {
    mkdirSync(store, { recursive: true });
    staging = mkdtempSync(join(store, `${commit}.staging-`));
    workflowSnapshot({ cwd, commit, into: staging });
    verifyWorkflowSnapshot({ cwd, commit, dir: staging });
    setWritable(staging, false);
    if (occupied(canonical)) {
      let n = 1;
      while (occupied(`${canonical}.damaged-${n}`)) n += 1;
      renameSync(canonical, `${canonical}.damaged-${n}`);
      kept = `${canonical}.damaged-${n}`;
    }
    renameSync(staging, canonical);
    if (kept !== undefined) console.log(kept);
    console.log(canonical);
  } catch (error) {
    let stranded = '';
    if (kept !== undefined) {
      try {
        renameSync(kept, canonical);
      } catch (restoreError) {
        stranded = `; the previous copy stays at ${kept} (${/** @type {Error} */ (restoreError).message})`;
      }
    }
    if (staging !== undefined) {
      try {
        if (occupied(staging)) {
          setWritable(staging, true);
          rmSync(staging, { recursive: true, force: true });
        }
      } catch (cleanupError) {
        stranded += `; the staging copy stays at ${staging} (${/** @type {Error} */ (cleanupError).message})`;
      }
    }
    throw new Error(`${canonical}: cannot repair the workflow snapshot of ${commit} (${/** @type {Error} */ (error).message})${stranded}`);
  }
}

/**
 * Parses settings bytes and returns their `hooks` value, throwing an Error naming `where` when they are not JSON.
 * @param {string} where
 * @param {Buffer} bytes
 * @returns {unknown}
 */
const settingsHooks = (where, bytes) => {
  try {
    return JSON.parse(bytes.toString('utf8')).hooks;
  } catch (error) {
    throw new Error(`${where}: cannot parse (${/** @type {Error} */ (error).message})`);
  }
};

/** CRLF and LF count as the same because a checkout writes LF as CRLF where `core.autocrlf` or an `eol` attribute asks; every other byte must match, compared in place so a copy of any size needs no second buffer. */
const sameLines = (/** @type {Buffer} */ a, /** @type {Buffer} */ b) => {
  let i = 0;
  let j = 0;
  for (;;) {
    if (a[i] === 0x0d && a[i + 1] === 0x0a) i++;
    if (b[j] === 0x0d && b[j + 1] === 0x0a) j++;
    if (i === a.length || j === b.length) return i === a.length && j === b.length;
    if (a[i] !== b[j]) return false;
    i++;
    j++;
  }
};

/**
 * Returns the shared contracts of `runtime`'s jobs, as repository-relative paths, whose copy under `root` differs from
 * the commit's or cannot be read from either. The settings file is compared by its parsed `hooks` value, every other
 * path by bytes, CRLF and LF counting as the same. Throws an Error naming the settings copy that is not JSON.
 * @param {{ cwd: string, commit: string, root: string, runtime?: JobRuntime }} options
 * @returns {string[]}
 */
export function workflowDrift({ cwd, commit, root, runtime = 'claude' }) {
  return SHARED_CONTRACTS[runtime].filter((path) => {
    /** @type {Buffer} */
    let pinned;
    /** @type {Buffer} */
    let current;
    try {
      pinned = gitBytes(cwd, ['cat-file', 'blob', `${commit}:${path}`]);
      current = readFileSync(join(root, path));
    } catch {
      return true;
    }
    if (path !== SETTINGS) return !sameLines(pinned, current);
    return !isDeepStrictEqual(settingsHooks(`${commit}:${path}`, pinned), settingsHooks(join(root, path), current));
  });
}

/**
 * Reads one tracked file at `commit`, a shared contract unless `what` names it otherwise: undefined only when
 * `git ls-tree` succeeds without the path, otherwise the regular-file blob's ID and bytes. Throws an Error naming
 * `<commit>:<path>` when the commit, the entry or its object cannot be read, or the entry is not a regular file.
 * @param {string} cwd
 * @param {string} commit
 * @param {string} path
 * @param {string} [what]
 * @returns {{ object: string, bytes: Buffer } | undefined}
 */
const readContract = (cwd, commit, path, what = 'the shared contract') => {
  try {
    const entries = gitBytes(cwd, ['ls-tree', '-z', '--full-tree', '--end-of-options', `${commit}^{commit}`, '--', path])
      .toString('utf8').split('\0').filter(Boolean);
    const entry = entries.find((line) => line.slice(line.indexOf('\t') + 1) === path);
    if (entry === undefined) return undefined;
    const [mode, , object] = entry.slice(0, entry.indexOf('\t')).split(' ');
    if (!FILE_MODES.has(mode)) throw new Error(`mode ${mode} is not a regular file`);
    return { object, bytes: /** @type {Buffer} */ (readBlobs(cwd, [object]).get(object)) };
  } catch (error) {
    throw new Error(`${commit}:${path}: cannot read ${what} (${/** @type {Error} */ (error).message})`);
  }
};

/**
 * Returns the shared contracts of the named runtimes' jobs and the capability marker, as repository-relative paths, that
 * differ between the commits `from` and `to`. The marker counts here but not in workflowDrift, where a path absent on
 * both sides would read as drift though it is none. The settings file is compared by its parsed `hooks` value, every
 * other path by its blob ID, so a line-ending-only change counts. A path absent at both is unchanged. Throws an Error
 * naming `<commit>:<path>` for any contract it cannot read.
 * @param {{ cwd: string, from: string, to: string, runtimes?: JobRuntime[] }} options
 * @returns {string[]}
 */
export function contractChanges({ cwd, from, to, runtimes = ['claude'] }) {
  const paths = new Set([...runtimes.flatMap((runtime) => SHARED_CONTRACTS[runtime]), CAPABILITIES]);
  return [...paths].filter((path) => {
    const before = readContract(cwd, from, path);
    const after = readContract(cwd, to, path);
    if (before === undefined || after === undefined) return before !== after;
    if (path !== SETTINGS) return before.object !== after.object;
    return !isDeepStrictEqual(settingsHooks(`${from}:${path}`, before.bytes), settingsHooks(`${to}:${path}`, after.bytes));
  });
}

/**
 * Returns the capabilities the workflow version `commit` declares in its marker file: an empty Set only when
 * `git ls-tree` succeeds without the file. Throws an Error naming `<commit>:<path>` when the marker cannot be read, is
 * not a regular file, or is not a JSON object whose `capabilities` lists distinct non-empty strings.
 * @param {{ cwd: string, commit: string }} options
 * @returns {Set<string>}
 */
export function pinCapabilities({ cwd, commit }) {
  const marker = readContract(cwd, commit, CAPABILITIES, 'the capability marker');
  if (marker === undefined) return new Set();
  /** @type {unknown} */
  let parsed;
  try {
    if (!isUtf8(marker.bytes)) throw new Error('it is not valid UTF-8');
    parsed = JSON.parse(marker.bytes.toString('utf8'));
  } catch (error) {
    throw new Error(`${commit}:${CAPABILITIES}: cannot parse the capability marker (${/** @type {Error} */ (error).message})`);
  }
  const capabilities = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? /** @type {{ capabilities?: unknown }} */ (parsed).capabilities : undefined;
  if (!Array.isArray(capabilities) || capabilities.some((name) => typeof name !== 'string' || !name)
    || new Set(capabilities).size !== capabilities.length) {
    throw new Error(`${commit}:${CAPABILITIES}: the capability marker does not list distinct capability names`);
  }
  return new Set(capabilities);
}

/**
 * True only for the exact watcher cleanup `merge-watch.mjs <n>`: one argument, a pull request number.
 * @param {string[]} args
 * @returns {boolean}
 */
export const watchDriftAllowed = (args) => args.length === 1 && /^[1-9][0-9]*$/.test(args[0]);

/**
 * True only for the delivery modes that withdraw a queue entry or read its status, so submit nothing.
 * @param {string | undefined} mode
 * @returns {boolean}
 */
export const queueRecoveryMode = (mode) => mode === 'queue-withdraw' || mode === 'queue-status';

/**
 * Returns the checkout a module runs from, `code`, and the checkout it acts on, `operating`. Code inside the store
 * `<common-dir>/fabraik-workflow/<commit>` operates on the checkout that owns the common directory; any other code
 * operates on its own checkout. Path arithmetic only.
 * @param {string} moduleUrl a module's `import.meta.url`, two directories below its checkout
 * @returns {{ code: string, operating: string }}
 */
export function workflowRoots(moduleUrl) {
  const code = dirname(dirname(dirname(fileURLToPath(moduleUrl))));
  const store = dirname(code);
  const pinned = basename(store) === STORE && COMMIT_ID.test(basename(code));
  return { code, operating: pinned ? dirname(dirname(store)) : code };
}

/**
 * Throws an Error naming `root`, a Codex job's claimed workflow root, unless it is spelled exactly as `canonical`, the
 * store path of a full commit, and both the store and that path are directories rather than symbolic links. A link above
 * the store is the clone's own layout and is allowed. Reads nothing inside the root.
 * @param {string} root
 * @param {string} canonical
 */
const requireExactPin = (root, canonical) => {
  if (!COMMIT_ID.test(basename(canonical)) || root !== canonical) throw new Error(`${root}: not the canonical workflow root ${canonical}`);
  if (![dirname(root), root].every((path) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory())) {
    throw new Error(`${root}: the workflow root or its store is missing or not a directory`);
  }
};

/**
 * Checks the job's pinned workflow root, `env.FABRAIK_WORKFLOW_ROOT`: it must be the canonical store path of the
 * commit it names and hold that commit's tree intact. A Claude job's root may reach that path through an alias; a
 * Codex job's must be its exact spelling, with neither it nor the store a symbolic link. With `drift`, it also refuses
 * when a shared contract of `runtime`'s jobs in the checkout owning the common directory differs from the pinned
 * commit's. The workflow owner is `cwd`'s repository, or the home where `cwd` is a job worktree that home answers
 * usable. Throws an Error naming the root and the cause, or the recovery message when no root is recorded.
 * @param {{ env: NodeJS.ProcessEnv, cwd: string, drift: boolean, runtime?: JobRuntime }} options
 * @returns {{ commit: string, root: string }}
 */
export function verifyJobPin({ env, cwd: at, drift, runtime = 'claude' }) {
  const root = env.FABRAIK_WORKFLOW_ROOT;
  if (root === undefined || root === '') throw new Error('this job has no recorded workflow version; resume it through the coordinator');
  const answer = homeProjectUse({ home: jobHome(at), find: { job: at } });
  // A job its home refuses is deliberately checked against its own checkout's store, as an ordinary checkout is.
  const cwd = answer.use === 'usable' ? answer.home : at;
  const common = commonDir(cwd);
  const commit = basename(root);
  const canonical = join(common, STORE, commit);
  if (runtime === 'codex') {
    requireExactPin(root, canonical);
  } else {
    /** @type {boolean} */
    let same;
    try {
      same = COMMIT_ID.test(commit) && realpathSync(root) === realpathSync(canonical);
    } catch (error) {
      throw new Error(`${root}: cannot resolve the workflow root or ${canonical} (${/** @type {Error} */ (error).message})`);
    }
    if (!same) throw new Error(`${root}: not the canonical workflow root ${canonical}`);
  }
  verifyWorkflowSnapshot({ cwd, commit, dir: root });
  if (drift) {
    const drifted = workflowDrift({ cwd, commit, root: dirname(common), runtime });
    if (drifted.length > 0) throw new Error(`${root}: the integration checkout's ${drifted.join(', ')} differ from ${commit}`);
  }
  return { commit, root };
}

/**
 * Herdr's live record of the terminal `address`, or undefined when it cannot be read. codex-hook-adapters.mjs keeps its
 * own read, because this module is a shared contract and loads none of the guard's modules.
 * @param {string | undefined} address
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} hcEnv
 * @returns {{ argv?: unknown, labels?: Record<string, unknown> } | undefined}
 */
const liveTerminal = (address, cwd, hcEnv) => {
  if (!address || !LOCAL_HERDR_TERMINAL.test(address)) return undefined;
  const reply = spawnSync('hc', ['get', address, '--json'], {
    cwd, env: hcEnv, encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (reply.error || reply.status !== 0) return undefined;
  try {
    const record = JSON.parse(reply.stdout);
    return record?.address === address && record.state === 'live' ? record : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Whether a terminal's launch words are a coordinated job's that runs `program`.
 * @param {unknown} argv
 * @param {string} program
 * @returns {boolean}
 */
const jobLaunchRuns = (argv, program) => Array.isArray(argv) && argv.includes('FABRAIK_COORDINATED_JOB=1')
  && argv.some((word) => typeof word === 'string' && basename(word) === program);

/**
 * Whether a record whose launch nativeCodexLaunch cannot read is still a Codex job's, by its labels or its launch words.
 * @param {unknown} argv
 * @param {Record<string, unknown>} labels
 * @returns {boolean}
 */
const looksLikeCodexJob = (argv, labels) => {
  if (labels['fabraik.runtime'] === 'codex' && labels['fabraik.role'] === 'job') return true;
  return jobLaunchRuns(argv, 'codex');
};

/**
 * The runtime of the job in this terminal, from Herdr's live record of it, or undefined where the record cannot be read
 * or shows neither runtime. CODEX_THREAD_ID never answers, because a child process can inherit or lose it.
 * @param {{ env: NodeJS.ProcessEnv, cwd: string }} options
 * @returns {JobRuntime | undefined}
 */
export function terminalJobRuntime({ env, cwd }) {
  const record = liveTerminal(env.HC_TERMINAL_ID, cwd, env);
  if (record === undefined) return undefined;
  if (nativeCodexLaunch(record.argv) || looksLikeCodexJob(record.argv, record.labels ?? {})) return 'codex';
  return jobLaunchRuns(record.argv, 'claude') ? 'claude' : undefined;
}

/**
 * What Herdr's live record of this terminal says of its launch, for either runtime: whether its launch words or labels
 * mark a coordinated job, and the workflow root it names, undefined unless exactly one word names one. Returns undefined
 * where the record cannot be read or its launch words are not a nonempty list of strings.
 * @param {{ env: NodeJS.ProcessEnv, cwd: string }} options
 * @returns {{ coordinated: boolean, root: string | undefined } | undefined}
 */
export function launchedWorkflow({ env, cwd }) {
  const record = liveTerminal(env.HC_TERMINAL_ID, cwd, env);
  if (!Array.isArray(record?.argv) || record.argv.length === 0 || !record.argv.every((word) => typeof word === 'string')) return undefined;
  const mark = 'FABRAIK_WORKFLOW_ROOT=';
  const roots = record.argv.filter((word) => word.startsWith(mark)).map((word) => word.slice(mark.length));
  return {
    coordinated: record.argv.includes('FABRAIK_COORDINATED_JOB=1') || record.labels?.['fabraik.role'] === 'job',
    root: roots.length === 1 && roots[0] !== '' ? roots[0] : undefined,
  };
}

/**
 * Returns the path of the calling Codex hook's copy in its job's verified workflow snapshot, for the hook to run in its
 * own place, or undefined where the hook runs its own code: off Linux, from the snapshot itself, in a read-only seat, in
 * a session that is no pinned Codex job, and for a version that cannot dispatch or never had the hook. Only Herdr's live
 * record of the launch names the version; the environment and the labels can refuse it but never choose it. The one
 * exception is a direct reviewer, whose launch clears its terminal identity: beside FABRAIK_CODEX_DIRECT_REVIEWER=1,
 * REVIEW_WORKFLOW_ROOT_ENV names the version of its REVIEWER_HOOKS on every platform and in a read-only seat, Herdr is
 * not asked, and a snapshot without the hook is refused. Throws an Error naming the cause when the version of a direct
 * reviewer, of a Codex job, or of a session carrying a job's mark, cannot be verified.
 * Drift is not checked here: it stops publication, never the choice of hook.
 * @param {string} moduleUrl the hook's own file URL, two directories below its checkout
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {string | undefined}
 */
export function pinnedCodexHook(moduleUrl, { env = process.env } = {}) {
  const { code, operating } = workflowRoots(moduleUrl);
  if (code !== operating) return undefined;
  const name = basename(fileURLToPath(moduleUrl));
  const marked = env.FABRAIK_WORKFLOW_ROOT || undefined;
  const reviewRoot = env[REVIEW_WORKFLOW_ROOT_ENV];
  if (reviewRoot !== undefined && env.FABRAIK_CODEX_DIRECT_REVIEWER === '1' && REVIEWER_HOOKS.has(name)) {
    if (marked !== undefined && marked !== reviewRoot) throw new Error(`its environment names ${marked}, not its review launch's ${reviewRoot || 'empty version'}`);
    const { root } = verifyJobPin({ env: { FABRAIK_WORKFLOW_ROOT: reviewRoot }, cwd: operating, drift: false, runtime: 'codex' });
    const reviewHook = join(root, '.codex', 'hooks', name);
    if (!occupied(reviewHook)) throw new Error(`${root}: the snapshot holds no ${name}`);
    return reviewHook;
  }
  if (process.platform !== 'linux' || env[SEAT_ROLE_ENV] !== undefined) return undefined;
  const record = liveTerminal(env.HC_TERMINAL_ID, operating, env);
  if (record === undefined) {
    if (env.FABRAIK_COORDINATED_JOB !== '1' && marked === undefined) return undefined;
    throw new Error("Herdr's live record of this terminal could not be read");
  }
  const labels = record.labels ?? {};
  const launch = nativeCodexLaunch(record.argv);
  if (launch === undefined) {
    if (looksLikeCodexJob(record.argv, labels)) throw new Error("Herdr's record of this job holds no readable launch");
    return undefined;
  }
  const claim = launch.workflowRoot;
  const commit = claim === undefined ? undefined : basename(claim);
  const label = labels['fabraik.workflow'];
  if (label !== undefined && label !== commit) throw new Error(`its fabraik.workflow label names ${label}, not its launch's ${commit ?? 'unpinned version'}`);
  if (marked !== undefined && marked !== claim) throw new Error(`its environment names ${marked}, not its launch's ${claim ?? 'unpinned version'}`);
  if (claim === undefined || commit === undefined) return undefined;
  requireExactPin(claim, join(workflowStore(operating), commit));
  if (!pinCapabilities({ cwd: operating, commit }).has(CODEX_HOOK_DISPATCH)) return undefined;
  verifyJobPin({ env: { FABRAIK_WORKFLOW_ROOT: claim }, cwd: operating, drift: false, runtime: 'codex' });
  const hook = join(claim, '.codex', 'hooks', name);
  return occupied(hook) ? hook : undefined;
}
