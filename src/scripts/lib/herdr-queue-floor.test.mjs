// herdr-queue-floor.test.mjs: the panel's Floor view: its stage cells, sheets, focus, paste and runtime icons. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terminalList, element, called, isDisabled, loadPanel, flatText, walk, buttonsIn, labelOf, OK, CHANGED, keyOf, versionOf, queueItem,
  panelCache, reload, nameOf, strings, nodesOf, queueCall, ran, named, sendName, heldLine, HELD_UNREAD_LINE, LIFECYCLE_VIEWS, refreshesOf, heldReads,
  nextTurn, readOfAge, refreshControl, readHeader, DECISIONS, inRepository, decisionsScene, itemButtons, buttonOf, boxOf, hasCard, cardOf,
  selectCard, itemScene, selectedScene, DELIVER_VERSION, waitingMenu, SINGLE_QUESTION, MULTI_QUESTION, herdrAgent, READ_IN_DECISIONS, commandsRun,
  inboxScene, FLOOR, FLOOR_ID, UNREADABLE_ENTRY, floorBoard, floorCard, herdrTab, herdrSpace, herdrPane, localTime, NOON_12TH, floorScene,
  inColumnOrder, floorRows, floorGrid, floorTileFace, floorTiles, tooltipOf, colourOf, sizeOf, SHEET_ID, SHEET_CLOSE_ID, SHEET_PANEL_ID, SHEET_CARDS,
  sheetCache, nodeWithId, iconPaths, cardTileOf, hasShade, trackedFocused, onlyRefreshes, pressOutsideSheet, sheetLines, assertLines, SHEET_END_ID, CLAUDE,
  CODEX, KNOWN_AGENTS, decisionsAgentScene, boardCard, titleOf, boardScene, lastCall, declared, MOVED_TO_READY, moveCache, MOCKUP, MOCKUP_SHADES,
  GRAPHITE_SCENE, SHOW_CARDS, switchOf, sheetSwitchOf, MERGES, mergeCache, reportRead, digestOpener, SHEET_BODY_ID, SPINNER, marksIn, agentMarksIn,
  markOf, openHandled, openWaiting, handlerOf, pathTo, PASTE_KEYS, pasteWith,
  BOARD_ID, sheetFootOf, assertSheetControl } from './herdr-queue-fixtures.mjs';
/** @typedef {import('./herdr-queue-fixtures.mjs').ExecResult} ExecResult */
/** @typedef {import('./herdr-queue-fixtures.mjs').PanelHost} PanelHost */

// The card of `key` as the detail pane draws it once its rail row is pressed.
async function selectedCardOf(host, key) {
  await selectCard(host, key);
  return cardOf(host.render(), key);
}

const STAGE_NAMES = ['Suggested', 'Ready to build', 'Building', 'Awaiting your yes', 'Merged today'];

const floorHeads = (tree) => inColumnOrder(nodesOf(tree, 'table-header').flatMap((header) => nodesOf(header, 'table-head')));

function floorStageBoards() {
  return [
    floorBoard('a', {
      cards: [
        floorCard(1, 'Proposed: Add a thing', 'Backlog', { waitsOn: 'suggested' }),
        floorCard(2, 'Build it', 'Ready', { blockers: [1] }),
        floorCard(3, 'Running', 'In progress', { waitsOn: 'usage-limit' }),
        floorCard(4, 'Merging one', 'In review'),
        floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }),
        floorCard(6, 'Later', 'Backlog'),
        floorCard(7, 'Unsorted', null),
        floorCard(8, 'Ready two', 'Ready'),
        floorCard(9, 'Asked', 'In progress', { blockers: [2, 3], waitsOn: 'question' }),
      ],
      merged: [
        { sha: 'm2', at: localTime(12, 0, 1), subject: 'Merged one (#10)' },
        { sha: 'm1', at: localTime(11, 23, 59), subject: 'Old one (#11)' },
      ],
    }),
    floorBoard('b', { cards: [floorCard(4, 'Keyed', 'Ready', { blockers: [2] })] }),
  ];
}

const staleFloorCache = () => ({
  ...panelCache([]),
  refreshedAt: localTime(11, 12),
  boards: [floorBoard('k', { merged: [{ sha: 'k1', at: localTime(11, 8), subject: 'Merged yesterday (#3)' }] })],
});

test('the Floor places every card of every project in the cell of its stage', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene({ ...panelCache([]), boards: floorStageBoards() });
  const tree = host.render();
  assert.deepEqual(floorGrid(tree), [
    [
      ['a', 'No Herdr space for this project', '4 need you', 'Open board →'],
      ['Suggested card', '#1', 'Add a thing'],
      ['#2', 'Build it', 'Blocked: waits for 1', '#8', 'Ready two'],
      ['Stopped at a usage limit', '#3', 'Running', 'Building', '#4', 'Merging one', 'Merging', 'Blocking question', '#9', 'Asked', 'Building', 'Blocked: waits for 2, 3'],
      ['Merge awaiting your yes', '#5', 'Ship it'],
      ['New', '00:01', 'Merged one (#10)'],
    ],
    [['b', 'No Herdr space for this project', 'Nothing for you', 'Open board →'], [], ['#4', 'Keyed', 'Blocked: waits for 2'], [], [], []],
  ], "each card in its project's row and its stage's cell in board order; Backlog, a null column and yesterday's merge are not drawn");

  const tiles = floorTiles(tree);
  const ids = ['/repos/a#1', '/repos/a#2', '/repos/a#8', '/repos/a#3', '/repos/a#4', '/repos/a#9', '/repos/a#5', '/repos/a@m2', '/repos/b#4'];
  assert.deepEqual(tiles.map((tile) => tile.elementId).sort(), ids.map((id) => `${FLOOR_ID}${id}`).sort(), 'every tile has its id, once');
  const tileOf = (id) => tiles.find((tile) => tile.elementId === `${FLOOR_ID}${id}`);
  for (const [id, tooltip] of [
    ['/repos/a#1', '#1 Add a thing'],
    ['/repos/a#2', '#2 Build it. Blocked: waits for 1'],
    ['/repos/a#9', '#9 Asked. Blocked: waits for 2, 3'],
    ['/repos/a@m2', '00:01 Merged one (#10)'],
  ]) {
    assert.equal(tooltipOf(tileOf(id)), tooltip, `${id} carries its tooltip`);
  }
  const [projectA] = floorRows(tree)[0];
  assert.ok([...walk(projectA)].some(([node]) => tooltipOf(node) === 'a'), "the project's name carries its full name as a tooltip");
  const lit = { '/repos/a#1': 'accent', '/repos/a#3': 'working', '/repos/a#9': 'ansi5', '/repos/a#5': 'ansi2' };
  for (const tile of tiles) {
    const role = lit[tile.elementId.slice(FLOOR_ID.length)];
    assert.deepEqual([called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]], role ? [role, `${role}14`] : ['border', 'raised'],
      `${tile.elementId} is ${role ? `lit in ${role}` : 'plain'}`);
  }

  const tables = nodesOf(tree, 'table');
  assert.equal(tables.length, 1, 'the Floor is one table');
  assert.equal(labelOf(tables[0]), 'Floor', 'the table root is named Floor');
  const heads = floorHeads(tree);
  assert.deepEqual(heads.map((head) => head.index), [1, 2, 3, 4, 5, 6], 'six header columns');
  assert.equal(labelOf(heads[0]), 'Project', 'column 1 is labelled Project');
  assert.deepEqual(heads.slice(1).map((head) => strings(head)[0]), STAGE_NAMES,
    'columns 2 to 6 hold the five stage names');
  assert.deepEqual(buttonsIn(tree).map((button) => button.elementId).sort(),
    [...ids.map((id) => `${FLOOR_ID}${id}`), `${FLOOR_ID}open-0`, `${FLOOR_ID}open-1`, 'fabraik-queue-view-refresh',
      ...['decisions', 'floor', 'board', 'settings'].map((view) => `fabraik-queue-view-tab-${view}`)].sort(),
    "the Floor's buttons are exactly its card and merged tiles, each project's Open board control and its header's tabs and Refresh");
  assert.equal(tileOf('/repos/a@m2').kind, 'button', 'a merged tile is a button');
  assert.deepEqual([...walk(tree)].filter(([node]) => node.keyDown).map(([node]) => node), [tree], "the Floor's one key handler is its root's");
  assert.deepEqual(host.runs, [], 'the Floor runs no Herdr command');
  assert.deepEqual(host.calls, [], 'the Floor runs no queue command');
});

test('Floor stage chips count the displayed tiles and expose incomplete reads', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = floorStageBoards();
  const stageChips = (tree) => floorHeads(tree).slice(1).map((head) => strings(head).slice(1));

  const complete = await floorScene({ ...panelCache([]), boards });
  assert.deepEqual(stageChips(complete.render()), [1, 3, 3, 1, 1].map((count) => [String(count)]),
    'the five stage headings show the hand-counted totals from both projects');

  const unread = await floorScene({
    ...panelCache([]),
    boards: [boards[0], { repository: '/repos/b', folder: '/repos/b', unreadable: 'the board read failed' }],
  });
  const unreadTree = unread.render();
  assert.ok(floorGrid(unreadTree)[1].flat().includes('Board unreadable: the board read failed'),
    'the second project names its board read failure');
  assert.deepEqual(stageChips(unreadTree), [[], [], [], [], []], 'an unread project leaves all five stage totals unknown');

  const malformed = await floorScene({ ...panelCache([]), boards: [...boards, null] });
  const malformedTree = malformed.render();
  assert.ok(strings(malformedTree).includes('Problem: board entry 3 is not one this view can read'),
    'the unreadable entry is named');
  assert.deepEqual(stageChips(malformedTree), [[], [], [], [], []], 'an unreadable entry leaves all five stage totals unknown');

  const stale = await floorScene(staleFloorCache());
  const staleTree = stale.render();
  assert.ok(floorGrid(staleTree)[0][5].includes('Not read today'), 'the merge cell names the stale read');
  assert.deepEqual(stageChips(staleTree).slice(0, 4), [['0'], ['0'], ['0'], ['0']], 'the four known empty stages show zero');
  assert.deepEqual(stageChips(staleTree).at(-1), [], 'the Merged today heading omits the stale total');
});

test('a Floor card is a button that opens its sheet over a shade', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  const tree = host.render();
  const sheet = nodeWithId(tree, SHEET_ID);
  assert.ok(sheet, 'a click on a card tile draws its sheet');
  assert.equal(called(sheet, 'role').at(-1)?.[0], 'dialog', 'the sheet is a dialog');
  assert.equal(labelOf(sheet), 'a card #2', 'the sheet is named by its folder and card');
  assert.ok(hasShade(tree), 'a chrome shade at a 99 alpha is drawn behind the sheet');
  assert.ok(trackedFocused(sheet), 'focus moves into the sheet');
  assert.equal(called(sheet, 'bg').length, 0, 'the clipping sheet itself has no fill');
  assert.equal(lastCall(nodeWithId(tree, SHEET_BODY_ID), 'bg'), 'canvas', 'the sheet body fill is canvas');
  const cardTiles = floorTiles(tree).filter((tile) => tile.elementId.includes('#'));
  assert.equal(cardTiles.length, 2, 'both card tiles are drawn');
  for (const tile of cardTiles) {
    assert.equal(tile.click, null, `${tile.elementId} takes no press while the sheet is open`);
    assert.equal(called(tile, 'tab_stop').at(-1)?.[0], false, `${tile.elementId} is no tab stop while the sheet is open`);
  }
  assert.ok(called(cardTileOf(tree, 2), 'track_focus').at(-1)?.[0], 'the opening tile tracks a handle');
  assert.deepEqual(host.runs, [], 'opening runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'opening runs no queue command but a refresh');
});

test('Esc, Close and a press outside each close the Floor sheet and give focus back to the card that opened it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  const closers = /** @type {[string, () => unknown][]} */ ([
    ['Esc', () => host.press('escape')],
    ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))],
    ['a press outside', () => pressOutsideSheet(host)],
  ]);
  for (const [name, close] of closers) {
    await host.click(cardTileOf(host.render(), 2));
    await host.press('c');
    assert.ok(nodeWithId(host.render(), SHEET_ID), `before ${name}, c leaves the sheet open`);
    await close();
    const tree = host.render();
    assert.equal(nodeWithId(tree, SHEET_ID), undefined, `${name} closes the sheet`);
    assert.ok(!hasShade(tree), `${name} removes the shade`);
    assert.ok(trackedFocused(cardTileOf(tree, 2)), `${name} gives focus back to the card that opened the sheet`);
  }
  assert.deepEqual(host.runs, [], 'the sheet runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'the sheet runs no queue command but a refresh');
});

// new behaviour
test('the overlay and the side sheet close through one x Esc control that draws no Close word', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await loadPanel(OK, { ...FLOOR, overlay: 'overlay-7' });
  host.setCache(sheetCache(SHEET_CARDS));
  await host.panel.load();
  await host.click(cardTileOf(host.render(), 2));
  const tree = host.render();
  const header = () => named(host.render(), 'Close overlay');
  const sheet = () => nodeWithId(host.render(), SHEET_CLOSE_ID);
  for (const [name, control] of Object.entries({ "the view header's Close": header(), "the sheet's Close": sheet() })) {
    assert.deepEqual(iconPaths(control), ['mods/workspace-chrome/x.svg'], `${name} is the x icon`);
    assert.equal(nameOf(control), 'Esc', `${name} draws Esc`);
    assert.equal(tooltipOf(control), 'Close (Esc)', `${name} carries the tooltip Close (Esc)`);
  }
  assert.ok(!strings(tree).includes('Close'), 'no Close word is drawn');
  assert.equal(labelOf(sheet()), 'Close', "the sheet's control is named Close");
  await host.click(sheet());
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, "the sheet's control closes the sheet");
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');
  await host.click(header());
  assert.deepEqual(host.closedOverlays, ['overlay-7'], "with the sheet closed, the view header's control closes the overlay");
});

test('a Floor sheet whose card is no longer drawn gives focus back to the Floor when it closes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  host.setCache(sheetCache(SHEET_CARDS.filter((card) => card.card !== 2)));
  await host.panel.load();
  await host.press('escape');
  assert.ok(trackedFocused(host.render()), 'the handle the Floor page tracks is focused');
});

// The sheet's content tests: every expected line is written by hand from the plan's S6 "Lines" list for each fixture,
// never read off the panel, and each is read from the sheet's own strings. Opening a sheet clicks its card's tile.
const sheetKey = (card, project = 'a') => `/repos/${project}#${card}`;
const sheetTileOf = (host, key) => floorTiles(host.render()).find((tile) => tile.elementId === `${FLOOR_ID}${key}`);

const putAside = (host, card) => itemButtons(host.render(), keyOf(card)).filter((button) => nameOf(button) === 'Put aside');

// existing behaviour: a view reads when a press, a card sheet or Read it in Decisions asks, however young and clean the saved read.
test('a Refresh press, a card sheet opening and Read it in Decisions each run a read even over a young clean snapshot', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const young = () => ({ ...panelCache([]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })] })], readStartedAt: new Date(Date.now() - 1000).toISOString() });
  const refreshes = (host) => commandsRun(host).filter((command) => command === 'refresh');

  const pressed = await floorScene(young());
  await pressed.click(named(pressed.render(), 'Refresh'));
  assert.deepEqual(refreshes(pressed), ['refresh'], 'a Refresh press runs one refresh');

  const opened = await floorScene(young());
  await opened.click(sheetTileOf(opened, sheetKey(5)));
  assert.deepEqual(refreshes(opened), ['refresh'], "a card's sheet opening runs one refresh");

  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache: null });
  await inbox.click(buttonOf(inbox.render(), deliver.key, READ_IN_DECISIONS));
  assert.equal(inbox.overlays.length, 1, 'Read it in Decisions opens the view');
  const decisions = await loadPanel(OK, inbox.overlays[0].props, { lifecycle: true });
  decisions.setCache(young());
  await decisions.started();
  assert.deepEqual(refreshes(decisions), ['refresh'], 'the view Read it in Decisions opens runs one refresh');
});

// new behaviour: a view reuses a clean read begun under 30 seconds ago, and a Board so opened still reads its merge
// reports. Expectations from card #327's narrowed criterion 2, "reuses a clean snapshot whose read began under 30 seconds
// ago and shows its read time".
test('a view opening within 30 seconds of a clean read draws it with its read time and reads nothing, and a Board so opened still reads its merge reports', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const sha = 'a'.repeat(40);
  const merged = [{ sha, at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  const read = (age) => readOfAge(age, { boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })], merged })] });
  for (const view of LIFECYCLE_VIEWS) {
    const young = await loadPanel(OK, view.props, { lifecycle: true });
    young.setCache(read(29_999));
    await young.started();
    assert.equal(refreshesOf(young).length, 0, `${view.name}: a clean read begun 29 999 ms ago is drawn and nothing is read`);
    assert.ok([...walk(young.render())].some(([node]) => flatText(node) === 'Read at 12:00'), `${view.name}: the read time is drawn`);
    if (view.props.view === 'board') {
      assert.deepEqual(ran(young).filter(({ args }) => args[1] === 'report'), [queueCall('report', `/repos/a@${sha}`)], `${view.name}: its merge's report is read`);
    }
    const old = await loadPanel(OK, view.props, { lifecycle: true });
    old.setCache(read(30_000));
    await old.started();
    assert.equal(refreshesOf(old).length, 1, `${view.name}: a clean read begun 30 000 ms ago is read again`);
  }
});

