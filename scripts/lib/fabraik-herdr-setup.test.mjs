// herdr-check and herdr-setup read and change the machine through an injected machine whose run answers systemctl,
// pgrep, gh, `herdr-app ls`, `herdr-app status`, `herdr-app do layout.switch` and the coordinator's open command from a
// script, and which passes repository commands to
// the real tool on a temporary repository; no test enables or starts a real unit, opens a real tab or switches a real
// window's layout. The wire proofs run the command through scripts/fabraik.mjs and stop before any machine read. Expected lines are written by hand from the card's four steps and the plan's fixed line
// and fix texts; the coordinator's answers follow the exit meanings scripts/coordinator.mjs documents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fileSystem, { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shortAlias, shortNameOf } from './board-toolkit-copy.mjs';
import { panelPaths, writePanelRepositories } from './fabraik-herdr.mjs';
import { quote } from './fabraik-release.mjs';
import { writeSheetStock } from './fabraik-herdr-sheet-fixture.mjs';
import { restartCommand, runHerdrCheck, runHerdrLogin, runHerdrSetup } from './fabraik-herdr-setup.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'fabraik.mjs');
const STEPS = ['core', 'panel', 'coordinator', 'notifications'];
const SETTINGS = { version: 1, herdr: true, waitForOwner: 'when-needed' };
const PANEL_FILES = { 'main.js': 'export default class FabraikQueue {}\n', 'mod.json': '{"place":"right"}\n', 'queue.mjs': 'export const COLLECTOR_FORMAT = 1;\n' };
const COORDINATOR_TAB = { id: 't2', name: 'Coordinator' };
const SHELL_TAB = { id: 't1', name: 'shell' };
const OTHER_FOLDER = '/srv/other-repository';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const gitEnvironment = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
// A Herdr space as `herdr-app ls` lists it.
/** @param {string} id @param {string} folder @param {{ id: string, name: string }[]} tabs @param {string | null} [machine] */
const space = (id, folder, tabs, machine = null) => ({ id, name: basename(folder), folder, machine, tabs });

function temporaryRoot(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-herdr-check-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function git(cwd, ...args) {
  const done = spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnvironment() });
  assert.equal(done.status, 0, done.stderr);
}

// The release the fixture's panel record and each repository's manifest record, so a fresh machine is in step.
const FIXTURE_RECEIPT = { tag: '0.1.0-fixture.1', id: 10, assetId: 100, digest: `sha256:${sha256('release')}` };
const MANIFEST = join('.agents', 'factory-manifest.json');
const manifestText = (release) => `${JSON.stringify({ canonical: CANONICAL, entries: [], ...(release && { release }) }, null, 2)}\n`;

// A repository whose fetched main carries `settings` and the fixture's release record, with the coordinator's command in place.
function repositoryWith(folder, settings) {
  mkdirSync(join(folder, '.agents'), { recursive: true });
  writeFileSync(join(folder, '.agents', 'factory-settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  writeFileSync(join(folder, MANIFEST), manifestText(FIXTURE_RECEIPT));
  mkdirSync(join(folder, 'scripts'));
  writeFileSync(join(folder, 'scripts', 'coordinator.mjs'), '');
  git(folder, 'init', '--quiet');
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'settings');
  git(folder, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

// One machine: a repository, a Herdr home with a panel record, a manager configuration folder, a scripted manager,
// Herdr spaces in which the repository's own space has its Coordinator tab. Each test builds its
// own, since tests change it. `opens` holds scripted answers of the coordinator's open command, used in order, after which the command
// answers as scripts/coordinator.mjs does: 5 where the project's space has a Coordinator tab, else 0, adding one.
function fixture(t, /** @type {{ settings?: object, repositories?: string[], notifications?: string, name?: string }} */ { settings = SETTINGS, repositories, notifications = 'valid', name = 'repository' } = {}) {
  const root = temporaryRoot(t);
  const home = join(root, 'herdr-app');
  const config = join(root, 'config');
  const repository = join(root, name);
  mkdirSync(repository);
  repositoryWith(repository, settings);
  const panel = join(home, 'mods', 'fabraik-queue');
  mkdirSync(panel, { recursive: true });
  mkdirSync(join(home, 'fabraik-queue'));
  for (const [name, data] of Object.entries(PANEL_FILES)) writeFileSync(join(panel, name), data);
  const record = { format: 1, release: FIXTURE_RECEIPT, files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, data]) => [name, sha256(data)])), repositories: repositories ?? [repository] };
  writeFileSync(join(home, 'fabraik-queue', 'machine.json'), `${JSON.stringify(record, null, 2)}\n`);

  const file = join(config, 'fabraik', 'notifications.json');
  mkdirSync(join(config, 'fabraik'), { recursive: true });
  if (notifications !== 'missing') {
    const claudeConfigDir = join(root, 'claude');
    const trustedDirectory = join(root, 'trusted');
    mkdirSync(claudeConfigDir);
    mkdirSync(trustedDirectory);
    const valid = { format: 1, login: 'octocat', claudeConfigDir, trustedDirectory, morning: { time: '08:00', timeZone: 'Europe/London' } };
    writeFileSync(file, notifications === 'valid' ? JSON.stringify(valid) : notifications, { mode: 0o600 });
    chmodSync(file, 0o600);
  }

  const account = { uid: /** @type {() => number} */ (process.getuid)(), username: 'fixture', homedir: join(root, 'account-home'), shell: '/bin/bash' };
  const managerEnvironment = `PATH=/usr/bin:/bin\nXDG_RUNTIME_DIR=/run/user/${account.uid}\nDBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/${account.uid}/bus\nXDG_CONFIG_HOME=${config}\n`;
  // The manager's answers; a test changes one before it runs the check. `pgrep` answers the core's read; `ls`, where set, answers `herdr-app ls` in place of the spaces.
  const script = {
    pgrep: { status: 0, stdout: '4242\n', stderr: '' },
    /** @type {{ status: number, stdout: string, stderr: string } | undefined} */
    ls: undefined,
    environment: { status: 0, stdout: managerEnvironment, stderr: '' },
  };
  const calls = [];
  const f = {
    root, repository, home, config, file, script, calls,
    spaces: [space('s1', repository, [SHELL_TAB, COORDINATOR_TAB]), space('s2', OTHER_FOLDER, [{ id: 't3', name: 'shell' }])],
    // The layout the window shows, as `herdr-app status` reports it and `herdr-app do layout.switch` sets it.
    layout: 'main',
    /** @type {{ status: number | null, stdout: string, stderr: string, signal?: string }[]} */
    opens: [],
    machine: {
      platform: 'linux',
      account,
      /** @param {string} command @param {string[]} args @param {{ env?: object, cwd?: string }} [options] */
      run(command, args, { env, cwd } = {}) {
        const name = basename(command);
        calls.push({ name, command, args, env, cwd });
        if (name === 'git') return spawnSync(command, args, { encoding: 'utf8', env: gitEnvironment() });
        if (name === 'pgrep') return script.pgrep;
        if (name === 'herdr-app' && args.join(' ') === 'ls') return script.ls ?? { status: 0, stdout: JSON.stringify({ spaces: f.spaces }), stderr: '' };
        if (name === 'herdr-app' && args.join(' ') === 'status') return { status: 0, stdout: JSON.stringify({ layout: f.layout, errors: [] }), stderr: '' };
        if (name === 'herdr-app' && args.length === 4 && args.slice(0, 3).join(' ') === 'do layout.switch --name') {
          f.layout = args[3];
          return { status: 0, stdout: '', stderr: '' };
        }
        if (command === process.execPath) {
          const scripted = f.opens.shift();
          if (scripted) return scripted;
          const own = f.spaces.find((entry) => entry.folder === repository && entry.machine === null);
          assert.ok(own, 'the fixture has no project space to open the coordinator in');
          const tab = own.tabs.find((entry) => entry.name === 'Coordinator');
          if (tab) return { status: 5, stdout: `The Coordinator tab ${tab.id} is already open in space ${own.id}; use it.\n`, stderr: '' };
          own.tabs.push({ id: 't9', name: 'Coordinator' });
          return { status: 0, stdout: `Coordinator opened in space ${own.id}.\n`, stderr: '' };
        }
        if (name === 'systemctl' && args.join(' ') === '--user show-environment') return script.environment;
        return { status: 1, stdout: '', stderr: `unscripted ${name} ${args.join(' ')}` };
      },
    },
  };
  return f;
}

async function check(f) {
  const lines = [];
  const status = await runHerdrCheck({
    target: f.repository,
    env: { HERDR_APP_HOME: f.home },
    machine: f.machine,
    log: (line) => lines.push(line),
  });
  return { status, lines };
}

const stepsOf = (lines) => lines.map((line) => line.slice(0, line.indexOf(':')));

// The cause of a `<step>: <state> (<cause>); <fix>` line whose fix is fixed text.
function causeOf(line, step, state, fix) {
  const head = `${step}: ${state} (`;
  const tail = `); ${fix}`;
  assert.ok(line?.startsWith(head) && line.endsWith(tail), `${step} line was ${JSON.stringify(line)}`);
  const cause = line.slice(head.length, line.length - tail.length);
  assert.ok(cause.length > 0, `${step} line names no cause`);
  return cause;
}

test('herdr-check reports every step done where the core runs, the panel lists the repository and the coordinator is open in the project\'s space', async (t) => {
  const f = fixture(t);
  const { status, lines } = await check(f);
  assert.deepEqual(lines, ['core: done', 'panel: done', 'coordinator: done', 'notifications: on']);
  assert.equal(status, 0);
  const uid = String(f.machine.account.uid);
  const pgrep = f.calls.filter((call) => call.name === 'pgrep').map((call) => call.args);
  assert.deepEqual(pgrep, [['-u', uid, '-x', 'herdr-core']]);
  const systemctl = f.calls.filter((call) => call.name === 'systemctl').map((call) => call.args.join(' '));
  assert.ok(systemctl.every((args) => args === '--user show-environment'), JSON.stringify(systemctl));
  const herdrApp = f.calls.filter((call) => call.name === 'herdr-app').map((call) => call.args);
  assert.deepEqual(herdrApp, [['ls']]);
  assert.ok(f.calls.every((call) => ['systemctl', 'pgrep', 'git', 'herdr-app'].includes(call.name)), 'the check only reads');
});

test('herdr-check reports each step not done with its cause and fix, notifications off, and a notifications file the scheduler refuses', async (t) => {
  const ANY_FIX = '\\S.*';
  const SETUP = 'run herdr-setup for this repository';
  const noCore = fixture(t);
  noCore.script.pgrep = { status: 1, stdout: '', stderr: '' };
  let result = await check(noCore);
  assert.equal(result.status, 1);
  assert.deepEqual(stepsOf(result.lines), STEPS);
  assert.match(result.lines[0], new RegExp(`^core: not done \\(.*herdr-core.*\\); ${ANY_FIX}$`));
  assert.deepEqual(result.lines.slice(1), ['panel: done', 'coordinator: done', 'notifications: on']);

  const elsewhere = fixture(t, { repositories: ['/elsewhere/other-repository'] });
  result = await check(elsewhere);
  assert.equal(result.status, 1);
  assert.deepEqual(stepsOf(result.lines), STEPS);
  assert.equal(result.lines[0], 'core: done');
  assert.ok(result.lines[1].startsWith('panel: not done (') && result.lines[1].includes(elsewhere.repository), result.lines[1]);
  assert.match(result.lines[1], new RegExp(`\\); ${ANY_FIX}$`));
  assert.deepEqual(result.lines.slice(2), ['coordinator: done', 'notifications: on']);

  // Only a local space whose folder is the root is the project's: a remote one or another folder's tab does not count.
  /** @type {{ label: string, spaces: (root: string) => ReturnType<typeof space>[], line: (root: string) => string }[]} */
  const coordinatorCases = [
    { label: 'no space', spaces: () => [space('s2', OTHER_FOLDER, [SHELL_TAB])], line: (root) => `coordinator: not done (no Herdr space has folder ${root}); ${SETUP}` },
    { label: 'no tab', spaces: (root) => [space('s1', root, [SHELL_TAB])], line: () => `coordinator: not done (space s1 has no Coordinator tab); ${SETUP}` },
    { label: 'remote tab', spaces: (root) => [space('s3', root, [COORDINATOR_TAB], 'laptop')], line: (root) => `coordinator: not done (no Herdr space has folder ${root}); ${SETUP}` },
    { label: 'other folder tab', spaces: (root) => [space('s1', root, [SHELL_TAB]), space('s2', OTHER_FOLDER, [COORDINATOR_TAB])], line: () => `coordinator: not done (space s1 has no Coordinator tab); ${SETUP}` },
    { label: 'two local spaces', spaces: (root) => [space('s1', root, [COORDINATOR_TAB]), space('s4', root, [SHELL_TAB])], line: (root) => `coordinator: not done (Herdr spaces s1, s4 all have folder ${root}); close all but one, then rerun herdr-check` },
  ];
  for (const { label, spaces, line } of coordinatorCases) {
    const f = fixture(t);
    f.spaces = spaces(f.repository);
    result = await check(f);
    assert.equal(result.status, 1, label);
    assert.deepEqual(result.lines, ['core: done', 'panel: done', line(f.repository), 'notifications: on'], label);
  }

  const empty = fixture(t, { notifications: '{}' });
  result = await check(empty);
  assert.equal(result.status, 1);
  assert.deepEqual(stepsOf(result.lines), STEPS);
  causeOf(result.lines[3], 'notifications', 'not done', `correct \`${empty.file}\` as herdr-setup step 5 says`);
  assert.deepEqual(result.lines.slice(0, 3), ['core: done', 'panel: done', 'coordinator: done']);

  const missing = fixture(t, { notifications: 'missing' });
  result = await check(missing);
  assert.equal(result.status, 0, 'notifications off is not a failure');
  assert.deepEqual(result.lines, ['core: done', 'panel: done', 'coordinator: done', 'notifications: off']);
});

test('herdr-check reports a step it cannot read as unavailable with its fix and exits 4', async (t) => {
  const NOT_PGREP = 'check that pgrep runs, then rerun herdr-check';
  const NOT_MANAGER = 'check that `systemctl --user show-environment` answers from this login, then rerun herdr-check';
  const noPgrep = fixture(t);
  noPgrep.script.pgrep = { status: 2, stdout: '', stderr: 'pgrep: invalid option' };
  let result = await check(noPgrep);
  assert.equal(result.status, 4);
  assert.deepEqual(stepsOf(result.lines), STEPS);
  causeOf(result.lines[0], 'core', 'unavailable', NOT_PGREP);
  assert.deepEqual(result.lines.slice(1), ['panel: done', 'coordinator: done', 'notifications: on']);

  const noManager = fixture(t);
  noManager.script.environment = { status: 1, stdout: '', stderr: 'Failed to connect to bus: No medium found' };
  result = await check(noManager);
  assert.equal(result.status, 4);
  assert.deepEqual(stepsOf(result.lines), STEPS);
  assert.deepEqual(result.lines.slice(0, 3), ['core: done', 'panel: done', 'coordinator: done']);
  causeOf(result.lines[3], 'notifications', 'unavailable', NOT_MANAGER);

  const noHerdrApp = fixture(t);
  noHerdrApp.script.ls = { status: 1, stdout: '', stderr: 'no core answers\n' };
  result = await check(noHerdrApp);
  assert.equal(result.status, 4);
  assert.deepEqual(result.lines, ['core: done', 'panel: done', 'coordinator: unavailable (herdr-app ls failed: no core answers); check that herdr-app answers in this login, then rerun herdr-check', 'notifications: on']);

});

function cli(t, args, env = {}) {
  const folder = temporaryRoot(t);
  return { folder, done: spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: folder, env: { PATH: process.env.PATH, ...env } }) };
}

test('fabraik herdr-check refuses an unknown argument with usage and exit 2', (t) => {
  for (const args of [['--bogus'], ['extra'], ['--target'], ['--target', 'a', '--target', 'b'], ['--repository', 'a']]) {
    const { done } = cli(t, ['herdr-check', ...args]);
    assert.equal(done.status, 2, `${args.join(' ')}: ${done.stdout}${done.stderr}`);
    assert.match(done.stderr, /^usage:/);
    assert.ok(done.stderr.includes('herdr-check [--target <dir>]'), done.stderr);
    assert.equal(done.stdout, '');
  }
  for (const args of [['herdr-check', '--login', 'x'], ['herdr-login', '--target', 'C:\\r'], ['herdr-login', '--login', 'x'], ['herdr-login', '--target', 'C:\\r', '--login', 'x', '--from', 'y'], ['herdr-login', '--target', 'C:\\r', '--login', 'a b']]) {
    const { done } = cli(t, args);
    assert.equal(done.status, 2, `${args.join(' ')}: ${done.stdout}${done.stderr}`);
    assert.match(done.stderr, /^usage:/);
    assert.ok(done.stderr.includes('herdr-login --target <dir> --login <login>'), done.stderr);
    assert.equal(done.stdout, '');
  }
});

test('fabraik herdr-check reports a target that is not a repository top level as unavailable and exits 4', (t) => {
  const root = temporaryRoot(t);
  const bin = join(root, 'bin');
  const marker = join(root, 'machine-read');
  mkdirSync(bin);
  for (const name of ['systemctl', 'pgrep', 'herdr-app']) {
    writeFileSync(join(bin, name), `#!/bin/sh\ntouch '${marker}'\nexit 2\n`, { mode: 0o755 });
  }
  const plain = join(root, 'plain');
  mkdirSync(plain);
  const inside = join(root, 'repository');
  mkdirSync(inside);
  repositoryWith(inside, SETTINGS);
  const sub = join(inside, 'sub');
  mkdirSync(sub);
  const home = join(root, 'no-herdr-home');
  for (const target of [plain, sub]) {
    const done = spawnSync(process.execPath, [CLI, 'herdr-check', '--target', target], { encoding: 'utf8', cwd: root, env: { PATH: `${bin}:${process.env.PATH}`, HERDR_APP_HOME: home } });
    assert.equal(done.status, 4, `${target}: ${done.stdout}${done.stderr}`);
    assert.match(done.stdout, /unavailable/);
    assert.doesNotMatch(done.stdout, /done/);
    assert.equal(done.stderr, '');
  }
  assert.equal(existsSync(marker), false, 'the command read the machine');
});

const CANONICAL = 'zaingulel/fabraik';
const OTHER_REPOSITORIES = ['/srv/first-repository', '/srv/second-repository'];

// The fixture's machine as herdr-setup meets it: the project's space without a Coordinator tab and a gh that answers
// `login`.
function setupFixture(t, /** @type {{ repositories?: string[], settings?: object, notifications?: string, name?: string }} */ { repositories = OTHER_REPOSITORIES, ...options } = {}) {
  const f = fixture(t, { repositories, ...options });
  f.spaces = [space('s1', f.repository, [SHELL_TAB])];
  f.login = 'octocat';
  const read = f.machine.run;
  /** @param {string} command @param {string[]} args @param {{ env?: object, cwd?: string }} [options] */
  f.machine.run = (command, args, options = {}) => {
    if (basename(command) !== 'gh') return read(command, args, options);
    f.calls.push({ name: 'gh', command, args, env: options.env, cwd: options.cwd });
    return { status: 0, stdout: `${f.login}\n`, stderr: '' };
  };
  f.record = join(f.home, 'fabraik-queue', 'machine.json');
  return f;
}

/** @type {(args: string[]) => string} */
const NO_RELEASE = () => { throw new Error('herdr-setup must not fetch a release where a panel exists'); };

async function setup(f, { target = f.repository, env = { HERDR_APP_HOME: f.home }, exec = NO_RELEASE } = {}) {
  const lines = [];
  const status = await runHerdrSetup({
    target,
    env,
    exec,
    machine: f.machine,
    log: (line) => lines.push(line),
  });
  return { status, lines, output: lines.join('\n') };
}

const repositoriesOf = (f) => JSON.parse(readFileSync(f.record, 'utf8')).repositories;
// Each call of the coordinator's command: what it ran and where.
const opensOf = (f) => f.calls.filter((call) => call.command === process.execPath).map(({ command, args, cwd }) => ({ command, args, cwd }));

// The bytes and identity of a file, so a rewrite of the same bytes still shows.
function snapshot(path) {
  if (!existsSync(path)) return null;
  const { ino, mtimeMs } = statSync(path);
  return { data: readFileSync(path, 'utf8'), ino, mtimeMs };
}

// Nothing changed: no coordinator opened, no service folder written, and the panel record as it was.
function assertUnchanged(f, before) {
  assert.deepEqual(opensOf(f), [], 'the coordinator was opened');
  assert.equal(existsSync(join(f.config, 'systemd')), false, 'a service folder was written');
  assert.deepEqual(snapshot(f.record), before, 'the panel record changed');
}

test('herdr-setup keeps every listed repository, adds this one and opens the coordinator, and writes, enables and starts no service', async (t) => {
  const f = setupFixture(t);
  const result = await setup(f);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(repositoriesOf(f), [...OTHER_REPOSITORIES, f.repository]);
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(f.home, 'mods', 'fabraik-queue', name), 'utf8'), data);
  assert.deepEqual(opensOf(f), [{ command: process.execPath, args: [join(f.repository, 'scripts', 'coordinator.mjs'), 'open', '--login', 'octocat'], cwd: f.repository }]);
  assert.ok(result.lines.includes('Coordinator opened in space s1.'), result.output);
  const systemctl = f.calls.filter((call) => call.name === 'systemctl').map((call) => call.args.join(' '));
  assert.ok(systemctl.every((args) => args === '--user show-environment'), JSON.stringify(systemctl));
  assert.equal(existsSync(join(f.config, 'systemd')), false, 'a service folder was written');
});

