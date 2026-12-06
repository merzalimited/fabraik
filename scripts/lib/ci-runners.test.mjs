import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { CI_RUNNERS_HELP, main } from './ci-runners.mjs';

const SCRIPT = fileURLToPath(new URL('../ci-runners.mjs', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'ci-runners-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** @type {[string, string[]]} */
const PROBE = ['systemctl', ['--user', 'cat', 'fabraik-ci-linux.service']];

function outputSink() {
  const sink = {
    stdout: '',
    stderr: '',
    log: (/** @type {string} */ line) => { sink.stdout += `${line}\n`; },
    error: (/** @type {string} */ line) => { sink.stderr += `${line}\n`; },
  };
  return sink;
}

// Every command is recorded; the probe answers with the given status and any other command fails, so a
// command that should not run is both counted and unable to look like progress.
function recordingRun(probeStatus) {
  /** @type {[string, string[]][]} */
  const calls = [];
  const run = (command, argv) => {
    calls.push([command, argv]);
    const isProbe = command === PROBE[0] && argv.join(' ') === PROBE[1].join(' ');
    return { status: isProbe ? probeStatus : 1, stdout: '', stderr: '' };
  };
  return { calls, run };
}

function runMain(args, probeStatus) {
  const output = outputSink();
  const { calls, run } = recordingRun(probeStatus);
  return { code: main(args, { run, output }), output, calls };
}

test('usage: no mode, unknown mode, and stop with no machine exit 2 and run nothing', () => {
  for (const args of [[], ['reboot'], ['stop'], ['stop', 'linux'], ['stop', 'windows', 'linux'], ['recover', 'mac'], ['--help', 'start']]) {
    const { code, output, calls } = runMain(args, 0);
    assert.equal(code, 2, `args: ${JSON.stringify(args)}`);
    assert.match(output.stderr, /^usage: node scripts\/ci-runners\.mjs recover/);
    assert.deepEqual(calls, [], `args: ${JSON.stringify(args)}`);
  }
});

test('off the runner laptop: a failing systemctl cat probe exits 0 with skipped and runs nothing else', () => {
  for (const args of [['recover'], ['start'], ['stop', 'windows'], ['stop', 'mac', 'windows']]) {
    const { code, output, calls } = runMain(args, 1);
    assert.equal(code, 0, `args: ${JSON.stringify(args)}`);
    assert.equal(output.stdout, 'skipped: not the runner laptop\n');
    assert.deepEqual(calls, [PROBE], `args: ${JSON.stringify(args)}`);
  }
});

// The commands docs/LOCAL-CI.md's "Runner lifecycle" names, argument for argument. A call that matches none of them
// is unscripted, and every operational test requires there to be none.
const UNITS = { linux: 'fabraik-ci-linux.service', windows: 'fabraik-ci-windows.service' };
const MAC = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'fabraik-mac'];
const BOTH_STATES = ['--user', 'is-active', UNITS.linux, UNITS.windows];
const VARIABLES_READ = ['variable', 'list', '--json', 'name,value', '--jq',
  '.[] | select(.name | endswith("_TEST_RUNNER")) | [.name, .value] | @tsv'];
const RECOVER_PULLS = ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName', '--jq',
  '.[] | [.number, .headRefName] | @tsv'];
const STOP_PULLS = ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'headRefName', '--jq', '.[].headRefName'];
const latestRun = (head, field) => ['run', 'list', '--workflow', 'tests.yml', '--branch', head, '--limit', '1',
  '--json', field, '--jq', `.[].${field}`];
const JOBS_JQ = '.jobs[] | select(any(.labels[]; test("^fabraik-(laptop|mac)-"))) | select(.status == "queued" or ' +
  '(.runner_name == null and (.conclusion == "failure" or .conclusion == "cancelled") and ' +
  '(.completed_at | fromdateiso8601) - (.created_at | fromdateiso8601) >= 86400)) | ' +
  '[.status, (.conclusion // ""), (.labels[] | select(test("^fabraik-(laptop|mac)-"))), .name] | @tsv';