// new behaviour: only a read with nothing unread, repeated or failed since is reused, and any order not read is unread.
// Expectations from card #327's narrowed criterion 2, "a snapshot with any problem is
// never treated as clean", and the plan's clean-read rules.
test('a read with any problem, unread or repeated part, malformed boards, a recorded failure, or no trusted start is read again on opening', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const BOARD_A = { view: 'board', repository: '/repos/a' };
  const ready = (orders) => orders.map((order, index) => boardCard(index + 4, `Work ${index + 1}`, 'Ready', order));
  const building = () => floorCard(5, 'Ship it', 'In progress', { order: 1 });
  const withBoard = (fields) => readOfAge(1000, { boards: [floorBoard('a', { cards: [building()], ...fields })] });
  const withCard = (fields) => withBoard({ cards: [floorCard(5, 'Ship it', 'In progress', { order: 1, ...fields })] });
  const ORDER_UNREAD = 'the order file was not readable';
  const { worktree, ...unmatched } = building();
  const { merged, ...unmerged } = floorBoard('a', { cards: [building()] });
  for (const [why, cache, reads, unreadable = false] of [
    ['nothing unread', withBoard({}), 0],
    ['a problem line', readOfAge(1000, { problems: ['the machine record is unreadable'] }), 1],
    ['a machine-wide problem alone', readOfAge(1000, { machineProblems: ['Machine record unreadable'] }), 1],
    ['a problem entry with no repository', readOfAge(1000, { items: [{ category: 'problem', problem: 'Collector failed' }] }), 1, true],
    ['a digest it could not read', readOfAge(1000, { digestUnread: ['/repos/a'] }), 1],
    ['boards that are not a list', readOfAge(1000, { boards: {} }), 1],
    ['an unreadable board', withBoard({ unreadable: 'the board read failed' }), 1],
    ['a repeated card', withBoard({ cards: [floorCard(1, 'Twice', 'Ready', { order: 1 }), floorCard(1, 'Twice', 'Ready', { order: 2 })] }), 1],
    ['Ready orders that skip a place where cards take places', withBoard({ cards: ready([1, 3]), places: true }), 1],
    ['Ready orders that skip a place from a reader that writes no places', withBoard({ cards: ready([1, 3]) }), 1],
    ['Ready orders that skip a place where cards take no places', withBoard({ cards: ready([1, 3]), places: false }), 1],
    ['an order it could not read where cards take places', withBoard({ cards: ready([1, 2]), places: true, orderUnread: ORDER_UNREAD }), 1],
    ['an order it could not read where cards take no places', withBoard({ cards: ready([1, 2]), places: false, orderUnread: ORDER_UNREAD }), 1],
    ['a card outcome it could not read', withCard({ outcome: { unread: 'a code fence is left open' } }), 1],
    ['a card it could not read', withCard({ unread: 'its labels are not text' }), 1],
    ['a Show me first marker it could not read', withCard({ showFirst: { unread: 'its labels are not text' } }), 1],
    ['a card with no worktree field', withBoard({ cards: [unmatched] }), 1],
    ['a card in a column the Board does not draw', withBoard({ cards: [floorCard(5, 'Ship it', 'Elsewhere', { order: 1 })] }), 1],
    ['waits it could not read', withBoard({ waitsOnUnread: ['approvals'] }), 1],
    ['a merge entry that is not a merge', withBoard({ merged: [{ sha: 'a'.repeat(40) }] }), 1],
    ['no merges in the read', readOfAge(1000, { boards: [unmerged] }), 1],
    ['two boards for one project', readOfAge(1000, { boards: [floorBoard('a', { cards: [building()] }), floorBoard('a')] }), 1],
    ['a waiting key repeated in its items', readOfAge(1000, { items: [queueItem('merge', 5), queueItem('merge', 5)] }), 1],
    ['a board that takes moves with no Coordinator setting', withBoard({ moves: true }), 1],
    ['a board problem line', withBoard({ problems: ['x'] }), 1],
    ['a recorded failed read', readOfAge(1000, { failedRead: 'x' }), 1],
    ['a recorded failed read that is not text', readOfAge(1000, { failedRead: 5 }), 1, true],
    ['a read identifier that is not text', readOfAge(1000, { readId: 5 }), 1, true],
    ['no read start', readOfAge(null), 1],
    ['a read start later than now', readOfAge(-1000), 1],
  ]) {
    const host = await loadPanel(OK, BOARD_A, { lifecycle: true });
    host.setCache(cache);
    await host.started();
    assert.equal(refreshesOf(host).length, reads, `a young read with ${why}: ${reads} read as the view opens`);
    if (unreadable) {
      assert.ok(strings(host.render()).some((line) => line.startsWith('Queue cache unreadable')), `a young read with ${why}: the view says the saved queue is unreadable`);
    }
  }
});

// new behaviour: a card sheet or a Board write is confirmed only by a read begun after it, or by its own read begun in the
// same millisecond, which the read identifier its refresh printed names; a read that began beside it, or another view's
// read saved last, confirms nothing. Expectations from card #327's narrowed criterion 2, "card sheets and post-write
// confirmations still take a fresh read", and the plan's `load()` and `readLine` rules.
test('a sheet opened or a Board write made during or beside a read is confirmed only by a read begun after it or by its own read, and says so if that read fails', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = new Date(NOON_12TH).toISOString();
  const CAUSE = 'the tracker could not be reached';
  const reading = "Reading this card's current state. Until that read lands, this is the earlier read.";
  const BOARD_A = { view: 'board', repository: '/repos/a' };
  const earlier = (fields) => ({
    ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })], ...fields,
  });
  const drawn = ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
  const assertOff = (tree, off, why) => {
    for (const name of drawn) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
  };
  const shows = (host, line) => strings(host.render()).includes(line);
  // A view whose opening read the test holds as read 1.
  const heldScene = async (props, cache) => {
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((written) => host.setCache(written));
    host = await loadPanel((program, args) => reads.exec(program, args), props, { lifecycle: true });
    host.setCache(cache);
    const tasks = [host.started()];
    await reads.reached(1);
    return { host, reads, tasks };
  };

  // (a) Read 1 is held as the sheet opens or the write ends, and lands begun in that same millisecond: it began first.
  const floor = await heldScene(FLOOR, earlier());
  floor.tasks.push(floor.host.click(sheetTileOf(floor.host, sheetKey(5))));
  await nextTurn();
  floor.reads.release(1, earlier({ readStartedAt: at }));
  await nextTurn();
  assertLines(sheetLines(floor.host), [reading, 'Awaiting your yes'], [], '(a) Floor: read 1, begun in the millisecond the sheet opened, leaves the sheet reading');
  await floor.reads.reached(2);
  floor.reads.release(2, earlier({ readStartedAt: at }));
  await Promise.all(floor.tasks);

  const board = await heldScene(BOARD_A, moveCache());
  board.tasks.push(board.host.click(named(board.host.render(), 'Move card 1 to Ready')));
  await nextTurn();
  assert.ok(shows(board.host, MOVED_TO_READY), "(a) Board: the write's receipt shows");
  board.reads.release(1, { ...moveCache(), readStartedAt: at });
  await nextTurn();
  assert.ok(shows(board.host, MOVED_TO_READY), "(a) Board: read 1, begun in the millisecond the write ended, keeps the receipt");
  assertOff(board.host.render(), true, '(a) Board: with the receipt');
  await board.reads.reached(2);
  board.reads.release(2, { ...moveCache(), readStartedAt: at });
  await Promise.all(board.tasks);

  // (b) Each refresh saves this view's read, `own`, then another view's read begun in the same millisecond replaces it,
  // and the refresh prints `own`.
  const replacedBy = (scene, own) => (/** @type {string} */ _program, /** @type {string[]} */ args) => {
    if (args[1] !== 'refresh') return OK;
    const begun = new Date().toISOString();
    scene.host.setCache({ ...scene.read, readStartedAt: begun, readId: own });
    scene.host.setCache({ ...scene.read, readStartedAt: begun, readId: 'other' });
    return { ...OK, stdout: `${own}\n` };
  };
  const sheetScene = { read: earlier(), host: /** @type {PanelHost} */ (null) };
  sheetScene.host = await loadPanel(replacedBy(sheetScene, 'own'), FLOOR, { lifecycle: true });
  sheetScene.host.setCache(earlier());
  await sheetScene.host.started();
  await sheetScene.host.click(sheetTileOf(sheetScene.host, sheetKey(5)));
  assert.ok(sheetLines(sheetScene.host).includes('Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read.'),
    `(b) Floor: another view's read saved last says so: ${sheetLines(sheetScene.host).join(' | ')}`);

  const writeScene = { read: moveCache(), host: /** @type {PanelHost} */ (null) };
  let stub = replacedBy(writeScene, 'own');
  writeScene.host = await loadPanel((program, args) => stub(program, args), BOARD_A, { lifecycle: true });
  writeScene.host.setCache(moveCache());
  await writeScene.host.started();
  const opened = refreshesOf(writeScene.host).length;
  await writeScene.host.click(named(writeScene.host.render(), 'Move card 1 to Ready'));
  for (let turns = 0; readHeader(writeScene.host.render()).before[0] === 'Reading'; turns += 1) {
    assert.ok(turns < 100, "(b) Board: the write's read never landed");
    await nextTurn();
  }
  assert.equal(refreshesOf(writeScene.host).length - opened, 1, "(b) Board: the write's own read ran and landed");
  assert.ok(shows(writeScene.host, MOVED_TO_READY), "(b) Board: another view's read saved last keeps the receipt");
  assertOff(writeScene.host.render(), true, "(b) Board: another view's read saved last");
  stub = (_program, args) => {
    if (args[1] !== 'refresh') return OK;
    writeScene.host.setCache({ ...moveCache(), readStartedAt: new Date().toISOString(), readId: 'own-2' });
    return { ...OK, stdout: 'own-2\n' };
  };
  await nextTurn();
  await writeScene.host.click(refreshControl(writeScene.host.render()));
  assert.ok(!shows(writeScene.host, MOVED_TO_READY), "(b) Board: a Refresh whose own read is saved clears the receipt");
  assertOff(writeScene.host.render(), false, '(b) Board: once its own read landed');

  // (c) Read 1 fails while the write's read is queued, then the write's own read fails.
  const failing = await heldScene(BOARD_A, moveCache());
  failing.tasks.push(failing.host.click(named(failing.host.render(), 'Move card 1 to Ready')));
  await nextTurn();
  failing.reads.fail(1, CAUSE);
  await nextTurn();
  assert.ok(shows(failing.host, MOVED_TO_READY), "(c) Board: read 1 fails while the write's read is queued, and the receipt stays");
  await failing.reads.reached(2);
  failing.reads.fail(2, CAUSE);
  await nextTurn();
  assert.ok(!shows(failing.host, MOVED_TO_READY), "(c) Board: the write's own read fails, and the receipt clears");
  assert.ok(shows(failing.host, `Refresh failed: ${CAUSE}`), `(c) Board: the failure shows: ${strings(failing.host.render()).join(' | ')}`);
  await Promise.all(failing.tasks);
});

// new behaviour: every view's header shows a running, queued or failed read beside its read time, and a failure stays
// until a read succeeds, also in a view opened over a failure the saved queue recorded. Expectations from card #327's
// narrowed criteria 1 and 3, "clear active and failed states" and "a failed read stays visible until a read succeeds,
// also in a view opened during the retry", and the plan's Visual direction, drawn on the graphite scene.
test('every view shows a running, queued or failed read beside the read time and keeps Refresh failed until a read succeeds, also when it opens over a recorded failure or meets a host rejection', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const STAMP = 'Read at 12:00';
  const CAUSE = 'the tracker could not be reached';
  const REJECTION = 'spawn node ENOENT';
  const shades = MOCKUP_SHADES.graphite;
  const RUNNING = { icon: shades.working, label: 'Refresh, reading now' };
  const QUEUED = { icon: shades.working, label: 'Refresh, one more read queued' };
  const FAILED = { icon: shades.blocked, label: 'Refresh, the last read failed' };
  const IDLE = { icon: MOCKUP.graphite.muted, label: 'Refresh' };
  const assertHeader = (view, before, state, failure, why) => {
    const tree = view.render();
    const header = readHeader(tree);
    assert.deepEqual(header.before, before, `${why}: the texts before Refresh`);
    if (before.length > 0 && before[0] !== STAMP) assert.equal(colourOf(header.row, before[0]), shades.working, `${why}: ${before[0]} is in working's text shade`);
    assert.deepEqual({ icon: header.icon, label: header.label }, state, `${why}: the Refresh icon's colour and label`);
    assert.equal(header.off, false, `${why}: Refresh is on`);
    assert.deepEqual(strings(tree).filter((line) => line.startsWith('Refresh failed: ')), failure === null ? [] : [`Refresh failed: ${failure}`],
      `${why}: the Refresh failed line`);
  };
  for (const view of LIFECYCLE_VIEWS) {
    let rejecting = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => {
      if (rejecting && args[1] === 'refresh') throw new Error(REJECTION);
      return reads.exec(program, args);
    }, view.props, { lifecycle: true });
    Object.assign(host, GRAPHITE_SCENE);
    host.setCache(readOfAge(null));
    const tasks = [host.started()];
    await reads.reached(1);
    assertHeader(host, ['Reading', STAMP], RUNNING, null, `${view.name}, running`);
    tasks.push(host.click(refreshControl(host.render())));
    assertHeader(host, ['Reading, one more queued', STAMP], QUEUED, null, `${view.name}, one more queued`);
    reads.release(1, readOfAge(0));
    await nextTurn();
    await reads.reached(2);
    assertHeader(host, ['Reading', STAMP], RUNNING, null, `${view.name}, the queued read running`);
    reads.fail(2, CAUSE);
    await nextTurn();
    assertHeader(host, [STAMP], FAILED, CAUSE, `${view.name}, its own read failed`);
    await Promise.all(tasks);
    rejecting = true;
    await host.click(refreshControl(host.render()));
    assertHeader(host, [STAMP], FAILED, REJECTION, `${view.name}, Herdr rejected the refresh`);

    // A view opened over a failure the saved queue recorded shows it while its own read runs, until that read lands.
    /** @type {PanelHost} */
    let opened;
    const openedReads = heldReads((cache) => opened.setCache(cache));
    opened = await loadPanel((program, args) => openedReads.exec(program, args), view.props, { lifecycle: true });
    Object.assign(opened, GRAPHITE_SCENE);
    opened.setCache(readOfAge(1000, { failedRead: CAUSE }));
    const opening = opened.started();
    await openedReads.reached(1);
    assertHeader(opened, ['Reading', STAMP], RUNNING, CAUSE, `${view.name}, opened over a recorded failure, its read running`);
    openedReads.release(1, readOfAge(0));
    await opening;
    assertHeader(opened, [STAMP], IDLE, null, `${view.name}, opened over a recorded failure, its read landed`);
  }
});

// new behaviour: a view's loads of the saved queue can end out of order, and the one begun last is the one drawn.
// Expectation from the plan's `load()` rule: a load begun before a later one assigns nothing once that later one began.
test('a load begun before a later one never replaces what the later one drew', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {PanelHost} */
  let host;
  const reads = heldReads((cache) => host.setCache(cache));
  host = await loadPanel((program, args) => reads.exec(program, args), DECISIONS, { lifecycle: true });
  // The opening load's cache gate: a thenable that records the load reached it and holds that load until `openLoad` runs.
  let gateReached = false;
  let openLoad = () => {};
  host.cacheGate = { then: (resolve) => { gateReached = true; openLoad = () => resolve(undefined); } };
  host.setCache(readOfAge(null, { items: [queueItem('merge', 5)] }));
  const tasks = [host.started()];
  for (let turns = 0; !gateReached; turns += 1) {
    assert.ok(turns < 100, 'the opening load never read the saved queue');
    await nextTurn();
  }
  host.cacheGate = null;
  // A read with no trusted start, which an opening never reuses.
  const later = readOfAge(null, { items: [queueItem('merge', 6)] });
  host.setCache(later);
  tasks.push(host.click(refreshControl(host.render())));
  await reads.reached(1);
  reads.release(1, later);
  await nextTurn();
  assert.ok(hasCard(host.render(), 6), 'the load after the Refresh draws card 6');
  openLoad();
  await nextTurn();
  assert.equal(refreshesOf(host).length, 1, "the press's read, ended before the opening load, answers the opening, which starts no read of its own");
  const tree = host.render();
  assert.ok(hasCard(tree, 6) && !hasCard(tree, 5), 'the opening load, ending last, leaves the later load drawn and not the old card 5');
  await Promise.all(tasks);
});

