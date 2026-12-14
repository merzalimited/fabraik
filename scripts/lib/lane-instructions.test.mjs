// lane-instructions.test.mjs — the lane engine's instruction graph: which paths an instruction reaches, with the chain
// that reaches each, and the claim that prose an instruction reaches is never `document`, whether the instruction is on
// either side of the diff or only on the trusted main.
//
// Every tree is hand-written here, never read from the repository: the owner's decision that an instruction reaches
// what it links, imports or names, transitively, is the oracle. A tree is a map from path to text; `readText` answers
// from it alone and `null` for a path it does not hold. Chains are compared in lower case, because the set is keyed by
// the folded path.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { classify } from './lane/classify.mjs';
import { instructionSet } from './lane/instructions.mjs';
import { parsePolicy } from './lane/policy.mjs';

const fold = (path) => path.normalize('NFC').toLowerCase();

/** @param {{ instructionRoots?: string[], citations?: { from: string, to: string }[] }} [parts] */
function policyOf({ instructionRoots = [], citations = [] } = {}) {
  return parsePolicy(
    `${JSON.stringify(
      {
        schema: 1,
        direct: ['inert-asset', 'prose'],
        settingsSave: 'render',
        assets: ['docs/'],
        reviewAssets: [],
        prose: ['docs/', 'README.md', 'GLOSSARY.md'],
        releaseNotes: [],
        instructionRoots,
        citations,
      },
      null,
      2,
    )}\n`,
  );
}

// `files` maps each path of the tree to its text; a file with no links holds ''.
function closure(files, { manifestPaths = ['AGENTS.md'], policy = policyOf() } = {}) {
  const texts = new Map(Object.entries(files).map(([path, text]) => [fold(path), text]));
  return instructionSet({ paths: Object.keys(files), readText: (path) => texts.get(fold(path)) ?? null, manifestPaths, policy });
}

const chainOf = (set, path) => set.get(fold(path))?.map(fold) ?? null;

// new behaviour
test('ANTI-REGRESSION lane: instruction roots are dot-segment paths, loader names at any depth, the testing strategy, manifest entries and policy roots, never overridable', () => {
  const roots = [
    '.agents/REPOSITORY.md',
    '.github/workflows/x.yml',
    'docs/.hidden/note.md',
    '.hidden.txt',
    'AGENTS.md',
    'packages/app/AGENTS.override.md',
    'CLAUDE.md',
    'tools/CLAUDE.local.md',
    'GEMINI.md',
    'a/b/c/SKILL.md',
    'Docs/Gemini.md',
    'docs/TESTING-STRATEGY.md',
    'src/docs/TESTING-STRATEGY.md',
    'docs/shared-guide.md',
    'scripts/board.mjs',
    'docs/LOCAL-CI.md',
    'docs/team/rules.md',
    'docs/team/deep/more.txt',
  ];
  const others = ['docs/free.md', 'README.md', 'docs/MY-AGENTS.md', 'docs/SKILL.txt', 'docs/teamwork/other.md'];
  const files = Object.fromEntries([...roots, ...others].map((path) => [path, '']));
  files['AGENTS.md'] = '[repository](.agents/REPOSITORY.md) and [strategy](docs/TESTING-STRATEGY.md)\n';
  const policy = policyOf({
    instructionRoots: ['docs/LOCAL-CI.md', 'docs/team/'],
    citations: [
      { from: 'AGENTS.md', to: 'docs/TESTING-STRATEGY.md' },
      { from: 'AGENTS.md', to: '.agents/REPOSITORY.md' },
    ],
  });
  const set = closure(files, { manifestPaths: ['docs/shared-guide.md', 'scripts/board.mjs'], policy });

  for (const path of roots) {
    const chain = chainOf(set, path);
    assert.ok(chain, `${path} is an instruction root`);
    assert.equal(chain.at(-1), fold(path), `${path}: its chain ends at itself`);
  }
  for (const path of others) assert.equal(set.has(fold(path)), false, `${path} is no root and nothing reaches it`);
});

