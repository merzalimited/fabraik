// Builds a release's fabraik-release.json from one commit's objects, never a checkout; everything the commit holds is
// read as data, so nothing from the revision is imported or run. Each shared file is packaged from its source under
// src/. A root copy the commit tracks is held to that source: a differing or differently moded copy refuses the build,
// and an untracked one is not required.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { sourcePath } from './factory-commit.mjs';
import { gitEnvironment, regionText, MANIFEST_PATH } from '../../src/scripts/lib/factory-sync.mjs';
import { parseReleaseAsset, requireReleaseRepository, validReleaseTag, REQUIRABLE_SETTINGS } from './fabraik-release.mjs';
import { readBlobs } from '../../src/scripts/lib/workflow-pin.mjs';

const COMMIT = /^[0-9a-f]{40}$/;
// The per-object bound; readBlobs reads any one blob whole, so sizes are checked first.
const MAX_OBJECT = 64 * 1024 * 1024;

// --no-replace-objects keeps refs/replace/* from substituting any object the pinned commit names.
/** @param {string} root @param {string[]} args @param {Buffer} [input] */
function git(root, args, input) {
  const run = spawnSync('git', ['--no-replace-objects', '-C', root, ...args], { env: gitEnvironment(), input, maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.toString().trim()})`);
  return run.stdout;
}

// Each path's tree entry at revision, from one recursive listing.
/** @param {string} root @param {string} revision */
function treeOf(root, revision) {
  /** @type {Map<string, { mode: string, kind: string, object: string }>} */
  const tree = new Map();
  // latin1 keeps one character per byte, so a row splits and re-encodes without loss. A name that is not valid UTF-8 is
  // left out: no manifest path, a JSON string, can name it, and a lossy decoding could make it equal one. A leading byte
  // order mark is kept as part of the name.
  const names = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const row of git(root, ['ls-tree', '-r', '-z', revision]).toString('latin1').split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const [mode, kind, object] = row.slice(0, tab).split(' ');
    try {
      tree.set(names.decode(Buffer.from(row.slice(tab + 1), 'latin1')), { mode, kind, object });
    } catch {
      // not valid UTF-8, left out as above
    }
  }
  return tree;
}

// Splits wanted, in order, into consecutive groups whose blob sizes sum to at most MAX_OBJECT, so one readBlobs call
// holds at most that much.
/** @template {{ object: string }} T @param {T[]} wanted @param {Map<string, number>} sizes @returns {T[][]} */
export function groupedBySize(wanted, sizes) {
  /** @type {T[][]} */
  const groups = [];
  let total = 0;
  for (const entry of wanted) {
    const size = /** @type {number} */ (sizes.get(entry.object));
    if (groups.length === 0 || total + size > MAX_OBJECT) {
      groups.push([]);
      total = 0;
    }
    /** @type {T[]} */ (groups.at(-1)).push(entry);
    total += size;
  }
  return groups;
}

// Groups wanted by size; a blob over the bound, or not a blob, is refused before any content is read.
// readBlobs sets GIT_NO_REPLACE_OBJECTS, so replace refs cannot substitute a batched read either.
/** @template {{ path: string, object: string }} T @param {string} root @param {string} revision @param {T[]} wanted @returns {T[][]} */
function groupsOf(root, revision, wanted) {
  const objects = [...new Set(wanted.map((entry) => entry.object))];
  const lines = git(root, ['cat-file', '--batch-check'], Buffer.from(objects.map((object) => `${object}\n`).join(''))).toString('utf8').split('\n');
  /** @type {Map<string, number>} */
  const sizes = new Map();
  objects.forEach((object, index) => {
    const path = /** @type {T} */ (wanted.find((entry) => entry.object === object)).path;
    const size = new RegExp(`^${object} blob (\\d+)$`).exec(lines[index])?.[1];
    if (size === undefined) throw new Error(`${path} at ${revision} is not a readable blob (${lines[index]})`);
    if (Number(size) > MAX_OBJECT) throw new Error(`${path} at ${revision} is over the 64 MiB object limit`);
    sizes.set(object, Number(size));
  });
  return groupedBySize(wanted, sizes);
}

// The release metadata from the notes' front matter: the lines between a first line `---` and the next line `---`, which
// must be canonical JSON, the spelling JSON.parse and the docs site's YAML reader read alike; the body below is not read.
// The first rule the notes break names the refusal. Notes whose first line is not `---` are the older prose format only where
// their first nonblank line, trimmed, does not begin with `---` unless it begins with `----`, a rule the docs site does not read as front matter, and a line is `## You must decide`; the front matter holds only fabraikRelease.
/** @param {string} notes @param {(cause: string) => Error} refuse @returns {{ decisions: string[], requiredSettings: string[], adoptable: string[] }} */
function metadataOf(notes, refuse) {
  const lines = notes.split('\n');
  if (lines[0] !== '---') {
    const opener = lines.find((line) => line.trim() !== '')?.trim();
    if ((!opener?.startsWith('---') || opener.startsWith('----')) && lines.includes('## You must decide')) throw refuse('the notes are in the older prose format');
    throw refuse('the notes open with no front matter');
  }
  const closing = lines.indexOf('---', 1);
  if (closing === -1) throw refuse('the front matter has no closing --- line');
  const text = lines.slice(1, closing).join('\n');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw refuse(`the front matter is not JSON (${/** @type {Error} */ (error).message})`);
  }
  if (JSON.stringify(parsed, null, 2) !== text) throw refuse('the front matter is not canonical JSON (two-space indentation, no repeated key)');
  /** @param {unknown} value */
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const release = isObject(parsed) ? parsed.fabraikRelease : undefined;
  if (!isObject(release)) throw refuse('the front matter holds no fabraikRelease object');
  if (Object.keys(parsed).join() !== 'fabraikRelease') throw refuse('the front matter holds a key besides fabraikRelease');
  if (Object.keys(release).sort().join() !== 'adoptable,decisions,requiredSettings') throw refuse('fabraikRelease must hold exactly decisions, requiredSettings and adoptable');
  const { decisions, requiredSettings, adoptable } = release;
  /** @param {unknown} list */
  const nonblankStrings = (list) => Array.isArray(list) && list.every((entry) => typeof entry === 'string' && entry.trim() !== '');
  if (!nonblankStrings(decisions) || decisions.length === 0) throw refuse('decisions must be a list of at least one nonblank string');
  if (!Array.isArray(requiredSettings) || !requiredSettings.every((name) => REQUIRABLE_SETTINGS.includes(name)) || new Set(requiredSettings).size !== requiredSettings.length) {
    throw refuse(`requiredSettings must list distinct names from ${REQUIRABLE_SETTINGS.join(', ')}`);
  }
  if (!nonblankStrings(adoptable)) throw refuse('adoptable must be a list of nonblank strings, empty where the release adds none');
  return { decisions, requiredSettings, adoptable };
}

