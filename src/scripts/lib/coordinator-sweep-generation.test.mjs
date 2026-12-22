// coordinator-sweep-generation.test.mjs: the coordinator sweep's retirement of the exact stopped generation, its holds around it, and its same-number job and pane closing checks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { OFF_LINUX, settingsText, SESSION, KEPT_SESSION, liveRecord, ENROLLED_OWNER, wakeHash, wakeBytes, wakeSweepFixture,
  wakePending, wakeAbsent, wakeClose, wakeAppList, wakeCoreList, wakeAppMembership, wakePane, wakeGitEffect, wakeSameArgs,
  wakeOutcome, wakeChangeNative, wakeRemoveLocal, wakeProofBytes, wakeHeld, assertWakeInventories } from './coordinator-fixtures.mjs';

// The app and core lists can arrive in either order. The exact get must follow that inspection's lists.
function wakeStopReadback(f, { trace, said }) {
  const address = f.addressOf(5);
  const killAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'kill', address]));
  const localAt = trace.findIndex(wakeGitEffect);
  assert.ok(killAt >= 0 && (localAt === -1 || killAt < localAt), said);
  const readback = trace.slice(killAt + 1, localAt === -1 ? undefined : localAt);
  const apps = readback.filter(wakeAppList);
  const lists = readback.filter(wakeCoreList);
  assert.ok(lists.length > 0);
  assert.equal(apps.length, lists.length);
  for (const { value } of apps) {
    assert.equal(wakeAppMembership(value).some((entry) => entry.terminal === address || entry.pane === f.paneOf(5)), false);
  }
  const { cwd, parent, created_ms, labels } = f.records[address];
  const identity = (row) => [row.address, row.cwd, row.parent, row.created_ms];
  const exact = [address, cwd, parent, created_ms];
  const reads = [];
  for (const [index, list] of lists.entries()) {
    const first = Math.max(readback.indexOf(list), readback.indexOf(apps[index])) + 1;
    const end = lists[index + 1] ? Math.min(readback.indexOf(lists[index + 1]), readback.indexOf(apps[index + 1])) : readback.length;
    const { hidden_finished, terminals } = list.value;
    const row = terminals.find((entry) => entry.address === address);
    assert.ok(row);
    assert.deepEqual(identity(row), exact);
    const gets = readback.slice(first, end).filter(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json']));
    assert.ok(gets.length <= 1);
    const detail = gets[0]?.value;
    if (detail) assert.deepEqual(identity(detail), exact);
    reads.push([row.state, detail?.state, hidden_finished, detail?.labels['fabraik.session'],
      terminals.filter(({ parent }) => parent === address).map(({ address, state }) => [address, state])]);
  }
  assert.equal(readback.filter(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json'])).length,
    reads.filter(([, state]) => state !== undefined).length);
  return { reads, kill: trace[killAt], session: labels['fabraik.session'] };
}

function wakeAssertStoppedWithoutPane(f, observed, start) {
  const { result, said, trace, writes, after } = observed;
  const card = 5;
  const address = f.addressOf(card);
  assert.equal(result.status, 0, said.split('\n').find((line) => line.startsWith(`sweep record ${address}: held: `)) ?? said);
  assert.deepEqual(writes, [['hc', 'kill', address], ['hc', 'rm', address]]);
  const gitEffects = trace.filter(wakeGitEffect);
  assert.deepEqual(gitEffects.map(({ command }) => [command[0], command[1], command.at(-1)]),
    [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
  assert.ok(trace.indexOf(gitEffects.at(-1)) < trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'rm', address])));
  assert.deepEqual(f.targets(card), wakeAbsent);
  const { [address]: _retired, ...retained } = start.records;
  assert.deepEqual(after.records, retained);
  assert.equal(wakePane(after.listings, address, f.paneOf(card)), false);
  assert.deepEqual(wakeProofBytes(f.coordinates.bytes(card)), { checkpoint: null, witness: null });
}

