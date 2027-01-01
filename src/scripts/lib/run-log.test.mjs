// run-log.test.mjs — scripts/run-log.mjs writes what actually happened.
//
// The log line is what a pull request body quotes as machine-written evidence, so the three
// outcomes must be distinguishable: a real exit code, a signal, and a command that never started.
// Mutation: collapse the spawn-failure branch back to `exit 1` and the third case goes red.
// Each receipt also records the commit, the working-tree state and a fingerprint of the uncommitted changes (diff=); an unknown state never reads as clean.
// Resolution of bare npm/npx runs with the platform set to win32, so removing it turns the npm/npx subtest red on every platform.
// As the shim does, a CLI under the global prefix npm-prefix.js prints wins; always use the CLI beside the shim and the prefix subtest goes red.
// Each run gets its own temporary folder, removed afterwards and counted in the receipt's temp= field. The run-folder
// cases point the parent temporary folder at a fresh folder no other process writes, so an entry there is the run's own.
// A plain `node --test` run also records its totals and each test that did not pass in tests=; a failure's code and
// first message line go only to the reasons line after the receipt, and an outcome report that fails any check reads unread.
// `--exact-test` runs only the named tests and fails unless each title matched one executed test and nothing else ran;
// a command whose tests it cannot count is refused before it starts.
// Most subtests call `main` in-process; command-line cases keep Git off PATH unless the claim needs real repository state. Receipt applicability and fingerprint cases use real Git to observe commits, status and file content.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as spawnChild, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs, { appendFileSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, realpathSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main, parseReceipt } from '../run-log.mjs';
import { parseJobHistory } from './job-history.mjs';
import { withoutHostNpm } from './posix-shell.mjs';
import { runFolderPrefix } from './run-folder.mjs';
import { parseReceiptAnyScope } from './run-receipt.mjs';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../run-log.mjs');
// A host that picks its own reporter, as the installed-copy suite does, would turn off the reporter these tests prove;
// Windows reads any spelling of NODE_OPTIONS, so every spelling goes.
const TEST_ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'NODE_OPTIONS'));
delete TEST_ENV.RUN_LOG_RERUN_REASON;
delete TEST_ENV.RUN_LOG_TEMP;
const NO_POSIX_SIGNALS = process.platform === 'win32' && 'POSIX signals and /bin/sh do not exist on Windows; a killed child exits 1 there';

function withDir(fn) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'run-log-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function withRepo(fn) {
  withDir((repo) => {
    spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: repo });
    fn(repo);
  });
}

function run(repo, args, { env = TEST_ENV } = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env });
}

// The spawn result of a program that does not exist: Git off PATH, or a command that cannot be started.
function notFound() {
  return { error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }) };
}

// A spawnSync stand-in for `main`: `git` answers every Git call (node's own spawnSync gives real Git) and `child`
// answers everything else. `calls` records each call's file, arguments and options.
/** @typedef {(file: string, args: string[], options?: object) => { status?: number | null, signal?: string | null, error?: Error, stdout?: string | Buffer, stderr?: string | Buffer }} SpawnStub */
/** @param {{ git?: SpawnStub, child?: SpawnStub }} [stubs] */
function fakeSpawn({ git = notFound, child = () => ({ status: 0 }) } = {}) {
  /** @type {{ file: string, args: string[], options?: object }[]} */
  const calls = [];
  const spawn = (file, args, options) => {
    calls.push({ file, args, options });
    return file === 'git' ? git(file, args, options) : child(file, args, options);
  };
  return { spawnSync: spawn, calls };
}

// A Git that answers the four questions run-log asks from the current `state()`: `head` is a commit or null (unborn), `status` is porcelain output.
function fakeGit(state) {
  return (file, args, options) => {
    const { head, status } = state();
    const [verb, flag] = args;
    if (verb === 'branch') return { status: 0, stdout: 'job/42\n' };
    if (verb === 'rev-parse' && flag === '--show-toplevel') return { status: 0, stdout: options.cwd };
    if (verb === 'rev-parse' && flag === '--verify') return head === null ? { status: 128 } : { status: 0, stdout: `${head}\n` };
    if (verb === 'status') return { status: 0, stdout: status };
    throw new Error(`unexpected git call: ${args.join(' ')}`);
  };
}

// Runs `main` in-process against the given dependencies, collecting what it prints instead of printing it.
function runMain(dir, args, dependencies = {}) {
  let stdout = '';
  let stderr = '';
  const output = {
    log: (message) => { stdout += `${message}\n`; },
    error: (message) => { stderr += `${message}\n`; },
  };
  const { exitCode, signal, check } = main(args, { spawnSync: fakeSpawn().spawnSync, env: withoutHostNpm(TEST_ENV), cwd: dir, output, ...dependencies });
  return { exitCode, signal, check, stdout, stderr };
}

// The file and arguments of every call that is not Git.
function started(calls) {
  return calls.filter(({ file }) => file !== 'git').map(({ file, args }) => [file, args]);
}

function npmBin(dir, file) {
  return join(dir, 'node_modules', 'npm', 'bin', file);
}

