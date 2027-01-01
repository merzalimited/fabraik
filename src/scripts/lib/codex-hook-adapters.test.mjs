// codex-hook-adapters.test.mjs — the Codex payload adapters both Codex hooks depend on, and the builder
// handoff guard.
//
// Representative cases run the hook itself, since the hook's exit status, stdout and stderr are what Codex reads;
// other handoff guard cases call codexHandoffHook in process against real scratch repositories.
// Recurring cost: 17 hook runs, each a Node start; 182 in-process guard calls, at most 181 on one platform; at most 34
// `git worktree list` runs and one Node start standing in for git; at most 13 scratch repositories with one empty
// commit each, five of them with a second worktree; one directory fixture for the delivery cwd check;
// one copy of the node binary on Windows only. The Linux Herdr binding test adds one scratch repository,
// three settings snapshots and bounded read stand-ins. The enrolled Home job tests add 35 binds and two guarded
// command proofs, each with its own Home and product scratch repository and the same stand-ins, one with a third
// unadmitted clone; the Codex process behind each is a stand-in for its /proc reads, never a process. The version 2
// record test adds one scratch repository and five record reads. The standalone delivery test adds one bind and eleven
// binding reads over one scratch repository. Codex installs only.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { chmodSync, closeSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindCodexHerdrJob, checkedDeliveryCwd, codexCommandForGuard, codexCwdForGuard, codexHandoffHook } from './codex-hook-adapters.mjs';
import * as adapters from './codex-hook-adapters.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { parseJobHistory } from './job-history.mjs';
import { SETTINGS_PATH, treeSettings } from './runtimes.mjs';
import { worklogFileName } from '../run-log.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HOOK = resolve(ROOT, '.codex/hooks/check-builder-handoff.mjs');

const SESSION = 'session-558';
const AGENT = 'agent-558';
// Stands in for the encrypted dispatch message, so a passing case proves the message is never read.
const OPAQUE = 'gAAAAA' + 'A'.repeat(100);

const UNBOUND = 'no builder handoff is bound to this builder thread: stop and report that the coordinator must dispatch it through .agents/templates/builder-handoff.md';
const UNBOUND_NOTICE = 'No builder handoff is bound to this builder thread, so every tool call will be refused: stop and report that the coordinator must dispatch it through .agents/templates/builder-handoff.md.\n';
const BOUND = 'Your builder handoff, checked against .agents/templates/builder-handoff.md and bound to this builder thread:\n\n';
const NO_SOURCE = (task) => `a Codex builder dispatch needs its filled handoff saved as .claude/worklog/handoffs/${task}.md in the job worktree, as .agents/templates/builder-handoff.md says`;
const BAD_TASK = "a Codex builder dispatch needs a task_name of letters, digits, '-' and '_' only";
const BAD_IDS = "the builder handoff guard needs a session_id and agent_id of letters, digits, '-' and '_' only";
const AMBIGUOUS = (task, paths) => `the builder handoff .claude/worklog/handoffs/${task}.md is saved in more than one worktree: ${paths}`;
const PENDING = (path) => `an earlier builder dispatch in this session has not started its builder: remove ${path} if that dispatch failed`;
const UNREADABLE = 'agent handoff payload is unreadable';
const MISSING_DIRECTORY_REASON = "builder handoff requires exactly one non-empty 'Working directory:' line, with its value on the same line: fill .agents/templates/builder-handoff.md instead of hand-writing the handoff";

// A minimal passing handoff; handoff-check.test.mjs owns the checker's own cases.
const HANDOFF = [
  'Slice: Codex handoff fixture',
  'Claim: a builder thread acts on this handoff',
  'Construction mode: evidence-required',
  'Working directory: /tmp/job-558',
  'Focused verification command: node --test scripts/lib/example.test.mjs',
  'Stop condition: the focused test passes',
].join('\n') + '\n';
const HANDOFF_NO_DIRECTORY = HANDOFF.replace('Working directory: /tmp/job-558\n', '');

const R = (reason) => ({ status: 2, stdout: '', stderr: `Blocked: ${reason}.\n` });
const OK = { status: 0, stdout: '', stderr: '' };
const NOTE = { status: 0, stdout: UNBOUND_NOTICE, stderr: '' };
const BOUND_RESULT = { status: 0, stdout: BOUND + HANDOFF, stderr: '' };

const FIXTURE_ENV = {
  ...gitEnvironment(),
  GIT_AUTHOR_NAME: 'Codex Handoff Test',
  GIT_COMMITTER_NAME: 'Codex Handoff Test',
  GIT_AUTHOR_EMAIL: 'codex-handoff-test@workflow.invalid',
  GIT_COMMITTER_EMAIL: 'codex-handoff-test@workflow.invalid',
};
// A job's own launch marks are never the fixture's: the handoff guard reads them to choose its worktree lookup.
for (const name of ['PRE_APPROVED_RUN_CARD', 'PRE_APPROVED_RUN_REPO', 'FABRAIK_WORKFLOW_ROOT', 'FABRAIK_COORDINATED_JOB', 'HC_TERMINAL_ID']) delete FIXTURE_ENV[name];

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: FIXTURE_ENV });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

function makeRepo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'codex-handoff-')));
  git(root, ['init', '-q', 'repo']);
  const repo = join(root, 'repo');
  git(repo, ['-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'base']);
  return { root, repo };
}

// Git's own spelling of a worktree path, as `git worktree list` prints it.
const top = (dir) => git(dir, ['rev-parse', '--show-toplevel']).trim();
const rec = (worktree, ...parts) => join(worktree, '.claude', 'worklog', 'handoffs', ...parts);
const save = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const runHook = (repo, input, env = /** @type {NodeJS.ProcessEnv} */ (FIXTURE_ENV)) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [HOOK], {
    cwd: repo,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env,
  });
  return { status, stdout, stderr };
};

// The guard's logic in process, with the fixture's git environment.
const direct = (input, options = {}) => codexHandoffHook(typeof input === 'string' ? input : JSON.stringify(input), { env: FIXTURE_ENV, ...options });

const spawnCall = (repo, task, extra = {}) => ({
  session_id: SESSION,
  cwd: repo,
  hook_event_name: 'PreToolUse',
  tool_name: 'collaborationspawn_agent',
  tool_input: { agent_type: 'builder', task_name: task, message: OPAQUE },
  ...extra,
});
const start = (repo, seat = 'builder', extra = {}) => ({
  session_id: SESSION,
  cwd: repo,
  hook_event_name: 'SubagentStart',
  agent_type: seat,
  agent_id: AGENT,
  ...extra,
});
const call = (repo, seat = 'builder', tool = 'Bash', extra = {}) => ({
  ...start(repo, seat),
  hook_event_name: 'PreToolUse',
  tool_name: tool,
  tool_input: { cmd: 'touch probe.txt' },
  ...extra,
});

// A run-log receipt line exactly as scripts/run-log.mjs writes it for a failing command.
const receiptLine = (argv) => `- 2026-11-22T10:00:00.000Z | red | \`${JSON.stringify(argv)}\` | exit 1 | completed=2026-11-22T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | scope=root | head=abc1234 tree=clean diff=none`;

// One repository for tests that write no record.
let shared;
before(() => {
  shared = makeRepo();
});
after(() => {
  rmSync(shared.root, { recursive: true, force: true, maxRetries: 10 });
});

// Every other test builds its own repository, removed when the test ends. Windows can briefly refuse to remove a
// folder a finished hook process used, so each removal retries.
function freshRepo(t) {
  const made = makeRepo();
  t.after(() => rmSync(made.root, { recursive: true, force: true, maxRetries: 10 }));
  return made;
}

test('codexCommandForGuard prefers cmd, falls back to command, else empty', () => {
  assert.equal(codexCommandForGuard({ cmd: 'git push --force' }), 'git push --force');
  assert.equal(codexCommandForGuard({ command: 'git status' }), 'git status');
  assert.equal(codexCommandForGuard({ cmd: 'a', command: 'b' }), 'a');
  assert.equal(codexCommandForGuard({}), '');
  assert.equal(codexCommandForGuard(null), '');
});

test('codexCwdForGuard prefers the command workdir, falls back to the session cwd, else empty', () => {
  assert.equal(codexCwdForGuard({ cwd: '/repo', tool_input: { workdir: '/repo/.claude/worktrees/1' } }), '/repo/.claude/worktrees/1');
  assert.equal(codexCwdForGuard({ cwd: '/repo', tool_input: { cmd: 'git status' } }), '/repo');
  assert.equal(codexCwdForGuard({}), '');
  assert.equal(codexCwdForGuard(null), '');
});

// new behaviour
test('1127 verifies both installed runtimes before binding a Codex child', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const { root: dir, repo: root } = freshRepo(t);
  const origin = 'https://github.com/o/fixture.git';
  git(root, ['remote', 'add', 'origin', origin]);
  mkdirSync(join(root, '.agents'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const thread = '123e4567-e89b-42d3-a456-426614174000';
  const files = codexJobFiles(dir, thread);
  const workflow = git(root, ['rev-parse', 'HEAD']).trim();
  const childArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const terminal = {
    address: 't14g', state: 'live', cwd: root, created_ms: files.created, parent: 't9y', pid: 2147483647,
    argv: plainCodexLaunch(files, join(root, '.git', 'fabraik-workflow', workflow)),
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-04T12:00:00Z',
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7', 'fabraik.workflow': workflow,
    },
    foreground: { name: 'codex', argv: childArgv, pid: 2147483647, cwd: root },
  };
  const parent = {
    address: 't9y', state: 'live', cwd: root, created_ms: 1795090100000, argv: ['claude'], pid: 1200,
    status: { app: 'claude-code', state: 'working' }, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' },
    foreground: { name: 'claude', argv: ['claude'], pid: 1200, cwd: root },
  };
  const inventory = { spaces: [{
    id: 'sp1', name: 'repo', folder: root, machine: null, active: true, tabs: [
      { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9y' }] },
      { id: 'tbjob7', name: 'job 7', terminals: [{ terminal: 't14g' }] },
    ],
  }] };
  const repository = { id: 'R_1', nameWithOwner: 'o/fixture', defaultBranchRef: { name: 'main' } };
  for (const [program, args, reply] of /** @type {const} */ ([
    ['hc', ['get', 't9y', '--json'], parent],
    ['herdr-app', ['ls'], inventory],
    ['gh', ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin], repository],
  ])) {
    writeFileSync(join(bin, program), `#!/usr/bin/env node
if (JSON.stringify(process.argv.slice(2)) !== ${JSON.stringify(JSON.stringify(args))}) process.exit(1);
console.log(${JSON.stringify(JSON.stringify(reply))});
`, { mode: 0o755 });
  }

  const { codexHome, rollout } = files;
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-1127', session_id: thread,
    cwd: root, transcript_path: rollout, tool_input: { command: 'node scripts/coordinator.mjs bind-job', workdir: root },
  };

  // Binding receipts are real files.
  const restore = fakeCodexProcess(t, { ...codexProcessOf(terminal, files, root), dumpable: false });
  try {
    for (const [profile, runtimes, refusal] of [
      ['both', ['claude', 'codex'], null],
      ['no-parent', ['codex'], /installed Coordinator runtime/],
      ['no-child', ['claude'], /Codex is not installed on fetched main/],
    ]) {
      writeFileSync(join(root, SETTINGS_PATH), JSON.stringify({ version: 1, herdr: true, runtimes }));
      git(root, ['add', SETTINGS_PATH]);
      git(root, ['-c', 'commit.gpgsign=false', 'commit', '-qm', `fetched settings: ${profile}`]);
      git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      const state = join(dir, `binding-${profile}`);
      mkdirSync(state, { mode: 0o700 });
      const env = {
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
        CODEX_HOME: codexHome, XDG_STATE_HOME: state,
      };
      const result = await bindCodexHerdrJob({ herdr: { terminal }, payload, operatingRoot: root, sessionCwd: root, env });
      if (refusal instanceof RegExp) {
        assert.deepEqual(readdirSync(state), [], `${profile}: no acknowledgment or binding directories`);
        assert.match(result, refusal, `${profile}: ${result}`);
      } else {
        assert.equal(result, '', result);
        const delivery = join(state, 'fabraik-lead', 'codex-delivery');
        const receipts = readdirSync(delivery).filter((name) => name.startsWith('bind-'));
        assert.equal(receipts.length, 1);
        const receipt = JSON.parse(readFileSync(join(delivery, receipts[0]), 'utf8'));
        assert.deepEqual([receipt.version, receipt.workflow], [3, workflow]);
        assert.equal(receipt.threadId, thread);
        assert.equal(receipt.parentAddress, parent.address);
      }
    }
  } finally {
    restore();
  }
});

