// coordinator-forward.test.mjs: forwardNotes, the job watch that forwards job events and stall notices to the Coordinator, over legacy and native streams.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { forwardNotes, reconcileRound } from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { ROOT, space, withCoordinator, liveRecord, wireFixture, writeHomeList, NO_EXTENSIONLESS_FAKES, flagsOf, jobFixture, READY_BOARD,
  forwardWatcherRecord, homeJobFixture, OFF_LINUX, reconciliationFile, setReconciliationParent, SESSION, KEPT_SESSION, wakeHash, pinGit, settingsText,
  commitCodexContracts, codexExecutable, CODEX_PREFLIGHT_FIXTURE, codex, nativeArgv, runFlag, runLabels } from './coordinator-fixtures.mjs';

// The `hc get --json` record of card `card`'s job terminal, a child of `parent` in space sp1, live at `status` since
// `statusMs` unless `state` is finished.
const forwardRecord = (card, { parent = 't2', state = 'live', status = 'working', statusMs = 100 } = {}) => ({
  state, pid: 200, argv: ['/usr/bin/env', 'claude'], foreground: { name: 'claude', pid: 201 }, parent,
  status: state === 'live' ? { state: status } : null, status_ms: state === 'live' ? statusMs : null,
  labels: { 'fabraik.role': 'job', 'fabraik.space': 'sp1', 'fabraik.card': card } });

// A hc over the job terminals `jobs` holds by address, which a case changes as its events arrive, recording every call:
// `ls` lists the live ones, finished ones too with --all, and each address `twice` holds two times; `get` answers a record;
// `send` answers the codes `sendCodes` gives in order, then 0.
/** @param {Record<string, { state?: unknown }>} jobs @param {string[][]} calls @param {number[]} sendCodes @param {Set<string>} twice */
function forwardHc(jobs, calls, sendCodes, twice) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'ls') {
      const terminals = Object.entries(jobs).filter(([, { state }]) => state === 'live' || args.includes('--all'))
        .flatMap(([address, { state }]) => Array.from({ length: twice.has(address) ? 2 : 1 }, () => ({ address, state })));
      return { code: 0, stdout: JSON.stringify({ terminals }), stderr: '' };
    }
    if (args[0] === 'get' && jobs[args[1]]) return { code: 0, stdout: JSON.stringify({ address: args[1], ...jobs[args[1]] }), stderr: '' };
    if (args[0] === 'send') {
      const code = sendCodes.shift() ?? 0;
      return { code, stdout: '', stderr: code === 9 ? 'blocked' : '' };
    }
    return { code: 1, stdout: '', stderr: `fake hc: unexpected ${args.join(' ')}` };
  };
}

// Resolve backoffs immediately. An available test snapshot settles before its deadline.
const immediateForwardRetries = (ms) => ms <= 1_000 ? Promise.resolve() : new Promise(() => {});

// Observe any Herdr call or print before the first snapshot enters the watcher.
async function forwarded(lines) {
  const calls = [];
  const said = [];
  const early = [];
  let subscribed = false;
  const hc = forwardHc({}, calls, [], new Set());
  const code = await forwardNotes({ hc: (args) => {
    if (!subscribed) early.push(args.join(' '));
    return hc(args);
  }, events: () => (async function* () {
    for (const line of lines.splice(0)) {
      subscribed = true;
      yield line;
    }
  })(), coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries,
  print: (line) => {
    if (!subscribed) early.push(line);
    said.push(line);
  } });
  return { code, calls, sends: calls.filter(([verb]) => verb === 'send'), said: said.join('\n'), early };
}

// The live snapshot is silent, and its stream ending with a live job fails loudly.
test('forwardNotes exits 1 when the event stream ends with a job still running', async () => {
  const run = await forwarded([nativeForwardSnapshot([{ ...nativeForwardJob('t5', '42'), status: { state: 'blocked' } }])]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.sends, []);
  assert.match(run.said, /(?:forward-recovering|forward-paused): hc events ended\.$/m);
});

// The validated snapshot supplies the baseline before readiness and before a later real stop.
test('forwardNotes reads its baseline and shows forward-ready only after Herdr\'s subscription snapshot', async () => {
  const run = await forwarded([nativeForwardSnapshot([nativeForwardJob('t5', '42')]),
    nativeForwardEvent(11, 'finished', 't5', NATIVE_FORWARD_FINISH)]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.early.filter((line) => !line.startsWith('forward-starting') && !line.startsWith('forward-recovering:')), [],
    'no read and no forward-ready before the snapshot');
  assert.match(run.said, /^forward-ready$/m);
  assert.match(run.said, /hc events ended/);
  assert.deepEqual(run.sends, [['send', 't9', 'Fabraik job watch sp1: card #42 terminal t5: finished.']]);
});

// The snapshot contains all the baseline data, so no inventory or job detail is read.
test('forwardNotes takes the subscription snapshot as no cue to read the jobs again', async () => {
  const run = await forwarded([nativeForwardSnapshot([{ ...nativeForwardJob('t5', '42'), status: { state: 'blocked' } }])]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.calls, [], 'no hc ls, get or send');
});

// A stream ending before Herdr's snapshot fails loudly with no baseline read and no forward-ready.
test('forwardNotes exits 1 with no baseline read when the stream ends before Herdr\'s snapshot', async () => {
  const run = await forwarded([]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.calls, [], 'no hc ls, get or send');
  assert.doesNotMatch(run.said, /forward-ready/);
  assert.match(run.said, /hc events ended before Herdr subscribed/);
});

// The native wire's snapshot and notifications share this sequence. Status is emitted before its paired turn.
/** @param {object[]} [terminals] */
const nativeForwardSnapshot = (terminals = []) => JSON.stringify({ channel: null, seq: 10, terminals });

const nativeForwardEvent = (seq, type, terminal, data) => JSON.stringify({ jsonrpc: '2.0', method: 'event',
  params: { seq, type, terminal, data } });

const nativeForwardStatus = (seq, terminal, state) => nativeForwardEvent(seq, 'status', terminal,
  { status: state === null ? null : { state }, records: {}, reported: true });

const nativeForwardJob = (address, card, parent = 't2') => ({
  ...forwardRecord(card, { parent }), address, created_ms: 1795090121000, turn: 0, keep: false, reason: null,
});

const NATIVE_FORWARD_FINISH = { reason: 'exited', exit_code: 0, signal: null, finished_ms: 1795090123000 };

/** @param {(string | (() => string))[]} lines @param {{ legacy?: Record<string, object>, holdFirst?: boolean, sendCodes?: number[], now?: () => number }} [options] */
async function observeNativeForwarding(lines, { legacy = {}, holdFirst = false, sendCodes = [], now } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const said = [];
  const end = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  const firstReply = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  let consumed = 0;
  let sendCount = 0;
  let outstanding = 0;
  let maxOutstanding = 0;
  const stream = {
    [Symbol.asyncIterator]() { return this; },
    async next() {
      if (consumed === lines.length) {
        await end.promise;
        return { done: true, value: undefined };
      }
      const line = lines[consumed++];
      return { done: false, value: typeof line === 'string' ? line : line() };
    },
    async return() {
      end.resolve();
      return { done: true, value: undefined };
    },
  };
  const hc = forwardHc(legacy, calls, sendCodes, new Set());
  let subscribed = false;
  const watching = forwardNotes({ hc: async (args) => {
    if (args[0] !== 'send') return hc(args);
    const first = sendCount++ === 0;
    maxOutstanding = Math.max(maxOutstanding, ++outstanding);
    try {
      const reply = await hc(args);
      if (first && holdFirst) await firstReply.promise;
      return reply;
    } finally {
      outstanding--;
    }
  }, events: () => {
    if (subscribed) return (async function* () {})();
    subscribed = true;
    return stream;
  }, coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries, print: (line) => said.push(line), now });
  let held;
  try {
    // All available replies and lines are microtasks. Observe what can progress before either gate opens.
    await new Promise((resolve) => setImmediate(resolve));
    held = { consumed, outstanding, calls: calls.slice() };
  } finally {
    firstReply.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    end.resolve();
  }
  const code = await watching;
  return { code, held, calls, maxOutstanding, sends: calls.filter(([verb]) => verb === 'send'), said };
}

// new behaviour: native stops are distinct from title traffic and queued in order while delivery is outstanding
test('forwardNotes drains title bursts and forwards each eligible stop once', async (t) => {
  const own = await observeNativeForwarding([
    nativeForwardSnapshot(),
    nativeForwardEvent(11, 'created', 't6', { ...nativeForwardJob('t6', '43', 't9'), status: null, status_ms: null, reported: false }),
    nativeForwardStatus(12, 't6', 'idle'),
    nativeForwardStatus(13, 't6', 'working'),
    nativeForwardEvent(14, 'title', 't6', { title: 'own job' }),
    nativeForwardStatus(15, 't6', 'done'),
    '{"jsonrpc":"2.0","method":"event","params":{"seq":16,"type":"turn","terminal":"t6","data":{"turn":1,"state":"done"}}}',
    nativeForwardStatus(17, 't6', 'idle'),
    nativeForwardStatus(18, 't6', 'blocked'),
    nativeForwardStatus(19, 't6', 'error'),
    nativeForwardStatus(20, 't6', null),
    nativeForwardEvent(21, 'finished', 't6', NATIVE_FORWARD_FINISH),
    nativeForwardEvent(22, 'created', 'peer/t7', nativeForwardJob('peer/t7', '53', 'peer/t2')),
    nativeForwardStatus(23, 'peer/t7', 'blocked'),
    nativeForwardEvent(24, 'turn', 'peer/t7', { turn: 1, state: 'blocked' }),
    nativeForwardEvent(25, 'created', 't3', { ...nativeForwardJob('t3', '54', 't9'), keep: true }),
    nativeForwardStatus(26, 't3', null),
    nativeForwardEvent(27, 'turn', 't3', { turn: 1, state: null }),
    nativeForwardEvent(28, 'lost', 't3', { reason: 'signaled', exit_code: null, signal: 9, finished_ms: null }),
  ]);

  const inherited = nativeForwardJob('t5', '42');
  const firstNotice = 'Fabraik job watch sp1: card #42 terminal t5: done.';
  const firstSend = ['send', 't9', firstNotice];
  const pendingJobs = [nativeForwardJob('t7', '44'), nativeForwardJob('t8', '45'), nativeForwardJob('t4', '46'),
    ...Array.from({ length: 6 }, (_, index) => nativeForwardJob(`t${10 + index}`, String(47 + index)))];
  /** @param {ReturnType<typeof nativeForwardJob>[]} jobs @param {number[]} sendCodes @param {string[]} changes */
  const heldTrace = (jobs, sendCodes, changes) => {
    const legacy = { t5: inherited };
    const trace = [
      nativeForwardSnapshot([inherited, ...jobs]),
      () => {
        legacy.t5 = { ...inherited, status: { state: 'done' }, status_ms: 200 };
        return '{"jsonrpc":"2.0","method":"event","params":{"seq":11,"type":"status","terminal":"t5","data":{"status":{"state":"done"},"records":{},"reported":true}}}';
      },
      nativeForwardEvent(12, 'turn', 't5', { turn: 1, state: 'done' }),
      ...changes,
    ];
    return { length: trace.length, watched: observeNativeForwarding(trace, { legacy, holdFirst: true, sendCodes }) };
  };
  const burst = Array.from({ length: 16 }, (_, index) => [
    nativeForwardEvent(13 + index * 2, 'title', 't5', { title: `work ${index}` }),
    nativeForwardEvent(14 + index * 2, 'foreground', 't5', index % 2 ? inherited.foreground : null),
  ]).flat();
  const pendingChanges = [...burst,
    nativeForwardStatus(45, 't7', 'blocked'), nativeForwardEvent(46, 'turn', 't7', { turn: 1, state: 'blocked' }),
    nativeForwardStatus(47, 't8', 'error'), nativeForwardEvent(48, 'turn', 't8', { turn: 1, state: 'error' }),
    nativeForwardStatus(49, 't4', null), nativeForwardEvent(50, 'turn', 't4', { turn: 1, state: null }),
    nativeForwardEvent(51, 'finished', 't4', NATIVE_FORWARD_FINISH), nativeForwardEvent(52, 'removed', 't4', {}),
    ...pendingJobs.slice(3).flatMap(({ address }, index) => [
      nativeForwardStatus(53 + index * 2, address, 'blocked'),
      nativeForwardEvent(54 + index * 2, 'turn', address, { turn: 1, state: 'blocked' }),
    ])];
  const batch = heldTrace(pendingJobs, [], pendingChanges);
  const sent = await batch.watched;
  const deferred = await heldTrace(pendingJobs, [9, 9], pendingChanges).watched;
  const overflowJobs = Array.from({ length: 65 }, (_, index) => ({
    ...nativeForwardJob(`t${20 + index}`, String(60 + index)), status: { state: 'idle' },
  }));
  const overflow = await heldTrace(overflowJobs, [], overflowJobs.map(({ address }, index) =>
    nativeForwardStatus(13 + index, address, 'blocked'))).watched;

  const expectedSends = [firstSend, ['send', 't9', [
    'Fabraik job watch sp1: card #44 terminal t7: blocked.',
    'Fabraik job watch sp1: card #45 terminal t8: error.',
    'Fabraik job watch sp1: card #46 terminal t4: finished.',
    'Fabraik job watch sp1: card #47 terminal t10: blocked.',
    'Fabraik job watch sp1: card #48 terminal t11: blocked.',
    'Fabraik job watch sp1: card #49 terminal t12: blocked.',
    'Fabraik job watch sp1: card #50 terminal t13: blocked.',
    'Fabraik job watch sp1: card #51 terminal t14: blocked.',
  ].join(' | ')], ['send', 't9', 'Fabraik job watch sp1: card #52 terminal t15: blocked.']];

  for (const result of [sent, deferred]) {
    assert.deepEqual(result.held, { consumed: batch.length, outstanding: 1, calls: [firstSend] },
      'All native events drain while the first send is held, with no inventory or detail reads.');
    assert.deepEqual(result.calls, expectedSends, 'One eight-fact batch and one remaining fact follow the first send.');
    assert.equal(result.maxOutstanding, 1, 'Only one send can be in flight.');
  }
  assert.deepEqual(own.calls, [
    ['send', 't9', 'Fabraik job watch sp1: card #43 terminal t6: done.'],
    ['send', 't9', 'Fabraik job watch sp1: card #54 terminal t3: lost.'],
  ], 'An own done-plus-turn and loss cue once each, while native-noted and remote stops stay quiet.');
  assert.equal(overflow.code, 1);
  assert.equal(overflow.maxOutstanding, 1, 'Overflow occurs with one send still in flight.');
  assert.deepEqual(overflow.calls, [firstSend], 'Overflow ends delivery without sending or replaying the affected queue.');
  const overflowDiagnostic = overflow.said.join('\n');
  assert.match(overflowDiagnostic, /\boverflow\b/i);
  for (let index = 0; index < 65; index++) {
    assert.ok(overflowDiagnostic.includes(`Fabraik job watch sp1: card #${60 + index} terminal t${20 + index}: blocked.`),
      `Overflow names pending fact ${index + 1} for reconciliation.`);
  }
  await t.test('repair keeps the ready state visible on each deferred send', () => {
    const diagnostics = deferred.said.flatMap((line, index) =>
      line.includes('Deferred while the Coordinator is blocked:') ? [[line, deferred.said[index + 1]]] : []);
    assert.deepEqual(diagnostics, expectedSends.slice(0, 2).map(([, , note]) =>
      ['forward-ready: Deferred while the Coordinator is blocked: ' + note, 'forward-ready']));
  });
});

