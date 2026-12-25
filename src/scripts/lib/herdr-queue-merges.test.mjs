// herdr-queue-merges.test.mjs: the panel's merge reports: merged lines, the report sheet, kept reports and seen marks. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt } from './run-receipt.mjs';
import { reportDocument, keptNameOf, called, isDisabled, loadPanel, readCache, walk, buttonsIn, labelOf, OK, HOME, keyOf, queueItem, nameOf, strings,
  nodesOf, queueCall, ran, named, controlName, sendName, MERGE_PLACEHOLDER, DECISIONS, decisionsScene, itemButtons, buttonOf, selectCard, FLOOR_ID,
  NOON_12TH, floorScene, pathTo, SHEET_ID, SHEET_CLOSE_ID, SHEET_PANEL_ID, SHEET_CARDS, sheetCache, nodeWithId, cardTileOf, hasShade, trackedFocused,
  pressOutsideSheet, sheetLines, SHEET_END_ID, BOARD_ID, boardColumnOf, titleOf, boardScene, moveCache, SHOW_CARDS, switchesIn, sheetSwitchOf,
  mergeOf, MERGES, mergeCache, mergeKey, reportRead, digestOpener, floorTileOf, keyIn, flowOf, assertInOrder, SEEN_KEY, SEEN_NOW, MERGE_VIEW_PROPS,
  seenScene, SHEET_BODY_ID, SHEET_PULL_ID, drawnIn, lastCall, inboxScene, herdrAgent, waitingMenu, panelCache, cardOf, selectedScene, DELIVER_VERSION,
  storedShot, pressesOf, sideOf, declared, assertControl, assertImagePress, flatText, DIGEST_ID, pressMergedBar, tooltipOf, NON_ZERO_NOTE, receiptLine,
  receiptsOf, bodyOf, resultsOf, badgeColoursOf, inDone, sheetHeadOf, floorBoard, floorCard, sizeOf, colourOf, MOCKUP,
  GRAPHITE_SCENE } from './herdr-queue-fixtures.mjs';
/** @typedef {import('./herdr-queue-fixtures.mjs').Exec} Exec */
/** @typedef {import('./herdr-queue-fixtures.mjs').ExecResult} ExecResult */
/** @typedef {import('./herdr-queue-fixtures.mjs').PanelHost} PanelHost */

const SHEET_SHOTS_ID = `${FLOOR_ID}sheet-shots`;

// Where the queue keeps the report of the merge whose key is `key`, `<repository>@<sha>`: the file is named by its sha and a digest of its repository.
const keptFileOf = (key) => `${HOME}/fabraik-queue/reports/${keptNameOf(key.slice(0, key.lastIndexOf('@')), key.slice(key.lastIndexOf('@') + 1))}`;
const mergeSheetName = (merge) => `a merge ${merge.sha.slice(0, 7)}`;

const MERGE_VIEWS = [
  { name: 'the Decisions view', scene: decisionsScene, opener: digestOpener, chipRow: digestOpener },
  { name: 'the Floor', scene: floorScene, opener: floorTileOf, chipRow: floorTileOf },
  {
    name: 'the Board',
    scene: (cache, execResult) => boardScene('/repos/a', cache, execResult),
    opener: (tree, merge) => buttonsIn(boardColumnOf(tree, 'merged')).find((button) => strings(button).includes(merge.subject)),
    chipRow: (tree, merge) => nodeWithId(tree, `${BOARD_ID}merged-line-${merge.sha}`),
  },
];

const REPORT_READING = "Reading this merge's report";
const sheetButtons = (host, name) => buttonsIn(nodeWithId(host.render(), SHEET_ID)).filter((button) => nameOf(button) === name);

test("a merged line, tile or entry is a button that opens its merge's sheet in every view", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  for (const { name, scene, opener } of MERGE_VIEWS) {
    for (const merge of MERGES) {
      const host = await scene(mergeCache(), () => reportRead(merge));
      const button = opener(host.render(), merge);
      assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
      assert.ok(button.click !== null && !isDisabled(button), `${name}: ${merge.subject} takes a press`);
      await host.click(button);
      const tree = host.render();
      const sheet = nodeWithId(tree, SHEET_ID);
      assert.ok(sheet, `${name}: a press on ${merge.subject} draws the sheet`);
      assert.equal(called(sheet, 'role').at(-1)?.[0], 'dialog', `${name}: the sheet is a dialog`);
      assert.equal(labelOf(sheet), mergeSheetName(merge), `${name}: the sheet is named by its folder and merge`);
      assert.ok(hasShade(tree), `${name}: a chrome shade is drawn behind the sheet`);
      assert.ok(trackedFocused(sheet), `${name}: focus moves into the sheet`);
      assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${name}: opening runs the queue's report of that merge and no refresh`);
      assert.deepEqual(host.runs, [], `${name}: opening runs no Herdr command`);
    }
  }
});

test('the merge sheet keeps the keyboard, leaves the view beneath inert and gives focus back to its opener', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const reply = () => reportRead(merge);

  // 1. In the Decisions view, drawn in an overlay so its Close is drawn, every button beneath the sheet takes no press or
  // Tab, and those buttons include a rail row, the three view tabs, Refresh, Close and the selected merge's controls; c
  // clears nothing while the sheet is open, and clears the digest once it is closed.
  const items = [queueItem('merge', 5), queueItem('suggested', 8, { scope: 'Build the thing.' }),
    queueItem('failure', 10), queueItem('failure', 13)];
  for (const { name, opener } of MERGE_VIEWS.slice(0, 1)) {
    const host = await loadPanel(reply, { ...DECISIONS, overlay: 'overlay-7' });
    host.setCache(mergeCache(MERGES, items));
    await host.panel.load();
    await selectCard(host, keyOf(13));
    await host.click(buttonOf(host.render(), keyOf(13), 'Dismiss'));
    await selectCard(host, keyOf(5));
    const mergeControls = itemButtons(host.render(), keyOf(5)).map((found) => found.elementId);
    assert.equal(mergeControls.length, 2, `${name}: the selected merge draws Put aside and its send`);
    const button = opener(host.render(), merge);
    assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
    await host.click(button);
    const tree = host.render();
    const inSheet = new Set(buttonsIn(nodeWithId(tree, SHEET_ID)));
    const beneath = buttonsIn(tree).filter((found) => !inSheet.has(found));
    const ids = beneath.map((found) => found.elementId);
    assert.ok(ids.some((id) => id?.startsWith('fabraik-queue-row:')), `${name}: a rail row is beneath the sheet: ${ids.join(' | ')}`);
    for (const id of [...['decisions', 'floor', 'board'].map((view) => `fabraik-queue-view-tab-${view}`), 'fabraik-queue-view-refresh', 'fabraik-queue-view-close', ...mergeControls]) {
      assert.ok(ids.includes(id), `${name}: ${id} is beneath the sheet: ${ids.join(' | ')}`);
    }
    for (const drawn of MERGES) assert.ok(beneath.includes(opener(tree, drawn)), `${name}: the line of ${drawn.subject} is beneath the sheet`);
    for (const found of beneath) {
      assert.equal(found.click, null, `${name}: ${controlName(found)} takes no press while the sheet is open`);
      assert.equal(called(found, 'tab_stop').at(-1)?.[0], false, `${name}: ${controlName(found)} is no tab stop while the sheet is open`);
    }
    const answer = nodesOf(tree, 'input').find((box) => labelOf(box) === 'Answer to card 5');
    assert.ok(answer, `${name}: the answer box for card 5 is drawn beneath the sheet`);
    assert.equal(called(answer, 'tab_stop').at(-1)?.[0], false, `${name}: the answer box is no tab stop while the sheet is open`);
    assert.ok(isDisabled(answer), `${name}: the answer box is disabled while the sheet is open`);
    await keyIn(host, 'c');
    assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${name}: c runs nothing while the sheet is open`);
    await keyIn(host, 'escape');
    await keyIn(host, 'c');
    assert.deepEqual(ran(host).at(-1), queueCall('clear-digest'), `${name}: c clears the digest once the sheet is closed`);
  }

  // 2. In every view Tab and Shift+Tab stay in the sheet, the merge openers beneath take no press or Tab, and Esc, Close and
  // a press outside give focus back to the opener, or to the view once the opener is gone.
  /** @type {PanelHost | null} */
  let shown = null;
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveFrom = (direction) => () => {
    assert.ok(shown && lands, 'the test says which view is open and where focus lands');
    moves.push([direction, shown.handles.find((handle) => handle.is_focused())]);
    lands.focus();
  };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveFrom('next'), focus_prev: moveFrom('prev') };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });
  for (const { name, scene, opener } of MERGE_VIEWS) {
    const host = await scene(mergeCache(), reply);
    shown = host;
    const closers = /** @type {[string, () => unknown][]} */ ([
      ['Esc', () => keyIn(host, 'escape')],
      ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))],
      ['a press outside', () => pressOutsideSheet(host)],
    ]);
    for (const [closer, close] of closers) {
      const button = opener(host.render(), merge);
      assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
      await host.click(button);
      const tree = host.render();
      assert.deepEqual(called(nodeWithId(tree, SHEET_ID), 'key_context').at(-1), ['FabraikQueueSheet'], `${name}: the sheet is the context of its Tab bindings`);
      for (const beneath of MERGES.map((drawn) => opener(tree, drawn))) {
        assert.equal(beneath.click, null, `${name}: a merge opener takes no press while the sheet is open`);
        assert.equal(called(beneath, 'tab_stop').at(-1)?.[0], false, `${name}: a merge opener is no tab stop while the sheet is open`);
      }
      const handleOf = (id) => called(nodeWithId(tree, id), 'track_focus').at(-1)?.[0];
      const [closeHandle, end, body] = [handleOf(SHEET_CLOSE_ID), handleOf(SHEET_END_ID), host.cx.focus_handle()];
      const step = (from, to, action) => {
        from.focus();
        lands = to;
        moves.length = 0;
        const found = called(nodeWithId(host.render(), SHEET_ID), 'on_action').find(([actionName]) => actionName === action);
        assert.ok(found, `${name}: the sheet handles ${action}`);
        found[1]({ action }, host.cx);
      };
      step(body, end, 'fabraik-queue-sheet-next');
      assert.ok(closeHandle.is_focused(), `${name}: Tab past the sheet's last control wraps to Close`);
      step(closeHandle, body, 'fabraik-queue-sheet-prev');
      assert.deepEqual(moves, [['prev', end]], `${name}: Shift+Tab from Close steps back from the sheet's end`);
      assert.ok(body.is_focused(), `${name}: Shift+Tab from Close lands inside the sheet`);
      await close();
      const closed = host.render();
      assert.equal(nodeWithId(closed, SHEET_ID), undefined, `${name}: ${closer} closes the sheet`);
      assert.ok(!hasShade(closed), `${name}: ${closer} removes the shade`);
      assert.ok(trackedFocused(opener(closed, merge)), `${name}: ${closer} gives focus back to the merge's opener`);
    }
    await host.click(opener(host.render(), merge));
    host.setCache(mergeCache([other]));
    await host.panel.load();
    await keyIn(host, 'escape');
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${name}: Esc closes the sheet whose opener is gone`);
    assert.ok(host.handles[0].is_focused(), `${name}: with its opener gone, the view holds the keyboard`);
  }
});

test('the merge sheet says it is reading, names a failed read and reads again on Try again', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const replies = [];
  const pending = () => new Promise((resolve) => replies.push(resolve));
  const failedRun = (cause) => ({ code: 1, stdout: '', stderr: `${cause}\n` });
  const host = await decisionsScene(mergeCache(), pending);
  const reading = () => sheetLines(host).filter((line) => line === REPORT_READING);
  const failures = () => sheetLines(host).filter((line) => line.startsWith('Report not read'));

  const button = digestOpener(host.render(), merge);
  assert.ok(button, `${merge.subject} is drawn as a button`);
  const opening = host.click(button);
  await new Promise(setImmediate);
  assert.equal(reading().length, 1, `while the queue runs, the sheet says it is reading: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual([failures(), sheetButtons(host, 'Try again')], [[], []], 'no failure and no Try again while it reads');
  const cause = `${mergeKey(merge)}: the reader could not reach its tracker`;
  replies[0](failedRun(cause));
  await opening;
  assert.deepEqual(failures(), [`Report not read: ${cause}`], `a failed run names its cause: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual(reading(), [], 'the reading line is gone once the run ends');
  assert.equal(sheetButtons(host, 'Try again').length, 1, 'a failed read offers Try again');
  assert.equal(sheetButtons(host, 'Mark as seen').length, 1, 'a failed read offers Mark as seen');

  const again = host.click(sheetButtons(host, 'Try again')[0]);
  await new Promise(setImmediate);
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge)), queueCall('report', mergeKey(merge))], 'Try again runs the report again, and nothing else ran');
  assert.equal(reading().length, 1, `Try again says it is reading again: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual(failures(), [], 'the failed read is not shown while it reads again');
  replies[1](reportRead(merge));
  await again;
  assert.deepEqual([reading(), failures(), sheetButtons(host, 'Try again')], [[], [], []], 'a report read ends the reading and the failure');

  // A reply to an earlier opening is not this sheet's, whether it lands before or after the later opening's own.
  for (const staleFirst of [true, false]) {
    replies.length = 0;
    const scene = await decisionsScene(mergeCache(), pending);
    const first = scene.click(digestOpener(scene.render(), merge));
    await new Promise(setImmediate);
    await keyIn(scene, 'escape');
    const second = scene.click(digestOpener(scene.render(), other));
    await new Promise(setImmediate);
    assert.equal(labelOf(nodeWithId(scene.render(), SHEET_ID)), mergeSheetName(other), 'the later opening shows its own merge');
    const stale = 'the earlier opening failed';
    const fresh = 'the later opening failed';
    if (staleFirst) {
      replies[0](failedRun(stale));
      await first;
      assert.ok(!sheetLines(scene).includes(`Report not read: ${stale}`), `an earlier reply landing first is not drawn: ${sheetLines(scene).join(' | ')}`);
      assert.ok(sheetLines(scene).includes(REPORT_READING), 'the later opening still says it is reading');
      replies[1](failedRun(fresh));
      await second;
    } else {
      replies[1](failedRun(fresh));
      await second;
      replies[0](failedRun(stale));
      await first;
    }
    const drawn = sheetLines(scene).filter((line) => line.startsWith('Report not read'));
    assert.deepEqual(drawn, [`Report not read: ${fresh}`], `${staleFirst ? 'stale first' : 'stale last'}: only the later opening's reply is drawn`);
  }
});

// A report the queue kept, <home>/fabraik-queue/reports/<sha>-<digest of its repository>.json = { format: 1, key: "<repository>@<sha>", report }, opens at
// once in every view: no reading line, no run of the queue, and the merge marked seen, as card #849's first criterion says
// ("shows the report with no reading state and no new request to GitHub"). A kept file that is not that merge's valid report
// is ignored and the report is read by a run. The expectations are written by hand from the criterion.
test('a merge whose report the queue kept opens at once in every view and a kept file that is not its report is read again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const kept = { format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, card: { number: 9, title: 'Kept report' } }) };
  const keptPath = keptFileOf(mergeKey(merge));
  const READ_AGAIN = {
    'text that is not json': 'not json',
    'a key for another repository': { ...kept, key: `/repos/b@${merge.sha}` },
    'another format': { ...kept, format: 2 },
    "another merge's report": { ...kept, report: { ...kept.report, sha: other.sha } },
    'an outcome the panel does not know': { ...kept, report: { ...kept.report, outcome: 'maybe' } },
  };
  for (const view of MERGE_VIEWS) {
    const keptHost = await view.scene(mergeCache(), () => reportRead(merge));
    keptHost.files[keptPath] = JSON.stringify(kept);
    const opening = keptHost.click(openerOf(view, keptHost, merge));
    assert.ok(nodeWithId(keptHost.render(), SHEET_ID), `${view.name}: the press draws the sheet`);
    assert.deepEqual(sheetLines(keptHost).filter((line) => line === REPORT_READING), [], `${view.name}: a kept report shows no reading line at the press: ${sheetLines(keptHost).join(' | ')}`);
    await opening;
    const shown = sheetLines(keptHost);
    assert.ok(shown.includes('Kept report') && shown.includes('Merged, nothing needed you'), `${view.name}: the kept report is drawn: ${shown.join(' | ')}`);
    assert.deepEqual(ran(keptHost), [], `${view.name}: a kept report runs no queue command`);
    assert.deepEqual(seenWrites(keptHost).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: a kept report marks its merge seen`);

    for (const [what, file] of Object.entries(READ_AGAIN)) {
      const host = await view.scene(mergeCache(), () => reportRead(merge));
      host.files[keptPath] = typeof file === 'string' ? file : JSON.stringify(file);
      await host.click(openerOf(view, host, merge));
      const lines = sheetLines(host);
      assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${view.name}: ${what} in the kept file runs the report once`);
      assert.ok(lines.includes('Merged work shows its report') && !lines.includes('Kept report'), `${view.name}: ${what} in the kept file is not drawn: ${lines.join(' | ')}`);
    }
  }
});

