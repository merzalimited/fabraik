// init-project-files.test.mjs — the machine-read files `fabraik init` writes into a customer repository: each is what its
// reader accepts. The settings go to the real settings reader, the board configuration is written out and imported, the
// package merge is run on hand-written files, the ignore lines are compared with this repository's ignore file, and both
// workflow texts are parsed with js-yaml. The Codex browser rule and the starter workflow are trust-perimeter text: one
// test each pins that they never allow and never ask for more than reading.
// Run: node --test scripts/lib/init-project-files.test.mjs   (or `npm run test:scripts`)
// Price tag: in-process tests; four write and import scratch modules, two parse the workflow files (one also resolves
// the starter's concurrency group against fixture contexts) and one imports the lint configuration with its two
// packages; no subprocess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import * as fabraikBoard from './board-config.mjs';
import lintConfig, { workflowBlock, realpathBlock } from './lint-config.mjs';
import { readSettingsHeader } from './runtimes.mjs';
import {
  BROWSER_RULES,
  IGNORE_LINES,
  STARTER_WORKFLOW,
  activatesHooks,
  boardConfigParts,
  lintScript,
  mergeIgnore,
  mergePackage,
  starterBoardConfig,
  starterBrowserRule,
  starterIgnore,
  starterPackage,
  starterSettings,
} from './init-project-files.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const readRoot = (path) => readFileSync(join(ROOT, path), 'utf8');

const BARE = 'git config core.hooksPath .githooks';
const STOCK = `${BARE} || true`;
const ALL_RUNTIMES = ['claude', 'codex'];

// A hand-written stand-in for the package.json of the Fabraik copy, so the expected values are not read from the code
// that copies them.
const SOURCE = {
  engines: { node: '>=20.19.0' },
  scripts: {
    lint: 'eslint everything',
    'lint:docs': 'node scripts/doc-lint.mjs',
    prepare: STOCK,
    test: 'npm run test:scripts',
    'test:scripts': 'node --test "scripts/lib/*.test.mjs"',
    'docs:build': 'eleventy',
  },
  dependencies: {
    htmlparser2: '10.1.0',
    'mdast-util-from-markdown': '2.0.3',
    'mdast-util-gfm': '3.1.0',
    'micromark-extension-gfm': '3.0.0',
    nunjucks: '3.2.4',
  },
  devDependencies: { '@11ty/eleventy': '3.1.6', '@eslint/js': '^10.0.1', eslint: '^10.5.0', globals: '^17.6.0', 'js-yaml': '4.3.2' },
};

test('the settings an install writes pass the settings check and record the documentation sweep answer', () => {
  for (const [runtimes, greptile, crossFamilyReview, docSweep, herdr] of /** @type {[string[], boolean, boolean | undefined, boolean, boolean][]} */ ([[ALL_RUNTIMES, true, true, true, true], [ALL_RUNTIMES, false, false, false, false], [['codex'], false, undefined, true, true], [['claude'], true, undefined, false, false]])) {
    const text = starterSettings({ runtimes, greptile, docSweep, herdr, crossFamilyReview, coordinator: 'claude', waitForOwner: 'always', planApproval: false });
    assert.ok(text.startsWith('{\n  "version": 1,\n') && text.endsWith('}\n'), 'two-space indent and a final newline');
    const header = readSettingsHeader(text, 'settings.json');
    assert.deepEqual(header.runtimes, runtimes);
    assert.equal(header.greptile, greptile);
    assert.equal(header.docSweep, docSweep);
    assert.equal(header.herdr, herdr);
    assert.equal(header.crossFamilyReview, crossFamilyReview === true);
    assert.deepEqual(header.settings, { version: 1, runtimes, seats: {}, greptile, herdr, docSweep, ...(crossFamilyReview ? { crossFamilyReview: true } : {}), planApproval: false, waitForOwner: 'always', ...(herdr ? { coordinator: { runtime: 'claude' } } : {}) });
  }
});

