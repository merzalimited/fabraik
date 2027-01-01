// herdr-queue-companion.test.mjs: the Inbox's answer to the Queue companion, the file it writes for each request, and the companion's own pairing store, desk commands, server at the desk and Tailscale checks. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import fs, { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { loadPanel, HOME, ASKS_FOLDER, queueItem, panelCache, retroItem, strings, nodesOf, nodeWithId, buttonOf, nextTurn, commandsRun,
  waitingMenu, menuAskId, herdrAgent, menusPrint, inboxScene, DELIVER_VERSION, COLOUR_QUESTION, printed, refusedWith, storedShot, flowOf,
  assertInOrder, temporaryFolder, writeAsk, codexAnswerCommand, terminalList, CODEX, realFolder, sha256, bytesUnder,
  PERMISSION } from './herdr-queue-fixtures.mjs';

// --- The panel answers the companion (card #641) ---
//
// The companion puts a fresh 32-hex value in `<home>/fabraik-companion/request.json` as `{ "value": "<32 hex>" }`; the Inbox
// answers once in `answer-<value>.json` beside it. An answer too long for one file is cut into pieces, each a JSON string in
// `answer-<value>-<n>.json` from 1, and `answer-<value>.json` then holds `{ "format": 1, "parts": <count> }`. Every expectation is written by hand from the approved plan's "the panel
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
  const read = (suffix = '') => {
    const name = `answer-${valueOf(digit)}${suffix}.json`;
    const text = host.files[`${FOLDER}/${name}`];
    assert.ok(text !== undefined, `the panel writes ${name}`);
    return JSON.parse(text);
  };
  const answer = read();
  if (!('parts' in answer)) return answer;
  return JSON.parse(Array.from({ length: answer.parts }, (_, at) => read(`-${at + 1}`)).join(''));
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
    assert.deepEqual(written(host), [answerFile('a')], 'a small answer is one file');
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

  // Three questions of nearly 1 MiB beside a second item with its screenshot.
  const longList = async () => {
    // The second is 1,040,001 bytes. Two piece boundaries fall in it, one on each side of its one-character shift, so one of them cuts a pair.
    const pairs = '\u{1F600}'.repeat(130_000);
    // The first is three bytes a character and all near the start, so a first piece of too many characters passes 1 MiB.
    const texts = ['\u754C'.repeat(346_000), `${pairs}3${pairs}`, '4'.repeat(1_040_000)];
    const large = texts.map((question, at) => colourAsk(at + 2, { questions: [{ ...COLOUR_QUESTION, question }] }));
    const host = await inboxScene({ agents: blocked(2, 1, 3, 4), printed: printing(...large, deliverAsk()), cache: panelCache([reviewMerge()]) });
    return { large, host };
  };

  await t.test('several questions of nearly 1 MiB beside a second item with its screenshot', async () => {
    const { large, host } = await longList();
    const drawn = linesOf(host);
    assert.ok(large.every((ask) => drawn.includes(ask.questions[0].question)), 'each long question is drawn whole');
    assert.deepEqual(shotsDrawn(host), [SHOT]);
    await request(host, 'a');
    const { items } = answerTo(host, 'a');
    assert.equal(written(host).at(-1), answerFile('a'), 'the file the companion waits for is written last');
    assert.equal(items.length, 4);
    for (const [at, ask] of [[0, large[0]], [2, large[1]], [3, large[2]]]) assert.ok(items[at].ask.questions[0].question === ask.questions[0].question, `item ${at} is whole`);
    assert.deepEqual([items[1].ask.askId, items[1].shots], [menuAskId(1), [SHOT]]);
  });

  await t.test('a refused piece ends the answer', async () => {
    const { host } = await longList();
    const piece = (n) => `${FOLDER}/answer-${valueOf('a')}-${n}.json`;
    host.files[piece(2)] = "another copy's piece";
    await request(host, 'a');
    assert.deepEqual(written(host).toSorted(), [piece(1), piece(2)], 'no later piece and no last file');
    assert.equal(host.files[piece(2)], "another copy's piece");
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

// --- The pairing store and the desk commands (card #641) ---
//
// Wire proof: real files and SQLite in a temporary home, with a fixed clock. Every limit is written by hand from the card and
// the approved plan's "Pairing and sessions". Recurring cost: under a second, and the two waits of one second on a held store.
//
// What `companion.mjs` provides here:
// - `openStore(home, now)`: opens `<home>/fabraik-companion/companion.db`, making the folder and file where absent. `now()` gives
//   milliseconds. It throws an Error whose message is the fixed cause. Every method is synchronous and throws while another
//   connection holds the write.
//   - `exchange(code, channel)`: the new session's 32 bytes in lowercase hex, which is the cookie's value, or null for any refusal.
//   - `use(token, channel)`: true for an accepted use, which renews the session, else false. `channel` is 'desk' or 'tailnet'.
//   - `close()`.
// - `main(args, seams)`: resolves to the exit code. Each seam has a default; used here are `env`, `output(text)`, which takes all
//   the command prints, causes included, `isTerminal`, a boolean, and `now`.
//   - `pair <name>` prints the code once, as 12 unbroken capital letters and digits.
//   - `devices` prints one line for each device still inside its 30 days, oldest first: id, name, channel, time paired and time last used, the times as
//     `toISOString()` gives them, with a tab between fields. No other line it prints holds a tab.
//   - `revoke <id|all>`: an id no device has is a refused command, exit 1 with its cause.
//   - Wrong usage exits 2 and changes nothing: an unknown command, `revoke` with no id, or a name that is not 1 to 40 letters,
//     digits, spaces, dots, underscores or hyphens.

const ON_LINUX = { skip: process.platform !== 'linux' && 'the companion runs on Linux alone' };
const [SECOND, MINUTE, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000];
const START = Date.UTC(2027, 0, 4, 9);
const loadCompanion = () => import('../../.agents/herdr/fabraik-queue/companion.mjs');

// A computer with its own empty home and its clock at START.
function computer(t, { openStore, main }) {
  const home = realFolder(t);
  const folder = join(home, 'fabraik-companion');
  const clock = { now: START };
  const now = () => clock.now;
  const open = () => {
    const store = openStore(home, now);
    t.after(() => store.close());
    return store;
  };
  const run = async (args, seams = {}) => {
    let output = '';
    const status = await main([...args, '--home', home], { env: {}, output: (text) => { output += text; }, isTerminal: true, now, ...seams });
    return { status, output };
  };
  const pair = async (name = 'phone') => {
    const { status, output } = await run(['pair', name]);
    assert.equal(status, 0, 'pair succeeds');
    const codes = codesIn(output);
    assert.equal(codes.length, 1, 'pair prints one code');
    return codes[0];
  };
  const pairedToken = async (store, name, channel) => {
    const token = store.exchange(await pair(name), channel);
    assert.match(token, /^[0-9a-f]{64}$/, 'the right code gives a session');
    return token;
  };
  return { home, folder, file: join(folder, 'companion.db'), clock, open, run, pair, pairedToken };
}
const codesIn = (output) => output.match(/\b[A-Z0-9]{12}\b/g) ?? [];
const wrongFor = (code) => `${code.startsWith('A') ? 'B' : 'A'}${code.slice(1)}`;
function tryWrong(store, code, times) {
  for (let tried = 1; tried <= times; tried++) assert.equal(store.exchange(wrongFor(code), 'desk'), null, `wrong try ${tried} is refused`);
}

// new behaviour (card #641, claim T2.1). Each case breaks a store that a command has just read, so only the break can be refused.
test('ANTI-REGRESSION: a damaged, linked or widely readable store is refused', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const modeOf = (path) => (statSync(path).mode & 0o7777).toString(8);

  await t.test('a new store is private whatever the umask', async (t) => {
    const umask = process.umask(0);
    t.after(() => process.umask(umask));
    const desk = computer(t, companion);
    await desk.pair();
    assert.deepEqual([modeOf(desk.folder), modeOf(desk.file)], ['700', '600']);
  });

  const DAMAGE = 'sentinel of a damaged store ';
  const linkTo = (path, moved) => {
    renameSync(path, moved);
    symlinkSync(moved, path);
  };
  const DAMAGED = 'The pairing store companion.db is damaged.';
  const LINKED = 'The fabraik-companion folder or its companion.db is a link. Put the real one in its place.';
  const NOT_PRIVATE = 'The fabraik-companion folder must have mode 0700 and its companion.db mode 0600.';
  const NOT_OWN = 'The fabraik-companion folder or its companion.db belongs to another account.';
  // Gives the file at `path` alone another owner in what `lstatSync` tells. The test context would restore its mock only after this
  // hook, so the hook restores it first and then gives every module the real function back.
  const giveAway = (path, t) => {
    const { lstatSync } = fs;
    const { mock } = t.mock.method(fs, 'lstatSync', (asked) => {
      const facts = lstatSync(asked);
      if (asked === path) facts.uid += 1;
      return facts;
    });
    t.after(() => {
      mock.restore();
      syncBuiltinESMExports();
    });
    syncBuiltinESMExports();
  };
  const cases = [
    { why: 'bad bytes', cause: DAMAGED, harm: ({ file }) => writeFileSync(file, DAMAGE.repeat(400)) },
    { why: 'a linked file', cause: LINKED, harm: ({ home, file }) => linkTo(file, join(home, 'moved.db')) },
    { why: 'a linked folder', cause: LINKED, harm: ({ home, folder }) => linkTo(folder, join(home, 'moved')) },
    { why: 'file 0644', cause: NOT_PRIVATE, harm: ({ file }) => chmodSync(file, 0o644) },
    { why: 'folder 0755', cause: NOT_PRIVATE, harm: ({ folder }) => chmodSync(folder, 0o755) },
    // Only root can give a file to another account, so here the account that asks changes instead.
    { why: "another account's store", cause: NOT_OWN, harm: (_desk, t) => t.mock.method(process, 'getuid', () => -1) },
    { why: "another account's file in the owner's folder", cause: NOT_OWN, harm: ({ file }, t) => giveAway(file, t) },
  ];
  for (const { why, cause, harm } of cases) {
    await t.test(why, async (t) => {
      const desk = computer(t, companion);
      await desk.pair();
      assert.equal((await desk.run(['devices'])).status, 0, 'the whole store is read');
      harm(desk, t);
      const before = readFileSync(desk.file);
      const { status, output } = await desk.run(['devices']);
      assert.equal(status, 1, 'the command refuses the store');
      assert.equal(output, `companion: ${cause}\n`, 'the command prints this cause alone');
      assert.throws(desk.open, { message: cause }, 'the store gives the same cause');
      assert.ok(readFileSync(desk.file).equals(before), 'the refused store is left as it was');
    });
  }
});

// new behaviour (card #641, claim T2.2). Each refusal stands beside the nearest exchange that is accepted.
test('ANTI-REGRESSION: a pairing code works once, expires, and is void after five wrong attempts', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const scene = async (t) => {
    const desk = computer(t, companion);
    const code = await desk.pair();
    return { desk, code, store: desk.open() };
  };
  const assertPairs = (store, code, why) => assert.match(store.exchange(code, 'desk') ?? 'refused', /^[0-9a-f]{64}$/, why);

  await t.test('accepted once', async (t) => {
    const { store, code } = await scene(t);
    const token = store.exchange(code, 'desk');
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(store.use(token, 'desk'), true, 'the session it gave is live');
    assert.equal(store.exchange(code, 'desk'), null, 'the same code again is refused');
  });

  await t.test('five minutes', async (t) => {
    const { desk, store, code } = await scene(t);
    desk.clock.now += 5 * MINUTE - 1;
    assertPairs(store, code, 'just before its five minutes end');
    const late = await desk.pair();
    desk.clock.now += 5 * MINUTE + 1;
    assert.equal(store.exchange(late, 'desk'), null, 'just after they end');
  });

  await t.test('five wrong tries', async (t) => {
    const { desk, store, code } = await scene(t);
    tryWrong(store, code, 4);
    assertPairs(store, code, 'the right code after four wrong tries');
    const second = await desk.pair();
    desk.clock.now += MINUTE + 1;
    tryWrong(store, second, 5);
    assert.equal(store.exchange(second, 'desk'), null, 'the right code after five wrong tries');
  });

  // Each new code starts its own count of wrong tries, so only the limit on all tries together can refuse here.
  await t.test('ten tries a minute', async (t) => {
    const { desk, store, code } = await scene(t);
    tryWrong(store, code, 4);
    tryWrong(store, await desk.pair(), 4);
    const third = await desk.pair();
    tryWrong(store, third, 1);
    assertPairs(store, third, 'the tenth try');
    const fourth = await desk.pair();
    desk.clock.now += 59 * SECOND;
    assert.equal(store.exchange(fourth, 'desk'), null, 'the eleventh try in the same minute');
    desk.clock.now += SECOND + 1;
    assertPairs(store, fourth, 'the same code once the minute has passed');
  });

  await t.test('output that is not a terminal', async (t) => {
    const { desk, store, code } = await scene(t);
    const before = readFileSync(desk.file);
    const { status, output } = await desk.run(['pair', 'tablet'], { isTerminal: false });
    assert.equal(status, 1);
    assert.notEqual(output, '', 'the refusal says its cause');
    assert.deepEqual(codesIn(output), [], 'no code is printed');
    assert.ok(readFileSync(desk.file).equals(before), 'no code is stored');
    assertPairs(store, code, 'the earlier code still works');
  });

  // After four wrong tries one more counted try would void the code.
  await t.test('a store another connection is writing', async (t) => {
    const { desk, store, code } = await scene(t);
    tryWrong(store, code, 4);
    const holder = new DatabaseSync(desk.file);
    t.after(() => holder.close());
    holder.exec('BEGIN IMMEDIATE');
    assert.throws(() => store.exchange(wrongFor(code), 'desk'), 'a try against a busy store is an error, not a wrong code');
    const { status, output } = await desk.run(['pair', 'tablet']);
    assert.deepEqual([status, codesIn(output)], [1, []], 'a desk command is refused and prints no code');
    holder.exec('ROLLBACK');
    assertPairs(store, code, 'the busy try was not counted and the code not replaced');
  });
});

