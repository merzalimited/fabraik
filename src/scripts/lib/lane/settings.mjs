// settings.mjs — the lane engine's settings recognizers, and the judges they run, moved intact from the two gate
// helpers the lane engine replaced; only their interfaces changed.
//
//   settingsSave   claims a change to the settings file by the judge the policy's `settingsSave` selects: `render`, an
//                  adopter's save whose other paths are exactly the seats and manifest the settings render, or
//                  `seat-files`, this repository's save whose other paths are a setting-only seat change
//   seatSetting    claims a setting-only seat change: seat files, their sources and the manifest
//
// A seat file, with its source under src/, qualifies when the two are identical at both commits and only model, effort or
// turn-limit lines of its settings block changed, and the manifest when only the hashes of those seat files did. A change
// is setting-only when each seat is within the seat policy, recorded in the pushed manifest by the hash of its new bytes,
// and keeps every setting its old text carried, each once in the plain form. A settings save is a regular non-executable
// file at the pushed commit and absent or one at its parent, which the workflow's settings reader reads on both sides,
// whose pushed side is the settings save's own serialization, which changes at least one setting, and whose every
// changed setting is Tier 2 by settingsChangeTiers in runtimes.mjs. Where defaultJobRuntime changes, the settings file
// is the only changed path and every other stored key and value is the parent's. Its refusals quote nothing of either
// text.
//
// The recognizers read only through the classifier's context: settingsAt(commit), entryAt(commit, path) and readBlob(oid).

import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { checkAgentSource, checkCodexAgentSource, checkSeatPolicy } from '../check-agents.mjs';
import { MANIFEST_PATH, parseManifest, renderedSeats } from '../factory-sync.mjs';
import { readSettingsHeader, settingsChangeTiers, SETTINGS_PATH } from '../runtimes.mjs';
import { parseSettings, seatSettingValues, seatsRecord } from '../seat-settings.mjs';

const SOURCE_ROOT = 'src/';
const HASH_LINE = /^      "sha256": "[0-9a-f]{64}"$/;
const COMPANION_REASON = 'beside the settings file, only a setting-only seat change is admitted';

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
 * The refused paths, each with the first rule it fails: a seat file and its source by the seat rules, the manifest by
 * the hashes of the admitted seats, and any other path by `otherReason(path)`, a reason or null. `blobs(path)` returns
 * `{ before, after }`, each side the file's text at that commit or null where it is not a regular non-executable file;
 * it is asked only for a seat file, its source and the manifest.
 */
function seatPathRefusals(paths, blobs, otherReason) {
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
    else reason = otherReason(path);
    return reason ? [{ path, reason }] : [];
  });
}

/**
 * Whether paths `seatPathRefusals` admitted are a setting-only seat change: only seat files, their
 * sources and the manifest, at least one seat, each seat's new text within the seat policy, recorded
 * in the pushed manifest by its sha256 and keeping every setting its old text carried, each exactly once
 * in the plain form with maxTurns a safe integer. A pushed manifest that is absent, unparsable, holds no entry
 * list or no entry for a seat gives false; a failed read of it throws, as in `seatPathRefusals`.
 */