// new behaviour: invalid native lifecycle records fail closed and diagnostics disclose only validated addresses
test('forwardNotes refuses malformed lifecycle data without sending it', async () => {
  const valid = nativeForwardJob('t5', '42');
  const cases = [
    ['noncanonical card', { ...valid, labels: { ...valid.labels, 'fabraik.card': '04' } }, 'malformed card for t5.'],
    ['unsafe card', { ...valid, labels: { ...valid.labels, 'fabraik.card': '9007199254740992' } }, 'malformed card for t5.'],
    ['state', { ...valid, state: 'running' }, 'malformed state for t5.'],
    ['parent', { ...valid, parent: 'peer/t2' }, 'malformed parent for t5.'],
    ['address', { ...valid, address: 'host:t5\nuntrusted' }, 'malformed address.'],
    ['scope', { ...valid, labels: { ...valid.labels, 'fabraik.space': 'sp2' } }, 'malformed scope for t5.'],
    ['generation', { ...valid, created_ms: -1 }, 'malformed generation for t5.'],
    ['turn', { ...valid, turn: -1 }, 'malformed turn for t5.'],
    ['duplicate', [{ ...valid }, { ...valid, created_ms: valid.created_ms + 1 }], 'duplicate address for t5.'],
  ];
  for (const [name, record, reason] of /** @type {[string, typeof valid | typeof valid[], string][]} */ (cases)) {
    const legacy = { t5: forwardRecord('42') };
    const lines = Array.isArray(record)
      ? [nativeForwardSnapshot(record)]
      : [nativeForwardSnapshot(), nativeForwardEvent(11, 'created', record.address, record)];
    const run = await observeNativeForwarding([...lines, () => {
      legacy.t5 = forwardRecord('42', { status: 'blocked', statusMs: 200 });
      return nativeForwardStatus(12, 't5', 'blocked');
    }], { legacy });
    assert.ok(run.said.some((line) => line === `forward-recovering: ${reason}` || line === `Job notes unavailable: ${reason}`), name);
    assert.ok(!run.said.join('\n').includes('untrusted'), name);
    assert.deepEqual(run.sends, [], name);
    assert.equal(run.code, 1, name);
  }
});

// Runs the watcher over `attempts`, one entry per subscription: its lines, each at once or [clock in ms, line], or null to
// hold Herdr's snapshot back.
/** @param {string} scope @param {(Array<string | readonly [number, string]> | null)[]} attempts */
async function observeAttempts(scope, attempts) {
  let now = 0;
  let ended = false;
  const subscriptions = [];
  const timeline = [];
  /** @type {string[][]} */
  const calls = [];
  /** @type {{ at: number, line: string }[]} */
  const said = [];
  /** @type {{ at: number, wake: () => void }[]} */
  const timers = [];
  /** @type {Set<() => void>} */
  const closePending = new Set();
  const at = (time) => new Promise((resolve) => timers.push({ at: time, wake: () => resolve(undefined) }));
  const delay = (ms) => {
    timeline.push(['delay', now, ms]);
    return at(now + ms);
  };
  const sendTimes = [];
  const hc = forwardHc({}, calls, [], new Set());
  const options = {
    hc: (args) => {
      if (args[0] === 'send') sendTimes.push(now);
      return hc(args);
    },
    coordinator: 't9', space: scope, authenticate: async () => true,
    now: () => now, delay, print: (line) => said.push({ at: now, line }),
    events(args) {
      const attempt = subscriptions.push(args);
      timeline.push(['subscribe', now]);
      const lines = (attempts[attempt - 1] ?? []).slice();
      const closed = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
      const close = () => closed.resolve();
      closePending.add(close);
      let first = true;
      return {
        [Symbol.asyncIterator]() { return this; },
        async next() {
          if (first && attempts[attempt - 1] === null) await closed.promise;
          first = false;
          const line = lines.shift();
          if (typeof line === 'string' || line === undefined) return { done: line === undefined, value: line };
          await at(line[0]);
          return { done: false, value: line[1] };
        },
        async return() {
          timeline.push(['close', now]);
          closePending.delete(close);
          close();
          return { done: true, value: undefined };
        },
      };
    },
  };
  const completion = forwardNotes(options).finally(() => { ended = true; });
  while (!ended) {
    await new Promise((resolve) => setImmediate(resolve));
    if (ended) break;
    const next = timers.sort((a, b) => a.at - b.at).shift();
    if (!next) {
      // The one-subscription baseline ignores the clock; release its pending read to observe its exit.
      for (const close of closePending) close();
      break;
    }
    now = next.at;
    next.wake();
  }
  return { code: await completion, subscriptions, timeline, calls, said, sendTimes };
}

// new behaviour: native reconnect and miss recovery preserve observed facts and close each stalled subscription
test('forwardNotes reconciles missed and reconnected snapshots without repeating stops', async (t) => {
  const scope = 'spenrolled';
  const subscribe = ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spenrolled', '--json'];
  const job = (address, card) => ({
    ...nativeForwardJob(address, card), labels: { 'fabraik.role': 'job', 'fabraik.space': scope, 'fabraik.card': card },
  });
  const snapshot = (seq, terminals) => JSON.stringify({ channel: null, seq, terminals });
  const missed = (seq, terminals) => JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq, terminals } });
  const t5 = job('t5', '42');
  const t6 = job('t6', '46');
  const t7 = job('t7', '44');
  const t11 = job('t11', '45');
  const t12 = { ...job('t12', '47'), keep: true };
  const lost = { ...t12, pid: null, foreground: undefined, status: null, reason: 'signaled', exit_code: null, signal: 9, finished_ms: null };
  const retained = [{ ...t6, turn: 1, status: { state: 'done' } }, { ...t7, turn: 1, status: { state: 'blocked' } },
    { ...t11, turn: 1, status: { state: 'error' } }, lost];

  const recovered = await observeAttempts(scope, [
    [snapshot(10, [t5, job('t8', '43')]), nativeForwardEvent(11, 'finished', 't8', NATIVE_FORWARD_FINISH),
      nativeForwardEvent(12, 'removed', 't8', {}), missed(40, []), nativeForwardEvent(39, 'created', 't5', t5),
      nativeForwardStatus(40, 't5', 'blocked'), missed(40, [])],
    [snapshot(3, [t6, t7, t11, t12]), nativeForwardStatus(4, 't6', 'done'), missed(8, retained),
      missed(8, retained), nativeForwardStatus(9, 't7', 'blocked'), nativeForwardStatus(10, 't11', 'error')],
  ]);
  assert.deepEqual(recovered.subscriptions.slice(0, 2), [subscribe, subscribe],
    'After the gap and old stream ending, the watcher must open the scoped recovery subscription.');
  assert.ok(recovered.calls.every(([verb, recipient]) => verb === 'send' && recipient === 't9'),
    'The lost scope is reported from saved identity without any inventory or vanished job read.');
  const notices = recovered.calls.flatMap(([, , line]) => line.split(' | '));
  assert.deepEqual(notices.sort(), [
    'Fabraik job watch spenrolled: card #42 terminal t5: outcome unavailable.',
    'Fabraik job watch spenrolled: card #43 terminal t8: finished.',
    'Fabraik job watch spenrolled: card #44 terminal t7: blocked.',
    'Fabraik job watch spenrolled: card #45 terminal t11: error.',
    'Fabraik job watch spenrolled: card #46 terminal t6: done.',
    'Fabraik job watch spenrolled: card #47 terminal t12: lost.',
  ]);

  for (const snapshotAt of [10_200, undefined]) {
    const attempt = await observeAttempts(scope, [null, null, snapshotAt === undefined ? null : [[snapshotAt, snapshot(3, [])]]]);
    assert.equal(attempt.code, 1);
    assert.deepEqual(attempt.subscriptions, [subscribe, subscribe, subscribe]);
    assert.deepEqual(attempt.timeline.filter(([action, , ms]) => action !== 'delay' || ms === 250 || ms === 1_000), [
      ['subscribe', 0], ['close', 3_000], ['delay', 3_000, 250], ['subscribe', 3_250],
      ['close', 6_250], ['delay', 6_250, 1_000], ['subscribe', 7_250], ['close', snapshotAt ?? 10_250],
    ]);
    assert.deepEqual(attempt.said.filter(({ line }) => line === 'forward-ready').map(({ at }) => at),
      snapshotAt === undefined ? [] : [10_200]);
    assert.deepEqual(attempt.said.filter(({ line }) => line.startsWith('forward-starting')).map(({ at }) => at), [0]);
    const recoveries = attempt.said.filter(({ line }) => line.startsWith('forward-recovering'));
    assert.equal(recoveries.length, 2);
    for (const { line } of recoveries) assert.match(line, /snapshot|subscrib/i);
    if (snapshotAt === undefined) {
      const paused = attempt.said.filter(({ line }) => line.startsWith('forward-paused'));
      assert.equal(paused.length, 1);
      assert.equal(paused[0].at, 10_250);
      assert.match(paused[0].line, /snapshot|subscrib/i);
    }
    assert.deepEqual(attempt.calls, []);
  }
  const heartbeat = JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 10 } });
  const healthy = await observeAttempts(scope, [null, null, [snapshot(10, []), [22_250, heartbeat], [37_250, heartbeat]], [], []]);
  assert.equal(healthy.code, 1);
  assert.deepEqual(healthy.subscriptions, Array.from({ length: 5 }, () => subscribe));
  assert.deepEqual(healthy.timeline.filter(([action]) => action !== 'delay'), [
    ['subscribe', 0], ['close', 3_000], ['subscribe', 3_250], ['close', 6_250], ['subscribe', 7_250],
    ['close', 37_250], ['subscribe', 37_500], ['close', 37_500], ['subscribe', 38_500], ['close', 38_500],
  ], 'A heartbeat at 30 seconds restores both retry slots, each on its due backoff.');

  await t.test('repair recovers stops of own jobs first seen after a stream gap', async () => {
    const own = (address, card, state, turn) => ({ ...job(address, card), parent: 't9', turn, status: { state } });
    const baseline = own('t13', '50', 'done', 1);
    const missedJobs = [baseline, own('t14', '51', 'done', 1),
      own('t17', '54', 'idle', 0), own('t18', '55', 'blocked', 1), own('t19', '56', 'error', 1),
      { ...own('t20', '57', 'working', 1), ...NATIVE_FORWARD_FINISH, state: 'finished', pid: null, status: null },
      own('t21', '58', 'working', 1)];
    const reconnectedJobs = [...missedJobs, own('t15', '52', 'idle', 1), own('t16', '53', 'done', 0)];
    const result = await observeAttempts(scope, [
      [snapshot(10, [baseline]), missed(11, missedJobs), missed(12, missedJobs)],
      [snapshot(3, reconnectedJobs), missed(4, reconnectedJobs)],
    ]);
    assert.deepEqual(result.calls.flatMap(([, , line]) => line.split(' | ')), [
      'Fabraik job watch spenrolled: card #51 terminal t14: done.',
      'Fabraik job watch spenrolled: card #52 terminal t15: idle.',
      'Fabraik job watch spenrolled: card #53 terminal t16: done.',
    ]);
  });

  await t.test('repair recovers newer inherited blocked and error turns once', async () => {
    const idleBlocked = { ...job('t13', '50'), status: { state: 'idle' } };
    const idleError = { ...job('t14', '51'), status: { state: 'idle' } };
    const stopped = [{ ...idleBlocked, status: { state: 'blocked' } }, { ...idleError, status: { state: 'error' } }];
    const stoppedAt = (turn) => [...stopped, { ...t7, turn, status: { state: 'blocked' } },
      { ...t11, turn, status: { state: 'error' } }];
    const result = await observeAttempts(scope, [[
      snapshot(10, [idleBlocked, idleError, t7, t11]),
      nativeForwardStatus(11, 't13', 'blocked'), nativeForwardStatus(12, 't14', 'error'),
      nativeForwardStatus(13, 't7', 'blocked'), nativeForwardStatus(14, 't11', 'error'),
      [10, missed(16, stoppedAt(1))], [20, missed(17, stoppedAt(2))], [30, missed(18, stoppedAt(2))],
    ]]);
    assert.deepEqual(result.calls.flatMap(([, , line], index) =>
      line.split(' | ').map((note) => [result.sendTimes[index], note])), [
      [0, 'Fabraik job watch spenrolled: card #50 terminal t13: blocked.'],
      [0, 'Fabraik job watch spenrolled: card #51 terminal t14: error.'],
      [0, 'Fabraik job watch spenrolled: card #44 terminal t7: blocked.'],
      [0, 'Fabraik job watch spenrolled: card #45 terminal t11: error.'],
      [20, 'Fabraik job watch spenrolled: card #44 terminal t7: blocked.'],
      [20, 'Fabraik job watch spenrolled: card #45 terminal t11: error.'],
    ]);
  });
});