// new behaviour (card #641, claim T2.3).
test('ANTI-REGRESSION: a session lasts 30 days from its last accepted use, on its own channel', ON_LINUX, async (t) => {
  const companion = await loadCompanion();

  await t.test('each use renews it, however soon after the last', async (t) => {
    const desk = computer(t, companion);
    const store = desk.open();
    const token = await desk.pairedToken(store, 'phone', 'tailnet');
    // Two hours after pairing, so that a store renewing at most once an hour renews at the first use and not at the second.
    const firstUse = START + 2 * HOUR;
    desk.clock.now = firstUse;
    assert.equal(store.use(token, 'tailnet'), true);
    desk.clock.now = firstUse + 20 * MINUTE;
    assert.equal(store.use(token, 'tailnet'), true);
    desk.clock.now = firstUse + 30 * DAY + 1;
    assert.equal(store.use(token, 'tailnet'), true, "just past the first use's 30 days");
  });

  await t.test('unused for 30 days', async (t) => {
    const desk = computer(t, companion);
    const store = desk.open();
    const token = await desk.pairedToken(store, 'phone', 'desk');
    desk.clock.now += 30 * DAY - 1;
    assert.equal(store.use(token, 'desk'), true, 'just inside 30 days');
    desk.clock.now += 30 * DAY + 1;
    assert.equal(store.use(token, 'desk'), false, 'just past 30 days');
    assert.equal(store.use(token, 'desk'), false, 'the refused use did not renew it');
  });

  for (const [own, other] of [['desk', 'tailnet'], ['tailnet', 'desk']]) {
    await t.test(`a ${own} session on the ${other} channel`, async (t) => {
      const desk = computer(t, companion);
      const store = desk.open();
      const token = await desk.pairedToken(store, 'phone', own);
      desk.clock.now += 20 * DAY;
      assert.equal(store.use(token, other), false);
      desk.clock.now = START + 30 * DAY - 1;
      assert.equal(store.use(token, own), true, 'its own channel is still accepted');
      desk.clock.now += 20 * DAY;
      assert.equal(store.use(token, other), false);
      desk.clock.now += 10 * DAY + 1;
      assert.equal(store.use(token, own), false, 'the refused uses did not renew it');
    });
  }
});

// new behaviour (card #641, claim T2.4), a secrecy boundary: a copy of the store opens nothing.
test('ANTI-REGRESSION: the desk lists and revokes devices, and nothing stored can authenticate', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const encodings = (/** @type {Uint8Array} */ bytes) => ['hex', 'base64', 'base64url'].map((encoding) => Buffer.from(bytes).toString(/** @type {BufferEncoding} */ (encoding)));
  // The SHA-256 hash of a token, whether taken of its text or of its bytes, in each encoding.
  const hashesOf = (token) => [token, Buffer.from(token, 'hex')].flatMap((form) => encodings(Buffer.from(sha256(form), 'hex')));
  // Each text or byte value any table holds, as the texts a cookie could carry.
  const storedTexts = (file) => {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
      const values = tables.flatMap(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()).flatMap((row) => Object.values(row));
      return values.flatMap((value) => (typeof value === 'string' ? [value] : value instanceof Uint8Array ? encodings(value) : []));
    } finally {
      database.close();
    }
  };
  // Every file SQLite keeps in the folder, a journal included, must hold `present` and none of the forms of `secret`.
  const assertNotStored = (folder, secret, present, why) => {
    const bytes = Buffer.concat(readdirSync(folder).map((name) => readFileSync(join(folder, name))));
    assert.ok(bytes.includes(present), 'the search finds what the store does hold');
    for (const form of secret) assert.ok(!bytes.includes(form), why);
  };

  await t.test('devices and revoke', async (t) => {
    const desk = computer(t, companion);
    const store = desk.open();
    const phone = await desk.pairedToken(store, 'phone', 'tailnet');
    desk.clock.now += MINUTE;
    const laptop = await desk.pairedToken(store, 'laptop 2', 'desk');
    desk.clock.now += HOUR;
    assert.equal(store.use(phone, 'tailnet'), true);

    const { status, output } = await desk.run(['devices']);
    assert.equal(status, 0);
    const rows = output.split('\n').filter((line) => line.includes('\t')).map((line) => line.split('\t'));
    assert.deepEqual(rows.map(([, ...fields]) => fields), [
      ['phone', 'tailnet', '2027-01-04T09:00:00.000Z', '2027-01-04T10:01:00.000Z'],
      ['laptop 2', 'desk', '2027-01-04T09:01:00.000Z', '2027-01-04T09:01:00.000Z'],
    ]);
    for (const secret of [phone, laptop].flatMap((token) => [token, ...hashesOf(token)])) assert.ok(!output.includes(secret), 'no token or hash is printed');

    const [[phoneId], [laptopId]] = rows;
    assert.ok(phoneId !== '' && laptopId !== '' && phoneId !== laptopId, 'each device has its own id');
    assert.equal((await desk.run(['revoke', phoneId])).status, 0);
    assert.equal(store.use(phone, 'tailnet'), false, 'the revoked device is refused at its next use');
    assert.equal(store.use(laptop, 'desk'), true, 'the other device is not');
    assert.equal((await desk.run(['revoke', 'all'])).status, 0);
    assert.equal(store.use(laptop, 'desk'), false, 'revoke all refuses the rest');
    const after = await desk.run(['devices']);
    assert.deepEqual([after.status, after.output.includes('\t')], [0, false], 'no device is listed');
  });

  await t.test('a device whose 30 days have passed is not listed', async (t) => {
    const desk = computer(t, companion);
    const store = desk.open();
    await desk.pairedToken(store, 'phone', 'tailnet');
    desk.clock.now += 20 * DAY;
    await desk.pairedToken(store, 'laptop', 'desk');
    const listed = async () => {
      const { status, output } = await desk.run(['devices']);
      assert.equal(status, 0);
      return output.split('\n').filter((line) => line.includes('\t')).map((line) => line.split('\t')[1]);
    };
    desk.clock.now = START + 30 * DAY - 1;
    assert.deepEqual(await listed(), ['phone', 'laptop'], 'both are inside their 30 days');
    desk.clock.now = START + 30 * DAY + 1;
    assert.deepEqual(await listed(), ['laptop'], 'the phone is past its own');
  });

  await t.test('a command that changes nothing says so', async (t) => {
    const desk = computer(t, companion);
    const store = desk.open();
    const phone = await desk.pairedToken(store, 'phone', 'desk');
    const gone = (await desk.run(['devices'])).output.split('\n').find((line) => line.includes('\t'))?.split('\t')[0] ?? '';
    assert.equal((await desk.run(['revoke', gone])).status, 0, 'an id a device has is revoked');
    assert.equal(store.use(phone, 'desk'), false);
    const longest = `Ab9 ._-${'x'.repeat(33)}`;
    const laptop = await desk.pairedToken(store, longest, 'desk');
    assert.ok((await desk.run(['devices'])).output.includes(`\t${longest}\t`), 'a 40-character name of every allowed kind is kept whole');

    const refused = await desk.run(['revoke', gone]);
    assert.equal(refused.status, 1, 'an id no device has is refused');
    assert.notEqual(refused.output.trim(), '', 'the refusal says its cause');
    assert.equal(store.use(laptop, 'desk'), true, 'the paired device is still accepted');

    const code = await desk.pair('tablet');
    for (const name of ['', 'x'.repeat(41), 'my\tphone', 'my<phone']) {
      const { status, output } = await desk.run(['pair', name]);
      assert.deepEqual([status, codesIn(output)], [2, []], `the name ${JSON.stringify(name)} is wrong usage and prints no code`);
    }
    for (const args of [['unlock'], ['revoke']]) assert.equal((await desk.run(args)).status, 2, `"${args[0]}" alone is wrong usage`);
    assert.equal(store.use(laptop, 'desk'), true, 'wrong usage revokes nothing');
    assert.match(store.exchange(code, 'desk') ?? 'refused', /^[0-9a-f]{64}$/, 'the earlier code still pairs');
  });

  await t.test('what the store holds', async (t) => {
    const desk = computer(t, companion);
    const code = await desk.pair('phone');
    const codeForms = [code, code.toLowerCase(), ...encodings(Buffer.from(code))];
    assertNotStored(desk.folder, codeForms, 'phone', 'the raw code is not stored before the exchange');
    const store = desk.open();
    const token = store.exchange(code, 'desk');
    assert.match(token, /^[0-9a-f]{64}$/);
    assertNotStored(desk.folder, codeForms, 'phone', 'the raw code is not stored after the exchange');
    const raw = Buffer.from(token, 'hex');
    assertNotStored(desk.folder, [raw, ...encodings(raw), ...encodings(Buffer.from(token))], 'phone', 'the raw token is not stored');

    const stored = storedTexts(desk.file);
    const hashes = hashesOf(token);
    assert.ok(stored.some((text) => hashes.includes(text)), "the store holds the token's hash");
    for (const text of stored) assert.equal(store.use(text, 'desk'), false, 'a stored value sent as a cookie is refused');
    assert.equal(store.use(token, 'desk'), true, 'the token itself is accepted');
  });
});

