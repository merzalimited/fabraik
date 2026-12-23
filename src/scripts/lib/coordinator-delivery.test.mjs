// coordinator-delivery.test.mjs: the coordinator's Herdr delivery dispatch, its merge-queue and merge-watch handling and the previous-route
// recovery, run through the installed merge-watch entry with isolated state and controlled provider and native replies.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { main as mergeWatch } from '../merge-watch.mjs';
import { deliveryProcessStart, runDelivery, sameLaunchFolder } from './coordinator.mjs';
import * as coordinatorModule from './coordinator.mjs';
import { DELIVERY_PROCESS_EXITED, checkedJobCheckout } from './herdr-checkout.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { runGh } from './gh-exec.mjs';
import { lockLeadFile } from './cap-lock.mjs';
import { parseJobHistory } from './job-history.mjs';
import { openEventRoute } from './merge-watch.mjs';
import { isHerdrPath } from './runtimes.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { STORE, repairWorkflowSnapshot } from './workflow-pin.mjs';
import { SCRIPTS, OFF_LINUX, OID, settingsText, gitFor, space, SESSION, RUN_AT, committedRoot, KEPT_SESSION, pinGit, writable, pinnedRoot,
  WORKFLOW_CAPABILITIES, BOUND_CAPABILITIES, commitCodexContracts, externalLockProbe, DELIVERY_REPO, DELIVERY_ID, DELIVERY_ORIGIN, DELIVERY_LOCK_LEAF, DELIVERY_FIELDS,
  READY, OPEN_PR, deliveryWorld, nodeProcessFixture, ENROLLED_OWNER, escaped, jobFixture, READY_BOARD, addKept, launchesReplacement, resumeFixture,
  resumeOptions, commitWorkflow, advanceMain, workflowLabels, WATCH_TIME, WATCH_LAUNCH, WATCH_FORWARD, WATCH_IDENTITY, replacementRecord,
  enrolledRepository, homeJobFixture, runFlag, runLabels, codexJobRunArgs, nativeArgv } from './coordinator-fixtures.mjs';

const DELIVERY_OFF = 'Herdr delivery is unavailable: the Herdr add-on is off.';

const DELIVERY_MISSING = 'Herdr delivery is unavailable: install the Herdr add-on files, then retry.';

const DELIVERY_LINUX_ONLY = process.platform === 'linux' ? undefined : 'requires Linux /proc process identity';

// The shared launcher is exercised from its own temporary installation, with no attached Herdr terminal.
function deliveryWire(t) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-wire-')));
  const root = join(scratch, 'repo');
  const callsFile = join(scratch, 'calls.jsonl');
  const settings = join(root, '.agents', 'factory-settings.json');
  const optionalModule = join(root, 'scripts', 'lib', 'coordinator.mjs');
  const cli = join(root, 'scripts', 'merge-watch.mjs');
  const home = join(scratch, 'home');
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  for (const path of [dirname(settings), home, state, temporary]) mkdirSync(path, { recursive: true });
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const fake = installFakeGh('delivery-gh-', `
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: 'gh', args }) + '\\n');
const replies = [
  [['repo', 'view', '--json', 'id', '--', '${DELIVERY_ORIGIN}'], { id: '${DELIVERY_ID}' }],
  [['pr', 'list', '--repo', '${DELIVERY_ORIGIN}', '--head', 'job/17', '--state', 'open', '--json', 'number,state,headRefName,headRepository,isCrossRepository'],
    [{ number: 17, state: 'OPEN', headRefName: 'job/17', headRepository: { id: '${DELIVERY_ID}' }, isCrossRepository: false }]],
  [['pr', 'view', '17', '--json', 'baseRefName,headRefName,isCrossRepository'], { baseRefName: 'main', headRefName: 'job/17', isCrossRepository: false }],
  [['api', 'repos/{owner}/{repo}/branches/main'], { protected: false }],
  [['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/rules/branches/main'], [[]]],
  [['pr', 'view', '17', '--json', 'state,mergeStateStatus,headRefOid,autoMergeRequest'],
    { state: 'MERGED', mergeStateStatus: 'CLEAN', headRefOid: '${OID}', autoMergeRequest: null }],
];
const reply = replies.find(([request]) => JSON.stringify(request) === JSON.stringify(args));
if (!reply) throw new Error('unexpected provider call: ' + args.join(' '));
process.stdout.write(JSON.stringify(reply[1]));
`);
  t.after(fake.cleanup);
  // Trap native calls before the launcher imports its subprocess bindings, including on Windows.
  const preload = 'data:text/javascript,' + encodeURIComponent(`
import child from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
for (const key of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
  const original = child[key];
  child[key] = (file, ...args) => {
    if (/(?:^|[\\\\/])(?:hc|herdr-app)(?:\\.exe)?$/i.test(file)) {
      appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: file }) + '\\n');
      throw new Error('fixture blocks Herdr calls');
    }
    return original(file, ...args);
  };
  // The wrapper would drop execFile's promisify.custom, so promisify(execFile) would resolve a bare string.
  if (original[promisify.custom]) {
    child[key][promisify.custom] = (file, ...args) => {
      if (/(?:^|[\\\\/])(?:hc|herdr-app)(?:\\.exe)?$/i.test(file)) {
        appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: file }) + '\\n');
        throw new Error('fixture blocks Herdr calls');
      }
      return original[promisify.custom](file, ...args);
    };
  }
}
syncBuiltinESMExports();
`);
  const env = fake.env({
    HOME: home, USERPROFILE: home, XDG_STATE_HOME: state, TMPDIR: temporary, TMP: temporary, TEMP: temporary,
    GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
  }, Object.keys(process.env).filter((name) =>
    (name.startsWith('GIT_') && !['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'].includes(name))
    || name === 'NODE_OPTIONS'));
  /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */
  const options = { cwd: root, env, encoding: 'utf8', timeout: 20_000 };
  const git = (args) => {
    const result = spawnSync('git', args, options);
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  };
  cpSync(SCRIPTS, join(root, 'scripts'), { recursive: true, filter: (source) => {
    const name = relative(dirname(SCRIPTS), source).split(sep).join('/');
    return !isHerdrPath(name) && !name.endsWith('.test.mjs');
  } });
  if (existsSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'))) cpSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  const configure = (enabled) => {
    writeFileSync(settings, settingsText({ herdr: enabled }));
    git(['add', '--', '.agents/factory-settings.json']);
  };
  git(['init', '--quiet']);
  git(['remote', 'add', 'origin', DELIVERY_ORIGIN]);
  configure(false);
  git(['add', '--', 'scripts']);
  const calls = () => existsSync(callsFile) ? readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  const run = (args) => spawnSync(process.execPath, ['--import', preload, cli, ...args], options);
  const runOrdinary = (args) => spawnSync(process.execPath, ['--import', preload, '--input-type=module', '-e',
    `import { main } from ${JSON.stringify(pathToFileURL(cli).href)};
process.exitCode = await main(${JSON.stringify(args)}, {
  openRoute: async () => ({
    nextWake: () => { throw new Error('the fixture PR is already merged'); },
    close: async () => {},
  }),
});`], options);
  const assertNoEffects = () => {
    assert.deepEqual(calls(), []);
    for (const path of [home, state, temporary]) assert.deepEqual(readdirSync(path), []);
  };
  return { configure, optionalModule, calls, run, runOrdinary, assertNoEffects };
}

function assertDeliveryOff(wire) {
  const run = wire.run(['--hold-delivery']);
  wire.assertNoEffects();
  assertDisabledDelivery(run);
}

function assertDisabledDelivery(run) {
  assert.equal(run.status, 3, run.error?.message ?? run.stdout + run.stderr);
  assert.equal((run.stdout + run.stderr).trimEnd(), DELIVERY_OFF);
}

test('Herdr delivery dispatch is optional and leaves the ordinary watch available', (t) => {
  const wire = deliveryWire(t);
  const disabled = wire.run(['--hold-delivery']);
  wire.assertNoEffects();
  wire.configure(true);
  assert.equal(existsSync(wire.optionalModule), false);
  const missing = wire.run(['--hold-delivery']);
  wire.assertNoEffects();

  wire.configure(false);
  writeFileSync(wire.optionalModule, 'throw new Error("ordinary watches may not import the optional coordinator");\n');
  for (const [args, expected] of [[['17'], 'merged'], [['--draft', 'job/17'], '17']]) {
    const result = wire.runOrdinary(args);
    assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
    assert.equal(result.stdout.trimEnd(), expected);
  }
  assert.equal(wire.calls().length, 6);
  assert.ok(wire.calls().every(({ tool }) => tool === 'gh'));
  assertDisabledDelivery(disabled);
  assert.equal(missing.status, 1, missing.error?.message ?? missing.stdout + missing.stderr);
  assert.equal((missing.stdout + missing.stderr).trimEnd(), DELIVERY_MISSING);
});

// A settings file the delivery form refuses (`content` null means a directory at its path) exits 1 with one logged reason
// and runs no gh, git or hc call.
async function refusedSettings(t, label, content, reason) {
  const cwd = mkdtempSync(join(tmpdir(), 'delivery-settings-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.agents'));
  if (content === null) mkdirSync(join(cwd, '.agents', 'factory-settings.json'));
  else writeFileSync(join(cwd, '.agents', 'factory-settings.json'), content);
  const lines = [];
  const calls = [];
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { code: 0, stdout: '', stderr: '' }; };
  const result = await mergeWatch(['--hold-delivery'], {
    cwd, output: { log: (line) => lines.push(line), error: (line) => lines.push(line) },
    ghExec: record('gh'), gitExec: record('git'), hc: record('hc'),
  });
  assert.equal(result, 1, label);
  assert.equal(lines.length, 1, label);
  assert.match(lines[0], reason, label);
  assert.deepEqual(calls, [], label);
}

// existing behaviour: the settings check refuses these files at delivery today.
test('ANTI-REGRESSION: Herdr delivery refuses a malformed or forbidden settings file before any delivery step', async (t) => {
  /** @type {[string, string | null, RegExp][]} */
  const cases = [
    ['not JSON', 'not json', /is not valid JSON/],
    ['not an object', '[]', /file: must hold one JSON object/],
    ['version 2', '{"version":2,"herdr":true}', /version: is unsupported/],
    ['herdr "yes"', '{"version":1,"herdr":"yes"}', /herdr: must be true or false/],
    ['docsSite "hosted"', '{"version":1,"herdr":true,"docsSite":"hosted"}', /docsSite: must be off, local or online/],
    ['preApprovedRun', '{"version":1,"herdr":true,"preApprovedRun":true}', /preApprovedRun is retired/],
    ['productManager', '{"version":1,"herdr":true,"productManager":true}', /productManager is retired/],
    ['a directory', null, /is not a regular file/],
  ];
  for (const [label, content, reason] of cases) await refusedSettings(t, label, content, reason);
});

const PREVIOUS_WAIT = 'Waiting for GitHub to settle previous pull request example/one#17.';

const WATCH_WAIT = 'Waiting for the previous merge watch to finish cleaning up.';

const WATCH_RETAINED = 'Delivery stopped: previous pull request example/one#17 still needs its merge-watch cleanup. In the original job run `node scripts/merge-watch.mjs 17` once its old watch has ended.';

const PR_UNVERIFIED = 'Delivery stopped: GitHub could not confirm the exact previous pull request example/one#17 on its recorded head. Check that pull request in its original job before retrying delivery.';

const EXISTING_WATCH = 'Delivery stopped: an existing merge watch for example/one still needs cleanup. Check its owning job before retrying.';

const CONTENTION_WAIT = 'Waiting for another delivery in this repository';

const ARM_PREVIOUS = ['--delivery-pr', '17', OID, '--arm'];

const HOLD = ['--hold-delivery'];

const QUEUED_PR = {
  ...OPEN_PR, autoMergeRequest: { enabledAt: RUN_AT, enabledBy: { login: 'octocat' }, mergeMethod: 'SQUASH' },
};

const MERGED_PR = { ...OPEN_PR, state: 'MERGED', mergedAt: '2026-11-19T12:03:00Z', mergeCommit: { oid: 'c'.repeat(40) } };

async function heldDelivery(world, job, hold = job.go(HOLD)) {
  await world.observed(() => hold.done || world.sleeping(job));
  assert.equal(hold.done, false, job.output.join('\n'));
  assert.equal(await job.run(READY), 0, job.output.join('\n'));
  return hold;
}

async function stopDelivery(job, hold, expected = 0) {
  job.stop();
  assert.equal(await hold.result, expected);
}

function archivedDeliveryReceipt(world) {
  const archives = readdirSync(world.durableDir).filter((name) => name.startsWith(`delivery-${DELIVERY_LOCK_LEAF}.retired-`));
  assert.equal(archives.length, 1);
  return readFileSync(join(world.durableDir, archives[0], 'receipt.json'), 'utf8');
}

const QUEUE_PULLS = [
  { card: 17, number: 41, id: 'PR_queue_alpha', head: 'a721703df82011ab072e6293942e7d79eb4f4065', entry: 'MQE_queue_alpha', additionId: 'ATMQE_queue_alpha', thread: SESSION },
  { card: 18, number: 73, id: 'PR_queue_beta', head: 'b64d62d01c25ce4d3a6b92789ef7c92f67a21e83', entry: 'MQE_queue_beta', additionId: 'ATMQE_queue_beta', thread: KEPT_SESSION },
];

const QUEUE_GROUP_HEAD = '5dc12f6a4808279b86e1532aff34729a6c2c1730';

const queueAddition = (id) => ({ __typename: 'AddedToMergeQueueEvent', id });

const queueTimeline = (nodes, hasPreviousPage = false) => ({ nodes, pageInfo: { hasPreviousPage, hasNextPage: false } });