test('a second herdr-setup changes nothing and exits 3', async (t) => {
  const f = setupFixture(t);
  const first = await setup(f);
  assert.equal(first.status, 0, first.output);
  const before = snapshot(f.record);
  f.calls.length = 0;
  const second = await setup(f);
  assert.equal(second.status, 3, second.output);
  assert.equal(opensOf(f).length, 1, 'the second run asks the coordinator to open once');
  assert.ok(second.lines.includes('The Coordinator tab t9 is already open in space s1; use it.'), second.output);
  assert.deepEqual(snapshot(f.record), before, 'the panel record changed');
});

test('herdr-setup refuses before any change without a live core, with the add-on off on fetched main, in a linked worktree, without the coordinator command, or without a GitHub login', async (t) => {
  const noCore = setupFixture(t);
  noCore.script.pgrep = { status: 1, stdout: '', stderr: '' };
  let before = snapshot(noCore.record);
  let result = await setup(noCore);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /core/);
  assertUnchanged(noCore, before);

  const off = setupFixture(t, { settings: { ...SETTINGS, herdr: false } });
  before = snapshot(off.record);
  result = await setup(off);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /herdr/);
  assertUnchanged(off, before);
  assert.ok(off.calls.every((call) => call.name === 'git'), 'the add-on is judged before any machine read');

  const linked = setupFixture(t);
  const worktree = join(linked.root, 'linked');
  git(linked.repository, 'worktree', 'add', '--quiet', '--detach', worktree);
  before = snapshot(linked.record);
  result = await setup(linked, { target: worktree });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /worktree/);
  assertUnchanged(linked, before);
  assert.ok(linked.calls.every((call) => call.name === 'git'), 'a linked worktree is refused before any machine read');

  const noCommand = setupFixture(t);
  rmSync(join(noCommand.repository, 'scripts', 'coordinator.mjs'));
  before = snapshot(noCommand.record);
  result = await setup(noCommand);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.ok(result.output.includes('this checkout has no scripts/coordinator.mjs'), result.output);
  assert.ok(result.output.includes('bring the root checkout up to date with main, then rerun herdr-setup'), result.output);
  assertUnchanged(noCommand, before);
  assert.ok(noCommand.calls.every((call) => call.name === 'git'), 'the command is looked for before any machine read');

  for (const login of ['', 'x" --account "/elsewhere']) {
    const noLogin = setupFixture(t);
    noLogin.login = login;
    before = snapshot(noLogin.record);
    result = await setup(noLogin);
    assert.equal(result.status, 1, `${JSON.stringify(login)}: ${result.output}`);
    assert.match(result.output, /nothing was changed/);
    assert.ok(result.output.includes('gh gave no GitHub login'), result.output);
    assert.ok(result.output.includes('run gh auth login, then rerun herdr-setup'), result.output);
    assert.ok(!result.output.includes('/elsewhere'), result.output);
    assertUnchanged(noLogin, before);
  }
});

test('herdr-check and herdr-setup name installing Herdr where no herdr-core is on PATH', async (t) => {
  const NOT_INSTALLED = 'Herdr is not installed: no herdr-core on PATH';
  const INSTALL = 'install Herdr and start its core as steps 1 and 2 of the herdr-setup skill say, then rerun';
  const environment = (f, folder) => ({ HERDR_APP_HOME: f.home, PATH: folder });
  const checked = async (f, folder) => {
    const lines = [];
    const status = await runHerdrCheck({ target: f.repository, env: environment(f, folder), machine: f.machine, log: (line) => lines.push(line) });
    return { status, lines };
  };

  const absent = fixture(t);
  absent.script.pgrep = { status: 1, stdout: '', stderr: '' };
  const emptyFolder = join(absent.root, 'empty-path');
  mkdirSync(emptyFolder);
  let result = await checked(absent, emptyFolder);
  assert.equal(result.status, 1);
  assert.equal(result.lines[0], `core: not done (${NOT_INSTALLED}); ${INSTALL} herdr-check`);

  const installed = fixture(t);
  installed.script.pgrep = { status: 1, stdout: '', stderr: '' };
  const binFolder = join(installed.root, 'bin');
  mkdirSync(binFolder);
  writeFileSync(join(binFolder, 'herdr-core'), '#!/bin/sh\n');
  chmodSync(join(binFolder, 'herdr-core'), 0o755);
  result = await checked(installed, binFolder);
  assert.equal(result.status, 1);
  assert.equal(result.lines[0], 'core: not done (no herdr-core process runs for fixture); start Herdr from the graphical session, then rerun herdr-check');

  const none = setupFixture(t);
  none.script.pgrep = { status: 1, stdout: '', stderr: '' };
  const noneFolder = join(none.root, 'empty-path');
  mkdirSync(noneFolder);
  const before = snapshot(none.record);
  const refused = await setup(none, { env: environment(none, noneFolder) });
  assert.equal(refused.status, 1, refused.output);
  assert.match(refused.output, /nothing was changed/);
  assert.ok(refused.output.includes(NOT_INSTALLED), refused.output);
  assert.ok(refused.output.includes(`${INSTALL} herdr-setup`), refused.output);
  assertUnchanged(none, before);
});

test('herdr-setup undoes its panel change when the coordinator does not open', async (t) => {
  const failures = [
    { label: 'open 1', answer: { status: 1, stdout: 'Coordinator not opened: herdr-app could not open it: no space s1\n', stderr: '' }, line: 'Coordinator not opened: herdr-app could not open it: no space s1' },
    { label: 'open 3', answer: { status: 3, stdout: 'Coordinator not opened: the Herdr add-on is off on fetched main\n', stderr: '' }, line: 'Coordinator not opened: the Herdr add-on is off on fetched main' },
    { label: 'stderr only', answer: { status: 1, stdout: '', stderr: 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module \'/missing/scripts/lib/coordinator.mjs\'\n' }, line: 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module \'/missing/scripts/lib/coordinator.mjs\'' },
  ];
  for (const { label, answer, line } of failures) {
    const f = setupFixture(t);
    f.opens = [answer];
    const before = readFileSync(f.record, 'utf8');
    const result = await setup(f);
    assert.equal(result.status, 1, `${label}: ${result.output}`);
    assert.equal(opensOf(f).length, 1, label);
    const refused = result.lines.find((entry) => entry.includes('opening the coordinator'));
    assert.ok(refused?.includes(line), `${label}: ${result.output}`);
    assert.equal(readFileSync(f.record, 'utf8'), before, `${label}: the panel record was not restored`);
  }

  const killed = setupFixture(t);
  killed.opens = [{ status: null, signal: 'SIGTERM', stdout: '', stderr: '' }];
  const before = readFileSync(killed.record, 'utf8');
  const result = await setup(killed);
  assert.equal(result.status, 4, result.output);
  assert.equal(readFileSync(killed.record, 'utf8'), before, 'the panel record was not restored');

  // The first install switches to the Fabraik layout. Undo returns to the previous layout before removing its files.
  const installed = setupFixture(t);
  const paths = panelPaths(installed.home);
  rmSync(paths.panel, { recursive: true });
  rmSync(paths.state, { recursive: true });
  const shipped = herdrShipped(installed.home);
  const release = { tag: '0.1.0-fixture.1', id: 10, assetId: 100 };
  const { digest, exec } = panelReleaseExec(release);
  writeFileSync(join(installed.repository, '.agents', 'factory-manifest.json'), `${JSON.stringify({ canonical: CANONICAL, entries: [], release: { ...release, digest } }, null, 2)}\n`);
  installed.opens = [failures[0].answer];
  const run = installed.machine.run;
  let observedOpen = false;
  let invalidInstall;
  installed.machine.run = (command, args, options) => {
    if (command === process.execPath && args[1] === 'open') {
      observedOpen = true;
      // Send back the fixture's coordinator failure even when the installed bytes are wrong, so rollback still runs.
      try {
        assertAgentsFiles(join(installed.home, AGENTS_PATH));
        const layout = JSON.parse(readFileSync(paths.layout, 'utf8'));
        assert.deepEqual(layout.children.filter((node) => node.id === 'agents' || ['agents', 'fabraik-agents'].includes(node.content?.mod)), [
          { id: 'agents', type: 'block', size: { weight: 1 }, min: 90, content: { mod: 'fabraik-agents' } },
        ]);
      } catch (error) {
        invalidInstall = error;
      }
    }
    return run(command, args, options);
  };
  const undone = await setup(installed, { exec });
  assert.equal(undone.status, 1, undone.output);
  assert.match(undone.output, /rolled back \(opening the coordinator failed/);
  for (const path of [paths.panel, paths.record, paths.state, paths.tabs, paths.spaces, paths.layout, ...agentsDestinations(paths)]) {
    assert.equal(existsSync(path), false, `${path} was left behind`);
  }
  for (const [path, data] of Object.entries(shipped)) assert.equal(readFileSync(path, 'utf8'), data, `${path} changed`);
  const herdrApp = installed.calls.filter((call) => call.name === 'herdr-app').map((call) => call.args.join(' '));
  assert.deepEqual(herdrApp.filter((args) => args.startsWith('do layout.switch')), ['do layout.switch --name fabraik', 'do layout.switch --name main']);
  assert.ok(herdrApp.includes('status') && herdrApp.indexOf('status') < herdrApp.indexOf('do layout.switch --name fabraik'), `the shown layout is read before the install: ${JSON.stringify(herdrApp)}`);
  assert.equal(installed.layout, 'main');
  assert.equal(observedOpen, true);
  if (invalidInstall) throw invalidInstall;
});

test('ANTI-REGRESSION: Herdr setup rollback preserves Agents files added after install', async (t) => {
  const f = setupFixture(t);
  const paths = panelPaths(f.home);
  rmSync(paths.panel, { recursive: true });
  rmSync(paths.state, { recursive: true });
  herdrShipped(f.home);
  const release = { tag: '0.1.0-fixture.1', id: 10, assetId: 100 };
  const { digest, exec } = panelReleaseExec(release);
  writeFileSync(join(f.repository, '.agents', 'factory-manifest.json'), `${JSON.stringify({ canonical: CANONICAL, entries: [], release: { ...release, digest } }, null, 2)}\n`);
  f.opens = [{ status: 1, stdout: 'Coordinator not opened: herdr-app could not open it: no space s1\n', stderr: '' }];
  const previousLayout = f.layout;
  const userFile = join(paths.agents, 'local-notes.txt');
  const userBytes = 'User bytes added after installation.\n';
  const run = f.machine.run;
  let injected = false;
  f.machine.run = (command, args, options) => {
    if (command === process.execPath && args[1] === 'open') {
      assertAgentsFiles(paths.agents);
      assert.equal(f.layout, 'fabraik');
      writeFileSync(userFile, userBytes, { flag: 'wx' });
      injected = true;
    }
    return run(command, args, options);
  };

  const result = await setup(f, { exec });
  assert.equal(injected, true, result.output);
  assert.equal(snapshot(userFile)?.data, userBytes, 'setup rollback removed or changed the user file');
  assert.equal(f.layout, previousLayout);
  assert.equal(result.status, 4, result.output);
  const incomplete = result.lines.find((line) => line.startsWith('herdr-setup: incomplete (opening the coordinator failed:'));
  assert.ok(incomplete?.includes(paths.agents) || incomplete?.includes(JSON.stringify(paths.agents).slice(1, -1)), result.output);
});

test('ANTI-REGRESSION: Herdr setup preserves changed sheet dependencies during rollback', async (t) => {
  const f = setupFixture(t);
  const paths = panelPaths(f.home);
  rmSync(paths.panel, { recursive: true });
  rmSync(paths.state, { recursive: true });
  herdrShipped(f.home);
  const shipped = writeSheetStock(f.home);
  const release = { tag: '0.1.0-fixture.1', id: 10, assetId: 100 };
  const { digest, exec } = panelReleaseExec(release);
  writeFileSync(join(f.repository, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical: CANONICAL, entries: [], release: { ...release, digest } }));
  f.opens = [{ status: 1, stdout: 'Coordinator not opened: herdr-app could not open it: no space s1\n', stderr: '' }];
  const previousLayout = f.layout;
  const changed = [
    { folder: paths.tabs, path: join(paths.tabs, 'sidebar.js'), bytes: '// Tabs dependency edited after installation.\n' },
    { folder: paths.spaces, path: join(paths.spaces, 'sidebar.js'), bytes: '// Spaces dependency edited after installation.\n' },
  ];
  const run = f.machine.run;
  let injected = false;
  f.machine.run = (command, args, options) => {
    if (command === process.execPath && args[1] === 'open') {
      assert.equal(f.layout, 'fabraik');
      assert.deepEqual(readdirSync(paths.agents).sort(), ['agents.js', 'main.js', 'menus.js', 'mod.json', 'sidebar.js', 'spaces.js']);
      for (const { path, bytes } of changed) {
        assert.equal(readFileSync(path, 'utf8'), shipped['mods/sheet-tabs/sidebar.js']);
        writeFileSync(path, bytes);
      }
      injected = true;
    }
    return run(command, args, options);
  };

  const result = await setup(f, { exec });
  assert.equal(injected, true, result.output);
  assert.equal(result.status, 4, result.output);
  assert.equal(f.layout, previousLayout);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === 'herdr-app' && args[1] === 'layout.switch').map(({ args }) => args), [
    ['do', 'layout.switch', '--name', 'fabraik'], ['do', 'layout.switch', '--name', previousLayout],
  ]);
  const incomplete = result.lines.find((line) => line.startsWith('herdr-setup: incomplete (opening the coordinator failed:'));
  assert.ok(incomplete, result.output);
  for (const { folder, path, bytes } of changed) {
    assert.ok(incomplete.includes(folder) || incomplete.includes(JSON.stringify(folder).slice(1, -1)), result.output);
    assert.equal(readFileSync(path, 'utf8'), bytes);
  }
  for (const path of [paths.agents, paths.panel, paths.record, paths.layout, ...paths.staging]) {
    assert.equal(existsSync(path), false, path + ' was left behind');
  }
  for (const [path, bytes] of Object.entries(shipped)) assert.equal(readFileSync(join(f.home, path), 'utf8'), bytes);
});

test('herdr-setup reports incomplete when the coordinator opened but the check does not find it', async (t) => {
  const f = setupFixture(t);
  f.opens = [{ status: 0, stdout: 'Coordinator opened in space s1.\n', stderr: '' }];
  const result = await setup(f);
  assert.equal(result.status, 4, result.output);
  assert.ok(result.lines.includes('coordinator: not done (space s1 has no Coordinator tab); run herdr-setup for this repository'), result.output);
  assert.deepEqual(repositoriesOf(f), [...OTHER_REPOSITORIES, f.repository]);
});

// Runs setup while writing `path` through node:fs creates it with part of its data and then fails as a full disk
// does; resyncing the builtin's named exports makes the modules' own `writeFileSync` imports see the change.
async function setupWithFailedWrite(t, f, path, options = {}, observe = () => {}) {
  const write = fileSystem.writeFileSync;
  const failing = t.mock.method(fileSystem, 'writeFileSync', (file, data, writeOptions) => {
    if (file !== path) return write(file, data, writeOptions);
    observe();
    write(file, String(data).slice(0, 8), writeOptions);
    throw Object.assign(new Error(`ENOSPC: no space left on device, write '${file}'`), { code: 'ENOSPC' });
  });
  syncBuiltinESMExports();
  try {
    return await setup(f, options);
  } finally {
    failing.mock.restore();
    syncBuiltinESMExports();
  }
}

test('herdr-setup removes a panel record file it could not finish writing and reports the rollback', async (t) => {
  const recordFails = setupFixture(t);
  const stagedRecord = `${recordFails.record}.new`;
  const before = snapshot(recordFails.record);
  let result = await setupWithFailedWrite(t, recordFails, stagedRecord);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /rolled back/);
  assert.equal(existsSync(stagedRecord), false, 'the staged panel record was left behind');
  assertUnchanged(recordFails, before);
  result = await setup(recordFails);
  assert.equal(result.status, 0, result.output);
});

const AGENTS_PATH = 'mods/fabraik-agents';

const agentsDestinations = (paths) => [join(paths.mods, 'fabraik-agents'), join(paths.state, 'agents-new'), join(paths.state, 'agents-old')];

const agentsFiles = (path) => ['mod.json', 'main.js'].map((name) => {
  const file = join(path, name);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
});

function assertAgentsFiles(path, [mod, main] = agentsFiles(path)) {
  assert.ok(mod && main, 'the derived Agents mod.json and main.js are missing at ' + path);
  assert.deepEqual(JSON.parse(mod), { place: 'none', title: 'Agents', focusable: true });
  assert.notEqual(main, AGENTS_TEXT, 'the derived Agents module is still stock');
}

// Keep the stock derivation anchors in a runnable subset for setup and rollback tests.
const AGENTS_TEXT = [
  "import { View, div, image, svg } from \"gpui-kit\";\n",
  "import { v_flex, h_flex } from \"gpui-base\";\n",
  "import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout } from \"herdr\";\n",
  "\n",
  "export default class Agents extends View {\n",
  "  init(_props, cx) {\n",
  "    if (props()?.sortMenu) return;\n",
  "  }\n",
  "\n",
  "  subRow(t, s, shown, compact) {\n",
  "    const k = s.t;\n",
  "    const st = k.status;\n",
  "    const on = k.address === shown;\n",
  "    return h_flex()\n",
  "      .id(`sub-${k.address}`)\n",
  "      .child(div().text_color(on ? t.foreground : t.muted).child(k.name))\n",
  "      .child(this.status(t, { status: st }, compact));\n",
  "  }\n",
  "\n",
  "  status(t, a, compact = false) {\n",
  "    return div().text_color(t.foreground).child(a.status);\n",
  "  }\n",
  "\n",
  "  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.\n",
  "  tree(all, addr, lead = []) {\n",
  "    const kids = all.filter((k) => k.parent === addr && k.state === \"live\");\n",
  "    return kids.flatMap((k, i) => {\n",
  "      const last = i === kids.length - 1;\n",
  "      return [\n",
  "        { t: k, lines: [...lead, last ? \"└\" : \"├\"] },\n",
  "        ...this.tree(all, k.address, [...lead, last ? \"\" : \"│\"]),\n",
  "      ];\n",
  "    });\n",
  "  }\n",
  "\n",
  "  render(cx) {\n",
  "    const t = theme();\n",
  "    const collapsed = layout().children[0].size.px < 160;\n",
  "    let list = agents();\n",
  "    const all = terminals();\n",
  "    const shown = focused()?.agent;\n",
  "    const byPriority = false;\n",
  "    const withKids = (a, i) => {\n",
  "      const subs = collapsed ? [] : this.tree(all, a.address);\n",
  "      const r = row(a, i, subs);\n",
  "      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];\n",
  "    };\n",
  "\n",
  "    const row = (a, i, subs = []) => {\n",
  "      if (collapsed) {\n",
  "        return h_flex()\n",
  "          .id(`ag-${a.address}`)\n",
  "          .on_click(() => run(\"pane.focus\", { pane: a.pane }))\n",
  "          .child(div().child(String(i + 1)))\n",
  "          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));\n",
  "      }\n",
  "      const isPinned = a.pinned;\n",
  "      return h_flex()\n",
  "        .id(`ag-${a.address}`)\n",
  "        .on_click(() => run(\"pane.focus\", { pane: a.pane }))\n",
  "        .child(div().text_color(t.foreground).child(a.tab_name))\n",
  "        .child(this.status(t, a, byPriority && !isPinned));\n",
  "    };\n",
  "    const rows = list.flatMap(withKids);\n",
  "    return v_flex()\n",
  "      .when(!collapsed, (el) => el.child(div()\n",
  "                .id(\"ag-sort\")\n",
  "                .on_click(() => openOverlay({ mod: \"agents\", kind: \"popup\", width: 200, height: 140, props: { sortMenu: true } }))\n",
  "                .child(\"Sort agents\")))\n",
  "      .child(v_flex().id(\"ag-list\").children(rows));\n",
  "  }\n",
  "}\n",
].join('');

// Stock Herdr files cut to the lines and nodes the installer derives from.
function herdrShipped(home) {
  // Complete modules: a receiver and a tail close the quoted fragments.
  const tabs = [
    'function tabs() {\n',
    '    const enabled = shared("workspace.panels") ?? ["files", "changes"];\n',
    '    return h_flex()\n',
    '      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))\n',
    ';\n}\n',
  ].join('');
  const layout = { id: 'root', type: 'row', children: [
    { id: 'tabs', type: 'block', content: { mod: 'tabs' } },
    { id: 'spaces', type: 'block', content: { mod: 'spaces' } },
    { id: 'agents', type: 'block', size: { weight: 1 }, min: 90, content: { mod: 'agents' } },
    { id: 'panel-body', type: 'stack', active: 'files', children: [{ id: 'files', type: 'block', content: { mod: 'files' } }] },
  ] };
  const files = {
    [join(home, 'mods', 'tabs', 'main.js')]: tabs,
    [join(home, 'mods', 'tabs', 'mod.json')]: '{ "place": "none", "title": "Tabs" }\n',
    [join(home, 'mods', 'spaces', 'main.js')]: [
      'import { View, div, svg } from "gpui-kit";\n',
      'function spaces() {\n  return h_flex()\n',
      '          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child([...w.name][0]?.toUpperCase() ?? "?")))\n',
      ';\n}\n',
    ].join(''),
    [join(home, 'mods', 'spaces', 'mod.json')]: '{ "place": "none", "title": "Spaces" }\n',
    [join(home, 'mods', 'agents', 'main.js')]: AGENTS_TEXT,
    [join(home, 'mods', 'agents', 'mod.json')]: '{ "place": "none", "title": "Agents" }\n',
    [join(home, 'layouts', 'main.json')]: `${JSON.stringify(layout, null, 2)}\n`,
  };
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
  }
  return files;
}

