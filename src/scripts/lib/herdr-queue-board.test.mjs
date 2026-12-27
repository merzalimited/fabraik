// herdr-queue-board.test.mjs: the panel's Board view: its columns, badges, project header and Needs you column. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import { refresh } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { QUEUE, QUEUE_USAGE, temporaryFolder, releasedHome, collectorDocument, terminalList, NO_TERMINALS, reportDocument, element, called,
  isDisabled, loadPanel, textOf, flatText, walk, buttonsIn, labelOf, OK, HOME, CHANGED, keyOf, versionOf, queueItem, panelCache, nameOf,
  strings, nodesOf, queueCall, ran, named, controlName, sendName, iconPaths, retroItem, tabsOf, DECISIONS, QUEUE_COMMANDS, SPACE_COMMANDS, viewSpec,
  inRepository, buttonOf, itemNames, itemScene, CLAUDE_CODE, openCoordinatorControls, COORDINATOR_RULES, FLOOR, FLOOR_ID, UNREADABLE_ENTRY, floorBoard, floorCard,
  herdrTab, herdrSpace, herdrPane, localTime, NOON_12TH, floorScene, floorRows, floorGrid, floorTileFace, floorTiles, tooltipOf, pathTo, colourOf,
  sizeOf, SHEET_ID, SHEET_CLOSE_ID, SHEET_PANEL_ID, SHEET_CARDS, sheetCache, nodeWithId, cardTileOf, hasShade, trackedFocused, onlyRefreshes,
  assertLines, KNOWN_AGENTS, BOARD_ID, boardOf, boardCard, boardColumnOf, titleOf, boardCardOf, boardScene, lastCall, declared,
  MOVED_TO_READY, MOVE_CARDS, moveCache, DRAG_CARDS, centreOf, IN_READY, handlerOf, dragOn, MOCKUP, MOCKUP_SHADES, HERDR_ROLES, presetScene,
  GRAPHITE_SCENE, PAPER_SCENE, SHOW_CARDS, switchesIn, switchOf, sheetSwitchOf, mergeOf, MERGES, mergeCache, mergeKey, reportRead, digestOpener,
  floorTileOf, keyIn, flowOf, SEEN_KEY, SEEN_NOW, MERGE_VIEW_PROPS, seenScene, SHEET_BODY_ID, SHEET_PULL_ID, drawnIn, agentMarksIn, markOf,
  headerOf, slimRowOf, topCounts, herdrAgent, VIEW_TABS, settingsScene, seatRead, press, control, showRuntime,
  openSeat, FLOWGAUGE, choiceRead, choiceScene, optionsOf, ADD_MAIN, openEditor, collapsesIn, assertInOrder, readCache, jobTerminal, SPINNER,
  PASTE_KEYS, pasteWith, DELIVER_VERSION, NON_ZERO_NOTE, receiptLine, receiptsOf, bodyOf, resultsOf, badgeColoursOf, inDone, sheetHeadOf,
  sheetFootOf, assertSheetControl, printed, refusedWith, nextTurn, decisionsScene, railRowOf, over, contrast } from './herdr-queue-fixtures.mjs';
/** @typedef {import('./herdr-queue-fixtures.mjs').Exec} Exec */
/** @typedef {import('./herdr-queue-fixtures.mjs').ExecResult} ExecResult */
/** @typedef {import('./herdr-queue-fixtures.mjs').PanelHost} PanelHost */

const SHELL_PROGRAM = { key: 'shell', name: 'zsh', icon: null, tint: false, tile: null, color: null, shell: true, agent: false };

const BOARD_COLUMN_IDS = ['needs', 'backlog', 'ready', 'progress', 'merged'].map((column) => `${BOARD_ID}column-${column}`);

const boardColumns = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => BOARD_COLUMN_IDS.includes(node.elementId));

const titlesIn = (node) => buttonsIn(node).filter((button) => button.elementId?.startsWith(`${BOARD_ID}title-`)).map(nameOf);

// The project dropdown's select, its trigger, and the rows its list draws while open.
function projectSelectOf(tree) {
  const selects = nodesOf(tree, 'select');
  assert.equal(selects.length, 1, `one project dropdown is drawn, found ${selects.length}`);
  return selects[0];
}
const projectTrigger = (tree) => nodesOf(projectSelectOf(tree), 'popup')[0].kids[0];
const projectOptions = (tree) => [...walk(projectSelectOf(tree))].map(([node]) => node)
  .filter((node) => called(node, 'role').at(-1)?.[0] === 'list_box_option');

const BADGE = /^(Next, card|Card) /;

test('the Board heads its project and places each card in its column, a proposal and an unknown column included', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(3, 'Unsorted', null, 1),
    boardCard(4, 'Build it', 'Ready', 1),
    boardCard(5, 'Proposed: Ready idea', 'Ready', 2),
    boardCard(6, 'Running', 'In progress', 1),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
    boardCard(9, 'Odd', 'Triage', 1),
  ];
  const boards = [boardOf('b', [boardCard(1, 'Elsewhere', 'Ready', 1)]), boardOf('a', cards)];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards })).render();
  const shown = strings(tree);
  const dropdown = projectTrigger(tree);
  assert.equal(flatText(dropdown), 'a (0)', `the header names a through the dropdown, with nothing waiting there: ${shown.join(' | ')}`);
  assert.ok([...walk(tree)].some(([node]) => /^Read at \d\d:\d\d$/.test(flatText(node))), 'the header shows when the queue was read');
  assert.equal(lastCall(dropdown, 'text_size'), 12, 'the dropdown is 12');

  assert.deepEqual(boardColumns(tree).map((column) => strings(column).slice(0, 2)),
    [['NEEDS YOU', '0'], ['BACKLOG', '4'], ['READY TO BUILD', '1'], ['IN PROGRESS', '3'], ['MERGED (24H)', '0 new']], 'five columns in order, each with its count');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'backlog')), ['Later', 'Add a thing', 'Unsorted', 'Ready idea'],
    'Backlog holds Backlog, no column and every proposal, in board order');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'ready')), ['Build it'], 'Ready holds the Ready card that is no proposal');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'progress')), ['Running', 'Merging one', 'Ship it'], 'In progress holds In progress, In review and Awaiting push');
  const suggested = 'Suggested card: accept or reject it in Needs you';
  assert.equal(strings(boardColumnOf(tree, 'backlog')).filter((line) => line === suggested).length, 2, 'each proposal says where it is answered');
  for (const line of ['Merging', 'Awaiting your yes']) assert.ok(strings(boardColumnOf(tree, 'progress')).includes(line), `In progress says ${line}`);
  assert.ok(strings(boardColumnOf(tree, 'needs')).includes('Nothing waiting on you'), 'an empty Needs you says so');
  const unknown = 'Card #9 is in Triage, which has no column here';
  assert.ok(shown.includes(unknown), 'a card in a column with no place is a problem line');
  assert.equal(colourOf(tree, unknown), 'foreground', 'the problem line is in the foreground');
  assert.ok(!boardColumns(tree).some((column) => strings(column).includes(unknown)), 'the problem line is in no column');
  assert.ok(!titlesIn(tree).includes('Odd') && !titlesIn(tree).includes('Elsewhere'), "neither that card nor another project's is drawn");
});

// new behaviour: the Board's columns are wells, each under a 2 high rule in its role, with an uppercase muted title and a tinted monospace count.
test("the Board's columns are five equal-width wells on surface, each under a 2 high rule in its role, with an uppercase muted title named in sentence case and a tinted monospace count", async () => {
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [boardCard(1, 'Later', 'Backlog', 1)])] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const expected = [
    ['needs', 'blocked', 'Needs you', '0'], ['backlog', 'idle', 'Backlog', '1'], ['ready', 'ansi5', 'Ready to build', '0'],
    ['progress', 'working', 'In progress', '0'], ['merged', 'ansi2', 'Merged (24h)', '0 new'],
  ];
  assert.equal(boardColumns(tree).length, 5, 'five columns');
  for (const [id, role, label, count] of expected) {
    const column = boardColumnOf(tree, id);
    assert.equal(called(column, 'flex_1').length, 1, `${label}: the well shares the width equally`);
    assert.deepEqual(called(column, 'flex_basis').at(-1), [0], `${label}: the well starts from no width, so its content never widens it`);
    assert.equal(lastCall(column, 'min_w'), 214, `${label}: the well is at least 214 wide`);
    assert.equal(lastCall(column, 'bg'), 'surface', `${label}: the well is on surface`);
    assert.equal(lastCall(column, 'rounded'), 8, `${label}: the well is rounded 8`);
    assert.equal(called(column, 'w').length, 0, `${label}: the well has no fixed width`);
    const rule = column.kids[0];
    assert.equal(lastCall(rule, 'h'), 2, `${label}: the first kid is a 2 high rule`);
    assert.equal(lastCall(rule, 'bg'), role, `${label}: the rule is in the ${role} role`);

    const title = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === label.toUpperCase());
    assert.ok(title, `${label}: the title is drawn in capitals: ${strings(column).join(' | ')}`);
    assert.equal(lastCall(title, 'text_size'), 11, `${label}: the title is 11`);
    assert.equal(called(title, 'font_semibold').length, 1, `${label}: the title is semibold`);
    assert.equal(lastCall(title, 'text_color'), 'muted', `${label}: the title is muted`);
    assert.equal(lastCall(title, 'accessibility_label'), label, `${label}: the title is named in sentence case`);

    const chip = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === count);
    assert.ok(chip, `${label}: the count ${count} is drawn alone`);
    assert.equal(lastCall(chip, 'bg'), `${role}26`, `${label}: the count is tinted in the role`);
    assert.equal(lastCall(chip, 'text_color'), 'foreground', `${label}: the count is in the foreground`);
    assert.equal(lastCall(chip, 'h'), 16, `${label}: the count is a 16 high compact chip`);
    assert.deepEqual(called(chip, 'font_family').at(-1), ['Fira Code'], `${label}: the count is monospace`);
  }
  const kanban = [...walk(tree)].map(([node]) => node).find((node) => node.kids.includes(boardColumnOf(tree, 'needs')));
  assert.equal(lastCall(kanban, 'p'), 10, 'the columns sit in 10 of padding');
  assert.equal(lastCall(kanban, 'gap'), 8, 'the columns are 8 apart');
});

// new behaviour: a column narrowed to its minimum keeps its header action whole by wrapping it to a second line.
test('a Board column header lets its action wrap below its title and count, so a narrow column never clips it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(), OK, {});
  const column = boardColumnOf(host.render(), 'merged');
  const action = nodeWithId(column, `${BOARD_ID}merged-seen-all`);
  assert.ok(action, 'the Merged column draws Mark all seen');
  const title = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === 'MERGED (24H)');
  assert.ok(title, 'the Merged column draws its title');
  const row = [...walk(column)].map(([node]) => node).filter((node) => drawnIn(node, title) && drawnIn(node, action)).at(-1);
  assert.ok(row && row !== column, 'the title and Mark all seen share a header row inside the column');
  assert.equal(lastCall(column, 'min_w'), 214, 'the column is at least 214 wide');
  assert.equal(called(row, 'flex_wrap').length, 1, 'the header row wraps, so Mark all seen drops below the title and count instead of being clipped');
});

// new behaviour: the mockup's unseen Merged card (.brd-card.l-done) leads its body with the "New" chip, the bare time in `dim`
// monospace and a ghost "Mark seen", 24 high, named for its merge and tooltipped "Mark as seen", under a `done` rule at its
// left; a seen card holds "merged at hh:mm" in `dim` and a muted title (`.brd-tbtn.muted`). Run on the graphite scene, where
// `dim` and `muted` differ.
test('a Merged entry not yet seen carries a done rule, a New chip, its time and Mark seen, and a seen one its merge time and a muted title', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [unseen, seen] = MERGES;
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(), OK, { [SEEN_KEY]: { [mergeKey(seen)]: SEEN_NOW } });
  Object.assign(host, GRAPHITE_SCENE);
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  const entryOf = (merge) => nodeWithId(tree, `${BOARD_ID}merged-entry-${merge.sha}`);
  const ruleOf = (entry) => [...walk(entry)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));

  const open = entryOf(unseen);
  assert.ok(open, 'the unseen merge is drawn');
  const rule = ruleOf(open);
  assert.ok(rule, 'an unseen entry has a 3 wide rule');
  assert.equal(lastCall(rule, 'bg'), mockup.done, 'the rule is done');
  const chip = [...walk(open)].map(([node]) => node).find((node) => node.kids.includes('New'));
  assert.ok(chip, 'an unseen entry draws its New chip');
  const markSeen = nodeWithId(tree, `${BOARD_ID}merged-seen-${unseen.sha}`);
  assert.ok(markSeen, 'an unseen entry draws its Mark seen');
  assert.deepEqual(flowOf(nodeWithId(tree, `${BOARD_ID}merged-line-${unseen.sha}`)), ['New', unseen.time, 'Record not checked yet', 'Mark seen'],
    'the line reads the chip, the bare time, the record badge, then Mark seen');
  assert.equal(colourOf(open, unseen.time), mockup.dim, 'the time is dim');
  assert.equal(sizeOf(open, unseen.time), 11, 'the time is 11');
  assert.equal(pathTo(open, unseen.time).flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', 'the time is monospace');
  assert.deepEqual(strings(markSeen), ['Mark seen'], 'the control holds its words');
  assert.equal(lastCall(markSeen, 'h'), 24, 'the control is 24 high');
  assert.equal(labelOf(markSeen), `Mark ${unseen.subject} as seen`, 'the control is named for its merge');
  assert.equal(tooltipOf(markSeen), 'Mark as seen', 'the control is tooltipped Mark as seen');
  assert.equal(lastCall(markSeen, 'border_color'), `${mockup.foreground}00`, 'the control is a ghost control, its outline clear at rest');
  assert.equal(colourOf(open, unseen.subject), mockup.foreground, 'an unseen title is in foreground');

  const done = entryOf(seen);
  assert.ok(done, 'the seen merge is drawn');
  assert.equal(ruleOf(done), undefined, 'a seen entry has no rule');
  assert.ok(![...walk(done)].some(([node]) => node.kids.includes('New')), 'a seen entry has no New chip');
  assert.equal(colourOf(done, `merged at ${seen.time}`), mockup.dim, 'a seen entry holds its merge time in dim');
  assert.equal(colourOf(done, seen.subject), mockup.muted, 'a seen title is muted');
});

// new behaviour: the mockup's Merged column ends in a footer slot (.brd-cfoot: 8 by 6 padding, a top border) holding a
// full-width outlined "Show all n merges" of at least 26 high; the control no longer sits in the list.
test("the Merged column's Show all control fills a footer below its list", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = [...MERGES, mergeOf('a'.repeat(40), 'Third merge (#14)', '09:30'), mergeOf('b'.repeat(40), 'Fourth merge (#15)', '09:40')];
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(merges), OK, {});
  Object.assign(host, GRAPHITE_SCENE);
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  const column = boardColumnOf(tree, 'merged');
  const list = nodeWithId(tree, `${BOARD_ID}list-merged`);
  const more = nodeWithId(tree, `${BOARD_ID}merged-more`);
  assert.ok(list && more, 'the column draws its list and its Show all control');
  assert.equal(nameOf(more), 'Show all 4 merges', 'the control names the whole count');
  assert.ok(!drawnIn(list, more), 'the control is not in the list');
  const footer = column.kids.find((kid) => typeof kid !== 'string' && drawnIn(kid, more));
  assert.ok(footer, 'the control sits in a footer of the column');
  assert.ok(column.kids.indexOf(footer) > column.kids.indexOf(list), 'the footer follows the list');
  assert.deepEqual(called(footer, 'border_t').at(-1), [1], 'the footer has a 1 high top border');
  assert.equal(lastCall(footer, 'border_color'), mockup.border, 'the footer border is in border');
  assert.deepEqual([lastCall(footer, 'px'), lastCall(footer, 'py')], [8, 6], 'the footer pads 8 across and 6 down');
  assert.equal(lastCall(more, 'min_h'), 26, 'the control is at least 26 high');
  assert.equal(called(more, 'w_full').length, 1, 'the control fills the footer');
  assert.equal(lastCall(more, 'border_color'), mockup.muted, 'the control is outlined in muted');
});

// Every Coordinator line card 858's plan writes, so a test can see that a view draws exactly one of them.
const COORDINATOR_LINES = ['Coordinator working', 'Coordinator waiting on you', 'Coordinator done', 'Coordinator idle', 'Coordinator starting',
  "No Coordinator tab in this project's space", 'Coordinator not running', 'No Herdr space for this project',
  "Coordinator state unread: Herdr is still loading this computer's spaces", "Coordinator state unread: Herdr reports this computer's layout unavailable",
  'Coordinator state unread: two spaces open this folder'];
// The strings a tree shows as lines: a Coordinator line's muted label is drawn apart from its state word, so the two join.
const shownLines = (shown) => shown.flatMap((text, index) => {
  if (text === 'Coordinator ') return [`${text}${shown[index + 1]}`];
  return shown[index - 1] === 'Coordinator ' ? [] : [text];
});

test("ANTI-REGRESSION: a project with no lead shows its own Coordinator's state from Herdr's live panes, never no lead running, and says why where it cannot be read", async () => {
  const project = (tabs) => herdrSpace('s1', '/repos/a', tabs);
  const jobs = herdrTab('s1-jobs', 'Jobs');
  const coordinator = herdrTab('s1-coordinator', 'Coordinator');
  // Another project's space, whose Coordinator works, and another computer whose layout is not read: neither is this
  // project's.
  const other = herdrSpace('s9', '/repos/other', [herdrTab('s9-coordinator', 'Coordinator')]);
  const machines = (layout) => [{ name: null, layout }, { name: 'mac', layout: layout === 'ready' ? 'unavailable' : 'ready' }];
  const scene = (status) => {
    // An agent in another tab of the space, and the other project's Coordinator, each in a state this case does not show.
    const elsewhere = status === 'blocked' ? 'done' : 'blocked';
    return { spaces: [other, project([jobs, coordinator])], machines: machines('ready'), panes: [
      herdrPane('p9', 's9-coordinator', elsewhere), herdrPane('p2', 's1-jobs', elsewhere),
      herdrPane('p0', 's1-coordinator', null, SHELL_PROGRAM), herdrPane('p1', 's1-coordinator', status),
    ] };
  };
  /** @type {[string, { spaces: object[], machines: object[], panes: object[] }, string][]} */
  const cases = [
    ['a working Coordinator', scene('working'), 'Coordinator working'],
    ['a Coordinator waiting on you', scene('blocked'), 'Coordinator waiting on you'],
    ['a Coordinator that finished', scene('done'), 'Coordinator done'],
    ['an idle Coordinator', scene('idle'), 'Coordinator idle'],
    ['a Coordinator that reports no state yet', scene(null), 'Coordinator starting'],
    ['a space with no Coordinator tab', { spaces: [other, project([jobs])], machines: machines('ready'),
      panes: [herdrPane('p9', 's9-coordinator', 'working'), herdrPane('p2', 's1-jobs', 'working')] }, "No Coordinator tab in this project's space"],
    ['a Coordinator tab holding only a shell', { spaces: [other, project([jobs, coordinator])], machines: machines('ready'),
      panes: [herdrPane('p9', 's9-coordinator', 'working'), herdrPane('p2', 's1-jobs', 'working'), herdrPane('p0', 's1-coordinator', null, SHELL_PROGRAM)] },
    'Coordinator not running'],
    ['an empty Coordinator tab', { spaces: [other, project([coordinator])], machines: machines('ready'), panes: [herdrPane('p9', 's9-coordinator', 'working')] },
      'Coordinator not running'],
    ['no space for the project', { spaces: [other], machines: machines('ready'), panes: [herdrPane('p9', 's9-coordinator', 'working')] },
      'No Herdr space for this project'],
    ["this computer's spaces still loading", { spaces: [], machines: machines('loading'), panes: [] },
      "Coordinator state unread: Herdr is still loading this computer's spaces"],
    ["this computer's layout unavailable", { spaces: [], machines: machines('unavailable'), panes: [] },
      "Coordinator state unread: Herdr reports this computer's layout unavailable"],
    ['two spaces on its folder', { spaces: [project([coordinator]), herdrSpace('s2', '/repos/a', [jobs])], machines: machines('ready'),
      panes: [herdrPane('p1', 's1-coordinator', 'working')] }, 'Coordinator state unread: two spaces open this folder'],
  ];
  for (const [why, { spaces, panes, machines: layouts }, line] of cases) {
    const board = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] });
    Object.assign(board, { spaceList: spaces, paneList: panes, machineList: layouts });
    const shown = strings(board.render());
    assert.deepEqual(shownLines(shown).filter((text) => COORDINATOR_LINES.includes(text)), [line], `${why}: the Board header says ${line}: ${shown.join(' | ')}`);
    assert.ok(!shown.some((text) => text.includes('No lead running here')), `${why}: the Board never says no lead runs here`);

    const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a')] });
    Object.assign(floor, { spaceList: spaces, paneList: panes, machineList: layouts });
    const row = floorGrid(floor.render())[0][0];
    assert.ok(!row.some((text) => text.includes('No lead running here')), `${why}: the Floor never says no lead runs here`);
    assert.ok(row.includes(line), `${why}: the Floor's project cell says ${line}: ${row.join(' | ')}`);
  }
});

test('ANTI-REGRESSION: a Coordinator tab holding agents in several states says working over done, and waiting on you over both', async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  for (const [states, line] of /** @type {[string[], string][]} */ ([
    [['done', 'working'], 'Coordinator working'],
    [['working', 'done'], 'Coordinator working'],
    [['idle', 'done', 'working'], 'Coordinator working'],
    [['working', 'blocked'], 'Coordinator waiting on you'],
    [['done', 'working', 'blocked'], 'Coordinator waiting on you'],
  ])) {
    const board = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] });
    Object.assign(board, { spaceList: spaces, paneList: states.map((status, n) => herdrPane(`p${n}`, 's1-coordinator', status)) });
    const shown = strings(board.render());
    assert.deepEqual(shownLines(shown).filter((text) => COORDINATOR_LINES.includes(text)), [line], `panes ${states.join(', ')}: the Board header says ${line}: ${shown.join(' | ')}`);
  }
});

// The Board of project `a` at `/repos/a` with its Coordinator controls open, where Herdr lists `programs`.
async function coordinatorBoard(coordinator, programs) {
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  host.agentPrograms = programs;
  host.setCache({ ...panelCache([]), boards: [boardOf('a', [], { moves: true, places: true, coordinator })] });
  await host.panel.load();
  return openCoordinatorControls(host);
}

test('1211 the Board saves Antigravity and offers Open Antigravity once only where Herdr lists it installed', async () => {
  const repository = '/repos/a';
  const ANTIGRAVITY = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true, run: ['agy'], installed: true };
  const listed = [...KNOWN_AGENTS, ANTIGRAVITY];
  const missing = [...KNOWN_AGENTS, { ...ANTIGRAVITY, installed: false }];
  const optedIn = { runtime: 'antigravity', installed: ['claude', 'codex', 'antigravity'] };
  const button = 'Open Antigravity once';
  const openers = (tree) => buttonsIn(tree).filter((found) => controlName(found) === button);
  const opens = (tree) => buttonsIn(tree).map(controlName).filter((name) => name?.startsWith('Open ')).sort();

  const host = await coordinatorBoard(optedIn, listed);
  const tree = host.render();
  assert.ok(strings(tree).includes('Saved default: Antigravity'), `the saved Antigravity default is drawn: ${strings(tree).join(' | ')}`);
  assert.equal(colourOf(tree, 'Saved default: Antigravity'), 'muted');
  assert.deepEqual(openers(tree).map(isDisabled), [false], 'one enabled Open Antigravity once control is drawn');
  assert.deepEqual(opens(tree), ['Open Antigravity once', 'Open Claude Code once', 'Open Codex once'], 'Claude and Codex keep their controls');
  await host.click(openers(tree)[0]);
  assert.deepEqual(ran(host), [queueCall('open-coordinator', repository, 'antigravity')]);
  assert.ok(strings(host.render()).includes('Requested Antigravity for this session.'));

  const absent = (await coordinatorBoard(optedIn, missing)).render();
  assert.deepEqual(openers(absent), [], 'no control where Herdr lists Antigravity as not installed');
  assert.ok(strings(absent).includes('Antigravity is not installed on this machine.'), strings(absent).join(' | '));
  assert.equal(colourOf(absent, 'Antigravity is not installed on this machine.'), 'muted');

  const unread = (await coordinatorBoard(optedIn, new Error('herdr is starting'))).render();
  assert.deepEqual(openers(unread), [], 'no control where the program list is unread');
  assert.ok(strings(unread).includes('Antigravity availability not read: herdr is starting'), strings(unread).join(' | '));

  const unsaved = (await coordinatorBoard({ runtime: 'claude', installed: ['claude', 'codex'] }, listed)).render();
  assert.deepEqual(openers(unsaved), [], 'no control without the opt-in');
  assert.doesNotMatch(strings(unsaved).join('\n'), /Antigravity/, 'no Antigravity line without the opt-in');
  assert.deepEqual(opens(unsaved), ['Open Claude Code once', 'Open Codex once']);

  const tab = herdrTab('s1-coordinator', 'Coordinator');
  const running = await coordinatorBoard(optedIn, listed);
  Object.assign(running, { spaceList: [herdrSpace('s1', repository, [tab])], paneList: [herdrPane('p1', tab.id, 'idle', { ...CLAUDE_CODE, key: 'antigravity', name: 'Antigravity' })] });
  const busy = running.render();
  assert.deepEqual(openers(busy).map(isDisabled), [true], 'a running agy pane disables opening');
  assert.ok(strings(busy).includes('Coordinator is already open.'), strings(busy).join(' | '));
});

test('1211 the Board offers Antigravity only from a consistent saved choice and one readable program entry', async (t) => {
  const ANTIGRAVITY = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true, run: ['agy'], installed: true };
  const button = 'Open Antigravity once';
  const opens = (tree) => buttonsIn(tree).map(controlName).filter((name) => name?.startsWith('Open '));
  const inconsistentChoices = [{ runtime: 'claude', installed: ['claude', 'antigravity'] }, { runtime: 'antigravity', installed: ['claude'] }];

  for (const inconsistent of inconsistentChoices) {
    const tree = (await coordinatorBoard(inconsistent, [...KNOWN_AGENTS, ANTIGRAVITY])).render();
    assert.ok(strings(tree).join('\n').includes('invalid coordinator settings'), `${JSON.stringify(inconsistent)}: ${strings(tree).join(' | ')}`);
    assert.ok(!opens(tree).includes(button), `${JSON.stringify(inconsistent)} draws no ${button}`);
  }

  const saved = { runtime: 'antigravity', installed: ['claude', 'antigravity'] };
  const { installed, ...withoutInstalled } = ANTIGRAVITY;
  for (const programs of [[...KNOWN_AGENTS, withoutInstalled], [...KNOWN_AGENTS, ANTIGRAVITY, { ...ANTIGRAVITY, installed: false }]]) {
    const tree = (await coordinatorBoard(saved, programs)).render();
    const note = strings(tree).find((line) => line.startsWith('Antigravity availability not read:'));
    assert.ok(note, strings(tree).join(' | '));
    assert.equal(colourOf(tree, note), 'muted');
    assert.ok(!opens(tree).includes(button), `no ${button} control`);
    assert.ok(opens(tree).includes('Open Claude Code once'), 'Claude keeps its control');
  }

  const root = realpathSync(temporaryFolder(t, 'herdr-coordinator-'));
  const { home, cache } = releasedHome(t, [root]);
  for (const coordinator of inconsistentChoices) {
    await refresh({ home, runCollector: () => collectorDocument({ board: { cards: [], moves: true, places: true, coordinator } }), terminals: NO_TERMINALS });
    assert.deepEqual(cache().boards[0].coordinator, { unread: 'the queue reader returned invalid coordinator settings' }, JSON.stringify(coordinator));
  }
});

test('the Board header and the Floor row draw a Coordinator waiting on you as one pill in the foreground', async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  // A blocked Coordinator: the state whose pill the Board header and the Floor row are compared in.
  const scene = (host) => Object.assign(host, { spaceList: spaces, paneList: [herdrPane('p1', 's1-coordinator', 'blocked')], machineList: [{ name: null, layout: 'ready' }] });
  const board = scene(await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] })).render();
  const floor = scene(await floorScene({ ...panelCache([]), boards: [floorBoard('a')] })).render();
  // The Board header's and the Floor row's pill read in their role's text shade, which is the foreground on Herdr's own colours.
  for (const [why, tree] of [['the Board header', board], ['the Floor row', floorRows(floor)[0][0]]]) {
    assert.equal(colourOf(tree, 'Coordinator waiting on you'), 'foreground', `${why}: the pill reads label and state as one`);
  }
});

