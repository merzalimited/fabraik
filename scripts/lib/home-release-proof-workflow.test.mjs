// home-release-proof-workflow.test.mjs — the shape of .github/workflows/home-release-proof.yml.
//
// The workflow proves `init --home` and `check` against a real immutable release on three hosted runners. It runs
// candidate code on pull requests, so it stays read-only, pinned and credential-free, runs only in the public
// repository, and never widens its triggers. Each test reads the committed bytes inside its own body, so each fails on
// its own. The workflow runs on runners that do not install packages, so this file is only run by `test:scripts`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

/** @typedef {Record<string, any>} Yaml any because parsed workflow YAML has no static shape */

const PROOF_IF = "github.repository == 'merzalimited/fabraik' && (github.event_name == 'workflow_dispatch' || github.event.pull_request.draft == false)";

test('ANTI-REGRESSION: the Home release proof workflow stays read-only, pinned, credential-free and limited to the public repository', () => {
  const raw = readFileSync(new URL('../../.github/workflows/home-release-proof.yml', import.meta.url), 'utf8');
  const workflow = /** @type {Yaml} */ (load(raw));
  assert.deepEqual(Object.keys(workflow).sort(), ['cache-mode', 'jobs', 'name', 'on', 'permissions']);
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request', 'workflow_dispatch']);
  assert.equal(workflow.on.workflow_dispatch, null);
  assert.deepEqual(workflow.on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review']);
  assert.deepEqual(workflow.on.pull_request.paths, [
    'scripts/fabraik.mjs',
    'scripts/lib/home-*.mjs',
    'src/scripts/lib/home-*.mjs',
    'scripts/lib/fabraik-check.mjs',
    'scripts/lib/fabraik-release.mjs',
    'scripts/lib/init.mjs',
    '.github/workflows/home-release-proof.yml',
  ]);
  assert.deepEqual(workflow.permissions, { contents: 'read', attestations: 'read' });
  assert.equal(workflow['cache-mode'], 'none');
  assert.deepEqual(Object.keys(workflow.jobs), ['proof']);
  const job = /** @type {Yaml} */ (workflow.jobs.proof);
  assert.equal(job.permissions, undefined, 'no job may widen the workflow-level token');
  assert.deepEqual(Object.keys(job).sort(), ['if', 'runs-on', 'steps', 'strategy', 'timeout-minutes']);
  assert.equal(job['runs-on'], '${{ matrix.os }}');
  assert.equal(job.if, PROOF_IF);
  // The whole strategy, so no `include` adds a runner the operating-system axis does not name.
  assert.deepEqual(job.strategy, { 'fail-fast': false, matrix: { os: ['ubuntu-latest', 'macos-latest', 'windows-latest'] } });
  assert.doesNotMatch(raw, /\b(secrets|vars)\s*[.[]/);
  const uses = job.steps.filter((/** @type {Yaml} */ step) => step.uses !== undefined);
  assert.ok(uses.length > 0, 'the job must use pinned actions');
  for (const step of uses) assert.match(step.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, step.uses);
  const checkouts = uses.filter((/** @type {Yaml} */ step) => step.uses.startsWith('actions/checkout@'));
  assert.ok(checkouts.length > 0, 'the job must check out the candidate');
  for (const step of checkouts) {
    assert.equal(step.with['persist-credentials'], false);
    assert.equal(step.with.ref, '${{ github.event.pull_request.head.sha || github.sha }}');
  }
  for (const step of job.steps) assert.equal(step.with?.cache, undefined, 'no step may use a cache');
  assert.ok(job.steps[1].uses.startsWith('actions/setup-node@'), 'Node is set up second');
  assert.deepEqual(job.steps[2], { run: 'node scripts/gates/candidate.mjs here' }, 'the job composes right after Node setup');
  const withEnv = job.steps.filter((/** @type {Yaml} */ step) => step.env !== undefined);
  assert.deepEqual(withEnv.map((/** @type {Yaml} */ step) => step.env), [{ GH_TOKEN: '${{ github.token }}' }]);
});