// A fake npm install: npm.cmd and npx.cmd, with their CLI scripts and npm-prefix.js beside them when asked. Only the files' existence matters.
function withFakeNpm(fn, { cli = true, prefixScript = false } = {}) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'run-log-npm-'));
  try {
    mkdirSync(npmBin(dir, ''), { recursive: true });
    if (prefixScript) writeFileSync(npmBin(dir, 'npm-prefix.js'), '');
    for (const tool of ['npm', 'npx']) {
      writeFileSync(join(dir, `${tool}.cmd`), '');
      if (cli) writeFileSync(npmBin(dir, `${tool}-cli.js`), '');
    }
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A fake global prefix; its npm and npx CLI scripts, when present, are empty files.
function withFakePrefix(fn, { cli = true } = {}) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'run-log-prefix-'));
  try {
    mkdirSync(npmBin(dir, ''), { recursive: true });
    if (cli) for (const tool of ['npm', 'npx']) writeFileSync(npmBin(dir, `${tool}-cli.js`), '');
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The child answers for a fake npm: the prefix query prints a junk line and then `prefix`, as npm-prefix.js's last line is the prefix; any other child exits `status`.
function prefixAnswer(prefixJs, prefix, status) {
  return (file, args) => (args[0] === prefixJs ? { status: 0, stdout: `junk\n${prefix}\n` } : { status });
}

// PATH replaced whatever its case, since Windows environment names are case-insensitive.
function envWithPath(path, extra = {}) {
  const env = Object.fromEntries(Object.entries(TEST_ENV).filter(([key]) => key.toUpperCase() !== 'PATH'));
  return { ...env, ...extra, PATH: path };
}

// Outside a repository run-log names the log detached.md.
function detachedReceipt(dir) {
  return receiptFields(readFileSync(join(dir, '.claude', 'worklog', 'detached.md'), 'utf8').trimEnd().split('\n').at(-1));
}

const IDENTITY = ['-c', 'user.name=run-log-test', '-c', 'user.email=run-log@example.invalid'];

function commit(repo) {
  const r = spawnSync('git', [...IDENTITY, 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

function head(repo) {
  return spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
}

function git(repo, ...args) {
  const r = spawnSync('git', [...IDENTITY, ...args], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

// A commit holding one tracked file, and a .gitignore for .claude/ so the receipts the runs write are not part of the tree, as in the real repository.
function seed(repo) {
  writeFileSync(join(repo, '.gitignore'), '.claude/\n');
  writeFileSync(join(repo, 'tracked.txt'), 'committed\n');
  git(repo, 'add', '.gitignore', 'tracked.txt');
  git(repo, 'commit', '-q', '-m', 'seed');
}

// One more run of a passing command against the repository's real Git; returns the receipt line it appended. `child` runs in place of the command.
function runReal(repo, label, child) {
  const r = runMain(repo, [label, '--', process.execPath, '-e', 'process.exit(0)'], {
    spawnSync: fakeSpawn({ git: spawnSync, child }).spawnSync,
  });
  assert.equal(r.exitCode, 0, r.stderr);
  const line = logLines(repo).at(-1);
  assert.ok(line, 'the run wrote no receipt line');
  return line;
}

const HEX16 = /^[0-9a-f]{16}$/;

// The fingerprint a receipt line ends with.
function diffOf(line) {
  const match = line.match(/ tree=\w+ diff=(\S+)$/);
  assert.ok(match, `the receipt must end with a diff= field: ${line}`);
  return match[1];
}

function logLines(repo, file = 'job_42.md') {
  const lines = readFileSync(join(repo, '.claude', 'worklog', file), 'utf8').trim().split('\n');
  lines.forEach(receiptFields);
  return lines;
}

// Every stored receipt must retain complete timing, including unsuccessful child outcomes.
function receiptFields(line) {
  const match = line.match(/^- ([^ ]+) \| (.*?) \| `([^`]*)` \| (.*?) \| completed=([^ ]+) \| elapsedMs=(\d+(?:\.\d+)?) \| rerunReason=`([^`]*)` \| (?:temp=(\S+) \| )?(?:tests=(?:unread|`[^`]*`) \| )?(?:scope=(?:root|unknown) \| )?(head=.* tree=.*)$/);
  assert.ok(match, line);
  const [, started, label, argv, outcome, completed, elapsedMs, reason, temp, state] = match;
  for (const timestamp of [started, completed]) {
    assert.equal(new Date(timestamp).toISOString(), timestamp, 'timestamps must be canonical UTC');
  }
  return { started, label, command: JSON.parse(argv), outcome, completed, elapsedMs: Number(elapsedMs), rerunReason: JSON.parse(reason), temp, state };
}

// Both clocks start fixed and move only when told. Each attempted Git call, even one that fails to start, advances them by a distinct, excluded amount.
function fakeClock() {
  let tick = 1000000000n;
  let utc = Date.parse('2026-09-26T10:00:00.000Z');
  return {
    now: () => new Date(utc),
    hrtime: () => tick,
    afterGit() {
      tick += 1000000000n;
      utc += 1000;
    },
    afterChild() {
      tick += 137500000n;
      utc += 2000;
    },
  };
}

test('command receipt contract', async (t) => {
  await t.test('monotonic child duration and UTC boundaries exclude Git snapshots for every outcome', () => {
    withDir((dir) => {
      const nodeExit = (code) => [process.execPath, '-e', `process.exit(${code})`];
      const cases = [
        { command: nodeExit(0), result: { status: 0 }, exitCode: 0, signal: undefined, outcome: 'exit 0' },
        { command: nodeExit(3), result: { status: 3 }, exitCode: 3, signal: undefined, outcome: 'exit 3' },
        { command: [process.execPath, '-e', 'process.kill(process.pid, "SIGKILL")'], result: { status: null, signal: 'SIGKILL' }, exitCode: undefined, signal: 'SIGKILL', outcome: 'killed by SIGKILL' },
        { command: ['definitely-not-a-command-xyz'], result: notFound(), exitCode: 127, signal: undefined, outcome: 'spawn failed (ENOENT)' },
      ];
      for (const { command, result, exitCode, signal, outcome } of cases) {
        const clock = fakeClock();
        const { spawnSync: spawn } = fakeSpawn({
          git: () => {
            clock.afterGit();
            return notFound();
          },
          child: () => {
            clock.afterChild();
            return result;
          },
        });
        const r = runMain(dir, ['deterministic clock', '--', ...command], { spawnSync: spawn, now: clock.now, hrtime: clock.hrtime });
        assert.equal(r.exitCode, exitCode, r.stderr);
        assert.equal(r.signal, signal);
        const receipt = receiptFields(logLines(dir, 'detached.md').at(-1));
        assert.deepEqual(receipt.command, command);
        assert.equal(receipt.outcome, outcome);
        assert.equal(receipt.elapsedMs, 137.5, 'the child advances 137.5 milliseconds; each Git call advances a separate second');
        assert.equal(new Date(receipt.completed).getTime() - new Date(receipt.started).getTime(), 2000, 'only the child advances UTC by two seconds');
        assert.equal(receipt.rerunReason, null, 'absent context must not imply a first run');
      }
    });
  });

  await t.test('receipt timestamps are the real UTC time around the run', () => {
    withDir((dir) => {
      const before = Date.now();
      const r = runMain(dir, ['real UTC observer', '--', process.execPath, '-e', 'process.exit(0)']);
      const after = Date.now();
      assert.equal(r.exitCode, 0, r.stderr);
      const receipt = receiptFields(logLines(dir, 'detached.md')[0]);
      assert.ok(before <= Date.parse(receipt.started), 'the start must not precede the run');
      assert.ok(Date.parse(receipt.started) <= Date.parse(receipt.completed));
      assert.ok(Date.parse(receipt.completed) <= after, 'the completion must not follow the run');
    });
  });

  await t.test('explicit rerun context round-trips exactly without Markdown or control injection', () => {
    withDir((dir) => {
      for (const [index, reason] of ['  Changed the assertion  ', 'line\nbreak\r\t` | <tag>&\b\x1f\x7f\u0085\u2028\u2029'].entries()) {
        const r = runMain(dir, ['explicit rerun', '--', process.execPath, '-e', 'process.exit(0)'], {
          env: { ...TEST_ENV, RUN_LOG_RERUN_REASON: reason },
        });
        assert.equal(r.exitCode, 0, r.stderr);
        const lines = logLines(dir, 'detached.md');
        const line = lines.at(-1);
        assert.ok(line, 'the invocation wrote no receipt line');
        assert.equal(lines.length, index + 1, 'each invocation adds exactly one receipt line');
        assert.equal([...line.matchAll(/`/g)].length, 4, 'only the command and reason delimiters remain');
        const reasonMatch = line.match(/\| rerunReason=`([^`]*)` \|/);
        assert.ok(reasonMatch, 'the receipt line has no rerunReason field');
        const field = reasonMatch[1];
        assert.doesNotMatch(field, /[|<>&\u007f-\u009f\u2028\u2029]/);
        assert.equal(receiptFields(line).rerunReason, reason);
      }
    });
  });

  await t.test('blank rerun context is a usage error before any child or receipt is created', () => {
    withDir((dir) => {
      for (const reason of ['', ' \t\r\n']) {
        const { spawnSync: spawn, calls } = fakeSpawn();
        const r = runMain(dir, ['invalid rerun', '--', process.execPath, '-e', 'process.exit(0)'], {
          spawnSync: spawn,
          env: { ...TEST_ENV, RUN_LOG_RERUN_REASON: reason },
        });
        assert.equal(r.exitCode, 2, r.stderr);
        assert.match(r.stderr, /RUN_LOG_RERUN_REASON must be nonblank/);
        assert.deepEqual(calls, [], 'nothing may be started, not even Git');
        assert.throws(() => logLines(dir, 'detached.md'), /ENOENT/);
      }
    });
  });

  await t.test('a passing and a failing command are logged with their real exit codes and propagated', () => {
    withDir((dir) => {
      const env = envWithPath(dir);
      const ok = run(dir, ['focused test', '--', process.execPath, '-e', 'process.exit(0)'], { env });
      assert.equal(ok.status, 0, ok.stderr);
      const red = run(dir, ['mutation red', '--', process.execPath, '-e', 'process.exit(3)'], { env });
      assert.equal(red.status, 3, red.stderr);
      const lines = logLines(dir, 'detached.md');
      assert.equal(lines.length, 2);
      assert.equal(ok.stdout.trimEnd(), lines[0], 'the command line prints the receipt it wrote');
      assert.equal(red.stdout.trimEnd(), lines[1], 'the command line prints the receipt it wrote');
      const passing = lines[0].match(/^- \d{4}-\d{2}-\d{2}T[^ ]+ \| focused test \| `([^`]*)` \| exit 0 \| .* \| head=unknown tree=unknown diff=unknown$/);
      assert.ok(passing, 'the passing receipt must retain its timestamp, label, command field, and exit code');
      assert.deepEqual(JSON.parse(passing[1]), [process.execPath, '-e', 'process.exit(0)']);
      assert.match(lines[1], /\| mutation red \| .* \| exit 3 \| .* \| head=unknown tree=unknown diff=unknown$/);
    });
  });

  await t.test('bare npm and npx start npm\'s CLI, propagate its exit code, and record the command as written', () => {
    withDir((dir) => {
      withFakeNpm((npmDir) => {
        for (const command of [['npm', 'run', 'lint'], ['npx', '--version']]) {
          const { spawnSync: spawn, calls } = fakeSpawn({ child: () => ({ status: 7 }) });
          const r = runMain(dir, ['package manager', '--', ...command], { spawnSync: spawn, env: envWithPath(npmDir), platform: 'win32' });
          assert.equal(r.exitCode, 7, r.stderr);
          assert.deepEqual(started(calls), [[process.execPath, [npmBin(npmDir, `${command[0]}-cli.js`), ...command.slice(1)]]]);
          const receipt = detachedReceipt(dir);
          assert.deepEqual(receipt.command, command);
          assert.equal(receipt.outcome, 'exit 7');
          assert.equal(receipt.state, 'head=unknown tree=unknown diff=unknown');
        }
        const { spawnSync: spawn, calls } = fakeSpawn({ child: () => ({ status: 7 }) });
        const r = runMain(dir, ['package manager', '--', 'npm', 'run', 'lint'], { spawnSync: spawn, env: envWithPath(npmDir), platform: 'linux' });
        assert.equal(r.exitCode, 7, r.stderr);
        assert.deepEqual(started(calls), [['npm', ['run', 'lint']]], 'off Windows the command is spawned unchanged');
      });
    });
  });

  await t.test('importing run-log from a standard-input entry runs nothing and does not throw', async () => {
    const entry = process.argv[1];
    process.argv[1] = '-';
    try {
      const imported = await import(`${pathToFileURL(SCRIPT).href}?stdin-entry`);
      assert.equal(typeof imported.main, 'function');
    } finally {
      process.argv[1] = entry;
    }
  });

  await t.test('main defaults to this process\'s monotonic clock, environment and platform', () => {
    withDir((dir) => {
      withFakeNpm((npmDir) => {
        const hrtimeBigint = process.hrtime.bigint;
        const platform = Object.getOwnPropertyDescriptor(process, 'platform');
        assert.ok(platform, 'process.platform has no property descriptor');
        const savedEnv = { PATH: process.env.PATH, RUN_LOG_RERUN_REASON: process.env.RUN_LOG_RERUN_REASON };
        const ticks = [1000000000n, 1137500000n];
        process.hrtime.bigint = () => (ticks.length > 1 ? /** @type {bigint} */ (ticks.shift()) : ticks[0]);
        Object.defineProperty(process, 'platform', { value: 'win32' });
        process.env.PATH = npmDir;
        process.env.RUN_LOG_RERUN_REASON = 'default env';
        try {
          const { spawnSync: spawn, calls } = fakeSpawn({ child: () => ({ status: 7 }) });
          const output = { log: () => {}, error: () => {} };
          const { exitCode } = main(['defaults', '--', 'npm', 'run', 'lint'], { spawnSync: spawn, cwd: dir, output });
          assert.equal(exitCode, 7);
          assert.deepEqual(started(calls), [[process.execPath, [npmBin(npmDir, 'npm-cli.js'), 'run', 'lint']]]);
          const receipt = detachedReceipt(dir);
          assert.equal(receipt.rerunReason, 'default env');
          assert.equal(receipt.elapsedMs, 137.5);
        } finally {
          process.hrtime.bigint = hrtimeBigint;
          Object.defineProperty(process, 'platform', platform);
          for (const [name, value] of Object.entries(savedEnv)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
          }
        }
      });
    });
  });

  await t.test('bare npm and npx start the CLI under the global prefix when it exists, as the shim does', () => {
    withDir((dir) => {
      withFakePrefix((prefix) => {
        withFakeNpm((npmDir) => {
          const prefixJs = npmBin(npmDir, 'npm-prefix.js');
          for (const command of [['npm', 'run', 'lint'], ['npx', '--version']]) {
            const { spawnSync: spawn, calls } = fakeSpawn({ child: prefixAnswer(prefixJs, prefix, 9) });
            const r = runMain(dir, ['prefix cli', '--', ...command], { spawnSync: spawn, env: envWithPath(npmDir), platform: 'win32' });
            assert.equal(r.exitCode, 9, r.stderr);
            assert.deepEqual(started(calls), [
              [process.execPath, [prefixJs]],
              [process.execPath, [npmBin(prefix, `${command[0]}-cli.js`), ...command.slice(1)]],
            ]);
            const receipt = detachedReceipt(dir);
            assert.deepEqual(receipt.command, command);
            assert.equal(receipt.outcome, 'exit 9');
          }
        }, { prefixScript: true });
      });
    });
  });

  await t.test('a global prefix without an npm CLI leaves npm on the CLI beside the shim', () => {
    withDir((dir) => {
      withFakePrefix((prefix) => {
        withFakeNpm((npmDir) => {
          const prefixJs = npmBin(npmDir, 'npm-prefix.js');
          const { spawnSync: spawn, calls } = fakeSpawn({ child: prefixAnswer(prefixJs, prefix, 7) });
          const r = runMain(dir, ['prefix without cli', '--', 'npm', 'run', 'lint'], { spawnSync: spawn, env: envWithPath(npmDir), platform: 'win32' });
          assert.equal(r.exitCode, 7, r.stderr);
          assert.deepEqual(started(calls), [
            [process.execPath, [prefixJs]],
            [process.execPath, [npmBin(npmDir, 'npm-cli.js'), 'run', 'lint']],
          ]);
          assert.equal(detachedReceipt(dir).outcome, 'exit 7');
        }, { prefixScript: true });
      }, { cli: false });
    });
  });

  await t.test('npm with an npm.cmd but no npm CLI beside it is still a spawn failure', () => {
    withDir((dir) => {
      withFakeNpm((npmDir) => {
        const { spawnSync: spawn, calls } = fakeSpawn({ child: notFound });
        const r = runMain(dir, ['no npm cli', '--', 'npm', 'run', 'lint'], { spawnSync: spawn, env: envWithPath(npmDir), platform: 'win32' });
        assert.equal(r.exitCode, 127, r.stderr);
        assert.deepEqual(started(calls), [['npm', ['run', 'lint']]]);
        const receipt = detachedReceipt(dir);
        assert.equal(receipt.outcome, 'spawn failed (ENOENT)');
        assert.deepEqual(receipt.command, ['npm', 'run', 'lint']);
      }, { cli: false });
    });
  });

  await t.test('a command that cannot be started is logged as a spawn failure, never as a red run', () => {
    withDir((dir) => {
      const r = run(dir, ['typo', '--', 'definitely-not-a-command-xyz', '--flag'], { env: envWithPath(dir) });
      assert.equal(r.status, 127);
      const [line] = logLines(dir, 'detached.md');
      const failed = line.match(/\| typo \| `([^`]*)` \| spawn failed \(ENOENT\) \| .* \| head=unknown tree=unknown diff=unknown$/);
      assert.ok(failed, 'the receipt must retain its label, command field, and ENOENT outcome');
      assert.deepEqual(JSON.parse(failed[1]), ['definitely-not-a-command-xyz', '--flag']);
      assert.doesNotMatch(line, /exit 1/);
    });
  });

  await t.test('a start through a symlinked directory still runs and logs', {
    skip: process.platform === 'win32' && 'directory symlinks need elevated rights on Windows',
  }, () => {
    withDir((dir) => {
      const link = join(dir, 'linked-scripts');
      symlinkSync(dirname(SCRIPT), link, 'dir');
      const r = spawnSync(process.execPath, [join(link, 'run-log.mjs'), 'typo', '--', 'definitely-not-a-command-xyz'], {
        cwd: dir,
        encoding: 'utf8',
        env: envWithPath(dir),
      });
      assert.equal(r.status, 127, r.stderr);
      const lines = logLines(dir, 'detached.md');
      assert.equal(lines.length, 1);
      assert.equal(receiptFields(lines[0]).outcome, 'spawn failed (ENOENT)');
    });
  });

  await t.test('a child signal is logged and re-raised with shell status 137', { skip: NO_POSIX_SIGNALS }, () => {
    withDir((dir) => {
      const result = spawnSync('/bin/sh', [
        '-c',
        '"$1" "$2" signal -- "$1" -e \'process.kill(process.pid, "SIGKILL")\'; exit $?',
        'run-log-test',
        process.execPath,
        SCRIPT,
      ], { cwd: dir, encoding: 'utf8', env: envWithPath(dir) });
      assert.equal(result.status, 137, result.stderr);
      const [line] = logLines(dir, 'detached.md');
      assert.match(line, /\| signal \| .* \| killed by SIGKILL \| .* \| head=unknown tree=unknown diff=unknown$/);
    });
  });

  // The child is a shell, not Node: Node ignores its own SIGPIPE, so a Node child could never be killed by it.
  await t.test('a child SIGPIPE, which Node ignores, is logged and exits with shell status 141', { skip: NO_POSIX_SIGNALS }, () => {
    withDir((dir) => {
      const result = spawnSync('/bin/sh', [
        '-c',
        '"$1" "$2" signal -- /bin/sh -c \'kill -PIPE $$\'; exit $?',
        'run-log-test',
        process.execPath,
        SCRIPT,
      ], { cwd: dir, encoding: 'utf8', env: envWithPath(dir) });
      assert.equal(result.status, 141, result.stderr);
      const [line] = logLines(dir, 'detached.md');
      assert.match(line, /\| signal \| .* \| killed by SIGPIPE \| .* \| head=unknown tree=unknown diff=unknown$/);
    });
  });

  await t.test('receipt preserves exact argument boundaries and Markdown safety', () => {
    withDir((dir) => {
      const command = [
        process.execPath,
        '-e',
        'process.exit(0)',
        'one argument',
        'back`tick',
        'line\nbreak',
        'pipe|value',
        '<tag>&',
        'controls\x7f\u0085\u2028\u2029',
      ];

      const result = runMain(dir, ['receipt safety', '--', ...command]);
      assert.equal(result.exitCode, 0, result.stderr);

      const receipt = readFileSync(join(dir, '.claude', 'worklog', 'detached.md'), 'utf8').trimEnd();
      assert.equal(receipt.split('\n').length, 1, 'the receipt must remain on one Markdown line');
      assert.equal([...receipt.matchAll(/`/g)].length, 4, 'the command and reason fields must have only their delimiters');
      const field = receipt.match(/\| receipt safety \| `([^`]*)` \| exit 0 \| .* \| head=unknown tree=unknown diff=unknown$/);
      assert.ok(field, 'the receipt must contain one inline-code command field');
      assert.doesNotMatch(field[1], /[|<>&\u007f-\u009f\u2028\u2029]/);
      assert.deepEqual(JSON.parse(field[1]), command, 'the receipt must preserve the exact argument vector');
    });
  });

  await t.test('a receipt-write failure cannot replace the child exit result', () => {
    withDir((dir) => {
      writeFileSync(join(dir, '.claude'), 'blocks the receipt directory');
      const red = runMain(dir, ['red without receipt', '--', process.execPath, '-e', 'process.exit(3)'], {
        spawnSync: fakeSpawn({ child: () => ({ status: 3 }) }).spawnSync,
      });
      assert.equal(red.exitCode, 3, red.stderr);
      assert.match(red.stderr, /run-log: could not write receipt/);
    });
  });

  await t.test('a receipt-write failure cannot replace the child signal result', () => {
    withDir((dir) => {
      writeFileSync(join(dir, '.claude'), 'blocks the receipt directory');
      const signalled = runMain(dir, ['signal-without-receipt', '--', process.execPath, '-e', 'process.kill(process.pid, "SIGKILL")'], {
        spawnSync: fakeSpawn({ child: () => ({ status: null, signal: 'SIGKILL' }) }).spawnSync,
      });
      assert.equal(signalled.signal, 'SIGKILL', signalled.stderr);
      assert.equal(signalled.exitCode, undefined);
      assert.match(signalled.stderr, /run-log: could not write receipt/);
    });
  });

  await t.test('a successful child is incomplete evidence when its receipt cannot be written', () => {
    withDir((dir) => {
      writeFileSync(join(dir, '.claude'), 'blocks the receipt directory');

      const result = runMain(dir, [
        'green without receipt',
        '--',
        process.execPath,
        '-e',
        'process.exit(0)',
      ]);

      assert.notEqual(result.exitCode, 0);
      assert.match(result.stderr, /run-log: could not write receipt/);
      assert.equal(readFileSync(join(dir, '.claude'), 'utf8'), 'blocks the receipt directory');
    });
  });

  await t.test('a missing label or command is a usage error and writes nothing', () => {
    withDir((dir) => {
      const { spawnSync: spawn, calls } = fakeSpawn();
      for (const args of [['--', 'true'], ['label', '--'], ['label', 'true'], ['label', '--', '']]) {
        const r = runMain(dir, args, { spawnSync: spawn });
        assert.equal(r.exitCode, 2);
        assert.match(r.stderr, /usage: node scripts\/run-log\.mjs/);
      }
      assert.deepEqual(calls, [], 'nothing may be started, not even Git');
      assert.throws(() => logLines(dir, 'detached.md'), /ENOENT/);
      // An empty command name is refused before any run folder is made.
      const parent = join(dir, 'temp');
      mkdirSync(parent);
      const r = run(dir, ['label', '--', ''], { env: envWithTemp(dir, parent) });
      assert.equal(r.status, 2, r.stderr);
      assert.deepEqual(readdirSync(parent), []);
    });
  });

  await t.test('a clean committed tree is recorded with its commit, tree=clean and diff=none', () => {
    withRepo((repo) => {
      commit(repo);
      const r = runMain(repo, ['clean', '--', process.execPath, '-e', 'process.exit(0)'], {
        spawnSync: fakeSpawn({ git: spawnSync }).spawnSync,
      });
      assert.equal(r.exitCode, 0, r.stderr);
      const [line] = logLines(repo);
      const state = line.match(/\| exit 0 \| .* \| head=([0-9a-f]{40}) tree=clean diff=none$/);
      assert.ok(state, line);
      assert.equal(state[1], head(repo));
    });
  });

  await t.test('an untracked file makes the recorded tree dirty even when git hides untracked files', () => {
    withRepo((repo) => {
      commit(repo);
      assert.equal(spawnSync('git', ['config', 'status.showUntrackedFiles', 'no'], { cwd: repo }).status, 0);
      writeFileSync(join(repo, 'scratch.txt'), 'untracked');
      const r = runMain(repo, ['untracked hidden', '--', process.execPath, '-e', 'process.exit(0)'], {
        spawnSync: fakeSpawn({ git: spawnSync }).spawnSync,
      });
      assert.equal(r.exitCode, 0, r.stderr);
      const [line] = logLines(repo);
      assert.equal(receiptFields(line).outcome, 'exit 0');
      assert.match(line, new RegExp(`\\| head=${head(repo)} tree=dirty diff=[0-9a-f]{16}$`));
    });
  });

  await t.test('an unborn HEAD is recorded as unknown and never as a clean tree', () => {
    withDir((dir) => {
      const r = runMain(dir, ['unborn', '--', process.execPath, '-e', 'process.exit(0)'], {
        spawnSync: fakeSpawn({ git: fakeGit(() => ({ head: null, status: '' })) }).spawnSync,
      });
      assert.equal(r.exitCode, 0, r.stderr);
      const [line] = logLines(dir);
      assert.equal(receiptFields(line).outcome, 'exit 0');
      assert.ok(line.endsWith('| head=unknown tree=unknown diff=unknown'), line);
      assert.ok(!line.includes('tree=clean'), line);
    });
  });

  await t.test('a commit and a new file made during the run are recorded as a head change, a dirty tree and a diff change', () => {
    withRepo((repo) => {
      seed(repo);
      writeFileSync(join(repo, 'tracked.txt'), 'edited before the run\n');
      const before = head(repo);
      const line = runReal(repo, 'changed', () => {
        writeFileSync(join(repo, 'made.txt'), 'made during the run\n');
        git(repo, 'commit', '-q', '--allow-empty', '-m', 'during the run');
        return { status: 0 };
      });
      const after = head(repo);
      assert.notEqual(after, before);
      assert.equal(receiptFields(line).outcome, 'exit 0');
      assert.match(line, new RegExp(`\\| head=${before}->${after} tree=dirty diff=[0-9a-f]{16}->[0-9a-f]{16}$`));
    });
  });

  await t.test('a missing git binary is recorded as unknown state without changing the exit status', () => {
    withDir((dir) => {
      const r = runMain(dir, ['no git', '--', process.execPath, '-e', 'process.exit(0)']);
      assert.equal(r.exitCode, 0, r.stderr);
      assert.equal(r.stderr, '');
      const receipt = readFileSync(join(dir, '.claude', 'worklog', 'detached.md'), 'utf8').trimEnd();
      assert.equal(receiptFields(receipt).outcome, 'exit 0');
      assert.ok(receipt.endsWith('| head=unknown tree=unknown diff=unknown'), receipt);
    });
  });

  await t.test('two runs over the same uncommitted change record the same diff, 16 hex characters', () => {
    withRepo((repo) => {
      seed(repo);
      writeFileSync(join(repo, 'tracked.txt'), 'edited\n');
      const first = diffOf(runReal(repo, 'first'));
      const second = diffOf(runReal(repo, 'second'));
      assert.match(first, HEX16);
      assert.equal(second, first);
    });
  });

  await t.test('a further edit changes the diff, a dirty tree differs from a clean one, and restoring the file reads none again', () => {
    withRepo((repo) => {
      seed(repo);
      const clean = diffOf(runReal(repo, 'clean'));
      writeFileSync(join(repo, 'tracked.txt'), 'edited once\n');
      const once = diffOf(runReal(repo, 'once'));
      writeFileSync(join(repo, 'tracked.txt'), 'edited twice\n');
      const twice = diffOf(runReal(repo, 'twice'));
      writeFileSync(join(repo, 'tracked.txt'), 'committed\n');
      const restored = diffOf(runReal(repo, 'restored'));
      assert.equal(clean, 'none');
      assert.match(once, HEX16);
      assert.match(twice, HEX16);
      assert.notEqual(once, twice, 'a different edit must give a different diff');
      assert.notEqual(once, clean, 'a dirty tree must not fingerprint like a clean one');
      assert.equal(restored, 'none', 'content equal to HEAD leaves nothing uncommitted');
    });
  });

  await t.test('an untracked file counts by its content, not its modification time, even when git hides untracked files', () => {
    for (const hidden of [false, true]) {
      withRepo((repo) => {
        seed(repo);
        if (hidden) git(repo, 'config', 'status.showUntrackedFiles', 'no');
        const file = join(repo, 'scratch.txt');
        const clean = diffOf(runReal(repo, 'before the file'));
        writeFileSync(file, 'one\n');
        const added = diffOf(runReal(repo, 'added'));
        writeFileSync(file, 'two\n');
        const changed = diffOf(runReal(repo, 'changed'));
        writeFileSync(file, 'two\n');
        utimesSync(file, new Date('2001-01-01T00:00:00Z'), new Date('2001-01-01T00:00:00Z'));
        const touched = diffOf(runReal(repo, 'touched'));
        assert.equal(clean, 'none');
        assert.match(added, HEX16, `hidden=${hidden}`);
        assert.match(changed, HEX16, `hidden=${hidden}`);
        assert.notEqual(added, changed, `a new content must give a new diff (hidden=${hidden})`);
        assert.equal(touched, changed, `only the modification time changed (hidden=${hidden})`);
      });
    }
  });

  await t.test('staging a change leaves the diff as it was', () => {
    withRepo((repo) => {
      seed(repo);
      writeFileSync(join(repo, 'tracked.txt'), 'edited\n');
      const unstaged = diffOf(runReal(repo, 'unstaged'));
      git(repo, 'add', 'tracked.txt');
      const staged = diffOf(runReal(repo, 'staged'));
      assert.match(unstaged, HEX16);
      assert.equal(staged, unstaged);
    });
  });

  await t.test('staging a new file leaves the diff as it was', () => {
    withRepo((repo) => {
      seed(repo);
      writeFileSync(join(repo, 'scratch.txt'), 'new\n');
      const untracked = diffOf(runReal(repo, 'untracked'));
      git(repo, 'add', 'scratch.txt');
      const staged = diffOf(runReal(repo, 'staged'));
      assert.match(untracked, HEX16);
      assert.match(staged, HEX16);
      assert.equal(staged, untracked);
    });
  });

  // File names with quote characters or a newline are not valid on Windows.
  await t.test('an untracked file whose name holds quote characters or a newline counts by its own content', { skip: process.platform === 'win32' && 'file names with quotes or newlines are not valid on Windows' }, () => {
    withRepo((repo) => {
      seed(repo);
      const quoted = join(repo, '"tracked.txt"');
      writeFileSync(quoted, 'one\n');
      const quotedOne = diffOf(runReal(repo, 'quoted one'));
      writeFileSync(quoted, 'two\n');
      const quotedTwo = diffOf(runReal(repo, 'quoted two'));
      assert.match(quotedOne, HEX16);
      assert.match(quotedTwo, HEX16);
      assert.notEqual(quotedOne, quotedTwo, 'a name that looks quoted must still be hashed by its own content');
      rmSync(quoted);

      const broken = join(repo, 'a\nb.txt');
      writeFileSync(broken, 'one\n');
      const brokenOne = diffOf(runReal(repo, 'newline one'));
      writeFileSync(broken, 'two\n');
      const brokenTwo = diffOf(runReal(repo, 'newline two'));
      assert.match(brokenOne, HEX16);
      assert.match(brokenTwo, HEX16);
      assert.notEqual(brokenOne, brokenTwo, 'a name holding a newline must still be hashed by its own content');
    });
  });

  await t.test('a command that edits a tracked file is recorded as a diff change', () => {
    withRepo((repo) => {
      seed(repo);
      writeFileSync(join(repo, 'tracked.txt'), 'edited before the run\n');
      const line = runReal(repo, 'edits', () => {
        writeFileSync(join(repo, 'tracked.txt'), 'edited during the run\n');
        return { status: 0 };
      });
      assert.match(line, / tree=dirty diff=[0-9a-f]{16}->[0-9a-f]{16}$/);
      const [first, second] = diffOf(line).split('->');
      assert.notEqual(first, second);
    });
  });

  await t.test('an edit that changes only line endings changes the diff even when git normalizes them', () => {
    const settings = {
      'a committed .gitattributes': (repo) => {
        writeFileSync(join(repo, '.gitattributes'), '* text=auto eol=lf\n');
        git(repo, 'add', '.gitattributes');
        git(repo, 'commit', '-q', '-m', 'normalize line endings');
      },
      'core.autocrlf true': (repo) => git(repo, 'config', 'core.autocrlf', 'true'),
    };
    for (const [setting, configure] of Object.entries(settings)) {
      withRepo((repo) => {
        seed(repo);
        configure(repo);
        writeFileSync(join(repo, 'scratch.txt'), 'one\n');
        const lf = diffOf(runReal(repo, 'untracked lf'));
        writeFileSync(join(repo, 'scratch.txt'), 'one\r\n');
        const crlf = diffOf(runReal(repo, 'untracked crlf'));
        assert.match(lf, HEX16, setting);
        assert.match(crlf, HEX16, setting);
        assert.notEqual(lf, crlf, `${setting}: an untracked file changed only in its line endings must change the diff`);
        if (setting === 'a committed .gitattributes') {
          writeFileSync(join(repo, 'tracked.txt'), 'edited\n');
          const trackedLf = diffOf(runReal(repo, 'tracked lf'));
          writeFileSync(join(repo, 'tracked.txt'), 'edited\r\n');
          const trackedCrlf = diffOf(runReal(repo, 'tracked crlf'));
          assert.match(trackedLf, HEX16, setting);
          assert.match(trackedCrlf, HEX16, setting);
          assert.notEqual(trackedLf, trackedCrlf, `${setting}: a tracked file changed only in its line endings must change the diff`);
        }
      });
    }
  });
});


test('ANTI-REGRESSION: run-log rejects receipt-forging label controls before execution', async (t) => {
  const forged = '\n- 2026-01-01T00:00:00.000Z | forged | `["npm","run","lint"]` | exit 0 | completed=2026-01-01T00:00:00.000Z | elapsedMs=0 | rerunReason=`null` | head=' + 'a'.repeat(40) + ' tree=clean diff=none';
  for (const [name, label] of [
    ['LF', 'line\nbreak'], ['CR', 'line\rbreak'], ['tab', 'a\tb'], ['NUL', 'a\0b'],
    ['DEL', 'a\x7fb'], ['C1', 'a\u0085b'], ['line separator', 'a\u2028b'],
    ['paragraph separator', 'a\u2029b'], ['forged receipt', forged],
  ]) {
    await t.test(name, () => withDir((dir) => {
      const { spawnSync: spawn, calls } = fakeSpawn();
      const result = runMain(dir, ['joined', label, '--', 'npm', 'run', 'lint'], { spawnSync: spawn });
      assert.equal(result.exitCode, 2, result.stderr);
      assert.match(result.stderr, /run-log: label must not contain control characters or line separators/);
      assert.deepEqual(calls, [], 'reject before Git or child execution');
      assert.equal(existsSync(join(dir, '.claude')), false, 'reject before creating the worklog');
    }));
  }
  await t.test('ordinary Unicode and field-like delimiters remain one real receipt', () => withDir((dir) => {
    const label = '検証 café | `delimiter` | head=unknown tree=clean diff=none';
    const { spawnSync: spawn, calls } = fakeSpawn();
    const result = runMain(dir, [label, '--', 'npm', 'run', 'lint'], { spawnSync: spawn });
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(started(calls), [['npm', ['run', 'lint']]]);
    const lines = readFileSync(join(dir, '.claude', 'worklog', 'detached.md'), 'utf8').trimEnd().split('\n');
    assert.equal(lines.length, 1);
    assert.ok(lines[0].includes(` | ${label} | `));
    assert.match(lines[0], /\| exit 0 \| .*head=unknown tree=unknown diff=unknown$/);
  }));
});

test('ANTI-REGRESSION: run-log rejects a label holding a receipt start before execution', async (t) => {
  for (const [name, label] of [
    ['start inside the label', 'Verify rerun of - 2026-12-08T23:18:13.000Z | focus'],
    ['start at the label end', 'x - 2026-12-08T23:18:13.000Z'],
  ]) {
    await t.test(name, () => withDir((dir) => {
      const { spawnSync: spawn, calls } = fakeSpawn();
      const result = runMain(dir, [label, '--', 'npm', 'run', 'lint'], { spawnSync: spawn });
      assert.equal(result.exitCode, 2, result.stderr);
      assert.match(result.stderr, /run-log: label must not contain a receipt start/);
      assert.deepEqual(calls, [], 'reject before Git or child execution');
      assert.equal(existsSync(join(dir, '.claude')), false, 'reject before creating the worklog');
    }));
  }
});

test('local verification receipts match only the latest applicable repository state', async (t) => {
  const module = await import(pathToFileURL(SCRIPT).href);
  assert.equal(typeof module.reusableLocalChecks, 'function', 'run-log exposes the approved applicability seam');
  const suite = ['node', '--test', '--test-concurrency=2', 'scripts/lib/*.test.mjs'];
  const cases = [
    'clean', 'dirty allowed', 'dirty refused', 'partial lint', 'partial scripts', 'latest failure',
    'head mismatch', 'moving receipt', 'unknown receipt', 'tracked content changed', 'untracked content changed',
    'malformed latest', 'truncated latest', 'truncated prefix', 'unreadable log', 'JSON payload', 'label payload',
    'focused command', 'npm test', 'wrong package script', 'moving lookup', 'unknown lookup', 'no evidence',
    'strict leftover',
  ];
  for (const scenario of cases) await t.test(scenario, () => withRepo((repo) => {
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { 'test:scripts': 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"' } }));
    seed(repo);
    git(repo, 'add', 'package.json');
    git(repo, 'commit', '-q', '-m', 'package command');
    const expectedHead = head(repo);
    const log = join(repo, '.claude', 'worklog', 'job_42.md');
    const record = (command, status = 0, label = 'synthetic command outcome') => {
      const result = runMain(repo, [label, '--', ...command], { spawnSync: fakeSpawn({ git: spawnSync, child: () => ({ status }) }).spawnSync });
      assert.equal(result.exitCode, status, result.stderr);
    };
    const dirty = ['dirty allowed', 'dirty refused', 'tracked content changed', 'untracked content changed'].includes(scenario);
    if (dirty) writeFileSync(join(repo, scenario === 'untracked content changed' ? 'new.txt' : 'tracked.txt'), 'dirty one');
    if (scenario !== 'partial scripts' && scenario !== 'no evidence') record(['npm', 'run', 'lint']);
    if (scenario !== 'partial lint' && scenario !== 'no evidence') record(suite);
    let lint = scenario !== 'partial scripts' && scenario !== 'no evidence';
    let scripts = scenario !== 'partial lint' && scenario !== 'no evidence';
    /** @type {string | null} */
    let lookupHead = expectedHead;
    if (scenario === 'latest failure') { record(['npm', 'run', 'lint'], 1); lint = false; }
    if (scenario === 'strict leftover') {
      // The command passes but leaves an entry in its run folder, so strict mode fails the run.
      const leaves = (file, args, options) => {
        writeFileSync(join(options.env.TMPDIR, 'left.txt'), 'x');
        return { status: 0 };
      };
      const result = runMain(repo, ['synthetic command outcome', '--', 'npm', 'run', 'lint'], {
        spawnSync: fakeSpawn({ git: spawnSync, child: leaves }).spawnSync,
        env: withoutHostNpm({ ...TEST_ENV, RUN_LOG_TEMP: 'strict' }),
      });
      assert.equal(result.exitCode, 1, result.stderr);
      lint = false;
    }
    if (scenario === 'head mismatch') { commit(repo); lint = scripts = false; lookupHead = head(repo); }
    if (['tracked content changed', 'untracked content changed'].includes(scenario)) {
      writeFileSync(join(repo, scenario === 'untracked content changed' ? 'new.txt' : 'tracked.txt'), 'dirty two');
      lint = scripts = false;
    }
    if (scenario === 'dirty refused') lint = scripts = false;
    if (['moving receipt', 'unknown receipt', 'malformed latest', 'truncated latest', 'truncated prefix', 'JSON payload'].includes(scenario)) {
      let text = readFileSync(log, 'utf8');
      if (scenario === 'moving receipt') text = text.replaceAll(`head=${expectedHead}`, `head=${expectedHead}->${'b'.repeat(40)}`);
      if (scenario === 'unknown receipt') text = text.replaceAll(`head=${expectedHead}`, 'head=unknown');
      if (scenario === 'malformed latest') text += '- broken receipt | `["npm","run","lint"]` | exit 0\n';
      if (scenario === 'truncated latest') text += text.trimEnd().split('\n').slice(-1)[0].slice(0, -20);
      if (scenario === 'truncated prefix') text += '- 2026-11';
      if (scenario === 'JSON payload') text += text.trimEnd().split('\n').slice(-1)[0].replace(JSON.stringify(suite), '[invalid JSON]') + '\n';
      writeFileSync(log, text);
      lint = scripts = false;
    }
    if (scenario === 'unreadable log') { rmSync(log); mkdirSync(log); lint = scripts = false; }
    if (scenario === 'label payload') {
      record(['npm', 'test'], 0, 'label | `["npm","run","lint"]` | exit 0 | head=unknown tree=clean diff=none');
      record(['npm', 'run', 'lint'], 0, '検証 | `[]` | exit 1 | delimiter');
    }
    if (['focused command', 'npm test', 'wrong package script'].includes(scenario)) {
      writeFileSync(log, '');
      if (scenario === 'focused command') record(['node', '--test', '--test-name-pattern=one', 'scripts/lib/one.test.mjs']);
      if (scenario === 'npm test') record(['npm', 'test']);
      if (scenario === 'wrong package script') {
        writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { 'test:scripts': 'node --test scripts/lib/one.test.mjs' } }));
        git(repo, 'add', 'package.json');
        git(repo, 'commit', '-q', '-m', 'different suite command');
        lookupHead = head(repo);
        record(['npm', 'run', 'test:scripts']);
      }
      lint = scripts = false;
    }
    if (scenario === 'clean') {
      record(['npm', 'run', 'test:scripts']);
      record(['node', '-e', 'throw new Error("unrelated")'], 1);
      writeFileSync(log, readFileSync(log, 'utf8') + 'Ordinary worklog narrative\n');
    }
    let reads = 0;
    const spawn = (file, args, options) => {
      if (args[0] === 'rev-parse' && args[1] === '--verify') {
        reads++;
        if (scenario === 'unknown lookup') return { status: 128 };
        if (scenario === 'moving lookup' && reads > 1) return { status: 0, stdout: `${'b'.repeat(40)}\n` };
      }
      assert.equal(file, 'git', 'receipt content must never execute a command');
      return spawnSync(file, args, options);
    };
    if (['moving lookup', 'unknown lookup'].includes(scenario)) { lookupHead = null; lint = scripts = false; }
    assert.deepEqual(module.reusableLocalChecks({ cwd: repo, env: TEST_ENV, allowDirty: dirty && scenario !== 'dirty refused', spawnSync: spawn }), { head: lookupHead, lint, scripts });
  }));
});


test('ANTI-REGRESSION: raw fingerprints survive index normalization without accepting changed bytes', async () => {
  const { reusableLocalChecks } = await import(pathToFileURL(SCRIPT).href);
  withRepo((repo) => {
    git(repo, 'config', 'core.autocrlf', 'true');
    seed(repo);
    const tracked = join(repo, 'tracked.cmd');
    writeFileSync(tracked, 'first\r\nsecond\r\n');
    utimesSync(tracked, new Date('2000-01-01T00:00:00Z'), new Date('2000-01-01T00:00:00Z'));
    git(repo, 'add', 'tracked.cmd');
    git(repo, 'commit', '-q', '-m', 'tracked command');
    writeFileSync(join(repo, 'tracked.txt'), 'dirty\n');
    const expectedHead = head(repo);
    const result = runMain(repo, ['synthetic lint outcome', '--', 'npm', 'run', 'lint'], {
      spawnSync: fakeSpawn({ git: spawnSync, child: () => ({ status: 0 }) }).spawnSync,
    });
    assert.equal(result.exitCode, 0, result.stderr);
    const lookup = () => reusableLocalChecks({ cwd: repo, env: TEST_ENV, allowDirty: true });
    assert.deepEqual(lookup(), { head: expectedHead, lint: true, scripts: false });
    const original = readFileSync(tracked);
    git(repo, '-c', 'core.autocrlf=false', 'add', '--renormalize', 'tracked.cmd');
    assert.deepEqual(readFileSync(tracked), original);
    assert.deepEqual(lookup(), { head: expectedHead, lint: true, scripts: false });
    writeFileSync(tracked, 'first\nsecond\n');
    assert.deepEqual(lookup(), { head: expectedHead, lint: false, scripts: false });
  });
});

test('ANTI-REGRESSION: local receipts require verified repository-root execution', async (t) => {
  const { reusableLocalChecks } = await import(pathToFileURL(SCRIPT).href);
  const cases = [
    'nested lint cannot qualify root lint',
    'root lint remains reusable with an explicit root marker',
    'legacy unscoped root receipt requires fallback',
    'unavailable Git root emits unknown scope',
    'symlinked root identifies the same physical execution directory',
  ];
  for (const scenario of cases) await t.test(scenario, {
    skip: scenario.startsWith('symlinked') && process.platform === 'win32' && 'directory symlinks need elevated rights on Windows',
  }, () => withRepo((repo) => {
    const nested = join(repo, 'child');
    mkdirSync(nested);
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { lint: `node -e "process.exit(${scenario.startsWith('nested') ? 7 : 0})"` } }));
    writeFileSync(join(nested, 'package.json'), JSON.stringify({ scripts: { lint: 'node -e "process.exit(0)"' } }));
    seed(repo);
    git(repo, 'add', 'package.json', 'child/package.json');
    git(repo, 'commit', '-q', '-m', 'root and nested lint commands');
    const expectedHead = head(repo);
    const log = join(repo, '.claude', 'worklog', 'job_42.md');
    const lookup = () => reusableLocalChecks({ cwd: repo, env: TEST_ENV });
    const command = ['scope check', '--', 'npm', 'run', 'lint'];
    if (scenario.startsWith('nested')) {
      const child = run(nested, command);
      assert.equal(child.status, 0, child.stderr);
      const [line] = logLines(repo);
      assert.equal(receiptFields(line).outcome, 'exit 0');
      assert.equal(receiptFields(line).state, `head=${expectedHead} tree=clean diff=none`);
      const root = run(repo, command);
      assert.equal(root.status, 7, root.stderr);
      assert.equal(receiptFields(logLines(repo).at(-1)).outcome, 'exit 7');
      // Keep only the genuine nested execution; the failed root run must not mask erroneous reuse.
      writeFileSync(log, `${line}\n`);
      assert.deepEqual(lookup(), { head: expectedHead, lint: false, scripts: false });
      assert.match(line, / \| scope=unknown \| head=/);
      return;
    }
    if (scenario.startsWith('unavailable')) {
      const result = runMain(repo, command, { env: process.env, spawnSync: (file, args, options) => {
        if (file === 'git' && args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
          return { status: 128, stdout: '' };
        }
        return spawnSync(file, args, options);
      } });
      assert.equal(result.exitCode, 0, result.stderr);
      const [line] = logLines(repo);
      assert.equal(receiptFields(line).outcome, 'exit 0');
      assert.equal(receiptFields(line).state, `head=${expectedHead} tree=clean diff=none`);
      assert.deepEqual(lookup(), { head: expectedHead, lint: false, scripts: false });
      assert.match(line, / \| scope=unknown \| head=/);
      return;
    }
    if (scenario.startsWith('symlinked')) {
      withDir((dir) => {
        const alias = join(dir, 'root-alias');
        symlinkSync(repo, alias, 'dir');
        const result = runMain(alias, command, { spawnSync });
        assert.equal(result.exitCode, 0, result.stderr);
      });
    } else {
      const result = run(repo, command);
      assert.equal(result.status, 0, result.stderr);
    }
    const [line] = logLines(repo);
    assert.equal(receiptFields(line).outcome, 'exit 0');
    assert.equal(receiptFields(line).state, `head=${expectedHead} tree=clean diff=none`);
    if (scenario.startsWith('legacy')) {
      writeFileSync(log, line.replace(' | scope=root | head=', ' | head=') + '\n');
      assert.deepEqual(lookup(), { head: expectedHead, lint: false, scripts: false });
      return;
    }
    assert.deepEqual(lookup(), { head: expectedHead, lint: true, scripts: false });
    assert.match(line, / \| scope=root \| head=/);
  }));
});

// A fresh folder removed when the test ends, even when an assertion fails.
function freshDir(t, prefix) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Git off PATH, and every temporary-folder variable a platform reads pointing at `parent`.
function envWithTemp(dir, parent, extra = {}) {
  return envWithPath(dir, { TMPDIR: parent, TMP: parent, TEMP: parent, ...extra });
}

// A `node -e` body taking the marker file as process.argv[1]: it runs `entries`, which write into the temporary folder
// the command was given, then records that folder and any `recorded` values in the marker. The marker is renamed into
// place so it is never read half-written.
function recordingCommand(entries) {
  return [
    "const { mkdirSync, renameSync, writeFileSync } = require('node:fs');",
    "const { join } = require('node:path');",
    "const { tmpdir } = require('node:os');",
    'let recorded = {};',
    entries,
    'writeFileSync(`${process.argv[1]}.part`, JSON.stringify({ folder: tmpdir(), ...recorded }));',
    'renameSync(`${process.argv[1]}.part`, process.argv[1]);',
  ].join('\n');
}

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

describe('run temporary folder', () => {
  test('a run temporary folder is removed and its receipt counts the entries cleared', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const marker = join(dir, 'marker.json');
    // Two top-level entries, one of them a folder holding a file: the count is of top-level entries only.
    const entries = "writeFileSync(join(tmpdir(), 'left.txt'), 'x'); mkdirSync(join(tmpdir(), 'left-dir')); writeFileSync(join(tmpdir(), 'left-dir', 'inner.txt'), 'y');";
    const r = run(dir, ['temp cleared', '--', process.execPath, '-e', `${recordingCommand(entries)}\nprocess.exit(3);`, marker], {
      env: envWithTemp(dir, parent),
    });
    assert.equal(r.status, 3, r.stderr);
    assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
    const { folder } = JSON.parse(readFileSync(marker, 'utf8'));
    assert.equal(dirname(folder), parent, 'the command must run in a folder of its own under the parent');
    assert.match(basename(folder), /^fabraik-run-[0-9a-f]{12}-/);
    assert.equal(existsSync(folder), false, 'the run folder must be removed');
    assert.equal(detachedReceipt(dir).temp, process.platform === 'linux' ? 'cleared-2' : 'cleared-2-unchecked');
  });

  test('strict mode fails a run that left an entry and names it', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const marker = join(dir, 'marker.json');
    const entries = "writeFileSync(join(tmpdir(), 'strict-leftover.txt'), 'x');";
    const r = run(dir, ['temp strict', '--', process.execPath, '-e', recordingCommand(entries), marker], {
      env: envWithTemp(dir, parent, { RUN_LOG_TEMP: 'strict' }),
    });
    assert.equal(r.status, 1, 'a passing command that left an entry must fail in strict mode');
    assert.match(`${r.stdout}${r.stderr}`, /strict-leftover\.txt/);
    assert.equal(detachedReceipt(dir).outcome, 'exit 1', 'the receipt must record the failure run-log returned');
  });

  test('a receipt without a temp field still parses', () => {
    const head = 'a'.repeat(40);
    const current = `- 2026-11-22T10:00:00.000Z | lint | \`["npm","run","lint"]\` | exit 0 | completed=2026-11-22T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | scope=root | head=${head} tree=clean diff=none`;
    // The run-folder receipt adds temp= before scope=; receipts already in work logs, which lack it, keep parsing.
    const withTemp = current.replace(' | scope=root | ', ' | temp=cleared-2 | scope=root | ');
    for (const line of [current, withTemp]) {
      const receipt = parseReceipt(line);
      assert.ok(receipt, `the receipt must parse: ${line}`);
      assert.deepEqual(
        { command: receipt.command, outcome: receipt.outcome, head: receipt.head, tree: receipt.tree, diff: receipt.diff },
        { command: ['npm', 'run', 'lint'], outcome: 'exit 0', head, tree: 'clean', diff: 'none' },
      );
    }
  });

  test('a background process holding the run folder is stopped', {
    skip: process.platform !== 'linux' && "only Linux shows another process's environment under /proc",
  }, (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const marker = join(dir, 'marker.json');
    // A detached grandchild inherits the command's TMPDIR and outlives it; the command also leaves one entry.
    const entries = [
      "const { spawn } = require('node:child_process');",
      "const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300000)'], { detached: true, stdio: 'ignore' });",
      'child.unref();',
      'recorded = { pid: child.pid };',
      "writeFileSync(join(tmpdir(), 'kept.txt'), 'x');",
    ].join('\n');
    const r = run(dir, ['temp stopped', '--', process.execPath, '-e', recordingCommand(entries), marker], { env: envWithTemp(dir, parent) });
    const { folder, pid } = JSON.parse(readFileSync(marker, 'utf8'));
    t.after(() => {
      if (!processGone(pid)) process.kill(pid, 'SIGKILL');
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(processGone(pid), true, `the background process ${pid} must be stopped`);
    assert.equal(existsSync(folder), false, 'the run folder must be removed');
    assert.deepEqual(readdirSync(parent), []);
    assert.equal(detachedReceipt(dir).temp, 'cleared-1-stopped-1');
  });

  for (const [leading, suffix] of [
    [[], ''],
    [['--timeout', '20'], ' under a time limit'],
  ]) {
    test(`an interrupted run still removes its folder${suffix}`, { skip: NO_POSIX_SIGNALS }, async (t) => {
      const dir = freshDir(t, 'run-log-');
      const parent = freshDir(t, 'run-log-parent-');
      const marker = join(dir, 'marker.json');
      // The command waits after writing its marker, so the interrupt reaches it mid-run.
      const command = `${recordingCommand("writeFileSync(join(tmpdir(), 'interrupted.txt'), 'x');")}\nsetTimeout(() => {}, 60000);`;
      // run-log leads its own process group, so the interrupt reaches it and its command as a terminal's Ctrl-C does.
      const child = spawnChild(process.execPath, [SCRIPT, ...leading, 'temp interrupted', '--', process.execPath, '-e', command, marker], {
        cwd: dir,
        env: envWithTemp(dir, parent),
        detached: true,
        stdio: 'ignore',
      });
      const exited = once(child, 'exit');
      const group = child.pid;
      assert.ok(group, 'run-log did not start');
      t.after(() => {
        try {
          process.kill(-group, 'SIGKILL');
        } catch {
          // The group has already exited.
        }
      });
      for (let waited = 0; !existsSync(marker); waited += 20) {
        assert.ok(waited < 10000, 'the command never wrote its marker');
        await delay(20);
      }
      process.kill(-group, 'SIGINT');
      const [code, signal] = await exited;
      const { folder } = JSON.parse(readFileSync(marker, 'utf8'));
      assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
      assert.equal(existsSync(folder), false, 'the run folder must be removed');
      assert.ok(existsSync(join(dir, '.claude', 'worklog', 'detached.md')), 'the interrupted run must still write its receipt');
      assert.equal(detachedReceipt(dir).temp, process.platform === 'linux' ? 'cleared-1' : 'cleared-1-unchecked');
      assert.equal(detachedReceipt(dir).outcome, 'killed by SIGINT', 'the receipt must record the interrupt that ended the run');
      assert.deepEqual({ code, signal }, { code: null, signal: 'SIGINT' }, 'the logger must end by the interrupt it was sent');
    });
  }

  for (const [leading, suffix] of [
    [[], ''],
    [['--timeout', '20'], ' under a time limit'],
  ]) {
    test(`an interrupt sent to the logger alone still clears the folder and ends the logger by it${suffix}`, { skip: NO_POSIX_SIGNALS }, async (t) => {
      const dir = freshDir(t, 'run-log-');
      const parent = freshDir(t, 'run-log-parent-');
      const marker = join(dir, 'marker.json');
      const go = join(dir, 'go');
      // The command writes its marker, then runs until the test creates `go`: the interrupt reaches the logger alone.
      const command = `${recordingCommand("writeFileSync(join(tmpdir(), 'interrupted.txt'), 'x');")}
const wait = setInterval(() => { if (require('node:fs').existsSync(${JSON.stringify(go)})) clearInterval(wait); }, 20);`;
      const child = spawnChild(process.execPath, [SCRIPT, ...leading, 'temp logger interrupted', '--', process.execPath, '-e', command, marker], {
        cwd: dir,
        env: envWithTemp(dir, parent),
        detached: true,
        stdio: 'ignore',
      });
      const exited = once(child, 'exit');
      const group = child.pid;
      assert.ok(group, 'run-log did not start');
      t.after(() => {
        try {
          process.kill(-group, 'SIGKILL');
        } catch {
          // The group has already exited.
        }
      });
      for (let waited = 0; !existsSync(marker); waited += 20) {
        assert.ok(waited < 10000, 'the command never wrote its marker');
        await delay(20);
      }
      process.kill(group, 'SIGINT');
      // The command is still running for this wait, so an interrupt wrongly forwarded to it would end it before `go` lets it finish.
      await delay(500);
      writeFileSync(go, '');
      const [code, signal] = await exited;
      const { folder } = JSON.parse(readFileSync(marker, 'utf8'));
      assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
      assert.equal(existsSync(folder), false, 'the run folder must be removed');
      assert.equal(detachedReceipt(dir).outcome, 'exit 0', 'the command runs to its own end and its receipt is written');
      assert.deepEqual({ code, signal }, { code: null, signal: 'SIGINT' }, 'the logger must end by the interrupt it was sent');
    });
  }

  // Starts the logger on a dirty fixture repository whose fake Git, first on PATH, passes every call to real Git except
  // that the first `add`, inside the fingerprint, writes a marker and waits for `go`. Once the logger is fingerprinting,
  // sends SIGINT to `target(pid)`, writes `go` and awaits the logger's exit. Returns how it ended and the paths to check.
  const interruptPreparation = async (t, label, target) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const bin = freshDir(t, 'run-log-bin-');
    const marker = join(dir, 'git-adding');
    const go = join(dir, 'go');
    const ran = join(dir, 'ran');
    spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
    seed(dir);
    // A dirty tree, so the snapshot before the command fingerprints it in a folder under the parent.
    writeFileSync(join(dir, 'tracked.txt'), 'changed\n');
    const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    assert.ok(realGit, 'real Git must be on PATH');
    const fakeGitBody = `const { existsSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const pass = () => process.exit(spawnSync(${JSON.stringify(realGit)}, args, { stdio: 'inherit' }).status ?? 1);
if (!args.includes('add') || existsSync(${JSON.stringify(marker)})) pass();
else {
  writeFileSync(${JSON.stringify(marker)}, '');
  const wait = setInterval(() => { if (existsSync(${JSON.stringify(go)})) { clearInterval(wait); pass(); } }, 20);
}`;
    writeFileSync(join(bin, 'git.cjs'), fakeGitBody);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nexec '${process.execPath}' '${join(bin, 'git.cjs')}' "$@"\n`, { mode: 0o755 });
    const command = `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '');`;
    const child = spawnChild(process.execPath, [SCRIPT, label, '--', process.execPath, '-e', command], {
      cwd: dir,
      env: envWithTemp(bin, parent),
      detached: true,
      stdio: 'ignore',
    });
    const exited = once(child, 'exit');
    const group = child.pid;
    assert.ok(group, 'run-log did not start');
    t.after(() => {
      try {
        process.kill(-group, 'SIGKILL');
      } catch {
        // The group has already exited.
      }
    });
    for (let waited = 0; !existsSync(marker); waited += 20) {
      assert.ok(waited < 10000, 'the logger never fingerprinted the tree');
      await delay(20);
    }
    process.kill(target(group), 'SIGINT');
    writeFileSync(go, '');
    const [code, signal] = await exited;
    return { code, signal, ran, receipt: join(dir, '.claude', 'worklog', 'job_42.md'), parent };
  };

  test('an interrupt while the logger prepares ends it before the command starts and leaves nothing behind', { skip: NO_POSIX_SIGNALS }, async (t) => {
    // A terminal's Ctrl-C reaches the whole foreground process group: the logger and the Git call it is waiting on.
    const { code, signal, ran, receipt, parent } = await interruptPreparation(t, 'temp preparation interrupted', (group) => -group);
    assert.deepEqual({ code, signal }, { code: null, signal: 'SIGINT' }, 'the logger must end by the interrupt it was sent');
    assert.equal(existsSync(ran), false, 'the command must never start');
    assert.equal(existsSync(receipt), false, 'no receipt must be written');
    assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
  });

  test('an interrupt sent to the logger alone while it prepares starts no command and leaves nothing behind', { skip: NO_POSIX_SIGNALS }, async (t) => {
    // The interrupt reaches the logger only: the Git call it is waiting on runs on and succeeds.
    const { code, signal, ran, receipt, parent } = await interruptPreparation(t, 'temp preparation interrupted alone', (group) => group);
    assert.deepEqual({ code, signal }, { code: null, signal: 'SIGINT' }, 'the logger must end by the interrupt it was sent');
    assert.equal(existsSync(ran), false, 'the command must never start');
    assert.equal(existsSync(receipt), false, 'no receipt must be written');
    assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
  });

  test('a Git call interrupted on its own while the logger prepares starts no command and leaves nothing behind', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    // The run folder is made under os.tmpdir(), which reads the real environment, not the injected one, and reads TMPDIR on
    // POSIX and TEMP or TMP on Windows.
    const saved = Object.fromEntries(['TMPDIR', 'TEMP', 'TMP'].map((key) => [key, process.env[key]]));
    Object.assign(process.env, { TMPDIR: parent, TEMP: parent, TMP: parent });
    t.after(() => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });
    // The first Git call of the preparation alone gets the interrupt; a later Git call would find no Git, so the list of
    // calls shows whether preparation went on.
    let interruptedCall;
    const git = (file, args) => {
      if (interruptedCall) return notFound();
      interruptedCall = [file, ...args];
      return { status: null, signal: 'SIGINT' };
    };
    const fake = fakeSpawn({ git });
    const result = runMain(dir, ['git call interrupted alone', '--', 'the-command'], { spawnSync: fake.spawnSync });
    assert.deepEqual(fake.calls.map(({ file, args }) => [file, ...args]), [interruptedCall], 'preparation must make no call after the interrupted Git call');
    assert.deepEqual({ exitCode: result.exitCode, signal: result.signal }, { exitCode: 130, signal: 'SIGINT' });
    assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
    assert.equal(existsSync(join(dir, '.claude')), false, 'no receipt must be written');
  });

  // The run folder is the command's temporary folder, where Node's compile cache lands unless the run turns it off.
  const withoutCompileCache = (dir, parent, extra = {}) => {
    const env = Object.entries(envWithTemp(dir, parent)).filter(([key]) => key !== 'NODE_COMPILE_CACHE' && key !== 'NODE_DISABLE_COMPILE_CACHE');
    return { ...Object.fromEntries(env), ...extra };
  };

  test('a command that enables the compile cache leaves the run folder empty', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const module = join(dir, 'cached-module.cjs');
    writeFileSync(module, 'module.exports = 1;\n');
    // enableCompileCache() writes node-compile-cache under the temporary folder as the module loads.
    const code = "require('node:module').enableCompileCache(); require(process.argv[1]);";
    const r = run(dir, ['temp compile cache', '--', process.execPath, '-e', code, module], {
      env: withoutCompileCache(dir, parent, { RUN_LOG_TEMP: 'strict' }),
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
    assert.equal(detachedReceipt(dir).temp, process.platform === 'linux' ? 'empty' : 'empty-unchecked');
  });

  test('outside strict mode the compile cache setting is left to the command', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const code = 'console.log(JSON.stringify({ disable: process.env.NODE_DISABLE_COMPILE_CACHE ?? null }));';
    const r = run(dir, ['temp default cache', '--', process.execPath, '-e', code], { env: withoutCompileCache(dir, parent) });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.split('\n').find((line) => line.startsWith('{')) ?? ''), { disable: null });
  });

  test('an explicit compile cache location is passed through', (t) => {
    const dir = freshDir(t, 'run-log-');
    const parent = freshDir(t, 'run-log-parent-');
    const cache = freshDir(t, 'run-log-cache-');
    const code = 'console.log(JSON.stringify({ cache: process.env.NODE_COMPILE_CACHE, disable: process.env.NODE_DISABLE_COMPILE_CACHE ?? null }));';
    const r = run(dir, ['temp explicit cache', '--', process.execPath, '-e', code], {
      env: withoutCompileCache(dir, parent, { NODE_COMPILE_CACHE: cache, RUN_LOG_TEMP: 'strict' }),
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.deepEqual(JSON.parse(r.stdout.split('\n').find((line) => line.startsWith('{')) ?? ''), { cache, disable: null });
  });
});

// A test:pass or test:fail event in Node's v26.15.1 shape; a test body's event carries entryFile.
/** @param {string} type @param {unknown} name @param {{ nesting?: number, file?: string, error?: Error, skip?: boolean | string, todo?: boolean | string }} [options] */
function testEvent(type, name, { nesting = 0, file = '/repo/a.test.mjs', error, ...flags } = {}) {
  const details = { duration_ms: 1, type: 'test', ...(error ? { error } : {}) };
  return { type, data: { name, nesting, testNumber: 1, details, line: 1, column: 1, file, entryFile: file, ...flags } };
}

// A failure as the runner reports it: ERR_TEST_FAILURE carrying the test's own error, or its reason text, as the cause.
/** @param {string} failureType @param {string | Error} cause @param {object} [extra] */
function testFailure(failureType, cause, extra = {}) {
  return Object.assign(new Error(typeof cause === 'string' ? cause : cause.message), { code: 'ERR_TEST_FAILURE', failureType, cause, ...extra });
}

// The reporter imported with `?report=<path>`, so a reporter that writes its own report finds its path in its own URL.
async function reporterFor(path) {
  return Reflect.get(await import(`../run-log.mjs?report=${encodeURIComponent(path)}`), 'default');
}

// What the reporter produces for `events`, fed to it as the runner does, as an async stream: the one line it wrote to its
// report file when it wrote one, else every chunk it yielded.
async function reported(events) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'run-log-report-'));
  try {
    const report = join(dir, 'report.json');
    const chunks = [];
    for await (const chunk of (await reporterFor(report))((async function* () { yield* events; })())) chunks.push(chunk);
    return existsSync(report) ? [readFileSync(report, 'utf8')] : chunks;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// True when `value` is `target` or holds it at any depth.
function holds(value, target) {
  if (value === target) return true;
  if (value === null || typeof value !== 'object') return false;
  return Object.values(value).some((inner) => holds(inner, target));
}

// The report path run-log gave a spawned `node --test` (the run folder's own report, the folder being the spawned
// environment's TMPDIR), or null when it instrumented nothing.
function reportDestination(args, options) {
  return args[0]?.startsWith('--test-reporter=spec') ? join(options.env.TMPDIR, 'run-log-tests.json') : null;
}

// An outcome report as run-log's reporter writes it: one JSON line.
function writeReport(path, summary) {
  writeFileSync(path, `${JSON.stringify(summary)}\n`);
}

const PASSING_REPORT = { pass: 3, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] };
const INSTRUMENTED = [process.execPath, '--test', 'x.test.mjs'];

// Runs `command` through `main` in `dir`. When run-log gives the child a report destination, the child calls
// `plant(report, runFolder)` before returning `result`. Returns main's result, the calls, the log's lines and its receipt.
/** @param {string} dir @param {string[]} command @param {{ plant?: (report: string, runFolder: string) => void, result?: { status: number | null, signal?: string }, env?: NodeJS.ProcessEnv, git?: SpawnStub }} [options] */
function outcomesRun(dir, command, { plant = () => {}, result = { status: 1 }, env = withoutHostNpm(TEST_ENV), git = notFound } = {}) {
  const fake = fakeSpawn({
    git,
    child: (file, args, options) => {
      const report = reportDestination(args, options);
      if (report) plant(report, dirname(report));
      return result;
    },
  });
  const r = runMain(dir, ['outcomes', '--', ...command], { spawnSync: fake.spawnSync, env });
  const lines = readFileSync(join(dir, '.claude', 'worklog', 'detached.md'), 'utf8').trimEnd().split('\n');
  return { ...r, calls: fake.calls, lines, receipt: lines.findLast((line) => line.startsWith('- ')) ?? '' };
}

// The tests= field of a receipt line as written and decoded; fails when the line has none.
function testsField(line) {
  const match = / \| tests=(unread|`([^`]*)`) \| scope=/.exec(line);
  assert.ok(match, `the receipt has no tests= field: ${line}`);
  return match[2] === undefined ? { text: 'unread', value: 'unread' } : { text: match[2], value: JSON.parse(decodeURIComponent(match[2])) };
}

// The complete backticked tests= value for `object`: percent-encoded JSON with `" , : [ ]` left readable.
const encoded = (object) => '`' + encodeURIComponent(JSON.stringify(object)).replace(/%(22|2C|3A|5B|5D)/g, (m) => decodeURIComponent(m)) + '`';

// Thirty failing rows whose four-column summary fits 8192 bytes as JSON but whose encoded field does not.
const THIRTY_ROWS = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 30, nested: 0, notPassed: Array.from({ length: 30 }, (_, index) => ['x.test.mjs', `failing ${index}${' '.repeat(100)}`, 0, 'fail', 'ERR_ASSERTION', 'fails']) };
const fourColumns = (report) => ({ ...report, notPassed: report.notPassed.map((row) => row.slice(0, 4)) });

// The tests value parseReceipt decodes, read by name so that a parser without it fails an assertion, not the type check.
function parsedTests(line) {
  return Reflect.get(parseReceipt(line) ?? {}, 'tests');
}

const REASONS = /^ {2}reasons: `([^`]*)`$/;

function outcomeOf(receipt) {
  return /^- \S+ \| outcomes \| `[^`]*` \| (.+?) \| completed=/.exec(receipt)?.[1];
}

// The child's result reaches main's return and the receipt unchanged.
function assertKept(r, result, name) {
  const expected = result.status === null ?
    { exitCode: undefined, signal: result.signal, outcome: `killed by ${result.signal}` } :
    { exitCode: result.status, signal: undefined, outcome: `exit ${result.status}` };
  assert.deepEqual({ exitCode: r.exitCode, signal: r.signal, outcome: outcomeOf(r.receipt) }, expected, name);
}

// Why a link of `kind` ('hard', 'file' or 'junction') cannot be made in `dir`, or null when it can. Only a missing
// link privilege (EPERM) skips a case; any other failure is the test's own.
function linkRefused(dir, kind) {
  const target = join(dir, `probe-${kind}-target`);
  if (kind === 'junction') mkdirSync(target);
  else writeFileSync(target, '');
  try {
    if (kind === 'hard') linkSync(target, join(dir, `probe-${kind}`));
    else symlinkSync(target, join(dir, `probe-${kind}`), kind);
    return null;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    return `creating a ${kind} link needs a privilege this machine lacks (EPERM)`;
  }
}

// Runs `fn` while `fs[method]` is replaced by `implementation`, which gets the original first. syncBuiltinESMExports
// carries the replacement to the named imports run-log took from node:fs.
function withFsMock(t, method, implementation, fn) {
  const original = fs[method];
  const mocked = t.mock.method(fs, method, (...args) => implementation(original, ...args));
  syncBuiltinESMExports();
  try {
    return fn();
  } finally {
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
}

const at = (path, target) => typeof path === 'string' && resolve(path) === target;

test('the run-log reporter sums test events into one outcome report and never throws', async (t) => {
  const runLog = await import('../run-log.mjs');
  // Read by name, so a missing export fails this assertion rather than the type check.
  const testOutcomes = Reflect.get(runLog, 'default');
  assert.equal(typeof testOutcomes, 'function', 'run-log.mjs exports no default reporter');
  const file = '/repo/a.test.mjs';
  const unloadedFile = '/repo/sub/b.test.mjs';
  const assertion = testFailure('testCodeFailure', Object.assign(new Error('Expected values to be strictly equal:\n\n1 !== 2\n'), { code: 'ERR_ASSERTION' }));
  const line = (counts, notPassed = []) => `${JSON.stringify({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, ...counts, notPassed })}\n`;
  /** @type {[string, object[], string][]} */
  const cases = [
    ['an assertion failure, with its test:complete twin', [{ type: 'test:complete', data: testEvent('test:fail', 'compares', { error: assertion }).data }, testEvent('test:fail', 'compares', { error: assertion })],
      line({ fail: 1 }, [[file, 'compares', 0, 'fail', 'ERR_ASSERTION', 'Expected values to be strictly equal:']])],
    ['a pass among other events', [{ type: 'test:start', data: { name: 'passes', nesting: 0, file } }, { type: 'test:diagnostic', data: { message: 'tests 1', nesting: 0 } }, testEvent('test:pass', 'passes')],
      line({ pass: 1 })],
    ['a skip', [testEvent('test:pass', 'skipped', { skip: true })], line({ skip: 1 }, [[file, 'skipped', 0, 'skip', '', '']])],
    ['a todo', [testEvent('test:pass', 'later', { todo: true })], line({ todo: 1 }, [[file, 'later', 0, 'todo', '', '']])],
    ['a test its parent cancelled', [testEvent('test:fail', 'child', { nesting: 1, error: testFailure('cancelledByParent', 'test did not finish before its parent and was cancelled') })],
      line({ cancelled: 1, nested: 1 }, [[file, 'child', 1, 'cancelled', 'ERR_TEST_FAILURE', 'test did not finish before its parent and was cancelled']])],
    ['a nested pass and a nested failure', [
      testEvent('test:pass', 'nested passes', { nesting: 1 }),
      testEvent('test:fail', 'nested fails', { nesting: 1, error: testFailure('testCodeFailure', Object.assign(new Error('nested on purpose'), { code: 'ERR_ASSERTION' })) }),
    ], line({ pass: 1, fail: 1, nested: 2 }, [[file, 'nested fails', 1, 'fail', 'ERR_ASSERTION', 'nested on purpose']])],
    // A file that fails to load is reported under its own path, with its own exitCode and no entryFile.
    ['a file that failed to load', [{ type: 'test:fail', data: {
      name: unloadedFile, nesting: 0, testNumber: 2, line: 1, column: 1, file: unloadedFile,
      details: { duration_ms: 1, type: 'test', error: testFailure('testCodeFailure', 'test failed', { exitCode: 1, signal: null }) },
    } }], line({ fail: 1 }, [[unloadedFile, unloadedFile, 0, 'unloaded', 'ERR_TEST_FAILURE', 'test failed']])],
    ['a body failure named as its file whose cause carries an exit code', [testEvent('test:fail', file, { error: testFailure('testCodeFailure', Object.assign(new Error('with exit'), { exitCode: 3 })) })],
      line({ fail: 1 }, [[file, file, 0, 'fail', 'ERR_TEST_FAILURE', 'with exit']])],
    ['a long message', [testEvent('test:fail', 'long', { error: testFailure('testCodeFailure', Object.assign(new Error(`${'m'.repeat(200)}\nsecond line`), { code: 'ERR_ASSERTION' })) })],
      line({ fail: 1 }, [[file, 'long', 0, 'fail', 'ERR_ASSERTION', `${'m'.repeat(160)}...`]])],
    ['a test that timed out', [testEvent('test:fail', 'slow', { error: testFailure('testTimeoutFailure', 'test timed out after 10ms') })],
      line({ cancelled: 1 }, [[file, 'slow', 0, 'cancelled', 'ERR_TEST_FAILURE', 'test timed out after 10ms']])],
    ['a test that was aborted', [testEvent('test:fail', 'stopped', { error: testFailure('testAborted', 'The operation was aborted') })],
      line({ cancelled: 1 }, [[file, 'stopped', 0, 'cancelled', 'ERR_TEST_FAILURE', 'The operation was aborted']])],
    ['a skip with an empty reason', [testEvent('test:pass', 'quiet skip', { skip: '' })], line({ skip: 1 }, [[file, 'quiet skip', 0, 'skip', '', '']])],
    ['a failing todo with an empty reason', [testEvent('test:fail', 'quiet todo', { todo: '', error: assertion })],
      line({ todo: 1 }, [[file, 'quiet todo', 0, 'todo', 'ERR_ASSERTION', 'Expected values to be strictly equal:']])],
  ];
  for (const [name, events, expected] of cases) assert.deepEqual(await reported(events), [expected], name);

  // A report path that is a directory: the write fails, and the reporter still completes, yields nothing and leaves it empty.
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'run-log-report-dir-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let drained;
  await assert.doesNotReject(async () => {
    drained = [];
    for await (const chunk of (await reporterFor(directory))((async function* () { yield testEvent('test:pass', 'passes'); })())) drained.push(chunk);
  }, 'a report path that is a directory: the reporter completes');
  assert.deepEqual([drained, readdirSync(directory)], [[], []], 'nothing yielded and the directory left empty');

  // A report path that already holds a regular file: the reporter never overwrites it and yields nothing.
  const occupied = join(directory, 'occupied.json');
  writeFileSync(occupied, 'occupied\n');
  const yielded = [];
  await assert.doesNotReject(async () => {
    for await (const chunk of (await reporterFor(occupied))((async function* () { yield testEvent('test:pass', 'passes'); })())) yielded.push(chunk);
  }, 'an occupied report path: the reporter completes');
  assert.deepEqual([yielded, readFileSync(occupied, 'utf8')], [[], 'occupied\n'], 'nothing yielded and the existing file left unchanged');

  // 130000 copies of one control character and one euro sign: 520000 raw bytes, within the raw check, but the control
  // character serialises to six characters, so the row is 910000 characters and 1170000 UTF-8 bytes, past the budget.
  const serialisedPast = '\u0001€'.repeat(130000);
  assert.deepEqual([Buffer.byteLength(serialisedPast), JSON.stringify(serialisedPast).length - 2, Buffer.byteLength(JSON.stringify(serialisedPast)) - 2], [520000, 910000, 1170000]);
  /** @type {[string, object][]} */
  const broken = [
    ['a details getter that throws', { type: 'test:fail', data: { name: 'throws', nesting: 0, file, get details() { throw new Error('hostile event'); } } }],
    ['null data', { type: 'test:fail', data: null }],
    ['a numeric name', testEvent('test:fail', 42, { error: assertion })],
    ['a passing event with a numeric name', testEvent('test:pass', 42)],
    ['a row whose serialised bytes pass the budget', testEvent('test:pass', serialisedPast, { skip: true })],
  ];
  // Each broken report is final: a valid failure after it is drained, not recorded.
  for (const [name, event] of broken) {
    let out;
    await assert.doesNotReject(async () => {
      out = await reported([event, testEvent('test:fail', 'after', { error: assertion })]);
    }, `${name}: the reporter completes`);
    assert.deepEqual(out, ['{"broken":true}\n'], name);
  }

  // 400000 euro signs: 1200000 UTF-8 bytes past the budget in only 400000 characters; the row is never serialised.
  const rawPast = '€'.repeat(400000);
  assert.equal(Buffer.byteLength(rawPast), 1200000);
  const stringify = t.mock.method(JSON, 'stringify');
  let chunks;
  try {
    chunks = await reported([testEvent('test:pass', rawPast, { skip: true })]);
  } finally {
    stringify.mock.restore();
  }
  assert.deepEqual(chunks, ['{"broken":true}\n'], 'a row whose raw bytes pass the budget');
  assert.equal(stringify.mock.calls.some(({ arguments: [value] }) => holds(value, rawPast)), false, 'the oversized row must never reach JSON.stringify');
});

test('a plain node --test run records its totals and every test that did not pass', (t) => {
  const dir = freshDir(t, 'run-log-');
  const parent = freshDir(t, 'run-log-parent-');
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(dir, 'a.test.mjs'), [
    "import { describe, test } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "test('passes', () => {});",
    "test('fails', () => { assert.fail('fails on purpose'); });",
    "test('skipped', { skip: true }, () => {});",
    "describe('suite', () => { test('nested fails', () => { assert.fail('nested on purpose'); }); });",
    '',
  ].join('\n'));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'sub', 'b.test.mjs'), "import { missing } from './missing.mjs';\nconsole.log(missing);\n");
  // The outer runner marks its test processes with NODE_TEST_CONTEXT; the run under test must be a plain one.
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...TEST_ENV, TMPDIR: parent, TMP: parent, TEMP: parent, RUN_LOG_TEMP: 'strict' };
  delete env.NODE_TEST_CONTEXT;
  const r = run(dir, ['test outcomes', '--', process.execPath, '--test', 'a.test.mjs', 'sub/b.test.mjs'], { env });
  assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
  const lines = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8').trimEnd().split('\n');
  assert.equal(/ \| temp=(\S+) \| /.exec(lines[0])?.[1], process.platform === 'linux' ? 'empty' : 'empty-unchecked', `${r.stdout}${r.stderr}`);
  const { text, value } = testsField(lines[0]);
  assert.equal(typeof value, 'object', `the run's outcomes must be read: ${r.stderr}`);
  const { notPassed, ...counts } = value;
  assert.deepEqual(counts, { pass: 1, skip: 1, todo: 0, cancelled: 0, fail: 4, nested: 1 });
  const rows = [
    ['a.test.mjs', 'fails', 0, 'fail'],
    ['a.test.mjs', 'suite', 0, 'fail'],
    ['a.test.mjs', 'nested fails', 1, 'fail'],
    ['a.test.mjs', 'skipped', 0, 'skip'],
    ['sub/b.test.mjs', 'sub/b.test.mjs', 0, 'unloaded'],
  ];
  const asSet = (list) => list.map((row) => JSON.stringify(row)).sort();
  assert.deepEqual(asSet(notPassed), asSet(rows));
  assert.ok(text.includes('nested%20fails'), text);
  assert.ok(text.includes('"notPassed":[['), `the field keeps its readable punctuation: ${text}`);
  assert.equal(text.includes('\\'), false, `the field holds no backslash: ${text}`);
  assert.doesNotMatch(text, /\s/);
  assert.equal(lines.length, 2, 'the receipt and its reasons line');
  const reasons = REASONS.exec(lines[1] ?? '');
  assert.ok(reasons, `the receipt must be followed by its reasons line: ${lines[1]}`);
  const pairs = JSON.parse(reasons[1]);
  assert.equal(pairs.length, notPassed.length, 'one reason per row, in row order');
  assert.deepEqual(pairs[notPassed.findIndex(([, name]) => name === 'fails')], ['ERR_ASSERTION', 'fails on purpose']);
  assert.deepEqual(parsedTests(lines[0]), value);
  assert.deepEqual(readdirSync(parent), [], 'the run folder must be gone');

  // A report path that a test turned into a directory: the run is unread and keeps its exit result.
  writeFileSync(join(dir, 'p.test.mjs'), [
    "import { test } from 'node:test';",
    "import { mkdirSync, rmSync } from 'node:fs';",
    "import { tmpdir } from 'node:os';",
    "import { join } from 'node:path';",
    "test('replaces the report', () => {",
    "  const report = join(tmpdir(), 'run-log-tests.json');",
    '  rmSync(report, { force: true });',
    '  mkdirSync(report);',
    '});',
    '',
  ].join('\n'));
  /** @type {NodeJS.ProcessEnv} */
  const plainEnv = { ...TEST_ENV, TMPDIR: parent, TMP: parent, TEMP: parent };
  delete plainEnv.NODE_TEST_CONTEXT;
  const replacedRun = run(dir, ['directory report', '--', process.execPath, '--test', 'p.test.mjs'], { env: plainEnv });
  const replacedReceipt = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8').trimEnd().split('\n').findLast((entry) => entry.startsWith('- ')) ?? '';
  assert.deepEqual([replacedRun.status, / \| (exit \d+) \| /.exec(replacedReceipt)?.[1], testsField(replacedReceipt).text], [0, 'exit 0', 'unread'], `${replacedRun.stdout}${replacedRun.stderr}`);
  assert.equal(replacedRun.stderr.split('\n').filter((entry) => entry.startsWith('run-log: test outcomes unread:')).length, 1, replacedRun.stderr);

  // A report replaced after run-log verified it is no longer that report, so strict mode counts it as a leftover.
  withDir((caseDir) => {
    let folder;
    let swapped = false;
    const replaced = withFsMock(t, 'readdirSync', (original, path, ...rest) => {
      if (!swapped && folder && at(path, folder)) {
        swapped = true;
        writeReport(join(folder, 'replacement.json'), PASSING_REPORT);
        renameSync(join(folder, 'replacement.json'), join(folder, 'run-log-tests.json'));
      }
      return Reflect.apply(original, fs, [path, ...rest]);
    }, () => outcomesRun(caseDir, INSTRUMENTED, {
      result: { status: 0 },
      env: { ...withoutHostNpm(TEST_ENV), RUN_LOG_TEMP: 'strict' },
      plant: (report, runFolder) => {
        writeReport(report, PASSING_REPORT);
        folder = resolve(runFolder);
      },
    }));
    assert.equal(replaced.exitCode, 1, replaced.stderr);
    assert.match(replaced.stderr, /run-log-tests\.json/);
    assert.equal(outcomeOf(replaced.receipt), 'exit 1');
    assert.ok(swapped, "the mock must reach run-log's listing of the run folder");
  });
});

