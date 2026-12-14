import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { fixtureShell } from './posix-shell.mjs';

function deploymentWorkflow() {
  const file = new URL('../../.github/workflows/fabraik-docs-deploy.yml', import.meta.url);
  return load(readFileSync(file, 'utf8'));
}

// Tokens are counted in the parsed workflow, so a comment naming one does not count.
const occurrences = (value, expression) => JSON.stringify(value).split(expression).length - 1;

// A repository that is not Fabraik's: its own account, its Pages project and the subdomain Cloudflare gave that project,
// which is not the project's name.
const pagesAccount = '4f1e2d3c4b5a69788796a5b4c3d2e1f0';
const pagesProject = 'widgets-docs';
const pagesSubdomain = 'widgets-docs-x1.pages.dev';
const projectAddress = `https://api.cloudflare.com/client/v4/accounts/${pagesAccount}/pages/projects/${pagesProject}`;

// The workflow step's own bash and arguments; on Windows the Git Bash beside the fixture shell.
function stepShell(step) {
  const [workflowShell, ...shellArgs] = step.shell.split(' ');
  if (process.platform !== 'win32') return [workflowShell, shellArgs.slice(0, -1)];
  const sh = fixtureShell();
  assert.ok(sh, 'Workflow step proof requires Git Bash');
  return [path.join(path.dirname(sh), 'bash.exe'), shellArgs.slice(0, -1)];
}

