// herdr-queue-companion.test.mjs: the Inbox's answer to the Queue companion, the file it writes for each request. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPanel, HOME, ASKS_FOLDER, queueItem, panelCache, retroItem, strings, nodesOf, nodeWithId, buttonOf, nextTurn, commandsRun,
  waitingMenu, menuAskId, herdrAgent, menusPrint, inboxScene, DELIVER_VERSION, COLOUR_QUESTION, printed, refusedWith, storedShot, flowOf,
  assertInOrder, temporaryFolder, writeAsk, codexAnswerCommand, terminalList, CODEX } from './herdr-queue-fixtures.mjs';

// --- The panel answers the companion (card #641) ---
//
// The companion puts a fresh 32-hex value in `<home>/fabraik-companion/request.json` as `{ "value": "<32 hex>" }`; the Inbox
// answers once in `answer-<value>.json` beside it. Every expectation is written by hand from the approved plan's "the panel
// answers with the list it draws" and is compared with the cards the same panel draws, never derived from the answer. Each
// case first proves its setup from the drawn view. All run in process against the stub host, one of them over one run of
// the real `queue.mjs menus`; their recurring cost is that run and under a second for the rest.

const FOLDER = `${HOME}/fabraik-companion`;
const REQUEST = `${FOLDER}/request.json`;
const QUEUE_FOLDER = `${HOME}/fabraik-queue`;
const HANDLED_STORE = 'fabraik-queue.handled';
const SHOT = storedShot('a');
const UNCONFIRMED = 'Herdr has not confirmed that this question still waits.';
const PROOF_UNREAD = 'The saved proof for this question could not be read.';
const LAST_KNOWN = 'Last known question. It cannot be answered here until macbook is read again.';
const MARKER_QUESTION = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
  options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };

const valueOf = (digit) => digit.repeat(32);
const answerFile = (digit) => `${FOLDER}/answer-${valueOf(digit)}.json`;
const written = (host) => Object.keys(host.files).filter((path) => path !== REQUEST);

// Runs each timer still going once, as every live copy's run in the same second, and settles what they started.
async function tick(host) {
  const runs = [];
  await host.task((cx) => { for (const timer of host.timers) if (!timer.cancelled) runs.push(timer.handler(cx)); });
  await Promise.all(runs);
}
async function request(host, digit) {
  host.files[REQUEST] = JSON.stringify({ value: valueOf(digit) });
  await tick(host);
}
function answerTo(host, digit) {
  const text = host.files[answerFile(digit)];
  assert.ok(text !== undefined, `the panel writes answer-${valueOf(digit)}.json`);
  return JSON.parse(text);
}

const deliverAsk = (n = 1, fields = {}) => waitingMenu(n, { version: DELIVER_VERSION, ...fields });
const colourAsk = (n, fields) => waitingMenu(n, { card: String(n), questions: [COLOUR_QUESTION], ...fields });
const undeliveredAsk = (n, fields) => colourAsk(n, { delivery: 'undelivered', answerable: false, cause: 'the job did not read it', words: 'Red', ...fields });
const reviewMerge = (fields) => queueItem('merge', 5, { ...DELIVER_VERSION, title: 'Release the panel', visual: undefined, screenshots: [SHOT], ...fields });
// A record as the panel holds it, read from JSON, so without its absent fields.
const asRead = (record) => JSON.parse(JSON.stringify(record));
const agentFields = (n, status = 'blocked', app = 'claude-code') => ({ address: `t${n}`, space_name: `project${n}`, tab_name: `job ${n}`, status, app });
const sessionItem = (n, ask, fields) => ({ kind: 'session', agent: agentFields(n), ask, item: null, merge: null, shots: [], shotsUnread: null, ...fields });
const blocked = (...numbers) => numbers.map((n) => herdrAgent(`t${n}`, 'blocked', n));
const printing = (...items) => () => ({ items, problems: [] });

const listOf = (host) => nodeWithId(host.render(), 'fabraik-queue-list');
const linesOf = (host) => strings(listOf(host));
const assertDrawn = (host, ...lines) => {
  const drawn = linesOf(host);
  for (const line of lines) assert.ok(drawn.includes(line), `the Inbox draws "${line}": ${drawn.join(' | ')}`);
};
const shotsDrawn = (host) => nodesOf(listOf(host), 'image').map((image) => image.path).filter((path) => path.startsWith('fabraik-queue/shots/'));
const askIdsOf = (answer) => answer.items.map((item) => item.ask?.askId);