test('ANTI-REGRESSION: a question names its holding computer when readable and routes its answer to chat', async () => {
  const views = {
    'the Decisions view': async (item) => {
      const panel = await loadPanel(OK);
      await panel.click(named(panel.render(), 'Decisions'));
      const host = await loadPanel(OK, panel.overlays[0].props);
      await reload(host, [item]);
      return host.render();
    },
    'the Floor side sheet': async (item) => {
      const host = await floorScene({ ...panelCache([item]), boards: [floorBoard('a', { cards: [floorCard(item.card, 'Held card', 'In progress')] })] });
      await host.click(sheetTileOf(host, sheetKey(item.card)));
      return nodeWithId(host.render(), SHEET_ID);
    },
  };
  const holder = 'machine-b';
  const sentences = new Set([
    heldLine(holder),
    HELD_UNREAD_LINE,
    `This question is held by the lead on ${holder}, so it is answered in chat, not here.`,
    'The computer whose lead holds this question could not be read, so it is answered in chat, not here.',
  ]);
  const questionLines = (tree) => strings(tree).filter((line) => sentences.has(line));
  for (const [view, render] of Object.entries(views)) {
    for (const [why, fields, line] of [
      ['waiting on another computer', { heldOn: holder }, heldLine(holder)],
      ['whose holding computer was not read', undefined, HELD_UNREAD_LINE],
      ['whose saved computer name is blank', { heldOn: '   ' }, HELD_UNREAD_LINE],
      ['whose saved computer name is not text', { heldOn: {} }, HELD_UNREAD_LINE],
    ]) {
      const tree = await render(queueItem('question', 7, fields));
      assert.deepEqual(questionLines(tree), [line], `a question ${why}, in ${view}`);
      assert.deepEqual(nodesOf(tree, 'input'), [], `a question ${why} is answered in chat, in ${view}`);
    }
    const answerable = await render(queueItem('question', 6, { answerable: true, heldOn: holder }));
    assert.deepEqual(questionLines(answerable), [], `a legacy answerable question, in ${view}`);
    assert.deepEqual(nodesOf(answerable, 'input').map((box) => box.state.placeholder), ['Your answer for a'],
      `the legacy answer box, in ${view}`);
    assert.ok(buttonsIn(answerable).some((button) => labelOf(button) === sendName(6)), `Send answer, in ${view}`);
  }
});

// The open sheet's Blockers fact: its label, then what it says.
const blockersFact = (host) => strings(pathTo(nodeWithId(host.render(), SHEET_ID), 'Blockers').at(-2));

test('a Floor sheet shows its card outcome, stage, blockers, lead, agent and what it waits on from the latest read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = [
    floorBoard('a', {
      cards: [
        floorCard(2, 'Build it', 'Ready', { blockers: [1], outcome: { text: 'Show the sheet.', more: true } }),
        floorCard(3, 'Review it', 'In review', { claim: { machine: 'omarchy', runtime: 'Codex' }, outcome: null }),
        floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge', outcome: { unread: 'a code fence is left open' } }),
        floorCard(9, 'Plain card', 'In progress'),
        floorCard(4, 'Unsure', 'Ready', { unread: 'comments unavailable' }),
      ],
    }),
    floorBoard('b', { waitsOnUnread: ['worktrees'], cards: [floorCard(7, 'Partly read', 'In progress', { worktree: undefined })] }),
  ];
  const host = await floorScene({ ...panelCache([queueItem('merge', 5)]), boards });
  const predates = "Outcome not read: this project's queue reader predates it";
  for (const { key, lines, absent = [] } of [
    { key: sheetKey(2), lines: ['Build it', 'Show the sheet.', 'The card text goes on past this paragraph.', 'Ready to build', 'Blocked: waits for 1',
      'No Herdr space for this project', 'Not claimed', 'Nothing here waits on you'], absent: [predates] },
    { key: sheetKey(3), lines: ['Review it', 'No What to build section in the card text', 'Building, merging', 'No open blockers',
      'No Herdr space for this project', 'Claimed on omarchy in Codex', 'Nothing here waits on you'], absent: [predates, 'Not claimed'] },
    { key: sheetKey(5), lines: ['Ship it', 'Outcome not read: a code fence is left open', 'Awaiting your yes', 'No open blockers',
      'No Herdr space for this project', 'Not claimed', 'Merge awaiting your yes'], absent: ['Nothing here waits on you'] },
    { key: sheetKey(9), lines: ['Plain card', predates, 'Building', 'No open blockers', 'No Herdr space for this project', 'Not claimed', 'Nothing here waits on you'] },
    { key: sheetKey(4), lines: ['Unsure', 'Details not read: comments unavailable', 'Ready to build', 'No Herdr space for this project'],
      absent: [predates, 'Not claimed', 'Nothing here waits on you', 'No open blockers'] },
    { key: sheetKey(7, 'b'), lines: ['Partly read', 'Building', 'What cards wait on not read: worktrees', 'Agent not matched: the worktree list was not read'],
      absent: ['Nothing here waits on you'] },
  ]) {
    await host.click(sheetTileOf(host, key));
    assertLines(sheetLines(host), lines, absent, key);
    if (key === sheetKey(5)) buttonOf(host.render(), keyOf(5), 'Put aside');
    if (key === sheetKey(4)) assert.deepEqual(blockersFact(host), ['Blockers', 'Not read'], 'a card not read says its blockers were not read');
    await host.press('escape');
  }

  const worktree = worktreeIn('a', 6);
  const working = await agentScene([floorBoard('a', { cards: [floorCard(6, 'Building card', 'In progress', { worktree })] })],
    [agentTerminal('t1', { live: worktree, state: 'working' })]);
  await working.click(sheetTileOf(working, sheetKey(6)));
  assertLines(sheetLines(working), ['Building card', 'Building', 'Claude: Building now', 'Nothing here waits on you'], ['Not claimed'], 'card 6');
});

// new behaviour: card #415 claim 4.2. Oracle: the card's criterion 5 and the Visual direction's Blockers fact.
test('a card sheet says its blockers were not read where its details were not', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cache = moveCache([
    boardCard(4, 'Unsure', 'Ready', 1, { unread: 'comments unavailable' }),
    boardCard(6, 'Free', 'Ready', 2),
    boardCard(7, 'Held', 'Ready', 3, { blockers: [6] }),
  ]);
  for (const [name, host, opener] of /** @type {[string, PanelHost, (tree: any, card: number) => any][]} any because an element is the stub's own untyped record */ ([
    ['the Floor', await floorScene(cache), cardTileOf], ['the Board', await boardScene('/repos/a', cache), titleOf],
  ])) {
    for (const [card, says] of /** @type {[number, string][]} */ ([[4, 'Not read'], [6, 'No open blockers'], [7, 'Blocked: waits for 6']])) {
      await host.click(opener(host.render(), card));
      assert.deepEqual(blockersFact(host), ['Blockers', says], `${name}: card ${card}'s blockers`);
      assert.equal(sheetLines(host).includes('No open blockers'), says === 'No open blockers', `${name}: card ${card} says it has no blocker only where that was read`);
      await host.press('escape');
    }
  }
});

test('a Floor sheet follows its card to the latest read and names a card that left the Floor or the board', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const read = (cards, items = [], fields) => ({ ...panelCache(items), boards: [floorBoard('a', { cards, ...fields })] });
  const host = await floorScene(read([floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })], [queueItem('merge', 5)]));
  await host.click(sheetTileOf(host, sheetKey(5)));
  assertLines(sheetLines(host), ['Awaiting your yes', 'Merge awaiting your yes'], ['Nothing here waits on you'], 'at the opening read');
  assert.equal(putAside(host, 5).length, 1, 'at the opening read the sheet draws Put aside');

  const hasStage = () => sheetLines(host).includes('Stage');
  host.setCache(read([floorCard(5, 'Ship it', 'In progress')]));
  await host.panel.load();
  assertLines(sheetLines(host), ['Building', 'Nothing here waits on you'], ['Awaiting your yes', 'Merge awaiting your yes'], 'in progress with no item');
  assert.equal(putAside(host, 5).length, 0, 'a card with no item has no Put aside');

  const quiet = 'Nothing here waits on you';
  for (const [why, cache, line, waitsOnNothing = false] of [
    ['in Backlog', read([floorCard(5, 'Ship it', 'Backlog')]), 'Not on the Floor now: the card is in Backlog', true],
    ['gone from the board', read([floorCard(2, 'Build it', 'Ready')]), 'Not on the board now: this read lists no open card #5 in a, so it has closed or left the board'],
    ['on an unreadable board', read([], [], { unreadable: 'the board read failed' }), 'Board unreadable: the board read failed'],
    ['in a format 1 cache', { ...read([floorCard(5, 'Ship it', 'Awaiting push')]), format: 1 }, 'Card not shown: the queue cache is unreadable: it is not a format 2 queue cache'],
  ]) {
    host.setCache(cache);
    await host.panel.load();
    assertLines(sheetLines(host), waitsOnNothing ? [line, quiet] : [line], waitsOnNothing ? [] : [quiet], why);
    assert.equal(hasStage(), waitsOnNothing, `${why}: only a card still on the board names its unavailable stage`);
    assert.equal(putAside(host, 5).length, 0, `${why}: no Put aside is drawn`);
  }

  // Opening a sheet reads the card's current state: the loaded read counts as current only where it began at or after the
  // opening. EARLIER is before any run of the suite; a newer cache arrives only from the exec stub standing in for the
  // queue.mjs refresh, never from the test once the Floor is drawn.
  const EARLIER = '2026-11-01T00:00:00.000Z';
  const reading = "Reading this card's current state. Until that read lands, this is the earlier read.";
  const refreshCall = queueCall('refresh', terminalList([]));
  const cacheA = { ...read([floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })], [queueItem('merge', 5)]), readStartedAt: EARLIER };
  const cacheB = (fields) => ({ ...read([floorCard(5, 'Ship it', 'In progress')]), readStartedAt: new Date().toISOString(), readId: 'own', ...fields });
  const openCard5 = (scene) => scene.click(sheetTileOf(scene, sheetKey(5)));

  // 1. The read lands after the opening: the sheet says it is reading over the earlier read, then follows the new one.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const changed = await floorScene(cacheA, async () => { await gate; changed.setCache(cacheB()); return { ...OK, stdout: 'own\n' }; });
  const opening = openCard5(changed);
  assertLines(sheetLines(changed), [reading, 'Awaiting your yes'], [], 'changed before opening, while it reads');
  release();
  await opening;
  assertLines(sheetLines(changed), ['Building', quiet], [reading, 'Awaiting your yes'], 'changed before opening, once it landed');
  assert.equal(putAside(changed, 5).length, 0, 'changed before opening: no Put aside is drawn');
  assert.deepEqual(ran(changed), [refreshCall], 'changed before opening: opening runs one refresh');

  // 2. A refresh already running at the opening is not the read that was asked for, so one more runs.
  let calls = 0;
  const running = await floorScene(cacheA, async () => {
    calls += 1;
    if (calls === 2) running.setCache(cacheB());
    return { ...OK, stdout: 'own\n' };
  });
  await running.task((cx) => {
    running.panel.refresh(cx);
    sheetTileOf(running, sheetKey(5)).click({}, cx);
  });
  assert.deepEqual(ran(running), [refreshCall, refreshCall], 'a refresh running at opening: a second refresh runs');
  assertLines(sheetLines(running), ['Building', quiet], [reading], 'a refresh running at opening');

  // 3. A failed read says so, above the earlier read.
  const failed = await floorScene(cacheA, { code: 1, stdout: '', stderr: 'the tracker could not be reached\n' });
  await openCard5(failed);
  assertLines(sheetLines(failed), ['Current state not read: the tracker could not be reached. This is the earlier read.', 'Awaiting your yes'], [reading], 'a failed read');

  // 4. A read begun before the opening and written after this copy's is not current.
  const older = await floorScene(cacheA, async () => {
    older.setCache(cacheB());
    older.setCache(cacheA);
    return OK;
  });
  await openCard5(older);
  assertLines(sheetLines(older), [
    'Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read.',
    'Awaiting your yes',
  ], [reading], 'an older read lands last');
  assert.deepEqual(ran(older), [refreshCall], 'an older read lands last: one refresh runs');

  // 5. A read time the panel cannot trust: none, or one later than now.
  for (const [why, fields] of [['with no read start', { readStartedAt: undefined }], ['with a read start later than now', { readStartedAt: '2999-01-01T00:00:00.000Z' }]]) {
    const untrusted = await floorScene(cacheA, async () => { untrusted.setCache(cacheB(fields)); return OK; });
    await openCard5(untrusted);
    assertLines(sheetLines(untrusted), ['Current state not confirmed: this read gives no start time the panel can trust.', 'Building'], [reading], `a read ${why}`);
  }
});

test('a Floor sheet answers through the same command as the queue and names a refusal', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const cache = { ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })] };
  const host = await floorScene(cache, () => answer);
  await host.click(sheetTileOf(host, sheetKey(5)));
  answer = { code: 1, stdout: '', stderr: `${refusal}\n` };
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'act'), [queueCall('act', keyOf(5), 'park', versionOf(5))], 'the sheet runs the queue command');
  const shown = sheetLines(host);
  assert.ok(shown.includes(`Put aside failed: ${refusal}`), `the refusal names its button: ${shown.join(' | ')}`);
  assert.ok(!shown.includes('Put aside; the queue confirms on its next read'), 'a refused answer leaves no receipt');
});

test('the open Floor sheet keeps Tab and Shift-Tab inside itself, wrapping at its ends, whatever its body', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const cache = { ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })] };
  const host = await floorScene(cache, () => answer);

  // The scripted window: each move records its direction and where focus was, then focus goes where `lands` says.
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev') };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });

  await host.click(sheetTileOf(host, sheetKey(5)));
  const opened = host.render();
  const handleOf = (node, why) => {
    const handle = called(node, 'track_focus').at(-1)?.[0];
    assert.ok(handle && typeof handle.focus === 'function', `${why} tracks a focus handle`);
    return handle;
  };
  const sheet = handleOf(nodeWithId(opened, SHEET_ID), 'the sheet');
  const close = handleOf(nodeWithId(opened, SHEET_CLOSE_ID), 'Close');
  const end = handleOf(nodeWithId(opened, SHEET_END_ID), 'the end stop');
  const control = host.cx.focus_handle();
  const handleNames = new Map([[sheet, 'sheet'], [close, 'Close'], [end, 'end stop'], [control, 'control']]);
  assert.equal(handleNames.size, 4, 'the sheet, Close, the end stop and a body control are four handles');
  const focusedName = () => {
    const focused = host.handles.filter((handle) => handle.is_focused());
    assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
    return focused.length === 0 ? 'none' : handleNames.get(focused[0]) ?? 'another handle';
  };

  // The end stop is the last child of the panel, drawn after whatever the body draws, and Close tracks its handle.
  const ends = (why) => {
    const tree = host.render();
    assert.equal(called(nodeWithId(tree, SHEET_CLOSE_ID), 'track_focus').at(-1)?.[0], close, `${why}: Close tracks its handle`);
    const last = nodeWithId(tree, SHEET_PANEL_ID).kids.at(-1);
    assert.equal(last?.elementId, SHEET_END_ID, `${why}: the last child of the panel is the end stop`);
    assert.equal(called(last, 'track_focus').at(-1)?.[0], end, `${why}: the end stop tracks its handle`);
    assert.deepEqual(called(last, 'tab_stop').at(-1), [true], `${why}: the end stop is a tab stop`);
    assert.deepEqual(last.kids, [], `${why}: the end stop draws nothing`);
  };

  // A press of Tab or Shift+Tab reaches the sheet as the action its binding names.
  const tab = (keystroke) => {
    const action = keystroke === 'shift-tab' ? 'fabraik-queue-sheet-prev' : 'fabraik-queue-sheet-next';
    const found = called(nodeWithId(host.render(), SHEET_ID), 'on_action').find(([name]) => name === action);
    assert.ok(found, `the sheet handles ${action}`);
    found[1]({ action }, host.cx);
  };
  const press = (start, landsOn, keystroke) => {
    start.focus();
    moves.length = 0;
    lands = landsOn;
    tab(keystroke);
    return { moves: [...moves], focused: focusedName() };
  };

  // 1. Body one, the decision card.
  buttonOf(host.render(), keyOf(5), 'Put aside');
  ends('the decision card');
  assert.equal(focusedName(), 'sheet', 'opening puts focus on the sheet');
  for (const [number, start, landsOn, keystroke, asked, after] of [
    [1, sheet, close, 'tab', [['next', 'sheet']], 'Close'],
    [2, close, control, 'tab', [['next', 'Close']], 'control'],
    [3, control, end, 'tab', [['next', 'control']], 'Close'],
    [4, close, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [5, control, close, 'shift-tab', [['prev', 'control']], 'Close'],
    [6, sheet, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [7, end, control, 'tab', [], 'Close'],
  ]) {
    assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `step ${number}: ${keystroke} from ${handleNames.get(start)}`);
  }
  assert.equal(host.stopped, 7, 'each press stops there, so Herdr takes no step of its own');
  assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueSheet'), [
    { keystroke: 'tab', action: 'fabraik-queue-sheet-next', context: 'FabraikQueueSheet' },
    { keystroke: 'shift-tab', action: 'fabraik-queue-sheet-prev', context: 'FabraikQueueSheet' },
  ], 'the sheet binds Tab and Shift+Tab to its own actions');
  assert.deepEqual(called(nodeWithId(host.render(), SHEET_ID), 'key_context').at(-1), ['FabraikQueueSheet'], 'the sheet is the context those bindings name');

  // 2 to 6. Each later body draws its line and the same end stop.
  const lineIs = (line, why) => assert.ok(sheetLines(host).includes(line), `${why}: ${line} is drawn: ${sheetLines(host).join(' | ')}`);
  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  answer = { code: 1, stdout: '', stderr: `${refusal}\n` };
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  lineIs(`Put aside failed: ${refusal}`, 'a refusal');
  ends('a refusal');

  answer = OK;
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  lineIs('Put aside; the queue confirms on its next read', 'a receipt');
  ends('a receipt');

  const read = (cards, fields) => ({ ...panelCache([]), boards: [floorBoard('a', { cards })], ...fields });
  host.setCache(read([floorCard(5, 'Ship it', 'In progress')]));
  await host.panel.load();
  lineIs('Building', 'no decision card');
  assert.equal(putAside(host, 5).length, 0, 'no decision card: no Put aside is drawn');
  ends('no decision card');

  // Close is the only control of a card that is gone or not shown, so each press leaves focus on it.
  const gone = 'Not on the board now: this read lists no open card #5 in a, so it has closed or left the board';
  const notShown = 'Card not shown: the queue cache is unreadable: it is not a format 2 queue cache';
  for (const [why, shown, line] of [['gone', read([]), gone], ['not shown', read([], { format: 1 }), notShown]]) {
    host.setCache(shown);
    await host.panel.load();
    lineIs(line, why);
    ends(why);
    assert.deepEqual(press(close, close, 'shift-tab'), { moves: [['prev', 'end stop']], focused: 'Close' }, `${why}: Shift+Tab from Close`);
    assert.deepEqual(press(close, end, 'tab'), { moves: [['next', 'Close']], focused: 'Close' }, `${why}: Tab from Close`);
  }
});