// new behaviour (card #641, claim T2.3). How long a comparison takes shows in no answer, so this reads the source.
test('ANTI-REGRESSION: a stored hash is compared only in constant time', async (t) => {
  // The parser is a development package, which an installed copy may lack.
  let espree;
  try {
    espree = await import('espree');
  } catch {
    t.skip('espree is not installed, so the source structure check cannot run here');
    return;
  }
  const source = readFileSync(COMPANION, 'utf8');
  const nodes = /** @type {any[]} */ ([]); // any because espree's nodes are untyped
  JSON.stringify(espree.parse(source, { ecmaVersion: 'latest', sourceType: 'module', range: true }), (_key, value) => {
    if (typeof value?.type === 'string') nodes.push(value);
    return value;
  });
  const textOf = ({ range }) => source.slice(...range);
  const named = (node) => node.name ?? node.value;

  const comparisons = nodes.filter(({ type, callee }) => type === 'CallExpression' && textOf(callee) === 'timingSafeEqual');
  assert.deepEqual(comparisons.map((call) => call.arguments.map(textOf)), [['waiting.hash', 'hashOf(code)'], ['row.hash', 'hash']],
    "the waiting code's hash and a session row's hash each go through timingSafeEqual");
  assert.deepEqual(nodes.filter(({ type, property }) => type === 'MemberExpression' && named(property) === 'hash').map(textOf), ['waiting.hash', 'row.hash'],
    'neither hash is read anywhere else');
  const store = nodes.find(({ type, id }) => type === 'FunctionDeclaration' && id.name === 'openStore');
  const isInStore = ({ range: [start, end] }) => start >= store.range[0] && end <= store.range[1];
  const taken = nodes.filter((node) => node.type === 'ObjectPattern' && isInStore(node)).flatMap(({ properties }) => properties.map(({ key }) => key && named(key)));
  assert.ok(!taken.includes('hash'), 'nor taken out of a row by a pattern');
  const texts = nodes.flatMap(({ type, value }) => (type === 'Literal' ? [value] : type === 'TemplateElement' ? [value.cooked] : []));
  assert.deepEqual(texts.filter((text) => /\bhash\b|\bSELECT \*/i.test(text) && !/^\s*(CREATE TABLE|INSERT INTO) /.test(text)),
    ['SELECT hash, name FROM code WHERE made > ? AND wrong < ?', 'SELECT id, hash FROM device WHERE channel = ? AND used > ?'],
    'the database gives each hash to one comparison and compares none itself');
});

// --- The server at the desk (card #641) ---
//
// `decide` runs in process; the rest is wire proof, with real files and a server on a free port of 127.0.0.1. Every rule, header,
// cookie and text is written by hand from the card's item 4 and the approved plan's "Which requests are accepted", "Same items" and
// "Pairing and sessions". Requests go through `node:http`, because `fetch` lets no test set Host or Sec-Fetch-Site. Recurring cost:
// under a second, one second on a held store and one real process.
//
// What `companion.mjs` adds here:
// - `decide({ method, url, headers }, known)`: the whole policy, in the shape Node gives a request. `known` is `{ port, use }`: the
//   port listened on, and the store's `use(token, channel)`, called only once every other check has passed. It returns
//   `{ route, channel }` for an accepted request, with the session's `token` on 'links', 'inbox' and 'screenshot' and the
//   screenshot's `hash`; or `{ status }` and no `route` for a refused one. Routes: 'form', 'links', 'pair', 'inbox', 'screenshot'.
// - `askPanel(folder, { wait })`: the companion's one asker for that `fabraik-companion` folder, as `{ ask(), close() }`. `ask()`
//   resolves to the panel's parsed answer or rejects with an Error whose message is the fixed cause. It looks for the answer after
//   each `wait(50)` and gives up once those add up to 3 seconds. `close()` resolves once late answers to its own values are removed.
// - `openShot(home, hash, answer, now, read)`: resolves to `{ bytes, type }`, or to null for every refusal. `read(handle)` takes the
//   `node:fs/promises` file handle.
// - `main(['serve'])` resolves to the exit code once the server has ended. Beside slice 2's `env`, `output` and `now` it reads
//   `port` (0 takes a free one), `wait` as above, `log(line)`, and `signal`, an AbortSignal that stops it with exit 0 and closes every
//   connection. Once it listens it prints the one line `Listening on http://127.0.0.1:<port>`.
//   - A log line is `<toISOString() time> <route> <status>`, then a fixed reason code where refused, logged only after the reply was ended.
//   - Replies: 200 HTML for the form, which posts `code` to `/pair`, and for the links, whose only links are `/api/inbox` and
//     `/api/screenshots/<hash>`; 303 to `/` for a pairing; 200 JSON, the panel's answer whole; 200 and the bytes of a screenshot.
//     403 for a wrong code, 413 for a pairing body over 1 KiB, which is no try, 404 for a screenshot not served, and 503 whose text
//     is the cause alone for a panel or store that cannot answer.

const DID_NOT_ANSWER = "Herdr's Inbox did not answer. Open Herdr and show the Inbox.";
const COULD_NOT_BE_READ = "Herdr's Inbox gave an answer that could not be read. Try again.";
const TWO_INBOXES = 'Two Inboxes are open in Herdr. Close one.';
const EXCHANGE_FAILED = "The files that carry the Inbox's answer could not be read or changed.";
const STORE_BUSY = 'The pairing store is busy. Try again.';
const COMPANION = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/companion.mjs', import.meta.url));
const MAX_SHOT = 8 * 1024 * 1024;

// The panel's answer in the shape slice 1 proves, and an item of it that names `shots`.
const panelAnswer = (...items) => ({ format: 1, waiting: items.length, unsure: false, problems: [], items });
const naming = (shots, fields = {}) => sessionItem(1, asRead(deliverAsk(1, fields)), { merge: asRead(reviewMerge({ screenshots: shots })), shots });

// Herdr's Inbox as the companion sees it. It looks at each wait of the companion, so no case waits by the clock, and writes what
// `reply(look)` returns, where `look` counts the looks since the present value was first seen.
function inboxStandIn(folder) {
  const requested = () => {
    try {
      return JSON.parse(readFileSync(join(folder, 'request.json'), 'utf8')).value;
    } catch {
      return undefined;
    }
  };
  let looks = 0;
  const inbox = { reply: (/** @type {number} */ _look) => /** @type {string | undefined} */ (undefined), values: /** @type {string[]} */ ([]), waited: 0,
    fileOf: (value) => join(folder, `answer-${value}.json`),
    answers: (answer) => { inbox.reply = (look) => (look === 1 ? JSON.stringify(answer) : undefined); },
    async wait(ms) {
      inbox.waited += ms;
      await nextTurn();
      const value = requested();
      if (typeof value !== 'string') return;
      if (value !== inbox.values.at(-1)) {
        inbox.values.push(value);
        looks = 0;
      }
      looks += 1;
      const text = inbox.reply(looks);
      if (text !== undefined) writeFileSync(inbox.fileOf(value), text);
    } };
  return inbox;
}

// Stores `bytes` as the panel stores a screenshot, and gives its name.
function storeShot(home, bytes, extension = 'png') {
  const hash = sha256(bytes);
  const path = `fabraik-queue/shots/${hash}.${extension}`;
  mkdirSync(join(home, 'fabraik-queue', 'shots'), { recursive: true });
  writeFileSync(join(home, path), bytes);
  return { hash, path, file: join(home, path) };
}

const TAILNET_NAME = 'computer.example.ts.net';
const OWNER = 'owner@example.com';
// Tailscale's commands as the companion runs them, by default on a safe computer with nothing exposed. `self` changes fields of
// this computer's record, and `serve` is the Serve setting, or a function that gives the command's text or throws its failure.
function tailscaleStandIn({ self = {}, serve = {} } = /** @type {{ self?: object, serve?: unknown }} */ ({})) {
  const standIn = { self, serve, asked: /** @type {string[]} */ ([]), run: async (args) => {
    const command = args.join(' ');
    standIn.asked.push(command);
    if (command === 'status --json --peers=false') {
      return JSON.stringify({ Self: { DNSName: `${TAILNET_NAME}.`, UserID: 11, CapMap: { https: null }, ...standIn.self },
        User: { 11: { ID: 11, LoginName: OWNER, DisplayName: 'Owner' } } });
    }
    assert.equal(command, 'serve status --json', 'no other Tailscale command runs');
    return typeof standIn.serve === 'function' ? standIn.serve() : JSON.stringify(standIn.serve);
  } };
  return standIn;
}

// Starts `serve` and waits until it listens or ends; the test's end stops it, a failed assertion included. Unless `seams` says
// otherwise, Tailscale is the safe stand-in and the repeating timer never fires.
async function startServe(t, { main }, desk, seams = {}) {
  const stop = new AbortController();
  const inbox = inboxStandIn(desk.folder);
  const server = { inbox, log: /** @type {string[]} */ ([]), output: '', port: 0, status: /** @type {number | undefined} */ (undefined), stop: () => { stop.abort(); return ended; } };
  const { promise: listening, resolve } = Promise.withResolvers();
  const output = (text) => {
    server.output += text;
    const [, port] = /^Listening on http:\/\/127\.0\.0\.1:(\d+)$/m.exec(server.output) ?? [];
    if (port) resolve(Number(port));
  };
  const ended = main(['serve', '--home', desk.home], { env: {}, output, now: () => desk.clock.now, port: 0, wait: inbox.wait,
    log: (line) => { server.log.push(line); }, signal: stop.signal,
    tailscale: tailscaleStandIn().run, every: () => () => {}, ...seams });
  t.after(server.stop);
  await Promise.race([listening.then((port) => { server.port = port; }), ended.then((status) => { server.status = status; })]);
  return server;
}
async function listeningServe(t, companion, desk, seams = {}) {
  const server = await startServe(t, companion, desk, seams);
  assert.notEqual(server.port, 0, `serve listens; it ended with exit ${server.status}`);
  return server;
}