test('1211 binds a Codex child under an Antigravity Coordinator only where the settings opt in', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const { root: dir, repo: root } = freshRepo(t);
  const origin = 'https://github.com/o/fixture.git';
  git(root, ['remote', 'add', 'origin', origin]);
  mkdirSync(join(root, '.agents'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const thread = '123e4567-e89b-42d3-a456-426614174000';
  const files = codexJobFiles(dir, thread);
  const workflow = git(root, ['rev-parse', 'HEAD']).trim();
  const childArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const terminal = {
    address: 't14g', state: 'live', cwd: root, created_ms: files.created, parent: 't9y', pid: 2147483647,
    argv: plainCodexLaunch(files, join(root, '.git', 'fabraik-workflow', workflow)),
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-04T12:00:00Z',
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7', 'fabraik.workflow': workflow,
    },
    foreground: { name: 'codex', argv: childArgv, pid: 2147483647, cwd: root },
  };
  const parent = {
    address: 't9y', state: 'live', cwd: root, created_ms: 1795090100000, argv: ['agy'], pid: 1200,
    status: { app: 'antigravity', state: 'working' }, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' },
    foreground: { name: 'agy', argv: ['agy'], pid: 1200, cwd: root },
  };
  const inventory = { spaces: [{
    id: 'sp1', name: 'repo', folder: root, machine: null, active: true, tabs: [
      { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9y' }] },
      { id: 'tbjob7', name: 'job 7', terminals: [{ terminal: 't14g' }] },
    ],
  }] };
  const repository = { id: 'R_1', nameWithOwner: 'o/fixture', defaultBranchRef: { name: 'main' } };
  for (const [program, args, reply] of /** @type {const} */ ([
    ['hc', ['get', 't9y', '--json'], parent],
    ['herdr-app', ['ls'], inventory],
    ['gh', ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin], repository],
  ])) {
    writeFileSync(join(bin, program), `#!/usr/bin/env node
if (JSON.stringify(process.argv.slice(2)) !== ${JSON.stringify(JSON.stringify(args))}) process.exit(1);
console.log(${JSON.stringify(JSON.stringify(reply))});
`, { mode: 0o755 });
  }

  const { codexHome, rollout } = files;
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-1211', session_id: thread,
    cwd: root, transcript_path: rollout, tool_input: { command: 'node scripts/coordinator.mjs bind-job', workdir: root },
  };

  // Binding receipts are real files.
  const restore = fakeCodexProcess(t, { ...codexProcessOf(terminal, files, root), dumpable: false });
  try {
    for (const [profile, settings, refusal] of /** @type {[string, object | null, RegExp | null][]} */ ([
      ['opted-in', { coordinator: { runtime: 'antigravity' } }, null],
      ['not-opted-in', null, /installed Coordinator runtime/],
    ])) {
      writeFileSync(join(root, SETTINGS_PATH), JSON.stringify({ version: 1, herdr: true, runtimes: ['codex'], ...(settings ?? {}) }));
      git(root, ['add', SETTINGS_PATH]);
      git(root, ['-c', 'commit.gpgsign=false', 'commit', '-qm', `fetched settings: ${profile}`]);
      git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      const state = join(dir, `binding-${profile}`);
      mkdirSync(state, { mode: 0o700 });
      const env = {
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
        CODEX_HOME: codexHome, XDG_STATE_HOME: state,
      };
      const result = await bindCodexHerdrJob({ herdr: { terminal }, payload, operatingRoot: root, sessionCwd: root, env });
      if (refusal instanceof RegExp) {
        assert.deepEqual(readdirSync(state), [], `${profile}: no acknowledgment or binding directories`);
        assert.match(result, refusal, `${profile}: ${result}`);
      } else {
        assert.equal(result, '', result);
        const delivery = join(state, 'fabraik-lead', 'codex-delivery');
        const receipts = readdirSync(delivery).filter((name) => name.startsWith('bind-'));
        assert.equal(receipts.length, 1);
        const receipt = JSON.parse(readFileSync(join(delivery, receipts[0]), 'utf8'));
        assert.equal(receipt.threadId, thread);
        assert.equal(receipt.parentAddress, parent.address);
      }
    }
  } finally {
    restore();
  }
});

// A thread's rollout in the Codex home's one session day folder.
const rolloutOf = (codexHome, thread) => join(codexHome, 'sessions', '2026', '11', '19', `rollout-2026-11-19T12-00-00-${thread}.jsonl`);

// The files a launched Codex job leaves: its absolute launch program, its Codex home's root rollout and the thread
// writer lock Codex creates there. `created` is a Herdr terminal creation time no earlier than the launch file's change.
function codexJobFiles(dir, thread, codexHome = join(dir, 'codex')) {
  const binary = join(dir, 'bin', 'codex');
  const rollout = rolloutOf(codexHome, thread);
  const sessions = dirname(rollout);
  const lockFile = join(codexHome, 'thread-writer-locks', `${thread}.lock`);
  for (const folder of [dirname(binary), sessions, dirname(lockFile)]) mkdirSync(folder, { recursive: true });
  writeFileSync(binary, '', { mode: 0o755 });
  writeFileSync(rollout, '');
  // Codex creates its lock and never writes it, so the lock's change time stays its birth time.
  closeSync(openSync(lockFile, 'wx'));
  const lock = lstatSync(lockFile, { bigint: true });
  assert.equal(lock.ctimeNs, lock.birthtimeNs, 'the fixture file system records a fresh lock\'s birth time');
  const command = [binary, '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  return { binary, codexHome, rollout, lockFile, command, created: Math.floor(lstatSync(binary).ctimeMs) };
}

// A standalone job's native launch pinned at `workflowRoot`, as the Coordinator passes it to `/usr/bin/env`.
const plainCodexLaunch = ({ codexHome, command }, workflowRoot) => ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z',
  'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${workflowRoot}`, `CODEX_HOME=${codexHome}`, ...command];

// The fake Codex process that runs a fixture's launch in its terminal.
const codexProcessOf = (terminal, { command, lockFile, rollout, binary }, cwd) => ({
  pid: terminal.pid, command, lockFile, rollout, binary, cwd,
});

// /proc/locks while `pid` holds the exclusive flock Codex takes on a lock file of inode `ino`, after a stranger's lock.
const STRANGER_LOCK = '1: POSIX  ADVISORY  WRITE 4242 00:20:17 0 EOF\n';
const flockLine = (pid, ino, access = 'WRITE') => `2: FLOCK  ADVISORY  ${access.padEnd(5)} ${pid} 00:20:${ino} 0 EOF\n`;
const heldLock = (pid, lockFile) => () => {
  const lock = lstatSync(lockFile, { bigint: true, throwIfNoEntry: false });
  return STRANGER_LOCK + (lock ? flockLine(pid, lock.ino) : '');
};

// The /proc entry and /proc/locks of a Codex process `pid` that never exists, read through the mocked `node:fs` reads.
// `dumpable: false` is every Linux Codex release, which hides exe, cwd and fd; `dumpable: true` serves them as the kernel
// does, its fd link resolving the rollout when read. `stat`, `cmdline`, the owner of /proc/<pid> and `locks`, by default
// the flock held on `lockFile` as it is when read, stay readable. `onRead` runs before each served read, for a fact that
// changes during the proof. Returns the restore.
function fakeCodexProcess(t, {
  pid, command, lockFile, dumpable, rollout, binary, cwd, comm = 'codex', pgrp = pid, tpgid = pid, uid = process.getuid?.(),
  locks = heldLock(pid, lockFile), onRead = () => {},
}) {
  const real = { readFileSync: fs.readFileSync, readdirSync: fs.readdirSync, readlinkSync: fs.readlinkSync, statSync: fs.statSync };
  const proc = `/proc/${pid}`;
  const owner = () => {
    const stats = real.statSync(cwd);
    return Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, { uid });
  };
  const served = {
    readFileSync: {
      [`${proc}/stat`]: () => [`${pid} (${comm})`, 'S', 1, pgrp, 2, 1, tpgid, ...Array(13).fill(0), 123].join(' '),
      [`${proc}/cmdline`]: () => `${command.join('\0')}\0`,
      '/proc/locks': () => locks(),
    },
    readdirSync: { [`${proc}/fd`]: () => ['9'] },
    readlinkSync: {
      [`${proc}/exe`]: () => binary, [`${proc}/cwd`]: () => cwd, [`${proc}/fd/9`]: () => realpathSync.native(rollout),
    },
    statSync: { [proc]: owner, [`${proc}/fd/9`]: () => real.statSync(rollout) },
  };
  const readable = new Set([`${proc}/stat`, `${proc}/cmdline`, '/proc/locks', proc]);
  const failure = (code, name, path) => Object.assign(new Error(`${code}: ${name} '${path}'`), { code, path });
  for (const name of /** @type {const} */ (['readFileSync', 'readdirSync', 'readlinkSync', 'statSync'])) {
    t.mock.method(fs, name, (path, ...args) => {
      if (typeof path !== 'string' || (path !== '/proc/locks' && path !== proc && !path.startsWith(`${proc}/`))) {
        return Reflect.apply(real[name], fs, [path, ...args]);
      }
      onRead();
      const serve = served[name][path];
      if (!serve) throw failure('ENOENT', name, path);
      if (!dumpable && !readable.has(path)) throw failure('EACCES', name, path);
      const value = serve();
      const encoding = typeof args[0] === 'string' ? args[0] : args[0]?.encoding;
      return name === 'readFileSync' && !encoding ? Buffer.from(value) : value;
    });
  }
  syncBuiltinESMExports();
  return () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  };
}

// Writes the stand-in `program` in `bin`, which answers only the exact reads it lists.
/** @param {string} bin @param {string} program @param {[string[], unknown][]} replies */
const writeStandIn = (bin, program, replies) => {
  const answers = JSON.stringify(replies.map(([args, reply]) => [JSON.stringify(args), JSON.stringify(reply)]));
  writeFileSync(join(bin, program), `#!/usr/bin/env node
const reply = new Map(${answers}).get(JSON.stringify(process.argv.slice(2)));
if (reply === undefined) process.exit(1);
console.log(reply);
`, { mode: 0o755 });
};

// Each fixture writes its own Herdr and GitHub stand-ins, because each answers only its own fixture's reads.
/** @typedef {{ home: string, clone: string, terminal: { parent: string, argv: string[], labels: Record<string, string>, created_ms: number, foreground?: object }, parent: { foreground: object }, inventory: { spaces: { id: string, folder: string, tabs: { id: string, name: string, terminals: { terminal: string }[] }[] }[] }, entry: { repositoryId: string }, reads: Record<string, [string[], unknown][]> }} EnrolledFixture */

// The valid enrolled launch 89's and 307's job tests share: `change` edits one piece of it before its stand-ins are
// written. `codex` is the fake process running the launch, non-dumpable as every Codex release is.
// `worktree` registers `job/7` at the Home's job-7 path; `codexInWorktree` puts the Codex home inside it, and `codexHome`
// names it outright. `pinnedList` commits the project list, its entry followed by these, with the fetched settings, so
// the pinned workflow holds it while the working list names the entry alone.
/** @param {import('node:test').TestContext} t @param {(fixture: EnrolledFixture) => void} [change] @param {{ worktree?: boolean, codexInWorktree?: boolean, codexHome?: string, pinnedList?: object[] }} [options] */
async function enrolledCodexJob(t, change = () => {}, { worktree = false, codexInWorktree = false, codexHome, pinnedList } = {}) {
  const { root: dir, repo: home } = freshRepo(t);
  git(home, ['remote', 'add', 'origin', 'https://github.com/o/home.git']);
  mkdirSync(join(home, '.agents'));

  const clone = join(home, 'projects', 'product');
  const origin = 'https://github.com/o/product.git';
  mkdirSync(join(home, 'projects'));
  git(home, ['init', '-q', clone]);
  git(clone, ['-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'product base']);
  git(clone, ['remote', 'add', 'origin', origin]);
  const jobWorktree = join(home, 'worktrees', 'product', 'job-7');
  if (worktree) git(clone, ['worktree', 'add', '-q', '-b', 'job/7', jobWorktree]);
  const entry = {
    name: 'product', path: clone, repository: 'o/product', repositoryId: 'R_product',
    board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true,
  };

  writeFileSync(join(home, SETTINGS_PATH), JSON.stringify({ version: 1, herdr: true, runtimes: ['claude', 'codex'] }));
  const committed = [SETTINGS_PATH];
  if (pinnedList) {
    writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [entry, ...pinnedList] }));
    committed.push('.agents/home-projects.json');
  }
  git(home, ['add', ...committed]);
  git(home, ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'fetched settings']);
  git(home, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  const workflow = git(home, ['rev-parse', 'HEAD']).trim();

  const bin = join(dir, 'bin');
  const thread = '123e4567-e89b-42d3-a456-426614174000';
  const files = codexJobFiles(dir, thread, codexHome ?? (codexInWorktree ? join(jobWorktree, 'codex') : undefined));
  const childArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const launchArgv = ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z', 'PRE_APPROVED_RUN_CARD=7',
    'PRE_APPROVED_RUN_REPO=R_product', 'FABRAIK_COORDINATED_JOB=1',
    `FABRAIK_WORKFLOW_ROOT=${join(home, '.git', 'fabraik-workflow', workflow)}`, `CODEX_HOME=${files.codexHome}`, ...files.command];
  const terminal = {
    address: 't14g', state: 'live', cwd: home, created_ms: files.created, parent: 't9y', pid: 2147483647, argv: launchArgv,
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-04T12:00:00Z',
      'fabraik.space': 'spP', 'herdr.space': 'spP', 'herdr.tab': 'tbjob7',
      'fabraik.repository': 'R_product', 'fabraik.workflow': workflow,
    },
    foreground: { name: 'codex', argv: childArgv, pid: 2147483647, cwd: home },
  };
  const parent = {
    address: 't9y', state: 'live', cwd: home, created_ms: 1795090100000, argv: ['claude'], pid: 1200,
    status: { app: 'claude-code', state: 'working' }, labels: { 'herdr.space': 'spH', 'herdr.tab': 'tbc' },
    foreground: { name: 'claude', argv: ['claude'], pid: 1200, cwd: home },
  };
  // The Home space holds the only Coordinator; the product space holds the job's tab and no Coordinator.
  const inventory = { spaces: [
    { id: 'spH', name: 'home', folder: home, machine: null, active: true, tabs: [
      { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9y' }] },
    ] },
    { id: 'spP', name: 'product', folder: clone, machine: null, active: false, tabs: [
      { id: 'tbjob7', name: 'job 7', terminals: [{ terminal: 't14g' }] },
    ] },
  ] };
  const repository = { id: 'R_product', nameWithOwner: 'o/product', defaultBranchRef: { name: 'main' } };
  /** @type {EnrolledFixture['reads']} */
  const reads = {
    hc: [[['get', 't9y', '--json'], parent]],
    'herdr-app': [[['ls'], inventory]],
    gh: [[['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin], repository]],
  };
  reads.hc.push([['get', 't14g', '--json'], terminal]);
  change({ home, clone, terminal, parent, inventory, entry, reads });

  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [entry] }));
  for (const [program, replies] of Object.entries(reads)) writeStandIn(bin, program, replies);

  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-89', session_id: thread,
    cwd: home, transcript_path: files.rollout, tool_input: { command: 'node scripts/coordinator.mjs bind-job', workdir: home },
  };

  const state = join(dir, 'state');
  mkdirSync(state, { mode: 0o700 });
  const env = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
    CODEX_HOME: files.codexHome, XDG_STATE_HOME: state,
  };
  const { codexBindingPath } = await import('./herdr-binding.mjs');
  return {
    dir, home, clone, worktree: jobWorktree, workflow, thread, env, terminal, payload, files, bindingPath: codexBindingPath(home, 't14g', env),
    codex: { ...codexProcessOf(terminal, files, home), dumpable: false },
  };
}

