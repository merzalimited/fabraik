// ci-runners.mjs — the runner-lifecycle checks of docs/LOCAL-CI.md, as one command with fixed exit codes.
//
// Exit 0: complete, or `skipped: not the runner laptop`. Exit 1: a read failed, was malformed or incomplete, or a
// start or stop did not read back; nothing stops on unknown. Exit 2: bad usage, with nothing run.

import { spawnSync } from 'node:child_process';

const MACHINES = ['windows', 'mac'];

export const CI_RUNNERS_USAGE =
  'usage: node scripts/ci-runners.mjs recover\n' +
  '       node scripts/ci-runners.mjs start\n' +
  `       node scripts/ci-runners.mjs stop <${MACHINES.join('|')}> [...]\n` +
  '       node scripts/ci-runners.mjs --help';

export const CI_RUNNERS_HELP = [
  CI_RUNNERS_USAGE,
  '',
  '  recover            the stalled-check recovery at session start',
  '  start              the start check before a merge watch',
  '  stop <machine>...  the stop check after merge; name windows, mac or both',
  '  --help             this text, running nothing',
  '',
  'Off the runner laptop every mode prints "skipped: not the runner laptop" and exits 0.',
].join('\n');

const UNITS = { linux: 'fabraik-ci-linux.service', windows: 'fabraik-ci-windows.service' };
const MAC_SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'fabraik-mac'];
const MACHINE_NAMES = { linux: 'the Linux test machine', windows: 'the Windows test machine', mac: 'the Mac test machine' };
const JOB_LABELS = { 'fabraik-laptop-linux': 'linux', 'fabraik-laptop-windows': 'windows', 'fabraik-mac-macos': 'mac' };
const RUNNER_LABELS = { windows: 'fabraik-laptop-windows', mac: 'fabraik-mac-macos' };
const SERVICE_STATES = new Set(['active', 'reloading', 'inactive', 'failed', 'activating', 'deactivating', 'maintenance', 'refreshing']);
const STOPPED = new Set(['inactive', 'failed', 'unloaded']);
// gh pr list stops at its --limit, so a full page may hide more open pull requests.
const PULL_LIMIT = 100;

const JOBS_JQ = '.jobs[] | select(any(.labels[]; test("^fabraik-(laptop|mac)-"))) | select(.status == "queued" or ' +
  '(.runner_name == null and (.conclusion == "failure" or .conclusion == "cancelled") and ' +
  '(.completed_at | fromdateiso8601) - (.created_at | fromdateiso8601) >= 86400)) | ' +
  '[.status, (.conclusion // ""), (.labels[] | select(test("^fabraik-(laptop|mac)-"))), .name] | @tsv';