// new behaviour
test('ANTI-REGRESSION: coordinator sweep retires the exact stopped generation after its pane disappears', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t);
  wakeChangeNative(f, (world) => { world.behavior.stopReadback = 'immediate'; });
  const start = f.readNative();
  assert.ok(wakePane(start.listings, f.addressOf(5), f.paneOf(5)));
  const observed = wakeOutcome(f.effect());
  const { reads, session } = wakeStopReadback(f, observed);
  assert.deepEqual(reads, [['finished', 'finished', 0, session, []]]);
  wakeAssertStoppedWithoutPane(f, observed, start);
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep waits for the exact stopped generation despite a finished orphan', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const child = 't68';
  const live = ['live', 'live', 0, KEPT_SESSION, []];
  const finishing = ['live', 'finished', 0, KEPT_SESSION, []];
  const finished = ['finished', 'finished', 0, KEPT_SESSION, []];
  const cases = [
    { mode: 'settled', expected: [live, finishing, finished] },
    { mode: 'replacement', expected: [live, ['finished', 'finished', 0, SESSION, []]],
      reason: /saved native generation or pane has been replaced or is ambiguous/ },
    { mode: 'incomplete', expected: [live, ['live', undefined, 1, undefined, []]],
      reason: /native terminal inventory is incomplete/ },
    { mode: 'never-finished', expected: [live, live, live], reason: /original generation is still live/ },
    { mode: 'late-descendant', expected: [live, finishing, ['finished', 'finished', 0, KEPT_SESSION, [[child, 'live']]]],
      reason: /native descendant t68 is live or unreadable/ },
  ];
  for (const { mode, expected, reason } of cases) {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    wakeChangeNative(f, (world) => {
      world.records.t67 = { address: 't67', name: 'Review', cwd: f.root, parent: 't66', state: 'finished', created_ms: 1795089990000 };
      world.behavior.stopReadback = mode;
      if (mode === 'late-descendant') {
        world.behavior.childAfterStop = { address: child, name: 'Follow-up', cwd: f.root, parent: address,
          state: 'live', created_ms: 1795089990001 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    if (!reason) wakeAssertStoppedWithoutPane(f, observed, start);
    const { reads, kill } = wakeStopReadback(f, observed);
    assert.deepEqual(reads, expected, mode);
    if (!reason) continue;
    if (mode === 'late-descendant') {
      const beforeStop = observed.trace.slice(0, observed.trace.indexOf(kill)).filter(wakeCoreList);
      assert.ok(beforeStop.length > 0 && beforeStop.every(({ value }) => !value.terminals.some(({ address }) => address === child)));
    }
    wakeHeld(observed, address);
    assert.match(observed.said, reason);
    assert.deepEqual(observed.writes, [['hc', 'kill', address]], mode);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.ok(kill.before.checkpoint, 'the stop is guarded by a saved checkpoint');
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: kill.before.checkpoint, witness: f.original.get(card) });
    if (mode === 'late-descendant') {
      const heldProof = wakeProofBytes(proof);
      const replay = wakeOutcome(f.effect());
      assert.deepEqual(replay.trace.filter(wakeGitEffect).map(({ command }) => command), [],
        'a replay must preserve local Git targets while the late descendant is live');
      wakeHeld(replay, address);
      assert.match(replay.said, reason);
      assert.deepEqual(replay.writes, []);
      assert.deepEqual(f.targets(card), f.before.get(card));
      assert.deepEqual(wakeProofBytes(proof), heldProof);
    }
  }
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep holds a child when the job finishes during report read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t);
  const card = 5;
  const address = f.addressOf(card);
  const child = { address: 't68', name: 'Follow-up', cwd: f.root, parent: address, state: 'live', created_ms: 1795089990001 };
  const proof = wakePending(f, card);
  const original = { checkpoint: proof.bytes, witness: f.original.get(card) };
  const { listings } = f.readNative();
  wakeChangeNative(f, (world) => { world.behavior.childAtReport = child; });

  const observed = wakeOutcome(f.effect());
  const { trace, writes, said, after } = observed;
  const reportAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'read', address, '--lines', '40']));
  assert.ok(reportAt >= 0, 'the sweep reads the live job report');
  const live = trace.slice(0, reportAt).findLast(wakeCoreList);
  assert.ok(live);
  const target = live.value.terminals.find((row) => row.address === address);
  assert.equal(target?.state, 'live');
  assert.ok(!live.value.terminals.some((row) => row.address === child.address));

  const afterReport = trace.slice(reportAt + 1);
  const coreAt = afterReport.findIndex(wakeCoreList);
  const appAt = afterReport.findIndex(wakeAppList);
  const getAt = afterReport.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json']));
  assert.ok(coreAt >= 0 && appAt >= 0 && getAt > Math.max(coreAt, appAt), 'the next inspection reads both inventories and the exact record');
  const { hidden_finished, terminals } = afterReport[coreAt].value;
  assert.equal(hidden_finished, 0);
  assert.deepEqual(terminals.find((row) => row.address === address), { ...target, state: 'finished' });
  assert.deepEqual(terminals.find((row) => row.address === child.address), child);
  assert.deepEqual(afterReport[appAt].value, listings);
  assert.equal(afterReport[getAt].value.state, 'finished');
  assert.deepEqual(afterReport[getAt].value.labels, f.records[address].labels);

  assert.deepEqual(trace.filter(wakeGitEffect).map(({ command }) => command), [],
    'the live child must hold cleanup before worktree removal or branch deletion');
  assert.deepEqual(writes, []);
  assert.deepEqual(f.targets(card), f.before.get(card));
  assert.deepEqual(after.listings, listings);
  assert.deepEqual(wakeProofBytes(proof), original);
  wakeHeld(observed, address);
  assert.match(said, /native descendant t68 is live or unreadable/);
});

