// ci-gate.test.mjs — the shape of the required `test` check in .github/workflows/tests.yml.
//
// GitHub reports a SKIPPED required job as success, so the gate job must never skip: on a draft
// it runs under the control name `ci-control-no-test`. On ready pull requests and merge groups,
// `always()` keeps a cancelled or failed lane from turning into a skip. This
// is a deterministic guard over the committed bytes (docs/TESTING-STRATEGY.md section 2): each
// assertion goes red if the corresponding line is removed or a draft condition is re-added to the
// gate job.

import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import childProcess, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { assertInstalledSuite, childSuiteOutcomes, childSuiteTimings, runSampleGit, SAMPLES } from '../integration/init-fixture.mjs';
import { gitEnvironment } from '../../src/scripts/lib/factory-sync.mjs';
import { leftOutCause } from '../../src/scripts/lib/runtimes.mjs';
import { STARTER_WORKFLOW } from './init-project-files.mjs';

const WORKFLOW = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../.github/workflows/tests.yml'), 'utf8');

const workflow = load(WORKFLOW);
// Each suite step runs through the run logger, whose strict mode fails the step when the run leaves a temporary entry.
const STRICT_RUN = { RUN_LOG_TEMP: 'strict' };
const HOOK_SUITE_PREFIX = 'node scripts/run-log.mjs hook tests -- node --test ';
const PULL_REQUEST_TYPES = ['opened', 'synchronize', 'reopened', 'ready_for_review'];
const QUALITY_SHARDS = ['quality_shard_1', 'quality_shard_2', 'quality_shard_3'];
const LINUX_INSTALLED_SHARDS = ['installed_linux_shard_1', 'installed_linux_shard_2', 'installed_linux_shard_3'];
// Each runs alone in its Linux shard; docs/TESTING-STRATEGY.md section 6 says when a file joins or leaves.
const SLOW_INSTALLED_FILES = [
  'scripts/integration/init-sample-both-greptile.test.mjs',
  'scripts/integration/release-upgrade-immediate-predecessor.test.mjs',
];
const MACOS_INSTALLED_SHARDS = ['installed_macos_shard_1', 'installed_macos_shard_2'];
const WINDOWS_INSTALLED_SHARDS = ['installed_windows_shard_1', 'installed_windows_shard_2'];
const INSTALLED_SHARDS = [...LINUX_INSTALLED_SHARDS, ...MACOS_INSTALLED_SHARDS, ...WINDOWS_INSTALLED_SHARDS];
const READY_SUITE = "github.event_name == 'merge_group' || (github.event_name == 'pull_request' && github.event.pull_request.draft == false)";
// On `suites=inert` and `suites=notes` every shard is skipped and only docs_check runs; where main moved, docs_check runs beside every shard.
const FULL_SUITE = `(${READY_SUITE}) && needs.reach.outputs.suites != 'inert' && needs.reach.outputs.suites != 'notes'`;
const WINDOWS_SUITE = `(${READY_SUITE}) && needs.reach.outputs.windows != 'false' && needs.reach.outputs.suites != 'inert' && needs.reach.outputs.suites != 'notes'`;
const INERT_SUITE = `(${READY_SUITE}) && (needs.reach.outputs.suites == 'inert' || needs.reach.outputs.suites == 'notes' || needs.reach.outputs.notes_base != '')`;
const PRIVATE_RUNNER_QUALIFICATION = [
  "github.event_name == 'pull_request'",
  "github.repository == 'zaingulel/fabraik'",
  'github.event.repository.private == true',
  'github.event.pull_request.head.repo.full_name == github.repository',
].join(' && ');
const LINUX_RUNNER = `\${{ ${PRIVATE_RUNNER_QUALIFICATION} && vars.LINUX_TEST_RUNNER == 'laptop'`
  + ` && fromJSON('["self-hosted","Linux","X64","fabraik-laptop-linux"]') || fromJSON('["ubuntu-latest"]') }}`;
const CLASSIFIER_BASE_REF = "${{ github.event_name == 'merge_group' && github.event.merge_group.base_ref || github.base_ref }}";
const NATIVE_WINDOWS_RUNNER = '${{ fromJSON(needs.reach.outputs.windows_runner) }}';
const NATIVE_MACOS_RUNNER = '${{ fromJSON(needs.reach.outputs.macos_runner) }}';

test('ANTI-REGRESSION: Fabraik runner launches retain their reviewed boundary', () => {
  const expected = [
    ['.github/ci-runner/fabraik-ci-windows.service', '9aa299a4ae9fdcedd171c8a59c0b09457d323395335ef997e5aa3095a8ad403e'],
    ['.github/ci-runner/fence.rules', '5e3d83e0add365d468485ef4e596c7b86b6ece402ca7486eed70d9d955ce7506'],
    ['.github/ci-runner/fabraik-ci-linux.service', '2133cf0f1e9a26baa3ac028d722c4ec3b004109b23b7b361e6feb845bb99ec50'],
    ['.github/ci-runner/run-linux.sh', '75ab524fda21e8e5b35667a64ff0cdaf6b8cbd6cb36752adbc400739fb0795f8'],
    ['.github/ci-runner/macos/run-macos.sh', '8d94f9044745f3cfdc08beaca3c8a1e6eb9d56ac8e8402d5b2b0e4686d374484'],
    ['.github/ci-runner/macos/com.fabraik.ci-macos.plist', '1e5dce3e34f2c0b5811d8889ba50cc5794ddccfdfa3d0cbf82e07b9499c2f063'],
    ['.github/ci-runner/macos/provision.sh', '08c3c8b97f74cd5d3d50677298b9746aaec8880041b65f7a9b8802bfe58e9151'],
    ['.github/ci-runner/macos/lifecycle.sh', '68fa34655d872dd6453ac8265117672a17c88aceb27d6ae6dced11d50dce40e0'],
  ];
  const actual = expected.map(([path]) => {
    const source = new URL('../../' + path, import.meta.url);
    return [path, existsSync(source) ? createHash('sha256').update(readFileSync(source)).digest('hex') : 'missing'];
  });
  assert.deepEqual(actual, expected);
});

function linuxLauncherFixture(t) {
  assert.match(readFileSync('/proc/sys/kernel/random/uuid', 'utf8').trim(), /^[a-f0-9-]{36}$/);
  const prerequisite = spawnSync('timeout', ['60', '/usr/bin/bash', '-c', ':'], { encoding: 'utf8' });
  assert.equal(prerequisite.error, undefined, 'Linux launcher requires native timeout and Bash');
  assert.equal(prerequisite.status, 0, prerequisite.stderr);
  const dir = mkdtempSync(join(tmpdir(), 'ci-linux-launch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'gh'), `#!/usr/bin/bash
printf '%s\\n' gh >> "$OPERATIONS"
printf '%s\\0' "$@" > "$GH_ARGV"
printf '%s' "$FAKE_GH_OUTPUT"
printf '%s' 'dummy provider detail' >&2
exit "$FAKE_GH_STATUS"
`, { mode: 0o755 });
  writeFileSync(join(dir, 'docker'), `#!/usr/bin/bash
case "$1" in
  image)
    [[ "$2" == inspect ]] || exit 2
    printf '%s\\n' inspect >> "$OPERATIONS"
    printf '%s\\0' "$@" > "$IMAGE_ARGV"
    printf '%s' "$FAKE_IMAGE_OUTPUT"
    printf '%s' 'dummy Docker detail' >&2
    exit "$FAKE_IMAGE_STATUS"
    ;;
  container)
    [[ "$2" == ls ]] || exit 2
    printf '%s\\n' list >> "$OPERATIONS"
    printf '%s\\0' "$@" > "$LIST_ARGV"
    printf '%s' "$FAKE_LIST_OUTPUT"
    printf '%s' 'dummy Docker detail' >&2
    exit "$FAKE_LIST_STATUS"
    ;;
  run)
    printf '%s\\n' run >> "$OPERATIONS"
    printf '%s\\0' "$@" > "$DOCKER_ARGV"
    printf '%s' "$ACTIONS_RUNNER_INPUT_JITCONFIG" > "$DOCKER_JIT"
    ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  const script = fileURLToPath(new URL('../../.github/ci-runner/run-linux.sh', import.meta.url));
  const env = {
    ...process.env, PATH: `${dir}:${process.env.PATH}`,
    GH_ARGV: join(dir, 'gh.argv'), DOCKER_ARGV: join(dir, 'docker.argv'), DOCKER_JIT: join(dir, 'docker.jit'),
    IMAGE_ARGV: join(dir, 'image.argv'), LIST_ARGV: join(dir, 'list.argv'), OPERATIONS: join(dir, 'operations'),
    FAKE_GH_OUTPUT: 'dummy-config', FAKE_GH_STATUS: '0',
    FAKE_IMAGE_OUTPUT: 'sha256:d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540',
    FAKE_IMAGE_STATUS: '0', FAKE_LIST_OUTPUT: '', FAKE_LIST_STATUS: '0',
  };
  return {
    dir,
    /** @param {Record<string, string>} overrides */
    run(overrides) {
      for (const record of ['gh.argv', 'docker.argv', 'docker.jit', 'image.argv', 'list.argv', 'operations']) {
        rmSync(join(dir, record), { force: true });
      }
      return spawnSync('/usr/bin/bash', [script], { env: { ...env, ...overrides }, encoding: 'utf8' });
    },
  };
}

test('Linux local preconditions fail before registration', {
  skip: process.platform !== 'linux' && 'requires Linux /proc/sys/kernel/random/uuid and native timeout',
}, (t) => {
  const { dir, run } = linuxLauncherFixture(t);
  for (const [label, overrides, advisory, operations] of /** @type {[string, Record<string, string>, string, string][]} */ ([
    ['image failure', { FAKE_IMAGE_STATUS: '1' },
      'Linux runner image is unavailable. Check Docker access and restore the reviewed image, then use hosted recovery.', 'inspect\n'],
    ['wrong image', { FAKE_IMAGE_OUTPUT: 'sha256:unreviewed' },
      'Linux runner image is unavailable. Check Docker access and restore the reviewed image, then use hosted recovery.', 'inspect\n'],
    ['listing failure', { FAKE_LIST_STATUS: '1' },
      'Linux runner container state is unavailable. Check Docker access, then use hosted recovery.', 'inspect\nlist\n'],
    ['occupied name', { FAKE_LIST_OUTPUT: 'fabraik-ci-linux' },
      'Linux runner container name is occupied. Investigate fabraik-ci-linux before restarting; use hosted recovery.', 'inspect\nlist\n'],
    ['occupied name mixed', { FAKE_LIST_OUTPUT: 'fabraik-ci-linux-old\nfabraik-ci-linux\nprefix-fabraik-ci-linux' },
      'Linux runner container name is occupied. Investigate fabraik-ci-linux before restarting; use hosted recovery.', 'inspect\nlist\n'],
  ])) {
    const result = run(overrides);
    assert.equal(result.error, undefined, `${label} must execute the launcher`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, `${advisory}\n`, label);
    assert.equal(existsSync(join(dir, 'gh.argv')), false, `${label} must not register`);
    assert.equal(existsSync(join(dir, 'docker.argv')), false, `${label} must not launch`);
    assert.equal(readFileSync(join(dir, 'operations'), 'utf8'), operations, label);
  }
});

test('Linux registration failure starts no container', {
  skip: process.platform !== 'linux' && 'requires Linux /proc/sys/kernel/random/uuid and native timeout',
}, (t) => {
  const { dir, run } = linuxLauncherFixture(t);
  for (const [label, output, status] of [
    ['failure', 'dummy-provider-response', '1'],
    ['empty', '', '0'],
    ['multiline', 'dummy-config\nsecond-line', '0'],
  ]) {
    const result = run({ FAKE_GH_OUTPUT: output, FAKE_GH_STATUS: status });
    assert.equal(result.error, undefined, `${label} must execute the launcher`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, 'Linux runner registration failed. Check host GitHub authentication and repository administration access, then use hosted recovery.\n', label);
    assert.ok(existsSync(join(dir, 'gh.argv')), `${label} must reach registration`);
    assert.equal(existsSync(join(dir, 'docker.argv')), false, `${label} must not launch Docker`);
  }
});