/** @typedef {Awaited<ReturnType<typeof enrolledCodexJob>>} EnrolledJob */

// The enrolled job's bind: `codex` returns what differs in the fake Codex process, after any change to its files.
/** @param {import('node:test').TestContext} t @param {(fixture: EnrolledFixture) => void} [change] @param {(job: EnrolledJob) => object} [codex] @param {Parameters<typeof enrolledCodexJob>[2]} [options] */
async function enrolledCodexBind(t, change = () => {}, codex = () => ({}), options = {}) {
  const job = await enrolledCodexJob(t, change, options);
  const restore = fakeCodexProcess(t, { ...job.codex, ...codex(job) });
  try {
    const result = await bindCodexHerdrJob({
      herdr: { terminal: job.terminal }, payload: job.payload, operatingRoot: job.home, sessionCwd: job.home, env: job.env,
    });
    return { ...job, result };
  } finally {
    restore();
  }
}

// The enrolled job's guarded command, which reads its checked binding after the launch proof: what it threw.
/** @param {import('node:test').TestContext} t @param {(fixture: EnrolledFixture) => void} [change] @param {(job: EnrolledJob) => object} [codex] */
async function enrolledCodexCommand(t, change = () => {}, codex = () => ({})) {
  const job = await enrolledCodexJob(t, change);
  const restore = fakeCodexProcess(t, { ...job.codex, ...codex(job) });
  try {
    return await adapters.readCodexHerdrDeliveryBinding({
      herdr: { terminal: job.terminal }, payload: job.payload, operatingRoot: job.home, env: job.env,
    }).then(() => assert.fail('the guarded command has no checked binding to read'), (error) => error);
  } finally {
    restore();
  }
}

const BIND_UNAVAILABLE = 'a Codex Herdr job binding is unavailable: ';
const UNPROVEN_BIND = `${BIND_UNAVAILABLE}the live Codex job process and its root thread writer lock could not be verified`;
const LINUX_HERDR = { skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr };

// A bind refused with `message`, or one starting with it, that wrote no record.
function assertRefusedBind({ result, bindingPath }, row, message = UNPROVEN_BIND) {
  if (message === BIND_UNAVAILABLE) assert.ok(result.startsWith(message), `${row}: ${result}`);
  else assert.equal(result, message, row);
  assert.equal(existsSync(bindingPath), false, `${row}: no record`);
}

// existing behaviour: an entry that keeps its repositoryId but is no longer marked coordinated binds no job. Oracle: the
// card #821 plan's caller table. Recurring cost: one enrolled job fixture and one bind, no network.
test('ANTI-REGRESSION: a Codex Home job whose entry its Home refuses is not bound', LINUX_HERDR, async (t) => {
  const bound = await enrolledCodexBind(t, ({ entry }) => {
    delete /** @type {{ coordinated?: boolean }} */ (entry).coordinated;
  });
  assertRefusedBind(bound, 'a refused entry', `${BIND_UNAVAILABLE}the enrolled project or the home workflow pin could not be verified`);
});

// existing behaviour: a job bound while its Home coordinated its project is refused its next guarded command once the
// entry is refused. Oracle: the card #821 plan's bound command recipe. Recurring cost: one enrolled job fixture, one
// bind and two reads, no network.
test("ANTI-REGRESSION: a bound Codex Home job's command is refused once its Home refuses the entry", LINUX_HERDR, async (t) => {
  const job = await enrolledCodexBind(t, () => {}, () => ({}), { worktree: true });
  assert.equal(job.result, '', job.result);
  const payload = { ...job.payload, cwd: job.home, tool_input: { command: 'gh pr ready 12', workdir: job.worktree } };
  const read = async () => {
    const restore = fakeCodexProcess(t, job.codex);
    try {
      return await adapters.readCodexHerdrDeliveryBinding({ herdr: { terminal: job.terminal }, payload, operatingRoot: job.home, env: job.env });
    } finally {
      restore();
    }
  };
  assert.equal((await read()).worktree, job.worktree);

  const list = join(job.home, '.agents', 'home-projects.json');
  const [{ coordinated: _coordinated, ...entry }] = JSON.parse(readFileSync(list, 'utf8')).projects;
  writeFileSync(list, JSON.stringify({ projects: [entry] }));
  await assert.rejects(read, { message: `${BIND_UNAVAILABLE}the canonical Git integration root or registered job worktree could not be verified` });
});

// Whether the bind has written its temporary record, which it re-verifies the process for before renaming into place.
const recordPending = (bindingPath) => existsSync(dirname(bindingPath))
  && readdirSync(dirname(bindingPath)).some((name) => name.startsWith(`.${basename(bindingPath)}.`));

// new behaviour
test('89 binds an enrolled Codex job to the Home Coordinator, product space, tab, repository and pin', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const { result, home, clone, workflow, thread, terminal, bindingPath } = await enrolledCodexBind(t);
  assert.equal(result, '', result);
  assert.deepEqual(JSON.parse(readFileSync(bindingPath, 'utf8')), {
    version: 2, root: home, projectRoot: clone, repositoryId: 'R_product', card: 7, runStart: '2026-11-04T12:00:00Z',
    terminalAddress: 't14g', terminalCreatedMs: terminal.created_ms, parentAddress: 't9y', threadId: thread,
    spaceId: 'spP', tabId: 'tbjob7', workflow,
  });
});

// new behaviour
test('307 reads a Codex job launch that carries its Codex home word', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const home = 'CODEX_HOME=/home/fixture/.codex';
  const beforeProgram = (argv, word) => argv.flatMap((arg) => (arg === '/fixture/codex' ? [word, arg] : [arg]));

  // Plain: a terminal that lost its labels is read from its launch alone. Only `hc` answers, so the roster is unverified.
  const { root: dir, repo: root } = freshRepo(t);
  const bin = join(dir, 'bin');
  const state = join(dir, 'state');
  for (const folder of [bin, state]) mkdirSync(folder);
  const launch = ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z', 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1',
    '/fixture/codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const read = (argv) => {
    const terminal = { address: 't14g', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't9y', pid: 2147483647, argv,
      labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7' } };
    writeFileSync(join(bin, 'hc'), `#!/usr/bin/env node
if (JSON.stringify(process.argv.slice(2)) !== ${JSON.stringify(JSON.stringify(['get', 't14g', '--json']))}) process.exit(1);
console.log(${JSON.stringify(JSON.stringify(terminal))});
`, { mode: 0o755 });
    return adapters.readCodexHerdrTerminal({ operatingRoot: root,
      env: { PATH: `${bin}${delimiter}${dirname(process.execPath)}`, HC_TERMINAL_ID: 't14g', XDG_STATE_HOME: state } });
  };
  const unverifiedRoster = { runUnavailable: 'a Codex Herdr job binding is unavailable: the native project or job roster could not be verified' };
  assert.deepEqual(read(launch), unverifiedRoster, 'the launch without the word');
  assert.deepEqual(read(beforeProgram(launch, home)), unverifiedRoster, 'the launch with an absolute Codex home word');
  assert.equal(read(beforeProgram(launch, 'CODEX_HOME=relative/home')), null, 'a relative Codex home word is unreadable');

  // Enrolled: the Home's bind admits a launch whose word names the hook's Codex home, and refuses one naming another.
  const enrolled = await enrolledCodexBind(t);
  assert.equal(enrolled.result, '', enrolled.result);
  assert.equal(JSON.parse(readFileSync(enrolled.bindingPath, 'utf8')).threadId, enrolled.thread);
  const elsewhere = await enrolledCodexBind(t, ({ terminal }) => {
    terminal.argv = terminal.argv.map((word) => (word.startsWith('CODEX_HOME=') ? home : word));
  }, () => ({ dumpable: true }));
  assertRefusedBind(elsewhere, 'a launch home other than CODEX_HOME');
});

const withoutMark = (terminal, mark) => {
  terminal.argv = terminal.argv.filter((word) => !word.startsWith(`${mark}=`));
};
const withMark = (terminal, mark, value) => {
  terminal.argv = terminal.argv.map((word) => (word.startsWith(`${mark}=`) ? `${mark}=${value}` : word));
};
// A standalone placement: the job's tab in the Home's own space, whose origin the Home repository answers.
const inHomeSpace = ({ terminal, inventory, reads }) => {
  const [homeSpace, product] = inventory.spaces;
  homeSpace.tabs.push(...product.tabs.splice(0));
  terminal.labels['fabraik.space'] = homeSpace.id;
  terminal.labels['herdr.space'] = homeSpace.id;
  reads.gh.push([['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', 'https://github.com/o/home.git'],
    { id: 'R_home', nameWithOwner: 'o/home', defaultBranchRef: { name: 'main' } }]);
};

// The enrolled fixture's launch as the root's own job, a standalone one: no repository mark or label, its workflow root
// mark and label kept.
const standaloneJob = (fixture) => {
  inHomeSpace(fixture);
  withoutMark(fixture.terminal, 'PRE_APPROVED_RUN_REPO');
  delete fixture.terminal.labels['fabraik.repository'];
};

// new behaviour. Oracle: card #25's version 3 record, the version 1 fields plus `workflow`, written out by hand.
// Recurring cost: one disposable Git fixture and an in-process bind with its stand-in reads, no network.
test('25 binds a standalone Codex job to its workflow version as version 3', LINUX_HERDR, async (t) => {
  const { result, home, workflow, thread, terminal, bindingPath } = await enrolledCodexBind(t, standaloneJob);
  assert.equal(result, '', result);
  assert.deepEqual(JSON.parse(readFileSync(bindingPath, 'utf8')), {
    version: 3, root: home, repositoryId: 'R_home', card: 7, runStart: '2026-11-04T12:00:00Z',
    terminalAddress: 't14g', terminalCreatedMs: terminal.created_ms, parentAddress: 't9y', threadId: thread, workflow,
  });
});