// new behaviour: the home selects a clone and proves it before any origin, settings or inventory read in that clone.
test("ANTI-REGRESSION: coordinator sweep retires only the proved repository's same-number job", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 6;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', addressPrefix: 't1' });
  const other = wakeSweepFixture(t, { local: [card], enrolled: 'unselected', addressPrefix: 't2' });
  const address = f.addressOf(card);
  const pane = f.paneOf(card);
  const otherAddress = other.addressOf(card);
  const otherWorld = other.readNative();
  const [otherSpace] = otherWorld.listings.spaces;
  const otherKeeper = otherSpace.tabs.find(({ id }) => id === 'tb-unselected-shell');
  otherKeeper.terminals = [{ terminal: 't2', pane: 'p-t2' }];
  wakeChangeNative(f, (world) => {
    world.listings.spaces.push(otherSpace);
    world.records[otherAddress] = otherWorld.records[otherAddress];
    world.records.t2 = { ...otherWorld.records.t1, address: 't2' };
  });
  const projects = [['selected', f.root, 7], ['unselected', other.root, 8]].map(([name, path, project]) => ({
    name, path, repository: `${ENROLLED_OWNER}/${name}`, board: { tracker: 'github', owner: ENROLLED_OWNER, project }, coordinated: true,
  }));
  mkdirSync(join(f.launchRoot, '.agents'));
  writeFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText());
  f.git(f.launchRoot, 'add', '--', '.agents');
  f.git(f.launchRoot, 'commit', '-qm', 'enroll both fixture repositories');
  f.providerReply(other.issueRead(card), '{"state":"CLOSED","stateReason":"COMPLETED"}');
  f.providerReply(other.pullRead(card), '[]');
  const otherWitness = join(dirname(dirname(f.coordinates.bytes(card).witness)),
    wakeHash(other.root), basename(other.coordinates.bytes(card).witness));
  mkdirSync(dirname(otherWitness), { mode: 0o700 });
  writeFileSync(otherWitness, other.original.get(card), { mode: 0o600 });
  const retained = other.targets(card);
  const { result, said, trace, writes, after } = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(result.status, 0, said);
  assert.deepEqual(writes, [wakeClose(pane), ['hc', 'rm', address]], said);
  assert.deepEqual(f.targets(card), wakeAbsent);
  assert.deepEqual(other.targets(card), retained);
  assert.equal(wakeBytes(otherWitness), other.original.get(card));
  assert.equal(wakeBytes(f.coordinates.bytes(card).witness), null);
  assert.equal(wakeBytes(f.coordinates.bytes(card).checkpoint), null);
  assert.deepEqual(after.listings.spaces.find(({ folder }) => folder === other.root), otherSpace);
  assert.deepEqual(after.records[otherAddress], otherWorld.records[otherAddress]);
  assert.equal(after.records[address], undefined);
  assert.equal(wakePane(after.listings, address, pane), false);

  const git = trace.flatMap(({ tool, args, cwd, command }, index) => tool === 'git' ? [{
    folder: args[0] === '-C' ? resolve(cwd, args[1]) : cwd, command, index,
  }] : []);
  const selected = git.filter(({ folder }) => folder === f.root);
  assert.ok(git.some(({ index, folder, command }) => index < selected[0]?.index && folder === f.launchRoot &&
    command[0] === 'rev-parse' && (command.includes('--git-common-dir') || command.includes('--show-toplevel'))),
  'the home root is resolved before clone preflight');
  assert.deepEqual(selected.slice(0, 6).map(({ command }) => command), [
    ['config', '--show-origin', '-z', '--get', 'core.hooksPath'],
    ['config', '--show-origin', '-z', '--get-regexp', '^hook\\.'],
    ['config', '--show-origin', '-z', '--get', 'core.fsmonitor'],
    ['rev-parse', '--path-format=absolute', '--git-path', 'hooks'],
    ['rev-parse', '--path-format=absolute', '--git-path', 'modules'],
    ['ls-files', '--stage', '-z'],
  ]);
  assert.ok(selected.slice(6).some(({ command }) => command.includes('remote.origin.url')));
  assert.ok(selected.slice(6).some(({ command }) => command[0] === 'show' &&
    command.some((arg) => arg.endsWith(':.agents/factory-settings.json'))));
  assert.ok(selected.slice(6).some(({ command }) => wakeSameArgs(command.slice(0, 2), ['worktree', 'list'])));
  assert.deepEqual(git.filter(({ folder }) => folder === other.root || folder.startsWith(other.root + sep)), []);
  for (const expected of [f.issueRead(card), f.pullRead(card)]) {
    assert.ok(trace.some(({ tool, args }) => tool === 'gh' && wakeSameArgs(args, expected)), said);
  }
  assert.deepEqual(trace.filter(({ tool, args }) => tool === 'gh' && args.includes(`github.com/${ENROLLED_OWNER}/unselected`)), []);
  assert.deepEqual(trace.filter(({ tool, args }) => tool === 'hc' && args[0] === 'get' && args[1] === otherAddress), []);
  const removed = trace.findLastIndex(({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['rm', address]));
  assertWakeInventories(trace.slice(removed + 1), address, pane, { panePresent: false, record: undefined });
});