test('Linux launch forwards only the opaque registration', {
  skip: process.platform !== 'linux' && 'requires Linux /proc/sys/kernel/random/uuid and native timeout',
}, (t) => {
  const { dir, run } = linuxLauncherFixture(t);
  const opaque = 'dummy-opaque-$(not-evaluated);literal';
  const result = run({
    FAKE_GH_OUTPUT: opaque, FAKE_LIST_OUTPUT: 'fabraik-ci-linux-old\nprefix-fabraik-ci-linux',
  });
  assert.equal(result.error, undefined, 'the launcher must execute');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  assert.equal(readFileSync(join(dir, 'operations'), 'utf8'), 'inspect\nlist\ngh\nrun\n');
  assert.deepEqual(readFileSync(join(dir, 'image.argv'), 'utf8').split('\0').slice(0, -1), [
    'image', 'inspect', '--format', '{{.Id}}',
    'sha256:d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540',
  ]);
  assert.deepEqual(readFileSync(join(dir, 'list.argv'), 'utf8').split('\0').slice(0, -1), [
    'container', 'ls', '--all', '--filter', 'name=fabraik-ci-linux', '--format', '{{.Names}}',
  ]);
  const ghArgs = readFileSync(join(dir, 'gh.argv'), 'utf8').split('\0').slice(0, -1);
  assert.match(ghArgs[7], /^name=fabraik-laptop-linux-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
  ghArgs[7] = 'name=fabraik-laptop-linux-<uuid>';
  assert.deepEqual(ghArgs, [
    'api', '--method', 'POST', '/repos/zaingulel/fabraik/actions/runners/generate-jitconfig',
    '-H', 'X-GitHub-Api-Version: 2026-03-10', '-f', 'name=fabraik-laptop-linux-<uuid>',
    '-F', 'runner_group_id=1',
    '-f', 'labels[]=self-hosted', '-f', 'labels[]=Linux', '-f', 'labels[]=X64', '-f', 'labels[]=fabraik-laptop-linux',
    '--jq', '.encoded_jit_config | strings | select(length > 0 and (test("[[:space:][:cntrl:]]") | not))',
  ]);
  const dockerArgs = readFileSync(join(dir, 'docker.argv'), 'utf8').split('\0').slice(0, -1);
  assert.deepEqual(dockerArgs, [
    'run', '--rm', '--pull=never', '--init', '--cpus=2', '--name', 'fabraik-ci-linux',
    '--network', 'fabraik-ci', '--user', 'pwuser', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges', '--pids-limit', '8192',
    '--memory', '6g', '--memory-swap', '6g', '--shm-size', '2g',
    '--env', 'ACTIONS_RUNNER_INPUT_JITCONFIG',
    'sha256:d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540',
  ]);
  assert.equal(readFileSync(join(dir, 'docker.jit'), 'utf8'), opaque);
});

const MACOS_ARGUMENTS = 'macOS runner launcher takes no arguments. Start it only through its launch agent.';
const MACOS_SPACE_UNKNOWN = 'macOS runner free space is unknown. Check the Tart folder on the Mac, then use hosted recovery.';
const MACOS_SPACE_LOW = 'macOS runner needs 60 GiB free on the Mac. Free disk space, then use hosted recovery until the runner returns.';
const MACOS_GOLDEN = 'macOS runner golden machine is unavailable. Check Tart and restore the reviewed golden, then use hosted recovery.';
const MACOS_REMOVAL = 'macOS runner job machine could not be removed. Investigate fabraik-ci-macos-job, then use hosted recovery.';
const MACOS_TOKEN = 'macOS runner token is unavailable. Check the GitHub token in the Mac keychain, then use hosted recovery.';
const MACOS_REGISTRATION = 'macOS runner registration failed. Check the GitHub token in the Mac keychain and repository administration access, then use hosted recovery.';
const MACOS_START = 'macOS runner job machine did not start. Check Tart, Softnet and free space, then use hosted recovery.';
const MACOS_SESSION = 'macOS runner session fabraik-mac-macos-0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0 failed. Check the runner registration and the Mac, then use hosted recovery if it repeats.';

function macosLauncherFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-macos-launch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [bin, home, calls] = ['bin', 'home', 'calls'].map((name) => join(dir, name));
  mkdirSync(bin);
  mkdirSync(home);
  // Each fake logs one operation and keeps its argv, and where it reads stdin that too, in its own mktemp record,
  // so the concurrent calls of a pipeline or a background job never share a file.
  const fake = (tool, call, body) => writeFileSync(join(bin, tool), `#!/usr/bin/env bash
printf '%s\\n' "${call.replace('-', ' ')}" >> "$OPERATIONS"
record=$(mktemp "$CALLS/${call}.XXXXXX")
if (( $# )); then printf '%s\\0' "$@" > "$record"; fi
printf '%s' 'dummy ${tool} detail' >&2
${body}
`, { mode: 0o755 });
  fake('df', 'df', `printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/disk3s5 971350180 500000000 %s 50%% /System/Volumes/Data\\n' "$FAKE_DF_AVAILABLE"
exit "$FAKE_DF_STATUS"`);
  fake('security', 'security-$1', `printf '%s\\n' "$FAKE_TOKEN"
exit "$FAKE_SECURITY_STATUS"`);
  fake('uuidgen', 'uuidgen', `printf '%s\\n' "$FAKE_UUID"`);
  // The lifecycle stop repeats print, so the launchctl fake also logs its argv in call order and answers print as loaded
  // for its first FAKE_LAUNCHCTL_LOADED_PRINTS calls; bootout exits FAKE_LAUNCHCTL_BOOTOUT_STATUS where that is set.
  fake('launchctl', 'launchctl', `printf '%s\\n' "$*" >> "$LAUNCHCTL_CALLS"
printf '%s\\n' 'dummy launchctl output'
if [[ $1 == print ]] && (( $(grep -c '^print ' "$LAUNCHCTL_CALLS") <= FAKE_LAUNCHCTL_LOADED_PRINTS )); then exit 0; fi
if [[ $1 == bootout ]]; then exit "\${FAKE_LAUNCHCTL_BOOTOUT_STATUS:-$FAKE_LAUNCHCTL_STATUS}"; fi
exit "$FAKE_LAUNCHCTL_STATUS"`);
  fake('id', 'id', `printf '%s\\n' 501`);
  fake('curl', 'curl', `cat > "$(mktemp "$CALLS/curl-stdin.XXXXXX")"
printf '%s' "$FAKE_CURL_OUTPUT"
exit "$FAKE_CURL_STATUS"`);
  fake('plutil', 'plutil', `cat > "$(mktemp "$CALLS/plutil-stdin.XXXXXX")"
printf '%s\\n' "$FAKE_PLUTIL_OUTPUT"
exit "$FAKE_PLUTIL_STATUS"`);
  // FAKE_STOP_DURING makes that call stop the launcher and then block; a launcher that never cancels it lets the
  // sleep end, which logs the call as unreleased, and the fake stop logs a helper still alive. The ip calls run one at
  // a time, so the ip fake also logs its argv in call order and fails its first FAKE_TART_IP_FAILURES calls, each after
  // a two-second sleep so the launcher's deadline advances between attempts.
  fake('tart', 'tart-$1', `case $1 in
  list) printf '%s\\n' "$FAKE_TART_LIST"; exit "$FAKE_TART_LIST_STATUS" ;;
  exec) cat > "$(mktemp "$CALLS/tart-exec-stdin.XXXXXX")" ;;
esac
printf '%s\\n' 'dummy tart output'
if [[ $1 == stop && -f $FAKE_PIDS/helper.pid ]] && kill -0 "$(cat "$FAKE_PIDS/helper.pid")" 2>/dev/null; then
  printf '%s\\n' 'tart stop helper-alive' >> "$OPERATIONS"
fi
if [[ $1 == "$FAKE_STOP_DURING" ]]; then
  printf '%s' "$$" > "$FAKE_PIDS/helper.pid"
  sleep 30 &
  sleeper=$!
  printf '%s' "$sleeper" > "$FAKE_PIDS/sleep.pid"
  kill -TERM "$(cat "$FAKE_PIDS/launcher.pid")"
  wait "$sleeper"
  printf 'tart %s unreleased\\n' "$1" >> "$OPERATIONS"
fi
case $1 in
  delete) exit "$FAKE_TART_DELETE_STATUS" ;;
  clone) exit "$FAKE_TART_CLONE_STATUS" ;;
  ip) printf '%s\\n' "$*" >> "$TART_IP_CALLS"
    (( $(wc -l < "$TART_IP_CALLS") > FAKE_TART_IP_FAILURES )) || { sleep 2; exit 1; }
    exit "$FAKE_TART_IP_STATUS" ;;
  exec) exit "$FAKE_TART_EXEC_STATUS" ;;
esac`);
  const script = fileURLToPath(new URL('../../.github/ci-runner/macos/run-macos.sh', import.meta.url));
  const env = {
    ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`,
    OPERATIONS: join(dir, 'operations'), CALLS: calls, TART_IP_CALLS: join(dir, 'tart-ip-calls'),
    LAUNCHCTL_CALLS: join(dir, 'launchctl-calls'), FAKE_PIDS: dir,
    FAKE_DF_AVAILABLE: '62914560', FAKE_DF_STATUS: '0',
    FAKE_TART_LIST: 'fabraik-ci-macos-golden', FAKE_TART_LIST_STATUS: '0', FAKE_TART_DELETE_STATUS: '0',
    FAKE_TART_CLONE_STATUS: '0', FAKE_TART_IP_STATUS: '0', FAKE_TART_IP_FAILURES: '0', FAKE_TART_EXEC_STATUS: '0',
    FAKE_STOP_DURING: '',
    FAKE_TOKEN: 'dummy_token_123', FAKE_SECURITY_STATUS: '0', FAKE_UUID: '0F1E2D3C-4B5A-6978-8796-A5B4C3D2E1F0',
    FAKE_CURL_OUTPUT: '{"dummy":1}', FAKE_CURL_STATUS: '0',
    FAKE_PLUTIL_OUTPUT: 'dummy-opaque-$(not-evaluated);literal', FAKE_PLUTIL_STATUS: '0', FAKE_LAUNCHCTL_STATUS: '0',
    FAKE_LAUNCHCTL_LOADED_PRINTS: '0',
  };
  return {
    dir, home, script,
    /**
     * @param {Record<string, string | undefined>} [overrides]
     * @param {string[]} [args]
     */
    run(overrides = {}, args = [script]) {
      rmSync(calls, { recursive: true, force: true });
      mkdirSync(calls);
      for (const file of ['operations', 'tart-ip-calls', 'launchctl-calls', 'launcher.pid', 'helper.pid', 'sleep.pid']) rmSync(join(dir, file), { force: true });
      return spawnSync('bash', args, { env: { ...env, ...overrides }, encoding: 'utf8' });
    },
    operations: () => existsSync(env.OPERATIONS) ? readFileSync(env.OPERATIONS, 'utf8') : '',
    launchctlCalls: () => existsSync(env.LAUNCHCTL_CALLS) ? readFileSync(env.LAUNCHCTL_CALLS, 'utf8').split('\n').slice(0, -1) : [],
    ipCalls: () => existsSync(env.TART_IP_CALLS) ? readFileSync(env.TART_IP_CALLS, 'utf8').split('\n').slice(0, -1) : [],
    // Records by call: argv records parsed, stdin records as read; same-call records sorted, since their order is random.
    calls() {
      const result = {};
      for (const name of readdirSync(calls)) {
        const call = name.slice(0, name.lastIndexOf('.'));
        const text = readFileSync(join(calls, name), 'utf8');
        (result[call] ??= []).push(call.endsWith('-stdin') ? text : text.split('\0').slice(0, -1));
      }
      for (const records of Object.values(result)) records.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return result;
    },
  };
}

const macosSkip = { skip: process.platform === 'win32' && 'the macOS launcher and its fakes are Bash scripts' };

test('macOS launcher refuses before registration when the Mac is not ready', macosSkip, (t) => {
  const { run, operations, calls, script } = macosLauncherFixture(t);
  const listed = 'df\ntart list\n';
  for (const [label, overrides, advisory, log, args] of /** @type {[string, Record<string, string>, string, string, string[]?][]} */ ([
    ['arguments', {}, MACOS_ARGUMENTS, '', [script, 'start']],
    ['df failure', { FAKE_DF_STATUS: '1' }, MACOS_SPACE_UNKNOWN, 'df\n'],
    ['df non-numeric', { FAKE_DF_AVAILABLE: 'unknown' }, MACOS_SPACE_UNKNOWN, 'df\n'],
    ['below floor', { FAKE_DF_AVAILABLE: '62914559' }, MACOS_SPACE_LOW, 'df\n'],
    ['list failure', { FAKE_TART_LIST_STATUS: '1' }, MACOS_GOLDEN, listed],
    ['golden absent', { FAKE_TART_LIST: '' }, MACOS_GOLDEN, listed],
    ['golden prefix only', { FAKE_TART_LIST: 'fabraik-ci-macos-golden-old' }, MACOS_GOLDEN, listed],
    ['leftover delete failure', {
      FAKE_TART_LIST: 'fabraik-ci-macos-golden\nfabraik-ci-macos-job', FAKE_TART_DELETE_STATUS: '1',
    }, MACOS_REMOVAL, `${listed}tart stop\ntart delete\n`],
    ['token failure', { FAKE_SECURITY_STATUS: '1' }, MACOS_TOKEN, `${listed}security find-generic-password\n`],
    ['token with space', { FAKE_TOKEN: 'tok en' }, MACOS_TOKEN, `${listed}security find-generic-password\n`],
    ['token with quote', { FAKE_TOKEN: 'tok"en' }, MACOS_TOKEN, `${listed}security find-generic-password\n`],
  ])) {
    const result = run(overrides, args);
    assert.equal(result.error, undefined, `${label} must execute the launcher`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, `${advisory}\n`, label);
    assert.equal(calls().curl, undefined, `${label} must not register`);
    assert.equal(calls()['tart-clone'], undefined, `${label} must not clone`);
    assert.equal(operations(), log, label);
  }
});

test('macOS registration failure tears down the job machine', macosSkip, (t) => {
  const { run, calls } = macosLauncherFixture(t);
  const job = 'fabraik-ci-macos-job';
  // The name is checked before boot, so a malformed uuid refuses with nothing to tear down.
  const malformed = run({ FAKE_UUID: '0F1E2D3C-4B5A-6978-8796' });
  assert.equal(malformed.error, undefined, 'malformed uuid must execute the launcher');
  assert.equal(malformed.status, 1, 'malformed uuid');
  assert.equal(malformed.stdout, '', 'malformed uuid');
  assert.equal(malformed.stderr, `${MACOS_REGISTRATION}\n`, 'malformed uuid');
  assert.equal(calls().curl, undefined, 'malformed uuid must not register');
  assert.equal(calls()['tart-clone'], undefined, 'malformed uuid must not clone');
  for (const [label, overrides] of /** @type {[string, Record<string, string>][]} */ ([
    ['curl failure', { FAKE_CURL_STATUS: '22' }],
    ['plutil failure', { FAKE_PLUTIL_STATUS: '1' }],
    ['empty registration', { FAKE_PLUTIL_OUTPUT: '' }],
    ['registration with a space', { FAKE_PLUTIL_OUTPUT: 'dummy opaque' }],
    ['registration with a newline', { FAKE_PLUTIL_OUTPUT: 'dummy\nopaque' }],
  ])) {
    const result = run(overrides);
    assert.equal(result.error, undefined, `${label} must execute the launcher`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, `${MACOS_REGISTRATION}\n`, label);
    const records = calls();
    for (const call of ['tart-clone', 'tart-run', 'tart-ip']) assert.equal(records[call]?.length, 1, `${label}: ${call}`);
    assert.equal(records['tart-exec'], undefined, `${label} must not start the session`);
    assert.deepEqual(records['tart-stop'], [['stop', job]], label);
    assert.deepEqual(records['tart-delete'], [['delete', job]], label);
  }
});

test('ANTI-REGRESSION: macOS launch forwards only the opaque registration', macosSkip, (t) => {
  const { run, operations, calls, home } = macosLauncherFixture(t);
  const opaque = 'dummy-opaque-$(not-evaluated);literal';
  const result = run({ FAKE_TART_LIST: 'fabraik-ci-macos-golden-old\nfabraik-ci-macos-golden\nfabraik-ci-macos-job' });
  assert.equal(result.error, undefined, 'the launcher must execute');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  // The machine boots in the background, so its call is placed only against what the launcher orders around it.
  const log = operations().split('\n').slice(0, -1);
  assert.equal(log.filter((line) => line === 'tart run').length, 1);
  assert.ok(log.indexOf('tart clone') < log.indexOf('tart run'), 'the machine boots after its clone');
  assert.ok(log.indexOf('tart run') < log.lastIndexOf('tart delete'), 'the machine boots before its removal');
  const ordered = log.filter((line) => line !== 'tart run');
  assert.deepEqual(ordered.slice(0, 6), ['df', 'tart list', 'tart stop', 'tart delete', 'security find-generic-password', 'uuidgen']);
  assert.deepEqual(ordered.slice(6, 8), ['tart clone', 'tart ip'], 'registration waits for the booted machine');
  assert.deepEqual(ordered.slice(8, 10).sort(), ['curl', 'plutil'], 'registration is one pipeline');
  assert.deepEqual(ordered.slice(10), ['tart exec', 'tart stop', 'tart delete']);
  const job = 'fabraik-ci-macos-job';
  const guest = 'set -eu; IFS= read -r jit; [ -n "$jit" ]; export ACTIONS_RUNNER_INPUT_JITCONFIG="$jit" PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin; exec /Users/ci/actions-runner/bin/Runner.Listener run </dev/null >/dev/null 2>&1';
  const records = calls();
  assert.deepEqual(records, {
    df: [['-kP', `${home}/.tart`]],
    'tart-list': [['list', '--source', 'local', '--quiet']],
    'tart-stop': [['stop', job], ['stop', job]],
    'tart-delete': [['delete', job], ['delete', job]],
    'security-find-generic-password': [['find-generic-password', '-s', 'fabraik-ci-macos', '-a', 'github', '-w']],
    uuidgen: [[]],
    curl: [[
      '--disable', '--fail', '--silent', '--max-time', '60', '--proto', '=https', '--config', '-', '--request', 'POST',
      '--header', 'Accept: application/vnd.github+json', '--header', 'X-GitHub-Api-Version: 2026-03-10',
      '--data', '{"name":"fabraik-mac-macos-0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0","runner_group_id":1,"labels":["self-hosted","macOS","ARM64","fabraik-mac-macos"]}',
      'https://api.github.com/repos/zaingulel/fabraik/actions/runners/generate-jitconfig',
    ]],
    'curl-stdin': ['header = "Authorization: Bearer dummy_token_123"\n'],
    plutil: [['-extract', 'encoded_jit_config', 'raw', '-o', '-', '-']],
    'plutil-stdin': ['{"dummy":1}'],
    'tart-clone': [['clone', 'fabraik-ci-macos-golden', job]],
    'tart-run': [['run', '--no-graphics', '--no-audio', '--no-clipboard', '--net-softnet-block=@host,224.0.0.0/4', job]],
    'tart-ip': [['ip', '--resolver', 'agent', '--wait', '300', job]],
    'tart-exec': [['exec', '-i', job, '/usr/bin/sudo', '-n', '-u', 'ci', '-H', '/bin/bash', '-c', guest]],
    'tart-exec-stdin': [`${opaque}\n`],
  });
  for (const [call, argvs] of Object.entries(records).filter(([call]) => !call.endsWith('-stdin'))) {
    for (const value of argvs.flat()) {
      assert.ok(!value.includes('dummy_token_123') && !value.includes(opaque), `${call} argv must carry no secret`);
    }
  }
});

test('macOS job machine failures tear down', macosSkip, (t) => {
  const { run, operations, calls } = macosLauncherFixture(t);
  // A machine that never boots registers nothing: neither the clone nor the ip failure reaches curl. A boot wait that
  // always fails stops at its 30-attempt cap.
  const cloned = ['df', 'security find-generic-password', 'tart clone', 'tart list', 'uuidgen'];
  const booted = [...cloned, 'tart ip', 'tart run', 'tart delete', 'tart stop'];
  const session = [...booted, 'curl', 'plutil', 'tart exec'];
  for (const [label, overrides, advisory, happened, waits] of /** @type {[string, Record<string, string>, string, string[], number][]} */ ([
    ['clone failure', { FAKE_TART_CLONE_STATUS: '1' }, MACOS_START, cloned, 0],
    ['ip failure', { FAKE_TART_IP_STATUS: '1' }, MACOS_START, booted, 30],
    ['exec failure', { FAKE_TART_EXEC_STATUS: '1' }, MACOS_SESSION, session, 1],
    ['teardown delete failure', { FAKE_TART_DELETE_STATUS: '1' }, MACOS_REMOVAL, session, 1],
  ])) {
    const result = run(overrides);
    assert.equal(result.error, undefined, `${label} must execute the launcher`);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, `${advisory}\n`, label);
    assert.deepEqual([...new Set(operations().split('\n').slice(0, -1))].sort(), happened.sort(), label);
    const records = calls();
    assert.equal(records['tart-ip']?.length ?? 0, waits, `${label}: tart ip`);
    if (label !== 'clone failure') {
      assert.deepEqual(records['tart-stop'], [['stop', 'fabraik-ci-macos-job']], label);
      assert.deepEqual(records['tart-delete'], [['delete', 'fabraik-ci-macos-job']], label);
    }
  }
});

test('macOS boot wait retries Tart\'s early agent timeout', macosSkip, (t) => {
  const { run, operations, ipCalls } = macosLauncherFixture(t);
  const result = run({ FAKE_TART_IP_FAILURES: '1' });
  assert.equal(result.error, undefined, 'the launcher must execute');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  const [first, second, ...more] = ipCalls();
  assert.equal(first, 'ip --resolver agent --wait 300 fabraik-ci-macos-job');
  const left = /^ip --resolver agent --wait ([1-9][0-9]*) fabraik-ci-macos-job$/.exec(second);
  assert.ok(left && Number(left[1]) <= 298, `the retry waits only the seconds left: ${second}`);
  assert.deepEqual(more, []);
  const log = operations().split('\n').slice(0, -1).filter((line) => line !== 'tart run');
  const booted = log.slice(log.indexOf('tart clone'));
  assert.deepEqual(booted.slice(0, 3), ['tart clone', 'tart ip', 'tart ip'], 'registration waits for the answering machine');
  assert.deepEqual(booted.slice(3, 5).sort(), ['curl', 'plutil']);
  assert.deepEqual(booted.slice(5), ['tart exec', 'tart stop', 'tart delete']);
});

test('macOS launcher tears down the job machine when stopped', macosSkip, (t) => {
  for (const blocked of ['ip', 'exec']) {
    const { dir, run, operations, calls, script } = macosLauncherFixture(t);
    const result = run({ FAKE_STOP_DURING: blocked },
      ['-c', 'printf %s "$$" > "$1"; exec bash "$2"', 'bash', join(dir, 'launcher.pid'), script]);
    // The cancelled fake leaves its sleep behind.
    if (existsSync(join(dir, 'sleep.pid'))) {
      const sleeper = readFileSync(join(dir, 'sleep.pid'), 'utf8');
      assert.match(sleeper, /^[1-9][0-9]*$/);
      try {
        process.kill(Number(sleeper), 'SIGKILL');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
      }
    }
    assert.equal(result.error, undefined, `${blocked} must execute the launcher`);
    assert.equal(result.status, 0, `${blocked}: ${result.stderr}`);
    assert.equal(result.stdout, '', blocked);
    assert.equal(result.stderr, '', blocked);
    const log = operations().split('\n').slice(0, -1);
    const stop = log.indexOf('tart stop');
    assert.ok(log.indexOf('tart clone') >= 0 && log.indexOf('tart clone') < log.indexOf(`tart ${blocked}`), blocked);
    assert.ok(log.indexOf(`tart ${blocked}`) < stop && stop < log.indexOf('tart delete'), blocked);
    assert.deepEqual(log.filter((line) => line.endsWith('helper-alive') || line.endsWith('unreleased')), [], blocked);
    const records = calls();
    assert.deepEqual(records['tart-stop'], [['stop', 'fabraik-ci-macos-job']], blocked);
    assert.deepEqual(records['tart-delete'], [['delete', 'fabraik-ci-macos-job']], blocked);
    if (blocked === 'ip') assert.equal(records['tart-exec'], undefined, 'a stop during ip must not start the session');
  }
});

test('ANTI-REGRESSION: the Mac key runs only the lifecycle commands', macosSkip, (t) => {
  const { run, calls, launchctlCalls, home, dir } = macosLauncherFixture(t);
  const lifecycle = fileURLToPath(new URL('../../.github/ci-runner/macos/lifecycle.sh', import.meta.url));
  // The stop waits with sleep, so only these runs get a recording no-op one, ahead of the fakes; the launcher fakes keep the real sleep.
  const sleepBin = join(dir, 'sleep-bin');
  const sleepLog = join(dir, 'sleeps');
  mkdirSync(sleepBin);
  writeFileSync(join(sleepBin, 'sleep'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$SLEEP_LOG"\n', { mode: 0o755 });
  /**
   * @param {string | undefined} value
   * @param {Record<string, string>} [overrides]
   */
  const command = (value, overrides = {}) => {
    rmSync(sleepLog, { force: true });
    return run({
      SSH_ORIGINAL_COMMAND: value, SLEEP_LOG: sleepLog, PATH: `${sleepBin}:${join(dir, 'bin')}:${process.env.PATH}`, ...overrides,
    }, [lifecycle]);
  };
  const sleeps = () => existsSync(sleepLog) ? readFileSync(sleepLog, 'utf8').split('\n').slice(0, -1) : [];
  for (const [launchctlStatus, status] of /** @type {[string, number][]} */ ([['0', 0], ['113', 1]])) {
    const result = command('state', { FAKE_LAUNCHCTL_STATUS: launchctlStatus });
    assert.equal(result.error, undefined, 'state must execute the lifecycle command');
    assert.equal(result.status, status, `state with launchctl status ${launchctlStatus}`);
    assert.equal(result.stdout, '', `state with launchctl status ${launchctlStatus}`);
    assert.deepEqual(calls().launchctl, [['print', 'gui/501/com.fabraik.ci-macos']], `state with launchctl status ${launchctlStatus}`);
  }
  const started = command('start');
  assert.equal(started.error, undefined, 'start must execute the lifecycle command');
  assert.equal(started.status, 0, `start: ${started.stderr}`);
  assert.deepEqual(calls().launchctl, [['bootstrap', 'gui/501', `${home}/Developer/fabraik-ci-macos/com.fabraik.ci-macos.plist`]], 'start');
  const bootout = 'bootout gui/501/com.fabraik.ci-macos';
  const print = 'print gui/501/com.fabraik.ci-macos';
  for (const [label, overrides, status, argvLog, sleepCount] of /** @type {[string, Record<string, string>, number, string[], number][]} */ ([
    ['unloads after two loaded prints', { FAKE_LAUNCHCTL_LOADED_PRINTS: '2', FAKE_LAUNCHCTL_STATUS: '113', FAKE_LAUNCHCTL_BOOTOUT_STATUS: '0' },
      0, [bootout, print, print, print], 2],
    ['never unloads', {}, 1, [bootout, ...Array(131).fill(print)], 130],
    ['bootout fails', { FAKE_LAUNCHCTL_STATUS: '5' }, 5, [bootout], 0],
  ])) {
    const result = command('stop', overrides);
    assert.equal(result.error, undefined, `stop ${label} must execute the lifecycle command`);
    assert.equal(result.status, status, `stop ${label}: ${result.stderr}`);
    assert.deepEqual(launchctlCalls(), argvLog, `stop ${label}`);
    assert.deepEqual(sleeps(), Array(sleepCount).fill('1'), `stop ${label}`);
  }
  // Whether Tart is installed is the host's, so the expected status follows the same path check rather than assuming it.
  const machines = command('machines');
  const tart = '/Applications/tart.app/Contents/MacOS/tart';
  assert.equal(machines.error, undefined, 'machines must execute the lifecycle command');
  assert.notEqual(machines.status, 2, 'machines must not be refused');
  assert.ok(!machines.stderr.includes('fabraik-mac runs only state, start, stop or machines.'), machines.stderr);
  assert.equal(calls().launchctl, undefined, 'machines must not call launchctl');
  if (existsSync(tart)) {
    assert.equal(machines.status, 0, machines.stderr);
  } else {
    assert.equal(machines.status, 127, machines.stderr);
    assert.ok(machines.stderr.includes(tart), machines.stderr);
  }
  for (const [label, value] of /** @type {[string, string | undefined][]} */ ([
    ['unset', undefined], ['empty', ''], ['bash', 'bash'], ['true', 'true'], ['extra word', 'start extra'],
    ['other case', 'STATE'], ['shell syntax', 'state; id'], ['second line', 'state\nid'],
  ])) {
    const result = command(value);
    assert.equal(result.error, undefined, `${label} must execute the lifecycle command`);
    assert.equal(result.status, 2, label);
    assert.equal(result.stdout, '', label);
    assert.equal(result.stderr, 'fabraik-mac runs only state, start, stop or machines.\n', label);
    assert.deepEqual(calls(), {}, `${label} must run nothing`);
  }
});

test('ANTI-REGRESSION: the Windows golden preparation retains its reviewed inputs', () => {
  for (const [path, expected] of [
    ['.github/ci-runner/windows/provision.ps1', '1da2933fba0040187d3a035d30155e5616040bd5cfcbc4b235b14f27934380e3'],
    ['.github/ci-runner/windows/run-job.ps1', 'a82348eb73995623c1b634ff6f7aeb37dbd8b2940f6117ff27fa1644531c48c1'],
    ['.github/ci-runner/windows/install.bat', '7a91414fbf000c3906fc9eab1c2f1fb8e01434b4ec073540cdb29aa2ba53f112'],
    ['.github/ci-runner/windows/.gitattributes', '6e8f93fd2f46dd3dfc57332c5d633da0b2de8a889d21843fb226b76158bb2c7c'],
  ]) {
    const bytes = readFileSync(new URL('../../' + path, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, path);
  }
  const provision = readFileSync(new URL('../../.github/ci-runner/windows/provision.ps1', import.meta.url), 'utf8');
  for (const [literal, path] of [
    [/^\$runJobDigest = '([a-f0-9]{64})'$/m, 'run-job.ps1'],
    [/^\$installDigest = '([a-f0-9]{64})'$/m, 'install.bat'],
  ]) {
    const bytes = readFileSync(new URL('../../.github/ci-runner/windows/' + path, import.meta.url));
    assert.equal(provision.match(literal)?.[1], createHash('sha256').update(bytes).digest('hex'), `${path} provisioning digest`);
  }
});

function job(name) {
  const value = workflow.jobs[name];
  assert.ok(value, `job ${name} must exist`);
  return value;
}

test('pull request triggers retain every suite event without label-driven admission events', () => {
  assert.deepEqual(workflow.on.pull_request, { types: PULL_REQUEST_TYPES });
});

function assertSuiteAdmission() {
  for (const [name, condition] of [
    ['reach', READY_SUITE],
    ...QUALITY_SHARDS.map((name) => [name, FULL_SUITE]),
    ...[...LINUX_INSTALLED_SHARDS, ...MACOS_INSTALLED_SHARDS].map((name) => [name, FULL_SUITE]),
    ...WINDOWS_INSTALLED_SHARDS.map((name) => [name, WINDOWS_SUITE]),
    ['docs_check', INERT_SUITE],
  ]) {
    assert.equal(job(name).if, condition, `${name} must admit merge groups and skip drafts`);
  }
}

test('every suite lane is gated on the pull request not being a draft', () => {
  assertSuiteAdmission();
});

function assertGateAdmission(gate) {
  assert.equal(gate.name, `\${{ (${READY_SUITE}) && 'test' || 'ci-control-no-test' }}`);
  assert.equal(gate.steps.find((step) => step.name === 'Confirm every CI lane passed').if, READY_SUITE);
}

test('the gate job never skips and hides the required check name on drafts', () => {
  const gate = job('test');
  assertGateAdmission(gate);
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['reach', ...QUALITY_SHARDS, ...INSTALLED_SHARDS, 'docs_check']);
  assert.deepEqual(Object.keys(workflow.jobs).filter((name) => name !== 'test').sort(), [...gate.needs].sort(), 'every other job must be one the gate requires');
  // The draft step emits only a notice under the control name.
  assert.equal(gate.steps.find((step) => step.name === 'Record a draft event without exposing the required check').if, 'github.event.pull_request.draft == true');
});

test('the workflow stays least-privilege: read-only token, no job override, no persisted credentials', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  for (const lane of Object.values(workflow.jobs)) assert.equal(lane.permissions, undefined, 'no job may widen the workflow-level token');
  assert.doesNotMatch(WORKFLOW, /secrets\./);
  const checkouts = Object.values(workflow.jobs).flatMap((lane) => lane.steps).filter((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 12, 'reach, docs_check and the ten shard jobs must check out the source');
  for (const checkout of checkouts) assert.equal(checkout.with['persist-credentials'], false, 'every checkout must drop the token from the tree');
});

// new behaviour: the workflow sets `cache-mode: none`, so no job can restore or save an Actions cache.
test('ANTI-REGRESSION: no tests.yml job restores or saves an Actions cache', () => {
  assert.equal(workflow['cache-mode'], 'none', 'the workflow must set cache-mode: none');
  for (const [name, lane] of Object.entries(workflow.jobs)) {
    assert.equal(lane['cache-mode'], undefined, `${name} must not set its own cache-mode`);
    for (const step of lane.steps) {
      const where = `${name}: ${step.name ?? step.uses ?? step.run}`;
      assert.equal(step.with?.cache, undefined, `${where} must not pass a cache input`);
      assert.ok(!step.uses?.startsWith('actions/cache'), `${where} must not use actions/cache`);
    }
  }
});

// new behaviour for docs_check, existing for the suite jobs: a failure fails its job, so the gate sees it;
// continue-on-error would report success instead.
test('ANTI-REGRESSION: no suite job or suite step masks a failure with continue-on-error', () => {
  assert.ok(workflow.jobs.docs_check, 'docs_check must exist and carry no continue-on-error');
  assert.equal(workflow.jobs.docs_check['continue-on-error'], undefined, 'docs_check must not set continue-on-error');
  for (const step of workflow.jobs.docs_check.steps) {
    assert.equal(step['continue-on-error'], undefined, `docs_check step ${step.run ?? step.uses} must not set continue-on-error`);
  }
  const suiteJobs = Object.entries(workflow.jobs).filter(([, lane]) => lane.steps.some(isSuiteStep));
  assert.ok(suiteJobs.length > 0, 'at least one job must run a suite step');
  for (const [name, lane] of suiteJobs) {
    assert.equal(lane['continue-on-error'], undefined, `${name} must not set continue-on-error`);
    for (const step of lane.steps.filter(isSuiteStep)) {
      assert.equal(step['continue-on-error'], undefined, `${name} suite step must not set continue-on-error`);
    }
  }
});

test('the quality job selects Node 26.15.1', () => {
  for (const name of QUALITY_SHARDS) {
    const node = job(name).steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    assert.equal(node.with['node-version'], '26.15.1', name);
  }
});

// new behaviour: every Node.js setup step, in each workflow folder and the starter, is pinned, not only the quality lane's.
test('every setup-node step in the repository, shared and starter workflows selects Node 26.15.1', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  for (const source of ['.github/workflows', 'src/.github/workflows', 'starter']) {
    const files = source === 'starter' ? [[source, STARTER_WORKFLOW]] : readdirSync(join(root, source))
      .map((file) => [`${source}/${file}`, readFileSync(join(root, source, file), 'utf8')]);
    const steps = files.flatMap(([file, text]) => Object.entries(load(text).jobs).flatMap(([name, lane]) => (lane.steps ?? [])
      .filter((step) => step.uses?.startsWith('actions/setup-node@'))
      .map((step) => ({ step, label: `${file} ${name}` }))));
    assert.ok(steps.length > 0, `${source} has no setup-node step`);
    for (const { step, label } of steps) assert.strictEqual(step.with['node-version'], '26.15.1', label);
  }
});

// new behaviour: quality needs reach, so reach is never queued behind quality on the single Linux runner.
test('quality waits for reach, so reach never queues behind it on the Linux runner', () => {
  for (const name of QUALITY_SHARDS) assert.equal(job(name).needs, 'reach', name);
});

test('ANTI-REGRESSION: quality provisions verified jq before the unchanged script suite', () => {
  for (const name of QUALITY_SHARDS) {
    assert.ok(job(name).steps.some((step) => step.run === SCRIPTS_SUITE.run), name);
    const steps = job(name).steps;
    const setup = steps.filter((step) => step.name === 'Install verified jq for local quality');
    assert.equal(setup.length, 1, `${name} must provision verified jq exactly once`);
    assert.deepEqual(setup[0], {
      name: 'Install verified jq for local quality',
      if: "runner.environment == 'self-hosted'",
      shell: 'bash --noprofile --norc -e -o pipefail {0}',
      run: `set -u
jq_dir=$(mktemp -d "$RUNNER_TEMP/fabraik-jq.XXXXXX")
curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 10 --max-time 60 --output "$jq_dir/jq" https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64
printf '%s  %s\\n' 'b1c22172dd303f3be49e935aa56aa48a8b7a46e0bc838b4997d3bb451495870f' "$jq_dir/jq" | sha256sum --check --status
chmod 700 "$jq_dir/jq"
printf '%s\\n' "$jq_dir" >> "$GITHUB_PATH"
`,
    });
    const index = steps.indexOf(setup[0]);
    assert.equal(steps[index - 1].run, 'npm run tree:lint', name);
    assert.deepEqual(steps[index + 1], SCRIPTS_SUITE, name);
  }
  for (const [name, lane] of Object.entries(workflow.jobs)) {
    if (!QUALITY_SHARDS.includes(name)) {
      assert.ok(!lane.steps.some((step) => step.name === 'Install verified jq for local quality'), name);
    }
  }
});

// new behaviour: the site type check follows reach's site output, which compares the base with the merge result.
test('the quality job type checks the site browser code after the script suite exactly when reach says the site is reached', () => {
  assert.equal(job('reach').outputs.site, '${{ steps.classify.outputs.site }}');
  assert.equal(job('reach').steps.find((step) => step.id === 'classify').env.MERGE_SHA, '${{ github.sha }}');
  for (const name of QUALITY_SHARDS) {
    const steps = job(name).steps;
    const index = steps.findIndex((step) => step.run === SCRIPTS_SUITE.run);
    const install = steps.findIndex((step) => step.run === 'npm ci --ignore-scripts --prefix docs-site');
    const lintSite = steps.findIndex((step) => step.run === 'npm run tree:lint:site');
    assert.ok(index >= 0 && install > index, `${name}: the site install must run after the script suite`);
    assert.ok(lintSite > install, `${name}: the site type check must run after the site install`);
    assert.equal(steps[install].if, "env.TEST_SHARD == '1/3' && needs.reach.outputs.site != 'false'", name);
    assert.equal(steps[lintSite].if, "env.TEST_SHARD == '1/3' && needs.reach.outputs.site != 'false'", name);
    const notice = steps.find((step) => step.name === 'Report the skipped site type check');
    assert.ok(notice, `${name}: the skipped site type check must be reported`);
    assert.equal(notice.if, "env.TEST_SHARD == '1/3' && needs.reach.outputs.site == 'false'", name);
    assert.equal(notice.run, 'echo "::notice::Site type check skipped because the merge result changes none of its inputs."');
  }
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['tree:lint:site'], 'tsc -p tsconfig.site.json');
});

// The flags each suite step inserts after `--test-concurrency=2`, before its files; native sharding reads `--test-shard` there.
const REPORTER_FLAGS = '--test-reporter=spec --test-reporter-destination=stdout --test-reporter=./scripts/lib/test-file-timings.mjs --test-reporter-destination=stdout';
const SHARD_FLAGS = `--test-shard=\${{ env.TEST_SHARD }} ${REPORTER_FLAGS}`;
const SCRIPTS_SUITE = { run: `node scripts/run-log.mjs suite scripts -- node --test --test-concurrency=2 ${SHARD_FLAGS} "scripts/lib/*.test.mjs"`, env: STRICT_RUN };
const INSTALLED_SUITE = { run: `node scripts/run-log.mjs suite installed -- node --test --test-concurrency=2 ${SHARD_FLAGS} "scripts/integration/*.test.mjs"`, env: STRICT_RUN };
// Linux reads its file list as data, so no character in a file name is shell syntax.
const LINUX_INSTALLED_SUITE = { run: `read -ra files <<< "$INSTALLED_FILES"\nnode scripts/run-log.mjs suite installed -- node --test --test-concurrency=2 ${REPORTER_FLAGS} "\${files[@]}"\n`, env: STRICT_RUN };

function isSuiteStep(step) {
  return step.run?.includes('node scripts/run-log.mjs suite ');
}

// new behaviour: the quality lane runs as three shard jobs that together cover the unchanged test:scripts selection.
test('quality runs package.json test:scripts in exactly three native shards with per-file durations', () => {
  const shards = Object.keys(workflow.jobs).filter((name) => name.startsWith('quality')).sort();
  assert.deepEqual(shards, QUALITY_SHARDS);
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const command = pkg.scripts['tree:test:scripts'].replace('--test-concurrency=2 ', `--test-concurrency=2 ${SHARD_FLAGS} `);
  assert.notEqual(command, pkg.scripts['tree:test:scripts'], 'tree:test:scripts must set --test-concurrency=2 before its glob');
  for (const [index, name] of shards.entries()) {
    const lane = job(name);
    assert.equal(lane['timeout-minutes'], 15, `${name} needs its 15-minute limit`);
    assert.equal(lane.env?.TEST_SHARD, `${index + 1}/3`, `${name} shard`);
    assert.deepEqual(lane.steps.slice(0, 5), [
      { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', with: { 'fetch-tags': true, 'persist-credentials': false } },
      { uses: 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38', with: { 'node-version': '26.15.1' } },
      { if: "env.TEST_SHARD == '1/3'", run: 'node --test scripts/gates/candidate.test.mjs scripts/gates/pointers.test.mjs' },
      { run: 'node scripts/gates/candidate.mjs here' },
      { run: 'npm ci' },
    ], `${name} tests the composer on shard 1/3 alone, then composes, then installs`);
    const suites = lane.steps.filter(isSuiteStep);
    assert.deepEqual(suites, [{ run: `node scripts/run-log.mjs suite scripts -- ${command}`, env: STRICT_RUN }], `${name} suite step`);
    for (const [label, step] of [
      ['lint', lane.steps.find((each) => each.run === 'npm run tree:lint')],
      ['site-skip notice', lane.steps.find((each) => each.name === 'Report the skipped site type check')],
      ['site install', lane.steps.find((each) => each.run === 'npm ci --ignore-scripts --prefix docs-site')],
      ['lint:site', lane.steps.find((each) => each.run === 'npm run tree:lint:site')],
    ]) {
      assert.ok(step, `${name} must keep its ${label} step`);
      assert.ok(String(step.if ?? '').includes("env.TEST_SHARD == '1/3'"), `${name} ${label} must run on shard 1/3 only`);
      if (label === 'lint') assert.equal(step.if, "env.TEST_SHARD == '1/3'", `${name} lint must run on shard 1/3 only, with no other condition`);
    }
    const jq = lane.steps.find((step) => step.name === 'Install verified jq for local quality');
    assert.ok(jq, `${name} must provision verified jq`);
    assert.doesNotMatch(String(jq.if ?? ''), /TEST_SHARD/, `${name} must provision jq on every shard`);
  }
});

const WINDOWS_FOLLOW_UP_STEPS = ['Run the hook tests', 'Run the static checks', 'Run the static-check tests', 'Run the cap lock tests', 'Run the short-name tests', 'Run the activation rollback test'];

// new behaviour: Node drops a named file that does not exist and sorts the rest, so only this comparison catches a
// renamed, unlisted or repeated file, and a slow file is safe from a late start only when it runs alone.
test('ANTI-REGRESSION: the Linux installed shards run every integration test file exactly once and each slow file alone', () => {
  const lists = Object.entries(workflow.jobs).filter(([name]) => name.startsWith('installed_linux_'))
    .map(([, lane]) => String(lane.env.INSTALLED_FILES).split(' '));
  const files = readdirSync(new URL('../integration/', import.meta.url)).filter((name) => name.endsWith('.test.mjs'))
    .map((name) => `scripts/integration/${name}`);
  // Node reads a named file as a glob pattern and the list splits on spaces, so such a name could be listed yet never run.
  for (const file of files) assert.match(file, /^[\w./-]+$/, `${file} must be renamed to use only letters, digits, dots, hyphens and underscores, or Linux could skip it`);
  assert.deepEqual(lists.flat().sort(), files.sort(), 'the INSTALLED_FILES lists in .github/workflows/tests.yml must name every integration test file exactly once; list a new file in installed_linux_shard_3');
  for (const slow of SLOW_INSTALLED_FILES) {
    assert.deepEqual(lists.find((list) => list.includes(slow)), [slow], `${slow} must be the only file in its Linux shard`);
  }
});

// new behaviour: macOS and Windows split the unchanged test:installed selection natively; Linux names its files.
test('every installed lane runs its share of package.json test:installed with per-file durations', () => {
  const shards = Object.keys(workflow.jobs).filter((name) => name.startsWith('installed_')).sort();
  assert.deepEqual(shards, [
    'installed_linux_shard_1', 'installed_linux_shard_2', 'installed_linux_shard_3',
    'installed_macos_shard_1', 'installed_macos_shard_2',
    'installed_windows_shard_1', 'installed_windows_shard_2',
  ]);
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const command = pkg.scripts['tree:test:installed'].replace('--test-concurrency=2 ', `--test-concurrency=2 ${SHARD_FLAGS} `);
  assert.notEqual(command, pkg.scripts['tree:test:installed'], 'tree:test:installed must set --test-concurrency=2 before its glob');
  for (const name of shards) {
    const lane = job(name);
    assert.equal(lane.strategy, undefined, `${name} must be one job, not a matrix`);
    const linux = name.startsWith('installed_linux_');
    assert.equal(lane.env?.TEST_SHARD, linux ? undefined : name.endsWith('_shard_1') ? '1/2' : '2/2', `${name} shard`);
    assert.ok(lane.steps[1].uses.startsWith('actions/setup-node@'), `${name} sets up Node second`);
    assert.deepEqual(lane.steps[2], { run: 'node scripts/gates/candidate.mjs here' }, `${name} composes right after Node setup`);
    const suites = lane.steps.filter(isSuiteStep);
    assert.deepEqual(suites, [linux ? LINUX_INSTALLED_SUITE : { run: `node scripts/run-log.mjs suite installed -- ${command}`, env: STRICT_RUN }], `${name} suite step`);
    const staticChecks = lane.steps.find((step) => step.name === 'Run the static checks');
    if (linux) {
      assert.equal(staticChecks, undefined, `${name} must not run the static checks`);
    } else if (name.startsWith('installed_macos_')) {
      assert.equal(staticChecks?.if, "${{ !cancelled() && env.TEST_SHARD == '1/2' }}", `${name} static checks`);
    } else {
      for (const stepName of WINDOWS_FOLLOW_UP_STEPS) {
        const step = lane.steps.find((each) => each.name === stepName);
        assert.ok(step, `${name} must keep ${stepName}`);
        assert.ok(String(step.if ?? '').endsWith("&& env.TEST_SHARD == '2/2' }}"), `${name} ${stepName} must run on shard 2/2 only`);
      }
      const shortTemp = lane.steps.find((step) => step.name === 'Route the temporary folder through an 8.3 short name');
      assert.ok(shortTemp, `${name} must route the temporary folder through an 8.3 short name`);
      assert.doesNotMatch(String(shortTemp.if ?? ''), /TEST_SHARD/, `${name} must route the temporary folder on every shard`);
    }
  }
});

// existing behaviour: the root program covered docs-site/src at the job base; the compiler's own file lists prove it still does.
test('every docs site browser file is in a type-checked program', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const listed = new Set();
  for (const config of ['tsconfig.json', 'tsconfig.site.json'].filter((name) => existsSync(join(root, name)))) {
    const run = spawnSync(process.execPath, [tsc, '--listFilesOnly', '--noResolve', '-p', join(root, config)], { encoding: 'utf8' });
    assert.equal(run.status, 0, `tsc --listFilesOnly failed for ${config}: ${run.stderr || run.stdout}`);
    assert.notEqual(run.stdout.trim(), '', `tsc listed no files for ${config}: ${run.stderr}`);
    for (const line of run.stdout.split(/\r?\n/).filter(Boolean)) listed.add(resolve(line));
  }
  const browserFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return browserFiles(path);
    return entry.name.endsWith('.js') ? [resolve(path)] : [];
  });
  const all = browserFiles(join(root, 'docs-site', 'src'));
  assert.ok(all.length > 0, 'docs-site/src holds browser files');
  const missing = all.filter((file) => !listed.has(file));
  assert.deepEqual(missing, [], `browser files outside every type-checked program: ${missing.join(', ')}`);
});

test('ANTI-REGRESSION: quality jq setup rejects failed and corrupt downloads', {
  skip: process.platform !== 'linux' && 'requires native Linux Bash and checksum/executable-bit facilities',
}, () => {
  const prerequisite = spawnSync('/usr/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c',
    'command -v sha256sum mktemp chmod cat >/dev/null'], { encoding: 'utf8' });
  assert.equal(prerequisite.error, undefined, 'requires native Bash and checksum/filesystem commands');
  assert.equal(prerequisite.status, 0, prerequisite.stderr);
  const setup = job('quality_shard_1').steps.find((step) => step.name === 'Install verified jq for local quality');
  assert.ok(setup, 'quality must supply the actual jq setup shell');
  const fixture = '#!/bin/sh\nexit 0\n';
  const digest = 'b1c22172dd303f3be49e935aa56aa48a8b7a46e0bc838b4997d3bb451495870f';
  assert.equal(setup.run.split(digest).length - 1, 1, 'substitute only the approved digest');
  const script = setup.run.replace(digest, createHash('sha256').update(fixture).digest('hex'));
  const shell = setup.shell.split(' ');
  assert.equal(shell.shift(), 'bash');
  assert.equal(shell.pop(), '{0}');
  for (const [label, bytes, status, accepted] of /** @type {[string, string, string, boolean][]} */ ([
    ['verified', fixture, '0', true],
    ['corrupt', 'corrupt download\n', '0', false],
    ['transfer failure', fixture, '22', false],
  ])) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-quality-jq-'));
    try {
      const bin = join(dir, 'bin');
      const runnerTemp = join(dir, 'runner temp');
      mkdirSync(bin);
      mkdirSync(runnerTemp);
      const argv = join(dir, 'curl.argv');
      const download = join(dir, 'download');
      const githubPath = join(dir, 'github-path');
      writeFileSync(download, bytes);
      writeFileSync(githubPath, '');
      writeFileSync(join(bin, 'curl'), `#!/usr/bin/bash
printf '%s\\0' "$@" > "$FAKE_CURL_ARGV"
cat "$FAKE_DOWNLOAD_BYTES" > "\${15}"
exit "$FAKE_CURL_STATUS"
`, { mode: 0o755 });
      const result = spawnSync('/usr/bin/bash', [...shell, '-c', script], {
        env: {
          ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: runnerTemp, GITHUB_PATH: githubPath,
          FAKE_CURL_ARGV: argv, FAKE_DOWNLOAD_BYTES: download, FAKE_CURL_STATUS: status,
        },
        encoding: 'utf8',
      });
      assert.equal(result.error, undefined, `${label} must execute Bash`);
      if (accepted) assert.equal(result.status, 0, `${label}: ${result.stderr}`);
      else assert.notEqual(result.status, 0, `${label} must refuse setup`);
      const entries = readdirSync(runnerTemp);
      assert.equal(entries.length, 1, label);
      assert.match(entries[0], /^fabraik-jq\.[a-zA-Z0-9]{6}$/, label);
      const jqDir = join(runnerTemp, entries[0]);
      const jq = join(jqDir, 'jq');
      assert.deepEqual(readdirSync(jqDir), ['jq'], label);
      assert.deepEqual(readFileSync(argv, 'utf8').split('\0').slice(0, -1), [
        '--disable', '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
        '--proto-redir', '=https', '--connect-timeout', '10', '--max-time', '60', '--output', jq,
        'https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64',
      ], label);
      assert.equal(readFileSync(jq, 'utf8'), bytes, label);
      assert.equal(statSync(jq).mode & 0o111, accepted ? 0o100 : 0, label);
      assert.equal(readFileSync(githubPath, 'utf8'), accepted ? `${jqDir}\n` : '', label);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('the reach classifier reads unquoted paths, so a non-ASCII file name cannot dodge a lane', () => {
  assert.match(job('reach').steps.find((step) => step.id === 'classify').run, /git -c core\.quotePath=false diff --no-renames --name-only/);
});

function assertLinuxRunnerBindings() {
  assert.deepEqual(
    [
      job('reach')['runs-on'],
      ...QUALITY_SHARDS.map((name) => job(name)['runs-on']),
      ...LINUX_INSTALLED_SHARDS.map((name) => job(name)['runs-on']),
      job('docs_check')['runs-on'],
      job('test')['runs-on'],
    ],
    Array(9).fill(LINUX_RUNNER),
    'Linux jobs must use the private routing qualification and hosted fallback',
  );
}

test('ANTI-REGRESSION: Linux routing preserves the required gate', () => {
  assertLinuxRunnerBindings();
});

function assertQualifiedRunnerBinding(env, variable) {
  assert.deepEqual(env, {
    [variable]: `\${{ ${PRIVATE_RUNNER_QUALIFICATION} && vars.${variable} || '' }}`,
  }, `${variable} must be passed only for qualifying private pull requests`);
}

test('Linux routing rejects invalid selections', () => {
  const reach = job('reach');
  const validators = reach.steps.filter((step) => step.id === 'linux_runner');
  const script = validators.map((step) => step.run).join('\n');
  for (const [selection, accepted] of /** @type {[string | undefined, boolean][]} */ ([
    ['invalid', false],
    [undefined, true],
    ['', true],
    ['hosted', true],
    ['laptop', true],
    ['HoStEd', true],
    ['LaPtOp', true],
    [' laptop', false],
    ['laptop ', false],
    [' \t\n', false],
    ['["ubuntu-latest"]', false],
    ['hosted\nlinux_runner=["self-hosted"]', false],
  ])) {
    const env = { ...process.env };
    delete env.LINUX_TEST_RUNNER;
    if (selection !== undefined) env.LINUX_TEST_RUNNER = selection;
    const result = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' });
    const label = JSON.stringify(selection) ?? 'unset';
    assert.equal(result.error, undefined, `${label} must execute the validation shell`);
    assert.equal(result.status, accepted ? 0 : 1, label);
    assert.equal(result.stdout, '', `${label} must publish no output`);
    assert.equal(result.stderr, accepted ? '' : '::error::LINUX_TEST_RUNNER must be unset, hosted, or laptop.\n', label);
  }
  assert.equal(validators.length, 1, 'reach must have exactly one Linux validator');
  const [validator] = validators;
  assert.equal(validator.if, undefined, 'the validator must run on every reached selection');
  assert.equal(validator['continue-on-error'], undefined, 'invalid selections must fail reach');
  const validationIndex = reach.steps.indexOf(validator);
  assert.ok(validationIndex < reach.steps.findIndex((step) => step.uses?.startsWith('actions/checkout@')));
  assert.ok(validationIndex < reach.steps.findIndex((step) => step.id === 'classify'));
  assert.equal(reach.outputs.linux_runner, undefined, 'Linux selection must publish no output state');
  assertQualifiedRunnerBinding(validator.env, 'LINUX_TEST_RUNNER');
});

function runNativeRoute(route, env, output) {
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-c', route.run], {
    env: { ...env, GITHUB_OUTPUT: output },
    encoding: 'utf8',
  });
  return { ...result, written: readFileSync(output, 'utf8') };
}

function assertNativeRoute(t, { id, variable, hosted, local, labels, invalid }) {
  const reach = job('reach');
  assert.equal(reach.outputs[id], `\${{ steps.${id}.outputs.${id} }}`);
  const route = reach.steps.find((step) => step.id === id);
  assert.ok(route, `reach must validate the ${variable} selection`);
  const dir = mkdtempSync(join(tmpdir(), `ci-${id}-routing-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'output');
  for (const [selection, expected] of [
    [undefined, [hosted]],
    ['', [hosted]],
    ['hosted', [hosted]],
    [local, labels],
    ...invalid.map((value) => [value, undefined]),
  ]) {
    const env = { ...process.env };
    delete env[variable];
    if (selection !== undefined) env[variable] = selection;
    const result = runNativeRoute(route, env, output);
    const label = JSON.stringify(selection) ?? 'unset';
    if (expected) {
      assert.equal(result.status, 0, `${label}: ${result.stderr}`);
      assert.equal(result.written, `${id}=${JSON.stringify(expected)}\n`, label);
      assert.equal(result.stderr, '', label);
    } else {
      assert.notEqual(result.status, 0, `${label} must fail`);
      assert.equal(result.written, '', `${label} must publish no runner`);
      assert.equal(result.stderr, `::error::${variable} must be unset, hosted, or ${local}.\n`, label);
    }
  }
  assertQualifiedRunnerBinding(route.env, variable);
}