// An immutable release carrying only the queue panel, served at the GitHub boundary: its two attestation forms and its reads.
function panelReleaseExec(release, { canonical = CANONICAL, panel = PANEL_FILES } = {}) {
  const files = Object.entries(panel).map(([name, data]) => [`.agents/herdr/fabraik-queue/${name}`, data]);
  const payload = { format: 1, tag: release.tag, renderer: 1, decisions: ['Install the queue panel.'], requiredSettings: [],
    manifest: { canonical, entries: files.map(([path, data]) => ({ path, sha256: sha256(data) })) },
    files: files.map(([path, data]) => ({ path, base64: Buffer.from(data).toString('base64') })) };
  const bytes = JSON.stringify(payload);
  const metadata = { id: release.id, url: `https://api.github.com/repos/${canonical}/releases/${release.id}`, tag_name: release.tag, immutable: true, draft: false, prerelease: true, published_at: '2026-01-01T00:00:00Z',
    assets: [{ id: release.assetId, url: `https://api.github.com/repos/${canonical}/releases/assets/${release.assetId}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(bytes), digest: `sha256:${sha256(bytes)}` }] };
  /** @type {Record<string, string>} */
  const replies = { [`repos/${canonical}/releases/tags/${release.tag}`]: JSON.stringify(metadata), [`repos/${canonical}/releases/assets/${release.assetId}`]: bytes };
  const repo = ['--repo', `github.com/${canonical}`];
  const is = (/** @type {string[]} */ args, /** @type {string[]} */ form) => args.length === form.length && form.every((part, index) => part === args[index]);
  return { bytes, metadata, digest: metadata.assets[0].digest, exec: (/** @type {string[]} */ args) => {
    if (is(args, ['release', 'verify', release.tag, ...repo, '--format', 'json'])) {
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: `pkg:github/${canonical}@${release.tag}`, digest: { sha1: 'a'.repeat(40) } }] } } });
    }
    if (is(args, ['release', 'verify-asset', release.tag, args[3], ...repo]) && isAbsolute(args[3]) && /[\\/]fabraik-release\.json$/.test(args[3])) {
      if (sha256(readFileSync(args[3])) !== sha256(bytes)) throw new Error('asset digest differs from the attested digest');
      return '';
    }
    assert.ok(Object.hasOwn(replies, args[1]), `unexpected gh call ${args.join(' ')}`);
    return replies[args[1]];
  } };
}

test('ANTI-REGRESSION: automatic panel setup requires the installed release receipt', async (t) => {
  const canonical = 'merzalimited/fabraik';
  const tag = '0.1.0-fixture.1';
  const publicIdentity = { tag, id: 41, assetId: 401 };
  const publicPanel = { ...PANEL_FILES, 'queue.mjs': 'export const COLLECTOR_FORMAT = 2;\n' };
  const proof = panelReleaseExec(publicIdentity, { canonical, panel: publicPanel });
  const receipt = { ...publicIdentity, digest: `sha256:${sha256(proof.bytes)}` };
  const legacy = panelReleaseExec({ tag, id: 10, assetId: 100 });
  const tagUrl = 'https://api.github.com/repos/merzalimited/fabraik/releases/tags/0.1.0-fixture.1';
  const assetUrl = 'https://api.github.com/repos/merzalimited/fabraik/releases/assets/401';
  const responses = { [tagUrl]: JSON.stringify(proof.metadata), [assetUrl]: proof.bytes };
  const fetchCalls = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = String(input);
    const { method, credentials, redirect } = options ?? {};
    fetchCalls.push({ url, method, credentials, redirect, headers: Object.fromEntries(new Headers(options?.headers)) });
    assert.ok(Object.hasOwn(responses, url), `unexpected fetch invocation: ${url}`);
    return new Response(responses[url]);
  });
  const publicCalls = [
    { url: tagUrl, method: 'GET', credentials: 'omit', redirect: 'error',
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' } },
    { url: assetUrl, method: 'GET', credentials: 'omit', redirect: 'manual',
      headers: { accept: 'application/octet-stream', 'x-github-api-version': '2026-03-10' } },
  ];
  const attestationCalls = [
    ['release', 'verify', tag, '--repo', `github.com/${canonical}`, '--format', 'json'],
    ['release', 'verify-asset', tag, '<asset>', '--repo', `github.com/${canonical}`],
  ];
  const mismatch = /(?:receipt|release record).*(?:differs?|mismatch|does not match)|(?:differs?|mismatch|does not match).*(?:receipt|release record)/i;
  const cases = [
    { name: 'release ID differs', onDisk: { ...receipt, id: 42 }, cause: mismatch },
    { name: 'asset ID differs', onDisk: { ...receipt, assetId: 402 }, cause: mismatch },
    { name: 'digest differs', onDisk: { ...receipt, digest: 'sha256:' + '0'.repeat(64) }, cause: mismatch },
    { name: 'invalid disk receipt', onDisk: { ...receipt, digest: 'sha256:broken' }, cause: /invalid release record/i, beforeProof: true },
    { name: 'exact receipt match', onDisk: receipt },
  ];
  const attempts = [];
  for (const example of cases) {
    const f = setupFixture(t);
    const paths = panelPaths(f.home);
    rmSync(paths.panel, { recursive: true });
    rmSync(paths.state, { recursive: true });
    herdrShipped(f.home);
    writeFileSync(join(f.repository, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical, entries: [], release: example.onDisk }));
    adoptManifest(f.repository);
    const legacyCalls = [];
    // Only the proof's own release is attested; every other call reaches the legacy decoy, which must stay unread.
    const result = await setup(f, { exec: (args) => { legacyCalls.push(args[1] === 'verify-asset' ? args.map((arg, at) => at === 3 ? '<asset>' : arg) : args); return args[0] === 'release' ? proof.exec(args) : legacy.exec(args); } });
    const machineRecord = existsSync(paths.record) ? JSON.parse(readFileSync(paths.record, 'utf8')) : null;
    attempts.push({ ...example, result, paths, f, machineRecord, legacyCalls, fetchCalls: fetchCalls.splice(0) });
  }
  // An accepted legacy decoy leaves a usable panel and its wrong receipt on disk.
  assert.deepEqual(attempts.map(({ name, result, paths, machineRecord }) => (
    { name, status: result.status, panel: existsSync(paths.panel), release: machineRecord?.release ?? null }
  )), cases.map(({ name, cause }) => ({ name, status: cause ? 1 : 0, panel: !cause, release: cause ? null : receipt })),
  attempts.map(({ name, result }) => `${name}: ${result.output}`).join('\n'));

  for (const { name, cause, beforeProof, result, paths, f, machineRecord, legacyCalls, fetchCalls: actual } of attempts) {
    assert.deepEqual(legacyCalls, beforeProof ? [] : attestationCalls, name);
    assert.deepEqual(actual, beforeProof ? [] : publicCalls, name);
    if (cause) {
      assert.match(result.output, cause, name);
      assert.equal(existsSync(paths.record), false, name);
      continue;
    }
    assert.deepEqual(readdirSync(paths.panel).sort(), Object.keys(publicPanel).sort());
    for (const [file, data] of Object.entries(publicPanel)) assert.equal(readFileSync(join(paths.panel, file), 'utf8'), data, file);
    const derivedFiles = ['mods/fabraik-tabs/main.js', 'mods/fabraik-tabs/mod.json', 'mods/fabraik-spaces/main.js', 'mods/fabraik-spaces/mod.json',
      'mods/fabraik-agents/main.js', 'mods/fabraik-agents/mod.json', 'layouts/fabraik.json'];
    assert.deepEqual(machineRecord, { format: 2, release: receipt, repositories: [f.repository],
      files: Object.fromEntries(Object.entries(publicPanel).map(([name, data]) => [name, sha256(data)])),
      derived: Object.fromEntries(derivedFiles.map((file) => [file, sha256(readFileSync(join(f.home, file)))])),
    });
  }
});

test('herdr-setup undoes a first panel install that stops part way', async (t) => {
  const f = setupFixture(t);
  const paths = panelPaths(f.home);
  rmSync(paths.mods, { recursive: true });
  rmSync(paths.state, { recursive: true });
  const shipped = herdrShipped(f.home);
  const release = { tag: '0.1.0-fixture.1', id: 10, assetId: 100 };
  const { digest, exec } = panelReleaseExec(release);
  writeFileSync(join(f.repository, '.agents', 'factory-manifest.json'), `${JSON.stringify({ canonical: CANONICAL, entries: [], release: { ...release, digest } }, null, 2)}\n`);
  const [agents, agentsNew, agentsOld] = agentsDestinations(paths);
  let staged;
  const recordNew = paths.staging[2];
  assert.equal(recordNew, join(paths.state, 'machine.json.new'));
  const result = await setupWithFailedWrite(t, f, recordNew, { exec }, () => { staged = agentsFiles(agentsNew); });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /rolled back/);
  for (const path of [paths.panel, paths.record, paths.tabs, paths.spaces, paths.layout, ...paths.staging, agents, agentsNew, agentsOld, paths.state]) assert.equal(existsSync(path), false, `${path} was left behind`);
  for (const [path, data] of Object.entries(shipped)) assert.equal(readFileSync(path, 'utf8'), data, `${path} changed`);
  assert.deepEqual(opensOf(f), []);
  assert.ok(staged, 'the install did not reach the staged-record write');
  assertAgentsFiles(agentsNew, staged);
  assert.deepEqual(paths.staging.slice(-2), [agentsNew, agentsOld]);
});

test('herdr-setup undoes a first panel install that fails before it creates every folder', async (t) => {
  const f = setupFixture(t);
  const paths = panelPaths(f.home);
  rmSync(paths.mods, { recursive: true });
  rmSync(paths.state, { recursive: true });
  const shipped = herdrShipped(f.home);
  const release = { tag: '0.1.0-fixture.1', id: 10, assetId: 100 };
  const { digest, exec } = panelReleaseExec(release);
  writeFileSync(join(f.repository, '.agents', 'factory-manifest.json'), `${JSON.stringify({ canonical: CANONICAL, entries: [], release: { ...release, digest } }, null, 2)}\n`);
  const agentsPaths = agentsDestinations(paths);
  const tabsNew = paths.staging[3];
  assert.equal(tabsNew, join(paths.state, 'tabs-new'));
  let agentsPresentAtFailure;
  const make = fileSystem.mkdirSync;
  const failing = t.mock.method(fileSystem, 'mkdirSync', (path, options) => {
    // The fallback occurs after the state and staged panel folders, and before staging Agents.
    if (path !== tabsNew) return make(path, options);
    agentsPresentAtFailure = agentsPaths.filter(existsSync);
    throw Object.assign(new Error(`ENOSPC: no space left on device, mkdir '${path}'`), { code: 'ENOSPC' });
  });
  syncBuiltinESMExports();
  let result;
  try {
    result = await setup(f, { exec });
  } finally {
    failing.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /rolled back/);
  assert.deepEqual(agentsPresentAtFailure, [], 'Agents was staged before tabs-new');
  for (const path of [paths.state, paths.panel, paths.record, paths.tabs, paths.spaces, paths.layout, ...paths.staging, ...agentsPaths]) assert.equal(existsSync(path), false, `${path} was left behind`);
  for (const [path, data] of Object.entries(shipped)) assert.equal(readFileSync(path, 'utf8'), data, `${path} changed`);
  assert.deepEqual(opensOf(f), []);
});

test('fabraik herdr-setup refuses a target whose fetched main has the Herdr add-on off', (t) => {
  const root = temporaryRoot(t);
  const bin = join(root, 'bin');
  const marker = join(root, 'machine-read');
  mkdirSync(bin);
  for (const name of ['systemctl', 'pgrep', 'gh']) {
    writeFileSync(join(bin, name), `#!/bin/sh\ntouch '${marker}'\nexit 2\n`, { mode: 0o755 });
  }
  const repository = join(root, 'repository');
  mkdirSync(repository);
  repositoryWith(repository, { ...SETTINGS, herdr: false });
  const home = join(root, 'no-herdr-home');
  const done = spawnSync(process.execPath, [CLI, 'herdr-setup', '--target', repository], { encoding: 'utf8', cwd: root, env: { PATH: `${bin}:${process.env.PATH}`, HOME: join(root, 'home'), HERDR_APP_HOME: home } });
  assert.equal(done.status, 1, `${done.stdout}${done.stderr}`);
  assert.match(`${done.stdout}${done.stderr}`, /herdr/);
  assert.equal(existsSync(marker), false, 'the command read or changed the machine');
  assert.equal(existsSync(home), false);
});

test('fabraik herdr-setup refuses a malformed argument with usage and exit 2', (t) => {
  for (const args of [['--bogus'], ['extra'], ['--target'], ['--target', 'a', '--target', 'b'], ['--repository', 'a'], ['--from', 'v1.0.0'], ['--answers', 'a.json']]) {
    const { done } = cli(t, ['herdr-setup', ...args]);
    assert.equal(done.status, 2, `${args.join(' ')}: ${done.stdout}${done.stderr}`);
    assert.match(done.stderr, /^usage:/);
    assert.ok(done.stderr.includes('herdr-setup [--target <dir>]'), done.stderr);
    assert.equal(done.stdout, '');
  }
});

test('herdr-setup undoes only its own panel entry when another repository was added while the coordinator opened', async (t) => {
  const f = setupFixture(t);
  const added = '/srv/third-repository';
  const run = f.machine.run;
  f.machine.run = (command, args, options) => {
    if (command === process.execPath) {
      writePanelRepositories({ home: f.home, repositories: [...OTHER_REPOSITORIES, f.repository, added] });
      return { status: 1, stdout: 'Coordinator not opened: herdr-app could not open it: no space s1\n', stderr: '' };
    }
    return run(command, args, options);
  };
  const result = await setup(f);
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(repositoriesOf(f), [...OTHER_REPOSITORIES, added]);
});

test('herdr-setup names the error line of a coordinator that fails to load', async (t) => {
  const f = setupFixture(t);
  const missing = join(f.repository, 'scripts', 'lib', 'missing.mjs');
  const coordinator = join(f.repository, 'scripts', 'coordinator.mjs');
  const errorLine = `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '${missing}' imported from ${coordinator}`;
  const stderr = [
    'node:internal/modules/esm/resolve:275',
    '    throw new ERR_MODULE_NOT_FOUND(',
    '          ^',
    '',
    errorLine,
    '    at finalizeResolution (node:internal/modules/esm/resolve:275:11)',
    '    at moduleResolve (node:internal/modules/esm/resolve:860:10) {',
    "  code: 'ERR_MODULE_NOT_FOUND',",
    `  url: 'file://${missing}'`,
    '}',
    '',
    'Node.js v26.13.0',
    '',
  ].join('\n');
  f.opens = [{ status: 1, stdout: '', stderr }];
  const result = await setup(f);
  assert.equal(result.status, 1, result.output);
  const refused = result.lines.find((entry) => entry.includes('opening the coordinator'));
  assert.ok(refused?.includes(errorLine), result.output);
  assert.ok(!refused.includes('Node.js v26.13.0'), result.output);
});

test('herdr-setup refuses a checkout whose git folder lies outside it, before any change', async (t) => {
  const f = setupFixture(t);
  git(f.repository, 'init', '--quiet', '--separate-git-dir', join(f.root, 'git-folder'));
  const before = snapshot(f.record);
  const result = await setup(f);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assertUnchanged(f, before);
});

// existing behaviour: herdr-setup sets up only Linux and Windows machines, so a macOS machine is refused after the settings are judged and before any change.
test('herdr-setup refuses a macOS machine before any change', async (t) => {
  const f = setupFixture(t);
  f.machine.platform = 'darwin';
  const before = snapshot(f.record);
  const result = await setup(f);
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(result.lines, ['herdr-setup: refused ("herdr-setup sets up Linux and Windows machines only, not darwin"); nothing was changed; run herdr-setup on the Linux machine that runs Herdr']);
  assertUnchanged(f, before);
  assert.ok(f.calls.every((call) => call.name === 'git'), 'a macOS machine is refused after git reads only, with no other machine read or write');
});

// The Windows machine's recorded answers, copied from the receipts under .claude/worklog (hc server status, hc get).
// Records carry the fixture's own space s1 and tab t2 in their labels and are otherwise as recorded.
const HC_STATUS_LIVE = "{\"core\":{\"id\":\"cb2b6079b13feca695039db9fcf3a32a\",\"name\":\"win-uvlc1vu296k\"},\"finished\":0,\"holder\":{\"current\":true,\"instance\":\"472bea6950fe7ad5184e88e2d51c32c6\",\"pid\":4912,\"terminals\":1},\"holders\":[{\"current\":true,\"instance\":\"472bea6950fe7ad5184e88e2d51c32c6\",\"pid\":4912,\"terminals\":1}],\"installed_by\":null,\"keeps_running_after_logout\":null,\"live\":1,\"logout_linger_user\":null,\"pid\":7220,\"uptime_ms\":120002,\"version\":\"0.1.22\"}\n";
const HC_STATUS_NO_CORE_STDERR = "{\"error\":{\"hint\":\"open Herdr on that Windows machine, or run 'hc server start' there\",\"kind\":\"unavailable\",\"message\":\"the Windows core is not reachable: The system cannot find the file specified. (os error 2)\"}}\n";
const R7_RUNNING = "{\"address\":\"t5\",\"argv\":[\"powershell.exe\",\"-NoExit\",\"-Command\",\"& 'node' 'C:\\\\r\\\\scripts\\\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner' '--model' 'opus' '--effort' 'medium'\"],\"cols\":120,\"created_ms\":1795726188608,\"cwd\":\"C:\\\\Users\\\\tester\",\"die_with_parent\":false,\"exit_code\":null,\"finished_ms\":null,\"foreground\":{\"argv\":[\"C:\\\\Program Files\\\\nodejs\\\\node.exe\",\"C:\\\\r\\\\scripts\\\\coordinator.mjs\",\"launch\",\"--runtime\",\"claude\",\"--login\",\"owner\",\"--model\",\"opus\",\"--effort\",\"medium\"],\"cwd\":\"C:\\\\Users\\\\tester\",\"name\":\"node.exe\",\"pid\":6080},\"identity\":\"ghostty\",\"keep\":true,\"labels\":{\"herdr.seen\":\"0\",\"herdr.space\":\"s1\",\"herdr.tab\":\"t2\",\"where\":\"~ / probe-claude\"},\"name\":null,\"notify\":true,\"parent\":null,\"pid\":5180,\"reason\":null,\"reported\":false,\"rm\":false,\"rows\":33,\"screen\":\"exact\",\"signal\":null,\"state\":\"live\",\"status\":null,\"status_ms\":null,\"template\":null,\"title\":\"claude\",\"turn\":0}\n";
const R7_EXITED = "{\"address\":\"t6\",\"argv\":[\"powershell.exe\",\"-NoExit\",\"-Command\",\"& 'node' 'C:\\\\r\\\\scripts\\\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'\"],\"cols\":120,\"created_ms\":1795726203733,\"cwd\":\"C:\\\\Users\\\\tester\",\"die_with_parent\":false,\"exit_code\":null,\"finished_ms\":null,\"foreground\":{\"argv\":[\"C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe\",\"-NoExit\",\"-Command\",\"& 'node' 'C:\\\\r\\\\scripts\\\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'\"],\"cwd\":\"C:\\\\Users\\\\tester\",\"name\":\"powershell.exe\",\"pid\":3220},\"identity\":\"ghostty\",\"keep\":true,\"labels\":{\"herdr.seen\":\"0\",\"herdr.space\":\"s1\",\"herdr.tab\":\"t2\",\"where\":\"~ / probe-exited\"},\"name\":null,\"notify\":true,\"parent\":null,\"pid\":3220,\"reason\":null,\"reported\":false,\"rm\":false,\"rows\":33,\"screen\":\"exact\",\"signal\":null,\"state\":\"live\",\"status\":null,\"status_ms\":null,\"template\":null,\"title\":\"Administrator: C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe\",\"turn\":0}\n";
const R7C_RESTORED = "{\"address\":\"t1\",\"argv\":[\"powershell.exe\",\"-NoExit\",\"-Command\",\"$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }\"],\"cols\":120,\"created_ms\":1795725665994,\"cwd\":\"C:\\\\Users\\\\tester\",\"die_with_parent\":false,\"exit_code\":null,\"finished_ms\":null,\"foreground\":{\"argv\":[\"C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe\",\"-NoExit\",\"-Command\",\"$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }\"],\"cwd\":\"C:\\\\Users\\\\tester\",\"name\":\"powershell.exe\",\"pid\":5124},\"identity\":\"ghostty\",\"keep\":true,\"labels\":{\"herdr.seen\":\"0\",\"herdr.space\":\"s1\",\"herdr.tab\":\"t2\",\"where\":\"~ / 1\"},\"name\":null,\"notify\":true,\"parent\":null,\"pid\":5124,\"reason\":null,\"reported\":false,\"rm\":false,\"rows\":33,\"screen\":\"exact\",\"signal\":null,\"state\":\"live\",\"status\":null,\"status_ms\":null,\"template\":null,\"title\":\"Administrator: C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe\",\"turn\":0}\n";

// The Run value `restartCommand` fixes, as the reg.exe receipt wrote it: node, this distribution's fabraik.mjs, the
// repository and the login. Its name and key are the plan's: the folder name and the first 8 hex of sha256 of the root.
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const REG_EXE = 'C:\\WINDOWS\\System32\\reg.exe';
const valueName = (root) => `Fabraik coordinator ${win32.basename(root)} ${sha256(root).slice(0, 8)}`;
const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const FABRAIK = 'C:\\fabraik\\scripts\\fabraik.mjs';
const runCommand = (root, fabraik = FABRAIK) => `"${NODE}" "${fabraik}" herdr-login --target "${root}" --login octocat`;
// The logon shim setup writes in the Herdr home's queue folder, its hash record, and the Run data naming only the shim.
const shimOf = (home, root) => join(home, 'fabraik-queue', `logon-${sha256(root).slice(0, 8)}.cmd`);
const shimBytes = (root, fabraik = FABRAIK) => `@chcp 65001 >nul\r\n@setlocal DisableDelayedExpansion\r\n@${runCommand(root, fabraik).replaceAll('%', '%%')}\r\n`;
const runData = (shim) => `"${shim}"`;
// The Run value of the reg.exe receipt: the data the card's `/d` argument wrote.
const RECORDED_DATA = '"C:\\Program Files\\nodejs\\node.exe" "C:\\x y\\fabraik.mjs" herdr-login --target "C:\\x y" --login someone';
// The Run key as `reg export` writes it: a UTF-16LE file with its byte order mark, a version line, the key's heading and
// one line per value, each line ending in CRLF. A value of another type is `hex(n):` bytes continued by a trailing `\`.
const RUN_HEADING = '[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]';
const exportEscaped = (text) => text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
const exportBytes = (lines) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf16le')]);
const exportFile = (...values) => exportBytes(['Windows Registry Editor Version 5.00', '', RUN_HEADING, ...values, '']);
/** One string value, as the export writes it. */
const exportString = (name, data) => `"${exportEscaped(name)}"="${exportEscaped(data)}"`;
/** One expandable string value: `hex(2):` bytes of the data and its terminator, 25 to a line, continued lines indented. */
const exportExpand = (name, data) => {
  const hex = [...Buffer.from(`${data}\0`, 'utf16le')].map((byte) => byte.toString(16).padStart(2, '0'));
  const rows = Array.from({ length: Math.ceil(hex.length / 25) }, (_, row) => hex.slice(row * 25, row * 25 + 25).join(','));
  return `"${exportEscaped(name)}"=hex(2):${rows.join(',\\\r\n  ')}`;
};
const OTHER_RUN_LINES = [
  exportString('OneDrive', '"C:\\Users\\tester\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background'),
  exportExpand('SecurityHealth', '%windir%\\system32\\SecurityHealthSystray.exe'),
];
const EXPORT_DONE = { status: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
// The same success as a Windows installed in German words it.
const EXPORT_DONE_GERMAN = { status: 0, stdout: 'Der Vorgang wurde erfolgreich beendet.\r\n', stderr: '' };
const EXPORT_DENIED = { status: 1, stdout: '', stderr: 'ERROR: Access is denied.\r\n' };
const isExport = (command, args) => command === REG_EXE && args.length === 4 && args[0] === 'export' && args[1] === RUN_KEY && args[3] === '/y';
// What a machine's export does: reg.exe writes `bytes` to the path it was given and answers `done`.
const writeExport = (args, bytes, done = EXPORT_DONE) => {
  writeFileSync(args[2], bytes);
  return done;
};
// Files the export can hold that herdr-check and herdr-setup must refuse, each with the cause the refusal names.
const UNREADABLE_EXPORTS = /** @type {[string, Buffer, RegExp][]} */ ([
  ['empty', Buffer.alloc(0), /did not write UTF-16/],
  ['blank lines', exportBytes(['', '']), /did not list the key/],
  ['garbled', exportFile('Ph\u00f6nix \ufffd\ufffd REG_SZ '), /wrote a line herdr-setup does not read: line 4\b/],
]);
const WINDOWS_STEPS = ['core', 'panel', 'coordinator', 'notifications', 'restart'];
const WINDOWS_LINES = ['core: done', 'panel: done', 'coordinator: done', 'notifications: off (notifications run on Linux only)', 'restart: done'];

// The machine of `fixture` as a Windows one: hc answers `server status` and `get`, reg.exe answers `export`, gh answers
// the login, and `herdr-app ls` and git answer as in `fixture`. Every call is kept in `seen`, which includes the ones
// `fixture` would answer (pgrep, systemctl) so a test can show none was made.
function windows(t, { record = R7_RUNNING, terminal = 't5', name = 'repository' } = {}) {
  const f = fixture(t, { name });
  const base = f.machine.run;
  const tab = { ...COORDINATOR_TAB, terminals: [{ terminal }] };
  f.spaces = [space('s1', f.repository, [SHELL_TAB, tab])];
  f.machine.platform = 'win32';
  Object.assign(f.machine, { node: NODE, fabraik: FABRAIK });
  const env = { HERDR_APP_HOME: f.home, SystemRoot: 'C:\\WINDOWS', APPDATA: 'C:\\Users\\fixture\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\fixture\\AppData\\Local' };
  const win = {
    env,
    /** @type {{ command: string, args: string[], env?: object }[]} */
    seen: [],
    status: /** @type {any} any because a test hands hc an answer of any shape, a missing hc included */ ({ status: 0, stdout: HC_STATUS_LIVE, stderr: '' }),
    records: { [terminal]: record },
    /** The data of the repository's own Run value; undefined leaves it out of the export. */
    own: /** @type {string | undefined} */ (runData(shimOf(f.home, f.repository))),
    /** The export lines of the values after the repository's own. */
    extra: /** @type {() => string[]} */ (() => []),
    /** The answer to `reg export`, given the path it writes to; undefined writes the key's lines to it. */
    export: /** @type {((file: string) => { status: number, stdout: string, stderr: string }) | undefined} */ (undefined),
    done: EXPORT_DONE,
    /** The paths the export was asked to write. */
    exports: /** @type {string[]} */ ([]),
    gh: { status: 0, stdout: 'octocat\n', stderr: '' },
  };
  f.machine.run = (command, args, options = {}) => {
    win.seen.push({ command, args, env: options.env });
    if (command === 'hc' && args.join(' ') === 'server status') return win.status;
    if (command === 'hc' && args[0] === 'get' && args[2] === '--json') {
      return args[1] in win.records ? { status: 0, stdout: win.records[args[1]], stderr: '' } : { status: 1, stdout: '', stderr: `no terminal ${args[1]}` };
    }
    if (isExport(command, args)) {
      win.exports.push(args[2]);
      return win.export ? win.export(args[2]) : writeExport(args, exportFile(...OTHER_RUN_LINES, ...(win.own === undefined ? [] : [exportString(valueName(f.repository), win.own)]), ...win.extra()), win.done);
    }
    if (command === 'gh' && args.join(' ') === 'api user --jq .login') return win.gh;
    return base(command, args, options);
  };
  const shim = shimOf(f.home, f.repository);
  mkdirSync(dirname(shim), { recursive: true });
  writeFileSync(shim, shimBytes(f.repository));
  writeFileSync(`${shim}.sha256`, `${sha256(shimBytes(f.repository))}\n`);
  return { f, win };
}

async function windowsCheck({ f, win }) {
  const lines = [];
  const status = await runHerdrCheck({ target: f.repository, env: win.env, machine: f.machine, log: (line) => lines.push(line) });
  return { status, lines };
}

test('restartCommand quotes node, the distribution\'s fabraik.mjs and the repository around herdr-login and the login', () => {
  assert.equal(restartCommand({ node: 'C:\\Program Files\\nodejs\\node.exe', fabraik: 'C:\\x y\\fabraik.mjs', root: 'C:\\x y', login: 'someone' }), RECORDED_DATA);
  assert.equal(restartCommand({ node: '/n', fabraik: '/f.mjs', root: '/r', login: 'a-b' }), '"/n" "/f.mjs" herdr-login --target "/r" --login a-b');
});

test('herdr-check on Windows prints core, panel, coordinator, notifications and restart, all done, from a live core, a running coordinator and the exact Run value, with no pgrep and no systemctl', async (t) => {
  const m = windows(t);
  const { win } = m;
  const { status, lines } = await windowsCheck(m);
  assert.deepEqual(lines, WINDOWS_LINES);
  assert.equal(status, 0);
  assert.deepEqual(win.seen.filter(({ command }) => command === 'hc').map(({ args }) => args), [['server', 'status'], ['get', 't5', '--json']]);
  assert.deepEqual(win.seen.find(({ command }) => command === 'hc')?.env, win.env, 'hc server status runs under the caller\'s whole environment');
  assert.deepEqual(win.seen.filter(({ command }) => command === REG_EXE).map(({ args }) => args), [['export', RUN_KEY, win.exports[0], '/y']]);
  assert.ok(win.exports[0].startsWith(join(tmpdir(), 'fabraik-run-key-')), win.exports[0]);
  assert.deepEqual(win.seen.filter(({ command }) => command === 'gh').map(({ args }) => args), [['api', 'user', '--jq', '.login']]);
  assert.deepEqual(win.seen.filter(({ command }) => command === 'herdr-app').map(({ args }) => args), [['ls']]);
  assert.ok(win.seen.every(({ command }) => ['git', 'hc', REG_EXE, 'gh', 'herdr-app'].includes(command)), JSON.stringify(win.seen.map(({ command }) => command)));
});

test('herdr-check on Windows reports a missing hc, no Herdr core and an unreadable core answer on the core line, with the other four lines unchanged', async (t) => {
  const NOT_ANSWERING = 'check that hc server status answers, then rerun herdr-check';
  const rest = WINDOWS_LINES.slice(1);
  const run = async (answer) => {
    const m = windows(t);
    m.win.status = answer;
    return windowsCheck(m);
  };

  let result = await run({ status: null, error: Object.assign(new Error('spawnSync hc ENOENT'), { code: 'ENOENT' }) });
  assert.deepEqual(result.lines, ['core: not done (Herdr is not installed: no hc on PATH); install Herdr as step 1 of the herdr-setup skill says, then rerun herdr-check', ...rest]);
  assert.equal(result.status, 1);

  result = await run({ status: 5, stdout: '', stderr: HC_STATUS_NO_CORE_STDERR });
  assert.deepEqual(result.lines, ['core: not done (no Herdr core runs for fixture); open Herdr from the Start menu, then rerun herdr-check', ...rest]);
  assert.equal(result.status, 1);

  for (const [label, answer] of /** @type {[string, unknown][]} */ ([
    ['garbage stdout', { status: 0, stdout: 'hc: not json\n', stderr: '' }],
    ['exit 5 with stderr that is not JSON', { status: 5, stdout: '', stderr: 'hc: something broke\n' }],
    ['exit 5 with another kind', { status: 5, stdout: '', stderr: HC_STATUS_NO_CORE_STDERR.replace('"kind":"unavailable"', '"kind":"denied"') }],
  ])) {
    result = await run(answer);
    assert.equal(result.status, 4, `${label}: ${result.lines.join('\n')}`);
    assert.deepEqual(stepsOf(result.lines), WINDOWS_STEPS, label);
    causeOf(result.lines[0], 'core', 'unavailable', NOT_ANSWERING);
    assert.deepEqual(result.lines.slice(1), rest, label);
  }
});

test('herdr-check on Windows reads the coordinator from its terminal record: the running one is done, the exited and the restored ones are not done', async (t) => {
  for (const [label, terminal, record] of [['exited to its -NoExit shell', 't6', R7_EXITED], ['restored after a restart', 't1', R7C_RESTORED]]) {
    const m = windows(t, { record, terminal });
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 1, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(stepsOf(lines), WINDOWS_STEPS, label);
    assert.match(lines[2], /^coordinator: not done \(.+\); \S/, label);
    assert.deepEqual([...lines.slice(0, 2), ...lines.slice(3)], [...WINDOWS_LINES.slice(0, 2), ...WINDOWS_LINES.slice(3)], label);
    assert.ok(m.win.seen.some(({ command, args }) => command === 'hc' && args.join(' ') === `get ${terminal} --json`), `${label}: the terminal record was read`);
  }
});

test('herdr-check on Windows reports restart not done where the Run value is absent or runs another command, and unavailable where it cannot be read', async (t) => {
  const SETUP = 'run herdr-setup for this repository';
  const NOT_ANSWERING = 'check that reg export of the Run key works, then rerun herdr-check';
  const before = WINDOWS_LINES.slice(0, 4);
  const run = async (setup) => {
    const m = windows(t);
    setup(m);
    return { ...m, ...(await windowsCheck(m)) };
  };

  let result = await run(({ win }) => { win.own = undefined; });
  const name = valueName(result.f.repository);
  assert.deepEqual(result.lines, [...before, `restart: not done (no Run value ${name}); ${SETUP}`]);
  assert.equal(result.status, 1);

  for (const [label, dataFor] of /** @type {[string, (f: { home: string, repository: string }) => string][]} */ ([
    ['the long command setup wrote before the shim', ({ repository }) => runCommand(repository)],
    ['the shim path followed by more', ({ home, repository }) => `${runData(shimOf(home, repository))} --extra`],
  ])) {
    const other = await run(({ f, win }) => { win.own = dataFor(f); });
    const { repository } = other.f;
    assert.deepEqual(other.lines, [...before, `restart: not done (the Run value ${valueName(repository)} runs ${dataFor(other.f)}, not ${runData(shimOf(other.f.home, repository))}); ${SETUP}`], label);
    assert.equal(other.status, 1, label);
  }

  for (const [label, setup] of /** @type {[string, (m: ReturnType<typeof windows>) => void][]} */ ([
    ['reg failing otherwise', ({ win }) => { win.export = () => EXPORT_DENIED; }],
    ['gh failing', ({ win }) => { win.gh = { status: 1, stdout: '', stderr: 'gh: not logged in' }; }],
  ])) {
    const unread = await run(setup);
    assert.equal(unread.status, 4, `${label}: ${unread.lines.join('\n')}`);
    assert.deepEqual(unread.lines.slice(0, 4), before, label);
    if (label === 'gh failing') assert.match(unread.lines[4], /^restart: unavailable \(.+\); \S/, label);
    else causeOf(unread.lines[4], 'restart', 'unavailable', NOT_ANSWERING);
  }
});

test('herdr-check on Windows does not count a core whose pid is zero or negative as running', async (t) => {
  for (const pid of [0, -1]) {
    const m = windows(t);
    m.win.status = { status: 0, stdout: HC_STATUS_LIVE.replace('"pid":7220', `"pid":${pid}`), stderr: '' };
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 4, `pid ${pid}: ${lines.join('\n')}`);
    causeOf(lines[0], 'core', 'unavailable', 'check that hc server status answers, then rerun herdr-check');
    assert.deepEqual(lines.slice(1), WINDOWS_LINES.slice(1), `pid ${pid}`);
  }
});

test('herdr-check on Windows compares the Run value to the expected command exactly, letter case included', async (t) => {
  const m = windows(t);
  const { repository } = m.f;
  const shim = shimOf(m.f.home, repository);
  const data = runData(shim.replace('logon-', 'Logon-'));
  m.win.own = data;
  const { status, lines } = await windowsCheck(m);
  assert.equal(status, 1);
  assert.deepEqual(lines[4], `restart: not done (the Run value ${valueName(repository)} runs ${data}, not ${runData(shim)}); run herdr-setup for this repository`);
});

// new behaviour: the check verifies the logon shim the Run value names against its recorded hash and what setup writes now
const SHIM_FIX = 'run herdr-setup for this repository';
async function shimCheck(t, change) {
  const m = windows(t);
  const shim = shimOf(m.f.home, m.f.repository);
  change(shim, m.f.repository);
  const { status, lines } = await windowsCheck(m);
  assert.equal(status, 1, lines.join('\n'));
  assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4));
  return { shim, line: lines[4] };
}