// A trace step is [clock in ms, line]. Returns the stall notices the watcher sent, in sorted order.
async function observeStallNotices(steps) {
  let clock = 0;
  const run = await observeNativeForwarding(steps.map(([ms, line]) => () => {
    clock = ms;
    return line;
  }), { now: () => clock });
  return run.sends.flatMap(([, , text]) => text.split(' | ')).filter((notice) => notice.includes('quiet for')).sort();
}

const stallBeat = (ms) => [ms, JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 10 } })];

const stallInherited = nativeForwardJob('t5', '42');

const stallOwn = nativeForwardJob('t6', '43', 't9');

const stallNotice = (card, address) => `Fabraik job watch sp1: card #${card} terminal ${address}: quiet for 45 minutes while working.`;

const missed = (seq, terminals) => JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq, terminals } });

// new behaviour: a live working job quiet for 45 minutes is reported once, for own and inherited jobs alike
test('forwardNotes sends one stall notice for each job quiet in working for 45 minutes', async () => {
  const start = [[0, nativeForwardSnapshot([stallInherited, stallOwn])], stallBeat(0)];
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_699_999)]), [],
    'One millisecond short of 45 minutes sends nothing.');
  const expected = [stallNotice(42, 't5'), stallNotice(43, 't6')];
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000)]), expected);
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000), stallBeat(2_715_000), stallBeat(9_000_000)]),
    expected, 'Later heartbeats in the same quiet period add no second notice.');
});

// new behaviour: status, turn and restart activity of a working job each start the 45 minute window again
test('forwardNotes restarts the quiet window when a working job shows activity', async () => {
  const activities = {
    'a status event that stays working': [nativeForwardStatus(11, 't5', 'working')],
    'a turn advance': [nativeForwardEvent(11, 'turn', 't5', { turn: 1, state: 'working' })],
    'working to blocked to working': [nativeForwardStatus(11, 't5', 'blocked'), nativeForwardStatus(12, 't5', 'working')],
    'a restarted record': [nativeForwardEvent(11, 'restarted', 't5', stallInherited)],
  };
  const start = [[0, nativeForwardSnapshot([stallInherited])], stallBeat(0)];
  for (const [name, lines] of Object.entries(activities)) {
    const active = [...start, ...lines.map((line) => [1_800_000, line]), stallBeat(1_800_000)];
    assert.deepEqual(await observeStallNotices([...active, stallBeat(4_499_999)]), [], `${name}: window not yet over`);
    assert.deepEqual(await observeStallNotices([...active, stallBeat(4_500_000)]), [stallNotice(42, 't5')],
      `${name}: 45 minutes after the activity`);
  }
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000),
    [2_800_000, nativeForwardStatus(11, 't5', 'working')], stallBeat(2_800_000), stallBeat(5_500_000)]),
  [stallNotice(42, 't5'), stallNotice(42, 't5')], 'Activity after a notice opens a new window with its own notice.');
});

// new behaviour: a refresh that changes nothing keeps the window, and a job that is not working is never reported
test('forwardNotes keeps the quiet window across an unchanged snapshot and never reports a job that is not working', async () => {
  const start = [[0, nativeForwardSnapshot([stallInherited])], stallBeat(0)];
  assert.deepEqual(await observeStallNotices([...start, [1_800_000, missed(20, [stallInherited])], stallBeat(2_700_000)]),
    [stallNotice(42, 't5')], 'An unchanged missed snapshot keeps the window open since 0.');
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000), [2_800_000, missed(20, [stallInherited])],
    stallBeat(2_900_000), stallBeat(9_000_000)]), [stallNotice(42, 't5')],
  'An unchanged missed snapshot after a notice adds none.');
  const advanced = [1_800_000, missed(20, [{ ...stallInherited, turn: 1 }])];
  assert.deepEqual(await observeStallNotices([...start, advanced, stallBeat(1_800_000), stallBeat(4_499_999)]), [],
    'A missed snapshot with a higher turn restarts the window.');
  assert.deepEqual(await observeStallNotices([...start, advanced, stallBeat(1_800_000), stallBeat(4_500_000)]),
    [stallNotice(42, 't5')]);

  const quiet = ['idle', 'done', 'blocked', 'error', null].map((state, index) => ({
    ...nativeForwardJob(`t${20 + index}`, String(60 + index)), status: state === null ? null : { state },
  }));
  const working = [nativeForwardJob('t30', '70'), nativeForwardJob('t31', '71')];
  assert.deepEqual(await observeStallNotices([[0, nativeForwardSnapshot([...quiet, ...working])], stallBeat(0),
    [1_000, nativeForwardEvent(11, 'lost', 't30', { reason: 'signaled', exit_code: null, signal: 9, finished_ms: null })],
    [1_000, nativeForwardEvent(12, 'finished', 't31', NATIVE_FORWARD_FINISH)], stallBeat(9_000_000)]), [],
  'Jobs not working, lost or finished are never reported.');
});

// new behaviour: a snapshot that shows a new status message restarts the 45 minute window, one that shows the same does not
test('forwardNotes restarts the quiet window when a snapshot shows a new status message', async () => {
  const compiling = { ...stallInherited, status: { state: 'working', msg: 'Compiling' } };
  const linking = { ...compiling, status: { state: 'working', msg: 'Linking' } };
  const start = [[0, nativeForwardSnapshot([compiling])], stallBeat(0)];
  const changed = [...start, [1_800_000, missed(20, [linking])], stallBeat(1_800_000)];
  assert.deepEqual(await observeStallNotices([...changed, stallBeat(4_499_999)]), [],
    'A missed snapshot with a new status message restarts the window.');
  assert.deepEqual(await observeStallNotices([...changed, stallBeat(4_500_000)]), [stallNotice(42, 't5')]);
  const event = nativeForwardEvent(11, 'status', 't5', { status: linking.status, records: {}, reported: true });
  assert.deepEqual(await observeStallNotices([...start, [1_800_000, event], stallBeat(1_800_000),
    [3_000_000, missed(20, [linking])], stallBeat(4_500_000)]), [stallNotice(42, 't5')],
  'A snapshot that shows the same message as the status event changes nothing.');
});

// The notices in `calls`, every one a `hc send`, in order; one send may join several.
const sentNotices = (calls) => calls.flatMap(([, , line]) => line.split(' | '));

// new behaviour: a remote job's stops reach the Coordinator once each, whether its parent is this Coordinator or an earlier one
test('ANTI-REGRESSION: 675 forwardNotes sends each remote stop once for its own and inherited children', async () => {
  for (const parent of ['t2', 't9']) {
    const job = nativeForwardJob('macbook/t7', '71', parent);
    const turn = (seq, number, state) => nativeForwardEvent(seq, 'turn', 'macbook/t7', { turn: number, state });
    const status = (seq, state) => nativeForwardStatus(seq, 'macbook/t7', state);
    const run = await observeNativeForwarding([
      nativeForwardSnapshot([job]),
      status(11, 'blocked'), turn(12, 1, 'blocked'), status(13, 'working'),
      status(14, 'error'), turn(15, 2, 'error'), status(16, 'working'),
      status(17, 'done'), turn(18, 3, 'done'),
      status(19, 'idle'), status(20, 'blocked'),
      nativeForwardEvent(21, 'status', 'macbook/t7',
        { status: { state: 'blocked', msg: 'Still at the question' }, records: {}, reported: true }),
      nativeForwardEvent(22, 'finished', 'macbook/t7', NATIVE_FORWARD_FINISH),
      nativeForwardEvent(23, 'created', 'macbook/t7',
        { ...job, ...NATIVE_FORWARD_FINISH, state: 'finished', pid: null, status: null, status_ms: null, turn: 3 }),
      nativeForwardEvent(24, 'removed', 'macbook/t7', {}),
    ]);
    assert.deepEqual(sentNotices(run.sends), [
      'Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.',
      'Fabraik job watch sp1: card #71 terminal macbook/t7: error.',
      'Fabraik job watch sp1: card #71 terminal macbook/t7: done.',
      'Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.',
      'Fabraik job watch sp1: card #71 terminal macbook/t7: finished.',
    ], `parent ${parent}: ${run.said.join('\n')}`);
  }
  const capital = await observeNativeForwarding([
    nativeForwardSnapshot([nativeForwardJob('Mac-Mini/t8', '72')]), nativeForwardStatus(11, 'Mac-Mini/t8', 'blocked'),
  ]);
  assert.deepEqual(sentNotices(capital.sends), ['Fabraik job watch sp1: card #72 terminal Mac-Mini/t8: blocked.'],
    capital.said.join('\n'));
});

// new behaviour: a remote terminal that no local parent claims is passed over unread, and the jobs beside it still report
test('ANTI-REGRESSION: 675 forwardNotes skips foreign remote terminals without pausing local jobs', async () => {
  // A parent left undefined is absent from the wire record.
  const foreign = (first) => ['macbook/t2', null, undefined, 7].map((parent, index) =>
    ({ ...nativeForwardJob(`macbook/t${first + index}`, '04'), parent }));
  const run = await observeNativeForwarding([
    nativeForwardSnapshot([nativeForwardJob('t5', '42'), nativeForwardJob('macbook/t7', '71'), ...foreign(20)]),
    ...foreign(30).map((record, index) => nativeForwardEvent(11 + index, 'created', record.address, record)),
    ...foreign(40).map((record, index) => nativeForwardEvent(15 + index, 'labels', record.address,
      { labels: record.labels, record })),
    nativeForwardStatus(19, 't5', 'blocked'),
    nativeForwardStatus(20, 'macbook/t7', 'blocked'),
  ]);
  assert.deepEqual(sentNotices(run.sends), [
    'Fabraik job watch sp1: card #42 terminal t5: blocked.',
    'Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.',
  ], run.said.join('\n'));
});