test('Windows routing cannot omit a required native check', (t) => {
  assertNativeRoute(t, {
    id: 'windows_runner',
    variable: 'WINDOWS_TEST_RUNNER',
    hosted: 'windows-latest',
    local: 'laptop',
    labels: ['self-hosted', 'Windows', 'X64', 'fabraik-laptop-windows'],
    invalid: ['invalid', '["windows-latest"]', ' laptop', 'laptop ', ' \t\n', 'hosted\nwindows_runner=["self-hosted"]'],
  });
});

test('ANTI-REGRESSION: macOS routing cannot omit a required native check', (t) => {
  assertNativeRoute(t, {
    id: 'macos_runner',
    variable: 'MACOS_TEST_RUNNER',
    hosted: 'macos-latest',
    local: 'mac',
    labels: ['self-hosted', 'macOS', 'ARM64', 'fabraik-mac-macos'],
    invalid: ['invalid', '["macos-latest"]', ' mac', 'mac ', ' \t\n', 'hosted\nmacos_runner=["self-hosted"]', 'Mac', 'MAC', 'laptop'],
  });
});

test('ANTI-REGRESSION: merge-group jobs run the required gate independently on hosted runners', (t) => {
  assert.deepEqual(workflow.on, {
    pull_request: { types: PULL_REQUEST_TYPES },
    merge_group: { types: ['checks_requested'], branches: ['main'] },
  });
  assert.deepEqual(workflow.concurrency, {
    group: "${{ github.workflow }}-${{ github.event_name == 'merge_group' && format('merge-group-{0}', github.sha) || format('pr-{0}', github.event.pull_request.number) }}",
    'cancel-in-progress': true,
  });
  assertSuiteAdmission();
  assertGateAdmission(job('test'));
  assert.equal(job('test').if, '${{ always() }}');
  assertLinuxRunnerBindings();
  const reach = job('reach');
  assertQualifiedRunnerBinding(reach.steps.find((step) => step.id === 'linux_runner').env, 'LINUX_TEST_RUNNER');
  for (const name of WINDOWS_INSTALLED_SHARDS) assert.equal(job(name)['runs-on'], NATIVE_WINDOWS_RUNNER, name);
  for (const name of MACOS_INSTALLED_SHARDS) assert.equal(job(name)['runs-on'], NATIVE_MACOS_RUNNER, name);
  const dir = mkdtempSync(join(tmpdir(), 'ci-group-routing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [id, variable, hosted] of [
    ['windows_runner', 'WINDOWS_TEST_RUNNER', 'windows-latest'],
    ['macos_runner', 'MACOS_TEST_RUNNER', 'macos-latest'],
  ]) {
    const selector = reach.steps.find((step) => step.id === id);
    assertQualifiedRunnerBinding(selector.env, variable);
    assert.equal(reach.outputs[id], `\${{ steps.${id}.outputs.${id} }}`);
    // The event qualification supplies an empty selection for merge groups, even with private variables set.
    const result = runNativeRoute(selector, { ...process.env, [variable]: '' }, join(dir, 'output'));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.written, `${id}=${JSON.stringify([hosted])}\n`);
  }
});