function queueDeliveryWorld(t, { claude = false, pinnedCodex = false } = {}) {
  const pinnedWorld = claude || pinnedCodex ? pinnedDeliveryWorld(t, { codex: pinnedCodex }) : undefined;
  const world = pinnedWorld ?? deliveryWorld(t);
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  const mutationAttempts = [];
  const reservationCalls = [];
  const unexpectedCalls = [];
  const noReservation = (operation) => () => {
    reservationCalls.push(operation);
    assert.fail('native queue command accessed the local delivery lane');
  };
  const assertNoReservation = () => {
    assert.deepEqual(reservationCalls, []);
    assert.deepEqual(readdirSync(world.lockRoot), []);
    assert.equal(existsSync(world.durableDir), false);
    assert.deepEqual(readdirSync(world.watchStateDir), []);
  };
  const reviewBody = (head) => [
    '## Evidence',
    'Passed: npm run lint.',
    '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=empty | tests=unread | scope=root | head=' + head + ' tree=clean diff=none',
    'Failed: none',
    `Reviewed commit: ${head}`,
    'Untested: none',
  ].join('\n');
  const repo = { id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } };
  const checks = ['test', 'sweep-scope'].map((name) => ({ name, bucket: 'pass', link: '' }));
  const command = (fixture, { overlap = false, unbound = '', repositoryId = repo.id, pullChanges = {},
    marked = false, markerRepositoryId = repo.id, markerCard = fixture.card,
    paginatedLabels = false, partialCard = false, busyCard = false, originUnavailable = false, reports = checks,
    savedHead = fixture.head, publishedHead = fixture.head, method = 'SQUASH', noRequiredChecks = false,
    review = '\n\n## Review\n\nReview: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0\n',
    statuses = /** @type {Record<string, string> | undefined} */ (undefined),
    workflowLabel = '', missingWorkflowRoot = false, boundRepository = '',
    existingJob = /** @type {ReturnType<ReturnType<typeof deliveryWorld>['job']> | undefined} */ (undefined),
    mode = '--queue-submit', entryId = '', admissionReceipt = '', enqueueReply = '', dequeueReply = '',
    observations = /** @type {{ pull?: { mergeQueueEntry?: object, timelineItems?: ReturnType<typeof queueTimeline> }, repoId?: string, unreadable?: boolean }[]} */ ([]),
    args = /** @type {string[] | undefined} */ (undefined), fetched = /** @type {string | undefined} */ (undefined),
    rulesReply = '', rulesError = /** @type {Error | undefined} */ (undefined), originChanges = /** @type {Partial<typeof repo>} */ ({}),
    output = /** @type {{ log: (line: string) => void, error: (line: string) => void } | undefined} */ (undefined),
    history = /** @type {string | undefined} */ (undefined), settingsRepository = /** @type {string | undefined} */ (undefined) } = {}) => {
    const { card, number, id, head, entry, additionId, thread } = fixture;
    const job = existingJob ?? world.job(card, { codex: !claude, head, thread, fetched });
    // The job's git answers each read made past replacement objects, the settings verdict's, in `settingsRepository`, a
    // real repository holding `head`, where one is given, and otherwise as a head whose settings file is fetched main's;
    // it answers every other read as the world's job does.
    const listed = gitFor(fetched ?? settingsText(), [], { root: world.repository, registered: [{ path: job.worktree, branch: `refs/heads/job/${card}`, head }] });
    const unchangedSettings = (args) => {
      if (args[1] === 'rev-parse') return `${OID}\n`;
      if (args[1] === 'ls-tree') return `100644 ${'e'.repeat(40)} .agents/factory-settings.json\n`;
      throw new Error(`unexpected settings read: ${args.join(' ')}`);
    };
    const settingsGit = {
      gitExec: (args) => {
        if (args[0] === '--no-replace-objects') {
          return settingsRepository ? execFileSync('git', args, { cwd: settingsRepository, encoding: 'utf8', env: gitEnvironment() }) : unchangedSettings(args);
        }
        if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
        if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return job.worktree + '\n';
        if (args[0] === 'symbolic-ref' && args.includes('HEAD')) return (args.includes('--short') ? `job/${card}` : `refs/heads/job/${card}`) + '\n';
        if (args.includes('rev-parse') && args.at(-1) === 'HEAD') return head + '\n';
        return listed(args);
      },
    };
    const launch = pinnedWorld?.pinned(job, { thread });
    /** @type {NodeJS.ProcessEnv | undefined} */
    const env = launch?.env;
    // Job history is on in the job's checkout, and its state root is the folder the case names; the job's own variables stay.
    if (history) writeFileSync(join(job.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
    if (workflowLabel) job.terminal.labels['fabraik.workflow'] = workflowLabel;
    if (missingWorkflowRoot) delete env?.FABRAIK_WORKFLOW_ROOT;
    // A bound Claude job carries the repository id the Home enrolled it under.
    if (boundRepository && env) env.PRE_APPROVED_RUN_REPO = boundRepository;
    const folder = join(job.worktree, '.claude', 'worklog', `job_${card}-review-${head}`);
    mkdirSync(folder, { recursive: true });
    // `review` is a Review section both the saved write-up and the published body end with, a clear code-tier review
    // unless the case gives another.
    writeFileSync(join(folder, 'body.md'), reviewBody(savedHead) + review);
    const pull = {
      ...OPEN_PR, id, number, url: `https://github.com/example/one/pull/${number}`, headRefName: `job/${card}`, headRefOid: head,
      headRepository: { id: repo.id }, repository: { id: repo.id }, isInMergeQueue: false, isMergeQueueEnabled: true, mergeQueueEntry: null,
      body: reviewBody(publishedHead) + review, ...pullChanges,
    };
    const seen = new Set();
    const queueCalls = [];
    const providerCalls = [];
    let observationIndex = 0;
    const ghReply = (args, env) => {
      const [tool, verb] = args;
      if (tool === 'repo' && verb === 'view' && args.includes(DELIVERY_ORIGIN)) {
        seen.add('origin');
        return originUnavailable ? '{' : JSON.stringify({ ...repo, ...originChanges });
      }
      const explicitRepo = args.includes(`github.com/${DELIVERY_REPO}`);
      const scopedRepo = env?.GH_HOST === 'github.com' && env.GH_REPO === `github.com/${DELIVERY_REPO}`;
      assert.ok(scopedRepo || explicitRepo || args.includes('github.com') || env?.GH_HOST === 'github.com', args.join(' '));
      if (tool === 'api' && args.includes('graphql')) {
        const fields = (name) => args.filter((arg) => arg.startsWith(`${name}=`)).map((arg) => arg.slice(name.length + 1));
        const [query] = fields('query');
        const pullFields = ({ timelineItems = queueTimeline([]), ...details }) =>
          /\btimelineItems\s*[({]/u.test(query) ? { ...details, timelineItems } : details;
        const values = (field) => [...query.matchAll(new RegExp(`\\b${field}\\s*:\\s*(\\$\\w+|"[^"]*")`, 'gu'))]
          .flatMap(([, value]) => value.startsWith('$') ? fields(value.slice(1)) : [JSON.parse(value)]);
        // The deferral approval's force-push read: the job's one own open pull request, never force pushed.
        if (/HeadRefForcePushedEvent/u.test(query)) {
          return JSON.stringify({ data: { repository: { id: repositoryId, pullRequests: { nodes: [{ number: pull.number, url: pull.url, baseRefName: 'main',
            headRefOid: pull.headRefOid, isCrossRepository: false, timelineItems: { nodes: [] } }] } } } });
        }
        if (/\benqueuePullRequest\s*\(/u.test(query)) {
          const input = { id: values('pullRequestId'), head: values('expectedHeadOid') };
          mutationAttempts.push({ number, ...input, seen: [...seen] });
          queueCalls.push({ operation: 'enqueue', ...input });
          const receipt = enqueueReply || JSON.stringify({ data: { enqueuePullRequest: {
            mergeQueueEntry: {
              id: entry, headCommit: { oid: QUEUE_GROUP_HEAD },
              pullRequest: pullFields({ id, number, headRefOid: head, timelineItems: queueTimeline([queueAddition(additionId)]) }),
            },
          } } });
          if (!overlap) return receipt;
          if (mutationAttempts.length === 2) reached.resolve(undefined);
          return release.promise.then(() => receipt);
        }
        if (/\bdequeuePullRequest\s*\(/u.test(query)) {
          assert.ok(seen.has('pull') && seen.has('hold'), 'read the GitHub entry and the card marker before withdrawal');
          queueCalls.push({ operation: 'dequeue', id: values('id') });
          assert.deepEqual(values('expectedHeadOid'), []);
          return dequeueReply || JSON.stringify({ data: { dequeuePullRequest: { mergeQueueEntry: { id: entry } } } });
        }
        assert.match(query, /^\s*query\b/u);
        assert.deepEqual(fields('owner'), ['example']);
        assert.deepEqual(fields('name'), ['one']);
        if (/\bissue\s*\(/u.test(query)) {
          assert.deepEqual(fields('number'), [String(card)]);
          seen.add('hold');
          const labels = { nodes: marked ? [{ name: 'show-me-first' }] : [], pageInfo: { hasNextPage: paginatedLabels } };
          const issue = busyCard && !/\bcomments\s*\(/u.test(query) ? { number: markerCard, labels } : {
            number: markerCard, state: 'OPEN', title: 'Queue delivery fixture', lastEditedAt: null,
            comments: { nodes: [], pageInfo: { hasNextPage: busyCard } },
            labels,
          };
          return JSON.stringify({
            data: { viewer: { login: 'octocat' }, repository: { id: markerRepositoryId, issue } },
            ...(partialCard && { errors: [{ message: 'Could not resolve one field in the card read.' }] }),
          });
        }
        assert.match(query, /\bpullRequest\s*\(/u);
        assert.deepEqual(fields('number'), [String(number)]);
        if (!/\bmergeQueueEntry\s*\{/u.test(query)) {
          seen.add('pin');
          return JSON.stringify({ data: { repository: { id: repositoryId, pullRequest: pullFields(pull) } } });
        }
        const afterEnqueue = queueCalls.some(({ operation }) => operation === 'enqueue');
        queueCalls.push({ operation: 'read', number });
        seen.add('pull');
        if (mode !== '--queue-submit' || afterEnqueue) {
          const observation = observations[observationIndex++];
          assert.ok(observation, 'unexpected queue observation');
          if (observation.unreadable) return '{';
          if (observation.pull?.mergeQueueEntry) {
            const fields = query.match(/\bmergeQueueEntry\s*\{[^]*?\bpullRequest\s*\{([^{}]*)\}/u)?.[1] ?? '';
            for (const field of ['id', 'number', 'headRefOid']) assert.ok(fields.split(/[,\s]+/u).includes(field), query);
          }
          return JSON.stringify({ data: { repository: { id: observation.repoId ?? repo.id, pullRequest: pullFields({ ...pull, ...observation.pull }) } } });
        }
        return JSON.stringify({ data: { repository: { id: repositoryId, pullRequest: pullFields(pull) } } });
      }
      if (tool === 'api') {
        const route = args.find((arg) => arg.startsWith('repos/'));
        assert.ok(route?.startsWith(`repos/${DELIVERY_REPO}/`) || (scopedRepo && route?.startsWith('repos/{owner}/{repo}/')), args.join(' '));
        if (route.endsWith('/rules/branches/main')) {
          seen.add('rules');
          if (rulesError) throw rulesError;
          if (rulesReply) return rulesReply;
          const rules = [
            ...(method ? [{ type: 'merge_queue', parameters: { merge_method: method } }] : []),
            ...(!noRequiredChecks ? [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'sweep-scope' }] } }] : []),
          ];
          return JSON.stringify(args.includes('--slurp') ? [rules] : rules);
        }
        // The commit status of a sha answers its reply in `statuses`, or no status for a sha it holds none for.
        const status = /\/commits\/([0-9a-f]{40})\/status\?per_page=100$/u.exec(route);
        if (status && route === `repos/${DELIVERY_REPO}${status[0]}`) {
          seen.add('deferral approval');
          return statuses?.[status[1]] ?? JSON.stringify({ sha: status[1], total_count: 0, statuses: [] });
        }
        assert.ok(route.endsWith('/branches/main'), args.join(' '));
        seen.add('protection');
        return JSON.stringify({ protected: true, protection: { required_status_checks: { contexts: noRequiredChecks ? [] : ['test'] } } });
      }
      assert.ok(scopedRepo || explicitRepo, args.join(' '));
      if (tool === 'repo' && verb === 'view') {
        seen.add('acting');
        return JSON.stringify(repo);
      }
      assert.equal(tool, 'pr', args.join(' '));
      assert.ok(args.includes(String(number)), args.join(' '));
      if (verb === 'checks') {
        assert.ok(args.includes('--required'), args.join(' '));
        seen.add('checks');
        return JSON.stringify(reports);
      }
      assert.equal(verb, 'view', args.join(' '));
      if (args[args.indexOf('--json') + 1].split(',').includes('body')) seen.add('published review');
      return JSON.stringify(pull);
    };
    const ghExec = (args, env) => {
      providerCalls.push(args);
      try {
        return ghReply(args, env);
      } catch (error) {
        // A provider failure the case injects is the case's subject, not an unexpected call.
        if (error !== rulesError) unexpectedCalls.push({ args, error });
        throw error;
      }
    };
    const initialLength = job.history().length;
    const initialOutput = job.output.length;
    const result = job.run(args ?? [mode, String(number), head, ...[entryId, admissionReceipt].filter(Boolean)], {
      ...launch, ...(history && { env: { HC_TERMINAL_ID: job.address, ...(!claude && { CODEX_THREAD_ID: thread }), ...launch?.env, XDG_STATE_HOME: history } }),
      ...(output && { output }), ...settingsGit, ghExec, ghRead: ghExec, lockRecord: noReservation('lock'), readDeliveryLease: noReservation('lease'), watch: noReservation('watch'),
      ...(unbound && { readLiveCodexBinding: async () => {
        if (unbound === 'throws') throw new Error('no live Codex job binding');
        return undefined;
      } }),
    });
    return {
      job, result, queueCalls, providerCalls,
      invocationHistory: () => job.history().slice(initialLength),
      invocationOutput: () => job.output.slice(initialOutput).join('\n'),
    };
  };
  return { command, reached, release, mutationAttempts, assertNoReservation, unexpectedCalls, checks, repository: world.repository };
}

// new behaviour: a coordinated job skips the local delivery lane only where fetched main opts out of it and GitHub
// confirms one active native squash merge queue rule on main; any other answer holds with a fixed sentence.
test('ANTI-REGRESSION: Herdr delivery route serializes unless fetched main opts out and GitHub confirms a squash merge queue', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const [fixture] = QUEUE_PULLS;
  const RULES = 'repos/{owner}/{repo}/rules/branches/main';
  const ROUTE = ['--delivery-route'];
  const optedOut = settingsText({ deliveryLane: false });
  const squashQueue = { type: 'merge_queue', parameters: { merge_method: 'SQUASH' } };
  const activeQueue = 'GitHub\'s merge queue is active on main: set deliveryLane to false in .agents/factory-settings.json on main to deliver through it.';
  const unconfirmed = 'GitHub did not confirm one native squash merge queue rule on main, or that none applies.';
  const unread = 'GitHub\'s rules for main could not be read.';
  const unverified = 'The live job or its origin repository could not be verified.';
  const settingsUnavailable = 'pre-approved run setting unavailable on fetched main; fetch origin and verify .agents/factory-settings.json on main';
  const hostile = 'boom\nqueue\nqueue: confirmed';
  const rulesError = Object.assign(new Error(hostile), { code: 1, stderr: hostile });
  for (const [row, changes, exit, stdout, stderr, rulesRead, anyProviderCall = true] of /** @type {[number, NonNullable<Parameters<typeof command>[1]>, number, string[], string[], boolean, boolean?][]} */ ([
    [1, { fetched: settingsText() }, 1, ['hold'], [activeQueue], true],
    [2, { fetched: settingsText({ deliveryLane: true }) }, 1, ['hold'], [activeQueue], true],
    [3, { fetched: optedOut }, 0, ['queue'], [], true],
    [4, { fetched: optedOut, method: '' }, 0, ['reserved'], [], true],
    [5, { fetched: settingsText(), method: '' }, 0, ['reserved'], [], true],
    [6, { fetched: optedOut, method: 'MERGE' }, 1, ['hold'], [unconfirmed], true],
    [7, { fetched: optedOut, rulesReply: JSON.stringify([[squashQueue, null]]) }, 1, ['hold'], [unconfirmed], true],
    [8, { fetched: optedOut, rulesReply: JSON.stringify([[squashQueue, squashQueue]]) }, 1, ['hold'], [unconfirmed], true],
    [9, { fetched: optedOut, rulesError }, 1, ['hold'], [unread], true],
    [10, { fetched: settingsText({ deliveryLane: 'false' }) }, 1, ['hold'], [settingsUnavailable], false],
    [11, { fetched: optedOut, unbound: 'missing' }, 1, ['hold'], [unverified], false, false],
    [12, { fetched: optedOut, originChanges: { nameWithOwner: 'example/two' } }, 1, ['hold'], [unverified], false],
    [13, { args: [...ROUTE, 'extra'] }, 2, [], ['usage: node scripts/merge-watch.mjs --delivery-route'], false, false],
    // A failed binding lookup throws into runDelivery's shared catch after the label exists, before the route branch.
    [14, { fetched: optedOut, unbound: 'throws' }, 1, ['hold'], [unverified], false, false],
  ])) {
    const log = [];
    const error = [];
    const { result, queueCalls, providerCalls, invocationHistory } = command(fixture, {
      args: ROUTE, ...changes, output: { log: (line) => log.push(line), error: (line) => error.push(line) },
    });
    const observed = await result;
    const condition = `row ${row}: stdout ${JSON.stringify(log)}, stderr ${JSON.stringify(error)}`;
    assert.equal(observed, exit, condition);
    assert.deepEqual(log, stdout, condition);
    assert.deepEqual(error, stderr, condition);
    assert.equal(providerCalls.some((call) => call.at(-1) === RULES), rulesRead, condition);
    if (!anyProviderCall) assert.deepEqual(providerCalls, [], condition);
    assertNoReservation();
    assert.deepEqual(mutationAttempts, [], condition);
    assert.deepEqual(queueCalls.filter(({ operation }) => operation === 'enqueue'), [], condition);
    assert.equal(invocationHistory().some(({ phase }) => phase === 'stopped'), false, condition);
    assert.deepEqual(unexpectedCalls, [], condition);
  }
});

// new behaviour: a native queue accepts independent pinned entries without the repository-wide delivery lane.
test('ANTI-REGRESSION: bound Herdr jobs submit two checked queue entries without a local reservation', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const fixtures = QUEUE_PULLS;
  const { command, reached, release, mutationAttempts, assertNoReservation, unexpectedCalls, checks } = queueDeliveryWorld(t);
  const running = fixtures.map((fixture) => command(fixture, { overlap: true }));
  try {
    await Promise.race([reached.promise, ...running.map(({ job, result }) => result.then((exit) => {
      assert.equal(exit, 0, `Expected native enqueue before the command exited. Output: ${job.output.join('\n')}`);
      assert.fail('the command returned before both native requests reached GitHub');
    }))]);
    assertNoReservation();
    for (const { number, id, head } of fixtures) {
      const attempts = mutationAttempts.filter((attempt) => attempt.number === number);
      assert.equal(attempts.length, 1);
      assert.deepEqual(attempts[0].id, [id]);
      assert.deepEqual(attempts[0].head, [head]);
      for (const read of ['origin', 'acting', 'pull', 'rules', 'protection', 'checks', 'published review', 'hold', 'pin']) {
        assert.ok(attempts[0].seen.includes(read), `PR #${number} must verify ${read} before enqueue`);
      }
    }
  } finally {
    release.resolve(undefined);
    await Promise.allSettled(running.map(({ result }) => result));
  }
  for (const [index, { job, result }] of running.entries()) {
    const { number, head, entry } = fixtures[index];
    const output = job.output.join('\n');
    assert.equal(await result, 0, output);
    assert.match(output, /\benqueued\b/i);
    assert.doesNotMatch(output, /\bmerged\b/i);
    for (const value of [String(number), head, entry]) assert.ok(output.includes(value), output);
    assert.equal(job.history().some(({ phase }) => phase === 'merged'), false);
  }
  assert.equal(mutationAttempts.length, 2);
  assert.deepEqual(unexpectedCalls, []);

  for (const [condition, changes, exit] of /** @type {[string, NonNullable<Parameters<typeof command>[1]>, number][]} */ ([
    ['missing live binding', { unbound: 'missing' }, 1],
    ['failed live binding lookup', { unbound: 'throws' }, 1],
    ['different GraphQL repository', { repositoryId: 'R_other_repository' }, 1],
    ['different pull number', { pullChanges: { number: 74 } }, 1],
    ['different head branch', { pullChanges: { headRefName: 'job/99' } }, 1],
    ['different base branch', { pullChanges: { baseRefName: 'other' } }, 1],
    ['different head commit', { pullChanges: { headRefOid: fixtures[1].head } }, 1],
    ['no effective native rule', { method: '' }, 1],
    ['non-squash native rule', { method: 'MERGE' }, 1],
    ['no configured required checks', { noRequiredChecks: true, reports: [] }, 1],
    ['unreported required sweep check', { reports: [checks[0]] }, 75],
    ['stale saved review', { savedHead: fixtures[1].head }, 1],
    ['stale published review', { publishedHead: fixtures[1].head }, 1],
    ['owner hold', { marked: true }, 1],
  ])) {
    const { job, result, invocationHistory, providerCalls } = command(fixtures[0], changes);
    const observed = await result;
    assert.equal(mutationAttempts.length, 2, `${condition} must prevent native enqueue`);
    assert.equal(observed, exit, `${condition}: ${job.output.join('\n')}`);
    assert.deepEqual(unexpectedCalls, [], condition);
    if (changes.unbound) {
      assert.deepEqual(providerCalls, [], condition);
      assert.match(job.output.join('\n'), /live Codex job binding/i, condition);
    }
    if (changes.noRequiredChecks) {
      assert.match(job.output.join('\n'), /GitHub reported no configured required checks on main\./, condition);
    }
    if (exit === 75) {
      assert.doesNotMatch(job.output.join('\n'), /Delivery stopped/i);
      assert.equal(invocationHistory().some(({ phase }) => phase === 'stopped'), false);
    }
  }
  assertNoReservation();
});

// new behaviour: a bound Herdr job whose write-up defers one finding to the owner submits its queue entry only where the
// owner's approval at its head, the commit status `fabraik/owner-deferral`, names that count and the review fingerprint:
// the SHA-256 of the write-up from its one `## Review` line through its last non-empty line, each line followed by a
// line feed, computed here over the literal suffix both the saved write-up and the published body end with. An entry
// without it is refused before any enqueue. The
// expected outcomes come from card #213's acceptance criteria 1 and 2.
test("213 a bound Herdr job's queue submit enqueues an owner-approved deferral and refuses an unapproved one", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const HOLD = "merges nothing while an owner-deferred finding lacks the owner's approval of that review at HEAD";
  const [approvedPull, unapprovedPull] = QUEUE_PULLS;
  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const section = ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', '<details>',
    '<summary>Review findings</summary>', '', '- The retry message names no cause; deferred to #214.', '', '</details>', ''].join('\n');
  const suffix = `## Review\n${section}`;
  const review = `\n\n${suffix}`;
  const approval = (sha) => JSON.stringify({ sha, total_count: 1, statuses: [{ context: 'fabraik/owner-deferral', state: 'success', target_url: null,
    description: `Owner approved 1 deferred finding at review ${createHash('sha256').update(suffix).digest('hex')}` }] });

  const approved = command(approvedPull, { review, statuses: { [approvedPull.head]: approval(approvedPull.head) } });
  assert.equal(await approved.result, 0, approved.job.output.join('\n'));
  assert.match(approved.job.output.join('\n'), /\benqueued\b/i);
  assert.equal(mutationAttempts.length, 1, 'the approved entry is enqueued');

  const unapproved = command(unapprovedPull, { review, statuses: {} });
  assert.equal(await unapproved.result, 1, unapproved.job.output.join('\n'));
  assert.ok(unapproved.job.output.join('\n').includes(HOLD), unapproved.job.output.join('\n'));
  assert.equal(mutationAttempts.length, 1, 'the unapproved entry makes no enqueue mutation');
  assert.deepEqual(unapproved.queueCalls.filter(({ operation }) => operation === 'enqueue'), []);
  assert.deepEqual(unexpectedCalls, []);
  assert.ok(mutationAttempts[0].seen.includes('deferral approval'), 'the approval is read before enqueue');
  assertNoReservation();
});

// new behaviour: the same live pinned Claude job submits, observes and withdraws its native queue entry.
test('ANTI-REGRESSION: native queue accepts only a verified pinned Claude job with passed checks', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, assertNoReservation, unexpectedCalls, checks, repository } = queueDeliveryWorld(t, { claude: true });
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const read = { operation: 'read', number };
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const run = async (condition, options, exit, notice, /** @type {object[] | undefined} */ calls = undefined) => {
    const { job, result, queueCalls, invocationHistory, invocationOutput } = command(fixture, options);
    const actual = await result;
    const output = invocationOutput();
    assert.deepEqual(unexpectedCalls, [], condition);
    assert.equal(actual, exit, `${condition}: ${output}`);
    assert.match(output, notice, condition);
    if (calls) assert.deepEqual(queueCalls, calls, condition);
    else assert.deepEqual(queueCalls.filter(({ operation }) => operation !== 'read'), [], condition);
    assert.equal(invocationHistory().some(({ phase }) => phase === 'merged'), false, condition);
    assertNoReservation();
    return { job, output };
  };
  const { job, output } = await run('the verified pinned Claude job submits', { mode: '--queue-submit' }, 0,
    /\benqueued\b/i, [read, { operation: 'enqueue', id: [id], head: [head] }]);
  for (const value of [`${DELIVERY_REPO}#${number}`, head, entry]) assert.ok(output.includes(value), output);

  const recorded = { existingJob: job, entryId: entry };
  await run('the same Claude job observes its recorded entry', {
    ...recorded, mode: '--queue-status', observations: [{ pull: occupied }],
  }, 75, /\b(queued|pending)\b/i, [read]);
  await run('the same Claude job withdraws its recorded entry after a hold', {
    ...recorded, mode: '--queue-withdraw', marked: true, observations: [{ pull: occupied }, {}],
  }, 0, /\bwithdrawn\b/i, [read, { operation: 'dequeue', id: [id] }, read]);
  await run('a replacement entry is not withdrawn', {
    ...recorded, mode: '--queue-withdraw', marked: true,
    observations: [{ pull: { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, id: other.entry } } }],
  }, 1, /\breplacement\b/i, [read]);

  await run('the workflow label names another version', { workflowLabel: other.head }, 1, /\bworkflow\b/i);
  await run('the workflow root is absent', { missingWorkflowRoot: true }, 1, /\bworkflow\b/i);
  const drifted = 'scripts/lib/workflow-pin.mjs';
  const contract = join(repository, drifted);
  const saved = readFileSync(contract);
  try {
    writeFileSync(contract, Buffer.concat([saved, Buffer.from('// drift\n')]));
    await run('the tracked workflow input drifted', {}, 1, /workflow-pin\.mjs/u);
  } finally {
    writeFileSync(contract, saved);
  }
  await run('the card carries an owner hold', { marked: true }, 1, /show-me-first/u);
  await run('the card marker read has another page', { paginatedLabels: true }, 1, /\blabels\b/i);
  await run('the card marker read includes GraphQL errors', { partialCard: true }, 1, /\bincomplete\b/i);
  await run('the saved review covers a stale head', { savedHead: other.head }, 1, /\bsaved\b/i);
  await run('the published review covers a stale head', { publishedHead: other.head }, 1, /\bpublished\b/i);
  for (const bucket of ['fail', 'cancel']) {
    await run(`the required sweep check reports ${bucket}`, { reports: [checks[0], { ...checks[1], bucket }] },
      1, new RegExp(`required check.*sweep-scope.*${bucket}`, 'i'));
  }

  // new behaviour: the same job whose pinned head changes the settings file by a Tier 4 add-on (greptile on) against
  // fetched main's, with no owner approval at that head, submits nothing: card #275's acceptance criteria 2 and 3, by
  // the tier table at the job base.
  const settingsRepository = mkdtempSync(join(tmpdir(), 'queue-settings-'));
  t.after(() => rmSync(settingsRepository, { recursive: true, force: true }));
  committedRoot(settingsRepository, pinGit, {
    '.agents/factory-settings.json': settingsText(),
    'scripts/lib/runtimes.mjs': readFileSync(new URL('./runtimes.mjs', import.meta.url), 'utf8'),
  });
  writeFileSync(join(settingsRepository, '.agents', 'factory-settings.json'), settingsText({ greptile: true }));
  pinGit(settingsRepository, 'commit', '-q', '-am', 'greptile');
  const owed = command({ ...fixture, head: pinGit(settingsRepository, 'rev-parse', 'HEAD') }, { settingsRepository, statuses: {} });
  const owedExit = await owed.result;
  const owedOutput = owed.invocationOutput();
  assert.deepEqual(unexpectedCalls, [], owedOutput);
  assert.deepEqual({ exit: owedExit, writes: owed.queueCalls.filter(({ operation }) => operation !== 'read') }, { exit: 1, writes: [] }, owedOutput);
  assert.match(owedOutput, /\bsettings\b/u);
  assert.doesNotMatch(owedOutput, /cannot be judged|unexpected/u);
  assertNoReservation();
});