test('new behaviour: herdr-check on Windows reports restart not done where the logon shim is absent', async (t) => {
  const { shim, line } = await shimCheck(t, (path) => rmSync(path));
  assert.equal(line, `restart: not done (no logon shim at ${quote(shim)}); ${SHIM_FIX}`);
});

test('new behaviour: herdr-check on Windows reports restart not done where the shim\'s recorded hash is absent', async (t) => {
  const { shim, line } = await shimCheck(t, (path) => rmSync(`${path}.sha256`));
  assert.equal(line, `restart: not done (no recorded hash at ${quote(`${shim}.sha256`)}); ${SHIM_FIX}`);
});

test('new behaviour: herdr-check on Windows reports restart not done where the shim was edited after setup', async (t) => {
  const { shim, line } = await shimCheck(t, (path) => writeFileSync(path, `${readFileSync(path, 'utf8')}echo edited\r\n`));
  assert.equal(line, `restart: not done (the logon shim ${quote(shim)} no longer matches the hash ${quote(`${shim}.sha256`)} records); ${SHIM_FIX}`);
});

test('new behaviour: herdr-check on Windows reports restart not done where the shim and its record agree but the shim is not what setup writes now', async (t) => {
  const { shim, line } = await shimCheck(t, (path, repository) => {
    const bytes = `@chcp 65001 >nul\r\n@setlocal DisableDelayedExpansion\r\n@${runCommand(repository, 'C:\\old distribution\\scripts\\fabraik.mjs')}\r\n`;
    writeFileSync(path, bytes);
    writeFileSync(`${path}.sha256`, `${sha256(bytes)}\n`);
  });
  assert.equal(line, `restart: not done (the logon shim ${quote(shim)} differs from the shim herdr-setup writes); ${SHIM_FIX}`);
});

test('new behaviour: herdr-check on Windows compares the shim as bytes, so an invalid byte that decodes to U+FFFD no longer matches the record', async (t) => {
  const m = windows(t, { name: 'bad�folder' });
  const shim = shimOf(m.f.home, m.f.repository);
  const written = readFileSync(shim);
  const at = written.indexOf(Buffer.from([0xef, 0xbf, 0xbd]));
  assert.ok(at >= 0, 'the shim holds no U+FFFD to replace');
  const replacement = Buffer.concat([written.subarray(0, at), Buffer.from([0xff]), written.subarray(at + 3)]);
  writeFileSync(shim, replacement);
  const { status, lines } = await windowsCheck(m);
  assert.equal(status, 1, lines.join('\n'));
  assert.equal(lines[4], `restart: not done (the logon shim ${quote(shim)} no longer matches the hash ${quote(`${shim}.sha256`)} records); ${SHIM_FIX}`);
});

test('herdr-check on Windows reports restart unavailable where the shim or its record cannot be read, exiting 4', async (t) => {
  for (const label of ['shim', 'record']) {
    const m = windows(t);
    const shim = shimOf(m.f.home, m.f.repository);
    const target = label === 'shim' ? shim : `${shim}.sha256`;
    rmSync(target);
    mkdirSync(target);
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 4, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4), label);
    assert.match(lines[4], /^restart: unavailable \(.+\); check that the Herdr home is readable, then rerun herdr-check$/, label);
  }
});

// new behaviour: an exit-0 export that does not hold the key's own heading, or that holds a line herdr-setup cannot read, is unreadable, never an absent value
test('herdr-check on Windows reports restart unavailable where reg export writes an empty, headingless or garbled file', async (t) => {
  for (const [label, bytes, cause] of UNREADABLE_EXPORTS) {
    const m = windows(t);
    m.win.export = (file) => writeExport(['export', RUN_KEY, file, '/y'], bytes);
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 4, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4), label);
    assert.match(lines[4], /^restart: unavailable \(.+\); \S/, label);
    assert.match(lines[4], cause, label);
  }
});

test('herdr-check on Windows reports restart unavailable where gh gives a login that is not a GitHub login', async (t) => {
  for (const login of ['bad login', 'a'.repeat(40)]) {
    const m = windows(t);
    m.win.gh = { status: 0, stdout: `${login}\n`, stderr: '' };
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 4, `${login}: ${lines.join('\n')}`);
    assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4), login);
    causeOf(lines[4], 'restart', 'unavailable', 'run gh auth login, then rerun herdr-check');
  }
});

test('herdr-check on Windows runs reg.exe from the System32 folder of the environment\'s SystemRoot', async (t) => {
  const m = windows(t);
  m.win.env.SystemRoot = 'D:\\Win';
  await windowsCheck(m);
  assert.deepEqual(m.win.seen.filter(({ command }) => /reg\.exe$/.test(command)).map(({ command }) => command), ['D:\\Win\\System32\\reg.exe']);
});