// new behaviour
test('ANTI-REGRESSION lane: the instruction set follows links, imports and path tokens transitively from instruction files only, counting dangling targets', () => {
  const set = closure(
    {
      'AGENTS.md': 'Read [the first](docs/a.md#top), [a query](docs/q.md?x=1) and [the standards](docs/CODING-STANDARDS.md).\n',
      'docs/a.md': 'Definition use [ref].\n\n[ref]: docs/b.md\n\nImport @docs/c.md here.\n',
      'docs/b.md': 'Mind `docs/d.txt`, and see docs/e.md for more.\n',
      'docs/d.txt': 'A text file links [onward](docs/f.md).\n',
      'docs/f.md': 'It points at [a page that is not written](docs/missing.md).\n',
      'docs/c.md': '',
      'docs/e.md': '',
      'docs/q.md': '',
      'docs/CODING-STANDARDS.md': '',
      'docs/free.md': 'Nothing reaches this page, so its link to [hidden](docs/hidden.md) is not followed.\n',
      'docs/hidden.md': '',
      'scripts/board.mjs': '// docs/code-only.md is only named by code\n',
      'docs/code-only.md': '',
    },
    { manifestPaths: ['AGENTS.md', 'scripts/board.mjs'] },
  );

  assert.deepEqual(chainOf(set, 'docs/f.md'), ['agents.md', 'docs/a.md', 'docs/b.md', 'docs/d.txt', 'docs/f.md'], 'a link, a definition, a backticked token and a link from a text file make four hops');
  assert.deepEqual(chainOf(set, 'docs/missing.md'), ['agents.md', 'docs/a.md', 'docs/b.md', 'docs/d.txt', 'docs/f.md', 'docs/missing.md'], 'a target missing from the tree still enters the set, with its chain');
  assert.deepEqual(chainOf(set, 'docs/c.md'), ['agents.md', 'docs/a.md', 'docs/c.md'], 'an @path import is an edge with the @ stripped');
  assert.deepEqual(chainOf(set, 'docs/e.md'), ['agents.md', 'docs/a.md', 'docs/b.md', 'docs/e.md'], 'a bare token ending .md is an edge');
  assert.deepEqual(chainOf(set, 'docs/q.md'), ['agents.md', 'docs/q.md'], 'a query string is dropped');
  assert.deepEqual(chainOf(set, 'docs/a.md'), ['agents.md', 'docs/a.md'], 'an anchor is dropped');
  assert.ok(set.has('docs/coding-standards.md'), 'the set is keyed by the folded path');
  for (const path of ['docs/free.md', 'docs/hidden.md', 'docs/code-only.md']) {
    assert.equal(set.has(path), false, `${path} is reached by no instruction file; code and unreached files add no edge`);
  }
});

// new behaviour
test('lane: the document index is read through its kind column, following instruction and untyped rows and skipping explanation and record rows', () => {
  const index = [
    '# Index',
    '',
    'Text outside the table, so an untyped row: [outside](docs/outside.md).',
    '',
    '| Document | Kind | What it is |',
    '|---|---|---|',
    '| [inst](docs/inst.md) | instruction | Reads `docs/inst-token.md`. |',
    '| [expl](docs/expl.md) | explanation | See [more](docs/expl-more.md) and docs/expl-bare.md. |',
    '| [rec](docs/rec.md) | record | A measurement, `docs/rec-token.md`. |',
    '| [other](docs/other.md) | handbook | A kind the index does not name. |',
    '',
    '| Document | What it is |',
    '|---|---|',
    '| [nokind](docs/nokind.md) | Reads `docs/nokind-token.md`. |',
    '',
  ].join('\n');
  const names = ['inst', 'inst-token', 'expl', 'expl-more', 'expl-bare', 'rec', 'rec-token', 'other', 'outside', 'nokind', 'nokind-token'];
  const set = closure({
    'AGENTS.md': 'The index is [docs/README.md](docs/README.md).\n',
    'docs/README.md': index,
    ...Object.fromEntries(names.map((name) => [`docs/${name}.md`, ''])),
  });

  for (const name of ['inst', 'inst-token', 'other', 'outside', 'nokind', 'nokind-token']) assert.ok(set.has(`docs/${name}.md`), `docs/${name}.md: an instruction, unknown-kind, untyped or kind-less table row adds its links`);
  for (const name of ['expl', 'expl-more', 'expl-bare', 'rec', 'rec-token']) {
    assert.equal(set.has(`docs/${name}.md`), false, `docs/${name}.md: an explanation or record row adds no edge, its own document link included`);
  }
});

