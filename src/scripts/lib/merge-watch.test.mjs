// merge-watch.test.mjs: the merge watch's exit contract and required-check rules, and the draft wait's exit contract,
// through the fake-gh seam.
//
// Merge watch scenarios run `main` with an in-memory ghExec, a fake clock, an in-memory event route whose waits move
// that clock to the next scripted event or deadline, and a recording sleep the merge watch must leave unused; the
// draft wait still sleeps, and its sleep returns at once. The pull-request
// form's argument contract and terminal success/failure cases run the real command as a subprocess with the same fake
// replies, over a fake gh whose `webhook forward` starts a fake extension child. The draft wait also has positive,
// provenance-refusal and credential-diagnostic process cases in fresh Git
// repositories, isolated from machine and environment Git configuration.
// The cloud draft case also runs under an injected URL rewrite.
// The event route runs `openEventRoute` in memory with a scripted forwarder, an injected process table and process
// ender, a fake clock and a temporary record folder; its five wire cases run it in Node over that fake gh, and read
// the real process table (`ps`, or PowerShell on Windows), one of them recovering from a crashed run with the real
// process ender. One more wire case stops the command with SIGTERM.
// One case runs `main` with its default GitHub read over a fake gh named in this process's `BOARD_TOOLKIT_GH`, beside a
// real `herdrCommand` record read over a stand-in `hc`, so a held GitHub read is shown to leave that record read free.
//
// Recurring cost: no subprocess for in-memory scenarios, and one temporary record folder per in-memory route case; CLI
// wire proofs start Node for the command and each faked gh call, with no network, and the pull-request form's also
// start the fake extension child and read the process table. The three draft wire cases initialize Git repositories.
// The six event-route wire cases each start Node, the fake gh and its extension child, and read the process table; the
// recovery case starts Node twice. The pinned cleanup case initializes one Git repository with a worktree, writes its
// commit's snapshot, and starts the command six times from that snapshot; the drifted Codex job's case and the recorded
// runtime's case do the same with four and five starts, those in a Herdr terminal over a stand-in `hc`. The held-read case
// starts Node about five times, once for the stand-in `hc` and once for each faked gh call, in one to two seconds.
// The delivery route's early-failure case starts the command four times, twice from a temporary settings folder.
// The Home job's delivery case initializes a Home and two clones with worktrees, writes the Home commit's snapshot, and
// runs `main` in process over the Herdr add-on's delivery world five times, holding the lane once.
// Removal condition: retire with scripts/merge-watch.mjs, and the draft-wait tests with its `--draft` mode.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
// The file's own `readRecord` reads a route record, so the Herdr record read takes another name here.
import { herdrCommand, readRecord as readHerdrRecord } from './board-claim.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { parseJobHistory } from './job-history.mjs';
import { presentRuntimes } from './runtimes.mjs';
import { CODEX_SHARED_CONTRACTS, repairWorkflowSnapshot, workflowStore } from './workflow-pin.mjs';
// A namespace import, so a missing export fails where it is called rather than when the file loads.
import * as watchLib from './merge-watch.mjs';
import { main } from '../merge-watch.mjs';

const CLI = fileURLToPath(new URL('../merge-watch.mjs', import.meta.url));
const USAGE = 'usage: node scripts/merge-watch.mjs <pull-request-number> | --draft job/<issue>';


// Each state-view call advances the scenario; checks, workflow runs and jobs use that step and the last step repeats.
// A reply is [exit code, body]. Rules preserve gh's pagination/slurp behavior, and both paths refuse missing arguments.
function scenarioReply(args, scenario) {
  const refuse = (why) => [99, 'fake gh: ' + why + ': ' + args.join(' ')];
  const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  if (args.includes('--jq')) return refuse('the fake applies no --jq');
  if (scenario.draft) {
    // This function is serialized into fake-gh, so its command oracle cannot use the outer test constants.
    const expectedRepo = ['repo', 'view', '--json', 'id', '--', scenario.draft.origin];
    const expectedList = ['pr', 'list', '--repo', scenario.draft.origin, '--head', 'job/7', '--state', 'open', '--json', 'number,state,headRefName,headRepository,isCrossRepository'];
    if (JSON.stringify(args) === JSON.stringify(expectedRepo)) return [0, '{"id":"R_origin"}'];
    if (JSON.stringify(args) === JSON.stringify(expectedList)) return scenario.draft.reply;
    return refuse('draft read was not bound to origin');
  }
  const step = (n) => scenario.steps[Math.min(n, scenario.steps.length) - 1];
  if (scenario.origin && JSON.stringify(args) === JSON.stringify(['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', scenario.origin.url])) return scenario.origin.reply;
  if (args[0] === 'pr') {
    if (!args.includes('7')) return refuse('<pr> was not passed');
    if (args[1] === 'view' && flag('--json') === 'baseRefName,headRefName,isCrossRepository') return scenario.base;
    if (args[1] === 'view' && flag('--json') === 'state,isDraft,headRefOid,baseRefName') {
      scenario.n += 1;
      return step(scenario.n).identity;
    }
    const fields = args[1] === 'view' ? (flag('--json') ?? '').split(',') : [];
    if (['state', 'mergeStateStatus', 'headRefOid'].every((field) => fields.includes(field)) && fields.every((field) => ['state', 'mergeStateStatus', 'headRefOid', 'autoMergeRequest'].includes(field))) {
      scenario.n += 1;
      const [code, body] = step(scenario.n).view;
      if (code !== 0) return [code, body];
      // Real gh returns only the fields asked for.
      return [code, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(body)).filter(([field]) => fields.includes(field))))];
    }
    if (args[1] === 'checks' && args.includes('--required') && flag('--json') === 'name,bucket,link') {
      return step(scenario.n).checks;
    }
    return refuse('unexpected pr call');
  }
  if (args[0] === 'api') {
    if (args.includes('rate_limit')) return [0, JSON.stringify({ resources: { graphql: { limit: 5000, remaining: 5000, reset: 0 } } })];
    const path = args.find((arg) => arg.startsWith('repos/'));
    if (!path || !path.startsWith('repos/{owner}/{repo}/')) return refuse('api path without repos/{owner}/{repo}/');
    if (path === 'repos/{owner}/{repo}/branches/trunk') return scenario.branch;
    if (path === 'repos/{owner}/{repo}/rules/branches/trunk') {
      scenario.rulesReads = (scenario.rulesReads ?? 0) + 1;
      const rules = scenario.rulesReads > 1 && scenario.laterRules ? scenario.laterRules : scenario.rules;
      const [code, pages] = rules;
      if (code !== 0) return rules;
      if (!args.includes('--paginate')) return [0, JSON.stringify(pages[0])];
      return [0, args.includes('--slurp') ? JSON.stringify(pages) : pages.map((page) => JSON.stringify(page)).join('')];
    }
    // The stall reads: the pull request's timeline, the head commit's workflow runs and a run's jobs, each paged.
    const paged = args.includes('--paginate') && args.includes('--slurp');
    const stallRead = (reply) => (paged ? reply : refuse('a stall read was not paginated and slurped'));
    if (path === 'repos/{owner}/{repo}/issues/7/timeline?per_page=100') return stallRead(scenario.timeline);
    if (/^repos\/\{owner\}\/\{repo\}\/actions\/runs\?head_sha=[0-9a-f]{40}&per_page=100$/.test(path)) {
      return stallRead(step(scenario.n).runs);
    }
    if (/^repos\/\{owner\}\/\{repo\}\/actions\/runs\/\d+\/jobs\?per_page=100$/.test(path)) return stallRead(step(scenario.n).jobs);
    if (path.startsWith('repos/{owner}/{repo}/actions/')) {
      return scenario.actions[path.slice('repos/{owner}/{repo}/actions/'.length)] ?? refuse('unknown actions path');
    }
    return refuse('the base branch was not substituted');
  }
  return refuse('unexpected gh call');
}

const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const OTHER_HEAD = 'b2c3d4e5f60718293a4b5c6d7e8f9012345678a1';

const view = (state, mergeStateStatus, headRefOid = HEAD, autoMergeRequest = /** @type {unknown} */ (null)) => [0, JSON.stringify({ state, mergeStateStatus, headRefOid, autoMergeRequest })];
const checks = (byName) => [0, JSON.stringify(Object.entries(byName).map(([name, bucket]) => ({ name, bucket })))];

const OPEN_BLOCKED = view('OPEN', 'BLOCKED');
const QUEUED = { enabledAt: '2026-01-01T10:00:00Z', mergeMethod: 'SQUASH' };
const MERGED = { view: view('MERGED', 'CLEAN'), checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) };

// The stall reads' replies: GitHub's `--paginate --slurp` pages of the head's workflow runs and a run's jobs.
const RUN_CREATED = '2026-01-01T10:01:00Z';
const runsReply = (...items) => [0, JSON.stringify([{ workflow_runs: items }])];
const workflowRun = (id, status, created_at = RUN_CREATED) => ({ id, status, created_at });
const jobsReply = (...items) => [0, JSON.stringify([{ jobs: items }])];
const testJob = (overrides = {}) => ({ id: 901, name: 'test (linux)', status: 'queued', runner_name: null, labels: ['self-hosted', 'linux'], ...overrides });

// A pass with required checks pending, so the watch waits; `runs` and `jobs` default to a finished run on the head,
// whose jobs nobody reads. A pass with no required check reported is the one the no-run clock runs on.
const PENDING = checks({ test: 'pending', 'sweep-scope': 'pending' });
const UNREPORTED = [1, "no required checks reported on the 'job/7' branch"];
const NO_RUNS = runsReply();
const NO_RUN_PASS = { view: OPEN_BLOCKED, checks: UNREPORTED, runs: NO_RUNS };
// Checks pending on a run in progress whose job has its runner, so no stall clock runs and the watch waits with no
// deadline; and the same pass while GitHub has not yet worked out whether the pull request can merge.
const CHECKS_RUNNING = {
  view: OPEN_BLOCKED,
  checks: PENDING,
  runs: runsReply(workflowRun(501, 'in_progress')),
  jobs: jobsReply(testJob({ status: 'in_progress', runner_name: 'runner-1' })),
};
const UNKNOWN_RUNNING = { ...CHECKS_RUNNING, view: view('OPEN', 'UNKNOWN') };

// The base branch requires `classic` through classic protection and `ruled` through a ruleset; the default union is
// split across the two sources so dropping either read shows. The rules come as two pages, the ruleset's checks on
// page two so reading page one alone shows; `extraRules` joins page two. `branch` or `rules` replaces that read's
// reply, `laterRules` every rules read after the first, and `base` the base-branch read's. `actions` maps a path under `actions/` to its reply. A step's `runs` and
// `jobs` replace that pass's workflow run and job replies. `timeline` replaces the pull request timeline's reply, which
// defaults to one page with no event, a pull request that was never a draft.
/**
 * @typedef {{ classic?: string[], ruled?: string[], extraRules?: object[], base?: unknown[], branch?: unknown[], rules?: unknown[], laterRules?: unknown[],
 *   actions?: Record<string, unknown[]>, draft?: { origin: string, reply: unknown[] }, origin?: { url: string, reply: unknown[] }, timeline?: unknown[] }} ScenarioOptions
 */
/** @param {object[]} steps @param {ScenarioOptions} [options] */
function createScenario(steps, { classic = ['test'], ruled = ['sweep-scope'], extraRules = [], base, branch, rules, laterRules, actions = {}, draft, origin, timeline } = {}) {
  return {
    steps: steps.map((step) => ({
      runs: runsReply(workflowRun(501, 'completed')),
      jobs: jobsReply(),
      identity: [0, JSON.stringify({ state: 'OPEN', isDraft: false, headRefOid: HEAD, baseRefName: 'trunk' })],
      ...step,
    })),
    draft,
    origin,
    laterRules,
    timeline: timeline ?? [0, JSON.stringify([[]])],
    n: 0,
    actions,
    base: base ?? [0, JSON.stringify({ baseRefName: 'trunk', headRefName: 'job/7', isCrossRepository: false })],
    branch: branch ?? [0, JSON.stringify({ protection: { required_status_checks: { contexts: classic } } })],
    rules: rules ?? [0, [
      [{ type: 'pull_request', parameters: {} }],
      [
        { type: 'required_status_checks', parameters: { required_status_checks: ruled.map((context) => ({ context })) } },
        ...extraRules,
      ],
    ]],
  };
}

// A scenario folder for the fake gh, holding the fake extension its `webhook forward` runs.
function writeScenario(steps, options) {
  const dir = mkdtempSync(join(tmpdir(), 'merge-watch-scenario-'));
  writeFileSync(join(dir, 'scenario.json'), JSON.stringify(createScenario(steps, options)));
  writeFileSync(join(dir, 'n'), '0');
  writeFileSync(join(dir, 'calls'), '');
  mkdirSync(join(dir, 'gh-webhook'));
  writeFileSync(join(dir, 'gh-webhook', 'gh-webhook.cjs'), EXTENSION_SCRIPT);
  return dir;
}

function readCalls(dir) {
  return readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function callKind([group, command, ...rest]) {
  if (group === 'pr' && command === 'view') return rest.includes('baseRefName,headRefName,isCrossRepository') ? 'base' : 'view';
  if (group === 'pr' && command === 'checks') return 'checks';
  if (group === 'api' && command === 'rate_limit') return 'rate_limit';
  const apiPath = group === 'api' ? [command, ...rest].find((arg) => arg.startsWith('repos/')) ?? '' : '';
  if (apiPath.endsWith('/timeline?per_page=100')) return 'timeline';
  if (apiPath.includes('/actions/runs?head_sha=')) return 'runs';
  if (apiPath.endsWith('/jobs?per_page=100')) return 'jobs';
  if (group === 'api' && [command, ...rest].some((arg) => arg.startsWith('repos/{owner}/{repo}/actions/'))) return 'actions';
  if (group === 'api') return [command, ...rest].some((arg) => arg.includes('/rules/branches/')) ? 'rules' : 'branch';
  return 'other';
}

const WRITE_FLAG = /^(-X|--method|-f|--raw-field|-F|--field|--input)(=|$)|^-[XfF]./;

// Reads only: pull request/repository queries, or an `api` GET carrying no method, field or body flag.
function readsOnly(call) {
  const [group, command] = call;
  return (group === 'pr' && (command === 'view' || command === 'checks' || command === 'list'))
    || (group === 'repo' && command === 'view')
    || (group === 'api' && !call.some((arg) => WRITE_FLAG.test(arg)));
}

function assertReadOnly(calls) {
  for (const call of calls) {
    assert.ok(readsOnly(call), `the watch must only read GitHub state, but called: gh ${call.join(' ')}`);
  }
}

// Webhook payload bodies as a forward's stdout line carries them, shaped after GitHub's webhook payload reference; the
// ping's top-level keys are those the trial recorded.
const MIN = 60_000;
const SENDER = { repository: { id: 1, full_name: 'owner/repo' }, sender: { login: 'owner', type: 'User' } };
const PING_EVENT = {
  zen: 'Responsive is better than fast.',
  hook_id: 81,
  hook: { type: 'Repository', id: 81, name: 'cli', active: true, events: ['check_run', 'pull_request', 'push', 'status', 'workflow_job'] },
  ...SENDER,
};
const pullRequestEvent = (number, action = 'synchronize') => ({
  action,
  number,
  pull_request: { number, state: action === 'closed' ? 'closed' : 'open', merged: action === 'closed', head: { ref: 'job/7', sha: HEAD }, base: { ref: 'trunk' } },
  ...SENDER,
});
const checkRunEvent = (action, head_sha) => ({
  action,
  check_run: { id: 61, name: 'test', head_sha, status: action === 'completed' ? 'completed' : 'queued', conclusion: action === 'completed' ? 'failure' : null, pull_requests: [{ number: 7 }] },
  ...SENDER,
});
const workflowJobEvent = (action, head_sha) => ({
  action,
  workflow_job: { id: 901, run_id: 501, head_sha, name: 'test (linux)', status: action, labels: ['self-hosted', 'linux'], runner_name: null },
  ...SENDER,
});
const pushEvent = (ref) => ({ ref, before: OTHER_HEAD, after: HEAD, created: false, deleted: false, forced: false, commits: [], head_commit: null, ...SENDER });
const statusEvent = (sha) => ({ id: 71, sha, name: 'owner/repo', context: 'ci/legacy', state: 'success', target_url: null, branches: [], commit: { sha }, ...SENDER });
const PR_EVENT = pullRequestEvent(7);

// The in-memory route's scripts: no event in an hour, and no event in ten minutes, after which the route ends.
const SILENCE = { arrivals: [] };
const TEN_SILENT_MINUTES = { arrivals: [], endAt: 10 * MIN };
const ROUTE_ENDED = 'the GitHub event route stopped: the scripted silence ran out; run the watch again';
const START_CLOCK = 1_700_000_000_000;

// Runs the command in-process against the scenario. The fake clock starts at an arbitrary moment and moves only to
// where a wait on the event route ends: `events.arrivals` are [offset in ms, payload] pairs, judged relevant by the
// library's own `isRelevantEvent` against the context the watch passes, and an irrelevant one is passed over; a wait
// whose `deadline` (an absolute time on the clock) comes before the next event ends there, while an event at or before a
// due deadline is taken first, as the route takes a queued event first; with neither, the
// route ends at `events.endAt`, an hour by default. Without `events` a relevant event arrives every 30 seconds, so each
// wait ends in the next pass. Each pull request read moves the clock on by `viewTakes` ms, none by default. A sleep or
// wait past the hundredth means the watch never stopped. With `held`, the armed head of a held Claude delivery, it
// runs `watchMerge` itself on the same route, given that head as `coordinated.head`, as the held delivery passes it.
/** @typedef {{ arrivals: [number, object][], endAt?: number }} WatchEvents */
/** @param {object[]} steps @param {ScenarioOptions & { events?: WatchEvents, viewTakes?: number, held?: string, mainOptions?: object }} [options] */
async function watch(steps, { events, viewTakes = 0, held, mainOptions = {}, ...options } = {}) {
  const scenario = createScenario(steps, options);
  const calls = [];
  const callTimes = [];
  let clock = START_CLOCK;
  const ghExec = (args) => {
    calls.push(args);
    callTimes.push(clock - START_CLOCK);
    if (callKind(args) === 'view') clock += viewTakes;
    const [code, body] = scenarioReply(args, scenario);
    if (code === 0) return body + '\n';
    throw Object.assign(new Error(body), { status: code, stdout: '', stderr: body + '\n' });
  };
  const lines = [];
  const sleeps = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const sleep = async (ms) => {
    sleeps.push(ms);
    clock += ms;
    if (sleeps.length > 100) throw new Error('the watch did not stop');
  };
  const queue = events ? [...events.arrivals].sort((a, b) => a[0] - b[0]) : undefined;
  const endAt = events?.endAt ?? 60 * MIN;
  let nextDefault = 30_000;
  const wakes = [];
  const nextWake = async ({ deadline, context }) => {
    const wait = { at: clock - START_CLOCK, deadline: typeof deadline === 'number' ? deadline - START_CLOCK : undefined, context };
    wakes.push(wait);
    if (wakes.length > 100) throw new Error('the watch did not stop');
    for (;;) {
      const [arrival, payload] = queue ? (queue[0] ?? [Infinity]) : [nextDefault, PR_EVENT];
      // As the route does, an event that has arrived by the time a deadline is due is taken before that deadline.
      const eventFirst = arrival <= endAt && (wait.deadline === undefined || arrival <= Math.max(clock - START_CLOCK, wait.deadline));
      if (!eventFirst && wait.deadline !== undefined && wait.deadline <= endAt) {
        clock = Math.max(clock, START_CLOCK + wait.deadline);
        wait.wake = 'deadline';
        return { wake: 'deadline' };
      }
      if (arrival > endAt) {
        clock = Math.max(clock, START_CLOCK + endAt);
        wait.wake = 'ended';
        return { wake: 'ended', reason: ROUTE_ENDED };
      }
      if (queue) queue.shift();
      else nextDefault += 30_000;
      clock = Math.max(clock, START_CLOCK + arrival);
      if (watchLib.isRelevantEvent(payload, context)) {
        wait.wake = 'event';
        return { wake: 'event' };
      }
    }
  };
  let closes = 0;
  const openRoute = async () => ({ nextWake, close: async () => { closes += 1; } });
  let status;
  if (held === undefined) {
    status = await main(['7'], { ghExec, output, sleep, now: () => clock, openRoute, ...mainOptions });
  } else {
    const coordinated = { repo: 'owner/repo', beforeForward: async () => {}, head: held };
    const watchOptions = { pr: '7', ghExec, now: () => clock, nextWake, coordinated };
    const { exitCode, reason } = await watchLib.watchMerge(watchOptions);
    status = exitCode;
    lines.push(reason);
  }
  assertReadOnly(calls);
  const viewTimes = callTimes.filter((_, index) => callKind(calls[index]) === 'view');
  return {
    status, lines, last: lines.at(-1), sleeps, wakes, closes, calls, callTimes, viewTimes,
    stoppedAt: clock - START_CLOCK, reads: viewTimes.length,
  };
}

const deadlinesOf = (run) => run.wakes.map((wait) => wait.deadline);

// What every event wait holds: the timer stays unused, and the route is closed once when the watch stops.
function assertWaitedOnEvents(run, label = 'the watch') {
  assert.deepEqual(run.sleeps, [], `${label} must make no read on a timer`);
  assert.equal(run.closes, 1, `${label} must close its event route once when it stops`);
}

function runCli(args, steps = [MERGED], options) {
  const dir = writeScenario(steps, options);
  // The draft wait reads origin through git, so no machine-wide config and no config injected through the
  // environment, such as a cloud platform's url.<base>.insteadOf rewrite, may change the URL it reads. The pull
  // request form opens its event route over the same fake gh, with its record in the scenario folder.
  const env = routeGh.env(
    {
      MERGE_WATCH_SCENARIO: dir,
      XDG_STATE_HOME: join(dir, 'state'),
      GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'),
      GIT_CONFIG_NOSYSTEM: '1',
      ...(options?.draft ? { GH_REPO: 'foreign/elsewhere' } : {}),
      ...options?.env,
    },
    ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS'],
  );
  const originUrl = options?.draft?.origin ?? options?.origin?.url;
  if (originUrl) {
    for (const gitArgs of [['init', '--quiet'], ['remote', 'add', 'origin', originUrl]]) {
      const setup = spawnSync('git', gitArgs, { cwd: dir, encoding: 'utf8', env });
      assert.equal(setup.status, 0, setup.stderr || setup.error?.message || 'git setup failed with no output');
    }
  }
  const run = spawnSync(process.execPath, [CLI, ...args], {
    ...(options?.draft || options?.origin ? { cwd: dir } : options?.cwd ? { cwd: options.cwd } : {}),
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...env, ...options?.childEnv },
  });
  const calls = readCalls(dir);
  rmSync(dir, { recursive: true, force: true });
  for (const call of calls.filter((call) => call[0] === 'webhook')) assert.deepEqual(call, FORWARD_ARGS, 'the one forward is on the watched repository');
  assertOwnHookWrites(calls.filter((call) => call[0] !== 'webhook'), [WIRE_HOOK_ID]);
  return { ...run, calls, lastOut: run.stdout.trimEnd().split('\n').at(-1) };
}

// The `--checks` wait's origin: the repository the worktree's origin names and the one GitHub reports for it, whose
// default branch is the scenario's `trunk`.
const ORIGIN = {
  url: 'https://github.com/owner/repo.git',
  reply: [0, JSON.stringify({ id: 'R_origin', nameWithOwner: 'owner/repo', defaultBranchRef: { name: 'trunk' } })],
};
const CHECKS_USAGE = 'usage: node scripts/merge-watch.mjs --checks <pull-request-number> <full-head> <ready> <deadline>, each time UTC YYYY-MM-DDTHH:MM:SSZ';
const at = (minutes) => new Date(START_CLOCK + minutes * MIN).toISOString().replace('.000Z', 'Z');
const CHECKS_PASSED = checks({ test: 'pass', 'sweep-scope': 'skipping' });

// Runs `--checks` in-process against the scenario on a fake clock that starts at START_CLOCK and moves only by sleeps and
// by a step's `identityTakes` ms after its identity reply, and by `rulesTakes` ms after every rules reply but the first.
// `ready` and `deadline` are minutes from START_CLOCK. One synchronous `ghExec(args, env)` serves every read and records the
// environment each was given. A sleep past the two-hundredth, or a clock past 50 minutes, means the wait never stopped.
/** @param {object[]} steps @param {ScenarioOptions & { ready?: number, deadline?: number, env?: object, rulesTakes?: number, gitEnv?: (clock: { advance: (ms: number) => void }) => object }} [options] */
async function checksWait(steps, { ready = 0, deadline = ready + 45, env = { GH_HOST: 'ghe.example.com' }, rulesTakes = 0, gitEnv, ...scenarioOptions } = {}) {
  const scenario = createScenario(steps, { origin: ORIGIN, ...scenarioOptions });
  const calls = [];
  const envs = [];
  const callTimes = [];
  let clock = START_CLOCK;
  let rulesReads = 0;
  const ghExec = (args, callEnv) => {
    calls.push(args);
    envs.push(callEnv);
    callTimes.push(clock - START_CLOCK);
    const [code, body] = scenarioReply(args, scenario);
    const kind = callKind(args);
    if (kind === 'view') clock += /** @type {{ identityTakes?: number }} */ (scenario.steps[Math.min(scenario.n, scenario.steps.length) - 1]).identityTakes ?? 0;
    if (kind === 'rules' && ++rulesReads > 1) clock += rulesTakes;
    if (code === 0) return body + '\n';
    throw Object.assign(new Error(body), { status: code, stdout: '', stderr: body + '\n' });
  };
  const gitCalls = [];
  const gitExec = (gitArgs) => {
    gitCalls.push(gitArgs);
    return (scenarioOptions.origin ?? ORIGIN).url + '\n';
  };
  let gitEnvCalls = 0;
  const gitEnvOption = gitEnv ? { gitEnv: () => { gitEnvCalls += 1; return gitEnv({ advance: (ms) => { clock += ms; } }); } } : {};
  const lines = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const sleepTimes = [];
  const sleep = async (ms) => {
    sleepTimes.push(ms);
    clock += ms;
    if (sleepTimes.length > 200 || clock - START_CLOCK > 50 * MIN) throw new Error('the watch did not stop');
  };
  const status = await main(['--checks', '7', HEAD, at(ready), at(deadline)], { ghExec, gitExec, output, now: () => clock, sleep, env, ...gitEnvOption });
  assertReadOnly(calls);
  return { status, lines, last: lines.at(-1), calls, gitCalls, gitEnvCalls, envs, callTimes, sleepTimes, stoppedAt: clock - START_CLOCK };
}

test('merge-watch exits 2 with its usage before any gh call for a missing, non-numeric or extra argument, or any flag outside the draft form', () => {
  for (const args of [[], ['seven'], ['7x'], ['0'], ['7', '8'], ['--help'], ['-7'], ['7', '--interval=1'], ['--repo', '7']]) {
    const run = runCli(args);
    assert.equal(run.status, 2, `${JSON.stringify(args)} must exit 2; stdout:\n${run.stdout}\nstderr:\n${run.stderr}`);
    assert.equal(run.stderr.trimEnd().split('\n').at(-1), USAGE, `${JSON.stringify(args)} must print the usage last`);
    assert.equal(run.stdout, '');
    assert.deepEqual(run.calls, [], `${JSON.stringify(args)} must make no gh call`);
  }
});

test('merge-watch as a process exits 0 printing merged last, and 1 printing the reason last on a closed pull request or a gh failure', () => {
  const merged = runCli(['7']);
  assert.equal(merged.status, 0, merged.stderr);
  assert.equal(merged.lastOut, 'merged');

  const closed = runCli(['7'], [{ view: view('CLOSED', 'CLEAN'), checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) }]);
  assert.equal(closed.status, 1, closed.stderr);
  assert.equal(closed.lastOut, 'closed without merging');

  const auth = runCli(['7'], [{ view: [4, 'To get started with GitHub CLI, please run:  gh auth login'], checks: checks({}) }]);
  assert.equal(auth.status, 1, auth.stderr);
  assert.equal(auth.lastOut, 'To get started with GitHub CLI, please run:  gh auth login');
  const failedAt = auth.calls.findLastIndex((call) => callKind(call) === 'view');
  assert.ok(
    failedAt >= 0 && auth.calls.slice(failedAt + 1).every(isHookList),
    `the command must make no read after the failing view but its event route's own hook list, the rate-limit probe included: ${JSON.stringify(auth.calls)}`,
  );
});

test('the watch exits 1 the moment gh itself fails, with the gh error as its last line', async () => {
  const auth = await watch([{ view: [4, 'To get started with GitHub CLI, please run:  gh auth login'], checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) }]);
  assert.equal(auth.status, 1, 'an authentication failure must stop the wait');
  assert.equal(auth.reads, 1, 'an authentication failure must stop on the first read');
  assert.equal(auth.last, 'To get started with GitHub CLI, please run:  gh auth login');

  const network = await watch([
    { view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) },
    { view: OPEN_BLOCKED, checks: [1, 'error connecting to api.github.com'] },
  ]);
  assert.equal(network.status, 1, 'a network failure while reading checks must stop the wait');
  assert.equal(network.reads, 2);
  assert.equal(network.last, 'error connecting to api.github.com', 'the gh error must be printed as the reason');
});

test('terminal pull request state stops before check-status read even when it would fail', async () => {
  const failingChecks = [1, 'HTTP 502: Bad Gateway (https://api.github.com/graphql)'];
  for (const [state, status, reason] of [
    ['MERGED', 0, 'merged'],
    ['CLOSED', 1, 'closed without merging'],
  ]) {
    const terminal = await watch([{ view: view(state, 'CLEAN'), checks: failingChecks }]);
    assert.equal(terminal.status, status, `${state} must determine the exit status`);
    assert.equal(terminal.last, reason, `${state} must determine the last line`);
    assert.equal(terminal.reads, 1, `${state} must stop after one PR state read`);
    assert.equal(terminal.calls.filter((call) => callKind(call) === 'checks').length, 0, `${state} must not read checks`);
    assert.deepEqual(terminal.wakes, [], `${state} must not wait`);
  }
});

test('the watch makes exactly one attempt at the gh call that fails, and no gh call of any kind after it', async () => {
  const error = [1, 'HTTP 502: Bad Gateway (https://api.github.com/graphql)'];
  const pending = { view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) };
  for (const [kind, steps, options] of /** @type {[string, object[], ScenarioOptions][]} */ ([
    ['base', [MERGED], { base: error }],
    ['branch', [MERGED], { branch: error }],
    ['rules', [MERGED], { rules: error }],
    ['view', [{ ...pending, view: error }], {}],
    ['checks', [{ ...pending, checks: error }], {}],
  ])) {
    const failed = await watch(steps, options);
    assert.equal(failed.status, 1, `a failing ${kind} read must stop the wait`);
    assert.equal(failed.last, error[1], `a failing ${kind} read must print gh's error last`);
    assert.equal(failed.wakes.length, 0, `a failing ${kind} read must not wait and try again`);
    const kinds = failed.calls.map(callKind);
    assert.equal(kinds.filter((k) => k === kind).length, 1, `a failing ${kind} read must be attempted once`);
    assert.equal(kinds.at(-1), kind, `nothing may be read after the failing ${kind} read, the rate-limit probe included`);
  }
});