// The Windows machine as herdr-setup meets it: `setupFixture` with reg.exe holding the Run value (absent until a
// `reg add` writes it), hc answering a live core and the running coordinator, and the coordinator's open command
// giving the project's Coordinator tab the running terminal t5.
function windowsSetup(t, options) {
  const f = setupFixture(t, options);
  f.machine.platform = 'win32';
  Object.assign(f.machine, { node: NODE, fabraik: FABRAIK, now: () => 0 });
  const base = f.machine.run;
  const win = {
    env: { HERDR_APP_HOME: f.home, SystemRoot: 'C:\\WINDOWS', APPDATA: 'C:\\Users\\fixture\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\fixture\\AppData\\Local' },
    /** @type {{ command: string, args: string[] }[]} */
    seen: [],
    /** @type {string[][]} */
    adds: [],
    /** @type {string | undefined} */
    value: undefined,
    /** The export lines of the values after the repository's own. */
    extra: /** @type {() => string[]} */ (() => []),
    /** The answer to `reg export` after it wrote the key's lines to its file. */
    done: EXPORT_DONE,
    addResult: /** @type {{ status: number, stdout: string, stderr: string }} */ ({ status: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' }),
  };
  f.machine.run = (command, args, options = {}) => {
    win.seen.push({ command, args });
    if (command === 'hc' && args.join(' ') === 'server status') return { status: 0, stdout: HC_STATUS_LIVE, stderr: '' };
    if (command === 'hc' && args.join(' ') === 'get t5 --json') return { status: 0, stdout: R7_RUNNING, stderr: '' };
    if (isExport(command, args)) return writeExport(args, exportFile(...OTHER_RUN_LINES, ...(win.value === undefined ? [] : [exportString(valueName(f.repository), win.value)]), ...win.extra()), win.done);
    if (command === REG_EXE && args[0] === 'add') {
      win.adds.push(args);
      if (win.addResult.status === 0) win.value = args[7];
      return win.addResult;
    }
    const result = base(command, args, options);
    if (command === process.execPath) {
      const tab = /** @type {object} */ (f.spaces[0].tabs.find(({ name }) => name === 'Coordinator'));
      Object.assign(tab, { id: 't2', terminals: [{ terminal: 't5' }] });
    }
    return result;
  };
  return { f, win };
}

const WINDOWS_COMMANDS = ['git', 'hc', REG_EXE, 'gh', 'herdr-app', process.execPath];

test('herdr-setup on Windows writes the Run value once, after the coordinator opens, and a second run with the value equal exits 3 with no write', async (t) => {
  const { f, win } = windowsSetup(t);
  const shim = shimOf(f.home, f.repository);
  const first = await setup(f, { env: win.env });
  assert.equal(first.status, 0, first.output);
  assert.deepEqual(win.adds, [['add', RUN_KEY, '/v', valueName(f.repository), '/t', 'REG_SZ', '/d', runData(shim), '/f']]);
  const order = win.seen.map(({ command }) => command);
  assert.ok(win.seen.findIndex(({ command, args }) => command === REG_EXE && args[0] === 'add') > order.indexOf(process.execPath), 'the Run value was written before the coordinator opened');
  assert.deepEqual(first.lines.slice(-6, -1), WINDOWS_LINES);
  assert.ok(first.lines.at(-1)?.startsWith('herdr-setup: set up '), first.output);
  assert.ok(win.seen.every(({ command }) => WINDOWS_COMMANDS.includes(command)), JSON.stringify(order));
  const second = await setup(f, { env: win.env });
  assert.equal(second.status, 3, second.output);
  assert.equal(win.adds.length, 1, 'the second run wrote the Run value again');
});

test('new behaviour: herdr-setup on Windows writes the logon shim and its hash record after the coordinator opens and before the Run value, which names only the shim', async (t) => {
  const { f, win } = windowsSetup(t);
  const shim = shimOf(f.home, f.repository);
  const inner = f.machine.run;
  const present = {};
  f.machine.run = (command, args, options = {}) => {
    if (command === process.execPath) present.atOpen = existsSync(shim);
    if (command === REG_EXE && args[0] === 'add') present.atAdd = [existsSync(shim), existsSync(`${shim}.sha256`)];
    return inner(command, args, options);
  };
  const first = await setup(f, { env: win.env });
  assert.equal(first.status, 0, first.output);
  assert.equal(readFileSync(shim, 'utf8'), shimBytes(f.repository));
  assert.equal(readFileSync(`${shim}.sha256`, 'utf8'), `${sha256(shimBytes(f.repository))}\n`);
  assert.deepEqual(present, { atOpen: false, atAdd: [true, true] }, 'the shim and its record were not written between the coordinator opening and the Run value');
  assert.equal(win.adds.length, 1);
  const data = win.adds[0][7];
  assert.equal(data, runData(shim));
  assert.ok(data.length <= 260, `${data.length} characters`);
  assert.ok(!data.includes(FABRAIK) && !data.includes(NODE), data);
  const before = snapshot(shim);
  const record = snapshot(`${shim}.sha256`);
  const second = await setup(f, { env: win.env });
  assert.equal(second.status, 3, second.output);
  assert.equal(win.adds.length, 1, 'the second run wrote the Run value again');
  assert.deepEqual(snapshot(shim), before, 'the second run rewrote the shim');
  assert.deepEqual(snapshot(`${shim}.sha256`), record, 'the second run rewrote the record');
});

test('new behaviour: herdr-setup on Windows doubles each % of a repository path in the logon shim', async (t) => {
  const { f, win } = windowsSetup(t, { name: 'rate%PATH%' });
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  const expected = `@chcp 65001 >nul\r\n@setlocal DisableDelayedExpansion\r\n@${runCommand(f.repository).replaceAll('%', '%%')}\r\n`;
  assert.ok(expected.includes('rate%%PATH%%'), expected);
  assert.equal(readFileSync(shimOf(f.home, f.repository), 'utf8'), expected);
});

test('new behaviour: herdr-setup on Windows writes a shim whose first line is pure ASCII and which holds a non-ASCII repository path as UTF-8', async (t) => {
  const { f, win } = windowsSetup(t, { name: 'café' });
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  const shim = readFileSync(shimOf(f.home, f.repository));
  assert.deepEqual(shim, Buffer.from(shimBytes(f.repository), 'utf8'));
  assert.ok(shim.toString('utf8').includes('café'));
  assert.equal(shim.toString('latin1').split('\r\n')[0], '@chcp 65001 >nul');
});

test('new behaviour: herdr-setup on Windows writes a shim that disables delayed expansion before its command line, keeping a literal ! in the repository path', async (t) => {
  const { f, win } = windowsSetup(t, { name: 'wow!HOME!' });
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  const lines = readFileSync(shimOf(f.home, f.repository), 'utf8').split('\r\n');
  assert.equal(lines[1], '@setlocal DisableDelayedExpansion');
  assert.equal(lines[2], `@${runCommand(f.repository)}`);
  assert.ok(lines[2].includes('wow!HOME!'), lines[2]);
});

for (const destination of ['shim', 'record']) {
  test(`new behaviour: herdr-setup on Windows replaces a symbolic link at the ${destination} path, leaving the file it points at as it was`, async (t) => {
    const { f, win } = windowsSetup(t);
    const shim = shimOf(f.home, f.repository);
    const path = destination === 'shim' ? shim : `${shim}.sha256`;
    const outside = join(f.root, 'outside.txt');
    writeFileSync(outside, 'known bytes');
    mkdirSync(dirname(path), { recursive: true });
    try {
      symlinkSync(outside, path);
    } catch (error) {
      t.skip(`this platform cannot create a symbolic link: ${/** @type {NodeJS.ErrnoException} */ (error).code}`);
      return;
    }
    const result = await setup(f, { env: win.env });
    assert.equal(result.status, 0, result.output);
    assert.equal(readFileSync(outside, 'utf8'), 'known bytes', 'setup wrote through the link');
    assert.equal(lstatSync(path).isSymbolicLink(), false, 'the destination is still a link');
    assert.equal(lstatSync(path).isFile(), true);
    assert.equal(readFileSync(path, 'utf8'), destination === 'shim' ? shimBytes(f.repository) : `${sha256(shimBytes(f.repository))}\n`);
  });
}

test('new behaviour: herdr-setup on Windows restores an edited shim or a removed record, exiting 0 with no further Run value write', async (t) => {
  for (const label of ['an edited shim', 'a removed record']) {
    const { f, win } = windowsSetup(t);
    const shim = shimOf(f.home, f.repository);
    assert.equal((await setup(f, { env: win.env })).status, 0, label);
    const written = readFileSync(shim, 'utf8');
    const recorded = readFileSync(`${shim}.sha256`, 'utf8');
    if (label === 'an edited shim') writeFileSync(shim, 'edited\r\n');
    else rmSync(`${shim}.sha256`);
    const result = await setup(f, { env: win.env });
    assert.equal(result.status, 0, `${label}: ${result.output}`);
    assert.equal(win.adds.length, 1, `${label}: the Run value was written again`);
    assert.equal(readFileSync(shim, 'utf8'), written, label);
    assert.equal(readFileSync(`${shim}.sha256`, 'utf8'), recorded, label);
  }
});

test('new behaviour: herdr-setup on Windows reports a failed logon shim write as incomplete with exit 4, writing no Run value', async (t) => {
  const { f, win } = windowsSetup(t);
  mkdirSync(shimOf(f.home, f.repository));
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 4, result.output);
  assert.match(result.lines.at(-1) ?? '', /^herdr-setup: incomplete \(writing the logon shim failed: .+\); the panel entry and the coordinator's tab are left in place; correct the cause, then rerun herdr-setup$/);
  assert.deepEqual(win.adds, []);
  assert.equal(opensOf(f).length, 1);
});

// The coordinator's terminal as it reads in the seconds after the open: the tab's PowerShell wrapper has not started
// node yet (foreground powershell.exe, the terminal's own pid), until `startsAfter` reads after the open have gone by.
function startingCoordinator(f, win, startsAfter) {
  const starting = R7_EXITED.replace('"address":"t6"', '"address":"t5"');
  const base = f.machine.run;
  const sleeps = [];
  let opened = false;
  let reads = 0;
  let clock = 0;
  f.machine.now = () => clock;
  f.machine.sleep = (milliseconds) => {
    sleeps.push(milliseconds);
    clock += milliseconds;
  };
  f.machine.run = (command, args, options = {}) => {
    if (command === process.execPath) opened = true;
    if (opened && command === 'hc' && args.join(' ') === 'get t5 --json') {
      win.seen.push({ command, args });
      reads += 1;
      return { status: 0, stdout: reads > startsAfter ? R7_RUNNING : starting, stderr: '' };
    }
    return base(command, args, options);
  };
  return sleeps;
}

test('herdr-setup on Windows waits for the coordinator it opened to start, re-reading every 2 seconds, and exits 0 once it runs', async (t) => {
  const { f, win } = windowsSetup(t);
  const sleeps = startingCoordinator(f, win, 2);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(sleeps, [2000, 2000]);
  assert.ok(result.lines.includes('coordinator: done'), result.output);
});

test('herdr-setup on Windows gives up waiting after 30 seconds and reports the coordinator not done with exit 4', async (t) => {
  const { f, win } = windowsSetup(t);
  const sleeps = startingCoordinator(f, win, Infinity);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 4, result.output);
  assert.ok(sleeps.length > 0 && sleeps.every((milliseconds) => milliseconds === 2000), JSON.stringify(sleeps));
  assert.equal(sleeps.reduce((sum, milliseconds) => sum + milliseconds, 0), 30_000);
  assert.ok(result.lines.some((line) => line.startsWith('coordinator: not done (') && line.includes('runs no coordinator')), result.output);
});

test('herdr-setup on Windows does not wait where the coordinator was already open, even while it reads as starting', async (t) => {
  const { f, win } = windowsSetup(t);
  f.spaces[0].tabs.push({ id: 't2', name: 'Coordinator' });
  const sleeps = startingCoordinator(f, win, Infinity);
  const result = await setup(f, { env: win.env });
  assert.deepEqual(sleeps, []);
  assert.equal(result.status, 4, result.output);
  assert.ok(result.lines.some((line) => line.startsWith('coordinator: not done (') && line.includes('runs no coordinator')), result.output);
});

// The fixture's Herdr home moved under a parent folder whose name makes the quoted shim path `length` characters.
function moveHomeForRunLength(f, length) {
  const quoted = (parent) => runData(shimOf(join(f.root, parent, 'herdr-app'), f.repository)).length;
  const parent = 'p'.repeat(1 + length - quoted('p'));
  mkdirSync(join(f.root, parent));
  const home = join(f.root, parent, 'herdr-app');
  renameSync(f.home, home);
  f.home = home;
  f.record = join(home, 'fabraik-queue', 'machine.json');
  assert.equal(quoted(parent), length);
  return home;
}

test('new behaviour: herdr-setup on Windows refuses a Run value of the quoted shim path of 260 characters or more before any change, naming its length and the shorter Herdr home', async (t) => {
  const { f, win } = windowsSetup(t);
  const home = moveHomeForRunLength(f, 260);
  win.env.HERDR_APP_HOME = home;
  const before = snapshot(f.record);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(result.lines, ['herdr-setup: refused ("the Run command is 260 characters; it must be under 260"); nothing was changed; move the Herdr home to a shorter path, then rerun herdr-setup']);
  assertUnchanged(f, before);
  assert.deepEqual(win.adds, []);
  assert.equal(existsSync(shimOf(home, f.repository)), false, 'a shim was written');
  assert.equal(existsSync(`${shimOf(home, f.repository)}.sha256`), false, 'a record was written');
});

test('herdr-setup on Windows refuses before any change where reg.exe does not answer, naming reg.exe and its path', async (t) => {
  const { f, win } = windowsSetup(t);
  const base = f.machine.run;
  f.machine.run = (command, args, options = {}) => (isExport(command, args) ? EXPORT_DENIED : base(command, args, options));
  const before = snapshot(f.record);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 1, result.output);
  assert.equal(result.lines.length, 1, result.output);
  assert.ok(result.lines[0].includes('reg.exe at C:\\\\WINDOWS\\\\System32\\\\reg.exe did not answer: ERROR: Access is denied.'), result.output);
  assertUnchanged(f, before);
  assert.equal(opensOf(f).length, 0);
  assert.deepEqual(win.adds, []);
});

test('herdr-setup on Windows refuses before any change where reg export writes an empty, headingless or garbled file, writing no Run value', async (t) => {
  for (const [label, bytes, cause] of UNREADABLE_EXPORTS) {
    const { f, win } = windowsSetup(t);
    const base = f.machine.run;
    f.machine.run = (command, args, options = {}) => (isExport(command, args) ? writeExport(args, bytes) : base(command, args, options));
    const before = snapshot(f.record);
    const result = await setup(f, { env: win.env });
    assert.equal(result.status, 1, `${label}: ${result.output}`);
    assert.match(result.output, cause, label);
    assert.deepEqual(win.adds, [], label);
    assertUnchanged(f, before);
    assert.equal(opensOf(f).length, 0, label);
  }
});

test('new behaviour: herdr-setup on Windows refuses before any change where the repository\'s own Run value is truncated in the export, writing no Run value', async (t) => {
  const { f, win } = windowsSetup(t);
  const base = f.machine.run;
  const truncated = exportString(valueName(f.repository), runData(shimOf(f.home, f.repository))).slice(0, -1);
  f.machine.run = (command, args, options = {}) => (isExport(command, args) ? writeExport(args, exportFile(truncated)) : base(command, args, options));
  const before = snapshot(f.record);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /wrote a line herdr-setup does not read: line 4\b/);
  assert.deepEqual(win.adds, []);
  assertUnchanged(f, before);
  assert.equal(opensOf(f).length, 0);
});

test('herdr-setup on Windows writes a missing Run value and exits 0, not 3, where the panel entry and the open coordinator are already in place', async (t) => {
  const { f, win } = windowsSetup(t);
  assert.equal((await setup(f, { env: win.env })).status, 0);
  win.value = undefined;
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  assert.equal(win.adds.length, 2, 'the missing Run value was not written again');
  assert.equal(win.value, runData(shimOf(f.home, f.repository)));
});

test('new behaviour: herdr-setup on Windows accepts a Run value of the quoted shim path of 259 characters', async (t) => {
  const { f, win } = windowsSetup(t);
  const home = moveHomeForRunLength(f, 259);
  win.env.HERDR_APP_HOME = home;
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  assert.equal(win.adds.length, 1);
  assert.equal(win.adds[0][7].length, 259);
});

test('herdr-setup on Windows reports a failed Run value write as incomplete with exit 4, leaving the panel entry and the coordinator\'s tab', async (t) => {
  const { f, win } = windowsSetup(t);
  win.addResult = { status: 1, stdout: '', stderr: 'ERROR: Access is denied.\r\n' };
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 4, result.output);
  assert.equal(result.lines.at(-1), "herdr-setup: incomplete (writing the Run value failed: ERROR: Access is denied.); the panel entry and the coordinator's tab are left in place; correct the cause, then rerun herdr-setup");
  assert.deepEqual(repositoriesOf(f), [...OTHER_REPOSITORIES, f.repository]);
  assert.equal(opensOf(f).length, 1);
});

// The opener's machine: `run` answers `herdr-app ls` from `ls` (the last answer repeats) and the coordinator's open
// command with `open`; once it has opened, `herdr-app ls` lists the project's Coordinator tab with terminal t5 and
// `hc get t5` answers `coordinator` (the last record repeats). `start` reports `started` as its result and `sleep` is
// recorded; `waitForLine` stands for one line read from the terminal. The clock `now` reads moves with each sleep and
// each `herdr-app ls` before the open, which takes `lsMilliseconds`.
const NO_WINDOW = { status: 2, stdout: '', stderr: 'herdr-app: no Herdr window at C:\\Users\\tester\\.config\\herdr-app\\herdr-app.sock: No connection could be made because the target machine actively refused it. (os error 10061)\n' };
const ANSWERING = { status: 0, stdout: '{"spaces":[]}', stderr: '' };
const STAY_OPEN = 'herdr-login: the coordinator did not open; this window stays open until Enter';
const COORDINATOR_STARTING = R7_EXITED.replace('"address":"t6"', '"address":"t5"');
function logonMachine({ ls, open = /** @type {number | object} */ (0), interactive = false, coordinator = [R7_RUNNING], started = /** @type {{ error?: Error } | undefined} */ (undefined), lsMilliseconds = 0 }) {
  const answers = [...ls];
  const records = [...coordinator];
  let clock = 0;
  /** @type {{ order: string[], runs: { command: string, args: string[], options: Record<string, unknown> }[], starts: object[], sleeps: number[], lines: string[], waits: number }} */
  const log = { order: [], runs: [], starts: [], sleeps: [], lines: [], waits: 0 };
  const machine = {
    platform: 'win32',
    node: NODE,
    interactive,
    now: () => clock,
    run(command, args, options = {}) {
      log.runs.push({ command, args, options });
      const opened = log.order.includes('open');
      if (command === 'herdr-app' && args.join(' ') === 'ls') {
        if (opened) return { status: 0, stdout: JSON.stringify({ spaces: [space('s1', 'C:\\r', /** @type {{ id: string, name: string, terminals: { terminal: string }[] }[]} */ ([{ id: 't2', name: 'Coordinator', terminals: [{ terminal: 't5' }] }]))] }), stderr: '' };
        log.order.push('ls');
        clock += lsMilliseconds;
        return answers.length > 1 ? answers.shift() : answers[0];
      }
      if (opened && command === 'hc' && args.join(' ') === 'get t5 --json') return { status: 0, stdout: records.length > 1 ? records.shift() : records[0], stderr: '' };
      assert.equal(command, NODE, `unscripted ${command} ${args.join(' ')}`);
      log.order.push('open');
      return typeof open === 'object' ? open : { status: open, stdout: '', stderr: '' };
    },
    start(command, args) {
      log.order.push('start');
      log.starts.push({ command, args });
      return started;
    },
    sleep(milliseconds) {
      log.sleeps.push(milliseconds);
      clock += milliseconds;
    },
    waitForLine() {
      log.waits += 1;
      log.lines.push('<waited for Enter>');
    },
  };
  const login = (name = 'octocat') => runHerdrLogin({ target: 'C:\\r', login: name, env: { SystemRoot: 'C:\\WINDOWS' }, machine, log: (line) => log.lines.push(line) });
  return { log, login };
}

test('herdr-login starts Herdr where herdr-app ls finds no window, then asks again and opens the coordinator in the repository', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW, ANSWERING] });
  assert.equal(await login(), 0, log.lines.join('\n'));
  assert.deepEqual(log.order, ['ls', 'start', 'ls', 'open']);
  assert.deepEqual(log.starts, [{ command: 'herdr-app', args: [] }]);
  const open = /** @type {{ command: string, args: string[], options: Record<string, unknown> }} */ (log.runs.find(({ command }) => command === NODE));
  assert.deepEqual([open.command, open.args, open.options.cwd, open.options.stdio], [NODE, ['C:\\r\\scripts\\coordinator.mjs', 'open', '--login', 'octocat'], 'C:\\r', 'inherit']);
});

test('herdr-login starts nothing where herdr-app ls already answers', async () => {
  const { log, login } = logonMachine({ ls: [ANSWERING] });
  assert.equal(await login(), 0, log.lines.join('\n'));
  assert.deepEqual(log.order, ['ls', 'open']);
  assert.deepEqual(log.sleeps, []);
});

test('herdr-login gives up after 120 seconds of polling every 2 seconds, names Herdr\'s Start menu entry and exits 4 without opening the coordinator', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW] });
  assert.equal(await login(), 4, log.lines.join('\n'));
  assert.ok(log.lines.includes('herdr-login: Herdr did not answer within 120 seconds; open Herdr from the Start menu, then run herdr-setup for this repository'), log.lines.join('\n'));
  assert.equal(log.order.filter((step) => step === 'start').length, 1);
  assert.equal(log.order.includes('open'), false);
  assert.ok(log.sleeps.length > 0 && log.sleeps.every((milliseconds) => milliseconds === 2000), JSON.stringify(log.sleeps));
  assert.equal(log.sleeps.reduce((sum, milliseconds) => sum + milliseconds, 0), 120_000);
});

test('herdr-login exits with the coordinator\'s status where it does not open, printing the stay-open line and waiting for one line only at a terminal', async () => {
  const shown = logonMachine({ ls: [ANSWERING], open: 1, interactive: true });
  assert.equal(await shown.login(), 1, shown.log.lines.join('\n'));
  assert.deepEqual(shown.log.lines, [STAY_OPEN, '<waited for Enter>']);
  const piped = logonMachine({ ls: [ANSWERING], open: 1 });
  assert.equal(await piped.login(), 1, piped.log.lines.join('\n'));
  assert.deepEqual(piped.log.lines, [STAY_OPEN]);
  assert.equal(piped.log.waits, 0);
});