test('929 dispatches one coordinator open from a registered project', async (t) => {
  const scratch = realpathSync(temporaryFolder(t, 'herdr-coordinator-'));
  const repository = join(scratch, 'Project With Spaces');
  const unlisted = join(scratch, 'Unlisted');
  const escaped = join(scratch, 'Escaped');
  const alias = join(scratch, 'Alias');
  const record = join(scratch, 'calls.jsonl');
  const stub = `import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(record)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2), input: readFileSync(0, 'utf8') }) + '\\n');
if (process.argv.at(-1) === 'claude') {
  console.log('Coordinator is already open.');
  process.exitCode = 5;
}`;
  for (const root of [repository, unlisted]) {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'scripts', 'coordinator.mjs'), stub);
  }
  mkdirSync(escaped);
  symlinkSync(join(unlisted, 'scripts'), join(escaped, 'scripts'), 'junction');
  symlinkSync(repository, alias, 'junction');
  const { home } = releasedHome(t, [repository, alias, escaped]);
  rmSync(alias, { recursive: true });
  symlinkSync(unlisted, alias, 'junction');
  const cli = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], {
    encoding: 'utf8', input: 'this must not reach the opener', timeout: 10_000,
  });
  const opened = cli('open-coordinator', repository, 'codex');
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  const antigravity = cli('open-coordinator', repository, 'antigravity');
  assert.equal(antigravity.status, 0, antigravity.stdout + antigravity.stderr);
  const already = cli('open-coordinator', repository, 'claude');
  assert.equal(already.status, 5, already.stdout + already.stderr);
  assert.match(already.stdout + already.stderr, /already open/i);
  const unnamed = cli('open-coordinator', repository);
  assert.equal(unnamed.status, 0, unnamed.stdout + unnamed.stderr);
  for (const [root, reason] of /** @type {[string, RegExp][]} */ ([[unlisted, /machine record does not list/], [alias, /Register the project's real root to open its Coordinator\./],
    [escaped, /coordinator\.mjs|opener/i]])) {
    const fail = cli('open-coordinator', root, 'codex');
    assert.equal(fail.status, 1, fail.stdout + fail.stderr);
    assert.match(fail.stdout + fail.stderr, reason);
  }
  for (const args of [[], [repository, 'other'], [repository, 'codex', '--login', 'octocat']]) {
    const bad = cli('open-coordinator', ...args);
    assert.deepEqual({ status: bad.status, stderr: bad.stderr }, { status: 2, stderr: QUEUE_USAGE });
  }
  assert.deepEqual(readFileSync(record, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), [
    { cwd: repository, args: ['open', '--runtime', 'codex'], input: '' },
    { cwd: repository, args: ['open', '--runtime', 'antigravity'], input: '' },
    { cwd: repository, args: ['open', '--runtime', 'claude'], input: '' },
    { cwd: repository, args: ['open'], input: '' },
  ], 'each allowed press starts one opener with fixed arguments, and refusals start none');

  // Card #414, claim K3: the route is checked at the press. A Home whose roster enrolls a listed repository takes that
  // project's Coordinator, a Home opens its own, and a repository under an unread Home's `projects/` opens none.
  const owningHome = join(scratch, 'Home');
  const enrolledClone = join(owningHome, 'projects', 'enrolled');
  const unreadHome = join(scratch, 'Unread Home');
  const heldClone = join(unreadHome, 'projects', 'held');
  for (const root of [owningHome, enrolledClone, unreadHome, heldClone]) mkdirSync(join(root, 'scripts'), { recursive: true });
  for (const root of [owningHome, enrolledClone, heldClone]) writeFileSync(join(root, 'scripts', 'coordinator.mjs'), stub);
  const roster = { format: 1, projects: [{ name: 'enrolled', path: enrolledClone }] };
  for (const [root, reader] of [[owningHome, `process.stdout.write(${JSON.stringify(JSON.stringify(roster))});\n`],
    [unreadHome, "process.stderr.write('owner-queue: roster exploded\\n');\nprocess.exitCode = 1;\n"]]) {
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents', 'home-projects.json'), '{"projects":[]}');
    writeFileSync(join(root, 'scripts', 'owner-queue.mjs'), reader);
  }
  const { home: routedHome } = releasedHome(t, [owningHome, enrolledClone, unreadHome, heldClone]);
  const openRouted = (root) => spawnSync(process.execPath, [QUEUE, 'open-coordinator', root, 'codex', '--home', routedHome], {
    encoding: 'utf8', timeout: 30_000,
  });
  const openedSince = () => readFileSync(record, 'utf8').trim().split('\n').slice(4).map((line) => JSON.parse(line).cwd);
  const enrolled = openRouted(enrolledClone);
  assert.equal(enrolled.status, 1, `an enrolled clone is refused: ${enrolled.stdout}${enrolled.stderr}`);
  assert.ok(enrolled.stderr.includes("This project is now run from its Home. Refresh the queue, then open the Home's Coordinator."),
    enrolled.stderr);
  assert.deepEqual(openedSince(), [], 'the enrolled clone starts no opener');
  const itself = openRouted(owningHome);
  assert.equal(itself.status, 0, itself.stdout + itself.stderr);
  const held = openRouted(heldClone);
  assert.equal(held.status, 1, `a repository under an unread Home is refused: ${held.stdout}${held.stderr}`);
  assert.match(held.stderr, /not read, as its Home's project roster could not be read: the queue reader failed: owner-queue: roster exploded/);
  assert.deepEqual(openedSince(), [owningHome], 'only the Home that opens itself starts an opener');

  const { home: panelHome, cache: panelCacheRead } = releasedHome(t, [repository]);
  // The Board's Coordinator controls are opened first, so they are drawn.
  const expandedScene = async (/** @type {object} */ cache, /** @type {Exec} */ execResult = OK) => openCoordinatorControls(await boardScene(repository, cache, execResult));
  const claude = 'Open Claude Code once';
  const codex = 'Open Codex once';
  const saved = { runtime: 'claude', installed: ['claude', 'codex'] };
  const github = { cards: [], moves: true, places: true, coordinator: saved };
  const refreshWith = async (runCollector) => {
    await refresh({ home: panelHome, runCollector, terminals: NO_TERMINALS });
    return panelCacheRead();
  };
  const scene = (/** @type {{ runtime?: string, installed?: string[], unread?: string }} */ coordinator = saved, /** @type {Exec} */ execResult = OK) => expandedScene({ ...panelCache([]), boards: [
    { ...github, repository, folder: repository, coordinator },
  ] }, execResult);
  const controls = (tree) => buttonsIn(tree).filter((button) => [claude, codex].includes(controlName(button)));
  const enabled = (tree) => controls(tree).filter((button) => !isDisabled(button)).map(controlName);
  const refuses = async (host, reason) => {
    const tree = host.render();
    if (reason) assert.match(strings(tree).join('\n'), reason);
    assert.deepEqual(enabled(tree), []);
    for (const button of controls(tree)) await host.click(button);
    assert.deepEqual(ran(host), []);
    assert.deepEqual(host.runs, []);
  };

  const cacheWithBoth = await refreshWith(() => collectorDocument({ board: github }));
  assert.deepEqual(cacheWithBoth.boards[0].coordinator, saved, 'refresh keeps the valid optional field');
  const replies = [];
  const host = await expandedScene(cacheWithBoth, () => new Promise((resolve) => replies.push(resolve)));
  const tree = host.render();
  for (const line of ['Saved default: Claude Code', 'Choose for this session']) {
    assert.ok(strings(tree).includes(line), line);
  }
  assert.equal(colourOf(tree, 'Saved default: Claude Code'), 'muted');
  assert.deepEqual(enabled(tree), [claude, codex]);
  for (const button of controls(tree)) {
    assert.deepEqual([called(button, 'h').at(-1), called(button, 'px').at(-1), called(button, 'border_1').length], [[24], [8], 1]);
  }
  assert.deepEqual(ran(host), [], 'render starts no executor');
  const opening = host.click(named(tree, codex));
  await new Promise(setImmediate);
  const pending = host.render();
  assert.ok(strings(pending).includes('Opening…'));
  assert.deepEqual(enabled(pending), []);
  await host.click(named(pending, claude));
  const duplicate = host.click(named(tree, codex)); // A second click using the previous rendered control also refuses.
  assert.deepEqual(ran(host), [queueCall('open-coordinator', repository, 'codex')]);
  assert.deepEqual(host.runs, [], 'the mod uses no direct Herdr command');
  replies[0](OK);
  await Promise.all([opening, duplicate]);
  const requestText = strings(host.render());
  assert.ok(requestText.includes('Requested Codex for this session.'));
  assert.ok(requestText.includes('Saved default: Claude Code'));
  assert.ok(!requestText.includes('Opening…'));

  const single = await scene({ runtime: 'codex', installed: ['codex'] });
  assert.ok(strings(single.render()).includes('Saved default: Codex'));
  assert.deepEqual(enabled(single.render()), [codex]);

  const legacy = await expandedScene(await refreshWith(() => collectorDocument({ board: { ...github, coordinator: undefined } })));
  await refuses(legacy, /Saved default unavailable\. Refresh after updating this project's Fabraik release\./);
  await refuses(await scene({ unread: 'settings could not be read' }), /settings could not be read/);
  for (const [runtime, savedLabel, installed, installedLabel, button] of [
    ['codex', 'Codex', 'claude', 'Claude Code', claude],
    ['claude', 'Claude Code', 'codex', 'Codex', codex],
  ]) {
    const unavailable = { runtime, installed: [installed] };
    const cache = await refreshWith(() => collectorDocument({ board: { ...github, coordinator: unavailable } }));
    assert.deepEqual(cache.boards[0].coordinator, unavailable, 'refresh keeps the unavailable saved default');
    for (const fallback of [await expandedScene(cache), await scene(unavailable)]) {
      const view = fallback.render();
      assert.ok(strings(view).includes(`Saved default: ${savedLabel}`));
      assert.ok(strings(view).includes('The saved default is unavailable because it is not installed.'));
      assert.deepEqual(controls(view).map(controlName), [button]);
      assert.deepEqual(enabled(view), [button]);
      await fallback.click(named(view, button));
      assert.deepEqual(ran(fallback), [queueCall('open-coordinator', repository, installed)]);
      assert.ok(strings(fallback.render()).includes(`Requested ${installedLabel} for this session.`));
    }
  }
  const unknown = { runtime: 'other', installed: ['claude'] };
  const corrupt = await refreshWith(() => collectorDocument({ board: { ...github, coordinator: unknown } }));
  assert.deepEqual(corrupt.boards[0].coordinator, { unread: 'the queue reader returned invalid coordinator settings' });
  await refuses(await expandedScene(corrupt), /invalid coordinator settings/);
  await refuses(await scene(unknown), /invalid coordinator settings/);
  const boardOutage = await refreshWith(() => collectorDocument({ board: null,
    sources: [{ name: 'board', ok: false, error: 'board access denied' }] }));
  await refuses(await expandedScene(boardOutage), /board access denied/);
  const collectorOutage = await refreshWith(() => { throw new Error('collector stopped'); });
  await refuses(await expandedScene(collectorOutage), /the queue reader failed: collector stopped/);

  const project = (tabs) => herdrSpace('s1', repository, tabs);
  const tab = herdrTab('s1-coordinator', 'Coordinator');
  const shell = herdrPane('p1', tab.id, null, SHELL_PROGRAM);
  for (const [spaces, panes] of [[[project([herdrTab('jobs', 'Jobs')])], []], [[project([tab])], [shell]]]) {
    const available = await scene();
    Object.assign(available, { spaceList: spaces, paneList: panes });
    assert.deepEqual(enabled(available.render()), [claude, codex]);
    assert.deepEqual(ran(available), []);
  }
  for (const state of ['working', 'idle', 'done', 'blocked', null]) {
    const live = await scene();
    Object.assign(live, { spaceList: [project([tab])], paneList: [herdrPane('p1', tab.id, state)] });
    await refuses(live, /Coordinator is already open\./);
  }
  for (const [spaces, panes] of [
    [[project([tab])], []],
    [[project([tab, tab])], [shell]],
    [[project([tab, herdrTab('s1-duplicate', 'Coordinator')])], [shell]],
    [[project([tab])], [shell, shell]],
    [[project([{ ...tab, id: null }])], [shell]],
    [[project([tab])], [{ ...shell, program: null }]],
    [[project([tab])], [herdrPane('p1', tab.id, null, { ...SHELL_PROGRAM, shell: false })]],
    [[project([tab])], [herdrPane('p1', tab.id, 'working', SHELL_PROGRAM)]],
  ]) {
    const unread = await scene();
    Object.assign(unread, { spaceList: spaces, paneList: panes });
    await refuses(unread, /Coordinator state unread: \S/);
  }
  const loading = await scene();
  loading.machineList = [{ name: null, layout: 'loading' }];
  await refuses(loading, /Coordinator state unread: Herdr is still loading/);

  for (const [code, cause] of /** @type {[number, string][]} */ ([[1, 'opener could not fetch settings'], [5, 'Coordinator is already open.']])) {
    const failed = await scene(saved, () => ({ code, stdout: code === 5 ? cause : '', stderr: code === 1 ? cause : '' }));
    const buttons = failed.render();
    if (code === 5) assert.deepEqual(enabled(buttons), [claude, codex]);
    await failed.click(named(buttons, claude));
    const result = failed.render();
    const lines = strings(result);
    const text = lines.join('\n');
    if (code === 5) {
      assert.ok(lines.includes(cause), text);
      assert.equal(colourOf(result, cause), 'muted');
    } else {
      assert.ok(text.includes(cause), text);
    }
    assert.doesNotMatch(text, /Requested Claude Code for this session|Opening…/);
    assert.deepEqual(ran(failed), [queueCall('open-coordinator', repository, 'claude')]);
    assert.deepEqual(failed.runs, []);
  }
});

// The cache's lines as a refresh writes them: the machine's first, then each repository's under its folder name.
const RECORD_LINE = 'not installed from a release';
const A_LINE = 'details could not be read: card 4: comments unavailable';
const B_LINE = 'details could not be read: card 9: comments unavailable';
const PROBLEMS_UNREADABLE = 'Project problems unreadable: the queue entry is not a list';
const projectProblemsCache = (fields = {}, boardFields = {}) => ({
  ...panelCache([]),
  problems: [RECORD_LINE, `a: ${A_LINE}`, `b: ${B_LINE}`],
  machineProblems: [RECORD_LINE],
  boards: [boardOf('a', [boardCard(1, 'Build it', 'Ready', 1)], { problems: [A_LINE], ...boardFields }), boardOf('b', [], { problems: [B_LINE] })],
  ...fields,
});

test("ANTI-REGRESSION: a Board draws its own project's problems and every machine-wide one, never another project's", async () => {
  for (const [project, own, others] of [['a', A_LINE, B_LINE], ['b', B_LINE, A_LINE]]) {
    const shown = strings((await boardScene(`/repos/${project}`, projectProblemsCache())).render());
    assert.ok(shown.some((text) => text.includes(own)), `Board ${project} draws its own problem: ${shown.join(' | ')}`);
    assert.ok(shown.some((text) => text.includes(RECORD_LINE)), `Board ${project} draws the machine's problem: ${shown.join(' | ')}`);
    assert.ok(!shown.some((text) => text.includes(others)), `Board ${project} draws no other project's problem: ${shown.join(' | ')}`);
  }
});

test('a Board with no board entry for its project because the machine record was not read says so, then the cause', async () => {
  const cause = 'Machine record unreadable: Unexpected end of JSON input';
  const tree = (await boardScene('/repos/a', { ...panelCache([]), problems: [cause], machineProblems: [cause], boards: [] })).render();
  const text = textOf(tree);
  const missing = text.indexOf('No board read for this project');
  assert.ok(missing >= 0, `the Board says no board was read for its project: ${strings(tree).join(' | ')}`);
  assert.ok(text.lastIndexOf(cause) > missing, `the record's cause follows it: ${strings(tree).join(' | ')}`);
  assert.deepEqual(boardColumns(tree), [], 'no column is drawn');
});

test('a Board with no board entry for its project because it has no queue reader says so, then its own cause and no other project\'s', async () => {
  const NO_READER = 'no queue reader: the Herdr add-on is off there or its release predates the panel';
  // Two projects of one folder name, so only the full path tells their lines apart.
  const OTHER_CAUSE = 'no queue reader: the other project of this folder name has its own cause';
  // As a refresh writes them: a readerless project has no board entry, its lines unprefixed in `unboarded` and under its
  // folder's name in the whole list.
  const cache = {
    ...panelCache([]),
    problems: [RECORD_LINE, `a: ${NO_READER}`, `b: ${B_LINE}`, `a: ${OTHER_CAUSE}`],
    machineProblems: [RECORD_LINE],
    boards: [boardOf('b', [], { problems: [B_LINE] })],
    unboarded: [{ repository: '/repos/a', problems: [NO_READER] }, { repository: '/other/a', problems: [OTHER_CAUSE] }],
  };
  for (const [project, own, other] of [['/repos/a', NO_READER, OTHER_CAUSE], ['/other/a', OTHER_CAUSE, NO_READER]]) {
    const tree = (await boardScene(project, cache)).render();
    const text = textOf(tree);
    const shown = strings(tree).join(' | ');
    const missing = text.indexOf('No board read for this project');
    assert.ok(missing >= 0, `Board ${project} says no board was read for its project: ${shown}`);
    assert.ok(text.indexOf(own, missing) > missing, `Board ${project}'s own cause follows it: ${shown}`);
    assert.equal(text.split(own).length - 1, 1, `Board ${project} draws its own cause once: ${shown}`);
    assert.ok(!text.includes(other) && !text.includes(B_LINE), `Board ${project} draws no other project's cause: ${shown}`);
  }
});

test("a Board names its project's or the machine's problem list that is not a list instead of drawing none", async () => {
  for (const [why, cache] of [
    ['a board problems text', projectProblemsCache({}, { problems: 'details failed' })],
    ['a board problems object', projectProblemsCache({}, { problems: { 0: A_LINE } })],
    ['a machine problems text', projectProblemsCache({ machineProblems: RECORD_LINE })],
    ['a null machine problems', projectProblemsCache({ machineProblems: null })],
  ]) {
    const shown = strings((await boardScene('/repos/a', cache)).render());
    assert.ok(shown.some((text) => text.includes(PROBLEMS_UNREADABLE)), `${why}: ${PROBLEMS_UNREADABLE} is drawn: ${shown.join(' | ')}`);
  }
});

// new behaviour: a merge answer goes to the coordinator chat, so a card awaiting push says so until it merges. Card 60
// carries `answered: true`, the marker an older reader still sends where a card comment recorded the answer.
test('a Board card awaiting push says Awaiting your yes', async () => {
  const cards = [
    boardCard(60, 'Relayed merge', 'Awaiting push', 1, { waitsOn: 'merge', answered: true }),
    boardCard(61, 'Waiting merge', 'Awaiting push', 2, { waitsOn: 'merge' }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const lines = (card) => strings(boardCardOf(tree, card)).filter((line) => line === 'You answered this version' || line === 'Awaiting your yes');
  assert.deepEqual(lines(60), ['Awaiting your yes'], 'the relayed card still awaits your yes');
  assert.deepEqual(lines(61), ['Awaiting your yes'], 'the other card says what it said before');
});

test('the Board badges Ready cards by build rank, proposals unranked, and marks the first as next', async () => {
  const cards = [
    boardCard(5, 'Proposed: First idea', 'Ready', 1),
    boardCard(4, 'Top work', 'Ready', 2),
    boardCard(2, 'Second work', 'Ready', 3),
    boardCard(6, 'Third work', 'Ready', 4),
    boardCard(7, 'Not ready', 'Backlog', 1),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const ready = boardColumnOf(tree, 'ready');
  assert.deepEqual(titlesIn(ready), ['Top work', 'Second work', 'Third work'], 'Ready holds its cards in build order');
  assert.deepEqual([4, 2, 6].map((card) => strings(boardCardOf(tree, card)).includes('Next')), [true, false, false], 'the first ranked card alone is next');
  assert.deepEqual(strings(ready).filter((line) => BADGE.test(line)), [], 'no card carries a Card <n> label');
  for (const [card, rank, fill, text] of [[4, '1', 'ansi526', 'foreground'], [2, '2', 'surface', 'foreground'], [6, '3', 'surface', 'foreground']]) {
    const badge = pathTo(boardCardOf(tree, card), rank).at(-1);
    assert.deepEqual([called(badge, 'bg').at(-1)?.[0], called(badge, 'text_color').at(-1)?.[0]], [fill, text], `card ${card} carries rank ${rank} in ${fill}`);
  }
  assert.equal(colourOf(boardCardOf(tree, 4), 'Next'), 'foreground', 'the next label is in the foreground');
  assert.deepEqual(strings(boardColumnOf(tree, 'backlog')).filter((line) => BADGE.test(line) || /^\d+$/.test(line)), ['2'],
    'no card outside Ready carries a rank, the proposal included: the one number in Backlog is its count');
});

// The chip in `node` reading `label`: its label in the foreground on a tint of `role`, outlined in that tint and led by a dot in `role`.
function assertDottedChip(node, label, role, what) {
  const chip = pathTo(node, label).at(-1);
  assert.equal(lastCall(chip, 'bg'), `${role}26`, `${what}: the ${label} chip is tinted in the ${role} role`);
  assert.equal(lastCall(chip, 'border_color'), `${role}26`, `${what}: the ${label} chip is outlined in the ${role} role`);
  assert.equal(lastCall(chip, 'text_color'), 'foreground', `${what}: the ${label} chip reads in the foreground`);
  const dot = chip.kids.find((kid) => typeof kid !== 'string' && kid.kids.length === 0 && lastCall(kid, 'bg') === role);
  assert.ok(dot, `${what}: the ${label} chip is led by a dot in the ${role} role`);
}

// new behaviour: a Board card's meta row leads with its monospace reference, after a Ready card's rank badge, and names
// a blocked or awaiting card's state as a dotted chip in its role; a card in review names its step under its bar instead.
test('a Board card leads with its monospace reference, a Ready card after its rank badge, the first in the Ready role and labelled Next, a blocked one ending in a Blocked chip, a card in review with its step and one awaiting push with its state as a chip', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(4, 'Top work', 'Ready', 1),
    boardCard(2, 'Second work', 'Ready', 2, { blockers: [4] }),
    boardCard(6, 'Third work', 'Ready', 3),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
  ];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const faceOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'font_family')).at(-1)?.[0];
  const assertReference = (card) => {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    const ref = `#${card}`;
    assert.equal(faceOf(node, ref), 'Fira Code', `card ${card}: ${ref} is monospace`);
    assert.equal(sizeOf(node, ref), 11, `card ${card}: ${ref} is 11`);
    assert.equal(colourOf(node, ref), 'muted', `card ${card}: ${ref} is muted`);
    return node;
  };

  for (const { card, rank, fill, outline, lead } of [{ card: 4, rank: '1', fill: 'ansi526', outline: 'ansi5', lead: ['1', 'Next', '#4'] },
    { card: 2, rank: '2', fill: 'surface', outline: 'border', lead: ['2', '#2', 'Blocked'] }, { card: 6, rank: '3', fill: 'surface', outline: 'border', lead: ['3', '#6'] }]) {
    const node = assertReference(card);
    assert.deepEqual(strings(node).slice(0, lead.length), lead, `card ${card}: the meta row reads ${lead.join(' ')}`);
    const badge = pathTo(node, rank).at(-1);
    const side = lastCall(badge, 'size') ?? (lastCall(badge, 'w') === lastCall(badge, 'h') ? lastCall(badge, 'w') : undefined);
    assert.equal(side, 20, `card ${card}: the badge is 20 x 20`);
    assert.equal(lastCall(badge, 'rounded'), 5, `card ${card}: the badge is rounded 5`);
    assert.equal(faceOf(node, rank), 'Fira Code', `card ${card}: the rank digit is monospace`);
    assert.equal(sizeOf(node, rank), 11, `card ${card}: the rank digit is 11`);
    assert.ok(pathTo(node, rank).some((found) => called(found, 'font_semibold').length > 0), `card ${card}: the rank digit is semibold`);
    assert.equal(colourOf(node, rank), 'foreground', `card ${card}: the rank digit is in the foreground`);
    assert.equal(lastCall(badge, 'bg'), fill, `card ${card}: the badge is on ${fill}`);
    assert.ok(called(badge, 'border_1').length > 0, `card ${card}: the badge is outlined`);
    assert.equal(lastCall(badge, 'border_color'), outline, `card ${card}: the badge is outlined in ${outline}`);
    assert.equal(strings(node).includes('Next'), card === 4, `card ${card}: only the first ranked card says Next`);
  }
  const next = boardCardOf(tree, 4);
  assert.equal(sizeOf(next, 'Next'), 10, 'Next is 10');
  assert.ok(pathTo(next, 'Next').some((found) => called(found, 'font_bold').length > 0), 'Next is bold');
  assert.equal(colourOf(next, 'Next'), 'foreground', 'Next is in the foreground');
  const blocked = boardCardOf(tree, 2);
  assertDottedChip(blocked, 'Blocked', 'blocked', 'card 2');
  assert.ok(pathTo(blocked, 'Blocked').some((found) => called(found, 'ml_auto').length > 0), 'card 2: the Blocked chip ends the meta row');

  for (const { card, lead } of [{ card: 1, lead: ['#1', 'Later'] }, { card: 7, lead: ['#7', 'Merging one'] }, { card: 8, lead: ['#8', 'Awaiting your yes'] }]) {
    const node = assertReference(card);
    assert.deepEqual(strings(node).slice(0, 2), lead, `card ${card}: the card leads with ${lead.join(' ')}`);
  }
  const merging = boardCardOf(tree, 7);
  assert.deepEqual(nodesOf(merging, 'progress').map(labelOf), ['Step 4 of 4, Merging'], 'card 7: an In review card draws its four-step bar');
  assert.deepEqual(strings(merging).slice(0, 3), ['#7', 'Merging one', 'Merging'], 'card 7: its step is named under its title');
  assert.deepEqual([sizeOf(merging, 'Merging'), colourOf(merging, 'Merging')], [11, 'muted'], 'card 7: the step name is 11 muted');
  assert.ok(![...walk(merging)].some(([node]) => lastCall(node, 'bg') === 'working26'), 'card 7: it draws no Merging state chip');
  assertDottedChip(boardCardOf(tree, 8), 'Awaiting your yes', 'ansi2', 'card 8');
});

// new behaviour: a Board card marks its state with a 3 wide rule at its left, a proposal is dashed on surface, and a
// blocked note is a tinted box.
test('a Board card marks its state with a 3 wide rule at its left, a proposal is a dashed card on surface, and a blocked note is a tinted box', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(3, 'Proposed: Blocked idea', 'Backlog', 3, { blockers: [1] }),
    boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
    boardCard(6, 'Second work', 'Ready', 2),
    boardCard(5, 'Running', 'In progress', 1),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
    boardCard(9, 'Stuck merge', 'In review', 2, { blockers: [6] }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const suggested = 'Suggested card: accept or reject it in Needs you';
  for (const [card, rule, proposal] of [[1, null, false], [2, 'accent26', true], [3, 'accent26', true], [4, 'blocked', false],
    [6, null, false], [5, null, false], [7, 'working', false], [8, 'ansi2', false], [9, 'blocked', false]]) {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    assert.equal(lastCall(node, 'rounded'), 6, `card ${card}: the card is rounded 6`);
    assert.ok(called(node, 'border_1').length > 0, `card ${card}: the card is outlined`);
    assert.equal(lastCall(node, 'border_color'), 'border', `card ${card}: the card is outlined in border`);
    assert.equal(lastCall(node, 'bg'), proposal ? 'surface' : 'raised', `card ${card}: the card is on ${proposal ? 'surface' : 'raised'}`);
    assert.equal(called(node, 'border_dashed').length > 0, proposal, `card ${card}: ${proposal ? 'a proposal is dashed' : 'the card is not dashed'}`);
    const first = node.kids[0];
    const ruled = typeof first !== 'string' && lastCall(first, 'w') === 3;
    if (rule === null) {
      assert.ok(!ruled, `card ${card}: the card carries no left rule`);
      continue;
    }
    assert.ok(ruled, `card ${card}: the first kid is a 3 wide rule`);
    assert.equal(lastCall(first, 'bg'), rule, `card ${card}: the rule is in ${rule}`);
    assert.ok(called(node, 'border_l').some(([width]) => width === 0), `card ${card}: the card draws no left outline beside its rule`);
  }
  for (const card of [2, 3]) {
    const node = boardCardOf(tree, card);
    assert.equal(colourOf(node, suggested), 'accent', `card ${card}: the proposal line is in accent`);
    assert.equal(sizeOf(node, suggested), 12, `card ${card}: the proposal line is 12`);
  }

  const next = boardCardOf(tree, 4);
  const box = [...walk(next)].map(([node]) => node).find((node) => lastCall(node, 'bg') === 'blocked14');
  assert.ok(box, `card 4: the blocked note is a box tinted blocked14: ${strings(next).join(' | ')}`);
  assert.equal(lastCall(box, 'px'), 7, 'the blocked note box is px 7');
  assert.equal(lastCall(box, 'py'), 6, 'the blocked note box is py 6');
  assert.equal(lastCall(box, 'rounded'), 5, 'the blocked note box is rounded 5');
  assert.ok(called(box, 'border_1').length > 0, 'the blocked note box is outlined');
  assert.equal(lastCall(box, 'border_color'), 'blocked26', 'the blocked note box is outlined in blocked26');
  assert.ok(flatText(box).includes('Blocked: waits for card '), 'the blocked note box holds its blocker line');
  assert.ok(strings(box).includes('Skipped until these blockers merge.'), 'the blocked note box holds its skipped line');
});

// existing behaviour: a proposal names itself a suggested card and never takes a column's state, as the Board did before the redesign.
test('a Board proposal carries no column state chip, whatever its tracker column', async () => {
  const cards = [
    boardCard(1, 'Proposed: Review idea', 'In review', 1, { waitsOn: 'suggested' }),
    boardCard(2, 'Proposed: Push idea', 'Awaiting push', 1, { waitsOn: 'suggested' }),
    boardCard(3, 'Merging one', 'In review', 1),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  for (const card of [1, 2]) {
    const lines = strings(boardCardOf(tree, card));
    assert.ok(lines.includes('Suggested card: accept or reject it in Needs you'), `card ${card} is a suggested card`);
    assert.ok(!lines.includes('Merging') && !lines.includes('Awaiting your yes'), `card ${card}: a proposal carries no column state chip`);
  }
  assert.ok(strings(boardCardOf(tree, 3)).includes('Merging'), 'card 3: an In review card still says it is merging');
});

// new behaviour: a Board card's title and its blocker link rest with a clear outline and take a foreground outline on
// keyboard focus, so no box shows around them on a proposal's surface or inside a blocked note's tinted box.
test("a Board card's title and blocker link rest with a clear outline and outline in the foreground on focus", async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const blockerLink = buttonsIn(boardCardOf(tree, 4)).find((button) => button.elementId === `${BOARD_ID}blocker-4-1`);
  for (const [name, node] of [["card 2's title", titleOf(tree, 2)], ["card 4's title", titleOf(tree, 4)], ["card 4's blocker link", blockerLink]]) {
    assert.ok(node, `${name} is found`);
    assert.equal(called(node, 'border_color').at(-1)?.[0], 'foreground00', `${name} rests with a clear outline`);
    assert.ok(declared(node).some(([found, args]) => found === 'border_color' && args[0] === 'foreground'), `${name} outlines in the foreground on focus`);
  }
});

test('a Board blocker on the board links to its sheet, and one off the board is named without a link', async () => {
  const long = 'Base work '.repeat(12).trim();
  const cards = [boardCard(11, 'Needs both', 'Ready', 1, { blockers: [12, 3] }), boardCard(12, long, 'In progress', 1)];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const card = boardCardOf(tree, 11);
  const offBoard = 'Blocked: waits for card #3 to merge first. It is not on this board, so the panel cannot open it.';
  const shown = strings(card);
  for (const line of [offBoard, 'Blocked', 'Skipped until these blockers merge.']) assert.ok(shown.includes(line), `card 11 shows ${line}: ${shown.join(' | ')}`);
  const onBoard = `Blocked: waits for card #12, ${long} to merge first.`;
  assert.ok(flatText(card).replace(/\s+/g, ' ').includes(onBoard), `card 11 shows ${onBoard}: ${flatText(card)}`);
  const links = buttonsIn(card).filter((button) => button.elementId !== `${BOARD_ID}title-11`);
  assert.deepEqual(links.map(nameOf), ['#12'], 'one link, to the blocker on the board, covering only its number');
  assert.equal(colourOf(card, '#12'), 'foreground', 'the link reads in the blocked role text shade');
  assert.ok(pathTo(card, '#12').some((found) => called(found, 'font_semibold').length > 0), 'the link is semibold');
  assert.equal(pathTo(card, '#12').flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', 'the link is monospace');
  assert.ok(!buttonsIn(tree).some((button) => textOf(button).includes(offBoard)), 'the blocker off the board is no control');
  assert.equal(labelOf(titleOf(tree, 11)), '#11 Needs both. Blocked: waits for 12, 3', "the card's title names what it waits for");
  await host.click(links[0]);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #12', "the link opens the blocker's own sheet");
});

// The expectation is written by hand from card #850's third criterion and the Needs you title seen cramped in the drive:
// a Board card's title, a Needs you entry's title and a merged entry's title all wrap at the card title's 19px line height.
test("every title on the Board wraps at the card title's line height", async () => {
  const merged = [{ sha: 'm2', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  const cards = [boardCard(4, 'Top work', 'Ready', 1), boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('merge', 5)]), boards: [boardOf('a', cards, { merged })] });
  const tree = host.render();
  const titles = [
    ['a Board card', nodeWithId(tree, `${BOARD_ID}title-4`), 'Top work', '17px'],
    ['a Needs you entry', nodeWithId(tree, `${BOARD_ID}needs-${keyOf(5)}`), 'a5', '19px'],
    ['a merged entry', nodeWithId(tree, `${BOARD_ID}merged-m2`), 'Merged one (#10)', '19px'],
  ];
  for (const [what, opener, text, height] of titles) {
    assert.ok(opener, `${what} is drawn`);
    assert.deepEqual(called(pathTo(opener, text).at(-1), 'line_height').at(-1), [height], `${what} wraps at the card title's line height`);
  }
});

// new behaviour: the plan's "Every interactive target is at least 24x24" and WCAG 2.2 target size minimum (2.5.8): each Board
// card title, Needs you entry title and Full scope link is at least 24 high, and a blocker link at least 24 wide as well.
test('every Board text control is at least 24 high, and a blocker link at least 24 wide', async () => {
  const cards = [boardCard(1, 'Stand-in in review', 'In review', 1), boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] })];
  const host = await boardScene('/repos/a', { ...needsCache([queueItem('suggested', 8, { scope: 'Scope one' })]), boards: [boardOf('a', cards)] });
  const tree = host.render();
  const size = (node, axis) => Math.max(0, ...[axis, `min_${axis}`].flatMap((name) => called(node, name).map(([value]) => value)));
  const controls = [
    ['a card title', nodeWithId(tree, `${BOARD_ID}title-4`)],
    ['a Needs you entry title', nodeWithId(tree, `${BOARD_ID}needs-${keyOf(8)}`)],
    ['the Full scope link', nodeWithId(tree, `${BOARD_ID}scope-${keyOf(8)}`)],
    ['a blocker link', nodeWithId(tree, `${BOARD_ID}blocker-4-1`)],
  ];
  for (const [what, node] of controls) {
    assert.ok(node, `${what} is drawn`);
    assert.ok(size(node, 'h') >= 24, `${what} is at least 24 high`);
  }
  assert.ok(size(controls[3][1], 'w') >= 24, 'a blocker link is at least 24 wide');
});

// new behaviour: the plan's Card body title rule underlines a Board card's title on hover.
test("a Board card's title is underlined on hover", async () => {
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [boardCard(4, 'Top work', 'Ready', 1)])] });
  const title = nodeWithId(host.render(), `${BOARD_ID}title-4`);
  assert.ok(title, 'the card title is drawn');
  const hovered = called(title, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  assert.ok(hovered.some(([name]) => name === 'underline'), `the hover style underlines: ${JSON.stringify(hovered.map(([name]) => name))}`);
});

test("the Board Needs you column lists this project's waiting items and their receipts", async () => {
  const items = [queueItem('merge', 5), queueItem('failure', 7), inRepository('b', 'question', 3)];
  const boards = [
    boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' }), boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })]),
    boardOf('b', [boardCard(3, 'Asked', 'In progress', 1, { waitsOn: 'question' })]),
  ];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  const needs = () => boardColumnOf(host.render(), 'needs');
  const entries = (column) => buttonsIn(column).filter((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`));
  assert.deepEqual(entries(needs()).map(labelOf), ['Merge awaiting your yes, card 5, a5', 'Run failed, card 7, a7'], "this project's items, in queue order");
  assert.deepEqual(strings(needs()).slice(0, 2), ['NEEDS YOU', '2'], 'the column counts them');
  for (const line of ['Ship it.', 'stopped']) assert.ok(strings(needs()).includes(line), `an item shows its summary ${line}`);

  await host.click(entries(needs())[1]);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #7', 'an item opens its card in the sheet');
  await host.click(buttonOf(host.render(), keyOf(7), 'Dismiss'));
  await host.press('escape');
  assert.deepEqual(entries(needs()).map(labelOf), ['Merge awaiting your yes, card 5, a5'], 'a handled item is no longer an entry');
  for (const line of ['a card 7, a7', 'Dismissed']) assert.ok(strings(needs()).includes(line), `its receipt shows ${line}`);
  assert.deepEqual(strings(needs()).slice(0, 2), ['NEEDS YOU', '1'], 'the count leaves the handled item out');

  const empty = await boardScene('/repos/a', { ...panelCache([inRepository('b', 'question', 3)]), boards });
  assert.ok(strings(boardColumnOf(empty.render(), 'needs')).includes('Nothing waiting on you'), 'a project with nothing waiting says so');
});

// new behaviour: a Needs you entry carries a 3 wide rule and a dotted kind chip in its kind's role, led by its card number in
// monospace `dim`, as the mockup's Needs you cards lead with "#n"; its title, which opens its sheet, keeps the entry's name.
test("a Needs you entry carries a 3 wide rule and a dotted kind chip in its kind's role, led by its card number in monospace", async () => {
  const items = [queueItem('merge', 5), queueItem('failure', 7)];
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' }), boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })])];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  for (const [card, kind, role, text] of [[5, 'Merge awaiting your yes', 'ansi2', 'Ship it.'], [7, 'Run failed', 'blocked', 'stopped']]) {
    const entry = nodeWithId(tree, `${BOARD_ID}needs-entry-${keyOf(card)}`);
    assert.ok(entry, `the entry for card ${card} is drawn`);
    assert.ok(entry.kind === 'h_flex' || (called(entry, 'flex').length > 0 && called(entry, 'flex_col').length === 0),
      `card ${card}: the entry lays out in a row`);
    const first = entry.kids[0];
    assert.ok(typeof first !== 'string' && lastCall(first, 'w') === 3, `card ${card}: the entry's first kid is a 3 wide rule`);
    assert.equal(lastCall(first, 'bg'), role, `card ${card}: the rule is in the ${role} role`);
    assertDottedChip(entry, kind, role, `card ${card}`);
    const ref = `#${card}`;
    assert.equal(pathTo(entry, ref).flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', `card ${card}: ${ref} is monospace`);
    assert.equal(sizeOf(entry, ref), 11, `card ${card}: ${ref} is 11`);
    assert.ok(!strings(entry).includes(`card ${card}`), `card ${card}: ${ref} replaces card ${card}`);
    const shown = strings(entry);
    assert.ok(shown.indexOf(ref) < shown.indexOf(kind), `card ${card}: ${ref} comes before the kind chip: ${shown.join(' | ')}`);
    assert.equal(labelOf(nodeWithId(tree, `${BOARD_ID}needs-${keyOf(card)}`)), `${kind}, card ${card}, a${card}`, `card ${card}: the title keeps the entry's name`);
    for (const line of [`a${card}`, text]) assert.ok(strings(entry).includes(line), `card ${card}: the entry shows ${line}`);
  }
  // The mockup draws "#n" in `dim`, which Herdr's own colours draw as `muted`; the graphite scene tells the two apart.
  Object.assign(host, GRAPHITE_SCENE);
  const graphite = host.render();
  for (const card of [5, 7]) {
    assert.equal(colourOf(nodeWithId(graphite, `${BOARD_ID}needs-entry-${keyOf(card)}`), `#${card}`), MOCKUP.graphite.dim, `card ${card}: #${card} is dim`);
  }
});

// new behaviour: an entry in a column narrowed to its minimum keeps its card number and kind chip whole by wrapping the
// chip under the number.
test('a Needs you entry lets its kind chip wrap below its card number, so a narrow column never clips either', async () => {
  const boards = [boardOf('a', [boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })])];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('merge', 5)]), boards });
  const entry = nodeWithId(host.render(), `${BOARD_ID}needs-entry-${keyOf(5)}`);
  assert.ok(entry, 'the entry for card 5 is drawn');
  const chipPath = pathTo(entry, 'Merge awaiting your yes');
  const refPath = pathTo(entry, '#5');
  const row = chipPath.filter((node, at) => refPath[at] === node).at(-1);
  assert.notEqual(row, entry, 'the card number and the kind chip sit in a row inside the entry');
  assert.equal(called(row, 'flex_wrap').length, 1, 'the row holding the card number and the kind chip wraps');
});

