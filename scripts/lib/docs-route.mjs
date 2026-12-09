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
// admitted setting-only change prints `setting-only`, and nothing else ever reaches stdout.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkAgentSource, checkCodexAgentSource, checkSeatPolicy } from './check-agents.mjs';
import { settingsChangeTiers, SETTINGS_PATH } from './runtimes.mjs';
import { parseSettings, seatSettingValues } from './seat-settings.mjs';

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

const MANIFEST_PATH = '.agents/factory-manifest.json';
const SOURCE_ROOT = 'src/';
const HASH_LINE = /^      "sha256": "[0-9a-f]{64}"$/;

// A setting value is one bare or double-quoted token: a quote, space, `#` or carriage return could
// open a string or comment that swallows the lines after it. `line` is the whole admitted line and
// `key` any assignment to that setting, so a second, differently spaced one is still counted.
const SEAT_KINDS = [
  {
    path: /^\.claude\/agents\/[\w-]+\.md$/,
    settings: [
      { line: /^model: [A-Za-z0-9][\w.-]*$/, key: /^model:/ },
      { line: /^effort: [A-Za-z0-9][\w.-]*$/, key: /^effort:/ },
      { line: /^maxTurns: [1-9]\d*$/, key: /^maxTurns:/ },
    ],
    blockEnd: (lines) => (lines[0] === '---' ? lines.indexOf('---', 1) : -1),
    check: checkAgentSource,
  },
  {
    path: /^\.codex\/agents\/[\w-]+\.toml$/,
    settings: [
      { line: /^model = "[A-Za-z0-9][\w.-]*"$/, key: /^model\s*=/ },
      { line: /^model_reasoning_effort = "[A-Za-z0-9][\w.-]*"$/, key: /^model_reasoning_effort\s*=/ },
    ],
    blockEnd: (lines) => lines.findIndex((line) => line.startsWith('developer_instructions')),
    valueOnly: true,
    check: checkCodexAgentSource,
  },
];

function seatRefusalReason(kind, path, { before, after }) {
  const beyondSettings = 'a seat file changed beyond its setting lines';
  if (before === null || after === null || before === after) return beyondSettings;
  const was = before.split('\n');
  const now = after.split('\n');
  const end = kind.blockEnd(now);
  // A setting that may be added, removed or moved leaves no trace; one that may change in value only
  // keeps its place as its own descriptor, which no line of text equals.
  const settingsMasked = (lines, blockEnd) => lines.flatMap((line, i) => {
    const setting = i < blockEnd ? kind.settings.find((candidate) => candidate.line.test(line)) : undefined;
    if (!setting) return [line];
    return kind.valueOnly ? [setting] : [];
  });
  const kept = settingsMasked(was, kind.blockEnd(was));
  const keeps = settingsMasked(now, end);
  if (kept.length !== keeps.length || kept.some((line, i) => line !== keeps[i])) return beyondSettings;
  if (kind.settings.some(({ key }) => now.filter((line, i) => i < end && key.test(line)).length > 1)) return beyondSettings;
  if (kind.check(path, after).length > 0) return 'a seat file scripts/lib/check-agents.mjs refuses';
  return null;
}

function seatOf(path) {
  const installed = path.startsWith(SOURCE_ROOT) ? path.slice(SOURCE_ROOT.length) : path;
  const kind = SEAT_KINDS.find((candidate) => candidate.path.test(installed));
  return kind ? { installed, kind } : null;
}

function seatPairRefusalReason({ installed, kind }, blobs) {
  const copy = blobs(installed);
  const source = blobs(`${SOURCE_ROOT}${installed}`);
  if (source.before !== copy.before || source.after !== copy.after) return 'a seat file whose source and installed copy differ';
  return seatRefusalReason(kind, installed, copy);
}

/** True when the two texts differ and every differing line is one `mayDiffer` allows, line for line. */
function rewrittenInPlace({ before, after }, mayDiffer) {
  if (before === null || after === null || before === after) return false;
  const was = before.split('\n');
  const now = after.split('\n');
  return was.length === now.length && was.every((line, i) => line === now[i] || mayDiffer(was, i, now[i]));
}

function manifestRefusalReason(blob, admittedSeats) {
  const seatPathLines = new Set(admittedSeats.map((seat) => `      "path": ${JSON.stringify(seat)},`));
  const hashOfAdmittedSeat = (was, i, line) => HASH_LINE.test(was[i]) && HASH_LINE.test(line) && seatPathLines.has(was[i - 1]);
  return rewrittenInPlace(blob, hashOfAdmittedSeat) ? null : 'a manifest change beyond the hashes of setting-only seat files';
}

/**
 * The refused paths, each with the first rule it fails; an empty list admits them all.
 * `blobs(path)` returns `{ before, after }`, each side the file's text at that commit or null where
 * it is not a regular non-executable file; it is asked only for a seat file, its source and the manifest.
 */
