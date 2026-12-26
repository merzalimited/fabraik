// coordinator-sweep.test.mjs: the coordinator wake's sweep of finished jobs and the native retirement of their panes,
// checkouts and generations, run through scripts/coordinator.mjs with command doubles on PATH: the survivor, file monitor
// and tab and record close cases. Fixtures shared with coordinator.test.mjs and the other coordinator sweep test files are
// in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as coordinator from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { OFF_LINUX, pinGit, pinnedRoot, settledProcessOps, fixtureHolders, externalLockProbe, wireFixture,
  DELIVERY_REPO, READY, deliveryWorld, WIRE_COORDINATOR_GET, homeListing, writeHomeList, NO_TERMINALS, WAKE_REPORT,
  WAKE_PARENT, wakeBytes, wakeCoordinatorTab, wakeCoordinatorRecord, wakeIdentity, wakeSweepFixture, wakeChangeNative } from './coordinator-fixtures.mjs';
/** @typedef {import('./coordinator-fixtures.mjs').SettledProcess} SettledProcess */

// new behaviour: a wake sweeps the job its merge finished, then follow-main advances root past the settled surviving job,
// whose delivery still verifies its pin against the advanced root
test('two parallel pinned jobs: each merge\'s sweep then follow-main advances root on the same wake, and the surviving job delivers', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const [first, second, survivor] = [5, 3, 4];
  const f = wakeSweepFixture(t, { local: [first, second, survivor], merges: [first, second], survivor });
  const pin = f.fetched;
  const bin = join(dirname(f.launchRoot), 'bin');
  const native = (tool) => async (args) => {
    const done = spawnSync(join(bin, tool), args, { encoding: 'utf8' });
    return { code: done.status ?? 1, stdout: done.stdout, stderr: done.stderr };
  };
  const herdrApp = native('herdr-app');
  const [holderPid, coordinatorPid, callerPid] = [80, 100, 102];
  const socket = '/tmp/fixture-herdr.sock';
  const hc = async (args) => (args.join(' ') === 'server status --json' ? fixtureHolders(holderPid) : native('hc')(args));
  const git = (args) => execFileSync('git', args, { cwd: f.root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const origin = f.inRoot('remote', 'get-url', 'origin');
  // The second merge's job is started only after the first wake, as its card merges on the second.
  const world = f.readNative();
  const secondRecord = world.records[f.addressOf(second)];
  const [space] = world.listings.spaces;
  const secondTab = space.tabs.find(({ id }) => id === f.tabOf(second));
  delete world.records[f.addressOf(second)];
  space.tabs = space.tabs.filter((tab) => tab !== secondTab);
  f.writeNative(world);
  f.providerReply(f.issueRead(second), JSON.stringify({ state: 'OPEN', stateReason: 'REOPENED' }));
  f.providerReply(f.pullRead(second), '[]');

  // One wake: the card's merge reaches the origin, root fetches, the sweep runs, then follow-main runs over the Linux
  // process table, where the Coordinator and the surviving job are the only terminals.
  const wake = async (card) => {
    f.inRoot('push', '-q', f.bare, `${f.tips.get(card)}:refs/heads/main`);
    f.inRoot('-c', `url.${f.bare}.insteadOf=${origin}`, 'fetch', '-q', '--no-prune', 'origin', 'main');
    const swept = f.effect(['sweep']);
    const localOid = f.inRoot('rev-parse', 'refs/heads/main');
    const fetchedOid = f.inRoot('rev-parse', 'refs/remotes/origin/main');
    const { records } = f.readNative();
    const job = records[f.addressOf(survivor)];
    // The merged job keeps its process at the root until its sweep retires its record, so a follow-main run ahead of the
    // sweep finds it live and unsettled.
    const merged = records[f.addressOf(card)];
    /** @type {SettledProcess[]} */
    const rows = [
      { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
      { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
        session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00', address: WAKE_PARENT },
      { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
      { pid: job.pid, parent: holderPid, group: job.pid, fg: job.pid, tty: 'pts/7', session: job.pid, device: 34823, tick: 200,
        time: '10:00:00', address: job.address, cwd: f.checkout(survivor), exe: '/usr/local/bin/claude', workflow: pinnedRoot(f.root, pin) },
      ...(merged ? [{ pid: merged.pid, parent: holderPid, group: merged.pid, fg: merged.pid, tty: 'pts/6', session: merged.pid, device: 34822,
        tick: 200, time: '10:00:00', address: merged.address, cwd: f.root, exe: '/usr/local/bin/claude', workflow: pinnedRoot(f.root, pin) }] : []),
    ];
    const lines = [];
    const code = await Reflect.get(coordinator, 'followMain')({
      root: f.root, herdrApp, hc, parent: WAKE_PARENT, capLock: (work) => work(), git, print: (line) => lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps: settledProcessOps({ rows, socket, callerPid }),
    });
    const tip = f.inRoot('rev-parse', 'refs/heads/main');
    return {
      observed: { mergedJobRetired: !(f.addressOf(card) in f.readNative().records), followMain: code,
        root: tip === f.tips.get(card) ? 'merge tip' : tip === pin ? 'base' : tip },
      report: `wake #${card}: sweep ${swept.result.status}: ${swept.said.trim()}\nfollow-main: ${lines.join(' | ')}`,
    };
  };

  const firstWake = await wake(first);
  const restored = f.readNative();
  restored.records[f.addressOf(second)] = secondRecord;
  restored.listings.spaces[0].tabs.push(secondTab);
  f.writeNative(restored);
  f.providerReply(f.issueRead(second), JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
  f.providerReply(f.pullRead(second), JSON.stringify(f.pulls.get(second)));
  const secondWake = await wake(second);

  // The surviving job's readiness route runs from its worktree with its pinned launch mark against this root.
  const delivery = deliveryWorld(t);
  const job = delivery.job(survivor);
  const worktree = f.checkout(survivor);
  Object.assign(job.terminal, { cwd: f.root, foreground: { name: 'claude', cwd: worktree } });
  job.terminal.labels['fabraik.workflow'] = pin;
  const operation = job.go(READY, { root: f.root, cwd: worktree,
    gitExec: (args) => execFileSync('git', args, { cwd: worktree, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }),
    env: { HC_TERMINAL_ID: job.address, FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pinnedRoot(f.root, pin) } });
  await delivery.observed(() => operation.done || delivery.sleeping(job));
  if (!operation.done) delivery.tick(1_000);
  const readiness = { status: await operation.result, reason: job.output.at(-1) };

  assert.deepStrictEqual({ firstWake: firstWake.observed, secondWake: secondWake.observed, readiness }, {
    firstWake: { mergedJobRetired: true, followMain: 0, root: 'merge tip' },
    secondWake: { mergedJobRetired: true, followMain: 0, root: 'merge tip' },
    readiness: { status: 75, reason: 'Waiting for delivery readiness.' },
  }, [firstWake.report, secondWake.report, ...job.output].join('\n'));
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep --project refuses an enrolled clone with a file monitor before inventory or retirement', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => {
    const [homeSpace, enrolledSpace] = homeListing(name, root).spaces;
    return { spaces: [{ ...homeSpace, tabs: [wakeCoordinatorTab('tbc')] },
      { ...enrolledSpace, tabs: enrolledSpace.tabs.map((tab) => ({ ...tab, terminals: [] })) }] };
  };
  const { root, calls, run, fake } = wireFixture(t, { listing, projects: ['enrolled'], useRealGit: true, recordGitCwd: true });
  const caller = wakeCoordinatorRecord(root);
  const { address, name, cwd, parent, state: terminalState, created_ms } = caller;
  const terminal = { address, name, cwd, parent, state: terminalState, created_ms };
  fake('hc', `
if (args[0] === 'ls' && args.includes('--json')) process.stdout.write(${JSON.stringify(JSON.stringify({
    hidden_finished: 0, machines: [], terminals: [terminal],
  }))});
if (args.join(':') === ${JSON.stringify(`get:${WAKE_PARENT}:--json`)}) process.stdout.write(${JSON.stringify(JSON.stringify(caller))});
`);
  writeHomeList(root);
  const scratch = dirname(root);
  const enrolled = join(scratch, 'enrolled');
  pinGit(enrolled, 'config', 'core.fsmonitor', join(scratch, 'file-monitor'));
  const home = join(scratch, 'home');
  const codexHome = join(scratch, 'codex');
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  for (const path of [home, codexHome, state, temporary]) mkdirSync(path);

  const swept = run(['sweep', '--project', 'enrolled'], { HC_TERMINAL_ID: WAKE_PARENT, HOME: home, CODEX_HOME: codexHome,
    XDG_STATE_HOME: state, TMPDIR: temporary, TMP: temporary, TEMP: temporary, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1' });
  const trace = calls();
  const said = swept.stdout + swept.stderr;
  assert.equal(swept.status, 4, `${said.trim()}\nTool calls: ${JSON.stringify(trace)}`);
  assert.ok(said.split('\n').some((line) => line.includes(` ${enrolled}:`) && line.includes('git config --get core.fsmonitor is set')), said);
  const cloneGit = trace.filter(({ tool, args, cwd }) => tool === 'git' && args.reduce((folder, arg, index) =>
    arg === '-C' && args[index + 1] ? resolve(folder, args[index + 1]) : folder, cwd) === enrolled);
  assert.deepEqual(cloneGit.map(({ args }) => args[0] === '-C' ? args.slice(2) : args), [
    ['config', '--show-origin', '-z', '--get', 'core.hooksPath'],
    ['config', '--show-origin', '-z', '--get-regexp', '^hook\\.'],
    ['config', '--show-origin', '-z', '--get', 'core.fsmonitor'],
  ]);
  assert.deepEqual(trace.filter(({ tool }) => tool === 'gh'), [], 'no GitHub reads');
  assert.deepEqual(trace.filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) ||
    (tool === 'herdr-app' && args[0] !== 'ls')), [], 'no Herdr retirement writes');
});

// new behaviour
test("ANTI-REGRESSION: coordinator sweep: a wake closes the tab and record of a swept job only, keeps an open card's stopped record, and a failed tab close keeps the record and exits 4", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  await t.test('the wake CLI and scoped CLI expose the sweep operation', (t) => {
    const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS },
      privateCommands: true });
    writeHomeList(root);
    const scratch = dirname(root);
    const temporary = join(scratch, 'tmp');
    for (const path of [temporary, join(scratch, 'state'), join(scratch, 'codex')]) mkdirSync(path, { mode: 0o700 });
    const accepted = (args) => {
      const ran = run(args, { HC_TERMINAL_ID: 't0', XDG_STATE_HOME: join(scratch, 'state'), CODEX_HOME: join(scratch, 'codex'),
        TMPDIR: temporary, TMP: temporary, TEMP: temporary });
      assert.ifError(ran.error);
      return ran.status !== 2 && !ran.stderr.includes('usage:') ? 'accepted' : `exit ${ran.status}: ${ran.stderr.trim()}`;
    };
    assert.deepEqual({ exported: typeof Reflect.get(coordinator, 'sweepCoordinator'), sweep: accepted(['sweep']),
      project: accepted(['sweep', '--project', 'enrolled']) }, { exported: 'function', sweep: 'accepted', project: 'accepted' });
  });

  const summary = (jobs, counts, end = complete) => [`cleanup sweep: ${jobs} job(s): ${counts}; 0 outer folder(s)`, end];
  const complete = 'cleanup sweep: complete, 0 finished jobs left';
  const cleanupLines = (said) => said.split('\n').filter((line) => /^(sweep #|cleanup sweep:)/.test(line));
  const holds = (said) => said.split('\n').filter((line) => line.startsWith('sweep record '));
  const paneClose = (card) => ['herdr-app', 'do', 'pane.close', JSON.stringify({ pane: `p-t${card}` })];
  const kill = ['hc', 'kill', 't5'];
  const rm = ['hc', 'rm', 't5'];
  const absent = { checkout: false, admin: false, registered: false, branch: '' };
  const squashLine = (f) => `sweep #5 merged-pr: removed: ${f.checkout(5)}: merged pull request https://github.com/example/one/pull/40`;
  const sameArgs = (args, expected) => JSON.stringify(args) === JSON.stringify(expected);
  const commandIs = (...expected) => ({ tool, args }) => sameArgs([tool, ...args], expected);
  const appList = commandIs('herdr-app', 'ls');
  const coreList = commandIs('hc', 'ls', '--all', '--json');
  const paneVisible = ({ value }, card) => value.spaces.some(({ tabs }) => tabs.some(({ terminals }) =>
    terminals.some(({ terminal, pane }) => terminal === `t${card}` && pane === `p-t${card}`)));
  const listed = ({ value }, card) => value.terminals.find(({ address }) => address === `t${card}`);
  const surviving = (f, after, card) => {
    assert.deepEqual(after.records[`t${card}`], f.records[`t${card}`]);
    assert.ok(paneVisible({ value: after.listings }, card));
  };
  const checkpointFor5 = (f, before) => {
    assert.equal(before.witness, f.original.get(5));
    const original = JSON.parse(before.witness);
    assert.ok(before.checkpoint, 'the first effect can read the durable pending proof');
    const pending = JSON.parse(before.checkpoint);
    assert.deepEqual({ version: pending.version, root: pending.root, origin: pending.origin, card: pending.card,
      generation: pending.generation, placement: pending.placement, commits: pending.commits,
      worktree: pending.targets.worktree, gitAdmin: pending.targets.gitAdmin }, {
      version: 1, root: wakeIdentity(f.root), origin: DELIVERY_REPO, card: 5, generation: f.coordinates.generation(5),
      placement: { space: 'spproject1', tab: 'tbjob5', pane: 'p-t5' },
      commits: { head: f.heads.get(5), tip: f.heads.get(5), temporary: [] }, worktree: original.worktree, gitAdmin: original.gitAdmin,
    });
    const [pr] = f.pulls.get(5);
    assert.deepEqual(pending.selector, { cls: 'merged-pr', url: pr.url, number: 40, headRefName: 'job/5',
      headRefOid: f.heads.get(5), baseRefName: 'main', mergeCommit: pr.mergeCommit.oid, mergedAt: pr.mergedAt });
    assert.equal(before.lock, 'busy');
  };
  const removed5 = (f, { trace, after, said }, cascade) => {
    const at = (command, first = 0) => trace.findIndex((entry, index) => index >= first && command(entry));
    const killAt = at(commandIs(...kill));
    const localAt = at(({ tool, command }) => tool === 'git' && command[0] === 'worktree' && command[1] === 'remove' && command.at(-1) === f.checkout(5));
    const closeAt = at(commandIs(...paneClose(5)));
    const rmAt = at(commandIs(...rm));
    assert.ok(killAt >= 0 && killAt < localAt && localAt < closeAt, said);
    const get5 = commandIs('hc', 'get', 't5', '--json');
    const sameFinished = (entry) => get5(entry) && entry.value?.state === 'finished'
      && entry.value.created_ms === f.records.t5.created_ms && entry.value.parent === WAKE_PARENT && entry.value.cwd === f.root;
    assert.ok(trace.slice(killAt + 1, localAt).some(sameFinished), 'the same generation reads back finished before local cleanup');
    const report = commandIs('hc', 'read', 't5', '--lines', '40');
    assert.equal(trace.filter(report).length, 1);
    assert.ok(at(report) < killAt);
    assert.equal(said.split('\n').filter((line) => line.includes(WAKE_REPORT)).length, 1);
    for (const args of [f.issueRead(5), f.pullRead(5)]) {
      assert.ok(trace.slice(0, killAt).some(commandIs('gh', ...args)), `fresh provider proof before stop: ${args.join(' ')}`);
      assert.ok(trace.slice(localAt + 1, closeAt).some(commandIs('gh', ...args)), `fresh provider proof before retirement: ${args.join(' ')}`);
    }
    assert.ok(trace.slice(0, killAt).some(({ tool, command }) =>
      tool === 'git' && sameArgs(command, ['merge-base', '--is-ancestor', f.pulls.get(5)[0].mergeCommit.oid, f.fetched])));
    checkpointFor5(f, trace[killAt].before);
    assert.equal(trace[killAt].before.checkout, true);
    assert.equal(trace[killAt].before.admin, true);
    assert.deepEqual(trace[localAt].before, trace[killAt].before, 'the stopped job still has the original local proof and lock at first removal');
    const preClose = trace.slice(localAt + 1, closeAt);
    assert.ok(preClose.some((entry) => appList(entry) && paneVisible(entry, 5) && entry.before.checkout === false));
    assert.ok(preClose.some((entry) => coreList(entry) && listed(entry, 5)?.state === 'finished' && entry.before.admin === false));
    assert.deepEqual(trace[closeAt].before, { ...trace[killAt].before, checkout: false, admin: false });
    if (cascade) {
      assert.equal(rmAt, -1, 'the app removed both the pane and the terminal record');
    } else {
      assert.ok(closeAt < rmAt);
      const between = trace.slice(closeAt + 1, rmAt);
      assert.ok(between.some((entry) => appList(entry) && !paneVisible(entry, 5)));
      assert.ok(between.some((entry) => coreList(entry) && listed(entry, 5)?.created_ms === f.records.t5.created_ms));
      assert.ok(between.some(sameFinished), 'the remaining exact record is read before removal');
      assert.equal(trace[rmAt].before.checkpoint, trace[killAt].before.checkpoint);
    }
    const readbackStart = Math.max(closeAt, rmAt) + 1;
    const nextRemoval = at(({ tool, command }) => tool === 'git' && command[0] === 'worktree'
      && command[1] === 'remove' && command.at(-1) !== f.checkout(5), readbackStart);
    const readbacks = trace.slice(readbackStart, nextRemoval < 0 ? undefined : nextRemoval);
    for (const inventory of [
      readbacks.findLast((entry) => appList(entry) && !paneVisible(entry, 5)),
      readbacks.findLast((entry) => coreList(entry) && !listed(entry, 5) && entry.value.hidden_finished === 0),
    ]) {
      assert.ok(inventory, 'complete final inventory is absent');
      assert.deepEqual(inventory.before, trace[closeAt].before, 'final readback runs before clearance and under the same lock');
    }
    assert.deepEqual(f.targets(5), absent);
    assert.equal(after.records.t5, undefined);
    assert.equal(paneVisible({ value: after.listings }, 5), false);
    const { witness, checkpoint } = f.coordinates.bytes(5);
    assert.equal(wakeBytes(witness), null);
    assert.equal(wakeBytes(checkpoint), null);
    assert.equal(externalLockProbe(f.coordinates.lock), 'free');
  };

  await t.test('a real squash delivery stops, removes and retires only its exact generation', (t) => {
    const f = wakeSweepFixture(t, { local: [5, 6, 7], visible: [5, 6, 7, 8] });
    const observed = f.effect();
    const { result, said, writes, after, trace } = observed;
    assert.equal(result.status, 4, said);
    assert.deepEqual(writes, [kill, paneClose(5), rm, paneClose(6)], said);
    removed5(f, observed, false);
    assert.deepEqual(cleanupLines(said), [squashLine(f),
      `sweep #6 nothing-own: removed: ${f.checkout(6)}: no commits of its own outside fetched main`,
      `sweep #7 open: untouched: ${f.checkout(7)}: its card is open`,
      ...summary(3, '1 open, 1 merged-pr, 0 direct, 1 nothing-own, 0 unmerged, 0 unknown',
        'cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): t6')]);
    assert.equal(holds(said).length, 1, said);
    assert.match(holds(said)[0], /^sweep record t6: held: \S/);
    assert.deepEqual(f.targets(6), absent);
    assert.deepEqual(f.targets(7), f.before.get(7));
    for (const card of [6, 7, 8]) surviving(f, after, card);
    assert.equal(after.records.t7.labels['fabraik.stopped'], 'limit');
    const rejected = trace.findIndex(commandIs(...paneClose(6)));
    assert.ok(trace.slice(rejected + 1).some((entry) => appList(entry) && paneVisible(entry, 6)));
    assert.ok(trace.slice(rejected + 1).some((entry) => coreList(entry) && listed(entry, 6)?.state === 'finished'));
    const proof6 = f.coordinates.bytes(6);
    assert.equal(wakeBytes(proof6.witness), f.original.get(6));
    assert.ok(wakeBytes(proof6.checkpoint));
  });

  await t.test('a restored interactive shell retires and the app cascade needs no record removal', (t) => {
    const f = wakeSweepFixture(t, { visible: [5, 8], foreground: 'shell', cascade: true });
    const observed = f.effect();
    const { result, said, writes, after } = observed;
    assert.equal(result.status, 0, said);
    assert.deepEqual(writes, [kill, paneClose(5)]);
    removed5(f, observed, true);
    assert.deepEqual(cleanupLines(said), [squashLine(f), ...summary(1, '0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown')]);
    assert.deepEqual(holds(said), []);
    surviving(f, after, 8);
  });

  for (const [stop, reason] of [['error', 'failed stop'], ['still-live', 'stop acknowledgement without effect'], ['replacement', 'replacement at the same address']]) {
    await t.test(reason, (t) => {
      const f = wakeSweepFixture(t, { stop });
      const { result, said, writes, trace, after } = f.effect();
      assert.deepEqual(f.targets(5), f.before.get(5));
      assert.ok(paneVisible({ value: after.listings }, 5));
      assert.equal(trace.some(({ tool, before }) => tool === 'git' && before), false);
      assert.equal(result.status, 4, said);
      assert.equal(after.records.t5.created_ms, f.records.t5.created_ms + Number(stop === 'replacement'));
      assert.equal(after.records.t5.state, stop === 'replacement' ? 'finished' : 'live');
      assert.deepEqual(writes, [kill]);
      assert.ok(holds(said).some((line) => /^sweep record t5: held: \S/.test(line)), said);
      const first = trace.find(commandIs(...kill)).before;
      checkpointFor5(f, first);
      const { checkpoint, witness } = f.coordinates.bytes(5);
      assert.equal(wakeBytes(checkpoint), first.checkpoint);
      assert.equal(wakeBytes(witness), f.original.get(5));
      assert.equal(externalLockProbe(f.coordinates.lock), 'free');
    });
  }

  for (const foreground of ['active', 'unsafe-shell']) {
    await t.test(`the ${foreground} foreground keeps its checkout and pane`, (t) => {
      const f = wakeSweepFixture(t, { foreground });
      const { result, said, writes, after } = f.effect();
      assert.deepEqual(writes, []);
      assert.deepEqual(f.targets(5), f.before.get(5));
      surviving(f, after, 5);
      assert.equal(wakeBytes(f.coordinates.bytes(5).witness), f.original.get(5));
      assert.equal(result.status, 4, said);
      assert.ok(holds(said).some((line) => /^sweep record t5: held: \S/.test(line)), said);
    });
  }

  await t.test('a direct closure keeps the last tab and native record', (t) => {
    const f = wakeSweepFixture(t, { local: [9] });
    const { result, said, writes, after } = f.effect();
    assert.equal(result.status, 4, said);
    assert.deepEqual(writes, []);
    assert.deepEqual(f.targets(9), absent);
    surviving(f, after, 9);
    assert.deepEqual(cleanupLines(said), [`sweep #9 direct: removed: ${f.checkout(9)}: commit ${f.heads.get(9)} in fetched main`,
      ...summary(1, '0 open, 0 merged-pr, 1 direct, 0 nothing-own, 0 unmerged, 0 unknown',
        'cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): t9')]);
    assert.equal(holds(said).length, 1, said);
    assert.equal(holds(said)[0], 'sweep record t9: held: closing the saved pane could close the last tab in its space; clears when another tab is open in that space'); // new behaviour
    const { checkpoint, witness } = f.coordinates.bytes(9);
    assert.ok(wakeBytes(checkpoint));
    assert.equal(wakeBytes(witness), f.original.get(9));
  });

  await t.test('a locally retained checkout keeps its pane and record', (t) => {
    const f = wakeSweepFixture(t, { local: [8] });
    const { result, said, writes, after } = f.effect();
    assert.deepEqual(writes, []);
    assert.deepEqual(f.targets(8), f.before.get(8));
    surviving(f, after, 8);
    assert.equal(wakeBytes(f.coordinates.bytes(8).witness), f.original.get(8));
    assert.equal(result.status, 4, said);
    assert.deepEqual(cleanupLines(said), [`sweep #8 merged-pr: held: ${f.checkout(8)}: 1 target(s) retained`,
      ...summary(1, '0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown', 'cleanup sweep: incomplete, 1 finished job(s) left; native cleanup held for 1 job(s): t8')]);
    assert.equal(holds(said).length, 1, said);
    assert.equal(holds(said)[0], 'sweep record t8: held: local cleanup retained the original targets; clears when a sweep removes every target its sweep #8 lines retain'); // new behaviour
  });

  await t.test('two held native records are both named in the summary', (t) => {
    const f = wakeSweepFixture(t, { local: [5, 6, 7], visible: [5, 6, 7, 8], foreground: 'active' });
    const { result, said } = f.effect();
    assert.equal(result.status, 4, said);
    const held = holds(said);
    assert.equal(held.length, 2, said);
    assert.match(held[0], /^sweep record t5: held: \S/);
    assert.match(held[1], /^sweep record t6: held: \S/);
    assert.equal(cleanupLines(said).at(-1), 'cleanup sweep: incomplete, 1 finished job(s) left; native cleanup held for 2 job(s): t5, t6');
  });
});

// existing behaviour: card #513 pins that the sweep refuses beside a second Coordinator Herdr cannot read. Oracle: the job
// base's sweep, which refuses on this record. Recurring cost: one fixture and one sweep subprocess.
test('513 ANTI-REGRESSION: coordinator sweep refuses and changes nothing while a second Coordinator is live with no foreground', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t);
  wakeChangeNative(f, ({ listings, records }) => {
    const space = listings.spaces.find(({ tabs }) => tabs.some(({ terminals }) => terminals.some(({ terminal }) => terminal === WAKE_PARENT)));
    space.tabs.push({ id: 'tb2', name: 'Coordinator', terminals: [{ terminal: 't98', pane: 'p-t98' }] });
    records.t98 = { ...records[WAKE_PARENT], address: 't98', created_ms: records[WAKE_PARENT].created_ms + 1, foreground: null };
  });
  const { result, said, writes, after } = f.effect();
  assert.notEqual(result.status, 0, said);
  assert.match(said, /^sweep #5 unknown: held: .*\bt98\b/m);
  assert.deepEqual(writes, []);
  assert.deepEqual(f.targets(5), f.before.get(5));
  assert.deepEqual(after.records.t5, f.records.t5);
});
