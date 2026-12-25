// lane-classify.test.mjs — the lane engine's classifier and policy: hand-built diff entries of the fixed entry shape
// reduce to a lane, a route and a separate direct answer; the guard floor holds under every spelling; the raw diff
// parser and the policy parse refuse what the plan's fixed shapes exclude.
//
// Every fixture is hand-written here, never read from the repository: the manifest, the instruction chains and the
// policies are the oracle. The context answers from those fixtures alone; it folds paths with NFC and lower case. The
// one read of the repository is the guard floor's import walk, which lists the modules the lane launcher loads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { classify, parseRawDiff } from './lane/classify.mjs';
import { EMPTY_POLICY, parsePolicy, policyDigest, selectPolicy } from './lane/policy.mjs';

const hex = (text) => Buffer.from(text.replace(/\s+/g, ''), 'hex');

const PNG1 = hex('89504e470d0a1a0a 0000000d49484452 00000001 00000001 0100000000 376ef924 0000000a49444154 08d76360000000020001 e221bc33 0000000049454e44ae426082');
const JPG1 = hex(
  'ffd8 ffe000104a46494600010100000100010000' +
    'ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432' +
    'ffc0000b080001000101011100' +
    'ffc40014000100000000000000000000000000000008 ffc40014100100000000000000000000000000000000' +
    'ffda0008010100003f00 3fbf ffd9',
);
const GIF1 = hex('474946383961 0100 0100 80 00 00 000000 ffffff 21f904 01 0000 00 00 2c 0000 0000 0100 0100 00 02 02 4401 00 3b');
const WEBP1 = hex('52494646 1a000000 57454250 5650384c 0e000000 2f00000000 071011fd0f4444ff03');
const SVG1 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#000"/></svg>';
const MD1 = 'note\n';
// The bytes of .agents/herdr-logo.svg, inlined so the test reads no repository file.
const HERDR_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Fabraik"><title>Fabraik</title><rect width="512" height="512" fill="#111C2A"/><path fill="#8BD5EF" d="M139 121 L193 121 L193 229 L337 229 L337 283 L193 283 L193 391 L139 391 Z"/><path fill="#F4B477" d="M211 121 L391 121 L391 175 L211 175 Z"/></svg>\n';

const MIB = 1024 * 1024;

// PNG1 with a tEXt chunk after IHDR, so the file walks to IEND with valid CRCs at exactly `total` bytes.
function pngOfSize(total) {
  const text = Buffer.alloc(total - PNG1.length - 12, 0x78);
  text.write('pad\0', 'latin1');
  const body = Buffer.concat([Buffer.from('tEXt', 'latin1'), text]);
  const frame = Buffer.alloc(8);
  frame.writeUInt32BE(text.length, 0);
  frame.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([PNG1.subarray(0, 33), frame.subarray(0, 4), body, frame.subarray(4), PNG1.subarray(33)]);
}

const ZERO = '0'.repeat(40);
const BASE = '1'.repeat(40);
const MIDDLE = '2'.repeat(40);
const HEAD = '3'.repeat(40);
const SUBMODULE_COMMIT = '4'.repeat(40);

const BLOBS = new Map();
function blob(content) {
  const bytes = Buffer.from(content);
  const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  BLOBS.set(id, bytes);
  return id;
}

const add = (path, content, mode = '100644') => ({ status: 'A', oldMode: '000000', newMode: mode, oldId: ZERO, newId: blob(content), path });
const remove = (path, content) => ({ status: 'D', oldMode: '100644', newMode: '000000', oldId: blob(content), newId: ZERO, path });
const modify = (path, before, after) => ({ status: 'M', oldMode: '100644', newMode: '100644', oldId: blob(before), newId: blob(after), path });

const manifestOf = (...paths) => ({
  canonical: 'owner/repo',
  entries: paths.map((path) => ({ path, sha256: createHash('sha256').update(path).digest('hex') })),
  seatDefaults: new Map(),
});
const MANIFEST = manifestOf('AGENTS.md', 'docs/shared-guide.md', 'scripts/board.mjs');
const MANIFEST_PATH = '.agents/factory-manifest.json';

const CHAINS = new Map([
  ['docs/coding-standards.md', ['AGENTS.md', 'docs/CODING-STANDARDS.md']],
  ['docs/team-rules.md', ['AGENTS.md', 'docs/CODING-STANDARDS.md', 'docs/team-rules.md']],
  ['src/chained.mjs', ['AGENTS.md', 'src/chained.mjs']],
]);