// The steps and strings are written by hand from card #334's criteria: a paste shortcut puts the clipboard's text where the
// cursor or selection of the box holding the keyboard is, as typing would, and is taken so Herdr does nothing else with it.
// new behaviour
test('Ctrl+Shift+V and Shift+Insert paste the clipboard text into the focused answer box at its cursor or selection, as typing does', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const menu = waitingMenu(1, { card: '7', questions: [SINGLE_QUESTION] });
  const several = waitingMenu(4, { card: '6', questions: [SINGLE_QUESTION, MULTI_QUESTION] });
  for (const keystroke of PASTE_KEYS) {
    // Presses the shortcut and gives the check that it was taken, run once the draft's text is checked.
    const press = (host, clipboard) => {
      host.clipboard = clipboard;
      const before = host.stopped;
      pasteWith(host, keystroke);
      return () => {
        assert.equal(host.stopped, before + 1, `${keystroke}: the press is taken`);
        assert.ok(!host.bindings.some((binding) => binding.keystroke === 'ctrl-v'), 'plain Ctrl+V stays the host Input\'s');
      };
    };

    // The Inbox's live waiting menu: the text goes in at the cursor.
    const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    const [box] = nodesOf(inbox.render(), 'input');
    assert.ok(box, `${keystroke}: the Inbox draws the menu's answer box`);
    inbox.emit(box, 'focus');
    inbox.type(box, 'ab');
    box.state.set_selected_range({ start: 1, end: 1 });
    const pastedInbox = press(inbox, 'XY');
    assert.equal(box.state.value(), 'aXYb', `${keystroke}: the Inbox box takes the text at its cursor`);
    pastedInbox();

    // The Decisions view: the paste runs the draft's change, which takes the picked choice of a single-select question back.
    const decisions = await selectedScene([several], several.key);
    const toggle = (label) => nodesOf(decisions.render(), 'toggle').find((found) => labelOf(found) === `${label} for card 6`);
    await decisions.task((cx) => called(toggle('Red'), 'on_change').at(-1)[0](true, cx));
    assert.equal(called(toggle('Red'), 'pressed').at(-1)[0], true, `${keystroke}: Red is picked`);
    const other = boxOf(decisions.render(), 'Other answer to Colour');
    decisions.emit(other, 'focus');
    const pastedDecisions = press(decisions, 'Green');
    assert.equal(other.state.value(), 'Green', `${keystroke}: the Decisions box takes the text`);
    assert.equal(called(toggle('Red'), 'pressed').at(-1)[0], false, `${keystroke}: the paste took the picked choice back, as typing does`);
    pastedDecisions();

    // The open Floor sheet's draft: a selected range is replaced.
    const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
    await floor.click(sheetTileOf(floor, sheetKey(5)));
    const [draft] = nodesOf(nodeWithId(floor.render(), SHEET_ID), 'input');
    assert.ok(draft, `${keystroke}: the open sheet draws the card's draft`);
    floor.emit(draft, 'focus');
    floor.type(draft, 'abcd');
    draft.state.set_selected_range({ start: 1, end: 3 });
    const pastedSheet = press(floor, 'XY');
    assert.equal(draft.state.value(), 'aXYd', `${keystroke}: the sheet's draft has its selection replaced`);
    pastedSheet();

    // An eligible press is taken even where the clipboard holds no text, and leaves the draft as it was.
    const empty = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    const [kept] = nodesOf(empty.render(), 'input');
    empty.emit(kept, 'focus');
    empty.type(kept, 'ab');
    for (const clipboard of [undefined, '']) {
      const pasted = press(empty, clipboard);
      assert.equal(kept.state.value(), 'ab', `${keystroke}: a clipboard of ${JSON.stringify(clipboard)} leaves the draft`);
      pasted();
    }
  }
});

// existing behaviour: every case already leaves the draft unchanged where nothing is bound, so each passes first; each keeps
// its draft focused, so that only the one guard named holds the press.
test('Ctrl+Shift+V and Shift+Insert leave the answer box untouched on an empty or non-text clipboard, with no box focused, under an open sheet or while its answer sends', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const menu = waitingMenu(1, { card: '7', questions: [SINGLE_QUESTION] });
  const inboxBox = async () => {
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    return { host, box: nodesOf(host.render(), 'input')[0] };
  };
  for (const keystroke of PASTE_KEYS) {
    const leaves = (host, box, text, why) => {
      host.clipboard = 'X';
      const before = host.stopped;
      const reads = host.clipboardReads;
      pasteWith(host, keystroke);
      assert.equal(host.clipboardReads, reads, `${keystroke}, ${why}: the clipboard is not read`);
      assert.equal(box.state.value(), text, `${keystroke}, ${why}: the draft is untouched`);
      assert.equal(host.stopped, before, `${keystroke}, ${why}: the press is not taken`);
    };

    // No box focused.
    const blurred = await inboxBox();
    blurred.host.emit(blurred.box, 'focus');
    blurred.host.type(blurred.box, 'ab');
    blurred.host.emit(blurred.box, 'blur');
    leaves(blurred.host, blurred.box, 'ab', 'no box focused');

    // Beneath the open Decisions sheet.
    const decisions = await decisionsScene(mergeCache(MERGES, [queueItem('merge', 5)]), () => reportRead(MERGES[0]));
    const [beneath] = nodesOf(decisions.render(), 'input');
    decisions.emit(beneath, 'focus');
    decisions.type(beneath, 'abc');
    await decisions.click(digestOpener(decisions.render(), MERGES[0]));
    assert.ok(nodeWithId(decisions.render(), SHEET_ID), `${keystroke}: the Decisions sheet is open`);
    leaves(decisions, beneath, 'abc', 'under the open sheet');

    // During a Floor sheet's exit.
    const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
    /** @type {(() => void)[]} */
    const releases = [];
    floor.cx.sleep = () => new Promise((resolve) => { releases.push(() => resolve(undefined)); });
    const opening = floor.click(cardTileOf(floor.render(), 5));
    releases.shift()?.();
    await opening;
    const [exiting] = nodesOf(nodeWithId(floor.render(), SHEET_ID), 'input');
    floor.emit(exiting, 'focus');
    floor.type(exiting, 'Not yet');
    const closing = floor.click(nodeWithId(floor.render(), SHEET_CLOSE_ID));
    assert.ok(nodeWithId(floor.render(), SHEET_ID), `${keystroke}: the sheet is still drawn while it exits`);
    leaves(floor, exiting, 'Not yet', 'during the sheet exit');
    releases.shift()?.();
    await closing;

    // While its answer sends.
    /** @type {(result: ExecResult) => void} */
    let release = () => {};
    const held = new Promise((resolve) => { release = resolve; });
    const sending = await itemScene([queueItem('merge', 5)], () => held);
    const [sent] = nodesOf(sending.render(), 'input');
    sending.emit(sent, 'focus');
    sending.type(sent, 'yes');
    const pressed = sending.click(named(sending.render(), sendName(5)));
    leaves(sending, sent, 'yes', 'while its answer sends');
    release(OK);
    await pressed;

    // An empty or non-text clipboard.
    const { host, box } = await inboxBox();
    host.emit(box, 'focus');
    host.type(box, 'abc');
    box.state.set_selected_range({ start: 0, end: 3 });
    for (const clipboard of [undefined, '']) {
      host.clipboard = clipboard;
      pasteWith(host, keystroke);
      assert.equal(box.state.value(), 'abc', `${keystroke}: a clipboard of ${JSON.stringify(clipboard)} leaves the draft`);
    }
  }
});

// The steps are written by hand from the plan's S11 section, card #668's AC 2 and AC 4 and the drive in which Undo
// stranded the keyboard. The stand-in handle is the control a press replaces; the sheet's own handle is where opening
// leaves the keyboard, from which the drives showed Esc and Tab work.
test('the open Floor sheet takes the keyboard when a press replaces the control holding it, unless Close holds it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const waiting = (version) => ({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5, { version })] });
  const host = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('failure', 5)] }, () => answer);
  await host.click(cardTileOf(host.render(), 5));
  const close = called(nodeWithId(host.render(), SHEET_CLOSE_ID), 'track_focus').at(-1)[0];
  const control = host.cx.focus_handle();
  const holder = () => {
    const tree = host.render();
    const holds = [['sheet', trackedFocused(nodeWithId(tree, SHEET_ID))], ['Close', trackedFocused(nodeWithId(tree, SHEET_CLOSE_ID))], ['control', control.is_focused()]];
    return holds.find(([, held]) => held)?.[0] ?? 'none';
  };

  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  const refused = { code: 1, stdout: '', stderr: `${refusal}\n` };
  const line = (text) => () => assert.ok(sheetLines(host).includes(text), `${text} is drawn: ${sheetLines(host).join(' | ')}`);
  const button = (name) => () => buttonOf(host.render(), keyOf(5), name);
  const starts = { control, Close: close };

  // 1 to 6. Each press starts with the keyboard on one handle and ends with it where the press leaves it. Steps 1 to 4
  // press a failure's Dismiss, whose receipt replaces it with Undo; a read then swaps the failure for a merge, whose
  // Put aside steps 5 and 6 press.
  const pressFrom = async (/** @type {[number, 'control' | 'Close', string, ExecResult, string, () => void]} */ [number, start, name, result, after, drawn]) => {
    answer = result;
    starts[start].focus();
    await host.click(buttonOf(host.render(), keyOf(5), name));
    assert.equal(holder(), after, `step ${number}: ${name} with the keyboard on ${start}`);
    drawn();
  };
  for (const step of /** @type {Parameters<typeof pressFrom>[0][]} */ ([
    [1, 'control', 'Dismiss', OK, 'sheet', line('Dismissed')],
    [2, 'control', 'Undo', OK, 'sheet', button('Dismiss')],
    [3, 'Close', 'Dismiss', OK, 'Close', line('Dismissed')],
    [4, 'Close', 'Undo', OK, 'Close', button('Dismiss')],
  ])) await pressFrom(step);
  host.setCache(waiting(versionOf(5)));
  await host.panel.load();
  for (const step of /** @type {Parameters<typeof pressFrom>[0][]} */ ([
    [5, 'control', 'Put aside', refused, 'sheet', line(`Put aside failed: ${refusal}`)],
    [6, 'control', 'Put aside', OK, 'sheet', line('Put aside; the queue confirms on its next read')],
  ])) await pressFrom(step);

  // An answer that lands after its press: `meanwhile` runs between the press and the answer.
  const lands = async (meanwhile) => {
    let land;
    answer = new Promise((resolve) => { land = resolve; });
    const pressed = host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
    answer = OK;
    await meanwhile();
    land(OK);
    await pressed;
  };

  // 7. The sheet is closed when the answer lands: the keyboard stays on the tile Esc gave it to.
  host.setCache(waiting(CHANGED));
  await host.panel.load();
  await lands(() => host.press('escape'));
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 7: an answer landing after the sheet closed leaves the keyboard on the tile');

  // 8. The sheet shows another card when the answer lands: the keyboard stays where the test put it.
  host.setCache(waiting('e'.repeat(64)));
  await host.panel.load();
  await host.click(cardTileOf(host.render(), 5));
  await lands(async () => {
    await host.press('escape');
    await host.click(cardTileOf(host.render(), 2));
    control.focus();
  });
  assert.equal(holder(), 'control', 'step 8: an answer landing after the sheet moved to another card leaves the keyboard alone');

  // The Decisions view has no sheet: there the view itself takes the keyboard from the control a press takes away.
  const decisions = await decisionsScene(panelCache([queueItem('failure', 5)]));
  const pressed = decisions.cx.focus_handle();
  const pressInDecisions = async (name) => {
    pressed.focus();
    await decisions.click(buttonOf(decisions.render(), keyOf(5), name));
    return trackedFocused([...walk(decisions.render())].map(([node]) => node).find((node) => node.keyDown));
  };
  const taken = { Dismiss: await pressInDecisions('Dismiss') };
  await openHandled(decisions);
  assert.ok(strings(decisions.render()).includes('Dismissed'), 'the Decisions view draws the receipt');
  taken.Undo = await pressInDecisions('Undo');
  await openWaiting(decisions);
  buttonOf(decisions.render(), keyOf(5), 'Dismiss');
  assert.deepEqual(taken, { Dismiss: true, Undo: true }, 'the Decisions view takes the keyboard for each press');
});

// The steps are written by hand from the plan's S12 section and card #668's AC 2. A read replaces the controls of the
// sheet's card exactly as a press does, without a press: a version that left the cache releases the change box, and a
// removed item drops every body control, so the keyboard is stranded unless the sheet takes it.
test('the open Floor sheet takes the keyboard when a read changes or removes the answers of its card, unless Close holds it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const waiting = (version, ...others) => ({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5, { version }), ...others] });
  const host = await floorScene(waiting(versionOf(5)));
  await host.click(cardTileOf(host.render(), 5));
  const close = called(nodeWithId(host.render(), SHEET_CLOSE_ID), 'track_focus').at(-1)[0];
  const control = host.cx.focus_handle();
  const holder = () => {
    const tree = host.render();
    const holds = [['sheet', trackedFocused(nodeWithId(tree, SHEET_ID))], ['Close', trackedFocused(nodeWithId(tree, SHEET_CLOSE_ID))], ['control', control.is_focused()]];
    return holds.find(([, held]) => held)?.[0] ?? 'none';
  };
  const second = 'e'.repeat(64);
  const third = 'd'.repeat(64);

  // 1 to 5. Each read starts with the keyboard on one handle and ends with it where the read leaves it.
  for (const [number, start, cache, after, why] of [
    [1, control, waiting(CHANGED), 'sheet', 'a new version of the sheet card item'],
    [2, close, waiting(second), 'Close', 'a new version of the sheet card item, with Close holding'],
    [3, control, waiting(second), 'control', 'the same cache again'],
    [4, control, waiting(second, queueItem('merge', 2, { version: versionOf(2) })), 'control', 'an item added for another card'],
    [5, control, { ...sheetCache(SHEET_CARDS), items: [] }, 'sheet', 'no item for the sheet card'],
  ]) {
    start.focus();
    host.setCache(cache);
    await host.panel.load();
    assert.equal(holder(), after, `step ${number}: ${why}`);
  }

  // 6. A read while the sheet is closed leaves the keyboard on the tile Esc gave it to.
  host.setCache(waiting(second));
  await host.panel.load();
  await host.press('escape');
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 6: Esc gives the keyboard to the tile');
  host.setCache(waiting(third));
  await host.panel.load();
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'step 6: the closed sheet is not drawn again by a read');
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 6: a read while the sheet is closed leaves the keyboard on the tile');
});