// Two listed repositories holding the one merge commit keep two files, so opening a merge shows the report of its own
// repository, which is read from its file with no run, whatever the other repository's file holds.
test('an open shows a kept report of the same merge commit for its own repository with no new run', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge] = MERGES;
  const keptFor = (key, title) => JSON.stringify({ format: 1, key, report: reportDocument({ sha: merge.sha, card: { number: 9, title } }) });
  for (const view of MERGE_VIEWS) {
    const host = await view.scene(mergeCache(), () => reportRead(merge));
    host.files[keptFileOf(`/repos/b@${merge.sha}`)] = keptFor(`/repos/b@${merge.sha}`, 'Report of repository b');
    host.files[keptFileOf(mergeKey(merge))] = keptFor(mergeKey(merge), 'Report of repository a');
    await host.click(openerOf(view, host, merge));
    const shown = sheetLines(host);
    assert.ok(shown.includes('Report of repository a') && !shown.includes('Report of repository b'), `${view.name}: the open shows its own repository's report: ${shown.join(' | ')}`);
    assert.deepEqual(ran(host), [], `${view.name}: its own repository's kept report runs no queue command`);
  }
});

// The Board's background read is written by hand from card #849's criteria 1 and 4 and the plan's Decisions item 4: after
// a queue read the Board alone runs `queue.mjs report` for each merge its board lists, in the list's order (newest first),
// one at a time and skipping one already noted; an open of the merge being read joins that run; the first failed run starts
// no further run in the pass and only a read with a new refreshedAt starts another, which begins just after the merge whose
// run failed; the pass marks no merge seen. The fake queue keeps the report it prints, as `queue.mjs report` keeps a whole one.
test('the Board reads the reports of its merges in the background one at a time and an open joins the read in flight', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [older, newest] = MERGES;
  const cache = mergeCache([newest, older]);
  const board = MERGE_VIEWS[2];
  const replies = [];
  const host = await boardScene('/repos/a', cache, (_program, args) => new Promise((resolve) => replies.push({ sha: args[2].split('@')[1], resolve })));
  // Answers the oldest run still waiting with its merge's report, keeping it first.
  const answer = () => {
    const { sha, resolve } = replies.shift();
    host.files[keptFileOf(mergeKey({ sha }))] = JSON.stringify({ format: 1, key: mergeKey({ sha }), report: reportDocument({ sha }) });
    resolve(reportRead({ sha }));
  };
  const reportShown = (scene) => sheetLines(scene).includes('Merged work shows its report');
  const turn = () => new Promise(setImmediate);

  const rereading = readCache(host);
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest))], 'a queue read starts one report run, for the newest merge');
  const opening = host.click(openerOf(board, host, newest));
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest))], 'opening the merge being read joins its run');
  assert.equal(sheetLines(host).filter((line) => line === REPORT_READING).length, 1, `the sheet says it is reading: ${sheetLines(host).join(' | ')}`);
  answer();
  await opening;
  assert.ok(reportShown(host), `the joined run's report is drawn: ${sheetLines(host).join(' | ')}`);
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest)), queueCall('report', mergeKey(older))], 'the next merge is read once the first read ends');
  answer();
  await rereading;
  assert.deepEqual(seenWrites(host), [{ [mergeKey(newest)]: SEEN_NOW }], 'only the opening marked its merge seen, the background reads none');
  await keyIn(host, 'escape');
  await host.click(openerOf(board, host, older));
  assert.ok(reportShown(host), `the merge the background read opens with its report: ${sheetLines(host).join(' | ')}`);
  await readCache(host);
  assert.equal(ran(host).length, 2, 'opening a merge already read and rereading the same read run nothing');

  const failing = await boardScene('/repos/a', cache, () => UNREACHABLE);
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest))], 'the first failed read ends the pass');
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest))], 'a reread of the same read starts no pass');
  failing.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest)), queueCall('report', mergeKey(older))],
    'a read with a new refreshedAt reads again, starting just after the merge whose run failed');
  assert.deepEqual(seenWrites(failing), [], 'a background read marks no merge seen');

  // The panel is given the Board's project, so only its view, not a missing project, keeps it from reading.
  const panel = await loadPanel(() => reportRead(newest), { repository: '/repos/a' });
  panel.setCache(cache);
  await readCache(panel);
  assert.deepEqual(ran(panel), [], 'the queue panel reads no report in the background');
});

// The pass's carrying on past a failed run is written by hand from the plan's revised decision 4: a pass looks at every kept
// report, starts no run once one has failed, and the next pass starts just after the merge whose run failed, so a merge whose
// run always fails blocks no other. Five merges newest first; the run of the second fails, the first and fourth are kept
// (the fourth `disagrees`) and the third and fifth are not.
test("the Board's background read looks at kept reports past a failed run and starts its next pass after the merge whose run failed", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = ['5', '4', '3', '2', '1'].map((digit, at) => mergeOf(digit.repeat(40), `Merge number ${at + 1} (#${20 + at})`, `09:${digit}0`));
  const [m1, m2, m3, m4, m5] = merges;
  const cache = mergeCache(merges);
  const host = await boardScene('/repos/a', cache, (_program, args) => {
    const sha = args[2].split('@')[1];
    return sha === m2.sha ? UNREACHABLE : reportRead({ sha });
  });
  const keepReport = (merge, fields) => {
    host.files[keptFileOf(mergeKey(merge))] = JSON.stringify({ format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, ...fields }) });
  };
  keepReport(m1, {});
  keepReport(m4, { outcome: 'disagrees', level: 'always', holds: ['a change'] });
  const titles = () => {
    const prefix = `${BOARD_ID}merged-`;
    return buttonsIn(boardColumnOf(host.render(), 'merged'))
      .map((button) => merges.find((merge) => button.elementId === `${prefix}${merge.sha}`)?.subject)
      .filter((subject) => subject !== undefined);
  };

  await readCache(host);
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(m2))], 'the pass makes the one failing run and starts none after it');
  assert.deepEqual(titles(), [m1, m2, m3, m4].map((merge) => merge.subject), 'the fourth merge was noted from its kept report past the failed run and shows with the newest three');

  host.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(host);
  assert.deepEqual(ran(host), [m2, m3, m5, m2].map((merge) => queueCall('report', mergeKey(merge))),
    'the next pass runs the third and the fifth merge before the second, whose run failed');
});

// A run's report that is unread for a passing reason (no `lasting: true`) is not noted, as the queue keeps no file of it, so
// the next pass on a new read runs it again and it can show its real outcome; a lasting unread is noted like any other outcome.
test("the Board's background read runs a merge again on a new read when its report was unread for a passing reason and not when it was lasting", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [newer, older] = MERGES;
  const cache = mergeCache([newer, older]);
  const unread = { outcome: 'unread', level: undefined, cause: 'its card could not be read' };
  const host = await boardScene('/repos/a', cache, (_program, args) => {
    const sha = args[2].split('@')[1];
    const fields = sha === newer.sha ? unread : { ...unread, lasting: true };
    return { code: 0, stdout: `${JSON.stringify(reportDocument({ sha, ...fields }))}\n`, stderr: '' };
  });

  await readCache(host);
  assert.deepEqual(ran(host), [newer, older].map((merge) => queueCall('report', mergeKey(merge))), 'the first pass runs both merges');
  host.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(host);
  assert.deepEqual(ran(host).slice(2), [queueCall('report', mergeKey(newer))],
    'a new read runs only the merge whose unread report was for a passing reason');
});

// The merge report's body is written by hand from the order the owner set on card #759 and the plan's Visual direction:
// the outcome chip, the card's title, "What changed", "Why it did not wait" (or "Why it waited"), the screenshots, or "No
// visual change", the test results (card #415), then the muted word Seen (the report is read, so it is seen) and the pull request link; a field the reader sent as `{unread}` says
// "<group heading> not read: <why>", and a report the panel cannot read says so, never an empty sheet (criterion 1).
const REPORT_MERGE = MERGES[0];
const reportOf = (fields) => reportDocument({ sha: REPORT_MERGE.sha, ...fields });
// Card #414, claim 8.6: a report drawn with screenshots names stored copies, the only paths drawn.
const shotOf = (k, path) => ({ alt: `screenshot-${k} ${String(k).repeat(3)}`, path });
const WHEN_NEEDED = 'This project merges finished work on its evidence unless something needs you.';
const ON_SCREEN = 'This project merges finished work on its evidence unless it changes what you see.';
const SAYS_NO_SCREEN = 'It says it has no visual change.';
const SHOWS_SCREEN = 'It shows its screenshots.';
const NOTHING_NEEDED = [
  'Its checks passed with nothing failed or untested, and its review settled every finding.',
  'It finished everything its card asked.',
  'It needed no sign-off and is easy to undo.',
  'Its card had no Show me first label when it merged.',
];
const CANNOT_READ = 'Report not read: the queue printed a report this panel cannot read';
// Opens the merge's sheet in the Decisions view with `reply` as what the queue printed: a document, or raw text.
const openedReport = async (reply) => {
  const stdout = typeof reply === 'string' ? reply : `${JSON.stringify(reply)}\n`;
  const host = await decisionsScene(mergeCache(), () => ({ code: 0, stdout, stderr: '' }));
  await host.click(digestOpener(host.render(), REPORT_MERGE));
  return host;
};

const sheetFlow = (host) => flowOf(nodeWithId(host.render(), SHEET_ID));

const chipRole = (host, text) => {
  const chip = [...walk(nodeWithId(host.render(), SHEET_ID))].map(([node]) => node).find((node) => node.kids.includes(text));
  return chip && called(chip, 'border_color').at(-1)?.[0];
};

test('the merge report shows its chip, title, what changed, why it did not wait, screenshots and pull request in order', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [first, second] = [shotOf(1, storedShot('1')), shotOf(2, storedShot('2'))];
  const host = await openedReport(reportOf({ changed: 'The panel now shows each merge as a report.', screenshots: [first, second] }));
  const flow = sheetFlow(host);

  assertInOrder(flow, [
    'Merged, nothing needed you',
    'Merged work shows its report',
    'What changed',
    'The panel now shows each merge as a report.',
    'Why it did not wait',
    WHEN_NEEDED,
    SHOWS_SCREEN,
    ...NOTHING_NEEDED,
    'Screenshot 1',
    `image ${first.path}`,
    'Screenshot 2',
    `image ${second.path}`,
    'Seen',
    'Open pull request #12',
  ], "the report is laid out in the owner's order");
  assert.equal(chipRole(host, 'Merged, nothing needed you'), 'ansi226', 'the chip is outlined in done');
  // new behaviour: card #415: the chip stands in the sheet's head, and its body does not repeat it.
  assert.ok(strings(sheetHeadOf(host.render())).includes('Merged, nothing needed you'), 'the chip is in the head');
  assert.ok(!strings(bodyOf(host)).includes('Merged, nothing needed you'), 'the chip is not in the body');
  const text = flow.join('\n');
  assert.ok(!text.includes('Show the report'), "the card was read, so its title leads, not the pull request's");
  assertInOrder(flow, [`image ${second.path}`, 'Test results', 'Passed: the focused tests', 'Failed: none', 'Untested: nothing', 'Seen'], 'the test results follow the screenshots');
  assert.ok(!text.includes('No visual change'), 'a merge with a screen is not said to have no visual change');
  assert.ok(!text.includes('Why it waited'), 'a merge that did not wait is not told why it waited');
  assertSeenWord(host, 'a report that loaded');
  assert.equal(sheetButtons(host, 'Open pull request #12').length, 1, 'the pull request link is a control of the sheet');
});

// GPUI gives an image whose width is a share, such as w_full, its picture's own pixel height, and an image whose width is
// in pixels the height its proportions give, so a screenshot drawn at its column's measured width has no band (#800).
test('a merge report draws each screenshot at the measured width of its column, never at a share of it, and at most 360 high', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const shots = [shotOf(1, storedShot('b')), shotOf(2, storedShot('c'))];
  const host = await openedReport(reportOf({ screenshots: shots }));
  const images = () => nodesOf(nodeWithId(host.render(), SHEET_ID), 'image');
  // Gives the screenshots' column `width`, as Herdr does after layout, and says whether a redraw was asked.
  const measure = (width) => {
    let asked = false;
    const cx = { ...host.cx, notify: () => { asked = true; } };
    for (const [handler] of called(nodeWithId(host.render(), SHEET_SHOTS_ID), 'on_size_change')) handler({ width, height: 400 }, cx);
    return asked;
  };
  const asked = measure(387);
  assert.equal(images().length, 2, 'both screenshots are drawn');
  for (const picture of images()) {
    assert.deepEqual(called(picture, 'w'), [[387]], `${picture.path}: the screenshot takes its column's measured width in pixels`);
    assert.deepEqual(called(picture, 'w_full'), [], `${picture.path}: no share of the width, which gives the picture's own pixel height`);
    assert.deepEqual(called(picture, 'max_h'), [[360]], `${picture.path}: a tall screenshot is held to 360 high`);
    for (const set of ['h', 'h_full', 'min_h', 'size']) assert.deepEqual(called(picture, set), [], `${picture.path}: no ${set} bands or crops it`);
  }
  assert.ok(asked, 'a new width asks for a redraw');
  assert.ok(!measure(387), 'the same width again asks for no redraw');
  measure(300);
  for (const picture of images()) assert.deepEqual(called(picture, 'w'), [[300]], `${picture.path}: a narrower sheet narrows its screenshots`);
});

test('a merge report divides the measured width of its screenshots by the person\'s zoom, since Herdr scales the width it draws', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const shots = [shotOf(1, storedShot('b')), shotOf(2, storedShot('c'))];
  const host = await openedReport(reportOf({ screenshots: shots }));
  const images = () => nodesOf(nodeWithId(host.render(), SHEET_ID), 'image');
  const measure = (width) => {
    for (const [handler] of called(nodeWithId(host.render(), SHEET_SHOTS_ID), 'on_size_change')) handler({ width, height: 400 }, host.cx);
  };
  const tenths = (calls) => calls.map(([width]) => [Math.round(width * 10) / 10]);
  host.settingsValue = { zoom: 0.9 };
  measure(348.3);
  assert.equal(images().length, 2, 'both screenshots are drawn');
  for (const picture of images()) {
    assert.deepEqual(tenths(called(picture, 'w')), [[387]], `${picture.path}: at zoom 0.9 a measured 348.3 is drawn at 387`);
    assert.deepEqual(called(picture, 'max_h'), [[360]], `${picture.path}: a tall screenshot is held to 360 high`);
  }
  host.settingsValue = { zoom: 1.25 };
  measure(400);
  for (const picture of images()) assert.deepEqual(tenths(called(picture, 'w')), [[320]], `${picture.path}: at zoom 1.25 a measured 400 is drawn at 320`);
  host.settingsValue = {};
  measure(300);
  for (const picture of images()) assert.deepEqual(tenths(called(picture, 'w')), [[300]], `${picture.path}: with no zoom a measured 300 is drawn at 300`);
});

