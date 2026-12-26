// coordinator-sweep-native.test.mjs: the coordinator sweep's native inspection, background authority and legacy holds before and after native retirement.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { SCRIPTS, OFF_LINUX, nodeProcessFixture, wakeBytes, wakeIdentity, wakeSweepFixture, wakePending, wakeAbsent, wakeClose,
  wakeAppList, wakePane, wakeGitEffect, wakeSameArgs, wakeOutcome, wakeChangeNative, wakeRemoveLocal, wakeProofBytes, wakeHeld,
  assertWakeInventories } from './coordinator-fixtures.mjs';

// new behaviour
test('ANTI-REGRESSION: Herdr delivery proof stays fresh across native inspection', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const assertReopenedDuringGet = (f, { trace }, afterReport) => {
    const address = f.addressOf(card);
    const changedAt = trace.findIndex(({ reopened }) => reopened);
    const isGet = ({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['get', address, '--json']);
    const reportAt = trace.findIndex(({ tool, args }) =>
      tool === 'hc' && wakeSameArgs(args, ['read', address, '--lines', '40']));
    assert.ok(changedAt >= 0, 'the native fixture reopened the issue');
    if (afterReport) assert.ok(reportAt > -1, 'the coordinator read the live report before the last inspection');
    assert.equal(changedAt, trace.findIndex((entry, index) => index > (afterReport ? reportAt : -1) && isGet(entry)));
    for (const args of [f.issueRead(card), f.pullRead(card)]) {
      assert.ok(trace.slice(0, changedAt).some((entry) => entry.tool === 'gh' && wakeSameArgs(entry.args, args) &&
        (args[0] !== 'issue' || JSON.parse(entry.issueReply).state === 'CLOSED')),
        'complete delivery proof was read before the native inspection reopened the issue');
    }
    return trace[changedAt];
  };
  const assertFreshIssueRead = (f, { trace }) => {
    const changedAt = trace.findIndex(({ reopened }) => reopened);
    assert.ok(trace.slice(changedAt + 1).some(({ tool, args, issueReply }) => tool === 'gh' &&
      wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === 'OPEN'),
    'the decision read the reopened issue after native inspection');
  };
  const assertLocalRetained = (f, { trace }) => {
    assert.deepEqual(trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
  };
  await t.test('first save holds when the issue reopens during generation inspection', (t) => {
    const f = wakeSweepFixture(t);
    wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'first-save'; });
    const observed = wakeOutcome(f.effect([String(card)], join(SCRIPTS, 'closeout-cleanup.mjs')));
    const changed = assertReopenedDuringGet(f, observed, false);
    assert.equal(changed.before.checkpoint, null, 'the native inspection preceded the first checkpoint');
    assert.equal(wakeBytes(f.coordinates.bytes(card).checkpoint), null, 'no checkpoint records stale delivery proof');
    assertLocalRetained(f, observed);
    assert.deepEqual(observed.writes, []);
    assert.equal(observed.result.status, 4, observed.said);
    assert.match(observed.said, /sweep #5 .*held: .+delivery proof/i);
    assertFreshIssueRead(f, observed);
  });

  await t.test('the coordinator wake holds a live job that reopens during the last awaited inspection before kill', (t) => {
    const f = wakeSweepFixture(t);
    const pending = wakePending(f, card);
    wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'before-stop'; });
    const observed = wakeOutcome(f.effect());
    const changed = assertReopenedDuringGet(f, observed, true);
    assert.equal(changed.before.checkpoint, pending.bytes);
    assert.deepEqual(changed.value, f.records[f.addressOf(card)]);
    assert.deepEqual(observed.writes, [], 'no native terminal or pane effect follows stale delivery proof');
    assertLocalRetained(f, observed);
    assert.equal(wakeBytes(pending.checkpoint), pending.bytes);
    const address = f.addressOf(card);
    assert.deepEqual(observed.after.records[address], f.records[address]);
    assert.ok(wakePane(observed.after.listings, address, f.paneOf(card)));
    wakeHeld(observed, address);
    assert.match(observed.said, /sweep record t5: held: .+delivery proof/i);
    assertFreshIssueRead(f, observed);
  });
});