const jobsRead = (runId) => ['api', '--paginate', `repos/zaingulel/fabraik/actions/runs/${runId}/jobs?per_page=100`,
  '--jq', JOBS_JQ];
const busyRead = (label) => ['api', '--paginate', 'repos/zaingulel/fabraik/actions/runners?per_page=100', '--jq',
  `.runners[] | select(.busy and any(.labels[]; .name == "${label}")) | .name`];

const queued = (label) => `queued\t\t${label}\tinstalled`;
const ended = (conclusion, label) => `completed\t${conclusion}\t${label}\tinstalled`;
const same = (argv, expected) => JSON.stringify(argv) === JSON.stringify(expected);
const lines = (items) => items.map((item) => `${item}\n`).join('');
const answer = (stdout = '') => ({ status: 0, stdout, stderr: '' });
const refusal = (status = 1) => ({ status, stdout: '', stderr: 'simulated failure\n' });

// A laptop whose services and Mac agent change state as the command starts and stops them, so each read-back sees
// the action before it. `world` holds the starting states (systemd words; the Mac `loaded`, `unloaded` or
// `unreachable`), the route variables, the open pull requests (those after the first stop in `pullsAfterStop`), the
// busy runners by label, what a start or stop leaves behind, and the reads that fail (`fail`).
function fakeLaptop(world) {
  const state = { linux: world.linux ?? 'active', windows: world.windows ?? 'active', mac: world.mac ?? 'loaded' };
  const fails = new Set(world.fail ?? []);
  let stopped = false;
  const pulls = () => (stopped && world.pullsAfterStop) || world.pulls || [];

  function systemctl(argv) {
    const [user, verb, ...units] = argv;
    const names = units.map((unit) => Object.keys(UNITS).find((name) => UNITS[name] === unit));
    if (user !== '--user' || names.length === 0 || names.includes(undefined)) return undefined;
    if (verb === 'cat') return same(argv, PROBE[1]) ? answer('[Unit]\n') : undefined;
    if (verb === 'is-active') {
      if (fails.has('services')) return refusal();
      // systemctl is-active exits 0 when any named unit is active and 3 otherwise; the printed lines carry the states.
      const states = names.map((name) => state[name]);
      return { status: states.includes('active') ? 0 : 3, stdout: lines(states), stderr: '' };
    }
    if (names.length !== 1) return undefined;
    const [name] = names;
    if (verb === 'reset-failed') {
      if (state[name] === 'failed') state[name] = 'inactive';
      return answer();
    }
    if (verb === 'start') {
      state[name] = world.startsTo?.[name] ?? 'active';
      return answer();
    }
    if (verb === 'stop') {
      state[name] = 'inactive';
      stopped = true;
      return answer();
    }
    return undefined;
  }

  // The Mac's forced command: state exits 0 loaded and 1 not loaded, and ssh exits 255 for an unreachable Mac.
  function ssh(argv) {
    if (!same(argv.slice(0, -1), MAC)) return undefined;
    const request = argv.at(-1);
    if (state.mac === 'unreachable') return refusal(255);
    if (request === 'state') return { status: state.mac === 'loaded' ? 0 : 1, stdout: '', stderr: '' };
    if (request === 'start') {
      state.mac = world.macStartsTo ?? 'loaded';
      return answer();
    }
    if (request === 'stop') {
      state.mac = world.macStopsTo ?? 'unloaded';
      stopped = true;
      return state.mac === 'loaded' ? refusal() : answer();
    }
    if (request === 'machines') {
      const jobMachine = state.mac === 'loaded' || world.jobMachineLingers ? ['fabraik-ci-macos-job'] : [];
      return answer(lines(['fabraik-ci-macos-golden', ...jobMachine]));
    }
    return undefined;
  }

  function gh(argv) {
    if (same(argv, VARIABLES_READ)) {
      if (fails.has('variables')) return refusal();
      return answer(lines(Object.entries(world.variables ?? {}).map(([name, value]) => `${name}\t${value}`)));
    }
    if (same(argv, RECOVER_PULLS)) return fails.has('pulls') ? refusal() : answer(lines(pulls().map((pull) => `${pull.number}\t${pull.head}`)));
    if (same(argv, STOP_PULLS)) return fails.has('pulls') ? refusal() : answer(lines(pulls().map((pull) => pull.head)));
    for (const pull of pulls()) {
      if (same(argv, latestRun(pull.head, 'databaseId'))) return answer(pull.run ? `${pull.run.id}\n` : '');
      if (same(argv, latestRun(pull.head, 'status'))) {
        return fails.has(`run ${pull.head}`) ? refusal() : answer(pull.run ? `${pull.run.status}\n` : '');
      }
      if (pull.run && same(argv, jobsRead(pull.run.id))) {
        return fails.has(`jobs ${pull.run.id}`) ? refusal() : answer(lines(pull.run.jobs ?? []));
      }
    }
    for (const label of ['fabraik-laptop-windows', 'fabraik-mac-macos']) {
      if (same(argv, busyRead(label))) return fails.has('runners') ? refusal() : answer(lines(world.busy?.[label] ?? []));
    }
    return undefined;
  }

  const calls = [];
  const unscripted = [];
  const run = (command, argv) => {
    calls.push([command, argv]);
    const result = { systemctl, ssh, gh }[command]?.(argv);
    if (result !== undefined) return result;
    unscripted.push([command, argv]);
    return refusal(127);
  };
  return { calls, unscripted, run };
}

