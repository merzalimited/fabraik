// The customer-owned direct route admits documentation paths and settings saves only. A settings save is a change to
// the settings file, a regular non-executable file on the pushed side and absent or one on the parent, which the workflow's settings reader reads
// on both sides and whose pushed side is the settings save's own serialization, which changes at least one setting,
// whose every changed setting is Tier 2 by settingsChangeTiers in runtimes.mjs and whose other changed paths, with their bytes and modes, are exactly the seats
// and manifest renderedSeats in factory-sync.mjs renders from the new settings over the parent commit. Its refusals
// quote nothing of the settings file.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { MANIFEST_PATH, parseManifest, readManifest, renderedSeats } from './factory-sync.mjs';
import { settingsChangeTiers, SETTINGS_PATH } from './runtimes.mjs';
import { parseSettings, seatsRecord } from './seat-settings.mjs';

const ROOT_DOCUMENTS = new Set(['README.md', 'GLOSSARY.md']);
const EXTENSIONS = new Set(['md', 'txt', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'mp4', 'mov', 'webm', 'pdf']);
const INSTRUCTION_DOCUMENTS = [
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/ISSUE-TRACKER.md',
  'docs/DOC-SWEEP.md',
  'docs/SWEEP-TRIAGE.md',
  'docs/LOCAL-CI.md',
  'docs/packs/cli-infra.md',
  'docs/packs/ui-web.md',
  'docs/packs/api-data.md',
  'docs/packs/typescript.md',
  'docs/packs/python.md',
];
const folded = (path) => path.normalize('NFC').toLowerCase();

function normalPath(path) {
  // eslint-disable-next-line no-control-regex -- Path validation must reject control bytes, including NUL.
  return typeof path === 'string' && !/[\\:\u0000-\u001f\u007f]/.test(path)
    && !path.split('/').some((segment) => ['', '.', '..', '.git'].includes(segment.toLowerCase()));
}

export function docsRouteRefusals(paths, manifestPaths, excludedDocuments = []) {
  const shared = new Set(manifestPaths.map(folded));
  const instructions = new Set([...INSTRUCTION_DOCUMENTS, ...excludedDocuments].map(folded));
  return paths.flatMap((path) => {
    let reason;
    if (!normalPath(path)) reason = 'not a normal relative path';
    else if (!ROOT_DOCUMENTS.has(path) && !path.startsWith('docs/')) reason = 'outside the documentation locations';
    else if (!EXTENSIONS.has(path.match(/\.([^./]+)$/)?.[1].toLowerCase())) reason = 'not a documentation or media file type';
    // The five pack pages init writes are instruction pages; other documentation under docs/packs is admitted.
    else if (instructions.has(folded(path)) || /^(agents|claude)\.md$/i.test(path.split('/').at(-1))) reason = 'an instruction document';
    else if (shared.has(folded(path))) reason = 'a shared factory file';
    return reason ? [{ path, reason }] : [];
  });
}

const REGULAR_MODES = ['100644', '100755'];

// Git's object ID of a blob holding `data`, in the hash its object IDs of `length` characters use.
const blobId = (data, length) => createHash(length === 40 ? 'sha1' : 'sha256').update(`blob ${data.length}\0`).update(data).digest('hex');

/**
 * The refusals of a change from `parent` to `commit` that touches the settings file, whose changed paths are `paths`;
 * none admits it as a settings save. `entryAt(commit, path)` gives a path's { mode, oid } at a commit or undefined
 * where it has none, `bytesOf(path, oid)` its exact bytes where they are UTF-8 text, and `blobOf(oid)` its bytes as
 * they are, since a seat's charter need not be UTF-8.
 */