const EVERY_REPLY = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'", 'referrer-policy': 'same-origin',
};
// Sends one request on its own connection, with the Host a browser at the desk sends unless `headers` gives another.
async function send(port, method, path, headers = {}, { body = '', address = '127.0.0.1' } = {}) {
  const reply = await new Promise((resolve, reject) => {
    const sent = httpRequest({ host: address, port, method, path, agent: false, headers: { host: `127.0.0.1:${port}`, ...headers } }, (received) => {
      const chunks = /** @type {Buffer[]} */ ([]);
      received.on('data', (chunk) => chunks.push(chunk));
      received.on('error', reject);
      received.on('end', () => {
        const bytes = Buffer.concat(chunks);
        resolve({ status: received.statusCode, headers: received.headers, bytes, text: bytes.toString('utf8') });
      });
    });
    sent.on('error', reject);
    sent.end(body);
  });
  for (const [name, value] of Object.entries(EVERY_REPLY)) assert.equal(reply.headers[name], value, `${method} ${path} answers ${reply.status} with ${name}`);
  return reply;
}
const sendCode = (port, code, body = `code=${code}`) => send(port, 'POST', '/pair',
  { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' }, { body });
const deskCookie = (token) => `fabraik-companion=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`;
// Pairs through the form's own request and gives the token of the cookie it sets.
async function pairThrough(server, code) {
  const reply = await sendCode(server.port, code);
  assert.deepEqual([reply.status, reply.headers.location], [303, '/'], 'the right code pairs and goes to the links');
  const [, token] = /^fabraik-companion=([0-9a-f]{64});/.exec(reply.headers['set-cookie']?.[0] ?? '') ?? [];
  assert.ok(token, 'the pairing sets a session cookie');
  assert.deepEqual(reply.headers['set-cookie'], [deskCookie(token)]);
  return token;
}
const sessionOf = (token) => ({ 'sec-fetch-site': 'same-origin', cookie: `fabraik-companion=${token}` });

// new behaviour (card #641, claim T3.1), in process. Each refusal changes one thing of a request accepted just before.
test('ANTI-REGRESSION: the companion refuses every desk request that lacks one required proof', ON_LINUX, async () => {
  const companion = await loadCompanion();
  const TOKEN = 'a'.repeat(64);
  const HASH = 'b'.repeat(64);
  const DESK = 'http://127.0.0.1:27641';
  const host = '127.0.0.1:27641';
  const cookie = `fabraik-companion=${TOKEN}`;
  let uses = 0;
  const known = { port: 27641, use: (token, channel) => {
    uses += 1;
    return token === TOKEN && channel === 'desk';
  } };
  const FORM = { method: 'GET', url: '/', headers: { host, 'sec-fetch-site': 'none' } };
  const LINKS = { method: 'GET', url: '/', headers: { host, 'sec-fetch-site': 'same-origin', cookie } };
  const PAIR = { method: 'POST', url: '/pair', headers: { host, origin: DESK, 'sec-fetch-site': 'same-origin' } };
  const INBOX = { method: 'GET', url: '/api/inbox', headers: { host, 'sec-fetch-site': 'same-origin', cookie } };
  const SHOT_READ = { method: 'GET', url: `/api/screenshots/${HASH}`, headers: { host, 'sec-fetch-site': 'same-origin', cookie } };
  const ALL = [FORM, LINKS, PAIR, INBOX, SHOT_READ];
  // `headers` with an undefined value are left out.
  const changed = (request, { headers = {}, ...fields }) => ({ ...request, ...fields,
    headers: Object.fromEntries(Object.entries({ ...request.headers, ...headers }).filter(([, value]) => value !== undefined)) });
  const decided = (request, change = {}) => companion.decide(changed(request, change), known);
  const assertRefused = (request, change, status) => {
    const why = `${request.method} ${request.url} with ${JSON.stringify(change)}`;
    const before = uses;
    const decision = decided(request, change);
    assert.deepEqual([decision.status, decision.route], [status, undefined], why);
    if (status !== 401) assert.equal(uses, before, `${why} is refused before the session is used`);
  };

  const links = { route: 'links', channel: 'desk', token: TOKEN };
  assert.deepEqual(decided(FORM), { route: 'form', channel: 'desk' });
  assert.deepEqual(decided(LINKS), links);
  assert.deepEqual(decided(LINKS, { headers: { 'sec-fetch-site': 'none' } }), links, 'an address typed by the owner');
  assert.deepEqual(decided(PAIR), { route: 'pair', channel: 'desk' });
  assert.deepEqual(decided(INBOX), { route: 'inbox', channel: 'desk', token: TOKEN });
  assert.deepEqual(decided(INBOX, { headers: { origin: DESK } }), { route: 'inbox', channel: 'desk', token: TOKEN }, 'its own Origin');
  assert.deepEqual(decided(INBOX, { headers: { cookie: `other=1; ${cookie}` } }), { route: 'inbox', channel: 'desk', token: TOKEN }, 'beside another cookie');
  assert.deepEqual(decided(SHOT_READ), { route: 'screenshot', channel: 'desk', token: TOKEN, hash: HASH });

  for (const request of ALL) {
    for (const wrong of ['localhost:27641', 'computer.example.ts.net', '127.0.0.1:27642', '127.0.0.1', undefined]) assertRefused(request, { headers: { host: wrong } }, 403);
    for (const mark of ['x-forwarded-host', 'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-other', 'tailscale-user-login', 'tailscale-funnel-request', 'tailscale-other']) {
      assertRefused(request, { headers: { [mark]: host } }, 403);
    }
    for (const origin of ['http://127.0.0.1:3000', 'http://localhost:27641', 'https://127.0.0.1:27641', 'null']) assertRefused(request, { headers: { origin } }, 403);
  }
  // What Tailscale Serve sends for the owner, which slice 4 accepts only where `known` names the computer and its owner.
  assertRefused(INBOX, { headers: { host: 'computer.example.ts.net', 'x-forwarded-host': 'computer.example.ts.net', 'x-forwarded-proto': 'https',
    'tailscale-user-login': 'owner@example.com', cookie: `__Host-${cookie}` } }, 403);
  assertRefused(PAIR, { headers: { origin: undefined } }, 403);
  for (const request of [PAIR, INBOX, SHOT_READ]) {
    for (const site of ['same-site', 'cross-site', 'none', undefined]) assertRefused(request, { headers: { 'sec-fetch-site': site } }, 403);
  }
  for (const site of ['same-site', 'cross-site', undefined]) {
    assert.deepEqual(decided(LINKS, { headers: { 'sec-fetch-site': site } }), { route: 'form', channel: 'desk' }, `the links page from ${site} is the form`);
  }
  for (const wrong of [undefined, `${cookie}; ${cookie}`, `fabraik-companion=${'c'.repeat(64)}`, 'fabraik-companion=', `__Host-${cookie}`]) {
    for (const request of [INBOX, SHOT_READ]) assertRefused(request, { headers: { cookie: wrong } }, 401);
    assert.deepEqual(decided(LINKS, { headers: { cookie: wrong } }), { route: 'form', channel: 'desk' }, `the links page with the cookie ${wrong} is the form`);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) for (const request of [FORM, INBOX, SHOT_READ]) assertRefused(request, { method }, 405);
  for (const method of ['GET', 'PUT']) assertRefused(PAIR, { method }, 405);
  for (const url of ['/other', '/api', '/api/inbox/', '/api/screenshots/', `/api/screenshots/${HASH.slice(1)}`, `/api/screenshots/${HASH}.png`]) assertRefused(INBOX, { url }, 404);
});

// new behaviour (card #641, claim T3.2).
test('ANTI-REGRESSION: the companion uses only the answer to its own request and deletes only its own files', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const ANSWER = panelAnswer(naming([SHOT]));
  const scene = (t) => {
    const folder = realFolder(t);
    const inbox = inboxStandIn(folder);
    const panel = companion.askPanel(folder, { wait: inbox.wait });
    const answersLeft = () => readdirSync(folder).filter((name) => name.startsWith('answer-')).sort();
    return { folder, inbox, panel, answersLeft };
  };
  const assertSettled = ({ folder, answersLeft }, left = []) => {
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'request.json'), 'utf8')), {}, 'nothing is asked any more');
    assert.deepEqual(answersLeft(), left, 'the answers left in the folder');
  };

  await t.test('its own answer, each time to a fresh value', async (t) => {
    const s = scene(t);
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER);
    assertSettled(s);
    const later = panelAnswer();
    s.inbox.answers(later);
    assert.deepEqual(await s.panel.ask(), later);
    assertSettled(s);
    assert.equal(new Set(s.inbox.values).size, 2, 'the second request has its own value');
    for (const value of s.inbox.values) assert.match(value, /^[0-9a-f]{32}$/);
  });

  await t.test('a plan ask and a permission ask, which hold no questions', async (t) => {
    const s = scene(t);
    const plan = asRead(waitingMenu(1, { kind: 'plan', toolName: 'ExitPlanMode', plan: 'Build it.', questions: undefined }));
    const permission = asRead(waitingMenu(2, PERMISSION));
    for (const ask of [plan, permission]) assert.ok(!('questions' in ask), `the ${ask.kind} ask has no questions field`);
    const answer = panelAnswer(sessionItem(1, plan), sessionItem(2, permission));
    s.inbox.answers(answer);
    assert.deepEqual(await s.panel.ask(), answer);
    assertSettled(s);
  });

  await t.test('a half-written answer is waited for', async (t) => {
    const s = scene(t);
    const text = JSON.stringify(ANSWER);
    s.inbox.reply = (look) => ({ 1: '', 2: text.slice(0, 40), 5: text })[look];
    assert.deepEqual(await s.panel.ask(), ANSWER);
    assertSettled(s);
  });

  await t.test('callers during an exchange share the next one', async (t) => {
    const s = scene(t);
    /** @type {Promise<unknown>[]} */
    const late = [];
    s.inbox.reply = (look) => {
      if (look !== 1) return undefined;
      if (s.inbox.values.length === 1) late.push(s.panel.ask(), s.panel.ask());
      return JSON.stringify(panelAnswer(...s.inbox.values.map(() => ANSWER.items[0])));
    };
    assert.equal((await s.panel.ask()).waiting, 1);
    assert.deepEqual((await Promise.all(late)).map((answer) => /** @type {{ waiting: number }} */ (answer).waiting), [2, 2], 'neither takes the answer already on its way');
    assert.equal(s.inbox.values.length, 2, 'the two share one exchange');
    assertSettled(s);
  });

  await t.test('no answer, and a damaged one, after three seconds', async (t) => {
    const s = scene(t);
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    assert.equal(s.inbox.waited, 3000);
    assertSettled(s);
    s.inbox.reply = (look) => (look === 1 ? 'sentinel' : undefined);
    await assert.rejects(s.panel.ask(), { message: COULD_NOT_BE_READ });
    assert.equal(s.inbox.waited, 6000);
    assertSettled(s);
  });

  await t.test('a refusal, and an answer of the wrong shape, at once', async (t) => {
    const s = scene(t);
    s.inbox.answers({ format: 1, refused: 'two-inboxes' });
    await assert.rejects(s.panel.ask(), { message: TWO_INBOXES });
    const [item] = ANSWER.items;
    const besideQuestions = (questions) => panelAnswer(item, { ...item, ask: { ...item.ask, questions } });
    for (const wrong of [{ format: 1, refused: 'sentinel' }, null, [], {}, { ...ANSWER, format: 2 }, { ...ANSWER, items: {} }, { ...ANSWER, items: [null] },
      { ...ANSWER, refused: 'sentinel' }, besideQuestions({}), besideQuestions([null]), besideQuestions([{}]),
      { ...panelAnswer(), waiting: -1 }, { ...ANSWER, waiting: 2 }, { ...ANSWER, waiting: 0 }]) {
      s.inbox.answers(wrong);
      await assert.rejects(s.panel.ask(), { message: COULD_NOT_BE_READ }, JSON.stringify(wrong));
    }
    assert.equal(s.inbox.waited, 15 * 50, 'each of the fifteen is settled at its first look');
    assertSettled(s);
  });

  await t.test('a count below its items, as for a session that a stopped job names', async (t) => {
    const s = scene(t);
    const [item] = ANSWER.items;
    const answer = { ...panelAnswer(item, item), waiting: 1 };
    s.inbox.answers(answer);
    assert.deepEqual(await s.panel.ask(), answer);
    assertSettled(s);
  });

  await t.test('a late answer is removed, unread, at the next exchange or at the close', async (t) => {
    const s = scene(t);
    const answerLate = () => writeFileSync(s.inbox.fileOf(s.inbox.values.at(-1)), JSON.stringify(panelAnswer()));
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    answerLate();
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER, 'the late answer is not used');
    assertSettled(s);
    s.inbox.reply = () => undefined;
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    answerLate();
    await s.panel.close();
    assertSettled(s);
  });

  await t.test("an earlier run's answer is neither read nor removed", async (t) => {
    const s = scene(t);
    const earlier = `answer-${'f'.repeat(32)}.json`;
    const text = JSON.stringify(panelAnswer());
    writeFileSync(join(s.folder, earlier), text);
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER);
    await s.panel.close();
    assertSettled(s, [earlier]);
    assert.equal(readFileSync(join(s.folder, earlier), 'utf8'), text);
  });

  // An answer in three pieces as their files hold it. The first cut is inside a surrogate pair.
  const LONG = { ...ANSWER, problems: ['\u{1F600}'] };
  const text = JSON.stringify(LONG);
  const cut = text.indexOf('\u{1F600}') + 1;
  const PIECES = [text.slice(0, cut), text.slice(cut, cut + 40), text.slice(cut + 40)].map((piece) => JSON.stringify(piece));
  const pieceName = (value, n) => `answer-${value}-${n}.json`;
  // Writes each piece there is, the first as number `from`.
  const writePieces = (folder, value, pieces, from = 1) => {
    for (const [at, piece] of pieces.entries()) if (piece !== undefined) writeFileSync(join(folder, pieceName(value, from + at)), piece);
  };
  const answersInPieces = ({ folder, inbox }, pieces, /** @type {unknown} */ parts = 3) => {
    inbox.reply = (look) => {
      if (look !== 1) return undefined;
      writePieces(folder, inbox.values.at(-1), pieces);
      return JSON.stringify({ format: 1, parts });
    };
  };

  await t.test('an answer in three pieces', async (t) => {
    const s = scene(t);
    answersInPieces(s, PIECES);
    assert.deepEqual(await s.panel.ask(), LONG);
    assertSettled(s);
  });

  await t.test('pieces that give no whole answer, at once', async (t) => {
    const [first, second, third] = PIECES;
    // Joined as it stands, the number would complete the answer.
    const numberInside = [JSON.stringify('{"format":'), '1', JSON.stringify(text.slice('{"format":1'.length))];
    /** @type {[string, (string | undefined)[], unknown?][]} */
    const rows = [['a missing piece', [first, undefined, third]], ['a damaged piece', [first, second.slice(0, -1), third]], ['a piece that is not a string', numberInside],
      ...[0, -1, 'x', null, '3', 3.5].map((parts) => /** @type {[string, string[], unknown]} */ ([`a count of ${JSON.stringify(parts)}`, PIECES, parts])),
      // The first piece alone is a whole answer, so only the count is wrong.
      ...[1, true].map((parts) => /** @type {[string, string[], unknown]} */ ([`a count of ${parts}`, [JSON.stringify(text)], parts]))];
    for (const [why, pieces, parts] of rows) {
      await t.test(why, async (t) => {
        const s = scene(t);
        answersInPieces(s, pieces, parts);
        await assert.rejects(s.panel.ask(), { message: COULD_NOT_BE_READ });
        assert.equal(s.inbox.waited, 50, 'refused at the first look');
        assertSettled(s);
      });
    }
  });

  await t.test("an earlier request's piece never fills a gap", async (t) => {
    const s = scene(t);
    const earlier = 'f'.repeat(32);
    writePieces(s.folder, earlier, [PIECES[1]], 2);
    answersInPieces(s, [PIECES[0], undefined, PIECES[2]]);
    await assert.rejects(s.panel.ask(), { message: COULD_NOT_BE_READ });
    assert.equal(s.inbox.waited, 50, 'refused at the first look');
    assertSettled(s, [pieceName(earlier, 2)]);
    assert.equal(readFileSync(join(s.folder, pieceName(earlier, 2)), 'utf8'), PIECES[1]);
  });

  await t.test("a timed-out request's pieces are never used for the next one", async (t) => {
    const s = scene(t);
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    const [late] = s.inbox.values;
    const older = JSON.stringify(ANSWER);
    writePieces(s.folder, late, [older.slice(0, 40), older.slice(40, 80), older.slice(80)].map((piece) => JSON.stringify(piece)));
    answersInPieces(s, PIECES);
    assert.deepEqual(await s.panel.ask(), LONG, 'the answer comes from its own pieces');
    assertSettled(s);
  });

  await t.test('pieces written after the timeout are removed, those written later still too', async (t) => {
    const s = scene(t);
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    const [late] = s.inbox.values;
    writePieces(s.folder, late, PIECES.slice(0, 2));
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER);
    assertSettled(s);
    writePieces(s.folder, late, PIECES.slice(2), 3);
    writeFileSync(s.inbox.fileOf(late), JSON.stringify({ format: 1, parts: 3 }));
    assert.deepEqual(await s.panel.ask(), ANSWER);
    assertSettled(s);
  });

  await t.test("an earlier run's pieces stay", async (t) => {
    const s = scene(t);
    const earlier = 'f'.repeat(32);
    writePieces(s.folder, earlier, PIECES);
    await assert.rejects(s.panel.ask(), { message: DID_NOT_ANSWER });
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER);
    await s.panel.close();
    const names = [1, 2, 3].map((n) => pieceName(earlier, n));
    assertSettled(s, names);
    assert.deepEqual(names.map((name) => readFileSync(join(s.folder, name), 'utf8')), PIECES);
  });

  await t.test('a file that cannot be read or removed', async (t) => {
    const s = scene(t);
    s.inbox.reply = (look) => {
      if (look === 1) mkdirSync(s.inbox.fileOf(s.inbox.values.at(-1)));
      return undefined;
    };
    await assert.rejects(s.panel.ask(), { message: EXCHANGE_FAILED });
    rmSync(s.inbox.fileOf(s.inbox.values.at(-1)), { recursive: true });
    s.inbox.answers(ANSWER);
    assert.deepEqual(await s.panel.ask(), ANSWER);
    assertSettled(s);
  });
});

