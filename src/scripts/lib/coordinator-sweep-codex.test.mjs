// coordinator-sweep-codex.test.mjs: the coordinator sweep's keep and stop decisions for Codex jobs, run through scripts/coordinator.mjs with command doubles on PATH.

import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as coordinator from './coordinator.mjs';
import { wakeRetirement } from './herdr-cleanup.mjs';
import { classifyTerminal } from './board-claim.mjs';
import { COMMAND, OFF_LINUX, SESSION, KEPT_RUN, DELIVERY_REPO, codexProcessProof, CAPTURED_RECORDS, capturedName,
  CAPTURED_CODEX_0177_IDLE, CAPTURED_HOOK_RECORDS, hookName, WAKE_PARENT, wakeHash, wakeBytes, wakeIdentity, wakeSweepFixture,
  wakeAbsent, wakeClose, wakeAppList, wakeCoreList, wakePane, wakeGitEffect, wakeSameArgs, wakeOutcome, wakeChangeNative,
  wakeProofBytes, wakeHeld } from './coordinator-fixtures.mjs';

const CODEX_STOP_WITNESS = { terminalAddress: 't5', parentAddress: 't99', runtime: 'codex', sessionId: '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e',
  root: '/fixture/home', worktree: { path: '/fixture/jobs/5' } };