/**
 * The release asset for tag built from revision's objects in the repository at root.
 * @param {{ root: string, tag: string, revision: string }} options
 * @returns {{ bytes: Buffer, commit: string, digest: string, decisions: string[], requiredSettings: string[], adoptable: string[] }}
 */
export function buildReleaseAsset({ root, tag, revision }) {
  if (!validReleaseTag(tag)) throw new Error(`invalid release tag ${JSON.stringify(tag)}`);
  if (!COMMIT.test(revision)) throw new Error('revision must be a full 40-character lowercase commit id');
  if (spawnSync('git', ['--no-replace-objects', '-C', root, 'cat-file', '-e', `${revision}^{commit}`], { env: gitEnvironment() }).status !== 0) {
    throw new Error(`revision ${revision} is not a commit in this repository`);
  }
  const tree = treeOf(root, revision);
  // Every path the build reads must be a regular-file blob; the mode is returned for the manifest's executable check and
  // the copy's match with its source.
  /** @param {string} path */
  const entryAt = (path) => {
    const entry = tree.get(path);
    if (!entry) throw new Error(`${path} is absent at ${revision}`);
    if (entry.kind !== 'blob' || !['100644', '100755'].includes(entry.mode)) throw new Error(`${path} at ${revision} is not a regular file`);
    return { object: entry.object, mode: entry.mode };
  };

  const manifest = [{ path: MANIFEST_PATH, object: entryAt(MANIFEST_PATH).object }];
  const [manifestGroup] = groupsOf(root, revision, manifest);
  const { canonical, entries } = JSON.parse(/** @type {Buffer} */ (readBlobs(root, manifestGroup.map((e) => e.object)).get(manifest[0].object)).toString('utf8'));
  requireReleaseRepository(canonical);
  // path is the source read, so a size or readability refusal names it; installed is the path the asset ships under.
  /** @type {{ path: string, object: string, installed: string, copy: string | undefined, region: boolean }[]} */
  const wanted = entries.map((/** @type {{ path: string, region?: string, executable?: boolean }} */ entry) => {
    const source = sourcePath(entry.path);
    const { object, mode } = entryAt(source);
    const expected = entry.executable === true ? '100755' : '100644';
    if (mode !== expected) throw new Error(`${source} at ${revision} has mode ${mode}, but the manifest says ${expected}`);
    const copy = tree.has(entry.path) ? entryAt(entry.path) : undefined;
    if (copy && copy.mode !== mode) throw new Error(`${entry.path} at ${revision} has mode ${copy.mode}, but its source ${source} has ${mode}`);
    const region = 'region' in entry;
    if (copy && !region && copy.object !== object) throw new Error(`${entry.path} at ${revision} differs from its source ${source}`);
    return { path: source, object, installed: entry.path, copy: copy?.object, region };
  });
  /** @type {{ path: string, base64: string }[]} */
  const files = [];
  for (const group of groupsOf(root, revision, wanted)) {
    const blobs = readBlobs(root, group.map((e) => e.object));
    for (const { path, object, installed, copy, region } of group) {
      const data = /** @type {Buffer} */ (blobs.get(object));
      if (!region) {
        files.push({ path: installed, base64: data.toString('base64') });
        continue;
      }
      // The region is compared and packaged byte for byte (latin1 is one character per byte), never through a UTF-8 decoding.
      const text = regionText(data.toString('latin1'), path);
      // A copy whose blob differs from its source's may still hold the same region; only then is it read, bounded like any other.
      if (copy !== undefined && copy !== object) {
        const [copyGroup] = groupsOf(root, revision, [{ path: installed, object: copy }]);
        const copyData = /** @type {Buffer} */ (readBlobs(root, copyGroup.map((e) => e.object)).get(copy));
        if (regionText(copyData.toString('latin1'), installed) !== text) throw new Error(`${installed} at ${revision} holds a shared region that differs from its source ${path}`);
      }
      files.push({ path: installed, base64: Buffer.from(text, 'latin1').toString('base64') });
    }
  }
  const notesPath = `docs/releases/${tag}.md`;
  const malformed = (/** @type {string} */ cause) => new Error(`malformed release notes ${notesPath}: ${cause}`);
  let notes;
  try {
    const wantedNotes = [{ path: notesPath, object: entryAt(notesPath).object }];
    const [group] = groupsOf(root, revision, wantedNotes);
    notes = new TextDecoder('utf-8', { fatal: true }).decode(readBlobs(root, group.map((e) => e.object)).get(wantedNotes[0].object));
  } catch (error) {
    throw malformed(/** @type {Error} */ (error).message);
  }
  const { decisions, requiredSettings, adoptable } = metadataOf(notes, malformed);

  const bytes = Buffer.from(`${JSON.stringify({ format: 2, tag, renderer: 1, decisions, requiredSettings, adoptable, manifest: { canonical, entries }, files }, null, 2)}\n`);
  parseReleaseAsset(bytes, tag, canonical);
  return { bytes, commit: revision, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, decisions, requiredSettings, adoptable };
}
