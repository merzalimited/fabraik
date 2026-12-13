// lane-settings.test.mjs — the lane engine's settings recognizers: `settings-save` claims a change to the settings file
// by the judge the policy's `settingsSave` selects (`render` or `seat-files`), and `seat-setting` claims a setting-only
// seat change. Both judge what the retired gate helpers judged, moved intact, so every expectation here comes from the
// plan's S3 rows and the outcomes `docs-route.test.mjs` and `init-docs-route.test.mjs` hold for those judges.
//
// Each test is labelled `new behaviour`. The tests drive the recognizers through `classify`, over in-memory trees: a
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

/** The lane of the change from tree `from` to tree `to`, as the one diff and again as the aggregate. */
function judgeTrees(from, to, policy) {
  const trees = new Map([[BASE, from], [HEAD, to]]);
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
  const entries = diffOf(from, to);
  return classify({ diffs: [{ base: BASE, head: HEAD, entries }, { base: BASE, head: HEAD, entries }], policy, context });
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
const FABRAIK = policyOf({
  schema: 1,
  direct: ['settings-save', 'seat-setting'],
  settingsSave: 'seat-files',
  assets: ['docs/'],
  reviewAssets: LOGOS,
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: ['docs/releases/'],
  instructionRoots: [],
  citations: [],
});

const MD1 = 'note\n';
const verdictOf = ({ lane, route, direct }) => ({ lane, route, direct });
const hasReason = (result, path, reason) => result.reasons.some((entry) => entry.path === path && reason.test(entry.reason));
// A settings save is lane code, so it never takes the document tier, and it may go straight to main.
const SAVE_DIRECT = { lane: 'code', route: 'code', direct: true };
const REFUSED = { lane: 'code', route: 'code', direct: false };

// The base waits at on-screen with plan approval off, so always or plan approval on is a Tier 2 tightening and
// when-needed a Tier 3 loosening.
const settingsText = (settings = {}) =>
  `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', planApproval: false, ...settings }, null, 2)}\n`;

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

/** `lines` with the first `line` replaced by `replacement`; none removes it. */
function edited(lines, line, replacement = []) {
  const at = lines.indexOf(line);
  assert.notEqual(at, -1, `the fixture has no line ${JSON.stringify(line)}`);
  return lines.toSpliced(at, 1, ...replacement);
}

const CLAUDE_RETUNED = edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 40']);

/** @type {(hashes?: Record<string, string>) => string} */
const seatManifest = (hashes = {}) => `${JSON.stringify({
  canonical: 'owner/canonical',
  adopters: ['owner/adopter'],
  entries: [
    { path: CLAUDE_SEAT, sha256: hashes[CLAUDE_SEAT] ?? 'a'.repeat(64) },
    { path: 'docs/shared-guide.md', sha256: 'c'.repeat(64) },
  ],
}, null, 2)}\n`;

/** The seat, its source and the manifest recording the new hash of the seat set to `lines`. */
const recordedSeat = (lines) => ({
  [CLAUDE_SEAT]: text(lines),
  [`${SOURCE_ROOT}${CLAUDE_SEAT}`]: text(lines),
  [MANIFEST_PATH]: seatManifest({ [CLAUDE_SEAT]: sha256(text(lines)) }),
});

const FABRAIK_BASE = edit({}, {
  [CLAUDE_SEAT]: text(CLAUDE),
  [`${SOURCE_ROOT}${CLAUDE_SEAT}`]: text(CLAUDE),
  [MANIFEST_PATH]: seatManifest(),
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

test('lane: a setting-only seat change alone is route seat-only, and beside inert prose is route code', () => {
  const alone = judgeFabraik(recordedSeat(CLAUDE_RETUNED));
  assert.deepEqual(verdictOf(alone), { lane: 'document', route: 'seat-only', direct: true });
  assert.deepEqual(alone.kinds, ['seat-setting']);
  assert.deepEqual(alone.reasons, []);

  const beside = judgeFabraik({ ...recordedSeat(CLAUDE_RETUNED), 'docs/note.md': MD1 });
  assert.deepEqual(verdictOf(beside), { lane: 'document', route: 'code', direct: false });
  assert.deepEqual(beside.kinds, ['seat-setting', 'prose']);
});