// new behaviour
test('lane: a citation exception removes only its own edge', () => {
  const files = {
    'AGENTS.md': '[a](docs/a.md) [b](docs/b.md) [solo](docs/solo.md)\n',
    'docs/a.md': '[t](docs/t.md) [u](docs/u.md)\n',
    'docs/b.md': '[t](docs/t.md)\n',
    'docs/solo.md': '',
    'docs/t.md': '',
    'docs/u.md': '',
  };
  const without = closure(files);
  assert.ok(without.has('docs/solo.md') && without.has('docs/t.md') && without.has('docs/u.md'), 'with no citation every page is reached');

  const set = closure(files, {
    policy: policyOf({
      citations: [
        { from: 'AGENTS.md', to: 'docs/solo.md' },
        { from: 'docs/a.md', to: 'docs/t.md' },
      ],
    }),
  });
  assert.equal(set.has('docs/solo.md'), false, 'the only edge to solo is cited away');
  assert.deepEqual(chainOf(set, 'docs/t.md'), ['agents.md', 'docs/b.md', 'docs/t.md'], 'the cited edge from a is gone but b still reaches t');
  assert.deepEqual(chainOf(set, 'docs/u.md'), ['agents.md', 'docs/a.md', 'docs/u.md'], 'a cited edge leaves the other edges of its source');
  assert.deepEqual(chainOf(set, 'docs/a.md'), ['agents.md', 'docs/a.md'], 'and the other edges to its target and source stay');
});

const BLOBS = new Map();
function blob(content) {
  const bytes = Buffer.from(content);
  const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  BLOBS.set(id, bytes);
  return id;
}
const modify = (path, before, after) => ({ status: 'M', oldMode: '100644', newMode: '100644', oldId: blob(before), newId: blob(after), path });

const BASE = '1'.repeat(40);
const HEAD = '3'.repeat(40);
const NOTE = 'note\n';
const GUIDE_AFTER = 'note, changed\n';

// The lane of a diff whose prose changes, with the instruction closure taken over the base tree, the head tree and the
// tree at main, in that order: the chain a path has on any of them is the chain the context gives.
function laneOver({ baseFiles, headFiles, mainFiles, entries }) {
  const sets = [baseFiles, headFiles, mainFiles].map((files) => closure(files));
  const context = {
    readBlob(id) {
      const bytes = BLOBS.get(id);
      if (bytes === undefined) throw new Error(`no blob ${id}`);
      return bytes;
    },
    instructionChain: (foldedPath) => sets.map((set) => set.get(foldedPath) ?? null).find((chain) => chain !== null) ?? null,
    manifestAt: () => ({ canonical: 'owner/repo', entries: [{ path: 'AGENTS.md' }], seatDefaults: new Map() }),
    foldCollision: () => false,
    settingsAt: () => null,
  };
  const diff = { base: BASE, head: HEAD, entries };
  return classify({ diffs: [diff, diff], policy: policyOf(), context });
}

const LINKED = 'The guide is [guide](docs/guide.md).\n';
const UNLINKED = 'No guide here.\n';
const guideChange = modify('docs/guide.md', NOTE, GUIDE_AFTER);
const agentsChange = (before, after) => modify('AGENTS.md', before, after);

function assertReached(result, label) {
  const reason = result.reasons.find(({ path }) => path === 'docs/guide.md');
  assert.ok(reason, `${label}: docs/guide.md is refused with a reason`);
  assert.equal(reason.reason.toLowerCase(), 'instruction: agents.md -> docs/guide.md', `${label}: the reason prints the full chain`);
  assert.deepEqual(reason.chain?.map(fold), ['agents.md', 'docs/guide.md'], `${label}: the reason carries the chain`);
  assert.equal(result.lane, 'code', `${label}: the lane is code`);
  assert.equal(result.direct, false, `${label}: it is not direct`);
  assert.equal(result.kinds.includes('prose'), false, `${label}: the page is not claimed as prose`);
}