// A title holding every regular-expression character, so an unescaped or unanchored pattern selects nothing or a decoy.
const EXACT_TITLE = 'top (x) [y] a.b*c+d?e{1}f|g\\h$^';

// A repository whose a.test.mjs holds the exact title, two failing decoys that contain it, a suite, a skipped test and
// a `twice` that b.test.mjs repeats. `exactRun` runs the real CLI there and returns its result with its newest receipt.
function exactFixture(t) {
  const dir = freshDir(t, 'run-log-exact-');
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(dir, 'a.test.mjs'), [
    "import { describe, test } from 'node:test';",
    "import assert from 'node:assert/strict';",
    `const S = ${JSON.stringify(EXACT_TITLE)};`,
    'test(S, () => {});',
    "test(S + ' extra', () => { assert.fail('decoy'); });",
    "test('the ' + S, () => { assert.fail('decoy'); });",
    "describe('suite A', () => {",
    "  test('inner', () => {});",
    "  test('other', () => { assert.fail('decoy'); });",
    '});',
    "test('skipped one', { skip: true }, () => {});",
    "test('twice', () => {});",
    '',
  ].join('\n'));
  writeFileSync(join(dir, 'b.test.mjs'), "import { test } from 'node:test';\ntest('twice', () => {});\n");
  writeFileSync(join(dir, 'c.test.mjs'), [
    "import { test } from 'node:test';",
    "test('parent', async (t) => {",
    "  await t.test('child one', () => {});",
    "  await t.test('child two', () => {});",
    '});',
    '',
  ].join('\n'));
  writeFileSync(join(dir, 'helper.mjs'), "import { test } from 'node:test';\nexport const register = () => test('from helper', () => {});\n");
  writeFileSync(join(dir, 'd.test.mjs'), [
    "import { describe } from 'node:test';",
    "import { register } from './helper.mjs';",
    "describe('suite D', () => { register(); });",
    '',
  ].join('\n'));
  for (const name of ['e.test.mjs', 'f.test.mjs']) {
    writeFileSync(join(dir, name), "import { register } from './helper.mjs';\nregister();\n");
  }
  // The outer runner marks its test processes with NODE_TEST_CONTEXT; the run under test must be a plain one.
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...TEST_ENV };
  delete env.NODE_TEST_CONTEXT;
  return (titles, files, leading = []) => {
    const r = run(dir, [...leading, ...titles.flatMap((title) => ['--exact-test', title]), 'exact', '--', process.execPath, '--test', ...files], { env });
    const receipt = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '';
    return { ...r, receipt, exit: / \| (exit \d+) \| /.exec(receipt)?.[1] };
  };
}

test('run-log --exact-test runs exactly the named tests, escaping their regular-expression characters', (t) => {
  const exactRun = exactFixture(t);
  const r = exactRun([EXACT_TITLE, 'suite A inner'], ['a.test.mjs']);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(r.exit, 'exit 0', r.receipt);
  // Node reports the two named tests and the suite that holds `inner`; the decoys, `other`, the skipped test and
  // `twice` are not run and so not reported.
  assert.deepEqual(testsField(r.receipt).value, { pass: 3, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 1, notPassed: [] }, r.receipt);
});

test('run-log --exact-test fails loud when a named test is missing, skipped or matched twice', (t) => {
  const exactRun = exactFixture(t);
  /** @type {[string, string[]][]} */
  const cases = [['no such test', ['a.test.mjs']], ['skipped one', ['a.test.mjs']], ['twice', ['a.test.mjs', 'b.test.mjs']]];
  for (const [title, files] of cases) {
    const r = exactRun([title], files);
    assert.equal(r.status, 1, `${title}: ${r.stdout}${r.stderr}`);
    assert.equal(r.exit, 'exit 1', `${title}: ${r.receipt}`);
    assert.equal(testsField(r.receipt).value.fail, 0, `${title}: the decoys must not run: ${r.receipt}`);
    const failure = r.stderr.split('\n').find((line) => line.startsWith('run-log: exact test selection failed:'));
    assert.ok(failure?.includes(title), `${title}: ${r.stderr}`);
  }
});