// The two rows with no launch mark are new behaviour; the others are existing behaviour. Each row changes the launch the
// test above binds, and the last, unchanged, shows the shared fixture binds after the refusals. Oracle: card #25's rule
// that the launch mark is the canonical store path of a full commit and the label names that commit.
// Recurring cost: one disposable Git fixture and, per row, a rewritten `hc` stand-in and an in-process bind with its
// stand-in reads, no network.
test('ANTI-REGRESSION: 25 refuses a standalone bind whose commit, label or launch mark is missing, malformed or different, writing no record', LINUX_HERDR, async (t) => {
  const NO_VERSION = `${BIND_UNAVAILABLE}this Codex job has no recorded workflow version; resume it through the coordinator`;
  const MARK = 'FABRAIK_WORKFLOW_ROOT';
  const LABEL = 'fabraik.workflow';
  /** @type {EnrolledFixture['reads'] | undefined} */
  let reads;
  const job = await enrolledCodexJob(t, (fixture) => {
    standaloneJob(fixture);
    reads = fixture.reads;
  });
  /** @type {Record<string, { refusal: string, state: string[] | boolean }>} */
  const outcomes = {};
  /** @type {typeof outcomes} */
  const expected = {};
  for (const [row, refusal, change] of /** @type {[string, string, (fixture: Pick<EnrolledFixture, 'home' | 'terminal'>) => void][]} */ ([
    ['no launch mark', NO_VERSION, ({ terminal }) => {
      withoutMark(terminal, MARK);
    }],
    ['no launch mark and no label', NO_VERSION, ({ terminal }) => {
      withoutMark(terminal, MARK);
      delete terminal.labels[LABEL];
    }],
    ['no label', BIND_UNAVAILABLE, ({ terminal }) => {
      delete terminal.labels[LABEL];
    }],
    ['a label naming another full commit', BIND_UNAVAILABLE, ({ terminal }) => {
      terminal.labels[LABEL] = '0123456789abcdef0123456789abcdef01234567';
    }],
    ['a label holding a shortened commit', BIND_UNAVAILABLE, ({ terminal }) => {
      terminal.labels[LABEL] = terminal.labels[LABEL].slice(0, 12);
    }],
    // The label agrees with the mark, so only the full-commit rule refuses this row.
    ['a launch mark and label holding a shortened commit', BIND_UNAVAILABLE, ({ home, terminal }) => {
      terminal.labels[LABEL] = terminal.labels[LABEL].slice(0, 12);
      withMark(terminal, MARK, join(home, '.git', 'fabraik-workflow', terminal.labels[LABEL]));
    }],
    ['a launch mark outside the canonical store', BIND_UNAVAILABLE, ({ home, terminal }) => {
      withMark(terminal, MARK, join(home, 'fabraik-workflow', terminal.labels[LABEL]));
    }],
    ['the unchanged terminal', '', () => {}],
  ])) {
    const terminal = structuredClone(job.terminal);
    change({ home: job.home, terminal });
    // The bind rereads its terminal from `hc`, so the stand-in answers this row's own.
    assert.ok(reads);
    writeStandIn(join(job.dir, 'bin'), 'hc', reads.hc.map(([args, reply]) => [args, reply === job.terminal ? terminal : reply]));
    const restore = fakeCodexProcess(t, job.codex);
    let result;
    try {
      result = await bindCodexHerdrJob({
        herdr: { terminal }, payload: job.payload, operatingRoot: job.home, sessionCwd: job.home, env: job.env,
      });
    } finally {
      restore();
    }
    const refused = refusal === BIND_UNAVAILABLE ? result.startsWith(refusal) : result === refusal;
    // A refused row leaves the state folder empty; the unchanged one writes its record.
    outcomes[row] = { refusal: refused ? refusal : result, state: refusal ? readdirSync(job.env.XDG_STATE_HOME) : existsSync(job.bindingPath) };
    expected[row] = { refusal, state: refusal ? [] : true };
  }
  assert.deepEqual(outcomes, expected);
});

// new behaviour. Each row changes one fact of a delivery whose launch mark, label and record agree. Oracle: card #25's
// rule that a version 3 record, the label and the canonical store path in the launch mark name one version, and that a
// version 1 record goes with neither label nor mark.
// Recurring cost: one disposable Git fixture with a worktree, one bind and one in-process binding read per row, no network.
test('ANTI-REGRESSION: 25 a standalone Codex delivery is refused unless its launch, label and record name one version', LINUX_HERDR, async (t) => {
  const MARK = 'FABRAIK_WORKFLOW_ROOT';
  const LABEL = 'fabraik.workflow';
  const OTHER = '0123456789abcdef0123456789abcdef01234567';
  const job = await enrolledCodexBind(t, standaloneJob);
  assert.equal(job.result, '', job.result);
  const worktree = join(job.dir, 'home-job-7');
  git(job.home, ['worktree', 'add', '-q', '-b', 'job/7', worktree]);
  const payload = { ...job.payload, cwd: job.home, tool_input: { command: 'gh pr ready 12', workdir: worktree } };
  const recorded = readFileSync(job.bindingPath, 'utf8');
  const unversioned = (record) => {
    record.version = 1;
    delete record.workflow;
  };

  /** @type {Record<string, string>} */
  const outcomes = {};
  /** @type {Record<string, string>} */
  const expected = {};
  const REFUSED = `${BIND_UNAVAILABLE}the checked binding does not match the live native job, launch or root thread`;
  for (const [row, outcome, change] of /** @type {[string, string, (terminal: EnrolledFixture['terminal'], record: Record<string, unknown>) => void][]} */ ([
    ['version 3: mark, label and record agree', 'admitted', () => {}],
    ['version 3: no label', REFUSED, (terminal) => {
      delete terminal.labels[LABEL];
    }],
    ['version 3: a label naming another commit', REFUSED, (terminal) => {
      terminal.labels[LABEL] = OTHER;
    }],
    ['version 3: no mark', REFUSED, (terminal) => {
      withoutMark(terminal, MARK);
    }],
    ['version 3: a mark outside the store', REFUSED, (terminal) => {
      withMark(terminal, MARK, join(job.home, 'fabraik-workflow', job.workflow));
    }],
    ['version 3: a mark naming another commit', REFUSED, (terminal) => {
      withMark(terminal, MARK, join(job.home, '.git', 'fabraik-workflow', OTHER));
    }],
    ['a version 2 record', REFUSED, (_terminal, record) => {
      Object.assign(record, { version: 2, projectRoot: job.clone, spaceId: 'spH', tabId: 'tbjob7' });
    }],
    ['version 1: neither mark nor label', 'admitted', (terminal, record) => {
      unversioned(record);
      withoutMark(terminal, MARK);
      delete terminal.labels[LABEL];
    }],
    ['version 1: a label', REFUSED, (terminal, record) => {
      unversioned(record);
      withoutMark(terminal, MARK);
    }],
    ['version 1: a mark', REFUSED, (terminal, record) => {
      unversioned(record);
      delete terminal.labels[LABEL];
    }],
    ['version 1: a mark and a label', REFUSED, (_terminal, record) => {
      unversioned(record);
    }],
  ])) {
    const terminal = structuredClone(job.terminal);
    const record = JSON.parse(recorded);
    change(terminal, record);
    writeFileSync(job.bindingPath, JSON.stringify(record));
    const restore = fakeCodexProcess(t, job.codex);
    try {
      outcomes[row] = await adapters.readCodexHerdrDeliveryBinding({ herdr: { terminal }, payload, operatingRoot: job.home, env: job.env })
        .then((binding) => (binding?.worktree === worktree ? 'admitted' : JSON.stringify(binding)), (error) => error.message);
    } finally {
      restore();
    }
    expected[row] = outcome;
  }
  assert.deepEqual(outcomes, expected);
});

// new behaviour
test('89 refuses an enrolled Codex bind on a mismatched parent, tab, project, repository, launch scope or second Coordinator, writing no record', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const { codexBindingPath } = await import('./herdr-binding.mjs');
  const productSpace = (inventory) => inventory.spaces.find(({ id }) => id === 'spP');
  for (const [row, change] of /** @type {[string, (fixture: EnrolledFixture) => void][]} */ ([
    ['parent is not the Home Coordinator', ({ terminal }) => {
      terminal.parent = 't8z';
    }],
    ['the job tab is not a job N tab', ({ inventory }) => {
      productSpace(inventory).tabs[0].name = 'job 8';
    }],
    ['the job appears twice in its tab', ({ inventory }) => {
      productSpace(inventory).tabs[0].terminals.push({ terminal: 't14g' });
    }],
    ['the job N tab is another tab than the job\'s own', ({ inventory }) => {
      productSpace(inventory).tabs[0].id = 'tbOther';
    }],
    ['the space folder is a clone the Home does not admit', ({ home, inventory }) => {
      const stray = join(home, 'projects', 'stray');
      git(home, ['init', '-q', stray]);
      productSpace(inventory).folder = stray;
    }],
    ["the origin repository ID differs from the entry's", ({ entry }) => {
      entry.repositoryId = 'R_elsewhere';
    }],
    ['the fabraik.repository label differs', ({ terminal }) => {
      terminal.labels['fabraik.repository'] = 'R_elsewhere';
    }],
    ['the repository mark differs', ({ terminal }) => {
      terminal.argv = terminal.argv.map((word) => (word === 'PRE_APPROVED_RUN_REPO=R_product' ? 'PRE_APPROVED_RUN_REPO=R_elsewhere' : word));
    }],
    ['only one of the two Home marks is present', ({ terminal }) => {
      withoutMark(terminal, 'FABRAIK_WORKFLOW_ROOT');
    }],
    ['a plain launch with no marks runs in the enrolled product space', ({ terminal }) => {
      withoutMark(terminal, 'FABRAIK_WORKFLOW_ROOT');
      withoutMark(terminal, 'PRE_APPROVED_RUN_REPO');
    }],
    ["the launch card mark differs from the job's card label", ({ terminal }) => {
      withMark(terminal, 'PRE_APPROVED_RUN_CARD', '8');
    }],
    ["the launch run start differs from the job's run start label", ({ terminal }) => {
      withMark(terminal, 'PRE_APPROVED_RUN_SESSION', '2026-11-04T13:00:00Z');
    }],
    ['an unreadable Home mark rides a launch placed as a plain job', (fixture) => {
      inHomeSpace(fixture);
      withoutMark(fixture.terminal, 'FABRAIK_WORKFLOW_ROOT');
    }],
    ['a Coordinator runs in the product space', ({ clone, parent, inventory, reads }) => {
      productSpace(inventory).tabs.push({ id: 'tbpc', name: 'Coordinator', terminals: [{ terminal: 't7c' }] });
      reads.hc.push([['get', 't7c', '--json'], {
        ...parent, address: 't7c', cwd: clone, pid: 1300, labels: { 'herdr.space': 'spP', 'herdr.tab': 'tbpc' },
        foreground: { ...parent.foreground, pid: 1300, cwd: clone },
      }]);
    }],
  ])) {
    // A dumpable process passes either process proof, so each row reaches its own check.
    const { result, home, env } = await enrolledCodexBind(t, change, () => ({ dumpable: true }));
    assert.ok(result.startsWith('a Codex Herdr job binding is unavailable: '), `${row}: ${result}`);
    assert.equal(existsSync(codexBindingPath(home, 't14g', env)), false, `${row}: no record`);
  }
});

// new behaviour
test('307 binds a non-dumpable Codex job by its process, command line, launch file and held thread writer lock', LINUX_HERDR, async (t) => {
  const { result, thread, terminal, bindingPath } = await enrolledCodexBind(t);
  assert.equal(result, '', result);
  const record = JSON.parse(readFileSync(bindingPath, 'utf8'));
  assert.deepEqual([record.threadId, record.terminalCreatedMs], [thread, terminal.created_ms]);
});

// new behaviour
test('307 a guarded Codex job command passes the launch proof on a non-dumpable Codex', LINUX_HERDR, async (t) => {
  // Herdr shows no foreground for a non-dumpable process. Without a bind record, a passed launch proof fails next on it.
  const error = await enrolledCodexCommand(t, ({ terminal }) => { delete terminal.foreground; });
  assert.equal(error.message, `${BIND_UNAVAILABLE}the checked binding does not match the live native job, launch or root thread`);
  assert.equal(error.cause, 'launch');
});

// new behaviour
test('307 refuses a Codex bind whose process does not hold its thread writer lock, writing no record', LINUX_HERDR, async (t) => {
  const inode = ({ files }) => lstatSync(files.lockFile, { bigint: true }).ino;
  for (const [row, codex, message] of /** @type {[string, (job: EnrolledJob) => object, string?][]} */ ([
    ['no lock file', ({ files }) => {
      unlinkSync(files.lockFile);
      return {};
    }],
    ['the lock held by another pid', (job) => {
      const ino = inode(job);
      return { locks: () => STRANGER_LOCK + flockLine(4242, ino) };
    }],
    ['a READ lock', (job) => {
      const ino = inode(job);
      return { locks: () => STRANGER_LOCK + flockLine(job.terminal.pid, ino, 'READ') };
    }],
    ['a lock on another inode', (job) => {
      const ino = inode(job) + 1n;
      return { locks: () => STRANGER_LOCK + flockLine(job.terminal.pid, ino) };
    }],
    ['a symlinked lock', ({ dir, files, terminal }) => {
      const target = join(dir, 'elsewhere.lock');
      closeSync(openSync(target, 'wx'));
      unlinkSync(files.lockFile);
      symlinkSync(target, files.lockFile);
      const ino = lstatSync(target, { bigint: true }).ino;
      return { locks: () => STRANGER_LOCK + flockLine(terminal.pid, ino) };
    }],
    ['a second hard link to the lock', ({ dir, files }) => {
      linkSync(files.lockFile, join(dir, 'second-link.lock'));
      // The lock's stat reports its change time as its birth time, as a link landing on its birth tick leaves it, so only the
      // link count shows the link.
      const real = fs.lstatSync;
      t.mock.method(fs, 'lstatSync', (path, ...args) => {
        const stats = Reflect.apply(real, fs, [path, ...args]);
        return path === files.lockFile && args[0]?.bigint
          ? Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, { ctimeMs: stats.birthtimeMs, ctimeNs: stats.birthtimeNs })
          : stats;
      });
      syncBuiltinESMExports();
      const lock = lstatSync(files.lockFile, { bigint: true });
      assert.equal(lock.ctimeNs, lock.birthtimeNs, 'the lock\'s change time reads as its birth time');
      assert.equal(lock.nlink, 2n, 'the lock has a second hard link');
      return {};
    }],
    ["another thread's held lock renamed to this name", ({ files }) => {
      const other = join(dirname(files.lockFile), '123e4567-e89b-42d3-a456-426614174001.lock');
      closeSync(openSync(other, 'wx'));
      renameSync(other, files.lockFile);
      // The rename's change time is set one tick after the lock's birth, as a rename on a later file system tick leaves it.
      const real = fs.lstatSync;
      t.mock.method(fs, 'lstatSync', (path, ...args) => {
        const stats = Reflect.apply(real, fs, [path, ...args]);
        return path === files.lockFile && args[0]?.bigint
          ? Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, { ctimeNs: stats.birthtimeNs + 1n })
          : stats;
      });
      syncBuiltinESMExports();
      const renamed = lstatSync(files.lockFile, { bigint: true });
      assert.notEqual(renamed.ctimeNs, renamed.birthtimeNs, 'the rename changed the lock\'s change time');
      return {};
    }],
    ['the lock lost before the receipt rename', ({ terminal, files, bindingPath }) => {
      const held = heldLock(terminal.pid, files.lockFile);
      return { locks: () => (recordPending(bindingPath) ? STRANGER_LOCK : held()) };
    }, BIND_UNAVAILABLE],
  ])) {
    assertRefusedBind(await enrolledCodexBind(t, undefined, (job) => ({ dumpable: true, ...codex(job) })), row, message);
  }
});

