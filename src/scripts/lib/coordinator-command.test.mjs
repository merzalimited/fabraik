// coordinator-command.test.mjs: the coordinator command's bind readback, its worker check's and worker preparation's arguments, its chooser and its wake after a board move.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { wakeCoordinator as wakeAfterMove } from './board-move.mjs';
import * as commands from './coordinator.mjs';
import { followMain, withDeliveryReceiptForUpdate } from './coordinator.mjs';
import { observeCodexBinding } from './herdr-binding.mjs';
import { lockLeadFile } from './cap-lock.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { COMMAND, OFF_LINUX, OID, settingsText, space, withCoordinator, SESSION, RUN_AT, KEPT_SESSION, pinGit, LANE_CONTRACT, liveRecord,
  WAKE_PARENT, wakeSweepFixture, wakeAbsent, reconciliationFile, wireFixture, writeCoordinatedList, projectFolder, ENROLLED_OWNER, DELIVERY_REPO, DELIVERY_ID, DELIVERY_ORIGIN, DELIVERY_LOCK_LEAF, deliveryWorld, WIRE_COORDINATOR_GET, NO_TERMINALS,
  NO_EXTENSIONLESS_FAKES, prompt, argvFor, flagsOf, issue, jobFixture, addKept, workflowRepository, advanceMain, retainedArgv, workflowLabels,
  addRetained, ROOT_ADVANCED, assertRootFollowReport, listed, newTabs, replacementRecord, forwardWatcherRecord } from './coordinator-fixtures.mjs';

function bindReadbackFixture(t, { address = 't10', parent = 't9', live = {}, labels = {}, record = {}, file = 'regular' } = {}) {
  const hc = {};
  const created = 1795090122648;
  const { root, calls, run } = wireFixture(t, { hc, listing: (_name, root) => {
    hc[`get:${address}:--json`] = JSON.stringify({ address, state: 'live', cwd: root, created_ms: created, parent, ...live,
      labels: { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '5', 'fabraik.runstart': RUN_AT, ...labels } });
    return { spaces: [] };
  } });
  const state = join(dirname(root), 'state');
  const lead = join(state, 'fabraik-lead');
  const delivery = join(lead, 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  const hash = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  const bind = join(delivery, `bind-${hash}.json`);
  const content = JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT, terminalAddress: address,
    terminalCreatedMs: created, parentAddress: parent, threadId: SESSION, ...record });
  if (file === 'symlink' || file === 'hard link') {
    const original = join(delivery, 'original.json');
    writeFileSync(original, content, { mode: 0o600 });
    if (file === 'symlink') symlinkSync(original, bind);
    else linkSync(original, bind);
  } else if (file !== 'absent') {
    writeFileSync(bind, file === 'corrupt' ? '{' : content, { mode: 0o600 });
  }
  const snapshot = () => [state, lead, delivery, ...readdirSync(delivery).sort().map((name) => join(delivery, name))].map((path) => {
    const stat = lstatSync(path);
    const { mode, dev, ino, nlink } = stat;
    const contents = stat.isDirectory() ? readdirSync(path).sort() : stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path);
    return { path, mode, dev, ino, nlink, contents };
  });
  return { calls, snapshot, run: (env = {}, args = []) => run(['bind-job', ...args],
    { XDG_STATE_HOME: state, HC_TERMINAL_ID: address, CODEX_THREAD_ID: SESSION, ...env }) };
}

test('929 reads only its own host-confirmed Herdr bind', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const fixture = bindReadbackFixture(t, { address: 't14g', parent: 't9y' });
  const original = fixture.snapshot();
  const result = fixture.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stdout, `Bound Codex Herdr job #5 at t14g to thread ${SESSION}.\n`);
  assert.equal(result.stderr, '');
  assert.deepEqual(fixture.calls(), [
    { tool: 'git', args: ['rev-parse', '--local-env-vars'] },
    { tool: 'git', args: ['rev-parse', '--path-format=absolute', '--git-common-dir'] },
    { tool: 'hc', args: ['get', 't14g', '--json'] },
  ]);
  assert.deepEqual(fixture.snapshot(), original, 'the existing bind is read without replacing or changing it');
});

test('929 refuses malformed or unavailable Herdr bind read-back', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    { name: 'extra arguments', args: ['extra'], cause: /^usage: node scripts\/coordinator\.mjs / },
    { name: 'absent record', file: 'absent', cause: /absent|missing|not found|does not exist|ENOENT/i },
    { name: 'symbolic link', file: 'symlink', cause: /symbolic link|symlink/i },
    { name: 'hard link', file: 'hard link', cause: /hard.link|link count|single.link/i },
    { name: 'corrupt record', file: 'corrupt', cause: /corrupt|JSON|pars(?:e|ing)/i },
    { name: 'wrong address', record: { terminalAddress: 't11' }, cause: /address/i },
    { name: 'wrong thread', record: { threadId: KEPT_SESSION }, cause: /thread/i },
    { name: 'wrong root', record: { root: realpathSync(tmpdir()) }, cause: /root/i },
    { name: 'reused terminal address', live: { created_ms: 1795090122649 }, cause: /creation|generation|created/i },
    { name: 'live card mismatch', labels: { 'fabraik.card': '6' }, cause: /\bcard\b/i },
    { name: 'live run mismatch', labels: { 'fabraik.runstart': '2026-11-19T13:00:00Z' }, cause: /\brun(?:start)?\b/i },
    { name: 'live parent mismatch', live: { parent: 't1' }, cause: /\bparent\b/i },
    { name: 'missing terminal context', env: { HC_TERMINAL_ID: undefined }, cause: /HC_TERMINAL_ID|terminal/i },
    { name: 'machine-qualified terminal', env: { HC_TERMINAL_ID: 'remote/t14g' }, cause: /local terminal/i },
    { name: 'malformed terminal', env: { HC_TERMINAL_ID: 't14a' }, cause: /local terminal/i },
    { name: 'missing thread context', env: { CODEX_THREAD_ID: undefined }, cause: /CODEX_THREAD_ID|thread/i },
  ];

  const outcomes = cases.map(({ name, args, env, cause, ...recordOptions }) => {
    const fixture = bindReadbackFixture(t, recordOptions);
    const original = fixture.snapshot();
    const result = fixture.run(env, args);
    assert.deepEqual(fixture.snapshot(), original, `${name} leaves the bind and its directory intact`);
    const calls = fixture.calls();
    assert.deepEqual(calls.filter(({ tool, args }) => tool === 'gh' || tool === 'herdr-app' ||
      (tool === 'hc' && !['ls', 'get'].includes(args[0]))), [], `${name} makes no provider call or Herdr mutation`);
    if (args) assert.deepEqual(calls, [], 'argument refusal precedes external work');
    return { name, args, cause, result };
  });
  for (const { name, args, cause, result } of outcomes) {
    const output = result.stdout + result.stderr;
    if (args) {
      assert.equal(result.status, 2, output);
      assert.match(result.stderr, cause);
      assert.equal(result.stdout, '');
    } else {
      assert.equal(result.status, 1, `${name}: ${output}`);
      assert.match(output, /bind/i, name);
      assert.match(output, cause, name);
    }
  }
});