// new behaviour: a remote record that claims a local parent is this machine's child, so a bad one pauses the watch visibly
test('ANTI-REGRESSION: 675 forwardNotes refuses a malformed remote record that claims a local parent', async () => {
  const record = nativeForwardJob('macbook/t7', '04');
  for (const lines of [[nativeForwardSnapshot([record])],
    [nativeForwardSnapshot(), nativeForwardEvent(11, 'created', 'macbook/t7', record)]]) {
    const run = await observeNativeForwarding(lines);
    assert.ok(run.said.includes('forward-recovering: malformed card for macbook/t7.'), run.said.join('\n'));
    assert.deepEqual(run.sends, []);
    assert.equal(run.code, 1);
  }
});

// new behaviour: a same-generation record, a gap or a reconnect neither repeats a remote stop nor loses one
test('ANTI-REGRESSION: 675 forwardNotes reconciles remote replacements, gaps and reconnects without repeating a stop', async () => {
  const sent = nativeForwardJob('macbook/t7', '71');
  const recreated = await observeNativeForwarding([
    nativeForwardSnapshot([sent]), nativeForwardStatus(11, 'macbook/t7', 'blocked'),
    nativeForwardEvent(12, 'created', 'macbook/t7', { ...sent, status: { state: 'blocked' } }),
  ]);
  assert.deepEqual(sentNotices(recreated.sends), ['Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.'],
    recreated.said.join('\n'));

  const stops = /** @type {const} */ ([['macbook/t21', '81', 'blocked'], ['macbook/t22', '82', 'error'],
    ['macbook/t23', '83', 'done'], ['macbook/t24', '84', 'idle']]);
  const working = stops.map(([address, card]) => ({ ...nativeForwardJob(address, card), turn: 1 }));
  const stopped = working.map((job, index) => ({ ...job, status: { state: stops[index][2] } }));
  const turned = stopped.map((job) => ({ ...job, turn: 2 }));
  const turns = (first) => stops.map(([address, , state], index) =>
    nativeForwardEvent(first + index, 'turn', address, { turn: 2, state }));
  const expected = [
    'Fabraik job watch sp1: card #81 terminal macbook/t21: blocked.',
    'Fabraik job watch sp1: card #82 terminal macbook/t22: error.',
    'Fabraik job watch sp1: card #83 terminal macbook/t23: done.',
    'Fabraik job watch sp1: card #84 terminal macbook/t24: idle.',
  ];
  const created = await observeNativeForwarding([nativeForwardSnapshot(working),
    ...stopped.map((job, index) => nativeForwardEvent(11 + index, 'created', job.address, job)), ...turns(15)]);
  assert.deepEqual(sentNotices(created.sends), expected, `created, then turn events: ${created.said.join('\n')}`);
  const gap = await observeNativeForwarding([nativeForwardSnapshot(working), missed(20, stopped), ...turns(21)]);
  assert.deepEqual(sentNotices(gap.sends), expected, `missed, then turn events: ${gap.said.join('\n')}`);
  const reconnected = await observeAttempts('sp1', [[nativeForwardSnapshot(working)],
    [nativeForwardSnapshot(stopped), ...turns(11)]]);
  assert.deepEqual(sentNotices(reconnected.calls), expected, 'second subscription, then turn events');
  const twice = await observeNativeForwarding([nativeForwardSnapshot(working), missed(20, stopped), missed(30, turned)]);
  assert.deepEqual(sentNotices(twice.sends), expected, `missed, then missed: ${twice.said.join('\n')}`);

  // The record at turn 8 hides a whole second working phase, which its turn event then reports.
  for (const state of ['blocked', 'error']) {
    const job = { ...nativeForwardJob('macbook/t25', '85'), turn: 7 };
    const hidden = await observeNativeForwarding([nativeForwardSnapshot([job]),
      nativeForwardStatus(11, 'macbook/t25', state),
      nativeForwardEvent(12, 'created', 'macbook/t25', { ...job, turn: 8, status: { state } }),
      nativeForwardEvent(13, 'turn', 'macbook/t25', { turn: 9, state })]);
    assert.deepEqual(sentNotices(hidden.sends), [
      `Fabraik job watch sp1: card #85 terminal macbook/t25: ${state}.`,
      `Fabraik job watch sp1: card #85 terminal macbook/t25: ${state}.`,
    ], hidden.said.join('\n'));
  }

  const job = { ...nativeForwardJob('macbook/t26', '86'), turn: 1 };
  const reported = { ...job, turn: 2, status: { state: 'blocked' } };
  const unchanged = await observeNativeForwarding([nativeForwardSnapshot([job]),
    nativeForwardStatus(11, 'macbook/t26', 'blocked'),
    nativeForwardEvent(12, 'turn', 'macbook/t26', { turn: 2, state: 'blocked' }),
    missed(13, []), missed(14, []), missed(15, [reported]), missed(16, [reported])]);
  assert.deepEqual(sentNotices(unchanged.sends), [
    'Fabraik job watch sp1: card #86 terminal macbook/t26: blocked.',
    'Fabraik job watch sp1: card #86 terminal macbook/t26: outcome unavailable.',
  ], `absent, then back unchanged: ${unchanged.said.join('\n')}`);
  const newly = await observeNativeForwarding([nativeForwardSnapshot([job]), missed(11, []),
    missed(12, [{ ...job, status: { state: 'blocked' } }]),
    nativeForwardEvent(13, 'turn', 'macbook/t26', { turn: 2, state: 'blocked' })]);
  assert.deepEqual(sentNotices(newly.sends), [
    'Fabraik job watch sp1: card #86 terminal macbook/t26: outcome unavailable.',
    'Fabraik job watch sp1: card #86 terminal macbook/t26: blocked.',
  ], `absent, then back newly blocked: ${newly.said.join('\n')}`);
});

// new behaviour: only a live remote job that leaves unfinished has an unknown outcome; a local removal stays silent
test('ANTI-REGRESSION: 675 forwardNotes reports outcome unavailable only when a live remote job is removed or replaced', async () => {
  const [removed, replaced, lostParent, done] = [['macbook/t21', '81'], ['macbook/t22', '82'], ['macbook/t23', '83'],
    ['macbook/t24', '84']].map(([address, card]) => nativeForwardJob(address, card));
  const run = await observeNativeForwarding([
    nativeForwardSnapshot([removed, replaced, lostParent, done, nativeForwardJob('t5', '42')]),
    nativeForwardEvent(11, 'removed', 't5', {}),
    nativeForwardEvent(12, 'removed', 'macbook/t21', {}),
    nativeForwardEvent(13, 'created', 'macbook/t22', { ...replaced, created_ms: replaced.created_ms + 1 }),
    nativeForwardEvent(14, 'created', 'macbook/t23',
      { ...lostParent, parent: 'macbook/t2', created_ms: lostParent.created_ms + 1 }),
    nativeForwardEvent(15, 'finished', 'macbook/t24', NATIVE_FORWARD_FINISH),
    nativeForwardEvent(16, 'removed', 'macbook/t24', {}),
  ]);
  assert.deepEqual(sentNotices(run.sends), [
    'Fabraik job watch sp1: card #81 terminal macbook/t21: outcome unavailable.',
    'Fabraik job watch sp1: card #82 terminal macbook/t22: outcome unavailable.',
    'Fabraik job watch sp1: card #83 terminal macbook/t23: outcome unavailable.',
    'Fabraik job watch sp1: card #84 terminal macbook/t24: finished.',
  ], run.said.join('\n'));
});

// new behaviour: what a gap or a replacement has already announced stays announced when the rest of it arrives late
test('ANTI-REGRESSION: 675 forwardNotes announces one remote stop once when its status, turn or return arrives late', async () => {
  const job = { ...nativeForwardJob('macbook/t7', '71'), turn: 1 };
  const replaced = { ...job, created_ms: job.created_ms + 1 };
  const unavailable = 'Fabraik job watch sp1: card #71 terminal macbook/t7: outcome unavailable.';
  const traces = {
    'gone in a gap, then removed': [[missed(11, []), nativeForwardEvent(12, 'removed', 'macbook/t7', {})], [unavailable]],
    'gone in a gap, then replaced': [[missed(11, []), nativeForwardEvent(12, 'created', 'macbook/t7', replaced)], [unavailable]],
    'replaced already stopped, then a status with no new turn': [
      [nativeForwardEvent(11, 'created', 'macbook/t7', { ...replaced, turn: 2, status: { state: 'idle' } }),
        nativeForwardStatus(12, 'macbook/t7', 'done')],
      [unavailable, 'Fabraik job watch sp1: card #71 terminal macbook/t7: idle.']],
    'stopped, then its turn seen only in a gap': [
      [nativeForwardStatus(11, 'macbook/t7', 'blocked'), missed(12, [{ ...job, turn: 2, status: { state: 'idle' } }])],
      ['Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.']],
  };
  for (const [name, [lines, expected]] of Object.entries(traces)) {
    const run = await observeNativeForwarding([nativeForwardSnapshot([job]), ...lines]);
    assert.deepEqual(sentNotices(run.sends), expected, `${name}: ${run.said.join('\n')}`);
  }
});

// new behaviour: card #675, criterion 1. Oracle: review r1's finding that a stop first seen in a refresh is sent again by its
// own turn event. The last three traces are controls that keep a later stop.
test('ANTI-REGRESSION: 675 forwardNotes sends a stop first seen in a refresh once and still sends the next one', async () => {
  const job = { ...nativeForwardJob('macbook/t7', '71'), turn: 1, status: { state: 'idle' } };
  const showing = (state) => ({ ...job, status: { state } });
  const replaced = { ...showing('blocked'), created_ms: job.created_ms + 1 };
  const turn = (state) => nativeForwardEvent(14, 'turn', 'macbook/t7', { turn: 2, state });
  const nextStop = (state) => [missed(11, [showing('blocked')]), nativeForwardStatus(12, 'macbook/t7', 'working'),
    nativeForwardStatus(13, 'macbook/t7', state), turn(state)];
  const blocked = 'Fabraik job watch sp1: card #71 terminal macbook/t7: blocked.';
  const error = 'Fabraik job watch sp1: card #71 terminal macbook/t7: error.';
  const done = 'Fabraik job watch sp1: card #71 terminal macbook/t7: done.';
  const idle = 'Fabraik job watch sp1: card #71 terminal macbook/t7: idle.';
  const unavailable = 'Fabraik job watch sp1: card #71 terminal macbook/t7: outcome unavailable.';
  /** @type {Record<string, [object[], string[], string[]]>} */
  const traces = {
    'blocked in a gap, then its turn': [[job], [missed(11, [showing('blocked')]), turn('blocked')], [blocked]],
    'error in a gap, then its turn': [[job], [missed(11, [showing('error')]), turn('error')], [error]],
    'done in a gap, then its turn': [[job], [missed(11, [showing('done')]), turn('done')], [done]],
    'replaced already blocked, then its turn': [[job], [nativeForwardEvent(11, 'created', 'macbook/t7', replaced), turn('blocked')],
      [unavailable, blocked]],
    'first seen already blocked, then its turn': [[], [missed(11, [showing('blocked')]), turn('blocked')], [blocked]],
    'blocked in a gap, then working and done': [[job], nextStop('done'), [blocked, done]],
    'blocked in a gap, then working and idle': [[job], nextStop('idle'), [blocked, idle]],
    'blocked in a gap, then a second gap and a turn': [[job],
      [missed(11, [showing('blocked')]), missed(12, [showing('blocked')]), turn('blocked')], [blocked, blocked]],
  };
  const outcomes = {};
  const expected = {};
  for (const [name, [opening, lines, notices]] of Object.entries(traces)) {
    const run = await observeNativeForwarding([nativeForwardSnapshot(opening), ...lines]);
    outcomes[name] = sentNotices(run.sends);
    expected[name] = notices;
  }
  assert.deepEqual(outcomes, expected, JSON.stringify(outcomes));
});