// new behaviour (card #641, claim T3.3). Each case first serves the screenshot, so only its one change can be refused.
test('ANTI-REGRESSION: a screenshot is served only while a waiting item names it and its bytes match', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const PICTURE = Buffer.from('a made-up picture');
  const open = (home, shot, answer = panelAnswer(naming([shot.path]))) => companion.openShot(home, shot.hash, answer, () => START);
  const assertServed = async (opened, bytes, type = 'image/png') => {
    const shot = await opened;
    assert.ok(shot, 'the screenshot is served');
    assert.ok(Buffer.from(shot.bytes).equals(bytes), 'with its own bytes');
    assert.equal(shot.type, type);
  };

  await t.test('its bytes and type', async (t) => {
    const home = realFolder(t);
    for (const [extension, type] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp']]) {
      const bytes = Buffer.from(`a made-up ${extension}`);
      await assertServed(open(home, storeShot(home, bytes, extension)), bytes, type);
    }
  });

  await t.test('one picture stored under two names', async (t) => {
    const home = realFolder(t);
    const jpg = storeShot(home, PICTURE, 'jpg');
    const jpeg = storeShot(home, PICTURE, 'jpeg');
    const answer = panelAnswer(naming([jpg.path]), naming([jpeg.path]));
    await assertServed(open(home, jpg, answer), PICTURE, 'image/jpeg');
    rmSync(jpg.file);
    await assertServed(open(home, jpg, answer), PICTURE, 'image/jpeg');
    rmSync(jpeg.file);
    assert.equal(await open(home, jpg, answer), null);
  });

  await t.test('a deadline on the stored name, beside a waiting item that names a missing one', async (t) => {
    const home = realFolder(t);
    const jpg = storeShot(home, PICTURE, 'jpg');
    const DEADLINE = START + MINUTE;
    const answer = panelAnswer(naming([jpg.path], { deadline: DEADLINE }), naming([`fabraik-queue/shots/${jpg.hash}.jpeg`]));
    const openAt = (time) => companion.openShot(home, jpg.hash, answer, () => time);
    await assertServed(openAt(DEADLINE - 1), PICTURE, 'image/jpeg');
    assert.equal(await openAt(DEADLINE), null);
  });

  await t.test('not named', async (t) => {
    const home = realFolder(t);
    const shot = storeShot(home, PICTURE);
    const other = storeShot(home, Buffer.from('another picture'));
    await assertServed(open(home, shot), PICTURE);
    for (const answer of [panelAnswer(), panelAnswer(naming([])), panelAnswer(naming([other.path]))]) assert.equal(await open(home, shot, answer), null);
  });

  const moveBehindLink = (path, moved) => {
    renameSync(path, moved);
    symlinkSync(moved, path);
  };
  const harms = {
    'a linked file': ({ home, file }) => moveBehindLink(file, join(home, 'moved.png')),
    'a linked shots folder': ({ home }) => moveBehindLink(join(home, 'fabraik-queue', 'shots'), join(home, 'moved')),
    'a linked fabraik-queue folder': ({ home }) => moveBehindLink(join(home, 'fabraik-queue'), join(home, 'moved')),
    'changed bytes': ({ file }) => writeFileSync(file, 'another picture!!'),
    'a missing file': ({ file }) => rmSync(file),
  };
  for (const [why, harm] of Object.entries(harms)) {
    await t.test(why, async (t) => {
      const home = realFolder(t);
      const shot = storeShot(home, PICTURE);
      await assertServed(open(home, shot), PICTURE);
      harm({ home, file: shot.file });
      assert.equal(await open(home, shot), null);
    });
  }

  await t.test('8 MiB and one byte more', async (t) => {
    const home = realFolder(t);
    const largest = Buffer.alloc(MAX_SHOT);
    await assertServed(open(home, storeShot(home, largest)), largest);
    // Compared here, because a failed `assert.equal` would print 8 MiB and end the whole file.
    const larger = await open(home, storeShot(home, Buffer.alloc(MAX_SHOT + 1)));
    assert.ok(larger === null, 'one byte more is refused');
  });

  // A pipe no one writes reads as no bytes, so it takes the name of an empty file: its hash matches and only its kind is wrong.
  await t.test('a pipe', async (t) => {
    const home = realFolder(t);
    const empty = storeShot(home, Buffer.alloc(0));
    await assertServed(open(home, empty), Buffer.alloc(0));
    rmSync(empty.file);
    assert.equal(spawnSync('mkfifo', [empty.file]).status, 0, 'the named pipe is made');
    assert.equal(await open(home, empty), null);
  });

  await t.test('a deadline that comes while the file is read', async (t) => {
    const home = realFolder(t);
    const shot = storeShot(home, PICTURE);
    const other = storeShot(home, Buffer.from('another picture'));
    const DEADLINE = START + MINUTE;
    const held = naming([shot.path], { deadline: DEADLINE });
    const openReading = async (answer, after) => {
      let clock = DEADLINE - 1;
      let reads = 0;
      const opened = await companion.openShot(home, shot.hash, answer, () => clock, async (handle) => {
        reads += 1;
        const bytes = await handle.readFile();
        clock = after;
        return bytes;
      });
      assert.equal(reads, 1, 'the file is read once');
      return opened;
    };
    await assertServed(openReading(panelAnswer(held), DEADLINE - 1), PICTURE);
    assert.equal(await openReading(panelAnswer(held), DEADLINE), null);
    assert.equal(await openReading(panelAnswer(held, naming([other.path])), DEADLINE), null, 'an item that waits but names another picture');
    await assertServed(openReading(panelAnswer(held, naming([shot.path])), DEADLINE), PICTURE);
  });
});