// existing behaviour: the observer start uses to confirm a Codex replacement reads the binding bind-job records, and gives up with null at once or after its wait budget. Oracle: scripts/coordinator.mjs at the job base, whose observer this is.
test('89 the Codex binding observer returns a recorded binding, and with no binding returns null at once or once its wait is spent', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-observe-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const address = 't10';
  const state = join(root, 'state');
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const clock = () => {
    let at = 0;
    const pauses = [];
    return { pauses, elapsed: () => at, now: () => at, delay: async (ms) => { pauses.push(ms); at += ms; } };
  };

  const immediate = clock();
  assert.equal(await observeCodexBinding({ root, address, wait: false, env, ...immediate }), null);
  assert.deepEqual(immediate.pauses, [], 'asked not to wait, it never pauses');

  const spent = clock();
  assert.equal(await observeCodexBinding({ root, address, wait: true, env, ...spent }), null);
  assert.equal(spent.elapsed(), 120_000, 'it gives up only once its 2-minute budget is spent');
  assert.ok(spent.pauses.length > 0 && spent.pauses.every((ms) => ms <= 100), spent.pauses.join(','));

  const key = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  writeFileSync(join(delivery, `bind-${key}.json`), JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT,
    terminalAddress: address, terminalCreatedMs: 1795090122648, parentAddress: 't9', threadId: SESSION }), { mode: 0o600 });
  const found = clock();
  const binding = await observeCodexBinding({ root, address, wait: true, env, ...found });
  assert.ok(binding, 'the recorded binding is returned');
  assert.equal(binding.terminalAddress, address);
  assert.deepEqual(found.pauses, [], 'a binding already on disk is returned without a pause');
});

// new behaviour: start confirms a resumed Codex replacement whose model writes its binding after the 5 seconds the job base waited; live run 3's replacement wrote it about 6 seconds after launch. Oracle: the owner-approved 2-minute wait on card 89.
test('ANTI-REGRESSION: 89 a resumed Codex replacement whose binding bind-job records 6 seconds in is confirmed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-observe-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const address = 't10';
  const state = join(root, 'state');
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const key = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  let at = 0;
  let written = false;
  const now = () => at;
  const delay = async (ms) => {
    at += ms;
    if (at >= 6_000 && !written) {
      written = true;
      writeFileSync(join(delivery, `bind-${key}.json`), JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT,
        terminalAddress: address, terminalCreatedMs: 1795090122648, parentAddress: 't9', threadId: SESSION }), { mode: 0o600 });
    }
  };

  const binding = await observeCodexBinding({ root, address, wait: true, env, now, delay });
  assert.ok(binding, 'a binding recorded 6 seconds in is confirmed');
  assert.equal(binding.terminalAddress, address);
  assert.ok(at >= 6_000 && at < 6_100, `the wait ends as the binding appears, at ${at}`);
});

test('coordinator command refuses unknown arguments with exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const unknown = [[], ['open', '--login'], ['open', '--login', 'bad/name'], ['open', '--login', 'owner', '--extra', 'x'], ['frobnicate', '--login', 'owner'], ['host', '--space', 'sp1'],
    ['cards'], ['cards', '--login', 'owner', '--extra', 'x'], ['start', '--login', 'owner'], ['start', '0', '--login', 'owner'], ['start', 'five', '--login', 'owner'],
    ['start', '5', '6', '--login', 'owner'], ['start', '5', '--login', 'owner', '--extra', 'x'], ['start', '5'], ['wake', 'now'], ['wake', '--login', 'owner'],
    ['unfinished'], ['unfinished', '--login'], ['unfinished', '--login', 'bad/name'], ['unfinished', '--login', 'owner', '--extra', 'x'], ['unfinished', '5', '--login', 'owner'],
    // card #414, slice 6 repair, T4 (existing behaviour): the form with no login takes only a known runtime.
    ['open', '--runtime', 'gemini']];
  for (const args of unknown) {
    const refused = run(args);
    assert.equal(refused.status, 2, args.join(' '));
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs /);
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused command reaches neither git, herdr-app nor hc');
});

// new behaviour: card #608. Oracle: the plan's literal exit codes. The first run proves the arguments are recognised, so the refusal is of the
// missing --home. It runs outside the Home, so it stops before any worker call. The other malformed shapes are tested in process.
test('check-worker recognises its arguments and refuses malformed ones before any call', (t) => {
  const { root, calls, run } = wireFixture(t, { listing: () => ({ spaces: [] }) });
  const recognised = run(['check-worker', '--project', 'enrolled', '--machine', 'worker', '--home', '/srv/home'], {}, dirname(root));
  assert.equal(recognised.status, 1, recognised.stdout + recognised.stderr);
  const { cause, ...verdict } = JSON.parse(recognised.stdout);
  assert.deepEqual(verdict, { machine: 'worker', project: 'enrolled', runtime: 'claude', ready: false, check: 'home' });
  assert.ok(typeof cause === 'string' && cause !== '', recognised.stdout);
  const before = calls();
  assert.deepEqual(before.filter(({ tool }) => tool !== 'git'), []);
  const refused = run(['check-worker', '--project', 'enrolled', '--machine', 'worker']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\bcheck-worker --project\b/);
  assert.equal(refused.stdout, '');
  assert.deepEqual(calls(), before, 'a refused command reaches neither git, gh, herdr-app nor hc');
});

// new behaviour: card #676. Oracle: the plan's exit codes and refusal code. The first run proves the arguments are recognised, and stops at the
// lead file this account does not have, so the later shape is refused for the one thing it changes. The other malformed shapes are tested
// in process.
test('676 prepare-worker recognises its arguments and refuses malformed ones before any call', (t) => {
  const { calls, run } = wireFixture(t, { listing: () => ({ spaces: [] }) });
  const recognised = run(['prepare-worker', '--project', 'enrolled', '676']);
  assert.equal(recognised.status, 1, recognised.stdout + recognised.stderr);
  assert.equal(recognised.stdout, '{"machine":null,"project":"enrolled","runtime":"claude","card":676,"ready":false,"code":"lead"}\n');
  const before = calls();
  assert.deepEqual(before.filter(({ tool }) => tool !== 'git'), []);
  const refused = run(['prepare-worker', '--project', 'enrolled', '0']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\bprepare-worker --project\b/);
  assert.equal(refused.stdout, '');
  assert.deepEqual(calls(), before, 'a refused command reaches neither git, gh, herdr-app nor hc');
});

// new behaviour: the launch command refuses a malformed model, an unknown effort and a missing login before any call
test('coordinator launch refuses a malformed model, an unknown effort or a missing login with its usage and exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  for (const args of [['launch', '--runtime', 'claude', '--login', 'owner', '--model', 'a b', '--effort', 'medium'],
    ['launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'huge'],
    ['launch', '--runtime', 'claude', '--model', 'opus', '--effort', 'medium']]) {
    const refused = run(args);
    assert.equal(refused.status, 2, args.join(' '));
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\blaunch --runtime\b/, args.join(' '));
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused launch reaches neither git, herdr-app nor hc');
});

