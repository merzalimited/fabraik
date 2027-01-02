// classify.mjs — the lane of a change: each complete diff of a push or a pull request reduces to a lane, a route and a
// separate direct answer. It is pure: every read goes through the injected context, and it fails closed.
//
//   classify({ diffs, policy, context }) -> { lane, route, direct, kinds, reasons }
//
// `diffs` is every per-parent diff, then the aggregate diff last, each `{ base, head, entries }`. An entry is the one
// shape parseRawDiff returns. `policy` is a parsed and selected policy (policy.mjs). `context` supplies
// readBlob(id), instructionChain(foldedPath), manifestAt(commit), foldCollision(commit, path), settingsAt(commit) and
// entryAt(commit, path). settingsAt gives the settings file's text as the moved judge decodes it, undefined where the
// commit has none and null where it is not a regular non-executable file; entryAt gives `{ mode, oid }` for a path in
// the commit's tree or undefined where it has none, with the bytes through readBlob(oid). An optional `tooLarge` lists
// the instruction files left unread on any judged tree, too large or a symlink; while it holds one, every prose path
// is refused.
// Malformed input throws; an entry of the right shape whose path is unsafe is `code`, never a throw.
//
// Recognizers claim entries in registry order, each seeing only what the earlier ones left. An unclaimed entry, a
// refusal, an unsafe path, a symlink, a gitlink, an executable file, a type change and a path that collides once folded
// are each `code`, and so is a change where a recognizer returns `alone`, the refusal its claim owes beside any other
// change, for one diff and not for another that has entries. The lane is the highest rank across every diff; the route
// is the one effective verdict callers use; direct is the policy's answer for the direct route, kept separate from
// both. A claimed path whose kind the policy does not take directly, and which has no other reason, carries that as its
// reason. The route `light-code` is a code-lane change whose every entry the light-code recognizer claimed with nothing
// refused or unclaimed; it is never direct.

import { proseRefusal, rasterRefusal, sourceRefusal, svgRefusal } from './content.mjs';
import { seatSetting, settingsSave } from './settings.mjs';

// The one command whose NUL-terminated output parseRawDiff reads; every judged diff uses it.
//   git --no-replace-objects -c core.quotePath=false diff-tree -r -z --raw --no-renames --no-abbrev --ignore-submodules=none <a> <b>

const STATUSES = new Set(['A', 'M', 'D', 'T']);
const MODE = /^[0-7]{6}$/;
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ABSENT_MODE = '000000';
const ENTRY_KEYS = 'newId,newMode,oldId,oldMode,path,status';
const HEADER = /^:(\S+) (\S+) (\S+) (\S+) (\S+)$/;
// eslint-disable-next-line no-control-regex -- a path holding a control character is unsafe
const UNSAFE_CHARACTER = /[\u0000-\u001f\u007f\\:]/;

const RANKS = ['document', 'code', 'sign-off'];
const MANIFEST_PATH = '.agents/factory-manifest.json';
const SOURCE_PREFIX = 'src/';
const ASSET_EXTENSIONS = new Set(['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp']);
const PROSE_EXTENSIONS = new Set(['md', 'txt']);
const LIGHT_EXTENSIONS = new Set(
  'js mjs cjs ts mts cts jsx tsx py go rs rb java kt swift cs php css scss html vue svelte'.split(' '),
);
// A build or tool configuration file, run by its tool rather than reviewed as source.
const BUILD_FILE = /^(?:setup|noxfile|fabfile|gulpfile|gruntfile)\.|\.config\.[^./]+$|^(?:package\.swift|build\.rs)$/i;
const TEST_FILES = [/\.(?:test|spec)\.[^./]+$/, /^test_.+\.py$/, /_test\.[^./]+$/];
const TEST_FOLDERS = new Set(['test', 'tests', '__tests__', 'spec', 'specs']);