// Fake git, npx, curl and gh that append each call to one log in call order. Each curl call reads its standard input into
// curl-stdin-<n> and answers with response-<n>.json, so a call nobody prepared an answer for fails. gh api answers only
// for the environment DOCS_SITE_ENVIRONMENT names, from environment.json and policies.json, and for the comparison of main
// with SOURCE_SHA, from compare.json, and like GitHub answers 404
// where that file is absent; it applies --jq as gh does.
function writeFakeTools(directory) {
  const record = (command) => `{ printf ${command}; printf '\\0%s' "$@"; printf '\\n'; } >> "$FAKE_CALLS/calls"\n`;
  writeFileSync(path.join(directory, 'git'), `#!/bin/bash\n${record('git')}printf '%s\\n' "$FAKE_SHA"\n`, { mode: 0o755 });
  writeFileSync(path.join(directory, 'npx'), `#!/bin/bash\n${record('npx')}exit "\${FAKE_NPX_STATUS:-0}"\n`, { mode: 0o755 });
  writeFileSync(path.join(directory, 'curl'), [
    '#!/bin/bash',
    record('curl').trimEnd(),
    'n=$(( $(cat "$FAKE_CALLS/curl-count" 2>/dev/null || echo 0) + 1 ))',
    'printf \'%s\' "$n" > "$FAKE_CALLS/curl-count"',
    'cat > "$FAKE_CALLS/curl-stdin-$n"',
    'cat "$FAKE_CALLS/response-$n.json" || exit 99',
    'exit "${FAKE_CURL_STATUS:-0}"',
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(directory, 'gh'), [
    '#!/bin/bash',
    record('gh').trimEnd(),
    'endpoint=\'\'',
    'filter=\'\'',
    'while (( $# )); do',
    '  case $1 in',
    '    --jq|-q) filter=$2; shift ;;',
    '    repos/*|/repos/*) endpoint=${1#/} ;;',
    '  esac',
    '  shift',
    'done',
    'environment="repos/$GITHUB_REPOSITORY/environments/$DOCS_SITE_ENVIRONMENT"',
    'case ${endpoint%%\\?*} in',
    '  "$environment") body="$FAKE_CALLS/environment.json" ;;',
    '  "$environment/deployment-branch-policies") body="$FAKE_CALLS/policies.json" ;;',
    '  "repos/$GITHUB_REPOSITORY/compare/refs/heads/main...$SOURCE_SHA") body="$FAKE_CALLS/compare.json" ;;',
    '  *) body="$FAKE_CALLS/absent" ;;',
    'esac',
    'if [[ ! -e "$body" ]]; then',
    '  printf \'{"message":"Not Found","status":"404"}\\n\'',
    '  echo \'gh: Not Found (HTTP 404)\' >&2',
    '  exit 1',
    'fi',
    'if [[ -n $filter ]]; then jq -r "$filter" "$body"; else cat "$body"; fi',
    '',
  ].join('\n'), { mode: 0o755 });
}

// The logged calls, each as [command, ...arguments].
function readFakeCalls(directory) {
  const log = path.join(directory, 'calls');
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8').split('\n').slice(0, -1).map((line) => line.split('\0'));
}

// Runs a workflow step's body under its own shell in a fresh folder holding the fake tools and the given files, each an
// object written as JSON or a string. The upload and inventory scenario loops keep their own runs, which also read each
// curl call's standard input.
function runStep(step, env, files = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'fabraik-doc-step-'));
  try {
    writeFakeTools(directory);
    for (const [name, content] of Object.entries({ 'step.sh': step.run, ...files })) {
      mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
      writeFileSync(path.join(directory, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const [shell, shellArgs] = stepShell(step);
    const result = spawnSync(shell, [...shellArgs, path.join(directory, 'step.sh')], {
      cwd: directory, encoding: 'utf8',
      env: {
        PATH: `${directory}${path.delimiter}${process.env.PATH}`, GITHUB_OUTPUT: path.join(directory, 'github-output'),
        FAKE_CALLS: directory, ...env,
      },
    });
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr, calls: readFakeCalls(directory) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('ANTI-REGRESSION: documentation deployment runs only for pushes to main in public merzalimited/fabraik, with a read-only default token, unpersisted checkout credentials and the approved token', () => {
  const workflow = deploymentWorkflow();
  assert.deepEqual(Object.keys(workflow).sort(), ['concurrency', 'jobs', 'name', 'on', 'permissions']);
  assert.deepEqual(Object.keys(workflow.on), ['push']);
  assert.deepEqual(Object.keys(workflow.on.push).sort(), ['branches']);
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.concurrency, { group: 'docs-site-deploy', 'cancel-in-progress': false });
  const guard = "github.repository == 'merzalimited/fabraik' && github.event.repository.private == false"
    + " && github.event_name == 'push' && github.ref == 'refs/heads/main'";
  assert.deepEqual(Object.keys(workflow.jobs), ['inventory', 'catalog', 'build', 'deploy']);
  const { inventory, catalog, build, deploy } = workflow.jobs;
  assert.equal(occurrences(workflow, 'secrets.'), 2, 'only the inventory and upload steps receive a secret');
  assert.equal(occurrences(workflow, 'secrets.CLOUDFLARE_API_TOKEN'), 2, 'the Cloudflare token reaches the inventory and upload steps');
  assert.equal(occurrences(workflow, 'github.token'), 3,
    'only the catalog step and each credentialed job\'s environment check are handed GH_TOKEN');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    for (const step of job.steps) {
      assert.ok(!String(step.run ?? '').includes('${{'), `${name} passes expressions through env, never into a run script`);
    }
  }
  const strictBash = 'bash --noprofile --norc -e -o pipefail {0}';
  const environment = '${{ vars.DOCS_SITE_ENVIRONMENT }}';
  const providerEnv = {
    CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
    CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}',
    CLOUDFLARE_PAGES_PROJECT: '${{ vars.CLOUDFLARE_PAGES_PROJECT }}',
  };
  const checkout = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
  const setupNode = 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38';
  const deployed = '${{ needs.inventory.outputs.deployed }}';

  assert.deepEqual(Object.keys(inventory).sort(), ['environment', 'if', 'outputs', 'permissions', 'runs-on', 'steps', 'timeout-minutes']);
  assert.equal(inventory.environment, environment);
  assert.deepEqual(inventory.permissions, { actions: 'read' });
  assert.equal(inventory.if, guard);
  assert.equal(inventory['runs-on'], 'ubuntu-latest');
  assert.equal(inventory['timeout-minutes'], 5);
  assert.equal(inventory.steps.length, 2, 'the inventory runs the environment check and one listing step, and no checkout');
  const listing = inventory.steps.find((step) => step.id === 'list');
  assert.deepEqual(Object.keys(listing).sort(), ['env', 'id', 'name', 'run', 'shell'], 'the inventory step runs no action');
  assert.equal(listing.shell, strictBash);
  assert.deepEqual(listing.env, providerEnv);
  assert.deepEqual(inventory.outputs, { deployed: `\${{ steps.${listing.id}.outputs.deployed }}` });

  assert.deepEqual(Object.keys(catalog).sort(), ['if', 'outputs', 'runs-on', 'steps', 'timeout-minutes']);
  assert.equal(catalog.if, guard);
  assert.equal(catalog['runs-on'], 'ubuntu-latest');
  assert.equal(catalog['timeout-minutes'], 5);
  assert.deepEqual(catalog.outputs, { published: '${{ steps.catalog.outputs.published }}' });
  assert.deepEqual(catalog.steps, [
    { uses: checkout, with: { ref: 'main', 'persist-credentials': false } },
    { uses: setupNode, with: { 'node-version': '26.13.1' } },
    { id: 'catalog', run: 'node docs-site/release-catalog.mjs >> "$GITHUB_OUTPUT"', env: { GH_TOKEN: '${{ github.token }}' } },
  ]);

  const published = { FABRAIK_DOCS_PUBLISHED: '${{ needs.catalog.outputs.published }}' };
  assert.deepEqual(Object.keys(build).sort(), ['if', 'needs', 'outputs', 'runs-on', 'steps', 'timeout-minutes']);
  assert.deepEqual(build.needs, ['inventory', 'catalog']);
  assert.equal(build['runs-on'], 'ubuntu-latest');
  assert.equal(build['timeout-minutes'], 30);
  assert.deepEqual(build.outputs, { 'source-sha': '${{ steps.source.outputs.sha }}' });
  assert.deepEqual(build.steps, [
    {
      uses: checkout,
      with: { ref: 'main', 'fetch-depth': 0, 'persist-credentials': false },
    },
    {
      uses: setupNode,
      with: {
        'node-version': '26.13.1', cache: 'npm',
        'cache-dependency-path': 'docs-site/package-lock.json',
      },
    },
    { run: 'npm ci --ignore-scripts --prefix docs-site' },
    { id: 'source', run: 'echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"' },
    { run: 'npm --prefix docs-site run docs:build', env: published },
    {
      name: 'Build release sites', if: "needs.inventory.result == 'success'",
      run: 'node docs-site/build-releases.mjs', env: { ...published, DEPLOYED: deployed },
    },
    {
      if: "needs.inventory.result == 'success'",
      uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
      with: {
        name: 'docs-site', path: 'docs-site/build\n_releases\n', 'include-hidden-files': true,
        'if-no-files-found': 'error', 'retention-days': 1,
      },
    },
  ]);
  // Release trees' own code runs in the build job, so it holds no secret and no environment.
  assert.ok(!JSON.stringify(build).includes('secrets'), 'The build job holds no secret');
  assert.ok(!JSON.stringify(build).includes('github.token'), 'The build job is handed no GH_TOKEN');
  assert.deepEqual(Object.keys(deploy).sort(), ['environment', 'if', 'needs', 'permissions', 'runs-on', 'steps', 'timeout-minutes']);
  assert.equal(deploy.environment, environment);
  assert.deepEqual(deploy.permissions, { actions: 'read' });
  assert.equal(deploy.if, guard);
  assert.deepEqual([...deploy.needs].sort(), ['build', 'catalog', 'inventory']);
  assert.equal(deploy['runs-on'], 'ubuntu-latest');
  assert.equal(deploy['timeout-minutes'], 15);
  assert.equal(deploy.steps.length, 5);
  assert.deepEqual(deploy.steps.slice(1, 4), [
    { uses: setupNode, with: { 'node-version': '26.13.1' } },
    {
      uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
      // The artifact holds docs-site/build and _releases, extracted apart from the folder the token-holding step runs in.
      with: { name: 'docs-site', path: 'artifact' },
    },
    { run: 'npx --yes wrangler@4.149.0 --version' },
  ]);
  const upload = deploy.steps[4];
  assert.deepEqual(Object.keys(upload).sort(), ['env', 'name', 'run', 'shell']);
  assert.equal(upload.shell, strictBash);
  assert.deepEqual(upload.env, {
    ...providerEnv,
    SOURCE_SHA: '${{ needs.build.outputs.source-sha }}',
    DEPLOYED: deployed,
    PUBLISHED: '${{ needs.catalog.outputs.published }}',
  });
  assert.equal(typeof upload.run, 'string');
  assert.ok(upload.run.trim(), 'Upload step requires an executable body');
});

test('the publisher still builds its main site after inventory failure once the catalog succeeds', () => {
  assert.equal(deploymentWorkflow().jobs.build.if,
    "github.repository == 'merzalimited/fabraik' && github.event.repository.private == false"
    + " && github.event_name == 'push' && github.ref == 'refs/heads/main' && !cancelled() && needs.catalog.result == 'success'");
});

test('ANTI-REGRESSION: the shared docs site build runs only on main, holds no secret or environment, and uploads the finished site as the build output docs-site', () => {
  const file = new URL('../../.github/workflows/docs-site-build.yml', import.meta.url);
  const workflow = load(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(workflow).sort(), ['concurrency', 'jobs', 'name', 'on', 'permissions']);
  assert.equal(workflow.name, 'documentation build');
  assert.deepEqual(workflow.on, { push: { branches: ['main'] } });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.concurrency, { group: 'docs-site-build', 'cancel-in-progress': false, queue: 'max' });
  assert.deepEqual(Object.keys(workflow.jobs).sort(), ['build', 'catalog']);
  const { catalog, build } = workflow.jobs;
  for (const job of [catalog, build]) {
    assert.equal(job.if, "github.event_name == 'push' && github.ref == 'refs/heads/main'");
    assert.ok(job.steps[0].uses?.startsWith('actions/checkout'), 'a job does not start with a checkout');
    for (const key of ['environment', 'permissions', 'continue-on-error']) assert.equal(key in job, false, `a job has ${key}`);
    for (const step of job.steps) {
      for (const key of ['if', 'continue-on-error']) assert.equal(key in step, false, `a step has ${key}`);
      if (step.uses?.startsWith('actions/checkout')) {
        assert.equal(step.with.ref, '${{ github.sha }}');
        assert.equal(step.with['persist-credentials'], false);
      }
    }
  }
  assert.equal(occurrences(workflow, 'secrets.'), 0);
  assert.equal(occurrences(workflow, 'github.token'), 1);
  const catalogStep = catalog.steps.find((step) => step.id === 'catalog');
  assert.equal(catalogStep.run, 'node docs-site/release-catalog.mjs >> "$GITHUB_OUTPUT"');
  assert.deepEqual(catalogStep.env, { GH_TOKEN: '${{ github.token }}' });
  assert.equal(catalog.outputs.published, '${{ steps.catalog.outputs.published }}');
  assert.equal(build.needs, 'catalog');
  assert.equal(build.steps[0].with['fetch-depth'], 0);
  const setupNode = build.steps.findIndex((step) => step.uses?.startsWith('actions/setup-node'));
  assert.deepEqual(build.steps.slice(setupNode + 1), [
    { run: 'npm ci --ignore-scripts --prefix docs-site' },
    {
      run: 'npm --prefix docs-site run docs:build',
      env: { FABRAIK_DOCS_PUBLISHED: '${{ needs.catalog.outputs.published }}', FABRAIK_DOCS_RELEASE_SITES: 'none' },
    },
    {
      uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
      with: { name: 'docs-site', path: 'docs-site/build', 'include-hidden-files': true, 'if-no-files-found': 'error', 'retention-days': 7 },
    },
  ]);
});