// The confirmation step is the required check's verdict, so it is executed with each lane state
// rather than pattern-matched: a source pattern stays green when a refusal is neutralised.
// It returns the exit status and stdout, which the Windows skip notice is read from.
/** @param {Record<string, string | undefined>} env an undefined value leaves that variable unset */
function confirmLanes(env) {
  const script = job('test').steps.find((step) => step.name === 'Confirm every CI lane passed').run;
  const { status, stdout } = spawnSync('bash', ['-c', script], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { status, stdout };
}

test('ANTI-REGRESSION: the gate admits a skipped Windows job only when reach says Windows was not reached', () => {
  const pullRequest = { EVENT: 'pull_request' };
  const reached = confirmLanes(gateRow(pullRequest));
  assert.equal(reached.status, 0, 'the gate must admit a reached Windows job that succeeded');
  assert.doesNotMatch(reached.stdout, /::notice::/);
  const windowsPair = (result) => ({ INSTALLED_WINDOWS_SHARD_1: result, INSTALLED_WINDOWS_SHARD_2: result });
  const skipped = confirmLanes(gateRow({ ...pullRequest, ...windowsPair('skipped'), WINDOWS_REACHED: 'false' }));
  assert.equal(skipped.status, 0, 'the gate must admit a skipped Windows pair that was not reached');
  assert.ok(
    skipped.stdout.split('\n').includes('::notice::Windows checks skipped: every changed path is on the list that cannot affect hooks, installing or Windows.'),
    `a skip must say so: ${skipped.stdout}`,
  );
  for (const [result, windowsReached] of [
    ['skipped', 'true'],
    ['failure', 'true'],
    ['cancelled', 'true'],
    ['', 'true'],
    ['success', 'false'],
    ['failure', 'false'],
    ['skipped', ''],
    ['skipped', 'other'],
  ]) {
    const refused = confirmLanes(gateRow({ ...pullRequest, ...windowsPair(result), WINDOWS_REACHED: windowsReached }));
    assert.notEqual(refused.status, 0, `the gate must refuse both Windows shards=${JSON.stringify(result)} with reached=${JSON.stringify(windowsReached)}`);
    assert.doesNotMatch(refused.stdout, /::notice::/);
  }
  const mergeGroup = confirmLanes(gateRow({ EVENT: 'merge_group', ...windowsPair('skipped'), WINDOWS_REACHED: 'false' }));
  assert.notEqual(mergeGroup.status, 0, 'the gate must refuse a skipped Windows pair on a merge group');
  assert.doesNotMatch(mergeGroup.stdout, /::notice::/);
  for (const lane of GATE_LANES.filter((name) => !name.startsWith('INSTALLED_WINDOWS_'))) {
    for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
      const row = gateRow({ ...pullRequest, [lane]: result, ...windowsPair('skipped'), WINDOWS_REACHED: 'false' });
      assert.notEqual(confirmLanes(row).status, 0, `the gate must refuse ${lane}=${result ?? 'missing'} with a skipped Windows pair`);
    }
  }
});

// Each lane variable the gate reads, one per shard job; a row starts with every lane succeeded and Windows reached.
const SHARD_LANES = [
  'QUALITY_SHARD_1', 'QUALITY_SHARD_2', 'QUALITY_SHARD_3',
  'INSTALLED_LINUX_SHARD_1', 'INSTALLED_LINUX_SHARD_2', 'INSTALLED_LINUX_SHARD_3',
  'INSTALLED_MACOS_SHARD_1', 'INSTALLED_MACOS_SHARD_2',
  'INSTALLED_WINDOWS_SHARD_1', 'INSTALLED_WINDOWS_SHARD_2',
];
const GATE_LANES = ['REACH', ...SHARD_LANES];

/** @param {Record<string, string | undefined>} overrides */
function gateRow(overrides = {}) {
  return { ...Object.fromEntries(GATE_LANES.map((lane) => [lane, 'success'])), WINDOWS_REACHED: 'true', ...overrides };
}

// new behaviour: the gate reads each shard job's own result, so one failed shard fails the required check.
test('ANTI-REGRESSION: the required test check passes only when every shard of every lane succeeded', () => {
  // Every row runs under both events; the second element lists the events that admit it.
  const events = ['pull_request', 'merge_group'];
  /** @type {[Record<string, string | undefined>, string[], string][]} */
  const table = [[gateRow(), events, 'every shard succeeded with Windows reached']];
  for (const shard of GATE_LANES) {
    for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
      table.push([gateRow({ [shard]: result }), [], `${shard}=${result ?? 'unset'}`]);
    }
  }
  /** @param {string | undefined} first @param {string | undefined} second @param {string} reached @param {string[]} admitted */
  const windowsRow = (first, second, reached, admitted) => table.push([
    gateRow({ INSTALLED_WINDOWS_SHARD_1: first, INSTALLED_WINDOWS_SHARD_2: second, WINDOWS_REACHED: reached }),
    admitted,
    `Windows shards ${first ?? 'unset'}+${second ?? 'unset'} with reached=${JSON.stringify(reached)}`,
  ]);
  // A merge group always runs Windows, so only a pull request may skip both Windows shards.
  windowsRow('skipped', 'skipped', 'false', ['pull_request']);
  for (const reached of ['false', '', 'other']) windowsRow('success', 'success', reached, []);
  for (const reached of ['true', '']) windowsRow('skipped', 'skipped', reached, []);
  for (const [first, second] of [['success', 'skipped'], ['cancelled', 'success'], ['skipped', undefined]]) {
    for (const reached of ['true', 'false']) windowsRow(first, second, reached, []);
  }
  for (const [row, admittedUnder, label] of table) {
    for (const event of events) {
      const admitted = admittedUnder.includes(event);
      assert.equal(confirmLanes({ ...row, EVENT: event }).status === 0, admitted, `the gate must ${admitted ? 'admit' : 'refuse'} ${label} on ${event}`);
    }
  }
  const confirmation = job('test').steps.find((step) => step.name === 'Confirm every CI lane passed');
  assert.deepEqual(confirmation.env, {
    REACH: '${{ needs.reach.result }}',
    QUALITY_SHARD_1: '${{ needs.quality_shard_1.result }}',
    QUALITY_SHARD_2: '${{ needs.quality_shard_2.result }}',
    QUALITY_SHARD_3: '${{ needs.quality_shard_3.result }}',
    INSTALLED_LINUX_SHARD_1: '${{ needs.installed_linux_shard_1.result }}',
    INSTALLED_LINUX_SHARD_2: '${{ needs.installed_linux_shard_2.result }}',
    INSTALLED_LINUX_SHARD_3: '${{ needs.installed_linux_shard_3.result }}',
    INSTALLED_MACOS_SHARD_1: '${{ needs.installed_macos_shard_1.result }}',
    INSTALLED_MACOS_SHARD_2: '${{ needs.installed_macos_shard_2.result }}',
    INSTALLED_WINDOWS_SHARD_1: '${{ needs.installed_windows_shard_1.result }}',
    INSTALLED_WINDOWS_SHARD_2: '${{ needs.installed_windows_shard_2.result }}',
    WINDOWS_REACHED: '${{ needs.reach.outputs.windows }}',
    EVENT: '${{ github.event_name }}',
    SUITES: '${{ needs.reach.outputs.suites }}',
    NOTES_BASE: '${{ needs.reach.outputs.notes_base }}',
    DOCS_CHECK: '${{ needs.docs_check.result }}',
  });
});

const INERT_NOTICE = '::notice::Inert document change: the lane engine on main judged it inert, so only the documentation check ran.';
const TRIAL_STEP = 'Trial-build each release note the change adds or edits';

/** @param {Record<string, string | undefined>} overrides */
function inertRow(overrides = {}) {
  return { REACH: 'success', SUITES: 'inert', DOCS_CHECK: 'success', ...Object.fromEntries(SHARD_LANES.map((lane) => [lane, 'skipped'])), ...overrides };
}

// new behaviour: on suites=inert the gate's terminal branch alone decides, so a skipped shard passes only beside a
// successful docs_check and a refusal there never falls through to the full rule.
test('ANTI-REGRESSION: the required test check passes the inert fast path only when docs_check succeeded and every shard was skipped', () => {
  for (const event of ['pull_request', 'merge_group']) {
    const admitted = confirmLanes({ ...inertRow(), EVENT: event });
    assert.equal(admitted.status, 0, `the gate must admit the inert fast path on ${event}: ${admitted.stdout}`);
    assert.ok(admitted.stdout.split('\n').includes(INERT_NOTICE), `the inert pass must say so on ${event}: ${admitted.stdout}`);
  }
  /** @type {[string, Record<string, string | undefined>][]} */
  const refusals = [
    ['DOCS_CHECK=failure', inertRow({ DOCS_CHECK: 'failure' })],
    ...SHARD_LANES.map((lane) => /** @type {[string, Record<string, string | undefined>]} */ ([`${lane}=success`, inertRow({ [lane]: 'success' })])),
    // A shard that ran and failed is refused too, so the condition cannot loosen from "skipped" to "not success".
    ['QUALITY_SHARD_3=failure', inertRow({ QUALITY_SHARD_3: 'failure' })],
    ['SUITES unset', inertRow({ SUITES: undefined })],
    ['REACH=failure', inertRow({ REACH: 'failure' })],
    // Every shard succeeded with Windows reached, which the full rule alone would admit.
    ['DOCS_CHECK=failure with every shard succeeded', inertRow({
      DOCS_CHECK: 'failure', ...Object.fromEntries(SHARD_LANES.map((lane) => [lane, 'success'])), WINDOWS_REACHED: 'true',
    })],
  ];
  for (const [label, row] of refusals) {
    const refused = confirmLanes({ ...row, EVENT: 'pull_request' });
    assert.notEqual(refused.status, 0, `the gate must refuse ${label} on the inert fast path`);
    assert.ok(!refused.stdout.split('\n').includes(INERT_NOTICE), `${label} must not report an inert pass: ${refused.stdout}`);
  }
  const docsCheck = job('docs_check');
  assert.equal(docsCheck.needs, 'reach');
  // The trial step's script is executed by the docs_check trial test, so only its type is pinned here.
  assert.deepEqual(docsCheck.steps.map((step) => (step.name === TRIAL_STEP ? { ...step, run: typeof step.run } : step)), [
    { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', with: { 'fetch-depth': 0, 'persist-credentials': false } },
    { uses: 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38', with: { 'node-version': '26.15.1' } },
    { run: 'node scripts/gates/candidate.mjs here' },
    { run: 'npm ci --omit=dev --ignore-scripts --no-audit --no-fund' },
    { run: 'npm run tree:lint:docs' },
    { name: TRIAL_STEP, if: "needs.reach.outputs.suites == 'notes' || needs.reach.outputs.notes_base != ''", env: { NOTES_BASE: '${{ needs.reach.outputs.notes_base }}' }, run: 'string' },
  ]);
});

const NOTES_NOTICE = '::notice::Markdown release notes: the lane engine on main judged them so, so only the documentation check and the trial build ran.';

/** @param {Record<string, string | undefined>} overrides */
function notesRow(overrides = {}) {
  return inertRow({ SUITES: 'notes', ...overrides });
}

// new behaviour: on suites=notes the gate's terminal branch alone decides, as on suites=inert, so a skipped shard passes only
// beside a successful docs_check, which trial-builds the notes, and a refusal there never falls through to the full rule.
test('ANTI-REGRESSION: the required test check passes the notes route only when docs_check succeeded and every shard was skipped', () => {
  for (const event of ['pull_request', 'merge_group']) {
    const admitted = confirmLanes({ ...notesRow(), EVENT: event });
    assert.equal(admitted.status, 0, `the gate must admit the notes route on ${event}: ${admitted.stdout}`);
    const lines = admitted.stdout.split('\n');
    assert.ok(lines.includes(NOTES_NOTICE), `the notes pass must say so on ${event}: ${admitted.stdout}`);
    assert.ok(!lines.includes(INERT_NOTICE), `the notes pass must not report an inert pass on ${event}: ${admitted.stdout}`);
  }
  /** @type {[string, Record<string, string | undefined>][]} */
  const refusals = [
    ['DOCS_CHECK=failure', notesRow({ DOCS_CHECK: 'failure' })],
    ['DOCS_CHECK=skipped', notesRow({ DOCS_CHECK: 'skipped' })],
    ...SHARD_LANES.map((lane) => /** @type {[string, Record<string, string | undefined>]} */ ([`${lane}=success`, notesRow({ [lane]: 'success' })])),
    ['REACH=failure', notesRow({ REACH: 'failure' })],
    // Every shard succeeded with Windows reached, which the full rule alone would admit.
    ['DOCS_CHECK=failure with every shard succeeded', notesRow({
      DOCS_CHECK: 'failure', ...Object.fromEntries(SHARD_LANES.map((lane) => [lane, 'success'])), WINDOWS_REACHED: 'true',
    })],
  ];
  for (const [label, row] of refusals) {
    const refused = confirmLanes({ ...row, EVENT: 'pull_request' });
    assert.notEqual(refused.status, 0, `the gate must refuse ${label} on the notes route`);
    const lines = refused.stdout.split('\n');
    assert.ok(!lines.includes(NOTES_NOTICE) && !lines.includes(INERT_NOTICE), `${label} must report no fast-path pass: ${refused.stdout}`);
  }
});

// new behaviour: a merge built before main moved runs every shard, and none of them lints documents or builds a release note,
// so the documentation check it names in NOTES_BASE is required beside them.
test('ANTI-REGRESSION: the required test check refuses a full run whose owed documentation check did not succeed', () => {
  for (const event of ['pull_request', 'merge_group']) {
    /** @param {string | undefined} docsCheck */
    const full = (docsCheck) => confirmLanes({ ...gateRow({ SUITES: 'full', NOTES_BASE: '1'.repeat(40), DOCS_CHECK: docsCheck }), EVENT: event });
    const refused = full('failure');
    assert.notEqual(refused.status, 0, `the gate must refuse a failed documentation check on a moved main on ${event}: ${refused.stdout}`);
    assert.equal(full('success').status, 0, `the gate must admit a passed documentation check on a moved main on ${event}`);
    for (const result of ['cancelled', 'skipped', undefined]) {
      assert.notEqual(full(result).status, 0, `the gate must refuse DOCS_CHECK=${result ?? 'unset'} on a moved main on ${event}`);
    }
    const shardFailed = gateRow({ SUITES: 'full', NOTES_BASE: '1'.repeat(40), DOCS_CHECK: 'success', QUALITY_SHARD_1: 'failure' });
    assert.notEqual(confirmLanes({ ...shardFailed, EVENT: event }).status, 0, `the gate must refuse a failed shard beside a passed documentation check on ${event}`);
    const unmoved = gateRow({ SUITES: 'full', NOTES_BASE: '', DOCS_CHECK: 'skipped' });
    assert.equal(confirmLanes({ ...unmoved, EVENT: event }).status, 0, `the gate must admit a full run that owes no documentation check on ${event}`);
  }
});

// The classify step decides whether the metered lane runs at all, so it is executed here rather
// than pattern-matched. `printf ... | grep -q` under `set -o pipefail` lets grep exit on its first
// match while printf is still writing; a changed-file list past the pipe buffer then fails the
// pipeline and the lane is skipped on a green exit. The large list below reproduces that.
/** @param {string[]} changedPaths @param {Record<string, string>} [overrides] @param {string} [cwd] */
function classify(changedPaths, overrides = {}, cwd) {
  const script = job('reach').steps.find((step) => step.id === 'classify').run
    .replace(/^changed=\$\(git .*\)$/m, 'changed=$(cat "$CHANGED_LIST")');
  assert.notEqual(script.indexOf('CHANGED_LIST'), -1, 'the git diff line must be substituted');
  const dir = mkdtempSync(join(tmpdir(), 'ci-gate-'));
  const list = join(dir, 'changed');
  const output = join(dir, 'output');
  writeFileSync(list, changedPaths.join('\n'));
  writeFileSync(output, '');
  try {
    const result = spawnSync('bash', ['-c', script], {
      cwd,
      env: { ...gitEnvironment(), GITHUB_EVENT_NAME: 'pull_request', BASE_REF: 'main', BASE_SHA: '', MERGE_SHA: '', CHANGED_LIST: list, GITHUB_OUTPUT: output, ...overrides },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `classify must exit 0: ${result.stderr}`);
    return readFileSync(output, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const HOOK_SURFACE_SAMPLES = [
  '.codex/hooks/verify-green.mjs',
  '.codex/hooks.json',
  '.claude/hooks/block-unsafe-git.mjs',
  '.claude/settings.json',
  '.claude/templates/builder-handoff.md',
  '.agents/templates/planner-handoff.md',
  '.githooks/pre-push',
  'scripts/lib/posix-shell.mjs',
  'scripts/lane.mjs',
  '.agents/lane-policy.json',
  'scripts/gates/stop',
  'scripts/run-log.mjs',
  'scripts/child-dispatch-archive.mjs',
  '.gitattributes',
  '.github/workflows/tests.yml',
];

test('the reach classifier still selects the Windows hook lane when the change set is larger than a pipe buffer', () => {
  const docs = Array.from({ length: 4000 }, (_, i) => `docs/sweep/section-${i}-with-a-long-enough-name.md`);
  assert.match(classify(['.githooks/pre-push', ...docs]), /^hooks=true$/m);
});

test('the reach classifier reaches the Windows hook lane through every hook-surface pattern', () => {
  for (const path of HOOK_SURFACE_SAMPLES) {
    assert.match(classify([path]), /^hooks=true$/m, `${path} must reach the Windows hook lane`);
  }
});

test('the reach classifier skips the Windows hook lane for a change outside the hook surface', () => {
  assert.match(classify(['docs/README.md', '.agents/skills/resume/SKILL.md']), /^hooks=false$/m);
});

function windowsLane(changedPaths, overrides) {
  return classify(changedPaths, overrides).match(/^windows=(.*)$/m)?.[1];
}

test('ANTI-REGRESSION: the Windows lane is skipped only when every changed path is on the list', () => {
  assert.equal(job('reach').outputs.windows, '${{ steps.classify.outputs.windows }}');
  const exact = [
    'README.md',
    'GLOSSARY.md',
    ...[
      'CODING-STANDARDS', 'DESIGN-SYSTEM', 'EXTRACTION-RECORD',
      'HTML-RENDERING', 'INSTALL', 'ISSUE-TRACKER', 'README', 'RELEASE-NOTES-TEMPLATE',
      'TESTING-STRATEGY',
    ].map((name) => `docs/${name}.md`),
    '.agents/REPOSITORY.md',
    '.github/ci-runner/run-linux.sh',
    '.github/ci-runner/fabraik-ci-linux.service',
  ];
  for (const path of exact) assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), `${path} must exist`);
  const listed = [...exact, '.github/ci-runner/macos/lifecycle.sh'];
  const other = 'scripts/fabraik.mjs';
  for (const path of listed) {
    assert.equal(windowsLane([path]), 'false', path);
    assert.equal(windowsLane([path, other]), 'true', `${path} with ${other}`);
  }
  assert.equal(windowsLane(listed), 'false', 'every listed path together');
  const manifest = JSON.parse(readFileSync(new URL('../../.agents/factory-manifest.json', import.meta.url), 'utf8'));
  for (const path of [
    ...manifest.entries.flatMap((entry) => [entry.path, `src/${entry.path}`]),
    'package.json',
    'package-lock.json',
    'eslint.config.mjs',
    '.gitattributes',
    'scripts/fabraik.mjs',
    'scripts/integration/init-fixture.mjs',
    '.github/workflows/tests.yml',
    '.github/ci-runner/windows/provision.ps1',
    '.github/ci-runner/macos/helper.ps1',
    '.github/ci-runner/fence.rules',
    '.github/ci-runner/fabraik-ci-windows.service',
    'AGENTS.md',
    'docs/NEW-PAGE.md',
    'docs/LOCAL-CI.md',
    'docs/README.md.bak',
    'docs/DOCUMENTATION-COVERAGE.md',
    'docs/DOCUMENTATION-ASSESSMENT.md',
    'documentation',
    'documentation/evidence-and-checks.md',
    'README.md/x',
    '"documentation/caf\\303\\251.md"',
    ...HOOK_SURFACE_SAMPLES,
  ]) {
    assert.equal(windowsLane([path]), 'true', path);
  }
  assert.equal(windowsLane([]), 'true', 'an empty list');
  const filler = Array.from({ length: 4000 }, (_, i) => `documentation/section-${i}-with-a-long-enough-name.md`);
  assert.equal(windowsLane([other, ...filler]), 'true', 'a list larger than a pipe buffer');
});

test('ANTI-REGRESSION: a pull request based on another branch keeps the Windows lane on', () => {
  const listed = ['README.md', 'GLOSSARY.md'];
  assert.equal(windowsLane(listed, { BASE_REF: 'main' }), 'false');
  assert.equal(windowsLane(listed, { BASE_REF: 'job/other' }), 'true', 'another base');
  assert.equal(windowsLane(listed, { BASE_REF: '' }), 'true', 'an empty base');
  assert.equal(job('reach').steps.find((step) => step.id === 'classify').env.BASE_REF, CLASSIFIER_BASE_REF);
});

test('ANTI-REGRESSION: a grep error keeps the Windows lane on', (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'ci-gate-grep-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'grep'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
  assert.equal(windowsLane(['README.md'], { PATH: `${bin}:${process.env.PATH}` }), 'true');
});

test('ANTI-REGRESSION: a rename out of a Windows-reaching path keeps the Windows lane on', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-gate-rename-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'repository');
  mkdirSync(join(target, 'scripts/lib'), { recursive: true });
  mkdirSync(join(target, 'docs'));
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Rename fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Rename fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  const sample = { target, env };
  runSampleGit(sample, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(join(target, 'scripts/lib/x.mjs'), 'export const moved = true;\n');
  runSampleGit(sample, 'add', '--all');
  runSampleGit(sample, 'commit', '--quiet', '-m', 'base');
  const base = runSampleGit(sample, 'rev-parse', 'HEAD');
  runSampleGit(sample, 'mv', 'scripts/lib/x.mjs', 'docs/INSTALL.md');
  runSampleGit(sample, 'commit', '--quiet', '-m', 'rename');
  const head = runSampleGit(sample, 'rev-parse', 'HEAD');
  const [diffLine] = job('reach').steps.find((step) => step.id === 'classify').run.match(/^changed=\$\(git .*\)$/m);
  const diff = spawnSync('bash', ['-c', `${diffLine}\nprintf '%s\\n' "$changed"`], {
    cwd: target, env: { ...env, BASE_SHA: base, HEAD_SHA: head }, encoding: 'utf8',
  });
  assert.equal(diff.status, 0, diff.stderr);
  assert.equal(windowsLane(diff.stdout.trim().split('\n')), 'true', diff.stdout);
});

// A real repository for the site comparison: B0 holds one site file, one documentation file and package.json.
function siteFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-gate-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'repository');
  mkdirSync(join(target, 'docs-site/src'), { recursive: true });
  mkdirSync(join(target, 'docs'));
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Site fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Site fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  const sample = { target, env };
  const git = (...args) => runSampleGit(sample, ...args);
  git('init', '--quiet', '--initial-branch=main');
  writeFileSync(join(target, 'docs-site/src/a.js'), 'export const a = 1;\n');
  writeFileSync(join(target, 'docs/README.md'), 'docs\n');
  writeFileSync(join(target, 'package.json'), '{}\n');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  const commitOnBranch = (name, paths) => {
    git('checkout', '--quiet', '-b', name, base);
    for (const path of paths) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), `${name}\n`);
    }
    git('add', '--all');
    git('commit', '--quiet', '-m', name);
    return git('rev-parse', 'HEAD');
  };
  const isolated = { GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: env.GIT_CONFIG_NOSYSTEM };
  // GitHub's runner reads GITHUB_OUTPUT in order and the last assignment of a name wins.
  const site = (changedBase, merge, overrides = {}, changed = []) => [...classify(changed, { ...isolated, BASE_SHA: changedBase, MERGE_SHA: merge, ...overrides }, target).matchAll(/^site=.*$/gm)].at(-1)?.[0];
  return { base, env, git, commitOnBranch, site, target };
}

