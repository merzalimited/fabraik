// test-output-filter.mjs — the pure logic behind .claude/hooks/filter-test-output.mjs
// (a PreToolUse(Bash) hook). A green test run tells the agent one thing — everything passed —
// but pays hundreds of per-test lines of context for it; a red run is worth every byte. So the
// hook rewrites a test-runner command into one plain command that runs the runner through
// .claude/hooks/test-output-filter-run.mjs, which surfaces the SUMMARY on green (plus a logged
// run's receipt line) and the WHOLE output on red. The runner's exit status is always the authoritative one.
//
// Both halves fail open: an un-rewritten command or an unrecognised summary just keeps today's
// cost, which is never a correctness problem. A dropped failure would be, so red is never touched.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReceiptAnyScope } from './run-receipt.mjs';

// Absolute, so the rewrite resolves from whatever folder the command runs in.
const RUNNER_WRAPPER = resolve(
  dirname(fileURLToPath(import.meta.url)), '..', '..', '.claude', 'hooks', 'test-output-filter-run.mjs',
);

const SUMMARY_NOTICE = '[test-output-filter] green run condensed to summary; rerun without the hook for full output';

// The wrapper runs the command through a shell, so it is only safe on a SIMPLE invocation:
// any operator of the caller's own could bind differently once wrapped.
const COMPOUND = /[\r\n|;&<>`]|\$\(/;

// The runners worth intercepting — the shapes this repo actually runs.
const RUNNERS = [
  /^node\s+--test(\s|$)/,
  /^npx\s+playwright\s+test(\s|$)/,
  /^npm\s+test(\s|$)/,
  /^npm\s+run\s+test:\S+(\s|$)/,
];
const RUN_LOGS = [
  /^npm\s+run\s+run-log\s+--\s+(.+?)\s+--\s+(.+)$/,
  /^node\s+scripts\/run-log\.mjs\s+(.+?)\s+--\s+(.+)$/,
];

const RECEIPT_STARTS = /- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| /g;

const NODE_SUMMARY = /^ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) /;
// Node picks its reporter by environment: a terminal gets the spec reporter's `ℹ` counts, while
// agent shells and CI commonly get the TAP reporter's `# ` counts for the same summary.
const TAP_SUMMARY = /^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) /;
const PLAYWRIGHT_SUMMARY = /^\s*\d+\s+(passed|failed|skipped|flaky|did not run)\b/;

function shellQuote(value) {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

// Returns the trimmed command when it is one simple, recognised test-runner invocation, else null.
export function testRunnerCommand(command) {
  const runner = (command ?? '').trim();
  if (COMPOUND.test(runner)) return null;
  const logged = RUN_LOGS.map((pattern) => runner.match(pattern)).find(Boolean);
  const executable = logged ? logged[2] : runner;
  return RUNNERS.some((pattern) => pattern.test(executable)) ? runner : null;
}

// Returns the rewritten command, or null when the command must run untouched. The rewrite is one
// plain command, so the harness sees no operator of ours; the wrapper owns the capture and the status.
export function rewriteTestCommand(command, wrapper = RUNNER_WRAPPER) {
  const runner = testRunnerCommand(command);
  if (!runner) return null;
  const rewritten = `node ${shellQuote(wrapper)} ${shellQuote(runner)}`;
  return COMPOUND.test(rewritten) ? null : rewritten;
}

// Returns the text to surface for a run that exited with `exitStatus`.
export function filterRunnerOutput(outputText, exitStatus, runner = '') {
  const text = outputText ?? '';
  if (Number(exitStatus) !== 0) return text;
  const lines = text.split('\n');
  const spec = lines.filter((line) => NODE_SUMMARY.test(line) || PLAYWRIGHT_SUMMARY.test(line));
  const summary = spec.length > 0 ? spec : lines.filter((line) => TAP_SUMMARY.test(line));
  // No recognised summary means an unknown reporter, not a run that produced nothing — surfacing
  // a bare notice there would read as "nothing ran".
  if (summary.length === 0) return text;
  const kept = [SUMMARY_NOTICE, ...summary];
  if (RUN_LOGS.some((pattern) => pattern.test(runner))) {
    // Known limit: a process outliving run-log, a non-logger alias spelled like `run-log`, or an npm
    // post-script can print a receipt-shaped line after or instead of the genuine one; the worklog stays the authority.
    // A genuine receipt holds no second receipt start (run-log refuses one in its label and escapes `|` in its other fields), so the
    // rightmost valid start on a line is the genuine one; an earlier unterminated write may share the line.
    const receipt = lines.toReversed()
      .flatMap((line) => [...line.matchAll(RECEIPT_STARTS)].reverse().map((match) => line.slice(match.index)))
      .find((candidate) => parseReceiptAnyScope(candidate));
    if (receipt) kept.push(receipt);
  }
  return `${kept.join('\n')}\n`;
}