const LOGOS = [
  { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
  { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
];
const policyText = (policy) => `${JSON.stringify(policy, null, 2)}\n`;
const ADOPTER_POLICY = {
  schema: 1,
  direct: ['settings-save', 'inert-asset', 'prose'],
  settingsSave: 'render',
  assets: ['docs/'],
  reviewAssets: LOGOS,
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: [],
  instructionRoots: ['docs/LOCAL-CI.md', 'docs/CODING-STANDARDS.md'],
  citations: [],
};
const FABRAIK_POLICY = {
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
const ADOPTER = parsePolicy(policyText(ADOPTER_POLICY));
const FABRAIK = parsePolicy(policyText(FABRAIK_POLICY));
const EMPTY_POLICY_TEXT =
  '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}';

const fold = (path) => path.normalize('NFC').toLowerCase();

// `manifests` maps a commit to its manifest, or to an Error the context throws for it; other commits read `manifest`.
// `trees` seeds a commit's tree with paths no diff adds, such as a base the diffs only delete from.
function classifyDiffs(diffs, { policy = ADOPTER, manifest = MANIFEST, manifests = {}, trees: seeded = {}, tooLarge = [] } = {}) {
  const trees = new Map(Object.entries(seeded).map(([commit, paths]) => [commit, new Set(paths)]));
  for (const { head, entries } of diffs) {
    const tree = trees.get(head) ?? new Set();
    for (const { status, path } of entries) if (status !== 'D') tree.add(path);
    trees.set(head, tree);
  }
  const context = {
    readBlob(id) {
      const bytes = BLOBS.get(id);
      if (bytes === undefined) throw new Error(`no blob ${id}`);
      return bytes;
    },
    instructionChain: (foldedPath) => CHAINS.get(foldedPath) ?? null,
    manifestAt(commit) {
      const found = Object.hasOwn(manifests, commit) ? manifests[commit] : manifest;
      if (found instanceof Error) throw found;
      return found;
    },
    foldCollision: (commit, path) => [...(trees.get(commit) ?? [])].filter((other) => fold(other) === fold(path)).length > 1,
    settingsAt: () => null,
    tooLarge,
  };
  return classify({ diffs, policy, context });
}

// One diff, passed as the per-parent diff and again as the aggregate equal to it.
const judge = (entries, options) =>
  classifyDiffs([{ base: BASE, head: HEAD, entries }, { base: BASE, head: HEAD, entries }], options);

const verdictOf = ({ lane, route, direct }) => ({ lane, route, direct });
const INERT = { lane: 'document', route: 'inert', direct: true };
const CODE = { lane: 'code', route: 'code', direct: false };
const SIGN_OFF = { lane: 'sign-off', route: 'sign-off', direct: false };
const REVIEW_ONLY = { lane: 'document', route: 'inert', direct: false };

const row = (name, entries, expected) => ({ name, entries, expected });
const hasReason = (result, path, reason) => result.reasons.some((entry) => entry.path === path && entry.reason === reason);

test('ANTI-REGRESSION lane: the golden diffs collapse to their lanes, failing closed on renames, symlinks, modes, deletions and mixed diffs', () => {
  const rows = [
    ...['docs/note.md', 'docs/guide.txt', 'README.md', 'GLOSSARY.md'].map((path) => row(`add ${path}`, [add(path, MD1)], INERT)),
    row('add docs/img/Diagram.PNG', [add('docs/img/Diagram.PNG', PNG1)], INERT),
    row('add docs/a.jpg', [add('docs/a.jpg', JPG1)], INERT),
    row('add docs/a.jpeg', [add('docs/a.jpeg', JPG1)], INERT),
    row('add docs/a.gif', [add('docs/a.gif', GIF1)], INERT),
    row('add docs/a.webp', [add('docs/a.webp', WEBP1)], INERT),
    row('add docs/chart.svg', [add('docs/chart.svg', SVG1)], INERT),
    row('add docs/samples/x.mp4', [add('docs/samples/x.mp4', hex('0000001866747970 69736f6d 00000200 69736f6d69736f32'))], CODE),
    row('add docs/deck.pdf', [add('docs/deck.pdf', '%PDF-1.4\n%%EOF\n')], CODE),
    row('add docs/clips/intro.webm', [add('docs/clips/intro.webm', hex('1a45dfa3 9f4286810142f7810142f2810442f381084282847765626d'))], CODE),
    row('add docs/clip.mov', [add('docs/clip.mov', hex('0000001466747970 71742020 00000200 71742020'))], CODE),
    ...['AGENTS.md', 'CLAUDE.md', 'src/x.md', 'src/docs/AI-WORKFLOW.md', 'docsx/note.md'].map((path) => row(`add ${path}`, [add(path, MD1)], CODE)),
    row('add LICENSE', [add('LICENSE', 'MIT License\n')], CODE),
    row('add scripts/x.mjs', [add('scripts/x.mjs', 'export {};\n')], CODE),
    row('add docs/x.js', [add('docs/x.js', 'export {};\n')], CODE),
    row('add docs/data.csv', [add('docs/data.csv', 'a,b\n1,2\n')], CODE),
    row('add docs/page.html', [add('docs/page.html', '<p>x</p>\n')], CODE),
    row('add docs/noextension', [add('docs/noextension', MD1)], CODE),
    row('add docs/CODING-STANDARDS.md', [add('docs/CODING-STANDARDS.md', MD1)], CODE),
    row('add docs/team-rules.md', [add('docs/team-rules.md', MD1)], CODE),
    row('add docs/shared-guide.md', [add('docs/shared-guide.md', MD1)], CODE),
    row('add docs/note.md and src/x.js together', [add('docs/note.md', MD1), add('src/x.js', 'export {};\n')], CODE),
    row('rename src/app.js to docs/renamed.md', [remove('src/app.js', 'export {};\n'), add('docs/renamed.md', MD1)], CODE),
    row('docs/note.md as a symlink', [add('docs/note.md', 'other.md', '120000')], CODE),
    row('docs/note.md as a 100755 file', [add('docs/note.md', MD1, '100755')], CODE),
    row(
      'docs/note.md as a gitlink',
      [{ status: 'A', oldMode: '000000', newMode: '160000', oldId: ZERO, newId: SUBMODULE_COMMIT, path: 'docs/note.md' }],
      CODE,
    ),
    row(
      'docs/note.md as a type change',
      [{ status: 'T', oldMode: '120000', newMode: '100644', oldId: blob('other.md'), newId: blob(MD1), path: 'docs/note.md' }],
      CODE,
    ),
    row('delete docs/note.md', [remove('docs/note.md', MD1)], INERT),
    row('add scripts/chart.svg', [add('scripts/chart.svg', SVG1)], CODE),
    row('add docs/a.md and docs/A.md', [add('docs/a.md', MD1), add('docs/A.md', MD1)], CODE),
  ];
  for (const { name, entries, expected } of rows) assert.deepEqual(verdictOf(judge(entries)), expected, name);

  assert.deepEqual(
    verdictOf(judge([add('docs/shared-guide.md', MD1)], { manifest: manifestOf() })),
    INERT,
    'add docs/shared-guide.md with an empty manifest',
  );

  const unsafe = [
    '../docs/guide.md',
    '/docs/guide.md',
    'docs//guide.md',
    './docs/guide.md',
    'docs/../guide.md',
    'docs/./guide.md',
    'docs\\guide.md',
    'docs/.git/guide.md',
    ...['\n', '\t', '\0', '\x7f'].map((character) => `docs/bad${character}name.md`),
  ];
  for (const path of unsafe) {
    const result = judge([add(path, MD1)]);
    assert.deepEqual(verdictOf(result), CODE, JSON.stringify(path));
    assert.ok(hasReason(result, path, 'an unsafe path'), `${JSON.stringify(path)} is reported as an unsafe path`);
  }

  assert.deepEqual(verdictOf(judge([])), { lane: 'code', route: 'no-op', direct: false }, 'an empty aggregate');
});

test('ANTI-REGRESSION lane: the engine, launcher, policy, gates, hooks and workflows are sign-off under any spelling, src copy or manifest entry change', () => {
  const guarded = [
    'scripts/lib/lane/classify.mjs',
    'scripts/lane.mjs',
    'scripts/lib/lane-classify.test.mjs',
    'scripts/lib/lane-anything.test.mjs',
    '.agents/lane-policy.json',
    'scripts/gates/pre-push-main',
    '.githooks/pre-push',
    '.claude/hooks/unsafe-git.mjs',
    '.claude/settings.json',
    '.codex/hooks/check-builder-handoff.mjs',
    '.codex/hooks.json',
    '.codex/rules/playwright.rules',
    '.agents/plugins/fabraik-guard/plugin.json',
    '.github/workflows/tests.yml',
    'Scripts/Lib/Lane/Classify.mjs',
    'SCRIPTS/LANE.MJS',
    '.Agents/Lane-Policy.json',
    '.GitHub/Workflows/Tests.yml',
    'src/scripts/lib/lane/classify.mjs',
    'src/.githooks/pre-push',
    'src/.github/workflows/tests.yml',
    'src/.claude/settings.json',
    'src/.Claude/Hooks/unsafe-git.mjs',
  ];
  for (const path of guarded) assert.deepEqual(verdictOf(judge([add(path, 'x\n')])), SIGN_OFF, `add ${path}`);
  assert.deepEqual(verdictOf(judge([remove('scripts/gates/pre-push-main', '#!/bin/sh\n')])), SIGN_OFF, 'delete the gate');
  assert.deepEqual(
    verdictOf(judge([add('scripts/gates/pre-push-main', '#!/bin/sh\n', '100755')])),
    SIGN_OFF,
    'add an executable gate',
  );
  assert.deepEqual(
    verdictOf(judge(['scripts/lib/runtimes.mjs'].flatMap((path) => [path, `src/${path}`]).map((path) => modify(path, 'export {};\n', 'export const x = 1;\n')))),
    SIGN_OFF,
    'a module the direct gate imports, with its src copy',
  );

  const manifestChange = [modify(MANIFEST_PATH, '{}\n', '{ }\n')];
  const manifestRows = [
    ['gains a guarded path', { [BASE]: manifestOf('AGENTS.md'), [HEAD]: manifestOf('AGENTS.md', 'scripts/gates/pre-push-main') }],
    ['loses a guarded path', { [BASE]: manifestOf('AGENTS.md', '.githooks/pre-push'), [HEAD]: manifestOf('AGENTS.md') }],
    ['cannot be parsed at the base', { [BASE]: new Error('malformed manifest'), [HEAD]: manifestOf('AGENTS.md') }],
    ['cannot be parsed at the head', { [BASE]: manifestOf('AGENTS.md'), [HEAD]: new Error('malformed manifest') }],
  ];
  for (const [name, manifests] of manifestRows) {
    assert.deepEqual(verdictOf(judge(manifestChange, { manifests })), SIGN_OFF, `the manifest ${name}`);
  }
  assert.deepEqual(
    verdictOf(judge(manifestChange, { manifests: { [BASE]: manifestOf('AGENTS.md'), [HEAD]: manifestOf('AGENTS.md', 'docs/extra.md') } })),
    CODE,
    'the manifest gains only an unguarded path',
  );

  const unguarded = ['scripts/lib/lane-notes.mjs', 'scripts/lanes.mjs', 'scripts/gatesx/pre-push-main', '.githooksx/pre-push', 'AGENTS.md'];
  for (const path of unguarded) assert.deepEqual(verdictOf(judge([add(path, 'x\n')])), CODE, `add ${path}`);
  assert.deepEqual(verdictOf(judge([add('docs/scripts/gates/pre-push.md', MD1)])), INERT, 'a guarded name inside docs/');
});

// The static imports of a module: `import ... from`, `export ... from` and a bare `import`, relative specifiers only.
const RELATIVE_IMPORT = /\bfrom\s*['"](\.\.?\/[^'"]+)['"]|^\s*import\s*['"](\.\.?\/[^'"]+)['"]/gm;

// new behaviour
test('ANTI-REGRESSION lane: every module the lane launcher statically imports, and its src copy, is sign-off', () => {
  // The folder holding `scripts/`: the repository root, or `src/` for the source copy of this file.
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const launcher = join(root, 'scripts', 'lane.mjs');
  const reached = new Set();
  const queue = [launcher];
  while (queue.length > 0) {
    const file = /** @type {string} */ (queue.shift());
    if (reached.has(file)) continue;
    reached.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(RELATIVE_IMPORT)) queue.push(join(dirname(file), match[1] ?? match[2]));
  }
  const modules = [...reached].map((file) => relative(root, file).split('\\').join('/')).sort();
  assert.ok(modules.includes('scripts/lib/lane/command.mjs'), `the walk reaches the engine: ${modules.join(', ')}`);
  for (const path of modules) {
    for (const spelling of [path, `src/${path}`]) {
      assert.deepEqual(verdictOf(judge([modify(spelling, 'export {};\n', 'export const x = 1;\n')])), SIGN_OFF, `modify ${spelling}`);
    }
  }
});

test('lane: recognizers claim in order, the lane is the highest rank, direct is separate, and the route is inert, release-notes, code, light-code, sign-off or no-op', () => {
  const options = { policy: FABRAIK };
  assert.deepEqual(
    verdictOf(judge([add('docs/releases/v1.md', MD1)], options)),
    { lane: 'document', route: 'release-notes', direct: false },
    'release notes alone',
  );
  assert.deepEqual(
    verdictOf(judge([add('docs/releases/v1.md', MD1), add('docs/note.md', MD1)], options)),
    REVIEW_ONLY,
    'release notes beside other prose',
  );
  assert.deepEqual(
    verdictOf(judge([add('docs/note.md', MD1), add('.github/workflows/x.yml', 'on: push\n')], options)),
    SIGN_OFF,
    'prose beside a workflow',
  );
  assert.deepEqual(
    verdictOf(
      classifyDiffs(
        [
          { base: BASE, head: MIDDLE, entries: [add('.github/workflows/x.yml', 'on: push\n')] },
          { base: BASE, head: HEAD, entries: [add('docs/note.md', MD1)] },
        ],
        options,
      ),
    ),
    SIGN_OFF,
    'a guarded diff before a later prose-only diff',
  );
  assert.deepEqual(verdictOf(judge([add('docs/note.md', MD1)], options)), REVIEW_ONLY, 'prose outside Fabraik direct');
});

test('lane: raw diff parsing returns the fixed entry shape, passes paths through verbatim, and throws on renames, copies, abbreviated IDs, unknown statuses, bad modes and truncated records', () => {
  const EMPTY_BLOB = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
  const TEST_BLOB = '9daeafb9864cf43055ae93beb0afd6c7d144bfa4';
  const SHA256_BLOB = '473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813';
  const record = (header, ...paths) => `${header}\0${paths.map((path) => `${path}\0`).join('')}`;

  const raw =
    record(`:000000 100644 ${ZERO} ${EMPTY_BLOB} A`, 'docs/a.md') +
    record(`:100644 100644 ${EMPTY_BLOB} ${TEST_BLOB} M`, 'docs\\b:c\td.md') +
    record(`:100644 000000 ${TEST_BLOB} ${ZERO} D`, 'gone.txt') +
    record(`:120000 100644 ${EMPTY_BLOB} ${TEST_BLOB} T`, 'link');
  assert.deepEqual(parseRawDiff(raw), [
    { status: 'A', oldMode: '000000', newMode: '100644', oldId: ZERO, newId: EMPTY_BLOB, path: 'docs/a.md' },
    { status: 'M', oldMode: '100644', newMode: '100644', oldId: EMPTY_BLOB, newId: TEST_BLOB, path: 'docs\\b:c\td.md' },
    { status: 'D', oldMode: '100644', newMode: '000000', oldId: TEST_BLOB, newId: ZERO, path: 'gone.txt' },
    { status: 'T', oldMode: '120000', newMode: '100644', oldId: EMPTY_BLOB, newId: TEST_BLOB, path: 'link' },
  ]);
  assert.deepEqual(parseRawDiff(''), [], 'an empty diff');

  const malformed = [
    ['a rename', record(`:100644 100644 ${EMPTY_BLOB} ${EMPTY_BLOB} R100`, 'old.md', 'new.md')],
    ['a copy', record(`:100644 100644 ${EMPTY_BLOB} ${EMPTY_BLOB} C075`, 'old.md', 'new.md')],
    ['an abbreviated ID', record(`:000000 100644 ${ZERO} e69de29 A`, 'docs/a.md')],
    ['mixed-length IDs', record(`:100644 100644 ${EMPTY_BLOB} ${SHA256_BLOB} M`, 'docs/a.md')],
    ['an unknown status X', record(`:100644 100644 ${EMPTY_BLOB} ${TEST_BLOB} X`, 'docs/a.md')],
    ['an unknown status U', record(`:100644 100644 ${EMPTY_BLOB} ${TEST_BLOB} U`, 'docs/a.md')],
    ['a five-digit mode', record(`:000000 10064 ${ZERO} ${EMPTY_BLOB} A`, 'docs/a.md')],
    ['a non-octal mode', record(`:000000 100648 ${ZERO} ${EMPTY_BLOB} A`, 'docs/a.md')],
    ['a record without its path', `:000000 100644 ${ZERO} ${EMPTY_BLOB} A\0`],
    ['a path without its terminating NUL', `:000000 100644 ${ZERO} ${EMPTY_BLOB} A\0docs/a.md`],
    ['a header cut short', `:000000 100644 ${ZERO.slice(0, 12)}`],
  ];
  for (const [name, text] of malformed) assert.throws(() => parseRawDiff(text), Error, name);
});

test('lane: the policy parse refuses unknown keys, guard in direct, a product policy carrying direct and a review asset over 5 MiB, and its digest binds the selected policy', () => {
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, surprise: true })), /surprise/);
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, direct: ['guard', 'prose'] })), /guard/);

  const product = { assets: [], reviewAssets: [], prose: ['shared/'], releaseNotes: [], instructionRoots: [], citations: [] };
  assert.throws(
    () => parsePolicy(policyText({ ...ADOPTER_POLICY, products: { default: { ...product, direct: [] } } })),
    /direct/,
  );

  const asset = (maxBytes) => ({ ...ADOPTER_POLICY, reviewAssets: [{ path: '.agents/herdr-logo.png', maxBytes }] });
  assert.throws(() => parsePolicy(policyText(asset(5242881))), /maxBytes/);
  assert.equal(parsePolicy(policyText(asset(5242880))).reviewAssets.length, 1, 'a review asset at exactly 5 MiB');

  const withProducts = parsePolicy(
    policyText({
      ...ADOPTER_POLICY,
      settingsSave: 'seat-files',
      products: { default: product, alpha: { ...product, prose: ['alpha/'] } },
    }),
  );
  const alpha = selectPolicy(withProducts, 'alpha');
  assert.deepEqual([alpha.prose, alpha.direct, alpha.settingsSave], [['alpha/'], [], 'seat-files'], 'the named product');
  const beta = selectPolicy(withProducts, 'beta');
  assert.deepEqual([beta.prose, beta.direct, beta.settingsSave], [['shared/'], [], 'seat-files'], 'the default product');
  const withoutDefault = parsePolicy(policyText({ ...ADOPTER_POLICY, products: { alpha: product } }));
  assert.throws(() => selectPolicy(withoutDefault, 'beta'), Error, 'no named product and no default');

  const bytes = Buffer.from(EMPTY_POLICY_TEXT);
  assert.equal(policyDigest(bytes), '7b05dc589bf636f45e6cb39139e5bf73598830f4bdd66bfa40dfbb3bc430485a');
  assert.equal(policyDigest(bytes, 'alpha'), 'fbfb8f0d96b8df1f1b1cd70f06467f1ebe486f93a0b23a926b198aaa390f0edb');
  assert.equal(policyDigest(bytes, 'beta'), '3bf56288150519bcceaae3cb7bbef57593950591b20f3d027315f7e4256d4427');
});