// The guard floor, folded: the lane engine, its imports and its policy, the gates, the hooks and the workflows. A path
// matches as written or with `src/` stripped.
const GUARD_PATHS = new Set([
  'scripts/lane.mjs',
  '.agents/lane-policy.json',
  '.claude/settings.json',
  '.codex/hooks.json',
  'scripts/lib/runtimes.mjs',
  'scripts/lib/factory-sync.mjs',
  'scripts/lib/posix-shell.mjs',
  'scripts/lib/check-agents.mjs',
  'scripts/lib/seat-settings.mjs',
]);
const GUARD_FOLDERS = [
  'scripts/lib/lane/',
  'scripts/gates/',
  '.githooks/',
  '.claude/hooks/',
  '.codex/hooks/',
  '.codex/rules/',
  '.agents/plugins/fabraik-guard/',
  '.github/workflows/',
];
const GUARD_TEST_PREFIX = 'scripts/lib/lane-';
const GUARD_TEST_SUFFIX = '.test.mjs';
// The optional threat model, whose accepted risks decide what a security review reports. It matches at the repository
// root only: it is a repository's own page, with no shared source copy under `src/`.
const THREAT_MODEL_PATH = 'docs/threat-model.md';

const fold = (path) => path.normalize('NFC').toLowerCase();

// The path in NFC and case-folded, or null when it is unsafe: a control character, `\` or `:`, a leading or trailing
// `/`, or an empty, `.`, `..` or `.git` segment.
export function normalPath(path) {
  if (UNSAFE_CHARACTER.test(path)) return null;
  const folded = fold(path);
  return folded.split('/').some((segment) => ['', '.', '..', '.git'].includes(segment)) ? null : folded;
}

function checkEntry(entry) {
  const shaped =
    entry !== null &&
    typeof entry === 'object' &&
    Object.keys(entry).sort().join(',') === ENTRY_KEYS &&
    STATUSES.has(entry.status) &&
    MODE.test(entry.oldMode) &&
    MODE.test(entry.newMode) &&
    OBJECT_ID.test(entry.oldId) &&
    OBJECT_ID.test(entry.newId) &&
    entry.oldId.length === entry.newId.length &&
    typeof entry.path === 'string';
  if (!shaped) throw new Error(`malformed diff entry ${JSON.stringify(entry)}`);
  const zero = '0'.repeat(entry.oldId.length);
  const side = (mode, id, absent) => (absent ? mode === ABSENT_MODE && id === zero : mode !== ABSENT_MODE);
  if (!side(entry.oldMode, entry.oldId, entry.status === 'A') || !side(entry.newMode, entry.newId, entry.status === 'D')) {
    throw new Error(`malformed diff entry ${JSON.stringify(entry)}: its sides do not fit status ${entry.status}`);
  }
}

// The entries of a raw diff, every path verbatim. Throws on a malformed or truncated record, which includes a rename
// or copy status.
export function parseRawDiff(raw) {
  if (raw === '') return [];
  const fields = raw.split('\0');
  if (fields.pop() !== '' || fields.length % 2 !== 0) throw new Error('truncated raw diff: a record lacks its path or its terminating NUL');
  const entries = [];
  for (let index = 0; index < fields.length; index += 2) {
    const header = HEADER.exec(fields[index]);
    if (!header) throw new Error(`malformed raw diff record ${JSON.stringify(fields[index])}`);
    const [, oldMode, newMode, oldId, newId, status] = header;
    const entry = { status, oldMode, newMode, oldId, newId, path: fields[index + 1] };
    checkEntry(entry);
    entries.push(entry);
  }
  return entries;
}

const extensionOf = (folded) => folded.match(/\.([^./]+)$/)?.[1] ?? '';
const plainFile = (entry) =>
  entry.status !== 'T' && [entry.oldMode, entry.newMode].every((mode) => mode === ABSENT_MODE || mode === '100644');

// Why an entry no recognizer claimed is code.
function unclaimedReason(entry) {
  if (entry.status === 'T') return 'a type change';
  const modes = [entry.oldMode, entry.newMode];
  if (modes.includes('120000')) return 'a symlink';
  if (modes.includes('160000')) return 'a gitlink';
  if (modes.includes('100755')) return 'an executable file';
  return 'no recognizer claims it';
}

function guarded(folded) {
  if (folded === THREAT_MODEL_PATH) return true;
  const forms = folded.startsWith(SOURCE_PREFIX) ? [folded, folded.slice(SOURCE_PREFIX.length)] : [folded];
  return forms.some(
    (form) =>
      GUARD_PATHS.has(form) ||
      GUARD_FOLDERS.some((folder) => form.startsWith(folder)) ||
      (form.startsWith(GUARD_TEST_PREFIX) && form.endsWith(GUARD_TEST_SUFFIX)),
  );
}