test('the watch stops on a failed required check, a dirty or behind merge, or a closed pull request, even while checks are pending', async () => {
  const failed = await watch([{ view: OPEN_BLOCKED, checks: checks({ test: 'fail', 'sweep-scope': 'pending' }) }, MERGED]);
  assert.equal(failed.status, 1);
  assert.equal(failed.reads, 1, 'a failed check must stop before the next read');
  assert.equal(failed.last, 'a required check failed: fail pending');

  for (const status of ['DIRTY', 'BEHIND']) {
    const blocked = await watch([{ view: view('OPEN', status), checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
    assert.equal(blocked.status, 1, `${status} must stop the wait`);
    assert.equal(blocked.reads, 1, `${status} must stop before the next read`);
    assert.equal(blocked.last, `merge blocked: OPEN ${status}`);
  }

  const closed = await watch([{ view: view('CLOSED', 'CLEAN'), checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
  assert.equal(closed.status, 1, 'a closed pull request must stop the wait');
  assert.equal(closed.reads, 1);
  assert.equal(closed.last, 'closed without merging');
});

test('the watch keeps waiting through BLOCKED while required checks are pending or unreported, and stops on BLOCKED once they have all finished', async () => {
  const pending = await watch([
    { view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pass' }) },
    { view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pass' }) },
    MERGED,
  ]);
  assert.equal(pending.status, 0, 'BLOCKED with a pending required check must not stop the wait');
  assert.equal(pending.reads, 3, 'the wait must read again after each pending pass');
  assert.equal(pending.last, 'merged');

  const unreported = await watch([
    { view: OPEN_BLOCKED, checks: [1, "no required checks reported on the 'job/7' branch"] },
    { view: OPEN_BLOCKED, checks: [1, "no checks reported on the 'job/7' branch"] },
    MERGED,
  ]);
  assert.equal(unreported.status, 0, 'a required check not yet reported must not stop the wait');
  assert.equal(unreported.reads, 3);

  const finished = await watch([{ view: OPEN_BLOCKED, checks: checks({ test: 'pass', 'sweep-scope': 'skipping' }) }, MERGED]);
  assert.equal(finished.status, 1, 'BLOCKED with every required check finished must stop the wait');
  assert.equal(finished.reads, 1);
  assert.equal(finished.last, 'merge blocked with every required check finished: OPEN BLOCKED pass skipping');
});

test('the watch keeps waiting through BLOCKED while a required check from either source has not yet appeared', async () => {
  for (const partial of [{ 'sweep-scope': 'pass' }, { test: 'pass' }]) {
    const waiting = await watch([
      { view: OPEN_BLOCKED, checks: checks(partial) },
      { view: OPEN_BLOCKED, checks: checks({ 'sweep-scope': 'pass', test: 'pending' }) },
      MERGED,
    ]);
    assert.equal(waiting.status, 0, `BLOCKED with only ${Object.keys(partial)} reported must not stop the wait`);
    assert.equal(waiting.reads, 3);
    assert.equal(waiting.last, 'merged');
  }
});

test('the watch keeps waiting on a failed required check while a newer unfinished run of the same workflow on the same head will report it again', async () => {
  const staleFailure = [0, JSON.stringify([
    { name: 'test', bucket: 'fail', link: 'https://github.com/owner/repo/actions/runs/41/job/77' },
    { name: 'sweep-scope', bucket: 'pass', link: 'https://github.com/owner/repo/actions/runs/52/job/78' },
  ])];
  for (const status of ['requested', 'queued', 'pending', 'waiting', 'in_progress']) {
    const superseded = await watch(
      [
        { view: OPEN_BLOCKED, checks: staleFailure },
        { view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pass' }) },
        MERGED,
      ],
      {
        actions: {
          'runs/41': [0, JSON.stringify({ workflow_id: 9, run_number: 4, head_sha: HEAD })],
          [`workflows/9/runs?head_sha=${HEAD}`]: [0, JSON.stringify({
            workflow_runs: [{ run_number: 5, status }, { run_number: 4, status: 'completed' }],
          })],
        },
      },
    );
    assert.equal(superseded.last, 'merged', `a failure superseded by a ${status} run must not stop the wait`);
    assert.equal(superseded.status, 0);
    assert.deepEqual(
      superseded.calls.filter((call) => callKind(call) === 'actions'),
      [['api', 'repos/{owner}/{repo}/actions/runs/41'], ['api', `repos/{owner}/{repo}/actions/workflows/9/runs?head_sha=${HEAD}`]],
      'the failed check must be judged by its own run, then by its workflow\'s runs on that head',
    );
  }
});

test('a failed required check still stops the watch when no newer unfinished run of its own workflow exists', async () => {
  const testLink = 'https://github.com/owner/repo/actions/runs/41/job/77';
  const sweepLink = 'https://github.com/owner/repo/actions/runs/52/job/78';
  const failedTest = (link) => [
    { name: 'test', bucket: 'fail', ...(link === undefined ? {} : { link }) },
    { name: 'sweep-scope', bucket: 'pass', link: sweepLink },
  ];
  // The failed `test` check's own run is run number 4 of workflow 9; `runs` is that workflow's list on the head.
  const testRuns = (runs) => ({
    'runs/41': [0, JSON.stringify({ workflow_id: 9, run_number: 4, head_sha: HEAD })],
    [`workflows/9/runs?head_sha=${HEAD}`]: [0, JSON.stringify({ workflow_runs: runs })],
  });
  const sweepRuns = {
    'runs/52': [0, JSON.stringify({ workflow_id: 12, run_number: 8, head_sha: HEAD })],
    [`workflows/12/runs?head_sha=${HEAD}`]: [0, JSON.stringify({ workflow_runs: [{ run_number: 8, status: 'completed' }] })],
  };
  for (const [label, rows, actions, reason] of /** @type {[string, object[], Record<string, unknown[]> | undefined, string][]} */ ([
    ['only its own run, completed', failedTest(testLink), testRuns([{ run_number: 4, status: 'completed' }]), 'a required check failed: fail pass'],
    ['its own run still in progress', failedTest(testLink), testRuns([{ run_number: 4, status: 'in_progress' }]), 'a required check failed: fail pass'],
    ['a newer run that completed', failedTest(testLink), testRuns([{ run_number: 5, status: 'completed' }, { run_number: 4, status: 'completed' }]), 'a required check failed: fail pass'],
    ['an older run in progress', failedTest(testLink), testRuns([{ run_number: 4, status: 'completed' }, { run_number: 3, status: 'in_progress' }]), 'a required check failed: fail pass'],
    ['a link outside Actions', failedTest('https://ci.example.com/builds/41'), undefined, 'a required check failed: fail pass'],
    ['no link at all', failedTest(undefined), undefined, 'a required check failed: fail pass'],
    [
      'a superseded test beside a failed sweep-scope whose own run is not superseded',
      [{ name: 'test', bucket: 'fail', link: testLink }, { name: 'sweep-scope', bucket: 'fail', link: sweepLink }],
      { ...testRuns([{ run_number: 5, status: 'in_progress' }, { run_number: 4, status: 'completed' }]), ...sweepRuns },
      'a required check failed: unreported fail',
    ],
  ])) {
    const failed = await watch([{ view: OPEN_BLOCKED, checks: [0, JSON.stringify(rows)] }, MERGED], { actions });
    assert.equal(failed.last, reason, `${label} must print the failure as the last line`);
    assert.equal(failed.status, 1, `${label} must stop the wait`);
    assert.equal(failed.reads, 1, `${label} must stop on the first pass`);
    assert.deepEqual(failed.wakes, [], `${label} must not wait and read again`);
    if (actions === undefined) {
      assert.equal(failed.calls.filter((call) => callKind(call) === 'actions').length, 0, `${label} must read no workflow run`);
    }
  }
});

test('the watch exits 1 on its first pass when a workflow run reply it needs cannot be read', async () => {
  const failedTest = [0, JSON.stringify([
    { name: 'test', bucket: 'fail', link: 'https://github.com/owner/repo/actions/runs/41/job/77' },
    { name: 'sweep-scope', bucket: 'pass', link: 'https://github.com/owner/repo/actions/runs/52/job/78' },
  ])];
  const runRead = ['api', 'repos/{owner}/{repo}/actions/runs/41'];
  const listRead = ['api', `repos/{owner}/{repo}/actions/workflows/9/runs?head_sha=${HEAD}`];
  const readableRun = [0, JSON.stringify({ workflow_id: 9, run_number: 4, head_sha: HEAD })];
  const badGateway = [1, 'HTTP 502: Bad Gateway (https://api.github.com/repos/owner/repo/actions/runs/41)'];
  // A run list the watch must refuse, given as the JSON GitHub would send so the reason quotes it back exactly.
  const unreadableList = (label, runs) => [
    label,
    { 'runs/41': readableRun, [`workflows/9/runs?head_sha=${HEAD}`]: [0, `{"workflow_runs":${runs}}`] },
    `unreadable workflow runs: ${runs}`,
    [runRead, listRead],
  ];
  for (const [label, actions, reason, reads] of [
    ['a run reply without its fields', { 'runs/41': [0, '{}'] }, 'unreadable workflow run 41: {}', [runRead]],
    [
      'a run reply whose head is a branch name',
      { 'runs/41': [0, JSON.stringify({ workflow_id: 9, run_number: 4, head_sha: 'main' })] },
      'unreadable workflow run 41: {"workflow_id":9,"run_number":4,"head_sha":"main"}',
      [runRead],
    ],
    [
      'a run list reply without its list',
      { 'runs/41': readableRun, [`workflows/9/runs?head_sha=${HEAD}`]: [0, '{}'] },
      'unreadable workflow runs: null',
      [runRead, listRead],
    ],
    [
      'a run list that is not a list',
      { 'runs/41': readableRun, [`workflows/9/runs?head_sha=${HEAD}`]: [0, JSON.stringify({ workflow_runs: {} })] },
      'unreadable workflow runs: {}',
      [runRead, listRead],
    ],
    unreadableList('a run list entry without a run number', '[{"status":"queued"}]'),
    unreadableList('a run list entry whose run number is a string', '[{"run_number":"5","status":"queued"}]'),
    unreadableList('a null entry after a newer queued run', '[{"run_number":5,"status":"queued"},null]'),
    unreadableList('a null entry before a newer queued run', '[null,{"run_number":5,"status":"queued"}]'),
    unreadableList('a run list entry without a status', '[{"run_number":5}]'),
    unreadableList('a newer run whose status is null', '[{"run_number":5,"status":null},{"run_number":4,"status":"completed"}]'),
    ['a gh failure on the run read',{ 'runs/41': badGateway }, badGateway[1], [runRead]],
  ]) {
    const unreadable = await watch([{ view: OPEN_BLOCKED, checks: failedTest }, MERGED], { actions });
    assert.equal(unreadable.last, reason, `${label} must print its reason as the last line`);
    assert.equal(unreadable.status, 1, `${label} must stop the wait`);
    assert.equal(unreadable.reads, 1, `${label} must stop on the first pass`);
    assert.deepEqual(unreadable.wakes, [], `${label} must not wait and read again`);
    assert.deepEqual(unreadable.calls.filter((call) => callKind(call) === 'actions'), reads, `${label} must make no further workflow run read`);
    assert.equal(callKind(unreadable.calls.at(-1)), 'actions', `nothing may be read after ${label}`);
  }
});

test('the watch exits 1 before its first read when the required set cannot be read', async () => {
  const forbidden = [1, 'gh: Resource not accessible by integration (HTTP 403)'];
  for (const source of ['branch', 'rules']) {
    const unreadable = await watch([MERGED], { [source]: forbidden });
    assert.equal(unreadable.status, 1, `an unreadable ${source} read must stop the wait`);
    assert.equal(unreadable.reads, 0, `an unreadable ${source} read must stop before the first read`);
    assert.equal(unreadable.last, forbidden[1], 'the gh error must reach the session');
  }
});

test('the watch stops before its first read when a ruleset requires checks it does not name', async () => {
  for (const rule of [
    { type: 'workflows', parameters: { workflows: [{ path: '.github/workflows/<workflow>.yml', repository_id: 1 }] } },
    { type: 'code_scanning', parameters: { code_scanning_tools: [{ tool: 'CodeQL', security_alerts_threshold: 'high_or_higher', alerts_threshold: 'errors' }] } },
  ]) {
    const unnamed = await watch([MERGED], { extraRules: [rule] });
    assert.equal(unnamed.status, 1, `a ${rule.type} rule must stop the wait`);
    assert.equal(unnamed.reads, 0, `a ${rule.type} rule must stop before the first read`);
    assert.equal(
      unnamed.last,
      `a ruleset requires checks it does not name, so the full required set is unknown: ["sweep-scope",{"unnamed":"${rule.type}"}]`,
    );
  }
});

test('the watch exits 1 before its first read when a present required-check list cannot be read', async () => {
  const noContexts = { protection: { required_status_checks: { strict: true } } };
  const namelessRule = { type: 'required_status_checks', parameters: { required_status_checks: [{ integration_id: 1 }] } };
  const listlessRule = { type: 'required_status_checks', parameters: {} };
  const emptyNameRule = { type: 'required_status_checks', parameters: { required_status_checks: [{ context: '' }] } };
  const flatPages = [{ type: 'pull_request', parameters: {} }];
  for (const [options, reason] of /** @type {[ScenarioOptions, string][]} */ ([
    [{ branch: [0, JSON.stringify(noContexts)] }, 'unreadable required set: classic required_status_checks {"strict":true}'],
    [{ branch: [0, JSON.stringify({ protection: { required_status_checks: { contexts: 'test' } } })] }, 'unreadable required set: classic required_status_checks {"contexts":"test"}'],
    [{ branch: [0, JSON.stringify({ protection: { required_status_checks: { contexts: [null] } } })] }, 'unreadable required set: classic required_status_checks {"contexts":[null]}'],
    [{ branch: [0, JSON.stringify({ protection: { required_status_checks: { contexts: ['', 'test'] } } })] }, 'unreadable required set: classic required_status_checks {"contexts":["","test"]}'],
    [{ extraRules: [namelessRule] }, `unreadable required set: rule ${JSON.stringify(namelessRule)}`],
    [{ extraRules: [listlessRule] }, `unreadable required set: rule ${JSON.stringify(listlessRule)}`],
    [{ extraRules: [emptyNameRule] }, `unreadable required set: rule ${JSON.stringify(emptyNameRule)}`],
    [{ rules: [0, flatPages] }, `unreadable required set: rules ${JSON.stringify(flatPages)}`],
  ])) {
    const unreadable = await watch([MERGED], options);
    assert.equal(unreadable.status, 1, `${reason} must stop the wait`);
    assert.equal(unreadable.reads, 0, `${reason} must stop before the first read`);
    assert.equal(unreadable.wakes.length, 0);
    assert.equal(unreadable.calls.filter((call) => callKind(call) === 'checks').length, 0, `${reason} must make no pr checks call`);
    assert.equal(unreadable.last, reason);
  }
});

test('the watch exits 1 on its first pass when a successful reply carries a pull request state or merge state it does not know', async () => {
  for (const [state, mergeStateStatus] of [[null, null], ['DRAFT', 'CLEAN'], ['OPEN', null], ['OPEN', ''], ['OPEN', 'ALIEN']]) {
    const unreadable = await watch([{ view: view(state, mergeStateStatus), checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
    assert.equal(unreadable.status, 1, `${state} ${mergeStateStatus} must stop the wait`);
    assert.equal(unreadable.reads, 1);
    assert.equal(unreadable.wakes.length, 0, `${state} ${mergeStateStatus} must not wait and read again`);
    assert.equal(unreadable.last, `unreadable pull request state: ${JSON.stringify({ state, mergeStateStatus, headRefOid: HEAD, autoMergeRequest: null })}`);
  }
});

test('the watch exits 1 on its first pass when a successful reply carries an auto-merge state it cannot read', async () => {
  const noKey = [0, JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', headRefOid: HEAD })];
  for (const [bad, autoMergeRequest] of /** @type {[[number, string], unknown][]} */ ([[noKey, undefined], [view('OPEN', 'BLOCKED', HEAD, 'yes'), 'yes'], [view('OPEN', 'BLOCKED', HEAD, []), []]])) {
    const unreadable = await watch([{ view: bad, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
    assert.equal(unreadable.status, 1, `${bad[1]} must stop the wait`);
    assert.equal(unreadable.reads, 1);
    assert.equal(unreadable.last, `unreadable pull request state: ${JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', headRefOid: HEAD, autoMergeRequest })}`);
  }
});

test('the watch exits 1 on its first pass when a required check carries no known bucket or the checks reply is not a list', async () => {
  for (const [reply, reason] of [
    [[{ name: 'test' }, { name: 'sweep-scope', bucket: 'pass' }], 'unreadable bucket on required check "test": null'],
    [[{ name: 'test', bucket: 'pass' }, { name: 'sweep-scope', bucket: 'queued' }], 'unreadable bucket on required check "sweep-scope": "queued"'],
    [{ test: 'pass' }, 'unreadable required checks: {"test":"pass"}'],
  ]) {
    const unreadable = await watch([{ view: OPEN_BLOCKED, checks: [0, JSON.stringify(reply)] }, MERGED]);
    assert.equal(unreadable.status, 1, `${reason} must stop the wait`);
    assert.equal(unreadable.reads, 1);
    assert.equal(unreadable.wakes.length, 0, `${reason} must not wait and read again`);
    assert.equal(unreadable.last, reason);
  }
});

test('the watch stops on BLOCKED at once when the base branch requires no checks', async () => {
  const none = await watch(
    [{ view: OPEN_BLOCKED, checks: [1, "no required checks reported on the 'job/7' branch"] }],
    { classic: [], ruled: [] },
  );
  assert.equal(none.status, 1);
  assert.equal(none.reads, 1);
  assert.equal(none.wakes.length, 0);
  assert.equal(none.last, 'merge blocked with every required check finished: OPEN BLOCKED');
});

// new behaviour: a held Claude delivery's watch, given its armed head, ends 0 once the pull request is open at that head
// with every required check passed or skipped, so the job runs its own pinned merge; it waits through unreported and
// pending checks and makes no merge call, and a failed check, a moved head or a closed pull request ends it 1.
test("967 a held Claude delivery ends at the armed head's passed checks", async () => {
  const PASSED = checks({ test: 'pass', 'sweep-scope': 'skipping' });
  for (const status of ['BLOCKED', 'CLEAN']) {
    const passed = await watch([{ view: view('OPEN', status), checks: PASSED }], { held: HEAD });
    assert.deepEqual([passed.status, passed.last, passed.reads], [0, `required checks passed on ${HEAD}`, 1], status);
    assert.ok(!passed.calls.some(([group, command]) => group === 'pr' && command === 'merge'), `${status}: the watch merges nothing`);
  }

  const waited = await watch([
    { view: OPEN_BLOCKED, checks: UNREPORTED, runs: runsReply(workflowRun(501, 'in_progress')) },
    CHECKS_RUNNING,
    { ...CHECKS_RUNNING, checks: checks({ test: 'pass', 'sweep-scope': 'pending' }) },
    { view: OPEN_BLOCKED, checks: PASSED },
  ], { held: HEAD });
  assert.deepEqual([waited.status, waited.last, waited.reads], [0, `required checks passed on ${HEAD}`, 4], 'it waits for every required check');

  for (const { label, step } of [
    { label: 'a failed required check', step: { view: OPEN_BLOCKED, checks: checks({ test: 'fail', 'sweep-scope': 'pass' }) } },
    { label: 'a moved head', step: { view: view('OPEN', 'BLOCKED', OTHER_HEAD), checks: PASSED } },
    { label: 'a moved head on a clean pull request', step: { view: view('OPEN', 'CLEAN', OTHER_HEAD), checks: PASSED } },
    { label: 'a closed pull request', step: { view: view('CLOSED', 'CLEAN'), checks: PASSED } },
  ]) {
    assert.equal((await watch([step], { held: HEAD })).status, 1, label);
  }
});

test('the watch exits 0 only on MERGED', async () => {
  const merged = await watch([{ view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
  assert.equal(merged.status, 0);
  assert.equal(merged.reads, 2);
  assert.equal(merged.last, 'merged');

  const pending = await watch([{ view: view('MERGED', 'UNKNOWN'), checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }]);
  assert.equal(pending.status, 0, 'MERGED must end the wait even while a required check is pending');
  assert.equal(pending.reads, 1);
  assert.equal(pending.last, 'merged');
});

// Job history: the watch records `deliver` at its start and `merge` when the pull request merged, only for the pull
// request of the job whose branch is checked out: its head is `job/<N>` in the same repository. The checkout is a real
// repository on that branch with a GitHub origin; its state root is a folder of the test and the caller's session
// variables are dropped, so nothing is written under the real home.
function historyCheckout(t, { history = true, branch = 'job/7' } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'merge-watch-history-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'checkout');
  const state = join(dir, 'state');
  mkdirSync(cwd);
  mkdirSync(state);
  const env = Object.fromEntries(Object.entries({ ...process.env, XDG_STATE_HOME: state })
    .filter(([key]) => !['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID'].includes(key)));
  const gitEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  for (const args of [['init', '-q', '-b', branch], ['remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git']]) {
    const result = spawnSync('git', args, { cwd, env: gitEnv });
    assert.equal(result.status, 0, String(result.stderr));
  }
  if (history) {
    mkdirSync(join(cwd, '.agents'));
    writeFileSync(join(cwd, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"jobHistory":true}\n');
  }
  const file = join(state, 'fabraik', 'job-history', 'github.com', 'example-owner', 'example-repo', '7.jsonl');
  return { cwd, env, state, file };
}

const PENDING_THEN_MERGED = [{ view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED];
const baseReply = (head) => [0, JSON.stringify({ baseRefName: 'trunk', ...head })];

test("merge watch records deliver and merge for its own job's pull request", async (t) => {
  const { cwd, env, file } = historyCheckout(t);
  const merged = await watch(PENDING_THEN_MERGED, { mainOptions: { cwd, env } });
  assert.deepEqual([merged.status, merged.last], [0, 'merged'], merged.lines.join('\n'));
  assert.ok(existsSync(file), `no history file at ${file}`);
  const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
  assert.deepEqual(problems, []);
  const parsed = /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
  assert.deepEqual(parsed.map((record) => record.event.value), ['deliver', 'merge']);
  for (const record of parsed) {
    assert.equal(record.at.source, 'observed');
    assert.equal(record.repository.value, 'example-owner/example-repo');
    assert.equal(record.issue.value, 7);
    assert.deepEqual(record.pr, { value: 7, source: 'observed' });
  }
  assert.deepEqual(parsed[0].phase, { value: 'deliver', source: 'observed' });
  assert.equal('phase' in parsed[1], false);
});

test("merge watch records nothing for another branch's pull request and keeps its output and exit", async (t) => {
  for (const { reason, head } of [
    { reason: 'its head is another job branch', head: { headRefName: 'job/8', isCrossRepository: false } },
    { reason: 'its head is no job branch', head: { headRefName: 'feature', isCrossRepository: false } },
    { reason: 'it comes from another repository', head: { headRefName: 'job/7', isCrossRepository: true } },
  ]) {
    const off = historyCheckout(t, { history: false });
    const baseline = await watch(PENDING_THEN_MERGED, { base: baseReply(head), mainOptions: { cwd: off.cwd, env: off.env } });
    const on = historyCheckout(t);
    const watched = await watch(PENDING_THEN_MERGED, { base: baseReply(head), mainOptions: { cwd: on.cwd, env: on.env } });
    assert.deepEqual([watched.status, watched.lines], [baseline.status, baseline.lines], reason);
    assert.deepEqual([watched.status, watched.last], [0, 'merged'], reason);
    assert.deepEqual(readdirSync(on.state), [], `${reason}: a history file was written`);
  }
});

// existing behaviour: the start of the watch is recorded before the required checks are read, so a watch that ends
// inside that read, on a failed branch-protection read or on an unnamed ruleset check, has still delivered once.
test('merge watch records deliver before it reads the required checks', async (t) => {
  const rule = { type: 'workflows', parameters: { workflows: [{ path: '.github/workflows/<workflow>.yml', repository_id: 1 }] } };
  for (const { reason, options } of [
    { reason: 'the branch-protection read fails', options: { branch: [1, 'branch protection unavailable'] } },
    { reason: 'a ruleset requires a check it does not name', options: { extraRules: [rule] } },
  ]) {
    const { cwd, env, file } = historyCheckout(t);
    const ended = await watch([MERGED], { ...options, mainOptions: { cwd, env } });
    assert.equal(ended.status, 1, `${reason}: ${ended.lines.join('\n')}`);
    assert.equal(ended.reads, 0, reason);
    const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
    assert.deepEqual(problems, [], reason);
    const parsed = /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
    assert.deepEqual(parsed.map((record) => [record.event.value, record.pr.value]), [['deliver', 7]], reason);
  }
});

// existing behaviour: a pull request that ended closed was delivered and never merged.
test('merge watch records no merge for a pull request closed without merging', async (t) => {
  const { cwd, env, file } = historyCheckout(t);
  const closed = await watch([{ view: view('CLOSED', 'CLEAN'), checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) }], { mainOptions: { cwd, env } });
  assert.deepEqual([closed.status, closed.last], [1, 'closed without merging'], closed.lines.join('\n'));
  const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
  assert.deepEqual(problems, []);
  const parsed = /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
  assert.deepEqual(parsed.map((record) => record.event.value), ['deliver']);
});

// existing behaviour: a checkout that is not on a job branch owns no pull request, even one whose head carries the
// checkout's own branch name in the same repository.
test('merge watch records nothing from a checkout on a branch that is not a job branch', async (t) => {
  const { cwd, env, state } = historyCheckout(t, { branch: 'feature/7' });
  const head = { headRefName: 'feature/7', isCrossRepository: false };
  const watched = await watch(PENDING_THEN_MERGED, { base: baseReply(head), mainOptions: { cwd, env } });
  assert.deepEqual([watched.status, watched.last], [0, 'merged'], watched.lines.join('\n'));
  assert.deepEqual(readdirSync(state), [], 'a history file was written');
});

// new behaviour: the watch's default GitHub read leaves the process free, so a Herdr record read with a time limit, made
// while a GitHub read is held past that limit, gets its reply, and the watch still makes today's reads in today's order.
test("a GitHub read held past the Herdr time limit blocks neither the delivery's record read nor the watch", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'merge-watch-held-read-'));
  const calls = join(scratch, 'calls');
  const release = join(scratch, 'release');
  const standIn = join(scratch, 'hc.cjs');
  const RECORD = { address: 'w1:t1', state: 'live' };
  writeFileSync(standIn, `process.stdout.write(${JSON.stringify(JSON.stringify(RECORD))});\n`);
  // The base-branch read waits for the release file, or 8 seconds, twice the Herdr limit below.
  const fake = installFakeGh('merge-watch-held-read-gh-', `
const fs = require('node:fs');
const key = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(calls)}, key + '\\n');
const replies = {
  'api repos/{owner}/{repo}/branches/main': ${JSON.stringify(JSON.stringify({ protected: false }))},
  'api --paginate --slurp repos/{owner}/{repo}/rules/branches/main': '[[]]',
  'pr view 7 --json state,mergeStateStatus,headRefOid,autoMergeRequest': ${JSON.stringify(view('MERGED', 'CLEAN')[1])},
};
if (key === 'pr view 7 --json baseRefName,headRefName,isCrossRepository') {
  const until = Date.now() + 8000;
  while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  process.stdout.write('{"baseRefName":"main","headRefName":"job/7","isCrossRepository":false}');
} else if (key in replies) {
  process.stdout.write(replies[key]);
} else {
  process.stderr.write('fake gh: unexpected call: ' + key);
  process.exit(99);
}
`);
  const previous = process.env.BOARD_TOOLKIT_GH;
  process.env.BOARD_TOOLKIT_GH = fake.env().BOARD_TOOLKIT_GH;
  t.after(() => {
    if (previous === undefined) delete process.env.BOARD_TOOLKIT_GH;
    else process.env.BOARD_TOOLKIT_GH = previous;
    fake.cleanup();
    rmSync(scratch, { recursive: true, force: true });
  });
  const hc = (commandArgs) => herdrCommand(process.execPath, 4_000)([standIn, ...commandArgs]);
  const lines = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const openRoute = async () => ({ nextWake: async () => ({ wake: 'ended', reason: ROUTE_ENDED }), close: async () => {} });

  // Both start in one continuation of the check phase, as the held delivery's probe and its watch run side by side.
  await new Promise((resolve) => setImmediate(resolve));
  const probe = readHerdrRecord(hc, 'w1:t1', 'verify the delivery job', (record) => record)
    .then((record) => ({ record }), (error) => ({ error: error instanceof Error ? error.message : String(error) }));
  const watched = main(['7'], { output, openRoute, now: () => START_CLOCK });
  const settled = await probe;
  writeFileSync(release, '');
  const status = await watched;

  assert.deepEqual(settled, { record: RECORD }, 'the record read gets its reply while the GitHub read is held');
  assert.deepEqual([status, lines.at(-1)], [0, 'merged'], lines.join('\n'));
  assert.deepEqual(readFileSync(calls, 'utf8').split('\n').filter(Boolean), [
    'pr view 7 --json baseRefName,headRefName,isCrossRepository',
    'api repos/{owner}/{repo}/branches/main',
    'api --paginate --slurp repos/{owner}/{repo}/rules/branches/main',
    'pr view 7 --json state,mergeStateStatus,headRefOid,autoMergeRequest',
  ]);
});

// new behaviour: a stop that comes while a GitHub read is in flight ends the watch with its reason, and the read's reply
// leads to no further read.
test('a watch stopped during a GitHub read makes no further read', async () => {
  const scenario = createScenario([MERGED]);
  const calls = [];
  const reading = Promise.withResolvers();
  const released = Promise.withResolvers();
  const closed = Promise.withResolvers();
  const stop = Promise.withResolvers();
  const ghExec = async (args) => {
    calls.push(args.join(' '));
    if (callKind(args) === 'base') {
      reading.resolve(undefined);
      await released.promise;
    }
    const [code, body] = scenarioReply(args, scenario);
    if (code === 0) return body + '\n';
    throw Object.assign(new Error(body), { status: code, stdout: '', stderr: body + '\n' });
  };
  const lines = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const openRoute = async () => ({
    nextWake: async () => ({ wake: 'ended', reason: ROUTE_ENDED }),
    close: async () => { closed.resolve(undefined); },
  });

  const watched = main(['7'], { ghExec, output, openRoute, now: () => START_CLOCK, untilSignal: () => stop.promise });
  // The race lets a watch that ends before its first read fail the test at once instead of waiting on a read that never comes.
  await Promise.race([reading.promise, watched]);
  stop.resolve('SIGTERM');
  released.resolve(undefined);
  await closed.promise;
  const status = await watched;
  // Let the released read's continuation run, so any read it would make is recorded.
  await delay(0);

  assert.deepEqual([status, lines.at(-1)], [1, 'stopped by SIGTERM'], lines.join('\n'));
  assert.deepEqual(calls, ['pr view 7 --json baseRefName,headRefName,isCrossRepository']);
});

const NO_RUN_REASON = `no test run has started for ${HEAD} within 10 minutes: mark the pull request as a draft, mark it ready again, then merge it again, since returning to draft cancels any queued merge`;
const runPath = (head) => `repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`;
const countOf = (run, kind) => run.calls.filter((call) => callKind(call) === kind).length;
const RUNNING = { view: OPEN_BLOCKED, checks: UNREPORTED, runs: runsReply(workflowRun(501, 'in_progress')) };
// A relevant event at each of the given minutes, and silence for the rest of the hour.
/** @param {...number} minutes */
const eventsAt = (...minutes) => ({ arrivals: minutes.map((minute) => /** @type {[number, object]} */ ([minute * MIN, PR_EVENT])) });

test('no-run stop: the watch stops 10 minutes after a required check was first unreported with no unfinished run, naming the head and the fix', async () => {
  const stalled = await watch([NO_RUN_PASS], { events: SILENCE });
  assert.equal(stalled.status, 1);
  assert.equal(stalled.last, NO_RUN_REASON);
  assert.deepEqual(stalled.viewTimes, [0, 10 * MIN], 'the watch reads at the start, then once at the 10-minute deadline, which stops it');
  assert.deepEqual(deadlinesOf(stalled), [10 * MIN]);
  assert.deepEqual(stalled.calls.filter((call) => callKind(call) === 'runs').at(0), ['api', '--paginate', '--slurp', runPath(HEAD)]);
  assert.equal(countOf(stalled, 'jobs'), 0, 'no unfinished run means no job read');
  assertWaitedOnEvents(stalled);
});

test('no-run stop: a completed unrelated run on the head commit does not disable the stop', async () => {
  const completed = { ...NO_RUN_PASS, runs: runsReply(workflowRun(500, 'completed', '2026-01-01T09:45:00Z')) };
  const stalled = await watch([completed], { events: SILENCE });
  assert.equal(stalled.status, 1);
  assert.equal(stalled.last, NO_RUN_REASON);
  assert.deepEqual(stalled.viewTimes, [0, 10 * MIN]);
  assert.equal(countOf(stalled, 'jobs'), 0, 'a finished run\'s jobs are not read');
  assertWaitedOnEvents(stalled);

  const afterRun = await watch([RUNNING, completed], { events: eventsAt(2) });
  assert.equal(afterRun.last, NO_RUN_REASON, 'a run that finished earlier does not hold the clock either');
  assert.deepEqual(afterRun.viewTimes, [0, 2 * MIN, 12 * MIN], 'the limit counts from the event pass that found the run finished');
  assertWaitedOnEvents(afterRun);
});

test('no-run stop: an unfinished run on the head commit keeps the wait going past 10 minutes', async () => {
  const waited = await watch([NO_RUN_PASS, RUNNING, MERGED], { events: eventsAt(9, 29) });
  assert.equal(waited.status, 0);
  assert.equal(waited.last, 'merged');
  assert.deepEqual(waited.viewTimes, [0, 9 * MIN, 29 * MIN]);
  assert.deepEqual(deadlinesOf(waited), [10 * MIN, undefined], 'an unfinished run leaves no deadline');
  assert.equal(countOf(waited, 'jobs'), 1, 'an unfinished run has its jobs read on its pass');
  assertWaitedOnEvents(waited);
});

test('no-run stop: the clock resets when a run becomes unfinished and starts over afterwards', async () => {
  const waited = await watch([NO_RUN_PASS, RUNNING, NO_RUN_PASS, MERGED], { events: eventsAt(9, 9.5, 19) });
  assert.equal(waited.status, 0, 'two stretches of 9.5 minutes with a run between them never reach 10 minutes');
  assert.deepEqual(deadlinesOf(waited), [10 * MIN, undefined, 19.5 * MIN]);
  assertWaitedOnEvents(waited);

  const stalled = await watch([NO_RUN_PASS, RUNNING, NO_RUN_PASS], { events: eventsAt(9, 9.5) });
  assert.equal(stalled.last, NO_RUN_REASON);
  assert.deepEqual(stalled.viewTimes, [0, 9 * MIN, 9.5 * MIN, 19.5 * MIN], 'the limit counts from the first pass after the run, not from the first pass of the watch');
  assertWaitedOnEvents(stalled);
});

test('no-run stop: the clock runs only while a required check is unreported, so it never runs on pending checks or an empty required set', async () => {
  const pending = { ...NO_RUN_PASS, checks: PENDING };
  const waiting = await watch([pending, MERGED], { events: eventsAt(40) });
  assert.equal(waiting.status, 0, 'pending checks with no run start no clock');
  assert.deepEqual(deadlinesOf(waiting), [undefined]);
  assertWaitedOnEvents(waiting);

  const reset = await watch([NO_RUN_PASS, pending, NO_RUN_PASS, MERGED], { events: eventsAt(9, 9.5, 19) });
  assert.equal(reset.status, 0, 'a pass with every required check reported restarts the clock');
  assert.deepEqual(deadlinesOf(reset), [10 * MIN, undefined, 19.5 * MIN]);
  assertWaitedOnEvents(reset);

  const nothingRequired = { view: view('OPEN', 'CLEAN'), checks: UNREPORTED, runs: NO_RUNS };
  const empty = await watch([nothingRequired, MERGED], { classic: [], ruled: [], events: eventsAt(40) });
  assert.equal(empty.status, 0, 'an empty required set has no unreported check, so no run is awaited');
  assert.deepEqual(deadlinesOf(empty), [undefined]);
  assertWaitedOnEvents(empty);
});

test('no-run stop: a draft pass makes no stall read and starts the clock over', async () => {
  const draft = { view: view('OPEN', 'DRAFT'), checks: UNREPORTED, runs: NO_RUNS };
  const waited = await watch([NO_RUN_PASS, draft, NO_RUN_PASS, MERGED], { events: eventsAt(7, 8, 17.5) });
  assert.equal(waited.status, 0, 'the draft pass restarts the 10 minutes');
  assert.equal(countOf(waited, 'runs'), 2, 'only the non-draft passes read runs');
  assert.deepEqual(deadlinesOf(waited), [10 * MIN, undefined, 18 * MIN], 'a draft has no deadline');
  assertWaitedOnEvents(waited);

  const stalled = await watch([draft, NO_RUN_PASS], { events: eventsAt(1) });
  assert.deepEqual(stalled.viewTimes, [0, MIN, 11 * MIN], 'the limit counts from the first non-draft pass');
  assert.equal(stalled.last, NO_RUN_REASON);
  assertWaitedOnEvents(stalled);
});

test('no-run stop: a new head commit starts the clock over for that head', async () => {
  const pushed = { view: view('OPEN', 'BLOCKED', OTHER_HEAD), checks: UNREPORTED, runs: NO_RUNS };
  const waited = await watch([NO_RUN_PASS, pushed, MERGED], { events: eventsAt(7, 16) });
  assert.equal(waited.status, 0);
  assert.deepEqual(waited.calls.filter((call) => callKind(call) === 'runs').at(-1), ['api', '--paginate', '--slurp', runPath(OTHER_HEAD)]);
  assert.deepEqual(deadlinesOf(waited), [10 * MIN, 17 * MIN]);
  assertWaitedOnEvents(waited);

  const stalled = await watch([NO_RUN_PASS, pushed], { events: eventsAt(7) });
  assert.equal(stalled.last, NO_RUN_REASON.replaceAll(HEAD, OTHER_HEAD), 'the reason names the head commit the limit ran out on');
  assert.deepEqual(stalled.viewTimes, [0, 7 * MIN, 17 * MIN]);
  assertWaitedOnEvents(stalled);
});

const READY_AT = '2026-01-01T10:00:00Z';
const readyEvent = (created_at) => ({ event: 'ready_for_review', created_at });
// Two pages: an earlier ready event, then a return to draft and the latest ready event.
const markedReady = [0, JSON.stringify([[readyEvent('2026-01-01T09:00:00Z'), { event: 'convert_to_draft', created_at: '2026-01-01T09:10:00Z' }], [readyEvent(READY_AT)]])];

test('no-run stop: a run created before the pull request was marked ready, still queued, does not hold the clock or trigger the queued stop', async () => {
  const draftTimeRun = {
    view: OPEN_BLOCKED,
    checks: UNREPORTED,
    runs: runsReply(workflowRun(501, 'queued', '2026-01-01T09:30:00Z')),
    jobs: jobsReply(testJob()),
  };
  const stalled = await watch([draftTimeRun], { timeline: markedReady, events: SILENCE });
  assert.equal(stalled.status, 1);
  assert.equal(stalled.last, NO_RUN_REASON, 'the latest ready time, not an earlier one, decides which runs count');
  assert.deepEqual(stalled.viewTimes, [0, 10 * MIN], 'the stop comes at 10 minutes, not at the 15 of the queued stop');
  assert.equal(countOf(stalled, 'jobs'), 0, 'a run from before the ready time has its jobs left unread');
  assertWaitedOnEvents(stalled);
});

test('no-run stop: a run created exactly when the pull request was marked ready counts, and the timeline is read once per head commit', async () => {
  const atReady = { view: OPEN_BLOCKED, checks: UNREPORTED, runs: runsReply(workflowRun(501, 'in_progress', READY_AT)), jobs: jobsReply() };
  const waited = await watch([atReady, atReady, MERGED], { timeline: markedReady, events: eventsAt(5, 30) });
  assert.equal(waited.status, 0, 'a counted unfinished run keeps the wait going past 10 minutes');
  assert.deepEqual(deadlinesOf(waited), [undefined, undefined], 'a counted unfinished run leaves no deadline');
  assert.equal(countOf(waited, 'jobs'), 2);
  assert.equal(countOf(waited, 'timeline'), 1);
  assert.deepEqual(waited.calls.find((call) => callKind(call) === 'timeline'), ['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/issues/7/timeline?per_page=100']);
  assertWaitedOnEvents(waited);

  const pushed = { ...atReady, view: view('OPEN', 'BLOCKED', OTHER_HEAD) };
  const twoHeads = await watch([atReady, atReady, pushed, pushed, MERGED], { timeline: markedReady, events: eventsAt(1, 2, 3, 4) });
  assert.equal(countOf(twoHeads, 'timeline'), 2, 'a new head commit reads the timeline again');
  assertWaitedOnEvents(twoHeads);
});

test('queued stop: the watch stops when a job of an unfinished run has waited 15 minutes with no runner, naming the machine it needs', async () => {
  const waiting = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob()) };
  const stalled = await watch([waiting], { events: SILENCE });
  assert.equal(stalled.status, 1);
  assert.equal(stalled.last, 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner labelled self-hosted, linux');
  assert.deepEqual(stalled.viewTimes, [0, 15 * MIN], 'the watch reads at the start, then once at the 15-minute deadline, which stops it');
  assert.deepEqual(deadlinesOf(stalled), [15 * MIN]);
  assert.deepEqual(stalled.calls.filter((call) => callKind(call) === 'jobs').at(0), ['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/actions/runs/501/jobs?per_page=100']);
  assertWaitedOnEvents(stalled);

  const finishedRun = { ...waiting, runs: runsReply(workflowRun(501, 'completed')) };
  const ignored = await watch([finishedRun, MERGED], { events: eventsAt(35) });
  assert.equal(ignored.status, 0, 'a finished run\'s jobs are not read');
  assert.equal(countOf(ignored, 'jobs'), 0);
  assert.deepEqual(deadlinesOf(ignored), [undefined]);
  assertWaitedOnEvents(ignored);
});

test('queued stop: a queued job whose runner name is an empty string counts as unassigned', async () => {
  const emptyRunner = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob({ runner_name: '' })) };
  const stalled = await watch([emptyRunner], { events: SILENCE });
  assert.equal(stalled.status, 1);
  assert.equal(stalled.last, 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner labelled self-hosted, linux');
  assert.deepEqual(stalled.viewTimes, [0, 15 * MIN]);
  assertWaitedOnEvents(stalled);
});

test('queued stop: a job picked up before 15 minutes keeps the wait going, and a job that stops waiting starts its limit over', async () => {
  const jobsStep = (...items) => ({ view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'in_progress')), jobs: jobsReply(...items) });
  const queued = jobsStep(testJob());
  const pickedUp = jobsStep(testJob({ status: 'in_progress', runner_name: 'runner-1' }));
  const resumed = await watch([queued, pickedUp, queued, MERGED], { events: eventsAt(14, 14.5, 28) });
  assert.equal(resumed.status, 0, 'a job queued 14 minutes, picked up, then queued again waits afresh');
  assert.deepEqual(deadlinesOf(resumed), [15 * MIN, undefined, 29.5 * MIN]);
  assertWaitedOnEvents(resumed);

  for (const [label, job] of [
    ['queued with a runner named', testJob({ runner_name: 'runner-1' })],
    ['in progress with no runner named', testJob({ status: 'in_progress' })],
    ['completed', testJob({ status: 'completed' })],
  ]) {
    const notWaiting = await watch([jobsStep(job), MERGED], { events: eventsAt(35) });
    assert.equal(notWaiting.status, 0, `a job ${label} is not waiting for a machine`);
    assert.deepEqual(deadlinesOf(notWaiting), [undefined], `a job ${label} sets no deadline`);
    assertWaitedOnEvents(notWaiting);
  }

  const two = jobsStep(
    testJob({ id: 902, name: 'sweep-scope', labels: ['ubuntu-latest'] }),
    testJob({ id: 901, status: 'in_progress', runner_name: 'runner-1' }),
  );
  const other = await watch([two], { events: SILENCE });
  assert.equal(other.last, 'a test job has waited 15 minutes for a machine: sweep-scope waits for a runner labelled ubuntu-latest');
  assert.deepEqual(other.viewTimes, [0, 15 * MIN]);
  assertWaitedOnEvents(other);
});

test('labels: a stalled job with no labels, or only blank ones, gets a reason that never shows a blank machine', async () => {
  const noLabels = 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner, but GitHub reported no runner labels';
  for (const labels of [[], [''], ['', '  ']]) {
    const waiting = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob({ labels })) };
    const stalled = await watch([waiting]);
    assert.equal(stalled.status, 1);
    assert.equal(stalled.last, noLabels, `labels ${JSON.stringify(labels)} must give the no-labels reason`);
  }

  const mixed = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob({ labels: ['', 'linux'] })) };
  const named = await watch([mixed]);
  assert.equal(named.last, 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner labelled linux', 'blank labels are left out of the list');
});

test('status validation: a workflow run or job status GitHub does not document stops the watch as unreadable', async () => {
  const unfinished = (item) => ({ view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(item), jobs: jobsReply() });
  for (const status of ['unknown', 'COMPLETED', 'in-progress', '']) {
    const run = workflowRun(501, status);
    const unreadable = await watch([unfinished(run), MERGED]);
    assert.equal(unreadable.status, 1, `run status ${JSON.stringify(status)} must stop the wait`);
    assert.equal(unreadable.last, `unreadable workflow run on ${HEAD}: ${JSON.stringify(run)}`);
    assert.equal(unreadable.reads, 1);
    assert.deepEqual(unreadable.wakes, []);
    assert.equal(callKind(unreadable.calls.at(-1)), 'runs', 'nothing may be read after the unreadable run');
  }
  for (const status of ['unknown', 'cancelled', 'Queued', '']) {
    const job = testJob({ status });
    const unreadable = await watch([{ ...unfinished(workflowRun(501, 'queued')), jobs: jobsReply(job) }, MERGED]);
    assert.equal(unreadable.status, 1, `job status ${JSON.stringify(status)} must stop the wait`);
    assert.equal(unreadable.last, `unreadable job of workflow run 501: ${JSON.stringify(job)}`);
    assert.equal(unreadable.reads, 1);
    assert.deepEqual(unreadable.wakes, []);
    assert.equal(callKind(unreadable.calls.at(-1)), 'jobs', 'nothing may be read after the unreadable job');
  }

  for (const status of ['requested', 'queued', 'pending', 'waiting', 'in_progress', 'completed', 'action_required', 'cancelled', 'failure', 'neutral', 'skipped', 'stale', 'success', 'timed_out']) {
    const known = await watch([unfinished(workflowRun(501, status)), MERGED]);
    assert.equal(known.status, 0, `run status ${status} is a documented one`);
  }
  for (const status of ['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending']) {
    const known = await watch([{ ...unfinished(workflowRun(501, 'queued')), jobs: jobsReply(testJob({ status, runner_name: 'runner-1' })) }, MERGED]);
    assert.equal(known.status, 0, `job status ${status} is a documented one`);
  }
});

test('the watch exits 1 on the pass whose workflow run, job or head commit reply it cannot read, reading nothing after it', async () => {
  const badGateway = [1, 'HTTP 502: Bad Gateway (https://api.github.com/repos/owner/repo)'];
  const running = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')) };
  const badRun = (item) => ['runs', `unreadable workflow run on ${HEAD}: ${JSON.stringify(item)}`, { ...running, runs: runsReply(item) }, {}];
  const badJob = (item) => ['jobs', `unreadable job of workflow run 501: ${JSON.stringify(item)}`, { ...running, jobs: jobsReply(item) }, {}];
  const badHead = (headRefOid) => [
    'view',
    `unreadable pull request state: ${JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', headRefOid })}`,
    { ...running, view: [0, JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', headRefOid })] },
    {},
  ];
  for (const [kind, reason, step, options] of [
    ['runs', `unreadable workflow runs on ${HEAD}: {}`, { ...running, runs: [0, '{}'] }, {}],
    ['runs', `unreadable workflow runs on ${HEAD}: [{}]`, { ...running, runs: [0, '[{}]'] }, {}],
    badRun({ status: 'queued', created_at: RUN_CREATED }),
    badRun({ id: '501', status: 'queued', created_at: RUN_CREATED }),
    badRun({ id: 501, created_at: RUN_CREATED }),
    badRun({ id: 501, status: 'queued' }),
    badRun({ id: 501, status: 'queued', created_at: 'soon' }),
    ['runs', badGateway[1], { ...running, runs: badGateway }, {}],
    ['jobs', 'unreadable jobs of workflow run 501: {}', { ...running, jobs: [0, '{}'] }, {}],
    badJob({ name: 'test', status: 'queued', runner_name: null, labels: [] }),
    badJob(testJob({ id: '901' })),
    badJob(testJob({ name: 7 })),
    badJob(testJob({ status: null })),
    badJob(testJob({ labels: 'linux' })),
    badJob(testJob({ labels: ['linux', 7] })),
    badJob(testJob({ runner_name: 7 })),
    badJob(testJob({ runner_name: undefined })),
    ['jobs', badGateway[1], { ...running, jobs: badGateway }, {}],
    ['timeline', 'unreadable pull request timeline: {}', running, { timeline: [0, '{}'] }],
    ['timeline', 'unreadable pull request timeline: [{"event":"ready_for_review","created_at":"2026-01-01T10:00:00Z"}]', running, { timeline: [0, JSON.stringify([readyEvent(READY_AT)])] }],
    ['timeline', 'unreadable pull request timeline: [[{"event":"ready_for_review"}]]', running, { timeline: [0, '[[{"event":"ready_for_review"}]]'] }],
    ['timeline', 'unreadable pull request timeline: [[{"event":"ready_for_review","created_at":"soon"}]]', running, { timeline: [0, '[[{"event":"ready_for_review","created_at":"soon"}]]'] }],
    ['timeline', badGateway[1], running, { timeline: badGateway }],
    ...[undefined, null, 'main', HEAD.toUpperCase(), HEAD.slice(1), `${HEAD}0`].map(badHead),
  ]) {
    const unreadable = await watch([step, MERGED], options);
    const label = `${kind} reply ${reason}`;
    assert.equal(unreadable.status, 1, `${label} must stop the wait`);
    assert.equal(unreadable.last, reason, `${label} must print its reason last`);
    assert.equal(unreadable.reads, 1, `${label} must stop on the first pass`);
    assert.deepEqual(unreadable.wakes, [], `${label} must not wait and read again`);
    assert.equal(callKind(unreadable.calls.at(-1)), kind, `nothing may be read after ${label}`);
    assert.equal(countOf(unreadable, kind), 1, `${label} must be read once`);
  }
});

// The event wait. Every gh call is counted with the fake-clock time it was made at; the watch reads the required set
// once at the start, then the pull request, its checks and the stall reads on each pass, the timeline once per head.
const START_READS = ['base', 'branch', 'rules'];
const FIRST_PASS = ['view', 'checks', 'timeline', 'runs', 'jobs'];
const PASS = ['view', 'checks', 'runs', 'jobs'];
const callsAt = (at, kinds) => kinds.map((kind) => [at, kind]);
const timedCalls = (run) => run.calls.map((call, index) => [run.callTimes[index], callKind(call)]);
const SECOND = 1_000;
const SETTLE_STOP = 'GitHub had not worked out whether the pull request can merge 75 seconds after settling began: OPEN UNKNOWN; run the watch again';

test('request count', async () => {
  const unknowns = (count) => Array.from({ length: count }, () => UNKNOWN_RUNNING);
  for (const row of [
    {
      label: '(a) ten silent minutes on running checks make no gh call after the first pass',
      steps: [CHECKS_RUNNING],
      events: TEN_SILENT_MINUTES,
      calls: callsAt(0, [...START_READS, ...FIRST_PASS]),
      deadlines: [undefined],
      reason: ROUTE_ENDED,
      stoppedAt: 10 * MIN,
    },
    {
      label: '(b) with a stall clock running, ten silent minutes make one pass, at the deadline, which reports the stall',
      steps: [NO_RUN_PASS],
      events: TEN_SILENT_MINUTES,
      calls: [...callsAt(0, [...START_READS, 'view', 'checks', 'timeline', 'runs']), ...callsAt(10 * MIN, ['view', 'checks', 'runs'])],
      deadlines: [10 * MIN],
      reason: NO_RUN_REASON,
      stoppedAt: 10 * MIN,
    },
    {
      label: '(c) an initial read finding UNKNOWN makes no further read in ten silent minutes',
      steps: [UNKNOWN_RUNNING],
      events: TEN_SILENT_MINUTES,
      calls: callsAt(0, [...START_READS, ...FIRST_PASS]),
      deadlines: [undefined],
      reason: ROUTE_ENDED,
      stoppedAt: 10 * MIN,
    },
    {
      label: '(d) a stall-deadline read finding UNKNOWN makes no further read',
      steps: [NO_RUN_PASS, UNKNOWN_RUNNING],
      events: { arrivals: [], endAt: 20 * MIN },
      calls: [...callsAt(0, [...START_READS, 'view', 'checks', 'timeline', 'runs']), ...callsAt(10 * MIN, PASS)],
      deadlines: [10 * MIN, undefined],
      reason: ROUTE_ENDED,
      stoppedAt: 20 * MIN,
    },
    {
      label: '(e) an event read finding UNKNOWN makes at most 4 more reads, at +5, +15, +35 and +74 s',
      steps: [CHECKS_RUNNING, ...unknowns(4), CHECKS_RUNNING],
      events: /** @type {WatchEvents} */ ({ arrivals: [[MIN, PR_EVENT]], endAt: 10 * MIN }),
      calls: [
        ...callsAt(0, [...START_READS, ...FIRST_PASS]),
        ...[60, 65, 75, 95, 134].flatMap((seconds) => callsAt(seconds * SECOND, PASS)),
      ],
      deadlines: [undefined, 65 * SECOND, 75 * SECOND, 95 * SECOND, 134 * SECOND, undefined],
      reason: ROUTE_ENDED,
      stoppedAt: 10 * MIN,
    },
    {
      label: '(f) an event during the sequence reads once and leaves the anchor and remaining budget unchanged',
      steps: [CHECKS_RUNNING, ...unknowns(5), CHECKS_RUNNING],
      events: /** @type {WatchEvents} */ ({ arrivals: [[MIN, PR_EVENT], [72 * SECOND, PR_EVENT]], endAt: 10 * MIN }),
      calls: [
        ...callsAt(0, [...START_READS, ...FIRST_PASS]),
        ...[60, 65, 72, 75, 95, 134].flatMap((seconds) => callsAt(seconds * SECOND, PASS)),
      ],
      deadlines: [undefined, 65 * SECOND, 75 * SECOND, 75 * SECOND, 95 * SECOND, 134 * SECOND, undefined],
      reason: ROUTE_ENDED,
      stoppedAt: 10 * MIN,
    },
  ]) {
    const run = await watch(row.steps, { events: row.events });
    assert.deepEqual(timedCalls(run), row.calls, `${row.label}: gh calls and when each was made`);
    assert.deepEqual(deadlinesOf(run), row.deadlines, `${row.label}: the deadline of each wait`);
    assert.equal(run.last, row.reason, row.label);
    assert.equal(run.status, 1, row.label);
    assert.equal(run.stoppedAt, row.stoppedAt, `${row.label}: when the watch stopped`);
    assertWaitedOnEvents(run, row.label);
  }
});

test('an event reports the merge', async () => {
  const run = await watch([CHECKS_RUNNING, MERGED], { events: { arrivals: [[MIN, pullRequestEvent(8)], [3 * MIN, pullRequestEvent(7, 'closed')]] } });
  assert.equal(run.status, 0);
  assert.equal(run.last, 'merged');
  assert.deepEqual(run.viewTimes, [0, 3 * MIN], 'another pull request\'s event reads nothing, and this one\'s reads at once');
  assertWaitedOnEvents(run);
});

test('a completed check run reports a failed required check', async () => {
  const failed = { ...CHECKS_RUNNING, checks: checks({ test: 'fail', 'sweep-scope': 'pass' }) };
  const run = await watch([CHECKS_RUNNING, failed], {
    events: {
      arrivals: [
        [MIN, checkRunEvent('created', HEAD)],
        [2 * MIN, checkRunEvent('completed', OTHER_HEAD)],
        [4 * MIN, checkRunEvent('completed', HEAD)],
      ],
    },
  });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'a required check failed: fail pass');
  assert.deepEqual(run.viewTimes, [0, 4 * MIN], 'a check run created, or completed on another commit, reads nothing');
  assertWaitedOnEvents(run);
});

test('a push to the base reports a behind branch', async () => {
  const behind = { ...CHECKS_RUNNING, view: view('OPEN', 'BEHIND') };
  const run = await watch([CHECKS_RUNNING, behind], { events: { arrivals: [[MIN, pushEvent('refs/heads/other')], [2 * MIN, pushEvent('refs/heads/trunk')]] } });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'merge blocked: OPEN BEHIND');
  assert.deepEqual(run.viewTimes, [0, 2 * MIN], 'a push to another branch reads nothing');
  assert.deepEqual(run.wakes.map((wait) => wait.context), [{ pr: '7', base: 'trunk', head: HEAD }], 'the wait names this pull request, its base and its head');
  assertWaitedOnEvents(run);
});

test('settle reads report the conflict once GitHub has worked it out', async () => {
  const dirty = { ...CHECKS_RUNNING, view: view('OPEN', 'DIRTY') };
  const run = await watch([CHECKS_RUNNING, UNKNOWN_RUNNING, UNKNOWN_RUNNING, dirty], { events: { arrivals: [[MIN, pushEvent('refs/heads/trunk')]] } });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'merge blocked: OPEN DIRTY');
  assert.deepEqual(run.viewTimes, [0, MIN, 65 * SECOND, 75 * SECOND], 'the event read, then settle reads 5 and 15 seconds after it');
  assertWaitedOnEvents(run);
});

test('the fourth settle read still unknown stops naming it', async () => {
  const run = await watch([CHECKS_RUNNING, UNKNOWN_RUNNING], { events: { arrivals: [[MIN, PR_EVENT]] } });
  assert.equal(run.status, 1);
  assert.equal(run.last, SETTLE_STOP);
  assert.deepEqual(run.viewTimes, [0, 60, 65, 75, 95, 134].map((seconds) => seconds * SECOND));
  assert.equal(run.stoppedAt, 134 * SECOND, 'the watch stops on the fourth settle read');
  assertWaitedOnEvents(run);
});

test('settle reads start within 75 seconds of the event read when each pull request read takes 20 seconds', async () => {
  const run = await watch([CHECKS_RUNNING, UNKNOWN_RUNNING], { events: { arrivals: [[MIN, PR_EVENT]] }, viewTakes: 20 * SECOND });
  assert.equal(run.viewTimes[1], MIN, 'the event read starts when the event arrives');
  const settleReads = run.viewTimes.slice(2);
  assert.ok(settleReads.every((at) => at <= MIN + 75 * SECOND), `no settle read may start after the event read + 75 s: ${JSON.stringify(settleReads)}`);
  assert.ok(settleReads.length <= 4, `at most four settle reads: ${JSON.stringify(settleReads)}`);
  assert.equal(run.last, SETTLE_STOP);
  assert.equal(run.status, 1);
  assertWaitedOnEvents(run);
});

test('settle reads start within 75 seconds of the event read when each read takes 40 seconds', async () => {
  const run = await watch([CHECKS_RUNNING, UNKNOWN_RUNNING], { events: { arrivals: [[MIN, PR_EVENT]] }, viewTakes: 40 * SECOND });
  assert.deepEqual(run.viewTimes, [0, 60, 134].map((seconds) => seconds * SECOND), 'the event read, then the one settle read that is not late');
  assert.ok(run.viewTimes.slice(2).every((at) => at <= MIN + 75 * SECOND), `no settle read may start after the event read + 75 s: ${JSON.stringify(run.viewTimes)}`);
  assert.equal(run.last, SETTLE_STOP);
  assertWaitedOnEvents(run);
});

test('an event read at or after a settle time spends no settle read', async () => {
  const run = await watch([CHECKS_RUNNING, UNKNOWN_RUNNING], { events: { arrivals: [[SECOND, PR_EVENT], [6 * SECOND, PR_EVENT]] } });
  assert.deepEqual(run.viewTimes, [0, 1, 6, 6, 16, 36, 75].map((seconds) => seconds * SECOND), 'the event reads at 1 and 6 s, then settle reads at +5, +15, +35 and +74 s');
  assert.deepEqual(run.wakes.map((wait) => wait.wake), ['event', 'event', 'deadline', 'deadline', 'deadline', 'deadline'], 'four deadline wakes follow the two events');
  assert.equal(run.last, SETTLE_STOP);
  assert.equal(run.stoppedAt, 75 * SECOND);
  assertWaitedOnEvents(run);
});

const QUEUED_RUNNING = { ...CHECKS_RUNNING, view: view('OPEN', 'BLOCKED', HEAD, QUEUED) };
const QUEUED_BLOCKED = { ...CHECKS_RUNNING, view: view('OPEN', 'BLOCKED', HEAD, QUEUED), checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) };

test('a BLOCKED read with every required check passed and an auto-merge queued makes the settle reads and exits 0 once the pull request merges', async () => {
  const UNKNOWN_QUEUED = { ...UNKNOWN_RUNNING, view: view('OPEN', 'UNKNOWN', HEAD, QUEUED) };
  for (const [label, steps, events, times] of /** @type {[string, object[], WatchEvents, number[]][]} */ ([
    ['event case', [QUEUED_RUNNING, QUEUED_BLOCKED, MERGED], { arrivals: [[MIN, PR_EVENT]] }, [0, 60, 65]],
    ['start case', [QUEUED_BLOCKED, MERGED], { arrivals: [], endAt: 10 * MIN }, [0, 5]],
    ['mixed case', [QUEUED_RUNNING, UNKNOWN_QUEUED, QUEUED_BLOCKED, MERGED], { arrivals: [[MIN, PR_EVENT]] }, [0, 60, 65, 75]],
  ])) {
    const run = await watch(steps, { events });
    assert.equal(run.status, 0, label);
    assert.equal(run.last, 'merged', label);
    assert.deepEqual(run.viewTimes, times.map((seconds) => seconds * SECOND), label);
    assertWaitedOnEvents(run, label);
  }
});

test('a pull request still BLOCKED through every settle read with an auto-merge queued stops with its reason after the fourth', async () => {
  const run = await watch([QUEUED_RUNNING, QUEUED_BLOCKED], { events: { arrivals: [[MIN, PR_EVENT]] } });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'merge blocked with every required check finished: OPEN BLOCKED pass pass');
  assert.deepEqual(run.viewTimes, [0, 60, 65, 75, 95, 134].map((seconds) => seconds * SECOND));
  assert.equal(run.stoppedAt, 134 * SECOND);
  assertWaitedOnEvents(run);
});

test('a queued auto-merge read with every required check passed clears the stall clocks, so an unrelated runner stall does not stop the settle reads', async () => {
  const waiting = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob({ name: 'docs (linux)' })) };
  const finished = { ...waiting, view: view('OPEN', 'BLOCKED', HEAD, QUEUED), checks: checks({ test: 'pass', 'sweep-scope': 'pass' }) };
  const run = await watch([waiting, finished, MERGED], { events: SILENCE });
  assert.equal(run.status, 0, run.last);
  assert.equal(run.last, 'merged');
  assert.deepEqual(run.viewTimes, [0, 15 * MIN, 15 * MIN + 5 * SECOND], 'the stall deadline read, then the first settle read');
  assertWaitedOnEvents(run);
});

test('a cancelled required check stops a queued auto-merge BLOCKED read at once', async () => {
  const cancelled = { ...CHECKS_RUNNING, view: view('OPEN', 'BLOCKED', HEAD, QUEUED), checks: checks({ test: 'pass', 'sweep-scope': 'cancel' }) };
  const run = await watch([cancelled, MERGED], { events: SILENCE });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'merge blocked with every required check finished: OPEN BLOCKED pass cancel');
  assert.equal(run.reads, 1, 'no settle read follows');
  assertWaitedOnEvents(run);
});

test('a settle sequence begun by a queued auto-merge BLOCKED read that stays UNKNOWN stops saying when settling began', async () => {
  const unknownQueued = { ...UNKNOWN_RUNNING, view: view('OPEN', 'UNKNOWN', HEAD, QUEUED) };
  const run = await watch([QUEUED_BLOCKED, unknownQueued], { events: SILENCE });
  assert.equal(run.status, 1);
  assert.equal(run.last, SETTLE_STOP);
  assert.deepEqual(run.viewTimes, [0, 5, 15, 35, 74].map((seconds) => seconds * SECOND));
  assertWaitedOnEvents(run);
});

test('a pull request still BLOCKED with an auto-merge queued stops with its reason when a slow read overruns every settle time', async () => {
  const run = await watch([QUEUED_BLOCKED], { events: SILENCE, viewTakes: 80 * SECOND });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'merge blocked with every required check finished: OPEN BLOCKED pass pass');
  assertWaitedOnEvents(run);
});

test('a queued job event starts the 15-minute deadline', async () => {
  const queued = { view: OPEN_BLOCKED, checks: PENDING, runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob()) };
  const run = await watch([CHECKS_RUNNING, queued], { events: { arrivals: [[2 * MIN, workflowJobEvent('queued', HEAD)]] } });
  assert.equal(run.status, 1);
  assert.equal(run.last, 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner labelled self-hosted, linux');
  assert.deepEqual(run.viewTimes, [0, 2 * MIN, 17 * MIN], 'the event read finds the queued job, and the deadline read 15 minutes later reports it');
  assert.deepEqual(deadlinesOf(run), [undefined, 17 * MIN]);
  assertWaitedOnEvents(run);
});

test('isRelevantEvent infers each event from its payload shape and matches only this pull request, its head and its base', () => {
  for (const [label, payload, relevant] of /** @type {[string, object, boolean][]} */ ([
    ['the ping GitHub sends when the hook is created', PING_EVENT, false],
    ['a check run completed on the head', checkRunEvent('completed', HEAD), true],
    ['a check run completed on another commit', checkRunEvent('completed', OTHER_HEAD), false],
    ['a check run created on the head', checkRunEvent('created', HEAD), false],
    ['a check run rerequested on the head', checkRunEvent('rerequested', HEAD), false],
    ['a workflow job queued on the head', workflowJobEvent('queued', HEAD), true],
    ['a workflow job in progress on the head', workflowJobEvent('in_progress', HEAD), true],
    ['a workflow job completed on the head', workflowJobEvent('completed', HEAD), true],
    ['a workflow job queued on another commit', workflowJobEvent('queued', OTHER_HEAD), false],
    ['this pull request synchronized', pullRequestEvent(7), true],
    ['this pull request closed', pullRequestEvent(7, 'closed'), true],
    ['another pull request on the same head', pullRequestEvent(8), false],
    ['a push to the base', pushEvent('refs/heads/trunk'), true],
    ['a push to the pull request branch', pushEvent('refs/heads/job/7'), false],
    ['a push to a tag named like the base', pushEvent('refs/tags/trunk'), false],
    ['a status on the head', statusEvent(HEAD), true],
    ['a status on another commit', statusEvent(OTHER_HEAD), false],
  ])) {
    assert.equal(watchLib.isRelevantEvent(payload, CONTEXT), relevant, label);
  }
  // Lines that parse but carry no event shape GitHub sends.
  for (const line of [
    'null', '7', '"refs/heads/trunk"', '[]', '{}',
    '{"action":"completed","check_run":null}',
    `{"workflow_job":"${HEAD}"}`,
    '{"number":7,"pull_request":null}',
    '{"ref":"refs/heads/trunk"}',
    `{"sha":"${HEAD}","state":"success"}`,
  ]) {
    assert.equal(watchLib.isRelevantEvent(JSON.parse(line), CONTEXT), false, `a corrupt line ${line}`);
  }
});

const DRAFT_ORIGIN = 'git@github.com:owner/repo.git';
const DRAFT_REPO = ['repo', 'view', '--json', 'id', '--', DRAFT_ORIGIN];
const DRAFT_LIST = ['pr', 'list', '--repo', DRAFT_ORIGIN, '--head', 'job/7', '--state', 'open', '--json', 'number,state,headRefName,headRepository,isCrossRepository'];
const draftPr = (overrides = {}) => ({ number: 12, state: 'OPEN', headRefName: 'job/7', headRepository: { id: 'R_origin' }, isCrossRepository: false, ...overrides });

// Draft-list calls advance replies and the last repeats; repository lookup has its own reply. A sleep past the
// twentieth means the wait never stopped.
/** @param {unknown[][]} replies @param {string[]} [args] @param {{ origin?: string | Error, repository?: unknown[] }} [options] */
async function waitDraft(replies, args = ['--draft', 'job/7'], { origin = DRAFT_ORIGIN + '\n', repository = [0, '{"id":"R_origin"}'] } = {}) {
  const calls = [];
  const gitCalls = [];
  let reads = 0;
  const gitExec = (call) => {
    gitCalls.push(call);
    if (origin instanceof Error) throw origin;
    return origin;
  };
  const ghExec = (call) => {
    calls.push(call);
    let reply;
    if (call[0] === 'repo') reply = repository;
    else if (call[0] === 'pr' && call[1] === 'list') reply = replies[Math.min(++reads, replies.length) - 1];
    else throw new Error('unexpected gh call: ' + call.join(' '));
    const [code, body] = reply;
    if (code === 0) return body + '\n';
    throw Object.assign(new Error(body), { status: code, stdout: '', stderr: body + '\n' });
  };
  const lines = [];
  const sleeps = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const sleep = async (ms) => {
    sleeps.push(ms);
    if (sleeps.length > 20) throw new Error('the draft wait did not stop');
  };
  const status = await main(args, { gitExec, ghExec, output, sleep });
  return { status, lines, last: lines.at(-1), sleeps, calls, gitCalls };
}

test('the draft wait reads only the open pull requests on its branch, keeps waiting while there are none, and exits 0 printing the number once one opens', async () => {
  const run = await waitDraft([[0, '[]'], [0, '[]'], [0, JSON.stringify([draftPr()])]]);
  assert.equal(run.status, 0);
  assert.equal(run.last, '12');
  assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST, DRAFT_LIST, DRAFT_LIST]);
  assert.deepEqual(run.sleeps, [30_000, 30_000]);
});

test('the draft wait exits 1 the moment gh fails, with a safe reason last and no read after it', async () => {
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git?token=query-secret';
  const run = await waitDraft([[0, '[]'], [1, `error connecting to ${unsafeUrl}`]], undefined, { origin: `${unsafeUrl}\n` });
  assert.equal(run.status, 1);
  assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST, DRAFT_LIST].map((args) => args.map((arg) => (arg === DRAFT_ORIGIN ? unsafeUrl : arg))));
  assert.equal(run.sleeps.length, 1);
  for (const line of run.lines) {
    for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
      assert.ok(!line.includes(secret), `remote credentials leaked in ${JSON.stringify(line)}`);
    }
  }
  assert.equal(run.last, 'could not list origin pull requests; check Git and GitHub CLI installation, repository access and configuration');
});

