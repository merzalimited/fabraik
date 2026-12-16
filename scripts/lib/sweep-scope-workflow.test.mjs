// sweep-scope-workflow.test.mjs — the safe shape of the two sweep-scope guards: the tracked
// .github/workflows/sweep-scope.yml and the central .github/workflows/sweep-scope-product.yml that
// an organisation ruleset runs for zero-copy products.
//
// The guard judges a pull request the sweep or triage routine opened, so the enforcer must not come
// from the pull request it judges: the workflow runs on pull_request_target, checks out the base
// branch, installs only that branch's own locked production dependencies, executes nothing from the
// pull request's tree. Its job skips outside managed pull request branches and on merge groups.
// The central workflow runs on pull_request, which the ruleset route makes trusted, and takes its
// evaluator from Fabraik's own pinned commit, never the candidate's tree.
// The lock's shape is pinned because the guard installs the base's dependencies. Tracked bytes do not
// prove a maintenance routine, schedule, required check, ruleset, or publication environment is active.
// Each assertion guards the committed bytes (docs/TESTING-STRATEGY.md section 2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { sweepOn } from './runtimes.mjs';
import { ALLOWED, repo } from './sweep-scope-corpus.mjs';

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

// The central workflow's tests read the file inside their own bodies, so each fails alone while it is absent.
const CENTRAL_PATH = '.github/workflows/sweep-scope-product.yml';
const CENTRAL_CONDITION = "github.event_name == 'pull_request' && (startsWith(github.head_ref, 'docs-sweep/') || startsWith(github.head_ref, 'docs-triage/'))";
const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const SETUP_NODE = 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38';
const CENTRAL_GUARD_RUN = `set -euo pipefail
if [[ -z "$FABRAIK_REPOSITORY" || ! "$FABRAIK_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "sweep-scope: GitHub named no pinned Fabraik commit for this workflow" >&2
  exit 1
fi
`;
const CENTRAL_CHECK_RUN = `set -euo pipefail
if ! git cat-file -e "$HEAD_SHA^{commit}"; then
  echo "sweep-scope: head $HEAD_SHA was not fetched; a later push re-runs this check" >&2
  exit 1
fi
node ../fabraik/src/scripts/sweep-scope-check.mjs "$BASE_SHA" "$HEAD_SHA"
`;

function readCentral() {
  const text = readFileSync(resolve(ROOT, CENTRAL_PATH), 'utf8');
  const document = load(text);
  return { text, document, job: document.jobs.scope };
}