test('a focused tile or outlined control gains a foreground border and a focused solid button turns to the accent fill', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const sets =(calls, name, value) => calls.some(([found, args]) => found === name && args[0] === value);
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  const tree = host.render();
  // The Inbox's send control is the outlined square; the Decisions view's is a solid button (plan S3, `solidButton`), checked below.
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  for (const [name, node] of [['the tile of card 2', cardTileOf(tree, 2)], ["the sheet's Close", nodeWithId(tree, SHEET_CLOSE_ID)], ['the send control', named(inbox.render(), sendName(7))]]) {
    assert.ok(sets(declared(node), 'border_color', 'foreground'), `${name} gains a foreground border when focused`);
    assert.notEqual(called(node, 'border_color').at(-1)?.[0], 'foreground', `${name} rests without a foreground border`);
  }

  // Show me first is a kit Toggle, which honours state styles: its focus border draws, and its hover tint only while the
  // control is off and enabled.
  const board = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  const boardTree = board.render();
  const hovered = (node) => called(node, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  await board.click(titleOf(boardTree, 6));
  for (const [name, node] of [["card 6's Board control", switchOf(boardTree, 6)], ["card 6's sheet control", sheetSwitchOf(board.render())]]) {
    assert.ok(sets(declared(node), 'border_color', 'foreground'), `${name} gains a foreground border when focused`);
    assert.notEqual(called(node, 'border_color').at(-1)?.[0], 'foreground', `${name} rests without a foreground border`);
  }
  assert.ok(sets(hovered(switchOf(boardTree, 6)), 'bg', 'hover'), "card 6's control, off and enabled, tints to the hover fill");
  assert.deepEqual(hovered(switchOf(boardTree, 4)), [], "card 4's control, on, declares no hover");

  const decisions = await decisionsScene(panelCache([queueItem('failure', 5)]));
  const answers = await decisionsScene(panelCache([queueItem('merge', 5)]));
  for (const [name, solid] of [['Dismiss', buttonOf(decisions.render(), keyOf(5), 'Dismiss')], ['the Decisions Send', named(answers.render(), sendName(5))]]) {
    assert.deepEqual([called(solid, 'bg').at(-1)?.[0], called(solid, 'border_color').at(-1)?.[0]], ['solid', 'solid'], `${name} rests solid, its outline included`);
    const focused = declared(solid);
    for (const [style, value] of [['bg', 'accent'], ['border_color', 'accent'], ['text_color', 'accent_foreground']]) {
      assert.ok(sets(focused, style, value), `${name}, focused, sets ${style} to ${value}`);
    }
  }
});

// new behaviour: card #415: a tile under the pointer keeps its resting fill, on which its small text passes WCAG 1.4.3;
// the 1 px lift and the `muted` outline are its hover signal.
test('a Floor tile under the pointer lifts with a muted outline and keeps its resting fill', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const asks = (card) => floorCard(card, `Card ${card}`, 'In progress', { waitsOn: 'question' });
  const host = await matrixScene([floorBoard('a', { cards: [floorCard(5, 'Card 5', 'In progress'), asks(7), asks(9)] })], {
    items: [queueItem('question', 7, { elsewhere: 'studio' }), queueItem('question', 9)],
  });
  const tile = (card) => tileIn(host.render(), `/repos/a#${card}`);
  const look = (card) => {
    const face = floorTileFace(tile(card));
    return [lastCall(face, 'top'), lastCall(face, 'border_color'), lastCall(face, 'bg')];
  };
  const hover = (card, over) => host.task((cx) => handlerOf(tile(card), 'on_hover')(over, cx));

  for (const [card, outline, fill, why] of [
    [5, GRAPHITE.border, GRAPHITE.raised, 'a plain tile'],
    [7, GRAPHITE.muted, GRAPHITE.canvas, 'a parked tile'],
    [9, GRAPHITE.ansi5, `${GRAPHITE.ansi5}1f`, 'a lit tile'],
  ]) {
    assert.deepEqual(look(card), [undefined, outline, fill], `${why} at rest`);
    await hover(card, true);
    assert.deepEqual(look(card), [-1, GRAPHITE.muted, fill], `${why} under the pointer`);
    await hover(card, false);
    assert.deepEqual(look(card), [undefined, outline, fill], `${why} once the pointer leaves`);
  }
});