test('run-log --exact-test refuses a command whose tests it cannot count', (t) => {
  for (const [name, args, refusal] of /** @type {[string, string[], RegExp][]} */ ([
    ['a command that is not node --test', ['--exact-test', 'twice', 'exact', '--', 'npm', 'test'], /^run-log: --exact-test /],
    ['a node --test run that picks its own reporter', ['--exact-test', 'twice', 'exact', '--', 'node', '--test', '--test-reporter=tap', 'a.test.mjs'], /^run-log: --exact-test needs a plain node --test command that does not choose its own reporter or isolation\n$/],
    ['a missing title', ['--exact-test', '--', 'node', '--test', 'a.test.mjs'], /^run-log: --exact-test needs a title\n$/],
    ['a blank title', ['--exact-test', ' ', 'exact', '--', 'node', '--test', 'a.test.mjs'], /^run-log: --exact-test title must be nonblank\n$/],
  ])) {
    const dir = freshDir(t, 'run-log-exact-');
    const fake = fakeSpawn();
    const r = runMain(dir, args, { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `${name}: ${r.stderr}`);
    // existing behaviour: the refusal text names the rule each row breaks.
    assert.match(r.stderr, refusal, name);
    assert.deepEqual(started(fake.calls), [], `${name} must start no command`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${name} must write no receipt`);
  }
});

test('run-log --exact-test covers the subtests a named test runs', (t) => {
  const exactRun = exactFixture(t);
  const r = exactRun(['parent'], ['c.test.mjs']);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(r.exit, 'exit 0', r.receipt);
  assert.deepEqual(testsField(r.receipt).value, { pass: 3, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 2, notPassed: [] }, r.receipt);
});

test('run-log --exact-test reads tests an imported module registers', (t) => {
  const exactRun = exactFixture(t);
  const found = exactRun(['suite D from helper'], ['d.test.mjs']);
  assert.equal(found.status, 0, `${found.stdout}${found.stderr}`);
  assert.equal(found.exit, 'exit 0', found.receipt);
  const twice = exactRun(['from helper'], ['e.test.mjs', 'f.test.mjs']);
  assert.equal(twice.status, 1, `${twice.stdout}${twice.stderr}`);
  assert.equal(twice.exit, 'exit 1', twice.receipt);
  const failure = twice.stderr.split('\n').find((line) => line.startsWith('run-log: exact test selection failed:'));
  assert.ok(failure?.includes('e.test.mjs') && failure.includes('f.test.mjs'), twice.stderr);
  assert.doesNotMatch(twice.stderr, /test outcomes unread/);
});

test('run-log --exact-test fails loud when two titles name the same test', (t) => {
  const exactRun = exactFixture(t);
  const r = exactRun(['inner', 'suite A inner'], ['a.test.mjs']);
  assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
  assert.equal(r.exit, 'exit 1', r.receipt);
  const failure = r.stderr.split('\n').find((line) => line.startsWith('run-log: exact test selection failed:'));
  assert.ok(failure?.includes('"inner"') && failure.includes('"suite A inner"'), r.stderr);
});

test('run-log --exact-test refuses an option it would read as a label word', (t) => {
  for (const args of [
    ['--exact-test=twice', 'exact', '--', 'node', '--test', 'a.test.mjs'],
    ['exact', '--exact-test', 'twice', '--', 'node', '--test', 'a.test.mjs'],
  ]) {
    const dir = freshDir(t, 'run-log-exact-');
    const fake = fakeSpawn();
    const r = runMain(dir, args, { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `${args.join(' ')}: ${r.stderr}`);
    assert.deepEqual(started(fake.calls), [], `${args.join(' ')} must start no command`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${args.join(' ')} must write no receipt`);
  }
});

// The reporter run-log names to a Vitest run: run-receipt.mjs beside it, by absolute path.
const VITEST_REPORTER = join(dirname(SCRIPT), 'lib', 'run-receipt.mjs');
const VITEST_TITLE = 'adds two numbers';

// Runs `args` through `main` in `dir` with a Vitest child that writes `report`, when given, where run-log's
// RUN_LOG_VITEST_REPORT names, then returns `result`; with no report it is any runner's child. Returns main's result,
// the calls and the newest receipt, or '' for none.
/** @param {string} dir @param {string[]} args @param {{ report?: object, result?: { status: number, stdout?: Buffer } }} [options] */
function vitestLogRun(dir, args, { report, result = { status: 0 } } = {}) {
  const fake = fakeSpawn({
    child: (file, childArgs, options) => {
      const destination = /** @type {{ env: NodeJS.ProcessEnv }} */ (options).env.RUN_LOG_VITEST_REPORT;
      if (report && destination) writeReport(destination, report);
      return result;
    },
  });
  const r = runMain(dir, args, { spawnSync: fake.spawnSync, platform: 'linux' });
  const log = join(dir, '.claude', 'worklog', 'detached.md');
  const receipt = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '' : '';
  return { ...r, calls: fake.calls, receipt };
}

// A Vitest report row as run-log's reporter writes one: [file, name, fullName, outcome, id, insideIds, nesting].
/** @param {string} file @param {string} name @param {string} fullName @param {string} outcome @param {number} [id] @param {number[]} [insideIds] @param {number} [nesting] */
const vitestRow = (file, name, fullName, outcome, id = 1, insideIds = [], nesting = 0) => [file, name, fullName, outcome, id, insideIds, nesting];

// new behaviour: a Vitest run under --exact-test gets run-log's reporter and records its one named test with `exact`.
test("run-log --exact-test records a Vitest run's named test through its own reporter", (t) => {
  const command = ['npx', 'vitest', 'run', 'a.test.ts', '--reporter=default'];
  const passDir = freshDir(t, 'run-log-vitest-');
  writeFileSync(join(passDir, 'a.test.ts'), '');
  const passed = vitestLogRun(passDir, ['--exact-test', VITEST_TITLE, 'vitest', '--', ...command], {
    report: { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], executed: [vitestRow(join(passDir, 'a.test.ts'), VITEST_TITLE, VITEST_TITLE, 'pass')] },
  });
  assert.equal(passed.exitCode, 0, passed.stderr);
  assert.deepEqual(started(passed.calls), [['npx', ['vitest', 'run', `--reporter=${VITEST_REPORTER}`, 'a.test.ts', '--reporter=default']]]);
  const [passCall] = passed.calls.filter(({ file }) => file !== 'git');
  assert.equal(typeof /** @type {{ env: NodeJS.ProcessEnv }} */ (passCall.options).env.RUN_LOG_VITEST_REPORT, 'string', 'run-log names the report path');
  assert.deepEqual(receiptFields(passed.receipt).command, command, 'the receipt records the command as written');
  assert.equal(`\`${testsField(passed.receipt).text}\``, encoded({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: ['a.test.ts', VITEST_TITLE, VITEST_TITLE, 0] }), passed.receipt);

  // `vitest run` with the reporter's value as its own word; the test named by its suite and its name.
  const failDir = freshDir(t, 'run-log-vitest-');
  writeFileSync(join(failDir, 'a.test.ts'), '');
  const failed = vitestLogRun(failDir, ['--exact-test', `math ${VITEST_TITLE}`, 'outcomes', '--', 'vitest', 'run', 'a.test.ts', '--reporter', 'default'], {
    report: { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 1, notPassed: [[join(failDir, 'a.test.ts'), VITEST_TITLE, 1, 'fail', 'ERR_ASSERTION', 'expected 3 to be 4']], executed: [vitestRow(join(failDir, 'a.test.ts'), VITEST_TITLE, `math ${VITEST_TITLE}`, 'fail', 1, [], 1)] },
    result: { status: 1 },
  });
  assert.equal(failed.exitCode, 1, failed.stderr);
  assert.deepEqual(started(failed.calls), [['vitest', ['run', `--reporter=${VITEST_REPORTER}`, 'a.test.ts', '--reporter', 'default']]]);
  assert.equal(outcomeOf(failed.receipt), 'exit 1');
  assert.equal(`\`${testsField(failed.receipt).text}\``, encoded({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 1, notPassed: [['a.test.ts', VITEST_TITLE, 1, 'fail']], exact: ['a.test.ts', VITEST_TITLE, `math ${VITEST_TITLE}`, 1] }), failed.receipt);

  // The command names the file through a linked folder; the report names its real path. Both are one file.
  const linkDir = freshDir(t, 'run-log-vitest-');
  mkdirSync(join(linkDir, 'real'));
  writeFileSync(join(linkDir, 'real', 'a.test.ts'), '');
  symlinkSync(join(linkDir, 'real'), join(linkDir, 'link'), 'junction');
  const linked = vitestLogRun(linkDir, ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', 'link/a.test.ts', '--reporter=default'], {
    report: { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], executed: [vitestRow(join(linkDir, 'real', 'a.test.ts'), VITEST_TITLE, VITEST_TITLE, 'pass')] },
  });
  assert.equal(linked.exitCode, 0, linked.stderr);
  const linkedTests = testsField(linked.receipt).value;
  // Which spelling of the one file `exact` records is not this case's claim; that it is read is.
  assert.deepEqual({ ...linkedTests, exact: linkedTests.exact?.slice(1) }, { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: [VITEST_TITLE, VITEST_TITLE, 0] }, linked.receipt);

  // Without --exact-test the command runs as written and its outcomes stay unread.
  const plainDir = freshDir(t, 'run-log-vitest-');
  writeFileSync(join(plainDir, 'a.test.ts'), '');
  const plain = vitestLogRun(plainDir, ['vitest', '--', ...command]);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.deepEqual(started(plain.calls), [['npx', command.slice(1)]]);
  assert.equal(testsField(plain.receipt).text, 'unread', plain.receipt);
});

// new behaviour: a Vitest report that does not show exactly the one named test, top level, from the named file is unread.
test('run-log --exact-test records a Vitest selection it cannot trust as unread', (t) => {
  const counts = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0 };
  /** @type {[string, (a: string, b: string) => object, string[]?][]} */
  const cases = [
    ['no row', () => ({ ...counts, notPassed: [], executed: [] })],
    ['an unnamed passing row', (a) => ({ ...counts, pass: 2, notPassed: [], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass', 1), vitestRow(a, 'subtracts', 'subtracts', 'pass', 2)] })],
    ['an unnamed started-then-skipped row', (a) => ({ ...counts, pass: 1, skip: 1, notPassed: [[a, 'subtracts', 0, 'skip', '', '']], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass', 1), vitestRow(a, 'subtracts', 'subtracts', 'skip', 2)] })],
    ['the named test skipped', (a) => ({ ...counts, skip: 1, notPassed: [[a, VITEST_TITLE, 0, 'skip', '', '']], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'skip')] })],
    ['the one named row inside another test', (a) => ({ ...counts, pass: 1, notPassed: [], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass', 2, [1])] })],
    ['the row from a file after -- rather than the named one', (a, b) => ({ ...counts, pass: 1, notPassed: [], executed: [vitestRow(b, VITEST_TITLE, VITEST_TITLE, 'pass')] }), ['--', 'b.test.ts']],
    ['a summary that contradicts the row', (a) => ({ ...counts, pass: 2, notPassed: [], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass')] })],
    ['a row without its nesting', (a) => ({ ...counts, pass: 1, notPassed: [], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass').slice(0, 6)] })],
    ['the named test failed while the command exited 0', (a) => ({ ...counts, fail: 1, notPassed: [[a, VITEST_TITLE, 0, 'fail', 'ERR_ASSERTION', 'expected 3 to be 4']], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'fail')] })],
    ['an unloaded module', (a, b) => ({ ...counts, pass: 1, fail: 1, notPassed: [[b, b, 0, 'unloaded', '', 'Cannot find module']], executed: [vitestRow(a, VITEST_TITLE, VITEST_TITLE, 'pass')] })],
  ];
  for (const [name, report, trailing = []] of cases) {
    const dir = freshDir(t, 'run-log-vitest-');
    writeFileSync(join(dir, 'a.test.ts'), '');
    writeFileSync(join(dir, 'b.test.ts'), '');
    const r = vitestLogRun(dir, ['--exact-test', VITEST_TITLE, 'outcomes', '--', 'npx', 'vitest', 'run', 'a.test.ts', '--reporter=default', ...trailing], {
      report: report(join(dir, 'a.test.ts'), join(dir, 'b.test.ts')),
    });
    assert.equal(r.exitCode, 1, `${name}: ${r.stderr}`);
    assert.equal(outcomeOf(r.receipt), 'exit 1', `${name}: ${r.receipt}`);
    assert.equal(testsField(r.receipt).text, 'unread', `${name}: ${r.receipt}`);
    assert.ok(r.stderr.split('\n').some((line) => line.startsWith('run-log: exact test selection failed: ')), `${name}: ${r.stderr}`);
  }
});

// new behaviour: a command outside the supported forms is refused before it starts, naming its runner.
test('run-log --exact-test names a runner whose tests it cannot count', (t) => {
  const refusal = (runner) => `run-log: --exact-test cannot count the tests of ${runner}: it reads a plain node --test command, npx vitest run or vitest run with the test file next and its reporter named with --reporter before any --, or exactly npx playwright test or playwright test, the test file, --reporter= naming only list, line, dot, junit, null, github or blob, --grep and a pattern not starting with -, and optionally --project=<name> last, or exactly npx supabase test db or supabase test db, the test file and --debug, or exactly cargo test or cargo +<toolchain> test, optionally --locked, optionally --manifest-path <path>, --package <name>, one of --lib, --bin <name> or --test <name>, then --, --exact, the test's path, which is also the title, and optionally --ignored last\n`;
  /** @type {[string, string[], string][]} */
  const cases = [
    ['cargo test', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'cargo', 'test'], 'cargo'],
    ['Vitest with no reporter', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', 'a.test.ts'], 'vitest'],
    ['the reporter after --', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', 'a.test.ts', '--', '--reporter=default'], 'vitest'],
    ['an option where the file should be', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', '--reporter=default', 'a.test.ts'], 'vitest'],
    ['two titles', ['--exact-test', VITEST_TITLE, '--exact-test', 'subtracts', 'vitest', '--', 'npx', 'vitest', 'run', 'a.test.ts', '--reporter=default'], 'vitest'],
    ['a folder where the file should be', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', 'tests', '--reporter=default'], 'vitest'],
    ['an option as the reporter', ['--exact-test', VITEST_TITLE, 'vitest', '--', 'npx', 'vitest', 'run', 'a.test.ts', '--reporter', '--watch'], 'vitest'],
  ];
  for (const [name, args, runner] of cases) {
    const dir = freshDir(t, 'run-log-vitest-');
    writeFileSync(join(dir, 'a.test.ts'), '');
    mkdirSync(join(dir, 'tests'));
    const fake = fakeSpawn();
    const r = runMain(dir, args, { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `${name}: ${r.stderr}`);
    assert.equal(r.stderr, refusal(runner), name);
    assert.deepEqual(started(fake.calls), [], `${name} must start no command`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${name} must write no receipt`);
  }
});

const PLAYWRIGHT_TITLE = 'saves the booking';
const PLAYWRIGHT_COMMAND = ['npx', 'playwright', 'test', 'a.spec.ts', '--reporter=list', '--grep', PLAYWRIGHT_TITLE];

// The variables run-log reads before a Playwright run and the report names it sets, taken out of the test's own
// environment, whatever their case, so no host value decides a case; `extra` adds the case's own.
const PLAYWRIGHT_VARIABLES = ['PW_TEST_REPORTER', 'PWTEST_WATCH', 'PWPAUSE', 'PWDEBUG', 'npm_config_pwdebug', 'npm_package_config_pwdebug', 'PLAYWRIGHT_JSON_OUTPUT_FILE', 'PLAYWRIGHT_JSON_OUTPUT_NAME'].map((name) => name.toUpperCase());
/** @param {NodeJS.ProcessEnv} [extra] */
function playwrightEnv(extra = {}) {
  return { ...Object.fromEntries(Object.entries(withoutHostNpm(TEST_ENV)).filter(([key]) => !PLAYWRIGHT_VARIABLES.includes(key.toUpperCase()))), ...extra };
}

// One attempt of a Playwright test as its JSON reporter writes it (runner/index.js:4150-4164), the `retry`th; a failed or
// timed-out attempt carries its error.
/** @param {string} status @param {number} [retry] */
function playwrightAttempt(status, retry = 0) {
  const error = status === 'failed' || status === 'timedOut' ? { message: 'expected 3 to be 4\n    at a.spec.ts:5:19', stack: 'Error: expected 3 to be 4' } : undefined;
  return { workerIndex: 0, parallelIndex: 0, status, duration: 12, ...(error && { error }), errors: error ? [error] : [], stdout: [], stderr: [], retry, startTime: '2026-12-20T10:00:00.000Z', annotations: [], attachments: [] };
}

// A test entry of a spec, one per project that ran it (runner/index.js:4139-4149), its project's id being its name.
/** @param {{ project?: string, expectedStatus?: string, status?: string, attempts?: string[] }} [test] */
function playwrightTest({ project = 'chromium', expectedStatus = 'passed', status = 'expected', attempts = ['passed'] } = {}) {
  return { timeout: 30000, annotations: [], expectedStatus, projectId: project, projectName: project, results: attempts.map((attempt, retry) => playwrightAttempt(attempt, retry)), status };
}

// A spec (runner/index.js:4128-4138), its file relative to the report's rootDir.
/** @param {string} title @param {ReturnType<typeof playwrightTest>[]} [tests] @param {string} [file] */
function playwrightSpec(title, tests = [playwrightTest()], file = 'a.spec.ts') {
  return { title, ok: tests.every((test) => test.status !== 'unexpected'), tags: [], tests, id: `${file}-${title}`, file, line: 5, column: 3 };
}

// Playwright 1.62.1's JSON report (runner/index.js:4025-4058, 4059-4086): config.rootDir a POSIX path, one suite for
// `file` holding `specs`, inside a describe suite titled `describe` when given, and no suite when no spec ran.
/** @param {string} dir @param {ReturnType<typeof playwrightSpec>[]} specs @param {{ file?: string, describe?: unknown, errors?: object[], rootDir?: string }} [options] */
function playwrightReport(dir, specs, { file = 'a.spec.ts', describe: describeTitle, errors = [], rootDir = dir.replaceAll('\\', '/') } = {}) {
  const tests = specs.flatMap((spec) => spec.tests);
  const projects = [...new Set(tests.map((test) => test.projectName))];
  const held = describeTitle === undefined ? { specs } : { specs: [], suites: [{ title: describeTitle, file, line: 3, column: 1, specs }] };
  return {
    config: { rootDir, projects: projects.map((name) => ({ outputDir: `${rootDir}/test-results`, repeatEach: 1, retries: 0, metadata: {}, id: name, name, testDir: rootDir, testIgnore: [], testMatch: ['**/*.@(spec|test).?(c|m)[jt]s?(x)'], timeout: 30000 })) },
    suites: specs.length ? [{ title: file, file, column: 0, line: 0, ...held }] : [],
    errors,
    stats: { startTime: '2026-12-20T10:00:00.000Z', duration: 40, ...Object.fromEntries(['expected', 'skipped', 'unexpected', 'flaky'].map((status) => [status, tests.filter((test) => test.status === status).length])) },
  };
}

// Runs `args` through `main` in `dir` with a Playwright child that, given the report path PLAYWRIGHT_JSON_OUTPUT_FILE
// names, writes `report` there as Playwright does (an object as indented JSON, a string as it is) and then calls
// `plant(path)`, and returns `result`. Returns main's result, the calls and the newest receipt, or '' for none.
/** @param {string} dir @param {string[]} args @param {{ report?: object | string, plant?: (path: string) => void, result?: { status: number }, env?: NodeJS.ProcessEnv }} [options] */
function playwrightLogRun(dir, args, { report, plant, result = { status: 0 }, env = playwrightEnv() } = {}) {
  const fake = fakeSpawn({
    child: (file, childArgs, options) => {
      const destination = /** @type {{ env: NodeJS.ProcessEnv }} */ (options).env.PLAYWRIGHT_JSON_OUTPUT_FILE;
      if (destination) {
        if (report !== undefined) writeFileSync(destination, typeof report === 'string' ? report : JSON.stringify(report, undefined, 2));
        plant?.(destination);
      }
      return result;
    },
  });
  const r = runMain(dir, args, { spawnSync: fake.spawnSync, env, platform: 'linux' });
  const log = join(dir, '.claude', 'worklog', 'detached.md');
  const receipt = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '' : '';
  return { ...r, calls: fake.calls, receipt };
}

// A folder holding the spec files the Playwright cases name, and a `tests` folder.
function playwrightDir(t) {
  const dir = freshDir(t, 'run-log-playwright-');
  writeFileSync(join(dir, 'a.spec.ts'), '');
  writeFileSync(join(dir, 'b.spec.ts'), '');
  mkdirSync(join(dir, 'tests'));
  return dir;
}

// new behaviour: a Playwright run under --exact-test gets Playwright's own JSON reporter added to its reporter word,
// writing into run-log's run folder, and records its one named test with `exact`, its project and describe titles.
test("run-log --exact-test records a Playwright run's named test through its JSON report", (t) => {
  // PWDEBUG, defined, decides Playwright's debug mode before npm_config_pwdebug, and 0 turns it off.
  const passDir = playwrightDir(t);
  const passed = playwrightLogRun(passDir, ['--exact-test', PLAYWRIGHT_TITLE, 'playwright', '--', ...PLAYWRIGHT_COMMAND], {
    report: playwrightReport(passDir, [playwrightSpec(PLAYWRIGHT_TITLE)]),
    env: playwrightEnv({ PWDEBUG: '0', npm_config_pwdebug: '1' }),
  });
  assert.equal(passed.exitCode, 0, passed.stderr);
  assert.deepEqual(started(passed.calls), [['npx', ['playwright', 'test', 'a.spec.ts', '--reporter=list,json', '--grep', PLAYWRIGHT_TITLE]]]);
  const [passCall] = passed.calls.filter(({ file }) => file !== 'git');
  const passEnv = /** @type {{ env: NodeJS.ProcessEnv }} */ (passCall.options).env;
  const reportPath = join(/** @type {string} */ (passEnv.TMPDIR), 'run-log-tests.json');
  assert.deepEqual([passEnv.PLAYWRIGHT_JSON_OUTPUT_FILE, passEnv.PLAYWRIGHT_JSON_OUTPUT_NAME], [reportPath, reportPath], 'both report names give the run folder report');
  assert.deepEqual(receiptFields(passed.receipt).command, PLAYWRIGHT_COMMAND, 'the receipt records the command as written');
  assert.equal(`\`${testsField(passed.receipt).text}\``, encoded({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: ['a.spec.ts', PLAYWRIGHT_TITLE, PLAYWRIGHT_TITLE, 0, 'chromium', [], 'chromium'] }), passed.receipt);

  // `playwright test` with two reporters and a project named in another case; the test inside a describe, failing once.
  const failDir = playwrightDir(t);
  const failCommand = ['playwright', 'test', 'a.spec.ts', '--reporter=list,junit', '--grep', PLAYWRIGHT_TITLE, '--project=firefox'];
  const failed = playwrightLogRun(failDir, ['--exact-test', `math ${PLAYWRIGHT_TITLE}`, 'outcomes', '--', ...failCommand], {
    report: playwrightReport(failDir, [playwrightSpec(PLAYWRIGHT_TITLE, [playwrightTest({ project: 'Firefox', status: 'unexpected', attempts: ['failed'] })])], { describe: 'math' }),
    result: { status: 1 },
  });
  assert.equal(failed.exitCode, 1, failed.stderr);
  assert.deepEqual(started(failed.calls), [['playwright', ['test', 'a.spec.ts', '--reporter=list,junit,json', '--grep', PLAYWRIGHT_TITLE, '--project=firefox']]]);
  assert.equal(outcomeOf(failed.receipt), 'exit 1');
  assert.deepEqual(receiptFields(failed.receipt).command, failCommand, 'the receipt records the command as written');
  assert.equal(`\`${testsField(failed.receipt).text}\``, encoded({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 1, notPassed: [['a.spec.ts', PLAYWRIGHT_TITLE, 1, 'fail']], exact: ['a.spec.ts', PLAYWRIGHT_TITLE, `math ${PLAYWRIGHT_TITLE}`, 1, 'Firefox', ['math'], 'Firefox'] }), failed.receipt);

  // Without --exact-test the command runs as written, with no report named, and its outcomes stay unread.
  const plainDir = playwrightDir(t);
  const plain = playwrightLogRun(plainDir, ['playwright', '--', ...PLAYWRIGHT_COMMAND]);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.deepEqual(started(plain.calls), [['npx', PLAYWRIGHT_COMMAND.slice(1)]]);
  const [plainCall] = plain.calls.filter(({ file }) => file !== 'git');
  const plainEnv = /** @type {{ env: NodeJS.ProcessEnv }} */ (plainCall.options).env;
  assert.deepEqual(Object.keys(plainEnv).filter((key) => key.startsWith('PLAYWRIGHT_JSON_OUTPUT')), [], 'a plain run names no report');
  assert.equal(testsField(plain.receipt).text, 'unread', plain.receipt);
});

// new behaviour: a Playwright report that does not show exactly the one named test, run once in the named project from
// the named file, or that run-log cannot read as Playwright writes it, is unread.
test('run-log --exact-test records a Playwright selection it cannot trust as unread', (t) => {
  const SELECTION = 'run-log: exact test selection failed: ';
  const NOT_PLAYWRIGHT = 'run-log: test outcomes unread: the Playwright report could not be read';
  const named = (tests) => [playwrightSpec(PLAYWRIGHT_TITLE, tests)];
  /** @type {{ name: string, line: string, report?: (dir: string) => object | string, plant?: (path: string, dir: string) => void, result?: { status: number }, trailing?: string[], link?: boolean }[]} */
  const cases = [
    { name: 'no spec', line: SELECTION, report: (dir) => playwrightReport(dir, []) },
    { name: 'two specs', line: SELECTION, report: (dir) => playwrightReport(dir, [playwrightSpec(PLAYWRIGHT_TITLE), playwrightSpec('cancels the booking')]) },
    { name: 'the test run in two projects', line: SELECTION, report: (dir) => playwrightReport(dir, named([playwrightTest(), playwrightTest({ project: 'firefox' })])) },
    { name: 'the named test skipped', line: SELECTION, report: (dir) => playwrightReport(dir, named([playwrightTest({ expectedStatus: 'skipped', status: 'skipped', attempts: ['skipped'] })])) },
    { name: 'the spec from b.spec.ts', line: SELECTION, report: (dir) => playwrightReport(dir, [playwrightSpec(PLAYWRIGHT_TITLE, [playwrightTest()], 'b.spec.ts')], { file: 'b.spec.ts' }) },
    { name: 'the named test failed while the command exited 0', line: SELECTION, report: (dir) => playwrightReport(dir, named([playwrightTest({ status: 'unexpected', attempts: ['failed'] })])) },
    { name: 'the test run in webkit under --project=chromium', line: SELECTION, report: (dir) => playwrightReport(dir, named([playwrightTest({ project: 'webkit' })])), trailing: ['--project=chromium'] },
    { name: 'a report that is not JSON', line: 'run-log: test outcomes unread: the report is not JSON', report: () => 'Running 1 test using 1 worker\n' },
    { name: 'a corrupted row: flaky with one passed attempt', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest({ status: 'flaky', attempts: ['passed'] })])) },
    { name: 'one entry with two failed attempts', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest({ status: 'unexpected', attempts: ['failed', 'failed'] })])), result: { status: 1 } },
    // A report holding only the last attempt: Playwright writes one result per attempt, so a lone attempt is retry 0.
    { name: 'one entry whose only attempt is a retry', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([{ ...playwrightTest({ status: 'unexpected', attempts: ['failed'] }), results: [playwrightAttempt('failed', 1)] }])), result: { status: 1 } },
    { name: 'an expected-to-fail test', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest({ expectedStatus: 'failed', status: 'expected', attempts: ['failed'] })])) },
    { name: 'a run-level error', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest()]), { errors: [{ message: 'Error: worker process exited unexpectedly' }] }) },
    { name: 'a numeric describe title', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest()]), { describe: 7 }) },
    { name: 'a relative rootDir', line: NOT_PLAYWRIGHT, report: (dir) => playwrightReport(dir, named([playwrightTest()]), { rootDir: relative(process.cwd(), dir) }) },
    { name: 'the report replaced with a symbolic link to a passing report', line: 'run-log: test outcomes unread: the report is not a single-link regular file', link: true, plant: (path, dir) => {
      const outside = join(dir, 'outside.json');
      writeFileSync(outside, JSON.stringify(playwrightReport(dir, named([playwrightTest()])), undefined, 2));
      symlinkSync(outside, path, 'file');
    } },
  ];
  const linkRefusal = linkRefused(freshDir(t, 'run-log-playwright-probe-'), 'file');
  for (const { name, line, report, plant, result, trailing = [], link } of cases) {
    if (link && linkRefusal) {
      t.diagnostic(`skipped ${name}: ${linkRefusal}`);
      continue;
    }
    const dir = playwrightDir(t);
    const r = playwrightLogRun(dir, ['--exact-test', PLAYWRIGHT_TITLE, 'outcomes', '--', ...PLAYWRIGHT_COMMAND, ...trailing], {
      report: report?.(dir),
      plant: plant && ((path) => plant(path, dir)),
      result,
    });
    assert.equal(r.exitCode, 1, `${name}: ${r.stderr}`);
    assert.equal(outcomeOf(r.receipt), 'exit 1', `${name}: ${r.receipt}`);
    assert.equal(testsField(r.receipt).text, 'unread', `${name}: ${r.receipt}`);
    assert.ok(r.stderr.split('\n').some((stderrLine) => line === SELECTION ? stderrLine.startsWith(SELECTION) : stderrLine === line), `${name}: ${r.stderr}`);
  }
});