test('lane: the policy parse refuses light-code on the direct route', () => {
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, direct: ['light-code'] })), /is not one of/);
});

const LIGHT_CODE = { paths: ['src/'], tests: ['src/__tests__/'], surfaces: ['src/access/'] };
// Parsed inside each test, so a parse that refuses the block fails that test alone.
const LIGHT_POLICY = { ...ADOPTER_POLICY, lightCode: LIGHT_CODE };
const LIGHT = { lane: 'code', route: 'light-code', direct: false };
const SOURCE = 'export {};\n';
const CHANGED = 'export const x = 1;\n';

// new behaviour
test('ANTI-REGRESSION lane: light-code needs every changed path inside the allowlist on both sides, outside its surfaces, of a known source type, and is never direct', () => {
  const options = { policy: parsePolicy(policyText(LIGHT_POLICY)) };
  assert.deepEqual(verdictOf(judge([modify('src/a.mjs', SOURCE, CHANGED)], options)), LIGHT, 'modify src/a.mjs');
  const rows = [
    row('rename src/a.mjs to lib/a.mjs', [remove('src/a.mjs', SOURCE), add('lib/a.mjs', SOURCE)], CODE),
    row('rename lib/a.mjs to src/a.mjs', [remove('lib/a.mjs', SOURCE), add('src/a.mjs', SOURCE)], CODE),
    row('modify src/access/id.ts', [modify('src/access/id.ts', SOURCE, CHANGED)], CODE),
    row('rename src/access/id.ts to src/b.ts', [remove('src/access/id.ts', SOURCE), add('src/b.ts', SOURCE)], CODE),
  ];
  for (const { name, entries, expected } of rows) assert.deepEqual(verdictOf(judge(entries, options)), expected, name);
});