test("the Board's Needs you claims no count and nothing waiting while some cards were not read", async () => {
  const incomplete = 'Not every card was read, so more may be waiting on you';
  const unreadCard = boardCard(3, 'Unread one', 'In progress', 1, { unread: 'its details were not read' });
  const readCard = boardCard(3, 'Read one', 'In progress', 1);
  for (const [why, items, cards, fields, cacheFields] of /** @type {[string, object[], object[], object?, object?][]} */ ([
    ['a card whose details were not read', [], [unreadCard]],
    ["its own project's problem item", [{ category: 'problem', repository: '/repos/a', problem: 'could not be read' }], [readCard]],
    ["its own project's problem line", [], [readCard], { problems: [A_LINE] }],
    ['a machine-wide problem line', [], [readCard], {}, { machineProblems: [RECORD_LINE] }],
    ['a source of what cards wait on that was not read', [], [readCard], { waitsOnUnread: ['worktrees'] }],
  ])) {
    const needs = boardColumnOf((await boardScene('/repos/a', { ...panelCache(items), ...cacheFields, boards: [boardOf('a', cards, fields)] })).render(), 'needs');
    const shown = strings(needs);
    assert.deepEqual(shown.slice(0, 2), ['NEEDS YOU', incomplete], `${why}: no count is drawn, the notice follows the header: ${shown.join(' | ')}`);
    assert.equal(colourOf(needs, incomplete), 'foreground', `${why}: the notice is a problem line`);
    assert.ok(!shown.includes('Nothing waiting on you'), `${why}: no column says nothing waits`);
  }

  const others = [{ category: 'problem', repository: '/repos/b', problem: 'could not be read' }];
  const shown = strings(boardColumnOf((await boardScene('/repos/a', { ...panelCache(others), boards: [boardOf('a', [readCard])] })).render(), 'needs'));
  assert.ok(!shown.includes(incomplete), `another project's problem item leaves the count: ${shown.join(' | ')}`);

  const waiting = await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7)]), boards: [boardOf('a', [unreadCard])] });
  const column = boardColumnOf(waiting.render(), 'needs');
  assert.deepEqual(strings(column).slice(0, 2), ['NEEDS YOU', incomplete], 'with an item waiting the count is still left out');
  assert.equal(buttonsIn(column).filter((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`)).length, 1, 'the waiting item still draws');
});

test('closing a sheet opened from a Needs you entry that became a receipt gives the keyboard to the view', async () => {
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' })])];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7)]), boards });
  const entry = () => buttonsIn(boardColumnOf(host.render(), 'needs')).find((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`));
  await host.click(entry());
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #7', 'the entry opens its card in the sheet');
  await host.click(buttonOf(host.render(), keyOf(7), 'Dismiss'));
  assert.equal(entry(), undefined, 'the handled item is a receipt, no longer an entry that tracks the sheet\'s return handle');
  await host.press('escape');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Esc closes the sheet');
  assert.ok(host.handles[0].is_focused(), 'the view holds the keyboard');
});

// The Needs you action tests' expectations are written by hand from the plan's S5 section and Visual direction Needs you
// entry, after the mockup's Needs you cards (a .btn-solid "Review merge"; an outlined Accept and a ghost Reject) and the
// owner's scope excerpt. Every scope line these tests draw begins "Scope", which tells an excerpt line from the summary.
const NO_SCOPE = 'Accept needs its What to build and acceptance criteria: answer it in chat';
const NEEDS_CARDS = [boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
  ...[8, 9, 10].map((card) => boardCard(card, `Proposed: Idea ${card}`, 'Backlog', card, { waitsOn: 'suggested' }))];
const needsCache = (items) => ({ ...panelCache(items), boards: [boardOf('a', NEEDS_CARDS)] });
const needsScene = (items, /** @type {Exec} */ execResult = OK) => boardScene('/repos/a', needsCache(items), execResult);
// The elements of `node` drawn as one clipped line of a scope excerpt.
const excerptLines = (node) => [...walk(node)].map(([found]) => found).filter((found) => flatText(found).startsWith('Scope')
  && ['whitespace_nowrap', 'overflow_hidden', 'text_ellipsis'].every((name) => called(found, name).length > 0));
// The Needs you entry `control` belongs to: the innermost element above it that also holds the entry's title `title`.
function entryHolding(tree, control, title) {
  const parents = new Map(walk(tree));
  let node = parents.get(control);
  while (node && !strings(node).includes(title)) node = parents.get(node);
  assert.ok(node, `the entry titled ${title} holds its control`);
  return node;
}

// new behaviour: a merge entry's footer is the mockup's solid "Review merge", which opens the card's sheet in place.
test("a Needs you merge offers Review merge, which opens its card's sheet and runs only the sheet's read", async () => {
  const host = await needsScene([queueItem('merge', 5, DELIVER_VERSION)]);
  const column = boardColumnOf(host.render(), 'needs');
  const review = named(column, 'Review merge');
  assert.ok(called(review, 'bg').some(([role]) => role === 'solid'), 'Review merge is solid');
  assert.ok(!buttonsIn(column).some((button) => ['Full scope', 'Accept', 'Reject'].includes(nameOf(button))), 'a merge offers no suggestion control');
  await host.click(review);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #5', "Review merge opens its card's sheet");
  assert.deepEqual(host.runs, [], 'it runs no Herdr command');
  // Card #415 claim 4.3: the sheet's read is a refresh and the proof of the version it shows, in either order.
  const refresh = queueCall('refresh', terminalList([]));
  const byCommand = (calls) => [...calls].sort((one, other) => one.args[1].localeCompare(other.args[1]));
  assert.deepEqual(byCommand(ran(host)), byCommand([refresh, proofCall(5, DELIVER_VERSION)]), `it runs one refresh and its proof read: ${JSON.stringify(ran(host))}`);
});

// new behaviour: the owner's scope excerpt, up to three of the scope's non-blank lines, each one clipped visual line, the
// third ending in "…" where more follows, then the accent "Full scope" link to the sheet.
test('a Needs you suggestion shows its scope\'s first three lines, each held to one line with an ellipsis, the third ending in an ellipsis where more follows, and a Full scope link that opens its sheet', async () => {
  const long = `Scope ${'x'.repeat(594)}`;
  for (const [why, scope, lines, more] of /** @type {[string, string, string[], boolean][]} */ ([
    ['a five-line scope', 'Scope one\n\n  Scope   two\nScope three\nScope four\nScope five', ['Scope one', 'Scope two', 'Scope three'], true],
    ['a two-line scope', 'Scope one\nScope two', ['Scope one', 'Scope two'], false],
    ['a scope of one 600-character line', long, [long], false],
  ])) {
    const host = await needsScene([queueItem('suggested', 8, { scope })]);
    const column = boardColumnOf(host.render(), 'needs');
    const drawn = excerptLines(column).map(flatText);
    assert.deepEqual(drawn.map((text) => text.replace(/\s*…$/, '')), lines, `${why}: its first non-blank lines, one clipped line each: ${strings(column).join(' | ')}`);
    assert.deepEqual(drawn.map((text) => text.endsWith('…')), lines.map((_line, at) => more && at === 2), `${why}: only a third line with more after it ends in an ellipsis`);
    const link = named(column, 'Full scope');
    assert.equal(colourOf(link, 'Full scope'), 'accent', `${why}: Full scope is an accent link`);
    await host.click(link);
    assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #8', `${why}: Full scope opens its card's sheet`);
    assert.deepEqual(host.runs, [], `${why}: Full scope runs no Herdr command`);
    assert.ok(onlyRefreshes(host), `${why}: Full scope runs no queue command but a refresh`);
  }
});

// new behaviour: Accept is drawn only beside a scope's excerpt, from the same read, so it accepts the version shown;
// Reject is always offered, and a scope that is absent, not text or blank says why there is no Accept, in Decisions too.
test('Accept on a scoped Needs you suggestion runs keep for the version whose excerpt it shows, and one with no scope or a blank one offers Reject and says why', async () => {
  const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope old' })]);
  assert.deepEqual(excerptLines(boardColumnOf(host.render(), 'needs')).map(flatText), ['Scope old'], 'the first read shows its scope');
  host.setCache(needsCache([queueItem('suggested', 8, { scope: 'Scope new', version: CHANGED })]));
  await host.panel.load();
  const column = boardColumnOf(host.render(), 'needs');
  assert.deepEqual(excerptLines(column).map(flatText), ['Scope new'], 'the re-read shows its new scope');
  const accept = named(column, 'Accept card 8');
  assert.equal(lastCall(accept, 'border_color'), 'muted', 'Accept is outlined in muted');
  assert.ok(!called(accept, 'bg').some(([role]) => role === 'solid'), 'Accept is not solid');
  named(column, 'Reject card 8');
  await host.click(accept);
  assert.deepEqual(ran(host), [queueCall('act', keyOf(8), 'keep', CHANGED)], 'Accept keeps the version whose scope it shows');
  assert.ok(strings(boardColumnOf(host.render(), 'needs')).includes('Accepted; the queue confirms on its next read'), 'the entry becomes its receipt');

  for (const [why, fields] of [['no scope', {}], ['a scope that is not text', { scope: 7 }], ['a blank scope', { scope: ' \n\t\n ' }]]) {
    const unscoped = await needsScene([queueItem('suggested', 9, fields)]);
    const needs = boardColumnOf(unscoped.render(), 'needs');
    assert.ok(!buttonsIn(needs).some((button) => labelOf(button) === 'Accept card 9' || nameOf(button) === 'Accept'), `${why}: no Accept`);
    const reject = named(needs, 'Reject card 9');
    assert.equal(lastCall(reject, 'border_color'), 'foreground00', `${why}: Reject is a ghost control`);
    assert.ok(strings(needs).includes(NO_SCOPE), `${why}: the entry says why there is no Accept: ${strings(needs).join(' | ')}`);
    await unscoped.click(reject);
    assert.deepEqual(ran(unscoped), [queueCall('act', keyOf(9), 'drop', versionOf(9))], `${why}: Reject drops the item`);
  }

  const decisions = (await itemScene([queueItem('suggested', 10, { scope: ' \n\t\n ' })])).render();
  assert.deepEqual(itemNames(decisions, keyOf(10)), ['Reject'], 'Decisions offers only Reject for a blank scope');
  assert.ok(strings(decisions).includes(NO_SCOPE), 'Decisions says why there is no Accept for a blank scope');
});

// new behaviour: a weekly retro is a suggested item that carries card drafts; the design system gives a retro no footer on the
// Board, as it gives a question, a usage-limit stop and a failure none, and the plan's S5 keeps its actions in its side sheet.
test("a weekly retro in the Board's Needs you has no scope lines and no footer, so it is answered only in its sheet", async () => {
  const cards = [boardCard(60, 'Weekly retro', 'Backlog', 1, { waitsOn: 'suggested' })];
  const host = await boardScene('/repos/a', { ...panelCache([retroItem()]), boards: [boardOf('a', cards)] });
  const column = boardColumnOf(host.render(), 'needs');
  const entry = nodeWithId(column, `${BOARD_ID}needs-entry-${keyOf(60)}`);
  assert.ok(entry, 'the retro is drawn as a Needs you entry');
  assert.ok(strings(entry).includes('Weekly retro'), `the entry names its kind: ${strings(entry).join(' | ')}`);
  const title = nodeWithId(entry, `${BOARD_ID}needs-${keyOf(60)}`);
  assert.ok(title, 'its title is the control that opens its sheet');
  assert.ok(!strings(entry).includes(NO_SCOPE), `the retro does not say a scope is missing: ${strings(entry).join(' | ')}`);
  assert.deepEqual(buttonsIn(entry).filter((button) => button !== title).map(controlName), [], 'the retro offers no Accept, Reject or other footer control');
  assert.equal([...walk(entry)].filter(([node]) => called(node, 'bg').some(([role]) => role === 'popover')).length, 0, 'the retro draws no footer row');
  await host.click(title);
  assert.ok(nodeWithId(host.render(), SHEET_ID), 'its title opens its sheet');
});

// new behaviour: the Board's chips are the compact chip, 19 high with 6 sides, 4 radius and 10.5 text (the plan's Compact chip
// section and the Board's design system page), and a kind chip keeps its dot.
test("a Board Needs you entry's kind chip is the compact chip, 19 high with 6 sides, 4 radius and 10.5 text", async () => {
  const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope one' })]);
  const entry = nodeWithId(boardColumnOf(host.render(), 'needs'), `${BOARD_ID}needs-entry-${keyOf(8)}`);
  const chip = pathTo(entry, 'Suggested card').at(-1);
  assert.ok([...walk(chip)].some(([node]) => called(node, 'size').some(([size]) => size === 6)), 'the kind chip keeps its dot');
  assert.equal(lastCall(chip, 'h'), 19, 'the chip is 19 high');
  assert.equal(lastCall(chip, 'px'), 6, 'the chip has 6 at its sides');
  assert.equal(lastCall(chip, 'rounded'), 4, 'the chip has a 4 radius');
  assert.equal(lastCall(chip, 'text_size'), 10.5, 'the chip text is 10.5');
});

// new behaviour: a pressed button disables while its command runs and drops the keyboard, as a Board move's does, which keeps
// it on the card's title; with the sheet closed the entry's title holds it, and the view takes it once a success replaces
// the entry with its receipt.
test("an inline Accept or Reject on a Board Needs you entry keeps the keyboard on its entry's title, and gives it to the view once the entry becomes a receipt", async () => {
  const titleId = `${BOARD_ID}needs-${keyOf(8)}`;
  for (const [button, refused] of [['Accept', false], ['Reject', false], ['Accept', true], ['Reject', true]]) {
    const name = `${button} ${refused ? 'refused' : 'accepted'}`;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope one' })], async () => {
      if (lastCommand(host) !== 'act') return OK;
      await gate;
      return refused ? { code: 1, stdout: '', stderr: 'the item changed\n' } : OK;
    });
    const held = () => trackedFocused(nodeWithId(host.render(), titleId));
    assert.ok(nodeWithId(host.render(), titleId), `${name}: the entry's title is drawn`);
    assert.ok(!held(), `${name}: before the press the title does not hold the keyboard`);
    const pressing = host.click(named(boardColumnOf(host.render(), 'needs'), `${button} card 8`));
    assert.ok(held(), `${name}: the press gives the title the keyboard while the command runs`);
    release();
    await pressing;
    if (refused) {
      assert.ok(strings(host.render()).some((text) => text.includes(`${button} failed`)), `${name}: the refusal is named on the entry`);
      assert.ok(held(), `${name}: the title keeps the keyboard after the refusal`);
    } else {
      assert.equal(nodeWithId(host.render(), titleId), undefined, `${name}: the entry has become its receipt`);
      assert.ok(host.handles[0].is_focused(), `${name}: the view holds the keyboard`);
    }
  }
});

// new behaviour: an entry's own controls lie beneath the open sheet, taking no press and no Tab, while the sheet's work.
test("a Needs you entry's buttons are off and out of the Tab order while a sheet is open, and the sheet's own stay live", async () => {
  const host = await needsScene([queueItem('merge', 5), queueItem('suggested', 8, { scope: 'Scope one' })]);
  await host.click(titleOf(host.render(), 8));
  const tree = host.render();
  const sheet = nodeWithId(tree, SHEET_ID);
  assert.equal(labelOf(sheet), 'a card #8', "card 8's sheet is open");
  const column = boardColumnOf(tree, 'needs');
  for (const name of ['Review merge', 'Full scope', 'Accept card 8', 'Reject card 8']) {
    const control = named(column, name);
    assert.equal(control.click, null, `${name} takes no press while the sheet is open`);
    assert.equal(lastCall(control, 'tab_stop'), false, `${name} is no tab stop while the sheet is open`);
  }
  const reject = named(sheet, 'Reject');
  assert.ok(reject.click !== null && !isDisabled(reject) && lastCall(reject, 'tab_stop') !== false, "the sheet's Reject is live");
  await host.click(reject);
  assert.deepEqual(ran(host).filter(({ args }) => args[1] !== 'refresh'), [queueCall('act', keyOf(8), 'drop', versionOf(8))],
    "the sheet's Reject drops the item, beside the sheet's own read");
});

// new behaviour: a refused Accept or Reject leaves the entry open, its reason drawn on that entry and on no other.
test('a refused Needs you action names its reason on its entry', async () => {
  const items = [queueItem('suggested', 8, { scope: 'Scope one' }), queueItem('suggested', 9, { scope: 'Scope two' })];
  const host = await needsScene(items, { code: 1, stdout: '', stderr: 'the item changed\n' });
  await host.click(named(boardColumnOf(host.render(), 'needs'), 'Accept card 8'));
  const column = boardColumnOf(host.render(), 'needs');
  assert.deepEqual(ran(host), [queueCall('act', keyOf(8), 'keep', versionOf(8))], 'Accept ran once');
  const entry = entryHolding(column, named(column, 'Accept card 8'), 'a8');
  assert.ok(strings(entry).some((text) => text.includes('the item changed')), `the refusal is on its entry: ${strings(entry).join(' | ')}`);
  const other = entryHolding(column, named(column, 'Accept card 9'), 'a9');
  assert.ok(!strings(other).some((text) => text.includes('the item changed')), 'the refusal is on no other entry');
  named(column, 'Reject card 8');
  assert.ok(!strings(column).includes('Accepted; the queue confirms on its next read'), 'a refused action leaves no receipt');
});

test("the Board Merged column lists the last day's merges and names a merge list it cannot read", async () => {
  const merged = [{ sha: 'm2', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }, { sha: 'm1', at: localTime(11, 23, 59), subject: 'Old one (#11)' }];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [], { merged })] });
  assert.deepEqual(strings(boardColumnOf(host.render(), 'merged')),
    ['MERGED (24H)', '2 new', '✓✓ Mark all', 'New', '09:05', 'Record not checked yet', 'Mark seen', 'Merged one (#10)',
      'New', '23:59', 'Record not checked yet', 'Mark seen', 'Old one (#11)'],
    'each merge of the last day with its time, the count of those still New and the controls that mark them seen');
  const titles = merged.map(({ sha }) => nodeWithId(host.render(), `${BOARD_ID}merged-${sha}`));
  assert.equal(titles.length, 2, 'the Merged column draws a title button for each merge');
  for (const [at, { subject }] of merged.entries()) {
    assert.equal(titles[at]?.kind, 'button', `the title of ${subject} is a button`);
    assert.deepEqual(strings(titles[at]), [subject], `the title of ${subject} holds only its subject`);
  }
  for (const [why, shape, line, colour] of [
    ['not read', null, 'Merges not read', 'foreground'],
    ['absent', undefined, 'Merges not in this read', 'foreground'],
    ['holding an entry it cannot read', [{ sha: 5 }], 'Merges unreadable: an entry is not one this view can read', 'foreground'],
    ['empty', [], 'Nothing merged in the last day', 'muted'],
  ]) {
    const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [], { merged: shape })] })).render();
    const column = boardColumnOf(tree, 'merged');
    assert.ok(strings(column).includes(line), `a merge list ${why}: ${strings(column).join(' | ')}`);
    assert.equal(colourOf(column, line), colour, `a merge list ${why} is in ${colour}`);
  }
});

test('a Board sheet opens from a card and gives focus back to it when it closes', async () => {
  const cards = [boardCard(2, 'Build it', 'Ready', 1), boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  for (const [name, close] of /** @type {[string, () => unknown][]} */ ([['Esc', () => host.press('escape')], ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))]])) {
    await host.click(titleOf(host.render(), 2));
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    assert.equal(labelOf(sheet), 'a card #2', `${name}: the title opens its card's sheet`);
    assert.ok(trackedFocused(sheet), `${name}: focus moves into the sheet`);
    assert.deepEqual(strings(pathTo(sheet, 'Column').at(-2)), ['Column', 'Ready'], `${name}: the sheet names the card's column`);
    for (const card of [2, 5]) {
      assert.equal(titleOf(tree, card).click, null, `${name}: card ${card} takes no press while the sheet is open`);
      assert.equal(called(titleOf(tree, card), 'tab_stop').at(-1)?.[0], false, `${name}: card ${card} is no tab stop while the sheet is open`);
    }
    await close();
    const closed = host.render();
    assert.equal(nodeWithId(closed, SHEET_ID), undefined, `${name} closes the sheet`);
    assert.ok(trackedFocused(titleOf(closed, 2)), `${name} gives focus back to the card's title`);
  }
  assert.deepEqual(host.runs, [], 'the sheet runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'the sheet runs no queue command but a refresh');
});

test('the Board names a tab without a project, a project the read lacks and an unreadable board instead of drawing one', async () => {
  const cards = [boardCard(2, 'Build it', 'Ready', 1)];
  const noProject = 'Board not shown: this tab names no project';
  for (const [why, repository, boards, line] of [
    ['a tab with no project', undefined, [boardOf('a', cards)], noProject],
    ['a tab whose project is not text', 7, [boardOf('a', cards)], noProject],
    ['a project the read lacks', '/repos/z', [boardOf('a', cards)], 'No board read for this project'],
    ['an unreadable board', '/repos/a', [boardOf('a', [], { unreadable: 'the board read failed' })], 'Board unreadable: the board read failed'],
    ['a card version that is not 64 hex', '/repos/a', [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: 'abc' })])], UNREADABLE_ENTRY],
    ['a card version in capitals', '/repos/a', [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: 'A'.repeat(64) })])], UNREADABLE_ENTRY],
    ['a moves flag that is not true or false', '/repos/a', [boardOf('a', cards, { moves: 'yes' })], UNREADABLE_ENTRY],
    ['a places flag that is not true or false', '/repos/a', [boardOf('a', cards, { places: 'yes' })], UNREADABLE_ENTRY],
  ]) {
    const tree = (await boardScene(repository, { ...panelCache([]), boards })).render();
    assert.ok(strings(tree).includes(line), `${why}: ${line} is drawn: ${strings(tree).join(' | ')}`);
    assert.equal(colourOf(tree, line), 'foreground', `${why}: the line is in the foreground`);
    assert.deepEqual(boardColumns(tree), [], `${why}: no column is drawn`);
  }
  const versioned = [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: versionOf(2) })], { moves: true })];
  const readable = (await boardScene('/repos/a', { ...panelCache([]), boards: versioned })).render();
  assert.deepEqual(titlesIn(boardColumnOf(readable, 'ready')), ['Build it'], 'a card with a 64 hex version on a board with moves is drawn');
});

test("the Board shows the build order as not read, with no badge, where the cache's order is missing or malformed", async () => {
  const MALFORMED = "the cache's build order is malformed";
  const ready = (orders) => orders.map((order, index) => boardCard(index + 4, `Work ${index + 1}`, 'Ready', order));
  for (const [why, cards, fields, cause] of [
    ['a Ready order that is not a number', ready(['invalid']), {}, MALFORMED],
    ['a Ready card with no order', ready([undefined]), {}, MALFORMED],
    ['Ready orders that skip a place', ready([1, 3]), {}, MALFORMED],
    ['an order the cache says it could not read', ready([1, 2]), { orderUnread: 'the order file was not readable' }, 'the order file was not readable'],
  ]) {
    const column = boardColumnOf((await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards, fields)] })).render(), 'ready');
    const shown = strings(column);
    const line = `Order not read: ${cause}`;
    assert.ok(shown.includes(line), `${why}: ${line} is drawn under the Ready note: ${shown.join(' | ')}`);
    const note = shown.indexOf('Cards start from the top.');
    assert.ok(note >= 0, `${why}: the Ready note is drawn`);
    assert.equal(shown[note + 1], line, `${why}: the line follows the Ready note`);
    assert.deepEqual(shown.filter((text) => BADGE.test(text) || /^\d+$/.test(text)), [String(cards.length)],
      `${why}: no card carries a rank, the one number in Ready is its count`);
  }
});

const OLD_READER = "Moves and Show me first not offered: this project's queue reader predates them";
const PLACES_OLD_READER = "Dragging a card within Ready to build not offered: this project's queue reader predates it";
const MOVE_NAME = /^Move card \S+ (to Ready|back to Backlog|up to place \d+)$/;

// The board a read gives once card 1 is in Ready, last in the build order.
const READIED_CARDS = [
  boardCard(2, 'Proposed: An idea', 'Backlog', 1, { version: versionOf(2) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(1, 'Later', 'Ready', 3, { version: CHANGED }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8) }),
];

// A control's accessible name: its label, else its text.
const accessibleName = (button) => labelOf(button) ?? nameOf(button);
const moveNames = (tree) => buttonsIn(tree).map(accessibleName).filter((name) => MOVE_NAME.test(name)).sort();
// The queue.mjs command the stub exec was last asked to run.
const lastCommand = (host) => host.calls.at(-1)[1][1];
// Presses a drawn move control and settles what the press started, the refresh after it included.
function pressMove(host, name) {
  const button = named(host.render(), name);
  return host.task((cx) => button.click({}, cx));
}

test("a Board move press runs queue move with the card's key, its move and its drawn version, then refreshes", async () => {
  for (const [name, card, move] of [['Move card 1 to Ready', 1, 'ready'], ['Move card 4 back to Backlog', 4, 'backlog'], ['Move card 6 up to place 1', 6, 'up']]) {
    const host = await boardScene('/repos/a', moveCache());
    await pressMove(host, name);
    assert.deepEqual(ran(host), [queueCall('move', keyOf(card), move, versionOf(card)), queueCall('refresh', terminalList([]))],
      `${name} runs its move with card ${card}'s own version, then a refresh`);
  }
});

test('while a Board move runs or its line shows every Board move control is off, and the line clears once a later read lands', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = (ms) => new Date(ms).toISOString();
  const others = ['Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
  const drawn = ['Move card 1 to Ready', ...others];
  const assertOff = (tree, names, off, why) => {
    for (const name of names) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
  };

  // 1. The move runs from noon to a minute past. The read after it began half a minute past, before the move's end, so
  // the line stays; a read begun at the move's end clears it.
  const end = NOON_12TH + 60_000;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const reads = [{ ...moveCache(), readStartedAt: at(NOON_12TH + 30_000) }, { ...moveCache(READIED_CARDS), readStartedAt: at(end), readId: 'own' }];
  const host = await boardScene('/repos/a', { ...moveCache(), readStartedAt: at(NOON_12TH - 60_000) }, async () => {
    if (lastCommand(host) === 'move') {
      await gate;
      return OK;
    }
    const read = /** @type {{ readId?: string }} */ (reads.shift());
    host.setCache(read);
    return { ...OK, stdout: `${read.readId ?? ''}\n` };
  });
  const pressing = pressMove(host, 'Move card 1 to Ready');
  const during = host.render();
  assert.ok(isDisabled(named(during, 'Working')), 'the pressed control reads Working and is off');
  assertOff(during, others, true, 'while the move runs');
  t.mock.timers.tick(60_000);
  release();
  await pressing;
  const stale = host.render();
  assert.ok(strings(stale).includes(MOVED_TO_READY), `the success line shows: ${strings(stale).join(' | ')}`);
  assertOff(stale, drawn, true, 'through a read begun before the move ended');
  await host.task((cx) => host.panel.refresh(cx));
  const landed = host.render();
  assert.ok(!strings(landed).includes(MOVED_TO_READY), "a read begun at the move's end clears the line");
  const moved = ['Move card 1 back to Backlog', 'Move card 1 up to place 2', ...others].sort();
  assert.deepEqual(moveNames(landed), moved, 'the landed read draws card 1 in Ready, third');
  assertOff(landed, moved, false, 'once a later read landed');
  assert.equal(ran(host).filter(({ args }) => args[1] === 'move').length, 1, 'one move ran');

  // 2. A refresh that fails clears the line too, though the read loaded is still the one begun before the move ended.
  const outcomes = [
    (scene) => { scene.setCache({ ...moveCache(), readStartedAt: at(end - 1000) }); return OK; },
    () => ({ code: 1, stdout: '', stderr: 'the tracker could not be reached\n' }),
  ];
  const failing = await boardScene('/repos/a', { ...moveCache(), readStartedAt: at(NOON_12TH) }, async () => (
    lastCommand(failing) === 'move' ? OK : /** @type {(scene: PanelHost) => ExecResult} */ (outcomes.shift())(failing)));
  await pressMove(failing, 'Move card 1 to Ready');
  assert.ok(strings(failing.render()).includes(MOVED_TO_READY), 'the success line shows after the move');
  assertOff(failing.render(), drawn, true, 'while the line shows');
  await failing.task((cx) => failing.panel.refresh(cx));
  const cleared = failing.render();
  assert.ok(!strings(cleared).includes(MOVED_TO_READY), 'a failed refresh clears the line');
  assertOff(cleared, drawn, false, 'once a refresh failed');
});

test('a queue cache whose waiting item names no repository is unreadable, so the Board says so instead of failing', async () => {
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' })])];
  const tree = (await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7, { repository: null })]), boards })).render();
  const line = 'Queue cache unreadable: an entry is not one this view can read';
  assert.ok(strings(tree).includes(line), `the Board says the cache is unreadable: ${strings(tree).join(' | ')}`);
  assert.deepEqual(boardColumns(tree), [], 'no column is drawn');
});

test('a queue cache whose waiting card is not a positive integer is unreadable, so the Board says so instead of drawing it', async () => {
  for (const card of ['ENG-7', 0, -7]) {
    const boards = [boardOf('a', [boardCard(7, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })])];
    const cache = { ...panelCache([queueItem('merge', card, { version: versionOf(7) })]), boards };
    const tree = (await boardScene('/repos/a', cache)).render();
    const line = 'Queue cache unreadable: an entry is not one this view can read';
    const label = JSON.stringify(card);
    const drawn = strings(tree).join(' | ');
    assert.ok(strings(tree).includes(line), `${label}: the Board says the cache is unreadable: ${drawn}`);
    assert.deepEqual(boardColumns(tree), [], `${label}: no column is drawn`);
  }
});

test('a refused Board move names its reason on its card', async () => {
  for (const [name, card, label] of [['Move card 1 to Ready', 1, 'Move to Ready'], ['Move card 4 back to Backlog', 4, 'Back to Backlog'], ['Move card 6 up to place 1', 6, 'Move up']]) {
    const refusal = `card ${card} changed since the panel drew it: refresh the queue`;
    const host = await boardScene('/repos/a', moveCache(), () => (lastCommand(host) === 'move' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
    await pressMove(host, name);
    const tree = host.render();
    const line = `${label} failed: ${refusal}`;
    assert.ok(strings(boardCardOf(tree, card)).includes(line), `${name}: card ${card} names the refusal: ${strings(tree).join(' | ')}`);
    assert.equal(strings(tree).filter((text) => text === line).length, 1, `${name}: the refusal is drawn once, on its card`);
    assert.ok(!strings(tree).some((text) => text.startsWith('Moved ')), `${name}: a refused move draws no success line`);
  }
});

test("the Board offers no move where its project's moves, order or card details are not read, draws a board whose moves flag is false as unreadable, and still offers Back to Backlog where only the order is not", async () => {
  // Every card carries a version, so each refusal below stands on its own guard.
  const offered = async (cards, fields) => (await boardScene('/repos/a', moveCache(cards, fields))).render();
  const full = await offered(MOVE_CARDS);
  named(full, 'Move card 1 to Ready');
  assert.deepEqual(moveNames(full), ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'],
    'a GitHub board offers its moves, none on the proposal or the card in progress, and no Move up on rank 1');
  assert.ok(!strings(full).includes(OLD_READER), `a GitHub board draws no "${OLD_READER}"`);

  const oldReader = await offered(MOVE_CARDS, { moves: undefined });
  assert.ok(strings(oldReader).includes(OLD_READER), `a board from a reader that predates moves: ${OLD_READER} is drawn: ${strings(oldReader).join(' | ')}`);
  assert.deepEqual(moveNames(oldReader), [], 'a board from a reader that predates moves: no move is offered');
  const movesFalse = await offered(MOVE_CARDS, { moves: false });
  assert.ok(strings(movesFalse).includes(UNREADABLE_ENTRY), `a board whose moves flag is false: ${UNREADABLE_ENTRY} is drawn: ${strings(movesFalse).join(' | ')}`);
  assert.deepEqual(boardColumns(movesFalse), [], 'a board whose moves flag is false: no column is drawn');
  assert.deepEqual(moveNames(movesFalse), [], 'a board whose moves flag is false: no move is offered');
  assert.deepEqual(moveNames(await offered(MOVE_CARDS, { orderUnread: 'the order file was not readable' })),
    ['Move card 4 back to Backlog', 'Move card 6 back to Backlog'], 'an order not read: no Move to Ready and no Move up, Back to Backlog stays');
  const unread = MOVE_CARDS.map((card) => (card.card === 4 ? { ...card, unread: 'its details were not read' } : card));
  assert.deepEqual(moveNames(await offered(unread)), ['Move card 1 to Ready', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'],
    'a card whose details were not read carries no control; the others keep theirs');
});

test("a GitHub board from a reader that predates places says once that dragging within Ready to build is not offered", async () => {
  const tree = (await boardScene('/repos/a', moveCache(MOVE_CARDS, { places: undefined }))).render();
  const drawn = strings(tree).filter((line) => line === PLACES_OLD_READER);
  assert.equal(drawn.length, 1, `the line is drawn once: ${strings(tree).join(' | ')}`);
  assert.equal(colourOf(tree, PLACES_OLD_READER), 'muted', 'the line is muted');
  for (const [why, cache] of [
    ['a default board', moveCache()],
    ['a board from a reader that predates moves', moveCache(MOVE_CARDS, { moves: undefined, places: undefined })],
  ]) {
    const other = (await boardScene('/repos/a', cache)).render();
    assert.ok(!strings(other).includes(PLACES_OLD_READER), `${why} draws no "${PLACES_OLD_READER}"`);
  }
});

test('a card with no column, drawn in Backlog, offers Move to Ready', async () => {
  const unsorted = boardCard(3, 'Unsorted', null, 1, { version: versionOf(3) });
  const tree = (await boardScene('/repos/a', moveCache([unsorted]))).render();
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'backlog')), ['Unsorted'], 'the card is drawn in Backlog');
  assert.deepEqual(moveNames(tree), ['Move card 3 to Ready'], 'it offers Move to Ready like a Backlog card');
});

test("a Board move press keeps the keyboard on the moved card's title", async () => {
  const raised = [MOVE_CARDS[0], MOVE_CARDS[1], { ...MOVE_CARDS[3], order: 1 }, { ...MOVE_CARDS[2], order: 2 }, MOVE_CARDS[4]];
  for (const [name, card, after, ready] of /** @type {[string, number, object[], string[]][]} */ ([
    ['Move card 1 to Ready', 1, READIED_CARDS, ['Top work', 'Second work', 'Later']],
    ['Move card 6 up to place 1', 6, raised, ['Second work', 'Top work']],
  ])) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await boardScene('/repos/a', moveCache(), async () => {
      if (lastCommand(host) === 'move') {
        await gate;
        return OK;
      }
      host.setCache(moveCache(after));
      return OK;
    });
    assert.ok(!trackedFocused(titleOf(host.render(), card)), `${name}: before the press card ${card}'s title does not hold the keyboard`);
    const pressing = pressMove(host, name);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `${name}: the press moves the keyboard to card ${card}'s title`);
    release();
    await pressing;
    const tree = host.render();
    assert.deepEqual(titlesIn(boardColumnOf(tree, 'ready')), ready, `${name}: the read after the move draws the card in its new place`);
    assert.ok(trackedFocused(titleOf(tree, card)), `${name}: card ${card}'s title keeps the keyboard in its new place`);
  }
});

const lastBacklogScroll = (tree) => lastCall(nodeWithId(tree, `${BOARD_ID}list-backlog`), 'track_scroll').requests.at(-1);

// new behaviour
test('Moving a Ready card back beyond the first Backlog page keeps its title in view and focused', async () => {
  const backlog = Array.from({ length: 25 }, (_, index) => boardCard(index + 1, `Work ${index + 1}`, 'Backlog', index + 1));
  const ready = boardCard(26, 'Returning work', 'Ready', 1, { version: versionOf(26) });
  const host = await boardScene('/repos/a', moveCache([...backlog, ready]), async () => {
    if (lastCommand(host) === 'refresh') host.setCache(moveCache([...backlog, { ...ready, column: 'Backlog', order: 26, version: CHANGED }]));
    return OK;
  });
  await pressMove(host, 'Move card 26 back to Backlog');
  const tree = host.render();
  const column = boardColumnOf(tree, 'backlog');
  const titles = titlesIn(column);
  assert.equal(titles.length, 26, `Backlog should draw 26 titles after moving card 26, drew ${titles.length}`);
  assert.equal(titles.at(-1), ready.title);
  assert.ok(trackedFocused(titleOf(column, 26)), 'the moved title keeps the keyboard at the end of Backlog');
  assert.equal(lastBacklogScroll(tree), 25, 'Backlog scrolls to the moved title');
});