// The forward-watch wire listing: the project space with its Coordinator tab holding t9.
const forwardListing = (name, folder) => ({ spaces: [{ ...space('sp1', name, [], null, folder), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] });

function forwardFinishWire(t, { parent = 't9', replace = false } = {}) {
  const watch = ['forward-watch', '--coordinator', 't9', '--space', 'sp1'];
  const hc = {
    events: [[nativeForwardSnapshot([nativeForwardJob('t5', '42')]), nativeForwardStatus(11, 't5', null),
      nativeForwardEvent(12, 'turn', 't5', { turn: 1, state: null }),
      nativeForwardEvent(13, 'finished', 't5', NATIVE_FORWARD_FINISH), ''].join('\n'), '', ''],
    'get:t8:--json': '',
    'get:t9:--json': /** @type {string | string[]} */ (''),
  };
  const { calls, run } = wireFixture(t, { hc, listing: (name, root) => {
    const coordinator = { ...liveRecord({ foregroundPid: 100 }), address: 't9', cwd: root, parent: null,
      created_ms: 1795090122000, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' } };
    hc['get:t8:--json'] = JSON.stringify(forwardWatcherRecord('t8', parent, root, 'sp1', watch));
    hc['get:t9:--json'] = replace ? [JSON.stringify(coordinator), JSON.stringify({ ...coordinator, created_ms: 1795090123000 })] : JSON.stringify(coordinator);
    return forwardListing(name, root);
  } });
  return { calls, run: () => run(watch, { HC_TERMINAL_ID: 't8' }) };
}

// new behaviour: only the recipient's own watcher can send, and a replacement cannot inherit that consent
test('ANTI-REGRESSION: forward-watch refuses a valid address owned by another coordinator', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const observe = (options) => {
    const { run, calls } = forwardFinishWire(t, options);
    const watched = run();
    return { status: watched.status, output: watched.stdout + watched.stderr,
      sends: calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args) };
  };
  const foreign = observe({ parent: 't7' });
  const replaced = observe({ replace: true });
  assert.deepEqual({ foreign: foreign.sends, replaced: replaced.sends }, { foreign: [], replaced: [] },
    `Both watches must refuse before sending.\nWrong parent: ${foreign.output}\nReplaced recipient: ${replaced.output}`);
  assert.equal(foreign.status, 1, foreign.output);
  assert.ok(foreign.output.split('\n').includes('Job notes refused: watcher t8 is not a child of coordinator t9.'), foreign.output);
  assert.equal(replaced.status, 1, replaced.output);
  assert.match(replaced.output, /^forward-ready$/m);
  assert.match(replaced.output, /^Job notes refused: (?=[^\n]*\bt9\b)[^\n]*\b(?:identity|generation|creat(?:ion|ed))\b/m);
});

// new behaviour: the forward-watch command sends one line to its verified coordinator without reading a tracker
test('ANTI-REGRESSION: forwarding an earlier coordinator job notes makes no tracker request', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { calls, run } = forwardFinishWire(t);
  const watched = run();
  assert.equal(watched.status, 1, watched.stdout + watched.stderr);
  assert.match(watched.stdout, /^forward-ready$/m);
  assert.match(watched.stdout, /hc events ended/);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'events').map(({ args }) => args),
    Array.from({ length: 3 }, () => ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=sp1', '--json']));
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args),
    [['send', 't9', 'Fabraik job watch sp1: card #42 terminal t5: finished.']]);
});

// new behaviour: forward-watch refuses a malformed operand shape with exit 2 and its usage, before any call
test('forward-watch with malformed operands prints usage and calls nothing', (t) => {
  const { calls, run } = wireFixture(t, { listing: forwardListing });
  for (const operands of [[], ['--coordinator', 't9'], ['--space', 'sp1'], ['--coordinator', 'host:t9', '--space', 'sp1'],
    ['--coordinator', 't9', '--space', 'sp1', 'extra'], ['--coordinator', 't9', '--space'],
    ['--project'], ['--project', '--bad', '--coordinator', 't9', '--space', 'sp1']]) {
    const refused = run(['forward-watch', ...operands]);
    assert.equal(refused.status, 2, `${operands.join(' ')}: ${refused.stdout}${refused.stderr}`);
    assert.ok(refused.stderr.includes('forward-watch [--project <name>] --coordinator <address> --space <space id>'), refused.stderr);
  }
  assert.deepEqual(calls(), []);
});

// A jobFixture for the coordinator `coordinator` (t1 unless given) of the named space, whose tabs are `tabs`, holding `jobs`:
// each a job terminal of card `card`, a child of `parent`, `working` unless finished; and `forwarders`: each a note forwarder
// terminal, a child of `parent`, live or finished with `exit`, labelled `herdr.tab=<tab>` where it names a `tab`. `ls` and `get`
// both carry each terminal's parent and state. `forward` runs from `coordinator` unless its options say otherwise.
/** @param {{ coordinator?: string, scope?: string, tabs?: [string, string][], jobs?: { address: string, card: number, parent: string, state?: string }[], forwarders?: { address: string, parent: string, state?: string, exit?: number | null, tab?: string }[] }} options */
function forwardFixture({ coordinator = 't1', scope = 'spproject1', tabs = [['tb1', '1']], jobs = [], forwarders = [] }) {
  const fixture = jobFixture({ spaces: [space(scope, 'fabraik', tabs, null, ROOT)], pages: READY_BOARD() });
  const record = fixture.details.t0;
  delete fixture.details.t0;
  fixture.details[coordinator] = { ...record, address: coordinator };
  fixture.coordinatorAddresses = [coordinator];
  fixture.details.t10 = forwardWatcherRecord('t10', coordinator, ROOT, scope, ['forward-watch', '--coordinator', coordinator, '--space', scope]);
  const forward = fixture.forward;
  fixture.forward = (options = {}) => forward({ parent: coordinator, ...options });
  for (const { address, card, parent, state = 'live' } of jobs) {
    fixture.addJob(address, card, 'claude', 'working', { 'fabraik.space': scope });
    Object.assign(fixture.terminals[fixture.terminals.length - 1], { parent, state });
    Object.assign(fixture.details[address], { parent, state, status_ms: 100 });
    if (state !== 'live') Object.assign(fixture.details[address], { status: null, status_ms: null, exit_code: 0, reason: 'exited' });
  }
  for (const { address, parent, state = 'finished', exit = 0, tab } of forwarders) {
    const finished = state === 'finished' ? { exit_code: exit, reason: 'exited' } : { exit_code: null };
    fixture.terminals.push({ address, name: `${parent}-notes`, parent, state, ...finished });
    fixture.details[address] = { address, name: `${parent}-notes`, state, parent, pid: 300, argv: [process.execPath], foreground: { name: 'node', pid: 300 },
      created_ms: 1795090122648, status: null, ...finished, labels: { 'fabraik.role': 'forwarder', 'fabraik.space': scope, ...(tab ? { 'herdr.tab': tab } : {}) } };
  }
  return fixture;
}

test("forward replaces a predecessor's finished watcher in the job notes tab and leaves other tabs open when no job of an earlier coordinator runs", async () => {
  const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tbnotes', 'job notes'], ['tbother', 'job notes']],
    jobs: [{ address: 't4', card: 41, parent: 't1' }, { address: 't5', card: 42, parent: 't3', state: 'finished' }],
    forwarders: [{ address: 't6', parent: 't3', exit: 0, tab: 'tbnotes' }] });
  fixture.replies['watch-69de693fe527f11db8c61a54f2'] = { code: 0, stdout: JSON.stringify(fixture.details.t6), stderr: '' };
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 0, fixture.lines.join('\n'));
  assert.equal(fixture.runs().length, 1);
  assert.ok(fixture.runs()[0].includes('herdr.tab=tbnotes'), 'the watcher reuses the job notes tab');
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm'), [['rm', 't6']]);
  assert.deepEqual(fixture.app.filter(([, command]) => command === 'tab.close' || command === 'tab.new'), [],
    'the job notes tab and the unrelated tab both stay open');
});

// On macOS Herdr names a native Claude Code process after its version; the shell that started it is the terminal's own process.
const MAC_CLAUDE = liveRecord({ foreground: '2.1.356', argv: ['/bin/zsh', '-lic', 'claude'], status: { app: 'claude-code', state: 'done' }, pid: 100, foregroundPid: 101 });
MAC_CLAUDE.foreground.argv = ['claude', '--permission-mode', 'auto'];

test("ANTI-REGRESSION: on macOS a version-named Claude Code Coordinator cannot remove a predecessor's note forwarder", async (t) => {
  t.mock.property(process, 'platform', 'darwin');
  const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tbnotes', 'job notes']],
    jobs: [{ address: 't4', card: 41, parent: 't1' }, { address: 't5', card: 42, parent: 't3', state: 'finished' }],
    forwarders: [{ address: 't6', parent: 't3', exit: 0, tab: 'tbnotes' }] });
  fixture.details.t1 = { ...fixture.details.t1, ...MAC_CLAUDE };
  assert.equal(await fixture.forward(), 1, fixture.lines.join('\n'));
  assert.deepEqual(fixture.calls.filter(([verb]) => ['rm', 'run'].includes(verb)), []);
});

// new behaviour: a live job of an earlier coordinator starts one notifying forwarder, the coordinator's child, in tab job notes
test('forward starts the watch in the job notes tab as a child of the coordinator', async () => {
  const scope = 'spf3b4b3fb4f3db9fe3e0711507bdc212c';
  const fixture = forwardFixture({ scope, jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  fixture.details.t10 = forwardWatcherRecord('t10', 't1', ROOT, scope, ['forward-watch', '--coordinator', 't1', '--space', scope]);
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 0, fixture.lines.join('\n'));
  const [created] = fixture.app.filter(([, command]) => command === 'tab.new');
  assert.deepEqual(flagsOf(created), { space: scope, name: 'job notes', folder: ROOT, focus: 'false', mod: 'help' });
  assert.deepEqual(fixture.runs(), [['run', '--bg', '--parent', 't1', '--name', 'watch-2e9c61648614813d5e33aa2b38', '--cwd', ROOT,
    '--label', 'herdr.space=spf3b4b3fb4f3db9fe3e0711507bdc212c', '--label', 'herdr.tab=tb-job-notes', '--label', 'fabraik.role=forwarder', '--label', 'fabraik.space=spf3b4b3fb4f3db9fe3e0711507bdc212c',
    '--json', '--', process.execPath, join(ROOT, 'scripts', 'coordinator.mjs'), 'forward-watch', '--coordinator', 't1', '--space', 'spf3b4b3fb4f3db9fe3e0711507bdc212c']]);
  for (const flag of ['--no-notify', '--keep', '--outlive-parent']) assert.ok(!fixture.runs()[0].includes(flag), `the run carries no ${flag}`);
  assert.equal(fixture.helpPanes.size, 0, 'the Help pane is closed once the watch is adopted');
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'read').at(-1), ['read', 't10', '--lines', '5']);
});

// new behaviour: forward refuses before any change unless HC_TERMINAL_ID is the sole running Claude, Codex or Antigravity Coordinator
test('forward refuses when it is not run from the sole coordinator', async () => {
  const other = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  const twin = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  twin.coordinatorAddresses = ['t1', 't8'];
  twin.details.t8 = { ...liveRecord({ foregroundPid: 100 }), address: 't8', cwd: ROOT };
  for (const [label, fixture, parent] of /** @type {const} */ ([['another terminal', other, 't7'], ['a second coordinator', twin, 't1'], ['no terminal', other, undefined]])) {
    fixture.lines.length = 0;
    assert.equal(await fixture.forward({ parent }), 1, label);
    assert.match(fixture.lines.join('\n'), /HC_TERMINAL_ID/, label);
    assert.deepEqual(fixture.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), [], label);
    assert.ok(!fixture.app.some(([verb]) => verb === 'do'), `${label} changes no tab`);
  }
});

test('1211 forward starts the watch from the sole Antigravity Coordinator and refuses an unrecognised foreground', async () => {
  const running = (foreground, status) => ({ ...liveRecord({ foreground, argv: ['/usr/bin/env', foreground], status, foregroundPid: 100 }), address: 't1', cwd: ROOT });
  const antigravity = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  antigravity.details.t1 = running('agy', { app: 'antigravity', state: 'idle' });
  antigravity.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await antigravity.forward(), 0, antigravity.lines.join('\n'));
  assert.deepEqual(antigravity.runs().map((run) => run.slice(0, 4)), [['run', '--bg', '--parent', 't1']]);

  const unrecognised = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  unrecognised.details.t1 = running('python', { state: 'idle' });
  assert.equal(await unrecognised.forward(), 1, unrecognised.lines.join('\n'));
  assert.match(unrecognised.lines.join('\n'), /HC_TERMINAL_ID/);
  assert.deepEqual(unrecognised.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), []);
  assert.ok(!unrecognised.app.some(([verb]) => verb === 'do'), 'no tab is changed');
});