// new behaviour: readback and withdrawal settle the exact native entry without taking a local delivery lane.
test('ANTI-REGRESSION: Herdr observes and withdraws only the exact native queue entry', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const moved = {
    headRefOid: other.head, isInMergeQueue: true,
    mergeQueueEntry: { ...occupied.mergeQueueEntry, pullRequest: { id, number, headRefOid: other.head } },
  };
  const replaced = { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, id: 'MQE_replacement' } };
  const foreign = { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, pullRequest: { id: other.id, number, headRefOid: head } } };
  const merged = { state: 'MERGED', mergedAt: MERGED_PR.mergedAt, mergeCommit: MERGED_PR.mergeCommit };
  const terminalEvents = [
    { __typename: 'MergedEvent', id: 'ME_queue_alpha', commit: merged.mergeCommit },
    { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_merged', reason: 'merged' },
  ];
  const mergedOriginal = { ...merged, timelineItems: queueTimeline([queueAddition(additionId), ...terminalEvents]) };
  const replacementAdditionId = 'ATMQE_queue_replacement';
  const replacementHistory = [
    queueAddition(additionId),
    { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_evicted', reason: 'evicted' },
    queueAddition(replacementAdditionId),
  ];
  const mergedReplacement = { ...merged, timelineItems: queueTimeline([...replacementHistory, ...terminalEvents]) };
  // These fixture hashes were computed independently from the literal tuples.
  const admissionReceipt = 'cafc54f8758da9e37a76b561be9952dd71580dd6a022415484c9aed0941faf6b';
  const replacementReceipt = '2172017027028a986633e25d6bdea69bebb8b855f96b709d16c7a4199e479958';
  const read = { operation: 'read', number };
  const enqueue = { operation: 'enqueue', id: [id], head: [head] };
  const dequeue = { operation: 'dequeue', id: [id] };

  const run = async (condition, options, exit, calls, notice = /./u, identities = [], mergedLabel = false) => {
    const { job, result, queueCalls, invocationHistory, invocationOutput } = command(fixture, options);
    const actual = await result;
    const output = invocationOutput();
    assert.deepEqual(unexpectedCalls, [], condition);
    assert.equal(actual, exit, `${condition}: ${output}`);
    assert.deepEqual(queueCalls, calls, condition);
    const labels = invocationHistory();
    assert.deepEqual(labels.filter(({ phase }) => phase === 'merged'), mergedLabel
      ? [{ address: job.address, phase: 'merged', repo: DELIVERY_REPO, pr: number }] : [], condition);
    if (exit === 74 || exit === 75) {
      assert.doesNotMatch(output, /Delivery stopped/i, condition);
      assert.equal(labels.some(({ phase }) => phase === 'stopped'), false, condition);
    }
    assert.match(output, notice, condition);
    for (const value of identities) assert.ok(output.includes(value), `${condition}: ${output}`);
    if (options.mode === '--queue-withdraw' && exit !== 0) assert.doesNotMatch(output, /\bwithdrawn\b/i, condition);
    assertNoReservation();
    return output;
  };

  const target = [`${DELIVERY_REPO}#${number}`, head];
  const exactEntry = [...target, entry];
  const issuedReceipt = [...target, `${entry} (admission receipt ${admissionReceipt})`];
  await t.test('enqueue reports the verified admission receipt', async () => {
    await run('enqueue with a distinct group commit', {}, 0, [read, enqueue], /\benqueued\b/i, issuedReceipt);
  });
  await t.test('readback reports the same verified admission receipt', async () => {
    await run('read back the original entry after an unreadable enqueue', {
      enqueueReply: '{', observations: [{ pull: occupied }],
    }, 0, [read, enqueue, read], /\bobserved\b/i, issuedReceipt);
  });
  const nonconfirming = JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: null } } });
  for (const [condition, observation] of [
    ['no occupied entry', {}],
    ['another repository', { repoId: 'R_other_repository', pull: occupied }],
    ['another PR in the entry', { pull: foreign }],
    ['a moved branch head', { pull: moved }],
    ['unreadable observation', { unreadable: true }],
  ]) {
    await run(`unknown submission with ${condition}`, { enqueueReply: nonconfirming, observations: [observation] },
      74, [read, enqueue, read], /\bunknown\b/i, target);
  }

  await t.test('an occupied entry with ambiguous admission history leaves submission unknown', async () => {
    const output = await run('unknown submission with an eviction and readdition', {
      enqueueReply: nonconfirming,
      observations: [{ pull: { ...replaced, timelineItems: queueTimeline(replacementHistory) } }],
    }, 74, [read, enqueue, read], /\bunknown\b/i, target);
    assert.doesNotMatch(output, /\badmission receipt\b/i);
  });

  const discovery = { mode: '--queue-status' };
  const status = { ...discovery, entryId: entry };
  await run('discover the exact occupied entry without an ID', { ...discovery, observations: [{ pull: occupied }] },
    0, [read], /\bobserved\b/i, exactEntry);
  await run('discovery cannot confirm a merge', { ...discovery, observations: [{ pull: merged }] }, 1, [read]);
  await run('the recorded entry is active', { ...status, observations: [{ pull: occupied }] },
    75, [read], /\b(queued|pending)\b/i, exactEntry);
  await run('the recorded entry is unmergeable', {
    ...status, observations: [{ pull: { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, state: 'UNMERGEABLE' } } }],
  }, 1, [read], /\bunmergeable\b/i, exactEntry);
  await run('status response is unreadable', { ...status, observations: [{ unreadable: true }] }, 74, [read], /\bunknown\b/i);
  for (const [condition, pull, marked] of [
    ['the card has a hold marker', occupied, true],
    ['the merge has a hold marker', merged, true],
    ['the branch head changed', moved, false],
    ['the queue evicted the entry', {}, false],
    ['the queue replaced the entry', replaced, false],
    ['a different head merged', { ...merged, headRefOid: other.head }, false],
    ['the merge has no valid time', { ...merged, mergedAt: 'not a timestamp' }, false],
    ['the merge has no full commit', { ...merged, mergeCommit: { oid: '293f07c' } }, false],
  ]) {
    await run(condition, { ...status, marked, observations: [{ pull }] }, 1, [read]);
  }
  const statusWithAdmission = { ...status, admissionReceipt };
  const exactMerge = [...target, merged.mergedAt, merged.mergeCommit.oid];
  const unknownAdmission = /^(?=.*\b(?:unknown|uncertain|unavailable|ambiguous|cannot|could not|unable|missing)\b)(?=.*\b(?:admission|addition|attempt|episode|history)\b)/is;
  await t.test('a recorded entry ID alone cannot confirm the original attempt merged', async () => {
    await run('the exact merge has no recorded admission receipt', { ...status, observations: [{ pull: mergedOriginal }] },
      74, [read], unknownAdmission, exactMerge);
  });
  await t.test('the recorded admission receipt confirms the exact reviewed merge', async () => {
    await run('the original attempt merged', { ...statusWithAdmission, observations: [{ pull: mergedOriginal }] },
      0, [read], /\bmerged\b/i, exactMerge, true);
  });
  await t.test('a replacement attempt on the same reviewed head holds closeout', async () => {
    await run('a replacement attempt merged the exact reviewed head', {
      ...statusWithAdmission, observations: [{ pull: mergedReplacement }],
    }, 1, [read], /\b(?:replac\w*|evict\w*)\b/i, exactMerge);
  });
  await t.test('a replacement entry’s receipt cannot confirm the original entry merged', async () => {
    await run('the original entry is paired with a genuine replacement receipt', {
      ...status, admissionReceipt: replacementReceipt,
      observations: [{ pull: mergedReplacement }],
    }, 74, [read], unknownAdmission,
    [`GitHub merged ${DELIVERY_REPO}#${number} at ${head} at ${merged.mergedAt} as ${merged.mergeCommit.oid}.`]);
  });
  await t.test('a merge with truncated history and no recorded addition holds closeout', async () => {
    const timelineItems = queueTimeline(terminalEvents, true);
    await run('the original admission is missing from the timeline window', {
      ...statusWithAdmission, observations: [{ pull: { ...merged, timelineItems } }],
    }, 74, [read], unknownAdmission, exactMerge);
  });

  const withdraw = { mode: '--queue-withdraw', entryId: entry };
  await run('withdraw the marked card’s recorded entry', { ...withdraw, marked: true, observations: [{ pull: occupied }, {}] },
    0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  await run('withdraw the recorded entry after the branch head moves', {
    ...withdraw, observations: [{ pull: moved }, { pull: { headRefOid: other.head } }],
  }, 0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  await run('refuse a replacement without dequeuing', { ...withdraw, observations: [{ pull: replaced }] }, 1, [read]);
  await run('the merge won the withdrawal race', { ...withdraw, observations: [{ pull: occupied }, { pull: merged }] },
    1, [read, dequeue, read], /\brace(?:d)?\b/i, exactEntry);
  await run('withdrawal verification is unreadable', { ...withdraw, observations: [{ pull: occupied }, { unreadable: true }] },
    74, [read, dequeue, read], /\bunknown\b/i, exactEntry);

  await t.test('status refuses a merge object ID encoded as an array', async () => {
    const malformedMerge = { ...merged, mergeCommit: { oid: [merged.mergeCommit.oid] } };
    await run('merge object ID is an array', { ...status, observations: [{ pull: malformedMerge }] }, 1, [read]);
  });
  await t.test('status preserves the live delivery when the origin lookup is unavailable', async () => {
    await run('origin repository lookup is unavailable', { ...status, originUnavailable: true }, 74, [], /\bunknown\b/i);
  });
  for (const [reason, marker] of Object.entries({
    'a different repository': { markerRepositoryId: 'R_other_repository' },
    'a different issue number': { markerCard: other.card },
    'another labels page': { paginatedLabels: true },
  })) {
    await t.test(`marked withdrawal is uncertain when the marker reply has ${reason}`, async () => {
      await run(reason, { ...withdraw, ...marker, marked: true, observations: [{ pull: occupied }] },
        74, [read], /\bunknown\b.*\bcard marker\b/i, exactEntry);
    });
  }
  await t.test('withdraws the marked card’s recorded entry when its comments have another page', async () => {
    await run('withdraw a marked entry from a card with paginated comments', {
      ...withdraw, marked: true, busyCard: true, observations: [{ pull: occupied }, {}],
    }, 0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  });
});

// new behaviour: the native queue route records job history only at its two verified outcomes, a verified admission
// (`deliver`) and a verified merge (`merge`), and once each however often the outcome is reported again.
test('queue delivery records deliver at verified admission and merge at verified merge, once each', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, unexpectedCalls } = queueDeliveryWorld(t);
  const state = mkdtempSync(join(tmpdir(), 'queue-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const fileOf = ({ card }) => join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', `${card}.jsonl`);
  const recorded = (pull = fixture) => {
    if (!existsSync(fileOf(pull))) return [];
    const { records, problems } = parseJobHistory(readFileSync(fileOf(pull), 'utf8'));
    assert.deepEqual(problems, []);
    return /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
  };
  const run = async (options, exit, pull = fixture) => {
    const { result, invocationOutput } = command(pull, { history: state, ...options });
    assert.equal(await result, exit, invocationOutput());
    assert.deepEqual(unexpectedCalls, []);
  };
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const mergedOriginal = {
    state: 'MERGED', mergedAt: MERGED_PR.mergedAt, mergeCommit: MERGED_PR.mergeCommit,
    timelineItems: queueTimeline([queueAddition(additionId),
      { __typename: 'MergedEvent', id: 'ME_queue_alpha', commit: MERGED_PR.mergeCommit },
      { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_merged', reason: 'merged' }]),
  };
  const admissionReceipt = 'cafc54f8758da9e37a76b561be9952dd71580dd6a022415484c9aed0941faf6b';
  const steps = () => recorded().map((record) => [record.event.value, record.pr.value]);

  await run({}, 0);
  assert.deepEqual(steps(), [['deliver', number]]);
  const [deliver] = recorded();
  assert.equal(deliver.at.source, 'observed');
  assert.deepEqual(deliver.phase, { value: 'deliver', source: 'observed' });
  assert.deepEqual(deliver.repository, { value: DELIVERY_REPO, source: 'observed' });
  assert.equal(deliver.issue.value, fixture.card);
  assert.deepEqual(deliver.pr, { value: number, source: 'observed' });

  await run({}, 0);
  await run({ mode: '--queue-status', observations: [{ pull: occupied }] }, 0);
  assert.deepEqual(steps(), [['deliver', number]], 'a second admission report adds no second deliver');

  const status = { mode: '--queue-status', entryId: entry, admissionReceipt, observations: [{ pull: mergedOriginal }] };
  await run(status, 0);
  assert.deepEqual(steps(), [['deliver', number], ['merge', number]]);
  const merge = recorded()[1];
  assert.equal('phase' in merge, false);
  assert.deepEqual(merge.repository, { value: DELIVERY_REPO, source: 'observed' });
  assert.deepEqual(merge.pr, { value: number, source: 'observed' });
  await run({ ...status, observations: [{ pull: mergedOriginal }] }, 0);
  assert.deepEqual(steps(), [['deliver', number], ['merge', number]], 'a second merge report adds no second merge');

  const nonconfirming = JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: null } } });
  await run({ enqueueReply: nonconfirming, observations: [{}] }, 74, other);
  assert.deepEqual(recorded(other), [], 'an unverified admission records nothing');
});

// existing behaviour: a withdrawal reports the card open again, and open is the outcome a verified admission records,
// so the withdrawal itself records nothing.
test('a queue withdrawal records nothing', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, unexpectedCalls } = queueDeliveryWorld(t);
  const state = mkdtempSync(join(tmpdir(), 'queue-withdraw-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const [fixture] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const { result, invocationOutput } = command(fixture, {
    history: state, mode: '--queue-withdraw', entryId: entry, marked: true, observations: [{ pull: occupied }, {}],
  });
  assert.equal(await result, 0, invocationOutput());
  assert.match(invocationOutput(), /\bwithdrawn\b/i);
  assert.deepEqual(unexpectedCalls, []);
  assert.deepEqual(readdirSync(state), [], 'a withdrawal wrote a history file');
});

test('Herdr delivery queues jobs on the same repository and isolates other repositories', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  assertDeliveryOff(deliveryWire(t));
  const world = deliveryWorld(t);
  const a = world.job(17);
  const b = world.job(18);
  const c = world.job(19, { repo: 'example/two' });
  /** @type {[ReturnType<ReturnType<typeof deliveryWorld>["job"]>, { result: Promise<number> }][]} */
  const holds = [];
  try {
    const first = a.go(HOLD);
    holds.push([a, first]);
    await heldDelivery(world, a, first);
    assert.deepEqual(readdirSync(world.lockRoot), [DELIVERY_LOCK_LEAF]);
    assert.equal(existsSync(join(world.lockRoot, 'R_kgDO')), false);
    const leaf = join(world.lockRoot, DELIVERY_LOCK_LEAF);
    const record = lstatSync(join(leaf, 'ready.json'), { bigint: true });
    const results = [];
    for (const path of [join(leaf, 'delivery.lock'), join(leaf, `ready-${record.dev}-${record.ino}.lock`)]) {
      const probe = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
      probe?.release();
      results.push(probe);
    }
    assert.deepEqual(results, [undefined, undefined], 'the first job holds both delivery locks');
    const stableLock = join(leaf, 'delivery.lock');
    const inode = lstatSync(stableLock).ino;
    // The record lock's first attempt reports one used-up wait; the holder retries instead of stopping.
    const recordCalls = [];
    const lockRecord = (path, options) => {
      recordCalls.push(path);
      return recordCalls.length === 1 ? undefined : lockLeadFile(path, options);
    };
    const competing = b.go(HOLD, { lockRecord });
    holds.push([b, competing]);
    await b.waitLabel(CONTENTION_WAIT);
    assert.equal(b.history().at(-1)?.phase, 'waiting');
    assert.equal(competing.done, false);
    const independent = c.go(HOLD);
    holds.push([c, independent]);
    await heldDelivery(world, c, independent);
    assert.equal(first.done, false);
    assert.equal(competing.done, false);
    assert.equal(await a.run(READY), 0);
    await stopDelivery(a, first);
    await heldDelivery(world, b, competing);
    assert.doesNotMatch(b.output.join('\n'), /could not be locked/);
    assert.equal(lstatSync(stableLock).ino, inode);
    assert.equal(externalLockProbe(stableLock), 'busy');
    await stopDelivery(b, competing);
    await stopDelivery(c, independent);

    // A job whose terminal vanishes while its record lock is busy stops on the liveness check, not after another wait.
    const gone = world.job(20);
    const vanishCalls = [];
    const vanish = (path, options) => {
      vanishCalls.push(path);
      if (vanishCalls.length > 1) return lockLeadFile(path, options);
      world.terminals.delete(gone.address);
      return undefined;
    };
    const vanished = gone.go(HOLD, { lockRecord: vanish });
    holds.push([gone, vanished]);
    await world.observed(() => vanished.done || world.sleeping(gone));
    assert.deepEqual([recordCalls.length, vanishCalls.length], [2, 1]);
    assert.equal(recordCalls[1], recordCalls[0]);
    assert.match(recordCalls[0], /ready-\d+-\d+\.lock$/);
    assert.equal(vanished.done, true);
    assert.equal(await vanished.result, 1);
    assert.match(gone.output.join('\n'), /could not verify the delivery job: no such terminal/);
    const free = await lockLeadFile(stableLock, { waitMs: 0 });
    assert.ok(free, 'the lane is free');
    free.release();

    for (const loss of ['holder process', 'terminal']) {
      const next = deliveryWorld(t);
      const runtime = await nodeProcessFixture(t, { root: next.scratch }, 'scripts/merge-watch.mjs', '--hold-delivery');
      const former = next.job(17, { pid: runtime.pid });
      const later = next.job(18);
      const holding = await heldDelivery(next, former);
      const contender = later.go(HOLD);
      await later.waitLabel(CONTENTION_WAIT);
      if (loss === 'holder process') {
        const exited = once(runtime.child, 'exit');
        runtime.child.kill('SIGTERM');
        await exited;
      } else {
        next.terminals.delete(former.address);
      }
      next.tick(5_000);
      assert.equal(await holding.result, 1);
      assert.match(former.output.join('\n'), /delivery stopped/i);
      if (loss === 'holder process') assert.equal(former.history().at(-1)?.phase, 'stopped');
      else assert.deepEqual(former.history().filter(({ phase }) => phase === 'stopped'), []);
      await heldDelivery(next, later, contender);
      await stopDelivery(later, contender);
    }
  } finally {
    for (const [job] of holds) job.stop();
    for (const [, hold] of holds) await hold.result;
  }
});

// new behaviour: a held delivery whose record lock file is replaced ends, and no later hold removes the replacement
test('ANTI-REGRESSION: a Herdr delivery holder stops when its record lock is replaced', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job17 = world.job(17);
  const job18 = world.job(18);
  const hold = job17.go(HOLD);
  let next;
  try {
    await heldDelivery(world, job17, hold);
    const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
    const sidecars = readdirSync(lane).filter((name) => /^ready-.*\.lock$/.test(name));
    assert.equal(sidecars.length, 1, `the lane holds one record lock: ${readdirSync(lane).join(', ')}`);
    const sidecar = join(lane, sidecars[0]);
    const replacement = join(lane, 'replacement.lock');
    writeFileSync(replacement, 'recovery', { flag: 'wx', mode: 0o600 });
    const replacedInode = lstatSync(replacement).ino;
    renameSync(replacement, sidecar);

    const sleeps = world.sleepCount(job17);
    world.tick(5_000);
    await world.observed(() => hold.done || world.sleepCount(job17) > sleeps);
    assert.equal(hold.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await hold.result, 1);
    assert.match(job17.output.join('\n'), /changed while locked/);

    // Whether this hold succeeds depends on whether its record reuses the inode; either way the replacement stays.
    const later = job18.go(HOLD);
    next = later;
    await world.observed(() => later.done || world.sleeping(job18));
    assert.equal(lstatSync(sidecar).ino, replacedInode);
    assert.equal(readFileSync(sidecar, 'utf8'), 'recovery');
  } finally {
    job17.stop();
    await hold.result;
    if (next) {
      job18.stop();
      await next.result;
    }
  }
});

