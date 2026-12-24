// settings-policy.test.mjs — the agent-shell permission policy in .claude/settings.json and .codex/hooks.json.
//
// The hook set covers the guards, owner menu and nonblocking dispatch recorder. Claude Code runs each from the
// job's workflow pin when FABRAIK_WORKFLOW_ROOT is set; Codex runs the root checkout's, which hand over to the
// pin Herdr's record of the job names. A widening lands red here instead of green (security review on #1122).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { posixShell } from './posix-shell.mjs';
import { presentRuntimes } from './runtimes.mjs';
import { repairWorkflowSnapshot } from './workflow-pin.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PRESENT = presentRuntimes(ROOT);
const without = (runtime) => !PRESENT.includes(runtime) && `the settings file names no ${runtime} runtime`;
const readJson = (path) => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
const RECORDER_COMMAND = 'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/record-factory-dispatch.mjs"';

test('the Claude hook set includes only the approved guards, menu and dispatch recorder', { skip: without('claude') }, () => {
  const settings = readJson('.claude/settings.json');
  const commands = (event, matcher) => (settings.hooks[event] ?? [])
    .filter((h) => (matcher === undefined ? h.matcher === undefined : h.matcher === matcher))
    .flatMap((h) => h.hooks.map((hook) => hook.command));
  // A blocking hook whose pinned file cannot run exits 2, so a pinned job never falls open.
  assert.deepEqual(commands('PreToolUse', 'Bash'), [
    'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/block-unsafe-git.mjs" || { s=$?; [ -z "$FABRAIK_WORKFLOW_ROOT" ] || exit 2; exit $s; }',
    'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/filter-test-output.mjs" || { s=$?; [ -z "$FABRAIK_WORKFLOW_ROOT" ] || exit 2; exit $s; }',
  ]);
  assert.deepEqual(commands('PreToolUse', 'Agent'), [
    'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/check-builder-handoff.mjs" || { s=$?; [ -z "$FABRAIK_WORKFLOW_ROOT" ] || exit 2; exit $s; }',
  ]);
  assert.deepEqual(commands('PreToolUse', '^(Agent|SendMessage)$'), [RECORDER_COMMAND]);
  assert.deepEqual(commands('Stop'), ['sh "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/verify-green.sh"']);
  // The menu hook waits for the owner's answer, so its timeout outlasts Claude Code's 600-second default.
  assert.deepEqual(settings.hooks.PermissionRequest, [{
    hooks: [{ type: 'command', command: 'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/owner-menu.mjs" || { s=$?; [ -z "$FABRAIK_WORKFLOW_ROOT" ] || exit 2; exit $s; }', timeout: 86400 }],
  }]);
  assert.deepEqual(commands('PostToolUse', 'AskUserQuestion|ExitPlanMode'), ['node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/owner-menu.mjs"']);
  assert.deepEqual(commands('PostToolUse', 'Agent'), [RECORDER_COMMAND]);
  assert.deepEqual(settings.hooks.PreToolUse.map((entry) => entry.matcher), ['Bash', 'Agent', '^(Agent|SendMessage)$']);
  assert.deepEqual(settings.hooks.PostToolUse.map((entry) => entry.matcher), ['AskUserQuestion|ExitPlanMode', 'Agent']);
  assert.deepEqual(Object.keys(settings.hooks).sort(), ['PermissionRequest', 'PostToolUse', 'PreToolUse', 'Stop']);
});

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

// Writes one stub per hook file under <dir>/<folder>/hooks, each in its hook's own language, printing
// `marker` (when given) and exiting `status`. `folder` is the runtime's own.
function writeHookStubs(dir, files, { folder = '.claude', marker = '', status }) {
  mkdirSync(join(dir, folder, 'hooks'), { recursive: true });
  for (const file of files) {
    const body = file.endsWith('.sh')
      ? `${marker ? `echo ${marker}\n` : ''}exit ${status}\n`
      : `${marker ? `console.log('${marker}');\n` : ''}process.exit(${status});\n`;
    writeFileSync(join(dir, folder, 'hooks', file), body);
  }
}