test('the Floor draws an unreadable project as its own row with its cause, never an empty row, and names each part it could not read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = [
    { repository: '/repos/c', folder: '/repos/c', unreadable: 'the board read failed' },
    floorBoard('d', { cards: 'none' }),
    floorBoard('e', { cards: [floorCard(1, 5, 'Ready')] }),
    null,
    floorBoard('f', {
      orderUnread: 'a card was recovered from the issue list',
      waitsOnUnread: ['approvals'],
      merged: null,
      cards: [
        floorCard(1, 'Odd', 'Triage'),
        { card: 2, title: 'Half', column: 'Ready', blockers: [], worktree: null, unread: 'comments unavailable' },
        floorCard(3, 'Asked', 'In progress', { waitsOn: 'question' }),
      ],
    }),
    // The cache text leaves an undefined key out, so g has no `merged`.
    floorBoard('g', { merged: undefined }),
    floorBoard('h', { merged: [{ sha: 5 }] }),
    // A repeated card identity, as a number or as its text, makes the board unreadable rather than counting one card twice.
    floorBoard('i', { cards: [floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' }), floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' })] }),
    floorBoard('j', { cards: [floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' }), floorCard('1', 'Twice', 'Ready', { waitsOn: 'question' })] }),
    floorBoard('k', { cards: [floorCard(1, 'Odd outcome', 'Ready', { outcome: { text: 7, more: false } })] }),
  ];
  const host = await floorScene({ ...panelCache([]), boards });
  const tree = host.render();
  assert.deepEqual(floorGrid(tree), [
    [['c', 'No Herdr space for this project', 'Open board →'], ['Board unreadable: the board read failed']],
    [['d', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
    [['e', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
    [
      ['f', 'No Herdr space for this project', 'At least 1 need you', 'Order not read: a card was recovered from the issue list', 'What cards wait on not read: approvals',
        'Details not read: cards #2', 'Card #1 is in Triage, which has no stage here', 'Open board →'],
      [],
      ['#2', 'Half'],
      ['Blocking question', '#3', 'Asked', 'Building'],
      [],
      ['Merges not read'],
    ],
    [['g', 'No Herdr space for this project', 'Nothing for you', 'Open board →'], [], [], [], [], ['Merges not in this read']],
    [['h', 'No Herdr space for this project', 'Nothing for you', 'Open board →'], [], [], [], [], ['Merges unreadable: an entry is not one this view can read']],
    [['i', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
    [['j', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
    [['k', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
  ], 'an unreadable project is its name and its cause, and a readable one names each part it could not read');
  const entryProblem = 'Problem: board entry 4 is not one this view can read';
  assert.ok(strings(tree).includes(entryProblem), `an entry with no project is a problem line: ${strings(tree).join(' | ')}`);
  assert.ok(!nodesOf(tree, 'table').some((table) => strings(table).includes(entryProblem)), 'the problem line is above the grid, not in it');

  const stale = await floorScene(staleFloorCache());
  assert.deepEqual(floorGrid(stale.render()), [[['k', 'No Herdr space for this project', 'Nothing for you', 'Open board →'], [], [], [], [], ['Not read today']]], 'a read from another day does not say what merged today');
  const none = await floorScene({ ...panelCache([]), boards: [] });
  assert.ok(strings(none.render()).includes('No projects in this read'), 'a read with no projects says so');
  for (const [why, shape] of [['absent', undefined], ['null', null], ['text', 'boards']]) {
    const unread = await floorScene({ ...panelCache([]), boards: shape });
    assert.ok(strings(unread.render()).includes('Problem: this read has no boards this view can read'), `boards ${why}: the read's boards are a problem line`);
  }
  const formatOne = await floorScene({ ...panelCache([]), format: 1, boards });
  assert.ok(strings(formatOne.render()).some((line) => line.startsWith('Queue cache unreadable:')), 'a format 1 cache is unreadable');
});

test("the Floor names every project's Coordinator", async () => {
  const boards = [
    floorBoard('p1'),
    // Two of Herdr's spaces open p6's folder, so whose Coordinator it is cannot be read.
    floorBoard('p6'),
  ];
  const host = await floorScene({ ...panelCache([]), boards });
  host.spaceList = [herdrSpace('s1', '/repos/p6', [herdrTab('s1-coordinator', 'Coordinator')]), herdrSpace('s2', '/repos/p6', [])];
  host.paneList = [herdrPane('p1', 's1-coordinator', 'working')];
  const tree = host.render();
  const unread = 'Coordinator state unread: two spaces open this folder';
  assert.deepEqual(floorGrid(tree).map(([project]) => project), [
    ['p1', 'No Herdr space for this project', 'Nothing for you', 'Open board →'],
    ['p6', unread, 'Nothing for you', 'Open board →'],
  ], 'every project has its Coordinator line between the name and the count, one with no Herdr space and one not read included');
  const [project] = floorRows(tree)[1];
  assert.equal(colourOf(project, unread), 'muted', 'a Coordinator line not read is muted');
});

test("a board card's answered is ignored whatever its value, and nothing draws You answered this version", async () => {
  const answered = (value) => floorBoard('a', { cards: [floorCard(1, 'Answered merge', 'Awaiting push', { waitsOn: 'merge', answered: value })] });
  for (const value of [true, 'yes', false]) {
    const tree = (await floorScene({ ...panelCache([]), boards: [answered(value)] })).render();
    assert.deepEqual(floorGrid(tree), [[['a', 'No Herdr space for this project', '1 need you', 'Open board →'], [], [], [], ['Merge awaiting your yes', '#1', 'Answered merge'], []]],
      `answered: ${JSON.stringify(value)} is ignored and the merge still awaits the owner's yes`);
    assert.ok(!strings(tree).includes('You answered this version'), `answered: ${JSON.stringify(value)} draws no answered line`);
  }
});

// The agent on a Floor card: Herdr's live terminal list ties an agent to a card by the card's job worktree holding the
// terminal's live folder, then its launch folder; a card no terminal ties shows the program its claim's runtime names. The expected marks, lines, colours and counts are worked
// by hand from the plan's "Agent on a card" table and lighting rule for each fixture, never read off the panel.
const SHELL = { key: 'shell', name: 'zsh', icon: 'icons/shell.svg', tint: true, agent: false };

const CLAUDE_MARK = { kind: 'svg', path: 'icons/claude.svg', label: 'Claude' };
const CODEX_MARK = { kind: 'image', path: 'icons/codex.svg', label: 'Codex' };
const PLAIN = ['border', 'raised'];
const litIn = (role) => [role, `${role}14`];
const worktreeIn = (project, card) => `/repos/${project}/.claude/worktrees/job-${card}`;
// A terminal as Herdr's terminals() gives it: `cwd` is the folder it was launched in, `live` its running program's folder,
// and a null `state` is no report.
const agentTerminal = (address, /** @type {{ name?: string | null, cwd?: string | null, live?: string | null, state?: string | null, app?: string, program?: typeof CLAUDE }} */ { name = null, cwd = null, live = null, state = null, app = 'claude-code', program = CLAUDE } = {}) => ({
  address, name, cwd, foreground: live === null ? null : { cwd: live }, report: state === null ? null : { state, app }, program,
});

// floorScene loads at once, and the Floor asks knownAgents() as it loads, so Herdr's two lists are set first here.
async function agentScene(boards, terminalList, /** @type {unknown} */ agentPrograms = KNOWN_AGENTS) {
  const host = await loadPanel(OK, FLOOR);
  host.terminalList = terminalList;
  host.agentPrograms = agentPrograms;
  host.setCache({ ...panelCache([]), boards });
  await host.panel.load();
  return host;
}

// What a card's tile shows: its strings in order; its marks; the turn time of each spinner; and its border and fill.
function tileView(tree, id) {
  const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}${id}`);
  assert.ok(tile, `${id} is drawn`);
  const marks = marksIn(tile);
  const spins = nodesOf(tile, 'svg').filter((node) => node.path === SPINNER).map((node) => called(node, 'spin').at(-1)?.[0]);
  return { strings: strings(tile), marks, spins, lit: [called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]] };
}

// The agent mark of a Decisions card: the runtime its card's newest claim names, joined through the cache's boards. The
// expected marks, sizes and words are worked by hand from card 689's acceptance text and the design handoff's DecisionCard
// (agent icon 18px + title), never read off the panel.
test("a Decisions card leads its title with the icon of the runtime its card's claim names", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [floorBoard('a', { cards: [
    floorCard(5, 'Claude card', 'In review', { claim: claimed('Claude Code') }),
    floorCard(6, 'Codex card', 'In review', { claim: claimed('Codex') }),
    floorCard(7, 'Gemini card', 'In review', { claim: claimed('Gemini') }),
    floorCard(8, 'Menu card', 'In review', { claim: claimed('Claude Code') }),
  ] })];
  const merge = queueItem('merge', 5);
  const codex = queueItem('question', 6, { answerable: true });
  const gemini = queueItem('question', 7, { answerable: true });
  const menu = waitingMenu(1, { card: '8' });
  const host = await decisionsAgentScene([merge, codex, gemini, menu], boards);
  // Each card as the detail pane draws it once selected.
  const cards = new Map();
  for (const item of [merge, codex, gemini, menu]) cards.set(item, await selectedCardOf(host, item.key));
  const marks = (item) => agentMarksIn(cards.get(item));
  assert.deepEqual(marks(merge), [CLAUDE_MARK], 'the merge of card 5 shows the Claude mark alone');
  assert.deepEqual(marks(codex), [CODEX_MARK], 'the question of card 6 shows the Codex mark alone');
  assert.deepEqual(marks(menu), [CLAUDE_MARK], 'the menu, whose card is the text 8, shows the Claude mark alone');
  assert.deepEqual(marks(gemini), [], 'Herdr gives Gemini no icon, so no mark is drawn');
  assert.ok(strings(cards.get(gemini)).includes('Gemini'), `the Gemini card says its runtime: ${strings(cards.get(gemini)).join(' | ')}`);
  assert.ok(![...cards.values()].some((card) => strings(card).includes('Agent unknown')), 'no card says its agent is unknown');
  const svg = nodesOf(cards.get(merge), 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.deepEqual(svg && called(svg, 'size'), [[18]], 'the Claude icon is 18');
  const image = nodesOf(cards.get(codex), 'image').find((node) => node.path === CODEX_MARK.path);
  assert.deepEqual(image && [called(image, 'w'), called(image, 'h')], [[[18]], [[18]]], 'the Codex icon is 18 by 18');

  host.agentPrograms = new Error('herdr is starting');
  await host.panel.load();
  const unread = await selectedCardOf(host, codex.key);
  assert.deepEqual(agentMarksIn(unread), [], 'with Herdr unread, the Codex card draws no icon');
  assert.ok(strings(unread).includes('Codex'), 'with Herdr unread, the Codex card says its runtime by name');
});

test("a Decisions card marks its agent by icon alone, with its name as label and tooltip", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [floorBoard('a', { cards: [
    floorCard(5, 'Claude card', 'In review', { claim: claimed('Claude Code') }),
    floorCard(6, 'Codex card', 'In review', { claim: claimed('Codex') }),
  ] })];
  const merge = queueItem('merge', 5);
  const codex = queueItem('question', 6, { answerable: true });
  const host = await decisionsAgentScene([merge, codex], boards);
  for (const [item, mark, name, sizes] of [[merge, CLAUDE_MARK, 'Claude', [18]], [codex, CODEX_MARK, 'Codex', [18, 18]]]) {
    const card = await selectedCardOf(host, item.key);
    assert.deepEqual(agentMarksIn(card), [mark], `${name}: the icon is drawn, labelled with the agent's name`);
    const drawn = markOf(card, mark.path);
    assert.deepEqual(drawn.sizes, sizes, `${name}: the icon is 18`);
    assert.equal(drawn.tooltip, name, `${name}: the icon's tooltip is the agent's name`);
    assert.ok(!strings(card).includes(name), `${name}: the card does not spell its agent out: ${strings(card).join(' | ')}`);
    const [titleNode, row] = [...walk(card)].find(([node]) => node.kids.includes(item.title));
    const within = (kid) => [...walk(kid)].map(([node]) => node);
    const place = (found) => row.kids.findIndex((kid) => typeof kid !== 'string' && within(kid).includes(found));
    const markNode = within(row).find((node) => node.kind === 'svg' || node.kind === 'image');
    assert.ok(place(markNode) < place(titleNode), `${name}: the agent mark comes before the title in its row`);
  }
  const unnamed = KNOWN_AGENTS.map((program) => (program.key === 'claude' ? { ...program, name: '' } : program));
  const blank = cardOf((await decisionsAgentScene([merge], boards, unnamed)).render(), merge.key);
  assert.deepEqual(agentMarksIn(blank), [{ ...CLAUDE_MARK, label: 'Claude Code' }], 'a program with no name still draws its icon, labelled with its runtime');
  assert.equal(markOf(blank, CLAUDE_MARK.path).tooltip, 'Claude Code', 'its tooltip is its runtime');
  assert.ok(!strings(blank).includes('Claude Code'), `a program with no name does not spell its runtime out: ${strings(blank).join(' | ')}`);
});

test('a Decisions card says its agent is unknown where its board is ambiguous or its card unread', async () => {
  const claim = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [
    floorBoard('d', { cards: [floorCard(30, 'Twice read', 'In progress', { claim: claim('Claude Code') })] }),
    floorBoard('d', { cards: [floorCard(30, 'Twice read', 'In progress', { claim: claim('Codex') })] }),
    floorBoard('e', { cards: [floorCard(31, 'Details unread', 'In progress', { unread: 'a code fence is left open', claim: claim('Claude Code') })] }),
    floorBoard('f', { cards: [floorCard(32, 'Blank runtime', 'In progress', { claim: claim('  ') })] }),
  ];
  const items = [30, 31, 32].map((card, at) => inRepository(['d', 'e', 'f'][at], 'question', card, { answerable: true }));
  const host = await decisionsAgentScene(items, boards);
  for (const item of items) {
    const card = await selectedCardOf(host, item.key);
    assert.ok(strings(card).includes('Agent unknown'), `${item.key} says its agent is unknown: ${strings(card).join(' | ')}`);
    assert.deepEqual(agentMarksIn(card), [], `${item.key} draws no agent mark`);
  }
});

test('a Decisions card says its agent is unknown where the read gives no runtime for it, and still draws', async () => {
  const boards = [
    floorBoard('a', { cards: [
      floorCard(10, 'No claim', 'Ready', { claim: null }),
      floorCard(11, 'Claim without runtime', 'In progress', { claim: { machine: 'omarchy' } }),
      floorCard(12, 'Claim with empty runtime', 'In progress', { claim: { machine: 'omarchy', runtime: '' } }),
      { ...floorCard(14, 'Details unread', 'In progress', { unread: 'a code fence is left open' }), claim: undefined },
    ] }),
    floorBoard('u', { unreadable: 'folder unreadable' }),
    floorBoard('x', { cards: 'not a list' }),
  ];
  const items = [10, 11, 12, 13, 14].map((card) => queueItem('question', card, { answerable: true }));
  items.push(
    inRepository('u', 'question', 20, { answerable: true }),
    inRepository('x', 'question', 21, { answerable: true }),
    inRepository('none', 'question', 22, { answerable: true }),
    waitingMenu(2, { repository: undefined }),
  );
  const host = await decisionsAgentScene(items, boards);
  // Each card as the detail pane draws it once selected.
  const drawn = [];
  for (const item of items) {
    const card = await selectedCardOf(host, item.key);
    drawn.push(...strings(host.render()));
    assert.ok(strings(card).includes('Agent unknown'), `${item.key} says its agent is unknown: ${strings(card).join(' | ')}`);
    if (item.title !== undefined) assert.ok(strings(card).includes(item.title), `${item.key} still draws its title: ${strings(card).join(' | ')}`);
    assert.deepEqual(agentMarksIn(card), [],`${item.key} draws no agent mark`);
  }
  assert.ok(!drawn.some((line) => line.includes('cannot be read')), `no card falls back to its problem line: ${drawn.join(' | ')}`);
});

test("a Decisions card takes its agent from its own project's board, not another project's card of the same number", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [
    floorBoard('b', { cards: [floorCard(5, 'Codex card of b', 'In review', { claim: claimed('Codex') })] }),
    floorBoard('a', { cards: [floorCard(5, 'Claude card of a', 'In review', { claim: claimed('Claude Code') })] }),
  ];
  const ofA = queueItem('question', 5, { answerable: true });
  const ofB = inRepository('b', 'question', 5, { answerable: true });
  const host = await decisionsAgentScene([ofA, ofB], boards);
  const cardA = await selectedCardOf(host, ofA.key);
  assert.deepEqual(agentMarksIn(cardA), [CLAUDE_MARK], "a's card 5 shows the Claude mark, though b's card 5 is listed first");
  assert.deepEqual(agentMarksIn(await selectedCardOf(host, ofB.key)), [CODEX_MARK], "b's card 5 shows the Codex mark");
  const svg = nodesOf(cardA, 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.equal(svg && called(svg, 'text_color').at(-1)?.[0], 'muted', 'the Claude mark is drawn in the muted colour');
});

// new behaviour
test("a card claimed in Antigravity draws Herdr's Antigravity icon", async () => {
  const antigravity = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true, run: ['agy'], installed: true };
  const boards = [floorBoard('p', { cards: [floorCard(20, 'Card 20', 'In progress', { claim: { machine: 'omarchy', runtime: 'Antigravity' } })] })];
  const tree = (await agentScene(boards, [], [...KNOWN_AGENTS, antigravity])).render();
  assert.deepEqual(tileView(tree, '/repos/p#20').marks, [{ kind: 'image', path: 'icons/antigravity.svg', label: 'Antigravity' }],
    "the tile of an Antigravity claim draws Herdr's Antigravity icon, labelled with its name");
});

test('a Floor tile draws its agent mark at 13', async () => {
  const boards = [floorBoard('p', { cards: [floorCard(20, 'Card 20', 'In progress', { claim: { machine: 'omarchy', runtime: 'Claude Code' } })] })];
  const tree = (await agentScene(boards, [])).render();
  const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}/repos/p#20`);
  assert.ok(tile, 'the tile of card 20 is drawn');
  const svg = nodesOf(tile, 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.deepEqual(svg && called(svg, 'size'), [[13]], 'the Claude mark on a tile is 13');
});

// A line above the grid: drawn, and not inside the table.
function assertProblemLine(tree, line) {
  assert.ok(strings(tree).includes(line), `${line} is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(!nodesOf(tree, 'table').some((table) => strings(table).includes(line)), `${line} is above the grid, not in it`);
}

// Test D's projects p and q and Herdr's terminals beside them.
function agentFloor() {
  const W = (card) => worktreeIn('p', card);
  const card = (id, column, fields) => floorCard(id, `Card ${id}`, column, fields);
  const boards = [
    floorBoard('p', {
      cards: [
        card(20, 'In progress', { worktree: W(20), claim: { machine: 'vps', runtime: 'Codex' } }),
        card(21, 'Awaiting push', { waitsOn: 'merge', worktree: '/jobs/21' }),
        card(22, 'In progress', { worktree: W(22) }),
        card(23, 'In progress', { worktree: W(23) }),
        card(24, 'Ready', { worktree: W(24), claim: { machine: 'vps', runtime: 'Codex' } }),
        card(25, 'Ready', { claim: { machine: 'vps', runtime: 'Claude Code cloud' } }),
        card(26, 'In progress', { claim: { machine: 'm' } }),
        card(27, 'In progress', { worktree: W(27) }),
        card(28, 'In progress', { claim: { machine: 'vps', runtime: 'Claude Code' }, unread: 'comments unavailable' }),
        card(29, 'In review', { worktree: W(29) }),
        card(30, 'In progress', { claim: { machine: 'vps', runtime: 'Gemini CLI' } }),
        floorCard(31, 'Proposed: Idea', 'Backlog', { waitsOn: 'suggested', worktree: W(31), claim: { machine: 'vps', runtime: 'Claude Code' } }),
      ],
    }),
    floorBoard('q', { cards: [card(22, 'In progress', { worktree: worktreeIn('q', 22) })] }),
  ];
  const terminals = [
    agentTerminal('t1', { cwd: '/jobs/21', live: `${W(20)}/src`, state: 'working' }),
    agentTerminal('t2', { cwd: '/jobs/21', live: '/srv/o', state: 'idle', app: 'codex', program: CODEX }),
    agentTerminal('t3', { live: W(22), state: 'blocked' }),
    agentTerminal('t4', { live: W(23), state: 'done' }),
    agentTerminal('t5', { cwd: W(23), state: 'working' }),
    agentTerminal('t6', { live: W(23), state: 'error' }),
    agentTerminal('t7', { live: W(27), program: SHELL }),
    agentTerminal('remote/t8', { live: W(27), state: 'working' }),
    agentTerminal('t9', { live: W(270), state: 'working' }),
    agentTerminal('t10', { cwd: worktreeIn('q', 22), state: 'working' }),
    agentTerminal('t12', { live: W(29) }),
    agentTerminal('t13', { live: W(31), state: 'working' }),
  ];
  return { boards, terminals };
}

const AGENT_PROBLEMS = /^(Problem:|Agent state not read|Agent icons not read|Sessions not matched|Agents in job worktrees not matched)/;

test('each Floor card shows the agent Herdr shows on it and whether it works now, else the agent its claim names, and no agent it cannot read', async () => {
  const { boards, terminals } = agentFloor();
  const host = await agentScene(boards, terminals);
  const tree = host.render();
  const shows = (lines, marks, spins, lit) => ({ strings: lines, marks, spins, lit });
  for (const [id, expected, why] of [
    ['/repos/p#20', shows(['#20', 'Card 20', 'Building'], [CLAUDE_MARK], [900], PLAIN), "its live folder under the worktree ties t1 before its launch folder in #21's, and Herdr beats the claim"],
    ['/repos/p#21', shows(['Merge awaiting your yes', '#21', 'Card 21', 'Agent idle'], [CODEX_MARK], [], litIn('ansi2')), 'its launch folder ties t2 where its live folder does not'],
    ['/repos/p#22', shows(['Agent waiting on you', '#22', 'Card 22', 'Building'], [CLAUDE_MARK], [], litIn('blocked')), 'its live folder in the worktree ties t3'],
    ['/repos/p#23', shows(['#23', 'Card 23', 'Building'], [CLAUDE_MARK], [900], PLAIN), 'working outranks done and error'],
    ['/repos/p#24', shows(['#24', 'Card 24'], [CODEX_MARK], [], PLAIN), "no terminal is in its worktree, so its claim names Codex"],
    ['/repos/p#25', shows(['#25', 'Card 25'], [CLAUDE_MARK], [], PLAIN), 'Claude Code cloud is the Claude program'],
    ['/repos/p#26', shows(['#26', 'Card 26', 'Building'], [], [], PLAIN), 'a claim without a runtime names no agent'],
    ['/repos/p#27', shows(['#27', 'Card 27', 'Building'], [], [], PLAIN), "a shell, another machine's terminal and a folder beside the worktree tie nothing"],
    ['/repos/p#28', shows(['#28', 'Card 28', 'Building'], [], [], PLAIN), 'an unread card shows no agent'],
    ['/repos/p#29', shows(['#29', 'Card 29', 'Merging', 'Agent state not reported'], [CLAUDE_MARK], [], PLAIN), 'a terminal with no report'],
    ['/repos/p#30', shows(['Gemini CLI', '#30', 'Card 30', 'Building'], [], [], PLAIN), 'a runtime Herdr has no program for is its name'],
    ['/repos/p#31', shows(['Suggested card', '#31', 'Idea'], [], [], litIn('accent')), 'a Suggested card shows no agent'],
    ['/repos/q#22', shows(['#22', 'Card 22', 'Building'], [CLAUDE_MARK], [900], PLAIN), "its launch folder in q's worktree ties t10, never t3 in p's"],
  ]) {
    assert.deepEqual(tileView(tree, id), expected, `${id}: ${why}`);
  }
  assert.equal(sizeOf(floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}/repos/p#30`), 'Gemini CLI'), 11, 'a runtime word is 11 px');
  assert.deepEqual(strings(tree).filter((line) => AGENT_PROBLEMS.test(line)), [], 'every agent fact was read, so no line names one unread');
});

test('the Floor names every agent fact it could not read instead of showing a card without one', async () => {
  const { boards, terminals } = agentFloor();
  for (const [why, list, line] of [
    ['a terminal list that throws', new Error('herdr is starting'), 'Agent state not read: herdr is starting'],
    ['a terminal list holding a state it does not know', [...terminals, agentTerminal('t99', { live: '/srv/o', state: 'busy' })],
      'Agent state not read: the terminal list is not one this view can read'],
  ]) {
    const tree = (await agentScene(boards, list)).render();
    assertProblemLine(tree, line);
    assert.deepEqual(tileView(tree, '/repos/p#20'), { strings: ['#20', 'Card 20', 'Building'], marks: [CODEX_MARK], spins: [], lit: PLAIN }, `${why}: #20 falls back to its claim`);
  }
  for (const [why, programs, line] of [
    ['a program table that rejects', new Error('shell timed out'), 'Agent icons not read: shell timed out'],
    ['a program table that is not a list', {}, 'Agent icons not read: it is not a program list'],
  ]) {
    const tree = (await agentScene(boards, terminals, programs)).render();
    assertProblemLine(tree, line);
    assert.deepEqual(tileView(tree, '/repos/p#24'), { strings: ['Codex', '#24', 'Card 24'], marks: [], spins: [], lit: PLAIN }, `${why}: #24 shows its claim's runtime word`);
  }
  // A report's app is a field no tie reads, so a sibling's malformed one leaves the terminal list readable.
  const odd = { ...agentTerminal('t14', { live: '/srv/o', state: 'idle' }), report: { state: 'idle', app: 7 } };
  const oddTree = (await agentScene(boards, [...terminals, odd])).render();
  assert.ok(!strings(oddTree).some((line) => line.startsWith('Agent state not read')), `a malformed app is not an unread terminal list: ${strings(oddTree).join(' | ')}`);
  assert.deepEqual(tileView(oddTree, '/repos/p#20'), { strings: ['#20', 'Card 20', 'Building'], marks: [CLAUDE_MARK], spins: [900], lit: PLAIN },
    "a sibling's malformed app leaves #20 tied to t1");

  const asked = (card, fields) => [floorCard(card, 'Asks', 'In progress', { waitsOn: 'question', ...fields })];
  // The cache text leaves an undefined key out, so w1's and w2's cards have no `worktree` key.
  const rows = [
    floorBoard('w1', { waitsOnUnread: ['worktrees'], cards: asked(51, { worktree: undefined }) }),
    floorBoard('w2', { cards: asked(52, { worktree: undefined }) }),
    floorBoard('x1', { cards: [floorCard(53, 'Odd', 'In progress', { worktree: 7 })] }),
    floorBoard('x2', { cards: [floorCard(54, 'Odd', 'In progress', { claim: 'omarchy' })] }),
  ];
  const tree = (await agentScene(rows, [])).render();
  const building = (card) => [[], [], ['Blocking question', `#${card}`, 'Asks', 'Building'], [], []];
  assert.deepEqual(floorGrid(tree), [
    [['w1', 'No Herdr space for this project', 'At least 1 need you', 'What cards wait on not read: worktrees', 'Agents in job worktrees not matched to cards: the worktree list was not read', 'Open board →'], ...building(51)],
    [['w2', 'No Herdr space for this project', 'At least 1 need you', "Agents in job worktrees not matched to cards: its queue reader's release predates worktree reading", 'Open board →'], ...building(52)],
    [['x1', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
    [['x2', 'No Herdr space for this project', 'Open board →'], [UNREADABLE_ENTRY]],
  ], 'a worktree list not read is named and makes the count a floor; a worktree or claim the view cannot read makes the board unreadable');
});

test('the Floor lights a card whose agent waits on you and counts it once', async () => {
  const R = (card) => worktreeIn('r', card);
  const cards = [
    floorCard(40, 'Waits alone', 'In progress', { worktree: R(40) }),
    floorCard(41, 'Asks too', 'In progress', { waitsOn: 'question', worktree: R(41) }),
    floorCard(42, 'Builds', 'In progress', { worktree: R(42) }),
    floorCard(43, 'Paused', 'In progress', { waitsOn: 'usage-limit', worktree: R(43) }),
  ];
  // t19 comes first, so a card whose first tied terminal wins would read as building.
  const terminals = [
    agentTerminal('t19', { cwd: R(40), state: 'working' }),
    agentTerminal('t15', { live: R(40), state: 'blocked' }),
    agentTerminal('t16', { live: R(41), state: 'blocked' }),
    agentTerminal('t17', { live: R(42), state: 'working' }),
    agentTerminal('t18', { live: R(43), state: 'blocked' }),
  ];
  const tilesOf = (tree) => [40, 41, 42, 43].map((card) => tileView(tree, `/repos/r#${card}`));
  const view = (lines, spins, lit, marks) => ({ strings: lines, marks, spins, lit });
  const read = [
    view(['Agent waiting on you', '#40', 'Waits alone', 'Building'], [], litIn('blocked'), [CLAUDE_MARK]),
    view(['Blocking question', '#41', 'Asks too', 'Building', 'Agent waiting on you'], [], litIn('ansi5'), [CLAUDE_MARK]),
    view(['#42', 'Builds', 'Building'], [900], PLAIN, [CLAUDE_MARK]),
    view(['Stopped at a usage limit', '#43', 'Paused', 'Building', 'Agent waiting on you'], [], litIn('working'), [CLAUDE_MARK]),
  ];
  const projectCell = (tree) => floorGrid(tree)[0][0];

  const tree = (await agentScene([floorBoard('r', { cards })], terminals)).render();
  assert.deepEqual(tilesOf(tree), read, 'blocked outranks working; an agent waiting lights an unlit card in blocked and adds its line to a lit one, which keeps its kind');
  assert.deepEqual(projectCell(tree), ['r', 'No Herdr space for this project', '3 need you', 'Open board →'], 'three lit tiles, each counted once');

  const unread = (await agentScene([floorBoard('r', { cards })], new Error('herdr is starting'))).render();
  assert.deepEqual(tilesOf(unread), [
    view(['#40', 'Waits alone', 'Building'], [], PLAIN, []),
    view(['Blocking question', '#41', 'Asks too', 'Building'], [], litIn('ansi5'), []),
    view(['#42', 'Builds', 'Building'], [], PLAIN, []),
    view(['Stopped at a usage limit', '#43', 'Paused', 'Building'], [], litIn('working'), []),
  ], 'with no terminal list each card shows only its own kind, and no claim names an agent');
  assert.deepEqual(projectCell(unread), ['r', 'No Herdr space for this project', 'At least 2 need you', 'Open board →'], 'a terminal list not read makes the count a floor');

  const folderless = (await agentScene([floorBoard('r', { folder: null, cards })], terminals)).render();
  assert.deepEqual(tilesOf(folderless), read, 'the worktree ties hold without the folder');
  assert.deepEqual(projectCell(folderless), ['r', 'No Herdr space for this project', '3 need you', 'Open board →'],
    'no tie rule reads the folder, so a folder not read leaves the count exact and adds no line');
});

// new behaviour: a merge answer goes to the coordinator chat, so a merge awaiting push waits on the owner until it merges.
// Card 60 carries `answered: true`, the marker an older reader still sends where a card comment recorded the answer.
test('the Floor lights and counts a waiting merge whose answer was relayed', async () => {
  const cards = [
    floorCard(60, 'Relayed merge', 'Awaiting push', { waitsOn: 'merge', answered: true, worktree: worktreeIn('r', 60) }),
    floorCard(61, 'Waiting merge', 'Awaiting push', { waitsOn: 'merge' }),
  ];
  const terminals = [agentTerminal('t1', { live: worktreeIn('r', 60), state: 'working' })];
  const tree = (await agentScene([floorBoard('r', { cards })], terminals)).render();
  assert.deepEqual(floorGrid(tree), [[
    ['r', 'No Herdr space for this project', '2 need you', 'Open board →'],
    [],
    [],
    [],
    ['Merge awaiting your yes', '#60', 'Relayed merge', 'Building now', 'Merge awaiting your yes', '#61', 'Waiting merge'],
    [],
  ]], 'both merges stay in Awaiting your yes and both are counted');
  assert.deepEqual(tileView(tree, '/repos/r#60'), {
    strings: ['Merge awaiting your yes', '#60', 'Relayed merge', 'Building now'], marks: [CLAUDE_MARK], spins: [900], lit: litIn('ansi2'),
  }, 'the relayed merge is lit as a merge and keeps its agent line');
  assert.deepEqual(tileView(tree, '/repos/r#61'), {
    strings: ['Merge awaiting your yes', '#61', 'Waiting merge'], marks: [], spins: [], lit: litIn('ansi2'),
  }, 'the other merge is lit as before');
});

// Card #415's Floor matrix. The expected lines, roles, sizes and commands are worked by hand from the plan's Visual
// direction for each fixture, never read off the panel. The roles are read on the graphite theme, where a role's colour and
// its text shade differ from every other role's.
const GRAPHITE = MOCKUP.graphite;

// The Floor over `boards` on the graphite theme, with Herdr's terminals and sessions beside it.
async function matrixScene(boards, /** @type {{ items?: object[], terminalList?: object[], agentList?: object[] }} */ { items = [], terminalList = [], agentList = [] } = {}) {
  const host = await loadPanel(OK, FLOOR);
  Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' }, terminalList, agentList, agentPrograms: KNOWN_AGENTS });
  host.setCache({ ...panelCache(items), boards });
  await host.panel.load();
  return host;
}

const tileIn = (tree, id) => {
  const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}${id}`);
  assert.ok(tile, `${id} is drawn`);
  return tile;
};

// How far right of the left edge of `from` the content holding `to` starts: the left margins, paddings and borders of every
// element from `from` down to `to`, `to`'s own only where `own`.
function leftInset(from, to, own) {
  const parents = new Map(walk(from));
  const path = [];
  for (let node = to; node; node = parents.get(node)) path.unshift(node);
  assert.equal(path[0], from, 'the element lies under the one measured from');
  return (own ? path : path.slice(0, -1)).reduce((sum, node) => sum
    + ['m', 'mx', 'ml', 'p', 'px', 'pl'].reduce((total, name) => total + (lastCall(node, name) ?? 0), 0)
    + (lastCall(node, 'border_l') ?? (called(node, 'border_1').length > 0 ? 1 : 0)), 0);
}

// new behaviour: card #415 criterion 2: one left edge down a project cell. A text's edge is where its words are drawn, the
// Coordinator pill's where its box is, and a ghost control's where its words are, its own padding and outline counted.
test("every line and control of a Floor project cell starts at the name's left edge", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await loadPanel(OK, FLOOR);
  Object.assign(host, { spaceList: [herdrSpace('s1', '/repos/r1', [herdrTab('s1-coordinator', 'Coordinator')])],
    paneList: [herdrPane('p1', 's1-coordinator', 'working')] });
  host.setCache({ ...panelCache([]), boards: [floorBoard('r1', { cards: [floorCard(5, 'Ship it', 'Ready')] }), floorBoard('r2')] });
  await host.panel.load();
  const rows = floorRows(host.render());
  for (const [row, lines] of /** @type {[number, [string, boolean][]][]} */ ([
    [0, [['Coordinator working', false], ['Nothing for you', true], ['Open coordinator', true], ['Open board →', true]]],
    [1, [['No Herdr space for this project', true], ['Nothing for you', true], ['Open board →', true]]],
  ])) {
    const cell = rows[row][0];
    const insetOf = (text, own) => {
      const node = pathTo(cell, text).at(-1);
      assert.ok(node, `r${row + 1} draws ${text}: ${strings(cell).join(' | ')}`);
      return leftInset(cell, node, own);
    };
    assert.deepEqual(lines.map(([text, own]) => [text, insetOf(text, own)]), lines.map(([text]) => [text, insetOf(`r${row + 1}`, true)]),
      `r${row + 1}: every line and control starts at the name's left edge`);
  }
});

test("the Floor's headings and cards share one left inset in every column", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const tree = (await matrixScene(floorStageBoards())).render();
  const [table] = nodesOf(tree, 'table');
  const heads = floorHeads(tree);
  const cells = floorRows(tree)[0];
  const counts = ['1', '3', '3', '1', '1'];
  for (const [index, name] of STAGE_NAMES.entries()) {
    const head = heads[index + 1];
    const cell = cells[index + 1];
    for (const [what, column] of [['heading', head], ['cell', cell]]) {
      assert.ok(called(column, 'flex_1').length > 0, `${name}: the ${what} grows`);
      assert.deepEqual([lastCall(column, 'flex_basis'), lastCall(column, 'min_w')], [0, 0], `${name}: the ${what} grows equally from nothing`);
    }
    const path = pathTo(head, strings(head)[0]);
    const label = path.at(-1);
    const [card] = floorTiles(cell);
    assert.deepEqual([leftInset(head, label, true) - (lastCall(head, 'border_l') ?? 0), leftInset(cell, card, false) - (lastCall(cell, 'border_l') ?? 0)], [8, 8],
      `${name}: the heading and its cards start 8 inside the column`);
    assert.equal(leftInset(table, label, true), leftInset(table, card, false), `${name}: the heading and its cards share one left edge`);
    for (const node of path) {
      for (const pushed of ['justify_center', 'justify_end', 'justify_between', 'text_center', 'ml_auto']) {
        assert.equal(called(node, pushed).length, 0, `${name}: nothing centres the heading or pushes it right (${pushed})`);
      }
    }
    assert.equal(strings(head)[0], name, `${name}: the heading is drawn in sentence case`);
    const row = path.at(-2);
    const chip = row.kids[row.kids.indexOf(label) + 1];
    assert.deepEqual(chip && strings(chip), [counts[index]], `${name}: the count chip comes straight after the heading`);
    assert.equal(called(chip, 'ml_auto').length, 0, `${name}: the count chip is not pushed right`);
    assert.equal(sizeOf(head, strings(head)[0]), 11.5, `${name}: the heading is 11.5`);
    assert.ok(path.some((node) => called(node, 'font_semibold').length > 0), `${name}: the heading is semibold`);
    assert.equal(colourOf(head, strings(head)[0]), GRAPHITE.muted, `${name}: the heading is muted`);
  }
  assert.deepEqual([lastCall(heads[0], 'w'), lastCall(cells[0], 'w')], [205, 205], 'the project column is 205 wide in the heading row and the project row');
});

test("the Floor marks 1 Next on each project's first ready card and on none where the build order is not read", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const ready = (card, title, order, fields) => floorCard(card, title, 'Ready', { order, ...fields });
  const tree = (await matrixScene([
    // A proposal holds the first place of the column and takes no badge; the first card after it does, though blocked.
    floorBoard('a', { cards: [ready(2, 'Proposed: Idea', 1, { waitsOn: 'suggested' }), ready(4, 'Top', 2, { blockers: [9] }), ready(6, 'Second', 3, { blockers: [4] })] }),
    floorBoard('b', { cards: [ready(3, 'First', 1), ready(5, 'Then', 2)] }),
    floorBoard('c', { orderUnread: 'the order file was not readable', cards: [ready(7, 'Unordered', 1)] }),
    floorBoard('d', { cards: [ready(8, 'Out of place', 2), ready(10, 'Also', 1)] }),
  ])).render();
  /** @type {[string, string[]][]} */
  const tiles = [
    ['/repos/a#2', ['Suggested card', '#2', 'Idea']],
    ['/repos/a#4', ['#4', '1', 'Next', 'Top', 'Blocked: waits for 9']],
    ['/repos/a#6', ['#6', 'Second', 'Blocked: waits for 4']],
    ['/repos/b#3', ['#3', '1', 'Next', 'First']],
    ['/repos/b#5', ['#5', 'Then']],
    ['/repos/c#7', ['#7', 'Unordered']],
    ['/repos/d#8', ['#8', 'Out of place']],
    ['/repos/d#10', ['#10', 'Also']],
  ];
  for (const [id, lines] of tiles) {
    assert.deepEqual(strings(tileIn(tree, id)), lines, id);
  }
  const first = tileIn(tree, '/repos/b#3');
  assert.deepEqual([sizeOf(first, 'Next'), colourOf(first, 'Next')], [10, MOCKUP_SHADES.graphite.ansi5], 'Next is 10 in ansi5');
  assert.ok(pathTo(first, 'Next').some((node) => called(node, 'font_bold').length > 0), 'Next is bold');
});