// new behaviour: a delivery form passes over a top-level settings key its pinned copy does not know and still refuses a
// retired one beside it; the pull request's own required check judges the new key.
test('ANTI-REGRESSION: Herdr delivery holds and readies a pull request whose settings add a key its pinned copy does not know', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  await refusedSettings(t, 'preApprovedRun', '{"version":1,"herdr":true,"futureSetting":"on","preApprovedRun":true}', /preApprovedRun is retired/);

  const world = deliveryWorld(t);
  const job = world.job(17);
  writeFileSync(join(job.worktree, '.agents', 'factory-settings.json'), settingsText({ futureSetting: 'on' }));
  const hold = await heldDelivery(world, job);
  try {
    await armPrior(world, job);
    const watched = [];
    assert.equal(await job.run(['17', '--held-delivery'], { watch: async (_pr, { output, coordinated }) => {
      watched.push(coordinated.head);
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    } }), 0, job.output.join('\n'));
    assert.deepEqual(watched, [OID]);
    world.setProvider(MERGED_PR);
    assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
    assert.equal(job.history().at(-1)?.phase, 'merged', 'the exact read of the merged pull request labels the row merged');
  } finally {
    await stopDelivery(job, hold);
  }
  assert.equal(job.output.some((line) => /holds a key besides/.test(line)), false, job.output.join('\n'));
});

// new behaviour: a held delivery's merge watch reads GitHub through the watch's own read, never the delivery's own `gh`.
test("a held Herdr delivery hands its merge watch the watch's own GitHub read", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const hold = await heldDelivery(world, job);
  try {
    await armPrior(world, job);
    const ghRead = async () => { throw new Error('the stub watch makes no GitHub read'); };
    const handed = [];
    assert.equal(await job.run(['17', '--held-delivery'], { ghRead, watch: async (_pr, { output, ghExec, coordinated }) => {
      handed.push(ghExec);
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    } }), 0, job.output.join('\n'));
    assert.equal(handed.length, 1, 'the delivery opens one watch');
    assert.ok(handed[0] === ghRead, handed[0] === job.ghExec ? "the watch was handed the delivery's own gh" : 'the watch was handed another read');
  } finally {
    await stopDelivery(job, hold);
  }
});

// The Windows process chain a job's delivery runs in: the delivery under claude.exe, which the job terminal's foreground (pid 4100) started.
const windowsProcessTable = () => [
    { pid: process.pid, ppid: 4300, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4300, ppid: 4100, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
];

// new behaviour: on Windows the delivery lane, like the cap lock, accepts only a folder inside the user profile.
test('ANTI-REGRESSION: on Windows the delivery lane refuses a lane folder outside the user profile', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(world.scratch, 'outside-lanes');
  mkdirSync(lockRoot, { mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane directory must be inside the user profile on Windows.']);
  assert.deepEqual(readdirSync(lockRoot), [], 'no reservation is left in the lane folder');
  assert.notEqual(job.history().at(-1)?.phase, 'waiting', 'the job holds no waiting reservation');
});

// new behaviour: on Windows the merge-watch state folder, like the lane, accepts only a folder inside the user profile.
// The state folder is checked before the lane, so a lane the profile rule would refuse never masks it. The existing lane
// test is the control: with the default state folder inside the profile, the refusal moves on to the lane.
test('ANTI-REGRESSION: on Windows the delivery state folder is refused outside the user profile', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const outsideState = join(world.scratch, 'outside-state');
  mkdirSync(outsideState, { mode: 0o700 });
  const job = world.job(17, { watchDir: outsideState });
  const accountHome = join(world.scratch, 'account');
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot: world.lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state directory must be inside the user profile on Windows.']);
});

// new behaviour: on Windows the job proof walks the delivery's parent processes to the first claude.exe, whose parent must
// be the job terminal's foreground. The foreground passes the Linux name and folder check, so only the chain can refuse it.
test('ANTI-REGRESSION: on Windows delivery refuses a process chain with no claude.exe under the job terminal', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4200, started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4200, ppid: 4100, started: '20261126210200.000000+000', args: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoProfile' },
    { pid: 4100, ppid: 4000, started: '20261126210100.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\coordinator.mjs launch-job' },
    { pid: 4000, ppid: 1, started: '20261126210000.000000+000', args: 'powershell.exe -NoExit' },
  ];
  const overrides = { platform: 'win32', accountHome: join(world.scratch, 'account'), readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
  assert.deepEqual(readdirSync(world.lockRoot), [], 'no reservation is left in the lane folder');
  assert.notEqual(job.history().at(-1)?.phase, 'waiting', 'the job holds no waiting reservation');
});

// new behaviour: on Windows the job proof walks past the delivery's intermediate parents to the nearest claude.exe.
test('on Windows delivery passes the job proof through an intermediate parent below claude.exe', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4200, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4200, ppid: 4300, name: 'powershell.exe', started: '20261126210250.000000+000', args: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoProfile' },
    { pid: 4300, ppid: 4100, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
  ];
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the proof passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// Simulates on Linux a path the host normalize rewrites: git for Windows and Herdr print one the host form differs from.
const unnormalized = (path) => path.replace(/\/([^/]+)$/, '//$1');

// new behaviour: on Windows delivery compares the paths git and Herdr print after normalizing them, not in their own form.
test("on Windows delivery compares git's and Herdr's paths in their normalized form", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100, cwd: unnormalized(job.worktree) });
  job.terminal.cwd = unnormalized(job.root);
  const listed = gitFor(settingsText(), [], { root: unnormalized(job.root), registered: [{ path: unnormalized(job.worktree), branch: 'refs/heads/job/17' }] });
  const gitExec = (args) => {
    if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
    if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return unnormalized(job.worktree) + '\n';
    return listed(args);
  };
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, gitExec, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the worktree check passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// new behaviour: Windows paths are case-insensitive, so Herdr's launch folder in another letter case is the same folder.
test("on Windows delivery reads git's and Herdr's paths as the same folder whatever their letter case", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  job.terminal.cwd = job.root.toUpperCase();
  assert.notEqual(job.terminal.cwd, job.root);
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the worktree check passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);

  // A launch from the worktree in another letter case is the same folder too.
  const worktreeJob = world.job(18);
  assert.ok(worktreeJob.terminal.foreground);
  Object.assign(worktreeJob.terminal.foreground, { pid: 4100 });
  worktreeJob.terminal.cwd = worktreeJob.worktree.toUpperCase();
  assert.notEqual(worktreeJob.terminal.cwd, worktreeJob.worktree);
  const worktreeOverrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  assert.equal(await worktreeJob.run(HOLD, worktreeOverrides), 1, worktreeJob.output.join('\n'));
  assert.deepEqual(worktreeJob.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// new behaviour: the state folder exclusion compares case-insensitively on Windows. The registered worktree is real on disk,
// and only git's listing spells it in another letter case, so only the exclusion can refuse the state folder inside it.
test('ANTI-REGRESSION: on Windows the delivery state folder is refused inside a job worktree spelled with another letter case', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const accountHome = join(world.scratch, 'account');
  const other = join(accountHome, 'other-worktree');
  const insideOther = join(other, 'state');
  mkdirSync(insideOther, { recursive: true, mode: 0o700 });
  const job = world.job(17, { watchDir: insideOther });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const listed = gitFor(settingsText(), [], { root: job.root, registered: [
    { path: job.worktree, branch: 'refs/heads/job/17' }, { path: other.toUpperCase(), branch: 'refs/heads/job/18' }] });
  const gitExec = (args) => {
    if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
    if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return job.worktree + '\n';
    return listed(args);
  };
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot: world.lockRoot, gitExec, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state path is within a writable job or temporary directory.']);
});

// new behaviour: on Windows delivery refuses a job whose Herdr launch folder is missing, as the exact comparison did.
test('ANTI-REGRESSION: on Windows delivery refuses a job whose Herdr launch folder is missing', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  Object.assign(job.terminal, { cwd: null });
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
});

// new behaviour: on Windows delivery refuses a launch folder that names another folder, as the exact comparison did.
test('ANTI-REGRESSION: on Windows delivery refuses a job whose Herdr launch folder names another folder', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  Object.assign(job.terminal, { cwd: world.job(37, { repo: 'example/two' }).root });
  assert.equal(await job.run(HOLD, overrides), 1, `another folder: ${job.output.join('\n')}`);
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.'], 'another folder');
});

// new behaviour: the comparison resolves nothing, so a launch folder without a drive is never the current drive's folder.
test('ANTI-REGRESSION: on Windows a launch folder that names no drive is not the drive\'s folder', () => {
  for (const folder of ['\\r', 'C:r', null]) assert.equal(sameLaunchFolder(folder, 'C:\\r', 'win32'), false, String(folder));
  assert.equal(sameLaunchFolder('c:\\R', 'C:\\r', 'win32'), true);
  assert.equal(sameLaunchFolder('/r', '/r', 'linux'), true);
  assert.equal(sameLaunchFolder('/R', '/r', 'linux'), false);
});

// new behaviour: on Windows the nearest claude.exe must be a child of the job terminal's foreground, however it is named.
test('on Windows delivery refuses a nearest claude.exe that the job terminal did not start', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4300, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4300, ppid: 4000, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
    { pid: 4000, ppid: 4100, name: 'powershell.exe', started: '20261126210100.000000+000', args: 'powershell.exe -NoExit' },
  ];
  const overrides = { platform: 'win32', accountHome: join(world.scratch, 'account'), readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
});

// new behaviour: Windows has no /proc, so the delivery reads its own start time from Get-Process.
test('on Windows the delivery process start time is read through PowerShell', () => {
  const calls = [];
  const exec = (file, args, options) => {
    calls.push({ file, args, pid: options.env.FABRAIK_DELIVERY_PID });
    return '638680000000000000\r\n';
  };
  // The fake returns the string `encoding: 'utf8'` gives, which execFileSync's declared Buffer overloads do not admit.
  const start = deliveryProcessStart(4242, 'win32', /** @type {typeof execFileSync} */ (/** @type {unknown} */ (exec)));
  assert.equal(start, '638680000000000000');
  assert.deepEqual(calls, [{ file: 'powershell.exe', pid: '4242',
    args: ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id $env:FABRAIK_DELIVERY_PID).StartTime.ToUniversalTime().Ticks'] }]);
});

// new behaviour: on macOS a Claude Code delivery reserves its lane under the account's Application Support folder, which the
// delivery never creates, so a missing parent is refused by name.
test("on macOS a Claude Code delivery reserves its lane under the account's Application Support folder", { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const accountHome = join(world.scratch, 'account');
  const support = join(accountHome, 'Library', 'Application Support');
  mkdirSync(support, { mode: 0o700, recursive: true });
  const job = world.job(17);
  const readyPath = join(support, 'fabraik-delivery', DELIVERY_LOCK_LEAF, 'ready.json');
  const hold = job.go(HOLD, { platform: 'darwin', accountHome, lockRoot: undefined });
  try {
    await world.observed(() => hold.done || existsSync(readyPath));
    assert.equal(hold.done, false, job.output.join('\n'));
    assert.ok(existsSync(readyPath), 'the lane is reserved under Application Support');
  } finally {
    job.stop();
  }
  assert.equal(await hold.result, 0, job.output.join('\n'));

  const missing = deliveryWorld(t);
  const bare = join(missing.scratch, 'account');
  const refused = missing.job(17);
  assert.equal(await refused.run(HOLD, { platform: 'darwin', accountHome: bare, lockRoot: undefined }), 1, refused.output.join('\n'));
  assert.deepEqual(refused.output, [`Delivery stopped: the delivery lane parent folder ${join(bare, 'Library', 'Application Support')} does not exist.`]);
  assert.equal(existsSync(join(bare, 'Library')), false, 'nothing is created');
});

// On macOS Herdr names a native Claude Code process after its version; the shell that started it is the terminal's own process.
const MAC_CLAUDE = { argv: ['/bin/zsh', '-lic', 'claude'], status: { app: 'claude-code', state: 'done' },
  foreground: { name: '2.1.356', argv: ['claude', '--permission-mode', 'auto'], pid: process.pid + 1 } };

// new behaviour: on macOS the version-named process is Claude Code only where Herdr's status app, the process's first argument
// and the name's shape agree, and only in the job's registered worktree; a delivery lacking one stops at the worktree check.
test("on macOS Herdr delivery admits a version-named Claude Code job only with Claude Code's status and first argument in its worktree", { timeout: 60_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const refusal = 'Delivery stopped: the native job does not match its registered physical worktree.';
  const macJob = ({ status = MAC_CLAUDE.status, argv = MAC_CLAUDE.foreground.argv, inRoot = false } = {}) => {
    const world = deliveryWorld(t);
    const accountHome = join(world.scratch, 'account');
    mkdirSync(join(accountHome, 'Library', 'Application Support'), { mode: 0o700, recursive: true });
    const job = world.job(17);
    Object.assign(job.terminal, { argv: MAC_CLAUDE.argv, status, foreground: { ...MAC_CLAUDE.foreground, argv, cwd: inRoot ? job.root : job.worktree } });
    return { world, job, accountHome, darwin: { platform: 'darwin', accountHome, lockRoot: undefined } };
  };
  /** @type {[string, Parameters<typeof macJob>[0], boolean][]} */
  const refusals = [
    ['the status app is codex', { status: { app: 'codex', state: 'done' } }, true],
    ['the first argument is node', { argv: ['node', '--permission-mode', 'auto'] }, true],
    ['the foreground is in the integration root', { inRoot: true }, true],
    ['the platform is not macOS', {}, false],
  ];
  for (const [label, change, onMac] of refusals) {
    const { job, darwin: options } = macJob(change);
    assert.equal(await job.run(['--delivery-pr', '17', OID], onMac ? options : {}), 1, `${label}: ${job.output.join('\n')}`);
    assert.ok(job.output.join('\n').includes(refusal), `${label}: ${job.output.join('\n')}`);
  }

  const { world, job, accountHome, darwin } = macJob();
  const readyPath = join(accountHome, 'Library', 'Application Support', 'fabraik-delivery', DELIVERY_LOCK_LEAF, 'ready.json');
  const hold = job.go(HOLD, darwin);
  try {
    await world.observed(() => hold.done || existsSync(readyPath));
    assert.equal(hold.done, false, job.output.join('\n'));
    assert.ok(existsSync(readyPath), 'the lane is reserved under Application Support');
  } finally {
    job.stop();
  }
  assert.equal(await hold.result, 0, job.output.join('\n'));
});

// new behaviour: on macOS /private/tmp and /private/var/tmp are the physical spellings of the shared temporary folders;
// the check is lexical, so the paths need not exist and the test creates nothing under /private.
test('ANTI-REGRESSION: on macOS a merge-watch state folder under /private/tmp is refused', { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  for (const watchStateDir of ['/private/tmp/fabraik-merge-watch', '/private/var/tmp/fabraik-merge-watch']) {
    const world = deliveryWorld(t);
    const accountHome = join(world.scratch, 'account');
    mkdirSync(join(accountHome, 'Library', 'Application Support'), { mode: 0o700, recursive: true });
    const job = world.job(17);
    assert.equal(await job.run(HOLD, { platform: 'darwin', accountHome, lockRoot: undefined, watchStateDir }), 1, job.output.join('\n'));
    assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state path is within a writable job or temporary directory.'], watchStateDir);
  }
});

// new behaviour: on macOS a state folder is trusted only when every ancestor is closed to other accounts, as the cap lock's
// folder is; the observer is the hold, whose state folder check runs before any reservation.
test('ANTI-REGRESSION: on macOS a merge-watch state folder beneath a folder another account can change is refused', { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const refusal = ['Delivery stopped: the merge-watch state directory has an ancestor another account can change.'];
  const setup = (parentMode, missing) => {
    const world = deliveryWorld(t);
    const accountHome = join(world.scratch, 'account');
    mkdirSync(join(accountHome, 'Library', 'Application Support'), { mode: 0o700, recursive: true });
    const parent = join(accountHome, 'xdg');
    const owned = missing ? join(parent, 'state') : parent;
    mkdirSync(missing ? owned : join(owned, 'fabraik-merge-watch'), { mode: 0o700, recursive: true });
    chmodSync(parent, parentMode);
    const watchStateDir = join(owned, 'fabraik-merge-watch');
    return { world, job: world.job(17), options: { platform: 'darwin', accountHome, lockRoot: undefined, watchStateDir } };
  };
  for (const missing of [false, true]) {
    const { world, job, options } = setup(0o777, missing);
    const hold = job.go(HOLD, options);
    // Without the refusal the hold reserves the lane and waits; stop it so the test fails instead of hanging.
    await world.observed(() => hold.done || existsSync(join(options.accountHome, 'Library', 'Application Support', 'fabraik-delivery')));
    job.stop();
    assert.equal(await hold.result, 1, `${missing ? 'missing' : 'existing'} leaf: ${job.output.join('\n')}`);
    assert.deepEqual(job.output, refusal, missing ? 'missing leaf' : 'existing leaf');
  }

  const { world, job, options } = setup(0o755, false);
  const readyPath = join(options.accountHome, 'Library', 'Application Support', 'fabraik-delivery', DELIVERY_LOCK_LEAF, 'ready.json');
  const hold = job.go(HOLD, options);
  try {
    await world.observed(() => hold.done || existsSync(readyPath));
    assert.equal(hold.done, false, job.output.join('\n'));
    assert.ok(existsSync(readyPath), 'a parent closed to other accounts is accepted');
  } finally {
    job.stop();
  }
  assert.equal(await hold.result, 0, job.output.join('\n'));
});

// new behaviour: macOS volumes are case-insensitive, so the shared temporary folders are excluded in any spelling; the check
// is lexical and the test creates nothing under /private.
test('ANTI-REGRESSION: on macOS a merge-watch state folder under the temporary folders spelled in other capitals is refused', { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  for (const watchStateDir of ['/private/TMP/fabraik-merge-watch', '/PRIVATE/var/Tmp/fabraik-merge-watch']) {
    const world = deliveryWorld(t);
    const accountHome = join(world.scratch, 'account');
    mkdirSync(join(accountHome, 'Library', 'Application Support'), { mode: 0o700, recursive: true });
    const job = world.job(17);
    assert.equal(await job.run(HOLD, { platform: 'darwin', accountHome, lockRoot: undefined, watchStateDir }), 1, job.output.join('\n'));
    assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state path is within a writable job or temporary directory.'], watchStateDir);
  }
});

// new behaviour: macOS has no /proc, so the delivery reads its own start time and state from ps, in the C locale and UTC.
test('on macOS the delivery process start time is read through ps', () => {
  const calls = [];
  const fake = (output) => (file, args, options) => {
    calls.push({ file, args, lang: options.env.LC_ALL, zone: options.env.TZ });
    if (output instanceof Error) throw output;
    return `${output}\n`;
  };
  const read = (output) => deliveryProcessStart(4242, 'darwin', /** @type {typeof execFileSync} */ (/** @type {unknown} */ (fake(output))));
  const gone = (error) => error instanceof Error && error.message === 'Delivery stopped: the delivery process is no longer live.' && /** @type {Error & { code?: unknown }} */ (error).code === undefined;
  // Oracle: date -u -d '2026-12-23 10:00:00' +%s and date -u -d '2026-01-05 03:04:05' +%s.
  for (const [output, epoch] of [['Ss   Wed Dec 23 10:00:00 2026', '1798020000'], ['S    Mon Jan  5 03:04:05 2026', '1767582245']]) {
    const start = read(output);
    assert.equal(start, epoch, output);
    assert.match(start, /^\d+$/);
  }
  assert.throws(() => read('Mon Jan  5 03:04:05 2026'), gone, 'a row with no state is incomplete');
  assert.throws(() => read('Z    Mon Jan  5 03:04:05 2026'), { code: DELIVERY_PROCESS_EXITED }, 'a zombie has exited');
  assert.throws(() => read(Object.assign(new Error('ps failed'), { status: 1 })), gone, 'ps finds no such process');
  assert.equal(calls.length, 5);
  for (const call of calls) assert.deepEqual(call, { file: '/bin/ps', args: ['-o', 'stat=,lstart=', '-p', '4242'], lang: 'C', zone: 'UTC' });
});

// existing behaviour: coordinated delivery on macOS stays refused for a Codex job.
test('ANTI-REGRESSION: on macOS a Codex delivery is refused', { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { codex: true });
  assert.equal(await job.run(HOLD, { platform: 'darwin' }), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: coordinated delivery requires Linux.']);
  assert.deepEqual(readdirSync(world.lockRoot), [], 'no lane or reservation is created');
  assert.equal(existsSync(world.durableDir), false);
});

test('ANTI-REGRESSION: Herdr readiness waits for the new attempt after a stopped delivery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  job.terminal.labels['fabraik.delivery'] = JSON.stringify({ phase: 'stopped', reason: 'The previous delivery ended.' });
  const readyPath = join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json');
  const readiness = job.go(READY);
  let hold;
  try {
    await world.observed(() => readiness.done || world.sleeping(job));
    const waitedBeforeHold = !readiness.done;
    hold = job.go(HOLD);
    const holder = hold;
    await world.observed(() => holder.done || existsSync(readyPath));
    assert.equal(holder.done, false, job.output.join('\n'));
    assert.ok(existsSync(readyPath));
    world.tick(1_000);
    assert.equal(await readiness.result, 0, job.output.join('\n'));
    assert.equal(waitedBeforeHold, true, 'readiness waits while the new reservation is pending');
  } finally {
    job.stop();
    await readiness.result;
    await hold?.result;
  }
});

test('ANTI-REGRESSION: Herdr clears a completed wait from the reservation row', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const b = world.job(18);
  const first = a.go(HOLD);
  let competing;
  try {
    await heldDelivery(world, a, first);
    competing = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);
    assert.equal(b.history().at(-1)?.phase, 'waiting');
    a.stop();
    await first.result;
    await heldDelivery(world, b, competing);
    assert.equal(b.terminal.labels['fabraik.delivery'], undefined);
  } finally {
    a.stop();
    b.stop();
    await first.result;
    await competing?.result;
  }
});