test('the draft wait exits 1 without waiting on a pull request list it cannot read', async () => {
  for (const body of ['{}', '[{}]', '[null]', '[{"number":"12"}]', '[{"number":0}]']) {
    const run = await waitDraft([[0, body]]);
    assert.equal(run.status, 1, body);
    assert.equal(run.last, `unreadable pull request list: ${body}`);
    assert.equal(run.sleeps.length, 0, body);
    assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST], body);
  }
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git?token=query-secret';
  const garbled = await waitDraft([[0, `{invalid JSON: ${unsafeUrl}`]]);
  assert.equal(garbled.status, 1);
  assert.equal(garbled.sleeps.length, 0);
  assert.deepEqual(garbled.calls, [DRAFT_REPO, DRAFT_LIST]);
  for (const line of garbled.lines) {
    for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
      assert.ok(!line.includes(secret), `remote credentials leaked in ${JSON.stringify(line)}`);
    }
  }
  assert.equal(garbled.last, 'unreadable pull request list: GitHub CLI returned invalid JSON');
});

test('the draft wait exits 1 naming each number when more than one pull request is open on its branch', async () => {
  const run = await waitDraft([[0, JSON.stringify([draftPr(), draftPr({ number: 13 })])]]);
  assert.equal(run.status, 1);
  assert.equal(run.last, 'more than one open pull request on job/7: 12 13');
  assert.equal(run.sleeps.length, 0);
});