test('ANTI-REGRESSION: the install guide\'s Cloudflare example publishes only a successful main build\'s output with an environment-held token and runs none of its files', () => {
  const workflow = installGuidePublishWorkflow();
  const build = load(readFileSync(new URL('../../.github/workflows/docs-site-build.yml', import.meta.url), 'utf8'));
  assert.deepEqual(workflow.on, { workflow_run: { workflows: [build.name], types: ['completed'], branches: ['main'] } });
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(Object.keys(workflow.jobs), ['confirm', 'publish']);
  const job = workflow.jobs.publish;
  assert.deepEqual(job.permissions, { actions: 'read' });
  assert.equal(job.steps.some((step) => step.name === "Confirm the build's commit is on main"), false);
  assert.equal(job.if, "github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && github.event.workflow_run.head_repository.full_name == github.repository");
  assert.ok(job.environment, 'the job sets no environment');
  assert.equal(job.steps.some((step) => step.uses?.startsWith('actions/checkout')), false);
  const lastStep = job.steps.at(-1);
  assert.equal(occurrences(job, 'secrets.'), 1);
  assert.equal(lastStep.env.CLOUDFLARE_API_TOKEN, '${{ secrets.CLOUDFLARE_API_TOKEN }}');
  const download = job.steps.find((step) => step.uses?.startsWith('actions/download-artifact'));
  const pinned = deploymentWorkflow().jobs.deploy.steps.find((step) => step.uses?.startsWith('actions/download-artifact'));
  assert.equal(download.uses.split(' ')[0], pinned.uses.split(' ')[0]);
  assert.deepEqual(download.with, {
    name: 'docs-site',
    'run-id': '${{ github.event.workflow_run.id }}',
    'github-token': '${{ github.token }}',
    path: '${{ runner.temp }}/site',
  });
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const env = { SOURCE_SHA: sha, CLOUDFLARE_API_TOKEN: 'fixture-token', CLOUDFLARE_ACCOUNT_ID: pagesAccount };
  const published = runStep(lastStep, env, { 'site/index.html': '<!doctype html>' });
  assert.equal(published.status, 0, published.output);
  assert.deepEqual(published.calls, [[
    'npx', '--offline', '--yes', 'wrangler@4.149.0', 'pages', 'deploy', 'site', '--project-name={{PROJECT_NAME}}', '--branch=main',
    `--commit-hash=${sha}`, '--commit-dirty=false',
  ]]);
  const refused = runStep(lastStep, env, { 'site/index.html': '<!doctype html>', 'site/_worker.js': 'export default {};' });
  assert.equal(refused.status, 1);
  assert.ok(refused.output.includes('site/_worker.js is not part of the static site, so nothing was published.'), refused.output);
  assert.deepEqual(refused.calls, []);
});

/**
 * @typedef {object} UploadScenario One documentation upload run and what it must do.
 * @property {string} name
 * @property {unknown} [response] The one provider answer, when the scenario has a single lookup.
 * @property {unknown[]} [responses] The provider answers in call order.
 * @property {boolean} [verified] The run succeeds.
 * @property {boolean} [unverified] The run ends with the unverified-state remedy.
 * @property {string} [token]
 * @property {string} [sourceSha]
 * @property {number} [npxStatus]
 * @property {number} [curlStatus]
 * @property {{ expected?: string, built?: string, deployed?: string }} [releases]
 * @property {string} [published]
 * @property {RegExp | RegExp[]} [diagnostic]
 * @property {Record<string, string>} [files]
 * @property {'refused' | 'uploaded' | 'unverified'} [release]
 */

// The workflow the install guide's Cloudflare example holds.
function installGuidePublishWorkflow() {
  const guide = readFileSync(new URL('../../docs/INSTALL-DOCS-SITE.md', import.meta.url), 'utf8');
  const block = /^([ \t]*)```yaml title=".github\/workflows\/docs-site-publish\.yml"\n([\s\S]*?)\n[ \t]*```$/m.exec(guide);
  assert.ok(block, 'the guide holds no yaml block titled .github/workflows/docs-site-publish.yml');
  return load(block[2].split('\n').map((line) => (line.startsWith(block[1]) ? line.slice(block[1].length) : line)).join('\n'));
}

test('ANTI-REGRESSION: the install guide\'s Cloudflare example uploads only a build whose commit is on main', () => {
  const workflow = installGuidePublishWorkflow();
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(Object.keys(workflow.jobs), ['confirm', 'publish']);
  const { confirm: confirmJob, publish } = workflow.jobs;
  assert.equal(confirmJob.if, publish.if);
  assert.deepEqual(confirmJob.permissions, { contents: 'read' });
  assert.equal('environment' in confirmJob || 'continue-on-error' in confirmJob, false);
  assert.equal(confirmJob.steps.length, 1);
  const [step] = confirmJob.steps;
  assert.equal(step.name, "Confirm the build's commit is on main");
  assert.equal(occurrences(step, 'CLOUDFLARE_API_TOKEN'), 0);
  // Under GitHub's default step condition a failed confirmation skips every later step, unless one of these overrides it.
  assert.equal('if' in step || 'continue-on-error' in step, false);
  assert.deepEqual(step.env, { GH_TOKEN: '${{ github.token }}', SOURCE_SHA: '${{ github.event.workflow_run.head_sha }}' });
  assert.equal(publish.needs, 'confirm');
  assert.deepEqual(publish.permissions, { actions: 'read' });
  assert.equal('continue-on-error' in publish, false);
  assert.equal(publish.steps.some((candidate) => candidate.name === step.name), false);
  assert.equal(publish.steps.some((candidate) => 'if' in candidate && (candidate.env?.CLOUDFLARE_API_TOKEN || candidate.run === 'npx --yes wrangler@4.149.0 --version')), false);
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const env = { GH_TOKEN: 'fixture-token', GITHUB_REPOSITORY: 'owner/repository', SOURCE_SHA: sha };
  const refusal = "The build's commit is not on main, so nothing was published.";
  for (const [status, admitted] of /** @type {[string, boolean][]} */ ([['identical', true], ['behind', true], ['ahead', false], ['diverged', false]])) {
    const result = runStep(step, env, { 'compare.json': { status } });
    assert.deepEqual(result.calls, [['gh', 'api', `repos/owner/repository/compare/refs/heads/main...${sha}`, '--jq', '.status']], status);
    if (admitted) {
      assert.equal(result.status, 0, `${status}: ${result.output}`);
      assert.equal(result.output.includes(refusal), false, status);
    } else {
      assert.equal(result.status, 1, status);
      assert.ok(result.output.includes(refusal), `${status}: ${result.output}`);
    }
  }
});

test('ANTI-REGRESSION: the install guide\'s Cloudflare example installs Wrangler in a step without its token before the upload', () => {
  const { steps } = installGuidePublishWorkflow().jobs.publish;
  const upload = steps.findIndex((step) => step.env?.CLOUDFLARE_API_TOKEN);
  const install = steps.findIndex((step) => step.run === 'npx --yes wrangler@4.149.0 --version');
  assert.ok(install >= 0 && install < upload, 'a step installing Wrangler comes before the upload step');
  assert.deepEqual(Object.keys(steps[install]), ['run']);
  assert.equal(occurrences(steps[install], 'CLOUDFLARE_API_TOKEN'), 0);
});

test('the publishing credential page says what a publishing run checks and what only the read-back checks', () => {
  const reference = readFileSync(new URL('../../docs/DOCS-CREDENTIAL.md', import.meta.url), 'utf8')
    .replace(/\s+/g, ' ');
  const sentences = [
    "A publishing run checks the environment's rule, the secret's presence, the variables' form and that the Pages project answers the token.",
    "It cannot see the project's production branch, the profile's address or the Access sign-in, so only this read-back checks them.",
  ];
  assert.ok(reference.includes(sentences.join(' ')), 'the reference states what a run checks and what only the read-back checks');
  assert.ok(reference.includes("Neither the repository's own Actions secrets nor the organization secrets shared with it hold a secret of that name, which the workflow cannot tell apart and would read whenever the environment lacks its own."),
    'the reference rules out an organization secret of the token\'s name');
});

test('documentation upload step avoids the case-changing expansions bash 3.2 lacks', () => {
  const { run } = deploymentWorkflow().jobs.deploy.steps.at(-1);
  assert.doesNotMatch(run, /\$\{[^}]*(,,|\^\^)/, 'Use tr, not ${var,,} or ${var^^}, so the step runs under bash 3.2');
});

