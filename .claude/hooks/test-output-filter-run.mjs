#!/usr/bin/env node
// Runs one recognised test runner and prints what a filtered run should surface (on green, the summary
// plus a logged run's receipt line): argv is exactly
// the runner command. Only invoked from the command rewrite in scripts/lib/test-output-filter.mjs,
// which owns the decision logic; this file is the wire. It refuses anything that is not a
// recognised runner, and it always exits with the runner's own status — a filter that failed must
// still show the raw output.
//
// Recurring cost: one node process + one bash process per intercepted test run (sub-second).
// Removal condition: remove when the agent harness filters runner output natively, or when the
// hook is retired from .claude/settings.json.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { posixShell } from '../../scripts/lib/posix-shell.mjs';
import { filterRunnerOutput, testRunnerCommand } from '../../scripts/lib/test-output-filter.mjs';

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error('usage: test-output-filter-run.mjs <runner command>');
  process.exit(2);
}
const runner = testRunnerCommand(args[0]);
if (!runner) {
  console.error('test-output-filter: refusing to run a command that is not a recognised test runner');
  process.exit(2);
}
// bash, not sh: a runner may use bash quoting such as $'...'. Git for Windows' sh.exe is bash.
const shell = process.platform === 'win32' ? posixShell() : 'bash';
if (!shell) {
  console.error('test-output-filter: no POSIX shell found; the test command did not run');
  process.exit(1);
}

const chunks = [];
const child = spawn(shell, ['-c', `${runner} 2>&1`], { stdio: ['inherit', 'pipe', 'inherit'] });
child.stdout.on('data', (chunk) => chunks.push(chunk));
child.on('error', (err) => {
  console.error(`test-output-filter: could not start the test command (${err.message})`);
  process.exit(1);
});
child.on('close', (code, signal) => {
  const status = signal ? 128 + (constants.signals[signal] ?? 0) : code;
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    process.stdout.write(filterRunnerOutput(raw, status, runner));
  } catch {
    process.stdout.write(raw);
  }
  process.exitCode = status;
});