// The start, stop and rerun actions made, by the machine each touched, in the order made; `gh` collects any run
// action (rerun, watch), which no mode performs, and `other` a systemctl action on no single known unit.
function actionsOf(calls) {
  /** @type {Record<string, string[]>} */
  const actions = { linux: [], windows: [], mac: [], gh: [] };
  for (const [command, argv] of calls) {
    if (command === 'systemctl' && ['reset-failed', 'start', 'stop', 'restart'].includes(argv[1])) {
      const name = Object.keys(UNITS).find((key) => UNITS[key] === argv[2]);
      if (name && argv.length === 3) actions[name].push(argv[1]);
      else (actions.other ??= []).push(argv.join(' '));
    }
    if (command === 'ssh' && ['start', 'stop'].includes(argv.at(-1))) actions.mac.push(argv.at(-1));
    if (command === 'gh' && argv[0] === 'run' && argv[1] !== 'list') actions.gh.push(argv.join(' '));
  }
  return actions;
}

function runLaptop(args, world) {
  const output = outputSink();
  const laptop = fakeLaptop(world);
  const code = main(args, { run: laptop.run, output });
  const reruns = output.stdout.split('\n').filter((line) => line.startsWith('rerun:'));
  return { code, output, calls: laptop.calls, unscripted: laptop.unscripted, actions: actionsOf(laptop.calls), reruns };
}

const made = (calls, command, argv) => calls.some(([name, args]) => name === command && same(args, argv));
const noActions = { linux: [], windows: [], mac: [], gh: [] };
const openPull = (number, run) => ({ number, head: `job/${number}`, run });
const completed = { status: 'completed' };

test('recover: a queued job on a stopped service or agent starts it once, reset-failed first when failed, and exits 0', () => {
  const result = runLaptop(['recover'], {
    linux: 'active',
    windows: 'failed',
    mac: 'unloaded',
    pulls: [
      openPull(11, { id: 901, jobs: [queued('fabraik-laptop-linux'), queued('fabraik-laptop-windows')] }),
      openPull(12, { id: 902, jobs: [queued('fabraik-laptop-windows'), queued('fabraik-mac-macos')] }),
    ],
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: ['reset-failed', 'start'], mac: ['start'], gh: [] });
  assert.deepEqual(result.reruns, []);
  assert.deepEqual(result.unscripted, []);
});