test('coordinator launch refuses a login that is not a GitHub login with its usage and exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  for (const login of ['bad login', 'bad/name', 'owner-']) {
    const refused = run(['launch', '--runtime', 'codex', '--login', login]);
    assert.equal(refused.status, 2, login);
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\blaunch --runtime\b/, login);
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused launch reaches neither git, herdr-app nor hc');
});

test('coordinator command lists unfinished jobs through the tools on PATH', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5's branch is underway, card 7's asks the owner, and card 9's draft is newest claimed by this machine.
  const { calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }),
    hc: { ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }) },
    repository: { branches: [5, 7], worktrees: [] },
    tracker: { nodes: [issue(5, { status: 'In progress' }), issue(7, { status: 'In progress' }), issue(9, { status: 'In review' })],
      comments: { 7: ['Needs owner: Pick the panel colours.'], 9: [`Claim: ${hostname()}, Claude Code, 2026-11-18T09:00Z`] },
      drafts: [{ number: 40, headRefName: 'job/9' }] } });
  const listed = run(['unfinished', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  const lines = listed.stdout.trim().split('\n');
  assert.equal(lines.length, 3, listed.stdout);
  assert.match(lines[0], /^#5 continue: .*\bjob\/5\b/);
  assert.equal(lines[1], '#7 held: its card has a Needs owner: comment');
  assert.match(lines[2], /^#9 continue: .*#40\b/);
  assert.ok(calls().some(({ tool, args }) => tool === 'gh' && args[0] === 'pr'), 'the draft pull requests are read through the gh on PATH');
  assert.ok(calls().some(({ tool, args }) => tool === 'git' && args[0] === 'for-each-ref'), 'the branches are read through the git on PATH');
  assert.ok(calls().some(({ tool, args }) => tool === 'hc' && args[0] === 'ls'), 'Herdr is read through the hc on PATH');
  assert.deepEqual(calls().filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) || (tool === 'herdr-app' && args[0] === 'do')), [],
    'listing changes nothing in Herdr');
});

test('coordinator command reads the cards where no state folder can be created', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }) });
  // The state path lies under a regular file, so no folder can be made there.
  const blocker = join(root, 'blocker');
  writeFileSync(blocker, '');
  const listed = run(['cards', '--login', 'owner'], { XDG_STATE_HOME: blocker });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.ok(calls().some(({ tool }) => tool === 'gh'), 'the board is read through the gh on PATH');
});

test('coordinator command opens through the herdr-app on PATH', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, root)] }) });
  const opened = run(['open', '--login', 'owner']);
  assert.equal(opened.status, 0, opened.stderr);
  const made = calls().filter(({ tool }) => tool === 'herdr-app');
  assert.deepEqual(made.map(({ args }) => args.slice(0, 2)), [['ls'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(made[1].args), { space: 'spproject1', name: 'Coordinator', folder: root, argv: argvFor('sonnet', 'high', 'owner') });
  assert.ok(calls().some(({ tool, args }) => tool === 'git' && args.join(' ') === 'fetch --no-prune origin main'), 'main is fetched first');
  assert.ok(!calls().some(({ tool }) => tool === 'hc'), 'opening the coordinator starts no job');
});

test('929 opens the selected installed coordinator runtime', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const open = ['open', '--login', 'owner'];
  const codex = ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('owner')];
  const openedArgv = (fixture) => newTabs(fixture.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args))
    .map((args) => flagsOf(args).argv);

  // The wire fixture returns the same empty layout on each open, modeling a fresh tab after the one-off ends.
  const claudeDefault = wireFixture(t, { listing, text: settingsText({ runtimes: ['claude', 'codex'],
    coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }) });
  const once = claudeDefault.run([...open, '--runtime', 'codex']);
  assert.equal(once.status, 0, once.stdout + once.stderr);
  assert.deepEqual(openedArgv(claudeDefault), [codex]);
  assert.equal(existsSync(join(claudeDefault.root, '.agents', 'factory-settings.json')), false);
  const normal = claudeDefault.run(open);
  assert.equal(normal.status, 0, normal.stdout + normal.stderr);
  assert.deepEqual(openedArgv(claudeDefault), [codex, argvFor('sonnet', 'high', 'owner')]);

  const codexDefault = wireFixture(t, { listing, text: settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } }) });
  const saved = codexDefault.run(open);
  assert.equal(saved.status, 0, saved.stdout + saved.stderr);
  assert.deepEqual(openedArgv(codexDefault), [codex]);

  const runningCodex = wireFixture(t, {
    listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root),
      tabs: [{ id: 'tbc', name: 'Coordinator', terminals: listed('t1') }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord({ foreground: 'codex', argv: codex, foregroundPid: 100 }),
      address: 't1', status: { app: 'codex', state: 'working' } }) },
  });
  const repeat = runningCodex.run([...open, '--runtime', 'codex']);
  assert.equal(repeat.status, 5, repeat.stdout + repeat.stderr);
  assert.deepEqual(runningCodex.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args), [['ls']]);

  const claudeOnly = wireFixture(t, { listing, text: settingsText({ runtimes: ['claude'] }) });
  const malformed = claudeOnly.run([...open, '--runtime', 'unknown']);
  assert.equal(malformed.status, 2, malformed.stdout + malformed.stderr);
  assert.deepEqual(claudeOnly.calls(), []);
  const uninstalled = claudeOnly.run([...open, '--runtime', 'codex']);
  assert.equal(uninstalled.status, 1, uninstalled.stdout + uninstalled.stderr);
  assert.match(uninstalled.stdout + uninstalled.stderr, /codex.*not installed/i);
  assert.deepEqual(claudeOnly.calls().filter(({ tool }) => tool === 'herdr-app' || tool === 'hc'), []);
});

const chooserHerdrCalls = (fixture) => fixture.calls().filter(({ tool }) => tool === 'herdr-app' || tool === 'hc');