test('a merge with no screen shows its test results, and each report state says what it is', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  // Nothing needed the owner: each level and each screen state picks its own sentences.
  const checks = ['Passed: the focused tests', 'Failed: none', 'Untested: the owner drive'];
  for (const level of ['when-needed', 'on-screen']) {
    for (const noScreen of [false, true]) {
      const name = `${level}, ${noScreen ? 'no screen' : 'a screen'}`;
      const path = storedShot('d');
      const host = await openedReport(reportOf({ level, noScreen, checks, screenshots: noScreen ? [] : [shotOf(1, path)] }));
      const flow = sheetFlow(host);
      const text = flow.join('\n');
      assertSeenWord(host, name);
      assert.ok(text.includes(level === 'on-screen' ? ON_SCREEN : WHEN_NEEDED), `${name}: the level sentence follows level`);
      assert.ok(!text.includes(level === 'on-screen' ? WHEN_NEEDED : ON_SCREEN), `${name}: the other level's sentence is not drawn`);
      assert.ok(text.includes(noScreen ? SAYS_NO_SCREEN : SHOWS_SCREEN), `${name}: the screen sentence follows noScreen`);
      assert.ok(!text.includes(noScreen ? SHOWS_SCREEN : SAYS_NO_SCREEN), `${name}: the other screen sentence is not drawn`);
      for (const sentence of NOTHING_NEEDED) assert.ok(text.includes(sentence), `${name}: ${sentence}`);
      if (noScreen) {
        assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, 'No visual change', 'Test results', ...checks, 'Seen', 'Open pull request #12'], `${name}: the test results take the screenshots' place`);
        assert.ok(!flow.some((line) => line.startsWith('image ')) && !/Screenshot \d/.test(text), `${name}: no screenshot is drawn`);
      } else {
        assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, 'Screenshot 1', `image ${path}`, 'Seen'], `${name}: the screenshot follows the reasons`);
        assertInOrder(flow, [`image ${path}`, 'Test results', ...checks, 'Seen'], `${name}: the test results follow the screenshot`);
        assert.ok(!text.includes('No visual change'), `${name}: a merge with a screen is not said to have no visual change`);
      }
    }
  }

  // It waited: the record, as it was written, under its own heading.
  const waiting = 'Waiting for you: the change needs your sign-off';
  let host = await openedReport(reportOf({ outcome: 'waited', level: undefined, waiting }));
  let flow = sheetFlow(host);
  assertInOrder(flow, ['Merged after it waited for you', 'Merged work shows its report', 'What changed', 'Why it waited', waiting, 'Seen', 'Open pull request #12'], 'a merge that waited shows the record');
  assert.equal(chipRole(host, 'Merged after it waited for you'), 'ansi226', 'the waited chip is outlined in done');
  assert.ok(!flow.join('\n').includes('Why it did not wait') && !flow.join('\n').includes('unless something needs you'), 'a merge that waited is given no reason it did not');

  // The record does not add up: its holds are named, and the chip is blocked.
  host = await openedReport(reportOf({ outcome: 'disagrees', level: 'always', holds: ['sign-off', 'no screenshot'] }));
  flow = sheetFlow(host);
  assertInOrder(flow, ['Merged, but its record does not add up', 'Why it did not wait', 'Not known: its write-up holds sign-off; no screenshot and its card has no Waiting for you comment.'], 'a merge whose record disagrees names its holds');
  assert.equal(chipRole(host, 'Merged, but its record does not add up'), 'blocked26', 'the disagreeing chip is outlined in blocked');

  // Its reasons could not be read: the cause under the heading, and no chip says how it went.
  const cause = 'its card could not be read: the tracker answered HTTP 502';
  host = await openedReport(reportOf({ outcome: 'unread', level: undefined, cause }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`Why it did not wait not read: ${cause}`), `the cause is shown: ${JSON.stringify(flow)}`);
  assert.ok(!/Merged(,| after)/.test(flow.join('\n')), 'an unread outcome draws no chip');

  // A field the reader could not read says so under its own heading, and draws no empty group.
  const unreadChanged = 'pull request #12 has no decision card';
  host = await openedReport(reportOf({ changed: { unread: unreadChanged } }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`What changed not read: ${unreadChanged}`), `an unread changed says why: ${JSON.stringify(flow)}`);
  assert.deepEqual(nodesOf(nodeWithId(host.render(), SHEET_ID), 'markdown'), [], 'no empty what-changed text is drawn beside it');
  const unreadChecks = "pull request #12's decision card has no Untested: line";
  host = await openedReport(reportOf({ noScreen: true, checks: { unread: unreadChecks } }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`Test results not read: ${unreadChecks}`), `unread checks say why: ${JSON.stringify(flow)}`);

  // A screenshot the reader could not fetch is a problem line, and the others are still drawn.
  const good = shotOf(1, storedShot('e'));
  host = await openedReport(reportOf({ screenshots: [good, { alt: 'screenshot-2 bbb', unread: 'its download answered HTTP 404' }] }));
  flow = sheetFlow(host);
  assertInOrder(flow, ['Screenshot 1', `image ${good.path}`, 'Screenshot 2 not read: its download answered HTTP 404', 'Seen'], 'an unread screenshot keeps its place');

  // A change that went to main with no pull request has no report to show.
  host = await openedReport({ format: 1, sha: REPORT_MERGE.sha, direct: true });
  flow = sheetFlow(host);
  assert.ok(flow.includes('No report: this change went to main without a pull request.'), `a direct push says so: ${JSON.stringify(flow)}`);
  assert.ok(!flow.join('\n').includes('What changed'), 'a direct push draws no report body');
});

// The receipt tests' words are card #415's, written by hand from its criterion 3 and the plan's "Test results row" table.
const CHECKS = ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'];
const testsField = (summary) => `tests=\`${encodeURIComponent(JSON.stringify(summary))}\` | `;

// new behaviour: card #415 claim 1.2. Oracle: the repository's `parseReceipt` over the lines this test writes.
test("the panel reads each receipt line as the repository's parser does and counts the ones it cannot read", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const counts = { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] };
  const readable = [
    receiptLine({ label: 'passes' }),
    receiptLine({ label: 'fails', outcome: 'exit 1', reason: '"after the fix"' }),
    receiptLine({ label: 'hangs', outcome: 'timed out after 60s', extra: 'tests=unread | ' }),
    receiptLine({ label: 'is killed', outcome: 'killed by SIGKILL' }),
    receiptLine({ label: 'never starts', outcome: 'spawn failed (ENOENT)' }),
    receiptLine({ label: '<b>bold</b> **x** [link](https://attacker.example)' }),
    receiptLine({ label: 'build | exit 1 | `check` | scope=root', command: '["bash","-c","a | b"]' }),
    receiptLine({ label: 'build | `["x"]` | spawn failed (b', outcome: 'spawn failed (ENOENT)' }),
    receiptLine({ label: 'counted', extra: `temp=abc_1 | ${testsField(counts)}` }),
  ];
  const valid = receiptLine({ label: 'cut short' });
  const refused = [
    receiptLine({ label: 'a broken command list', command: '["node",' }),
    receiptLine({ label: 'a command that is not text', command: '[1]' }),
    receiptLine({ label: 'an empty command', command: '[]' }),
    receiptLine({ label: 'a broken rerun reason', reason: '{oops' }),
    receiptLine({ label: 'a number as rerun reason', reason: '5' }),
    valid.slice(0, valid.indexOf(' | completed=')),
    receiptLine({ label: 'timed out with no tests field', outcome: 'timed out after 60s' }),
    receiptLine({ label: 'timed out with read tests', outcome: 'timed out after 60s', extra: testsField(counts) }),
    receiptLine({ label: 'timed out after no time', outcome: 'timed out after 0s', extra: 'tests=unread | ' }),
    receiptLine({ label: 'an elapsed time that is no number', elapsed: '1e999' }),
    receiptLine({ label: 'tests that do not decode', extra: 'tests=`%E0%A4%A` | ' }),
    receiptLine({ label: 'tests that are not JSON', extra: 'tests=`%7B` | ' }),
    receiptLine({ label: 'oversized tests', extra: testsField({ ...counts, pass: 0, skip: 1, notPassed: [['a.test.mjs', 'x'.repeat(9000), 0, 'skip']] }) }),
    receiptLine({ label: 'an unknown scope', scope: 'unknown' }),
    receiptLine({ label: 'a time with no milliseconds' }).replace('08:00:00.000Z', '08:00:00Z'),
  ];
  const passedOver = ['## Focused runs', '', '| label | exit |', '|---|---|', '| passes | exit 0 |', 'Prose about the runs.', '- a bullet with no date'];
  const lines = [...passedOver, ...refused.slice(0, 3), ...readable, ...refused.slice(3)];
  const parsed = [...readable, ...refused].map(parseReceipt);
  assert.deepEqual(parsed.map((receipt) => receipt !== null), [...readable.map(() => true), ...refused.map(() => false)], 'the parser reads and refuses the lines this test means it to');

  const host = await openedReport(reportOf({ noScreen: true, receipts: receiptsOf(lines) }));
  const decoded = readable.map((line) => /** @type {NonNullable<ReturnType<typeof parseReceipt>>} */ (parseReceipt(line)));
  const rows = decoded.flatMap(({ label, command, outcome }) => [label, outcome, command.join(' ')]);
  assert.deepEqual(resultsOf(host).filter((line) => line !== NON_ZERO_NOTE), ['Test results', ...CHECKS, ...rows, `${refused.length} receipt lines not read`],
    "the rows are the decoded label, outcome and command in order, and the count is the parser's refusals");
});

// new behaviour: card #415 claim 1.3. Oracle: the card's criterion 3 and the plan's "Test results row" table.
test("a merge's sheet shows each command receipt with its recorded result, and says when receipts are absent, unread or partly read", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const lines = [
    receiptLine({ label: 'lint', command: '["npm","run","lint"]' }),
    receiptLine({ label: 'red run', command: '["node","--test","a.test.mjs"]', outcome: 'exit 1' }),
    receiptLine({ label: 'slow run', command: '["node","slow.mjs"]', outcome: 'timed out after 60s', extra: 'tests=unread | ' }),
  ];
  const rows = ['lint', 'exit 0', 'npm run lint', 'red run', 'exit 1', 'node --test a.test.mjs', 'slow run', 'timed out after 60s', 'node slow.mjs'];

  // Every merge with a pull request shows the lines and the rows, with a screen or with none, however it merged.
  const shot = shotOf(1, storedShot('a'));
  for (const [name, fields] of /** @type {[string, object][]} */ ([
    ['no screen', { noScreen: true }],
    ['a screen', { screenshots: [shot] }],
    ['a merge that waited', { noScreen: true, outcome: 'waited', level: undefined, waiting: 'Waiting for you: check' }],
  ])) {
    const host = await openedReport(reportOf({ ...fields, receipts: receiptsOf(lines) }));
    const results = resultsOf(host);
    assert.deepEqual(results.filter((line) => line !== NON_ZERO_NOTE), ['Test results', ...CHECKS, ...rows], `${name}: the check lines, then one row per receipt`);
    assert.ok(results.includes(NON_ZERO_NOTE), `${name}: a non-zero exit is explained`);
    assert.deepEqual(results.filter((line) => /passed/i.test(line)), [CHECKS[0]], `${name}: only the report's own line says passed`);
    const body = bodyOf(host);
    for (const command of ['npm run lint', 'node --test a.test.mjs', 'node slow.mjs']) {
      assert.ok([...walk(body)].some(([node]) => tooltipOf(node) === command), `${name}: ${command} is whole in its tooltip`);
    }
    assert.ok(badgeColoursOf(body, 'exit 0').some(inDone), `${name}: exit 0 is in done: ${badgeColoursOf(body, 'exit 0')}`);
    for (const word of ['exit 1', 'timed out after 60s']) {
      const colours = badgeColoursOf(body, word);
      assert.ok(!colours.some(inDone) && colours.some((colour) => colour.startsWith('muted')), `${name}: ${word} is neutral, never done: ${colours}`);
    }
  }

  // Hostile label and command text is drawn as it is written, never through markdown, a link or a press.
  const label = '![x](https://attacker.example/x.png) [open](https://attacker.example)';
  const command = '<img src="https://attacker.example/y.png"> https://attacker.example/z';
  let host = await openedReport(reportOf({ noScreen: true, receipts: receiptsOf([receiptLine({ label, command: JSON.stringify([command]) })]) }));
  assert.deepEqual(resultsOf(host), ['Test results', ...CHECKS, label, 'exit 0', command], 'the text is drawn whole, and a run of exit 0 alone adds no note');
  const sheet = nodeWithId(host.render(), SHEET_ID);
  assert.deepEqual(nodesOf(sheet, 'markdown').map((node) => node.elementId), [`queue-report-changed-${REPORT_MERGE.sha}`], 'no receipt text is drawn as markdown');
  assert.deepEqual(nodesOf(sheet, 'image'), [], 'no receipt text is drawn as an image');
  assert.equal([...walk(bodyOf(host))].filter(([node]) => node.linkClick !== null && node.kind !== 'markdown').length, 0, 'no receipt text handles a link');
  assert.deepEqual(buttonsIn(bodyOf(host)).filter((button) => strings(button).some((text) => text === label || text === command)), [], 'no receipt text is a button');

  // A timed-out receipt alone is a non-zero one, and a long command is whole in its tooltip.
  host = await openedReport(reportOf({ noScreen: true, receipts: receiptsOf([lines[2]]) }));
  assert.deepEqual(resultsOf(host).filter((line) => line !== NON_ZERO_NOTE), ['Test results', ...CHECKS, ...rows.slice(-3)], 'a timed-out receipt alone has its row');
  assert.ok(resultsOf(host).includes(NON_ZERO_NOTE), 'a timed-out receipt alone is explained');
  const long = ['node', '--test', `src/${'a'.repeat(200)}.test.mjs`, '--the-ending'];
  host = await openedReport(reportOf({ noScreen: true, receipts: receiptsOf([receiptLine({ label: 'long run', command: JSON.stringify(long) })]) }));
  assert.ok([...walk(bodyOf(host))].some(([node]) => tooltipOf(node) === long.join(' ')), 'a long command is whole in its tooltip');

  // Each absent or partial state, in its own words, under the check lines.
  const without = Object.fromEntries(Object.entries(reportOf({ noScreen: true })).filter(([name]) => name !== 'receipts'));
  const cause = "the saved write-up's test receipts cannot be told from its other text";
  const bad = receiptLine({ label: 'broken', command: '[' });
  const good = ['lint', 'exit 0', 'npm run lint'];
  for (const [name, reply, expected] of /** @type {[string, object, string[]][]} */ ([
    ['none recorded', reportOf({ noScreen: true, receipts: { unread: 'the saved write-up has no test receipts' } }), ['Test receipts not recorded']],
    ['no receipt line', reportOf({ noScreen: true, receipts: receiptsOf(['| label | exit |', 'Prose.']) }), ['No command receipt in the saved test receipts']],
    ['not read', reportOf({ noScreen: true, receipts: { unread: cause } }), [`Test receipts not read: ${cause}`]],
    ['a report without the field', without, ["Test receipts not read: this merge's report does not hold them"]],
    ['one line not read', reportOf({ noScreen: true, receipts: receiptsOf([lines[0], bad]) }), [...good, '1 receipt line not read']],
    ['two lines not read', reportOf({ noScreen: true, receipts: receiptsOf([bad, lines[0], bad]) }), [...good, '2 receipt lines not read']],
    ['text cut by the reader', reportOf({ noScreen: true, receipts: { text: lines[0], lines: 90, shown: 40 } }), [...good, 'First 40 of 90 lines shown.']],
  ])) {
    host = await openedReport(reply);
    assert.deepEqual(resultsOf(host), ['Test results', ...CHECKS, ...expected], `${name}: the group says so`);
  }

  // A field of no known shape is named, and the rest of the report is still drawn.
  // A part's counts hold 0 <= shown <= lines and its cause is not empty, as queue.mjs checks them.
  for (const receipts of ['receipts', null, {}, { text: 7, lines: 1, shown: 1 }, { unread: 7 }, { text: '', lines: 2, shown: -1 },
    { text: '', lines: 1, shown: 2 }, { unread: '' }]) {
    host = await openedReport(reportOf({ noScreen: true, receipts }));
    const results = resultsOf(host);
    const name = JSON.stringify(receipts);
    assert.deepEqual(results.slice(0, 4), ['Test results', ...CHECKS], `${name}: the check lines stay`);
    assert.deepEqual(results.slice(4), ['Test receipts not read: the queue printed test receipts this panel cannot read'], `${name}: the field is named as not read`);
    assertInOrder(flowOf(bodyOf(host)), ['What changed', 'Why it did not wait'], `${name}: the rest of the report is drawn`);
  }

  // A change with no pull request has no receipts to show.
  host = await openedReport({ format: 1, sha: REPORT_MERGE.sha, direct: true });
  assert.ok(!flowOf(bodyOf(host)).includes('Test results'), 'a direct push draws no Test results group');
});