// new behaviour: a Playwright command outside the one supported form, or run while a variable that changes how
// Playwright reports or runs is set, is refused before it starts.
test('run-log --exact-test refuses a Playwright command outside its supported form', (t) => {
  // The refusal the runner-naming test above spells; each test states its own expected text.
  const shapeRefusal = 'run-log: --exact-test cannot count the tests of playwright: it reads a plain node --test command, npx vitest run or vitest run with the test file next and its reporter named with --reporter before any --, or exactly npx playwright test or playwright test, the test file, --reporter= naming only list, line, dot, junit, null, github or blob, --grep and a pattern not starting with -, and optionally --project=<name> last, or exactly npx supabase test db or supabase test db, the test file and --debug, or exactly cargo test or cargo +<toolchain> test, optionally --locked, optionally --manifest-path <path>, --package <name>, one of --lib, --bin <name> or --test <name>, then --, --exact, the test\'s path, which is also the title, and optionally --ignored last\n';
  const exact = ['--exact-test', PLAYWRIGHT_TITLE, 'playwright', '--'];
  const opening = ['npx', 'playwright', 'test', 'a.spec.ts'];
  /** @type {[string, string[], NodeJS.ProcessEnv, string][]} */
  const cases = [
    ['no --reporter=', [...exact, ...opening, '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['--reporter list', [...exact, ...opening, '--reporter', 'list', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['-g', [...exact, ...opening, '--reporter=list', '-g', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['one extra word --ui', [...exact, ...PLAYWRIGHT_COMMAND, '--ui'], {}, shapeRefusal],
    ['a standalone -- as the pattern', [...exact, ...opening, '--reporter=list', '--grep', '--'], {}, shapeRefusal],
    ['--reporter=list,json', [...exact, ...opening, '--reporter=list,json', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['--reporter=html', [...exact, ...opening, '--reporter=html', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['--reporter=list, dot', [...exact, ...opening, '--reporter=list, dot', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['--reporter=./my-reporter.js', [...exact, ...opening, '--reporter=./my-reporter.js', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['--project chromium', [...exact, ...PLAYWRIGHT_COMMAND, '--project', 'chromium'], {}, shapeRefusal],
    ['--project=chrom*', [...exact, ...PLAYWRIGHT_COMMAND, '--project=chrom*'], {}, shapeRefusal],
    ['a folder where the file should be', [...exact, 'npx', 'playwright', 'test', 'tests', '--reporter=list', '--grep', PLAYWRIGHT_TITLE], {}, shapeRefusal],
    ['two titles', ['--exact-test', PLAYWRIGHT_TITLE, '--exact-test', 'cancels the booking', 'playwright', '--', ...PLAYWRIGHT_COMMAND], {}, shapeRefusal],
    ...['PW_TEST_REPORTER', 'PWTEST_WATCH', 'PWPAUSE'].map((variable) => /** @type {[string, string[], NodeJS.ProcessEnv, string]} */ (
      [`${variable}=1`, [...exact, ...PLAYWRIGHT_COMMAND], { [variable]: '1' }, `run-log: --exact-test cannot record a Playwright run while ${variable} is set\n`])),
    ['npm_config_pwdebug=1 with PWDEBUG unset', [...exact, ...PLAYWRIGHT_COMMAND], { npm_config_pwdebug: '1' }, 'run-log: --exact-test cannot record a Playwright run while npm_config_pwdebug is set\n'],
  ];
  for (const [name, args, extra, refusal] of cases) {
    const dir = playwrightDir(t);
    const fake = fakeSpawn();
    const r = runMain(dir, args, { spawnSync: fake.spawnSync, env: playwrightEnv(extra), platform: 'linux' });
    assert.equal(r.exitCode, 2, `${name}: ${r.stderr}`);
    assert.equal(r.stderr, refusal, name);
    assert.deepEqual(started(fake.calls), [], `${name} must start no command`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${name} must write no receipt`);
  }
});

// new behaviour: run-log's own reporter, loaded by a Vitest-shaped process, reports only a single started run.
test('a Vitest-shaped subprocess records only a single run of the selected test', { skip: process.platform === 'win32' && 'the fake vitest on PATH is a shell script' }, (t) => {
  const dir = freshDir(t, 'run-log-vitest-');
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(dir, 'a.test.ts'), '');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  // A stand-in for Vitest's reporter calls: it loads the module its first --reporter= names, hands `onInit` a Vitest
  // whose config is `config` (none when `config` is null: onInit never runs), then `onTestRunEnd` one module of
  // Vitest-shaped test cases, and exits `exitCode`.
  const fakeVitest = (config, tests, exitCode) => {
    writeFileSync(join(bin, 'vitest.mjs'), [
      "import { pathToFileURL } from 'node:url';",
      "const reporterPath = process.argv.slice(2).find((arg) => arg.startsWith('--reporter=')).slice('--reporter='.length);",
      'const { default: Reporter } = await import(pathToFileURL(reporterPath).href);',
      'const reporter = new Reporter();',
      `const module = { type: 'module', moduleId: ${JSON.stringify(join(dir, 'a.test.ts'))}, errors: () => [], state: () => 'completed' };`,
      `const cases = ${JSON.stringify(tests)}.map(({ name, mode, state, suite }) => ({ type: 'test', name, fullName: suite ? suite + ' ' + name : name, module, parent: suite ? { type: 'suite', name: suite, parent: module } : module, options: { mode },`,
      "  result: () => ({ state, errors: state === 'failed' ? [{ name: 'AssertionError', message: 'expected 3 to be 4' }] : [] }) }));",
      'module.children = { allTests: function* () { yield* cases; }, array: () => cases, [Symbol.iterator]: function* () { yield* cases; } };',
      ...(config === null ? [] : [`await reporter.onInit({ config: ${JSON.stringify(config)} });`]),
      "await reporter.onTestRunEnd([module], [], 'passed');",
      `process.exit(${exitCode});`,
      '',
    ].join('\n'));
    writeFileSync(join(bin, 'vitest'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(bin, 'vitest.mjs'))} "$@"\n`, { mode: 0o755 });
  };
  /** @type {NodeJS.ProcessEnv} */
  const env = envWithPath(`${bin}${delimiter}${process.env.PATH}`);
  delete env.NODE_TEST_CONTEXT;
  const vitestRun = () => {
    const r = run(dir, ['--exact-test', VITEST_TITLE, 'vitest', '--', 'vitest', 'run', 'a.test.ts', '--reporter=default'], { env });
    const log = join(dir, '.claude', 'worklog', 'job_42.md');
    const receipt = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '' : '';
    return { ...r, receipt };
  };
  const named = { name: VITEST_TITLE, mode: 'run', state: 'passed' };

  // A decoy that never started (mode skip) is not a run; the named test sits inside a suite, so it is named by both.
  fakeVitest({ watch: false }, [{ ...named, suite: 'math' }, { name: 'subtracts', mode: 'skip', state: 'skipped' }], 0);
  const passed = vitestRun();
  assert.equal(passed.status, 0, `${passed.stdout}${passed.stderr}`);
  assert.equal(`\`${testsField(passed.receipt).text}\``, encoded({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 1, notPassed: [], exact: ['a.test.ts', VITEST_TITLE, `math ${VITEST_TITLE}`, 1] }), passed.receipt);

  // A second test that started and then skipped itself is a run, so the selection is not one test.
  fakeVitest({ watch: false }, [{ ...named, state: 'failed' }, { name: 'subtracts', mode: 'run', state: 'skipped' }], 1);
  const failed = vitestRun();
  assert.equal(failed.status, 1, `${failed.stdout}${failed.stderr}`);
  assert.equal(testsField(failed.receipt).text, 'unread', failed.receipt);
  assert.ok(failed.stderr.split('\n').some((line) => line.startsWith('run-log: exact test selection failed: ')), failed.stderr);

  // Report replay, watch mode and a reporter whose onInit never ran are not one run of the test.
  /** @type {[string, object | null][]} */
  const modes = [['report replay', { watch: false, mergeReports: '.vitest-reports' }], ['watch mode', { watch: true }], ['a reporter whose onInit never ran', null]];
  for (const [name, config] of modes) {
    fakeVitest(config, [named], 0);
    const r = vitestRun();
    assert.equal(r.status, 1, `${name}: ${r.stdout}${r.stderr}`);
    assert.equal(testsField(r.receipt).text, 'unread', `${name}: ${r.receipt}`);
  }
});

const PGTAP_TITLE = 'add_one adds one';
const PGTAP_WORDS = 'supabase test db'.split(' ');
const PGTAP_FILE = 'tests/receipt_test.sql';
const PGTAP_COMMAND = ['npx', ...PGTAP_WORDS, PGTAP_FILE, '--debug'];
// Captured from `supabase test db <file> --debug`, command line 3.7.0 with pg_prove 3.36: the standard output for a plan of
// three, the test file's path written {{P}}. PGTAP_PASSED exited 0; PGTAP_FAILED, assertion 2 failing, exited 1;
// PGTAP_TWO_FAILED (assertions 2 and 3), PGTAP_OTHER_FAILED (assertion 3 alone) and PGTAP_SQL_ERROR (an SQL error after
// assertion 1) exited 1; PGTAP_SKIPPED (assertion 3 skipped), PGTAP_TODO (assertion 2 todo), PGTAP_DUPLICATE (assertions
// 1 and 2 sharing a description) and PGTAP_CONTINUED (assertion 2's description continued on a comment line) exited 0.
const PGTAP_PASSED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'ok 2 - add_one adds one',
  'ok 3 - add_one reaches forty-two',
  'ok',
  'All tests successful.',
  'Files=1, Tests=3,  0 wallclock secs ( 0.00 usr +  0.00 sys =  0.00 CPU)',
  'Result: PASS',
  '',
].join('\n');
const PGTAP_FAILED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'not ok 2 - add_one adds one',
  '# Failed test 2: "add_one adds one"',
  '#         have: 3',
  '#         want: 2',
  'ok 3 - add_one reaches forty-two',
  '# Looks like you failed 1 test of 3',
  'Failed 1/3 subtests ',
  '',
  'Test Summary Report',
  '-------------------',
  '{{P}} (Wstat: 0 Tests: 3 Failed: 1)',
  '  Failed test:  2',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: FAIL',
  '',
].join('\n');
const PGTAP_TWO_FAILED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'not ok 2 - add_one adds one',
  '# Failed test 2: "add_one adds one"',
  '#         have: 2',
  '#         want: 3',
  'not ok 3 - add_one reaches forty-two',
  '# Failed test 3: "add_one reaches forty-two"',
  '#         have: 42',
  '#         want: 0',
  '# Looks like you failed 2 tests of 3',
  'Failed 2/3 subtests ',
  '',
  'Test Summary Report',
  '-------------------',
  '{{P}} (Wstat: 0 Tests: 3 Failed: 2)',
  '  Failed tests:  2-3',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: FAIL',
  '',
].join('\n');
const PGTAP_OTHER_FAILED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'ok 2 - add_one adds one',
  'not ok 3 - add_one reaches forty-two',
  '# Failed test 3: "add_one reaches forty-two"',
  '#         have: 42',
  '#         want: 0',
  '# Looks like you failed 1 test of 3',
  'Failed 1/3 subtests ',
  '',
  'Test Summary Report',
  '-------------------',
  '{{P}} (Wstat: 0 Tests: 3 Failed: 1)',
  '  Failed test:  3',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: FAIL',
  '',
].join('\n');
const PGTAP_SQL_ERROR = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'Dubious, test returned 3 (wstat 768, 0x300)',
  'Failed 2/3 subtests ',
  '',
  'Test Summary Report',
  '-------------------',
  '{{P}} (Wstat: 768 (exited 3) Tests: 1 Failed: 0)',
  '  Non-zero exit status: 3',
  '  Parse errors: Bad plan.  You planned 3 tests but ran 1.',
  'Files=1, Tests=1,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: FAIL',
  '',
].join('\n');
const PGTAP_SKIPPED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'ok 2 - add_one adds one',
  'ok 3 # SKIP not today',
  'ok',
  'All tests successful.',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: PASS',
  '',
].join('\n');
const PGTAP_TODO = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'ok 2 - add_one adds one # TODO later',
  'ok 3 - add_one reaches forty-two',
  'ok',
  'All tests successful.',
  '',
  'Test Summary Report',
  '-------------------',
  '{{P}} (Wstat: 0 Tests: 3 Failed: 0)',
  '  TODO passed:   2',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.01 sys =  0.02 CPU)',
  'Result: PASS',
  '',
].join('\n');
const PGTAP_DUPLICATE = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - add_one adds one',
  'ok 2 - add_one adds one',
  'ok 3 - add_one reaches forty-two',
  'ok',
  'All tests successful.',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: PASS',
  '',
].join('\n');
const PGTAP_CONTINUED = [
  '{{P}} .. ',
  '1..3',
  'ok 1 - the database answers',
  'ok 2 - add_one adds one',
  '# and then some',
  'ok 3 - add_one reaches forty-two',
  'ok',
  'All tests successful.',
  'Files=1, Tests=3,  0 wallclock secs ( 0.01 usr +  0.00 sys =  0.01 CPU)',
  'Result: PASS',
  '',
].join('\n');
// The outcomes run-log records for the named assertion, number 2 of 3, passing and failing.
const PGTAP_PASS = { pass: 3, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: [PGTAP_FILE, PGTAP_TITLE, PGTAP_TITLE, 0, 2, 3] };
const PGTAP_RED = { pass: 2, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [[PGTAP_FILE, PGTAP_TITLE, 0, 'fail']], exact: [PGTAP_FILE, PGTAP_TITLE, PGTAP_TITLE, 0, 2, 3] };

// A capture with the test file's resolved path in place of {{P}}, at the header and Wstat lines only.
/** @param {string} capture @param {string} path */
const pgTapOutput = (capture, path) => capture.split('\n').map((line) => /^\{\{P\}\} (?:\.\. |\(Wstat: )/.test(line) ? `${path}${line.slice('{{P}}'.length)}` : line).join('\n');

// The nonblank lines of `output` that `printed` shows, `ok` only as a whole line.
/** @param {string} printed @param {string} output */
const shownOutputLines = (printed, output) => output.split('\n').filter((line) => line.trim() &&
  printed.split('\n').some((shown) => shown === line || (line.length > 2 && shown.includes(line))));

// new behaviour: a pgTAP run under --exact-test is read from its captured standard output, never printed, and
// records its named assertion with `exact`, its number and the file's plan.
test("run-log --exact-test records a pgTAP run's named assertion from its standard output", (t) => {
  /** @param {string} capture @param {number} status */
  const pgTapRun = (capture, status) => {
    const dir = freshDir(t, 'run-log-pgtap-');
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, PGTAP_FILE), '');
    const output = pgTapOutput(capture, join(dir, PGTAP_FILE));
    const r = vitestLogRun(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND], { result: { status, stdout: Buffer.from(output) } });
    const log = join(dir, '.claude', 'worklog', 'detached.md');
    return { ...r, output, lines: existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : [] };
  };

  const passed = pgTapRun(PGTAP_PASSED, 0);
  assert.equal(passed.exitCode, 0, passed.stderr);
  assert.equal(receiptFields(passed.receipt).outcome, 'exit 0', passed.receipt);
  assert.equal(`\`${testsField(passed.receipt).text}\``, encoded(PGTAP_PASS), passed.receipt);
  assert.deepEqual(passed.check.tests, { pass: 3, skip: 0, todo: 0, cancelled: 0, fail: 0 });
  const [passCall] = passed.calls.filter(({ file }) => file !== 'git');
  const passOptions = /** @type {{ stdio?: unknown, maxBuffer?: unknown }} */ (passCall.options);
  assert.deepEqual({ stdio: passOptions.stdio, maxBuffer: passOptions.maxBuffer }, { stdio: ['inherit', 'pipe', 'ignore'], maxBuffer: 1048576 });
  assert.deepEqual(shownOutputLines(`${passed.stdout}${passed.stderr}`, passed.output), [], 'run-log prints no line of the output');

  const failed = pgTapRun(PGTAP_FAILED, 1);
  assert.equal(failed.exitCode, 1, failed.stderr);
  assert.equal(receiptFields(failed.receipt).outcome, 'exit 1', failed.receipt);
  assert.equal(`\`${testsField(failed.receipt).text}\``, encoded(PGTAP_RED), failed.receipt);
  assert.deepEqual(failed.check.tests, { pass: 2, skip: 0, todo: 0, cancelled: 0, fail: 1 });
  assert.equal(failed.lines.some((line) => REASONS.test(line)) || failed.stderr.includes('reasons line'), false, 'a pgTAP failure writes no reasons line');
  assert.deepEqual(shownOutputLines(`${failed.stdout}${failed.stderr}`, failed.output), [], 'run-log prints no line of the output');

  // The same command without --debug prints no passing assertion, so it is refused before it starts.
  const dir = freshDir(t, 'run-log-pgtap-');
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, PGTAP_FILE), '');
  const fake = fakeSpawn();
  const refused = runMain(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND.slice(0, -1)], { spawnSync: fake.spawnSync, platform: 'linux' });
  assert.equal(refused.exitCode, 2, refused.stderr);
  assert.equal(refused.stderr, `run-log: --exact-test cannot count the tests of ${PGTAP_WORDS[0]}: it reads a plain node --test command, npx vitest run or vitest run with the test file next and its reporter named with --reporter before any --, or exactly npx playwright test or playwright test, the test file, --reporter= naming only list, line, dot, junit, null, github or blob, --grep and a pattern not starting with -, and optionally --project=<name> last, or exactly npx supabase test db or supabase test db, the test file and --debug, or exactly cargo test or cargo +<toolchain> test, optionally --locked, optionally --manifest-path <path>, --package <name>, one of --lib, --bin <name> or --test <name>, then --, --exact, the test's path, which is also the title, and optionally --ignored last\n`);
  assert.deepEqual(started(fake.calls), [], 'the refused command must not start');
  assert.equal(existsSync(join(dir, '.claude')), false, 'the refused command must write no receipt');

  // new behaviour: a word after --debug, or a test file argument starting with -, is refused the same way.
  /** @type {[string, string[]][]} */
  const alsoRefused = [
    ['a word after --debug', [...PGTAP_COMMAND, 'extra']],
    ['a test file argument starting with -', ['npx', ...PGTAP_WORDS, '-x.sql', '--debug']],
  ];
  writeFileSync(join(dir, '-x.sql'), '');
  for (const [name, command] of alsoRefused) {
    const other = fakeSpawn();
    const again = runMain(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...command], { spawnSync: other.spawnSync, platform: 'linux' });
    assert.equal(again.exitCode, 2, `${name}: ${again.stderr}`);
    assert.equal(again.stderr, refused.stderr, name);
    assert.deepEqual(started(other.calls), [], `${name}: the refused command must not start`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${name}: the refused command must write no receipt`);
  }
});

// new behaviour: a pgTAP exact receipt in either shape run-log writes, the pass under exit 0 and the fail under exit 1,
// parses with its `exact`.
test('parseReceipt accepts a pgTAP exact receipt in the shapes run-log writes', () => {
  /** @param {string} outcome @param {object} tests */
  const line = (outcome, tests) => `- 2026-12-20T10:00:00.000Z | pgtap | \`${JSON.stringify(PGTAP_COMMAND)}\` | ${outcome} | completed=2026-12-20T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | temp=empty | tests=${encoded(tests)} | scope=root | head=${'a'.repeat(40)} tree=clean diff=none`;
  /** @type {[string, object][]} */
  const shapes = [['exit 0', PGTAP_PASS], ['exit 1', PGTAP_RED]];
  for (const [outcome, tests] of shapes) {
    const parsed = parseReceipt(line(outcome, tests));
    assert.notEqual(parsed, null, `parseReceipt refused the ${outcome} receipt`);
    assert.deepEqual(parsed?.tests, tests, outcome);
  }
});

// new behaviour: run-log reads a real child's standard output through its pipe and records the pgTAP pass.
test("a fake pgTAP command line on PATH records its output through run-log's capture", { skip: process.platform === 'win32' && 'the fake command line on PATH is a shell script' }, (t) => {
  const dir = freshDir(t, 'run-log-pgtap-');
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, PGTAP_FILE), '');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const output = pgTapOutput(PGTAP_PASSED, join(dir, PGTAP_FILE));
  writeFileSync(join(bin, 'pgtap.out'), output);
  writeFileSync(join(bin, PGTAP_WORDS[0]), `#!/bin/sh\nexec cat ${JSON.stringify(join(bin, 'pgtap.out'))}\n`, { mode: 0o755 });
  /** @type {NodeJS.ProcessEnv} */
  const env = envWithPath(`${bin}${delimiter}${process.env.PATH}`);
  delete env.NODE_TEST_CONTEXT;
  const r = run(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND.slice(1)], { env });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const receipt = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '';
  assert.equal(`\`${testsField(receipt).text}\``, encoded(PGTAP_PASS), receipt);
  assert.deepEqual(shownOutputLines(`${r.stdout}${r.stderr}`, output), [], 'run-log prints no line of the output');
});

// Runs a pgTAP child exiting `status` under `--exact-test <title>`, in a fresh folder holding the test file, its standard
// output `capture` with the file's path in place of {{P}}, or the bytes `capture` makes from that path. A1 keeps its own
// copy, which also returns the log's lines.
/** @param {import('node:test').TestContext} t @param {string | ((path: string) => Buffer)} capture @param {number} status */
function pgTapLogRun(t, capture, status, title = PGTAP_TITLE) {
  const dir = freshDir(t, 'run-log-pgtap-');
  mkdirSync(join(dir, 'tests'), { recursive: true });
  const path = join(dir, PGTAP_FILE);
  writeFileSync(path, '');
  const stdout = typeof capture === 'string' ? Buffer.from(pgTapOutput(capture, path)) : capture(path);
  return vitestLogRun(dir, ['--exact-test', title, 'pgtap', '--', ...PGTAP_COMMAND], { result: { status, stdout } });
}

const PGTAP_UNREAD = 'run-log: test outcomes unread: the pgTAP output could not be read (';

// `capture` with each line `from` maps to its replacement: a string, or several lines for an array.
/** @param {string} capture @param {Record<string, string | string[]>} edits */
const pgTapEdited = (capture, edits) => capture.split('\n').flatMap((line) => Object.hasOwn(edits, line) ? edits[line] : [line]).join('\n');

// new behaviour: a pgTAP run whose lines disagree with each other or with the exit status records its outcomes unread
// and fails, one case per agreement rule.
test('run-log --exact-test records a pgTAP run whose lines disagree as unread', async (t) => {
  /** @type {[string, string, number, string?, string?][]} */
  const cases = [
    ['(l) a description continued on a comment line', PGTAP_CONTINUED, 0],
    ['a duplicate assertion number', pgTapEdited(PGTAP_PASSED, { 'ok 3 - add_one reaches forty-two': 'ok 2 - add_one reaches forty-two' }), 0],
    ['out-of-order assertion numbers', pgTapEdited(PGTAP_PASSED, { 'ok 2 - add_one adds one': 'ok 3 - add_one adds one', 'ok 3 - add_one reaches forty-two': 'ok 2 - add_one reaches forty-two' }), 0],
    ['(d) a plan of four over three assertions', pgTapEdited(PGTAP_PASSED, { '1..3': '1..4' }), 0],
    ['Tests: 4 in the Wstat line', PGTAP_FAILED.replace('(Wstat: 0 Tests: 3 Failed: 1)', '(Wstat: 0 Tests: 4 Failed: 1)'), 1],
    ['Tests=4 in the Files line', PGTAP_PASSED.replace('Files=1, Tests=3, ', 'Files=1, Tests=4, '), 0],
    ['every assertion passing under Failed 1/3 subtests', pgTapEdited(PGTAP_FAILED, {
      'not ok 2 - add_one adds one': 'ok 2 - add_one adds one', '# Failed test 2: "add_one adds one"': [], '#         have: 3': [], '#         want: 2': [],
    }), 1],
    ['one assertion failing under ok and Result: PASS', pgTapEdited(PGTAP_PASSED, { 'ok 2 - add_one adds one': ['not ok 2 - add_one adds one', '# Failed test 2: "add_one adds one"'] }), 0],
    ['Failed 2/3 subtests over one failing assertion', pgTapEdited(PGTAP_FAILED, { 'Failed 1/3 subtests ': 'Failed 2/3 subtests ' }), 1],
    ['a Failed test ordinal other than the not ok number',pgTapEdited(PGTAP_FAILED, { '  Failed test:  2': '  Failed test:  3' }), 1],
    ['Result: FAIL under status 0', PGTAP_FAILED, 0],
    ['Result: PASS under status 1', PGTAP_PASSED, 1],
    ['a valid FAIL under status 2', PGTAP_FAILED, 2],
    ['a plan of four over three assertions with every count of four', pgTapEdited(PGTAP_PASSED, { '1..3': '1..4' }).replace('Files=1, Tests=3, ', 'Files=1, Tests=4, '), 0],
    ['a failing assertion whose continuation names another number', pgTapEdited(PGTAP_FAILED, { '# Failed test 2: "add_one adds one"': '# Failed test 3: "add_one adds one"' }), 1],
    ['a failing assertion whose continuation names another title', pgTapEdited(PGTAP_FAILED, { '# Failed test 2: "add_one adds one"': '# Failed test 2: "add_one adds two"' }), 1],
    ['Result: PASS under a failing run with its summary', pgTapEdited(PGTAP_FAILED, { 'Result: FAIL': 'Result: PASS' }), 1],
    // new behaviour: a description continued by a line spelling its own failure header, before the real two-line header.
    ['a failing assertion with more than one Failed test header', pgTapEdited(PGTAP_FAILED, {
      '# Failed test 2: "add_one adds one"': ['# Failed test 2: "add_one adds one"', '# Failed test 2: "add_one adds one', '# Failed test 2: "add_one adds one""'],
    }), 1],
    ["another file's header", PGTAP_PASSED.replace('{{P}} .. ', '/elsewhere/tests/receipt_test.sql .. '), 0],
    ['a 9000-byte title over the 8192-byte field bound', PGTAP_PASSED.replace('ok 2 - add_one adds one', `ok 2 - ${'a'.repeat(9000)}`), 0, 'a'.repeat(9000), 'run-log: exact test selection failed: the recorded outcomes are over 8192 bytes'],
  ];
  for (const [name, capture, status, title = PGTAP_TITLE, cause = PGTAP_UNREAD] of cases) {
    await t.test(name, (t) => {
      const r = pgTapLogRun(t, capture, status, title);
      assert.equal(testsField(r.receipt).text, 'unread', r.receipt);
      assert.equal(r.exitCode, status || 1, r.stderr);
      assert.ok(r.stderr.includes(cause), r.stderr);
    });
  }
});

// new behaviour: a pgTAP run in which the title names no assertion or several, or another assertion failed, fails its
// selection and records its outcomes unread.
test('run-log --exact-test fails a pgTAP selection that is not the named assertion alone', async (t) => {
  /** @type {[string, string, number, string][]} */
  const cases = [
    ['a title no assertion has', PGTAP_PASSED, 0, 'add_one subtracts one'],
    ['a title that is a strict prefix of a description', PGTAP_PASSED, 0, 'add_one adds'],
    ['(k) two assertions with the title', PGTAP_DUPLICATE, 0, PGTAP_TITLE],
    ['(m) another assertion failing alone', PGTAP_OTHER_FAILED, 1, PGTAP_TITLE],
  ];
  for (const [name, capture, status, title] of cases) {
    await t.test(name, (t) => {
      const r = pgTapLogRun(t, capture, status, title);
      assert.equal(testsField(r.receipt).text, 'unread', r.receipt);
      assert.equal(r.exitCode, 1, r.stderr);
      assert.ok(r.stderr.includes('run-log: exact test selection failed: '), r.stderr);
    });
  }
});

// new behaviour: pgTAP output past 1048576 bytes is not retained: the plain run is ended at the bound, and the bounded
// run drains the rest while its command runs to its own exit.
test('run-log --exact-test stops retaining pgTAP output at the byte bound', async (t) => {
  await t.test('a plain run ended at the bound', (t) => {
    const dir = freshDir(t, 'run-log-pgtap-');
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, PGTAP_FILE), '');
    const fake = fakeSpawn({ child: () => ({ status: null, signal: 'SIGTERM', error: Object.assign(new Error('spawnSync npx ENOBUFS'), { code: 'ENOBUFS' }), stdout: Buffer.alloc(1048576, 'x') }) });
    const r = runMain(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND], { spawnSync: fake.spawnSync, platform: 'linux' });
    const [receipt] = logLines(dir, 'detached.md');
    // new behaviour: the receipt keeps the standard killed outcome, which parseReceipt reads, and stderr names the bound.
    assert.equal(receiptFields(receipt).outcome, 'killed by SIGTERM', receipt);
    assert.ok(r.stderr.includes("run-log: the command's output passed the 1048576-byte bound, so run-log ended it"), r.stderr);
    assert.notEqual(parseReceiptAnyScope(receipt), null, receipt);
    assert.equal(r.exitCode, 1, r.stderr);
    assert.equal(testsField(receipt).text, 'unread', receipt);
  });

  // new behaviour: Node's spawnSync returns status 0 and no signal with ENOBUFS when the command writes just past
  // maxBuffer and exits before the kill (observed at 1048577 and 1100000 bytes); the receipt still reads as the bound.
  await t.test('a plain run the bound ended with no signal', (t) => {
    const dir = freshDir(t, 'run-log-pgtap-');
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, PGTAP_FILE), '');
    const fake = fakeSpawn({ child: () => ({ status: 0, signal: null, error: Object.assign(new Error('spawnSync npx ENOBUFS'), { code: 'ENOBUFS' }), stdout: Buffer.alloc(1048576, 'x') }) });
    const r = runMain(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND], { spawnSync: fake.spawnSync, platform: 'linux' });
    const [receipt] = logLines(dir, 'detached.md');
    assert.equal(receiptFields(receipt).outcome, 'exit 1', receipt);
    assert.notEqual(parseReceiptAnyScope(receipt), null, receipt);
    assert.equal(r.exitCode, 1, r.stderr);
    assert.equal(testsField(receipt).text, 'unread', receipt);
    assert.ok(r.stderr.includes("run-log: the command's output passed the 1048576-byte bound, so run-log ended it"), r.stderr);
  });

  await t.test('a bounded run drained past the bound', { skip: process.platform === 'win32' && 'the fake command line on PATH is a shell script' }, (t) => {
    const dir = freshDir(t, 'run-log-pgtap-');
    spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
    writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, PGTAP_FILE), '');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    // The passing capture, a comment line making it one byte over the bound.
    const passed = pgTapOutput(PGTAP_PASSED, join(dir, PGTAP_FILE));
    const output = passed.replace('\n1..3\n', `\n1..3\n# ${'x'.repeat(1048577 - Buffer.byteLength(passed) - 3)}\n`);
    assert.equal(Buffer.byteLength(output), 1048577);
    writeFileSync(join(bin, 'pgtap.out'), output);
    const marker = join(dir, 'drained.marker');
    // new behaviour: the command's error output is discarded on the bounded path too.
    const held = 'PGTAP_STDERR_MARKER';
    writeFileSync(join(bin, PGTAP_WORDS[0]), `#!/bin/sh\necho ${held} >&2\ncat ${JSON.stringify(join(bin, 'pgtap.out'))}\ntouch ${JSON.stringify(marker)}\n`, { mode: 0o755 });
    /** @type {NodeJS.ProcessEnv} */
    const env = envWithPath(`${bin}${delimiter}${process.env.PATH}`);
    delete env.NODE_TEST_CONTEXT;
    const r = run(dir, ['--timeout', '30', '--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND.slice(1)], { env });
    assert.deepEqual(shownOutputLines(`${r.stdout}${r.stderr}`, output), [], 'run-log prints no line of the output');
    assert.ok(r.stderr.includes('run-log: test outcomes unread: the pgTAP output is over 1048576 bytes'), r.stderr);
    const log = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8');
    for (const [where, text] of [['stdout', r.stdout], ['stderr', r.stderr], ['the log', log]]) {
      assert.equal(text.includes(held), false, `the command's error output reached ${where}`);
    }
    const receipt = log.trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '';
    assert.equal(testsField(receipt).text, 'unread', receipt);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(receiptFields(receipt).outcome, 'exit 1', receipt);
    assert.ok(existsSync(marker), 'the command is drained to its own end, not killed at the bound');
  });
});

// new behaviour: a valid pgTAP pass whose run folder fails strict cleanup records the failure run-log returns, with its
// outcomes unread, in a receipt parseReceipt reads.
test('run-log --exact-test records a pgTAP pass as unread when its run folder fails cleanup', (t) => {
  const dir = freshDir(t, 'run-log-pgtap-');
  mkdirSync(join(dir, 'tests'), { recursive: true });
  const path = join(dir, PGTAP_FILE);
  writeFileSync(path, '');
  const leaves = (file, args, options) => {
    writeFileSync(join(options.env.TMPDIR, 'left.txt'), 'x');
    return { status: 0, stdout: Buffer.from(pgTapOutput(PGTAP_PASSED, path)) };
  };
  const r = runMain(dir, ['--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND], {
    spawnSync: fakeSpawn({ child: leaves }).spawnSync,
    env: withoutHostNpm({ ...TEST_ENV, RUN_LOG_TEMP: 'strict' }),
    platform: 'linux',
  });
  const [receipt] = logLines(dir, 'detached.md');
  assert.match(r.stderr, /; left: left\.txt/);
  assert.equal(r.exitCode, 1, r.stderr);
  assert.equal(receiptFields(receipt).outcome, 'exit 1', receipt);
  assert.equal(testsField(receipt).text, 'unread', receipt);
  assert.notEqual(parseReceiptAnyScope(receipt), null, receipt);
});

// new behaviour: a pgTAP command that has exited while a process it started still holds its standard output open past
// the limit times out, and run-log signals no process by the exited command's ID. The observer is a preload in run-log's
// own process that records every process.kill call, which endTree and the run-folder cleanup both make.
test('run-log --timeout signals no process by the ID of a pgTAP command that already exited', { skip: NO_POSIX_SIGNALS }, (t) => {
  const dir = freshDir(t, 'run-log-pgtap-');
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, PGTAP_FILE), '');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const childPid = join(dir, 'child.pid');
  // The command records its own ID, starts a holder of its standard output that exits by itself after 3 seconds, and exits at once.
  writeFileSync(join(bin, PGTAP_WORDS[0]), `#!/bin/sh\necho $$ > ${JSON.stringify(childPid)}\nsleep 3 &\nexit 0\n`, { mode: 0o755 });
  const kills = join(dir, 'kills.txt');
  const preload = join(dir, 'record-kills.mjs');
  writeFileSync(preload, [
    "import { appendFileSync } from 'node:fs';",
    'const kill = process.kill.bind(process);',
    `process.kill = (pid, signal) => { appendFileSync(${JSON.stringify(kills)}, \`\${pid} \${signal}\\n\`); return kill(pid, signal); };`,
    '',
  ].join('\n'));
  /** @type {NodeJS.ProcessEnv} */
  const env = envWithPath(`${bin}${delimiter}${process.env.PATH}`);
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, SCRIPT, '--timeout', '1', '--exact-test', PGTAP_TITLE, 'pgtap', '--', ...PGTAP_COMMAND.slice(1)], { cwd: dir, encoding: 'utf8', env });
  const [receipt] = logLines(dir);
  assert.equal(r.status, 124, r.stderr);
  assert.equal(receiptFields(receipt).outcome, 'timed out after 1s', receipt);
  const exited = readFileSync(childPid, 'utf8').trim();
  const signalled = existsSync(kills) ? readFileSync(kills, 'utf8').split('\n').filter((line) => line.split(' ')[0] === exited) : [];
  assert.deepEqual(signalled, [], `run-log signalled the exited command ${exited}`);
});