test('929 resolves the session chooser login at the project root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card #414, claim 6.7: with no runtime named, the launcher opens the default saved for the project.
  const open = ['open'];
  const text = settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'codex' } });
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const fixture = (options = {}) => wireFixture(t, { listing, text, ...options });
  const gh = (made) => made.calls().filter(({ tool }) => tool === 'gh').map(({ args }) => args);
  const loginRead = ['api', 'user', '--jq', '.login'];
  const assertRefusal = (made, result, cause) => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, cause);
    assert.deepEqual(chooserHerdrCalls(made), [], 'a refusal before launch reaches no Herdr command');
  };

  const ready = fixture();
  const opened = ready.run(open);
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  assert.deepEqual(gh(ready), [loginRead]);
  const calls = ready.calls();
  assert.ok(calls.findIndex(({ tool }) => tool === 'gh') < calls.findIndex(({ tool }) => tool === 'herdr-app'));
  assert.deepEqual(chooserHerdrCalls(ready).map(({ args }) => args.slice(0, 2)), [['ls'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(chooserHerdrCalls(ready)[1].args), { space: 'spproject1', name: 'Coordinator', folder: ready.root,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('octocat')] });

  for (const login of ['bad/name\n', null]) {
    const refused = fixture({ login });
    assertRefusal(refused, refused.run(open), /login/i);
    assert.deepEqual(gh(refused), [loginRead]);
  }
  const claudeSaved = fixture({ text: settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }) });
  const openedClaude = claudeSaved.run(open);
  assert.equal(openedClaude.status, 0, openedClaude.stdout + openedClaude.stderr);
  assert.deepEqual(flagsOf(chooserHerdrCalls(claudeSaved)[1].args).argv, argvFor('sonnet', 'high', 'octocat'));

  const offRoot = fixture();
  const nested = join(offRoot.root, 'nested');
  mkdirSync(nested);
  assertRefusal(offRoot, offRoot.run(open, {}, nested), /root/i);
  assert.deepEqual(gh(offRoot), [], 'a different working folder is refused before the login read');

  const coordinator = (id, terminals) => ({ id, name: 'Coordinator', terminals });
  for (const { cause, tabs, hc, noCoordinatorReads } of [
    { cause: /tab|duplicate/i, tabs: [coordinator('tbc', listed('t1')), coordinator('tbc', listed('t2'))] },
    { cause: 'herdr-app ls lists duplicate terminals in the Coordinator tab tbc', tabs: [coordinator('tbc', listed('t1', 't1'))], noCoordinatorReads: true },
    { cause: /terminal|state/i, tabs: [coordinator('tbc', listed('t1'))], hc: { get: JSON.stringify({ address: 't1', state: 'unknown' }) } },
    { cause: /terminal|state/i, tabs: [coordinator('tbc', listed('t1'))],
      hc: { get: JSON.stringify({ ...liveRecord({ foreground: 'unknown', argv: ['unknown'] }), address: 't1' }) } },
  ]) {
    const changed = fixture({ hc, listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root), tabs }] }) });
    const refused = changed.run(open);
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    if (typeof cause === 'string') assert.equal(refused.stdout.trim(), cause);
    else assert.match(refused.stdout + refused.stderr, cause);
    if (noCoordinatorReads) assert.deepEqual(changed.calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'get'), [],
      'duplicate terminals are rejected before any coordinator terminal is read');
    assert.deepEqual(chooserHerdrCalls(changed).filter(({ tool, args }) => tool === 'herdr-app' && args[0] === 'do'), [],
      'the locked opener changes no tab when the layout became ambiguous');
  }
});

test('coordinator command opens a missing coordinator with only PATH and HOME set', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const opened = run(['open', '--login', 'owner'], { BOARD_TOOLKIT_GH: undefined });
  assert.equal(opened.status, 0, opened.stderr);
  const made = newTabs(calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args));
  assert.equal(made.length, 1);
  assert.deepEqual(flagsOf(made[0]).argv, argvFor('sonnet', 'high', 'owner'));
});

test('coordinator wake command refuses an extra argument with exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const refused = run(['wake', 'now']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /\| wake$/m);
  assert.deepEqual(calls(), []);
});

test('coordinator command advances only the clean idle project root', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { root, main: localOid, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [], null, folder))] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't0' }), ls: JSON.stringify({ terminals: [] }) },
  });
  pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  const command = ['follow-main', localOid, fetchedOid];
  const observe = (parent) => {
    const result = run(command, { HC_TERMINAL_ID: parent });
    return { status: result.status, report: result.stdout + result.stderr, main: pinGit(root, 'rev-parse', 'refs/heads/main'),
      fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'), changes: pinGit(root, 'status', '--porcelain') };
  };
  const refused = observe('t9');
  const advanced = observe('t0');
  assert.equal(refused.status, 1, refused.report);
  assertRootFollowReport(refused.report, /\bunauthori[sz]ed\b|\bsole\b.*\bcoordinator\b|\bHC_TERMINAL_ID\b/i);
  assert.equal(refused.main, localOid);
  assert.equal(advanced.status, 0, advanced.report);
  assertRootFollowReport(advanced.report, ROOT_ADVANCED);
  assert.equal(advanced.main, fetchedOid);
  assert.equal(refused.fetched, fetchedOid);
  assert.equal(advanced.fetched, fetchedOid);
  assert.equal(refused.changes, '');
  assert.equal(advanced.changes, '');
});