test("ANTI-REGRESSION: a pinned job's hooks ignore an updated main", { skip: without('claude') }, () => {
  const shell = posixShell();
  assert.ok(shell, 'a POSIX shell is required: install Git for Windows');
  const settings = readJson('.claude/settings.json');
  // The dispatch recorder observes only. The other PreToolUse and PermissionRequest hooks may block the call.
  const definitions = Object.entries(settings.hooks).flatMap(([event, entries]) => entries
    .flatMap((entry) => entry.hooks)
    .map((hook) => {
      const file = /\/\.claude\/hooks\/([\w.-]+)"/.exec(hook.command)?.[1];
      assert.ok(file, `no hook file in ${hook.command}`);
      const blocking = ['PreToolUse', 'PermissionRequest'].includes(event) && hook.command !== RECORDER_COMMAND;
      return { command: hook.command, file, blocking };
    }));
  const files = [...new Set(definitions.map((d) => d.file))];
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'pinned-hooks-'));
  try {
    // The root checkout's main has moved on: its guard prints v2 and blocks. The job's pin is a plain
    // copied directory, not a checkout, whose stubs pass.
    const root = join(scratch, 'root');
    mkdirSync(root);
    writeFileSync(join(root, 'README'), 'base\n');
    git(root, ['init', '-q', '-b', 'main']);
    git(root, ['add', '-A']);
    git(root, ['-c', 'user.email=test@test.dev', '-c', 'user.name=Test', 'commit', '-q', '-m', 'base']);
    const worktree = join(root, '.claude', 'worktrees', 'job');
    git(root, ['worktree', 'add', '-q', worktree, '-b', 'job']);
    writeHookStubs(root, files, { marker: 'v2', status: 2 });
    const pin = join(scratch, 'pin');
    writeHookStubs(pin, files, { status: 0 });

    const run = (command, pinned) => {
      // The runner's own pin, if any, must not leak into the unset cases.
      const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'FABRAIK_WORKFLOW_ROOT'));
      const env = { ...inherited, CLAUDE_PROJECT_DIR: root, ...(pinned ? { FABRAIK_WORKFLOW_ROOT: pin } : {}) };
      return spawnSync(shell, ['-c', command], { cwd: worktree, encoding: 'utf8', input: '{}', env });
    };

    for (const { command } of definitions) {
      const pinned = run(command, true);
      assert.equal(pinned.status, 0, `pinned: ${command}\n${pinned.stderr}`);
      assert.doesNotMatch(pinned.stdout, /v2/, `pinned: ${command} ran the root checkout's file`);
      const unset = run(command, false);
      assert.equal(unset.status, 2, `unset: ${command}\n${unset.stderr}`);
      assert.match(unset.stdout, /v2/, `unset: ${command} did not run the root checkout's file`);
    }

    const blocking = definitions.filter((d) => d.blocking);
    assert.deepEqual(blocking.map((d) => d.file), ['block-unsafe-git.mjs', 'filter-test-output.mjs', 'check-builder-handoff.mjs', 'owner-menu.mjs']);
    for (const file of files) rmSync(join(pin, '.claude', 'hooks', file));
    for (const { command } of blocking) {
      const r = run(command, true);
      assert.equal(r.status, 2, `pin stub absent: ${command}\n${r.stderr}`);
    }
    for (const file of files) rmSync(join(root, '.claude', 'hooks', file));
    for (const { command } of blocking) {
      const r = run(command, false);
      assert.equal(r.status, 1, `unset, root guard absent: ${command}\n${r.stderr}`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

const CODEX_PINS = without('codex') || (process.platform !== 'linux' && 'Codex jobs are pinned on Linux only');
const TERMINAL = 't14g';
const CODEX_FILES = ['block-unsafe-git.mjs', 'check-builder-handoff.mjs', 'owner-menu.mjs', 'record-factory-dispatch.mjs', 'verify-green.sh'];
const PIN_REFUSED = /^Blocked: this Codex job's workflow version could not be verified: .+\. Retry once Herdr answers, or resume the job through the coordinator\.\n$/;

// The launch Herdr records for a pinned Codex job: a Home's names its repository and workflow root, a standalone one's
// only the root.
const codexLaunch = ({ claim, home = false }) => ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z', 'PRE_APPROVED_RUN_CARD=7',
  ...(home ? ['PRE_APPROVED_RUN_REPO=R_1'] : []), 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${claim}`,
  'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'fixture job'];

// A root checkout whose main has moved on to the real hooks and the modules they load. `version` commits one older
// workflow, whose stub hooks print `marker`, and writes its snapshot; `update` then installs the real files. With
// `brokenRoot`, the snapshot holds the real files instead, and the updated root's hook adapter throws as it loads. `start`
// runs one registered command on `call` under a stand-in `hc` answering `answer`; `run` returns what ran and
// whether Herdr was asked for the terminal. A stand-in `herdr-app` always fails, so no run reaches the real Herdr.
function codexPinFixture(t, { brokenRoot = false } = {}) {
  const shell = posixShell();
  assert.ok(shell, 'a POSIX shell is required');
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'pinned-codex-hooks-'));
  t.after(() => {
    spawnSync('chmod', ['-R', 'u+w', dir]); // a snapshot is read-only
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, 'root');
  const job = join(dir, 'job');
  const bin = join(dir, 'bin');
  const calls = join(bin, 'hc-calls');
  const reply = join(bin, 'hc-reply');
  for (const path of [root, bin, join(dir, 'home')]) mkdirSync(path);
  writeFileSync(join(bin, 'hc'), `#!/bin/sh\necho "$*" >> '${calls}'\ncat '${reply}'\n`, { mode: 0o755 });
  writeFileSync(join(bin, 'herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  git(root, ['init', '-q', '-b', 'main']);
  const commit = (message) => {
    git(root, ['add', '-A']);
    git(root, ['-c', 'user.email=test@test.dev', '-c', 'user.name=Test', 'commit', '-q', '-m', message]);
    return git(root, ['rev-parse', 'HEAD']);
  };
  const installReal = () => {
    cpSync(join(ROOT, '.codex', 'hooks'), join(root, '.codex', 'hooks'), { recursive: true });
    cpSync(join(ROOT, 'scripts', 'lib'), join(root, 'scripts', 'lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  };
  const version = (marker) => {
    if (brokenRoot) {
      installReal();
    } else {
      writeHookStubs(root, CODEX_FILES, { folder: '.codex', marker, status: 0 });
      mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'lib', 'workflow-capabilities.json'), JSON.stringify({ capabilities: ['codex-hook-dispatch'] }));
    }
    const id = commit(marker);
    const log = t.mock.method(console, 'log', () => {});
    try {
      repairWorkflowSnapshot({ cwd: root, commit: id });
    } finally {
      log.mock.restore();
    }
    return { id, path: join(root, '.git', 'fabraik-workflow', id) };
  };
  const update = () => {
    installReal();
    // Appended, so every import of the module still links and only loading it throws.
    if (brokenRoot) appendFileSync(join(root, 'scripts', 'lib', 'codex-hook-adapters.mjs'), "\nthrow new Error('the fixture adapter does not load');\n");
    commit('updated main');
    git(root, ['worktree', 'add', '-q', job, '-b', 'job/7']);
  };
  const terminal = ({ argv, labels }) => ({
    address: TERMINAL, state: 'live', cwd: root, created_ms: 1795090122648, parent: 't9y', pid: 2147483647, argv, labels,
    foreground: { name: 'codex', pid: 2147483647, cwd: root, argv: ['codex'] },
  });
  // The runner may itself be a Herdr job, so none of its marks reach a hook.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:HC_|FABRAIK_|PRE_APPROVED_RUN_|CODEX_)/.test(name)));
  const start = (command, { answer, marks, cwd = job, call = { tool_name: 'Bash', tool_input: { command: 'git status' } } }) => {
    rmSync(calls, { force: true });
    writeFileSync(reply, JSON.stringify(answer));
    const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_use_id: 'tool-25', cwd,
      session_id: '123e4567-e89b-42d3-a456-426614174000', ...call });
    const { status, stdout, stderr } = spawnSync(shell, ['-c', command], { cwd, encoding: 'utf8', input, env: {
      ...inherited, HOME: join(dir, 'home'), XDG_STATE_HOME: join(dir, 'home'), CODEX_HOME: join(dir, 'home'),
      PATH: `${bin}${delimiter}${process.env.PATH}`, HC_TERMINAL_ID: TERMINAL, ...marks,
    } });
    return { status, stdout, stderr };
  };
  const run = (command, options) => {
    const { status, stdout, stderr } = start(command, options);
    let ran = `exit ${status}: ${stdout}${stderr}`;
    if (status === 2 && stdout === '' && PIN_REFUSED.test(stderr)) ran = 'refused';
    else if (status === 0 && stderr === '') ran = stdout === '' ? 'root code' : stdout.trim();
    const asked = existsSync(calls) && readFileSync(calls, 'utf8').split('\n').includes(`get ${TERMINAL} --json`);
    return `${ran}, Herdr ${asked ? 'asked' : 'not asked'}`;
  };
  return { root, version, update, terminal, start, run };
}

const JOB_LABELS = { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-04T12:00:00Z' };

// Every distinct command .codex/hooks.json registers, with its hook file.
const codexCommands = () => [...new Set(Object.values(readJson('.codex/hooks.json').hooks).flat()
  .flatMap((entry) => entry.hooks)
  .map(({ command }) => command))]
  .map((command) => {
    const file = /\/\.codex\/hooks\/([\w.-]+)"/.exec(command)?.[1];
    assert.ok(file, `no hook file in ${command}`);
    return { file, command };
  });

// new behaviour. Oracle: the pinned commit's stub hooks print `pinned`; the root's real hooks never do.
// Cost: one repository, one snapshot and twenty hook starts, no network.
test("ANTI-REGRESSION: a pinned Codex job's hooks ignore an updated main", { skip: CODEX_PINS }, (t) => {
  const { root, version, update, terminal, run } = codexPinFixture(t);
  const pin = version('pinned');
  update();
  const commands = codexCommands();
  assert.deepEqual([...new Set(commands.map(({ file }) => file))].sort(), CODEX_FILES);
  const others = [];
  const check = (launch, answer, cwd) => {
    for (const [environment, marks] of [
      ['its root in the environment', { FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pin.path }],
      ['its root dropped from the environment', { FABRAIK_COORDINATED_JOB: '1' }],
    ]) {
      for (const { file, command } of commands) {
        const outcome = run(command, { answer, marks, cwd });
        if (outcome !== 'pinned, Herdr asked') others.push(`${launch}, ${environment}, ${file}: ${outcome}`);
      }
    }
  };
  const labels = { ...JOB_LABELS, 'fabraik.workflow': pin.id };
  check('standalone', terminal({ argv: codexLaunch({ claim: pin.path }), labels }), undefined);
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  check('Home', terminal({ argv: codexLaunch({ claim: pin.path, home: true }), labels: { ...labels, 'fabraik.repository': 'R_1' } }), root);
  assert.deepEqual(others, []);
});

// new behaviour. Oracle: the blocking table of card #25, written out per hook file.
// Cost: one repository, one snapshot and ten hook starts, no network.
test('ANTI-REGRESSION: 25 a Codex job whose snapshot is changed or missing is refused by its guards and Stop, and its observers stay open', { skip: CODEX_PINS }, (t) => {
  const { version, update, terminal, run } = codexPinFixture(t);
  const pin = version('pinned');
  update();
  const commands = new Map(codexCommands().map(({ file, command }) => [file, command]));
  const answer = terminal({ argv: codexLaunch({ claim: pin.path }), labels: { ...JOB_LABELS, 'fabraik.workflow': pin.id } });
  const marks = { FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pin.path };
  const outcomes = () => Object.fromEntries(CODEX_FILES.map((file) => [file, run(commands.get(file), { answer, marks })]));

  const guard = join(pin.path, '.codex', 'hooks', 'block-unsafe-git.mjs');
  chmodSync(guard, 0o644);
  appendFileSync(guard, '// changed\n');
  const changed = outcomes();
  spawnSync('chmod', ['-R', 'u+w', pin.path]);
  rmSync(pin.path, { recursive: true });
  const missing = outcomes();
  const expected = {
    'block-unsafe-git.mjs': 'refused, Herdr asked',
    'check-builder-handoff.mjs': 'refused, Herdr asked',
    'verify-green.sh': 'refused, Herdr asked',
    'owner-menu.mjs': 'root code, Herdr asked', // exit 0 in silence
    'record-factory-dispatch.mjs': 'exit 0: Child dispatch archive gap (unavailable).\n, Herdr asked',
  };
  assert.deepEqual({ changed, missing }, { changed: expected, missing: expected });
});

// new behaviour. Oracle: the refusals card #606's plan fixes, and the read-only seat's refusal copied out from the guard's
// source. The root's hook adapter throws as it loads, so an answer from a guard rule can only be the snapshot's.
// Cost: one repository, one snapshot of the real files and seven hook starts, no network.
test("ANTI-REGRESSION: 606 a direct reviewer's registered hooks run their snapshot's guards when the root's guard modules cannot load", { skip: CODEX_PINS }, (t) => {
  const { version, update, start } = codexPinFixture(t, { brokenRoot: true });
  const pin = version('real');
  update();
  const commands = new Map(codexCommands().map(({ file, command }) => [file, command]));
  // A direct launch clears the terminal identity, and neither session here has one.
  const unmarked = { HC_TERMINAL_ID: undefined };
  const reviewer = { ...unmarked, FABRAIK_SEAT_ROLE: 'reviewer', FABRAIK_CODEX_DIRECT_REVIEWER: '1', FABRAIK_REVIEW_WORKFLOW_ROOT: pin.path };
  const spawnOracle = { tool_name: 'spawn_agent', tool_input: { agent_type: 'oracle' } };
  const push = { tool_name: 'Bash', tool_input: { command: 'git push origin job/7' } };
  const hook = (file, marks, call) => start(commands.get(file), { answer: null, marks, call });
  const handoffOnSnapshot = () => {
    const outcome = hook('check-builder-handoff.mjs', reviewer, spawnOracle);
    return outcome.status === 2 && outcome.stdout === '' && PIN_REFUSED.test(outcome.stderr) ? 'version refused' : outcome;
  };

  /** @type {Record<string, unknown>} */
  const observed = {
    'reviewer, handoff guard': hook('check-builder-handoff.mjs', reviewer, spawnOracle),
    'reviewer, Bash guard': hook('block-unsafe-git.mjs', reviewer, push),
    'reviewer, owner menu': hook('owner-menu.mjs', reviewer, { tool_name: 'request_user_input', tool_input: { questions: [] } }),
    'unmarked, Bash guard': hook('block-unsafe-git.mjs', unmarked, push),
    'unmarked, handoff guard': hook('check-builder-handoff.mjs', unmarked, spawnOracle),
  };
  const changed = join(pin.path, '.codex', 'hooks', 'block-unsafe-git.mjs');
  chmodSync(changed, 0o644);
  appendFileSync(changed, '// changed\n');
  observed['reviewer, handoff guard, snapshot changed'] = handoffOnSnapshot();
  spawnSync('chmod', ['-R', 'u+w', pin.path]);
  rmSync(pin.path, { recursive: true });
  observed['reviewer, handoff guard, snapshot missing'] = handoffOnSnapshot();

  const refused = (stderr) => ({ status: 2, stdout: '', stderr });
  const notLoaded = refused("Blocked: the guard's modules could not be loaded: the fixture adapter does not load.\n");
  assert.deepEqual(observed, {
    'reviewer, handoff guard': refused('Blocked: reviewer may start only explorer helpers.\n'),
    'reviewer, Bash guard': refused('Blocked: a read-only seat launch, marked FABRAIK_SEAT_ROLE, publishes, claims, starts and branches nothing (AGENTS.md guarantee 1).'
      + " Guards Codex's tool calls only; run it in your own terminal if you truly need it.\n"),
    'reviewer, owner menu': { status: 0, stdout: '', stderr: '' },
    'unmarked, Bash guard': notLoaded,
    'unmarked, handoff guard': notLoaded,
    'reviewer, handoff guard, snapshot changed': 'version refused',
    'reviewer, handoff guard, snapshot missing': 'version refused',
  });
});

test('the Codex hook set is exact and cannot be widened or deleted silently', { skip: without('codex') }, () => {
  const HANDOFF_HOOK = {
    type: 'command',
    command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/check-builder-handoff.mjs"',
    commandWindows: '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); if (-not $r) { $r = \'.\' }; $h = "$r/.codex/hooks/check-builder-handoff.mjs"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE',
  };
  assert.deepEqual(readJson('.codex/hooks.json'), {
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash',
          hooks: [{
            type: 'command',
            command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/block-unsafe-git.mjs"',
            commandWindows: '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); if (-not $r) { $r = \'.\' }; $h = "$r/.codex/hooks/block-unsafe-git.mjs"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE',
          }],
        },
        { hooks: [{ ...HANDOFF_HOOK, onFailure: 'block' }] },
        {
          matcher: '^request_user_input$',
          hooks: [{
            type: 'command',
            command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/owner-menu.mjs"',
            commandWindows: '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); if (-not $r) { $r = \'.\' }; $h = "$r/.codex/hooks/owner-menu.mjs"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE',
            timeout: 86400,
          }],
        },
      ],
      // The dispatch recorder observes a send Codex already accepted, on the three tools that hand a child its assignment.
      PostToolUse: [{
        matcher: '^(collaborationspawn_agent|collaborationfollowup_task|collaborationsend_message)$',
        hooks: [{
          type: 'command',
          command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/record-factory-dispatch.mjs"',
          commandWindows: '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); if (-not $r) { $r = \'.\' }; $h = "$r/.codex/hooks/record-factory-dispatch.mjs"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE',
        }],
      }],
      SubagentStart: [{ hooks: [{ ...HANDOFF_HOOK, additionalContextLimit: 0 }] }],
      Stop: [{
        hooks: [{
          type: 'command',
          command: 'sh "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/verify-green.sh"',
          commandWindows: '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); if (-not $r) { $r = \'.\' }; $h = "$r/.codex/hooks/verify-green.mjs"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE',
        }],
      }],
    },
  });
});