test('starterSettings writes the recommended setup with the Gemini reviewer only where Claude and Codex cross-check, the Herdr coordinator runtime, and seats empty', () => {
  const recommended = { runtimes: ALL_RUNTIMES, greptile: false, herdr: true, docSweep: true, docsSite: 'local', crossFamilyReview: true, gemini: true, coordinator: 'claude', waitForOwner: 'on-screen', planApproval: false };
  const text = starterSettings(recommended);
  assert.equal(text, [
    '{',
    '  "version": 1,',
    '  "runtimes": [',
    '    "claude",',
    '    "codex"',
    '  ],',
    '  "seats": {},',
    '  "greptile": false,',
    '  "herdr": true,',
    '  "docSweep": true,',
    '  "docsSite": "local",',
    '  "crossFamilyReview": true,',
    '  "planApproval": false,',
    '  "waitForOwner": "on-screen",',
    '  "coordinator": {',
    '    "runtime": "claude"',
    '  },',
    '  "supplementalReviewer": {',
    '    "runtime": "antigravity"',
    '  }',
    '}',
    '',
  ].join('\n'));
  const header = readSettingsHeader(text, 'settings.json');
  assert.equal(header.supplementalReviewer?.runtime, 'antigravity');
  assert.equal(header.coordinator.runtime, 'claude');

  for (const [name, changes] of /** @type {[string, object][]} */ ([
    ['one runtime with gemini', { runtimes: ['claude'], crossFamilyReview: undefined }],
    ['both runtimes without cross-family review', { crossFamilyReview: false }],
  ])) {
    const written = starterSettings({ ...recommended, ...changes });
    assert.equal(readSettingsHeader(written, 'settings.json').supplementalReviewer, null, name);
    assert.equal('supplementalReviewer' in JSON.parse(written), false, name);
  }

  const codex = starterSettings({ runtimes: ['codex'], greptile: true, herdr: true, docSweep: false, docsSite: 'off', gemini: false, coordinator: 'codex', waitForOwner: 'when-needed', planApproval: true });
  assert.deepEqual(readSettingsHeader(codex, 'settings.json').settings, { version: 1, runtimes: ['codex'], seats: {}, greptile: true, herdr: true, docSweep: false, planApproval: true, waitForOwner: 'when-needed', coordinator: { runtime: 'codex' } });

  const noHerdr = starterSettings({ runtimes: ['claude'], greptile: false, herdr: false, docSweep: true, docsSite: 'off', gemini: false, coordinator: 'claude', waitForOwner: 'always', planApproval: false });
  assert.deepEqual(readSettingsHeader(noHerdr, 'settings.json').settings, { version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: true, planApproval: false, waitForOwner: 'always' });
});

