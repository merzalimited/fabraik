// herdr-queue-decisions.test.mjs: the panel's controls, its Decisions and Inbox drawing, and the reads and watches behind them. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { element, called, isDisabled, loadPanel, readCache, textOf, flatText, walk, buttonsIn, labelOf, OK, HOME, CHANGED, digestEntry, keyOf,
  versionOf, queueItem, panelCache, reload, nameOf, strings, nodesOf, queueCall, ran, named, controlName, sendName, iconPaths, MERGE_PLACEHOLDER,
  heldLine, HELD_UNREAD_LINE, RETRO_DRAFT, RETRO_WRITE_UP, retroItem, LIFECYCLE_VIEWS, refreshesOf, heldReads, nextTurn, readOfAge, REFRESH_ICON,
  refreshControl, readHeader, VIEW_TABS, tabsOf, DECISIONS, QUEUE_COMMANDS, SPACE_COMMANDS, viewSpec, inRepository, decisionsScene, itemButtons,
  buttonOf, boxOf, itemNames, hasCard, cardOf, railRowOf, selectCard, itemScene, selectedScene, DELIVER_VERSION, menuAskId, DELIVER_QUESTION,
  waitingMenu, decisionCards, SINGLE_QUESTION, MULTI_QUESTION, COLOUR_QUESTION, ASKS_FOLDER, herdrAgent, READ_IN_DECISIONS, menusPrint, commandsRun,
  inboxScene, FLOOR_ID, floorBoard, floorCard, herdrSpace, herdrTab, herdrPane, BOARD_ID, localTime, NOON_12TH, floorScene,
  floorTileFace, floorTiles, tooltipOf, pathTo, colourOf, sizeOf, nodeWithId, decisionsAgentScene, boardOf, boardCard, boardScene,
  lastCall, MOCKUP, MOCKUP_SHADES, presetScene, GRAPHITE_SCENE, PAPER_SCENE, MERGES, mergeCache, reportRead, digestOpener, keyIn,
  flowOf, assertInOrder, COLOUR, DEFER_LABEL, SETTINGS_LABEL, agentMarksIn, markOf,
  headerOf, topCounts, FLOOR, CLAUDE_CODE, CODEX, SPINNER, jobTerminal, HANDLED_ID, pressHandled,
  PERMISSION, terminalList, NO_TERMINALS, switchHalves, switchNames, openHandled, openWaiting, handlerOf, SHEET_ID,
  printed, refusedWith, storedShot, pressesOf, assertControl, assertImagePress, DIGEST_ID, mergedLineOf, mergedName, pressMergedBar, seenScene,
  SEEN_KEY, SEEN_NOW, declared, trackedFocused, drawnIn, REVEAL, focusablesIn, idsLost, revealProblems, tabWindow, sideOf, press, controlsIn } from './herdr-queue-fixtures.mjs';
/** @typedef {import('./herdr-queue-fixtures.mjs').PanelHost} PanelHost */
/** @typedef {import('./herdr-queue-fixtures.mjs').ExecResult} ExecResult */

const SEND_ICON = 'mods/workspace-chrome/chevron-right.svg';
const SPINNER_ICON = 'mods/workspace-chrome/spinner.svg';

const NO_RECORD_PHRASE = 'records answers only on a GitHub board';
// The line under a merge's answer box, and the line of a merge whose waiting version the panel cannot read.
const CARRY_LINE = 'Your coordinator chat gets this answer and carries it to the job.';
const UNREAD_VERSION_LINE = "The panel cannot read this card's waiting version, so answer in your coordinator chat.";
const RECORDED = 'Answer recorded on the card; the queue confirms on its next read';
const RELAYED = 'Sent to your coordinator chat';

const undoOf = (tree, card) => buttonsIn(tree).find((button) => button.elementId === `fabraik-queue-undo-${keyOf(card)}`);

test("panel controls match each item's category and send its key, version and action", async () => {
  const suggested = queueItem('suggested', 8, { scope: 'Build the thing.' });
  const merge = (fields) => queueItem('merge', 5, fields);
  const parkMerge = { press: 'Put aside', expected: ['act', keyOf(5), 'park', versionOf(5)] };
  // The Decisions send is the solid button whose word is Send (plan S3 `answerBox`, frozen test 4); it is pressed by its label.
  const boxed = { responses: ['Put aside', 'Send'], boxes: [MERGE_PLACEHOLDER] };
  const unboxed = { responses: ['Put aside'], boxes: [] };
  /** @type {{ why: string, item: ReturnType<typeof queueItem>, responses: string[], boxes: string[], texts?: string[], answerLabel?: string, answer?: string, press?: string, expected?: string[] }[]} */
  const rows = [
    { why: 'a merge answered by the send control', item: merge(), ...boxed, answerLabel: 'Answer to card 5', answer: 'yes',
      texts: [CARRY_LINE], press: sendName(5), expected: ['act', keyOf(5), 'answer', versionOf(5), 'yes'] },
    { why: 'a merge put aside', item: merge(), ...boxed, texts: [CARRY_LINE], ...parkMerge },
    { why: 'a merge missing its proof', item: merge({ decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), ...unboxed,
      texts: ['Proof missing: screenshot unreadable. Reopen the job session.', UNREAD_VERSION_LINE], ...parkMerge },
    { why: 'a question explicitly answerable by an older queue reader', item: queueItem('question', 6, { answerable: true }), responses: ['Send'], boxes: ['Your answer for a'],
      answerLabel: 'Answer to card 6', answer: 'Blue.', texts: ['Which colour?'], press: sendName(6), expected: ['act', keyOf(6), 'answer', versionOf(6), 'Blue.'] },
    { why: 'a question waiting on another computer', item: queueItem('question', 7, { heldOn: 'machine-b' }), responses: [], boxes: [], texts: [heldLine('machine-b')] },
    { why: 'a question whose holding computer was not read', item: queueItem('question', 7), responses: [], boxes: [], texts: [HELD_UNREAD_LINE] },
    { why: 'a suggested card with a scope, accepted', item: suggested, responses: ['Accept card', 'Reject'], boxes: [],
      texts: ['Build the thing.'], press: 'Accept card', expected: ['act', keyOf(8), 'keep', versionOf(8)] },
    { why: 'a suggested card with a scope, rejected', item: suggested, responses: ['Accept card', 'Reject'], boxes: [],
      press: 'Reject', expected: ['act', keyOf(8), 'drop', versionOf(8)] },
    { why: 'a suggested card without a scope', item: queueItem('suggested', 9), responses: ['Reject'], boxes: [],
      texts: ['Accept needs its What to build and acceptance criteria: answer it in chat'], press: 'Reject', expected: ['act', keyOf(9), 'drop', versionOf(9)] },
    { why: 'a failure without a log', item: queueItem('failure', 13), responses: ['Dismiss'], boxes: [] },
    { why: 'a usage-limit stop', item: queueItem('usage-limit', 11), responses: [], boxes: [] },
  ];
  for (const row of rows) {
    const host = await itemScene([row.item]);
    const tree = host.render();
    assert.ok(!strings(tree).some((text) => text.includes(NO_RECORD_PHRASE)), `${row.why}: no line says the panel records answers only on a GitHub board`);
    assert.deepEqual(itemNames(tree, row.item.key), row.responses, `${row.why}: its buttons`);
    assert.deepEqual(nodesOf(tree, 'input').map((input) => input.state.placeholder), row.boxes, `${row.why}: its boxes`);
    for (const text of row.texts ?? []) assert.ok(strings(tree).includes(text), `${row.why} draws "${text}"`);
    if (row.answer !== undefined) {
      const [box] = nodesOf(tree, 'input');
      assert.equal(labelOf(box), row.answerLabel, `${row.why}: the answer box is labelled`);
      assert.deepEqual([nameOf(named(tree, row.press)), iconPaths(named(tree, row.press))], ['Send', []], `${row.why}: the send control is the word Send`);
      assert.ok(isDisabled(named(tree, row.press)), `${row.why}: the send control is off while the box is empty`);
      host.type(box, row.answer);
      assert.ok(!isDisabled(named(host.render(), row.press)), `${row.why}: the send control is on once the box holds words`);
    }
    if (row.press !== undefined) await host.click(named(host.render(), row.press));
    assert.deepEqual(ran(host), row.press === undefined ? [] : [queueCall(.../** @type {string[]} */ (row.expected))], `${row.why}: the commands run`);
  }

  // While a command of the item runs, the pressed button reads Working or the send control shows the spinner, and the
  // item's other controls are off.
  for (const [press, receipt] of [['Put aside', 'Put aside; the queue confirms on its next read'], [sendName(5), 'Sent to your coordinator chat']]) {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const working = await itemScene([merge()], () => held);
    working.type(nodesOf(working.render(), 'input')[0], 'yes');
    const pressed = working.click(named(working.render(), press));
    const during = working.render();
    const parking = press === 'Put aside';
    // The Decisions send is the word Send, with no arrow (plan S3 `answerBox`, frozen test 4), and the spinner beside it while it sends.
    assert.deepEqual(iconPaths(named(during, sendName(5))), parking ? [] : [SPINNER_ICON], `${press}: the send control shows the spinner only while it sends`);
    assert.ok(isDisabled(named(during, sendName(5))), `${press}: the send control is off while a command runs`);
    assert.ok(isDisabled(named(during, parking ? 'Working' : 'Put aside')), `${press}: the item's other control is off`);
    if (parking) assert.ok(!buttonsIn(during).some((button) => nameOf(button) === 'Put aside'), 'the pressed button no longer reads Put aside');
    await working.click(named(during, parking ? 'Working' : 'Put aside'));
    await working.click(named(during, sendName(5)));
    working.emit(nodesOf(during, 'input')[0], 'submit');
    assert.equal(working.calls.length, 1, `${press}: no second command starts while one runs, Enter included`);
    release(OK);
    await pressed;
    await openHandled(working);
    assert.ok(strings(working.render()).includes(receipt), `${press}: the receipt is drawn`);
  }

  // A refusal leaves the item open with one line naming the button and the reason.
  const refused = await itemScene([suggested], { code: 1, stdout: '', stderr: 'the item changed\n' });
  await refused.click(named(refused.render(), 'Accept card'));
  const after = refused.render();
  assert.ok(strings(after).includes('Accept card failed: the item changed'), `the refusal is shown: ${strings(after).join(' | ')}`);
  assert.deepEqual(itemNames(after, keyOf(8)), ['Accept card', 'Reject'], 'a refused item stays open');
  assert.ok(!strings(after).includes('Accepted; the queue confirms on its next read'), 'a refused answer leaves no receipt');

  // An empty answer or one over 500 characters runs nothing, from the send control or Enter; 500 characters go on Enter.
  const answers = await itemScene([queueItem('question', 6, { answerable: true })]);
  const [box] = nodesOf(answers.render(), 'input');
  for (const bad of ['', 'x'.repeat(501)]) {
    answers.type(box, bad);
    await answers.click(named(answers.render(), sendName(6)));
    answers.emit(box, 'submit');
  }
  assert.deepEqual(ran(answers), [], 'an empty answer and a 501-character answer run nothing');
  assert.ok(strings(answers.render()).includes('Send answer failed: the answer is 501 characters, over the 500 limit'), 'Enter on a long answer says why');
  answers.type(box, 'x'.repeat(500));
  await answers.task(() => answers.emit(box, 'submit'));
  assert.deepEqual(ran(answers), [queueCall('act', keyOf(6), 'answer', versionOf(6), 'x'.repeat(500))], 'Enter sends 500 characters');
});

test('ANTI-REGRESSION: a weekly retro draws each card draft and a plain write-up as written, never as Markdown', async () => {
  const drawn = (await itemScene([retroItem()])).render();
  const plainTexts = [...walk(drawn)].filter(([node]) => node.kind !== 'markdown').flatMap(([node]) => node.kids.filter((kid) => typeof kid === 'string'));
  const markdownTexts = nodesOf(drawn, 'markdown').map(textOf);
  assert.deepEqual(markdownTexts, [RETRO_WRITE_UP], 'the write-up is the one Markdown view');
  const { title, label, workstream, problem, build, criteria } = RETRO_DRAFT;
  for (const value of [title, label, workstream, problem, build, ...criteria]) {
    assert.ok(plainTexts.some((text) => text.includes(value)), `${value} is drawn whole as plain text: ${JSON.stringify(plainTexts)}`);
    assert.ok(!markdownTexts.some((text) => text.includes(value)), `${value} is in no Markdown view`);
  }

  const lines = ['See [docs](https://example.com/d).', '![x](https://attacker.example/x.png)', '<img src="https://attacker.example/y.png">'];
  const note = 'Shown as written, without formatting or links.';
  const plain = (await itemScene([retroItem({ writeUp: { plain: lines.join('\n') } })])).render();
  assertInOrder(flowOf(plain), [note, ...lines], 'the plain write-up follows its note, line by line');
  const noted = [...walk(plain)].map(([node]) => node).find((node) => node.kids.includes(note));
  assert.equal(called(noted, 'text_color').at(-1)?.[0], 'muted', 'the note is a muted line');
  assert.deepEqual(nodesOf(plain, 'markdown'), [], 'no Markdown view is drawn');
  assert.deepEqual(nodesOf(plain, 'image'), [], 'no image is drawn');
  assert.equal([...walk(plain)].filter(([node]) => node.linkClick !== null).length, 0, 'no node handles a link');
});

test('a weekly retro item offers one control per proposal a card can be made from and Close retro', async () => {
  const second = { ...RETRO_DRAFT, n: 2, title: 'A second card draft' };
  const made = { ...RETRO_DRAFT, n: 3, title: 'A card already made', card: { repository: 'example-owner/a', number: 71 } };
  const item = retroItem({ proposals: [RETRO_DRAFT, second, made] });
  const controls = ['Close retro', 'Make proposal 1 a card', 'Make proposal 2 a card'];
  const host = await itemScene([item]);
  const tree = host.render();
  assert.ok(strings(tree).includes('Weekly retro') && !strings(tree).includes('Suggested card'), 'the chip reads Weekly retro');
  assert.deepEqual(itemNames(tree, keyOf(60)), controls, 'one control per unmade proposal, and Close retro');
  assert.equal(labelOf(named(tree, 'Make proposal 2 a card')), 'Make proposal 2 a card: A second card draft');
  assert.ok(strings(tree).includes('Proposal 3 is now a card 71'), 'a made proposal shows its card');

  // A pick sends the key, version, action and number, keeps the item open and starts a refresh.
  const making = 'Proposal 2 is being made a card; the queue confirms on its next read';
  await host.click(named(tree, 'Make proposal 2 a card'));
  assert.deepEqual(ran(host)[0], queueCall('act', keyOf(60), 'pick', versionOf(60), '2'));
  assert.ok(ran(host).slice(1).some(({ args }) => args[1] === 'refresh'), 'a made card starts a refresh');
  const after = host.render();
  assert.deepEqual(itemNames(after, keyOf(60)), ['Close retro', 'Make proposal 1 a card'], 'the item stays open without the pressed control');
  assert.ok(strings(after).includes(making), 'the made proposal says the queue confirms it');
  await reload(host, [retroItem({ proposals: [RETRO_DRAFT, { ...second, card: { repository: 'example-owner/b', number: 9 } }, made] })]);
  const read = host.render();
  assert.ok(strings(read).includes('Proposal 2 is now b card 9') && !strings(read).includes(making), 'the next read names the card it became');
  assert.deepEqual(itemNames(read, keyOf(60)), ['Close retro', 'Make proposal 1 a card']);

  // A refusal leaves the item open with one line naming the control and the reason.
  const refused = await itemScene([item], { code: 1, stdout: '', stderr: 'the item changed\n' });
  await refused.click(named(refused.render(), 'Make proposal 1 a card'));
  assert.ok(strings(refused.render()).includes('Make proposal 1 a card failed: the item changed'), strings(refused.render()).join(' | '));
  assert.deepEqual(itemNames(refused.render(), keyOf(60)), controls, 'a refused pick keeps every control');

  const closing = await itemScene([item]);
  await closing.click(named(closing.render(), 'Close retro'));
  assert.deepEqual(ran(closing), [queueCall('act', keyOf(60), 'drop', versionOf(60))]);
  await openHandled(closing);
  assert.ok(strings(closing.render()).includes('Closed; the queue confirms on its next read'), 'a closed retro leaves its receipt');

  const empty = (await itemScene([retroItem({ reason: 'Nothing to report this week', proposals: [] })])).render();
  assert.deepEqual(itemNames(empty, keyOf(60)), ['Close retro'], 'a retro with no draft offers only Close retro');
  assert.ok(strings(empty).includes('No card can be made from this retro.') && !strings(empty).includes('Cards you can make'));
});

test('an answer draft is cleared when its question changes', async () => {
  const notice = 'This question changed; your draft was cleared.';
  const asked = (version, question) => queueItem('question', 6, { answerable: true, version, question });
  const host = await itemScene([asked(versionOf(6), 'Which colour?')]);
  const drawn = async () => host.render();
  const boxNow = async () => nodesOf(await drawn(), 'input')[0];

  host.type(await boxNow(), 'Blue.');
  await reload(host, [asked(versionOf(6), 'Which colour?')]);
  assert.equal((await boxNow()).state.value(), 'Blue.', 'a load of the same question keeps the draft');

  await reload(host, [asked(CHANGED, 'Which colour now?')]);
  assert.ok(strings(await drawn()).includes(notice), 'the changed question says its draft was cleared');
  assert.equal((await boxNow()).state.value(), '', 'the old draft is gone');
  host.type(await boxNow(), 'Green.');

  await reload(host, []);
  await reload(host, [asked(CHANGED, 'Which colour now?')]);
  assert.equal((await boxNow()).state.value(), '', 'a draft whose question left the cache is dropped');
  host.type(await boxNow(), 'Green.');
  await host.click(named(await drawn(), sendName(6)));
  assert.deepEqual(ran(host), [queueCall('act', keyOf(6), 'answer', CHANGED, 'Green.')], 'Send passes the version its draft is keyed by');
});

test('one key clears the digest', async () => {
  const host = await itemScene([queueItem('merge', 5), digestEntry]);
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  assert.equal(host.handles.length, 9, "init makes the view's handle, its Tab trap's two, the project filter's two and the four scrolling texts' own, and render makes none");
  assert.deepEqual(called(root, 'track_focus'), [[host.handles[0]]], 'the root that takes the key tracks that handle');

  await host.press('x');
  assert.deepEqual(ran(host), [], 'another key runs nothing');

  // An input that has emitted focus and not blur holds the keyboard, so c is typed text and clears nothing.
  const [box] = nodesOf(host.render(), 'input');
  host.emit(box, 'focus');
  await host.press('c');
  assert.deepEqual(ran(host), [], 'c runs nothing while an input holds the keyboard');
  host.emit(box, 'blur');
  await host.press('c');
  assert.deepEqual(ran(host), [queueCall('clear-digest')], 'c clears the digest again after blur');

  const bare = await itemScene([queueItem('merge', 5)]);
  await bare.press('c');
  assert.deepEqual(ran(bare), [], 'c runs nothing while the digest is empty');
});

// A receipt's Undo is named with the reference drawn beside it, its project first where one was read. Card #414, claim 9.3.
test("a handled item becomes a receipt whose Undo takes back the panel's own record and names a refusal", async () => {
  const parked = 'Put aside; the queue confirms on its next read';
  const record = { code: 0, stdout: '{"r":5}\n', stderr: '' };
  const moved = 'queue: x: card 5 moved since it was put aside: it is now in Ready';
  const noUndoCoordinator = 'No Undo: your coordinator may already have read this answer, so correct it in chat';
  const items = [queueItem('merge', 5), queueItem('merge', 6), queueItem('failure', 10),
    queueItem('question', 12, { answerable: true }), queueItem('merge', 7)];
  const results = [];
  const host = await itemScene(items, () => results.shift() ?? OK);

  // A written action leaves a receipt with Undo, which passes the queue's record back and reopens the card.
  results.push(record);
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  let tree = host.render();
  assert.deepEqual(ran(host), [queueCall('act', keyOf(5), 'park', versionOf(5))], 'the act starts no refresh');
  assert.ok(!hasCard(tree, 5), 'the handled item is no longer a card');
  await openHandled(host);
  tree = host.render();
  assert.ok(strings(tree).includes(parked) && strings(tree).includes('a card 5, a5'), `the receipt is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(undoOf(tree, 5), 'a written action has Undo');
  assert.equal(labelOf(undoOf(tree, 5)), 'Undo for a card 5', 'Undo is named for its card');

  results.push(OK);
  await host.click(undoOf(tree, 5));
  tree = host.render();
  assert.deepEqual(ran(host).at(-1), queueCall('undo', keyOf(5), 'park', '{"r":5}'), 'Undo passes the record the act returned');
  assert.ok(!strings(tree).includes(parked), 'the receipt is gone');
  await openWaiting(host);
  await selectCard(host, keyOf(5));
  buttonOf(host.render(), keyOf(5), 'Put aside');

  // A refusal keeps the receipt and Undo, and says why.
  results.push(record, { code: 1, stdout: '', stderr: `${moved}\n` });
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  await openHandled(host);
  await host.click(undoOf(host.render(), 5));
  tree = host.render();
  assert.ok(strings(tree).includes(parked), 'the receipt stays');
  assert.ok(strings(tree).includes(`Undo failed: ${moved}`), `the refusal is shown: ${strings(tree).join(' | ')}`);
  assert.ok(undoOf(tree, 5), 'Undo stays offered');
  await openWaiting(host);
  assert.ok(!hasCard(host.render(), 5), 'the item stays handled');

  // A write the queue returned no record for cannot be undone, and says why.
  results.push(OK);
  await selectCard(host, keyOf(7));
  await host.click(buttonOf(host.render(), keyOf(7), 'Put aside'));
  await openHandled(host);
  tree = host.render();
  assert.equal(undoOf(tree, 7), undefined, 'an act without a record has no Undo');
  assert.ok(strings(tree).includes("No Undo: a's queue reader predates it"), `the reason is shown: ${strings(tree).join(' | ')}`);

  // A sent merge answer is a written action too, with no Undo: its receipt says it went to the coordinator chat, and
  // the line saying why it has no Undo follows.
  await openWaiting(host);
  await selectCard(host, keyOf(6));
  host.type(boxOf(host.render(), 'Answer to card 6'), 'yes');
  await host.click(named(host.render(), sendName(6)));
  assert.ok(!hasCard(host.render(), 6), 'card 6: the answered item is no longer a card');
  await openHandled(host);
  tree = host.render();
  const lines = strings(tree);
  assert.ok(lines.includes(RELAYED) && lines.includes('a card 6, a6'), `card 6: the answer's receipt is drawn: ${lines.join(' | ')}`);
  assert.equal(lines[lines.indexOf(RELAYED) + 1], noUndoCoordinator, 'card 6: the no-Undo line follows the receipt line');
  assert.equal(undoOf(tree, 6), undefined, 'card 6: a sent answer has no Undo');
  // A question's receipt says it was recorded, and why it has no Undo.
  await openWaiting(host);
  await selectCard(host, keyOf(12));
  host.type(boxOf(host.render(), 'Answer to card 12'), 'Blue.');
  await host.click(named(host.render(), sendName(12)));
  await openHandled(host);
  tree = host.render();
  assert.deepEqual(ran(host).at(-1), queueCall('act', keyOf(12), 'answer', versionOf(12), 'Blue.'));
  const receipts = strings(tree);
  assert.deepEqual([RELAYED, RECORDED, noUndoCoordinator].map((line) => receipts.filter((found) => found === line).length), [1, 1, 2], 'the question adds its receipt and no-Undo lines');
  assert.equal(receipts[receipts.indexOf(RECORDED) + 1], noUndoCoordinator, 'the no-Undo line follows the question receipt line');
  assert.equal(undoOf(tree, 12), undefined, 'an answer has no Undo');

  // A local mark has Undo, which reopens the card and runs nothing.
  await openWaiting(host);
  await selectCard(host, keyOf(10));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  await openHandled(host);
  tree = host.render();
  assert.ok(strings(tree).includes('Dismissed'));
  const callsBefore = host.calls.length;
  assert.equal(labelOf(undoOf(tree, 10)), 'Undo for a card 10', 'Undo is named for its card');
  await host.click(undoOf(tree, 10));
  tree = host.render();
  assert.ok(!strings(tree).includes('Dismissed'), 'the receipt is gone');
  await openWaiting(host);
  await selectCard(host, keyOf(10));
  buttonOf(host.render(), keyOf(10), 'Dismiss');
  assert.equal(host.calls.length, callsBefore, 'Undo of a local mark runs nothing');

  // A load that still holds the item keeps its mark; one without its key and version drops the mark.
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  await reload(host, items);
  assert.ok(!hasCard(host.render(), 10), 'a load that still holds the item keeps its mark');
  await reload(host, [items[0], items[1], queueItem('failure', 10, { version: CHANGED })]);
  assert.ok(hasCard(host.render(), 10), 'the card at another version is an item');
  await reload(host, items);
  tree = host.render();
  assert.ok(hasCard(tree, 10) && !strings(tree).includes('Dismissed'), 'the dropped mark does not return with its old version');
  assert.ok(!hasCard(tree, 5) && !hasCard(tree, 6), 'the other marks are kept');
});

// The elapsed durations the Inbox (card #413), the Floor and the Board (card #415) draw need one redraw a minute, which
// reads nothing: card #858 keeps every view from reading on a timer.
const timersOf = (host) => host.timers.map(({ ms, cancelled }) => [ms, cancelled]);
const startedTimers = (view) => (view.minute ? [[60000, false]] : []);

async function redrawsEachMinute(host, name) {
  const started = [ran(host), [...host.runs]];
  const [timer] = host.timers;
  const redraws = () => {
    const before = host.notified;
    timer.handler(host.cx);
    return host.notified - before;
  };
  const shown = redraws();
  host.windowValue = { visible: false };
  const hidden = redraws();
  host.windowValue = null;
  assert.deepEqual([shown, hidden, redraws()], [1, 0, 0], `${name}: a tick redraws only while the window shows`);
  assert.deepEqual([ran(host), host.runs], started, `${name}: a tick runs no command and no read`);
  await host.panel.close();
  assert.equal(timer.cancelled, true, `closing ${name} cancels the timer`);
}

test("the Inbox, the Floor and the Board each start one minute timer, which redraws while the window shows, reads nothing and ends with the view, the Inbox starts one more, which looks for the companion's requests, and Decisions starts none", async () => {
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, view.props, { lifecycle: true });
    host.setCache(panelCache([queueItem('merge', 5)]));
    await host.started();
    assert.deepEqual(timersOf(host), startedTimers(view), `${view.name} starts ${view.minute ? 'one timer, of a minute' : 'no timer'}`);
    assert.equal(refreshesOf(host).length, 1, `${view.name} runs one refresh as it starts`);
    assert.ok(ran(host).every(({ args }) => args[1] !== 'report'), `${view.name} runs no report as it starts`);
    if (view.minute) await redrawsEachMinute(host, view.name);
  }
  const panel = await loadPanel(OK, {}, { lifecycle: true });
  panel.setCache(panelCache([queueItem('merge', 5)]));
  await panel.started();
  assert.deepEqual(timersOf(panel), [[60000, false], [1000, false]], "the panel starts two timers: its minute redraw, then its look for the companion's requests");
  assert.deepEqual([ran(panel), panel.runs], [[queueCall('menus', '[]')], []], 'the panel runs only its read of the waiting menus as it starts');
  await redrawsEachMinute(panel, 'the panel');
});

// new behaviour: Refresh is never off for a running read; a press while one runs queues one more in that view, which
// begins only once the running read ends, and the header says so at once; a view closed first starts no queued read.
// Expectations from card #327's narrowed criterion 1, "the Refresh button stays clickable while that view's read runs,
// and a press queues one follow-up read in that view however often it is pressed", and the plan's Design; the panel draws
// its own Refresh (card #413).
test('Refresh stays on during a read, shows it at once, and any number of presses queue exactly one more read in that view, which a view closed first never starts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  for (const view of LIFECYCLE_VIEWS) {
    let holding = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => (holding ? reads.exec(program, args) : OK), view.props, { lifecycle: true });
    host.setCache(readOfAge(1000));
    await host.started();
    const before = refreshesOf(host).length;
    const begun = () => refreshesOf(host).length - before;

    holding = true;
    const idle = host.notified;
    const presses = [host.click(refreshControl(host.render()))];
    assert.equal(readHeader(host.render()).off, false, `${view.name}: Refresh stays on while the read its press began runs`);
    assert.ok(host.notified > idle, `${view.name}: the press redraws the view at once`);
    assert.equal(readHeader(host.render()).before[0], 'Reading', `${view.name}: the header says Reading at once`);
    await reads.reached(1);

    const running = host.notified;
    presses.push(host.click(refreshControl(host.render())), host.click(refreshControl(host.render())));
    assert.ok(host.notified > running, `${view.name}: a press during the read redraws the view`);
    assert.equal(readHeader(host.render()).before[0], 'Reading, one more queued', `${view.name}: the header says one more read is queued`);
    assert.equal(begun(), 1, `${view.name}: presses during a read begin no read while it runs`);

    reads.release(1, readOfAge(0));
    await nextTurn();
    assert.equal(begun(), 2, `${view.name}: the queued read begins once the first ends`);
    await reads.reached(2);
    reads.release(2, readOfAge(0));
    await Promise.all(presses);
    assert.equal(begun(), 2, `${view.name}: three presses during one read queue exactly one more`);
    assert.equal(readHeader(host.render()).off, false, `${view.name}: Refresh is on once the reads end`);
    assert.deepEqual(timersOf(host), startedTimers(view), `${view.name}: Refresh adds no timer`);

    // A view closed while its read runs and one more is queued starts the queued read never.
    /** @type {PanelHost} */
    let closing;
    const closingReads = heldReads((cache) => closing.setCache(cache));
    let holdingClosing = false;
    closing = await loadPanel((program, args) => (holdingClosing ? closingReads.exec(program, args) : OK), view.props, { lifecycle: true });
    closing.setCache(readOfAge(1000));
    await closing.started();
    const opened = refreshesOf(closing).length;
    holdingClosing = true;
    const closingPresses = [closing.click(refreshControl(closing.render()))];
    await closingReads.reached(1);
    closingPresses.push(closing.click(refreshControl(closing.render())));
    await closing.panel.close();
    closingReads.release(1, readOfAge(0));
    await Promise.all(closingPresses);
    await nextTurn();
    assert.equal(refreshesOf(closing).length - opened, 1, `${view.name}: a view closed with one read queued runs one refresh in all`);
  }
  const panel = await loadPanel(OK, {}, { lifecycle: true });
  panel.setCache(panelCache([queueItem('merge', 5)]));
  await panel.started();
  assert.equal(buttonsIn(panel.render()).filter((button) => iconPaths(button).includes(REFRESH_ICON)).length, 1,
    'the panel draws one Refresh control');
});

// new behaviour: a view closed after its read ended, while it loads that read's result, starts no read it queued.
// Expectation from the plan's Design, "a closed view starts nothing further".
test('a view closed while its read\'s result loads never starts the read it queued', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merged = [{ sha: 'a'.repeat(40), at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  for (const view of LIFECYCLE_VIEWS) {
    let holding = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => (holding ? reads.exec(program, args) : OK), view.props, { lifecycle: true });
    host.setCache(readOfAge(1000));
    await host.started();
    holding = true;
    const presses = [host.click(refreshControl(host.render()))];
    await reads.reached(1);
    presses.push(host.click(refreshControl(host.render())));
    assert.equal(readHeader(host.render()).before[0], 'Reading, one more queued', `${view.name}: one more read is queued`);
    // The load of read 1's result waits at the cache gate, a thenable that records the load reached it.
    let gateReached = false;
    let openLoad = () => {};
    host.cacheGate = { then: (resolve) => { gateReached = true; openLoad = () => resolve(undefined); } };
    // Read 1 carries a merge, and saves one second after the opening cache, so a Board would read its report once the
    // result loads.
    reads.release(1, readOfAge(0, {
      refreshedAt: new Date(Date.now() + 1000).toISOString(),
      boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })], merged })],
    }));
    for (let turns = 0; !gateReached; turns += 1) {
      assert.ok(turns < 100, `${view.name}: read 1's result was never loaded`);
      await nextTurn();
    }
    await host.panel.close();
    const closed = ran(host);
    host.cacheGate = null;
    openLoad();
    await Promise.all(presses);
    await nextTurn();
    assert.deepEqual(ran(host), closed, `${view.name}: the view closed during the load runs nothing more, its queued read and any merge report included`);
  }
});

test('a view shows when it read as a clock time, with the date when that was not today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const read = (at) => ({ ...panelCache([queueItem('merge', 5)]), refreshedAt: new Date(at).toISOString() });
  // The lines of text a tree draws, each with its spans joined.
  const lines = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((kid) => typeof kid === 'string'));
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, view.props);
    host.settingsValue = { font_family: 'Fira Code' };
    host.setCache(read(new Date(2026, 10, 19, 14, 2).getTime()));
    await host.panel.load();
    const today = lines(host.render()).find((node) => flatText(node) === 'Read at 14:02');
    assert.ok(today, `${view.name}: a read today shows its clock time: ${strings(host.render()).join(' | ')}`);
    // new behaviour: the clock time is its own span, set in the monospace face Herdr names.
    const clockSpan = [...walk(today)].map(([node]) => node).filter((node) => node.kids.length === 1 && node.kids[0] === '14:02');
    assert.equal(clockSpan.length, 1, `${view.name}: the clock time is its own span`);
    assert.deepEqual(called(clockSpan[0], 'font_family').at(-1), ['Fira Code'], `${view.name}: the clock time is set in the monospace face`);
    host.setCache(read(new Date(2026, 10, 18, 14, 2).getTime()));
    await host.panel.load();
    assert.ok(lines(host.render()).some((node) => flatText(node) === 'Read 18 Nov, 14:02'), `${view.name}: an earlier day's read shows its date and time`);
  }
});

// The icons of the Decisions, Floor, Board and Settings buttons, in their order, from the plan's Visual direction.
const VIEW_ICONS = ['mods/fabraik-queue/inbox.svg', 'mods/workspace-chrome/layers.svg', 'mods/workspace-chrome/panel-left.svg',
  'mods/workspace-chrome/settings.svg'];

// new behaviour
test("every view's header carries the Decisions, Floor and Board tabs, the current one marked, and a tab opens its view in the one overlay", async () => {
  const items = [inRepository('acme/api', 'merge', 1), inRepository('other/web', 'merge', 2)];
  const boards = [floorBoard('other/web'), floorBoard('acme/api')];
  const cache = { ...panelCache(items), boards };
  const scenes = [
    { name: 'Decisions', current: 'Decisions', props: { view: 'decisions' }, board: '/repos/acme/api' },
    { name: 'the Floor', current: 'Floor', props: { view: 'floor' }, board: '/repos/other/web' },
    { name: 'the Board', current: 'Board', props: { view: 'board', repository: '/repos/acme/api' }, board: '/repos/acme/api' },
    { name: 'Settings', current: 'Settings', props: { view: 'settings' }, board: '/repos/other/web' },
  ];
  for (const scene of scenes) {
    const host = await loadPanel(OK, scene.props);
    host.setCache(cache);
    await host.panel.load();
    const tabs = tabsOf(host.render());
    // new behaviour: each view button draws its view's icon.
    assert.deepEqual(tabs.map(iconPaths), VIEW_ICONS.map((icon) => [icon]), `${scene.name}: each view button draws its view's icon`);
    for (const [index, name] of VIEW_TABS.entries()) {
      if (name === scene.current) {
        assert.equal(tabs[index].click, null, `${scene.name}: the current tab, ${name}, takes no press`);
        assert.ok(labelOf(tabs[index])?.endsWith('current view'), `${scene.name}: the current tab is marked: ${labelOf(tabs[index])}`);
        continue;
      }
      host.overlays.length = 0;
      await host.click(tabsOf(host.render())[index]);
      const expected = name === 'Board' ? viewSpec('board', scene.board) : viewSpec(name.toLowerCase(), undefined);
      assert.deepEqual(host.overlays, [expected], `${scene.name}: the ${name} tab opens ${name} in the one keyed overlay`);
    }
    assert.deepEqual(host.runs.filter(([run]) => SPACE_COMMANDS.includes(run)), [], `${scene.name}: a tab makes no space or tab`);
  }

  // A fixture with no read has no project for the Board to open, so its Board tab is off while the others stay on.
  const unread = await loadPanel(OK, { view: 'decisions' });
  unread.setCache(null);
  await unread.panel.load();
  const [decisions, floor, board] = tabsOf(unread.render());
  assert.ok(isDisabled(board), 'the Board tab is off while no project has been read');
  assert.ok(!isDisabled(floor), 'the Floor tab stays on');
  assert.equal(decisions.click, null, 'the current tab takes no press');
  await unread.click(board);
  assert.deepEqual(unread.overlays, [], 'a press on the off Board tab opens nothing');
});

// new behaviour
test("a view's Close is the x icon labelled Close overlay, with the tooltip Close (Esc)", async () => {
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
    host.setCache(panelCache([queueItem('merge', 5)]));
    await host.panel.load();
    const tree = host.render();
    const close = buttonsIn(tree).filter((button) => labelOf(button) === 'Close overlay');
    assert.equal(close.length, 1, `${view.name}: one control is labelled Close overlay`);
    assert.deepEqual([...walk(close[0])].map(([node]) => node).filter((node) => node.kind === 'svg').map((node) => node.path),
      ['mods/workspace-chrome/x.svg'], `${view.name}: Close is the x icon`);
    assert.equal(nameOf(close[0]), 'Esc', `${view.name}: Close draws Esc and no word`);
    assert.equal(tooltipOf(close[0]), 'Close (Esc)', `${view.name}: Close carries the tooltip Close (Esc)`);
  }
});

const ROUTE_ACTIONS = ['answer', 'drop', 'keep', 'park', 'pick'];

// The Decisions detail pane, which draws the selected card whole.
const paneOf = (tree) => nodeWithId(tree, 'fabraik-queue-list');

// Scope: items that are not `menu` items. A waiting menu offers its job's own choices, an approving one such as Yes, deliver
// included, and its press runs `answer-menu`, which is no queue command of this test's list; the waiting-menu test below pins it.
test('no control approves, pushes, merges or marks ready: every press runs a panel command, and only typed words answer', async () => {
  const merge = ['Put aside', 'Send'];
  const kinds = [
    { why: 'a complete merge', item: queueItem('merge', 5), controls: merge },
    { why: 'a merge missing its proof', item: queueItem('merge', 5, { decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), controls: ['Put aside'] },
    { why: 'an answerable question', item: queueItem('question', 6, { answerable: true }), controls: ['Send'] },
    { why: 'a question waiting on another computer', item: queueItem('question', 7), controls: [] },
    { why: 'a suggested card with a scope', item: queueItem('suggested', 8, { scope: 'Build the thing.' }), controls: ['Accept card', 'Reject'] },
    { why: 'a suggested card without a scope', item: queueItem('suggested', 9), controls: ['Reject'] },
    { why: 'a weekly retro', item: retroItem(), controls: ['Close retro', 'Make proposal 1 a card'] },
    { why: 'a failure without a log', item: queueItem('failure', 13), controls: ['Dismiss'] },
    { why: 'a usage-limit stop', item: queueItem('usage-limit', 11), controls: [] },
    { why: 'a marked In review merge', item: queueItem('merge', 5, { ...DELIVER_VERSION, column: 'In review' }), boards: releaseCache([]).boards,
      controls: ['Approve & release Show me first', 'Put aside', 'Request changes'] },
  ];
  // The owner's words, typed into each box so a send has words to carry; they stay free of the names scanned below.
  const TYPED = 'Make the title shorter';
  const hosts = [];
  // A fresh scene of the item and a digest line, as the owner meets its controls: the Decisions card as drawn, each box
  // typed into.
  const reach = async (props, item, boards) => {
    const host = await loadPanel(OK, props);
    hosts.push(host);
    host.setCache({ ...panelCache([item, digestEntry]), ...(boards && { boards }) });
    await host.panel.load();
    for (const box of nodesOf(host.render(), 'input')) host.type(box, TYPED);
    return host;
  };
  for (const [view, props] of [['the Decisions view', DECISIONS]]) {
    const before = hosts.length;
    for (const { why, item, controls, boards } of kinds) {
      const tree = (await reach(props, item, boards)).render();
      assert.deepEqual(itemButtons(tree, item.key).map(controlName).sort(), controls, `${why}: ${view} draws the panel's controls`);
      // Every drawn button is pressed, each in a fresh scene, then the Undo the press left, if any.
      for (const { elementId } of buttonsIn(tree)) {
        const host = await reach(props, item, boards);
        const button = buttonsIn(host.render()).find((found) => found.elementId === elementId);
        assert.ok(button, `${why}: ${view} draws ${elementId} again`);
        await host.click(button);
        const undo = buttonsIn(host.render()).find((found) => nameOf(found) === 'Undo');
        if (undo) await host.click(undo);
      }
      // Enter in every drawn box is a press too, each in a fresh scene.
      for (const index of nodesOf(tree, 'input').keys()) {
        const host = await reach(props, item, boards);
        await host.task(() => host.emit(nodesOf(host.render(), 'input')[index], 'submit'));
      }
    }
    // The positive control: the presses reached every command and answer the view offers.
    const executed = hosts.slice(before).flatMap((host) => host.calls.map(([, args]) => args));
    assert.deepEqual([...new Set(executed.filter((args) => args[1] === 'act').map((args) => args[3]))].sort(), ROUTE_ACTIONS, `${view}: its presses reached each answer`);
    assert.ok(executed.some((args) => args[1] === 'clear-digest'), `${view}: its presses reached Clear`);
    assert.ok(executed.some((args) => args[3] === 'answer' && args[5] === TYPED), `${view}: an answer carried the typed words`);
    assert.deepEqual(executed.filter((args) => args[1] === 'show-first'),
      [queueCall('show-first', keyOf(5), 'off', NO_TERMINALS, DELIVER_VERSION.head, DELIVER_VERSION.identity).args], `${view}: its one release names the drawn version`);
  }

  for (const host of hosts) {
    for (const [program, args] of host.calls) {
      assert.equal(program, 'node', 'every command is node');
      assert.equal(args[0], `${HOME}/mods/fabraik-queue/queue.mjs`, 'every command runs queue.mjs');
      assert.ok(QUEUE_COMMANDS.includes(args[1]), `queue.mjs ${args[1]} is a panel command`);
      if (args[1] === 'act') assert.ok(ROUTE_ACTIONS.includes(args[3]), `act ${args[3]} is an action ROUTES answers`);
      // The reply of an answer is the owner's words, not a name of the panel's.
      const reply = args[1] === 'act' && args[3] === 'answer' ? 5 : -1;
      args.forEach((arg, index) => {
        if (index === reply) assert.equal(arg, TYPED, 'the reply is the typed words');
        else assert.doesNotMatch(arg, /merge|push|ready|approve/i, `no argument names a merge, push, ready or approval: ${arg}`);
      });
    }
    for (const [name] of host.runs) assert.ok(!SPACE_COMMANDS.includes(name), `a press runs no Herdr ${name}`);
  }
});

// Scope: merge items, and so items that are not `menu` items. A deliver `menu` item draws a Yes, deliver button for the version its job asked about, as
// the waiting-menu test below pins; a merge item itself still offers no Yes.
test('every waiting merge offers one answer box with a send control and no Yes button in the Decisions view', async () => {
  const reason = 'check; beyond-card';
  const merges = [
    // A cache an older collector wrote may still mark a merge Yes open; no button comes of it.
    { why: 'a merge an older collector marked Yes open', item: queueItem('merge', 8, { yes: 'open' }), who: CARRY_LINE },
    { why: 'a merge holding reasons', item: queueItem('merge', 5, { reason }), reason, who: CARRY_LINE },
    { why: 'a merge holding none', item: queueItem('merge', 6), who: CARRY_LINE },
    { why: 'a merge missing its proof', item: queueItem('merge', 7, { decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), nothing: UNREAD_VERSION_LINE },
  ];
  const noYesButton = (tree) => buttonsIn(tree).every((button) => nameOf(button) !== 'Yes' && !labelOf(button)?.startsWith('Yes to card'));

  for (const { why, item, reason: held, who, nothing } of merges) {
    const decisions = await decisionsScene(panelCache([item]));
    for (const [view, host, tree, names] of [
      ['the Decisions view', decisions, decisions.render(), (found) => itemButtons(found, item.key).map((button) => labelOf(button) ?? nameOf(button)).sort()],
    ]) {
      assert.ok(noYesButton(tree), `${why}, ${view}: no Yes button`);
      assert.ok(!strings(tree).some((line) => line.startsWith('Yes approves') || line.startsWith('Your yes and any change')), `${why}, ${view}: no line promises a press approves`);
      if (held !== undefined) {
        assert.ok(strings(tree).includes(held), `${why}, ${view}: the reasons are drawn`);
      }
      if (nothing !== undefined) {
        assert.deepEqual(names(tree), ['Put aside'], `${why}, ${view}: only Put aside`);
        assert.deepEqual(nodesOf(tree, 'input'), [], `${why}, ${view}: no box`);
        assert.ok(strings(tree).includes(nothing), `${why}, ${view}: it says to answer in the coordinator chat`);
        continue;
      }
      assert.deepEqual(names(tree), ['Put aside', sendName(item.card)], `${why}, ${view}: one send control beside Put aside`);
      assert.deepEqual(nodesOf(tree, 'input').map((box) => box.state.placeholder), [MERGE_PLACEHOLDER], `${why}, ${view}: one answer box`);
      assert.ok(strings(tree).includes(who), `${why}, ${view}: the line says the coordinator chat carries the answer`);
      assert.deepEqual([nameOf(named(tree, sendName(item.card))), iconPaths(named(tree, sendName(item.card)))], ['Send', []], `${why}, ${view}: the send control is the word Send`);
      assert.ok(isDisabled(named(tree, sendName(item.card))), `${why}, ${view}: the send control is off while the box is empty`);
      host.type(nodesOf(tree, 'input')[0], 'yes');
      await host.task(() => host.emit(nodesOf(host.render(), 'input')[0], 'submit'));
      assert.deepEqual(ran(host), [queueCall('act', item.key, 'answer', item.version, 'yes')], `${why}, ${view}: Enter sends the answer`);
      await openHandled(host);
      const receipt = strings(host.render());
      await openWaiting(host);
      assert.ok(receipt.includes(RELAYED) && !receipt.includes(who) && !strings(host.render()).includes(who), `${why}, ${view}: the receipt says the answer went to the coordinator chat`);
    }
  }
});

test('a waiting menu shows each choice as a button beside its answer box, and a multi-question ask sends one question-keyed answer', async () => {
  const askId = (n) => n.toString(16).padStart(32, '0');
  const deliverQuestion = {
    question: 'Deliver card 5 now?', header: 'Deliver', multiSelect: false,
    options: [{ label: 'Yes, deliver', description: 'Merge it' }, { label: 'No, put aside', description: 'Hold it' }],
  };
  const colour = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
  const letters = { question: 'Which letters go in?', header: 'Letters', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] };
  // Shaped as queue.mjs lists a hook's ask: the card is the string the job's mark holds, beside its repository.
  const menu = (n, card, terminalName, questions) => ({
    category: 'menu', key: `menu:${terminalName}/${askId(n)}`, terminal: terminalName, askId: askId(n), card: String(card), repository: '/repos/a',
    kind: 'question', toolName: 'AskUserQuestion', askedAt: 1_795_000_000_000, questions, answerable: true,
  });
  // The job asked about the version its merge shows, which is what draws Yes, deliver and the answer box.
  const deliver = { ...menu(1, 5, 't1', [deliverQuestion]), version: DELIVER_VERSION };
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const several = menu(2, 6, 't2', [colour, letters]);
  const answerCalls = (host) => ran(host).filter(({ args }) => args[1] === 'answer-menu');
  const record = (id, answers) => ({ format: 1, askId: id, by: 'panel', answers });
  const solid = (button) => called(button, 'bg').some(([role]) => role === 'solid');

  // A deliver item: its chip, the decision card of its merge, each choice a button with the approving one solid, one answer box.
  const host = await itemScene([merge, deliver]);
  await selectCard(host, deliver.key);
  const tree = host.render();
  const choices = itemButtons(tree, deliver.key);
  assert.deepEqual(choices.map(controlName).sort(), ['No, put aside', 'Send', 'Yes, deliver']);
  assert.deepEqual(choices.map(labelOf).filter((label) => label?.endsWith('for card 5')).sort(), ['No, put aside for card 5', sendName(5), 'Yes, deliver for card 5']);
  assert.ok(solid(named(tree, 'Yes, deliver for card 5')), 'the approving choice is the one solid button');
  assert.ok(!solid(named(tree, 'No, put aside for card 5')), 'the other choice is outlined');
  assert.deepEqual(nodesOf(tree, 'input').map((box) => box.state.placeholder), ['Or type your own answer'], 'one answer box beside the buttons');
  assert.ok(textOf(tree).includes('Ship it.'), 'the item shows the merge its card holds, decision card included');

  // Put aside on a deliver item sends the declining choice, which is what deletes the job's note; it never just hides the item.
  await host.click(named(tree, 'No, put aside for card 5'));
  assert.deepEqual(answerCalls(host), [queueCall('answer-menu', 't1', askId(1), '--answer', JSON.stringify(record(askId(1), { [deliverQuestion.question]: { choices: ['No, put aside'] } })))]);
  await openHandled(host);
  assert.ok(strings(host.render()).includes('Sent; waiting for the job to take it'), 'a sent answer says it waits for the job');

  // Typed words are the answer, as a text beside no choice.
  const typed = await itemScene([merge, deliver]);
  await selectCard(typed, deliver.key);
  typed.type(nodesOf(typed.render(), 'input')[0], 'not yet');
  await typed.click(named(typed.render(), sendName(5)));
  assert.deepEqual(answerCalls(typed).map(({ args }) => JSON.parse(args[5])), [record(askId(1), { [deliverQuestion.question]: { text: 'not yet' } })]);

  // Two questions, the second multi-select: toggles and a box for each, one Send answers, off until every question is answered.
  const group = await itemScene([several]);
  let shown = group.render();
  assert.deepEqual(nodesOf(shown, 'toggle').map(labelOf), ['Red', 'Blue', 'A', 'B', 'C'].map((label) => `${label} for card 6`));
  assert.deepEqual(nodesOf(shown, 'input').map(labelOf), ['Other answer to Colour', 'Other answer to Letters']);
  assert.deepEqual(nodesOf(shown, 'input').map((box) => box.state.placeholder), ['Or type your own answer', 'Or type your own answer']);
  assert.ok(isDisabled(named(shown, 'Send answers')), 'Send answers is off while no question is answered');
  const toggle = (label) => nodesOf(group.render(), 'toggle').find((found) => labelOf(found) === `${label} for card 6`);
  const press = (label, on) => group.task((cx) => called(toggle(label), 'on_change').at(-1)[0](on, cx));
  await press('Blue', true);
  await press('A', true);
  await press('C', true);
  shown = group.render();
  assert.ok(called(toggle('Blue'), 'pressed').at(-1)[0] && !called(toggle('Red'), 'pressed').at(-1)[0], 'a picked choice reads as pressed');
  assert.ok(!isDisabled(named(shown, 'Send answers')), 'Send answers is on once every question has a choice');
  group.type(nodesOf(shown, 'input')[1], 'also D');
  await group.click(named(group.render(), 'Send answers'));
  const sent = answerCalls(group);
  assert.equal(sent.length, 1, 'one send for both questions');
  assert.deepEqual(sent[0].args.slice(0, 5), [`${HOME}/mods/fabraik-queue/queue.mjs`, 'answer-menu', 't2', askId(2), '--answer']);
  assert.deepEqual(JSON.parse(sent[0].args[5]), record(askId(2), { [colour.question]: { choices: ['Blue'] }, [letters.question]: { choices: ['A', 'C'], text: 'also D' } }),
    'one answer covers every question, each keyed by its text');
  assert.ok(ran(group).every(({ program, args }) => program === 'node' && args[0] === `${HOME}/mods/fabraik-queue/queue.mjs`), 'only queue.mjs runs');
});

test('a Decisions card shows when its agent asked it, as a clock time, with the date when that was not today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const today = waitingMenu(1, { askedAt: new Date(2026, 10, 19, 14, 2).getTime() });
  const earlier = waitingMenu(2, { askedAt: new Date(2026, 10, 18, 14, 2).getTime() });
  const tree = (await decisionsScene(panelCache([today, earlier]))).render();
  const drawn = strings(tree);
  // The wait time is on each card's rail row, its clock time a monospace span.
  const todays = flatText(railRowOf(tree, today.key));
  const earliers = flatText(railRowOf(tree, earlier.key));
  assert.ok(drawn.includes('card 5'), `a waiting menu draws its card: ${drawn.join(' | ')}`);
  assert.ok(todays.includes('Waiting since 14:02'), `a menu asked today shows its clock time: ${todays}`);
  assert.ok(!todays.includes('Waiting since 18 Nov, 14:02'), `a menu asked today shows no date: ${todays}`);
  assert.ok(earliers.includes('Waiting since 18 Nov, 14:02'), `a menu asked on another day shows its date and time: ${earliers}`);
  assert.ok(!earliers.includes('Waiting since 14:02'), `a menu asked on another day shows its date: ${earliers}`);

  // card #414, slice 6 repair, T6 (existing behaviour): the open card's heading gives the date too.
  const open = await decisionsScene(panelCache([today, earlier]));
  for (const [menu, line] of /** @type {[typeof today, string][]} */ ([[today, 'Waiting since 14:02'], [earlier, 'Waiting since 18 Nov, 14:02']])) {
    await selectCard(open, menu.key);
    // Card #414, slice 7: the rail's words, the clock time a monospace span of its own.
    const heading = flatText(paneOf(open.render()));
    assert.ok(heading.includes(line), `the open card's heading reads ${line}: ${heading}`);
  }
});

// existing behaviour (card #414): the Inbox's card gives the same clock time, with the date when the ask was not today.
test('the Inbox shows when an agent asked, as a clock time, with the date when that was not today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const today = waitingMenu(1, { askedAt: new Date(2026, 10, 19, 14, 2).getTime() });
  const earlier = waitingMenu(2, { askedAt: new Date(2026, 10, 18, 14, 2).getTime() });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2)], printed: () => ({ items: [today, earlier], problems: [] }) });
  const tree = host.render();
  const waitedOf = (ask) => strings(cardOf(tree, ask.key)).find((line) => line.startsWith('waiting since'));
  assert.equal(waitedOf(today), 'waiting since 14:02', 'a menu asked today shows its clock time');
  assert.equal(waitedOf(earlier), 'waiting since 18 Nov, 14:02', 'a menu asked on another day shows its date and time');
});

test('a Decisions card that no agent ask times says its wait time is not recorded', async () => {
  const items = [queueItem('merge', 5), queueItem('question', 6), queueItem('usage-limit', 11), queueItem('suggested', 8), queueItem('failure', 10)];
  // Each card in turn, as the detail pane draws it once selected.
  const host = await decisionsScene(panelCache(items));
  const drawn = [];
  for (const item of items) {
    await selectCard(host, item.key);
    drawn.push(...strings(paneOf(host.render())));
  }
  assert.equal(drawn.filter((line) => line === 'Wait time not recorded').length, 5, `each of the five cards says so: ${drawn.join(' | ')}`);
  assert.ok(!drawn.some((line) => /waiting since/i.test(line)), 'no card claims a time it does not have');
});

test('a waiting menu whose ask time is not a past time says its wait time is unreadable and still draws its card', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const asked = ['abc', null, undefined, Date.now() + 60000, -1e20];
  const menus = asked.map((askedAt, i) => waitingMenu(i + 1, { askedAt }));
  // Each menu in turn, as the detail pane draws it once selected.
  const host = await decisionsScene(panelCache(menus));
  const drawn = [];
  for (const menu of menus) {
    await selectCard(host, menu.key);
    drawn.push(...strings(paneOf(host.render())));
  }
  assert.equal(drawn.filter((line) => line === 'Wait time unreadable').length, 5, `each menu says its wait time is unreadable: ${drawn.join(' | ')}`);
  assert.equal(drawn.filter((line) => line === 'Deliver').length, 5, `each menu still draws its title: ${drawn.join(' | ')}`);
  assert.ok(!drawn.some((line) => line.includes('cannot be read')), 'nothing is drawn as a problem line');
});

test("a deliver menu shows the decision card of the merge of its own repository and numeric card, or says why it shows none", async () => {
  const mergeA = queueItem('merge', 5, { decisionCard: 'Ship card 5 of a.' });
  const mergeB = inRepository('b', 'merge', 5, { decisionCard: 'Ship card 5 of b.', changed: 'Ship card 5 of b.', rest: '' });
  const menuB = waitingMenu(1, { repository: '/repos/b' });

  // The merge of the menu's own repository and numeric card, never one of another repository with the same number.
  const host = await itemScene([mergeA, mergeB, menuB]);
  await selectCard(host, menuB.key);
  assert.deepEqual(decisionCards(cardOf(host.render(), menuB.key)), ['Ship card 5 of b.'], 'the deliver menu shows its own merge');
  const elsewhere = await itemScene([mergeA, menuB]);
  await selectCard(elsewhere, menuB.key);
  const alone = cardOf(elsewhere.render(), menuB.key);
  assert.deepEqual(decisionCards(alone), [], 'a merge of another repository with the same card is never shown');

  // An ask whose repository was not read shows no decision card and says why.
  const UNREAD = 'fatal: not a repository';
  const unreadMenu = waitingMenu(2, { repository: undefined, repositoryUnread: UNREAD });
  const unplaced = await itemScene([mergeA, unreadMenu]);
  await selectCard(unplaced, unreadMenu.key);
  const blind = cardOf(unplaced.render(), unreadMenu.key);
  assert.deepEqual(decisionCards(blind), [], 'an ask without its repository shows no decision card');
  assert.ok(textOf(blind).includes(UNREAD), `it says why no decision card is shown: ${strings(blind).join(' | ')}`);
});

test('a merge whose repository and card have a waiting menu draws no answer box and no Put aside, so the menu is the one place to answer', async () => {
  const mergeA = queueItem('merge', 5);
  const mergeB = inRepository('b', 'merge', 5);
  const menuB = waitingMenu(1, { repository: '/repos/b' });
  const decisions = (await decisionsScene(panelCache([mergeA, mergeB, menuB]))).render();
  assert.deepEqual(itemButtons(decisions, mergeB.key), [], 'the Decisions view draws no control for the merge of the waiting menu');
  assert.deepEqual(itemButtons(decisions, mergeA.key).map(controlName).sort(), ['Put aside', 'Send'], 'the other merge keeps its controls there');
});

// new behaviour (card #414, claim 7.1): an In review merge waits on Show me first, so with no waiting menu it offers its
// release and Put aside and no answer box; where the job's Codex marker question waits, that question stands in its place.
test('an In review merge with no waiting menu offers its release and Put aside and draws no answer box, and one whose Codex marker question waits draws that question in its place', async () => {
  const SHOW_FIRST_AT_BOARD = 'Turn Show me first off on the Board to let its job finish its merge.';
  const MERGE_AT_MENU = 'Answer this card at its waiting menu, where the job waits for your answer';
  const MARKER = { id: 'marker', question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
    options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
  const NO_PROOF = 'Release needs the saved proof of this version: screenshot unreadable';
  const inReview = (fields) => queueItem('merge', 5, { ...DELIVER_VERSION, column: 'In review', ...fields });
  const rows = [
    { why: 'a complete In review merge, no menu', merge: inReview(), beside: [], lines: [], mergeRow: true, question: false,
      controls: ['Approve & release Show me first', 'Put aside'] },
    { why: 'a missing In review merge, no menu', merge: inReview({ head: undefined, identity: undefined, decisionCard: undefined,
      missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }),
      beside: [], lines: [NO_PROOF], mergeRow: true, question: false, controls: ['Put aside'] },
    { why: 'a complete In review merge whose Codex marker question waits', merge: inReview(),
      beside: [waitingMenu(1, { toolName: 'request_user_input', role: 'job', questions: [MARKER] })], lines: [], mergeRow: false, question: true, controls: [] },
  ];
  const observed = [];
  for (const { why, merge, beside } of rows) {
    const tree = (await decisionsScene(releaseCache([merge, ...beside]))).render();
    // The controls he can press: Request changes is drawn off while no question waits.
    const controls = itemButtons(tree, merge.key).filter((button) => !isDisabled(button)).map(controlName).sort();
    observed.push({ why, mergeRow: railRowOf(tree, merge.key) !== undefined, question: strings(tree).includes(MARKER.question), controls, answerBoxes: nodesOf(tree, 'input').filter((box) => labelOf(box) === 'Answer to card 5').length,
      lines: [SHOW_FIRST_AT_BOARD, MERGE_AT_MENU, NO_PROOF].filter((line) => flatText(tree).includes(line)) });
  }
  assert.deepEqual(observed, rows.map(({ why, lines, mergeRow, question, controls }) => ({ why, mergeRow, question, controls, answerBoxes: 0, lines })));
});

test('the Decisions view counts and lists waiting menus', async () => {
  const menu = waitingMenu(3, { card: '9' });
  const decisions = (await decisionsScene(panelCache([menu, queueItem('failure', 10)]))).render();
  const lines = strings(decisions);
  assert.equal(topCounts(decisions)[0]?.text, '2 waiting', `the top bar counts the menu: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => line.startsWith('Nothing') && line.includes('waiting on you')), 'the Decisions view does not say nothing waits');
  assert.ok(itemButtons(decisions, menu.key).some((button) => labelOf(button) === 'No, put aside for card 9'), 'the Decisions view lists the menu, answerable');

  // A board entry the view cannot read stops nothing from drawing.
  for (const [why, boards] of [['a null and a string entry', [null, 'not an entry']], ['boards absent', undefined], ['boards null', null],
    ['boards an object', { one: 1 }], ['boards text', 'boards']]) {
    const tree = (await decisionsScene({ ...panelCache([menu, queueItem('failure', 10)]), boards })).render();
    assert.ok(!strings(tree).some((line) => line.startsWith('Queue cache unreadable')), `${why}: the view draws: ${strings(tree).join(' | ')}`);
    assert.ok(itemButtons(tree, menu.key).some((button) => labelOf(button) === 'No, put aside for card 9'), `${why}: the menu is still listed, answerable`);
  }
});

const FORM_MENUS = [
  { item: waitingMenu(4, { card: '6', questions: [SINGLE_QUESTION, MULTI_QUESTION] }), card: 6, multiple: 1 },
  { item: waitingMenu(5, { card: '7', questions: [SINGLE_QUESTION] }), card: 7, multiple: 0 },
  { item: waitingMenu(6, { card: '8', questions: [MULTI_QUESTION] }), card: 8, multiple: 1 },
  { item: waitingMenu(1, { version: DELIVER_VERSION }), card: 5, multiple: 0, beside: [queueItem('merge', 5, { ...DELIVER_VERSION })] },
];

test('a multi-select question says in words that more than one choice may be picked', async () => {
  for (const { item, card, multiple, beside = [] } of FORM_MENUS) {
    const lines = strings(cardOf((await selectedScene([...beside, item], item.key)).render(), item.key));
    assert.equal(lines.filter((line) => /more than one/i.test(line)).length, multiple, `card ${card}: one line for each multi-select question: ${lines.join(' | ')}`);
  }
});

test('every answer box of a waiting menu shows its name as a visible label', async () => {
  for (const { item, card, beside = [] } of FORM_MENUS) {
    const tree = cardOf((await selectedScene([...beside, item], item.key)).render(), item.key);
    const lines = strings(tree);
    const boxes = nodesOf(tree, 'input');
    assert.ok(boxes.length > 0, `card ${card} draws an answer box`);
    for (const box of boxes) assert.ok(lines.includes(labelOf(box)), `card ${card}: the box named ${labelOf(box)} shows that name: ${lines.join(' | ')}`);
  }
});

test('a permission menu offers Allow once only where the panel shows its call whole, and says so where it does not', async () => {
  const permission = (n, fields) => waitingMenu(n, { card: '7', kind: 'permission', questions: undefined, ...fields });
  const shown = permission(7, { toolName: 'Bash', input: 'npm test', whole: true });
  const notWhole = [
    { why: 'a Write call', item: permission(8, { toolName: 'Write', input: '/jobs/job-857/notes.txt', whole: false }) },
    { why: 'a command that looks like it holds a credential', item: permission(9, { input: 'Not shown here: it looks like it holds a credential', toolName: 'Bash', whole: false }) },
    { why: 'an ask that records no whole flag', item: permission(10, { toolName: 'Bash', input: 'npm test', whole: undefined }) },
  ];
  const choices = (tree, item) => itemButtons(tree, item.key).map(controlName).filter((name) => name !== 'Send').sort();
  const wholeLines = (tree) => strings(tree).filter((line) => /\bwhole\b/i.test(line));

  const open = cardOf((await selectedScene([shown], shown.key)).render(), shown.key);
  assert.deepEqual(choices(open, shown), ['Allow once', 'Deny'], 'a call shown whole offers Allow once');
  assert.deepEqual(wholeLines(open), [], 'a call shown whole needs no line about it');
  for (const { why, item } of notWhole) {
    const tree = cardOf((await selectedScene([item], item.key)).render(), item.key);
    assert.deepEqual(choices(tree, item), ['Deny'], `${why}: Deny and no Allow once`);
    assert.equal(wholeLines(tree).length, 1, `${why}: one line says the call is not shown whole: ${strings(tree).join(' | ')}`);
  }
});

const SHIP_QUESTION = { question: 'Ship it?', header: 'Ship it', multiSelect: false, options: [{ label: 'No, put aside' }, { label: 'Fix the title first' }, { label: 'Yes, deliver' }] };

// A deliver menu's Yes merges the version the owner sees, so it is drawn only where the version the job asked about, its
// head and identity, is the version of the merge whose decision card the menu shows. Anywhere else a menu with one
// question offers its other choices and says why, and a menu with several questions has no answer control. The expected
// controls and lines are the approved plan's version repair.
test('a deliver menu offers Yes, deliver only where the version its job asked about is the version of the decision card it shows', async () => {
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const choices = (tree, item) => itemButtons(tree, item.key).map(controlName).sort();
  const versionLines = (tree) => strings(tree).filter((line) => /\bversion\b/i.test(line));

  const matching = waitingMenu(1, { version: DELIVER_VERSION });
  const open = cardOf((await selectedScene([merge, matching], matching.key)).render(), matching.key);
  assert.deepEqual(choices(open, matching), ['No, put aside', 'Send', 'Yes, deliver'], 'the version asked about is shown: Yes, deliver beside the answer box');
  assert.equal(nodesOf(open, 'input').length, 1, 'one answer box');
  assert.deepEqual(versionLines(open), [], 'a matching version needs no line about it');

  const VERSION_UNREAD = 'fatal: ambiguous argument HEAD';
  const notAskedAbout = (line) => /not the version the job asked about/i.test(line);
  const refused = [
    { why: 'another head, in the Ship it layout', item: waitingMenu(2, { questions: [SHIP_QUESTION], version: { ...DELIVER_VERSION, head: '3'.repeat(40) } }), says: notAskedAbout,
      offers: ['Fix the title first', 'No, put aside'] },
    { why: 'another identity', item: waitingMenu(3, { version: { ...DELIVER_VERSION, identity: '4'.repeat(40) } }), says: notAskedAbout },
    { why: 'a version the job could not read', item: waitingMenu(4, { versionUnread: VERSION_UNREAD }),
      says: (line) => /\bversion\b/i.test(line) && line.includes(VERSION_UNREAD) },
    { why: 'an ask that records no version, beside a merge that carries none', item: waitingMenu(5), beside: [queueItem('merge', 5)] },
    { why: 'no merge of its repository and card', item: waitingMenu(6, { version: DELIVER_VERSION, repository: '/repos/b' }) },
  ];
  for (const { why, item, says, offers = ['No, put aside'], beside = [merge] } of refused) {
    const tree = cardOf((await selectedScene([...beside, item], item.key)).render(), item.key);
    assert.deepEqual(choices(tree, item), offers, `${why}: ${offers.join(', ')} only`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${why}: no answer box`);
    if (says) assert.equal(strings(tree).filter(says).length, 1, `${why}: one line says why: ${strings(tree).join(' | ')}`);
  }

  const ship = waitingMenu(7, { questions: [SHIP_QUESTION], version: DELIVER_VERSION });
  const shipOpen = cardOf((await selectedScene([merge, ship], ship.key)).render(), ship.key);
  assert.deepEqual(choices(shipOpen, ship), ['Fix the title first', 'No, put aside', 'Send', 'Yes, deliver'], 'the Ship it layout at the version asked about: Yes, deliver beside the answer box');
  assert.equal(nodesOf(shipOpen, 'input').length, 1, 'the Ship it layout draws one answer box');

  const two = waitingMenu(8, { questions: [COLOUR_QUESTION, SHIP_QUESTION], version: { ...DELIVER_VERSION, head: '3'.repeat(40) } });
  const twoTree = (await selectedScene([merge, two], two.key)).render();
  assert.deepEqual(itemButtons(twoTree, two.key).map(controlName), [], 'two questions at another head: no answer control');
  assert.deepEqual(nodesOf(twoTree, 'input'), [], 'two questions at another head: no answer box');
  assert.equal(strings(twoTree).filter(notAskedAbout).length, 1, `two questions at another head: one line says why: ${strings(twoTree).join(' | ')}`);
});

// The hook records a deliver ask's version only for a menu with one single-select question offering Yes, deliver; any other
// menu offering it carries the hook's cause as versionUnread, so the panel offers no yes there and says it could not read
// the version, whatever the layout.
test('a deliver menu the hook could not record offers no yes and says why', async () => {
  const CAUSE = 'the menu must hold exactly one single-choice question offering "Yes, deliver"';
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const unreadLines = (tree) => strings(tree).filter((line) => line === `The job could not read the version it asked about: ${CAUSE}`);
  const offersNothing = (tree, item, why) => {
    assert.deepEqual(itemButtons(tree, item.key).map(controlName), [], `${why}: no button, so no Yes, deliver and no send`);
    assert.deepEqual(nodesOf(tree, 'toggle').map(labelOf), [], `${why}: no toggle`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${why}: no answer box`);
    assert.equal(unreadLines(tree).length, 1, `${why}: one line says why: ${strings(tree).join(' | ')}`);
  };
  const MULTI_DELIVER = { ...DELIVER_QUESTION, multiSelect: true };

  const two = waitingMenu(1, { questions: [DELIVER_QUESTION, { ...DELIVER_QUESTION, question: 'Really ship it?' }], versionUnread: CAUSE });
  offersNothing((await selectedScene([merge, two], two.key)).render(), two, 'two questions offering Yes, deliver');

  const multi = waitingMenu(2, { questions: [MULTI_DELIVER], versionUnread: CAUSE });
  offersNothing((await selectedScene([merge, multi], multi.key)).render(), multi, 'a multi-select question offering Yes, deliver');
});

const QUEUE_FOLDER = `${HOME}/fabraik-queue`;
const ICONED_CLAUDE_CODE = { ...CLAUDE_CODE, icon: 'icons/claude.svg' };

test('a blocked session is a Needs you card on the next render, with its waiting menu, and leaves it once it works', async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const host = await inboxScene({
    agents: [{ ...herdrAgent('t1', 'blocked', 1), program: ICONED_CLAUDE_CODE }, { ...herdrAgent('t2', 'working', 2), program: ICONED_CLAUDE_CODE }],
    printed: () => ({ items: [ask], problems: [] }),
  });
  let tree = host.render();
  // The plan's Visual direction: the header's hero is the count, and the tool name is an anchor apart from the command.
  assert.ok(strings(tree).includes('1 need you'), `the header counts who needs you: ${strings(tree).join(' | ')}`);
  const card = cardOf(tree, ask.key);
  assert.ok(strings(card).includes('project1, job 1') && !strings(card).includes('Claude Code'),
    `the card names its project and tab, and spells no runtime out: ${strings(card).join(' | ')}`);
  assert.deepEqual(agentMarksIn(card), [{ kind: 'image', path: 'icons/claude.svg', label: 'Claude Code' }], "the card marks its runtime by Herdr's icon, labelled with its name");
  const mark = markOf(card, 'icons/claude.svg');
  assert.deepEqual([mark.sizes, mark.tooltip], [[13, 13], 'Claude Code'], "the icon is 13, its tooltip the runtime's name");
  assert.ok(['Bash', 'npm test'].every((line) => strings(card).includes(line)), 'the permission ask shows its tool and command');
  assert.equal(strings(card).filter((line) => /\bwhole\b/i.test(line)).length, 1, 'and one line says the call is not shown whole');
  assert.deepEqual(itemButtons(card, ask.key).map(controlName).sort(), ['Deny', sendName(7)], 'its answers are the menu\'s');
  const runningRow = runningRowOf(tree, 't2');
  assert.ok(strings(tree).includes('Running') && strings(runningRow).includes('project2, job 2') && !strings(runningRow).includes('Claude Code'),
    `the working session is a Running line that spells no runtime out: ${strings(tree).join(' | ')}`);
  assert.deepEqual(agentMarksIn(runningRow), [{ kind: 'image', path: 'icons/claude.svg', label: 'Claude Code' }], "the line marks its runtime by Herdr's icon");
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2'], "Herdr's next and previous agent follow the drawn order");

  host.agentList = [herdrAgent('t1', 'working', 1), herdrAgent('t2', 'working', 2)];
  await host.task(() => { tree = host.render(); });
  assert.deepEqual(itemButtons(tree, ask.key), [], 'no card once the session works');
  tree = host.render();
  assert.ok(strings(tree).includes('Nobody needs you. 2 running.'), `the empty state counts the running sessions: ${strings(tree).join(' | ')}`);
  assert.deepEqual(host.timers.map(({ ms }) => ms), [60000, 1000], "the inbox's timers are its minute redraw and its look for the companion's requests");
  assert.ok(commandsRun(host).every((command) => command === 'menus'), `the inbox runs only menus: ${commandsRun(host).join(' ')}`);
});

test('an answer from the inbox runs answer-menu and then reads the waiting menus again, never a refresh', async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  assert.deepEqual(commandsRun(host), ['menus', 'answer-menu', 'menus'], 'the answer is sent, then the menus are read again');
  assert.deepEqual(ran(host)[1].args.slice(1, 4), ['answer-menu', 't1', ask.askId], 'the answer names its terminal and ask');
  assert.deepEqual(itemButtons(host.render(), ask.key), [], 'the sent ask offers no answer again');
});

// new behaviour: an answered ask is Handled, not Needs you (owner decision 1: it leaves the count and Herdr's order). The Handled
// today line counts it, so the clock is held on the day it was asked.
test("an answered inbox ask leaves Needs you for Handled, and Herdr's order leaves it", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const ask = waitingMenu(1, { card: '7', askedAt: Date.parse(localTime(12, 9, 5)), kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
  assert.ok(strings(host.render()).includes('1 need you'), 'before the answer, the ask needs the owner');
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  let tree = host.render();
  assert.ok(!strings(tree).includes('1 need you'), `the answered ask is no longer counted: ${strings(tree).join(' | ')}`);
  assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, 'no Needs you card for the answered session');
  await pressHandled(host);
  tree = host.render();
  const drawn = strings(tree);
  assert.equal(flatText(nodeWithId(tree, HANDLED_ID)), 'Handled today (1)', `the Handled today line counts the answered ask: ${drawn.join(' | ')}`);
  assert.ok(drawn.includes('Sent; waiting for the job to take it'), 'its receipt is drawn');
  assert.ok(drawn.includes('No Undo: the job may already have acted, so correct it in its tab'), 'with the reason it has no Undo');
  assert.deepEqual(host.agentOrders.at(-1), ['t2'], "Herdr's next and previous agent leave the answered session out");
});

// new behaviour / regression: one unreadable ask is one problem line on its own card or Handled row, never a throw out of render(),
// as at the job base, where every read of an ask ran inside the card's own guard. A menu item with kind 'question' whose question has no
// options passes the panel's own item check, so it reaches the card.
const MALFORMED_QUESTION = { card: '7', questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false }] };
const problemLinesOf = (tree) => strings(tree).filter((line) => line.startsWith('card 7 cannot be read: '));

test('a malformed question in Needs you is one problem line and a valid sibling card still draws', async () => {
  const bad = waitingMenu(1, MALFORMED_QUESTION);
  const good = waitingMenu(2, { card: '8', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2)], printed: () => ({ items: [bad, good], problems: [] }) });
  let tree;
  assert.doesNotThrow(() => { tree = host.render(); }, 'one malformed ask does not stop the Inbox rendering');
  assert.equal(problemLinesOf(tree).length, 1, `the bad card draws one problem line: ${strings(tree).join(' | ')}`);
  assert.ok(buttonOf(tree, good.key, 'Allow once'), "the valid sibling's Allow control is drawn");
});

test('a malformed answered question in Handled is one problem line and the Running rows still draw', async () => {
  // An answered ask is not a draft, so its missing `questions` reaches the Handled row's title read, as at the base.
  const bad = waitingMenu(1, { card: '7', questions: undefined, delivery: 'sent', answerable: false });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [bad], problems: [] }) });
  assert.doesNotThrow(() => host.render(), 'one malformed answered ask does not stop the Inbox rendering');
  await pressHandled(host);
  const tree = host.render();
  assert.equal(problemLinesOf(tree).length, 1, `the answered ask draws one problem line: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('Running') && nodeWithId(tree, 'fabraik-queue-go-t2'), 'the Running rows still draw');
});

// The nodes below `node` that are neither text nor an element: Herdr's child API takes text or an element, never a bare object.
const undrawableKids = (node) => node.kids.flatMap((kid) => (typeof kid === 'string' ? [] : typeof kid.kind === 'string' ? undrawableKids(kid) : [kid]));

test('a cached merge whose title is not text draws no title and keeps the deliver controls', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const cache = panelCache([queueItem('merge', 5, { ...DELIVER_VERSION, title: {} })]);
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache });
  const tree = host.render();
  assert.deepEqual(undrawableKids(tree), [], 'no object is drawn as a title or anything else');
  assert.ok(itemButtons(cardOf(tree, deliver.key), deliver.key).length > 0, 'the card keeps its controls');
});

test('an option description that is not text is not drawn and the tile and answer box stay', async () => {
  const question = { ...COLOUR_QUESTION, options: [{ label: 'Red', description: {} }, { label: 'Blue' }] };
  const ask = waitingMenu(1, { card: '7', questions: [question] });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  const tree = host.render();
  assert.deepEqual(undrawableKids(tree), [], 'no description object is drawn');
  assert.ok(strings(tree).includes('Red') && strings(tree).includes('Blue'), 'both tiles keep their labels');
  assert.equal(nodesOf(tree, 'input').length, 1, 'the answer box stays');
});

// new behaviour: an ask the queue already holds as queued or sent, never answered in this panel, is Handled (owner decision 1).
test('an ask the queue already holds as queued or sent is Handled, not Needs you', async () => {
  for (const [delivery, receipt] of [['queued', 'Sent; waiting for the job to take it'], ['sent', 'Sent; waiting for the job to take it']]) {
    const ask = waitingMenu(1, { card: '7', delivery, answerable: false });
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
    const tree = host.render();
    assert.ok(!strings(tree).includes('1 need you'), `${delivery}: the ask is not counted: ${strings(tree).join(' | ')}`);
    assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, `${delivery}: no Needs you card`);
    await pressHandled(host);
    const drawn = strings(host.render());
    assert.ok(drawn.includes(receipt), `${delivery}: Handled holds its receipt: ${drawn.join(' | ')}`);
    assert.deepEqual(host.agentOrders.at(-1), ['t2'], `${delivery}: Herdr's order leaves the session out`);
  }
});

// new behaviour: a dismissed undelivered handoff is Handled with Undo, and Undo returns it to Needs you.
test('a dismissed undelivered handoff is a Handled row with Undo, and Undo returns it to Needs you', async () => {
  const ask = waitingMenu(1, { card: '7', delivery: 'undelivered', answerable: false, cause: 'the job did not read it', words: 'yes please' });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
  let tree = host.render();
  assert.ok(strings(tree).includes('1 need you'), 'the undelivered handoff needs the owner');
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2']);
  await host.click(buttonOf(tree, ask.key, 'Dismiss'));
  tree = host.render();
  assert.ok(!strings(tree).includes('1 need you'), `the dismissed handoff is no longer counted: ${strings(tree).join(' | ')}`);
  assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, 'no Needs you card for the dismissed handoff');
  await pressHandled(host);
  tree = host.render();
  assert.ok(strings(tree).includes('Dismissed'), `a Handled row holds its receipt: ${strings(tree).join(' | ')}`);
  assert.deepEqual(itemNames(tree, ask.key), ['Undo'], 'the Handled row offers Undo');
  assert.deepEqual(host.agentOrders.at(-1), ['t2'], "Herdr's order omits the dismissed handoff");
  await host.click(buttonOf(tree, ask.key, 'Undo'));
  tree = host.render();
  assert.ok(strings(tree).includes('1 need you'), 'Undo returns it to Needs you');
  assert.ok(buttonOf(tree, ask.key, 'Dismiss'), 'with its Dismiss control');
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2'], "and to Herdr's order");
});

// new behaviour (card #413): "collapse `Handled today` into a single-line summary toggle". The asks are dated by hand
// against a clock held at noon on 12 November; an ask time no date can hold counts with the earlier ones, so none is
// dropped. A refusal the panel showed before the ask was handled stays drawn while the line is closed.
test("Handled today is one line under Running that counts today's asks, names earlier and undoable ones, and opens to their rows", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const today = Date.parse(localTime(12, 9, 5));
  const PERMISSION_ASK = { kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true };
  const sent = (n, card, askedAt) => waitingMenu(n, { ...PERMISSION_ASK, card, askedAt, delivery: 'sent', answerable: false });
  // Ask `n` waits in blocked session `t<n>`, beside one working session.
  const agentsOf = (asks) => [...asks.map((_, at) => herdrAgent(`t${at + 1}`, 'blocked', at + 1)), herdrAgent('t9', 'working', 9)];
  const scene = (asks) => inboxScene({ agents: agentsOf(asks), printed: () => ({ items: asks, problems: [] }) });
  // A Handled row is the element holding the line its check icon leads.
  const rowsOf = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((line) => typeof line !== 'string'
    && line.kids.some((icon) => typeof icon !== 'string' && icon.path === 'mods/workspace-chrome/check.svg')));
  const cardsOf = (tree) => rowsOf(tree).map((row) => strings(row).find((line) => /^a card \d+$/.test(line)));
  const assertLine = (host, text, open) => {
    const tree = host.render();
    const line = nodeWithId(tree, HANDLED_ID);
    assert.ok(line, `the Handled today line is drawn: ${strings(tree).join(' | ')}`);
    assert.equal(flatText(line), text);
    assert.equal(labelOf(line), `${text}, ${open ? 'open' : 'closed'}`);
    assert.deepEqual(iconPaths(line), [`mods/workspace-chrome/chevron-${open ? 'down' : 'right'}.svg`]);
    assert.ok(!strings(tree).includes('Handled'), 'no Handled heading is drawn');
    const order = [...walk(tree)].map(([node]) => node);
    assert.ok(order.indexOf(line) > order.indexOf(pathTo(tree, 'Running').at(-1)), 'the line is drawn after Running');
  };

  const unanswered = await scene([waitingMenu(1, { ...PERMISSION_ASK, card: '7', askedAt: today })]);
  assert.equal(nodeWithId(unanswered.render(), HANDLED_ID), undefined, 'no line while no ask is answered');

  const todayOnly = await scene([sent(1, '7', today), sent(2, '8', today)]);
  assertLine(todayOnly, 'Handled today (2)', false);
  assert.deepEqual(cardsOf(todayOnly.render()), [], 'the panel loads with the rows closed');
  await pressHandled(todayOnly);
  assertLine(todayOnly, 'Handled today (2)', true);
  assert.deepEqual(cardsOf(todayOnly.render()), ['a card 7', 'a card 8'], 'a press opens the rows');
  await pressHandled(todayOnly);
  assertLine(todayOnly, 'Handled today (2)', false);
  assert.deepEqual(cardsOf(todayOnly.render()), [], 'a second press closes them');

  const handoff = waitingMenu(4, { ...PERMISSION_ASK, card: '10', askedAt: today, delivery: 'undelivered', answerable: false, cause: 'the job did not read it' });
  const mixed = await scene([sent(1, '7', today), sent(2, '8', Date.parse(localTime(11, 17, 40))), sent(3, '9', -1e20), handoff]);
  assertLine(mixed, 'Handled today (1), 2 from earlier', false);
  await mixed.click(buttonOf(mixed.render(), handoff.key, 'Dismiss'));
  assertLine(mixed, 'Handled today (2), 2 from earlier, 1 undoable', false);
  assert.deepEqual(cardsOf(mixed.render()), [], 'an undoable row is closed with the others');
  await pressHandled(mixed);
  const rows = rowsOf(mixed.render());
  assert.deepEqual(cardsOf(mixed.render()), ['a card 7', 'a card 8', 'a card 9', 'a card 10']);
  const [first, earlier, unreadable] = rows.map(flatText);
  assert.ok(first.includes('Asked 09:05'), `an ask of today shows its time: ${first}`);
  assert.ok(earlier.includes('Asked 11 Nov, 17:40'), `an earlier ask shows its date: ${earlier}`);
  assert.ok(unreadable.includes('ask time unreadable') && !unreadable.includes('Asked '), `an unreadable time says so: ${unreadable}`);
  for (const row of rows.map(flatText)) assert.ok(!/answered/i.test(row), `the asking time is never called the answer time: ${row}`);
  await mixed.click(buttonOf(mixed.render(), handoff.key, 'Undo'));
  assertLine(mixed, 'Handled today (1), 2 from earlier', true);

  // An ask stamped later today than the clock has no readable asking time, so it joins the "from earlier" group, leaving
  // one of these two asked today.
  const ahead = await scene([sent(1, '7', today), sent(2, '8', Date.parse(localTime(12, 18)))]);
  assertLine(ahead, 'Handled today (1), 1 from earlier', false);
  await pressHandled(ahead);
  const [, later] = rowsOf(ahead.render()).map(flatText);
  assert.ok(later.includes('ask time unreadable') && !later.includes('Asked '), `a time still to come says so: ${later}`);

  // A refused answer whose ask the next read holds as sent.
  const refusal = 'Allow once failed: the queue refused it';
  let asks = [waitingMenu(1, { ...PERMISSION_ASK, card: '7', askedAt: today }), sent(2, '8', today)];
  const refused = await inboxScene({ agents: agentsOf(asks), execResult: (program, args) => (args[1] === 'answer-menu'
    ? { code: 1, stdout: '', stderr: 'queue: the ask was already answered\n' }
    : menusPrint(() => ({ items: asks, problems: [] }))(program, args)) });
  await refused.click(buttonOf(refused.render(), asks[0].key, 'Allow once'));
  asks = [sent(1, '7', today), asks[1]];
  await refused.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/answer.json`]);
  const refusals = () => strings(refused.render()).filter((line) => line === refusal).length;
  const assertClosed = (why) => {
    assertLine(refused, 'Handled today (2)', false);
    assert.deepEqual(cardsOf(refused.render()), ['a card 7'], `${why}: only the refused row is drawn`);
    assert.equal(refusals(), 1, `${why}: with its cause, once`);
    const tree = refused.render();
    const order = [...walk(tree)].map(([node]) => node);
    assert.ok(order.indexOf(rowsOf(tree)[0]) > order.indexOf(nodeWithId(tree, HANDLED_ID)), `${why}: below the line`);
  };
  assertClosed('closed');
  await pressHandled(refused);
  assertLine(refused, 'Handled today (2)', true);
  assert.deepEqual(cardsOf(refused.render()), ['a card 7', 'a card 8'], 'open: each row is drawn once');
  assert.equal(refusals(), 1, 'open: the cause is drawn once');
  await pressHandled(refused);
  assertClosed('closed again');
});

// new behaviour: a question's receipt names its project wherever a merge's does, so two projects' card 12 are told apart; a
// question with no repository read keeps "card 12", and a Coordinator's keeps "<folder> Coordinator". Each undoable
// receipt's Undo is named with that reference. Card #414, claim 9.3.
test("a handled question's receipt names its project as a merge's does", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const sent = (n, fields) => waitingMenu(n, { card: '12', askedAt: Date.parse(localTime(12, 9, 5)), delivery: 'sent', answerable: false, ...fields });
  const asks = [sent(1, { repository: '/repos/acme-app' }), sent(2, { repository: '/repos/b' }),
    sent(3, { repository: undefined, repositoryUnread: 'its session is gone' })];
  const referencesIn = (tree, pattern) => strings(tree).filter((line) => pattern.test(line)).sort();

  const decisions = await decisionsScene(panelCache(asks));
  await openHandled(decisions);
  assert.deepEqual(referencesIn(decisions.render(), /card 12, Deliver$/),
    ['acme-app card 12, Deliver', 'b card 12, Deliver', 'card 12, Deliver'], "Decisions' Handled today");

  const inbox = await inboxScene({ agents: asks.map((_, at) => herdrAgent(`t${at + 1}`, 'blocked', at + 1)), printed: () => ({ items: asks, problems: [] }) });
  await pressHandled(inbox);
  assert.deepEqual(referencesIn(inbox.render(), /card 12$/), ['acme-app card 12', 'b card 12', 'card 12'], "the Inbox's Handled rows");

  const inboxOf = (waiting) => inboxScene({ agents: waiting.map((_, at) => herdrAgent(`t${at + 1}`, 'blocked', at + 1)),
    printed: () => ({ items: waiting, problems: [] }) });
  const coordinator = [sent(1, { repository: '/repos/acme-app', role: 'coordinator' })];
  const coordinatorReference = /^(acme-app )+Coordinator(, |$)/;
  const coordinatorDecisions = await decisionsScene(panelCache(coordinator));
  await openHandled(coordinatorDecisions);
  assert.deepEqual(referencesIn(coordinatorDecisions.render(), coordinatorReference).map((line) => line.split(', ')[0]),
    ['acme-app Coordinator'], "Decisions names a Coordinator's folder once");
  const coordinatorInbox = await inboxOf(coordinator);
  await pressHandled(coordinatorInbox);
  assert.deepEqual(referencesIn(coordinatorInbox.render(), coordinatorReference), ['acme-app Coordinator'], 'and so does the Inbox');

  // A dismissed undelivered handoff is a receipt with Undo.
  const undelivered = asks.map((ask) => ({ ...ask, delivery: 'undelivered', cause: 'the job did not read it' }));
  const undoNamesIn = (tree) => buttonsIn(tree).filter((button) => button.elementId?.startsWith('fabraik-queue-undo-')).map(labelOf).sort();
  const undoNames = ['Undo for acme-app card 12', 'Undo for b card 12', 'Undo for card 12'];
  const dismissed = await decisionsScene(panelCache(undelivered));
  for (const ask of undelivered) {
    await selectCard(dismissed, ask.key);
    await dismissed.click(buttonOf(dismissed.render(), ask.key, 'Dismiss'));
  }
  await openHandled(dismissed);
  assert.deepEqual(undoNamesIn(dismissed.render()), undoNames, "Decisions' Undo buttons");
  const dismissedInbox = await inboxOf(undelivered);
  for (const ask of undelivered) await dismissedInbox.click(buttonOf(dismissedInbox.render(), ask.key, 'Dismiss'));
  await pressHandled(dismissedInbox);
  assert.deepEqual(undoNamesIn(dismissedInbox.render()), undoNames, "the Inbox's Undo buttons");
});

// The Needs you card of the session at `address`: the nearest element above its Open control that holds the card.
function needsCardAt(tree, address) {
  const open = nodeWithId(tree, `fabraik-queue-go-${address}`);
  assert.ok(open, `the Open control of ${address} is drawn`);
  const card = cardAround(tree, open);
  assert.ok(card, `the card of ${address} is drawn`);
  return card;
}
function cardAround(tree, inner) {
  const parents = new Map(walk(tree));
  let node = inner;
  while (node && called(node, 'overflow_hidden').length === 0) node = parents.get(node);
  return node;
}

// new behaviour: each kind's bar and pill take the locked role and label of the plan's Kinds table (card 111's mapping:
// Awaiting your yes green `ansi2` (Herdr's `done` is blue in every theme), Permission amber `working`, Plan and Question purple `ansi5`, Blocked red `blocked`).
test("each inbox ask draws its kind's role on its bar and pill", async () => {
  const kinds = [
    { why: 'a deliver ask', ask: waitingMenu(1), label: 'Awaiting your yes', role: 'ansi2' },
    { why: 'a permission ask', ask: waitingMenu(1, { kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true }), label: 'Permission', role: 'working' },
    { why: 'a plan ask', ask: waitingMenu(1, { kind: 'plan', questions: undefined, toolName: 'ExitPlanMode', plan: '# The plan' }), label: 'Plan', role: 'ansi5' },
    { why: 'any other question', ask: waitingMenu(1, { questions: [COLOUR_QUESTION] }), label: 'Question', role: 'ansi5' },
    { why: 'an undelivered handoff', ask: waitingMenu(1, { questions: [COLOUR_QUESTION], delivery: 'undelivered', answerable: false, cause: 'the job did not read it' }), label: 'Blocked', role: 'blocked' },
    { why: 'a session with no ask', ask: undefined, label: 'Blocked', role: 'blocked' },
  ];
  for (const { why, ask, label, role } of kinds) {
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: ask ? [ask] : [], problems: [] }) });
    const card = needsCardAt(host.render(), 't1');
    const nodes = [...walk(card)].map(([node]) => node);
    const bar = nodes.find((node) => called(node, 'w').some(([width]) => width === 3));
    assert.ok(bar, `${why}: the card has its 3 wide bar`);
    assert.equal(called(bar, 'bg').at(-1)?.[0], role, `${why}: the bar is ${role}`);
    // The pill is a chipBox() (20 high, 7 at the sides) holding the label, led by a 6 wide dot.
    const pill = nodes.find((node) => called(node, 'h').some(([height]) => height === 20) && called(node, 'px').some(([side]) => side === 7)
      && strings(node).includes(label));
    assert.ok(pill, `${why}: a pill reads ${label}: ${strings(card).join(' | ')}`);
    const dot = [...walk(pill)].map(([node]) => node)
      .find((node) => node !== pill && (called(node, 'size').some(([size]) => size === 6) || called(node, 'w').some(([width]) => width === 6)));
    assert.ok(dot, `${why}: the pill leads with its dot`);
    assert.equal(called(dot, 'bg').at(-1)?.[0], role, `${why}: the dot is ${role}`);
  }
});

// new behaviour: a Handled row's check is green, as the Awaiting your yes bar is, in `ansi2` and not Herdr's blue `done`.
test("a Handled row's check icon is drawn in ansi2", async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  await pressHandled(host);
  const checks = nodesOf(host.render(), 'svg').filter((icon) => icon.path === 'mods/workspace-chrome/check.svg');
  assert.equal(checks.length, 1, 'the Handled row draws one check');
  assert.equal(called(checks[0], 'text_color').at(-1)?.[0], 'ansi2', "the check is the theme's ansi2");
});

// new behaviour: the mockup draws the Inbox's wait times and No Undo line `dim`, the command's "$" in the `working` text shade
// and the Running heading and the Handled today line `muted`, in each mockup theme.
test("the Inbox draws its wait times and No Undo line dim, its command prompt in the working text shade and its section headings muted, in the mockup's colours under graphite and paper", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'paper', scene: PAPER_SCENE }]) {
    const asks = [1, 2].map((n) => waitingMenu(n, { card: String(6 + n), kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true }));
    const host = await loadPanel(menusPrint(() => ({ items: asks, problems: [] })), {}, { lifecycle: true });
    Object.assign(host, scene);
    host.agentList = [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2), herdrAgent('t3', 'working', 3)];
    host.setCache(panelCache([]));
    await host.started();
    await host.click(buttonOf(host.render(), asks[1].key, 'Allow once'));
    await pressHandled(host);
    const tree = host.render();
    const mockup = MOCKUP[name];
    const waited = strings(cardOf(tree, asks[0].key)).find((line) => line.startsWith('waiting since'));
    assert.ok(waited, `${name}: the card draws its wait time`);
    assert.equal(colourOf(tree, waited), mockup.dim, `${name}: the wait time is dim`);
    assert.equal(colourOf(tree, '$ '), MOCKUP_SHADES[name].working, `${name}: the command prompt is working's text shade`);
    const handled = nodeWithId(tree, HANDLED_ID);
    assert.equal(colourOf(handled, strings(handled)[0]), mockup.muted, `${name}: the Handled today line is muted`);
    assert.equal(colourOf(tree, 'Running'), mockup.muted, `${name}: the Running heading is muted`);
    assert.equal(colourOf(tree, 'No Undo: the job may already have acted, so correct it in its tab'), mockup.dim, `${name}: the No Undo line is dim`);
  }
});

// new behaviour: a preferred option tile draws its description in `muted`, as a plain tile does, on the mockup's fainter tint.
test("a preferred option tile's description is muted, as a plain tile's is", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [waitingMenu(1, { questions: [COLOUR] })], problems: [] }) });
  const tree = host.render();
  // The first option is the preferred tile, Red; Blue is a plain tile.
  assert.equal(colourOf(tree, 'The warm one'), 'muted', 'the preferred tile draws its description in muted');
  assert.equal(colourOf(tree, 'The cool one'), 'muted', 'a plain tile draws its description in muted');
});

// new behaviour: the Inbox list sits on `canvas`, under the raised cards. A test-order gap: it passed before this test.
test('the Inbox list has its background on canvas', async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)] });
  const list = nodeWithId(host.render(), 'fabraik-queue-list');
  assert.ok(list, 'the Inbox list is drawn');
  assert.equal(called(list, 'bg').at(-1)?.[0], 'canvas', 'the list is on canvas');
});

// new behaviour: an answer box's outline is `muted`, not the mockup's `input`: `input` measured 1.45:1 against the card, below
// the 3:1 non-text contrast of WCAG 1.4.11. Its background stays `background`.
test("an answer box's outline is muted on a background fill, so its edge passes non-text contrast", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [waitingMenu(1, { questions: [COLOUR_QUESTION] })], problems: [] }) });
  const boxes = nodesOf(host.render(), 'input');
  assert.ok(boxes.length > 0, 'an answer box is drawn');
  for (const box of boxes) {
    assert.equal(called(box, 'border_color').at(-1)?.[0], 'muted', 'the outline is muted');
    assert.equal(called(box, 'bg').at(-1)?.[0], 'background', 'the background is background');
  }
});

// new behaviour: card #414 claim K6. `border` is under the 3:1 non-text contrast of WCAG 1.4.11, so an outlined control of
// the Decisions view rests in `muted`. The Inbox keeps `border`.
test('every outlined answer control and Clear in Decisions rests in a muted outline and takes foreground on focus', async () => {
  const suggested = queueItem('suggested', 9);
  const merge = queueItem('merge', 5);
  const retro = retroItem();
  const menu = waitingMenu(2, { card: '7', questions: [COLOUR_QUESTION] });
  const host = await itemScene([suggested, merge, retro, menu, digestEntry],
    (_program, args) => (args[1] === 'act' ? { code: 0, stdout: '{"r":5}\n', stderr: '' } : OK));
  const outline = (button) => [lastCall(button, 'border_color'),
    declared(button).findLast(([name]) => name === 'border_color')?.[1][0]];
  const observed = [];
  for (const [item, name] of /** @type {const} */ ([[suggested, 'Reject'], [merge, 'Put aside'], [menu, 'Blue'],
    [retro, 'Make proposal 1 a card'], [retro, 'Close retro']])) {
    await selectCard(host, item.key);
    observed.push([name, ...outline(buttonOf(host.render(), item.key, name))]);
  }
  observed.push(['Clear (c)', ...outline(named(host.render(), 'Clear (c)'))]);
  await selectCard(host, merge.key);
  await host.click(buttonOf(host.render(), merge.key, 'Put aside'));
  await openHandled(host);
  const undo = undoOf(host.render(), 5);
  assert.ok(undo, 'the receipt offers Undo');
  observed.push(['Undo', ...outline(undo)]);
  const permission = waitingMenu(1, { ...PERMISSION, whole: true });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [permission], problems: [] }) });
  observed.push(['Deny in the Inbox', ...outline(buttonOf(inbox.render(), permission.key, 'Deny'))]);
  assert.deepEqual(observed, [
    ...['Reject', 'Put aside', 'Blue', 'Make proposal 1 a card', 'Close retro', 'Clear (c)', 'Undo']
      .map((name) => [name, 'muted', 'foreground']),
    ['Deny in the Inbox', 'border', 'foreground'],
  ]);
});

// new behaviour: a Needs you card sets its own text size of 12.5, which its outlined answers, answer box and problem line and
// a compact card's outlined Open inherit; the solid main answer keeps its own 13 (prototype: .btn-sec 12, .input-box 12.5,
// .btn-solid 12.5; the plan picks one card size of 12.5).
test('a Needs you card sets text size 12.5 that its outlined answers, answer box and problem line inherit', async () => {
  // The size `node` is drawn at: the innermost text_size set from the node up to the card.
  const inheritedSize = (card, node) => {
    const parents = new Map(walk(card));
    for (let up = node; up; up = parents.get(up)) {
      const set = called(up, 'text_size').at(-1);
      if (set) return set[0];
    }
    return undefined;
  };
  const permission = waitingMenu(1, { kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const question = waitingMenu(2, { card: '7', questions: [COLOUR_QUESTION] });
  const host = await inboxScene({
    agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2), herdrAgent('t3', 'blocked', 3)],
    printed: () => ({ items: [permission, question], problems: [] }),
  });
  const [box] = nodesOf(needsCardAt(host.render(), 't2'), 'input');
  host.emit(box, 'submit');
  const tree = host.render();
  const permissionCard = needsCardAt(tree, 't1');
  assert.equal(inheritedSize(permissionCard, buttonOf(permissionCard, permission.key, 'Deny')), 12.5, 'the outlined Deny is 12.5');
  assert.equal(inheritedSize(permissionCard, buttonOf(permissionCard, permission.key, 'Allow once')), 13, 'the solid main answer keeps its 13');
  const questionCard = needsCardAt(tree, 't2');
  assert.equal(inheritedSize(questionCard, nodesOf(questionCard, 'input')[0]), 12.5, 'the answer box is 12.5');
  assert.equal(sizeOf(questionCard, 'Send answer failed: choose or type an answer for every question'), 12.5, 'the problem line is 12.5');
  const compact = needsCardAt(tree, 't3');
  assert.equal(inheritedSize(compact, nodeWithId(compact, 'fabraik-queue-go-t3')), 12.5, "a compact card's outlined Open is 12.5");
});

// new behaviour: the anchors take Herdr's mono setting where it is a name, else JetBrains Mono, as mods/changes/main.js does.
test("the anchors use Herdr's mono setting and fall back when it is not a name", async () => {
  const ask = waitingMenu(1, { card: '7', questions: [COLOUR_QUESTION] });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  // The face `text` is drawn in: the innermost set on the path from `node`, none where `text` is not drawn.
  const faceOf = (node, text) => (strings(node).includes(text) ? pathTo(node, text).flatMap((found) => called(found, 'font_family')).at(-1)?.[0] : undefined);
  for (const [setting, face] of [['Geist Mono', 'Geist Mono'], [42, 'JetBrains Mono'], ['', 'JetBrains Mono']]) {
    host.settingsValue = { font_family: setting };
    assert.equal(faceOf(needsCardAt(host.render(), 't1'), 'card 7'), face, `with the setting ${JSON.stringify(setting)}, the card reference is in ${face}`);
  }
});

// existing behaviour (preservation): only the Inbox pill gained a dot; a Decisions kind chip is drawn without one, as before.
test('a Decisions kind chip carries no dot, as before the Inbox pill gained one', async () => {
  const tree = (await itemScene([retroItem()])).render();
  const nodes = [...walk(tree)].map(([node]) => node);
  const chip = nodes.find((node) => called(node, 'h').some(([height]) => height === 20) && called(node, 'px').some(([side]) => side === 7)
    && strings(node).includes('Weekly retro'));
  assert.ok(chip, `a chip reads Weekly retro: ${strings(tree).join(' | ')}`);
  const dot = [...walk(chip)].map(([node]) => node)
    .find((node) => node !== chip && (called(node, 'size').some(([size]) => size === 6) || called(node, 'w').some(([width]) => width === 6)));
  assert.equal(dot, undefined, 'the chip holds no 6 wide dot');
  assert.equal(called(chip, 'gap').some(([gap]) => gap === 5), false, 'the chip has no gap(5)');
});

test("Open selects the session's space, tab and pane, from a Needs you card and from a Running line", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)] });
  await host.click(named(host.render(), 'Open Claude Code in project1, job 1'));
  await host.click(named(host.render(), 'Open Claude Code in project2, job 2'));
  assert.deepEqual(host.runs, [
    ['space.select', { id: 'space-1' }], ['tab.select', { id: 'tab-1' }], ['pane.focus', { terminal: 't1' }],
    ['space.select', { id: 'space-2' }], ['tab.select', { id: 'tab-2' }], ['pane.focus', { terminal: 't2' }],
  ]);
  assert.ok(strings(nodeWithId(host.render(), 'fabraik-queue-go-t1')).includes('Open'), 'the control reads Open');
});

test('each batch of changes under the ask folder reads the waiting menus once, and close cancels the watches', async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)] });
  assert.deepEqual(commandsRun(host), ['menus'], 'one read at start-up');
  assert.deepEqual(host.watches.map(({ path }) => path).sort(), [ASKS_FOLDER, QUEUE_FOLDER], 'the inbox watches the ask folder and the saved queue');
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`, `${ASKS_FOLDER}/t1/${menuAskId(1)}`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'one batch, one more read');
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/answer.json`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'the next batch, one more read');
  await host.panel.close();
  assert.ok(host.watches.filter((watch) => !watch.settled).length === 0 && host.watches.some((watch) => watch.cancelled), 'close cancels every open watch');
  assert.deepEqual(host.timers.map(({ ms, cancelled }) => [ms, cancelled]), [[60000, true], [1000, true]], "no timer but the minute redraw and the look for the companion's requests, cancelled too: none stands in for a watch");
});

test('an ask written while its session works is answerable once the session turns blocked, which reads the menus again', async () => {
  const ask = waitingMenu(1, { card: '7', questions: [{ ...COLOUR_QUESTION, question: 'Which colour?' }] });
  let written = false;
  let host;
  // As `readMenus` does, the ask is answerable only where the terminal list it was given says its session is blocked.
  host = await inboxScene({
    agents: [herdrAgent('t1', 'working', 1)],
    printed: () => ({ items: written ? [{ ...ask, answerable: host.agentList[0].status === 'blocked' }] : [], problems: [] }),
  });
  written = true;
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'the batch reads the menus while the session works');
  host.agentList = [herdrAgent('t1', 'blocked', 1)];
  await host.task(() => host.render());
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'the session turning blocked reads the menus again');
  const tree = host.render();
  assert.deepEqual(itemButtons(cardOf(tree, ask.key), ask.key).map(controlName).sort(), ['Blue', 'Red', sendName(7)], 'the card offers the ask\'s answers');
  host.render();
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'a render with the same blocked sessions reads nothing');
});

test('waiting menus the queue cannot print are a problem line, and the blocked sessions still show', async () => {
  for (const [why, printed] of [['text that is not JSON', 'not json'], ['a document of another shape', { items: 'none', problems: [] }],
    ['an item that is no waiting menu', { items: [{ category: 'merge' }], problems: [] }]]) {
    const host = await inboxScene({ agents: [{ ...herdrAgent('t1', 'blocked', 1), program: ICONED_CLAUDE_CODE }], printed: () => printed });
    const lines = strings(host.render());
    assert.equal(lines.filter((line) => line.startsWith('Waiting menus unread: ')).length, 1, `${why}: one problem line: ${lines.join(' | ')}`);
    assert.ok(lines.includes('Answer in its tab') && !lines.includes('Claude Code'), `${why}: the blocked session shows, with no answers and no runtime word`);
    assert.deepEqual(agentMarksIn(host.render()).map(({ label }) => label), ['Claude Code'], `${why}: and marks its runtime by icon`);
  }
  const failed = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], execResult: { code: 1, stdout: '', stderr: 'no home\n' } });
  assert.ok(strings(failed.render()).includes('Waiting menus unread: no home'), 'a failed run names its cause');
});

// new behaviour (card #540, claim S4): a waiting menu whose `approvals` is not an object of string-or-null verdicts is unreadable where the
// panel reads it, from `menus` and from the saved queue, and one whose verdicts are a null and a string is read.
test('ANTI-REGRESSION: the panel reads a waiting menu whose approval verdicts are malformed as menus it cannot read', async () => {
  const unread = 'Waiting menus unread: the queue printed no list of waiting menus';
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' })])];
  for (const [why, approvals] of [['a string', 'Merge and defer these findings'], ['an array', [null]], ['an object holding a number verdict', { [DEFER_LABEL]: 1 }]]) {
    const item = waitingMenu(1, { approvals });
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [item], problems: [] }) });
    const lines = strings(host.render());
    assert.ok(lines.includes(unread), `${why}: the menus read is reported unreadable: ${lines.join(' | ')}`);
    assert.deepEqual(itemButtons(host.render(), item.key), [], `${why}: the malformed menu is not drawn`);
    const saved = (await boardScene('/repos/a', { ...panelCache([item]), boards })).render();
    assert.ok(strings(saved).includes('Queue cache unreadable: an entry is not one this view can read'), `${why}: the saved queue is unreadable: ${strings(saved).join(' | ')}`);
  }
  const readable = waitingMenu(1, { approvals: { [DEFER_LABEL]: null, [SETTINGS_LABEL]: 'a refusal' } });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [readable], problems: [] }) });
  const tree = host.render();
  assert.ok(!strings(tree).some((line) => line.startsWith('Waiting menus unread: ')), 'a well-formed menus read is not unreadable');
  assert.ok(itemButtons(cardOf(tree, readable.key), readable.key).length > 0, 'and its card is drawn with its answers');
  const saved = (await boardScene('/repos/a', { ...panelCache([readable]), boards })).render();
  assert.ok(!strings(saved).some((line) => line.startsWith('Queue cache unreadable: ')), 'a well-formed saved menu is readable');
});

test('a session record Herdr gives without its address or status is not drawn and is counted', async () => {
  const { address: _address, ...addressless } = herdrAgent('t2', 'blocked', 2);
  const { status: _status, ...statusless } = herdrAgent('t3', 'blocked', 3);
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), addressless, statusless] });
  const lines = strings(host.render());
  assert.ok(lines.includes('Herdr reported 2 sessions this panel cannot read'), `the skipped records are counted: ${lines.join(' | ')}`);
  assert.ok(lines.includes('1 need you') && !lines.includes('project2, job 2') && !lines.includes('project3, job 3'), 'only the whole record is drawn');
});

test('while Herdr reports a session the panel cannot read, the inbox claims neither that nobody needs you nor a zero count', async () => {
  const { status: _status, ...statusless } = herdrAgent('t1', 'blocked', 1);
  const host = await inboxScene({ agents: [statusless] });
  const lines = strings(host.render());
  assert.ok(lines.includes('Herdr reported 1 session this panel cannot read'), `the unreadable session is counted: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => line.startsWith('Nobody needs you')), `no empty Needs you is claimed: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => /(^|\s)0 (need you|running)\b/.test(line)), `no zero total is claimed: ${lines.join(' | ')}`);
});

// new behaviour (card #413): "Show 4 view icon buttons (Decisions, Floor, Board, Settings), Refresh, and × Esc in the
// header". The icons, names and the Refresh states are the plan's; the close runs Herdr's `layout.hide` on the panel.
test('the Side Panel header opens each view, refreshes the queue on a press and hides the panel by its x or Esc', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  let failing = false;
  const menus = menusPrint(() => ({ items: [], problems: [] }));
  const cache = { ...panelCache([queueItem('question', 7, { repository: '/repos/c' })]), boards: [floorBoard('b'), floorBoard('a')] };
  const host = await inboxScene({ agents: [], cache,
    execResult: (program, args) => (failing && args[1] === 'refresh' ? { code: 1, stdout: '', stderr: 'no network\n' } : menus(program, args)) });
  assert.deepEqual(buttonsIn(host.render()).map((button) => labelOf(button) ?? nameOf(button)),
    ['Decisions', 'Floor', 'Board', 'Settings', 'Refresh', 'Close Side Panel'], 'the header draws four view buttons, Refresh and the close control');
  assert.ok(!strings(host.render()).some((line) => line.includes('Herdr Inbox')), 'the panel draws no Herdr Inbox text');

  const icons = { Decisions: 'mods/fabraik-queue/inbox.svg', Floor: 'mods/workspace-chrome/layers.svg',
    Board: 'mods/workspace-chrome/panel-left.svg', Settings: 'mods/workspace-chrome/settings.svg' };
  for (const [name, icon] of Object.entries(icons)) {
    const button = named(host.render(), name);
    assert.deepEqual([button.elementId, iconPaths(button), nameOf(button)], [`fabraik-queue-open-${name.toLowerCase()}`, [icon], ''],
      `${name} is its icon alone`);
    assert.ok(tooltipOf(button), `${name} has a tooltip`);
    await host.click(button);
  }
  const opened = [viewSpec('decisions', undefined), viewSpec('floor', undefined), viewSpec('board', '/repos/b'), viewSpec('settings', undefined)];
  assert.deepEqual(host.overlays, opened, 'each opens its view, Board on the first project the saved queue lists');

  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  for (const timer of host.timers) timer.handler(host.cx);
  assert.equal(refreshesOf(host).length, 0, 'loading, a write of the saved queue and a timer run no read');
  assert.ok(String(tooltipOf(refreshControl(host.render()))).includes('12:00'), 'the Refresh tooltip gives the last read time');
  const press = host.click(refreshControl(host.render()));
  assert.equal(labelOf(refreshControl(host.render())), 'Refresh, reading now', 'Refresh is named for the running read');
  await press;
  assert.equal(refreshesOf(host).length, 1, 'one press runs one read');
  failing = true;
  await host.click(refreshControl(host.render()));
  assert.equal(refreshesOf(host).length, 2, 'and the next press one more');
  assert.equal(labelOf(refreshControl(host.render())), 'Refresh, the last read failed', 'Refresh is named for the failed read');
  assert.ok(strings(host.render()).includes('Refresh failed: no network'), `the list says why: ${strings(host.render()).join(' | ')}`);

  const close = named(host.render(), 'Close Side Panel');
  assert.deepEqual([iconPaths(close), nameOf(close)], [['mods/workspace-chrome/x.svg'], 'Esc'], 'the close control is the x icon and Esc');
  const hide = ['layout.hide', { id: 'panel' }];
  await host.click(close);
  assert.deepEqual(host.runs, [hide], 'the x hides the panel');
  await host.press('escape');
  assert.deepEqual(host.runs, [hide, hide], 'Esc hides it too');
  assert.deepEqual([host.overlays, host.closedOverlays], [opened, []], 'and neither opens or closes an overlay');

  const unsaved = await inboxScene({ agents: [], cache: null });
  const board = named(unsaved.render(), 'Board');
  assert.ok(isDisabled(board), 'with no saved queue the Board button is drawn off');
  await unsaved.click(board);
  assert.deepEqual(unsaved.overlays, [], 'and takes no press');
});

// new behaviour (card #413): "single action per retro card, no duplicate Open buttons". The open retros come from the saved
// queue; a title that is not text is a retro the panel cannot read.
test('an open retro is one Needs you card whose only control opens Decisions, and a retro that cannot be read is one problem line', async () => {
  const retro = retroItem({ title: 'Week 50 retro' });
  const opens = (tree) => buttonsIn(tree).filter((button) => controlName(button) === 'Open in Decisions');
  const alone = await inboxScene({ agents: [], cache: panelCache([retro]) });
  assert.deepEqual(buttonsIn(nodeWithId(alone.render(), 'fabraik-queue-list')).map(controlName), ['Open in Decisions'], "the card's one control opens Decisions");
  const lines = strings(alone.render());
  assert.ok(['1 need you', 'Weekly retro', 'a', 'Week 50 retro'].every((line) => lines.includes(line)), `the card names its kind, project and title, and is counted: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => line.startsWith('Nobody needs you')), `no empty Needs you is claimed: ${lines.join(' | ')}`);
  await alone.click(named(alone.render(), 'Open in Decisions'));
  assert.deepEqual(alone.overlays, [viewSpec('decisions', undefined, { fresh: true })], 'Decisions opens with a fresh read');

  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const beside = (items) => inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }), cache: panelCache(items) });
  const both = await beside([retro]);
  assert.ok(strings(both.render()).includes('2 need you'), 'the hero counts the ask and the retro');
  assert.deepEqual(both.agentOrders.at(-1), ['t1'], "Herdr's agent order holds sessions only");
  both.panel.mark(retro, 'Retro closed', true, both.cx);
  assert.ok(strings(both.render()).includes('1 need you'), 'a handled retro is not counted');
  assert.deepEqual(opens(both.render()), [], 'and draws no card');

  const broken = retroItem({ key: keyOf(61), card: 61, version: versionOf(61), title: { toString: null } });
  // Its entry names no repository or card, so no card reference can name it.
  const nameless = { category: 'digest', proposals: [] };
  const mixed = await beside([broken, retro, nameless]);
  let tree;
  assert.doesNotThrow(() => { tree = mixed.render(); }, 'one unreadable retro does not stop the Inbox rendering');
  assert.equal(strings(tree).filter((line) => line.startsWith('a card 61 cannot be read: ')).length, 1, `it is one problem line: ${strings(tree).join(' | ')}`);
  assert.equal(strings(tree).filter((line) => line.startsWith('A weekly retro cannot be read: ')).length, 1, `as is the one that names no card: ${strings(tree).join(' | ')}`);
  assert.equal(opens(tree).length, 1, 'the other retro still draws');
  assert.ok(buttonOf(tree, ask.key, 'Allow once'), "as does the ask's card");
});

// new behaviour (card #413): a value that cannot be computed fails loudly, so an unread project is never "nobody".
test('the Inbox does not say nobody needs you while the saved queue has a problem', async () => {
  const agents = [herdrAgent('t1', 'working', 1), herdrAgent('t2', 'working', 2)];
  const unread = 'No session needs you. 2 running. Some projects were not read.';
  const mockup = MOCKUP.graphite;
  const cases = [
    { why: 'a read problem', cache: { ...panelCache([]), problems: ['a: could not be read'] }, lines: [unread] },
    { why: 'a problem entry', cache: panelCache([queueItem('problem', 6, { problem: 'no board' })]), lines: [unread] },
    { why: 'no problem', cache: panelCache([]), lines: ['Nobody needs you. 2 running.'], dot: mockup.done },
    { why: 'an unreadable saved queue', cache: { format: 1 }, lines: ['Queue cache unreadable: it is not a format 2 queue cache'] },
    { why: 'a queue still loading', loading: true, lines: ['Reading the queue'], dot: mockup.idle },
    { why: 'no saved queue', cache: null, lines: ['No queue read yet'], dot: mockup.idle },
  ];
  // A panel whose start-up work never runs has not loaded its saved queue.
  const unloaded = async () => Object.assign(await loadPanel(menusPrint(() => ({ items: [], problems: [] }))), { agentList: agents });
  const observed = [];
  for (const { why, cache, loading, dot } of cases) {
    const tree = Object.assign(loading ? await unloaded() : await inboxScene({ agents, cache }), GRAPHITE_SCENE).render();
    const lines = strings(tree).filter((line) => line.includes('needs you.') || line.startsWith('Queue cache unreadable')
      || line === 'Reading the queue' || line === 'No queue read yet');
    // The header's dot is the one 7 round node of the Inbox.
    const dots = [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'size') === 7);
    observed.push({ why, lines, ...(dot ? { dot: dots.map((node) => lastCall(node, 'bg')).join() } : {}) });
  }
  assert.deepEqual(observed, cases.map(({ why, lines, dot }) => ({ why, lines, ...(dot ? { dot } : {}) })));
});

// A Running row: the highest element around the session's Open that holds no other session's Open and not the section's heading.
function runningRowOf(tree, address) {
  const parents = new Map(walk(tree));
  let node = nodeWithId(tree, `fabraik-queue-go-${address}`);
  assert.ok(node, `the Open of ${address} is drawn`);
  const alone = (found) => !strings(found).includes('Running')
    && [...walk(found)].filter(([part]) => part.elementId?.startsWith('fabraik-queue-go-')).length === 1;
  while (parents.get(node) && alone(parents.get(node))) node = parents.get(node);
  return node;
}
const labelsIn = (node) => [...walk(node)].map(([found]) => labelOf(found)).filter(Boolean);
const spinnersIn = (node) => nodesOf(node, 'svg').filter((icon) => icon.path === SPINNER);
// What a row draws of its step: the step's accessible name, the native bar's value and the fill of each 4 high segment.
const stepOf = (row) => ({
  named: labelsIn(row).filter((label) => label.startsWith('Step ')),
  value: nodesOf(row, 'progress').map((bar) => lastCall(bar, 'value')),
  segments: [...walk(row)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 4 && node.kids.length === 0).map((node) => lastCall(node, 'bg')),
});
// Each step as card #413 names it, with its bar and its four segments from the plan's Visual direction: passed steps done
// (`ansi2` on Herdr's own colours), the current one working, or accent at Merging, and later ones selected.
const STEPS = {
  1: { named: ['Step 1 of 4, Started'], value: [25], segments: ['working', 'selected', 'selected', 'selected'] },
  2: { named: ['Step 2 of 4, Building'], value: [50], segments: ['ansi2', 'working', 'selected', 'selected'] },
  3: { named: ['Step 3 of 4, Proof ready'], value: [75], segments: ['ansi2', 'ansi2', 'working', 'selected'] },
  4: { named: ['Step 4 of 4, Merging'], value: [100], segments: ['ansi2', 'ansi2', 'ansi2', 'accent'] },
};
const NO_STEP = { named: [], value: [], segments: [] };
const deliveryLabel = (phase) => JSON.stringify({ phase, repo: 'o/r', pr: 589 });
// A run start as the coordinator writes it, `minutes` before the tests' clock.
const startedAgo = (minutes) => new Date(NOON_12TH - minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
// The saved queue with card 7 of board a in `column`.
const jobCache = (column) => ({ ...panelCache([]), boards: [floorBoard('a', { cards: [floorCard(7, 'Ship the report', column)] })] });
// The inbox over `count` working sessions, session n at `t<n>` in a space that opens board a's folder.
async function jobScene({ terminals, column = 'In progress', count = 1 }) {
  const sessions = Array.from({ length: count }, (_, index) => index + 1);
  const host = await inboxScene({ agents: sessions.map((n) => ({ ...herdrAgent(`t${n}`, 'working', n), program: ICONED_CLAUDE_CODE })), cache: jobCache(column) });
  host.spaceList = sessions.map((n) => herdrSpace(`space-${n}`, '/repos/a', []));
  host.terminalList = terminals;
  return host;
}

// new behaviour (card #413): "live amber spinner, thin 4-step GPUI Progress bar (Started -> Building -> Proof ready ->
// Merging), and elapsed duration". The table pairs a board column with a delivery label by hand; the step is the furthest.
test('a Running job row names its card and draws the furthest of its four steps with its duration', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {[string, string | undefined, number, string][]} */
  const cases = [
    ['Ready', undefined, 1, 'Started'],
    ['In progress', '', 2, 'Building'],
    ['Awaiting push', undefined, 3, 'Proof ready'],
    ['In review', '', 4, 'Merging'],
    ['Ready', deliveryLabel('waiting'), 3, 'Proof ready'],
    ['In progress', deliveryLabel('waiting'), 3, 'Proof ready'],
    ['In progress', deliveryLabel('stopped'), 3, 'Proof ready'],
    ['In progress', deliveryLabel('open'), 4, 'Merging'],
    ['Awaiting push', deliveryLabel('merged'), 4, 'Merging'],
    ['In review', deliveryLabel('waiting'), 4, 'Merging'],
  ];
  for (const [column, label, step, word] of cases) {
    const why = `${column} with ${label || 'no delivery label'}`;
    const fields = { 'fabraik.runstart': startedAgo(42), ...(label === undefined ? {} : { 'fabraik.delivery': label }) };
    const row = runningRowOf((await jobScene({ column, terminals: [jobTerminal('t1', fields)] })).render(), 't1');
    assert.deepEqual(stepOf(row), STEPS[step], `${why}: step ${step}`);
    assert.ok([word, '#7', 'Ship the report', '42m'].every((line) => strings(row).includes(line)), `${why}: the word, card and duration show: ${strings(row).join(' | ')}`);
    assert.ok(labelsIn(row).includes('Running for 42m'), `${why}: the duration is named`);
    assert.deepEqual(spinnersIn(row).map((icon) => [lastCall(icon, 'spin'), lastCall(icon, 'text_color')]), [[900, 'working']], `${why}: one amber spinner turns`);
    assert.deepEqual(agentMarksIn(row).map(({ label: name }) => name), ['Claude Code'], `${why}: and its runtime is marked`);
  }

  for (const [minutes, duration] of [[0.5, 'under 1m'], [192, '3h 12m']]) {
    const row = runningRowOf((await jobScene({ terminals: [jobTerminal('t1', { 'fabraik.runstart': startedAgo(minutes) })] })).render(), 't1');
    assert.ok(strings(row).includes(duration) && labelsIn(row).includes(`Running for ${duration}`), `${duration} is drawn and named: ${strings(row).join(' | ')}`);
  }

  const unlisted = runningRowOf((await jobScene({ terminals: [jobTerminal('t1', { 'fabraik.card': '99', 'fabraik.delivery': deliveryLabel('waiting') })] })).render(), 't1');
  assert.deepEqual(stepOf(unlisted), STEPS[3], 'a card on no readable board still takes its step from its delivery label');
  assert.ok(['#99', 'Card title not read'].every((line) => strings(unlisted).includes(line)), `and says its title is not read: ${strings(unlisted).join(' | ')}`);

  const plain = runningRowOf((await jobScene({ terminals: [{ ...jobTerminal('t1'), labels: {} }] })).render(), 't1');
  assert.equal(spinnersIn(plain).length, 1, 'a session that is no job has its spinner');
  assert.deepEqual(agentMarksIn(plain).map(({ label }) => label), ['Claude Code'], 'and its runtime icon');
  assert.ok(['project1', 'job 1', 'Open'].every((part) => textOf(plain).includes(part)), `and its space, tab and Open: ${textOf(plain)}`);
  assert.deepEqual(stepOf(plain), NO_STEP, 'and no bar');
  assert.ok(!['Ship the report', 'Card title not read', 'Step not read', '#'].some((part) => textOf(plain).includes(part))
    && !labelsIn(plain).some((label) => label.startsWith('Running for')), `and no card or duration: ${textOf(plain)}`);
});

// new behaviour: the coordinator blanks the delivery label before it writes the next phase, so the step kept for the run
// holds through a blank label, a broken one and a board that no longer gives one; a new run start is a new run.
test('a Running row keeps its furthest step while its delivery label is blank, and a new run starts over', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await jobScene({ terminals: [] });
  const draw = (fields) => {
    host.terminalList = [jobTerminal('t1', fields)];
    return stepOf(runningRowOf(host.render(), 't1'));
  };
  assert.deepEqual(draw({ 'fabraik.delivery': deliveryLabel('open') }), STEPS[4], 'an open pull request is Merging');
  assert.deepEqual(draw({ 'fabraik.delivery': '' }), STEPS[4], 'a blank label keeps Merging while the column is still In progress');
  assert.deepEqual(draw({ 'fabraik.delivery': '{"phase":' }), STEPS[4], 'as does a broken one in the same run');
  host.setCache(panelCache([]));
  await host.panel.load();
  assert.deepEqual(draw({ 'fabraik.delivery': '' }), STEPS[4], 'and a read that gives neither a card nor a phase');
  host.setCache(jobCache('In progress'));
  await host.panel.load();
  assert.deepEqual(draw({ 'fabraik.runstart': startedAgo(1), 'fabraik.delivery': '' }), STEPS[2], 'a new run at the same address starts at its own labels');
});

// new behaviour (card #413, hostile input): terminal labels are untrusted, so one that fails the plan's shape rules draws no
// step, its text is drawn nowhere and the row beside it is unharmed.
test('a malformed job label reads Step not read, draws no bar and leaves the other rows', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const bad = (fields) => jobTerminal('t1', fields);
  /** @type {[string, object, string][]} */
  const cases = [
    ['labels that are not an object', { ...bad(), labels: 'fabraik.role=job' }, 'fabraik.role=job'],
    ['card 0', bad({ 'fabraik.card': '0' }), '#0'],
    ['a card holding a command', bad({ 'fabraik.card': '1; rm' }), '1; rm'],
    ['a card holding markup', bad({ 'fabraik.card': '<b>7</b>' }), '<b>'],
    ['a run start in the future', bad({ 'fabraik.runstart': startedAgo(-60) }), startedAgo(-60)],
    ['an impossible run start', bad({ 'fabraik.runstart': '2026-13-40T25:00:00Z' }), '2026-13-40'],
    ['a run start on a day its month lacks', bad({ 'fabraik.runstart': '2026-02-30T00:00:00Z' }), '2026-02-30'],
    ['a delivery label that is not JSON', bad({ 'fabraik.delivery': '{"phase":' }), '{"phase"'],
    ['an unknown phase', bad({ 'fabraik.delivery': deliveryLabel('shipped') }), 'shipped'],
    ['a phase holding markup', bad({ 'fabraik.delivery': deliveryLabel('<b>merged</b>') }), '<b>'],
  ];
  for (const [why, terminal, hostile] of cases) {
    const host = await jobScene({ count: 2, terminals: [terminal, jobTerminal('t2')] });
    const tree = host.render();
    const row = runningRowOf(tree, 't1');
    assert.ok(strings(row).includes('Step not read'), `${why}: the row says its step is not read: ${strings(row).join(' | ')}`);
    assert.deepEqual(stepOf(row), NO_STEP, `${why}: and draws no bar`);
    if (hostile === '2026-02-30') assert.ok(!labelsIn(row).some((label) => label.startsWith('Running for')), `${why}: and names no duration`);
    assert.deepEqual(stepOf(runningRowOf(tree, 't2')), STEPS[2], `${why}: the row beside it draws its step`);
    const drawn = [...strings(tree), ...[...walk(tree)].flatMap(([node]) => [labelOf(node), tooltipOf(node)])].join('\n');
    assert.ok(!drawn.includes(hostile), `${why}: the label's text is drawn nowhere`);
  }

  /** @type {[string, unknown, RegExp][]} */
  const unread = [
    ['a terminal list that fails', new Error('no terminals'), /^Job steps not read: no terminals$/],
    ['an object in place of the terminal list', {}, /^Job steps not read: \S/],
    ['null in place of the terminal list', null, /^Job steps not read: \S/],
  ];
  for (const [why, terminals, cause] of unread) {
    await t.test(why, async () => {
      const host = await jobScene({ count: 2, terminals });
      assert.doesNotThrow(() => host.render(), 'the Inbox still draws');
      const tree = host.render();
      const lines = strings(tree).filter((line) => line.startsWith('Job steps not read'));
      assert.equal(lines.length, 1, 'one line says why no step is drawn');
      assert.match(lines[0], cause);
      for (const address of ['t1', 't2']) {
        const row = runningRowOf(tree, address);
        assert.equal(spinnersIn(row).length, 1, `${address}: the row still draws`);
        assert.deepEqual(stepOf(row), NO_STEP, `${address}: with no bar`);
        assert.ok(!strings(row).includes('Step not read'), `${address}: and no line of its own`);
      }
    });
  }
});

// new behaviour (card #413): a card number alone names no project, so a session whose space is not open on this
// computer takes no board's card, not even that of a board that records no folder, and neither does a space here that
// records none.
test("a Running job whose space is not open here says its card title is not read and takes no other project's card", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const here = herdrSpace('space-1', '/repos/a', []);
  // Each case's space, and the folder the one readable board records.
  /** @type {[string, object, (string | null)?][]} */
  const cases = [
    ['no space here has its id', herdrSpace('space-9', '/repos/a', [])],
    ["only another machine's space has its id", { ...here, machine: 'machine-b' }],
    ['its space and a board both record a null folder', { ...here, folder: null }, null],
    ['its space and a board both record no folder', { ...here, folder: undefined }],
  ];
  for (const [why, space, folder] of cases) {
    const cache = { ...panelCache([]), boards: [floorBoard('a', { folder, cards: [floorCard(7, 'Ship the report', 'In progress')] })] };
    const host = await jobScene({ terminals: [jobTerminal('t1', { 'fabraik.runstart': startedAgo(42) })] });
    host.setCache(cache);
    await host.panel.load();
    host.spaceList = [space];
    const tree = host.render();
    const row = runningRowOf(tree, 't1');
    assert.ok(['#7', 'Card title not read', '42m'].every((line) => strings(row).includes(line)), `${why}: the row keeps its card and duration: ${strings(row).join(' | ')}`);
    assert.ok(!strings(tree).includes('Ship the report'), `${why}: no board's card title is drawn`);
  }
});

// existing behaviour (card #413): "strictly read-only". The session's ask is one the panel cannot answer.
test('a Running row offers nothing but Open', async () => {
  const ask = waitingMenu(1, { card: '7', toolName: 'request_user_input', questions: [{ id: 'colour', ...COLOUR_QUESTION }],
    answerable: false, terminalPid: 100, terminalCreatedMs: 5 });
  const host = await inboxScene({ agents: [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX }],
    printed: () => ({ items: [ask], problems: [] }), cache: jobCache('In progress') });
  host.spaceList = [herdrSpace('space-1', '/repos/a', [])];
  host.terminalList = [{ ...jobTerminal('t1'), report: { app: 'codex', state: 'working' }, program: CODEX, pid: 100, created_ms: 5 }];
  await host.task(() => host.render());
  const controls = [...walk(runningRowOf(host.render(), 't1'))].map(([node]) => node)
    .filter((node) => ['button', 'toggle', 'switch', 'input'].includes(node.kind) || node.click !== null);
  assert.deepEqual(controls.map(controlName), ['Open'], "the row's one control is Open");
});

test('the ask folder is watched through the data folder until it exists, and a refused watch is a problem line', async () => {
  const host = await loadPanel(menusPrint(() => ({ items: [], problems: [] })), {}, { lifecycle: true });
  host.agentList = [];
  host.setCache(null);
  host.refusedWatches.set(ASKS_FOLDER, 'no such folder');
  await host.started();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.ok(host.watches.some((watch) => watch.path === `${HOME}/data` && !watch.settled), 'the data folder is watched while the ask folder cannot be');
  await host.batch(`${HOME}/data`, [`${HOME}/data/other`]);
  assert.deepEqual(commandsRun(host), ['menus'], 'a batch that does not name the ask folder reads nothing');
  host.refusedWatches.delete(ASKS_FOLDER);
  await host.batch(`${HOME}/data`, [ASKS_FOLDER]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'the batch naming the ask folder reads the menus');
  assert.ok(host.watches.some((watch) => watch.path === ASKS_FOLDER && !watch.settled), 'and the ask folder is watched again');

  const refused = await loadPanel(menusPrint(() => ({ items: [], problems: [] })), {}, { lifecycle: true });
  refused.agentList = [];
  refused.setCache(null);
  refused.refusedWatches.set(ASKS_FOLDER, 'no such folder');
  refused.refusedWatches.set(`${HOME}/data`, 'too many folders');
  await refused.started();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.ok(strings(refused.render()).includes('Waiting menus unread: too many folders'), 'a refused watch is a problem line');
});

// D2 a: the inbox's deliver ask keeps the Decisions view's safeguard, reading the decision card from the saved queue: Yes
// only where the saved merge is the version the job asked about, else the decline and the control that opens Decisions.
test('a deliver ask in the inbox offers Yes only where the saved queue holds the asked version, else Read it in Decisions', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const printed = () => ({ items: [deliver], problems: [] });
  const agents = [herdrAgent('t1', 'blocked', 1)];
  const choices = (host) => itemButtons(cardOf(host.render(), deliver.key), deliver.key).map(controlName).sort();
  const cases = [
    { why: 'no saved queue', cache: null },
    { why: 'a saved card of another version', cache: panelCache([queueItem('merge', 5, { version: CHANGED, head: '3'.repeat(40), identity: '4'.repeat(40) })]), line: (found) => /not the version the job asked about/i.test(found) },
    { why: 'an unreadable saved queue', cache: { format: 1 }, line: (line) => line.startsWith('Queue cache unreadable') },
  ];
  for (const { why, cache, line } of cases) {
    const host = await inboxScene({ agents, printed, cache });
    assert.deepEqual(choices(host), ['No, put aside', READ_IN_DECISIONS, 'Retry'], `${why}: the decline, Retry and Read it in Decisions, no Yes`);
    assert.deepEqual(nodesOf(cardOf(host.render(), deliver.key), 'input'), [], `${why}: no chat field`);
    if (line) assert.equal(strings(host.render()).filter(line).length, 1, `${why}: one line says why`);
    await host.click(buttonOf(host.render(), deliver.key, READ_IN_DECISIONS));
    assert.deepEqual(host.overlays, [viewSpec('decisions', undefined, { fresh: true })], `${why}: the control opens Decisions over the window`);
  }
  const matching = panelCache([queueItem('merge', 5, { ...DELIVER_VERSION })]);
  const host = await inboxScene({ agents, printed, cache: null });
  host.setCache(matching);
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  assert.deepEqual(choices(host), ['No, put aside', sendName(5), 'Yes, deliver'], 'a saved card of the asked version, read at its batch, offers Yes and the chat field');
  assert.equal(nodesOf(cardOf(host.render(), deliver.key), 'input').length, 1, 'one chat field');
  assert.deepEqual(commandsRun(host), ['menus', 'refresh'], 'the ask runs one refresh, and reading the saved queue runs no command');
});

test('the saved queue folder is watched again before each load of it, so a write during that load reaches the deliver menus', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache: null });
  let release;
  host.cacheGate = new Promise((resolve) => { release = resolve; });
  host.setCache(panelCache([]));
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  assert.ok(host.watches.some((watch) => watch.path === QUEUE_FOLDER && !watch.settled), 'while the load a batch started is pending, the saved queue folder is watched');
  host.setCache(panelCache([queueItem('merge', 5, { ...DELIVER_VERSION })]));
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  host.cacheGate = null;
  release();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(itemButtons(cardOf(host.render(), deliver.key), deliver.key).map(controlName).sort(), ['No, put aside', sendName(5), 'Yes, deliver'],
    'the write made during that load is read by a later one');
});

test('the Decisions rail draws every waiting item once, grouped by repository in queue order within its section', async () => {
  const items = [
    inRepository('a', 'suggested', 7, { scope: 'Build the thing.' }),
    inRepository('b', 'question', 3),
    inRepository('d', 'failure', 2),
    inRepository('a', 'merge', 5),
    inRepository('b', 'usage-limit', 9),
    { category: 'problem', repository: '/repos/c', problem: 'corrupt record' },
    digestEntry,
  ];
  const boards = ['b', 'c', 'a'].map((folder) => ({ repository: `/repos/${folder}`, cards: [] }));
  // Each rail section heading, repository heading and row, in drawn order.
  const drawnOrder = (tree) => {
    const nodes = railNodes(tree);
    const rows = nodes.filter((node) => node.elementId?.startsWith('fabraik-queue-row:'));
    const inRows = new Set(rows.flatMap((row) => [...walk(row)].map(([node]) => node)));
    return nodes.flatMap((node) => {
      if (rows.includes(node)) return [node.elementId.slice('fabraik-queue-row:'.length)];
      return inRows.has(node) ? [] : node.kids.filter((kid) => ['Holding up work', 'When you can', 'Handled', 'a', 'b', 'c', 'd'].includes(kid));
    });
  };
  const holding = ['Holding up work', 'b', '/repos/b#3', '/repos/b#9', 'a', '/repos/a#5'];
  const expected = [...holding, 'When you can', 'a', '/repos/a#7', 'd', '/repos/d#2'];

  const host = await decisionsScene({ ...panelCache(items), boards });
  assert.deepEqual(drawnOrder(host.render()), expected, 'each section groups its cards by repository in queue order, each card once; c waits on nothing so has no heading');

  await selectCard(host, '/repos/d#2');
  await host.click(buttonOf(host.render(), '/repos/d#2', 'Dismiss'));
  assert.deepEqual(drawnOrder(host.render()), [...holding, 'When you can', 'a', '/repos/a#7'], 'a handled card leaves its section');

  const unboarded = await decisionsScene(panelCache(items));
  assert.deepEqual(drawnOrder(unboarded.render()), expected, 'without boards the rail keeps the same order');
});

test('a Decisions card answers through its command and names a refusal', async () => {
  const suggested = queueItem('suggested', 8, { scope: 'Build the thing.' });
  const presses = [
    { item: queueItem('merge', 5), press: 'Put aside', expected: ['act', keyOf(5), 'park', versionOf(5)] },
    { item: queueItem('merge', 5), answer: 'yes', press: sendName(5), expected: ['act', keyOf(5), 'answer', versionOf(5), 'yes'] },
    { item: queueItem('question', 6, { answerable: true }), answer: 'Blue.', press: sendName(6), expected: ['act', keyOf(6), 'answer', versionOf(6), 'Blue.'] },
    { item: suggested, press: 'Accept card', expected: ['act', keyOf(8), 'keep', versionOf(8)] },
    { item: suggested, press: 'Reject', expected: ['act', keyOf(8), 'drop', versionOf(8)] },
  ];
  for (const { item, answer, press, expected } of presses) {
    const decisions = await decisionsScene(panelCache([item]));
    if (answer !== undefined) decisions.type(boxOf(decisions.render(), `Answer to card ${item.card}`), answer);
    // A send is found by its label, which names its card; each scene holds the one item.
    await decisions.click(named(decisions.render(), press));
    assert.deepEqual(ran(decisions), [queueCall(...expected)], `${press}: the Decisions card runs its command`);
  }

  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  const refusedWith = { code: 1, stdout: '', stderr: `${refusal}\n` };
  const refused = await decisionsScene(panelCache([queueItem('merge', 5)]), refusedWith);
  await refused.click(buttonOf(refused.render(), keyOf(5), 'Put aside'));
  const tree = refused.render();
  assert.ok(strings(tree).includes(`Put aside failed: ${refusal}`), `the refusal names its button: ${strings(tree).join(' | ')}`);
  assert.ok(!strings(tree).includes('Put aside; the queue confirms on its next read'), 'a refused answer leaves no receipt');
  buttonOf(tree, keyOf(5), 'Put aside');

  const unsent = await decisionsScene(panelCache([queueItem('merge', 5)]), refusedWith);
  unsent.type(boxOf(unsent.render(), 'Answer to card 5'), 'yes');
  await unsent.click(named(unsent.render(), sendName(5)));
  const kept = unsent.render();
  assert.ok(strings(kept).includes('Send answer failed: the queue refused it'), `the refused answer names the send: ${strings(kept).join(' | ')}`);
  assert.ok(!strings(kept).includes(RELAYED), 'a refused answer leaves no receipt');
  assert.equal(boxOf(kept, 'Answer to card 5').state.value(), 'yes', 'a refused answer keeps its words');
});

test('a handled Decisions card stays a receipt under Handled today once the read confirms it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const parked = 'Put aside; the queue confirms on its next read';
  const items = [queueItem('merge', 5), queueItem('merge', 6), queueItem('failure', 10)];
  const undos = (tree) => buttonsIn(tree).filter((button) => nameOf(button) === 'Undo');
  const host = await decisionsScene(panelCache(items));
  assert.deepEqual(rowKeys(host.render()), [keyOf(5), keyOf(6), keyOf(10)]);

  await selectCard(host, keyOf(6));
  await host.click(buttonOf(host.render(), keyOf(6), 'Put aside'));
  assert.deepEqual(rowKeys(host.render()), [keyOf(5), keyOf(10)], 'the handled card leaves the waiting cards');
  await openHandled(host);
  let tree = host.render();
  assert.deepEqual(receiptsOf(tree), ['a card 6, a6'], 'the handled card is its receipt, under Handled today');
  assert.ok(strings(tree).includes(parked), `the receipt says what was done: ${strings(tree).join(' | ')}`);
  assert.deepEqual(itemButtons(tree, keyOf(6)), [], 'a written answer leaves no control, Undo included');

  t.mock.timers.setTime(NOON_12TH + 60_000);
  await openWaiting(host);
  await selectCard(host, keyOf(10));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  await openHandled(host);
  tree = host.render();
  assert.deepEqual(receiptsOf(tree), ['a card 10, a10', 'a card 6, a6'], 'newest first');
  assert.equal(undos(tree).length, 1, 'only the local mark has Undo');
  await host.click(buttonOf(tree, keyOf(10), 'Undo'));
  assert.deepEqual(receiptsOf(host.render()), ['a card 6, a6']);
  await openWaiting(host);
  assert.deepEqual(rowKeys(host.render()), [keyOf(5), keyOf(10)], 'Undo restores the card to its section');

  host.setCache(panelCache(items));
  await readCache(host);
  await openHandled(host);
  tree = host.render();
  assert.deepEqual(receiptsOf(tree), ['a card 6, a6'], 'a reread of the same cache keeps the receipt');
  assert.ok(strings(tree).includes(parked));

  await reload(host, [items[0], items[2]]);
  await openHandled(host);
  tree = host.render();
  assert.deepEqual(receiptsOf(tree), ['a card 6, a6'], 'a read without the card keeps its receipt for the day');
  assert.ok(strings(tree).includes(parked));
});

test("the Decisions empty state counts the day's handled decisions after the read confirms them", async (t) => {
  const yesterday = new Date(2026, 10, 11, 12).getTime();
  const today = new Date(2026, 10, 12, 12).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: yesterday });
  const left = [queueItem('question', 7), queueItem('failure', 10)];
  const host = await decisionsScene(panelCache([queueItem('merge', 5), ...left]));
  const waiting = () => topCounts(host.render())[0]?.text;
  // The empty state's own line, drawn only while nothing waits.
  const handled = () => strings(host.render()).filter((line) => line.startsWith('You handled ')).map((line) => line.split('.')[0]);
  const dismiss = async (card) => {
    await selectCard(host, keyOf(card));
    await host.click(buttonOf(host.render(), keyOf(card), 'Dismiss'));
  };
  assert.equal(waiting(), '3 waiting');

  await selectCard(host, keyOf(5));
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  assert.equal(waiting(), '2 waiting');
  await reload(host, left);
  assert.equal(waiting(), '2 waiting', 'the handled card stays out of the waiting count after the read confirms it');

  await dismiss(10);
  assert.equal(waiting(), '1 waiting');
  await openHandled(host);
  await host.click(buttonOf(host.render(), keyOf(10), 'Undo'));
  assert.equal(waiting(), '2 waiting', 'Undo returns it to the waiting count');
  await openWaiting(host);
  await reload(host, []);
  assert.deepEqual(handled(), ['You handled 1 card today'], 'the confirmed card stays counted and Undo uncounted the other');
  await openHandled(host);
  assert.deepEqual([switchNames(host.render()), receiptsOf(host.render())], [['Waiting (0)', 'Handled today (1), current list'], ['a card 5, a5']],
    'the confirmed card stays listed under Handled today');
  await openWaiting(host);

  await reload(host, [queueItem('failure', 10)]);
  await dismiss(10);
  await reload(host, []);
  assert.deepEqual(handled(), ['You handled 2 cards today'], 'each handled card stays counted after the read confirms it');
  await openHandled(host);
  assert.deepEqual(receiptsOf(host.render()).sort(), ['a card 10, a10', 'a card 5, a5'], 'and listed');
  await openWaiting(host);

  t.mock.timers.setTime(today);
  await reload(host, []);
  assert.equal(waiting(), '0 waiting');
  assert.deepEqual(handled(), [], "a load on a later day drops the earlier day's handled cards");
});

// new behaviour: the middle of the top bar. The counts are worked by hand from each fixture and the roles are the plan's
// Visual direction: waiting in blocked and running in working, each idle at zero, merged today in done, and idle where unread.
test('the top bar counts waiting, running and merged today, and says not read for a count it cannot make', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  const merge = (sha, at) => ({ sha, at, subject: `Merged ${sha}` });
  const boardA = floorBoard('a', { merged: [merge('m1', localTime(12, 1)), merge('m0', localTime(11, 23))] });
  const boardB = floorBoard('b', { merged: [merge('m2', localTime(12, 2)), merge('m3', localTime(12, 3)), merge('m4', localTime(12, 4))] });
  const items = [inRepository('a', 'merge', 1), inRepository('b', 'merge', 2), inRepository('a', 'question', 3)];
  const agents = [herdrAgent('t1', 'working', 1), herdrAgent('t2', 'working', 2), herdrAgent('t3', 'blocked', 3)];
  const cacheOf = (fields = {}) => ({ ...panelCache(items), boards: [boardA, boardB], ...fields });
  const sceneOf = async (props, cache, agentList = agents) => {
    const host = await loadPanel(OK, props);
    Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' }, agentList });
    host.setCache(cache);
    await host.panel.load();
    return host.render();
  };
  const read = (tree) => topCounts(tree).map(({ text, role }) => [text, role]);
  const cases = [
    { why: 'all read', cache: cacheOf(),
      counts: [['3 waiting', mockup.blocked], ['2 running', mockup.working], ['4 merged today', mockup.done]] },
    { why: 'a project problem', cache: cacheOf({ problems: ['a: could not be read'] }),
      counts: [['waiting not read', mockup.idle], ['2 running', mockup.working], ['4 merged today', mockup.done]] },
    { why: 'an unreadable session', cache: cacheOf(), agentList: [...agents, /** @type {any} */ ({ address: 't4' })], // any because a record missing its fields is the unreadable session
      counts: [['3 waiting', mockup.blocked], ['running not read', mockup.idle], ['4 merged today', mockup.done]] },
    { why: 'one unread merge list', cache: cacheOf({ boards: [boardA, { ...boardB, merged: null }] }),
      counts: [['3 waiting', mockup.blocked], ['2 running', mockup.working], ['merged today not read', mockup.idle]] },
    { why: "yesterday's read", cache: cacheOf({ refreshedAt: localTime(11, 12) }),
      counts: [['3 waiting', mockup.blocked], ['2 running', mockup.working], ['merged today not read', mockup.idle]] },
    { why: 'nothing to count', cache: cacheOf({ items: [], boards: [floorBoard('a')] }), agentList: [],
      counts: [['0 waiting', mockup.idle], ['0 running', mockup.idle], ['0 merged today', mockup.done]] },
  ];
  const observed = [];
  for (const { why, cache, agentList } of cases) observed.push({ why, counts: read(await sceneOf(DECISIONS, cache, agentList)) });
  assert.deepEqual(observed, cases.map(({ why, counts }) => ({ why, counts })));

  const decisions = await sceneOf(DECISIONS, cacheOf());
  for (const [index, [count, word]] of [['3', 'waiting'], ['2', 'running'], ['4', 'merged today']].entries()) {
    const { group, dot } = topCounts(decisions)[index];
    assert.ok(lastCall(dot, 'rounded') >= 3.5 || called(dot, 'rounded_full').length > 0, `${word}: the dot is round`);
    const number = pathTo(group, count);
    assert.equal(colourOf(group, count), mockup.foreground, `${word}: the number is in the foreground`);
    assert.ok(number.some((node) => called(node, 'font_semibold').length > 0), `${word}: the number is semibold`);
    assert.deepEqual(number.flatMap((node) => called(node, 'font_family')).at(-1), ['Fira Code'], `${word}: the number is monospace`);
    const drawn = strings(group).find((text) => text.trim() === word);
    assert.ok(drawn, `${word}: the word is drawn apart from its number`);
    assert.equal(colourOf(group, drawn), mockup.muted, `${word}: the word is muted`);
  }
  const header = headerOf(decisions);
  const dots = strings(header).filter((text) => text.trim() === '·');
  assert.equal(dots.length, 2, 'a middle dot stands between each pair of counts');
  assert.equal(colourOf(header, dots[0]), mockup.dim, 'the middle dot is dim');

  // The Floor view draws the same running and merged today, on its Floor button and over its Merged today column.
  const pillOf = (tree) => [...walk(nodeWithId(tree, 'fabraik-queue-view-tab-floor'))].map(([node]) => node)
    .filter((node) => lastCall(node, 'h') === 18).map(flatText);
  const mergedHead = (tree) => strings(nodeWithId(tree, `${FLOOR_ID}head-6`)).slice(1);
  const floor = await sceneOf(FLOOR, cacheOf());
  assert.deepEqual(read(floor), cases[0].counts, 'the Floor view counts the same');
  assert.deepEqual([pillOf(floor), mergedHead(floor)], [['2'], ['4']], 'the Floor button and the Merged today column draw those counts');
  const partial = await sceneOf(FLOOR, cases[3].cache);
  assert.deepEqual([topCounts(partial)[2]?.text, mergedHead(partial)], ['merged today not read', []], 'neither counts an unread merge list');
});

// new behaviour: while any project of the read cannot be read, the top bar never draws a partial merged today number.
test('the top bar says merged today is not read while any project of the read cannot be read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  const boardA = floorBoard('a', { merged: [{ sha: 'm1', at: localTime(12, 1), subject: 'Merged m1' }] });
  const notRead = ['merged today not read', mockup.idle];
  const cases = [
    { why: 'every project read', boards: [boardA, floorBoard('b')], count: ['1 merged today', mockup.done] },
    { why: 'an unreadable board', boards: [boardA, floorBoard('b', { unreadable: 'the board could not be read' })], count: notRead },
    { why: 'an entry that is not a project', boards: [boardA, {}], count: notRead },
    { why: 'no list of boards', boards: undefined, count: notRead },
    { why: 'no board beside a read problem', boards: [], fields: { problems: ['a: could not be read'] }, count: notRead },
    { why: 'an unread digest', boards: [boardA, floorBoard('b')], fields: { digestUnread: ['/repos/old'] }, count: notRead },
    { why: "a board's own problem", boards: [boardA, floorBoard('b', { problems: ['its project roster could not be read: x'] })], count: notRead },
    { why: 'one board twice', boards: [boardA, boardA], count: notRead },
  ];
  const observed = [];
  for (const { why, boards, fields } of cases) {
    const host = await loadPanel(OK, DECISIONS);
    Object.assign(host, GRAPHITE_SCENE);
    host.setCache({ ...panelCache([]), boards, ...fields });
    await host.panel.load();
    const { text, role } = topCounts(host.render())[2] ?? {};
    observed.push({ why, count: [text, role] });
  }
  assert.deepEqual(observed, cases.map(({ why, count }) => ({ why, count })));
});

// The Decisions rail, selection, chips and detail pane (card #112, plan S3). The expectations are written by hand from the
// card's criteria, owner decisions 1 and 2 and the Decisions section of DESIGN-SYSTEM-VIEWS.md, never read off the panel: the
// rail has two sections, "Holding up work" (merges, questions, usage-limit stops and waiting menus) and "When you can"
// (suggested cards and failed runs), each in queue order; a kind chip takes the Inbox's role for its kind; one card is
// selected and drawn whole in the pane, its title at 18; j and k move the selection.
const RAIL_NAMES = ['Holding up work', 'When you can', 'Handled'];
const HOLDING = 'Holding up work';
const WHEN_YOU_CAN = 'When you can';
const RAIL_TITLES = ['Plan the thing', 'Which database', 'Build broke', 'Ship the report', 'Colour', 'Limit hit'];
// A card of the project `folder`, whose title is its own words.
const titled = (folder, category, card, title, fields) => inRepository(folder, category, card, { title, ...fields });
// The six kinds across two projects, in queue order.
const railItems = () => [
  titled('a', 'suggested', 7, 'Plan the thing', { scope: 'Build the thing.' }),
  titled('b', 'question', 3, 'Which database'),
  titled('b', 'failure', 2, 'Build broke'),
  titled('a', 'merge', 5, 'Ship the report'),
  waitingMenu(1, { card: '4', questions: [SINGLE_QUESTION] }),
  titled('b', 'usage-limit', 9, 'Limit hit'),
];

// The rail's rows by section, in drawn order: a button holding one of `titles` is a row of the section whose heading
// came last before it.
function railOf(tree, titles = RAIL_TITLES) {
  /** @type {Record<string, string[]>} */
  const rail = {};
  let section = /** @type {string | null} */ (null);
  for (const [node] of walk(tree)) {
    const heading = RAIL_NAMES.find((name) => node.kids.includes(name));
    if (heading !== undefined) {
      section = heading;
      rail[section] = [];
      continue;
    }
    const title = node.kind === 'button' ? titles.find((found) => flatText(node).includes(found)) : undefined;
    if (title !== undefined && section !== null) rail[section].push(title);
  }
  return rail;
}

// Each title the tree draws outside every button, which is where the detail pane draws it, since a rail row is a button,
// with the size and weight it is drawn in.
function paneTitles(tree, titles = RAIL_TITLES) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  return [...parents.keys()].filter((node) => !inButtons.has(node)).flatMap((node) => node.kids.filter((kid) => titles.includes(kid)).map((title) => {
    const chain = [];
    for (let up = node; up; up = parents.get(up)) chain.unshift(up);
    return {
      title,
      size: chain.flatMap((found) => called(found, 'text_size')).at(-1)?.[0],
      semibold: chain.some((found) => called(found, 'font_semibold').length > 0),
    };
  }));
}
// The title of the card the pane draws.
function selectedTitle(tree, titles = RAIL_TITLES) {
  const drawn = paneTitles(tree, titles);
  assert.equal(drawn.length, 1, `the pane draws one card's title, found ${JSON.stringify(drawn)}`);
  return drawn[0].title;
}
// A key press with the modifiers held, delivered to the view's root as the host does.
const pressWith = (host, key, modifiers = {}) => host.task((cx) => {
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  root.keyDown({ key, keystroke: key, key_char: key, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...modifiers } }, cx);
});

// new behaviour
test('the Decisions rail splits the waiting cards into Holding up work and When you can, each grouped by repository', async () => {
  const host = await decisionsScene(panelCache(railItems()));
  assert.deepEqual(railOf(host.render()), {
    [HOLDING]: ['Which database', 'Limit hit', 'Ship the report', 'Colour'],
    [WHEN_YOU_CAN]: ['Plan the thing', 'Build broke'],
  }, 'merges, questions, usage-limit stops and menus hold up work; suggested cards and failures wait; each section groups them by repository, in queue order');

  const onlyMerge = await decisionsScene(panelCache([titled('a', 'merge', 5, 'Ship the report')]));
  assert.deepEqual(railOf(onlyMerge.render()), { [HOLDING]: ['Ship the report'] }, 'a section with no card is not drawn');
  const onlySuggested = await decisionsScene(panelCache([titled('a', 'suggested', 7, 'Plan the thing', { scope: 'Build the thing.' })]));
  assert.deepEqual(railOf(onlySuggested.render()), { [WHEN_YOU_CAN]: ['Plan the thing'] }, 'a section with no card is not drawn');
});

// new behaviour: muted on selected falls under 4.5:1 in Paper, so the selected row's secondary text is foreground.
test('the selected rail row draws its meta line and wait time in foreground, and other rows keep them muted', async () => {
  const host = await decisionsScene(panelCache(railItems()));
  await selectCard(host, keyOf(7));
  const tree = host.render();
  const secondaryColours = (key) => {
    const row = railRowOf(tree, key);
    assert.ok(row, `the rail row of ${key} is drawn`);
    const reference = strings(row).find((line) => /(card |#)\d+\b/.test(line));
    assert.ok(reference !== undefined && strings(row).includes('Wait time not recorded'), `the reference and wait time of ${key} are found: ${strings(row).join(' | ')}`);
    return [colourOf(row, 'Wait time not recorded'), colourOf(row, reference)];
  };
  assert.deepEqual(secondaryColours(keyOf(7)), ['foreground', 'foreground'], 'the selected row draws its wait time and meta line in the foreground');
  assert.deepEqual(secondaryColours(keyOf(5)), ['muted', 'muted'], 'an unselected row keeps them muted');
});

// new behaviour
test('a rail row marks its agent by icon alone, and by its name where Herdr gives no icon', async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [floorBoard('a', { cards: [
    floorCard(5, 'Claude card', 'In review', { claim: claimed('Claude Code') }),
    floorCard(6, 'Gemini card', 'In review', { claim: claimed('Gemini') }),
    floorCard(7, 'Unclaimed card', 'In review'),
  ] })];
  const host = await decisionsAgentScene([5, 6, 7].map((card) => queueItem('question', card, { answerable: true })), boards);
  const tree = host.render();
  const [claude, gemini, unclaimed] = [5, 6, 7].map((card) => railRowOf(tree, keyOf(card)));
  assert.ok(claude && gemini && unclaimed, 'each card has its rail row');
  assert.deepEqual(agentMarksIn(claude), [{ kind: 'svg', path: 'icons/claude.svg', label: 'Claude' }],
    "the Claude Code row draws the Claude icon, labelled with its name");
  const mark = markOf(claude, 'icons/claude.svg');
  assert.deepEqual(mark.sizes, [13], 'the icon is 13');
  assert.equal(mark.tooltip, 'Claude', "the icon's tooltip is the agent's name");
  const referenceOf = (row, card) => strings(row).find((line) => new RegExp(`^(a )?(card |#)${card}$`).test(line));
  const reference = referenceOf(claude, 5);
  assert.ok(reference, `the row draws its reference alone: ${strings(claude).join(' | ')}`);
  assert.ok(!strings(claude).some((line) => line.includes('Claude')), `no string of the row spells the runtime out: ${strings(claude).join(' | ')}`);
  const order = [...walk(claude)].map(([node]) => node);
  assert.ok(order.indexOf(mark.icon) < order.indexOf(pathTo(claude, reference).at(-1)), 'the icon comes before the reference');
  for (const [row, card, runtime] of [[gemini, 6, 'Gemini'], [unclaimed, 7, 'Agent unknown']]) {
    assert.ok(strings(row).includes(runtime), `${runtime} is drawn on its own: ${strings(row).join(' | ')}`);
    assert.ok(referenceOf(row, card), `beside the reference of card ${card}: ${strings(row).join(' | ')}`);
    assert.deepEqual(agentMarksIn(row), [], `${runtime}: no icon is drawn`);
  }
});

// new behaviour: the mockup draws an unselected rail row on `raised` with a `border` outline and a 3 wide rule in its kind's role,
// tinting it `hover` under the pointer, on a `surface` rail whose section headings are `dim`. Roles by name: the stub gives no known theme.
test("a Decisions rail row rests on raised with its kind's 3 wide rule and goes hover under the pointer, on a surface rail", async () => {
  const host = await decisionsScene(panelCache(railItems()));
  await selectCard(host, keyOf(7));
  const tree = host.render();
  const rail = [...walk(tree)].find(([node]) => node.elementId === 'fabraik-queue-rail')?.[1];
  assert.ok(rail, 'the rail is drawn');
  assert.equal(called(rail, 'bg').at(-1)?.[0], 'surface', 'the rail is on surface');
  // The stub's dim is muted, as Herdr draws it where no known theme is shown.
  assert.equal(colourOf(tree, WHEN_YOU_CAN), 'muted', 'the section heading is dim');
  const hovered = (node) => called(node, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  for (const [card, role] of [[3, 'ansi5'], [2, 'blocked'], [5, 'ansi2'], [9, 'working']]) {
    const row = railRowOf(tree, railItems().find((item) => item.card === card).key);
    assert.ok(row, `the rail row of card ${card} is drawn`);
    assert.equal(called(row, 'bg').at(-1)?.[0], 'raised', `card ${card}: the row rests on raised`);
    assert.equal(called(row, 'border_color').at(-1)?.[0], 'border', `card ${card}: the row is outlined in border`);
    const rule = [...walk(row)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));
    assert.ok(rule, `card ${card}: the row has its 3 wide rule`);
    assert.equal(called(rule, 'bg').at(-1)?.[0], role, `card ${card}: the rule is ${role}`);
    assert.ok(hovered(row).some(([name, args]) => name === 'bg' && args[0] === 'hover'), `card ${card}: the row goes hover under the pointer`);
  }
});

// new behaviour: the Merged today bar sits on `surface` under 1 of `border`; a chip is 200 by 24 on `raised` outlined in
// `muted`, its reference muted and monospace and its title cut; an open row's time is muted and its title whole; an unseen
// merge has a 6 round dot in `done` and no New chip. Roles by name: the stub's done is ansi2. An open row's title is 1.35
// lines high with 3 above and below, so a wrapped one is not squeezed into its 24; a chip's title has no line height of its
// own. Card #414, claim 9.1.
test('the Merged today bar sits on surface with muted references and row times, and marks each unseen merge with a 6 round done dot', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await decisionsScene(mergeCache());
  const tree = host.render();
  const line = mergedLineOf(tree);
  const parents = new Map(walk(tree));
  let bar = line;
  while (bar && called(bar, 'border_t').length === 0) bar = parents.get(bar);
  assert.ok(bar, 'the bar has its rule above');
  assert.deepEqual([called(bar, 'border_t').at(-1), lastCall(bar, 'border_color'), lastCall(bar, 'bg'), lastCall(line, 'px')], [[1], 'border', 'surface', 14]);
  const dotsOf = (node) => [...walk(node)].map(([found]) => found)
    .filter((found) => (lastCall(found, 'size') === 6 || (lastCall(found, 'w') === 6 && lastCall(found, 'h') === 6)) && lastCall(found, 'bg') === 'ansi2');
  const assertDot = (opener, what) => {
    const dots = dotsOf(opener);
    assert.equal(dots.length, 1, `${what}: one 6 done dot`);
    assert.ok(lastCall(dots[0], 'rounded') >= 3 || called(dots[0], 'rounded_full').length > 0, `${what}: the dot is round`);
    assert.ok(!strings(opener).includes('New'), `${what}: no New chip`);
  };
  const cut = (opener, text) => pathTo(opener, text).some((node) => called(node, 'truncate').length + called(node, 'text_ellipsis').length > 0);
  const chips = [['a #12', 'Show the report'], ['a #13', 'Mark it seen']];
  const titleLineOf = (opener, title) => lastCall(pathTo(opener, title).at(-1), 'line_height');
  for (const [at, merge] of MERGES.entries()) {
    const [reference, title] = chips[at];
    const chip = digestOpener(line, merge);
    assert.ok(chip, `${merge.subject} is a chip of the line`);
    assert.deepEqual(['w', 'h', 'px', 'rounded', 'bg', 'border_color', 'text_size'].map((name) => lastCall(chip, name)),
      [200, 24, 8, 5, 'raised', 'muted', 11.5], `${merge.subject}: its chip`);
    assert.equal(colourOf(chip, reference), 'muted', `${merge.subject}: its reference is muted`);
    assert.ok(pathTo(chip, reference).some((node) => called(node, 'font_family').length > 0), `${merge.subject}: its reference is monospace`);
    assert.ok(cut(chip, title), `${merge.subject}: its title is cut`);
    assert.equal(titleLineOf(chip, title), undefined, `${merge.subject}: its chip's title has no line height of its own`);
    assertDot(chip, `${merge.subject}, chip`);
  }
  await pressMergedBar(host);
  const open = host.render();
  for (const [at, merge] of MERGES.entries()) {
    const [, title] = chips[at];
    const row = digestOpener(open, merge);
    assert.ok(row, `${merge.subject} is a row`);
    assert.equal(colourOf(row, merge.time), 'muted', `${merge.subject}: its time is muted`);
    assert.ok(!cut(row, title), `${merge.subject}: its title is whole`);
    assert.deepEqual([titleLineOf(row, title), lastCall(row, 'py'), lastCall(row, 'min_h')], [1.35, 3, 24],
      `${merge.subject}: its row's line height, padding and least height`);
    assertDot(row, `${merge.subject}, row`);
  }
});

// new behaviour: the Merged today bar. Today's merges are worked by hand from each project's list, newest first and project
// by project; a subject ending "(#12)" gives the reference "a #12", any other the first seven of its commit, and only that
// ending leaves the title. An open bar stays open through Clear and closes when a read has no merge today, and only a new
// measured width asks for a redraw. Card #414, claim 9.1.
test("the Merged today bar counts today's merges as the header does, opens to each and keeps them when Clear removes their dots", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merge = (folder, sha, subject, at) => ({ folder, sha: sha.repeat(40), subject, at, key: `/repos/${folder}@${sha.repeat(40)}` });
  const a2 = merge('a', 'f', 'Mark it seen', localTime(12, 9, 20));
  const a1 = merge('a', '1', 'Show the report (#12)', localTime(12, 9, 5));
  const b2 = merge('b', '2', 'Count them (#9)', localTime(12, 10, 30));
  const b1 = merge('b', '3', 'Tidy the rows (#7)', localTime(12, 10));
  const [oldA, oldB] = [merge('a', '4', 'Old work (#3)', localTime(11, 9)), merge('b', '5', 'Older work (#2)', localTime(11, 8))];
  const listed = ({ sha, at, subject }) => ({ sha, at, subject });
  const cacheOf = (todayA, todayB, digest) => ({
    ...panelCache(digest.map((found) => ({ category: 'digest', repository: `/repos/${found.folder}`, ...listed(found) }))),
    fetchedAt: localTime(12, 8), refreshedAt: localTime(12, 11, 30),
    boards: [floorBoard('a', { merged: [...todayA, oldA].map(listed) }), floorBoard('b', { merged: [...todayB, oldB].map(listed) })],
  });
  // b1 is read already and b2 is not in the digest, so only a2 and a1 carry a dot; the digest holds five merges, four are of today.
  const cache = cacheOf([a2, a1], [b2, b1], [a2, a1, b1, oldA, oldB]);
  const cleared = { ...cache, items: [] };
  const expected = [
    { found: a2, ref: 'a fffffff', title: 'Mark it seen', time: '09:20', dot: true },
    { found: a1, ref: 'a #12', title: 'Show the report', time: '09:05', dot: true },
    { found: b2, ref: 'b #9', title: 'Count them', time: '10:30', dot: false },
    { found: b1, ref: 'b #7', title: 'Tidy the rows', time: '10:00', dot: false },
  ];
  const ids = expected.map(({ found }) => `${DIGEST_ID}${found.key}`);
  const sceneOf = (saved = cache) => seenScene(DECISIONS, saved, OK, { [SEEN_KEY]: { [b1.key]: SEEN_NOW } });
  const openersIn = (node) => buttonsIn(node).filter((button) => button.elementId?.startsWith(DIGEST_ID));
  const idsIn = (node) => openersIn(node).map((button) => button.elementId);
  const squeezed = (node) => flatText(node).replace(/\s+/g, '');
  const dotted = (button) => [...walk(button)].some(([node]) => (lastCall(node, 'size') === 6 || (lastCall(node, 'w') === 6 && lastCall(node, 'h') === 6))
    && lastCall(node, 'bg') === 'ansi2');
  const clearOf = (tree) => buttonsIn(mergedLineOf(tree)).find((button) => (labelOf(button) ?? nameOf(button)) === 'Clear (c)');
  const assertNewControl = (button, what) => {
    assertControl(button, what);
    assert.ok(declared(button).some(([name, [colour]]) => name === 'border_color' && ['muted', 'accent', 'foreground'].includes(colour)),
      `${what} has a focus outline`);
  };

  const host = await sceneOf();
  let tree = host.render();
  assert.equal(topCounts(tree)[2]?.text, '4 merged today');
  const line = mergedLineOf(tree);
  const name = mergedName(tree);
  assert.ok(name && buttonsIn(line).includes(name), 'the name button is on the line');
  assert.equal(flatText(name), 'Merged today (4)');
  assert.equal(iconPaths(name).length, 1, 'the name button has its chevron');
  assert.ok(labelOf(name).includes('Merged today (4)') && /\b(closed|collapsed)\b/i.test(labelOf(name)), `it says it is closed: ${labelOf(name)}`);
  const headerRead = [...walk(headerOf(tree))].map(([node]) => flatText(node)).find((text) => /^Read at \d\d:\d\d$/.test(text));
  assert.equal(headerRead, 'Read at 11:30');
  assert.ok(flatText(line).includes(headerRead), `the line draws the header's time: ${flatText(line)}`);
  assert.ok(!flatText(line).includes('08:00'), 'the line does not draw the fetch time');
  assert.deepEqual(idsIn(line), ids, 'every merge of today is a chip, before any measure, and no other');
  assert.deepEqual(idsIn(tree), ids, 'the bar starts closed');
  for (const [at, chip] of openersIn(line).entries()) {
    const { found, ref, title, time, dot } = expected[at];
    assert.equal(squeezed(chip), `${ref}${title}`.replace(/\s+/g, ''), `${found.subject}: reference and short title`);
    assert.equal(dotted(chip), dot, `${found.subject}: its dot`);
    const label = labelOf(chip);
    assert.equal(label.startsWith('Not seen, '), dot, `${found.subject}: ${label}`);
    const rest = label.replace(/^Not seen, /, '');
    assert.ok(rest.startsWith(found.folder) && rest.indexOf(found.subject) > 0 && rest.indexOf(time) > rest.indexOf(found.subject),
      `${found.subject}: named by folder, subject and time: ${label}`);
    const tooltip = tooltipOf(chip);
    assert.ok(tooltip?.includes(found.subject) && tooltip.includes(time), `${found.subject}: its tooltip is the subject and time: ${tooltip}`);
    assertNewControl(chip, `the chip of ${found.subject}`);
  }
  assertNewControl(name, 'the name button');
  assert.ok(clearOf(tree), 'Clear is on the line');

  // Chips that do not fit whole are counted; each is 200 wide and they stand 6 apart, so 500 holds two and 300 one. 410 holds
  // two chips' 406 but not the count beside them, 818 is four chips and their three gaps, and at zoom 1.25 a measured 500 is
  // 400 in the panel's own sizes. 420 holds two chips' 406 only without the count's room, so it draws one.
  const { settingsValue } = host;
  for (const [width, fit, zoom] of [[500, 2], [300, 1], [100, 0], [1000, 4], [410, 1], [420, 1], [818, 4], [500, 1, 1.25]]) {
    host.settingsValue = zoom === undefined ? settingsValue : { zoom };
    const measured = [...walk(mergedLineOf(host.render()))].flatMap(([node]) => called(node, 'on_size_change'));
    assert.equal(measured.length, 1, 'one area of the line is measured');
    measured[0][0]({ width, height: 24 }, host.cx);
    const after = mergedLineOf(host.render());
    assert.deepEqual(idsIn(after), ids.slice(0, fit), `at ${width} the newest ${fit} whole chips are drawn`);
    assert.deepEqual(strings(after).filter((text) => /^\+\d+$/.test(text)), fit === 4 ? [] : [`+${4 - fit}`], `at ${width} the rest are counted`);
    if (fit < 4) assert.equal(colourOf(after, `+${4 - fit}`), 'muted', 'the count is muted');
  }
  host.settingsValue = settingsValue;
  const measure = [...walk(mergedLineOf(host.render()))].flatMap(([node]) => called(node, 'on_size_change'));
  measure[0][0]({ width: 300, height: 24 }, host.cx);

  // Open, the rows take the chips' place and list every merge; closed, the chips come back.
  const writes = host.sets.length;
  await pressMergedBar(host);
  tree = host.render();
  assert.ok(/\b(open|expanded)\b/i.test(labelOf(mergedName(tree))), `it says it is open: ${labelOf(mergedName(tree))}`);
  assert.deepEqual(idsIn(mergedLineOf(tree)), [], 'the line has no chip while the rows are open');
  assert.deepEqual(strings(mergedLineOf(tree)).filter((text) => text.startsWith('+')), [], 'and counts none as hidden');
  assert.deepEqual(idsIn(tree), ids, 'every merge has one row');
  for (const [at, row] of openersIn(tree).entries()) {
    const { found, ref, title, time, dot } = expected[at];
    assert.equal(squeezed(row), `${ref}${title}${time}`.replace(/\s+/g, ''), `${found.subject}: its row`);
    assert.equal(dotted(row), dot, `${found.subject}: its row's dot`);
    assertNewControl(row, `the row of ${found.subject}`);
  }
  const parents = new Map(walk(tree));
  let area = openersIn(tree)[0];
  while (area && called(area, 'max_h').length === 0 && called(area, 'overflow_y_scrollbar').length === 0) area = parents.get(area);
  assert.ok(area, 'the rows are in an area of their own');
  assert.equal(lastCall(area, 'max_h'), '40%', 'at most 40% of the overlay');
  assert.ok(called(area, 'overflow_y_scrollbar').length + called(area, 'overflow_y_scroll').length > 0, 'and it scrolls');
  await pressMergedBar(host);
  assert.deepEqual(idsIn(mergedLineOf(host.render())), ids.slice(0, 1), 'closing draws the chips again');
  assert.equal(host.sets.length, writes, 'nothing stores whether the bar is open');
  await pressMergedBar(host);
  const again = await seenScene(DECISIONS, cache, OK, host.sharedState);
  assert.deepEqual(idsIn(mergedLineOf(again.render())), ids, 'a view opened again starts closed');

  // Each chip and each row opens its own merge's sheet, and beneath it the bar takes no press or Tab.
  for (const open of [false, true]) {
    for (const [at, { found }] of expected.entries()) {
      const scene = await sceneOf();
      if (open) await pressMergedBar(scene);
      await scene.click(openersIn(scene.render())[at]);
      const sheeted = scene.render();
      assert.equal(labelOf(nodeWithId(sheeted, SHEET_ID)), `${found.folder} merge ${found.sha.slice(0, 7)}`, `${found.subject}: its sheet`);
      assert.deepEqual(ran(scene), [queueCall('report', found.key)], `${found.subject}: its report`);
      const beneath = [mergedName(sheeted), clearOf(sheeted), ...openersIn(sheeted)];
      assert.equal(beneath.length, 6, 'the name, Clear and each merge are beneath the sheet');
      for (const button of beneath) {
        assert.equal(button.click, null, `${button.elementId} takes no press beneath the sheet`);
        assert.equal(lastCall(button, 'tab_stop'), false, `${button.elementId} takes no Tab beneath the sheet`);
      }
    }
  }

  // Clear and c each empty the digest once: the dots go, and the count, the chips and the rows stay.
  const clears = /** @type {[string, (scene: PanelHost) => unknown][]} */ ([
    ['Clear', (scene) => scene.click(clearOf(scene.render()))],
    ['c', (scene) => scene.press('c')],
  ]);
  for (const [how, clear] of clears) {
    const scene = await sceneOf();
    scene.setCache(cleared);
    await clear(scene);
    assert.deepEqual(ran(scene), [queueCall('clear-digest')], `${how} runs clear-digest once`);
    const after = scene.render();
    assert.equal(topCounts(after)[2]?.text, '4 merged today', `${how}: the header's count stays`);
    assert.equal(flatText(mergedName(after)), 'Merged today (4)', `${how}: the bar's count stays`);
    assert.deepEqual(idsIn(mergedLineOf(after)), ids, `${how}: every chip stays`);
    assert.deepEqual(openersIn(after).map(dotted), [false, false, false, false], `${how}: no dot remains`);
    assert.equal(clearOf(after), undefined, `${how}: Clear goes with the digest`);
    await pressMergedBar(scene);
    assert.deepEqual(idsIn(scene.render()), ids, `${how}: every row stays`);
  }

  const none = await sceneOf(cacheOf([], [], [oldA, oldB]));
  tree = none.render();
  assert.equal(topCounts(tree)[2]?.text, '0 merged today');
  const off = mergedName(tree);
  assert.equal(off && flatText(off), 'Merged today (0)');
  assert.ok(off.click === null || isDisabled(off), 'with no merge today the name button is off');
  assert.deepEqual([off.click, isDisabled(off)], [null, true], 'it takes no press and is disabled');
  assert.deepEqual(idsIn(tree), [], 'and no chip is drawn');
  assert.ok(clearOf(tree), "Clear stands while the digest holds yesterday's merges");

  // Only a number ending the subject is the reference and leaves the title.
  const midway = merge('a', '6', 'Undo (#3) for now', localTime(12, 9, 30));
  const twice = merge('a', '7', 'Fix (#3) again (#14)', localTime(12, 9, 10));
  const numbered = await sceneOf(cacheOf([midway, twice], [], []));
  assert.deepEqual(openersIn(mergedLineOf(numbered.render())).map(squeezed), ['a6666666Undo(#3)fornow', 'a#14Fix(#3)again']);

  // An open bar whose next read has no merge today is closed, off and without its rows' area.
  const areasIn = (node) => [...walk(node)].filter(([found]) => lastCall(found, 'max_h') === '40%').length;
  const emptied = await sceneOf();
  await pressMergedBar(emptied);
  assert.equal(areasIn(emptied.render()), 1, 'the rows are open before the new read');
  emptied.setCache(cacheOf([], [], [oldA, oldB]));
  await emptied.panel.load();
  tree = emptied.render();
  assert.equal(labelOf(mergedName(tree)), 'Merged today (0), closed');
  assert.equal(isDisabled(mergedName(tree)), true, 'and off');
  assert.equal(areasIn(tree), 0, 'no area of rows is drawn');

  // Clear and c leave open rows open.
  for (const [how, clear] of clears) {
    const scene = await sceneOf();
    await pressMergedBar(scene);
    scene.setCache(cleared);
    await clear(scene);
    assert.deepEqual(ran(scene), [queueCall('clear-digest')], `${how} runs clear-digest once with the rows open`);
    const after = scene.render();
    assert.equal(labelOf(mergedName(after)), 'Merged today (4), open', `${how}: the bar stays open`);
    assert.deepEqual(idsIn(after), ids, `${how}: its rows stay`);
    assert.deepEqual(idsIn(mergedLineOf(after)), [], `${how}: as rows, not chips`);
  }

  // A measure of a new width asks for one redraw, and the same width again for none.
  const resized = await sceneOf();
  const redrawsAt = (width) => {
    const [[handler]] = [...walk(mergedLineOf(resized.render()))].flatMap(([node]) => called(node, 'on_size_change'));
    const before = resized.notified;
    handler({ width, height: 24 }, resized.cx);
    return resized.notified - before;
  };
  assert.deepEqual([redrawsAt(640), redrawsAt(640), redrawsAt(500)], [1, 0, 1]);
});

// new behaviour: a count that cannot be made says why, by the plan's cause table, and is never zero; only an unread project
// is named, each once, in the read's order, and a merge the view cannot read makes its project unread. Card #414, claim 9.2.
test("the Merged today bar says why today's merges were not counted, names a project only where one was not read, and draws no count", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merged = (sha) => ({ sha: sha.repeat(40), at: localTime(12, 9), subject: `Merged ${sha}` });
  const boardA = floorBoard('a', { merged: [merged('a')] });
  const boardB = (fields) => floorBoard('b', { merged: [merged('b')], ...fields });
  const incomplete = 'This read is incomplete';
  const unreadB = 'Merges not read for b';
  const cases = [
    { why: 'one unread project', boards: [boardA, boardB({ merged: null })], cause: unreadB },
    { why: "a project's merges an object", boards: [boardA, boardB({ merged: { one: 1 } })], cause: unreadB },
    { why: "a project's merges text", boards: [boardA, boardB({ merged: 'merges' })], cause: unreadB },
    { why: 'an unreadable board', boards: [boardA, boardB({ unreadable: 'the board could not be read' })], cause: unreadB },
    { why: "a project's own read failed", boards: [boardA, boardB({ problems: ['its roster could not be read'] })], cause: unreadB },
    { why: "yesterday's read", boards: [boardA, boardB()], fields: { refreshedAt: localTime(11, 12) }, cause: 'Not read today' },
    { why: 'no projects in the read', boards: [], fields: { problems: ['a: could not be read'] }, cause: 'No projects in this read' },
    { why: 'one healthy project listed twice', boards: [boardA, boardA], cause: incomplete },
    { why: 'an entry that is no project', boards: [boardA, {}], cause: incomplete },
    { why: 'boards absent', boards: undefined, cause: incomplete },
    { why: 'boards null', boards: null, cause: incomplete },
    { why: 'boards an object', boards: { one: 1 }, cause: incomplete },
    { why: 'boards text', boards: 'boards', cause: incomplete },
    { why: 'a project listed as unread', boards: [boardA, boardB()], fields: { digestUnread: ['/repos/b'] }, cause: unreadB },
    { why: "yesterday's read, empty, beside a problem", boards: [], fields: { refreshedAt: localTime(11, 12), problems: ['a: could not be read'] },
      cause: 'Not read today' },
    { why: 'two unread projects', boards: [floorBoard('a', { merged: null }), boardB({ merged: null })], cause: 'Merges not read for a, b' },
    { why: 'two unread projects in the other order', boards: [boardB({ merged: null }), floorBoard('a', { merged: null })],
      cause: 'Merges not read for b, a' },
    { why: 'a project both listed unread and unreadable', boards: [boardA, boardB({ unreadable: 'the board could not be read' })],
      fields: { digestUnread: ['/repos/b'] }, cause: unreadB },
    { why: 'a merge with no time', boards: [boardA, boardB({ merged: [{ ...merged('b'), at: undefined }] })], cause: unreadB },
    // A year as a number parses as a date, so only the check for text refuses it.
    { why: 'a merge with a time that is not text', boards: [boardA, boardB({ merged: [{ ...merged('b'), at: 2026 }] })], cause: unreadB },
    { why: 'a merge with no subject', boards: [boardA, boardB({ merged: [{ ...merged('b'), subject: undefined }] })], cause: unreadB },
    { why: 'a merge that is null', boards: [boardA, boardB({ merged: [null] })], cause: unreadB },
  ];
  const sceneOf = (boards, fields) => decisionsScene({ ...panelCache([{ category: 'digest', repository: '/repos/a', ...merged('a') }]), boards, ...fields });
  const healthy = (await sceneOf([boardA, boardB()])).render();
  assert.equal(flatText(mergedName(healthy) ?? 'no name button'), 'Merged today (2)', 'the healthy read is counted');
  const observed = [];
  for (const { why, boards, fields } of cases) {
    const tree = (await sceneOf(boards, fields)).render();
    const line = mergedLineOf(tree);
    const said = flatText(line).replace(/Read (at |\d+ [A-Z][a-z]+, )\d\d:\d\d/, '').replace('Clear (c)', '').trim();
    const [, cause] = /^Merged today not read[\s:,.]*(.*)$/.exec(said) ?? [null, said];
    observed.push({ why, header: topCounts(tree)[2]?.text, cause, problem: colourOf(line, strings(line).find((text) => text.includes(cause))),
      openers: buttonsIn(tree).filter((button) => button.elementId?.startsWith(DIGEST_ID) || flatText(button).startsWith('Merged today')).length,
      clear: buttonsIn(line).some((button) => (labelOf(button) ?? nameOf(button)) === 'Clear (c)') });
  }
  assert.deepEqual(observed, cases.map(({ why, cause }) => ({ why, header: 'merged today not read', cause, problem: 'foreground', openers: 0, clear: true })));
});

// new behaviour: a role's ink on the selected row's tint measured 4.07 to 4.92:1 in the mockup themes, under the 4.5:1 of WCAG 2.1
// success criterion 1.4.3, so the selected row's kind chip reads in `foreground`; an unselected row keeps the role's ink shade.
test("a selected Decisions rail row draws its kind chip's label in foreground, in every mockup theme", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'ink', scene: presetScene('ink', '20') }, { name: 'paper', scene: PAPER_SCENE }]) {
    const host = await loadPanel(OK, DECISIONS);
    Object.assign(host, scene);
    host.setCache(panelCache(railItems()));
    await host.panel.load();
    await selectCard(host, keyOf(7));
    const tree = host.render();
    const chipLabel = (key, label) => {
      const row = railRowOf(tree, key);
      assert.ok(row, `${name}: the rail row of ${key} is drawn`);
      const chip = [...walk(row)].map(([node]) => node).find((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
      assert.ok(chip, `${name}: ${key} draws its ${label} chip`);
      return lastCall(chip, 'text_color');
    };
    assert.equal(chipLabel(keyOf(7), 'Suggested card'), MOCKUP[name].foreground, `${name}: the selected row's chip label is foreground`);
    assert.equal(chipLabel('/repos/b#3', 'Blocking question'), MOCKUP_SHADES[name].ansi5, `${name}: an unselected row's chip label keeps its role's ink shade`);
  }
});

// new behaviour: `dim` on `hover` measured 4.26 to 4.30:1, under 4.5:1 (WCAG 2.1 success criterion 1.4.3); `muted` passes at 5.16:1 or better.
test("a Decisions digest line's time reads in muted, which keeps AA contrast on hover", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  // The stub's dim is muted, so the graphite scene, whose dim and muted differ, tells the two apart.
  const host = await loadPanel(OK, DECISIONS);
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache(mergeCache());
  await host.panel.load();
  // Card #414, claim 9.1: the time is read on the bar's open rows.
  await pressMergedBar(host);
  const tree = host.render();
  for (const merge of MERGES) {
    const opener = digestOpener(tree, merge);
    assert.ok(opener, `${merge.subject} is drawn`);
    const time = [...walk(opener)].map(([node]) => node).find((node) => node.kids.includes(merge.time));
    assert.ok(time, `${merge.subject}: its time is drawn`);
    assert.equal(lastCall(time, 'text_color'), MOCKUP.graphite.muted, `${merge.subject}: its time is drawn in muted, not dim`);
  }
});

// new behaviour
test("a Decisions chip and a Floor tile take the Inbox's role for their kind", async () => {
  const host = await decisionsScene(panelCache(railItems()));
  const tree = host.render();
  const roles = {
    'Merge awaiting your yes': 'ansi2',
    'Blocking question': 'ansi5',
    'Stopped at a usage limit': 'working',
    'Suggested card': 'accent',
    'Run failed': 'blocked',
    'Live menu': 'blocked',
  };
  for (const [label, role] of Object.entries(roles)) {
    const chips = [...walk(tree)].map(([node]) => node).filter((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
    assert.ok(chips.length > 0, `a ${label} chip is drawn`);
    for (const chip of chips) {
      assert.deepEqual([called(chip, 'border_color').at(-1)?.[0], called(chip, 'bg').at(-1)?.[0], called(chip, 'text_color').at(-1)?.[0]],
        [`${role}26`, `${role}26`, 'foreground'], `the ${label} chip is outlined and tinted in ${role}, its label in the foreground`);
    }
  }

  // The Floor lights its tiles from the same table, so a merge there is done and a question ansi5, each on its faint fill.
  const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a', { cards: [
    floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }),
    floorCard(3, 'Asks', 'In progress', { waitsOn: 'question' }),
  ] })] });
  for (const [card, role] of [[5, 'ansi2'], [3, 'ansi5']]) {
    const tile = floorTiles(floor.render()).find((found) => found.elementId === `${FLOOR_ID}/repos/a#${card}`);
    assert.ok(tile, `the Floor draws the tile of card ${card}`);
    assert.deepEqual([called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]], [role, `${role}14`], `the Floor tile of card ${card} is lit in ${role}`);
  }
});

// new behaviour
test('j and k move the Decisions selection and stop at each end, and do nothing while typing, with a modifier or under the sheet', async (t) => {
  // Card #414, claim 9.1: the bar lists only today's merges, so the merges' day is today.
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const titles = ['Ship alpha', 'Ask beta', 'Plan gamma'];
  const items = [titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true }),
    titled('a', 'suggested', 8, titles[2], { scope: 'Build the thing.' })];
  const host = await decisionsScene(mergeCache(MERGES, items), () => reportRead(MERGES[0]));
  const at = () => selectedTitle(host.render(), titles);
  assert.equal(at(), titles[0], 'the first waiting card is selected as the view opens');
  await pressWith(host, 'k');
  assert.equal(at(), titles[0], 'k stops at the first card');
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j selects the next card');
  await pressWith(host, 'j');
  assert.equal(at(), titles[2], 'j selects the next card, across the sections');
  await pressWith(host, 'j');
  assert.equal(at(), titles[2], 'j stops at the last card');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k selects the card before');

  // An input that has emitted focus and not blur holds the keyboard, so j is typed text.
  const [box] = nodesOf(host.render(), 'input');
  host.emit(box, 'focus');
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j moves nothing while an input holds the keyboard');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k moves nothing while an input holds the keyboard');
  host.emit(box, 'blur');

  for (const modifier of ['control', 'alt', 'platform']) {
    await pressWith(host, 'j', { [modifier]: true });
    assert.equal(at(), titles[1], `j moves nothing with ${modifier} held`);
    await pressWith(host, 'k', { [modifier]: true });
    assert.equal(at(), titles[1], `k moves nothing with ${modifier} held`);
  }

  await host.click(digestOpener(host.render(), MERGES[0]));
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j moves nothing while the sheet is open');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k moves nothing while the sheet is open');
  await keyIn(host, 'escape');
  await pressWith(host, 'k');
  assert.equal(at(), titles[0], 'k moves again once the sheet is closed');
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'act'), [], 'selecting runs no queue action');
});

// new behaviour
test('the Decisions detail pane draws the selected card with its title at 17 and a solid Send in its answer box', async () => {
  // The Inbox's send control stays the square arrow: a 28 wide button drawing the chevron, with no word.
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  const square = named(inbox.render(), sendName(7));
  assert.deepEqual([nameOf(square), iconPaths(square), called(square, 'w').at(-1)], ['', [SEND_ICON], [28]], "the Inbox's send control is still the square arrow");

  const titles = ['Ship alpha', 'Ask beta'];
  const host = await decisionsScene(panelCache([titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true })]));
  // card #414, slice 7 repair, L2 (new behaviour): the footer takes its content's height, up to 60 percent of the column.
  // The kit's `overflow_y_scrollbar()` takes the whole maximum height; `overflow_y_scroll()` takes the content's.
  const drawn = host.render();
  const footer = nodeWithId(drawn, `fabraik-queue-footer:${keyOf(5)}`);
  assert.deepEqual([called(footer, 'overflow_y_scroll').length, called(footer, 'overflow_y_scrollbar').length, lastCall(footer, 'max_h')],
    [1, 0, '60%'], 'the footer is as high as its content, at most 60 percent of the column');
  // card #414, slice 7 repair, L3 (new behaviour): both columns clip, so long text never moves the split.
  const around = new Map(walk(drawn));
  for (const name of ['reading', 'proof']) {
    const holder = around.get(nodeWithId(drawn, `fabraik-queue-${name}:${keyOf(5)}`));
    // The card's text stands in its keyboard frame, a region, inside its column.
    const column = lastCall(holder, 'role') === 'region' ? around.get(holder) : holder;
    assert.ok(called(column, 'overflow_hidden').length > 0, `the ${name} column clips`);
  }
  // card #414, security recheck 8, N1 (new behaviour): the row scrolls at the window's width, so the rail shrinks first.
  // The kit's `overflow_x_scrollbar()` lays its content at its own width, where nothing shrinks.
  const columns = nodeWithId(drawn, 'fabraik-queue-columns');
  assert.deepEqual([called(columns, 'overflow_x_scroll').length, called(columns, 'overflow_x_scrollbar').length], [1, 0],
    'the rail shrinks before the three columns scroll sideways');

  for (const [title, card, kind, role] of [[titles[0], 5, 'Merge awaiting your yes', 'ansi2'], [titles[1], 6, 'Blocking question', 'ansi5']]) {
    const tree = host.render();
    assert.deepEqual(paneTitles(tree, titles), [{ title, size: 17, semibold: true }], `the pane draws only the selected card, its title at 17 in semibold`);
    assertDetailReferenceMonospace(tree, title, `a card ${card}`);
    assertDetailChip(tree, title, kind, role);
    const send = named(tree, sendName(card));
    assert.deepEqual([nameOf(send), iconPaths(send), labelOf(send)], ['Send', [], sendName(card)], `card ${card}: Send is a word, labelled with its card`);
    assert.deepEqual([called(send, 'bg').at(-1)?.[0], called(send, 'text_color').at(-1)?.[0]], ['solid', 'solid_foreground'], `card ${card}: Send is solid`);
    assert.ok(isDisabled(send), `card ${card}: Send is off while the box is empty`);
    host.type(boxOf(tree, `Answer to card ${card}`), 'yes');
    assert.ok(!isDisabled(named(host.render(), sendName(card))), `card ${card}: Send is on once the box holds words`);
    await pressWith(host, 'j');
  }

  // A failure's chip takes its own kind role, not the merge's.
  const failure = await decisionsScene(panelCache([titled('a', 'failure', 10, 'Broke gamma')]));
  assertDetailChip(failure.render(), 'Broke gamma', 'Run failed', 'blocked');
});

// The nodes from the pane's drawn title up to the root, not counting the rail's copy of the title inside a button.
function detailChainOf(tree, title) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  const holder = [...parents.keys()].find((node) => !inButtons.has(node) && node.kids.includes(title));
  assert.ok(holder, `the pane draws ${title}`);
  const chain = [];
  for (let up = holder; up; up = parents.get(up)) chain.push(up);
  return chain;
}
// The pane draws the card's kind chip, tinted in its kind's role, and no 3 wide bar leads the card.
function assertDetailChip(tree, title, label, role) {
  const chip = [...walk(paneOf(tree))].map(([node]) => node).find((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
  assert.ok(chip, `the pane draws the ${label} chip`);
  assert.equal(called(chip, 'bg').at(-1)?.[0], `${role}26`, `the ${label} chip is tinted in ${role}`);
  const bar = detailChainOf(tree, title).find((node) => typeof node.kids[0] !== 'string' && node.kids[0] && called(node.kids[0], 'w').some(([width]) => width === 3));
  assert.equal(bar, undefined, `${title}: no 3 wide bar leads the card`);
}
// The card's reference text, outside any button, is set in the monospace face: on its own element or the one around it.
function assertDetailReferenceMonospace(tree, title, reference) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  const holder = [...parents.keys()].find((node) => !inButtons.has(node) && node.kids.includes(reference));
  assert.ok(holder, `the pane draws the reference ${reference} of ${title}`);
  const faces = [holder, parents.get(holder)].flatMap((node) => called(node, 'font_family'));
  assert.deepEqual(faces.at(-1), ['JetBrains Mono'], `the reference ${reference} is set in the monospace face`);
}

// new behaviour
test('a handled Decisions card moves under Handled today and the next card is selected', async () => {
  const parked = 'Put aside; the queue confirms on its next read';
  const titles = ['Ship alpha', 'Ask beta', 'Broke gamma'];
  const items = [titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true }), titled('a', 'failure', 10, titles[2])];
  const host = await decisionsScene(panelCache(items));
  assert.equal(selectedTitle(host.render(), titles), titles[0]);
  assert.deepEqual(switchNames(host.render()), ['Waiting (3), current list', 'Handled today (0)'], 'nothing is handled yet');

  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  let tree = host.render();
  assert.deepEqual(switchNames(tree), ['Waiting (2), current list', 'Handled today (1)']);
  assert.deepEqual(railOf(tree, titles), { [HOLDING]: [titles[1]], [WHEN_YOU_CAN]: [titles[2]] }, 'the handled card leaves its section');
  assert.equal(selectedTitle(tree, titles), titles[1], 'the card now in its place is selected');
  await openHandled(host);
  assert.ok(strings(host.render()).includes(parked), `its receipt is under Handled today: ${strings(host.render()).join(' | ')}`);
  await openWaiting(host);

  await pressWith(host, 'j');
  assert.equal(selectedTitle(host.render(), titles), titles[2]);
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  tree = host.render();
  assert.deepEqual(switchNames(tree), ['Waiting (1), current list', 'Handled today (2)']);
  assert.deepEqual(railOf(tree, titles), { [HOLDING]: [titles[1]] }, 'the second handled card leaves its section too');
  assert.equal(selectedTitle(tree, titles), titles[1], 'with no card after it, the last card is selected');
});

// One card the view cannot read is a problem line in its place; the cards beside it draw in full and the view still stands.
test('a card the view cannot read is a problem line in its place, beside the cards it can', async () => {
  const valid = inRepository('a', 'merge', 5, { decisionCard: 'Ship the valid card.' });
  const broken = inRepository('b', 'merge', 6, { decisionCard: 'Ship the broken card.', visual: undefined, screenshots: null });
  const unreadableCard = (tree) => strings(tree).filter((line) => line.includes('b card 6') && line.includes('cannot be read'));
  const failed = (tree) => strings(tree).filter((line) => line.startsWith('Queue cache unreadable'));

  const decisions = await decisionsScene(panelCache([valid, broken]));
  let tree = decisions.render();
  assert.deepEqual(failed(tree), [], 'one card the Decisions view cannot read does not fail the view');
  assert.ok(strings(tree).includes('a5') && strings(tree).includes('Ship the valid card.'), 'the valid card still draws in full');
  await selectCard(decisions, broken.key);
  tree = decisions.render();
  assert.equal(unreadableCard(tree).length, 1, 'the card it cannot read is one problem line naming its card and saying it cannot be read');

  // A waiting menu with no questions cannot be drawn as a rail row: one problem line in its place, the merge's row beside it.
  const menu = waitingMenu(9, { card: '6', repository: '/repos/c', questions: [] });
  const withMenu = await decisionsScene(panelCache([valid, menu]));
  tree = withMenu.render();
  assert.deepEqual(failed(tree), [], 'a menu the rail cannot read does not fail the view');
  assert.ok(railRowOf(tree, valid.key), 'the merge beside it still has its rail row');
  assert.equal(strings(tree).filter((line) => line.includes('cannot be read')).length, 1, `the menu is one problem line saying it cannot be read: ${strings(tree).join(' | ')}`);

  // Card #414, owner-chosen last repair R5 (new behaviour): a question or an option that is null offers no approval, and
  // costs the merge beside it nothing.
  const observed = [];
  const malformed = [{ why: 'a null question', questions: [null] }, { why: 'a null option', questions: [{ header: 'Colour', question: 'Which colour do you pick?', options: [null] }] },
    { why: 'a null question in a held menu', questions: [null], toolName: 'request_user_input' }];
  for (const { why, ...fields } of malformed) {
    const odd = waitingMenu(9, { card: '6', repository: '/repos/c', ...fields });
    const host = await decisionsScene(panelCache([valid, odd]));
    if (railRowOf(host.render(), valid.key)) await selectCard(host, valid.key);
    const merge = strings(host.render()).includes('Ship the valid card.');
    if (railRowOf(host.render(), odd.key)) await selectCard(host, odd.key);
    const tree = host.render();
    observed.push({ why, merge, problems: strings(tree).filter((line) => line.includes('cannot be read')).length, failed: failed(tree) });
  }
  assert.deepEqual(observed, malformed.map(({ why }) => ({ why, merge: true, problems: 1, failed: [] })));
});

test('a card key the read repeats draws its first card once, with one problem line naming the key', async () => {
  const titles = ['First', 'Other'];
  const first = titled('a', 'merge', 5, 'First');
  const copy = { ...titled('a', 'merge', 6, 'Copy'), key: first.key };
  const other = titled('a', 'merge', 7, 'Other');
  const host = await decisionsScene(panelCache([first, copy, other]));
  const tree = host.render();
  const line = `Problem: ${first.key} appears more than once in the read; only its first copy is drawn`;
  assert.equal(strings(tree).filter((text) => text === line).length, 1, `one problem line names the repeated key: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('First'), 'the first card is drawn');
  assert.ok(!flatText(tree).includes('Copy'), 'the copy is drawn nowhere');
  assert.equal(buttonsIn(tree).filter((button) => button.elementId?.startsWith('fabraik-queue-row:')).length, 2, 'the rail holds the first card and Other only');
  const at = () => selectedTitle(host.render(), titles);
  assert.equal(at(), 'First', 'the first card is selected');
  await pressWith(host, 'j');
  assert.equal(at(), 'Other', 'j steps past the hidden copy to the next drawn card');
  await pressWith(host, 'k');
  assert.equal(at(), 'First', 'k steps back to the first card');
});

// The Board's Needs you withholds its count while the read has a problem; the Decisions tab does the same.
test('the Decisions tab draws no count while the read has a problem', async () => {
  const tabLabel = (host) => labelOf(tabsOf(host.render())[0]);
  const card = inRepository('a', 'merge', 5);
  const clean = await decisionsScene(panelCache([card]));
  assert.equal(flatText(tabsOf(clean.render())[0]), 'Decisions1', 'with no problem the tab shows the count 1');
  assert.equal(topCounts(clean.render())[0]?.text, '1 waiting', 'with no problem the top bar counts 1 waiting');
  const troubled = await decisionsScene({ ...panelCache([card]), problems: ['could not be read'] });
  assert.equal(flatText(tabsOf(troubled.render())[0]), 'Decisions', `with a problem the tab draws no count: ${tabLabel(troubled)}`);
  assert.equal(topCounts(troubled.render())[0]?.text, 'waiting not read', 'with a problem the top bar says waiting is not read');
});

// VIEWS: "When the selected card is handled or leaves the read, the card now in its place is selected, else the last."
test('after a read drops the selected card, the card now in its place is selected', async () => {
  const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
  const card = (title, n) => titled('a', 'merge', n, title);
  const [alpha, bravo, charlie, delta] = titles.map((title, index) => card(title, index + 1));
  const host = await decisionsScene(panelCache([alpha, bravo, charlie]));
  await selectCard(host, bravo.key);
  assert.equal(selectedTitle(host.render(), titles), 'Bravo');
  host.setCache(panelCache([alpha, delta, charlie]));
  await host.panel.load();
  assert.equal(selectedTitle(host.render(), titles), 'Delta', 'the card now in the dropped card\'s place is selected');
});

// new behaviour: the counts sit in the middle part of every view's top bar, between a left and a right part that grow
// from the same basis.
test("the top bar's counts are centred in every view", async () => {
  /** @type {[string, object][]} */
  const views = [['Decisions', DECISIONS], ['the Floor', FLOOR], ['the Board', { view: 'board', repository: '/repos/a' }],
    ['Settings', { view: 'settings' }]];
  for (const [name, props] of views) {
    const host = await loadPanel(OK, props);
    host.setCache(panelCache([inRepository('a', 'merge', 1)]));
    await host.panel.load();
    const tree = host.render();
    const groups = topCounts(tree);
    assert.equal(groups.length, 3, `${name}: the top bar draws three counts`);
    const parts = headerOf(tree).kids.filter((kid) => typeof kid !== 'string');
    assert.equal(parts.length, 3, `${name}: the bar holds a left, a middle and a right part`);
    const [left, middle, right] = parts;
    const inMiddle = new Set([...walk(middle)].map(([node]) => node));
    assert.ok(groups.every(({ group }) => inMiddle.has(group)), `${name}: the counts are the middle part`);
    assert.ok(called(middle, 'flex_none').length > 0 && [left, right].every((part) => called(part, 'flex_1').length > 0),
      `${name}: the middle part keeps its size between a left and a right part that grow from the same basis`);
  }
});

// Card #605: the Inbox reads the queue once for a review question, a deliver ask or a marker question. The expected lines,
// controls and commands are written by hand from the card's acceptance criteria and the approved plan's Behaviour section.
const MARKER_QUESTION = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
  options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
const READING_LINE = 'Reading the decision card';
const deliverAsk = (n = 1, fields = {}) => waitingMenu(n, { version: DELIVER_VERSION, ...fields });
const markerAsk = (n = 1) => waitingMenu(n, { questions: [MARKER_QUESTION] });
// Card #414, claim 8.6: these screenshots are stored copies, the only paths drawn.
const reviewMerge = (fields) => queueItem('merge', 5, { ...DELIVER_VERSION, title: 'Release the marker panel', decisionCard: 'Ship the marker panel.',
  visual: undefined, screenshots: [storedShot('f'), storedShot('a')], ...fields });
const NEWER_VERSION = { head: '3'.repeat(40), identity: '4'.repeat(40) };
// An earlier card is of another version than any ask here names, so the question beside it still starts its own read.
const earlierMerge = () => reviewMerge({ ...NEWER_VERSION, title: 'The earlier read', decisionCard: 'The earlier card.', screenshots: [storedShot('e')] });
const blockedAgents = (count) => Array.from({ length: count }, (_, n) => herdrAgent(`t${n + 1}`, 'blocked', n + 1));
const namesOf = (host, ask) => itemButtons(cardOf(host.render(), ask.key), ask.key).map(controlName).sort();
const imagePaths = (card) => nodesOf(card, 'image').map((node) => node.path);
const arriveBatch = (host) => host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1`]);

// An inbox opened with no waiting ask, whose refreshes the test holds. `arrive` puts `asks` in the waiting menus and gives the
// ask folder's batch, which settles only once every refresh it started is ended.
async function heldInbox(cache = panelCache([])) {
  let items = [];
  /** @type {PanelHost} */
  let host;
  const reads = heldReads((saved) => host.setCache(saved));
  const menus = menusPrint(() => ({ items, problems: [] }));
  host = await inboxScene({ agents: blockedAgents(3), cache,
    execResult: (program, args) => (args[1] === 'refresh' ? reads.exec(program, args) : menus(program, args)) });
  const arrive = (...asks) => {
    items = [...items, ...asks];
    return arriveBatch(host);
  };
  return { host, reads, arrive };
}

test('a review question arriving in the Inbox, or waiting as it opens, runs one refresh, and no other question runs any', async () => {
  for (const [name, ask] of [['deliver', deliverAsk()], ['marker', markerAsk()]]) {
    const host = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }) });
    assert.deepEqual(commandsRun(host), ['menus', 'refresh'], `a ${name} question waiting as the Inbox opens runs one refresh`);
  }

  const colour = waitingMenu(3, { card: '6', questions: [COLOUR_QUESTION] });
  let items = [colour];
  let failing = false;
  const menus = menusPrint(() => ({ items, problems: [] }));
  const host = await inboxScene({ agents: blockedAgents(3), execResult: (program, args) => (failing && args[1] === 'menus'
    ? { code: 1, stdout: '', stderr: 'menus unread\n' } : menus(program, args)) });
  assert.deepEqual(commandsRun(host), ['menus'], 'a colour question runs no refresh');
  items = [colour, deliverAsk(1), markerAsk(2)];
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'two review questions arriving together share one refresh');
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'a later batch of the same questions runs none');
  failing = true;
  await arriveBatch(host);
  failing = false;
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'a failed menus read followed by a good one runs none');
  const reread = commandsRun(host).length;
  host.agentList = blockedAgents(4);
  await host.task(() => host.render());
  assert.deepEqual(commandsRun(host).slice(reread), ['menus'], 'a changed set of blocked sessions reads the menus and runs no refresh');

  const held = await heldInbox();
  const first = held.arrive(deliverAsk(1));
  await held.reads.reached(1);
  await held.arrive(markerAsk(2));
  await held.arrive(deliverAsk(3));
  assert.equal(refreshesOf(held.host).length, 1, 'no refresh begins beside the running one');
  held.reads.release(1, panelCache([]));
  await held.reads.reached(2);
  held.reads.release(2, panelCache([]));
  await first;
  assert.equal(refreshesOf(held.host).length, 2, 'two arriving while a refresh runs queue exactly one more');

  const others = [
    waitingMenu(1, { questions: [COLOUR_QUESTION] }),
    waitingMenu(2, PERMISSION),
    waitingMenu(3, { kind: 'plan', toolName: 'ExitPlanMode', questions: undefined, plan: 'Ship it.' }),
    waitingMenu(4, { role: 'coordinator', card: undefined }),
    deliverAsk(5, { delivery: 'sent' }),
    deliverAsk(6, { delivery: 'undelivered', answerable: false, cause: "the job's session is gone" }),
  ];
  const quiet = await inboxScene({ agents: blockedAgents(6), printed: () => ({ items: others, problems: [] }) });
  assert.deepEqual(commandsRun(quiet), ['menus'], 'a colour question, a permission, a plan, a Coordinator question, a sent deliver ask and an unanswerable one run no refresh');
});

test("while a review question's refresh runs, the Inbox says it is reading and hides the earlier decision card and its approval", async () => {
  const colour = waitingMenu(2, { card: '6', questions: [COLOUR_QUESTION] });
  const cases = [
    { name: 'deliver', ask: deliverAsk(), controls: ['No, put aside'], after: ['No, put aside', sendName(5), 'Yes, deliver'] },
    { name: 'marker', ask: markerAsk(), controls: ['I removed the marker', 'Park the card', sendName(5)],
      after: ['I removed the marker', 'Park the card', sendName(5)] },
  ];
  for (const { name, ask, controls, after } of cases) {
    const { host, reads, arrive } = await heldInbox(panelCache([earlierMerge()]));
    const arrival = arrive(ask, colour);
    await reads.reached(1);
    const assertReading = (when) => {
      const card = cardOf(host.render(), ask.key);
      assert.ok(strings(card).includes(READING_LINE), `${name}, ${when}: the card says it is reading: ${strings(card).join(' | ')}`);
      const spinner = nodesOf(card, 'svg').filter((node) => node.path === SPINNER_ICON);
      assert.equal(spinner.length, 1, `${name}, ${when}: one spinner`);
      assert.deepEqual([called(spinner[0], 'size'), called(spinner[0], 'spin')], [[[13]], [[900]]], `${name}, ${when}: 13 wide, turning every 900 ms`);
      assert.ok(!strings(card).includes('The earlier read'), `${name}, ${when}: no earlier merge title`);
      assert.deepEqual(decisionCards(card), [], `${name}, ${when}: no earlier decision card`);
      assert.deepEqual(imagePaths(card), [], `${name}, ${when}: no earlier screenshot`);
      assert.deepEqual(namesOf(host, ask), controls, `${name}, ${when}: no approval, Retry or Read it in Decisions`);
      if (name === 'deliver') assert.deepEqual(nodesOf(card, 'input'), [], `${name}, ${when}: no chat box`);
    };
    assertReading('as the refresh begins');

    await host.click(buttonOf(host.render(), colour.key, 'Red'));
    assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'answer-menu'), [queueCall('answer-menu', 't2', colour.askId, '--answer',
      JSON.stringify({ format: 1, askId: colour.askId, by: 'panel', answers: { [COLOUR_QUESTION.question]: { choices: ['Red'] } } }))],
    `${name}: the colour question beside it still sends`);

    host.setCache(panelCache([earlierMerge()]));
    await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
    assertReading('after a write of the saved queue');

    let open;
    host.cacheGate = new Promise((resolve) => { open = resolve; });
    reads.release(1, panelCache([reviewMerge()]));
    await nextTurn();
    assertReading('while the refresh loads its result');
    // Each load waits on the gate set as it reads, so a write of the saved queue starts a later load held apart from it.
    let openLater;
    host.cacheGate = new Promise((resolve) => { openLater = resolve; });
    const written = host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
    await nextTurn();
    open();
    await nextTurn();
    assertReading('once a later load overtook the one the refresh began');
    host.cacheGate = null;
    openLater();
    await written;
    await arrival;
    const card = cardOf(host.render(), ask.key);
    assert.ok(!strings(card).includes(READING_LINE), `${name}: the reading line goes once the read is loaded`);
    assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], `${name}: then the card read is drawn`);
    assert.deepEqual(namesOf(host, ask), after, `${name}: with its controls`);
  }
});

test("once a review question's refresh ends, the Inbox and Decisions draw the same decision card and ordered screenshots from the one saved queue", async () => {
  const ask = deliverAsk();
  const saved = panelCache([reviewMerge({ changed: 'Ship the marker panel.', rest: '' })]);
  const { host, reads, arrive } = await heldInbox();
  const arrival = arrive(ask);
  await reads.reached(1);
  reads.release(1, saved);
  await arrival;
  const inbox = cardOf(host.render(), ask.key);
  assert.ok(strings(inbox).includes('Release the marker panel'), `the Inbox card is titled with its merge's title: ${strings(inbox).join(' | ')}`);
  assert.deepEqual(decisionCards(inbox), ['Ship the marker panel.']);
  assert.deepEqual(imagePaths(inbox), [storedShot('f'), storedShot('a')], 'the screenshots keep the saved order');

  const view = await decisionsScene(saved);
  await selectCard(view, saved.items[0].key);
  const decisions = cardOf(view.render(), saved.items[0].key);
  assert.deepEqual(decisionCards(decisions), ['Ship the marker panel.']);
  assert.deepEqual(imagePaths(decisions).slice(-2), [storedShot('f'), storedShot('a')]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'refresh'], 'the Inbox runs only menus and the one refresh');
});

test('a review question whose refresh fails or finds no card names the cause with Retry and Read it in Decisions, and other questions stay answerable', async () => {
  const ask = deliverAsk();
  const colour = waitingMenu(2, { card: '6', questions: [COLOUR_QUESTION] });
  const assertNotRead = (host, line, why) => {
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(line), `${why}: the card names the cause: ${strings(card).join(' | ')}`);
    assert.ok(!strings(card).includes('The earlier read'), `${why}: no earlier merge title`);
    assert.deepEqual(decisionCards(card), [], `${why}: no earlier decision card`);
    assert.deepEqual(imagePaths(card), [], `${why}: no earlier screenshot`);
    assert.deepEqual(nodesOf(card, 'input'), [], `${why}: no chat box`);
    assert.deepEqual(namesOf(host, ask), ['No, put aside', READ_IN_DECISIONS, 'Retry'], `${why}: no approval`);
  };
  const failedInbox = async () => {
    const scene = await heldInbox(panelCache([earlierMerge()]));
    const arrival = scene.arrive(ask, colour);
    await scene.reads.reached(1);
    scene.reads.fail(1, 'no network');
    await arrival;
    assertNotRead(scene.host, 'Decision card not read: no network', 'a failed refresh');
    return scene;
  };

  const { host, reads } = await failedInbox();
  await host.click(buttonOf(host.render(), colour.key, 'Red'));
  assert.equal(ran(host).filter(({ args }) => args[1] === 'answer-menu').length, 1, 'the colour question beside it still sends');
  const controls = itemButtons(cardOf(host.render(), ask.key), ask.key).map(controlName);
  assert.deepEqual(controls.filter((name) => name === 'Retry' || name === READ_IN_DECISIONS), ['Retry', READ_IN_DECISIONS], 'Retry comes first');
  await host.click(buttonOf(host.render(), ask.key, READ_IN_DECISIONS));
  assert.deepEqual(host.overlays, [viewSpec('decisions', undefined, { fresh: true })], 'Read it in Decisions opens Decisions over the window');
  const retry = buttonOf(host.render(), ask.key, 'Retry');
  assert.equal(retry.elementId, `fabraik-queue-retry-${ask.key}`);
  assert.equal(labelOf(retry), 'Retry for card 5');
  const retried = host.click(retry);
  await reads.reached(2);
  assert.ok(strings(cardOf(host.render(), ask.key)).includes(READING_LINE), 'Retry reads again');
  assert.deepEqual(namesOf(host, ask), ['No, put aside'], 'with no Retry while it reads');
  reads.release(2, panelCache([reviewMerge()]));
  await retried;
  assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], 'the retried read draws the card');
  assert.deepEqual(namesOf(host, ask), ['No, put aside', sendName(5), 'Yes, deliver']);

  const later = await failedInbox();
  const asked = Date.now();
  const writeSaved = async (startedAt) => {
    later.host.setCache({ ...panelCache([reviewMerge()]), readStartedAt: new Date(startedAt).toISOString() });
    await later.host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  };
  await writeSaved(Date.now() - 60_000);
  assertNotRead(later.host, 'Decision card not read: no network', 'a saved read begun before the ask arrived');
  // The panel takes no start later than now, so the later read begins once the clock has passed the ask.
  while (Date.now() <= asked) await nextTurn();
  await writeSaved(Date.now());
  assert.deepEqual(decisionCards(cardOf(later.host.render(), ask.key)), ['Ship the marker panel.'], 'a saved read begun later elsewhere draws its card');

  const problem = (repository, text) => ({ category: 'problem', repository, problem: text });
  const none = 'No decision card is shown here for card 5';
  const recordLine = 'Machine record unreadable: its repositories are not a non-empty list of folders';
  const cases = [
    { why: 'a read without the merge', cache: panelCache([]), line: `${none}: the saved queue holds none for it` },
    { why: "a read with its repository's problems", cache: panelCache([problem('/repos/a', 'corrupt record'), problem('/repos/b', 'other project'),
      problem('/repos/a', 'no board')]), line: `${none}: corrupt record; no board` },
    { why: 'no saved queue', cache: null, line: 'Decision card not read: no saved queue was found' },
    { why: 'an unreadable saved queue', cache: { format: 1 }, line: 'Decision card not read: it is not a format 2 queue cache' },
    { why: 'an unreadable machine record', cache: { ...panelCache([]), boards: [], items: [], problems: [recordLine], machineProblems: [recordLine] },
      line: `${none}: ${recordLine}` },
  ];
  for (const { why, cache, line } of cases) {
    const scene = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache });
    assertNotRead(scene, line, why);
  }

  const marker = markerAsk();
  const missing = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [marker], problems: [] }),
    cache: panelCache([reviewMerge({ missing: { fact: 'No screenshot', next: 'Add one.' } })]) });
  assert.ok(strings(cardOf(missing.render(), marker.key)).includes('Proof missing: No screenshot. Add one.'));
  assert.deepEqual(namesOf(missing, marker), ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)],
    'a card with proof missing keeps its choices and offers Retry and Read it in Decisions');
});

// The boards and problem lines are written as queue.mjs saves them: a project's own lines unprefixed in its board entry and
// under its folder's name in `problems`, a project with no queue reader having no board entry and its own lines, unprefixed,
// in `unboarded`.
test("a review question whose project could not be read names that project's own cause where its card would stand", async () => {
  const none = 'No decision card is shown here for card 5';
  const failure = 'the queue reader failed: owner-queue: the board did not answer';
  const failureLines = [failure, 'queue reader raw failure: Command failed: node scripts/owner-queue.mjs owner-queue: the board did not answer'];
  const sourceLines = ['pull requests could not be read: no network', 'pull requests raw failure: gh exited 1'];
  const noReader = 'no queue reader: the Herdr add-on is off there or its release predates the panel';
  const prefixed = (folder, lines) => lines.map((text) => `${folder}: ${text}`);
  const readableBoard = (problems) => ({ repository: '/repos/a', folder: '/repos/a', merged: [], problems, cards: [] });
  const unreadBoard = (folder, unreadable, problems) => ({ repository: `/repos/${folder}`, folder: `/repos/${folder}`, merged: null, problems, unreadable });
  const saved = (boards, problems, items = []) => ({ ...panelCache(items), boards, problems });
  const cases = [
    { why: 'its reader failed', cache: saved([unreadBoard('a', failure, failureLines)], prefixed('a', failureLines)),
      line: `${none}: ${failure}` },
    { why: 'one source failed on a readable board', cache: saved([readableBoard(sourceLines)], prefixed('a', sourceLines)),
      line: `${none}: pull requests could not be read: no network` },
    { why: 'its project has no queue reader',
      cache: { ...saved([], [`a: ${noReader}`, 'b: other project']), unboarded: [{ repository: '/repos/a', problems: [noReader] }] },
      line: `${none}: ${noReader}` },
    { why: 'its board is unreadable with no problem line', cache: saved([unreadBoard('a', 'too large to show', [])], []),
      line: `${none}: too large to show` },
    { why: 'only another project failed', cache: saved([readableBoard([]), unreadBoard('b', failure, failureLines)], prefixed('b', failureLines)),
      line: `${none}: the saved queue holds none for it` },
    { why: 'both a board problem and a problem item', cache: saved([readableBoard(sourceLines)], prefixed('a', sourceLines),
      [{ category: 'problem', repository: '/repos/a', problem: 'corrupt record' }]),
    line: `${none}: pull requests could not be read: no network; corrupt record` },
  ];
  const deliver = { ask: deliverAsk(), controls: ['No, put aside', READ_IN_DECISIONS, 'Retry'] };
  const marker = { ask: markerAsk(), controls: ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)] };
  const offline = 'pull requests could not be read: offline';
  const sharedFolderName = { why: 'another project of the same folder name failed', line: `${none}: ${noReader}`,
    cache: { ...saved([{ repository: '/org-b/app', folder: '/org-b/app', merged: [], problems: [offline], cards: [] }], prefixed('app', [noReader, offline])),
      unboarded: [{ repository: '/org-a/app', problems: [noReader] }] },
    ...deliver, ask: deliverAsk(1, { repository: '/org-a/app' }) };
  for (const { why, cache, line, ask, controls } of [sharedFolderName, { ...cases[0], ...marker }, ...cases.map((entry) => ({ ...entry, ...deliver }))]) {
    const host = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache });
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(line), `${why}: the card names the cause: ${strings(card).join(' | ')}`);
    assert.deepEqual(decisionCards(card), [], `${why}: no decision card`);
    assert.deepEqual(namesOf(host, ask), controls, `${why}: Retry and Read it in Decisions`);
  }
});

test('Retry on a review question whose read found no card says it is reading and hides what the last read gave until the new read ends', async () => {
  const cases = [
    { name: 'deliver', ask: deliverAsk(), first: panelCache([]), gave: 'No decision card is shown here for card 5: the saved queue holds none for it' },
    { name: 'marker', ask: markerAsk(), first: panelCache([reviewMerge({ missing: { fact: 'No screenshot', next: 'Add one.' } })]),
      gave: 'Proof missing: No screenshot. Add one.' },
  ];
  for (const { name, ask, first, gave } of cases) {
    const { host, reads, arrive } = await heldInbox();
    const arrival = arrive(ask);
    await reads.reached(1);
    reads.release(1, first);
    await arrival;
    const before = cardOf(host.render(), ask.key);
    assert.ok(strings(before).includes(gave), `${name}: the first read's line is drawn: ${strings(before).join(' | ')}`);
    const retried = host.click(buttonOf(host.render(), ask.key, 'Retry'));
    await reads.reached(2);
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(READING_LINE), `${name}: the card says it is reading: ${strings(card).join(' | ')}`);
    assert.ok(!strings(card).includes(gave), `${name}: what the last read gave is hidden`);
    assert.ok(!namesOf(host, ask).includes('Retry'), `${name}: no Retry while it reads`);
    reads.release(2, panelCache([reviewMerge()]));
    await retried;
    assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], `${name}: the new read's card is drawn`);
  }
});

test('a saved read that began before a review question never draws its card however late it lands, and the question says why with Retry', async () => {
  const line = 'Decision card not read: a queue read that began before this question was saved last';
  const older = () => ({ ...panelCache([earlierMerge()]), readStartedAt: new Date(Date.now() - 60_000).toISOString(), readId: 'decisions' });
  const write = async (host, saved) => {
    host.setCache(saved);
    await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  };
  const cases = [
    { name: 'deliver', ask: deliverAsk(), controls: ['No, put aside', READ_IN_DECISIONS, 'Retry'] },
    { name: 'marker', ask: markerAsk(), controls: ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)] },
  ];
  for (const { name, ask, controls } of cases) {
    const assertNotRead = (host, why) => {
      const card = cardOf(host.render(), ask.key);
      assert.ok(strings(card).includes(line), `${name}, ${why}: the card says why: ${strings(card).join(' | ')}`);
      assert.ok(!strings(card).includes('The earlier read') && !strings(card).includes('Release the marker panel'), `${name}, ${why}: no merge title of either read`);
      assert.deepEqual(decisionCards(card), [], `${name}, ${why}: no decision card`);
      assert.deepEqual(imagePaths(card), [], `${name}, ${why}: no screenshot`);
      assert.deepEqual(namesOf(host, ask), controls, `${name}, ${why}: Retry and Read it in Decisions, and no approval`);
    };

    const { host, reads, arrive } = await heldInbox(panelCache([earlierMerge()]));
    const arrival = arrive(ask);
    await reads.reached(1);
    const asked = Date.now();
    // The panel takes no start later than now, so the later read begins once the clock has passed the ask.
    while (Date.now() <= asked) await nextTurn();
    await write(host, { ...panelCache([reviewMerge()]), readStartedAt: new Date().toISOString() });
    const during = cardOf(host.render(), ask.key);
    assert.ok(strings(during).includes(READING_LINE), `${name}: a later saved read leaves the card reading: ${strings(during).join(' | ')}`);
    assert.deepEqual(decisionCards(during), [], `${name}: and draws no decision card while its own refresh runs`);

    reads.release(1, panelCache([reviewMerge()]));
    await arrival;
    assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], `${name}: its own read draws the card`);

    await write(host, older());
    assertNotRead(host, 'an older read saved last');
    assert.equal(refreshesOf(host).length, 1, `${name}: no second refresh runs by itself`);

    const retried = host.click(buttonOf(host.render(), ask.key, 'Retry'));
    await reads.reached(2);
    reads.release(2, panelCache([reviewMerge()]));
    await retried;
    assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], `${name}: Retry draws the card again`);

    const fresh = await heldInbox();
    const freshArrival = fresh.arrive(ask);
    await fresh.reads.reached(1);
    fresh.reads.release(1, older());
    await freshArrival;
    assertNotRead(fresh.host, 'its own refresh ended on an older saved read');
  }
});

// Card #414, slice 6, the rail. The expected words, order, commands and store names are written by hand from the plan's
// claims 6.1 to 6.8 and its Visual direction.
const HANDLED_STORE = 'fabraik-queue.handled';
const FAILURES_STORE = 'fabraik-queue.failures';
const FAILURE_LABEL = 'Unresolved delivery failure';
// The Decisions view opened as Herdr opens it, over a saved read and whatever the shared store already holds.
async function openedDecisions(cache, /** @type {import('./herdr-queue-fixtures.mjs').Exec} */ execResult = OK, shared = {}, props = DECISIONS) {
  const host = await loadPanel(execResult, props, { lifecycle: true });
  host.sharedState = shared;
  host.setCache(cache);
  await host.started();
  return host;
}
// The rail is everything drawn before the detail pane.
function railNodes(tree) {
  const nodes = [...walk(tree)].map(([node]) => node);
  const pane = nodes.findIndex((node) => node.elementId === 'fabraik-queue-list');
  assert.ok(pane >= 0, 'the detail pane is drawn');
  return nodes.slice(0, pane);
}
const rowKeys = (tree) => railNodes(tree).flatMap((node) => (node.elementId?.startsWith('fabraik-queue-row:')
  ? [node.elementId.slice('fabraik-queue-row:'.length)] : []));
const waitingCount = (tree) => topCounts(tree)[0]?.text;
// The receipts drawn, each by its card and title, in drawn order.
const receiptsOf = (tree) => strings(tree).filter((line) => /^a card \d+, a\d+$/.test(line));
// Each delivery failure card drawn: the nearest element above its label that holds its Dismiss.
function failureCards(tree) {
  const parents = new Map(walk(tree));
  return [...parents.keys()].filter((node) => node.kids.includes(FAILURE_LABEL)).map((label) => {
    let card = label;
    while (card !== null && !buttonsIn(card).some((button) => nameOf(button) === 'Dismiss')) card = parents.get(card);
    assert.ok(card, 'a delivery failure card holds its Dismiss');
    return card;
  });
}
function failureCard(tree) {
  const cards = failureCards(tree);
  assert.equal(cards.length, 1, `one delivery failure card is drawn, found ${cards.length}: ${strings(tree).join(' | ')}`);
  return cards[0];
}
// Sends `words` as the answer to the merge of `key`, which the queue stub then takes or refuses.
async function sendWords(host, key, card, words) {
  await selectCard(host, key);
  host.type(boxOf(host.render(), `Answer to card ${card}`), words);
  await host.click(named(host.render(), sendName(card)));
}

// new behaviour (card #414, claim 6.1): a merge and the open question asking about it are one card.
test('a waiting merge and the open question asking about it are one card and one count, any other question hides nothing and takes no control, and the Board keeps its merge row', async () => {
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION, decisionCard: 'Ship it.' });
  const ask = (question, fields) => waitingMenu(1, { version: DELIVER_VERSION, questions: [question], ...fields });
  const approval = { question: 'Accept the gaps?', header: 'Gaps', multiSelect: false,
    options: [{ label: 'Merge and accept these testing gaps' }, { label: 'Park the card' }] };
  const one = { mergeRow: false, menuRow: true, controls: [], count: '1 waiting' };
  const two = { mergeRow: true, menuRow: true, controls: ['Put aside', 'Send'], count: '2 waiting' };
  const rows = [
    { why: 'an open deliver question', menu: ask(DELIVER_QUESTION), expected: one },
    { why: 'an open marker question', menu: ask(MARKER_QUESTION), expected: one },
    { why: 'an open approval question', menu: ask(approval), expected: one },
    { why: 'a deliver question just answered', menu: ask(DELIVER_QUESTION), press: 'Yes, deliver',
      expected: { mergeRow: true, menuRow: false, controls: ['Put aside', 'Send'], count: '1 waiting' } },
    { why: 'an unrelated question', menu: ask(SINGLE_QUESTION), expected: two },
    { why: 'an undelivered question whose session is gone',
      menu: ask(DELIVER_QUESTION, { delivery: 'undelivered', answerable: false, cause: "the job's session is gone" }), expected: two },
  ];
  const observed = [];
  for (const { why, menu, press } of rows) {
    const host = await decisionsScene(panelCache([merge, menu]));
    if (press !== undefined) {
      if (railRowOf(host.render(), menu.key)) await selectCard(host, menu.key);
      await host.click(buttonOf(host.render(), menu.key, press));
    }
    const mergeRow = railRowOf(host.render(), merge.key) !== undefined;
    if (mergeRow) await selectCard(host, merge.key);
    const tree = host.render();
    observed.push({ why, mergeRow, menuRow: railRowOf(tree, menu.key) !== undefined, controls: itemNames(tree, merge.key), count: waitingCount(tree) });
  }
  assert.deepEqual(observed, rows.map(({ why, expected }) => ({ why, ...expected })));

  const boards = [boardOf('a', [boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })])];
  const board = await boardScene('/repos/a', { ...panelCache([merge, ask(DELIVER_QUESTION)]), boards });
  const entries = buttonsIn(board.render()).filter((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`)).map(labelOf);
  assert.ok(entries.includes('Merge awaiting your yes, card 5, a5'), `the Board keeps its merge row: ${entries.join(' | ')}`);

  // card #414, slice 6 repair, T1 (existing behaviour): the Board sheet leaves a merge whose question waits to that question.
  await board.click(nodeWithId(board.render(), `${BOARD_ID}needs-${keyOf(5)}`));
  const sheet = nodeWithId(board.render(), SHEET_ID);
  assert.ok(sheet, 'the Board sheet of the card is open');
  assert.ok(strings(sheet).includes('Answer this card at its waiting menu, where the job waits for your answer'),
    `the sheet says to answer at the waiting menu: ${strings(sheet).join(' | ')}`);
  assert.deepEqual(itemNames(sheet, merge.key), [], 'and offers the merge no control of its own');

  // card #414, slice 6 repair R2: only a menu is answered by a delivery state, so a merge or a question carrying one waits.
  const stated = [];
  const states = ['sent', 'queued', 'delivered'];
  for (const delivery of states) {
    const tree = (await decisionsScene(panelCache([queueItem('merge', 5, { delivery }), queueItem('question', 6, { answerable: true, delivery })]))).render();
    stated.push({ delivery, rows: rowKeys(tree).sort(), count: waitingCount(tree) });
  }
  assert.deepEqual(stated, states.map((delivery) => ({ delivery, rows: [keyOf(5), keyOf(6)], count: '2 waiting' })));

  // card #414, owner-chosen last repair R1 (new behaviour): an approval question's card reads its merge, with the
  // question's words in a last block. Where the merge misses its proof, the question stands alone, once.
  const [changed, rest, reason, advice] = ['The panel gains a release.', 'The second paragraph explains the risk.', 'check; sign-off',
    'Release it after the screenshots.'];
  const words = ['Do you accept what the review left?', 'Merge it as it stands', 'Keep the job open'];
  const unproven = { fact: 'no saved write-up for its worktree', next: 'Reopen the job session.' };
  const blocks = ['What changed', 'Why it waited', 'Recommendation', 'Decision card', 'Rest of the decision card'];
  const read = [];
  const wanted = [];
  for (const label of [DEFER_LABEL, 'Merge and accept these testing gaps', SETTINGS_LABEL]) {
    const menu = ask({ question: words[0], header: 'Gaps', multiSelect: false,
      options: [{ label, description: words[1] }, { label: 'Park the card', description: words[2] }] }, { approvals: { [label]: null } });
    for (const [proof, fields] of /** @type {const} */ ([
      ['saved', { changed, rest, reason, recommendation: advice, decisionCard: `${changed}\n\n${rest}` }],
      ['missing', { missing: unproven }],
    ])) {
      const host = await selectedScene([queueItem('merge', 5, { ...DELIVER_VERSION, ...fields }), menu], menu.key);
      const tree = host.render();
      const column = nodeWithId(tree, `fabraik-queue-reading:${menu.key}`);
      const text = flatText(column);
      const times = (part) => text.split(part).length - 1;
      read.push({ label, proof, words: words.map(times), parts: [changed, reason, advice, rest].map(times),
        blocks: blocks.filter((name) => strings(column).includes(name)),
        controls: [label, 'Park the card'].filter((name) => buttonOf(tree, menu.key, name) !== undefined) });
      const saved = proof === 'saved';
      wanted.push({ label, proof, words: [1, 1, 1], parts: saved ? [1, 1, 1, 1] : [0, 0, 0, 0],
        blocks: saved ? ['What changed', 'Why it waited', 'Recommendation', 'Rest of the decision card'] : [],
        controls: [label, 'Park the card'] });
    }
  }
  assert.deepEqual(read, wanted);
});

// new behaviour (card #414, claim 6.2): the project select filters the rail alone.
test('the project select counts each project, filters only the rail, moves by arrow keys and never hides a delivery failure', async () => {
  const items = [inRepository('alpha', 'question', 6, { answerable: true }), inRepository('alpha', 'failure', 10), inRepository('beta', 'merge', 5)];
  const boards = [boardOf('alpha', []), boardOf('beta', []), boardOf('gamma', [], { unreadable: 'its remote refused' }), boardOf('delta', [])];
  const host = await openedDecisions({ ...panelCache(items), boards },
    (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK), {}, { ...DECISIONS, overlay: 'overlay-1' });
  const select = () => {
    const found = nodesOf(host.render(), 'select');
    assert.equal(found.length, 1, `one project select is drawn, found ${found.length}`);
    return found[0];
  };
  const trigger = () => nodesOf(select(), 'popup')[0].kids[0];
  const options = () => [...walk(select())].map(([node]) => node).filter((node) => called(node, 'role').at(-1)?.[0] === 'list_box_option');
  const names = () => options().map(flatText);
  const highlighted = () => {
    const at = options().flatMap((option, index) => (lastCall(option, 'bg') === 'hover' ? [index] : []));
    assert.equal(at.length, 1, `one row is highlighted, found ${at.length} among ${names().join(' | ')}`);
    return at[0];
  };
  const checked = () => options().filter((option) => iconPaths(option).includes('mods/workspace-chrome/check.svg')).map(flatText);
  const key = (name) => host.task((cx) => {
    const list = [...walk(nodesOf(select(), 'popup')[0])].map(([node]) => node).find((node) => node !== trigger() && node.keyDown);
    assert.ok(list, 'the open list handles key presses');
    list.keyDown({ key: name, keystroke: name, key_char: name, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }, cx);
  });
  const enter = () => host.task((cx) => called(select(), 'on_confirm').at(-1)[0](null, cx));
  const pick = async (project) => {
    await host.click(trigger());
    for (let step = 0; !project.test(names()[highlighted()]) && step < options().length; step += 1) await key('down');
    assert.match(names()[highlighted()], project);
    await enter();
  };

  assert.equal(flatText(trigger()), 'All projects (3)');
  assert.deepEqual(options(), [], 'the list is closed at first');
  await host.click(trigger());
  for (const row of [/^All projects\W*3\W*$/, /^alpha\W*2\W*$/, /^beta\W*1\W*$/, /^delta\W*0\W*$/, /^gamma\W*not read\W*$/]) {
    assert.equal(names().filter((name) => row.test(name)).length, 1, `one row reads ${row}: ${names().join(' | ')}`);
  }
  assert.equal(names().length, 5, `every project in the read is listed: ${names().join(' | ')}`);
  assert.match(names()[highlighted()], /^All projects/);
  assert.equal(checked().length, 1, 'one row carries the check');
  assert.match(checked()[0], /^All projects/);
  const first = highlighted();
  await key('down');
  assert.equal(highlighted(), first + 1, 'down moves the highlight one row on');
  await key('down');
  assert.equal(highlighted(), first + 2);
  await key('up');
  assert.equal(highlighted(), first + 1, 'up moves it back');
  await host.task((cx) => called(select(), 'on_open_change').at(-1)[0](false, cx));
  assert.deepEqual(options(), [], 'Esc closes the list');
  assert.deepEqual(host.closedOverlays, [], 'and leaves Decisions open');

  await sendWords(host, '/repos/beta#5', 5, 'yes');
  failureCard(host.render());
  await pick(/^alpha/);
  host.runDue();
  let tree = host.render();
  assert.equal(flatText(trigger()), 'alpha (2)');
  assert.deepEqual(rowKeys(tree).sort(), ['/repos/alpha#10', '/repos/alpha#6'], 'the rail holds the picked project alone');
  assert.equal(waitingCount(tree), '3 waiting', 'the header counts every project');
  failureCard(tree);
  const root = [...walk(tree)].map(([node]) => node).find((node) => node.keyDown);
  assert.equal(called(root, 'track_focus').at(-1)?.[0].focused, true, 'after Enter the view holds the keyboard');

  await pick(/^delta/);
  tree = host.render();
  assert.deepEqual(rowKeys(tree), []);
  assert.ok(strings(tree).includes('Nothing in delta needs you'), `the empty filter says so: ${strings(tree).join(' | ')}`);
  assert.ok(!strings(tree).includes('Nothing needs you'), 'never that nothing at all waits');
  failureCard(tree);
  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-1'], 'Esc then closes Decisions');

  // card #414, slice 6 repair R5: a count read only in part is said to be not read, in the switch and in the select.
  const line = 'alpha: a source could not be read';
  const partial = await openedDecisions({ ...panelCache([inRepository('alpha', 'question', 6, { answerable: true })]), problems: [line],
    boards: [boardOf('alpha', [], { problems: [line] }), boardOf('delta', [])] });
  assert.ok(waitingCount(partial.render()).includes('not read'), 'the header says the waiting count is not read');
  assert.equal(switchNames(partial.render())[0], 'Waiting (not read), current list');
  const partialSelect = () => nodesOf(partial.render(), 'select')[0];
  const partialTrigger = () => nodesOf(partialSelect(), 'popup')[0].kids[0];
  assert.equal(flatText(partialTrigger()), 'All projects (not read)');
  await partial.click(partialTrigger());
  const listed = [...walk(partialSelect())].map(([node]) => node).filter((node) => called(node, 'role').at(-1)?.[0] === 'list_box_option').map(flatText);
  assert.equal(listed.length, 3, `all projects and both read ones are listed: ${listed.join(' | ')}`);
  for (const row of [/^All projects\W*not read\W*$/, /^alpha\W*not read\W*$/, /^delta\W*0\W*$/]) {
    assert.equal(listed.filter((name) => row.test(name)).length, 1, `one row reads ${row}: ${listed.join(' | ')}`);
  }
});

// new behaviour (card #414, claim 6.10): the filter by keyboard, a press outside it and its highlighted row.
test('the project filter is a Tab stop from the start, gives the view the keyboard after the kit is done with a pick, closes on a press outside and shows its highlighted row', async () => {
  const items = [inRepository('alpha', 'question', 6, { answerable: true }), inRepository('beta', 'merge', 5)];
  const opened = (cache, folders) => openedDecisions({ ...cache, boards: folders.map((folder) => boardOf(folder, [])) }, OK, {},
    { ...DECISIONS, overlay: 'overlay-1' });
  const host = await opened(panelCache(items), ['alpha', 'beta', 'delta']);
  const select = (scene = host) => nodesOf(scene.render(), 'select')[0];
  const trigger = (scene = host) => nodesOf(select(scene), 'popup')[0].kids[0];
  const list = (scene = host) => nodeWithId(select(scene), 'fabraik-queue-projects');
  const options = () => [...walk(select())].map(([node]) => node).filter((node) => called(node, 'role').at(-1)?.[0] === 'list_box_option');
  const viewHolds = () => {
    const root = [...walk(host.render())].map(([node]) => node).find((node) => node.keyDown);
    return lastCall(root, 'track_focus').is_focused();
  };
  // What the kit leaves behind a pick or a press: the keyboard somewhere outside the panel.
  const dropKeyboard = () => { for (const handle of host.handles) handle.focused = false; };

  const control = lastCall(trigger(), 'track_focus');
  assert.ok(host.handles.includes(control), 'before any press the control tracks a focus handle');
  assert.equal(lastCall(trigger(), 'tab_stop'), true, 'and is a Tab stop');
  assert.equal(lastCall(select(), 'track_focus'), control, 'the select tracks the same handle');

  const ways = [
    { why: 'Enter', pick: () => host.task((cx) => lastCall(select(), 'on_confirm')(null, cx)) },
    { why: 'a press on a row', pick: () => host.click(options()[1]) },
  ];
  for (const { why, pick } of ways) {
    await host.click(trigger());
    await pick();
    assert.deepEqual(options(), [], `${why} closes the list`);
    dropKeyboard();
    assert.deepEqual(host.oneShots.map(({ ms }) => ms), [0], `${why} asks for the keyboard once the kit is done`);
    host.runDue();
    assert.equal(viewHolds(), true, `${why}: the view then holds the keyboard`);
  }

  // The list's box in the window; its control is the 30 high strip directly above it.
  const bounds = { x: 20, y: 200, width: 290, height: 122 };
  const press = (position, box) => host.task((cx) => handlerOf(list(), 'on_mouse_down_out')(
    { button: 'left', click_count: 1, position, ...(box === null ? {} : { bounds: box }) }, cx));
  const outside = [
    { why: 'right of the list', position: { x: 400, y: 250 } },
    { why: 'left of the list', position: { x: 5, y: 250 } },
    { why: 'below the list', position: { x: 165, y: 400 } },
    { why: 'above the control', position: { x: 165, y: 169 } },
    { why: 'right of the control', position: { x: 311, y: 185 } },
    { why: 'left of the control', position: { x: 19, y: 185 } },
    { why: 'with the control last reported as hovered', position: { x: 400, y: 250 }, hovered: true },
    { why: 'with no bounds', position: { x: 165, y: 185 }, box: null },
  ];
  for (const { why, position, hovered = false, box = bounds } of outside) {
    await host.click(trigger());
    if (hovered) await host.task((cx) => handlerOf(trigger(), 'on_hover')?.(true, cx));
    dropKeyboard();
    await press(position, box);
    assert.deepEqual(options(), [], `${why}: a press there closes the list`);
    assert.equal(viewHolds(), true, `${why}: and gives the view the keyboard at once`);
    assert.deepEqual(host.closedOverlays, [], `${why}: Decisions stays open`);
  }
  for (const position of [{ x: 165, y: 171 }, { x: 21, y: 199 }, { x: 309, y: 199 }]) {
    await host.click(trigger());
    await press(position, bounds);
    assert.equal(options().length, 4, `a press on the control at ${position.x}, ${position.y} leaves the list open`);
    await host.click(trigger());
    assert.deepEqual(options(), [], 'and the click of the control then closes it');
  }

  const highlighted = () => options().flatMap((option, index) => (called(option, 'aria_active_descendant').length > 0 ? [index] : []));
  const outlined = () => options().flatMap((option, index) => (lastCall(option, 'border_color') === 'foreground' ? [index] : []));
  const key = (name) => host.task((cx) => list().keyDown({ key: name, keystroke: name, key_char: name,
    modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }, cx));
  await host.click(trigger());
  // Four rows of 28 and 10 around them.
  assert.equal(lastCall(list(), 'h'), 122, 'the list has a definite height');
  const scroll = lastCall(list(), 'track_scroll');
  assert.ok(host.scrolls.includes(scroll), 'and tracks its scroll handle');
  const [first] = highlighted();
  for (const [name, at] of /** @type {[string | null, number][]} */ ([[null, first], ['down', first + 1], ['up', first]])) {
    if (name !== null) {
      await key(name);
      assert.equal(scroll.requests.at(-1), at, `${name} scrolls the list to the highlighted row`);
    }
    assert.deepEqual(highlighted(), [at], 'one row is highlighted');
    assert.deepEqual(outlined(), [at], 'and it alone is outlined in foreground');
    const widths = new Set(options().map((option) => JSON.stringify(option.calls.filter(([call]) => /^border(_\d+)?$/.test(call)))));
    assert.ok(widths.size === 1 && !widths.has('[]'), `every row has the same border width: ${[...widths].join(' | ')}`);
  }

  const many = await opened(panelCache([]), Array.from({ length: 18 }, (_, index) => `p${index}`));
  await many.click(trigger(many));
  assert.equal(lastCall(list(many), 'h'), 400, 'a long list is 400 high');

  const title = pathTo(railRowOf(host.render(), items[0].key), 'alpha6');
  assert.equal(title.flatMap((node) => called(node, 'line_height')).at(-1)?.[0], 1.35, "a rail card's title has the line height 1.35");

  // card #414, slice 6 repair, T9 and T8 (existing behaviour): opened with another project selected, the list takes the
  // keyboard and highlights that project.
  await host.click(trigger());
  await host.click(trigger());
  await host.click(options()[2]);
  host.runDue();
  assert.equal(flatText(trigger()), 'beta (1)');
  dropKeyboard();
  await host.click(trigger());
  assert.equal(lastCall(list(), 'track_focus').is_focused(), true, 'opening the list gives it the keyboard');
  assert.deepEqual(highlighted(), [2], 'the list highlights the selected project');
});

// new behaviour (card #414, claim 6.3): the rail's groups, titles, chips and waiting time.
test('the rail groups cards by repository, wraps a whole title and shows its chip and waiting time', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const long = 'Release the panel that draws every waiting decision of every project the owner works on without cutting a word';
  const merge = inRepository('alpha', 'merge', 5, { column: 'In review', title: long });
  const other = inRepository('beta', 'question', 7, { answerable: true });
  const question = inRepository('alpha', 'question', 6, { answerable: true });
  const today = waitingMenu(1, { repository: '/repos/alpha', card: '4', questions: [SINGLE_QUESTION], askedAt: new Date(2026, 10, 19, 14, 5).getTime() });
  const earlier = waitingMenu(2, { repository: '/repos/alpha', card: '8', questions: [SINGLE_QUESTION], askedAt: new Date(2026, 10, 18, 14, 5).getTime() });
  const retro = retroItem({ repository: '/repos/alpha', key: '/repos/alpha#60' });
  const failure = inRepository('beta', 'failure', 2);
  const tree = (await decisionsScene(panelCache([merge, other, question, today, earlier, retro, failure]))).render();

  const inRows = new Set(railNodes(tree).filter((node) => node.elementId?.startsWith('fabraik-queue-row:'))
    .flatMap((row) => [...walk(row)].map(([node]) => node)));
  const outline = railNodes(tree).flatMap((node) => {
    if (node.elementId?.startsWith('fabraik-queue-row:')) return [node.elementId.slice('fabraik-queue-row:'.length)];
    return inRows.has(node) ? [] : node.kids.filter((kid) => ['Holding up work', 'When you can', 'alpha', 'beta'].includes(kid));
  });
  assert.deepEqual(outline, [
    'Holding up work', 'alpha', merge.key, question.key, today.key, earlier.key, 'beta', other.key,
    'When you can', 'alpha', retro.key, 'beta', failure.key,
  ], 'each section groups its cards under their repository, in queue order');

  const row = (item) => railRowOf(tree, item.key);
  assert.ok(strings(row(merge)).includes(long), 'the title is drawn whole');
  const path = pathTo(row(merge), long);
  assert.deepEqual(path.flatMap((node) => node.calls.map(([name]) => name))
    .filter((name) => ['truncate', 'text_ellipsis', 'line_clamp', 'whitespace_nowrap'].includes(name)), [], 'and nothing cuts it');
  assert.equal(sizeOf(row(merge), long), 12.5);
  assert.ok(path.some((node) => called(node, 'font_semibold').length > 0), 'the title is semibold');

  for (const [item, label, role] of [[merge, 'Show me first', 'blocked'], [today, 'Live menu', 'blocked'], [retro, 'Weekly retro', 'accent'],
    [question, 'Blocking question', 'ansi5'], [failure, 'Run failed', 'blocked']]) {
    const chip = [...walk(row(item))].map(([node]) => node).find((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
    assert.ok(chip, `the row of ${item.key} draws its ${label} chip: ${strings(row(item)).join(' | ')}`);
    assert.equal(lastCall(chip, 'bg'), `${role}26`, `the ${label} chip is in ${role}`);
  }

  assert.ok(flatText(row(today)).includes('Waiting since 14:05'), flatText(row(today)));
  assert.ok(flatText(row(earlier)).includes('Waiting since 18 Nov, 14:05'), flatText(row(earlier)));
  assert.ok(flatText(row(merge)).includes('Wait time not recorded'), flatText(row(merge)));

  // card #414, slice 6 repair, T5 (existing behaviour): repositories that interleave in the queue are stepped through grouped.
  const walked = await decisionsScene(panelCache([merge, other, question, today, earlier, retro, failure]));
  const stepped = [];
  for (let step = 0; step < 7; step += 1) {
    stepped.push(...railNodes(walked.render()).filter((node) => node.elementId?.startsWith('fabraik-queue-row:') && lastCall(node, 'bg') === 'selected')
      .map((node) => node.elementId.slice('fabraik-queue-row:'.length)));
    await pressWith(walked, 'j');
  }
  assert.deepEqual(stepped, [merge, question, today, earlier, other, retro, failure].map((item) => item.key), 'j follows the drawn order');
});

// new behaviour (card #414, claim 6.4): Handled today survives reopening and is dated by when an item was handled.
test('Handled today keeps a receipt and its Undo when Decisions is opened again, counts an answer by when it was handled, and lists an earlier put-aside apart', async (t) => {
  const at = (day, hours, minutes = 0) => new Date(2026, 10, day, hours, minutes).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: at(11, 12) });
  // card #414, slice 7 repair, L5 (new behaviour): a Decisions receipt draws its reference and title whole.
  const LONG = 'Deliver the release footer, the reading column and every pull request link of the Decisions view';
  const long = await openedDecisions(panelCache([waitingMenu(4, { card: '24', handledAt: at(11, 12), delivery: 'delivered',
    answerable: false, questions: [{ ...DELIVER_QUESTION, header: LONG }] })]));
  await openHandled(long);
  const parents = new Map(walk(long.render()));
  const holding = (text) => [...parents.keys()].filter((node) => node.kids.some((kid) => typeof kid === 'string' && kid.includes(text)));
  for (const text of ['card 24', LONG]) {
    assert.ok(holding(text).length > 0, `the receipt draws ${text}`);
    for (const holder of holding(text)) {
      for (let node = holder; node; node = parents.get(node)) assert.deepEqual(called(node, 'truncate'), [], `${text} is under no truncated element`);
    }
  }

  const delivered = (n, card, askedAt, handledAt) => waitingMenu(n, { card, askedAt, handledAt, delivery: 'delivered', answerable: false });
  const earlierFailure = queueItem('failure', 10);
  const host = await openedDecisions(panelCache([earlierFailure]), (_program, args) => (args[1] === 'act' ? { code: 0, stdout: '{"r":5}\n', stderr: '' } : OK));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));

  t.mock.timers.setTime(at(12, 0, 30));
  const items = [queueItem('merge', 5), queueItem('question', 6, { answerable: true }), earlierFailure, queueItem('failure', 11),
    delivered(1, '21', at(11, 23, 50), at(12, 0, 10)), delivered(2, '22', at(11, 10), at(11, 11))];
  await reload(host, items);
  await selectCard(host, keyOf(5));
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  t.mock.timers.setTime(at(12, 0, 40));
  await selectCard(host, keyOf(11));
  await host.click(buttonOf(host.render(), keyOf(11), 'Dismiss'));

  const assertLists = async (why) => {
    assert.deepEqual(switchNames(host.render()), ['Waiting (1), current list', 'Handled today (3)'], why);
    await openHandled(host);
    const tree = host.render();
    assert.deepEqual(switchNames(tree), ['Waiting (1)', 'Handled today (3), current list'], why);
    assert.deepEqual(switchHalves(tree).map((half) => lastCall(half, 'bg') === 'selected'), [false, true], `${why}: the current half is on selected`);
    const receipts = ['a card 11, a11', 'a card 5, a5', 'a card 21, Deliver', 'Put aside earlier (1)', 'a card 10, a10'];
    assert.deepEqual(strings(tree).filter((line) => receipts.includes(line)), receipts, `${why}: today's newest first, then the earlier one apart`);
    assert.ok(!strings(tree).includes('a card 22, Deliver'), `${why}: an answer handled yesterday is not listed`);
    assert.deepEqual([keyOf(5), keyOf(11), keyOf(10)].map((key) => itemNames(tree, key)), [['Undo'], ['Undo'], ['Undo']], why);
  };
  await assertLists('as handled');
  await host.reopen();
  await assertLists('opened again');

  await host.click(undoOf(host.render(), 10));
  assert.deepEqual(switchNames(host.render()), ['Waiting (2)', 'Handled today (3), current list'], "Undo returns the earlier put-aside to Waiting");

  // card #414, slice 6 repair, T7 (existing behaviour): a read that began before an item was handled does not confirm it.
  const raced = await openedDecisions(panelCache([earlierFailure]), (_program, args) => (args[1] === 'act' ? { code: 0, stdout: '{"r":5}\n', stderr: '' } : OK));
  await raced.click(buttonOf(raced.render(), keyOf(10), 'Dismiss'));
  raced.setCache({ ...panelCache([]), readStartedAt: new Date(at(12, 0, 39)).toISOString() });
  await raced.panel.load();
  await reload(raced, [earlierFailure]);
  assert.deepEqual(switchNames(raced.render()), ['Waiting (0), current list', 'Handled today (1)'], 'the same version read again stays handled');

  // card #414, slice 6 repair R4: a menu whose version is no text is kept by its ask id, so his dismissal survives reopening.
  const gone = waitingMenu(3, { card: '23', version: DELIVER_VERSION, delivery: 'undelivered', answerable: false, cause: "the job's session is gone" });
  const kept = await openedDecisions(panelCache([gone]));
  await kept.click(buttonOf(kept.render(), gone.key, 'Dismiss'));
  await kept.reopen();
  assert.deepEqual(switchNames(kept.render()), ['Waiting (0), current list', 'Handled today (1)'], 'the dismissed menu stays handled when opened again');
  await openHandled(kept);
  assert.deepEqual(itemNames(kept.render(), gone.key), ['Undo'], 'its receipt offers Undo');
  await kept.click(buttonOf(kept.render(), gone.key, 'Undo'));
  assert.deepEqual(switchNames(kept.render()), ['Waiting (1)', 'Handled today (0), current list'], 'and Undo brings it back');
});

// new behaviour (card #414, final repair N1): a release is one act of the owner, so one receipt, also once its job has the answer.
test('a released question whose card then saves a newer version is one receipt in Handled today', async (t) => {
  const at = (day) => new Date(2026, 10, day, 12).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: at(11) });
  const RELEASED = 'Released at 1111111. Answer queued for the job';
  const answered = (_program, args) => (args[1] === 'show-first' ? { code: 0, stdout: `wake: answered t1/${menuAskId(1)}\n`, stderr: '' } : OK);
  // The release is pressed on day `released`; the next read, on day 11, holds the same question answered today.
  const handledToday = async (released) => {
    t.mock.timers.setTime(at(released));
    const question = jobMarker();
    const host = await openedAt(releaseCache([markedMerge(), question]), question.key, answered);
    await host.click(named(host.render(), APPROVE));
    t.mock.timers.setTime(at(11));
    host.setCache(releaseCache([markedMerge({ ...NEWER_VERSION, version: versionOf(99) }),
      jobMarker({ delivery: 'delivered', handledAt: at(11), answerable: false })]));
    await host.panel.load();
    const names = switchNames(host.render());
    await openHandled(host);
    const receipts = strings(host.render()).filter((line) => line.startsWith('a card 5, ')
      || line.startsWith('Released at ') || line.startsWith('Delivered to '));
    return { names, receipts };
  };
  const once = (receipt) => ({ names: ['Waiting (1), current list', 'Handled today (1)'], receipts: ['a card 5, a5', receipt] });

  assert.deepEqual(await handledToday(11), once(RELEASED), 'released today');
  // Existing behaviour: a release of an earlier day is not in today's list, so the answer that ended today is listed.
  assert.deepEqual(await handledToday(10), once('Delivered to the job'), 'released yesterday');
});

// new behaviour (card #414, claim 6.6): only a card another machine is known to hold sits apart.
test("a card held by another machine is parked under that machine's name, outside the waiting count, and one with no known machine still waits", async () => {
  const titles = ['Parked merge', 'Parked question', 'Held here', 'Unnamed question', 'Unnamed merge'];
  const away = { elsewhere: 'studio-mac' };
  const items = [
    titled('a', 'merge', 5, titles[0], away),
    titled('a', 'question', 6, titles[1], { ...away, heldOn: 'studio-mac' }),
    titled('a', 'question', 7, titles[2], { heldOn: 'this-box' }),
    titled('a', 'question', 8, titles[3]),
    titled('a', 'merge', 9, titles[4]),
  ];
  const host = await decisionsScene(panelCache(items));
  const tree = host.render();
  assert.equal(waitingCount(tree), '3 waiting');
  assert.equal(switchNames(tree)[0], 'Waiting (3), current list');
  /** @type {Record<string, string[]>} */
  const rail = {};
  let section = /** @type {string | null} */ (null);
  for (const node of railNodes(tree)) {
    section = node.kids.find((kid) => ['Holding up work', 'When you can', 'Parked (2)'].includes(kid)) ?? section;
    const title = node.kind === 'button' ? titles.find((found) => flatText(node).includes(found)) : undefined;
    if (title !== undefined && section !== null) (rail[section] ??= []).push(title);
  }
  assert.deepEqual(rail, { 'Holding up work': titles.slice(2), 'Parked (2)': titles.slice(0, 2) });
  const cardOfTitle = (title) => railNodes(host.render()).find((node) => node.kind === 'button' && flatText(node).includes(title));
  for (const title of titles.slice(0, 2)) assert.ok(flatText(cardOfTitle(title)).includes('Parked on studio-mac'), flatText(cardOfTitle(title)));
  for (const title of titles.slice(2)) assert.ok(!flatText(cardOfTitle(title)).includes('Parked'), flatText(cardOfTitle(title)));

  await host.click(cardOfTitle(titles[1]));
  assert.equal(selectedTitle(host.render(), titles), titles[1], 'a press selects a parked card');

  // card #414, slice 6 repair, T2 (existing behaviour): only a merge or a question is ever parked.
  const broke = titled('a', 'failure', 10, 'Build broke', away);
  const elsewhere = (await decisionsScene(panelCache([broke]))).render();
  assert.equal(waitingCount(elsewhere), '1 waiting', 'a failure carrying a machine is counted');
  assert.deepEqual(rowKeys(elsewhere), [broke.key], 'and waits in the rail');
  assert.ok(!strings(elsewhere).some((line) => line.startsWith('Parked')), `nothing is parked: ${strings(elsewhere).join(' | ')}`);
});

// new behaviour (card #414, claim 6.7): a failed handoff stays until resolved and repeats no word of the owner's.
test('a failed Coordinator handoff stays a delivery failure until it is sent or dismissed, repeats none of the reply and opens the Coordinator that takes it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const items = [queueItem('merge', 5)];
  const boards = (home, rest) => [boardOf('a', [], { moves: true, places: true, home, coordinator: { unread: 'it is enrolled' } }), ...rest];
  const homeBoard = boardOf('home', [], { moves: true, places: true, coordinator: { runtime: 'codex', installed: ['claude', 'codex'] } });
  let answer = /** @type {(reply: string) => typeof OK} */ (() => OK);
  const exec = (_program, args) => (args[1] === 'act' ? answer(args[5]) : OK);
  // Every string the tree holds, as text and as the argument of a call, such as a tooltip or a label.
  const drawn = (tree) => JSON.stringify([...walk(tree)].map(([node]) => [node.kids.filter((kid) => typeof kid === 'string'),
    node.calls.flatMap(([, args]) => args.flat().filter((arg) => typeof arg === 'string')), node.elementId, node.path]));
  const assertSecret = (host, phrases, why) => {
    for (const [place, text] of [['drawn tree', drawn(host.render())], ['shared store', JSON.stringify([host.sharedState, host.sets])]]) {
      for (const phrase of phrases) assert.ok(!text.includes(phrase), `${why}: ${phrase} is in the ${place}`);
    }
  };
  const failures = (host) => Object.keys(host.sharedState[FAILURES_STORE] ?? {}).length;
  const assertCard = (host, cause) => {
    const tree = host.render();
    const card = failureCard(tree);
    const lines = strings(card);
    assert.ok(lines.some((line) => line.includes('a5')), `the card names the title: ${lines.join(' | ')}`);
    assert.ok(lines.some((line) => /(card |#)5\b/.test(line)), `the card names its reference: ${lines.join(' | ')}`);
    assert.ok(lines.some((line) => line.includes(cause)), `the card says ${cause}: ${lines.join(' | ')}`);
    assert.deepEqual(buttonsIn(card).map(nameOf).sort(), ['Dismiss', 'Open Coordinator']);
    const order = [...walk(tree)].map(([node]) => node);
    assert.ok(order.indexOf(card) < order.indexOf(railRowOf(tree, keyOf(5))), 'it stands before the rail cards');
    assert.equal(failures(host), 1, 'it is kept in the shared store');
  };

  const host = await openedDecisions({ ...panelCache(items), boards: boards('/repos/home', [homeBoard]) }, exec);
  host.spaceList = [herdrSpace('s1', '/repos/home', [herdrTab('t1', 'Coordinator')])];
  host.paneList = [herdrPane('p1', 't1', null, /** @type {any} any because herdrPane types a full agent, and a shell pane holds none */ ({ name: 'bash', key: 'bash', shell: true, agent: false }))];
  answer = (reply) => { throw new Error(`the process broke near ${reply}`); };
  await sendWords(host, keyOf(5), 5, 'ZEBRAQUARTZ keep going');
  assert.ok(strings(host.render()).includes('Send answer failed: the queue command could not run'), strings(host.render()).join(' | '));
  assertCard(host, 'the queue command could not run');
  assertSecret(host, ['ZEBRAQUARTZ'], 'a command that could not run');

  answer = (reply) => ({ code: 1, stdout: '', stderr: `queue: cannot take ${JSON.stringify(reply)}\n` });
  await sendWords(host, keyOf(5), 5, 'OKAPIFLINT first line\nNARWHALQUILL second line');
  assert.ok(strings(host.render()).includes('Send answer failed: the queue refused it'), strings(host.render()).join(' | '));
  assertCard(host, 'the queue refused it');
  assertSecret(host, ['ZEBRAQUARTZ', 'OKAPIFLINT', 'NARWHALQUILL'], 'a refusal that echoes the reply');

  t.mock.timers.setTime(NOON_12TH + 30 * 24 * 3600_000);
  host.setCache({ ...panelCache(items), boards: boards('/repos/home', [homeBoard]) });
  await host.reopen();
  assertCard(host, 'the queue refused it');

  await host.click(named(failureCard(host.render()), 'Open Coordinator'));
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'open-coordinator'), [queueCall('open-coordinator', '/repos/home')],
    "the Home's Coordinator is opened, with no runtime");
  assert.ok(strings(host.render()).includes("Requested this project's Coordinator."), strings(host.render()).join(' | '));

  await host.click(named(failureCard(host.render()), 'Dismiss'));
  assert.deepEqual([failureCards(host.render()).length, failures(host)], [0, 0], 'Dismiss removes it');
  await host.reopen();
  assert.equal(failureCards(host.render()).length, 0, 'and it stays removed');
  await sendWords(host, keyOf(5), 5, 'yes');
  assertCard(host, 'the queue refused it');
  answer = () => OK;
  await sendWords(host, keyOf(5), 5, 'yes');
  assert.deepEqual([failureCards(host.render()).length, failures(host)], [0, 0], 'a send that succeeds removes it');

  // The words a failure card holds with its Home in the read, before anything is pressed.
  const failed = async (home, rest) => {
    const scene = await openedDecisions({ ...panelCache(items), boards: boards(home, rest) },
      (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK));
    await sendWords(scene, keyOf(5), 5, 'yes');
    return scene;
  };
  const usual = strings(failureCard((await failed('/repos/home', [homeBoard])).render()));
  const missing = await failed('/repos/gone', []);
  // card #414, slice 6 repair, T10 (existing behaviour): the missing Home's words, whole.
  const said = strings(failureCard(missing.render()));
  assert.ok(said.includes("This project's Home is not in this read"), `the card says the Home is not in the read: ${said.join(' | ')}`);
  await missing.click(named(failureCard(missing.render()), 'Open Coordinator'));
  assert.deepEqual(ran(missing).filter(({ args }) => args[1] === 'open-coordinator'), [], 'no command runs for a Home the read lacks');
  assert.ok(strings(failureCard(missing.render())).some((line) => !usual.includes(line)), 'and the card says so beside the button');

  // card #414, slice 6 repair R1: a project whose Home could not be read has no Coordinator to open.
  const failedOn = async (fields) => {
    const scene = await openedDecisions({ ...panelCache(items), boards: [boardOf('a', [], { moves: true, places: true, ...fields })] },
      (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK));
    await sendWords(scene, keyOf(5), 5, 'yes');
    return scene;
  };
  const opens = (scene) => ran(scene).filter(({ args }) => args[1] === 'open-coordinator');
  const withheld = 'not read, as more than one Home enrolls it: /repos/home, /repos/hub';
  for (const [why, fields] of /** @type {[string, object][]} */ ([
    ['a withheld board with its cause', { unreadable: withheld, homeUnread: withheld }],
    ['a board with no cause of its own', { homeUnread: withheld }],
  ])) {
    const scene = await failedOn(fields);
    const card = () => failureCard(scene.render());
    assert.equal(isDisabled(named(card(), 'Open Coordinator')), true, `${why}: Open Coordinator is off`);
    assert.ok(strings(card()).includes("This project's Home could not be read"), `${why}: ${strings(card()).join(' | ')}`);
    await scene.click(named(card(), 'Open Coordinator'));
    assert.deepEqual(opens(scene), [], `${why}: no command runs`);
  }
  const alone = await failedOn({ unreadable: 'its remote refused' });
  await alone.click(named(failureCard(alone.render()), 'Open Coordinator'));
  assert.deepEqual(opens(alone), [queueCall('open-coordinator', '/repos/a')], "a standalone project's unreadable board still opens");

  // Card #414, final review repair F6 (new behaviour, save the first row): the press reads the running Coordinator again,
  // so one whose tab, pane or space has gone since the drawing is not gone to.
  const rows = [
    { why: 'nothing gone', gone: () => {}, expected: { selected: [['pane.focus', { terminal: 'term-p1' }]], left: true, redraw: false } },
    { why: 'its tab gone', gone: (host) => { host.spaceList = [herdrSpace('s1', '/repos/home', [])]; },
      expected: { selected: [], left: false, redraw: true, off: false, unread: [] } },
    { why: 'its pane gone', gone: (host) => { host.paneList = []; },
      expected: { selected: [], left: false, redraw: true, off: true, unread: ['Coordinator state unread: its Coordinator pane is ambiguous'] } },
    { why: 'its space gone', gone: (host) => { host.spaceList = []; },
      expected: { selected: [], left: false, redraw: true, off: false, unread: [] } },
  ];
  const observed = [];
  for (const { why, gone, expected } of rows) {
    const scene = await openedDecisions({ ...panelCache(items), boards: boards('/repos/home', [homeBoard]) },
      (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK));
    scene.spaceList = [herdrSpace('s1', '/repos/home', [herdrTab('t1', 'Coordinator')])];
    scene.paneList = [herdrPane('p1', 't1', 'working')];
    await sendWords(scene, keyOf(5), 5, 'yes');
    const open = named(failureCard(scene.render()), 'Open Coordinator');
    assert.equal(isDisabled(open), false, `${why}: the running Coordinator's control is on as drawn`);
    gone(scene);
    const notified = scene.notified;
    /** @type {string | null} */
    let error = null;
    try {
      await scene.click(open);
    } catch (thrown) {
      error = String(thrown);
    }
    const left = scene.closedOverlays.length > 0;
    const seen = { why, error, selected: scene.runs.filter(([name]) => name === 'pane.focus'), left, redraw: scene.notified > notified };
    if (expected.off !== undefined) {
      const card = failureCard(scene.render());
      Object.assign(seen, { off: isDisabled(named(card, 'Open Coordinator')),
        unread: strings(card).filter((line) => line.startsWith('Coordinator state unread')) });
    }
    observed.push(seen);
  }
  assert.deepEqual(observed, rows.map(({ why, expected }) => ({ why, error: null, ...expected })));
});

// new behaviour (card #414, claim 6.8): a hostile shared store.
test('a malformed handled or failure record draws nothing, names the cause and is left in place beside the good ones', async () => {
  const items = [queueItem('merge', 5), queueItem('merge', 6), queueItem('failure', 10), queueItem('failure', 11)];
  const refuse = (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK);

  // card #414, slice 7 repair, C10 (existing behaviour): records written by hand, each wrong in one field; a stored null in
  // an optional field is malformed like any other wrong value.
  const stamped = new Date().toISOString();
  const handledOf = (card, fields, itemFields = {}) => [`${keyOf(card)}@${versionOf(card)}`, { at: stamped, receipt: 'Dismissed',
    local: true, confirmed: false, ...fields, item: { category: 'failure', key: keyOf(card), version: versionOf(card),
      repository: '/repos/a', card, title: `a${card}`, label: 'Run failed', ...itemFields } }];
  const failureOf = (card, fields) => ({ at: stamped, repository: '/repos/a', card, title: `a${card}`, kind: 'release',
    cause: 'the marker is off, but the job was not told', ...fields });
  const wrongHandled = Object.fromEntries([
    handledOf(95, { fence: { head: DELIVER_VERSION.head } }),
    handledOf(96, {}, { askId: null }),
  ]);
  const wrongFailures = {
    '/repos/a#97': failureOf(97, { kind: 'answer', cause: 'a cause no command gives' }),
    '/repos/a#98:release': failureOf(98, { card: undefined }),
    '/repos/a#99:release': failureOf(99, { terminal: null }),
  };
  const preset = () => ({ [HANDLED_STORE]: structuredClone(wrongHandled), [FAILURES_STORE]: { ...wrongFailures } });
  const wrong = await openedDecisions(panelCache(items), refuse, preset());
  const notices = [...Object.keys(wrongHandled).map((key) => `Handled card not read: ${key}`),
    ...Object.keys(wrongFailures).map((key) => `Delivery failure not read: ${key}`)];
  for (const line of notices) assert.ok(strings(wrong.render()).includes(line), `${line}: ${strings(wrong.render()).join(' | ')}`);
  assert.equal(switchNames(wrong.render())[1], 'Handled today (0)', 'no wrong handled record is drawn');
  assert.equal(failureCards(wrong.render()).length, 0, 'no wrong failure is drawn');

  // card #414, slice 7 repair, L6 (new behaviour): a notice takes its list's width and may shrink, so a long key wraps.
  const docked = await inboxScene({ agents: [] });
  docked.sharedState = preset();
  const dockedNotices = Object.keys(wrongHandled).map((key) => `Handled card not read: ${key}`);
  for (const [view, host, lines] of /** @type {const} */ ([['Decisions', wrong, notices], ['the docked Inbox', docked, dockedNotices]])) {
    const nodes = [...walk(host.render())].map(([node]) => node);
    for (const line of lines) {
      const notice = nodes.find((node) => node.kids.includes(line));
      assert.ok(notice, `${view}: ${line} is drawn`);
      assert.ok(called(notice, 'w_full').length > 0, `${view}: ${line} takes the full width`);
      assert.equal(lastCall(notice, 'min_w'), 0, `${view}: ${line} may shrink`);
    }
  }

  const dismiss = async (host, card) => {
    await selectCard(host, keyOf(card));
    await host.click(buttonOf(host.render(), keyOf(card), 'Dismiss'));
  };

  const written = await openedDecisions(panelCache(items), refuse);
  await dismiss(written, 10);
  await sendWords(written, keyOf(5), 5, 'yes');
  const handled = Object.values(written.sharedState[HANDLED_STORE] ?? {});
  assert.equal(handled.length, 1, 'the dismissed card is written to the shared handled store');
  const failed = Object.values(written.sharedState[FAILURES_STORE] ?? {});
  assert.equal(failed.length, 1, 'the failed send is written to the shared failure store');

  const badHandled = { '/repos/a#91@bad': 'nonsense', '/repos/a#92@bad': { ...handled[0], at: 7 } };
  const badFailures = { '/repos/a#93': null, '/repos/a#94': { ...failed[0], kind: 'other' } };
  const host = await openedDecisions(panelCache(items), refuse, {
    [HANDLED_STORE]: { ...written.sharedState[HANDLED_STORE], ...badHandled },
    [FAILURES_STORE]: { ...written.sharedState[FAILURES_STORE], ...badFailures },
  });
  let lines = strings(host.render());
  for (const key of Object.keys(badHandled)) assert.ok(lines.includes(`Handled card not read: ${key}`), lines.join(' | '));
  for (const key of Object.keys(badFailures)) assert.ok(lines.includes(`Delivery failure not read: ${key}`), lines.join(' | '));
  assert.equal(switchNames(host.render())[1], 'Handled today (1)', 'a malformed handled record draws nothing');
  failureCard(host.render());

  await dismiss(host, 11);
  await sendWords(host, keyOf(6), 6, 'yes');
  assert.equal(failureCards(host.render()).length, 2, 'the good records and the new ones are drawn');
  for (const [store, bad] of /** @type {[string, object][]} */ ([[HANDLED_STORE, badHandled], [FAILURES_STORE, badFailures]])) {
    for (const [key, record] of Object.entries(bad)) assert.deepEqual(host.sharedState[store][key], record, `${key} is left in place`);
  }

  const unreadable = await openedDecisions(panelCache(items), refuse, { [HANDLED_STORE]: 'not a record', [FAILURES_STORE]: ['not a record'] });
  await dismiss(unreadable, 10);
  await sendWords(unreadable, keyOf(5), 5, 'yes');
  await openHandled(unreadable);
  lines = strings(unreadable.render());
  for (const start of ['Handled cards not read: ', 'Delivery failures not read: ']) {
    assert.ok(lines.some((line) => line.startsWith(start)), `${start}is said: ${lines.join(' | ')}`);
  }
  assert.ok(lines.includes('a card 10, a10'), 'a new mark stays in this copy under the notice');
  assert.deepEqual(unreadable.sharedState, { [HANDLED_STORE]: 'not a record', [FAILURES_STORE]: ['not a record'] }, 'neither store is written over');

  // card #414, slice 6 repair, T3 (existing behaviour): a new mark never writes over a malformed record of its own key.
  const own = `${keyOf(11)}@${versionOf(11)}`;
  const marked = await openedDecisions(panelCache(items), refuse, { [HANDLED_STORE]: { [own]: 'nonsense' } });
  await dismiss(marked, 11);
  assert.deepEqual(marked.sharedState[HANDLED_STORE], { [own]: 'nonsense' }, 'the malformed record is left in place');
  await openHandled(marked);
  assert.ok(strings(marked.render()).includes('a card 11, a11'), 'and the new mark stays in this copy');
});

// Card #414, slice 7: the reading column, its pinned footer and the pull request links. The expected words, commands, store
// records and addresses are written by hand from the card's criteria, the plan's claims 7.1 to 7.7, its release table and its
// Visual direction.
const APPROVE = 'Approve & release Show me first';
const REQUEST_CHANGES = 'Request changes';
const NOTE_LABEL = 'Note for the job';
const OLD_READER_LINE = "This project's queue reader predates releasing from Decisions. Use Show me first on the Board.";
const JOB_TERMINALS = [{ address: 't1', report: { state: 'blocked' } }];
const markedMerge = (fields) => queueItem('merge', 5, { ...DELIVER_VERSION, column: 'In review', ...fields });
// Versions the `proof` and `show-first` commands refuse.
const UNNAMED_VERSIONS = [
  { why: 'an empty head and identity', fields: { head: '', identity: '' } },
  { why: 'a short head', fields: { head: '1'.repeat(39) } },
  { why: 'identity legacy', fields: { identity: 'legacy' } },
];
const jobMarker = (fields, n = 1) => waitingMenu(n, { version: DELIVER_VERSION, questions: [MARKER_QUESTION], ...fields });
const releaseCache = (items, /** @type {Record<string, unknown>} */ board = { releases: true }, card = {}) => ({ ...panelCache(items),
  boards: [boardOf('a', [boardCard(5, 'a5', 'In review', 1, card)], { moves: true, places: true, ...board })] });
const drawnNamed = (tree, name) => buttonsIn(tree).filter((button) => controlName(button) === name);
const pressableNamed = (tree, name) => drawnNamed(tree, name).filter((button) => !isDisabled(button));
// A Decisions view over `cache` with the card of `key` selected.
async function openedAt(cache, key, /** @type {import('./herdr-queue-fixtures.mjs').Exec} */ execResult = OK) {
  const host = await openedDecisions(cache, execResult);
  host.terminalList = JOB_TERMINALS;
  await selectCard(host, key);
  return host;
}
// Neither form of the card is drawn: no rail row, no release and no count.
function assertHidden(host, why) {
  const tree = host.render();
  assert.deepEqual(rowKeys(tree), [], `${why}: no card of it waits`);
  assert.deepEqual(drawnNamed(tree, APPROVE), [], `${why}: no release is drawn`);
  assert.equal(waitingCount(tree), '0 waiting', why);
}

// new behaviour (card #414, claim 7.1): a release sends exactly the drawn version and question, and is off without one.
test('ANTI-REGRESSION: Approve and release sends the head, write-up and question drawn, and is off where the proof is missing, of another or unread version or from an older reader', async () => {
  for (const question of [undefined, jobMarker()]) {
    const why = question ? 'with its question' : 'a merge alone';
    const host = await openedAt(releaseCache([markedMerge(), ...(question ? [question] : [])]), question?.key ?? keyOf(5));
    const tree = host.render();
    const release = named(tree, APPROVE);
    assert.ok(!isDisabled(release), `${why}: the release is on`);
    assert.ok(flatText(paneOf(tree)).includes('Releases only if the job is still at 1111111. Later repairs merge without asking again.'),
      `${why}: ${flatText(paneOf(tree))}`);
    // A newer version is saved and drawn after the control he presses was drawn.
    // card #414, slice 7 repair, C1 (existing behaviour): the replacement question has another terminal and ask id.
    host.setCache(releaseCache([markedMerge({ ...NEWER_VERSION, version: versionOf(99) }), ...(question ? [jobMarker({ version: NEWER_VERSION }, 2)] : [])]));
    await host.panel.load();
    host.render();
    const before = ran(host).length;
    await host.click(release);
    assert.deepEqual(ran(host).slice(before).filter(({ args }) => args[1] === 'show-first'),
      [queueCall('show-first', keyOf(5), 'off', terminalList(JOB_TERMINALS), DELIVER_VERSION.head, DELIVER_VERSION.identity,
        ...(question ? ['t1', menuAskId(1)] : []))], `${why}: the drawn version and question are sent`);
  }

  const missing = () => markedMerge({ head: undefined, identity: undefined, decisionCard: undefined,
    missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } });
  const otherVersion = jobMarker({ version: { head: '7'.repeat(40), identity: DELIVER_VERSION.identity } });
  const unreadVersion = jobMarker({ version: undefined, versionUnread: 'the job mark is unreadable' });
  const rows = [
    { why: 'a merge missing its proof', merge: missing(), words: 'Release needs the saved proof of this version: screenshot unreadable' },
    { why: 'a question beside a merge missing its proof', merge: missing(), question: jobMarker(),
      words: 'Release needs the saved proof of this version: screenshot unreadable' },
    { why: 'a question of another version', merge: markedMerge(), question: otherVersion,
      words: 'The saved proof is commit 1111111. The job asked about 7777777.' },
    { why: 'a question whose version was not read', merge: markedMerge(), question: unreadVersion,
      words: 'The version this question asks about was not read: the job mark is unreadable' },
    // card #616, claim P1 (new behaviour): a recorded null is a malformed version, not an absent one.
    { why: 'a question whose recorded version is null', merge: markedMerge(), question: jobMarker({ version: null }),
      words: 'The version this question asks about was not read: its recorded version is malformed' },
    { why: 'a merge from an older reader', merge: markedMerge(), board: {}, words: OLD_READER_LINE },
    { why: 'a question from an older reader', merge: markedMerge(), question: jobMarker(), board: {}, words: OLD_READER_LINE },
    // card #414, claim K2 (new behaviour): a complete merge whose decision card is blank shows nothing to release.
    { why: 'a complete merge with a blank decision card', merge: markedMerge({ decisionCard: '   ' }),
      words: 'Release needs the saved proof of this version: its decision card is empty' },
  ];
  const refused = [];
  for (const { why, merge, question, board, words } of rows) {
    const host = await openedAt(releaseCache([merge, ...(question ? [question] : [])], board), question?.key ?? merge.key);
    const tree = host.render();
    const pressable = pressableNamed(tree, APPROVE).length;
    const said = flatText(paneOf(tree)).includes(words);
    const unread = strings(tree).filter((line) => line.includes('cannot be read'));
    const before = ran(host).length;
    for (const button of drawnNamed(tree, APPROVE)) await host.click(button);
    refused.push({ why, pressable, said, unread, ran: ran(host).slice(before) });
  }
  assert.deepEqual(refused, rows.map(({ why }) => ({ why, pressable: 0, said: true, unread: [], ran: [] })));

  // Card #414, final review repair F4 (new behaviour): a version is whole only as the command takes it, so any other
  // turns the release off and a put-aside keeps no fence of it.
  const observed = [];
  for (const { why, fields } of UNNAMED_VERSIONS) {
    const host = await openedAt(releaseCache([markedMerge(fields)]), keyOf(5));
    const tree = host.render();
    const before = ran(host).length;
    const pressable = pressableNamed(tree, APPROVE).length;
    const said = flatText(paneOf(tree)).includes('Release needs the saved proof of this version: the saved queue does not name it');
    await host.click(named(tree, 'Put aside'));
    observed.push({ why, pressable, said, ran: ran(host).slice(before),
      fences: Object.values(host.sharedState[HANDLED_STORE] ?? {}).map((record) => record.fence ?? null) });
  }
  assert.deepEqual(observed, UNNAMED_VERSIONS.map(({ why }) => ({ why, pressable: 0, said: true, ran: [], fences: [null] })));
});

test("a marker question asked with others about another version than the saved card keeps that saved card's version as its Put aside fence", async () => {
  const grouped = jobMarker({ version: NEWER_VERSION, questions: [MARKER_QUESTION, COLOUR_QUESTION] });
  const host = await openedAt(releaseCache([markedMerge(), grouped]), grouped.key);
  await host.click(named(host.render(), 'Put aside'));
  assert.deepEqual(Object.values(host.sharedState[HANDLED_STORE] ?? {}).map(({ fence }) => ({ head: fence?.head, identity: fence?.identity })),
    [{ head: DELIVER_VERSION.head, identity: DELIVER_VERSION.identity }]);
});

// Card #616: a review question draws its card's merge only at the version it asked about. The expected lines, controls and
// commands are written by hand from the card's acceptance criteria and the approved plan's Behaviour section.
const NOT_ASKED_VERSION = 'The saved decision card is not the version the job asked about';
const MALFORMED_VERSION = 'The job could not read the version it asked about: its recorded version is malformed';
const MISSING_LINE = 'Proof missing: No screenshot. Add one.';
const NO_ASKED_PROOF = 'No proof is shown for the version the job asked about';
const NO_RECORDED_VERSION = 'The job recorded no version with this question';
const MISSING_PROOF = { fact: 'No screenshot', next: 'Add one.' };
// Every line that says why a card is or is not shown under a question, in the old words too.
const CARD_CAUSES = ['The job could not read the version it asked about', 'The saved decision card', 'The decision card shown',
  'Proof missing', 'Decision card not read', 'No decision card is shown'];
const causesIn = (node) => strings(node).filter((line) => CARD_CAUSES.some((start) => line.startsWith(start)));
const unreadIn = (tree) => strings(tree).filter((line) => line.includes('cannot be read'));
const unrecordedIn = (node) => strings(node).filter((line) => line === NO_RECORDED_VERSION).length;

// new behaviour (card #616, claim P1): neither view draws a decision card, screenshot or proof of another or unknown version.
test("ANTI-REGRESSION: the Inbox and Decisions draw a review question's decision card and screenshots only where the saved card is exactly the version it asked about, and say why elsewhere", async () => {
  const unnamed = () => reviewMerge({ head: undefined, identity: undefined });
  const missing = () => reviewMerge({ head: undefined, identity: undefined, missing: MISSING_PROOF });
  const rows = [
    { why: 'the exact version', fields: {} },
    { why: 'no recorded version', fields: { version: undefined }, only: 'marker' },
    // A deliver question shows the card it cannot match, says why it offers no yes and keeps its read controls.
    { why: 'no recorded version', fields: { version: undefined }, only: 'deliver', unrecorded: true },
    { why: 'another head', fields: { version: { ...DELIVER_VERSION, head: NEWER_VERSION.head } }, cause: NOT_ASKED_VERSION },
    { why: 'another identity', fields: { version: { ...DELIVER_VERSION, identity: NEWER_VERSION.identity } }, cause: NOT_ASKED_VERSION },
    { why: 'a version not read', fields: { version: undefined, versionUnread: 'the job mark is unreadable' },
      cause: 'The job could not read the version it asked about: the job mark is unreadable' },
    { why: 'a null version', fields: { version: null }, cause: MALFORMED_VERSION },
    { why: 'an empty version', fields: { version: {} }, cause: MALFORMED_VERSION },
    { why: 'a short head', fields: { version: { ...DELIVER_VERSION, head: '1'.repeat(39) } }, cause: MALFORMED_VERSION },
    { why: 'identity legacy', fields: { version: { ...DELIVER_VERSION, identity: 'legacy' } }, cause: MALFORMED_VERSION },
    { why: 'an empty version beside a card naming none', fields: { version: {} }, merge: unnamed, cause: MALFORMED_VERSION },
    { why: 'a card naming no version', fields: {}, merge: unnamed, cause: 'The saved decision card does not name its version' },
    { why: 'a card missing its proof', fields: {}, merge: missing, missing: true },
    { why: 'a null version beside a card missing its proof', fields: { version: null }, merge: missing, missing: true },
  ];
  const kinds = [
    { kind: 'deliver', asked: (fields) => deliverAsk(1, fields), shown: ['No, put aside', sendName(5), 'Yes, deliver'],
      held: ['No, put aside', READ_IN_DECISIONS, 'Retry'] },
    { kind: 'marker', asked: (fields) => jobMarker(fields), shown: ['I removed the marker', 'Park the card', sendName(5)],
      held: ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)] },
  ];
  const observed = [];
  const expected = [];
  for (const { kind, asked, shown, held } of kinds) {
    for (const { why, fields, merge = reviewMerge, cause, missing: unproved, only = kind, unrecorded = false } of rows) {
      if (only !== kind) continue;
      const row = `${kind}, ${why}`;
      const ask = asked(fields);
      const inbox = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache: panelCache([merge()]) });
      const drawn = inbox.render();
      const inboxUnread = unreadIn(drawn);
      /** @type {object} */
      let inboxSaw = { unread: inboxUnread };
      if (inboxUnread.length === 0) {
        const card = cardOf(drawn, ask.key);
        inboxSaw = { cards: decisionCards(card), images: imagePaths(card), title: strings(card).includes('Release the marker panel'),
          causes: causesIn(card), unrecorded: unrecordedIn(card), controls: namesOf(inbox, ask) };
      }
      const decisions = await openedAt(releaseCache([merge(), ask]), ask.key);
      const tree = decisions.render();
      const decisionsUnread = unreadIn(tree);
      /** @type {object} */
      let decisionsSaw = { unread: decisionsUnread };
      if (decisionsUnread.length === 0) {
        const reading = nodeWithId(tree, `fabraik-queue-reading:${ask.key}`);
        decisionsSaw = { card: flatText(reading).includes('Ship the marker panel.'), causes: causesIn(reading),
          images: proofImages(decisions, ask.key), noProof: proofText(decisions, ask.key).includes(NO_ASKED_PROOF),
          unrecorded: unrecordedIn(tree), yes: drawnNamed(tree, 'Yes, deliver').length > 0 };
      }
      observed.push({ row, inbox: inboxSaw, decisions: decisionsSaw });
      const whole = cause === undefined && !unproved;
      const causes = whole ? [] : [unproved ? MISSING_LINE : cause];
      expected.push({ row,
        inbox: { cards: whole ? ['Ship the marker panel.'] : [], images: whole ? [storedShot('f'), storedShot('a')] : [],
          title: cause === undefined, causes, unrecorded: Number(unrecorded), controls: whole && !unrecorded ? shown : held },
        decisions: { card: whole, causes, images: whole ? [storedShot('f'), storedShot('f'), storedShot('a')] : [],
          noProof: cause !== undefined, unrecorded: Number(unrecorded), yes: whole && !unrecorded && kind === 'deliver' } });
    }
  }
  assert.deepEqual(observed, expected);
});

// new behaviour (card #616, claim P2): only a question whose exact version is already saved skips its read.
test('a review question whose exact version the saved queue already holds runs no refresh and draws its card, any other review question still runs one, and an ordinary question never waits for the saved queue', async () => {
  const another = (part) => ({ version: { ...DELIVER_VERSION, [part]: NEWER_VERSION[part] } });
  const unnamed = reviewMerge({ head: undefined, identity: undefined });
  const missing = reviewMerge({ head: undefined, identity: undefined, missing: MISSING_PROOF });
  const cases = [
    { why: 'deliver, the exact version', ask: deliverAsk(), exact: true },
    { why: 'marker, the exact version', ask: jobMarker(), exact: true },
    { why: 'deliver, another head', ask: deliverAsk(1, another('head')) },
    { why: 'marker, another head', ask: jobMarker(another('head')) },
    { why: 'deliver, another identity', ask: deliverAsk(1, another('identity')) },
    { why: 'marker, another identity', ask: jobMarker(another('identity')) },
    { why: 'deliver, a version not read', ask: deliverAsk(1, { version: undefined, versionUnread: 'the job mark is unreadable' }) },
    { why: 'marker, a version not read', ask: jobMarker({ version: undefined, versionUnread: 'the job mark is unreadable' }) },
    { why: 'deliver, a malformed version beside a card naming none', ask: deliverAsk(1, { version: {} }), merge: unnamed },
    { why: 'marker, a malformed version beside a card naming none', ask: jobMarker({ version: {} }), merge: unnamed },
    { why: 'marker, no recorded version', ask: markerAsk() },
    { why: 'deliver, a card missing its proof', ask: deliverAsk(), merge: missing },
    { why: 'marker, a card missing its proof', ask: jobMarker(), merge: missing },
  ];
  const seen = (host, ask, exact) => ({ commands: commandsRun(host), ...(exact && { cards: decisionCards(cardOf(host.render(), ask.key)) }) });
  const observed = [];
  const expected = [];
  for (const { why, ask, merge = reviewMerge(), exact = false } of cases) {
    const cache = panelCache([merge]);
    const opened = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache });
    let items = [];
    const arrived = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items, problems: [] }), cache });
    items = [ask];
    await arriveBatch(arrived);
    observed.push({ why, opened: seen(opened, ask, exact), arrived: seen(arrived, ask, exact) });
    const card = exact && { cards: ['Ship the marker panel.'] };
    expected.push({ why, opened: { commands: exact ? ['menus'] : ['menus', 'refresh'], ...card },
      arrived: { commands: exact ? ['menus', 'menus'] : ['menus', 'menus', 'refresh'], ...card } });
  }

  // The first load of the saved queue is held past the menus read.
  const colour = waitingMenu(1, { card: '6', questions: [COLOUR_QUESTION] });
  const exact = jobMarker({}, 2);
  const unversioned = markerAsk(3);
  const host = await loadPanel(menusPrint(() => ({ items: [colour, exact, unversioned], problems: [] })), {}, { lifecycle: true });
  host.agentList = blockedAgents(3);
  host.setCache(panelCache([reviewMerge()]));
  let open;
  host.cacheGate = new Promise((resolve) => { open = resolve; });
  const opening = host.started();
  await nextTurn();
  const reviewCard = (ask) => {
    const card = cardOf(host.render(), ask.key);
    return { reading: strings(card).includes(READING_LINE), cards: decisionCards(card), title: strings(card).includes('Release the marker panel'),
      controls: namesOf(host, ask) };
  };
  const ordinary = namesOf(host, colour);
  const batched = arriveBatch(host);
  await nextTurn();
  // Counted before the press, since sending an answer reads the menus too.
  const menus = menusReads(host);
  const pressed = host.click(buttonOf(host.render(), colour.key, 'Red'));
  await nextTurn();
  const during = { ordinary, answers: ran(host).filter(({ args }) => args[1] === 'answer-menu').length,
    exact: reviewCard(exact), unversioned: reviewCard(unversioned), refreshes: refreshesOf(host).length, menus };
  host.cacheGate = null;
  open();
  await Promise.all([opening, pressed, batched]);
  const loaded = { cards: decisionCards(cardOf(host.render(), exact.key)), refreshes: refreshesOf(host).length };
  observed.push({ why: 'a held load', during, loaded });
  const pending = { reading: true, cards: [], title: false, controls: ['I removed the marker', 'Park the card', sendName(5)] };
  expected.push({ why: 'a held load',
    during: { ordinary: ['Blue', 'Red', sendName(6)], answers: 1, exact: pending, unversioned: pending, refreshes: 0, menus: 2 },
    loaded: { cards: ['Ship the marker panel.'], refreshes: 1 } });

  // Another version is saved after a question was skipped.
  const ask = deliverAsk();
  const skipped = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache: panelCache([reviewMerge()]) });
  skipped.setCache(panelCache([reviewMerge(NEWER_VERSION)]));
  await skipped.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  const replaced = { causes: causesIn(cardOf(skipped.render(), ask.key)), controls: namesOf(skipped, ask), refreshes: refreshesOf(skipped).length };
  await arriveBatch(skipped);
  observed.push({ why: 'another version saved after a skip', replaced, reread: refreshesOf(skipped).length });
  expected.push({ why: 'another version saved after a skip',
    replaced: { causes: [NOT_ASKED_VERSION], controls: ['No, put aside', READ_IN_DECISIONS, 'Retry'], refreshes: 0 }, reread: 1 });

  assert.deepEqual(observed, expected);
});

// new behaviour (card #414, claim 7.2): each unfinished release says what is known of the marker and the job.
test('a release that left the marker off without telling its job stays a delivery failure with its cause, and one that put the marker back is a refusal', async () => {
  const NOT_TOLD = 'the marker is off, but the job was not told';
  const LEFT_OFF = 'the marker is off: the job changed and GitHub did not put it back';
  const UNFINISHED = 'the release did not finish; check Show me first on the Board';
  const PUT_BACK = 'card 5 changed while Show me first was being turned off, so it was put back on: refresh the queue';
  const ask = `t1/${menuAskId(1)}`;
  const ends = (code, stdout = '', stderr = '') => () => ({ code, stdout, stderr });
  const noStatus = () => { throw new Error('the command timed out'); };
  const rows = [
    { why: 'exit 6', reply: ends(6, `wake: not answered: ${ask}: it is already answered\n`), cause: NOT_TOLD },
    { why: 'exit 7', reply: ends(7, '', 'card 5: show-me-first left off\n'), cause: LEFT_OFF },
    { why: 'exit 8', reply: ends(8, '', 'card 5: show-me-first not confirmed\n'), cause: UNFINISHED },
    { why: 'no exit status', reply: noStatus, cause: UNFINISHED },
    { why: 'an unlisted exit', reply: ends(3, '', 'something else\n'), cause: UNFINISHED },
    { why: 'exit 0 with no wake line', reply: ends(0, 'card 5: show-me-first off\n'), cause: UNFINISHED },
    { why: 'a marker put back', reply: ends(1, '', `${PUT_BACK}\n`), refusal: `${APPROVE.replace(' Show me first', '')} failed: ${PUT_BACK}` },
    { why: 'the answer queued', reply: ends(0, `wake: answered ${ask}\n`), receipt: 'Released at 1111111. Answer queued for the job' },
    { why: 'no question waiting', reply: ends(0, 'wake: none waiting\n'), alone: true, receipt: 'Marker removed; no question of its job was waiting' },
  ];

  // A host whose release ends as `reply` says; `question` null releases the merge alone.
  const pressed = async (reply, question) => {
    const host = await openedAt(releaseCache([markedMerge(), ...(question ? [question] : [])]), question?.key ?? keyOf(5),
      (_program, args) => (args[1] === 'show-first' ? reply() : OK));
    await host.click(named(host.render(), APPROVE));
    return host;
  };
  const storedIn = (host, store) => Object.values(host.sharedState[store] ?? {});

  // card #414, slice 7 repair, C4 (existing behaviour): exit 2 is a refusal that stores nothing.
  const usageError = await pressed(ends(2, '', 'usage: show-first\n'), jobMarker());
  assert.deepEqual([storedIn(usageError, HANDLED_STORE), storedIn(usageError, FAILURES_STORE)], [[], []], 'exit 2 stores nothing');
  assert.ok(flatText(usageError.render()).includes('Approve & release failed: usage: show-first'), strings(usageError.render()).join(' | '));

  // card #414, slice 7 repair, C5 (existing behaviour): a wake line is a receipt only with exit 0.
  for (const [code, line, causes] of /** @type {const} */ ([
    [1, `wake: answered ${ask}`, []], [1, 'wake: none waiting', []],
    [6, `wake: answered ${ask}`, [NOT_TOLD]], [6, 'wake: none waiting', [NOT_TOLD]],
  ])) {
    const host = await pressed(ends(code, `${line}\n`, 'queue: no\n'), jobMarker());
    assert.deepEqual(storedIn(host, HANDLED_STORE), [], `exit ${code} with ${line} is no receipt`);
    assert.deepEqual(storedIn(host, FAILURES_STORE).map((found) => found.cause), causes, `exit ${code} with ${line}`);
  }

  // card #414, slice 7 repair, C3 (existing behaviour, save where an absent field is kept as null): each record the release
  // writes, whole, written by hand, with nothing of the command's output in the store.
  const PHRASE = 'PLOVERGRANITE';
  const saying = (reply) => () => {
    const { code, stdout, stderr } = reply();
    return { code, stdout: `${PHRASE} on stdout\n${stdout}`, stderr: `${stderr}${PHRASE} on stderr\n` };
  };
  const written = (host, store, why) => {
    assert.ok(!JSON.stringify([host.sharedState, host.sets]).includes(PHRASE), `${why}: the command's output is not stored`);
    return Object.fromEntries(Object.entries(host.sharedState[store] ?? {}).map(([key, { at, ...record }]) => {
      assert.match(at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, `${why}: the time it was written`);
      return [key, record];
    }));
  };
  const failureRecord = (cause, fields) => ({ '/repos/a#5:release': { repository: '/repos/a', card: 5, title: 'a5', kind: 'release', cause, ...fields } });
  for (const { why, reply, cause } of rows.filter((row) => row.cause !== undefined)) {
    const host = await pressed(saying(reply), jobMarker());
    assert.deepEqual(written(host, FAILURES_STORE, why), failureRecord(cause, { terminal: 't1' }), `${why}: the whole failure`);
  }

  // card #414, slice 7 repair, C6 (existing behaviour): a good release removes an earlier failure of its card.
  let ended = ends(6, `wake: not answered: ${ask}: it is already answered\n`);
  const retried = await pressed(() => ended(), jobMarker());
  assert.equal(storedIn(retried, FAILURES_STORE).length, 1, 'the earlier failure is kept');
  ended = ends(0, `wake: answered ${ask}\n`);
  await retried.click(named(retried.render(), APPROVE));
  assert.deepEqual(storedIn(retried, FAILURES_STORE), [], 'the good release removes it');
  assert.equal(failureCards(retried.render()).length, 0, 'and its card');

  // card #414, slice 7 repair, T2 (new behaviour): Open job tab goes to the terminal Herdr ties to the failure's card, else
  // to the saved one unless Herdr ties that one to another card, and never anywhere else. Card #414, claim K4: it never
  // goes to a terminal whose folder lies in the worktree of more than one card.
  const NO_TAB = 'No open tab of this job was found';
  const tabRows = [
    { why: 'a saved terminal no card holds', saved: 't1', folders: {}, to: 't1' },
    { why: 'no such agent', saved: 't9', folders: {}, to: null },
    { why: 'a tied terminal that is not the saved one', saved: 't1', folders: { t2: '/jobs/a-5' }, to: 't2' },
    { why: "a saved terminal another project's card holds", saved: 't1', folders: { t1: '/jobs/b-6' }, to: null },
    { why: "a saved terminal that is another card's second agent", saved: 't2', folders: { t1: '/jobs/b-6', t2: '/jobs/b-6' }, to: null },
    // card #414, claim K4 (new behaviour): project b's card names the failure's own worktree.
    { why: 'a saved terminal in a worktree two cards name', saved: 't1', folders: { t1: '/jobs/a-5' }, other: '/jobs/a-5', to: null },
    { why: 'another terminal in a worktree two cards name', saved: 't1', folders: { t2: '/jobs/a-5' }, other: '/jobs/a-5', to: null },
    // card #414, claim K4 (new behaviour): the terminal ties to the card listed first, so the failure's own card has no
    // tied terminal.
    { why: "another terminal in a worktree two cards name, the other project's board listed first", saved: 't1',
      folders: { t2: '/jobs/a-5' }, other: '/jobs/a-5', otherFirst: true, to: null },
    // card #414, security recheck 8, P3 (existing behaviour): the terminal listed first, also the saved one, is less urgent.
    { why: "two terminals that are only this card's, the more urgent listed second", saved: 't1',
      folders: { t1: '/jobs/a-5', t2: '/jobs/a-5' }, states: { t1: 'working', t2: 'blocked' }, to: 't2' },
    // card #414, security recheck 8, P3 (new behaviour): project b's worktree is inside the failure's own, so t1 lies in both.
    { why: "a blocked terminal two cards share beside a working one that is only this card's", saved: 't1',
      folders: { t1: '/jobs/a-5/sub', t2: '/jobs/a-5' }, states: { t1: 'blocked', t2: 'working' }, other: '/jobs/a-5/sub', to: 't2' },
  ];
  for (const { why, saved, folders, states = { t1: 'working', t2: 'working' }, other = '/jobs/b-6', otherFirst = false, to } of tabRows) {
    const cache = releaseCache([markedMerge()], { releases: true }, { worktree: '/jobs/a-5' });
    const otherBoard = boardOf('b', [boardCard(6, 'b6', 'In review', 1, { worktree: other })], { moves: true, places: true });
    if (otherFirst) cache.boards.unshift(otherBoard);
    else cache.boards.push(otherBoard);
    const host = await openedDecisions(cache, OK, { [FAILURES_STORE]: failureRecord(NOT_TOLD,
      { at: new Date().toISOString(), terminal: saved }) });
    host.agentList = [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)];
    host.terminalList = ['t1', 't2'].map((address) => ({ ...jobTerminal(address), cwd: folders[address],
      report: { state: states[address], app: 'claude-code' } }));
    const card = failureCard(host.render());
    const open = named(card, 'Open job tab');
    assert.equal(isDisabled(open), to === null, `${why}: whether it is on`);
    assert.equal(strings(card).includes(NO_TAB), to === null, `${why}: ${strings(card).join(' | ')}`);
    const before = ran(host).length;
    await host.click(open);
    assert.deepEqual(host.runs.filter(([name]) => name === 'pane.focus'), to === null ? [] : [['pane.focus', { terminal: to }]],
      `${why}: the pane selected`);
    assert.deepEqual(ran(host).slice(before), [], `${why}: no command runs`);
  }

  // card #414, security recheck 8, P1 (new behaviour): the press finds the session again. A second board names the worktree
  // after the button was drawn on and before it is pressed, with no drawing between.
  const late = await openedDecisions(releaseCache([markedMerge()], { releases: true }, { worktree: '/jobs/a-5' }), OK,
    { [FAILURES_STORE]: failureRecord(NOT_TOLD, { at: new Date().toISOString(), terminal: 't1' }) });
  late.agentList = [herdrAgent('t1', 'blocked', 1)];
  late.terminalList = [{ ...jobTerminal('t1'), cwd: '/jobs/a-5' }];
  const drawnOn = named(failureCard(late.render()), 'Open job tab');
  assert.ok(!isDisabled(drawnOn), 'the button is drawn on');
  late.panel.state.cache.boards.push(boardOf('b', [boardCard(6, 'b6', 'In review', 1, { worktree: '/jobs/a-5' })], { moves: true, places: true }));
  const notified = late.notified;
  await late.click(drawnOn);
  assert.deepEqual({ selected: late.runs, closed: late.closedOverlays }, { selected: [], closed: [] },
    'a press whose terminal two cards now hold selects nothing and leaves the view open');
  assert.ok(late.notified > notified, 'and asks for the card to be drawn again');
  const redrawn = failureCard(late.render());
  assert.ok(isDisabled(named(redrawn, 'Open job tab')), 'the button is then off');
  assert.ok(strings(redrawn).includes(NO_TAB), `beside its line: ${strings(redrawn).join(' | ')}`);

  // card #414, slice 7 repair, C3 as above: the failure with no terminal, then the receipts.
  const alone = await pressed(saying(ends(8, '', 'card 5: show-me-first not confirmed\n')), null);
  assert.deepEqual(written(alone, FAILURES_STORE, 'a merge alone'), failureRecord(UNFINISHED), 'a merge alone: the whole failure');
  const fence = { head: DELIVER_VERSION.head, identity: DELIVER_VERSION.identity };
  const released = await pressed(saying(ends(0, 'wake: none waiting\n')), null);
  assert.deepEqual(written(released, HANDLED_STORE, 'a merge alone'), { [`${keyOf(5)}@${versionOf(5)}`]: {
    receipt: 'Marker removed; no question of its job was waiting', local: false, confirmed: false, action: 'release', fence,
    item: { category: 'merge', key: keyOf(5), version: versionOf(5), repository: '/repos/a', card: 5, title: 'a5', label: 'Merge awaiting your yes' },
  } }, 'a merge alone: the whole receipt');
  const askedAt = Date.now() - 60_000;
  const marker = jobMarker({ askedAt });
  const answered = await pressed(saying(ends(0, `wake: answered ${ask}\n`)), marker);
  assert.deepEqual(written(answered, HANDLED_STORE, 'a question'), { [`${marker.key}@${menuAskId(1)}`]: {
    receipt: 'Released at 1111111. Answer queued for the job', local: false, confirmed: false, action: 'release',
    fence: { ...fence, asked: askedAt },
    item: { category: 'menu', key: marker.key, askId: menuAskId(1), repository: '/repos/a', card: '5', title: 'a5', label: 'Waiting at a menu', askedAt },
  } }, "a question: the whole receipt, under its merge's title");

  for (const { why, reply, cause, refusal, receipt, alone } of rows) {
    const question = alone ? undefined : jobMarker();
    const host = await openedAt(releaseCache([markedMerge(), ...(question ? [question] : [])]), question?.key ?? keyOf(5),
      (_program, args) => (args[1] === 'show-first' ? reply() : OK));
    const release = named(host.render(), APPROVE);
    const before = ran(host).length;
    await host.click(release);
    const after = ran(host).slice(before);
    assert.deepEqual(after.map(({ args }) => args[1]), ['show-first', 'refresh'], `${why}: the queue is read again after it`);
    assert.deepEqual(after[1], queueCall('refresh', terminalList(JOB_TERMINALS)), why);
    const handled = Object.values(host.sharedState[HANDLED_STORE] ?? {});
    const failures = Object.values(host.sharedState[FAILURES_STORE] ?? {});
    const tree = host.render();
    if (cause !== undefined) {
      assert.deepEqual(failures.map((found) => [found.kind, found.cause, found.repository, Number(found.card), found.terminal]),
        [['release', cause, '/repos/a', 5, 't1']], `${why}: one failure is kept`);
      assert.deepEqual(handled, [], `${why}: nothing is handled`);
      const card = failureCard(tree);
      assert.ok(flatText(card).includes(cause), `${why}: the failure card says ${cause}: ${flatText(card)}`);
      assert.deepEqual(buttonsIn(card).map(nameOf).sort(), ['Dismiss', 'Open job tab'], why);
      continue;
    }
    assert.deepEqual(failures, [], `${why}: no failure is kept`);
    assert.equal(failureCards(tree).length, 0, `${why}: no failure card is drawn`);
    if (refusal !== undefined) {
      assert.deepEqual(handled, [], `${why}: nothing is stored`);
      assert.ok(flatText(tree).includes(refusal), `${why}: it says ${refusal}: ${strings(tree).join(' | ')}`);
      continue;
    }
    assert.deepEqual(handled.map((found) => found.receipt), [receipt], `${why}: the receipt is stored`);
    await openHandled(host);
    assert.ok(flatText(host.render()).includes(receipt), `${why}: the receipt is drawn: ${strings(host.render()).join(' | ')}`);
  }
});

// new behaviour (card #414, claim 7.3): Request changes keeps the marker, and a question asked with others offers no release.
test("Request changes sends the note to the job's marker question, runs no show-first and refuses an empty note, and a marker question asked with others keeps its choices and one Send and offers no release", async () => {
  const question = jobMarker();
  // card #414, slice 7 repair, C7 (existing behaviour): Enter in the note box does what Request changes does.
  const entered = await openedAt(releaseCache([markedMerge(), question]), question.key);
  const since = ran(entered).length;
  const enter = () => entered.task(() => entered.emit(boxOf(entered.render(), NOTE_LABEL), 'submit'));
  await enter();
  assert.deepEqual(ran(entered).slice(since), [], 'Enter on an empty note runs nothing');
  assert.ok(flatText(entered.render()).includes('Request changes needs a note'), strings(entered.render()).join(' | '));
  entered.type(boxOf(entered.render(), NOTE_LABEL), 'Make the title shorter');
  await enter();
  const submitted = ran(entered).slice(since);
  assert.deepEqual(submitted.filter(({ args }) => args[1] === 'answer-menu'), [queueCall('answer-menu', 't1', menuAskId(1), '--answer',
    JSON.stringify({ format: 1, askId: menuAskId(1), by: 'panel', answers: { [MARKER_QUESTION.question]: { text: 'Make the title shorter' } } }))],
  'Enter sends the typed note to the marker question');
  assert.deepEqual(submitted.filter(({ args }) => args[1] === 'show-first'), [], 'the marker stays');

  const host = await openedAt(releaseCache([markedMerge(), question]), question.key);
  const tree = host.render();
  const note = boxOf(tree, NOTE_LABEL);
  assert.ok(strings(tree).includes(NOTE_LABEL), 'the note field shows its name');
  assert.equal(note.state.placeholder, 'Say what should change');
  for (const { label } of MARKER_QUESTION.options) assert.deepEqual(drawnNamed(tree, label), [], `${label} is not drawn beside Request changes`);
  const before = ran(host).length;
  await host.click(named(tree, REQUEST_CHANGES));
  assert.deepEqual(ran(host).slice(before), [], 'an empty note runs nothing');
  assert.ok(flatText(host.render()).includes('Request changes needs a note'), strings(host.render()).join(' | '));
  host.type(boxOf(host.render(), NOTE_LABEL), 'Make the title shorter');
  await host.click(named(host.render(), REQUEST_CHANGES));
  const sent = ran(host).slice(before);
  assert.deepEqual(sent.filter(({ args }) => args[1] === 'answer-menu'), [queueCall('answer-menu', 't1', menuAskId(1), '--answer', JSON.stringify(
    { format: 1, askId: menuAskId(1), by: 'panel', answers: { [MARKER_QUESTION.question]: { text: 'Make the title shorter' } } }))],
  'the note is the typed answer to the marker question');
  assert.deepEqual(sent.filter(({ args }) => args[1] === 'show-first'), [], 'the marker stays');

  const grouped = jobMarker({ questions: [MARKER_QUESTION, SINGLE_QUESTION] });
  const several = await openedAt(releaseCache([markedMerge(), grouped]), grouped.key);
  const shown = several.render();
  assert.deepEqual(drawnNamed(shown, APPROVE), [], 'a marker question asked with others offers no release');
  assert.ok(flatText(paneOf(shown)).includes('Release Show me first on the Board'), strings(paneOf(shown)).join(' | '));
  const choices = ['I removed the marker', 'Park the card', 'Red', 'Blue'].map((label) => `${label} for card 5`);
  assert.deepEqual(nodesOf(shown, 'toggle').map(labelOf), choices, 'it keeps its choices');
  assert.equal(drawnNamed(shown, 'Send answers').length, 1, 'and one Send');
  for (const label of [choices[0], choices[2]]) {
    const toggle = nodesOf(several.render(), 'toggle').find((found) => labelOf(found) === label);
    await several.task((cx) => called(toggle, 'on_change').at(-1)[0](true, cx));
  }
  const start = ran(several).length;
  await several.click(named(several.render(), 'Send answers'));
  const answered = ran(several).slice(start);
  assert.deepEqual(answered.filter(({ args }) => args[1] === 'answer-menu').map(({ args }) => JSON.parse(args[5]).answers),
    [{ [MARKER_QUESTION.question]: { choices: ['I removed the marker'] }, [SINGLE_QUESTION.question]: { choices: ['Red'] } }],
    'every part is answerable');
  assert.deepEqual(answered.filter(({ args }) => args[1] === 'show-first'), []);

  const aside = await openedAt(releaseCache([markedMerge(), grouped]), grouped.key);
  const from = ran(aside).length;
  await aside.click(named(aside.render(), 'Put aside'));
  assert.deepEqual(ran(aside).slice(from), [], 'putting it aside runs nothing');
  assertHidden(aside, 'that question put aside');
});

// new behaviour (card #414, claim 7.4): Put aside only hides, hides the whole card, and holds when the session stops.
test('Put aside on a Show me first card runs no command, hides both its merge and its question and offers Undo', async () => {
  // card #414, slice 7 repair, L4 (new behaviour): a question standing for its card's merge is titled with that merge's
  // title; with no such merge in the read it keeps its own header.
  const HEADER = 'Marker removal';
  const MERGE_TITLE = 'Ship the release footer';
  const headed = jobMarker({ questions: [{ ...MARKER_QUESTION, header: HEADER }] });
  const alone = await openedAt(releaseCache([headed]), headed.key);
  for (const node of [railRowOf(alone.render(), headed.key), paneOf(alone.render())]) {
    assert.ok(strings(node).includes(HEADER), `the question alone says its header: ${strings(node).join(' | ')}`);
  }
  const over = await openedAt(releaseCache([markedMerge({ title: MERGE_TITLE }), headed]), headed.key);
  for (const [place, node] of [['the rail card', railRowOf(over.render(), headed.key)], ['the reading column', paneOf(over.render())]]) {
    assert.ok(strings(node).includes(MERGE_TITLE) && !strings(node).includes(HEADER),
      `${place} says the merge's title: ${strings(node).join(' | ')}`);
  }
  await over.click(named(over.render(), 'Put aside'));
  assert.deepEqual(Object.values(over.sharedState[HANDLED_STORE] ?? {}).map((record) => record.item.title), [MERGE_TITLE],
    "the stored receipt keeps the merge's title");
  await openHandled(over);
  assert.ok(flatText(over.render()).includes(MERGE_TITLE) && !flatText(over.render()).includes(HEADER),
    `the drawn receipt says the merge's title: ${strings(over.render()).join(' | ')}`);

  // card #414, slice 7 repair, C2 (existing behaviour): with no complete proof to fence, the put-aside question still hides
  // its merge.
  const marker = jobMarker();
  const unproved = await openedAt(releaseCache([markedMerge({ head: undefined, identity: undefined, decisionCard: undefined,
    missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), marker]), marker.key);
  await unproved.click(named(unproved.render(), 'Put aside'));
  assertHidden(unproved, 'a marker question put aside over a merge with no complete proof');

  for (const question of [undefined, jobMarker()]) {
    const why = question ? 'a merge with its question' : 'a merge alone';
    const shown = question ?? markedMerge();
    const host = await openedAt(releaseCache([markedMerge(), ...(question ? [question] : [])]), shown.key);
    const before = ran(host).length;
    await host.click(named(host.render(), 'Put aside'));
    assertHidden(host, why);
    await openHandled(host);
    const receipts = host.render();
    assert.ok(strings(receipts).includes('Put aside for now'), `${why}: ${strings(receipts).join(' | ')}`);
    const undo = drawnNamed(receipts, 'Undo');
    assert.equal(undo.length, 1, `${why}: one Undo is offered`);
    await host.click(undo[0]);
    await openWaiting(host);
    assert.deepEqual(rowKeys(host.render()), [shown.key], `${why}: Undo brings the card back`);
    assert.deepEqual(ran(host).slice(before), [], `${why}: no command runs`);
  }

  const question = jobMarker();
  const host = await openedAt(releaseCache([markedMerge(), question]), question.key);
  const before = ran(host).length;
  await host.click(named(host.render(), 'Put aside'));
  // The question has gone with its terminal, and the merge is unchanged.
  host.setCache(releaseCache([markedMerge()]));
  await host.panel.load();
  assertHidden(host, 'the merge read again without its question');
  assert.deepEqual(ran(host).slice(before), [], 'no command runs');
});

// new behaviour (card #414, claim 7.5): the column holds every paragraph of the card in order and says what is not recorded.
test('the reading column shows what changed, why it waited, the recommendation and the rest of the card, or says which was not recorded', async () => {
  const CHANGED_TEXT = 'The panel gains a release.';
  const REST_TEXT = 'The second paragraph explains the risk.';
  const REASON = 'check; sign-off';
  const ADVICE = 'Release it after the screenshots.';
  const [FIRST, SECOND] = ['The opening paragraph.', 'The closing paragraph.'];
  /** @type {{ why: string, fields: { changed?: unknown, rest?: unknown, reason?: string, recommendation?: string, decisionCard?: string }, order: string[], once: string[], absent: string[], question?: ReturnType<typeof jobMarker> }[]} */
  const rows = [
    { why: 'a whole card', fields: { changed: CHANGED_TEXT, rest: REST_TEXT, reason: REASON, recommendation: ADVICE },
      order: ['What changed', CHANGED_TEXT, 'Why it waited', REASON, 'Recommendation', ADVICE, 'Rest of the decision card', REST_TEXT],
      once: [CHANGED_TEXT, REST_TEXT, REASON, ADVICE], absent: ['Reason not recorded', 'Recommendation not recorded'] },
    { why: 'a card with no reason and no recommendation', fields: { changed: CHANGED_TEXT, rest: '' },
      order: ['What changed', CHANGED_TEXT, 'Why it waited', 'Reason not recorded', 'Recommendation', 'Recommendation not recorded'],
      once: [CHANGED_TEXT], absent: [] },
    { why: 'a card whose change cannot be separated',
      fields: { changed: { unread: "card #5's decision card opens with no summary" }, rest: `${FIRST}\n\n${SECOND}`, reason: REASON, recommendation: ADVICE },
      order: ['Decision card', FIRST, SECOND, 'Why it waited', REASON, 'Recommendation', ADVICE],
      once: [FIRST, SECOND], absent: ['What changed', 'Rest of the decision card'] },
  ];
  // card #414, slice 7 repair, T1 (new behaviour): with no rest there is nothing to separate, so the whole decision card is
  // drawn once, whatever `changed` holds.
  for (const [why, changed] of /** @type {const} */ ([
    ['an unread change and no rest', { unread: "card #5's decision card opens with no summary" }],
    ['a text change and no rest', CHANGED_TEXT],
  ])) {
    rows.push({ why, fields: { changed, reason: REASON, recommendation: ADVICE, decisionCard: `${CHANGED_TEXT}\n\n${SECOND}` },
      order: ['Decision card', CHANGED_TEXT, SECOND, 'Why it waited', REASON, 'Recommendation', ADVICE],
      once: [CHANGED_TEXT, SECOND], absent: ['What changed', 'Rest of the decision card'] });
  }
  // card #414, claim K2 (new behaviour): a `rest` or a `changed` that is there and unusable cannot split the card either,
  // so the whole decision card is drawn once.
  for (const [why, parts] of /** @type {const} */ ([
    ['a text change and a null rest', { changed: CHANGED_TEXT, rest: null }],
    ['a text change and a number for a rest', { changed: CHANGED_TEXT, rest: 7 }],
    ['a null change and a text rest', { changed: null, rest: SECOND }],
    ['a number for a change and a text rest', { changed: 7, rest: SECOND }],
  ])) {
    rows.push({ why, fields: { ...parts, reason: REASON, recommendation: ADVICE, decisionCard: `${CHANGED_TEXT}\n\n${SECOND}` },
      order: ['Decision card', CHANGED_TEXT, SECOND, 'Why it waited', REASON, 'Recommendation', ADVICE],
      once: [CHANGED_TEXT, SECOND], absent: ['What changed', 'Rest of the decision card'] });
  }
  // The question form of the whole card: its merge is saved, and it draws the merge's blocks.
  rows.push({ ...rows[0], why: 'a marker question over its saved merge', question: jobMarker() });
  for (const { why, fields, order, once, absent, question } of rows) {
    const decisionCard = fields.decisionCard ?? [fields.changed, fields.rest].filter((text) => typeof text === 'string' && text !== '').join('\n\n');
    const host = await selectedScene(question ? [markedMerge({ decisionCard, ...fields }), question]
      : [queueItem('merge', 5, { ...DELIVER_VERSION, decisionCard, ...fields })], question?.key ?? keyOf(5));
    const pane = paneOf(host.render());
    assertInOrder(flowOf(pane), order, why);
    for (const text of once) assert.equal(flatText(pane).split(text).length - 1, 1, `${why}: ${text} is drawn once`);
    for (const text of absent) assert.ok(!strings(pane).includes(text), `${why}: ${text} is not drawn`);
  }

  // card #414, security recheck 8, P2: a part the reader gave as text is formatted (existing behaviour); a card that cannot
  // be split is drawn whole as written, whatever it holds (new behaviour).
  const PLAIN = 'Shown as written, without formatting or links.';
  const FETCHING = [CHANGED_TEXT, '', '![shot](https://example.com/x.png)', '<img src="https://example.com/x.png">'];
  const LINKED = [CHANGED_TEXT, '', 'See [the notes](https://example.com/notes).'];
  const drawnMerge = async (fields) => (await selectedScene([queueItem('merge', 5, { ...DELIVER_VERSION, ...fields })], keyOf(5))).render();
  const splitCard = await drawnMerge({ changed: CHANGED_TEXT, rest: REST_TEXT, decisionCard: `${CHANGED_TEXT}\n\n${REST_TEXT}` });
  assert.deepEqual(decisionCards(splitCard), [CHANGED_TEXT, REST_TEXT], "a split card's text parts are Markdown views");
  assert.ok(!strings(splitCard).includes(PLAIN), 'and carry no note');
  const unreadChange = await drawnMerge({ changed: { unread: "card #5's decision card opens with no summary" }, rest: REST_TEXT, decisionCard: REST_TEXT });
  assert.deepEqual(decisionCards(unreadChange), [REST_TEXT], 'the text rest beside an unread change is a Markdown view');
  assert.ok(!strings(unreadChange).includes(PLAIN), 'and carries no note');
  for (const [why, parts, lines] of /** @type {[string, object, string[]][]} */ ([
    ['a text change and no rest', { changed: CHANGED_TEXT }, FETCHING],
    ['a null change and a text rest', { changed: null, rest: SECOND }, FETCHING],
    ['a card with a link and neither an image nor HTML', { changed: CHANGED_TEXT }, LINKED],
  ])) {
    const tree = await drawnMerge({ ...parts, decisionCard: lines.join('\n') });
    const flow = flowOf(paneOf(tree));
    assert.deepEqual(flow.slice(flow.indexOf('Decision card'), flow.indexOf('Why it waited')), ['Decision card', PLAIN, ...lines],
      `${why}: every line of the card is drawn as written under the note`);
    assert.equal(flow.filter((text) => text === PLAIN).length, 1, `${why}: the note is drawn once`);
    assert.deepEqual(decisionCards(tree), [], `${why}: no Markdown view holds the card`);
  }
});

// new behaviour (card #414, claim 7.6): the links show in Decisions and the Inbox only at the address the queue built.
test('each open or draft pull request is a link on its Decisions card and its Inbox card, and one with no safe address is not', async () => {
  const PARTIAL = "GitHub's list changed or ended early while it was read";
  const OTHER_ORIGIN = "its clone's origin is another repository";
  const open = (number) => ({ number, draft: false });
  const built = { pullsFrom: 'o/r', pullsAt: 'https://github.com/o/r' };
  /** @type {{ why: string, pulls: object[], board: object, links: [number, string][], line?: string }[]} */
  const rows = [
    // card #414, slice 7 repair, C11 (existing behaviour): an address that is not on GitHub is no link.
    { why: 'an address that is not on GitHub', pulls: [open(412)], board: { pullsFrom: 'o/r', pullsAt: 'https://example.com/o/r' },
      links: [], line: 'No pull request link: the saved queue holds no address for it' },
    { why: 'two on one branch, one a draft', pulls: [open(412), { number: 413, draft: true }], board: built,
      links: [[412, 'PR #412'], [413, 'PR #413, draft']] },
    { why: 'a list not read to its end', pulls: [open(412)], board: { ...built, pullsUnread: PARTIAL },
      links: [[412, 'PR #412']], line: `Pull requests not read: ${PARTIAL}` },
    { why: 'no safe address', pulls: [open(412)], board: { pullsFrom: 'o/r', pullsAtUnread: OTHER_ORIGIN },
      links: [], line: `No pull request link: ${OTHER_ORIGIN}` },
  ];
  for (const { why, pulls, board, links, line } of rows) {
    const cache = (items) => releaseCache(items, { releases: true, ...board }, { pulls });
    const decisions = await openedAt(cache([markedMerge()]), keyOf(5));
    const ask = jobMarker();
    const inbox = await inboxScene({ agents: blockedAgents(1), cache: cache([markedMerge()]), printed: () => ({ items: [ask], problems: [] }) });
    for (const [view, host, cardIn] of /** @type {const} */ ([['Decisions', decisions, paneOf], ['the Inbox', inbox, (tree) => needsCardAt(tree, 't1')]])) {
      const tree = host.render();
      const card = cardIn(tree);
      const found = buttonsIn(card).filter((button) => nameOf(button).startsWith('PR #'));
      assert.deepEqual(found.map(nameOf), links.map(([, name]) => name), `${why}, ${view}: the links`);
      if (line !== undefined) {
        assert.ok(flatText(card).includes(line), `${why}, ${view}: it says ${line}: ${strings(card).join(' | ')}`);
        if (links.length > 0) assertInOrder(flowOf(card), [links[links.length - 1][1], line], `${why}, ${view}: the cause follows the links`);
      }
      const before = ran(host).length;
      for (const [index, [number]] of links.entries()) {
        assert.equal(tooltipOf(found[index]), `Open pull request ${number} in the browser`, `${why}, ${view}`);
        await host.click(found[index]);
      }
      assert.deepEqual(host.opened, links.map(([number]) => `https://github.com/o/r/pull/${number}`), `${why}, ${view}: the addresses opened`);
      assert.deepEqual(ran(host).slice(before), [], `${why}, ${view}: a link runs no command`);
    }
  }
});

// new behaviour (card #414, claim 7.7): a put-aside comes back at a new version or a fresh question, and only then.
test("a card put aside for now returns when its job's head, write-up or question changes", async () => {
  const asked = Date.now() - 120_000;
  const readBegan = Date.now() - 60_000;
  const first = jobMarker({ askedAt: asked });
  const later = (askedAt) => jobMarker({ askedAt }, 2);
  const changed = (fields) => markedMerge({ version: versionOf(99), ...fields });

  // card #414, slice 7 repair, C9 (existing behaviour): a put-aside hides its own card and no other.
  const beside = await openedDecisions(releaseCache([markedMerge(), queueItem('merge', 6, { ...DELIVER_VERSION, column: 'In review' })]), OK,
    { [HANDLED_STORE]: { [`${keyOf(5)}@${versionOf(5)}`]: { at: new Date().toISOString(), receipt: 'Put aside for now', local: true,
      confirmed: false, fence: { head: DELIVER_VERSION.head, identity: DELIVER_VERSION.identity },
      item: { category: 'merge', key: keyOf(5), version: versionOf(5), repository: '/repos/a', card: 5, title: 'a5', label: 'Merge awaiting your yes' } } } });
  assert.deepEqual([rowKeys(beside.render()), waitingCount(beside.render())], [[keyOf(6)], '1 waiting'], 'the other card still waits');

  // card #414, slice 7 repair, C8 (existing behaviour, save where an absent field is kept as null): a question put aside
  // whose ask time cannot be read is still the one he put aside. A read without it comes first, which confirms the mark.
  const unclocked = jobMarker({ askedAt: Date.now() + 3_600_000 });
  const skewed = await openedAt(releaseCache([markedMerge(), unclocked]), unclocked.key);
  await skewed.click(named(skewed.render(), 'Put aside'));
  for (const [why, items] of /** @type {const} */ ([['gone for one read', [markedMerge()]], ['read again', [markedMerge(), unclocked]]])) {
    skewed.setCache(releaseCache([...items]));
    await skewed.panel.load();
    assertHidden(skewed, `a question whose ask time cannot be read, ${why}`);
  }

  const rows = [
    { why: 'a new head', put: [markedMerge()], reads: [[[changed({ head: NEWER_VERSION.head })], keyOf(5)]] },
    { why: 'a new write-up', put: [markedMerge()], reads: [[[changed({ identity: NEWER_VERSION.identity })], keyOf(5)]] },
    { why: 'a question asked later', put: [markedMerge(), first], reads: [[[markedMerge(), later(asked + 30_000)], later(0).key]] },
    { why: 'a question asked after the read of a merge put aside alone', put: [markedMerge()], readStartedAt: readBegan,
      reads: [[[markedMerge(), later(readBegan + 1_000)], later(0).key]] },
    { why: 'another question with no readable time', put: [markedMerge(), first], reads: [[[markedMerge(), later('abc')], later(0).key]] },
    { why: 'a merge put aside alone from a saved queue with no readStartedAt', put: [markedMerge()],
      reads: [[[markedMerge()], null], [[markedMerge(), later(asked)], later(0).key]] },
    { why: 'the same version and question read again', put: [markedMerge(), first], reads: [[[markedMerge(), first], null]] },
  ];
  for (const { why, put, readStartedAt, reads } of rows) {
    const began = readStartedAt === undefined ? {} : { readStartedAt: new Date(readStartedAt).toISOString() };
    const shown = put.at(-1);
    const host = await openedAt({ ...releaseCache(put), ...began }, shown.key);
    const before = ran(host).length;
    await host.click(named(host.render(), 'Put aside'));
    assertHidden(host, `${why}, as put aside`);
    for (const [items, returned] of reads) {
      host.setCache(releaseCache(items));
      await host.panel.load();
      if (returned === null) assertHidden(host, why);
      else {
        assert.deepEqual(rowKeys(host.render()), [returned], `${why}: the card waits again`);
        assert.equal(waitingCount(host.render()), '1 waiting', why);
      }
    }
    assert.deepEqual(ran(host).slice(before), [], `${why}: no command runs`);
  }
});

// Card #414, slice 8: the Proof Viewer. The tab names, lines and words are written by hand from the plan's Exact readings and
// the visual direction, never read off the panel.
const PROOF_TAB = /^(Screenshots( \(\d+\))?|Before & after|Test log|Diff)$/;
const NO_PROOF_TABS = ['Screenshots', 'Before & after', 'Test log', 'Diff'];
const HOSTILE = '![x](https://attacker.example/x.png) [open](https://attacker.example/l) <img src="https://attacker.example/y.png">';
const OTHER_VERSION = { head: '3'.repeat(40), identity: `${'4'.repeat(40)},${'5'.repeat(40)}` };
const LATER_VERSION = { head: '6'.repeat(40), identity: '7'.repeat(40) };
const NO_RECEIPTS = { unread: 'the saved write-up has no test receipts' };
const PULL_HINT = 'Open the pull request for the rest.';
const proofPart = (text, lines = text.split('\n').length, shown = lines) => ({ text, lines, shown });
const proofReply = (receipts, diff) => printed({ format: 1, receipts, diff });
const proofExec = (reply) => (_program, args) => (args[1] === 'proof' ? (typeof reply === 'function' ? reply() : reply) : OK);
const proofCalls = (host) => ran(host).filter(({ args }) => args[1] === 'proof');
const proofCall = (card, { head, identity }) => queueCall('proof', keyOf(card), head, identity);
const proofMerge = (card, fields) => queueItem('merge', card, { ...DELIVER_VERSION, visual: undefined,
  screenshots: [storedShot('a'), storedShot('b')], lookAt: [null, null], pairs: [], ...fields });
const proofOf = (host, key) => nodeWithId(host.render(), `fabraik-queue-proof:${key}`);
const proofText = (host, key) => flatText(proofOf(host, key));
const proofImages = (host, key) => imagePaths(proofOf(host, key));
const tabsDrawn = (host, key) => buttonsIn(cardOf(host.render(), key)).map((button) => nameOf(button).replace(/\s+/g, ' '))
  .filter((name) => PROOF_TAB.test(name));
const tabOf = (host, key, name) => named(cardOf(host.render(), key), name);
const pressTab = (host, key, name) => host.click(tabOf(host, key, name));
function assertCurrentTab(host, key, current) {
  for (const name of tabsDrawn(host, key)) {
    const tab = tabOf(host, key, name);
    assertControl(tab, `the ${name} tab`);
    assert.equal(labelOf(tab)?.includes('current') === true, name === current, `${name}: its name says whether it is current`);
    assert.equal(lastCall(tab, 'bg') === 'selected', name === current, `${name}: only the current tab is on selected`);
    if (name === current) assert.equal(lastCall(tab, 'border_color'), 'muted', `${name}: the current tab is outlined in muted`);
  }
}
const assertNoRetry = (host, key, why) => assert.deepEqual(buttonsIn(cardOf(host.render(), key)).filter((button) => nameOf(button) === 'Try again'), [], why);

// new behaviour (card #414, claim 8.1): four tabs are always drawn and each says what is missing.
test('the Proof Viewer always shows Screenshots, Before and after, Test log and Diff, and each names what was not recorded', async () => {
  // Card lines in the card's own order, which is not the template's, and a line that only mentions the absent label.
  const visual = proofMerge(5, { decisionCard: 'Untested: the owner drive\nPassed: the focused tests\nThe checks below say what Failed: means.' });
  const host = await selectedScene([visual], visual.key, proofExec(proofReply(NO_RECEIPTS, proofPart(' a.js | 2 +-'))));
  assert.deepEqual(tabsDrawn(host, visual.key), ['Screenshots (2)', 'Before & after', 'Test log', 'Diff']);
  assertCurrentTab(host, visual.key, 'Screenshots (2)');
  assert.ok(proofText(host, visual.key).includes('What to look at: not recorded'), 'the image with no note says so');
  await pressTab(host, visual.key, 'Before & after');
  assertCurrentTab(host, visual.key, 'Before & after');
  assert.ok(proofText(host, visual.key).includes('Before and after pairs not recorded'), 'no pairs are named');
  assert.deepEqual(proofImages(host, visual.key), [], 'with no pair no image is drawn');
  assert.deepEqual(proofCalls(host), [], 'neither image tab reads the proof');
  await pressTab(host, visual.key, 'Test log');
  assertCurrentTab(host, visual.key, 'Test log');
  assertInOrder(flowOf(proofOf(host, visual.key)), ['Untested: the owner drive', 'Passed: the focused tests'], "the card's lines, in card order");
  const log = proofText(host, visual.key);
  assert.ok(log.includes('Failed: not recorded'), `a label the card has no line for is named: ${log}`);
  assert.ok(log.includes('Test receipts not recorded'), `no receipts are named: ${log}`);
  assert.ok(!log.includes('Test receipts not read'), 'no receipts is no failed read');
  assertNoRetry(host, visual.key, 'no receipts offers no Try again');
  await pressTab(host, visual.key, 'Diff');
  assertCurrentTab(host, visual.key, 'Diff');
  assert.ok(proofText(host, visual.key).includes('a.js | 2 +-'), 'the diff is drawn');
  assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION)]);

  const unseen = proofMerge(6, { visual: 'none', screenshots: undefined, lookAt: [], decisionCard: 'Passed: the tests\nFailed: none\nUntested: none' });
  const none = await selectedScene([unseen], unseen.key, proofExec(proofReply(proofPart('exit 0 node --test'), proofPart(' b.js | 1 +'))));
  assert.deepEqual(tabsDrawn(none, unseen.key), ['Screenshots (0)', 'Before & after', 'Test log', 'Diff'], 'no tab is hidden without a visual change');
  assert.ok(proofText(none, unseen.key).includes('This job says it has no visual change'));
  assert.deepEqual(proofImages(none, unseen.key), []);
  await pressTab(none, unseen.key, 'Test log');
  const passed = proofText(none, unseen.key);
  for (const line of ['Passed: the tests', 'Failed: none', 'Untested: none', 'exit 0 node --test']) assert.ok(passed.includes(line), `${line}: ${passed}`);
  assert.ok(!passed.includes('not recorded'), `nothing recorded is called missing: ${passed}`);
  assert.ok(!passed.includes('lines shown'), 'receipts drawn whole say nothing of a cut');

  // No complete version: nothing is read, and each tab gives the fact the queue recorded.
  const fact = 'no saved write-up for its worktree';
  const missing = proofMerge(7, { decisionCard: undefined, screenshots: undefined, missing: { fact, next: 'Reopen the job session.' } });
  const bare = await selectedScene([missing], missing.key);
  assert.deepEqual(tabsDrawn(bare, missing.key), NO_PROOF_TABS, 'a zero would read as a count');
  for (const [tab, subject] of [['Screenshots', 'Screenshots'], ['Before & after', 'Before and after pairs'], ['Test log', 'Test receipts'], ['Diff', 'Diff']]) {
    await pressTab(bare, missing.key, tab);
    assert.ok(proofText(bare, missing.key).includes(`${subject} not read: ${fact}`), `${tab}: ${proofText(bare, missing.key)}`);
    assertNoRetry(bare, missing.key, `${tab}: Refresh is its route`);
  }
  assert.deepEqual(proofCalls(bare), []);

  // Neither a complete version nor a recorded missing fact: the images draw as saved and nothing is read. Whether the first tab
  // counts them is not asserted.
  const [a, b] = [storedShot('a'), storedShot('b')];
  const unnamed = queueItem('merge', 8, { visual: undefined, screenshots: [a, b], lookAt: [null, null],
    pairs: [{ before: 0, after: 1, label: 'Header' }], decisionCard: 'Passed: the tests' });
  const loose = await selectedScene([unnamed], unnamed.key);
  assert.deepEqual(proofImages(loose, unnamed.key), [a, a, b], 'the screenshots draw as saved');
  await pressTab(loose, unnamed.key, 'Before & after');
  assert.deepEqual(proofImages(loose, unnamed.key), [a, b], 'the pair draws as saved');
  for (const [tab, subject] of [['Test log', 'Test receipts'], ['Diff', 'Diff']]) {
    await pressTab(loose, unnamed.key, tab);
    const drawn = proofText(loose, unnamed.key);
    assert.ok(drawn.includes(`${subject} not read: the saved queue does not name its version`), `${tab}: ${drawn}`);
    assertNoRetry(loose, unnamed.key, `${tab}: nothing to try again`);
  }
  assert.deepEqual(proofCalls(loose), [], 'no version, no proof');

  // Card #414, final review repair F4 (new behaviour): a version the command refuses is an unnamed version too.
  const observed = [];
  for (const { why, fields } of UNNAMED_VERSIONS) {
    const unwhole = proofMerge(8, fields);
    const host = await selectedScene([unwhole], unwhole.key);
    const tabs = [];
    for (const [tab, subject] of [['Test log', 'Test receipts'], ['Diff', 'Diff']]) {
      await pressTab(host, unwhole.key, tab);
      tabs.push({ tab, said: proofText(host, unwhole.key).includes(`${subject} not read: the saved queue does not name its version`),
        retries: buttonsIn(cardOf(host.render(), unwhole.key)).filter((button) => nameOf(button) === 'Try again').length });
    }
    observed.push({ why, tabs, calls: proofCalls(host) });
  }
  const unread = ['Test log', 'Diff'].map((tab) => ({ tab, said: true, retries: 0 }));
  assert.deepEqual(observed, UNNAMED_VERSIONS.map(({ why }) => ({ why, tabs: unread, calls: [] })));

  // No merge: a live menu, a retro, a failure and a review question whose merge the saved queue does not hold.
  for (const item of [waitingMenu(3, { card: '9', questions: [COLOUR_QUESTION] }), retroItem(), queueItem('failure', 13),
    waitingMenu(1, { version: DELIVER_VERSION })]) {
    const other = await selectedScene([item], item.key);
    assert.deepEqual(tabsDrawn(other, item.key), NO_PROOF_TABS, `${item.key}: the same four tabs`);
    for (const tab of NO_PROOF_TABS) {
      await pressTab(other, item.key, tab);
      assert.ok(proofText(other, item.key).includes('This card has no saved proof'), `${item.key}, ${tab}: ${proofText(other, item.key)}`);
      assert.deepEqual(proofImages(other, item.key), [], `${item.key}, ${tab}: no image`);
    }
    assert.deepEqual(proofCalls(other), [], `${item.key}: no proof is read`);
  }

  // Card #414, owner-chosen last repair R4 (new behaviour): a version that cannot be made text neither stops the view
  // reading again nor hides the card beside it.
  const reread = [];
  const malformed = [{ why: 'a head that cannot be made text', fields: { head: { toString: null } } },
    { why: 'an identity that cannot be made text', fields: { identity: { toString: null } } }];
  for (const { why, fields } of malformed) {
    const [odd, valid] = [proofMerge(8, fields), proofMerge(5, { decisionCard: 'Ship the valid card.' })];
    const host = await selectedScene([odd, valid], odd.key);
    await reload(host, [odd, valid]);
    const tree = host.render();
    reread.push({ why, unread: strings(tree).filter((line) => line.includes('cannot be read') || line.startsWith('Queue cache unreadable')),
      rows: [odd, valid].map((item) => railRowOf(tree, item.key) !== undefined) });
  }
  assert.deepEqual(reread, malformed.map(({ why }) => ({ why, unread: [], rows: [true, true] })));
});

// new behaviour (card #414, claim 8.2): the preview shows the chosen image with its own note, above the whole strip.
test('choosing a thumbnail shows that screenshot with its own What to look at, and another card starts at its first', async () => {
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((digit) => storedShot(digit));
  const first = proofMerge(5, { screenshots: [a, b, c], lookAt: ['Look at the header.', null, '**Look** at the footer.'] });
  const second = proofMerge(6, { ...OTHER_VERSION, screenshots: [d, e], lookAt: ['Card six first.', 'Card six second.'] });
  const host = await selectedScene([first, second], first.key);
  const thumb = (path) => pressesOf(proofOf(host, first.key), path).at(-1);
  // The preview is the first image drawn, the strip every one after it.
  const assertShown = (path, place, note, why) => {
    assert.deepEqual(proofImages(host, first.key), [path, a, b, c], `${why}: one preview above the whole strip`);
    const text = proofText(host, first.key);
    assert.ok(text.includes(`Screenshot ${place} of 3`), `${why}: ${text}`);
    assert.ok(text.includes('What to look at') && text.includes(note), `${why}: the note of the image shown: ${text}`);
    for (const other of ['Look at the header.', '**Look** at the footer.', 'What to look at: not recorded']) {
      if (other !== note) assert.ok(!text.includes(other), `${why}: no other image's note: ${text}`);
    }
    for (const each of [a, b, c]) assert.equal(lastCall(thumb(each), 'border_color') === 'accent', each === path, `${why}: the current thumbnail alone is outlined in accent`);
  };
  assertShown(a, 1, 'Look at the header.', 'at first');
  assert.equal(pressesOf(proofOf(host, first.key), a).length, 2, 'the large preview and its thumbnail are two presses');
  assertImagePress(pressesOf(proofOf(host, first.key), a)[0], 'the preview');
  for (const path of [a, b, c]) assertImagePress(thumb(path), 'a thumbnail');
  assertControl(named(cardOf(host.render(), first.key), 'Enlarge'), 'Enlarge');
  await host.click(thumb(c));
  assertShown(c, 3, '**Look** at the footer.', 'the third chosen');
  assert.deepEqual(nodesOf(proofOf(host, first.key), 'markdown'), [], 'a note is plain text');
  await host.click(thumb(b));
  assertShown(b, 2, 'What to look at: not recorded', 'an image with no note beside noted ones');
  await host.click(thumb(c));
  await pressTab(host, first.key, 'Before & after');

  await selectCard(host, second.key);
  assertCurrentTab(host, second.key, 'Screenshots (2)');
  assert.deepEqual(proofImages(host, second.key), [d, d, e], 'another card starts at its first image');
  assert.ok(proofText(host, second.key).includes('Screenshot 1 of 2') && proofText(host, second.key).includes('Card six first.'));
  await selectCard(host, first.key);
  assertShown(a, 1, 'Look at the header.', 'back on the first card');

  // Card #414, claim 8.2: a card whose first screenshot is refused opens on its first drawable one.
  const refusedFirst = proofMerge(7, { screenshots: ['fabraik-queue/shots/marker.png', a, b], lookAt: ['Look at the refused one.', 'Look at the second.', 'Look at the third.'] });
  const later = await selectedScene([refusedFirst], refusedFirst.key);
  assert.deepEqual(proofImages(later, refusedFirst.key), [a, a, b], 'the first drawable screenshot is previewed');
  const laterText = proofText(later, refusedFirst.key);
  assert.ok(laterText.includes('Screenshot 2 of 3'), `its own place: ${laterText}`);
  assert.ok(laterText.includes('Look at the second.') && !laterText.includes('Look at the refused one.'), `its own note: ${laterText}`);
  assert.equal(laterText.split('This screenshot cannot be shown').length - 1, 1, `the refused one keeps its line in the strip: ${laterText}`);

  // Card #414, claim 8.2: two cards that name no version share no state.
  const unnamed = [8, 9].map((card) => queueItem('merge', card, { visual: undefined, screenshots: [a, b], lookAt: [null, null], pairs: [] }));
  const apart = await selectedScene(unnamed, unnamed[0].key);
  await apart.click(pressesOf(proofOf(apart, unnamed[0].key), b).at(-1));
  await pressTab(apart, unnamed[0].key, 'Before & after');
  await selectCard(apart, unnamed[1].key);
  assertCurrentTab(apart, unnamed[1].key, 'Screenshots (2)');
  assert.deepEqual(proofImages(apart, unnamed[1].key), [a, a, b], 'the other card starts at its own first image');
});

// new behaviour (card #414, claim 8.3): receipts and diff load once, as plain text, for the drawn version.
test('Test log and Diff read the drawn version once, draw hostile text as text and drop a reply for another version', async () => {
  const [a, b] = [storedShot('a'), storedShot('b')];
  const merge = proofMerge(5, { lookAt: [HOSTILE, null], pairs: [{ before: 0, after: 1, label: HOSTILE }], decisionCard: `Passed: ${HOSTILE}` });
  const receipts = `exit 0 node --test\n${HOSTILE}`;
  const diff = ` a.js | 2 +-\ndiff --git a/a.js b/a.js\n@@ -1 +1 @@\n-old line\n+new line ${HOSTILE}`;
  const reply = proofReply(proofPart(receipts), proofPart(diff));
  const host = await selectedScene([merge], merge.key, proofExec(reply));
  const assertPlain = (images, why) => {
    const proof = proofOf(host, merge.key);
    assert.deepEqual(nodesOf(proof, 'markdown'), [], `${why}: no markdown view`);
    assert.equal([...walk(proof)].filter(([node]) => node.linkClick !== null).length, 0, `${why}: no link`);
    assert.deepEqual(imagePaths(proof), images, `${why}: no image but the stored ones`);
  };
  await pressTab(host, merge.key, 'Before & after');
  assertInOrder(flowOf(proofOf(host, merge.key)), [HOSTILE, `image ${a}`], 'the pair label leads its images');
  for (const word of ['Before', 'After']) assert.ok(strings(proofOf(host, merge.key)).includes(word), `the pair names ${word}`);
  assertPlain([a, b], 'the pair');
  await pressTab(host, merge.key, /** @type {string} */ (tabsDrawn(host, merge.key)[0]));
  assert.ok(proofText(host, merge.key).includes(HOSTILE), 'the note is drawn as written');
  assertPlain([a, a, b], 'the note');
  assert.deepEqual(proofCalls(host), [], 'no image tab reads the proof');
  await pressTab(host, merge.key, 'Test log');
  for (const line of [`Passed: ${HOSTILE}`, ...receipts.split('\n')]) assert.ok(proofText(host, merge.key).includes(line), `${line}: ${proofText(host, merge.key)}`);
  assertPlain([], 'the test log');
  await pressTab(host, merge.key, 'Diff');
  for (const line of diff.split('\n')) assert.ok(proofText(host, merge.key).includes(line), `${line}: ${proofText(host, merge.key)}`);
  assert.ok(!proofText(host, merge.key).includes('lines shown'), 'a diff drawn whole says nothing of a cut');
  assertPlain([], 'the diff');
  for (const tab of ['Screenshots (2)', 'Test log', 'Diff']) await pressTab(host, merge.key, tab);
  assert.deepEqual(proofCalls(host), [proofCall(5, DELIVER_VERSION)], 'the version drawn is read once');
  for (const text of ['node --test', 'old line', 'attacker.example']) assert.ok(!JSON.stringify(host.sets).includes(text), `nothing of the proof is stored: ${text}`);

  const diffFirst = await selectedScene([merge], merge.key, proofExec(reply));
  await pressTab(diffFirst, merge.key, 'Diff');
  await pressTab(diffFirst, merge.key, 'Test log');
  assert.ok(proofText(diffFirst, merge.key).includes('exit 0 node --test'));
  assert.deepEqual(proofCalls(diffFirst), [proofCall(5, DELIVER_VERSION)], 'either tab makes the one read');

  // While it reads, then a part not read or a failed command, each with Try again.
  let release;
  const held = await selectedScene([merge], merge.key, proofExec(() => new Promise((resolve) => { release = resolve; })));
  const pressed = pressTab(held, merge.key, 'Test log');
  assert.ok(proofText(held, merge.key).includes('Reading'), `while it reads: ${proofText(held, merge.key)}`);
  const again = pressTab(held, merge.key, 'Diff');
  assert.ok(proofText(held, merge.key).includes('Reading'), `the other tab while it reads: ${proofText(held, merge.key)}`);
  assert.deepEqual(proofCalls(held), [proofCall(5, DELIVER_VERSION)], 'the other tab starts no second read');
  release(reply);
  await Promise.all([pressed, again]);
  assert.ok(proofText(held, merge.key).includes('new line') && !proofText(held, merge.key).includes('Reading'), 'the one reply draws the diff');
  await pressTab(held, merge.key, 'Test log');
  assert.ok(proofText(held, merge.key).includes('exit 0 node --test') && !proofText(held, merge.key).includes('Reading'), 'and the test log');

  const good = proofReply(proofPart('receipts now read'), proofPart('diff now read'));
  const stale = 'job/5 is not at the version named: refresh the queue';
  const failures = [
    { why: 'the diff unread', reply: proofReply(proofPart('receipts now read'), { unread: 'this clone has no fetched main' }),
      unread: { Diff: ['Diff not read: ', 'this clone has no fetched main'] }, from: 'Diff' },
    { why: 'the receipts unread', reply: proofReply({ unread: 'the reader could not open it' }, proofPart('diff now read')),
      unread: { 'Test log': ['Test receipts not read: ', 'the reader could not open it'] }, from: 'Test log' },
    { why: 'the command failed', reply: refusedWith(stale),
      unread: { 'Test log': ['Test receipts not read: ', stale], Diff: ['Diff not read: ', stale] }, from: 'Diff' },
  ];
  for (const { why, reply: bad, unread, from } of failures) {
    let answer = bad;
    const scene = await selectedScene([merge], merge.key, proofExec(() => answer));
    for (const [tab, text] of /** @type {const} */ ([['Test log', 'receipts now read'], ['Diff', 'diff now read']])) {
      await pressTab(scene, merge.key, tab);
      const drawn = proofText(scene, merge.key);
      if (unread[tab] === undefined) {
        assert.ok(drawn.includes(text), `${why}, ${tab}: the part that was read is drawn: ${drawn}`);
        assertNoRetry(scene, merge.key, `${why}, ${tab}: nothing to try again`);
        continue;
      }
      const [lead, cause] = unread[tab];
      assert.ok(drawn.includes(lead) && drawn.includes(cause), `${why}, ${tab}: ${drawn}`);
      assertControl(named(cardOf(scene.render(), merge.key), 'Try again'), 'Try again');
    }
    assert.equal(proofCalls(scene).length, 1, `${why}: drawing a failure reads nothing again`);
    answer = good;
    await pressTab(scene, merge.key, from);
    await scene.click(named(cardOf(scene.render(), merge.key), 'Try again'));
    assert.deepEqual(proofCalls(scene), [proofCall(5, DELIVER_VERSION), proofCall(5, DELIVER_VERSION)], `${why}: Try again runs the one command again`);
    for (const [tab, text] of [['Test log', 'receipts now read'], ['Diff', 'diff now read']]) {
      await pressTab(scene, merge.key, tab);
      assert.ok(proofText(scene, merge.key).includes(text), `${why}, ${tab}: read at the second try`);
    }
    assert.equal(proofCalls(scene).length, 2, `${why}: the good reply is kept`);
  }

  // A part cut at its limit says how much is shown, and names the pull request only where the card links one.
  const cut = proofExec(proofReply(proofPart('receipt one', 2001, 900), proofPart('diff one', 3210, 1500)));
  const linked = releaseCache([merge], { releases: true, pullsFrom: 'o/r', pullsAt: 'https://github.com/o/r' }, { pulls: [{ number: 12, draft: false }] });
  // Card #414, claim 8.3: an address that is not GitHub's gives no link, so nothing sends him to one.
  const unsafe = releaseCache([merge], { releases: true, pullsFrom: 'o/r', pullsAt: 'https://example.com/o/r' }, { pulls: [{ number: 12, draft: false }] });
  for (const [why, cache, link] of /** @type {const} */ ([['with a pull request link', linked, true], ['without one', panelCache([merge]), false],
    ['with a pull request whose address is not safe', unsafe, false]])) {
    const scene = await decisionsScene(cache, cut);
    await selectCard(scene, merge.key);
    assert.equal(buttonsIn(cardOf(scene.render(), merge.key)).some((button) => nameOf(button) === 'PR #12'), link, `${why}: the card's link`);
    for (const [tab, line] of [['Test log', 'First 900 of 2,001 lines shown.'], ['Diff', 'First 1,500 of 3,210 lines shown.']]) {
      await pressTab(scene, merge.key, tab);
      const drawn = proofText(scene, merge.key);
      assert.ok(drawn.includes(line), `${why}, ${tab}: ${drawn}`);
      assert.equal(drawn.includes(PULL_HINT), link, `${why}, ${tab}: ${drawn}`);
    }
  }

  // Card #414, claim 8.3: each kind of line in its own ink, under a preset whose inks differ. A + or - line before the first
  // hunk marks no change.
  const inked = await selectedScene([merge], merge.key, proofExec(proofReply(proofPart('r'), proofPart(
    ' a.js | 2 +-\ndiff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n kept line\n-gone line\n+come line'))));
  Object.assign(inked, GRAPHITE_SCENE);
  await pressTab(inked, merge.key, 'Diff');
  const inkOf = (line) => {
    const tree = proofOf(inked, merge.key);
    const run = strings(tree).find((text) => text.split('\n').includes(line));
    assert.ok(run, `${line} is drawn: ${strings(tree).join(' | ')}`);
    return colourOf(tree, run);
  };
  for (const [line, colour, why] of [['+come line', MOCKUP_SHADES.graphite.done, 'added'], ['-gone line', MOCKUP_SHADES.graphite.blocked, 'removed'],
    ['@@ -1 +1 @@', MOCKUP_SHADES.graphite.accent, 'a hunk head'], [' kept line', MOCKUP.graphite.muted, 'unchanged'],
    [' a.js | 2 +-', MOCKUP.graphite.muted, 'the file summary'], ['--- a/a.js', MOCKUP.graphite.muted, 'a - before the first hunk'],
    ['+++ b/a.js', MOCKUP.graphite.muted, 'a + before the first hunk']]) {
    assert.equal(inkOf(line), colour, `${why}: ${line}`);
  }

  // Card #414, claim 8.3: a long run of one kind is drawn whole.
  const added = Array.from({ length: 1500 }, (_, index) => `+line ${index + 1}`);
  const long = await selectedScene([merge], merge.key, proofExec(proofReply(proofPart('r'), proofPart(['@@ -0,0 +1,1500 @@', ...added].join('\n')))));
  await pressTab(long, merge.key, 'Diff');
  assert.deepEqual(strings(proofOf(long, merge.key)).flatMap((text) => text.split('\n')).filter((line) => line.startsWith('+line ')), added,
    'every one of the 1,500 lines is drawn');

  // Card #414, claim 8.3: output that is no proof is named on both tabs, and none of it is drawn.
  const BAD_PROOF = 'the queue printed a proof this panel cannot read';
  const whole = proofMerge(5, { decisionCard: 'Passed: a\nFailed: b\nUntested: c' });
  for (const [why, bad] of [['not JSON', { code: 0, stdout: 'not a proof', stderr: '' }],
    ['a part with no shown count', proofReply({ text: 'receipts text', lines: 1 }, proofPart('diff text'))],
    ['a malformed diff beside good receipts', proofReply(proofPart('receipts text'), { text: 'diff text', lines: 'one', shown: 1 })]]) {
    const scene = await selectedScene([whole], whole.key, proofExec(bad));
    for (const [tab, lines] of [['Test log', ['Passed: a', 'Failed: b', 'Untested: c', `Test receipts not read: ${BAD_PROOF}`, 'Try again']],
      ['Diff', [`Diff not read: ${BAD_PROOF}`, 'Try again']]]) {
      await pressTab(scene, whole.key, tab);
      assert.deepEqual(strings(proofOf(scene, whole.key)), lines, `${why}, ${tab}`);
      assertControl(named(cardOf(scene.render(), whole.key), 'Try again'), 'Try again');
    }
  }

  // A reply that lands after the card or its version changed is dropped, whichever of the two reads ends first.
  const second = proofMerge(6, { ...OTHER_VERSION });
  const changes = [
    { why: 'another card', card: 6, version: OTHER_VERSION, change: (scene) => selectCard(scene, second.key) },
    { why: 'a new version', card: 5, version: LATER_VERSION, change: async (scene) => {
      scene.setCache(panelCache([proofMerge(5, { ...LATER_VERSION }), second]));
      await scene.panel.load();
      await pressTab(scene, merge.key, 'Screenshots (2)');
    } },
  ];
  for (const { why, card, version, change } of changes) {
    for (const order of [['old', 'new'], ['new', 'old']]) {
      const ends = [];
      const scene = await selectedScene([merge, second], merge.key, proofExec(() => new Promise((resolve) => { ends.push(resolve); })));
      // No press is awaited: a read the test has not ended keeps its task open.
      pressTab(scene, merge.key, 'Test log');
      await change(scene);
      pressTab(scene, keyOf(card), 'Test log');
      assert.deepEqual(proofCalls(scene), [proofCall(5, DELIVER_VERSION), proofCall(card, version)], `${why}: the version now drawn is read`);
      for (const [step, which] of order.entries()) {
        ends[which === 'old' ? 0 : 1](proofReply(proofPart(`receipts of the ${which} read`), proofPart('d')));
        await nextTurn();
        const drawn = proofText(scene, keyOf(card));
        const landed = which === 'new' || step > 0;
        assert.ok(!drawn.includes('receipts of the old read'), `${why}, ${order.join(' then ')}: the old reply is never drawn: ${drawn}`);
        assert.equal(drawn.includes('receipts of the new read'), landed, `${why}, ${order.join(' then ')}: ${drawn}`);
        assert.equal(drawn.includes('Reading'), !landed, `${why}, ${order.join(' then ')}: ${drawn}`);
      }
    }
  }
});

// new behaviour (card #414, claim R1): a malformed pair, recommendation or reason costs only itself.
test('a malformed pair, recommendation or reason costs only itself, and the card keeps its decision and controls', async () => {
  const [a, b] = [storedShot('a'), storedShot('b')];
  const UNREADABLE_PAIR = 'This pair cannot be read';
  const GOOD_PAIR = { before: 0, after: 1, label: 'Header' };
  const WAITED = 'It waited for you.';
  const ADVICE = 'Merge it.';
  // The merge of `fields` drawn in Decisions, once nothing but text and elements is drawn, with its decision and controls.
  const opened = async (why, fields) => {
    const merge = proofMerge(5, { decisionCard: 'Ship the marker panel.', reason: WAITED, recommendation: ADVICE, ...fields });
    const host = await itemScene([merge]);
    const assertCard = () => {
      const tree = host.render();
      assert.deepEqual(undrawableKids(tree), [], `${why}: no object or list is drawn`);
      assert.ok(flatText(tree).includes('Ship the marker panel.'), `${why}: the decision stays: ${flatText(tree)}`);
      assert.deepEqual(itemNames(cardOf(tree, merge.key), merge.key), ['Put aside', 'Send'], `${why}: the controls stay`);
    };
    return { host, key: merge.key, assertCard };
  };

  const listed = await opened('a list of pairs', { pairs: [null, GOOD_PAIR, 5, { before: 0, after: 1, label: { text: 'Footer' } }] });
  listed.assertCard();
  await pressTab(listed.host, listed.key, 'Before & after');
  listed.assertCard();
  assert.deepEqual(flowOf(proofOf(listed.host, listed.key)).filter((line) => line === UNREADABLE_PAIR || line === 'Header' || line.startsWith('image ')),
    [UNREADABLE_PAIR, 'Header', `image ${a}`, `image ${b}`, UNREADABLE_PAIR, UNREADABLE_PAIR], 'each bad pair has its line in its place beside the good one');

  const keyed = await opened('pairs that are no list', { pairs: { before: 0, after: 1, label: 'Header' } });
  keyed.assertCard();
  await pressTab(keyed.host, keyed.key, 'Before & after');
  keyed.assertCard();
  assert.ok(proofText(keyed.host, keyed.key).includes('Before and after pairs not recorded'), `not recorded: ${proofText(keyed.host, keyed.key)}`);
  assert.deepEqual(proofImages(keyed.host, keyed.key), []);

  for (const [field, missing, other] of [['recommendation', 'Recommendation not recorded', WAITED], ['reason', 'Reason not recorded', ADVICE]]) {
    for (const [shape, value] of [['an object', { text: 'Because.' }], ['a list', ['one', 'two']]]) {
      const why = `${field} as ${shape}`;
      const card = await opened(why, { [field]: value });
      card.assertCard();
      const drawn = flatText(card.host.render());
      assert.ok(drawn.includes(missing), `${why}: ${missing}: ${drawn}`);
      assert.ok(drawn.includes(other), `${why}: the other stays: ${drawn}`);
    }
  }
});

// Card #414, the keyboard repair. Herdr's scroll does not follow the keyboard, and a scroll handle brings only a direct child
// of its area into view, so the areas and distances below are written by hand from the plan, never read off the panel.
const DECISIONS_TRAP_ID = 'fabraik-queue-decisions';
const SCROLL_AREAS = {
  rail: /^fabraik-queue-rail$/,
  reading: /^fabraik-queue-reading:/,
  footer: /^fabraik-queue-footer:/,
  proof: /^fabraik-queue-proof-(shots|pairs|log):.*:scroll$/,
  merged: /^fabraik-queue-merged-lines$/,
};
const areaOf = (tree, name) => [...walk(tree)].map(([node]) => node).find((node) => SCROLL_AREAS[name].test(node.elementId ?? ''));
const scrollOf = (area) => lastCall(area, 'track_scroll');
// The marker the keyboard moves through a scrolling text (claim N6): the area's last child, placed apart from its parts.
const markerOf = (area) => area.kids.slice(-1).find((kid) => typeof kid !== 'string' && called(kid, 'absolute').length > 0);
// `area` with its parts alone, each at its own index.
const partsOf = (area) => ({ ...area, kids: area.kids.filter((kid) => kid !== markerOf(area)) });
const clearRequests = (host) => { for (const { requests } of host.scrolls) requests.length = 0; };
// What each direct child of `area` draws of `names`, those that draw none left out.
const namesByChild = (area, names) => area.kids.map((kid) => names.filter((name) => strings(kid).includes(name))).filter((drawn) => drawn.length > 0);

const NOTES = ['Look at the header.', 'Look at the body.', 'Look at the footer.'];
const shownProof = { screenshots: ['a', 'b', 'c'].map((digit) => storedShot(digit)), lookAt: NOTES,
  pairs: [{ before: 0, after: 1, label: 'Header' }, { before: 1, after: 2, label: 'Footer' }] };
const RAIL_CARDS = ['Ship alpha', 'Ask bravo', 'Plan charlie', 'Broke delta', 'Parked echo'];
// Two sections, each over two repositories, and a parked card.
const keyboardRail = () => [
  titled('a', 'merge', 5, RAIL_CARDS[0]), titled('b', 'question', 3, RAIL_CARDS[1], { answerable: true }),
  titled('a', 'suggested', 7, RAIL_CARDS[2], { scope: 'Build the thing.' }), titled('b', 'failure', 2, RAIL_CARDS[3]),
  titled('a', 'merge', 6, RAIL_CARDS[4], { elsewhere: 'studio-mac' }),
];
const failureStore = (...cards) => ({ [FAILURES_STORE]: Object.fromEntries(cards.map((card) => [`${keyOf(card)}:release`,
  { at: new Date(NOON_12TH).toISOString(), repository: '/repos/a', card, title: `Release ${card}`, kind: 'release', cause: 'the marker is off, but the job was not told' }])) });
// The failed runs the owner dismissed, each card with the time of its Dismiss.
const dismissedStore = (/** @type {Record<number, string>} */ cards) => ({ [HANDLED_STORE]: Object.fromEntries(Object.entries(cards).map(([number, at]) => {
  const card = Number(number);
  return [`${keyOf(card)}@${versionOf(card)}`, { at, receipt: 'Dismissed', local: true, confirmed: false,
    item: { category: 'failure', key: keyOf(card), version: versionOf(card), repository: '/repos/a', card, title: `a${card}`, label: 'Run failed' } }];
})) });
// A marker question over its merge, whose links, footer, proof and opened merges draw all but the rail's own scene.
const KEYBOARD_BOARD = { releases: true, pullsFrom: 'o/r', pullsAt: 'https://github.com/o/r', merged: MERGES.map(({ sha, at, subject }) => ({ sha, at, subject })) };
const markerCache = (board = KEYBOARD_BOARD) => releaseCache([markedMerge({ visual: undefined, ...shownProof }), jobMarker()], board,
  { pulls: [{ number: 412, draft: false }, { number: 413, draft: true }] });
const unreadReply = { code: 1, stdout: '', stderr: 'queue: the write-up moved\n' };
const unreadProof = proofExec(unreadReply);

// new behaviour (card #414, claim N2)
test("Tab in Decisions asks the focused control's own scroll area for the child holding it, and every child of the five areas scrolls itself into view", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const tabOnto = tabWindow(t);
  const problems = [];
  // Draws the view and checks each area of `held`, which gives how many controls it holds.
  const check = (host, scene, held) => {
    const tree = host.render();
    for (const [name, count] of Object.entries(held)) {
      const where = `${scene}, ${name}`;
      const area = areaOf(tree, name);
      assert.ok(area, `${where}: the area is drawn`);
      assert.equal(focusablesIn(area).length, count, `${where}: its controls`);
      problems.push(...revealProblems(host, tree, partsOf(area), where, DECISIONS_TRAP_ID, 'Decisions'));
      for (const control of focusablesIn(area)) {
        clearRequests(host);
        const dispatched = tabOnto(host, tree, DECISIONS_TRAP_ID, 'fabraik-queue-decisions-next', control);
        const asked = host.scrolls.flatMap((scroll) => scroll.requests.map((index) => [scroll === scrollOf(area) ? name : 'another area', index]));
        const want = [[name, area.kids.findIndex((kid) => drawnIn(kid, control))]];
        if (dispatched.join() !== REVEAL || JSON.stringify(asked) !== JSON.stringify(want)) {
          problems.push(`${where}: Tab onto ${control.elementId ?? control.kind} dispatched [${dispatched}] and asked ${JSON.stringify(asked)}, wanted ${JSON.stringify(want)}`);
        }
      }
    }
    const tracked = Object.keys(SCROLL_AREAS).map((name) => areaOf(tree, name)).filter(Boolean).map(scrollOf).filter(Boolean);
    if (new Set(tracked).size !== tracked.length) problems.push(`${scene}: two areas share a scroll handle`);
    return tree;
  };
  const checkChildren = (tree, name, names, want, scene) => {
    const drawn = namesByChild(areaOf(tree, name), names);
    if (JSON.stringify(drawn) !== JSON.stringify(want)) problems.push(`${scene}, ${name}: its children draw ${JSON.stringify(drawn)}, wanted ${JSON.stringify(want)}`);
  };

  // The rail: a failure card's two controls and five cards. A failure, a repository and a card arrive above what was drawn.
  const rail = await openedDecisions(panelCache(keyboardRail()), OK, failureStore(9));
  const railTree = check(rail, 'the waiting rail', { rail: 7 });
  checkChildren(railTree, 'rail', [FAILURE_LABEL, HOLDING, WHEN_YOU_CAN, 'Parked (1)', 'a', 'b', ...RAIL_CARDS],
    [FAILURE_LABEL, HOLDING, 'a', 'Ship alpha', 'b', 'Ask bravo', WHEN_YOU_CAN, 'a', 'Plan charlie', 'b', 'Broke delta', 'Parked (1)', 'Parked echo'].map((name) => [name]), 'the waiting rail');
  rail.sharedState = failureStore(8, 9);
  await reload(rail, [titled('c', 'merge', 1, 'First of c'), titled('a', 'merge', 4, 'Before alpha'), ...keyboardRail()]);
  problems.push(...idsLost(railTree, check(rail, 'a longer rail', { rail: 11 })));

  // Handled today: a receipt of today above an earlier put-aside the read still holds, then a newer receipt.
  const [today, earlier] = [new Date(NOON_12TH - 60_000).toISOString(), localTime(11, 9)];
  const handled = await openedDecisions(panelCache([queueItem('failure', 10)]), OK, dismissedStore({ 11: today, 10: earlier }));
  await openHandled(handled);
  const handledTree = check(handled, 'Handled today', { rail: 2 });
  checkChildren(handledTree, 'rail', ['a card 11, a11', 'Put aside earlier (1)', 'a card 10, a10'],
    [['a card 11, a11'], ['Put aside earlier (1)'], ['a card 10, a10']], 'Handled today');
  handled.sharedState = dismissedStore({ 12: new Date(NOON_12TH).toISOString(), 11: today, 10: earlier });
  problems.push(...idsLost(handledTree, check(handled, 'a newer receipt', { rail: 3 })));
  const none = await openedDecisions(panelCache([queueItem('failure', 10)]), OK, dismissedStore({ 10: earlier }));
  await openHandled(none);
  checkChildren(check(none, 'nothing handled today', { rail: 1 }), 'rail', ['Nothing handled today', 'Put aside earlier (1)', 'a card 10, a10'],
    [['Nothing handled today'], ['Put aside earlier (1)'], ['a card 10, a10']], 'nothing handled today');

  // Every area at once: two links, a footer of three buttons and a note, a merge of three screenshots, and two merged rows.
  const key = jobMarker().key;
  const whole = await openedAt(markerCache(), key, unreadProof);
  await pressMergedBar(whole);
  const wholeTree = check(whole, 'a marker question', { rail: 1, reading: 2, footer: 4, proof: 5, merged: 2 });
  checkChildren(wholeTree, 'proof', ['Screenshot 1 of 3', 'Enlarge', NOTES[0], 'Screenshot 1', 'Screenshot 2', 'Screenshot 3'],
    [['Screenshot 1 of 3', 'Enlarge'], [NOTES[0]], ['Screenshot 1', 'Screenshot 2', 'Screenshot 3']], 'three screenshots');
  // A refusal's line arrives above the footer's buttons, and a merge above the rows.
  await whole.click(named(whole.render(), REQUEST_CHANGES));
  const newer = { sha: '9'.repeat(40), at: localTime(12, 11), subject: 'Third (#14)' };
  whole.setCache(markerCache({ ...KEYBOARD_BOARD, merged: [...KEYBOARD_BOARD.merged, newer] }));
  await whole.panel.load();
  const refusedTree = check(whole, 'a refused note and a newer merge', { footer: 4, merged: 3 });
  assert.equal(areaOf(refusedTree, 'footer').kids.length, areaOf(wholeTree, 'footer').kids.length + 1, 'the refusal has its line');
  problems.push(...idsLost(wholeTree, refusedTree));
  await pressTab(whole, key, 'Before & after');
  checkChildren(check(whole, 'two pairs', { proof: 4 }), 'proof', ['Header', 'Footer', 'Before', 'After'],
    [['Header', 'Before', 'After'], ['Footer', 'Before', 'After']], 'two pairs');
  await pressTab(whole, key, 'Test log');
  check(whole, 'an unread test log', { proof: 1 });

  assert.deepEqual(problems, []);
});

// new behaviour (card #414, claim N2)
test('j and k bring the rail card they select into view', async () => {
  const host = await openedDecisions(panelCache(keyboardRail()), OK, failureStore(9));
  const [alpha, bravo, charlie] = keyboardRail();
  await selectCard(host, alpha.key);
  /** @type {[string, { key: string, title: string }][]} */
  const presses = [['j', bravo], ['j', charlie], ['k', bravo]];
  const asked = [];
  const wanted = [];
  for (const [key, card] of presses) {
    host.render();
    clearRequests(host);
    await pressWith(host, key);
    const tree = host.render();
    assert.equal(selectedTitle(tree, RAIL_CARDS), card.title, `${key} selects the card`);
    const rail = areaOf(tree, 'rail');
    asked.push([key, card.key, scrollOf(rail)?.requests.slice() ?? 'no handle']);
    wanted.push([key, card.key, [rail.kids.findIndex((kid) => drawnIn(kid, railRowOf(tree, card.key)))]]);
  }
  assert.deepEqual(asked, wanted);
});

// new behaviour (card #414, claim N2)
test('another card brings the top of its text, footer and proof into view once, and another tab the top of its proof alone', async () => {
  const cards = [5, 6].map((card) => proofMerge(card, shownProof));
  const host = await selectedScene(cards, cards[0].key);
  const tops = ['reading', 'footer', 'proof'];
  // The requests of the three areas' handles from the act through three draws.
  const during = async (act) => {
    host.render();
    clearRequests(host);
    await act();
    host.render();
    host.render();
    const tree = host.render();
    return Object.fromEntries(tops.map((name) => [name, scrollOf(areaOf(tree, name))?.requests.slice() ?? 'no handle']));
  };
  const asked = {
    'a redraw': await during(async () => {}),
    'a read that keeps the card': await during(() => reload(host, cards)),
    'another tab': await during(() => pressTab(host, cards[0].key, 'Before & after')),
    'a read on that tab': await during(() => reload(host, cards)),
    'back from the Diff tab': await (async () => {
      await pressTab(host, cards[0].key, 'Diff');
      return during(() => pressTab(host, cards[0].key, 'Before & after'));
    })(),
    'j to another card': await during(() => pressWith(host, 'j')),
    'a press on another card': await during(() => selectCard(host, cards[0].key)),
  };
  const [none, all] = [{ reading: [], footer: [], proof: [] }, { reading: [0], footer: [0], proof: [0] }];
  assert.deepEqual(asked, {
    'a redraw': none, 'a read that keeps the card': none, 'another tab': { ...none, proof: [0] }, 'a read on that tab': none,
    'back from the Diff tab': { ...none, proof: [0] },
    'j to another card': all, 'a press on another card': all,
  });
  // Child 0 stands for the top padding, so the text, controls and pictures come after it.
  const tree = host.render();
  assert.deepEqual(tops.map((name) => flowOf(areaOf(tree, name).kids[0])), [[], [], []], 'the first child of each draws nothing');
});

// The upright flow of a drawn area, whatever wraps its parts: the distance before, between and after them, the lines
// between, and each part by the first of `names` it draws, or by its first text; and how far in from the sides they stand.
function spacingOf(area, names = []) {
  /** @type {(string | number)[]} */
  const flow = [];
  const sides = new Set();
  const last = (node, ...calls) => node.calls.filter(([call]) => calls.includes(call)).at(-1)?.[1][0] ?? 0;
  const space = (distance) => {
    if (typeof flow.at(-1) === 'number') flow.push(Number(flow.pop()) + distance);
    else if (distance > 0) flow.push(distance);
  };
  const visit = (node, side, whole = false) => {
    const boxed = !whole && called(node, 'rounded').length > 0;
    const inner = boxed ? side : side + last(node, 'p', 'px') + last(node, 'm', 'mx');
    if (!boxed) {
      space(last(node, 'm', 'my', 'mt'));
      if (last(node, 'border_t') > 0) flow.push(called(node, 'border_dashed').length > 0 ? 'dashed line' : 'line');
      space(last(node, 'p', 'py', 'pt'));
    }
    if (!boxed && ['div', 'v_flex'].includes(node.kind) && node.kids.every((kid) => typeof kid !== 'string')) {
      if (node.kids.length === 0) space(last(node, 'h', 'min_h'));
      node.kids.forEach((kid, index) => {
        if (index > 0) space(last(node, 'gap', 'gap_y'));
        visit(kid, inner);
      });
    } else {
      const drawn = strings(node);
      flow.push(names.find((name) => drawn.includes(name)) ?? drawn[0] ?? 'a box');
      sides.add(inner);
    }
    if (!boxed) space(last(node, 'p', 'py', 'pb') + last(node, 'm', 'my', 'mb'));
  };
  visit(partsOf(area), 0, true);
  return { flow, sides: [...sides] };
}

// existing behaviour (card #414, claim N2): making each part a child of its area moves nothing.
test('the parts of the five Decisions scroll areas keep their distances, lines and side padding', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const rail = await openedDecisions(panelCache([...keyboardRail(), titled('a', 'merge', 8, 'Ship foxtrot')]), OK, failureStore(8, 9));
  assert.deepEqual(spacingOf(areaOf(rail.render(), 'rail'), ['Release 8', 'Release 9', 'Ship foxtrot', ...RAIL_CARDS]), { sides: [8], flow: [
    8, 'Release 8', 12, 'Release 9', 12, HOLDING, 12, 'a', 8, 'Ship alpha', 8, 'Ship foxtrot', 12, 'line', 12, 'b', 8, 'Ask bravo',
    12, WHEN_YOU_CAN, 12, 'a', 8, 'Plan charlie', 12, 'line', 12, 'b', 8, 'Broke delta', 12, 'dashed line', 12, 'Parked (1)', 8, 'Parked echo', 8] });

  const receipts = ['a card 12, a12', 'a card 11, a11', 'a card 10, a10'];
  const [now, before, earlier] = [new Date(NOON_12TH).toISOString(), new Date(NOON_12TH - 60_000).toISOString(), localTime(11, 9)];
  const handled = await openedDecisions(panelCache([queueItem('failure', 10)]), OK, dismissedStore({ 12: now, 11: before, 10: earlier }));
  await openHandled(handled);
  assert.deepEqual(spacingOf(areaOf(handled.render(), 'rail'), receipts), { sides: [8],
    flow: [8, receipts[0], 8, receipts[1], 12, 'line', 12, 'Put aside earlier (1)', 8, receipts[2], 8] });
  const none = await openedDecisions(panelCache([queueItem('failure', 10)]), OK, dismissedStore({ 10: earlier }));
  await openHandled(none);
  assert.deepEqual(spacingOf(areaOf(none.render(), 'rail'), receipts).flow, [8, 'Nothing handled today', 12, 'line', 12, 'Put aside earlier (1)', 8, receipts[2], 8]);

  const key = jobMarker().key;
  const whole = await openedAt(markerCache(), key, unreadProof);
  await pressMergedBar(whole);
  const tree = whole.render();
  assert.deepEqual(spacingOf(areaOf(tree, 'reading'), ['PR #412', 'a5']), { sides: [18],
    flow: [16, 'PR #412', 14, 'a5', 14, 'Decision card', 14, 'Why it waited', 14, 'Recommendation', 14, MARKER_QUESTION.question, 16] });
  assert.deepEqual(spacingOf(areaOf(tree, 'footer'), [REQUEST_CHANGES]), { sides: [16],
    flow: ['line', 11, 'Releases only if the job is still at ', 8, REQUEST_CHANGES, 8, NOTE_LABEL, 4, 'a box', 11] });
  assert.deepEqual(spacingOf(areaOf(tree, 'merged'), ['Show the report', 'Mark it seen']), { sides: [14], flow: ['Show the report', 4, 'Mark it seen', 8] });
  const assertProof = (names, parts) => {
    const area = areaOf(whole.render(), 'proof');
    assert.deepEqual(spacingOf(area, names), { sides: [16], flow: [14, ...parts, 14] });
    // The width a picture is sized by is measured between the area's side paddings.
    const measured = [...walk(area)].find(([node]) => called(node, 'on_size_change').length > 0);
    assert.ok(measured, 'the width is measured inside the area');
    const parents = new Map(walk(area));
    let sides = lastCall(measured[0], 'px') ?? 0;
    assert.equal(sides, 0, 'the measured element has no side padding of its own');
    for (let up = parents.get(measured[0]); up; up = parents.get(up)) sides += lastCall(up, 'px') ?? 0;
    assert.equal(sides, 16);
  };
  assertProof([NOTES[0]], ['Screenshot 1 of 3', 12, NOTES[0], 12, 'Screenshot 1']);
  await pressTab(whole, key, 'Before & after');
  assertProof([], ['Header', 8, 'Before', 12, 'Footer', 8, 'Before']);
});

// new behaviour (card #414, claims N3 and N5). A button drops the keyboard as it disables, and Herdr hands it to the terminal
// behind the overlay, so the view takes it as such a press starts, and again only when the shown card gives way to another or
// to a new version of itself, or the read leaves nothing to draw. The rows that leave it with the control at both moments are
// existing behaviour.
test('the view takes the keyboard as a press takes its own control away and when the shown card gives way, and leaves it otherwise', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [alpha, bravo] = [titled('a', 'merge', 1, 'Alpha'), titled('a', 'merge', 2, 'Bravo')];
  const broke = titled('a', 'failure', 10, 'Broke');
  const live = waitingMenu(3, { card: '9', questions: [COLOUR_QUESTION] });
  const undelivered = { ...live, delivery: 'undelivered', answerable: false, cause: "the job's session is gone" };
  const marker = jobMarker();
  const released = releaseCache([markedMerge(), marker, alpha]);
  const pictured = { ...proofMerge(1, shownProof), title: 'Alpha' };
  const newer = { ...pictured, ...NEWER_VERSION, version: versionOf(99) };
  const merged = mergeCache(MERGES, [alpha, bravo]);
  // A saved queue of a format this view does not read.
  const unreadable = { ...panelCache([alpha, bravo]), format: 1 };
  const titles = ['Alpha', 'Bravo', 'Broke', 'Colour', 'a60', 'a5'];
  // The first proof read is refused, which draws Try again, and the next never answers.
  let proofReads = 0;
  const answeredOnce = proofExec(() => (proofReads++ === 0 ? unreadReply : new Promise(() => {})));
  const pressOn = (key, name) => (host) => host.click(buttonOf(host.render(), key, name));
  const pressNamed = (name) => (host) => host.click(named(host.render(), name));
  const readOf = (cache) => async (host) => { host.setCache(cache); await host.panel.load(); };
  const withNote = async (host) => {
    await selectCard(host, marker.key);
    host.type(boxOf(host.render(), NOTE_LABEL), 'Make the title shorter');
  };
  const [VIEW, CONTROL] = ['the view', 'its control'];
  // `starts` is who holds the keyboard as the act's own handler returns, before any command answers, and `ends` who holds
  // it once the act is over. `holds` names a command that does not answer: for good, or, where the row gives `meanwhile`,
  // until the owner has done that and moved to another control.
  /** @type {{ why: string, items?: object[], cache?: object, exec?: import('./herdr-queue-fixtures.mjs').Exec, before?: (host: PanelHost) => Promise<unknown>, act: (host: PanelHost) => Promise<unknown>, holds?: string, meanwhile?: (host: PanelHost) => Promise<unknown>, starts: string, ends: string, shown: string }[]} */
  const rows = [
    { why: 'j to another card', items: [alpha, bravo], act: (host) => pressWith(host, 'j'), starts: VIEW, ends: VIEW, shown: 'Bravo' },
    { why: 'j at the last card', items: [alpha, bravo], before: (host) => selectCard(host, bravo.key), act: (host) => pressWith(host, 'j'), starts: CONTROL, ends: CONTROL, shown: 'Bravo' },
    { why: 'Put aside', items: [alpha, bravo], act: pressOn(alpha.key, 'Put aside'), starts: VIEW, ends: VIEW, shown: 'Bravo' },
    { why: 'an answer to a live menu', items: [live, alpha], act: pressOn(live.key, 'Red'), starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'a retro choice', items: [retroItem()], act: pressOn(keyOf(60), 'Make proposal 1 a card'), starts: VIEW, ends: VIEW, shown: 'a60' },
    { why: 'Undo', items: [broke], before: async (host) => { await pressOn(broke.key, 'Dismiss')(host); await openHandled(host); },
      act: pressOn(broke.key, 'Undo'), starts: VIEW, ends: VIEW, shown: 'Broke' },
    { why: 'Dismiss of an undelivered line', items: [undelivered, alpha], act: pressOn(undelivered.key, 'Dismiss'), starts: VIEW, ends: VIEW, shown: 'Alpha' },
    // existing behaviour (card #414, claim N7): each press removes its own control while the shown card stays.
    { why: 'Dismiss of a delivery failure card', items: [alpha, bravo], exec: (_program, args) => (args[1] === 'act' ? { code: 1, stdout: '', stderr: 'queue: no\n' } : OK),
      before: (host) => sendWords(host, alpha.key, 1, 'yes'), act: (host) => host.click(named(failureCard(host.render()), 'Dismiss')),
      starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'Try again on an unread proof part whose read does not answer', items: [pictured, bravo], exec: answeredOnce,
      before: (host) => pressTab(host, pictured.key, 'Test log'), act: pressNamed('Try again'), holds: 'proof', starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'a release still running', cache: released, before: (host) => selectCard(host, marker.key), act: pressNamed(APPROVE),
      holds: 'show-first', starts: VIEW, ends: VIEW, shown: 'a5' },
    { why: 'Request changes still running', cache: released, before: withNote, act: pressNamed(REQUEST_CHANGES), holds: 'answer-menu', starts: VIEW, ends: VIEW, shown: 'a5' },
    { why: 'a menu answer still running', items: [live, alpha], act: pressOn(live.key, 'Red'), holds: 'answer-menu', starts: VIEW, ends: VIEW, shown: 'Colour' },
    { why: 'an Undo still running', items: [alpha, bravo], before: async (host) => { await pressOn(alpha.key, 'Put aside')(host); await openHandled(host); },
      act: pressOn(alpha.key, 'Undo'), holds: 'undo', starts: VIEW, ends: VIEW, shown: 'Bravo' },
    { why: 'a menu answer that lands after the owner moved to a control of another card', items: [live, alpha, bravo], act: pressOn(live.key, 'Red'),
      holds: 'answer-menu', meanwhile: (host) => selectCard(host, bravo.key), starts: VIEW, ends: CONTROL, shown: 'Bravo' },
    { why: 'a retro choice that lands after the owner moved to another control of its card', items: [retroItem()], act: pressOn(keyOf(60), 'Make proposal 1 a card'),
      holds: 'act', meanwhile: async () => {}, starts: VIEW, ends: CONTROL, shown: 'a60' },
    { why: "an answer that takes the shown card away after the owner moved to that card's note", items: [live, alpha], act: pressOn(live.key, 'Red'),
      holds: 'answer-menu', meanwhile: async () => {}, starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'a read that drops the shown card', items: [alpha, bravo], act: readOf(panelCache([bravo])), starts: CONTROL, ends: VIEW, shown: 'Bravo' },
    { why: 'a read that keeps it', items: [alpha, bravo], act: readOf(panelCache([alpha, bravo])), starts: CONTROL, ends: CONTROL, shown: 'Alpha' },
    { why: "a rail card's press", items: [alpha, bravo], act: (host) => selectCard(host, bravo.key), starts: CONTROL, ends: CONTROL, shown: 'Bravo' },
    { why: 'a read that drops the shown card while a sheet is open', cache: mergeCache(MERGES, [alpha, bravo]), exec: () => reportRead(MERGES[0]),
      before: async (host) => {
        await host.click(digestOpener(host.render(), MERGES[0]));
        assert.ok(nodeWithId(host.render(), SHEET_ID), 'the sheet is open');
      }, act: readOf(mergeCache(MERGES, [bravo])), starts: CONTROL, ends: CONTROL, shown: 'Bravo' },
    { why: 'a read that drops the shown card while the Lightbox is open', items: [pictured, bravo],
      before: async (host) => {
        await pressNamed('Enlarge')(host);
        assert.equal(host.overlays.length, 1, 'the Lightbox is open');
      }, act: readOf(panelCache([bravo])), starts: CONTROL, ends: CONTROL, shown: 'Bravo' },
    { why: 'a read that drops the shown card while the project list is open', items: [alpha, bravo],
      before: async (host) => {
        await host.click(nodeWithId(host.render(), 'fabraik-queue-project'));
        assert.ok(nodeWithId(host.render(), 'fabraik-queue-projects'), 'the list is open');
      }, act: readOf(panelCache([bravo])), starts: CONTROL, ends: CONTROL, shown: 'Bravo' },
    { why: 'Clear by its button', cache: merged, act: pressNamed('Clear (c)'), starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'Clear by c', cache: merged, act: (host) => pressWith(host, 'c'), starts: VIEW, ends: VIEW, shown: 'Alpha' },
    { why: 'a read that finds the queue absent', items: [alpha, bravo], act: readOf(null), starts: CONTROL, ends: VIEW, shown: 'no card' },
    { why: 'a read that cannot read the queue', items: [alpha, bravo], act: readOf(unreadable), starts: CONTROL, ends: VIEW, shown: 'no card' },
    { why: 'a read that still cannot read the queue', items: [alpha, bravo], before: readOf(unreadable), act: readOf(unreadable), starts: CONTROL, ends: CONTROL, shown: 'no card' },
    { why: 'a read with a new version of the shown card', items: [pictured, bravo], act: readOf(panelCache([newer, bravo])), starts: CONTROL, ends: VIEW, shown: 'Alpha' },
    { why: 'a read with a new version of the merge whose proof the shown question draws', cache: released, before: (host) => selectCard(host, marker.key),
      act: readOf(releaseCache([markedMerge({ ...NEWER_VERSION, version: versionOf(99) }), marker, alpha])), starts: CONTROL, ends: VIEW, shown: 'a5' },
    { why: 'a read with a new version of a shown card that has no proof', items: [retroItem()], act: readOf(panelCache([retroItem({ version: versionOf(99) })])),
      starts: CONTROL, ends: VIEW, shown: 'a60' },
    { why: 'a read that keeps the shown question and the merge whose proof it draws', cache: released, before: (host) => selectCard(host, marker.key),
      act: readOf(released), starts: CONTROL, ends: CONTROL, shown: 'a5' },
  ];
  const found = [];
  for (const { why, items = [], cache = panelCache(items), exec, before, act, holds, meanwhile } of rows) {
    let land = () => {};
    // A refresh never ends here, so no read follows a press and takes the keyboard for it.
    const answers = (_program, args) => {
      if (args[1] === 'refresh') return new Promise(() => {});
      if (args[1] === holds) return new Promise((resolve) => { land = () => resolve(OK); });
      return args[1] === 'act' ? { ...OK, stdout: `${JSON.stringify({ parked: true })}\n` } : OK;
    };
    const host = await decisionsScene(cache, exec ?? answers);
    await before?.(host);
    // Stands for the control that holds the keyboard as the act begins, then for the one the owner moves to.
    const control = host.cx.focus_handle();
    const holder = () => {
      const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
      return trackedFocused(root) ? VIEW : control.is_focused() ? CONTROL : 'neither';
    };
    control.focus();
    const acting = act(host);
    const starts = holder();
    if (meanwhile) {
      await meanwhile(host);
      control.focus();
      land();
    }
    if (holds === undefined || meanwhile) await acting;
    else await nextTurn();
    found.push({ why, starts, ends: holder(), shown: paneTitles(host.render(), titles).map(({ title }) => title).join(', ') || 'no card' });
  }
  assert.deepEqual(found, rows.map(({ why, starts, ends, shown }) => ({ why, starts, ends, shown })));
});

// new behaviour (card #414, claim N4): the merge behind its question puts repository b first, but the rail draws a first.
test('once the shown card is put aside or leaves the read, the card drawn after it is selected, whatever a hidden merge counts', async () => {
  const titles = ['Alpha one', 'Alpha two', 'Bravo release', 'Bravo two'];
  const question = { ...MARKER_QUESTION, question: 'Card 7 is marked show-me-first. Did you remove the marker?' };
  const hidden = titled('b', 'merge', 7, titles[2], { ...DELIVER_VERSION, column: 'In review' });
  const ask = waitingMenu(1, { card: '7', repository: '/repos/b', version: DELIVER_VERSION, questions: [question] });
  const others = [titled('a', 'merge', 1, titles[0]), titled('a', 'merge', 2, titles[1])];
  const last = titled('b', 'merge', 8, titles[3]);
  const items = [hidden, ...others, ask, last];
  const selected = {};
  const acts = {
    'put aside': (host) => host.click(buttonOf(host.render(), ask.key, 'Put aside')),
    'dropped by a read': (host) => reload(host, [...others, last]),
  };
  for (const [why, act] of Object.entries(acts)) {
    const host = await selectedScene(items, ask.key);
    assert.deepEqual(rowKeys(host.render()), [...others, ask, last].map(({ key }) => key), `${why}: the rail draws a first and no merge behind its question`);
    assert.equal(selectedTitle(host.render(), titles), titles[2], `${why}: the question is shown`);
    await act(host);
    assert.deepEqual(rowKeys(host.render()), [...others, last].map(({ key }) => key), `${why}: the question left the rail`);
    selected[why] = selectedTitle(host.render(), titles);
  }
  assert.deepEqual(selected, { 'put aside': titles[3], 'dropped by a read': titles[3] });
});

// Card #414, claim N6: a text that scrolls stands in a frame, a Tab stop whose keys move a marker the area then scrolls to.
// The names, steps, places and colours are written by hand from the plan, never read off the panel.
const SCROLL_TEXTS = [['Card text'], ['Test log', 'Test log'], ['Diff', 'Diff']];
const SCROLL_DIFF = ' a.js | 2 +-\n@@ -1 +1 @@\n-old line\n+new line';
const readProof = proofExec(proofReply(proofPart('exit 0 node --test'), proofPart(SCROLL_DIFF)));
const NO_STOP = 'no such stop';
const PASSED_ON = 'passed on';
const framesIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'role') === 'region');
const frameOf = (tree, name) => framesIn(tree).find((node) => labelOf(node) === name);
const textIn = (frame) => [...walk(frame)].map(([node]) => node).find((node) => called(node, 'track_scroll').length > 0);
const markerAt = (area) => {
  const marker = markerOf(area);
  return marker ? { x: lastCall(marker, 'left'), y: lastCall(marker, 'top') } : 'no marker';
};
// Places the text of `frame` as if it had been scrolled to `at`, the part on screen and the whole text of a fixed size.
const scrolledTo = (frame, at) => Object.assign(scrollOf(textIn(frame)), { at, view: { width: 300, height: 200 }, content: { width: 1000, height: 1500 } });
// A key press as the host delivers it with the keyboard on `target` of `tree`: to it, then to each element above it, until
// a handler stops it.
const keyFrom = (host, tree, target, key, modifiers = {}) => host.task((cx) => {
  const parents = new Map(walk(tree));
  const stopped = host.stopped;
  for (let node = target; node && host.stopped === stopped; node = parents.get(node)) {
    node.keyDown?.({ key, keystroke: key, key_char: key, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...modifiers } }, cx);
  }
});
// What `key` did with the keyboard on the frame `name`, or, where `inside` gives one, on that element of its text: where
// the marker is drawn, each request as whether the text's own handle took it for its marker, and the stops; or that it
// passed on, with nothing moved.
async function pressText(host, name, key, modifiers = {}, inside = (_area) => null) {
  const tree = host.render();
  const frame = frameOf(tree, name);
  if (!frame) return NO_STOP;
  const from = inside(textIn(frame)) ?? frame;
  (from === frame ? lastCall(frame, 'track_focus') : host.cx.focus_handle()).focus();
  const before = markerAt(textIn(frame));
  clearRequests(host);
  const [stopped, notified] = [host.stopped, host.notified];
  await keyFrom(host, tree, from, key, modifiers);
  const area = textIn(frameOf(host.render(), name));
  const at = markerAt(area);
  const asked = host.scrolls.flatMap((scroll) => scroll.requests.map((index) => (scroll === scrollOf(area) && area.kids[index] === markerOf(area) ? 'its marker' : `child ${index}`)));
  if (host.stopped === stopped && asked.length === 0 && JSON.stringify(at) === JSON.stringify(before)) return PASSED_ON;
  return { at, asked, stops: host.stopped - stopped, redrawn: host.notified > notified };
}
// The Decisions view of two merges, the first shown on `tab`, or on Screenshots.
async function textScene(tab, props = DECISIONS) {
  const cards = [5, 6].map((card) => ({ ...proofMerge(card, shownProof), title: `Card number ${card}` }));
  const host = await openedDecisions(panelCache(cards), readProof, {}, props);
  await selectCard(host, cards[0].key);
  if (tab) await pressTab(host, cards[0].key, tab);
  return { host, cards };
}

// new behaviour (card #414, claim N6, 6.1)
test('a long text is a named Tab stop that its keys scroll', async () => {
  const places = { 'in the middle': { x: 330, y: 610 }, 'near the start': { x: 25, y: 35 }, 'near the end': { x: 680, y: 1285 } };
  // Where each key places the marker from each of those places: forward at the last pixel the view should reach.
  const both = {
    pagedown: [[330, 989], [25, 414], [680, 1499]],
    pageup: [[330, 430], [25, 0], [680, 1105]],
    down: [[330, 849], [25, 274], [680, 1499]],
    up: [[330, 570], [25, 0], [680, 1245]],
    end: [[330, 1499], [25, 1499], [680, 1499]],
    home: [[330, 0], [25, 0], [680, 0]],
  };
  const across = { right: [[669, 610], [364, 35], [999, 1285]], left: [[290, 610], [0, 35], [640, 1285]] };
  const [found, wanted] = [{}, {}];
  for (const [name, tab] of SCROLL_TEXTS) {
    const { host } = await textScene(tab);
    // The kit's own sizes are in the panel's units at every zoom.
    host.settingsValue = { zoom: 1.3 };
    for (const [index, [place, at]] of Object.entries(places).entries()) {
      for (const [key, ends] of Object.entries({ ...both, ...across })) {
        const why = `${name}, ${key} ${place}`;
        const frame = frameOf(host.render(), name);
        if (frame) scrolledTo(frame, at);
        found[why] = await pressText(host, name, key);
        const [x, y] = ends[index];
        wanted[why] = key in across && name !== 'Diff' ? PASSED_ON : { at: { x, y }, asked: ['its marker'], stops: 1, redrawn: true };
      }
    }
  }
  assert.deepEqual(found, wanted);
});

// new behaviour (card #414, claim N6, 6.2)
test('keys an area does not take go on', async () => {
  const taken = ['pagedown', 'pageup', 'down', 'up', 'end', 'home', 'right', 'left'];
  const [found, wanted] = [{}, {}];
  const passes = async (why, press) => { found[why] = await press; wanted[why] = PASSED_ON; };
  for (const [name, tab] of SCROLL_TEXTS) {
    const { host, cards } = await textScene(tab, { view: 'decisions', overlay: 'overlay-1' });
    const middle = () => {
      const frame = frameOf(host.render(), name);
      if (frame) scrolledTo(frame, { x: 330, y: 610 });
    };
    middle();
    for (const key of taken) {
      for (const modifier of ['control', 'alt', 'platform', 'shift']) await passes(`${name}, ${modifier} and ${key}`, pressText(host, name, key, { [modifier]: true }));
      await passes(`${name}, ${key} with the keyboard on something inside it`, pressText(host, name, key, {}, (area) => area.kids[0]));
    }
    for (const key of ['c', 'tab', 'enter', 'space']) await passes(`${name}, ${key}`, pressText(host, name, key));

    // j, k and Escape reach the view, which selects a card and takes the keyboard, and closes.
    const goesOn = async (key) => {
      const tree = host.render();
      const frame = frameOf(tree, name);
      if (!frame) return NO_STOP;
      lastCall(frame, 'track_focus').focus();
      await keyFrom(host, tree, frame, key);
      const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
      return { shown: selectedTitle(host.render(), cards.map(({ title }) => title)), view: trackedFocused(root), closed: [...host.closedOverlays] };
    };
    /** @type {[string, number, number, boolean, string[]][]} */
    const goes = [['j', 0, 1, true, []], ['k', 1, 0, true, []], ['escape', 0, 0, false, ['overlay-1']]];
    for (const [key, from, to, view, closed] of goes) {
      await selectCard(host, cards[from].key);
      if (tab) await pressTab(host, cards[from].key, tab);
      found[`${name}, ${key}`] = await goesOn(key);
      wanted[`${name}, ${key}`] = { shown: cards[to].title, view, closed };
    }
  }

  // The keyboard on a control inside: a pull request link in the card's text, and Try again in the Test log.
  const key = jobMarker().key;
  const held = await openedAt(markerCache(), key, unreadProof);
  await pressTab(held, key, 'Test log');
  for (const name of ['Card text', 'Test log']) {
    const frame = frameOf(held.render(), name);
    if (frame) scrolledTo(frame, { x: 330, y: 610 });
    for (const pressed of taken) await passes(`${name}, ${pressed} on a control inside it`, pressText(held, name, pressed, {}, (area) => focusablesIn(area)[0] ?? assert.fail(`${name} holds a control`)));
  }
  assert.deepEqual(found, wanted);
});

// new behaviour (card #414, claim N6, 6.3)
test('an area that shows another thing starts at its top', async () => {
  const [start, end] = [{ x: 0, y: 0 }, { x: 330, y: 1499 }];
  const [top, kept] = [{ first: start, last: start, asked: [0] }, { first: end, last: end, asked: [] }];
  const newer = { ...NEWER_VERSION, version: versionOf(99) };
  const question = jobMarker();
  const pictured = (fields) => markedMerge({ visual: undefined, ...shownProof, ...fields });
  const readOf = (cache) => async (host) => { host.setCache(cache); await host.panel.load(); };
  const [found, wanted] = [{}, {}];
  // Scrolls the text `name` to its end, does `leave`, then gives where the marker is in the first and the last of three
  // draws after `act`, and what the text asked for by then.
  const row = async (why, host, name, want, act, leave = async (/** @type {PanelHost} */ _host) => {}) => {
    wanted[why] = want;
    const frame = frameOf(host.render(), name);
    if (!frame) {
      found[why] = NO_STOP;
      return;
    }
    scrolledTo(frame, { x: 330, y: 610 });
    await pressText(host, name, 'end');
    assert.deepEqual(markerAt(textIn(frameOf(host.render(), name))), end, `${why}: the marker is at the end first`);
    await leave(host);
    host.render();
    clearRequests(host);
    await act(host);
    const first = markerAt(textIn(frameOf(host.render(), name)));
    host.render();
    const area = textIn(frameOf(host.render(), name));
    found[why] = { first, last: markerAt(area), asked: [...scrollOf(area).requests] };
  };

  for (const [name, tab] of SCROLL_TEXTS) {
    const again = (index) => async (host) => { if (tab) await pressTab(host, keyOf([5, 6][index]), tab); };
    const { host, cards } = await textScene(tab);
    await row(`${name}, a redraw`, host, name, kept, async () => {});
    await row(`${name}, a read that keeps the card`, host, name, kept, () => reload(host, cards));
    if (tab) {
      await row(`${name}, Screenshots and back`, host, name, top, again(0), () => pressTab(host, cards[0].key, 'Screenshots (3)'));
      await row(`${name}, the other text tab and back`, host, name, top, again(0), () => pressTab(host, cards[0].key, tab === 'Diff' ? 'Test log' : 'Diff'));
      await row(`${name}, another card`, host, name, top, again(1), () => pressWith(host, 'j'));
    } else {
      await row(`${name}, another tab`, host, name, kept, () => pressTab(host, cards[0].key, 'Before & after'));
      await row(`${name}, another card`, host, name, top, () => pressWith(host, 'j'));
    }
    const { host: later, cards: old } = await textScene(tab);
    const read = readOf(panelCache([{ ...old[0], ...newer }, old[1]]));
    if (tab) await row(`${name}, a new version`, later, name, top, again(0), read);
    else await row(`${name}, a new version`, later, name, top, read);
  }
  // The text follows the card's own version where it has no proof, and its merge's where a question shows that merge.
  const retro = await selectedScene([retroItem()], keyOf(60));
  await row('Card text, a new version of a card with no proof', retro, 'Card text', top, readOf(panelCache([retroItem({ version: versionOf(99) })])));
  const asked = await openedAt(releaseCache([pictured(), question]), question.key);
  await row('Card text, a new version of the merge a question shows', asked, 'Card text', top, readOf(releaseCache([pictured(newer), question])));
  // existing behaviour (card #414, claim N7): Screenshots stands in no frame, so only what its handle is asked for is read.
  const { host: shots, cards: shown } = await textScene();
  const shotsScroll = () => scrollOf(nodeWithId(shots.render(), `fabraik-queue-proof-shots:${shown[0].key}:scroll`));
  /** @type {[string, object[], number[]][]} */
  const reads = [['a read that keeps the card', shown, []], ['a new version', [{ ...shown[0], ...newer }, shown[1]], [0]]];
  for (const [why, cards, asks] of reads) {
    shotsScroll().at = { x: 0, y: 610 };
    clearRequests(shots);
    await reload(shots, cards);
    shots.render();
    found[`Screenshots, ${why}`] = [...shotsScroll().requests];
    wanted[`Screenshots, ${why}`] = asks;
  }
  assert.deepEqual(found, wanted);
});

// new behaviour (card #414, claim N6, 6.4)
test('only what scrolls is such a stop', async () => {
  const namesIn = (host) => framesIn(host.render()).map(labelOf);
  const merge = proofMerge(5, shownProof);
  const unnamed = queueItem('merge', 5, { visual: undefined, ...shownProof });
  const refused = proofExec(proofReply(proofPart('exit 0 node --test'), { unread: 'this clone has no fetched main' }));
  const { host, cards: [{ key }] } = await textScene();
  const stops = { Screenshots: namesIn(host) };
  await pressTab(host, key, 'Before & after');
  stops['Before & after'] = namesIn(host);
  for (const tab of ['Test log', 'Diff']) {
    await pressTab(host, key, tab);
    stops[tab] = namesIn(host);
  }
  const reading = await selectedScene([merge], key, proofExec(() => new Promise(() => {})));
  // Not awaited: the read never ends.
  pressTab(reading, key, 'Diff');
  stops['a diff being read'] = namesIn(reading);
  for (const [why, item, exec] of /** @type {const} */ ([['a refused diff', merge, refused], ['a diff with no version', unnamed, readProof]])) {
    const scene = await selectedScene([item], key, exec);
    await pressTab(scene, key, 'Diff');
    stops[why] = namesIn(scene);
  }
  assert.deepEqual(stops, { Screenshots: ['Card text'], 'Before & after': ['Card text'], 'Test log': ['Card text', 'Test log'], Diff: ['Card text', 'Diff'],
    'a diff being read': ['Card text'], 'a refused diff': ['Card text'], 'a diff with no version': ['Card text'] });

  const [focuses, scrolls] = [new Set(), new Set()];
  for (const [name, tab] of SCROLL_TEXTS) {
    if (tab) await pressTab(host, key, tab);
    const frame = frameOf(host.render(), name);
    const area = textIn(frame);
    const marker = markerOf(area);
    const focus = lastCall(frame, 'track_focus');
    assert.ok(host.handles.includes(focus), `${name}: the frame tracks a focus handle of the panel`);
    focuses.add(focus);
    scrolls.add(scrollOf(area));
    assert.equal(lastCall(frame, 'tab_stop'), true, `${name}: it is a Tab stop`);
    assert.ok(called(frame, 'border_1').length > 0 || lastCall(frame, 'border') === 1, `${name}: its outline is 1 wide`);
    assert.equal(lastCall(frame, 'border_color'), 'canvas', `${name}: at rest the outline is the ground behind it`);
    assert.deepEqual(declared(frame), [['border_color', ['foreground']]], `${name}: with the keyboard it is foreground`);
    assert.notEqual(area, frame, `${name}: the frame stands around the text that scrolls`);
    assert.deepEqual([called(area, 'focus'), called(area, 'track_focus')], [[], []], `${name}: the text that scrolls has no outline or stop of its own`);
    assert.ok(marker, `${name}: the marker is the last child of the text`);
    assert.deepEqual([sideOf(marker, 'w'), sideOf(marker, 'h'), marker.kids], [1, 1, []], `${name}: it is 1 by 1 and draws nothing`);
    assert.equal(area.kids.filter((kid) => called(kid, 'absolute').length > 0).length, 1, `${name}: every other child keeps its place`);
  }
  assert.deepEqual([focuses.size, scrolls.size], [3, 3], 'each text has a focus handle and a scroll handle of its own');
  // The Diff's text stands 4 inside its frame.
  const frame = frameOf(host.render(), 'Diff');
  const parents = new Map(walk(frame));
  const inset = { px: 0, py: 0 };
  for (let node = textIn(frame); node; node = parents.get(node)) for (const side of ['px', 'py']) inset[side] += lastCall(node, side) ?? lastCall(node, 'p') ?? 0;
  assert.deepEqual(inset, { px: 4, py: 4 });
  // new behaviour (card #414, claim N7): the kit adds a scrolling area's own padding past the marker, so the 4 is the frame's.
  assert.deepEqual(textIn(frame).calls.map(([call]) => call).filter((call) => /^p[xytblr]?(_|$)/.test(call)), [], 'the text that scrolls has no padding of its own');
});

// The Inbox's stopped and parked jobs. `queue.mjs menus` decides what is stopped and prints each as an item; the items here are
// written by hand from card #562 and its plan's Rules, and what a card shows from the plan's Visual direction.
const WHY_UNKNOWN = 'The Coordinator could not tell why it stopped.';
const WHY_REPORT = 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit.';
const WHY_PARKED = 'It parked its card in Backlog and ended without merging.';
const NO_JOB_TAB = 'No open tab of this job was found';
const STOPPED_JOB_ID = 'fabraik-queue-stopped-job-';
const stoppedItem = (n, kind, card, project, summary) => ({ key: `stopped:t${n}`, terminal: `t${n}`, project, card, kind, summary });
const printedStopped = (items, problems = []) => ({ items: [], problems: [], stopped: { items, problems } });
// The terminal of a job the coordinator labelled `kind`, in the space `space-1` and finished with its turn.
const stoppedTerminal = (n, kind, card, fields = {}) => ({
  ...jobTerminal(`t${n}`, { 'fabraik.stopped': kind, 'fabraik.card': card, 'fabraik.space': 'space-1' }),
  report: { state: 'done', app: 'claude-code' }, ...fields,
});
const stoppedKeys = (tree) => buttonsIn(tree).filter((button) => button.elementId?.startsWith(STOPPED_JOB_ID))
  .map((button) => button.elementId.slice(STOPPED_JOB_ID.length));
const jobTabControl = (tree, key) => nodeWithId(tree, `${STOPPED_JOB_ID}${key}`);
const jobCoordinatorControl = (tree, key) => nodeWithId(tree, `fabraik-queue-stopped-coordinator-${key}`);
// A stopped job's card: the highest element around its job control, below the list, that holds no other card's control.
function stoppedCardOf(tree, key) {
  const parents = new Map(walk(tree));
  let node = jobTabControl(tree, key);
  assert.ok(node, `the card of ${key} is drawn`);
  const alone = (found) => found.elementId !== 'fabraik-queue-list'
    && [...walk(found)].filter(([part]) => /^fabraik-queue-(stopped-job|go|retro)-/.test(part.elementId ?? '')).length === 1;
  while (parents.get(node) && alone(parents.get(node))) node = parents.get(node);
  return node;
}
const menusReads = (host) => commandsRun(host).filter((command) => command === 'menus').length;
const terminalsGiven = (host) => JSON.parse(ran(host).filter(({ args }) => args[1] === 'menus').at(-1).args[2]);
// The inbox after the read that Herdr's terminals, spaces and panes, set once it has started, ask for.
/** @param {{ printed: () => unknown, agents?: object[], cache?: object | null, terminals?: object[], spaces?: object[], panes?: object[] }} options */
async function stoppedScene({ printed, agents = [], cache = panelCache([]), terminals = [], spaces = [], panes = [] }) {
  const host = await inboxScene({ agents, cache, printed });
  Object.assign(host, { terminalList: terminals, spaceList: spaces, paneList: panes });
  await host.task(() => host.render());
  return host;
}

// new behaviour (card #562, claim 2a): each stopped or parked job is a card of the Needs you list, counted, that takes no answer.
test('the Inbox draws each stopped or parked job as a card with its project, card, summary and two controls', async () => {
  const ask = waitingMenu(9, { card: '5', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const retro = retroItem({ title: 'Week 50 retro' });
  const titles = ['Ship the report', "Another project's card", 'Held by an unreadable board'];
  // Board b records no folder, so a job whose project was not read takes no title from it; board c cannot be read.
  const cache = { ...panelCache([retro]), boards: [boardOf('a', [boardCard(7, titles[0], 'In progress', 1)]),
    boardOf('b', [boardCard(9, titles[1], 'In progress', 1)], { folder: null }),
    boardOf('c', [boardCard(12, titles[2], 'In progress', 1)], { unreadable: 'its remote refused' })] };
  const items = [stoppedItem(1, 'unknown', '7', '/repos/a', `${WHY_UNKNOWN} Herdr shows it as idle.`),
    stoppedItem(2, 'report', '8', '/repos/a', `${WHY_REPORT} Herdr shows it as error.`),
    stoppedItem(3, 'parked', '12', '/repos/c', `${WHY_PARKED} Herdr shows it as done.`),
    stoppedItem(4, 'parked', '9', null, `${WHY_PARKED} Herdr reports no status for it.`)];
  // t2's session still reads working, as between a change and the read it starts; t3 and t4 have no listed session.
  const host = await stoppedScene({ cache, printed: () => ({ ...printedStopped(items), items: [ask] }),
    agents: [herdrAgent('t9', 'blocked', 9), herdrAgent('t1', 'done', 1), herdrAgent('t2', 'working', 2), herdrAgent('t8', 'working', 8)] });
  const tree = host.render();
  assert.deepEqual(stoppedKeys(tree), ['stopped:t1', 'stopped:t2', 'stopped:t3', 'stopped:t4'], 'each stopped job has a card');
  assert.ok(strings(tree).includes('6 need you'), `the four stopped jobs count beside the ask and the retro: ${strings(tree).join(' | ')}`);

  const cards = [['stopped:t1', 'Stopped', 'a #7', titles[0], 'a card 7'], ['stopped:t2', 'Stopped', 'a #8', null, 'a card 8'],
    ['stopped:t3', 'Parked', 'c #12', null, 'c card 12'], ['stopped:t4', 'Parked', 'Project not read #9', null, 'Project not read card 9']];
  for (const [at, [key, pill, head, title, spoken]] of cards.entries()) {
    const card = stoppedCardOf(tree, key);
    const lines = strings(card);
    assert.deepEqual(lines.filter((line) => line === 'Stopped' || line === 'Parked'), [pill], `${key}: its pill reads ${pill}: ${lines.join(' | ')}`);
    assert.ok(lines.includes(head), `${key}: it names ${head}: ${lines.join(' | ')}`);
    assert.ok(lines.includes(items[at].summary), `${key}: it says why it stopped: ${lines.join(' | ')}`);
    assert.deepEqual(lines.filter((line) => titles.includes(line) || line === 'Card title not read'), title === null ? [] : [title],
      `${key}: it draws a title only where the saved queue holds it`);
    assert.deepEqual(buttonsIn(card).map(controlName).map((name) => name.replace(/ for .*/, '')).sort(), ['Open Coordinator', 'Open job tab'],
      `${key}: its two controls, and no answer or Dismiss`);
    assert.deepEqual(nodesOf(card, 'input'), [], `${key}: and no answer box`);
    assert.deepEqual([labelOf(jobTabControl(card, key)), labelOf(jobCoordinatorControl(card, key))],
      [`Open job tab for ${spoken}`, `Open Coordinator for ${spoken}`], `${key}: each control names its job`);
  }

  const order = [...walk(tree)].map(([node]) => node);
  const places = [nodeWithId(tree, 'fabraik-queue-go-t9'), ...items.map(({ key }) => jobTabControl(tree, key)),
    nodeWithId(tree, `fabraik-queue-retro-${retro.key}`)].map((node) => order.indexOf(node));
  assert.ok(places[0] >= 0 && places.every((place, at) => at === 0 || place > places[at - 1]),
    `the stopped jobs stand after the session that needs an answer and before the retro: ${places.join(' ')}`);
  assert.deepEqual(host.agentOrders.at(-1), ['t9', 't1', 't2', 't8'],
    "Herdr's agent order is Needs you, the listed stopped jobs, then Running, each once");

  // What the queue is given: a labelled job's terminal carries its status, three labels and project; every other stays as it was.
  const labels = (stopped, card) => ({ 'fabraik.role': 'job', 'fabraik.card': card, 'fabraik.stopped': stopped });
  const given = await stoppedScene({ printed: () => printedStopped([items[0]]),
    spaces: [herdrSpace('space-1', '/repos/a', []), { ...herdrSpace('space-2', '/repos/b', []), machine: 'machine-b' }],
    terminals: [stoppedTerminal(1, 'report', '7'),
      jobTerminal('t2'),
      { ...stoppedTerminal(3, 'parked', '9'), labels: { ...stoppedTerminal(3, 'parked', '9').labels, 'fabraik.space': 'space-2' }, report: null },
      stoppedTerminal(4, 'report', '4', { labels: { 'fabraik.role': 'lead', 'fabraik.stopped': 'report' } }),
      stoppedTerminal(5, 'report', '5', { labels: undefined }),
      stoppedTerminal(6, '', '6'),
      stoppedTerminal(7, 'unknown', '10', { report: { state: 'idle', app: 'codex' }, pid: 100, foreground: { pid: 101, name: 'codex' }, created_ms: 5 })] });
  const unchanged = (address, state) => ({ address, report: { state } });
  assert.deepEqual(terminalsGiven(given), [
    { ...unchanged('t1', 'done'), state: 'live', labels: labels('report', '7'), project: '/repos/a' },
    unchanged('t2', 'working'),
    { address: 't3', report: null, state: 'live', labels: labels('parked', '9'), project: null },
    unchanged('t4', 'done'),
    unchanged('t5', 'done'),
    unchanged('t6', 'done'),
    { address: 't7', report: { state: 'idle', app: 'codex' }, pid: 100, foreground: { pid: 101 }, created_ms: 5, state: 'live',
      labels: labels('unknown', '10'), project: '/repos/a' },
  ]);
  const alone = strings(given.render());
  assert.ok(alone.includes('1 need you') && !alone.some((line) => line.includes('needs you.')),
    `a stopped job alone is counted, and nothing says nobody needs you: ${alone.join(' | ')}`);
});

// new behaviour (card #562, claim 2b): the card's two controls go where the job and its Coordinator are.
test("a stopped job's card opens its job tab and its Coordinator, and says why a control is off", async () => {
  const items = ['7', '8', '10'].map((card, at) => stoppedItem(at + 1, 'report', card, '/clones/a', `${WHY_REPORT} Herdr shows it as done.`));
  // The project's one space, which its board records as its clone's folder, holds the Coordinator's tab and the jobs'.
  const space = (...tabs) => herdrSpace('space-1', '/clones/a', tabs);
  const cache = { ...panelCache([]), boards: [boardOf('a', [], { folder: '/clones/a', moves: true, places: true })] };
  const { tab: _tab, ...tabless } = herdrAgent('t3', 'done', 3);
  const host = await stoppedScene({ cache, printed: () => printedStopped(items), agents: [herdrAgent('t1', 'done', 1), tabless],
    terminals: [stoppedTerminal(1, 'report', '7'), stoppedTerminal(2, 'report', '8'), stoppedTerminal(3, 'report', '10')],
    spaces: [space(herdrTab('tab-c', 'Coordinator'), herdrTab('tab-1', 'job 1'))], panes: [herdrPane('pc', 'tab-c', 'working')] });
  let tree = host.render();
  assert.deepEqual(stoppedKeys(tree), ['stopped:t1', 'stopped:t2', 'stopped:t3'], 'each stopped job has a card');
  const jobTab = jobTabControl(tree, 'stopped:t1');
  assert.deepEqual([isDisabled(jobTab), isDisabled(jobCoordinatorControl(tree, 'stopped:t1'))], [false, false], 'both controls are on');
  assert.ok(!strings(stoppedCardOf(tree, 'stopped:t1')).includes(NO_JOB_TAB), 'and no reason is drawn under them');

  const toJob = (n) => [['space.select', { id: `space-${n}` }], ['tab.select', { id: `tab-${n}` }], ['pane.focus', { terminal: 't1' }]];
  const toCoordinator = [['space.select', { id: 'space-1' }], ['tab.select', { id: 'tab-c' }], ['pane.focus', { terminal: 'term-pc' }]];
  await host.click(jobTab);
  assert.deepEqual(host.runs, toJob(1), "Open job tab selects the job's space, tab and pane");
  await host.click(jobCoordinatorControl(tree, 'stopped:t1'));
  assert.deepEqual(host.runs, [...toJob(1), ...toCoordinator], "Open Coordinator selects the running Coordinator's pane");
  assert.deepEqual(host.closedOverlays, [], 'the panel closes no overlay');

  for (const key of ['stopped:t2', 'stopped:t3']) {
    const off = jobTabControl(tree, key);
    assert.equal(isDisabled(off), true, `${key}: with no readable session of the job the control is off`);
    assert.ok(strings(stoppedCardOf(tree, key)).includes(NO_JOB_TAB), `${key}: and its card says why`);
    await host.click(off);
  }
  assert.equal(host.runs.length, 6, 'a control that is off runs nothing');

  // The press finds the job's session again, since it may have moved or gone since the drawing.
  host.agentList = [herdrAgent('t1', 'done', 3)];
  await host.click(jobTab);
  assert.deepEqual(host.runs.slice(6), toJob(3), 'the press goes where the session now is');
  host.agentList = [];
  const notified = host.notified;
  await host.click(jobTab);
  assert.equal(host.runs.length, 9, 'a session gone since the drawing is not gone to');
  assert.ok(host.notified > notified, 'and the panel asks to be drawn again');

  host.paneList = [];
  tree = host.render();
  const unread = jobCoordinatorControl(tree, 'stopped:t1');
  assert.equal(isDisabled(unread), true, 'with no pane in the Coordinator tab the control is off');
  assert.ok(strings(stoppedCardOf(tree, 'stopped:t1')).includes('Coordinator state unread: its Coordinator pane is ambiguous'), 'and its card says why');
  await host.click(unread);
  assert.equal(host.runs.length, 9, 'and runs nothing');

  const opens = (scene) => ran(scene).filter(({ args }) => args[1] === 'open-coordinator');
  host.spaceList = [space(herdrTab('tab-1', 'job 1'))];
  await host.click(jobCoordinatorControl(host.render(), 'stopped:t1'));
  assert.deepEqual(opens(host), [queueCall('open-coordinator', '/repos/a')], "with no Coordinator running it opens the board's repository");
  assert.ok(strings(stoppedCardOf(host.render(), 'stopped:t1')).includes("Requested this project's Coordinator."), 'and the card says what the press did');

  // Where no one board is the job's project, or the saved queue was not read, there is no Coordinator to open.
  const lost = [stoppedItem(4, 'parked', '4', '/repos/gone', `${WHY_PARKED} Herdr shows it as done.`),
    stoppedItem(5, 'parked', '5', null, `${WHY_PARKED} Herdr shows it as done.`),
    stoppedItem(6, 'parked', '6', '/repos/dup', `${WHY_PARKED} Herdr shows it as done.`)];
  const doubled = { ...panelCache([]), boards: [boardOf('dup', []), boardOf('other', [], { folder: '/repos/dup' })] };
  for (const [why, saved] of /** @type {[string, object | null][]} */ ([['no such board', doubled], ['no saved queue', null]])) {
    const scene = await stoppedScene({ cache: saved, printed: () => printedStopped(lost) });
    const drawn = scene.render();
    assert.deepEqual(stoppedKeys(drawn), ['stopped:t4', 'stopped:t5', 'stopped:t6'], `${why}: the cards are drawn`);
    for (const [key, spoken] of [['stopped:t4', 'gone card 4'], ['stopped:t5', 'Project not read card 5'], ['stopped:t6', 'dup card 6']]) {
      const control = jobCoordinatorControl(drawn, key);
      assert.deepEqual([nameOf(control), labelOf(control), isDisabled(control)], ['Open Coordinator', `Open Coordinator for ${spoken}`, true],
        `${why}, ${key}: the Coordinator control is off`);
      assert.ok(strings(stoppedCardOf(drawn, key)).includes('No board read for this project'), `${why}, ${key}: and its card says why`);
      await scene.click(control);
    }
    assert.deepEqual([opens(scene), scene.runs], [[], []], `${why}: nothing runs`);
  }
});

// new behaviour (card #562, claim 2c): the panel reads again when a stopped job changes, and only then.
test("a stopped job's card leaves the Inbox at the read its cleared label, resumed work or retired terminal starts", async () => {
  const item = (n, kind, card, why, project = '/repos/a') => stoppedItem(n, kind, card, project, `${why} Herdr shows it as done.`);
  const first = item(1, 'unknown', '7', WHY_UNKNOWN);
  const second = item(2, 'report', '8', WHY_REPORT);
  const third = item(3, 'parked', '12', WHY_PARKED);
  let items = [first, second, third];
  let terminals = [stoppedTerminal(1, 'unknown', '7'), stoppedTerminal(2, 'report', '8'), stoppedTerminal(3, 'parked', '12'), jobTerminal('t8')];
  const host = await stoppedScene({ printed: () => printedStopped(items), terminals, spaces: [herdrSpace('space-1', '/repos/a', [])],
    agents: [herdrAgent('t1', 'done', 1), herdrAgent('t2', 'done', 2), herdrAgent('t3', 'done', 3), herdrAgent('t8', 'working', 8), herdrAgent('t9', 'blocked', 9)] });
  assert.deepEqual(stoppedKeys(host.render()), ['stopped:t1', 'stopped:t2', 'stopped:t3'], 'each stopped job has a card');
  assert.equal(menusReads(host), 2, 'the labelled terminals Herdr now lists start one read');

  // Draws twice, so that a read the first drawing starts has landed and an unchanged one has had its chance to start another.
  const step = async (why, change, keys, reads) => {
    change();
    host.terminalList = terminals;
    await host.task(() => host.render());
    await host.task(() => host.render());
    const tree = host.render();
    assert.deepEqual({ why, reads: menusReads(host), keys: stoppedKeys(tree) }, { why, reads, keys });
    assert.ok(nodeWithId(tree, 'fabraik-queue-go-t8') && nodeWithId(tree, 'fabraik-queue-go-t9'), `${why}: the running and blocked cards stay`);
    return tree;
  };
  const relabel = (n, fields) => { terminals = terminals.map((terminal) => (terminal.address === `t${n}` ? fields(terminal) : terminal)); };

  await step('a reordered list and another status of a job that is not stopped', () => {
    relabel(8, (terminal) => ({ ...terminal, report: { state: 'idle', app: 'claude-code' } }));
    terminals = [...terminals].reverse();
  }, ['stopped:t1', 'stopped:t2', 'stopped:t3'], 2);
  const reclassified = await step('a label changed to another stopped kind', () => {
    relabel(1, (terminal) => ({ ...terminal, labels: { ...terminal.labels, 'fabraik.stopped': 'parked' } }));
    items = [item(1, 'parked', '7', WHY_PARKED), second, third];
  }, ['stopped:t1', 'stopped:t2', 'stopped:t3'], 3);
  assert.ok(strings(stoppedCardOf(reclassified, 'stopped:t1')).includes('Parked'), 'the card takes the new kind');
  await step('a cleared label', () => {
    relabel(1, (terminal) => ({ ...terminal, labels: { ...terminal.labels, 'fabraik.stopped': '' } }));
    items = [second, third];
  }, ['stopped:t2', 'stopped:t3'], 4);
  // The label stays on the resumed job's terminal: only its status says it works again.
  const resumed = await step('resumed work', () => {
    relabel(2, (terminal) => ({ ...terminal, report: { state: 'working', app: 'claude-code' } }));
    host.agentList = host.agentList.map((agent) => (agent.address === 't2' ? { ...agent, status: 'working' } : agent));
    items = [third];
  }, ['stopped:t3'], 5);
  assert.ok(nodeWithId(resumed, 'fabraik-queue-go-t2'), 'the resumed job is a Running line');
  const moved = await step('a project read as another folder', () => {
    host.spaceList = [herdrSpace('space-1', '/repos/b', [])];
    items = [item(3, 'parked', '12', WHY_PARKED, '/repos/b')];
  }, ['stopped:t3'], 6);
  assert.ok(flatText(stoppedCardOf(moved, 'stopped:t3')).includes('b #12'), 'the card names the new project');
  const retired = await step('a retired terminal', () => {
    relabel(3, (terminal) => ({ ...terminal, state: 'exited' }));
    items = [];
  }, [], 7);
  assert.ok(strings(retired).includes('1 need you'), `only the blocked session is counted: ${strings(retired).join(' | ')}`);
});

// What the Inbox draws of its hero, of any claim about who needs the owner and of why the menus were not read.
const inboxSaid = (host) => {
  const tree = Object.assign(host, GRAPHITE_SCENE).render();
  const lines = strings(tree);
  return { hero: lines.includes('Inbox'), claims: lines.filter((line) => line.includes('needs you')),
    unread: lines.filter((line) => line.startsWith('Waiting menus unread: ')),
    dot: [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'size') === 7).map((node) => lastCall(node, 'bg')).join() };
};

// new behaviour (card #562, claim 2d): a stopped list that was not read is never an empty one.
test('ANTI-REGRESSION: the Inbox never says nobody needs you while the stopped jobs cannot be read', async () => {
  const mockup = MOCKUP.graphite;
  const agents = [herdrAgent('t8', 'working', 8)];
  const unsure = { hero: true, claims: [], unread: [], dot: mockup.idle };

  const problem = 'Stopped job at t1: its stopped label cannot be read';
  const host = await inboxScene({ agents, printed: () => ({ ...printedStopped([], [problem]), problems: ['A menu could not be read'] }) });
  let lines = strings(host.render());
  assert.ok(lines.includes(problem), `the stopped problem is a line: ${lines.join(' | ')}`);
  assert.ok(lines.indexOf('A menu could not be read') >= 0 && lines.indexOf('A menu could not be read') < lines.indexOf(problem), "after the menus' own");
  assert.deepEqual(inboxSaid(host), unsure);
  assert.deepEqual(inboxSaid(await inboxScene({ agents, printed: () => printedStopped([]) })),
    { hero: true, claims: ['Nobody needs you. 1 running.'], unread: [], dot: mockup.done }, 'a stopped list read as empty does say so');

  const unlisted = 'Stopped jobs: Herdr\'s terminal list could not be read, so a stopped or parked job may be missing';
  let unreadable;
  unreadable = await inboxScene({ agents, printed: () => printedStopped([], unreadable?.terminalList instanceof Error ? [unlisted] : []) });
  unreadable.terminalList = new Error('no terminals');
  await unreadable.task(() => unreadable.render());
  await unreadable.task(() => unreadable.render());
  assert.equal(menusReads(unreadable), 2, 'a terminal list that stops being readable starts one read, and no more');
  assert.deepEqual(terminalsGiven(unreadable), { unread: 'no terminals' });
  lines = strings(unreadable.render());
  assert.ok(lines.includes(unlisted), `its problem is a line: ${lines.join(' | ')}`);
  assert.deepEqual(inboxSaid(unreadable), unsure);

  const good = stoppedItem(1, 'parked', '7', '/repos/a', `${WHY_PARKED} Herdr shows it as done.`);
  const without = (field) => Object.fromEntries(Object.entries(good).filter(([name]) => name !== field));
  const listing = (stopped) => ({ items: [], problems: [], stopped });
  const holding = (item) => listing({ items: [item], problems: [] });
  const malformed = [
    // As text, since the fixture gives a document that names no stopped jobs an empty list of them.
    ['no stopped list', JSON.stringify({ items: [], problems: [] })],
    ['a null one', listing(null)],
    ['items that are no list', listing({ items: 'none', problems: [] })],
    ['no problems list', listing({ items: [] })],
    ['a problem that is no text', listing({ items: [], problems: [7] })],
    ['a null item', holding(null)],
    ['an item with no key', holding(without('key'))],
    ['a terminal that is no text', holding({ ...good, terminal: 1 })],
    ['a card that is no text', holding({ ...good, card: 7 })],
    ['an item with no summary', holding(without('summary'))],
    ['a kind the Coordinator handles', holding({ ...good, kind: 'limit' })],
    ['a project that is neither text nor null', holding({ ...good, project: 7 })],
    ['an item with no project', holding(without('project'))],
  ];
  const observed = [];
  for (const [why, printed] of malformed) observed.push({ why, ...inboxSaid(await inboxScene({ agents, printed: () => printed })) });
  const refused = ['Waiting menus unread: the queue printed no list of waiting menus'];
  assert.deepEqual(observed, malformed.map(([why]) => ({ why, ...unsure, unread: refused })));
  assert.deepEqual(inboxSaid(await inboxScene({ agents, execResult: { code: 1, stdout: '', stderr: 'no home\n' } })),
    { ...unsure, unread: ['Waiting menus unread: no home'] }, 'a failed run leaves the stopped jobs unread too');
});

// new behaviour (card #562, review repair r1 B): a blocked session with no ask whose job is stopped is one card, the stopped one.
test('a stopped job that reads blocked with no ask has only its stopped card', async () => {
  const items = [stoppedItem(1, 'report', '7', '/repos/a', `${WHY_REPORT} Herdr shows it as blocked.`)];
  // t2's job is not stopped, so its blocked session keeps the generic card.
  const host = await stoppedScene({ printed: () => printedStopped(items), agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2)],
    terminals: [stoppedTerminal(1, 'report', '7', { report: { state: 'blocked', app: 'claude-code' } }), jobTerminal('t2')],
    spaces: [herdrSpace('space-1', '/repos/a', [])] });
  const tree = host.render();
  assert.deepEqual(stoppedKeys(tree), ['stopped:t1'], 'the stopped job has its card');
  assert.ok(nodeWithId(tree, 'fabraik-queue-go-t2'), 'the other blocked session has its Blocked card');
  assert.ok(!nodeWithId(tree, 'fabraik-queue-go-t1'), "the stopped job's session has no Blocked card beside its stopped one");
  assert.ok(strings(tree).includes('2 need you'), `each is counted once: ${strings(tree).join(' | ')}`);
});

// new behaviour (card #562, review repair r2 I): a stopped job whose answer was not delivered keeps its stopped card and
// its undelivered card, which holds the owner's words and Dismiss, and the header counts the job once. The delivered
// scene is the control: it draws the stopped card alone.
test('ANTI-REGRESSION: a stopped job whose answer was not delivered keeps both cards and counts once', async () => {
  const items = [stoppedItem(1, 'report', '7', '/repos/a', `${WHY_REPORT} Herdr shows it as blocked.`)];
  // t2's job is not stopped and has no ask, so it is the second of the two that need the owner.
  const scene = (ask) => stoppedScene({ printed: () => ({ ...printedStopped(items), items: [ask] }),
    agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2)],
    terminals: [stoppedTerminal(1, 'report', '7', { report: { state: 'blocked', app: 'claude-code' } }), jobTerminal('t2')],
    spaces: [herdrSpace('space-1', '/repos/a', [])] });

  const delivered = (await scene(waitingMenu(1, { card: '7', answerable: false, delivery: 'delivered', handledAt: 1 }))).render();
  assert.deepEqual(stoppedKeys(delivered), ['stopped:t1'], 'delivered: the stopped job has its card');
  assert.ok(!nodeWithId(delivered, 'fabraik-queue-go-t1'), 'delivered: and no other card in Needs you');
  assert.ok(strings(delivered).includes('2 need you'), `delivered: each is counted once: ${strings(delivered).join(' | ')}`);

  const ask = waitingMenu(1, { card: '7', answerable: false, delivery: 'undelivered', cause: 'the job did not read it', words: 'yes please' });
  const tree = (await scene(ask)).render();
  assert.deepEqual(stoppedKeys(tree), ['stopped:t1'], 'undelivered: the stopped job has its card');
  assert.ok(nodeWithId(tree, 'fabraik-queue-go-t1'), 'undelivered: and its undelivered card beside it');
  assert.ok(buttonOf(tree, ask.key, 'Dismiss'), 'undelivered: with its Dismiss control');
  assert.ok(strings(tree).includes('2 need you'), `undelivered: the stopped job is counted once: ${strings(tree).join(' | ')}`);
});

// new behaviour (card #562, review repair r1 C): a job whose agent has ended is still reached through the one pane on this
// computer that holds its terminal.
test("Open job tab goes to a stopped job's open pane where its agent has ended", async () => {
  const items = ['7', '8', '10'].map((card, at) => stoppedItem(at + 1, 'report', card, '/repos/a', `${WHY_REPORT} Herdr shows it as done.`));
  const paneHolding = (terminal, pane, tab) => ({ ...herdrPane(pane, tab, 'idle'), terminal });
  // Herdr lists no agent: t1's pane is in this computer's space, t2 has no pane and t3's is in another machine's space.
  const host = await stoppedScene({ printed: () => printedStopped(items),
    terminals: [stoppedTerminal(1, 'report', '7'), stoppedTerminal(2, 'report', '8'), stoppedTerminal(3, 'report', '10')],
    spaces: [herdrSpace('space-1', '/repos/a', [herdrTab('tab-1', 'job 1')]),
      { ...herdrSpace('space-2', '/repos/a', [herdrTab('tab-3', 'job 3')]), machine: 'machine-b' }],
    panes: [paneHolding('t1', 'p1', 'tab-1'), paneHolding('t3', 'p3', 'tab-3')] });
  const tree = host.render();
  assert.deepEqual(stoppedKeys(tree), ['stopped:t1', 'stopped:t2', 'stopped:t3'], 'each stopped job has a card');
  const jobTab = jobTabControl(tree, 'stopped:t1');
  assert.equal(isDisabled(jobTab), false, "the control is on where one local pane holds the job's terminal");
  assert.ok(!strings(stoppedCardOf(tree, 'stopped:t1')).includes(NO_JOB_TAB), 'and no reason is drawn under it');
  await host.click(jobTab);
  const toPane = [['space.select', { id: 'space-1' }], ['tab.select', { id: 'tab-1' }], ['pane.focus', { terminal: 't1' }]];
  assert.deepEqual(host.runs, toPane, "Open job tab selects the pane's space, tab and terminal");

  for (const [key, why] of [['stopped:t2', 'no pane holds the terminal'], ['stopped:t3', "only another machine's pane holds it"]]) {
    const off = jobTabControl(tree, key);
    assert.equal(isDisabled(off), true, `${why}: the control is off`);
    assert.ok(strings(stoppedCardOf(tree, key)).includes(NO_JOB_TAB), `${why}: and its card says why`);
    await host.click(off);
  }
  assert.deepEqual(host.runs, toPane, 'a control that is off runs nothing');
});

// new behaviour (card #562, review repair r1 D): a read of the stopped jobs that has not landed is never an empty one.
test('ANTI-REGRESSION: the Inbox never says nobody needs you while a read of the stopped jobs is pending', async () => {
  const mockup = MOCKUP.graphite;
  // Each `menus` run is held until the test lands it, with nothing waiting.
  const landings = [];
  const empty = menusPrint(() => printedStopped([]));
  const host = await loadPanel((program, args) => (args[1] === 'menus'
    ? new Promise((resolve) => { landings.push(() => resolve(empty(program, args))); }) : OK), {}, { lifecycle: true });
  host.agentList = [herdrAgent('t8', 'working', 8)];
  host.setCache(panelCache([]));
  const started = host.started();
  await nextTurn();

  const first = inboxSaid(host);
  assert.equal(landings.length, 1, 'the first read is pending');
  landings[0]();
  await started;
  const landed = inboxSaid(host);

  host.terminalList = [stoppedTerminal(1, 'report', '7')];
  host.render();
  await nextTurn();
  const later = inboxSaid(host);
  assert.equal(landings.length, 2, 'the newly labelled job starts a later read, which is pending');
  landings[1]();
  await nextTurn();
  const relanded = inboxSaid(host);

  const unsure = { hero: true, claims: [], unread: [], dot: mockup.idle };
  const nobody = { hero: true, claims: ['Nobody needs you. 1 running.'], unread: [], dot: mockup.done };
  assert.deepEqual({ first, landed, later, relanded }, { first: unsure, landed: nobody, later: unsure, relanded: nobody });
});

// --- Asks of worker machines (card #578) ---
//
// `queue.mjs menus` names the workers, `remote-menus` prints what each one's jobs ask, `remote-wait` ends when one may have
// changed and `remote-answer` relays one answer and prints a word. The replies are written by hand in the shapes those commands
// print, and every drawn word, argument list and delay is the approved plan's.

const NOBODY = 'Nobody needs you. 0 running.';
const SENT = 'Sent; waiting for the job to take it';
const RETRY_MS = 60_000;
const WORKERS_UNREAD = 'Worker machines: the lead file could not be read, so their questions were not read';
const MACBOOK_UNREACHED = 'macbook cannot be reached, so its questions were not read.';
const MACBOOK_UNREAD = 'Some questions on macbook could not be read. Check its tabs.';

// Ask number `n` of terminal `t<n>` on a worker, a question unless `fields` say otherwise, and the key its card has.
const remoteAsk = (n, card, fields) => ({ terminal: `t${n}`, askId: menuAskId(n), card, kind: 'question', toolName: 'AskUserQuestion',
  askedAt: Date.parse(localTime(12, 9, 5)), answerable: true, digest: String(n).repeat(64), generation: '4107:1798416000007', ...fields });
const remoteKey = (machine, n) => `menu:${machine}/t${n}/${menuAskId(n)}`;
const portQuestion = (question) => ({ questions: [{ question, header: 'Port', multiSelect: false, options: [{ label: '8080' }, { label: '9090' }] }] });
const permissionFor = (input, whole = true) => ({ kind: 'permission', toolName: 'Bash', input, whole });
const localPermission = (n, card, input) => waitingMenu(n, { card, questions: undefined, askedAt: Date.parse(localTime(12, 9, 5)), ...permissionFor(input) });
// What `remote-menus` prints of the worker `name`: read whole at version 4, or not reached.
const workerRead = (name, items = [], fields = {}) => ({ name, id: `${name}-core`, version: 4, reached: true, unread: [], items, ...fields });
const unreachedWorker = (name) => ({ name, id: null, version: null, reached: false, unread: 'all', items: [] });

// A panel not yet started, whose commands print what `fleet` holds at each run: the local asks and the workers' names, none
// where absent and null where unread, unless `menusFail`; the machines a read names, or every one, once `hold` settles, unless
// `readFails`; and what `answer` gives.
/**
 * @typedef {{ workers?: string[] | null, machines?: { name: string }[], agents?: object[], local?: object[], menusFail?: boolean,
 *   readFails?: boolean, hold?: Promise<void>, answer?: (machine: string) => ExecResult | Promise<ExecResult> }} Fleet
 */
async function fleetPanel(/** @type {Fleet} */ fleet) {
  const menus = menusPrint(() => ({ items: fleet.local ?? [], problems: fleet.workers === null ? [WORKERS_UNREAD] : [], workers: fleet.workers }));
  const host = await loadPanel(async (program, args) => {
    const { machines = [], menusFail, readFails, hold, answer = () => OK } = fleet;
    const operands = args.slice(2, -2);
    if (args[1] === 'remote-answer') return answer(operands[0]);
    if (args[1] !== 'remote-menus') return menusFail && args[1] === 'menus' ? refusedWith('no home') : menus(program, args);
    await hold;
    return readFails ? refusedWith('Herdr could not list its machines')
      : printed({ machines: machines.filter(({ name }) => operands.length === 0 || operands.includes(name)) });
  }, {}, { lifecycle: true });
  host.agentList = fleet.agents ?? [];
  host.setCache(panelCache([]));
  return host;
}
async function fleetScene(/** @type {Fleet} */ fleet) {
  const host = await fleetPanel(fleet);
  await host.started();
  return host;
}
const runsOf = (host, command) => ran(host).filter(({ args }) => args[1] === command);
// The workers each `remote-menus` run named.
const workersNamed = (host) => runsOf(host, 'remote-menus').map(({ args }) => args.slice(2, -2));
const workerChanged = (host, name) => host.endWait(printed({ changed: [name] }));
const delayPasses = (host) => host.task(() => host.runDue());

// The Needs you card that shows `text`.
function cardShowing(tree, text) {
  const shown = [...walk(tree)].map(([node]) => node).find((node) => node.kids.includes(text));
  assert.ok(shown, `an ask showing "${text}" is drawn: ${strings(tree).join(' | ')}`);
  const card = cardAround(tree, shown);
  assert.ok(card, `"${text}" is drawn in a card`);
  return card;
}
const badgesIn = (card) => [...walk(card)].map(([node]) => node).filter((node) => labelOf(node)?.startsWith('On '))
  .map((node) => ({ name: labelOf(node), text: strings(node), tooltip: tooltipOf(node) }));
const badgeOf = (machine) => [{ name: `On ${machine}`, text: [machine], tooltip: machine }];
const controlNames = (node) => controlsIn(node).map(controlName).sort();
const listLines = (host) => strings(nodeWithId(host.render(), 'fabraik-queue-list'));
const answerLines = (host) => listLines(host).filter((line) => /^Card \d+ on /.test(line));
const machineLines = (host) => listLines(host).filter((line) => /cannot be reached|^Some questions on /.test(line));

// new behaviour (card #578, S3 test 1)
test('578 the Inbox shows local and machine-badged remote questions and permission prompts together, sends a left out one to its tab, and a press relays to that machine and ask', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  // Herdr lists the sessions of macbook/t3 and macbook/t5 and not macbook/t4's or studio/t3's; the worker leaves t5's question out.
  // Herdr lists macbook/t6 as working though its ask is still read.
  const question = remoteAsk(3, '7', portQuestion('Which port on macbook?'));
  const permission = remoteAsk(4, '8', permissionFor('npm run build'));
  const working = remoteAsk(6, '4', portQuestion('Which port while working?'));
  const partial = remoteAsk(3, '9', permissionFor('npm run deploy', false));
  /** @type {Fleet} */
  const fleet = {
    workers: ['macbook', 'studio'],
    machines: [workerRead('macbook', [question, permission, working]), workerRead('studio', [partial])],
    agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2), herdrAgent('macbook/t3', 'blocked', 3), herdrAgent('macbook/t5', 'blocked', 5),
      herdrAgent('macbook/t6', 'working', 6)],
    local: [waitingMenu(1, { card: '5', questions: [{ ...COLOUR_QUESTION, question: 'Which colour here?' }] }), localPermission(2, '6', 'npm test')],
    answer: () => {
      fleet.machines = [workerRead('macbook', [question, { ...permission, answerable: false, delivery: 'sent' }, working]), workerRead('studio', [partial])];
      return printed({ result: 'saved' });
    },
  };
  const host = await fleetScene(fleet);
  let tree = host.render();
  const remote = [
    { text: 'Which port on macbook?', machine: 'macbook', pill: 'Question', controls: ['8080', '9090', 'Open', sendName(7)] },
    { text: 'npm run build', machine: 'macbook', pill: 'Permission', controls: ['Allow once', 'Deny', sendName(8)] },
    { text: 'npm run deploy', machine: 'studio', pill: 'Permission', controls: ['Deny', sendName(9)] },
  ];
  for (const { text, machine, pill, controls } of remote) {
    const card = cardShowing(tree, text);
    assert.deepEqual(badgesIn(card), badgeOf(machine), `${text}: one badge names its machine`);
    assert.deepEqual(strings(card).slice(0, 2), [pill, machine], `${text}: the badge follows the kind pill`);
    assert.deepEqual(controlNames(card), controls, `${text}: its own answers, Allow once only for a call shown whole and Open only for a session Herdr lists`);
  }
  for (const [text, controls] of /** @type {[string, string[]][]} */ ([['Which colour here?', ['Blue', 'Open', 'Red', sendName(5)]], ['npm test', ['Allow once', 'Deny', 'Open', sendName(6)]]])) {
    const card = cardShowing(tree, text);
    assert.deepEqual(badgesIn(card), [], `${text}: a local card has no badge`);
    assert.deepEqual(controlNames(card), controls, `${text}: a local card keeps its answers`);
  }
  const leftOut = needsCardAt(tree, 'macbook/t5');
  assert.ok(strings(leftOut).includes('Answer in its tab'), `the left out question is answered in its tab: ${strings(leftOut).join(' | ')}`);
  assert.deepEqual(badgesIn(leftOut), badgeOf('macbook'), 'its card names its machine too');
  assert.deepEqual(controlNames(leftOut), ['Open'], 'and offers no answer');
  assert.ok(!strings(tree).includes('Which port while working?'), `a session listed as working draws no card of its ask: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('6 need you'), `the header counts every card: ${strings(tree).join(' | ')}`);
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2', 'macbook/t3', 'macbook/t5', 'macbook/t6'], "Herdr's order holds only sessions it lists");

  await press(host, buttonOf(tree, remoteKey('macbook', 4), 'Allow once'));
  assert.deepEqual(runsOf(host, 'remote-answer'), [queueCall('remote-answer', 'macbook', 'macbook-core', 't4', '00000000000000000000000000000004',
    '4444444444444444444444444444444444444444444444444444444444444444', '4107:1798416000007', '--answer',
    '{"format":1,"askId":"00000000000000000000000000000004","by":"panel","choice":"Allow once"}')], 'the press relays one answer to that machine and ask');
  assert.deepEqual(runsOf(host, 'answer-menu'), [], 'and answers nothing on this computer');
  assert.equal(commandsRun(host).at(-1), 'remote-menus', 'the remote asks are read again');
  tree = host.render();
  assert.ok(strings(tree).includes('5 need you') && !strings(tree).includes('npm run build'), `the answered ask left Needs you: ${strings(tree).join(' | ')}`);
  assert.equal(flatText(nodeWithId(tree, HANDLED_ID)), 'Handled today (1)', 'and is handled, though Herdr lists no session for it');
  await pressHandled(host);
  const drawn = strings(host.render());
  assert.ok(drawn.includes('card 8') && drawn.includes(SENT), `with its receipt: ${drawn.join(' | ')}`);

  // macbook/t3 and studio/t3 ask under one ask id, and the read after the answer still lists both as they were.
  const twins = await fleetScene({ workers: ['macbook', 'studio'], machines: [workerRead('macbook', [question]), workerRead('studio', [partial])],
    answer: () => printed({ result: 'saved' }) });
  await press(twins, buttonOf(twins.render(), remoteKey('macbook', 3), '8080'));
  tree = twins.render();
  assert.ok(!strings(tree).includes('Which port on macbook?'), `the answered ask on macbook left Needs you: ${strings(tree).join(' | ')}`);
  assert.deepEqual(controlNames(cardShowing(tree, 'npm run deploy')), ['Deny', sendName(9)], "studio's ask of the same id still waits with its answers");
});

// new behaviour (card #578, S3 test 2)
test("ANTI-REGRESSION: an unread worker's last known ask stays shown with no control and never reads as nobody needing the owner", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const lastKnown = 'Last known question. It cannot be answered here until macbook is read again.';
  const [first, second] = [remoteAsk(3, '7', portQuestion('Which port first?')), remoteAsk(4, '8', portQuestion('Which port second?'))];
  const readWhole = [workerRead('macbook', [first, second])];
  const answers = (card) => ['8080', '9090', sendName(card)];
  const assertAnswerable = (tree, ask, why) => {
    const card = cardShowing(tree, ask.questions[0].question);
    assert.deepEqual(controlNames(card), answers(ask.card), `${why}: the ask can be answered`);
    assert.ok(!strings(card).includes(lastKnown), `${why}: and is not called last known`);
  };
  const assertLastKnown = (tree, ask, why) => {
    const card = cardShowing(tree, ask.questions[0].question);
    assert.deepEqual(strings(card).slice(0, 2), ['Question', 'macbook'], `${why}: the card keeps its pill and badge`);
    assert.deepEqual([...controlsIn(card), ...nodesOf(card, 'input')], [], `${why}: it has no control`);
    assert.equal(strings(card).filter((line) => line === lastKnown).length, 1, `${why}: one line says so: ${strings(card).join(' | ')}`);
    assert.ok(!strings(card).some((line) => /Not delivered|send again/.test(line)), `${why}: and none asks for the answer again: ${strings(card).join(' | ')}`);
  };
  /** @type {{ why: string, now: Fleet, lines: string[], kept?: boolean, whole?: { name: string }[] }[]} */
  const losses = [
    { why: 'unreachable', now: { machines: [unreachedWorker('macbook')] }, lines: [MACBOOK_UNREACHED] },
    { why: 'unreachable after an undelivered answer', now: { machines: [unreachedWorker('macbook')] }, lines: [MACBOOK_UNREACHED],
      whole: [workerRead('macbook', [{ ...first, delivery: 'undelivered' }, second])] },
    { why: 'one terminal unread', now: { machines: [workerRead('macbook', [second], { unread: ['t3'] })] }, lines: [MACBOOK_UNREAD], kept: true },
    { why: 'a read that fails whole', now: { readFails: true }, lines: [MACBOOK_UNREAD] },
    { why: 'a list of workers that cannot be read', now: { workers: null }, lines: [] },
    { why: 'a menus run that fails once workers were named', now: { menusFail: true }, lines: [] },
  ];
  for (const { why, now, lines, kept = false, whole = readWhole } of losses) {
    const listUnread = now.workers === null || now.menusFail === true;
    /** @type {Fleet} */
    const fleet = { workers: ['macbook'], machines: whole };
    const host = await fleetScene(fleet);
    let tree = host.render();
    for (const ask of [first, second]) assertAnswerable(tree, ask, `${why}, before it`);

    Object.assign(fleet, now);
    if (listUnread) await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);
    else await workerChanged(host, 'macbook');
    tree = host.render();
    assertLastKnown(tree, first, why);
    (kept ? assertAnswerable : assertLastKnown)(tree, second, why);
    assert.deepEqual(machineLines(host), lines, `${why}: at most one line names the machine`);
    assert.equal(strings(tree).includes(WORKERS_UNREAD), now.workers === null, `${why}: the menus' own problem is drawn only where the list is unread`);
    const { claims, unread } = inboxSaid(host);
    assert.deepEqual(claims, [], `${why}: nothing claims that nobody needs the owner`);
    assert.deepEqual(unread, now.menusFail ? ['Waiting menus unread: queue: no home'] : [], `${why}: a failed menus run alone says so`);

    Object.assign(fleet, { workers: ['macbook'], machines: whole, menusFail: false, readFails: false });
    const menusRuns = runsOf(host, 'menus').length;
    await delayPasses(host);
    assert.equal(runsOf(host, 'menus').length - menusRuns, listUnread ? 1 : 0, `${why}: the delay runs menus again only where the list is unread`);
    tree = host.render();
    for (const ask of [first, second]) assertAnswerable(tree, ask, `${why}, once read again`);
    assert.deepEqual(machineLines(host), [], `${why}: the machine line goes once it is read again`);
  }

  /** @type {Fleet} */
  const dropping = { workers: ['macbook'], machines: readWhole };
  const typing = await fleetScene(dropping);
  const [box] = nodesOf(cardShowing(typing.render(), 'Which port first?'), 'input');
  typing.type(box, 'typed but not sent');
  dropping.machines = [unreachedWorker('macbook')];
  await workerChanged(typing, 'macbook');
  assertLastKnown(typing.render(), first, 'with text typed');
  dropping.machines = readWhole;
  await delayPasses(typing);
  const tree = typing.render();
  assert.deepEqual(nodesOf(cardShowing(tree, 'Which port first?'), 'input').map((input) => input.state.text), [''], 'the box comes back empty');
  assert.ok(![...strings(tree), ...nodesOf(tree, 'input').map((input) => input.state.text)].includes('typed but not sent'), 'and the typed text is nowhere');

  // With no ask ever read, only the unfinished read itself keeps the empty state away.
  const unsure = { hero: true, claims: [], unread: [], dot: MOCKUP.graphite.idle };
  const held = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  /** @type {Fleet} */
  const cold = { workers: ['macbook'], machines: [unreachedWorker('macbook')], hold: held.promise };
  const host = await fleetPanel(cold);
  const started = host.started();
  await nextTurn();
  assert.equal(workersNamed(host).length, 1, 'the first remote read is running');
  assert.deepEqual(inboxSaid(host), unsure, 'a worker not yet read');
  held.resolve();
  await started;
  assert.deepEqual(inboxSaid(host), unsure, 'a worker the first read could not reach');
  assert.deepEqual(machineLines(host), [MACBOOK_UNREACHED]);
  cold.machines = [workerRead('macbook')];
  await delayPasses(host);
  assert.deepEqual(inboxSaid(host), { ...unsure, claims: [NOBODY], dot: MOCKUP.graphite.done }, 'a worker read whole with no ask does say so');
  const again = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  cold.hold = again.promise;
  const reading = host.click(refreshControl(host.render()));
  await nextTurn();
  assert.deepEqual(inboxSaid(host), unsure, 'a worker read whole before, while a further read of it runs');
  again.resolve();
  await reading;
  await nextTurn();
  assert.deepEqual(inboxSaid(host), { ...unsure, claims: [NOBODY], dot: MOCKUP.graphite.done }, 'which says so again once that read lands');

  const unlisted = await fleetScene({ workers: null });
  assert.deepEqual(inboxSaid(unlisted), unsure, 'a list of workers never read');
  assert.ok(listLines(unlisted).includes(WORKERS_UNREAD), 'and its problem is drawn');

  await t.test('a read overtaken by a queued full re-read restores no control', async () => {
    /** @type {Fleet} */
    const fleet = { workers: ['macbook'], machines: readWhole };
    const host = await fleetScene(fleet);
    const listed = () => host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);
    const overtaken = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    fleet.hold = overtaken.promise;
    const reading = host.click(refreshControl(host.render()));
    await nextTurn();
    fleet.workers = null;
    await listed();
    assertLastKnown(host.render(), first, 'the list of workers lost during a read');
    const queued = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    Object.assign(fleet, { workers: ['macbook'], hold: queued.promise });
    await listed();
    overtaken.resolve();
    await reading;
    await nextTurn();
    assert.equal(workersNamed(host).length, 3, 'the queued read of every worker is running');
    assertLastKnown(host.render(), first, 'once the overtaken read lands');
    queued.resolve();
    await nextTurn();
    assertAnswerable(host.render(), first, 'once the queued read lands');
  });

  await t.test('a last known card has no Open', async () => {
    /** @type {Fleet} */
    const fleet = { workers: ['macbook'], machines: readWhole, agents: [herdrAgent('macbook/t3', 'blocked', 3)] };
    const host = await fleetScene(fleet);
    assert.deepEqual(controlNames(cardShowing(host.render(), 'Which port first?')), ['8080', '9090', 'Open', sendName(7)], 'read whole, its card has one Open');
    fleet.machines = [unreachedWorker('macbook')];
    await workerChanged(host, 'macbook');
    assertLastKnown(host.render(), first, 'blocked, its ask last known');
  });
});

// new behaviour (card #578, S3 test 3)
test('578 a remote answer that is refused or not confirmed says so once at the top, naming its card and machine, until the next answer or Refresh', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const question = remoteAsk(3, '7', portQuestion('Which port?'));
  const permission = remoteAsk(4, '8', permissionFor('npm run build'));
  const unconfirmed = (card) => `Card ${card} on macbook: Not confirmed: macbook did not reply. If the question still waits here, answer again; it cannot be applied twice.`;

  // Two answers under way at once: macbook's card is gone at the next read and studio's was answered elsewhere.
  const replies = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  /** @type {Fleet} */
  const refusing = { workers: ['macbook', 'studio'], machines: [workerRead('macbook', [question]), workerRead('studio', [permission])],
    answer: async (machine) => { await replies.promise; return printed({ result: machine === 'macbook' ? 'changed' : 'answered' }); } };
  const refused = await fleetScene(refusing);
  const tree = refused.render();
  cardShowing(tree, 'Which port?');
  const sending = [press(refused, buttonOf(tree, remoteKey('macbook', 3), '8080')), press(refused, buttonOf(tree, remoteKey('studio', 4), 'Deny'))];
  refusing.machines = [workerRead('macbook'), workerRead('studio', [{ ...permission, answerable: false, delivery: 'sent' }], { unread: ['t9'] })];
  replies.resolve();
  await Promise.all(sending);
  const refusals = ['Card 7 on macbook: Not sent: this is no longer the question that waits.', 'Card 8 on studio: Not sent: an answer is already saved.'];
  const assertRefusals = (why) => {
    const lines = listLines(refused);
    assert.deepEqual(lines.slice(0, 2).sort(), refusals, `${why}: each refusal is a line at the top: ${lines.join(' | ')}`);
    assert.equal(lines[2], 'Some questions on studio could not be read. Check its tabs.', `${why}: above the machine line`);
    assert.equal(answerLines(refused).length, 2, `${why}: each is said once`);
    assert.ok(!strings(refused.render()).some((line) => line.includes('failed')), `${why}: and nowhere as a failed command`);
  };
  assertRefusals('after the read that follows the answers');
  assert.ok(!listLines(refused).includes('Which port?'), 'the refused question is gone');
  assert.equal(flatText(nodeWithId(refused.render(), HANDLED_ID)), 'Handled today (1)', 'the other one is handled');
  await workerChanged(refused, 'macbook');
  assertRefusals('after one more read');
  await press(refused, refreshControl(refused.render()));
  assert.deepEqual(answerLines(refused), [], 'Refresh takes the refusals away');

  /** @type {Fleet} */
  const silent = { workers: ['macbook'], machines: [workerRead('macbook', [question])], answer: () => printed({ result: 'unconfirmed' }) };
  const lost = await fleetScene(silent);
  const portControls = ['8080', '9090', sendName(7)];
  await press(lost, buttonOf(lost.render(), remoteKey('macbook', 3), '8080'));
  assert.deepEqual(answerLines(lost), [unconfirmed(7)], 'an unconfirmed answer says so');
  assert.deepEqual(controlNames(cardShowing(lost.render(), 'Which port?')), portControls, 'its card still waits with its answers');
  silent.machines = [workerRead('macbook', [{ ...question, delivery: 'undelivered' }], { version: 5 })];
  await workerChanged(lost, 'macbook');
  assert.deepEqual(answerLines(lost), [unconfirmed(7)], 'an undelivered answer may be an earlier one, so the line stays');
  const undelivered = cardShowing(lost.render(), 'Which port?');
  assert.ok(strings(undelivered).includes("Not delivered: the job on macbook did not confirm that it took it. Answer in the job's tab or send again."),
    `the undelivered card names its machine: ${strings(undelivered).join(' | ')}`);
  assert.deepEqual(controlNames(undelivered), portControls, 'and takes the answer again');
  silent.machines = [workerRead('macbook', [{ ...question, answerable: false, delivery: 'sent' }], { version: 6 })];
  await workerChanged(lost, 'macbook');
  assert.deepEqual(answerLines(lost), [], 'a read that shows it sent takes the line away');
  assert.equal(flatText(nodeWithId(lost.render(), HANDLED_ID)), 'Handled today (1)', 'and the card is handled');

  // The card waits on through every reply, so each press is the next answer, which takes the line before it away.
  const here = localPermission(1, '5', 'npm test');
  /** @type {Fleet} */
  const asking = { workers: ['macbook'], machines: [workerRead('macbook', [permission])], agents: [herdrAgent('t1', 'blocked', 1)], local: [here] };
  const host = await fleetScene(asking);
  for (const [reply, line] of /** @type {[ExecResult, string][]} */ ([
    [printed({ result: 'elsewhere' }), 'Card 8 on macbook: Not sent: answer this in its tab on macbook.'],
    [printed({ result: 'invalid' }), 'Card 8 on macbook: Not sent: this answer does not fit the question, or looks like it holds a credential.'],
    [printed({ result: 'caller' }), 'Card 8 on macbook: Not sent: this command refused the calling session or answer source.'],
    [printed({ result: 'machine' }), 'Card 8 on macbook: Not sent: macbook is not connected as the computer shown.'],
    [refusedWith('Herdr could not list its machines'), unconfirmed(8)],
    [printed({ result: 'a word the panel does not know' }), unconfirmed(8)],
  ])) {
    asking.answer = () => reply;
    await press(host, buttonOf(host.render(), remoteKey('macbook', 4), 'Deny'));
    assert.deepEqual(answerLines(host), [line], `${reply.stdout || reply.stderr}: one line, and none of the answer before it`);
  }
  await press(host, buttonOf(host.render(), here.key, 'Deny'));
  assert.equal(runsOf(host, 'answer-menu').length, 1, 'a local answer is sent');
  assert.deepEqual(answerLines(host), [], 'and takes the line away too');

  /** @type {Fleet} */
  const redo = { workers: ['macbook'], machines: [workerRead('macbook', [question])], answer: () => printed({ result: 'saved' }) };
  const again = await fleetScene(redo);
  await press(again, buttonOf(again.render(), remoteKey('macbook', 3), '8080'));
  assert.ok(!strings(again.render()).includes('Which port?'), 'a saved answer takes the card out of Needs you, though the read still lists it');
  redo.machines = [workerRead('macbook', [{ ...question, delivery: 'undelivered' }], { version: 5 })];
  await workerChanged(again, 'macbook');
  assert.deepEqual(controlNames(cardShowing(again.render(), 'Which port?')), portControls, 'until it is reported undelivered');

  /** @type {Fleet} */
  const pair = { workers: ['macbook'], machines: [workerRead('macbook', [question, permission])], answer: () => printed({ result: 'changed' }) };
  const both = await fleetScene(pair);
  await press(both, buttonOf(both.render(), remoteKey('macbook', 3), '8080'));
  assert.deepEqual(answerLines(both), ['Card 7 on macbook: Not sent: this is no longer the question that waits.'], 'the first of two asks is refused');
  pair.answer = () => printed({ result: 'saved' });
  await press(both, buttonOf(both.render(), remoteKey('macbook', 4), 'Deny'));
  cardShowing(both.render(), 'Which port?');
  assert.deepEqual(answerLines(both), [], 'the answer to the other ask takes its line away');
});

// new behaviour (card #578, S3 test 4)
test('578 the waiter starts again after an unchanged end without reading asks, after a failure only once its delay passes, reads an unread worker again after that delay at an unchanged version, and never starts with no worker', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const unchanged = printed({ changed: [] });
  const broken = refusedWith("Herdr's connection ended");
  const seen = (host) => host.waits.map(({ args }) => JSON.parse(args[2]));
  const delays = (host) => host.oneShots.map(({ ms }) => ms);

  /** @type {Fleet} */
  const fleet = { workers: ['macbook'], machines: [workerRead('macbook')] };
  const host = await fleetScene(fleet);
  assert.deepEqual(host.waits.map(({ program, args }) => ({ program, args })), [queueCall('remote-wait', '{"macbook":4}')], 'one wait starts at the version read');
  assert.equal(workersNamed(host).length, 1, 'after one read');
  assert.deepEqual(delays(host), [], 'and no delay is pending');
  await host.endWait(unchanged);
  assert.deepEqual(seen(host), [{ macbook: 4 }, { macbook: 4 }], 'a wait that ends unchanged starts again');
  assert.equal(workersNamed(host).length, 1, 'and reads no ask');
  await host.endWait(broken);
  await host.task(() => host.render());
  assert.equal(host.waits.length, 2, 'a failed wait does not start again at once');
  assert.deepEqual(delays(host), [RETRY_MS], 'but after one delay');
  // The worker asks while nothing waits, and no session Herdr lists changes.
  fleet.machines = [workerRead('macbook', [remoteAsk(3, '7', portQuestion('Which port?'))], { version: 5 })];
  await delayPasses(host);
  assert.deepEqual(seen(host).slice(2), [{ macbook: 4 }], 'once it passes, a wait starts at the version last read');
  assert.equal(workersNamed(host).length, 1, 'and a worker read whole is not read for the failure');
  assert.deepEqual(delays(host), [], 'the delay is spent');
  await workerChanged(host, 'macbook');
  assert.deepEqual(workersNamed(host).slice(1), [['macbook']], 'the wait that names the worker reads it');
  cardShowing(host.render(), 'Which port?');
  assert.deepEqual(seen(host).slice(3), [{ macbook: 5 }], 'and the next wait starts at the new version');

  /** @type {Fleet} */
  const partly = { workers: ['macbook', 'studio'], machines: [workerRead('macbook'), workerRead('studio', [], { version: 9, unread: ['t6'] })] };
  const retrying = await fleetScene(partly);
  assert.deepEqual(seen(retrying), [{ macbook: 4 }], 'a worker not read whole is left out of the wait');
  assert.deepEqual(delays(retrying), [RETRY_MS], 'and its next read waits for one delay');
  await retrying.endWait(unchanged);
  assert.deepEqual(delays(retrying), [RETRY_MS], 'an unchanged end adds no second delay');
  await retrying.endWait(broken);
  assert.deepEqual(delays(retrying), [RETRY_MS], 'nor does a failed wait');
  assert.equal(retrying.waits.length, 2, 'which starts no wait before the delay');
  assert.equal(workersNamed(retrying).length, 1, 'and nothing is read before it');
  await delayPasses(retrying);
  assert.deepEqual(workersNamed(retrying).slice(1), [['studio']], 'the delay reads the unread worker alone');
  assert.deepEqual(seen(retrying).slice(2), [{ macbook: 4 }], 'and starts the failed wait again');
  assert.deepEqual(delays(retrying), [RETRY_MS], 'a worker still unread waits for one more delay');
  partly.machines = [workerRead('macbook'), workerRead('studio', [remoteAsk(6, '9', portQuestion('Which port on studio?'))], { version: 9 })];
  await delayPasses(retrying);
  assert.deepEqual(workersNamed(retrying).slice(1), [['studio'], ['studio']], 'which reads it alone again, at the same version');
  cardShowing(retrying.render(), 'Which port on studio?');
  assert.deepEqual(delays(retrying), [], 'once it is read whole no delay is pending');
  await retrying.endWait(unchanged);
  assert.deepEqual(seen(retrying).slice(3), [{ macbook: 4, studio: 9 }], 'and the next wait holds both');

  for (const [why, result] of /** @type {[string, ExecResult][]} */ ([['names a worker', printed({ changed: ['macbook'] })], ['fails', broken]])) {
    const closed = await fleetScene({ workers: ['macbook'], machines: [workerRead('macbook')] });
    await closed.panel.close();
    await closed.endWait(result);
    assert.deepEqual([workersNamed(closed).length, closed.waits.length, delays(closed)], [1, 1, []], `a wait that ${why} after the Inbox closed reads, waits and delays nothing`);
  }

  const alone = await fleetScene({});
  await alone.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);
  await alone.task(() => alone.render());
  assert.deepEqual([alone.waits, alone.oneShots, commandsRun(alone)], [[], [], ['menus', 'menus']], 'with no worker nothing waits, retries or reads a machine');

  const stray = await fleetScene({ workers: ['macbook'], machines: [workerRead('macbook')] });
  await stray.endWait(printed({ changed: ['laptop'] }));
  assert.deepEqual([workersNamed(stray).length, stray.waits.length, delays(stray)], [1, 1, [RETRY_MS]], 'a wait that names only unknown machines counts as failed');
  await delayPasses(stray);
  assert.deepEqual([workersNamed(stray).length, stray.waits.length, delays(stray)], [1, 2, []], 'so it starts again after the delay');

  /** @type {Fleet} */
  const two = { workers: ['macbook', 'studio'], machines: [workerRead('macbook'), workerRead('studio')] };
  const reader = await fleetScene(two);
  await reader.task(() => reader.render());
  const reads = () => workersNamed(reader).slice(1);
  reader.machineList = [...reader.machineList, { name: 'macbook', layout: 'ready' }];
  await reader.task(() => reader.render());
  assert.deepEqual(reads(), [[]], 'a change in the machines reads every worker');
  await reader.task(() => reader.render());
  assert.deepEqual(reads(), [[]], 'once');
  await press(reader, refreshControl(reader.render()));
  assert.deepEqual(reads(), [[], []], 'Refresh reads every worker once');

  const held = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  two.hold = held.promise;
  const presses = [reader.click(refreshControl(reader.render()))];
  await nextTurn();
  two.machines = [workerRead('macbook', [remoteAsk(3, '7', portQuestion('Which port?'))]), workerRead('studio')];
  presses.push(reader.click(refreshControl(reader.render())));
  await nextTurn();
  assert.equal(reads().length, 3, 'no second read starts while one runs');
  held.resolve();
  await Promise.all(presses);
  await nextTurn();
  assert.deepEqual(reads(), [[], [], [], []], 'the request made during it runs once it lands');
  cardShowing(reader.render(), 'Which port?');
});