// new behaviour
test('ANTI-REGRESSION: coordinator verifies background authority after native stop and process discovery', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  for (const reopen of [true, false]) {
    await t.test(reopen ? 'a reopened card keeps its delivery holder' : 'a still-delivered card permits the original holder signal', async (t) => {
      const f = wakeSweepFixture(t);
      const checkpoint = wakePending(f, card);
      const address = f.addressOf(card);
      const checkout = f.checkout(card);
      const originalTargets = f.targets(card);
      const holder = relative(checkout, join(dirname(f.root), 'processes', 'fixture-holder.mjs'));
      const { pid } = await nodeProcessFixture(t, { root: checkout }, holder);
      f.backgroundHolder(pid);
      if (reopen) wakeChangeNative(f, (world) => { world.behavior.reopenOnBackgroundRead = true; });
      const observed = wakeOutcome(f.effect());
      const { trace, writes, said } = observed;
      const stopped = trace.findIndex(({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['kill', address]));
      const discovered = trace.findIndex(({ tool, holder, readNumber }) => tool === 'ps' && holder === true && readNumber === 1);
      const found = trace.findIndex(({ tool, holder, readNumber }) => tool === 'ps' && holder === true && readNumber === 2);
      assert.ok(stopped >= 0 && discovered > stopped && found > discovered, said);
      assert.ok(trace.slice(stopped + 1, discovered).some(({ tool, args, value }) =>
        tool === 'hc' && wakeSameArgs(args, ['get', address, '--json']) && value?.state === 'finished'), said);
      assert.equal(trace[found].stopped, true, said);
      assert.equal(trace[found].reopened, reopen, said);
      assert.equal(trace[found].before.checkpoint, checkpoint.bytes);
      assert.equal(trace[found].before.checkout, true);
      if (reopen) {
        wakeHeld(observed, address);
        assert.match(said, /sweep #5 .*held: .*delivery proof/i);
        assert.ok(trace.slice(found + 1).some(({ tool, args, issueReply }) =>
          tool === 'gh' && wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === 'OPEN'), said);
        assert.deepEqual(writes, [['hc', 'kill', address]], said);
        assert.deepEqual(trace.filter(wakeGitEffect), [], said);
        assert.deepEqual(f.targets(card), originalTargets);
        assert.equal(wakeBytes(checkpoint.checkpoint), checkpoint.bytes);
        assert.equal(wakeBytes(checkpoint.witness), f.original.get(card));
        assert.deepEqual(f.signals(), [], 'reopened delivery permits no background signal');
        assert.equal(readlinkSync(`/proc/${pid}/cwd`), checkout);
      } else {
        assert.equal(observed.result.status, 0, said);
        assert.deepEqual(f.signals(), [[pid, 'SIGTERM']], said);
        assert.deepEqual(writes, [['hc', 'kill', address], wakeClose(f.paneOf(card)), ['hc', 'rm', address]], said);
        assert.deepEqual(f.targets(card), wakeAbsent);
        assert.equal(wakeBytes(checkpoint.checkpoint), null);
      }
    });
  }
  for (const [kind, name] of [
    ['checkout', 'checkout HEAD changes during the fresh issue read before a holder signal'],
    ['process', 'holder start time changes during the fresh issue read before a holder signal'],
  ]) {
    await t.test(name, async (t) => {
      const f = wakeSweepFixture(t);
      const checkpoint = wakePending(f, card);
      const checkout = f.checkout(card);
      const originalTargets = f.targets(card);
      const holder = relative(checkout, join(dirname(f.root), 'processes', 'fixture-holder.mjs'));
      const { pid } = await nodeProcessFixture(t, { root: checkout }, holder);
      f.backgroundHolder(pid);
      wakeChangeNative(f, (world) => { world.behavior.changeOnBackgroundIssueRead = kind; });

      const observed = wakeOutcome(f.effect());
      const { trace, writes, said } = observed;
      const table = trace.filter(({ tool, holder }) => tool === 'ps' && holder);
      assert.deepEqual(table.slice(0, 2).map(({ pid, started, readNumber }) => [pid, started, readNumber]), [
        [pid, 'Tue Dec 1 10:00:00 2026', 1], [pid, 'Tue Dec 1 10:00:00 2026', 2],
      ], said);
      const issue = trace.find((entry, index) => index > trace.indexOf(table[1]) && entry.tool === 'gh'
        && wakeSameArgs(entry.args, f.issueRead(card)));
      assert.deepEqual(issue?.changed, { kind, beforeHead: checkpoint.commit,
        afterHead: kind === 'checkout' ? f.fetched : checkpoint.commit }, said);
      assert.deepEqual(JSON.parse(issue.issueReply), { state: 'CLOSED', stateReason: 'COMPLETED' }, said);
      assert.deepEqual(f.signals(), [], `the changed ${kind} permits no holder signal\n${said}`);
      assert.doesNotMatch(said, new RegExp(`sweep process pid ${pid} .*: ended`));
      if (kind === 'checkout') {
        const address = f.addressOf(card);
        wakeHeld(observed, address);
        assert.deepEqual(writes, [['hc', 'kill', address]], said);
        assert.deepEqual(trace.filter(wakeGitEffect), [], said);
        assert.deepEqual(f.targets(card), originalTargets);
        assert.equal(f.git(checkout, 'rev-parse', 'HEAD'), f.fetched);
        assert.equal(wakeBytes(checkpoint.checkpoint), checkpoint.bytes);
        assert.equal(wakeBytes(checkpoint.witness), f.original.get(card));
        assert.equal(readlinkSync(`/proc/${pid}/cwd`), checkout);
      } else {
        assert.ok(trace.indexOf(table[2]) > trace.indexOf(issue), said);
        assert.deepEqual([table[2].pid, table[2].started, table[2].readNumber], [pid, 'Tue Dec 1 11:00:00 2026', 3], said);
      }
    });
  }
});

// new behaviour
test('ANTI-REGRESSION: coordinator holds legacy live jobs and stale delivery before native retirement', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const readIssue = (f, trace, state) => trace.some(({ tool, args, issueReply }) =>
    tool === 'gh' && wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === state);
  const originalGet = (entry, address, record) => {
    assert.equal(entry.tool, 'hc');
    assert.deepEqual(entry.args, ['get', address, '--json']);
    assert.deepEqual(entry.value, record);
  };

  await t.test('a closed live legacy job without a checkpoint is held', (t) => {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    const original = f.readNative();
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    const observed = wakeOutcome(f.effect());
    const { trace, after, writes, said } = observed;
    assert.ok(readIssue(f, trace, 'CLOSED'));
    const legacy = trace.find((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']));
    assert.ok(legacy, 'the coordinator reads the legacy native record');
    originalGet(legacy, address, f.records[address]);
    assert.equal(legacy.value.state, 'live');
    assert.deepEqual(writes, []);
    assert.deepEqual(after, original);
    assert.deepEqual(trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), wakeAbsent);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    assert.ok(said.split('\n').includes(`cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): ${address}`), said);
    wakeHeld(observed, address);
    assert.match(said, /no original local cleanup checkpoint/);
  });

  await t.test('a held legacy job with a malformed terminal address is named by its card', (t) => {
    const forged = 'cleanup sweep: complete, 0 finished jobs left';
    const f = wakeSweepFixture(t, { addressPrefix: `t\n${forged}\nt` });
    const address = f.addressOf(card);
    assert.doesNotMatch(address, /^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/);
    const proof = f.coordinates.bytes(card);
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    const { result, said } = wakeOutcome(f.effect());
    const lines = said.split('\n');
    assert.equal(result.status, 4, said);
    assert.equal(lines.filter((line) => /^sweep record job\/5: held: \S/.test(line)).length, 1, said);
    assert.ok(lines.includes('cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): job/5'), said);
    assert.ok(!lines.includes(forged), said);
  });

  await t.test('two held jobs sharing one terminal address are each named by their card', (t) => {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    wakeChangeNative(f, (world) => {
      world.listings.spaces[0].tabs.find(({ id }) => id === f.tabOf(card)).name = 'job 6';
    });
    const world = f.readNative();
    const tab = world.listings.spaces[0].tabs.find(({ terminals }) => terminals?.some((entry) => entry.terminal === address));
    assert.equal(tab.name, 'job 6');
    assert.equal(world.records[address].labels['fabraik.card'], String(card));
    const { result, said } = wakeOutcome(f.effect());
    assert.equal(result.status, 4, said);
    assert.ok(said.split('\n').includes('cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 2 job(s): job/6, job/5'), said);
  });

  for (const { stage, name, paneRemains, recordRemains } of [
    { stage: 'before-pane', name: 'an issue reopened during pane inspection keeps the original pane', paneRemains: true, recordRemains: true },
    { stage: 'before-record', name: 'an issue reopened during record inspection keeps the original terminal record', paneRemains: false, recordRemains: true },
    { stage: 'before-clear', name: 'an issue reopened during final inspection keeps the original proof', paneRemains: false, recordRemains: false },
  ]) {
    await t.test(name, (t) => {
      const f = wakeSweepFixture(t, { finished: true, lastTab: false });
      const address = f.addressOf(card);
      const pane = f.paneOf(card);
      const record = f.records[address];
      const proof = wakePending(f, card);
      const original = wakeProofBytes(proof);
      wakeRemoveLocal(f, card);
      wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = stage; });
      const observed = wakeOutcome(f.effect());
      const { trace, after, writes, said } = observed;
      const reopenedAt = trace.findIndex(({ reopened }) => reopened);
      assert.ok(reopenedAt >= 0, 'the issue reopened during native inspection');
      const reopened = trace[reopenedAt];
      const { checkpoint, witness, checkout, admin } = reopened.before;
      assert.deepEqual({ checkpoint, witness, checkout, admin }, { ...original, checkout: false, admin: false });
      const before = trace.slice(0, reopenedAt);
      assert.ok(readIssue(f, before, 'CLOSED'));
      assert.ok(before.some(({ tool, args }) => tool === 'gh' && wakeSameArgs(args, f.pullRead(card))));
      const close = wakeClose(pane);
      const remove = ['hc', 'rm', address];
      const effectAt = (command) => before.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], command));
      if (!paneRemains) assert.ok(effectAt(close) >= 0, 'the pane had already closed before the issue reopened');
      if (!recordRemains) {
        assert.ok(effectAt(remove) > effectAt(close), 'the native record was already removed before the issue reopened');
        assert.ok(wakeAppList(reopened));
        assert.equal(wakePane(reopened.value, address, pane), false);
      } else originalGet(reopened, address, record);
      assertWakeInventories(before.slice(Math.max(effectAt(close), effectAt(remove)) + 1), address, pane,
        { panePresent: paneRemains, record: recordRemains ? record : undefined });
      assert.deepEqual(writes, paneRemains ? [] : recordRemains ? [close] : [close, remove],
        'stale delivery does not authorize another native effect');
      assert.equal(wakePane(after.listings, address, pane), paneRemains);
      assert.deepEqual(after.records[address], recordRemains ? record : undefined);
      assert.deepEqual(trace.filter(wakeGitEffect), []);
      assert.deepEqual(f.targets(card), wakeAbsent);
      assert.deepEqual(wakeProofBytes(proof), original, 'stale delivery does not clear the original proof');
      wakeHeld(observed, address);
      assert.ok(said.split('\n').includes(`cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): ${address}`), said);
      assert.match(said, /sweep record t5: held: .+delivery proof/i);
      assert.ok(readIssue(f, trace.slice(reopenedAt + 1), 'OPEN'));
    });
  }
});