test('herdr-login counts a coordinator already open (exit 5) as success and closes without waiting', async () => {
  const { log, login } = logonMachine({ ls: [ANSWERING], open: 5, interactive: true });
  assert.equal(await login(), 0, log.lines.join('\n'));
  assert.equal(log.waits, 0);
  assert.equal(log.lines.includes(STAY_OPEN), false);
});

test('herdr-login refuses a login that is not a GitHub login with exit 2 before any external call', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW] });
  assert.equal(await login('a b'), 2);
  assert.deepEqual(log.runs, []);
  assert.deepEqual(log.starts, []);
});

test('herdr-login waits for the coordinator it opened to start, re-reading every 2 seconds, and closes with exit 0 once it runs', async () => {
  const { log, login } = logonMachine({ ls: [ANSWERING], coordinator: [COORDINATOR_STARTING, COORDINATOR_STARTING, R7_RUNNING] });
  assert.equal(await login(), 0, log.lines.join('\n'));
  assert.deepEqual(log.sleeps, [2000, 2000]);
  assert.equal(log.lines.includes(STAY_OPEN), false);
});

test('herdr-login gives up waiting for the coordinator after 30 seconds, prints the stay-open line, waits for one line at a terminal and fails', async () => {
  const { log, login } = logonMachine({ ls: [ANSWERING], coordinator: [COORDINATOR_STARTING], interactive: true });
  assert.notEqual(await login(), 0, log.lines.join('\n'));
  assert.ok(log.sleeps.length > 0 && log.sleeps.every((milliseconds) => milliseconds === 2000), JSON.stringify(log.sleeps));
  assert.equal(log.sleeps.reduce((sum, milliseconds) => sum + milliseconds, 0), 30_000);
  assert.ok(log.lines.includes(STAY_OPEN), log.lines.join('\n'));
  assert.equal(log.waits, 1);
});

test('herdr-login names why the coordinator command could not run before it holds the window', async () => {
  for (const [label, open, cause] of /** @type {[string, object, string][]} */ ([
    ['a spawn failure', { status: null, error: new Error('spawn C:\\node.exe ENOENT'), stdout: '', stderr: '' }, 'spawn C:\\node.exe ENOENT'],
    ['a signal', { status: null, signal: 'SIGTERM', stdout: '', stderr: '' }, 'SIGTERM']])) {
    const { log, login } = logonMachine({ ls: [ANSWERING], open, interactive: true });
    assert.notEqual(await login(), 0, `${label}: ${log.lines.join('\n')}`);
    const named = log.lines.findIndex((line) => line.includes(cause));
    assert.ok(named >= 0 && named < log.lines.indexOf(STAY_OPEN), `${label}: ${log.lines.join('\n')}`);
  }
});

test('herdr-login prints why Herdr could not be started, holds the window at a terminal and does not open the coordinator', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW], interactive: true, started: { error: new Error('spawn herdr-app ENOENT') } });
  assert.notEqual(await login(), 0, log.lines.join('\n'));
  assert.ok(log.lines.some((line) => line.includes('spawn herdr-app ENOENT')), log.lines.join('\n'));
  assert.ok(log.lines.includes(STAY_OPEN), log.lines.join('\n'));
  assert.equal(log.waits, 1);
  assert.equal(log.order.includes('open'), false);
});

test('herdr-login holds the window at a terminal where Herdr did not answer within 120 seconds', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW], interactive: true });
  assert.equal(await login(), 4, log.lines.join('\n'));
  assert.ok(log.lines.some((line) => line.startsWith('herdr-login: Herdr did not answer within 120 seconds')), log.lines.join('\n'));
  assert.ok(log.lines.includes(STAY_OPEN), log.lines.join('\n'));
  assert.equal(log.waits, 1);
});

test('herdr-login counts the time its herdr-app ls reads take toward the 120 seconds it waits for Herdr', async () => {
  const { log, login } = logonMachine({ ls: [NO_WINDOW], lsMilliseconds: 50_000 });
  assert.equal(await login(), 4, log.lines.join('\n'));
  const reads = log.order.filter((step) => step === 'ls').length;
  assert.ok(reads <= 4, `${reads} herdr-app ls reads of 50 seconds each before it gave up`);
});

test('herdr-setup on Windows counts the time its coordinator reads take toward the 30 seconds it waits for the coordinator', async (t) => {
  const { f, win } = windowsSetup(t);
  startingCoordinator(f, win, Infinity);
  let clock = 0;
  const read = f.machine.run;
  f.machine.now = () => clock;
  f.machine.sleep = (milliseconds) => { clock += milliseconds; };
  f.machine.run = (command, args, options = {}) => {
    if (command === 'hc' && args.join(' ') === 'get t5 --json') clock += 10_000;
    return read(command, args, options);
  };
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 4, result.output);
  const reads = win.seen.filter(({ command, args }) => command === 'hc' && args.join(' ') === 'get t5 --json').length;
  assert.ok(reads <= 5, `${reads} coordinator reads of 10 seconds each before it gave up`);
});

test('herdr-check on Windows reads the Run value from the whole key, so a missing value reads as not done in any display language', async (t) => {
  const absent = windows(t);
  absent.win.own = undefined;
  absent.win.done = EXPORT_DONE_GERMAN;
  const missing = await windowsCheck(absent);
  assert.deepEqual(missing.lines, [...WINDOWS_LINES.slice(0, 4), `restart: not done (no Run value ${valueName(absent.f.repository)}); run herdr-setup for this repository`]);
  assert.equal(missing.status, 1);

  const present = windows(t);
  present.win.done = EXPORT_DONE_GERMAN;
  const found = await windowsCheck(present);
  assert.deepEqual(found.lines, WINDOWS_LINES);
  assert.equal(found.status, 0, found.lines.join('\n'));
});

test('herdr-setup on Windows writes a missing Run value where reg.exe words its absence in another language', async (t) => {
  const { f, win } = windowsSetup(t);
  win.done = EXPORT_DONE_GERMAN;
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  assert.equal(win.adds.length, 1);
});

test('herdr-check on Windows reports restart unavailable where gh gives a login ending in a hyphen, though the Run value names it', async (t) => {
  const m = windows(t);
  m.win.gh = { status: 0, stdout: 'octocat-\n', stderr: '' };
  m.win.own = `${runData(shimOf(m.f.home, m.f.repository))}-`;
  const { status, lines } = await windowsCheck(m);
  assert.equal(status, 4, lines.join('\n'));
  causeOf(lines[4], 'restart', 'unavailable', 'run gh auth login, then rerun herdr-check');
});

test('herdr-setup on Windows refuses a gh login ending in a hyphen before any change', async (t) => {
  const { f, win } = windowsSetup(t);
  f.login = 'octocat-';
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 1, result.output);
  assert.ok(result.output.includes('gh gave no GitHub login'), result.output);
  assert.deepEqual(win.adds, []);
  assert.deepEqual(opensOf(f), []);
});

// new behaviour: the Run key is read from reg.exe's UTF-16 export, so a name or data is read exactly as stored, whatever the console's code page
const RESTART_SETUP = 'run herdr-setup for this repository';
const NOT_ANSWERING_REG = 'check that reg export of the Run key works, then rerun herdr-check';
const exportTo = (file, bytes) => writeExport(['export', RUN_KEY, file, '/y'], bytes);

test('new behaviour: herdr-check on Windows reports restart done for a repository folder named café 100%, its Run value name reaching the check only through the UTF-16 export', async (t) => {
  const m = windows(t, { name: 'café 100%' });
  assert.ok(valueName(m.f.repository).includes('café 100%'), valueName(m.f.repository));
  const { status, lines } = await windowsCheck(m);
  assert.deepEqual(lines, WINDOWS_LINES);
  assert.equal(status, 0);
  assert.equal(m.win.exports.length, 1, 'the Run key was not exported');
});

test('new behaviour: herdr-setup on Windows with a repository folder named café 100% exits 3 on a second run with exactly one reg add overall', async (t) => {
  const { f, win } = windowsSetup(t, { name: 'café 100%' });
  const first = await setup(f, { env: win.env });
  assert.equal(first.status, 0, first.output);
  const second = await setup(f, { env: win.env });
  assert.equal(second.status, 3, second.output);
  assert.equal(win.adds.length, 1, 'the Run value was written more than once');
});

test('new behaviour: herdr-check on Windows reads Run data holding a backslash and a quote unescaped, as the export writes them escaped', async (t) => {
  const m = windows(t);
  const name = valueName(m.f.repository);
  const data = runData(shimOf(m.f.home, m.f.repository));
  const line = exportString(name, data);
  assert.ok(line.includes('\\"'), line);
  m.win.export = (file) => exportTo(file, exportFile(line));
  const done = await windowsCheck(m);
  assert.deepEqual(done.lines, WINDOWS_LINES);
  assert.equal(done.status, 0);

  const other = '"C:\\Program Files\\x\\fabraik.mjs" --flag';
  const scripted = exportString(name, other);
  assert.ok(scripted.includes('\\\\') && scripted.includes('\\"'), scripted);
  m.win.export = (file) => exportTo(file, exportFile(scripted));
  const differs = await windowsCheck(m);
  assert.deepEqual(differs.lines, [...WINDOWS_LINES.slice(0, 4), `restart: not done (the Run value ${name} runs ${other}, not ${data}); ${RESTART_SETUP}`]);
  assert.equal(differs.status, 1);
});

test('new behaviour: herdr-check on Windows is not hidden by a dword, a multi-line hex(2) value or the default value before the repository\'s value, and reads no subkey section', async (t) => {
  const before = [exportString('Before', 'x'), '"Count"=dword:00000001', exportExpand('Long', 'x'.repeat(40)), '@="default"'];
  assert.ok(before[2].includes('\\\r\n  '), 'the hex(2) value is not continued over lines');
  const run = async (own) => {
    const m = windows(t);
    const name = valueName(m.f.repository);
    const sub = [`${RUN_HEADING.slice(0, -1)}\\Sub]`, exportString(name, 'other')];
    const value = own ? [exportString(name, runData(shimOf(m.f.home, m.f.repository)))] : [];
    m.win.export = (file) => exportTo(file, exportBytes(['Windows Registry Editor Version 5.00', '', RUN_HEADING, ...before, ...value, '', ...sub, '']));
    return { name, ...(await windowsCheck(m)) };
  };
  const found = await run(true);
  assert.deepEqual(found.lines, WINDOWS_LINES);
  assert.equal(found.status, 0);
  const missing = await run(false);
  assert.deepEqual(missing.lines, [...WINDOWS_LINES.slice(0, 4), `restart: not done (no Run value ${missing.name}); ${RESTART_SETUP}`]);
  assert.equal(missing.status, 1);
});

test('new behaviour: herdr-check on Windows reports restart unavailable naming the cause, exiting 4, for an unreadable line, an export without the key heading, an export not in UTF-16LE and a failed export', async (t) => {
  const utf8 = Buffer.from(['Windows Registry Editor Version 5.00', '', RUN_HEADING, ''].join('\r\n'), 'utf8');
  const truncated = (name, data) => exportString(name, data).slice(0, -1);
  /** The refusal of the line `bad` among the export's `values`, which start at line 4 after the version line, a blank line and the key heading. */
  const unreadAt = (values, bad) => {
    assert.ok(values.includes(bad), bad);
    return new RegExp(`^reg export wrote a line herdr-setup does not read: line ${4 + values.indexOf(bad)}$`);
  };
  /** @type {[string, (own: { name: string, data: string }) => string[], (own: { name: string, data: string }) => string][]} */
  const unreadable = [
    ['unreadable line', () => ['this is not a value'], () => 'this is not a value'],
    ['own value truncated before its closing quote', ({ name, data }) => [truncated(name, data)], ({ name, data }) => truncated(name, data)],
    ['own value of no type', ({ name }) => [`"${name}"=corrupt`], ({ name }) => `"${name}"=corrupt`],
    ['string value broken over two lines', ({ name, data }) => ['"Other"="line1', '[note]"', exportString(name, data)], () => '"Other"="line1'],
    ['hex(2) value continued by a line that is not hex bytes', ({ name, data }) => ['"Long"=hex(2):61,00,\\', '  not,hex', exportString(name, data)], () => '  not,hex'],
    ['dword with 4 digits beside the own value', ({ name, data }) => [exportString(name, data), '"Other"=dword:0001'], () => '"Other"=dword:0001'],
    ['hex byte of one digit beside the own value', ({ name, data }) => [exportString(name, data), '"Other"=hex:0,01'], () => '"Other"=hex:0,01'],
    ['unrelated value written with single backslashes', ({ name, data }) => [exportString(name, data), '"Other"="C:\\Users\\tool.exe"'], () => '"Other"="C:\\Users\\tool.exe"'],
    ['own value written with single backslashes', ({ name, data }) => [singly(name, data)], ({ name, data }) => singly(name, data)],
    ['unrelated truncated value holding a credential', ({ name, data }) => [exportString(name, data), truncated('Other', 'C:\\tool.exe --token=SECRET-DUMMY-1234')], () => truncated('Other', 'C:\\tool.exe --token=SECRET-DUMMY-1234')],
  ];
  /** The own value with its quotes escaped as the export does and the backslashes of the shim path left single. */
  const singly = (name, data) => `"${name}"="\\"${data.slice(1, -1).replaceAll('/', '\\')}\\""`;
  const noHeading = exportBytes(['Windows Registry Editor Version 5.00', '', '[HKEY_CURRENT_USER\\Software\\Other]', '']);
  /** A file whose last line is `line`, with nothing after it, not even a line break. */
  const endingWith = (line) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(['Windows Registry Editor Version 5.00', '', RUN_HEADING, line].join('\r\n'), 'utf16le')]);
  for (const [label, answer, cause] of /** @type {[string, (file: string, own: { name: string, data: string }) => { status: number, stdout: string, stderr: string }, RegExp | ((own: { name: string, data: string }) => RegExp)][]} */ ([
    ...unreadable.map(([name, values, bad]) => [name, (file, own) => exportTo(file, exportFile(...values(own))), (own) => unreadAt(values(own), bad(own))]),
    ['no key heading', (file) => exportTo(file, noHeading), /did not list the key/],
    ['not UTF-16LE', (file) => exportTo(file, utf8), /did not write UTF-16/],
    ['failed export', () => EXPORT_DENIED, /ERROR: Access is denied\./],
    ['hex value ending in a backslash as the last line of the file', (file) => exportTo(file, endingWith('"Tail"=hex:61,00,\\')), /^reg export wrote a line herdr-setup does not read: line 4$/],
  ])) {
    const m = windows(t);
    const own = { name: valueName(m.f.repository), data: runData(shimOf(m.f.home, m.f.repository)) };
    m.win.export = (file) => answer(file, own);
    const { status, lines } = await windowsCheck(m);
    assert.equal(status, 4, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4), label);
    assert.match(causeOf(lines[4], 'restart', 'unavailable', NOT_ANSWERING_REG), typeof cause === 'function' ? cause(own) : cause, label);
    assert.ok(!lines.join('\n').includes('SECRET-DUMMY-1234'), `${label}: ${lines.join('\n')}`);
  }
});

test('new behaviour: herdr-check on Windows reads a Run key export whose values hold U+2028 and U+2029', async (t) => {
  const m = windows(t);
  const line = exportString('Other', 'a\u2028b\u2029c');
  assert.ok(line.includes('\u2028') && line.includes('\u2029'), line);
  m.win.export = (file) => exportTo(file, exportFile(line, exportString(valueName(m.f.repository), runData(shimOf(m.f.home, m.f.repository)))));
  const { status, lines } = await windowsCheck(m);
  assert.deepEqual(lines, WINDOWS_LINES);
  assert.equal(status, 0);
});

test('new behaviour: herdr-check on Windows leaves no fabraik-run-key temporary folder behind after a successful read or a failed parse', async (t) => {
  for (const [label, answer] of /** @type {[string, ((file: string) => { status: number, stdout: string, stderr: string }) | undefined][]} */ ([
    ['successful read', undefined],
    ['failed parse', (file) => exportTo(file, exportFile('this is not a value'))],
  ])) {
    const m = windows(t);
    m.win.export = answer;
    await windowsCheck(m);
    assert.equal(m.win.exports.length, 1, `${label}: the Run key was not exported`);
    const folder = dirname(m.win.exports[0]);
    assert.ok(basename(folder).startsWith('fabraik-run-key-'), `${label}: ${folder}`);
    assert.equal(existsSync(folder), false, `${label}: ${folder} was left behind`);
  }
});

// new behaviour: a --target spelt by its Windows 8.3 short name is the same repository root as its long spelling. This
// test runs on a real Windows machine, so it builds its own fixture: a plain Git repository and a plain-data machine
// that passes git to real Git and answers nothing else. The long-path run of the same fixture is the oracle.
const ONLY_WINDOWS = { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' };
test('short name: herdr-check and herdr-setup on Windows read a --target named by its Windows short name as the repository root', ONLY_WINDOWS, async (t) => {
  const long = realpathSync.native(temporaryRoot(t));
  const repository = join(long, 'repo');
  mkdirSync(repository);
  git(repository, 'init', '--quiet');
  mkdirSync(join(repository, 'sub'));
  const alias = shortAlias(t, repository);
  if (alias === undefined) return;
  // Plain data; the cast drops the machine type's start, sleep and waitForLine, which neither run here reaches.
  const machine = /** @type {Parameters<typeof runHerdrSetup>[0]['machine']} */ (/** @type {unknown} */ ({
    platform: 'win32',
    account: { username: 'fixture', homedir: join(long, 'home') },
    node: process.execPath,
    fabraik: join(long, 'fabraik.mjs'),
    interactive: false,
    now: () => 0,
    /** @param {string} command @param {string[]} args @param {{ env?: NodeJS.ProcessEnv }} [options] */
    run: (command, args, options = {}) => (command === 'git' ? spawnSync(command, args, { encoding: 'utf8', env: options.env }) : { status: 1, stdout: '', stderr: 'unscripted' }),
  }));
  const env = { HERDR_APP_HOME: join(long, 'herdr-app'), SystemRoot: process.env.SystemRoot };
  const checkAt = async (target) => {
    const lines = [];
    const status = await runHerdrCheck({ target, env, machine, log: (line) => lines.push(line) });
    return { status, lines };
  };
  const setupAt = async (target) => {
    const lines = [];
    const status = await runHerdrSetup({ target, env, exec: () => assert.fail('herdr-setup reached gh'), machine, log: (line) => lines.push(line) });
    return { status, lines };
  };

  const checkLong = await checkAt(repository);
  assert.doesNotMatch(checkLong.lines.join('\n'), /target is not a git-worktree root/);
  assert.deepEqual(await checkAt(alias), checkLong);

  const setupLong = await setupAt(repository);
  assert.equal(setupLong.status, 1, setupLong.lines.join('\n'));
  assert.equal(setupLong.lines.length, 1, setupLong.lines.join('\n'));
  assert.match(setupLong.lines[0], /^herdr-setup: refused \(.*\); nothing was changed; /);
  assert.deepEqual(await setupAt(alias), setupLong);

  const subfolder = await checkAt(shortNameOf(join(repository, 'sub')));
  assert.equal(subfolder.status, 4, subfolder.lines.join('\n'));
  assert.match(subfolder.lines.join('\n'), /target is not a git-worktree root/);
});

// A Home on Linux: the fixture's repository lists `projects` in `.agents/home-projects.json` (each `{ folder, coordinated }`
// under a projects folder), `herdr-app` resolves from PATH, and systemctl answers daemon-reload, enable and disable as
// systemd does for the wants link of the user's graphical session.
const HOME_UNIT_MARKER = '# Written by fabraik herdr-setup; rerun herdr-setup to change it.';
function homeFixture(t, projects, options) {
  const /** @type {any} any because the fixture grows the fields this Home test reads */ f = setupFixture(t, options);
  f.bin = join(f.root, 'bin');
  mkdirSync(f.bin);
  f.herdrApp = join(f.bin, 'herdr-app');
  writeFileSync(f.herdrApp, '#!/bin/sh\n', { mode: 0o755 });
  f.env = { HERDR_APP_HOME: f.home, PATH: `${f.bin}:${process.env.PATH}` };
  f.unitFolder = join(f.config, 'systemd', 'user');
  f.wants = join(f.unitFolder, 'graphical-session.target.wants');
  f.projects = projects.map(({ folder, coordinated, enabled }) => {
    const path = join(f.root, 'projects', folder);
    mkdirSync(path, { recursive: true });
    return { path, entry: { name: folder, path, repository: `owner/${folder.toLowerCase().replace(/[^a-z0-9]/g, '-')}`, board: { tracker: 'github', owner: 'owner', project: 1 }, ...(coordinated === undefined ? {} : { coordinated }) }, enabled };
  });
  mkdirSync(join(f.repository, '.agents'), { recursive: true });
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), `${JSON.stringify({ projects: f.projects.map(({ entry }) => entry) })}\n`);
  const read = f.machine.run;
  f.machine.run = (command, args, options = {}) => {
    const line = args.join(' ');
    if (basename(command) !== 'systemctl' || !/^--user (daemon-reload|enable|disable)( |$)/.test(line)) return read(command, args, options);
    f.calls.push({ name: 'systemctl', command, args, env: options.env, cwd: options.cwd });
    // As systemctl reads them: an argument starting with `-` before a `--` is an option, and the ones after it are unit names.
    const [, verb, ...operands] = args;
    const separator = operands.indexOf('--');
    const unrecognized = (separator === -1 ? operands : operands.slice(0, separator)).find((operand) => operand.startsWith('-'));
    if (unrecognized !== undefined) return { status: 1, stdout: '', stderr: `systemctl: unrecognized option '${unrecognized}'` };
    const unit = operands.at(-1);
    if (verb === 'enable') {
      mkdirSync(f.wants, { recursive: true });
      writeFileSync(join(f.wants, unit), '');
    }
    if (verb === 'disable') rmSync(join(f.wants, unit), { force: true });
    return { status: 0, stdout: '', stderr: '' };
  };
  for (const { path, enabled } of f.projects) {
    if (!enabled) continue;
    mkdirSync(f.wants, { recursive: true });
    writeFileSync(join(f.wants, `${basename(path).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}-coordinator.service`), '');
  }
  return f;
}