// The sweep's stop step for `record`, run in process on the real stop rule with Herdr doubled. `proof` 'throws' makes the
// process proof fail and 'undefined' makes it return nothing; a returned re-verifier traces 'recheck' and, with `recheck`
// 'fails', throws as a changed process would. `trace` holds 'verify', each `hc` call's arguments and 'recheck' in order,
// except an `hc ls`, which is answered with a complete empty listing because no job here has a live proof.
function codexStopHarness({ record, witness = CODEX_STOP_WITNESS, selector = { cls: 'merged-pr' }, proof = 'passes', recheck = 'holds' }) {
  /** @type {unknown[]} */
  const trace = [];
  /** @type {string[]} */
  const printed = [];
  const proven = codexProcessProof(proof === 'throws' ? 0 : Infinity);
  /** @param {{ native?: { address?: unknown }, thread?: unknown, codexHome?: unknown }} args */
  const prove = (args) => {
    const verify = proven.prove(args);
    if (proof === 'undefined') return undefined;
    return () => {
      trace.push('recheck');
      if (recheck === 'fails') throw new Error('the Codex job process, launch file or thread writer lock changed');
      verify();
    };
  };
  const killed = () => trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill');
  const unreached = () => { throw new Error('the stop step reached a retirement effect'); };
  const retirement = wakeRetirement({
    wake: { liveStopAllowed: (raw, witness, selector) => coordinator.sweepStopAllowed(raw, witness, selector, prove), print: (line) => printed.push(line) },
    native: {
      hc: async (args) => {
        if (args[0] === 'ls') return { code: 0, stdout: '{"hidden_finished":0,"terminals":[]}', stderr: '' };
        trace.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
      inspect: async () => killed()
        ? { raw: { ...record, state: 'finished' }, finished: true, terminals: [], placements: [], project: {} }
        : { place: {}, raw: record, terminals: [record], placements: [], project: {} },
    },
    checkpoint: { placement: {}, selector },
    witness,
    verifyBefore: () => trace.push('verify'),
    verifyAbsent: unreached,
    clear: unreached,
  });
  return { trace, printed, calls: proven.calls, beforeLocal: () => retirement.beforeLocal() };
}

// Card 5's job t5 as a sweep run sees it under the process `pid`, which the returned `env` makes the child read as a Codex
// process running the returned launch `argv`, with the writer lock on the binding's thread under `codexHome` held. The
// launch file's change time is served as t5's creation time, which a file written now is later than.
function codexProcessPreload(f, pid) {
  const scratch = dirname(f.launchRoot);
  const codexHome = join(scratch, 'codex');
  const program = join(scratch, 'codex-bin', 'codex');
  const lock = join(codexHome, 'thread-writer-locks', `${SESSION}.lock`);
  for (const folder of [dirname(program), dirname(lock)]) mkdirSync(folder, { recursive: true });
  writeFileSync(program, '', { mode: 0o755 });
  // Codex creates its lock and never writes it, so the lock's change time stays its birth time.
  closeSync(openSync(lock, 'wx'));
  const command = [program, '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const preload = join(scratch, 'codex-process.cjs');
  writeFileSync(preload, `
const fs = require('node:fs');
const pid = ${pid};
const proc = '/proc/' + pid;
const [program, lock, created] = ${JSON.stringify([program, lock, f.records.t5.created_ms])};
const real = { readFileSync: fs.readFileSync, statSync: fs.statSync, lstatSync: fs.lstatSync };
const copy = (stats, fields) => Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, fields);
const served = {
  readFileSync: {
    [proc + '/stat']: () => [pid + ' (codex)', 'S', 1, pid, 2, 1, pid, ...Array(13).fill(0), 123].join(' '),
    [proc + '/cmdline']: () => ${JSON.stringify(command)}.join('\\0') + '\\0',
    '/proc/locks': () => '2: FLOCK  ADVISORY  WRITE ' + pid + ' 00:20:' + real.lstatSync(lock).ino + ' 0 EOF\\n',
  },
  statSync: { [proc]: () => copy(real.statSync(program), { uid: process.getuid() }) },
  lstatSync: {
    [program]: (...args) => {
      const stats = real.lstatSync(program, ...args);
      return copy(stats, typeof stats.ctimeMs === 'bigint' ? { ctimeMs: BigInt(created), ctimeNs: BigInt(created) * 1000000n } : { ctimeMs: created });
    },
  },
};
for (const name of Object.keys(served)) {
  fs[name] = (path, ...args) => {
    const serve = served[name][path];
    if (!serve) return Reflect.apply(real[name], fs, [path, ...args]);
    const value = serve(...args);
    const encoding = typeof args[0] === 'string' ? args[0] : args[0]?.encoding;
    return name === 'readFileSync' && !encoding ? Buffer.from(value) : value;
  };
}
require('node:module').syncBuiltinESMExports();
`, { mode: 0o600 });
  const argv = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    `CODEX_HOME=${codexHome}`, ...command];
  return { argv, codexHome, env: { NODE_OPTIONS: `--require ${JSON.stringify(preload)}` } };
}

// The no-foreground record of card 5's Codex job t5 in the launch form, its home in its `fabraik.codexhome` label.
const CODEX_STOP_HOME = '/fixture/codex-home';
const codexStopRecord = () => ({
  address: 't5', name: 'selected-job-5', state: 'live', keep: true, cwd: '/fixture/home', created_ms: 1795089982439, parent: 't99',
  pid: 4242, reason: null, foreground: null, status: { app: 'codex', state: 'idle' },
  argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    `CODEX_HOME=${CODEX_STOP_HOME}`, '/fixture/codex-bin/codex', '--no-daemon', '--enable', 'default_mode_request_user_input'],
  labels: { 'fabraik.card': '5', 'fabraik.role': 'job', 'fabraik.runstart': KEPT_RUN, 'fabraik.runtime': 'codex',
    'fabraik.codexhome': CODEX_STOP_HOME },
});