// new behaviour
test('307 refuses a Codex bind whose process is not the launched native Codex file, writing no record', LINUX_HERDR, async (t) => {
  for (const [row, change, codex, message] of /** @type {[string, ((fixture: EnrolledFixture) => void) | undefined, (job: EnrolledJob) => object, string?][]} */ ([
    ['a wrapper runs the launch file', undefined, ({ files }) => ({ command: ['/bin/sh', ...files.command] })],
    ['a changed last argument', undefined, ({ files }) => ({ command: [...files.command.slice(0, -1), 'another job'] })],
    ['a bare launch program', ({ terminal }) => {
      terminal.argv = terminal.argv.map((word) => (word.endsWith('/bin/codex') ? 'codex' : word));
    }, ({ files }) => ({ command: ['codex', ...files.command.slice(1)] })],
    ['the launch file changed after Herdr created the terminal', undefined, ({ files, terminal }) => {
      writeFileSync(files.binary, 'rewritten');
      // The launch file's change time is set one millisecond after the terminal's creation, as a rewrite on a later tick leaves it.
      const real = fs.lstatSync;
      t.mock.method(fs, 'lstatSync', (path, ...args) => {
        const stats = Reflect.apply(real, fs, [path, ...args]);
        return path === files.binary && args[0]?.bigint
          ? Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, { ctimeMs: BigInt(terminal.created_ms) + 1n })
          : stats;
      });
      syncBuiltinESMExports();
      return {};
    }],
    // Herdr's creation time an hour after the launch file's change models a system clock stepped backward.
    ['the launch file replaced during the proof', ({ terminal }) => {
      terminal.created_ms += 3_600_000;
    }, ({ files, bindingPath }) => {
      let replaced = false;
      return { onRead: () => {
        if (replaced || !recordPending(bindingPath)) return;
        replaced = true;
        writeFileSync(files.binary, 'replaced');
      } };
    }, BIND_UNAVAILABLE],
  ])) {
    assertRefusedBind(await enrolledCodexBind(t, change, (job) => ({ dumpable: true, ...codex(job) })), row, message);
  }
});

// new behaviour
test('307 refuses a guarded Codex job command without its held thread writer lock', LINUX_HERDR, async (t) => {
  const error = await enrolledCodexCommand(t, undefined, ({ files }) => {
    unlinkSync(files.lockFile);
    return { dumpable: true };
  });
  assert.equal(error.message, `${BIND_UNAVAILABLE}the native root callback or its thread writer lock could not be verified`);
  assert.equal(error.cause, 'launch');
});

// existing behaviour
test('307 refuses a Codex bind whose process is not its terminal\'s leading Codex, writing no record', LINUX_HERDR, async (t) => {
  for (const [row, codex] of /** @type {[string, object][]} */ ([
    ['the process is not named codex', { comm: 'node' }],
    ["the process does not lead its terminal's foreground group", { tpgid: 4242 }],
    ["the process is in its terminal's foreground group but does not lead it", { pgrp: 4242, tpgid: 4242 }],
    ['another user owns /proc/<pid>', { uid: (process.getuid?.() ?? 0) + 1 }],
  ])) {
    assertRefusedBind(await enrolledCodexBind(t, undefined, () => ({ dumpable: true, ...codex })), row, BIND_UNAVAILABLE);
  }
});

// existing behaviour
test('307 refuses a Codex bind whose rollout leaves its Codex home during the proof, writing no record', LINUX_HERDR, async (t) => {
  // Once the record is pending, the rollout's day folder moves outside the home and a symlink takes its old path.
  const result = await enrolledCodexBind(t, undefined, ({ dir, files, bindingPath }) => {
    const day = dirname(files.rollout);
    const moved = join(dir, 'moved-day');
    return { dumpable: true, onRead: () => {
      if (existsSync(moved) || !recordPending(bindingPath)) return;
      renameSync(day, moved);
      symlinkSync(moved, day);
    } };
  });
  assertRefusedBind(result, 'the rollout day folder moved outside the home', BIND_UNAVAILABLE);
});

// new behaviour
test('89 refuses a version 2 record whose projectRoot is relative, not canonical or the Home', {
  skip: process.platform !== 'linux' || !treeSettings(ROOT).herdr,
}, async (t) => {
  const { codexBindingPath, readCodexBinding } = await import('./herdr-binding.mjs');
  const { root: dir, repo: home } = freshRepo(t);
  const clone = join(home, 'projects', 'product');
  mkdirSync(clone, { recursive: true });
  const link = join(dir, 'product-link');
  symlinkSync(clone, link);
  const env = { XDG_STATE_HOME: join(dir, 'state') };
  const path = codexBindingPath(home, 't14g', env);
  mkdirSync(dirname(path), { recursive: true });
  for (const folder of [dirname(dirname(path)), dirname(path)]) chmodSync(folder, 0o700);
  const valid = {
    version: 2, root: home, projectRoot: clone, repositoryId: 'R_product', card: 7, runStart: '2026-11-04T12:00:00Z',
    terminalAddress: 't14g', terminalCreatedMs: 1795090122648, parentAddress: 't9y',
    threadId: '123e4567-e89b-42d3-a456-426614174000', spaceId: 'spP', tabId: 'tbjob7', workflow: 'a'.repeat(40),
  };
  const read = (projectRoot) => {
    writeFileSync(path, JSON.stringify({ ...valid, projectRoot }), { mode: 0o600 });
    return readCodexBinding({ root: home, address: 't14g', env });
  };
  assert.deepEqual(read(clone), valid);
  for (const projectRoot of ['projects/product', `${home}/projects/../projects/product`, link, home]) {
    assert.throws(() => read(projectRoot), /^Error: Codex bind record has an invalid project root$/, projectRoot);
  }
});

test('929 recognizes only the checked Bash delivery working directory', (t) => {
  assert.equal(typeof checkedDeliveryCwd, 'function', 'the installed adapter exposes the native delivery cwd check');

  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'native-delivery-cwd-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'root');
  const worktree = join(fixture, 'job');
  const nested = join(worktree, 'nested');
  const sibling = join(fixture, 'job-other');
  const foreign = join(fixture, 'foreign');
  for (const path of [root, nested, sibling, foreign]) mkdirSync(path, { recursive: true });

  const binding = { root, worktree };
  const bash = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {} };
  for (const cwd of [worktree, nested]) {
    assert.equal(checkedDeliveryCwd({ ...bash, cwd }, binding), true, 'Bash can report the job directory without workdir');
    assert.equal(checkedDeliveryCwd({ ...bash, cwd: root, tool_input: { workdir: cwd } }, binding), true,
      'Bash can report the launch root with an explicit job workdir');
  }

  assert.equal(checkedDeliveryCwd({ ...bash, cwd: root }, binding), false, 'Bash cannot run delivery from the launch root');
  assert.equal(checkedDeliveryCwd({ ...bash, tool_input: { workdir: worktree } }, binding), false, 'Bash must report cwd');
  for (const cwd of [sibling, foreign, join(worktree, 'missing'), `${nested}${sep}..`]) {
    assert.equal(checkedDeliveryCwd({ ...bash, cwd, tool_input: { workdir: worktree } }, binding), false, cwd);
  }
  for (const cwd of [root, worktree]) {
    assert.equal(checkedDeliveryCwd({ ...bash, cwd, tool_input: { workdir: foreign } }, binding), false,
      'an explicit foreign Bash workdir overrides an otherwise allowed cwd');
  }
  if (process.platform === 'linux') {
    const alias = join(worktree, 'alias');
    symlinkSync(nested, alias);
    assert.equal(checkedDeliveryCwd({ ...bash, cwd: alias }, binding), false, 'a symlink is not a canonical Bash directory');
  }
});

// new behaviour
test("ANTI-REGRESSION: a Codex job's question from a nested folder of its registered worktree is identified with the worktree root, and one from a foreign folder is not", LINUX_HERDR, async (t) => {
  const job = await enrolledCodexBind(t, undefined, undefined, { worktree: true });
  assert.equal(job.result, '', job.result);
  const nested = join(job.worktree, 'nested', 'deeper');
  const foreign = join(job.dir, 'foreign');
  const sibling = `${job.worktree}-other`;
  for (const path of [nested, foreign, sibling]) mkdirSync(path, { recursive: true });

  const env = {
    ...job.env, HC_TERMINAL_ID: 't14g', CODEX_THREAD_ID: job.thread, FABRAIK_COORDINATED_JOB: '1',
    PRE_APPROVED_RUN_CARD: '7', PRE_APPROVED_RUN_SESSION: '2026-11-04T12:00:00Z',
  };
  const unused = async () => assert.fail('a job question reads no Coordinator through the injected Herdr commands');
  const asked = async (cwd) => {
    const restore = fakeCodexProcess(t, job.codex);
    try {
      return await adapters.readCodexQuestionIdentity({
        input: { ...job.payload, tool_name: 'request_user_input', turn_id: 'turn-1', cwd, tool_input: { questions: [] } },
        env, operatingRoot: job.home, hc: unused, herdrApp: unused,
      });
    } finally {
      restore();
    }
  };

  const identity = await asked(job.worktree);
  assert.equal(identity?.worktree, job.worktree, 'the registered worktree itself is identified');
  assert.partialDeepStrictEqual(identity, { repository: job.home, productRepository: job.clone },
    'the checked binding names the enrolled product alongside the Home that launched the job');
  assert.deepEqual(await asked(nested), identity, 'a nested folder is identified with the worktree root');
  assert.equal(await asked(foreign), undefined, 'a foreign folder is no identity');
  assert.equal(await asked(sibling), undefined, 'a prefix sibling of the worktree is no identity');
});

// existing behaviour
test("ANTI-REGRESSION: a Codex job's question from a path inside its registered worktree that does not exist is not identified", LINUX_HERDR, async (t) => {
  const job = await enrolledCodexBind(t, undefined, undefined, { worktree: true });
  assert.equal(job.result, '', job.result);

  const env = {
    ...job.env, HC_TERMINAL_ID: 't14g', CODEX_THREAD_ID: job.thread, FABRAIK_COORDINATED_JOB: '1',
    PRE_APPROVED_RUN_CARD: '7', PRE_APPROVED_RUN_SESSION: '2026-11-04T12:00:00Z',
  };
  const unused = async () => assert.fail('a job question reads no Coordinator through the injected Herdr commands');
  const asked = async (cwd) => {
    const restore = fakeCodexProcess(t, job.codex);
    try {
      return await adapters.readCodexQuestionIdentity({
        input: { ...job.payload, tool_name: 'request_user_input', turn_id: 'turn-1', cwd, tool_input: { questions: [] } },
        env, operatingRoot: job.home, hc: unused, herdrApp: unused,
      });
    } finally {
      restore();
    }
  };

  assert.equal((await asked(job.worktree))?.worktree, job.worktree, 'the registered worktree itself is identified');
  assert.equal(await asked(join(job.worktree, 'missing', 'deeper')), undefined,
    'a path inside the worktree that does not exist is no identity');
});

test('a Codex builder thread with no bound handoff is refused every tool call', async () => {
  const { repo } = shared;
  assert.deepEqual(runHook(repo, call(repo, 'builder', 'Bash')), R(UNBOUND));
  assert.deepEqual(await direct(call(repo, 'builder-lite', 'apply_patch')), R(UNBOUND));
  assert.deepEqual(await direct(call(repo, 'builder-max', 'mcp__node_repl__js')), R(UNBOUND));
  assert.equal(existsSync(rec(top(repo))), false);
});

