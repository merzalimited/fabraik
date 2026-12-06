// sweep-scope-workflow.test.mjs — the safe shape of the tracked `sweep-scope` guard in
// .github/workflows/sweep-scope.yml.
//
// The guard judges a pull request the sweep or triage routine opened, so the enforcer must not come
// from the pull request it judges: the workflow runs on pull_request_target, checks out the base
// branch, installs only that branch's own locked production dependencies, executes nothing from the
// pull request's tree. Its job skips outside managed pull request branches and on merge groups.
// The lock's shape is pinned because the guard installs the base's dependencies. Tracked bytes do not
// prove a maintenance routine, schedule, required check, or publication environment is active.
// Each assertion guards the committed bytes (docs/TESTING-STRATEGY.md section 2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { sweepOn } from './runtimes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SWEEP_ON = sweepOn(ROOT);
const SWEEP = { skip: !SWEEP_ON && 'the documentation sweep is off in this repository' };
const WORKFLOW = SWEEP_ON ? readFileSync(resolve(ROOT, '.github/workflows/sweep-scope.yml'), 'utf8') : '';
const DOCUMENT = SWEEP_ON ? load(WORKFLOW) : {};
const JOBS = SWEEP_ON ? DOCUMENT.jobs : {};
const JOB = JOBS['sweep-scope'];
const PULL_REQUEST_TYPES = ['opened', 'synchronize', 'reopened', 'ready_for_review'];
const SWEEP_CONDITION = "github.event_name == 'pull_request_target' && (startsWith(github.head_ref, 'docs-sweep/') || startsWith(github.head_ref, 'docs-triage/'))";
const CONCURRENCY = {
  group: "sweep-scope-${{ github.event_name == 'merge_group' && format('merge-group-{0}', github.sha) || format('pr-{0}', github.event.pull_request.number) }}",
  'cancel-in-progress': true,
};

test('the sweep guard selects Node 26.13.1', SWEEP, () => {
  const node = JOB.steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.equal(node.with['node-version'], '26.13.1');
});

test('the workflow pins every action to its approved immutable revision', SWEEP, () => {
  assert.match(WORKFLOW, /^\s+- uses: actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7$/m);
  assert.match(WORKFLOW, /^\s+- uses: actions\/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6$/m);
  assert.doesNotMatch(WORKFLOW, /^\s+- uses: actions\/(?:checkout|setup-node)@v\d+$/m);
});

test('the workflow starts from the base branch on pull_request_target, on every pull request event the suite uses', SWEEP, () => {
  assert.deepEqual(DOCUMENT.on.pull_request_target, { types: PULL_REQUEST_TYPES });
  assert.doesNotMatch(WORKFLOW, /^\s+ref:/m, 'a ref on the checkout would fetch the pull request\'s tree');
  assert.match(WORKFLOW, /fetch-depth: 0/);
});

test('the guard keeps one bounded run per pull request', SWEEP, () => {
  assert.deepEqual(DOCUMENT.concurrency, CONCURRENCY);
  assert.match(WORKFLOW, /^    timeout-minutes: 5$/m);
});

test('the check executes nothing from the pull request and holds a read-only token', SWEEP, () => {
  assert.match(WORKFLOW, /^permissions:\n  contents: read$/m);
  assert.equal((WORKFLOW.match(/^    permissions:/gm) ?? []).length, 0, 'no job may widen the token');
  assert.doesNotMatch(WORKFLOW, /npx|secrets\./);
  assert.match(WORKFLOW, /persist-credentials: false/);
  assert.match(WORKFLOW, /node scripts\/sweep-scope-check\.mjs "\$BASE_SHA" "\$HEAD_SHA"/);
});

// GitHub reads a workflow-level cache-mode as every job's default; the exact job key set below
// leaves no job able to override it.
test('ANTI-REGRESSION: the sweep guard token reaches no Actions cache', SWEEP, () => {
  assert.equal(DOCUMENT['cache-mode'], 'none');
});