function settingOnlySeatChange(paths, blobs) {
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
 * The refusals of the companions of a settings save: none admits them, that is, they are a setting-only seat change.
 * `blobs` is as in `seatPathRefusals`.
 */
function companionRefusals(companions, blobs) {
  if (companions.length === 0 || settingOnlySeatChange(companions, blobs)) return [];
  return companions.map((path) => ({ path, reason: COMPANION_REASON }));
}

/**
 * The settings file's text, decoded strictly so no byte is read as another. Bytes that are not UTF-8 hold no settings
 * file, so they are judged as the empty text, which the reader refuses. A byte-order mark is kept, as the app keeps it,
 * so the reader refuses the file as the app does.
 */
export function decodeSettingsText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return '';
    throw error;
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

const SAVED_ALONE = 'defaultJobRuntime is saved alone';
const changesDefaultJobRuntime = (tiers) => tiers.some(({ key }) => key === 'defaultJobRuntime');

// Why a change of defaultJobRuntime beside the `companions` paths is refused, or null: it is saved only on its own.
// coordinator.mjs keeps its own copy for the activation hold, which reads through git and requires the file on both sides.
function savedAloneReason(before, after, companions) {
  const others = (text) => {
    const { defaultJobRuntime, ...rest } = readSettingsHeader(text, SETTINGS_PATH).settings;
    return rest;
  };
  return companions.length === 0 && isDeepStrictEqual(others(before), others(after)) ? null : SAVED_ALONE;
}

/**
 * Why a change to the settings file beside the `companions` paths is no settings save, or null where it is one. Each
 * side is the file's text at that commit, undefined where the commit has none and null where its entry is not a regular
 * non-executable file.
 */
function settingsRefusalReason({ before, after }, companions) {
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
  if (beyond) return `${beyond.key} changes at Tier ${beyond.tier}, and only a Tier 2 change is a settings save`;
  return changesDefaultJobRuntime(tiers) ? savedAloneReason(before, after, companions) : null;
}

const REGULAR_MODES = ['100644', '100755'];

// Git's object ID of a blob holding `data`, in the hash its object IDs of `length` characters use.
const blobId = (data, length) => createHash(length === 40 ? 'sha1' : 'sha256').update(`blob ${data.length}\0`).update(data).digest('hex');

/**
 * The refusals of a change from `parent` to `commit` that touches the settings file, whose changed paths are `paths`;
 * none admits it as a settings save. `settingsAt(commit)` gives the settings file's text at a commit, undefined where
 * it has none and null where its entry is not a regular non-executable file. `entryAt(commit, path)` gives a path's
 * { mode, oid } at a commit or undefined where it has none, `bytesOf(path, oid)` its exact bytes where they are UTF-8
 * text, and `blobOf(oid)` its bytes as they are, since a seat's charter need not be UTF-8.
 */
function settingsSaveRefusals(paths, parent, commit, { settingsAt, entryAt, bytesOf, blobOf }) {
  const refused = (reason) => [{ path: SETTINGS_PATH, reason }];
  const texts = [];
  for (const [side, at] of [['before', parent], ['after', commit]]) {
    const text = settingsAt(at);
    if (text === null) return refused(`not a regular non-executable file on the ${side} side`);
    texts.push(text);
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
  if (changesDefaultJobRuntime(tiers)) {
    const alone = savedAloneReason(texts[0], texts[1], paths.filter((path) => path !== SETTINGS_PATH));
    return alone ? refused(alone) : [];
  }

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

// A file's text at a diff's two commits, as seatPathRefusals reads it: latin1, one byte per character, so equal text
// means equal bytes; only a regular non-executable file has text to judge, since a symlink or an executable bit changes
// what the entry is without changing a line.
function blobsOf({ diff, context }) {
  const textAt = (commit, path) => {
    const entry = context.entryAt(commit, path);
    return entry?.mode === '100644' ? context.readBlob(entry.oid).toString('latin1') : null;
  };
  return (path) => ({ before: textAt(diff.base, path), after: textAt(diff.head, path) });
}

// The `seat-files` judge: the settings file's own refusal, the refusals of its seat companions, and the companion rule.
function seatFilesRefusals(paths, scope) {
  const { diff, context } = scope;
  const companions = paths.filter((path) => path !== SETTINGS_PATH);
  const reason = settingsRefusalReason({ before: context.settingsAt(diff.base), after: context.settingsAt(diff.head) }, companions);
  const blobs = blobsOf(scope);
  const refusals = [...(reason ? [{ path: SETTINGS_PATH, reason }] : []), ...seatPathRefusals(companions, blobs, () => COMPANION_REASON)];
  return refusals.length === 0 ? companionRefusals(companions, blobs) : refusals;
}

// The `render` judge, over the context's reads.
function renderRefusals(paths, scope) {
  const { diff, context } = scope;
  // The context's bytes are exact, so text is exact where it decodes back to them.
  const bytesOf = (path, oid) => {
    const data = context.readBlob(oid);
    if (!data.equals(Buffer.from(data.toString('utf8')))) throw new Error(`${path} is not UTF-8 text, so it cannot be compared byte for byte`);
    return data;
  };
  return settingsSaveRefusals(paths, diff.base, diff.head, {
    settingsAt: (commit) => context.settingsAt(commit),
    entryAt: (commit, path) => context.entryAt(commit, path),
    bytesOf,
    blobOf: (oid) => context.readBlob(oid),
  });
}

// `alone` is the refusal a claimed save of defaultJobRuntime owes where another judged diff holds any other change.
export const settingsSave = {
  kind: 'settings-save',
  lane: 'code',
  recognize(entries, scope) {
    if (!entries.some(({ path }) => path === SETTINGS_PATH)) return { claimed: [], refusals: [] };
    const paths = entries.map(({ path }) => path);
    const refusals = scope.policy.settingsSave === 'render' ? renderRefusals(paths, scope) : seatFilesRefusals(paths, scope);
    if (refusals.length > 0) return { claimed: [], refusals };
    const { diff, context } = scope;
    const tiers = settingsChangeTiers(context.settingsAt(diff.base), context.settingsAt(diff.head));
    return { claimed: entries, refusals, ...(changesDefaultJobRuntime(tiers) && { alone: { path: SETTINGS_PATH, reason: SAVED_ALONE } }) };
  },
};

export const seatSetting = {
  kind: 'seat-setting',
  lane: 'document',
  recognize(entries, scope) {
    const changes = entries.filter(({ path }) => seatOf(path) || path === MANIFEST_PATH);
    if (!changes.some(({ path }) => seatOf(path))) return { claimed: [], refusals: [] };
    const paths = changes.map(({ path }) => path);
    const blobs = blobsOf(scope);
    let refusals = seatPathRefusals(paths, blobs, () => null);
    if (refusals.length === 0 && !settingOnlySeatChange(paths, blobs)) {
      refusals = paths.map((path) => ({ path, reason: 'not a setting-only seat change' }));
    }
    return { claimed: refusals.length === 0 ? changes : [], refusals };
  },
};