// existing behaviour: a forwarder's launch folder is the coordinating root, outside every registered job worktree, so it never holds main
test('a forward-ready forwarder at the coordinating root does not hold main, and a command in a registered job worktree does', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  pinGit(root, 'config', 'core.autocrlf', 'false');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);
  const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-follow-job-')));
  t.after(() => rmSync(worktree, { recursive: true, force: true }));
  pinGit(root, 'worktree', 'add', '-b', 'job/9', worktree);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  const socket = '/tmp/fixture-herdr.sock';
  const holderPid = 80;
  const callerPid = 101;
  const created = Date.parse('2026-11-27T10:00:00Z');
  const pidFor = (address) => 1000 + 2 * Number(address.slice(1));
  job.details.t1 = { ...job.details.t0, address: 't1', pid: pidFor('t1'), created_ms: created };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  /** @type {Map<number, { address: string, cwd: string, foregroundPid: number, terminalArgv?: string[], executable?: string }>} */
  const natives = new Map([[pidFor('t1'), { address: 't1', cwd: root, foregroundPid: pidFor('t1'), terminalArgv: ['/bin/bash', '-i'], executable: '/bin/bash' }]]);
  // A live terminal `address` whose foreground command runs in `cwd`, as Herdr records `detail`.
  const addTerminal = (address, cwd, detail) => {
    job.terminals.push({ address, cwd, state: 'live' });
    job.details[address] = { ...detail, address, cwd, pid: pidFor(address), created_ms: created, foreground: { ...detail.foreground, pid: pidFor(address) + 1, cwd } };
    natives.set(pidFor(address), { address, cwd, foregroundPid: pidFor(address) + 1 });
  };
  const processes = () => [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: callerPid, parent: pidFor('t1'), group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    ...[...natives].flatMap(([pid, { foregroundPid }]) => {
      const terminal = { pid, parent: holderPid, group: pid, fg: foregroundPid, tty: `pts/${pid}`, session: pid, device: 34816 + pid, tick: 200, time: '10:00:00' };
      return foregroundPid === pid ? [terminal] : [terminal, { ...terminal, pid: foregroundPid, parent: pid, group: foregroundPid, tick: 300, time: '10:00:01' }];
    }),
  ];
  const manualProcessOps = {
    socket, callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const scoped = argv[0] === '-ww' && argv[1] === '-p';
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const stdout = processes().filter(({ pid }) => !scoped || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      return { status: 0, stdout, stderr: '' };
    },
    openProcess(pid) {
      const row = processes().find((entry) => entry.pid === pid);
      if (!row) throw new Error('unexpected native process');
      return {
        readFile(field) {
          if (field === 'stat') return Buffer.from(`${pid} (command) ${['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(13).fill(0), row.tick].join(' ')}\n`);
          const terminal = natives.get(pid);
          if (field === 'environ' && terminal) return Buffer.from(`HC_TERMINAL_ID=${terminal.address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          if (field === 'cmdline' && terminal?.terminalArgv) return Buffer.from(`${terminal.terminalArgv.join('\0')}\0`);
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const terminal = [...natives.values()].find(({ foregroundPid }) => foregroundPid === pid);
          if (field === 'cwd' && terminal) return terminal.cwd;
          if (field === 'exe' && terminal?.executable) return terminal.executable;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const hc = async (args) => args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args);
  const observe = async () => {
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await followMain({ root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps });
    return { code, report: lines.join('\n'), main: pinGit(root, 'rev-parse', 'refs/heads/main') };
  };

  const watch = ['forward-watch', '--coordinator', 't1', '--space', 'spproject1'];
  addTerminal('t7', root, forwardWatcherRecord('t7', 't1', root, 'spproject1', watch));
  const forwarder = await observe();
  pinGit(root, 'reset', '--hard', localOid);
  addTerminal('t8', worktree, liveRecord({ status: { state: 'working' } }));
  const command = await observe();
  assert.deepStrictEqual({
    forwarder: { code: forwarder.code, advanced: forwarder.main === fetchedOid, reported: ROOT_ADVANCED.test(forwarder.report) },
    command: { code: command.code, advanced: command.main === fetchedOid, holder: /\bterminal t8\b/.test(command.report) },
  }, {
    forwarder: { code: 0, advanced: true, reported: true },
    command: { code: 7, advanced: false, holder: true },
  }, `${forwarder.report}\n${command.report}`);
});

// existing behaviour: a routine change under src/ leaves the installed contracts equal, so a retained contract-equal job record does not hold the root
test('follow-main advances a self-hosting root past a routine src change while a contract-equal job is retained', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const jobCwd = '/job';
  const retained = { ...liveRecord({ state: 'finished' }), address: 't5', cwd: jobCwd, labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1' } };
  const { root, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [], null, folder))] }),
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS,
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--all:--json': JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: jobCwd }] }),
      'get:t5:--json': JSON.stringify(retained) },
  });
  const commit = (message, files) => {
    for (const [path, text] of files) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    pinGit(root, 'add', '.');
    pinGit(root, 'commit', '-m', message);
    return pinGit(root, 'rev-parse', 'refs/heads/main');
  };
  // The root installs each shared contract from its own src/ copy.
  const contracts = ['.claude/settings.json', 'scripts/lib/workflow-pin.mjs', LANE_CONTRACT];
  const text = (path) => (path === '.claude/settings.json' ? '{"hooks":{}}\n' : `// ${path}\n`);
  const localOid = commit('Self-hosting root', [...contracts.flatMap((path) => [[path, text(path)], [`src/${path}`, text(path)]]),
    ['src/scripts/lib/routine.mjs', '// before\n']]);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', localOid);
  const fetchedOid = commit('Routine src change', [['src/scripts/lib/routine.mjs', '// after\n']]);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assertRootFollowReport(report, ROOT_ADVANCED);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), fetchedOid, report);
});

// new behaviour: a retained job's pin is compared with fetched main object by object, and a contract object that cannot be
// read as a regular blob makes the comparison fail rather than count as unchanged
test("ANTI-REGRESSION: follow-main compares each retained pin's contract objects with fetched main", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const gitWith = (root, input, ...args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', input }).trim();
  // Commits `files` on main and returns the new commit.
  const commit = (root, message, files) => {
    for (const [path, text] of files) writeFileSync(join(root, path), text);
    pinGit(root, 'commit', '-am', message);
    return pinGit(root, 'rev-parse', 'refs/heads/main');
  };
  // The tree `tree` with the entry at `path` replaced by `entry` ('<mode> <type> <object>'); mktree --missing writes it
  // whether or not the object exists.
  const withEntry = (root, tree, path, entry) => {
    const [name, ...rest] = path.split('/');
    const lines = pinGit(root, 'ls-tree', tree).split('\n');
    const current = lines.find((line) => line.endsWith(`\t${name}`)) ?? '';
    const replaced = rest.length ? `040000 tree ${withEntry(root, current.split(/\s/)[2], rest.join('/'), entry)}` : entry;
    return gitWith(root, [...lines.filter((line) => line !== current), `${replaced}\t${name}`].join('\n') + '\n', 'mktree', '--missing');
  };
  // A commit on `parent` whose tree is the parent's with `path` replaced by `entry`.
  const commitEntry = (root, parent, path, entry) =>
    pinGit(root, 'commit-tree', withEntry(root, `${parent}^{tree}`, path, entry), '-p', parent, '-m', `replace ${path}`);
  const PIN = 'scripts/lib/workflow-pin.mjs';
  const SETTINGS = '.claude/settings.json';
  // Each row returns the retained job's pinned commit and fetched main, whose parent is local main.
  const rows = {
    olderPinContractChangedBeforeLocal: (root, m1) => {
      commit(root, 'Contract change before local', [[PIN, '// pin v2\n']]);
      return { pin: m1, fetched: commit(root, 'Routine change', [['notes.txt', 'M3\n']]) };
    },
    crlfOnlyBlobChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'CRLF only', [[PIN, '// pin\r\n']]) }),
    unreadablePinCommit: (root) => ({ pin: 'deadbeef'.repeat(5), fetched: commit(root, 'Routine change', [['notes.txt', 'M2\n']]) }),
    missingBlobBehindReadableTree: (root, m1) => ({ pin: m1, fetched: commitEntry(root, m1, PIN, `100644 blob ${'deadbeef'.repeat(5)}`) }),
    treeAtBlobMode: (root, m1) => {
      // mktree refuses a type it can see, so the entry names the tree before the tree is written.
      const tree = Buffer.concat([Buffer.from('100644 notes.txt\0'), Buffer.from(pinGit(root, 'rev-parse', `${m1}:notes.txt`), 'hex')]);
      const fetched = commitEntry(root, m1, PIN, `100644 blob ${gitWith(root, tree, 'hash-object', '-t', 'tree', '--stdin')}`);
      gitWith(root, tree, 'hash-object', '-w', '-t', 'tree', '--stdin');
      return { pin: m1, fetched };
    },
    settingsSymlinkToBraces: (root, m1) => ({ pin: m1, fetched: commitEntry(root, m1, SETTINGS, `120000 blob ${gitWith(root, '{}', 'hash-object', '-w', '--stdin')}`) }),
    nonHooksSettingsChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
    hooksChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'Hooks', [[SETTINGS, '{"hooks":{"Stop":[]}}\n']]) }),
    // A record whose workflow root mark names no commit has a workflow claim that cannot be read, so it is not unpinned.
    markNamesNoCommit: (root, m1) => ({ pin: m1, marks: ['FABRAIK_WORKFLOW_ROOT=/not/a/commit'],
      fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
    // A live job's unreadable claim leaves the drain unreadable, which outranks the hold its running job would give.
    liveMarkNamesNoCommit: (root, m1) => ({ pin: m1, marks: ['FABRAIK_WORKFLOW_ROOT=/not/a/commit'], live: true,
      fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
  };
  const reports = [];
  const codes = {};
  for (const [row, build] of Object.entries(rows)) {
    const root = workflowRepository(t);
    pinGit(root, 'config', 'core.autocrlf', 'false');
    const m1 = pinGit(root, 'rev-parse', 'refs/heads/main');
    const { pin, fetched, marks, live } = build(root, m1);
    const localOid = pinGit(root, 'rev-parse', `${fetched}^`);
    pinGit(root, 'reset', '--hard', localOid);
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetched);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    if (live) {
      addKept(job, 't5', 5, 'live', workflowLabels(pin));
      Object.assign(job.details.t5, { argv: retainedArgv(marks), foreground: { ...job.details.t5.foreground, name: 'claude', argv: ['claude'] },
        status: { app: 'claude-code', state: 'working' } });
    } else if (marks) addRetained(job, 't5', retainedArgv(marks), workflowLabels(pin));
    else addKept(job, 't5', 5, 'finished', workflowLabels(pin));
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git,
      print: (line) => lines.push(line), platform: 'linux', localOid, fetchedOid: fetched });
    codes[row] = live ? { code, line: lines.join(' ') } : code;
    reports.push(`${row}: ${lines.join(' ')}`);
  }
  assert.deepStrictEqual(codes, {
    olderPinContractChangedBeforeLocal: 7,
    crlfOnlyBlobChange: 7,
    unreadablePinCommit: 1,
    missingBlobBehindReadableTree: 1,
    treeAtBlobMode: 1,
    settingsSymlinkToBraces: 1,
    nonHooksSettingsChange: 0,
    hooksChange: 7,
    markNamesNoCommit: 1,
    liveMarkNamesNoCommit: { code: 1,
      line: 'Root update unavailable: its record t5 carries the workflow root mark /not/a/commit, which names no commit.' },
  }, reports.join('\n'));

  // An enrolled project's retained job is pinned to a commit of its Home, which the clone's object store lacks. The
  // project-scoped update compares that pin in the Home, from the pin to the Home's fetched main, whose shared contracts
  // are unchanged, so the clone advances past its own routine change.
  const home = workflowRepository(t);
  const homePin = advanceMain(home, 'Home');
  advanceMain(home, 'Home fetched');
  const clone = workflowRepository(t);
  const cloneLocal = pinGit(clone, 'rev-parse', 'refs/heads/main');
  const cloneFetched = advanceMain(clone, 'M2');
  pinGit(clone, 'reset', '--hard', cloneLocal);
  assert.notEqual(spawnSync('git', ['cat-file', '-e', `${homePin}^{commit}`], { cwd: clone, env: gitEnvironment() }).status, 0,
    "the Home's pin is absent from the clone's object store");
  const enrolled = jobFixture({ root: clone, coordinatorFolder: home, pages: [],
    spaces: [space('sphome', 'home', [], null, home), space('spproject1', basename(clone), [], null, clone)] });
  enrolled.details.t0.cwd = home;
  addKept(enrolled, 't5', 5, 'finished', workflowLabels(homePin));
  const enrolledLines = [];
  const enrolledCode = await followMain({ root: clone, coordinatorRoot: home, herdrApp: enrolled.herdrApp, hc: enrolled.hc, parent: 't0',
    capLock: (work) => work(), git: (args) => execFileSync('git', args, { cwd: clone, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }),
    print: (line) => enrolledLines.push(line), platform: 'linux', localOid: cloneLocal, fetchedOid: cloneFetched });
  assert.equal(enrolledCode, 0, enrolledLines.join('\n'));
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), cloneFetched, enrolledLines.join('\n'));
});