// A location is an exact path or a folder ending `/`; both sides are folded.
function inLocation(folded, locations) {
  return locations.some((location) => (location.endsWith('/') ? folded.startsWith(fold(location)) : folded === fold(location)));
}

// The folded paths the manifest lists at a commit, or the Error that reading it threw; cached per classify call.
function manifestPaths(scope, commit) {
  if (!scope.manifests.has(commit)) {
    let paths;
    try {
      paths = new Set(scope.context.manifestAt(commit).entries.map(({ path }) => fold(path)));
    } catch (error) {
      paths = /** @type {Error} */ (error);
    }
    scope.manifests.set(commit, paths);
  }
  return scope.manifests.get(commit);
}

// Why the manifest keeps a document entry out of the document lane, or null.
function manifestRefusal(folded, scope) {
  for (const commit of [scope.diff.base, scope.diff.head]) {
    const paths = manifestPaths(scope, commit);
    if (paths instanceof Error) return `the manifest at ${commit} cannot be read`;
    if (paths.has(folded)) return 'a shared file the manifest lists';
  }
  return null;
}

// The manifest is guarded when its entry list gains or loses a guard-floor path, or cannot be parsed on either side.
function guardedManifestChange(scope) {
  const [before, after] = [scope.diff.base, scope.diff.head].map((commit) => manifestPaths(scope, commit));
  if (before instanceof Error || after instanceof Error) return true;
  const guardedOf = (paths) => [...paths].filter(guarded).sort().join('\0');
  return guardedOf(before) !== guardedOf(after);
}

/**
 * @typedef {{ status: string, oldMode: string, newMode: string, oldId: string, newId: string, path: string }} Entry
 * @typedef {{ path: string, reason: string, chain?: string[] }} Reason
 */

// The reviewAssets record at a folded path, or undefined: such an asset is reviewed, never direct.
const reviewAssetAt = (folded, policy) => policy.reviewAssets.find(({ path }) => fold(path) === folded);

const guard = {
  kind: 'guard',
  lane: 'sign-off',
  recognize(entries, scope) {
    const claimed = entries.filter((entry) => {
      const folded = /** @type {string} */ (normalPath(entry.path));
      return guarded(folded) || (folded === MANIFEST_PATH && guardedManifestChange(scope));
    });
    return { claimed, refusals: [] };
  },
};

// The external testing-gaps writer needs the guard floor alone, without loading project policy.
export function touchesGuard(diff, manifestAt) {
  if (diff.entries.some(({ path }) => normalPath(path) === null)) throw new Error('the change holds an unsafe path');
  return guard.recognize(diff.entries, { diff, context: { manifestAt }, manifests: new Map() }).claimed.length > 0;
}

const inertAsset = {
  kind: 'inert-asset',
  lane: 'document',
  recognize(entries, scope) {
    const { policy, context } = scope;
    /** @type {Entry[]} */
    const claimed = [];
    /** @type {Reason[]} */
    const refusals = [];
    for (const entry of entries) {
      const folded = /** @type {string} */ (normalPath(entry.path));
      const extension = extensionOf(folded);
      const review = reviewAssetAt(folded, policy);
      if (!ASSET_EXTENSIONS.has(extension) || !(review || inLocation(folded, policy.assets)) || !plainFile(entry)) continue;
      const refusal =
        manifestRefusal(folded, scope) ?? (entry.status === 'D' ? null : assetRefusal(extension, context.readBlob(entry.newId), review));
      if (refusal) refusals.push({ path: entry.path, reason: refusal });
      else claimed.push(entry);
    }
    return { claimed, refusals };
  },
};

// The stricter of the review cap and the validator's own cap holds, because the review cap is checked first.
function assetRefusal(extension, bytes, review) {
  if (review && bytes.length > review.maxBytes) return `larger than its review cap of ${review.maxBytes} bytes`;
  return extension === 'svg' ? svgRefusal(bytes) : rasterRefusal(extension, bytes);
}

// Why the instruction graph keeps a path out of its kind, or null: while an instruction file is unread every path is
// refused, since its unread edges could reach this one.
function instructionRefusal(folded, context) {
  if (context.tooLarge?.length) return { reason: 'an instruction file the lane cannot read, too large or a symlink' };
  const chain = context.instructionChain(folded);
  return chain === null ? null : { reason: `instruction: ${chain.join(' -> ')}`, chain };
}

