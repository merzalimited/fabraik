// test-output-filter.test.mjs — the PreToolUse(Bash) test-output filter, end to end.
//
// The load-bearing case is the ANTI-REGRESSION one: a filter that condenses output must never
// let a RED run read as green, and must never touch the runner's exit status. So the red and
// green cases drive the FULL rewritten shell command through a POSIX shell, not the pure function alone.
//
// Recurring cost: ~1 s per suite run (three spawned sh/node runs over tiny fixtures).
// Removal condition: remove with the hook — see the price tag in .claude/hooks/filter-test-output.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { posixShell } from './posix-shell.mjs';
import { rewriteTestCommand, filterRunnerOutput } from './test-output-filter.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// The located POSIX shell: `sh` off Windows, Git for Windows' sh.exe on it, null when there is none.
// The rewritten command is plain POSIX, and a bare `bash` on Windows can resolve to WSL instead.
const SHELL = posixShell();

// The rewrite must be one plain command: the card's forbidden characters (`;`, `&&`, `|`, `$(`, `>`).
const COMPOUND_CHARS = /;|&&|\||\$\(|>/;

// Runs a rewritten command exactly as a Bash tool call would, and returns what reaches the agent.
function runRewritten(command, cwd = ROOT) {
  const rewritten = rewriteTestCommand(command);
  assert.ok(rewritten, `expected ${command} to be rewritten`);
  // NODE_TEST_CONTEXT is inherited from THIS test process; leaving it set makes the nested
  // `node --test` skip its files with a recursion warning, so the case would prove nothing.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  assert.ok(SHELL, 'a POSIX shell is required: install Git for Windows');
  const run = spawnSync(SHELL, ['-c', rewritten], { cwd, encoding: 'utf8', env });
  return { status: run.status, surfaced: `${run.stdout}${run.stderr}` };
}

// A fixture path goes into a POSIX shell command, so it is single-quoted: a space (as in a Windows
// user folder like C:\Users\Jane Doe) stays one argument, and a Windows backslash stays literal.
const shQuote = (s) => `'${s.replaceAll("'", "'\\''")}'`;

// The temp folder name carries a space on purpose, so every platform exercises the quoting above.
function fixture(t, name, source) {
  const folder = mkdtempSync(join(tmpdir(), 'workflow filter-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, name);
  writeFileSync(file, source);
  return file;
}

test('test output filtering condenses green runs, keeps red runs loud, and never touches exit status', async (t) => {
  await t.test('a red run surfaces the failing test name and error, and exits non-zero', () => {
    const file = fixture(t, 'red.test.mjs',
      "import { test } from 'node:test';\ntest('sentinel case that must stay visible', () => { throw new Error('boom-sentinel'); });\n");
    const { status, surfaced } = runRewritten(`node --test ${shQuote(file)}`);
    assert.notEqual(status, 0, `expected a non-zero exit, got ${status}`);
    assert.match(surfaced, /sentinel case that must stay visible/);
    assert.match(surfaced, /boom-sentinel/);
  });

  await t.test('a green run surfaces only the condensed summary, and exits 0', () => {
    const file = fixture(t, 'green.test.mjs',
      "import { test } from 'node:test';\ntest('per-test line that should be dropped', () => {});\n");
    const { status, surfaced } = runRewritten(`node --test ${shQuote(file)}`);
    assert.equal(status, 0, `expected a clean exit, got ${status}: ${surfaced}`);
    assert.match(surfaced, /\[test-output-filter\] green run condensed to summary; rerun without the hook for full output/);
    // The nested runner's reporter is environment-dependent (spec locally, TAP on CI), so the counts
    // are asserted in either condensed form; the unit subtests below pin each shape exactly.
    assert.match(surfaced, /^(?:ℹ|#) pass 1[ \t]*$/m);
    assert.match(surfaced, /^(?:ℹ|#) fail 0[ \t]*$/m);
    assert.doesNotMatch(surfaced, /✔ /);
    assert.doesNotMatch(surfaced, /^ok 1 - /m);
    assert.doesNotMatch(surfaced, /per-test line that should be dropped/);
  });

  await t.test('a line-separated command is never rewritten', () => {
    // A newline separates commands as surely as `;` does, and wrapping one would capture only the
    // last line's exit status — a red run reading green.
    for (const command of [
      'node --test failing.test.mjs\ntrue',
      'node --test failing.test.mjs\r\ntrue',
      'cd /repo &&\nnpm test',
      'cd\n/repo && npm test',
      'cd /repo\n&& npm test',
      'cd /repo &&\r\nnpm test',
    ]) {
      assert.equal(rewriteTestCommand(command), null, `expected no rewrite for: ${JSON.stringify(command)}`);
    }
  });

  await t.test('a TAP-format green run condenses to its TAP summary', () => {
    // CI and agent shells commonly get node's TAP reporter rather than the spec reporter, so this
    // drives the literal CI shape instead of the real runner (whose reporter is environment-dependent).
    const output = [
      'TAP version 13',
      '# Subtest: per-test line that should be dropped',
      'ok 1 - per-test line that should be dropped',
      '  ---',
      '  duration_ms: 0.512345',
      '  type: \'test\'',
      '  ...',
      '1..1',
      '# tests 1',
      '# suites 0',
      '# pass 1',
      '# fail 0',
      '# cancelled 0',
      '# skipped 0',
      '# todo 0',
      '# duration_ms 42.123456',
      '',
    ].join('\n');
    assert.equal(filterRunnerOutput(output, 0), [
      '[test-output-filter] green run condensed to summary; rerun without the hook for full output',
      '# tests 1',
      '# suites 0',
      '# pass 1',
      '# fail 0',
      '# cancelled 0',
      '# skipped 0',
      '# todo 0',
      '# duration_ms 42.123456',
      '',
    ].join('\n'));
  });

  await t.test('a spec-format green run condenses to its spec summary', () => {
    const output = [
      '✔ per-test line that should be dropped (0.512345ms)',
      'ℹ tests 1',
      'ℹ suites 0',
      'ℹ pass 1',
      'ℹ fail 0',
      'ℹ cancelled 0',
      'ℹ skipped 0',
      'ℹ todo 0',
      'ℹ duration_ms 42.123456',
      '',
    ].join('\n');
    assert.equal(filterRunnerOutput(output, 0), [
      '[test-output-filter] green run condensed to summary; rerun without the hook for full output',
      'ℹ tests 1',
      'ℹ suites 0',
      'ℹ pass 1',
      'ℹ fail 0',
      'ℹ cancelled 0',
      'ℹ skipped 0',
      'ℹ todo 0',
      'ℹ duration_ms 42.123456',
      '',
    ].join('\n'));
  });

  await t.test('a green run with no recognizable summary is surfaced unchanged', () => {
    const output = 'ran something\nno counts here\n';
    assert.equal(filterRunnerOutput(output, 0), output);
  });

  await t.test('the hook rewrites a runner command over stdin and stays silent otherwise', () => {
    const hook = resolve(ROOT, '.claude/hooks/filter-test-output.mjs');
    const command = 'node --test scripts/lib/board.test.mjs';
    const rewrite = spawnSync('node', [hook], {
      input: JSON.stringify({
        tool_input: {
          command,
          timeout: 600000,
          run_in_background: false,
          description: 'focused script tests',
          future_field: { nested: 1 },
        },
      }),
      encoding: 'utf8',
    });
    assert.equal(rewrite.status, 0);
    const payload = JSON.parse(rewrite.stdout);
    assert.equal(payload.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal('permissionDecision' in payload.hookSpecificOutput, false);
    assert.equal('permissionDecisionReason' in payload.hookSpecificOutput, false);
    assert.deepEqual(payload.hookSpecificOutput.updatedInput, {
      command: rewriteTestCommand(command),
      timeout: 600000,
      run_in_background: false,
      description: 'focused script tests',
      future_field: { nested: 1 },
    });

    const untouched = spawnSync('node', [hook], {
      input: JSON.stringify({ tool_input: { command: 'git status' } }), encoding: 'utf8',
    });
    assert.equal(untouched.status, 0);
    assert.equal(untouched.stdout, '');
  });

  await t.test('the hook leaves suspicious quoted cd prefixes untouched for normal permission evaluation', () => {
    const hook = resolve(ROOT, '.claude/hooks/filter-test-output.mjs');
    for (const command of [
      'cd "$(printf /tmp)" && npm test',
      'cd "`printf /tmp`" && npm test',
      'cd "/tmp\nrepo" && npm test',
      'cd /tmp &&\nnpm test',
      'cd\n/tmp && npm test',
      'cd /tmp\n&& npm test',
      'cd /tmp &&\r\nnpm test',
    ]) {
      const run = spawnSync('node', [hook], {
        input: JSON.stringify({ tool_input: { command } }),
        encoding: 'utf8',
      });
      assert.equal(run.status, 0);
      assert.equal(run.stdout, '', `expected no rewrite for: ${JSON.stringify(command)}`);
    }
  });
});

test('a bash-quoted test-name pattern selects the intended test', (t) => {
  // `$'...'` is bash quoting: a plain POSIX sh reads the `$` literally and the pattern selects nothing.
  // Node still reports `pass 1` for the file when nothing is selected, so the selected case leaves a marker.
  const file = fixture(t, 'quoted.test.mjs',
    "import { test } from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
    "test('selected case', () => writeFileSync(new URL('./selected.ran', import.meta.url), ''));\n" +
    "test('other case', () => { throw new Error('other case ran'); });\n");
  const rewritten = rewriteTestCommand(`node --test --test-name-pattern=$'^selected case$' ${shQuote(file)}`);
  assert.ok(rewritten, 'expected the runner to be rewritten');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const bash = process.platform === 'win32' ? SHELL : 'bash';
  assert.ok(bash, 'a POSIX shell is required: install Git for Windows');
  const run = spawnSync(bash, ['-c', rewritten], { cwd: ROOT, encoding: 'utf8', env });
  const surfaced = `${run.stdout}${run.stderr}`;
  assert.equal(run.status, 0, `expected a clean exit, got ${run.status}: ${surfaced}`);
  assert.ok(existsSync(join(dirname(file), 'selected.ran')), `the selected case must have run: ${surfaced}`);
});

test('compound and non-runner commands are left alone', () => {
  for (const command of [
    'node --test a.test.mjs | tee out.txt',
    'node --test a.test.mjs > out.txt',
    'cd /repo && node --test a.test.mjs && echo done',
    'cd "/repo lane/741" && node --test --test-name-pattern="^x$" scripts/lib/board.test.mjs',
    'cd "/repo lane/741" && npm test',
    'node --test $(ls)',
    'node --test `ls`',
    'cd /a && cd /b && node --test a.test.mjs',
    'git status',
    'echo "npm test"',
  ]) {
    assert.equal(rewriteTestCommand(command), null, `expected no rewrite for: ${command}`);
  }
});

test('the repo\'s real runner shapes are rewritten as one plain command', () => {
  for (const command of [
    'node --test scripts/lib/board.test.mjs',
    'node --test --test-name-pattern="^x$" scripts/lib/board.test.mjs',
    'npx playwright test tests/kpis.spec.ts',
    'npm test',
    'npm run test:scripts',
    'npm run run-log -- focused scripts -- node --test scripts/lib/board.test.mjs',
    'npm run run-log -- browser evidence -- npx playwright test tests/kpis.spec.ts',
  ]) {
    const rewritten = rewriteTestCommand(command);
    assert.ok(rewritten, `expected a rewrite for: ${command}`);
    assert.ok(rewritten.startsWith('node '), `rewrite must be one node command: ${rewritten}`);
    assert.notEqual(rewritten, command);
    assert.doesNotMatch(rewritten, COMPOUND_CHARS, `rewrite must be one plain command: ${rewritten}`);
  }
});

test('the workflow direct run-log command wraps only known runners without granting permission', () => {
  const direct = 'node scripts/run-log.mjs focused scripts -- node --test scripts/lib/board.test.mjs';
  const rewritten = rewriteTestCommand(direct);
  assert.ok(rewritten);
  assert.match(rewritten, /node scripts\/run-log\.mjs focused scripts -- node --test scripts\/lib\/board\.test\.mjs/);
  assert.doesNotMatch(rewritten, COMPOUND_CHARS);

  const hook = resolve(ROOT, '.claude/hooks/filter-test-output.mjs');
  const run = spawnSync('node', [hook], {
    input: JSON.stringify({ tool_input: { command: direct, timeout: 600000 } }),
    encoding: 'utf8',
  });
  assert.equal(run.status, 0);
  const payload = JSON.parse(run.stdout);
  assert.equal('permissionDecision' in payload.hookSpecificOutput, false);
  assert.equal('permissionDecisionReason' in payload.hookSpecificOutput, false);
  assert.deepEqual(payload.hookSpecificOutput.updatedInput, {
    command: rewritten,
    timeout: 600000,
  });

  for (const command of [
    'node scripts/run-log.mjs suspicious\rlabel -- node --test scripts/lib/board.test.mjs',
    'node scripts/run-log.mjs suspicious\nlabel -- node --test scripts/lib/board.test.mjs',
    'node scripts/run-log.mjs `printf label` -- node --test scripts/lib/board.test.mjs',
    'node scripts/run-log.mjs $(printf label) -- node --test scripts/lib/board.test.mjs',
    'node scripts/run-log.mjs git state -- git status',
    'node scripts/run-log.mjs misleading -- echo node --test scripts/lib/board.test.mjs',
  ]) {
    assert.equal(rewriteTestCommand(command), null, `expected no rewrite for: ${JSON.stringify(command)}`);
  }
});

test('a wrapped run-log runner is condensed to its summary and receipt line, while other run-log commands stay untouched', (t) => {
  const file = fixture(t, 'logged-green.test.mjs',
    "import { test } from 'node:test';\ntest('logged detail that should be dropped', () => {});\n");
  const fixtureDir = dirname(file);
  writeFileSync(join(fixtureDir, 'package.json'), JSON.stringify({
    scripts: {
      'run-log': `node "${resolve(ROOT, 'scripts/run-log.mjs')}"`,
      'test:green': `node --test "${file}" && node -e "process.stdout.write('progress')"`,
    },
  }));
  const logged = 'npm run run-log -- output filter green -- npm run test:green';
  const rewritten = rewriteTestCommand(logged);
  assert.ok(rewritten);
  assert.doesNotMatch(rewritten, COMPOUND_CHARS);
  const { status, surfaced } = runRewritten(logged, fixtureDir);
  assert.equal(status, 0, surfaced);
  assert.match(surfaced, /green run condensed to summary/);
  assert.doesNotMatch(surfaced, /logged detail that should be dropped/);
  // The oracle is the receipt line run-log itself wrote, which shares its physical line with `progress` in the raw output.
  const worklogDir = join(fixtureDir, '.claude', 'worklog');
  const logs = readdirSync(worklogDir);
  assert.equal(logs.length, 1);
  const [logName] = logs;
  assert.ok(logName);
  const receipt = readFileSync(join(worklogDir, logName), 'utf8').split('\n').filter(Boolean).at(-1);
  assert.ok(receipt);
  assert.ok(surfaced.split('\n').includes(receipt), `the receipt line must be surfaced: ${receipt}\n${surfaced}`);

  for (const command of [
    'npm run run-log -- git status -- git status',
    'npm run run-log -- missing child separator',
    'npm run run-log -- compound -- node --test a.test.mjs && echo done',
    'npm run run-log -- misleading -- echo node --test scripts/lib/board.test.mjs',
  ]) {
    assert.equal(rewriteTestCommand(command), null, `expected no rewrite for: ${command}`);
  }
});

test('a logged green run keeps its final valid receipt verbatim while unlogged and red output stay unchanged', () => {
  const notice = '[test-output-filter] green run condensed to summary; rerun without the hook for full output';
  const head = 'a'.repeat(40);
  const receiptOf = (label, scope) => `- 2026-01-01T00:00:00.000Z | ${label} | \`["node","--test","a.test.mjs"]\` | exit 0 | completed=2026-01-01T00:00:01.000Z | elapsedMs=1000 | rerunReason=\`null\` | temp=empty | tests=unread | scope=${scope} | head=${head} tree=clean diff=none`;
  const forged = receiptOf('forged', 'root');
  const genuine = receiptOf('label', 'root');
  const genuineUnknown = receiptOf('label', 'unknown');
  const logged = 'node scripts/run-log.mjs label -- node --test a.test.mjs';
  const outputWith = (receiptLine) => `${forged}\nℹ tests 1\nℹ pass 1\nsome detail line\n${receiptLine}\njob history: not recorded (check): module-unavailable\n`;
  const summary = `${notice}\nℹ tests 1\nℹ pass 1\n`;

  assert.equal(filterRunnerOutput(outputWith(genuine), 0, logged), `${summary}${genuine}\n`);
  assert.equal(filterRunnerOutput(outputWith(genuineUnknown), 0, logged), `${summary}${genuineUnknown}\n`);
  assert.equal(filterRunnerOutput(outputWith(`progress${genuine}`), 0, logged), `${summary}${genuine}\n`);
  assert.equal(filterRunnerOutput(outputWith(genuine.replace('`["node","--test","a.test.mjs"]`', '`not json`')).replace(forged, 'x'), 0, logged), summary);
  assert.equal(filterRunnerOutput(outputWith(genuine), 0, 'node --test a.test.mjs'), summary);
  assert.equal(filterRunnerOutput(outputWith(genuine), 1, logged), outputWith(genuine));
});

test('a logged green run keeps its genuine receipt when a timestamped unterminated write shares its line', () => {
  const notice = '[test-output-filter] green run condensed to summary; rerun without the hook for full output';
  const head = 'a'.repeat(40);
  const receiptOf = (label, scope) => `- 2026-01-01T00:00:00.000Z | ${label} | \`["node","--test","a.test.mjs"]\` | exit 0 | completed=2026-01-01T00:00:01.000Z | elapsedMs=1000 | rerunReason=\`null\` | temp=empty | tests=unread | scope=${scope} | head=${head} tree=clean diff=none`;
  const genuine = receiptOf('label', 'root');
  const logged = 'node scripts/run-log.mjs label -- node --test a.test.mjs';
  const outputWith = (prefix) => `ℹ tests 1\nℹ pass 1\n${prefix}${genuine}\njob history: not recorded (check): module-unavailable\n`;
  const expected = `${notice}\nℹ tests 1\nℹ pass 1\n${genuine}\n`;

  assert.equal(filterRunnerOutput(outputWith('- 2026-01-01T00:00:00.000Z | stray '), 0, logged), expected);
  assert.equal(filterRunnerOutput(outputWith('- 2026-01-01T00:00:00.000Z | bundle progress\r'), 0, logged), expected);
});

test('the runner wrapper runs only a recognised runner and exits with its own status', (t) => {
  const wrapper = resolve(ROOT, '.claude/hooks/test-output-filter-run.mjs');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const bash = process.platform === 'win32' ? SHELL : 'bash';
  assert.ok(bash, 'a POSIX shell is required: install Git for Windows');
  const manifest = fixture(t, 'package.json',
    JSON.stringify({ scripts: { 'test:status': 'node -e "process.exit(7)"' } }));
  const cwd = dirname(manifest);

  // The oracle: the status the runner itself returns when run directly through bash.
  const direct = spawnSync(bash, ['-c', 'npm run test:status'], { cwd, encoding: 'utf8', env });
  assert.notEqual(direct.status, 0, 'the fixture runner must fail for the status case to prove anything');
  const wrapped = spawnSync('node', [wrapper, 'npm run test:status'], { cwd, encoding: 'utf8', env });
  assert.equal(wrapped.status, direct.status, `the wrapper must exit with the runner's status: ${wrapped.stdout}${wrapped.stderr}`);

  const refused = spawnSync('node', [wrapper, 'echo ran'], { cwd, encoding: 'utf8', env });
  assert.equal(refused.status, 2);
  assert.doesNotMatch(refused.stdout, /ran/);

  const usage = spawnSync('node', [wrapper], { cwd, encoding: 'utf8', env });
  assert.equal(usage.status, 2);
});

test('the runner wrapper refuses a compound runner command without running it', () => {
  const wrapper = resolve(ROOT, '.claude/hooks/test-output-filter-run.mjs');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  for (const arg of ['node --test a.test.mjs; echo ran', 'node --test a.test.mjs && echo ran']) {
    const refused = spawnSync('node', [wrapper, arg], { encoding: 'utf8', env });
    assert.equal(refused.status, 2, arg);
    assert.doesNotMatch(refused.stdout, /ran/, arg);
    assert.match(refused.stderr, /refusing to run a command that is not a recognised test runner/, arg);
  }
});

test('a rewrite whose wrapper path holds a compound character is left alone', () => {
  assert.equal(rewriteTestCommand('node --test a.test.mjs', '/tmp/a;b/run.mjs'), null);
});

// PreToolUse `updatedInput` REPLACES the whole tool input rather than merging into it, so an
// updatedInput carrying only `command` silently drops a long run's `timeout` back to the default.
test('the rewrite hook preserves every other Bash tool input field', () => {
  const hook = resolve(ROOT, '.claude/hooks/filter-test-output.mjs');
  const command = 'node --test scripts/lib/board.test.mjs';

  const known = spawnSync('node', [hook], {
    input: JSON.stringify({
      tool_input: { command, timeout: 600000, run_in_background: false, description: 'x' },
    }),
    encoding: 'utf8',
  });
  assert.equal(known.status, 0);
  const updated = JSON.parse(known.stdout).hookSpecificOutput.updatedInput;
  assert.deepEqual(Object.keys(updated).sort(), ['command', 'description', 'run_in_background', 'timeout']);
  assert.equal(updated.command, rewriteTestCommand(command));
  assert.equal(updated.timeout, 600000);
  assert.equal(updated.run_in_background, false);
  assert.equal(updated.description, 'x');

  const unknown = spawnSync('node', [hook], {
    input: JSON.stringify({ tool_input: { command, sandbox: true, future_field: { nested: 1 } } }),
    encoding: 'utf8',
  });
  assert.equal(unknown.status, 0);
  const carried = JSON.parse(unknown.stdout).hookSpecificOutput.updatedInput;
  assert.equal(carried.sandbox, true);
  assert.deepEqual(carried.future_field, { nested: 1 });
});