// new behaviour: card #415 claim 4.1. Oracle: the card's criterion 5 and the Visual direction's Side Sheet head. The stub lays
// nothing out, so this holds the head to declaring nothing that cuts, and a picture proves the wrap itself.
test("the side sheet's head wraps a long project name, its reference and its time and cuts none of them", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const CUTS = ['truncate', 'text_ellipsis', 'line_clamp', 'whitespace_nowrap', 'overflow_hidden', 'overflow_x_hidden', 'overflow_y_hidden'];
  const FIXED = ['h', 'max_h', 'size'];
  const mockup = MOCKUP.graphite;
  const machine = 'studio-machine-beside-the-long-shelf-of-older-computers';
  const [merge] = MERGES;
  const waiting = (folder, fields) => ({ ...panelCache([queueItem('merge', 10327, { repository: `/repos/${folder}`, key: `/repos/${folder}#10327`, ...fields })]),
    boards: [floorBoard(folder, { cards: [floorCard(10327, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })] });
  const mergedIn = (folder) => ({ ...panelCache([]), boards: [floorBoard(folder, { merged: [{ sha: merge.sha, at: merge.at, subject: merge.subject }] })] });
  for (const folder of ['a project whose name runs on for far more words than one line of the sheet can ever hold', 'unbroken'.repeat(12)]) {
    for (const [what, cache, id, chip, reference, times] of /** @type {[string, object, string, string, string, string[]][]} */ ([
      ['a waiting card', waiting(folder), '#10327', 'Merge awaiting your yes', '#10327', ['Wait time not recorded', 'Read at ', '12:00']],
      ['a parked card', waiting(folder, { elsewhere: machine }), '#10327', `Parked on ${machine}`, '#10327', ['Read at ', '12:00']],
      ['a merge', mergedIn(folder), `@${merge.sha}`, 'Merged, nothing needed you', merge.sha.slice(0, 7), ['merged at ', '09:05']],
    ])) {
      const why = `${what} of ${folder.slice(0, 20)}`;
      const host = await floorScene(cache, (_program, args) => (args[1] === 'report' ? reportRead(merge) : OK));
      Object.assign(host, GRAPHITE_SCENE);
      await host.panel.load();
      await host.click(nodeWithId(host.render(), `${FLOOR_ID}/repos/${folder}${id}`));
      const head = sheetHeadOf(host.render());
      const named = strings(head).filter((text) => text.includes(folder));
      assert.equal(named.length, 1, `${why}: the whole project name is drawn once: ${strings(head).join(' | ')}`);

      const texts = [chip, named[0], reference, ...times];
      const rows = [...walk(head)].map(([node]) => node).filter((node) => called(node, 'flex_wrap').length > 0 && texts.every((text) => strings(node).includes(text)));
      assert.equal(rows.length, 1, `${why}: one wrapping row holds the chip, the name, the reference and the time: ${strings(head).join(' | ')}`);
      const [row] = rows;
      assert.equal(lastCall(row, 'gap'), 6, `${why}: the row's gap is 6`);
      for (const time of times) assertInOrder(strings(row), [chip, named[0], reference, time], `${why}: the row's order`);
      for (const text of texts) {
        const path = pathTo(head, text);
        for (const cut of CUTS) assert.ok(path.every((node) => called(node, cut).length === 0), `${why}: no ${cut} on ${text} or what holds it`);
        // The chip keeps the box every view's chip has.
        if (text === chip) continue;
        for (const fixed of FIXED) assert.ok(path.every((node) => called(node, fixed).length === 0), `${why}: no fixed ${fixed} on ${text} or what holds it`);
        const parts = path.slice(path.indexOf(row) + 1);
        assert.ok(lastCall(parts[0], 'min_w') === 0 || called(parts[0], 'min_w_0').length > 0, `${why}: ${text} may shrink below its own width`);
        for (const kept of ['flex_none', 'flex_shrink_0']) assert.ok(parts.every((node) => called(node, kept).length === 0), `${why}: ${text} is able to shrink (${kept})`);
      }

      assert.deepEqual([sizeOf(head, named[0]), sizeOf(head, reference), colourOf(head, reference)], [13, 11.5, mockup.muted], `${why}: the name is 13 and the reference 11.5 in muted`);
      assert.ok(pathTo(head, named[0]).some((node) => called(node, 'font_semibold').length > 0), `${why}: the name is semibold`);
      for (const time of times) assert.deepEqual([sizeOf(head, time), colourOf(head, time)], [11, mockup.dim], `${why}: ${time} is 11 in dim`);

      assert.deepEqual([lastCall(head, 'px'), lastCall(head, 'py')], [16, 12], `${why}: the head is padded 12 by 16`);
      assert.ok(lastCall(head, 'min_h') >= 53, `${why}: the head is at least 53 high`);
      const close = nodeWithId(head, SHEET_CLOSE_ID);
      assert.ok(close, `${why}: Close is in the head`);
      assert.equal(nodeWithId(row, SHEET_CLOSE_ID), undefined, `${why}: Close stands outside the wrapping row`);
      assert.ok(called(close, 'flex_none').length > 0, `${why}: Close is never squeezed`);
      const aligned = new Map(walk(head)).get(close).calls.map(([name]) => name).findLast((name) => name.startsWith('items_'));
      assert.ok(aligned === 'items_start' || called(close, 'self_start').length > 0, `${why}: Close stays on the first line: ${aligned}`);
    }
  }
});

test('a merge report with neither screenshots nor a no-visual-change line names its missing screenshots', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const missing = 'Screenshots not read: it shows no screenshot, and its Evidence section has no line saying no visual change';
  let host = await openedReport(reportOf({ noScreen: false, screenshots: [] }));
  let flow = sheetFlow(host);
  assert.equal(flow.filter((line) => line === missing).length, 1, `the missing screenshots are named once: ${JSON.stringify(flow)}`);
  assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, missing, 'Seen', 'Open pull request #12'], 'the problem line takes the screenshots\' place');

  host = await openedReport(reportOf({ noScreen: false, screenshots: [shotOf(1, storedShot('1'))] }));
  flow = sheetFlow(host);
  assert.ok(!flow.some((line) => line.startsWith('Screenshots not read')), `a report that shows a screenshot names none missing: ${JSON.stringify(flow)}`);
});

test('a link in what changed opens only through Herdr\'s open_url, never the text view\'s own opening', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await openedReport(reportOf({ changed: 'Each merge opens its [preview](https://example.com/a).' }));
  const changed = nodeWithId(host.render(), `queue-report-changed-${REPORT_MERGE.sha}`);
  assert.equal(typeof changed?.linkClick, 'function', 'the what-changed text sets its own link handler');
  changed.linkClick('https://example.com/a', host.cx);
  assert.deepEqual(host.opened, ['https://example.com/a'], 'the link is handed to cx.open_url as written');
});

test('a plain what changed is drawn as its own lines, with no markdown, image or link handler', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const lines = ['See [docs](https://example.com/d).', '![x](https://attacker.example/x.png)', '<img src="https://attacker.example/y.png">'];
  const note = 'Shown as written, without formatting or links.';
  const host = await openedReport(reportOf({ changed: { plain: lines.join('\n') } }));
  const sheet = nodeWithId(host.render(), SHEET_ID);
  const flow = flowOf(sheet);
  assertInOrder(flow, ['What changed', note, ...lines, 'Why it did not wait'], 'the plain summary follows its heading and note');
  for (const line of lines) assert.ok(flow.includes(line), `${line} is drawn as its own text: ${JSON.stringify(flow)}`);
  const noted = [...walk(sheet)].map(([node]) => node).find((node) => node.kids.includes(note));
  assert.equal(called(noted, 'text_color').at(-1)?.[0], 'muted', 'the note is a muted line');
  assert.deepEqual(nodesOf(sheet, 'markdown'), [], 'no markdown text is drawn');
  assert.deepEqual(nodesOf(sheet, 'image'), [], 'no image is drawn');
  assert.equal([...walk(sheet)].filter(([node]) => node.linkClick !== null).length, 0, 'no node handles a link');
});

test('a malformed report from the queue is named, never drawn as an empty report', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const whole = reportOf({});
  const without = (field) => Object.fromEntries(Object.entries(whole).filter(([name]) => name !== field));
  const malformed = [
    ['output that is not JSON', 'queue: the reader printed this instead\n'],
    ['output that is empty', ''],
    ['a wrong format', reportOf({ format: 2 })],
    ['a pull request address that is not https', reportOf({ pull: { ...whole.pull, url: 'http://github.com/o/r/pull/12' } })],
    ['a pull request address that is a file', reportOf({ pull: { ...whole.pull, url: 'file:///etc/passwd' } })],
    ['a changed plain that is not text', reportOf({ changed: { plain: 7 } })],
    ...['pull', 'card', 'changed', 'checks', 'noScreen', 'outcome', 'screenshots'].map((field) => [`a report with no ${field}`, without(field)]),
  ];
  for (const [name, reply] of malformed) {
    const host = await openedReport(reply);
    const flow = sheetFlow(host);
    assert.deepEqual(flow.filter((line) => line.startsWith('Report not read')), [CANNOT_READ], `${name}: the sheet names it: ${JSON.stringify(flow)}`);
    assert.equal(sheetButtons(host, 'Try again').length, 1, `${name}: it offers Try again`);
    assert.equal(sheetButtons(host, 'Mark as seen').length, 1, `${name}: it offers Mark as seen`);
    const text = flow.filter((line) => line !== 'Merged at').join('\n');
    assert.ok(!text.includes('What changed') && !text.includes('Why it') && !text.includes('Merged'), `${name}: no report body is drawn`);
    assert.deepEqual(host.opened, [], `${name}: nothing is opened`);
  }

  // The positive control: the same harness reads a whole report.
  const control = sheetFlow(await openedReport(whole));
  assert.ok(control.includes('What changed') && !control.some((line) => line.startsWith('Report not read')), `a whole report is read: ${JSON.stringify(control)}`);
});

const hoursBefore = (hours) => new Date(NOON_12TH - hours * 3600000).toISOString();

const REPORT_URL = 'https://github.com/o/r/pull/12';
const UNREACHABLE = { code: 1, stdout: '', stderr: 'the reader could not reach its tracker\n' };

function openerOf(view, host, merge) {
  const found = view.opener(host.render(), merge);
  assert.ok(found, `${view.name}: ${merge.subject} is drawn as a button`);
  return found;
}
function chipRowOf(view, host, merge) {
  const found = view.chipRow(host.render(), merge);
  assert.ok(found, `${view.name}: ${merge.subject} draws its chip row`);
  return found;
}
// The chip is the one element holding the word New, outlined in done's tint and leading its chip row.
function assertNew(row, marked, message) {
  const chips = [...walk(row)].map(([node]) => node).filter((node) => node.kids.includes('New'));
  assert.equal(chips.length, marked ? 1 : 0, `${message}: ${marked ? 'marked New' : 'not marked New'}`);
  if (!marked) return;
  assert.equal(called(chips[0], 'border_color').at(-1)?.[0], 'ansi226', `${message}: the chip is outlined in done`);
  assert.equal(flowOf(row)[0], 'New', `${message}: the chip leads its row`);
}
// Card #414, claim 9.1: the Decisions view marks an unseen merge with a 6 round done dot, named in its chip, in place of New.
function assertDot(row, marked, message) {
  const dots = [...walk(row)].map(([node]) => node).filter((node) => (lastCall(node, 'size') === 6 || (lastCall(node, 'w') === 6 && lastCall(node, 'h') === 6))
    && lastCall(node, 'bg') === 'ansi2');
  assert.equal(dots.length, marked ? 1 : 0, `${message}: ${marked ? 'dotted' : 'not dotted'}`);
  assert.ok(!strings(row).includes('New'), `${message}: no New chip`);
  assert.equal(labelOf(row)?.startsWith('Not seen, ') ?? false, marked, `${message}: ${labelOf(row)}`);
  if (marked) assert.ok(lastCall(dots[0], 'rounded') >= 3 || called(dots[0], 'rounded_full').length > 0, `${message}: the dot is round`);
}
// Each view's own mark on the merge `drawn`.
const assertMark = (view, host, drawn, marked, message) => (view.name === 'the Decisions view' ? assertDot : assertNew)(chipRowOf(view, host, drawn), marked, message);
const seenWrites = (host) => host.sets.filter(([key]) => key === SEEN_KEY).map(([, value]) => value);
// The sheet's control once its merge is seen: the muted word, in place of the Mark as seen button.
function assertSeenWord(host, message) {
  assert.deepEqual(sheetButtons(host, 'Mark as seen'), [], `${message}: Mark as seen is gone`);
  const word = [...walk(nodeWithId(host.render(), SHEET_ID))].map(([node]) => node).find((node) => node.kids.includes('Seen'));
  assert.ok(word, `${message}: the sheet says Seen: ${sheetLines(host).join(' | ')}`);
  assert.equal(called(word, 'text_color').at(-1)?.[0], 'muted', `${message}: the word is muted`);
}

test('an unopened merge is marked New in every view until its report is read or marked seen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  for (const [at, view] of MERGE_VIEWS.entries()) {
    /** @type {ExecResult | Promise<ExecResult>} */
    let reply = UNREACHABLE;
    const host = await seenScene(MERGE_VIEW_PROPS[at], mergeCache(), () => reply, {});
    const chip = (drawn, marked, when) => assertMark(view, host, drawn, marked, `${view.name}: ${drawn.subject} ${when}`);

    for (const drawn of MERGES) chip(drawn, true, 'before it is opened');
    assert.deepEqual(seenWrites(host), [], `${view.name}: drawing the merges marks none seen`);

    // A report that did not load, whether the run failed or printed what the panel cannot read, leaves the merge New.
    for (const failed of [UNREACHABLE, { code: 0, stdout: 'the queue printed this instead\n', stderr: '' }]) {
      reply = failed;
      await host.click(openerOf(view, host, merge));
      assert.ok(sheetLines(host).some((line) => line.startsWith('Report not read')), `${view.name}: the read failed: ${sheetLines(host).join(' | ')}`);
      await keyIn(host, 'escape');
      chip(merge, true, 'after a report that did not load');
      chip(other, true, 'beside a report that did not load');
    }
    assert.deepEqual(seenWrites(host), [], `${view.name}: a report that did not load marks none seen`);

    // A report that loaded clears its merge, says Seen in place of the button, and leaves the other merge New.
    reply = reportRead(merge);
    await host.click(openerOf(view, host, merge));
    assertSeenWord(host, `${view.name}: a loaded report`);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the loaded report is marked seen in the shared store`);
    assert.equal(sheetButtons(host, 'Open pull request #12').length, 1, `${view.name}: the pull request link stays`);
    await host.click(sheetButtons(host, 'Open pull request #12')[0]);
    assert.deepEqual(host.opened, [REPORT_URL], `${view.name}: Open pull request opens that report's pull request address`);
    await keyIn(host, 'escape');
    chip(merge, false, 'after its report was read');
    chip(other, true, 'beside a merge whose report was read');

    // Another view reads the same store, now and after the next mark.
    const [next, nextProps] = [MERGE_VIEWS[(at + 1) % MERGE_VIEWS.length], MERGE_VIEW_PROPS[(at + 1) % MERGE_VIEWS.length]];
    const beside = await seenScene(nextProps, mergeCache(), OK, host.sharedState);
    assertMark(next, beside, merge, false, `${next.name}: ${merge.subject} read in ${view.name}`);
    assertMark(next, beside, other, true, `${next.name}: ${other.subject} unread in ${view.name}`);

    // Mark as seen on a report that failed to load clears the merge, and the sheet says Seen in place of the button.
    reply = UNREACHABLE;
    await host.click(openerOf(view, host, other));
    await host.click(sheetButtons(host, 'Mark as seen')[0]);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW, [mergeKey(other)]: SEEN_NOW }, `${view.name}: Mark as seen writes the merge beside the earlier mark`);
    assertSeenWord(host, `${view.name}: a failed report marked seen`);
    await keyIn(host, 'escape');
    chip(other, false, 'after Mark as seen');
    assertMark(next, beside, other, false, `${next.name}: ${other.subject} marked seen in ${view.name}, drawn again`);
  }
});