/** @param {string} run @param {Record<string, string>} env @param {string} [cwd] */
function runBash(run, env, cwd) {
  return spawnSync('bash', ['-c', run], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
}

test('ANTI-REGRESSION: the central sweep check starts only from a pull request or a merge group', () => {
  const { document } = readCentral();
  assert.deepEqual(Object.keys(document.on).sort(), ['merge_group', 'pull_request']);
  assert.equal(document.on.pull_request, null);
  assert.deepEqual(document.on.merge_group, { types: ['checks_requested'] });
});

test('ANTI-REGRESSION: the central sweep check holds a read-only token and reaches no cache', () => {
  const { text, document, job } = readCentral();
  assert.deepEqual(document.permissions, { contents: 'read' });
  assert.equal(job.permissions, undefined, 'no job may widen the token');
  assert.equal(document['cache-mode'], 'none');
  assert.doesNotMatch(text, /npx|secrets\./);
  const checkouts = job.steps.filter((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 2);
  for (const step of checkouts) assert.equal(step.with['persist-credentials'], false);
});

test("ANTI-REGRESSION: the central sweep check runs Fabraik's evaluator from its own pinned commit, never the candidate's tree", () => {
  const { job } = readCentral();
  assert.deepEqual(job.steps.map((step) => Object.keys(step).sort()), [
    ['env', 'run'],
    ['uses', 'with'],
    ['uses', 'with'],
    ['uses', 'with'],
    ['run'],
    ['env', 'run', 'working-directory'],
  ]);
  const [guard, product, fabraik, node, install, check] = job.steps;
  assert.deepEqual(guard.env, {
    FABRAIK_REPOSITORY: '${{ job.workflow_repository }}',
    FABRAIK_SHA: '${{ job.workflow_sha }}',
  });
  assert.equal(guard.run, CENTRAL_GUARD_RUN);
  assert.deepEqual(product.with, {
    ref: '${{ github.event.pull_request.base.sha }}',
    path: 'product',
    'fetch-depth': 0,
    'persist-credentials': false,
  });
  assert.deepEqual(fabraik.with, {
    repository: '${{ job.workflow_repository }}',
    ref: '${{ job.workflow_sha }}',
    path: 'fabraik',
    'persist-credentials': false,
  });
  assert.deepEqual(node.with, { 'node-version': '26.13.1' });
  assert.equal(install.run, 'npm ci --omit=dev --ignore-scripts --no-audit --no-fund --prefix fabraik');
  assert.equal(check['working-directory'], 'product');
  assert.deepEqual(check.env, {
    HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    BASE_SHA: '${{ github.event.pull_request.base.sha }}',
  });
  assert.equal(check.run, CENTRAL_CHECK_RUN);
  assert.equal(product.uses, CHECKOUT);
  assert.equal(fabraik.uses, CHECKOUT);
  assert.equal(node.uses, SETUP_NODE);

  // The pinned checkout beside the product holds the evaluator under src/ alone, with its installed packages.
  const candidate = repo();
  const pinned = join(dirname(candidate.dir), 'fabraik');
  for (const path of ['sweep-scope-check.mjs', 'lib/sweep-scope-evaluate.mjs', 'lib/sweep-scope.mjs']) {
    cpSync(join(ROOT, 'src/scripts', path), join(pinned, 'src/scripts', path));
  }
  symlinkSync(join(ROOT, 'node_modules'), join(pinned, 'node_modules'), 'dir');
  const judged = (path, text) => {
    candidate.git('checkout', '--quiet', '--detach', candidate.base);
    candidate.write(path, text);
    return runBash(check.run, { BASE_SHA: candidate.base, HEAD_SHA: candidate.commit('sweep edit') }, candidate.dir);
  };
  const passed = judged('docs/ALLOWED.md', `${ALLOWED}One more plain sentence.\n`);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /^sweep-scope: 1 modified path, all in the may-edit column;/);
  const refused = judged('src/code.js', 'export const x = 2;\n');
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /^ {2}src\/code\.js is not in the may-edit column of docs\/DOC-SWEEP\.md at /m);
});

test('the central job condition judges only sweep and triage pull requests and alone reads the branch name', () => {
  const { document, job } = readCentral();
  assert.deepEqual(Object.keys(document.jobs), ['scope']);
  assert.equal(job.if, CENTRAL_CONDITION);
  assert.deepEqual(Object.keys(job).sort(), ['if', 'runs-on', 'steps', 'timeout-minutes']);
  assert.equal(job['runs-on'], 'ubuntu-latest');
  assert.doesNotMatch(JSON.stringify(job.steps), /head_ref|head\.ref/);
  for (const { run } of job.steps) if (run) assert.doesNotMatch(run, /\$\{\{/);
});

test('ANTI-REGRESSION: the central check refuses to run when GitHub names no pinned Fabraik commit', () => {
  const { job } = readCentral();
  const commit = 'a'.repeat(40);
  const empty = runBash(job.steps[0].run, { FABRAIK_REPOSITORY: '', FABRAIK_SHA: commit });
  assert.equal(empty.status, 1);
  const branch = runBash(job.steps[0].run, { FABRAIK_REPOSITORY: 'merzalimited/fabraik', FABRAIK_SHA: 'main' });
  assert.equal(branch.status, 1);
  assert.match(branch.stderr, /no pinned Fabraik commit/);
  const valid = runBash(job.steps[0].run, { FABRAIK_REPOSITORY: 'merzalimited/fabraik', FABRAIK_SHA: commit });
  assert.equal(valid.status, 0);
});

test('a judged branch whose head is missing fails loud in the central check too', () => {
  const { job } = readCentral();
  const result = runBash(job.steps.at(-1).run, { HEAD_SHA: '0'.repeat(40), BASE_SHA: 'a'.repeat(40) });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /was not fetched/);
});