// A panel whose queue names the worker macbook, each of whose reads prints what `fleet.read` holds then.
const workerRead = (items) => ({ name: 'macbook', id: 'macbook-core', version: 4, reached: true, unread: [], items });
const UNREACHED = { name: 'macbook', id: null, version: null, reached: false, unread: 'all', items: [] };
function workerScene(/** @type {{ read: object }} */ fleet, cache = panelCache([])) {
  const menus = menusPrint(() => ({ items: [], problems: [], workers: ['macbook'] }));
  return inboxScene({ agents: [], cache, execResult: (program, args) => (args[1] === 'remote-menus' ? printed({ machines: [fleet.read] }) : menus(program, args)) });
}
// That panel once macbook, first read whole with `ask`, is out of reach.
async function lostWorkerScene(ask, cache) {
  /** @type {{ read: object }} */
  const fleet = { read: workerRead([ask]) };
  const host = await workerScene(fleet, cache);
  fleet.read = UNREACHED;
  await host.endWait(printed({ changed: ['macbook'] }));
  assertDrawn(host, LAST_KNOWN, 'macbook cannot be reached, so its questions were not read.');
  return host;
}
// A worker's question with exactly the fields that cross to another computer.
const relayedAsk = (n, card, questions) => ({ terminal: `t${n}`, askId: menuAskId(n), card, askedAt: 1_795_000_000_000, kind: 'question',
  toolName: 'AskUserQuestion', questions, answerable: true, digest: String(n).repeat(64), generation: '4107:1798416000007' });

// Two undelivered answers and a shared store that cannot take the mark of the first, so Dismiss keeps that mark in one copy alone.
async function unsavedMarkScene(asks) {
  const [first] = asks;
  const host = await loadPanel(menusPrint(printing(...asks)), {}, { lifecycle: true });
  host.sharedState = { [HANDLED_STORE]: { [`${first.key}@${first.askId}`]: 'no record' } };
  host.agentList = asks.map((_ask, at) => herdrAgent(`t${at + 1}`, 'blocked', at + 1));
  host.setCache(panelCache([]));
  await host.started();
  const dismiss = async () => {
    await host.click(buttonOf(host.render(), first.key, 'Dismiss'));
    assert.deepEqual(host.sets, [], 'the mark is not saved');
  };
  return { host, dismiss };
}
const needs = (host) => strings(host.render()).find((line) => / need you$/.test(line));