test('the seen mark survives a restart and marks older than two days are dropped', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const [stale, recent] = [`/repos/b@${'c'.repeat(40)}`, `/repos/b@${'e'.repeat(40)}`];
  for (const [at, view] of MERGE_VIEWS.entries()) {
    const props = MERGE_VIEW_PROPS[at];

    // Herdr keeps shared values in shared.json, so a restarted copy finds what that file would hold.
    const first = await seenScene(props, mergeCache(), () => reportRead(merge), {});
    await first.click(openerOf(view, first, merge));
    const stored = JSON.parse(JSON.stringify(first.sharedState));
    assert.deepEqual(stored[SEEN_KEY], { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the mark is in the shared store`);
    const restarted = await seenScene(props, mergeCache(), OK, stored);
    assertMark(view, restarted, merge, false, `${view.name}: ${merge.subject} after a restart`);
    assertMark(view, restarted, other, true, `${view.name}: ${other.subject} after a restart`);

    // Each write keeps the marks of the last two days and drops the older.
    const aged = await seenScene(props, mergeCache(), () => reportRead(merge), { [SEEN_KEY]: { [stale]: hoursBefore(49), [recent]: hoursBefore(47) } });
    await aged.click(openerOf(view, aged, merge));
    assert.deepEqual(seenWrites(aged).at(-1), { [recent]: hoursBefore(47), [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the write drops the mark of 49 hours ago and keeps the rest`);
  }
});

test('an unreadable seen store is named and every merge shows as New', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge] = MERGES;
  const unreadable = [
    ['a string', 'seen it'],
    ['an array', [mergeKey(merge)]],
    ['a value that is not a time', { [mergeKey(merge)]: 'yesterday' }],
  ];
  const namesStore = (host) => strings(host.render()).filter((line) => /seen/i.test(line) && /not read/i.test(line));
  for (const [at, view] of MERGE_VIEWS.entries()) {
    const props = MERGE_VIEW_PROPS[at];

    // The positive controls: no store yet, and a readable one, name nothing, and the readable one's mark clears its merge.
    const unwritten = await seenScene(props, mergeCache(), OK, {});
    assert.deepEqual(namesStore(unwritten), [], `${view.name}: a store never written is not unreadable`);
    for (const drawn of MERGES) assertMark(view, unwritten, drawn, true, `${view.name}: ${drawn.subject} with no store`);
    const readable = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: { [mergeKey(merge)]: SEEN_NOW } });
    assert.deepEqual(namesStore(readable), [], `${view.name}: a readable store is not named`);
    assertMark(view, readable, merge, false, `${view.name}: ${merge.subject} with a readable store`);

    for (const [what, value] of unreadable) {
      const host = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: value });
      assert.ok(namesStore(host).length > 0, `${view.name}: ${what} is named: ${JSON.stringify(strings(host.render()))}`);
      for (const drawn of MERGES) assertMark(view, host, drawn, true, `${view.name}: ${drawn.subject} with ${what} in the store`);
    }
  }
});

test('a report that loads after its sheet is closed leaves the merge New until it is opened and read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  for (const [at, view] of MERGE_VIEWS.entries()) {
    /** @type {ExecResult | Promise<ExecResult>} */
    let reply = OK;
    const host = await seenScene(MERGE_VIEW_PROPS[at], mergeCache(), () => reply, {});
    const chip = (drawn, marked, when) => assertMark(view, host, drawn, marked, `${view.name}: ${drawn.subject} ${when}`);

    // The sheet is closed while the queue still reads; the report's reply lands afterwards and is read by no one.
    let release;
    reply = new Promise((resolve) => { release = resolve; });
    const opening = host.click(openerOf(view, host, merge));
    await keyIn(host, 'escape');
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${view.name}: Esc closes the sheet while its report is still read`);
    release(reportRead(merge));
    await opening;
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${view.name}: a reply landing after the close does not draw the sheet again`);
    assert.deepEqual(seenWrites(host), [], `${view.name}: a report that loaded into a closed sheet marks none seen`);
    chip(merge, true, 'after its report loaded into a closed sheet');
    chip(other, true, 'beside it');

    // Opened again, its report loads into the open sheet, and that marks it seen.
    reply = reportRead(merge);
    await host.click(openerOf(view, host, merge));
    assertSeenWord(host, `${view.name}: a report that loaded into the open sheet`);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the report read in the open sheet is marked seen`);
    await keyIn(host, 'escape');
    chip(merge, false, 'after it was opened and read');
    chip(other, true, 'beside a merge that was read');
  }
});

// The real-window drive of card #759 found two layout defects the tests above never looked at. Each digest line is a button
// whose content Herdr centres unless it is told to start at the left, so lines of different length began at different
// indents; and in a long report the sheet's footer sat inside the scrolling body, so Tab moved focus to a control that was
// off screen. The expectations are written by hand from the drive's screenshots: every digest line starts at the left, and
// the footer is a row of the sheet's panel below the scrolling body.
const SHEET_SEEN_ID = `${FLOOR_ID}sheet-seen`;

test('every merged digest line in the Decisions view starts at the left of its box', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  for (const { name, scene } of MERGE_VIEWS.slice(0, 1)) {
    const host = await scene(mergeCache(), OK);
    // Card #414, claim 9.1: the lines are the bar's rows.
    await pressMergedBar(host);
    const lines = buttonsIn(host.render()).filter((button) => button.elementId?.startsWith(DIGEST_ID));
    assert.equal(lines.length, MERGES.length, `${name}: each merge is drawn as a digest line`);
    for (const line of lines) assert.equal(called(line, 'justify_start').length, 1, `${name}: ${line.elementId} is told to start at the left`);
  }
});

test('Card and Merge sheets show four live facts and keep evidence above their action footer', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const rendered = (host, label, content) => {
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    const body = nodeWithId(tree, SHEET_BODY_ID);
    assert.ok(sheet && panel && body, `${label}: the opener draws the shared sheet and body`);
    assert.equal(labelOf(sheet), label);
    assert.ok(called(body, 'overflow_y_scrollbar').length > 0, `${label}: the body scrolls`);
    const flow = flowOf(body);
    assert.ok(flow.includes(content), `${label}: the body draws ${content}`);
    return { tree, sheet, panel, body, flow, label };
  };
  const assertFacts = ({ body, flow, label }, facts) => {
    const labels = facts.map(([name]) => name);
    assert.deepEqual(flow.filter((line) => labels.includes(line)), labels,
      `${label}: the body is drawn but its ordered fact labels differ: ${JSON.stringify(flow)}`);
    const pairs = labels.map((name) => {
      const group = pathTo(body, name).findLast((node) => flowOf(node).length > 1);
      return flowOf(group);
    });
    assert.deepEqual(pairs, facts, `${label}: each fact groups its label and fixture value`);
  };
  const actionFooter = ({ panel, body, label }) => {
    const footers = panel.kids.filter((kid) => typeof kid !== 'string' && called(kid, 'border_t').length > 0);
    assert.equal(footers.length, 1, `${label}: the panel draws one action footer`);
    const [footer] = footers;
    assert.ok(panel.kids.indexOf(body) >= 0 && panel.kids.indexOf(footer) > panel.kids.indexOf(body),
      `${label}: the action footer is a separate panel row below the scrolling body`);
    return footer;
  };

  const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
  await floor.click(cardTileOf(floor.render(), 5));
  const floorCardSheet = rendered(floor, 'a card #5', 'Ship it');
  const board = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  await board.click(titleOf(board.render(), 6));
  const boardCardSheet = rendered(board, 'a card #6', 'Second work');
  const mergeReportHost = await openedReport(reportOf({ noScreen: true }));
  mergeReportHost.settingsValue = { font_family: 'Fira Code' };
  const mergeSheet = rendered(mergeReportHost, 'a merge 1a2b3c4', 'What changed');
  const malformedSheet = rendered(await openedReport('queue: the reader printed this instead\n'), 'a merge 1a2b3c4', CANNOT_READ);

  assertFacts(floorCardSheet, [['Stage', 'Awaiting your yes'], ['Agent', 'Not claimed'],
    ['Blockers', 'No open blockers'], ['Coordinator', 'No Herdr space for this project']]);
  const floorFooter = actionFooter(floorCardSheet);
  assert.deepEqual(nodesOf(floorCardSheet.sheet, 'input').map((box) => box.state.placeholder), [MERGE_PLACEHOLDER],
    'the Floor Card draws one answer input');
  assert.ok(drawnIn(floorFooter, nodesOf(floorCardSheet.sheet, 'input')[0]), 'the answer input is in the action footer');
  for (const name of [sendName(5), 'Put aside']) {
    assert.ok(drawnIn(floorFooter, named(floorCardSheet.sheet, name)), `${name} is in the Floor Card action footer`);
  }

  assertFacts(boardCardSheet, [['Column', 'Ready'], ['Agent', 'Not claimed'],
    ['Blockers', 'No open blockers'], ['Coordinator', 'No Herdr space for this project']]);
  const toggle = sheetSwitchOf(boardCardSheet.tree);
  assert.deepEqual(switchesIn(boardCardSheet.sheet), [toggle], 'the Board Card draws one Show me first control');
  assert.ok(drawnIn(actionFooter(boardCardSheet), toggle), 'Show me first is in the Board Card action footer');

  assertFacts(mergeSheet, [['Commit', '1a2b3c4'], ['Merged at', '09:05'], ['Pull request', '#12'], ['Outcome', 'Nothing needed you']]);
  const checks = ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'];
  assertInOrder(mergeSheet.flow, ['Test results', ...checks], 'the scrolling merge body draws the saved check lines');
  for (const check of checks) {
    const font = pathTo(mergeSheet.body, check).flatMap((node) => called(node, 'font_family')).at(-1)?.[0];
    assert.equal(font, 'Fira Code', `${check} is in the monospace face`);
  }
  const mergeFooter = actionFooter(mergeSheet);
  assert.ok(drawnIn(mergeFooter, named(mergeSheet.sheet, 'Open pull request #12')), 'the pull request is in the Merge action footer');
  assert.ok(strings(mergeFooter).includes('Seen'), 'the read receipt is in the Merge action footer');

  assertFacts(malformedSheet, [['Commit', '1a2b3c4'], ['Merged at', '09:05'], ['Pull request', 'Not read'], ['Outcome', 'Not read']]);
});

test("the merge sheet's footer is a row of its panel below the scrolling body, for a loaded report and a failed read", async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const loaded = await openedReport(reportOf({}));
  const failed = await openedReport('queue: the reader printed this instead\n');
  for (const [name, host, footer] of [
    ['a loaded report', loaded, [SHEET_PULL_ID, 'Seen']],
    ['a failed read', failed, [SHEET_SEEN_ID]],
  ]) {
    const tree = host.render();
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    const body = nodeWithId(tree, SHEET_BODY_ID);
    assert.ok(panel && body, `${name}: the sheet draws its panel and its scrolling body`);
    for (const control of footer) {
      const node = nodeWithId(tree, control) ?? [...walk(panel)].map(([found]) => found).find((found) => found.kids.includes(control));
      assert.ok(node, `${name}: ${control} is drawn`);
      assert.ok(drawnIn(panel, node), `${name}: ${control} is in the sheet panel`);
      assert.ok(!drawnIn(body, node), `${name}: ${control} is outside the scrolling body, so it is always on screen`);
    }
  }
  const content = [...walk(nodeWithId(loaded.render(), SHEET_BODY_ID))].map(([node]) => node);
  for (const text of ['Merged work shows its report', 'What changed']) {
    assert.ok(content.some((node) => node.kids.includes(text)), `a loaded report: ${text} stays in the scrolling body`);
  }
});

// The same drive found the Merged column cutting an unseen merge's chip off at the left edge and drawing its title past the
// right edge: the row holding the chip had no width limit and its first line could not shrink below its text. The
// expectations are written by hand from the drive's screenshot: the row is bounded by its opener, the chip keeps its size
// and the first line may shrink and wrap. The Board's entry no longer holds the chip in its title, so only the Floor does.
test("an unseen merge's New chip row stays inside its opener on the Floor", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const long = mergeOf('1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d', `${'Keep a long merge subject inside its box '.repeat(4)}(#12)`, '09:05');
  const view = MERGE_VIEWS[1];
  const host = await view.scene(mergeCache([long]), OK);
  const opener = openerOf(view, host, long);
  const chips = [...walk(opener)].filter(([node]) => node.kids.includes('New'));
  assert.equal(chips.length, 1, `${view.name}: the unseen merge is marked New`);
  const [[chip, row]] = chips;
  assert.equal(row.kids.length, 2, `${view.name}: the chip and the first line are the row's two children`);
  const first = row.kids.find((kid) => kid !== chip);
  assert.equal(called(row, 'max_w_full').length, 1, `${view.name}: the row is bounded by its opener's width`);
  assert.equal(called(chip, 'flex_none').length, 1, `${view.name}: the chip keeps its size`);
  assert.equal(called(first, 'min_w_0').length, 1, `${view.name}: the first line may shrink and wrap`);
});