test("the Board's move controls are off while the side sheet is open", async () => {
  const host = await boardScene('/repos/a', moveCache());
  // Each control is looked up on its own Board card, since the open sheet draws its card's moves too.
  const names = /** @type {[number, string][]} */ ([[1, 'Move card 1 to Ready'], [4, 'Move card 4 back to Backlog'], [6, 'Move card 6 back to Backlog'],
    [6, 'Move card 6 up to place 1']]);
  const onCard = (tree, card, name) => named(boardCardOf(tree, card), name);
  for (const [card, name] of names) assert.ok(!isDisabled(onCard(host.render(), card, name)), `${name} is on while no sheet is open`);
  await host.click(titleOf(host.render(), 4));
  const open = host.render();
  assert.ok(nodeWithId(open, SHEET_ID), 'the title opens the sheet');
  for (const [card, name] of names) {
    assert.ok(isDisabled(onCard(open, card, name)), `${name} is off while the sheet is open`);
    await host.click(onCard(open, card, name));
  }
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'move'), [], 'pressing a move control while the sheet is open runs no move');
  await host.press('escape');
  for (const [card, name] of names) assert.ok(!isDisabled(onCard(host.render(), card, name)), `${name} is on again once the sheet closed`);
});

const topHalf = (card) => ({ x: 700, y: DRAG_CARDS[card].y + 18 });
const bottomHalf = (card) => ({ x: 700, y: DRAG_CARDS[card].y + 54 });
const BELOW_7 = { x: 700, y: 420 };
const BETWEEN_6_AND_7 = { x: 700, y: 316 };
// Between Backlog and Ready to build, in no column.
const OUTSIDE = { x: 585, y: 300 };

const IN_BACKLOG = { x: 440, y: 400 };
const PAST_BOARD = { x: 1700, y: 50 };
const PLACE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(7, 'Third work', 'Ready', 3, { version: versionOf(7) }),
];
const NO_MARKS = { outlined: [], filled: [], dim: [], marks: [] };

const boardCardsIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.elementId?.startsWith(`${BOARD_ID}card-`));
const cardNumber = (node) => Number(node.elementId.slice(`${BOARD_ID}card-`.length));

// What a drag shows: the columns outlined in `accent`, the lists under the 8 percent `accent` fill, the cards drawn at
// 60 percent opacity, and each 2 high mark as its card and the edge it sits on.
function marked(tree) {
  const nodes = [...walk(tree)].map(([node]) => node);
  const ids = (prefix, test) => nodes.filter((node) => node.elementId?.startsWith(prefix) && test(node)).map((node) => node.elementId.slice(prefix.length));
  const edgeOf = (kid) => (typeof kid === 'string' || called(kid, 'absolute').length === 0 || called(kid, 'h').at(-1)?.[0] !== 2 ? null
    : called(kid, 'top').at(-1)?.[0] === 0 ? 'top' : called(kid, 'bottom').at(-1)?.[0] === 0 ? 'bottom' : null);
  return {
    outlined: ids(`${BOARD_ID}column-`, (node) => called(node, 'border_color').at(-1)?.[0] === 'accent'),
    filled: ids(`${BOARD_ID}list-`, (node) => called(node, 'bg').at(-1)?.[0] === 'accent14'),
    dim: boardCardsIn(tree).filter((node) => called(node, 'opacity').at(-1)?.[0] === 0.6).map(cardNumber),
    marks: boardCardsIn(tree).flatMap((node) => node.kids.map(edgeOf).filter((edge) => edge !== null).map((edge) => [cardNumber(node), edge])),
  };
}

// Presses `card` at its centre, moves it through `path` and releases it at the path's end.
async function dragCard(host, card, path, options) {
  const drag = dragOn(host, options);
  drag.press(card, centreOf(card));
  for (const point of path) drag.move(point);
  await drag.release(path.at(-1));
}

test('dropping a Backlog card on Ready to build or a Ready card on Backlog runs the queue move its button runs, then refreshes, and keeps the keyboard on its title', async () => {
  for (const [card, move, over] of [[1, 'ready', IN_READY], [4, 'backlog', IN_BACKLOG], [6, 'backlog', IN_BACKLOG]]) {
    const host = await boardScene('/repos/a', moveCache());
    await dragCard(host, card, [over]);
    assert.deepEqual(ran(host), [queueCall('move', keyOf(card), move, versionOf(card)), queueCall('refresh', terminalList([]))],
      `card ${card} dropped on ${move} runs its ${move} move with its own version, then a refresh`);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}'s title holds the keyboard after the drop`);
  }
});

test('dropping a Ready card among the others runs queue move place with the place it takes, and a drop at its own place runs nothing', async () => {
  for (const columnFirst of [false, true]) {
    for (const [card, path, place] of [
      [4, [bottomHalf(7)], '3'],
      [4, [topHalf(7)], '2'],
      [7, [topHalf(4)], '1'],
      [7, [bottomHalf(4)], '2'],
      [6, [topHalf(6)], null],
      [6, [topHalf(7)], null],
      [4, [topHalf(7), BELOW_7], '3'],
      [4, [topHalf(6), BETWEEN_6_AND_7], '2'],
    ]) {
      const host = await boardScene('/repos/a', moveCache(PLACE_CARDS));
      await dragCard(host, card, path, { columnFirst });
      const expected = place === null ? [] : [queueCall('move', keyOf(card), 'place', versionOf(card), place), queueCall('refresh', terminalList([]))];
      assert.deepEqual(ran(host), expected,
        `${columnFirst ? 'column first' : 'card first'}: card ${card} through ${JSON.stringify(path)} runs ${place === null ? 'nothing' : `place ${place}`}`);
    }
  }
});

test('a refused place drop names Move to place and its reason on its card', async () => {
  const refusal = 'card 4 changed since the panel drew it: refresh the queue';
  const host = await boardScene('/repos/a', moveCache(PLACE_CARDS), () => (lastCommand(host) === 'move' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
  await dragCard(host, 4, [bottomHalf(7)]);
  const tree = host.render();
  const line = `Move to place 3 failed: ${refusal}`;
  assert.ok(strings(boardCardOf(tree, 4)).includes(line), `card 4 names the refusal: ${strings(tree).join(' | ')}`);
  assert.equal(strings(tree).filter((text) => text === line).length, 1, 'the refusal is drawn once, on its card');
  assert.ok(!strings(tree).some((text) => text.startsWith('Moved ')), 'a refused drop draws no success line');
});

test('while a card is dragged over a column that would take it the column is outlined and filled, the card dims and Ready marks where it goes, and anywhere else nothing is marked', async () => {
  const host = await boardScene('/repos/a', moveCache());
  const drag = dragOn(host);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'nothing is marked before a drag');
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.deepEqual(marked(drag.tree), { outlined: ['ready'], filled: ['ready'], dim: [1], marks: [[6, 'bottom']] },
    'card 1 over Ready: Ready outlined and filled, card 1 dim, the mark under the last card');
  drag.move(OUTSIDE);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'card 1 outside every column marks nothing');
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'card 1 over its own Backlog marks nothing');
  await drag.release(IN_BACKLOG);
  drag.press(6, centreOf(6));
  drag.move(topHalf(4));
  assert.deepEqual(marked(drag.tree), { outlined: ['ready'], filled: ['ready'], dim: [6], marks: [[4, 'top']] },
    "card 6 over card 4's top half: Ready outlined and filled, card 6 dim, the mark over card 4");
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree), { outlined: ['backlog'], filled: ['backlog'], dim: [6], marks: [] },
    'card 6 over Backlog: Backlog outlined and filled, card 6 dim, no mark');
  assert.deepEqual(ran(host), [], 'a release over a column that would not take the card runs nothing');
});

// Each role's own name, which the stub's `theme()` gives by default, as a preset's colours.
const ROLE_NAMES = Object.fromEntries(HERDR_ROLES.map((role) => [role, role]));

// new behaviour: the mockup lights a merge awaiting your yes in `done` and a question in `ansi5`, each on its role's faint fill
// with its ref in `muted`, and draws a merged tile with a 3 wide `done` rule. Run on the graphite scene: faint is `1f` there.
test('a Floor tile lights merge in done and a question in ansi5 on a faint fill, and a merged tile carries a 3 wide done rule', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await loadPanel(OK, FLOOR);
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache({ ...panelCache([]), boards: [floorBoard('a', {
    cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }), floorCard(3, 'Asks', 'In progress', { waitsOn: 'question' })],
    merged: [{ sha: 'm1', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }],
  })] });
  await host.panel.load();
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  for (const [card, role] of [[5, 'done'], [3, 'ansi5']]) {
    const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}/repos/a#${card}`);
    assert.ok(tile, `the Floor draws the tile of card ${card}`);
    assert.deepEqual([lastCall(floorTileFace(tile), 'border_color'), lastCall(floorTileFace(tile), 'bg')], [mockup[role], `${mockup[role]}1f`], `card ${card}: the tile is outlined in ${role} on its faint fill`);
    assert.equal(colourOf(tile, `#${card}`), mockup.muted, `card ${card}: the ref reads in muted`);
  }
  const merged = floorTiles(tree).find((found) => found.elementId?.startsWith(`${FLOOR_ID}/repos/a@`));
  assert.ok(merged, 'the Floor draws the merged tile');
  const rule = [...walk(merged)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));
  assert.ok(rule, 'the merged tile has a 3 wide rule');
  assert.equal(lastCall(rule, 'bg'), mockup.done, 'the merged tile rule is done');
});

// new behaviour: the mockup's side sheet sits its body on `canvas` under a `surface` head, draws "merged at" and the "Read at"
// stamp in `dim`, and sits a merge sheet's footer on `popover`. Run on the graphite scene, whose colours are the mockup's.
test("a side sheet's body sits on canvas under a surface head, its times dim and its footer on popover", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  // The fill a part is drawn on: the innermost bg on the path from the sheet's panel down to it, within one tree.
  const fillOf = (tree, part) => {
    assert.ok(part, 'the sheet part is drawn');
    return [...walk(nodeWithId(tree, SHEET_PANEL_ID))].map(([node]) => node)
      .filter((node) => node === part || [...walk(node)].some(([kid]) => kid === part)).flatMap((node) => called(node, 'bg')).at(-1)?.[0];
  };

  const card = await floorScene(sheetCache(SHEET_CARDS));
  Object.assign(card, GRAPHITE_SCENE);
  await card.panel.load();
  await card.click(cardTileOf(card.render(), 2));
  const cardTree = card.render();
  const cardHead = sheetHeadOf(cardTree);
  assert.equal(fillOf(cardTree, cardHead), mockup.surface, 'a card sheet head sits on surface');
  assert.equal(fillOf(cardTree, nodeWithId(cardTree, SHEET_BODY_ID)), mockup.canvas, 'a card sheet body sits on canvas');
  const readAt = strings(cardHead).find((line) => /^Read\b/.test(line));
  const readClock = strings(cardHead).find((line) => /^\d{1,2}:\d{2}$/.test(line));
  assert.ok(readAt && readClock, `the card sheet head draws a Read at stamp: ${strings(cardHead).join(' | ')}`);
  assert.equal(colourOf(cardHead, readAt), mockup.dim, 'the Read at words are dim');
  assert.equal(colourOf(cardHead, readClock), mockup.dim, 'the Read at time is dim');

  // new behaviour: card #415's state chip, in the head and not again in the body. `facts` is how often the body's Column fact
  // draws the chip's own word.
  const chips = await boardScene('/repos/a', moveCache([
    boardCard(1, 'Later', 'Backlog', 1), boardCard(3, 'Placeless', null, 1), boardCard(2, 'Proposed: An idea', 'Backlog', 2),
    boardCard(4, 'Next up', 'Ready', 1), boardCard(6, 'Unsure', 'Ready', 2, { unread: 'comments unavailable' }),
    boardCard(8, 'Running', 'In progress', 1), boardCard(7, 'Landing', 'In review', 1),
    boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }), boardCard(9, 'Ship there', 'Awaiting push', 2, { waitsOn: 'merge' }),
    boardCard(10, 'Asks', 'In progress', 2, { waitsOn: 'question' }),
  ], {}, [queueItem('merge', 5), queueItem('merge', 9, { elsewhere: 'studio' }), queueItem('question', 10)]));
  Object.assign(chips, GRAPHITE_SCENE);
  await chips.panel.load();
  const roles = MOCKUP_SHADES.graphite;
  const CHIP_WORDS = ['Backlog', 'Ready to build', 'In progress', 'Merging', 'Suggested', 'Merge awaiting your yes', 'Blocking question', 'Parked on studio'];
  for (const [number, word, role, facts] of /** @type {[number, string | null, string | null, number][]} */ ([
    [1, 'Backlog', 'idle', 1], [3, 'Backlog', 'idle', 0], [2, 'Suggested', 'accent', 0], [4, 'Ready to build', 'ansi5', 0], [6, null, null, 0],
    [8, 'In progress', 'working', 1], [7, 'Merging', 'working', 0], [5, 'Merge awaiting your yes', 'done', 0], [9, 'Parked on studio', 'idle', 0],
    [10, 'Blocking question', 'ansi5', 0],
  ])) {
    await chips.click(titleOf(chips.render(), number));
    const head = sheetHeadOf(chips.render());
    assert.deepEqual(strings(head).filter((text) => CHIP_WORDS.includes(text)), word === null ? [] : [word], `card ${number}: the head's state chip`);
    if (word !== null) {
      assert.equal(colourOf(head, word), roles[role], `card ${number}: the chip is in ${role}`);
      assert.equal(strings(bodyOf(chips)).filter((text) => text === word).length, facts, `card ${number}: the body does not repeat the chip`);
    }
    // A parked card's own line may stand for its wait.
    if (number !== 9) assert.equal(strings(head).includes('Wait time not recorded'), [5, 10].includes(number), `card ${number}: the head says its wait only where it waits`);
    await chips.press('escape');
  }
  await chips.click(titleOf(chips.render(), 5));
  await chips.click(named(nodeWithId(chips.render(), SHEET_ID), 'Put aside'));
  const handledHead = sheetHeadOf(chips.render());
  assert.equal(colourOf(handledHead, 'Merge awaiting your yes'), mockup.muted, 'a handled item keeps its words in muted');
  assert.ok(!strings(bodyOf(chips)).includes('Merge awaiting your yes'), 'and the body does not repeat them');

  const [merge] = MERGES;
  const merged = await floorScene(mergeCache(), () => reportRead(merge));
  Object.assign(merged, GRAPHITE_SCENE);
  await merged.panel.load();
  await merged.click(floorTileOf(merged.render(), merge));
  const mergedTree = merged.render();
  const mergedHead = sheetHeadOf(mergedTree);
  assert.equal(fillOf(mergedTree, mergedHead), mockup.surface, 'a merge sheet head sits on surface');
  assert.equal(fillOf(mergedTree, nodeWithId(mergedTree, SHEET_BODY_ID)), mockup.canvas, 'a merge sheet body sits on canvas');
  assert.ok(strings(mergedHead).includes('Merged, nothing needed you'), `the merge sheet's head holds its chip: ${strings(mergedHead).join(' | ')}`);
  assert.ok(!strings(bodyOf(merged)).includes('Merged, nothing needed you'), 'and its body does not repeat it');
  assert.equal(colourOf(mergedHead, 'merged at '), mockup.dim, 'the merged at words are dim');
  assert.equal(colourOf(mergedHead, '09:05'), mockup.dim, 'the merged at time is dim');
  const footer = nodeWithId(mergedTree, SHEET_PULL_ID);
  assert.ok(footer, 'a merge sheet draws its seen control in its footer');
  const footerRow = [...walk(nodeWithId(mergedTree, SHEET_PANEL_ID))].map(([node]) => node)
    .find((node) => called(node, 'border_t').length > 0 && [...walk(node)].some(([kid]) => kid === footer));
  assert.ok(footerRow, 'a merge sheet draws its footer row');
  assert.equal(lastCall(footerRow, 'bg'), mockup.popover, 'a merge sheet footer sits on popover');
});

// Every colour a tree draws, its focus and hover styles included.
const coloursDrawn = (tree) => [...walk(tree)].map(([node]) => node).flatMap((node) => [node,
  ...['focus', 'hover'].flatMap((name) => called(node, name).filter(([declare]) => typeof declare === 'function').map(([declare]) => {
    const style = element('div');
    declare(style);
    return style;
  }))])
  .flatMap((node) => ['bg', 'text_color', 'border_color'].flatMap((name) => called(node, name).map(([colour]) => colour)));
// A hex colour without its alpha.
const opaque = (colour) => (/^#[0-9a-f]{8}$/i.test(colour) ? colour.slice(0, 7) : colour);
const PALETTE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1),
  boardCard(3, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
  boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
  boardCard(2, 'Second work', 'Ready', 2, { blockers: [4] }),
  boardCard(5, 'Running', 'In progress', 1),
  boardCard(7, 'Merging one', 'In review', 1),
  boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
];
// The trees `apply` draws, run on each host before it loads: a Board of every card state beside another project's waiting
// merge and one of its own parked on another machine, Decisions with two waiting merges and no merge today, and Decisions
// with nothing read, whose Board tab is off.
async function paletteTrees(apply) {
  const board = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  const decisions = await loadPanel(OK, { view: 'decisions' });
  const empty = await loadPanel(OK, { view: 'decisions' });
  for (const host of [board, decisions, empty]) apply(host);
  const boardItems = [inRepository('b', 'merge', 9), queueItem('merge', 10, { elsewhere: 'studio' })];
  board.setCache({ ...panelCache(boardItems), boards: [boardOf('a', PALETTE_CARDS)] });
  decisions.setCache({ ...panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]), boards: [] });
  empty.setCache(panelCache([]));
  for (const host of [board, decisions, empty]) await host.panel.load();
  return { board: board.render(), decisions: decisions.render(), empty: empty.render() };
}
// The panel on Herdr's own colours, each a role's name in these scenes or `override` where the theme sets it: `done` drawn as
// `ansi2`, `dim` as `muted`, a chip's label in the foreground, and no mockup colour.
function assertHerdrColours({ board, decisions, empty }, why, override) {
  const drawn = [board, decisions, empty].flatMap(coloursDrawn);
  assert.deepEqual(drawn.filter((colour) => colour.startsWith('done') || colour.startsWith('dim')), [],
    `${why}: done reads as ansi2 and dim as muted`);
  assert.equal(lastCall(nodeWithId(empty, 'fabraik-queue-view-tab-board'), 'text_color'), 'muted', `${why}: the off Board tab is muted`);
  assert.equal(topCounts(decisions)[2]?.role, 'ansi2', `${why}: the merged today dot fills in ansi2`);
  for (const [card, label] of [[2, 'Blocked'], [8, 'Awaiting your yes']]) {
    assert.equal(colourOf(boardCardOf(board, card), label), 'foreground', `${why}: card ${card}'s ${label} chip reads in the foreground`);
  }
  assert.deepEqual([...new Set(drawn.filter((colour) => colour.startsWith('#')).map(opaque))], override === undefined ? [] : [override],
    `${why}: the only hex drawn is the theme's own`);
}

// new behaviour: a theme that is a mockup theme's preset draws the mockup's colours in place of Herdr's.
test("under a theme named graphite, ink or paper whose colours match its preset, the panel draws the mockup's colour for every role, green for done and ansi2, and its passing shade for dim", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'ink', scene: presetScene('ink', '20') },
    { name: 'paper', scene: PAPER_SCENE }]) {
    const mockup = MOCKUP[name];
    const { board, decisions, empty } = await paletteTrees((host) => Object.assign(host, scene));
    const drawn = new Set([board, decisions, empty].flatMap(coloursDrawn).map(opaque));
    const replaced = Object.keys(mockup);
    const herdrDrawn = replaced.filter((role) => drawn.has(scene.theme[role]));
    assert.deepEqual(herdrDrawn, [], `${name}: no role the mockup names is drawn in Herdr's colour`);
    const allowed = new Set([...Object.values(mockup), ...Object.values(MOCKUP_SHADES[name]),
      ...HERDR_ROLES.filter((role) => !replaced.includes(role)).map((role) => scene.theme[role])]);
    assert.deepEqual([...drawn].filter((colour) => !allowed.has(colour)), [], `${name}: every colour drawn is the mockup's, a shade or a role it leaves`);
    const boardDrawn = new Set(coloursDrawn(board).map(opaque));
    const inReview = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
    Object.assign(inReview, scene);
    inReview.setCache(moveCache(SHOW_CARDS));
    await inReview.panel.load();
    const queuedDrawn = new Set(coloursDrawn(inReview.render()).map(opaque));
    for (const role of ['canvas', 'raised', 'surface', 'popover', 'border', 'foreground', 'muted', 'blocked', 'working', 'done', 'idle', 'ansi5', 'accent']) {
      assert.ok((role === 'popover' ? queuedDrawn : boardDrawn).has(mockup[role]), `${name}: the Board draws ${role} as the mockup's ${mockup[role]}`);
    }
    assert.equal(topCounts(decisions)[2]?.role, mockup.done, `${name}: ansi2 is the mockup's green done`);
    assert.equal(lastCall(nodeWithId(decisions, 'fabraik-queue-view-tab-decisions'), 'bg'), mockup.selected,
      `${name}: the current view button is on the mockup's selected`);
    assert.equal(lastCall(nodeWithId(empty, 'fabraik-queue-view-tab-board'), 'text_color'), mockup.dim,
      `${name}: the off Board tab is dim's passing shade`);
  }
});

// new behaviour: in a known theme a chip, a blocker note and a drag target take the mockup's tints, and a chip's label
// its role's passing shade.
test("a chip, a Board blocker note and a drag target in a known theme take their role's mockup tints, and a chip its passing shade for text", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  for (const [card, label, role] of [[2, 'Blocked', 'blocked'], [8, 'Awaiting your yes', 'done']]) {
    const chip = pathTo(boardCardOf(board, card), label).at(-1);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `card ${card}: the ${label} chip is tinted ${role} at 29`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `card ${card}: the ${label} chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[role], `card ${card}: the ${label} chip reads in ${role}'s passing shade`);
  }
  const note = [...walk(boardCardOf(board, 4))].map(([node]) => node).filter((node) => flatText(node).includes('Blocked: waits for card ')
    && called(node, 'border_1').length > 0).at(-1);
  assert.ok(note, 'card 4 draws its blocker note box');
  assert.equal(lastCall(note, 'bg'), `${mockup.blocked}1f`, 'the blocker note is tinted blocked at 1f');
  assert.equal(lastCall(note, 'border_color'), `${mockup.blocked}29`, 'the blocker note is outlined in blocked at 29');

  const host = await boardScene('/repos/a', moveCache());
  Object.assign(host, GRAPHITE_SCENE);
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.equal(lastCall(nodeWithId(drag.tree, `${BOARD_ID}list-ready`), 'bg'), `${mockup.accent}1f`, 'the drag target is tinted accent at 1f');
});

// new behaviour: the mockup's compact chip on the Board is 19 high and its column count 16 high, each tinted in its role for fill and
// outline with its passing shade for text. Run on the graphite scene, whose colours are the mockup's.
test("a Board chip is 19 high and a Board count chip 16 high, with its role's tint for fill and outline and its passing shade for text", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  for (const [card, label, role] of [[2, 'Blocked', 'blocked'], [8, 'Awaiting your yes', 'done']]) {
    const chip = pathTo(boardCardOf(board, card), label).at(-1);
    assert.equal(lastCall(chip, 'h'), 19, `card ${card}: the ${label} chip is 19 high`);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `card ${card}: the ${label} chip is filled with ${role}'s tint`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `card ${card}: the ${label} chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[role], `card ${card}: the ${label} chip reads in ${role}'s passing shade`);
  }
  for (const [id, role, shade] of [['needs', 'blocked', 'blocked'], ['backlog', 'idle', 'idle'], ['ready', 'ansi5', 'ansi5'],
    ['progress', 'working', 'working'], ['merged', 'ansi2', 'done']]) {
    const column = boardColumnOf(board, id);
    const count = strings(column)[1];
    const chip = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === count);
    assert.ok(chip, `${id}: the count ${count} is drawn alone`);
    assert.equal(lastCall(chip, 'h'), 16, `${id}: the count chip is 16 high`);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `${id}: the count chip is filled with ${role}'s tint`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `${id}: the count chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[shade], `${id}: the count chip reads in ${shade}'s passing shade`);
  }
});

// new behaviour: a Board card's body is its title at 13 medium on raised with no hover fill, and the first Ready card's rank
// badge is tinted in the Ready role (ansi5) beside a NEXT mark in its passing shade, 10 bold and named Next. Run on the
// graphite scene, whose colours are the mockup's.
test("a Board card's body is a 13 medium title on raised with no hover fill, and its first Ready badge is tinted in the Ready role beside a NEXT mark named Next", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  const card = boardCardOf(board, 4);
  assert.equal(lastCall(card, 'bg'), mockup.raised, 'the card sits on raised');
  assert.equal(called(card, 'hover').length, 0, 'the card has no hover fill');
  const title = pathTo(card, 'Top work');
  assert.equal(sizeOf(card, 'Top work'), 13, 'the title is 13');
  assert.ok(title.some((found) => called(found, 'font_medium').length > 0), 'the title is medium');
  assert.ok(!title.some((found) => called(found, 'font_semibold').length > 0), 'the title is not semibold');

  const badge = pathTo(card, '1').at(-1);
  assert.equal(lastCall(badge, 'bg'), `${mockup.ansi5}29`, 'the first Ready badge is tinted ansi5');
  assert.equal(lastCall(badge, 'border_color'), mockup.ansi5, 'the badge is outlined in ansi5');
  assert.equal(colourOf(card, '1'), shades.ansi5, "the badge digit reads in ansi5's passing shade");
  assert.ok(strings(card).includes('Next'), 'the card draws a Next mark');
  assert.equal(colourOf(card, 'Next'), shades.ansi5, "the Next mark reads in ansi5's passing shade");
  assert.equal(sizeOf(card, 'Next'), 10, 'the Next mark is 10');
  assert.ok(pathTo(card, 'Next').some((found) => called(found, 'font_bold').length > 0), 'the Next mark is bold');
  assert.ok(pathTo(card, 'Next').some((found) => labelOf(found) === 'Next'), 'the Next mark is named Next');
});

// new behaviour: the note that a queued merge is not stopped sits in the card's body as a box on popover with a border,
// rounded 5, in 11 muted with Disable auto-merge in semibold, in place of a line in the card's footer.
test('a card in review carries its queued-merge note as a muted box in its body, naming Disable auto-merge', async () => {
  const mockup = MOCKUP.graphite;
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache(moveCache(SHOW_CARDS));
  await host.panel.load();
  const card = boardCardOf(host.render(), 7);
  const nodes = [...walk(card)].map(([node]) => node);
  const note = nodes.filter((node) => called(node, 'border_1').length > 0 && textOf(node).replace(/\s+/g, ' ').includes('Disable auto-merge')).at(-1);
  assert.ok(note, 'the card draws its queued-merge note as an outlined box');
  const footer = nodes.find((node) => called(node, 'border_t').length > 0 && [...walk(node)].some(([kid]) => kid === note));
  assert.equal(footer, undefined, 'the note is in the card body, not its footer');
  assert.equal(lastCall(note, 'bg'), mockup.popover, 'the note is on popover');
  assert.equal(lastCall(note, 'border_color'), mockup.border, 'the note is outlined in border');
  assert.equal(lastCall(note, 'rounded'), 5, 'the note is rounded 5');
  assert.equal(lastCall(note, 'text_size'), 11, 'the note is 11');
  assert.equal(lastCall(note, 'text_color'), mockup.muted, 'the note is muted');
  for (const word of ['Disable', 'auto-merge']) assert.ok(drawnSemibold(note, word), `${word} is semibold`);
});

// Whether the node of `root` holding a string with `word` in it, or one of its ancestors below `root`, is drawn semibold.
function drawnSemibold(root, word) {
  const parents = new Map([...walk(root)].map(([node, parent]) => [node, parent]));
  let node = [...parents.keys()].find((found) => found.kids.some((kid) => typeof kid === 'string' && kid.includes(word)));
  assert.ok(node, `${word} is drawn`);
  for (; node !== root; node = parents.get(node)) if (called(node, 'font_semibold').length > 0) return true;
  return false;
}

// new behaviour: Herdr wraps a row only between its children, so the Board's blocker line and the queued-merge note hold each
// plain run as one child per word, and the blocker link keeps the comma after it in one unit no line can break inside.
test('a Board blocker line and a queued-merge note wrap between words: each plain run is one word per child, and a blocker link keeps its comma', async () => {
  const cards = [boardCard(1, 'Stand-in in review', 'In review', 1), boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] })];
  const board = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const link = buttonsIn(boardCardOf(board, 4)).find((button) => button.elementId === `${BOARD_ID}blocker-4-1`);
  assert.ok(link, 'card 4 draws its blocker link');
  const row = [...walk(boardCardOf(board, 4))].map(([node]) => node)
    .find((node) => called(node, 'flex_wrap').length > 0 && flatText(node).startsWith('Blocked: waits for card '));
  assert.ok(row, 'card 4 draws its blocker line as a wrapping row');
  assert.equal(flatText(row), 'Blocked: waits for card #1, Stand-in in review to merge first.', 'the blocker line reads as it did');
  const wordsOf = (node) => [...walk(node)].flatMap(([found]) => found.kids.filter((kid) => typeof kid === 'string'));
  for (const text of wordsOf(row)) assert.ok(!/\s/.test(text.trim()), `the blocker line holds one word per child, not ${JSON.stringify(text)}`);
  const unit = [...walk(row)].find(([node]) => node.kids.includes(link))?.[0];
  assert.ok(unit && unit !== row && called(unit, 'flex_wrap').length === 0, 'the blocker link sits in a unit that is neither the wrapping row nor wraps itself');
  assert.equal(flatText(unit).trim(), '#1,', 'the unit holds the link and the comma after it');

  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  host.setCache(moveCache(SHOW_CARDS));
  await host.panel.load();
  const note = [...walk(boardCardOf(host.render(), 7))].map(([node]) => node)
    .filter((node) => called(node, 'border_1').length > 0 && flatText(node).replace(/\s+/g, ' ').trim() === SHOW_FIRST_QUEUED).at(-1);
  assert.ok(note, 'card 7 draws its queued-merge note');
  assert.equal(flatText(note), SHOW_FIRST_QUEUED, 'the queued-merge note reads as it did');
  for (const text of wordsOf(note)) assert.ok(!/\s/.test(text.trim()), `the queued-merge note holds one word per child, not ${JSON.stringify(text)}`);
  for (const word of ['Disable', 'auto-merge']) assert.ok(drawnSemibold(note, word), `${word} is semibold`);
});

// new behaviour: a theme the mockup does not draw, or one whose replaced roles the person changed, keeps Herdr's colours.
test("a theme that matches no mockup theme, or a mockup theme with a role it replaces overridden, draws Herdr's colours with done as ansi2, dim as muted and role text in the foreground", async () => {
  const mockupPresets = [GRAPHITE_SCENE, presetScene('ink', '20'), PAPER_SCENE].flatMap((scene) => scene.themes);
  // Herdr's documented layout override of Graphite's accent: every other role as the Graphite preset has it.
  const accent = '#a7b4c6';
  const overridden = (host) => {
    host.theme = new Proxy({}, { get: (_target, name) => (name === 'accent' ? accent : String(name)) });
    host.themes = [{ name: 'graphite', light: false, colors: ROLE_NAMES }];
  };
  for (const [why, apply, override] of [
    ['Moss', (host) => { host.themes = [{ name: 'moss', light: false, colors: ROLE_NAMES }, ...mockupPresets]; }, undefined],
    ['a custom theme', (host) => { host.themes = mockupPresets; }, undefined],
    ['Graphite with its accent overridden', overridden, accent],
  ]) {
    const trees = await paletteTrees(apply);
    assertHerdrColours(trees, why, override);
    if (override !== undefined) assert.ok(coloursDrawn(trees.board).map(opaque).includes(accent), `${why}: the Board draws ${accent}`);
  }
});

// new behaviour: a themes list the panel cannot read leaves it on Herdr's colours and never stops a view drawing.
test("a themes list that throws, is not a list or holds an entry without colours leaves the panel on Herdr's colours", async () => {
  for (const [why, apply] of [
    ['a list that throws', (host) => { Object.defineProperty(host, 'themes', { get() { throw new Error('no themes'); } }); }],
    ['a list that is not a list', (host) => { host.themes = { name: 'graphite', light: false, colors: ROLE_NAMES }; }],
    ['an entry without colours', (host) => { host.themes = [{ name: 'graphite', light: false }]; }],
  ]) {
    assertHerdrColours(await paletteTrees(apply), why);
  }
});

// The shared header (S1), from the mockup's header and its compact chip: the bar, its tabs, its Board middle and its Refresh.
const partsOf = (header) => header.kids.filter((kid) => typeof kid !== 'string');
const squared = (node, size) => lastCall(node, 'size') === size || (lastCall(node, 'w') === size && lastCall(node, 'h') === size);
// What a node or any element under it sets by `name`.
const setBelow = (node, name) => [...walk(node)].flatMap(([found]) => called(found, name));
const HEADER_VIEWS = [
  { name: 'Decisions', props: { view: 'decisions' }, tab: 0 },
  { name: 'the Floor', props: { view: 'floor' }, tab: 1 },
  { name: 'the Board', props: { view: 'board', repository: '/repos/a' }, tab: 2 },
];
const headerScene = async (view, /** @type {(host: PanelHost) => unknown} */ apply = () => {}) => {
  const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
  apply(host);
  host.setCache({ ...panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]), boards: [boardOf('a', [])] });
  await host.panel.load();
  return host;
};

// new behaviour
test("every view's header draws its Read at stamp wholly in monospace at 11, in dim", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  for (const view of HEADER_VIEWS) {
    const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
    Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' } });
    host.setCache({ ...panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]), boards: [boardOf('a', [])],
      refreshedAt: new Date(2026, 10, 19, 14, 2).toISOString() });
    await host.panel.load();
    const stamps = [...walk(headerOf(host.render()))].map(([node]) => node)
      .filter((node) => node.kids.some((kid) => typeof kid === 'string') && flatText(node) === 'Read at 14:02');
    assert.equal(stamps.length, 1, `${view.name}: the header holds one Read at stamp, found ${stamps.length}`);
    const [stamp] = stamps;
    assert.equal(lastCall(stamp, 'text_size'), 11, `${view.name}: the stamp is set at 11`);
    assert.equal(lastCall(stamp, 'text_color'), MOCKUP.graphite.dim, `${view.name}: the stamp reads in dim`);
    assert.deepEqual(called(stamp, 'font_family').at(-1), ['Fira Code'], `${view.name}: the stamp, its words included, is set in the monospace face`);
  }
});