test('a parked Floor card names the machine that holds it and stays out of the need you count', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const asks = (card, fields) => floorCard(card, `Card ${card}`, 'In progress', { waitsOn: 'question', ...fields });
  const elsewhere = { elsewhere: 'studio' };
  const tree = (await matrixScene([
    floorBoard('a', { cards: [
      floorCard(5, 'Card 5', 'Awaiting push', { waitsOn: 'merge' }),
      asks(7),
      asks(8, { worktree: worktreeIn('a', 8) }),
      asks(9),
      asks(10, { waitsOn: 'failure' }),
    ] }),
    // Another project's card of a parked card's number is not parked.
    floorBoard('b', { cards: [asks(7)] }),
  ], {
    items: [queueItem('merge', 5, elsewhere), queueItem('question', 7, elsewhere), queueItem('question', 8, elsewhere), queueItem('question', 9),
      queueItem('question', 10, elsewhere)],
    terminalList: [agentTerminal('t1', { live: worktreeIn('a', 8), state: 'blocked' })],
  })).render();
  const faceOf = (id) => floorTileFace(tileIn(tree, id));
  const look = (id) => [called(faceOf(id), 'border_dashed').length > 0, lastCall(faceOf(id), 'border_color'), lastCall(faceOf(id), 'bg')];
  for (const [id, kind] of [['/repos/a#5', 'Merge awaiting your yes'], ['/repos/a#7', 'Blocking question']]) {
    const lines = strings(tileIn(tree, id));
    assert.ok(lines.includes('Parked on studio'), `${id} names the machine that holds it: ${lines.join(' | ')}`);
    assert.ok(!lines.includes(kind), `${id} draws no kind line: ${lines.join(' | ')}`);
    assert.deepEqual(look(id), [true, GRAPHITE.muted, GRAPHITE.canvas], `${id} has a dashed muted outline on canvas, with no tint`);
    assert.equal(colourOf(faceOf(id), 'Parked on studio'), MOCKUP_SHADES.graphite.idle, `${id}: the chip is in idle`);
    // existing behaviour
    assert.ok(tooltipOf(tileIn(tree, id)).includes('Parked on studio'), `${id}: the tooltip names the machine: ${tooltipOf(tileIn(tree, id))}`);
  }
  // existing behaviour: a failure is no parked kind, so a parked card's own failure stays lit.
  const failed = strings(tileIn(tree, '/repos/a#10'));
  assert.ok(failed.includes('Parked on studio') && failed.includes('Run failed'), `a parked card that failed names both: ${failed.join(' | ')}`);
  assert.deepEqual([lastCall(faceOf('/repos/a#10'), 'border_color'), lastCall(faceOf('/repos/a#10'), 'bg')], [GRAPHITE.blocked, `${GRAPHITE.blocked}1f`],
    'its failure lights it');
  const local = strings(tileIn(tree, '/repos/a#8'));
  assert.ok(local.includes('Parked on studio') && local.includes('Agent waiting on you') && !local.includes('Blocking question'),
    `a parked card with a local agent waiting names both: ${local.join(' | ')}`);
  assert.deepEqual([lastCall(faceOf('/repos/a#8'), 'border_color'), lastCall(faceOf('/repos/a#8'), 'bg')], [GRAPHITE.blocked, `${GRAPHITE.blocked}1f`],
    'the local agent waiting lights it');
  for (const id of ['/repos/a#9', '/repos/b#7']) {
    assert.ok(strings(tileIn(tree, id)).includes('Blocking question'), `${id} is held here and is lit`);
    assert.deepEqual(look(id), [false, GRAPHITE.ansi5, `${GRAPHITE.ansi5}1f`], `${id} keeps its own light`);
  }
  assert.deepEqual(floorGrid(tree).map(([project]) => project.filter((line) => line.endsWith('need you'))), [['3 need you'], ['1 need you']],
    'a counts the local agent, the question held here and the failure, never the two parked cards with no agent');
  const pills = [...walk(nodeWithId(tree, 'fabraik-queue-view-tab-decisions'))].map(([node]) => node).filter((node) => lastCall(node, 'h') === 18);
  assert.deepEqual(pills.map(flatText), ['1'], "the header's count leaves out the four parked items");
});

// A coordinated job's terminal in `card`'s worktree of project r, with the job labels the coordinator writes for `named`, a
// run `minutes` old.
const cardJob = (address, card, minutes, { named = card, state = 'working', fields = {} } = {}) => ({
  ...agentTerminal(address, { live: worktreeIn('r', card), state }),
  labels: { 'fabraik.role': 'job', 'fabraik.card': String(named), 'fabraik.runstart': new Date(Date.now() - minutes * 60000).toISOString().replace('.000Z', 'Z'), ...fields },
});
const delivery = (phase) => ({ 'fabraik.delivery': JSON.stringify({ phase }) });
const jobCard = (card, column = 'In progress', fields) => floorCard(card, `Card ${card}`, column, { worktree: worktreeIn('r', card), ...fields });
const sessions = (count) => Array.from({ length: count }, (_, index) => herdrAgent(`t${index + 1}`, 'working', index + 1));

// The element that holds a card's tile and whatever is drawn beside its button: the button's parent, or the button itself
// where that parent is the stage cell.
function tileBox(tree, id) {
  const tile = tileIn(tree, id);
  const parent = new Map(walk(tree)).get(tile);
  return parent.kind === 'table-cell' ? tile : parent;
}
const openTabs = (tree, id) => buttonsIn(tileBox(tree, id)).filter((button) => nameOf(button) === 'Open tab');

test('a Building card shows its step, how long its job has run and Open tab, and leaves out what no job on this computer gives', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cards = [
    jobCard(10), jobCard(11), jobCard(12, 'In review'), jobCard(13), jobCard(14),
    floorCard(15, 'Card 15', 'In progress', { claim: { machine: 'vps', runtime: 'Claude Code' } }),
    jobCard(16, 'In progress', { showFirst: true }), jobCard(17), jobCard(18), jobCard(19),
  ];
  const unlabelled = { ...agentTerminal('t4', { live: worktreeIn('r', 13), state: 'working' }), labels: {} };
  const tree = (await matrixScene([floorBoard('r', { moves: true, cards })], {
    terminalList: [
      cardJob('t1', 10, 192),
      cardJob('t2', 11, 42, { fields: delivery('waiting') }),
      cardJob('t3', 12, 5, { state: 'idle' }),
      unlabelled,
      cardJob('t5', 14, 77, { named: 99 }),
      cardJob('t6', 16, 7, { state: 'blocked' }),
      cardJob('t7', 17, 9, { fields: { 'fabraik.runstart': 'yesterday' } }),
      cardJob('t8', 18, 60, { fields: delivery('open') }),
      // existing behaviour: Herdr lists no session for this terminal, so its job has no tab to open.
      cardJob('t9', 19, 8),
    ],
    agentList: sessions(8),
  })).render();
  /** @type {[number, string[], number, boolean, boolean, string][]} */
  const expected = [
    [10, ['#10', '3h 12m', 'Card 10', 'Building'], 2, true, true, 'a working job'],
    [11, ['#11', '42m', 'Card 11', 'Proof ready'], 3, true, true, 'a job that reached its proof'],
    [12, ['#12', '5m', 'Card 12', 'Merging', 'Agent idle'], 4, false, true, 'an idle job on a card in review'],
    [13, ['#13', 'Card 13', 'Building'], 2, true, false, 'a terminal with no job labels'],
    [14, ['#14', 'Card 14', 'Building'], 2, true, false, "a job that names another card"],
    [15, ['#15', 'Card 15', 'Building'], 2, false, false, 'no terminal on this computer'],
    [16, ['Agent waiting on you', '#16', '7m', 'Card 16', 'Building', 'Show me first'], 2, false, true, 'a marked card whose job waits'],
    [17, ['#17', 'Card 17', 'Building'], 2, true, false, "a job whose run start cannot be read"],
    [18, ['#18', '1h 0m', 'Card 18', 'Merging'], 4, true, true, 'a job whose pull request is open'],
    [19, ['#19', '8m', 'Card 19', 'Building'], 2, true, false, 'a job that names this card and has no tab to open'],
  ];
  for (const [card, lines, step, spins, tab, why] of expected) {
    const id = `/repos/r#${card}`;
    const tile = tileIn(tree, id);
    assert.deepEqual(strings(tile), lines, `${why}: card ${card}'s lines`);
    assert.deepEqual(nodesOf(tile, 'progress').map(labelOf), [`Step ${step} of 4, ${['Started', 'Building', 'Proof ready', 'Merging'][step - 1]}`],
      `${why}: card ${card}'s four-step bar`);
    const spinners = nodesOf(tile, 'svg').filter((node) => node.path === SPINNER);
    assert.equal(spinners.length, spins ? 1 : 0, `${why}: card ${card} draws the spinner only while its agent works`);
    for (const spinner of spinners) {
      assert.deepEqual([lastCall(spinner, 'size'), lastCall(spinner, 'text_color'), lastCall(spinner, 'spin')], [12, GRAPHITE.working, 900],
        `card ${card}: the spinner is 12 in working`);
      const parents = new Map(walk(tile));
      let named = spinner;
      while (named !== tile && labelOf(named) === undefined) named = parents.get(named);
      assert.ok(named !== tile && labelOf(named) === 'Building now', `card ${card}: the spinner is named Building now`);
    }
    assert.equal(openTabs(tree, id).length, tab ? 1 : 0, `${why}: card ${card} ${tab ? 'offers' : 'offers no'} Open tab`);
  }
  const face = tileIn(tree, '/repos/r#10');
  assert.deepEqual([sizeOf(face, '3h 12m'), colourOf(face, '3h 12m')], [11, GRAPHITE.dim], 'the elapsed time is 11 in dim');
  assert.deepEqual(pathTo(face, '3h 12m').flatMap((node) => called(node, 'font_family')).at(-1), ['Fira Code'], 'the elapsed time is monospace');
  assert.deepEqual([sizeOf(face, 'Building'), colourOf(face, 'Building')], [11, GRAPHITE.muted], 'the step name is 11 muted');
  assert.equal(colourOf(tileIn(tree, '/repos/r#16'), 'Show me first'), MOCKUP_SHADES.graphite.blocked, 'the Show me first chip is in blocked');
  const [open] = openTabs(tree, '/repos/r#10');
  assert.deepEqual([lastCall(open, 'h'), lastCall(open, 'bg'), lastCall(open, 'border_color')], [24, GRAPHITE.raised, GRAPHITE.muted],
    'Open tab is 24 high, raised, outlined in muted');
  assert.equal(sizeOf(open, 'Open tab'), 11.5, 'Open tab is 11.5');
  assert.ok(pathTo(open, 'Open tab').some((node) => called(node, 'font_medium').length > 0), 'Open tab is medium');
});