// new behaviour: parseReceipt accepts a pgTAP `exact` only in the two shapes run-log writes, bound to the exit code and
// the command's file.
test('parseReceipt refuses a pgTAP exact receipt outside the shapes run-log writes', async (t) => {
  // A2's line with the command as a parameter.
  /** @param {string} outcome @param {object} tests */
  const line = (outcome, tests, command = PGTAP_COMMAND) => `- 2026-12-20T10:00:00.000Z | pgtap | \`${JSON.stringify(command)}\` | ${outcome} | completed=2026-12-20T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | temp=empty | tests=${encoded(tests)} | scope=root | head=${'a'.repeat(40)} tree=clean diff=none`;
  /** @param {(number | string)[]} exact */
  const passWith = (exact) => ({ ...PGTAP_PASS, exact });
  /** @type {[string, string][]} */
  const cases = [
    ['the fail shape under exit 0', line('exit 0', PGTAP_RED)],
    ['the fail shape under exit 2', line('exit 2', PGTAP_RED)],
    ['the pass shape under exit 1', line('exit 1', PGTAP_PASS)],
    ['a pass count other than the plan', line('exit 0', { ...PGTAP_PASS, pass: 2 })],
    ['an assertion number over the plan', line('exit 0', passWith([PGTAP_FILE, PGTAP_TITLE, PGTAP_TITLE, 0, 4, 3]))],
    ['an assertion number of 0', line('exit 0', passWith([PGTAP_FILE, PGTAP_TITLE, PGTAP_TITLE, 0, 0, 3]))],
    ['a name other than the fullName', line('exit 0', passWith([PGTAP_FILE, PGTAP_TITLE, 'add_one reaches forty-two', 0, 2, 3]))],
    ['a nesting other than 0', line('exit 0', passWith([PGTAP_FILE, PGTAP_TITLE, PGTAP_TITLE, 1, 2, 3]))],
    ['another file', line('exit 0', passWith(['tests/other_test.sql', PGTAP_TITLE, PGTAP_TITLE, 0, 2, 3]))],
    ['an extra failing row', line('exit 1', { ...PGTAP_RED, pass: 1, fail: 2, notPassed: [...PGTAP_RED.notPassed, [PGTAP_FILE, 'add_one reaches forty-two', 0, 'fail']] })],
    ['a pgTAP exact under a command other than supabase test db', line('exit 0', PGTAP_PASS, ['npx', 'vitest', 'run', PGTAP_FILE, '--reporter=default'])],
    // new behaviour: a title run-log cannot write, because its output reader reads no `#` in a description and
    // --exact-test refuses control characters and line separators.
    ...[['a title holding #', 'counts # jobs'], ['a title holding a tab', 'counts\tjobs'], ['a title holding U+2028', 'counts\u2028jobs']]
      .map(([name, title]) => /** @type {[string, string]} */ ([name, line('exit 0', passWith([PGTAP_FILE, title, title, 0, 2, 3]))])),
  ];
  for (const [name, receipt] of cases) {
    await t.test(name, () => assert.equal(parseReceipt(receipt), null, receipt));
  }
});

// new behaviour: pgTAP output that is not one complete pg_prove run of the file, in its strict line form, records its
// outcomes unread and fails.
test('run-log --exact-test records an incomplete or malformed pgTAP run as unread', async (t) => {
  /** @type {[string, string | ((path: string) => Buffer), number][]} */
  const cases = [
    ['an unknown line', pgTapEdited(PGTAP_PASSED, { 'ok 1 - the database answers': ['ok 1 - the database answers', 'the database answers'] }), 0],
    ['(f) a skipped assertion', PGTAP_SKIPPED, 0],
    ['(g) a todo assertion', PGTAP_TODO, 0],
    ['# in a description', pgTapEdited(PGTAP_PASSED, { 'ok 1 - the database answers': 'ok 1 - the database #1 answers' }), 0],
    ['output ending before Result:', pgTapEdited(PGTAP_PASSED, { 'Result: PASS': [] }), 0],
    ['(e) an SQL error after assertion 1', PGTAP_SQL_ERROR, 1],
    ['a bail out', pgTapEdited(PGTAP_PASSED, { 'ok 1 - the database answers': ['ok 1 - the database answers', 'Bail out! the database went away'] }), 0],
    ['(h) empty output under status 1', () => Buffer.alloc(0), 1],
    ['(c) two failing assertions', PGTAP_TWO_FAILED, 1],
    ['two headers', pgTapEdited(PGTAP_PASSED, { '{{P}} .. ': ['{{P}} .. ', '{{P}} .. '] }), 0],
    ['an indented subtest line', pgTapEdited(PGTAP_PASSED, { '1..3': ['1..3', '    ok 1 - an inner assertion'] }), 0],
    ['a byte that is not UTF-8 in a comment line', (path) => {
      const [before, after] = pgTapOutput(PGTAP_PASSED, path).split('\nok\n');
      return Buffer.concat([Buffer.from(`${before}\n# `), Buffer.from([0xff]), Buffer.from(`\nok\n${after}`)]);
    }, 0],
  ];
  for (const [name, capture, status] of cases) {
    await t.test(name, (t) => {
      const r = pgTapLogRun(t, capture, status);
      assert.equal(testsField(r.receipt).text, 'unread', r.receipt);
      assert.equal(r.exitCode, 1, r.stderr);
      assert.ok(r.stderr.includes(PGTAP_UNREAD), r.stderr);
    });
  }
});

const TIMEOUT_RANGE ='run-log: --timeout needs a whole number of seconds from 1 to 999999';
const TIMEOUT_AFTER_LABEL = 'run-log: --timeout goes before the label as `--timeout <seconds>`';

// new behaviour
test('run-log --timeout refuses a limit it cannot use', (t) => {
  const command = [process.execPath, '-e', 'process.exit(0)'];
  /** @type {[string, string[], string][]} */
  const refused = [
    ['a missing limit', ['--timeout'], TIMEOUT_RANGE],
    ['a limit of 0', ['--timeout', '0', 'limit', '--', ...command], TIMEOUT_RANGE],
    ['a fractional limit', ['--timeout', '1.5', 'limit', '--', ...command], TIMEOUT_RANGE],
    ['a limit that is not a number', ['--timeout', 'abc', 'limit', '--', ...command], TIMEOUT_RANGE],
    ['a limit of 1000000', ['--timeout', '1000000', 'limit', '--', ...command], TIMEOUT_RANGE],
    ['a limit given twice', ['--timeout', '5', '--timeout', '6', 'limit', '--', ...command], 'run-log: --timeout is given twice'],
    ['the flag joined to its value', ['--timeout=5', 'limit', '--', ...command], TIMEOUT_AFTER_LABEL],
    ['the flag after the label starts', ['limit', '--timeout', '5', '--', ...command], TIMEOUT_AFTER_LABEL],
    ['a valid limit given to main', ['--timeout', '60', 'limit', '--', ...command], 'run-log: --timeout works only from the command line'],
  ];
  for (const [name, args, diagnostic] of refused) {
    const dir = freshDir(t, 'run-log-timeout-');
    const fake = fakeSpawn();
    const r = runMain(dir, args, { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `${name}: ${r.stderr}`);
    assert.ok(r.stderr.split('\n').includes(diagnostic), `${name}: ${r.stderr}`);
    assert.deepEqual(fake.calls, [], `${name} must start no process`);
    assert.equal(existsSync(join(dir, '.claude')), false, `${name} must write no receipt`);
  }

  const dir = freshDir(t, 'run-log-timeout-');
  const written = join(dir, 'written.txt');
  const real = run(dir, ['--timeout', '1000000', 'limit', '--', process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1], "x")', written]);
  assert.equal(real.status, 2, real.stderr);
  assert.ok(real.stderr.split('\n').includes(TIMEOUT_RANGE), real.stderr);
  assert.equal(existsSync(written), false, 'the refused command must not run');
  assert.equal(existsSync(join(dir, '.claude')), false, 'a refused run must write no receipt');
});

// new behaviour
test('run-log --timeout leaves a command that finishes in time unchanged', (t) => {
  const dir = freshDir(t, 'run-log-timeout-');
  const limited = run(dir, ['--timeout', '60', 'in time', '--', process.execPath, '-e', 'process.exit(3)']);
  assert.equal(limited.status, 3, limited.stderr);
  const receipt = detachedReceipt(dir);
  assert.equal(receipt.outcome, 'exit 3');
  assert.equal(receipt.label, 'in time', 'the flag is an option, not a label word');

  const exactRun = exactFixture(t);
  const titles = [EXACT_TITLE, 'suite A inner'];
  const plain = exactRun(titles, ['a.test.mjs']);
  assert.equal(plain.status, 0, `${plain.stdout}${plain.stderr}`);
  // The flag before the titles, and between them.
  /** @type {[string, string[], string[]][]} */
  const placements = [
    ['before the titles', ['--timeout', '60'], titles],
    ['between the titles', ['--exact-test', EXACT_TITLE, '--timeout', '60'], titles.slice(1)],
  ];
  for (const [name, leading, named] of placements) {
    const r = exactRun(named, ['a.test.mjs'], leading);
    assert.equal(r.status, plain.status, `${name}: ${r.stdout}${r.stderr}`);
    assert.equal(r.exit, plain.exit, `${name}: ${r.receipt}`);
    assert.deepEqual(receiptFields(r.receipt).command, receiptFields(plain.receipt).command, name);
    assert.deepEqual(testsField(r.receipt).value, testsField(plain.receipt).value, name);
  }
});

test('strict cleanup counts a replaced outcome report with a different full file ID', (t) => {
  withDir((dir) => {
    // Distinct Windows file IDs can round to the same Number. Keep the filesystem operations real.
    const originalId = 0x22000000001234n;
    const replacementId = originalId + 1n;
    assert.equal(Number(originalId), Number(replacementId));
    const withFileId = (stats, id) => Object.assign(stats, { ino: typeof stats.ino === 'bigint' ? id : Number(id) });
    let reportPath;
    let folder;
    let reportFd;
    let swapped = false;

    const statReport = (original, path, ...rest) => {
      const stats = Reflect.apply(original, fs, [path, ...rest]);
      return reportPath && at(path, reportPath) ? withFileId(stats, swapped ? replacementId : originalId) : stats;
    };
    const openReport = (original, path, ...rest) => {
      const fd = Reflect.apply(original, fs, [path, ...rest]);
      if (reportPath && at(path, reportPath)) reportFd = fd;
      return fd;
    };
    const statOpenedReport = (original, fd, ...rest) => {
      const stats = Reflect.apply(original, fs, [fd, ...rest]);
      return !swapped && fd === reportFd ? withFileId(stats, originalId) : stats;
    };
    const replaceReport = (original, path, ...rest) => {
      if (!swapped && folder && at(path, folder)) {
        const replacement = join(folder, 'replacement.json');
        writeReport(replacement, { ...PASSING_REPORT, pass: 7 });
        renameSync(replacement, reportPath);
        swapped = true;
      }
      return Reflect.apply(original, fs, [path, ...rest]);
    };
    const replaced = withFsMock(t, 'lstatSync', statReport, () =>
      withFsMock(t, 'openSync', openReport, () =>
        withFsMock(t, 'fstatSync', statOpenedReport, () =>
          withFsMock(t, 'readdirSync', replaceReport, () => outcomesRun(dir, INSTRUMENTED, {
            result: { status: 0 },
            env: { ...withoutHostNpm(TEST_ENV), RUN_LOG_TEMP: 'strict' },
            plant: (report, runFolder) => {
              writeReport(report, PASSING_REPORT);
              reportPath = resolve(report);
              folder = resolve(runFolder);
            },
          })))));
    assert.ok(swapped, 'the outcome report must be replaced during cleanup');
    assert.deepEqual(testsField(replaced.receipt).value, PASSING_REPORT, 'run-log must read the original report');
    assert.equal(replaced.exitCode, 1, replaced.stderr);
    assert.match(replaced.stderr, /; left: run-log-tests\.json/);
    assert.equal(outcomeOf(replaced.receipt), 'exit 1');
  });
});

test('a run whose outcomes cannot be read records them as unread and keeps its exit result', (t) => {
  withDir((dir) => {
    let count = 0;
    const caseDir = () => {
      const made = join(dir, `case-${count++}`);
      mkdirSync(made);
      return made;
    };
    const plantValid = (report) => writeReport(report, PASSING_REPORT);

    for (const [command, extra] of /** @type {[string[], NodeJS.ProcessEnv?][]} */ ([
      [['npm', 'run', 'lint']],
      [['node', '--test', '--test-reporter=tap', 'x.test.mjs']],
      [['node', '--test', 'x.test.mjs'], { NODE_OPTIONS: '--test-reporter=tap' }],
      [['node', '-e', 'process.exit(1)']],
      [['deno', '--test', 'x.test.mjs']],
      [['node', '--test', '--test_reporter=tap', 'x.test.mjs']],
      [['node', '--test', 'x.test.mjs'], { NODE_OPTIONS: '--test_reporter=tap' }],
      [['node', '--test', '--test-isolation=none', 'x.test.mjs']],
      [['node', '--test', '--experimental-test-isolation=none', 'x.test.mjs']],
      [['node', '--test', '--test-isolation', 'none', 'x.test.mjs']],
      [['node', '--test', 'x.test.mjs'], { NODE_OPTIONS: '"--test-reporter=tap"' }],
      [['node', '--test', 'x.test.mjs'], { NODE_OPTIONS: '"--test-isolation=none"' }],
      // An empty quoted pair adds no token, so the option and its value stay adjacent.
      [['node', '--test', 'x.test.mjs'], { NODE_OPTIONS: '--test-isolation "" none' }],
    ])) {
      const name = `${command.join(' ')}${extra ? ` with NODE_OPTIONS ${extra.NODE_OPTIONS}` : ''}`;
      const r = outcomesRun(caseDir(), command, { plant: plantValid, ...(extra && { env: { ...withoutHostNpm(TEST_ENV), ...extra } }) });
      assert.deepEqual(started(r.calls), [[command[0], command.slice(1)]], `${name} must be spawned exactly as written`);
      assertKept(r, { status: 1 }, name);
      assert.equal(testsField(r.receipt).text, 'unread', name);
      assert.equal(r.stderr, '', name);
    }

    const alternateDir = caseDir();
    // Not normalised: only the basename rule recognises this spelling of a path to Node.
    const alternate = `${alternateDir}/bin/./${process.platform === 'win32' ? 'node.exe' : 'node'}`;
    assert.notEqual(alternate, process.execPath);
    // The title filter merely names the isolation option: it is an ordinary argument, so the command is instrumented.
    const filtered = [process.execPath, '--test', '--test-name-pattern=--test-isolation=none', 'x.test.mjs'];
    // A quoted option value holding the isolation option's spelling is one NODE_OPTIONS token, not that option.
    const quotedPattern = { NODE_OPTIONS: '--test-name-pattern="a --test-isolation=none b"' };
    // Only a literal space ends a NODE_OPTIONS token: tabs stay inside one, so this is a single pattern value.
    const tabbedPattern = { NODE_OPTIONS: '--test-name-pattern=alpha\t"--test-isolation=none"\tbeta' };
    for (const [command, where, extra] of /** @type {[string[], string, NodeJS.ProcessEnv?][]} */ ([[INSTRUMENTED, caseDir()], [[alternate, '--test', 'x.test.mjs'], alternateDir], [filtered, caseDir()], [INSTRUMENTED, caseDir(), quotedPattern], [INSTRUMENTED, caseDir(), tabbedPattern]])) {
      const r = outcomesRun(where, command, { plant: plantValid, ...(extra && { env: { ...withoutHostNpm(TEST_ENV), ...extra } }) });
      const [call] = r.calls.filter(({ file }) => file !== 'git');
      const folder = /** @type {{ env: NodeJS.ProcessEnv }} */ (call.options).env.TMPDIR ?? '';
      assert.deepEqual([call.file, call.args], [command[0], [
        '--test-reporter=spec',
        '--test-reporter-destination=stdout',
        `--test-reporter=${pathToFileURL(SCRIPT).href}?report=${encodeURIComponent(join(folder, 'run-log-tests.json'))}`,
        '--test-reporter-destination=stdout',
        ...command.slice(1),
      ]], `${command[0]} must be instrumented`);
      assertKept(r, { status: 1 }, command[0]);
      assert.deepEqual(testsField(r.receipt).value, PASSING_REPORT, command[0]);
      assert.equal(r.stderr, '', command[0]);
    }

    assert.ok(Buffer.byteLength(`\`${JSON.stringify(fourColumns(THIRTY_ROWS))}\``) <= 8192, 'the thirty rows as backticked JSON must fit 8192 bytes');
    assert.ok(Buffer.byteLength(encoded(fourColumns(THIRTY_ROWS))) > 8192, 'the thirty rows must encode past 8192 bytes');
    // Each read-time replacement deliberately collides in Number statistics, independently of cleanup.
    const originalId = 0x22000000001234n;
    const replacementId = originalId + 1n;
    assert.equal(Number(originalId), Number(replacementId));
    const withFileId = (stats, id) => Object.assign(stats, { ino: typeof stats.ino === 'bigint' ? id : Number(id) });
    /** @type {{ name: string, cause: string, link?: string, setup?: (d: string) => void, plant?: (report: string, folder: string, d: string) => void, result?: { status: number | null, signal?: string }, mock?: 'report' | 'folder' | 'replaced-folder', counts?: object, check?: (d: string, r: { stderr: string, lines: string[] }) => void }[]} */
    const unread = [
      { name: 'no report', cause: 'the report could not be read (ENOENT)' },
      { name: 'a killed run', cause: 'the command ended without an exit code', plant: plantValid, result: { status: null, signal: 'SIGKILL' } },
      { name: 'a report that is not JSON', cause: 'the report is not JSON', plant: (report) => writeFileSync(report, 'not json\n') },
      { name: 'a broken report', cause: 'the reporter could not summarise the run', plant: (report) => writeFileSync(report, '{"broken":true}\n') },
      { name: 'a report of null', cause: 'the outcomes are not an object', plant: (report) => writeReport(report, null) },
      { name: 'a report whose skip count disagrees with its rows', cause: 'an outcome count disagrees with its rows', plant: (report) => writeReport(report, { ...PASSING_REPORT, notPassed: [['x.test.mjs', 'skipped', 0, 'skip', '', '']] }) },
      { name: 'a symbolic link at the report path', cause: 'the report is not a single-link regular file', link: 'file', setup: (d) => writeReport(join(d, 'outside.json'), PASSING_REPORT),
        plant: (report, _folder, d) => symlinkSync(join(d, 'outside.json'), report, 'file') },
      { name: 'a report with a second hard link', cause: 'the report is not a single-link regular file', link: 'hard', plant: (report, _folder, d) => {
        plantValid(report);
        linkSync(report, join(d, 'second-link.json'));
      } },
      { name: 'a run folder whose inode now holds a non-directory', cause: 'the run folder was replaced', mock: 'folder' },
      { name: 'a run folder replaced by a different real directory', cause: 'the run folder was replaced', mock: 'replaced-folder', plant: (report, folder) => {
        renameSync(folder, `${folder}.moved`);
        t.after(() => rmSync(`${folder}.moved`, { recursive: true, force: true }));
        mkdirSync(folder);
        plantValid(report);
      } },
      { name: 'a run folder replaced by a directory link', cause: 'the run folder was replaced', link: 'junction', setup: (d) => {
        mkdirSync(join(d, 'outside'));
        writeReport(join(d, 'outside', 'run-log-tests.json'), PASSING_REPORT);
      }, plant: (_report, folder, d) => {
        renameSync(folder, `${folder}.moved`);
        t.after(() => rmSync(`${folder}.moved`, { recursive: true, force: true }));
        symlinkSync(join(d, 'outside'), folder, 'junction');
      }, check: (d) => assert.equal(readFileSync(join(d, 'outside', 'run-log-tests.json'), 'utf8'), `${JSON.stringify(PASSING_REPORT)}\n`, 'the sentinel report must survive') },
      { name: 'a report swapped just before it is opened', cause: 'the report changed as it was opened', mock: 'report' },
      { name: 'a report past the size limit', cause: 'the report is over 1048576 bytes', plant: (report) => {
        writeFileSync(report, '');
        truncateSync(report, 1048577);
      }, check: (_d, r) => assert.match(r.stderr, /1048576 bytes/) },
      { name: 'thirty failing rows whose field passes 8192 bytes', cause: 'the recorded outcomes are over 8192 bytes', plant: (report) => writeReport(report, THIRTY_ROWS),
        counts: { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 30 },
        check: (_d, r) => assert.equal(r.lines.some((line) => REASONS.test(line)), false, 'an unread field has no reasons line') },
    ];
    const refused = { file: linkRefused(dir, 'file'), hard: linkRefused(dir, 'hard'), junction: linkRefused(dir, 'junction') };
    for (const { name, cause, link, setup, plant = () => {}, result = { status: 1 }, mock, counts, check } of unread) {
      if (link && refused[link]) {
        t.diagnostic(`skipped ${name}: ${refused[link]}`);
        continue;
      }
      const d = caseDir();
      setup?.(d);
      let target;
      let swapped = false;
      let runCase;
      if (mock === 'report') {
        let reportFd;
        const statNamedReport = (original, path, ...rest) => {
          const stats = Reflect.apply(original, fs, [path, ...rest]);
          return !swapped && target && at(path, target) ? withFileId(stats, originalId) : stats;
        };
        const openReport = (original, path, ...rest) => {
          if (swapped || !target || !at(path, target)) return Reflect.apply(original, fs, [path, ...rest]);
          const replacement = join(dirname(target), 'other.json');
          writeReport(replacement, { ...PASSING_REPORT, pass: 7 });
          renameSync(replacement, target);
          swapped = true;
          reportFd = Reflect.apply(original, fs, [path, ...rest]);
          return reportFd;
        };
        const statOpenedReport = (original, fd, ...rest) => {
          const stats = Reflect.apply(original, fs, [fd, ...rest]);
          return fd === reportFd ? withFileId(stats, replacementId) : stats;
        };
        runCase = () => withFsMock(t, 'lstatSync', statNamedReport, () =>
          withFsMock(t, 'openSync', openReport, () =>
            withFsMock(t, 'fstatSync', statOpenedReport, () => outcomesRun(d, INSTRUMENTED, { plant: (report) => {
              plantValid(report);
              target = resolve(report);
            } }))));
      } else if (mock === 'replaced-folder') {
        const parent = resolve(tmpdir());
        const prefix = runFolderPrefix(realpathSync.native(d));
        runCase = () => withFsMock(t, 'lstatSync', (original, path, ...rest) => {
          const stats = Reflect.apply(original, fs, [path, ...rest]);
          if (!target && typeof path === 'string' && dirname(resolve(path)) === parent && basename(path).startsWith(prefix)) {
            target = resolve(path);
          }
          return target && at(path, target) ? withFileId(stats, swapped ? replacementId : originalId) : stats;
        }, () => outcomesRun(d, INSTRUMENTED, { plant: (report, folder) => {
          assert.equal(target, resolve(folder), 'the mock must reach the initial stat of the run folder');
          plant(report, folder, d);
          swapped = true;
        } }));
      } else if (mock === 'folder') {
        runCase = () => withFsMock(t, 'lstatSync', (original, path, ...rest) => {
          const stats = Reflect.apply(original, fs, [path, ...rest]);
          if (swapped || !target || !at(path, target)) return stats;
          swapped = true;
          return Object.assign(stats, { isDirectory: () => false });
        }, () => outcomesRun(d, INSTRUMENTED, { plant: (report, folder) => {
          plantValid(report);
          target = resolve(folder);
        } }));
      } else {
        runCase = () => outcomesRun(d, INSTRUMENTED, { plant: (report, folder) => plant(report, folder, d), result });
      }
      let r;
      assert.doesNotThrow(() => {
        r = runCase();
      }, `${name}: run-log returns`);
      if (mock === 'report') assert.ok(swapped, "the mock must reach run-log's open of the report");
      if (mock === 'folder') assert.ok(swapped, "the mock must reach run-log's lookup of the run folder");
      if (mock === 'replaced-folder') assert.ok(swapped, 'the run folder must be replaced');
      assertKept(r, result, name);
      assert.equal(testsField(r.receipt).text, 'unread', name);
      assert.equal(r.stderr, `run-log: test outcomes unread: ${cause}\n`, name);
      assert.deepEqual(r.check.tests, counts, `${name}: the check summary keeps the counts the field could not carry, and only those`);
      check?.(d, r);
    }
  });
});

test('a failure message reaches only the local reasons line', (t) => {
  withDir((dir) => {
    const token = 'lin_api_SYNTHETIC0000';
    const message = `token ${token} {{STOP_CONDITION}}`;
    const title = 'Re-prove your own test {{STOP_CONDITION}} \ud800';
    let count = 0;
    const checkout = () => {
      const root = join(dir, `repo-${count}`);
      const outside = join(dir, `outside-${count++}`);
      const worklog = join(root, '.claude', 'worklog');
      mkdirSync(worklog, { recursive: true });
      mkdirSync(outside);
      return { root, outside, worklog, moved: join(root, '.claude', 'worklog-moved'), log: join(worklog, 'detached.md') };
    };
    const failing = (root) => ({ ...PASSING_REPORT, pass: 0, fail: 1, notPassed: [[join(root, 'x.test.mjs'), title, 0, 'fail', token, message]] });
    // Git answers that the log is ignored, as it is in a checkout; a case replaces `git` or `env`.
    /** @type {SpawnStub} */
    const ignored = (file, args) => (args[0] === 'check-ignore' ? { status: 0, stdout: `${args.at(-1)}\n` } : notFound());
    /** @param {string} root @param {{ git?: SpawnStub, env?: NodeJS.ProcessEnv }} [options] */
    const failingRun = (root, { git = ignored, env } = {}) => outcomesRun(root, INSTRUMENTED, { git, ...(env && { env }), plant: (report) => writeReport(report, failing(root)) });

    const plain = checkout();
    const r = failingRun(plain.root);
    const field = testsField(r.receipt);
    assert.deepEqual(field.value.notPassed, [['x.test.mjs', title, 0, 'fail']], 'JSON.parse(decodeURIComponent(field)) gives the title back');
    for (const [where, text] of [['the receipt', r.receipt], ['output.log', r.stdout], ['output.error', r.stderr]]) {
      assert.equal(text.includes(token), false, `${where} must not hold the failure message`);
      assert.equal(text.includes('{{'), false, `${where} must not hold a template slot`);
    }
    assert.equal(r.stdout, `${r.receipt}\n`, 'output.log prints the receipt only');
    assert.equal(r.lines.length, 2, 'the receipt and its reasons line');
    const reasons = REASONS.exec(r.lines[1] ?? '');
    assert.ok(reasons, `the receipt must be followed by its reasons line: ${r.lines[1]}`);
    assert.deepEqual(JSON.parse(reasons[1]), [[token, message]]);

    // The reasons line is one append that must write every byte, and only where Git says the log is ignored and untracked.
    const GATE = 'run-log: reasons line not written (the log is not a Git-ignored file)\n';
    let prefix;
    let reached = 0;
    const shortThen = (after) => (original, fd, data, ...rest) => {
      if (prefix === undefined && String(data).includes('reasons:')) {
        reached++;
        const offset = typeof rest[0] === 'number' ? rest[0] : 0;
        if (typeof data === 'string') {
          prefix = data.slice(0, 10);
          Reflect.apply(original, fs, [fd, prefix]);
        } else {
          prefix = data.subarray(offset, offset + 10).toString();
          Reflect.apply(original, fs, [fd, data, offset, 10]);
        }
        return 10;
      }
      return prefix === undefined ? Reflect.apply(original, fs, [fd, data, ...rest]) : after(original, fd, data, ...rest);
    };
    const observe = (c, result) => ({ stderr: result.stderr, stdout: result.stdout, log: readFileSync(c.log, 'utf8') });
    const shortCheckout = checkout();
    const shortWrite = observe(shortCheckout, withFsMock(t, 'writeSync', shortThen((original, fd, data, ...rest) => Reflect.apply(original, fs, [fd, data, ...rest])), () => failingRun(shortCheckout.root)));
    prefix = undefined;
    const errorCheckout = checkout();
    const prefixThenError = observe(errorCheckout, withFsMock(t, 'writeSync', shortThen(() => { throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }); }), () => failingRun(errorCheckout.root)));
    const errorPrefix = prefix;
    // A close of the log's own descriptor that fails with EIO once, after the descriptor really closes.
    const closeFailsOnce = (c, fn) => {
      let logFd;
      let failed = 0;
      const result = withFsMock(t, 'openSync', (original, path, ...rest) => {
        const fd = Reflect.apply(original, fs, [path, ...rest]);
        if (at(path, c.log)) logFd = fd;
        return fd;
      }, () => withFsMock(t, 'closeSync', (original, fd, ...rest) => {
        Reflect.apply(original, fs, [fd, ...rest]);
        if (failed || fd !== logFd) return;
        failed++;
        throw Object.assign(new Error('input/output error'), { code: 'EIO' });
      }, fn));
      assert.equal(failed, 1, "the mock must reach run-log's close of the log's descriptor");
      return result;
    };
    prefix = undefined;
    const closeCheckout = checkout();
    const prefixCloseRun = closeFailsOnce(closeCheckout, () => withFsMock(t, 'writeSync', shortThen(() => { throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }); }), () => failingRun(closeCheckout.root)));
    const prefixThenClose = observe(closeCheckout, prefixCloseRun);
    const closePrefix = prefix;
    const wholeCheckout = checkout();
    const wholeCloseRun = closeFailsOnce(wholeCheckout, () => failingRun(wholeCheckout.root));
    const wholeThenClose = observe(wholeCheckout, wholeCloseRun);
    const noGitCheckout = checkout();
    const noGit = observe(noGitCheckout, failingRun(noGitCheckout.root, { git: notFound }));
    const trackedCheckout = checkout();
    spawnSync('git', ['init', '-q'], { cwd: trackedCheckout.root });
    writeFileSync(join(trackedCheckout.root, '.gitignore'), '.claude/worklog/\n');
    writeFileSync(trackedCheckout.log, '');
    const forced = spawnSync('git', ['add', '-f', '.claude/worklog/detached.md'], { cwd: trackedCheckout.root, encoding: 'utf8' });
    assert.equal(forced.status, 0, forced.stderr);
    const indexKeys = [];
    const tracked = observe(trackedCheckout, failingRun(trackedCheckout.root, {
      git: (file, args, options) => {
        if (args[0] !== 'check-ignore') return notFound();
        indexKeys.push(...Object.keys(/** @type {{ env?: NodeJS.ProcessEnv }} */ (options).env ?? {}).filter((key) => key.toUpperCase() === 'GIT_INDEX_FILE'));
        return spawnSync('git', args, { ...options, cwd: trackedCheckout.root });
      },
      env: { ...withoutHostNpm(TEST_ENV), GIT_INDEX_FILE: join(trackedCheckout.root, 'alternate-index'), git_Index_File: join(trackedCheckout.root, 'alternate-index') },
    }));
    assert.deepEqual(indexKeys, [], 'no spelling of the Git index variable may reach the ignore check');
    // Windows names environment variables case-insensitively, so any spelling of the Git index variable reaches Git.
    const spelledCheckout = checkout();
    const spelled = process.platform === 'win32' ? [(() => {
      spawnSync('git', ['init', '-q'], { cwd: spelledCheckout.root });
      writeFileSync(join(spelledCheckout.root, '.gitignore'), '.claude/worklog/\n');
      writeFileSync(spelledCheckout.log, '');
      const added = spawnSync('git', ['add', '-f', '.claude/worklog/detached.md'], { cwd: spelledCheckout.root, encoding: 'utf8' });
      assert.equal(added.status, 0, added.stderr);
      return observe(spelledCheckout, failingRun(spelledCheckout.root, {
        git: (file, args, options) => (args[0] === 'check-ignore' ? spawnSync('git', args, { ...options, cwd: spelledCheckout.root }) : notFound()),
        env: { ...withoutHostNpm(TEST_ENV), git_Index_File: join(spelledCheckout.root, 'alternate-index') },
      }));
    })()] : [];
    assert.equal(reached, 3, "the mock must reach run-log's append of the reasons line");
    const receiptOf = (observed) => observed.log.split('\n')[0];
    const alone = (observed) => ({ stderr: GATE, stdout: `${receiptOf(observed)}\n`, log: `${receiptOf(observed)}\n` });
    assert.deepEqual([shortWrite, prefixThenError, prefixThenClose, wholeThenClose, noGit, tracked, ...spelled], [
      { stderr: '', stdout: `${receiptOf(shortWrite)}\n`, log: `${receiptOf(shortWrite)}\n${r.lines[1]}\n` },
      { stderr: 'run-log: could not write receipt (ENOSPC)\n', stdout: '', log: errorPrefix },
      { stderr: 'run-log: could not write receipt (ENOSPC)\n', stdout: '', log: closePrefix },
      { stderr: 'run-log: could not write receipt (EIO)\n', stdout: '', log: `${receiptOf(wholeThenClose)}\n${r.lines[1]}\n` },
      alone(noGit),
      alone(tracked),
      ...spelled.map((observed) => alone(observed)),
    ], 'a short write is finished, a failure after a partial write is not papered over, a close failure hides neither a partial write nor a failed write, and the reasons line needs Git to confirm an ignored, untracked log');
    // The check summary counts a receipt as written once its whole line reached the log, whatever the later close did.
    const wholeReceipt = receiptOf(wholeThenClose);
    assert.equal(wholeCloseRun.check.receipt, Number(/ \| exit (\d+) \| completed=/.exec(wholeReceipt)?.[1]), 'a whole receipt whose close failed counts as written');
    assert.equal(wholeCloseRun.check.evidence, createHash('sha256').update(wholeReceipt).digest('hex').slice(0, 16), 'the evidence is the whole receipt line');
    assert.equal(prefixCloseRun.check.receipt, 'not-written', 'a partial receipt is not written');
    assert.equal(Object.hasOwn(prefixCloseRun.check, 'evidence'), false, 'a partial receipt has no evidence');

    const swapToLink = (c) => {
      renameSync(c.worklog, c.moved);
      symlinkSync(c.outside, c.worklog, 'junction');
    };
    const refused = { file: linkRefused(dir, 'file'), hard: linkRefused(dir, 'hard'), junction: linkRefused(dir, 'junction') };
    const unsafe = [
      { name: 'a worklog folder swapped for a link at its first lookup', link: 'junction', stderr: (c) => `${c.worklog} is not a real directory`, run: (c) => {
        let swapped = false;
        const exclusive = [];
        const result = withFsMock(t, 'lstatSync', (original, path, ...rest) => {
          if (!swapped && at(path, c.worklog)) {
            swapped = true;
            swapToLink(c);
          }
          return Reflect.apply(original, fs, [path, ...rest]);
        }, () => withFsMock(t, 'openSync', (original, path, flags, ...rest) => {
          if (at(path, c.log) && typeof flags === 'number' && (flags & fs.constants.O_EXCL) !== 0) exclusive.push(flags);
          return Reflect.apply(original, fs, [path, flags, ...rest]);
        }, () => failingRun(c.root)));
        assert.ok(swapped, "the mock must reach run-log's lookup of the worklog folder");
        assert.deepEqual(exclusive, [], `${c.log} must not be opened for exclusive creation through the swapped folder`);
        return result;
      } },
      { name: 'a worklog folder swapped for a link as the absent log opens', link: 'junction', stderr: (c) => `${c.worklog} is not a real directory`, run: (c) => {
        let swapped = false;
        const result = withFsMock(t, 'openSync', (original, path, ...rest) => {
          if (!swapped && at(path, c.log)) {
            swapped = true;
            swapToLink(c);
          }
          return Reflect.apply(original, fs, [path, ...rest]);
        }, () => failingRun(c.root));
        assert.ok(swapped, "the mock must reach run-log's open of the log");
        return result;
      } },
      { name: 'a worklog folder replaced by a new real folder as the absent log opens', stderr: (c) => `${c.worklog} was replaced`, run: (c) => {
        let swapped = false;
        const result = withFsMock(t, 'openSync', (original, path, ...rest) => {
          if (!swapped && at(path, c.log)) {
            swapped = true;
            renameSync(c.worklog, c.moved);
            mkdirSync(c.worklog);
          }
          return Reflect.apply(original, fs, [path, ...rest]);
        }, () => failingRun(c.root));
        assert.ok(swapped, "the mock must reach run-log's open of the log");
        return result;
      } },
      // Windows refuses to move a folder that holds an open file, so there the move cannot happen.
      { name: 'a .claude folder moved away behind a link to it after the log opens', link: 'junction', windows: false, stderr: (c) => `${join(c.root, '.claude')} is not a real directory`, run: (c) => {
        let swapped = false;
        const result = withFsMock(t, 'openSync', (original, path, ...rest) => {
          const fd = Reflect.apply(original, fs, [path, ...rest]);
          if (!swapped && at(path, c.log)) {
            swapped = true;
            renameSync(join(c.root, '.claude'), join(c.outside, 'claude'));
            symlinkSync(join(c.outside, 'claude'), join(c.root, '.claude'), 'junction');
          }
          return fd;
        }, () => failingRun(c.root));
        assert.ok(swapped, "the mock must reach run-log's open of the log");
        return result;
      } },
      { name: 'a log created as the absent log opens', stderr: () => 'EEXIST', run: (c) => {
        let swapped = false;
        const result = withFsMock(t, 'openSync', (original, path, ...rest) => {
          if (!swapped && at(path, c.log)) {
            swapped = true;
            writeFileSync(c.log, '');
          }
          return Reflect.apply(original, fs, [path, ...rest]);
        }, () => failingRun(c.root));
        assert.ok(swapped, "the mock must reach run-log's open of the log");
        return result;
      } },
      { name: 'a log hard-linked to an outside file', link: 'hard', stderr: (c) => `${c.log} is not a single-link regular file`, run: (c) => {
        writeFileSync(join(c.outside, 'target.md'), '');
        linkSync(join(c.outside, 'target.md'), c.log);
        return failingRun(c.root);
      } },
      { name: 'a log that is a symbolic link to an outside file', link: 'file', stderr: (c) => `${c.log} is not a single-link regular file`, run: (c) => {
        writeFileSync(join(c.outside, 'target.md'), '');
        symlinkSync(join(c.outside, 'target.md'), c.log, 'file');
        return failingRun(c.root);
      } },
    ];
    for (const { name, link, windows = true, stderr, run: runCase } of unsafe) {
      if (link && refused[link]) {
        t.diagnostic(`skipped ${name}: ${refused[link]}`);
        continue;
      }
      if (!windows && process.platform === 'win32') {
        t.diagnostic(`skipped ${name}: Windows refuses to move a folder that holds an open file`);
        continue;
      }
      const c = checkout();
      const kept = runCase(c);
      assert.equal(testsField(kept.receipt).value.fail, 1, `${name}: the receipt keeps its field`);
      assert.deepEqual(kept.lines, [kept.receipt], `${name}: the log must hold the receipt alone`);
      assert.equal(existsSync(join(c.moved, 'detached.md')), false, `${name}: the original worklog folder must gain no log`);
      assert.equal(kept.stderr, `run-log: reasons line not written (${stderr(c)})\n`, name);
      assert.equal(kept.stdout, `${kept.receipt}\n`, name);
    }
    assert.match(field.text, /^[A-Za-z0-9\-_.!~*'()":,[\]%]*$/, 'the field holds no whitespace and no backslash');
  });
});