// new behaviour (card #641, claim T3.4).
test('ANTI-REGRESSION: the running companion applies its checks to real requests', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const desk = computer(t, companion);
  // Each log line, with whether the reply to its request was ended before it was written.
  const logged = /** @type {[string, boolean | undefined][]} */ ([]);
  let response = /** @type {import('node:http').ServerResponse | undefined} */ (undefined);
  const onRequest = (message) => { response = message.response; };
  subscribe('http.server.request.start', onRequest);
  t.after(() => unsubscribe('http.server.request.start', onRequest));
  const server = await listeningServe(t, companion, desk, { log: (line) => { logged.push([line, response?.writableEnded]); } });
  const { port, inbox } = server;
  const PICTURE = Buffer.from('a made-up picture');
  const shot = storeShot(desk.home, PICTURE);
  const answer = panelAnswer(naming([shot.path], { questions: [{ ...COLOUR_QUESTION, question: 'Ship <img src=x>?' }] }));
  inbox.answers(answer);
  const shotPath = `/api/screenshots/${shot.hash}`;

  const form = await send(port, 'GET', '/', { 'sec-fetch-site': 'none' });
  assert.equal(form.status, 200);
  assert.match(form.headers['content-type'], /^text\/html/);
  for (const part of ['<form', 'action="/pair"', 'name="code"']) assert.ok(form.text.includes(part), `the pairing form holds ${part}`);

  const code = await desk.pair();
  const wrong = await sendCode(port, wrongFor(code));
  assert.deepEqual([wrong.status, wrong.headers['set-cookie']], [403, undefined], 'a wrong code pairs nothing');
  const long = `code=${code}&more=`;
  assert.equal((await sendCode(port, code, long.padEnd(1025, 'x'))).status, 413, 'a body one byte over 1 KiB');
  const token = await pairThrough(server, code);
  const again = await sendCode(port, code);
  assert.deepEqual([again.status, again.text], [403, wrong.text], 'a used code gets the same answer as a wrong one');

  const session = sessionOf(token);
  const read = await send(port, 'GET', '/api/inbox', session);
  assert.equal(read.status, 200);
  assert.match(read.headers['content-type'], /^application\/json/);
  assert.deepEqual(JSON.parse(read.text), answer);
  assert.deepEqual(read.headers['set-cookie'], [deskCookie(token)], 'the read starts the 30 days again in the browser too');

  const links = await send(port, 'GET', '/', { ...session, 'sec-fetch-site': 'none' });
  assert.equal(links.status, 200);
  assert.match(links.headers['content-type'], /^text\/html/);
  assert.deepEqual([...links.text.matchAll(/href="([^"]*)"/g)].map(([, href]) => href), ['/api/inbox', shotPath]);
  assert.ok(!links.text.includes('<img'), "no markup of a question's text reaches the page");

  const picture = await send(port, 'GET', shotPath, session);
  assert.deepEqual([picture.status, picture.headers['content-type']], [200, 'image/png']);
  assert.ok(picture.bytes.equals(PICTURE));
  assert.deepEqual(logged.at(-1), ['2027-01-04T09:00:00.000Z screenshot 200', true], 'the reply was ended before its line is logged');

  assert.ok(links.text.includes('1 waiting.'), 'a whole answer gives its count alone');
  const PROBLEM = 'A made-up problem.';
  for (const [fields, count] of /** @type {const} */ ([
    [{ unsure: false }, '0 waiting, but the problems below may hide more.'],
    [{ unsure: true }, '0 waiting, but not everything was read.'],
  ])) {
    inbox.answers({ ...panelAnswer(), problems: [PROBLEM], ...fields });
    const { text } = await send(port, 'GET', '/', { ...session, 'sec-fetch-site': 'none' });
    for (const part of [count, PROBLEM]) assert.ok(text.includes(part), `the links page holds "${part}"`);
  }

  // In each long run the twentieth character of one group is escaped and that of the next is a surrogate pair.
  inbox.answers({ ...panelAnswer(
    naming([], { questions: [{ ...COLOUR_QUESTION, question: 'Read https://example.com/aaaaaaaaaaaaaaaaaaa&bbbbbbbbbbbbbbbbbbb\u{1F600}tail? Now.' }] }),
    naming([], { questions: [{ ...COLOUR_QUESTION, question: 'Should the companion ship with only these ordinary words?' }] }),
  ), problems: ['Not read: ccccccccccccccccccc<ddddddddddddddddddd\u{1F600}eee.'] });
  const { text: broken } = await send(port, 'GET', '/', { ...session, 'sec-fetch-site': 'none' });
  const wordLines = (text) => text.split('\n').filter((line) => /^<(p>Not read|li>)/.test(line));
  assert.deepEqual(wordLines(broken.replaceAll('<wbr>', '')), [
    '<p>Not read: ccccccccccccccccccc&#60;ddddddddddddddddddd\u{1F600}eee.</p>',
    '<li>Read https://example.com/aaaaaaaaaaaaaaaaaaa&#38;bbbbbbbbbbbbbbbbbbb\u{1F600}tail? Now.</li>',
    '<li>Should the companion ship with only these ordinary words?</li>',
  ], 'without its break points the text is unchanged');
  assert.deepEqual(wordLines(broken), [
    '<p>Not read: ccccccccccccccccccc&#60;<wbr>ddddddddddddddddddd\u{1F600}<wbr>eee.</p>',
    '<li>Read https://example.com/<wbr>aaaaaaaaaaaaaaaaaaa&#38;<wbr>bbbbbbbbbbbbbbbbbbb\u{1F600}<wbr>tail? Now.</li>',
    '<li>Should the companion ship with only these ordinary words?</li>',
  ], 'a long run can break after every 20 characters, and ordinary words gain no break point');
  inbox.answers(answer);

  for (const path of ['/api/inbox', shotPath]) {
    const { cookie: _cookie, ...noCookie } = session;
    const refused = await send(port, 'GET', path, noCookie);
    assert.deepEqual([refused.status, refused.headers['set-cookie']], [401, undefined], `${path} with no cookie`);
    assert.equal((await send(port, 'GET', path, { ...session, host: `localhost:${port}` })).status, 403, `${path} with a wrong Host`);
  }

  inbox.answers(panelAnswer(naming([])));
  assert.equal((await send(port, 'GET', shotPath, session)).status, 404, 'the request after the panel stops naming it');

  inbox.reply = () => undefined;
  const silent = await send(port, 'GET', '/api/inbox', session);
  assert.deepEqual([silent.status, silent.text.trim()], [503, DID_NOT_ANSWER]);
  inbox.answers({ format: 1, refused: 'two-inboxes' });
  const two = await send(port, 'GET', '/api/inbox', session);
  assert.deepEqual([two.status, two.text.trim()], [503, TWO_INBOXES]);

  inbox.answers(answer);
  const holder = new DatabaseSync(desk.file);
  t.after(() => holder.close());
  holder.exec('BEGIN IMMEDIATE');
  const busy = await send(port, 'GET', '/api/inbox', session);
  assert.deepEqual([busy.status, busy.text.trim()], [503, STORE_BUSY]);
  holder.exec('ROLLBACK');
  assert.equal((await send(port, 'GET', '/api/inbox', session)).status, 200, 'the same session once the store is free');

  assert.equal((await desk.run(['revoke', 'all'])).status, 0);
  assert.equal((await send(port, 'GET', '/api/inbox', session)).status, 401, 'the request after a revoke at the desk');
});