// new behaviour
test('ANTI-REGRESSION lane: light-code fails closed on dependency and build files, unknown types, guard, manifest and instruction paths, lossy paths and base-side collisions', () => {
  const allowlisted = { ...LIGHT_CODE, paths: [...LIGHT_CODE.paths, '.github/', 'scripts/board.mjs', 'AGENTS.md'] };
  const policy = parsePolicy(policyText({ ...LIGHT_POLICY, lightCode: allowlisted }));
  const beside = (entry) => [modify('src/a.mjs', SOURCE, CHANGED), entry];
  const rows = [
    row('src/package.json', beside(add('src/package.json', '{}\n')), CODE),
    row('src/build.gradle.kts', beside(add('src/build.gradle.kts', 'plugins {}\n')), CODE),
    row('src/vite.config.ts', beside(add('src/vite.config.ts', SOURCE)), CODE),
    row('src/data.bin', beside(add('src/data.bin', 'x\n')), CODE),
    row('an allowlisted .github/workflows/x.yml', beside(add('.github/workflows/x.yml', 'on: push\n')), SIGN_OFF),
    row('an allowlisted manifest-listed scripts/board.mjs', beside(modify('scripts/board.mjs', SOURCE, CHANGED)), CODE),
    row('an allowlisted AGENTS.md', beside(modify('AGENTS.md', MD1, 'changed\n')), CODE),
    row('a 100755 src/x.mjs', beside(add('src/x.mjs', SOURCE, '100755')), CODE),
    row('src/�.mjs', beside(add('src/�.mjs', SOURCE)), CODE),
    // existing behaviour
    row('an allowlisted source file the instruction graph reaches', [modify('src/chained.mjs', SOURCE, CHANGED)], CODE),
  ];
  for (const { name, entries, expected } of rows) assert.deepEqual(verdictOf(judge(entries, { policy })), expected, name);
  assert.deepEqual(
    verdictOf(judge(beside(remove('src/A.mjs', SOURCE)), { policy, trees: { [BASE]: ['src/a.mjs', 'src/A.mjs'] } })),
    CODE,
    'delete src/A.mjs while the base also holds src/a.mjs',
  );
  // existing behaviour
  assert.deepEqual(
    verdictOf(judge([modify('src/a.mjs', SOURCE, CHANGED)], { policy, tooLarge: ['AGENTS.md'] })),
    CODE,
    'a source change while an instruction file is too large or a symlink',
  );
});