// The Board's merged entry and Merged column controls are written by hand from card #849's acceptance criteria 2, 3 and 5,
// the plan's decisions 5 and 6 and its Visual direction: the title button holds the subject alone at the entry's full
// width; the bottom line holds the New chip, the time and an outlined Mark as seen of at least 24 by 24 that marks the merge
// seen in one shared-store write, opens no sheet, runs no command and moves focus to that title; the column's Mark all seen
// marks every unseen listed merge in one write, keeps the marks of the last two days only, and moves focus to the first
// title; while the sheet is open none of them takes a press or Tab; and a restarted copy shows no New and no control.
test('a Board merged entry and the Merged column mark merges seen without opening a report and the marks survive a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const [view, props] = [MERGE_VIEWS[2], MERGE_VIEW_PROPS[2]];
  const [stale, recent] = [`/repos/b@${'c'.repeat(40)}`, `/repos/b@${'e'.repeat(40)}`];
  const idOf = (what, drawn) => `${BOARD_ID}merged-${what}-${drawn.sha}`;
  const all = (host) => nodeWithId(host.render(), `${BOARD_ID}merged-seen-all`);
  const controls = (host) => [...MERGES.map((drawn) => nodeWithId(host.render(), idOf('seen', drawn))), all(host)].filter(Boolean);
  const header = (host) => {
    const column = strings(boardColumnOf(host.render(), 'merged'));
    return column.slice(0, column.findIndex((text) => text === 'New' || text.startsWith('merged at') || text === merge.subject));
  };

  // 1. The card: the title alone on the top row at full width, then the bottom line with the chip, the time and the control.
  const host = await seenScene(props, mergeCache(), OK, {});
  for (const drawn of MERGES) {
    const tree = host.render();
    const entry = nodeWithId(tree, idOf('entry', drawn));
    const title = nodeWithId(tree, `${BOARD_ID}merged-${drawn.sha}`);
    const line = nodeWithId(tree, idOf('line', drawn));
    const seen = nodeWithId(tree, idOf('seen', drawn));
    assert.ok(entry && title && line && seen, `${drawn.subject}: the entry, its title, its bottom line and its Mark as seen are drawn`);
    assert.ok(drawnIn(entry, title) && drawnIn(entry, line), `${drawn.subject}: the title and the bottom line are the entry's rows`);
    assert.ok(!drawnIn(title, seen) && !drawnIn(title, line) && !drawnIn(line, title), `${drawn.subject}: no button holds another`);
    assert.equal(title.elementId, `${BOARD_ID}merged-${drawn.sha}`, `${drawn.subject}: the title keeps its id`);
    assert.equal(called(title, 'w_full').length, 1, `${drawn.subject}: the title takes the entry's full width`);
    assert.deepEqual(strings(title), [drawn.subject], `${drawn.subject}: the title holds the subject alone`);
    assert.equal(labelOf(title), `New, ${drawn.subject}, merged at ${drawn.time}`, `${drawn.subject}: the title is named for the screen reader, New first`);
    assert.deepEqual(flowOf(line), ['New', drawn.time, 'Record not checked yet', 'Mark seen'], `${drawn.subject}: the bottom line reads chip, time, badge, control`);
    assert.equal(called(line, 'flex_wrap').length, 1, `${drawn.subject}: the bottom line wraps on a narrow column`);
    const chip = [...walk(line)].map(([node]) => node).find((node) => node.kids.includes('New'));
    assert.equal(called(chip, 'flex_none').length, 1, `${drawn.subject}: the chip keeps its size`);
    assert.equal(called(seen, 'h').at(-1)?.[0], 24, `${drawn.subject}: Mark as seen is 24 high`);
    assert.equal(called(seen, 'min_w').at(-1)?.[0], 24, `${drawn.subject}: Mark as seen is 24 wide at least`);
    assert.equal(labelOf(seen), `Mark ${drawn.subject} as seen`, `${drawn.subject}: Mark as seen names its merge`);
  }
  assert.deepEqual(header(host), ['MERGED (24H)', '2 new', '✓✓ Mark all'], 'the header counts the merges still New and offers Mark all seen');
  assert.equal(called(all(host), 'h').at(-1)?.[0], 24, 'Mark all seen is 24 high');
  assert.equal(called(all(host), 'min_w').at(-1)?.[0], 24, 'Mark all seen is 24 wide at least');

  // 2. Mark as seen on the second merge: one write, no sheet, no command, focus on that title, the rest untouched.
  await host.click(nodeWithId(host.render(), idOf('seen', other)));
  assert.deepEqual(seenWrites(host), [{ [mergeKey(other)]: SEEN_NOW }], 'Mark as seen writes that merge once');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Mark as seen opens no sheet');
  assert.deepEqual(ran(host), [], 'Mark as seen runs no command, so no report is read');
  assert.deepEqual(host.runs, [], 'Mark as seen runs no Herdr command');
  assert.ok(trackedFocused(openerOf(view, host, other)), 'focus moves to that merge title');
  assertNew(chipRowOf(view, host, other), false, 'the merge marked seen');
  assertNew(chipRowOf(view, host, merge), true, 'the merge beside it');
  assert.deepEqual(flowOf(chipRowOf(view, host, other)), [`merged at ${other.time}`, 'Record not checked yet'], 'a seen merge keeps its time and its badge');
  assert.equal(nodeWithId(host.render(), idOf('seen', other)), undefined, 'a seen merge offers no Mark as seen');
  assert.equal(labelOf(openerOf(view, host, other)), `${other.subject}, merged at ${other.time}`, 'a seen merge title no longer leads with New');
  assert.deepEqual(header(host), ['MERGED (24H)', '1 new', '✓✓ Mark all'], 'the count falls to the merges still New');

  // 3. Mark all seen: one write for the unseen merge, focus on the first title, then no New and no control remain.
  await host.click(all(host));
  assert.equal(seenWrites(host).length, 2, 'Mark all seen is one more write');
  assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(other)]: SEEN_NOW, [mergeKey(merge)]: SEEN_NOW }, 'it keeps the earlier mark and adds the unseen merge');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Mark all seen opens no sheet');
  assert.deepEqual(ran(host), [], 'Mark all seen runs no command');
  assert.ok(trackedFocused(openerOf(view, host, merge)), 'focus moves to the first title');
  assert.deepEqual(header(host), ['MERGED (24H)', '0 new'], 'the header counts none and offers no Mark all seen');
  assert.deepEqual(controls(host), [], 'no Mark as seen is drawn once every merge is seen');
  for (const drawn of MERGES) assertNew(chipRowOf(view, host, drawn), false, `${drawn.subject} after Mark all seen`);

  // 4. A restarted copy finds the marks in the shared store: no New, no control.
  const restarted = await seenScene(props, mergeCache(), OK, JSON.parse(JSON.stringify(host.sharedState)));
  for (const drawn of MERGES) assertNew(chipRowOf(view, restarted, drawn), false, `${drawn.subject} after a restart`);
  assert.deepEqual(controls(restarted), [], 'a restarted copy draws no control');
  assert.deepEqual(header(restarted), ['MERGED (24H)', '0 new'], 'a restarted copy counts none');

  // 5. Mark all seen writes once, marks every unseen listed merge, drops a mark of 49 hours and keeps one of 47.
  const aged = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: { [stale]: hoursBefore(49), [recent]: hoursBefore(47) } });
  await aged.click(all(aged));
  assert.deepEqual(seenWrites(aged), [{ [recent]: hoursBefore(47), [mergeKey(merge)]: SEEN_NOW, [mergeKey(other)]: SEEN_NOW }],
    'one write holds every listed merge and the mark of 47 hours, and not the mark of 49');
  assert.ok(trackedFocused(openerOf(view, aged, merge)), 'focus is on the first title');

  // 6. While the sheet is open no control takes a press or Tab, and the failed read leaves the merges New.
  const open = await seenScene(props, mergeCache(), () => UNREACHABLE, {});
  await open.click(openerOf(view, open, merge));
  assert.ok(nodeWithId(open.render(), SHEET_ID), 'the sheet is open');
  assert.equal(controls(open).length, MERGES.length + 1, 'every Mark as seen and Mark all seen is drawn beneath the sheet');
  for (const control of controls(open)) {
    assert.equal(control.click, null, `${controlName(control)} takes no press while the sheet is open`);
    assert.equal(called(control, 'tab_stop').at(-1)?.[0], false, `${controlName(control)} is no tab stop while the sheet is open`);
  }
  assert.deepEqual(seenWrites(open), [], 'nothing is marked seen beneath the open sheet');
});

// The Merged column's collapse is written by hand from card #849's criteria 3 and 4 and the plan's decision 5: with more than
// three merges the column shows the newest three and every merge a report says does not add up (`disagrees`), in the list's
// order, then one control naming the whole count, which shows every merge and reads "Show fewer" until pressed again; while
// collapsed and a hidden merge is not noted, or noted `unread`, the column's notice says not every hidden merge was checked.
// The merges' outcomes are known from the reports the queue kept, which the Board's background read notes after a read.
test('the Merged column shows the newest three and every merge whose record does not add up and says when a hidden merge was not checked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = ['5', '4', '3', '2', '1'].map((digit, at) => mergeOf(digit.repeat(40), `Merge number ${at + 1} (#${20 + at})`, `09:${digit}0`));
  const [m1, m2, m3, m4, m5] = merges;
  const NOTICE = 'Not every hidden merge has been checked, so one whose record does not add up may be among them';
  const keepReport = (host, merge, fields) => {
    host.files[keptFileOf(mergeKey(merge))] = JSON.stringify({ format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, ...fields }) });
  };
  const DISAGREES = { outcome: 'disagrees', level: 'always', holds: ['a change'] };
  // A scene whose kept reports are `kept`, each `nothing` unless `fields` gives its merge's own fields.
  const sceneOf = async (listed, /** @type {Exec} */ execResult, kept, /** @type {Map<object, object>} */ fields = new Map([[m5, DISAGREES]])) => {
    const host = await boardScene('/repos/a', mergeCache(listed), execResult);
    for (const merge of kept) keepReport(host, merge, fields.get(merge) ?? {});
    return host;
  };
  // The merges the column lists, in the order it draws their title buttons.
  const titles = (host) => {
    const prefix = `${BOARD_ID}merged-`;
    return buttonsIn(boardColumnOf(host.render(), 'merged'))
      .map((button) => merges.find((merge) => button.elementId === `${prefix}${merge.sha}`)?.subject)
      .filter((subject) => subject !== undefined);
  };
  const more = (host) => nodeWithId(host.render(), `${BOARD_ID}merged-more`);
  const noticed = (host) => strings(boardColumnOf(host.render(), 'merged')).includes(NOTICE);
  // The record badges a listed merge's entry draws.
  const BADGES = ['Disagrees', 'Record not read', 'Record not checked yet'];
  const badgesOf = (host, merge) => strings(nodeWithId(host.render(), `${BOARD_ID}merged-entry-${merge.sha}`))
    .filter((text) => BADGES.includes(text));
  const subjects = (...shown) => shown.map((merge) => merge.subject);

  // 1. Before any background read has landed nothing is noted, so the newest three show and the notice says so.
  const host = await sceneOf(merges, () => UNREACHABLE, merges);
  assert.deepEqual(titles(host), subjects(m1, m2, m3), 'collapsed, the column lists the newest three');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control names the whole count');
  assert.ok(noticed(host), 'a hidden merge not yet checked is named in the notice');
  assert.deepEqual(badgesOf(host, m1), ['Record not checked yet'], 'a merge no read has noted says so');

  // 2. Once the read has noted all five, the one that disagrees shows beside the newest three and no notice remains.
  await readCache(host);
  assert.deepEqual(ran(host), [], 'every report was the kept one, so no report was run');
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m5), 'the merge whose record does not add up shows with the newest three, in list order');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control still names the whole count');
  assert.ok(!noticed(host), 'every hidden merge was checked, so there is no notice');
  assert.deepEqual([badgesOf(host, m5), badgesOf(host, m1)], [['Disagrees'], []],
    'the merge whose record does not add up says so, and one that adds up carries no badge');

  // 3. Show all lists every merge and reads Show fewer, with no notice; Show fewer restores the collapsed column.
  await host.click(more(host));
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m4, m5), 'expanded, the column lists every merge');
  assert.equal(nameOf(more(host)), 'Show fewer', 'the expanded control offers Show fewer');
  assert.ok(!noticed(host), 'the expanded column shows no notice');
  await host.click(more(host));
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m5), 'Show fewer restores the collapsed column');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control names the whole count again');
  assert.ok(!noticed(host), 'the restored column shows no notice');

  // 4. A merge whose report cannot be read stays unchecked, though the kept report beyond it is noted, so the notice stays.
  const stopped = await sceneOf(merges, () => UNREACHABLE, [m1, m2, m3, m5]);
  await readCache(stopped);
  assert.deepEqual(titles(stopped), subjects(m1, m2, m3, m5), 'a merge never checked is not known to disagree, but the kept report beyond it is noted and shows');
  assert.equal(nameOf(more(stopped)), 'Show all 5 merges', 'the control names the whole count');
  assert.ok(noticed(stopped), 'a hidden merge that was not checked is named in the notice');

  // 5. With exactly three merges collapsing hides none, so there is no control and no notice, read or not.
  const three = await sceneOf([m1, m2, m3], () => UNREACHABLE, [m1, m2, m3]);
  for (const when of ['before the read', 'after the read']) {
    if (when === 'after the read') await readCache(three);
    assert.deepEqual(titles(three), subjects(m1, m2, m3), `three merges are all listed ${when}`);
    assert.equal(more(three), undefined, `three merges draw no control ${when}`);
    assert.ok(!noticed(three), `three merges draw no notice ${when}`);
  }

  // 6. A hidden merge noted unread has not been checked either, so the notice stays though every merge is noted.
  const unread = await sceneOf(merges, () => UNREACHABLE, merges, new Map(/** @type {[object, object][]} */ ([[m4, { outcome: 'unread', level: undefined, cause: 'its card could not be read', lasting: true }], [m5, DISAGREES]])));
  await readCache(unread);
  assert.deepEqual(ran(unread), [], 'every report was the kept one, so no report was run');
  assert.deepEqual(titles(unread), subjects(m1, m2, m3, m5), 'a merge noted unread is hidden, and the one that disagrees shows');
  assert.ok(noticed(unread), 'a hidden merge noted unread is named in the notice');
  await unread.click(more(unread));
  assert.deepEqual(badgesOf(unread, m4), ['Record not read'], 'a merge whose record could not be read says so');

  // 7. While a merge's sheet is open the control takes no press and no Tab, and the column keeps its merges.
  const open = await sceneOf(merges, () => UNREACHABLE, merges);
  await readCache(open);
  const before = titles(open);
  await open.click(nodeWithId(open.render(), `${BOARD_ID}merged-${m1.sha}`));
  assert.ok(nodeWithId(open.render(), SHEET_ID), 'the sheet is open');
  assert.ok(more(open), 'the control is drawn beneath the sheet');
  assert.equal(more(open).click, null, 'the control takes no press while the sheet is open');
  assert.equal(called(more(open), 'tab_stop').at(-1)?.[0], false, 'the control is no tab stop while the sheet is open');
  assert.deepEqual(titles(open), before, 'opening the sheet changes no merge listed');
});

// Card #414, slice 8: every screenshot opens the one Lightbox. The overlay, the words and the keys are written by hand from
// the plan's Change and Exact readings and the visual direction, never read off the panel.
const NOT_SHOWN = 'This screenshot cannot be shown';
const MARKER_ASK = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
  options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
const shownMerge = (screenshots, fields) => queueItem('merge', 5, { ...DELIVER_VERSION, title: 'Release the marker panel',
  decisionCard: 'Ship the marker panel.', visual: undefined, screenshots, lookAt: screenshots.map(() => null), pairs: [], ...fields });
const imagesIn = (tree) => nodesOf(tree, 'image').map((image) => image.path);
const shotTimers = (host, from) => host.timers.slice(from).filter((timer) => timer.ms === 150);
async function markerInbox(merge) {
  const ask = waitingMenu(1, { version: DELIVER_VERSION, questions: [MARKER_ASK] });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }), cache: panelCache([merge]) });
  return { host, card: () => cardOf(host.render(), ask.key) };
}
// Presses the control `find` gives, which opens the Lightbox over `paths` at `path`.
async function openFrom(host, find, paths, path, why) {
  const button = find();
  assert.ok(button, `${why}: the image is a press target`);
  const [timers, overlays] = [host.timers.length, host.overlays.length];
  await host.click(button);
  assert.equal(host.overlays.length, overlays + 1, `${why}: one dialog opens`);
  const { props, ...spec } = host.overlays.at(-1);
  assert.deepEqual(spec, { mod: 'fabraik-queue', kind: 'dialog', modal: true, frame: 'none', width: 0.98, height: 0.98 }, why);
  assert.deepEqual(Object.keys(props).sort(), ['at', 'shots', 'view'], why);
  assert.equal(props.view, 'lightbox', why);
  assert.deepEqual(props.shots.map((shot) => shot.path), paths, `${why}: the screenshots, in order`);
  for (const shot of props.shots) {
    assert.deepEqual(Object.keys(shot).sort(), ['label', 'path'], `${why}: a path and a label`);
    assert.equal(typeof shot.label, 'string', why);
  }
  assert.equal(props.shots[props.at]?.path, path, `${why}: at the image pressed`);
  const watching = shotTimers(host, timers);
  assert.equal(watching.length, 1, `${why}: the press starts one watch of the close`);
  return { timer: watching[0], props, id: `overlay-${host.overlays.length}` };
}
// The dialog's own copy closes the dialog `opened`, by Esc or its close control, and the opener's watch then gives the
// keyboard back to one of the controls `returnsTo` gives.
async function closeAndReturn(host, opened, returnsTo, why, by = 'escape') {
  for (const handle of host.handles) handle.focused = false;
  const returned = () => returnsTo().some((node) => trackedFocused(node));
  await host.task(() => opened.timer.handler(host.cx));
  assert.ok(!returned() && !opened.timer.cancelled, `${why}: the watch waits while the dialog is open`);
  const dialog = await loadPanel(OK, { ...opened.props, overlay: opened.id });
  dialog.sharedState = { ...host.sharedState };
  if (by === 'escape') await dialog.press('escape');
  else {
    const close = buttonsIn(dialog.render()).find((button) => nameOf(button).includes('Esc'));
    assert.ok(close, `${why}: the dialog draws its close control`);
    await dialog.click(close);
  }
  assert.deepEqual(dialog.closedOverlays, [opened.id], `${why}: the dialog closes itself alone`);
  for (const [key] of dialog.sets) host.sharedState[key] = dialog.sharedState[key];
  await host.task(() => opened.timer.handler(host.cx));
  assert.ok(returned(), `${why}: the image that opened it takes the keyboard back`);
  assert.ok(opened.timer.cancelled, `${why}: the watch stops`);
}