test('recover: an ended job prints one rerun line per run, starts its stopped service, and neither watches nor reruns', () => {
  const result = runLaptop(['recover'], {
    linux: 'active',
    windows: 'inactive',
    // The Mac's state is read only for a job waiting on it, so an asleep Mac fails nothing here.
    mac: 'unreachable',
    pulls: [
      openPull(21, { id: 911, jobs: [ended('failure', 'fabraik-laptop-windows'), ended('cancelled', 'fabraik-laptop-linux')] }),
      openPull(22, { id: 912, jobs: [ended('cancelled', 'fabraik-laptop-linux')] }),
      openPull(23, { id: 913, jobs: [] }),
    ],
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual([...result.reruns].sort(), ['rerun: run 911', 'rerun: run 912']);
  assert.deepEqual(result.actions, { linux: [], windows: ['start'], mac: [], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('recover: exactly 100 open pull requests is an incomplete read, exit 1 with nothing started and no rerun line', () => {
  const pulls = Array.from({ length: 100 }, (_, index) => openPull(index + 1, { id: 2000 + index, jobs: [] }));
  const result = runLaptop(['recover'], { linux: 'active', windows: 'inactive', pulls });
  assert.equal(result.code, 1);
  assert.ok(made(result.calls, 'gh', RECOVER_PULLS), 'the open pull requests were read');
  assert.deepEqual(result.actions, noActions);
  assert.deepEqual(result.reruns, []);
  assert.deepEqual(result.unscripted, []);
});

test('recover: a failed read exits 1 with its cause, starting nothing and printing no rerun line', () => {
  const stalled = [openPull(31, { id: 921, jobs: [queued('fabraik-laptop-linux'), queued('fabraik-mac-macos')] })];
  const scenarios = [
    { failed: ['gh', RECOVER_PULLS], world: { linux: 'inactive', fail: ['pulls'], pulls: stalled } },
    { failed: ['systemctl', BOTH_STATES], world: { fail: ['services'], mac: 'loaded', pulls: stalled } },
    { failed: ['ssh', [...MAC, 'state']], world: { linux: 'active', mac: 'unreachable', pulls: stalled } },
  ];
  for (const { failed, world } of scenarios) {
    const result = runLaptop(['recover'], world);
    assert.equal(result.code, 1, `failed read: ${failed.join(' ')}`);
    assert.ok(made(result.calls, ...failed), `the failing read was made: ${failed.join(' ')}`);
    assert.notEqual(result.output.stderr, '');
    assert.deepEqual(result.actions, noActions, `failed read: ${failed.join(' ')}`);
    assert.deepEqual(result.reruns, []);
    assert.deepEqual(result.unscripted, []);
  }
});

test('recover: a job waiting on a service that is deactivating is an incomplete read, exit 1 naming the machine, nothing started', () => {
  const result = runLaptop(['recover'], {
    linux: 'active',
    windows: 'deactivating',
    pulls: [openPull(32, { id: 931, jobs: [queued('fabraik-laptop-windows')] })],
  });
  assert.equal(result.code, 1);
  assert.match(result.output.stderr, /windows/i);
  assert.deepEqual(result.actions, noActions);
  assert.deepEqual(result.reruns, []);
  assert.deepEqual(result.unscripted, []);
});

test('start: each needed service or agent that is stopped starts and reads back, one in progress is left, exit 0', () => {
  const result = runLaptop(['start'], {
    variables: { LINUX_TEST_RUNNER: 'laptop', WINDOWS_TEST_RUNNER: 'laptop', MACOS_TEST_RUNNER: 'mac' },
    linux: 'activating',
    windows: 'failed',
    mac: 'unloaded',
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: ['reset-failed', 'start'], mac: ['start'], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('start: Linux routes to the laptop in any capitalization, Windows and the Mac only on their exact values', () => {
  const result = runLaptop(['start'], {
    variables: { LINUX_TEST_RUNNER: 'Laptop', WINDOWS_TEST_RUNNER: 'Laptop', MACOS_TEST_RUNNER: 'Mac' },
    linux: 'inactive',
    windows: 'inactive',
    mac: 'unreachable',
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: ['start'], windows: [], mac: [], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('start: a failed variable read starts every stopped service and the Mac agent, says so, and exits 1', () => {
  const result = runLaptop(['start'], { fail: ['variables'], linux: 'inactive', windows: 'inactive', mac: 'unloaded' });
  assert.equal(result.code, 1);
  assert.deepEqual(result.actions, { linux: ['start'], windows: ['start'], mac: ['start'], gh: [] });
  assert.match(`${result.output.stdout}${result.output.stderr}`, /variable/i);
  assert.deepEqual(result.unscripted, []);
});

test('start: a Mac state read exiting 255 is a failed read, exit 1 with nothing started or stopped', () => {
  const result = runLaptop(['start'], {
    variables: { LINUX_TEST_RUNNER: 'laptop', WINDOWS_TEST_RUNNER: 'laptop', MACOS_TEST_RUNNER: 'mac' },
    mac: 'unreachable',
  });
  assert.equal(result.code, 1);
  assert.ok(made(result.calls, 'ssh', [...MAC, 'state']), 'the Mac state was read');
  assert.notEqual(result.output.stderr, '');
  assert.deepEqual(result.actions, noActions);
  assert.deepEqual(result.unscripted, []);
});

test('start: a needed service that is deactivating is an incomplete read, exit 1 naming the machine, nothing started', () => {
  const result = runLaptop(['start'], { variables: { WINDOWS_TEST_RUNNER: 'laptop' }, linux: 'active', windows: 'deactivating' });
  assert.equal(result.code, 1);
  assert.match(result.output.stderr, /windows/i);
  assert.deepEqual(result.actions, noActions);
  assert.deepEqual(result.unscripted, []);
});

test('start: a start that does not read back exits 1 without a second start', () => {
  const scenarios = [
    {
      world: { variables: { LINUX_TEST_RUNNER: 'laptop' }, linux: 'failed', startsTo: { linux: 'failed' } },
      actions: { linux: ['reset-failed', 'start'], windows: [], mac: [], gh: [] },
    },
    {
      world: { variables: { MACOS_TEST_RUNNER: 'mac' }, mac: 'unloaded', macStartsTo: 'unloaded' },
      actions: { linux: [], windows: [], mac: ['start'], gh: [] },
    },
  ];
  for (const { world, actions } of scenarios) {
    const result = runLaptop(['start'], world);
    assert.equal(result.code, 1);
    assert.deepEqual(result.actions, actions);
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop windows: no open pull request still running and no busy Windows runner stops the service, exit 0', () => {
  const result = runLaptop(['stop', 'windows'], { pulls: [openPull(41, completed), openPull(42, completed)] });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: ['stop'], mac: [], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('stop windows: the reread after stopping finds a run missing or not completed, so the service starts again', () => {
  for (const late of [openPull(43, { status: 'queued' }), openPull(44, undefined)]) {
    const result = runLaptop(['stop', 'windows'], {
      pulls: [openPull(41, completed)],
      pullsAfterStop: [openPull(41, completed), late],
    });
    assert.equal(result.code, 0, result.output.stderr);
    assert.deepEqual(result.actions, { linux: [], windows: ['stop', 'start'], mac: [], gh: [] }, late.head);
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop windows: a run still going or a busy Windows runner keeps the service running, exit 0', () => {
  const scenarios = [
    { pulls: [openPull(41, completed), openPull(45, { status: 'in_progress' })] },
    { pulls: [openPull(41, completed)], busy: { 'fabraik-laptop-windows': ['fabraik-laptop-windows-1'] } },
  ];
  for (const world of scenarios) {
    const result = runLaptop(['stop', 'windows'], world);
    assert.equal(result.code, 0, result.output.stderr);
    assert.ok(made(result.calls, 'gh', STOP_PULLS), 'the open pull requests were read');
    assert.deepEqual(result.actions, noActions);
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop windows: an unknown need stops nothing and exits 1', () => {
  const hundred = Array.from({ length: 100 }, (_, index) => openPull(index + 1, completed));
  const scenarios = [
    { read: ['gh', STOP_PULLS], world: { pulls: hundred } },
    { read: ['gh', STOP_PULLS], world: { fail: ['pulls'], pulls: [openPull(41, completed)] } },
    { read: ['gh', latestRun('job/41', 'status')], world: { fail: ['run job/41'], pulls: [openPull(41, completed)] } },
    { read: ['gh', busyRead('fabraik-laptop-windows')], world: { fail: ['runners'], pulls: [openPull(41, completed)] } },
  ];
  for (const { read, world } of scenarios) {
    const result = runLaptop(['stop', 'windows'], world);
    assert.equal(result.code, 1, `${read.join(' ')}`);
    assert.ok(made(result.calls, ...read), `the read was made: ${read.join(' ')}`);
    assert.deepEqual(result.actions, noActions, `${read.join(' ')}`);
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop mac: nothing needing the agent stops it, it reads back unloaded with no job machine, exit 0', () => {
  const result = runLaptop(['stop', 'mac'], { pulls: [openPull(51, completed)] });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: [], mac: ['stop'], gh: [] });
  assert.ok(made(result.calls, 'ssh', [...MAC, 'machines']), 'the job machine was checked gone');
  assert.deepEqual(result.unscripted, []);
});

test('stop mac: the reread after stopping finds a pending run, so the agent starts again', () => {
  const result = runLaptop(['stop', 'mac'], {
    pulls: [openPull(51, completed)],
    pullsAfterStop: [openPull(51, completed), openPull(52, { status: 'queued' })],
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: [], mac: ['stop', 'start'], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('stop mac: a stop that does not read back, still loaded or with its job machine left, exits 1', () => {
  for (const world of [{ macStopsTo: 'loaded' }, { jobMachineLingers: true }]) {
    const result = runLaptop(['stop', 'mac'], { pulls: [openPull(51, completed)], ...world });
    assert.equal(result.code, 1, JSON.stringify(world));
    assert.deepEqual(result.actions, { linux: [], windows: [], mac: ['stop'], gh: [] }, JSON.stringify(world));
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop mac: a busy Mac runner keeps the agent running with exit 0, a failed read with exit 1', () => {
  const scenarios = [
    { code: 0, world: { pulls: [openPull(51, completed)], busy: { 'fabraik-mac-macos': ['fabraik-mac-macos-1'] } } },
    { code: 1, world: { fail: ['pulls'], pulls: [openPull(51, completed)] } },
  ];
  for (const { code, world } of scenarios) {
    const result = runLaptop(['stop', 'mac'], world);
    assert.equal(result.code, code, JSON.stringify(world));
    assert.ok(made(result.calls, 'gh', STOP_PULLS), 'the open pull requests were read');
    assert.deepEqual(result.actions, noActions);
    assert.deepEqual(result.unscripted, []);
  }
});

test('stop windows mac: each machine is judged by its own runner label, so a busy Mac stops only Windows', () => {
  const result = runLaptop(['stop', 'windows', 'mac'], {
    pulls: [openPull(61, completed)],
    busy: { 'fabraik-mac-macos': ['fabraik-mac-macos-1'] },
  });
  assert.equal(result.code, 0, result.output.stderr);
  assert.deepEqual(result.actions, { linux: [], windows: ['stop'], mac: [], gh: [] });
  assert.deepEqual(result.unscripted, []);
});

test('--help prints the usage and exits 0 running nothing', () => {
  const { code, output, calls } = runMain(['--help'], 0);
  assert.equal(code, 0);
  assert.equal(output.stdout, `${CI_RUNNERS_HELP}\n`);
  assert.deepEqual(calls, []);
});

// A systemctl stub that fails stands in for a machine that is not the runner laptop; the real systemctl,
// ssh and gh are never run.
function runProcess(args) {
  const stubs = mkdtempSync(join(scratch, 'bin-'));
  const stub = join(stubs, 'systemctl');
  writeFileSync(stub, '#!/bin/sh\nexit 1\n');
  chmodSync(stub, 0o755);
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, PATH: `${stubs}${delimiter}${process.env.PATH}` },
  });
}

test('ci-runners as a process: recover with a failing systemctl stub exits 0 printing skipped', () => {
  const result = runProcess(['recover']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'skipped: not the runner laptop\n');
});

test('ci-runners as a process: invalid usage exits 2 printing the usage on stderr', () => {
  const result = runProcess(['stop', 'linux']);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /^usage: node scripts\/ci-runners\.mjs recover/);
  assert.equal(result.stdout, '');
});