// new behaviour
test('ANTI-REGRESSION lane: light-code judges tests on the aggregate diff only, so a test new on the branch stays light and any change to a test on main goes to code', () => {
  const options = { policy: parsePolicy(policyText(LIGHT_POLICY)) };
  const twoAssertions = "assert.equal(1, 1);\nassert.equal(2, 2);\n";
  const oneAssertion = "assert.equal(1, 1);\n";
  const branchOnly = classifyDiffs(
    [
      { base: BASE, head: MIDDLE, entries: [add('src/a.test.mjs', twoAssertions)] },
      { base: MIDDLE, head: HEAD, entries: [modify('src/a.test.mjs', twoAssertions, oneAssertion)] },
      { base: BASE, head: HEAD, entries: [add('src/a.test.mjs', oneAssertion)] },
    ],
    options,
  );
  assert.deepEqual(verdictOf(branchOnly), LIGHT, 'aggregate A src/a.test.mjs after a commit removes an assertion an earlier one added');
  assert.deepEqual(verdictOf(judge([modify('src/__tests__/x.mjs', oneAssertion, twoAssertions)], options)), CODE, 'aggregate M src/__tests__/x.mjs');
  assert.deepEqual(verdictOf(judge([remove('src/b.test.mjs', oneAssertion)], options)), CODE, 'aggregate D src/b.test.mjs');

  // existing behaviour
  const ownTests = { policy: parsePolicy(policyText({ ...LIGHT_POLICY, lightCode: { ...LIGHT_CODE, tests: ['src/checks/'] } })) };
  assert.deepEqual(verdictOf(judge([modify('src/checks/x.mjs', oneAssertion, twoAssertions)], ownTests)), CODE, 'aggregate M in a location of the policy tests list');
  for (const folder of ['test', 'tests', 'spec', 'specs']) {
    assert.deepEqual(verdictOf(judge([modify(`src/${folder}/x.mjs`, oneAssertion, twoAssertions)], options)), CODE, `aggregate M src/${folder}/x.mjs`);
  }
});

