// docs-route.mjs — which changed paths may reach main without a pull request. A fail-closed
// allowlist: a path qualifies only as a documentation location, of a documentation or media type,
// and outside every exclusion. Two kinds of path are judged by their changed lines instead: a seat
// file, with its source under src/, qualifies when the two are identical at both commits and only
// model, effort or turn-limit lines of its settings block changed, and the manifest when only the
// hashes of those seat files did. An admitted change is also setting-only when it is only seat files,
// their sources and the manifest, each seat within the seat policy, recorded in the pushed manifest by the
// hash of its new bytes, and keeping every setting its old text carried, each once in the plain form.
// The settings file is judged by its settings instead: a change to it is a settings save when it is a regular
// non-executable file at the pushed commit and absent or one at its parent, the workflow's settings reader reads both sides, the pushed side is
// the settings save's own serialization, it changes at least one setting and every setting it changes is Tier 2 by
// settingsChangeTiers in runtimes.mjs, `seats` is unchanged, and every other changed path is a setting-only seat change. Its refusals
// quote nothing of either text. scripts/gates/pre-push-main pipes the pushed paths to the CLI below.
//
// CLI: `docs-route.mjs <before commit> <after commit>`, newline-separated paths on stdin; prints each
// refusal to stderr; exits 1 when any path is refused, none was given, the manifest cannot be read or
// git cannot read a judged file, else 0. An admitted settings save prints `settings` on stdout, any other
// admitted setting-only change prints `setting-only`, and nothing else ever reaches stdout. The seat and settings
// judges are lane/settings.mjs's.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MANIFEST_PATH } from './factory-sync.mjs';
import { companionRefusals, decodeSettingsText, seatPathRefusals, settingOnlySeatChange, settingsRefusalReason } from './lane/settings.mjs';
import { SETTINGS_PATH } from './runtimes.mjs';

const ROOT_DOCUMENTS = new Set(['README.md', 'GLOSSARY.md']);
const EXTENSIONS = new Set(['md', 'txt', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'mp4', 'mov', 'webm', 'pdf']);
const INSTRUCTION_DOCUMENTS = new Set([
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/DESIGN-SYSTEM-SITE.md',
  'docs/DESIGN-SYSTEM-HERDR.md',
  'docs/DESIGN-SYSTEM-VIEWS.md',
  'docs/ISSUE-TRACKER.md',
  'docs/DOC-SWEEP.md',
  'docs/SWEEP-TRIAGE.md',
  'docs/LOCAL-CI.md',
  'docs/DOCS-CREDENTIAL.md',
]);

function refusalReason(path, sharedFiles) {
  if (!path.startsWith('docs/') && !ROOT_DOCUMENTS.has(path)) return 'outside the documentation locations';
  const extension = path.match(/\.([^./]+)$/)?.[1].toLowerCase();
  if (!EXTENSIONS.has(extension)) return 'not a documentation or media file type';
  if (INSTRUCTION_DOCUMENTS.has(path)) return 'an instruction document';
  if (sharedFiles.has(path)) return 'a shared factory file';
  return null;
}

/**
 * The refused paths, each with the first rule it fails; an empty list admits them all.
 * `blobs(path)` returns `{ before, after }`, each side the file's text at that commit or null where
 * it is not a regular non-executable file; it is asked only for a seat file, its source and the manifest.
 */
export function docsRouteRefusals(paths, manifestPaths, blobs) {
  const sharedFiles = new Set(manifestPaths);
  return seatPathRefusals(paths, blobs, (path) => refusalReason(path, sharedFiles));
}

export { settingOnlySeatChange };

if (import.meta.main) {
  const [before, after] = process.argv.slice(2);
  // Only a regular non-executable file has text to judge: a symlink or an executable bit changes
  // what the entry is without changing a line. latin1 is one byte per character, so equal text
  // means equal bytes.
  const read = (args, commit, path) => {
    const result = spawnSync('git', args, { encoding: 'latin1' });
    if (result.status !== 0) throw new Error(`cannot read ${path} at ${commit} (${result.error?.message || result.stderr.trim() || result.signal || `git exit ${result.status}`})`);
    return result.stdout;
  };
  const blobAt = (commit, path) => {
    const oid = read(['ls-tree', commit, '--', path], commit, path).match(/^100644 blob ([0-9a-f]+)\t/)?.[1];
    return oid ? read(['cat-file', 'blob', oid], commit, path) : null;
  };
  let manifestPaths;
  // An unreadable manifest refuses: an empty list in its place would admit a shared document.
  try {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL(`../../${MANIFEST_PATH}`, import.meta.url)), 'utf8'));
    manifestPaths = manifest.entries.map((entry) => entry.path);
  } catch (error) {
    console.error(`docs-route: cannot read ${MANIFEST_PATH} (${/** @type {Error} */ (error).message}); use the pull request route.`);
    process.exit(1);
  }
  // The settings file's text, decoded strictly so no byte is read as another; undefined where the commit has none.
  const settingsAt = (commit) => {
    const listing = read(['ls-tree', commit, '--', SETTINGS_PATH], commit, SETTINGS_PATH);
    if (listing === '') return undefined;
    const oid = listing.match(/^100644 blob ([0-9a-f]+)\t/)?.[1];
    if (!oid) return null;
    return decodeSettingsText(Buffer.from(read(['cat-file', 'blob', oid], commit, SETTINGS_PATH), 'latin1'));
  };
  const paths = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const blobs = (path) => ({ before: blobAt(before, path), after: blobAt(after, path) });
  let refusals;
  let verdict;
  try {
    if (paths.includes(SETTINGS_PATH)) {
      const companions = paths.filter((path) => path !== SETTINGS_PATH);
      const reason = settingsRefusalReason({ before: settingsAt(before), after: settingsAt(after) });
      refusals = [...(reason ? [{ path: SETTINGS_PATH, reason }] : []), ...docsRouteRefusals(companions, manifestPaths, blobs)];
      if (refusals.length === 0) refusals = companionRefusals(companions, blobs);
      verdict = 'settings';
    } else {
      refusals = docsRouteRefusals(paths, manifestPaths, blobs);
      if (paths.length > 0 && refusals.length === 0 && settingOnlySeatChange(paths, blobs)) verdict = 'setting-only';
    }
  } catch (error) {
    console.error(`docs-route: ${/** @type {Error} */ (error).message}; use the pull request route.`);
    process.exit(1);
  }
  if (paths.length === 0) console.error('docs-route: no changed paths to admit.');
  for (const { path, reason } of refusals) console.error(`docs-route: refused ${path}: ${reason}.`);
  if (paths.length === 0 || refusals.length > 0) {
    console.error('docs-route: only qualifying documentation, media, setting-only seat changes and settings saves reach main directly; use the pull request route.');
    process.exit(1);
  }
  if (verdict) console.log(verdict);
}