// new behaviour: the coordinator's own forwarder that stopped with a failure is reported, kept for reading, and not replaced
test('forward reports a stopped forwarder and starts none', async () => {
  const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tbnotes', 'job notes']], jobs: [{ address: 't5', card: 42, parent: 't3' }],
    forwarders: [{ address: 't6', parent: 't1', exit: 1 }] });
  const lastLine = 'Job notes stopped: hc events ended while a job of an earlier coordinator is still running.';
  fixture.replies['read t6'] = { code: 0, stdout: `forward-ready\n${lastLine}\n`, stderr: '' };
  assert.equal(await fixture.forward(), 4, fixture.lines.join('\n'));
  const said = fixture.lines.join('\n');
  assert.ok(said.includes(lastLine), said);
  assert.match(said, /\bexit\b[^\n]*\b1\b/i, 'its exit is printed');
  assert.deepEqual(fixture.runs(), []);
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm' || verb === 'kill'), [], 'the stopped forwarder is kept');
});

// new behaviour: a watch that never prints forward-ready fails the start and stays visible for the coordinator to read
test('forward fails when the watch never shows forward-ready', async () => {
  const fixture = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  fixture.replies['read t10'] = { code: 0, stdout: 'Job notes stopped: hc ls could not list the job terminals: exit 1\n', stderr: '' };
  let now = 0;
  assert.equal(await fixture.forward({ now: () => now, delay: async (ms) => { now += ms; } }), 4, fixture.lines.join('\n'));
  assert.match(fixture.lines.join('\n'), /forward-ready.*deadline/);
  assert.equal(fixture.runs().length, 1);
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'read'), Array.from({ length: 120 }, () => ['read', 't10', '--lines', '5']));
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm' || verb === 'kill'), [], 'the watch terminal is left visible');
});

// new behaviour: a screen marker establishes readiness only after a fresh scoped live identity check
test('forward reports exhausted recovery only for confirmed live jobs', async (t) => {
  const scope = 'spproject1';
  const name = 'watch-69de693fe527f11db8c61a54f2';
  const paused = 'forward-paused: hc events ended before Herdr subscribed.';
  const inventory = ['ls', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1', '--json'];
  const watch = ['forward-watch', '--coordinator', 't1', '--space', scope];
  const read = (address) => ['read', address, '--lines', '5'];
  const get = (address) => ['get', address, '--json'];
  const reply = (marker) => ({ code: 0, stdout: marker, stderr: '' });

  async function supervise(scenario, { screen = paused, allowRetry = true } = {}) {
    const finished = scenario === 'retry';
    const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tb-job-notes', 'job notes']],
      jobs: [{ address: 't5', card: 42, parent: 't3' }, { address: 't4', card: 41, parent: 't3', state: 'finished' }],
      forwarders: [{ address: 't6', parent: 't1', state: finished ? 'finished' : 'live', exit: finished ? 1 : null },
        { address: 't7', parent: 't1', exit: 1 }] });
    Object.assign(fixture.terminals.find(({ address }) => address === 't6') ?? {}, { name });
    Object.assign(fixture.details.t6, forwardWatcherRecord('t6', 't1', ROOT, scope, watch), {
      name, state: finished ? 'finished' : 'live', exit_code: finished ? 1 : null,
    });
    fixture.details.t7.labels['fabraik.space'] = 'spother';
    if (scenario === 'empty') fixture.details.t5.labels['fabraik.space'] = 'spother';
    fixture.replies['read t6'] = reply(screen);
    fixture.replies['read t10'] = reply('forward-ready');
    let now = 0;
    let atReady;
    let whenFinalRead;
    let beforeCandidateRead;
    let beforeRemoval;
    let finishedAt;
    /** @type {{ args: string[], at: number, remaining: number }[]} */
    const timed = [];
    const confirmReady = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const hc = async (args) => {
      const [verb, address] = args;
      if (verb === 'get' && address === name && fixture.details.t6) {
        fixture.calls.push(args);
        return reply(JSON.stringify(fixture.details.t6));
      }
      if (scenario === 'unreadable' && args.join(' ') === inventory.join(' ')) {
        fixture.calls.push(args);
        return { code: 1, stdout: '', stderr: 'native inventory unavailable' };
      }
      if (verb === 'get' && address === 't6' && finished) beforeCandidateRead = fixture.lines.join('\n');
      if (verb === 'rm') beforeRemoval = fixture.lines.join('\n');
      const response = await fixture.hc(args);
      if (verb === 'run' && response.code === 0) {
        fixture.details.t10 = { ...forwardWatcherRecord('t10', 't1', ROOT, scope, watch), name };
      }
      return response;
    };
    const readinessHc = async (args, remaining) => {
      timed.push({ args, at: now, remaining });
      const [verb, address] = args;
      if (verb === 'get' && address === 't6' && atReady !== undefined) {
        whenFinalRead = now;
        if (scenario === 'late') await confirmReady.promise;
      }
      if (verb !== 'read' || address !== 't6' || finished) return hc(args);
      fixture.calls.push(args);
      if (scenario === 'deadline') return reply('forward-recovering: stream closed.');
      if (scenario === 'late' && now < 10_200) return reply(now === 0 ? 'forward-starting' : 'forward-recovering: stream closed.');
      atReady = now;
      if (scenario === 'replaced') fixture.details.t6.created_ms++;
      if (['live', 'empty', 'unreadable'].includes(scenario)) {
        Object.assign(fixture.details.t6, { ...NATIVE_FORWARD_FINISH, state: 'finished', exit_code: 1 });
      }
      return reply('forward-ready');
    };
    const options = { hc, retry: allowRetry && (finished || scenario === 'late'), readinessHc, now: () => now,
      delay: async (ms) => { now += ms; } };
    const result = fixture.forward(options).then((code) => { finishedAt = now; return code; });
    let pendingDuringFinalRead;
    if (scenario === 'late') {
      // The fake native get remains pending after the screen exposes its ready marker.
      await new Promise((resolve) => setImmediate(resolve));
      pendingDuringFinalRead = atReady === 10_200 && whenFinalRead === 10_200 && finishedAt === undefined;
      confirmReady.resolve();
    }
    const code = await result;
    return { fixture, timed, code, atReady, whenFinalRead, finishedAt, pendingDuringFinalRead, beforeCandidateRead, beforeRemoval,
      output: fixture.lines.join('\n') };
  }

  const late = await supervise('late');
  assert.equal(late.finishedAt, 10_200, 'A recovering watcher is observed in place until the late ready marker.');
  assert.equal(late.code, 0, late.output);
  assert.equal(late.pendingDuringFinalRead, true, 'Ready remains pending while the post-marker identity read is in flight.');
  assert.deepEqual(late.timed.filter(({ args }) => args[0] === 'read').map(({ at }) => at),
    Array.from({ length: 103 }, (_, index) => index * 100));
  assert.deepEqual(late.timed.slice(-2).map(({ args }) => args), [read('t6'), get('t6')]);
  assert.deepEqual(late.fixture.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb)), []);

  for (const [scenario, code, cause] of /** @type {const} */ ([
    ['live', 4, /finished|lost|exited|no longer live/i], ['empty', 0, /forward-empty[^\n]*(?:finished|lost|exited|no longer live)/i],
    ['unreadable', 1, /native inventory unavailable/i], ['replaced', 4, /replaced|generation|identity/i],
    ['deadline', 4, /forward-ready|deadline|timed out/i],
  ])) {
    const unavailable = await supervise(scenario);
    assert.equal(unavailable.code, code, unavailable.output);
    assert.match(unavailable.output, cause);
    if (code === 4) assert.match(unavailable.output, /spproject1/);
    const { calls } = unavailable.fixture;
    if (scenario !== 'deadline') {
      assert.equal(unavailable.atReady, 0);
      assert.equal(unavailable.whenFinalRead, 0);
      assert.deepEqual(calls.slice(calls.findLastIndex(([verb]) => verb === 'read')), [read('t6'), get('t6'), inventory],
        'Read the retained marker first, then current native identity, then fresh scoped live inventory.');
    } else {
      assert.equal(unavailable.finishedAt, 12_000);
      assert.deepEqual(unavailable.timed.filter(({ args }) => args[0] === 'read').map(({ at }) => at),
        Array.from({ length: 120 }, (_, index) => index * 100));
    }
    assert.deepEqual(calls.filter(([verb, , label]) => verb === 'ls' && label === 'fabraik.role=job'), [inventory]);
    assert.deepEqual(calls.filter(([verb, address]) => ['run', 'kill', 'rm'].includes(verb) || (verb === 'get' && ['t4', 't5'].includes(address))), []);
    for (const { at, remaining } of unavailable.timed) assert.equal(remaining, 12_000 - at);
  }
  for (const { at, remaining } of late.timed) assert.equal(remaining, 12_000 - at);

  const retried = await supervise('retry');
  assert.equal(retried.code, 0, retried.output);
  assert.match(retried.beforeRemoval ?? '', /hc events ended before Herdr subscribed/, 'Print the retained failure before replacing the paused child.');
  const { calls } = retried.fixture;
  const removed = calls.findIndex(([verb]) => verb === 'rm');
  assert.deepEqual(calls.filter(([verb]) => verb === 'kill' || verb === 'rm'), [['rm', 't6']]);
  assert.ok(calls.findIndex(([verb, address]) => verb === 'read' && address === 't6') < removed);
  assert.ok(calls.findIndex(([verb]) => verb === 'run') > removed);
  assert.deepEqual(retried.timed.slice(-2).map(({ args }) => args), [read('t10'), get('t10')]);
  assert.ok(retried.fixture.details.t7, 'The other scope retains its paused child.');

  await t.test('repair explicitly retries a verified finished watcher with no marker', async () => {
    const screen = 'Job notes refused: watcher t6 has an invalid or changed creation generation.';
    const cause = 'the note forwarder t6 stopped with exit 1: ' + screen;
    const ordinary = await supervise('retry', { screen, allowRetry: false });
    assert.equal(ordinary.code, 4, ordinary.output);
    assert.ok(ordinary.output.includes(cause), ordinary.output);
    assert.deepEqual(ordinary.fixture.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb)), []);

    const replacement = await supervise('retry', { screen });
    assert.equal(replacement.code, 0, replacement.output);
    assert.ok(replacement.beforeCandidateRead?.includes(cause), 'Print the cause before re-reading the exact candidate.');
    assert.ok(replacement.beforeRemoval?.includes(cause), 'Print the cause before removing the candidate.');
    const { calls } = replacement.fixture;
    const removed = calls.findIndex(([verb]) => verb === 'rm');
    assert.deepEqual(calls.slice(removed - 2, removed + 1), [read('t6'), get('t6'), ['rm', 't6']]);
    assert.deepEqual(calls.filter(([verb]) => verb === 'kill' || verb === 'rm'), [['rm', 't6']]);
    assert.equal(calls[removed + 1]?.[0], 'run');
    assert.equal(replacement.fixture.runs().length, 1);
    assert.deepEqual(replacement.timed.slice(-2).map(({ args }) => args), [read('t10'), get('t10')]);
    assert.ok(replacement.fixture.details.t7, 'The other scope retains its finished child.');
  });
});

// new behaviour: a coordinator address Herdr cannot give is refused before any change, even from the sole coordinator
test('forward refuses a coordinator address that is no local Herdr terminal', async () => {
  const fixture = forwardFixture({ coordinator: 't0', tabs: [['tb1', '1'], ['tbnotes', 'job notes']], jobs: [{ address: 't5', card: 42, parent: 't3' }],
    forwarders: [{ address: 't6', parent: 't3', exit: 0 }] });
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 1, fixture.lines.join('\n'));
  assert.match(fixture.lines.join('\n'), /HC_TERMINAL_ID/);
  assert.deepEqual(fixture.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), []);
  assert.ok(!fixture.app.some(([verb]) => verb === 'do'), 'it changes no tab');
});