// new behaviour: card #352 repair: Swift Package Manager's Package.swift and Cargo's build.rs run at build time, and a
// blob a reviewer cannot read as text hides what it changes, so each sends the change to code.
test('ANTI-REGRESSION lane: light-code refuses Package.swift, build.rs and source blobs that are not strict UTF-8 text', () => {
  const options = { policy: parsePolicy(policyText(LIGHT_POLICY)) };
  const rows = [
    row('control: modify src/library.swift with plain-text blobs', [modify('src/library.swift', SOURCE, CHANGED)], LIGHT),
    row('modify src/Package.swift', [modify('src/Package.swift', SOURCE, CHANGED)], CODE),
    row('modify src/sdk/build.rs', [modify('src/sdk/build.rs', SOURCE, CHANGED)], CODE),
    row('modify src/button.ts to a blob holding a NUL byte', [modify('src/button.ts', SOURCE, 'export const x = 1;\0\n')], CODE),
    row('modify src/button.ts from an invalid UTF-8 blob', [modify('src/button.ts', Buffer.from([0xff, 0xfe]), CHANGED)], CODE),
  ];
  for (const { name, entries, expected } of rows) assert.deepEqual(verdictOf(judge(entries, options)), expected, name);
});

// new behaviour
test('lane: the policy parse takes a lightCode block of paths, tests and surfaces, and a product uses only its own block', () => {
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, lightCode: { paths: ['src/'], tests: [] } })), /surfaces/);

  const product = { assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [] };
  const enrolledLight = { paths: ['app/'], tests: [], surfaces: [] };
  const withProducts = parsePolicy(
    policyText({ ...LIGHT_POLICY, products: { default: product, enrolled: { ...product, lightCode: enrolledLight } } }),
  );
  assert.deepEqual(selectPolicy(withProducts, 'enrolled').lightCode, enrolledLight, "the product's own block, not the top-level one");

  // existing behaviour
  assert.deepEqual(selectPolicy(withProducts, 'default').lightCode, undefined, 'a product without its own block ignores the top-level one');
  assert.deepEqual(verdictOf(judge([modify('src/a.mjs', SOURCE, CHANGED)], { policy: selectPolicy(withProducts, 'default') })), CODE, 'a source change under that selected policy');
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, lightCode: { ...LIGHT_CODE, extra: [] } })), /extra/, 'an unknown lightCode key');
  assert.throws(() => parsePolicy(policyText({ ...ADOPTER_POLICY, lightCode: { ...LIGHT_CODE, tests: ['../x/'] } })), /lightCode\.tests\[0\]/, 'a bad location in a lightCode list');

  assert.deepEqual(parsePolicy(policyText(ADOPTER_POLICY)), ADOPTER_POLICY, 'a policy without lightCode parses unchanged');
  assert.deepEqual(verdictOf(judge([modify('src/a.mjs', SOURCE, CHANGED)])), CODE, 'a source change under a policy without lightCode');
});