// existing behaviour: card #445's admission keeps every live Codex tab Herdr shows with no foreground that is not a
// verified merged job's proven idle or done Codex. Oracle: the refusal line at herdr-cleanup.mjs's live stop check and the
// card's acceptance criterion 2. Recurring cost: in process, no subprocess.
test('445 sweep keeps and reports a live Codex tab Herdr shows with no foreground whose cleanup class, launch form, status, Codex home or process proof does not hold', async (t) => {
  const { 'fabraik.codexhome': _home, ...homeless } = codexStopRecord().labels;
  const rows = [
    { name: 'cleanup class nothing-own', selector: { cls: 'nothing-own' } },
    { name: 'argv[0] codex', record: { argv: ['codex', ...codexStopRecord().argv.slice(1)] } },
    { name: 'argv not an array', record: { argv: codexStopRecord().argv.join(' ') } },
    { name: 'status working', record: { status: { app: 'codex', state: 'working' } } },
    { name: 'status app claude-code', record: { status: { app: 'claude-code', state: 'idle' } } },
    { name: 'status null', record: { status: null } },
    { name: 'fabraik.codexhome absent', record: { labels: homeless } },
    { name: 'fabraik.codexhome empty', record: { labels: { ...homeless, 'fabraik.codexhome': '' } } },
    { name: 'witness runtime claude', witness: { ...CODEX_STOP_WITNESS, runtime: 'claude' } },
    { name: 'process proof throws', proof: 'throws' },
    { name: 'process proof returns nothing', proof: 'undefined' },
  ];
  for (const { name, record = {}, ...options } of rows) {
    await t.test(name, async () => {
      const harness = codexStopHarness({ record: { ...codexStopRecord(), ...record }, ...options });
      await assert.rejects(harness.beforeLocal(), { message: 'the live job has no verified idle or done runtime or restored shell' });
      assert.ok(!harness.trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill'), JSON.stringify(harness.trace));
      assert.deepEqual(harness.printed, []);
    });
  }
});

// existing behaviour: card #513 pins that the sweep's stop rule admits a job with no foreground only as a labelled Codex job
// in the launch form. Oracle: the comment above sweepStopAllowed and the `445` tests. In process, no subprocess.
test('513 ANTI-REGRESSION: the sweep admits no stop of a job with no foreground unless its labels and launch form make it a Codex job', () => {
  const { labels, argv } = codexStopRecord();
  const { 'fabraik.runtime': _runtime, ...noRuntime } = labels;
  const { 'fabraik.role': _role, ...noRole } = labels;
  const allowed = (record) => coordinator.sweepStopAllowed(record, CODEX_STOP_WITNESS, { cls: 'merged-pr' }, () => () => {});
  assert.equal(typeof allowed(codexStopRecord()), 'function');
  const refused = {
    'fabraik.runtime absent': { labels: noRuntime },
    'fabraik.runtime claude': { labels: { ...labels, 'fabraik.runtime': 'claude' } },
    'fabraik.role absent': { labels: noRole },
    'argv[0] codex': { argv: ['codex', ...argv.slice(1)] },
  };
  assert.deepEqual(Object.fromEntries(Object.entries(refused).map(([row, record]) => [row, allowed({ ...codexStopRecord(), ...record })])),
    Object.fromEntries(Object.keys(refused).map((row) => [row, undefined])));
});

// existing behaviour: card #445 keeps a merged Codex job's live tab whose persisted binding names another run, even with
// its process proven. Oracle: the binding comparison at herdr-cleanup.mjs's native generation read and the card's
// acceptance criterion 2. Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep
// with one preload file, no network.
test('445 ANTI-REGRESSION: coordinator sweep keeps and reports a merged enrolled Codex job Herdr shows with no foreground whose binding does not match', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, codexJob: true });
  const preload = codexProcessPreload(f, 4242);
  wakeChangeNative(f, (world) => {
    const t5 = world.records.t5;
    Object.assign(t5, { argv: preload.argv, pid: 4242, status: { app: 'codex', state: 'idle' },
      labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } });
    delete t5.foreground;
  });
  const bindingFile = join(dirname(f.launchRoot), 'state', 'fabraik-lead', 'codex-delivery', `bind-${wakeHash(`${f.launchRoot}\0t5`)}.json`);
  const binding = JSON.parse(readFileSync(bindingFile, 'utf8'));
  assert.equal(binding.runStart, KEPT_RUN);
  writeFileSync(bindingFile, `${JSON.stringify({ ...binding, runStart: '2026-11-05T12:00:00Z' })}\n`);

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload.env));
  wakeHeld(observed, 't5');
  assert.ok(observed.said.split('\n').includes('sweep record t5: held: the native generation conflicts with the Codex binding; clears when the sweep can complete the original terminal check'), observed.said);
  assert.ok(!observed.writes.some((write) => wakeSameArgs(write, ['hc', 'kill', 't5'])), observed.said);
});