test('ANTI-REGRESSION: Herdr releases a ready reservation without reporting failure', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const open = { phase: 'open', repo: DELIVERY_REPO, pr: 17 };
  const releases = [];
  for (const observeOpen of [false, true]) {
    const world = deliveryWorld(t);
    const job = world.job(17);
    const hold = job.go(HOLD);
    let exit;
    try {
      await heldDelivery(world, job, hold);
      if (observeOpen) {
        assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
        assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);
      }
    } finally {
      job.stop();
      exit = await hold.result;
    }
    const value = job.terminal.labels['fabraik.delivery'];
    releases.push({ exit, label: value && JSON.parse(value) });
  }
  assert.deepEqual(releases, [{ exit: 0, label: undefined }, { exit: 0, label: open }]);
});

test('ANTI-REGRESSION: Herdr viewing a delivery keeps its live reservation', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { address: 't14g', parent: 't9y' });
  const hold = job.go(HOLD);
  const open = { phase: 'open', repo: DELIVERY_REPO, pr: 17 };
  try {
    await heldDelivery(world, job, hold);
    assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
    assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);

    const labels = { ...job.terminal.labels, 'herdr.seen': '0', 'herdr.pinned': '1' };
    job.terminal.labels = labels;
    const sleepCount = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => hold.done || world.sleepCount(job) > sleepCount);

    assert.equal(hold.done, false, job.output.join('\n'));
    assert.equal(await job.run(READY), 0, job.output.join('\n'));
    assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);
  } finally {
    job.stop();
    await hold.result;
  }
});

test('ANTI-REGRESSION: Herdr readiness ignores malformed records for unrelated repositories', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const foreign = world.job(18, { repo: 'example/two' });
  const hold = job.go(HOLD);
  try {
    await heldDelivery(world, job, hold);
    const repositoryId = 'R_example_two';
    const foreignLane = join(world.lockRoot, createHash('sha256').update(repositoryId).digest('hex'));
    mkdirSync(foreignLane, { mode: 0o700 });
    const foreignReady = join(foreignLane, 'ready.json');
    writeFileSync(foreignReady, JSON.stringify({
      repositoryId, origin: 'https://github.com/example/two.git', worktree: foreign.worktree,
      terminal: { address: foreign.address },
    }), { flag: 'wx', mode: 0o600 });
    const invalidRecord = await job.run(READY);
    writeFileSync(foreignReady, '{');
    const invalidJson = await job.run(READY);
    assert.deepEqual({ invalidRecord, invalidJson }, { invalidRecord: 0, invalidJson: 0 }, job.output.join('\n'));

    // A bound job reads readiness only where its origin verifies as its bound repository, and refuses before any lease read.
    const bound = { env: { HC_TERMINAL_ID: job.address, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
    const elsewhere = (args) => args[0] === 'repo'
      ? JSON.stringify({ id: 'R_other_repository', nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } })
      : job.ghExec(args);
    let leaseReads = 0;
    const countedLease = async () => {
      leaseReads += 1;
      throw new Error('the fixture counts lease reads');
    };
    const boundElsewhere = await job.run(READY, { ...bound, ghExec: elsewhere });
    await job.run(READY, { ...bound, ghExec: elsewhere, readDeliveryLease: countedLease });
    const boundHere = await job.run(READY, bound);
    assert.deepEqual({ boundElsewhere, leaseReads, boundHere }, { boundElsewhere: 1, leaseReads: 0, boundHere: 0 }, job.output.join('\n'));

    // A bound job whose origin verifies reads only its bound repository's lane, so a lease recorded for another repository id is not ready.
    rmSync(foreignReady);
    const foreignHold = foreign.go(HOLD);
    try {
      await world.observed(() => foreignHold.done || world.sleeping(foreign));
      assert.equal(foreignHold.done, false, foreign.output.join('\n'));
      assert.equal(await foreign.run(READY), 0, foreign.output.join('\n'));
      const boundToOther = { env: { HC_TERMINAL_ID: foreign.address, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
      const verifiesAsBound = (args) => args[0] === 'repo'
        ? JSON.stringify({ id: DELIVERY_ID, nameWithOwner: 'example/two', defaultBranchRef: { name: 'main' } })
        : foreign.ghExec(args);
      const sleeps = world.sleepCount(foreign);
      const otherLease = foreign.go(READY, { ...boundToOther, ghExec: verifiesAsBound });
      await world.observed(() => otherLease.done || world.sleepCount(foreign) > sleeps);
      if (!otherLease.done) world.tick(1_000);
      assert.equal(await otherLease.result, 75, foreign.output.join('\n'));
    } finally {
      foreign.stop();
      await foreignHold.result;
    }
  } finally {
    job.stop();
    await hold.result;
  }
});

// new behaviour: a bound Claude job reserves and submits only where its origin verifies as its bound repository id, and a
// mismatch is refused before the lane, the lease or the native queue.
test('a bound Claude delivery refuses an origin that is not its bound repository before any lane read', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const bound = (repositoryId) => ({ env: { HC_TERMINAL_ID: job.address, PRE_APPROVED_RUN_REPO: repositoryId } });
  const refused = job.go(HOLD, bound('R_other_repository'));
  await world.observed(() => refused.done || world.sleeping(job));
  const held = !refused.done;
  if (held) {
    // A held reservation is released before the test fails, so the failure cannot hang.
    try {
      await heldDelivery(world, job, refused);
    } finally {
      await stopDelivery(job, refused);
      job.restart();
    }
  }
  const hold = { held, status: held ? 'released' : await refused.result, lanes: readdirSync(world.lockRoot), receipt: existsSync(world.durable) };

  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t, { claude: true });
  const [fixture] = QUEUE_PULLS;
  const elsewhere = command(fixture, { boundRepository: 'R_other_repository' });
  const submit = { status: await elsewhere.result, enqueues: mutationAttempts.length };
  assert.deepEqual({ hold, submit }, {
    hold: { held: false, status: 1, lanes: [], receipt: false },
    submit: { status: 1, enqueues: 0 },
  }, `${job.output.join('\n')}\n${elsewhere.invocationOutput()}`);
  assertNoReservation();

  // The binding is the job's Herdr record label, not the caller's environment: an environment that omits the mark or
  // names another id cannot drop or replace it.
  const recorded = { held: false, status: 1, lanes: [], receipt: false };
  const holdWithRecord = async (recordId, env) => {
    const recordWorld = deliveryWorld(t);
    const recordJob = recordWorld.job(17);
    recordJob.terminal.labels['fabraik.repository'] = recordId;
    const attempt = recordJob.go(HOLD, { env: { HC_TERMINAL_ID: recordJob.address, ...env } });
    await recordWorld.observed(() => attempt.done || recordWorld.sleeping(recordJob));
    const heldNow = !attempt.done;
    if (heldNow) {
      try {
        await heldDelivery(recordWorld, recordJob, attempt);
      } finally {
        await stopDelivery(recordJob, attempt);
        recordJob.restart();
      }
    }
    return { held: heldNow, status: heldNow ? 'released' : await attempt.result, lanes: readdirSync(recordWorld.lockRoot), receipt: existsSync(recordWorld.durable) };
  };
  assert.deepEqual({
    recordOnly: await holdWithRecord('R_other_repository', {}),
    recordOverEnvironment: await holdWithRecord('R_other_repository', { PRE_APPROVED_RUN_REPO: DELIVERY_ID }),
    environmentOverRecord: await holdWithRecord(DELIVERY_ID, { PRE_APPROVED_RUN_REPO: 'R_other_repository' }),
  }, { recordOnly: recorded, recordOverEnvironment: recorded, environmentOverRecord: recorded }, 'the record decides the binding');
  const recordedHolder = deliveryWorld(t);
  const recordedJob = recordedHolder.job(17);
  recordedJob.terminal.labels['fabraik.repository'] = DELIVERY_ID;
  await stopDelivery(recordedJob, await heldDelivery(recordedHolder, recordedJob, recordedJob.go(HOLD)));

  const holder = await heldDelivery(world, job, job.go(HOLD, bound(DELIVERY_ID)));
  await stopDelivery(job, holder);
  const here = command(fixture, { boundRepository: DELIVERY_ID });
  assert.equal(await here.result, 0, here.invocationOutput());
  assert.deepEqual(here.queueCalls.filter(({ operation }) => operation === 'enqueue').length, 1, here.invocationOutput());
  assert.deepEqual(unexpectedCalls, []);
});

// existing behaviour: a held delivery whose readiness record was replaced ends instead of sleeping again
test('ANTI-REGRESSION: Herdr readiness requires the original locked record', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { codex: true });
  const holder = await heldDelivery(world, job);
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  const ready = join(lane, 'ready.json');
  const replacement = join(lane, 'replacement.json');
  const record = readFileSync(ready);
  try {
    const originalInode = lstatSync(ready).ino;
    writeFileSync(replacement, record, { flag: 'wx', mode: 0o600 });
    renameSync(replacement, ready);
    assert.notEqual(lstatSync(ready).ino, originalInode);
    assert.deepEqual(readFileSync(ready), record);
    assert.equal(externalLockProbe(join(lane, 'delivery.lock')), 'busy', 'the same-repository lock remains held');

    assert.equal(await job.run(READY), 1, 'the unlocked replacement cannot confirm readiness');
    assert.match(job.output.at(-1) ?? '', /reservation/i);

    const sleeps = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => holder.done || world.sleepCount(job) > sleeps);
    assert.equal(holder.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await holder.result, 1);
    assert.match(job.output.join('\n'), /ready\.json has more than one link/);
  } finally {
    job.stop();
    await holder.result;
  }
  assert.deepEqual(readFileSync(ready), record, 'the prior holder leaves the replacement alone');
});

// existing behaviour: a held delivery whose readiness record stops being a private file ends
test('ANTI-REGRESSION: a Herdr delivery holder stops when its readiness record stops being private', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { codex: true });
  const holder = await heldDelivery(world, job);
  try {
    chmodSync(join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json'), 0o644);
    const sleeps = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => holder.done || world.sleepCount(job) > sleeps);
    assert.equal(holder.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await holder.result, 1);
    assert.match(job.output.join('\n'), /not an owned private file/);
  } finally {
    job.stop();
    await holder.result;
  }
});

// existing behaviour: a Codex job's launch cwd must be the repository root
test('ANTI-REGRESSION: Herdr delivery refuses a Codex job not launched from the repository root', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const refused = world.job(17, { codex: true });
  refused.terminal.cwd = refused.worktree;
  assert.equal(await refused.run(['--delivery-pr', '17', OID]), 1, refused.output.join('\n'));
  assert.ok(refused.output.join('\n').split('\n').includes('Delivery stopped: the native job does not match its registered physical worktree.'), refused.output.join('\n'));
  const allowed = world.job(18, { codex: true });
  const hold = await heldDelivery(world, allowed);
  await stopDelivery(allowed, hold);
});

// The launch folder and exactly the labels a start sent its job's terminal, so a fixture default cannot hide a missing label.
function adoptLaunch(job, started) {
  const launch = started.runs().at(-1);
  job.terminal.cwd = launch[launch.indexOf('--cwd') + 1];
  job.terminal.labels = {};
  for (const [index, arg] of launch.entries()) {
    if (launch[index - 1] !== '--label') continue;
    const at = arg.indexOf('=');
    job.terminal.labels[arg.slice(0, at)] = arg.slice(at + 1);
  }
}

// new behaviour: a Claude job that start launches runs from the root, its Claude session in the worktree
test('a Claude job that start launches fresh passes the delivery worktree match', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(5);
  committedRoot(job.root);
  const started = jobFixture({ root: job.root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, job.root)], pages: READY_BOARD() });
  assert.equal(await started.start(5), 0, started.lines.join('\n'));
  adoptLaunch(job, started);
  await stopDelivery(job, await heldDelivery(world, job));
});