// new behaviour (card #641, claim T1.1). Oracle: the hand-written list, in the order the Inbox draws. Herdr lists t2 first
// and the queue prints t1 first, so a list taken from the printed menus has another order and lacks the other cards.
test('the panel answers with the waiting items its Inbox draws, in drawn order', async (t) => {
  await t.test('sessions, a stopped job and a retro', async () => {
    const [deliver, colour] = [deliverAsk(), colourAsk(2)];
    const [merge, retro] = [reviewMerge(), retroItem({ title: 'Week 50 retro' })];
    const stopped = { key: 'stopped:t7', terminal: 't7', project: '/repos/a', card: '7', kind: 'report', summary: 'It stopped after its report.' };
    const host = await inboxScene({ agents: blocked(2, 1), cache: panelCache([retro, merge]),
      printed: () => ({ items: [deliver, colour], problems: [], stopped: { items: [stopped], problems: [] } }) });
    assertInOrder(flowOf(listOf(host)), ['Which colour do you pick?', 'Release the panel', `image ${SHOT}`, 'It stopped after its report.', 'Week 50 retro'],
      'the drawn order');
    assert.equal(needs(host), '4 need you');
    await request(host, 'a');
    const other = { agent: null, ask: null, merge: null, shots: [], shotsUnread: null };
    assert.deepEqual(answerTo(host, 'a'), { format: 1, waiting: 4, unsure: false, problems: [], items: [
      sessionItem(2, colour),
      sessionItem(1, deliver, { merge: asRead(merge), shots: [SHOT] }),
      { ...other, kind: 'stopped', item: stopped },
      { ...other, kind: 'retro', item: asRead(retro) },
    ] });
  });

  await t.test("a disconnected worker's last known question", async () => {
    const host = await lostWorkerScene(relayedAsk(3, '7', [COLOUR_QUESTION]));
    assertDrawn(host, 'Which colour do you pick?');
    await request(host, 'a');
    const answer = answerTo(host, 'a');
    assert.partialDeepStrictEqual(answer, { waiting: 1, unsure: true, items: [{ kind: 'session', agent: null, item: null, merge: null,
      ask: { askId: menuAskId(3), machine: 'macbook', card: '7', lastKnown: true, answerable: false, questions: [COLOUR_QUESTION] } }] });
    assert.equal(answer.items.length, 1);
  });

  await t.test('an item put aside with an unsaved mark and a sent answer', async () => {
    const asks = [undeliveredAsk(1), colourAsk(2), colourAsk(3)];
    const { host, dismiss } = await unsavedMarkScene(asks);
    assert.equal(needs(host), '3 need you');
    await request(host, 'a');
    await dismiss();
    await host.click(buttonOf(host.render(), asks[1].key, 'Red'));
    assert.equal(needs(host), '1 need you', 'the item put aside and the one answered have left the list');
    assertDrawn(host, 'card 3');
    await request(host, 'b');
    assert.deepEqual(askIdsOf(answerTo(host, 'a')), [menuAskId(1), menuAskId(2), menuAskId(3)]);
    assert.deepEqual(askIdsOf(answerTo(host, 'b')), [menuAskId(3)], 'both are gone from the next answer');
  });

  await t.test('several questions of nearly 1 MiB beside a second item with its screenshot', async () => {
    const large = [2, 3, 4].map((n) => colourAsk(n, { questions: [{ ...COLOUR_QUESTION, question: `${n}`.repeat(1_040_000) }] }));
    const host = await inboxScene({ agents: blocked(2, 1, 3, 4), printed: printing(...large, deliverAsk()), cache: panelCache([reviewMerge()]) });
    const drawn = linesOf(host);
    assert.ok(large.every((ask) => drawn.includes(ask.questions[0].question)), 'each long question is drawn whole');
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    await request(host, 'a');
    const { items } = answerTo(host, 'a');
    assert.equal(items.length, 4);
    for (const [at, ask] of [[0, large[0]], [2, large[1]], [3, large[2]]]) assert.ok(items[at].ask.questions[0].question === ask.questions[0].question, `item ${at} is whole`);
    assert.deepEqual([items[1].ask.askId, items[1].shots], [menuAskId(1), [SHOT]]);
  });
});