test('starterBoardConfig renders a module whose exports are the answered board, its kind of owner included, and the Status, routing and label values of this copy', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'init-project-files-'));
  try {
    for (const [ownerType, owner, repository, project] of /** @type {[string, string, string, number][]} */ ([['user', 'octocat', 'widgets', 7], ['organization', 'acme-co', 'Gadgets.js', 12]])) {
      const answers = { owner, ownerType, repository };
      const text = starterBoardConfig({ ...answers, project });
      const { before, after } = boardConfigParts(answers);
      assert.equal(text, `${before}${project}${after}`);
      assert.ok(text.startsWith('// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.\n'));

      const file = join(scratch, `${ownerType}.mjs`);
      writeFileSync(file, text);
      const written = await import(pathToFileURL(file).href);

      assert.deepEqual(Object.keys(written).sort(), Object.keys(fabraikBoard).sort(), 'the same twelve exports');
      assert.equal(written.BOARD_OWNER, owner);
      assert.equal(written.BOARD_OWNER_TYPE, ownerType);
      assert.equal(written.BOARD_PROJECT_NUMBER, project);
      assert.equal(written.BOARD_REPOSITORY, repository);
      for (const name of ['STATUS_OPTIONS', 'PICKABLE_STATUSES', 'WAIT_STATUSES', 'TERMINAL_STATUSES', 'ROUTING_FIELD', 'ROUTING_OPTIONS', 'PARKED_LANE', 'KIND_LABELS']) {
        assert.deepEqual(written[name], fabraikBoard[name], name);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('starterBoardConfig renders a supported explicit board profile', async () => {
  const configuration = {
    routingField: null,
    routingOptions: [],
    parkedLane: { field: 'Lane', option: 'Waiting for product' },
    kindLabels: { epic: 'work-item', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' },
  };
  const text = starterBoardConfig({ owner: 'acme-org', ownerType: 'organization', repository: 'widgets', project: 7 }, configuration);
  const scratch = mkdtempSync(join(tmpdir(), 'init-project-files-'));
  try {
    const file = join(scratch, 'prepared.mjs');
    writeFileSync(file, text);
    const written = await import(pathToFileURL(file).href);
    assert.deepEqual({ ...written }, {
      BOARD_OWNER: 'acme-org',
      BOARD_OWNER_TYPE: 'organization',
      BOARD_PROJECT_NUMBER: 7,
      BOARD_REPOSITORY: 'widgets',
      STATUS_OPTIONS: ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done'],
      PICKABLE_STATUSES: ['Backlog', 'Ready'],
      WAIT_STATUSES: ['Awaiting push'],
      TERMINAL_STATUSES: ['Done'],
      ROUTING_FIELD: null,
      ROUTING_OPTIONS: [],
      PARKED_LANE: { field: 'Lane', option: 'Waiting for product' },
      KIND_LABELS: { epic: 'work-item', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' },
    }, 'exact exports, including no legacy or additional keys');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('starterBoardConfig writes the markdown install as the GitHub starter with no project, plus the two tracker lines, and the module imports with a null project and the markdown tracker', async () => {
  const text = starterBoardConfig({ owner: 'octocat', ownerType: 'user', repository: 'widgets', tracker: 'markdown' });
  assert.equal(text, `// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.

export const BOARD_OWNER = "octocat";
export const BOARD_OWNER_TYPE = "user";
export const BOARD_PROJECT_NUMBER = null;
export const BOARD_REPOSITORY = "widgets";

export const STATUS_OPTIONS = ["Backlog","Ready","In progress","Awaiting push","In review","Done"];
export const PICKABLE_STATUSES = ["Backlog","Ready"];
export const WAIT_STATUSES = ["Awaiting push"];
export const TERMINAL_STATUSES = ["Done"];

export const ROUTING_FIELD = "Workstream";
export const ROUTING_OPTIONS = ["Go-to-market","Product","Platform"];
export const PARKED_LANE = null;
export const KIND_LABELS = {"epic":"epic","feature":"enhancement","task":"task","bug":"bug","docs":"documentation"};
// Cards are markdown files under .agents/cards; docs/MARKDOWN-CARDS.md says how each card step works.
export const TRACKER = "markdown";
`);
  const scratch = mkdtempSync(join(tmpdir(), 'init-project-files-'));
  try {
    const file = join(scratch, 'markdown.mjs');
    writeFileSync(file, text);
    const written = await import(pathToFileURL(file).href);
    assert.equal(written.BOARD_PROJECT_NUMBER, null);
    assert.equal(written.TRACKER, 'markdown');
    assert.deepEqual(Object.keys(written).sort(), [...Object.keys(fabraikBoard), 'TRACKER'].sort());
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('starterBoardConfig under linear writes the tracker, the team, the starter state mapping and no routing', async () => {
  const text = starterBoardConfig({ owner: 'octocat', ownerType: 'user', repository: 'widgets', tracker: 'linear', team: 'ENG' });
  assert.equal(text, `// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.

export const BOARD_OWNER = "octocat";
export const BOARD_OWNER_TYPE = "user";
export const BOARD_PROJECT_NUMBER = null;
export const BOARD_REPOSITORY = "widgets";

export const STATUS_OPTIONS = ["Backlog","Ready","In progress","Awaiting push","In review","Done"];
export const PICKABLE_STATUSES = ["Backlog","Ready"];
export const WAIT_STATUSES = ["Awaiting push"];
export const TERMINAL_STATUSES = ["Done"];

export const ROUTING_FIELD = null;
export const ROUTING_OPTIONS = [];
export const PARKED_LANE = null;
export const KIND_LABELS = {"epic":"epic","feature":"enhancement","task":"task","bug":"bug","docs":"documentation"};
// Cards are Linear issues of one team; docs/LINEAR-CARDS.md says how each card step works.
export const TRACKER = "linear";
export const LINEAR_TEAM = "ENG";
export const LINEAR_STATES = {"Backlog":"Backlog","Ready":"Todo","In progress":"In Progress","Awaiting push":"Awaiting Push","In review":"In Review","Done":"Done"};
`);
  const scratch = mkdtempSync(join(tmpdir(), 'init-project-files-'));
  try {
    const file = join(scratch, 'linear.mjs');
    writeFileSync(file, text);
    const written = await import(pathToFileURL(file).href);
    assert.equal(written.BOARD_PROJECT_NUMBER, null);
    assert.equal(written.ROUTING_FIELD, null);
    assert.deepEqual(written.ROUTING_OPTIONS, []);
    assert.equal(written.TRACKER, 'linear');
    assert.equal(written.LINEAR_TEAM, 'ENG');
    assert.deepEqual(Object.keys(written.LINEAR_STATES), written.STATUS_OPTIONS, 'one Linear state for each Status column');
    assert.deepEqual(Object.keys(written).sort(), [...Object.keys(fabraikBoard), 'TRACKER', 'LINEAR_TEAM', 'LINEAR_STATES'].sort());
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('mergePackage adds only what is missing, keeps the indent and the order of the file, and returns a complete file unchanged', () => {
  const customer = JSON.stringify({
    name: 'mine',
    scripts: { start: 'node a.js', test: 'jest' },
    devDependencies: { eslint: '^9.0.0' },
    dependencies: { globals: '^15.0.0' },
  }, null, 4);
  const { text, kept } = mergePackage(customer, SOURCE, ALL_RUNTIMES);
  assert.ok(text.startsWith('{\n    "name": "mine",\n'), 'the four-space indent is kept');
  assert.ok(text.endsWith('}\n'));
  const merged = JSON.parse(text);
  assert.deepEqual(Object.keys(merged), ['name', 'scripts', 'devDependencies', 'dependencies', 'engines']);
  assert.deepEqual(merged.scripts, {
    start: 'node a.js',
    test: 'jest',
    lint: lintScript(ALL_RUNTIMES),
    'lint:docs': 'node scripts/doc-lint.mjs',
    prepare: STOCK,
    'test:scripts': 'node --test "scripts/lib/*.test.mjs"',
  });
  assert.deepEqual(merged.devDependencies, { eslint: '^9.0.0', '@eslint/js': '^9.0.0' });
  assert.deepEqual(merged.dependencies, { globals: '^15.0.0' }, 'a package under dependencies counts as present');
  assert.deepEqual(merged.engines, { node: '>=20.19.0' });
  assert.deepEqual(kept, [
    { key: 'scripts.test', value: 'jest', expected: 'npm run test:scripts' },
    { key: 'devDependencies.eslint', value: '^9.0.0', expected: '^10.5.0' },
    { key: 'dependencies.globals', value: '^15.0.0', expected: '^17.6.0' },
  ]);

  assert.ok(mergePackage('{"name":"x"}', SOURCE, ALL_RUNTIMES).text.startsWith('{\n  "name": "x",\n'), 'two spaces where the file has no indent');
  assert.ok(mergePackage(JSON.stringify({ name: 'x' }, null, '\t'), SOURCE, ALL_RUNTIMES).text.startsWith('{\n\t"name": "x",\n'), 'a tab indent is kept');

  const complete = starterPackage(SOURCE, { repository: 'Widgets', runtimes: ALL_RUNTIMES });
  assert.equal(JSON.parse(complete).name, 'widgets');
  assert.equal(JSON.parse(complete).private, true);
  assert.deepEqual(mergePackage(complete, SOURCE, ALL_RUNTIMES), { text: complete, kept: [] });
  assert.equal(JSON.parse(starterPackage(SOURCE, { repository: '.github', runtimes: ALL_RUNTIMES })).name, undefined, 'no name that npm would refuse');

  const odd = '{"scripts":{"lint":"eslint .","lint:docs":"x","prepare":"git config core.hooksPath .githooks","test":"y","test:scripts":"z"},"engines":{"node":">=18"},"devDependencies":{"@eslint/js":"1","eslint":"2","globals":"3"}}';
  const unchanged = mergePackage(odd, SOURCE, ALL_RUNTIMES);
  assert.equal(unchanged.text, odd, 'a file that needs nothing is returned byte for byte');
  assert.deepEqual(unchanged.kept.map(({ key }) => key), ['scripts.lint', 'scripts.lint:docs', 'scripts.prepare', 'scripts.test', 'scripts.test:scripts', 'engines.node', 'devDependencies.@eslint/js', 'devDependencies.eslint', 'devDependencies.globals']);
});

test('with the sweep on the package names the five parser pins under dependencies, keeps a differing nunjucks pin with a notice, refuses a differing parser pin and refuses a pin held only under devDependencies', () => {
  const pins = JSON.parse(readRoot('package.json')).dependencies;
  assert.deepEqual(Object.keys(pins), ['htmlparser2', 'mdast-util-from-markdown', 'mdast-util-gfm', 'micromark-extension-gfm', 'nunjucks']);
  assert.deepEqual(SOURCE.dependencies, pins, 'the stand-in holds the pins of this repository');

  const sweepPackage = JSON.parse(starterPackage(SOURCE, { repository: 'widgets', runtimes: ALL_RUNTIMES, docSweep: true }));
  assert.deepEqual(sweepPackage.dependencies, pins);
  assert.deepEqual(Object.keys(sweepPackage), ['name', 'private', 'engines', 'scripts', 'dependencies', 'devDependencies']);
  assert.equal('dependencies' in JSON.parse(starterPackage(SOURCE, { repository: 'widgets', runtimes: ALL_RUNTIMES, docSweep: false })), false);

  const added = mergePackage('{"name":"mine"}', SOURCE, ALL_RUNTIMES, true);
  assert.deepEqual(JSON.parse(added.text).dependencies, pins);
  assert.equal('dependencies' in JSON.parse(mergePackage('{"name":"mine"}', SOURCE, ALL_RUNTIMES, false).text), false, 'no pin where the sweep is off');
  const complete = starterPackage(SOURCE, { repository: 'Widgets', runtimes: ALL_RUNTIMES, docSweep: true });
  assert.deepEqual(mergePackage(complete, SOURCE, ALL_RUNTIMES, true), { text: complete, kept: [] });

  const differing = mergePackage(JSON.stringify({ dependencies: { nunjucks: '3.0.0' } }), SOURCE, ALL_RUNTIMES, true);
  assert.equal(JSON.parse(differing.text).dependencies.nunjucks, '3.0.0', 'a pin that differs is kept');
  assert.deepEqual(differing.kept.filter(({ key }) => key.startsWith('dependencies.')), [{ key: 'dependencies.nunjucks', value: '3.0.0', expected: '3.2.4' }]);

  assert.throws(
    () => mergePackage(JSON.stringify({ dependencies: { htmlparser2: '^9.0.0' } }), SOURCE, ALL_RUNTIMES, true),
    { message: `package.json: "htmlparser2" is "^9.0.0", and the sweep-scope check's four parsers are pinned at the versions it was tested with, so nothing was written. Set "htmlparser2" to "${pins.htmlparser2}" under "dependencies" and run again.` },
  );
  assert.equal(JSON.parse(mergePackage(JSON.stringify({ dependencies: { htmlparser2: '^9.0.0' } }), SOURCE, ALL_RUNTIMES, false).text).dependencies.htmlparser2, '^9.0.0', 'a differing parser pin is not judged where the sweep is off');

  const devOnly = JSON.stringify({ devDependencies: { 'micromark-extension-gfm': '3.0.0' } });
  assert.throws(
    () => mergePackage(devOnly, SOURCE, ALL_RUNTIMES, true),
    { message: 'package.json: "micromark-extension-gfm" is under "devDependencies", and the sweep-scope workflow installs only "dependencies" with npm ci --omit=dev, so nothing was written. Move it to "dependencies" and run again.' },
  );
  assert.equal(JSON.parse(mergePackage(devOnly, SOURCE, ALL_RUNTIMES, false).text).devDependencies['micromark-extension-gfm'], '3.0.0', 'a package held there is not judged where the sweep is off');
  const both = mergePackage(JSON.stringify({ dependencies: { nunjucks: '3.2.4' }, devDependencies: { nunjucks: '3.2.4' } }), SOURCE, ALL_RUNTIMES, true);
  assert.equal(JSON.parse(both.text).dependencies.nunjucks, '3.2.4', 'a pin also under dependencies is not refused');
});

test('mergePackage adds a missing @eslint/js at the version the eslint of the target is kept at, and at the version of this copy where the target holds no eslint', () => {
  const merge = (customer) => mergePackage(JSON.stringify(customer), SOURCE, ALL_RUNTIMES);

  const underDev = merge({ devDependencies: { eslint: '^9.0.0' } });
  assert.deepEqual(JSON.parse(underDev.text).devDependencies, { eslint: '^9.0.0', '@eslint/js': '^9.0.0', globals: '^17.6.0' });
  assert.deepEqual(underDev.kept, [{ key: 'devDependencies.eslint', value: '^9.0.0', expected: '^10.5.0' }]);

  const underDeps = merge({ dependencies: { eslint: '^9.0.0' } });
  const merged = JSON.parse(underDeps.text);
  assert.deepEqual(merged.dependencies, { eslint: '^9.0.0' });
  assert.deepEqual(merged.devDependencies, { '@eslint/js': '^9.0.0', globals: '^17.6.0' });
  assert.deepEqual(underDeps.kept, [{ key: 'dependencies.eslint', value: '^9.0.0', expected: '^10.5.0' }]);

  assert.deepEqual(JSON.parse(merge({}).text).devDependencies, { '@eslint/js': '^10.0.1', eslint: '^10.5.0', globals: '^17.6.0' });

  const both = merge({ devDependencies: { '@eslint/js': '^8.0.0', eslint: '^9.0.0' } });
  assert.deepEqual(JSON.parse(both.text).devDependencies, { '@eslint/js': '^8.0.0', eslint: '^9.0.0', globals: '^17.6.0' });
  assert.deepEqual(both.kept.filter(({ key }) => key.startsWith('devDependencies.')), [
    { key: 'devDependencies.@eslint/js', value: '^8.0.0', expected: '^10.0.1' },
    { key: 'devDependencies.eslint', value: '^9.0.0', expected: '^10.5.0' },
  ]);

  // A value that names a source is no version, so it is not copied to a package of another name.
  for (const value of ['npm:eslint@^9.0.0', 'file:../eslint', 'github:eslint/eslint', 'eslint-9.0.0.tgz', 'eslint-9.0.0.TAR.GZ', '.', '..']) {
    assert.throws(
      () => merge({ devDependencies: { eslint: value } }),
      { message: `package.json: its "eslint" is ${JSON.stringify(value)}, which names a source and not a version, so this command cannot choose the "@eslint/js" that matches it, and nothing was written. Add "@eslint/js" to "devDependencies" at the version of that eslint and run again.` },
      value,
    );
  }
  // A range or tag names a version, so it is copied from eslint to @eslint/js unchanged.
  for (const value of ['9.x', '>=9 <10', 'latest', '^9.0.0-rc.1']) {
    assert.equal(JSON.parse(merge({ devDependencies: { eslint: value } }).text).devDependencies['@eslint/js'], value, value);
  }
  const aliased = `${JSON.stringify({ ...JSON.parse(starterPackage(SOURCE, { repository: 'Widgets', runtimes: ALL_RUNTIMES })), devDependencies: { '@eslint/js': '^9.0.0', eslint: 'npm:eslint@^9.0.0', globals: '^17.6.0' } }, null, 2)}\n`;
  assert.equal(mergePackage(aliased, SOURCE, ALL_RUNTIMES).text, aliased);
});

test('mergePackage refuses a file that is not one JSON object', () => {
  for (const text of ['', 'not json', '[]', '[{"name":"x"}]', '"x"', 'null', '7', '{"scripts":"node a.js"}', '{"scripts":{},"engines":[]}']) {
    assert.throws(() => mergePackage(text, SOURCE, ALL_RUNTIMES), /package\.json/, JSON.stringify(text));
  }
});

test('mergePackage keeps a prepare script that is the bare command or the stock line, and refuses any other, naming the way out', () => {
  const stockOfThisRepository = JSON.parse(readRoot('package.json')).scripts.prepare;
  for (const value of [stockOfThisRepository, BARE, `  ${STOCK}  `]) {
    const text = JSON.stringify({ scripts: { prepare: value } });
    assert.equal(JSON.parse(mergePackage(text, SOURCE, ALL_RUNTIMES).text).scripts.prepare, value, JSON.stringify(value));
    assert.equal(activatesHooks(value), true, JSON.stringify(value));
  }
  const refused = [
    'husky',
    'git config core.hooksPath .husky',
    'git config core.hooksPath .githooks-old',
    `${BARE} && npm run build`,
    `${STOCK}; exit 1`,
    `echo ${BARE}`,
    `${BARE} || echo skipped`,
    `${BARE} || true )`,
    7,
    null,
    false,
  ];
  for (const value of refused) {
    const text = JSON.stringify({ scripts: { prepare: value } });
    assert.equal(activatesHooks(value), false, JSON.stringify(value));
    assert.throws(() => mergePackage(text, SOURCE, ALL_RUNTIMES), (/** @type {Error} */ error) => {
      assert.ok(error.message.includes(`"${BARE}"`) && error.message.includes(`"${STOCK}"`), 'names both accepted lines');
      assert.match(error.message, /holds only package\.json/);
      assert.match(error.message, /script of another name/);
      return true;
    }, JSON.stringify(value));
  }
});

test('the lint script an install adds names the carried configuration file, whose default export is the workflow and realpath blocks, and an existing lint script is left as it is and listed as kept', () => {
  const prefix = 'eslint --config scripts/lib/lint-config.mjs scripts';
  for (const [runtimes, expected] of /** @type {[readonly string[], string][]} */ ([
    [ALL_RUNTIMES, `${prefix} .claude/hooks .codex/hooks`],
    [['claude'], `${prefix} .claude/hooks`],
    [['codex'], `${prefix} .codex/hooks`],
  ])) {
    assert.equal(lintScript(runtimes), expected);
    assert.equal(JSON.parse(starterPackage(SOURCE, { repository: 'widgets', runtimes })).scripts.lint, expected);
    assert.equal(JSON.parse(mergePackage('{}', SOURCE, runtimes).text).scripts.lint, expected);
  }
  assert.ok(existsSync(join(ROOT, 'scripts/lib/lint-config.mjs')), 'the configuration file the script names exists');
  assert.deepEqual(lintConfig, [workflowBlock, realpathBlock]);

  const { text, kept } = mergePackage('{"scripts":{"lint":"eslint ."}}', SOURCE, ALL_RUNTIMES);
  assert.equal(JSON.parse(text).scripts.lint, 'eslint .');
  assert.deepEqual(kept, [{ key: 'scripts.lint', value: 'eslint .', expected: lintScript(ALL_RUNTIMES) }]);
});

test('the ignore lines an install writes are lines of the ignore file of this repository, in its order', () => {
  const lines = readRoot('.gitignore').split('\n');
  const block = lines.slice(0, lines.indexOf('.DS_Store')).filter((line) => line !== '' && !line.startsWith('#'));
  assert.equal(block.length, 13);
  assert.deepEqual(IGNORE_LINES, block);
  assert.ok(starterIgnore().startsWith('# Fabraik workflow\n.claude/*\n'));
  assert.ok(starterIgnore().endsWith('!.claude/hooks/\nnode_modules\n'));
});

test('mergeIgnore appends the block once and leaves a file that already holds it unchanged', () => {
  const block = starterIgnore();
  assert.equal(mergeIgnore('dist\n'), `dist\n\n${block}`);
  assert.equal(mergeIgnore('dist'), `dist\n\n${block}`, 'a file without a final line feed');
  const merged = mergeIgnore('dist\n');
  assert.equal(mergeIgnore(merged), merged);
  const customised = `coverage\n# Fabraik workflow\n.claude/*\n`;
  assert.equal(mergeIgnore(customised), customised);
});

test('the Codex browser rule holds two rules that prompt and none that allows', () => {
  const text = starterBrowserRule();
  assert.ok(text.endsWith(BROWSER_RULES));
  const comment = text.slice(0, text.length - BROWSER_RULES.length);
  assert.ok(comment.length > 0 && comment.split('\n').filter((line) => line !== '').every((line) => line.startsWith('#')), 'only comment lines come before the rules');
  const code = text.split('\n').filter((line) => !line.startsWith('#')).join('\n');
  assert.equal(code.match(/prefix_rule\(/g)?.length, 2);
  assert.deepEqual([...code.matchAll(/decision\s*=\s*"([^"]*)"/g)].map((match) => match[1]), ['prompt', 'prompt']);
  assert.doesNotMatch(code, /"(allow|forbidden)"/);
  assert.deepEqual([...code.matchAll(/pattern\s*=\s*(\[[^\]]*\])/g)].map((match) => JSON.parse(match[1])), [['npx', '--yes', 'playwright'], ['npx', 'playwright']]);
});

test("the starter workflow runs on pull_request only, grants read-only contents, persists no checkout credentials, uses only actions this repository pins and selects the quality job's Node, as every other Node declaration does", () => {
  const starter = yaml.load(STARTER_WORKFLOW);
  const repository = yaml.load(readRoot('.github/workflows/tests.yml'));
  const steps = (workflow) => Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
  const pinned = new Set(steps(repository).filter((step) => step.uses).map((step) => step.uses));

  assert.deepEqual(Object.keys(starter.on), ['pull_request']);
  assert.deepEqual(starter.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(starter.jobs), ['quality', 'test']);

  const checkouts = steps(starter).filter((step) => step.uses?.startsWith('actions/checkout@'));
  assert.ok(checkouts.length > 0);
  for (const step of checkouts) assert.equal(step.with['persist-credentials'], false);

  const used = steps(starter).filter((step) => step.uses).map((step) => step.uses);
  assert.ok(used.length > 0);
  for (const uses of used) {
    assert.ok(pinned.has(uses), `${uses} is pinned by this repository's workflow`);
    assert.match(uses, /@[0-9a-f]{40}$/);
  }

  const nodeOf = (workflow, job) => workflow.jobs[job].steps.find((step) => step.uses?.startsWith('actions/setup-node@')).with['node-version'];
  const reference = String(nodeOf(repository, 'quality_shard_1'));
  assert.equal(String(nodeOf(starter, 'quality')), reference, `the starter workflow selects Node ${nodeOf(starter, 'quality')}, not the quality job's ${reference}`);
  for (const path of ['package.json', 'docs-site/package.json']) {
    assert.equal(JSON.parse(readRoot(path)).engines.node, `>=${reference}`, `${path} engines.node`);
  }
  for (const path of ['package-lock.json', 'docs-site/package-lock.json']) {
    assert.equal(JSON.parse(readRoot(path)).packages[''].engines.node, `>=${reference}`, `${path} root engines.node`);
  }
  const provision = readRoot('.github/ci-runner/windows/provision.ps1').match(/^\$nodeVersion = '([^']+)'$/m)?.[1];
  assert.equal(provision, reference, `.github/ci-runner/windows/provision.ps1 $nodeVersion is ${provision}`);
  const archive = readRoot('docs/LOCAL-CI.md').match(/^\| `node-v([0-9.]+)-win-x64\.zip` \|/m)?.[1];
  assert.equal(archive, reference, `docs/LOCAL-CI.md installer row names Node ${archive}`);
});

test('ANTI-REGRESSION: a draft run of the starter workflow never shares a concurrency group with a ready run, and a newer ready run of the same pull request replaces an older one', () => {
  const { group, 'cancel-in-progress': cancelInProgress } = yaml.load(STARTER_WORKFLOW).concurrency;
  const run = (number, draft, sha, runId) => ({
    github: { workflow: 'tests', run_id: runId, sha, event: { pull_request: { number, draft, head: { sha } } } },
  });
  // A path lookup in the fixture context, not an expression evaluator: any other hole content fails loudly.
  const resolve = (context) => group.replace(/\$\{\{\s*([^}]*?)\s*\}\}/g, (hole, path) => {
    assert.match(path, /^[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*$/, `${hole} is a plain dotted path`);
    const value = path.split('.').reduce((node, key) => node?.[key], context);
    assert.ok(['string', 'number', 'boolean'].includes(typeof value), `${path} resolves to a string, number or boolean`);
    return String(value);
  });

  assert.equal(cancelInProgress, true);
  assert.notEqual(resolve(run(1, true, 'a', 1)), resolve(run(1, false, 'a', 2)), 'a draft run and a ready run of one pull request');
  assert.equal(resolve(run(1, false, 'a', 2)), resolve(run(1, false, 'b', 3)), 'two ready runs of one pull request on different commits');
  assert.notEqual(resolve(run(1, false, 'a', 2)), resolve(run(2, false, 'a', 4)), 'ready runs of different pull requests');
});