test('the draft wait exits 2 with its usage before any gh call unless given exactly --draft and a job branch', async () => {
  for (const args of [
    ['--draft'], ['--draft', '7'], ['--draft', 'job/0'], ['--draft', 'job/07'],
    ['--draft', 'job/9007199254740993'], ['--draft', 'job/7x'], ['--draft', 'job/'],
    ['--draft', 'main'], ['--draft', 'feature/job/7'], ['--draft', 'job/7', '8'], ['--draft=job/7'], ['job/7'],
    ['job/7', '--draft'], ['--draft', '--draft'],
    ['--draft', 'job/eng-1'], ['--draft', 'job/ENG-0'], ['--draft', 'job/ENG-'], ['--draft', 'job/-1'], ['--draft', 'job/ENG-1/x'],
    ['--draft', 'job/ENG-1'],
  ]) {
    const run = await waitDraft([[0, '[{"number":12}]']], args);
    assert.equal(run.status, 2, JSON.stringify(args));
    assert.deepEqual(run.lines, [USAGE], JSON.stringify(args));
    assert.deepEqual(run.calls, [], JSON.stringify(args));
    assert.deepEqual(run.gitCalls, [], JSON.stringify(args));
  }
});

test('ANTI-REGRESSION: cloud drafts require origin repository and exact job branch', async () => {
  /** @type {[string, object][]} */
  const invalidRows = [
    ['a fork copying the commit and body', draftPr({ headRepository: { id: 'R_fork' }, isCrossRepository: true, headRefOid: 'copied', body: 'copied' })],
    ['wrong branch', draftPr({ headRefName: 'job/8' })],
    ['foreign repository with a false fork flag', draftPr({ headRepository: { id: 'R_foreign' } })],
    ['true fork flag', draftPr({ isCrossRepository: true })],
    ['nonboolean fork flag', draftPr({ isCrossRepository: 'false' })],
    ['missing fork flag', draftPr({ isCrossRepository: undefined })],
    ['missing repository', draftPr({ headRepository: undefined })],
    ['null repository', draftPr({ headRepository: null })],
    ['malformed repository', draftPr({ headRepository: 'R_origin' })],
    ['missing repository id', draftPr({ headRepository: {} })],
    ['malformed repository id', draftPr({ headRepository: { id: 7 } })],
    ['non-open state', draftPr({ state: 'CLOSED' })],
  ];
  for (const [label, pr] of invalidRows) {
    for (const rows of [[pr], [draftPr(), pr], [pr, draftPr()]]) {
      const run = await waitDraft([[0, JSON.stringify(rows)], [0, JSON.stringify([draftPr()])]]);
      assert.equal(run.status, 1, label);
      assert.equal(run.last, `foreign or unverified pull request on job/7: ${JSON.stringify(rows)}`, label);
      assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST], label + ': no read after refusal');
      assert.deepEqual(run.sleeps, [], label);
    }
  }
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git?token=query-secret';
  const malformedJson = `{invalid JSON: ${unsafeUrl}`;
  for (const body of ['null', '[]', '{}', '{"id":""}', '{"id":7}', '{"id":"R origin"}', malformedJson]) {
    const run = await waitDraft([[0, JSON.stringify([draftPr()])]], undefined, { repository: [0, body] });
    assert.equal(run.status, 1, body);
    assert.ok(run.last.trim(), body);
    assert.deepEqual(run.calls, [DRAFT_REPO], body + ': no list after refusal');
    assert.deepEqual(run.sleeps, [], body);
    for (const line of run.lines) {
      for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
        assert.ok(!line.includes(secret), `remote credentials leaked in ${JSON.stringify(line)}`);
      }
    }
    if (body === malformedJson) assert.equal(run.last, 'unreadable origin repository: GitHub CLI returned invalid JSON');
  }
  for (const origin of ['', '\n', 'first\nsecond\n', new Error('origin unavailable')]) {
    const run = await waitDraft([[0, JSON.stringify([draftPr()])]], undefined, { origin });
    assert.equal(run.status, 1, String(origin));
    assert.ok(run.last.trim());
    assert.deepEqual(run.calls, []);
    assert.deepEqual(run.sleeps, []);
  }
  const unreadable = await waitDraft([[0, malformedJson], [0, JSON.stringify([draftPr()])]]);
  assert.equal(unreadable.status, 1);
  assert.deepEqual(unreadable.calls, [DRAFT_REPO, DRAFT_LIST]);
  assert.deepEqual(unreadable.sleeps, []);
  for (const line of unreadable.lines) {
    for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
      assert.ok(!line.includes(secret), `remote credentials leaked in ${JSON.stringify(line)}`);
    }
  }
  assert.equal(unreadable.last, 'unreadable pull request list: GitHub CLI returned invalid JSON');
  const unavailable = await waitDraft([], undefined, { origin: `${unsafeUrl}\n`, repository: [1, `repository unavailable: ${unsafeUrl}`] });
  assert.equal(unavailable.status, 1);
  assert.deepEqual(unavailable.calls, [DRAFT_REPO.map((arg) => (arg === DRAFT_ORIGIN ? unsafeUrl : arg))]);
  for (const line of unavailable.lines) {
    for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
      assert.ok(!line.includes(secret), `remote credentials leaked in ${JSON.stringify(line)}`);
    }
  }
  assert.equal(unavailable.last, 'could not read origin repository; check Git and GitHub CLI installation, repository access and configuration');
  const valid = await waitDraft([[0, JSON.stringify([draftPr()])]]);
  assert.equal(valid.status, 0);
  assert.equal(valid.last, '12');
  assert.deepEqual(valid.gitCalls, [['remote', 'get-url', 'origin']]);
  assert.deepEqual(valid.calls, [DRAFT_REPO, DRAFT_LIST]);
});

test('ANTI-REGRESSION: cloud draft CLI binds reads to origin', (t) => {
  // Contaminate the Git configuration the CLI inherits: the cloud platform's url.<base>.insteadOf rewrite through the
  // environment, and a machine-wide rewrite in a global config file. runCli must isolate the CLI from both.
  const configDir = mkdtempSync(join(tmpdir(), 'merge-watch-gitconfig-'));
  const contamination = {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'url.https://github.com/.insteadOf',
    GIT_CONFIG_VALUE_0: 'git@github.com:',
    GIT_CONFIG_GLOBAL: join(configDir, 'gitconfig'),
  };
  writeFileSync(contamination.GIT_CONFIG_GLOBAL, '[url "https://github.com/"]\n\tinsteadOf = git@github.com:\n');
  const prior = Object.fromEntries(Object.keys(contamination).map((key) => [key, process.env[key]]));
  Object.assign(process.env, contamination);
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(configDir, { recursive: true, force: true });
  });

  for (const [label, pr, status] of [
    ['origin pull request', draftPr(), 0],
    ['fork copying content', draftPr({ headRepository: { id: 'R_fork' }, isCrossRepository: true, headRefOid: 'copied', body: 'copied' }), 1],
  ]) {
    const run = runCli(['--draft', 'job/7'], [], { draft: { origin: DRAFT_ORIGIN, reply: [0, JSON.stringify([pr])] } });
    assert.equal(run.status, status, label + ': ' + run.stdout + run.stderr);
    assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST], label + ': exact origin reads and no read after refusal');
    if (status === 0) assert.equal(run.lastOut, '12');
    else assert.equal(run.lastOut, `foreign or unverified pull request on job/7: ${JSON.stringify([pr])}`);
  }
});

test('ANTI-REGRESSION: draft CLI errors keep remote credentials out of both output streams', () => {
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git?token=query-secret';
  const run = runCli(['--draft', 'job/7'], [], { draft: { origin: unsafeUrl, reply: [1, `cannot access ${unsafeUrl}`] } });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.deepEqual(run.calls, [DRAFT_REPO, DRAFT_LIST].map((args) => args.map((arg) => (arg === DRAFT_ORIGIN ? unsafeUrl : arg))));
  for (const output of [run.stdout, run.stderr]) {
    for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
      assert.ok(!output.includes(secret), `remote credentials leaked in ${JSON.stringify(output)}`);
    }
  }
  assert.equal(run.lastOut, 'could not list origin pull requests; check Git and GitHub CLI installation, repository access and configuration');
});

// The event route. GitHub's side follows the trial record: a forward's hook lists while the extension process holding
// it runs and goes when that process ends, unless a case keeps it listed.
const REPO = 'owner/repo';
const EVENTS = 'pull_request,push,check_run,status,workflow_job';
const FORWARD_ARGS = ['webhook', 'forward', '--repo', REPO, '--events', EVENTS];
const NOTICE = 'Forwarding Webhook events from GitHub...';
const RECORD_KEY = createHash('sha256').update(REPO).digest('hex').slice(0, 16);
const HOOK_ID = 81;
const OLD_HOOK_ID = 77;
const HOOK_CREATED = '2026-11-19T10:00:00Z';
const PAYLOAD_MARKER = 'payload-marker-5e1d';
const CONTEXT = { pr: '7', base: 'trunk', head: HEAD };
const INSTALL = 'install it with `gh extension install cli/gh-webhook`, then run the watch again';
const badGateway = (id) => `HTTP 502: Bad Gateway (https://api.github.com/repos/${REPO}/hooks/${id})`;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const endsWith = (text) => new RegExp(`^.+${escapeRegExp(text)}$`);
const cliHook = (id, overrides = {}) => ({
  type: 'Repository',
  id,
  name: 'cli',
  active: true,
  events: EVENTS.split(',').sort(),
  config: { content_type: 'json', insecure_ssl: '0', url: 'https://webhook-forwarder.github.com/hook' },
  created_at: HOOK_CREATED,
  ...overrides,
});
const unprovedHook = (id) => `a forwarding webhook ${id} (created ${HOOK_CREATED}) is on ${REPO} and no merge watch on this machine can prove it its own; it goes when the forward holding it ends: end that forward (here, a leftover \`gh-webhook forward\` process), or if none runs anywhere delete it with \`gh api -X DELETE repos/${REPO}/hooks/${id}\`, then run the watch again`;
const notRemoved = (id, ghText) => `; the forwarding webhook ${id} on ${REPO} was not removed: ${ghText}; delete it with \`gh api -X DELETE repos/${REPO}/hooks/${id}\``;

// Process table rows: this watch, the forwarder each start spawns, and a crashed watch's processes under other PIDs.
const EXTENSION = '/home/user/.local/share/gh/extensions/gh-webhook/gh-webhook';
const SELF_STARTED = 'Thu Nov 19 10:00:00 2026';
const LATER = 'Thu Nov 19 11:00:00 2026';
const selfRow = (started = SELF_STARTED) => ({ pid: process.pid, ppid: 1, started, args: 'node scripts/merge-watch.mjs 7' });
const LAUNCHER_ROW = { pid: 5200, ppid: process.pid, started: 'Thu Nov 19 10:00:01 2026', args: `gh webhook forward --repo ${REPO} --events ${EVENTS}` };
const FORWARDER_ROW = { pid: 5300, ppid: 5200, started: 'Thu Nov 19 10:00:01 2026', args: `${EXTENSION} forward --repo ${REPO} --events ${EVENTS}` };
const OLD_WATCH = { pid: 4100, ppid: 1, started: 'Thu Nov 19 09:00:00 2026', args: 'node scripts/merge-watch.mjs 7' };
const OLD_LAUNCHER = { ...LAUNCHER_ROW, pid: 4200, ppid: 4100, started: 'Thu Nov 19 09:00:01 2026' };
const OLD_FORWARDER = { ...FORWARDER_ROW, pid: 4300, ppid: 1, started: 'Thu Nov 19 09:00:01 2026' };
const identity = ({ pid, started }) => ({ pid, started });
const crashedRecord = (overrides = {}) => ({
  watch: identity(OLD_WATCH),
  launcher: identity(OLD_LAUNCHER),
  forwarder: identity(OLD_FORWARDER),
  hookId: OLD_HOOK_ID,
  ...overrides,
});
const OPEN_RECORD = { watch: identity(selfRow()), launcher: identity(LAUNCHER_ROW), forwarder: identity(FORWARDER_ROW), hookId: HOOK_ID };

const HOOKS_LIST = /^repos\/(?:owner\/repo|\{owner\}\/\{repo\})\/hooks(?:\?per_page=\d+)?$/;
const HOOK_ITEM = /^repos\/(?:owner\/repo|\{owner\}\/\{repo\})\/hooks\/(\d+)$/;
const isHookList = (call) => readsOnly(call) && call.some((arg) => HOOKS_LIST.test(arg));
// The hook a call deletes, `gh api -X DELETE repos/<repo>/hooks/<id>`, or undefined for any other call.
function deletedHookId([group, flag, method, path, ...rest]) {
  const id = HOOK_ITEM.exec(path ?? '')?.[1];
  const deleting = group === 'api' && (flag === '-X' || flag === '--method') && method === 'DELETE' && rest.length === 0;
  return deleting && id !== undefined ? Number(id) : undefined;
}

function assertOwnHookWrites(calls, hookIds) {
  for (const call of calls) {
    assert.ok(
      readsOnly(call) || hookIds.includes(deletedHookId(call)),
      `the merge watch writes nothing to GitHub but its own forwarding hook, but called: gh ${call.join(' ')}`,
    );
  }
}

const stateDirs = [];
after(() => {
  for (const dir of stateDirs) rmSync(dir, { recursive: true, force: true });
});

const GH_MISSING = Symbol('gh missing');
const CONNECTS = ['hook', ['stderr', NOTICE]];

// One route's world. `script` plays at the spawn: 'hook' creates this forward's hook, listed inactive for
// `activeAfter` lists; ['foreignHook', id] adds another forward's; ['stdout' | 'stderr', line] emits; ['exit', code]
// ends the forwarder. `world.forwarder` emits and exits on demand afterwards. `keepOwnHook` keeps this forward's hook
// listed after its forwarder ends, `orphanHookStays` the crashed watch's after its orphan is ended, and `onStop` runs
// after a stop. `record` is written as the existing record, raw when a string.
/** @typedef {{ pid: number, ppid: number, started: string, args: string }} ProcessRow */
/** @typedef {{ id: number, name?: string, active?: boolean, inactiveLists?: number }} Hook */
/**
 * @typedef {{ hooks?: Hook[], table?: ProcessRow[], script?: (string | unknown[])[], activeAfter?: number, keepOwnHook?: boolean,
 *   orphanHookStays?: boolean, onStop?: (world: ReturnType<typeof routeWorld>) => void, repoReply?: [number, string] | typeof GH_MISSING, hookList?: [number, string],
 *   deleteReply?: [number, string], tableFailure?: 'always' | 'spawned', record?: string | object, platform?: string }} RouteWorldOptions
 */
/** @param {RouteWorldOptions} [options] */
function routeWorld({
  hooks = [], table = [], script = CONNECTS, activeAfter = 0, keepOwnHook = false, orphanHookStays = false, onStop,
  repoReply, hookList, deleteReply, tableFailure, record, platform = 'linux',
} = {}) {
  const stateDir = mkdtempSync(join(realpathSync(tmpdir()), 'merge-watch-state-'));
  stateDirs.push(stateDir);
  const world = {
    stateDir,
    recordPath: join(stateDir, `${RECORD_KEY}.json`),
    hooks: hooks.map((hook) => ({ ...hook })),
    table: [selfRow(), ...table],
    calls: /** @type {string[][]} */ ([]),
    deletes: /** @type {number[]} */ ([]),
    listings: /** @type {{ at: number, ownActive: boolean | undefined }[]} */ ([]),
    spawns: /** @type {string[][]} */ ([]),
    stops: /** @type {number[]} */ ([]),
    ends: /** @type {{ pid: number, started: string }[]} */ ([]),
    sleeps: /** @type {number[]} */ ([]),
    clock: START_CLOCK,
    deleteReply,
    forwarder: /** @type {{ emit: (stream: string, line: string) => void, exit: (code: number | null) => void } | undefined} */ (undefined),
  };
  if (record !== undefined) {
    writeFileSync(world.recordPath, typeof record === 'string' ? record : JSON.stringify(record), { mode: 0o600 });
  }

  const listHooks = () => world.hooks.map((stored) => {
    const { inactiveLists, ...hook } = stored;
    if (inactiveLists === undefined) return hook;
    if (inactiveLists > 0) stored.inactiveLists = inactiveLists - 1;
    return { ...hook, active: inactiveLists === 0 };
  });
  /** @returns {[number, string]} */
  const reply = (args) => {
    if (args.includes('--jq')) return [99, 'fake gh: the fake applies no --jq'];
    const deleted = deletedHookId(args);
    if (deleted !== undefined) {
      world.deletes.push(deleted);
      if (world.deleteReply) return world.deleteReply;
      world.hooks = world.hooks.filter((hook) => hook.id !== deleted);
      return [0, ''];
    }
    if (!readsOnly(args) || args[0] !== 'api') return [99, `fake gh: unexpected call: ${args.join(' ')}`];
    if (args.includes('repos/{owner}/{repo}')) {
      if (repoReply === GH_MISSING) {
        throw Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT', syscall: 'spawnSync gh', path: 'gh' });
      }
      return repoReply ?? [0, JSON.stringify({ full_name: REPO })];
    }
    if (isHookList(args)) {
      if (!args.includes('--paginate') || !args.includes('--slurp')) return [99, 'fake gh: a hook list was not paginated and slurped'];
      const shown = listHooks();
      world.listings.push({ at: world.calls.length - 1, ownActive: shown.find((hook) => hook.id === HOOK_ID)?.active });
      return hookList ?? [0, JSON.stringify([shown])];
    }
    return [99, `fake gh: unexpected call: ${args.join(' ')}`];
  };

  world.seams = {
    ghExec: (args) => {
      world.calls.push(args);
      const [code, body] = reply(args);
      if (code === 0) return `${body}\n`;
      throw Object.assign(new Error(body), { status: code, stdout: '', stderr: `${body}\n` });
    },
    spawnForwarder: (args, { onStdout, onStderr, onExit }) => {
      world.spawns.push(args);
      world.table.push({ ...LAUNCHER_ROW }, { ...FORWARDER_ROW });
      let ended = false;
      const end = (code) => {
        if (ended) return;
        ended = true;
        world.table = world.table.filter((row) => row.pid !== LAUNCHER_ROW.pid && row.pid !== FORWARDER_ROW.pid);
        if (!keepOwnHook) world.hooks = world.hooks.filter((hook) => hook.id !== HOOK_ID);
        queueMicrotask(() => onExit(code));
      };
      const emit = (stream, line) => (stream === 'stdout' ? onStdout : onStderr)(line);
      world.forwarder = { emit, exit: end };
      const play = (action) => {
        if (action === 'hook') world.hooks.push({ ...cliHook(HOOK_ID), inactiveLists: activeAfter });
        else if (action[0] === 'foreignHook') world.hooks.push(cliHook(action[1]));
        else if (action[0] === 'exit') end(action[1]);
        else if (!ended) emit(action[0], action[1]);
      };
      script.reduce((played, action) => played.then(() => play(action)), Promise.resolve());
      return {
        pid: LAUNCHER_ROW.pid,
        stop: () => {
          world.stops.push(world.calls.length);
          end(null);
          onStop?.(world);
        },
      };
    },
    readProcessTable: () => {
      if (tableFailure === 'always' || (tableFailure === 'spawned' && world.spawns.length > 0)) {
        throw new Error('ps: cannot read the process table');
      }
      return world.table.map((row) => ({ ...row }));
    },
    endProcess: (target) => {
      world.ends.push(identity(target));
      world.table = world.table.filter((row) => row.pid !== target.pid);
      if (target.pid === OLD_FORWARDER.pid && !orphanHookStays) world.hooks = world.hooks.filter((hook) => hook.id !== OLD_HOOK_ID);
    },
    stateDir,
    sleep: async (ms) => {
      world.sleeps.push(ms);
      world.clock += ms;
      if (world.sleeps.length > 1000) throw new Error('the route did not stop sleeping');
      await new Promise((resolve) => setImmediate(resolve));
    },
    now: () => world.clock,
    platform,
  };
  return world;
}

test('ANTI-REGRESSION: retained watch refuses forwarding hook deletion after the record changes during relisting', {
  skip: process.platform === 'win32' && 'this retained watch fixture uses a private POSIX state directory',
}, async () => {
  const world = routeWorld({ record: crashedRecord({ launcher: null, forwarder: null }), hooks: [cliHook(OLD_HOOK_ID)] });
  const read = watchLib.readRetainedWatch(world.stateDir, REPO, world.table, world.seams.platform);
  assert.ok(read, 'read the original private record before listing hooks');
  const replacement = JSON.stringify(crashedRecord({ launcher: null, forwarder: null, hookId: HOOK_ID }));
  const staged = join(world.stateDir, 'replacement.json');
  writeFileSync(staged, replacement, { mode: 0o600 });
  const timeline = [];
  const ghExec = world.seams.ghExec;
  const clearing = watchLib.clearRetainedWatch({
    ...world.seams,
    repo: REPO,
    expected: read.snapshot,
    ghExec: async (args) => {
      const reply = ghExec(args);
      if (isHookList(args)) {
        timeline.push('list');
        if (timeline.length === 2) {
          renameSync(staged, world.recordPath);
          timeline.push('replace record');
        }
      }
      return reply;
    },
  });
  await assert.rejects(clearing, /the merge watch record changed since the sweep read it/);
  assert.deepEqual(timeline.slice(0, 3), ['list', 'list', 'replace record']);
  assert.equal(readFileSync(world.recordPath, 'utf8'), replacement);
  assert.deepEqual(world.deletes, [], 'the stale record must not authorize any DELETE');
  assert.deepEqual(world.hooks, [cliHook(OLD_HOOK_ID)]);
});