// existing behaviour: card #445 keeps a merged Codex job's live idle tab that Herdr shows with no foreground when the real
// process proof does not hold, here because the binding thread's writer lock is absent.
// Oracle: the card's acceptance criterion 2 and the refusal line at herdr-cleanup.mjs's live stop check. Recurring cost: one
// disposable Home fixture with real Git and native command doubles, one sweep with one preload file, no network.
test("445 ANTI-REGRESSION: coordinator sweep keeps and reports a merged enrolled Codex job's live idle tab that Herdr shows with no foreground whose process does not prove the witnessed thread", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, codexJob: true });
  const preload = codexProcessPreload(f, 4242);
  unlinkSync(join(preload.codexHome, 'thread-writer-locks', `${SESSION}.lock`));
  wakeChangeNative(f, (world) => {
    const t5 = world.records.t5;
    world.records.t5 = { ...CAPTURED_CODEX_0177_IDLE, address: t5.address, name: t5.name, parent: t5.parent, cwd: t5.cwd, created_ms: t5.created_ms,
      keep: t5.keep, argv: preload.argv, labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } };
  });

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload.env));
  wakeHeld(observed, 't5');
  assert.ok(observed.said.split('\n').includes('sweep record t5: held: the live job has no verified idle or done runtime or restored shell; clears when terminal t5 has finished'), observed.said);
  assert.ok(!observed.writes.some((write) => wakeSameArgs(write, ['hc', 'kill', 't5']) || wakeSameArgs(write, ['hc', 'rm', 't5'])), observed.said);
  assert.notDeepEqual(f.targets(5), wakeAbsent);
});

