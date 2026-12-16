// release-candidate-workflow.test.mjs — the shape of .github/workflows/release-candidate-windows.yml.
//
// The workflow is started by hand and runs the Windows verification suite on hosted Windows against one full release
// commit. It runs candidate code, so it stays read-only, pinned and credential-free, and it carries the same steps as
// the required pull-request Windows shard 2/2 job (`installed_windows_shard_2` in tests.yml) with the installed suite
// unsharded, because YAML anchors cannot cross files.
// Each test reads the committed bytes inside its own body, so each fails on its own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';

/** @typedef {Record<string, any>} Yaml any because parsed workflow YAML has no static shape */

const CANDIDATE_REF = '${{ inputs.candidate }}';
const REJECTION = '::error::candidate must be a full 40-character lowercase commit.\n';

/** @param {string} path */
function readRepositoryFile(path) {
  return readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
}

function readReleaseCandidate() {
  const raw = readRepositoryFile('.github/workflows/release-candidate-windows.yml');
  const workflow = /** @type {Yaml} */ (load(raw));
  return { raw, workflow, job: /** @type {Yaml} */ (workflow.jobs.hosted_windows) };
}

// new behaviour: the manual release candidate workflow cannot widen its trigger, token, cache, credentials or pins.
test('ANTI-REGRESSION: the release candidate Windows workflow stays manual, read-only, pinned and credential-free', () => {
  const { raw, workflow, job } = readReleaseCandidate();
  assert.deepEqual(Object.keys(workflow).sort(), ['cache-mode', 'jobs', 'name', 'on', 'permissions', 'run-name']);
  assert.deepEqual(workflow.on, {
    workflow_dispatch: {
      inputs: {
        candidate: { description: 'The full 40-character commit to certify', required: true, type: 'string' },
      },
    },
  });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow['cache-mode'], 'none');
  assert.deepEqual(Object.keys(workflow.jobs), ['hosted_windows']);
  assert.deepEqual(Object.keys(job).sort(), ['env', 'name', 'runs-on', 'steps', 'timeout-minutes']);
  assert.equal(job.name, 'hosted Windows check');
  assert.equal(job['runs-on'], 'windows-latest');
  assert.doesNotMatch(raw, /\b(secrets|vars)\s*[.[]/);
  const uses = job.steps.filter((/** @type {Yaml} */ step) => step.uses !== undefined);
  assert.ok(uses.length > 0, 'the job must use pinned actions');
  for (const step of uses) assert.match(step.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, step.uses);
  const checkouts = uses.filter((/** @type {Yaml} */ step) => step.uses.startsWith('actions/checkout@'));
  assert.ok(checkouts.length > 0, 'the job must check out the candidate');
  for (const step of checkouts) {
    assert.equal(step.with['persist-credentials'], false);
    assert.equal(step.with.ref, CANDIDATE_REF);
  }
  for (const step of job.steps) assert.equal(step.with?.cache, undefined, 'no step may use a cache');
});

// new behaviour: only a full lowercase commit, never a moving name, reaches the checkout.
test('the release candidate Windows workflow accepts only a full lowercase commit before checkout', () => {
  const { workflow, job } = readReleaseCandidate();
  assert.equal(workflow['run-name'], 'Hosted Windows check of ' + CANDIDATE_REF);
  const [validator] = job.steps;
  assert.equal(validator.shell, 'bash', 'the validator is a Bash script, and Windows defaults to PowerShell');
  assert.ok(job.steps.findIndex((/** @type {Yaml} */ step) => step.uses?.startsWith('actions/checkout@')) > 0);
  assert.deepEqual(validator.env, { CANDIDATE: CANDIDATE_REF });
  assert.equal(validator.if, undefined, 'the validator must run on every dispatch');
  assert.equal(validator['continue-on-error'], undefined, 'a rejected candidate must fail the job');
  const hex = 'a1b2c3d4e5'.repeat(4);
  const accepted = spawnSync('bash', ['-c', validator.run], { env: { ...process.env, CANDIDATE: hex }, encoding: 'utf8' });
  assert.equal(accepted.error, undefined, 'the validation shell must execute');
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(accepted.stdout, '');
  assert.equal(accepted.stderr, '');
  for (const candidate of ['', hex.slice(1), hex + 'a', 'x' + hex, hex.toUpperCase()]) {
    const label = JSON.stringify(candidate);
    const result = spawnSync('bash', ['-c', validator.run], { env: { ...process.env, CANDIDATE: candidate }, encoding: 'utf8' });
    assert.equal(result.error, undefined, `${label} must execute the validation shell`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, REJECTION, label);
  }
});

// new behaviour: the release job drifts from the required pull-request Windows job only where the plan says.
test('the release candidate Windows job runs every step of the pull-request Windows job, its hook tests always', () => {
  const { job } = readReleaseCandidate();
  const tests = /** @type {Yaml} */ (load(readRepositoryFile('.github/workflows/tests.yml')));
  // Shard 2/2 runs every Windows step; the release job runs the whole installed suite unsharded.
  const installed = tests.jobs.installed_windows_shard_2;
  const expected = structuredClone(installed.steps);
  expected[0].with.ref = CANDIDATE_REF;
  for (const step of expected) {
    if (step.if !== undefined) step.if = step.if.replace(' && env.TEST_SHARD == \'2/2\'', '');
  }
  const suite = expected.find((/** @type {Yaml} */ step) => step.run?.startsWith('node scripts/run-log.mjs suite installed -- '));
  suite.run = 'node scripts/run-log.mjs suite installed -- npm run tree:test:installed';
  const hooks = expected.find((/** @type {Yaml} */ step) => step.name === 'Run the hook tests');
  hooks.if = '${{ !cancelled() && steps.short_temp.outcome == \'success\' }}';
  assert.deepEqual(job.steps[3], { run: 'node scripts/gates/candidate.mjs here' }, 'the job composes right after Node setup');
  assert.deepEqual(job.steps.slice(1), expected);
  assert.equal(job['timeout-minutes'], installed['timeout-minutes']);
  const { PR_HEAD_SHA: _omitted, TEST_SHARD: _sharded, ...installedEnv } = installed.env;
  assert.deepEqual(job.env, installedEnv);
});
