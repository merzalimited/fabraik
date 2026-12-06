// Builds a release's fabraik-release.json from one commit's objects, never a checkout; everything the commit holds is
// read as data, so nothing from the revision is imported or run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gitEnvironment, regionText, MANIFEST_PATH } from './factory-sync.mjs';
import { parseReleaseAsset, requireReleaseRepository, validReleaseTag, REQUIRABLE_SETTINGS } from './fabraik-release.mjs';

const COMMIT = /^[0-9a-f]{40}$/;
const DECISIONS_HEADING = '## You must decide';
const DECLARATION = /^Required settings: `(.*)`$/;
const HEADING = /^#{1,6}(?: |$)/;

// --no-replace-objects keeps refs/replace/* from substituting any object the pinned commit names.
/** @param {string} root @param {string[]} args */
function git(root, args) {
  const run = spawnSync('git', ['--no-replace-objects', '-C', root, ...args], { env: gitEnvironment(), maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.toString().trim()})`);
  return run.stdout;
}

// Each path's tree entry at revision, from one recursive listing.
/** @param {string} root @param {string} revision */
function treeOf(root, revision) {
  /** @type {Map<string, { mode: string, kind: string, object: string }>} */
  const tree = new Map();
  for (const row of git(root, ['ls-tree', '-r', '-z', revision]).toString().split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const [mode, kind, object] = row.slice(0, tab).split(' ');
    tree.set(row.slice(tab + 1), { mode, kind, object });
  }
  return tree;
}

// The bullets of the one decision section, which ends at the next heading line or the end of the notes: blank lines
// are skipped, `- ` opens a bullet and a line indented two spaces continues the open bullet; any other line refuses.
/** @param {string} notes @param {(cause: string) => Error} refuse */
function decisionsOf(notes, refuse) {
  const lines = notes.split('\n');
  const sections = lines.flatMap((line, index) => (line === DECISIONS_HEADING ? [index] : []));
  if (sections.length === 0) throw refuse(`no ${DECISIONS_HEADING} section`);
  if (sections.length > 1) throw refuse(`more than one ${DECISIONS_HEADING} section`);
  /** @type {string[]} */
  const decisions = [];
  for (const line of lines.slice(sections[0] + 1)) {
    if (HEADING.test(line)) break;
    if (line.trim() === '') continue;
    if (line.startsWith('- ')) decisions.push(line.slice(2));
    else if (line.startsWith('  ') && decisions.length > 0) decisions.push(`${decisions.pop()} ${line.trimStart()}`);
    else throw refuse(`line ${JSON.stringify(line)} in the decision section is neither a bullet nor its continuation`);
    if (decisions.at(-1)?.trim() === '') throw refuse('a decision bullet is blank');
  }
  if (decisions.length === 0) throw refuse('the decision section has no bullet');
  return decisions;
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
 * @returns {{ bytes: Buffer, commit: string, digest: string, decisions: string[], requiredSettings: string[] }}
 */
export function buildReleaseAsset({ root, tag, revision }) {
  if (!validReleaseTag(tag)) throw new Error(`invalid release tag ${JSON.stringify(tag)}`);
  if (!COMMIT.test(revision)) throw new Error('revision must be a full 40-character lowercase commit id');
  if (spawnSync('git', ['--no-replace-objects', '-C', root, 'cat-file', '-e', `${revision}^{commit}`], { env: gitEnvironment() }).status !== 0) {
    throw new Error(`revision ${revision} is not a commit in this repository`);
  }
  const tree = treeOf(root, revision);
  // Every path the build reads must be a regular-file blob; the mode is returned for the manifest's executable check.
  /** @param {string} path */
  const read = (path) => {
    const entry = tree.get(path);
    if (!entry) throw new Error(`${path} is absent at ${revision}`);
    if (entry.kind !== 'blob' || !['100644', '100755'].includes(entry.mode)) throw new Error(`${path} at ${revision} is not a regular file`);
    return { data: git(root, ['cat-file', 'blob', entry.object]), mode: entry.mode };
  };

  const { canonical, entries } = JSON.parse(read(MANIFEST_PATH).data.toString('utf8'));
  requireReleaseRepository(canonical);
  const files = entries.map((/** @type {{ path: string, region?: string, executable?: boolean }} */ entry) => {
    const { data, mode } = read(entry.path);
    const expected = entry.executable === true ? '100755' : '100644';
    if (mode !== expected) throw new Error(`${entry.path} at ${revision} has mode ${mode}, but the manifest says ${expected}`);
    return { path: entry.path, base64: ('region' in entry ? Buffer.from(regionText(data.toString('utf8'), entry.path)) : data).toString('base64') };
  });
  const notesPath = `docs/releases/${tag}.md`;
  const malformed = (/** @type {string} */ cause) => new Error(`malformed release notes ${notesPath}: ${cause}`);
  let notes;
  try {
    notes = new TextDecoder('utf-8', { fatal: true }).decode(read(notesPath).data);
  } catch (error) {
    throw malformed(/** @type {Error} */ (error).message);
  }
  const decisions = decisionsOf(notes, malformed);
  const requiredSettings = requiredSettingsOf(notes, notesPath);

  const bytes = Buffer.from(`${JSON.stringify({ format: 1, tag, renderer: 1, decisions, requiredSettings, manifest: { canonical, entries }, files }, null, 2)}\n`);
  parseReleaseAsset(bytes, tag, canonical);
  return { bytes, commit: revision, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, decisions, requiredSettings };
}