// existing behaviour: on every captured record the sweep keeps a merged job's live tab whose runtime is not idle or done and retires its
// idle or done one, and a captured Claude Code record reads as running on its runtime name alone, and each captured hook record,
// under its own schema version and runtime, reaches the sweep's readers on its assigned row. Oracle: cards #445 and #466 acceptance criteria, the #854 evidence's foreground field and status, and the refusal line of coordinator.mjs's live stop check.
// Recurring cost: one disposable Home fixture with real Git and native command doubles and one sweep per captured record, no network.
test("443 coordinator sweep keeps a merged enrolled Codex job's live working tab and retires its done one as Herdr prints them", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const CAPTURED_SWEEP = { 'codex working': 'held', 'codex idle': 'stopped', 'codex done': 'stopped', 'claude done': 'stopped', 'claude blocked': 'held' };
  const sweepCaptured = (entry) => {
    const key = `${entry.runtime} ${entry.detail.status.state}`;
    const hooks = CAPTURED_HOOK_RECORDS.filter((hook) => hook.row === key);
    const name = [capturedName(entry), ...hooks.map(hookName)].join(', ');
    const codex = entry.runtime === 'codex';
    const captured = Object.fromEntries(hooks.map((hook) => [hook.kind, hook.record]));
    const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, captured, ...(codex ? { codexJob: true } : {}) });
    const preload = codex ? codexProcessPreload(f, 4242) : undefined;
    if (codex) assert.equal('foreground' in entry.detail, false, name);
    wakeChangeNative(f, (world) => {
      const t5 = world.records.t5;
      const fixture = { address: t5.address, name: t5.name, parent: t5.parent, cwd: t5.cwd };
      if (preload) {
        world.records.t5 = { ...entry.detail, ...fixture, created_ms: t5.created_ms, keep: t5.keep, argv: preload.argv,
          labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } };
      } else {
        const captured = entry.detail.foreground;
        assert.ok(captured && typeof captured === 'object', name);
        world.records.t5 = { ...entry.detail, ...fixture, created_ms: t5.created_ms, keep: t5.keep, pid: t5.pid, argv: t5.argv, labels: t5.labels,
          foreground: { ...t5.foreground, name: captured.name } };
      }
      if (entry.row) world.rows = { t5: { ...entry.row, ...fixture } };
    });
    assert.equal(f.readNative().records.t5.status.state, entry.detail.status.state, name);
    return { f, name, observed: wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload?.env)) };
  };

  const rows = new Set(CAPTURED_RECORDS.map((entry) => `${entry.runtime} ${entry.detail.status.state}`));
  const assigned = new Set();
  for (const hook of CAPTURED_HOOK_RECORDS) {
    const name = hookName(hook);
    const slot = `${hook.row} ${hook.kind}`;
    assert.ok(rows.has(hook.row) && hook.row.startsWith(`${hook.runtime} `), `${name}: no captured ${hook.runtime} row ${hook.row}`);
    assert.ok(hook.kind === 'witness' || (hook.kind === 'binding' && hook.runtime === 'codex'), `${name}: the sweep fixture writes no ${hook.runtime} ${hook.kind}`);
    assert.ok(!assigned.has(slot), `${name}: row ${hook.row} already has a ${hook.kind}`);
    assigned.add(slot);
  }
  for (const entry of CAPTURED_RECORDS.filter((captured) => captured.runtime === 'claude')) {
    assert.deepEqual(classifyTerminal(entry.detail), { activity: 'running', running: true, status: entry.detail.status.state, labels: entry.detail.labels }, capturedName(entry));
  }
  for (const entry of CAPTURED_RECORDS) {
    const { f, observed, name } = sweepCaptured(entry);
    const expected = CAPTURED_SWEEP[`${entry.runtime} ${entry.detail.status.state}`];
    assert.ok(expected, `${name}: no expected sweep outcome`);
    if (expected === 'held') {
      assert.ok(observed.said.split('\n').includes('sweep record t5: held: the live job has no verified idle or done runtime or restored shell; clears when terminal t5 has finished'), `${name}: ${observed.said}`);
      assert.deepEqual(observed.writes, [], `${name}: ${observed.said}`);
      wakeHeld(observed, 't5');
    } else {
      assert.equal(observed.result.status, 0, `${name}: ${observed.said}`);
      assert.deepEqual(observed.writes, [['hc', 'kill', 't5'], wakeClose('p-t5'), ['hc', 'rm', 't5']], `${name}: ${observed.said}`);
      assert.ok(observed.said.split('\n').includes('sweep terminal t5: stopped'), `${name}: ${observed.said}`);
      assert.deepEqual(f.targets(5), wakeAbsent, name);
    }
  }
});

// new behaviour: card #445's admission also stops a live done tab, and proves the process against the binding's thread and
// the record's Codex home. Oracle: the card's acceptance criterion 1. Recurring cost: in process, no subprocess.
test("445 sweep stops a merged Codex job's live done tab that Herdr shows with no foreground on its proof against the witnessed thread", async () => {
  const fixture = codexStopRecord();
  const record = { ...CAPTURED_CODEX_0177_IDLE, address: fixture.address, name: fixture.name, parent: fixture.parent, cwd: fixture.cwd,
    created_ms: fixture.created_ms, keep: fixture.keep, argv: fixture.argv, labels: fixture.labels,
    status: { ...CAPTURED_CODEX_0177_IDLE.status, state: 'done' } };
  const harness = codexStopHarness({ record });
  await harness.beforeLocal();
  assert.deepEqual(harness.trace, ['verify', ['read', 't5', '--lines', '40'], 'verify', 'recheck', ['kill', 't5']]);
  assert.deepEqual(harness.calls, [{ address: 't5', thread: CODEX_STOP_WITNESS.sessionId, codexHome: CODEX_STOP_HOME }]);
  assert.deepEqual(harness.printed, ['sweep terminal t5: stopped']);
});