// new behaviour (card #641, claim T1.2), a secrecy boundary: no screenshot of a question that may no longer wait. Oracle:
// the plan's "No screenshot unless the question is known to wait" and the desktop's own drawing of each proof. The panel
// still draws the screenshot in each unconfirmed case but the failed read, so only the answer's own check can leave it out.
test('ANTI-REGRESSION: the answer names a screenshot only for a question Herdr has confirmed is waiting', async (t) => {
  // The item of session or worker question `n`, which must name exactly the proof `expected`.
  const assertProof = (host, digit, n, expected) => {
    const answer = answerTo(host, digit);
    const item = answer.items.find(({ agent, ask }) => agent?.address === `t${n}` || ask?.terminal === `macbook/t${n}`);
    assert.ok(item, 'the question stays in the list');
    assert.deepEqual({ merge: item.merge, shots: item.shots, shotsUnread: item.shotsUnread }, expected);
    return { answer, item };
  };
  const proofOf = (/** @type {object | null} */ merge, /** @type {string[]} */ shots = [], /** @type {string | null} */ shotsUnread = null) => ({ merge: merge && asRead(merge), shots, shotsUnread });

  const other = { head: '3'.repeat(40), identity: '4'.repeat(40) };
  const noVersion = waitingMenu(1, { questions: [MARKER_QUESTION] });
  const ended = deliverAsk(1, { delivery: 'undelivered', answerable: false, cause: 'the job did not read it', words: 'Yes, deliver' });
  const bad = 'fabraik-queue/shots/../machine.json';
  const rows = [
    { why: 'the exact version', shots: [SHOT], drawn: [SHOT] },
    { why: 'no recorded version', ask: noVersion, shots: [SHOT], drawn: [SHOT] },
    { why: 'an undelivered answer to a question that ended', ask: ended, unread: UNCONFIRMED, drawn: [SHOT],
      line: "Not delivered: the job did not read it. Your answer: Yes, deliver. Answer in the job's tab or send again." },
    { why: 'another version', merge: reviewMerge(other), hidden: true, line: 'The saved decision card is not the version the job asked about' },
    { why: 'a missing proof with a leftover path', merge: reviewMerge({ missing: { fact: 'No screenshot', next: 'Add one.' } }), line: 'Proof missing: No screenshot. Add one.' },
    { why: 'no visual change', merge: reviewMerge({ visual: 'none' }), line: 'No visual change' },
    { why: 'a bad path beside a good one', merge: reviewMerge({ screenshots: [bad, SHOT] }), shots: [SHOT], drawn: [SHOT], line: 'This screenshot cannot be shown' },
  ];
  for (const { why, ask = deliverAsk(), merge = reviewMerge(), shots, unread, drawn = [], hidden = false, line } of rows) {
    await t.test(why, async () => {
      const host = await inboxScene({ agents: blocked(1), printed: printing(ask), cache: panelCache([merge]) });
      assert.deepEqual(shotsDrawn(host), drawn, 'the screenshots the Inbox draws');
      if (line !== undefined) assertDrawn(host, line);
      await request(host, 'a');
      assertProof(host, 'a', 1, proofOf(hidden ? null : merge, shots, unread));
    });
  }

  await t.test('a damaged merge', async () => {
    const damaged = reviewMerge({ screenshots: undefined });
    const host = await inboxScene({ agents: blocked(1, 2), printed: printing(deliverAsk(), colourAsk(2)), cache: panelCache([damaged]) });
    assert.ok(linesOf(host).some((line) => line.startsWith('card 5 cannot be read: ')), `the damaged card is a problem line: ${linesOf(host).join(' | ')}`);
    assertDrawn(host, 'Which colour do you pick?');
    await request(host, 'a');
    const { answer } = assertProof(host, 'a', 1, proofOf(damaged, [], PROOF_UNREAD));
    assert.deepEqual(askIdsOf(answer), [menuAskId(1), menuAskId(2)], 'the other item stays');
  });

  const scene = (/** @type {import('./herdr-queue-fixtures.mjs').Exec} */ execResult = menusPrint(printing(deliverAsk()))) => inboxScene({ agents: blocked(1), execResult, cache: panelCache([reviewMerge()]) });
  const askChanged = (host) => host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);

  await t.test('while the menus read is pending', async () => {
    const gate = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const menus = menusPrint(printing(deliverAsk()));
    let holding = false;
    const host = await scene(async (program, args) => {
      if (holding) await gate.promise;
      return menus(program, args);
    });
    holding = true;
    const batch = askChanged(host);
    await nextTurn();
    assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'the second read is running');
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    await request(host, 'a');
    gate.resolve();
    await batch;
    assertProof(host, 'a', 1, proofOf(reviewMerge(), [], UNCONFIRMED));
  });

  await t.test('after the session moved', async () => {
    const host = await scene();
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    host.agentList = blocked(1, 2);
    await request(host, 'a');
    await host.task(() => host.render());
    assert.deepEqual(shotsDrawn(host), [SHOT], 'the next draw still holds the card');
    assertProof(host, 'a', 1, proofOf(reviewMerge(), [], UNCONFIRMED));
  });

  await t.test('after a failed read', async () => {
    let fails = false;
    const menus = menusPrint(printing(deliverAsk()));
    const host = await scene((program, args) => (fails ? refusedWith('no home') : menus(program, args)));
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    fails = true;
    await askChanged(host);
    assertDrawn(host, 'Waiting menus unread: queue: no home', 'Answer in its tab');
    await request(host, 'a');
    assertProof(host, 'a', 1, proofOf(null));
  });

  await t.test('after a failed watch', async () => {
    const host = await loadPanel(menusPrint(printing(deliverAsk())), {}, { lifecycle: true });
    host.agentList = blocked(1);
    host.setCache(panelCache([reviewMerge()]));
    host.refusedWatches.set(QUEUE_FOLDER, 'too many folders');
    await host.started();
    assertDrawn(host, 'Waiting menus unread: too many folders');
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    await request(host, 'a');
    assertProof(host, 'a', 1, proofOf(reviewMerge(), [], UNCONFIRMED));
  });

  // The record is what the real queue prints, so the deadline must reach the panel from there.
  await t.test("a Codex job's held question whose first answer was set aside, until its deadline", async (t) => {
    const home = temporaryFolder(t, 'herdr-queue-home-');
    const now = Date.now();
    const [created, deadline] = [now - 2000, now + 60_000];
    writeAsk(home, 't1', 1, { files: { rejected: { format: 1, reason: 'the choices are not ones it offers' } }, fields: {
      toolName: 'request_user_input', role: 'job', card: '5', terminalPid: 2401, terminalCreatedMs: created, askedAt: now - 1000, deadline,
      questions: [{ id: 'marker', ...MARKER_QUESTION }], version: DELIVER_VERSION,
    } });
    const terminals = [{ address: 't1', report: { state: 'working', app: 'codex' }, pid: 2401, created_ms: created, state: 'live' }];
    const listed = codexAnswerCommand(t, home).run('menus', terminalList(terminals));
    assert.equal(listed.status, 0, listed.stderr);
    const menus = JSON.parse(listed.stdout);
    assert.deepEqual(menus.problems, []);

    t.mock.timers.enable({ apis: ['Date'], now });
    const merge = reviewMerge({ repository: menus.items[0].repository });
    const host = await loadPanel(menusPrint(() => menus), {}, { lifecycle: true });
    host.agentList = [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX }];
    host.terminalList = terminals;
    host.setCache(panelCache([merge]));
    await host.started();
    assertDrawn(host, 'Release the panel', "Not delivered: the choices are not ones it offers. Answer in the job's tab or send again.");
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    await request(host, 'a');
    t.mock.timers.setTime(deadline);
    assert.deepEqual(shotsDrawn(host), [SHOT], 'the card stays drawn past the deadline');
    await request(host, 'b');
    assert.deepEqual(commandsRun(host), ['menus'], 'no new read ran');
    const { item } = assertProof(host, 'a', 1, proofOf(merge, [SHOT]));
    assert.deepEqual(item.agent, agentFields(1, 'working', 'codex'));
    assert.equal(item.ask.deadline, deadline, 'the record carries its deadline');
    assertProof(host, 'b', 1, proofOf(merge, [], UNCONFIRMED));
  });

  // A question about the merge, so only what the worker leaves out keeps the saved merge of the same card number away.
  await t.test("a worker's last known question beside a saved merge of the same card number", async () => {
    const host = await lostWorkerScene(relayedAsk(3, '5', [MARKER_QUESTION]), panelCache([reviewMerge()]));
    assert.deepEqual(shotsDrawn(host), []);
    await request(host, 'a');
    assertProof(host, 'a', 3, proofOf(null));
  });
});

