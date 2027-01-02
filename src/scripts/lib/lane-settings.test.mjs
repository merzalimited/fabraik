// lane-settings.test.mjs — the lane engine's settings recognizers: `settings-save` claims a change to the settings file
// by the judge the policy's `settingsSave` selects (`render` or `seat-files`), and `seat-setting` claims a setting-only
// seat change. Both judge what the retired gate helpers judged, moved intact, so every expectation here comes from the
// plan's S3 rows and the outcomes the retired helpers' own tests held for those judges.
//
// The three `lane:` tests are labelled `new behaviour`. The seat-rule tests after them are `existing behaviour`, moved
// from the retired Fabraik gate helper's unit tests with their titles kept: each now reads its verdict from `classify`,
// so a row the old seat-line rule admitted but the setting-only rule refuses reads `not a setting-only seat change`, a
// path no recognizer claims reads `no recognizer claims it`, and a manifest that cannot be parsed is the guard floor's.
// The tests drive the recognizers through `classify`, over in-memory trees: a
// change is the diff of two trees, and the context answers every read from those trees alone. Every fixture is
// hand-written here, never read from the repository: the manifest, the seats and the settings texts are the oracle.
//
// The context carries one read beyond the five the plan lists, `entryAt(commit, path)`, which gives `{ mode, oid }` or
// undefined at a commit's tree: the render judge reads the parent's manifest and seat files, none of which the diff holds.
// `settingsAt` reads the settings file as the moved judge decodes it: undefined where the commit has none, null where it
// is not a regular non-executable file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseManifest } from './factory-sync.mjs';
import { classify } from './lane/classify.mjs';
import { parsePolicy } from './lane/policy.mjs';
import './lane/settings.mjs';

const ZERO = '0'.repeat(40);
const BASE = '1'.repeat(40);
const HEAD = '3'.repeat(40);

const BLOBS = new Map();
function blob(content) {
  const bytes = Buffer.from(content);
  const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  BLOBS.set(id, bytes);
  return id;
}

const sha256 = (content) => createHash('sha256').update(content).digest('hex');
const fold = (path) => path.normalize('NFC').toLowerCase();

/** @typedef {Record<string, { mode: string, content: string }>} Tree */
const file = (content, mode = '100644') => ({ mode, content });

/**
 * `tree` with each change applied: a string is a regular file, a `file()` keeps its mode, null removes the path.
 * @param {Tree} tree
 * @param {Record<string, string | { mode: string, content: string } | null>} changes
 * @returns {Tree}
 */
function edit(tree, changes) {
  const next = { ...tree };
  for (const [path, change] of Object.entries(changes)) {
    if (change === null) delete next[path];
    else next[path] = typeof change === 'string' ? file(change) : change;
  }
  return next;
}

/** The raw diff entries between two trees, in the fixed entry shape. */
function diffOf(from, to) {
  return [...new Set([...Object.keys(from), ...Object.keys(to)])].sort().flatMap((path) => {
    const [was, now] = [from[path], to[path]];
    if (was && now && was.mode === now.mode && was.content === now.content) return [];
    return [{
      status: !was ? 'A' : !now ? 'D' : 'M',
      oldMode: was?.mode ?? '000000',
      newMode: now?.mode ?? '000000',
      oldId: was ? blob(was.content) : ZERO,
      newId: now ? blob(now.content) : ZERO,
      path,
    }];
  });
}

const SETTINGS_PATH = '.agents/factory-settings.json';
const MANIFEST_PATH = '.agents/factory-manifest.json';
const SOURCE_ROOT = 'src/';

/**
 * The lane of the history through the trees of `history`, as each consecutive diff and then the first-to-last aggregate.
 * `entriesOf(from, to)` gives the entries of each.
 * @param {Tree[]} history
 */
function judgeHistory(history, policy, entriesOf = diffOf) {
  const commits = history.map((_, at) => (at === 0 ? BASE : at === history.length - 1 ? HEAD : String(at + 3).repeat(40)));
  const trees = new Map(commits.map((commit, at) => [commit, history[at]]));
  const treeAt = (commit) => trees.get(commit) ?? {};
  const context = {
    readBlob(id) {
      const bytes = BLOBS.get(id);
      if (bytes === undefined) throw new Error(`no blob ${id}`);
      return bytes;
    },
    entryAt(commit, path) {
      const found = treeAt(commit)[path];
      return found && { mode: found.mode, oid: blob(found.content) };
    },
    settingsAt(commit) {
      const found = treeAt(commit)[SETTINGS_PATH];
      if (!found) return undefined;
      return found.mode === '100644' ? found.content : null;
    },
    manifestAt(commit) {
      const found = treeAt(commit)[MANIFEST_PATH];
      if (!found) throw new Error(`no manifest at ${commit}`);
      return parseManifest(found.content, MANIFEST_PATH);
    },
    instructionChain: () => null,
    foldCollision: (commit, path) => Object.keys(treeAt(commit)).filter((other) => fold(other) === fold(path)).length > 1,
  };
  const diffOfCommits = (from, to) => ({ base: from, head: to, entries: entriesOf(treeAt(from), treeAt(to)) });
  const diffs = commits.slice(1).map((commit, at) => diffOfCommits(commits[at], commit));
  return classify({ diffs: [...diffs, diffOfCommits(BASE, HEAD)], policy, context });
}

/**
 * The lane of the change from tree `from` to tree `to`, as the one diff and again as the aggregate. `entries` replaces
 * the diff where a row needs an entry no tree diff lists, such as a path recorded as changed with identical bytes.
 */
function judgeTrees(from, to, policy, entries = diffOf(from, to)) {
  return judgeHistory([from, to], policy, () => entries);
}