async function openRoute(world) {
  // Called outside the try, so a missing export fails as itself.
  const opening = watchLib.openEventRoute(world.seams);
  try {
    return { route: await opening };
  } catch (error) {
    return { error };
  }
}

/**
 * @template R
 * @param {{ route?: R, error?: unknown }} opened
 * @param {string} label
 * @returns {asserts opened is { route: R }}
 */
function assertOpened(opened, label) {
  assert.ok(opened.route, `${label} must open the route, but it stopped: ${/** @type {Error | undefined} */ (opened.error)?.message}`);
}

function stopReason(opened, label) {
  assert.equal(opened.route, undefined, `${label} must not open the route`);
  const { message } = opened.error;
  assert.ok(message.trim() !== '' && !message.includes('\n'), `${label} must stop with one line: ${JSON.stringify(message)}`);
  return message;
}

const readRecord = (world) => (existsSync(world.recordPath) ? JSON.parse(readFileSync(world.recordPath, 'utf8')) : null);
const deleteAt = (world) => world.calls.findIndex((call) => deletedHookId(call) !== undefined);
const listsBetween = (world, from, to) => world.listings.filter(({ at }) => at >= from && at < to).length;
const readsNoPullRequest = (world) => world.calls.every((call) => call[0] !== 'pr' && !call.some((arg) => /\/(pulls|issues)(\/|$)/.test(arg)));

// The real process ender re-reads the table just before its signal: the recorded forwarder matches while recovery
// finds it, then its creation time differs on the ender's own read, so the live process it would have signalled stays.
test('the real process ender leaves a recorded process whose identity changed after recovery matched it', { skip: process.platform === 'win32' ? 'the claim is the POSIX TERM path of ending a recorded process' : false }, async (t) => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  const recorded = { pid: child.pid, ppid: process.pid, started: SELF_STARTED, args: FORWARDER_ROW.args };
  const world = routeWorld({ record: crashedRecord({ launcher: null, forwarder: identity(recorded), hookId: null }) });
  const { endProcess, readProcessTable, ...seams } = world.seams;
  let reads = 0;
  const opened = await watchLib.openEventRoute({
    ...seams,
    // Reads 1 to 3 are this watch's row, the recorded watch and the recorded forwarder; read 4 is the ender's own.
    readProcessTable: () => {
      reads += 1;
      if (reads <= 3) return [selfRow(), recorded];
      return reads === 4 ? [selfRow(), { ...recorded, started: LATER }] : readProcessTable();
    },
  });
  await opened.close();
  assert.ok(reads >= 4, `the ender must have read the table itself: ${reads} reads`);
  assert.equal(isAlive(child.pid), true, 'the process whose identity changed is left running');
});

// new behaviour: on Windows a coordinated watch, like the cap lock, accepts only a state folder inside the user profile.
// The control puts the same folder inside the stubbed profile and opens the route.
test('ANTI-REGRESSION: on Windows the coordinated merge watch refuses a state folder outside the user profile', async (t) => {
  const profileRule = 'the merge watch state directory must be inside the user profile on Windows';
  // os.homedir() reads HOME on Linux and macOS and USERPROFILE on Windows, so both are stubbed. os.tmpdir() reads TEMP
  // or TMP on Windows; pointing them at the native spelling keeps the world's state folder in the form the production
  // check compares with the profile.
  const original = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, TEMP: process.env.TEMP, TMP: process.env.TMP };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.TEMP = process.env.TMP = realpathSync.native(tmpdir());
  const world = routeWorld({ platform: 'win32' });
  world.seams.coordinated = { repo: REPO, beforeForward: async () => {} };
  const profile = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'merge-watch-profile-')));
  stateDirs.push(profile);
  process.env.HOME = process.env.USERPROFILE = profile;
  assert.equal(stopReason(await openRoute(world), 'a state folder outside the profile'), profileRule);
  assert.deepEqual(world.spawns, [], 'no forwarder starts');

  process.env.HOME = process.env.USERPROFILE = dirname(world.stateDir);
  const inside = await openRoute(world);
  assertOpened(inside, 'a state folder inside the profile');
  await inside.route.close();
});

test('recovery from a record', async () => {
  for (const row of [
    {
      label: '(a) the recorded watch still running',
      options: { record: crashedRecord(), table: [OLD_WATCH, OLD_FORWARDER], hooks: [cliHook(OLD_HOOK_ID)] },
      reason: `another merge watch is running for ${REPO} (process ${OLD_WATCH.pid}); wait for it to end`,
      ends: [],
      deletes: [],
    },
    {
      label: '(b) the watch PID reused by another program',
      options: { record: crashedRecord(), table: [{ pid: OLD_WATCH.pid, ppid: 1, started: LATER, args: 'vim notes.txt' }] },
      ends: [],
      deletes: [],
    },
    {
      label: '(c) the watch PID reused by a later merge watch',
      options: { record: crashedRecord(), table: [{ ...OLD_WATCH, started: LATER, args: 'node scripts/merge-watch.mjs 9' }] },
      ends: [],
      deletes: [],
    },
    {
      label: '(d) a crash after the hook id was learned, its forwarder orphaned',
      options: { record: crashedRecord(), table: [OLD_FORWARDER], hooks: [cliHook(OLD_HOOK_ID)], orphanHookStays: true },
      ends: [identity(OLD_FORWARDER)],
      deletes: [OLD_HOOK_ID],
      listsBeforeDelete: 11,
    },
    {
      label: '(e) the same crash on Windows',
      options: { record: crashedRecord(), table: [OLD_FORWARDER], hooks: [cliHook(OLD_HOOK_ID)], orphanHookStays: true, platform: 'win32' },
      ends: [identity(OLD_FORWARDER)],
      deletes: [OLD_HOOK_ID],
      listsBeforeDelete: 11,
    },
    {
      label: '(f) a crash before the hook id was learned, a cli hook listed',
      options: { record: crashedRecord({ forwarder: null, hookId: null }), hooks: [cliHook(88)] },
      reason: unprovedHook(88),
      ends: [],
      deletes: [],
    },
    {
      label: '(h) the forwarder PID reused by another process',
      options: { record: crashedRecord(), table: [{ pid: OLD_FORWARDER.pid, ppid: 1, started: LATER, args: 'node server.js' }] },
      ends: [],
      deletes: [],
    },
  ]) {
    const world = routeWorld(row.options);
    const recorded = readFileSync(world.recordPath, 'utf8');
    const opened = await openRoute(world);
    if (row.reason === undefined) {
      assertOpened(opened, row.label);
      assert.deepEqual(world.spawns, [FORWARD_ARGS], `${row.label} must go on to start its own forwarder`);
      assert.deepEqual(readRecord(world), OPEN_RECORD, `${row.label} must replace the old record with its own`);
    } else {
      assert.equal(stopReason(opened, row.label), row.reason, row.label);
      assert.deepEqual(world.spawns, [], `${row.label} must start no forwarder`);
    }
    assert.deepEqual(world.ends, row.ends, `${row.label}: processes ended`);
    assert.deepEqual(world.deletes, row.deletes, `${row.label}: hooks deleted`);
    if (row.listsBeforeDelete !== undefined) {
      assert.equal(listsBetween(world, 0, deleteAt(world)), row.listsBeforeDelete, `${row.label} must list, then re-list 10 times while the recorded hook stays`);
    }
    if (row.label.startsWith('(a)')) assert.equal(readFileSync(world.recordPath, 'utf8'), recorded, 'a running watch keeps its record');
    if (opened.route) await opened.route.close();
  }

  /** @type {[number, string]} */
  const failure = [1, badGateway(OLD_HOOK_ID)];
  const world = routeWorld({ record: crashedRecord({ launcher: null, forwarder: null }), hooks: [cliHook(OLD_HOOK_ID)], deleteReply: failure });
  const failed = stopReason(await openRoute(world), '(g) a failed delete');
  assert.match(failed, endsWith(notRemoved(OLD_HOOK_ID, badGateway(OLD_HOOK_ID))));
  assert.equal(readRecord(world)?.hookId, OLD_HOOK_ID, '(g) a failed delete keeps the recorded hook id');
  assert.deepEqual(world.spawns, []);
  // The next start is another process, so this process's own row carries a new creation time.
  world.table = [selfRow(LATER)];
  world.deleteReply = undefined;
  const retried = await openRoute(world);
  assertOpened(retried, '(g) the next start');
  assert.deepEqual(world.deletes, [OLD_HOOK_ID, OLD_HOOK_ID], '(g) the next start deletes the kept hook id');
  assert.deepEqual(world.spawns, [FORWARD_ARGS]);
  await retried.route.close();

  const label = '(i) a recorded hook id naming a listed hook that is not a forwarding hook';
  const deployHook = cliHook(OLD_HOOK_ID, { name: 'web', config: { content_type: 'json', insecure_ssl: '0', url: 'https://deploy.example/hook' } });
  const foreign = routeWorld({ record: crashedRecord(), hooks: [deployHook] });
  const foreignRecord = readFileSync(foreign.recordPath, 'utf8');
  const foreignOpened = await openRoute(foreign);
  if (foreignOpened.route) await foreignOpened.route.close();
  assert.deepEqual(foreign.deletes, [], `${label}: deletes no hook`);
  const reason = stopReason(foreignOpened, label);
  assert.match(reason, /does not name a forwarding webhook/, `${label}: the reason says the record names no forwarding webhook`);
  assert.ok(reason.includes(foreign.recordPath), `${label}: the reason names the record: ${reason}`);
  assert.match(reason, /no merge watch .*runs, delete it/, `${label}: the reason says to delete the record once no merge watch runs`);
  assert.deepEqual(foreign.spawns, [], `${label}: starts no forwarder`);
  assert.equal(readFileSync(foreign.recordPath, 'utf8'), foreignRecord, `${label}: the record is left for the owner to delete`);
});

test('closing the route never deletes a recorded hook id whose listed hook is not a forwarding hook', async () => {
  const world = routeWorld({ keepOwnHook: true });
  const opened = await openRoute(world);
  assertOpened(opened, 'a connected forward');
  world.hooks = world.hooks.map((hook) => (hook.id === HOOK_ID ? { ...hook, name: 'web' } : hook));
  await opened.route.close().catch(() => {});
  assert.deepEqual(world.deletes, [], 'a hook listed under the recorded id but not named cli is not this watch\'s forwarding hook');
});

test('startup cleanup deletes only the hook id recorded before the forwarder stopped', async () => {
  for (const row of [
    {
      label: '(a) the notice, then never active',
      options: { activeAfter: Infinity, keepOwnHook: true },
      reason: /active/,
      deletes: [HOOK_ID],
      listsAfterStop: 6,
      clean: true,
    },
    {
      label: '(b) an exit after creation, before the id was recorded',
      options: { script: ['hook', ['stderr', 'error dialing to ws server: dial tcp: lookup webhook-forwarder.github.com: no such host'], ['exit', 1]], keepOwnHook: true },
      reason: unprovedHook(HOOK_ID),
      deletes: [],
    },
    {
      label: '(c) another forward\'s hook listed once the recorded one is gone',
      options: { activeAfter: Infinity, onStop: (world) => world.hooks.push(cliHook(99)) },
      reason: /active/,
      deletes: [],
      clean: true,
    },
    {
      label: '(d) an exit at creation',
      options: { script: [['stderr', `Error: error creating webhook: HTTP 404: Not Found (https://api.github.com/repos/${REPO}/hooks)`], ['exit', 1]] },
      reason: /error creating webhook: HTTP 404: Not Found/,
      deletes: [],
      clean: true,
    },
    {
      label: '(e) an exit at a stage the forwarder does not name',
      options: { script: ['hook', ['stderr', 'panic: runtime error: invalid memory address or nil pointer dereference'], ['exit', 2]], keepOwnHook: true },
      reason: unprovedHook(HOOK_ID),
      deletes: [],
    },
  ]) {
    const world = routeWorld(row.options);
    const reason = stopReason(await openRoute(world), row.label);
    if (typeof row.reason === 'string') assert.equal(reason, row.reason, row.label);
    else assert.match(reason, row.reason, row.label);
    assert.deepEqual(world.spawns, [FORWARD_ARGS], row.label);
    assert.ok(world.stops.length >= 1, `${row.label} must stop the forwarder`);
    assert.deepEqual(world.deletes, row.deletes, `${row.label}: hooks deleted`);
    assert.ok(readsNoPullRequest(world), `${row.label} must read no pull request`);
    if (row.listsAfterStop !== undefined) {
      assert.equal(listsBetween(world, world.stops[0], deleteAt(world)), row.listsAfterStop, `${row.label} must list, then re-list 5 times while the recorded hook stays`);
    }
    if (row.clean) assert.equal(readRecord(world), null, `${row.label}: a clean stop removes the record`);
  }
});

test('coordinated startup cleanup retains unproved forwarding hooks', {
  skip: process.platform === 'win32' && 'coordinated delivery requires POSIX ownership and private modes',
}, async () => {
  for (const outcome of ['unproved', 'unreadable relist', 'recorded']) {
    let stoppedRecord;
    const world = routeWorld({
      script: outcome === 'recorded' ? CONNECTS : ['hook', ['stderr', 'forwarder aborted'], ['exit', 1]],
      activeAfter: Infinity,
      keepOwnHook: true,
      onStop: ({ recordPath, hooks }) => {
        stoppedRecord = readFileSync(recordPath, 'utf8');
        if (outcome === 'recorded') hooks.push(cliHook(99));
      },
    });
    const ghExec = world.seams.ghExec;
    world.seams.ghExec = (args) => {
      if (outcome === 'unreadable relist' && stoppedRecord !== undefined && isHookList(args)) {
        throw new Error('fixture cannot relist hooks');
      }
      return ghExec(args);
    };
    let checked = false;
    world.seams.coordinated = {
      repo: REPO,
      beforeForward: async () => {
        assert.deepEqual(readRecord(world), { watch: identity(selfRow()), launcher: null, forwarder: null, hookId: null });
        assert.deepEqual(world.spawns, []);
        checked = true;
      },
    };
    const reason = stopReason(await openRoute(world), outcome);
    assert.deepEqual(world.spawns, [FORWARD_ARGS], outcome);
    if (outcome === 'recorded') {
      assert.match(reason, /did not become active/);
      assert.deepEqual(world.deletes, [HOOK_ID], 'only the recorded hook may be deleted');
      assert.deepEqual(world.hooks.map(({ id }) => id), [99]);
      assert.equal(readRecord(world), null);
    } else {
      if (outcome === 'unproved') assert.equal(reason, unprovedHook(HOOK_ID));
      else assert.match(reason, /could not list the forwarding webhooks.*fixture cannot relist hooks/);
      assert.deepEqual(world.deletes, [], outcome);
      assert.deepEqual(world.hooks.map(({ id }) => id), [HOOK_ID]);
      assert.equal(existsSync(world.recordPath), true, `${outcome}: retain the coordinated record for its owning job`);
      assert.equal(readFileSync(world.recordPath, 'utf8'), stoppedRecord);
    }
    assert.equal(checked, true);
  }
});

test('ANTI-REGRESSION: watch retains an unproved forwarding route across recovery', {
  skip: process.platform === 'win32' && 'this watch fixture compares private POSIX record identities',
}, async () => { // new behaviour
  const record = (path) => {
    const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    return entry && { dev: entry.dev, ino: entry.ino, mode: entry.mode & 0o777n, bytes: readFileSync(path, 'utf8') };
  };
  let original;
  const world = routeWorld({
    script: ['hook', ['stderr', 'forwarder aborted'], ['exit', 1]],
    keepOwnHook: true,
    onStop: ({ recordPath }) => { original ??= record(recordPath); },
  });
  const started = await openRoute(world);
  assert.equal(stopReason(started, 'startup failed before learning the hook identity'), unprovedHook(HOOK_ID));
  assert.equal(JSON.parse(original?.bytes ?? 'null')?.hookId, null);
  assert.equal(original?.mode, 0o600n);
  const afterStartup = record(world.recordPath);

  world.table = [selfRow(LATER)];
  const listsBefore = world.listings.length;
  const recovered = await openRoute(world);
  assert.equal(stopReason(recovered, 'retry after the original watch exited'), unprovedHook(HOOK_ID));
  assert.ok(world.listings.length > listsBefore, 'recovery checks the remote route again');
  assert.deepEqual(world.spawns, [FORWARD_ARGS], 'recovery starts no new forwarder');
  assert.deepEqual(world.ends, [], 'the original processes have exited');
  assert.deepEqual(world.deletes, [], 'the unknown hook identity authorizes no DELETE');
  assert.deepEqual(world.hooks.map(({ id }) => id), [HOOK_ID]);
  assert.deepEqual([afterStartup, record(world.recordPath)], [original, original],
    'startup cleanup and recovery must keep the same private watch record while its hook may survive');
});

test('a hook listed after this watch\'s own forwarder has ended is never adopted', async () => {
  const world = routeWorld();
  const ghExec = world.seams.ghExec;
  let listsAfterSpawn = 0;
  // The forwarder ends while the hook list after the notice is in flight, and another forward's hook 99 takes its place.
  world.seams.ghExec = (args) => {
    if (isHookList(args) && world.spawns.length > 0 && (listsAfterSpawn += 1) === 1) {
      assert.ok(world.forwarder, 'a spawned forwarder is recorded');
      world.forwarder.exit(1);
      world.hooks.push(cliHook(99));
    }
    return ghExec(args);
  };
  const opened = await openRoute(world);
  if (opened.route) await opened.route.close().catch(() => {});
  assert.deepEqual(world.deletes, [], 'the replacement hook 99 is not deleted');
  assert.equal(stopReason(opened, 'a forwarder that ended during the hook list'), unprovedHook(99));
  assert.ok(readsNoPullRequest(world), 'the stopped start reads no pull request');
});

test('ending the watch stops the whole forwarder tree and removes the record', async () => {
  const world = routeWorld();
  const opened = await openRoute(world);
  assertOpened(opened, 'a connected forward');
  assert.ok(existsSync(world.recordPath), 'an open route keeps its record');
  await opened.route.close();
  assert.equal(world.stops.length, 1, 'the forwarder is stopped once');
  assert.equal(existsSync(world.recordPath), false, 'the record is removed');
  assert.deepEqual(world.deletes, [], 'a hook GitHub removed with its forwarder needs no delete');
  assert.deepEqual(world.ends, [], 'the live forwarder is stopped as its own tree, never ended by a recorded identity');
});

test('a hook still listed after the forwarder stops is deleted by its recorded id', async () => {
  for (const [label, deleteReply] of /** @satisfies {[string, [number, string] | undefined][]} */ ([['a delete that succeeds', undefined], ['a delete GitHub answers with 404', [1, 'gh: Not Found (HTTP 404)']]])) {
    const world = routeWorld({ keepOwnHook: true, deleteReply });
    const opened = await openRoute(world);
    assertOpened(opened, label);
    await opened.route.close();
    assert.deepEqual(world.deletes, [HOOK_ID], `${label}: the recorded hook is deleted`);
    assert.equal(listsBetween(world, world.stops[0], deleteAt(world)), 6, `${label}: list, then re-list 5 times while the hook stays`);
    assert.equal(existsSync(world.recordPath), false, `${label}: the record is removed`);
  }
});

test('a failed cleanup exits 1 with the delete command and keeps the hook id', async () => {
  /** @type {[number, string]} */
  const failure = [1, badGateway(HOOK_ID)];
  const ending = routeWorld({ keepOwnHook: true, deleteReply: failure });
  const opened = await openRoute(ending);
  assertOpened(opened, 'a connected forward');
  await assert.rejects(opened.route.close(), (err) => {
    const { message } = /** @type {Error} */ (err);
    assert.match(message, endsWith(notRemoved(HOOK_ID, badGateway(HOOK_ID))));
    assert.ok(!message.includes('\n'), 'the reason is one line');
    return true;
  });
  assert.equal(readRecord(ending)?.hookId, HOOK_ID, 'a failed delete at the end keeps the hook id');

  const starting = routeWorld({ activeAfter: Infinity, keepOwnHook: true, deleteReply: failure });
  const reason = stopReason(await openRoute(starting), 'a start whose hook never became active');
  assert.match(reason, endsWith(notRemoved(HOOK_ID, badGateway(HOOK_ID))));
  assert.match(reason, /active/, 'the reason names the startup failure before the cleanup one');
  assert.equal(readRecord(starting)?.hookId, HOOK_ID, 'a failed delete at the start keeps the hook id');
});

test('an unreadable record, process table or hook list stops with no GitHub write', async () => {
  for (const [label, raw] of [
    ['text that is not JSON', 'not json'],
    ['a list', '[]'],
    ['a PID that is a string', JSON.stringify(crashedRecord({ watch: { pid: '4100', started: OLD_WATCH.started } }))],
    ['a PID of 0', JSON.stringify(crashedRecord({ launcher: { pid: 0, started: OLD_LAUNCHER.started } }))],
    ['a negative PID', JSON.stringify(crashedRecord({ forwarder: { pid: -1, started: OLD_FORWARDER.started } }))],
    ['a creation time that is not a string', JSON.stringify(crashedRecord({ watch: { pid: OLD_WATCH.pid, started: 7 } }))],
    ['a hook id that is a string', JSON.stringify(crashedRecord({ hookId: String(OLD_HOOK_ID) }))],
  ]) {
    const world = routeWorld({ record: raw, table: [OLD_FORWARDER], hooks: [cliHook(OLD_HOOK_ID)] });
    const reason = stopReason(await openRoute(world), `a record holding ${label}`);
    assert.ok(reason.includes(world.recordPath), `a record holding ${label} must be named: ${reason}`);
    assert.deepEqual(world.spawns, [], `a record holding ${label} starts no forwarder`);
    assert.deepEqual(world.deletes, [], `a record holding ${label} deletes no hook`);
    assert.deepEqual(world.ends, [], `a record holding ${label} ends no process`);
    assert.equal(readFileSync(world.recordPath, 'utf8'), raw, `a record holding ${label} is left as it is`);
  }

  const noTable = routeWorld({ tableFailure: 'always' });
  assert.ok(stopReason(await openRoute(noTable), 'an unreadable process table').includes('ps: cannot read the process table'));
  assert.deepEqual(noTable.spawns, []);
  assert.deepEqual(noTable.deletes, []);
  assert.equal(existsSync(noTable.recordPath), false, 'no record is written without this watch\'s identity');

  const tableAfterSpawn = routeWorld({ tableFailure: 'spawned' });
  assert.ok(stopReason(await openRoute(tableAfterSpawn), 'a process table unreadable after the spawn').includes('ps: cannot read the process table'));
  assert.ok(tableAfterSpawn.stops.length >= 1, 'the forwarder is stopped');
  assert.deepEqual(tableAfterSpawn.deletes, []);
  assert.deepEqual(tableAfterSpawn.ends, []);
  assert.equal(readRecord(tableAfterSpawn), null, 'a clean stop removes the record');

  const listFailure = `HTTP 502: Bad Gateway (https://api.github.com/repos/${REPO}/hooks)`;
  for (const [label, hookList, reason] of /** @satisfies {[string, [number, string], RegExp][]} */ ([
    ['a gh failure', [1, listFailure], new RegExp(escapeRegExp(listFailure))],
    ['an object', [0, '{}'], /unreadable/],
    ['one flat page', [0, JSON.stringify([cliHook(99)])], /unreadable/],
    ['a hook id that is a string', [0, JSON.stringify([[cliHook('99')]])], /unreadable/],
  ])) {
    const world = routeWorld({ hookList });
    assert.match(stopReason(await openRoute(world), `a hook list with ${label}`), reason, `a hook list with ${label}`);
    assert.deepEqual(world.spawns, [], `a hook list with ${label} starts no forwarder`);
    assert.deepEqual(world.deletes, [], `a hook list with ${label} deletes no hook`);
    assert.equal(readRecord(world), null, `a hook list with ${label}: a clean stop removes the record`);
  }
});

test('the first pull request read comes after the hook is active', async () => {
  const ping = JSON.stringify({ zen: 'Keep it logically awesome.', hook_id: HOOK_ID, hook: cliHook(HOOK_ID) });
  const world = routeWorld({ activeAfter: 2, script: [...CONNECTS, ['stdout', ping]] });
  const opened = await openRoute(world);
  assertOpened(opened, 'a forward whose hook turns active on the third list');
  assert.deepEqual(world.listings.map(({ ownActive }) => ownActive), [undefined, false, false, true], 'one list before the spawn, then lists until the hook is active');
  assert.equal(world.listings.at(-1)?.at, world.calls.length - 1, 'the route opens on the list that shows the hook active, with no call after it');
  assert.ok(readsNoPullRequest(world), 'the route reads no pull request');
  assert.deepEqual(readRecord(world), OPEN_RECORD, 'the record holds this watch, its forwarder and the hook id');
  assert.deepEqual(await opened.route.nextWake({ deadline: undefined, context: CONTEXT }), { wake: 'event' }, 'a line before the hook was active is a pending wake');
  await opened.route.close();
});

test('ANTI-REGRESSION: with no event route the watch stops naming the cause and what to do, and reads no pull request', async () => {
  for (const row of /** @satisfies {{ label: string, options: RouteWorldOptions, check: (reason: string) => void }[]} */ ([
    {
      label: 'gh missing',
      options: { repoReply: GH_MISSING },
      check: (reason) => {
        assert.match(reason, /GitHub CLI `gh` is not installed or not on PATH/, `the missing command must be named plainly: ${reason}`);
        assert.match(reason, /install it.*then run the watch again$/, `the reason must say what to do: ${reason}`);
      },
    },
    {
      label: 'the extension not installed',
      options: { script: [['stderr', 'unknown command "webhook" for "gh"'], ['stderr', ''], ['stderr', 'Usage:  gh <command> <subcommand> [flags]'], ['exit', 1]] },
      check: (reason) => assert.ok(reason.endsWith(INSTALL), reason),
    },
    {
      label: 'no access to repository webhooks',
      options: { script: [['stderr', 'you do not have access to this feature'], ['exit', 1]] },
      check: (reason) => {
        assert.ok(reason.includes('admin:repo_hook'), `the token scope must be named: ${reason}`);
        assert.match(reason.replaceAll('admin:repo_hook', ''), /\badmin\b/i, 'admin access must be named');
      },
    },
    { label: 'a forwarding hook already on the repository', options: { hooks: [cliHook(99)] }, check: (reason) => assert.equal(reason, unprovedHook(99)) },
    {
      label: 'a forwarding hook created while this forward started',
      options: {
        script: [
          ['foreignHook', 99],
          ['stderr', `Error: error creating webhook: HTTP 422: Validation Failed (https://api.github.com/repos/${REPO}/hooks)`],
          ['stderr', 'Hook already exists on this repository'],
          ['exit', 1],
        ],
      },
      check: (reason) => assert.equal(reason, unprovedHook(99)),
    },
    { label: 'no notice within 30 seconds', options: { script: ['hook'] }, check: (reason) => assert.match(reason, /30 seconds/) },
    { label: 'a hook never active', options: { activeAfter: Infinity }, check: (reason) => assert.match(reason, /active/) },
  ])) {
    const world = routeWorld(row.options);
    row.check(stopReason(await openRoute(world), row.label));
    assert.ok(readsNoPullRequest(world), `${row.label} must read no pull request`);
    assert.deepEqual(world.deletes, [], `${row.label} deletes no hook`);
    if (world.spawns.length > 0) assert.ok(world.stops.length >= 1, `${row.label} must stop the forwarder it started`);
    if (row.label === 'no notice within 30 seconds') assert.ok(world.clock - START_CLOCK >= 30_000, 'the notice is awaited for 30 seconds');
  }

  const world = routeWorld();
  const opened = await openRoute(world);
  assertOpened(opened, 'a connected forward');
  assert.ok(world.forwarder, 'an open route has a forwarder');
  world.forwarder.emit('stderr', 'unable to connect to webhooks server, forwarding stopped');
  world.forwarder.exit(1);
  const woke = await opened.route.nextWake({ deadline: undefined, context: CONTEXT });
  assert.equal(woke.wake, 'ended', 'a forwarder that ends mid-watch ends the wait');
  assert.ok(woke.reason, 'an ended wait carries its reason');
  assert.match(woke.reason, /^the GitHub event route stopped: .*unable to connect to webhooks server, forwarding stopped.*; run the watch again$/);
  await opened.route.close();
  assert.ok(readsNoPullRequest(world), 'a forwarder ending mid-watch reads no pull request');
  assert.equal(existsSync(world.recordPath), false);
});

test('ANTI-REGRESSION: payload text never reaches output', async (t) => {
  const printed = [];
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk, ...rest) => { printed.push(String(chunk)); return write(chunk, ...rest); });
  }
  for (const method of /** @type {('log' | 'error' | 'warn' | 'info' | 'debug')[]} */ (['log', 'error', 'warn', 'info', 'debug'])) {
    t.mock.method(console, method, (...args) => printed.push(args.join(' ')));
  }
  const ping = JSON.stringify({ zen: `Keep it logically awesome. ${PAYLOAD_MARKER}`, hook_id: HOOK_ID, hook: cliHook(HOOK_ID) });
  const push = JSON.stringify({ ref: 'refs/heads/trunk', before: OTHER_HEAD, after: HEAD, head_commit: { message: PAYLOAD_MARKER } });
  const world = routeWorld({ script: [...CONNECTS, ['stdout', ping]] });
  const opened = await openRoute(world);
  assertOpened(opened, 'a connected forward');
  const recordText = readFileSync(world.recordPath, 'utf8');
  assert.ok(world.forwarder, 'an open route has a forwarder');
  const nextWake = () => opened.route.nextWake({ deadline: undefined, context: CONTEXT });
  const wakes = [await nextWake()];
  world.forwarder.emit('stdout', push);
  wakes.push(await nextWake());
  world.forwarder.emit('stdout', `{"unterminated": "${PAYLOAD_MARKER}`);
  wakes.push(await nextWake());
  world.forwarder.emit('stderr', 'unable to connect to webhooks server, forwarding stopped');
  world.forwarder.exit(1);
  const ended = await nextWake();
  await opened.route.close();
  assert.deepEqual(wakes, [{ wake: 'event' }, { wake: 'event' }, { wake: 'event' }], 'a payload wakes the watch and carries nothing out');
  assert.equal(ended.wake, 'ended');

  const failing = routeWorld({ script: ['hook', ['stdout', push], ['stderr', 'error dialing to ws server: websocket: bad handshake'], ['exit', 1]] });
  const failed = stopReason(await openRoute(failing), 'a forward that fails after a payload line');
  for (const text of [recordText, JSON.stringify(ended), failed, ...printed]) {
    assert.ok(!text.includes(PAYLOAD_MARKER), `payload text reached output: ${text}`);
  }
});