function settingsSaveRefusals(paths, parent, commit, { entryAt, bytesOf, blobOf }) {
  const refused = (reason) => [{ path: SETTINGS_PATH, reason }];
  const texts = [];
  for (const [side, at] of [['before', parent], ['after', commit]]) {
    const entry = entryAt(at, SETTINGS_PATH);
    if (entry && entry.mode !== '100644') return refused(`not a regular non-executable file on the ${side} side`);
    texts.push(entry && bytesOf(SETTINGS_PATH, entry.oid).toString('utf8'));
  }
  if (texts[1] === undefined) return refused('the after side has no settings file, which the settings save always writes');
  const overrides = [];
  for (const [side, text] of [['before', texts[0]], ['after', texts[1]]]) {
    try {
      overrides.push(JSON.stringify(seatsRecord(parseSettings(text, SETTINGS_PATH).seats)));
    } catch {
      return refused(`the ${side} side is not a settings file this copy of the shared workflow reads`);
    }
  }
  if (texts[1] !== `${JSON.stringify(JSON.parse(texts[1]), null, 2)}\n`) return refused('the after side is not in the form the settings save writes');
  let tiers;
  try {
    tiers = settingsChangeTiers(texts[0], texts[1]);
  } catch (error) {
    return refused(/** @type {Error} */ (error).message);
  }
  // The tiers compare the raw seats objects, so seats count as changed only where a stored override changed.
  if (overrides[0] === overrides[1]) tiers = tiers.filter(({ key }) => key !== 'seats');
  if (tiers.length === 0) return refused('the settings file changes no setting');
  const beyond = tiers.find(({ tier }) => tier !== 2);
  if (beyond) return refused(`${beyond.key} changes at Tier ${beyond.tier}, and only a Tier 2 change is a settings save`);

  const manifestEntry = entryAt(parent, MANIFEST_PATH);
  if (manifestEntry?.mode !== '100644') return refused('the parent commit has no regular manifest to render the seats by');
  const manifestText = bytesOf(MANIFEST_PATH, manifestEntry.oid).toString('utf8');
  let render;
  try {
    render = renderedSeats({
      manifest: parseManifest(manifestText, MANIFEST_PATH),
      settingsText: texts[1],
      read: (path) => {
        const entry = entryAt(parent, path);
        if (!entry || !REGULAR_MODES.includes(entry.mode)) throw new Error(`${path} is not a regular file at the parent commit`);
        return { data: blobOf(entry.oid), mode: entry.mode };
      },
    });
  } catch {
    return refused('its seats cannot be rendered over the parent commit');
  }
  const expected = new Map(render.files);
  if (render.manifestText !== manifestText) expected.set(MANIFEST_PATH, { data: Buffer.from(render.manifestText), mode: '100644' });
  const others = paths.filter((path) => path !== SETTINGS_PATH);
  return [...new Set([...others, ...expected.keys()])].flatMap((path) => {
    const want = expected.get(path);
    const entry = others.includes(path) ? entryAt(commit, path) : undefined;
    if (want && entry && entry.mode === want.mode && entry.oid === blobId(want.data, entry.oid.length)) return [];
    return [{ path, reason: want ? 'not the seat or manifest the settings render' : 'beside the settings file, a path the settings do not render' }];
  });
}