const LOGOS = [
  { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
  { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
];
const policyOf = (policy) => parsePolicy(`${JSON.stringify(policy, null, 2)}\n`);
const ADOPTER = policyOf({
  schema: 1,
  direct: ['settings-save', 'inert-asset', 'prose'],
  settingsSave: 'render',
  assets: ['docs/'],
  reviewAssets: LOGOS,
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: [],
  instructionRoots: ['docs/LOCAL-CI.md'],
  citations: [],
});
const FABRAIK_FIELDS = {
  schema: 1,
  direct: ['settings-save', 'seat-setting'],
  settingsSave: 'seat-files',
  assets: ['docs/'],
  reviewAssets: LOGOS,
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: ['docs/releases/'],
  instructionRoots: [],
  citations: [],
};
const FABRAIK = policyOf(FABRAIK_FIELDS);

const MD1 = 'note\n';
const verdictOf = ({ lane, route, direct }) => ({ lane, route, direct });
const hasReason = (result, path, reason) => result.reasons.some((entry) => entry.path === path && reason.test(entry.reason));
// A settings save is lane code, so it never takes the document tier, and it may go straight to main.
const SAVE_DIRECT = { lane: 'code', route: 'code', direct: true };
const REFUSED = { lane: 'code', route: 'code', direct: false };

const savedForm = (stored) => `${JSON.stringify(stored, null, 2)}\n`;
// The base waits at on-screen with plan approval off, so always or plan approval on is a Tier 2 tightening and
// when-needed a Tier 3 loosening.
const settingsText = (settings = {}) => savedForm({ version: 1, seats: {}, waitForOwner: 'on-screen', planApproval: false, ...settings });

// The reader's own refusal of a text would quote the sentinel, so no reason may carry its first four characters.
const SENTINEL = 'zqxj-sentinel-value';

// ---- the render judge: an adopter's settings save, whose other paths are exactly the render ----

const RENDERED_SEAT = '.codex/agents/reviewer.toml';

const reviewerText = (effort) => [
  'name = "reviewer"',
  'description = "Reviews the change."',
  'model = "gpt-6-luna"',
  `model_reasoning_effort = "${effort}"`,
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'Review the change.',
  '"""',
  '',
].join('\n');

// The shipped seat carries effort high. The manifest is hand-written as a render writes it: two-space JSON with a final
// newline and, where a seat is overridden, seatDefaults recording the shipped value it replaced, directly before entries.
const renderManifest = (seatDefaults) => `${JSON.stringify({
  canonical: 'owner/canonical',
  ...(seatDefaults && { seatDefaults }),
  entries: [{ path: RENDERED_SEAT, sha256: sha256(reviewerText('high')) }],
}, null, 2)}\n`;

const RENDER_BASE = edit({}, {
  [MANIFEST_PATH]: renderManifest(),
  [RENDERED_SEAT]: reviewerText('high'),
  [SETTINGS_PATH]: settingsText(),
});
const HIGH_RECORDED = { codex: { reviewer: { model_reasoning_effort: 'high' } } };
// The reviewer's effort retuned from high to medium: the full render is the seat at medium and the manifest recording
// high as the value it replaced.
const RETUNED = settingsText({ seats: { codex: { reviewer: { model_reasoning_effort: 'medium' } } } });
const FULL_RENDER = { [SETTINGS_PATH]: RETUNED, [RENDERED_SEAT]: reviewerText('medium'), [MANIFEST_PATH]: renderManifest(HIGH_RECORDED) };

test('lane: settings-save in render mode claims the settings file and exactly its rendered paths, Tier 2 only', () => {
  const judge = (changes, base = RENDER_BASE) => judgeTrees(base, edit(base, changes), ADOPTER);

  const tightened = judge({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) });
  assert.deepEqual(verdictOf(tightened), SAVE_DIRECT, 'a tightening whose render changes no seat');
  assert.deepEqual(tightened.kinds, ['settings-save']);
  assert.deepEqual(tightened.reasons, []);

  const rendered = judge(FULL_RENDER);
  assert.deepEqual(verdictOf(rendered), SAVE_DIRECT, 'a seat retune pushed with its full render');
  assert.deepEqual(rendered.kinds, ['settings-save'], 'the seat and the manifest are claimed with the settings file');
  assert.deepEqual(rendered.reasons, []);

  // An override equal to the shipped value, rendered with the manifest recording that value, then removed: the effective
  // seat is unchanged, but the stored overrides change, which is a Tier 2 seats change.
  const pinned = edit(RENDER_BASE, {
    [SETTINGS_PATH]: settingsText({ seats: { codex: { reviewer: { model_reasoning_effort: 'high' } } } }),
    [MANIFEST_PATH]: renderManifest(HIGH_RECORDED),
  });
  const unpinned = judge({ [SETTINGS_PATH]: settingsText(), [MANIFEST_PATH]: renderManifest() }, pinned);
  assert.deepEqual(verdictOf(unpinned), SAVE_DIRECT, 'an override equal to the shipped value removed with its full render');
  assert.deepEqual(unpinned.reasons, []);

  const refusedRows = /** @type {[string, ReturnType<typeof judge>, string, RegExp][]} */ ([
    ['an omitted rendered seat', judge({ [SETTINGS_PATH]: RETUNED, [MANIFEST_PATH]: renderManifest(HIGH_RECORDED) }), RENDERED_SEAT, /^not the seat or manifest the settings render$/],
    ['a seat rendered with other bytes', judge({ ...FULL_RENDER, [RENDERED_SEAT]: reviewerText('low') }), RENDERED_SEAT, /^not the seat or manifest the settings render$/],
    ['a rendered seat with another mode', judge({ ...FULL_RENDER, [RENDERED_SEAT]: file(reviewerText('medium'), '100755') }), RENDERED_SEAT, /^not the seat or manifest the settings render$/],
    ['a manifest that is not the rendered one', judge({ ...FULL_RENDER, [MANIFEST_PATH]: renderManifest() }), MANIFEST_PATH, /^not the seat or manifest the settings render$/],
    [
      'a path the settings do not render',
      judge({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }), 'docs/note.md': MD1 }),
      'docs/note.md',
      /^beside the settings file, a path the settings do not render$/,
    ],
    ['a Tier 3 loosening', judge({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'when-needed' }) }), SETTINGS_PATH, /waitForOwner changes at Tier 3, and only a Tier 2 change is a settings save/],
    ['a Tier 4 add-on', judge({ [SETTINGS_PATH]: settingsText({ greptile: true }) }), SETTINGS_PATH, /greptile changes at Tier 4/],
    [
      'a settings file made executable',
      judge({ [SETTINGS_PATH]: file(settingsText({ waitForOwner: 'always' }), '100755') }),
      SETTINGS_PATH,
      /not a regular non-executable file on the after side/,
    ],
    [
      'a reformatted settings file',
      judge({ [SETTINGS_PATH]: `${JSON.stringify(JSON.parse(settingsText({ waitForOwner: 'always' })), null, 4)}\n` }),
      SETTINGS_PATH,
      /the after side is not in the form the settings save writes/,
    ],
    ['a deleted settings file', judge({ [SETTINGS_PATH]: null }), SETTINGS_PATH, /the after side has no settings file/],
    ['seats gaining only an empty runtime', judge({ [SETTINGS_PATH]: settingsText({ seats: { codex: {} } }) }), SETTINGS_PATH, /the settings file changes no setting/],
    [
      'a parent without a manifest',
      judge({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) }, edit(RENDER_BASE, { [MANIFEST_PATH]: null })),
      SETTINGS_PATH,
      /the parent commit has no regular manifest to render the seats by/,
    ],
  ]);
  for (const [label, result, path, reason] of refusedRows) {
    assert.deepEqual(verdictOf(result), REFUSED, label);
    assert.ok(!result.kinds.includes('settings-save'), `${label}: a refused change claims no settings save`);
    assert.ok(hasReason(result, path, reason), `${label}: ${JSON.stringify(result.reasons)}`);
  }

  const corrupt = judge({ [SETTINGS_PATH]: `${SENTINEL} {` });
  assert.deepEqual(verdictOf(corrupt), REFUSED, 'a settings file that is not JSON');
  assert.ok(hasReason(corrupt, SETTINGS_PATH, /the after side is not a settings file this copy of the shared workflow reads/), JSON.stringify(corrupt.reasons));
  const brokenBase = judge({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) }, edit(RENDER_BASE, { [SETTINGS_PATH]: `${SENTINEL} {` }));
  assert.deepEqual(verdictOf(brokenBase), REFUSED, 'a parent settings file the reader refuses');
  assert.ok(hasReason(brokenBase, SETTINGS_PATH, /the before side is not a settings file this copy of the shared workflow reads/), JSON.stringify(brokenBase.reasons));
  for (const result of [corrupt, brokenBase]) assert.ok(!JSON.stringify(result.reasons).includes(SENTINEL.slice(0, 4)), 'a refusal quotes nothing of the settings file');
});

// ---- the seat-files judge and the seat judge: Fabraik's own settings save and seat retunes ----

const CLAUDE_SEAT = '.claude/agents/explorer.md';