export function docsRouteRefusals(paths, manifestPaths, blobs) {
  const sharedFiles = new Set(manifestPaths);
  const seatReasons = new Map();
  for (const path of paths) {
    const seat = seatOf(path);
    if (seat && !seatReasons.has(seat.installed)) seatReasons.set(seat.installed, seatPairRefusalReason(seat, blobs));
  }
  const admittedSeats = [...seatReasons].filter(([, reason]) => reason === null).map(([installed]) => installed);
  return paths.flatMap((path) => {
    const seat = seatOf(path);
    let reason;
    if (seat) reason = seatReasons.get(seat.installed);
    else if (path === MANIFEST_PATH) reason = manifestRefusalReason(blobs(path), admittedSeats);
    else reason = refusalReason(path, sharedFiles);
    return reason ? [{ path, reason }] : [];
  });
}

/**
 * Whether paths `docsRouteRefusals` admitted are a setting-only seat change: only seat files, their
 * sources and the manifest, at least one seat, each seat's new text within the seat policy, recorded
 * in the pushed manifest by its sha256 and keeping every setting its old text carried, each exactly once
 * in the plain form with maxTurns a safe integer. A pushed manifest that is absent, unparsable, holds no entry
 * list or no entry for a seat gives false; a failed read of it throws, as in `docsRouteRefusals`.
 */
export function settingOnlySeatChange(paths, blobs) {
  const seats = paths.map(seatOf);
  if (!seats.some(Boolean) || paths.some((path, i) => !seats[i] && path !== MANIFEST_PATH)) return false;
  const pushedManifest = blobs(MANIFEST_PATH).after;
  if (pushedManifest === null) return false;
  let manifest;
  try {
    manifest = JSON.parse(pushedManifest);
  } catch {
    return false;
  }
  const entries = manifest?.entries;
  if (!Array.isArray(entries)) return false;
  return seats.filter(Boolean).every(({ installed }) => {
    const { before, after } = blobs(installed);
    if (before === null) return false;
    // latin1 is one byte per character, so the hash is over the file's bytes, as the manifest's is.
    const hash = createHash('sha256').update(after, 'latin1').digest('hex');
    return checkSeatPolicy(installed, after).length === 0 && entries.find((entry) => entry?.path === installed)?.sha256 === hash && keepsSettings(installed, before, after);
  });
}

// Whether the new text carries, in the plain form, exactly the settings the old text carried.
function keepsSettings(installed, before, after) {
  try {
    const kept = Object.keys(seatSettingValues(installed, Buffer.from(before, 'latin1')));
    const now = Object.keys(seatSettingValues(installed, Buffer.from(after, 'latin1')));
    return kept.length === now.length && kept.every((name) => now.includes(name));
  } catch {
    return false;
  }
}

/**
 * Why one side of a settings change is not a file the workflow's settings reader reads, or the pushed side not the
 * settings save's own serialization, or null where neither holds. Undefined text is a parent with no file. It quotes no
 * part of either text.
 */
function unreadSettingsSide(before, after) {
  for (const [side, text] of [['before', before], ['after', after]]) {
    try {
      parseSettings(text, SETTINGS_PATH);
    } catch {
      return `the ${side} side is not a settings file this copy of the shared workflow reads`;
    }
  }
  return after === `${JSON.stringify(JSON.parse(after), null, 2)}\n` ? null : 'the after side is not in the form the settings save writes';
}

/**
 * Why a change to the settings file is no settings save, or null where it is one. Each side is the file's text at
 * that commit, undefined where the commit has none and null where its entry is not a regular non-executable file.
 */
function settingsRefusalReason({ before, after }) {
  if (before === null || after === null) return `not a regular non-executable file on the ${before === null ? 'before' : 'after'} side`;
  if (after === undefined) return 'the after side has no settings file, which the settings save always writes';
  const unread = unreadSettingsSide(before, after);
  if (unread) return unread;
  let tiers;
  try {
    tiers = settingsChangeTiers(before, after);
  } catch (error) {
    return /** @type {Error} */ (error).message;
  }
  if (tiers.length === 0) return 'the settings file changes no setting';
  if (tiers.some(({ key }) => key === 'seats')) return 'a change to seats, which this repository makes in its seat files';
  const beyond = tiers.find(({ tier }) => tier !== 2);
  return beyond ? `${beyond.key} changes at Tier ${beyond.tier}, and only a Tier 2 change is a settings save` : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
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
    try {
      // A byte-order mark is kept, as the app keeps it, so the reader refuses the file as the app does.
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(read(['cat-file', 'blob', oid], commit, SETTINGS_PATH), 'latin1'));
    } catch (error) {
      // Bytes that are not UTF-8 hold no settings file, so they are judged as the empty text, which the reader refuses.
      if (error instanceof TypeError) return '';
      throw error;
    }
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
      if (refusals.length === 0 && companions.length > 0 && !settingOnlySeatChange(companions, blobs)) {
        refusals = companions.map((path) => ({ path, reason: 'beside the settings file, only a setting-only seat change is admitted' }));
      }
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