// new behaviour: a fast-forward that fails reports the root's staged and changed files and main's tip, and never resets or
// restores them
test('ANTI-REGRESSION: a failed fast-forward reports the root state and never resets or restores', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  // Follows main once while the fast-forward fails with `staged` listed as staged and edited.txt as changed.
  const attempt = async (staged) => {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const lines = [];
    const rewrites = [];
    let merged = false;
    const git = (args) => {
      if (args.includes('merge')) {
        merged = true;
        throw new Error('merge refused');
      }
      if (args.includes('reset') || args.includes('restore')) {
        rewrites.push(args.join(' '));
        throw new Error('the root must not be rewritten');
      }
      if (merged && args[0] === 'rev-parse') return `${localOid}\n`;
      if (merged && args[0] === 'diff') return args.includes('--cached') ? staged.map((path) => `${path}\n`).join('') : 'edited.txt\n';
      return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    };
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git,
      print: (line) => lines.push(line), platform: 'linux', localOid, fetchedOid });
    return { code, lines, rewrites };
  };
  assert.deepStrictEqual(await attempt(['staged.txt']), {
    code: 1,
    lines: [`Root update unavailable: the fast-forward to ${fetchedOid} failed; main is at ${localOid}; staged: staged.txt; changed: edited.txt; nothing was reset or restored.`],
    rewrites: [],
  });
  // A long staged list is cut short with a marker, and never cuts off the changed files after it.
  const long = await attempt(Array.from({ length: 40 }, (_, index) => `staged-${String(index).padStart(2, '0')}.txt`));
  const [line] = long.lines;
  assert.deepStrictEqual({ code: long.code, rewrites: long.rewrites, lines: long.lines.length, fitsTheReport: line.length <= 300,
    stagedStart: line.includes('; staged: staged-00.txt, staged-01.txt'), stagedMarked: line.includes('…; changed: '),
    changedShown: line.endsWith('; changed: edited.txt; nothing was reset or restored.') }, {
    code: 1, rewrites: [], lines: 1, fitsTheReport: true, stagedStart: true, stagedMarked: true, changedShown: true,
  }, line);
});

// new behaviour: while a delivery reservation, watcher record or retained receipt remains, a root update that changes a
// shared contract is held; a receipt holds only a lane-contract change, and the hold sends it to the owner
test('ANTI-REGRESSION: follow-main holds a contract change while a delivery record or receipt remains', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const contractChange = {
    pin: ['scripts/lib/workflow-pin.mjs', '// pin v2\n'],
    lane: [LANE_CONTRACT, '// lane v2\n'],
    hooks: ['.claude/settings.json', '{"hooks":{"Stop":[]}}\n'],
  };
  // A private record at `path`, in folders only the account can enter, as the delivery lane keeps them.
  const placeRecord = (path, value) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  };
  const placeReceipt = (world) => placeRecord(world.durable, { base: 'main', branch: 'job/17', card: 17, head: OID,
    holder: { pid: process.pid, start: '1' }, pr: 17, repo: DELIVERY_REPO, repositoryId: DELIVERY_ID,
    watchDigest: createHash('sha256').update(world.watchStateDir).digest('hex') });
  // Each row names the contract its fetched commit changes and places what the delivery lane still holds.
  const rows = {
    readyWithNoHerdrRecord: { change: contractChange.pin, place: (world) => placeRecord(join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json'), {}) },
    watcherRecord: { change: contractChange.pin,
      place: (world) => placeRecord(world.watchFile, { ...replacementRecord(), launcher: null, forwarder: null, hookId: null }) },
    laneContractWithReceipt: { change: contractChange.lane, place: placeReceipt },
    hooksOnlyWithReceipt: { change: contractChange.hooks, place: placeReceipt },
    allCleared: { change: contractChange.lane, place: () => {} },
    // Linux, macOS and Windows keep a locked delivery lane, so a cleared macOS root update makes its lane folder.
    macOSCleared: { change: contractChange.pin, place: () => {}, platform: 'darwin' },
  };
  const reports = [];
  const observed = {};
  for (const [row, { change: [path, text], place, platform = 'linux' }] of Object.entries(rows)) {
    const root = workflowRepository(t);
    pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
    const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
    writeFileSync(join(root, path), text);
    pinGit(root, 'commit', '-am', `Change ${path}`);
    const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
    pinGit(root, 'reset', '--hard', localOid);
    const world = deliveryWorld(t);
    place(world);
    const receiptBefore = existsSync(world.durable) ? readFileSync(world.durable, 'utf8') : undefined;
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const gh = (args) => {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
      return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
    };
    const delivery = { gh,
      deliveryState: { platform, accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir } };
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, ...delivery,
      print: (line) => lines.push(line), platform, localOid, fetchedOid });
    const report = lines.join(' ');
    reports.push(`${row}: ${report}`);
    if (row === 'macOSCleared') {
      observed[row] = { code, tip: pinGit(root, 'rev-parse', 'refs/heads/main') === fetchedOid ? 'fetched' : 'local',
        lane: existsSync(join(world.lockRoot, DELIVERY_LOCK_LEAF)) ? 'created' : 'absent' };
    } else if (row === 'laneContractWithReceipt') observed[row] = { code, ownerRoute: /\bowner\b/i.test(report) };
    else if (row === 'hooksOnlyWithReceipt') {
      observed[row] = { code, receipt: existsSync(world.durable) && readFileSync(world.durable, 'utf8') === receiptBefore ? 'kept' : 'changed' };
    } else observed[row] = code;
  }
  assert.deepStrictEqual(observed, {
    readyWithNoHerdrRecord: 7,
    watcherRecord: 7,
    laneContractWithReceipt: { code: 7, ownerRoute: true },
    hooksOnlyWithReceipt: { code: 0, receipt: 'kept' },
    allCleared: 0,
    macOSCleared: { code: 0, tip: 'fetched', lane: 'created' },
  }, reports.join('\n'));
});