// new behaviour: the enrolled operands forward launches reach readiness through the real watcher command
test('forward launches a forward-watch the real command accepts', async (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const project = (home) => space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, join(dirname(home), 'enrolled'));
  const expected = ['forward-watch', '--project', 'enrolled', '--coordinator', 't1', '--space', 'spenrolled'];
  const hc = {};
  const { root: home, calls, run } = wireFixture(t, { projects: ['enrolled'], hc, listing: (name, home) => {
    const enrolled = project(home);
    const job = { ...forwardRecord('42', { parent: 't3' }), address: 't5', cwd: enrolled.folder, created_ms: 1795090121000,
      turn: 0, keep: true, reason: null, labels: { 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': '42' } };
    Object.assign(hc, {
      'get:t1:--json': JSON.stringify({ ...liveRecord({ foregroundPid: 100 }), address: 't1', cwd: home, parent: null,
        created_ms: 1795090122000, labels: { 'herdr.space': 'sphome', 'herdr.tab': 'tbc' } }),
      'get:t10:--json': JSON.stringify(forwardWatcherRecord('t10', 't1', home, 'spenrolled', expected)),
      'get:t5:--json': JSON.stringify(job),
      ls: JSON.stringify({ terminals: [job] }),
      events: [`${JSON.stringify({ channel: null, seq: 79880, terminals: [job] })}\n`, '', ''],
    });
    return { spaces: [withCoordinator(space('sphome', name, [], null, home), ['t1']), enrolled] };
  } });
  writeHomeList(home);

  const enrolled = project(home);
  const fixture = homeJobFixture({ root: enrolled.folder, home, project: enrolled });
  fixture.coordinatorAddresses = ['t1'];
  fixture.details.t1 = { ...fixture.details.t0, address: 't1', created_ms: 1795090122000 };
  fixture.addJob('t5', 42, 'claude', 'working', { 'fabraik.space': 'spenrolled' });
  fixture.details.t5.parent = 't3';
  fixture.details.t10 = forwardWatcherRecord('t10', 't1', home, 'spenrolled', expected);
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward({ parent: 't1', coordinatorRoot: home, project: 'enrolled' }), 0, fixture.lines.join('\n'));
  const [launched] = fixture.runs();
  const watch = launched.slice(launched.indexOf('--') + 3);
  const watched = run(watch, { HC_TERMINAL_ID: 't10' });
  const output = watched.stdout + watched.stderr;
  assert.deepEqual(watch, expected, `Enrolled forward-watch launch operands.\n${output}`);
  assert.equal(watched.status, 1, output);
  assert.match(watched.stdout, /^forward-ready$/m);
  assert.match(watched.stdout, /^forward-ready$\n[\s\S]*?^forward-paused[^\n]*hc events ended/m);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'events').map(({ args }) => args),
    Array.from({ length: 3 }, () => ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spenrolled', '--json']));
});

// new behaviour: an exhausted watch is paused for a live remote job a local terminal parents, and empty for a foreign one
test('675 forward counts only admitted remote jobs when recovery is exhausted', async () => {
  const scope = 'spproject1';
  const name = 'watch-69de693fe527f11db8c61a54f2';
  const paused = 'forward-paused: hc events ended before Herdr subscribed.';
  /** @param {string} parent */
  async function supervise(parent) {
    const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tb-job-notes', 'job notes']],
      jobs: [{ address: 'macbook/t7', card: 43, parent }], forwarders: [{ address: 't6', parent: 't1', state: 'live', exit: null }] });
    Object.assign(fixture.details.t6, forwardWatcherRecord('t6', 't1', ROOT, scope, ['forward-watch', '--coordinator', 't1', '--space', scope]),
      { name, state: 'live', exit_code: null });
    fixture.replies[name] = { code: 0, stdout: JSON.stringify(fixture.details.t6), stderr: '' };
    fixture.replies['read t6'] = { code: 0, stdout: paused, stderr: '' };
    const code = await fixture.forward();
    return { code, lines: fixture.lines };
  }
  assert.deepEqual(await supervise('t3'), { code: 4, lines: [`forward-paused in space spproject1: ${paused}`] });
  assert.deepEqual(await supervise('macbook/t2'), { code: 0, lines: [`forward-empty in space spproject1: ${paused}`] });
});

function retainedForwarder(t) {
  const replies = {};
  const { root, run } = wireFixture(t, { hc: replies, listing: (name, root) => {
    const record = { ...liveRecord({ foregroundPid: 100 }), address: 't9', cwd: root, created_ms: 1795089982000 };
    Object.assign(replies, { get: JSON.stringify(record), ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [record] }) });
    return { spaces: [withCoordinator(space('sp1', name, [], null, root), ['t9'])] };
  } });
  const wall = Date.now() - 1_000;
  const file = reconciliationFile(root, join(dirname(root), 'state'), { heartbeat: wall, space: 'sp1' });
  file.write();
  const job = jobFixture({ root, spaces: [space('sp1', 'project', [['tb-job-notes', 'job notes']], null, root)], pages: READY_BOARD() });
  setReconciliationParent(job, file.monitor);
  const watcher = forwardWatcherRecord('t8', 't9', root, 'sp1', ['forward-watch', '--coordinator', 't9', '--space', 'sp1']);
  job.details.t8 = watcher;
  job.replies['watch-' + wakeHash('sp1').slice(0, 26)] = { code: 0, stdout: JSON.stringify(watcher), stderr: '' };
  job.replies['read t8'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  // Without `monitorGit` the retained command checks no checkout; `reentry` continues the registration of an earlier call.
  /** @param {() => AsyncGenerator<string>} events @param {() => Promise<number | undefined>} runScope @param {{ monitorGit?: (args: string[]) => string, reentry?: boolean }} [checkout] */
  const retain = (events, runScope, { monitorGit, reentry } = {}) => job.forward({ parent: 't9', login: 'owner', commandId: SESSION,
    coordinatorRoot: root, env: file.env, wallNow: () => wall, delay: immediateForwardRetries, events, runScope, monitorGit, reentry });
  const notices = () => job.calls.filter(([verb]) => verb === 'send');
  return { root, run, file, job, retain, notices };
}

// new behaviour: #612, the watcher can publish a fact but cannot grant its own dispatch authority.
test('ANTI-REGRESSION: 612 judgment batches survive missed events, blocked sends and ambiguous delivery', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run, file, job } = retainedForwarder(t);
  let wall = file.monitor.heartbeat;
  const parent = job.details.t9;
  /** @type {string[][]} */
  const messages = [];
  const dispatches = [];
  const scans = [];
  let outcome = 'blocked';
  const hc = async (args) => {
    if (args[0] !== 'send') return job.hc(args);
    messages.push(args);
    dispatches.push(scans.length);
    if (outcome === 'unknown') throw new Error('no response after send');
    return { code: outcome === 'blocked' ? 9 : 0, stdout: '', stderr: '' };
  };
  const common = { hc, coordinatorRoot: root, env: file.env, wallNow: () => wall, delay: immediateForwardRetries };
  const watch = async (...connections) => {
    const options = { ...common, coordinator: 't9', space: 'sp1', authenticate: async () => true,
      print: (line) => job.lines.push(line), events: async function* () { yield* connections.shift() ?? []; } };
    await forwardNotes(options);
  };
  const working = nativeForwardJob('t5', '5', 't9');
  const done = { ...working, status: { state: 'done' }, turn: 1 };
  const doneEvent = [nativeForwardSnapshot([working]), nativeForwardStatus(11, 't5', 'done'),
    nativeForwardEvent(12, 'turn', 't5', { turn: 1, state: 'done' })];
  await watch(doneEvent);
  assert.deepEqual(messages, [], 'a monitored done queues reconciliation instead of sending the watch line');
  assert.equal(file.read().signals.length, 1);
  const error = { ...nativeForwardJob('t6', '6'), status: { state: 'error' }, turn: 1 };
  await watch([nativeForwardSnapshot([done]), missed(20, [done, error]), missed(21, [done, error])],
    [nativeForwardSnapshot([done, error])]);
  const beat = JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 10 } });
  const retain = (commandId, events) => job.forward({ ...common, parent: 't9', login: 'owner', events, commandId,
    runScope: async () => { scans.push(file.read()); return 0; } });
  const active = [];
  const revisions = [];
  const observe = () => {
    const state = file.read();
    active.push(state.monitor.active);
    revisions.push(state.pending);
  };
  // Same command after code refresh. No second turn is needed to process the queued observations.
  let first = true;
  await retain(SESSION, async function* () {
    if (!first) return;
    first = false;
    yield nativeForwardSnapshot([done, error]);
    observe();
    outcome = 'unknown';
    wall++;
    yield beat;
    observe();
  });
  assert.ok(scans.length, job.lines.join('\n'));
  assert.equal(active[0], true);
  const [blocked, uncertain] = revisions;
  assert.deepEqual(blocked.observations.filter(({ card }) => card === 6).map(({ fact }) => fact), ['error']);
  assert.equal(blocked.delivery, 'unsent');
  assert.equal(uncertain.id, blocked.id);
  assert.equal(uncertain.delivery, 'uncertain');
  const notice = ['send', 't9', 'Fabraik judgment batch ' + blocked.id + '.'];
  assert.deepEqual(messages, [notice, notice]);
  assert.equal(file.read().pending.id, blocked.id);

  // A replacement must survive working -> idle and a fresh retained heartbeat observed by its supervisor.
  const before = scans.length;
  job.lines.length = 0;
  parent.status = { state: 'working' };
  outcome = 'success';
  const stages = [];
  const supervise = async () => {
    await watch([nativeForwardSnapshot([done, error]), beat]);
    stages.push([file.read().monitor.active, scans.length, job.lines.includes('reconciliation-ready')]);
  };
  let replacement = true;
  const result = await retain(KEPT_SESSION, async function* () {
    if (!replacement) return;
    replacement = false;
    yield nativeForwardSnapshot([done, error]);
    await supervise();
    parent.status = { state: 'idle' };
    wall++;
    await supervise();
    wall++;
    yield beat;
    wall++;
    await supervise();
    yield beat;
    observe();
    const later = { ...nativeForwardJob('t7', '7'), status: { state: 'blocked' }, turn: 1 };
    await watch([nativeForwardSnapshot([done, error]), missed(30, [done, error, later])]);
    yield beat;
  });
  assert.deepEqual(stages.slice(0, 2), [[false, before, false], [false, before, false]]);
  assert.equal(active.at(-1), true);
  assert.ok(scans.length > before);
  assert.equal(job.lines.filter((line) => line === 'reconciliation-ready').length, 1);
  assert.equal(result, 1, 'loss of the retained stream is reported');
  assert.match(job.lines.join('\n'), /^Reconciliation unavailable: .+/m);
  assert.equal(file.read().monitor.active, false);
  assert.equal(revisions.at(-1).delivery, 'sent');
  assert.deepEqual(messages, [notice, notice, notice]);
  assert.ok(dispatches[2] > dispatches[1], 'revalidate before retrying an uncertain delivery');
  const { pending, next } = file.read();
  assert.equal(pending.id, blocked.id);
  assert.notEqual(next.id, pending.id);
  assert.deepEqual(next.observations.map(({ card, fact }) => [card, fact]), [[7, 'blocked']]);
  for (const expected of ['Acknowledged ', 'Already acknowledged ']) {
    const ack = run(['ack', pending.id], { ...file.env, HC_TERMINAL_ID: 't9' });
    assert.equal(ack.status, 0, ack.stdout + ack.stderr);
    assert.equal(ack.stdout.trim(), expected + pending.id + '.');
    assert.deepEqual(file.read().pending, next);
  }

  const count = scans.length;
  job.lines.length = 0;
  parent.status = { state: 'working' };
  await retain(SESSION, async function* () {
    yield nativeForwardSnapshot();
    parent.created_ms++;
    parent.status = { state: 'done' };
    wall++;
    yield beat;
  });
  assert.equal(scans.length, count);
  assert.ok(!job.lines.includes('reconciliation-ready'));
  assert.equal(file.read().monitor.active, false);
  assert.equal(file.read().pending.id, next.id);

  // Even an active flag cannot suppress fallback at the two-heartbeat boundary.
  parent.created_ms = file.monitor.created_ms;
  file.write({ ...file.read(), monitor: { ...file.monitor, heartbeat: wall } });
  wall += 30_000;
  job.lines.length = 0;
  await watch(doneEvent);
  assert.ok(messages.some((args) => args[2] === 'Fabraik job watch sp1: card #5 terminal t5: done.'));
  assert.match(job.lines.join('\n'), /stale|unavailable/i);
  assert.equal(file.read().pending.id, next.id);
});