// The unit bytes the plan fixes, written out by hand: the marker, the SKILL's Coordinator unit with the Home's description,
// no After= or Wants=, and the herdr-app wait loop in front of the tab that opens the Home Coordinator.
const homeUnitBytes = (f, spaceId = 's1') => [
  HOME_UNIT_MARKER,
  '[Unit]',
  'Description=Fabraik Home coordinator',
  'PartOf=graphical-session.target',
  '',
  '[Service]',
  'Type=exec',
  String.raw`ExecStart=/bin/sh -c 'if [ ! -f "$$1" ] || [ ! -x "$$1" ]; then printf "Cannot execute Herdr app: %%s\\n" "$$1" >&2; exit 1; fi; until "$$1" ls >/dev/null 2>&1; do sleep 2; done; exec "$$@"' wait-for-herdr "${f.herdrApp}" do tab.new --space "${spaceId}" --name "Coordinator start" --folder "${f.repository}" --argv '["${process.execPath}","scripts/coordinator.mjs","open","--login","octocat"]' --focus false`,
  '',
  '[Install]',
  'WantedBy=graphical-session.target',
  '',
].join('\n');

// The unit operations, whether or not a unit name follows a `--` separator.
const systemctlChanges = (f) => f.calls.filter((call) => call.name === 'systemctl' && call.args.join(' ') !== '--user show-environment').map((call) => call.args.filter((arg) => arg !== '--').join(' '));

test('herdr-setup in a Home writes and enables one home-coordinator unit that waits for herdr-app ls, and a second run exits 3', async (t) => {
  const f = homeFixture(t, []);
  const first = await setup(f, { env: f.env });
  assert.equal(first.status, 0, first.output);
  const unit = join(f.unitFolder, 'home-coordinator.service');
  assert.equal(readFileSync(unit, 'utf8'), homeUnitBytes(f));
  assert.deepEqual(readdirSync(f.unitFolder).filter((name) => name.endsWith('.service')), ['home-coordinator.service']);
  assert.deepEqual(systemctlChanges(f), ['--user daemon-reload', '--user enable home-coordinator.service']);
  assert.equal(existsSync(join(f.wants, 'home-coordinator.service')), true, 'the unit was not enabled');

  const before = snapshot(unit);
  f.calls.length = 0;
  const second = await setup(f, { env: f.env });
  assert.equal(second.status, 3, second.output);
  assert.deepEqual(snapshot(unit), before, 'the unit was rewritten');
  assert.deepEqual(systemctlChanges(f), [], 'a second run changed the manager');
});

test('herdr-setup in a Home disables the unit of each coordinated project and leaves a listed but uncoordinated project\'s unit enabled', async (t) => {
  const f = homeFixture(t, [
    { folder: 'Fab Raik', coordinated: true, enabled: true },
    { folder: 'flow_metrics.v2', coordinated: true, enabled: true },
    { folder: 'already-off', coordinated: true, enabled: false },
    { folder: 'Quiet One', coordinated: false, enabled: true },
    { folder: 'unmarked', enabled: true },
  ]);
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(systemctlChanges(f), [
    '--user daemon-reload',
    '--user enable home-coordinator.service',
    '--user disable fab-raik-coordinator.service',
    '--user disable flow_metrics.v2-coordinator.service',
  ]);
  assert.deepEqual(readdirSync(f.wants).sort(), ['home-coordinator.service', 'quiet-one-coordinator.service', 'unmarked-coordinator.service']);
});

test('herdr-setup in a Home refuses before any change where home-projects.json is corrupt or a home-coordinator unit it did not write exists', async (t) => {
  const corrupt = homeFixture(t, []);
  writeFileSync(join(corrupt.repository, '.agents', 'home-projects.json'), '{"projects": [');
  let before = snapshot(corrupt.record);
  let result = await setup(corrupt, { env: corrupt.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /home-projects\.json/);
  assertUnchanged(corrupt, before);
  assert.deepEqual(systemctlChanges(corrupt), []);

  const handSaved = homeFixture(t, []);
  const hand = '[Unit]\nDescription=hand saved\n';
  mkdirSync(handSaved.unitFolder, { recursive: true });
  const unit = join(handSaved.unitFolder, 'home-coordinator.service');
  writeFileSync(unit, hand);
  before = snapshot(handSaved.record);
  result = await setup(handSaved, { env: handSaved.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /move it aside, then rerun herdr-setup/);
  assert.deepEqual(opensOf(handSaved), [], 'the coordinator was opened');
  assert.deepEqual(snapshot(handSaved.record), before, 'the panel record changed');
  assert.equal(readFileSync(unit, 'utf8'), hand, 'the hand-saved unit was rewritten');
  assert.deepEqual(systemctlChanges(handSaved), []);
});

test('herdr-check in a Home reports startup not done while a coordinated project\'s unit stays enabled or the Home unit differs', async (t) => {
  const cases = [
    { label: 'all in place', change: () => {}, status: 0 },
    { label: 'unit file differs', change: (f) => writeFileSync(join(f.unitFolder, 'home-coordinator.service'), `${homeUnitBytes(f)}# edited\n`), status: 1 },
    { label: 'unit file missing', change: (f) => rmSync(join(f.unitFolder, 'home-coordinator.service')), status: 1 },
    { label: 'Home unit not enabled', change: (f) => rmSync(join(f.wants, 'home-coordinator.service')), status: 1 },
    { label: 'coordinated unit enabled', change: (f) => writeFileSync(join(f.wants, 'fab-raik-coordinator.service'), ''), status: 1 },
  ];
  for (const { label, change, status } of cases) {
    const f = homeFixture(t, [{ folder: 'Fab Raik', coordinated: true, enabled: false }, { folder: 'Quiet One', coordinated: false, enabled: true }]);
    writeFileSync(f.record, `${JSON.stringify({ ...JSON.parse(readFileSync(f.record, 'utf8')), repositories: [f.repository] }, null, 2)}\n`);
    f.spaces = [space('s1', f.repository, [SHELL_TAB, COORDINATOR_TAB])];
    mkdirSync(f.unitFolder, { recursive: true });
    mkdirSync(f.wants, { recursive: true });
    writeFileSync(join(f.unitFolder, 'home-coordinator.service'), homeUnitBytes(f));
    writeFileSync(join(f.wants, 'home-coordinator.service'), '');
    change(f);
    const lines = [];
    const result = await runHerdrCheck({ target: f.repository, env: f.env, machine: f.machine, log: (line) => lines.push(line) });
    const startup = lines.filter((line) => line.startsWith('startup:'));
    assert.equal(startup.length, 1, `${label}: ${lines.join('\n')}`);
    if (status === 0) assert.equal(startup[0], 'startup: done', label);
    else assert.ok(startup[0].startsWith('startup: not done ('), `${label}: ${startup[0]}`);
    assert.equal(result, status, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(systemctlChanges(f), [], `${label}: the check only reads`);
  }
});

// A Home on Windows: the fixture's repository lists `projects` (each `{ folder, coordinated, exists, value }`) under a
// projects folder. Returns each project's path and the name of its Run value, written out by hand from the naming rule
// (folder name and the first 8 hex of sha256 of the real path).
function listWindowsHome(f, projects) {
  const listed = projects.map(({ folder, coordinated, exists = true, value = true }) => {
    const path = join(f.root, 'projects', folder);
    if (exists) mkdirSync(path, { recursive: true });
    return { folder, path, name: valueName(exists ? realpathSync(path) : path), value, entry: { name: folder, path, repository: `owner/${folder.toLowerCase().replace(/[^a-z0-9]/g, '-')}`, board: { tracker: 'github', owner: 'owner', project: 1 }, ...(coordinated === undefined ? {} : { coordinated }) } };
  });
  mkdirSync(join(f.repository, '.agents'), { recursive: true });
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), `${JSON.stringify({ projects: listed.map(({ entry }) => entry) })}\n`);
  return listed;
}

test('herdr-setup on Windows in a Home deletes each coordinated project\'s Run value and keeps an uncoordinated project\'s', async (t) => {
  const { f, win } = windowsSetup(t);
  const listed = listWindowsHome(f, [
    { folder: 'Fab Raik', coordinated: true },
    { folder: 'flow_metrics.v2', coordinated: true },
    { folder: 'No Value', coordinated: true, value: false },
    { folder: 'Not Cloned', coordinated: true, exists: false },
    { folder: 'Quiet One', coordinated: false },
    { folder: 'unmarked' },
  ]);
  const values = new Map(listed.filter(({ value }) => value).map(({ name, path }) => [name, runCommand(path)]));
  const deletes = [];
  win.extra = () => [...values].map(([name, data]) => exportString(name, data));
  const inner = f.machine.run;
  f.machine.run = (command, args, options = {}) => {
    if (command === REG_EXE && args[0] === 'delete') {
      deletes.push(args);
      values.delete(args[3]);
      return { status: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    return inner(command, args, options);
  };
  const named = (folder) => listed.find((project) => project.folder === folder)?.name;
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(win.adds, [['add', RUN_KEY, '/v', valueName(f.repository), '/t', 'REG_SZ', '/d', runData(shimOf(f.home, f.repository)), '/f']]);
  assert.deepEqual(deletes, [named('Fab Raik'), named('flow_metrics.v2')].map((name) => ['delete', RUN_KEY, '/v', name, '/f']));
  assert.deepEqual([...values.keys()].sort(), [named('Quiet One'), named('unmarked'), named('Not Cloned')].sort());
  assert.equal(win.value, runData(shimOf(f.home, f.repository)), 'the Home\'s own Run value was deleted');
});

test('herdr-setup on Windows in a Home refuses before any change where home-projects.json is corrupt', async (t) => {
  const { f, win } = windowsSetup(t);
  mkdirSync(join(f.repository, '.agents'), { recursive: true });
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), '{not json');
  const inner = f.machine.run;
  const deletes = [];
  f.machine.run = (command, args, options = {}) => {
    if (command === REG_EXE && args[0] === 'delete') deletes.push(args);
    return inner(command, args, options);
  };
  const before = snapshot(f.record);
  const result = await setup(f, { env: win.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.match(result.output, /home-projects\.json/);
  assert.deepEqual(win.adds, [], 'a Run value was written');
  assert.deepEqual(deletes, [], 'a Run value was deleted');
  assert.deepEqual(opensOf(f), [], 'the coordinator was opened');
  assert.deepEqual(snapshot(f.record), before, 'the panel record changed');
});

test('herdr-check on Windows in a Home reports restart not done while a coordinated project\'s Run value remains', async (t) => {
  const SETUP = 'run herdr-setup for this repository';
  const cases = [
    { label: 'coordinated value remains', coordinatedValue: true, status: 1 },
    { label: 'only an uncoordinated value remains', coordinatedValue: false, status: 0 },
  ];
  for (const { label, coordinatedValue, status } of cases) {
    const m = windows(t);
    const { f, win } = m;
    const [coordinated, quiet] = listWindowsHome(f, [{ folder: 'Fab Raik', coordinated: true }, { folder: 'Quiet One', coordinated: false }]);
    win.extra = () => [...(coordinatedValue ? [exportString(coordinated.name, runCommand(coordinated.path))] : []), exportString(quiet.name, runCommand(quiet.path))];
    const { status: got, lines } = await windowsCheck(m);
    assert.equal(got, status, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(lines.slice(0, 4), WINDOWS_LINES.slice(0, 4), label);
    if (coordinatedValue) {
      assert.ok(lines[4].startsWith('restart: not done ('), `${label}: ${lines[4]}`);
      assert.ok(lines[4].includes(coordinated.name), `${label}: the line does not name ${coordinated.name}: ${lines[4]}`);
      assert.ok(!lines[4].includes(quiet.name), `${label}: ${lines[4]}`);
      assert.ok(lines[4].endsWith(`; ${SETUP}`), `${label}: ${lines[4]}`);
    } else {
      assert.equal(lines[4], 'restart: done', label);
    }
  }
});

test('herdr-setup in a Home keeps the Home unit enabled where a coordinated project\'s folder is named home', async (t) => {
  const f = homeFixture(t, [{ folder: 'Home', coordinated: true, enabled: true }]);
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 0, result.output);
  assert.equal(existsSync(join(f.wants, 'home-coordinator.service')), true, 'the Home unit was disabled');
  assert.equal(systemctlChanges(f).includes('--user disable home-coordinator.service'), false, systemctlChanges(f).join('\n'));
  f.spaces = [space('s1', f.repository, [SHELL_TAB, COORDINATOR_TAB])];
  const lines = [];
  await runHerdrCheck({ target: f.repository, env: f.env, machine: f.machine, log: (line) => lines.push(line) });
  assert.deepEqual(lines.filter((line) => line.startsWith('startup:')), ['startup: done'], lines.join('\n'));
});

test('herdr-setup in a Home refuses before any change where a coordinated project\'s unit name is another listed project\'s', async (t) => {
  const f = homeFixture(t, [{ folder: 'one/App', coordinated: true, enabled: false }, { folder: 'two/App', coordinated: false, enabled: true }]);
  const before = snapshot(f.record);
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  for (const { path } of f.projects) assert.ok(result.output.includes(path), `the refusal does not name ${path}: ${result.output}`);
  assert.deepEqual(systemctlChanges(f), []);
  assert.equal(existsSync(join(f.unitFolder, 'home-coordinator.service')), false, 'the Home unit was written');
  assert.equal(existsSync(join(f.wants, 'app-coordinator.service')), true, 'the uncoordinated project\'s unit was disabled');
  assert.deepEqual(opensOf(f), [], 'the coordinator was opened');
  assert.deepEqual(snapshot(f.record), before, 'the panel record changed');
});

test('herdr-setup in a Home disables a coordinated unit whose name begins with a hyphen', async (t) => {
  const f = homeFixture(t, [{ folder: 'Équipe', coordinated: true, enabled: true }]);
  assert.equal(existsSync(join(f.wants, '-quipe-coordinator.service')), true, 'the fixture did not enable the unit');
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 0, result.output);
  assert.ok(systemctlChanges(f).includes('--user disable -quipe-coordinator.service'), systemctlChanges(f).join('\n'));
  assert.equal(existsSync(join(f.wants, '-quipe-coordinator.service')), false, 'the coordinated unit stays enabled');
});

test('herdr-check in a Home reports startup not done where the Home has no Herdr space', async (t) => {
  const f = homeFixture(t, [{ folder: 'Quiet One', coordinated: false, enabled: true }]);
  writeFileSync(f.record, `${JSON.stringify({ ...JSON.parse(readFileSync(f.record, 'utf8')), repositories: [f.repository] }, null, 2)}\n`);
  f.spaces = [];
  mkdirSync(f.unitFolder, { recursive: true });
  mkdirSync(f.wants, { recursive: true });
  writeFileSync(join(f.unitFolder, 'home-coordinator.service'), homeUnitBytes(f));
  writeFileSync(join(f.wants, 'home-coordinator.service'), '');
  const lines = [];
  const status = await runHerdrCheck({ target: f.repository, env: f.env, machine: f.machine, log: (line) => lines.push(line) });
  const startup = lines.filter((line) => line.startsWith('startup:'));
  assert.equal(startup.length, 1, lines.join('\n'));
  assert.ok(startup[0].startsWith('startup: not done ('), startup[0]);
  assert.ok(startup[0].endsWith('run herdr-setup for this repository'), startup[0]);
  assert.equal(status, 1, lines.join('\n'));
});

test('herdr-setup in a Home refuses before any change where a path holds a character the unit cannot carry', async (t) => {
  const f = homeFixture(t, [], { name: 'repo$home' });
  const before = snapshot(f.record);
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /nothing was changed/);
  assert.equal(existsSync(join(f.unitFolder, 'home-coordinator.service')), false, 'a unit was written');
  assert.deepEqual(systemctlChanges(f), []);
  assertUnchanged(f, before);
});

test('herdr-setup in a Home stops incomplete where the Home\'s Herdr space id is not plain', async (t) => {
  const f = homeFixture(t, []);
  f.spaces = [space('s 1', f.repository, [SHELL_TAB])];
  const result = await setup(f, { env: f.env });
  assert.equal(result.status, 4, result.output);
  assert.equal(existsSync(join(f.unitFolder, 'home-coordinator.service')), false, 'a unit was written');
  assert.deepEqual(systemctlChanges(f), []);
});

test('herdr-setup on Windows in a Home keeps its own Run value where the list names the Home checkout as coordinated', async (t) => {
  const { f, win } = windowsSetup(t);
  mkdirSync(join(f.repository, '.agents'), { recursive: true });
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), `${JSON.stringify({ projects: [{ name: 'Home', path: f.repository, repository: 'owner/home', board: { tracker: 'github', owner: 'owner', project: 1 }, coordinated: true }] })}\n`);
  win.value = runData(shimOf(f.home, f.repository));
  const inner = f.machine.run;
  const deletes = [];
  f.machine.run = (command, args, options = {}) => {
    if (command === REG_EXE && args[0] === 'delete') {
      deletes.push(args);
      win.value = undefined;
      return { status: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    return inner(command, args, options);
  };
  const result = await setup(f, { env: win.env });
  assert.ok([0, 3].includes(result.status), result.output);
  assert.deepEqual(deletes, [], 'the Home\'s own Run value was deleted');
  const { lines } = await windowsCheck({ f, win });
  assert.equal(lines.find((line) => line.startsWith('restart:')), 'restart: done', lines.join('\n'));
});

// Commits the manifest folder as it stands as the repository's fetched main, as adopting a release leaves it.
function adoptManifest(folder) {
  git(folder, 'add', '--all', '--', '.agents');
  git(folder, 'commit', '--quiet', '-m', 'release');
  git(folder, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

// Adopts `release` in the repository at `folder`: its manifest records it at the root checkout and on fetched main.
function adopt(folder, release) {
  writeFileSync(join(folder, MANIFEST), manifestText(release));
  adoptManifest(folder);
}

const receiptOf = (tag) => ({ ...FIXTURE_RECEIPT, tag });

// Rewrites fields of the panel record, which stays owned.
function panelRecord(f, changes) {
  const path = join(f.home, 'fabraik-queue', 'machine.json');
  writeFileSync(path, `${JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), ...changes }, null, 2)}\n`);
}

// Gives the machine a distribution whose path holds a space, so the command a fix names must quote it.
const distribution = (f) => Object.assign(f.machine, { fabraik: join(f.root, 'fabraik distribution', 'scripts', 'fabraik.mjs') }).fabraik;
const setupCommand = (fabraik, root) => `node ${quote(fabraik)} herdr-setup --target ${quote(root)}`;

async function checkAt(f, target, env) {
  const lines = [];
  const status = await runHerdrCheck({ target, env, machine: f.machine, log: (line) => lines.push(line) });
  return { status, lines };
}

// A Home on Linux that coordinates one enrolled clone, `clone`, whose panel lists only the Home, with the Home's
// Coordinator open.
function enrolledFixture(t) {
  const f = homeFixture(t, [{ folder: 'clone', coordinated: true }]);
  const [{ path: clone }] = f.projects;
  repositoryWith(clone, SETTINGS);
  panelRecord(f, { repositories: [f.repository] });
  f.spaces = [space('s1', f.repository, [SHELL_TAB, COORDINATOR_TAB])];
  return { f, clone, fabraik: distribution(f) };
}

test('ANTI-REGRESSION: herdr-check reports the panel not done with the herdr-setup command while its release differs from the repository\'s or its Home\'s', async (t) => {
  // Each repository tag is newer than the panel's by number, by its missing suffix, or the same release spelled with a
  // leading v, except the one marked older.
  const rows = [
    { panel: 'v0.23.1', repository: 'v0.23.3' },
    { panel: 'v0.23.3', repository: 'v0.23.1', older: true },
    { panel: 'v1.9.0', repository: 'v1.10.0' },
    { panel: '1.0.0-rc.1', repository: '1.0.0' },
    { panel: 'v1.0.0', repository: '1.0.0' },
  ];
  for (const { panel, repository, older } of rows) {
    const f = fixture(t);
    const fabraik = distribution(f);
    panelRecord(f, { release: receiptOf(panel) });
    adopt(f.repository, receiptOf(repository));
    const { status, lines } = await check(f);
    const line = older
      ? `panel: not done (the panel is on release ${panel}, but ${f.repository} records the older ${repository}); adopt ${panel} in ${f.repository}, then run ${setupCommand(fabraik, f.repository)}`
      : `panel: not done (the panel is on release ${panel}, but ${f.repository} records ${repository}); run ${setupCommand(fabraik, f.repository)}`;
    assert.deepEqual(lines, ['core: done', line, 'coordinator: done', 'notifications: on'], `${panel} to ${repository}`);
    assert.equal(status, 1, `${panel} to ${repository}`);
  }

  // A linked worktree is judged, and its fix named, at its root checkout.
  const linked = fixture(t);
  const linkedFabraik = distribution(linked);
  panelRecord(linked, { release: receiptOf('v0.23.1') });
  adopt(linked.repository, receiptOf('v0.23.3'));
  const worktree = join(linked.root, 'linked');
  git(linked.repository, 'worktree', 'add', '--quiet', '--detach', worktree);
  let result = await checkAt(linked, worktree, { HERDR_APP_HOME: linked.home });
  assert.deepEqual(result.lines, ['core: done', `panel: not done (the panel is on release v0.23.1, but ${linked.repository} records v0.23.3); run ${setupCommand(linkedFabraik, linked.repository)}`, 'coordinator: done', 'notifications: on']);
  assert.equal(result.status, 1);

  // An enrolled clone in step with the panel is still not done while its Home records another release; the Home's unit
  // is in place, so every other step of the Home reads done.
  const { f: home, clone, fabraik } = enrolledFixture(t);
  mkdirSync(home.wants, { recursive: true });
  writeFileSync(join(home.unitFolder, 'home-coordinator.service'), homeUnitBytes(home));
  writeFileSync(join(home.wants, 'home-coordinator.service'), '');
  panelRecord(home, { release: receiptOf('v0.23.1') });
  adopt(clone, receiptOf('v0.23.1'));
  adopt(home.repository, receiptOf('v0.23.3'));
  result = await checkAt(home, clone, home.env);
  assert.deepEqual(result.lines, ['core: done', `panel: not done (${clone} records release v0.23.1, but its Home ${home.repository} records v0.23.3); adopt one release in both, then run ${setupCommand(fabraik, home.repository)}`, 'coordinator: done', 'notifications: on', 'startup: done']);
  assert.equal(result.status, 1);

  // The check of the clone in a fresh Home whose panel is on `panel`; `cloneRelease` and `homeRelease` are what each records.
  const enrolledCheck = async (panel, cloneRelease, homeRelease) => {
    const fresh = enrolledFixture(t);
    mkdirSync(fresh.f.wants, { recursive: true });
    writeFileSync(join(fresh.f.unitFolder, 'home-coordinator.service'), homeUnitBytes(fresh.f));
    writeFileSync(join(fresh.f.wants, 'home-coordinator.service'), '');
    panelRecord(fresh.f, { release: panel });
    adopt(fresh.clone, cloneRelease);
    adopt(fresh.f.repository, homeRelease);
    const read = await checkAt(fresh.f, fresh.clone, fresh.f.env);
    const panelLine = (line) => ['core: done', line, 'coordinator: done', 'notifications: on', 'startup: done'];
    return { ...fresh, ...read, panelLine };
  };

  await t.test('a clone that records no release does not hide a newer release its Home records', async () => {
    const row = await enrolledCheck(receiptOf('v0.23.1'), null, receiptOf('v0.23.3'));
    assert.deepEqual(row.lines, row.panelLine(`panel: not done (the panel is on release v0.23.1, but ${row.f.repository} records v0.23.3); run ${setupCommand(row.fabraik, row.f.repository)}`));
    assert.equal(row.status, 1);
  });

  await t.test('a Home that records no release does not hide a newer release its clone records', async () => {
    const row = await enrolledCheck(receiptOf('v0.23.1'), receiptOf('v0.23.3'), null);
    assert.deepEqual(row.lines, row.panelLine(`panel: not done (the panel is on release v0.23.1, but ${row.clone} records v0.23.3 and its Home ${row.f.repository} records no release); update ${row.f.repository} as the update guide says, which records its release, then run node ${quote(row.fabraik)} herdr-check --target ${quote(row.clone)}`));
    assert.equal(row.status, 1);
  });

  await t.test('a clone and its Home that record the same tag with another id, asset or digest are in step, and the panel is judged against the Home', async () => {
    const home = receiptOf('v0.23.3');
    for (const change of [{ id: 11 }, { assetId: 101 }, { digest: `sha256:${sha256('other')}` }]) {
      const row = await enrolledCheck(home, { ...home, ...change }, home);
      assert.deepEqual(row.lines, row.panelLine('panel: done'), JSON.stringify(change));
      assert.equal(row.status, 0, JSON.stringify(change));
    }
  });

  await t.test('an older clone whose Home records no release is told to update its Home, naming no release to adopt', async () => {
    const row = await enrolledCheck(receiptOf('v0.23.3'), receiptOf('v0.23.1'), null);
    assert.deepEqual(row.lines, row.panelLine(`panel: not done (the panel is on release v0.23.3, but ${row.clone} records v0.23.1 and its Home ${row.f.repository} records no release); update ${row.f.repository} as the update guide says, which records its release, then run node ${quote(row.fabraik)} herdr-check --target ${quote(row.clone)}`));
    assert.equal(row.status, 1);
  });

  await t.test('a clone on the panel\'s release spelled without the leading v, whose Home records no release, is reported as drift', async () => {
    const row = await enrolledCheck(receiptOf('v1.0.0'), receiptOf('1.0.0'), null);
    assert.deepEqual(row.lines, row.panelLine(`panel: not done (the panel is on release v1.0.0, but ${row.clone} records 1.0.0 and its Home ${row.f.repository} records no release); update ${row.f.repository} as the update guide says, which records its release, then run node ${quote(row.fabraik)} herdr-check --target ${quote(row.clone)}`));
    assert.equal(row.status, 1);
  });

  await t.test('a clone that records no release while its Home matches the panel is done with the release not compared', async () => {
    const row = await enrolledCheck(receiptOf('v0.23.3'), null, receiptOf('v0.23.3'));
    assert.deepEqual(row.lines, row.panelLine(`panel: done, release not compared (${row.clone} records no release; the update guide's first step says how a release is recorded)`));
    assert.equal(row.status, 0);
  });

  await t.test('a clone that matches the panel while its Home records no release is done with the release not compared', async () => {
    const row = await enrolledCheck(receiptOf('v0.23.3'), receiptOf('v0.23.3'), null);
    assert.deepEqual(row.lines, row.panelLine(`panel: done, release not compared (${row.f.repository} records no release; the update guide's first step says how a release is recorded)`));
    assert.equal(row.status, 0);
  });

  await t.test('a repository whose receipt for the panel\'s tag is another release is not done until setup refreshes the panel', async () => {
    const { f, others } = staleFixture(t);
    const fabraik = distribution(f);
    f.spaces = [space('s1', f.repository, [SHELL_TAB, COORDINATOR_TAB])];
    // The panel is on v0.23.3 as release 10; the repository records v0.23.3 as release 11, which `exec` serves.
    panelRecord(f, { release: receiptOf('v0.23.3') });
    const served = { tag: 'v0.23.3', id: 11, assetId: 100 };
    const { digest, exec: serve } = panelReleaseExec(served, { panel: REFRESHED_PANEL });
    const adopted = { ...served, digest };
    adopt(f.repository, adopted);
    const before = await check(f);
    assert.deepEqual(before.lines, ['core: done', `panel: not done (the panel's release record differs from the release ${f.repository} records for v0.23.3); run ${setupCommand(fabraik, f.repository)}`, 'coordinator: done', 'notifications: on']);
    assert.equal(before.status, 1);

    const result = await setup(f, { exec: serve });
    assert.equal(result.status, 0, result.output);
    assertRefreshed(f, others, adopted);
    const after = await check(f);
    assert.deepEqual(after.lines, ['core: done', 'panel: done', 'coordinator: done', 'notifications: on']);
    assert.equal(after.status, 0);
  });
});

test('herdr-check reports the panel unavailable where the repository\'s or its Home\'s release record cannot be read, naming a fixed cause', async (t) => {
  const MARKER = 'manifest-text-marker-5f1c';
  const rows = [
    { cause: 'missing', change: (root) => {
      rmSync(join(root, MANIFEST));
      adoptManifest(root);
    } },
    { cause: 'not a regular file', change: (root) => {
      writeFileSync(join(root, '.agents', 'release-copy.json'), manifestText(FIXTURE_RECEIPT));
      rmSync(join(root, MANIFEST));
      symlinkSync('release-copy.json', join(root, MANIFEST));
      adoptManifest(root);
    } },
    { cause: 'not valid JSON', change: (root) => {
      writeFileSync(join(root, MANIFEST), `{"canonical": "${MARKER}", "release": `);
      adoptManifest(root);
    } },
    { cause: 'its release record is damaged (tag)', change: (root) => adopt(root, receiptOf('latest')) },
    // A numbered tag one character over the 64 a comparison accepts, carrying the marker.
    { cause: 'its release record is damaged (tag)', change: (root) => adopt(root, receiptOf(`v0.23.3-${MARKER}`.padEnd(65, 'x'))) },
    { cause: 'differs between the root checkout and fetched main', change: (root) => writeFileSync(join(root, MANIFEST), manifestText(receiptOf('v0.23.3'))) },
  ];
  for (const { cause, change } of rows) {
    const f = fixture(t);
    change(f.repository);
    const { status, lines } = await check(f);
    assert.deepEqual(lines, ['core: done', `panel: unavailable (the release record of ${f.repository} cannot be read: ${cause}); repair it as the update guide says, then rerun herdr-check`, 'coordinator: done', 'notifications: on'], cause);
    assert.equal(status, 4, cause);
    assert.ok(lines.every((line) => !line.includes(MARKER)), `${cause}: the manifest's text was echoed`);
  }

  // A manifest that records no release is an older install: the panel is not compared, and the check still passes.
  const unrecorded = fixture(t);
  adopt(unrecorded.repository, null);
  const { status, lines } = await check(unrecorded);
  assert.deepEqual(lines, ['core: done', `panel: done, release not compared (${unrecorded.repository} records no release; the update guide's first step says how a release is recorded)`, 'coordinator: done', 'notifications: on']);
  assert.equal(status, 0);
});

test('new behaviour: herdr-check reports the panel unavailable, echoing no tag, where the panel records a release tag longer than 64 characters', async (t) => {
  const MARKER = 'panel-tag-marker-7d2e';
  const f = fixture(t);
  panelRecord(f, { release: receiptOf(`v0.23.1-${MARKER}`.padEnd(65, 'x')) });
  const { status, lines } = await check(f);
  assert.deepEqual(lines, ['core: done', 'panel: unavailable (a release tag must be a numbered release tag of at most 64 characters); check that the Herdr home is readable, then rerun herdr-check', 'coordinator: done', 'notifications: on']);
  assert.equal(status, 4);
  assert.ok(lines.every((line) => !line.includes(MARKER)), 'the panel\'s tag was echoed');
});

// Panel files a newer release carries, unlike the fixture's.
const REFRESHED_PANEL = { ...PANEL_FILES, 'queue.mjs': 'export const COLLECTOR_FORMAT = 2;\n' };

// A machine whose panel, on release v0.23.1, lists two other existing folders and the repository, which has adopted
// v0.23.3, the attested release `exec` serves with REFRESHED_PANEL.
function staleFixture(t) {
  const others = [temporaryRoot(t), temporaryRoot(t)];
  const f = setupFixture(t);
  panelRecord(f, { release: receiptOf('v0.23.1'), repositories: [...others, f.repository] });
  herdrShipped(f.home);
  const release = { tag: 'v0.23.3', id: 23, assetId: 230 };
  const { digest, exec } = panelReleaseExec(release, { panel: REFRESHED_PANEL });
  const receipt = { ...release, digest };
  adopt(f.repository, receipt);
  return { f, others, receipt, exec };
}

// The panel holds the refreshed release's files, its record that release's receipt, and its list as it was.
function assertRefreshed(f, others, receipt) {
  const { panel, record } = panelPaths(f.home);
  assert.deepEqual(readdirSync(panel).sort(), Object.keys(REFRESHED_PANEL).sort());
  for (const [name, data] of Object.entries(REFRESHED_PANEL)) assert.equal(readFileSync(join(panel, name), 'utf8'), data, name);
  const written = JSON.parse(readFileSync(record, 'utf8'));
  assert.deepEqual(written.release, receipt);
  assert.deepEqual(written.repositories, [...others, f.repository]);
}

test('ANTI-REGRESSION: herdr-setup refreshes a listed panel to the repository\'s newer verified release and herdr-check then passes', async (t) => {
  const { f, others, receipt, exec } = staleFixture(t);
  f.spaces = [space('s1', f.repository, [SHELL_TAB, COORDINATOR_TAB])];
  const result = await setup(f, { exec });
  assert.equal(result.status, 0, result.output);
  assertRefreshed(f, others, receipt);
  const after = await check(f);
  assert.deepEqual(after.lines, ['core: done', 'panel: done', 'coordinator: done', 'notifications: on']);
  assert.equal(after.status, 0);

  // A receipt the repository adopts that is not the verified release the panel would be refreshed to refuses the refresh.
  for (const change of [{ id: 24 }, { digest: `sha256:${sha256('other')}` }]) {
    const stale = staleFixture(t);
    adopt(stale.f.repository, { ...stale.receipt, ...change });
    const before = snapshot(stale.f.record);
    const refused = await setup(stale.f, { exec: stale.exec });
    assert.equal(refused.status, 1, `${JSON.stringify(change)}: ${refused.output}`);
    assert.ok(refused.output.includes('the installed release receipt differs from the verified release metadata'), refused.output);
    assertUnchanged(stale.f, before);
    for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(stale.f.home, 'mods', 'fabraik-queue', name), 'utf8'), data, `${JSON.stringify(change)}: ${name}`);
  }
});

test('herdr-setup refuses, changing nothing, an older repository, a clone whose Home owns machine setup, and a panel record that changed after setup read it', async (t) => {
  // Exit 1 with no release fetched, the panel files and record as they were, no coordinator opened, no Coordinator
  // tab and no startup entry created.
  const refusedUnchanged = async (f, target, env, label) => {
    const before = snapshot(f.record);
    const spaces = structuredClone(f.spaces);
    const fetched = [];
    const result = await setup(f, { target, env, exec: (args) => {
      fetched.push(args);
      throw new Error('herdr-setup fetched a release');
    } });
    assert.equal(result.status, 1, `${label}: ${result.output}`);
    assert.match(result.output, /nothing was changed/, label);
    assertUnchanged(f, before);
    for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(f.home, 'mods', 'fabraik-queue', name), 'utf8'), data, `${label}: ${name}`);
    assert.deepEqual(f.spaces, spaces, `${label}: a Coordinator tab was created`);
    assert.deepEqual(fetched, [], `${label}: a release was fetched`);
    return result;
  };

  const older = setupFixture(t);
  distribution(older);
  panelRecord(older, { release: receiptOf('v0.23.3'), repositories: [...OTHER_REPOSITORIES, older.repository] });
  adopt(older.repository, receiptOf('v0.23.1'));
  await refusedUnchanged(older, older.repository, { HERDR_APP_HOME: older.home }, 'older repository');

  const { f: home, clone, fabraik } = enrolledFixture(t);
  const routed = await refusedUnchanged(home, clone, home.env, 'enrolled clone');
  assert.ok(routed.lines.includes(`herdr-setup: refused (${quote(`${clone} is enrolled in Home ${home.repository}; machine setup runs there`)}); nothing was changed; run ${setupCommand(fabraik, home.repository)}`), routed.output);
  assert.deepEqual(systemctlChanges(home), [], 'enrolled clone: a startup entry was changed');

  // A Home that keeps the clone's repositoryId but no longer marks it coordinated owns no machine setup for it, so setup
  // lists the clone itself; the refusal above is the control.
  const list = join(home.repository, '.agents', 'home-projects.json');
  const [{ coordinated: _coordinated, ...entry }] = JSON.parse(readFileSync(list, 'utf8')).projects;
  writeFileSync(list, JSON.stringify({ projects: [{ ...entry, repositoryId: 'R_clone' }] }));
  // The fixture's coordinator serves only its own project's space, so the clone's answer is scripted.
  home.spaces = [space('s1', clone, [SHELL_TAB, COORDINATOR_TAB])];
  home.opens = [{ status: 5, stdout: 'The Coordinator tab t2 is already open in space s1; use it.\n', stderr: '' }];
  const own = await setup(home, { target: clone, env: home.env });
  assert.equal(own.status, 0, own.output);
  assert.ok(repositoriesOf(home).includes(clone), `${repositoriesOf(home)}: ${own.output}`);
  assert.ok(opensOf(home).some(({ cwd }) => cwd === clone), `${JSON.stringify(opensOf(home))}: ${own.output}`);

  // Another run lists one more repository between setup's read of the record and the refresh: the record stays owned
  // but is not the one setup decided on. Resyncing the builtin's named exports makes the modules' own `readFileSync`
  // imports see the mock.
  const stale = staleFixture(t);
  const added = temporaryRoot(t);
  let rewritten;
  const read = fileSystem.readFileSync;
  const reading = t.mock.method(fileSystem, 'readFileSync', (file, options) => {
    const data = read(file, options);
    if (rewritten === undefined && String(file) === stale.f.record) {
      rewritten = `${JSON.stringify({ ...JSON.parse(String(data)), repositories: [...stale.others, stale.f.repository, added] }, null, 2)}\n`;
      writeFileSync(stale.f.record, rewritten);
    }
    return data;
  });
  syncBuiltinESMExports();
  const spaces = structuredClone(stale.f.spaces);
  let result;
  try {
    result = await setup(stale.f, { exec: stale.exec });
  } finally {
    reading.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(result.status, 1, `changed record: ${result.output}`);
  assert.ok(result.output.includes('the panel record changed since setup read it'), result.output);
  assert.match(result.output, /nothing was changed/);
  assert.equal(readFileSync(stale.f.record, 'utf8'), rewritten, 'changed record: the record was not left as the other run wrote it');
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(stale.f.home, 'mods', 'fabraik-queue', name), 'utf8'), data, `changed record: ${name}`);
  assert.deepEqual(stale.f.spaces, spaces, 'changed record: a Coordinator tab was created');
  assert.deepEqual(opensOf(stale.f), [], 'changed record: the coordinator was opened');
});