// new behaviour: a root update that changes a shared contract takes the lane's delivery lock first, so a delivery that
// holds it keeps the root where it is, on Linux and on macOS alike
test('ANTI-REGRESSION: follow-main never advances a contract change while the delivery lock is held', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  writeFileSync(join(root, 'scripts/lib/workflow-pin.mjs'), '// pin v2\n');
  pinGit(root, 'commit', '-am', 'Change the workflow pin');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  const world = deliveryWorld(t);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const gh = (args) => {
    assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
    return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
  };
  const delivery = (platform) => ({ gh,
    deliveryState: { platform, accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir } });
  const reports = [];
  // Follows main from local main and returns the exit code and which commit root main is left on.
  const observe = async (platform, row) => {
    pinGit(root, 'reset', '--hard', localOid);
    const lines = [];
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, ...delivery(platform),
      print: (line) => lines.push(line), platform, localOid, fetchedOid });
    reports.push(`${platform} ${row}: ${lines.join(' ')}`);
    const main = pinGit(root, 'rev-parse', 'refs/heads/main');
    return { code, tip: main === fetchedOid ? 'fetched' : main === localOid ? 'local' : main };
  };
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  mkdirSync(lane, { mode: 0o700 });
  const observed = {};
  for (const platform of ['linux', 'darwin']) {
    const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
    assert.ok(lock, `the test holds the lane delivery lock on ${platform}`);
    let held;
    try {
      held = await observe(platform, 'held');
    } finally {
      lock.release();
    }
    observed[platform] = { held, released: await observe(platform, 'released') };
  }
  const expected = { held: { code: 1, tip: 'local' }, released: { code: 0, tip: 'fetched' } };
  assert.deepStrictEqual(observed, { linux: expected, darwin: expected }, reports.join('\n'));
});

// new behaviour: on macOS a release update takes the lane's delivery lock first, so it waits for a delivery that holds it
// and runs once the lock is free.
test('ANTI-REGRESSION: on macOS a release update waits for a held delivery lock', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
  const world = deliveryWorld(t);
  const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const gh = (args) => {
    assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
    return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
  };
  const state = { platform: /** @type {const} */ ('darwin'), accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir };
  let applied = 0;
  const apply = () => { applied += 1; return 42; };
  const update = () => withDeliveryReceiptForUpdate({ git, gh, log: () => {}, state }, apply);
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  mkdirSync(lane, { mode: 0o700 });
  const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
  assert.ok(lock, 'the test holds the lane delivery lock');
  try {
    await assert.rejects(update(), { message: 'Delivery stopped: the delivery lock is held. Finish the current delivery before updating.' });
    assert.equal(applied, 0, 'the update is not applied while the lock is held');
  } finally {
    lock.release();
  }
  assert.equal(await update(), 42);
  assert.equal(applied, 1);
});

test('ANTI-REGRESSION: waking the coordinator makes no tracker request', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't9' }) } });
  const woken = run(['wake']);
  assert.equal(woken.status, 0, woken.stdout + woken.stderr);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args), [['send', 't9', 'A card moved to Ready.']]);
});

// The board tools' wake, run through the real coordinator.mjs under the wire fixture's folder and fakes.
function wakeAfterMoveIn(root, command = COMMAND) {
  const env = { PATH: `${join(dirname(root), 'bin')}:/usr/bin:/bin`, HOME: dirname(root) };
  return wakeAfterMove(command, (file, args, options) => spawnSync(file, args, { ...options, cwd: root, env }));
}

test('board wake sends one hc send through the real command and returns undefined', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { root, calls } = wireFixture(t, { listing: (name, folder) => ({ spaces: [{ ...space('spproject1', name, [], null, folder), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't9' }) } });
  assert.equal(wakeAfterMoveIn(root), undefined);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args), [['send', 't9', 'A card moved to Ready.']]);
});

test('board wake returns the cause when the real command exits 1 on unreadable Herdr output', (t) => {
  const { root, calls } = wireFixture(t, { listing: () => 'not a listing' });
  const cause = wakeAfterMoveIn(root);
  assert.equal(typeof cause, 'string');
  assert.notEqual(cause, '');
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc'), []);
});

test('board wake returns undefined and runs nothing when the command path is missing', (t) => {
  const { root, calls } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [], null, folder)] }) });
  assert.equal(wakeAfterMoveIn(root, join(root, 'absent', 'coordinator.mjs')), undefined);
  assert.deepEqual(calls(), []);
});