test('lane: a missing policy is EMPTY_POLICY with digest none, leaving no document location and an empty direct list', () => {
  assert.deepEqual(EMPTY_POLICY, parsePolicy(EMPTY_POLICY_TEXT));
  const frozenThroughout = (value) =>
    value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozenThroughout));
  assert.ok(frozenThroughout(EMPTY_POLICY), 'EMPTY_POLICY is frozen at every level');
  assert.deepEqual(EMPTY_POLICY.direct, []);
  assert.equal(policyDigest(null), 'none');
  assert.equal(policyDigest(null, 'x'), 'none');
  assert.deepEqual(verdictOf(judge([add('docs/note.md', MD1)], { policy: EMPTY_POLICY })), CODE);
});

test('ANTI-REGRESSION lane: the Herdr logo paths are inert assets for review within 1 MiB, never direct, and a logo anywhere else is code', () => {
  /** @type {Array<[string, string | Buffer]>} */
  const logos = [
    ['.agents/herdr-logo.svg', HERDR_LOGO_SVG],
    ['.agents/herdr-logo.png', PNG1],
  ];
  for (const [path, content] of logos) {
    const result = judge([add(path, content)]);
    assert.deepEqual(verdictOf(result), REVIEW_ONLY, path);
    assert.ok(hasReason(result, path, 'a review-only asset'), `${path} is reported as a review-only asset`);
  }
  assert.deepEqual(verdictOf(judge([add('.agents/herdr-logo.png', pngOfSize(MIB + 1))])), CODE, 'a logo of 1 MiB and 1 byte');
  for (const path of ['.agents/other-logo.svg', 'assets/herdr-logo.svg']) {
    assert.deepEqual(verdictOf(judge([add(path, SVG1)])), CODE, path);
  }
});

test('ANTI-REGRESSION lane: docs/THREAT-MODEL.md is sign-off and never direct, whether added, edited or deleted, under any spelling and beside other prose', () => {
  const path = 'docs/THREAT-MODEL.md';
  for (const [name, policy] of [['adopter', ADOPTER], ['Fabraik', FABRAIK]]) {
    const cases = [
      ['add', [add(path, MD1)]],
      ['edit', [modify(path, MD1, 'other\n')]],
      ['delete', [remove(path, MD1)]],
      ['another spelling', [add('Docs/Threat-Model.md', MD1)]],
      ['beside other prose', [add('docs/note.md', MD1), modify(path, MD1, 'other\n')]],
    ];
    for (const [label, entries] of cases) assert.deepEqual(verdictOf(judge(entries, { policy })), SIGN_OFF, `${name}: ${label}`);
  }
  assert.deepEqual(verdictOf(judge([add('docs/THREAT-MODEL-notes.md', MD1)])), INERT, 'a neighbouring page stays prose');
  assert.deepEqual(verdictOf(judge([add('src/docs/THREAT-MODEL.md', MD1)])), CODE, 'a page of that name under src/ keeps its ordinary route');
});