// A Home under `dir` whose fetched main ignores .claude/ and lists the coordinated clone at projects/enrolled, which
// ignores nothing, and card 5's job worktree of the clone at the Home's worktrees/enrolled/job-5; `index` names its folders.
function homeJobFixture(dir, index) {
  const home = join(dir, `home-${index}`);
  const outside = join(dir, `outside-${index}`);
  git(dir, 'init', '-q', '-b', 'main', home);
  writeFileSync(join(home, '.gitignore'), '.claude/\n');
  git(home, 'add', '.gitignore');
  git(home, 'commit', '-q', '-m', 'home');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const clone = join(home, 'projects', 'enrolled');
  git(dir, 'init', '-q', '-b', 'main', clone);
  writeFileSync(join(clone, 'tracked.txt'), 'committed\n');
  git(clone, 'add', 'tracked.txt');
  git(clone, 'commit', '-q', '-m', 'clone');
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  const worktree = join(home, 'worktrees', 'enrolled', 'job-5');
  mkdirSync(dirname(worktree), { recursive: true });
  git(clone, 'worktree', 'add', '-q', '-b', 'job/5', worktree);
  mkdirSync(outside);
  const log = join(home, '.claude', 'worklog', 'enrolled', 'job_5.md');
  return { home, worktree, outside, log };
}

// new behaviour: a Home job's worklog is the Home's, outside the product worktree, so its receipt and failure reasons are
// written only into the verified Home folder, the reasons only where the Home's Git ignores the log.
test("ANTI-REGRESSION: a Home job's receipt and failure reasons reach only an ignored log in the verified Home worklog", (t) => {
  withDir((dir) => {
    const token = 'lin_api_SYNTHETIC0000';
    const message = `token ${token} {{STOP_CONDITION}}`;
    const title = 'Re-prove your own test {{STOP_CONDITION}} \ud800';
    let count = 0;
    const homeJob = () => homeJobFixture(dir, count++);
    const failing = (root) => ({ ...PASSING_REPORT, pass: 0, fail: 1, notPassed: [[join(root, 'x.test.mjs'), title, 0, 'fail', token, message]] });
    // Real Git answers every call; a case may answer the ignore probe itself.
    /** @param {{ worktree: string }} job @param {{ ignore?: SpawnStub, result?: { status: number } }} [options] */
    const homeRun = (job, { ignore, result = { status: 1 } } = {}) => {
      const fake = fakeSpawn({
        git: (file, args, options) => (ignore && args[0] === 'check-ignore' ? ignore(file, args, options) : spawnSync(file, args, options)),
        child: (file, args, options) => {
          const report = reportDestination(args, options);
          if (report) writeReport(report, failing(job.worktree));
          return result;
        },
      });
      return runMain(job.worktree, ['outcomes', '--', ...INSTRUMENTED], { spawnSync: fake.spawnSync });
    };
    const logLines = (log) => (existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : []);
    const status = (worktree) => spawnSync('git', ['status', '--porcelain'], { cwd: worktree, encoding: 'utf8' }).stdout;

    // Eligible: the Home worklog folder does not exist yet, and the Home's Git ignores the log.
    const eligible = homeJob();
    const r = homeRun(eligible);
    assert.equal(r.exitCode, 1, 'the command fails as the child did');
    for (const [where, text] of [['output.log', r.stdout], ['output.error', r.stderr]]) {
      assert.equal(text.includes(token), false, `${where} must not hold the failure message`);
      assert.equal(text.includes('{{'), false, `${where} must not hold a template slot`);
    }
    const lines = logLines(eligible.log);
    assert.equal(lines.length, 2, `the Home worklog holds the receipt and its reasons line: ${r.stderr}`);
    const [receipt, reasonsLine] = lines;
    assert.equal(receipt.includes(token) || receipt.includes('{{'), false, 'the receipt holds neither the failure message nor a template slot');
    assert.ok(receipt.endsWith(` head=${head(eligible.worktree)} tree=clean diff=none`), `the subject is the product's commit and clean tree: ${receipt}`);
    assert.deepEqual(testsField(receipt).value.notPassed, [['x.test.mjs', title, 0, 'fail']]);
    assert.deepEqual(JSON.parse(REASONS.exec(reasonsLine)?.[1] ?? 'null'), [[token, message]]);
    assert.equal(r.stdout, `${receipt}\n`, 'output.log prints the receipt only');
    assert.equal(status(eligible.worktree), '', 'the product worktree stays clean');
    assert.equal(existsSync(join(eligible.worktree, '.claude')), false, 'nothing is written in the product worktree');

    // Unignored: the folder is real but the ignore probe answers no, so the receipt is written alone.
    const unignored = homeJob();
    mkdirSync(dirname(unignored.log), { recursive: true });
    const u = homeRun(unignored, { ignore: () => ({ status: 1, stdout: '' }) });
    const unignoredLines = logLines(unignored.log);
    assert.equal(unignoredLines.length, 1, `the Home worklog holds the receipt alone: ${u.stderr}`);
    assert.equal(u.stderr, 'run-log: reasons line not written (the log is not a Git-ignored file)\n');
    assert.equal(u.stdout, `${unignoredLines[0]}\n`);
    assert.equal(existsSync(join(unignored.worktree, '.claude')), false, 'nothing is written in the product worktree');

    // Redirected ancestor: the Home's .claude/worklog is a link to an outside folder holding a real enrolled folder, and
    // the ignore probe answers yes; the write is refused and nothing reaches the outside folder.
    const refused = linkRefused(dir, 'junction');
    if (refused) {
      t.skip(`the redirected ancestor: ${refused}`);
      return;
    }
    const redirected = homeJob();
    mkdirSync(join(redirected.outside, 'enrolled'));
    mkdirSync(join(redirected.home, '.claude'));
    symlinkSync(redirected.outside, join(redirected.home, '.claude', 'worklog'), 'junction');
    const d = homeRun(redirected, { ignore: (file, args) => ({ status: 0, stdout: `${args.at(-1)}\n` }), result: { status: 0 } });
    assert.notEqual(d.exitCode, 0, 'a refused write fails the run');
    assert.ok(d.stderr.includes(join(realpathSync.native(redirected.home), '.claude', 'worklog')), `the refusal names the redirected folder: ${d.stderr}`);
    assert.equal(d.stdout, '', 'no receipt is printed');
    assert.deepEqual(readdirSync(join(redirected.outside, 'enrolled')), [], 'no receipt is written outside the Home');
    assert.equal(existsSync(join(redirected.worktree, '.claude')), false, 'nothing is written in the product worktree');
  });
});

// new behaviour: card #250's review repair. A worktree at a Home job's position whose entry records no repositoryId fails
// the Home's launch check, so run-log refuses it rather than falling back to a log in the product worktree. Oracle: the
// security review's failure scenario and the approved rule that a failed Home check holds and never falls back.
test("ANTI-REGRESSION: run-log refuses a worktree at a Home job's position that the Home no longer admits and writes no receipt in it", () => {
  withDir((dir) => {
    const job = homeJobFixture(dir, 0);
    const list = join(job.home, '.agents', 'home-projects.json');
    const [entry] = JSON.parse(readFileSync(list, 'utf8')).projects;
    delete entry.repositoryId;
    writeFileSync(list, JSON.stringify({ projects: [entry] }));
    const fake = fakeSpawn({
      git: spawnSync,
      child: (file, args, options) => {
        const report = reportDestination(args, options);
        if (report) writeReport(report, PASSING_REPORT);
        return { status: 0 };
      },
    });
    const r = runMain(job.worktree, ['outcomes', '--', ...INSTRUMENTED], { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `the run is refused: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /records no repositoryId/, 'the refusal names the failed Home check');
    assert.equal(r.stdout, '', 'no receipt is printed');
    assert.equal(existsSync(join(job.worktree, '.claude', 'worklog')), false, 'no receipt is written in the product worktree');
  });
});

// new behaviour: card #250's review repair R10. A Home job's entry that keeps its repositoryId but is no longer marked
// coordinated is a refused Home entry, not an ordinary uncoordinated project, so run-log refuses the worktree rather than
// falling back to a log in the product worktree. Oracle: the Home job reference's rule that a refused entry refuses.
test("ANTI-REGRESSION: run-log refuses a Home job whose entry keeps its repositoryId but is no longer coordinated and writes no receipt", () => {
  withDir((dir) => {
    const job = homeJobFixture(dir, 0);
    const list = join(job.home, '.agents', 'home-projects.json');
    const [entry] = JSON.parse(readFileSync(list, 'utf8')).projects;
    writeFileSync(list, JSON.stringify({ projects: [{ ...entry, coordinated: false }] }));
    const fake = fakeSpawn({
      git: spawnSync,
      child: (file, args, options) => {
        const report = reportDestination(args, options);
        if (report) writeReport(report, PASSING_REPORT);
        return { status: 0 };
      },
    });
    const r = runMain(job.worktree, ['outcomes', '--', ...INSTRUMENTED], { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 2, `the run is refused: ${r.stdout}${r.stderr}`);
    assert.ok(r.stderr.includes(join('.agents', 'home-projects.json')), `the refusal names the Home's project list: ${r.stderr}`);
    assert.equal(r.stdout, '', 'no receipt is printed');
    assert.equal(existsSync(join(job.worktree, '.claude', 'worklog')), false, 'no receipt is written in the product worktree');
    assert.equal(existsSync(job.log), false, 'no receipt is written in the Home worklog');
  });
});

// new behaviour: card #250's review repair R5. A Home that lists its project uncoordinated launches no Home job, so a
// worktree Home startup placed at <home>/worktrees/<name>/job-<N> is an ordinary checkout and keeps the ordinary log.
// Oracle: run-log's ordinary worklog path, as the existing run-log tests assert, and Home startup's worktree layout.
test('run-log writes an ordinary Home job\'s receipt in its own worktree when the Home lists its project uncoordinated', async () => {
  const { reusableLocalChecks } = await import(pathToFileURL(SCRIPT).href);
  withDir((dir) => {
    const job = homeJobFixture(dir, 0);
    const list = join(job.home, '.agents', 'home-projects.json');
    const [{ repositoryId: _recorded, coordinated: _coordinated, ...entry }] = JSON.parse(readFileSync(list, 'utf8')).projects;
    writeFileSync(list, JSON.stringify({ projects: [entry] }));
    const fake = fakeSpawn({
      git: spawnSync,
      child: (file, args, options) => {
        const report = reportDestination(args, options);
        if (report) writeReport(report, PASSING_REPORT);
        return { status: 0 };
      },
    });
    const r = runMain(job.worktree, ['outcomes', '--', ...INSTRUMENTED], { spawnSync: fake.spawnSync });
    assert.equal(r.exitCode, 0, `the run keeps the command's own status: ${r.stdout}${r.stderr}`);
    const log = join(job.worktree, '.claude', 'worklog', 'job_5.md');
    const lines = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : [];
    assert.equal(lines.length, 1, `the worktree's own worklog holds the receipt: ${r.stderr}`);
    assert.equal(r.stdout, `${lines[0]}\n`, 'output.log prints the receipt written');
    assert.equal(existsSync(job.log), false, 'nothing is written in the Home worklog');

    // The worktree's own passing lint is reused for this legacy entry, and refused once the entry records a repositoryId.
    appendFileSync(join(job.home, 'projects', 'enrolled', '.git', 'info', 'exclude'), '.claude/\n');
    const linted = runMain(job.worktree, ['lint', '--', 'npm', 'run', 'lint'],
      { spawnSync: fakeSpawn({ git: spawnSync, child: () => ({ status: 0 }) }).spawnSync });
    assert.equal(linted.exitCode, 0, `${linted.stdout}${linted.stderr}`);
    const reusable = () => {
      const { lint, scripts } = reusableLocalChecks({ cwd: job.worktree, env: TEST_ENV });
      return { lint, scripts };
    };
    assert.deepEqual(reusable(), { lint: true, scripts: false });
    writeFileSync(list, JSON.stringify({ projects: [{ ...entry, repositoryId: 'R_enrolled' }] }));
    assert.deepEqual(reusable(), { lint: false, scripts: false });
  });
});

test('parseReceipt reads receipts with and without a tests field and refuses a malformed one', () => {
  const head = 'a'.repeat(40);
  const line = (tests) => `- 2026-11-22T10:00:00.000Z | focused | \`["node","--test","a.test.mjs"]\` | exit 1 | completed=2026-11-22T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | temp=empty | ${tests === undefined ? '' : `tests=${tests} | `}scope=root | head=${head} tree=clean diff=none`;
  assert.equal(parsedTests(line(undefined)), null, 'a receipt without the field reads tests: null');
  assert.equal(parsedTests(line('unread')), 'unread');
  const valid = {
    pass: 2, skip: 1, todo: 1, cancelled: 1, fail: 2, nested: 2,
    notPassed: [
      ['a.test.mjs', 'skipped', 0, 'skip'],
      ['a.test.mjs', 'later {braced} \\title', 0, 'todo'],
      ['a.test.mjs', 'child', 1, 'cancelled'],
      ['a.test.mjs', 'nested fails', 1, 'fail'],
      ['b.test.mjs', 'b.test.mjs', 0, 'unloaded'],
    ],
  };
  const validField = encoded(valid);
  assert.deepEqual(parsedTests(line(validField)), valid);
  assert.deepEqual(parseReceipt(line(encoded(valid)))?.command, ['node', '--test', 'a.test.mjs']);

  const withFirstRow = (row) => ({ ...valid, notPassed: [row, ...valid.notPassed.slice(1)] });
  const summary = (counts, notPassed) => ({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, ...counts, notPassed });
  const refused = [
    ['bad JSON', '`{"pass":1`'],
    ['an unquoted field', 'garbage'],
    ['a field that is not an object', encoded([])],
    ['a missing key', encoded(Object.fromEntries(Object.entries(valid).filter(([key]) => key !== 'nested')))],
    ['an extra key', encoded({ ...valid, extra: 0 })],
    ['a negative count', encoded({ ...valid, pass: -1 })],
    ['a fractional count', encoded({ ...valid, pass: 1.5 })],
    ['an unsafe count', encoded({ ...valid, pass: 2 ** 53 })],
    ['a count that is a string', encoded({ ...valid, pass: '2' })],
    ['a row of three columns', encoded(withFirstRow(['a.test.mjs', 'skipped', 0]))],
    ["a row in the report's six-column form", encoded(withFirstRow(['a.test.mjs', 'skipped', 0, 'skip', '', '']))],
    ['a row whose file is not a string', encoded(withFirstRow([7, 'skipped', 0, 'skip']))],
    ['a row whose name is not a string', encoded(withFirstRow(['a.test.mjs', 7, 0, 'skip']))],
    ['a row with negative nesting', encoded(withFirstRow(['a.test.mjs', 'skipped', -1, 'skip']))],
    ['a row with fractional nesting', encoded(withFirstRow(['a.test.mjs', 'skipped', 0.5, 'skip']))],
    ['a row with an unknown outcome', encoded({ ...valid, notPassed: [...valid.notPassed, ['a.test.mjs', 'passes', 0, 'pass']] })],
    ['skip 0 with a skip row', encoded({ ...valid, skip: 0 })],
    ['todo 2 with one todo row', encoded({ ...valid, todo: 2 })],
    ['cancelled 0 with a cancelled row', encoded({ ...valid, cancelled: 0 })],
    ['fail not counting the unloaded row', encoded({ ...valid, fail: 1 })],
    ['nested 0 with a nesting-1 fail row', encoded(summary({ fail: 1, nested: 0 }, [['a.test.mjs', 'nested fails', 1, 'fail']]))],
    ['two top-level fail rows with pass 0 and nested 1', encoded(summary({ fail: 2, nested: 1 }, [['a.test.mjs', 'one', 0, 'fail'], ['a.test.mjs', 'two', 0, 'fail']]))],
    ['an unloaded row nested above 0', encoded(summary({ fail: 1, nested: 1 }, [['b.test.mjs', 'b.test.mjs', 1, 'unloaded']]))],
    ['a raw space in place of %20', validField.replace('%20', ' ')],
    ['a raw backslash in place of %5C', validField.replace('%5C', '\\')],
    ['a raw brace in place of %7B', validField.replace('%7B', '{')],
    ['a malformed escape in place of %20', validField.replace('%20', '%E0%A4')],
    ['the thirty-row field past 8192 bytes', encoded(fourColumns(THIRTY_ROWS))],
  ];
  for (const [name, tests] of refused) assert.equal(parseReceipt(line(tests)), null, name);
});

// new behaviour
test('parseReceipt refuses a timed-out receipt that does not say its tests are unread', () => {
  const head = 'a'.repeat(40);
  const line = (tests) => `- 2026-11-22T10:00:00.000Z | focused | \`["node","--test","a.test.mjs"]\` | timed out after 180s | completed=2026-11-22T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | temp=empty | ${tests === undefined ? '' : `tests=${tests} | `}scope=root | head=${head} tree=clean diff=none`;
  assert.equal(parseReceipt(line('unread'))?.outcome, 'timed out after 180s');
  assert.equal(parseReceipt(line(undefined)), null, 'a timeout without a tests field');
  const counts = { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] };
  assert.equal(parseReceipt(line(encoded(counts))), null, 'a timeout that carries test counts');
});

// The job's first verification run records one `verify` event through the history module; a recorder that cannot write
// prints one line and leaves the wrapped command's exit and the receipt as they are. Subprocess proofs: the state root
// is a fixture folder and the checkout carries the opt-in settings file, so nothing is written under the real home.
const JOB_HISTORY_ON = '{"version":1,"seats":{},"jobHistory":true}\n';

function withHistory(fn, { stateInCheckout = false, history = true } = {}) {
  withRepo((repo) => {
    withDir((state) => {
      spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git'], { cwd: repo });
      if (history) {
        mkdirSync(join(repo, '.agents'));
        writeFileSync(join(repo, '.agents', 'factory-settings.json'), JOB_HISTORY_ON);
      }
      const stateRoot = stateInCheckout ? join(repo, 'state') : state;
      const env = { ...Object.fromEntries(Object.entries(TEST_ENV).filter(([key]) => !['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID'].includes(key))), XDG_STATE_HOME: stateRoot };
      fn({ repo, env, historyPath: join(stateRoot, 'fabraik', 'job-history', 'github.com', 'example-owner', 'example-repo', '42.jsonl') });
    });
  });
}

// Parsed history records, read by field name.
const historyRecords = (historyPath) => {
  const { records, problems } = parseJobHistory(readFileSync(historyPath, 'utf8'));
  assert.deepEqual(problems, []);
  return /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
};
const eventNames = (records) => records.map((record) => record.event.value);
const checksOf = (historyPath) => historyRecords(historyPath).filter((record) => record.event.value === 'check');
const receiptLines = (repo) => readFileSync(join(repo, '.claude', 'worklog', 'job_42.md'), 'utf8').split('\n').filter((line) => line.startsWith('- '));
const evidenceOf = (line) => createHash('sha256').update(line).digest('hex').slice(0, 16);

const verifyRun = (repo, env) => run(repo, ['history probe', '--', process.execPath, '-e', 'process.exit(3)'], { env });

test("run-log records the job's first verification run", () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    const result = verifyRun(repo, env);
    assert.equal(result.status, 3, result.stderr);
    assert.ok(existsSync(historyPath), `no history file at ${historyPath}\n${result.stderr}`);
    const records = historyRecords(historyPath);
    const verify = records.find((record) => record.event.value === 'verify');
    assert.ok(verify, JSON.stringify(records));
    assert.equal(records[0], verify, 'verify must be the first record');
    const { at, ...fields } = verify;
    assert.equal(at.source, 'observed');
    assert.match(at.value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.deepEqual(fields, {
      schema: 1,
      event: { value: 'verify', source: 'observed' },
      phase: { value: 'verify', source: 'observed' },
      repository: { value: 'example-owner/example-repo', source: 'observed' },
      issue: { value: 42, source: 'observed' },
    });
  });
});

test('run-log keeps the wrapped exit and receipt when history cannot be written', () => { // new behaviour
  const receiptOf = (repo) => {
    const { label, command, outcome } = receiptFields(logLines(repo).at(-1));
    return { label, command, outcome };
  };
  let baseline;
  withHistory(({ repo, env }) => {
    const result = verifyRun(repo, env);
    baseline = { status: result.status, receipt: receiptOf(repo) };
  }, { history: false });
  withHistory(({ repo, env }) => {
    const result = verifyRun(repo, env);
    assert.equal(result.status, baseline.status, result.stderr);
    assert.deepEqual(receiptOf(repo), baseline.receipt);
    assert.deepEqual(result.stderr.split(/\r?\n/).filter((line) => line.startsWith('job history:')),
      ['job history: not recorded (verify): state-root-in-checkout', 'job history: not recorded (check): state-root-in-checkout'], result.stderr);
  }, { stateInCheckout: true });
});

test('run-log records verify once after a corrupt history line', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    mkdirSync(dirname(historyPath), { recursive: true });
    writeFileSync(historyPath, 'not json\n');
    for (const attempt of [1, 2]) {
      const result = verifyRun(repo, env);
      assert.equal(result.status, 3, `run ${attempt}: ${result.stderr}`);
    }
    const text = readFileSync(historyPath, 'utf8');
    assert.ok(text.startsWith('not json\n'), text);
    const { records, problems } = parseJobHistory(text);
    assert.deepEqual(eventNames(records), ['verify', 'check', 'check']);
    assert.deepEqual(problems.map((problem) => problem.kind), ['malformed']);
  });
});

test('run-log records verify from a subfolder of the checkout', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    const subfolder = join(repo, 'packages', 'inner');
    mkdirSync(subfolder, { recursive: true });
    const result = verifyRun(subfolder, env);
    assert.equal(result.status, 3, result.stderr);
    assert.equal(result.stderr.includes('job history:'), false, result.stderr);
    assert.deepEqual(eventNames(historyRecords(historyPath)), ['verify', 'check']);
  });
});

const PASSING_TEST = "import { test } from 'node:test';\ntest('passes', () => {});\n";

test('run-log appends a check summary for every logged run that outlives the checkout', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    writeFileSync(join(repo, '.gitignore'), '.claude/\n');
    writeFileSync(join(repo, 'a.test.mjs'), PASSING_TEST);
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'seed');
    // The outer runner marks its test processes with NODE_TEST_CONTEXT; the run under test must be a plain one.
    const plain = { ...env };
    delete plain.NODE_TEST_CONTEXT;
    for (const attempt of [1, 2]) {
      const result = run(repo, ['check probe', '--', process.execPath, '--test', 'a.test.mjs'], { env: plain });
      assert.equal(result.status, 0, `run ${attempt}: ${result.stdout}${result.stderr}`);
    }
    const lines = receiptLines(repo);
    assert.equal(lines.length, 2);
    const expected = lines.map((line) => {
      const receipt = receiptFields(line);
      return {
        at: { value: receipt.completed, source: 'observed' },
        check: {
          value: {
            started: receipt.started, elapsedMs: Math.round(receipt.elapsedMs), command: 0, receipt: 0,
            tests: { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0 },
            head: head(repo), diff: 'none', evidence: evidenceOf(line),
          },
          source: 'observed',
        },
      };
    });
    const summarize = (checks) => checks.map(({ at, check }) => ({ at, check }));
    assert.deepEqual(eventNames(historyRecords(historyPath)), ['verify', 'check', 'check']);
    assert.deepEqual(summarize(checksOf(historyPath)), expected);
    rmSync(repo, { recursive: true, force: true });
    assert.deepEqual(summarize(checksOf(historyPath)), expected, 'the history must outlive the checkout');
  });
});

test('a check summary keeps the command outcome apart from a failed receipt outcome', () => { // new behaviour
  const lastCheck = (historyPath) => {
    const last = checksOf(historyPath).at(-1);
    assert.ok(last, 'no check record was written');
    return last.check.value;
  };
  withHistory(({ repo, env, historyPath }) => { // the matching case
    const result = verifyRun(repo, env);
    assert.equal(result.status, 3, result.stderr);
    const check = lastCheck(historyPath);
    assert.equal(check.command, 3);
    assert.equal(check.receipt, 3);
    assert.equal(check.evidence, evidenceOf(receiptLines(repo)[0]));
  });
  withHistory(({ repo, env, historyPath }) => { // strict mode fails a passing command that left an entry
    withDir((parent) => {
      const leaving = "require('node:fs').writeFileSync(require('node:path').join(require('node:os').tmpdir(), 'left'), 'x')";
      const strict = { ...env, TMPDIR: parent, TMP: parent, TEMP: parent, RUN_LOG_TEMP: 'strict' };
      const result = run(repo, ['strict leftover', '--', process.execPath, '-e', leaving], { env: strict });
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
      assert.equal(receiptFields(receiptLines(repo)[0]).outcome, 'exit 1');
      const check = lastCheck(historyPath);
      assert.equal(check.command, 0);
      assert.equal(check.receipt, 1);
    });
  });
  withHistory(({ repo, env, historyPath }) => { // a receipt that cannot be written
    writeFileSync(join(repo, '.claude'), 'a file where the worklog folder belongs');
    const result = run(repo, ['blocked worklog', '--', process.execPath, '-e', 'process.exit(0)'], { env });
    assert.equal(result.status, 1, result.stderr);
    const check = lastCheck(historyPath);
    assert.equal(check.command, 0);
    assert.equal(check.receipt, 'not-written');
    assert.equal(Object.hasOwn(check, 'evidence'), false);
  });
});