// The seat repeats a setting line outside its settings block, where it is instruction text.
const CLAUDE = [
  '---',
  'name: explorer',
  'description: Locates code and judges nothing.',
  'model: sonnet',
  'effort: low',
  'maxTurns: 20',
  'permissionMode: plan',
  'tools: Read, Glob, Grep',
  'color: blue',
  '---',
  'Locate the code; judge nothing.',
  'model: sonnet',
  '',
];
const text = (lines) => lines.join('\n');

/** `lines` with the first `line` at or after `from` replaced by `replacement`; none removes it. */
function edited(lines, line, replacement = [], from = 0) {
  const at = lines.indexOf(line, from);
  assert.notEqual(at, -1, `the fixture has no line ${JSON.stringify(line)}`);
  return lines.toSpliced(at, 1, ...replacement);
}

const CLAUDE_RETUNED = edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 40']);

const CODEX_SEAT = '.codex/agents/explorer.toml';

/** @typedef {{ canonical: string, adopters: string[], entries: { path: string, sha256: string, executable?: boolean }[] }} Manifest */
/** @type {(hashes?: Record<string, string>, change?: (manifest: Manifest) => void) => string} */
function manifestText(hashes = {}, change = () => {}) {
  const manifest = {
    canonical: 'owner/canonical',
    adopters: ['owner/adopter'],
    entries: [
      { path: CLAUDE_SEAT, sha256: hashes[CLAUDE_SEAT] ?? 'a'.repeat(64) },
      { path: CODEX_SEAT, sha256: hashes[CODEX_SEAT] ?? 'b'.repeat(64) },
      { path: 'docs/shared-guide.md', sha256: hashes['docs/shared-guide.md'] ?? 'c'.repeat(64) },
    ],
  };
  change(manifest);
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The seat, its source and the manifest recording the new hash of the seat set to `lines`. */
const recordedSeat = (lines) => ({
  [CLAUDE_SEAT]: text(lines),
  [`${SOURCE_ROOT}${CLAUDE_SEAT}`]: text(lines),
  [MANIFEST_PATH]: manifestText({ [CLAUDE_SEAT]: sha256(text(lines)) }),
});

const FABRAIK_BASE = edit({}, {
  [CLAUDE_SEAT]: text(CLAUDE),
  [`${SOURCE_ROOT}${CLAUDE_SEAT}`]: text(CLAUDE),
  [MANIFEST_PATH]: manifestText(),
  [SETTINGS_PATH]: settingsText(),
});
const judgeFabraik = (changes, base = FABRAIK_BASE) => judgeTrees(base, edit(base, changes), FABRAIK);

test('lane: settings-save in seat-files mode claims the settings file with a setting-only seat companion, refuses a seats change and leaves a lone seat change to seat-setting', () => {
  for (const settings of [{ waitForOwner: 'always' }, { planApproval: true }]) {
    const alone = judgeFabraik({ [SETTINGS_PATH]: settingsText(settings) });
    assert.deepEqual(verdictOf(alone), SAVE_DIRECT, `a settings-file-only tightening of ${Object.keys(settings)}`);
    assert.deepEqual(alone.kinds, ['settings-save']);
    assert.deepEqual(alone.reasons, []);
  }

  const companion = judgeFabraik({ [SETTINGS_PATH]: settingsText({ planApproval: true }), ...recordedSeat(CLAUDE_RETUNED) });
  assert.deepEqual(verdictOf(companion), SAVE_DIRECT, 'a tightening with a recorded setting-only seat update');
  assert.deepEqual(companion.reasons, []);
  assert.ok(companion.kinds.includes('settings-save'), String(companion.kinds));
  assert.ok(companion.kinds.every((kind) => ['settings-save', 'seat-setting'].includes(kind)), String(companion.kinds));

  const lone = judgeFabraik(recordedSeat(CLAUDE_RETUNED));
  assert.deepEqual(lone.kinds, ['seat-setting'], 'a seat change without the settings file is no settings save');
  assert.deepEqual(lone.reasons, []);

  const tightened = { [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) };
  const refusedRows = /** @type {[string, Record<string, string | { mode: string, content: string } | null>, string, RegExp][]} */ ([
    ['a loosening', { [SETTINGS_PATH]: settingsText({ waitForOwner: 'when-needed' }) }, SETTINGS_PATH, /waitForOwner changes at Tier 3, and only a Tier 2 change is a settings save/],
    ['an add-on', { [SETTINGS_PATH]: settingsText({ greptile: true }) }, SETTINGS_PATH, /greptile changes at Tier 4/],
    ['an untiered key', { [SETTINGS_PATH]: settingsText({ jobHistory: true }) }, SETTINGS_PATH, /the tier of jobHistory is not defined/],
    [
      'a seats change',
      { [SETTINGS_PATH]: settingsText({ seats: { claude: { explorer: { maxTurns: 40 } } } }) },
      SETTINGS_PATH,
      /a change to seats, which this repository makes in its seat files/,
    ],
    ['a settings file made executable', { [SETTINGS_PATH]: file(settingsText({ waitForOwner: 'always' }), '100755') }, SETTINGS_PATH, /not a regular non-executable file on the after side/],
    [
      'a reformatted settings file',
      { [SETTINGS_PATH]: `${JSON.stringify(JSON.parse(settingsText({ waitForOwner: 'always' })), null, 4)}\n` },
      SETTINGS_PATH,
      /the after side is not in the form the settings save writes/,
    ],
    ['a deleted settings file', { [SETTINGS_PATH]: null }, SETTINGS_PATH, /the after side has no settings file/],
    ['a document beside a tightening', { ...tightened, 'docs/note.md': MD1 }, 'docs/note.md', /^beside the settings file, only a setting-only seat change is admitted$/],
    [
      'a seat changed beyond its setting lines beside a tightening',
      { ...tightened, ...recordedSeat(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.'])) },
      CLAUDE_SEAT,
      /a seat file changed beyond its setting lines/,
    ],
  ]);
  for (const [label, changes, path, reason] of refusedRows) {
    const result = judgeFabraik(changes);
    assert.deepEqual(verdictOf(result), REFUSED, label);
    assert.ok(!result.kinds.includes('settings-save'), `${label}: a refused change claims no settings save`);
    assert.ok(hasReason(result, path, reason), `${label}: ${JSON.stringify(result.reasons)}`);
  }

  const corrupt = judgeFabraik({ [SETTINGS_PATH]: `${SENTINEL} {` });
  assert.deepEqual(verdictOf(corrupt), REFUSED, 'a settings file that is not JSON');
  assert.ok(hasReason(corrupt, SETTINGS_PATH, /the after side is not a settings file this copy of the shared workflow reads/), JSON.stringify(corrupt.reasons));
  assert.ok(!JSON.stringify(corrupt.reasons).includes(SENTINEL.slice(0, 4)), 'a refusal quotes nothing of the settings file');
});

const SETTINGS_MODES = /** @type {[string, Tree, typeof ADOPTER][]} */ ([['render', RENDER_BASE, ADOPTER], ['seat-files', FABRAIK_BASE, FABRAIK]]);
const COMPACT_BASE = edit(RENDER_BASE, { [MANIFEST_PATH]: JSON.stringify(JSON.parse(renderManifest())) });

// new behaviour
test('ANTI-REGRESSION: lane: a change to only defaultJobRuntime is a direct settings save in both modes', () => {
  for (const [mode, tree, policy] of SETTINGS_MODES) {
    for (const [from, to] of [[undefined, 'codex'], ['codex', 'claude'], ['codex', undefined]]) {
      const label = `${mode}: ${from} to ${to}`;
      const base = edit(tree, { [SETTINGS_PATH]: settingsText({ defaultJobRuntime: from }) });
      const result = judgeTrees(base, edit(base, { [SETTINGS_PATH]: settingsText({ defaultJobRuntime: to }) }), policy);
      assert.deepEqual(result.reasons, [], label);
      assert.deepEqual(verdictOf(result), SAVE_DIRECT, label);
      assert.deepEqual(result.kinds, ['settings-save'], label);
    }
  }

  // The settings file is the only change, whatever a render of the parent would change.
  const unrendered = edit(RENDER_BASE, { [SETTINGS_PATH]: RETUNED });
  const firstSave = savedForm({ version: 1, seats: {}, defaultJobRuntime: 'codex' });
  const rows = /** @type {[string, Tree, typeof ADOPTER, string][]} */ ([
    ['render: a compact parent manifest', COMPACT_BASE, ADOPTER, settingsText({ defaultJobRuntime: 'codex' })],
    ['render: a parent seat override its seat file does not carry', unrendered, ADOPTER, settingsText({ ...JSON.parse(RETUNED), defaultJobRuntime: 'codex' })],
    ...SETTINGS_MODES.map(([mode, tree, policy]) => /** @type {[string, Tree, typeof ADOPTER, string]} */ (
      [`${mode}: a parent with no settings file`, edit(tree, { [SETTINGS_PATH]: null }), policy, firstSave])),
  ]);
  for (const [label, base, policy, after] of rows) {
    const result = judgeTrees(base, edit(base, { [SETTINGS_PATH]: after }), policy);
    assert.deepEqual(result.reasons, [], label);
    assert.deepEqual(verdictOf(result), SAVE_DIRECT, label);
    assert.deepEqual(result.kinds, ['settings-save'], label);
  }
});

// new behaviour
test('ANTI-REGRESSION: lane: defaultJobRuntime beside any other change, or naming an uninstalled runtime, is refused whole in both modes', () => {
  const rows = /** @type {[string, object, object, RegExp][]} */ ([
    ['deliveryLane', {}, { deliveryLane: false }, /the tier of deliveryLane is not defined/],
    ['coordinator', {}, { coordinator: { model: 'sonnet' } }, /the tier of coordinator is not defined/],
    ['externalReviewUnavailable', {}, { externalReviewUnavailable: true }, /the tier of externalReviewUnavailable is not defined/],
    ['jobHistory', {}, { jobHistory: true }, /the tier of jobHistory is not defined/],
    ['securityProfile', {}, { securityProfile: 'personal-tool' }, /the tier of securityProfile is not defined/],
    ['securityProfiles', {}, { securityProfiles: { R_alpha: 'personal-tool' } }, /the tier of securityProfiles is not defined/],
    ['a Tier 3 loosening', {}, { waitForOwner: 'when-needed' }, /waitForOwner changes at Tier 3/],
    ['a Tier 4 add-on', {}, { greptile: true }, /greptile changes at Tier 4/],
    ['a Tier 2 companion', {}, { planApproval: true }, /defaultJobRuntime is saved alone/],
    ['an omitted key stored at its default', { planApproval: undefined }, {}, /defaultJobRuntime is saved alone/],
    ['an uninstalled runtime', { runtimes: ['claude'] }, { runtimes: ['claude'] }, /the after side is not a settings file this copy of the shared workflow reads/],
  ]);
  for (const [mode, tree, policy] of SETTINGS_MODES) {
    for (const [name, before, after, reason] of rows) {
      const label = `${mode}: ${name}`;
      const base = edit(tree, { [SETTINGS_PATH]: settingsText(before) });
      const result = judgeTrees(base, edit(base, { [SETTINGS_PATH]: settingsText({ ...after, defaultJobRuntime: 'codex' }) }), policy);
      assert.deepEqual(verdictOf(result), REFUSED, label);
      assert.ok(!result.kinds.includes('settings-save'), `${label}: a refused change claims no settings save`);
      assert.ok(hasReason(result, SETTINGS_PATH, reason), `${label}: ${JSON.stringify(result.reasons)}`);
    }
  }

  const firstSave = savedForm({ version: 1, seats: {}, planApproval: false, defaultJobRuntime: 'codex' });
  const companions = /** @type {[string, Tree, typeof ADOPTER, Record<string, string>][]} */ ([
    ...SETTINGS_MODES.map(([mode, tree, policy]) => /** @type {[string, Tree, typeof ADOPTER, Record<string, string>]} */ (
      [`${mode}: no parent file and a key stored at its default`, edit(tree, { [SETTINGS_PATH]: null }), policy, { [SETTINGS_PATH]: firstSave }])),
    ['render: a compact parent manifest rewritten', COMPACT_BASE, ADOPTER, { [SETTINGS_PATH]: settingsText({ defaultJobRuntime: 'codex' }), [MANIFEST_PATH]: renderManifest() }],
    ['render: empty seats gaining an empty runtime', RENDER_BASE, ADOPTER, { [SETTINGS_PATH]: settingsText({ seats: { codex: {} }, defaultJobRuntime: 'codex' }) }],
  ]);
  for (const [label, base, policy, changes] of companions) {
    const result = judgeTrees(base, edit(base, changes), policy);
    assert.deepEqual(verdictOf(result), REFUSED, label);
    assert.ok(!result.kinds.includes('settings-save'), `${label}: a refused change claims no settings save`);
    assert.ok(hasReason(result, SETTINGS_PATH, /defaultJobRuntime is saved alone/), `${label}: ${JSON.stringify(result.reasons)}`);
  }

  // Only the seat-files judge admits a seat change beside the settings file.
  const retuned = judgeFabraik({ [SETTINGS_PATH]: settingsText({ defaultJobRuntime: 'codex' }), ...recordedSeat(CLAUDE_RETUNED) });
  assert.deepEqual(verdictOf(retuned), REFUSED, 'seat-files: a seat companion');
  assert.ok(!retuned.kinds.includes('settings-save'), 'seat-files: a seat companion: a refused change claims no settings save');
  assert.ok(hasReason(retuned, SETTINGS_PATH, /defaultJobRuntime is saved alone/), JSON.stringify(retuned.reasons));
});

// new behaviour
test('ANTI-REGRESSION: lane: a push holding a defaultJobRuntime change is refused unless every commit changes only that key, in both modes', () => {
  for (const [mode, tree, policy] of SETTINGS_MODES) {
    const base = edit(tree, { [SETTINGS_PATH]: settingsText() });
    const saved = (settings) => edit(base, { [SETTINGS_PATH]: settingsText(settings) });
    const codex = saved({ defaultJobRuntime: 'codex' });
    const approved = saved({ planApproval: true });
    // Tier 2 both set and cleared, so nothing but the push-wide rule can refuse a push that toggles it.
    const reviewed = saved({ supplementalReviewer: { runtime: 'antigravity', model: 'gemini-4-neon-high' } });

    const refusedRows = /** @type {[string, Tree[]][]} */ ([
      ['set, cleared, then another setting', [codex, base, approved]],
      ['set and cleared beside another setting the push keeps', [approved, saved({ planApproval: true, defaultJobRuntime: 'codex' }), approved]],
      ['another setting set and cleared, then set', [reviewed, base, codex]],
      // Only the seat-files judge admits a setting-only seat change.
      ...(mode === 'seat-files' ? [['set, cleared, then a seat change', [codex, base, edit(base, recordedSeat(CLAUDE_RETUNED))]]] : []),
    ]);
    for (const [name, later] of refusedRows) {
      const label = `${mode}: ${name}`;
      const result = judgeHistory([base, ...later], policy);
      assert.deepEqual(verdictOf(result), REFUSED, label);
      assert.ok(hasReason(result, SETTINGS_PATH, /defaultJobRuntime is saved alone/), `${label}: ${JSON.stringify(result.reasons)}`);
    }

    const admittedRows = /** @type {[string, Tree[]][]} */ ([
      ['set, then changed', [codex, saved({ defaultJobRuntime: 'claude' })]],
      ['set, then a commit that changes nothing', [codex, codex]],
      ['no runtime change anywhere', [approved, saved({ planApproval: true, waitForOwner: 'always' })]],
      ['another setting set and cleared with no runtime change', [reviewed, base, approved]],
    ]);
    for (const [name, later] of admittedRows) {
      const label = `${mode}: ${name}`;
      const result = judgeHistory([base, ...later], policy);
      assert.deepEqual(result.reasons, [], label);
      assert.deepEqual(verdictOf(result), SAVE_DIRECT, label);
      assert.deepEqual(result.kinds, ['settings-save'], label);
    }
  }
});

test('lane: a setting-only seat change alone is route seat-only, and beside inert prose is route code', () => {
  const alone = judgeFabraik(recordedSeat(CLAUDE_RETUNED));
  assert.deepEqual(verdictOf(alone), { lane: 'document', route: 'seat-only', direct: true });
  assert.deepEqual(alone.kinds, ['seat-setting']);
  assert.deepEqual(alone.reasons, []);

  const beside = judgeFabraik({ ...recordedSeat(CLAUDE_RETUNED), 'docs/note.md': MD1 });
  assert.deepEqual(verdictOf(beside), { lane: 'document', route: 'code', direct: false });
  assert.deepEqual(beside.kinds, ['seat-setting', 'prose']);

  const proseDirect = policyOf({ ...FABRAIK_FIELDS, direct: ['settings-save', 'seat-setting', 'prose'] });
  const mixed = judgeTrees(FABRAIK_BASE, edit(FABRAIK_BASE, { ...recordedSeat(CLAUDE_RETUNED), 'docs/note.md': MD1 }), proseDirect);
  assert.deepEqual({ route: mixed.route, direct: mixed.direct }, { route: 'code', direct: false }, 'a code-routed mix is never direct, whatever kinds the policy takes directly');
  assert.ok(mixed.reasons.some(({ reason }) => reason === 'a seat change mixed with a document change'), JSON.stringify(mixed.reasons));

  // An inert asset beside the seat change is a document change too, and carries the same reason.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#000"/></svg>';
  const assetDirect = policyOf({ ...FABRAIK_FIELDS, direct: ['settings-save', 'seat-setting', 'inert-asset'] });
  const withAsset = judgeTrees(FABRAIK_BASE, edit(FABRAIK_BASE, { ...recordedSeat(CLAUDE_RETUNED), 'docs/logo.svg': svg }), assetDirect);
  assert.deepEqual({ route: withAsset.route, direct: withAsset.direct }, { route: 'code', direct: false }, JSON.stringify(withAsset));
  assert.deepEqual(withAsset.kinds, ['seat-setting', 'inert-asset']);
  assert.ok(hasReason(withAsset, 'docs/logo.svg', /^a seat change mixed with a document change$/), JSON.stringify(withAsset.reasons));
});

// ---- the seat rules: which seat, source and manifest changes are a setting-only seat change ----

const REASON = {
  seat: /^a seat file changed beyond its setting lines$/,
  source: /^a seat file whose source and installed copy differ$/,
  agentCheck: /^a seat file scripts\/lib\/check-agents\.mjs refuses$/,
  manifest: /^a manifest change beyond the hashes of setting-only seat files$/,
  settingOnly: /^not a setting-only seat change$/,
  unclaimed: /^no recognizer claims it$/,
  guard: /^a guard-floor path$/,
};
// Prose beside a seat change passes its own rule; on a repository whose direct route takes no prose its only reason is that.
const NOT_DIRECT = "prose is not on this repository's direct route";

// The Codex seat repeats a setting line inside its instructions, where it is instruction text.
const CODEX = [
  'name = "explorer"',
  'description = "Locates code and judges nothing."',
  'model = "gpt-6-luna"',
  'model_reasoning_effort = "high"',
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'Locate the code; judge nothing.',
  'model = "gpt-6-luna"',
  '"""',
  '',
];
const CLAUDE_BODY = CLAUDE.indexOf('---', 1);
const CODEX_BODY = CODEX.indexOf('developer_instructions = """');
const CODEX_RETUNED = edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"']);

/** A seat and its source, both set to `content`; null removes both. */
const seatPair = (path, content) => ({ [path]: content, [`${SOURCE_ROOT}${path}`]: content });
/** The manifest recording the sha256 of each seat's new text, the others keeping their fixture hashes. */
const recording = (seats, change) => manifestText(Object.fromEntries(Object.entries(seats).map(([path, lines]) => [path, sha256(text(lines))])), change);

const SEATS_BASE = edit({}, { ...seatPair(CLAUDE_SEAT, text(CLAUDE)), ...seatPair(CODEX_SEAT, text(CODEX)), [MANIFEST_PATH]: manifestText() });
const judgeSeats = (changes, base = SEATS_BASE) => judgeTrees(base, edit(base, changes), FABRAIK);
const reasonsAt = (result, path) => result.reasons.filter((entry) => entry.path === path).map((entry) => entry.reason);
const hasReasonAt = (result, path, reason) => reasonsAt(result, path).some((entry) => reason.test(entry));

/** A diff entry recording `path` as changed with identical bytes `content`, which no tree diff lists. */
function unchangedEntry(path, content) {
  const { newId } = diffOf({}, { [path]: file(content) })[0];
  return { status: 'M', oldMode: '100644', newMode: '100644', oldId: newId, newId, path };
}

/** The verdict on a seat whose text goes from `before` to `after`, each null where the seat and its source are absent. */
function seatVerdict(path, before, after) {
  const from = edit(SEATS_BASE, seatPair(path, before));
  const to = edit(from, seatPair(path, after));
  return judgeTrees(from, to, FABRAIK, before !== null && before === after ? [unchangedEntry(path, before)] : diffOf(from, to));
}

/** Asserts the seat is refused with `reason` and the change is not direct. */
function seatRefused(path, before, after, reason, label) {
  const result = seatVerdict(path, before, after);
  assert.equal(result.direct, false, label);
  assert.ok(hasReasonAt(result, path, reason), `${label}: ${JSON.stringify(result.reasons)}`);
}

test('a seat file changed only in setting lines is admitted with its source and manifest hashes', () => {
  const claudeValues = edited(edited(CLAUDE_RETUNED, 'model: sonnet', ['model: opus']), 'effort: low', ['effort: high']);
  const codexValues = edited(CODEX_RETUNED, 'model_reasoning_effort = "high"', ['model_reasoning_effort = "low"']);
  const both = judgeSeats({
    ...seatPair(CLAUDE_SEAT, text(claudeValues)),
    ...seatPair(CODEX_SEAT, text(codexValues)),
    [MANIFEST_PATH]: recording({ [CLAUDE_SEAT]: claudeValues, [CODEX_SEAT]: codexValues }),
  });
  assert.deepEqual(verdictOf(both), { lane: 'document', route: 'seat-only', direct: true }, 'every setting value on both runtimes');
  assert.deepEqual(both.reasons, []);

  // The seat-line rule admits a setting line removed, added or moved within the block; the setting-only rule then
  // refuses a seat that no longer carries the settings its old text carried, and admits the move.
  const withoutTurns = edited(CLAUDE, 'maxTurns: 20');
  const cases = /** @type {[string, string[], string[], boolean][]} */ ([
    ['Claude maxTurns removed', CLAUDE, withoutTurns, false],
    ['Claude model removed', CLAUDE, edited(CLAUDE, 'model: sonnet'), false],
    ['maxTurns added to a seat lacking it', withoutTurns, CLAUDE, false],
    ['a setting line moved within the block', CLAUDE, edited(edited(CLAUDE, 'effort: low'), 'color: blue', ['color: blue', 'effort: low']), true],
  ]);
  for (const [label, before, after, settingOnly] of cases) {
    const base = edit(SEATS_BASE, seatPair(CLAUDE_SEAT, text(before)));
    const result = judgeSeats({ ...seatPair(CLAUDE_SEAT, text(after)), [MANIFEST_PATH]: recording({ [CLAUDE_SEAT]: after }) }, base);
    assert.ok(!result.reasons.some(({ reason }) => REASON.seat.test(reason) || REASON.manifest.test(reason)), `${label}: ${JSON.stringify(result.reasons)}`);
    assert.equal(result.direct, settingOnly, label);
    if (!settingOnly) assert.ok(hasReasonAt(result, CLAUDE_SEAT, REASON.settingOnly), `${label}: ${JSON.stringify(result.reasons)}`);
  }
});

test('a seat change beyond a setting line is refused', () => {
  const noClosingFence = edited(CLAUDE, '---', [], 1);
  const claude = [
    ['a body line', edited(CLAUDE, 'Locate the code; judge nothing.', ['Judge the code.'])],
    ['tools', edited(CLAUDE, 'tools: Read, Glob, Grep', ['tools: Read, Glob, Grep, Bash'])],
    ['permissionMode', edited(CLAUDE, 'permissionMode: plan', ['permissionMode: acceptEdits'])],
    ['name', edited(CLAUDE, 'name: explorer', ['name: scout'])],
    ['description', edited(CLAUDE, 'description: Locates code and judges nothing.', ['description: Judges code.'])],
    ['color', edited(CLAUDE, 'color: blue', ['color: green'])],
    ['permissionMode swapped with the closing fence', edited(edited(noClosingFence, 'permissionMode: plan', ['---']), 'color: blue', ['color: blue', 'permissionMode: plan'])],
    ['effort rewritten as a second model', edited(CLAUDE, 'effort: low', ['model: opus'])],
    ['an instruction line appended at the end', CLAUDE.toSpliced(-1, 0, 'Judge it too.')],
    ['a setting line moved below the fence', edited(edited(CLAUDE, 'maxTurns: 20'), '---', ['---', 'maxTurns: 20'], 1)],
    ['the fence moved down past a body line', edited(noClosingFence, 'Locate the code; judge nothing.', ['Locate the code; judge nothing.', '---'])],
    ['the fence moved up above tools', edited(noClosingFence, 'tools: Read, Glob, Grep', ['---', 'tools: Read, Glob, Grep'])],
    ['an extra fence inserted in the block', edited(CLAUDE, 'effort: low', ['---', 'effort: low'])],
  ];
  for (const [label, after] of claude) seatRefused(CLAUDE_SEAT, text(CLAUDE), text(after), REASON.seat, label);
  const codex = [
    ['Codex sandbox_mode', edited(CODEX, 'sandbox_mode = "read-only"', ['sandbox_mode = "workspace-write"'])],
    ['Codex description', edited(CODEX, 'description = "Locates code and judges nothing."', ['description = "Judges code."'])],
    ['a Codex instructions line', edited(CODEX, 'Locate the code; judge nothing.', ['Judge the code.'])],
    ['a Codex setting line moved within the preamble', edited(edited(CODEX, 'model = "gpt-6-luna"'), 'sandbox_mode = "read-only"', ['sandbox_mode = "read-only"', 'model = "gpt-6-luna"'])],
    ['Codex model removed', edited(CODEX, 'model = "gpt-6-luna"')],
    ['Codex model_reasoning_effort removed', edited(CODEX, 'model_reasoning_effort = "high"')],
    ['a Codex setting line moved inside developer_instructions', edited(edited(CODEX, 'model_reasoning_effort = "high"'), 'Locate the code; judge nothing.', ['Locate the code; judge nothing.', 'model_reasoning_effort = "high"'])],
  ];
  for (const [label, after] of codex) seatRefused(CODEX_SEAT, text(CODEX), text(after), REASON.seat, label);
});

test('a setting-shaped line outside the settings block is refused', () => {
  const noFence = CLAUDE.slice(1);
  const noInstructions = CODEX.slice(0, CODEX_BODY);
  const cases = [
    ['the Claude body copy changed', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: opus'], CLAUDE_BODY)],
    ['the Claude body copy removed', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', [], CLAUDE_BODY)],
    ['a Claude body copy added', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: sonnet', 'effort: high'], CLAUDE_BODY)],
    ['the Codex instructions copy changed', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"'], CODEX_BODY)],
    ['the Codex instructions copy removed', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', [], CODEX_BODY)],
    ['a Codex instructions copy added', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-luna"', 'model_reasoning_effort = "low"'], CODEX_BODY)],
    ['a Claude file with no opening fence', CLAUDE_SEAT, noFence, edited(noFence, 'maxTurns: 20', ['maxTurns: 40'])],
    ['a Codex file with no developer_instructions line', CODEX_SEAT, noInstructions, edited(noInstructions, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"'])],
  ];
  for (const [label, path, before, after] of cases) seatRefused(path, text(before), text(after), REASON.seat, label);
});

test('a setting value that is quoted, spaced, commented or carriage-return terminated is refused', () => {
  const claude = [
    ...['model: "opus', 'model: opus # x', 'model: opus fable', 'model: -', 'model: opus\r'].map((line) => [line, text(edited(CLAUDE, 'model: sonnet', [line]))]),
    ['maxTurns: 040', text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 040']))],
    ['whole-file CRLF', CLAUDE_RETUNED.join('\r\n')],
  ];
  for (const [label, after] of claude) seatRefused(CLAUDE_SEAT, text(CLAUDE), after, REASON.seat, JSON.stringify(label));
  for (const line of ['model = gpt-6-sol', "model = 'gpt-6-sol'", 'model = """gpt-6-sol"""', 'model = "gpt-6-sol" # x']) {
    seatRefused(CODEX_SEAT, text(CODEX), text(edited(CODEX, 'model = "gpt-6-luna"', [line])), REASON.seat, line);
  }
});

test('a seat file with two lines for one setting is refused', () => {
  seatRefused(CLAUDE_SEAT, text(CLAUDE), text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 20', 'maxTurns: 40'])), REASON.seat, 'a second maxTurns line');
  // Two spaces keep the first line out of the setting pattern, so only the added line is a setting line.
  const spaced = edited(CLAUDE, 'maxTurns: 20', ['maxTurns:  20']);
  seatRefused(CLAUDE_SEAT, text(spaced), text(edited(spaced, 'maxTurns:  20', ['maxTurns:  20', 'maxTurns: 40'])), REASON.seat, 'a maxTurns line beside a spaced one');
});

test('a seat file absent at either commit or byte-identical at both is refused', () => {
  seatRefused(CLAUDE_SEAT, null, text(CLAUDE_RETUNED), REASON.seat, 'absent before');
  seatRefused(CLAUDE_SEAT, text(CLAUDE), null, REASON.seat, 'absent after');
  seatRefused(CLAUDE_SEAT, text(CLAUDE), text(CLAUDE), REASON.seat, 'byte-identical');
});

test('a manifest change other than the hash of a setting-only seat is refused', () => {
  const retuned = seatPair(CLAUDE_SEAT, text(CLAUDE_RETUNED));
  const bothRetuned = { ...retuned, ...seatPair(CODEX_SEAT, text(CODEX_RETUNED)) };
  const control = judgeSeats({ ...retuned, [MANIFEST_PATH]: recording({ [CLAUDE_SEAT]: CLAUDE_RETUNED }) });
  assert.deepEqual(control.reasons, [], 'the control: only the admitted seat hash changed');
  const bothControl = judgeSeats({ ...bothRetuned, [MANIFEST_PATH]: recording({ [CLAUDE_SEAT]: CLAUDE_RETUNED, [CODEX_SEAT]: CODEX_RETUNED }) });
  assert.deepEqual(bothControl.reasons, [], 'the control: both admitted seat hashes changed');

  const recorded = sha256(text(CLAUDE_RETUNED));
  const rehashed = (change) => recording({ [CLAUDE_SEAT]: CLAUDE_RETUNED }, change);
  const hashLine = `"sha256": "${recorded}"`;
  // A manifest that cannot be parsed on either side is the guard floor's, so it is sign-off rather than refused.
  const cases = /** @type {[string, string | null, RegExp][]} */ ([
    ['a non-seat hash', rehashed((manifest) => { manifest.entries[2].sha256 = 'e'.repeat(64); }), REASON.manifest],
    ['a seat hash with that seat absent from the paths', recording({ [CLAUDE_SEAT]: CLAUDE_RETUNED, [CODEX_SEAT]: CODEX_RETUNED }), REASON.manifest],
    ['canonical', rehashed((manifest) => { manifest.canonical = 'owner/other'; }), REASON.manifest],
    ['an adopter added', rehashed((manifest) => { manifest.adopters.push('owner/second'); }), REASON.manifest],
    ['a path line', rehashed((manifest) => { manifest.entries[2].path = 'docs/other-guide.md'; }), REASON.manifest],
    ['an entry added', rehashed((manifest) => { manifest.entries.push({ path: 'docs/new.md', sha256: 'f'.repeat(64) }); }), REASON.manifest],
    ['an entry removed', rehashed((manifest) => { manifest.entries.pop(); }), REASON.manifest],
    ['"executable": true added', rehashed((manifest) => { manifest.entries[0].executable = true; }), REASON.manifest],
    ['a hash line carrying a second key', rehashed().replace(hashLine, `${hashLine}, "executable": true`), REASON.manifest],
    ['an upper-case hash', manifestText({ [CLAUDE_SEAT]: recorded.toUpperCase() }), REASON.guard],
    ['a 63-digit hash', manifestText({ [CLAUDE_SEAT]: recorded.slice(0, 63) }), REASON.guard],
    ['the manifest absent after', null, REASON.guard],
  ]);
  for (const [label, after, reason] of cases) {
    const result = judgeSeats({ ...retuned, [MANIFEST_PATH]: after });
    assert.equal(result.direct, false, label);
    assert.ok(hasReasonAt(result, MANIFEST_PATH, reason), `${label}: ${JSON.stringify(result.reasons)}`);
  }
  const absentBefore = judgeSeats({ ...retuned, [MANIFEST_PATH]: rehashed() }, edit(SEATS_BASE, { [MANIFEST_PATH]: null }));
  assert.equal(absentBefore.direct, false, 'the manifest absent before');
  assert.ok(hasReasonAt(absentBefore, MANIFEST_PATH, REASON.guard), JSON.stringify(absentBefore.reasons));
  const to = edit(SEATS_BASE, retuned);
  const identical = judgeTrees(SEATS_BASE, to, FABRAIK, [...diffOf(SEATS_BASE, to), unchangedEntry(MANIFEST_PATH, manifestText())]);
  assert.equal(identical.direct, false, 'the manifest byte-identical');
  assert.ok(hasReasonAt(identical, MANIFEST_PATH, REASON.manifest), JSON.stringify(identical.reasons));

  const refusedSeat = judgeSeats({
    ...seatPair(CLAUDE_SEAT, text(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))),
    [MANIFEST_PATH]: rehashed(),
  });
  assert.ok(hasReasonAt(refusedSeat, CLAUDE_SEAT, REASON.seat), `a seat hash whose seat is refused in the same diff: ${JSON.stringify(refusedSeat.reasons)}`);
  assert.ok(hasReasonAt(refusedSeat, MANIFEST_PATH, REASON.manifest), JSON.stringify(refusedSeat.reasons));
});

test('a setting-only seat change beside other paths leaves each path to its own rule', () => {
  const beside = (path) => judgeSeats({ ...recordedSeat(CLAUDE_RETUNED), [path]: `${path}\n` });
  const note = beside('docs/note.md');
  assert.deepEqual(note.kinds, ['seat-setting', 'prose']);
  assert.ok(note.reasons.every(({ path, reason }) => path === 'docs/note.md' && reason === NOT_DIRECT), JSON.stringify(note.reasons));
  for (const other of ['src/x.js', `${SOURCE_ROOT}${SOURCE_ROOT}${CLAUDE_SEAT}`, '.claude/agents/sub/explorer.md']) {
    const result = beside(other);
    assert.deepEqual(result.reasons.map(({ path }) => path), [other], other);
    assert.match(result.reasons[0].reason, REASON.unclaimed, other);
    assert.deepEqual(result.kinds, ['seat-setting'], other);
  }
});

test('a seat file the agent check refuses is refused', () => {
  const blockScalar = [
    '---',
    'name: explorer',
    'description: |',
    '  Locates code',
    '  and judges nothing.',
    'model: sonnet',
    '---',
    'Locate the code; judge nothing.',
    '',
  ];
  const cases = [
    ['Codex model = "gpt-9"', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-9"'])],
    ['Claude model: gpt', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: gpt'])],
    ['effort inserted inside a block scalar', CLAUDE_SEAT, blockScalar, edited(blockScalar, '  Locates code', ['  Locates code', 'effort: low'])],
  ];
  for (const [label, path, before, after] of cases) seatRefused(path, text(before), text(after), REASON.agentCheck, label);
});

test('a seat file whose source and installed copy differ is refused', () => {
  const source = `${SOURCE_ROOT}${CLAUDE_SEAT}`;
  const retuned = [text(CLAUDE), text(CLAUDE_RETUNED)];
  const otherValue = text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 60']));
  // The seat goes through `copy` and its source through `sourceSides`, each a [before, after] pair, null where absent.
  const pairVerdict = (copy, sourceSides, manifest = recording({ [CLAUDE_SEAT]: CLAUDE_RETUNED })) => {
    const from = edit(SEATS_BASE, { [CLAUDE_SEAT]: copy[0], [source]: sourceSides[0] });
    return judgeTrees(from, edit(from, { [CLAUDE_SEAT]: copy[1], [source]: sourceSides[1], [MANIFEST_PATH]: manifest }), FABRAIK);
  };
  const control = pairVerdict(retuned, retuned);
  assert.deepEqual(verdictOf(control), { lane: 'document', route: 'seat-only', direct: true }, 'the control: the source retuned as the installed copy was');

  // A source that does not change at all is not in the diff, so only the seat names the difference.
  const cases = /** @type {[string, (string | null)[]][]} */ ([
    ['the source unchanged', [text(CLAUDE), text(CLAUDE)]],
    ['the source retuned to another value', [text(CLAUDE), otherValue]],
    ['the source differing at the base commit', [otherValue, text(CLAUDE_RETUNED)]],
    ['the source absent', [null, null]],
  ]);
  for (const [label, sourceSides] of cases) {
    const result = pairVerdict(retuned, sourceSides);
    assert.equal(result.direct, false, label);
    assert.ok(hasReasonAt(result, CLAUDE_SEAT, REASON.source), `${label}: ${JSON.stringify(result.reasons)}`);
    if (sourceSides[0] !== sourceSides[1]) assert.ok(hasReasonAt(result, source, REASON.source), `${label}: ${JSON.stringify(result.reasons)}`);
    assert.ok(hasReasonAt(result, MANIFEST_PATH, REASON.manifest), `${label}: ${JSON.stringify(result.reasons)}`);
  }

  const alone = /** @type {[string, (string | null)[]][]} */ ([
    ['only the source changed', [text(CLAUDE), text(CLAUDE)]],
    ['a source with no installed seat', [null, null]],
  ]);
  for (const [label, copy] of alone) {
    const result = pairVerdict(copy, retuned, manifestText());
    assert.equal(result.direct, false, label);
    assert.deepEqual([...new Set(result.reasons.map(({ path }) => path))], [source], label);
    assert.ok(hasReasonAt(result, source, REASON.source), `${label}: ${JSON.stringify(result.reasons)}`);
  }
});

const CLAUDE_PAIR = [CLAUDE_SEAT, `${SOURCE_ROOT}${CLAUDE_SEAT}`];
const CODEX_PAIR = [CODEX_SEAT, `${SOURCE_ROOT}${CODEX_SEAT}`];
// The files that judge a push to main, none of which a setting-only push may carry.
const GATE_FILES = ['scripts/gates/pre-push-main', 'scripts/lib/lane/classify.mjs', '.githooks/pre-push', 'src/.githooks/pre-push'];

/** @typedef {{ claude?: string[], codex?: string[], manifest?: string | null }} SettingOnlySides */

/**
 * Whether changing `paths` is a setting-only seat change, that is route `seat-only`: each seat retuned to `claude` or
 * `codex`, any other path edited, and the pushed manifest `manifest`, by default recording the new hash of each seat
 * `paths` names; a default fills only an absent value, so null passes.
 * @type {(paths: string[], sides?: SettingOnlySides) => boolean}
 */
function settingOnly(paths, {
  claude = CLAUDE_RETUNED,
  codex = CODEX_RETUNED,
  manifest = recording(Object.fromEntries(Object.entries({ [CLAUDE_SEAT]: claude, [CODEX_SEAT]: codex }).filter(([seat]) => paths.includes(seat)))),
} = {}) {
  const others = ['docs/note.md', ...GATE_FILES];
  const base = edit(SEATS_BASE, Object.fromEntries(others.map((path) => [path, `${path}\n`])));
  const pushed = { [CLAUDE_SEAT]: text(claude), [CODEX_SEAT]: text(codex), [MANIFEST_PATH]: manifest, ...Object.fromEntries(others.map((path) => [path, 'edited\n'])) };
  const result = judgeSeats(Object.fromEntries(paths.map((path) => [path, pushed[path] ?? pushed[path.slice(SOURCE_ROOT.length)]])), base);
  return result.route === 'seat-only';
}

test('a setting-only verdict needs every path to be a seat, its source or the manifest, each seat within the seat policy and the pushed manifest recording its new bytes', () => {
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH]), true, 'the Claude seat recorded with its new hash');
  assert.equal(settingOnly([...CLAUDE_PAIR, ...CODEX_PAIR, MANIFEST_PATH]), true, 'both runtimes recorded with their new hashes');
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'model: sonnet', ['model: fable']) }), true, 'the explorer on the costliest Claude model');
  assert.equal(settingOnly([...CODEX_PAIR, MANIFEST_PATH], { codex: edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-astra"']) }), true, 'the Codex explorer on the costliest Codex model');

  const cases = /** @type {[string, string[], SettingOnlySides?][]} */ ([
    ['beside a document', [...CLAUDE_PAIR, MANIFEST_PATH, 'docs/note.md']],
    ...GATE_FILES.map((path) => [`beside ${path}`, [...CLAUDE_PAIR, MANIFEST_PATH, path]]),
    ['a document alone', ['docs/note.md']],
    ['a stale recorded hash', [...CLAUDE_PAIR, MANIFEST_PATH], { manifest: manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64) }) }],
    ['the manifest absent from the paths, keeping the old hash', CLAUDE_PAIR, { manifest: manifestText() }],
  ]);
  for (const [label, paths, sides] of cases) {
    assert.equal(settingOnly(paths, sides), false, label);
  }
});

// The cap is written out here, never imported. The seat carries its own name and the manifest re-records an entry it
// already held, so the seat-line rule admits the lowered limit and the turn limit alone decides the verdict. Mutation:
// drop the seat policy from settingOnlySeatChange and the raised limit is admitted.
test('a setting-only verdict refuses an oracle turn limit above 90', () => {
  const oracle = '.claude/agents/oracle.md';
  const capped = edited(edited(CLAUDE, 'name: explorer', ['name: oracle']), 'maxTurns: 20', ['maxTurns: 90']);
  const recorded = (content) => manifestText({}, (manifest) => manifest.entries.push({ path: oracle, sha256: sha256(content) }));
  const base = edit(SEATS_BASE, { ...seatPair(oracle, text(capped)), [MANIFEST_PATH]: recorded(text(capped)) });
  const pushed = (limit) => {
    const after = text(edited(capped, 'maxTurns: 90', [limit]));
    return judgeSeats({ ...seatPair(oracle, after), [MANIFEST_PATH]: recorded(after) }, base);
  };
  const lowered = pushed('maxTurns: 80');
  assert.deepEqual(lowered.reasons, [], 'the seat rules admit a lowered limit');
  assert.equal(lowered.route, 'seat-only', 'a lowered limit');
  assert.notEqual(pushed('maxTurns: 91').route, 'seat-only', 'a limit above the cap');
});

test('a pushed manifest that is missing, unparsable or holds no entry list gives no setting-only verdict and throws nothing', () => {
  for (const manifest of [null, '{', 'null', '{"entries":{}}', '{"entries":[null]}']) {
    assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { manifest }), false, JSON.stringify(manifest));
  }
});

test('a setting-only verdict needs each changed seat to keep every setting exactly once in the plain form, with maxTurns a safe integer', () => {
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { claude: CLAUDE_RETUNED }), true, 'a maxTurns changed in place');

  const cases = /** @type {[string, string[], SettingOnlySides?][]} */ ([
    ['the Claude maxTurns line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'maxTurns: 20') }],
    ['the Claude model line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'model: sonnet') }],
    ['the Claude effort line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'effort: low') }],
    ['the Claude maxTurns too large to be a safe integer', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 99999999999999999999']) }],
    ['the Codex model_reasoning_effort line removed', [...CODEX_PAIR, MANIFEST_PATH], { codex: edited(CODEX, 'model_reasoning_effort = "high"') }],
  ]);
  for (const [label, paths, sides] of cases) {
    assert.equal(settingOnly(paths, sides), false, label);
  }
});