// A command that cannot start or times out has no status, so it reads as failed, never as success. The Mac's stop
// waits up to 130 seconds for launchd to unload the agent, so it alone gets a longer limit.
export function spawnRun(command, argv) {
  const timeout = command === 'ssh' && argv.at(-1) === 'stop' ? 150_000 : 60_000;
  const result = spawnSync(command, argv, { encoding: 'utf8', timeout });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

// A read whose answer cannot be trusted, or an action that failed or did not read back. The mode reports it and
// exits 1, acting on nothing further that depends on it.
class CheckFailure extends Error {}

function asCheckFailure(error) {
  if (!(error instanceof CheckFailure)) throw error;
  return error;
}

function outputLines(stdout) {
  return stdout.split('\n').filter((line) => line !== '');
}

function causeOf(result) {
  if (result.status === null) return 'it did not start or timed out';
  const detail = result.stderr.trim().split('\n')[0];
  return detail ? `it exited ${result.status}: ${detail}` : `it exited ${result.status}`;
}

// The Mac's stderr is never quoted, so no registration contents can reach the report.
function macCauseOf(status) {
  if (status === 255) return 'the Mac is unreachable; wake or log in to the Mac, or use hosted recovery';
  if (status === 2) return 'the Mac refused the command';
  return status === null ? 'it did not start or timed out' : `it exited ${status}`;
}

function read(run, argv, what) {
  const result = run('gh', argv);
  if (result.status !== 0) throw new CheckFailure(`the ${what} read failed: ${causeOf(result)}`);
  return outputLines(result.stdout);
}

function act(run, command, argv, what) {
  const result = run(command, argv);
  if (result.status !== 0) throw new CheckFailure(`${what} failed: ${causeOf(result)}`);
}

// systemctl is-active exits non-zero whenever no named unit is active, so the printed states, one per unit in the
// order named, are the answer.
function readServiceStates(run, names) {
  const result = run('systemctl', ['--user', 'is-active', ...names.map((name) => UNITS[name])]);
  const states = outputLines(result.stdout);
  if (states.length !== names.length || !states.every((state) => SERVICE_STATES.has(state))) {
    throw new CheckFailure(`the service state read printed no known state for each service (${causeOf(result)})`);
  }
  return Object.fromEntries(names.map((name, index) => [name, states[index]]));
}

function macRequest(run, request) {
  return run('ssh', [...MAC_SSH, request]).status;
}

function readMacState(run) {
  const status = macRequest(run, 'state');
  if (status === 0) return 'loaded';
  if (status === 1) return 'unloaded';
  throw new CheckFailure(`the Mac state read failed: ${macCauseOf(status)}`);
}

function readState(run, name) {
  return name === 'mac' ? readMacState(run) : readServiceStates(run, [name])[name];
}

function latestRun(run, head, field, pattern) {
  const argv = ['run', 'list', '--workflow', 'tests.yml', '--branch', head, '--limit', '1', '--json', field, '--jq', `.[].${field}`];
  const values = read(run, argv, `latest test run of ${head}`);
  if (values.length > 1 || (values.length === 1 && !pattern.test(values[0]))) {
    throw new CheckFailure(`the latest test run read of ${head} printed something other than one ${field}`);
  }
  return values[0] ?? '';
}

function readOpenPulls(run, argv) {
  const pulls = read(run, argv, 'open pull request');
  if (pulls.length >= PULL_LIMIT) throw new CheckFailure(`the open pull request read listed ${PULL_LIMIT}, so it may be incomplete`);
  return pulls;
}

// Starts a stopped service or agent and reads it back; a service reading `failed` is reset first.
function startMachine(run, output, name, state) {
  if (name === 'mac') {
    const status = macRequest(run, 'start');
    if (status !== 0) throw new CheckFailure(`the Mac agent did not start: ${macCauseOf(status)}`);
    if (readMacState(run) !== 'loaded') throw new CheckFailure('the Mac agent did not read back as loaded after its start');
  } else {
    const unit = UNITS[name];
    if (state === 'failed') act(run, 'systemctl', ['--user', 'reset-failed', unit], `the reset of ${unit}`);
    act(run, 'systemctl', ['--user', 'start', unit], `the start of ${unit}`);
    const after = readServiceStates(run, [name])[name];
    if (after !== 'active' && after !== 'activating') throw new CheckFailure(`${unit} did not start: it reads ${after}`);
  }
  output.log(`started: ${MACHINE_NAMES[name]}`);
  return true;
}

// Runs one action, reporting a CheckFailure on stderr; returns whether it completed.
function attempt(output, action) {
  try {
    return action();
  } catch (error) {
    output.error(`ci-runners: ${asCheckFailure(error).message}`);
    return false;
  }
}

// A service that is shutting down is neither up nor stopped, so the check is incomplete and nothing starts.
// Every start is otherwise attempted, so one machine that does not come up leaves the others started.
function startStopped(run, output, names, states) {
  const stopping = names.find((name) => states[name] === 'deactivating');
  if (stopping) throw new CheckFailure(`${MACHINE_NAMES[stopping]} is shutting down, so the check is incomplete`);
  return names
    .filter((name) => STOPPED.has(states[name]))
    .map((name) => attempt(output, () => startMachine(run, output, name, states[name])))
    .every(Boolean);
}

function parseStalledJob(line, pull, runId) {
  const fields = line.split('\t');
  const [status, conclusion, label, job] = fields;
  const machine = JOB_LABELS[label];
  const queued = status === 'queued' && conclusion === '';
  const ended = status === 'completed' && (conclusion === 'failure' || conclusion === 'cancelled');
  if (fields.length !== 4 || !machine || !(queued || ended)) {
    throw new CheckFailure(`the jobs read of run ${runId} printed a line that is not a stalled job`);
  }
  return { pull, runId, machine, ended, line: `${queued ? 'queued' : `ended ${conclusion}`} on ${label}: ${job}` };
}

function recover(run, output) {
  const states = readServiceStates(run, ['linux', 'windows']);
  const pullsArgv = ['pr', 'list', '--state', 'open', '--limit', String(PULL_LIMIT), '--json', 'number,headRefName',
    '--jq', '.[] | [.number, .headRefName] | @tsv'];
  const stalled = [];
  for (const line of readOpenPulls(run, pullsArgv)) {
    const [number, head, extra] = line.split('\t');
    if (!/^\d+$/.test(number) || !head || extra !== undefined) {
      throw new CheckFailure('the open pull request read printed a line that is not a number and a branch');
    }
    const runId = latestRun(run, head, 'databaseId', /^\d+$/);
    if (runId === '') continue;
    const jobsArgv = ['api', '--paginate', `repos/zaingulel/fabraik/actions/runs/${runId}/jobs?per_page=100`, '--jq', JOBS_JQ];
    for (const job of read(run, jobsArgv, `jobs of run ${runId}`)) stalled.push(parseStalledJob(job, `#${number} (${head})`, runId));
  }
  const needed = Object.keys(MACHINE_NAMES).filter((name) => stalled.some((job) => job.machine === name));
  if (needed.includes('mac')) states.mac = readMacState(run);

  for (const job of stalled) output.log(`stalled: pull request ${job.pull}, run ${job.runId}, ${job.line}`);
  if (stalled.length === 0) output.log('nothing stalled');
  if (!startStopped(run, output, needed, states)) return false;
  // GitHub reruns only a completed run, so the session watches each run to its end and then reruns it.
  for (const runId of new Set(stalled.filter((job) => job.ended).map((job) => job.runId))) output.log(`rerun: run ${runId}`);
  return true;
}

function neededMachines(run) {
  const variablesArgv = ['variable', 'list', '--json', 'name,value', '--jq',
    '.[] | select(.name | endswith("_TEST_RUNNER")) | [.name, .value] | @tsv'];
  const routes = {};
  for (const line of read(run, variablesArgv, 'route variable')) {
    const tab = line.indexOf('\t');
    if (tab < 0) throw new CheckFailure('the route variable read printed a line that is not a name and a value');
    routes[line.slice(0, tab)] = line.slice(tab + 1);
  }
  return [
    routes.LINUX_TEST_RUNNER?.toLowerCase() === 'laptop' && 'linux',
    routes.WINDOWS_TEST_RUNNER === 'laptop' && 'windows',
    routes.MACOS_TEST_RUNNER === 'mac' && 'mac',
  ].filter(Boolean);
}

function start(run, output) {
  let needed;
  let variablesRead = true;
  try {
    needed = neededMachines(run);
  } catch (error) {
    output.error(`ci-runners: ${asCheckFailure(error).message}, so every stopped service and the Mac agent are started`);
    needed = Object.keys(MACHINE_NAMES);
    variablesRead = false;
  }
  output.log(`needed: ${needed.length > 0 ? needed.map((name) => MACHINE_NAMES[name]).join(', ') : 'none'}`);
  const states = readServiceStates(run, ['linux', 'windows']);
  if (needed.includes('mac')) states.mac = readMacState(run);
  return startStopped(run, output, needed, states) && variablesRead;
}

// The stop check's first two reads: why an open pull request still needs a test machine, or '' when every
// listed pull request's latest test run has completed.
function pendingRun(run) {
  const heads = readOpenPulls(run, ['pr', 'list', '--state', 'open', '--limit', String(PULL_LIMIT), '--json', 'headRefName',
    '--jq', '.[].headRefName']);
  for (const head of heads) {
    const status = latestRun(run, head, 'status', /^[a-z_]+$/);
    if (status === '') return `${head} has no test run yet`;
    if (status !== 'completed') return `the latest test run of ${head} is ${status}`;
  }
  return '';
}

function busyRunner(run, name) {
  const label = RUNNER_LABELS[name];
  const busy = read(run, ['api', '--paginate', 'repos/zaingulel/fabraik/actions/runners?per_page=100', '--jq',
    `.runners[] | select(.busy and any(.labels[]; .name == "${label}")) | .name`], `busy ${label} runner`);
  return busy.length > 0 ? `${busy.join(', ')} is busy` : '';
}

// Stops the agent, then proves it gone: the state read exits 1 and no job machine is left.
function stopMacAgent(run) {
  const status = macRequest(run, 'stop');
  if (status !== 0) throw new CheckFailure(`the Mac agent did not stop: ${macCauseOf(status)}`);
  if (readMacState(run) !== 'unloaded') throw new CheckFailure('the Mac agent still reads loaded after its stop');
  const machines = run('ssh', [...MAC_SSH, 'machines']);
  if (machines.status !== 0) throw new CheckFailure(`the Mac machines read failed: ${macCauseOf(machines.status)}`);
  if (outputLines(machines.stdout).includes('fabraik-ci-macos-job')) {
    throw new CheckFailure('the Mac job machine is still there after the stop; the next start deletes it');
  }
}

function stopMachine(run, output, name) {
  let need;
  try {
    need = pendingRun(run) || busyRunner(run, name);
  } catch (error) {
    throw new CheckFailure(`${MACHINE_NAMES[name]} is still on because ${asCheckFailure(error).message}`);
  }
  if (need) {
    output.log(`${MACHINE_NAMES[name]} is still on: ${need}`);
    return true;
  }
  if (name === 'mac') stopMacAgent(run);
  else act(run, 'systemctl', ['--user', 'stop', UNITS.windows], `the stop of ${UNITS.windows}`);
  output.log(`stopped: ${MACHINE_NAMES[name]}`);

  // A delivery that read the machine as running just before the stop would otherwise wait on a stopped runner, and
  // a reread that fails cannot rule that out, so either starts the machine again.
  let rereadFailure;
  let lateNeed;
  try {
    lateNeed = pendingRun(run);
  } catch (error) {
    rereadFailure = asCheckFailure(error);
    lateNeed = `the reread after the stop failed: ${rereadFailure.message}`;
  }
  if (!lateNeed) return true;
  output.log(`${MACHINE_NAMES[name]} is needed again: ${lateNeed}`);
  const state = readState(run, name);
  if (STOPPED.has(state)) startMachine(run, output, name, state);
  if (rereadFailure) throw rereadFailure;
  return true;
}

function stop(run, output, machines) {
  return [...new Set(machines)]
    .map((name) => attempt(output, () => stopMachine(run, output, name)))
    .every(Boolean);
}

function validUsage(args) {
  const [mode, ...rest] = args;
  if (mode === 'recover' || mode === 'start') return rest.length === 0;
  if (mode === 'stop') return rest.length > 0 && rest.every((machine) => MACHINES.includes(machine));
  return false;
}

/**
 * @param {string[]} [args]
 * @param {{ run?: typeof spawnRun, output?: Pick<Console, 'log' | 'error'> }} [options]
 */
export function main(args = process.argv.slice(2), { run = spawnRun, output = console } = {}) {
  if (args.includes('--help')) {
    if (args.length > 1) {
      output.error(CI_RUNNERS_USAGE);
      return 2;
    }
    output.log(CI_RUNNERS_HELP);
    return 0;
  }
  if (!validUsage(args)) {
    output.error(CI_RUNNERS_USAGE);
    return 2;
  }
  if (run('systemctl', ['--user', 'cat', 'fabraik-ci-linux.service']).status !== 0) {
    output.log('skipped: not the runner laptop');
    return 0;
  }
  const [mode, ...machines] = args;
  const check = { recover, start, stop }[mode];
  return attempt(output, () => check(run, output, machines)) ? 0 : 1;
}