// new behaviour
test("every view's header is a 48 high surface bar whose middle part sits between a left and a right part of equal basis", async () => {
  for (const view of HEADER_VIEWS) {
    const header = headerOf((await headerScene(view)).render());
    assert.equal(lastCall(header, 'bg'), 'surface', `${view.name}: the bar is on surface`);
    assert.equal(called(header, 'border_b').length, 1, `${view.name}: the bar has a bottom border`);
    assert.equal(lastCall(header, 'px'), 12, `${view.name}: the bar pads 12 across`);
    assert.equal(lastCall(header, 'gap'), 12, `${view.name}: the bar's parts are 12 apart`);
    const parts = partsOf(header);
    assert.equal(parts.length, 3, `${view.name}: the bar holds a left, a middle and a right part`);
    const [left, middle, right] = parts;
    assert.equal(called(left, 'flex_1').length, 1, `${view.name}: the left part grows from basis 0`);
    assert.equal(called(right, 'flex_1').length, 1, `${view.name}: the right part grows from basis 0, as the left does`);
    assert.equal(called(right, 'justify_end').length, 1, `${view.name}: the right part is justified to the end`);
    assert.equal(called(middle, 'flex_none').length, 1, `${view.name}: the middle part keeps its own size`);
    assert.equal(called(middle, 'flex_1').length, 0, `${view.name}: the middle part does not grow`);
  }
});

// new behaviour: every view's top bar draws four bordered icon buttons, the current one selected, and pills counting what
// waits and what runs. The sizes, roles and icons are the plan's Visual direction and the counts are worked by hand.
test('the view buttons are bordered, each with its icon, the current one selected, and carry the waiting and running counts as pills', async () => {
  const mockup = MOCKUP.graphite;
  const views = ['decisions', 'floor', 'board', 'settings'];
  const icons = ['mods/fabraik-queue/inbox.svg', 'mods/workspace-chrome/layers.svg', 'mods/workspace-chrome/panel-left.svg',
    'mods/workspace-chrome/settings.svg'];
  const buttonsOf = (tree) => views.map((view) => nodeWithId(tree, `fabraik-queue-view-tab-${view}`));
  const pillsIn = (button) => [...walk(button)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 18);
  const working = [1, 2, 3].map((n) => herdrAgent(`t${n}`, 'working', n));
  const scene = (agentList) => (host) => Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' }, agentList });
  for (const view of [...HEADER_VIEWS, { name: 'Settings', props: { view: 'settings' }, tab: 3 }]) {
    const tree = (await headerScene(view, scene([...working, herdrAgent('t4', 'blocked', 4)]))).render();
    const buttons = buttonsOf(tree);
    assert.deepEqual(tabsOf(tree), buttons, `${view.name}: each button is named for its view`);
    assert.ok(!strings(tree).some((text) => text.includes('Herdr Inbox')), `${view.name}: no Herdr Inbox text is drawn`);
    const row = [...walk(tree)].map(([node]) => node).find((node) => node.kids.includes(buttons[0]));
    assert.equal(lastCall(row, 'gap'), 3, `${view.name}: the buttons are 3 apart`);
    for (const [index, button] of buttons.entries()) {
      const what = `${view.name}: the ${views[index]} button`;
      assert.equal(lastCall(button, 'h'), 32, `${what} is 32 high`);
      assert.equal(lastCall(button, 'px'), 11, `${what} pads 11`);
      assert.equal(lastCall(button, 'rounded'), 6, `${what} is rounded 6`);
      assert.ok(called(button, 'border_1').length > 0, `${what} has a 1 px border`);
      assert.equal(lastCall(button, 'text_size'), 12.5, `${what} is set at 12.5`);
      assert.deepEqual(iconPaths(button), [icons[index]], `${what} draws its icon`);
      assert.equal(lastCall(nodesOf(button, 'svg')[0], 'size'), 14, `${what}: the icon is 14`);
      if (index === view.tab) {
        assert.equal(lastCall(button, 'bg'), mockup.selected, `${what} is current, on selected`);
        assert.equal(lastCall(button, 'border_color'), mockup.muted, `${what} is current, outlined in muted`);
        assert.equal(lastCall(button, 'text_color'), mockup.foreground, `${what} is current, in the foreground`);
        assert.ok(called(button, 'font_semibold').length > 0, `${what} is current, semibold`);
        assert.equal(button.click, null, `${what} is current and takes no press`);
        assert.equal(labelOf(button), `${VIEW_TABS[index]}, current view`, `${what} is named as current`);
      } else {
        assert.notEqual(lastCall(button, 'bg'), mockup.selected, `${what} is not selected`);
        assert.equal(lastCall(button, 'border_color'), mockup.muted, `${what} is outlined in muted`);
        assert.equal(lastCall(button, 'text_color'), mockup.muted, `${what} reads muted`);
        assert.ok(called(button, 'font_medium').length > 0, `${what} is medium`);
      }
    }
    assert.deepEqual(buttons.map((button) => pillsIn(button).map(flatText)), [['2'], ['3'], [], []],
      `${view.name}: Decisions counts what waits and Floor what runs, and Board and Settings draw no pill`);
    for (const [index, role] of [[0, 'blocked'], [1, 'working']]) {
      const [pill] = pillsIn(buttons[index]);
      const what = `${view.name}: the ${views[index]} pill`;
      assert.equal(lastCall(pill, 'min_w'), 18, `${what} is at least 18 wide`);
      assert.equal(lastCall(pill, 'px'), 6, `${what} pads 6`);
      assert.equal(lastCall(pill, 'rounded'), 9, `${what} is rounded 9`);
      assert.ok(setBelow(pill, 'text_size').some(([size]) => size === 11), `${what} is set at 11`);
      assert.ok(setBelow(pill, 'font_semibold').length > 0, `${what} is semibold`);
      assert.deepEqual(setBelow(pill, 'font_family').at(-1), ['Fira Code'], `${what} is monospace`);
      assert.equal(lastCall(pill, 'bg'), `${mockup[role]}29`, `${what} is tinted ${role}`);
      assert.deepEqual([...new Set(setBelow(pill, 'text_color').map(([colour]) => colour))], [MOCKUP_SHADES.graphite[role]],
        `${what} reads in ${role}'s shade`);
      if (role === 'blocked') {
        assert.ok(called(pill, 'border_1').length > 0, `${what} has an outline`);
        assert.equal(lastCall(pill, 'border_color'), `${mockup[role]}29`, `${what} is outlined in its tint`);
      }
    }
  }

  // A zero count and a count that cannot be made draw no pill.
  for (const [why, cache, agentList] of [
    ['nothing waits or runs', panelCache([]), []],
    ['neither count can be made', { ...panelCache([inRepository('a', 'merge', 1)]), problems: ['could not be read'] }, [...working, { address: 't4' }]],
  ]) {
    const host = await loadPanel(OK, { view: 'decisions' });
    scene(agentList)(host);
    host.setCache(cache);
    await host.panel.load();
    const buttons = buttonsOf(host.render());
    assert.deepEqual(buttons.map((button) => [iconPaths(button).length, flatText(button), pillsIn(button).length]),
      VIEW_TABS.map((name) => [1, name, 0]), `${why}: each button draws its icon and name and no pill`);
  }
});

// new behaviour: a count pill's tint is translucent, so what its figure is read against follows the button under it. WCAG 2.1
// success criterion 1.4.3 asks 4.5:1 of text this size.
test("a view button's count pill keeps 4.5:1 text contrast at rest, current and hovered, in every mockup theme", async () => {
  const hoverOf = (button) => called(button, 'hover').map(([declare]) => {
    const style = element('div');
    declare(style);
    return lastCall(style, 'bg');
  }).at(-1);
  const roles = { decisions: 'blocked', floor: 'working', settings: 'working' };
  const low = [];
  const measure = (tree, theme, shown, view) => {
    const button = nodeWithId(tree, `fabraik-queue-view-tab-${view}`);
    const what = `${theme}, ${shown} view, ${view} button`;
    const parents = new Map(walk(button));
    const pills = [...parents.keys()].filter((node) => lastCall(node, 'h') === 18);
    assert.equal(pills.length, 1, `${what}: its count pill is drawn`);
    const [pill] = pills;
    const shade = MOCKUP_SHADES[theme][roles[view]];
    assert.deepEqual([...new Set(setBelow(pill, 'text_color').map(([colour]) => colour))], [shade], `${what}: the pill reads in its role's shade`);
    const layers = [];
    for (let node = pill; node !== button; node = parents.get(node)) layers.unshift(lastCall(node, 'bg'));
    const states = view === shown ? [['current', lastCall(button, 'bg')]]
      : [['at rest', lastCall(headerOf(tree), 'bg')], ['hovered', hoverOf(button)]];
    for (const [state, from] of states) {
      assert.ok(from, `${what}, ${state}: its ground is drawn`);
      const ground = layers.filter(Boolean).reduce((under, colour) => over(colour, under), over(from, [0, 0, 0]));
      const ratio = contrast(over(shade, ground), ground);
      if (!(ratio >= 4.5)) low.push(`${what}, ${state}: ${ratio.toFixed(2)}`);
    }
  };

  const agentList = [herdrAgent('t1', 'working', 1), herdrAgent('t2', 'blocked', 2)];
  for (const [theme, scene] of [['graphite', GRAPHITE_SCENE], ['ink', presetScene('ink', '20')], ['paper', PAPER_SCENE]]) {
    for (const view of ['decisions', 'floor', 'settings']) {
      const tree = (await headerScene({ props: { view } }, (host) => Object.assign(host, scene, { agentList }))).render();
      measure(tree, theme, view, 'decisions');
      measure(tree, theme, view, 'floor');
    }
    // The Settings button draws its pill only in its own view, with a draft unsaved.
    const host = await settingsScene(seatRead());
    Object.assign(host, scene);
    await press(host, buttonsIn(host.render()).find((button) => labelOf(button) === 'Open settings for flowgauge'));
    await showRuntime(host, 'Claude Code');
    await openSeat(host, 'oracle');
    await press(host, control(host.render(), 'Medium'));
    measure(host.render(), theme, 'settings', 'settings');
  }
  assert.deepEqual(low, [], `each count pill reads at 4.5:1 or better:\n${low.join('\n')}`);
});

// new behaviour
test("the Board header names its project and draws its Coordinator state as a pill in its role, and a line with no state as muted words", async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  const withState = (state) => (host) => Object.assign(host, { spaceList: spaces, paneList: [herdrPane('p1', 's1-coordinator', state)],
    machineList: [{ name: null, layout: 'ready' }] });
  const board = HEADER_VIEWS[2];
  const pillsOf = (middle) => [...walk(middle)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 24 && lastCall(node, 'rounded') === 12);

  for (const [state, word, role] of [['blocked', 'waiting on you', 'blocked'], ['working', 'working', 'working'], ['done', 'done', 'done'],
    ['idle', 'idle', 'idle'], [null, 'starting', 'idle']]) {
    const host = await headerScene(board, (found) => { Object.assign(found, GRAPHITE_SCENE); withState(state)(found); });
    const pills = pillsOf(slimRowOf(host.render()));
    assert.equal(pills.length, 1, `${state}: one pill is drawn, found ${pills.length}`);
    const [pill] = pills;
    assert.ok(flatText(pill).includes(word), `${state}: the pill says ${word}: ${flatText(pill)}`);
    assert.equal(lastCall(pill, 'px'), 9, `${state}: the pill pads 9`);
    assert.equal(lastCall(pill, 'bg'), `${MOCKUP.graphite[role]}29`, `${state}: the pill is tinted ${role}`);
    assert.equal(lastCall(pill, 'border_color'), `${MOCKUP.graphite[role]}29`, `${state}: the pill is outlined in its tint`);
    assert.deepEqual([...new Set(setBelow(pill, 'text_color').map(([colour]) => colour))], [MOCKUP_SHADES.graphite[role]],
      `${state}: the pill reads in ${role}'s shade`);
    assert.ok([...walk(pill)].some(([node]) => lastCall(node, 'size') === 6 && lastCall(node, 'bg') === MOCKUP.graphite[role]),
      `${state}: the pill leads with a 6 dot in ${role}`);
    assert.ok(setBelow(pill, 'text_size').some(([size]) => size === 10.5), `${state}: the pill text is 10.5`);
    assert.ok(setBelow(pill, 'font_semibold').length > 0, `${state}: the pill text is semibold`);
  }

  // new behaviour: the project and its Coordinator stand in a slim row under the top bar.
  const rowOf = async (apply) => slimRowOf((await headerScene(board, apply)).render());
  const working = await rowOf(withState('working'));
  assert.equal(lastCall(working, 'h'), 51, 'the row is 51 high');
  assert.deepEqual([lastCall(working, 'px'), lastCall(working, 'gap')], [12, 8], 'the row pads 12 across and sets its parts 8 apart');
  assert.equal(lastCall(working, 'bg'), 'surface', 'the row is on surface');
  assert.equal(called(working, 'border_b').length, 1, 'the row has a bottom border');
  assert.equal(lastCall(working, 'border_color'), 'border', 'the row is bordered in border');
  const dropdown = projectTrigger(working);
  assert.equal(flatText(dropdown), 'a (1)', 'the dropdown names the project and what waits there');
  assert.deepEqual([lastCall(dropdown, 'h'), lastCall(dropdown, 'rounded'), lastCall(dropdown, 'text_size'), lastCall(dropdown, 'bg'),
    lastCall(dropdown, 'border_color')], [30, 6, 12, 'raised', 'muted'], 'the dropdown is 30 high, rounded 6, at 12, raised and outlined in muted');
  assert.equal(called(dropdown, 'font_medium').length, 1, 'the dropdown is medium');
  assert.ok(!strings(working).includes('|'), 'no bar follows the dropdown');

  const none = await rowOf((found) => Object.assign(found, { spaceList: [], paneList: [], machineList: [{ name: null, layout: 'ready' }] }));
  assert.deepEqual(pillsOf(none), [], 'a line with no state draws no pill');
  assert.equal(colourOf(none, 'No Herdr space for this project'), 'muted', 'a line with no state is muted words');
});

// new behaviour: card #414 claim 5.1
test("the Board's Coordinator control opens the saved default, its notes and the runtimes to open once", async () => {
  const tab = herdrTab('s1-coordinator', 'Coordinator');
  // Project `a`'s Board, its Coordinator tab holding an agent in `status`, or with no Herdr space where none is given.
  const scene = async (coordinator = COORDINATOR_RULES.coordinator, /** @type {string | undefined} */ status = undefined) => {
    const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [], { ...COORDINATOR_RULES, coordinator })] });
    if (status !== undefined) Object.assign(host, { spaceList: [herdrSpace('s1', '/repos/a', [tab])], paneList: [herdrPane('p1', tab.id, status)],
      machineList: [{ name: null, layout: 'ready' }] });
    return host;
  };
  const controlsOf = (tree) => buttonsIn(tree).filter((button) => labelOf(button)?.startsWith('Coordinator controls'));
  // The runtimes to open once; Open coordinator, which goes to the one that runs, is not one of them.
  const openers = (tree) => buttonsIn(tree).filter((button) => controlName(button)?.startsWith('Open ') && controlName(button) !== 'Open coordinator');
  const goesTo = (tree) => buttonsIn(tree).filter((button) => nameOf(button) === 'Open coordinator');
  const chevron = (direction) => [`mods/workspace-chrome/chevron-${direction}.svg`];
  const assertClosed = (tree, why) => {
    assert.deepEqual(controlsOf(tree).map(labelOf), ['Coordinator controls, closed'], `${why}: the Board draws its Coordinator control, closed`);
    assert.deepEqual(iconPaths(controlsOf(tree)[0]), chevron('right'), `${why}: its chevron points right`);
    assert.deepEqual(openers(tree), [], `${why}: no runtime to open`);
    for (const line of ['Saved default: Claude Code', 'Choose for this session', 'Project settings']) assert.ok(!strings(tree).includes(line), `${why}: no ${line}`);
  };

  const host = await scene();
  let tree = host.render();
  assertClosed(tree, 'at first');
  const [toggle] = controlsOf(tree);
  assert.ok([lastCall(toggle, 'h'), lastCall(toggle, 'min_h')].includes(24), 'the control is 24 high');
  assert.equal(lastCall(toggle, 'rounded'), 5, 'its radius is 5');
  assert.equal(lastCall(toggle, 'border_color'), 'muted', 'it is outlined in muted');
  assert.deepEqual(goesTo(tree), [], 'no Coordinator runs, so there is no Open coordinator');
  assert.ok([...walk(slimRowOf(tree))].some(([node]) => node === toggle), 'it stands in the Board header');
  const pills = [...walk(slimRowOf(tree))].map(([node]) => node).filter((node) => lastCall(node, 'h') === 24 && lastCall(node, 'rounded') === 12);
  assert.ok(pills.every((pill) => !buttonsIn(pill).includes(toggle)), 'it is outside the Coordinator pill');

  await openCoordinatorControls(host);
  tree = host.render();
  assert.deepEqual(controlsOf(tree).map(labelOf), ['Coordinator controls, open'], 'the control reports its state');
  assert.deepEqual(iconPaths(controlsOf(tree)[0]), chevron('down'), 'its chevron points down');
  assertInOrder(strings(tree), ['Saved default: Claude Code', 'Project settings', 'Choose for this session', 'Open Claude Code once', 'Open Codex once'],
    'the saved default, Project settings, then the runtimes to open once');
  assert.ok(!strings(slimRowOf(tree)).includes('Choose for this session'), 'the controls stand in a row of their own under the header');
  assert.equal(colourOf(tree, 'Saved default: Claude Code'), 'muted');
  assert.deepEqual(openers(tree).map(isDisabled), [false, false], 'both runtimes can be opened');
  assert.deepEqual(pathTo(tree, 'No Herdr space for this project').filter((node) => called(node, 'truncate').length > 0), [],
    'the Coordinator line is drawn whole');
  assert.deepEqual(ran(host), [], 'opening the controls runs nothing');
  await host.click(named(tree, 'Open Claude Code once'));
  assert.deepEqual(ran(host), [queueCall('open-coordinator', '/repos/a', 'claude')]);
  assert.ok(strings(host.render()).includes('Requested Claude Code for this session.'));
  await host.click(controlsOf(host.render())[0]);
  assertClosed(host.render(), 'pressed again');

  const fallback = await openCoordinatorControls(await scene({ runtime: 'codex', installed: ['claude'] }));
  assertInOrder(strings(fallback.render()), ['Saved default: Codex', 'The saved default is unavailable because it is not installed.', 'Project settings'],
    'a saved default that is not installed says so');
  assert.deepEqual(openers(fallback.render()).map(controlName), ['Open Claude Code once']);

  for (const [status, line] of [['blocked', 'Coordinator waiting on you'], ['working', 'Coordinator working']]) {
    const live = await scene(COORDINATOR_RULES.coordinator, status);
    const closed = live.render();
    assert.ok(strings(closed).includes(line), `${status}: with the controls closed the header still says ${line}`);
    assert.deepEqual(pathTo(closed, line).filter((node) => called(node, 'truncate').length > 0), [], `${status}: the Coordinator line is drawn whole`);
    await openCoordinatorControls(live);
    const open = live.render();
    assert.ok(strings(open).includes('Coordinator is already open.'), `${status}: ${strings(open).join(' | ')}`);
    assert.deepEqual(openers(open).map(isDisabled), [true, true], `${status}: neither runtime can be opened`);
    for (const button of openers(open)) await live.click(button);
    assert.deepEqual(ran(live), [], `${status}: a press runs nothing`);
    const [go, ...rest] = goesTo(slimRowOf(live.render()));
    assert.ok(go && rest.length === 0, `${status}: the header offers Open coordinator once`);
    assert.deepEqual([lastCall(go, 'h'), lastCall(go, 'border_color')], [24, 'muted'], `${status}: it is 24 high, outlined in muted`);
    await live.click(go);
    assert.deepEqual(live.runs, [['space.select', { id: 's1' }], ['tab.select', { id: tab.id }], ['pane.focus', { terminal: 'term-p1' }]],
      `${status}: it goes to that Coordinator`);
  }
});

// new behaviour: card #414 claim 5.3
test("the Board's Coordinator controls take no press while a card's sheet is open", async () => {
  const host = await openCoordinatorControls(await boardScene('/repos/a',
    { ...panelCache([]), boards: [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1)], COORDINATOR_RULES)] }));
  const names = ['Open Claude Code once', 'Open Codex once', 'Coordinator controls, open', 'Project settings for a'];
  const assertLive = (tree, when) => {
    for (const name of names) {
      const button = named(tree, name);
      assert.ok(button.click !== null && !isDisabled(button), `${name} takes a press ${when}`);
      assert.notEqual(lastCall(button, 'tab_stop'), false, `${name} holds a Tab stop ${when}`);
    }
  };
  const before = host.render();
  assertLive(before, 'before the sheet opens');
  const kept = named(before, 'Open Claude Code once');

  await host.click(titleOf(host.render(), 2));
  const tree = host.render();
  assert.equal(labelOf(nodeWithId(tree, SHEET_ID)), 'a card #2', "card 2's sheet is open");
  for (const name of names) {
    const button = named(tree, name);
    assert.equal(button.click, null, `${name} takes no press while the sheet is open`);
    assert.equal(lastCall(button, 'tab_stop'), false, `${name} is no tab stop while the sheet is open`);
  }
  const pressing = host.click(kept);
  assert.ok(!strings(host.render()).includes('Opening…'), 'a press already in flight shows no Opening… line');
  await pressing;
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'open-coordinator'), [], 'a press already in flight starts no Coordinator');

  await host.press('escape');
  const closed = host.render();
  assert.equal(nodeWithId(closed, SHEET_ID), undefined, 'the sheet is closed');
  assertLive(closed, 'once the sheet has closed');
});

// new behaviour: card #414 claim 5.2
test('Project settings opens from the Board for a standalone, an enrolled and an unreadable project, and Close and Esc return to that Board', async () => {
  const ENROLLED = 'this project is enrolled in a Home, which runs its coordinator';
  const cache = { ...panelCache([inRepository('d', 'merge', 7)]), boards: [
    boardOf('a', [], COORDINATOR_RULES),
    boardOf('b', [], { moves: true, places: true, coordinator: { unread: ENROLLED } }),
    boardOf('c', [], { unreadable: 'the board could not be read' }),
  ] };
  const shortcutsIn = (tree) => buttonsIn(tree).filter((button) => labelOf(button)?.startsWith('Project settings for'));
  // Project `d` has a waiting card and no board entry.
  for (const folder of ['a', 'b', 'c', 'd']) {
    const host = await boardScene(`/repos/${folder}`, cache);
    assert.deepEqual(shortcutsIn(host.render()), [], `${folder}: the closed controls draw no Project settings`);
    await openCoordinatorControls(host);
    const tree = host.render();
    const shown = strings(tree);
    const found = shortcutsIn(tree);
    assert.deepEqual(found.map(labelOf), [`Project settings for ${folder}`], `${folder}: one Project settings`);
    assert.equal(nameOf(found[0]), 'Project settings', `${folder}: the button reads Project settings`);
    assert.equal(lastCall(found[0], 'border_color'), 'muted', `${folder}: Project settings is outlined in muted`);
    if (folder !== 'a') {
      assert.deepEqual(buttonsIn(tree).map(controlName).filter((name) => name?.startsWith('Open ')), [], `${folder}: no runtime to open`);
      assert.ok(!shown.includes('Choose for this session'), `${folder}: no choice for this session`);
    }
    if (folder === 'b') assertInOrder(shown, [`Saved default unavailable: ${ENROLLED}`, 'Project settings'], 'an enrolled project says its saved default is unavailable');
    if (folder === 'c' || folder === 'd') assert.ok(!shown.some((line) => line.startsWith('Saved default')), `${folder}: no saved default`);
    if (folder === 'c') assert.ok(shown.includes('Board unreadable: the board could not be read'), shown.join(' | '));
    if (folder === 'd') {
      assert.ok(shown.includes('No board read for this project'), shown.join(' | '));
      assert.ok(!shown.includes('Coordinator state not in this read'), shown.join(' | '));
      assert.deepEqual([...walk(slimRowOf(tree))].map(([node]) => node).filter((node) => lastCall(node, 'h') === 24 && lastCall(node, 'rounded') === 12), [],
        'a project with no board entry draws no pill');
    }
    await host.click(found[0]);
    assert.deepEqual(host.overlays, [viewSpec('settings', `/repos/${folder}`, { from: 'board' })], `${folder}: Settings opens scoped to it, from the Board`);
  }

  const FROM_BOARD = { view: 'settings', repository: FLOWGAUGE, from: 'board', overlay: 'overlay-3' };
  const closeOf = (host) => nodeWithId(host.render(), 'fabraik-queue-view-close');
  const returned = (host, why) => {
    assert.deepEqual(host.overlays, [viewSpec('board', FLOWGAUGE, { controls: true })], `${why}: that project's Board opens with its Coordinator controls open`);
    assert.deepEqual(host.closedOverlays, [], `${why}: nothing is closed, since the one keyed overlay is replaced in place`);
  };
  const stays = (host, why) => {
    assert.deepEqual(host.overlays, [], `${why}: opens nothing`);
    assert.deepEqual(host.closedOverlays, [], `${why}: closes nothing`);
  };

  const closing = await settingsScene(seatRead(), undefined, undefined, FROM_BOARD);
  assert.equal(labelOf(closeOf(closing)), 'Close settings and return to the Board', 'Close names where it returns');
  assert.equal(tooltipOf(closeOf(closing)), 'Back to the Board (Esc)', 'and its tooltip says so');
  await press(closing, control(closing.render(), 'This machine'));
  await closing.click(closeOf(closing));
  returned(closing, 'Close after another scope is picked');

  const escaping = await settingsScene(seatRead(), undefined, undefined, FROM_BOARD);
  await escaping.press('escape');
  returned(escaping, 'Esc');

  const seated = await settingsScene(seatRead(), undefined, undefined, FROM_BOARD);
  await showRuntime(seated, 'Claude Code');
  await openSeat(seated, 'oracle');
  assert.equal(collapsesIn(seated.render()).length, 1, 'oracle is open');
  await seated.press('escape');
  assert.deepEqual(collapsesIn(seated.render()), [], 'Esc with a seat open collapses it');
  stays(seated, 'Esc with a seat open');
  await seated.press('escape');
  returned(seated, 'the next Esc');

  const editing = await choiceScene(() => choiceRead(ADD_MAIN), {}, FROM_BOARD);
  await openEditor(editing);
  assert.equal(optionsOf(editing.render(), 'Herdr').length, 2, 'the add-ons editor is open');
  await editing.press('escape');
  assert.deepEqual(optionsOf(editing.render(), 'Herdr'), [], 'Esc with the editor open closes it');
  stays(editing, 'Esc with the editor open');
  await editing.press('escape');
  returned(editing, 'the next Esc');

  for (const [how, leave] of /** @type {[string, (host: PanelHost) => Promise<void>][]} */ ([['Close', (host) => host.click(closeOf(host))], ['Esc', (host) => host.press('escape')]])) {
    const elsewhere = await settingsScene(seatRead(), undefined, undefined, { view: 'settings', repository: FLOWGAUGE, overlay: 'overlay-3' });
    assert.equal(labelOf(closeOf(elsewhere)), 'Close overlay', `${how}: opened elsewhere, Close keeps its name`);
    assert.equal(tooltipOf(closeOf(elsewhere)), 'Close (Esc)', `${how}: and its tooltip`);
    await leave(elsewhere);
    assert.deepEqual(elsewhere.closedOverlays, ['overlay-3'], `${how}: opened elsewhere, it closes the overlay`);
    assert.deepEqual(elsewhere.overlays, [], `${how}: and opens nothing`);
  }

  const boardOpened = async (folder, props) => {
    const host = await loadPanel(OK, { view: 'board', repository: `/repos/${folder}`, overlay: 'overlay-4', ...props }, { lifecycle: true });
    host.setCache(cache);
    await host.started();
    return host;
  };
  const toggleIn = (tree) => buttonsIn(tree).map(labelOf).filter((name) => name?.startsWith('Coordinator controls'));
  // Project `a` has a board entry and project `d` has none.
  for (const folder of ['a', 'd']) {
    const back = await boardOpened(folder, { controls: true });
    const tree = back.render();
    assert.deepEqual(toggleIn(tree), ['Coordinator controls, open'], `${folder}: the Board returned to starts with its controls open`);
    const [shortcut] = shortcutsIn(tree);
    assert.ok(shortcut, `${folder}: the open controls draw Project settings`);
    assert.ok(trackedFocused(shortcut), `${folder}: Project settings holds the keyboard`);

    const plain = await boardOpened(folder, {});
    assert.deepEqual(toggleIn(plain.render()), ['Coordinator controls, closed'], `${folder}: a Board opened any other way starts closed`);
    assert.deepEqual(shortcutsIn(plain.render()), [], `${folder}: and draws no Project settings`);
    assert.ok(plain.panel.focusHandle.is_focused(), `${folder}: and the view holds the keyboard`);
  }
});

// new behaviour
test("a view's Refresh is the refresh icon named Refresh, 26 square, and the panel's icon files include it", async () => {
  for (const view of HEADER_VIEWS) {
    const refresh = nodeWithId((await headerScene(view)).render(), 'fabraik-queue-view-refresh');
    assert.ok(refresh, `${view.name}: Refresh is drawn`);
    assert.equal(controlName(refresh), 'Refresh', `${view.name}: the control is named Refresh`);
    assert.equal(nameOf(refresh), '', `${view.name}: Refresh shows no word`);
    assert.deepEqual(iconPaths(refresh), ['mods/fabraik-queue/refresh.svg'], `${view.name}: Refresh is the refresh icon`);
    assert.equal(lastCall(nodesOf(refresh, 'svg')[0], 'size'), 14, `${view.name}: the icon is 14`);
    assert.ok(squared(refresh, 26), `${view.name}: Refresh is 26 square`);
    assert.equal(lastCall(refresh, 'rounded'), 5, `${view.name}: Refresh is rounded 5`);
  }
  const icon = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/refresh.svg', import.meta.url));
  assert.ok(existsSync(icon), "the panel's icon folder holds refresh.svg");
  assert.ok(readFileSync(icon, 'utf8').includes('M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5'), 'refresh.svg draws the mockup refresh path');
});

test('a release away from a column that takes the card, Esc from the press on, or a press after a release the Board never saw ends the drag with no move', async () => {
  for (const [why, end, drop] of /** @type {[string, (drag: ReturnType<typeof dragOn>, host: PanelHost) => unknown, boolean][]} */ ([
    ['a release outside every column', async (drag) => { drag.move(OUTSIDE); await drag.release(OUTSIDE); }, false],
    ['Esc', (_drag, host) => host.press('escape'), true],
    ['a press elsewhere on the Board', (drag) => drag.press(null, IN_READY), true],
    ['a press outside the Board', (drag) => drag.pressOutside(PAST_BOARD), true],
  ])) {
    const host = await boardScene('/repos/a', moveCache());
    const drag = dragOn(host);
    drag.press(1, centreOf(1));
    drag.move(IN_READY);
    assert.deepEqual(marked(drag.tree).outlined, ['ready'], `${why}: card 1 over Ready is taken first`);
    await end(drag, host);
    if (drop) {
      await drag.release(IN_READY);
    } else {
      drag.move(IN_READY);
      assert.deepEqual(marked(drag.tree), NO_MARKS, `${why}: over Ready afterwards nothing is marked`);
    }
    assert.deepEqual(ran(host), [], `${why}: no move runs`);
  }

  const host = await boardScene('/repos/a', moveCache());
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  assert.ok(drag.asked, "the press asks for a redraw, which draws the Board's Esc");
  assert.ok(trackedFocused(drag.tree), 'the press gives the keyboard to the Board');
  drag.move(IN_BACKLOG);
  await host.press('escape');
  drag.move(IN_READY);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'Esc before any target: over Ready afterwards nothing is marked');
  await drag.release(IN_READY);
  assert.deepEqual(ran(host), [], 'Esc before any target: the drop on Ready runs no move');
});

test('only a card with a move control that is on drags', async () => {
  const draggable = (tree) => boardCardsIn(tree)
    .filter((node) => called(node, 'cursor_grab').length > 0 && called(node, 'on_mouse_down').length > 0).map(cardNumber).sort((a, b) => a - b);
  const drawn = async (cards, fields) => (await boardScene('/repos/a', moveCache(cards, fields))).render();
  const unread = MOVE_CARDS.map((card) => (card.card === 4 ? { ...card, unread: 'its details were not read' } : card));
  for (const [why, tree, cards] of [
    ['a GitHub board', await drawn(MOVE_CARDS), [1, 4, 6]],
    ['an order not read', await drawn(MOVE_CARDS, { orderUnread: 'the order file was not readable' }), [4, 6]],
    ['card 4 not read', await drawn(unread), [1, 6]],
  ]) assert.deepEqual(draggable(tree), cards, `${why}: the cards that drag`);

  const sheet = await boardScene('/repos/a', moveCache());
  await sheet.click(titleOf(sheet.render(), 4));
  assert.deepEqual(draggable(sheet.render()), [], 'no card drags while the side sheet is open');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const running = await boardScene('/repos/a', moveCache(), async () => {
    if (lastCommand(running) === 'move') await gate;
    return OK;
  });
  const pressing = pressMove(running, 'Move card 1 to Ready');
  assert.deepEqual(draggable(running.render()), [], 'no card drags while a move runs');
  release();
  await pressing;
});

test("a press on a card's move button or Show me first switch stops there, starts no drag and ends one in progress", async () => {
  const host = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  const press = (node) => handlerOf(node, 'on_mouse_down')({ button: 'left', click_count: 1, position: centreOf(4) }, host.cx);
  const tree = host.render();
  const controls = [['move button', named(tree, 'Move card 4 back to Backlog')], ['Show me first switch', switchOf(tree, 4)]];
  for (const [what, control] of controls) {
    const before = host.stopped;
    press(control);
    assert.equal(host.stopped, before + 1, `a press on the ${what} stops there`);
    const drag = dragOn(host);
    drag.move(IN_BACKLOG);
    assert.deepEqual(marked(host.render()), NO_MARKS, `a press on the ${what} holds no drag`);
  }

  const drag = dragOn(host);
  drag.press(4, centreOf(4));
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree).outlined, ['backlog'], "card 4's own press holds a drag over Backlog");
  press(controls[0][1]);
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(host.render()), NO_MARKS, "a press on a card's move button ends the drag in progress");
  assert.deepEqual(ran(host), [], 'no move runs');
});

test('on a board whose reader predates places a Ready card drags only to Backlog', async () => {
  const host = await boardScene('/repos/a', moveCache(MOVE_CARDS, { places: undefined }));
  const drag = dragOn(host);
  drag.press(6, centreOf(6));
  drag.move(topHalf(4));
  assert.deepEqual(marked(drag.tree), NO_MARKS, "card 6 over card 4's top half marks nothing");
  await drag.release(topHalf(4));
  assert.deepEqual(ran(host), [], 'a drop within Ready to build runs nothing');
  drag.press(6, centreOf(6));
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree).outlined, ['backlog'], 'card 6 over Backlog is outlined');
});

// Show me first: the switch a GitHub board's Ready to build and In progress cards, and their Board sheets, carry. The
// expected lines, names, ids, commands and states are written by hand from the plan's S3 section, its S4 pattern bullet
// and its Visual direction, never read off the panel: the switch draws the marker its read gives, a press writes the
// opposite state, and an unread marker is a line in its place, never a switch drawn off.
const SHOW_FIRST_OLD_READER = "Show me first not offered: this project's queue reader predates it";
const SHOW_FIRST_QUEUED = 'If its merge is already queued, Show me first does not stop it: use Disable auto-merge on its pull request';
const TURNED_ON = 'Show me first turned on; the board confirms on its next read';
const SHOW_FIRST_NOT_READ = 'Show me first not read: its labels are not text';

