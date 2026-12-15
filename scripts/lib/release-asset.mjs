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
const DECISIONS_HEADING = '## You must decide';
const DECLARATION = /^Required settings: `(.*)`$/;
const HEADING = /^#{1,6}(?: |$)/;
// The section readers read lines, not Markdown; refusing fence and comment lines catches the common ways an example could stand for a section or the Required settings line, and the release-notes review owns the rest.
const FENCE_OR_COMMENT = /^\s*(`{3,}|~{3,})|<!--/;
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

// The bullets of the one section under heading, which ends at the next heading line or the end of the notes: blank lines
// are skipped, `- ` opens a bullet and a line indented two spaces continues the open bullet; where accepted, one `none`
// line stands for no bullet and must be the section's only line; any other line refuses.
/** @param {string} notes @param {string} heading @param {string} name @param {(cause: string) => Error} refuse @param {boolean} [acceptsNone] */
function bulletsOf(notes, heading, name, refuse, acceptsNone = false) {
  const lines = notes.split('\n');
  const sections = lines.flatMap((line, index) => (line === heading ? [index] : []));
  if (sections.length === 0) throw refuse(`no ${heading} section`);
  if (sections.length > 1) throw refuse(`more than one ${heading} section`);
  /** @type {string[]} */
  const bullets = [];
  let nones = 0;
  for (const line of lines.slice(sections[0] + 1)) {
    if (HEADING.test(line)) break;
    if (line.trim() === '') continue;
    if (acceptsNone && line === 'none') {
      nones += 1;
      continue;
    }
    if (line.startsWith('- ')) bullets.push(line.slice(2));
    else if (line.startsWith('  ') && bullets.length > 0) bullets.push(`${bullets.pop()} ${line.trimStart()}`);
    else throw refuse(`line ${JSON.stringify(line)} in the ${name} section is neither a bullet nor its continuation`);
    if (bullets.at(-1)?.trim() === '') throw refuse(`a ${name} bullet is blank`);
  }
  if (nones > 1 || (nones === 1 && bullets.length > 0)) throw refuse(`none must be the ${name} section's only line`);
  if (nones === 0 && bullets.length === 0) throw refuse(`the ${name} section has no bullet`);
  return bullets;
}

// The one `Required settings:` line, which must precede the first `## ` heading: `none`, or distinct requirable names
// joined by a comma and a space, kept in written order.
/** @param {string} notes @param {string} path */
function requiredSettingsOf(notes, path) {
  const refuse = (/** @type {string} */ cause) => new Error(`invalid required settings declaration in ${path}: ${cause}`);
  const lines = notes.split('\n');
  const declarations = lines.flatMap((line, index) => (line.startsWith('Required settings:') ? [index] : []));
  if (declarations.length === 0) throw refuse('no Required settings line');
  if (declarations.length > 1) throw refuse('more than one Required settings line');
  const heading = lines.findIndex((line) => line.startsWith('## '));
  if (heading !== -1 && heading < declarations[0]) throw refuse('the Required settings line follows a ## heading');
  const declared = DECLARATION.exec(lines[declarations[0]])?.[1];
  if (declared === undefined) throw refuse('the value is not one backtick-quoted list');
  if (declared === 'none') return [];
  const names = declared.split(', ');
  const unknown = names.find((name) => !REQUIRABLE_SETTINGS.includes(name));
  if (unknown !== undefined) throw refuse(`unknown setting ${JSON.stringify(unknown)}`);
  if (new Set(names).size !== names.length) throw refuse('a setting is named twice');
  return names;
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
  const fenceIndex = notes.split('\n').findIndex((line) => FENCE_OR_COMMENT.test(line));
  if (fenceIndex !== -1) throw malformed(`line ${fenceIndex + 1} holds a code fence or an HTML comment, which release notes may not contain`);
  const decisions = bulletsOf(notes, DECISIONS_HEADING, 'decision', malformed);
  const requiredSettings = requiredSettingsOf(notes, notesPath);
  const adoptable = bulletsOf(notes, '## You can adopt', 'You can adopt', malformed, true);

  const bytes = Buffer.from(`${JSON.stringify({ format: 2, tag, renderer: 1, decisions, requiredSettings, adoptable, manifest: { canonical, entries }, files }, null, 2)}\n`);
  parseReleaseAsset(bytes, tag, canonical);
  return { bytes, commit: revision, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, decisions, requiredSettings, adoptable };
}