// new behaviour (card #414, claim 8.4): every screenshot opens the same Lightbox at that image, and focus returns.
test('a screenshot in Decisions, the Inbox and a merge report opens one Lightbox at that image and takes the keyboard back when it closes', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const shots = [storedShot('a'), storedShot('b'), storedShot('c')];
  const [a, b, c] = shots;
  const merge = shownMerge(shots, { pairs: [{ before: 2, after: 0, label: 'Header' }] });
  const view = await selectedScene([merge], merge.key);
  const proof = () => nodeWithId(view.render(), `fabraik-queue-proof:${merge.key}`);
  assert.deepEqual(shotTimers(view, 0), [], 'opening the view starts no watch');
  const thumbnail = pressesOf(proof(), c).at(-1);
  assert.ok(thumbnail, 'the third screenshot has its thumbnail');
  await view.click(thumbnail);
  assert.deepEqual(view.overlays, [], 'choosing a thumbnail opens nothing');
  const preview = () => pressesOf(proof(), c)[0];
  // Card #414, claim 8.4: while a dialog is open only the control that opened it tracks the handle made for its return, and
  // the mark another overlay leaves returns nothing and keeps the watch.
  const made = view.handles.length;
  const first = await openFrom(view, preview, shots, c, 'the preview');
  assert.equal(view.handles.length, made + 1, 'the press makes one return handle');
  const tracking = buttonsIn(view.render()).filter((button) => called(button, 'track_focus').at(-1)?.[0] === view.handles.at(-1));
  assert.deepEqual(tracking.map((button) => button.elementId), [preview().elementId], 'the opener alone tracks the return handle');
  const other = await loadPanel(OK, { ...first.props, overlay: 'overlay-99' });
  await other.press('escape');
  assert.ok(other.sets.length > 0, 'the other dialog marks its close');
  for (const [key] of other.sets) view.sharedState[key] = other.sharedState[key];
  for (const handle of view.handles) handle.focused = false;
  await view.task(() => first.timer.handler(view.cx));
  assert.deepEqual(view.handles.filter((handle) => handle.is_focused()), [], "another overlay's mark moves no keyboard");
  assert.ok(!first.timer.cancelled, "another overlay's mark leaves the watch running");
  await closeAndReturn(view, first, () => [preview()], 'the preview');
  await closeAndReturn(view, await openFrom(view, preview, shots, c, 'the preview again'), () => [preview()], 'the preview again', 'close');
  const enlarge = () => named(cardOf(view.render(), merge.key), 'Enlarge');
  await closeAndReturn(view, await openFrom(view, enlarge, shots, c, 'Enlarge'), () => [enlarge(), preview()], 'Enlarge');
  await view.click(named(cardOf(view.render(), merge.key), 'Before & after'));
  for (const [side, path] of [['before', c], ['after', a]]) {
    const press = () => pressesOf(proof(), path)[0];
    assertImagePress(press(), `the ${side} image`);
    const opened = await openFrom(view, press, view.overlays.at(-1).props.shots.map((shot) => shot.path), path, `the ${side} image`);
    await closeAndReturn(view, opened, () => [press()], `the ${side} image`);
  }
  const left = await openFrom(view, () => pressesOf(proof(), c)[0], shots, c, 'before the view closes');
  await view.panel.close();
  assert.ok(left.timer.cancelled, "the watch stops when the opener's view closes");

  const inbox = await markerInbox(merge);
  const inboxImage = () => pressesOf(inbox.card(), b)[0];
  assertImagePress(inboxImage(), 'an Inbox screenshot');
  await closeAndReturn(inbox.host, await openFrom(inbox.host, inboxImage, shots, b, 'the Inbox'), () => [inboxImage()], 'the Inbox');

  const report = await openedReport(reportOf({ screenshots: [shotOf(1, a), shotOf(2, b)] }));
  const reportImage = () => pressesOf(nodeWithId(report.render(), SHEET_ID), b)[0];
  assertImagePress(reportImage(), 'a report screenshot');
  await closeAndReturn(report, await openFrom(report, reportImage, [a, b], b, 'the report'), () => [reportImage()], 'the report');

  // Card #414, final review repair F3. A dialog copy of the panel, over the store of `host`, that closes as `id`.
  const closes = async (host, props, id) => {
    const dialog = await loadPanel(OK, { ...props, overlay: id });
    dialog.sharedState = host.sharedState;
    await dialog.press('escape');
    assert.deepEqual(dialog.closedOverlays, [id], 'the dialog closes itself');
  };
  const imageOf = (host) => () => pressesOf(nodeWithId(host.render(), `fabraik-queue-proof:${merge.key}`), a)[0];
  // Existing behaviour: a mark outlives a restart, and one left under the id Herdr gives again closes nothing.
  const restarted = await selectedScene([merge], merge.key);
  await closes(restarted, { view: 'lightbox', at: 0, shots: left.props.shots }, 'overlay-1');
  const reused = await openFrom(restarted, imageOf(restarted), shots, a, 'under an id given before');
  for (const handle of restarted.handles) handle.focused = false;
  await restarted.task(() => reused.timer.handler(restarted.cx));
  assert.deepEqual(restarted.handles.filter((handle) => handle.is_focused()), [], 'the old mark moves no keyboard');
  assert.ok(!reused.timer.cancelled, 'and leaves the watch running');

  // New behaviour: a second copy of the panel opens a Lightbox before the first opener's watch sees its own close.
  const one = await selectedScene([merge], merge.key);
  const two = await selectedScene([merge], merge.key);
  two.sharedState = one.sharedState;
  // Herdr gives each overlay its own id.
  two.overlays.push({}, {});
  const own = await openFrom(one, imageOf(one), shots, a, 'the first copy');
  await closes(one, own.props, own.id);
  const next = await openFrom(two, imageOf(two), shots, a, 'the second copy');
  for (const handle of [...one.handles, ...two.handles]) handle.focused = false;
  await two.task(() => next.timer.handler(two.cx));
  assert.deepEqual(two.handles.filter((handle) => handle.is_focused()), [], "the first's mark moves no keyboard in the second");
  assert.ok(!next.timer.cancelled, "and leaves the second's watch running");
  await one.task(() => own.timer.handler(one.cx));
  assert.deepEqual({ returned: trackedFocused(imageOf(one)()), stopped: own.timer.cancelled }, { returned: true, stopped: true },
    'the first opener still takes its keyboard back and its watch ends');
});

const lightbox = async (paths, at = 0) => loadPanel(OK, { view: 'lightbox', at, overlay: 'overlay-1',
  shots: paths.map((path, index) => ({ path, label: `Screenshot ${index + 1}` })) });
const NATURAL = ['w', 'h', 'w_full', 'h_full', 'size', 'size_full', 'min_w', 'min_h'];

// new behaviour (card #414, claim 8.5): arrows, Fit, 100% and Esc work for every saved format.
test('the Lightbox steps and wraps by arrows, fits without enlarging, shows any saved format at its own size and closes alone on Esc', async () => {
  const paths = [storedShot('a'), storedShot('b', 'jpeg'), storedShot('c', 'webp')];
  const host = await lightbox(paths);
  const assertAt = (place, why) => {
    assert.ok(flatText(host.render()).includes(`Screenshot ${place} of 3`), `${why}: ${flatText(host.render())}`);
    assert.deepEqual(imagesIn(host.render()), [paths[place - 1]], `${why}: one image`);
  };
  const button = (name) => named(host.render(), name);
  const picture = () => nodesOf(host.render(), 'image')[0];
  const assertMode = (mode, why) => {
    for (const name of ['Fit', '100%']) {
      assertControl(button(name), `${why}: ${name}`);
      assert.equal(labelOf(button(name))?.includes('current') === true, name === mode, `${why}: ${name} says whether it is current`);
    }
  };
  const measure = () => {
    const measured = [...walk(host.render())].flatMap(([node]) => called(node, 'on_size_change'));
    assert.ok(measured.length > 0, 'the box of the image is measured');
    for (const [handler] of measured) handler({ width: 800, height: 600 }, host.cx);
  };

  assertAt(1, 'as it opens');
  assert.ok([...walk(host.render())].some(([node]) => node.keyDown && trackedFocused(node)), 'the dialog holds the keyboard');
  assertMode('Fit', 'it opens on Fit');
  // Card #414, claim 8.5: before the box is measured Fit already holds the picture, and never enlarges it.
  assert.deepEqual([called(picture(), 'max_w'), called(picture(), 'max_h')], [[['100%']], [['100%']]], 'unmeasured: held to what holds it');
  for (const set of NATURAL) assert.deepEqual(called(picture(), set), [], `unmeasured: Fit never enlarges it with ${set}`);
  for (const name of ['Previous screenshot', 'Next screenshot']) {
    assertControl(button(name), name);
    assert.deepEqual([sideOf(button(name), 'w'), sideOf(button(name), 'h')], [32, 32], `${name} is 32 square`);
  }
  const close = buttonsIn(host.render()).find((found) => nameOf(found).includes('Esc'));
  assert.ok(close, 'the close control is drawn');
  assertControl(close, 'the close control');
  assert.equal(lastCall(close, 'border_color'), 'muted');

  for (const [name, place] of /** @type {const} */ ([['Next screenshot', 2], ['Next screenshot', 3], ['Next screenshot', 1], ['Previous screenshot', 3]])) {
    await host.click(button(name));
    assertAt(place, name);
  }
  await keyIn(host, 'right');
  assertAt(1, 'the right arrow wraps');
  await keyIn(host, 'left');
  assertAt(3, 'the left arrow wraps');

  for (const [index, path] of paths.entries()) {
    await keyIn(host, 'right');
    assertAt(index + 1, 'stepping to each format');
    await host.click(button('Fit'));
    measure();
    assert.deepEqual([called(picture(), 'max_w'), called(picture(), 'max_h')], [[[800]], [[600]]], `${path}: fitted to the measured box`);
    assert.ok(called(picture(), 'flex_none').length > 0, `${path}: it keeps its proportions`);
    for (const set of NATURAL) assert.deepEqual(called(picture(), set), [], `${path}: Fit never enlarges it with ${set}`);

    assert.ok(!isDisabled(button('100%')), `${path}: 100% is on`);
    await host.click(button('100%'));
    assertMode('100%', path);
    for (const set of [...NATURAL, 'max_w', 'max_h']) assert.deepEqual(called(picture(), set), [], `${path}: at its own size, with no ${set}`);
    assert.ok(called(picture(), 'flex_none').length > 0, `${path}: it is not shrunk`);
    const parents = new Map(walk(host.render()));
    let node = [...parents.keys()].find((found) => found.kind === 'image');
    while (node && called(node, 'overflow_scroll').length === 0) node = parents.get(node);
    assert.ok(node, `${path}: it scrolls both ways`);
    assert.ok(['h', 'h_full', 'size', 'size_full', 'flex_1'].some((name) => called(node, name).length > 0), `${path}: in a box of a definite height`);
  }

  // Herdr scales the sizes the panel sets and the measure reports them after it, so Fit divides the measured box by the zoom.
  const tenths = (name) => called(picture(), name).map(([side]) => [Math.round(side * 10) / 10]);
  for (const [settingsValue, width, height] of /** @type {const} */ ([[{ zoom: 1.25 }, 640, 480], [{ zoom: 0.9 }, 888.9, 666.7], [{}, 800, 600]])) {
    const zoom = `zoom ${settingsValue.zoom ?? 'not set'}`;
    host.settingsValue = settingsValue;
    await host.click(button('Fit'));
    measure();
    assert.deepEqual([tenths('max_w'), tenths('max_h')], [[[width]], [[height]]], `${zoom}: fitted to the measured box`);
    await host.click(button('100%'));
    for (const set of [...NATURAL, 'max_w', 'max_h']) assert.deepEqual(called(picture(), set), [], `${zoom}: 100% sets no ${set}`);
  }

  const stopped = host.stopped;
  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-1'], 'Esc closes the dialog alone');
  // Card #414, claim 8.5: the press goes no further than the dialog.
  assert.equal(host.stopped, stopped + 1, "Esc's event is stopped");
  assert.deepEqual(host.runs, [], 'it runs no Herdr command');
  assert.ok(host.sets.length > 0, 'the close is marked for its opener');

  const single = await lightbox([paths[0]]);
  for (const name of ['Previous screenshot', 'Next screenshot']) assert.ok(isDisabled(named(single.render(), name)), `with one image ${name} is off`);
  for (const key of ['left', 'right']) await keyIn(single, key);
  assert.ok(flatText(single.render()).includes('Screenshot 1 of 1'));
  assert.deepEqual(imagesIn(single.render()), [paths[0]]);
});

// new behaviour (card #414, claim 8.6): no path outside the stored shape is ever drawn, and it costs only itself.
test('ANTI-REGRESSION: a screenshot path that is not a stored copy is never drawn in Decisions, the Inbox, a merge report or the Lightbox, and the good ones beside it are', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const hex = '9'.repeat(64);
  const bad = [`/herdr/home/fabraik-queue/shots/${hex}.png`, `fabraik-queue/shots/../shots/${hex}.png`, `../fabraik-queue/shots/${hex}.png`,
    'fabraik-queue/shots/marker.png', `fabraik-queue/shots/${'9'.repeat(63)}.png`, `fabraik-queue/shots/${'A'.repeat(64)}.png`,
    `fabraik-queue/shots/${hex}.svg`, `fabraik-queue/shots/${hex}.png.svg`, `fabraik-queue/shots/${hex}.svg.png`,
    `fabraik-queue/shots/${hex}.png\n`, `fabraik-queue/reports/${hex}.png`];
  const good = [storedShot('1'), storedShot('2', 'jpeg'), storedShot('3', 'gif'), storedShot('4', 'webp'), storedShot('5', 'jpg')];
  const all = [good[0], ...bad, ...good.slice(1)];
  const refused = (tree) => flatText(tree).split(NOT_SHOWN).length - 1;

  const merge = shownMerge(all);
  const view = await selectedScene([merge], merge.key);
  const proof = () => nodeWithId(view.render(), `fabraik-queue-proof:${merge.key}`);
  assert.deepEqual(imagesIn(proof()), [good[0], ...good], 'Decisions draws the preview and the stored copies alone');
  assert.equal(refused(proof()), bad.length, 'each refused path has its line in its place');
  await openFrom(view, () => pressesOf(proof(), good[0])[0], good, good[0], 'the preview');
  await view.click(pressesOf(proof(), good[1]).at(-1));
  await openFrom(view, () => pressesOf(proof(), good[1])[0], good, good[1], 'a later preview');
  assert.ok(flatText(view.render()).includes('Ship the marker panel.'), 'the decision text stays');

  const leading = shownMerge([bad[0], good[0]], { pairs: [{ before: 0, after: 1, label: 'Header' }] });
  const paired = await selectedScene([leading], leading.key);
  const pairedProof = () => nodeWithId(paired.render(), `fabraik-queue-proof:${leading.key}`);
  assert.ok(imagesIn(pairedProof()).every((path) => path === good[0]), 'a refused first screenshot is not previewed');
  assert.ok(refused(pairedProof()) > 0);
  await paired.click(named(cardOf(paired.render(), leading.key), 'Before & after'));
  assert.deepEqual(imagesIn(pairedProof()), [good[0]], 'the good side of a pair is drawn');
  assert.equal(refused(pairedProof()), 1, 'its refused side says so');

  const inbox = await markerInbox(merge);
  assert.deepEqual(imagesIn(inbox.card()), good, 'the Inbox draws the stored copies alone');
  assert.equal(refused(inbox.card()), bad.length);
  await openFrom(inbox.host, () => pressesOf(inbox.card(), good[2])[0], good, good[2], 'the Inbox');

  const report = await openedReport(reportOf({ screenshots: all.map((path, index) => shotOf(index + 1, path)) }));
  const sheet = () => nodeWithId(report.render(), SHEET_ID);
  assert.deepEqual(imagesIn(sheet()), good, 'the report draws the stored copies alone');
  assert.equal(refused(sheet()), bad.length);
  assertInOrder(flowOf(sheet()), ['What changed', 'The queue panel shows a report.', `image ${good[0]}`, NOT_SHOWN, `image ${good[1]}`, 'Seen'],
    'the report and its good screenshots stay');
  assert.ok(!flatText(sheet()).includes('Report not read'));
  await openFrom(report, () => pressesOf(sheet(), good[4])[0], good, good[4], 'the report');

  // The dialog's copy trusts no path it is handed.
  for (const at of [0, 1]) {
    const dialog = await lightbox(all, at);
    const drawn = new Set();
    for (let step = 0; step <= all.length; step += 1) {
      for (const path of imagesIn(dialog.render())) drawn.add(path);
      await keyIn(dialog, 'right');
    }
    assert.deepEqual([...drawn].sort(), [...good].sort(), `opened at ${at}, the dialog draws the stored copies alone`);
  }
});