const SWITCH_CARDS = [4, 6, 7, 8];
const SHOW_MOVES = ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
// SHOW_CARDS with one card's marker replaced; undefined leaves the field out of the cache, as a reader that predates it does.
const markedAs = (number, showFirst) => SHOW_CARDS.map((card) => (card.card === number ? { ...card, showFirst } : card));

const checkedOf = (toggle) => called(toggle, 'pressed').at(-1)?.[0];
// A switch's words, its parts joined: "Show me first" or "Working"; its state is in its name and its pressed state.
const switchText = (toggle) => strings(toggle).join(' ').replace(/\s+/g, ' ').trim();
const drawOrder = (tree, node) => [...walk(tree)].findIndex(([found]) => found === node);
const showFirstCalls = (host) => ran(host).filter(({ args }) => args[1] === 'show-first');

// Presses a drawn switch as the kit does, handing its change handler the opposite of the state it draws, unless it is
// off, and settles what the press started, the refresh after it included.
function pressSwitch(host, toggle) {
  const change = called(toggle, 'on_change').at(-1)?.[0];
  return host.task((cx) => { if (!isDisabled(toggle)) change(!checkedOf(toggle), cx); });
}

test('ANTI-REGRESSION: a Board card shows Show me first as its read holds it, says when its marker was not read and never draws that as off', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false], [8, true], [7, false]]) {
    const toggle = switchOf(tree, card);
    const word = on ? 'on' : 'off';
    assert.equal(checkedOf(toggle), on, `card ${card}'s switch is ${word}, as its read gives`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch shows its words`);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${word}`, `card ${card}'s switch is named for its card and state`);
    assert.ok(!isDisabled(toggle), `card ${card}'s switch is on while nothing runs`);
    const [, row] = [...walk(boardCardOf(tree, card))].find(([node]) => node === toggle);
    assert.equal(row.kids.at(-1), toggle, `card ${card}'s switch is last in its control row`);
    assert.ok(called(row, 'flex_wrap').length > 0 && called(row, 'gap').at(-1)?.[0] === 6, `card ${card}'s control row wraps with a gap of 6`);
  }
  const [, row6] = [...walk(boardCardOf(tree, 6))].find(([node]) => node === switchOf(tree, 6));
  assert.deepEqual(buttonsIn(row6).map(accessibleName), [], "card 6's switch row holds no button");
  const moves6 = holderOf(boardCardOf(tree, 6), named(boardCardOf(tree, 6), 'Move card 6 back to Backlog'), "card 6's move to Backlog");
  assert.ok(drawOrder(tree, moves6) < drawOrder(tree, row6), "card 6's moves are drawn in a row before its switch row");
  assert.deepEqual(switchesIn(tree).map(labelOf).sort(), SWITCH_CARDS.map((card) => `Show me first for card ${card}, ${[4, 8].includes(card) ? 'on' : 'off'}`),
    'only the Ready to build and In progress cards whose marker was read carry a switch: none on Backlog, the proposal or card 5');

  const unread = boardCardOf(tree, 5);
  assert.ok(strings(unread).includes(SHOW_FIRST_NOT_READ), `card 5 says its marker was not read: ${strings(unread).join(' | ')}`);
  assert.equal(colourOf(unread, SHOW_FIRST_NOT_READ), 'foreground', 'the not-read line is a problem line');
  assert.equal(sizeOf(unread, SHOW_FIRST_NOT_READ), 12, 'the not-read line is 12');
  assert.ok(!strings(unread).some((text) => /^(on|off)$/.test(text.trim()) || text.includes('Show me first:')), 'card 5 draws no state, never off');
  assert.equal(strings(tree).filter((text) => text.startsWith('Show me first not read')).length, 1, 'only card 5 says its marker was not read');

  const merging = boardCardOf(tree, 7);
  const queuedNotes = (node) => [...walk(node)].map(([found]) => found)
    .filter((found) => called(found, 'border_1').length > 0 && textOf(found).replace(/\s+/g, ' ').trim() === SHOW_FIRST_QUEUED);
  const [queued] = queuedNotes(merging);
  assert.ok(queued, 'the In review card draws the queued-merge note, its text whole across its nodes');
  assert.equal(lastCall(queued, 'text_color'), 'muted', 'the In review note is muted');
  assert.equal(lastCall(queued, 'text_size'), 11, 'the In review note is 11');
  assert.ok(![...walk(merging)].some(([found]) => called(found, 'border_t').length > 0 && [...walk(found)].some(([kid]) => kid === queued)),
    'the In review note is in the card body, not its footer');
  assert.equal(queuedNotes(tree).length, 1, 'only the In review card says a queued merge is not stopped');
  for (const line of [OLD_READER, SHOW_FIRST_OLD_READER]) assert.ok(!strings(tree).includes(line), `a board whose cards all carry their marker draws no "${line}"`);

  for (const [why, cards, fields, line, switches] of /** @type {[string, object[], object, string, number[]][]} */ ([
    ['a reader that predates moves', SHOW_CARDS, { moves: undefined }, OLD_READER, []],
    ['a reader that predates Show me first on one card', markedAs(4, undefined), {}, SHOW_FIRST_OLD_READER, [6, 7, 8]],
  ])) {
    const notes = (await boardScene('/repos/a', moveCache(cards, fields))).render();
    assert.ok(strings(notes).includes(line), `${why}: ${line} is drawn: ${strings(notes).join(' | ')}`);
    assert.equal(colourOf(notes, line), 'muted', `${why}: the line is muted`);
    for (const other of [OLD_READER, SHOW_FIRST_OLD_READER].filter((text) => text !== line)) {
      assert.ok(!strings(notes).includes(other), `${why}: no "${other}"`);
    }
    assert.deepEqual(switchesIn(notes).map(labelOf).sort(), switches.map((card) => `Show me first for card ${card}, ${card === 6 || card === 7 ? 'off' : 'on'}`), `${why}: the switches drawn`);
  }

  for (const showFirst of ['on', null, { unread: 3 }, { unread: 'x', more: true }]) {
    const malformed = (await boardScene('/repos/a', moveCache(markedAs(4, showFirst)))).render();
    assert.ok(strings(malformed).includes(UNREADABLE_ENTRY), `a marker of ${JSON.stringify(showFirst)} makes the board unreadable: ${strings(malformed).join(' | ')}`);
    assert.deepEqual(boardColumns(malformed), [], `a marker of ${JSON.stringify(showFirst)}: no column is drawn`);
  }
});

// The element that holds `node` in `tree`, which must be drawn there.
function holderOf(tree, node, what) {
  const found = [...walk(tree)].find(([kid]) => kid === node);
  assert.ok(found?.[1], `${what} is drawn inside the tree`);
  return found[1];
}

// new behaviour: a Board card's moves sit on a popover footer, Move to Ready outlined with its words and an arrow, Back to
// Backlog and Move up ghost words, "Backlog" and "Move up", with a Ready card's switch on its own row below. The expected
// roles, sizes and words are written by hand from card #415's Visual direction; the names and tooltips are the existing
// `cardMoves` ones.
test("a Board card's move controls sit on its popover footer, Move to Ready outlined with its words, Back to Backlog and Move up ghost words, each named and tooltipped", async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  // Card 1 in Backlog, then cards 4 and 6 ranked 1 and 2 in Ready, each Ready card with its switch below its moves.
  for (const { card, moves, toggle } of [{ card: 1, moves: [['Move card 1 to Ready', 'Move to Ready']], toggle: false },
    { card: 4, moves: [['Move card 4 back to Backlog', 'Back to Backlog']], toggle: true },
    { card: 6, moves: [['Move card 6 back to Backlog', 'Back to Backlog'], ['Move card 6 up to place 1', 'Move up']], toggle: true }]) {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    const buttons = moves.map(([name]) => named(node, name));
    const row = holderOf(node, buttons[0], `card ${card}'s first move`);
    assert.deepEqual(row.kids, buttons, `card ${card}'s control row holds its moves in order`);
    const footer = holderOf(node, row, `card ${card}'s control row`);
    if (toggle) {
      const below = footer.kids.findIndex((kid) => typeof kid !== 'string' && [...walk(kid)].some(([found]) => found === switchOf(tree, card)));
      assert.ok(below > footer.kids.indexOf(row), `card ${card}'s switch has its own row below its moves`);
    }
    assert.equal(footer.kind, 'v_flex', `card ${card}'s control row sits in a column footer`);
    assert.equal(lastCall(footer, 'bg'), 'popover', `card ${card}'s footer is on popover`);
    assert.deepEqual(called(footer, 'border_t').at(-1), [1], `card ${card}'s footer has a 1 high top border`);
    assert.equal(lastCall(footer, 'border_color'), 'border', `card ${card}'s footer border is in border`);

    for (const [index, [name, label]] of moves.entries()) {
      const button = buttons[index];
      assert.equal(labelOf(button), name, `${name}: named for its card and move`);
      assert.equal(tooltipOf(button), label, `${name}: tooltipped ${label}`);
      assert.deepEqual(nodesOf(button, 'svg'), [], `${name}: draws no icon`);
      if (label === 'Move to Ready') {
        assert.equal(lastCall(button, 'border_color'), 'muted', `${name}: outlined in muted`);
        assert.deepEqual(strings(button).map((text) => text.trim()), ['Move to Ready →'], `${name}: holds its words and arrow`);
      } else {
        const word = label === 'Back to Backlog' ? 'Backlog' : 'Move up';
        assert.equal(lastCall(button, 'border_color'), 'foreground00', `${name}: a ghost control, its outline clear at rest`);
        assert.deepEqual(strings(button), [word], `${name}: reads ${word}`);
        assert.equal(sizeOf(button, word), 11.5, `${name}: the word is 11.5`);
        assert.equal(lastCall(button, 'h'), 24, `${name}: 24 high`);
      }
    }
  }
});

// new behaviour: the mockup's footer (.btn-sec "Move to Ready →"; ghost "Backlog" and "Move up" above the switch). Herdr's own
// role names stand for the mockup's colours: the outlined button is outlined in `muted`, a ghost one is clear at rest.
test("a Backlog card's footer holds the outlined Move to Ready, and a rank-two Ready card's holds Back to Backlog then Move up before its switch", async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  const ready = named(boardCardOf(tree, 1), 'Move card 1 to Ready');
  assert.equal(lastCall(ready, 'border_color'), 'muted', 'Move to Ready is outlined in muted');
  assert.ok(!called(ready, 'bg').some(([role]) => role === 'solid'), 'Move to Ready is not solid');
  assert.deepEqual(nodesOf(ready, 'svg'), [], 'Move to Ready draws no icon');
  assert.deepEqual(strings(ready).map((text) => text.trim()).filter(Boolean), ['Move to Ready →'], 'Move to Ready reads with its arrow');

  const node = boardCardOf(tree, 6);
  const up = named(node, 'Move card 6 up to place 1');
  const back = named(node, 'Move card 6 back to Backlog');
  assert.equal(lastCall(up, 'border_color'), 'foreground00', 'Move up is a ghost control');
  assert.equal(lastCall(back, 'border_color'), 'foreground00', 'Back to Backlog is a ghost control');
  assert.deepEqual(strings(up).map((text) => text.trim()), ['Move up'], 'Move up reads its words');
  assert.deepEqual([strings(back).map((text) => text.trim()), nodesOf(back, 'svg')], [['Backlog'], []], 'Back to Backlog reads Backlog, no icon');
  assert.deepEqual(holderOf(node, back, 'its first move').kids, [back, up], 'the row holds Back to Backlog, then Move up');
  assert.ok(drawOrder(tree, up) < drawOrder(tree, switchOf(tree, 6)), 'the switch follows the moves');
});

// new behaviour: the mockup's switch shows only "Show me first"; its state is the accessible name's ", on|off" and its pressed state.
test('the Show me first switch shows only its words, and its name and pressed state say on or off', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false]]) {
    const toggle = switchOf(tree, card);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch shows only its words`);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${on ? 'on' : 'off'}`, `card ${card}'s switch is named with its state`);
    assert.equal(checkedOf(toggle), on, `card ${card}'s switch is ${on ? 'pressed' : 'not pressed'}`);
  }
});

// new behaviour: the Show me first switch is a sliding knob on a track. The expected roles, sizes, offsets and
// transition are written by hand from the plan's Visual direction Switch bullet, which transcribes the driven preview's
// CSS and card criterion 4; the words are the ones the ANTI-REGRESSION test above pins.
test('the Show me first switch slides its knob right on an accent track while on, rests left on a muted track while off, and keeps its words', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false]]) {
    const word = on ? 'on' : 'off';
    const toggle = switchOf(tree, card);
    assert.equal(lastCall(toggle, 'h'), 24, `card ${card}'s switch is 24 high`);
    assert.equal(lastCall(toggle, 'rounded'), 12, `card ${card}'s switch is rounded 12`);
    assert.equal(lastCall(toggle, 'border_color'), 'foreground00', `card ${card}'s switch outline is clear at rest`);
    const track = [...walk(toggle)].map(([node]) => node).find((node) => lastCall(node, 'w') === 26 && lastCall(node, 'h') === 16);
    assert.ok(track, `card ${card}'s switch holds a 26 x 16 track`);
    assert.equal(lastCall(track, 'rounded'), 8, `card ${card}'s track is rounded 8`);
    assert.ok(called(track, 'border_1').length > 0, `card ${card}'s track is outlined`);
    assert.equal(lastCall(track, 'border_color'), on ? 'accent' : 'muted', `card ${card}'s track, ${word}, is outlined in ${on ? 'accent' : 'muted'}`);
    assert.equal(lastCall(track, 'bg'), on ? 'accent' : 'input', `card ${card}'s track, ${word}, is filled ${on ? 'accent' : 'input'}`);
    const knob = nodeWithId(track, `${BOARD_ID}show-first-${card}-knob`);
    assert.ok(knob, `card ${card}'s track holds a knob with its own id`);
    assert.ok(called(knob, 'absolute').length > 0, `card ${card}'s knob is placed absolutely`);
    assert.equal(lastCall(knob, 'size'), 10, `card ${card}'s knob is 10`);
    assert.equal(lastCall(knob, 'left'), on ? 12 : 2, `card ${card}'s knob, ${word}, sits ${on ? 'right' : 'left'}`);
    assert.equal(lastCall(knob, 'bg'), on ? 'accent_foreground' : 'muted', `card ${card}'s knob, ${word}, is ${on ? 'accent_foreground' : 'muted'}`);
    assert.deepEqual(called(knob, 'transition'), [['left', 120]], `card ${card}'s knob slides its left over 120`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch keeps its words`);
  }
});

// new behaviour: the switch's words sit together in one label beside its track.
test('a Board Show me first switch keeps its words together beside its track', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  const toggle = switchOf(tree, 6);
  assert.equal(toggle.kids.length, 2, 'the switch holds its track and one label');
  const [track, label] = toggle.kids;
  assert.equal(label, 'Show me first', 'the label is its words in one string');
  assert.equal(lastCall(track, 'w'), 26, 'the switch track is 26 wide');
});

test("a Show me first press runs queue show-first with the card's key and the state pressed, keeps the keyboard on its title, then refreshes", async () => {
  for (const [card, state] of [[4, 'off'], [6, 'on'], [8, 'off'], [7, 'on']]) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await boardScene('/repos/a', moveCache(SHOW_CARDS), async () => {
      if (lastCommand(host) === 'show-first') await gate;
      return OK;
    });
    assert.ok(!trackedFocused(titleOf(host.render(), card)), `card ${card}: before the press its title does not hold the keyboard`);
    const pressing = pressSwitch(host, switchOf(host.render(), card));
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}: the press moves the keyboard to its title`);
    release();
    await pressing;
    assert.deepEqual(ran(host), [queueCall('show-first', keyOf(card), state, ...(state === 'off' ? [terminalList([])] : [])), queueCall('refresh', terminalList([]))],
      `card ${card}: the press writes ${state} with its own key, then a refresh`);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}: its title keeps the keyboard through the refresh`);
  }
});

// new behaviour: Show me first off hands the queue the terminal list its refresh reads, so it can answer the job's marker
// question, and the card shows the queue's `wake:` outcome. The saved queue holds no question: the job asked after that
// read, so only the queue's own outcome tells the Board. The last row is a handoff answer-menu refused.
test('Show me first off on the Board runs one show-first with the terminal list, then one refresh, and shows the wake outcome the queue printed', async () => {
  const terminals = [{ address: 't1', report: { state: 'blocked' } }];
  const ask = `t1/${'0'.repeat(31)}2`;
  for (const [printed, line] of [
    [`wake: answered ${ask}`, "Show me first turned off; its job's question was answered"],
    ['wake: none waiting', 'Show me first turned off; no question of its job was waiting'],
    [`wake: not answered: ${ask}: it is already answered`, `Show me first turned off; its job's question was not answered: ${ask}: it is already answered`],
    // A success that printed no outcome is never drawn as a quiet success.
    ['', "Show me first turned off; the queue did not say whether its job's question was answered"],
  ]) {
    const host = await boardScene('/repos/a', moveCache(SHOW_CARDS), () => (lastCommand(host) === 'show-first' ? { code: 0, stdout: printed && `${printed}\n`, stderr: '' } : OK));
    host.terminalList = terminals;
    await pressSwitch(host, switchOf(host.render(), 8));
    assert.deepEqual(ran(host), [queueCall('show-first', keyOf(8), 'off', terminalList(terminals)), queueCall('refresh', terminalList(terminals))],
      `${printed}: one show-first with the terminal list, then one refresh with the same list`);
    const tree = host.render();
    assert.ok(strings(boardCardOf(tree, 8)).includes(line), `${printed}: card 8 shows the outcome: ${strings(tree).join(' | ')}`);
    assert.equal(strings(tree).filter((text) => text === line).length, 1, `${printed}: the outcome is drawn once`);
  }
});

test('while Show me first runs or its line shows every Board control is off and the switch draws the written state, until a later read lands', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = (ms) => new Date(ms).toISOString();
  const assertOff = (tree, off, why) => {
    for (const name of SHOW_MOVES) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
    for (const card of SWITCH_CARDS) assert.equal(isDisabled(switchOf(tree, card)), off, `${why}: card ${card}'s switch is ${off ? 'off' : 'on'}`);
  };
  const turnedOn = markedAs(6, true);

  // 1. Card 6 is turned on from noon to a minute past. The read after it began half a minute past, before the write's
  // end, and still gives off; a read begun at the write's end clears the line.
  const end = NOON_12TH + 60_000;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const reads = [{ ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH + 30_000) }, { ...moveCache(turnedOn), readStartedAt: at(end), readId: 'own' }];
  const host = await boardScene('/repos/a', { ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH - 60_000) }, async () => {
    if (lastCommand(host) === 'show-first') {
      await gate;
      return OK;
    }
    const read = /** @type {{ readId?: string }} */ (reads.shift());
    host.setCache(read);
    return { ...OK, stdout: `${read.readId ?? ''}\n` };
  });
  const pressing = pressSwitch(host, switchOf(host.render(), 6));
  const during = host.render();
  assert.equal(switchText(switchOf(during, 6)), 'Working', 'the pressed switch reads Working');
  assertOff(during, true, 'while Show me first runs');
  t.mock.timers.tick(60_000);
  release();
  await pressing;
  const stale = host.render();
  assert.ok(strings(boardCardOf(stale, 6)).includes(TURNED_ON), `the success line shows on card 6: ${strings(stale).join(' | ')}`);
  assert.equal(checkedOf(switchOf(stale, 6)), true, 'the switch draws the written state, on, though the read still gives off');
  assert.equal(labelOf(switchOf(stale, 6)), 'Show me first for card 6, on', 'the switch is named for the written state');
  assertOff(stale, true, 'through a read begun before the write ended');
  await host.task((cx) => host.panel.refresh(cx));
  const landed = host.render();
  assert.ok(!strings(landed).includes(TURNED_ON), "a read begun at the write's end clears the line");
  assert.equal(checkedOf(switchOf(landed, 6)), true, 'the landed read gives on');
  assertOff(landed, false, 'once a later read landed');
  assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(6), 'on')], 'one write ran');

  // 2. A refresh that fails clears the line too, and the switch draws the read loaded, begun before the write ended.
  const outcomes = [
    (scene) => { scene.setCache({ ...moveCache(SHOW_CARDS), readStartedAt: at(end - 1000) }); return OK; },
    () => ({ code: 1, stdout: '', stderr: 'the tracker could not be reached\n' }),
  ];
  const failing = await boardScene('/repos/a', { ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH) }, async () => (
    lastCommand(failing) === 'show-first' ? OK : /** @type {(scene: PanelHost) => ExecResult} */ (outcomes.shift())(failing)));
  await pressSwitch(failing, switchOf(failing.render(), 6));
  assert.ok(strings(failing.render()).includes(TURNED_ON), 'the success line shows after the write');
  assert.equal(checkedOf(switchOf(failing.render(), 6)), true, 'the switch draws the written state while the line shows');
  assertOff(failing.render(), true, 'while the line shows');
  await failing.task((cx) => failing.panel.refresh(cx));
  const cleared = failing.render();
  assert.ok(!strings(cleared).includes(TURNED_ON), 'a failed refresh clears the line');
  assert.equal(checkedOf(switchOf(cleared, 6)), false, 'once nothing confirms the write the switch draws the read it has, off');
  assertOff(cleared, false, 'once a refresh failed');

  // 3. A move of a marked card leaves its switch on its read state: Move up on card 6, marked, runs and succeeds, and
  // its switch says on throughout, never Working.
  let releaseMove;
  const moveGate = new Promise((resolve) => { releaseMove = resolve; });
  const marked = await boardScene('/repos/a', { ...moveCache(turnedOn), readStartedAt: at(end - 60_000) }, async () => {
    if (lastCommand(marked) === 'move') {
      await moveGate;
      return OK;
    }
    marked.setCache({ ...moveCache(turnedOn), readStartedAt: at(end - 1000) });
    return OK;
  });
  const moving = pressMove(marked, 'Move card 6 up to place 1');
  const running = marked.render();
  assert.equal(switchText(switchOf(running, 6)), 'Show me first', 'a move of card 6 leaves its switch showing its words, not Working');
  assert.ok(isDisabled(switchOf(running, 6)), "card 6's switch is off while its move runs");
  releaseMove();
  await moving;
  const moved = marked.render();
  assert.ok(strings(moved).includes('Moved up; the board confirms on its next read'), `the move's line shows: ${strings(moved).join(' | ')}`);
  assert.equal(checkedOf(switchOf(moved, 6)), true, "through the move's success line card 6's switch still draws on");
  assert.equal(labelOf(switchOf(moved, 6)), 'Show me first for card 6, on', "through the move's success line card 6's switch is still named on");
});

test('a refused Show me first names its reason on its card', async () => {
  for (const [card, state] of [[6, 'on'], [8, 'off']]) {
    const refusal = `card ${card} is in Backlog, not Ready or In progress`;
    const host = await boardScene('/repos/a', moveCache(SHOW_CARDS), () => (lastCommand(host) === 'show-first' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
    await pressSwitch(host, switchOf(host.render(), card));
    const tree = host.render();
    const line = `Show me first failed: ${refusal}`;
    assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(card), state, ...(state === 'off' ? [terminalList([])] : []))], `card ${card}: the press wrote ${state}`);
    assert.ok(strings(boardCardOf(tree, card)).includes(line), `card ${card} names the refusal: ${strings(tree).join(' | ')}`);
    assert.equal(colourOf(boardCardOf(tree, card), line), 'foreground', `card ${card}: the refusal is a problem line`);
    assert.equal(strings(tree).filter((text) => text === line).length, 1, `card ${card}: the refusal is drawn once, on its card`);
    assert.ok(!strings(tree).some((text) => text.startsWith('Show me first turned ')), `card ${card}: a refused write draws no success line`);
    assert.equal(checkedOf(switchOf(tree, card)), state === 'off', `card ${card}: the switch keeps the state its read gives`);
    assert.ok(!isDisabled(switchOf(tree, card)), `card ${card}: the switch is on again after the refusal`);
  }
});

test("the side sheet of a Board card in Ready or In progress offers Show me first and keeps the keyboard in the sheet, while the Board's switches are off", async () => {
  const host = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  for (const [card, on, column] of [[6, false, 'Ready'], [8, true, 'In progress'], [7, false, 'In review']]) {
    await host.click(titleOf(host.render(), card));
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    const toggle = sheetSwitchOf(tree);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${on ? 'on' : 'off'}`, `card ${card}: the sheet's switch is named for its card and state`);
    assert.equal(checkedOf(toggle), on, `card ${card}: the sheet's switch draws the read state`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}: the sheet's switch shows its words`);
    assert.ok(!isDisabled(toggle), `card ${card}: the sheet's switch is on while its sheet is open`);
    const columnFact = pathTo(sheet, 'Column').at(-2);
    const blockers = pathTo(sheet, 'No open blockers').at(-1);
    assert.deepEqual(strings(columnFact), ['Column', column], `card ${card}: the sheet names its column`);
    assert.ok(drawOrder(sheet, columnFact) < drawOrder(sheet, blockers) && drawOrder(sheet, blockers) < drawOrder(sheet, toggle),
      `card ${card}: the sheet's switch sits below its facts`);
    assert.equal(strings(sheet).includes(SHOW_FIRST_QUEUED), column === 'In review', `card ${card}: the queued-merge line shows only for In review`);
    for (const other of SWITCH_CARDS) assert.ok(isDisabled(switchOf(tree, other)), `card ${card}: card ${other}'s Board switch is off while the sheet is open`);
    await host.press('escape');
  }
  for (const card of [1, 5]) {
    await host.click(titleOf(host.render(), card));
    assert.deepEqual(switchesIn(nodeWithId(host.render(), SHEET_ID)), [], `card ${card}'s sheet offers no switch`);
    await host.press('escape');
  }

  await host.click(titleOf(host.render(), 6));
  await pressSwitch(host, switchOf(host.render(), 4));
  assert.deepEqual(showFirstCalls(host), [], 'a Board switch pressed while the sheet is open writes nothing');
  await pressSwitch(host, sheetSwitchOf(host.render()));
  const pressed = host.render();
  assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(6), 'on')], "the sheet's switch writes its card's state pressed");
  assert.deepEqual(ran(host).at(-1), queueCall('refresh', terminalList([])), 'then a refresh');
  assert.ok(trackedFocused(nodeWithId(pressed, SHEET_ID)), 'the keyboard stays in the sheet');
  assert.ok(!trackedFocused(titleOf(pressed, 6)), "the keyboard does not go to the Board card's title");
  assert.ok(strings(nodeWithId(pressed, SHEET_ID)).includes(TURNED_ON), `the sheet shows the success line: ${strings(pressed).join(' | ')}`);
  assert.equal(checkedOf(sheetSwitchOf(pressed)), true, "the sheet's switch draws the written state");
  assert.ok(isDisabled(sheetSwitchOf(pressed)), "the sheet's switch is off while its line shows");
  for (const other of SWITCH_CARDS) assert.ok(isDisabled(switchOf(pressed, other)), `card ${other}'s Board switch stays off`);

  const refusal = 'card 8 is in Backlog, not Ready or In progress';
  const refused = await boardScene('/repos/a', moveCache(SHOW_CARDS), () => (lastCommand(refused) === 'show-first' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
  await refused.click(titleOf(refused.render(), 8));
  await pressSwitch(refused, sheetSwitchOf(refused.render()));
  assert.ok(strings(nodeWithId(refused.render(), SHEET_ID)).includes(`Show me first failed: ${refusal}`), 'the sheet names a refused write');

  const floor = await floorScene(moveCache(SHOW_CARDS));
  await floor.click(cardTileOf(floor.render(), 6));
  const floorSheet = nodeWithId(floor.render(), SHEET_ID);
  assert.ok(floorSheet, 'the Floor tile opens its sheet');
  assert.deepEqual(switchesIn(floorSheet), [], "the Floor's sheet offers no Show me first");
});

test('ANTI-REGRESSION: on the Board only Move to Ready on a Backlog card marks a card ready, and no control approves ahead, merges or pushes', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1), showFirst: false }),
    boardCard(2, 'Proposed: An idea', 'Backlog', 2, { waitsOn: 'suggested', version: versionOf(2), showFirst: false }),
    boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4), showFirst: true }),
    boardCard(6, 'Second work', 'Ready', 2, { blockers: [8, 3], version: versionOf(6), showFirst: false }),
    boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8), showFirst: true }),
    boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge', version: versionOf(5), showFirst: false }),
  ];
  const items = [
    queueItem('merge', 5), queueItem('suggested', 2, { scope: 'Build the idea.' }),
    inRepository('b', 'merge', 5), inRepository('b', 'question', 6), inRepository('c', 'failure', 3), inRepository('c', 'usage-limit', 2),
  ];
  const scene = () => boardScene('/repos/a', moveCache(cards, {}, items));
  const first = (await scene()).render();
  named(first, 'Move card 1 to Ready');

  // Every control the Board draws is pressed, each in a fresh scene, and what the press started is settled.
  const presses = [];
  for (const [index, name] of buttonsIn(first).map(accessibleName).entries()) {
    const host = await scene();
    const button = buttonsIn(host.render())[index];
    assert.equal(accessibleName(button), name, `${name} is drawn again in its place`);
    await host.task((cx) => { if (button.click !== null && !isDisabled(button)) button.click({}, cx); });
    presses.push({ name, host });
  }
  // Every switch the Board draws is pressed too, each in a fresh scene, as the kit presses it.
  for (const [index, name] of switchesIn(first).map(labelOf).entries()) {
    const host = await scene();
    const toggle = switchesIn(host.render())[index];
    assert.equal(labelOf(toggle), name, `${name} is drawn again in its place`);
    await pressSwitch(host, toggle);
    presses.push({ name, host });
  }
  // Every row of the project dropdown, drawn only while its list is open, is pressed too, each in a fresh scene.
  const openedList = async () => {
    const host = await scene();
    await host.click(projectTrigger(host.render()));
    return { host, options: projectOptions(host.render()) };
  };
  for (const [index, name] of (await openedList()).options.map(flatText).entries()) {
    const { host, options } = await openedList();
    await host.click(options[index]);
    presses.push({ name, host });
  }
  // The positive control: the presses reached every move the Board offers.
  const moves = presses.flatMap(({ host }) => ran(host).filter(({ args }) => args[1] === 'move').map(({ args }) => args[3]));
  assert.deepEqual([...new Set(moves)].sort(), ['backlog', 'ready', 'up'], 'the presses reached each move');
  // The positive control: the presses reached Show me first on and off, each with its own card's key.
  const marks = presses.flatMap(({ host }) => showFirstCalls(host).map(({ args }) => `${args[2]} ${args[3]}`));
  assert.deepEqual(marks.sort(), [`${keyOf(4)} off`, `${keyOf(5)} on`, `${keyOf(6)} on`, `${keyOf(8)} off`], 'the presses reached Show me first on and off');
  // The one item action the Board admits (owner decision point 1): a suggestion's Accept or Reject, each at its drawn version.
  const acts = presses.flatMap(({ name, host }) => ran(host).filter(({ args }) => args[1] === 'act').map(({ args }) => ({ name, act: args.slice(2, 5) })));
  assert.deepEqual(acts, [
    { name: 'Accept card 2', act: [keyOf(2), 'keep', versionOf(2)] },
    { name: 'Reject card 2', act: [keyOf(2), 'drop', versionOf(2)] },
  ], 'the only item actions are the suggestion\'s Accept and Reject');

  const marksReady = (host) => ran(host).filter(({ args }) => args.some((arg) => /ready/i.test(arg)));
  const readying = presses.filter(({ host }) => marksReady(host).length > 0);
  assert.deepEqual(readying.map(({ name }) => name), ['Move card 1 to Ready'], 'only Move to Ready on the Backlog card sends ready');
  assert.deepEqual(marksReady(readying[0].host), [queueCall('move', keyOf(1), 'ready', versionOf(1))], 'it marks only its own card ready, at its drawn version');
  for (const { name, host } of presses) {
    for (const [program, args] of host.calls) {
      assert.equal(program, 'node', `${name}: every command is node`);
      assert.equal(args[0], `${HOME}/mods/fabraik-queue/queue.mjs`, `${name}: every command runs queue.mjs`);
      assert.ok([...QUEUE_COMMANDS, 'move', 'show-first'].includes(args[1]), `${name}: queue.mjs ${args[1]} is a panel command`);
      for (const arg of args) assert.doesNotMatch(arg, /merge|push|approve/i, `${name}: no argument names a merge, push or approval: ${arg}`);
    }
    for (const [run] of host.runs) assert.ok(!SPACE_COMMANDS.includes(run), `${name}: a press runs no Herdr ${run}`);
  }
  assert.ok(presses.flatMap(({ host }) => host.overlays).some((spec) => spec.props.repository === '/repos/b'),
    "the presses reached the project dropdown's pick");
});