test('a saved passing handoff is gated at dispatch, bound and injected at start, and admits only its own builder thread', async (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  assert.deepEqual(runHook(repo, spawnCall(repo, 'slice_one')), OK);
  assert.equal(existsSync(rec(worktree, 'slice_one.md')), false);
  assert.equal(readFileSync(rec(worktree, SESSION, 'pending.md'), 'utf8'), HANDOFF);
  assert.deepEqual(runHook(repo, start(repo)), BOUND_RESULT);
  assert.equal(existsSync(rec(worktree, SESSION, 'pending.md')), false);
  assert.equal(readFileSync(rec(worktree, SESSION, `${AGENT}.md`), 'utf8'), HANDOFF);
  assert.deepEqual(runHook(repo, call(repo, 'builder', 'apply_patch')), OK);
  assert.deepEqual(await direct(call(repo, 'builder', 'Bash', { agent_id: 'agent-other' })), R(UNBOUND));
  writeFileSync(rec(worktree, SESSION, `${AGENT}.md`), HANDOFF_NO_DIRECTORY);
  assert.deepEqual(await direct(call(repo)), R(MISSING_DIRECTORY_REASON));
});

test('other seats and the coordinating session pass every call untouched', async () => {
  const { repo } = shared;
  const coordinator = { session_id: SESSION, cwd: repo, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { cmd: 'ls' } };
  assert.deepEqual(runHook(repo, coordinator), OK);
  assert.deepEqual(await direct(call(repo, 'explorer')), OK);
  assert.deepEqual(await direct(start(repo, 'architect')), OK);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one', { tool_input: { agent_type: 'reviewer', message: OPAQUE } })), OK);
  assert.equal(existsSync(rec(top(repo))), false);
});

test('ANTI-REGRESSION: protected Codex seats may delegate only to explorer', async () => {
  const { repo } = shared;
  const reviewerSpawn = spawnCall(repo, 'read_context', {
    agent_type: 'reviewer',
    agent_id: AGENT,
    tool_input: { agent_type: 'explorer', task_name: 'read_context', message: OPAQUE },
  });
  assert.deepEqual(runHook(repo, reviewerSpawn), OK);
  assert.deepEqual(runHook(repo, {
    ...reviewerSpawn,
    tool_name: 'spawn_agent',
    tool_input: { ...reviewerSpawn.tool_input, agent_type: 'oracle' },
  }), R('reviewer may start only explorer helpers'));

  const deniedChildren = ['oracle', 'builder', 'builder-lite', 'builder-max', undefined, '', null, 42, false, ['explorer'], {}, ' ', 'Explorer'];
  for (const callerType of ['architect', 'oracle', 'security-reviewer', 'reviewer', 'reviewer-supplemental']) {
    assert.deepEqual(await direct(call(repo, callerType, 'Bash')), OK, `${callerType}, Bash`);
    for (const toolName of ['collaborationspawn_agent', 'spawn_agent']) {
      const request = { ...reviewerSpawn, tool_name: toolName, agent_type: callerType };
      assert.deepEqual(await direct(request), OK, `${toolName}, ${callerType}, explorer`);
      for (const childType of deniedChildren) {
        const refused = { ...request, tool_input: { ...request.tool_input, agent_type: childType } };
        assert.deepEqual(await direct(refused), R(`${callerType} may start only explorer helpers`),
          `${toolName}, ${callerType}, ${JSON.stringify(childType)}`);
      }
    }
  }
  assert.equal(existsSync(rec(top(repo))), false);
});

// new behaviour
test('ANTI-REGRESSION: a standalone Codex reviewer may delegate only to explorer', async () => {
  const { repo } = shared;
  /** @type {NodeJS.ProcessEnv} */
  const coordinatorEnv = { ...FIXTURE_ENV };
  delete coordinatorEnv.FABRAIK_CODEX_DIRECT_REVIEWER;
  const reviewer = { env: { ...coordinatorEnv, FABRAIK_CODEX_DIRECT_REVIEWER: '1' } };
  const explorerSpawn = spawnCall(repo, 'read_context', {
    tool_name: 'spawn_agent',
    tool_input: { agent_type: 'explorer', task_name: 'read_context', message: OPAQUE },
  });
  const oracleSpawn = { ...explorerSpawn, tool_input: { ...explorerSpawn.tool_input, agent_type: 'oracle' } };

  assert.deepEqual(await direct(explorerSpawn, reviewer), OK);
  assert.deepEqual(await direct(oracleSpawn, reviewer), R('reviewer may start only explorer helpers'));
  assert.deepEqual(await direct(oracleSpawn, { env: coordinatorEnv }), OK);
  assert.deepEqual(await direct({ ...oracleSpawn, agent_type: 'architect', agent_id: AGENT }, reviewer),
    R('architect may start only explorer helpers'));
  assert.deepEqual(await direct(call(repo), reviewer), R(UNBOUND));
});

test('a builder dispatch whose saved handoff fails the shared check is refused and keeps the handoff', async (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  save(rec(worktree, 'slice_one.md'), HANDOFF_NO_DIRECTORY);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one')), R(MISSING_DIRECTORY_REASON));
  assert.equal(readFileSync(rec(worktree, 'slice_one.md'), 'utf8'), HANDOFF_NO_DIRECTORY);
  assert.equal(existsSync(rec(worktree, SESSION, 'pending.md')), false);
});

test('a Codex strict-tdd implementation dispatch with no recorded red is admitted', (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  const title = 'a Codex strict-tdd implementation dispatch with no recorded red is admitted';
  const log = join(worktree, '.claude', 'worklog', worklogFileName(git(repo, ['branch', '--show-current']).trim()));
  const strict = HANDOFF.replace('Construction mode: evidence-required', 'Construction mode: strict-tdd')
    .replace('Working directory: /tmp/job-558', `Working directory: ${worktree}`)
    + `Stage: implementation\nFrozen test: scripts/lib/codex-hook-adapters.test.mjs :: ${title}\nRed receipt: ${receiptLine(['node', '--test', `--test-name-pattern=${title}`, 'scripts/lib/codex-hook-adapters.test.mjs'])}\n`;
  save(log, `${receiptLine(['npm', 'run', 'lint'])}\n`);
  save(rec(worktree, 'slice_one.md'), strict);
  assert.deepEqual(runHook(repo, spawnCall(repo, 'slice_one')), OK);
  assert.equal(existsSync(rec(worktree, 'slice_one.md')), false);
  assert.equal(readFileSync(rec(worktree, SESSION, 'pending.md'), 'utf8'), strict);
});

// A starting builder bound to its handoff records the job's `build` event. The handoff is saved in a linked worktree on
// job/42 that alone carries the opt-in settings file, while the hook runs from the main checkout, so a record proves the
// root came from the bound worktree. The session is a Codex root-thread ID, since the recorder keeps only a session of
// its runtime's form, and the caller's session variables are dropped, so it can come only from the envelope. The state
// root is a fixture folder, so nothing is written under the real home.
const CODEX_SESSION = '019b2c3d-4e5f-7a6b-8c9d-0e1f2a3b4c5d';