// new behaviour: the site type check is off only when a main-based merge result leaves every site input unchanged.
test('ANTI-REGRESSION: the reach classifier keeps the site type check on for every site input and off for any other change', (t) => {
  const fixture = siteFixture(t);
  const siteInputs = [
    'docs-site/src/theme/Footer/index.js', 'docs-site/build-facts.mjs', 'docs-site/package-lock.json',
    'tsconfig.json', 'tsconfig.site.json', 'package.json', 'package-lock.json',
    'npm-shrinkwrap.json', '.npmrc', '.github/workflows/tests.yml',
  ];
  for (const [index, path] of siteInputs.entries()) {
    const merge = fixture.commitOnBranch(`site-${index}`, [path]);
    assert.equal(fixture.site(fixture.base, merge), 'site=true', path);
  }
  const other = fixture.commitOnBranch('docs-only', ['docs/README.md', 'scripts/lib/x.mjs', 'src/docs/WEEKLY-RETRO.md', 'scripts/tsconfig.json']);
  assert.equal(fixture.site(fixture.base, other), 'site=false');
  assert.equal(fixture.site(fixture.base, other, { BASE_REF: 'job/other' }), 'site=true');
  // The Windows skip list holds docs/README.md, so the Windows block leaves status 1 before the site block runs.
  const docsOnly = fixture.commitOnBranch('docs-readme', ['docs/README.md']);
  assert.equal(fixture.site(fixture.base, docsOnly, {}, ['docs/README.md']), 'site=false');
  // Git for Windows refuses a tab in an index path under its default core.protectNTFS.
  if (process.platform !== 'win32') {
    fixture.git('checkout', '--quiet', '-b', 'tab-name', fixture.base);
    const blob = fixture.git('hash-object', '-w', 'docs-site/src/a.js');
    fixture.git('update-index', '--add', '--cacheinfo', `100644,${blob},docs-site/src/a\tb.js`);
    fixture.git('commit', '--quiet', '-m', 'tab');
    assert.equal(fixture.site(fixture.base, fixture.git('rev-parse', 'HEAD')), 'site=true', 'a tab in the name');
  }
});

// new behaviour: a guard or site change may touch only src/, so an authored original reaches the suites its installed copy does.
test('ANTI-REGRESSION: the reach classifier treats a src/ hook or site path like its installed copy', (t) => {
  // One original for each hook-surface alternative src/ holds.
  const hookOriginals = [
    'src/.codex/hooks/verify-green.mjs',
    'src/.codex/hooks.json',
    'src/.claude/hooks/block-unsafe-git.mjs',
    'src/.claude/settings.json',
    'src/.agents/templates/planner-handoff.md',
    'src/.githooks/pre-push',
    'src/scripts/lib/posix-shell.mjs',
    'src/scripts/lane.mjs',
    'src/scripts/run-log.mjs',
    'src/scripts/child-dispatch-archive.mjs',
  ];
  const siteOriginal = 'src/docs-site/rule-source.mjs';
  const otherOriginals = ['src/docs/WEEKLY-RETRO.md', 'src/.agents/skills/resume/SKILL.md'];
  for (const path of [...hookOriginals, siteOriginal, ...otherOriginals]) assert.ok(existsSync(join(LANE_ROOT, path)), `${path} must exist`);

  const fixture = siteFixture(t);
  const hooks = (path) => [path, classify([path]).match(/^hooks=.*$/m)?.[0]];
  const site = (path, index) => [path, fixture.site(fixture.base, fixture.commitOnBranch(`original-${index}`, [path]))];
  assert.deepEqual({
    hooks: Object.fromEntries([...hookOriginals, ...otherOriginals, 'docs/src/scripts/lib/x.mjs'].map(hooks)),
    site: Object.fromEntries([siteOriginal, ...otherOriginals].map(site)),
  }, {
    hooks: {
      ...Object.fromEntries(hookOriginals.map((path) => [path, 'hooks=true'])),
      'src/docs/WEEKLY-RETRO.md': 'hooks=false',
      'src/.agents/skills/resume/SKILL.md': 'hooks=false',
      'docs/src/scripts/lib/x.mjs': 'hooks=false',
    },
    site: {
      'src/docs-site/rule-source.mjs': 'site=true',
      'src/docs/WEEKLY-RETRO.md': 'site=false',
      'src/.agents/skills/resume/SKILL.md': 'site=false',
    },
  });
});

// new behaviour: the comparison runs against the merge result quality checks, so a change that landed on main after the branch point is not a pull request change.
test('ANTI-REGRESSION: the site type check compares the base with the merge result, not the pull request head', (t) => {
  const fixture = siteFixture(t);
  const head = fixture.commitOnBranch('head', ['docs/README.md']);
  fixture.git('checkout', '--quiet', 'main');
  writeFileSync(join(fixture.target, 'docs-site/src/a.js'), 'export const a = 2;\n');
  fixture.git('commit', '--quiet', '--all', '-m', 'main moves the site');
  const moved = fixture.git('rev-parse', 'HEAD');
  fixture.git('merge', '--no-ff', '--quiet', '-m', 'merge', head);
  const merge = fixture.git('rev-parse', 'HEAD');
  assert.equal(fixture.site(moved, merge, { HEAD_SHA: head }), 'site=false');
});

/** @param {ReturnType<typeof siteFixture>} fixture @param {Record<string, string>} env */
function classifyCheckout(fixture, env) {
  const output = join(dirname(fixture.target), 'output');
  writeFileSync(output, '');
  const { run } = job('reach').steps.find((step) => step.id === 'classify');
  const result = spawnSync('bash', ['-c', run], {
    cwd: fixture.target,
    env: { ...fixture.env, ...env, GITHUB_OUTPUT: output },
    encoding: 'utf8',
  });
  return { ...result, written: readFileSync(output, 'utf8') };
}

test('ANTI-REGRESSION: merge-group classification uses the exact checked-out synthetic commit', (t) => {
  const fixture = siteFixture(t);
  const priorHead = fixture.commitOnBranch('prior-pr', ['docs/README.md']);
  const nextHead = fixture.commitOnBranch('next-pr', ['scripts/lib/group-only.mjs', 'docs-site/src/group-only.js']);
  const unrelated = fixture.commitOnBranch('unrelated', ['docs/unrelated.md']);
  fixture.git('checkout', '--quiet', '--detach', fixture.base);
  fixture.git('merge', '--no-ff', '--quiet', '-m', 'first merge group', priorHead);
  const firstGroup = fixture.git('rev-parse', 'HEAD');
  const groupEnv = {
    GITHUB_EVENT_NAME: 'merge_group',
    BASE_REF: 'refs/heads/main',
    BASE_SHA: fixture.base,
    HEAD_SHA: firstGroup,
    MERGE_SHA: firstGroup,
  };
  const docsOnly = classifyCheckout(fixture, groupEnv);
  assert.equal(docsOnly.status, 0, docsOnly.stderr);
  assert.equal(docsOnly.written, 'hooks=false\nwindows=true\nsite=false\n', 'the group base ref must classify as main, and a merge group keeps Windows on');

  fixture.git('merge', '--no-ff', '--quiet', '-m', 'second merge group', nextHead);
  const secondGroup = fixture.git('rev-parse', 'HEAD');
  const current = { ...groupEnv, BASE_SHA: firstGroup, HEAD_SHA: secondGroup, MERGE_SHA: secondGroup };
  const classified = classifyCheckout(fixture, current);
  assert.equal(classified.status, 0, classified.stderr);
  assert.equal(classified.written, 'hooks=true\nwindows=true\nsite=true\n', 'the second group adds hook and site inputs beyond the prior PR');

  for (const [label, overrides] of /** @type {[string, Record<string, string>][]} */ ([
    ['missing base SHA', { BASE_SHA: '' }],
    ['base ref in place of SHA', { BASE_SHA: 'refs/heads/main' }],
    ['missing head SHA', { HEAD_SHA: '' }],
    ['head ref in place of SHA', { HEAD_SHA: 'HEAD' }],
    ['missing workflow SHA', { MERGE_SHA: '' }],
    ['head ref in place of workflow SHA', { MERGE_SHA: 'HEAD' }],
    ['non-main base ref', { BASE_REF: 'refs/heads/other' }],
    ['unavailable base', { BASE_SHA: '0'.repeat(40) }],
    ['event head differs from workflow SHA', { HEAD_SHA: priorHead }],
    ['checkout HEAD differs from both supplied head SHAs', { HEAD_SHA: priorHead, MERGE_SHA: priorHead }],
    ['base equals the checked-out synthetic commit', { BASE_SHA: secondGroup }],
    ['base is outside the synthetic commit ancestry', { BASE_SHA: unrelated }],
  ])) {
    const refused = classifyCheckout(fixture, { ...current, ...overrides });
    assert.equal(refused.error, undefined, label);
    assert.equal(refused.signal, null, label);
    assert.notEqual(refused.status, 0, label);
    assert.match(refused.stderr, /\S/, label);
    assert.equal(refused.written, '', `${label} must publish no lane outputs`);
  }

  const step = job('reach').steps.find((candidate) => candidate.id === 'classify');
  assert.deepEqual(step.env, {
    BASE_SHA: "${{ github.event_name == 'merge_group' && github.event.merge_group.base_sha || github.event.pull_request.base.sha }}",
    HEAD_SHA: "${{ github.event_name == 'merge_group' && github.event.merge_group.head_sha || github.event.pull_request.head.sha }}",
    BASE_REF: CLASSIFIER_BASE_REF,
    MERGE_SHA: '${{ github.sha }}',
  });
  for (const checkout of Object.values(workflow.jobs).flatMap((lane) => lane.steps).filter((candidate) => candidate.uses?.startsWith('actions/checkout@'))) {
    assert.equal(checkout.with.ref, undefined, 'checkout defaults to the event merge commit');
  }
});

// new behaviour: a merge group always runs Windows, so the skip list applies only to a pull request.
test('ANTI-REGRESSION: a skip-listed change skips Windows on a pull request and keeps it required on a merge group', (t) => {
  const fixture = siteFixture(t);
  const head = fixture.commitOnBranch('readme-only', ['README.md']);
  fixture.git('checkout', '--quiet', '--detach', fixture.base);
  fixture.git('merge', '--no-ff', '--quiet', '-m', 'merge group', head);
  const merge = fixture.git('rev-parse', 'HEAD');
  for (const [env, expected] of /** @type {[Record<string, string>, string][]} */ ([
    [{ GITHUB_EVENT_NAME: 'pull_request', BASE_REF: 'main', BASE_SHA: fixture.base, HEAD_SHA: head, MERGE_SHA: merge }, 'false'],
    [{ GITHUB_EVENT_NAME: 'merge_group', BASE_REF: 'refs/heads/main', BASE_SHA: fixture.base, HEAD_SHA: merge, MERGE_SHA: merge }, 'true'],
  ])) {
    const result = classifyCheckout(fixture, env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.split('\n')[0], 'README.md', `${env.GITHUB_EVENT_NAME} must classify the README.md-only change set`);
    assert.equal(result.written.match(/^windows=(.*)$/m)?.[1], expected, `${env.GITHUB_EVENT_NAME} must set windows=${expected}`);
  }
});

// new behaviour: only the site comparison fails, so classification must still succeed.
test('ANTI-REGRESSION: a failed site comparison after a successful classification keeps the site type check on', (t) => {
  const fixture = siteFixture(t);
  const head = fixture.commitOnBranch('docs-only', ['docs/README.md']);
  const result = classifyCheckout(fixture, {
    GITHUB_EVENT_NAME: 'pull_request', BASE_SHA: fixture.base, HEAD_SHA: head, MERGE_SHA: '0'.repeat(40), BASE_REF: 'main',
  });
  assert.equal(result.status, 0, `the classification must succeed: ${result.stderr}`);
  const { written } = result;
  assert.match(written, /^hooks=/m);
  assert.match(written, /^windows=/m);
  assert.equal([...written.matchAll(/^site=.*$/gm)].at(-1)?.[0], 'site=true');
});

const LANE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const INERT_DECISION = '::notice::Only the documentation check runs: the lane engine on main judged every change inert.';
const NOT_INERT_VERDICT = 'the verdict is not an inert document verdict bound to main and the tested commit';
const NOTES_DECISION = '::notice::Only the documentation check and the release-notes trial build run: the lane engine on main judged every change a Markdown release note.';
const NOT_A_NOTE = 'a release-notes change holds a path that is not a stable release note';

// A stub engine for the lane step: it prints a verdict that is acceptable except for the one change STUB_SHAPE names,
// bound to the commits it was given, with STUB_OTHER as the other commit.
const STUB_ENGINE = `const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const verdict = { lane: 'document', route: 'inert', direct: false, kinds: ['inert-asset'], reasons: [], binding: { main: arg('--main'), head: arg('--head'), policy: 'a'.repeat(64) } };
const shape = process.env.STUB_SHAPE;
if (shape === 'other-head') verdict.binding.head = process.env.STUB_OTHER;
if (shape === 'other-main') verdict.binding.main = process.env.STUB_OTHER;
if (shape === 'extra-key') verdict.extra = true;
if (shape === 'release-notes') Object.assign(verdict, { route: 'release-notes', kinds: ['prose'] });
if (shape === 'sign-off') verdict.lane = 'sign-off';
if (shape === 'null-policy') verdict.binding.policy = null;
if (shape === 'policy-not-hash') verdict.binding.policy = 'policy';
if (shape === 'kind-code') verdict.kinds = ['code'];
if (shape === 'empty-kinds') verdict.kinds = [];
process.stdout.write(shape === 'not-json' ? 'not json\\n' : JSON.stringify(verdict) + '\\n');
if (shape === 'exit-1') process.exitCode = 1;
`;

// This checkout's classifier, rewritten to call every change inert.
function spoofedClassifier() {
  const classifierPath = join(LANE_ROOT, 'src/scripts/lib/lane/classify.mjs');
  const classifier = readFileSync(classifierPath, 'utf8');
  const declaration = 'export function classify({ diffs, policy, context }) {';
  assert.ok(classifier.includes(declaration), `${classifierPath} must declare classify for the spoof to replace`);
  return classifier.replace(declaration, "export function classify() {\n  return { lane: 'document', route: 'inert', direct: false, kinds: ['inert-asset'], reasons: [] };\n}\n\nfunction replaced({ diffs, policy, context }) {");
}

// A real repository for a lane step: E0 holds docs/README.md; B0 adds this checkout's lane engine at
// `<engineDir>/lane.mjs`, every src/scripts/lib module but no test file at `<engineDir>/lib`, and its lane policy.
// The defaults are Fabraik's own lane step and its engine at src/scripts; the starter's sits at the installed scripts.
function laneFixture(t, { run = job('reach').steps.find((step) => step.id === 'lane').run, engineDir = 'src/scripts' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-gate-lane-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'repository');
  const runnerTemp = join(dir, 'runner-temp');
  const output = join(dir, 'output');
  mkdirSync(join(target, 'docs'), { recursive: true });
  mkdirSync(runnerTemp);
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Lane fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Lane fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  const git = (...args) => runSampleGit({ target, env }, ...args);
  /** Commits `files` onto `from`; the new commit. @param {string} from @param {Record<string, string | Buffer>} files */
  const commitOn = (from, files) => {
    git('checkout', '--quiet', '--detach', from);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), content);
    }
    git('add', '--all');
    git('commit', '--quiet', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const mergeOnto = (onto, head) => {
    git('checkout', '--quiet', '--detach', onto);
    git('merge', '--no-ff', '--quiet', '-m', 'merge', head);
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet', '--initial-branch=main');
  writeFileSync(join(target, 'docs/README.md'), 'docs\n');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'no engine');
  const noEngine = git('rev-parse', 'HEAD');
  mkdirSync(join(target, engineDir), { recursive: true });
  mkdirSync(join(target, '.agents'));
  cpSync(join(LANE_ROOT, 'src/scripts/lane.mjs'), join(target, engineDir, 'lane.mjs'));
  cpSync(join(LANE_ROOT, 'src/scripts/lib'), join(target, engineDir, 'lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  cpSync(join(LANE_ROOT, '.agents/lane-policy.json'), join(target, '.agents/lane-policy.json'));
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  /**
   * Runs the lane step with `origin/main` at `main` (deleted where null) and the checkout detached at `tested`.
   * @param {{ main: string | null, tested: string, event: string, baseRef: string, env?: Record<string, string> }} round
   */
  const lane = ({ main, tested, event, baseRef, env: extra = {} }) => {
    if (main === null) git('update-ref', '-d', 'refs/remotes/origin/main');
    else git('update-ref', 'refs/remotes/origin/main', main);
    git('checkout', '--quiet', '--detach', tested);
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', run], {
      cwd: target,
      env: {
        ...env, GITHUB_EVENT_NAME: event, BASE_REF: baseRef, MERGE_SHA: tested,
        RUNNER_TEMP: runnerTemp, GITHUB_OUTPUT: output, ...extra,
      },
      encoding: 'utf8',
    });
    return { ...result, written: readFileSync(output, 'utf8') };
  };
  return { base, noEngine, target, commitOn, mergeOnto, lane };
}