// new behaviour: an enrolled project's Claude job runs from the Home, which owns its workflow: the job is launched at the Home
// root, pinned to the Home's reviewed main in the Home's store, and told it is a Home job.
test("ANTI-REGRESSION: coordinator home: an enrolled Claude job launches at the Home root pinned to the Home's reviewed commit with the Home job prompt", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = committedRoot(dirname(dirname(enrolled)), pinGit, { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'] }),
    [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled, repository,
    repositoryId: 'R_enrolled', board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
  const homeMain = pinGit(home, 'rev-parse', 'refs/heads/main');
  assert.notEqual(homeMain, pinGit(enrolled, 'rev-parse', 'refs/heads/main'), 'the Home and the clone pin different commits');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  const git = gitFor(settingsText({ runtimes: ['claude'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository, git }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.equal(runFlag(run, '--cwd'), home, run.join(' '));
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  assert.ok(run.includes(`FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`), run.join(' '));
  assert.ok(runLabels(run).includes(`fabraik.workflow=${homeMain}`), runLabels(run).join(' '));
  assert.equal(run.at(-1), 'Run the resume skill for card #5 of the Home project enrolled as a Herdr job, from the Home root.');
  assert.equal(run.at(-1), coordinatorModule.homeJobPrompt(5, 'enrolled'));
});

// new behaviour: a Claude job that start resumes runs from the root, its Claude session in the worktree
test('a Claude job that start resumes passes the delivery worktree match', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(5);
  const main = pinGit(committedRoot(job.root), 'rev-parse', 'refs/heads/main');
  const started = resumeFixture(job.root);
  addKept(started, 't11', 5, 'live');
  launchesReplacement(started, 't20', workflowLabels(main));
  assert.equal(await started.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, started.lines.join('\n'));
  adoptLaunch(job, started);
  await stopDelivery(job, await heldDelivery(world, job));
});

// new behaviour: a Claude job is admitted only while its live Claude session is in its registered worktree
test('ANTI-REGRESSION: Herdr delivery admits a Claude job only while its live Claude session is in its registered worktree', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const refusal = 'Delivery stopped: the native job does not match its registered physical worktree.';
  const refuses = async (card, edit) => {
    const job = world.job(card);
    edit(job.terminal, job);
    assert.equal(await job.run(['--delivery-pr', String(card), OID]), 1, job.output.join('\n'));
    assert.ok(job.output.join('\n').split('\n').includes(refusal), job.output.join('\n'));
  };
  await refuses(31, (terminal, job) => { terminal.foreground.cwd = job.root; });
  await refuses(32, (terminal) => { terminal.foreground.cwd = world.job(36).worktree; });
  await refuses(33, (terminal) => { delete terminal.foreground; });
  await refuses(34, (terminal, job) => { terminal.foreground = { name: 'bash', cwd: job.worktree }; });
  await refuses(35, (terminal) => { terminal.cwd = world.job(37, { repo: 'example/two' }).root; });
  await refuses(38, (terminal, job) => { terminal.cwd = job.worktree; terminal.foreground = { name: 'bash', cwd: job.worktree }; });

  const root = world.job(17);
  await stopDelivery(root, await heldDelivery(world, root));
  const relaunched = world.job(18);
  relaunched.terminal.cwd = relaunched.worktree;
  await stopDelivery(relaunched, await heldDelivery(world, relaunched));
});

const WATCH_SELF = { pid: process.pid, ppid: 1, started: WATCH_TIME, args: 'node scripts/merge-watch.mjs 17 --held-delivery' };

// The real event route handles its record, while the fixture controls the process table and hook replies.
function deliveryEventHost(world, { failDelete = false } = {}) {
  const calls = [];
  const ended = [];
  const claims = [];
  const hooks = new Set();
  const beforeClose = Promise.withResolvers();
  const started = Promise.withResolvers();
  const closing = Promise.withResolvers();
  const routeOptions = {
    stateDir: world.watchStateDir,
    readProcessTable: () => [WATCH_SELF, ...world.watchProcesses],
    endProcess: async (row) => { ended.push(row.pid); },
    sleep: async (_ms, value) => value,
    ghExec: (args) => {
      calls.push(args);
      const line = args.join(' ');
      if (line === 'api repos/{owner}/{repo}') return '{"full_name":"example/one"}';
      if (line === 'api --paginate --slurp repos/example/one/hooks?per_page=100') {
        return JSON.stringify([[...hooks].map((id) => ({ id, name: 'cli', active: true, created_at: RUN_AT }))]);
      }
      if (line === 'api -X DELETE repos/example/one/hooks/77') {
        if (failDelete) throw new Error('fixture hook deletion refused');
        hooks.delete(77);
        return '';
      }
      const ordinary = new Map([
        ['pr view 17 --json baseRefName,headRefName,isCrossRepository', '{"baseRefName":"main","headRefName":"job/17","isCrossRepository":false}'],
        ['api repos/{owner}/{repo}/branches/main', '{"protected":false}'],
        ['api --paginate --slurp repos/{owner}/{repo}/rules/branches/main', '[[]]'],
        ['pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest', JSON.stringify({ state: 'MERGED', mergeStateStatus: 'CLEAN', headRefOid: OID, autoMergeRequest: null })],
      ]);
      assert.ok(ordinary.has(line), `unexpected watcher provider call: ${line}`);
      return ordinary.get(line);
    },
    spawnForwarder: async (args, { onStderr, onExit }) => {
      calls.push(args);
      world.watchProcesses.push(WATCH_LAUNCH, WATCH_FORWARD);
      hooks.add(77);
      onStderr('Forwarding Webhook events from GitHub');
      return {
        pid: WATCH_LAUNCH.pid,
        stop: async () => {
          world.watchProcesses.length = 0;
          onExit(null);
        },
      };
    },
  };
  const open = (coordinated) => {
    const options = { ...routeOptions, coordinated: coordinated && {
      ...coordinated,
      beforeForward: () => {
        claims.push(JSON.parse(readFileSync(world.watchFile, 'utf8')));
        return coordinated.beforeForward();
      },
    } };
    return openEventRoute(options);
  };
  const watch = async (pr, { coordinated, untilSignal, output }) => {
    assert.equal(pr, '17');
    try {
      const route = await open(coordinated);
      world.watchProcesses.push(WATCH_SELF);
      started.resolve(undefined);
      await untilSignal();
      closing.resolve(undefined);
      await beforeClose.promise;
      await route.close();
    } catch (error) {
      output.log(/** @type {Error} */ (error).message);
    }
    return 1;
  };
  const watchCommand = (pr, { output, coordinated, untilSignal }) => mergeWatch([pr], {
    output, untilSignal,
    ghExec: routeOptions.ghExec,
    openRoute: () => open(coordinated),
  });
  const standalone = (lines) => watchCommand('17', {
    output: { log: (line) => lines.push(line), error: () => {} }, coordinated: undefined, untilSignal: undefined,
  });
  return { started: started.promise, closing: closing.promise, releaseCleanup: () => beforeClose.resolve(undefined),
    watch, watchCommand, standalone, calls, ended, claims, hooks };
}

async function armPrior(world, job) {
  assert.equal(await job.run(ARM_PREVIOUS), 0, job.output.join('\n'));
  return readFileSync(world.durable, 'utf8');
}

test('ANTI-REGRESSION: a held Herdr watch pins every GitHub subprocess to its verified repository', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const calls = join(world.scratch, 'gh-calls.jsonl');
  const hook = join(world.scratch, 'hook');
  const stopped = join(world.scratch, 'forwarder-stopped');
  const extension = join(world.scratch, 'gh-webhook.cjs');
  const record = `
const { appendFileSync, existsSync, unlinkSync, writeFileSync } = require('node:fs');
const args = process.argv.slice(2);
const record = (tool) => appendFileSync(${JSON.stringify(calls)}, JSON.stringify({
  tool, args, target: [process.env.GH_HOST, process.env.GH_REPO],
}) + '\\n');
`;
  writeFileSync(extension, `${record}
record('extension');
const expiry = setTimeout(() => process.exit(1), 30_000);
process.once('SIGTERM', () => {
  writeFileSync(${JSON.stringify(stopped)}, '');
  clearTimeout(expiry);
});
writeFileSync(${JSON.stringify(hook)}, '');
process.stderr.write('Forwarding Webhook events from GitHub\\n');
`);
  const fake = installFakeGh('held-watch-gh-', `${record}
record('gh');
const hook = ${JSON.stringify(hook)};
const command = args.join(' ');
if (command.startsWith('webhook forward --repo example/one --events ')) {
  const { spawn } = require('node:child_process');
  // Reap the extension after both processes receive the watch's group stop.
  process.on('SIGTERM', () => {});
  const child = spawn(process.execPath, [${JSON.stringify(extension)}, ...args.slice(1)], { stdio: 'inherit' });
  child.once('exit', (code) => { process.exitCode = code ?? 1; });
} else if (command === 'api -X DELETE repos/example/one/hooks/77') {
  unlinkSync(hook);
} else {
  const replies = {
    'api --paginate --slurp repos/example/one/hooks?per_page=100':
      [existsSync(hook) ? [{ id: 77, name: 'cli', active: true, created_at: ${JSON.stringify(RUN_AT)} }] : []],
    'pr view 17 --json baseRefName,headRefName,isCrossRepository': { baseRefName: 'main', headRefName: 'job/17', isCrossRepository: false },
    'api repos/{owner}/{repo}/branches/main': { protected: false },
    'api --paginate --slurp repos/{owner}/{repo}/rules/branches/main': [[]],
    'pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest': { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefOid: ${JSON.stringify(OID)}, autoMergeRequest: null },
    'pr checks 17 --required --json name,bucket,link': [],
  };
  if (!Object.hasOwn(replies, command)) throw new Error('unexpected provider call: ' + command);
  process.stdout.write(JSON.stringify(replies[command]));
}
`);
  t.after(fake.cleanup);
  const { BOARD_TOOLKIT_GH } = /** @type {{ BOARD_TOOLKIT_GH: string }} */ (fake.env());
  const shadow = { BOARD_TOOLKIT_GH, GH_HOST: 'shadow.invalid', GH_REPO: 'shadow.invalid/example/wrong' };
  const saved = new Map(Object.keys(shadow).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, shadow);

  const holder = job.go(HOLD);
  try {
    await heldDelivery(world, job, holder);
    await armPrior(world, job);
    const status = await job.run(['17', '--held-delivery'], {
      ghExec: (...invocation) => {
        const [args] = invocation;
        if (args[0] === 'repo' || args.includes(DELIVERY_FIELDS)) return job.ghExec(args);
        return Reflect.apply(runGh, undefined, invocation);
      },
    });
    assert.equal(status, 0, job.output.join('\n'));
    assert.equal(job.history().at(-1)?.phase, 'open');
    assert.equal(existsSync(world.watchFile), false);
    assert.equal(existsSync(stopped), true, 'the extension received the stop signal');
    assert.equal(existsSync(hook), false, 'the watch deleted its recorded hook');
  } finally {
    await stopDelivery(job, holder);
  }

  const receipts = readFileSync(calls, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
  const commands = receipts.map(({ tool, args }) => [tool, ...args].join(' '));
  const events = 'pull_request,push,check_run,status,workflow_job';
  for (const command of [
    'gh pr view 17 --json baseRefName,headRefName,isCrossRepository',
    'gh api repos/{owner}/{repo}/branches/main',
    'gh pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest',
    'gh pr checks 17 --required --json name,bucket,link',
    `gh webhook forward --repo example/one --events ${events}`,
    `extension forward --repo example/one --events ${events}`,
    'gh api -X DELETE repos/example/one/hooks/77',
  ]) {
    assert.equal(commands.filter((actual) => actual === command).length, 1, `one actual process for ${command}`);
  }
  assert.deepEqual(receipts.map(({ target }, index) => [commands[index], target]),
    commands.map((command) => [command, ['github.com', 'github.com/example/one']]));
});

test('ANTI-REGRESSION: a stopped Herdr auto-merge settles before the next delivery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  assertDeliveryOff(deliveryWire(t));
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const outsider = world.job(18);
  const b = world.job(19, { codex: true });
  const codexFirst = await heldDelivery(world, b);
  assert.equal(await b.run(ARM_PREVIOUS), 1);
  assert.equal(existsSync(world.durableDir), false, 'a Codex holder cannot create the protected directory');
  await stopDelivery(b, codexFirst);

  const owned = await heldDelivery(world, a);
  assert.equal(await outsider.run(ARM_PREVIOUS), 1);
  assert.equal(existsSync(world.durable), false);
  const armed = await armPrior(world, a);
  assert.equal(await a.run(['--delivery-pr', '18', OID, '--arm']), 1);
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  world.setProvider(QUEUED_PR);
  await stopDelivery(a, owned);
  a.exitHolder();
  assert.equal(a.terminal.state, 'live');
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  rmSync(join(world.lockRoot, DELIVERY_LOCK_LEAF), { force: true, recursive: true });

  const codexSuccessor = world.job(20, { codex: true });
  const recovering = codexSuccessor.go(HOLD);
  const priorReads = () => world.reads.filter(({ address }) => address === codexSuccessor.address);
  await codexSuccessor.waitLabel(PREVIOUS_WAIT);
  await world.observed(() => recovering.done || world.sleeping(codexSuccessor, 5_000));
  const sleepCount = world.sleepCount(codexSuccessor);
  const readiness = codexSuccessor.go(READY);
  await world.observed(() => readiness.done || world.sleepCount(codexSuccessor) > sleepCount);
  world.tick(1_000);
  assert.equal(await readiness.result, 75, codexSuccessor.output.join('\n'));
  assert.equal(recovering.done, false, 'a local readiness timeout does not cancel its holder');
  let elapsed = 1_000;
  for (const [index, at] of [5_000, 15_000, 35_000, 74_000].entries()) {
    world.tick(at - elapsed);
    await world.observed(() => recovering.done || priorReads().length === index + 2);
    assert.equal(recovering.done, false);
    assert.equal(priorReads().at(-1)?.at, priorReads()[0].at + at);
    elapsed = at;
    await world.observed(() => recovering.done || world.sleeping(codexSuccessor));
  }
  assert.equal(codexSuccessor.history().at(-1)?.reason, PREVIOUS_WAIT);
  assert.deepEqual(readdirSync(join(world.lockRoot, DELIVERY_LOCK_LEAF)).sort(), ['delivery.lock', 'receipt-write.lock'],
    'pending settlement publishes no readiness');
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  world.setProvider(MERGED_PR);
  // Advance the local probes one deadline at a time while keeping the same holder alive across windows.
  for (let advanced = 0; advanced < 74_000; advanced += 5_000) {
    world.tick(Math.min(5_000, 74_000 - advanced));
    await world.observed(() => recovering.done || world.sleeping(codexSuccessor, 1));
  }
  await world.observed(() => recovering.done || priorReads().length === 6);
  await heldDelivery(world, codexSuccessor, recovering);
  assert.equal(priorReads().at(-1)?.at, priorReads()[0].at + 148_000);
  assert.equal(existsSync(world.durable), false);
  assert.equal(archivedDeliveryReceipt(world), armed, 'the Codex successor archives the exact terminal receipt');
  await stopDelivery(codexSuccessor, recovering);
  const claudeSuccessor = world.job(21);
  const cleaned = await heldDelivery(world, claudeSuccessor);
  assert.equal(existsSync(world.durable), false);
  assert.equal(archivedDeliveryReceipt(world), armed, 'the Claude successor leaves the archive intact');
  await stopDelivery(claudeSuccessor, cleaned);

  const surplus = deliveryWorld(t);
  const surplusFirst = surplus.job(17);
  const surplusHold = await heldDelivery(surplus, surplusFirst);
  const surplusReceipt = JSON.stringify({ ...JSON.parse(await armPrior(surplus, surplusFirst)), surplus: true });
  await stopDelivery(surplusFirst, surplusHold);
  writeFileSync(surplus.durable, surplusReceipt);
  surplus.setProvider(MERGED_PR);
  assert.equal(existsSync(surplus.watchFile), false);
  const surplusNext = surplus.job(18);
  assert.equal(await surplusNext.run(HOLD), 1, surplusNext.output.join('\n'));
  assert.equal(surplusNext.history().at(-1)?.reason,
    'Delivery stopped: the previous delivery receipt does not match the verified repository and merge-watch state context.');
  assert.equal(readFileSync(surplus.durable, 'utf8'), surplusReceipt, 'a refused receipt keeps its bytes');

  await previousRouteRecovery(t);
  await lateWatchRecovery(t);
});

test('a delivery receipt naming another repository id stops the next delivery and keeps its bytes', async (t) => { // existing behaviour
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const first = world.job(17);
  const hold = await heldDelivery(world, first);
  const foreign = JSON.stringify({ ...JSON.parse(await armPrior(world, first)), repositoryId: 'R_another_repository' });
  await stopDelivery(first, hold);
  writeFileSync(world.durable, foreign);
  world.setProvider(MERGED_PR);
  const next = world.job(18);
  assert.equal(await next.run(HOLD), 1, next.output.join('\n'));
  assert.equal(next.history().at(-1)?.reason,
    'Delivery stopped: the previous delivery receipt does not match the verified repository and merge-watch state context.');
  assert.equal(readFileSync(world.durable, 'utf8'), foreign, 'a refused receipt keeps its bytes');
  assert.equal(next.history().some((entry) => entry.phase === 'ready'), false, 'no readiness is published');
});

// new behaviour: a held Claude delivery arms its watch only on a pull request with no auto-merge request, since the
// job merges the checked head itself; one already queued is refused, even where the job's own receipt names it, and
// the receipt keeps its bytes.
test('967 a held Claude delivery arms only a pull request with no auto-merge request', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  world.setProvider(QUEUED_PR);
  assert.equal(await a.run(ARM_PREVIOUS), 1, 'a queued pull request with no receipt');
  assert.equal(existsSync(world.durable), false, 'the refused arm writes no receipt');
  world.setProvider(OPEN_PR);
  const armed = await armPrior(world, a);
  world.setProvider(QUEUED_PR);
  assert.equal(await a.run(ARM_PREVIOUS), 1, a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  await stopDelivery(a, holder);
});

// existing behaviour: a held watch that ends on a failed required check leaves the delivery unsettled. The job returns
// the pull request to draft (gh pr ready 17 --undo) and releases its reservation, so the next queued job settles the
// receipt, takes the turn and is ready. The first job then holds again behind it, and once it has the turn back it
// marks its repaired head ready, arms and watches that head as it did the first.
test('967 a held Claude delivery whose watch failed a required check releases for its repair, lets the next job deliver and rearms its repaired head', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const b = world.job(19);
  const aHold = a.go(HOLD);
  let bHold;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    const failed = 'required check "test" failed';
    assert.equal(await a.run(['17', '--held-delivery'], { watch: async (_pr, { output }) => { output.log(failed); return 1; } }), 1, a.output.join('\n'));
    assert.match(a.history().at(-1)?.reason ?? '', new RegExp(escaped(failed)));

    bHold = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);
    world.setProvider({ ...OPEN_PR, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    await heldDelivery(world, b, bHold);
    assert.equal(existsSync(world.durable), false, "the released job's receipt is settled");

    a.restart();
    const retake = a.go(HOLD);
    try {
      await a.waitLabel(CONTENTION_WAIT);
      assert.equal(a.history().at(-1)?.phase, 'waiting');
      assert.equal(retake.done, false);
      assert.equal(bHold.done, false);
      await stopDelivery(b, bHold);
      await heldDelivery(world, a, retake);

      // The repair: the repaired head pushed, then gh pr ready 17 again, so GitHub reads it ready there.
      const repaired = 'b'.repeat(40);
      world.setProvider({ ...OPEN_PR, headRefOid: repaired });
      assert.equal(await a.run(READY), 0, a.output.join('\n'));
      assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
      assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, repaired, 'the receipt names the repaired head');
      const watched = [];
      assert.equal(await a.run(['17', '--held-delivery'], { watch: async (pr, { output, coordinated }) => {
        watched.push([pr, coordinated.head]);
        output.log(`required checks passed on ${coordinated.head}`);
        return 0;
      } }), 0, a.output.join('\n'));
      assert.deepEqual(watched, [['17', repaired]]);
      assert.equal(a.output.at(-1), `required checks passed on ${repaired}`);
      assert.equal(a.history().at(-1)?.phase, 'open');
    } finally {
      a.stop();
      await retake.result;
    }
  } finally {
    a.stop();
    b.stop();
    await aHold.result;
    await bHold?.result;
  }
});

// existing behaviour: a held Claude delivery whose still-ready pull request now shows a head the job did not arm
// rearms that head itself (its own receipt is replaced), returns the pull request to draft and releases, so the next
// queued job settles a receipt naming the head GitHub shows, takes the turn and the receipt is gone.
test('967 a held Claude delivery whose pull request head moved rearms the moved head, returns to draft and lets the next job deliver', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const b = world.job(19);
  const aHold = a.go(HOLD);
  let bHold;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    bHold = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);

    const moved = 'c'.repeat(40);
    world.setProvider({ ...OPEN_PR, headRefOid: moved });
    assert.equal(await a.run(['--delivery-pr', '17', moved, '--arm']), 0, a.output.join('\n'));
    assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, moved, 'the receipt names the moved head');
    world.setProvider({ ...OPEN_PR, headRefOid: moved, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    await heldDelivery(world, b, bHold);
    assert.equal(existsSync(world.durable), false, "the released job's receipt is settled");
  } finally {
    a.stop();
    b.stop();
    await aHold.result;
    await bHold?.result;
  }
});

// existing behaviour: the receipt stays while the first holder is gone and no other job has followed. The job's next
// hold settles the open draft and removes the receipt, then the job marks its repaired head ready and arms it.
test('967 a released Claude delivery with no successor settles its own receipt when it holds again and arms its repaired head', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const aHold = a.go(HOLD);
  let retake;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    world.setProvider({ ...OPEN_PR, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    assert.equal(existsSync(world.durable), true, 'with no successor the receipt still stands');

    a.restart();
    retake = a.go(HOLD);
    await heldDelivery(world, a, retake);
    assert.equal(existsSync(world.durable), false, 'its own hold settles and removes its receipt');

    const repaired = 'b'.repeat(40);
    world.setProvider({ ...OPEN_PR, headRefOid: repaired });
    assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
    assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, repaired, 'the receipt names the repaired head');
  } finally {
    a.stop();
    await aHold.result;
    await retake?.result;
  }
});

// existing behaviour: while a held Claude delivery's receipt stands, arming another pull request, or the same pull
// request under another holder, is refused and the receipt keeps its bytes; only its own holder rearms its own pull
// request on a repaired head.
test("967 a held Claude delivery never replaces another pull request's receipt", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const refusal = 'another armed pull request still owns the delivery receipt.';
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  const armed = await armPrior(world, a);
  a.output.length = 0;
  assert.equal(await a.run(['--delivery-pr', '18', OID, '--arm']), 1, 'another pull request');
  assert.ok(a.output.join('\n').includes(refusal), a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), armed);

  // Its own holder rearming its own pull request on a repaired head replaces the receipt.
  const repaired = 'b'.repeat(40);
  world.setProvider({ ...OPEN_PR, headRefOid: repaired });
  assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(world.durable, 'utf8')), { ...JSON.parse(armed), head: repaired }, 'the receipt is the armed one on the repaired head');
  world.setProvider(OPEN_PR);

  // A standing receipt that names another holder of the same pull request is not this holder's to replace.
  const elsewhere = JSON.stringify({ ...JSON.parse(armed), holder: { pid: process.ppid, start: '1' } });
  writeFileSync(world.durable, elsewhere);
  a.output.length = 0;
  assert.equal(await a.run(ARM_PREVIOUS), 1, 'another holder');
  assert.ok(a.output.join('\n').includes(refusal), a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), elsewhere);
  await stopDelivery(a, holder);
});