// The parser the semantic half needs is installed, so the job is no longer install-free; what keeps
// the property is where the packages come from. One production install off the base tree's own lock,
// with no lifecycle script.
test('the only install is the base tree\'s production lock', SWEEP, () => {
  assert.deepEqual(JOB.steps.map((step) => step.run).filter((run) => /\bnpm\b/.test(run ?? '')),
    ['npm ci --omit=dev --ignore-scripts --no-audit --no-fund']);
});

test('the parser pins preserve the Linux guard installation boundary', SWEEP, () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.dependencies, {
    htmlparser2: '10.1.0',
    'mdast-util-from-markdown': '2.0.3',
    'mdast-util-gfm': '3.1.0',
    'micromark-extension-gfm': '3.0.0',
    nunjucks: '3.2.4',
  });
  const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8'));
  const packages = Object.entries(lock.packages);
  // The production lock holds no lifecycle package. --ignore-scripts would suppress one anyway, prepare included.
  assert.deepEqual(
    packages.filter(([, meta]) => meta.hasInstallScript && !meta.dev).map(([name]) => name),
    [],
  );
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
  const hosts = [...new Set(packages.map(([, meta]) => meta.resolved).filter(Boolean).map((url) => new URL(url).host))];
  assert.deepEqual(hosts, ['registry.npmjs.org']);
});

// A job its `if:` skips still reports a passing required check, so the condition is the whole
// decision: a managed pull request it missed would merge unjudged, which is why both prefixes are
// pinned. The workflow holds this one job, so no other job can report under the check's name. The
// exact key sets leave nothing else able to skip the job or a step, so a job that starts always
// reaches the check. A fork names its own branch: the condition compares it as a value, and no step
// may read it.
function assertSweepJobCondition() {
  assert.deepEqual(Object.keys(JOBS), ['sweep-scope']);
  assert.equal(JOB.if, SWEEP_CONDITION);
  assert.deepEqual(Object.keys(JOB).sort(), ['if', 'runs-on', 'steps', 'timeout-minutes']);
}

test('the job condition alone reads the branch name and decides the job, and a started job skips no step', SWEEP, () => {
  assertSweepJobCondition();
  assert.deepEqual(JOB.steps.map((step) => Object.keys(step).sort()),
    [['uses', 'with'], ['uses', 'with'], ['run'], ['env', 'run']]);
  assert.doesNotMatch(JSON.stringify(JOB.steps), /head_ref|head\.ref/);
});

test('ANTI-REGRESSION: merge groups report the sweep check without running the trusted PR guard', SWEEP, () => {
  assert.deepEqual(DOCUMENT.on, {
    pull_request_target: { types: PULL_REQUEST_TYPES },
    merge_group: { types: ['checks_requested'], branches: ['main'] },
  });
  assert.deepEqual(DOCUMENT.concurrency, CONCURRENCY);
  assertSweepJobCondition();
  assert.deepEqual(JOB.steps.at(-1).env, {
    HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    BASE_SHA: '${{ github.event.pull_request.base.sha }}',
  });
});

// GitHub pastes a `${{ }}` expression into the script text before bash reads it, which would run a
// value carrying a backtick or a `;`; reaching a value through `env:` and a quoted variable cannot.
test('fork-controlled values reach the shell through env, never interpolated into a run block', SWEEP, () => {
  for (const { run } of JOB.steps) if (run) assert.doesNotMatch(run, /\$\{\{/);
});

// The check's run block is executed, not pattern-matched, for the branch it can decide without a
// network call.
test('a judged branch whose head is missing fails loud instead of passing on an empty check', SWEEP, () => {
  const result = spawnSync('bash', ['-c', JOB.steps.at(-1).run], {
    env: { ...process.env, HEAD_SHA: '0'.repeat(40), BASE_SHA: 'unused' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /was not fetched/);
});