// new behaviour: native terminal membership omits Help and does not prove the pane is the last content of the tab.
test('ANTI-REGRESSION: coordinator sweep closes only the exact pane with native help present', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const scenario of ['Help remains', 'sole terminal pane cascades', 'last tab', 'live descendant']) {
    const card = 6;
    const lastTab = scenario === 'last tab';
    const f = wakeSweepFixture(t, { local: [card], lastTab });
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const tab = f.tabOf(card);
    const proof = wakePending(f, card);
    const saved = wakeProofBytes(proof);
    const child = 't68';
    wakeRemoveLocal(f, card);
    wakeChangeNative(f, (world) => {
      world.behavior.close = scenario === 'sole terminal pane cascades' ? 'both' : 'pane';
      if (scenario === 'Help remains') world.help[tab] = { pane: 'p-help', name: 'Help' };
      if (scenario === 'live descendant') {
        world.records[child] = { ...liveRecord({ foregroundPid: 187 }), address: child, name: 'Child',
          parent: address, cwd: f.root, created_ms: 1795089990000 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    const { trace, after, writes, said } = observed;
    const firstEffect = trace.findIndex(({ tool, args }) => tool === 'herdr-app' && args[0] === 'do');
    const originalTab = start.listings.spaces[0].tabs.find(({ id }) => id === tab);
    assert.deepEqual(originalTab.terminals, [{ terminal: address, pane }]);
    assertWakeInventories(firstEffect === -1 ? trace : trace.slice(0, firstEffect), address, pane,
      { panePresent: true, record: f.records[address] });
    if (lastTab || scenario === 'live descendant') {
      wakeHeld(observed, address);
      assert.deepEqual(writes, [], scenario);
      assert.deepEqual(after, start, scenario);
      assert.deepEqual(wakeProofBytes(proof), saved, scenario);
      if (lastTab) assert.deepEqual(start.listings.spaces[0].tabs.map(({ id }) => id), [tab]);
      else {
        assert.equal(wakeAppMembership(start.listings).some(({ terminal }) => terminal === child), false);
        assert.ok(trace.some((entry) => wakeCoreList(entry) && entry.value.hidden_finished === 0 &&
          entry.value.terminals.some(({ address: listed, parent, state }) => listed === child && parent === address && state === 'live')));
      }
      continue;
    }
    const helpRemains = scenario === 'Help remains';
    assert.equal(observed.result.status, 0, said);
    assert.deepEqual(writes, helpRemains ? [wakeClose(pane), ['hc', 'rm', address]] : [wakeClose(pane)], scenario);
    assert.deepEqual(after.listings.spaces[0].tabs.find(({ id }) => id === tab),
      helpRemains ? { ...originalTab, terminals: [] } : undefined);
    assert.deepEqual(after.help, helpRemains ? { [tab]: { pane: 'p-help', name: 'Help' } } : {});
    if (helpRemains) assert.match(said, /(?:tab|content).*retain|retain.*(?:tab|content)/i);
    const lastEffect = trace.findLastIndex(({ tool, args }) => (tool === 'herdr-app' && args[0] === 'do') || (tool === 'hc' && args[0] === 'rm'));
    assertWakeInventories(trace.slice(lastEffect + 1), address, pane, { panePresent: false, record: undefined });
    assert.equal(after.records[address], undefined);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  }
});