// existing behaviour: a held delivery's watch start is the job's delivery, so it records one `deliver` for the armed pull
// request, however often the watch is run again, and no `merge`, since a held watch never ends on a merge.
test('a held delivery watch records deliver once for its armed pull request', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const state = mkdtempSync(join(tmpdir(), 'held-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  writeFileSync(join(a.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
  const holder = await heldDelivery(world, a);
  try {
    await armPrior(world, a);
    const watch = async (_pr, { output, coordinated }) => {
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    };
    const env = { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state };
    for (let run = 0; run < 2; run += 1) assert.equal(await a.run(['17', '--held-delivery'], { env, watch }), 0, a.output.join('\n'));
    const file = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
    assert.ok(existsSync(file), `no history file at ${file}`);
    const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
    assert.deepEqual(problems, []);
    const parsed = /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver']);
    assert.deepEqual(parsed[0].repository, { value: DELIVERY_REPO, source: 'observed' });
    assert.equal(parsed[0].issue.value, 17);
    assert.deepEqual(parsed[0].pr, { value: 17, source: 'observed' });
  } finally {
    await stopDelivery(a, holder);
  }
});

// The exact delivery read verifies the job's pull request: an open one is recorded as the job's `deliver`, a merged one as
// its `merge`, each once per pull request, and a pull request closed without merging is refused and records nothing.
test('a held delivery read records merge for its merged pull request and deliver for an open one', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const state = mkdtempSync(join(tmpdir(), 'read-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  writeFileSync(join(a.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
  const holder = await heldDelivery(world, a);
  try {
    const env = { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state };
    const file = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
    const events = () => {
      if (!existsSync(file)) return [];
      const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
      assert.deepEqual(problems, []);
      return /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
    };
    const read = () => a.run(['--delivery-pr', '17', OID], { env });

    world.setProvider({ ...OPEN_PR, state: 'CLOSED' });
    assert.equal(await read(), 1, 'a pull request closed without merging is refused');
    assert.deepEqual(events(), [], 'a refused read records nothing');

    world.setProvider(OPEN_PR);
    assert.equal(await read(), 0, a.output.join('\n'));
    assert.deepEqual(events().map((record) => record.event.value), ['deliver']);

    world.setProvider(MERGED_PR);
    assert.equal(await read(), 0, a.output.join('\n'));
    let parsed = events();
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver', 'merge']);
    for (const record of parsed) {
      assert.deepEqual(record.repository, { value: DELIVERY_REPO, source: 'observed' });
      assert.deepEqual(record.pr, { value: 17, source: 'observed' });
    }

    assert.equal(await read(), 0, a.output.join('\n'));
    parsed = events();
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver', 'merge'], 'a second merged read adds nothing');
  } finally {
    await stopDelivery(a, holder);
  }
});

// existing behaviour: before a held Claude delivery's merge watch opens its webhook, the watch confirms with GitHub
// that the verified origin is the armed repository, and stops the delivery before any forwarder starts when it is not.
test('967 a held Claude delivery stops before the webhook when GitHub does not confirm the armed repository', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  await armPrior(world, a);
  const confirming = (verified) => (args) => args[0] === 'repo'
    ? JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' }, ...verified })
    : a.ghExec(args);
  const unconfirmed = /** @type {{ differs: string, verified: { id?: string, nameWithOwner?: string } }[]} */ ([
    { differs: 'the id', verified: { id: 'R_other_repository' } },
    { differs: 'the name', verified: { nameWithOwner: 'Example/One' } },
  ]);
  for (const { differs, verified } of unconfirmed) {
    const routes = deliveryEventHost(world);
    // A watch that reached the webhook ends at once, so the assertions below fail instead of the run waiting.
    routes.releaseCleanup();
    const endAtOnce = (pr, options) => routes.watch(pr, { ...options, untilSignal: async () => 'stopped' });
    a.output.length = 0;
    assert.equal(await a.run(['17', '--held-delivery'], { ghExec: confirming(verified), watch: endAtOnce }), 1, differs);
    assert.ok(a.output.includes('Delivery stopped: GitHub did not confirm the armed repository.'), `${differs}: ${a.output.join('\n')}`);
    assert.deepEqual(routes.calls, [], `${differs}: no forwarder or hook call`);
    assert.equal(routes.hooks.size, 0, differs);
  }

  // A bound job's watch refuses an origin that verifies as another id before its receipt read: no deliver event and no
  // watch-state record. Its bound id with a name GitHub reports differently still reaches the webhook check.
  const state = mkdtempSync(join(tmpdir(), 'bound-watch-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const settings = join(a.worktree, '.agents', 'factory-settings.json');
  writeFileSync(settings, settingsText({ jobHistory: true }));
  const historyFile = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
  const bound = { env: { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
  for (const [name, verified, events, claims] of /** @type {[string, { id?: string, nameWithOwner?: string }, string[], number][]} */ ([
    ['another id', { id: 'R_other_repository' }, [], 0],
    ['its bound id', { nameWithOwner: 'Example/One' }, ['deliver'], 1],
  ])) {
    const routes = deliveryEventHost(world);
    routes.releaseCleanup();
    const endAtOnce = (pr, options) => routes.watch(pr, { ...options, untilSignal: async () => 'stopped' });
    a.output.length = 0;
    assert.equal(await a.run(['17', '--held-delivery'], { ...bound, ghExec: confirming(verified), watch: endAtOnce }), 1, `${name}: ${a.output.join('\n')}`);
    const records = /** @type {Record<string, any>[]} */ (existsSync(historyFile) ? parseJobHistory(readFileSync(historyFile, 'utf8')).records : []); // any because a parsed record's fields are read by name
    const recorded = records.map((record) => record.event.value);
    assert.deepEqual({ events: recorded, claims: routes.claims.length, watchRecord: existsSync(world.watchFile) },
      { events, claims, watchRecord: false }, `bound watch, origin verifies as ${name}: ${a.output.join('\n')}`);
    assert.deepEqual(routes.calls, [], `${name}: no forwarder or hook call`);
  }
  writeFileSync(settings, settingsText());

  const routes = deliveryEventHost(world);
  const watching = a.go(['17', '--held-delivery'], { ghExec: confirming({}), watch: routes.watch });
  await Promise.race([routes.started, watching.result]);
  assert.equal(watching.done, false, a.output.join('\n'));
  assert.equal(routes.hooks.has(77), true, 'a confirmed repository opens the webhook');
  routes.releaseCleanup();
  a.stop();
  await watching.result;
  await holder.result;
});

async function previousRouteRecovery(t) {
  for (const condition of ['draft', 'wrong head', 'malformed', 'mismatched watch root', 'unsafe watch root', 'unreadable record', 'retained watch']) {
    const world = deliveryWorld(t);
    const a = world.job(17, { simulatedHolder: true });
    const holder = await heldDelivery(world, a);
    const armed = await armPrior(world, a);
    await stopDelivery(a, holder);
    a.exitHolder();
    const routes = deliveryEventHost(world);
    let watchDir = world.watchStateDir;
    if (condition === 'mismatched watch root') {
      watchDir = join(dirname(world.watchStateDir), 'separate-state');
      mkdirSync(watchDir, { mode: 0o700 });
    }
    if (condition === 'unsafe watch root') {
      const ancestor = dirname(world.watchStateDir);
      const moved = join(dirname(ancestor), 'real-xdg');
      renameSync(ancestor, moved);
      symlinkSync(moved, ancestor, 'dir');
    }
    if (condition === 'retained watch' || condition === 'unreadable record') {
      writeFileSync(world.watchFile, JSON.stringify({ ...replacementRecord(), launcher: null, forwarder: null, hookId: null }),
        { mode: condition === 'unreadable record' ? 0o644 : 0o600 });
      routes.hooks.add(99);
    }
    world.setProvider(condition === 'malformed' ? '{' : {
      ...OPEN_PR, isDraft: condition !== 'wrong head', ...(condition === 'wrong head' ? { headRefOid: 'b'.repeat(40) } : {}),
    });
    const b = world.job(18, { codex: true, watchDir });
    if (condition === 'draft') {
      const next = await heldDelivery(world, b);
      await stopDelivery(b, next);
    } else {
      assert.equal(await b.run(HOLD), 1, condition);
      assert.equal(b.history().at(-1)?.phase, 'stopped', condition);
      if (condition === 'wrong head' || condition === 'malformed') assert.equal(b.history().at(-1)?.reason, PR_UNVERIFIED);
      assert.deepEqual(routes.calls, [], condition);
    }
    assert.equal(readFileSync(world.durable, 'utf8'), armed, condition);
    if (condition === 'retained watch') {
      assert.equal(b.history().at(-1)?.reason, WATCH_RETAINED);
      const retained = readFileSync(world.watchFile, 'utf8');
      const lines = [];
      assert.equal(await routes.standalone(lines), 1);
      assert.match(lines.at(-1) ?? '', /forwarding webhook 99.*no merge watch.*prove/);
      assert.equal(readFileSync(world.watchFile, 'utf8'), retained);
      assert.equal(routes.calls.some((args) => args.includes('DELETE')), false);
      assert.equal(routes.hooks.delete(99), true, 'fixture host confirms removal of the unproved hook');
      assert.equal(await routes.standalone(lines), 0);
      assert.equal(existsSync(world.watchFile), false);
      assert.deepEqual(routes.calls.filter((args) => args.includes('DELETE')), [['api', '-X', 'DELETE', 'repos/example/one/hooks/77']]);
      const next = await heldDelivery(world, b);
      await stopDelivery(b, next);
    }
  }
}

async function lateWatchRecovery(t) {
  for (const result of ['kept shell', 'claim abandoned', 'existing record', 'success while open', 'cleanup failed', 'confirmed merged']) {
    const world = deliveryWorld(t);
    const a = world.job(17, { simulatedHolder: true });
    const b = world.job(18, { codex: result !== 'existing record' });
    const routes = deliveryEventHost(world, { failDelete: result === 'cleanup failed' });
    const holder = await heldDelivery(world, a);
    const armed = await armPrior(world, a);
    const watchArgs = ['17', '--held-delivery'];
    if (['success while open', 'cleanup failed', 'confirmed merged'].includes(result)) {
      let atWatchExit;
      let commandStatus;
      const watched = await a.run(watchArgs, { watch: async (pr, options) => {
        commandStatus = await routes.watchCommand(pr, options);
        atWatchExit = world.reads.length;
        return commandStatus;
      } });
      assert.equal(typeof watched, 'number');
      assert.ok(atWatchExit !== undefined, 'the held watcher reached its ordinary command outcome');
      assert.equal(commandStatus, result === 'cleanup failed' ? 1 : 0);
      if (result !== 'cleanup failed') {
        assert.ok(world.reads.length > atWatchExit, 'successful watch must be followed by provider verification');
        assert.equal(a.history().at(-1)?.phase, 'open', result);
      }
      // The job's own pinned merge follows the held watch; the exact read after it labels the row merged.
      if (result === 'confirmed merged') {
        world.setProvider(MERGED_PR);
        assert.equal(await a.run(['--delivery-pr', '17', OID]), 0, a.output.join('\n'));
      }
      assert.equal(a.history().some(({ phase }) => phase === 'merged'), result === 'confirmed merged', result);
      if (result === 'cleanup failed') {
        assert.ok(a.output.some((line) => line.includes('fixture hook deletion refused')));
        assert.equal(existsSync(world.watchFile), true);
        assert.equal(routes.hooks.has(77), true);
        assert.equal(a.history().at(-1)?.phase, 'stopped');
      }
      if (result === 'confirmed merged') {
        assert.deepEqual(a.history().at(-1), { address: a.address, phase: 'merged', repo: DELIVERY_REPO, pr: 17 });
        const last = a.history().at(-1);
        a.stop();
        await holder.result;
        assert.deepEqual(a.history().at(-1), last, 'lease shutdown preserves the confirmed merged label');
      } else await stopDelivery(a, holder);
      continue;
    }
    if (result === 'kept shell') {
      const kept = await nodeProcessFixture(t, { root: world.scratch }, 'fixture/kept-shell.mjs');
      a.terminal.status.state = 'working';
      const watch = a.go(watchArgs, { watch: routes.watch });
      await Promise.race([routes.started, watch.result]);
      assert.equal(watch.done, false);
      const recorded = readFileSync(world.watchFile, 'utf8');
      a.terminal.status.state = 'idle';
      world.tick(5_000);
      await world.observed(() => watch.done || world.sleeping(a, 5_000));
      assert.equal(await a.run(READY), 0);
      assert.equal(readFileSync(world.watchFile, 'utf8'), recorded);
      assert.equal(watch.done, false);
      const waiting = b.go(HOLD);
      await b.waitLabel(CONTENTION_WAIT);
      a.terminal.pid = kept.pid;
      world.setProvider(MERGED_PR);
      world.tick(5_000);
      assert.equal(await holder.result, 1);
      a.exitHolder();
      await Promise.race([routes.closing, watch.result]);
      await b.waitLabel(WATCH_WAIT);
      assert.equal(waiting.done, false);
      assert.equal(readFileSync(world.watchFile, 'utf8'), recorded);
      routes.releaseCleanup();
      assert.equal(await watch.result, 1);
      world.tick(5_000);
      await heldDelivery(world, b, waiting);
      assert.equal(a.history().at(-1)?.phase, 'stopped');
      assert.equal(existsSync(world.durable), false);
      assert.equal(archivedDeliveryReceipt(world), armed);
      assert.equal(existsSync(world.watchFile), false);
      await stopDelivery(b, waiting);
      continue;
    }

    const began = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const watch = a.go(watchArgs, { watch: async (pr, options) => {
      began.resolve(undefined);
      await resume.promise;
      return routes.watch(pr, options);
    } });
    await Promise.race([began.promise, watch.result]);
    assert.equal(watch.done, false);
    await stopDelivery(a, holder);
    a.exitHolder();
    world.setProvider(MERGED_PR);
    const successor = await heldDelivery(world, b);
    const replacement = JSON.stringify(replacementRecord());
    let protectedReceipt;
    if (result === 'existing record') {
      world.setNextBranch('job/18');
      assert.equal(await b.run(['--delivery-pr', '18', OID, '--arm']), 0);
      protectedReceipt = readFileSync(world.durable, 'utf8');
      assert.notEqual(protectedReceipt, armed);
      writeFileSync(world.watchFile, replacement, { mode: 0o600 });
      world.watchProcesses.push(WATCH_LAUNCH, WATCH_FORWARD);
      routes.hooks.add(77);
    }
    const reads = world.reads.length;
    resume.resolve(undefined);
    assert.equal(await watch.result, 1);
    assert.deepEqual(routes.calls, [], result);
    assert.deepEqual(routes.ended, [], result);
    assert.equal(world.reads.length, reads, result);
    if (result === 'existing record') {
      assert.ok(a.output.includes(EXISTING_WATCH), a.output.join('\n'));
      assert.equal(readFileSync(world.watchFile, 'utf8'), replacement);
      assert.equal(routes.hooks.has(77), true);
      assert.deepEqual(routes.claims, []);
    } else {
      assert.deepEqual(routes.claims, [{ watch: WATCH_IDENTITY(WATCH_SELF), launcher: null, forwarder: null, hookId: null }]);
      assert.equal(existsSync(world.watchFile), false);
    }
    assert.equal(await b.run(READY), 0);
    if (protectedReceipt === undefined) assert.equal(existsSync(world.durable), false);
    else assert.equal(readFileSync(world.durable, 'utf8'), protectedReceipt);
    assert.equal(archivedDeliveryReceipt(world), armed, result);
    await stopDelivery(b, successor);
  }
}

// ── a pinned job's delivery ──────────────────────────────────────────────────
// The expected outcomes come from the plan: for a pinned record, the reserve and readiness routes check drift at
// their head, before any lane, lock or lease access, and a stopped delivery names the repair-first recovery order with
// the owner route as a separate alternative. Unpinned jobs keep today's outcomes.

// A delivery world whose repository example/one is a real Git repository at the commit `commitWorkflow` makes, with
// that commit's verified snapshot at its canonical store path; with `codex` the commit also holds a Codex job's shared
// contracts. `pinned(job)` labels a job of it with that commit, or with `version`, as Herdr records a pinned job, and
// returns the run overrides carrying the job's launch marks and, for a Codex job, its version 3 binding on `thread`.
function pinnedDeliveryWorld(t, { codex = false } = {}) {
  let repository;
  // Registered before the world's own removal, which cannot remove a read-only snapshot.
  t.after(() => {
    if (repository) writable(repository);
  });
  const world = deliveryWorld(t);
  repository = world.repository;
  const workflow = commitWorkflow(repository);
  const commit = codex ? commitCodexContracts(repository) : workflow;
  repairWorkflowSnapshot({ cwd: repository, commit });
  const pinned = (job, { thread = SESSION, version = commit } = {}) => {
    const { labels, created_ms: terminalCreatedMs, parent: parentAddress } = job.terminal;
    labels['fabraik.workflow'] = version;
    /** @type {NodeJS.ProcessEnv} */
    const env = { HC_TERMINAL_ID: job.address, FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pinnedRoot(repository, version) };
    if (labels['fabraik.runtime'] !== 'codex') return { env };
    env.CODEX_THREAD_ID = thread;
    const binding = { version: 3, root: repository, repositoryId: DELIVERY_ID, card: Number(labels['fabraik.card']), runStart: RUN_AT,
      terminalAddress: job.address, terminalCreatedMs, parentAddress, threadId: thread, workflow: version };
    return { env, readLiveCodexBinding: async () => binding };
  };
  return { ...world, commit, pinned };
}

// Runs one route to its end, ticking a readiness wait past its deadline or releasing a held reservation: its status, its
// last line, whether it read a lease, of which there is none, and whether the lane and its lock existed once it had
// stopped or waited. The drift test below keeps its own form, which counts the lease reads.
async function routeOutcome(world, job, args, launch = {}) {
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  let leaseRead = false;
  const readDeliveryLease = async () => {
    leaseRead = true;
    return undefined;
  };
  const operation = job.go(args, { ...launch, readDeliveryLease });
  await world.observed(() => operation.done || world.sleeping(job));
  const present = { lane: existsSync(lane), lock: existsSync(join(lane, 'delivery.lock')) };
  if (!operation.done && args === READY) world.tick(1_000);
  else if (!operation.done) job.stop();
  return { status: await operation.result, line: job.output.at(-1) ?? '', leaseRead, ...present };
}

// The readiness and reserve routes of one fresh job stopped with `cause` before any lease, lane or lock.
const stoppedRoutes = (cause) => ({
  readiness: { status: 1, cause, leaseRead: false },
  reserve: { status: 1, cause, lane: false, lock: false },
});

// Both routes of `job`, readiness first because a released reservation leaves the job stopped; the cause is `named` where
// the last line is a stop naming it, and otherwise that line.
async function routesOf(world, job, launch, named = '') {
  const cause = (line) => (line.startsWith('Delivery stopped: ') && line.includes(named) ? named : line);
  const readiness = await routeOutcome(world, job, READY, launch);
  const reserve = await routeOutcome(world, job, HOLD, launch);
  return {
    readiness: { status: readiness.status, cause: cause(readiness.line), leaseRead: readiness.leaseRead },
    reserve: { status: reserve.status, cause: cause(reserve.line), lane: reserve.lane, lock: reserve.lock },
  };
}

const RESERVED_ROUTES = {
  readiness: { status: 75, cause: 'Waiting for delivery readiness.', leaseRead: true },
  reserve: { status: 0, lane: true, lock: true },
};

// The control's routes: a released reservation's last line is free.
async function intactRoutes(world, job, launch) {
  const { readiness, reserve: { cause: _cause, ...reserve } } = await routesOf(world, job, launch);
  return { readiness, reserve };
}

// new behaviour. Oracle: card #25's rule that a pinned Codex job whose version is missing, changed, drifted or contradicted
// by its label, binding or launch takes no part of the delivery lane. The rows with no fixed cause need only a stop.
// Recurring cost: one real Git repository with a snapshot and eight in-process jobs, each running two routes, no network.
test('ANTI-REGRESSION: 25 a pinned standalone Codex delivery stops on a missing, changed or drifted version before the lane', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t, { codex: true });
  const { repository, commit } = world;
  const other = OID;
  let card = 17;
  const row = async (named, change = (_job, launch) => launch) => {
    const job = world.job(card++, { codex: true });
    return await routesOf(world, job, change(job, world.pinned(job)), named);
  };
  // Runs one row while the file at `path` holds a line more than its commit.
  const changed = async (path, named) => {
    const intact = readFileSync(path);
    writeFileSync(path, Buffer.concat([intact, Buffer.from('// changed\n')]));
    try {
      return await row(named);
    } finally {
      writeFileSync(path, intact);
    }
  };
  const withoutMark = (name) => (_job, launch) => {
    delete launch.env[name];
    return launch;
  };
  const withBinding = (binding) => (_job, launch) => ({
    ...launch, readLiveCodexBinding: async () => ({ ...await launch.readLiveCodexBinding(), ...binding }),
  });

  const MISSING = 'no recorded workflow version';
  const snapshotFile = join(pinnedRoot(repository, commit), 'notes.txt');
  chmodSync(snapshotFile, 0o644);
  const contract = 'scripts/lib/process-inspection.mjs';
  const outcomes = {
    'a missing version': await row(MISSING, withoutMark('FABRAIK_WORKFLOW_ROOT')),
    'a changed snapshot': await changed(snapshotFile, snapshotFile),
    'a drifted contract': await changed(join(repository, contract), contract),
    'a label naming another commit': await row('', (job, launch) => {
      job.terminal.labels['fabraik.workflow'] = other;
      return launch;
    }),
    'a binding naming another commit': await row('', withBinding({ workflow: other })),
    'no coordinated-job mark': await row('', withoutMark('FABRAIK_COORDINATED_JOB')),
    'a version 2 binding': await row('', withBinding({ version: 2, projectRoot: repository, spaceId: 'spone', tabId: 'tbone' })),
  };
  // The intact control runs last because it leaves the lane in place.
  const control = world.job(card, { codex: true });
  const intact = await intactRoutes(world, control, world.pinned(control));

  assert.deepEqual({ ...outcomes, intact }, {
    'a missing version': stoppedRoutes(MISSING),
    'a changed snapshot': stoppedRoutes(snapshotFile),
    'a drifted contract': stoppedRoutes(contract),
    'a label naming another commit': stoppedRoutes(''),
    'a binding naming another commit': stoppedRoutes(''),
    'no coordinated-job mark': stoppedRoutes(''),
    'a version 2 binding': stoppedRoutes(''),
    intact: RESERVED_ROUTES,
  });
});

// new behaviour. Oracle: card #25's rule that a version 1 record binds a job started with no workflow version, so a label,
// an environment mark or a recorded launch claiming one contradicts it. The control claims none.
// Recurring cost: one real Git repository with a snapshot and four in-process jobs, each running two routes, no network.
test('ANTI-REGRESSION: 25 a version 1 Codex delivery carrying a workflow claim is refused', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t, { codex: true });
  // The world's own binding for a Codex job is version 1; only the claims of a pinned launch are kept.
  const claiming = (card, { label = false, root = false } = {}) => {
    const job = world.job(card, { codex: true });
    const { env } = world.pinned(job);
    if (!label) delete job.terminal.labels['fabraik.workflow'];
    if (!root) delete env.FABRAIK_WORKFLOW_ROOT;
    return { job, launch: { env } };
  };
  const labelled = claiming(17, { label: true });
  const rooted = claiming(18, { root: true });
  // Card 5, the card its launch names.
  const launched = claiming(5);
  Object.assign(launched.job.terminal, { argv: nativeArgv(codexJobRunArgs('t1', RUN_AT, undefined, undefined, undefined, { root: world.repository, commit: world.commit })) });
  const plain = claiming(19);
  assert.deepEqual({
    'a workflow label': await routesOf(world, labelled.job, labelled.launch),
    'a workflow root': await routesOf(world, rooted.job, rooted.launch),
    'a launch naming a workflow root': await routesOf(world, launched.job, launched.launch),
    // Last because it leaves the lane in place.
    neither: await intactRoutes(world, plain.job, plain.launch),
  }, {
    'a workflow label': stoppedRoutes(''),
    'a workflow root': stoppedRoutes(''),
    'a launch naming a workflow root': stoppedRoutes(''),
    neither: RESERVED_ROUTES,
  });
});

// new behaviour. Oracle: card #25's rule that a pinned job whose shared contracts changed reserves and submits nothing, held
// also where the change lands while the job waits: for the delivery lane, or for GitHub's required checks. Such a job is not
// told its delivery is ready either, where the change lands while its readiness check waits for the reservation read.
// Recurring cost: three real Git repositories with a snapshot, four in-process jobs on the real lane, two in-process
// readiness checks and two in-process queue commands, no network.
test('ANTI-REGRESSION: 25 a contract that changes while a pinned job waits stops its reservation and its queue submission', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const CONTRACTS = { codex: 'scripts/lib/process-inspection.mjs', claude: 'scripts/lib/workflow-pin.mjs' };
  const namesTheDrift = (output, contract) => output.includes('Delivery stopped: ') && output.includes(contract);

  const world = pinnedDeliveryWorld(t, { codex: true });
  const ready = join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json');
  // A pinned job of `runtime` waits behind an unpinned holder, its contract changes, and the holder releases the lane.
  const reservation = async (runtime, card) => {
    const contract = join(world.repository, CONTRACTS[runtime]);
    const intact = readFileSync(contract);
    const holder = world.job(card);
    const waiting = world.job(card + 1, { codex: runtime === 'codex' });
    const held = await heldDelivery(world, holder);
    const hold = waiting.go(HOLD, world.pinned(waiting));
    try {
      await waiting.waitLabel(CONTENTION_WAIT);
      writeFileSync(contract, Buffer.concat([intact, Buffer.from('// moved on\n')]));
      await stopDelivery(holder, held);
      await world.observed(() => hold.done || world.sleeping(waiting));
      const reserved = existsSync(ready);
      waiting.stop();
      const status = await hold.result;
      return { status, namesTheDrift: namesTheDrift(waiting.output.join('\n'), CONTRACTS[runtime]), reserved };
    } finally {
      holder.stop();
      waiting.stop();
      await Promise.all([held.result, hold.result]);
      writeFileSync(contract, intact);
    }
  };

  // The contract of a pinned job of `runtime` changes during its readiness check's lease read, which then finds a reservation.
  const readiness = async (runtime, card) => {
    const contract = join(world.repository, CONTRACTS[runtime]);
    const intact = readFileSync(contract);
    const job = world.job(card, { codex: runtime === 'codex' });
    const readDeliveryLease = async () => {
      writeFileSync(contract, Buffer.concat([intact, Buffer.from('// moved on\n')]));
      return {};
    };
    try {
      const status = await job.go(READY, { ...world.pinned(job), readDeliveryLease }).result;
      return { status, namesTheDrift: namesTheDrift(job.output.join('\n'), CONTRACTS[runtime]), saysReady: job.output.includes('Delivery ready.') };
    } finally {
      writeFileSync(contract, intact);
    }
  };

  const submission = async (runtime) => {
    const { command, unexpectedCalls, checks, repository } = queueDeliveryWorld(t, runtime === 'codex' ? { pinnedCodex: true } : { claude: true });
    // The world writes the reply out at the job's required-checks read, and that is when the contract changes.
    const reports = /** @type {typeof checks} */ (/** @type {unknown} */ ({ toJSON: () => {
      writeFileSync(join(repository, CONTRACTS[runtime]), 'moved on\n');
      return checks;
    } }));
    const { result, queueCalls, invocationOutput } = command(QUEUE_PULLS[0], { reports });
    const status = await result;
    assert.deepEqual(unexpectedCalls, []);
    return { status, namesTheDrift: namesTheDrift(invocationOutput(), CONTRACTS[runtime]), queue: queueCalls.map(({ operation }) => operation) };
  };

  const unreserved = { status: 1, namesTheDrift: true, reserved: false };
  const unsubmitted = { status: 1, namesTheDrift: true, queue: ['read'] };
  const unready = { status: 1, namesTheDrift: true, saysReady: false };
  assert.deepEqual({
    'a Codex reservation': await reservation('codex', 17),
    'a Claude Code reservation': await reservation('claude', 19),
    'a Codex readiness check': await readiness('codex', 21),
    'a Claude Code readiness check': await readiness('claude', 22),
    'a Codex submission': await submission('codex'),
    'a Claude Code submission': await submission('claude'),
  }, {
    'a Codex reservation': unreserved,
    'a Claude Code reservation': unreserved,
    'a Codex readiness check': unready,
    'a Claude Code readiness check': unready,
    'a Codex submission': unsubmitted,
    'a Claude Code submission': unsubmitted,
  });
});