// new behaviour (card #641, claim T3.5), a secrecy boundary.
test('ANTI-REGRESSION: the companion listens on loopback only, writes nothing to the Queue and logs no secret', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const desk = computer(t, companion);
  const shot = storeShot(desk.home, Buffer.from('a made-up picture'));
  writeFileSync(join(desk.home, 'fabraik-queue', 'queue.json'), '{}');
  const outside = () => Object.entries(bytesUnder(desk.home)).filter(([name]) => name !== 'fabraik-companion' && !name.startsWith('fabraik-companion/'));
  const before = outside();
  const server = await listeningServe(t, companion, desk);
  const { port, inbox } = server;
  const answer = panelAnswer(naming([shot.path]));
  inbox.answers(answer);

  assert.equal((await send(port, 'GET', '/')).status, 200);
  await assert.rejects(send(port, 'GET', '/', {}, { address: '127.0.0.2' }), { code: 'ECONNREFUSED' }, 'another address of this computer');

  const taken = createServer();
  t.after(() => taken.close());
  await new Promise((resolve) => { taken.listen(0, '127.0.0.1', () => resolve(undefined)); });
  const second = await startServe(t, companion, desk, { port: /** @type {import('node:net').AddressInfo} */ (taken.address()).port });
  assert.deepEqual([second.status, second.port], [1, 0], 'a taken port stops the start');
  assert.match(second.output, /^companion: \S/, 'with its cause');

  const code = await desk.pair();
  const mistyped = wrongFor(code);
  assert.equal((await sendCode(port, mistyped)).status, 403);
  const token = await pairThrough(server, code);
  const session = { ...sessionOf(token), 'user-agent': 'sentinel-agent' };
  assert.equal(server.log.at(-1), '2027-01-04T09:00:00.000Z pair 303');
  assert.equal((await send(port, 'GET', '/api/inbox', session)).status, 200);
  assert.equal(server.log.at(-1), '2027-01-04T09:00:00.000Z inbox 200');
  assert.equal((await send(port, 'GET', `/api/screenshots/${shot.hash}`, session)).status, 200);
  assert.equal(server.log.at(-1), '2027-01-04T09:00:00.000Z screenshot 200');
  const links = await send(port, 'GET', '/', session);
  assert.equal(server.log.at(-1), '2027-01-04T09:00:00.000Z links 200');

  for (const [method, path] of [['POST', '/api/inbox'], ['DELETE', `/api/screenshots/${shot.hash}`]]) {
    assert.equal((await send(port, method, path, { ...session, origin: `http://127.0.0.1:${port}` })).status, 405, `${method} ${path}`);
  }

  inbox.reply = (look) => (look === 1 ? 'sentinel' : undefined);
  const damaged = await send(port, 'GET', '/api/inbox', session);
  assert.deepEqual([damaged.status, damaged.text.trim()], [503, COULD_NOT_BE_READ]);
  assert.equal(server.log.at(-1), '2027-01-04T09:00:00.000Z inbox 503 panel-unreadable');

  const told = [...server.log, server.output, links.text].join('\n');
  for (const secret of [code, mistyped, token, sha256(token), 'sentinel']) assert.ok(!told.includes(secret), 'no log line, output or link holds a code, a token or text from elsewhere');
  assert.ok(!server.log.join('\n').includes(shot.hash), 'no log line holds an address');
  assert.deepEqual(outside(), before, 'nothing outside fabraik-companion changed');

  assert.equal(await server.stop(), 0);
  await assert.rejects(send(port, 'GET', '/'), { code: 'ECONNREFUSED' }, 'a stopped companion listens no more');
});

// new behaviour (card #641, claim T3.6). The real process comes last, because without the refusal it would take the real port.
test('ANTI-REGRESSION: serve and pair refuse a job environment', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const desk = computer(t, companion);
  const names = ['HC_SESSION', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE', 'FABRAIK_COORDINATED_JOB', 'FABRAIK_COORDINATED_COORDINATOR',
    'FABRAIK_WORKFLOW_ROOT', 'CODEX_THREAD_ID', 'PRE_APPROVED_RUN_ID', 'PRE_APPROVED_RUN_OTHER'];
  for (const name of names) {
    const env = { [name]: '1' };
    const served = await startServe(t, companion, desk, { env });
    assert.deepEqual([served.status, served.port], [1, 0], `serve with ${name}`);
    assert.match(served.output, /inside a job or a Herdr terminal.*outside Herdr/, 'the refusal names its cause');
    const paired = await desk.run(['pair', 'phone'], { env });
    assert.deepEqual([paired.status, codesIn(paired.output)], [1, []], `pair with ${name}`);
    assert.match(paired.output, /inside a job or a Herdr terminal.*outside Herdr/);
  }
  const env = Object.fromEntries(names.map((name) => [name, '1']));
  for (const args of [['devices'], ['revoke', 'all']]) assert.equal((await desk.run(args, { env })).status, 0, `${args[0]} is allowed in a job`);

  const real = spawnSync(process.execPath, [COMPANION, 'serve', '--home', desk.home], { env: { HC_SESSION: '1' }, encoding: 'utf8', timeout: 10 * SECOND });
  assert.equal(real.status, 1);
  assert.match(real.stdout, /inside a job or a Herdr terminal.*outside Herdr/);
});

// new behaviour (card #641, claim T3.7).
test('ANTI-REGRESSION: revoking every device also cancels a pairing code not used yet', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  const desk = computer(t, companion);
  const store = desk.open();
  await desk.pairedToken(store, 'phone', 'desk');
  const [id] = (await desk.run(['devices'])).output.split('\t');
  const kept = await desk.pair('tablet');
  assert.equal((await desk.run(['revoke', id])).status, 0);
  assert.match(store.exchange(kept, 'desk') ?? 'refused', /^[0-9a-f]{64}$/, 'revoking one device leaves the waiting code usable');

  const waiting = await desk.pair('laptop');
  assert.equal((await desk.run(['revoke', 'all'])).status, 0);
  assert.equal(store.exchange(waiting, 'desk'), null, 'the code that waited is refused');
});

// --- Tailscale (card #641) ---
//
// No test runs `tailscale`: its answers are made up, in the shapes the approved plan's "Tailscale" takes from the source of 1.104.7,
// and the cookie is the text of its "Pairing and sessions". All run in process but T4.3, which drives a server on a free port of
// 127.0.0.1 with Serve's own headers set by hand. No case waits by the clock. Recurring cost: under a second.
//
// What `companion.mjs` adds here:
// - `decide`'s `known` gains `tailnet`, `{ name, login }`: this computer's name as Tailscale gives it, with its final dot, and the
//   owner's login. Without it every forwarded request is refused. An accepted one has the channel 'tailnet', on which `use` is asked.
// - `checkTailscale(run)`: `run(args)` resolves to the text a `tailscale` command prints, or rejects. It resolves, and never rejects,
//   to `{ verdict, name, login }`, where `verdict` is 'empty' or "the companion's mapping" and the other two are as in `tailnet`,
//   or to `{ verdict: 'unsafe', cause }`. The mapping's target is always port 27641, whatever port `serve` was given.
// - `runTailscale(args, launch)`: such a `run`. `launch(program, args, options, done)` has the shape of `execFile`, and
//   `done(error, stdout, stderr)` ends it. Its `options` hold the time limit and an environment of PATH alone.
// - `main` gains two seams: `tailscale`, the `run` above, and `every(ms, work)`, the repeating timer, which returns a function that
//   ends it. `serve` checks before it listens, then registers one check, and ends that timer when it ends. `work()` resolves once its
//   check has ended and, where that was unsafe, the port and every connection are closed. It does not wait for a running exchange
//   with the panel, though `serve` does before it resolves to 1.
// - `main(['status'])` prints one line, `empty`, `the companion's mapping` or `unsafe: <cause>`, and exits 1 for the last, else 0.