test('the shared sheet slides out inert and ignores stale motion callbacks', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [first, second] = MERGES;
  const url = 'https://example.com/preview';
  const firstReport = `The first report links to its [preview](${url}).`;
  const secondReport = 'The second report has its own evidence.';
  let reportFails = false;
  const host = await loadPanel((_program, args) => {
    if (reportFails) return { code: 1, stdout: '', stderr: 'The report reader is unavailable.\n' };
    const merge = args[2] === mergeKey(first) ? first : second;
    const report = reportDocument({ sha: merge.sha, changed: merge === first ? firstReport : secondReport });
    return { code: 0, stdout: JSON.stringify(report), stderr: '' };
  }, { ...DECISIONS, overlay: 'overlay-7' });
  host.setCache(mergeCache());
  await host.panel.load();

  /** @type {{ ms: number, release: () => void }[]} */
  const waits = [];
  host.cx.sleep = (ms) => new Promise((resolve) => waits.push({ ms, release: () => resolve(undefined) }));
  const waitFor = (ms, why) => {
    assert.deepEqual(waits.map((wait) => wait.ms), [ms], `${why}: one scheduled motion callback`);
    return waits.splice(0)[0].release;
  };
  const open = (merge) => host.click(digestOpener(host.render(), merge));
  const closeButton = () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const backdrop = () => {
    const tree = host.render();
    const shade = [...walk(tree)].find(([node]) => lastCall(node, 'bg') === 'chromea6')?.[0];
    const outside = (shade && handlerOf(shade, 'on_mouse_down')) ?? handlerOf(nodeWithId(tree, SHEET_ID), 'on_mouse_down_out');
    assert.ok(outside, 'the backdrop takes a press outside the sheet');
    return host.task((cx) => outside({ button: 'left', click_count: 1, position: { x: 0, y: 0 } }, cx));
  };
  const escape = () => keyIn(host, 'escape');
  const transition = ['left', { duration: 150, easing: 'ease-out' }];
  const offEdge = (tree, panel, why) => {
    const sheet = nodeWithId(tree, SHEET_ID);
    assert.ok(sheet && panel, `${why}: the sheet and panel remain mounted`);
    const width = lastCall(sheet, 'w');
    assert.ok(width > 0 && lastCall(panel, 'left') >= width, `${why}: panel targets beyond the right edge of its clip`);
    assert.deepEqual(called(panel, 'transition').at(-1), transition, `${why}: native 150 ms ease-out on the left offset`);
  };
  const cleaned = (why) => {
    const tree = host.render();
    assert.equal(nodeWithId(tree, SHEET_PANEL_ID), undefined, `${why}: the current cleanup unmounts the panel`);
    assert.ok(!hasShade(tree), `${why}: the current cleanup removes the shade`);
    assert.deepEqual(waits, [], `${why}: cleanup schedules no second callback`);
  };

  for (const [route, close] of /** @type {[string, () => Promise<unknown>][]} */ ([
    ['Close', closeButton], ['backdrop', backdrop], ['Escape', escape],
  ])) {
    reportFails = route === 'backdrop';
    const opening = open(first);
    waitFor(32, route)();
    await opening;
    const opened = host.render();
    const sheet = nodeWithId(opened, SHEET_ID);
    assert.ok(trackedFocused(sheet), `${route}: the open sheet holds focus`);
    assert.equal(lastCall(nodeWithId(opened, SHEET_PANEL_ID), 'left'), 0, `${route}: the entry callback moves its panel into view`);
    const action = reportFails ? 'Try again' : 'Open pull request #12';
    const openAction = named(sheet, action);
    assert.ok(openAction.click && !isDisabled(openAction), `${route}: ${action} takes a press on the open sheet`);
    if (!reportFails) assert.ok(nodesOf(sheet, 'markdown').some((node) => node.linkClick), `${route}: the open report has a live link`);

    const commands = [...host.calls];
    const closing = close();
    const exiting = host.render();
    const panel = nodeWithId(exiting, SHEET_PANEL_ID);
    assert.ok(panel, `${route}: the open panel unmounted immediately instead of staying mounted for its exit`);
    offEdge(exiting, panel, route);
    assert.ok(hasShade(exiting), `${route}: the shade remains during exit`);
    assert.ok(trackedFocused(digestOpener(exiting, first)), `${route}: focus returns to the opener immediately`);

    const exitingSheet = nodeWithId(exiting, SHEET_ID);
    const control = buttonsIn(exitingSheet).find((button) => nameOf(button) === action);
    if (control?.click) await host.click(control);
    for (const node of nodesOf(exitingSheet, 'markdown')) node.linkClick?.(url, host.cx);
    assert.deepEqual(host.calls, commands, `${route}: dispatching a closing sheet control starts no queue command`);
    assert.deepEqual(host.runs, [], `${route}: dispatching a closing sheet control starts no Herdr command`);
    assert.deepEqual(host.opened, [], `${route}: dispatching a closing sheet link opens no URL`);
    assert.deepEqual(called(exitingSheet, 'key_context'), [], `${route}: the sheet key context is removed immediately`);
    assert.deepEqual(called(exitingSheet, 'on_action'), [], `${route}: the sheet has no keyboard actions during exit`);
    for (const [node] of walk(exitingSheet)) {
      const tabStop = lastCall(node, 'tab_stop');
      assert.equal(tabStop === true || (node.kind === 'button' && tabStop !== false && !isDisabled(node)), false,
        `${route}: no sheet control is in the Tab path during exit`);
      assert.ok(!node.click || isDisabled(node), `${route}: no sheet control takes a press during exit`);
    }
    const repeatedEscape = route === 'Escape' ? escape() : undefined;
    assert.deepEqual(host.closedOverlays, [], `${route}: closing the sheet leaves the overlay open, including repeated Escape`);
    waitFor(182, route)();
    await Promise.all([closing, repeatedEscape]);
    cleaned(route);
  }

  const interrupted = open(first);
  const staleEntry = waitFor(32, 'interrupted opening');
  const exitBeforeEntry = closeButton();
  waitFor(182, 'exit before entry')();
  await exitBeforeEntry;
  cleaned('exit before entry');

  const fresh = open(second);
  const currentEntry = waitFor(32, 'fresh opening');
  const assertFreshOffEdge = (why) => {
    const tree = host.render();
    offEdge(tree, nodeWithId(tree, SHEET_PANEL_ID), why);
  };
  assertFreshOffEdge('fresh opening starts off-edge');
  staleEntry();
  await interrupted;
  assertFreshOffEdge('stale entry must leave the newly mounted panel off-edge');
  currentEntry();
  await fresh;
  assert.equal(lastCall(nodeWithId(host.render(), SHEET_PANEL_ID), 'left'), 0, 'the current entry callback moves its own panel into view');

  const supersededExit = closeButton();
  const staleExit = waitFor(182, 'superseded exit');
  const reopened = open(first);
  const assertReopened = (why) => {
    const tree = host.render();
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    assert.ok(panel, `${why}: the reopened panel stays mounted`);
    assert.equal(lastCall(panel, 'left'), 0, `${why}: the reopened panel targets zero`);
    assert.ok(trackedFocused(nodeWithId(tree, SHEET_ID)), `${why}: the reopened sheet holds focus`);
    assert.ok(!trackedFocused(digestOpener(tree, second)), `${why}: the previous opener does not take focus`);
    return strings(panel);
  };
  assertReopened('reopening reverses the exit immediately');
  assert.deepEqual(waits, [], 'reopening a mounted panel needs no first-paint wait');
  await reopened;
  assertLines(assertReopened('reopened report before stale cleanup'), [firstReport], [secondReport], 'reopened report before stale cleanup');
  staleExit();
  await supersededExit;
  assertLines(assertReopened('stale exit cleanup'), [firstReport], [secondReport], 'stale exit cleanup preserves the reopened report');

  const currentExit = closeButton();
  waitFor(182, 'current exit after reopening')();
  await currentExit;
  cleaned('current exit after reopening');
});

test('a previous Side Sheet exit cannot end a newer exit', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
  /** @type {{ ms: number, release: () => void }[]} */
  const waits = [];
  host.cx.sleep = (ms) => new Promise((resolve) => waits.push({ ms, release: () => resolve(undefined) }));
  const takeWait = (ms) => {
    const wait = waits.shift();
    assert.ok(wait, 'a motion callback is scheduled');
    assert.equal(wait.ms, ms);
    return wait.release;
  };
  const first = host.click(cardTileOf(host.render(), 2));
  takeWait(32)();
  await first;
  const firstClose = host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const releaseFirst = takeWait(182);
  await host.click(cardTileOf(host.render(), 5));
  const openSheet = nodeWithId(host.render(), SHEET_ID);
  const draft = nodesOf(openSheet, 'input')[0];
  host.type(draft, 'Not yet');
  const openActions = [sendName(5), 'Put aside'].map((name) => named(nodeWithId(host.render(), SHEET_ID), name));
  for (const action of openActions) assert.ok(action.click && !isDisabled(action), `${controlName(action)} is active while open`);
  const secondClose = host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const releaseSecond = takeWait(182);
  assert.deepEqual(waits, []);

  releaseFirst();
  await firstClose;
  const exiting = host.render();
  const sheet = nodeWithId(exiting, SHEET_ID);
  const panel = nodeWithId(exiting, SHEET_PANEL_ID);
  assert.ok(sheet && panel, 'the newer exit remains mounted after the previous cleanup');
  assert.ok(lastCall(sheet, 'w') > 0 && lastCall(panel, 'left') >= lastCall(sheet, 'w'), 'the newer exit remains off-edge');
  assert.ok(hasShade(exiting), 'the shade remains during the newer exit');
  assert.ok(trackedFocused(cardTileOf(exiting, 5)), 'focus remains on the newer opener');
  for (const name of [sendName(5), 'Put aside']) {
    const action = named(sheet, name);
    assert.equal(action.click, null, `${name} has no handler during exit`);
    assert.equal(lastCall(action, 'tab_stop'), false, `${name} is no tab stop during exit`);
  }
  const exitingDraft = nodesOf(sheet, 'input')[0];
  assert.ok(isDisabled(exitingDraft), 'the answer input is disabled during exit');
  assert.equal(lastCall(exitingDraft, 'tab_stop'), false, 'the answer input is no tab stop during exit');
  const callsBeforeStaleEvents = [...ran(host)];
  await host.task((cx) => {
    for (const action of openActions) action.click({}, cx);
    host.emit(draft, 'submit');
  });
  assert.deepEqual(ran(host), callsBeforeStaleEvents, 'stale actions and draft submit run no queue command during exit');

  releaseSecond();
  await secondClose;
  const cleaned = host.render();
  assert.equal(nodeWithId(cleaned, SHEET_ID), undefined, 'the newer cleanup removes the sheet');
  assert.ok(!hasShade(cleaned), 'the newer cleanup removes the shade');
});

// new behaviour
test("a Board card in an agent's stage marks the runtime its claim names, and a Backlog or unclaimed card marks none", async () => {
  const claim = (runtime) => ({ claim: { machine: 'omarchy', runtime } });
  const cards = [
    boardCard(5, 'Claimed and ready', 'Ready', 1, claim('Claude Code')),
    boardCard(6, 'Claimed and running', 'In progress', 1, claim('Codex')),
    boardCard(7, 'Claimed in Backlog', 'Backlog', 1, claim('Claude Code')),
    boardCard(8, 'Unclaimed and ready', 'Ready', 2),
  ];
  // The Board asks knownAgents() as it loads, so Herdr's list is set first.
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  host.agentPrograms = KNOWN_AGENTS;
  host.setCache({ ...panelCache([]), boards: [boardOf('a', cards)] });
  await host.panel.load();
  const tree = host.render();
  for (const { number, expected, name, sizes } of [
    { number: 5, expected: { kind: 'svg', path: 'icons/claude.svg', label: 'Claude' }, name: 'Claude', sizes: [13] },
    { number: 6, expected: { kind: 'image', path: 'icons/codex.svg', label: 'Codex' }, name: 'Codex', sizes: [13, 13] },
  ]) {
    const card = boardCardOf(tree, number);
    assert.deepEqual(agentMarksIn(card), [expected], `card ${number} draws the ${name} icon, labelled with its name`);
    const mark = markOf(card, expected.path);
    assert.deepEqual(mark.sizes, sizes, `card ${number}: the icon is 13`);
    assert.equal(mark.tooltip, name, `card ${number}: the icon's tooltip is the agent's name`);
    const order = [...walk(card)].map(([node]) => node);
    assert.ok(order.indexOf(mark.icon) < order.indexOf(pathTo(card, `#${number}`).at(-1)), `card ${number}: the icon comes before the reference`);
  }
  for (const [number, why] of [[7, 'a Backlog card'], [8, 'an unclaimed card']]) {
    const card = boardCardOf(tree, number);
    assert.ok(card, `card ${number} is drawn`);
    assert.deepEqual(agentMarksIn(card), [], `${why} draws no mark`);
  }
});

// The Board's header row, search, cards, merged entries and parked entry below are written by hand from card #415's criteria 2
// and 6 and its Visual direction.

// new behaviour
test("the Board's project dropdown lists every project and opens the Board of the one picked", async () => {
  const items = [inRepository('a', 'merge', 1), inRepository('a', 'question', 6, { answerable: true }), inRepository('b', 'merge', 5),
    queueItem('merge', 9, { elsewhere: 'studio' })];
  const cache = { ...panelCache(items), boards: [boardOf('a', [boardCard(1, 'Ship it', 'Ready', 1)]), boardOf('b', []),
    boardOf('gamma', [], { unreadable: 'its remote refused' })] };
  const host = await boardScene('/repos/a', cache);
  const trigger = () => projectTrigger(host.render());
  const options = () => projectOptions(host.render());
  const row = (name) => options().find((option) => flatText(option).startsWith(name));

  assert.equal(labelOf(projectSelectOf(host.render())), 'Project', 'the dropdown is named');
  assert.equal(flatText(trigger()), 'a (2)', 'the dropdown reads the project and what waits there, the parked item left out');
  assert.deepEqual(options(), [], 'the list is closed at first');
  await host.click(trigger());
  const names = options().map(flatText);
  assert.equal(names.length, 3, `one row for each project: ${names.join(' | ')}`);
  for (const read of [/^a\W*2\W*$/, /^b\W*1\W*$/, /^gamma\W*not read\W*$/]) {
    assert.equal(names.filter((name) => read.test(name)).length, 1, `one row reads ${read}: ${names.join(' | ')}`);
  }
  await host.click(row('a'));
  assert.deepEqual([options(), host.overlays], [[], []], 'picking the current project only closes the list');

  await host.click(trigger());
  await host.click(row('b'));
  assert.deepEqual(host.overlays, [viewSpec('board', '/repos/b')], "picking another project opens its Board");
  for (const handle of host.handles) handle.focused = false;
  host.runDue();
  const root = [...walk(host.render())].map(([node]) => node).find((node) => node.keyDown);
  assert.equal(lastCall(root, 'track_focus').is_focused(), true, 'the view then holds the keyboard');

  assert.equal(flatText(projectTrigger((await boardScene(undefined, cache)).render())), 'Choose a project', 'with no project chosen it asks for one');

  await host.click(titleOf(host.render(), 1));
  assert.ok(nodeWithId(host.render(), SHEET_ID), 'the sheet is open');
  assert.equal(trigger().click, null, 'the dropdown takes no press beneath the sheet');
  assert.equal(lastCall(trigger(), 'tab_stop'), false, 'and is no Tab stop');
});

// The Board's search box, drawn once and named Filter cards.
function searchBox(tree) {
  const boxes = nodesOf(tree, 'input').filter((input) => labelOf(input) === 'Filter cards');
  assert.equal(boxes.length, 1, `the Board draws its Filter cards box once, found ${boxes.length}`);
  return boxes[0];
}
const searchFor = (host, text) => host.type(searchBox(host.render()), text);

// new behaviour
test('the Board pages Backlog in order and searches beyond the visible cards', async () => {
  const cards = Array.from({ length: 52 }, (_, index) => {
    const number = index + 1;
    return boardCard(number, number === 52 ? 'Lighthouse' : `Work ${number}`, 'Backlog', number, { version: versionOf(number) });
  });
  const host = await boardScene('/repos/a', moveCache(cards));
  const first = 'Show more (27 remaining)';
  const second = 'Show more (2 remaining)';
  const checkBacklog = (tree, expected, count, more = '') => {
    const column = boardColumnOf(tree, 'backlog');
    const titles = titlesIn(column);
    assert.equal(titles.length, expected.length, `Backlog should draw ${expected.length} titles, drew ${titles.length}`);
    assert.deepEqual(titles, expected.map((card) => card.title), 'the visible cards stay in board order');
    assert.deepEqual(strings(column).slice(0, 2), ['BACKLOG', count]);
    const controls = buttonsIn(column).filter((button) => nameOf(button).startsWith('Show more'));
    assert.deepEqual(controls.map(nameOf), more ? [more] : []);
    if (more) {
      const button = controls[0];
      assert.equal(labelOf(button) ?? nameOf(button), more, 'the accessible name matches the remaining count');
      assert.equal(buttonsIn(nodeWithId(column, `${BOARD_ID}list-backlog`)).at(-1), button, 'Show more follows the cards in the scrolling list');
    }
  };
  const page = (size, more = '') => checkBacklog(host.render(), cards.slice(0, size), '52', more);
  const search = (text, expected, count, hidden) => {
    searchFor(host, text);
    const tree = host.render();
    checkBacklog(tree, expected, count);
    assert.ok(strings(tree).includes(`${hidden} hidden by the filter`), `${text} hides only non-matches`);
  };
  const reveal = async (name, number) => {
    await host.click(named(host.render(), name));
    const tree = host.render();
    assert.ok(trackedFocused(titleOf(tree, number)), `the first new title, card ${number}, holds the keyboard`);
    assert.equal(lastBacklogScroll(tree), number - 1, `Backlog scrolls to the first new title, card ${number}`);
    assert.ok(!isDisabled(named(boardCardOf(tree, number), `Move card ${number} to Ready`)), 'the newly shown card can move');
  };

  page(25, first);
  search('lighthouse', [cards[51]], '1 of 52', '51 cards');
  search('#51', [cards[50]], '1 of 52', '51 cards');
  search('work', cards.slice(0, 51), '51 of 52', '1 card');
  await host.click(named(host.render(), 'Clear'));
  page(25, first);
  await reveal(first, 26);
  page(50, second);
  search('lighthouse', [cards[51]], '1 of 52', '51 cards');
  await host.click(named(host.render(), 'Clear'));
  page(50, second);

  await host.click(titleOf(host.render(), 26));
  const open = host.render();
  assert.ok(nodeWithId(open, SHEET_ID), 'a revealed card opens its sheet');
  const inert = named(open, second);
  assert.equal(inert.click, null, 'Show more takes no press under the sheet');
  assert.equal(lastCall(inert, 'tab_stop'), false, 'Show more takes no Tab under the sheet');
  await host.press('escape');
  await reveal(second, 51);
  page(52);

  const exact = cards.slice(0, 25);
  checkBacklog((await boardScene('/repos/a', moveCache(exact))).render(), exact, '25');
});

// new behaviour
test('Tab brings the Backlog Show more button into view before activation', async () => {
  const cards = Array.from({ length: 26 }, (_, index) => boardCard(index + 1, `Work ${index + 1}`, 'Backlog', index + 1));
  const host = await boardScene('/repos/a', moveCache(cards));
  const list = nodeWithId(host.render(), `${BOARD_ID}list-backlog`);
  const button = named(list, 'Show more (1 remaining)');
  const requests = lastCall(list, 'track_scroll').requests;
  const before = requests.length;
  handlerOf(button, 'on_key_up')?.({ key: 'tab' }, { notify() {} });
  assert.equal(requests.slice(before).at(-1), 25, 'Tab should scroll Backlog to Show more at index 25 before activation');
});

// new behaviour
test("the Board's search shows the cards that match by reference, title or agent, and Clear shows them all again", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = [mergeOf('a'.repeat(40), 'Amber merge (#37)', '09:40'), mergeOf('b'.repeat(40), 'Birch merge (#38)', '09:30'),
    mergeOf('c'.repeat(40), 'Cedar merge (#39)', '09:20'), mergeOf('d'.repeat(40), 'Delta merge (#40)', '09:10')];
  const cards = [boardCard(1, 'Alpha parser', 'Backlog', 1), boardCard(12, 'Beta board', 'Ready', 1),
    boardCard(3, 'Gamma', 'In progress', 1, { claim: { machine: 'omarchy', runtime: 'Codex' } })];
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  host.agentPrograms = KNOWN_AGENTS;
  host.setCache({ ...panelCache([]), boards: [boardOf('a', cards, { merged: merges.map(({ sha, at, subject }) => ({ sha, at, subject })) })] });
  await host.panel.load();
  const mergedTitles = () => buttonsIn(boardColumnOf(host.render(), 'merged'))
    .filter((button) => merges.some(({ sha }) => button.elementId === `${BOARD_ID}merged-${sha}`)).map(nameOf);
  const newest = merges.slice(0, 3).map(({ subject }) => subject);
  const every = ['Alpha parser', 'Beta board', 'Gamma'];

  assert.equal(searchBox(host.render()).state.placeholder, 'Filter cards or #id...', 'the box says what it takes');
  assert.deepEqual([titlesIn(host.render()), mergedTitles()], [every, newest], 'every card is drawn before a search');
  for (const [text, found, foundMerges, why] of /** @type {[string, string[], string[], string][]} */ ([
    [' BETA ', ['Beta board'], [], 'a title, whatever its case and outer spaces'],
    ['#12', ['Beta board'], [], 'a reference with its sign'],
    ['12', ['Beta board'], [], 'a bare card number'],
    ['codex', ['Gamma'], [], "an agent's name"],
    ['delta merge', [], ['Delta merge (#40)'], 'a merge held behind Show all'],
    ['zzz', [], [], 'nothing'],
  ])) {
    searchFor(host, text);
    assert.deepEqual([titlesIn(host.render()), mergedTitles()], [found, foundMerges], `${JSON.stringify(text)} matches ${why}`);
  }
  await host.click(named(host.render(), 'Clear'));
  assert.equal(searchBox(host.render()).state.value(), '', 'Clear empties the box');
  assert.deepEqual([titlesIn(host.render()), mergedTitles()], [every, newest], 'every card is drawn again');
});

// new behaviour
test('a Board search says how many cards it hides and never moves 1 Next to another card', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cards = [boardCard(1, 'Later work', 'Backlog', 1), boardCard(4, 'Top work', 'Ready', 1), boardCard(6, 'Second find', 'Ready', 2),
    boardCard(8, 'Running work', 'In progress', 1)];
  const host = await boardScene('/repos/a', moveCache(cards));
  const counts = (column) => strings(boardColumnOf(host.render(), column)).slice(0, 2);
  const hiddenLines = () => [...walk(host.render())].map(([node]) => flatText(node)).filter((text) => /^\d+ cards? hidden by the filter$/.test(text));
  const isNext = (card) => [...walk(boardCardOf(host.render(), card))].some(([node]) => labelOf(node) === 'Next');
  const plain = () => [counts('backlog'), counts('ready'), counts('progress')];
  const whole = [['BACKLOG', '1'], ['READY TO BUILD', '2'], ['IN PROGRESS', '1']];
  const drawn = host.render();
  searchBox(drawn);
  assert.deepEqual([plain(), hiddenLines()], [whole, []], 'with nothing hidden the counts are plain and no line is drawn');

  searchFor(host, 'work');
  assert.deepEqual(counts('ready'), ['READY TO BUILD', '1 of 2'], 'the count says how many of the column show');
  assert.equal(hiddenLines()[0], '1 card hidden by the filter', 'one hidden card is said in the singular');

  searchFor(host, 'find');
  const tree = host.render();
  assert.deepEqual(plain(), [['BACKLOG', '0 of 1'], ['READY TO BUILD', '1 of 2'], ['IN PROGRESS', '0 of 1']], 'each count says what it hides');
  assert.equal(hiddenLines()[0], '3 cards hidden by the filter', 'the line counts the hidden cards');
  assert.deepEqual([sizeOf(tree, '3 cards hidden by the filter'), colourOf(tree, '3 cards hidden by the filter')], [12, 'muted'], 'in 12 muted');
  for (const column of ['backlog', 'progress']) {
    assert.ok(strings(boardColumnOf(tree, column)).includes('No card here matches'), `${column}, all hidden, says so`);
  }
  for (const [column, empty] of [['needs', 'Nothing waiting on you'], ['merged', 'Nothing merged in the last day']]) {
    const lines = strings(boardColumnOf(tree, column));
    assert.ok(lines.includes(empty) && !lines.includes('No card here matches'), `${column}, empty before the search, keeps its own words`);
  }
  assert.ok(strings(boardCardOf(tree, 6)).includes('2'), 'the second Ready card keeps rank 2');
  assert.ok(!isNext(6), 'and is not marked Next');
  const clear = named(tree, 'Clear');
  assert.equal(lastCall(clear, 'border_color'), 'foreground00', 'Clear is a ghost control');
  await host.click(clear);
  assert.deepEqual([plain(), hiddenLines()], [whole, []], 'cleared, the counts are plain and the line is gone');

  // Cards 5, 7 and 9 each stand in Needs you and In progress, card 9 parked. The fourth merge is held behind Show all.
  const merged = [['a', 'Amber work (#37)', '09:40'], ['b', 'Birch find (#38)', '09:30'], ['c', 'Cedar work (#39)', '09:20'],
    ['d', 'Delta work (#40)', '09:10']].map(([digit, subject, time]) => mergeOf(digit.repeat(40), subject, time))
    .map(({ sha, at, subject }) => ({ sha, at, subject }));
  const both = await boardScene('/repos/a', moveCache([boardCard(1, 'Later work', 'Backlog', 1),
    boardCard(5, 'Ask work', 'In progress', 1, { waitsOn: 'question' }), boardCard(7, 'Ask find', 'In progress', 2, { waitsOn: 'question' }),
    boardCard(9, 'Parked work', 'Awaiting push', 1, { waitsOn: 'merge' })], { merged },
  [queueItem('question', 5, { title: 'Ask work' }), queueItem('question', 7, { title: 'Ask find' }),
    queueItem('merge', 9, { title: 'Parked work', elsewhere: 'studio' })]));
  const read = () => ({
    counts: ['needs', 'backlog', 'progress', 'merged'].map((column) => strings(boardColumnOf(both.render(), column)).slice(0, 2)),
    hidden: [...walk(both.render())].map(([node]) => flatText(node)).filter((text) => /^\d+ cards? hidden by the filter$/.test(text))[0],
  });
  const unsearched = { counts: [['NEEDS YOU', '2'], ['BACKLOG', '1'], ['IN PROGRESS', '3'], ['MERGED (24H)', '4 new']], hidden: undefined };
  searchBox(both.render());
  assert.deepEqual(read(), unsearched, 'before a search the counts are plain, the parked entry left out of Needs you');
  searchFor(both, 'find');
  assert.deepEqual(read(), { counts: [['NEEDS YOU', '1 of 2'], ['BACKLOG', '0 of 1'], ['IN PROGRESS', '1 of 3'], ['MERGED (24H)', '1 of 4']],
    hidden: '6 cards hidden by the filter' },
  'cards 1, 5 and 9 count once each, however many columns hold them, and so do the three merges not matched, the one behind Show all too');
  const ready = strings(boardColumnOf(both.render(), 'ready'));
  assert.ok(ready.includes('Nothing ready to build') && !ready.includes('No card here matches'), 'a column empty before the search keeps its own words');
  searchFor(both, 'delta');
  assert.deepEqual([read().hidden, read().counts[3]], ['7 cards hidden by the filter', ['MERGED (24H)', '1 of 4']],
    'a matched merge held behind Show all is not counted');
  searchFor(both, '');
  assert.deepEqual(read(), unsearched, 'with the box emptied the counts are plain again');

  const partial = await boardScene('/repos/a', moveCache([boardCard(1, 'Later work', 'Backlog', 1),
    boardCard(4, 'Top work', 'Ready', 1, { unread: 'its board entry could not be read' })]));
  searchFor(partial, 'later');
  assert.ok(strings(boardColumnOf(partial.render(), 'needs')).includes('Not every card was read, so more may be waiting on you'),
    'a card not read is still said while a search hides it');
});

// Review repair of card #415's claim 3.3.
test('a Board search draws every matching merge and searches a card whose details were not read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merged = [['a', 'Amber work (#37)', '09:40'], ['b', 'Birch find (#38)', '09:30'], ['c', 'Cedar work (#39)', '09:20'],
    ['d', 'Delta work (#40)', '09:10'], ['e', 'Elder work (#41)', '09:05']].map(([digit, subject, time]) => mergeOf(digit.repeat(40), subject, time))
    .map(({ sha, at, subject }) => ({ sha, at, subject }));
  const host = await boardScene('/repos/a', moveCache([], {}));
  host.setCache(moveCache([], { merged }));
  await host.panel.load();
  const drawnMerges = () => buttonsIn(boardColumnOf(host.render(), 'merged'))
    .filter((button) => merged.some(({ sha }) => button.elementId === `${BOARD_ID}merged-${sha}`)).map(nameOf);
  const showAll = () => nodeWithId(host.render(), `${BOARD_ID}merged-more`);
  const hiddenLine = (scene) => [...walk(scene.render())].map(([node]) => flatText(node)).find((text) => /^\d+ cards? hidden by the filter$/.test(text));
  assert.deepEqual(drawnMerges(), ['Amber work (#37)', 'Birch find (#38)', 'Cedar work (#39)'], 'before a search the older merges are behind Show all');
  assert.ok(showAll(), 'and Show all is drawn');
  searchFor(host, 'work');
  assert.deepEqual(drawnMerges(), ['Amber work (#37)', 'Cedar work (#39)', 'Delta work (#40)', 'Elder work (#41)'], 'every matching merge is drawn');
  assert.deepEqual(strings(boardColumnOf(host.render(), 'merged')).slice(0, 2), ['MERGED (24H)', '4 of 5'], 'the count says how many show');
  assert.equal(hiddenLine(host), '1 card hidden by the filter', 'only the merge that does not match is counted as hidden');
  assert.equal(showAll(), undefined, 'no Show all is drawn while searching');

  const unread = { unread: 'its board entry could not be read' };
  const partial = await boardScene('/repos/a', moveCache([boardCard(1, 'Later work', 'Backlog', 1), boardCard(4, 'Top find', 'Ready', 1, unread)]));
  for (const text of ['top', '#4']) {
    searchFor(partial, text);
    assert.deepEqual([titlesIn(boardColumnOf(partial.render(), 'ready')), titlesIn(partial.render())], [['Top find'], ['Top find']],
      `${text}: a card whose details were not read is drawn in its column where it matches`);
    assert.equal(hiddenLine(partial), '1 card hidden by the filter', `${text}: only the other card is hidden`);
  }
  searchFor(partial, 'later');
  assert.deepEqual(titlesIn(partial.render()), ['Later work'], 'a card not read that does not match is not drawn');
  assert.equal(hiddenLine(partial), '1 card hidden by the filter', 'and is counted as hidden');
});

// new behaviour
test('a Board search turns dragging off and keeps the move buttons', async () => {
  const unfiltered = await boardScene('/repos/a', moveCache());
  searchBox(unfiltered.render());
  await dragCard(unfiltered, 6, [topHalf(4)]);
  assert.deepEqual(ran(unfiltered)[0], queueCall('move', keyOf(6), 'place', versionOf(6), '1'), 'with no search the drag places the card');

  const host = await boardScene('/repos/a', moveCache());
  searchFor(host, 'work');
  assert.deepEqual(titlesIn(boardColumnOf(host.render(), 'ready')), ['Top work', 'Second work'], 'both Ready cards match');
  const drag = dragOn(host);
  drag.press(6, centreOf(6));
  drag.move(topHalf(4));
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'a drag marks nothing while a search is on');
  await drag.release(topHalf(4));
  assert.deepEqual(ran(host), [], 'and moves nothing');

  await pressMove(host, 'Move card 6 up to place 1');
  assert.deepEqual(ran(host), [queueCall('move', keyOf(6), 'up', versionOf(6)), queueCall('refresh', terminalList([]))],
    'the move button still moves the card');

  const cleared = await boardScene('/repos/a', moveCache());
  searchFor(cleared, 'work');
  await cleared.click(named(cleared.render(), 'Clear'));
  const again = dragOn(cleared);
  again.press(6, centreOf(6));
  again.move(topHalf(4));
  assert.deepEqual(marked(again.tree), { outlined: ['ready'], filled: ['ready'], dim: [6], marks: [[4, 'top']] }, 'with the search cleared the drag marks its place again');
  await again.release(topHalf(4));
  assert.deepEqual(ran(cleared)[0], queueCall('move', keyOf(6), 'place', versionOf(6), '1'), 'and its release places the card');
});

// new behaviour
test("a paste in the Board's search box stays in the box", async () => {
  const cache = { ...panelCache([queueItem('question', 5, { answerable: true })]),
    boards: [boardOf('a', [boardCard(2, 'Alpha parser', 'Backlog', 1), boardCard(5, 'Ship it', 'In progress', 1, { waitsOn: 'question' })])] };
  for (const keystroke of PASTE_KEYS) {
    const host = await boardScene('/repos/a', cache);
    const box = searchBox(host.render());
    host.emit(box, 'focus');
    host.type(box, 'ah');
    box.state.set_selected_range({ start: 1, end: 1 });
    host.clipboard = 'lp';
    let before = host.stopped;
    pasteWith(host, keystroke);
    assert.equal(box.state.value(), 'alph', `${keystroke}: the box takes the text at its cursor`);
    assert.equal(host.stopped, before + 1, `${keystroke}: the press is taken`);
    assert.deepEqual(titlesIn(host.render()), ['Alpha parser'], `${keystroke}: the pasted text filters as typing does`);

    host.emit(box, 'blur');
    before = host.stopped;
    pasteWith(host, keystroke);
    assert.deepEqual([box.state.value(), host.stopped], ['alph', before], `${keystroke}: without the keyboard the box takes nothing`);

    searchFor(host, '');
    await host.click(titleOf(host.render(), 5));
    const [draft] = nodesOf(nodeWithId(host.render(), SHEET_ID), 'input');
    assert.ok(draft, `${keystroke}: the open sheet draws the card's answer box`);
    host.emit(draft, 'focus');
    pasteWith(host, keystroke);
    assert.deepEqual([draft.state.value(), searchBox(host.render()).state.value()], ['lp', ''],
      `${keystroke}: the sheet's answer box takes the paste and the search box none`);
  }
});

// new behaviour
test("an In progress Board card shows its job's step and time, and Open tab goes to its tab", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  const worktree = (card) => `/repos/a/.claude/worktrees/job-${card}`;
  const jobOn = (address, card, minutes, { named = card, state = 'working', fields = {} } = {}) => ({
    ...jobTerminal(address, { 'fabraik.card': String(named), 'fabraik.runstart': new Date(Date.now() - minutes * 60000).toISOString().replace('.000Z', 'Z'), ...fields }),
    name: null, cwd: null, foreground: { cwd: worktree(card) }, report: { state, app: 'claude-code' },
  });
  const jobCard = (card, column = 'In progress', fields = {}) => boardCard(card, `Card ${card}`, column, card, { worktree: worktree(card), ...fields });
  const phase = (name) => ({ 'fabraik.delivery': JSON.stringify({ phase: name }) });
  const cards = [jobCard(8, 'Awaiting push', { waitsOn: 'merge' }), jobCard(10), jobCard(11), jobCard(12, 'In review'), jobCard(13), jobCard(14),
    jobCard(16, 'In progress', { showFirst: true, version: versionOf(16) })];
  const terminalsOf = [jobOn('t1', 10, 192), jobOn('t2', 11, 42, { fields: phase('waiting') }), jobOn('t3', 12, 5, { state: 'idle' }),
    { ...jobOn('t4', 13, 1), labels: {} }, jobOn('t5', 14, 77, { named: 99 }), jobOn('t6', 16, 7)];
  const scene = async () => {
    const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
    Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' }, terminalList: terminalsOf,
      agentList: terminalsOf.map((_terminal, at) => herdrAgent(`t${at + 1}`, 'working', at + 1)), agentPrograms: KNOWN_AGENTS });
    host.setCache(moveCache(cards));
    await host.panel.load();
    return host;
  };
  const host = await scene();
  const tree = host.render();
  const openTabs = (drawn, card) => buttonsIn(boardCardOf(drawn, card)).filter((button) => nameOf(button) === 'Open tab');

  for (const [card, name, step, elapsed, spins, tab, why] of /** @type {[number, string, number, string | null, boolean, boolean, string][]} */ ([
    [10, 'Building', 2, '3h 12m', true, true, 'a working job'],
    [11, 'Proof ready', 3, '42m', true, true, 'a job that reached its proof'],
    [12, 'Merging', 4, '5m', false, true, 'an idle job on a card in review'],
    [13, 'Building', 2, null, true, false, 'a terminal with no job labels'],
    [14, 'Building', 2, null, true, false, 'a job that names another card'],
  ])) {
    const drawn = boardCardOf(tree, card);
    assert.deepEqual(nodesOf(drawn, 'progress').map(labelOf), [`Step ${step} of 4, ${name}`], `${why}: card ${card}'s four-step bar`);
    assertInOrder(strings(drawn), [`#${card}`, ...(elapsed === null ? [] : [elapsed]), `Card ${card}`, name, ...(tab ? ['Open tab'] : [])],
      `${why}: card ${card}`);
    assert.equal(strings(drawn).filter((text) => text === name).length, 1, `${why}: card ${card} says ${name} once, with no state chip`);
    assert.equal(strings(drawn).some((text) => /^(\d+h )?\d+m$/.test(text)), elapsed !== null, `${why}: card ${card} draws a time only for its own job`);
    const spinners = nodesOf(drawn, 'svg').filter((node) => node.path === SPINNER);
    assert.equal(spinners.length, spins ? 1 : 0, `${why}: card ${card} draws the spinner only while its agent works`);
    for (const spinner of spinners) {
      assert.deepEqual([lastCall(spinner, 'size'), lastCall(spinner, 'text_color'), lastCall(spinner, 'spin')], [12, mockup.working, 900],
        `card ${card}: the spinner is 12 in working`);
      const parents = new Map(walk(drawn));
      let labelled = spinner;
      while (labelled !== drawn && labelOf(labelled) === undefined) labelled = parents.get(labelled);
      assert.ok(labelled !== drawn && labelOf(labelled) === 'Building now', `card ${card}: the spinner is named Building now`);
    }
    assert.equal(openTabs(tree, card).length, tab ? 1 : 0, `${why}: card ${card} ${tab ? 'offers' : 'offers no'} Open tab`);
  }
  assert.ok(strings(boardCardOf(tree, 8)).includes('Awaiting your yes'), 'a card awaiting a yes keeps its chip');

  const face = boardCardOf(tree, 10);
  assert.deepEqual([sizeOf(face, '3h 12m'), colourOf(face, '3h 12m')], [11, mockup.dim], 'the elapsed time is 11 in dim');
  assert.deepEqual(pathTo(face, '3h 12m').flatMap((node) => called(node, 'font_family')).at(-1), ['Fira Code'], 'the elapsed time is monospace');
  assert.deepEqual([sizeOf(face, 'Building'), colourOf(face, 'Building')], [11, mockup.muted], 'the step name is 11 muted');
  const [open] = openTabs(tree, 10);
  assert.deepEqual([lastCall(open, 'h'), lastCall(open, 'bg'), lastCall(open, 'border_color')], [24, mockup.raised, mockup.muted],
    'Open tab is 24 high, raised, outlined in muted');
  assert.equal(sizeOf(open, 'Open tab'), 11.5, 'Open tab is 11.5');
  assert.ok(pathTo(open, 'Open tab').some((node) => called(node, 'font_medium').length > 0), 'Open tab is medium');

  const marked = boardCardOf(tree, 16);
  const toggle = switchOf(tree, 16);
  assert.ok(drawOrder(tree, toggle) < drawOrder(tree, openTabs(tree, 16)[0]), 'Show me first stands left of Open tab');
  assert.equal(called(toggle, 'ml_auto').length, 0, "Show me first is not pushed to the row's end");
  assert.ok(nodesOf(marked, 'progress').length === 1, 'the marked card draws its bar too');

  await host.click(openTabs(host.render(), 11)[0]);
  assert.deepEqual(host.runs, [['space.select', { id: 'space-2' }], ['tab.select', { id: 'tab-2' }], ['pane.focus', { terminal: 't2' }]],
    "Open tab goes to its job's tab");
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'and opens no sheet');

  const gone = await scene();
  const [stale] = openTabs(gone.render(), 11);
  gone.agentList = [];
  await gone.click(stale);
  assert.deepEqual(gone.runs, [], 'with its session gone since the drawing, the press runs nothing');

  // A helper with no job labels works in card 11's worktree beside its job, after it in Herdr's list.
  const helped = await scene();
  const helper = { ...jobOn('t7', 11, 1), labels: {} };
  helped.terminalList = [...terminalsOf, helper];
  helped.agentList = [...helped.agentList, herdrAgent('t7', 'working', 7)];
  const [left] = openTabs(helped.render(), 11);
  helped.terminalList = helped.terminalList.filter((terminal) => terminal.address !== 't2');
  helped.agentList = helped.agentList.filter((agent) => agent.address !== 't2');
  const redrawn = boardCardOf(helped.render(), 11);
  assert.deepEqual([nodesOf(redrawn, 'svg').filter((node) => node.path === SPINNER).length, strings(redrawn).includes('42m')], [1, false],
    "with its job gone, the card's spinner is the helper's and no job's time is drawn");
  await helped.click(left);
  assert.deepEqual(helped.runs, [], "with its job gone since the drawing and a helper left in its worktree, the press runs nothing");
});