// new behaviour: reach judges the change with the lane engine and policy on main, and only where the tested merge was
// built on that main, so a candidate's own classifier, policy or earlier queued group never decides the fast path.
test("ANTI-REGRESSION: the inert fast path runs main's lane engine and reports inert only for a verdict that binds the pinned commits", (t) => {
  assert.ok(job('reach').steps.find((step) => step.id === 'lane'), 'reach must judge the change with the lane engine on main');
  assert.equal(job('reach').outputs.suites, '${{ steps.lane.outputs.suites }}');
  assert.deepEqual(job('reach').steps.find((step) => step.id === 'lane').env, { BASE_REF: CLASSIFIER_BASE_REF, MERGE_SHA: '${{ github.sha }}' });

  const fixture = laneFixture(t);
  const { base, commitOn, mergeOnto } = fixture;
  const image = readFileSync(join(LANE_ROOT, 'docs/brand/favicon-dark-16.png'));
  const spoofed = spoofedClassifier();
  const policy = JSON.parse(readFileSync(join(LANE_ROOT, '.agents/lane-policy.json'), 'utf8'));
  const widened = `${JSON.stringify({ ...policy, prose: [...policy.prose, 'scripts/'] }, null, 2)}\n`;

  const inertHead = commitOn(base, { 'docs/logo.png': image, 'docs/page.md': '# Page\n\nAn inert page.\n' });
  const inertMerge = mergeOnto(base, inertHead);
  const logoHead = commitOn(base, { 'docs/logo.png': image });
  const firstGroup = mergeOnto(base, commitOn(base, { 'src/scripts/lib/lane/classify.mjs': spoofed }));
  const secondGroup = mergeOnto(firstGroup, logoHead);
  const spoof = mergeOnto(base, commitOn(base, { 'src/scripts/lib/lane/classify.mjs': spoofed, 'docs/logo.png': image }));
  const widenedPolicy = mergeOnto(base, commitOn(base, { '.agents/lane-policy.json': widened, 'scripts/notes.md': '# Notes\n' }));
  const malformedPolicy = mergeOnto(base, commitOn(base, { '.agents/lane-policy.json': '{ not json\n' }));
  const movedMain = commitOn(base, { 'docs/Logo.png': image });
  const collision = mergeOnto(movedMain, logoHead);
  const advancedMain = commitOn(base, { 'docs/other.md': '# Other\n\nAn unrelated page.\n' });
  const stubMain = commitOn(base, { 'src/scripts/lane.mjs': STUB_ENGINE });
  const stubMerge = mergeOnto(stubMain, commitOn(stubMain, { 'docs/logo.png': image }));

  const pullRequest = { event: 'pull_request', baseRef: 'main' };
  const mergeGroup = { event: 'merge_group', baseRef: 'refs/heads/main' };
  const stub = (shape) => ({ main: stubMain, tested: stubMerge, ...pullRequest, env: { STUB_SHAPE: shape, STUB_OTHER: base } });
  /** @type {[string, Parameters<typeof fixture.lane>[0], string | null][]} the case, its round and the full reason, null for inert */
  const cases = [
    ['inert pull request', { main: base, tested: inertMerge, ...pullRequest }, null],
    ['inert merge group', { main: base, tested: inertHead, ...mergeGroup }, null],
    ['main advanced after the tested merge was built', { main: advancedMain, tested: inertMerge, ...pullRequest }, 'main moved after the tested merge was built'],
    ['two groups, the first rewriting the classifier', { main: base, tested: secondGroup, ...mergeGroup }, 'main moved after the tested merge was built'],
    ['a spoofed classifier', { main: base, tested: spoof, ...pullRequest }, NOT_INERT_VERDICT],
    ['a widened policy', { main: base, tested: widenedPolicy, ...pullRequest }, NOT_INERT_VERDICT],
    ['a malformed policy in the tested commit', { main: base, tested: malformedPolicy, ...pullRequest }, NOT_INERT_VERDICT],
    ['a collision with a divergent main', { main: movedMain, tested: collision, ...pullRequest }, NOT_INERT_VERDICT],
    ['a stub exiting 1 on a main the tested merge was not built on', { ...stub('exit-1'), tested: inertMerge }, 'main moved after the tested merge was built'],
    ['a base other than main', { main: base, tested: inertMerge, event: 'pull_request', baseRef: 'job/other' }, 'the base is not main'],
    ['a checkout that is not MERGE_SHA', { main: base, tested: inertMerge, ...pullRequest, env: { MERGE_SHA: inertHead } }, 'the checkout is not the tested merge commit'],
    ['no origin/main', { main: null, tested: inertMerge, ...pullRequest }, 'the fetched main could not be read'],
    ['no engine on main', { main: fixture.noEngine, tested: inertMerge, ...pullRequest }, 'main holds no lane engine'],
    ['a stub binding another head', stub('other-head'), NOT_INERT_VERDICT],
    ['a stub binding another main', stub('other-main'), NOT_INERT_VERDICT],
    ['a stub adding a top-level key', stub('extra-key'), NOT_INERT_VERDICT],
    ['a stub reporting route release-notes', stub('release-notes'), NOT_A_NOTE],
    ['a stub reporting lane sign-off', stub('sign-off'), NOT_INERT_VERDICT],
    ['a stub binding a null policy', stub('null-policy'), NOT_INERT_VERDICT],
    ['a stub binding a policy that is not a hash', stub('policy-not-hash'), NOT_INERT_VERDICT],
    ['a stub reporting kind code', stub('kind-code'), NOT_INERT_VERDICT],
    ['a stub exiting 1', stub('exit-1'), 'the lane engine failed'],
    ['a stub printing no JSON', stub('not-json'), 'the verdict could not be read'],
  ];
  for (const [label, round, reason] of cases) {
    const result = fixture.lane(round);
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    // new behaviour: a merge built before main moved keeps the full suites and names the base its documentation check reads.
    const moved = reason === 'main moved after the tested merge was built';
    const expected = reason === null ? 'suites=inert\n' : moved ? `notes_base=${base}\nsuites=full\n` : 'suites=full\n';
    assert.equal(result.written, expected, `${label}: ${result.stdout}${result.stderr}`);
    const notice = reason === null ? INERT_DECISION : `::notice::The standard suite rules apply (${reason}).`;
    assert.ok(result.stdout.split('\n').includes(notice), `${label} must say ${notice}: ${result.stdout}`);
  }
});

// new behaviour: main may hold its lane engine only under src/, and that engine judges the change whatever the candidate
// or a root file on main holds.
test("ANTI-REGRESSION: the lane step takes its engine from main's src/ and never from the candidate", (t) => {
  const { base, commitOn, mergeOnto, lane } = laneFixture(t);
  const image = readFileSync(join(LANE_ROOT, 'docs/brand/favicon-dark-16.png'));
  // The module makes the root engine unpack and run, so only the choice of engine can refuse its verdict.
  const rootStubMain = commitOn(base, { 'scripts/lane.mjs': STUB_ENGINE, 'scripts/lib/stub.mjs': 'export {};\n' });
  /** @type {[string, string, Record<string, string | Buffer>][]} the case, its main and the candidate's files */
  const cases = [
    ['an inert change', base, { 'docs/logo.png': image, 'docs/page.md': '# Page\n\nAn inert page.\n' }],
    ['a candidate spoofing both engines', base, { 'src/scripts/lib/lane/classify.mjs': spoofedClassifier(), 'scripts/lane.mjs': STUB_ENGINE, 'docs/logo.png': image }],
    ['a root engine on main calling everything inert', rootStubMain, { 'scripts/tool.mjs': 'export const tool = 1;\n' }],
  ];
  const decisions = Object.fromEntries(cases.map(([label, main, files]) => {
    const result = lane({ main, tested: mergeOnto(main, commitOn(main, files)), event: 'pull_request', baseRef: 'main' });
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    return [label, { output: result.written, notices: result.stdout.split('\n').filter((line) => line.startsWith('::notice::')) }];
  }));
  const standard = { output: 'suites=full\n', notices: [`::notice::The standard suite rules apply (${NOT_INERT_VERDICT}).`] };
  assert.deepEqual(decisions, {
    'an inert change': { output: 'suites=inert\n', notices: [INERT_DECISION] },
    'a candidate spoofing both engines': standard,
    'a root engine on main calling everything inert': standard,
  });
});

// new behaviour: the engine's release-notes route folds case and admits subfolders and any prose file, so the lane step
// itself holds every changed path to exactly docs/releases/v<major>.<minor>.<patch>.md before it skips the shards for release notes.
test('ANTI-REGRESSION: the lane step reports notes only for a release-notes verdict on main whose every changed path is a Markdown note', (t) => {
  const { base, commitOn, mergeOnto, lane } = laneFixture(t);
  const note = '# Fabraik v9.9.9\n\nA release note.\n';
  /** @param {Record<string, string>} files */
  const merged = (files) => mergeOnto(base, commitOn(base, { 'docs/releases/v9.9.9.md': note, ...files }));
  const notesOnly = merged({});
  const advancedMain = commitOn(base, { 'docs/other.md': '# Other\n\nAn unrelated page.\n' });
  const pullRequest = { main: base, event: 'pull_request', baseRef: 'main' };
  // The case and nested rows hold an engine verdict of route release-notes, so only the lane step's own path check refuses them.
  /** @type {[string, Parameters<ReturnType<typeof laneFixture>['lane']>[0], Record<string, string>, string][]} the case, its round, what it writes and its notice */
  const cases = [
    ['a note on a pull request', { ...pullRequest, tested: notesOnly }, { suites: 'notes', notes_base: base }, NOTES_DECISION],
    ['a note in a merge group', { main: base, tested: notesOnly, event: 'merge_group', baseRef: 'refs/heads/main' }, { suites: 'notes', notes_base: base }, NOTES_DECISION],
    ['a note beside a text file in the notes folder', { ...pullRequest, tested: merged({ 'docs/releases/draft.txt': 'draft\n' }) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_A_NOTE}).`],
    ['a note under a differently cased folder', { ...pullRequest, tested: mergeOnto(base, commitOn(base, { 'Docs/Releases/v9.9.9.md': note })) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_A_NOTE}).`],
    ['a note in a subfolder', { ...pullRequest, tested: mergeOnto(base, commitOn(base, { 'docs/releases/sub/v9.9.9.md': note })) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_A_NOTE}).`],
    ['a prerelease note', { ...pullRequest, tested: mergeOnto(base, commitOn(base, { 'docs/releases/v9.9.9-rc.1.md': note })) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_A_NOTE}).`],
    ['a note named without its leading v', { ...pullRequest, tested: mergeOnto(base, commitOn(base, { 'docs/releases/9.9.9.md': note })) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_A_NOTE}).`],
    ['a note beside another document', { ...pullRequest, tested: merged({ 'docs/note.md': '# Note\n' }) }, { suites: 'inert' }, INERT_DECISION],
    ['a note beside code', { ...pullRequest, tested: merged({ 'scripts/x.mjs': 'export {};\n' }) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_INERT_VERDICT}).`],
    ['a note beside a path holding a newline', { ...pullRequest, tested: merged({ 'docs/releases/a.md\nb': 'b\n' }) }, { suites: 'full' }, `::notice::The standard suite rules apply (${NOT_INERT_VERDICT}).`],
    ['a note whose tested merge was built before main advanced', { ...pullRequest, main: advancedMain, tested: notesOnly }, { suites: 'full', notes_base: base }, '::notice::The standard suite rules apply (main moved after the tested merge was built).'],
    ['a note on a base other than main', { ...pullRequest, tested: notesOnly, baseRef: 'job/other' }, { suites: 'full' }, '::notice::The standard suite rules apply (the base is not main).'],
  ];
  for (const [label, round, expected, notice] of cases) {
    const result = lane(round);
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    const written = Object.fromEntries(result.written.split('\n').filter(Boolean).map((line) => line.split(/=(.*)/s).slice(0, 2)));
    assert.deepEqual(written, expected, `${label}: ${result.stdout}${result.stderr}`);
    const notices = result.stdout.split('\n');
    assert.ok(notices.includes(notice), `${label} must say ${notice}: ${result.stdout}`);
    if (notice !== NOTES_DECISION) assert.ok(!notices.includes(NOTES_DECISION), `${label} must not report the notes route: ${result.stdout}`);
  }
  assert.equal(job('reach').outputs.notes_base, '${{ steps.lane.outputs.notes_base }}');
});

// new behaviour: where main moved and Git cannot read the base the documentation check needs, the lane step fails, so the required check cannot pass without that check.
test('ANTI-REGRESSION: the lane step fails when main moved and the comparison base cannot be read', (t) => {
  const { base, target, commitOn, mergeOnto, lane } = laneFixture(t);
  const advancedMain = commitOn(base, { 'docs/other.md': '# Other\n\nAn unrelated page.\n' });
  const tested = mergeOnto(base, commitOn(base, { 'docs/page.md': '# Page\n\nA page.\n' }));
  const round = { main: advancedMain, tested, event: 'pull_request', baseRef: 'main' };
  const control = lane(round);
  assert.equal(control.status, 0, control.stderr);
  assert.equal(control.written, `notes_base=${base}\nsuites=full\n`);
  rmSync(join(target, '.git/objects', base.slice(0, 2), base.slice(2)));
  const unreadable = lane(round);
  assert.notEqual(unreadable.status, 0, `an unreadable base must fail the lane step: ${unreadable.stdout}`);
  assert.equal(unreadable.written, '');
});

// A release repository as scripts/lib/release-asset.test.mjs builds it, kept here because that test exports none of it:
// the manifest, AGENTS.md with its shared region and one hook, each beside its src/ copy, and the notes under docs/releases/.
const RELEASE_REGION = 'Shared rules.\n';
const RELEASE_HOOK = 'console.log("fixture");\n';
const RELEASE_MANIFEST = `${JSON.stringify({ canonical: 'zaingulel/fabraik', entries: [
  { path: 'AGENTS.md', region: 'factory-shared', sha256: createHash('sha256').update(RELEASE_REGION).digest('hex') },
  { path: '.githooks/fixture', executable: true, sha256: createHash('sha256').update(RELEASE_HOOK).digest('hex') },
] }, null, 2)}\n`;
const RELEASE_SHARED = `<!-- factory-shared:start -->\n${RELEASE_REGION}<!-- factory-shared:end -->\n`;
/** @param {string} tag */
const goodNotes = (tag) => `---\n{\n  "fabraikRelease": {\n    "requiredSettings": [],\n    "decisions": [\n      "Keep customer files."\n    ],\n    "adoptable": [\n      "Pack: fixture. Applies where tests run."\n    ]\n  }\n}\n---\n\n# Fabraik ${tag}\n\n## Changes\n\n- Fixture change.\n`;
// Canonical front matter the builder refuses, for it holds no adoptable list.
/** @param {string} tag */
const malformedNotes = (tag) => `---\n{\n  "fabraikRelease": {\n    "requiredSettings": [],\n    "decisions": [\n      "Keep customer files."\n    ]\n  }\n}\n---\n\n# Fabraik ${tag}\n\n## Changes\n\n- Fixture change.\n`;
// The older prose format the builder refuses, and two published variants of it: no Required settings line, and no You
// can adopt section.
/** @param {string} tag */
const legacyNotes = (tag) => `# Fabraik ${tag}\n\nRequired settings: \`none\`\n\n## You must decide\n\n- Keep customer files.\n\n## You can adopt\n\n- Pack: fixture. Applies where tests run.\n\n## Changes\n\n- Fixture change.\n`;
/** @param {string} tag */
const notesWithoutSettings = (tag) => legacyNotes(tag).replace('Required settings: `none`\n\n', '');
/** @param {string} tag */
const notesWithoutAdopt = (tag) => legacyNotes(tag).replace('## You can adopt\n\n- Pack: fixture. Applies where tests run.\n\n', '');

function releaseFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-gate-notes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'repository');
  mkdirSync(target);
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Notes fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Notes fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  /** @param {string[]} args @param {string} [input] */
  const git = (args, input) => {
    const run = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env, input });
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
    return run.stdout.trim();
  };
  git(['init', '--quiet']);
  /**
   * A commit on parent holding exactly these notes, keyed by tag, beside the release files.
   * @param {string | null} parent @param {Record<string, string>} notes
   */
  const commit = (parent, notes, manifest = RELEASE_MANIFEST) => {
    const entries = [
      ['.agents/factory-manifest.json', '100644', manifest],
      ['AGENTS.md', '100644', `# Project\n\nLocal text.\n${RELEASE_SHARED}Local tail.\n`],
      ['src/AGENTS.md', '100644', RELEASE_SHARED],
      ['.githooks/fixture', '100755', RELEASE_HOOK],
      ['src/.githooks/fixture', '100755', RELEASE_HOOK],
      ...Object.entries(notes).map(([tag, text]) => [`docs/releases/${tag}.md`, '100644', text]),
    ];
    git(['read-tree', '--empty']);
    for (const [path, mode, bytes] of entries) {
      git(['update-index', '--add', '--cacheinfo', `${mode},${git(['hash-object', '-w', '--stdin'], bytes)},${path}`]);
    }
    return git(['commit-tree', git(['write-tree']), ...(parent ? ['-p', parent] : []), '-m', 'fixture']);
  };
  const pinNotes = { 'v0.1.0': notesWithoutSettings('v0.1.0'), 'v0.1.1': notesWithoutAdopt('v0.1.1'), 'v0.2.0': goodNotes('v0.2.0') };
  const pin = commit(null, pinNotes);
  const steps = job('docs_check').steps;
  const step = steps.find((candidate) => candidate.name === TRIAL_STEP);
  assert.ok(step, `docs_check must have the step "${TRIAL_STEP}"; it has ${JSON.stringify(steps.map((candidate) => candidate.name ?? candidate.run ?? candidate.uses))}`);
  /** Runs the trial step with HEAD at tested, as GitHub's default bash shell runs it. @param {string} tested @param {string} notesBase */
  const trial = (tested, notesBase) => {
    git(['update-ref', '--no-deref', 'HEAD', tested]);
    const runnerTemp = mkdtempSync(join(dir, 'runner-temp-'));
    return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
      cwd: target,
      env: { ...env, NOTES_BASE: notesBase, RUNNER_TEMP: runnerTemp, GITHUB_WORKSPACE: LANE_ROOT },
      encoding: 'utf8',
    });
  };
  return { pin, pinNotes, commit, trial };
}

// new behaviour: on suites=notes docs_check runs the real release builder on every note added or edited since the
// engine's comparison base, and excuses a refusal only where both copies are in an older notes format.
test('ANTI-REGRESSION: docs_check trial-builds each release note the change adds or edits and excuses only a note its base also refuses for the older format', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const legacyNotice = (/** @type {string} */ tag) => `::notice::docs/releases/${tag}.md predates the current release-notes format, so it is not trial-built.`;
  const built = (/** @type {string} */ tag, /** @type {string} */ head) => new RegExp(`^release asset: .* tag ${tag.replaceAll('.', '\\.')} commit ${head} `, 'm');
  const onPin = (/** @type {Record<string, string>} */ notes, manifest = RELEASE_MANIFEST) => commit(pin, { ...pinNotes, ...notes }, manifest);

  const goodFirst = onPin({ 'v1.0.1': goodNotes('v1.0.1') });
  const goodSecond = commit(goodFirst, { ...pinNotes, 'v1.0.1': goodNotes('v1.0.1'), 'v1.0.2': goodNotes('v1.0.2') });
  const twoGroups = trial(goodSecond, pin);
  assert.equal(twoGroups.status, 0, `two groups of good notes must pass: ${twoGroups.stdout}${twoGroups.stderr}`);
  for (const tag of ['v1.0.1', 'v1.0.2']) assert.match(twoGroups.stdout, built(tag, goodSecond), `${tag} must be trial-built at the tested commit`);

  for (const [tag, label] of [['v0.1.0', 'a missing Required settings line'], ['v0.1.1', 'a missing You can adopt section']]) {
    const tested = onPin({ [tag]: `${pinNotes[tag]}- Edited.\n` });
    const legacy = trial(tested, pin);
    assert.equal(legacy.status, 0, `an edited note still in the older format (${label}) must be excused: ${legacy.stdout}${legacy.stderr}`);
    assert.ok(legacy.stdout.split('\n').includes(legacyNotice(tag)), `the excuse must say so: ${legacy.stdout}`);
  }

  const deleted = trial(commit(pin, { 'v0.1.0': pinNotes['v0.1.0'], 'v0.1.1': pinNotes['v0.1.1'] }), pin);
  assert.equal(deleted.status, 0, `a deleted note owes no build: ${deleted.stdout}${deleted.stderr}`);
  assert.doesNotMatch(`${deleted.stdout}${deleted.stderr}`, /^release asset: /m, 'a deleted note must not be built');

  // new behaviour: only a v*.md file directly in the folder is trial-built, so any other file there owes no build.
  const beside = { draft: 'draft\n', README: 'readme\n', 'v1/v9.9.8': 'notes\n' };
  const besideGood = onPin({ 'v1.0.1': goodNotes('v1.0.1'), ...beside });
  const goodBeside = trial(besideGood, pin);
  assert.equal(goodBeside.status, 0, `a good note beside other files must pass: ${goodBeside.stdout}${goodBeside.stderr}`);
  assert.match(goodBeside.stdout, built('v1.0.1', besideGood), 'v1.0.1 must be trial-built at the tested commit');
  assert.doesNotMatch(`${goodBeside.stdout}${goodBeside.stderr}`, /draft|README/, 'a file beside a version note must owe no build');
  const malformedBeside = trial(onPin({ 'v1.0.1': malformedNotes('v1.0.1'), ...beside }), pin);
  assert.notEqual(malformedBeside.status, 0, `a malformed note beside other files must fail docs_check: ${malformedBeside.stdout}${malformedBeside.stderr}`);
  assert.ok(malformedBeside.stdout.includes('::error::The release builder refused docs/releases/v1.0.1.md'), `it must name the refused note: ${malformedBeside.stdout}`);

  const malformedFirst = onPin({ 'v1.0.1': malformedNotes('v1.0.1') });
  const good = onPin({ 'v1.0.1': goodNotes('v1.0.1') });
  /** @type {[string, string, string][]} the case, the tested commit and NOTES_BASE */
  const refusals = [
    ['a malformed note in the first of two groups', commit(malformedFirst, { ...pinNotes, 'v1.0.1': malformedNotes('v1.0.1'), 'v1.0.2': goodNotes('v1.0.2') }), pin],
    ['an added malformed note', malformedFirst, pin],
    ['a good note edited into a malformed one', onPin({ 'v0.2.0': malformedNotes('v0.2.0') }), pin],
    ['an older note edited under a manifest that is not JSON', onPin({ 'v0.1.0': `${pinNotes['v0.1.0']}- Edited.\n` }, 'not json\n'), pin],
    ['a note whose name is not a release tag', onPin({ vdraft: goodNotes('v9.9.9') }), pin],
    ['an empty NOTES_BASE', good, ''],
    ['a NOTES_BASE naming no commit', good, '1'.repeat(40)],
  ];
  for (const [label, tested, notesBase] of refusals) {
    const refused = trial(tested, notesBase);
    assert.notEqual(refused.status, 0, `${label} must fail docs_check: ${refused.stdout}${refused.stderr}`);
  }
});

// new behaviour: the excusal holds only for a note in the older prose format at both revisions, so a note converted to
// front matter that the builder refuses fails, even where its body still holds the older decisions heading.
test('ANTI-REGRESSION: docs_check refuses a note edited out of the older format that does not build', async (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  /** @type {[string, string][]} the case and the edited v0.1.1 note */
  const edits = [
    ['canonical front matter with no adoptable list', malformedNotes('v0.1.1')],
    ['front matter opened by a blank line above an older decisions section', `\n${goodNotes('v0.1.1')}\n## You must decide\n\n- Old decision.\n`],
  ];
  for (const [label, notes] of edits) {
    await t.test(label, () => {
      const refused = trial(commit(pin, { ...pinNotes, 'v0.1.1': notes }), pin);
      assert.notEqual(refused.status, 0, `${label} must fail docs_check: ${refused.stdout}${refused.stderr}`);
      assert.ok(refused.stdout.includes('::error::The release builder refused docs/releases/v0.1.1.md'), `${label} must name the refused note: ${refused.stdout}`);
    });
  }
});

// new behaviour: a note converted to padded front matter is no older prose note, so a refusal of it fails docs_check.
test('ANTI-REGRESSION: docs_check refuses an older note converted to front matter whose --- lines carry trailing spaces', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const padded = `${goodNotes('v0.1.1').replaceAll('---\n', '--- \n')}\n## You must decide\n\n- Old decision.\n`;
  const refused = trial(commit(pin, { ...pinNotes, 'v0.1.1': padded }), pin);
  assert.notEqual(refused.status, 0, `a padded front-matter note must fail docs_check: ${refused.stdout}${refused.stderr}`);
  assert.ok(refused.stdout.includes('::error::The release builder refused docs/releases/v0.1.1.md'), `it must name the refused note: ${refused.stdout}`);
});

// new behaviour: a note converted to front matter whose opener carries a language label is no older prose note, so a refusal of it fails docs_check.
test('ANTI-REGRESSION: docs_check refuses an older note converted to front matter whose opener carries a language label', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const labelled = `${goodNotes('v0.1.1').replace('---\n', '--- toml\n')}\n## You must decide\n\n- Old decision.\n`;
  const refused = trial(commit(pin, { ...pinNotes, 'v0.1.1': labelled }), pin);
  assert.notEqual(refused.status, 0, `a labelled front-matter opener must fail docs_check: ${refused.stdout}${refused.stderr}`);
  assert.ok(refused.stdout.includes('::error::The release builder refused docs/releases/v0.1.1.md'), `it must name the refused note: ${refused.stdout}`);
});