// new behaviour: after local deletion, fresh deliveries and complete inventories are still required at each remaining native step.
test('ANTI-REGRESSION: coordinator sweep resumes native retirement after local cleanup', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    { name: 'direct commit', card: 9 },
    { name: 'nothing-own commit', card: 6 },
    { name: 'pane close error', card: 6, close: 'error', paneRemains: true, recordRemains: true },
    { name: 'pane close false success', card: 6, close: 'noop', paneRemains: true, recordRemains: true },
    { name: 'record removal error', card: 6, remove: 'error', recordRemains: true, retry: 'record' },
    { name: 'record removal false success', card: 6, remove: 'noop', recordRemains: true },
    { name: 'app removes both', card: 6, close: 'both' },
    { name: 'incomplete final readback with both removed', card: 6, close: 'both', incomplete: true, retry: 'readback' },
  ];
  for (const { name, card, close = 'pane', remove, paneRemains = false, recordRemains = false, incomplete = false, retry } of cases) {
    const f = wakeSweepFixture(t, { local: [card], lastTab: false });
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const proof = wakePending(f, card);
    const originalProof = wakeProofBytes(proof);
    const record = f.records[address];
    wakeRemoveLocal(f, card);
    wakeChangeNative(f, (world) => { world.behavior = { close, remove, coreIncomplete: incomplete ? 'final' : undefined }; });
    const nativeRm = ['hc', 'rm', address];
    const closePane = wakeClose(pane);
    const assertFresh = ({ trace, said }, firstWrite) => {
      const fresh = firstWrite === -1 ? trace : trace.slice(0, firstWrite);
      for (const args of [f.issueRead(card), f.pullRead(card)]) {
        assert.ok(fresh.some((entry) => entry.tool === 'gh' && wakeSameArgs(entry.args, args)), `${name}: fresh ${args.join(' ')}\n${said}`);
      }
      for (const command of [
        ['merge-base', '--is-ancestor', proof.commit, f.fetched],
        ['log', '-1', '--format=%B', proof.commit],
      ]) assert.ok(fresh.some((entry) => entry.tool === 'git' && wakeSameArgs(entry.command, command)), `${name}: saved commit ${command.join(' ')}`);
      assert.deepEqual(trace.filter(wakeGitEffect), [], name);
      assert.deepEqual(f.targets(card), wakeAbsent, name);
    };
    const attempt = wakeOutcome(f.effect());
    const { trace, after, writes, said } = attempt;
    const rmAttempted = close === 'pane';
    assert.deepEqual(writes, rmAttempted ? [closePane, nativeRm] : [closePane], `${name}\n${said}`);
    const at = (command) => trace.findIndex((entry) => wakeSameArgs([entry.tool, ...entry.args], command));
    const closeAt = at(closePane);
    const rmAt = at(nativeRm);
    assertFresh(attempt, closeAt);
    assertWakeInventories(trace.slice(0, closeAt), address, pane, { panePresent: true, record });
    if (rmAttempted) {
      assert.ok(closeAt < rmAt, name);
      const between = trace.slice(closeAt + 1, rmAt);
      assertWakeInventories(between, address, pane, { panePresent: false, record });
      assert.ok(between.some((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']) &&
        entry.value.created_ms === record.created_ms && entry.value.state === 'finished'), name);
    }
    assertWakeInventories(trace.slice(Math.max(closeAt, rmAt) + 1), address, pane,
      { panePresent: paneRemains, record: recordRemains ? record : undefined, hidden: Number(incomplete) });
    assert.equal(wakePane(after.listings, address, pane), paneRemains, name);
    assert.deepEqual(after.records[address], recordRemains ? record : undefined, name);
    if (paneRemains || recordRemains || incomplete) {
      wakeHeld(attempt, address);
      assert.deepEqual(wakeProofBytes(proof), originalProof, name);
    } else {
      assert.equal(attempt.result.status, 0, `${name}\n${said}`);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null }, name);
    }
    if (retry) {
      wakeChangeNative(f, (world) => { world.behavior = {}; });
      const resumed = wakeOutcome(f.effect());
      const rmAt = resumed.trace.findIndex((entry) => wakeSameArgs([entry.tool, ...entry.args], nativeRm));
      assert.equal(resumed.result.status, 0, resumed.said);
      assert.deepEqual(resumed.writes, retry === 'record' ? [nativeRm] : [], 'the already absent pane never closes a second time');
      assertFresh(resumed, rmAt);
      if (retry === 'record') {
        const before = resumed.trace.slice(0, rmAt);
        assertWakeInventories(before, address, pane, { panePresent: false, record });
        assert.ok(before.some((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']) &&
          entry.value.created_ms === record.created_ms && entry.value.state === 'finished'));
      }
      assertWakeInventories(resumed.trace.slice(rmAt + 1), address, pane, { panePresent: false, record: undefined });
      assert.equal(wakePane(resumed.after.listings, address, pane), false);
      assert.equal(resumed.after.records[address], undefined);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    }
  }
});