test('ANTI-REGRESSION: the command with no event route stops with the reason and reads no pull request', async () => {
  const reason = `gh-webhook is not installed: ${INSTALL}`;
  const calls = [];
  const lines = [];
  const sleeps = [];
  const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
  const status = await main(['7'], {
    ghExec: (args) => { calls.push(args); throw Object.assign(new Error('no gh reply'), { status: 1, stdout: '', stderr: '' }); },
    output,
    sleep: async (ms) => { sleeps.push(ms); },
    now: () => START_CLOCK,
    openRoute: async () => { throw new Error(reason); },
  });
  assert.equal(status, 1);
  assert.equal(lines.at(-1), reason);
  assert.deepEqual(calls.filter((call) => call[0] === 'pr'), [], 'no pull request is read');
  assert.deepEqual(sleeps, [], 'no timer wait stands in for the missing route');
});

test('ANTI-REGRESSION: the merge watch writes nothing to GitHub but its own forwarding hook', async () => {
  const run = await watch([{ view: OPEN_BLOCKED, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) }, MERGED]);
  assert.equal(run.status, 0);
  assert.deepEqual(run.calls.map(callKind), ['base', 'branch', 'rules', 'view', 'checks', 'timeline', 'runs', 'view']);
  for (const write of [
    ['pr', 'merge', '7'], ['pr', 'ready', '7'], ['pr', 'comment', '7'], ['issue', 'edit', '7'],
    ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/pulls/7'], ['api', 'repos/{owner}/{repo}/issues/7/comments', '-f', 'body=x'],
    FORWARD_ARGS, ['api', '-X', 'POST', `repos/${REPO}/hooks`], ['api', '-X', 'DELETE', `repos/${REPO}/hooks/99`],
    ['api', '-X', 'PATCH', `repos/${REPO}/hooks/${HOOK_ID}`, '-F', 'active=false'],
  ]) {
    assert.throws(() => assertOwnHookWrites([write], [HOOK_ID]), /writes nothing to GitHub but its own forwarding hook/, `the check must refuse gh ${write.join(' ')}`);
  }

  const ending = routeWorld({ keepOwnHook: true });
  const opened = await openRoute(ending);
  assertOpened(opened, 'a forward whose hook outlives it');
  await opened.route.close();
  const recovering = routeWorld({ record: crashedRecord(), table: [OLD_FORWARDER], hooks: [cliHook(OLD_HOOK_ID)], orphanHookStays: true });
  const recovered = await openRoute(recovering);
  assertOpened(recovered, 'a start after a crash');
  await recovered.route.close();
  for (const [world, hookId] of /** @type {[typeof ending, number][]} */ ([[ending, HOOK_ID], [recovering, OLD_HOOK_ID]])) {
    assertOwnHookWrites(world.calls, [hookId]);
    assert.deepEqual(world.deletes, [hookId], 'only the recorded hook is deleted');
    assert.deepEqual(world.spawns, [FORWARD_ARGS], 'the one forward is on the watched repository');
  }

  for (const fullName of ['owner/repo --url=https://attacker.example', 'owner/../other', 'owner/repo/hooks', 'owner', 7, null]) {
    const world = routeWorld({ repoReply: [0, JSON.stringify({ full_name: fullName })] });
    stopReason(await openRoute(world), `a repository named ${JSON.stringify(fullName)}`);
    assert.deepEqual(world.spawns, [], `a repository named ${JSON.stringify(fullName)} gets no forward`);
    assert.deepEqual(world.deletes, []);
  }
});

test('ANTI-REGRESSION: the watch ends only processes whose recorded identity matches', async () => {
  for (const row of [
    { label: 'a forwarder PID now running another program', table: [{ ...OLD_FORWARDER, args: 'node server.js' }], ends: [] },
    { label: 'a forwarder PID now forwarding another repository', table: [{ ...OLD_FORWARDER, args: OLD_FORWARDER.args.replace(REPO, 'owner/other') }], ends: [] },
    { label: 'a forwarder PID with another creation time', table: [{ ...OLD_FORWARDER, started: LATER }], ends: [] },
    { label: 'a launcher PID now running another gh command', table: [{ ...OLD_LAUNCHER, args: 'gh pr view 7' }], ends: [] },
    { label: 'a launcher PID with another creation time', table: [{ ...OLD_LAUNCHER, started: LATER }], ends: [] },
    { label: 'the recorded launcher and forwarder', table: [OLD_LAUNCHER, OLD_FORWARDER], ends: [identity(OLD_LAUNCHER), identity(OLD_FORWARDER)] },
  ]) {
    const world = routeWorld({ record: crashedRecord({ hookId: null }), table: row.table });
    const opened = await openRoute(world);
    assertOpened(opened, row.label);
    assert.deepEqual([...world.ends].sort((a, b) => a.pid - b.pid), row.ends, `${row.label}: processes ended`);
    await opened.route.close();
    assert.equal(world.ends.length, row.ends.length, `${row.label}: the close ends nothing by identity`);
  }

  // Both recorded processes match when the table is first read; once the first is ended, the other's PID is taken by
  // another program, so the identity read just before its own end no longer matches.
  const label = 'a recorded process whose PID is reused after the first one is ended';
  const world = routeWorld({ record: crashedRecord({ hookId: null }), table: [OLD_LAUNCHER, OLD_FORWARDER] });
  const endProcess = world.seams.endProcess;
  world.seams.endProcess = (target) => {
    endProcess(target);
    world.table = world.table.map((row) => ([OLD_LAUNCHER.pid, OLD_FORWARDER.pid].includes(row.pid) ? { ...row, args: 'node server.js' } : row));
  };
  const opened = await openRoute(world);
  assertOpened(opened, label);
  assert.equal(world.ends.length, 1, `${label}: only the first process is ended, not ${JSON.stringify(world.ends)}`);
  await opened.route.close();
});

// The route as a process: a driver opens it with its real defaults over a fake gh. The fake's `webhook forward` runs
// a fake extension child named like the real one, which records a hook GitHub lists only while that child runs, prints
// the notice and one payload line, then waits; it exits by itself after 120 seconds, well past the driver's 30-second
// limit, so only a stop that ends it can let the driver finish, and the test cleanup still ends a leftover.
const WIRE_HOOK_ID = 4242;
const EXTENSION_SCRIPT = `
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const dir = process.env.MERGE_WATCH_SCENARIO;
writeFileSync(join(dir, 'extension-pid'), String(process.pid));
const hooksFile = join(dir, 'hooks.json');
const hooks = existsSync(hooksFile) ? JSON.parse(readFileSync(hooksFile, 'utf8')) : [];
hooks.push(Object.assign(${JSON.stringify(cliHook(WIRE_HOOK_ID))}, { holder: process.pid }));
writeFileSync(hooksFile, JSON.stringify(hooks));
process.stderr.write(${JSON.stringify(`${NOTICE}\n`)});
process.stdout.write(${JSON.stringify(`${JSON.stringify({ zen: PAYLOAD_MARKER, hook_id: WIRE_HOOK_ID })}\n`)});
setTimeout(() => process.exit(0), 120_000);
`;

const routeGh = installFakeGh('merge-watch-route-', `
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const dir = process.env.MERGE_WATCH_SCENARIO;
const args = process.argv.slice(2);
appendFileSync(join(dir, 'calls'), JSON.stringify(args) + '\\n');
const hooksFile = join(dir, 'hooks.json');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const liveHooks = () => (existsSync(hooksFile) ? JSON.parse(readFileSync(hooksFile, 'utf8')) : []).filter((hook) => alive(hook.holder));
const done = (code, out, err) => {
  if (out) process.stdout.write(out + '\\n');
  if (err) process.stderr.write(err + '\\n');
  process.exit(code);
};
if (args[0] === 'webhook') {
  if (process.env.ROUTE_FORWARD === 'unknown') done(1, '', 'unknown command "webhook" for "gh"\\n\\nUsage:  gh <command> <subcommand> [flags]');
  writeFileSync(join(dir, 'gh-pid'), String(process.pid));
  // gh runs an extension as its child and passes no signal on to it.
  const run = spawnSync(process.execPath, [join(dir, 'gh-webhook', 'gh-webhook.cjs'), ...args.slice(1)], { stdio: 'inherit' });
  process.exit(run.status ?? 1);
}
const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
if (args[0] === 'api' && (args[1] === '-X' || args[1] === '--method') && args[2] === 'DELETE' && /\\/hooks\\/\\d+$/.test(path)) {
  const id = Number(path.split('/').at(-1));
  writeFileSync(hooksFile, JSON.stringify(liveHooks().filter((hook) => hook.id !== id)));
  done(0);
}
if (args[0] === 'api' && path === 'repos/{owner}/{repo}') done(0, JSON.stringify({ full_name: 'owner/repo' }));
if (args[0] === 'api' && /\\/hooks(\\?|$)/.test(path) && !args.includes('-X')) {
  done(0, JSON.stringify([liveHooks().map(({ holder, ...hook }) => hook)]));
}
const scenario = JSON.parse(readFileSync(join(dir, 'scenario.json'), 'utf8'));
scenario.n = Number(readFileSync(join(dir, 'n'), 'utf8'));
const [code, body] = (${scenarioReply.toString()})(args, scenario);
writeFileSync(join(dir, 'n'), String(scenario.n));
if (code === 0) done(0, body); else done(code, '', body);
`);
after(() => routeGh.cleanup());

test('the fake gh environment drops inherited Herdr job variables and keeps one the test sets', () => {
  const dropped = ['FABRAIK_COORDINATED_JOB', 'PRE_APPROVED_RUN_SESSION', 'PRE_APPROVED_RUN_CARD', 'PRE_APPROVED_RUN_REPO', 'HC_TERMINAL_ID', 'HC_SCOPE', 'HC_TERMINAL_SOCKET', 'HERDR_TEST_MARK'];
  const set = {
    FABRAIK_COORDINATED_JOB: '1',
    FABRAIK_WORKFLOW_ROOT: '/inherited/root',
    PRE_APPROVED_RUN_SESSION: '2026-01-01T00:00:00Z',
    PRE_APPROVED_RUN_CARD: '7',
    PRE_APPROVED_RUN_REPO: 'R_inherited',
    HC_TERMINAL_ID: 't1',
    HC_SCOPE: 'inherited-scope',
    HC_TERMINAL_SOCKET: '/inherited/socket',
    HERDR_TEST_MARK: 'inherited',
    MERGE_WATCH_UNRELATED_MARK: 'kept',
  };
  const saved = Object.fromEntries(Object.keys(set).map((name) => [name, process.env[name]]));
  Object.assign(process.env, set);
  try {
    const env = routeGh.env({ FABRAIK_WORKFLOW_ROOT: '/chosen/root' });
    for (const name of dropped) assert.ok(!Object.hasOwn(env, name), `${name} is dropped from the fake gh environment`);
    assert.equal(env.FABRAIK_WORKFLOW_ROOT, '/chosen/root');
    assert.equal(env.MERGE_WATCH_UNRELATED_MARK, 'kept');
    assert.ok(Object.hasOwn(env, 'BOARD_TOOLKIT_GH'), 'BOARD_TOOLKIT_GH is present');
    assert.ok(!Object.hasOwn(routeGh.env(), 'FABRAIK_WORKFLOW_ROOT'), 'an inherited FABRAIK_WORKFLOW_ROOT is dropped when the test sets none');
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

// Opens the route with its defaults, then by mode prints the open record, runs the watch, only closes it, or crashes.
const ROUTE_DRIVER = `
import { readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import * as watchLib from ${JSON.stringify(new URL('./merge-watch.mjs', import.meta.url).href)};
import { runGh } from ${JSON.stringify(new URL('./gh-exec.mjs', import.meta.url).href)};
const [mode, recordPath] = process.argv.slice(2);
const opening = watchLib.openEventRoute({ ghExec: runGh });
let route;
try {
  route = await opening;
} catch (err) {
  console.log(err.message);
  process.exitCode = 1;
}
if (route) {
  // A crash: the driver ends with its route open, leaving its record, gh and the extension child behind.
  if (mode === 'crash') process.exit(0);
  if (mode === 'table') {
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    const fileMode = statSync(recordPath).mode & 0o777;
    const dirMode = statSync(dirname(recordPath)).mode & 0o777;
    console.log(JSON.stringify({ pid: process.pid, record, fileMode, dirMode }));
  }
  let result = { exitCode: 0, reason: 'stopped' };
  if (mode === 'merge') {
    result = await watchLib.watchMerge({ pr: '7', ghExec: runGh, sleep: async () => { throw new Error('the watch slept'); }, now: Date.now });
  }
  await route.close();
  console.log(result.reason);
  process.exitCode = result.exitCode;
}
`;

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return /** @type {NodeJS.ErrnoException} */ (err).code === 'EPERM';
  }
};

// Ends a process a test left running; one that has exited since its pid was read is already ended.
const killLeftover = (pid) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'ESRCH') throw err;
  }
};

// True once the process has ended, checked every 50 ms for up to 5 seconds while the system reaps it.
function waitGone(pid) {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let waited = 0; waited < 5_000; waited += 50) {
    if (!isAlive(pid)) return true;
    Atomics.wait(pause, 0, 0, 50);
  }
  return !isAlive(pid);
}

// From the start of the test's cleanup until its hooks have finished, every process reads as alive and every SIGKILL finds its process already exited: the real signal is sent first and an error it throws surfaces unchanged; once it returns, process.kill throws what Node throws for an exited process. Call it before registering the cleanup hook.
function exitedBeforeSignal(t) {
  const realKill = process.kill;
  t.after(() => {
    if (/** @type {any} any because node:test's mock adds .mock to the function without typing it */ (process.kill).mock) return; // an earlier call of this test has installed it; the mocks would restore out of order
    t.mock.method(process, 'kill', (pid, signal) => {
      if (signal === 0) return true;
      if (signal !== 'SIGKILL') return realKill.call(process, pid, signal);
      realKill.call(process, pid, signal);
      throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH', errno: -3, syscall: 'kill' });
    });
  });
}

test('leftover-process cleanup ends a process that is still running', async (t) => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  const exited = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  killLeftover(child.pid);
  // Windows ends the process with exit code 1 and no signal name, so the check is only that it did not finish on its own.
  assert.notDeepEqual(await exited, { code: 0, signal: null });
});

// 2 ** 31 - 1 is the largest 32-bit signed pid, above Linux's maximum (2^22), macOS's (99999) and Windows' 2^26 pid ceiling, so no process holds it and each platform answers ESRCH.
test('leftover-process cleanup treats a process id no process holds as already ended', () => {
  assert.doesNotThrow(() => killLeftover(2 ** 31 - 1));
});

// `dir` reuses an earlier run's scenario folder, so a run can recover from what the earlier one left.
function runRoute(t, mode, forward = 'connects', dir = writeScenario([MERGED])) {
  writeFileSync(join(dir, 'merge-watch-route.mjs'), ROUTE_DRIVER);
  const recordPath = join(dir, 'state', 'fabraik-merge-watch', `${RECORD_KEY}.json`);
  const run = spawnSync(process.execPath, [join(dir, 'merge-watch-route.mjs'), mode, recordPath], {
    encoding: 'utf8',
    timeout: 30_000,
    env: routeGh.env({ MERGE_WATCH_SCENARIO: dir, ROUTE_FORWARD: forward, XDG_STATE_HOME: join(dir, 'state') }),
  });
  const pidIn = (name) => (existsSync(join(dir, name)) ? Number(readFileSync(join(dir, name), 'utf8')) : undefined);
  const ghPid = pidIn('gh-pid');
  const extensionPid = pidIn('extension-pid');
  const hooksFile = join(dir, 'hooks.json');
  const result = {
    ...run,
    calls: readCalls(dir),
    ghPid,
    extensionPid,
    liveHooks: () => (existsSync(hooksFile) ? JSON.parse(readFileSync(hooksFile, 'utf8')) : []).filter((hook) => isAlive(hook.holder)),
    recordLeft: existsSync(recordPath),
    lastOut: run.stdout.trimEnd().split('\n').at(-1),
  };
  exitedBeforeSignal(t);
  t.after(() => {
    for (const pid of [extensionPid, ghPid]) if (pid !== undefined) killLeftover(pid);
    rmSync(dir, { recursive: true, force: true });
  });
  return result;
}

test('the event route as a process starts its forwarder, lets the watch report the merge, then leaves no hook, record or forwarder behind', (t) => {
  const run = runRoute(t, 'merge');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lastOut, 'merged', run.stderr);
  assert.deepEqual(run.calls.filter((call) => call[0] === 'webhook'), [FORWARD_ARGS], 'one forward on the watched repository');
  const forwardAt = run.calls.findIndex((call) => call[0] === 'webhook');
  const listAt = run.calls.findIndex((call, index) => index > forwardAt && isHookList(call));
  const pullRequestAt = run.calls.findIndex((call) => call[0] === 'pr');
  assert.ok(forwardAt >= 0 && listAt > forwardAt && pullRequestAt > listAt, `the first pull request read comes after the forward's hook is listed: ${JSON.stringify(run.calls)}`);
  assertOwnHookWrites(run.calls.filter((call) => call[0] !== 'webhook'), [WIRE_HOOK_ID]);
  assert.equal(waitGone(run.extensionPid), true, 'the extension child has ended');
  assert.deepEqual(run.liveHooks(), [], 'no forwarding hook is left');
  assert.equal(run.recordLeft, false, 'the record is removed');
  for (const output of [run.stdout, run.stderr]) assert.ok(!output.includes(PAYLOAD_MARKER), `payload text reached output: ${output}`);
});

test('the event route as a process stops naming the missing extension and reads no pull request', (t) => {
  const run = runRoute(t, 'merge', 'unknown');
  assert.ok(run.lastOut?.endsWith(INSTALL), `the reason must say how to install the extension:\n${run.stdout}${run.stderr}`);
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(run.calls.filter((call) => call[0] === 'pr'), [], 'no pull request is read');
  assert.deepEqual(run.calls.filter((call) => deletedHookId(call) !== undefined), [], 'no hook is deleted');
});

test('stopping the forwarder ends its child process too', (t) => {
  const run = runRoute(t, 'stop');
  assert.equal(run.status, 0, run.stderr);
  assert.ok(Number.isInteger(run.ghPid) && Number.isInteger(run.extensionPid), 'the fake gh started its extension child');
  assert.equal(waitGone(run.ghPid), true, 'gh has ended');
  assert.equal(waitGone(run.extensionPid), true, 'the extension child has ended with gh');
});

test('the process table reader returns a running child with its parent, creation time and arguments', (t) => {
  const run = runRoute(t, 'table');
  assert.equal(run.status, 0, run.stderr);
  const shownLine = run.stdout.split('\n').find((line) => line.startsWith('{'));
  assert.ok(shownLine, `the table case printed no JSON line: ${run.stdout}`);
  const shown = JSON.parse(shownLine);
  assert.equal(shown.record.watch.pid, shown.pid, 'the watch is this node process');
  assert.equal(shown.record.launcher.pid, run.ghPid, 'the launcher is the gh process');
  assert.equal(shown.record.forwarder.pid, run.extensionPid, 'the forwarder is gh\'s extension child');
  assert.equal(shown.record.hookId, WIRE_HOOK_ID);
  for (const role of ['watch', 'launcher', 'forwarder']) {
    const { started } = shown.record[role];
    assert.ok(typeof started === 'string' && started.trim() !== '', `the ${role} carries its creation time: ${JSON.stringify(started)}`);
  }
  if (process.platform !== 'win32') {
    assert.equal(shown.fileMode, 0o600, 'the record is readable by its owner only');
    assert.equal(shown.dirMode, 0o700, 'the record folder is open to its owner only');
  }
});

// A crashed route leaves its record, gh and the extension child running; the next start, with its real process ender,
// ends the recorded process whose identity matches and leaves the one whose recorded creation time differs. The record
// carries no hook id, so the start then stops on the listed hook rather than re-listing it for ten seconds.
test('recovery ends a crashed watch\'s process whose identity matches and leaves one whose creation time differs', { skip: process.platform === 'win32' ? 'the claim is the POSIX TERM path of ending a recorded process' : false }, (t) => {
  const dir = writeScenario([MERGED]);
  const crashed = runRoute(t, 'crash', 'connects', dir);
  assert.equal(crashed.status, 0, crashed.stderr);
  assert.ok(isAlive(crashed.ghPid) && isAlive(crashed.extensionPid), 'the crash leaves gh and its extension child running');
  const recordPath = join(dir, 'state', 'fabraik-merge-watch', `${RECORD_KEY}.json`);
  const record = JSON.parse(readFileSync(recordPath, 'utf8'));
  assert.deepEqual([record.launcher.pid, record.forwarder.pid], [crashed.ghPid, crashed.extensionPid], 'the record names gh and its extension child');
  writeFileSync(recordPath, JSON.stringify({ ...record, forwarder: { ...record.forwarder, started: 'Thu Jan  1 00:00:00 1970' }, hookId: null }));
  const recovering = runRoute(t, 'stop', 'connects', dir);
  assert.equal(recovering.lastOut, unprovedHook(WIRE_HOOK_ID), recovering.stderr);
  assert.equal(recovering.status, 1, recovering.stderr);
  assert.equal(waitGone(crashed.ghPid), true, 'the launcher whose identity matches is ended');
  assert.equal(isAlive(crashed.extensionPid), true, 'the forwarder whose creation time differs is left running');
});