function historyJob(t, { history = true, stateInCheckout = false } = {}) {
  const { root, repo } = freshRepo(t);
  git(repo, ['remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git']);
  git(repo, ['worktree', 'add', '-q', '-b', 'job/42', join(root, 'job')]);
  const worktree = top(join(root, 'job'));
  if (history) save(join(worktree, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"jobHistory":true}\n');
  const state = stateInCheckout ? join(worktree, 'state') : join(root, 'state');
  const env = { ...Object.fromEntries(Object.entries(FIXTURE_ENV).filter(([key]) => !['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID'].includes(key))), XDG_STATE_HOME: state };
  const file = join(state, 'fabraik', 'job-history', 'github.com', 'example-owner', 'example-repo', '42.jsonl');
  // Saves a handoff in the job worktree, dispatches it from the main checkout and starts the builder that binds it.
  const bindBuilder = (task, agent) => {
    save(rec(worktree, `${task}.md`), HANDOFF);
    assert.deepEqual(runHook(repo, spawnCall(repo, task, { session_id: CODEX_SESSION }), env), OK);
    return runHook(repo, start(repo, 'builder', { session_id: CODEX_SESSION, agent_id: agent }), env);
  };
  return { worktree, file, bindBuilder };
}

test('codex builder start records build once from the bound handoff', (t) => { // new behaviour
  const { file, bindBuilder } = historyJob(t);
  assert.deepEqual(bindBuilder('slice_one', AGENT), BOUND_RESULT);
  assert.deepEqual(bindBuilder('slice_two', 'agent-559'), BOUND_RESULT);
  assert.ok(existsSync(file), `no history file at ${file}`);
  const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
  assert.deepEqual(problems, []);
  assert.equal(records.length, 1, JSON.stringify(records));
  const { at, ...fields } = /** @type {Record<string, any>} */ (records[0]); // any because a parsed record's fields are read by name
  assert.equal(at.source, 'observed');
  assert.match(at.value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(fields, {
    schema: 1,
    event: { value: 'build', source: 'observed' },
    phase: { value: 'build', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'observed' },
    runtime: { value: 'codex', source: 'observed' },
    session: { value: CODEX_SESSION, source: 'observed' },
  });
});

test('codex builder start keeps its bound context when the history write fails', (t) => { // new behaviour
  const baseline = historyJob(t, { history: false }).bindBuilder('slice_one', AGENT);
  assert.deepEqual(baseline, BOUND_RESULT);
  // Codex reads plain stdout as context but a warning only from JSON, so a failed write moves the exact context into
  // `additionalContext` beside the failure line in `systemMessage`.
  const failing = historyJob(t, { stateInCheckout: true });
  const run = failing.bindBuilder('slice_one', AGENT);
  assert.equal(run.status, baseline.status, run.stderr);
  assert.equal(run.stderr, baseline.stderr);
  let output;
  try {
    output = JSON.parse(run.stdout);
  } catch {
    assert.fail(`stdout is not JSON: ${run.stdout}`);
  }
  assert.deepEqual(output, {
    systemMessage: 'job history: not recorded (build): state-root-in-checkout',
    hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: baseline.stdout },
  });
  assert.equal(existsSync(join(failing.worktree, 'state', 'fabraik')), false);
});

test('a handoff record saved in two worktrees is refused as ambiguous', async (t) => {
  const { root, repo } = freshRepo(t);
  git(repo, ['worktree', 'add', '-q', '-b', 'job/second', join(root, 'second')]);
  const worktree = top(repo);
  const secondTop = top(join(root, 'second'));
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  save(rec(secondTop, 'slice_one.md'), HANDOFF);
  assert.deepEqual(
    await direct(spawnCall(repo, 'slice_one')),
    R(AMBIGUOUS('slice_one', `${rec(worktree, 'slice_one.md')}, ${rec(secondTop, 'slice_one.md')}`)),
  );
  assert.equal(readFileSync(rec(worktree, 'slice_one.md'), 'utf8'), HANDOFF);
  assert.equal(readFileSync(rec(secondTop, 'slice_one.md'), 'utf8'), HANDOFF);
  save(rec(worktree, SESSION, `${AGENT}.md`), HANDOFF);
  save(rec(secondTop, SESSION, `${AGENT}.md`), HANDOFF);
  assert.deepEqual(await direct(call(repo)), R(UNBOUND));
});

test('a second builder dispatch before the first builder starts is refused as pending', async (t) => {
  const { root, repo } = freshRepo(t);
  git(repo, ['worktree', 'add', '-q', '-b', 'job/second', join(root, 'second')]);
  const worktree = top(repo);
  const secondTop = top(join(root, 'second'));
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one')), OK);
  save(rec(secondTop, 'slice_two.md'), HANDOFF);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_two')), R(PENDING(rec(worktree, SESSION, 'pending.md'))));
  assert.equal(readFileSync(rec(secondTop, 'slice_two.md'), 'utf8'), HANDOFF);
  assert.equal(existsSync(rec(secondTop, SESSION, 'pending.md')), false);
});

test('a builder dispatch with no saved handoff or an unusable name is refused', async () => {
  const { repo } = shared;
  assert.deepEqual(runHook(repo, spawnCall(repo, 'missing_task', { tool_name: 'spawn_agent' })), R(NO_SOURCE('missing_task')));
  assert.deepEqual(await direct(spawnCall(repo, '../escape')), R(BAD_TASK));
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one', { session_id: '../session' })), R(BAD_IDS));
});

test('unreadable payloads and unusable thread ids are refused', async () => {
  const { repo } = shared;
  assert.deepEqual(await direct('{not JSON'), R(UNREADABLE));
  // A caller id with no readable type is admitted: only an unparseable payload is refused.
  assert.deepEqual(await direct({ agent_id: 'agent-558', cwd: repo, tool_name: 'Bash', tool_input: { cmd: 'ls' } }), OK);
  // A non-string id is refused before it reaches a path.
  assert.deepEqual(await direct(call(repo, 'builder', 'Bash', { session_id: 42 })), R(BAD_IDS));
});

test('unreadable handoff records and a failed worktree listing refuse rather than pass', async (t) => {
  const { root, repo } = freshRepo(t);
  const worktree = top(repo);
  const sourcePath = rec(worktree, 'slice_one.md');
  const boundPath = rec(worktree, SESSION, `${AGENT}.md`);
  for (const path of [sourcePath, boundPath, rec(worktree, SESSION, 'pending.md')]) mkdirSync(path, { recursive: true });
  const notRegular = (path) => R(`the builder handoff guard could not use ${path}: it is a directory, not a regular file`);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one')), notRegular(sourcePath));
  assert.deepEqual(await direct(call(repo)), notRegular(boundPath));
  assert.deepEqual(await direct(start(repo, 'builder', { agent_id: 'agent-559' })), NOTE);
  assert.equal(existsSync(rec(worktree, SESSION, 'agent-559.md')), false);
  assert.deepEqual(
    await direct(call(repo), { env: { ...FIXTURE_ENV, GIT_DIR: join(root, 'missing') } }),
    R('the builder handoff guard could not list the worktrees: git exited 128'),
  );
  assert.deepEqual(
    await direct(spawnCall(repo, 'slice_two', { cwd: 42 })),
    R('the builder handoff guard could not list the worktrees: the hook payload carries no string cwd'),
  );
});

test('a dispatch whose saved handoff cannot be removed is refused and leaves no pending record', {
  skip: process.platform === 'win32'
    ? 'a directory permission cannot refuse an unlink on Windows'
    : /** @type {() => number} */ (process.getuid)() === 0 && 'root ignores directory permissions',
}, async (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  const sourcePath = rec(worktree, 'slice_one.md');
  save(sourcePath, HANDOFF);
  mkdirSync(rec(worktree, SESSION));
  chmodSync(rec(worktree), 0o555);
  try {
    assert.deepEqual(
      await direct(spawnCall(repo, 'slice_one')),
      R(`the builder handoff guard could not remove ${sourcePath}: EACCES`),
    );
  } finally {
    chmodSync(rec(worktree), 0o755);
  }
  assert.equal(existsSync(rec(worktree, SESSION, 'pending.md')), false);
  assert.equal(readFileSync(sourcePath, 'utf8'), HANDOFF);
});

test('a pending handoff binds only a usable builder thread of the session that dispatched it', async (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one')), OK);
  const pending = rec(worktree, SESSION, 'pending.md');
  assert.deepEqual(await direct(start(repo, 'builder', { session_id: 'session-other' })), NOTE);
  assert.equal(existsSync(pending), true);
  assert.deepEqual(await direct(start(repo, 'builder', { agent_id: '../agent-558' })), NOTE);
  assert.equal(existsSync(pending), true);
  assert.equal(existsSync(rec(worktree, 'agent-558.md')), false);
  assert.deepEqual(await direct(start(repo, 'explorer')), OK);
  assert.equal(existsSync(pending), true);
  assert.deepEqual(await direct(start(repo, 'builder-max')),
    { ...BOUND_RESULT, bound: { worktree, session: SESSION, builder: AGENT, text: HANDOFF } });
});

test('a builder path lists the worktrees only through the looked-up executable and refuses without one', async () => {
  const { repo } = shared;
  // Node standing in for git rejects `worktree list` as an unknown script, with exit status 1.
  assert.deepEqual(
    await direct(spawnCall(repo, 'slice_one'), { git: process.execPath }),
    R('the builder handoff guard could not list the worktrees: git exited 1'),
  );
  assert.deepEqual(
    await direct(spawnCall(repo, 'slice_one'), { git: null }),
    R('the builder handoff guard could not list the worktrees: no git.exe in an absolute PATH entry'),
  );
});

// Windows' default executable search tries the spawn's working directory before PATH, so a bare `git` run in a
// worktree holding a git.exe would run it. The planted git.exe is a copy of node, which would fail `worktree list`.
// Recurring cost: one copy of the node binary and one git start, on Windows only.
// Removal condition: remove when the guard no longer spawns git.
test('win32 the handoff guard ignores a planted executable in the job worktree', {
  skip: process.platform !== 'win32' && 'the working-directory executable search exists only on Windows',
}, async (t) => {
  const { repo } = freshRepo(t);
  const worktree = top(repo);
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  copyFileSync(process.execPath, join(repo, 'git.exe'));
  assert.deepEqual(await direct(spawnCall(repo, 'slice_one')), OK);
  assert.equal(readFileSync(rec(worktree, SESSION, 'pending.md'), 'utf8'), HANDOFF);
});

test('a handoff folder linked out of the worktree is refused and nothing outside it is touched', async (t) => {
  const { root, repo } = freshRepo(t);
  const worktree = top(repo);
  save(join(root, 'outside', 'slice_one.md'), HANDOFF);
  mkdirSync(join(worktree, '.claude', 'worklog'), { recursive: true });
  // A junction on Windows needs no privilege; the type is ignored elsewhere.
  symlinkSync(join(root, 'outside'), rec(worktree), 'junction');
  assert.deepEqual(
    await direct(spawnCall(repo, 'slice_one')),
    R(`the builder handoff guard could not use ${rec(worktree, 'slice_one.md')}: ${rec(worktree)} is a symlink, not a directory`),
  );
  assert.equal(readFileSync(join(root, 'outside', 'slice_one.md'), 'utf8'), HANDOFF);
  assert.equal(existsSync(join(root, 'outside', SESSION)), false);
});

test('1126 a Windows Codex question uses the canonical Coordinator launcher', {
  skip: !existsSync(new URL('./herdr-roster.mjs', import.meta.url)) && 'the Herdr roster module is absent',
}, async () => {
  const read = Reflect.get(adapters, 'readCodexQuestionIdentity');
  assert.equal(typeof read, 'function', 'the installed adapter exposes readCodexQuestionIdentity');

  const root = 'C:\\r';
  const session = '78ff8bfc-d56c-474f-adde-3a58a0e67124';
  const input = {
    session_id: session, cwd: root, hook_event_name: 'PreToolUse', tool_name: 'request_user_input',
    transcript_path: 'C:\\Users\\tester\\.codex\\sessions\\2026\\11\\27\\rollout-2026-11-27T21-01-00-78ff8bfc-d56c-474f-adde-3a58a0e67124.jsonl',
    turn_id: '01a211f4-d483-796c-b11f-735e1f7f7bbf', tool_use_id: 'call-preview-question',
    tool_input: { questions: [{ id: 'palette', header: 'Palette', question: 'Which palette?', options: [{ label: 'Blue', description: 'Cool colours' }] }] },
  };
  const launcher = 'C:\\r\\scripts\\coordinator.mjs';
  const args = ['launch', '--runtime', 'codex', '--login', 'owner'];
  const terminal = {
    address: 't5', state: 'live', cwd: root, pid: 5180, created_ms: 1795726188608,
    argv: ['powershell.exe', '-NoExit', '-Command', "& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'codex' '--login' 'owner'"],
    foreground: { argv: ['C:\\Program Files\\nodejs\\node.exe', launcher, ...args], cwd: root, name: 'node.exe', pid: 6080 },
    status: { app: 'codex', state: 'working' },
  };
  const listing = { spaces: [{ id: 'spproject1', name: 'r', folder: 'C:/r', machine: null,
    tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't5' }] }] }] };
  const result = (value) => ({ code: 0, stdout: JSON.stringify(value), stderr: '' });
  const observe = (raw = terminal, callback = input) => read({
    input: callback, operatingRoot: root, platform: 'win32',
    env: { HC_TERMINAL_ID: 't5', CODEX_THREAD_ID: session, FABRAIK_COORDINATED_COORDINATOR: '1' },
    async hc(words) {
      assert.deepEqual(words, ['get', 't5', '--json']);
      return result(raw);
    },
    async herdrApp(words) {
      assert.deepEqual(words, ['ls']);
      return result(listing);
    },
  });
  const identity = { role: 'coordinator', terminal: 't5', terminalPid: 6080, terminalCreatedMs: 1795726188608, repository: 'C:\\r' };
  assert.deepEqual(await observe(), identity);
  const other = 'C:\\elsewhere\\scripts\\coordinator.mjs';
  assert.equal(await observe({ ...terminal, foreground: { ...terminal.foreground, argv: [terminal.foreground.argv[0], other, ...args] } }), undefined);
  assert.equal(await observe({ ...terminal, status: { app: 'claude-code', state: 'working' } }), undefined);
  assert.equal(await observe(terminal, { ...input, turn_id: '' }), undefined);
  assert.deepEqual(await observe({ ...terminal, created_ms: 1795726188609 }), { ...identity, terminalCreatedMs: 1795726188609 });
});

// The handoff guard's environment in an enrolled job's terminal: the job's own PATH and state, its terminal address and
// any `extra` mark.
const jobHookEnv = (job, extra = {}) => ({ ...FIXTURE_ENV, ...job.env, HC_TERMINAL_ID: 't14g', ...extra });
const withoutHomeMarks = (argv) => argv.filter((word) => !/^(?:PRE_APPROVED_RUN_REPO|FABRAIK_WORKFLOW_ROOT)=/.test(word));
const FIND_JOB_WORKTREE = 'Blocked: the builder handoff guard could not find this Home job\'s worktree: its launch, binding or registered job worktree could not be verified.\n';

// existing behaviour
test("437 a Home-board Codex job's builder dispatch still takes its handoff from the Home's registered worktree", LINUX_HERDR, async (t) => {
  const job = await enrolledCodexJob(t, ({ terminal }) => {
    terminal.argv = withoutHomeMarks(terminal.argv);
    delete terminal.labels['fabraik.repository'];
    delete terminal.labels['fabraik.workflow'];
  });
  const worktree = join(job.dir, 'home-job-7');
  git(job.home, ['worktree', 'add', '-q', '-b', 'job/7', worktree]);
  save(rec(worktree, 'slice_one.md'), HANDOFF);
  const env = jobHookEnv(job, { PRE_APPROVED_RUN_CARD: '7' });
  assert.deepEqual(await direct(spawnCall(job.home, 'slice_one', { session_id: job.thread }), { env, operatingRoot: job.home }), OK);
  assert.equal(readFileSync(rec(worktree, job.thread, 'pending.md'), 'utf8'), HANDOFF);
});

// new behaviour
test("437 a Home Codex job's builder dispatch takes its handoff only from its own job worktree and binds its builder there", LINUX_HERDR, async (t) => {
  const job = await enrolledCodexBind(t, undefined, undefined, { worktree: true });
  assert.equal(job.result, '', job.result);
  save(rec(job.worktree, 'slice_one.md'), HANDOFF);
  // The terminal alone marks the job as an enrolled project's: the hook's own environment carries no launch mark.
  const options = { env: jobHookEnv(job), operatingRoot: job.home };
  assert.deepEqual(await direct(spawnCall(job.home, 'slice_one', { session_id: job.thread }), options), OK);
  assert.equal(readFileSync(rec(job.worktree, job.thread, 'pending.md'), 'utf8'), HANDOFF);
  const started = await direct(start(job.home, 'builder', { session_id: job.thread }), options);
  assert.deepEqual([started.status, started.stdout, started.bound?.worktree], [0, BOUND_RESULT.stdout, job.worktree]);
  assert.equal(readFileSync(rec(job.worktree, job.thread, `${AGENT}.md`), 'utf8'), HANDOFF);
  assert.deepEqual(await direct(call(job.worktree, 'builder', 'Bash', { session_id: job.thread }), options), OK);
});

// new behaviour
test("437 ANTI-REGRESSION: a Home Codex job's builder dispatch refuses a handoff outside its own job worktree, at another path or branch, or under an unproven binding", LINUX_HERDR, async (t) => {
  const task = 'slice_one';
  const refused = { status: 2, stdout: '', stderr: FIND_JOB_WORKTREE };
  const worktreeAt = (job, name, branch) => {
    const path = join(job.home, 'worktrees', 'product', name);
    git(job.clone, ['worktree', 'add', '-q', '-b', branch, path]);
    return path;
  };
  /** @type {[string, Parameters<typeof enrolledCodexJob>[2], ((fixture: EnrolledFixture) => void) | undefined, (job: EnrolledJob) => string, object, { session?: string, mark?: Record<string, string> }?][]} */
  const rows = [
    ['the handoff only in the Home root', { worktree: true }, undefined, (job) => job.home, { status: 2, stdout: '', stderr: `Blocked: ${NO_SOURCE(task)}.\n` }, {}],
    ['job/8 registered at the job-7 path', {}, undefined, (job) => worktreeAt(job, 'job-7', 'job/8'), refused, {}],
    ['job/7 registered only at job-7-alt', {}, undefined, (job) => worktreeAt(job, 'job-7-alt', 'job/7'), refused, {}],
    ['no binding record', { worktree: true }, undefined, (job) => {
      unlinkSync(job.bindingPath);
      return job.worktree;
    }, refused, {}],
    ['a retained binding of an earlier launch', { worktree: true }, undefined, (job) => {
      const record = JSON.parse(readFileSync(job.bindingPath, 'utf8'));
      writeFileSync(job.bindingPath, JSON.stringify({ ...record, runStart: '2026-11-04T11:00:00Z', terminalCreatedMs: record.terminalCreatedMs - 1000 }));
      return job.worktree;
    }, refused, {}],
    ['a session other than the binding thread', { worktree: true }, undefined, (job) => job.worktree, refused, { session: SESSION }],
    ['only the workflow root marked, under an unmarked terminal', { worktree: true }, ({ terminal, reads }) => {
      reads.hc[1] = [['get', 't14g', '--json'], { ...terminal, argv: withoutHomeMarks(terminal.argv) }];
    }, (job) => job.worktree, refused, { mark: { FABRAIK_WORKFLOW_ROOT: '/workflow' } }],
    ['a Home launch whose terminal fails verification, with the handoff in the Home root', { worktree: true }, ({ terminal, reads }) => {
      const labels = { ...terminal.labels };
      delete labels['fabraik.role'];
      reads.hc[1] = [['get', 't14g', '--json'], { ...terminal, labels }];
    }, (job) => job.home, refused, {}],
  ];
  for (const [row, options, change, prepare, expected, { session, mark } = {}] of rows) {
    const job = await enrolledCodexBind(t, change, undefined, options);
    assert.equal(job.result, '', `${row}: ${job.result}`);
    const source = prepare(job);
    save(rec(source, `${task}.md`), HANDOFF);
    const id = session ?? job.thread;
    assert.deepEqual(await direct(spawnCall(job.home, task, { session_id: id }), { env: jobHookEnv(job, mark), operatingRoot: job.home }), expected, row);
    for (const place of new Set([source, job.worktree, job.home])) assert.equal(existsSync(rec(place, id, 'pending.md')), false, `${row}: no pending record in ${place}`);
    assert.equal(readFileSync(rec(source, `${task}.md`), 'utf8'), HANDOFF, `${row}: the source is intact`);
  }
});