// new behaviour (card #414, claim 8.7): while the Lightbox is open, Tab and Shift+Tab stay on its own controls.
test('Tab and Shift+Tab stay inside the Lightbox, wrapping between Fit and its last control', async (t) => {
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  let focusedName = () => 'none';
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev'), dispatch_action: () => {} };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });
  const [NEXT, PREV] = ['fabraik-queue-lightbox-next', 'fabraik-queue-lightbox-prev'];

  for (const paths of [[storedShot('a'), storedShot('b'), storedShot('c')], [storedShot('a')]]) {
    const host = await lightbox(paths);
    const shown = `${paths.length} screenshots`;
    assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueLightbox'), [
      { keystroke: 'tab', action: NEXT, context: 'FabraikQueueLightbox' },
      { keystroke: 'shift-tab', action: PREV, context: 'FabraikQueueLightbox' },
    ], `${shown}: the dialog binds Tab and Shift+Tab to its own actions`);
    const trapOf = (tree) => [...walk(tree)].map(([node]) => node).find((node) => called(node, 'key_context').at(-1)?.[0] === 'FabraikQueueLightbox');
    const tree = host.render();
    const trap = trapOf(tree);
    assert.ok(trap, `${shown}: an element of the dialog is the context those bindings name`);
    const handleOf = (node, why) => {
      assert.ok(node, `${shown}: ${why} is drawn`);
      const handle = called(node, 'track_focus').at(-1)?.[0];
      assert.ok(handle && typeof handle.focus === 'function', `${shown}: ${why} tracks a focus handle`);
      return handle;
    };
    const endNode = nodeWithId(trap, 'fabraik-queue-lightbox-end');
    const [view, fit, end] = [handleOf(nodeWithId(tree, 'fabraik-queue'), 'the view root'), handleOf(named(trap, 'Fit'), 'Fit'), handleOf(endNode, 'the end stop')];
    const [middle, last] = [host.cx.focus_handle(), host.cx.focus_handle()];
    const names = new Map([[view, 'view'], [fit, 'Fit'], [end, 'end stop'], [middle, '100%'], [last, 'last control']]);
    assert.equal(names.size, 5, `${shown}: the view, Fit, the end stop and two other controls are five handles`);
    focusedName = () => {
      const focused = host.handles.filter((handle) => handle.is_focused());
      assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
      return focused.length === 0 ? 'none' : names.get(focused[0]) ?? 'another handle';
    };
    const drawn = [...walk(trap)].map(([node]) => node);
    const at = drawn.indexOf(endNode);
    assert.equal(buttonsIn(trap).length, 5, `${shown}: the toolbar's five controls lie inside the trap`);
    assert.ok([...buttonsIn(trap), ...nodesOf(trap, 'image')].every((found) => drawn.indexOf(found) < at), `${shown}: the end stop follows every control and the image`);
    assert.deepEqual(called(endNode, 'tab_stop').at(-1), [true], `${shown}: the end stop is a tab stop`);
    assert.deepEqual(endNode.kids, [], `${shown}: the end stop draws nothing`);

    const press = (start, landsOn, keystroke) => {
      start.focus();
      moves.length = 0;
      lands = landsOn;
      const action = keystroke === 'shift-tab' ? PREV : NEXT;
      const found = called(trapOf(host.render()), 'on_action').find(([name]) => name === action);
      assert.ok(found, `${shown}: the dialog handles ${action}`);
      found[1]({ action }, host.cx);
      return { moves: [...moves], focused: focusedName() };
    };
    const before = host.stopped;
    for (const [number, start, landsOn, keystroke, asked, after] of [
      [1, last, end, 'tab', [['next', 'last control']], 'Fit'],
      [2, end, middle, 'tab', [], 'Fit'],
      [3, fit, middle, 'tab', [['next', 'Fit']], '100%'],
      [4, fit, last, 'shift-tab', [['prev', 'end stop']], 'last control'],
      [5, view, last, 'shift-tab', [['prev', 'end stop']], 'last control'],
      [6, middle, fit, 'shift-tab', [['prev', '100%']], 'Fit'],
    ]) {
      assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `${shown}, step ${number}: ${keystroke} from ${names.get(start)}`);
    }
    assert.equal(host.stopped, before + 6, `${shown}: each press stops there, so Herdr takes no step of its own`);
  }
});

// Card #414, claim N6: at 100% the picture stands in a frame, a Tab stop whose keys move a marker the picture's area then
// scrolls to. The steps, places and colours are written by hand from the plan, never read off the panel.
const NO_STOP = 'no such stop';
// The frame named `label` in the Lightbox `host` draws, the area in it that scrolls, that area's handle and its
// marker, the last child, which is placed apart from the picture; or null where no element is such a stop.
function pictureStop(host, label) {
  const tree = host.render();
  const nodes = [...walk(tree)].map(([node]) => node);
  const frame = nodes.find((node) => lastCall(node, 'role') === 'region' && labelOf(node) === label);
  if (!frame) return null;
  const area = [...walk(frame)].map(([node]) => node).find((node) => called(node, 'track_scroll').length > 0);
  const marker = area.kids.slice(-1).find((kid) => called(kid, 'absolute').length > 0);
  return { frame, area, marker, scroll: lastCall(area, 'track_scroll'), focus: lastCall(frame, 'track_focus'), at: marker && { x: lastCall(marker, 'left'), y: lastCall(marker, 'top') } };
}
// The Lightbox of three screenshots at the first, at 100% unless `fit`.
async function pictureScene(fit = false) {
  const host = await lightbox(['a', 'b', 'c'].map((digit) => storedShot(digit)));
  if (!fit) await host.click(named(host.render(), '100%'));
  return host;
}
const clearPictureRequests = (host) => { for (const { requests } of host.scrolls) requests.length = 0; };
const scrolledPicture = (scroll, at) => Object.assign(scroll, { at, view: { width: 300, height: 200 }, content: { width: 1000, height: 1500 } });
const placeShown = (host) => Number(/Screenshot (\d) of 3/.exec(flatText(host.render()))?.[1]);

// new behaviour (card #414, claim N6, 6.1)
test('a picture at 100% is a named Tab stop that its keys scroll', async () => {
  const places = { 'in the middle': { x: 330, y: 610 }, 'near the start': { x: 25, y: 35 }, 'near the end': { x: 680, y: 1285 } };
  // Where each key places the marker from each of those places: forward at the last pixel the view should reach.
  const keys = {
    pagedown: [[330, 989], [25, 414], [680, 1499]],
    pageup: [[330, 430], [25, 0], [680, 1105]],
    down: [[330, 849], [25, 274], [680, 1499]],
    up: [[330, 570], [25, 0], [680, 1245]],
    end: [[330, 1499], [25, 1499], [680, 1499]],
    home: [[330, 0], [25, 0], [680, 0]],
    right: [[669, 610], [364, 35], [999, 1285]],
    left: [[290, 610], [0, 35], [640, 1285]],
  };
  const host = await pictureScene();
  // The kit's own sizes are in the panel's units at every zoom.
  host.settingsValue = { zoom: 1.3 };
  const [found, wanted] = [{}, {}];
  for (const [index, [place, at]] of Object.entries(places).entries()) {
    for (const [key, ends] of Object.entries(keys)) {
      const why = `${key} ${place}`;
      const [x, y] = ends[index];
      wanted[why] = { at: { x, y }, asked: ['its marker'], stops: 1, redrawn: true, shown: 1 };
      const stop = pictureStop(host, 'Screenshot 1');
      if (stop === null) {
        found[why] = NO_STOP;
        continue;
      }
      scrolledPicture(stop.scroll, at);
      stop.focus.focus();
      clearPictureRequests(host);
      const [stopped, notified] = [host.stopped, host.notified];
      await keyIn(host, key);
      const { at: marked, scroll, area, marker } = pictureStop(host, 'Screenshot 1') ?? assert.fail(`${why}: the stop stays`);
      const asked = host.scrolls.flatMap((other) => other.requests.map((child) => (other === scroll && area.kids[child] === marker ? 'its marker' : `child ${child}`)));
      found[why] = { at: marked, asked, stops: host.stopped - stopped, redrawn: host.notified > notified, shown: placeShown(host) };
    }
  }
  assert.deepEqual(found, wanted);
});

// new behaviour (card #414, claim N6, 6.2)
test('Left and Right step the Lightbox from its toolbar and scroll the picture from the picture, and a key it does not take goes on', async () => {
  const host = await pictureScene();
  const [found, wanted] = [{}, {}];
  // Gives the keyboard to the picture at `place`, or to another control, and presses `key`.
  const press = async (why, place, key, want, onPicture = true) => {
    wanted[why] = want;
    const stop = pictureStop(host, `Screenshot ${place}`);
    if (stop === null) {
      found[why] = NO_STOP;
      return;
    }
    scrolledPicture(stop.scroll, { x: 330, y: 610 });
    (onPicture ? stop.focus : host.cx.focus_handle()).focus();
    await keyIn(host, key);
    const shown = placeShown(host);
    found[why] = { shown, at: pictureStop(host, `Screenshot ${shown}`)?.at };
  };
  const top = { x: 0, y: 0 };
  await press('right from the toolbar', 1, 'right', { shown: 2, at: top }, false);
  await press('right from the picture', 2, 'right', { shown: 2, at: { x: 669, y: 610 } });
  await press('left from the picture', 2, 'left', { shown: 2, at: { x: 290, y: 610 } });
  await press('left from the toolbar', 2, 'left', { shown: 1, at: top }, false);
  await press('page down from the toolbar', 1, 'pagedown', { shown: 1, at: top }, false);

  // Each key with a modifier held, given to the frame alone: it asks for nothing and lets the key go on.
  const taken = [];
  const stop = pictureStop(host, 'Screenshot 1');
  for (const modifier of ['control', 'alt', 'platform', 'shift']) {
    for (const key of ['pagedown', 'pageup', 'down', 'up', 'end', 'home', 'right', 'left']) {
      if (stop === null) continue;
      stop.focus.focus();
      clearPictureRequests(host);
      const stopped = host.stopped;
      stop.frame.keyDown({ key, keystroke: key, key_char: key, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, [modifier]: true } }, host.cx);
      const { at } = pictureStop(host, 'Screenshot 1') ?? {};
      if (host.stopped !== stopped || host.scrolls.some(({ requests }) => requests.length > 0) || at?.x !== 0 || at?.y !== 0) taken.push(`${modifier} and ${key}`);
    }
  }
  stop?.focus.focus();
  await keyIn(host, 'escape');
  assert.deepEqual({ found, taken, closed: host.closedOverlays }, { found: wanted, taken: [], closed: ['overlay-1'] });
});

// new behaviour (card #414, claim N6, 6.3)
test('another picture, and 100% chosen again, start at the top of the picture', async () => {
  const host = await pictureScene();
  const [start, end] = [{ x: 0, y: 0 }, { x: 330, y: 1499 }];
  // Where the marker is in the first and the last of three draws after the change, and what was asked for by then.
  const [top, kept] = [{ first: start, last: start, asked: [0] }, { first: end, last: end, asked: [] }];
  const choose = (name) => () => host.click(named(host.render(), name));
  /** @type {[string, number, number, object, () => Promise<unknown>, (() => Promise<unknown>)?][]} */
  const rows = [
    ['a redraw', 1, 1, kept, async () => {}],
    ['the next picture', 1, 2, top, choose('Next screenshot')],
    ['the picture before', 2, 1, top, choose('Previous screenshot')],
    ['Fit, then 100%', 1, 1, top, choose('100%'), choose('Fit')],
  ];
  const [found, wanted] = [{}, {}];
  for (const [why, from, to, want, act, leave] of rows) {
    wanted[why] = want;
    const stop = pictureStop(host, `Screenshot ${from}`);
    if (stop === null) {
      found[why] = NO_STOP;
      continue;
    }
    scrolledPicture(stop.scroll, { x: 330, y: 610 });
    stop.focus.focus();
    await keyIn(host, 'end');
    assert.deepEqual(pictureStop(host, `Screenshot ${from}`)?.at, end, `${why}: the marker is at the end first`);
    await leave?.();
    host.render();
    clearPictureRequests(host);
    await act();
    const first = pictureStop(host, `Screenshot ${to}`)?.at;
    host.render();
    const { at, scroll } = pictureStop(host, `Screenshot ${to}`) ?? assert.fail(`${why}: the stop is drawn`);
    found[why] = { first, last: at, asked: [...scroll.requests] };
  }
  assert.deepEqual(found, wanted);
});

// new behaviour (card #414, claim N6, 6.4)
test('the Lightbox has such a stop at 100% alone, around a picture that keeps its own name', async () => {
  const regions = (host) => [...walk(host.render())].map(([node]) => node).filter((node) => lastCall(node, 'role') === 'region').map(labelOf);
  assert.deepEqual({ Fit: regions(await pictureScene(true)), '100%': regions(await pictureScene()) }, { Fit: [], '100%': ['Screenshot 1'] });

  const host = await pictureScene();
  const { frame, area, marker, scroll, focus } = pictureStop(host, 'Screenshot 1') ?? assert.fail('the stop is drawn');
  assert.ok(host.handles.includes(focus) && host.scrolls.includes(scroll), 'it tracks a focus handle and a scroll handle of the panel');
  assert.equal(lastCall(frame, 'tab_stop'), true, 'it is a Tab stop');
  assert.ok(called(frame, 'border_1').length > 0 || lastCall(frame, 'border') === 1, 'its outline is 1 wide');
  assert.equal(lastCall(frame, 'border_color'), 'canvas', 'at rest the outline is the ground behind it');
  assert.deepEqual(declared(frame), [['border_color', ['foreground']]], 'with the keyboard it is foreground');
  assert.notEqual(area, frame, 'the frame stands around the area that scrolls');
  assert.deepEqual([called(area, 'focus'), called(area, 'track_focus')], [[], []], 'the area that scrolls has no outline or stop of its own');
  assert.ok(called(area, 'overflow_scroll').length > 0, 'the area scrolls both ways');
  assert.ok(marker, 'the marker is the last child of the area');
  assert.deepEqual([sideOf(marker, 'w'), sideOf(marker, 'h'), marker.kids], [1, 1, []], 'it is 1 by 1 and draws nothing');
  assert.equal(area.kids.length, 2, 'the picture is its other child');
  const named100 = [...walk(host.render())].map(([node]) => node).filter((node) => lastCall(node, 'role') === 'image');
  assert.deepEqual(named100.map((node) => [labelOf(node), imagesIn(node)]), [['Screenshot 1', [storedShot('a')]]], 'the picture is still an image by its own name');
});

// new behaviour (card #414, claim 8.8): a press inside a Lightbox opened from a report is not a press outside its sheet.
test('a press in a Lightbox opened from a merge report leaves the report open, and once it closes a press outside closes the report again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [a, b] = [storedShot('a'), storedShot('b')];
  const report = reportOf({ screenshots: [shotOf(1, a), shotOf(2, b)] });
  for (const { name, scene, opener } of MERGE_VIEWS.slice(0, 2)) {
    const openReport = async () => {
      const host = await scene(mergeCache(), () => ({ code: 0, stdout: `${JSON.stringify(report)}\n`, stderr: '' }));
      await host.click(opener(host.render(), REPORT_MERGE));
      const image = () => pressesOf(nodeWithId(host.render(), SHEET_ID), b)[0];
      return { host, image, open: () => openFrom(host, image, [a, b], b, name) };
    };
    const sheetOf = (host) => nodeWithId(host.render(), SHEET_ID);
    const { host, image, open } = await openReport();
    const opened = await open();
    for (const handle of host.handles) handle.focused = false;
    await pressOutsideSheet(host);
    assert.ok(sheetOf(host), `${name}: a press while the dialog is open leaves the report open`);
    assert.deepEqual(host.handles.filter((handle) => handle.is_focused()), [], `${name}: and moves no keyboard`);
    await closeAndReturn(host, opened, () => [image()], name);
    await pressOutsideSheet(host);
    assert.equal(sheetOf(host), undefined, `${name}: once the dialog's close is seen, a press outside closes the report`);
    assert.ok(trackedFocused(opener(host.render(), REPORT_MERGE)), `${name}: and gives the keyboard back to the merge's opener`);

    for (const [closer, close] of /** @type {const} */ ([['Esc', (view) => keyIn(view, 'escape')], ['Close', (view) => view.click(nodeWithId(view.render(), SHEET_CLOSE_ID))]])) {
      const again = await openReport();
      await again.open();
      await close(again.host);
      assert.equal(sheetOf(again.host), undefined, `${name}: ${closer} still closes the report while the dialog is open`);
    }
  }
});