const prose = {
  kind: 'prose',
  lane: 'document',
  recognize(entries, scope) {
    const { policy, context } = scope;
    /** @type {Entry[]} */
    const claimed = [];
    /** @type {Reason[]} */
    const refusals = [];
    for (const entry of entries) {
      const folded = /** @type {string} */ (normalPath(entry.path));
      if (!PROSE_EXTENSIONS.has(extensionOf(folded)) || !inLocation(folded, policy.prose) || !plainFile(entry)) continue;
      const instruction = instructionRefusal(folded, context);
      if (instruction) {
        refusals.push({ path: entry.path, ...instruction });
        continue;
      }
      const refusal = manifestRefusal(folded, scope) ?? (entry.status === 'D' ? null : proseRefusal(context.readBlob(entry.newId)));
      if (refusal) refusals.push({ path: entry.path, reason: refusal });
      else claimed.push(entry);
    }
    return { claimed, refusals };
  },
};

function isTest(folded, tests) {
  const segments = folded.split('/');
  const basename = /** @type {string} */ (segments.pop());
  return inLocation(folded, tests) || TEST_FILES.some((pattern) => pattern.test(basename)) || segments.some((segment) => TEST_FOLDERS.has(segment));
}

// Why a source file inside the light-code paths still needs the full code review, or null. Tests are judged on the
// aggregate diff alone: a test new on the branch stays light however its commits edit it, and any change to or deletion
// of a test on main is code, because no line reading proves an edited test still runs its assertions.
function lightRefusal(entry, folded, scope) {
  const { policy, context, diff } = scope;
  if (inLocation(folded, policy.lightCode.surfaces)) return { reason: 'a light-code surface' };
  if (entry.path.includes('\uFFFD')) return { reason: 'a path the lane cannot read exactly' };
  const manifest = manifestRefusal(folded, scope);
  if (manifest) return { reason: manifest };
  const instruction = instructionRefusal(folded, context);
  if (instruction) return instruction;
  const blobs = [entry.status === 'A' ? null : entry.oldId, entry.status === 'D' ? null : entry.newId];
  for (const id of blobs) {
    const source = id === null ? null : sourceRefusal(context.readBlob(id));
    if (source) return { reason: source };
  }
  if (entry.status === 'D' && context.foldCollision(diff.base, entry.path)) return { reason: 'a path that collides with another once folded' };
  if (scope.aggregate && entry.status !== 'A' && isTest(folded, policy.lightCode.tests)) return { reason: 'changes a test on main' };
  return null;
}

const lightCode = {
  kind: 'light-code',
  lane: 'code',
  recognize(entries, scope) {
    const light = scope.policy.lightCode;
    /** @type {Entry[]} */
    const claimed = [];
    /** @type {Reason[]} */
    const refusals = [];
    if (light === undefined) return { claimed, refusals };
    for (const entry of entries) {
      const folded = /** @type {string} */ (normalPath(entry.path));
      const basename = folded.slice(folded.lastIndexOf('/') + 1);
      if (!plainFile(entry) || !inLocation(folded, light.paths) || !LIGHT_EXTENSIONS.has(extensionOf(folded)) || BUILD_FILE.test(basename)) continue;
      const refusal = lightRefusal(entry, folded, scope);
      if (refusal) refusals.push({ path: entry.path, ...refusal });
      else claimed.push(entry);
    }
    return { claimed, refusals };
  },
};

// The one ordered registry.
const RECOGNIZERS = [guard, settingsSave, seatSetting, inertAsset, prose, lightCode];

function checkDiffs(diffs) {
  if (!Array.isArray(diffs) || diffs.length === 0) throw new Error('classify needs a nonempty list of diffs');
  for (const diff of diffs) {
    if (diff === null || typeof diff !== 'object' || typeof diff.base !== 'string' || typeof diff.head !== 'string' || !Array.isArray(diff.entries)) {
      throw new Error('malformed diff: it needs base, head and an entries list');
    }
    for (const entry of diff.entries) checkEntry(entry);
  }
}

const higher = (a, b) => (RANKS.indexOf(a) >= RANKS.indexOf(b) ? a : b);