const MAPPING_VERDICT = "the companion's mapping";
const MAPPING = { TCP: { 443: { HTTPS: true } }, Web: { [`${TAILNET_NAME}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:27641' } } } } };
const FUNNELLED = { ...MAPPING, AllowFunnel: { [`${TAILNET_NAME}:443`]: true } };
const FUNNEL_ALLOWED = { CapMap: { https: null, funnel: null } };
const MAY_FUNNEL = 'Tailscale allows this computer to use Funnel. Remove the funnel permission for it in your Tailscale access rules, then start the companion again.';
const OTHER_SETTING = "Tailscale Serve or Funnel has a setting on this computer other than the companion's own. The companion cannot run beside it.";
const TAILSCALE_SILENT = 'Tailscale did not answer. Check that it is running on this computer.';
const TAILSCALE_UNREADABLE = 'Tailscale gave an answer that could not be read.';
const NO_OWNER = 'Tailscale gives no owner login or no name for this computer. A tagged computer cannot run the companion.';

// What reaches the companion when the owner's browser sends a request of its own page through Serve.
const SERVED = { host: TAILNET_NAME, 'x-forwarded-host': TAILNET_NAME, 'x-forwarded-for': '100.64.0.7', 'x-forwarded-proto': 'https',
  'tailscale-user-login': OWNER, 'tailscale-user-name': 'Owner', 'sec-fetch-site': 'same-origin' };
const TAILNET_ORIGIN = `https://${TAILNET_NAME}`;

// new behaviour (card #641, claim T4.1), in process. Each refusal changes one thing of a request accepted just before.
test("ANTI-REGRESSION: a tailnet request through Serve needs HTTPS and the owner's login", ON_LINUX, async () => {
  const companion = await loadCompanion();
  const TOKEN = 'a'.repeat(64);
  const DESK_COOKIE = `fabraik-companion=${TOKEN}`;
  const uses = /** @type {string[][]} */ ([]);
  const known = { port: 27641, tailnet: { name: `${TAILNET_NAME}.`, login: OWNER }, use: (token, channel) => {
    uses.push([token, channel]);
    return true;
  } };
  const readInbox = (headers) => companion.decide({ method: 'GET', url: '/api/inbox', headers: { cookie: `__Host-${DESK_COOKIE}`, ...headers } }, known);
  const pair = (headers) => companion.decide({ method: 'POST', url: '/pair', headers: { origin: TAILNET_ORIGIN, ...headers } }, known);

  assert.deepEqual(readInbox(SERVED), { route: 'inbox', channel: 'tailnet', token: TOKEN });
  assert.deepEqual(uses.splice(0), [[TOKEN, 'tailnet']], 'its session is asked for on the tailnet channel');
  assert.deepEqual(readInbox({ ...SERVED, origin: TAILNET_ORIGIN }), { route: 'inbox', channel: 'tailnet', token: TOKEN }, 'its own Origin');
  uses.length = 0;
  assert.deepEqual(pair(SERVED), { route: 'pair', channel: 'tailnet' });

  const { 'tailscale-user-login': _login, ...noLogin } = SERVED;
  const { 'x-forwarded-proto': _mark, ...noMark } = SERVED;
  const wrongs = {
    'no login': noLogin,
    'another login': { ...SERVED, 'tailscale-user-login': 'other@example.com' },
    'no HTTPS mark': noMark,
    'an http mark': { ...SERVED, 'x-forwarded-proto': 'http' },
    'the Funnel mark': { ...SERVED, 'tailscale-funnel-request': '?1' },
    'the Host of the desk': { ...SERVED, host: '127.0.0.1:27641' },
    'the Origin of the desk': { ...SERVED, origin: 'http://127.0.0.1:27641' },
    "another computer's Origin": { ...SERVED, origin: 'https://other.example.ts.net' },
    'a null Origin': { ...SERVED, origin: 'null' },
  };
  for (const [why, headers] of Object.entries(wrongs)) {
    for (const decision of [readInbox(headers), pair(headers)]) assert.deepEqual([decision.status, decision.route], [403, undefined], why);
  }
  assert.equal(companion.decide({ method: 'POST', url: '/pair', headers: SERVED }, known).status, 403, 'a pairing with no Origin');
  assert.equal(readInbox({ ...SERVED, cookie: DESK_COOKIE }).status, 401, 'the cookie of the desk');
  assert.deepEqual(uses, [], 'each is refused before a session is used');

  assert.deepEqual(readInbox({ host: '127.0.0.1:27641', 'sec-fetch-site': 'same-origin', cookie: DESK_COOKIE }), { route: 'inbox', channel: 'desk', token: TOKEN });
  assert.deepEqual(uses, [[TOKEN, 'desk']], 'a request at the desk stays on its own channel');
});

// new behaviour (card #641, claim T4.2), in process. Each unsafe case changes one thing of a safe one.
test('ANTI-REGRESSION: a computer that may use Funnel, or any Serve setting but none or the one mapping, is unsafe', ON_LINUX, async () => {
  const companion = await loadCompanion();
  const { TCP, Web } = MAPPING;
  const handling = (handlers) => ({ [`${TAILNET_NAME}:443`]: { Handlers: handlers } });
  const ownHandler = Web[`${TAILNET_NAME}:443`].Handlers;
  const cases = [
    { why: 'nothing exposed', serve: {}, verdict: 'empty' },
    { why: 'nothing exposed, as null', serve: null, verdict: 'empty' },
    { why: 'the exact mapping', verdict: MAPPING_VERDICT },
    { why: 'the Funnel permission', self: FUNNEL_ALLOWED, cause: MAY_FUNNEL },
    { why: 'no list of permissions', self: { CapMap: undefined }, cause: TAILSCALE_UNREADABLE },
    { why: 'an empty list of permissions', self: { CapMap: {} }, cause: TAILSCALE_UNREADABLE },
    { why: 'permissions of another shape', self: { CapMap: ['https'] }, cause: TAILSCALE_UNREADABLE },
    { why: 'no name', self: { DNSName: undefined }, cause: NO_OWNER },
    { why: 'a user Tailscale does not describe', self: { UserID: 12 }, cause: NO_OWNER },
    { why: 'a tagged computer', self: { Tags: ['tag:server'] }, cause: NO_OWNER },
    { why: 'Funnel', serve: FUNNELLED, cause: OTHER_SETTING },
    { why: 'a raw forward', serve: { ...MAPPING, TCP: { ...TCP, 8443: { TCPForward: '127.0.0.1:27641' } } }, cause: OTHER_SETTING },
    { why: 'plain HTTP', serve: { ...MAPPING, TCP: { 443: { HTTP: true } } }, cause: OTHER_SETTING },
    { why: 'a second port', serve: { TCP: { ...TCP, 8443: { HTTPS: true } }, Web: { ...Web, [`${TAILNET_NAME}:8443`]: { Handlers: ownHandler } } }, cause: OTHER_SETTING },
    { why: 'a file handler', serve: { ...MAPPING, Web: handling({ ...ownHandler, '/files': { Path: '/srv/files' } }) }, cause: OTHER_SETTING },
    { why: 'another target', serve: { ...MAPPING, Web: handling({ '/': { Proxy: 'http://127.0.0.1:3000' } }) }, cause: OTHER_SETTING },
    { why: "another computer's name", serve: { ...MAPPING, Web: { 'other.example.ts.net:443': { Handlers: ownHandler } } }, cause: OTHER_SETTING },
    { why: 'a foreground entry', serve: { ...MAPPING, Foreground: { session: MAPPING } }, cause: OTHER_SETTING },
    { why: 'a list', serve: [], cause: OTHER_SETTING },
    { why: 'a failed command', serve: () => { throw new Error('sentinel'); }, cause: TAILSCALE_SILENT },
    { why: 'bad JSON', serve: () => '{"sentinel"', cause: TAILSCALE_UNREADABLE },
  ];
  for (const { why, self, serve = MAPPING, verdict = 'unsafe', cause } of cases) {
    const expected = cause ? { verdict, cause } : { verdict, name: `${TAILNET_NAME}.`, login: OWNER };
    assert.deepEqual(await companion.checkTailscale(tailscaleStandIn({ self, serve }).run), expected, why);
    const tailscale = tailscaleStandIn({ self, serve });
    let output = '';
    const status = await companion.main(['status', '--home', '/made-up/herdr-home'], { env: {}, output: (text) => { output += text; }, tailscale: tailscale.run });
    assert.deepEqual({ status, output },
      cause ? { status: 1, output: `unsafe: ${cause}\n` } : { status: 0, output: `${verdict}\n` }, `status with ${why}`);
    assert.deepEqual(tailscale.asked.sort(), ['serve status --json', 'status --json --peers=false'], `status with ${why} asks these two alone`);
  }
});

// new behaviour (card #641, claim T4.3).
test('ANTI-REGRESSION: the companion keeps a tailnet session, refuses to start unsafe, and ends every connection when a later check turns unsafe', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  // A companion that started safe behind the mapping, and the one timer it registered, which runs only where the test fires it.
  const startSafe = async (seams = {}) => {
    const desk = computer(t, companion);
    const tailscale = tailscaleStandIn({ serve: MAPPING });
    const timers = /** @type {{ ms: number, work: () => Promise<unknown>, ended: boolean }[]} */ ([]);
    const every = (ms, work) => {
      const timer = { ms, work, ended: false };
      timers.push(timer);
      return () => { timer.ended = true; };
    };
    const server = await startServe(t, companion, desk, { tailscale: tailscale.run, every, ...seams });
    assert.deepEqual(timers.map(({ ms }) => ms), [30_000], 'a running serve checks again every 30 seconds');
    return { desk, server, tailscale, timer: timers[0] };
  };
  const assertPortCloses = async ({ server, timer }) => {
    await timer.work();
    await nextTurn();
    await assert.rejects(send(server.port, 'GET', '/'), { code: 'ECONNREFUSED' }, 'the port is closed');
  };
  // `stop` gives 0 for a server that had not ended by itself.
  const assertEndedFor = async ({ server, timer }, cause) => {
    assert.equal(await server.stop(), 1);
    assert.equal(server.output, `Listening on http://127.0.0.1:${server.port}\ncompanion: ${cause}\n`);
    assert.ok(timer.ended, 'the timer ends with the server');
  };

  // Once `holds`, the companion's first look for the panel's answer resolves `looked` and lasts until `gate` opens. The test's end
  // opens it before it stops the server, which waits for that exchange.
  const looked = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  const gate = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  t.after(() => gate.resolve());
  let holds = false;
  const wait = async (ms) => {
    if (holds) {
      looked.resolve();
      await gate.promise;
    }
    await first.server.inbox.wait(ms);
  };
  const first = await startSafe({ wait });
  const { port, inbox } = first.server;
  inbox.answers(panelAnswer());

  const paired = await send(port, 'POST', '/pair', { ...SERVED, origin: TAILNET_ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    { body: `code=${await first.desk.pair()}` });
  assert.deepEqual([paired.status, paired.headers.location], [303, '/']);
  const [, token] = /^__Host-fabraik-companion=([0-9a-f]{64});/.exec(paired.headers['set-cookie']?.[0] ?? '') ?? [];
  const cookies = [`__Host-fabraik-companion=${token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`];
  assert.deepEqual(paired.headers['set-cookie'], cookies);
  const session = { ...SERVED, cookie: `__Host-fabraik-companion=${token}` };
  const read = await send(port, 'GET', '/api/inbox', session);
  assert.deepEqual([read.status, read.headers['set-cookie']], [200, cookies], 'the read starts the 30 days again in the browser too');

  holds = true;
  const waiting = send(port, 'GET', '/api/inbox', session).then(({ status }) => status, ({ code }) => code);
  await Promise.race([looked.promise, waiting]);
  first.tailscale.serve = FUNNELLED;
  await assertPortCloses(first);
  gate.resolve();
  assert.equal(await waiting, 'ECONNRESET', 'the read that waited for the panel ends with no reply');
  await assertEndedFor(first, OTHER_SETTING);
  assert.equal(inbox.values.length, 2, 'though the Inbox did answer it');

  const second = await startSafe();
  second.tailscale.self = FUNNEL_ALLOWED;
  await assertPortCloses(second);
  await assertEndedFor(second, MAY_FUNNEL);

  // The port is taken, so a companion that listened before it asked Tailscale would give that cause instead.
  const taken = createServer();
  t.after(() => taken.close());
  await new Promise((resolve) => { taken.listen(0, '127.0.0.1', () => resolve(undefined)); });
  const refused = await startServe(t, companion, computer(t, companion), { tailscale: tailscaleStandIn({ serve: FUNNELLED }).run,
    port: /** @type {import('node:net').AddressInfo} */ (taken.address()).port });
  assert.deepEqual([refused.status, refused.output], [1, `companion: ${OTHER_SETTING}\n`], 'unsafe at the start');
});

// new behaviour (card #641, claim T4.4), in process.
test('ANTI-REGRESSION: every Tailscale command is launched with a five-second limit', ON_LINUX, async (t) => {
  const companion = await loadCompanion();
  process.env.FABRAIK_MADE_UP_SECRET = 'sentinel';
  t.after(() => { delete process.env.FABRAIK_MADE_UP_SECRET; });
  const launched = /** @type {unknown[][]} */ ([]);
  const environments = /** @type {(Record<string, string> | undefined)[]} */ ([]);
  const tailscale = tailscaleStandIn();
  const launch = (program, args, options, done) => {
    launched.push([program, args, options.timeout]);
    environments.push(options.env);
    tailscale.run(args).then((text) => done(null, text, ''), done);
  };
  const STATUS = ['status', '--json', '--peers=false'];
  const SERVE_STATUS = ['serve', 'status', '--json'];
  assert.equal(JSON.parse(await companion.runTailscale(STATUS, launch)).Self.DNSName, `${TAILNET_NAME}.`, "it gives the command's own text");
  assert.equal(await companion.runTailscale(SERVE_STATUS, launch), '{}');
  assert.deepEqual(launched, [['tailscale', STATUS, 5000], ['tailscale', SERVE_STATUS, 5000]]);
  // The names come first, because a failure that printed a whole environment would put its secrets in the log.
  assert.deepEqual(environments.map((env) => env && Object.keys(env)), [['PATH'], ['PATH']], 'each command is given PATH alone');
  for (const env of environments) assert.equal(env?.PATH, process.env.PATH);

  const check = (launchWith) => companion.checkTailscale((args) => companion.runTailscale(args, launchWith));
  assert.equal((await check(launch)).verdict, 'empty');
  // What `execFile` gives for a command it ended at its time limit.
  const timedOut = (_program, _args, _options, done) => done(Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM', code: null }), '', '');
  assert.deepEqual(await check(timedOut), { verdict: 'unsafe', cause: TAILSCALE_SILENT });
});