// new behaviour: card #445's recheck keeps the tab when its process proof no longer holds immediately before the stop.
// Oracle: the card's acceptance criterion 3. Recurring cost: in process, no subprocess.
test('445 sweep keeps a live Codex tab Herdr shows with no foreground whose process proof no longer holds immediately before the stop', async () => {
  const harness = codexStopHarness({ record: codexStopRecord(), recheck: 'fails' });
  await assert.rejects(harness.beforeLocal(), { message: "the live job's process proof no longer holds before its stop" });
  assert.deepEqual(harness.trace.slice(-2), ['verify', 'recheck']);
  assert.ok(!harness.trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill'), JSON.stringify(harness.trace));
});

// existing behaviour
test('ANTI-REGRESSION: coordinator wake retires the witnessed Codex job checkout and generation', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { finished: true, codexJob: true });
  const card = 5;
  const address = 't5';
  const pane = 'p-t5';
  const checkout = join(dirname(f.root), 'jobs', '5');
  const admin = f.git(checkout, 'rev-parse', '--absolute-git-dir');
  const record = f.records[address];
  const proof = f.coordinates.bytes(card);
  const original = f.original.get(card);
  const worktree = wakeIdentity(checkout);
  const gitAdmin = wakeIdentity(admin);
  assert.deepEqual(f.before.get(card), { checkout: true, admin: true, registered: true, branch: f.heads.get(card) });
  assert.equal(record.state, 'finished');
  assert.equal(record.labels['fabraik.runtime'], 'codex');
  assert.equal(record.labels['fabraik.session'], undefined);
  assert.ok(wakePane(f.readNative().listings, address, pane));
  assert.equal(wakeBytes(proof.checkpoint), null);

  const { result, said, trace, writes, after } = wakeOutcome(f.effect());
  assert.equal(result.status, 0, said);
  assert.ok(said.split('\n').includes(`sweep #5 merged-pr: removed: ${checkout}: merged pull request https://github.com/example/one/pull/40`), said);
  assert.doesNotMatch(said, /held:/);
  const localAt = trace.findIndex(wakeGitEffect);
  const closeAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], wakeClose(pane)));
  assert.ok(localAt >= 0 && localAt < closeAt, said);
  const { command, before } = trace[localAt];
  assert.deepEqual(command.slice(0, 2), ['worktree', 'remove']);
  assert.equal(command.at(-1), checkout);
  assert.deepEqual({ checkout: before.checkout, admin: before.admin, lock: before.lock },
    { checkout: true, admin: true, lock: 'busy' });
  assert.equal(before.witness, original);
  const witness = JSON.parse(before.witness);
  assert.deepEqual(witness, { version: 1, root: f.root, origin: DELIVERY_REPO, card, terminalAddress: address,
    terminalCreatedMs: record.created_ms, parentAddress: WAKE_PARENT, launchFolder: f.root, runStart: KEPT_RUN,
    runtime: 'codex', sessionId: SESSION, worktree, gitAdmin });
  const checkpoint = JSON.parse(before.checkpoint);
  assert.equal(checkpoint.generation, f.coordinates.generation(card));
  assert.deepEqual(checkpoint.placement, { space: 'spproject1', tab: 'tbjob5', pane });
  assert.deepEqual(checkpoint.targets.worktree, worktree);
  assert.deepEqual(checkpoint.targets.gitAdmin, gitAdmin);
  assert.deepEqual(trace[closeAt].before, { ...before, checkout: false, admin: false });
  assert.deepEqual(f.targets(card), wakeAbsent);

  assert.deepEqual(writes, [wakeClose(pane), ['hc', 'rm', address]]);
  assert.equal(after.records[address], undefined);
  assert.equal(wakePane(after.listings, address, pane), false);
  const rmAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'rm', address]));
  const finalReads = trace.slice(rmAt + 1);
  assert.ok(finalReads.some((entry) => wakeAppList(entry) && !wakePane(entry.value, address, pane)));
  assert.ok(finalReads.some((entry) => wakeCoreList(entry) && entry.value.hidden_finished === 0
    && !entry.value.terminals.some((row) => row.address === address)));
  assert.deepEqual(wakeProofBytes(proof), { witness: null, checkpoint: null });
});