const CHILD_THREAD = '123e4567-e89b-42d3-a456-426614174437';
const CHILD_STAGE = `${BIND_UNAVAILABLE}the native child thread, its spawn edge from the bound root thread or that thread's writer lock could not be verified`;
const CHILD_PUBLISHES_NOTHING = `${BIND_UNAVAILABLE}a child thread publishes nothing; its root job thread delivers`;

// The index Codex keeps in `folder`, replaced by one whose spawn edges are `edges`, each [parent, child]; `table: false`
// leaves the edge table out.
function spawnIndex(folder, edges, { table = true } = {}) {
  const path = join(folder, 'state_5.sqlite');
  rmSync(path, { force: true });
  mkdirSync(folder, { recursive: true });
  const index = new DatabaseSync(path);
  try {
    index.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT);');
    if (table) {
      index.exec('CREATE TABLE thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY);');
      const add = index.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)');
      for (const [parent, child] of edges) add.run(parent, child);
    }
  } finally {
    index.close();
  }
}

/** @typedef {{ terminal: EnrolledFixture['terminal'], payload: Record<string, unknown> & { tool_input: { command: string, workdir: string } } }} ChildRow */

// A bound enrolled job's child thread calls Bash for a read in the job worktree: its own rollout, the root's one spawn
// edge to it in the Codex home's index, and the read checked while the fake Codex process stays live. After the bind,
// `child` changes one fact of the row, its payload, the terminal Herdr reports or the files, and `codex` gives what
// differs in the fake process during the child's call. Returns the checked binding or the refusal, and what the call
// handed to `observeCheckout`.
/** @param {import('node:test').TestContext} t @param {{ change?: (fixture: EnrolledFixture) => void, codex?: (job: EnrolledJob) => object, options?: Parameters<typeof enrolledCodexJob>[2], child?: (job: EnrolledJob, row: ChildRow) => void }} [setup] */
async function enrolledCodexChild(t, { change, codex = () => ({}), options = { worktree: true, pinnedList: [] }, child = () => {} } = {}) {
  const job = await enrolledCodexBind(t, change, undefined, options);
  assert.equal(job.result, '', job.result);
  const rollout = rolloutOf(job.files.codexHome, CHILD_THREAD);
  writeFileSync(rollout, '');
  spawnIndex(job.files.codexHome, [[job.thread, CHILD_THREAD]]);
  /** @type {ChildRow} */
  const row = {
    terminal: structuredClone(job.terminal),
    payload: {
      hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-437', session_id: job.thread,
      agent_id: CHILD_THREAD, agent_type: 'builder', cwd: job.home, transcript_path: rollout,
      tool_input: { command: 'git rev-parse HEAD', workdir: job.worktree },
    },
  };
  child(job, row);
  /** @type {unknown[]} */
  const observed = [];
  const restore = fakeCodexProcess(t, { ...job.codex, ...codex(job) });
  try {
    const outcome = await adapters.readCodexHerdrDeliveryBinding({
      herdr: { terminal: row.terminal }, payload: row.payload, operatingRoot: job.home, env: job.env,
      observeCheckout: (value) => { observed.push(value); },
    }).then((value) => ({ value: /** @type {Record<string, unknown>} */ (value), error: undefined }),
      (error) => ({ value: undefined, error }));
    return { ...job, ...outcome, observed };
  } finally {
    restore();
  }
}

// The index location Codex reads from this variable must not leak in from the machine running the test.
/** @param {import('node:test').TestContext} t */
function unsetCodexSqliteHome(t) {
  const sqliteHome = process.env.CODEX_SQLITE_HOME;
  delete process.env.CODEX_SQLITE_HOME;
  t.after(() => {
    if (sqliteHome === undefined) delete process.env.CODEX_SQLITE_HOME;
    else process.env.CODEX_SQLITE_HOME = sqliteHome;
  });
}

// new behaviour
test('a Codex child of a home job is admitted where the pinned project list names a clone by projects/<name>', LINUX_HERDR, async (t) => {
  unsetCodexSqliteHome(t);
  const other = { name: 'other', path: 'projects/other', repository: 'o/other', repositoryId: 'R_other',
    board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true };
  const { error, value, worktree } = await enrolledCodexChild(t, {
    options: { worktree: true, pinnedList: [other] },
    child: (job) => { git(job.home, ['init', '-q', join(job.home, 'projects', 'other')]); },
  });
  assert.equal(error, undefined, error?.message);
  assert.deepEqual([value?.worktree, value?.bound], [worktree, { card: 7, project: 'product' }]);
});

// new behaviour
test('437 ANTI-REGRESSION: the Herdr binding guard admits only a direct child of a bound Home Codex job proven by its spawn edge, and refuses every other child thread', LINUX_HERDR, async (t) => {
  unsetCodexSqliteHome(t);

  const control = await enrolledCodexChild(t);
  assert.equal(control.error, undefined, control.error?.message);
  assert.deepEqual([control.value?.worktree, control.value?.bound, control.value?.runUnavailable],
    [control.worktree, { card: 7, project: 'product' }, CHILD_PUBLISHES_NOTHING]);
  assert.deepEqual(control.observed, [], 'a child thread records no checkout witness');

  // A coordinated clone outside the Home holds the Codex home; only the pinned list names it, through a symlink.
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'codex-child-alias-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  git(outside, ['init', '-q', 'other']);
  const alias = join(outside, 'other-alias');
  symlinkSync(join(outside, 'other'), alias);
  const other = { name: 'other', path: alias, repository: 'o/other', repositoryId: 'R_other',
    board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true };
  const GRANDCHILD = '123e4567-e89b-42d3-a456-426614174438';
  const ALTERNATE_ROOT = '123e4567-e89b-42d3-a456-426614174001';
  const alternateLock = (job) => join(dirname(job.files.lockFile), `${ALTERNATE_ROOT}.lock`);
  const ROOT_STAGE = `${BIND_UNAVAILABLE}the native root callback or its thread writer lock could not be verified`;
  const BINDING_STAGE = `${BIND_UNAVAILABLE}the checked binding does not match the live native job, launch or root thread`;
  const HOME_STAGE = `${BIND_UNAVAILABLE}the home job binding does not match its labels, launch marks or native roster placement`;
  const CHECKOUT_STAGE = `${BIND_UNAVAILABLE}the Bash working directory could not be verified`;
  /** @type {[string, Parameters<typeof enrolledCodexChild>[1], string][]} */
  const rows = [
    ['no edge', { child: (job) => spawnIndex(job.files.codexHome, []) }, CHILD_STAGE],
    ['an edge to another child only', {
      child: (job) => spawnIndex(job.files.codexHome, [[job.thread, '123e4567-e89b-42d3-a456-426614174439']]),
    }, CHILD_STAGE],
    ['a grandchild edge', { child: (job, row) => {
      spawnIndex(job.files.codexHome, [[job.thread, CHILD_THREAD], [CHILD_THREAD, GRANDCHILD]]);
      const rollout = rolloutOf(job.files.codexHome, GRANDCHILD);
      writeFileSync(rollout, '');
      Object.assign(row.payload, { agent_id: GRANDCHILD, transcript_path: rollout });
    } }, CHILD_STAGE],
    ["the transcript is the root's rollout", { child: (job, row) => { row.payload.transcript_path = job.files.rollout; } }, CHILD_STAGE],
    ['CODEX_SQLITE_HOME names a worktree-local index holding matching data', { child: (job) => {
      const folder = join(job.worktree, 'codex-index');
      spawnIndex(folder, [[job.thread, CHILD_THREAD]]);
      process.env.CODEX_SQLITE_HOME = folder;
    } }, CHILD_STAGE],
    ['the Codex home inside the job worktree', { options: { worktree: true, pinnedList: [], codexInWorktree: true } }, CHILD_STAGE],
    // Here the list names it projects/other, and the Home's folder of that name is the symlink.
    ['the Codex home inside a clone only the pinned list names, through a symlink', {
      options: { worktree: true, pinnedList: [{ ...other, path: 'projects/other' }], codexHome: join(outside, 'other', 'codex') },
      child: (job) => symlinkSync(join(outside, 'other'), join(job.home, 'projects', 'other')),
    }, CHILD_STAGE],
    ['the pinned list replaced by a local Git replace ref that omits the clone holding the Codex home', {
      options: { worktree: true, pinnedList: [other], codexHome: join(outside, 'other', 'codex-replaced') },
      child: (job) => {
        const path = 'refs/remotes/origin/main:.agents/home-projects.json';
        const listed = JSON.parse(git(job.home, ['show', path]));
        const original = git(job.home, ['rev-parse', path]).trim();
        const replacement = spawnSync('git', ['hash-object', '-w', '--stdin'], {
          cwd: job.home, encoding: 'utf8', env: FIXTURE_ENV, input: JSON.stringify({ projects: listed.projects.slice(0, 1) }),
        }).stdout.trim();
        git(job.home, ['replace', original, replacement]);
      },
    }, CHILD_STAGE],
    ['no index', { child: (job) => rmSync(join(job.files.codexHome, 'state_5.sqlite')) }, CHILD_STAGE],
    ['no edge table', { child: (job) => spawnIndex(job.files.codexHome, [], { table: false }) }, CHILD_STAGE],
    ['an agent_id equal to the session_id', { child: (job, row) => {
      row.payload.agent_id = job.thread;
      row.payload.transcript_path = job.files.rollout;
      spawnIndex(job.files.codexHome, [[job.thread, job.thread]]);
    } }, CHILD_STAGE],
    ['an agent_id that is not a UUID', { child: (job, row) => {
      const rollout = rolloutOf(job.files.codexHome, AGENT);
      writeFileSync(rollout, '');
      row.payload.agent_id = AGENT;
      row.payload.transcript_path = rollout;
      spawnIndex(job.files.codexHome, [[job.thread, AGENT]]);
    } }, CHILD_STAGE],
    ['only agent_type present', { child: (job, row) => { delete row.payload.agent_id; } }, CHILD_STAGE],
    ['no binding record', { child: (job) => unlinkSync(job.bindingPath) }, BINDING_STAGE],
    ['an alternate root session whose lock the job process holds, with its own edge', {
      child: (job, row) => {
        closeSync(openSync(alternateLock(job), 'wx'));
        spawnIndex(job.files.codexHome, [[ALTERNATE_ROOT, CHILD_THREAD]]);
        row.payload.session_id = ALTERNATE_ROOT;
      },
      codex: (job) => {
        const ino = lstatSync(alternateLock(job), { bigint: true }).ino;
        const held = heldLock(job.terminal.pid, job.files.lockFile);
        return { locks: () => held() + flockLine(job.terminal.pid, ino) };
      },
    }, BINDING_STAGE],
    ['the repository label changed after bind', {
      child: (job, row) => { row.terminal.labels['fabraik.repository'] = 'R_other'; },
    }, HOME_STAGE],
    ['a sibling worktree workdir', { child: (job, row) => {
      const sibling = join(job.home, 'worktrees', 'product', 'job-8');
      git(job.clone, ['worktree', 'add', '-q', '-b', 'job/8', sibling]);
      row.payload.tool_input.workdir = sibling;
    } }, CHECKOUT_STAGE],
    ['a child of a plain version 1 job', { child: (job, row) => {
      row.terminal.argv = withoutHomeMarks(row.terminal.argv);
      delete row.terminal.labels['fabraik.repository'];
      delete row.terminal.labels['fabraik.workflow'];
      const record = JSON.parse(readFileSync(job.bindingPath, 'utf8'));
      for (const field of ['projectRoot', 'spaceId', 'tabId', 'workflow']) delete record[field];
      writeFileSync(job.bindingPath, JSON.stringify({ ...record, version: 1 }));
    } }, ROOT_STAGE],
  ];
  for (const [row, setup, message] of rows) {
    try {
      const { error } = await enrolledCodexChild(t, setup);
      assert.equal(error?.message, message, row);
      assert.equal(error.cause, 'launch', `${row}: a launch refusal`);
    } finally {
      delete process.env.CODEX_SQLITE_HOME;
    }
  }
});