// new behaviour: #612, an authenticated Ready signal retires a merge and launches from refreshed main without a turn.
test('ANTI-REGRESSION: 612 routine reconciliation sweeps, follows and starts without a Coordinator turn', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { merges: [5], ready: 6 });
  const target = f.tips.get(5);
  const command = join(f.root, 'scripts/coordinator.mjs');
  const verifier = join(dirname(f.root), 'verifier');
  f.inRoot('push', '-q', f.bare, `${target}:refs/heads/main`);
  f.inRoot('worktree', 'add', '--quiet', '--detach', verifier, target);
  assert.notEqual(f.inRoot('rev-parse', 'HEAD'), target);
  const file = reconciliationFile(f.root, join(dirname(f.root), 'state'), { address: WAKE_PARENT, runtime: 'antigravity' });
  file.write();
  const wake = f.effect(['wake'], command);
  assert.equal(wake.result.status, 0, wake.said);
  assert.equal(wake.writes.filter(([tool, verb]) => tool === 'hc' && verb === 'send').length, 0, 'a monitored Ready move bypasses hc send');
  assert.equal(file.read().signals.length, 1);
  assert.ok(!wake.trace.some(({ tool, args }) => tool === 'gh' || (tool === 'git' && args.includes('fetch'))));

  const { result, trace, writes, after, said } = f.effect(['reconcile', '--login', 'octocat'], command);
  assert.equal(result.status, 0, said);
  assert.match(said, /^Reconciliation complete\.$/m);
  assert.deepEqual(f.targets(5), wakeAbsent);
  assert.ok(!after.records.t5);
  assert.equal(f.inRoot('rev-parse', 'HEAD'), target);
  assert.equal(f.inRoot('status', '--porcelain'), '');
  assert.equal(f.git(verifier, 'rev-parse', 'HEAD'), target, 'a reused verifier is retained');
  assert.deepEqual(writes.filter(([tool, verb]) => tool === 'hc' && verb === 'send'), []);
  const launches = trace.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run' && args.includes('fabraik.role=job'));
  assert.equal(launches.length, 1, said);
  const [launch] = launches;
  assert.ok(launch.args.includes('fabraik.card=6') && launch.args.includes(`fabraik.workflow=${target}`));
  const retired = trace.find(({ tool, args }) => tool === 'hc' && args[0] === 'rm' && args[1] === 't5');
  const advance = trace.findIndex(({ tool, args }) => tool === 'git' && args.includes('merge') && args.includes('--ff-only'));
  const board = trace.findIndex(({ tool, args }) => tool === 'gh' && args[1] === 'graphql');
  const issuer = ({ parentPid }) => trace.find(({ tool, pid }) => tool === 'node' && pid === parentPid);
  assert.ok(retired && trace.indexOf(retired) < advance && advance < board && board < trace.indexOf(launch), said);
  assert.equal(issuer(retired).args[0], join(verifier, 'scripts/coordinator.mjs'));
  assert.equal(issuer(retired).cwd, f.root);
  for (const effect of [trace[board], launch]) {
    const fresh = issuer(effect);
    assert.ok(trace.indexOf(fresh) > advance, 'the old process may not continue after moving main');
    assert.equal(fresh.args[0], command);
    assert.equal(fresh.cwd, f.root);
  }
});

// new behaviour: #612, only the verified Coordinator may consume the exact private batch revision.
test('ANTI-REGRESSION: 612 corrupt or foreign reconciliation state cannot authorize action', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ls: NO_TERMINALS };
  const { root, run, calls } = wireFixture(t, { hc, listing: (name, root) => {
    const record = { ...liveRecord({ foregroundPid: 100 }), address: 't9', cwd: root, created_ms: 1795089982000 };
    Object.assign(hc, { get: JSON.stringify(record), ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [record] }) });
    return { spaces: [withCoordinator(space('spproject1', name, [], null, root), ['t9'])] };
  } });
  const file = reconciliationFile(root, join(dirname(root), 'state'));
  file.write();
  // Resolve the absent interface at the observation, so the rest of this suite still loads at the job base.
  const coordinator = /** @type {typeof commands & { readReconciliationState: (bytes: Buffer, root: string) => object }} */ (commands);
  const valid = readFileSync(file.path);
  assert.deepEqual(coordinator.readReconciliationState(valid, root), file.read());
  assert.throws(() => coordinator.readReconciliationState(Buffer.from('{'), root), /malformed/i);
  assert.throws(() => coordinator.readReconciliationState(Buffer.concat([valid, Buffer.alloc(1_048_577 - valid.length, 32)]), root), /oversized/i);
  assert.throws(() => coordinator.readReconciliationState(valid, dirname(root)), /foreign/i);

  const id = KEPT_SESSION;
  const scope = { root, repository: DELIVERY_REPO, space: 'spproject1' };
  const pending = { id, scopes: [scope], observations: [{ ...scope, address: 't5', created_ms: 1795090121000, card: 5, turn: 1, fact: 'error' }],
    candidates: [], omissions: [], jobs: [], gaps: [], delivery: 'sent' };
  file.write({ ...file.read(), pending });
  const request = (verb, revision, status, address = 't9') => {
    const result = run([verb, revision], { ...file.env, HC_TERMINAL_ID: address });
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result.stdout.trim();
  };
  for (const verb of ['batch', 'ack']) {
    assert.equal(request(verb, SESSION, 4), `Batch ${SESSION} is not pending.`);
    assert.match(request(verb, id, 1, 't2'), /^Reconciliation unavailable: .+/);
    assert.deepEqual(file.read().pending, pending);
  }
  assert.deepEqual(JSON.parse(request('batch', id, 0)), pending);
  assert.equal(request('ack', id, 0), `Acknowledged ${id}.`);
  assert.equal(request('ack', id, 0), `Already acknowledged ${id}.`);
  assert.equal(request('batch', id, 4), `Batch ${id} is not pending.`);
  assert.equal(file.read().pending, null);
  assert.ok(!calls().some(({ tool, args }) => tool === 'gh' || (tool === 'hc' && !['get', 'ls'].includes(args[0]))));
});

// new behaviour: #612. Departed history has no authority over current work or new actions.
test('ANTI-REGRESSION: 612 departed project history cannot block current work or authorize foreign work', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root } = wireFixture(t, { listing: () => ({ spaces: [] }), enrolled: true, projects: ['current', 'departed'] });
  const file = reconciliationFile(root, join(dirname(root), 'state'));
  file.write();
  const load = (changes) => commands.readReconciliationState(Buffer.from(JSON.stringify({ ...file.read(), ...changes })), root);
  const scope = (name) => ({ root: projectFolder(root, name, true), repository: ENROLLED_OWNER + '/' + name,
    repositoryId: 'R_' + name, space: 'sp' + name });
  const current = scope('current');
  const departed = scope('departed');
  const fact = (entry) => ({ ...entry, address: 't5', created_ms: 1795090121000, card: 5, turn: 1, fact: 'error' });
  const reports = [current, departed].map((entry) => ({ ...entry, ref: '#5', reason: 'parked' }));
  const acknowledged = [current, departed].map((entry, i) => ({ id: [SESSION, KEPT_SESSION][i],
    digest: createHash('sha256').update(entry.root).digest('hex'), observations: [fact(entry)] }));
  const batch = (entry, id) => ({ id, scopes: [entry], observations: [fact(entry)], delivery: 'unsent',
    candidates: [], jobs: [], omissions: [], gaps: [] });
  const foreign = batch(departed, KEPT_SESSION);
  const outstanding = [{ pending: foreign }, { pending: batch(current, SESSION), next: foreign },
    { signals: [fact(departed)] }, { reservations: [{ ...departed, card: 5, launch: SESSION }] }];
  writeCoordinatedList(root, ['current', 'departed'], true);
  assert.deepEqual(load({ reports, acknowledged }).reports, reports);
  for (const work of outstanding) assert.doesNotThrow(() => load(work));
  writeCoordinatedList(root, ['current'], true);
  for (const work of outstanding) assert.throws(() => load(work), /foreign/i);
  const state = load({ reports, acknowledged, signals: [fact(current)] });
  assert.deepEqual(state.reports, [reports[0]]);
  assert.deepEqual(state.acknowledged.flatMap(({ observations }) => observations), [fact(current)]);
  assert.deepEqual(state.signals, [fact(current)]);
});