// new behaviour (card #641, claim T1.3). Oracle: the Inbox's own problem lines, written by hand, and the plan's rule that
// one unread menu leaves the list sure while an unread worker, saved queue or project does not. The unread project's sentence
// is the exception to the drawn lines: the Inbox draws it only while nothing waits, so here the answer alone says it.
test("a partial read is answered with the Inbox's own problem lines and unsure mark", async (t) => {
  const menuLine = `Waiting menu t2/${menuAskId(2)}: ask.json is not a format 1 record`;
  const cases = [
    { why: 'one unread menu', line: menuLine, unsure: false, asks: [menuAskId(1)],
      scene: () => inboxScene({ agents: blocked(1), printed: () => ({ items: [colourAsk(1)], problems: [menuLine] }) }) },
    { why: 'an unread worker', line: 'macbook cannot be reached, so its questions were not read.', unsure: true, asks: [],
      scene: () => workerScene({ read: UNREACHED }) },
    { why: 'an unreadable saved queue', line: 'Queue cache unreadable: it is not a format 2 queue cache', unsure: true, asks: [menuAskId(1)],
      scene: () => inboxScene({ agents: blocked(1), printed: printing(colourAsk(1)), cache: { format: 1 } }) },
    { why: 'an unread project', line: 'Some projects were not read.', drawn: false, unsure: true, asks: [menuAskId(1)],
      scene: () => inboxScene({ agents: blocked(1), printed: printing(colourAsk(1)),
        cache: { ...panelCache([]), problems: ['/repos/b: the queue reader failed: not enrolled'] } }) },
  ];
  for (const { why, line, drawn = true, unsure, asks, scene } of cases) {
    await t.test(why, async () => {
      const host = await scene();
      if (drawn) assertDrawn(host, line);
      else {
        assertDrawn(host, 'Which colour do you pick?');
        const said = strings(host.render()).filter((text) => text.includes('/repos/b') || text.includes('not read'));
        assert.deepEqual(said, [], 'the Inbox draws no line for the project');
      }
      await request(host, 'a');
      const answer = answerTo(host, 'a');
      assert.deepEqual([answer.problems, answer.unsure, answer.waiting, askIdsOf(answer)], [[line], unsure, asks.length, asks]);
    });
  }
});

