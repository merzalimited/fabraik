// init-documents.test.mjs — the documents `fabraik init` writes hold what the installed contract test requires of them
// (workflow-contract.test.mjs: the product headings, the Surfaces rows, the profile headings and Conventions rows),
// and the marker line marks exactly the starters.
// Run: node --test scripts/lib/init-documents.test.mjs   (or `npm run test:scripts`)
// Price tag: in-process string checks, no subprocess. The starter security-link check reads path existence; the guide-link
// check also reads the workflow guide pages and this repository's testing strategy from disk and parses them in process.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { fromMarkdown } from 'mdast-util-from-markdown';
import {
  manualTail, noInterfacePage, pointerPage, starterArchitecture, starterCodingStandards, starterDesignSystem, starterDiagrams,
  FORMAT_DOCUMENTS, starterGlossary, starterIndex, starterProfile, starterTestingStrategy, starterTours, starterTracker, STARTER_MARKER,
} from './init-documents.mjs';
import { productTailShapeProblem, profileShapeProblem } from './repository-shape.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const BOARD = { owner: 'octocat', ownerType: 'user', repository: 'Widgets', project: 7 };
const WEB = { runtimes: ['claude', 'codex'], board: BOARD, userInterface: true, webInterface: true };
const SCREEN = { runtimes: ['claude'], board: BOARD, userInterface: true, webInterface: false };
const MARKDOWN_BOARD = { tracker: 'markdown', owner: 'octocat', ownerType: 'user', repository: 'Widgets' };
const LINEAR_BOARD = { tracker: 'linear', owner: 'octocat', ownerType: 'user', repository: 'Widgets', team: 'ENG' };
const NO_INTERFACE = { runtimes: ['claude', 'codex'], board: BOARD, userInterface: false, webInterface: false };