// existing behaviour: an older prose note edited to hold a --- rule stays an older prose note, so its refusal is excused.
test('ANTI-REGRESSION: docs_check excuses an older note edited to hold a --- rule', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const ruled = pinNotes['v0.1.0'].replace('## You must decide', '\n---\n\n## You must decide');
  const excused = trial(commit(pin, { ...pinNotes, 'v0.1.0': ruled }), pin);
  assert.equal(excused.status, 0, `an older note holding a --- rule must be excused: ${excused.stdout}${excused.stderr}`);
  assert.ok(excused.stdout.split('\n').includes('::notice::docs/releases/v0.1.0.md predates the current release-notes format, so it is not trial-built.'), `the excuse must say so: ${excused.stdout}`);
});

// existing behaviour: an older prose note edited to open with a rule of four or more hyphens stays an older prose note, so its refusal is excused.
test('ANTI-REGRESSION: docs_check excuses an older note edited to open with a rule of four or more hyphens', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const ruled = `----\n\n${pinNotes['v0.1.0']}`;
  const excused = trial(commit(pin, { ...pinNotes, 'v0.1.0': ruled }), pin);
  assert.equal(excused.status, 0, `an older note opening with a rule must be excused: ${excused.stdout}${excused.stderr}`);
  assert.ok(excused.stdout.split('\n').includes('::notice::docs/releases/v0.1.0.md predates the current release-notes format, so it is not trial-built.'), `the excuse must say so: ${excused.stdout}`);
});

// new behaviour: the excusal needs both copies in the older format, so a front-matter base never excuses an older tested copy.
test('ANTI-REGRESSION: docs_check refuses a front-matter note edited back to the older prose format', (t) => {
  const { pin, pinNotes, commit, trial } = releaseFixture(t);
  const reverted = trial(commit(pin, { ...pinNotes, 'v0.2.0': legacyNotes('v0.2.0') }), pin);
  assert.notEqual(reverted.status, 0, `a front-matter note edited back to the older prose format must fail docs_check: ${reverted.stdout}${reverted.stderr}`);
  assert.ok(reverted.stdout.includes('::error::The release builder refused docs/releases/v0.2.0.md'), `it must name the refused note: ${reverted.stdout}`);
});

function windowsTestFiles() {
  const step = Object.values(workflow.jobs).flatMap((lane) => lane.steps).find((step) => step.name === 'Run the hook tests');
  assert.ok(step.run.startsWith(HOOK_SUITE_PREFIX), 'the Windows step must run node --test through the run logger');
  assert.deepEqual(step.env, STRICT_RUN);
  const files = step.run.slice(HOOK_SUITE_PREFIX.length).trim().split(/\s+/);
  assert.ok(files.length > 0, 'the Windows step must list at least one test file');
  return files;
}

test('every test file the Windows hook step runs is itself inside the hooks pattern', () => {
  for (const file of windowsTestFiles()) {
    assert.match(classify([file]), /^hooks=true$/m, `${file} must reach the Windows hook lane`);
  }
});

test('ANTI-REGRESSION: each Windows hook test runs once on native Windows, in the hook step exactly when the existing-manual profile does not deliver it', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const manifest = JSON.parse(readFileSync(resolve(root, '.agents/factory-manifest.json'), 'utf8'));
  const listed = new Set(manifest.entries.map((entry) => entry.path));
  const existingManual = SAMPLES.find(({ name }) => name === 'existing-manual');
  assert.ok(existingManual, 'the existing-manual sample must exist');
  for (const name of [
    'checkout-context', 'child-dispatch-hook', 'codex-hook-adapters', 'codex-hooks-windows', 'handoff-check', 'lane-fabraik', 'posix-shell',
    'precommit', 'prepush', 'run-log', 'settings-policy', 'test-output-filter', 'unsafe-git', 'verify-green',
  ]) {
    const path = `scripts/lib/${name}.test.mjs`;
    const delivered = listed.has(path) && leftOutCause(existingManual, path) === null;
    assert.equal(windowsTestFiles().includes(path), !delivered, `${path} must run once on Windows: in the hook step or in the existing-manual install, not both or neither`);
  }
  assert.deepEqual(windowsTestFiles(), ['scripts/lib/child-dispatch-hook.test.mjs', 'scripts/lib/lane-fabraik.test.mjs']);
});

test('the Windows existing-manual sample hands its installed copy to the full child suite', async () => {
  const espree = await import('espree');
  /** @type {any} any because espree's typings do not describe the nodes this walk reads */
  const program = espree.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../integration/init-sample-existing-manual.test.mjs'), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
  const isCall = (node, callee) => node?.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === callee;
  const titled = (statement) => statement.type === 'ExpressionStatement' && isCall(statement.expression, 'test') && statement.expression.arguments[0]?.type === 'TemplateLiteral' && statement.expression.arguments[0].quasis[0].value.cooked.startsWith('installed factory: ');
  const tests = program.body.filter(titled);
  assert.equal(tests.length, 1, 'init-sample-existing-manual.test.mjs must hold one installed factory test');
  const declaresName = (node) => node.type === 'VariableDeclaration' && node.kind === 'const' && node.declarations.some((declaration) => declaration.id.type === 'Identifier' && declaration.id.name === 'name' && declaration.init?.type === 'Literal' && declaration.init.value === 'existing-manual');
  assert.ok(program.body.some(declaresName), 'init-sample-existing-manual.test.mjs must name its sample existing-manual');
  const [statement] = tests;
  const callbackNode = statement.expression.arguments[1];
  assert.ok(titled(statement) && statement.expression.arguments.length === 2 && callbackNode.type === 'ArrowFunctionExpression' && callbackNode.async && callbackNode.body.type === 'BlockStatement', 'the installed factory test must be one plain test call with an async callback');
  const callback = callbackNode.body.body;
  const topLevel = callback.flatMap((node, index) => node.type === 'ExpressionStatement' && isCall(node.expression, 'assertInstalledSuite') ? [index] : []);
  const count = (node) => {
    if (Array.isArray(node)) return node.reduce((sum, child) => sum + count(child), 0);
    if (node === null || typeof node !== 'object') return 0;
    return (isCall(node, 'assertInstalledSuite') ? 1 : 0) + Object.values(node).reduce((sum, child) => sum + count(child), 0);
  };
  assert.ok(topLevel.length === 1 && count(callback) === 1, 'the installed factory test must call assertInstalledSuite once, unconditionally');
  assert.deepEqual(callback[topLevel[0]].expression.arguments.map((arg) => arg.type === 'Identifier' ? arg.name : null), ['t', 'sample', 'name'], 'assertInstalledSuite must receive t, sample, name');
  const returns = (node) => {
    if (Array.isArray(node)) return node.some(returns);
    if (node === null || typeof node !== 'object') return false;
    if (node.type === 'ReturnStatement') return true;
    if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) return false;
    return Object.values(node).some(returns);
  };
  assert.equal(returns(callback.slice(0, topLevel[0])), false, 'no early return may precede assertInstalledSuite');
});

test('ANTI-REGRESSION: the Windows installed job runs the hook tests exactly when reach says the hooks are reached', () => {
  assert.equal(job('reach').outputs.hooks, '${{ steps.classify.outputs.hooks }}');
  for (const name of WINDOWS_INSTALLED_SHARDS) {
    const installed = job(name);
    const index = installed.steps.findIndex((step) => step.name === 'Run the hook tests');
    assert.notEqual(index, -1, `${name} must have a step named Run the hook tests`);
    assert.equal(installed.steps[index].if, "${{ !cancelled() && steps.short_temp.outcome == 'success' && needs.reach.outputs.hooks == 'true' && env.TEST_SHARD == '2/2' }}", name);
    assert.equal(installed.steps[index]['continue-on-error'], undefined, `${name}: a failing hook step must fail the job`);
    assert.equal(installed['continue-on-error'], undefined, `${name}: a failing shard must fail the job`);
    const suite = installed.steps.findIndex((step) => step.run === INSTALLED_SUITE.run);
    assert.notEqual(suite, -1, `${name} must run the installed suite`);
    assert.ok(index > suite, `${name}: the hook step must follow the installed suite`);
  }
});

test('ANTI-REGRESSION: the Windows installed job routes TEMP and TMP through an 8.3 short name before any test', () => {
  for (const name of WINDOWS_INSTALLED_SHARDS) {
    const installed = job(name);
    assert.equal(installed.env.FABRAIK_REQUIRE_8DOT3, '1', name);
    const shortTemps = installed.steps.filter((step) => step.id === 'short_temp');
    assert.equal(shortTemps.length, 1, `${name} must have exactly one step with id short_temp`);
    const [shortTemp] = shortTemps;
    assert.equal(shortTemp.name, 'Route the temporary folder through an 8.3 short name');
    assert.equal(shortTemp.shell, 'pwsh');
    assert.equal(shortTemp.if, undefined, `${name}: the short-path step must always run`);
    assert.equal(shortTemp['continue-on-error'], undefined, `${name}: a refused short path must fail the job`);
    const index = installed.steps.indexOf(shortTemp);
    const suite = installed.steps.findIndex((step) => step.run === INSTALLED_SUITE.run);
    assert.notEqual(suite, -1, `${name} must run the installed suite`);
    assert.ok(index < suite, `${name}: the short-path step must precede the installed suite`);
    for (const step of installed.steps.slice(index + 1)) {
      assert.ok(step.if === undefined || step.if.includes("steps.short_temp.outcome == 'success'"), `${name}: ${step.name} must not run after a refused short path`);
    }
  }
});

test('the Windows job shares the macOS job\'s steps and runs the hook step only when hooks are reached', () => {
  const macos = job('installed_macos_shard_1');
  const followUp = "${{ !cancelled() && steps.short_temp.outcome == 'success' && env.TEST_SHARD == '2/2' }}";
  for (const name of WINDOWS_INSTALLED_SHARDS) {
    const windows = job(name);
    assert.equal(windows.if, WINDOWS_SUITE, name);
    assert.equal(windows['runs-on'], NATIVE_WINDOWS_RUNNER, name);
    assert.equal(windows.strategy, undefined, name);
    assert.deepEqual([...windows.steps.slice(0, 3), windows.steps[4]], macos.steps.slice(0, 4), name);
    const [hookTests, staticChecks, staticCheckTests, capLock, shortNames, rollback, ...rest] = windows.steps.slice(5);
    assert.equal(hookTests.name, 'Run the hook tests');
    assert.equal(hookTests.if, "${{ !cancelled() && steps.short_temp.outcome == 'success' && needs.reach.outputs.hooks == 'true' && env.TEST_SHARD == '2/2' }}", name);
    assert.deepEqual(staticChecks, { name: 'Run the static checks', if: followUp, run: 'node scripts/static-checks.mjs' }, name);
    assert.deepEqual(staticCheckTests, {
      name: 'Run the static-check tests',
      if: followUp,
      run: 'node --test scripts/lib/static-checks.test.mjs',
    }, name);
    assert.deepEqual(capLock, {
      name: 'Run the cap lock tests',
      if: followUp,
      env: { RUN_LOG_TEMP: 'strict' },
      run: 'node scripts/run-log.mjs cap lock -- node --test --test-name-pattern="^cap lock: " scripts/lib/coordinator.test.mjs',
    }, name);
    assert.deepEqual(shortNames, {
      name: 'Run the short-name tests',
      if: followUp,
      env: { RUN_LOG_TEMP: 'strict' },
      run: 'node scripts/run-log.mjs short names -- node --test --test-name-pattern="^short name: " scripts/lib/fabraik-installation.test.mjs scripts/lib/fabraik-herdr-setup.test.mjs scripts/lib/coordinator.test.mjs',
    }, name);
    assert.deepEqual(rollback, {
      name: 'Run the activation rollback test',
      if: followUp,
      env: { RUN_LOG_TEMP: 'strict' },
      run: 'node scripts/run-log.mjs activation rollback -- node --test --test-name-pattern="^a failed activation leaves the prior tree$" scripts/lib/fabraik-installation.test.mjs',
    }, name);
    assert.deepEqual(rest, [], name);
  }
});

test('the installed factory matrix covers all platforms and sample shapes', () => {
  const shardEnv = (name) => ({
    PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    ...(LINUX_INSTALLED_SHARDS.includes(name) ? { INSTALLED_FILES: job(name).env.INSTALLED_FILES } : { TEST_SHARD: name.endsWith('_shard_1') ? '1/2' : '2/2' }),
  });
  for (const [names, timeout, runner] of /** @type {[string[], number | string, string][]} */ ([
    [LINUX_INSTALLED_SHARDS, 20, LINUX_RUNNER],
    [MACOS_INSTALLED_SHARDS, "${{ contains(needs.reach.outputs.macos_runner, 'macos-latest') && 35 || 20 }}", NATIVE_MACOS_RUNNER],
    [WINDOWS_INSTALLED_SHARDS, 30, NATIVE_WINDOWS_RUNNER],
  ])) {
    for (const name of names) {
      const installed = job(name);
      assert.equal(installed['timeout-minutes'], timeout, name);
      assert.equal(installed.needs, 'reach', `${name}: installed samples must use the validated runner selection`);
      assert.equal(installed['runs-on'], runner, `${name} must use the qualified Linux route or validated native route`);
      assert.equal(installed.strategy, undefined, name);
      const env = WINDOWS_INSTALLED_SHARDS.includes(name) ? { ...shardEnv(name), FABRAIK_REQUIRE_8DOT3: '1' } : shardEnv(name);
      assert.deepEqual(installed.env, env, name);
    }
  }
  for (const name of [...LINUX_INSTALLED_SHARDS, ...MACOS_INSTALLED_SHARDS]) {
    const [checkout, node, compose, installedSuite, ...rest] = job(name).steps;
    assert.equal(checkout.uses, 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1');
    assert.equal(checkout.with['persist-credentials'], false);
    assert.equal(node.uses, 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38');
    assert.equal(node.with['node-version'], '26.15.1');
    assert.deepEqual(compose, { run: 'node scripts/gates/candidate.mjs here' }, name);
    // No root package install: the installed path imports only node: built-ins and relative modules; the hook sample installs its own.
    assert.deepEqual(installedSuite, LINUX_INSTALLED_SHARDS.includes(name) ? LINUX_INSTALLED_SUITE : INSTALLED_SUITE, name);
    assert.deepEqual(rest, MACOS_INSTALLED_SHARDS.includes(name)
      ? [{ name: 'Run the static checks', if: "${{ !cancelled() && env.TEST_SHARD == '1/2' }}", run: 'node scripts/static-checks.mjs' }]
      : [], name);
  }
  const [checkout, node, compose, installedSuite] = job('installed_macos_shard_1').steps;
  for (const name of WINDOWS_INSTALLED_SHARDS) {
    const [windowsCheckout, windowsNode, windowsCompose, shortTemp, windowsSuite, hookTests] = job(name).steps;
    assert.equal(shortTemp.id, 'short_temp', name);
    assert.deepEqual([windowsCheckout, windowsNode, windowsCompose, windowsSuite], [checkout, node, compose, installedSuite], name);
    assert.equal(hookTests.name, 'Run the hook tests', name);
  }
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.test, 'npm run test:scripts');
  assert.equal(pkg.scripts['tree:lint'], 'eslint fabraik-run.mjs scripts .claude/hooks .codex/hooks docs-site .agents/herdr eslint.config.mjs && tsc && node scripts/static-checks.mjs');
  assert.equal(pkg.scripts['tree:test:scripts'], 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"');
  assert.equal(pkg.scripts['tree:test:installed'], 'node --test --test-concurrency=2 "scripts/integration/*.test.mjs"');
  for (const name of ['lint', 'lint:site', 'lint:docs', 'test:scripts', 'test:installed', 'docs:build', 'docs:preview']) {
    assert.equal(pkg.scripts[name], `node scripts/gates/candidate.mjs run ${name}`, name);
  }
  assert.deepEqual(SAMPLES.map(({ name }) => name), ['empty', 'existing-manual', 'claude-only', 'codex-only', 'both-greptile']);
  const [empty, existingManual, claudeOnly, codexOnly, bothGreptile] = SAMPLES;
  for (const sample of [empty, existingManual, bothGreptile]) {
    assert.deepEqual(sample.runtimes, ['claude', 'codex'], sample.name);
  }
  assert.deepEqual(claudeOnly.runtimes, ['claude']);
  assert.deepEqual(codexOnly.runtimes, ['codex']);
  assert.equal(existingManual.tracker, undefined, 'existing-manual uses the default GitHub Projects tracker');
  for (const sample of [empty, existingManual, claudeOnly, codexOnly]) {
    assert.equal(sample.greptile, false, sample.name);
    assert.equal(sample.herdr, false, sample.name);
  }
  assert.equal(bothGreptile.greptile, true);
  assert.equal(bothGreptile.herdr, true);
  assert.equal(empty.docsSite, 'local');
  assert.equal(existingManual.docsSite, undefined, 'existing-manual leaves the docs site off');
  assert.ok(SAMPLES.every((sample) => !Object.hasOwn(sample, 'workflowGuides')), 'no sample supplies the retired guide answer');
});

test('child suite timings read top-level tests in the TAP and spec reporter formats', () => {
  const tap = `TAP version 13
# Subtest: slow
    # Subtest: nested
    ok 1 - nested
      ---
      duration_ms: 900.5
      ...
ok 1 - slow
  ---
  duration_ms: 120.25
  type: 'test'
  ...
ok 2 - skipped # SKIP later
  ---
  duration_ms: 500
  ...
ok 3 - todo # TODO
  ---
  duration_ms: 400
  ...
not ok 4 - failed
  ---
  duration_ms: 3.75
  ...
1..4
# tests 4
# pass 1
`;
  assert.deepEqual(childSuiteTimings(tap), [{ title: 'slow', ms: 120.25 }, { title: 'failed', ms: 3.75 }]);
  const spec = `▶ top
  ✔ nested (900.5ms)
✔ top (120.25ms)
﹣ skipped (0.5ms) # later
✖ failed (3.75ms)
ℹ tests 4
ℹ pass 1

✖ failing tests:

✖ failed (4000ms)
`;
  assert.deepEqual(childSuiteTimings(spec), [
    { title: 'top', ms: 120.25 }, { title: 'failed', ms: 3.75 }, { title: 'skipped', ms: 0.5 },
  ]);
  assert.deepEqual(childSuiteTimings(''), []);
  const many = [...Array.from({ length: 25 }, (_, at) => `✔ test ${at + 1} (${at + 1}ms)`), 'ℹ tests 25'].join('\n');
  const slowest = childSuiteTimings(many);
  assert.equal(slowest.length, 20);
  assert.deepEqual(slowest[0], { title: 'test 25', ms: 25 });
  assert.deepEqual(slowest.at(-1), { title: 'test 6', ms: 6 });
});

// new behaviour: the import is dynamic so a missing export fails this test alone, not the whole file.
test('child suite outcomes keep the named top-level results', async () => {
  const wanted = (title) => title.startsWith('cap lock: ') || title === '929 refuses unverifiable Codex Herdr bind callbacks';
  const expected = [
    { title: 'cap lock: held', result: 'pass' },
    { title: 'cap lock: symlink', result: 'skip' },
    { title: 'cap lock: placeholder', result: 'todo' },
    { title: 'cap lock: a', result: 'todo' },
    { title: 'cap lock: b', result: 'skip' },
    { title: 'cap lock: c', result: 'todo' },
    { title: 'cap lock: e', result: 'todo' },
    { title: '929 refuses unverifiable Codex Herdr bind callbacks', result: 'pass' },
  ];
  const tap = `TAP version 13
# Subtest: cap lock: held
    # Subtest: nested
    ok 1 - nested
      ---
      duration_ms: 1.5
      ...
ok 1 - cap lock: held
  ---
  duration_ms: 12.5
  type: 'test'
  ...
ok 2 - cap lock: symlink # SKIP no symlinks
  ---
  duration_ms: 0.5
  ...
ok 3 - cap lock: placeholder # TODO
  ---
  duration_ms: 0.25
  type: 'test'
  ...
ok 4 - cap lock: a # TODO follow up
  ---
  duration_ms: 0.5
  ...
ok 5 - cap lock: b # SKIP TODO: add support
not ok 6 - cap lock: c # TODO
ok 7 - cap lock: e # TODO tune the retry (200ms)
ok 8 - 929 refuses unverifiable Codex Herdr bind callbacks
  ---
  duration_ms: 7.25
  ...
ok 9 - unrelated
  ---
  duration_ms: 3.75
  ...
1..9
# tests 9
# pass 3
`;
  assert.deepEqual(childSuiteOutcomes(tap, wanted), expected);
  const spec = `▶ cap lock: held
  ✔ nested (1.5ms)
✔ cap lock: held (12.5ms)
﹣ cap lock: symlink (0.5ms) # no symlinks
✔ cap lock: placeholder (0.142649ms) # TODO
✔ cap lock: a (0.526295ms) # follow up
﹣ cap lock: b (0.102635ms) # TODO: add support
⚠ cap lock: c (0.132401ms) # TODO
✔ 929 refuses unverifiable Codex Herdr bind callbacks (7.25ms)
✔ unrelated (3.75ms)
ℹ tests 8
ℹ pass 3
`;
  assert.throws(() => childSuiteOutcomes(spec, wanted), /child suite outcomes need TAP output/);
});

// Canonical-only (not delivered): one Git init, at most three staging calls and three npm launches, no dependencies.
test('installed suite selection preserves required platform execution', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'installed-suite-selection-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  mkdirSync(join(target, 'scripts/lib'), { recursive: true });
  const sentinel = join(target, 'executions');
  const child = join(target, 'scripts/lib/selection.test.mjs');
  const packagePath = join(target, 'package.json');
  const command = 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"';
  writeFileSync(packagePath, JSON.stringify({ scripts: { 'test:scripts': command } }));
  writeFileSync(sentinel, '');
  writeFileSync(child, `import { appendFileSync } from 'node:fs';
import { test } from 'node:test';
test('selection sentinel', () => appendFileSync('executions', 'run\\n'));
`);
  const gitConfig = join(target, 'gitconfig');
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1',
    npm_config_update_notifier: 'false', npm_config_logs_dir: join(target, 'npm-logs'),
  };
  delete env.NODE_TEST_CONTEXT;
  writeFileSync(gitConfig, '');
  const sample = { target, env };
  runSampleGit(sample, 'init', '--quiet', '--initial-branch=main');
  const diagnostics = [];
  const observer = { diagnostic(message) { diagnostics.push(message); t.diagnostic(message); } };
  assertInstalledSuite(observer, sample, 'existing-manual', 'win32');
  assert.equal(readFileSync(sentinel, 'utf8'), 'run\n', 'the retained manual child suite must execute once');
  assert.equal(diagnostics.length, 2);
  assert.equal(diagnostics[0], 'installed child suite existing-manual: {"tests":1,"pass":1,"fail":0,"skipped":0}');
  assert.match(diagnostics[1], /^installed child suite existing-manual slowest test 1: \d+ ms selection sentinel$/);

  diagnostics.length = 0;
  assertInstalledSuite(observer, sample, 'empty');
  const nativeOmission = { win32: 'Windows', darwin: 'macOS' }[process.platform];
  assert.equal(readFileSync(sentinel, 'utf8'), 'run\n'.repeat(nativeOmission ? 1 : 2), 'native default child executions');
  if (nativeOmission) assert.deepEqual(diagnostics, [`installed profile empty: full child suite omitted on ${nativeOmission}`]);
  else {
    assert.equal(diagnostics.length, 2);
    assert.equal(diagnostics[0], 'installed child suite empty: {"tests":1,"pass":1,"fail":0,"skipped":0}');
    assert.match(diagnostics[1], /^installed child suite empty slowest test 1: \d+ ms selection sentinel$/);
  }

  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  assert.ok(descriptor, 'process must expose a platform descriptor');
  assert.equal(descriptor.configurable, true, 'the platform override must be reversible');
  const noExecutionSample = {
    target,
    get env() { return assert.fail('probe sample attempted subprocess execution'); },
  };
  const beforeDefault = readFileSync(sentinel, 'utf8');
  for (const [platform, name, retained] of /** @type {[NodeJS.Platform, string, boolean][]} */ ([
    ['linux', 'empty', true],
    ['linux', 'existing-manual', true],
    ['linux', 'claude-only', true],
    ['linux', 'codex-only', true],
    ['linux', 'both-greptile', true],
    ['linux', 'upgrade-oldest-off', true],
    ['linux', 'upgrade-predecessor-home', true],
    ['darwin', 'empty', false],
    ['darwin', 'existing-manual', false],
    ['darwin', 'claude-only', false],
    ['darwin', 'codex-only', false],
    ['darwin', 'both-greptile', true],
    ['darwin', 'upgrade-oldest-off', false],
    ['darwin', 'upgrade-predecessor-home', false],
    ['win32', 'empty', false],
    ['win32', 'existing-manual', true],
    ['win32', 'claude-only', false],
    ['win32', 'codex-only', false],
    ['win32', 'both-greptile', false],
    ['win32', 'upgrade-oldest-off', false],
    ['win32', 'upgrade-predecessor-home', false],
  ])) {
    diagnostics.length = 0;
    if (retained) {
      assert.throws(() => assertInstalledSuite(observer, noExecutionSample, name, platform), {
        code: 'ERR_ASSERTION', message: 'probe sample attempted subprocess execution',
      }, `${platform} ${name} must enter child execution`);
    } else {
      assertInstalledSuite(observer, noExecutionSample, name, platform);
    }
    assert.deepEqual(diagnostics, retained ? []
      : [`installed profile ${name}: full child suite omitted on ${platform === 'win32' ? 'Windows' : 'macOS'}`]);
    assert.equal(readFileSync(sentinel, 'utf8'), beforeDefault, `${platform} ${name} probe must not launch a child`);
  }
  diagnostics.length = 0;
  try {
    Object.defineProperty(process, 'platform', { ...descriptor, value: 'win32' });
    assertInstalledSuite(observer, noExecutionSample, 'empty');
    assert.equal(readFileSync(sentinel, 'utf8'), beforeDefault);
    assert.deepEqual(diagnostics, ['installed profile empty: full child suite omitted on Windows']);
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(process, 'platform'), descriptor);
  diagnostics.length = 0;
  try {
    Object.defineProperty(process, 'platform', { ...descriptor, value: 'darwin' });
    assertInstalledSuite(observer, noExecutionSample, 'empty');
    assert.equal(readFileSync(sentinel, 'utf8'), beforeDefault);
    assert.deepEqual(diagnostics, ['installed profile empty: full child suite omitted on macOS']);
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(process, 'platform'), descriptor);

  writeFileSync(child, `import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { test } from 'node:test';
test('selection sentinel', () => {
  appendFileSync('executions', 'run\\n');
  assert.fail('intentional retained child failure');
});
`);
  assert.throws(() => assertInstalledSuite(observer, sample, 'existing-manual', 'win32'), /intentional retained child failure/);
  assert.equal(readFileSync(sentinel, 'utf8'), beforeDefault + 'run\n', 'the failing retained child must execute');

  writeFileSync(packagePath, '{');
  assert.throws(() => assertInstalledSuite(observer, sample, 'empty', 'win32'), SyntaxError);
  writeFileSync(packagePath, JSON.stringify({ scripts: { 'test:scripts': 'node --test "scripts/lib/*.test.mjs"' } }));
  assert.throws(() => assertInstalledSuite(observer, sample, 'empty', 'win32'), { code: 'ERR_ASSERTION', expected: command });
  assert.equal(readFileSync(sentinel, 'utf8'), beforeDefault + 'run\n', 'invalid packages must not execute');
});