// The command waits on checks that stay pending; once it has made its first pull request read, which comes after the
// forward's notice, it is sent SIGTERM.
test('a stopped watch ends its forwarder', { skip: process.platform === 'win32' ? 'Windows has no POSIX signal delivery to send SIGTERM with' : false }, async (t) => {
  const dir = writeScenario([CHECKS_RUNNING]);
  const recordPath = join(dir, 'state', 'fabraik-merge-watch', `${RECORD_KEY}.json`);
  const child = spawn(process.execPath, [CLI, '7'], {
    env: routeGh.env({ MERGE_WATCH_SCENARIO: dir, XDG_STATE_HOME: join(dir, 'state') }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  const pidIn = (name) => (existsSync(join(dir, name)) ? Number(readFileSync(join(dir, name), 'utf8')) : undefined);
  exitedBeforeSignal(t);
  t.after(() => {
    for (const pid of [child.pid, pidIn('extension-pid'), pidIn('gh-pid')]) if (pid !== undefined) killLeftover(pid);
    rmSync(dir, { recursive: true, force: true });
  });

  const viewed = () => readCalls(dir).some((call) => callKind(call) === 'view');
  for (let waited = 0; !viewed() && waited < 15_000; waited += 50) await delay(50);
  assert.ok(viewed(), `the watch made no pull request read: ${stdout}${stderr}`);
  child.kill('SIGTERM');
  const { code, signal } = await exited;

  assert.equal(code, 1, `the watch handles SIGTERM and exits 1 rather than dying of it (signal ${signal}): ${stdout}${stderr}`);
  assert.equal(stdout.trimEnd().split('\n').at(-1), 'stopped by SIGTERM');
  const reported = /merge watch made (\d+) gh calls: /.exec(stderr);
  assert.ok(reported, `the watch reports its gh call count: ${stderr}`);
  const invocations = readCalls(dir);
  assert.equal(Number(reported[1]), invocations.length, `the reported count includes every gh invocation, \`gh webhook forward\` among them: ${JSON.stringify(invocations)}`);
  const extensionPid = pidIn('extension-pid');
  assert.ok(Number.isInteger(extensionPid), 'the watch started its forwarder');
  assert.equal(waitGone(extensionPid), true, 'the extension child has ended');
  const hooksFile = join(dir, 'hooks.json');
  const liveHooks = (existsSync(hooksFile) ? JSON.parse(readFileSync(hooksFile, 'utf8')) : []).filter((hook) => isAlive(hook.holder));
  assert.deepEqual(liveHooks, [], 'no forwarding hook is left');
  assert.equal(existsSync(recordPath), false, 'the record is removed');
});

// ── a pinned job's merge watch ───────────────────────────────────────────────
// The expected outcomes come from the plan's frozen rule: a merge watch run from a job's workflow version, named by
// FABRAIK_WORKFLOW_ROOT, verifies that version before it dispatches, with drift allowed only for the exact one-argument
// cleanup `<n>`, which under drift clears a retained record and opens no new watch, and for a Codex job's queue status
// and withdrawal. The run starts from the snapshot of a real repository whose one commit holds this checkout's merge
// watch, its library, settings with the Herdr add-on on and the shared contracts of both runtimes, the delivery-lane
// contract and each Codex contract the library lacks synthetic ones since an install without that add-on or runtime has
// none, in a job worktree, over the fake gh, with or without a crashed watch's record retained in its state directory.

const CODE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const withoutClaude = !presentRuntimes(CODE_ROOT).includes('claude') && 'the settings file names no claude runtime';
const SHARED_PIN = 'scripts/lib/workflow-pin.mjs';
const SHARED_LANE = 'scripts/lib/delivery-lane-contract.test.mjs';
const CODEX_HOOKS = '.codex/hooks.json';
const CLAUDE_SETTINGS = '.claude/settings.json';
const CODEX_THREAD = '123e4567-e89b-42d3-a456-426614174000';

const gitIn = (cwd, args) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
};

// Gives back the write bits a read-only snapshot took, so a case can damage it or the fixture can be removed.
const unlock = (path) => {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  chmodSync(path, (stat.mode & 0o7777) | 0o200);
  if (stat.isDirectory()) for (const name of readdirSync(path)) unlock(join(path, name));
};

// Writes a synthetic file for each shared contract of a Codex job that `root` lacks.
const writeCodexContracts = (root) => {
  for (const path of CODEX_SHARED_CONTRACTS.filter((contract) => !existsSync(join(root, contract)))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${path}\n`);
  }
};

function pinnedWatch(t) {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'pinned-watch-')));
  t.after(() => {
    unlock(repo);
    rmSync(repo, { recursive: true, force: true });
  });
  const library = readdirSync(join(CODE_ROOT, 'scripts/lib')).filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'));
  for (const path of ['.claude/settings.json', 'scripts/merge-watch.mjs', ...library.map((name) => `scripts/lib/${name}`), ...(existsSync(join(CODE_ROOT, '.agents/card-kinds.json')) ? ['.agents/card-kinds.json'] : [])]) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    copyFileSync(join(CODE_ROOT, path), join(repo, path));
  }
  writeFileSync(join(repo, SHARED_LANE), '// The fixture delivery-lane contract.\n');
  writeCodexContracts(repo);
  mkdirSync(join(repo, '.agents'), { recursive: true });
  writeFileSync(join(repo, '.agents/factory-settings.json'), '{"version":1,"herdr":true}\n');
  gitIn(repo, ['init', '-q', '-b', 'main']);
  gitIn(repo, ['add', '-A']);
  gitIn(repo, ['-c', 'user.email=test@test.dev', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'workflow']);
  const commit = gitIn(repo, ['rev-parse', 'HEAD']);
  const worktree = join(repo, '.claude/worktrees/job');
  gitIn(repo, ['worktree', 'add', '-q', '-b', 'job/7', worktree]);
  const log = t.mock.method(console, 'log', () => {});
  repairWorkflowSnapshot({ cwd: repo, commit });
  log.mock.restore();
  return { repo, worktree, root: join(workflowStore(repo), commit) };
}

// An open draft pull request: a full watch of it waits, so only a run that opens no watch ends on it.
const OPEN_DRAFT = { view: view('OPEN', 'DRAFT'), checks: UNREPORTED, runs: NO_RUNS };

const PINNED_TERMINAL = 't7';
// The stand-in `hc` is a POSIX shell script, and Windows starts no such file by the name `hc`.
const withoutStandInHc = process.platform === 'win32' && 'the stand-in hc is a POSIX shell script on a colon-separated PATH';

// Herdr's live record of the pinned job's terminal, launched as a Codex or a Claude Code job of the workflow version at `root`.
const jobRecord = (root, runtime) => ({
  address: PINNED_TERMINAL, state: 'live',
  argv: ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-01-01T00:00:00Z', 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${root}`,
    ...(runtime === 'codex' ? ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input'] : ['claude', '--permission-mode', 'auto'])],
  labels: { 'fabraik.role': 'job', ...(runtime === 'codex' ? { 'fabraik.runtime': 'codex' } : {}) },
});

// Runs the snapshot's merge watch with `args` in the job worktree over the scenario in `dir`, with the Codex thread `thread`
// where one is given. With `terminal` the run is in a Herdr terminal whose record is that runtime's job record, is `bare`,
// naming no runtime, or cannot be read; a stand-in `hc` first on the PATH answers for it. Without one the run names no terminal.
/** @typedef {{ thread?: string, terminal?: 'codex' | 'claude' | 'bare' | 'unreadable' }} PinnedJob */
/** @param {{ root: string, worktree: string }} pin @param {string} dir @param {string[]} args @param {PinnedJob} [job] */
const pinnedRun = (pin, dir, args, { thread = '', terminal } = {}) => {
  const bin = join(dir, 'bin');
  if (terminal) {
    const record = join(dir, 'terminal.json');
    mkdirSync(bin);
    if (terminal !== 'unreadable') {
      writeFileSync(record, JSON.stringify(terminal === 'bare' ? { ...jobRecord(pin.root, 'codex'), argv: ['/opt/codex'], labels: {} } : jobRecord(pin.root, terminal)));
    }
    writeFileSync(join(bin, 'hc'), `#!/bin/sh\n[ "$*" = 'get ${PINNED_TERMINAL} --json' ] || exit 9\nexec cat '${record}'\n`, { mode: 0o755 });
  }
  return spawnSync(process.execPath, [join(pin.root, 'scripts/merge-watch.mjs'), ...args], {
    cwd: pin.worktree,
    encoding: 'utf8',
    timeout: 30_000,
    env: routeGh.env({
      MERGE_WATCH_SCENARIO: dir, XDG_STATE_HOME: join(dir, 'state'), FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pin.root,
      CODEX_THREAD_ID: thread, ...(terminal ? { HC_TERMINAL_ID: PINNED_TERMINAL, PATH: `${bin}:${process.env.PATH}` } : {}),
    }, thread ? [] : ['CODEX_THREAD_ID']),
  });
};

// Runs `node <root>/scripts/merge-watch.mjs 7` in the job worktree over the pull request `steps`, by default with a
// crashed watch's record retained: whether it ended, its exit status, its output, its gh calls, its forwarding launches,
// whether a record is left and whether it is the retained one with its bytes.
/** @param {{ root: string, worktree: string }} pin @param {{ steps?: object[], retain?: boolean } & PinnedJob} [options] */
function pinnedCleanup(pin, { steps = [MERGED], retain = true, ...job } = {}) {
  const dir = writeScenario(steps);
  const stateDir = join(dir, 'state', 'fabraik-merge-watch');
  const recordPath = join(stateDir, `${RECORD_KEY}.json`);
  const retained = JSON.stringify(crashedRecord({ launcher: null, forwarder: null, hookId: null }));
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  if (retain) writeFileSync(recordPath, retained, { mode: 0o600 });
  const run = pinnedRun(pin, dir, ['7'], job);
  const calls = readCalls(dir);
  const result = {
    ended: run.error === undefined,
    status: run.status,
    output: `${run.stdout}${run.stderr}`,
    calls,
    forwards: calls.filter((call) => call[0] === 'webhook').length,
    recordLeft: existsSync(recordPath),
    recordKept: existsSync(recordPath) && readFileSync(recordPath, 'utf8') === retained,
  };
  rmSync(dir, { recursive: true, force: true });
  return result;
}

test('ANTI-REGRESSION: delivery stops on a changed or drifted workflow version', { skip: withoutClaude }, (t) => {
  const pin = pinnedWatch(t);
  const watched = pinnedCleanup(pin);
  // The snapshot's copy of a shared contract, which the merge watch never loads, no longer matches the commit.
  const damaged = join(pin.root, SHARED_LANE);
  const intact = readFileSync(damaged);
  unlock(damaged);
  writeFileSync(damaged, Buffer.concat([intact, Buffer.from('// not the pinned contract\n')]));
  const refused = pinnedCleanup(pin);

  writeFileSync(damaged, intact);
  // An intact pin admits only the cleanup too: pinned jobs watch only through `<pr> --held-delivery`.
  const intactDraft = pinnedCleanup(pin, { steps: [OPEN_DRAFT] });
  // The integration checkout's copy of a shared contract moves on from the pinned commit.
  const contract = readFileSync(join(pin.repo, SHARED_PIN));
  writeFileSync(join(pin.repo, SHARED_PIN), Buffer.concat([contract, Buffer.from('// moved on\n')]));
  const drifted = pinnedCleanup(pin, { steps: [OPEN_DRAFT] });
  const driftedBare = pinnedCleanup(pin, { retain: false });
  // existing behaviour: a Codex job's cleanup stays open when a contract only its runtime shares moves on. Windows runs no
  // Codex job and no stand-in `hc`, so there the row is a Claude Code job's.
  writeFileSync(join(pin.repo, SHARED_PIN), contract);
  writeFileSync(join(pin.repo, CODEX_HOOKS), 'moved on\n');
  const driftedCodex = pinnedCleanup(pin, { steps: [OPEN_DRAFT], ...(withoutStandInHc ? {} : { thread: CODEX_THREAD, terminal: 'codex' }) });

  assert.deepEqual({
    'no drift': { ended: watched.ended, forwards: watched.forwards, recordLeft: watched.recordLeft },
    'no drift, a retained record and an open draft': { ended: intactDraft.ended, forwards: intactDraft.forwards, recordLeft: intactDraft.recordLeft },
    'corrupt snapshot': { refused: refused.status !== 0, namesTheDamage: refused.output.includes(damaged), ghCalls: refused.calls.length, recordKept: refused.recordKept },
    'drift, a retained record and an open draft': { ended: drifted.ended, forwards: drifted.forwards, recordLeft: drifted.recordLeft },
    'drift and no retained record': { ended: driftedBare.ended, forwards: driftedBare.forwards, recordLeft: driftedBare.recordLeft },
    'a Codex job, drift, a retained record and an open draft': { ended: driftedCodex.ended, forwards: driftedCodex.forwards, recordLeft: driftedCodex.recordLeft },
  }, {
    'no drift': { ended: true, forwards: 0, recordLeft: false },
    'no drift, a retained record and an open draft': { ended: true, forwards: 0, recordLeft: false },
    'corrupt snapshot': { refused: true, namesTheDamage: true, ghCalls: 0, recordKept: true },
    'drift, a retained record and an open draft': { ended: true, forwards: 0, recordLeft: false },
    'drift and no retained record': { ended: true, forwards: 0, recordLeft: false },
    'a Codex job, drift, a retained record and an open draft': { ended: true, forwards: 0, recordLeft: false },
  }, [watched.output, refused.output, intactDraft.output, drifted.output, driftedBare.output, driftedCodex.output].join('\n---\n'));
});

// The in-process delivery world is a Herdr add-on file, so an install with the add-on off skips the Home delivery cases.
const withoutHerdr = !existsSync(join(CODE_ROOT, 'scripts/lib/coordinator-fixtures.mjs')) && 'the Herdr add-on is not installed';

const DELIVERED_HEAD = 'a721703df82011ab072e6293942e7d79eb4f4065';
const DRAFT = ['--draft', 'job/7'];
const ARM = ['--delivery-pr', '41', DELIVERED_HEAD, '--arm'];
const WITHDRAW = ['--queue-withdraw', '41', DELIVERED_HEAD, 'MQE_queue_alpha'];

// Runs `args` as the pinned job `job` while the integration checkout's copy of `path`, where one is given, has moved on, for the
// Claude Code settings in their hooks alone: whether it was refused at the entry, which cause the output names, the changed
// `path` or the unshown runtime, whether the delivery's own refusal ended it, and its gh calls.
/** @param {{ repo: string, root: string, worktree: string }} pin @param {string[]} args @param {{ path?: string } & PinnedJob} job */
function pinnedEntry(pin, args, { path, ...job }) {
  const moved = path && join(pin.repo, path);
  const contract = moved ? readFileSync(moved, 'utf8') : '';
  if (moved) writeFileSync(moved, path === CLAUDE_SETTINGS ? JSON.stringify({ ...JSON.parse(contract), hooks: {} }) : `${contract}\n// moved on\n`);
  const dir = writeScenario([MERGED]);
  try {
    const { status, stdout, stderr } = pinnedRun(pin, dir, args, job);
    const output = `${stdout}${stderr}`.trimEnd();
    return {
      status,
      refusedAtEntry: output.includes('merge watch refused:'),
      cause: path !== undefined && output.includes(path) ? 'the changed contract'
        : output.includes('does not show whether the job runs Codex or Claude Code') ? 'the unshown runtime' : undefined,
      endsInDelivery: output.endsWith('Herdr could not verify the live job generation.'),
      ghCalls: readCalls(dir),
    };
  } finally {
    if (moved) writeFileSync(moved, contract);
    rmSync(dir, { recursive: true, force: true });
  }
}

const REFUSED_AT_ENTRY = { status: 1, refusedAtEntry: true, cause: 'the changed contract', endsInDelivery: false, ghCalls: [] };

// new behaviour. Oracle: card #25's criterion that a Codex job may still withdraw after a contract changed, while every
// other delivery form is refused at the entry. The Codex job's stand-in record holds only what tells its runtime, so the
// delivery behind the entry refuses the withdrawal with its own sentence and calls no gh.
// Recurring cost: one Git repository with a worktree and a snapshot, and three Node starts.
test('ANTI-REGRESSION: 25 the installed merge watch lets a drifted Codex job reach queue withdrawal and nothing else', {
  skip: (process.platform !== 'linux' && 'only a Claude Code job delivers off Linux') || withoutClaude || withoutHerdr,
}, (t) => {
  const pin = pinnedWatch(t);
  /** @type {{ thread: string, terminal: 'codex' }} */
  const codex = { thread: CODEX_THREAD, terminal: 'codex' };
  assert.deepEqual({
    'queue withdrawal': pinnedEntry(pin, WITHDRAW, { ...codex, path: SHARED_PIN }),
    'queue submit': pinnedEntry(pin, ['--queue-submit', '41', DELIVERED_HEAD], { ...codex, path: SHARED_PIN }),
    'readiness, only the Codex hooks changed': pinnedEntry(pin, ['--delivery-ready', '1'], { ...codex, path: CODEX_HOOKS }),
  }, {
    'queue withdrawal': { status: 1, refusedAtEntry: false, cause: undefined, endsInDelivery: true, ghCalls: [] },
    'queue submit': REFUSED_AT_ENTRY,
    'readiness, only the Codex hooks changed': REFUSED_AT_ENTRY,
  });
});

// new behaviour. Oracle: card #25's rule that each job is held to its own runtime's shared contracts, the runtime being the one
// Herdr records for its terminal: an inherited or missing CODEX_THREAD_ID changes no answer, and where the record does not
// show the runtime, because it cannot be read or names none, nothing but the cleanup runs. The cleanup needs no readable record,
// for a thread's job too, so a stopped Codex job can still clean its retained watch while Herdr is out; with none retained, as
// here, it ends on its own line and exit 1. An unshown runtime is the refusal's cause whatever contract changed.
// Recurring cost: one Git repository with a worktree and a snapshot, and eight Node starts.
test("ANTI-REGRESSION: 25 the installed merge watch takes a job's runtime from Herdr's record, not from CODEX_THREAD_ID", {
  skip: withoutClaude || withoutHerdr || withoutStandInHc,
}, (t) => {
  const pin = pinnedWatch(t);
  /** @type {{ thread: string, terminal: 'claude' }} */
  const claude = { thread: CODEX_THREAD, terminal: 'claude' };
  assert.deepEqual({
    "a Claude Code job's draft wait, only its hooks changed": pinnedEntry(pin, DRAFT, { ...claude, path: CLAUDE_SETTINGS }),
    "a Claude Code job's arming, nothing changed": pinnedEntry(pin, ARM, claude),
    "a Claude Code job's queue withdrawal": pinnedEntry(pin, WITHDRAW, { ...claude, path: SHARED_PIN }),
    "a Codex job's draft wait without its thread, only the Codex hooks changed": pinnedEntry(pin, DRAFT, { terminal: 'codex', path: CODEX_HOOKS }),
    'a thread with an unreadable record, only the Claude hooks changed': pinnedEntry(pin, DRAFT, { thread: CODEX_THREAD, terminal: 'unreadable', path: CLAUDE_SETTINGS }),
    'an unreadable record without a thread, only the Codex hooks changed': pinnedEntry(pin, DRAFT, { terminal: 'unreadable', path: CODEX_HOOKS }),
    'a record that names no runtime, only the Codex hooks changed': pinnedEntry(pin, DRAFT, { thread: CODEX_THREAD, terminal: 'bare', path: CODEX_HOOKS }),
    "a thread's cleanup with an unreadable record": pinnedEntry(pin, ['41'], { thread: CODEX_THREAD, terminal: 'unreadable' }),
  }, {
    "a Claude Code job's draft wait, only its hooks changed": REFUSED_AT_ENTRY,
    "a Claude Code job's arming, nothing changed": { status: 1, refusedAtEntry: false, cause: undefined, endsInDelivery: true, ghCalls: [] },
    "a Claude Code job's queue withdrawal": REFUSED_AT_ENTRY,
    "a Codex job's draft wait without its thread, only the Codex hooks changed": REFUSED_AT_ENTRY,
    'a thread with an unreadable record, only the Claude hooks changed': { ...REFUSED_AT_ENTRY, cause: 'the unshown runtime' },
    'an unreadable record without a thread, only the Codex hooks changed': { ...REFUSED_AT_ENTRY, cause: 'the unshown runtime' },
    'a record that names no runtime, only the Codex hooks changed': { ...REFUSED_AT_ENTRY, cause: 'the unshown runtime' },
    "a thread's cleanup with an unreadable record": { status: 1, refusedAtEntry: false, cause: undefined, endsInDelivery: false, ghCalls: [['api', 'repos/{owner}/{repo}']] },
  });
});

const homeDeliverySkip = { skip: (process.platform !== 'linux' && 'requires Linux /proc process identity') || withoutHerdr };
// A Home that enrols `enrolled` with card 5's worktree at worktrees/enrolled/job-5, an unlisted clone's worktree for
// card 6, the Home's pin of its main, and the delivery world its Claude and Codex jobs run in; `ghCalls` records each gh call.
async function homeDelivery(t) {
  const { deliveryWorld, settingsText } = await import('./coordinator-fixtures.mjs');
  const repository = 'enrolled-owner/enrolled';
  const origin = `https://github.com/${repository}.git`;
  const repositoryId = 'R_enrolled';
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'home-delivery-')));
  t.after(() => {
    unlock(scratch);
    rmSync(scratch, { recursive: true, force: true });
  });
  const commitAll = (cwd, message) => {
    gitIn(cwd, ['add', '-A']);
    gitIn(cwd, ['-c', 'user.email=test@test.dev', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message]);
    gitIn(cwd, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    return gitIn(cwd, ['rev-parse', 'HEAD']);
  };
  const write = (root, path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  // The Home: its fetched main turns the Herdr add-on on and holds the shared contracts, and its list binds the enrolled clone.
  const home = join(scratch, 'home');
  gitIn(scratch, ['init', '-q', '-b', 'main', home]);
  write(home, '.agents/factory-settings.json', settingsText());
  write(home, '.claude/settings.json', '{"hooks":{}}\n');
  write(home, SHARED_PIN, '// pin\n');
  write(home, SHARED_LANE, '// lane\n');
  writeCodexContracts(home);
  const homeMain = commitAll(home, 'Home workflow');
  write(home, '.agents/home-projects.json', JSON.stringify({ projects: [{ name: 'enrolled', path: join(home, 'projects', 'enrolled'), repository,
    repositoryId, board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  // A clone whose fetched main holds no settings file, with card `card`'s worktree at the Home's worktrees/enrolled/job-<card>.
  const clone = (folder, card) => {
    gitIn(scratch, ['init', '-q', '-b', 'main', folder]);
    write(folder, 'notes.txt', `${folder}\n`);
    commitAll(folder, 'Product');
    gitIn(folder, ['remote', 'add', 'origin', origin]);
    const worktree = join(home, 'worktrees', 'enrolled', `job-${card}`);
    mkdirSync(dirname(worktree), { recursive: true });
    gitIn(folder, ['worktree', 'add', '-q', '-b', `job/${card}`, worktree]);
    return worktree;
  };
  const worktree = clone(join(home, 'projects', 'enrolled'), 5);
  const foreignWorktree = clone(join(scratch, 'other'), 6);
  const log = t.mock.method(console, 'log', () => {});
  repairWorkflowSnapshot({ cwd: home, commit: homeMain });
  log.mock.restore();
  const homePin = join(workflowStore(home), homeMain);

  const world = deliveryWorld(t);
  const lane = join(world.lockRoot, createHash('sha256').update(repositoryId).digest('hex'));
  /** @type {string[][]} */
  const ghCalls = [];
  const ghExec = (args) => {
    ghCalls.push(args);
    if (args[0] === 'repo') {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin]);
      return JSON.stringify({ id: repositoryId, nameWithOwner: repository, defaultBranchRef: { name: 'main' } });
    }
    assert.deepEqual(args, ['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/rules/branches/main']);
    return JSON.stringify([[]]);
  };
  // Card `card`'s live Claude job launched at the Home root, labelled with the Home's pinned commit and the enrolled
  // repository ID, whose delivery runs in `folder` with the scratch script's environment and Git and gh of its own.
  const homeJob = (card, folder, address = `t${card}`) => {
    const job = world.job(card, { address });
    Object.assign(job.terminal, { cwd: home, foreground: { name: 'claude', cwd: home } });
    Object.assign(job.terminal.labels, { 'fabraik.workflow': homeMain, 'fabraik.repository': repositoryId });
    const overrides = { cwd: folder, root: undefined, gitExec: undefined, ghExec, env: { HC_TERMINAL_ID: address, FABRAIK_COORDINATED_JOB: '1',
      FABRAIK_WORKFLOW_ROOT: homePin, GH_HOST: 'github.com', GH_REPO: `github.com/${repository}`, PRE_APPROVED_RUN_REPO: repositoryId } };
    return { job, run: (args, extra = {}) => job.run(args, { ...overrides, ...extra }),
      go: (args, extra = {}) => job.go(args, { ...overrides, ...extra }) };
  };
  // Card `card`'s live Codex job launched at the Home root under the Home's pin, whose version 2 bind record at the Home
  // binds it to the enrolled clone, the clone's space spenrolled and its tab tbjob5, where the native roster lists it.
  // `moveTo` moves that roster entry to another tab, labels unchanged; `run` takes extra delivery environment.
  const enrolledClone = join(home, 'projects', 'enrolled');
  const codexJob = (card, folder, address) => {
    const thread = '019b2c3d-4e5f-7a6b-8c9d-0e1f2a3b4c5d';
    const job = world.job(card, { address, codex: true, thread });
    job.terminal.cwd = home;
    Object.assign(job.terminal.labels, { 'fabraik.workflow': homeMain, 'fabraik.repository': repositoryId });
    const binding = { version: 2, root: home, projectRoot: enrolledClone, repositoryId, card, runStart: job.terminal.labels['fabraik.runstart'],
      terminalAddress: address, terminalCreatedMs: job.terminal.created_ms, parentAddress: job.terminal.parent, threadId: thread,
      spaceId: 'spenrolled', tabId: 'tbjob5', workflow: homeMain };
    let placed = 'tbjob5';
    const tab = (id, name) => ({ id, name, terminals: placed === id ? [{ terminal: address }] : [] });
    const herdrApp = async (args) => {
      assert.deepEqual(args, ['ls']);
      return { code: 0, stderr: '', stdout: JSON.stringify({ spaces: [
        { id: 'sphome', name: 'home', folder: home, machine: null, tabs: [] },
        { id: 'spenrolled', name: 'enrolled', folder: enrolledClone, machine: null, tabs: [tab('tbjob5', `job ${card}`), tab('tbjob9', 'job 9')] },
      ] }) };
    };
    // The host keeps the bind record at the Home root alone.
    const readLiveCodexBinding = async ({ root }) => {
      if (root !== home) throw new Error(`Codex bind record could not be read: none at ${root}`);
      return binding;
    };
    const overrides = (extra) => ({ cwd: folder, root: undefined, gitExec: undefined, ghExec, herdrApp, readLiveCodexBinding,
      env: { HC_TERMINAL_ID: address, CODEX_THREAD_ID: thread, FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: homePin, GH_HOST: 'github.com',
        GH_REPO: `github.com/${repository}`, PRE_APPROVED_RUN_REPO: repositoryId, ...extra } });
    return { job, run: (args, extra = {}) => job.run(args, overrides(extra)), go: (args, extra = {}) => job.go(args, overrides(extra)),
      moveTo: (id) => { placed = id; }, binding };
  };
  return { home, repositoryId, worktree, foreignWorktree, world, lane, homeJob, codexJob, ghCalls };
}
const said = (job) => job.output.join('\n');

// new behaviour: a Home job's Claude stays at the Home root and its workflow is the Home's, so its pinned delivery forms,
// run in its product worktree as home-job.md's scratch script runs them, verify the Home's pin and read the Home's policy.
test("ANTI-REGRESSION: a Home job's pinned delivery forms, run from its product worktree under the Home pin, route and reserve on Home policy with no product settings, and hold on a drifted Home pin",
  homeDeliverySkip, async (t) => {
  const { home, worktree, foreignWorktree, world, lane, homeJob } = await homeDelivery(t);
  const delivering = homeJob(5, worktree);
  assert.equal(await delivering.run(['--delivery-route']), 0, said(delivering.job));
  assert.equal(delivering.job.output.at(-1), 'reserved', said(delivering.job));

  // The Home checkout's copy of a shared contract moves on from the pinned commit: the reservation stops before the lane.
  const contract = readFileSync(join(home, SHARED_PIN));
  writeFileSync(join(home, SHARED_PIN), Buffer.concat([contract, Buffer.from('// moved on\n')]));
  assert.equal(await delivering.run(['--hold-delivery']), 1, said(delivering.job));
  assert.ok(delivering.job.output.at(-1)?.startsWith('Delivery stopped: ') && delivering.job.output.at(-1)?.includes(SHARED_PIN), said(delivering.job));
  assert.equal(existsSync(lane), false, said(delivering.job));
  writeFileSync(join(home, SHARED_PIN), contract);

  const hold = delivering.go(['--hold-delivery']);
  await world.observed(() => hold.done || world.sleeping(delivering.job));
  const reserved = { done: hold.done, lane: existsSync(lane), lock: existsSync(join(lane, 'delivery.lock')) };
  delivering.job.stop();
  assert.deepEqual({ ...reserved, status: await hold.result }, { done: false, lane: true, lock: true, status: 0 }, said(delivering.job));

  // Refused: the job's Claude in the clone's worktree rather than at the Home root, and a worktree of a clone the Home does not list.
  const inClone = homeJob(5, worktree, 't15');
  inClone.job.terminal.foreground = { name: 'claude', cwd: worktree };
  assert.equal(await inClone.run(['--delivery-route']), 1, said(inClone.job));
  assert.equal(inClone.job.output.at(-1), 'hold', said(inClone.job));
  const foreign = homeJob(6, foreignWorktree);
  assert.equal(await foreign.run(['--delivery-route']), 1, said(foreign.job));
  assert.equal(foreign.job.output.at(-1), 'hold', said(foreign.job));
});

// new behaviour: the Home launch always records an enrolled job's repository on its Herdr record, so a record with no
// such label binds no Home entry, whatever its delivery environment names.
test("ANTI-REGRESSION: a Home job's delivery with no fabraik.repository label is refused even when PRE_APPROVED_RUN_REPO names the entry",
  homeDeliverySkip, async (t) => {
  const { repositoryId, worktree, lane, homeJob } = await homeDelivery(t);
  const unlabelled = homeJob(5, worktree);
  delete unlabelled.job.terminal.labels['fabraik.repository'];
  const status = await unlabelled.run(['--delivery-route']);
  assert.deepEqual({ status, route: unlabelled.job.output.at(-1), lane: existsSync(lane), delivery: unlabelled.job.history() },
    { status: 1, route: 'hold', lane: false, delivery: [] }, `PRE_APPROVED_RUN_REPO=${repositoryId}\n${said(unlabelled.job)}`);

  // Control: the same job carrying its label routes and reserves.
  const labelled = homeJob(5, worktree, 't25');
  assert.equal(await labelled.run(['--delivery-route']), 0, said(labelled.job));
  assert.equal(labelled.job.output.at(-1), 'reserved', said(labelled.job));
});

// existing behaviour: a job whose Home no longer marks its entry coordinated stops before any delivery step: the route
// holds with the unavailable cause, and the hold form reads the clone as a checkout with the Herdr add-on off. Oracle:
// the card #821 plan's delivery recipe. Recurring cost: one disposable delivery Home per subtest, no network.
test('ANTI-REGRESSION: a Home job its Home refuses stops at the delivery preflight in both forms', homeDeliverySkip, async (t) => {
  // One job of a Home that refuses its entry, with the log and error lines kept apart.
  const refusedJob = async (t) => {
    const { home, worktree, world, lane, homeJob } = await homeDelivery(t);
    const list = join(home, '.agents', 'home-projects.json');
    const [{ coordinated: _coordinated, ...entry }] = JSON.parse(readFileSync(list, 'utf8')).projects;
    writeFileSync(list, JSON.stringify({ projects: [entry] }));
    const logs = [];
    const errors = [];
    const extra = { output: { log: (line) => logs.push(line), error: (line) => errors.push(line) } };
    return { delivering: homeJob(5, worktree), extra, logs, errors, world, lane };
  };

  await t.test('the route form', async (t) => {
    const { delivering, extra, logs, errors, lane } = await refusedJob(t);
    const status = await delivering.run(['--delivery-route'], extra);
    assert.deepEqual({ status, logs, errors, lane: existsSync(lane) },
      { status: 1, logs: ['hold'], errors: ['Herdr delivery is unavailable in this checkout.'], lane: false });
  });

  await t.test('the hold form', async (t) => {
    const { delivering, extra, logs, errors, world, lane } = await refusedJob(t);
    const held = delivering.go(['--hold-delivery'], extra);
    await world.observed(() => held.done || world.sleeping(delivering.job));
    if (!held.done) {
      delivering.job.stop();
      await held.result;
      assert.fail(`the delivery hold started instead of stopping\n${logs.join('\n')}\n${errors.join('\n')}`);
    }
    assert.deepEqual({ status: await held.result, logs, errors, lane: existsSync(lane) },
      { status: 3, logs: ['Herdr delivery is unavailable: the Herdr add-on is off.'], errors: [], lane: false });
  });
});

// new behaviour: an enrolled project's Codex job launches at the Home root and binds there, so its delivery gate holds
// only on that launch folder, its version 2 Home binding, its native roster tab and the Home pin the binding records,
// and refuses anything else before the lane exists. The valid hold runs last because it leaves the lane in place.
test("ANTI-REGRESSION: an enrolled Codex job's delivery gate holds on its Home binding, placement and pin, and refuses a product-root launch, a moved tab, a drifted pin and another valid snapshot",
  homeDeliverySkip, async (t) => {
  const { home, worktree, world, lane, codexJob, ghCalls } = await homeDelivery(t);
  const mismatch = 'Delivery stopped: the native job does not match its registered physical worktree.';
  // A refusal that is lost lets the hold start and sleep; it is stopped and fails the row by assertion instead of hanging.
  const hold = async (job, env, args = ['--hold-delivery']) => {
    const held = job.go(args, env);
    await world.observed(() => held.done || world.sleeping(job.job));
    if (!held.done) {
      job.job.stop();
      await held.result;
      assert.fail(`the delivery hold started instead of refusing\n${said(job.job)}`);
    }
    return { status: await held.result, line: job.job.output.at(-1), lane: existsSync(lane) };
  };

  await t.test('a launch at the product clone rather than the Home root', async () => {
    const job = codexJob(5, worktree, 't51');
    job.job.terminal.cwd = join(home, 'projects', 'enrolled');
    assert.deepEqual(await hold(job), { status: 1, line: mismatch, lane: false }, said(job.job));
  });

  await t.test('the roster entry moved to another tab with its labels unchanged', async () => {
    const job = codexJob(5, worktree, 't52');
    job.moveTo('tbjob9');
    assert.deepEqual(await hold(job),
      { status: 1, line: 'Delivery stopped: the Codex job at t52 is not listed once in its bound tab tbjob5 of space spenrolled', lane: false },
      said(job.job));
  });

  await t.test('a drifted Home pin', async () => {
    const job = codexJob(5, worktree, 't53');
    const contract = readFileSync(join(home, SHARED_PIN));
    writeFileSync(join(home, SHARED_PIN), Buffer.concat([contract, Buffer.from('// moved on\n')]));
    const { line, ...refused } = await hold(job);
    writeFileSync(join(home, SHARED_PIN), contract);
    assert.deepEqual({ ...refused, namesTheDrift: line?.startsWith('Delivery stopped: ') && line.includes(SHARED_PIN) },
      { status: 1, lane: false, namesTheDrift: true }, said(job.job));
  });

  await t.test('the hold without the coordinated-job mark is refused', async () => {
    const job = codexJob(5, worktree, 't59');
    // A lost refusal reserves the lane before it fails; it is removed so the later rows still start without one.
    try {
      const { line, ...refused } = await hold(job, { FABRAIK_COORDINATED_JOB: undefined });
      assert.deepEqual({ ...refused, stopped: line?.startsWith('Delivery stopped: ') }, { status: 1, lane: false, stopped: true }, said(job.job));
      assert.ok(line.includes("a home's Codex job delivers only as a coordinated job."), line);
    } finally {
      if (existsSync(lane)) {
        unlock(lane);
        rmSync(lane, { recursive: true, force: true });
      }
    }
  });

  await t.test('the route form on the valid pin routes', async () => {
    const job = codexJob(5, worktree, 't62');
    const status = await job.run(['--delivery-route']);
    assert.deepEqual({ status, verdict: job.job.output.at(-1), lane: existsSync(lane) },
      { status: 0, verdict: 'reserved', lane: false }, said(job.job));
  });

  await t.test('the route form with a drifted pin holds', async () => {
    const job = codexJob(5, worktree, 't60');
    const contract = readFileSync(join(home, SHARED_PIN));
    writeFileSync(join(home, SHARED_PIN), Buffer.concat([contract, Buffer.from('// moved on\n')]));
    const status = await job.run(['--delivery-route']);
    writeFileSync(join(home, SHARED_PIN), contract);
    assert.deepEqual({ status, output: job.job.output, lane: existsSync(lane) },
      { status: 1, output: ['The live job or its origin repository could not be verified.', 'hold'], lane: false }, said(job.job));
  });

  await t.test('FABRAIK_WORKFLOW_ROOT naming a second valid Home snapshot whose shared files match', async () => {
    writeFileSync(join(home, 'notes.txt'), 'A Home change outside the shared contracts.\n');
    gitIn(home, ['add', 'notes.txt']);
    gitIn(home, ['-c', 'user.email=test@test.dev', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Home notes']);
    const second = gitIn(home, ['rev-parse', 'HEAD']);
    const log = t.mock.method(console, 'log', () => {});
    repairWorkflowSnapshot({ cwd: home, commit: second });
    log.mock.restore();
    const job = codexJob(5, worktree, 't54');
    const { line, ...refused } = await hold(job, { FABRAIK_WORKFLOW_ROOT: join(workflowStore(home), second) });
    assert.deepEqual({ ...refused, stopped: line?.startsWith('Delivery stopped: '), launchRefusal: line === mismatch },
      { status: 1, lane: false, stopped: true, launchRefusal: false }, said(job.job));
  });

  await t.test('queue submission with another valid snapshot is refused', async () => {
    const second = gitIn(home, ['rev-parse', 'HEAD']);
    const job = codexJob(5, worktree, 't61');
    const calls = ghCalls.length;
    const status = await job.run(['--queue-submit', '1', gitIn(worktree, ['rev-parse', 'HEAD'])], { FABRAIK_WORKFLOW_ROOT: join(workflowStore(home), second) });
    const line = job.job.output.at(-1);
    // A refusal before the queue issues no merge-queue request, read or write; the origin lookup is the one gh call it may make.
    assert.deepEqual({ status, stopped: line?.startsWith('Delivery stopped: '), queueRequests: ghCalls.slice(calls).filter(([tool]) => tool !== 'repo') },
      { status: 1, stopped: true, queueRequests: [] }, said(job.job));
  });

  await t.test('a Home launch labelled with another repository', async () => {
    const job = codexJob(5, worktree, 't56');
    job.job.terminal.labels['fabraik.repository'] = 'R_other';
    assert.deepEqual(await hold(job), { status: 1, line: mismatch, lane: false }, said(job.job));
  });

  await t.test('a live binding whose projectRoot is another project', async () => {
    const job = codexJob(5, worktree, 't57');
    job.binding.projectRoot = join(home, 'worktrees');
    assert.deepEqual(await hold(job),
      { status: 1, line: 'Delivery stopped: the live Codex binding does not match the delivery job.', lane: false }, said(job.job));
  });

  await t.test('the moved tab is refused in the ready form too', async () => {
    const job = codexJob(5, worktree, 't58');
    job.moveTo('tbjob9');
    assert.deepEqual(await hold(job, undefined, ['--delivery-ready', '1']),
      { status: 1, line: 'Delivery stopped: the Codex job at t58 is not listed once in its bound tab tbjob5 of space spenrolled', lane: false },
      said(job.job));
  });

  await t.test('the valid Home-launched job holds', async () => {
    const job = codexJob(5, worktree, 't55');
    const held = job.go(['--hold-delivery']);
    await world.observed(() => held.done || world.sleeping(job.job));
    const reserved = { done: held.done, lane: existsSync(lane), lock: existsSync(join(lane, 'delivery.lock')) };
    job.job.stop();
    assert.deepEqual({ ...reserved, status: await held.result }, { done: false, lane: true, lock: true, status: 0 }, said(job.job));
  });
});

// new behaviour: the delivery route's standard output is always exactly one line, so a failure before its route branch
// prints `hold` with one fixed sentence and never the refusal it caught; wrong arity keeps its usage line under any pin.
test('ANTI-REGRESSION: the delivery route prints hold with a fixed sentence on every early failure', (t) => {
  const MARKER = 'SECRET-MARKER-98';
  const unverified = 'The live job or its origin repository could not be verified.';
  const unavailable = 'Herdr delivery is unavailable in this checkout.';
  // The refused pin names its workflow root, so a printed refusal would carry the marker.
  const refusedPin = { cwd: CODE_ROOT, env: { FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: join(tmpdir(), MARKER) } };
  const checkout = (settings) => {
    const dir = mkdtempSync(join(tmpdir(), 'delivery-route-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, '.agents'));
    writeFileSync(join(dir, '.agents/factory-settings.json'), JSON.stringify(settings));
    return { cwd: dir };
  };
  for (const [row, args, options, exit, stdout, stderr] of /** @type {[string, string[], { cwd: string, env?: object }, number, string, string][]} */ ([
    ['refused pin', ['--delivery-route'], refusedPin, 1, 'hold\n', `${unverified}\n`],
    ['malformed deliveryLane', ['--delivery-route'], checkout({ version: 1, herdr: true, deliveryLane: MARKER }), 1, 'hold\n', `${unavailable}\n`],
    ['Herdr add-on off', ['--delivery-route'], checkout({ version: 1, herdr: false }), 1, 'hold\n', `${unavailable}\n`],
    ['wrong arity under a refused pin', ['--delivery-route', 'extra'], refusedPin, 2, '', 'usage: node scripts/merge-watch.mjs --delivery-route\n'],
  ])) {
    const run = runCli(args, [MERGED], options);
    const condition = `${row}: exit ${run.status}, stdout ${JSON.stringify(run.stdout)}, stderr ${JSON.stringify(run.stderr)}`;
    assert.equal(run.status, exit, condition);
    assert.equal(run.stdout, stdout, condition);
    assert.equal(run.stderr, stderr, condition);
    assert.ok(!run.stdout.includes(MARKER) && !run.stderr.includes(MARKER), condition);
  }
});

// new behaviour: the delivery hold matcher accepts only the exact three-word `node scripts/merge-watch.mjs --hold-delivery` command.
test('ANTI-REGRESSION: only the exact three-word delivery hold command is a delivery hold', () => {
  for (const args of [
    'node /w/scripts/merge-watch.mjs --hold-delivery',
    '/usr/bin/node /w/scripts/merge-watch.mjs --hold-delivery',
    'node.exe C:/w/scripts/merge-watch.mjs --hold-delivery',
  ]) assert.equal(watchLib.isHoldDelivery(args), true, `accepted: ${args}`);
  for (const args of [
    'bash /w/scripts/merge-watch.mjs --hold-delivery',
    'nodejs /w/scripts/merge-watch.mjs --hold-delivery',
    'node /w/merge-watch.mjs --hold-delivery',
    'node /w/scripts/foo-merge-watch.mjs --hold-delivery',
    'node /w/scripts/merge-watch.mjs --hold-delivery extra',
    'sh -c node /w/scripts/merge-watch.mjs --hold-delivery',
    'node /w/scripts/merge-watch.mjs',
  ]) assert.equal(watchLib.isHoldDelivery(args), false, `rejected: ${args}`);
});

const identityOf = (overrides) => [0, JSON.stringify({ state: 'OPEN', isDraft: false, headRefOid: HEAD, baseRefName: 'trunk', ...overrides })];
const originReplying = (repository) => ({ url: ORIGIN.url, reply: [0, JSON.stringify({ id: 'R_origin', nameWithOwner: 'owner/repo', defaultBranchRef: { name: 'trunk' }, ...repository })] });
const IN_PROGRESS = { runs: runsReply(workflowRun(501, 'in_progress')), jobs: jobsReply(testJob({ status: 'in_progress', runner_name: 'runner-1' })) };

test('checks wait: a healthy run waits through partial reports past 15 and 25 minutes and ends 0, every read bound to origin', async () => {
  const partial = { ...IN_PROGRESS, checks: checks({ 'sweep-scope': 'skipping' }) };
  const run = await checksWait([
    ...Array.from({ length: 50 }, () => partial),
    { ...IN_PROGRESS, checks: checks({ test: 'pass' }) },
    { checks: CHECKS_PASSED },
    { checks: CHECKS_PASSED },
  ]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.equal(run.last, `required checks passed on ${HEAD}`);
  assert.equal(run.stoppedAt, 25.5 * MIN, 'the wait ends at the pass that sees both checks, 25 minutes 30 seconds in');
  assert.ok(run.callTimes.some((time) => time > 25 * MIN) && run.callTimes.some((time) => time > 15 * MIN && time < 25 * MIN), 'the wait read through 15 and 25 minutes');
  assert.equal(run.calls.filter((call) => callKind(call) === 'view').length, 53, 'one identity read per pass and the final one');
  assert.ok(run.calls.some((call) => call[0] === 'repo' && call[1] === 'view'), 'the repository is looked up from origin');
  for (const [index, env] of run.envs.entries()) {
    assert.equal(env?.GH_HOST, 'github.com', `gh ${run.calls[index].join(' ')} must run against github.com`);
    assert.equal(env?.GH_REPO, 'github.com/owner/repo', `gh ${run.calls[index].join(' ')} must be bound to the origin repository`);
  }
});

test('checks wait: a moved head, a draft, a closed pull request, or a base other than the default branch ends 1, on the first read or the final one', async () => {
  const first = async (identity, last) => {
    const run = await checksWait([{ identity, checks: CHECKS_PASSED }]);
    assert.equal(run.status, 1, run.lines.join('\n'));
    assert.equal(run.last, last);
  };
  await first(identityOf({ headRefOid: OTHER_HEAD }), `the pull request is no longer open at ${HEAD}: OPEN at ${OTHER_HEAD}`);
  await first(identityOf({ isDraft: true }), 'the pull request was returned to draft');
  await first(identityOf({ state: 'CLOSED' }), `the pull request is no longer open at ${HEAD}: CLOSED at ${HEAD}`);
  await first(identityOf({ baseRefName: 'release' }), 'the pull request base release is not the default branch trunk');
  const final = async (identity, last) => {
    const run = await checksWait([{ checks: CHECKS_PASSED }, { identity, checks: CHECKS_PASSED }]);
    assert.equal(run.status, 1, run.lines.join('\n'));
    assert.equal(run.last, last);
  };
  await final(identityOf({ headRefOid: OTHER_HEAD }), `the pull request is no longer open at ${HEAD}: OPEN at ${OTHER_HEAD}`);
  await final(identityOf({ baseRefName: 'release' }), 'the pull request base release is not the default branch trunk');
});

test('checks wait: origin, repository, identity and default-branch refusals stop before the reads they guard', async () => {
  const steps = [{ checks: CHECKS_PASSED }];
  const foreign = await checksWait(steps, { origin: { url: 'https://ghe.example.com/owner/repo.git', reply: ORIGIN.reply } });
  assert.equal(foreign.status, 1, foreign.lines.join('\n'));
  assert.deepEqual(foreign.calls, [], 'a host other than github.com is refused before any gh call');

  const unnamed = await checksWait(steps, { origin: { url: 'https://github.com/owner/.git', reply: ORIGIN.reply } });
  assert.equal(unnamed.status, 1, unnamed.lines.join('\n'));
  assert.equal(unnamed.last, 'the origin names no plain repository: owner/');
  assert.deepEqual(unnamed.calls, []);

  const secret = 'SECRET-MARKER-178';
  const disagreeing = await checksWait(steps, { env: { GH_REPO: `https://user:${secret}@github.com/other/repo` } });
  assert.equal(disagreeing.status, 1, disagreeing.lines.join('\n'));
  assert.equal(disagreeing.last, "GH_REPO does not name the origin's repository owner/repo");
  assert.deepEqual(disagreeing.calls, []);
  assert.ok(disagreeing.lines.every((line) => !line.includes(secret)), 'the GH_REPO value is never echoed');

  const renamed = await checksWait(steps, { origin: originReplying({ nameWithOwner: 'other/repo' }) });
  assert.equal(renamed.status, 1, renamed.lines.join('\n'));
  assert.equal(renamed.last, 'the origin owner/repo does not match the repository GitHub reports, other/repo');
  assert.ok(renamed.calls.every((call) => call[0] === 'repo'), 'no pull request read follows a mismatching repository');

  // A bound job waits only on the repository it is bound to: another id is refused before the required-set read.
  const boundElsewhere = await checksWait(steps, { env: { GH_HOST: 'ghe.example.com', PRE_APPROVED_RUN_REPO: 'R_other' } });
  assert.equal(boundElsewhere.status, 1, `a mismatched bound id reached the checks: ${boundElsewhere.lines.join('\n')}`);
  assert.equal(boundElsewhere.last, 'the origin owner/repo is not the repository this job is bound to');
  assert.ok(boundElsewhere.calls.every((call) => call[0] === 'repo'), 'no required-set or pull request read follows a mismatching bound id');
  const boundHere = await checksWait(steps, { env: { GH_HOST: 'ghe.example.com', PRE_APPROVED_RUN_REPO: 'R_origin' } });
  assert.equal(boundHere.status, 0, boundHere.lines.join('\n'));
  assert.equal(boundHere.last, `required checks passed on ${HEAD}`);

  const lookup = await checksWait(steps, { origin: { url: ORIGIN.url, reply: [1, 'boom'] } });
  assert.equal(lookup.status, 74, lookup.lines.join('\n'));

  const withoutBase = JSON.stringify({ state: 'OPEN', isDraft: false, headRefOid: HEAD });
  for (const identity of [[0, withoutBase], [0, 'not json'], [1, 'boom']]) {
    const run = await checksWait([{ identity, checks: CHECKS_PASSED }]);
    assert.equal(run.status, 74, `${identity[1]}: ${run.lines.join('\n')}`);
  }

  const branch = await checksWait(steps, { origin: originReplying({ defaultBranchRef: { name: 'release#notes' } }) });
  assert.equal(branch.status, 1, branch.lines.join('\n'));
  assert.equal(branch.last, 'the default branch "release#notes" is not one plain branch name');
  assert.ok(branch.calls.every((call) => !['branch', 'rules'].includes(callKind(call))), 'no branch or rules read follows an odd default branch');
});

test('checks wait: malformed forms, a future Ready time and a deadline over 45 minutes after Ready exit 2 before any read', async () => {
  const [ready, deadline] = [at(0), at(45)];
  const reads = [];
  const refuse = (args) => { reads.push(args); throw new Error('no read is allowed'); };
  for (const args of [
    ['--checks', '7'],
    ['--checks', '7', 'abc', ready, deadline],
    ['--checks', '0', HEAD, ready, deadline],
    ['--checks', '7', HEAD, deadline],
    ['--checks', '7', HEAD, ready, '2026-01-01T10:00:00+01:00'],
    ['--checks', '7', HEAD, ready, '2026-02-30T10:00:00Z'],
    ['--checks', '7', HEAD, ready, '2026-13-01T10:00:00Z'],
    ['--checks', '7', HEAD, ready, deadline, 'extra'],
  ]) {
    const lines = [];
    const output = { log: (line) => lines.push(line), error: (line) => lines.push(line) };
    const status = await main(args, { ghExec: refuse, gitExec: refuse, output, now: () => START_CLOCK, sleep: async () => {}, env: {} });
    assert.equal(status, 2, `${JSON.stringify(args)} must exit 2`);
    assert.equal(lines.at(-1), CHECKS_USAGE, `${JSON.stringify(args)} must print the checks usage`);
  }
  assert.deepEqual(reads, [], 'a malformed form makes no gh or origin read');

  const future = await checksWait([{ checks: CHECKS_PASSED }], { ready: 1 });
  assert.equal(future.status, 2, future.lines.join('\n'));
  assert.equal(future.last, `the Ready time must not be in the future: ${at(1)}`);
  assert.deepEqual(future.calls, []);

  const capped = await checksWait([{ checks: CHECKS_PASSED }], { ready: 0, deadline: 46 });
  assert.equal(capped.status, 2, capped.lines.join('\n'));
  assert.equal(capped.last, `the deadline must be at most 45 minutes after Ready: ${at(46)}`);
  assert.deepEqual(capped.calls, []);
});

test('checks wait: as a process, exits 0 on an open ready pull request whose required checks passed from its own worktree, and 2 on a malformed form under a refused pin', () => {
  const other = realpathSync(mkdtempSync(join(tmpdir(), 'merge-watch-other-')));
  try {
    const setupEnv = routeGh.env({ GIT_CONFIG_GLOBAL: join(other, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' });
    for (const gitArgs of [['init', '--quiet'], ['remote', 'add', 'origin', 'https://github.com/other/repo.git']]) {
      const setup = spawnSync('git', gitArgs, { cwd: other, encoding: 'utf8', env: setupEnv });
      assert.equal(setup.status, 0, setup.stderr || setup.error?.message || 'git setup failed with no output');
    }
    const stamp = (offset) => new Date(Date.now() + offset).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const passed = runCli(['--checks', '7', HEAD, stamp(-MIN), stamp(30 * MIN)], [{ view: OPEN_BLOCKED, checks: CHECKS_PASSED }], {
      origin: ORIGIN,
      env: { GH_REPO: 'github.com/owner/repo' },
      childEnv: { GIT_DIR: join(other, '.git') },
    });
    assert.equal(passed.status, 0, `stdout:\n${passed.stdout}\nstderr:\n${passed.stderr}`);
    assert.equal(passed.lastOut, `required checks passed on ${HEAD}`);
    assert.ok(passed.calls.some((call) => call[0] === 'repo' && call[1] === 'view'), 'the repository is looked up from the worktree origin');
    assertReadOnly(passed.calls);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }

  const marker = 'SECRET-MARKER-178';
  const refused = runCli(['--checks', '7'], [MERGED], { cwd: CODE_ROOT, env: { FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: join(tmpdir(), marker) } });
  assert.equal(refused.status, 2, `stdout:\n${refused.stdout}\nstderr:\n${refused.stderr}`);
  assert.equal(refused.stderr.trimEnd().split('\n').at(-1), CHECKS_USAGE);
  assert.equal(refused.stdout, '');
  assert.ok(!refused.stderr.includes(marker), 'the refused pin\'s path is not echoed');
});

test('checks wait: a failed or cancelled required check ends 1, and a cancelled report a newer unfinished run supersedes keeps waiting past 10 minutes', async () => {
  for (const bucket of ['fail', 'cancel']) {
    const run = await checksWait([{ checks: checks({ test: bucket, 'sweep-scope': 'pass' }) }]);
    assert.equal(run.status, 1, `${bucket}: ${run.lines.join('\n')}`);
    assert.equal(run.last, `a required check failed: ${bucket} pass`);
    assert.equal(run.stoppedAt, 0, `${bucket} stops on the first pass`);
  }

  const cancelled = [0, JSON.stringify([{ name: 'test', bucket: 'cancel', link: 'https://github.com/owner/repo/actions/runs/600/job/77' }])];
  const superseded = { checks: cancelled, runs: runsReply(workflowRun(600, 'in_progress')), jobs: jobsReply(testJob({ status: 'in_progress', runner_name: 'runner-1' })) };
  const run = await checksWait(
    [...Array.from({ length: 22 }, () => superseded), { checks: CHECKS_PASSED }, { checks: CHECKS_PASSED }],
    {
      actions: {
        'runs/600': [0, JSON.stringify({ workflow_id: 9, run_number: 1, head_sha: HEAD })],
        [`workflows/9/runs?head_sha=${HEAD}`]: [0, JSON.stringify({ workflow_runs: [{ run_number: 2, status: 'in_progress' }] })],
      },
    },
  );
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.equal(run.last, `required checks passed on ${HEAD}`);
  assert.equal(run.stoppedAt, 11 * MIN, 'the superseded cancellation is not a verdict, so the wait runs on to the pass at 11 minutes');
});

test('checks wait: a job queued 15 minutes with no runner ends 1 naming the machine', async () => {
  const waiting = { checks: checks({ test: 'pending', 'sweep-scope': 'pending' }), runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob()) };
  const run = await checksWait([waiting]);
  assert.equal(run.status, 1, run.lines.join('\n'));
  assert.equal(run.last, 'a test job has waited 15 minutes for a machine: test (linux) waits for a runner labelled self-hosted, linux');
  assert.equal(run.stoppedAt, 15 * MIN);
});

test('checks wait: a run with a started job keeps the wait going past 10 minutes after Ready with no required check reported, until the check passes or the deadline ends it', async () => {
  const running = { ...IN_PROGRESS, checks: UNREPORTED };
  // Between two jobs: the run is unfinished and its only job is done, its runner name kept.
  const between = { ...running, jobs: jobsReply(testJob({ status: 'completed', runner_name: 'runner-1' })) };
  const passed = await checksWait([
    ...Array.from({ length: 16 }, () => running),
    ...Array.from({ length: 3 }, () => between),
    { checks: CHECKS_PASSED },
    { checks: CHECKS_PASSED },
  ], { ready: -4 });
  assert.equal(passed.status, 0, passed.lines.join('\n'));
  assert.equal(passed.last, `required checks passed on ${HEAD}`);
  assert.equal(passed.stoppedAt, 9.5 * MIN, 'the check passes at 9 minutes 30 seconds, 13 minutes 30 seconds after Ready');

  const unending = await checksWait([running], { ready: -4 });
  assert.equal(unending.status, 75, unending.lines.join('\n'));
  assert.equal(unending.last, 'the deadline 2023-11-14T22:54:20Z passed before the required checks settled: unreported');
  assert.equal(unending.stoppedAt, 41 * MIN, 'the deadline is 45 minutes after Ready');
});

test('checks wait: with no required check reported and no job started, the wait ends 1 at 10 minutes, measured from Ready where a run is unfinished', async () => {
  const noRun = await checksWait([NO_RUN_PASS]);
  assert.equal(noRun.status, 1, noRun.lines.join('\n'));
  assert.equal(noRun.last, NO_RUN_REASON);
  assert.ok(noRun.callTimes.includes(9.5 * MIN), 'the wait was still reading at 9 minutes 30 seconds');
  assert.equal(noRun.stoppedAt, 10 * MIN);

  for (const [label, status, job] of /** @type {[string, string, object][]} */ ([
    ['a queued run whose job is queued', 'queued', testJob()],
    ['a run in progress whose job is queued', 'in_progress', testJob({ runner_name: '' })],
    ['a run in progress whose only job was skipped', 'in_progress', testJob({ status: 'completed' })],
  ])) {
    const unstarted = { checks: UNREPORTED, runs: runsReply(workflowRun(501, status)), jobs: jobsReply(job) };
    const unreported = await checksWait([unstarted], { ready: -4 });
    assert.equal(unreported.status, 1, `${label}: ${unreported.lines.join('\n')}`);
    assert.equal(unreported.last, `no required check has reported for ${HEAD} within 10 minutes of Ready`, label);
    assert.ok(unreported.callTimes.includes(5.5 * MIN), `${label}: the wait was still reading at 5 minutes 30 seconds`);
    assert.equal(unreported.stoppedAt, 6 * MIN, `${label}: the bound is ten minutes after Ready, not after the first read`);
  }
});

test('checks wait: an unnamed rule or a base requiring no checks ends 1, and a check added to or removed from the required set during the wait is followed', async () => {
  const rulesNaming = (...names) => [0, [
    [{ type: 'pull_request', parameters: {} }],
    [{ type: 'required_status_checks', parameters: { required_status_checks: names.map((context) => ({ context })) } }],
  ]];
  const rule = { type: 'workflows', parameters: { workflows: [{ path: '.github/workflows/<workflow>.yml', repository_id: 1 }] } };
  const unnamed = await checksWait([{ checks: CHECKS_PASSED }], { extraRules: [rule] });
  assert.equal(unnamed.status, 1, unnamed.lines.join('\n'));
  assert.equal(unnamed.last, 'a ruleset requires checks it does not name, so the full required set is unknown: ["sweep-scope",{"unnamed":"workflows"}]');

  const nothing = await checksWait([{ checks: CHECKS_PASSED }], { classic: [], ruled: [] });
  assert.equal(nothing.status, 1, nothing.lines.join('\n'));
  assert.equal(nothing.last, 'GitHub reported no configured required checks on trunk');

  const added = await checksWait(
    [{ checks: CHECKS_PASSED }, {}, { checks: CHECKS_PASSED }, { checks: checks({ test: 'pass', 'sweep-scope': 'skipping', lint: 'pass' }) }, {}],
    { laterRules: rulesNaming('sweep-scope', 'lint') },
  );
  assert.equal(added.status, 0, added.lines.join('\n'));
  assert.equal(added.last, `required checks passed on ${HEAD}`);
  assert.equal(added.stoppedAt, MIN, 'the final re-read adds lint, which is waited for until it passes at 1:00');
  assert.equal(added.calls.filter((call) => callKind(call) === 'view').length, 5, 'identity reads: three passes and two final reads');

  const removedByStall = await checksWait(
    Array.from({ length: 23 }, () => ({ checks: CHECKS_PASSED })),
    { ruled: ['sweep-scope', 'lint'], laterRules: rulesNaming('sweep-scope') },
  );
  assert.equal(removedByStall.status, 0, removedByStall.lines.join('\n'));
  assert.equal(removedByStall.stoppedAt, 10 * MIN, 'the no-run stall at 10:00 re-reads the set, which no longer names lint');

  const removedByDeadline = await checksWait(
    Array.from({ length: 12 }, () => ({ ...IN_PROGRESS, checks: CHECKS_PASSED })),
    { ruled: ['sweep-scope', 'lint'], laterRules: rulesNaming('sweep-scope'), deadline: 5 },
  );
  assert.equal(removedByDeadline.status, 0, removedByDeadline.lines.join('\n'));
  assert.equal(removedByDeadline.stoppedAt, 4.5 * MIN, 'the pass within one interval of the deadline re-reads the set, which no longer names lint');
});

test('checks wait: the deadline argument bounds the wait, no read starts after it, and a last read or read error ending after it gives 75', async () => {
  const pending = { ...IN_PROGRESS, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) };
  const beforeLast = Array.from({ length: 89 }, () => pending);
  const deadlinePassed = (run, minutes) => {
    assert.equal(run.status, 75, run.lines.join('\n'));
    assert.ok(run.last.startsWith(`the deadline ${at(minutes)} passed before the required checks settled: `), run.last);
  };

  const lateIdentity = await checksWait([...beforeLast, { ...pending, identityTakes: MIN }]);
  deadlinePassed(lateIdentity, 45);
  assert.equal(callKind(lateIdentity.calls.at(-1)), 'view', 'no checks, run, job or other read follows the identity read that ended after the deadline');
  assert.equal(lateIdentity.callTimes.at(-1), 44.5 * MIN, 'that identity read started at 44:30');

  const lateRules = await checksWait([...beforeLast, { checks: CHECKS_PASSED }, { checks: CHECKS_PASSED }], { rulesTakes: 40_000 });
  deadlinePassed(lateRules, 45);
  assert.equal(lateRules.stoppedAt, 45 * MIN + 10_000, 'the final rules re-read ends at 45:10');

  const lateError = await checksWait([...beforeLast, { checks: CHECKS_PASSED }, { identity: [1, 'boom'], identityTakes: 40_000, checks: CHECKS_PASSED }]);
  deadlinePassed(lateError, 45);

  const bounded = await checksWait(Array.from({ length: 50 }, () => pending), { deadline: 20 });
  deadlinePassed(bounded, 20);
  assert.equal(bounded.stoppedAt, 20 * MIN, 'the argument, not the invocation, bounds the wait');

  const expired = await checksWait([{ checks: CHECKS_PASSED }], { deadline: -1 });
  assert.equal(expired.status, 75, expired.lines.join('\n'));
  assert.equal(expired.last, `the deadline ${at(-1)} passed before the required checks settled: none read`);
  assert.deepEqual(expired.calls, [], 'a deadline already passed starts no read');
});

test('checks wait: a head or base matching the reviewed one only in part ends 1, and a final identity read that fails before the deadline gives 74', async () => {
  const near = HEAD.slice(0, 7) + '0'.repeat(33);
  const nearHead = `the pull request is no longer open at ${HEAD}: OPEN at ${near}`;
  const nearBase = 'the pull request base trunk-next is not the default branch trunk';
  const lastChar = HEAD.slice(0, 39) + (HEAD.at(-1) === '0' ? '1' : '0');
  const lastCharHead = `the pull request is no longer open at ${HEAD}: OPEN at ${lastChar}`;
  for (const [identity, last] of [[identityOf({ headRefOid: near }), nearHead], [identityOf({ headRefOid: lastChar }), lastCharHead], [identityOf({ baseRefName: 'trunk-next' }), nearBase]]) {
    const first = await checksWait([{ identity, checks: CHECKS_PASSED }]);
    assert.equal(first.status, 1, first.lines.join('\n'));
    assert.equal(first.last, last);
    const final = await checksWait([{ checks: CHECKS_PASSED }, { identity, checks: CHECKS_PASSED }]);
    assert.equal(final.status, 1, final.lines.join('\n'));
    assert.equal(final.last, last);
  }
  const failing = await checksWait([{ checks: CHECKS_PASSED }, { identity: [1, 'boom'], checks: CHECKS_PASSED }]);
  assert.equal(failing.status, 74, failing.lines.join('\n'));
});

test("checks wait: a GH_REPO naming only part of the origin's repository is refused before any gh call", async () => {
  for (const GH_REPO of ['owner/rep', 'github.com/wner/repo']) {
    const run = await checksWait([{ checks: CHECKS_PASSED }], { env: { GH_REPO } });
    assert.equal(run.status, 1, run.lines.join('\n'));
    assert.equal(run.last, "GH_REPO does not name the origin's repository owner/repo");
    assert.deepEqual(run.calls, []);
  }
});

test("checks wait: a GH_REPO naming the origin's repository in other letter case is accepted", async () => {
  for (const GH_REPO of ['github.com/Owner/Repo', 'OWNER/REPO']) {
    const run = await checksWait([{ checks: CHECKS_PASSED }], { env: { GH_REPO } });
    assert.equal(run.status, 0, run.lines.join('\n'));
    assert.equal(run.last, `required checks passed on ${HEAD}`);
    assert.ok(run.calls.some((call) => call[0] === 'pr'), `${GH_REPO}: at least one pr call was made`);
  }
});

test('checks wait: no read starts at the deadline itself', async () => {
  const run = await checksWait(Array.from({ length: 50 }, () => ({ ...IN_PROGRESS, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) })), { deadline: 20 });
  assert.equal(run.status, 75, run.lines.join('\n'));
  assert.ok(run.callTimes.every((time) => time < 20 * MIN), `a read started at or after the deadline: ${run.callTimes.filter((time) => time >= 20 * MIN)}`);
});

test('checks wait: once a required check has reported, a listing that later empties keeps the wait going', async () => {
  // The job never starts, so only the earlier report keeps the wait going past 10 minutes.
  const queued = { runs: runsReply(workflowRun(501, 'queued')), jobs: jobsReply(testJob()) };
  const pending = { ...queued, checks: checks({ test: 'pending', 'sweep-scope': 'pending' }) };
  const run = await checksWait([
    ...Array.from({ length: 22 }, () => pending),
    ...Array.from({ length: 2 }, () => ({ ...queued, checks: UNREPORTED })),
    { checks: CHECKS_PASSED },
    { checks: CHECKS_PASSED },
  ]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.equal(run.last, `required checks passed on ${HEAD}`);
  assert.ok(run.callTimes.some((time) => time >= 11 * MIN), 'the wait read on past minute 11');
});

test('checks wait: with no test run on the head, a watch started after Ready, or reads that take time, ends with the no-run reason', async () => {
  const late = await checksWait([NO_RUN_PASS], { ready: -0.5 });
  assert.equal(late.status, 1, late.lines.join('\n'));
  assert.equal(late.last, NO_RUN_REASON);
  assert.equal(late.stoppedAt, 10 * MIN, 'the no-run clock starts at the first observation');

  const slow = await checksWait([{ ...NO_RUN_PASS, identityTakes: 1000 }]);
  assert.equal(slow.status, 1, slow.lines.join('\n'));
  assert.equal(slow.last, NO_RUN_REASON);
});

test('checks wait: a GH_REPO of the host alone is refused before any gh call', async () => {
  const run = await checksWait([{ checks: CHECKS_PASSED }], { env: { GH_REPO: 'github.com/' } });
  assert.equal(run.status, 1, run.lines.join('\n'));
  assert.equal(run.last, "GH_REPO does not name the origin's repository owner/repo");
  assert.deepEqual(run.calls, []);
});

test('checks wait: an identity reply whose head is not a string gives 74', async () => {
  const run = await checksWait([{ identity: identityOf({ headRefOid: [HEAD] }), checks: CHECKS_PASSED }]);
  assert.equal(run.status, 74, run.lines.join('\n'));
  assert.ok(run.last.startsWith('unreadable pull request identity: '), run.last);
});

test('checks wait: a pass that ends at or after the deadline never asks to sleep for a negative time', async () => {
  const laterRules = [0, [
    [{ type: 'pull_request', parameters: {} }],
    [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'sweep-scope' }, { context: 'lint' }] } }],
  ]];
  const run = await checksWait([{ checks: CHECKS_PASSED }, {}], { deadline: 5, rulesTakes: 6 * MIN, laterRules });
  assert.equal(run.status, 75, run.lines.join('\n'));
  assert.ok(run.sleepTimes.length > 0, 'the pass asked to sleep');
  assert.ok(run.sleepTimes.every((ms) => ms >= 0), `a negative sleep was asked for: ${run.sleepTimes}`);
});

test('checks wait: as a process, a deadline already passed exits 75 having started no git or gh process', { skip: process.platform === 'win32' ? 'the fake git is a POSIX shell script on a colon-separated PATH' : false }, () => {
  const bin = mkdtempSync(join(tmpdir(), 'merge-watch-fake-git-'));
  try {
    const record = join(bin, 'git-calls');
    writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "$@" >> '${record}'\nexit 0\n`, { mode: 0o755 });
    const stamp = (offset) => new Date(Date.now() + offset).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const run = runCli(['--checks', '7', HEAD, stamp(-5 * MIN), stamp(-MIN)], [{ view: OPEN_BLOCKED, checks: CHECKS_PASSED }], {
      origin: ORIGIN,
      childEnv: { PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(run.status, 75, `stdout:\n${run.stdout}\nstderr:\n${run.stderr}`);
    assert.match(String(run.lastOut), /^the deadline /);
    const started = existsSync(record) ? readFileSync(record, 'utf8') : '';
    assert.equal(started, '', `a git process started at or after the deadline: ${started}`);
    assert.deepEqual(run.calls, []);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});

test('checks wait: a deadline that passes during Git environment discovery gives 75 with no Git read after it', async () => {
  const run = await checksWait([{ checks: CHECKS_PASSED }], { gitEnv: (clock) => { clock.advance(46 * MIN); return {}; } });
  assert.equal(run.status, 75, run.lines.join('\n'));
  assert.equal(run.gitEnvCalls, 1);
  assert.deepEqual(run.gitCalls, [], 'no Git read starts after discovery passed the deadline');
  assert.deepEqual(run.calls, []);
});

test('checks wait: a Git environment discovery failure before the deadline ends 1 with its reason', async () => {
  const reason = "cannot list git's repository-scoped variables (spawn failed)";
  const run = await checksWait([{ checks: CHECKS_PASSED }], { gitEnv: () => { throw new Error(reason); } });
  assert.equal(run.status, 1, run.lines.join('\n'));
  assert.equal(run.last, reason);
  assert.deepEqual(run.gitCalls, []);
  assert.deepEqual(run.calls, []);
});

test('checks wait: a pending pass that ends at or after the deadline never asks to sleep for a negative time', async () => {
  const absent = { ...IN_PROGRESS, checks: checks({ 'sweep-scope': 'skipping' }) };
  const run = await checksWait(Array.from({ length: 12 }, () => absent), { deadline: 5, rulesTakes: 6 * MIN });
  assert.equal(run.status, 75, run.lines.join('\n'));
  assert.ok(run.sleepTimes.length > 0, 'the pass asked to sleep');
  assert.ok(run.sleepTimes.every((ms) => ms >= 0), `a negative sleep was asked for: ${run.sleepTimes}`);
});