test('documentation upload refuses missing credentials and unverified production state', () => {
  const upload = deploymentWorkflow().jobs.deploy.steps.at(-1);
  const [shell, shellArgs] = stepShell(upload);
  const sha = '0123456789abcdef0123456789abcdef01234567';
  const token = 'synthetic-test-credential';
  const deployment = {
    environment: 'production',
    latest_stage: { name: 'deploy', status: 'success' },
    deployment_trigger: { metadata: { commit_hash: sha } },
  };
  const success = { success: true, result: { subdomain: pagesSubdomain, canonical_deployment: deployment } };
  const diagnostic = 'Deployment status is unverified; inspect the Cloudflare deployment and rerun this main workflow.';
  /** @type {UploadScenario[]} */
  const scenarios = [
    { name: 'verified', response: success, verified: true },
    { name: 'missing token', response: success, token: '' },
    { name: 'malformed source SHA', response: success, sourceSha: 'main; echo injected' },
    { name: 'empty source SHA', response: success, sourceSha: '' },
    { name: 'short source SHA', response: success, sourceSha: '0123456789abcdef0123456789abcdef0123456' },
    { name: 'long source SHA', response: success, sourceSha: '0123456789abcdef0123456789abcdef012345678' },
    { name: 'non-hex source SHA', response: success, sourceSha: '0123456789abcdef0123456789abcdef0123456g' },
    { name: 'failed upload', response: success, npxStatus: 1 },
    { name: 'failed lookup', response: success, curlStatus: 1, unverified: true },
    { name: 'malformed JSON', response: 'not-json', unverified: true },
    { name: 'API error', response: { success: false, result: { canonical_deployment: deployment }, errors: [{ message: 'provider-body-must-stay-private' }] }, unverified: true },
    { name: 'absent deployment', response: { success: true, result: {} }, unverified: true },
    .../** @type {[string, object][]} */ ([
      ['preview', { environment: 'preview' }],
      ['pending', { latest_stage: { name: 'deploy', status: 'active' } }],
      ['failed deployment', { latest_stage: { name: 'deploy', status: 'failure' } }],
      ['unfinished stage', { latest_stage: { name: 'build', status: 'success' } }],
      ['missing metadata', { deployment_trigger: {} }],
      ['wrong SHA', { deployment_trigger: { metadata: { commit_hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } } }],
    ]).map(([name, override]) => ({
      name, response: { success: true, result: { canonical_deployment: { ...deployment, ...override } } },
      unverified: true,
    })),
  ];

  // Release sites. The artifact folder's _releases/expected.txt lists every release that must have a site and built.txt the
  // ones this run built, one `tag commit alias` line each; DEPLOYED lists the release sites the inventory found.
  // Here v0.13.0 already has its site and v0.12.0 was built by this run.
  const deployedLine = `v0.13.0 ${'1'.repeat(40)} v0-13-0\n`;
  const builtLine = `v0.12.0 ${'3'.repeat(40)} v0-12-0\n`;
  // A release the inventory already lists at the commit this run built is never uploaded again.
  const liveLine = `v1.2.3 ${'5'.repeat(40)} v1-2-3\n`;
  const unpublishedLine = `v9.9.9 ${'7'.repeat(40)} v9-9-9\n`;
  // The catalog step's PUBLISHED lists every release tag the scenario's lists name, unless a scenario sets its own.
  const publishedTags = ({ expected = '', built = '' }) => JSON.stringify([...new Set((expected + built).split('\n')
    .map((line) => line.split(' ')[0]).filter((tag) => /^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9][A-Za-z0-9.-]*)?$/.test(tag)))]);
  // The inventory also lists preview sites that are not releases, such as the privacy probe's.
  const deployedNow = JSON.stringify([
    { branch: 'v0.13.0', commit: '1'.repeat(40) }, { branch: 'privacy-probe', commit: 'b'.repeat(40) },
  ]);
  const releases = { expected: deployedLine + builtLine, built: builtLine, deployed: deployedNow };
  // The project's latest_deployment once v0.12.0 is uploaded, shaped as Cloudflare's project get returns it.
  const releaseDeployment = {
    environment: 'preview',
    aliases: [`https://v0-12-0.${pagesSubdomain}`],
    latest_stage: { name: 'deploy', status: 'success' },
    deployment_trigger: { metadata: { branch: 'v0.12.0', commit_hash: '3'.repeat(40) } },
  };
  const previousProduction = { ...deployment, deployment_trigger: { metadata: { commit_hash: 'a'.repeat(40) } } };
  /** @param {object} [override] */
  const releaseCheck = (override = {}) => ({
    success: true,
    result: { subdomain: pagesSubdomain, latest_deployment: { ...releaseDeployment, ...override }, canonical_deployment: previousProduction },
  });
  scenarios.push(
    .../** @type {[string, object][]} */ ([
      ['DEPLOYED empty', { deployed: '' }],
      ['DEPLOYED not JSON', { deployed: 'not-json' }],
      ['DEPLOYED not a list', { deployed: '{}' }],
      ['DEPLOYED branch with shell characters', { deployed: JSON.stringify([{ branch: 'v0.13.0;touch injected', commit: '1'.repeat(40) }]) }],
      ['DEPLOYED short commit', { deployed: JSON.stringify([{ branch: 'v0.13.0', commit: '1'.repeat(39) }]) }],
      ['built line with shell characters', { built: `v0.12.0;touch ${'3'.repeat(40)} v0-12-0\n` }],
      ['built line short commit', { built: `v0.12.0 ${'3'.repeat(39)} v0-12-0\n` }],
      ['built line alias outside the host', { built: `v0.12.0 ${'3'.repeat(40)} ../v0-12-0\n` }],
      ['expected line with shell characters', { expected: `${deployedLine}v0.12.0 ${'3'.repeat(40)} $(id)\n` }],
      ['expected release neither deployed nor built', { built: '' }],
      ['expected release deployed at another commit', {
        built: '', deployed: JSON.stringify([...JSON.parse(deployedNow), { branch: 'v0.12.0', commit: 'a'.repeat(40) }]),
      }],
    ]).map(/** @returns {UploadScenario} */ ([name, override]) => ({ name, releases: { ...releases, ...override }, responses: [success], release: 'refused' })),
    // The tag and alias are right and the tag is published, so only the line's shape refuses these, and the message
    // names the file that holds the line.
    .../** @type {[string, string, object][]} */ ([
      ['built line with a commit that is not hex', 'built', { built: 'v0.12.0 HEAD v0-12-0\n', expected: deployedLine }],
      ['built line with a fourth field', 'built', { built: `${builtLine.trim()} extra\n`, expected: deployedLine }],
      ['expected line with a commit that is not hex', 'expected', { expected: `${deployedLine}v0.12.0 HEAD v0-12-0\n` }],
      ['expected line with a fourth field', 'expected', { expected: `${deployedLine}${builtLine.trim()} extra\n` }],
    ]).map(/** @returns {UploadScenario} */ ([name, list, override]) => ({
      name, releases: { ...releases, ...override }, published: JSON.stringify(['v0.13.0', 'v0.12.0']),
      diagnostic: new RegExp(`${list}\\.txt`), responses: [success], release: 'refused',
    })),
    {
      name: 'built release already live', responses: [success], release: 'refused',
      diagnostic: [/v1\.2\.3.*already live/i, /delete/i],
      releases: {
        expected: liveLine, built: liveLine, deployed: JSON.stringify([{ branch: 'v1.2.3', commit: '5'.repeat(40) }]),
      },
    },
    // A release address is live whatever commit holds it, and a built line's alias is always its tag's own.
    .../** @type {[string, RegExp | RegExp[], string, string][]} */ ([
      // A rerun cannot clear a wrong deployment holding a release address, so the refusal names the recovery.
      ['built release live at another commit', [/v0\.13\.0.*already live/i, /delete/i],
        `v0.13.0 ${'2'.repeat(40)} v0-13-0\n`, deployedNow],
      ['built release live under another spelling', [/v1\.0\.0-rc-1.*already live/i, /delete/i],
        `v1.0.0-rc-1 ${'6'.repeat(40)} v1-0-0-rc-1\n`, JSON.stringify([{ branch: 'v1.0.0-rc.1', commit: '6'.repeat(40) }])],
      ['built alias that is not its tag\'s', /v0\.12\.0.*alias/i, `v0.12.0 ${'3'.repeat(40)} v0-12-1\n`, deployedNow],
      ['two built releases sharing an alias', /alias/i,
        `v1.0.0-rc.1 ${'4'.repeat(40)} v1-0-0-rc-1\nv1.0.0-rc-1 ${'5'.repeat(40)} v1-0-0-rc-1\n`, '[]'],
    ]).map(/** @returns {UploadScenario} */ ([name, diagnostic, built, deployed]) => ({
      name, diagnostic, releases: { expected: built, built, deployed }, responses: [success], release: 'refused',
    })),
    // Built.txt comes from the build job, so a built tag must also be in the catalog step's published list.
    { name: 'built tag not published', releases: { ...releases, expected: unpublishedLine, built: unpublishedLine },
      published: JSON.stringify(['v0.13.0', 'v0.12.0']), diagnostic: /v9\.9\.9.*not published/i,
      responses: [success], release: 'refused' },
    .../** @type {[string, string][]} */ ([
      ['empty', ''],
      ['not JSON', 'not-json'],
      ['not a list', '{}'],
      ['a tag with shell characters', '["v0.12.0;touch injected"]'],
      ['a repeated tag', '["v0.12.0","v0.12.0"]'],
      ['a non-string tag', '[12]'],
    ]).map(/** @returns {UploadScenario} */ ([name, published]) => ({
      name: `PUBLISHED ${name}`, releases, published, diagnostic: /PUBLISHED/, responses: [success], release: 'refused',
    })),
    // Wrangler bundles a _worker.js from the folder it uploads, so no folder that is uploaded may hold one.
    .../** @type {[string, string][]} */ ([
      ['production site', 'artifact/docs-site/build/_worker.js'],
      ['release site', 'artifact/_releases/v0.12.0/_worker.js/index.js'],
    ]).map(/** @returns {UploadScenario} */ ([name, entry]) => ({
      name: `_worker.js in the ${name}`, diagnostic: /_worker\.js/, releases, files: { [entry]: 'export default {};' },
      responses: [success], release: 'refused',
    })),
    { name: 'built release', releases, responses: [releaseCheck(), success], verified: true, release: 'uploaded' },
    .../** @type {[string, object][]} */ ([
      ['production deployment', { environment: 'production' }],
      ['pending', { latest_stage: { name: 'deploy', status: 'active' } }],
      ['failed deployment', { latest_stage: { name: 'deploy', status: 'failure' } }],
      ['unfinished stage', { latest_stage: { name: 'build', status: 'success' } }],
      ['wrong branch', { deployment_trigger: { metadata: { branch: 'v0.13.0', commit_hash: '3'.repeat(40) } } }],
      ['wrong commit', { deployment_trigger: { metadata: { branch: 'v0.12.0', commit_hash: 'a'.repeat(40) } } }],
      ['alias missing', { aliases: [`https://v0-13-0.${pagesSubdomain}`] }],
      ['no aliases', { aliases: null }],
    ]).map(/** @returns {UploadScenario} */ ([name, override]) => ({
      name: `release ${name}`, releases, responses: [releaseCheck(override), success], release: 'unverified',
    })),
  );
  const productionUpload = [
    '--offline', '--yes', 'wrangler@4.149.0', 'pages', 'deploy', 'artifact/docs-site/build',
    `--project-name=${pagesProject}`, '--branch=main', `--commit-hash=${sha}`,
    `--commit-message=Documentation ${sha}`, '--commit-dirty=false',
  ];
  for (const scenario of scenarios) {
    const directory = mkdtempSync(path.join(tmpdir(), 'fabraik-doc-upload-'));
    try {
      const file = (name) => path.join(directory, name);
      writeFakeTools(directory);
      (scenario.responses ?? [scenario.response]).forEach((response, index) => {
        writeFileSync(file(`response-${index + 1}.json`), typeof response === 'string' ? response : JSON.stringify(response));
      });
      const { expected = '', built = '', deployed = '[]' } = scenario.releases ?? {};
      // The deploy job extracts the artifact into artifact/, so nothing the build job wrote sits beside the script.
      mkdirSync(file('artifact/_releases/v0.12.0'), { recursive: true });
      writeFileSync(file('artifact/_releases/v0.12.0/index.html'), '<p>v0.12.0</p>');
      writeFileSync(file('artifact/_releases/expected.txt'), expected);
      writeFileSync(file('artifact/_releases/built.txt'), built);
      for (const [entry, content] of Object.entries(scenario.files ?? {})) {
        mkdirSync(path.dirname(file(entry)), { recursive: true });
        writeFileSync(file(entry), content);
      }
      writeFileSync(file('upload.sh'), upload.run);
      const result = spawnSync(shell, [...shellArgs, file('upload.sh')], {
        cwd: directory, encoding: 'utf8',
        env: {
          PATH: `${directory}${path.delimiter}${process.env.PATH}`,
          CLOUDFLARE_API_TOKEN: scenario.token ?? token,
          CLOUDFLARE_ACCOUNT_ID: pagesAccount,
          CLOUDFLARE_PAGES_PROJECT: pagesProject,
          SOURCE_SHA: scenario.sourceSha ?? sha,
          DEPLOYED: deployed,
          PUBLISHED: scenario.published ?? publishedTags(scenario.releases ?? {}),
          FAKE_CALLS: directory, FAKE_SHA: sha,
          FAKE_NPX_STATUS: String(scenario.npxStatus ?? 0), FAKE_CURL_STATUS: String(scenario.curlStatus ?? 0),
        },
      });
      assert.ifError(result.error);
      const output = result.stdout + result.stderr;
      if (scenario.verified) assert.equal(result.status, 0, `${scenario.name}: ${output}`);
      else assert.notEqual(result.status, 0, scenario.name);
      assert.ok(!output.includes(token), 'Synthetic credential must not be logged');
      assert.ok(!output.includes('provider-body-must-stay-private'), 'Provider body must not be logged');
      const calls = readFakeCalls(directory);
      const commands = calls.map(([command]) => command);
      if (scenario.token === '') {
        assert.match(output, /CLOUDFLARE_API_TOKEN.*DOCS_SITE_ENVIRONMENT.*rerun/i);
        assert.ok(!commands.includes('npx'), 'Missing credential must prevent upload');
        assert.ok(!commands.includes('curl'), 'Missing credential must prevent lookup');
        continue;
      }
      if (scenario.sourceSha !== undefined) {
        assert.match(output, /SOURCE_SHA/);
        assert.ok(!commands.includes('npx'), 'Malformed source SHA must prevent upload');
        assert.ok(!commands.includes('curl'), 'Malformed source SHA must prevent lookup');
        continue;
      }
      if (scenario.release === 'refused') {
        assert.deepEqual(commands, [], `${scenario.name}: stops before any upload`);
        for (const expectedDiagnostic of [scenario.diagnostic ?? []].flat()) assert.match(output, expectedDiagnostic, scenario.name);
        continue;
      }
      assert.ok(!commands.includes('git'), 'Upload must take the SHA from SOURCE_SHA, not git');
      // Every lookup sends the credential on standard input and checks the project's state.
      calls.filter(([command]) => command === 'curl').forEach(([, ...curlArgs], index) => {
        assert.ok(curlArgs.includes('--fail') && curlArgs.includes('--silent') && curlArgs.includes('--show-error'));
        assert.equal(curlArgs.at(-1), projectAddress);
        assert.deepEqual(curlArgs.slice(curlArgs.indexOf('--header'), curlArgs.indexOf('--header') + 2), ['--header', '@-']);
        assert.ok(!curlArgs.some((argument) => argument.includes(token)), 'Credential must never enter curl argv');
        assert.equal(readFileSync(file(`curl-stdin-${index + 1}`), 'utf8'), `Authorization: Bearer ${token}\n`);
      });
      if (scenario.release) {
        const expectedOrder = scenario.release === 'uploaded' ? ['npx', 'curl', 'npx', 'curl'] : ['npx', 'curl'];
        assert.deepEqual(commands, expectedOrder, `${scenario.name}: the release is uploaded and checked before production`);
        const [, ...releaseUpload] = calls[0];
        assert.deepEqual(releaseUpload.slice(0, 6), ['--offline', '--yes', 'wrangler@4.149.0', 'pages', 'deploy', 'artifact/_releases/v0.12.0']);
        for (const argument of [`--project-name=${pagesProject}`, '--branch=v0.12.0', `--commit-hash=${'3'.repeat(40)}`]) {
          assert.ok(releaseUpload.includes(argument), `${scenario.name}: the release upload passes ${argument}`);
        }
        assert.ok(!releaseUpload.includes('--branch=main'), 'A release never uploads to production');
        if (scenario.release === 'unverified') continue;
      }
      assert.deepEqual(calls.findLast(([command]) => command === 'npx')?.slice(1), productionUpload);
      assert.ok(output.includes(sha), 'Log the SHA that was built');
      if (scenario.npxStatus) {
        assert.ok(!commands.includes('curl'), 'Failed upload must prevent lookup');
        continue;
      }
      if (scenario.unverified) assert.ok(output.includes(diagnostic), `${scenario.name}: requires unverified-state remedy`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test('release inventory refuses missing credentials and unverifiable provider answers', () => {
  const { inventory } = deploymentWorkflow().jobs;
  assert.ok(inventory, 'the workflow has a release inventory job');
  const listing = inventory.steps.find((step) => step.id === 'list');
  const [shell, shellArgs] = stepShell(listing);
  const token = 'synthetic-test-credential';
  // Pages of Cloudflare's deployments list: a deployment carries its environment, latest stage, trigger metadata and
  // aliases, and result_info the page count. Only the newest deployment of a branch holds the branch alias; an older
  // one lists none.
  /**
   * @param {string} branch
   * @param {string} commit
   * @param {{ name: string, status: string }} [latestStage]
   * @param {string[] | null} [aliases]
   */
  const deployment = (branch, commit, latestStage = { name: 'deploy', status: 'success' },
    aliases = [`https://${branch.toLowerCase().replace(/[^a-z0-9]/g, '-')}.${pagesSubdomain}`]) => ({
    environment: 'preview', latest_stage: latestStage, aliases, deployment_trigger: { metadata: { branch, commit_hash: commit } },
  });
  const page = (number, result, totalPages) => ({
    success: true, errors: [], messages: [], result,
    result_info: { count: result.length, page: number, per_page: 25, total_count: 25 * (totalPages - 1) + result.length, total_pages: totalPages },
  });
  const firstPage = [
    deployment('v0.13.0', '1'.repeat(40)),
    deployment('v0.12.1', '2'.repeat(40), { name: 'deploy', status: 'failure' }),
    deployment('v0.11.2', '4'.repeat(40), { name: 'deploy', status: 'active' }),
    deployment('v0.11.1', '6'.repeat(40), { name: 'build', status: 'success' }),
    deployment('feature/x', '7'.repeat(40)),
    deployment('v0.11.0;touch injected', '8'.repeat(40)),
    deployment('v0.10.0', 'abc123'),
  ];
  const lastPage = [deployment('v0.12.0', '3'.repeat(40))];
  const listed = [{ branch: 'v0.13.0', commit: '1'.repeat(40) }, { branch: 'v0.12.0', commit: '3'.repeat(40) }];
  const twoPages = [page(1, firstPage, 2), page(2, lastPage, 2)];
  const withoutPageCount = page(1, firstPage, 1);
  delete withoutPageCount.result_info.total_pages;
  // The same branch deployed twice: only the newer deployment, which holds the alias, is the site the address serves.
  const succeeded = { name: 'deploy', status: 'success' };
  const newest = deployment('v0.14.0', 'b'.repeat(40));
  const supersededListed = [{ branch: 'v0.14.0', commit: 'b'.repeat(40) }];
  const scenarios = [
    { name: 'two pages', responses: twoPages, listed },
    { name: 'superseded deployment without aliases', responses: [page(1, [newest], 2), page(2, [deployment('v0.14.0', 'a'.repeat(40), succeeded, [])], 2)], listed: supersededListed },
    { name: 'superseded deployment with null aliases', responses: [page(1, [newest], 2), page(2, [deployment('v0.14.0', 'a'.repeat(40), succeeded, null)], 2)], listed: supersededListed },
    { name: 'missing token', responses: twoPages, token: '', diagnostic: /CLOUDFLARE_API_TOKEN/ },
    { name: 'missing account', responses: twoPages, account: '', diagnostic: /CLOUDFLARE_ACCOUNT_ID/ },
    { name: 'failed request', responses: twoPages, curlStatus: 22 },
    { name: 'malformed JSON', responses: ['not-json'] },
    { name: 'malformed later page', responses: [twoPages[0], 'not-json'] },
    { name: 'API error', responses: [{ success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: null }] },
    { name: 'page count missing', responses: [withoutPageCount] },
    // Every page is answered, so only the cap of 200 pages can stop the listing.
    { name: 'page count over the cap', responses: Array.from({ length: 201 }, (_, index) => page(index + 1, lastPage, 201)) },
  ];
  for (const scenario of scenarios) {
    const directory = mkdtempSync(path.join(tmpdir(), 'fabraik-doc-inventory-'));
    try {
      const file = (name) => path.join(directory, name);
      writeFakeTools(directory);
      scenario.responses.forEach((response, index) => {
        writeFileSync(file(`response-${index + 1}.json`), typeof response === 'string' ? response : JSON.stringify(response));
      });
      writeFileSync(file('inventory.sh'), listing.run);
      const result = spawnSync(shell, [...shellArgs, file('inventory.sh')], {
        cwd: directory, encoding: 'utf8',
        env: {
          PATH: `${directory}${path.delimiter}${process.env.PATH}`,
          CLOUDFLARE_API_TOKEN: scenario.token ?? token,
          CLOUDFLARE_ACCOUNT_ID: scenario.account ?? pagesAccount,
          CLOUDFLARE_PAGES_PROJECT: pagesProject,
          GITHUB_OUTPUT: file('github-output'),
          FAKE_CALLS: directory, FAKE_CURL_STATUS: String(scenario.curlStatus ?? 0),
        },
      });
      assert.ifError(result.error);
      const output = result.stdout + result.stderr;
      assert.ok(!output.includes(token), `${scenario.name}: the credential is never logged`);
      const calls = readFakeCalls(directory);
      assert.ok(calls.every(([command]) => command === 'curl'), `${scenario.name}: the inventory only lists deployments`);
      calls.forEach(([, ...curlArgs], index) => {
        assert.ok(!curlArgs.some((argument) => argument.includes(token)), `${scenario.name}: the credential never enters curl argv`);
        assert.ok(readFileSync(file(`curl-stdin-${index + 1}`), 'utf8').includes(`Authorization: Bearer ${token}`),
          `${scenario.name}: the credential reaches curl on standard input`);
        const addresses = curlArgs.filter((argument) => argument.startsWith('https://'));
        assert.equal(addresses.length, 1, `${scenario.name}: one address per request`);
        const address = new URL(addresses[0]);
        assert.equal(address.origin + address.pathname, `${projectAddress}/deployments`);
        assert.deepEqual(Object.fromEntries(address.searchParams), { env: 'preview', page: String(index + 1), per_page: '25' });
      });
      const written = existsSync(file('github-output')) ? readFileSync(file('github-output'), 'utf8') : '';
      if (scenario.listed) {
        assert.equal(result.status, 0, `${scenario.name}: ${output}`);
        assert.equal(calls.length, 2, 'the inventory reads every page');
        assert.match(written, /^deployed=\S+\n$/, 'one compact output line');
        assert.deepEqual(JSON.parse(written.slice('deployed='.length)), scenario.listed);
        continue;
      }
      assert.notEqual(result.status, 0, scenario.name);
      assert.ok(!written.includes('deployed='), `${scenario.name}: an unverifiable inventory writes no output`);
      if (scenario.diagnostic) {
        assert.match(output, scenario.diagnostic);
        assert.deepEqual(calls, [], `${scenario.name}: a missing setting prevents the listing`);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test('ANTI-REGRESSION: the credentialed jobs run in the environment DOCS_SITE_ENVIRONMENT names, read the account and project only from variables, and confirm that environment\'s sole Branch main rule in a first step that fails the job', () => {
  const workflow = deploymentWorkflow();
  const { inventory, deploy } = workflow.jobs;
  const environment = '${{ vars.DOCS_SITE_ENVIRONMENT }}';
  assert.equal(occurrences(workflow, 'vars.DOCS_SITE_ENVIRONMENT'), 4,
    'the environment variable is read only by the two credentialed jobs and their environment checks');
  assert.equal(occurrences(workflow, 'vars.CLOUDFLARE_ACCOUNT_ID'), 2, 'only the two token steps read the account');
  assert.equal(occurrences(workflow, 'vars.CLOUDFLARE_PAGES_PROJECT'), 2, 'only the two token steps read the project');
  assert.equal(occurrences(workflow, 'vars.'), 8, 'the workflow reads no other repository variable');
  const tokenSteps = [
    ['inventory', inventory, inventory.steps.find((step) => step.id === 'list'), ['env', 'id', 'name', 'run', 'shell']],
    ['deploy', deploy, deploy.steps.at(-1), ['env', 'name', 'run', 'shell']],
  ];
  for (const [name, job, tokenStep, tokenKeys] of tokenSteps) {
    assert.equal(job.environment, environment, `the ${name} job runs in the environment the variable names`);
    assert.deepEqual(job.permissions, { actions: 'read' }, `the ${name} job's token may read the environment and nothing else`);
    const [check] = job.steps;
    assert.deepEqual(Object.keys(check).sort(), ['env', 'name', 'run', 'shell'],
      `the ${name} job's environment check is never skipped and its failure is never ignored`);
    assert.equal(check.shell, 'bash --noprofile --norc -e -o pipefail {0}');
    assert.deepEqual(check.env, { GH_TOKEN: '${{ github.token }}', DOCS_SITE_ENVIRONMENT: environment },
      `the ${name} job's environment check reads the same environment as its job`);
    assert.ok(!JSON.stringify(check).includes('secrets.'), `the ${name} job's environment check holds no secret`);
    assert.deepEqual(Object.keys(tokenStep).sort(), tokenKeys, `the ${name} job's token step runs no action`);
    assert.equal(tokenStep.env.CLOUDFLARE_ACCOUNT_ID, '${{ vars.CLOUDFLARE_ACCOUNT_ID }}');
    assert.equal(tokenStep.env.CLOUDFLARE_PAGES_PROJECT, '${{ vars.CLOUDFLARE_PAGES_PROJECT }}');
  }
  assert.deepEqual(deploy.steps[0], inventory.steps[0], 'both credentialed jobs run the same environment check');
});

test('ANTI-REGRESSION: publishing stops before the token step unless the named environment admits only the sole Branch main rule', () => {
  const { jobs } = deploymentWorkflow();
  for (const name of ['inventory', 'deploy']) {
    assert.equal(jobs[name].steps.findIndex((step) => step.name === 'Confirm the environment admits only main'), 0,
      `the ${name} job's first step is the environment check`);
  }
  const [check] = jobs.inventory.steps;
  const token = 'synthetic-run-token';
  const accepted = 'widgets-docs-production';
  const mainOnly = { protected_branches: false, custom_branch_policies: true };
  const mainPolicy = { id: 361471, node_id: 'MDE2OkdhdGVCcmFuY2hQb2xpY3kzNjE0NzE=', name: 'main', type: 'branch' };
  // GitHub's "Get an environment" and "List deployment branch policies" answers.
  const answers = (policy, branchPolicies) => ({
    'environment.json': { id: 161088068, name: accepted, deployment_branch_policy: policy },
    'policies.json': { total_count: branchPolicies.length, branch_policies: branchPolicies },
  });
  const nameRefusal = 'Repository variable DOCS_SITE_ENVIRONMENT must name the protected environment that holds '
    + 'CLOUDFLARE_API_TOKEN; set it as docs/DOCS-CREDENTIAL.md says, then rerun this main workflow.';
  const environmentRefusal = `Environment ${accepted} does not admit deployments from the sole Branch main rule; `
    + 'configure it as docs/DOCS-CREDENTIAL.md says, then rerun this main workflow.';
  const scenarios = [
    { name: 'the accepted policy', files: answers(mainOnly, [mainPolicy]) },
    { name: 'an empty name', environment: '', files: answers(mainOnly, [mainPolicy]), refusal: nameRefusal, asks: false },
    { name: 'a name with a slash', environment: 'widgets/production', files: answers(mainOnly, [mainPolicy]),
      refusal: nameRefusal, asks: false },
    { name: 'a missing environment', files: {}, refusal: environmentRefusal },
    { name: 'a null policy', files: answers(null, []), refusal: environmentRefusal },
    { name: 'protected branches', files: answers({ protected_branches: true, custom_branch_policies: false }, []),
      refusal: environmentRefusal },
    { name: 'two policies', files: answers(mainOnly, [mainPolicy, { ...mainPolicy, id: 361472, name: 'release/*' }]),
      refusal: environmentRefusal },
    { name: 'a tag policy', files: answers(mainOnly, [{ ...mainPolicy, type: 'tag' }]), refusal: environmentRefusal },
    { name: 'another name', files: answers(mainOnly, [{ ...mainPolicy, name: 'release' }]), refusal: environmentRefusal },
    { name: 'a policy object, not a list', files: { 'environment.json': answers(mainOnly, [])['environment.json'], 'policies.json': { total_count: 1, branch_policies: { 0: mainPolicy } } }, refusal: environmentRefusal },
  ];
  for (const scenario of scenarios) {
    const { status, output, calls } = runStep(check, {
      GH_TOKEN: token, GITHUB_REPOSITORY: 'acme/widgets', DOCS_SITE_ENVIRONMENT: scenario.environment ?? accepted,
    }, scenario.files);
    assert.ok(!output.includes(token), `${scenario.name}: the run token is never printed`);
    if (!scenario.refusal) {
      assert.equal(status, 0, `${scenario.name}: ${output}`);
      continue;
    }
    assert.equal(status, 1, `${scenario.name} stops the job`);
    assert.ok(output.includes(scenario.refusal), `${scenario.name}: ${output}`);
    if (scenario.asks === false) assert.deepEqual(calls, [], `${scenario.name}: a refused name never reaches the API`);
  }
});

test('documentation upload and inventory refuse a missing or malformed account or project variable before any request', () => {
  const { inventory, deploy } = deploymentWorkflow().jobs;
  const listing = inventory.steps.find((step) => step.id === 'list');
  const upload = deploy.steps.at(-1);
  const token = 'synthetic-test-credential';
  const sha = '0123456789abcdef0123456789abcdef01234567';
  const variables = { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: pagesAccount, CLOUDFLARE_PAGES_PROJECT: pagesProject };
  const releaseLine = `v0.12.0 ${'3'.repeat(40)} v0-12-0\n`;
  const stage = { name: 'deploy', status: 'success' };
  const uploadEnv = { SOURCE_SHA: sha, DEPLOYED: '[]', PUBLISHED: '["v0.12.0"]', FAKE_SHA: sha };
  // One release to upload, then production, each confirmed by Cloudflare's project get.
  const uploadFiles = {
    'artifact/_releases/v0.12.0/index.html': '<p>v0.12.0</p>',
    'artifact/_releases/expected.txt': releaseLine,
    'artifact/_releases/built.txt': releaseLine,
    'response-1.json': {
      success: true,
      result: {
        subdomain: pagesSubdomain,
        latest_deployment: {
          environment: 'preview', aliases: [`https://v0-12-0.${pagesSubdomain}`], latest_stage: stage,
          deployment_trigger: { metadata: { branch: 'v0.12.0', commit_hash: '3'.repeat(40) } },
        },
      },
    },
    'response-2.json': {
      success: true,
      result: {
        subdomain: pagesSubdomain,
        canonical_deployment: { environment: 'production', latest_stage: stage, deployment_trigger: { metadata: { commit_hash: sha } } },
      },
    },
  };
  const inventoryFiles = {
    'response-1.json': {
      success: true, errors: [], messages: [], result: [],
      result_info: { count: 0, page: 1, per_page: 25, total_count: 0, total_pages: 1 },
    },
  };
  const steps = [['inventory', listing, {}, inventoryFiles], ['upload', upload, uploadEnv, uploadFiles]];
  const malformed = /** @type {[string, Record<string, string>, RegExp][]} */ ([
    ['a missing account', { CLOUDFLARE_ACCOUNT_ID: '' }, /CLOUDFLARE_ACCOUNT_ID/],
    ['a short account', { CLOUDFLARE_ACCOUNT_ID: pagesAccount.slice(1) }, /CLOUDFLARE_ACCOUNT_ID/],
    ['a missing project', { CLOUDFLARE_PAGES_PROJECT: '' }, /CLOUDFLARE_PAGES_PROJECT/],
    ['a project with a slash', { CLOUDFLARE_PAGES_PROJECT: 'widgets/docs' }, /CLOUDFLARE_PAGES_PROJECT/],
  ]);
  for (const [stepName, step, env, files] of steps) {
    for (const [name, override, diagnostic] of malformed) {
      const { status, output, calls } = runStep(step, { ...variables, ...env, ...override }, files);
      assert.notEqual(status, 0, `${stepName} with ${name}`);
      assert.match(output, diagnostic, `${stepName} with ${name} names the variable`);
      assert.deepEqual(calls, [], `${stepName} with ${name} makes no request`);
      assert.ok(!output.includes(token), `${stepName} with ${name}: the credential is never logged`);
    }
  }

  const listed = runStep(listing, variables, inventoryFiles);
  assert.equal(listed.status, 0, listed.output);
  assert.deepEqual(listed.calls.map((call) => call.at(-1)),
    [`${projectAddress}/deployments?env=preview&page=1&per_page=25`], 'the inventory lists the named project');

  // The release alias is checked against the subdomain the project get answers, not one built from a fixed host.
  const uploaded = runStep(upload, { ...variables, ...uploadEnv }, uploadFiles);
  assert.equal(uploaded.status, 0, uploaded.output);
  assert.deepEqual(uploaded.calls.map(([command]) => command), ['npx', 'curl', 'npx', 'curl']);
  for (const [command, ...args] of uploaded.calls) {
    if (command === 'npx') assert.ok(args.includes(`--project-name=${pagesProject}`), 'each upload names the project');
    else assert.equal(args.at(-1), projectAddress, 'each check reads the named project in the named account');
  }

  const liveLine = `v1.2.3 ${'5'.repeat(40)} v1-2-3\n`;
  const live = runStep(upload, {
    ...variables, ...uploadEnv, PUBLISHED: '["v1.2.3"]', DEPLOYED: JSON.stringify([{ branch: 'v1.2.3', commit: '5'.repeat(40) }]),
  }, { ...uploadFiles, 'artifact/_releases/expected.txt': liveLine, 'artifact/_releases/built.txt': liveLine });
  assert.notEqual(live.status, 0, live.output);
  assert.ok(live.output.includes('Release v1.2.3 is already live at its alias v1-2-3; if that site is wrong, delete or '
    + 'replace that deployment in the Pages project, then rerun this main workflow.'), live.output);
  assert.doesNotMatch(live.output, /\.md\b/, 'the recovery names no manual');
  assert.deepEqual(live.calls, [], 'a release already live is never uploaded onto');
});

function probeConfiguration(env) {
  let hosts;
  let origin;
  try {
    hosts = JSON.parse(env.FABRAIK_DOC_HOSTS);
    origin = new URL(env.FABRAIK_ACCESS_ORIGIN);
  } catch {
    assert.fail('Privacy configuration requires a hostname JSON array and exact HTTPS Access team origin');
  }
  const production = 'fabraik-docs.pages.dev';
  assert.ok(Array.isArray(hosts) && hosts.length >= 2, 'Privacy configuration requires production and subordinate hosts');
  assert.ok(hosts.every((host) => typeof host === 'string' && (
    host === production || /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+fabraik-docs\.pages\.dev$/.test(host)
  )), 'Privacy configuration contains an invalid or foreign hostname');
  assert.ok(hosts.includes(production) && new Set(hosts).size === hosts.length,
    'Privacy configuration requires production and unique subordinate hosts');
  assert.ok(origin.protocol === 'https:' && !origin.port &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(origin.hostname) &&
    origin.origin === env.FABRAIK_ACCESS_ORIGIN,
  'Privacy configuration requires an exact HTTPS Access team origin');
  return { hosts, accessOrigin: origin.origin };
}

function assertAccessChallenge(response, accessOrigin) {
  assert.equal(response.status, 302, 'Access challenge must return HTTP 302');
  let location;
  try {
    location = new URL(response.headers.get('Location'));
  } catch {
    assert.fail('Access challenge requires an absolute HTTPS login redirect');
  }
  assert.ok(location.protocol === 'https:' && !location.username && !location.password &&
    location.origin === accessOrigin && location.pathname.startsWith('/cdn-cgi/access/login/'),
  'Access challenge must redirect to the observed Access team login');
}

test('privacy probe refuses corrupt configuration and untrusted challenges', () => {
  const env = {
    FABRAIK_DOC_HOSTS: '["fabraik-docs.pages.dev","privacy-probe.fabraik-docs.pages.dev","abc123.fabraik-docs.pages.dev"]',
    FABRAIK_ACCESS_ORIGIN: 'https://fabraik-private.cloudflareaccess.com',
  };
  assert.deepEqual(probeConfiguration(env), {
    hosts: ['fabraik-docs.pages.dev', 'privacy-probe.fabraik-docs.pages.dev', 'abc123.fabraik-docs.pages.dev'],
    accessOrigin: 'https://fabraik-private.cloudflareaccess.com',
  });
  for (const hosts of [
    '', 'not-json', 'null', '{}', '[]', '[null]', '[42]',
    '["fabraik-docs.pages.dev"]', '["abc123.fabraik-docs.pages.dev"]',
    '["fabraik-docs.pages.dev","fabraik-docs.pages.dev","abc123.fabraik-docs.pages.dev"]',
    ...['', 'other.pages.dev', 'fabraik-docs.pages.dev.attacker.example',
      'https://abc123.fabraik-docs.pages.dev', 'abc123.fabraik-docs.pages.dev/path',
      'abc123.fabraik-docs.pages.dev:443', '*.fabraik-docs.pages.dev',
      '-bad.fabraik-docs.pages.dev', 'bad_.fabraik-docs.pages.dev',
      'abc123.fabraik-docs.pages.dev.', 'ABC123.fabraik-docs.pages.dev',
    ].map((host) => JSON.stringify(['fabraik-docs.pages.dev', host])),
  ]) {
    assert.throws(() => probeConfiguration({ ...env, FABRAIK_DOC_HOSTS: hosts }), /configuration/i);
  }
  for (const origin of ['', 'not-url', 'http://fabraik-private.cloudflareaccess.com',
    'https://attacker.example', 'https://fabraik-private.cloudflareaccess.com.attacker.example',
    'https://fabraik-private.cloudflareaccess.com/', 'https://fabraik-private.cloudflareaccess.com/path',
    'https://fabraik-private.cloudflareaccess.com?query=value',
    'https://fabraik-private.cloudflareaccess.com#fragment',
    'https://user:password@fabraik-private.cloudflareaccess.com',
    'https://fabraik-private.cloudflareaccess.com:444',
  ]) {
    assert.throws(() => probeConfiguration({ ...env, FABRAIK_ACCESS_ORIGIN: origin }), /configuration/i);
  }
  assert.throws(() => probeConfiguration({ FABRAIK_DOC_HOSTS: env.FABRAIK_DOC_HOSTS }), /configuration/i);
  assert.throws(() => probeConfiguration({ FABRAIK_ACCESS_ORIGIN: env.FABRAIK_ACCESS_ORIGIN }), /configuration/i);

  const location = 'https://fabraik-private.cloudflareaccess.com/cdn-cgi/access/login/fabraik-docs.pages.dev';
  assert.doesNotThrow(() => assertAccessChallenge(new Response(null, {
    status: 302, headers: { Location: location },
  }), env.FABRAIK_ACCESS_ORIGIN));
  for (const status of [200, 301, 303, 307, 403, 500]) {
    assert.throws(() => assertAccessChallenge(new Response(null, {
      status, headers: { Location: location },
    }), env.FABRAIK_ACCESS_ORIGIN), /challenge/i);
  }
  for (const redirect of [null, '', 'not-url', '/cdn-cgi/access/login/site',
    'https://attacker.example/cdn-cgi/access/login/site',
    'https://fabraik-private.cloudflareaccess.com.attacker.example/cdn-cgi/access/login/site',
    'http://fabraik-private.cloudflareaccess.com/cdn-cgi/access/login/site',
    'https://fabraik-private.cloudflareaccess.com/another/path',
    'https://fabraik-private.cloudflareaccess.com/cdn-cgi/access/login',
    'https://user:password@fabraik-private.cloudflareaccess.com/cdn-cgi/access/login/site',
  ]) {
    assert.throws(() => assertAccessChallenge(new Response(null, {
      status: 302, headers: redirect === null ? {} : { Location: redirect },
    }), env.FABRAIK_ACCESS_ORIGIN), /challenge/i);
  }
});

test('every serving address challenges anonymous and malformed sessions', async (t) => {
  if (process.env.FABRAIK_DOC_HOSTS === undefined && process.env.FABRAIK_ACCESS_ORIGIN === undefined) {
    t.skip('Live privacy evidence requires the independently inventoried hostnames and observed Access team origin');
    return;
  }
  const { hosts, accessOrigin } = probeConfiguration(process.env);
  const paths = new Set();
  const output = fileURLToPath(new URL('../../docs-site/build/', import.meta.url));
  assert.ok(existsSync(output), 'Privacy coverage requires docs-site/build; run npm run docs:build immediately before this probe.');
  for (const entry of readdirSync(output, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const relative = path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    paths.add(`/${relative}`);
    if (relative.endsWith('index.html')) paths.add(`/${relative.slice(0, -'index.html'.length)}`);
  }
  assert.ok(paths.size > 0, 'Privacy coverage requires non-empty docs-site/build; run npm run docs:build successfully before this probe.');
  for (const host of hosts) {
    for (const pathname of paths) {
      for (const malformedSession of [false, true]) {
        const address = `https://${host}${pathname}`;
        let response;
        try {
          response = await fetch(address, {
            redirect: 'manual', signal: AbortSignal.timeout(10_000),
            headers: malformedSession ? { Cookie: 'CF_Authorization=invalid' } : {},
          });
        } catch {
          assert.fail(`Privacy request unavailable for ${address} (${malformedSession ? 'malformed session' : 'anonymous'})`);
        }
        try {
          assertAccessChallenge(response, accessOrigin);
        } catch {
          assert.fail(`No trusted Access challenge for ${address} (${malformedSession ? 'malformed session' : 'anonymous'}); HTTP ${response.status}`);
        } finally {
          await response.body?.cancel();
        }
      }
    }
  }
});