// new behaviour
test('a merged Board entry says when its record disagrees, was not read or is not checked yet', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  const merges = ['4', '3', '2', '1'].map((digit, at) => mergeOf(digit.repeat(40), `Merge number ${at + 1} (#${20 + at})`, `09:${digit}0`));
  const [disagrees, agrees, unread, failing] = merges;
  const reports = new Map([
    [mergeKey(disagrees), { outcome: 'disagrees', level: 'always', holds: ['a change'] }],
    [mergeKey(agrees), {}],
    [mergeKey(unread), { outcome: 'unread', level: undefined, cause: 'its card could not be read', lasting: true }],
  ]);
  const host = await boardScene('/repos/a', mergeCache(merges), (_program, args) => {
    if (args[1] !== 'report') return OK;
    const fields = reports.get(args[2]);
    if (fields === undefined) return { code: 1, stdout: '', stderr: 'queue: no\n' };
    return { code: 0, stdout: `${JSON.stringify(reportDocument({ sha: args[2].slice(args[2].lastIndexOf('@') + 1), ...fields }))}\n`, stderr: '' };
  });
  Object.assign(host, GRAPHITE_SCENE);
  const BADGES = ['Disagrees', 'Record not read', 'Record not checked yet'];
  const entryOf = (merge) => nodeWithId(host.render(), `${BOARD_ID}merged-entry-${merge.sha}`);
  const badgesOf = (merge) => strings(entryOf(merge)).filter((text) => BADGES.includes(text));

  await host.click(nodeWithId(host.render(), `${BOARD_ID}merged-more`));
  assert.deepEqual(merges.map(badgesOf), merges.map(() => ['Record not checked yet']), 'before any report is read, each entry says so');
  await readCache(host);
  assert.deepEqual(merges.map(badgesOf), [['Disagrees'], [], ['Record not read'], ['Record not checked yet']],
    'a record that does not add up, one that does, one that could not be read and one whose report failed');

  const entry = entryOf(disagrees);
  assert.deepEqual([colourOf(entry, 'Disagrees'), sizeOf(entry, 'Disagrees')], [MOCKUP_SHADES.graphite.blocked, 10.5], 'Disagrees is 10.5 in blocked');
  assert.ok(pathTo(entry, 'Disagrees').some((node) => tooltipOf(node) === 'Merged, but its record does not add up'), 'Disagrees says what it means');
  for (const [merge, badge] of /** @type {const} */ ([[unread, 'Record not read'], [failing, 'Record not checked yet']])) {
    assert.deepEqual([colourOf(entryOf(merge), badge), sizeOf(entryOf(merge), badge)], [mockup.muted, 10.5], `${badge} is 10.5 muted`);
  }
  assertInOrder(flowOf(nodeWithId(host.render(), `${BOARD_ID}merged-line-${disagrees.sha}`)), ['New', disagrees.time, 'Disagrees', 'Mark seen'],
    'the badge follows the time');
});

// new behaviour
test('a parked Needs you entry on the Board names its machine, comes last and is not counted', async () => {
  const items = [queueItem('merge', 5, { elsewhere: 'studio' }), queueItem('failure', 7), queueItem('merge', 9)];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards: [boardOf('a', [boardCard(5, 'Ship five', 'Awaiting push', 1, { waitsOn: 'merge' }),
    boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' }), boardCard(9, 'Ship nine', 'Awaiting push', 2, { waitsOn: 'merge' })])] });
  Object.assign(host, GRAPHITE_SCENE);
  const tree = host.render();
  const column = boardColumnOf(tree, 'needs');
  const prefix = `${BOARD_ID}needs-entry-`;
  assert.deepEqual([...walk(column)].map(([node]) => node.elementId).filter((id) => id?.startsWith(prefix)),
    [7, 9, 5].map((card) => `${prefix}${keyOf(card)}`), 'the parked entry comes last');
  assert.deepEqual(strings(column).slice(0, 2), ['NEEDS YOU', '2'], 'it is not counted');
  assert.equal(flatText(projectTrigger(tree)), 'a (2)', 'nor by the dropdown');

  const parked = nodeWithId(column, `${prefix}${keyOf(5)}`);
  assert.ok(strings(parked).includes('Parked on studio'), `it names its machine: ${strings(parked).join(' | ')}`);
  assert.ok(called(parked, 'border_dashed').length > 0, 'it is dashed');
  assert.deepEqual([lastCall(parked, 'border_color'), lastCall(parked, 'bg')], [MOCKUP.graphite.muted, MOCKUP.graphite.canvas], 'in muted on canvas');
  assert.deepEqual(buttonsIn(parked).map((button) => button.elementId), [`${BOARD_ID}needs-${keyOf(5)}`], 'it has its opener and no footer control');
  assert.ok(buttonsIn(nodeWithId(column, `${prefix}${keyOf(9)}`)).length > 1, 'a waiting entry held here keeps its footer control');
});

// The side sheet's expectations below are written by hand from card #415's criteria 3, 5 and 6 and the plan's Visual direction, Side
// Sheet: its words, places and roles, and the queue commands its controls run.
const RECEIPTS_CHANGED = "Test receipts not read: this card's proof changed";
const NEXT_VERSION = { head: '3'.repeat(40), identity: `${'4'.repeat(40)},${'5'.repeat(40)}` };
const NO_DIFF = { unread: 'the saved write-up has no diff' };
const proofCall = (card, { head, identity }) => queueCall('proof', keyOf(card), head, identity);
const proofCalls = (host) => ran(host).filter(({ args }) => args[1] === 'proof');
const proofReply = (receipts) => printed({ format: 1, receipts, diff: NO_DIFF });
/** @type {(reply: (args: string[]) => ExecResult | Promise<ExecResult>) => Exec} */
const proofExec = (reply) => (_program, args) => (args[1] === 'proof' ? reply(args) : OK);
// The receipts of one passing run, whose row is its label, badge and command.
const passing = (label) => proofReply(receiptsOf([receiptLine({ label })]));
const passingRow = (label) => ['Test results', label, 'exit 0', 'node --test'];
const PROOF_CHECKS = ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'];
const waitingMerge = (card, fields) => queueItem('merge', card, { decisionCard: ['Ship it.', ...PROOF_CHECKS].join('\n'), ...DELIVER_VERSION, ...fields });
const waitingCard = (card, order = 1, fields = {}) => boardCard(card, `Ship ${card}`, 'Awaiting push', order, { waitsOn: 'merge', ...fields });
const sheetScenes = /** @type {[string, (cache: object, exec?: Exec) => Promise<PanelHost>, (tree: any, card: number) => any][]} any because an element is the stub's own untyped record */ ([
  ['the Floor', (cache, exec) => floorScene(cache, exec), cardTileOf],
  ['the Board', (cache, exec) => boardScene('/repos/a', cache, exec), titleOf],
]);
const sheetButtons = (host, name) => buttonsIn(nodeWithId(host.render(), SHEET_ID)).filter((button) => nameOf(button) === name);
// The Test results group's own lines. Its Try again is looked for in the whole sheet, wherever the sheet stands it.
const receiptGroup = (host) => resultsOf(host).filter((line) => line !== 'Try again');
async function readAgain(host, cache) {
  host.setCache(cache);
  await host.panel.load();
}

// new behaviour: card #415 claim 4.3, protected.
test("a waiting card's sheet shows its version's test receipts, and says so when the version changed or the read failed", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cacheOf = (items, cards = [waitingCard(5)]) => moveCache(cards, {}, items);
  const lines = [
    receiptLine({ label: 'lint', command: '["npm","run","lint"]' }),
    receiptLine({ label: 'red run', command: '["node","--test","a.test.mjs"]', outcome: 'exit 1' }),
    receiptLine({ label: 'slow run', command: '["node","slow.mjs"]', outcome: 'timed out after 60s', extra: 'tests=unread | ' }),
    receiptLine({ label: 'broken', command: '[' }),
  ];
  const rows = ['lint', 'exit 0', 'npm run lint', 'red run', 'exit 1', 'node --test a.test.mjs', 'slow run', 'timed out after 60s', 'node slow.mjs'];
  for (const [name, scene, opener] of sheetScenes) {
    const held = Promise.withResolvers();
    const host = await scene(cacheOf([waitingMerge(5)]), proofExec(() => held.promise));
    assert.deepEqual(proofCalls(host), [], `${name}: no proof is read before the sheet opens`);
    const opening = host.click(opener(host.render(), 5));
    assert.deepEqual(receiptGroup(host), ['Test results', 'Reading test receipts'], `${name}: the group says it is reading`);
    held.resolve(proofReply(receiptsOf(lines)));
    await opening;
    // The non-zero note and the unread count stand under the rows, as on a merge's sheet.
    assert.deepEqual(receiptGroup(host), ['Test results', ...rows, NON_ZERO_NOTE, '1 receipt line not read'], `${name}: the rows alone, the check lines standing above`);
    const body = bodyOf(host);
    assert.ok(badgeColoursOf(body, 'exit 0').some(inDone), `${name}: exit 0 is in done`);
    for (const word of ['exit 1', 'timed out after 60s']) {
      const colours = badgeColoursOf(body, word);
      assert.ok(!colours.some(inDone) && colours.some((colour) => colour.startsWith('muted')), `${name}: ${word} is neutral: ${colours}`);
    }
    for (const command of ['npm run lint', 'node --test a.test.mjs', 'node slow.mjs']) {
      assert.ok([...walk(body)].some(([node]) => tooltipOf(node) === command), `${name}: ${command} is whole in its tooltip`);
    }
    await host.task((cx) => host.panel.refresh(cx));
    await readAgain(host, cacheOf([waitingMerge(5)]));
    host.render();
    assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION)], `${name}: one proof read, of the version shown, whatever is refreshed or redrawn`);
    assert.deepEqual(receiptGroup(host).slice(0, 4), ['Test results', ...rows.slice(0, 3)], `${name}: a read of the same version keeps its receipts`);
  }

  const [, [, onBoard]] = sheetScenes;
  const opened = async (reply, items = [waitingMerge(5)]) => {
    const host = await onBoard(cacheOf(items), proofExec(reply));
    await host.click(titleOf(host.render(), 5));
    return host;
  };

  // Another repository's text is drawn as it is written.
  const label = '![x](https://attacker.example/x.png) [open](https://attacker.example)';
  const command = '<img src="https://attacker.example/y.png"> https://attacker.example/z';
  const hostile = await opened(() => proofReply(receiptsOf([receiptLine({ label, command: JSON.stringify([command]) })])));
  assert.deepEqual(receiptGroup(hostile), ['Test results', label, 'exit 0', command], 'the text is drawn whole');
  for (const text of [label, command]) {
    const path = pathTo(bodyOf(hostile), text);
    assert.ok(path.every((node) => node.kind !== 'markdown' && node.kind !== 'button' && node.linkClick === null), `${text} is no markdown, press or link`);
  }

  // Each absent, partial or failed read, in its own words.
  const absent = "the saved write-up's test receipts cannot be told from its other text";
  for (const [name, reply, expected] of /** @type {[string, ExecResult, string[]][]} */ ([
    ['none recorded', proofReply({ unread: 'the saved write-up has no test receipts' }), ['Test receipts not recorded']],
    ['not told apart', proofReply({ unread: absent }), [`Test receipts not read: ${absent}`]],
    ['no receipt line', proofReply(receiptsOf(['Prose.'])), ['No command receipt in the saved test receipts']],
    ['cut by the reader', proofReply({ text: receiptLine({ label: 'lint' }), lines: 90, shown: 40 }), [...passingRow('lint').slice(1), 'First 40 of 90 lines shown.']],
    ['unreadable output', { ...OK, stdout: 'not a proof' }, ['Test receipts not read: the queue printed a proof this panel cannot read']],
  ])) {
    assert.deepEqual(receiptGroup(await opened(() => reply)), ['Test results', ...expected], `${name}: the group says so`);
  }
  const failed = receiptGroup(await opened(() => refusedWith('the saved write-up is gone')));
  assert.ok(failed.some((line) => line.startsWith('Test receipts not read: ') && line.includes('the saved write-up is gone')), `a failed run names its cause: ${failed.join(' | ')}`);

  // A merge with no whole version is not read, and gives the Test log's own cause.
  const fact = 'its evidence comment was not found';
  for (const [name, fields, cause] of /** @type {[string, object, string][]} */ ([
    ['no head or identity', { head: undefined, identity: undefined }, 'the saved queue does not name its version'],
    ['no identity', { identity: undefined }, 'the saved queue does not name its version'],
    ['proof missing', { missing: { fact, next: 'Publish it again' } }, fact],
  ])) {
    const host = await opened(() => passing('never asked'), [waitingMerge(5, fields)]);
    assert.deepEqual(receiptGroup(host), ['Test results', `Test receipts not read: ${cause}`], `${name}: the group gives the cause`);
    assert.deepEqual(proofCalls(host), [], `${name}: no proof is read`);
  }

  // A version that changes, after the reply or while it is read, by its head or its identity alone.
  const only = (field) => ({ ...DELIVER_VERSION, [field]: NEXT_VERSION[field] });
  for (const next of [only('head'), only('identity')]) {
    for (const reading of [false, true]) {
      const why = `${next.head === DELIVER_VERSION.head ? 'identity' : 'head'} alone, ${reading ? 'while it is read' : 'after the reply'}`;
      const first = Promise.withResolvers();
      const host = await onBoard(cacheOf([waitingMerge(5)]),
        proofExec((args) => (args[3] === next.head && args[4] === next.identity ? passing('new run') : first.promise)));
      const opening = host.click(titleOf(host.render(), 5));
      if (!reading) {
        first.resolve(passing('old run'));
        await opening;
        assert.deepEqual(receiptGroup(host), passingRow('old run'), `${why}: the first version's receipts`);
      }
      await readAgain(host, cacheOf([waitingMerge(5, next)]));
      assert.deepEqual(receiptGroup(host), ['Test results', RECEIPTS_CHANGED], `${why}: the old receipts are not drawn`);
      if (reading) {
        first.resolve(passing('old run'));
        await opening;
        assert.deepEqual(receiptGroup(host), ['Test results', RECEIPTS_CHANGED], `${why}: nor when they land late`);
      }
      assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION)], `${why}: the new version is not read of its own accord`);
      const again = sheetButtons(host, 'Try again');
      assert.equal(again.length, 1, `${why}: one Try again`);
      assertSheetControl(again[0], `${why}: Try again`);
      await host.click(again[0]);
      assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION), proofCall(5, next)], `${why}: Try again reads the new version`);
      assert.deepEqual(receiptGroup(host), passingRow('new run'), `${why}: and draws its receipts`);
    }
  }

  // Try again pressed while the first version is still read, each reply landing in turn.
  const older = Promise.withResolvers();
  const newer = Promise.withResolvers();
  const both = await onBoard(cacheOf([waitingMerge(5)]), proofExec((args) => (args[3] === NEXT_VERSION.head ? newer : older).promise));
  const opening = both.click(titleOf(both.render(), 5));
  await readAgain(both, cacheOf([waitingMerge(5, NEXT_VERSION)]));
  const [retry] = sheetButtons(both, 'Try again');
  assert.ok(retry, 'a version that changes while the first is read offers Try again');
  const retrying = both.click(retry);
  older.resolve(passing('old run'));
  await nextTurn();
  assert.deepEqual(receiptGroup(both), ['Test results', 'Reading test receipts'], "the first version's late reply leaves the second still being read");
  newer.resolve(passing('new run'));
  await Promise.all([opening, retrying]);
  assert.deepEqual(receiptGroup(both), passingRow('new run'), "and the second version's own reply is drawn");
  assert.deepEqual(proofCalls(both), [proofCall(5, DELIVER_VERSION), proofCall(5, NEXT_VERSION)], 'each version is read once');

  // A waiting merge that first shows in a read after the sheet opened.
  const running = boardCard(5, 'Ship 5', 'In progress', 1);
  const late = await onBoard(cacheOf([], [running]), proofExec(() => passing('late run')));
  await late.click(titleOf(late.render(), 5));
  await readAgain(late, cacheOf([waitingMerge(5)]));
  assert.deepEqual([receiptGroup(late), proofCalls(late)], [['Test results', RECEIPTS_CHANGED], []], 'a merge that arrives later is not read of its own accord');
  const [ask] = sheetButtons(late, 'Try again');
  assert.ok(ask, 'and offers Try again');
  await late.press('escape');
  await late.click(ask);
  assert.deepEqual(proofCalls(late), [], 'a Try again left from a closed sheet reads nothing');
  await late.click(titleOf(late.render(), 5));
  assert.deepEqual([receiptGroup(late), proofCalls(late)], [passingRow('late run'), [proofCall(5, DELIVER_VERSION)]], 'opened again, the sheet reads it');

  // A reply that lands after its sheet closed is dropped, whether the same card or another was opened since.
  for (const [then, version] of /** @type {[number, { head: string, identity: string }][]} */ ([[5, DELIVER_VERSION], [6, NEXT_VERSION]])) {
    /** @type {PromiseWithResolvers<ExecResult>[]} */
    const replies = [];
    const host = await onBoard(cacheOf([waitingMerge(5), waitingMerge(6, NEXT_VERSION)], [waitingCard(5), waitingCard(6, 2)]),
      proofExec(() => { replies.push(Promise.withResolvers()); return /** @type {PromiseWithResolvers<ExecResult>} */ (replies.at(-1)).promise; }));
    const first = host.click(titleOf(host.render(), 5));
    await host.press('escape');
    const second = host.click(titleOf(host.render(), then));
    assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION), proofCall(then, version)], `card ${then} opened since: each opening reads once`);
    replies[0].resolve(passing('earlier run'));
    await nextTurn();
    assert.deepEqual(receiptGroup(host), ['Test results', 'Reading test receipts'], `card ${then} opened since: the earlier reply is dropped`);
    replies[1].resolve(passing('own run'));
    await Promise.all([first, second]);
    assert.deepEqual(receiptGroup(host), passingRow('own run'), `card ${then} opened since: its own reply is drawn`);
  }

  // Where the group does not belong.
  const quiet = await onBoard(moveCache([boardCard(1, 'Later', 'Backlog', 1), boardCard(2, 'Proposed: An idea', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(4, 'Next up', 'Ready', 1), waitingCard(5, 1, { unread: 'comments unavailable' })], {}, [queueItem('suggested', 2, { scope: 'Build it.' }), waitingMerge(5)]));
  for (const [card, why] of /** @type {[number, string][]} */ ([[1, 'a Backlog card'], [2, 'a suggestion'], [4, 'a Ready card'], [5, 'a card whose details were not read']])) {
    await quiet.click(titleOf(quiet.render(), card));
    assert.ok(!strings(bodyOf(quiet)).includes('Test results'), `${why} draws no Test results group`);
    if (card !== 5) assert.deepEqual(proofCalls(quiet), [], `${why} reads no proof`);
    await quiet.press('escape');
  }
  const handled = await opened(() => passing('its run'));
  assert.deepEqual(receiptGroup(handled), passingRow('its run'), 'a waiting merge shows its receipts');
  await handled.click(named(nodeWithId(handled.render(), SHEET_ID), 'Put aside'));
  assert.ok(!strings(bodyOf(handled)).includes('Test results'), 'and once it was handled it draws no Test results group');
});

// new behaviour: card #415 claim 4.4, protected.
test("ANTI-REGRESSION: in the side sheet only the Board's Move to Ready marks a card ready, and no control merges or pushes", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1), showFirst: false }),
    boardCard(2, 'Proposed: An idea', 'Backlog', 2, { waitsOn: 'suggested', version: versionOf(2), showFirst: false }),
    boardCard(3, 'Placeless', null, 1, { version: versionOf(3), showFirst: false }),
    boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4), showFirst: true }),
    boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6), showFirst: false }),
    boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8), showFirst: true }),
    boardCard(7, 'Landing', 'In review', 1, { version: versionOf(7), showFirst: false }),
    waitingCard(5, 1, { version: versionOf(5), showFirst: false }),
  ];
  const cache = moveCache(cards, {}, [waitingMerge(5), queueItem('suggested', 2, { scope: 'Build the idea.' })]);
  // The Floor draws no Backlog card, so its sheet of one is opened while the card is in Ready and kept through the next read.
  const early = moveCache(cards.map((card) => (['Backlog', null].includes(card.column) ? { ...card, column: 'Ready' } : card)), {}, cache.items);
  const openedOn = async (name, card) => {
    const [, scene, opener] = /** @type {typeof sheetScenes[number]} */ (sheetScenes.find(([found]) => found === name));
    const host = await scene(name === 'the Floor' ? early : cache, proofExec(() => passing('its run')));
    await host.click(opener(host.render(), card));
    await readAgain(host, cache);
    host.calls.length = 0;
    return host;
  };
  const sheetOf = (host) => nodeWithId(host.render(), SHEET_ID);

  // Every enabled control in the sheet of every card is pressed, each in a fresh scene, and what the press started is settled.
  const presses = [];
  for (const [name] of sheetScenes) {
    for (const { card } of cards) {
      const first = sheetOf(await openedOn(name, card));
      assert.equal(labelOf(first), `a card #${card}`, `${name}: card ${card}'s sheet is open`);
      for (const [index, control] of buttonsIn(first).map(accessibleName).entries()) {
        const host = await openedOn(name, card);
        const button = buttonsIn(sheetOf(host))[index];
        assert.equal(accessibleName(button), control, `${name}, card ${card}: ${control} is drawn again in its place`);
        await host.task((cx) => { if (button.click !== null && !isDisabled(button)) button.click({}, cx); });
        presses.push({ name, card, control, host });
      }
      for (const [index, control] of switchesIn(first).map(labelOf).entries()) {
        const host = await openedOn(name, card);
        await pressSwitch(host, switchesIn(sheetOf(host))[index]);
        presses.push({ name, card, control, host });
      }
    }
  }

  const calls = (command) => presses.flatMap(({ name, card, control, host }) => ran(host).filter(({ args }) => args[1] === command)
    .map((call) => ({ name, card, control, call })));
  const move = (card, control, kind) => ({ name: 'the Board', card, control, call: queueCall('move', keyOf(card), kind, versionOf(card)) });
  assert.deepEqual(calls('move'), [
    move(1, 'Move card 1 to Ready', 'ready'), move(3, 'Move card 3 to Ready', 'ready'), move(4, 'Move card 4 back to Backlog', 'backlog'),
    move(6, 'Move card 6 back to Backlog', 'backlog'), move(6, 'Move card 6 up to place 1', 'up'),
  ], "only the Board's sheet moves a card, its own card alone, at its drawn version");
  const readying = presses.filter(({ host }) => ran(host).some(({ args }) => args.some((arg) => /ready/i.test(arg))));
  assert.deepEqual(readying.map(({ name, control }) => [name, control]), [['the Board', 'Move card 1 to Ready'], ['the Board', 'Move card 3 to Ready']],
    'only Move to Ready on a card in Backlog sends ready');
  assert.deepEqual(calls('show-first').map(({ name, card }) => [name, card]).sort(), [4, 5, 6, 7, 8].map((card) => ['the Board', card]),
    "the presses reached the Board sheet's Show me first");
  // An answer to the merge or the suggestion that waits is the owner's own; no other card's sheet sends one.
  for (const { name, card, control, call } of calls('act')) {
    assert.ok([2, 5].includes(card) && call.args[2] === keyOf(card), `${name}: ${control} answers only card ${card}'s own waiting item`);
  }
  for (const { name, card, control, host } of presses) {
    const why = `${name}, card ${card}: ${control}`;
    for (const { program, args } of ran(host)) {
      assert.deepEqual([program, args[0]], ['node', `${HOME}/mods/fabraik-queue/queue.mjs`], `${why}: every command runs queue.mjs`);
      assert.ok([...QUEUE_COMMANDS, 'move'].includes(args[1]), `${why}: queue.mjs ${args[1]} is a panel command`);
      if (args[1] !== 'act') for (const arg of args) assert.doesNotMatch(arg, /merge|push|approve/i, `${why}: no argument names a merge, push or approval: ${arg}`);
    }
    for (const [run] of host.runs) assert.ok(!SPACE_COMMANDS.includes(run), `${why}: a press runs no Herdr ${run}`);
  }

  // The sheet offers what the Board's own card offers, in its words, and nothing where that card offers nothing.
  const offers = async (sceneCards, fields, card) => {
    const host = await boardScene('/repos/a', moveCache(sceneCards, fields));
    await host.click(titleOf(host.render(), card));
    return moveNames(sheetOf(host));
  };
  const orderUnread = { orderUnread: 'the order file was not readable' };
  const unread = MOVE_CARDS.map((card) => ({ ...card, unread: 'comments unavailable' }));
  for (const [why, sceneCards, fields, card, expected] of /** @type {[string, object[], object, number, string[]][]} */ ([
    ['an old reader', MOVE_CARDS, { moves: undefined }, 1, []], ['an old reader', MOVE_CARDS, { moves: undefined }, 6, []],
    ['an order not read', MOVE_CARDS, orderUnread, 1, []], ['an order not read', MOVE_CARDS, orderUnread, 6, ['Move card 6 back to Backlog']],
    ['details not read', unread, {}, 1, []], ['details not read', unread, {}, 6, []],
    ['a proposal', MOVE_CARDS, {}, 2, []], ['a running card', MOVE_CARDS, {}, 8, []],
  ])) assert.deepEqual(await offers(sceneCards, fields, card), expected, `${why}: card ${card}'s sheet`);

  const words = async (card) => {
    const host = await openedOn('the Board', card);
    const foot = sheetFootOf(host.render());
    const moves = buttonsIn(foot).filter((button) => MOVE_NAME.test(accessibleName(button)));
    for (const button of moves) {
      assert.ok(!isDisabled(button), `card ${card}: ${accessibleName(button)} is on`);
      const [toggle] = switchesIn(foot);
      if (toggle) assert.ok(drawOrder(foot, button) < drawOrder(foot, toggle), `card ${card}: ${accessibleName(button)} stands above Show me first`);
    }
    return moves;
  };
  const [ready] = await words(1);
  assertSheetControl(ready, 'Move to Ready');
  assert.deepEqual([nameOf(ready), (await words(4)).map(nameOf), (await words(6)).map(nameOf)], ['Move to Ready →', ['Backlog'], ['Backlog', 'Move up']],
    'the moves have the Board card\'s words');

  // A press keeps the keyboard in the sheet, holds every move off while it runs and while its line shows, and says how it went.
  const sheetMove = (host, name) => named(sheetOf(host), name);
  const held = Promise.withResolvers();
  const host = await boardScene('/repos/a', cache, (_program, args) => (args[1] === 'move' ? held.promise : OK));
  await host.click(titleOf(host.render(), 1));
  const sheetIds = buttonsIn(sheetOf(host)).map((button) => button.elementId);
  const boardMoves = buttonsIn(host.render()).filter((button) => MOVE_NAME.test(accessibleName(button)) && !sheetIds.includes(button.elementId));
  assert.equal(boardMoves.length, 5, "the Board's own five move controls are drawn beneath, with ids apart from the sheet's");
  for (const button of boardMoves) assert.ok(isDisabled(button), `${accessibleName(button)} is off beneath the sheet`);
  const left = sheetMove(host, 'Move card 1 to Ready');
  const pressing = host.click(left);
  assert.ok(isDisabled(sheetMove(host, 'Move card 1 to Ready')), 'the move is off while it runs');
  held.resolve(OK);
  await pressing;
  assert.ok(strings(sheetOf(host)).includes(MOVED_TO_READY), `the sheet says it moved: ${strings(sheetOf(host)).join(' | ')}`);
  assert.ok(isDisabled(sheetMove(host, 'Move card 1 to Ready')), 'the move is off while its line shows');
  assert.ok(trackedFocused(sheetOf(host)), 'the keyboard stays in the sheet');
  assert.ok(!trackedFocused(titleOf(host.render(), 1)), "and does not go to the Board card's title");

  const refusal = 'card 1 changed since the panel drew it: refresh the queue';
  const refused = await boardScene('/repos/a', cache, (_program, args) => (args[1] === 'move' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
  await refused.click(titleOf(refused.render(), 1));
  await refused.click(sheetMove(refused, 'Move card 1 to Ready'));
  assert.ok(strings(sheetOf(refused)).includes(`Move to Ready failed: ${refusal}`), 'the sheet names a refused move');
  assert.ok(trackedFocused(sheetOf(refused)), 'the keyboard stays in the sheet after a refusal');

  const closed = await openedOn('the Board', 1);
  const stale = sheetMove(closed, 'Move card 1 to Ready');
  await closed.press('escape');
  await closed.click(stale);
  await closed.click(titleOf(closed.render(), 4));
  await closed.click(stale);
  assert.deepEqual(ran(closed).filter(({ args }) => args[1] === 'move'), [], 'a move left from a sheet since closed or replaced runs nothing');

  // A press approves only the version it was drawn at: the queue refuses that one once the card changed.
  const changed = await openedOn('the Board', 1);
  const drawn = sheetMove(changed, 'Move card 1 to Ready');
  await readAgain(changed, moveCache(cards.map((card) => (card.card === 1 ? { ...card, version: CHANGED } : card)), {}, cache.items));
  await changed.click(drawn);
  assert.deepEqual(ran(changed).filter(({ args }) => args[1] === 'move' && args[4] !== versionOf(1)), [], 'a move drawn before the card changed never sends its newer version');
});

// new behaviour: card #415 claim 4.6.
test("Open full proof in a waiting card's sheet opens Decisions at that card", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const PROOF = 'Open full proof in Decisions';
  const asking = boardCard(3, 'Asks', 'In progress', 1, { waitsOn: 'question' });
  const question = queueItem('question', 3);
  for (const [name, scene, opener] of sheetScenes) {
    for (const [why, fields] of /** @type {[string, object][]} */ ([
      ['a complete proof', {}], ['no named version', { head: undefined, identity: undefined }],
      ['proof missing', { missing: { fact: 'its evidence comment was not found', next: 'Publish it again' } }],
    ])) {
      const cache = moveCache([asking, waitingCard(5), boardCard(8, 'Running', 'In progress', 2)], {}, [question, waitingMerge(5, fields)]);
      const open = async (card) => {
        const host = await scene(cache, proofExec(() => passing('its run')));
        await host.click(opener(host.render(), card));
        return host;
      };
      const host = await open(5);
      const [button] = sheetButtons(host, PROOF);
      assert.ok(button, `${name}, ${why}: the sheet offers the full proof: ${buttonsIn(nodeWithId(host.render(), SHEET_ID)).map(nameOf).join(' | ')}`);
      assert.equal(nameOf(buttonsIn(sheetFootOf(host.render())).at(-1)), PROOF, `${name}, ${why}: it is the foot's last control`);
      assertSheetControl(button, `${name}, ${why}: ${PROOF}`);
      await host.click(button);
      assert.deepEqual(host.overlays, [viewSpec('decisions', undefined, { fresh: true, item: keyOf(5) })], `${name}, ${why}: it opens Decisions at its card`);

      const closed = await open(5);
      const [left] = sheetButtons(closed, PROOF);
      await closed.press('escape');
      await closed.click(left);
      assert.deepEqual(closed.overlays, [], `${name}, ${why}: once its sheet closed it opens nothing`);
      for (const card of [3, 8]) assert.deepEqual(sheetButtons(await open(card), PROOF), [], `${name}, ${why}: card ${card}, with no merge waiting, offers none`);
    }
  }

  const items = [question, waitingMerge(5), waitingMerge(6)];
  const { props } = viewSpec('decisions', undefined, { fresh: true, item: keyOf(6) });
  const selectedIn = async (shown) => {
    const host = await loadPanel(OK, props);
    host.setCache(panelCache(shown));
    await host.panel.load();
    const tree = host.render();
    return shown.map(({ key }) => key).filter((key) => lastCall(railRowOf(tree, key), 'bg') === 'selected');
  };
  assert.deepEqual(await selectedIn(items), [keyOf(6)], 'Decisions opens at the named card, which is not its first');
  const plain = await decisionsScene(panelCache(items.slice(0, 2)));
  const first = items.slice(0, 2).map(({ key }) => key).filter((key) => lastCall(railRowOf(plain.render(), key), 'bg') === 'selected');
  assert.equal(first.length, 1, 'Decisions opened with no card named selects one');
  assert.deepEqual(await selectedIn(items.slice(0, 2)), first, 'a named card no longer waiting leaves the first selected');
});