export function runDirectDocsGate(remoteSha, localSha, excludedDocuments = [], { git, manifestPaths }) {
  try {
    const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
    if (!objectId.test(remoteSha) || !objectId.test(localSha) || remoteSha.length !== localSha.length) {
      throw new Error('two full hexadecimal object IDs of matching length are required');
    }
    if (/^0+$/.test(remoteSha)) throw new Error('creating main is never a direct push');
    if (/^0+$/.test(localSha)) throw new Error('deleting main is never a direct push');
    if (remoteSha.toLowerCase() === localSha.toLowerCase()) throw new Error('the push carries no new commits');
    if (!Array.isArray(manifestPaths) || !manifestPaths.every(normalPath)) throw new Error('malformed manifest paths');
    if (!Array.isArray(excludedDocuments) || !excludedDocuments.every(normalPath)) throw new Error('malformed linked instruction paths');
    // A read of `bytes` asks the runner for the output as a Buffer rather than UTF-8 text.
    const readGit = (args, refusal, bytes = false) => {
      const result = git(['--no-replace-objects', ...args], bytes);
      if (result.status !== 0 || result.error || result.signal || (bytes ? !Buffer.isBuffer(result.stdout) : typeof result.stdout !== 'string')) {
        throw new Error(`${refusal}: ${result.error?.message || result.stderr?.trim() || result.signal || `Git exit ${result.status}`}`);
      }
      return result.stdout;
    };
    const entryAt = (commit, path) => {
      const output = readGit(['ls-tree', '-z', '--full-tree', commit, '--', path], 'reading a tree entry failed');
      if (!output) return undefined;
      const [, mode, oid, listed] = output.match(/^(\d{6}) \w+ ([0-9a-f]+)\t([^\0]*)\0$/) ?? [];
      if (listed !== path || oid.length !== localSha.length) throw new Error('malformed or truncated tree entry listing');
      return { mode, oid };
    };
    // Git's output reaches this gate as UTF-8 text, so bytes are exact only where they hash back to their object ID.
    const bytesOf = (path, oid) => {
      const data = Buffer.from(readGit(['cat-file', 'blob', oid], 'reading a file failed'), 'utf8');
      if (blobId(data, oid.length) !== oid) throw new Error(`${path} is not UTF-8 text, so it cannot be compared byte for byte`);
      return data;
    };
    const blobOf = (oid) => readGit(['cat-file', 'blob', oid], 'reading a file failed', true);
    readGit(['merge-base', '--is-ancestor', remoteSha, localSha], 'the push is not a fast-forward of main or Git could not check it');
    const listing = readGit(['rev-list', '--parents', `${remoteSha}..${localSha}`], 'listing pushed commits failed');
    if (!listing) throw new Error('the push carries no new commits');
    if (!listing.endsWith('\n')) throw new Error('malformed or truncated pushed commit listing');
    const commits = listing.slice(0, -1).split('\n').map((line) => line.split(' '));
    if (commits.some((row) => row.length < 2 || row.some((id) => !objectId.test(id) || id.length !== localSha.length))) {
      throw new Error('malformed pushed commit or parent object IDs');
    }
    let changed = false;
    for (const [commit, ...parents] of commits) {
      // A merge may restore code from its first parent while rolling back another parent.
      for (const parent of parents) {
        const output = readGit(['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', '--no-renames', '--ignore-submodules=none', parent, commit, '--'], 'listing changed paths failed');
        if (output && !output.endsWith('\0')) throw new Error('malformed or truncated changed path listing');
        const paths = output ? output.slice(0, -1).split('\0') : [];
        if (paths.some((path) => !path)) throw new Error('malformed changed path listing');
        const refusals = paths.includes(SETTINGS_PATH)
          ? settingsSaveRefusals(paths, parent, commit, { entryAt, bytesOf, blobOf })
          : docsRouteRefusals(paths, manifestPaths, excludedDocuments);
        if (refusals.length) throw new Error(refusals.map(({ path, reason }) => `refused ${JSON.stringify(path)}: ${reason}`).join('\n'));
        changed ||= paths.length > 0;
      }
    }
    if (!changed) throw new Error('the push carries no documentation change');
    const treeAt = (revision) => {
      const output = readGit(['rev-parse', '--verify', revision], 'reading a tree failed');
      if (!output.endsWith('\n') || !objectId.test(output.slice(0, -1)) || output.length !== localSha.length + 1) {
        throw new Error('malformed or truncated tree object ID');
      }
      return output;
    };
    if (treeAt(`${localSha}^{tree}`) !== treeAt('HEAD^{tree}')) throw new Error('the pushed commit is not the checked-out content');
    readGit(['diff', '--quiet', '--ignore-submodules=none', '--'], 'the working tree has uncommitted changes or Git could not check it');
    readGit(['diff', '--cached', '--quiet', '--ignore-submodules=none', '--'], 'the index has uncommitted changes or Git could not check it');
    return { status: 0, diagnostics: [] };
  } catch (error) {
    return { status: 1, diagnostics: [`docs-route: ${/** @type {Error} */ (error).message}; use the pull request route.`] };
  }
}

if (import.meta.main) {
  try {
    const [remoteSha, localSha, ...excludedDocuments] = process.argv.slice(2);
    const manifestPaths = readManifest(process.cwd()).entries.map(({ path }) => path);
    const result = runDirectDocsGate(remoteSha, localSha, excludedDocuments, {
      git: (args, bytes) => (bytes ? spawnSync('git', args) : spawnSync('git', args, { encoding: 'utf8' })),
      manifestPaths,
    });
    for (const diagnostic of result.diagnostics) console.error(diagnostic);
    process.exitCode = result.status;
  } catch (error) {
    console.error(`docs-route: ${/** @type {Error} */ (error).message}; use the pull request route.`);
    process.exitCode = 1;
  }
}