export function classify({ diffs, policy, context }) {
  checkDiffs(diffs);
  const manifests = new Map();
  /** @type {Reason[]} */
  const reasons = [];
  const seen = new Set();
  const note = (reason) => {
    const key = JSON.stringify([reason.path, reason.reason]);
    if (!seen.has(key)) {
      seen.add(key);
      reasons.push(reason);
    }
  };
  const kinds = new Set();
  const prosePaths = [];
  // Every claimed prose and inert-asset path: the document change a seat change can be mixed with.
  const documentEntries = [];
  let lane = 'document';
  let failed = false;
  let reviewOnly = false;
  /** @type {Reason[]} */
  const notDirect = [];
  /** @type {Map<{ entries: Entry[] }, Reason>} */
  const savedAlone = new Map();

  for (const [index, diff] of diffs.entries()) {
    const scope = { diff, policy, context, manifests, aggregate: index === diffs.length - 1 };
    let remaining = [];
    for (const entry of diff.entries) {
      if (normalPath(entry.path) === null) {
        note({ path: entry.path, reason: 'an unsafe path' });
        failed = true;
        lane = higher(lane, 'code');
      } else remaining.push(entry);
    }
    for (const recognizer of RECOGNIZERS) {
      const { claimed, refusals, alone } = recognizer.recognize(remaining, scope);
      if (alone) savedAlone.set(diff, alone);
      for (const refusal of refusals) note(refusal);
      if (refusals.length > 0) {
        failed = true;
        lane = higher(lane, 'code');
      }
      if (claimed.length > 0) {
        kinds.add(recognizer.kind);
        lane = higher(lane, recognizer.lane);
      }
      for (const entry of claimed) {
        const folded = /** @type {string} */ (normalPath(entry.path));
        if (recognizer === guard) note({ path: entry.path, reason: 'a guard-floor path' });
        if (!policy.direct.includes(recognizer.kind)) notDirect.push({ path: entry.path, reason: `${recognizer.kind} is not on this repository's direct route` });
        if (recognizer === prose) prosePaths.push(folded);
        if (recognizer === prose || recognizer === inertAsset) documentEntries.push(entry.path);
        if (recognizer === inertAsset && reviewAssetAt(folded, policy)) {
          note({ path: entry.path, reason: 'a review-only asset' });
          reviewOnly = true;
        }
      }
      remaining = remaining.filter((entry) => !claimed.includes(entry));
    }
    for (const entry of remaining) note({ path: entry.path, reason: unclaimedReason(entry) });
    for (const entry of diff.entries) {
      if (entry.status !== 'D' && normalPath(entry.path) !== null && context.foldCollision(diff.head, entry.path)) {
        note({ path: entry.path, reason: 'a path that collides with another once folded' });
        failed = true;
        lane = higher(lane, 'code');
      }
    }
    if (remaining.length > 0) {
      failed = true;
      lane = higher(lane, 'code');
    }
  }

  if (savedAlone.size > 0 && diffs.some((diff) => diff.entries.length > 0 && !savedAlone.has(diff))) {
    for (const refusal of savedAlone.values()) note(refusal);
    failed = true;
    lane = higher(lane, 'code');
  }

  const refused = new Set(reasons.map(({ path }) => path));
  for (const reason of notDirect) if (!refused.has(reason.path)) note(reason);

  const empty = diffs[diffs.length - 1].entries.length === 0;
  if (empty) lane = higher(lane, 'code');
  const kindList = RECOGNIZERS.map(({ kind }) => kind).filter((kind) => kinds.has(kind));
  const route = routeOf(lane, kindList, prosePaths, policy, empty, failed);
  const mixedSeat = lane === 'document' && route === 'code';
  const onDirectRoute = kindList.every((kind) => policy.direct.includes(kind));
  if (mixedSeat && onDirectRoute) for (const path of documentEntries) note({ path, reason: 'a seat change mixed with a document change' });
  const direct = !empty && !failed && !reviewOnly && !mixedSeat && onDirectRoute;
  return { lane, route, direct, kinds: kindList, reasons };
}

function routeOf(lane, kinds, prosePaths, policy, empty, failed) {
  if (empty) return 'no-op';
  if (lane === 'code' && !failed && kinds.every((kind) => kind === 'light-code')) return 'light-code';
  if (lane !== 'document') return lane;
  if (kinds.includes('seat-setting')) return kinds.every((kind) => kind === 'seat-setting') ? 'seat-only' : 'code';
  if (kinds.every((kind) => kind === 'prose') && prosePaths.every((path) => inLocation(path, policy.releaseNotes))) return 'release-notes';
  return 'inert';
}
