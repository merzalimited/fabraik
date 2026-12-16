import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isGithubRepository, MANIFEST_PATH, parseManifest, regionText } from '../../src/scripts/lib/factory-sync.mjs';

export const sourcePath = (path) => `src/${path.replace(/^\.claude\/skills\//, '.agents/skills/')}`;
// The one source no manifest entry names: it lets the shared sources run from src/ with this repository's board.
const UNLISTED_SOURCE = 'src/scripts/lib/board-config.mjs';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function requiredEntry(entries, path) {
  const entry = entries.get(path);
  if (!entry) throw new Error(`${path}: missing required indexed file`);
  if (entry.stage !== 0) throw new Error(`${path}: a stage-zero indexed file is required`);
  if (!['100644', '100755'].includes(entry.mode)) throw new Error(`${path}: a regular indexed file is required, found mode ${entry.mode}`);
  if (entry.flags && entry.flags !== 'H') throw new Error(`${path}: hidden index flags are refused; clear assume-unchanged or skip-worktree before committing`);
  return entry;
}

function canonicalManifest(text, label) {
  const manifest = parseManifest(text, label);
  if (manifest.seatDefaults.size !== 0) throw new Error(`${label}: canonical seat defaults must be empty`);
  return manifest;
}

// Calculates fingerprints from raw objects of the active commit index, never the checkout.
export function prepareCommitManifest({ headText, stagedText, headEntries, stagedEntries, readBlob }) {
  const head = canonicalManifest(headText, 'HEAD manifest');
  const staged = canonicalManifest(stagedText, 'staged manifest');
  if (staged.canonical !== head.canonical) throw new Error('staged canonical must remain unchanged from HEAD');
  requiredEntry(stagedEntries, MANIFEST_PATH);
  const raw = JSON.parse(stagedText);
  const sources = new Set([UNLISTED_SOURCE, ...staged.entries.map(({ path }) => sourcePath(path))]);
  const hashes = new Map();
  let changed = false;
  for (const entry of raw.entries) {
    const installed = stagedEntries.has(entry.path) ? requiredEntry(stagedEntries, entry.path) : undefined;
    const source = requiredEntry(stagedEntries, sourcePath(entry.path));
    const sourceData = readBlob(source.oid);
    const region = 'region' in entry;
    const data = region ? regionText(sourceData.toString('utf8'), sourcePath(entry.path)) : sourceData;
    if (installed) {
      const installedData = readBlob(installed.oid);
      if (region) {
        if (regionText(installedData.toString('utf8'), entry.path) !== data) throw new Error(`${entry.path}: source/copy region mismatch`);
      } else if (!installedData.equals(sourceData) || installed.mode !== source.mode) {
        throw new Error(`${entry.path}: source/copy bytes or modes mismatch`);
      }
    }
    const key = `${source.oid}:${region ? 'region' : 'file'}`;
    if (!hashes.has(key)) hashes.set(key, sha256(data));
    const digest = hashes.get(key);
    const previous = head.entries.find(({ path }) => path === entry.path);
    const sameIndexed = (path) => {
      const before = headEntries.get(path);
      const after = stagedEntries.get(path);
      return before?.oid === after.oid && before?.mode === after.mode;
    };
    // Adding or removing a copy authors nothing, so it cannot re-record a fingerprint already wrong at HEAD.
    const copyChanged = installed && headEntries.has(entry.path) && !sameIndexed(entry.path);
    const authored = !previous || previous.region !== entry.region || copyChanged || !sameIndexed(sourcePath(entry.path));
    if (!authored && (digest !== previous.sha256 || (!region && (source.mode === '100755') !== (previous.executable === true)))) {
      throw new Error(`${entry.path}: unchanged content does not match its HEAD fingerprint; repair the existing integrity failure before recording new fingerprints`);
    }
    const executable = !region && source.mode === '100755';
    if (entry.sha256 !== digest || (entry.executable === true) !== executable) changed = true;
    entry.sha256 = digest;
    if (executable) entry.executable = true;
    else delete entry.executable;
  }
  for (const path of stagedEntries.keys()) {
    if (path.startsWith('src/') && !sources.has(path)) throw new Error(`${path}: staged source inventory differs from manifest source mapping`);
  }
  for (const { path } of head.entries) {
    if (!staged.entries.some((entry) => entry.path === path) && stagedEntries.has(path)) {
      throw new Error(`${path}: removed manifest membership requires the installed copy to be staged for removal`);
    }
  }
  return changed ? `${JSON.stringify(raw, null, 2)}\n` : stagedText;
}

function entriesFrom(listing, index) {
  const entries = new Map();
  for (const record of listing.split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t');
    const fields = record.slice(0, tab).split(' ');
    const [flags, mode, oid, stage] = index ? fields : ['', fields[0], fields[2], '0'];
    entries.set(record.slice(tab + 1), { mode, oid, stage: Number(stage), flags });
  }
  return entries;
}

/**
 * @typedef {{ status: number | null, stdout?: string | Buffer, stderr?: string | Buffer, error?: Error }} GitResult
 * The fields the code reads from a spawnSync result, so a test double need not be a whole spawnSync; stdout is a string, or a Buffer when the call asks for no encoding.
 */

// Only the manifest is staged; inherited Git variables select the same index Git will commit.
/**
 * @param {object} options
 * @param {string} options.root
 * @param {(command: string, args: string[], options: object) => GitResult} [options.run]
 * @param {typeof writeFileSync} [options.writeManifest]
 */