// new behaviour. Oracle: card #25's criterion that a job may still withdraw after a contract changed, and publishes nothing.
// The withdrawal and the status read are existing behaviour that the drift refusal must leave open.
// Recurring cost: one real Git repository with a snapshot and five in-process queue commands, no network.
test('ANTI-REGRESSION: 25 a drifted Codex job withdraws and reads its queue entry, and cannot submit, reserve or ready', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, unexpectedCalls, repository } = queueDeliveryWorld(t, { pinnedCodex: true });
  const [fixture] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const drifted = 'scripts/lib/process-inspection.mjs';
  writeFileSync(join(repository, drifted), 'moved on\n');
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const run = async (options) => {
    const { result, queueCalls, invocationOutput } = command(fixture, options);
    const status = await result;
    const output = invocationOutput();
    return { status, namesTheDrift: output.includes(`Delivery stopped: `) && output.includes(drifted), queue: queueCalls.map(({ operation }) => operation) };
  };
  const refused = { status: 1, namesTheDrift: true, queue: [] };
  assert.deepEqual({
    withdraw: await run({ mode: '--queue-withdraw', entryId: entry, marked: true, observations: [{ pull: occupied }, {}] }),
    status: await run({ mode: '--queue-status', entryId: entry, observations: [{ pull: occupied }] }),
    submit: await run({ mode: '--queue-submit' }),
    reserve: await run({ args: HOLD }),
    ready: await run({ args: READY }),
  }, {
    withdraw: { status: 0, namesTheDrift: false, queue: ['read', 'dequeue', 'read'] },
    status: { status: 75, namesTheDrift: false, queue: ['read'] },
    submit: refused,
    reserve: refused,
    ready: refused,
  });
  assert.deepEqual(unexpectedCalls, []);
});

// new behaviour. Oracle: card #25's criterion that every job of a repository shares one reservation, whatever its
// runtime and workflow version.
// Recurring cost: one real Git repository with two snapshots and four in-process jobs on the real lane, no network.
test('25 one reservation holds across old and new Codex and Claude jobs', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t, { codex: true });
  const next = advanceMain(world.repository, 'M2');
  repairWorkflowSnapshot({ cwd: world.repository, commit: next });
  const jobs = [[false, world.commit], [false, next], [true, world.commit], [true, next]].map(([codex, version], index) => {
    const job = world.job(17 + index, { codex: codex === true });
    return { job, launch: world.pinned(job, { version: String(version) }) };
  });
  /** @type {{ job: typeof jobs[number]['job'], launch: typeof jobs[number]['launch'], hold: { done: boolean, result: Promise<number> } }[]} */
  const holds = [];
  const reserve = ({ job, launch }) => {
    const held = { job, launch, hold: job.go(HOLD, launch) };
    holds.push(held);
    return held;
  };
  // A holder sleeps between checks of its reservation; a job waiting for the lane is labelled and does not.
  const holding = ({ job, hold }) => !hold.done && world.sleeping(job);
  const waiting = ({ job, hold }) => !hold.done && !world.sleeping(job) && job.history().at(-1)?.reason === CONTENTION_WAIT;
  const standing = () => ({ holding: holds.filter(holding).length, waiting: holds.filter(waiting).length });
  const settled = (held) => held.hold.done || holding(held) || waiting(held);
  try {
    const first = reserve(jobs[0]);
    await world.observed(() => settled(first));
    const rest = jobs.slice(1).map(reserve);
    await world.observed(() => holds.every(settled));
    assert.deepEqual(standing(), { holding: 1, waiting: 3 });
    assert.equal(await first.job.run(READY, first.launch), 0, first.job.output.join('\n'));

    await stopDelivery(first.job, first.hold);
    await world.observed(() => rest.some((held) => held.hold.done || holding(held)));
    assert.deepEqual(standing(), { holding: 1, waiting: 2 });
    const [successor] = rest.filter(holding);
    assert.equal(await successor.job.run(READY, successor.launch), 0, successor.job.output.join('\n'));
  } finally {
    for (const { job } of holds) job.stop();
    await Promise.all(holds.map(({ hold }) => hold.result));
  }
});

test('ANTI-REGRESSION: delivery routes check drift before the lease', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  const lock = join(lane, 'delivery.lock');
  const drifted = 'scripts/lib/workflow-pin.mjs';
  // Runs one route to its end, ticking a readiness wait past its deadline or releasing a held reservation. The lane and
  // its lock are read once the route has stopped or waits, and the lease reader counts its calls and finds no lease.
  const route = async (job, args) => {
    let leaseReads = 0;
    const readDeliveryLease = async () => {
      leaseReads += 1;
      return undefined;
    };
    const operation = job.go(args, { ...world.pinned(job), readDeliveryLease });
    await world.observed(() => operation.done || world.sleeping(job));
    const present = { lane: existsSync(lane), lock: existsSync(lock) };
    if (!operation.done && args === READY) world.tick(1_000);
    else if (!operation.done) job.stop();
    const status = await operation.result;
    const line = job.output.at(-1);
    const reason = line?.startsWith('Delivery stopped: ') && line.includes(drifted) ? 'the drift reason' : line;
    return { status, reason, leaseReads, ...present };
  };

  const contract = readFileSync(join(world.repository, drifted));
  writeFileSync(join(world.repository, drifted), Buffer.concat([contract, Buffer.from('// moved on\n')]));
  const a = world.job(17);
  const driftReadiness = await route(a, READY);
  const driftReserve = await route(a, HOLD);
  writeFileSync(join(world.repository, drifted), contract);
  const b = world.job(18);
  const readiness = await route(b, READY);
  const reserve = await route(b, HOLD);

  assert.deepEqual({
    'drift: readiness': { status: driftReadiness.status, reason: driftReadiness.reason, leaseReads: driftReadiness.leaseReads },
    'drift: reserve': { status: driftReserve.status, reason: driftReserve.reason, lane: driftReserve.lane, lock: driftReserve.lock },
    'no drift: readiness': { status: readiness.status, reason: readiness.reason, leaseRead: readiness.leaseReads > 0 },
    'no drift: reserve': { status: reserve.status, lane: reserve.lane, lock: reserve.lock },
  }, {
    'drift: readiness': { status: 1, reason: 'the drift reason', leaseReads: 0 },
    'drift: reserve': { status: 1, reason: 'the drift reason', lane: false, lock: false },
    'no drift: readiness': { status: 75, reason: 'Waiting for delivery readiness.', leaseRead: true },
    'no drift: reserve': { status: 0, lane: true, lock: true },
  }, [...a.output, '---', ...b.output].join('\n'));
});

// existing behaviour: the pin is checked against the job's own commit, so a root that moved past a non-contract merge still passes
test('a settled job passes its pinned delivery check after root advanced past a non-contract merge, and a contract change still refuses it', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const contract = 'scripts/lib/workflow-pin.mjs';
  // Runs the readiness route to its first wait, ticked past its deadline, or to the refusal.
  const readiness = async (job) => {
    const operation = job.go(READY, world.pinned(job));
    await world.observed(() => operation.done || world.sleeping(job));
    if (!operation.done) world.tick(1_000);
    const status = await operation.result;
    const line = job.output.at(-1);
    return { status, reason: line?.startsWith('Delivery stopped: ') && line.includes(contract) ? 'the drift reason' : line };
  };

  advanceMain(world.repository, 'M2');
  const advanced = await readiness(world.job(17));
  writeFileSync(join(world.repository, contract), '// moved on\n');
  pinGit(world.repository, 'commit', '-am', 'Contract change');
  const changed = await readiness(world.job(18));

  assert.deepStrictEqual({ advanced, changed }, {
    advanced: { status: 75, reason: 'Waiting for delivery readiness.' },
    changed: { status: 1, reason: 'the drift reason' },
  });
});

// The labels of the `steps` that `text` names in order, stopping at the first it does not name after the one before.
function namedInOrder(text, steps) {
  const named = [];
  let at = 0;
  for (const step of steps) {
    const rest = text.slice(at);
    const index = typeof step === 'string' ? rest.indexOf(step) : rest.search(step);
    if (index < 0) break;
    named.push(String(step));
    at += index + 1;
  }
  return named;
}

test('ANTI-REGRESSION: a stopped Claude delivery names the repair-first recovery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  await armPrior(world, a);
  await stopDelivery(a, holder);
  // The previous job's watch has ended and left its record behind.
  writeFileSync(world.watchFile, JSON.stringify({ ...replacementRecord(), launcher: null, forwarder: null, hookId: null }), { mode: 0o600 });
  const b = world.job(18);
  assert.equal(await b.run(HOLD, world.pinned(b)), 1, b.output.join('\n'));
  // The plan's recovery order: resume the job, which repairs its snapshot; withdraw; run the pinned cleanup until no
  // record is retained; only then start a new job. Then the separate owner route, which prints the watch-state
  // directory the record was read from and runs the root checkout's cleanup with that directory as the state directory.
  const steps = [
    /\bresume\b/i, 'gh pr ready 17 --undo', 'node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" 17', /\bnew job\b/i,
    /\bowner route\b/i, world.watchStateDir, 'XDG_STATE_HOME', 'node scripts/merge-watch.mjs 17',
  ];
  assert.deepEqual(namedInOrder(b.output.at(-1) ?? '', steps), steps.map(String), b.output.join('\n'));
  // The withdrawal applies only while the pull request is still open: its step, from the clause that names it up to the
  // cleanup command, states a condition on the pull request being open.
  const stopped = b.output.at(-1) ?? '';
  const withdraw = stopped.indexOf('gh pr ready 17 --undo');
  const withdrawStep = stopped.slice(stopped.lastIndexOf(';', withdraw) + 1, stopped.indexOf('node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" 17', withdraw));
  assert.ok(/\b(if|while|only|when)\b/i.test(withdrawStep) && /\bopen\b/i.test(withdrawStep), `the withdrawal is conditional on an open pull request: ${withdrawStep}`);

  // The foreground readiness check after that stop gives the whole recovery, in its output or in a file its output
  // names, never one cut short.
  const outputBefore = b.output.length;
  const readiness = b.go(READY, world.pinned(b));
  await world.observed(() => readiness.done || world.sleeping(b));
  if (!readiness.done) world.tick(1_000);
  assert.equal(await readiness.result, 1, b.output.join('\n'));
  const said = b.output.slice(outputBefore).join('\n');
  const named = [...said.matchAll(/\/[^\s`'"]+/g)].map(([path]) => path.replace(/[.,;:]+$/, ''))
    .filter((path) => existsSync(path) && lstatSync(path).isFile()).map((path) => readFileSync(path, 'utf8'));
  const fullest = [said, ...named].map((text) => namedInOrder(text, steps)).sort((x, y) => y.length - x.length)[0];
  assert.deepEqual(fullest, steps.map(String), said);
});

// Copied, not imported: every open job pins the lane contract file, so editing it would drain root updates.
// One live Claude job of a fixed repository with the real lane, lock and record code beneath runDelivery('hold').
function waitRecordJob(t) {
  const repositoryId = 'R_kgDO/fabraik-947';
  const origin = 'https://github.com/example/one.git';
  const laneKey = '683c0e8bf0d96e4a52ac6df91d99f17cc0e0cc5a233dc106aad1d1685513f8b0';
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-wait-')));
  t.after(() => rmSync(scratch, { force: true, recursive: true }));
  const accountHome = join(scratch, 'account');
  const lockRoot = join(scratch, 'lanes');
  const root = join(scratch, 'one');
  const worktree = join(root, 'jobs', '7');
  const watchStateDir = join(accountHome, 'xdg', 'fabraik-merge-watch');
  for (const folder of [worktree, watchStateDir]) mkdirSync(folder, { mode: 0o700, recursive: true });
  const terminal = {
    address: 't7', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't1', pid: process.pid,
    foreground: { name: 'claude', cwd: worktree }, status: { state: 'idle' },
    labels: { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-19T12:00:00Z',
      'fabraik.session': '3f2b8c1e-5d4a-4b7c-9e1f-2a6d8b0c4e7f' },
  };
  const git = new Map([
    ['rev-parse --show-toplevel', `${worktree}\n`],
    ['worktree list --porcelain -z',
      `worktree ${root}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/main\0\0worktree ${worktree}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/job/7\0\0`],
    ['remote get-url --push --all origin', `${origin}\n`],
    ['remote get-url origin', `${origin}\n`],
  ]);
  // The test sets the clock, so the expected times do not depend on how often the code reads it.
  let clock = 1000;
  const stop = Promise.withResolvers();
  const output = /** @type {string[]} */ ([]);
  const result = runDelivery({ mode: 'hold' }, {
    cwd: worktree, accountHome, lockRoot, watchStateDir, pid: process.pid, env: { HC_TERMINAL_ID: terminal.address },
    hc: async (args) => {
      if (args[0] === 'label') {
        const [name, value] = args[2].split(/=(.*)/s);
        if (value) terminal.labels[name] = value;
        else delete terminal.labels[name];
      }
      return { code: 0, stdout: args[0] === 'get' ? JSON.stringify(terminal) : '', stderr: '' };
    },
    gitExec: (args) => {
      assert.ok(git.has(args.join(' ')), `unexpected git call: ${args.join(' ')}`);
      return git.get(args.join(' '));
    },
    ghExec: (args) => {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin]);
      return JSON.stringify({ id: repositoryId, nameWithOwner: 'example/one', defaultBranchRef: { name: 'main' } });
    },
    readProcessTable: () => [],
    now: () => clock,
    sleep: (_ms, _value, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
    untilSignal: () => stop.promise,
    output: { log: (line) => output.push(line), error: (line) => output.push(line) },
  });
  // A failed assertion must not leave the hold running.
  t.after(async () => {
    stop.resolve('SIGTERM');
    await result.catch(() => {});
  });
  const laneFolder = join(lockRoot, laneKey);
  const record = join(accountHome, '.local', 'state', 'fabraik-merge-watch', `delivery-waits-${laneKey}.jsonl`);
  return { terminal, result, output, setClock: (value) => { clock = value; }, stop: () => stop.resolve('SIGTERM'), laneFolder, lockPath: join(laneFolder, 'delivery.lock'), record };
}

// Resolves once `ready` holds, or when the hold ends first; rejects after 10 seconds so a stuck hold fails the test.
async function untilHoldReaches(job, ready) {
  const reached = Promise.withResolvers();
  const watcher = setInterval(() => ready() && reached.resolve(undefined), 10);
  const limit = setTimeout(() => reached.reject(new Error(`the hold did not reach the awaited state in 10 seconds: ${job.output.join('\n')}`)), 10_000);
  try {
    await Promise.race([reached.promise, job.result]);
  } finally {
    clearInterval(watcher);
    clearTimeout(limit);
  }
}

function waitRecordLines(job) {
  const lines = readFileSync(job.record, 'utf8').split('\n');
  assert.equal(lines.pop(), '', 'the record ends with a newline');
  return lines.map((line) => JSON.parse(line));
}

// new behaviour
test('delivery hold records when it asked for, took and released the lock', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  mkdirSync(job.laneFolder, { mode: 0o700, recursive: true });
  const other = await lockLeadFile(job.lockPath);
  try {
    await untilHoldReaches(job, () => (job.terminal.labels['fabraik.delivery'] ?? '').includes('Waiting for another delivery'));
    job.setClock(5000);
  } finally {
    other?.release();
  }
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  job.setClock(9000);
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.deepEqual(waitRecordLines(job), [{
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: '1970-01-01T00:00:05.000Z',
    released: '1970-01-01T00:00:09.000Z', ended: 'released',
  }]);
});

// new behaviour
test('delivery hold stopped while waiting records that it never took the lock', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  mkdirSync(job.laneFolder, { mode: 0o700, recursive: true });
  const prior = { repo: 'example/two', card: 3, requested: '1970-01-01T00:00:00.500Z', acquired: null, released: '1970-01-01T00:00:00.700Z', ended: 'stopped' };
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  writeFileSync(job.record, `${JSON.stringify(prior)}\n`, { mode: 0o600 });
  const other = await lockLeadFile(job.lockPath);
  try {
    await untilHoldReaches(job, () => (job.terminal.labels['fabraik.delivery'] ?? '').includes('Waiting for another delivery'));
    job.setClock(4000);
    job.stop();
    assert.equal(await job.result, 1, job.output.join('\n'));
  } finally {
    other?.release();
  }
  assert.deepEqual(waitRecordLines(job), [prior, {
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: null,
    released: '1970-01-01T00:00:04.000Z', ended: 'stopped',
  }]);
});

// new behaviour
test('delivery hold reports an unwritable wait record and still releases cleanly', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  // A directory at the record's path makes the append fail with EISDIR; its private parent keeps the state folder check passing.
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  mkdirSync(job.record);
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.equal(existsSync(join(job.laneFolder, 'ready.json')), false, 'the reservation is withdrawn');
  const lock = await lockLeadFile(job.lockPath);
  assert.ok(lock, 'the lane lock is free');
  lock.release();
  assert.equal(job.output.filter((line) => line.startsWith('Delivery wait not recorded: ')).length, 1, job.output.join('\n'));
});

// new behaviour
test('delivery hold that fails to clean up after a requested release records that it stopped', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  const readyPath = join(job.laneFolder, 'ready.json');
  await untilHoldReaches(job, () => existsSync(readyPath));
  // The lane's cleanup refuses a reservation that is no longer an owned private file.
  chmodSync(readyPath, 0o644);
  job.setClock(3000);
  job.stop();
  assert.equal(await job.result, 1, job.output.join('\n'));
  assert.deepEqual(waitRecordLines(job), [{
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: '1970-01-01T00:00:01.000Z',
    released: '1970-01-01T00:00:03.000Z', ended: 'stopped',
  }]);
});

// new behaviour
test('delivery hold reports a wait record path that is a named pipe and still ends with its own result', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  assert.equal(spawnSync('mkfifo', ['-m', '600', job.record]).status, 0, 'the named pipe is made');
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.equal(job.output.filter((line) => line.startsWith('Delivery wait not recorded: ')).length, 1, job.output.join('\n'));
});

// The bound hook finds a job's registered checkout through a real Git run: the inventory holds a prunable sibling whose
// folder is gone, and Git prints its own spelling of the paths (forward slashes on native Windows) while the root and the
// expected worktree are native paths. This checks the registered-checkout lookup against a real Git worktree inventory.
test('a bound job\'s registered checkout is found in Git\'s own path spelling beside a prunable sibling worktree', (t) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-registered-')));
  t.after(() => {
    writable(root);
    rmSync(root, { recursive: true, force: true });
  });
  pinGit(root, 'init', '-b', 'main');
  writeFileSync(join(root, 'notes.txt'), 'M1\n');
  pinGit(root, 'add', '.');
  pinGit(root, 'commit', '-m', 'M1');
  const worktrees = join(root, '.claude', 'worktrees');
  mkdirSync(worktrees, { recursive: true });
  for (const card of [5, 6]) pinGit(root, 'worktree', 'add', '-b', `job/${card}`, join(worktrees, `job-${card}`));
  rmSync(join(worktrees, 'job-6'), { recursive: true, force: true });
  const env = gitEnvironment(5000);
  const executable = gitExecutable({ env });
  assert.ok(executable, 'local Git is available');
  const git = (args) => execFileSync(executable, args, { cwd: root, env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(git(['worktree', 'list', '--porcelain']), /prunable/, 'Git reports the deleted sibling as prunable');
  assert.equal(checkedJobCheckout(root, 5, git).worktree, realpathSync.native(join(worktrees, 'job-5')));
  assert.throws(() => checkedJobCheckout(root, 7, git), /job worktree inventory is ambiguous/);
});