// new behaviour (card #641, claim T1.4), the read-only boundary: a request never starts a read, which could write the saved
// queue. Oracle: the plan's "No read starts from an answer" and its step 3. The companion deletes each answer it took, so the
// test does too and a second answer to one value cannot hide behind the first.
test('ANTI-REGRESSION: the panel answers each request once, starts no read and writes nothing unasked', async () => {
  let waiting = [];
  const host = await inboxScene({ agents: [herdrAgent('t1', 'working', 1)], printed: () => ({ items: waiting, problems: [] }) });
  host.render();
  await tick(host);
  assert.deepEqual(written(host), [], 'no request, no answer');
  waiting = [deliverAsk()];
  host.agentList = blocked(1);
  host.windowValue = { visible: false };
  assert.deepEqual(commandsRun(host), ['menus'], 'the panel has read its menus once');
  await request(host, 'a');
  assert.deepEqual([commandsRun(host), host.sets], [['menus'], []], 'the request runs no command and saves nothing');
  await host.task(() => host.render());
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'refresh'], 'the next draw reads the menus, then the queue for the review question');
  assert.deepEqual(answerTo(host, 'a'), { format: 1, waiting: 1, unsure: true, problems: ['Sessions changed and their questions were not read yet.'],
    items: [sessionItem(1, null)] });

  delete host.files[answerFile('a')];
  await tick(host);
  assert.deepEqual(written(host), [], 'the same value is answered once');

  const malformed = ['', '{', 'null', '[]', '{}', ...[5, 'b'.repeat(31), 'b'.repeat(33), `../${'b'.repeat(29)}`].map((value) => JSON.stringify({ value }))];
  for (const text of malformed) {
    host.files[REQUEST] = text;
    await tick(host);
    assert.deepEqual(written(host), [], `a malformed request is not answered: ${text}`);
  }
  await request(host, 'c');
  assert.deepEqual(askIdsOf(answerTo(host, 'c')), [menuAskId(1)], 'a new value is answered');

  delete host.files[answerFile('c')];
  await host.panel.close();
  await request(host, 'd');
  assert.deepEqual(written(host), [], 'a closed copy answers nothing');

  const checked = await loadPanel(menusPrint(printing(colourAsk(1))), {}, { lifecycle: true });
  checked.checkingValue = true;
  checked.agentList = blocked(1);
  checked.setCache(panelCache([]));
  await checked.started();
  await request(checked, 'a');
  assert.deepEqual(written(checked), [], "a copy Herdr's check loads answers nothing");
});

// new behaviour (card #641, claim T1.5). Oracle: the plan's "One live Inbox, or none". The copies share the module, and only
// the first holds the mark, so either list alone could be the wrong one.
test("ANTI-REGRESSION: two live Inbox copies answer with a refusal, never one copy's list", async () => {
  const { host, dismiss } = await unsavedMarkScene([undeliveredAsk(1), colourAsk(2)]);
  const first = host.panel;
  await dismiss();
  assert.equal(needs(host), '1 need you', 'the first copy holds the mark');
  await host.reopen();
  assert.equal(needs(host), '2 need you', 'the second copy lacks it');
  await request(host, 'a');
  await first.close();
  await request(host, 'b');
  assert.deepEqual(answerTo(host, 'a'), { format: 1, refused: 'two-inboxes' });
  assert.deepEqual(askIdsOf(answerTo(host, 'b')), [menuAskId(1), menuAskId(2)], 'the copy left alone answers with its list');
});