export function recordCommitFingerprints({ root, run = spawnSync, writeManifest = writeFileSync }) {
  /**
   * @overload
   * @param {string[]} args
   * @param {{ encoding: null, input?: string }} options
   * @returns {Buffer}
   */
  /**
   * @overload
   * @param {string[]} args
   * @param {{ input?: string }} [options]
   * @returns {string}
   */
  function git(args, options = {}) {
    // A shared file can exceed the 1 MiB that spawnSync reads by default.
    const result = run('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
    if (result.error || result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.error?.message ?? result.stderr?.toString().trim() ?? result.status}`);
    return result.stdout;
  }
  const headEntries = entriesFrom(git(['ls-tree', '-r', '-z', '--full-tree', 'HEAD']), false);
  const stagedEntries = entriesFrom(git(['ls-files', '--stage', '-v', '-z']), true);
  const blobs = new Map();
  const readBlob = (oid) => {
    if (!blobs.has(oid)) blobs.set(oid, git(['cat-file', 'blob', oid], { encoding: null }));
    return blobs.get(oid);
  };
  const headText = readBlob(requiredEntry(headEntries, MANIFEST_PATH).oid).toString('utf8');
  const head = parseManifest(headText, 'HEAD manifest');
  const origin = run('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8' });
  if (origin.status !== 0 || !isGithubRepository(/** @type {string} */ (origin.stdout).trim(), head.canonical)) {
    console.error('factory commit: noncanonical origin; no fingerprints refreshed.');
    return;
  }
  const committedPaths = new Set(headEntries.keys());
  const changes = git(['diff', '--cached', '--name-status', '--no-renames', '--diff-filter=AD', '--ita-invisible-in-index', '-z', 'HEAD']).split('\0');
  if (changes.pop() !== '') throw new Error('git diff returned invalid commit membership records');
  for (let i = 0; i < changes.length; i += 2) {
    const status = changes[i];
    const path = changes[i + 1];
    if (!path || !['A', 'D'].includes(status)) throw new Error('git diff returned invalid commit membership records');
    if (status === 'A') committedPaths.add(path);
    else committedPaths.delete(path);
  }
  for (const path of stagedEntries.keys()) {
    if (!committedPaths.has(path)) stagedEntries.delete(path);
  }
  const stagedText = readBlob(requiredEntry(stagedEntries, MANIFEST_PATH).oid).toString('utf8');
  const next = prepareCommitManifest({ headText, stagedText, headEntries, stagedEntries, readBlob });
  if (next === stagedText) return;
  const destination = resolve(root, MANIFEST_PATH);
  let parent = root;
  for (const segment of MANIFEST_PATH.split('/').slice(0, -1)) {
    parent = resolve(parent, segment);
    const stat = lstatSync(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${MANIFEST_PATH}: destination parent ${parent} is not an unlinked directory (symlinks refused)`);
  }
  const stat = lstatSync(destination);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error(`${MANIFEST_PATH}: destination must be a single-link regular file (symlinks and hardlinks refused)`);
  if (readFileSync(destination, 'utf8') !== stagedText) {
    throw new Error(`${MANIFEST_PATH}: unstaged manifest edits; preserve them and stage or restore the manifest before committing`);
  }
  const normalIndex = resolve(git(['rev-parse', '--absolute-git-dir']).trim(), 'index');
  const activeIndex = process.env.GIT_INDEX_FILE ? resolve(root, process.env.GIT_INDEX_FILE) : normalIndex;
  let oid;
  try {
    oid = git(['hash-object', '-w', '--stdin'], { input: next }).trim();
  } catch (error) {
    throw new Error(`${/** @type {Error} */ (error).message}; no index or worktree writes attempted`, { cause: error });
  }
  try {
    git(['update-index', '--cacheinfo', `${stagedEntries.get(MANIFEST_PATH).mode},${oid},${MANIFEST_PATH}`]);
  } catch (error) {
    throw new Error(`${/** @type {Error} */ (error).message}; manifest blob written; index update failed; worktree not written; inspect the active index before retrying`, { cause: error });
  }
  try {
    writeManifest(destination, next);
  } catch (error) {
    throw new Error(`manifest blob written and commit index updated; worktree manifest write failed (${/** @type {Error} */ (error).message}); inspect the active index and worktree, preserve user edits and stage or restore the manifest before retrying`, { cause: error });
  }
  console.error(`factory commit: recorded ${MANIFEST_PATH} in the commit index and working tree.`);
  if (activeIndex === `${normalIndex}.lock`) {
    console.error('factory commit: commit index recorded; if GIT_INDEX_FILE was explicitly selected, inspect retained manifest staging after success.');
  } else if (activeIndex !== normalIndex) {
    console.error('factory commit: alternate index recorded in commit index; other index untouched; inspect retained manifest staging after success.');
  }
}

if (import.meta.main) {
  if (process.argv.length !== 2) {
    console.error('usage: factory-commit.mjs');
    process.exitCode = 2;
  } else {
    try {
      recordCommitFingerprints({ root: process.cwd() });
    } catch (error) {
      console.error(`factory commit: ${/** @type {Error} */ (error).message}; commit aborted. Fix the cause and retry.`);
      process.exitCode = 1;
    }
  }
}