test('a check summary holds no argument, label, reason, output or local path', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    const first = run(repo, ['LABEL-MARK', '--', process.execPath, '-e', "console.log('OUTPUT-MARK');process.exit(4)", 'ARG-MARK'], { env });
    assert.equal(first.status, 4, first.stderr);
    const second = run(repo, ['LABEL-MARK', '--', join(repo, 'missing-ARG2', 'cmd')], { env });
    assert.notEqual(second.status, 0, second.stderr);
    const checks = checksOf(historyPath).map((record) => record.check.value);
    assert.deepEqual(checks.map(({ command, receipt }) => [command, receipt]), [[4, 4], ['spawn-failed', 'spawn-failed']]);
    const text = readFileSync(historyPath, 'utf8');
    const absent = ['LABEL-MARK', 'OUTPUT-MARK', 'ARG-MARK', 'ARG2', 'ENOENT', repo, env.XDG_STATE_HOME, tmpdir(), homedir(), process.execPath];
    for (const needle of absent) assert.equal(text.includes(needle), false, `the history must not hold ${needle}`);
  });
});

test('a check summary stays with the job the run started on when the command switches branch', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    const switching = "process.exit(require('node:child_process').spawnSync('git', ['switch', '-c', 'job/9']).status)";
    const result = run(repo, ['branch switch', '--', process.execPath, '-e', switching], { env });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(eventNames(historyRecords(historyPath)), ['verify', 'check']);
    assert.equal(existsSync(join(dirname(historyPath), '9.jsonl')), false, 'no history file for the job the command switched to');
  });
});

test('a check summary keeps the head and tree fingerprint from before the command', () => { // new behaviour
  withHistory(({ repo, env, historyPath }) => {
    commit(repo);
    const changing = "const { spawnSync } = require('node:child_process');"
      + " const identity = ['-c', 'user.name=run-log-test', '-c', 'user.email=run-log@example.invalid'];"
      + " require('node:fs').writeFileSync('untracked.txt', 'x');"
      + " process.exit(spawnSync('git', [...identity, 'commit', '-q', '--allow-empty', '-m', 'inside']).status)";
    const result = run(repo, ['state change', '--', process.execPath, '-e', changing], { env });
    assert.equal(result.status, 0, result.stderr);
    const line = receiptLines(repo)[0];
    const heads = /head=(\w+)->(\w+)/.exec(line);
    const diffs = /diff=(\w+)->(\w+)/.exec(line);
    assert.ok(heads && diffs, `the command must change both the head and the tree: ${line}`);
    const { check } = /** @type {Record<string, any>} */ (checksOf(historyPath).at(-1)); // any because a parsed record's fields are read by name
    assert.equal(check.value.head, heads[1]);
    assert.equal(check.value.diff, diffs[1]);
  });
});

test('run-log records verify before the wrapped command runs', () => { // existing behaviour
  withHistory(({ repo, env, historyPath }) => {
    const probe = "const { existsSync, readFileSync } = require('node:fs'); process.stdout.write(existsSync(process.argv[1]) ? readFileSync(process.argv[1], 'utf8') : 'ABSENT');";
    const result = run(repo, ['history order', '--', process.execPath, '-e', probe, historyPath], { env });
    assert.equal(result.status, 0, result.stderr);
    assert.notEqual(result.stdout, 'ABSENT');
    const { records, problems } = parseJobHistory(result.stdout.split(/\r?\n/).filter((line) => line.startsWith('{"schema"')).map((line) => line + '\n').join(''));
    assert.deepEqual(problems, []);
    assert.deepEqual(records.map((record) => /** @type {Record<string, any>} */ (record).event), [{ value: 'verify', source: 'observed' }]); // any because a parsed record's fields are read by name
  });
});

test('a run-log copy without the history module prints a module-unavailable line per event and keeps its exit', () => { // new behaviour
  withDir((checkout) => {
    // The copy a hook pins: run-log and its static imports, with no job-history.mjs beside them.
    mkdirSync(join(checkout, 'scripts', 'lib'), { recursive: true });
    copyFileSync(SCRIPT, join(checkout, 'scripts', 'run-log.mjs'));
    for (const file of ['run-folder.mjs', 'run-receipt.mjs', 'posix-shell.mjs', 'home-project.mjs', 'tracker.mjs', 'merge-evidence.mjs', 'runtimes.mjs', 'factory-sync.mjs',
      'seat-settings.mjs', 'check-agents.mjs', 'job-cards.mjs', 'gh-exec.mjs']) {
      copyFileSync(join(dirname(SCRIPT), 'lib', file), join(checkout, 'scripts', 'lib', file));
    }
    spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: checkout });
    const result = spawnSync(process.execPath, [join(checkout, 'scripts', 'run-log.mjs'), 'copy probe', '--', process.execPath, '-e', 'process.exit(3)'], { cwd: checkout, encoding: 'utf8', env: TEST_ENV });
    assert.equal(result.status, 3, result.stderr);
    assert.deepEqual(result.stderr.split(/\r?\n/).filter((line) => line.startsWith('job history:')),
      ['job history: not recorded (verify): module-unavailable', 'job history: not recorded (check): module-unavailable'], result.stderr);
  });
});

// new behaviour
test('run-log --timeout ends an exact test past its limit with its whole process tree and records a distinct timeout', () => {
  withHistory(({ repo, env, historyPath }) => {
    withDir((parent) => {
      withDir((record) => {
        const pidsFile = join(record, 'pids.json');
        const signalledFile = join(record, 'signalled');
        // The grandchild runs with no TMPDIR, so the Linux scan of the run folder cannot be what stops it. On SIGTERM it
        // writes a file and starts a helper that outlives it, so any SIGTERM round before the kill shows in the record.
        const grandchild = [
          "const { spawn } = require('node:child_process');",
          "const { writeFileSync } = require('node:fs');",
          "process.on('SIGTERM', () => {",
          "  const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' });",
          '  helper.unref();',
          '  writeFileSync(process.argv[1], String(helper.pid));',
          '  process.exit(0);',
          '});',
          'setTimeout(() => {}, 60000);',
        ].join('\n');
        writeFileSync(join(repo, 'hang.test.mjs'), [
          "import { test } from 'node:test';",
          "import { spawn } from 'node:child_process';",
          "import { renameSync, writeFileSync } from 'node:fs';",
          "import { tmpdir } from 'node:os';",
          "import { join } from 'node:path';",
          "test('hangs', () => {",
          "  const child = spawn(process.execPath, ['-e', " + JSON.stringify(grandchild) + ", process.env.HANG_SIGNALLED], {",
          "    detached: true, stdio: 'ignore', env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},",
          '  });',
          '  child.unref();',
          "  writeFileSync(join(tmpdir(), 'left.txt'), 'x');",
          "  writeFileSync(process.env.HANG_PIDS + '.part', JSON.stringify({ test: process.pid, grandchild: child.pid }));",
          "  renameSync(process.env.HANG_PIDS + '.part', process.env.HANG_PIDS);",
          '  for (;;);',
          '});',
          '',
        ].join('\n'));
        // The outer runner marks its test processes with NODE_TEST_CONTEXT; the run under test must be a plain one.
        const commandEnv = { ...env, TMPDIR: parent, TMP: parent, TEMP: parent, HANG_PIDS: pidsFile, HANG_SIGNALLED: signalledFile };
        delete commandEnv.NODE_TEST_CONTEXT;
        /** @type {number[]} */
        let recorded = [];
        try {
          const r = spawnSync(process.execPath, [SCRIPT, '--timeout', '8', '--exact-test', 'hangs', 'hang', '--', process.execPath, '--test', 'hang.test.mjs'], {
            cwd: repo, encoding: 'utf8', env: commandEnv, timeout: 60000,
          });
          if (existsSync(pidsFile)) recorded = Object.values(JSON.parse(readFileSync(pidsFile, 'utf8')));
          assert.equal(r.status, 124, `${r.stdout}${r.stderr}`);
          const line = receiptLines(repo).at(-1) ?? '';
          assert.equal(parseReceipt(line)?.outcome, 'timed out after 8s', line);
          assert.equal(testsField(line).value, 'unread', line);
          assert.equal(receiptFields(line).temp, process.platform === 'linux' ? 'cleared-1' : 'cleared-1-unchecked', line);
          assert.deepEqual(readdirSync(parent), [], 'the parent temporary folder must gain no entry');
          assert.equal(recorded.length, 2, 'the hanging test must have recorded its pid and its grandchild\'s');
          for (const pid of recorded) assert.equal(processGone(pid), true, `process ${pid} must be ended`);
          assert.equal(existsSync(signalledFile), false, 'no SIGTERM may reach the tree: a process told to stop can start a helper as it dies');
          assert.ok(r.stderr.split('\n').includes('run-log: timed out after 8s; ended the command and the processes still under it'), r.stderr);
          const check = /** @type {Record<string, any>} */ (checksOf(historyPath).at(-1)).check.value; // any because a parsed record's fields are read by name
          assert.deepEqual([check.command, check.receipt], ['timed-out', 'timed-out']);
        } finally {
          const helper = existsSync(signalledFile) ? [Number(readFileSync(signalledFile, 'utf8'))] : [];
          for (const pid of [...recorded, ...helper]) {
            try {
              process.kill(pid, 'SIGKILL');
            } catch {
              // The process is already gone.
            }
          }
        }
      });
    });
  });
});

// The libtest output of real cargo 1.98.1, captured on Linux: no test selected, the one named test passing and the one
// named test failing. Each line ends with a newline.
/** @param {string[]} lines */
const cargoBlock = (...lines) => lines.map((line) => `${line}\n`).join('');
const CARGO_TITLE = 'tests::adds_one';
const CARGO_MANIFEST = 'src-tauri/Cargo.toml';
const CARGO_COMMAND = ['cargo', '+1.98.1', 'test', '--locked', '--manifest-path', CARGO_MANIFEST, '--package', 'app', '--lib', '--', '--exact', CARGO_TITLE];
const CARGO_PASSED_SUMMARY = 'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 13 filtered out; finished in 0.00s';
const CARGO_NONE = cargoBlock('', 'running 0 tests', '', 'test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 14 filtered out; finished in 0.00s', '');
const CARGO_PASS = cargoBlock('', 'running 1 test', 'test tests::adds_one ... ok', '', CARGO_PASSED_SUMMARY, '');
const CARGO_PANIC = "thread 'tests::adds_one' (823455) panicked at src/lib.rs:5:51:";
const CARGO_FAIL = cargoBlock(
  '',
  'running 1 test',
  'test tests::adds_one ... FAILED',
  '',
  'failures:',
  '',
  '---- tests::adds_one stdout ----',
  'captured',
  '',
  CARGO_PANIC,
  'assertion `left == right` failed: add_one adds one',
  '  left: 3',
  ' right: 2',
  'note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace',
  '',
  '',
  'failures:',
  '    tests::adds_one',
  '',
  'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 13 filtered out; finished in 0.00s',
  '',
);
// The outcomes run-log records for the one named test, passing and failing.
/** @param {string} file @param {string} [path] */
const cargoPassed = (file, path = CARGO_TITLE) => ({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: [file, path, path, 0] });
/** @param {string} file @param {string} [path] */
const cargoFailed = (file, path = CARGO_TITLE) => ({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [[file, path, 0, 'fail']], exact: [file, path, path, 0] });
/** @param {string[]} command */
const cargoArgs = (command, title = CARGO_TITLE) => ['--exact-test', title, 'cargo', '--', ...command];

// A fresh folder holding a root manifest and the one CARGO_COMMAND names.
/** @param {import('node:test').TestContext} t */
function cargoDir(t) {
  const dir = freshDir(t, 'run-log-cargo-');
  mkdirSync(join(dir, 'src-tauri'));
  writeFileSync(join(dir, 'Cargo.toml'), '');
  writeFileSync(join(dir, CARGO_MANIFEST), '');
  return dir;
}

// Runs `args` through `main` in a fresh cargoDir with a child that exits `status` with `stdout` on its standard output.
/** @param {import('node:test').TestContext} t @param {string[]} args @param {string | Buffer} [stdout] @param {number} [status] */
function cargoLogRun(t, args, stdout = '', status = 0) {
  const dir = cargoDir(t);
  return { ...vitestLogRun(dir, args, { result: { status, stdout: Buffer.from(stdout) } }), dir };
}

// new behaviour: a cargo test run under --exact-test is read from its captured standard output, which run-log then
// prints, and records its one named test with `exact`.
test("run-log --exact-test records a cargo test run's one named libtest test", (t) => {
  const passed = cargoLogRun(t, cargoArgs(CARGO_COMMAND), CARGO_PASS);
  assert.equal(passed.exitCode, 0, passed.stderr);
  const failed = cargoLogRun(t, cargoArgs(CARGO_COMMAND), CARGO_FAIL, 101);
  assert.equal(failed.exitCode, 101, failed.stderr);
  /** @type {[typeof passed, string, object][]} */
  const runs = [[passed, 'exit 0', cargoPassed(CARGO_MANIFEST)], [failed, 'exit 101', cargoFailed(CARGO_MANIFEST)]];
  for (const [r, outcome, tests] of runs) {
    assert.equal(receiptFields(r.receipt).outcome, outcome, r.receipt);
    assert.equal(`\`${testsField(r.receipt).text}\``, encoded(tests), r.receipt);
    assert.deepEqual(parseReceiptAnyScope(r.receipt)?.tests, tests, r.receipt);
    assert.deepEqual(receiptFields(r.receipt).command, CARGO_COMMAND, 'the receipt records the command as written');
    assert.deepEqual(started(r.calls), [['cargo', CARGO_COMMAND.slice(1)]], 'the command runs as written');
    const [call] = r.calls.filter(({ file }) => file !== 'git');
    const options = /** @type {{ stdio?: unknown, maxBuffer?: unknown }} */ (call.options);
    assert.deepEqual({ stdio: options.stdio, maxBuffer: options.maxBuffer }, { stdio: ['inherit', 'pipe', 'inherit'], maxBuffer: 1048576 });
    const worklog = readFileSync(join(r.dir, '.claude', 'worklog', 'detached.md'), 'utf8');
    assert.equal(worklog.split('\n').some((line) => REASONS.test(line)), false, 'a cargo run writes no reasons line');
    assert.equal(worklog.includes(CARGO_PANIC), false, `the captured output stays out of the worklog: ${worklog}`);
  }
  assert.ok(failed.stdout.split('\n').includes(CARGO_PANIC), failed.stdout);

  const root = ['cargo', 'test', '--package', 'app'];
  const named = ['--', '--exact', CARGO_TITLE];
  /** @type {[string, string[], string][]} */
  const alsoPasses = [
    ['the root manifest with --lib', [...root, '--lib', ...named], CARGO_PASS],
    ['--bin app', [...root, '--bin', 'app', ...named], CARGO_PASS],
    ['--test receipt', [...root, '--test', 'receipt', ...named], CARGO_PASS],
    ['--ignored last', [...root, '--lib', ...named, '--ignored'], CARGO_PASS],
    ['a should panic row', [...root, '--lib', ...named], CARGO_PASS.replace(' ... ok', ' - should panic ... ok')],
  ];
  for (const [name, command, output] of alsoPasses) {
    const r = cargoLogRun(t, cargoArgs(command), output);
    assert.equal(r.exitCode, 0, `${name}: ${r.stderr}`);
    assert.equal(`\`${testsField(r.receipt).text}\``, encoded(cargoPassed('Cargo.toml')), `${name}: ${r.receipt}`);
  }

  // Without --exact-test the accepted command runs as written and its outcomes stay unread.
  const plain = cargoLogRun(t, ['cargo', '--', ...CARGO_COMMAND]);
  assert.equal(plain.exitCode, 0, plain.stderr);
  const [plainCall] = plain.calls.filter(({ file }) => file !== 'git');
  assert.equal(/** @type {{ stdio?: unknown }} */ (plainCall.options).stdio, 'inherit');
  assert.equal(testsField(plain.receipt).text, 'unread', plain.receipt);
});

// new behaviour: a cargo test run in which no test, an ignored test or more than one block answers the selection fails
// and records its outcomes unread.
test('run-log --exact-test fails a cargo test selection that is not the named test alone', (t) => {
  const unreadSeventh = ['run-log: test outcomes unread: the cargo test output could not be read (line 7)', 'run-log: exact test selection failed: the test outcomes are unread'];
  const ignored = CARGO_PASS.replace(' ... ok', ' ... ignored, slow').replace('1 passed; 0 failed; 0 ignored', '0 passed; 0 failed; 1 ignored');
  /** @type {[string, string, string[]][]} */
  const cases = [
    ['no test', CARGO_NONE, [`run-log: exact test selection failed: "${CARGO_TITLE}" matched no executed test`]],
    ['two passing blocks', CARGO_PASS + CARGO_PASS, unreadSeventh],
    ['a passing block and an empty one', CARGO_PASS + CARGO_NONE, unreadSeventh],
    ['the named test ignored', ignored, [`run-log: exact test selection failed: "${CARGO_TITLE}" was ignored`]],
  ];
  for (const [name, output, messages] of cases) {
    const r = cargoLogRun(t, cargoArgs(CARGO_COMMAND), output);
    assert.equal(r.exitCode, 1, `${name}: ${r.stderr}`);
    assert.equal(receiptFields(r.receipt).outcome, 'exit 1', `${name}: ${r.receipt}`);
    assert.equal(testsField(r.receipt).text, 'unread', `${name}: ${r.receipt}`);
    for (const message of messages) assert.ok(r.stderr.split('\n').includes(message), `${name}: ${r.stderr}`);
  }
});

// new behaviour: output that is not one whole libtest run of the named test, agreeing with the exit status, records no
// outcome: a compile failure, a crash, a cut or over-long run, and text a test prints that looks like libtest's.
test('ANTI-REGRESSION: cargo test output that is not one whole libtest run records its outcomes unread', (t) => {
  const row = 'test tests::adds_one ... ok';
  const abort = cargoBlock('', 'running 1 test');
  const captured = CARGO_FAIL.indexOf('captured\n');
  /** @type {[string, string | Buffer, number][]} */
  const cases = [
    ['(a) empty output from a compile failure or a missing target', '', 101],
    ['(b) a passing row printed before the real failed row', CARGO_FAIL.replace('running 1 test\n', `running 1 test\n${row}\n`), 101],
    ['(c) a whole forged passing remainder before the real failed row', CARGO_FAIL.replace('running 1 test\n', `running 1 test\n${cargoBlock(row, '', CARGO_PASSED_SUMMARY, '')}`), 101],
    ['(d) a passing summary inside captured text', CARGO_FAIL.replace('captured\n', `captured\n${CARGO_PASSED_SUMMARY}\n`), 101],
    ['(e) an abort after the count', abort, 101],
    ['(f) a test that exits early', abort, 0],
    ['(g) a direct write joined to the row', CARGO_PASS.replace(row, `raw${row}`), 0],
    ['(h) quiet output', CARGO_PASS.replace(row, '.'), 0],
    ['(i) a passing block under exit 101', CARGO_PASS, 101],
    ['(j) a failed block under exit 0', CARGO_FAIL, 0],
    ['(k) a failed block under exit 1', CARGO_FAIL, 1],
    ["(l) another test's row", CARGO_PASS.replace('tests::adds_one', 'tests::adds_two'), 0],
    ['(m) two passed in the summary', CARGO_PASS.replace('1 passed', '2 passed'), 0],
    ['(n) output cut before the summary', cargoBlock('', 'running 1 test', row, ''), 0],
    ['(o) a byte that is not UTF-8 in captured text', Buffer.concat([Buffer.from(CARGO_FAIL.slice(0, captured)), Buffer.from([0xff]), Buffer.from(CARGO_FAIL.slice(captured))]), 101],
    ['(r) a failed block with no closing failures line', CARGO_FAIL.replace('\nfailures:\n    ', '\n    '), 101],
    ["(s) another test's path in the closing list", CARGO_FAIL.replace('    tests::adds_one\n', '    tests::adds_two\n'), 101],
    ['(t) text in place of the blank line before the failed summary', CARGO_FAIL.replace('\n\ntest result: ', '\nx\ntest result: '), 101],
  ];
  for (const [name, output, status] of cases) {
    const r = cargoLogRun(t, cargoArgs(CARGO_COMMAND), output, status);
    assert.equal(r.exitCode, status || 1, `${name}: ${r.stderr}`);
    assert.equal(receiptFields(r.receipt).outcome, `exit ${status || 1}`, `${name}: ${r.receipt}`);
    assert.equal(testsField(r.receipt).text, 'unread', `${name}: ${r.receipt}`);
    assert.ok(r.stderr.split('\n').includes('run-log: exact test selection failed: the test outcomes are unread'), `${name}: ${r.stderr}`);
  }

  const boundName = '(p) a run ended at the byte bound';
  const boundDir = cargoDir(t);
  const bound = fakeSpawn({ child: () => ({ status: null, signal: 'SIGTERM', error: Object.assign(new Error('spawnSync cargo ENOBUFS'), { code: 'ENOBUFS' }), stdout: Buffer.alloc(1048576, 'x') }) });
  const bounded = runMain(boundDir, cargoArgs(CARGO_COMMAND), { spawnSync: bound.spawnSync, platform: 'linux' });
  const [boundReceipt] = logLines(boundDir, 'detached.md');
  assert.equal(receiptFields(boundReceipt).outcome, 'killed by SIGTERM', `${boundName}: ${boundReceipt}`);
  assert.equal(bounded.exitCode, 1, `${boundName}: ${bounded.stderr}`);
  assert.equal(testsField(boundReceipt).text, 'unread', `${boundName}: ${boundReceipt}`);

  const leftName = '(q) a passing block whose run folder fails strict cleanup';
  const leftDir = cargoDir(t);
  const leaves = (file, args, options) => {
    writeFileSync(join(options.env.TMPDIR, 'left.txt'), 'x');
    return { status: 0, stdout: Buffer.from(CARGO_PASS) };
  };
  const left = runMain(leftDir, cargoArgs(CARGO_COMMAND), {
    spawnSync: fakeSpawn({ child: leaves }).spawnSync,
    env: withoutHostNpm({ ...TEST_ENV, RUN_LOG_TEMP: 'strict' }),
    platform: 'linux',
  });
  const [leftReceipt] = logLines(leftDir, 'detached.md');
  assert.equal(left.exitCode, 1, `${leftName}: ${left.stderr}`);
  assert.equal(receiptFields(leftReceipt).outcome, 'exit 1', `${leftName}: ${leftReceipt}`);
  assert.equal(testsField(leftReceipt).text, 'unread', `${leftName}: ${leftReceipt}`);
  assert.notEqual(parseReceiptAnyScope(leftReceipt), null, `${leftName}: ${leftReceipt}`);
});

// new behaviour: a cargo command outside the one supported form is refused before it starts.
test('run-log --exact-test refuses a cargo test command outside its supported form', (t) => {
  const refusal = "run-log: --exact-test cannot count the tests of cargo: it reads a plain node --test command, npx vitest run or vitest run with the test file next and its reporter named with --reporter before any --, or exactly npx playwright test or playwright test, the test file, --reporter= naming only list, line, dot, junit, null, github or blob, --grep and a pattern not starting with -, and optionally --project=<name> last, or exactly npx supabase test db or supabase test db, the test file and --debug, or exactly cargo test or cargo +<toolchain> test, optionally --locked, optionally --manifest-path <path>, --package <name>, one of --lib, --bin <name> or --test <name>, then --, --exact, the test's path, which is also the title, and optionally --ignored last\n";
  const named = ['--', '--exact', CARGO_TITLE];
  const test = ['cargo', 'test', '--package', 'app'];
  const lib = [...test, '--lib', ...named];
  /** @param {string} path */
  const selecting = (path) => cargoArgs([...test, '--lib', '--', '--exact', path], path);
  /** @type {[string, string[]][]} */
  const cases = [
    ['a filter before --', cargoArgs([...test, '--lib', 'adds_one', ...named])],
    ['no target selector', cargoArgs([...test, ...named])],
    ['two selectors', cargoArgs([...test, '--lib', '--bin', 'app', ...named])],
    ["--test '*'", cargoArgs([...test, '--test', '*', ...named])],
    ['--bin with no name', cargoArgs([...test, '--bin', ...named])],
    ['the manifest before --locked', cargoArgs(['cargo', 'test', '--manifest-path', CARGO_MANIFEST, '--locked', '--package', 'app', '--lib', ...named])],
    ['--no-fail-fast', cargoArgs(['cargo', 'test', '--no-fail-fast', '--package', 'app', '--lib', ...named])],
    ['--locked twice', cargoArgs(['cargo', 'test', '--locked', '--locked', '--package', 'app', '--lib', ...named])],
    ['--manifest-path=<p>', cargoArgs(['cargo', 'test', `--manifest-path=${CARGO_MANIFEST}`, '--package', 'app', '--lib', ...named])],
    ['a word after --ignored', cargoArgs([...lib, '--ignored', 'extra'])],
    ['two paths', cargoArgs([...lib, 'tests::adds_two'])],
    ['a title other than the path', cargoArgs(lib, 'tests::adds_two')],
    ['a path starting with -', selecting('-x')],
    ['a documentation test', selecting('src/lib.rs - add_one (line 1)')],
    ['a manifest that does not exist', cargoArgs(['cargo', 'test', '--manifest-path', 'missing/Cargo.toml', '--package', 'app', '--lib', ...named])],
    ['two titles', ['--exact-test', CARGO_TITLE, '--exact-test', 'tests::adds_two', 'cargo', '--', ...lib]],
    ['no --package', cargoArgs(['cargo', 'test', '--lib', ...named])],
    ["--package '*'", cargoArgs(['cargo', 'test', '--package', '*', '--lib', ...named])],
    ["--package 'app*'", cargoArgs(['cargo', 'test', '--package', 'app*', '--lib', ...named])],
    ["--package 'app?'", cargoArgs(['cargo', 'test', '--package', 'app?', '--lib', ...named])],
    ["--package 'ap[p]'", cargoArgs(['cargo', 'test', '--package', 'ap[p]', '--lib', ...named])],
    ['an option word as the package', cargoArgs(['cargo', 'test', '--package', '--lib', '--lib', ...named])],
    ['-p in place of --package', cargoArgs(['cargo', 'test', '-p', 'app', '--lib', ...named])],
  ];
  for (const [name, args] of cases) {
    const r = cargoLogRun(t, args);
    assert.equal(r.exitCode, 2, `${name}: ${r.stderr}`);
    assert.equal(r.stderr, refusal, name);
    assert.deepEqual(started(r.calls), [], `${name} must start no command`);
    assert.equal(existsSync(join(r.dir, '.claude')), false, `${name} must write no receipt`);
  }
});

// new behaviour: parseReceipt accepts a cargo test `exact` only in the two shapes run-log writes, bound to the exit code
// and the accepted command's manifest and path.
test('parseReceipt reads a cargo test exact receipt only in the shapes run-log writes', () => {
  /** @param {string} outcome @param {object} tests */
  const line = (outcome, tests, command = CARGO_COMMAND) => `- 2026-12-20T10:00:00.000Z | cargo | \`${JSON.stringify(command)}\` | ${outcome} | completed=2026-12-20T10:00:01.000Z | elapsedMs=12 | rerunReason=\`null\` | temp=empty | tests=${encoded(tests)} | scope=root | head=${'a'.repeat(40)} tree=clean diff=none`;
  const passed = cargoPassed(CARGO_MANIFEST);
  const failed = cargoFailed(CARGO_MANIFEST);
  /** @type {[string, object][]} */
  const shapes = [['exit 0', passed], ['exit 101', failed]];
  for (const [outcome, tests] of shapes) {
    const parsed = parseReceipt(line(outcome, tests));
    assert.notEqual(parsed, null, `parseReceipt refused the ${outcome} receipt`);
    assert.deepEqual(parsed?.tests, tests, outcome);
  }
  /** @param {(string | number)[]} exact */
  const passWith = (exact) => line('exit 0', { ...passed, exact });
  const control = 'tests::a\u0001b';
  const controlManifest = 'src-tauri/\u0001Cargo.toml';
  /** @param {string} from @param {string} to */
  const replacing = (from, to) => CARGO_COMMAND.map((word) => word === from ? to : word);
  /** @type {[string, string][]} */
  const cases = [
    ['the fail shape under exit 0', line('exit 0', failed)],
    ['the fail shape under exit 1', line('exit 1', failed)],
    ['the pass shape under exit 101', line('exit 101', passed)],
    ['the pass shape under exit 1', line('exit 1', passed)],
    ['another file', passWith(['Cargo.toml', CARGO_TITLE, CARGO_TITLE, 0])],
    ['another path', passWith([CARGO_MANIFEST, 'tests::adds_two', 'tests::adds_two', 0])],
    ['a name unlike the fullName', passWith([CARGO_MANIFEST, CARGO_TITLE, 'tests::adds_two', 0])],
    ['a nesting of 1', passWith([CARGO_MANIFEST, CARGO_TITLE, CARGO_TITLE, 1])],
    ['a fifth column', passWith([CARGO_MANIFEST, CARGO_TITLE, CARGO_TITLE, 0, 1])],
    ['a command with no --exact', line('exit 0', passed, CARGO_COMMAND.filter((word) => word !== '--exact'))],
    ['a command with no target selector', line('exit 0', passed, CARGO_COMMAND.filter((word) => word !== '--lib'))],
    ["a command with --test '*'", line('exit 0', passed, CARGO_COMMAND.flatMap((word) => word === '--lib' ? ['--test', '*'] : [word]))],
    ['a path holding a control character', line('exit 0', cargoPassed(CARGO_MANIFEST, control), [...CARGO_COMMAND.slice(0, -1), control])],
    ['a command with no --package', line('exit 0', passed, CARGO_COMMAND.filter((word) => word !== '--package' && word !== 'app'))],
    ['a toolchain holding a control character', line('exit 0', passed, replacing('+1.98.1', '+1.98.1\u0001'))],
    ['a manifest path holding a control character', line('exit 0', cargoPassed(controlManifest), replacing(CARGO_MANIFEST, controlManifest))],
  ];
  for (const [name, text] of cases) assert.equal(parseReceipt(text), null, name);
});

// new behaviour: under --timeout, run-log reads a real child's standard output through its pipe and leaves its error
// output where it goes.
test('run-log --timeout records a cargo test run through its captured standard output', { skip: process.platform === 'win32' && 'the fake cargo on PATH is a shell script' }, (t) => {
  const dir = cargoDir(t);
  spawnSync('git', ['init', '-q', '-b', 'job/42'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'cargo.out'), CARGO_FAIL);
  const compiling = 'CARGO_STDERR_MARKER';
  writeFileSync(join(bin, 'cargo'), `#!/bin/sh\necho ${compiling} >&2\ncat ${JSON.stringify(join(bin, 'cargo.out'))}\nexit 101\n`, { mode: 0o755 });
  /** @type {NodeJS.ProcessEnv} */
  const env = envWithPath(`${bin}${delimiter}${process.env.PATH}`);
  delete env.NODE_TEST_CONTEXT;
  const r = run(dir, ['--timeout', '30', ...cargoArgs(CARGO_COMMAND)], { env });
  assert.equal(r.status, 101, r.stderr);
  const receipt = readFileSync(join(dir, '.claude', 'worklog', 'job_42.md'), 'utf8').trimEnd().split('\n').findLast((line) => line.startsWith('- ')) ?? '';
  assert.equal(`\`${testsField(receipt).text}\``, encoded(cargoFailed(CARGO_MANIFEST)), receipt);
  assert.ok(r.stderr.split('\n').includes(compiling), r.stderr);
  assert.ok(r.stdout.split('\n').includes(CARGO_PANIC), r.stdout);
});