// Copied from run-log.test.mjs: a test file cannot import another test file.
// Whether the pid has exited: gone from the process table, or on Linux a zombie its new parent has not reaped yet.
function exited(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH') return true;
    throw error;
  }
  if (process.platform !== 'linux') return false;
  let stat;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  } catch (error) {
    // A zombie reaped between the two checks leaves no file: the process has exited.
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return true;
    throw error;
  }
  return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z');
}

// True once the pid no longer runs, polling for up to five seconds so a killed process has time to leave the table.
function processGone(pid) {
  for (let waited = 0; !exited(pid); waited += 100) {
    if (waited >= 5000) return false;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  return true;
}

// Canonical-only (not delivered): one Git init, one staging call and one npm launch under run-log, no dependencies.
test('assertInstalledSuite ends a hung child suite and its test worker at the time limit and fails loudly', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'installed-suite-hang-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  mkdirSync(join(target, 'scripts/lib'), { recursive: true });
  writeFileSync(join(target, 'package.json'), JSON.stringify({
    scripts: { 'test:scripts': 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"' },
  }));
  writeFileSync(join(target, 'scripts/lib/hang.test.mjs'), `import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
test('hang', async () => {
  writeFileSync('worker.pid', String(process.pid));
  process.stdout.write('hang worker started before the limit\\n');
  await new Promise((done) => setTimeout(done, 60_000));
});
`);
  const gitConfig = join(target, 'gitconfig');
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1',
    npm_config_update_notifier: 'false', npm_config_logs_dir: join(target, 'npm-logs'),
  };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  writeFileSync(gitConfig, '');
  const sample = { target, env };
  runSampleGit(sample, 'init', '--quiet', '--initial-branch=main');
  const observer = { diagnostic(message) { t.diagnostic(message); } };
  assert.throws(() => assertInstalledSuite(observer, sample, 'existing-manual', 'win32', 10), (/** @type {Error} */ error) => {
    assert.match(error.message, /exit 124/);
    assert.match(error.message, /run-log: timed out after 10s; ended the command and the processes still under it/);
    assert.match(error.message, /hang worker started before the limit/);
    return true;
  });
  assert.ok(processGone(Number(readFileSync(join(target, 'worker.pid'), 'utf8'))), 'the hung test worker must have exited');
});

test("assertInstalledSuite gives a child suite with no limit of its own a limit below its installed lane's job limit", (t) => {
  const target = mkdtempSync(join(tmpdir(), 'installed-suite-default-limit-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  writeFileSync(join(target, 'package.json'), JSON.stringify({
    scripts: { 'test:scripts': 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"' },
  }));
  const calls = [];
  const realSpawnSync = childProcess.spawnSync;
  childProcess.spawnSync = /** @type {typeof realSpawnSync} */ (/** @type {unknown} */ ((command, args) => {
    calls.push([command, ...args]);
    return {
      status: 0, signal: null, stderr: '',
      stdout: 'TAP version 13\n# Subtest: stub\nok 1 - stub\n  ---\n  duration_ms: 1\n  ...\n1..1\n# tests 1\n# pass 1\n# fail 0\n# skipped 0\n',
    };
  }));
  syncBuiltinESMExports();
  try {
    const observer = { diagnostic(message) { t.diagnostic(message); } };
    assertInstalledSuite(observer, { target, env: {} }, 'existing-manual', 'win32');
  } finally {
    childProcess.spawnSync = realSpawnSync;
    syncBuiltinESMExports();
  }
  const limited = calls.find((call) => call.includes('--timeout'));
  assert.ok(limited, `the child suite must run under a limit: ${JSON.stringify(calls)}`);
  const seconds = Number(limited[limited.indexOf('--timeout') + 1]);
  assert.ok(seconds * 1000 > 0 && seconds * 1000 < (process.platform === 'win32' ? 30 : 20) * 60_000, `limit ${seconds}s must sit below the lane's job limit`);
});

test("assertInstalledSuite places the child suite's run folder beside a parent run folder, not inside it", (t) => {
  const base = mkdtempSync(join(tmpdir(), 'installed-suite-run-folder-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  writeFileSync(join(base, 'package.json'), JSON.stringify({
    scripts: { 'test:scripts': 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"' },
  }));
  /** @type {Array<{ command: string, args: string[], env: Record<string, string | undefined> }>} */
  const calls = [];
  const realSpawnSync = childProcess.spawnSync;
  childProcess.spawnSync = /** @type {typeof realSpawnSync} */ (/** @type {unknown} */ ((command, args, options) => {
    calls.push({ command, args, env: options.env });
    return {
      status: 0, signal: null, stderr: '',
      stdout: 'TAP version 13\n# Subtest: stub\nok 1 - stub\n  ---\n  duration_ms: 1\n  ...\n1..1\n# tests 1\n# pass 1\n# fail 0\n# skipped 0\n',
    };
  }));
  syncBuiltinESMExports();
  /** @param {string} temporary */
  const childTemporaryFolders = (temporary) => {
    calls.length = 0;
    const observer = { diagnostic(message) { t.diagnostic(message); } };
    assertInstalledSuite(observer, { target: base, env: { TMPDIR: temporary, TMP: temporary, TEMP: temporary } }, 'existing-manual', 'win32');
    const limited = calls.find((call) => call.args.includes('--timeout'));
    assert.ok(limited, `the child suite must run under a limit: ${JSON.stringify(calls)}`);
    return { TMPDIR: limited.env.TMPDIR, TMP: limited.env.TMP, TEMP: limited.env.TEMP };
  };
  try {
    const runFolder = join(base, 'fabraik-run-0123456789ab-AbCdEf');
    const beside = childTemporaryFolders(runFolder);
    for (const name of ['TMPDIR', 'TMP', 'TEMP']) {
      assert.equal(beside[name], base, `${name} must be the parent of the run folder ${runFolder}; received ${JSON.stringify(beside)}`);
    }
    const plain = join(base, 'plain-temp');
    const unchanged = childTemporaryFolders(plain);
    for (const name of ['TMPDIR', 'TMP', 'TEMP']) {
      assert.equal(unchanged[name], plain, `${name} must pass a plain temporary folder on unchanged; received ${JSON.stringify(unchanged)}`);
    }
  } finally {
    childProcess.spawnSync = realSpawnSync;
    syncBuiltinESMExports();
  }
});

test('ANTI-REGRESSION: no starter job or step masks a failure with continue-on-error, widens the token or persists credentials', () => {
  const starter = load(STARTER_WORKFLOW);
  assert.deepEqual(starter.permissions, { contents: 'read' }, 'starter workflow-level permissions');
  for (const [jobId, job] of Object.entries(starter.jobs)) {
    assert.equal('continue-on-error' in job, false, `starter job ${jobId} sets continue-on-error`);
    assert.equal('permissions' in job, false, `starter job ${jobId} declares its own permissions`);
    for (const [index, step] of job.steps.entries()) {
      const label = `starter job ${jobId} step ${index + 1} (${step.name ?? step.uses ?? step.run})`;
      assert.equal('continue-on-error' in step, false, `${label} sets continue-on-error`);
      if (String(step.uses ?? '').startsWith('actions/checkout@')) {
        assert.equal(step.with?.['persist-credentials'], false, `${label} does not set persist-credentials: false`);
      }
    }
  }
});

// new behaviour: the starter's reach judges a pull request to main with the installed engine scripts/lane.mjs and the lane
// policy on main, so the candidate never decides the fast path, and anything but an exact bound inert verdict keeps the suites.
test("ANTI-REGRESSION: the starter's inert fast path runs main's installed lane engine and reports inert only for a verdict that binds the pinned commits", (t) => {
  const laneStep = load(STARTER_WORKFLOW).jobs.reach?.steps.find((step) => step.id === 'lane');
  assert.ok(laneStep, "the starter's reach must judge the change with the lane engine on main");

  const fixture = laneFixture(t, { run: laneStep.run, engineDir: 'scripts' });
  const { base, noEngine, commitOn, mergeOnto } = fixture;
  const image = readFileSync(join(LANE_ROOT, 'docs/brand/favicon-dark-16.png'));
  const policy = JSON.parse(readFileSync(join(LANE_ROOT, '.agents/lane-policy.json'), 'utf8'));
  const widened = `${JSON.stringify({ ...policy, prose: [...policy.prose, 'scripts/'] }, null, 2)}\n`;
  const tightened = `${JSON.stringify({ ...policy, assets: [], prose: policy.prose.filter((path) => path !== 'docs/') }, null, 2)}\n`;

  const inertHead = commitOn(base, { 'docs/logo.png': image, 'docs/page.md': '# Page\n\nAn inert page.\n' });
  const inertMerge = mergeOnto(base, inertHead);
  const logoHead = commitOn(base, { 'docs/logo.png': image });
  const spoof = mergeOnto(base, commitOn(base, { 'scripts/lib/lane/classify.mjs': spoofedClassifier(), 'docs/logo.png': image }));
  const widenedPolicy = mergeOnto(base, commitOn(base, { '.agents/lane-policy.json': widened, 'scripts/notes.md': '# Notes\n' }));
  const malformedPolicy = mergeOnto(base, commitOn(base, { '.agents/lane-policy.json': '{ not json\n' }));
  const movedMain = commitOn(base, { 'docs/Logo.png': image });
  const collision = mergeOnto(movedMain, logoHead);
  const tightenedMain = commitOn(base, { '.agents/lane-policy.json': tightened });
  const advancedMain = commitOn(base, { 'docs/other.md': '# Other\n\nAn unrelated page.\n' });
  // The module makes a src/ engine unpack and run, so only the choice of engine path can refuse its inert verdict.
  const sourceOnlyMain = commitOn(noEngine, { 'src/scripts/lane.mjs': STUB_ENGINE, 'src/scripts/lib/stub.mjs': 'export {};\n' });
  const sourceOnlyMerge = mergeOnto(sourceOnlyMain, commitOn(sourceOnlyMain, { 'docs/logo.png': image }));
  // With no scripts/lib on main, the archive's pathspec fails while the engine file itself exists.
  const noLibMain = commitOn(noEngine, { 'scripts/lane.mjs': STUB_ENGINE });
  const noLibMerge = mergeOnto(noLibMain, commitOn(noLibMain, { 'docs/logo.png': image }));
  const stubMain = commitOn(base, { 'scripts/lane.mjs': STUB_ENGINE });
  const stubMerge = mergeOnto(stubMain, commitOn(stubMain, { 'docs/logo.png': image }));

  const pullRequest = { event: 'pull_request', baseRef: 'main' };
  const stub = (shape) => ({ main: stubMain, tested: stubMerge, ...pullRequest, env: { STUB_SHAPE: shape, STUB_OTHER: base } });
  /** @type {[string, Parameters<typeof fixture.lane>[0], string | null][]} the case, its round and the full reason, null for inert */
  const cases = [
    ['inert pull request', { main: base, tested: inertMerge, ...pullRequest }, null],
    ['a spoofed classifier', { main: base, tested: spoof, ...pullRequest }, NOT_INERT_VERDICT],
    ['a widened policy', { main: base, tested: widenedPolicy, ...pullRequest }, NOT_INERT_VERDICT],
    ['a malformed policy in the tested commit', { main: base, tested: malformedPolicy, ...pullRequest }, NOT_INERT_VERDICT],
    ['main advanced after the tested merge was built', { main: advancedMain, tested: inertMerge, ...pullRequest }, 'main moved after the tested merge was built'],
    ['main advanced and tightened its policy after the tested commit was built', { main: tightenedMain, tested: inertMerge, ...pullRequest }, 'main moved after the tested merge was built'],
    ['a collision with a divergent main', { main: movedMain, tested: collision, ...pullRequest }, NOT_INERT_VERDICT],
    ['a base other than main', { main: base, tested: inertMerge, event: 'pull_request', baseRef: 'job/other' }, 'the base is not main'],
    ['a checkout that is not MERGE_SHA', { main: base, tested: inertMerge, ...pullRequest, env: { MERGE_SHA: inertHead } }, 'the checkout is not the tested merge commit'],
    ['no origin/main', { main: null, tested: inertMerge, ...pullRequest }, 'the fetched main could not be read'],
    ['no engine on main', { main: noEngine, tested: inertMerge, ...pullRequest }, 'main holds no lane engine'],
    ['an engine only at src/ on main', { main: sourceOnlyMain, tested: sourceOnlyMerge, ...pullRequest }, 'main holds no lane engine'],
    ['a stub binding another head', stub('other-head'), NOT_INERT_VERDICT],
    ['a stub binding another main', stub('other-main'), NOT_INERT_VERDICT],
    ['a stub adding a top-level key', stub('extra-key'), NOT_INERT_VERDICT],
    ['a stub reporting route release-notes', stub('release-notes'), NOT_INERT_VERDICT],
    ['a stub reporting lane sign-off', stub('sign-off'), NOT_INERT_VERDICT],
    ['a stub binding a null policy', stub('null-policy'), NOT_INERT_VERDICT],
    ['a stub binding a policy that is not a hash', stub('policy-not-hash'), NOT_INERT_VERDICT],
    ['a stub reporting kind code', stub('kind-code'), NOT_INERT_VERDICT],
    ['a stub reporting no kinds', stub('empty-kinds'), NOT_INERT_VERDICT],
    ['a stub exiting 1', stub('exit-1'), 'the lane engine failed'],
    ['a stub printing no JSON', stub('not-json'), 'the verdict could not be read'],
    ['an engine on main with no scripts/lib to unpack', { main: noLibMain, tested: noLibMerge, ...pullRequest }, 'the lane engine could not be unpacked from main'],
  ];
  for (const [label, round, reason] of cases) {
    const result = fixture.lane(round);
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    assert.equal(result.written, reason === null ? 'suites=inert\n' : 'suites=full\n', `${label}: ${result.stdout}${result.stderr}`);
    const notice = reason === null ? INERT_DECISION : `::notice::The standard suite rules apply (${reason}).`;
    assert.ok(result.stdout.split('\n').includes(notice), `${label} must say ${notice}: ${result.stdout}`);
  }
});

// new behaviour: on an inert pull request the starter's required check stands on reach and the documentation check with the
// suites skipped; on every other ready pull request it stands on reach and the suites.
test("ANTI-REGRESSION: the starter's required test check passes the inert fast path only when reach and docs_check succeeded and quality was skipped", () => {
  const confirmation = load(STARTER_WORKFLOW).jobs.test.steps.find((step) => step.name === 'Confirm the suite passed');
  assert.ok(confirmation, "the starter's test job must confirm the suite passed");
  // Unlike confirmLanes, this runs the step as GitHub runs one that names no shell, `bash -e`; an undefined value leaves that variable unset.
  /** @param {Record<string, string | undefined>} row */
  const exitOf = (row) => spawnSync('bash', ['-e', '-c', confirmation.run], { env: { ...process.env, ...row }, encoding: 'utf8' }).status;
  const inert = { REACH: 'success', SUITES: 'inert', DOCS_CHECK: 'success', QUALITY: 'skipped' };
  const full = { REACH: 'success', SUITES: 'full', DOCS_CHECK: 'skipped', QUALITY: 'success' };
  /** @type {[string, Record<string, string | undefined>, boolean][]} the case, its job results and whether the check passes */
  const rows = [
    ['an inert pull request whose reach and documentation check succeeded with quality skipped', inert, true],
    ['a full pull request whose reach and quality succeeded', full, true],
    ['an inert pull request whose reach failed', { ...inert, REACH: 'failure' }, false],
    ['an inert pull request whose documentation check failed', { ...inert, DOCS_CHECK: 'failure' }, false],
    ['an inert pull request whose documentation check failed and quality succeeded', { ...inert, DOCS_CHECK: 'failure', QUALITY: 'success' }, false],
    ['an inert pull request whose quality ran', { ...inert, QUALITY: 'success' }, false],
    ['a full pull request whose quality failed', { ...full, QUALITY: 'failure' }, false],
    ['a full pull request whose reach failed', { ...full, REACH: 'failure' }, false],
    ['no suites output with quality skipped', { ...inert, SUITES: undefined }, false],
  ];
  for (const [label, row, passes] of rows) {
    const status = exitOf(row);
    if (passes) assert.equal(status, 0, `${label} must pass the required check`);
    else assert.notEqual(status, 0, `${label} must fail the required check`);
  }
});

// new behaviour: GitHub reports a skipped required job as success, so the starter's test job runs on always() after every
// job, and each suite job hangs off reach's verdict.
test('ANTI-REGRESSION: the starter wires reach, quality, docs_check and test so the required check never skips', () => {
  const { jobs } = load(STARTER_WORKFLOW);
  assert.deepEqual(jobs.test.needs, ['reach', 'quality', 'docs_check']);
  assert.deepEqual(Object.keys(jobs), ['reach', 'quality', 'docs_check', 'test']);
  const ready = 'github.event.pull_request.draft == false';
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([id, job]) => [id, job.if])), {
    reach: ready,
    quality: `${ready} && needs.reach.outputs.suites != 'inert'`,
    docs_check: `${ready} && needs.reach.outputs.suites == 'inert'`,
    test: '${{ always() }}',
  });
  assert.deepEqual(jobs.quality.needs, ['reach']);
  assert.deepEqual(jobs.docs_check.needs, ['reach']);
  assert.deepEqual(jobs.reach.outputs, { suites: '${{ steps.lane.outputs.suites }}' });
  assert.deepEqual(jobs.reach.steps.find((step) => step.uses?.startsWith('actions/checkout@'))?.with, { 'fetch-depth': 0, 'persist-credentials': false });
  assert.deepEqual(jobs.reach.steps.find((step) => step.id === 'lane')?.env, { BASE_REF: '${{ github.base_ref }}', MERGE_SHA: '${{ github.sha }}' });
  const qualitySteps = jobs.quality.steps;
  const checkout = qualitySteps.find((step) => step.uses?.startsWith('actions/checkout@'));
  const setupNode = qualitySteps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.ok(checkout && setupNode, "the starter's quality job must check out and set up Node");
  assert.deepEqual(jobs.docs_check.steps, [
    { uses: checkout.uses, with: { 'persist-credentials': false } },
    { uses: setupNode.uses, with: { 'node-version': setupNode.with['node-version'] } },
    { run: 'npm ci --ignore-scripts --no-audit --no-fund' },
    { run: 'npm run --ignore-scripts lint:docs' },
  ]);
  const confirmation = jobs.test.steps.find((step) => step.name === 'Confirm the suite passed');
  assert.equal(confirmation?.if, ready);
  assert.deepEqual(confirmation?.env, {
    REACH: '${{ needs.reach.result }}',
    SUITES: '${{ needs.reach.outputs.suites }}',
    QUALITY: '${{ needs.quality.result }}',
    DOCS_CHECK: '${{ needs.docs_check.result }}',
  });
});