test('herdr-setup keeps a refreshed panel and reports incomplete when the coordinator does not open', async (t) => {
  const { f, others, receipt, exec } = staleFixture(t);
  const cause = 'Coordinator not opened: herdr-app could not open it: no space s1';
  f.opens = [{ status: 1, stdout: `${cause}\n`, stderr: '' }];
  const result = await setup(f, { exec });
  assert.equal(result.status, 4, result.output);
  const incomplete = result.lines.find((line) => line.startsWith('herdr-setup: incomplete (opening the coordinator failed: '));
  assert.ok(incomplete?.includes(cause), result.output);
  assert.ok(incomplete?.endsWith(`); the queue panel was refreshed to release ${receipt.tag} and is kept; nothing else was left; correct the cause, then rerun herdr-setup`), result.output);
  assertRefreshed(f, others, receipt);

  // A coordinator command that cannot start at all leaves it unknown whether the tab opened; the refresh is kept.
  const unstarted = staleFixture(t);
  const spawnFailure = { status: null, error: new Error('spawnSync node ENOENT'), stdout: '', stderr: '' };
  unstarted.f.opens = [spawnFailure];
  const failed = await setup(unstarted.f, { exec: unstarted.exec });
  assert.equal(failed.status, 4, failed.output);
  assert.ok(failed.lines.includes(`herdr-setup: incomplete (scripts/coordinator.mjs open did not finish: ${quote('spawnSync node ENOENT')}); the queue panel was refreshed to release ${unstarted.receipt.tag} and is kept; nothing else was left; it is unknown whether the Coordinator tab opened, so read the project's Herdr space, then rerun herdr-setup`), failed.output);
  assertRefreshed(unstarted.f, unstarted.others, unstarted.receipt);
});

test('new behaviour: herdr-setup reports incomplete, undoing nothing, when the panel refresh stops part way', async (t) => {
  const { f, exec } = staleFixture(t);
  const paths = panelPaths(f.home);
  const [panelNew, , recordNew] = paths.staging;
  const before = snapshot(f.record);
  const result = await setupWithFailedWrite(t, f, recordNew, { exec });
  assert.equal(result.status, 4, result.output);
  assert.ok(result.lines.some((line) => line.startsWith('herdr: incomplete (')), result.output);
  assert.ok(result.lines.includes('herdr-setup: incomplete (the panel refresh stopped part way as the herdr line says); follow that line, then rerun herdr-setup'), result.output);
  // The installed panel and its record stay as they were, and the staged refresh the herdr line names stays for its owner.
  assertUnchanged(f, before);
  assert.deepEqual(readdirSync(paths.panel).sort(), Object.keys(PANEL_FILES).sort());
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(paths.panel, name), 'utf8'), data, name);
  for (const [name, data] of Object.entries(REFRESHED_PANEL)) assert.equal(readFileSync(join(panelNew, name), 'utf8'), data, `staged ${name}`);
  assert.equal(existsSync(recordNew), true, 'the staged record was removed');
});

test('new behaviour: herdr-check reports the panel unavailable and herdr-setup refuses, changing nothing, where the project list of the Home that holds the repository cannot be read', async (t) => {
  // A clone under its Home's projects folder, whose Home is the one repository the panel lists.
  const f = setupFixture(t);
  const clone = join(f.repository, 'projects', 'clone');
  mkdirSync(clone, { recursive: true });
  repositoryWith(clone, SETTINGS);
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), '{"projects": [');
  panelRecord(f, { repositories: [f.repository] });
  const cause = 'the project list of the Home that holds that project cannot be read';
  const { status, lines } = await checkAt(f, clone, { HERDR_APP_HOME: f.home });
  assert.ok(lines.includes(`panel: unavailable (${cause}); correct the project list of the Home that enrolls this repository, then rerun herdr-check`), lines.join('\n'));
  assert.equal(status, 4);

  const before = snapshot(f.record);
  const spaces = structuredClone(f.spaces);
  const result = await setup(f, { target: clone });
  assert.equal(result.status, 1, result.output);
  assert.ok(result.lines.includes(`herdr-setup: refused (${quote(cause)}); nothing was changed; correct the project list of the Home that enrolls this repository, then rerun herdr-setup`), result.output);
  assertUnchanged(f, before);
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(f.home, 'mods', 'fabraik-queue', name), 'utf8'), data, name);
  assert.deepEqual(f.spaces, spaces, 'a Coordinator tab was created');
});