// new behaviour: card #415: in a narrow tile Open tab covers no chip and the elapsed time is not cut. Oracle: Open tab's
// measured 67 by 24 and WCAG 1.4.4, no loss of content at 200%.
test('a Building tile keeps an empty place for Open tab after its chips and lets the elapsed time wrap', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const cards = [jobCard(30, 'In progress', { showFirst: true }), jobCard(31, 'In progress', { showFirst: true }), jobCard(32)];
  const tree = (await matrixScene([floorBoard('r', { cards })], {
    terminalList: [cardJob('t1', 30, 3), cardJob('t2', 32, 4)],
    agentList: sessions(2),
  })).render();
  // The last child of a tile's face: the row of its chips and of Open tab's place.
  const foot = (card) => tileIn(tree, `/repos/r#${card}`).kids[0].kids.at(-1);
  const isPlace = (node) => node.kind === 'div' && node.kids.length === 0 && called(node, 'flex_none').length > 0
    && called(node, 'ml_auto').length > 0 && lastCall(node, 'w') >= 67 && lastCall(node, 'h') === 24;

  for (const [card, chip, tab, why] of [[30, true, true, 'a chip and Open tab'], [31, true, false, 'a chip and no Open tab'], [32, false, true, 'Open tab and no chip']]) {
    const row = foot(card);
    assert.equal(openTabs(tree, `/repos/r#${card}`).length, tab ? 1 : 0, `${why}: card ${card} ${tab ? 'offers' : 'offers no'} Open tab`);
    assert.deepEqual(strings(row), chip ? ['Show me first'] : [], `${why}: card ${card}'s last row holds its chips`);
    assert.ok(called(row, 'flex_wrap').length > 0, `${why}: card ${card}'s chips' row wraps`);
    assert.equal(row.kids.filter(isPlace).length, tab ? 1 : 0, `${why}: card ${card} ${tab ? 'keeps' : 'keeps no'} place for Open tab`);
    if (tab) assert.ok(isPlace(row.kids.at(-1)), `${why}: card ${card}'s place comes after its chips`);
  }
  const timeRow = pathTo(tileIn(tree, '/repos/r#30'), '3m').at(-2);
  assert.ok(strings(timeRow).includes('#30') && called(timeRow, 'flex_wrap').length > 0, 'the row of the reference and the elapsed time wraps');
});

// A press on a control drawn over a tile, as the kit delivers it: the control's own handlers run, and the press then
// reaches the tile beneath unless one of them stopped it.
async function pressOverTile(host, control, tile) {
  const stopped = host.stopped;
  await host.task((cx) => handlerOf(control, 'on_mouse_down')?.({ button: 'left', click_count: 1, position: { x: 0, y: 0 } }, cx));
  if (control.click) await host.click(control);
  if (host.stopped === stopped) await host.click(tile);
}

test("Open tab on a Floor card goes to its job's tab and never opens the sheet", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  // A fresh Floor for each press, so that nothing the first one did to its view keeps the second from running.
  const press = async (gone) => {
    const host = await matrixScene([floorBoard('r', { cards: [jobCard(20), jobCard(21)] })], {
      terminalList: [cardJob('t1', 20, 3), cardJob('t2', 21, 4)],
      agentList: sessions(2),
    });
    const tree = host.render();
    const tile = tileIn(tree, '/repos/r#21');
    const [open] = openTabs(tree, '/repos/r#21');
    assert.ok(open, 'card 21 offers Open tab');
    assert.ok(called(tileBox(tree, '/repos/r#21'), 'relative').length > 0, 'Open tab and its tile share one relative wrapper');
    assert.ok(!buttonsIn(tile).includes(open), "Open tab is beside the tile's button, not inside it");
    if (gone) host.agentList = [];
    await pressOverTile(host, open, tile);
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `the press opens no sheet${gone ? ', its session gone since the drawing' : ''}`);
    return host.runs;
  };
  assert.deepEqual(await press(false), [['space.select', { id: 'space-2' }], ['tab.select', { id: 'tab-2' }], ['pane.focus', { terminal: 't2' }]],
    "the press goes to card 21's job tab");
  assert.deepEqual(await press(true), [], 'a session gone since the drawing runs nothing');
});

// new behaviour: card #415 claim 4.5. Oracle: the card's criteria 3 and 5 and the Visual direction's "Foot, running job" row: the
// sheet offers its tab where the tile's own Open tab stands.
test("a running card's sheet says when its proof will show and opens its job tab", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const later = "Screenshots and test results show once this job's proof is ready.";
  const goes = [['space.select', { id: 'space-2' }], ['tab.select', { id: 'tab-2' }], ['pane.focus', { terminal: 't2' }]];
  const cards = [jobCard(10), jobCard(12, 'In review'), jobCard(13), jobCard(14), jobCard(15), jobCard(19), jobCard(5, 'Awaiting push', { waitsOn: 'merge' }),
    floorCard(4, 'Card 4', 'Ready')];
  const scene = async (props) => {
    const host = await loadPanel(OK, props);
    Object.assign(host, { agentPrograms: KNOWN_AGENTS, agentList: sessions(5), terminalList: [cardJob('t1', 12, 5, { state: 'idle' }), cardJob('t2', 10, 192),
      { ...cardJob('t3', 13, 1), labels: {} }, cardJob('t4', 14, 77, { named: 99 }), cardJob('t5', 5, 9), cardJob('t9', 19, 8)] });
    host.setCache({ ...panelCache([]), boards: [floorBoard('r', { cards })] });
    await host.panel.load();
    return host;
  };
  for (const [name, props, opener] of /** @type {[string, object, (card: number) => string][]} */ ([
    ['the Floor', FLOOR, (card) => `${FLOOR_ID}/repos/r#${card}`],
    ['the Board', { view: 'board', repository: '/repos/r' }, (card) => `${BOARD_ID}title-${card}`],
  ])) {
    const open = async (card) => {
      const host = await scene(props);
      await host.click(nodeWithId(host.render(), opener(card)));
      return host;
    };
    const jobTabs = (host) => buttonsIn(nodeWithId(host.render(), SHEET_ID)).filter((button) => nameOf(button) === 'Open job tab');
    for (const [card, running, tab, why] of /** @type {[number, boolean, boolean, string][]} */ ([
      [10, true, true, 'a working job'],
      [12, true, true, 'an idle job on a card in review'],
      [13, true, false, 'a terminal with no job labels'],
      [14, true, false, "another card's job"],
      [15, true, false, 'no terminal on this computer'],
      [19, true, false, 'a job with no tab to open'],
      [5, false, false, 'a card awaiting a yes, whose tile offers no tab'],
      [4, false, false, 'a card not started'],
    ])) {
      const host = await open(card);
      if (running) {
        assert.equal(sheetLines(host).filter((line) => line === later).length, 1, `${name}, ${why}: the sheet says when its proof will show: ${sheetLines(host).join(' | ')}`);
      } else if (card === 4) assert.ok(!sheetLines(host).includes(later), `${name}, ${why}: the sheet promises no proof`);
      assert.equal(jobTabs(host).length, tab ? 1 : 0, `${name}, ${why}: the sheet ${tab ? 'offers' : 'offers no'} Open job tab`);
      assert.deepEqual(commandsRun(host).filter((command) => command === 'proof'), [], `${name}, ${why}: no proof is read`);
    }

    const host = await open(10);
    const [button] = jobTabs(host);
    assertSheetControl(button, `${name}: Open job tab`);
    assert.ok(buttonsIn(sheetFootOf(host.render())).some((found) => nameOf(found) === 'Open job tab'), `${name}: Open job tab is in the foot`);
    await host.click(button);
    assert.deepEqual(host.runs, goes, `${name}: the press goes to its job's tab`);

    const gone = await open(10);
    const [stale] = jobTabs(gone);
    gone.agentList = [];
    await gone.click(stale);
    assert.deepEqual(gone.runs, [], `${name}: with its session gone since the drawing, the press runs nothing`);

    const closed = await open(10);
    const [left] = jobTabs(closed);
    await closed.press('escape');
    await closed.click(left);
    assert.deepEqual(closed.runs, [], `${name}: once the sheet closed, its control runs nothing`);
  }
});

test('the Floor and the Board redraw each minute while open and stop on close', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {[string, object][]} */
  const views = [['the Floor', FLOOR], ['the Board', { view: 'board', repository: '/repos/a' }]];
  for (const [name, props] of views) {
    const host = await loadPanel(OK, props, { lifecycle: true });
    host.setCache(readOfAge(1000));
    await host.started();
    const minutes = host.timers.filter((timer) => timer.ms === 60000);
    assert.equal(minutes.length, 1, `${name} starts one minute timer`);
    const [minute] = minutes;
    for (const [visible, redraws] of [[true, 1], [true, 1], [false, 0]]) {
      host.windowValue = { visible };
      const before = host.notified;
      minute.handler(host.cx);
      assert.equal(host.notified - before, redraws, `${name}, its window ${visible ? 'showing' : 'hidden'}: the minute redraws ${redraws} times`);
    }
    assert.equal(minute.cancelled, false, `${name} keeps the timer while open`);
    await host.panel.close();
    assert.equal(minute.cancelled, true, `${name} ends the timer on close`);
  }
});

test('the Floor offers Open coordinator only where one runs and its press goes to that Coordinator', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const space = (id, folder) => herdrSpace(id, `/repos/${folder}`, [herdrTab(`${id}-coordinator`, 'Coordinator')]);
  const shell = /** @type {any} any because herdrPane types a full agent, and a shell pane holds none */ ({ name: 'bash', key: 'bash', shell: true, agent: false });
  // r1's Coordinator works, r2's waits on you, r3 has no Herdr space, r4's is stopped and two spaces open r5's folder.
  const floor = async () => {
    const host = await loadPanel(OK, { ...FLOOR, overlay: 'overlay-7' });
    host.spaceList = [space('s1', 'r1'), space('s2', 'r2'), space('s4', 'r4'), space('s5', 'r5'), herdrSpace('s6', '/repos/r5', [])];
    host.paneList = [herdrPane('p1', 's1-coordinator', 'working'), herdrPane('p2', 's2-coordinator', 'blocked'),
      herdrPane('p4', 's4-coordinator', null, shell), herdrPane('p5', 's5-coordinator', 'working')];
    host.setCache({ ...panelCache([]), boards: [floorBoard('r1', { cards: [floorCard(5, 'Ship it', 'Ready')] }), ...['r2', 'r3', 'r4', 'r5'].map((folder) => floorBoard(folder))] });
    await host.panel.load();
    return host;
  };
  const projectCell = (host, row) => floorRows(host.render())[row][0];
  const openersIn = (host, row) => buttonsIn(projectCell(host, row)).filter((button) => nameOf(button) === 'Open coordinator');
  const openerIn = (host, row) => {
    const [open] = openersIn(host, row);
    assert.ok(open, `r${row + 1}, whose Coordinator runs, offers Open coordinator`);
    return open;
  };

  const drawn = await floor();
  for (const [row, line] of /** @type {[number, string][]} */ ([[0, 'Coordinator working'], [1, 'Coordinator waiting on you']])) {
    openerIn(drawn, row);
    assert.equal(openersIn(drawn, row).length, 1, `r${row + 1} offers it once`);
    assert.deepEqual(strings(projectCell(drawn, row)), [`r${row + 1}`, line, 'Nothing for you', 'Open coordinator', 'Open board →'],
      `r${row + 1}: the pill, the need line, Open coordinator, then Open board`);
  }
  for (const [row, why] of [[2, 'no Herdr space'], [3, 'a stopped Coordinator'], [4, 'a Coordinator not read']]) {
    assert.equal(openersIn(drawn, Number(row)).length, 0, `${why} offers no Open coordinator`);
  }

  // A fresh Floor for each press, so that nothing an earlier one did to its view keeps a later one from running.
  for (const [row, id, pane] of /** @type {[number, string, string][]} */ ([[0, 's1', 'p1'], [1, 's2', 'p2']])) {
    const host = await floor();
    await host.click(openerIn(host, row));
    assert.deepEqual(host.runs, [['space.select', { id }], ['tab.select', { id: `${id}-coordinator` }], ['pane.focus', { terminal: `term-${pane}` }]],
      `r${row + 1}'s press goes to its own Coordinator`);
    assert.deepEqual(host.closedOverlays, ['overlay-7'], `r${row + 1}'s press closes the view`);
  }

  for (const [why, gone] of /** @type {[string, (host: PanelHost) => void][]} */ ([
    ['its tab gone', (host) => { host.spaceList = [herdrSpace('s1', '/repos/r1', [])]; }],
    ['its pane gone', (host) => { host.paneList = []; }],
    ['its space gone', (host) => { host.spaceList = []; }],
  ])) {
    const host = await floor();
    const open = openerIn(host, 0);
    gone(host);
    await host.click(open);
    assert.deepEqual([host.runs, host.closedOverlays], [[], []], `${why} since the drawing, the press runs nothing and keeps the view`);
  }

  const covered = await floor();
  await covered.click(tileIn(covered.render(), '/repos/r1#5'));
  assert.ok(nodeWithId(covered.render(), SHEET_ID), 'the side sheet is open');
  for (const button of [openerIn(covered, 0), named(projectCell(covered, 0), 'Open the r1 board')]) {
    assert.equal(isDisabled(button), true, `${nameOf(button)} is off under the sheet`);
    await covered.click(button);
  }
  assert.deepEqual([covered.runs, covered.overlays, covered.closedOverlays], [[], [], []], 'and neither takes a press');
});

test("a view's Close and the sheet's Close are outlined in muted, and the Inbox's Close keeps the border role", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const scene = async (props) => {
    const host = await loadPanel(OK, props);
    Object.assign(host, GRAPHITE_SCENE);
    host.setCache(sheetCache(SHEET_CARDS));
    await host.panel.load();
    return host;
  };
  const outlined = (tree, id, role, what) => {
    const close = nodeWithId(tree, id);
    assert.ok(close, `${what} is drawn`);
    assert.equal(lastCall(close, 'border_color'), MOCKUP.graphite[role], `${what} is outlined in ${role}`);
    assert.equal(lastCall(pathTo(close, 'Esc').at(-1), 'border_color'), MOCKUP.graphite.border, `${what}: its Esc keycap keeps border`);
  };
  const floor = await scene({ ...FLOOR, overlay: 'overlay-7' });
  outlined(floor.render(), 'fabraik-queue-view-close', 'muted', "the Floor's view Close");
  const board = await scene({ view: 'board', repository: '/repos/a', overlay: 'overlay-7' });
  outlined(board.render(), 'fabraik-queue-view-close', 'muted', "the Board's view Close");
  await floor.click(cardTileOf(floor.render(), 2));
  outlined(floor.render(), SHEET_CLOSE_ID, 'muted', "the card sheet's Close");
  const inbox = await scene({});
  outlined(inbox.render(), 'fabraik-queue-panel-close', 'border', "the Inbox's Close");
});