// new behaviour
test('ANTI-REGRESSION lane: prose an instruction reaches on either side or on trusted main is code, with the full chain printed', () => {
  const guide = { 'docs/guide.md': NOTE };

  const control = laneOver({
    baseFiles: { 'AGENTS.md': UNLINKED, ...guide },
    headFiles: { 'AGENTS.md': UNLINKED, ...guide },
    mainFiles: { 'AGENTS.md': UNLINKED, ...guide },
    entries: [guideChange],
  });
  assert.deepEqual({ lane: control.lane, route: control.route, kinds: control.kinds }, { lane: 'document', route: 'inert', kinds: ['prose'] }, 'with no instruction reaching it the page is inert prose');

  assertReached(
    laneOver({
      baseFiles: { 'AGENTS.md': UNLINKED, ...guide },
      headFiles: { 'AGENTS.md': LINKED, ...guide },
      mainFiles: { 'AGENTS.md': UNLINKED, ...guide },
      entries: [agentsChange(UNLINKED, LINKED), guideChange],
    }),
    'the instruction is on the head side',
  );
  assertReached(
    laneOver({
      baseFiles: { 'AGENTS.md': LINKED, ...guide },
      headFiles: { 'AGENTS.md': UNLINKED, ...guide },
      mainFiles: { 'AGENTS.md': UNLINKED, ...guide },
      entries: [agentsChange(LINKED, UNLINKED), guideChange],
    }),
    'the instruction is on the base side',
  );
  assertReached(
    laneOver({
      baseFiles: { 'AGENTS.md': UNLINKED, ...guide },
      headFiles: { 'AGENTS.md': UNLINKED, ...guide },
      mainFiles: { 'AGENTS.md': LINKED, ...guide },
      entries: [guideChange],
    }),
    'the instruction is only on the trusted main',
  );
});

// new behaviour
test('ANTI-REGRESSION lane: a prose path named only in a workflow or TOML root is an instruction, and a JSON root adds no edge', () => {
  const set = closure(
    {
      'AGENTS.md': '',
      '.github/workflows/x.yml': 'steps:\n  - run: cat docs/CRED.md\n  - run: cat `docs/ticked.md`\n',
      '.codex/agents/seat.toml': 'instructions = "read docs/TOMLNOTE.md first"\n',
      'config/ci.yaml': 'guide: docs/yamlnote.txt\n',
      '.agents/lane-policy.json': '{"assets": ["docs/note.md"], "note": "docs/jsonnote.md"}\n',
      '.claude/settings.json': '{"guide": "docs/settingsnote.md"}\n',
      'docs/CRED.md': '',
      'docs/ticked.md': '',
      'docs/TOMLNOTE.md': '',
      'docs/yamlnote.txt': '',
      'docs/note.md': '',
      'docs/jsonnote.md': '',
      'docs/settingsnote.md': '',
    },
    { manifestPaths: ['AGENTS.md', 'config/ci.yaml'] },
  );

  assert.deepEqual(chainOf(set, 'docs/CRED.md'), ['.github/workflows/x.yml', 'docs/cred.md'], 'a path named in a workflow is reached from it');
  assert.ok(set.has('docs/ticked.md'), 'a backticked token in a workflow is an edge');
  assert.deepEqual(chainOf(set, 'docs/TOMLNOTE.md'), ['.codex/agents/seat.toml', 'docs/tomlnote.md'], 'a path named in a TOML root is reached from it');
  assert.deepEqual(chainOf(set, 'docs/yamlnote.txt'), ['config/ci.yaml', 'docs/yamlnote.txt'], 'a manifest-listed .yaml root is scanned too');
  for (const path of ['docs/note.md', 'docs/jsonnote.md', 'docs/settingsnote.md']) {
    assert.equal(set.has(path), false, `${path} is named only in a JSON root, which names paths as data`);
  }
});

// new behaviour
test('lane: an angle-bracket destination with a space and a path with an uppercase extension reach their targets', () => {
  const set = closure({
    'AGENTS.md': '[Guide](<docs/Release Guide.md>)\n\nSee `docs/RULES.MD`.\n\n[Notes]: <docs/Ref Notes.md>\n',
    '.github/workflows/x.yml': 'steps:\n  - run: cat docs/CRED.MD\n',
    'docs/Release Guide.md': '',
    'docs/Ref Notes.md': '',
    'docs/RULES.MD': '',
    'docs/CRED.MD': '',
  });

  assert.deepEqual(chainOf(set, 'docs/Release Guide.md'), ['agents.md', 'docs/release guide.md'], 'an angle-bracket destination is read whole to its closing >, its space included');
  assert.deepEqual(chainOf(set, 'docs/Ref Notes.md'), ['agents.md', 'docs/ref notes.md'], 'existing behaviour: a reference definition with an angle-bracket destination is read whole to its closing >, its space included');
  assert.deepEqual(chainOf(set, 'docs/RULES.MD'), ['agents.md', 'docs/rules.md'], 'a path token with an uppercase .MD extension is an edge');
  assert.deepEqual(chainOf(set, 'docs/CRED.MD'), ['.github/workflows/x.yml', 'docs/cred.md'], 'a workflow path token with an uppercase .MD extension is an edge');
});