// new behaviour: #612. Acknowledging a quota hold covers only its current occurrence.
test('ANTI-REGRESSION: 612 a recurring hold wakes again after a clear scan', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { file, run, job, retain, notices } = retainedForwarder(t);
  const statuses = [6, 6, 0, 6];
  const batches = [];
  /** @type {ReturnType<typeof run> | undefined} */
  let ack;
  await retain(async function* () {
    yield nativeForwardSnapshot();
    const { pending } = file.read();
    batches.push(pending);
    ack = run(['ack', pending.id], { ...file.env, HC_TERMINAL_ID: 't9' });
    for (const seq of [11, 12, 13]) {
      yield missed(seq, []);
      batches.push(file.read().pending);
    }
  }, async () => statuses.shift());
  assert.equal(ack?.status, 0, job.lines.join('\n'));
  assert.deepEqual(statuses, []);
  const [initial, unchanged, cleared, recurring] = batches;
  assert.match(initial.gaps.join(' '), /quota/i);
  assert.deepEqual([unchanged, cleared], [null, null]);
  assert.equal(notices().length, 2, 'the same hold after a clear scan needs a fresh notice');
  assert.notEqual(recurring.id, initial.id);
  assert.deepEqual(recurring.gaps, initial.gaps);
  assert.deepEqual(notices(), [initial, recurring].map(({ id }) => ['send', 't9', 'Fabraik judgment batch ' + id + '.']));
});

// new behaviour
test('ANTI-REGRESSION: 776 one monitor registration survives the handoff after a settings-only advance and launches the next job on the configured runtime', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, file, job, retain, notices } = retainedForwarder(t);
  const SETTINGS = '.agents/factory-settings.json';
  const commits = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      pinGit(root, 'add', '--', path);
    }
    pinGit(root, 'commit', '-qm', 'fixture revision');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return pinGit(root, 'rev-parse', 'HEAD');
  };
  const saved = { runtimes: ['claude', 'codex'], coordinator: { model: 'sonnet', effort: 'high' } };
  pinGit(root, 'remote', 'add', 'origin', 'https://github.com/example/one.git');
  commits({ [SETTINGS]: settingsText(saved), 'scripts/coordinator.mjs': '// reconcile\n' });
  const local = commitCodexContracts(root);
  const target = commits({ [SETTINGS]: settingsText({ ...saved, defaultJobRuntime: 'codex' }) });
  pinGit(root, 'reset', '--hard', local);

  const git = (args) => args[0] === 'fetch' ? ''
    : execFileSync('git', args, { cwd: root, env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' }, encoding: 'utf8', stdio: 'pipe' });
  // As Herdr does, a launch is readable by its address before any listing shows it.
  const hc = async (args) => {
    const reply = await job.hc(args);
    if (args[0] === 'run' && reply.code === 0) {
      const { address } = JSON.parse(reply.stdout);
      job.details[address] = { ...codex, address, parent: 't9', cwd: root, argv: nativeArgv(args), name: runFlag(args, '--name'), created_ms: file.monitor.heartbeat,
        keep: true, labels: Object.fromEntries(runLabels(args).map((label) => label.split('='))) };
    }
    return reply;
  };
  const followMain = async ({ fetchedOid }) => {
    pinGit(root, 'merge', '--ff-only', fetchedOid);
    return 0;
  };
  // One retained call whose every event after the first waits until the call has settled its one round.
  const call = async (reentry) => {
    const settled = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const rounds = [];
    /** @type {ReturnType<typeof file.read> | undefined} */
    let state;
    const printed = job.lines.length;
    const result = await retain(async function* () {
      yield nativeForwardSnapshot();
      await settled.promise;
      await new Promise((resolve) => { setImmediate(resolve); });
      state = file.read();
      yield JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 11 } });
    }, async () => {
      try {
        const [localOid, fetchedOid] = ['main', 'origin/main'].map((ref) => pinGit(root, 'rev-parse', ref));
        rounds.push(await reconcileRound(/** @type {Parameters<typeof reconcileRound>[0]} */ ({ ...job.startOptions, coordinatorRoot: root, git, hc, env: file.env,
          monitor: file.monitor, wallNow: () => file.monitor.heartbeat, localOid, fetchedOid, followMain, readCodexBinding: () => null,
          checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }) })));
        return rounds[0];
      } finally {
        settled.resolve();
      }
    }, { monitorGit: git, reentry });
    return { result, rounds, state, lines: job.lines.slice(printed) };
  };
  const registration = { ...file.monitor, active: true };

  const first = await call(false);
  const said = first.lines.join('\n');
  assert.deepEqual({ result: first.result, rounds: first.rounds, main: pinGit(root, 'rev-parse', 'main'), notices: notices(), launches: job.runs(), monitor: file.read().monitor },
    { result: 0, rounds: [0], main: target, notices: [], launches: [], monitor: registration }, said);

  const second = await call(true);
  const continued = second.lines.join('\n');
  assert.ok(!second.lines.includes('reconciliation-ready'), continued);
  assert.deepEqual(second.rounds, [4], continued);
  assert.equal(job.runs().length, 1, continued);
  const argv = nativeArgv(job.runs()[0]);
  assert.equal(argv.slice(1).find((word) => !/^\w+=/.test(word)), codexExecutable, argv.join(' '));
  assert.ok(!argv.some((word) => word === '-m' || /^(?:ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL|model_reasoning_effort)=/.test(word)), argv.join(' '));
  assert.partialDeepStrictEqual(second.state?.monitor, registration, 'the registration outlives the launch');
  const { pending } = file.read();
  assert.deepEqual(notices(), [['send', 't9', `Fabraik judgment batch ${pending.id}.`]]);
  assert.equal(pending.delivery, 'sent');
  assert.deepEqual(pending.candidates.map(({ number }) => number), [6, 7]);
  assert.deepEqual(pending.jobs.map(({ card, plans, pulls }) => ({ card, plans, pulls })), [{ card: 5, plans: [], pulls: [] }], 'the overlap evidence of the launched sibling');
});

// new behaviour: #612. A stop is routine only when the sweep has retired the job.
test('ANTI-REGRESSION: 612 live unmerged turn stops require judgment after the sweep', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const results = [];
  for (const outcome of ['retired', 'live', 'unknown']) {
    const { root, file, job, retain, notices } = retainedForwarder(t);
    const stopped = ['done', 'idle'].slice(0, outcome === 'live' ? 2 : 1).map((state, i) => ({
      ...nativeForwardJob('t' + (5 + i), String(5 + i), 't9'), status: { state }, turn: 1, cwd: root,
    }));
    for (const record of stopped) {
      job.details[record.address] = record;
      job.terminals.push(record);
    }
    await forwardNotes({ hc: job.hc, coordinatorRoot: root, env: file.env, wallNow: () => file.monitor.heartbeat,
      coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries,
      print: (line) => job.lines.push(line), events: async function* () { yield nativeForwardSnapshot(stopped); } });
    assert.deepEqual(file.read().signals.map(({ fact }) => fact), stopped.map(({ status }) => status.state));
    assert.deepEqual(notices(), []);
    let swept = false;
    await retain(async function* () { yield nativeForwardSnapshot(stopped); }, async () => {
      swept = true;
      if (outcome === 'retired') {
        job.terminals.length = 0;
        delete job.details.t5;
      }
      if (outcome === 'unknown') job.replies.ls = { code: 1, stdout: '', stderr: 'inventory unavailable' };
      return 0;
    });
    assert.ok(swept, job.lines.join('\n'));
    const { pending } = file.read();
    if (pending) assert.deepEqual(notices(), [['send', 't9', 'Fabraik judgment batch ' + pending.id + '.']]);
    results.push([outcome, notices().length]);
    if (outcome === 'live' && pending) {
      assert.deepEqual(pending.observations.map(({ card, fact }) => [card, fact]), [[5, 'done'], [6, 'idle']]);
    }
  }
  assert.deepEqual(results, [['retired', 0], ['live', 1], ['unknown', 1]],
    'only proven retirement can consume a completed turn without judgment');
});

function watchRetained({ root, file, job }, stream, now = () => 0) {
  return forwardNotes({ hc: job.hc, coordinatorRoot: root, env: file.env, wallNow: () => file.monitor.heartbeat,
    coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries,
    print: (line) => job.lines.push(line), events: () => stream, now });
}

// new behaviour: #612. Activity in the same turn can separate two stalls that need independent judgment.
test('ANTI-REGRESSION: 612 a second quiet window in one turn needs a new judgment', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const fixture = retainedForwarder(t);
  const { file, run, job, retain, notices } = fixture;
  const resume = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  let clock = 0;
  const stallCount = () => job.lines.filter((line) => line === stallNotice(43, 't6')).length;
  let beforeActivity;
  const beat = (ms) => {
    clock = ms;
    return String(stallBeat(ms)[1]);
  };
  async function* events() {
    yield nativeForwardSnapshot([stallOwn]);
    yield beat(0);
    yield beat(2_700_000);
    await resume.promise;
    yield beat(2_715_000);
    await new Promise((resolve) => setImmediate(resolve));
    beforeActivity = stallCount();
    yield nativeForwardStatus(11, 't6', 'working');
    yield beat(2_800_000);
    yield beat(5_500_000);
  }
  const watching = watchRetained(fixture, events(), () => clock);
  // Let the first heartbeat's asynchronous delivery settle before the monitor scans.
  await new Promise((resolve) => setImmediate(resolve));
  const batches = [];
  /** @type {ReturnType<typeof run> | undefined} */
  let ack;
  await retain(async function* () {
    yield nativeForwardSnapshot([stallOwn]);
    const { pending } = file.read();
    batches.push(pending);
    ack = run(['ack', pending.id], { ...file.env, HC_TERMINAL_ID: 't9' });
    resume.resolve();
    await watching;
    yield beat(clock);
    batches.push(file.read().pending);
  }, async () => 0);
  assert.equal(ack?.status, 0, job.lines.join('\n'));
  const [first, second] = batches;
  assert.equal(beforeActivity, 1, 'a prolonged quiet period emits just one stall');
  assert.equal(stallCount(), 2, 'the watcher saw both quiet windows');
  assert.equal(notices().length, 2, 'a second quiet window needs another notice even in the same working turn');
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.observations.map(({ card, turn, fact }) => [card, turn, fact]), [[43, 0, 'quiet for 45 minutes while working']]);
  assert.deepEqual(second.observations, first.observations);
  assert.deepEqual(notices(), batches.map(({ id }) => ['send', 't9', 'Fabraik judgment batch ' + id + '.']));
});

// new behaviour: #612. A native finish alone cannot prove the sweep retired a Coordinator child.
test('ANTI-REGRESSION: 612 only verified retirement consumes finished events', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const results = [];
  for (const retired of [false, true]) {
    const fixture = retainedForwarder(t);
    const { job, file, retain, notices } = fixture;
    const child = nativeForwardJob('t5', '5', 't9');
    await watchRetained(fixture, (async function* () {
      yield nativeForwardSnapshot([child]);
      yield nativeForwardEvent(11, 'finished', 't5', NATIVE_FORWARD_FINISH);
    })());
    const { signals } = file.read();
    assert.deepEqual(signals.map(({ address, card, fact }) => [address, card, fact]), [['t5', 5, 'finished']]);
    const finished = { ...child, state: 'finished', status: null, ...NATIVE_FORWARD_FINISH };
    job.terminals.push(finished);
    job.details.t5 = finished;
    await retain(async function* () { yield nativeForwardSnapshot([finished]); }, async () => {
      if (retired) {
        job.terminals.length = 0;
        delete job.details.t5;
      }
      return 0;
    });
    const { pending, signals: remaining } = file.read();
    assert.deepEqual(remaining, []);
    if (pending) {
      assert.deepEqual(pending.observations, signals);
      assert.deepEqual(notices(), [['send', 't9', 'Fabraik judgment batch ' + pending.id + '.']]);
    }
    results.push([retired, !!pending, notices().length]);
  }
  assert.deepEqual(results, [[false, true, 1], [true, false, 0]], 'only a swept and absent finished terminal is routine');
});

// new behaviour: #612. A complete local listing cannot settle a stop on a disconnected machine.
test('ANTI-REGRESSION: 612 a disconnected worker cannot prove retirement', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const state of ['connected', 'disconnected']) {
    const fixture = retainedForwarder(t);
    const { job, file, retain, notices } = fixture;
    const done = { ...nativeForwardJob('macbook/t5', '5', 't9'), status: { state: 'done' }, turn: 1 };
    await watchRetained(fixture, (async function* () { yield nativeForwardSnapshot([done]); })());
    const { signals } = file.read();
    assert.deepEqual(signals.map(({ address, fact }) => [address, fact]), [['macbook/t5', 'done']]);
    job.machines.push({ name: 'macbook', state });
    await retain(async function* () { yield nativeForwardSnapshot(); }, async () => 0);
    const { pending, signals: remaining } = file.read();
    assert.deepEqual(remaining, []);
    if (state === 'connected') {
      assert.equal(pending, null);
      assert.deepEqual(notices(), []);
    } else {
      assert.deepEqual(pending?.observations, signals);
      assert.deepEqual(notices(), [['send', 't9', 'Fabraik judgment batch ' + pending.id + '.']]);
    }
  }
});