// new behaviour: a stored proof or a finished native record alone never authorizes retirement.
test('ANTI-REGRESSION: coordinator sweep holds invalid or superseded local proof', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    'corrupt checkpoint', 'changed origin', 'reopened card', 'unreadable card', 'missing receipts',
    'missing receipts after local cleanup',
    'same-path checkout replacement', 'same-commit branch replacement', 'replacement native generation',
    'incomplete app inventory', 'incomplete core inventory', 'unlinked legacy stopped record', 'missing original commits',
    'unreadable terminal folder',
  ];
  for (const reason of cases) {
    const afterLocalCleanup = reason === 'missing receipts after local cleanup';
    const missingReceipts = reason === 'missing receipts' || afterLocalCleanup;
    const card = missingReceipts ? 5 : reason === 'missing original commits' ? 6 : 9;
    const f = wakeSweepFixture(t, { local: [card], lastTab: false, finished: true });
    const address = f.addressOf(card);
    const proof = wakePending(f, card);
    // Leave an original target exposed to any unsafe local effect, except where the case models prior removal.
    if (reason === 'same-path checkout replacement') {
      f.inRoot('worktree', 'remove', f.checkout(card));
      f.inRoot('worktree', 'add', '-q', f.checkout(card), `job/${card}`);
      assert.notDeepEqual(wakeIdentity(f.checkout(card)), proof.original.worktree);
      assert.equal(f.git(f.checkout(card), 'rev-parse', 'HEAD'), proof.commit);
    } else if (reason === 'same-commit branch replacement') {
      f.git(f.checkout(card), 'checkout', '--detach', proof.commit);
      f.inRoot('branch', '-D', '--', `job/${card}`);
      f.inRoot('branch', `job/${card}`, proof.commit);
      assert.notDeepEqual(wakeIdentity(proof.branchLog), JSON.parse(proof.bytes).targets.branch.identity);
      assert.equal(f.targets(card).branch, proof.commit);
    } else if (reason === 'unlinked legacy stopped record') {
      wakeRemoveLocal(f, card);
      unlinkSync(proof.checkpoint);
      unlinkSync(proof.witness);
      wakeChangeNative(f, (world) => { world.records[address].labels['fabraik.stopped'] = 'limit'; });
    } else if (reason === 'missing original commits') {
      wakeRemoveLocal(f, card);
      const pending = JSON.parse(proof.bytes);
      pending.commits = { head: null, tip: null, temporary: [] };
      pending.targets.branch = null;
      writeFileSync(proof.checkpoint, `${JSON.stringify(pending)}\n`);
    } else if (reason === 'corrupt checkpoint') {
      writeFileSync(proof.checkpoint, '{invalid json\n');
    } else if (reason === 'changed origin') {
      const slug = 'github.com/example/replaced';
      f.inRoot('remote', 'set-url', 'origin', `https://${slug}.git`);
      f.providerReply(f.issueRead(card).map((arg) => arg === 'github.com/example/one' ? slug : arg),
        '{"state":"CLOSED","stateReason":"COMPLETED"}');
      f.providerReply(f.pullRead(card).map((arg) => arg === 'github.com/example/one' ? slug : arg), '[]');
    } else if (reason === 'reopened card') {
      f.providerReply(f.issueRead(card), '{"state":"OPEN","stateReason":"REOPENED"}');
    } else if (reason === 'unreadable card') {
      f.providerReply(f.issueRead(card), null);
    } else if (missingReceipts) {
      const [pr] = f.pulls.get(card);
      if (afterLocalCleanup) wakeRemoveLocal(f, card);
      // The authentic commit and its fetched ancestry stay unchanged. Only the current provider receipt disappears.
      f.providerReply(f.pullRead(card), JSON.stringify([{ ...pr, body: 'Delivered with no published run receipt.' }]));
    } else if (reason === 'unreadable terminal folder') { // new behaviour: the hold's text
      wakeChangeNative(f, (world) => {
        world.records.t67 = { address: 't67', name: 'Review', cwd: 'elsewhere', parent: 't66', state: 'live', created_ms: 1795089990000 };
      });
    } else if (reason === 'replacement native generation') {
      wakeChangeNative(f, (world) => { world.records[address].created_ms += 1; });
    } else {
      wakeChangeNative(f, (world) => {
        world.behavior = reason === 'incomplete app inventory' ? { appIncomplete: true } : { coreIncomplete: 'always' };
      });
    }
    const targets = f.targets(card);
    const physical = [f.checkout(card), proof.original.gitAdmin.path, proof.branchLog].map((path) => existsSync(path) ? wakeIdentity(path) : null);
    const native = f.readNative();
    const saved = wakeProofBytes(proof);
    const observed = wakeOutcome(f.effect());
    if (['corrupt checkpoint', 'changed origin', 'incomplete app inventory', 'incomplete core inventory', 'unreadable terminal folder'].includes(reason)) {
      assert.equal(observed.result.status, 4, `${reason}\n${observed.said}`);
      assert.match(observed.said, /held: \S|not swept: \S/);
      if (reason === 'unreadable terminal folder') {
        assert.deepEqual(observed.said.split('\n').filter((line) => line.startsWith('sweep #9 ')), [`sweep #9 unknown: held: ${f.checkout(9)}: `
          + 'the native terminal inventory has ambiguous or unreadable local records: t67; clears when Herdr shows terminal t67 with a readable folder and state']);
      }
    } else wakeHeld(observed, address);
    assert.deepEqual(observed.writes, [], reason);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), [], reason);
    assert.deepEqual(f.targets(card), targets, reason);
    assert.deepEqual(physical, [f.checkout(card), proof.original.gitAdmin.path, proof.branchLog]
      .map((path) => existsSync(path) ? wakeIdentity(path) : null), reason);
    assert.deepEqual(observed.after, native, reason);
    assert.deepEqual(wakeProofBytes(proof), saved, reason);
  }
});