test('the manual tail holds exactly the four product headings, the six surface rows and a numbered guarantee', () => {
  const tail = manualTail();
  assert.equal(productTailShapeProblem(tail), undefined);
  const surfaces = tail.slice(tail.indexOf('## Surfaces\n'));
  assert.ok(surfaces.split('\n').find((line) => /^\d+\. /.test(line))?.startsWith('1. '), 'the guarantees start with a numbered item 1.');
  const securityRow = /** @type {string} */ (surfaces.split('\n').find((line) => line.startsWith('|') && line.split('|')[1].trim() === 'security review'));
  const targets = [...securityRow.split('|')[2].matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((match) => match[1]);
  assert.deepEqual(targets, ['.agents/skills/shared-files/SKILL.md']);
  assert.ok(securityRow.includes('](.agents/skills/shared-files/SKILL.md#guard-and-capability-activation)'));
  for (const target of targets) assert.ok(existsSync(resolve(ROOT, target)), `the security review row links ${target}, which does not exist`);
});

test('the manual tail names the sweep and triage manuals on the security review row only where the sweep is on', () => {
  const MANUALS_TEXT = ", the documentation sweep and triage manuals' scope table, landing rule, stop rules and permitted-actions lists";
  const securityRow = (tail) => tail.split('\n').find((line) => line.startsWith('|') && line.split('|')[1].trim() === 'security review');
  const off = manualTail();
  const on = manualTail({ docSweep: true });
  assert.equal(productTailShapeProblem(on), undefined);
  assert.ok(securityRow(on).includes(`secret custody${MANUALS_TEXT}; the guide:`), 'the sweep-on row names the manual surfaces before the guide');
  assert.ok(!securityRow(off).includes('sweep'), 'the sweep-off row names no sweep surface');
  assert.equal(manualTail({ docSweep: false }), off);
  assert.equal(on.replace(MANUALS_TEXT, ''), off, 'the sweep-on tail differs from the sweep-off tail by that text alone');
});

test('the profile holds the four headings and the five convention rows, and its visual verification row follows the interface answers', () => {
  const CONVENTION_NAMES = ['generated artifacts', 'visual verification', 'fixtures', 'documentation routines', 'before ready'];
  // The rows under the Conventions heading, header and separator dropped: each row's name, and the last row's prompt.
  const assertConventionRows = (profile) => {
    const lines = profile.split('\n');
    const rows = lines.slice(lines.indexOf('## Conventions') + 1).filter((line) => line.startsWith('|')).slice(2);
    assert.deepEqual(rows.map((line) => line.split('|')[1].trim()), CONVENTION_NAMES);
    assert.ok(rows.at(-1).split('|')[2].trim().startsWith('Starter: '), 'the before ready row carries a starter prompt');
  };
  const visualRow = (answers) => {
    const profile = starterProfile(answers);
    assert.equal(profile.split('\n')[0], '# Widgets repository profile');
    assert.equal(profileShapeProblem(profile), undefined);
    assertConventionRows(profile);
    return /** @type {string} */ (profile.split('\n').find((line) => line.startsWith('| visual verification |'))).split('|')[2].trim();
  };

  // Mechanical facts only: the starter prefix, the link and the rule path each answer brings, never the sentences.
  const MANUAL_LINK = '](../AGENTS.md#review-and-visual-verification)';
  const SKILL_LINK = '](skills/create-verification-skill/SKILL.md)';
  const BROWSER_RULE = '`.codex/rules/playwright.rules`';

  for (const directDocs of [undefined, true, false]) {
    const profile = starterProfile({ ...WEB, directDocs });
    assert.ok(profile.includes('`scripts/gates/pre-push-main`'), 'the profile names the optional customer gate');
    assert.equal(profileShapeProblem(profile), undefined);
  }

  const web = visualRow(WEB);
  assert.ok(web.startsWith('Starter: ') && web.includes(MANUAL_LINK), 'a web interface gets a starter row that links the manual');
  assert.ok(web.includes(BROWSER_RULE), 'a web interface under Codex names the browser rule');
  const claudeOnly = visualRow({ ...WEB, runtimes: ['claude'] });
  assert.ok(claudeOnly.includes(MANUAL_LINK) && !claudeOnly.includes('playwright.rules'), 'a Claude-only repository names no Codex rule');

  const screen = visualRow(SCREEN);
  assert.ok(screen.startsWith('Starter: '), 'an interface that is not a web interface gets a starter row');
  assert.ok(!screen.includes(MANUAL_LINK) && !screen.includes('playwright.rules') && !screen.includes('Playwright'), 'an interface that is not a web interface gets no browser guidance');

  const none = visualRow(NO_INTERFACE);
  assert.ok(!none.startsWith('Starter:') && !none.includes(MANUAL_LINK) && !none.includes('playwright.rules'), 'no user interface leaves nothing to fill and no browser guidance');
  assert.ok(web.includes(SKILL_LINK) && claudeOnly.includes(SKILL_LINK) && screen.includes(SKILL_LINK), 'every interface answer links the verification skill');
  assert.ok(!none.includes(SKILL_LINK), 'no user interface links no verification skill');
  assert.equal(new Set([web, claudeOnly, screen, none]).size, 4, 'each answer gets a row of its own');

  const routinesRow = (profile) => profile.split('\n').find((line) => line.startsWith('| documentation routines |'));
  const sweepOn = starterProfile({ ...WEB, docSweep: true });
  assert.equal(profileShapeProblem(sweepOn), undefined);
  assertConventionRows(sweepOn);
  assert.notEqual(routinesRow(sweepOn), routinesRow(starterProfile(WEB)), 'the sweep turned on gets a routines row of its own');
  for (const path of ['docs/DOC-SWEEP.md', 'docs/SWEEP-TRIAGE.md']) assert.ok(routinesRow(sweepOn).includes(`\`${path}\``), `the sweep-on routines row names ${path}`);
});

test('a starter page holds the marker line, and the index, the pointer page and the no-interface page do not', () => {
  assert.equal(STARTER_MARKER, '<!-- fabraik-starter:blank -->');
  const hasMarker = (page) => page.split('\n').includes(STARTER_MARKER);
  const starters = [manualTail(), starterProfile(WEB), starterGlossary(), starterCodingStandards(), starterTestingStrategy(), starterDesignSystem(), starterTracker(BOARD), starterTracker(MARKDOWN_BOARD), starterTracker(LINEAR_BOARD), starterArchitecture(), starterTours(), starterDiagrams()];
  for (const page of starters) assert.ok(hasMarker(page), `a starter holds the marker line: ${page.split('\n')[0]}`);
  const sectionOf = { 'docs/ARCHITECTURE.md': '## Parts and interfaces', 'docs/TOURS.md': '## First tour', 'docs/DIAGRAMS.md': '## System context' };
  assert.deepEqual(FORMAT_DOCUMENTS.map(({ path }) => path), Object.keys(sectionOf));
  for (const { path, starter } of FORMAT_DOCUMENTS) assert.ok(starter().split('\n').includes(sectionOf[path]), `${path} is paired with its own starter`);
  const settled = [starterIndex(WEB), starterIndex(NO_INTERFACE), pointerPage('Coding standards', 'docs/CODING-STANDARDS.md', 'docs/standards.md'), noInterfacePage()];
  for (const page of settled) assert.ok(!hasMarker(page), `a settled page holds no marker line: ${page.split('\n')[0]}`);
});

test('the tracker page and the index of a markdown install point to the markdown cards manual and name no GitHub Project or label step, and those of a GitHub install name the manual nowhere', () => {
  const markdown = starterTracker(MARKDOWN_BOARD);
  assert.ok(markdown.includes('`.agents/cards/<N>.md`'), 'the card path');
  assert.ok(markdown.includes('`octocat/Widgets`'), 'the repository its pull requests live in');
  assert.ok(markdown.includes('[docs/MARKDOWN-CARDS.md](MARKDOWN-CARDS.md)'), markdown);
  assert.doesNotMatch(markdown, /GitHub Project|label settings/);
  const github = starterTracker(BOARD);
  assert.ok(github.includes('GitHub Project 7') && github.includes('label settings of the'), github);
  assert.ok(!github.includes('MARKDOWN-CARDS'), github);

  const rowCells = (index) => index.split('\n').filter((line) => line.startsWith('|')).map((line) => line.split('|')[1].trim());
  assert.ok(rowCells(starterIndex({ ...WEB, board: MARKDOWN_BOARD })).includes('[MARKDOWN-CARDS.md](MARKDOWN-CARDS.md)'));
  assert.ok(!starterIndex(WEB).includes('MARKDOWN-CARDS'));
});

test('starterTracker and starterIndex under linear name docs/LINEAR-CARDS.md and carry no Workstream section', () => {
  const linear = starterTracker(LINEAR_BOARD);
  assert.ok(linear.includes('issues of the Linear team `ENG`'), linear);
  assert.ok(linear.includes('`octocat/Widgets`'), 'the repository its pull requests live in');
  assert.ok(linear.includes('[docs/LINEAR-CARDS.md](LINEAR-CARDS.md)'), linear);
  assert.ok(linear.includes('kept in the Linear team: `epic`, `enhancement`, `task`, `bug`,\n`documentation`.'), linear);
  assert.doesNotMatch(linear, /Workstream|GitHub Project|MARKDOWN-CARDS/);
  assert.equal(linear.split('\n').filter((line) => line.startsWith('## ')).join('|'), '## The tracker|## Issue body sections|## Triage labels|## When a skill says "publish to the issue tracker"');
  assert.ok(starterTracker(BOARD).includes('## Workstream convention'), 'a GitHub install keeps its Workstream section');
  assert.ok(!starterTracker(BOARD).includes('LINEAR-CARDS'));
  assert.ok(!starterTracker(MARKDOWN_BOARD).includes('LINEAR-CARDS'));

  const rows = (index) => index.split('\n').filter((line) => line.startsWith('| ['));
  const row = '| [LINEAR-CARDS.md](LINEAR-CARDS.md) | instruction | How cards live in a Linear team and what each card step becomes there. |';
  assert.ok(rows(starterIndex({ ...WEB, board: LINEAR_BOARD })).includes(row));
  assert.ok(!starterIndex({ ...WEB, board: LINEAR_BOARD }).includes('MARKDOWN-CARDS'));
  assert.ok(!starterIndex(WEB).includes('LINEAR-CARDS'));
  assert.ok(!starterIndex({ ...WEB, board: MARKDOWN_BOARD }).includes('LINEAR-CARDS'));
});

test('starterTracker renders configured GitHub guidance', () => {
  const configuration = {
    routingField: null,
    routingOptions: [],
    parkedLane: { field: 'Lane', option: 'Waiting for product' },
    kindLabels: { epic: 'work-item', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' },
  };
  const routed = { ...configuration, routingField: 'Workstream', routingOptions: ['Go-to-market', 'Product', 'Platform'] };
  const board = { owner: 'acme-org', ownerType: 'organization', repository: 'widgets', project: 7 };
  for (const profile of [configuration, routed]) {
    for (const epic of ['work-item', JSON.parse('"work-\\u0060item\\u0060-$(probe)"')]) {
      const tracker = starterTracker(board, { ...profile, kindLabels: { ...profile.kindLabels, epic } });
      for (const key of ['KIND_LABELS', 'KIND_LABELS.epic', 'PARKED_LANE', 'scripts/lib/board-config.mjs']) {
        assert.ok(tracker.includes(key), key);
      }
      assert.ok(tracker.includes('node scripts/board-add.mjs <issue#> <Status>' + (profile.routingField ? ' <routing option>' : '')));
      if (profile.routingField) {
        assert.ok(tracker.includes('## Workstream convention'));
      } else {
        assert.doesNotMatch(tracker, /Workstream|Go-to-market|Product|Platform|<routing option>/);
      }
      for (const value of [epic, 'Waiting for product', '`epic`', '`enhancement`', '`task`', '`bug`', '`documentation`']) {
        assert.ok(!tracker.includes(value), `guidance references configuration keys instead of ${JSON.stringify(value)}`);
      }
    }
  }
  assert.ok(starterTracker(BOARD).includes('## Workstream convention'));
  assert.equal(starterTracker(MARKDOWN_BOARD, configuration), starterTracker(MARKDOWN_BOARD));
  assert.equal(starterTracker(LINEAR_BOARD, configuration), starterTracker(LINEAR_BOARD));
});

test('a pointer page links the document of the customer relative to the fixed path', () => {
  const pointer = (fixedPath, linkedPath) => pointerPage('Coding standards', fixedPath, linkedPath);
  const sibling = pointer('docs/CODING-STANDARDS.md', 'docs/engineering/standards.md');
  assert.equal(sibling.split('\n')[0], '# Coding standards');
  assert.ok(sibling.includes('[docs/engineering/standards.md](engineering/standards.md)'), sibling);
  assert.match(pointer('docs/CODING-STANDARDS.md', 'standards/coding.md'), /\[standards\/coding\.md\]\(\.\.\/standards\/coding\.md\)/);
  assert.match(pointer('GLOSSARY.md', 'docs/glossary.md'), /\[docs\/glossary\.md\]\(docs\/glossary\.md\)/);
});

// Handwritten examples are independent of the starter generators and of the policy's constants/readers.
test('repository shape checks preserve the stated valid and invalid examples', () => {
  const product = `## Product
Widgets.
## Hard constraints
Keep guard outcomes.
## Architecture seams
None.
## Surfaces
| Surface | Widgets |
|---|---|
| plan-first | Guards |
| owner-directed | Gates |
| sign-off | Guards |
| security review | [Guide](docs/AI-WORKFLOW.md) |
| hard to undo | Secrets |
| wide reach | Manuals |
1. Keep guard outcomes.
`;
  const profile = `## Product
Widgets.
## Architecture seams
None.
## Grounding
The framework manual.
## Conventions
| Convention | Widgets |
|---|---|
| generated artifacts | None |
| visual verification | By hand |
| fixtures | None |
| documentation routines | Inactive |
`;
  const tailHeadings = (held) => `after the shared section it must hold exactly the headings Product, Hard constraints, Architecture seams, Surfaces, in that order; it holds ${held}.`;
  const surfaceRows = (held) => `its Surfaces table must hold exactly the rows plan-first, owner-directed, sign-off, security review, hard to undo, wide reach, in that order; it holds ${held}.`;
  const surfacesUnread = 'The Surfaces heading must end its line with a line feed and stand above its table: the installed test reads neither carriage-return line endings nor a heading that ends the file.';
  const profileHeadings = (held) => `The profile must hold exactly the headings Product, Architecture seams, Grounding, Conventions, in that order; it holds ${held}.`;
  const conventionRows = (held) => `The Conventions table must hold exactly the rows generated artifacts, visual verification, fixtures, documentation routines, in that order, and may end with the row before ready; it holds ${held}.`;
  const conventionsUnread = 'The Conventions heading must end its line with a line feed and stand above its table: the installed test reads neither carriage-return line endings nor a heading that ends the file.';
  const productExamples = [
    ['valid', product, undefined],
    ['empty', '', tailHeadings('none')],
    ['missing heading', product.replace('## Hard constraints\n', ''), tailHeadings('Product, Architecture seams, Surfaces')],
    ['duplicate heading', product.replace('## Product\n', '## Product\n## Product\n'), tailHeadings('Product, Product, Hard constraints, Architecture seams, Surfaces')],
    ['reordered headings', product.replace('## Product\n', '## Hard constraints\n').replace('## Hard constraints\nKeep', '## Product\nKeep'), tailHeadings('Hard constraints, Product, Architecture seams, Surfaces')],
    ['missing row', product.replace('| wide reach | Manuals |\n', ''), surfaceRows('plan-first, owner-directed, sign-off, security review, hard to undo')],
    ['duplicate row', `${product}| wide reach | Manuals |\n`, surfaceRows('plan-first, owner-directed, sign-off, security review, hard to undo, wide reach, wide reach')],
    ['reordered rows', product.replace('| plan-first | Guards |\n| owner-directed | Gates |', '| owner-directed | Gates |\n| plan-first | Guards |'), surfaceRows('owner-directed, plan-first, sign-off, security review, hard to undo, wide reach')],
    ['empty table', product.slice(0, product.indexOf('| plan-first')), surfaceRows('none')],
    ['heading at end-of-file', product.slice(0, product.indexOf('## Surfaces') + '## Surfaces'.length), surfacesUnread],
    ['carriage-return section ending', product.replaceAll('\n', '\r\n'), surfacesUnread],
  ];
  const profileExamples = [
    ['valid', profile, undefined],
    ['empty', '', profileHeadings('none')],
    ['renamed heading', profile.replace('## Product\n', '## Overview\n'), profileHeadings('Overview, Architecture seams, Grounding, Conventions')],
    ['missing heading', profile.replace('## Grounding\n', ''), profileHeadings('Product, Architecture seams, Conventions')],
    ['duplicate heading', profile.replace('## Product\n', '## Product\n## Product\n'), profileHeadings('Product, Product, Architecture seams, Grounding, Conventions')],
    ['reordered headings', profile.replace('## Product\n', '## Grounding\n').replace('## Grounding\nThe', '## Product\nThe'), profileHeadings('Grounding, Architecture seams, Product, Conventions')],
    ['missing row', profile.replace('| fixtures | None |\n', ''), conventionRows('generated artifacts, visual verification, documentation routines')],
    ['duplicate row', `${profile}| fixtures | None |\n`, conventionRows('generated artifacts, visual verification, fixtures, documentation routines, fixtures')],
    ['reordered rows', profile.replace('| fixtures | None |\n| documentation routines | Inactive |', '| documentation routines | Inactive |\n| fixtures | None |'), conventionRows('generated artifacts, visual verification, documentation routines, fixtures')],
    ['trailing before ready row', `${profile}| before ready | None |\n`, undefined],
    ['before ready row out of place', profile.replace('| documentation routines | Inactive |', '| before ready | None |\n| documentation routines | Inactive |'), conventionRows('generated artifacts, visual verification, fixtures, before ready, documentation routines')],
    ['duplicate before ready row', `${profile}| before ready | None |\n| before ready | None |\n`, conventionRows('generated artifacts, visual verification, fixtures, documentation routines, before ready, before ready')],
    ['empty table', profile.slice(0, profile.indexOf('| generated artifacts')), conventionRows('none')],
    ['heading at end-of-file', profile.slice(0, profile.indexOf('## Conventions') + '## Conventions'.length), conventionsUnread],
    ['carriage-return section ending', profile.replaceAll('\n', '\r\n'), conventionsUnread],
  ];
  for (const [name, text, expected] of productExamples) assert.equal(productTailShapeProblem(text), expected, `product: ${name}`);
  for (const [name, text, expected] of profileExamples) assert.equal(profileShapeProblem(text), expected, `profile: ${name}`);
});

test('every workflow guide link into the testing strategy lands on a heading of the starter and of this repository', () => {
  const walk = (node, visit) => { visit(node); for (const child of node.children ?? []) walk(child, visit); };
  const collect = (node, types) => { const found = []; walk(node, (each) => { if (types.includes(each.type)) found.push(each); }); return found; };
  // A second copy of the slug rule in docs-site.test.mjs `markdownHeadings`, kept because that one is local to another test file.
  const slugs = (markdown) => collect(fromMarkdown(markdown), ['heading']).map((heading) => collect(heading, ['text', 'inlineCode']).map((part) => part.value).join('')
    .toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'));
  const pages = resolve(ROOT, 'workflow');
  const strategyLink = '../docs/TESTING-STRATEGY.md#';
  const fragments = readdirSync(pages).filter((name) => name.endsWith('.md')).flatMap((name) => collect(fromMarkdown(readFileSync(resolve(pages, name), 'utf8')), ['link'])
    .filter((link) => link.url.startsWith(strategyLink)).map((link) => link.url.slice(strategyLink.length)));
  assert.ok(fragments.length > 0, 'workflow/ links no TESTING-STRATEGY.md fragment, so the check proves nothing');
  const starter = slugs(starterTestingStrategy());
  const repository = slugs(readFileSync(resolve(ROOT, 'docs/TESTING-STRATEGY.md'), 'utf8'));
  for (const fragment of fragments) {
    assert.ok(starter.includes(fragment), `a workflow guide links TESTING-STRATEGY.md#${fragment}, which is no heading of the starter testing strategy`);
    assert.ok(repository.includes(fragment), `a workflow guide links TESTING-STRATEGY.md#${fragment}, which is no heading of docs/TESTING-STRATEGY.md`);
  }
});

test('the pack templates are exactly the five fixed packs, each a title, one Rules list and optional labelled tool config, with at most five rules and at most 25 prose lines', () => {
  const folder = new URL('./init-packs/', import.meta.url);
  const names = readdirSync(folder).filter((name) => name.endsWith('.md')).sort();
  assert.deepEqual(names, ['api-data.md', 'cli-infra.md', 'python.md', 'typescript.md', 'ui-web.md']);
  const heading = (node, depth) => node?.type === 'heading' && node.depth === depth;
  const text = (node) => node.children.map((part) => part.value ?? '').join('');
  for (const name of names) {
    const source = readFileSync(new URL(name, folder), 'utf8');
    const [title, rulesHeading, list, ...config] = fromMarkdown(source).children;
    assert.ok(heading(title, 1), `${name}: the first node is not a depth-1 title`);
    assert.ok(heading(rulesHeading, 2) && text(rulesHeading) === 'Rules', `${name}: the second node is not the depth-2 "Rules" heading`);
    assert.equal(list?.type, 'list', `${name}: the third node is not the Rules list`);
    for (const item of list.children) {
      assert.deepEqual(item.children.map((child) => child.type), ['paragraph'], `${name}: a rule holds more than one plain paragraph`);
    }
    assert.ok(list.children.length <= 5, `${name}: ${list.children.length} rules, at most 5 allowed`);
    if (config.length > 0) {
      assert.ok(heading(config[0], 2) && text(config[0]) === 'Tool config', `${name}: the node after the Rules list is not the depth-2 "Tool config" heading`);
      for (const node of config.slice(1)) {
        assert.ok(node.type === 'paragraph' || (node.type === 'code' && node.lang !== null), `${name}: tool config holds a ${node.type} node, only paragraphs and labelled code are allowed`);
      }
    }
    const codeLines = new Set();
    for (const node of config) {
      if (node.type !== 'code') continue;
      const { start, end } = /** @type {import("unist").Position} */ (node.position);
      for (let line = start.line; line <= end.line; line += 1) codeLines.add(line);
    }
    const prose = source.split('\n').filter((line, index) => line.trim() !== '' && !codeLines.has(index + 1));
    assert.ok(prose.length <= 25, `${name}: ${prose.length} prose lines, at most 25 allowed`);
  }
});
