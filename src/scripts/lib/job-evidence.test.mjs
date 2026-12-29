// Focused unit tests and subprocess wire proofs for the shared job-evidence command
// (`scripts/job-evidence.mjs`, `scripts/lib/job-evidence.mjs`).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CODEX_NATIVE_CAVEAT,
  EXIT_INVALID,
  EXIT_OK,
  EXIT_OWED,
  buildReviewLine,
  evaluateChecks,
  inspectSeatArtifacts,
  lightModel,
  main,
  parseWorklog,
} from './job-evidence.mjs';
import { approvalReadiness, assessReviewBody, hasPublishedReceipt } from './merge-evidence.mjs';
import { longRealpath } from './factory-sync.mjs';
import { LIGHT_MODELS } from './light-shadow.mjs';
import { main as runLog } from '../run-log.mjs';
import { buildReviewDispatch } from './review-pair.mjs';

const SCRIPT = fileURLToPath(new URL('../job-evidence.mjs', import.meta.url));
const RUN_LOG = fileURLToPath(new URL('../run-log.mjs', import.meta.url));
const LINT_CHECK = { argv: ['npm', 'run', 'lint'] };
const SCRIPT_CHECK = { argv: ['npm', 'run', 'test:scripts'] };
const FIXTURE_CHECKS = [LINT_CHECK, SCRIPT_CHECK];
const TEST_SCRIPTS_CMD = 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"';
const HEAD_A = '1111111111111111111111111111111111111111';
const HEAD_B = '2222222222222222222222222222222222222222';
const BASE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const DONE = 'review delivered in full';

const scratch = mkdtempSync(join(tmpdir(), 'job-evidence-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

function makeReceipt({
  started = '2026-12-01T10:00:00.000Z',
  label = 'check',
  command = ['npm', 'run', 'lint'],
  outcome = 'exit 0',
  completed = '2026-12-01T10:00:01.000Z',
  elapsedMs = 1000,
  rerunReason = /** @type {string | null} */ (null),
  temp = 'empty',
  tests = 'unread',
  scope = 'root',
  head = HEAD_A,
  tree = 'clean',
  diff = 'none',
} = {}) {
  return `- ${started} | ${label} | \`${JSON.stringify(command)}\` | ${outcome} | completed=${completed} | elapsedMs=${elapsedMs} | rerunReason=\`${JSON.stringify(rerunReason)}\` | temp=${temp} | tests=${tests} | scope=${scope} | head=${head} tree=${tree} diff=${diff}`;
}

/**
 * @param {{
 *   seat?: string,
 *   runtime?: 'codex' | 'claude' | 'antigravity',
 *   exitCode?: number | null,
 *   spawnError?: string | null,
 *   valid?: boolean,
 *   cause?: string | null,
 *   threadId?: string | null,
 * }} [options]
 */
function makeOutcome({
  seat = 'reviewer',
  runtime = 'codex',
  exitCode = 0,
  spawnError = null,
  valid = true,
  cause = null,
  threadId = 'th-1',
} = {}) {
  return JSON.stringify({
    seat, runtime, model: null, exitCode, spawnError, valid, cause, threadId,
    launchedAt: '2026-12-01T10:00:00.000Z', exitedAt: '2026-12-01T10:00:05.000Z',
  });
}

// The lane engine a fixture lays out: `scripts/lane.mjs` and every module of `scripts/lib`, tests left out.
const ENGINE_SOURCE = fileURLToPath(new URL('..', import.meta.url));
function copyEngine(dest) {
  mkdirSync(join(dest, 'scripts'), { recursive: true });
  cpSync(join(ENGINE_SOURCE, 'lane.mjs'), join(dest, 'scripts', 'lane.mjs'));
  cpSync(join(ENGINE_SOURCE, 'lib'), join(dest, 'scripts', 'lib'), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
}

/** @param {string} dir @param {Record<string, string>} files */
function writeFiles(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

/**
 * A repository whose fetched main holds the fixture files, the lane engine where `engine` is set and `mainFiles`, and
 * whose job branch adds `branchFiles` in one commit.
 * @param {string} name
 * @param {{ greptile?: boolean, crossFamilyReview?: boolean, reviewSettings?: object, engine?: boolean, mainFiles?: Record<string, string>, branchFiles?: Record<string, string> }} [options]
 */
function makeGitFixture(name, {
  greptile = false, crossFamilyReview = true, reviewSettings = {}, engine = false, mainFiles = {},
  branchFiles = { 'scripts/lib/feature.mjs': 'export const value = 1;\n' },
} = {}) {
  const dir = join(scratch, name);
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, '.agents'), { recursive: true });
  writeFileSync(join(dir, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: 'fixture',
    private: true,
    scripts: {
      lint: 'node -e "process.exit(0)"',
      'test:scripts': TEST_SCRIPTS_CMD,
      'lint:docs': 'node -e "process.exit(0)"',
    },
  }, null, 2));
  const settingsObj = { version: 1, seats: {}, greptile, herdr: false, ...(crossFamilyReview ? { crossFamilyReview: true } : {}), ...reviewSettings };
  writeFileSync(join(dir, '.agents', 'factory-settings.json'), JSON.stringify(settingsObj, null, 2));
  writeFileSync(join(dir, 'scripts', 'lib', 'sample.test.mjs'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('sample passes', () => assert.equal(1, 1));\n");
  if (engine) copyEngine(dir);
  writeFiles(dir, mainFiles);
  const git = (...args) => execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
  git('init', '-b', 'main');
  git('add', '.');
  git('commit', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-b', 'job/1203');
  writeFiles(dir, branchFiles);
  git('add', '.');
  git('commit', '-m', 'branch change');
  const head = git('rev-parse', 'HEAD');
  const base = git('merge-base', 'origin/main', 'HEAD');
  return { dir, git, head, base };
}

/**
 * @param {string} dir
 * @param {{
 *   branch?: string,
 *   attempt?: string,
 *   base: string,
 *   head: string,
 *   issue?: number,
 *   seats?: ('primary' | 'supplemental')[],
 *   primaryFindings?: Record<string, unknown>[],
 *   primaryAdvisory?: Record<string, unknown>[],
 *   supplementalFindings?: Record<string, unknown>[],
 *   supplementalRuntime?: 'antigravity' | 'claude',
 *   supplementalError?: boolean,
 * }} options
 */
function writeValidReviewAttempt(dir, {
  branch = 'job/1203',
  attempt = 'r1',
  base,
  head,
  issue = 1203,
  seats = ['primary', 'supplemental'],
  primaryFindings = [],
  primaryAdvisory = [],
  supplementalFindings = [],
  supplementalRuntime = 'antigravity',
  supplementalError = false,
}) {
  const attemptDir = join(dir, '.claude', 'worklog', `${branch}-cross-review`, attempt);
  const promptLine = `Review frozen base ${base} and head ${head} for issue #${issue}. Inspect \`git diff ${base}...${head}\` and files at ${head}.\n`;

  if (seats.includes('primary')) {
    const primaryDir = join(attemptDir, 'primary');
    mkdirSync(primaryDir, { recursive: true });
    writeFileSync(join(primaryDir, 'prompt.md'), promptLine);
    const primaryVerdict = `${JSON.stringify({ findings: primaryFindings, dismissed: [], advisory: primaryAdvisory, failure_trace: 'Traced primary path.' })}\n\n${DONE}\n`;
    writeFileSync(join(primaryDir, 'review.md'), primaryVerdict);
    writeFileSync(join(primaryDir, 'events.jsonl'), [
      JSON.stringify({ type: 'thread.started', thread_id: 'th-primary-1' }),
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Named Codex seat completed: reviewer (/tmp/child.jsonl)' } }),
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 200, reasoning_output_tokens: 50 } }),
    ].join('\n') + '\n');
    writeFileSync(join(primaryDir, 'outcome.json'), makeOutcome({ seat: 'reviewer', runtime: 'codex', threadId: 'th-primary-1' }));
  }

  if (seats.includes('supplemental')) {
    const supplementalDir = join(attemptDir, 'supplemental');
    mkdirSync(supplementalDir, { recursive: true });
    writeFileSync(join(supplementalDir, 'prompt.md'), promptLine);
    const suppVerdict = `${JSON.stringify({
      findings: supplementalFindings,
      dismissed: [{ candidate: 'The caller passes a blank path', reason: 'The caller validates the path before dispatch' }],
      failure_trace: 'Traced supplemental path.',
    })}\n\n${DONE}\n`;
    if (supplementalError) {
      writeFileSync(join(supplementalDir, 'events.jsonl'), `${JSON.stringify({ event: 'result', result: { status: 'ERROR', error: 'quota exceeded' } })}\n`);
      writeFileSync(join(supplementalDir, 'outcome.json'), makeOutcome({
        seat: 'reviewer-supplemental', runtime: 'antigravity', exitCode: 1, valid: false, cause: 'quota exceeded', threadId: null,
      }));
    } else if (supplementalRuntime === 'antigravity') {
      writeFileSync(join(supplementalDir, 'review.md'), suppVerdict);
      writeFileSync(join(supplementalDir, 'events.jsonl'), [
        JSON.stringify({ event: 'init', conversation_id: 'conv-agy-1' }),
        JSON.stringify({ event: 'result', result: { conversation_id: 'conv-agy-1', status: 'SUCCESS', response: suppVerdict } }),
      ].join('\n') + '\n');
      writeFileSync(join(supplementalDir, 'outcome.json'), makeOutcome({ seat: 'reviewer-supplemental', runtime: 'antigravity', threadId: 'conv-agy-1' }));
    } else if (supplementalRuntime === 'claude') {
      writeFileSync(join(supplementalDir, 'review.md'), suppVerdict);
      writeFileSync(join(supplementalDir, 'result.json'), JSON.stringify({
        session_id: 'sess-claude-1',
        is_error: false,
        result: suppVerdict,
      }));
      writeFileSync(join(supplementalDir, 'outcome.json'), makeOutcome({ seat: 'reviewer-supplemental', runtime: 'claude', threadId: 'sess-claude-1' }));
    }
  }
  return attemptDir;
}

function runCli(cwd, args = [], preload = '', env = process.env) {
  return spawnSync(process.execPath, [...(preload ? ['--require', preload] : []), SCRIPT, ...args], { cwd, encoding: 'utf8', env });
}

test('parseWorklog preserves valid root siblings alongside scope=unknown receipts and prose bullets, and rejects truncated or malformed receipts', () => {
  const r1 = makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'] });
  const nested = makeReceipt({ label: 'nested | scope=unknown | check', command: ['node', '--test', 'a.test.mjs'], scope: 'unknown' });
  const r2 = makeReceipt({ label: 'scripts', command: ['npm', 'run', 'test:scripts'], outcome: 'exit 1' });
  const proseBullet = '- Claim 1 | strict-tdd | Test-order gap settled on proof';
  const ok = parseWorklog(`# Worklog\n\n${proseBullet}\n${r1}\n${nested}\n${r2}\n  reasons: \`[["ERR","boom"]]\`\n`);
  assert.equal(ok.error, null);
  assert.equal(ok.receipts.length, 3);
  assert.equal(ok.receipts[0].scope, 'root');
  assert.equal(ok.receipts[1].scope, 'unknown');
  assert.equal(ok.receipts[1].label, 'nested | scope=unknown | check');
  assert.equal(ok.receipts[2].outcome, 'exit 1');

  const truncated = parseWorklog(`${r1}`);
  assert.match(truncated.error ?? '', /trailing newline/i);

  const corrupt = parseWorklog(`${r1}\n- 2026-12-01T10:00:00.000Z | bad | not-a-receipt\n`);
  assert.match(corrupt.error ?? '', /line 2/i);
});

test('evaluateChecks selects the latest root receipt for a required check over a later subfolder receipt with the same command', () => {
  const at = (n) => ({ started: `2026-12-01T10:0${n}:00.000Z`, completed: `2026-12-01T10:0${n}:01.000Z` });
  const lint = (n, scope, outcome) => makeReceipt({ ...at(n), label: 'lint', command: ['npm', 'run', 'lint'], scope, outcome });
  const scriptsPass = makeReceipt({ ...at(0), label: 'scripts', command: ['npm', 'run', 'test:scripts'] });
  const check = (...lintReceipts) => evaluateChecks({
    receipts: parseWorklog(`${scriptsPass}\n${lintReceipts.join('\n')}\n`).receipts,
    state: { head: HEAD_A, status: '', diff: 'none' },
    requiredChecks: FIXTURE_CHECKS,
    allowDirty: false,
    verifyCarry: () => assert.fail('no carry selected'),
  }).checks;

  const later = check(lint(1, 'root', 'exit 0'), lint(2, 'unknown', 'exit 0'));
  assert.equal(later[0].status, 'reusable');
  assert.equal(later[0].receipt?.scope, 'root');
  assert.equal(later[1].status, 'reusable');
  assert.equal(check(lint(1, 'root', 'exit 0'), lint(2, 'unknown', 'exit 1'))[0].status, 'reusable');

  const only = check(lint(1, 'unknown', 'exit 0'))[0];
  assert.equal(only.status, 'owed');
  assert.match(only.reason, /scope=unknown/);

  const failed = check(lint(1, 'root', 'exit 1'), lint(2, 'unknown', 'exit 0'))[0];
  assert.equal(failed.status, 'owed');
  assert.equal(failed.failed, true);
});

test('evaluateChecks handles clean-head reuse, dirty-tree invalidation, --allow-dirty exact-diff reuse, missing/failed receipts, and commit-on-top lint carry', () => {
  const lintPass = makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head: HEAD_A, tree: 'clean', diff: 'none' });
  const scriptsPass = makeReceipt({ label: 'scripts', command: ['npm', 'run', 'test:scripts'], head: HEAD_A, tree: 'clean', diff: 'none' });
  const parsed = parseWorklog(`${lintPass}\n${scriptsPass}\n`);
  assert.equal(parsed.error, null);

  // Clean-head exact reuse
  const clean = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_A, status: '', diff: 'none' },
    requiredChecks: FIXTURE_CHECKS,
    allowDirty: false,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  assert.equal(clean.owed.length, 0);
  assert.equal(clean.checks.every((c) => c.status === 'reusable'), true);

  // Dirty-tree invalidation (default allowDirty: false)
  const dirtyInvalidated = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_A, status: ' M scripts/lib/job-evidence.mjs', diff: '0123456789abcdef' },
    requiredChecks: FIXTURE_CHECKS,
    allowDirty: false,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  assert.equal(dirtyInvalidated.owed.length, 2);
  for (const check of dirtyInvalidated.owed) assert.match(check.reason, /dirty/i);

  // Dirty-tree exact-diff reuse with allowDirty: true, and invalidation when diff changes
  const dirtyLint = makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head: HEAD_A, tree: 'dirty', diff: '0123456789abcdef' });
  const dirtyParsed = parseWorklog(`${dirtyLint}\n`);
  const dirtyMatch = evaluateChecks({
    receipts: dirtyParsed.receipts,
    state: { head: HEAD_A, status: ' M a.mjs', diff: '0123456789abcdef' },
    requiredChecks: [LINT_CHECK],
    allowDirty: true,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  assert.equal(dirtyMatch.owed.length, 0);

  const dirtyStale = evaluateChecks({
    receipts: dirtyParsed.receipts,
    state: { head: HEAD_A, status: ' M a.mjs', diff: 'fedcba9876543210' },
    requiredChecks: [LINT_CHECK],
    allowDirty: true,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  assert.equal(dirtyStale.owed.length, 1);
  assert.match(dirtyStale.owed[0].reason, /0123456789abcdef.*fedcba9876543210/);

  // Latest receipt failure overrides an earlier pass on the same head
  const lintFail = makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], outcome: 'exit 1', head: HEAD_A, tree: 'clean', diff: 'none' });
  const failedParsed = parseWorklog(`${lintPass}\n${lintFail}\n`);
  const afterFailure = evaluateChecks({
    receipts: failedParsed.receipts,
    state: { head: HEAD_A, status: '', diff: 'none' },
    requiredChecks: FIXTURE_CHECKS,
    allowDirty: false,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  assert.equal(afterFailure.owed.length, 2);
  assert.match(afterFailure.checks[0].reason, /exit 1/);
  assert.match(afterFailure.checks[1].reason, /no receipt/i);

  const lintOnTop = {
    ...LINT_CHECK,
    carry: { kind: /** @type {const} */ ('commit-on-top'), from: HEAD_A, to: HEAD_B, changedPaths: ['fixture-notes.md'] },
  };
  const carried = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_B, status: '', diff: 'none' },
    requiredChecks: [lintOnTop, SCRIPT_CHECK],
    allowDirty: false,
    verifyCarry: () => null,
  });
  assert.equal(carried.checks[0].status, 'reusable');
  assert.equal(carried.checks[0].carriedFrom, HEAD_A);
  assert.deepEqual(carried.checks[0].changedPaths, ['fixture-notes.md']);
  assert.equal(carried.checks[1].status, 'owed');
  assert.match(carried.checks[1].reason, /new head/i);

  // The repository can veto a valid carry. Missing Git proof also leaves it owed.
  const invalidatedCarry = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_B, status: '', diff: 'none' },
    requiredChecks: [{ ...lintOnTop, invalidated: true }],
    allowDirty: false,
    verifyCarry: () => assert.fail('carry was invalidated'),
  });
  assert.equal(invalidatedCarry.checks[0].status, 'owed');
  assert.match(invalidatedCarry.checks[0].reason, /invalidated/);

  const unreadableCarry = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_B, status: '', diff: 'none' },
    requiredChecks: [lintOnTop],
    allowDirty: false,
    verifyCarry: () => 'could not list changed paths for carry',
  });
  assert.equal(unreadableCarry.checks[0].status, 'owed');
  assert.match(unreadableCarry.checks[0].reason, /could not list changed paths/);
});

test('evaluateChecks leaves npm run test:scripts owed when the only suite receipt is npm test', () => {
  const lintPass = makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head: HEAD_A, tree: 'clean', diff: 'none' });
  const npmTestPass = makeReceipt({ label: 'npm test', command: ['npm', 'test'], head: HEAD_A, tree: 'clean', diff: 'none' });
  const parsed = parseWorklog(`${lintPass}\n${npmTestPass}\n`);
  assert.equal(parsed.error, null);

  const result = evaluateChecks({
    receipts: parsed.receipts,
    state: { head: HEAD_A, status: '', diff: 'none' },
    requiredChecks: FIXTURE_CHECKS,
    allowDirty: false,
    verifyCarry: () => assert.fail('no carry selected'),
  });
  const checkFor = (argv) => result.checks.find((c) => JSON.stringify(c.argv) === JSON.stringify(argv));
  assert.equal(checkFor(SCRIPT_CHECK.argv)?.status, 'owed');
  assert.equal(checkFor(LINT_CHECK.argv)?.status, 'reusable');
});

test('inspectSeatArtifacts requires recorded outcome.json exit status, rejects failed exits with well-formed payloads, and marks Codex seats relay-valid', () => {
  const promptText = `Review frozen base ${BASE} and head ${HEAD_A} for issue #1203.\n`;
  // new behaviour: card #440: the parsed verdict carries the advisory array apart from findings.
  const expectedVerdict = {
    findings: [{ file: 'a.txt', line: 2, verdict: 'CONFIRMED', lens: 'correctness', summary: 'a defect', failure_scenario: 'it breaks' }],
    dismissed: [],
    advisory: [{ summary: 'an unlikely edge case', reason: 'no realistic trigger' }],
    failure_trace: 'Checked edge case.',
  };
  const goodReview = `${JSON.stringify(expectedVerdict)}\n${DONE}\n`;

  const codex = inspectSeatArtifacts({
    seat: 'reviewer',
    dir: 'primary',
    promptText,
    reviewText: goodReview,
    eventsText: `${JSON.stringify({ type: 'thread.started', thread_id: 'th-1' })}\n${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Named Codex seat completed: reviewer (/x/child.jsonl)' } })}\n${JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3, reasoning_output_tokens: 1 } })}\n`,
    resultText: null,
    outcomeText: makeOutcome({ seat: 'reviewer', runtime: 'codex', exitCode: 0, valid: true }),
  });
  assert.equal(codex.valid, true);
  assert.equal(codex.runtime, 'codex');
  assert.equal(codex.verificationState, 'relay-valid');
  assert.equal(codex.head, HEAD_A);
  assert.deepEqual(codex.verdict, expectedVerdict);
  assert.deepEqual(codex.usage, { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3, reasoning_output_tokens: 1 });

  const agy = inspectSeatArtifacts({
    seat: 'reviewer-supplemental',
    dir: 'supplemental',
    promptText,
    reviewText: null,
    eventsText: `${JSON.stringify({ event: 'init', conversation_id: 'conv-9' })}\n${JSON.stringify({ event: 'result', result: { conversation_id: 'conv-9', status: 'SUCCESS', response: goodReview } })}\n`,
    resultText: null,
    outcomeText: makeOutcome({ seat: 'reviewer-supplemental', runtime: 'antigravity', exitCode: 0, valid: true, threadId: 'conv-9' }),
  });
  assert.equal(agy.valid, true);
  assert.equal(agy.verificationState, 'valid');
  assert.equal(agy.runtime, 'antigravity');
  assert.equal(agy.threadId, 'conv-9');
  assert.deepEqual(agy.verdict, expectedVerdict);

  const claude = inspectSeatArtifacts({
    seat: 'reviewer',
    dir: 'primary',
    promptText,
    reviewText: null,
    eventsText: null,
    resultText: JSON.stringify({ session_id: 's-9', is_error: false, result: goodReview }),
    outcomeText: makeOutcome({ seat: 'reviewer', runtime: 'claude', exitCode: 0, valid: true, threadId: 's-9' }),
  });
  assert.equal(claude.valid, true);
  assert.equal(claude.runtime, 'claude');
  assert.deepEqual(claude.verdict, expectedVerdict);

  // Well-formed Claude payload with recorded non-zero exit code MUST be rejected even if valid: true
  const failedClaude = inspectSeatArtifacts({
    seat: 'reviewer',
    dir: 'primary',
    promptText,
    reviewText: null,
    eventsText: null,
    resultText: JSON.stringify({ session_id: 's-9', is_error: false, result: goodReview }),
    outcomeText: makeOutcome({ seat: 'reviewer', runtime: 'claude', exitCode: 1, valid: true, cause: null }),
  });
  assert.equal(failedClaude.valid, false);
  assert.match(failedClaude.cause ?? '', /exit status was 1/);

  // Missing outcome.json MUST be rejected (never assumes exit 0)
  const missingOutcome = inspectSeatArtifacts({
    seat: 'reviewer',
    dir: 'primary',
    promptText,
    reviewText: null,
    eventsText: null,
    resultText: JSON.stringify({ session_id: 's-9', is_error: false, result: goodReview }),
    outcomeText: null,
  });
  assert.equal(missingOutcome.valid, false);
  assert.match(missingOutcome.cause ?? '', /missing outcome\.json/i);
});

test('buildReviewLine enforces zero-invention, explicit deduplication, and greptile count invariants', () => {
  assert.equal(
    buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 0, greptile: false }),
    'Review: tier=code rounds=2 raised=0 fixed=0 dismissed=0 deferred=0',
  );
  assert.equal(
    buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 3, findings: [{ id: 'F1', disposition: 'fixed' }, { id: 'F2', disposition: 'fixed' }], raised: 2, greptile: false }),
    'Review: tier=code rounds=2 raised=2 fixed=2 dismissed=0 deferred=0',
  );
  assert.equal(
    buildReviewLine({ tier: 'sign-off', rounds: 3, rawFindings: 2, findings: [{ id: 'F1', disposition: 'fixed' }, { id: 'F2', disposition: 'fixed' }, { id: 'F3', disposition: 'dismissed' }], greptile: true, greptileRounds: 1, greptileRaised: 1, greptileTrue: 1 }),
    'Review: tier=sign-off rounds=3 raised=3 fixed=2 dismissed=1 deferred=0 greptile_rounds=1 greptile_raised=1 greptile_true=1',
  );

  // Never invents counts when findings exist without explicit dispositions
  assert.throws(() => buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 2, greptile: false }), /disposition|--fixed/i);
  // Rejects silent undercounting when dispositions < recorded findings without explicit --raised
  assert.throws(() => buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 3, findings: [{ id: 'F1', disposition: 'fixed' }], greptile: false }), /--raised/i);
  // Rejects inconsistent totals
  assert.throws(() => buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 2, findings: [{ id: 'F1', disposition: 'fixed' }], raised: 2, greptile: false }), /equal/i);
  // Rejects partial greptile flags and excess raised when greptileRaised > 0
  assert.throws(() => buildReviewLine({ tier: 'sign-off', rounds: 3, rawFindings: 0, greptile: true, greptileRounds: 1 }), /together/i);
  assert.throws(() => buildReviewLine({ tier: 'sign-off', rounds: 3, rawFindings: 1, findings: [{ id: 'F1', disposition: 'fixed' }, { id: 'F2', disposition: 'fixed' }, { id: 'F3', disposition: 'fixed' }], greptile: true, greptileRounds: 1, greptileRaised: 1, greptileTrue: 1 }), /exceeds/i);
  // Rejects greptile flags when add-on is off
  assert.throws(() => buildReviewLine({ tier: 'code', rounds: 2, rawFindings: 0, greptile: false, greptileRounds: 1 }), /greptile/i);
});

test('evidence-only rendering preserves readable receipts without claiming review', () => {
  const { dir, head } = makeGitFixture('evidence-only');
  const log = join(dir, '.claude', 'worklog', 'job_1203.md');
  const lint = makeReceipt({ label: 'lint', head });
  const scripts = makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head });
  mkdirSync(join(dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(log, `${lint}\n${scripts}\n`);

  const selected = ['--publish-receipt', '1', '--publish-receipt', '2'];
  const evidence = runFixtureCli(dir, ['--render-evidence', ...selected]);
  assert.equal(evidence.status, 0, evidence.stderr);
  assert.equal(evidence.stdout.match(/^## Evidence$/gm)?.length, 1);
  assert.doesNotMatch(evidence.stdout, /^(?:## Review\b|Review:)|<summary>Review findings<\/summary>/m);
  assert.equal(hasPublishedReceipt(evidence.stdout), true);

  const full = runFixtureCli(dir, ['--render', ...selected]);
  assert.equal(full.status, 3, full.stderr);
  assert.equal(full.stdout, '');
  assert.match(full.stderr, /review/i);

  const missingSelection = runFixtureCli(dir, ['--render-evidence', '--publish-receipt', '1']);
  assert.equal(missingSelection.status, 3, missingSelection.stderr);
  assert.equal(missingSelection.stdout, '');

  writeFileSync(log, `${lint}\n- 2026-12-01T10:00:00.000Z | broken | bad\n`);
  const corrupt = runFixtureCli(dir, ['--render-evidence', ...selected]);
  assert.equal(corrupt.status, 2, corrupt.stderr);
  assert.equal(corrupt.stdout, '');
});

test('ANTI-REGRESSION: unreadable default worklog cannot pass or render with no checks', () => {
  const { dir, git } = makeGitFixture('unreadable-worklog');
  const worklogDir = join(git('rev-parse', '--show-toplevel'), '.claude', 'worklog');
  const worklog = join(worklogDir, 'job_1203.md');
  mkdirSync(worklogDir, { recursive: true });
  writeFileSync(worklog, '');

  const observerDir = mkdtempSync(join(scratch, 'deny-worklog-'));
  const preload = join(observerDir, 'deny.cjs');
  const marker = join(observerDir, 'denied');
  writeFileSync(marker, '');
  writeFileSync(preload, `
const fs = require('node:fs');
const worklog = ${JSON.stringify(worklog)};
for (const method of ['existsSync', 'statSync', 'accessSync', 'openSync', 'readFileSync']) {
  const original = fs[method];
  fs[method] = (file, ...args) => {
    if (file !== worklog) return original(file, ...args);
    fs.appendFileSync(${JSON.stringify(marker)}, process.argv[2] + '\\n');
    if (method === 'existsSync') return false;
    throw Object.assign(new Error('EACCES: permission denied, ' + method + ' ' + file), { code: 'EACCES' });
  };
}
require('node:module').syncBuiltinESMExports();
`);

  const checks = runCli(dir, ['--checks-only', '--no-checks'], preload);
  const evidence = runCli(dir, ['--render-evidence', '--no-checks'], preload);
  const denied = new Set(readFileSync(marker, 'utf8').trim().split('\n'));
  assert.deepEqual(denied, new Set(['--checks-only', '--render-evidence']), 'both commands must encounter the denied worklog');
  assert.deepEqual([checks.status, evidence.status], [EXIT_INVALID, EXIT_INVALID],
    `Unreadable worklog: checks-only exited ${checks.status} and Evidence rendering exited ${evidence.status}. Both must exit 2.`);
  for (const result of [checks, evidence]) {
    assert.match(result.stderr, /worklog.*unreadable|unreadable.*worklog/i);
    assert.match(result.stderr, /job_1203\.md/);
    assert.equal(result.stdout, '');
  }
});

// new behaviour: only the declared release-update `check` receipt at the current clean head leaves the unresolved failures.
test('evaluateChecks accepts only the declared release-update check receipt at the current clean head', () => {
  const DRIFT = 'drift: healthy; no action needed';
  const CHECK = ['node', '/dist/scripts/fabraik.mjs', 'check'];
  const clean = { head: HEAD_A, status: '', diff: 'none' };
  const evaluate = (lines, { receipt = 1, state = clean, allowDirty = false, declare = true } = {}) => evaluateChecks({
    receipts: parseWorklog(`${lines.join('\n')}\n`).receipts,
    state,
    requiredChecks: [],
    allowDirty,
    verifyCarry: () => assert.fail('no carry selected'),
    ...(declare ? { releaseCheck: { receipt, drift: DRIFT, isRepositoryRoot: (d) => d === '.' } } : {}),
  });
  const labels = (result) => result.otherFailed.map(({ label }) => label);
  const assertAccepted = (lines, options) => {
    const result = evaluate(lines, options);
    assert.deepEqual(result.otherFailed, []);
    assert.equal(result.releaseAccepted?.line, 1);
  };
  const assertHeld = (lines, options) => {
    const result = evaluate(lines, options);
    assert.deepEqual(labels(result), ['fabraik check']);
    assert.equal(result.releaseAccepted, null);
  };
  const receipt = (overrides = {}) => makeReceipt({ label: 'fabraik check', command: CHECK, outcome: 'exit 1', ...overrides });

  assertAccepted([receipt()]);
  assertAccepted([receipt({ command: [...CHECK, '--target', '.'], outcome: 'exit 4' })]);

  assertHeld([receipt({ outcome: 'exit 2' })]);
  assertHeld([receipt({ command: ['node', '/dist/scripts/fabraik.mjs', 'update'] })]);
  assertHeld([receipt({ command: [...CHECK, '--target', '/elsewhere'] })]);
  assertHeld([receipt({ command: [...CHECK, '--from', 'v1'] })]);
  assertHeld([receipt({ command: ['bash', '/dist/scripts/fabraik.mjs', 'check'] })]);
  assertHeld([receipt({ command: ['node', '/dist/xscripts/fabraik.mjs', 'check'] })]);
  assertHeld([receipt({ command: ['node', '/dist/scripts/fabraik.mjs.bak', 'check'] })]);
  assertHeld([receipt({ command: [...CHECK, '--target', '.', 'extra'] })]);
  assertHeld([receipt({ command: [...CHECK, '--from', '.'] })]);
  assertHeld([receipt()], { receipt: 2 });
  assertHeld([receipt()], { declare: false });
  // A receipt outside the current root state never reaches the failure list, and is never accepted.
  for (const stale of [receipt({ scope: 'unknown' }), receipt({ head: HEAD_B })]) {
    const result = evaluate([stale]);
    assert.deepEqual(result.otherFailed, []);
    assert.equal(result.releaseAccepted, null);
  }
  assertHeld(
    [receipt({ tree: 'dirty', diff: '0123456789abcdef' })],
    { allowDirty: true, state: { head: HEAD_A, status: ' M a.mjs', diff: '0123456789abcdef' } },
  );
  assertHeld([receipt(), receipt({ started: '2026-12-01T10:01:00.000Z', completed: '2026-12-01T10:01:01.000Z' })]);

  const unrelated = makeReceipt({ label: 'unrelated failure', command: ['node', 'other-check.mjs'], outcome: 'exit 1' });
  const beside = evaluate([receipt(), unrelated]);
  assert.deepEqual(labels(beside), ['unrelated failure']);
  assert.equal(beside.releaseAccepted?.line, 1);
});

test('rendered Evidence and Review Markdown retains mutation-red proof receipts, preserves authored slots, and passes assessReviewBody', () => {
  const { dir, base, head } = makeGitFixture('markdown-publication');
  const focusedArgv = ['node', '--test', 'scripts/lib/sample.test.mjs'];
  const priorPass = makeReceipt({ label: 'prior baseline', command: focusedArgv, head: base });
  const priorRed = makeReceipt({ label: 'prior mutation red', command: focusedArgv, outcome: 'exit 1', head: base, tree: 'dirty', diff: 'aaaa1111bbbb2222' });
  const priorRestored = makeReceipt({ label: 'prior mutation restored', command: focusedArgv, head: base });
  const lintPass = makeReceipt({ label: 'lint', head });
  const scriptsPass = makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head });
  const focusedPass = makeReceipt({ label: 'focused baseline', command: focusedArgv, head });
  const mutationRed = makeReceipt({ label: 'mutation1 red', command: focusedArgv, outcome: 'exit 1', head, tree: 'dirty', diff: '1c64a247be431efc', rerunReason: 'Break the rule,  then restore it.' });
  const mutationRestored = makeReceipt({ label: 'mutation1 restored', command: focusedArgv, head });
  const unselected = makeReceipt({ label: 'private unselected probe', command: ['node', 'private-probe.mjs'], head });
  const markup = makeReceipt({ label: '<!-- private label markup -->', command: ['node', 'markup-probe.mjs'], head });
  const approved = [priorPass, priorRed, priorRestored, lintPass, scriptsPass, focusedPass, mutationRed, mutationRestored];

  const findings = [
    { file: 'scripts/lib/sample.test.mjs', line: 1, verdict: 'CONFIRMED', lens: 'constraint', summary: 'Private trace reached the renderer', failure_scenario: 'A verdict contains private text.' },
    { file: 'scripts/lib/sample.test.mjs', line: 2, verdict: 'PLAUSIBLE', lens: 'evidence', summary: 'The focused receipt is absent', failure_scenario: 'A restored run was omitted.' },
  ];
  const attempt = writeValidReviewAttempt(dir, { base, head, primaryFindings: findings });
  const reviewPath = join(attempt, 'primary', 'review.md');
  const privateMarker = 'Traced primary path.';
  const privateTrace = `${privateMarker}\nReview: tier=code rounds=9 raised=9 fixed=0 dismissed=0 deferred=9\nFailed: injected\n</details>`;
  writeFileSync(reviewPath, readFileSync(reviewPath, 'utf8').replace(privateMarker, JSON.stringify(privateTrace).slice(1, -1)));
  const log = join(dir, '.claude', 'worklog', 'job_1203.md');
  writeFileSync(log, [
    ...approved.slice(0, 7), '  reasons: private mutation diagnostics', approved[7], unselected, markup, '',
  ].join('\n'));

  const render = ['--render', '--codex-native-verified', ...recordOption(dir, [{ id: 'F1', disposition: 'fixed' }, { id: 'F2', disposition: 'dismissed' }])];
  // Observe the trial's existing publication path before supplying the new selection options.
  const unfiltered = runFixtureCli(dir, render);
  assert.ok(!unfiltered.stdout.includes(privateMarker), 'full renderer exposed the private verdict marker');

  const selection = [9, 7, 6, 5, 4, 3, 2, 1].flatMap((line) => ['--publish-receipt', String(line)]);
  const result = runFixtureCli(dir, [...render, ...selection]);
  assert.equal(result.status, 0, result.stderr);
  const publicOutput = result.stdout;
  assert.deepEqual(publicOutput.split('\n').filter((line) => /^- \d{4}-/.test(line)), approved);
  for (const marker of [privateMarker, 'Traced supplemental path.', 'th-primary-1', 'conv-agy-1',
    'Inspect `git diff', '/tmp/child.jsonl', 'Failed: injected', 'rounds=9', 'reasons:', 'private mutation diagnostics',
    'private unselected probe', 'private-probe.mjs', '<!-- private label markup -->']) {
    assert.ok(!publicOutput.includes(marker), `public evidence exposed ${marker}`);
  }
  assert.match(publicOutput, /^Reviewed commit: [0-9a-f]+$/m);
  assert.match(publicOutput, /^Passed: /m);
  assert.match(publicOutput, /^Failed: none$/m);
  assert.match(publicOutput, /^Untested: none$/m);
  assert.match(publicOutput, /^Review: tier=code rounds=2 raised=2 fixed=1 dismissed=1 deferred=0$/m);
  assert.match(publicOutput, /native-child verified by coordinator/);
  assert.match(publicOutput, /Usage, attempt r1, Codex reviewer launcher turn:/);

  const invalid = runFixtureCli(dir, [...render, ...selection, '--publish-receipt', '11']);
  assert.equal(invalid.status, 2, invalid.stderr);
  assert.equal(invalid.stdout, '');

  const compose = (output) => {
    const [evidence, review] = output.split('\n## Review\n');
    return [
      '## Summary\n\nTest change.\n\nCloses #1203',
      '## Not done\n\nNothing',
      '## Merge Danger\n\nUndo: easy because local.\nReach: narrow because local.',
      evidence
        .replace('\nPassed:', '\n- **Before:** The renderer quoted private content.\n  **After:** Selected evidence is readable.\n\nPassed:')
        .replace('Carried from: none\n', [
          '| Claim | Construction mode | Focused test | Discrimination proof | Result |',
          '|---|---|---|---|---|',
          '| Receipt privacy | strict-tdd | publication | mutation red and restored green | passed |',
          `Carried from: ${base} -> ${HEAD_A} -> ${head}`,
          'Changed paths: rebase range-diff all equal and no check-path overlap; commit on top changed fixture-notes.md.',
          'Carried receipts: npm run lint',
          '',
        ].join('\n')),
      '<details>\n\n<summary>Decision card</summary>\n\nPassed: Publication check.\nFailed: none\nUntested: none\n\n</details>',
      `## Review\n${review.replace('</details>', [
        '- Fixed: Private trace reached the renderer.',
        '- Dismissed: The focused receipt is absent. Both receipt triplets are present.',
        'Plan review: The selection boundary and recovery oracle were approved.',
        '</details>',
      ].join('\n'))}`,
    ].join('\n\n');
  };

  const body = compose(publicOutput);
  assert.match(body, /^- \*\*Before:\*\* The renderer quoted private content\.$/m);
  assert.match(body, /^  \*\*After:\*\* Selected evidence is readable\.$/m);
  assert.ok(body.includes('| Receipt privacy | strict-tdd | publication | mutation red and restored green | passed |'));
  assert.ok(body.includes(`Carried from: ${base} -> ${HEAD_A} -> ${head}`));
  assert.match(body, /^Changed paths: rebase range-diff all equal and no check-path overlap; commit on top changed fixture-notes\.md\.$/m);
  assert.match(body, /^Carried receipts: npm run lint$/m);
  assert.match(body, /^- Fixed: Private trace reached the renderer\.$/m);
  assert.match(body, /^- Dismissed: The focused receipt is absent\. Both receipt triplets are present\.$/m);
  assert.match(body, /^Plan review: The selection boundary and recovery oracle were approved\.$/m);
  assert.ok(body.includes('<summary>Decision card</summary>\n\nPassed: Publication check.\nFailed: none\nUntested: none'));
  assert.deepEqual(assessReviewBody(body, []).reasons, ['screenshot']);
  assert.deepEqual(assessReviewBody(body, ['screenshot-1.png']).reasons, []);

  const nonVisual = runFixtureCli(dir, [...render, ...selection, '--no-visual-change']);
  assert.equal(nonVisual.status, 0, nonVisual.stderr);
  const nonVisualBody = compose(nonVisual.stdout);
  assert.deepEqual(assessReviewBody(nonVisualBody, []).reasons, []);
  assert.deepEqual(assessReviewBody(nonVisualBody.replace('Failed: none', 'Failed: Unresolved focused failure.'), []).reasons, ['check']);
});

test('configured checks match exact argv and reject invalid policy', () => {
  const { dir, git } = makeGitFixture('configured-checks');
  git('rm', 'package.json');
  git('commit', '-m', 'Remove package scripts');
  const head = git('rev-parse', 'HEAD');
  const argv = [process.execPath, '-e', '0', 'fixture-extra'];
  execFileSync(process.execPath, [RUN_LOG, 'configured check', '--', ...argv], { cwd: dir, encoding: 'utf8' });
  const worklog = join(dir, '.claude', 'worklog', 'job_1203.md');
  const passingLog = readFileSync(worklog, 'utf8');

  const inspect = (record) => runCli(dir, ['--checks-only', '--check', JSON.stringify(record)]);
  const exact = inspect({ argv });
  assert.equal(exact.status, EXIT_OK, exact.stderr);

  assert.equal(inspect({ argv: [process.execPath, '-e', '0'] }).status, EXIT_OWED);
  assert.equal(inspect({ argv, invalidated: true }).status, EXIT_OWED);

  const featurePath = join(dir, 'scripts', 'lib', 'feature.mjs');
  writeFileSync(featurePath, 'export const value = 2;\n');
  assert.equal(inspect({ argv }).status, EXIT_OWED);
  writeFileSync(featurePath, 'export const value = 1;\n');

  for (const record of [{ argv: [] }, { argv: [process.execPath, 0] }, { argv, unexpected: true }]) {
    assert.equal(inspect(record).status, EXIT_INVALID, JSON.stringify(record));
  }
  assert.equal(runCli(dir, ['--checks-only', '--check', '{']).status, EXIT_INVALID);
  const check = ['--check', JSON.stringify({ argv })];
  assert.equal(runCli(dir, ['--checks-only', ...check, ...check]).status, EXIT_INVALID);
  assert.equal(runCli(dir, ['--checks-only']).status, EXIT_INVALID);
  assert.equal(runCli(dir, ['--checks-only', '--no-checks', ...check]).status, EXIT_INVALID);
  assert.equal(runCli(dir, ['--checks-only', '--no-checks']).status, EXIT_OK);

  const later = new Date().toISOString();
  const failure = makeReceipt({ label: 'configured failure', command: argv, outcome: 'exit 1', head, started: later, completed: later });
  writeFileSync(worklog, passingLog + failure + '\n');
  assert.equal(inspect({ argv }).status, EXIT_OWED);
});

test('configured carry binds the receipt to the current head and changed paths', () => {
  const { dir, git, head: from } = makeGitFixture('configured-carry');
  const argv = [process.execPath, '-e', '0', 'fixture-extra'];
  execFileSync(process.execPath, [RUN_LOG, 'configured carry', '--', ...argv], { cwd: dir, encoding: 'utf8' });
  const worklog = join(dir, '.claude', 'worklog', 'job_1203.md');
  const passingLog = readFileSync(worklog, 'utf8');

  writeFileSync(join(dir, 'fixture-notes.md'), '# Fixture notes\n');
  writeFileSync(join(dir, 'fixture-log.txt'), 'Fixture log\n');
  git('add', 'fixture-notes.md', 'fixture-log.txt');
  git('commit', '-m', 'Add fixture notes and log');
  const oldTop = git('rev-parse', 'HEAD');
  const changedPaths = ['fixture-notes.md', 'fixture-log.txt'];
  const inspect = (carry) => runCli(dir, ['--checks-only', '--check', JSON.stringify({ argv, carry })]);
  const commitOnTop = inspect({ kind: 'commit-on-top', from, to: oldTop, changedPaths });
  assert.equal(commitOnTop.status, EXIT_OK, commitOnTop.stderr);

  git('checkout', 'main');
  writeFileSync(join(dir, 'fixture-base.txt'), 'New base content\n');
  git('add', 'fixture-base.txt');
  git('commit', '-m', 'Advance the base');
  git('branch', '-m', 'job/1203', 'fixture-old-lineage');
  git('checkout', '-b', 'job/1203', from);
  git('rebase', 'main');
  const via = git('rev-parse', 'HEAD');
  assert.equal(inspect({ kind: 'rebase', from, to: via }).status, EXIT_OK);
  assert.equal(inspect({ kind: 'rebase', from, to: oldTop }).status, EXIT_OWED);

  git('cherry-pick', oldTop);
  const to = git('rev-parse', 'HEAD');
  const rebaseThenCommit = { kind: 'rebase-then-commit', from, via, to, changedPaths };
  assert.equal(inspect(rebaseThenCommit).status, EXIT_OK);
  assert.equal(inspect({ ...rebaseThenCommit, changedPaths: ['fixture-notes.md'] }).status, EXIT_OWED);
  // Both tips have the same feature, notes and log. The base file is the entire diff, so only ancestry can reject this via.
  assert.equal(inspect({ ...rebaseThenCommit, via: oldTop, changedPaths: ['fixture-base.txt'] }).status, EXIT_OWED);

  const later = new Date().toISOString();
  const failure = makeReceipt({ label: 'configured carry failure', command: argv, outcome: 'exit 1', head: from, started: later, completed: later });
  writeFileSync(worklog, passingLog + failure + '\n');
  assert.equal(inspect(rebaseThenCommit).status, EXIT_OWED);
});

function checkArgs(checks) {
  return checks.flatMap((record) => ['--check', JSON.stringify(record)]);
}

const FIXTURE_PUBLISH_ARGS = ['--publish-receipt', '1', '--publish-receipt', '2'];

function runFixtureCli(cwd, args = [], preload = '') {
  return runCli(cwd, [...checkArgs(FIXTURE_CHECKS), ...args], preload);
}

test('subprocess wire proof: exit codes 3/0/2, read-only index and object store, dirty-render refusal, and unresolved-failure hold', () => {
  const { dir, head, base } = makeGitFixture('wire-proof');

  // 1. Fresh worktree with no worklog: exit 3 (checks owed)
  const fresh = runFixtureCli(dir, ['--checks-only']);
  assert.equal(fresh.status, EXIT_OWED, fresh.stderr);
  assert.match(fresh.stdout, /npm run lint: owed/i);
  assert.match(fresh.stdout, /npm run test:scripts: owed/i);

  // 2. Log real lint + test:scripts receipts via run-log.mjs
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'lint', '--', 'npm', 'run', 'lint'], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'scripts', '--', 'npm', 'run', 'test:scripts'], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(runFixtureCli(dir, ['--checks-only']).status, EXIT_OK);

  // Without review-pair artifacts, full check exits 3 and --render fails loudly with exit 3 and empty stdout
  const reviewOwed = runFixtureCli(dir, []);
  assert.equal(reviewOwed.status, EXIT_OWED, reviewOwed.stderr);
  assert.match(reviewOwed.stdout, /review: owed/i);

  const renderMissing = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS]);
  assert.equal(renderMissing.status, EXIT_OWED);
  assert.equal(renderMissing.stdout, '');
  assert.match(renderMissing.stderr, /review/i);

  const staleAttempt = writeValidReviewAttempt(dir, { base, head: base, attempt: 'r0' });
  const inspectReview = (args) => {
    /** @type {string[]} */ const out = [];
    /** @type {string[]} */ const err = [];
    const status = main([...checkArgs(FIXTURE_CHECKS), '--format', 'json', ...args], {
      cwd: dir,
      output: { log: (line) => out.push(line), error: (line) => err.push(line) },
    });
    return { status, stdout: out.join('\n'), stderr: err.join('\n') };
  };
  const selectStale = ['--review-attempt', 'r0'];
  const staleReason = new RegExp(`attempt "r0" reviewed head ${base.slice(0, 9)}, not current head ${head.slice(0, 9)}$`);
  for (const args of [[], selectStale]) {
    const { status, stdout, stderr } = inspectReview(args);
    assert.equal(status, EXIT_OWED, stderr);
    const { review } = JSON.parse(stdout);
    assert.match(review.reason, staleReason);
    assert.deepEqual(review.seats, []);
  }

  const supplementalPrompt = join(staleAttempt, 'supplemental', 'prompt.md');
  writeFileSync(supplementalPrompt, readFileSync(supplementalPrompt, 'utf8').replace(`and head ${base}`, `and head ${head}`));
  const mixed = inspectReview(selectStale);
  assert.equal(mixed.status, EXIT_INVALID);
  assert.match(mixed.stderr, /seats disagree on reviewed head/);
  rmSync(staleAttempt, { recursive: true });

  // 3. Add valid review-pair artifacts -> Codex relay-valid stays owed (exit 3) until --codex-native-verified!
  // existing behaviour: card #440: an advisory entry never counts in the review line.
  writeValidReviewAttempt(dir, { base, head, primaryAdvisory: [{ summary: 'an unlikely edge case', reason: 'no realistic trigger' }] });
  const codexPending = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS, '--no-visual-change']);
  assert.equal(codexPending.status, EXIT_OWED);
  assert.equal(codexPending.stdout, '');
  assert.match(codexPending.stderr, /--codex-native-verified/);
  const pendingText = runFixtureCli(dir, []);
  assert.equal(pendingText.status, EXIT_OWED);
  assert.ok(pendingText.stdout.includes(CODEX_NATIVE_CAVEAT));

  const fullOk = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS, '--no-visual-change', '--codex-native-verified']);
  assert.equal(fullOk.status, EXIT_OK, fullOk.stderr);
  assert.match(fullOk.stdout, /^## Evidence$/m);
  assert.match(fullOk.stdout, /^no visual change$/m);
  assert.match(fullOk.stdout, /^Review: tier=code rounds=2 raised=0 fixed=0 dismissed=0 deferred=0$/m);

  const json1 = runFixtureCli(dir, ['--format', 'json', '--codex-native-verified']);
  const json2 = runFixtureCli(dir, ['--format', 'json', '--codex-native-verified']);
  assert.equal(json1.status, EXIT_OK);
  assert.equal(json1.stdout, json2.stdout, 'repeated invocations must be deterministic');

  // 4. Read-only guarantee: touch tracked file mtime and verify .git/index bytes + object count stay identical!
  const featurePath = join(dir, 'scripts', 'lib', 'feature.mjs');
  const future = new Date(Date.now() + 60_000);
  utimesSync(featurePath, future, future);
  const indexBefore = readFileSync(join(dir, '.git', 'index'));
  const objectsBefore = execFileSync('git', ['count-objects'], { cwd: dir, encoding: 'utf8' });
  assert.equal(runFixtureCli(dir, ['--checks-only']).status, EXIT_OK);
  assert.deepEqual(readFileSync(join(dir, '.git', 'index')), indexBefore, 'job-evidence must not rewrite .git/index');
  assert.equal(execFileSync('git', ['count-objects'], { cwd: dir, encoding: 'utf8' }), objectsBefore);

  // 5. Dirty working tree invalidates clean receipts (exit 3), still writes zero objects or index changes,
  // and --allow-dirty --render is refused with exit 2 even when dirty receipts exist.
  writeFileSync(featurePath, 'export const value = 2;\n');
  const indexBeforeDirty = readFileSync(join(dir, '.git', 'index'));
  const objectsBeforeDirty = execFileSync('git', ['count-objects'], { cwd: dir, encoding: 'utf8' });
  const dirty = runFixtureCli(dir, ['--checks-only']);
  assert.equal(dirty.status, EXIT_OWED);
  assert.match(dirty.stdout, /dirty/i);
  assert.deepEqual(readFileSync(join(dir, '.git', 'index')), indexBeforeDirty);
  assert.equal(execFileSync('git', ['count-objects'], { cwd: dir, encoding: 'utf8' }), objectsBeforeDirty);

  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'dirty lint', '--', 'npm', 'run', 'lint'], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'dirty scripts', '--', 'npm', 'run', 'test:scripts'], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(runFixtureCli(dir, ['--checks-only', '--allow-dirty']).status, EXIT_OK);
  const dirtyRender = runFixtureCli(dir, ['--allow-dirty', '--render']);
  assert.equal(dirtyRender.status, EXIT_INVALID);
  assert.match(dirtyRender.stderr, /clean tree/i);
  // Default mode with --allow-dirty on a dirty tree refuses to combine dirty checks with clean review (exit 3)
  assert.equal(runFixtureCli(dir, ['--allow-dirty']).status, EXIT_OWED);

  // 6. Invalid arguments, duplicate --review-attempt, and corrupt worklog exit 2
  assert.equal(runFixtureCli(dir, ['--bogus']).status, EXIT_INVALID);
  assert.equal(runFixtureCli(dir, ['--review-attempt', 'r1', '--review-attempt', 'r1']).status, EXIT_INVALID);

  const worklogPath = join(dir, '.claude', 'worklog', 'job_1203.md');
  writeFileSync(worklogPath, `${readFileSync(worklogPath, 'utf8')}- 2026-12-01T10:00:00.000Z | broken | bad\n`);
  const corrupt = runFixtureCli(dir, ['--checks-only']);
  assert.equal(corrupt.status, EXIT_INVALID);
  assert.match(corrupt.stderr, /malformed receipt/i);
});

// new behaviour: a declared release-update check receipt converges and renders; before it, the CLI rejects the option
test('subprocess wire proof: a declared release-update check receipt converges and renders on the Failed line with its drift line', () => {
  const { dir, head } = makeGitFixture('release-check');
  mkdirSync(join(dir, '.claude', 'worklog'), { recursive: true });
  const worklogPath = join(dir, '.claude', 'worklog', 'job_1203.md');
  const writeCheck = (target, receiptHead = head) => writeFileSync(worklogPath, `${makeReceipt({ label: 'fabraik check', command: ['node', '/dist/scripts/fabraik.mjs', 'check', '--target', target], outcome: 'exit 1', head: receiptHead })}\n`);
  const declaration = JSON.stringify({ receipt: 1, drift: 'drift: healthy; no action needed' });
  const declared = (args) => runCli(dir, ['--no-checks', '--release-check', declaration, ...args]);
  writeCheck('.');

  const undeclared = runCli(dir, ['--checks-only', '--no-checks']);
  assert.equal(undeclared.status, EXIT_OWED, undeclared.stderr);
  assert.match(undeclared.stdout, /unresolved failure \(fabraik check\)/);

  mkdirSync(join(scratch, 'other-target'), { recursive: true });
  writeCheck(join(scratch, 'other-target'));
  assert.equal(declared(['--checks-only']).status, EXIT_OWED);
  writeCheck('.');

  writeCheck('.', 'f'.repeat(40));
  const stale = declared(['--checks-only']);
  assert.equal(stale.status, EXIT_OWED, stale.stdout + stale.stderr);
  assert.ok(stale.stdout.split('\n').includes('unmatched release check: line 1 is no accepted fabraik check receipt at the current clean head'), stale.stdout);
  const staleRender = declared(['--render-evidence', '--publish-receipt', '1']);
  assert.equal(staleRender.status, EXIT_OWED, staleRender.stdout + staleRender.stderr);
  assert.match(staleRender.stderr, /unmatched release check: line 1/);
  const staleJson = declared(['--checks-only', '--format', 'json']);
  assert.equal(staleJson.status, EXIT_OWED, staleJson.stdout + staleJson.stderr);
  assert.equal(JSON.parse(staleJson.stdout).releaseUnmatched, 'unmatched release check: line 1 is no accepted fabraik check receipt at the current clean head');
  writeCheck('.');

  const wrongDrift = runCli(dir, ['--checks-only', '--no-checks', '--release-check', JSON.stringify({ receipt: 1, drift: 'drift: 1 finding' })]);
  assert.equal(wrongDrift.status, EXIT_INVALID);

  const extraKey = runCli(dir, ['--checks-only', '--no-checks', '--release-check', JSON.stringify({ receipt: 1, drift: 'drift: healthy; no action needed', extra: true })]);
  assert.equal(extraKey.status, EXIT_INVALID);

  const accepted = declared(['--checks-only']);
  assert.equal(accepted.status, EXIT_OK, accepted.stderr);
  assert.ok(accepted.stdout.split('\n').includes('accepted failure (fabraik check): exit 1 for node /dist/scripts/fabraik.mjs check --target .; release-update rule, drift: healthy; no action needed'), accepted.stdout);

  const json = JSON.parse(declared(['--checks-only', '--format', 'json']).stdout);
  assert.equal(json.acceptedFailures[0].drift, 'drift: healthy; no action needed');
  assert.equal(json.acceptedFailures[0].label, 'fabraik check');
  assert.deepEqual(json.unresolvedFailures, []);
  assert.equal(json.releaseUnmatched, null);

  const unselected = declared(['--render-evidence']);
  assert.equal(unselected.status, EXIT_OWED);
  assert.match(unselected.stderr + unselected.stdout, /--publish-receipt 1/);

  const rendered = declared(['--render-evidence', '--publish-receipt', '1']);
  assert.equal(rendered.status, EXIT_OK, rendered.stderr);
  assert.ok(rendered.stdout.split('\n').includes('Failed: `fabraik check`: `node /dist/scripts/fabraik.mjs check --target .` exit 1, accepted by the release-update rule; drift line `drift: healthy; no action needed`'), rendered.stdout);
  assert.match(rendered.stdout, /Passed: none/);
  assert.doesNotMatch(rendered.stdout, /Failed: none/);
});

const sha256 = (/** @type {string | Buffer} */ bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Rewrites a relay Codex seat folder that `writeValidReviewAttempt` wrote as natively verified for `role`: its events
 * carry a native launcher thread and the role's child path, and its outcome a version 1 proof binding the folder's files
 * to `attempt` and the checkout `dir`. `saveProof` saves the outcome with another proof.
 * @param {string} seatDir @param {{ attempt: string, dir: string, role?: string, model?: string }} options
 */
function verifyNatively(seatDir, { attempt, dir, role = 'reviewer', model = 'gpt-6.2-sol' }) {
  const launcherThreadId = '019a0000-0000-7000-8000-000000000001';
  const agentPath = `/root/${role.replace('-', '_')}`;
  const eventsPath = join(seatDir, 'events.jsonl');
  const events = readFileSync(eventsPath, 'utf8')
    .replace('th-primary-1', launcherThreadId)
    .replace('completed: reviewer (/tmp/child.jsonl)', `completed: ${role} (${agentPath})`);
  writeFileSync(eventsPath, events);

  const promptPath = join(seatDir, 'prompt.md');
  const prompt = readFileSync(promptPath, 'utf8');
  const reviewPath = join(seatDir, 'review.md');
  const review = readFileSync(reviewPath);
  const nativeProof = {
    version: 1, attempt, physicalCwd: longRealpath(dir), launcherThreadId, childThreadId: '019a0000-0000-7000-8000-000000000002',
    agentPath, role, model, effort: 'high',
    reviewSha256: sha256(review), promptSha256: sha256(prompt), eventsSha256: sha256(events),
  };
  const outcomePath = join(seatDir, 'outcome.json');
  const outcome = { ...JSON.parse(makeOutcome({ seat: role, threadId: launcherThreadId })), model, nativeVerification: 'verified' };
  const saveProof = (proof) => writeFileSync(outcomePath, JSON.stringify({ ...outcome, nativeProof: proof }));
  saveProof(nativeProof);
  return { promptPath, prompt, eventsPath, events, reviewPath, review, nativeProof, saveProof };
}

function makeNativeProofFixture(name) {
  const { dir, git, head, base } = makeGitFixture(name);
  const attempt = 'r1';
  const attemptDir = writeValidReviewAttempt(dir, { attempt, base, head });
  const primaryDir = join(attemptDir, 'primary');
  writeFileSync(join(dir, '.claude', 'worklog', 'job_1203.md'), [
    makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head }),
    makeReceipt({ label: 'scripts', command: ['npm', 'run', 'test:scripts'], head }),
  ].join('\n') + '\n');
  const promptPath = join(primaryDir, 'prompt.md');
  writeFileSync(promptPath, `${readFileSync(promptPath, 'utf8')}Inspect failure A.\n`);
  return { dir, git, head, attemptDir, ...verifyNatively(primaryDir, { attempt, dir }) };
}

test('subprocess wire proof: accepts bound Codex native proof and refuses corrupt proof', () => {
  const { dir, reviewPath, review, nativeProof, saveProof } = makeNativeProofFixture('native-proof');
  const bound = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS]);
  const legacyArgs = ['--render', ...FIXTURE_PUBLISH_ARGS, '--codex-native-verified'];
  writeFileSync(reviewPath, review.toString('utf8').replace('Traced primary path.', 'Traced a different path.'));
  const refusals = [{ result: runFixtureCli(dir, legacyArgs), cause: /digest|sha-?256/i }];
  writeFileSync(reviewPath, review);

  for (const { proof, cause } of [
    { proof: { ...nativeProof, launcherThreadId: '019a0000-0000-7000-8000-000000000003' }, cause: /launcher/i },
    { proof: { ...nativeProof, version: 2 }, cause: /version/i },
  ]) {
    saveProof(proof);
    refusals.push({ result: runFixtureCli(dir, legacyArgs), cause });
    saveProof(nativeProof);
  }

  assert.equal(bound.status, EXIT_OK, bound.stderr);
  for (const { result, cause } of refusals) {
    assert.equal(result.status, EXIT_INVALID, result.stderr);
    assert.match(result.stderr, /r1\/reviewer\b/);
    assert.match(result.stderr, cause);
  }
});

// new behaviour: the CLI verifies the saved named review against its exact input and reservation.
test('subprocess wire proof: binds named Codex proof to its reservation, prompt and events', async (t) => {
  const { dir, git, head, attemptDir, promptPath, prompt, eventsPath, events, nativeProof, saveProof } =
    makeNativeProofFixture('named-proof-binding');
  const runAttempt = (attempt = nativeProof.attempt, checkout = dir) =>
    runFixtureCli(checkout, ['--render', ...FIXTURE_PUBLISH_ARGS, '--codex-native-verified', '--review-attempt', attempt]);
  const original = runAttempt();
  assert.equal(original.status, EXIT_OK, original.stderr);

  await t.test('rejects a same-input bundle under another reservation', () => {
    cpSync(attemptDir, join(attemptDir, '..', 'r2'), { recursive: true });
    const refused = runAttempt('r2');
    assert.equal(refused.status, EXIT_INVALID, 'a complete named review was credited to another attempt');
    assert.match(refused.stderr, /r2\/reviewer\b.*invalid native Codex proof.*(?:attempt|reservation)/i);
  });

  await t.test('rejects the same named review bundle under the same reservation in another physical checkout', () => {
    const copied = join(scratch, 'copied-named-codex-checkout');
    cpSync(dir, copied, { recursive: true });
    assert.notEqual(longRealpath(copied), nativeProof.physicalCwd);
    assert.equal(git('-C', copied, 'rev-parse', 'HEAD'), head);
    assert.equal(git('-C', copied, 'status', '--porcelain'), '', 'the copied checkout must be clean');
    const refused = runAttempt(nativeProof.attempt, copied);
    assert.equal(refused.status, EXIT_INVALID, 'the named review was credited to a different physical checkout');
    assert.match(refused.stderr, /r1\/reviewer\b.*invalid native Codex proof.*checkout/i);
  });

  for (const { label, path, originalBytes, changedBytes, filename } of [
    { label: 'frozen prompt', path: promptPath, originalBytes: prompt,
      changedBytes: prompt.replace('failure A.', 'failure B.'), filename: /prompt\.md/i },
    { label: 'event stream', path: eventsPath, originalBytes: events,
      changedBytes: events.replace('"input_tokens":1000', '"input_tokens":1001'), filename: /events\.jsonl/i },
  ]) {
    await t.test(`rejects a changed ${label} with the original proof digest`, () => {
      writeFileSync(path, changedBytes);
      const refused = runAttempt();
      writeFileSync(path, originalBytes);
      assert.equal(refused.status, EXIT_INVALID, `the named review was accepted with a changed ${label}`);
      assert.match(refused.stderr, /r1\/reviewer\b.*invalid native Codex proof/i);
      assert.match(refused.stderr, filename);
    });
  }

  for (const { field, cause } of [
    { field: 'attempt', cause: /attempt|reservation/i },
    { field: 'physicalCwd', cause: /physicalCwd|checkout/i },
    { field: 'promptSha256', cause: /prompt/i },
    { field: 'eventsSha256', cause: /events/i },
  ]) {
    await t.test(`rejects a named proof missing ${field}`, () => {
      saveProof({ ...nativeProof, [field]: undefined });
      const refused = runAttempt();
      saveProof(nativeProof);
      assert.equal(refused.status, EXIT_INVALID, `a named review was accepted without ${field}`);
      assert.match(refused.stderr, /r1\/reviewer\b.*invalid native Codex proof/i);
      assert.match(refused.stderr, cause);
    });
  }
});

// new behaviour: the CLI verifies standalone review evidence and reports a recorded native refusal.
test('subprocess wire proof: checks exact standalone Codex review attempt', async (t) => {
  const { dir, git, head, base } = makeGitFixture('direct-codex-proof');
  const attempt = 'r1';
  const transplantedAttempt = 'r2';
  const attemptDir = writeValidReviewAttempt(dir, { attempt, base, head });
  writeFileSync(join(dir, '.claude', 'worklog', 'job_1203.md'), [
    makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head }),
    makeReceipt({ label: 'scripts', command: ['npm', 'run', 'test:scripts'], head }),
  ].join('\n') + '\n');

  const primaryDir = join(attemptDir, 'primary');
  const threadId = '01a2310c-04e8-7000-8000-000000000005'; // 1,796,119,201,000 ms
  const role = 'reviewer';
  const model = 'gpt-6.2-sol';
  const effort = 'high';
  const transport = 'herdr-direct';
  const review = `{"findings":[],"dismissed":[],"failure_trace":"Traced direct primary path."}\n\n${DONE}`;
  const startupWarning = 'ordinary startup warning';
  /** @type {{ type: string, [field: string]: unknown }[]} */
  const eventRows = [
    { type: 'thread.started', thread_id: threadId },
    { type: 'item.completed', item: { id: 'item_0', type: 'error', message: startupWarning } },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: review } },
    { type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 200 } },
  ];
  const events = eventRows.map((event) => JSON.stringify(event)).join('\n') + '\n';
  const terminalIdentity = {
    address: 't2', parent: 't1', name: 'reviewer-r1', created_ms: 1_796_119_200_000,
    cwd: longRealpath(dir), labels: { 'fabraik.review-attempt': attempt },
  };
  const start = { ...terminalIdentity, state: 'live', finished_ms: null, reason: null, exit_code: null, signal: null };
  const finish = {
    ...terminalIdentity, state: 'finished', finished_ms: terminalIdentity.created_ms + 5_000,
    reason: 'exited', exit_code: 0, signal: null,
  };
  const terminal = JSON.stringify({ start, finish });
  const prompt = readFileSync(join(primaryDir, 'prompt.md'), 'utf8');
  const reviewPath = join(primaryDir, 'review.md');
  const eventsPath = join(primaryDir, 'events.jsonl');
  const terminalPath = join(primaryDir, 'terminal.json');
  const outcomePath = join(primaryDir, 'outcome.json');
  writeFileSync(reviewPath, review);
  writeFileSync(eventsPath, events);
  writeFileSync(terminalPath, terminal);
  const nativeProof = {
    version: 2, transport, attempt, threadId, role, model, effort,
    reviewSha256: sha256(review), promptSha256: sha256(prompt),
    eventsSha256: sha256(events), terminalSha256: sha256(terminal),
  };
  const outcome = {
    ...JSON.parse(makeOutcome({ seat: role, threadId })), model, effort, transport, nativeVerification: 'verified',
    launchedAt: new Date(start.created_ms).toISOString(), exitedAt: new Date(finish.finished_ms).toISOString(),
  };
  const writeProof = (proofChanges = {}, outcomeChanges = {}) => writeFileSync(outcomePath, JSON.stringify({
    ...outcome, ...outcomeChanges, nativeProof: { ...nativeProof, ...proofChanges },
  }));
  writeProof();
  cpSync(attemptDir, join(attemptDir, '..', transplantedAttempt), { recursive: true });

  const args = ['--format', 'json', '--review-attempt', attempt];
  const accepted = runFixtureCli(dir, args);
  assert.equal(accepted.status, EXIT_OK, accepted.stderr);
  const { review: acceptedReview } = JSON.parse(accepted.stdout);
  assert.equal(acceptedReview.codexNativeVerificationPending, false);
  const seatAttribution = (seats) => seats.map(({ attempt, seat, runtime, verificationState, threadId }) => (
    { attempt, seat, runtime, verificationState, threadId }
  ));
  const originalSeats = [
    { attempt, seat: role, runtime: 'codex', verificationState: 'valid', threadId },
    { attempt, seat: 'reviewer-supplemental', runtime: 'antigravity', verificationState: 'valid', threadId: 'conv-agy-1' },
  ];
  assert.deepEqual(seatAttribution(acceptedReview.seats), originalSeats);

  await t.test('accepts an in-turn reconnect notice followed by successful completion', () => {
    const recoveredEvents = eventRows.toSpliced(3, 0, { type: 'error', message: 'Reconnecting... 1/5' })
      .map((event) => JSON.stringify(event)).join('\n') + '\n';
    writeFileSync(eventsPath, recoveredEvents);
    writeProof({ eventsSha256: sha256(recoveredEvents) });
    try {
      const recovered = runFixtureCli(dir, args);
      assert.equal(recovered.status, EXIT_OK, recovered.stderr);
      assert.deepEqual(JSON.parse(recovered.stdout).review.seats, acceptedReview.seats);
    } finally {
      writeFileSync(eventsPath, events);
      writeProof();
    }
  });

  const malformedEvents = Buffer.from(events);
  malformedEvents[malformedEvents.indexOf(startupWarning)] = 0xff;
  const reroutedEvents = eventRows.toSpliced(3, 0, {
    type: 'item.completed',
    item: { id: 'item_1', type: 'error', message: `model rerouted: ${model} -> gpt-6.3-astra (HighRiskCyberActivity)` },
  }).map((event) => JSON.stringify(event)).join('\n') + '\n';
  const failedEvents = eventRows.toSpliced(-1, 1, { type: 'turn.failed', error: { message: 'Synthetic turn failure' } })
    .map((event) => JSON.stringify(event)).join('\n') + '\n';
  for (const { label, path, original, changed, digest, cause } of [
    { label: 'different final message', path: reviewPath, original: review,
      changed: review.replace('Traced direct primary path.', 'Independently forged review trace.'),
      digest: 'reviewSha256', cause: /final standalone message differs from review\.md/i },
    { label: 'nonzero terminal exit', path: terminalPath, original: terminal,
      changed: JSON.stringify({ start, finish: { ...finish, exit_code: 1 } }),
      digest: 'terminalSha256', cause: /terminal\.json does not show the same terminal exiting successfully/i },
    { label: 'terminal completion before creation', path: terminalPath, original: terminal,
      changed: JSON.stringify({ start, finish: { ...finish, finished_ms: start.created_ms - 1 } }),
      digest: 'terminalSha256', cause: /terminal\.json/i },
    { label: 'missing terminal completion time', path: terminalPath, original: terminal,
      changed: JSON.stringify({ start, finish: { ...finish, finished_ms: undefined } }),
      digest: 'terminalSha256', cause: /terminal\.json/i },
    { label: 'invalid UTF-8 inside an event message', path: eventsPath, original: events,
      changed: malformedEvents, digest: 'eventsSha256', cause: /events.*(?:UTF-?8|JSON Lines)/i },
    { label: 'typed model reroute notice', path: eventsPath, original: events,
      changed: reroutedEvents, digest: 'eventsSha256', cause: /rerout/i },
    { label: 'failed turn', path: eventsPath, original: events,
      changed: failedEvents, digest: 'eventsSha256', cause: /failed|successful standalone turn/i },
  ]) {
    await t.test(`rejects ${label}`, () => {
      writeFileSync(path, changed);
      writeProof({ [digest]: sha256(changed) });
      const refused = runFixtureCli(dir, args);
      writeFileSync(path, original);
      writeProof();
      assert.equal(refused.status, EXIT_INVALID, `the standalone review was accepted with ${label}`);
      assert.match(refused.stderr, /r1\/reviewer\b.*invalid standalone Codex proof/i);
      assert.match(refused.stderr, cause);
    });
  }

  await t.test('rejects a native thread created outside the exact terminal interval', () => {
    const outsideThread = '01a2310c-4f20-7000-8000-000000000005'; // 1,796,119,220,000 ms
    const outsideEvents = events.replace(threadId, outsideThread);
    writeFileSync(eventsPath, outsideEvents);
    writeProof({ threadId: outsideThread, eventsSha256: sha256(outsideEvents) }, { threadId: outsideThread });
    try {
      const refused = runFixtureCli(dir, args);
      assert.equal(refused.status, EXIT_INVALID, 'the standalone review accepted a thread created outside its terminal interval');
      assert.match(refused.stderr, /r1\/reviewer\b.*thread.*(?:interval|terminal)/i);
    } finally {
      writeFileSync(eventsPath, events);
      writeProof();
    }
  });

  for (const field of ['transport', 'effort']) {
    await t.test(`rejects missing outer standalone ${field}`, () => {
      writeProof({}, { [field]: undefined });
      try {
        const refused = runFixtureCli(dir, args);
        assert.equal(refused.status, EXIT_INVALID, `the standalone review accepted missing outer ${field}`);
        assert.match(refused.stderr, new RegExp(`r1/reviewer\\b.*${field}`, 'i'));
      } finally {
        writeProof();
      }
    });
  }

  // existing behaviour: a valid herdr-direct supplemental proof is credited beside the primary.
  await t.test('accepts a valid herdr-direct supplemental proof', () => {
    const seat = 'reviewer-supplemental';
    const supplementalDir = join(attemptDir, 'supplemental');
    const supplementalThread = '01a2310c-04e8-7000-8000-000000000006';
    const supplementalEvents = events.replace(threadId, supplementalThread);
    const supplementalIdentity = { address: 't4', name: 'reviewer-supplemental-r1' };
    const supplementalTerminal = JSON.stringify({ start: { ...start, ...supplementalIdentity },
      finish: { ...finish, ...supplementalIdentity } });
    const artifacts = {
      'review.md': review, 'events.jsonl': supplementalEvents, 'terminal.json': supplementalTerminal,
      'outcome.json': JSON.stringify({ ...outcome, seat, threadId: supplementalThread,
        nativeProof: { ...nativeProof, role: seat, threadId: supplementalThread,
          promptSha256: sha256(readFileSync(join(supplementalDir, 'prompt.md'))),
          eventsSha256: sha256(supplementalEvents), terminalSha256: sha256(supplementalTerminal) } }),
    };
    const previous = Object.keys(artifacts).map((file) => ({
      path: join(supplementalDir, file), bytes: file === 'terminal.json' ? null : readFileSync(join(supplementalDir, file)),
    }));
    try {
      for (const [file, bytes] of Object.entries(artifacts)) writeFileSync(join(supplementalDir, file), bytes);
      const run = runFixtureCli(dir, args);
      assert.equal(run.status, EXIT_OK, run.stderr);
      assert.deepEqual(seatAttribution(JSON.parse(run.stdout).review.seats), [
        originalSeats[0],
        { attempt, seat, runtime: 'codex', verificationState: 'valid', threadId: supplementalThread },
      ]);
    } finally {
      for (const { path, bytes } of previous) {
        if (bytes === null) rmSync(path, { force: true });
        else writeFileSync(path, bytes);
      }
    }
  });

  await t.test('rejects a supplemental version-2 bundle without the outer transport', () => {
    const seat = 'reviewer-supplemental';
    const supplementalDir = join(attemptDir, 'supplemental');
    const supplementalPrompt = readFileSync(join(supplementalDir, 'prompt.md'));
    const supplementalThread = '01a2310c-04e8-7000-8000-000000000006';
    const supplementalEvents = events.replace(threadId, supplementalThread);
    const supplementalIdentity = { address: 't4', name: 'reviewer-supplemental-r1' };
    const supplementalTerminal = JSON.stringify({ start: { ...start, ...supplementalIdentity },
      finish: { ...finish, ...supplementalIdentity } });
    const artifacts = {
      'review.md': review, 'events.jsonl': supplementalEvents, 'terminal.json': supplementalTerminal,
      'outcome.json': JSON.stringify({ ...outcome, seat, threadId: supplementalThread, transport: undefined,
        nativeProof: { ...nativeProof, role: seat, threadId: supplementalThread, promptSha256: sha256(supplementalPrompt),
          eventsSha256: sha256(supplementalEvents), terminalSha256: sha256(supplementalTerminal) } }),
    };
    const previous = Object.keys(artifacts).map((file) => ({
      path: join(supplementalDir, file), bytes: file === 'terminal.json' ? null : readFileSync(join(supplementalDir, file)),
    }));
    try {
      for (const [file, bytes] of Object.entries(artifacts)) writeFileSync(join(supplementalDir, file), bytes);
      const refused = runFixtureCli(dir, args);
      assert.equal(refused.status, EXIT_INVALID, 'the supplemental reviewer received standalone credit without an outer transport');
      assert.match(refused.stderr, /r1\/reviewer-supplemental\b.*(?:transport|primary|role|seat)/i);
    } finally {
      for (const { path, bytes } of previous) {
        if (bytes === null) rmSync(path, { force: true });
        else writeFileSync(path, bytes);
      }
    }
  });

  // new behaviour: a supplemental Codex seat run directly (no terminal) is bound to the checkout by its proof.
  const directSeat = 'reviewer-supplemental';
  const directThread = '01a2310c-04e8-7000-8000-000000000007'; // 1,796,119,201,000 ms
  /** Writes a direct-exec supplemental bundle, runs the CLI, restores the bundle and returns the run. */
  const runDirectSupplemental = ({ thread = directThread, proofChanges = {}, outcomeChanges = {} } = {}) => {
    const supplementalDir = join(attemptDir, 'supplemental');
    const directEvents = events.replace(threadId, thread);
    const artifacts = {
      'review.md': review, 'events.jsonl': directEvents,
      'outcome.json': JSON.stringify({ ...outcome, seat: directSeat, threadId: thread, transport: 'direct-exec',
        nativeProof: {
          version: 2, transport: 'direct-exec', attempt, threadId: thread, role: directSeat, model, effort,
          physicalCwd: longRealpath(dir), reviewSha256: sha256(review),
          promptSha256: sha256(readFileSync(join(supplementalDir, 'prompt.md'))), eventsSha256: sha256(directEvents),
          ...proofChanges,
        }, ...outcomeChanges }),
    };
    const previous = Object.keys(artifacts).map((file) => ({ path: join(supplementalDir, file), bytes: readFileSync(join(supplementalDir, file)) }));
    try {
      for (const [file, bytes] of Object.entries(artifacts)) writeFileSync(join(supplementalDir, file), bytes);
      return runFixtureCli(dir, args);
    } finally {
      for (const { path, bytes } of previous) writeFileSync(path, bytes);
    }
  };
  const acceptedDirectSupplemental = () => {
    const run = runDirectSupplemental();
    assert.equal(run.status, EXIT_OK, `baseline direct-exec supplemental bundle was refused: ${run.stderr}`);
    return run;
  };

  await t.test('accepts a supplemental direct-exec bundle bound to the checkout without terminal.json', () => {
    const run = acceptedDirectSupplemental();
    const seats = JSON.parse(run.stdout).review.seats;
    assert.deepEqual(seatAttribution(seats), [
      originalSeats[0],
      { attempt, seat: directSeat, runtime: 'codex', verificationState: 'valid', threadId: directThread },
    ]);
  });

  await t.test('rejects a direct-exec thread minted outside the launch interval', () => {
    acceptedDirectSupplemental();
    for (const [label, minted] of [
      ['before', '01a2310b-04e8-7000-8000-000000000008'],
      ['after', '01a2310c-4f20-7000-8000-000000000008'],
    ]) {
      const refused = runDirectSupplemental({ thread: minted });
      assert.equal(refused.status, EXIT_INVALID, `a direct-exec thread minted ${label} the launch was accepted`);
      assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
    }
  });

  await t.test('rejects a direct-exec proof bound to another physical checkout', () => {
    acceptedDirectSupplemental();
    const copied = join(scratch, 'copied-direct-exec-checkout');
    cpSync(dir, copied, { recursive: true });
    assert.equal(git('-C', copied, 'status', '--porcelain'), '', 'the copied checkout must be clean');
    const refused = runDirectSupplemental({ proofChanges: { physicalCwd: longRealpath(copied) } });
    assert.equal(refused.status, EXIT_INVALID, 'the direct-exec review was credited to a different physical checkout');
    assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
  });

  await t.test('rejects a transport and proof mismatch', () => {
    acceptedDirectSupplemental();
    for (const [label, proofChanges, outcomeChanges] of [
      ['proof herdr-direct under outer direct-exec', { transport: 'herdr-direct' }, {}],
      ['outer herdr-direct over a direct-exec proof', {}, { transport: 'herdr-direct' }],
    ]) {
      const refused = runDirectSupplemental({ proofChanges, outcomeChanges });
      assert.equal(refused.status, EXIT_INVALID, `a transport mismatch was accepted: ${label}`);
      assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
    }
  });

  // new behaviour: an outer standalone transport outside the two known values is refused for each Codex seat.
  await t.test('rejects a consistent unknown standalone transport on the primary reviewer', () => {
    assert.equal(runFixtureCli(dir, args).status, EXIT_OK, 'baseline herdr-direct primary bundle was refused');
    try {
      writeProof({ transport: 'unknown-transport' }, { transport: 'unknown-transport' });
      const refused = runFixtureCli(dir, args);
      assert.equal(refused.status, EXIT_INVALID, 'the primary reviewer was credited with a consistent unknown standalone transport');
      assert.match(refused.stderr, /r1\/reviewer\b/i);
    } finally {
      writeProof();
    }
  });

  await t.test('rejects a consistent unknown standalone transport on the supplemental reviewer', () => {
    acceptedDirectSupplemental();
    const refused = runDirectSupplemental({
      proofChanges: { transport: 'unknown-transport' }, outcomeChanges: { transport: 'unknown-transport' },
    });
    assert.equal(refused.status, EXIT_INVALID, 'the supplemental reviewer was credited with a consistent unknown standalone transport');
    assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
  });

  // new behaviour: a direct-exec proof must name its physical checkout, a UUIDv7 thread and a parseable launch interval.
  await t.test('rejects a direct-exec proof with no physicalCwd', () => {
    acceptedDirectSupplemental();
    const refused = runDirectSupplemental({ proofChanges: { physicalCwd: undefined } });
    assert.equal(refused.status, EXIT_INVALID, 'a direct-exec review without its physical checkout was accepted');
    assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
  });

  await t.test('rejects a direct-exec thread that is not a UUIDv7', () => {
    acceptedDirectSupplemental();
    const refused = runDirectSupplemental({ thread: '01a2310c-04e8-4000-8000-000000000007' }); // UUIDv4 layout
    assert.equal(refused.status, EXIT_INVALID, 'a direct-exec thread that is not a UUIDv7 was accepted');
    assert.match(refused.stderr, /r1\/reviewer-supplemental\b.*standalone thread ID is not a standard UUIDv7/i);
  });

  for (const [field, value, label] of /** @type {const} */ ([
    ['launchedAt', undefined, 'missing'],
    ['launchedAt', 'not-a-time', 'unparseable'],
    ['exitedAt', undefined, 'missing'],
    ['exitedAt', 'not-a-time', 'unparseable'],
  ])) {
    await t.test(`rejects a direct-exec outcome with ${label} ${field}`, () => {
      acceptedDirectSupplemental();
      const refused = runDirectSupplemental({ outcomeChanges: { [field]: value } });
      assert.equal(refused.status, EXIT_INVALID, `a direct-exec outcome with ${label} ${field} was accepted`);
      assert.match(refused.stderr, /r1\/reviewer-supplemental\b/i);
    });
  }

  // new behaviour: launchedAt and exitedAt must be the runner's toISOString strings; the seat alone is refused.
  for (const [label, bounds] of /** @type {const} */ ([
    ['numeric', { launchedAt: 2026, exitedAt: 2027 }],
    ['object', { launchedAt: { toString: 1 }, exitedAt: { toString: 1 } }],
    // Date.parse rolls November 31 over to December 1, so a bound that does not round-trip is not a real date.
    ['calendar-invalid', { launchedAt: '2026-11-31T10:00:00.000Z', exitedAt: '2026-11-31T10:00:05.000Z' }],
    ['out-of-range', { launchedAt: '2026-13-01T00:00:00.000Z', exitedAt: '2026-13-01T00:00:05.000Z' }],
  ])) {
    await t.test(`rejects a direct-exec outcome with ${label} launch bounds and still credits the valid seat`, () => {
      acceptedDirectSupplemental();
      const refused = runDirectSupplemental({ outcomeChanges: bounds });
      assert.equal(refused.status, EXIT_INVALID, `a direct-exec outcome with ${label} launch bounds was accepted`);
      assert.match(refused.stderr, /r1\/reviewer-supplemental\b.*outcome\.json lacks the launch interval/i);
      assert.doesNotMatch(refused.stderr, /r1\/reviewer\b(?!-)/, 'the valid primary seat was refused with the supplemental one');
    });
  }

  // new behaviour: the launch and exit instants are inclusive bounds of the direct-exec interval.
  await t.test('accepts a direct-exec thread created at exactly launchedAt', () => {
    const atLaunch = '01a2310c-0100-7000-8000-000000000009'; // 2026-12-01T10:00:00.000Z
    const run = runDirectSupplemental({ thread: atLaunch });
    assert.equal(run.status, EXIT_OK, run.stderr);
    assert.deepEqual(seatAttribution(JSON.parse(run.stdout).review.seats), [
      originalSeats[0],
      { attempt, seat: directSeat, runtime: 'codex', verificationState: 'valid', threadId: atLaunch },
    ]);
  });

  await t.test('accepts a direct-exec thread created at exactly exitedAt', () => {
    const atExit = '01a2310c-1488-7000-8000-000000000009'; // 2026-12-01T10:00:05.000Z
    const run = runDirectSupplemental({ thread: atExit });
    assert.equal(run.status, EXIT_OK, run.stderr);
    assert.deepEqual(seatAttribution(JSON.parse(run.stdout).review.seats), [
      originalSeats[0],
      { attempt, seat: directSeat, runtime: 'codex', verificationState: 'valid', threadId: atExit },
    ]);
  });

  // new behaviour: a herdr-direct primary is bound to a UUIDv7 thread and to the exact terminal.json bytes its proof digests.
  await t.test('rejects a herdr-direct thread that is not a UUIDv7', () => {
    assert.equal(runFixtureCli(dir, args).status, EXIT_OK, 'baseline herdr-direct primary bundle was refused');
    const nonV7 = '01a2310c-04e8-4000-8000-000000000005'; // UUIDv4 layout
    const nonV7Events = events.replace(threadId, nonV7);
    writeFileSync(eventsPath, nonV7Events);
    try {
      writeProof({ threadId: nonV7, eventsSha256: sha256(nonV7Events) }, { threadId: nonV7 });
      const refused = runFixtureCli(dir, args);
      assert.equal(refused.status, EXIT_INVALID, 'a herdr-direct thread that is not a UUIDv7 was accepted');
      assert.match(refused.stderr, /r1\/reviewer\b.*standalone thread ID is not a standard UUIDv7/i);
    } finally {
      writeFileSync(eventsPath, events);
      writeProof();
    }
  });

  await t.test('rejects a herdr-direct terminal.json whose bytes differ from its proof digest', () => {
    assert.equal(runFixtureCli(dir, args).status, EXIT_OK, 'baseline herdr-direct primary bundle was refused');
    try {
      writeFileSync(terminalPath, `${terminal}\n`);
      const refused = runFixtureCli(dir, args);
      assert.equal(refused.status, EXIT_INVALID, 'a herdr-direct terminal.json with bytes outside its proof digest was accepted');
      assert.match(refused.stderr, /r1\/reviewer\b/i);
    } finally {
      writeFileSync(terminalPath, terminal);
      writeProof();
    }
  });

  await t.test('rejects a copied standalone reservation', () => {
    const refused = runFixtureCli(dir, ['--format', 'json', '--review-attempt', transplantedAttempt]);
    assert.equal(refused.status, EXIT_INVALID, refused.stderr);
    assert.match(refused.stderr, /r2\/reviewer\b.*\b(?:attempt|reservation)\b.*\b(?:mismatch|does not match)\b/i);
  });

  await t.test('rejects a complete standalone bundle at another physical checkout', () => {
    const copied = join(scratch, 'copied-direct-codex-checkout');
    cpSync(dir, copied, { recursive: true });
    assert.equal(git('-C', copied, 'rev-parse', 'HEAD'), head);
    assert.equal(git('-C', copied, 'status', '--porcelain'), '', 'the copied checkout must be clean');
    const refused = runFixtureCli(copied, args);
    assert.equal(refused.status, EXIT_INVALID, 'the standalone review was credited to a different physical checkout');
    assert.match(refused.stderr, /r1\/reviewer\b.*invalid standalone Codex proof.*(?:terminal|checkout)/i);
  });

  await t.test('keeps foreign saved standalone artifacts unopened', { skip: process.platform !== 'linux' }, async (t) => {
    const observerDir = mkdtempSync(join(scratch, 'observe-standalone-'));
    const preload = join(observerDir, 'observe.cjs');
    const marker = join(observerDir, 'opened');
    const files = [
      { file: 'prompt.md', bytes: prompt, status: EXIT_INVALID },
      { file: 'review.md', bytes: review, status: EXIT_INVALID },
      { file: 'events.jsonl', bytes: events, status: EXIT_INVALID },
      { file: 'result.json', bytes: JSON.stringify({ marker: 'synthetic unused standalone result' }), status: EXIT_OK },
      { file: 'terminal.json', bytes: terminal, status: EXIT_INVALID },
    ].map((fixture) => {
      const foreignPath = join(observerDir, `foreign-${fixture.file}`);
      writeFileSync(foreignPath, fixture.bytes);
      return { ...fixture, path: join(primaryDir, fixture.file), foreignPath: realpathSync(foreignPath) };
    });
    const targets = Object.fromEntries(files.flatMap(({ path, foreignPath }) => [[path, foreignPath], [foreignPath, foreignPath]]));
    writeFileSync(marker, '');
    writeFileSync(preload, `
const fs = require('node:fs');
const targets = ${JSON.stringify(targets)};
for (const method of ['openSync', 'readFileSync']) {
  const original = fs[method];
  fs[method] = (file, ...args) => {
    const result = original(file, ...args);
    if (Object.hasOwn(targets, file) && fs.realpathSync(file) === targets[file]) {
      fs.appendFileSync(${JSON.stringify(marker)}, method + ' ' + targets[file] + '\\n');
    }
    return result;
  };
}
require('node:module').syncBuiltinESMExports();
`);
    const control = spawnSync(process.execPath, ['--require', preload, '-e',
      'process.stdout.write(JSON.stringify(process.argv.slice(1).map(path => require("node:fs").readFileSync(path, "utf8"))))',
      ...files.map(({ foreignPath }) => foreignPath)],
      { cwd: dir, encoding: 'utf8' });
    assert.equal(control.status, 0, control.stderr);
    assert.deepEqual(JSON.parse(control.stdout), files.map(({ bytes }) => bytes));
    const reads = readFileSync(marker, 'utf8').trim().split('\n').filter((entry) => entry.startsWith('readFileSync '));
    assert.deepEqual(reads, files.map(({ foreignPath }) => `readFileSync ${foreignPath}`));
    writeFileSync(marker, '');

    for (const { file, path, foreignPath, bytes, status } of files) {
      const title = file === 'terminal.json' ? 'refuses a linked terminal witness without opening its foreign file'
        : `${status === EXIT_INVALID ? 'refuses' : 'ignores'} linked ${file} without opening its foreign file`;
      await t.test(title, () => {
        const unusedResult = file === 'result.json';
        if (unusedResult) writeFileSync(path, bytes);
        try {
          const unlinked = runFixtureCli(dir, args, preload);
          assert.equal(unlinked.status, EXIT_OK, unlinked.stderr);
          assert.equal(readFileSync(marker, 'utf8'), '', `the unlinked ${file} must keep foreign files unopened`);
          rmSync(path);
          symlinkSync(foreignPath, path);
          const linked = runFixtureCli(dir, args, preload);
          assert.deepEqual({ status: linked.status, opens: readFileSync(marker, 'utf8') }, { status, opens: '' },
            `the CLI must ${status === EXIT_INVALID ? 'refuse' : 'ignore'} linked ${file} without opening or reading its target`);
          if (unusedResult) assert.deepEqual(JSON.parse(linked.stdout).review.seats, acceptedReview.seats);
          if (file === 'terminal.json') assert.match(linked.stderr, /r1\/reviewer\b.*invalid standalone Codex proof.*terminal\.json/i);
        } finally {
          rmSync(path, { force: true });
          if (!unusedResult) writeFileSync(path, bytes);
          writeFileSync(marker, '');
        }
      });
    }

    await t.test('keeps the valid supplemental seat when a primary-only retry replaces linked primary artifacts', async (t) => {
      const retry = transplantedAttempt;
      const retryDir = join(attemptDir, '..', retry);
      const retryPrimary = join(retryDir, 'primary');
      rmSync(join(retryDir, 'supplemental'), { recursive: true });
      const retryThreadId = '01a2310c-2bf8-7000-8000-000000000007'; // 1,796,119,211,000 ms
      const retryEvents = events.replace(threadId, retryThreadId);
      const retryIdentity = { address: 't3', name: 'reviewer-r2', created_ms: start.created_ms + 10_000,
        labels: { 'fabraik.review-attempt': retry } };
      const retryFinish = { ...finish, ...retryIdentity, finished_ms: finish.finished_ms + 10_000 };
      const retryTerminal = JSON.stringify({ start: { ...start, ...retryIdentity }, finish: retryFinish });
      writeFileSync(join(retryPrimary, 'events.jsonl'), retryEvents);
      writeFileSync(join(retryPrimary, 'terminal.json'), retryTerminal);
      writeFileSync(join(retryPrimary, 'outcome.json'), JSON.stringify({ ...outcome, threadId: retryThreadId,
        launchedAt: new Date(retryIdentity.created_ms).toISOString(), exitedAt: new Date(retryFinish.finished_ms).toISOString(),
        nativeProof: { ...nativeProof, attempt: retry, threadId: retryThreadId,
          eventsSha256: sha256(retryEvents), terminalSha256: sha256(retryTerminal) } }));
      const retryArgs = ['--review-attempt', retry];
      const retryOnly = runFixtureCli(dir, ['--format', 'json', ...retryArgs], preload);
      assert.equal(retryOnly.status, EXIT_OWED, retryOnly.stderr);
      const retrySeat = { ...originalSeats[0], attempt: retry, threadId: retryThreadId };
      assert.deepEqual(seatAttribution(JSON.parse(retryOnly.stdout).review.seats), [retrySeat]);

      for (const names of [['review.md', 'events.jsonl'], ['prompt.md']]) {
        await t.test(`replaces the primary with linked ${names.join(' and ')}`, () => {
          const linkedPrimary = files.filter(({ file }) => names.includes(file));
          try {
            for (const { path, foreignPath } of linkedPrimary) {
              rmSync(path);
              symlinkSync(foreignPath, path);
            }
            const refused = runFixtureCli(dir, args, preload);
            assert.equal(readFileSync(marker, 'utf8'), '', 'selecting the original attempt must keep foreign files unopened');
            assert.equal(refused.status, EXIT_INVALID, 'the original linked primary cannot satisfy the review on its own');
            const selected = runFixtureCli(dir, [...args, ...retryArgs], preload);
            assert.equal(readFileSync(marker, 'utf8'), '', 'selecting both attempts must keep foreign files unopened');
            assert.equal(selected.status, EXIT_OK, selected.stderr);
            assert.deepEqual(seatAttribution(JSON.parse(selected.stdout).review.seats), [retrySeat, originalSeats[1]]);
          } finally {
            for (const { path, bytes } of linkedPrimary) {
              rmSync(path, { force: true });
              writeFileSync(path, bytes);
            }
            writeFileSync(marker, '');
          }
        });
      }
    });
  });

  await t.test('reports a standalone native refusal without published review artifacts', () => {
    const cause = 'the standalone turn did not use the requested model and effort';
    for (const path of [reviewPath, eventsPath, terminalPath]) rmSync(path);
    writeFileSync(outcomePath, JSON.stringify({
      ...outcome, transport: 'herdr-direct', exitCode: 0, nativeVerification: 'refused', valid: false, cause,
    }));

    const refused = runFixtureCli(dir, args);
    assert.equal(refused.status, EXIT_INVALID, refused.stderr);
    assert.doesNotMatch(refused.stdout + refused.stderr, /outage/i);
    assert.ok(refused.stderr.includes(cause), `the standalone refusal cause must be reported: ${refused.stderr}`);
  });
});

// new behaviour: job evidence repeats the cause a Codex runner recorded for a seat that never produced a review.
test('subprocess wire proof: an owed herdr-direct seat with no prompt.md reports its recorded cause', () => {
  const { dir, head, base } = makeGitFixture('owed-herdr-direct-cause');
  const attemptDir = writeValidReviewAttempt(dir, { base, head });
  const cause = 'the current Codex Herdr job binding could not be verified';
  for (const seat of ['reviewer', 'reviewer-supplemental']) {
    const seatDir = join(attemptDir, seat === 'reviewer' ? 'primary' : 'supplemental');
    for (const file of ['prompt.md', 'review.md', 'events.jsonl']) rmSync(join(seatDir, file), { force: true });
    writeFileSync(join(seatDir, 'outcome.json'), JSON.stringify({
      ...JSON.parse(makeOutcome({ seat, threadId: null, exitCode: null, valid: false, cause })),
      transport: 'herdr-direct', nativeVerification: 'not-run',
    }));
  }

  const result = runFixtureCli(dir, ['--format', 'json', '--review-attempt', 'r1']);
  const output = result.stdout + result.stderr;
  assert.ok(output.includes(cause), `the recorded cause of an owed herdr-direct seat must be reported: ${output}`);
  assert.doesNotMatch(output, /no launched seat prompts/i);
});

// new behaviour: card #431's review finding: a Home review's refused preflight records its owed seats as direct-exec, and job evidence repeats that cause too.
test('subprocess wire proof: an owed direct-exec seat with no prompt.md reports its recorded cause', () => {
  const { dir, head, base } = makeGitFixture('owed-direct-exec-cause');
  const attemptDir = writeValidReviewAttempt(dir, { base, head });
  const cause = 'the installed direct-exec reviewer hook could not be executed with its expected behavior on a supporting Codex runtime';
  for (const seat of ['reviewer', 'reviewer-supplemental']) {
    const seatDir = join(attemptDir, seat === 'reviewer' ? 'primary' : 'supplemental');
    for (const file of ['prompt.md', 'review.md', 'events.jsonl']) rmSync(join(seatDir, file), { force: true });
    writeFileSync(join(seatDir, 'outcome.json'), JSON.stringify({
      ...JSON.parse(makeOutcome({ seat, threadId: null, exitCode: null, valid: false, cause })),
      transport: 'direct-exec', nativeVerification: 'not-run',
    }));
  }

  const result = runFixtureCli(dir, ['--format', 'json', '--review-attempt', 'r1']);
  const output = result.stdout + result.stderr;
  assert.ok(output.includes(cause), `the recorded cause of an owed direct-exec seat must be reported: ${output}`);
  assert.doesNotMatch(output, /no launched seat prompts/i);
});

test('subprocess wire proof: a direct-exec seat that exited non-zero with no review.md reports its recorded cause', () => {
  const { dir, head, base } = makeGitFixture('direct-exec-exit-cause');
  const supplemental = join(writeValidReviewAttempt(dir, { base, head }), 'supplemental');
  const cause = 'codex exited with code 1 before it produced a review';
  const threadId = '019a0000-0000-7000-8000-000000000006';
  rmSync(join(supplemental, 'review.md'));
  writeFileSync(join(supplemental, 'events.jsonl'), `${JSON.stringify({ type: 'thread.started', thread_id: threadId })}\n`);
  writeFileSync(join(supplemental, 'outcome.json'), JSON.stringify({
    ...JSON.parse(makeOutcome({ seat: 'reviewer-supplemental', threadId, exitCode: 1, valid: false, cause })),
    transport: 'direct-exec', nativeVerification: 'not-run',
  }));

  const result = runFixtureCli(dir, ['--format', 'json', '--review-attempt', 'r1']);
  const output = result.stdout + result.stderr;
  assert.ok(output.includes(cause), `the recorded exit cause of a direct-exec seat must be reported: ${output}`);
});

/** The in-memory direct-exec seat a unit test inspects: its artifacts, its outcome with a chosen proof, and an inspector. */
function directExecUnitFixture() {
  const attempt = 'r1';
  const physicalCwd = join(scratch, 'direct-unit-checkout');
  const promptText = `Review frozen base ${BASE} and head ${HEAD_A} for issue #1203.\n`;
  const payload = { findings: [], dismissed: [], failure_trace: 'Traced direct path.' };
  const reviewText = `${JSON.stringify(payload)}\n\n${DONE}\n`;
  const expectedVerdict = { ...payload, advisory: [] };
  const threadId = '01a2310c-0100-7000-8000-000000000009'; // 2026-12-01T10:00:00.000Z
  const eventsText = [
    { type: 'thread.started', thread_id: threadId },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: reviewText } },
    { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3 } },
  ].map((event) => JSON.stringify(event)).join('\n') + '\n';
  const outcomeText = (proofChanges = {}) => JSON.stringify({
    seat: 'reviewer-supplemental', runtime: 'codex', model: 'gpt-6.2-sol', effort: 'high', exitCode: 0, spawnError: null,
    valid: true, cause: null, threadId, transport: 'direct-exec', nativeVerification: 'verified',
    launchedAt: '2026-12-01T10:00:00.000Z', exitedAt: '2026-12-01T10:00:05.000Z',
    nativeProof: {
      version: 2, transport: 'direct-exec', attempt, threadId, role: 'reviewer-supplemental', model: 'gpt-6.2-sol', effort: 'high',
      physicalCwd, reviewSha256: sha256(reviewText), promptSha256: sha256(promptText), eventsSha256: sha256(eventsText),
      ...proofChanges,
    },
  });
  const inspect = (input) => inspectSeatArtifacts({
    attempt, seat: 'reviewer-supplemental', dir: 'supplemental', promptText, reviewText, eventsText, resultText: null, ...input,
  });
  return { physicalCwd, expectedVerdict, outcomeText, inspect };
}

// new behaviour: a direct-exec proof binds to a checkout only when the proof or the caller names it.
test('inspectSeatArtifacts refuses a direct-exec proof when neither the proof nor the caller names the checkout', () => {
  const { physicalCwd, expectedVerdict, outcomeText, inspect } = directExecUnitFixture();

  const bound = inspect({ outcomeText: outcomeText(), expectedCwd: physicalCwd });
  assert.equal(bound.valid, true, `baseline direct-exec proof was refused: ${bound.cause}`);
  assert.deepEqual(bound.verdict, expectedVerdict);
  const unbound = inspect({ outcomeText: outcomeText({ physicalCwd: undefined }) });
  assert.equal(unbound.valid, false, 'a direct-exec proof with no checkout named by proof or caller was accepted');
});

// new behaviour: card #431's review finding: a Home direct-exec proof binds to the reviewed checkout only when the proof or the caller names it.
test('inspectSeatArtifacts refuses a Home direct-exec proof when neither the proof nor the caller names the reviewed checkout', () => {
  const { physicalCwd: home, outcomeText, inspect } = directExecUnitFixture();

  const unbound = inspect({ outcomeText: outcomeText({ physicalCwd: home }), expectedProcessCwd: home });
  assert.equal(unbound.valid, false, 'a Home direct-exec proof with no reviewed checkout named by proof or caller was accepted');
  assert.ok(
    unbound.cause?.includes('the named proof is missing its reviewed checkout or it differs from the current physical checkout'),
    `unexpected cause: ${unbound.cause}`,
  );
});

// new behaviour: an incomplete fresh receipt cannot take the manual legacy route.
test('subprocess wire proof: missing native verification proof cannot become legacy', () => {
  const { dir, saveProof } = makeNativeProofFixture('missing-native-proof');
  const bound = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS]);
  assert.equal(bound.status, EXIT_OK, bound.stderr);

  saveProof(undefined);
  const refused = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS, '--codex-native-verified']);
  assert.equal(refused.status, EXIT_INVALID, 'a declared verified receipt with no proof must be refused');
  assert.match(refused.stderr, /missing.*native.*proof|native.*proof.*missing/i);
});

// new behaviour: rejecting an invalid native identity does not establish provider unavailability.
test('subprocess wire proof: native refusal does not evidence provider outage', () => {
  const { dir, head, base } = makeGitFixture('native-refusal');
  const supplemental = join(writeValidReviewAttempt(dir, { base, head }), 'supplemental');
  const seat = 'reviewer-supplemental';
  const threadId = '019a0000-0000-7000-8000-000000000004';
  const cause = 'the native child metadata names the wrong role';
  writeFileSync(join(supplemental, 'events.jsonl'), [
    JSON.stringify({ type: 'thread.started', thread_id: threadId }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message',
      text: `Named Codex seat completed: ${seat} (/root/reviewer_supplemental)` } }),
  ].join('\n') + '\n');
  writeFileSync(join(supplemental, 'outcome.json'), JSON.stringify({
    ...JSON.parse(makeOutcome({ seat, threadId, valid: false, cause })), nativeVerification: 'refused',
  }));

  const result = runFixtureCli(dir, ['--format', 'json', '--codex-native-verified']);
  assert.equal(result.status, EXIT_OWED, result.stderr);
  const { review } = JSON.parse(result.stdout);
  assert.equal(review.status, 'owed');
  assert.equal(review.evidencedSupplementalOutage, null);
  assert.equal(review.seats.length, 1);
  assert.equal(review.seats[0].seat, 'reviewer');
});

// new behaviour: the reader preserves the runner's privacy boundary when it revalidates a saved failure.
test('subprocess wire proof: Codex launcher failure keeps its private diagnostic private', () => {
  const { dir, head, base } = makeGitFixture('private-launcher-diagnostic');
  const primary = join(writeValidReviewAttempt(dir, { base, head }), 'primary');
  const outcomePath = join(primary, 'outcome.json');
  const recordedCause = 'the launcher reported: Named Codex seat failed (see private launcher events)';
  const marker = 'synthetic-private-launcher-diagnostic';
  const eventsPath = join(primary, 'events.jsonl');
  const failedEvent = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message',
    text: `Named Codex seat failed: reviewer: ${marker}` } });
  writeFileSync(eventsPath, `${readFileSync(eventsPath, 'utf8')}${failedEvent}\n`);
  writeFileSync(outcomePath, JSON.stringify({
    ...JSON.parse(readFileSync(outcomePath, 'utf8')), valid: false, cause: recordedCause, nativeVerification: 'not-run',
  }));

  const result = runFixtureCli(dir, ['--format', 'json', '--codex-native-verified']);
  assert.equal(result.status, EXIT_INVALID, result.stderr);
  assert.ok(!(result.stdout + result.stderr).includes(marker), 'private diagnostic appeared in command output');
  assert.match(result.stderr, /Named Codex seat failed \(see private launcher events\)/);
});

// new behaviour: an Antigravity primary verdict cannot attest to a Claude Code outage.
test('subprocess wire proof: Antigravity primary requires a manual Claude Code outage declaration', () => {
  const model = 'claude-opus-5-5-high';
  const { dir, head, base } = makeGitFixture('antigravity-primary-without-outage', {
    reviewSettings: {
      claudeReviewFallback: { runtime: 'antigravity', model },
      supplementalReviewer: { runtime: 'antigravity' },
    },
  });
  const primary = join(writeValidReviewAttempt(dir, { base, head }), 'primary');
  const threadId = 'conv-agy-primary';
  const response = readFileSync(join(primary, 'review.md'), 'utf8');
  writeFileSync(join(primary, 'events.jsonl'), [
    JSON.stringify({ event: 'init', conversation_id: threadId }),
    JSON.stringify({ event: 'result', result: { conversation_id: threadId, status: 'SUCCESS', response } }),
  ].join('\n') + '\n');
  writeFileSync(join(primary, 'outcome.json'), JSON.stringify({
    ...JSON.parse(makeOutcome({ runtime: 'antigravity', threadId })), model,
  }));
  writeFileSync(join(dir, '.claude', 'worklog', 'job_1203.md'), [
    makeReceipt({ label: 'lint', command: ['npm', 'run', 'lint'], head }),
    makeReceipt({ label: 'scripts', command: ['npm', 'run', 'test:scripts'], head }),
  ].join('\n') + '\n');

  const result = runFixtureCli(dir, ['--format', 'json']);
  const rendered = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS]);
  assert.ok(result.stdout, result.stderr);
  const { checks, review, rendered: jsonRendered } = JSON.parse(result.stdout);
  assert.deepEqual(checks.map(({ status }) => status), ['reusable', 'reusable']);
  assert.deepEqual({
    statusExit: result.status, reviewStatus: review.status, reviewLine: review.reviewLine,
    jsonRenderSuppressed: jsonRendered === null, renderExit: rendered.status, renderEmpty: rendered.stdout === '',
  }, {
    statusExit: EXIT_OWED, reviewStatus: 'owed', reviewLine: null,
    jsonRenderSuppressed: true, renderExit: EXIT_OWED, renderEmpty: true,
  }, 'a successful Antigravity primary verdict without an outage declaration must leave review evidence owed');
  assert.match(review.reason, /manual(?:ly)?/i);
  assert.match(review.reason, /Primary review fallback:/);
  assert.match(review.reason, /Claude Code/i);
  assert.ok(rendered.stderr.includes(review.reason), rendered.stderr);
});

test('subprocess wire proof: paired seat enforcement from fetched main, outage single-primary, ambiguous-attempt refusal, single-seat retry, explicit additional check, greptile rounds, and unresolved failure', () => {
  const { dir, git, head: initialHead, base } = makeGitFixture('paired-and-greptile', { greptile: true });
  // Job branch removes crossFamilyReview from its working copy: fetched origin/main MUST still enforce paired review!
  writeFileSync(join(dir, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, greptile: true, herdr: false }, null, 2));
  git('add', '.agents/factory-settings.json');
  git('commit', '-m', 'remove crossFamilyReview on job branch');
  const head = git('rev-parse', 'HEAD');
  assert.notEqual(head, initialHead);

  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'lint', '--', 'npm', 'run', 'lint'], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'scripts', '--', 'npm', 'run', 'test:scripts'], { cwd: dir, encoding: 'utf8' }).status, 0);

  assert.equal(runFixtureCli(dir, ['--checks-only']).status, EXIT_OK);
  const additionalCheck = { argv: ['npm', 'run', 'lint:docs'] };
  const extraArgs = ['--checks-only', ...checkArgs([additionalCheck])];
  const extraOwed = runFixtureCli(dir, extraArgs);
  assert.equal(extraOwed.status, EXIT_OWED);
  assert.match(extraOwed.stdout, /npm run lint:docs: owed/i);
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'docs', '--', ...additionalCheck.argv], { cwd: dir, encoding: 'utf8' }).status, 0);
  assert.equal(runFixtureCli(dir, extraArgs).status, EXIT_OK);

  // Supplemental-only attempt CANNOT satisfy code/sign-off tier (exit 3)
  writeValidReviewAttempt(dir, { base, head, attempt: 's1', seats: ['supplemental'] });
  const suppOnly = runFixtureCli(dir, ['--review-attempt', 's1', '--codex-native-verified']);
  assert.equal(suppOnly.status, EXIT_OWED);
  assert.match(suppOnly.stdout, /missing required primary/i);

  // Primary-only attempt on fetched-main authorized dual-runtime repo is STILL owed even though job removed crossFamilyReview!
  writeValidReviewAttempt(dir, { base, head, attempt: 'p1', seats: ['primary'] });
  const primOnly = runFixtureCli(dir, ['--review-attempt', 'p1', '--codex-native-verified']);
  assert.equal(primOnly.status, EXIT_OWED);
  assert.match(primOnly.stdout, /missing required reviewer-supplemental/i);

  // Paired attempt where primary succeeded and supplemental had a readable provider outage:
  // status/JSON exposes the validated primary + evidenced outage as owed (exit 3) and refuses --render;
  // a corrupt supplemental outcome.json ('{') fails loudly with exit 2!
  rmSync(join(dir, '.claude', 'worklog', 'job/1203-cross-review'), { recursive: true, force: true });
  writeValidReviewAttempt(dir, { base, head, attempt: 'r1', seats: ['primary', 'supplemental'], supplementalError: true });
  const outageJson = runFixtureCli(dir, ['--format', 'json', '--codex-native-verified']);
  assert.equal(outageJson.status, EXIT_OWED, outageJson.stderr);
  const outageData = JSON.parse(outageJson.stdout);
  assert.equal(outageData.review.status, 'owed');
  assert.equal(outageData.review.seats.length, 1);
  assert.match(outageData.review.evidencedSupplementalOutage ?? '', /quota exceeded/);
  assert.equal(runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS, '--codex-native-verified']).status, EXIT_OWED);

  // Corrupt supplemental outcome.json OR truncated result.json with outcome valid:true MUST fail loudly with exit 2
  const suppOutcomePath = join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r1', 'supplemental', 'outcome.json');
  const savedOutageOutcome = readFileSync(suppOutcomePath, 'utf8');
  writeFileSync(suppOutcomePath, '{');
  const corruptSupp = runFixtureCli(dir, ['--codex-native-verified']);
  assert.equal(corruptSupp.status, EXIT_INVALID);
  assert.match(corruptSupp.stderr, /outcome\.json is not valid JSON/);
  writeFileSync(suppOutcomePath, makeOutcome({ seat: 'reviewer-supplemental', runtime: 'claude', exitCode: 0, valid: true }));
  writeFileSync(join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r1', 'supplemental', 'result.json'), '{');
  const corruptPayload = runFixtureCli(dir, ['--codex-native-verified']);
  assert.equal(corruptPayload.status, EXIT_INVALID);
  assert.match(corruptPayload.stderr, /not parseable JSON/);
  rmSync(join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r1', 'supplemental', 'result.json'));
  writeFileSync(suppOutcomePath, savedOutageOutcome);

  // Single-seat retry on HEAD: r2 retries supplemental cleanly, and r3 is a focused follow-up (ignored).
  writeValidReviewAttempt(dir, { base, head, attempt: 'r2', seats: ['supplemental'], supplementalRuntime: 'claude' });
  const followUpDir = join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r3', 'primary');
  mkdirSync(followUpDir, { recursive: true });
  writeFileSync(join(followUpDir, 'prompt.md'), `Mode: focused follow-up\nReview frozen base ${base} and head ${head} for issue #1203.\n`);
  writeFileSync(join(followUpDir, 'review.md'), '{"answer":"yes"}\nfocused follow-up delivered in full\n');

  // Greptile add-on: 2 local seats + 1 Greptile round = rounds=3
  const greptileRender = runFixtureCli(dir, [
    '--render', ...FIXTURE_PUBLISH_ARGS, '--tier', 'sign-off', '--codex-native-verified',
    ...recordOption(dir, [{ id: 'F1', disposition: 'fixed' }]),
    '--greptile-rounds', '1', '--greptile-raised', '1', '--greptile-true', '1',
  ]);
  assert.equal(greptileRender.status, EXIT_OK, greptileRender.stderr);
  assert.match(greptileRender.stdout, /^Review: tier=sign-off rounds=3 raised=1 fixed=1 dismissed=0 deferred=0 greptile_rounds=1 greptile_raised=1 greptile_true=1$/m);

  // Ambiguous second completed attempt for primary on same HEAD MUST be refused (exit 2), never silently erasing r1!
  writeValidReviewAttempt(dir, { base, head, attempt: 'r4', seats: ['primary'], primaryFindings: [] });
  const ambiguous = runFixtureCli(dir, ['--codex-native-verified']);
  assert.equal(ambiguous.status, EXIT_INVALID);
  assert.match(ambiguous.stderr, /ambiguous multiple completed attempts/i);
  rmSync(join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r4'), { recursive: true, force: true });

  // Unresolved failing focused command on clean HEAD holds --render with exit 3
  assert.equal(spawnSync(process.execPath, [RUN_LOG, 'failing probe', '--', process.execPath, '-e', 'process.exit(1)'], { cwd: dir, encoding: 'utf8' }).status, 1);
  const heldByFail = runFixtureCli(dir, ['--render', ...FIXTURE_PUBLISH_ARGS, '--tier', 'sign-off', '--codex-native-verified', ...recordOption(dir, [{ id: 'F1', disposition: 'fixed' }]), '--greptile-rounds', '1', '--greptile-raised', '1', '--greptile-true', '1']);
  assert.equal(heldByFail.status, EXIT_OWED);
  assert.match(heldByFail.stderr, /failing probe/);
});

// existing behaviour: card #352 S4e: a light shadow seat under `<branch>-light-shadow/` never satisfies a required review seat.
test('ANTI-REGRESSION job-evidence: a light seat never satisfies a required review seat', () => {
  const { dir, base, head } = makeGitFixture('light-shadow-not-required');
  writeValidReviewAttempt(dir, { base, head, attempt: 'r1', seats: ['primary', 'supplemental'] });
  const attemptDir = join(dir, '.claude', 'worklog', 'job/1203-cross-review', 'r1');
  const lightDir = join(dir, '.claude', 'worklog', 'job/1203-light-shadow', 'r1', 'light');
  mkdirSync(lightDir, { recursive: true });
  cpSync(join(attemptDir, 'supplemental'), lightDir, { recursive: true });
  rmSync(join(attemptDir, 'supplemental'), { recursive: true, force: true });
  const owed = runFixtureCli(dir, ['--review-attempt', 'r1', '--codex-native-verified']);
  assert.equal(owed.status, EXIT_OWED);
  assert.match(owed.stdout, /missing required reviewer-supplemental seat/);
  // existing behaviour: with no attempt named, discovery lists only the cross-review attempts
  const discovered = runFixtureCli(dir, ['--codex-native-verified']);
  assert.equal(discovered.status, EXIT_OWED);
  assert.match(discovered.stdout, /missing required reviewer-supplemental seat/);

  // existing behaviour: nor does a light seat stand in for a missing primary
  const primaryOnly = makeGitFixture('light-shadow-not-primary');
  writeValidReviewAttempt(primaryOnly.dir, { base: primaryOnly.base, head: primaryOnly.head, attempt: 'r1', seats: ['primary', 'supplemental'] });
  const primaryAttempt = join(primaryOnly.dir, '.claude', 'worklog', 'job/1203-cross-review', 'r1');
  const primaryLight = join(primaryOnly.dir, '.claude', 'worklog', 'job/1203-light-shadow', 'r1', 'light');
  mkdirSync(primaryLight, { recursive: true });
  cpSync(join(primaryAttempt, 'primary'), primaryLight, { recursive: true });
  rmSync(join(primaryAttempt, 'primary'), { recursive: true, force: true });
  const noPrimary = runFixtureCli(primaryOnly.dir, ['--review-attempt', 'r1', '--codex-native-verified']);
  assert.equal(noPrimary.status, EXIT_OWED);
  assert.match(noPrimary.stdout, /missing required primary reviewer seat/);
});

// A Home with a coordinated clone `enrolled` and one job worktree on it, each repository holding its settings on its
// fetched main.
/** @param {import('node:test').TestContext} t @param {string} prefix @param {{ home: object, clone: object }} settings */
function homeJob(t, prefix, { home: homeSettings, clone: cloneSettings }) {
  const base = realpathSync(mkdtempSync(join(scratch, prefix)));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))) }).trim();
  // A repository whose fetched main holds `settings`.
  const repository = (path, settings) => {
    git(base, 'init', '-q', '-b', 'main', path);
    mkdirSync(join(path, '.agents'));
    writeFileSync(join(path, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, herdr: false, ...settings }));
    git(path, 'add', '.agents/factory-settings.json');
    git(path, 'commit', '-q', '-m', 'settings');
    git(path, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  };
  const home = join(base, 'home');
  repository(home, homeSettings);
  const clone = join(home, 'projects', 'enrolled');
  repository(clone, cloneSettings);
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  const worktree = join(home, 'worktrees', 'enrolled', 'job-7');
  git(clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  return { base, home, clone, worktree, git };
}

// Puts an always-inert product engine on the clone's fetched main and the job branch and a second one under
// FABRAIK_WORKFLOW_ROOT, then makes a workflow file the job's only change. Returns the markers each engine writes if it runs and
// the environment a job runs in, its cache variables inside `base`.
/** @param {{ base: string, clone: string, worktree: string, git: (cwd: string, ...args: string[]) => string }} fixture */
function hostileEngines({ base, clone, worktree, git }) {
  const productMarker = join(base, 'product-engine-ran');
  // The archive takes scripts/lib beside the launcher, so the stub needs that folder to unpack.
  writeFiles(clone, { 'scripts/lane.mjs': stubEngine({ marker: productMarker }), 'scripts/lib/stub.mjs': '' });
  git(clone, 'add', 'scripts/lane.mjs', 'scripts/lib/stub.mjs');
  git(clone, 'commit', '-q', '-m', 'product engine');
  git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  // The job starts from that main, so its whole change is the workflow edit.
  git(worktree, 'merge', '-q', '--ff-only', 'origin/main');
  writeFiles(worktree, { '.github/workflows/tests.yml': 'on: pull_request\n' });
  git(worktree, 'add', '.github/workflows/tests.yml');
  git(worktree, 'commit', '-q', '-m', 'workflow');
  const hostile = join(base, 'hostile-root');
  const hostileMarker = join(base, 'hostile-ran');
  writeFiles(hostile, { 'scripts/lane.mjs': stubEngine({ marker: hostileMarker }) });
  const env = { ...process.env, HOME: join(base, 'user'), USERPROFILE: join(base, 'user'), XDG_CACHE_HOME: join(base, 'cache'),
    LOCALAPPDATA: join(base, 'cache'), FABRAIK_WORKFLOW_ROOT: hostile };
  return { productMarker, hostileMarker, env };
}

const renderLock = ({ canonical, tag, commit, id, assetId, digest }) => `${JSON.stringify({ version: 1, canonical, tag, commit, id, assetId, digest }, null, 2)}\n`;
const HOME_LOCK = { canonical: 'merzalimited/fabraik', tag: 'v1.4.0', commit: '0123456789abcdef0123456789abcdef01234567', id: 41, assetId: 410, digest: `sha256:${'ab'.repeat(32)}` };
const HOME_LANE_POLICY = `${JSON.stringify({
  schema: 1, direct: [], settingsSave: 'render', assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [],
  products: { default: { assets: ['docs/'], reviewAssets: [], prose: ['docs/'], releaseNotes: [], instructionRoots: ['docs/LOCAL-CI.md'], citations: [] } },
}, null, 2)}\n`;

// Commits the lock and the lane policy of the Home on its fetched main and lays out the release cache the lock names, which
// holds the engine as `writeCache` in home-release.test.mjs lays out a release. Returns the environment a job runs in.
/** @param {(cwd: string, ...args: string[]) => string} git @param {string} home @param {string} base @param {string} [policy] */
function lockHomeLane(git, home, base, policy = HOME_LANE_POLICY) {
  writeFiles(home, { '.agents/fabraik-lock.json': renderLock(HOME_LOCK), '.agents/lane-policy.json': policy });
  git(home, 'add', '.agents/fabraik-lock.json', '.agents/lane-policy.json');
  git(home, 'commit', '-q', '-m', 'lock and lane policy');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const userHome = join(base, 'user');
  const cacheBase = process.platform === 'darwin' ? join(userHome, 'Library', 'Caches') : join(base, 'cache');
  copyEngine(join(cacheBase, 'fabraik', 'releases', HOME_LOCK.digest.replace(':', '-')));
  return { HOME: userHome, USERPROFILE: userHome, XDG_CACHE_HOME: cacheBase, LOCALAPPDATA: cacheBase };
}

// The job worktree's one commit, a document the lane judges `inert`.
function commitNote(git, worktree) {
  writeFiles(worktree, { 'docs/note.md': 'note\n' });
  git(worktree, 'add', 'docs/note.md');
  git(worktree, 'commit', '-q', '-m', 'note');
}

// A Home job's policy is its Home's fetched main: the Home waits only when needed and has the Greptile add-on on, its
// coordinated clone at projects/enrolled waits for every card with the add-on off, so Greptile counts that the Home
// admits are refused where the clone's own fetched main is read.
test("ANTI-REGRESSION: a Home job's fetched main policy comes from the Home, not its clone", (t) => {
  const { base, home, worktree, git } = homeJob(t, 'home-policy-', {
    home: { waitForOwner: 'when-needed', greptile: true },
    clone: { waitForOwner: 'always', greptile: false },
  });
  const env = { ...process.env, ...lockHomeLane(git, home, base) };
  commitNote(git, worktree);

  const run = runCli(worktree, ['--no-checks', '--tier', 'document', '--format', 'json',
    '--greptile-rounds', '0', '--greptile-raised', '0', '--greptile-true', '0'], '', env);

  assert.doesNotMatch(run.stderr, /greptile is off/, 'the Home has the Greptile add-on on');
  assert.match(JSON.parse(run.stdout).review.reviewLine, / greptile_rounds=0 greptile_raised=0 greptile_true=0$/, run.stderr);
});

const said = (run) => `${run.stdout}\n${run.stderr}`;
const RENDER = ['--render', '--no-checks'];
const laneLine = ({ lane, route, main, head, policy }) => `Lane: ${lane} route=${route} main=${main} head=${head} policy=${policy}`;
const FIXTURE_LANE_POLICY = `${JSON.stringify({
  schema: 1, direct: [], settingsSave: 'render', assets: ['docs/'], reviewAssets: [], prose: ['docs/'], releaseNotes: [], instructionRoots: [], citations: [],
}, null, 2)}\n`;
const LANE_POLICY_FILE = { '.agents/lane-policy.json': FIXTURE_LANE_POLICY };
const DOCS_CHANGE = { 'docs/note.md': 'note\n' };

// A stand-in for `scripts/lane.mjs` that prints a verdict echoing the IDs it is given, `head` aside where given, and
// records that it ran at `marker` and the arguments it got at `record`. With `moveHead` it commits once in the judged
// repository while it runs, so HEAD moves after the lane pinned it.
const stubEngine = ({ marker = '', record = '', head = '', moveHead = false }) => [
  "import { execFileSync } from 'node:child_process';",
  "import { writeFileSync } from 'node:fs';",
  "const at = (name) => process.argv[process.argv.indexOf(name) + 1];",
  ...(marker === '' ? [] : [`writeFileSync(${JSON.stringify(marker)}, 'ran');`]),
  ...(record === '' ? [] : [`writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));`]),
  ...(moveHead
    ? ["execFileSync('git', ['-C', at('--repo'), '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', 'commit', '-q', '--allow-empty', '-m', 'moved']);"]
    : []),
  `const binding = { main: at('--main'), head: ${head === '' ? "at('--head')" : JSON.stringify(head)}, policy: 'none' };`,
  "process.stdout.write(`${JSON.stringify({ lane: 'document', route: 'inert', direct: false, kinds: ['prose'], reasons: [], binding })}\\n`);",
].join('\n') + '\n';

// new behaviour
test("ANTI-REGRESSION job-evidence: the lane comes from fetched main's engine and a --tier below its route is refused", () => {
  const code = makeGitFixture('lane-code', { engine: true, mainFiles: LANE_POLICY_FILE });
  const refused = runCli(code.dir, [...RENDER, '--tier', 'document']);
  assert.equal(refused.status, EXIT_INVALID, said(refused));
  assert.match(refused.stderr, /--tier document is below the lane route code/);
  const atFloor = runCli(code.dir, ['--no-checks', '--format', 'json', '--tier', 'code']);
  assert.notEqual(atFloor.status, EXIT_INVALID, said(atFloor));
  const codeLine = laneLine({ lane: 'code', route: 'code', main: code.git('rev-parse', 'origin/main'), head: code.head, policy: sha256(FIXTURE_LANE_POLICY) });
  assert.ok(said(atFloor).split('\n').includes(codeLine), `${codeLine}\n${said(atFloor)}`);

  const docs = makeGitFixture('lane-docs', { engine: true, mainFiles: LANE_POLICY_FILE, branchFiles: DOCS_CHANGE });
  const docsLine = laneLine({ lane: 'document', route: 'inert', main: docs.git('rev-parse', 'origin/main'), head: docs.head, policy: sha256(FIXTURE_LANE_POLICY) });
  for (const tier of [['--tier', 'document'], []]) {
    const admitted = runCli(docs.dir, [...RENDER, ...tier]);
    assert.equal(admitted.status, EXIT_OK, said(admitted));
    assert.ok(said(admitted).split('\n').includes(docsLine), `${docsLine}\n${said(admitted)}`);
    assert.match(admitted.stdout, /^Review: tier=document /m, `the default tier is the route's floor: ${tier.join(' ')}`);
  }
});

// existing behaviour
test('ANTI-REGRESSION job-evidence: light-code keeps the code floor and refuses a document tier', () => {
  const lightPolicy = `${JSON.stringify({ ...JSON.parse(FIXTURE_LANE_POLICY), lightCode: { paths: ['src/'], tests: [], surfaces: [] } }, null, 2)}\n`;
  const light = makeGitFixture('lane-light', { engine: true, mainFiles: { '.agents/lane-policy.json': lightPolicy }, branchFiles: { 'src/a.mjs': 'export const a = 1;\n' } });
  const refused = runCli(light.dir, [...RENDER, '--tier', 'document']);
  assert.equal(refused.status, EXIT_INVALID, said(refused));
  assert.match(refused.stderr, /--tier document is below the lane route light-code/);
  const atFloor = runCli(light.dir, ['--no-checks', '--format', 'json', '--tier', 'code']);
  assert.notEqual(atFloor.status, EXIT_INVALID, said(atFloor));
  const lightLine = laneLine({ lane: 'code', route: 'light-code', main: light.git('rev-parse', 'origin/main'), head: light.head, policy: sha256(lightPolicy) });
  assert.ok(said(atFloor).split('\n').includes(lightLine), `${lightLine}\n${said(atFloor)}`);
});

// new behaviour: card #352 S4: a light-code job's evidence compares its light seat with the Full attempt frozen on the
// light seat's own head, never the later attempt that passed after a repair.
test("job-evidence: a light-code job's evidence carries one Light shadow line comparing the light seat with the Full attempt on the same head, in render and render-evidence", () => {
  const lightPolicy = `${JSON.stringify({ ...JSON.parse(FIXTURE_LANE_POLICY), lightCode: { paths: ['src/'], tests: [], surfaces: [] } }, null, 2)}\n`;
  const { dir, git, base, head: fullHead } = makeGitFixture('light-shadow-line', { engine: true, mainFiles: { '.agents/lane-policy.json': lightPolicy }, branchFiles: { 'src/a.mjs': 'export const a = 1;\n' } });
  const finding = (line, summary) => ({ file: 'src/a.mjs', line, verdict: 'CONFIRMED', lens: 'constraint', summary, failure_scenario: `${summary} on a call.` });
  const repaired = finding(10, 'The repaired defect');
  const dismissed = finding(40, 'The dismissed defect');
  const fullAttempt = writeValidReviewAttempt(dir, { base, head: fullHead, attempt: 'r1', primaryFindings: [repaired], supplementalFindings: [dismissed] });
  writeFiles(dir, { 'src/a.mjs': 'export const a = 2;\n' });
  git('commit', '-q', '-am', 'repair');
  writeValidReviewAttempt(dir, { base, head: git('rev-parse', 'HEAD'), attempt: 'r2', supplementalFindings: [dismissed] });

  const lightDir = join(dir, '.claude', 'worklog', 'job/1203-light-shadow', 'r1', 'light');
  // A Claude light seat frozen on the Full attempt's head, one finding within 3 lines of the repaired one.
  const placeClaudeLight = (modelId) => {
    rmSync(lightDir, { recursive: true, force: true });
    const staged = writeValidReviewAttempt(join(scratch, 'light-shadow-line-seat', modelId), {
      base, head: fullHead, attempt: 'light', seats: ['supplemental'], supplementalRuntime: 'claude',
      supplementalFindings: [finding(12, 'The defect the light seat saw')],
    });
    mkdirSync(dirname(lightDir), { recursive: true });
    cpSync(join(staged, 'supplemental'), lightDir, { recursive: true });
    const result = JSON.parse(readFileSync(join(lightDir, 'result.json'), 'utf8'));
    writeFileSync(join(lightDir, 'result.json'), JSON.stringify({ ...result, modelUsage: { [modelId]: { inputTokens: 1000, outputTokens: 200, costUSD: 0.01 } } }));
    writeFileSync(join(lightDir, 'light.json'), JSON.stringify({ runtime: 'claude', model: 'sonnet' }));
  };
  const shadowLines = () => [
    runCli(dir, [...RENDER, '--codex-native-verified', ...recordOption(dir, [{ id: 'F1', disposition: 'dismissed' }])]),
    runCli(dir, ['--render-evidence', '--no-checks']),
  ].map((run) => {
    assert.equal(run.status, EXIT_OK, said(run));
    return run.stdout.split('\n').filter((line) => line.startsWith('Light shadow:'));
  });

  placeClaudeLight('claude-sonnet-5-5');
  const measured = `Light shadow: head=${fullHead} runtime=claude model=claude-sonnet-5-5 full=2 light=1 caught=1`;
  assert.deepEqual(shadowLines(), [[measured], [measured]]);

  // A Codex light seat, whose review.md is the verdict its validation reads: measured while that verdict is well formed,
  // so the malformed verdict below is the only cause of its invalid line.
  rmSync(lightDir, { recursive: true, force: true });
  cpSync(join(fullAttempt, 'primary'), lightDir, { recursive: true });
  verifyNatively(lightDir, { attempt: 'r1', dir, role: 'reviewer-supplemental', model: 'gpt-6.1-terra' });
  writeFileSync(join(lightDir, 'light.json'), JSON.stringify({ runtime: 'codex', model: 'gpt-6.1-terra' }));
  const codexMeasured = `Light shadow: head=${fullHead} runtime=codex model=gpt-6.1-terra full=2 light=1 caught=1`;
  assert.deepEqual(shadowLines(), [[codexMeasured], [codexMeasured]]);
  writeFileSync(join(lightDir, 'review.md'), '{"findings": [\nnot a verdict\n');
  const invalid = 'Light shadow: unavailable (light seat invalid)';
  assert.deepEqual(shadowLines(), [[invalid], [invalid]]);

  placeClaudeLight('claude-opus-5-5');
  const notPin = 'Light shadow: unavailable (model not the pin)';
  assert.deepEqual(shadowLines(), [[notPin], [notPin]]);
});

// new behaviour: card #352 repair: the shadow measures Light against the complete Full pair on the light head, and a
// Codex light seat's model is trusted only from its native proof.
test('job-evidence: the Light shadow needs both Full seats valid on its head and a natively verified Codex light seat', () => {
  // The fixture, light seats and line reader mirror the test above, whose body this change leaves as it is.
  const lightPolicy = `${JSON.stringify({ ...JSON.parse(FIXTURE_LANE_POLICY), lightCode: { paths: ['src/'], tests: [], surfaces: [] } }, null, 2)}\n`;
  const { dir, git, base, head: lightHead } = makeGitFixture('light-shadow-pair', { engine: true, mainFiles: { '.agents/lane-policy.json': lightPolicy }, branchFiles: { 'src/a.mjs': 'export const a = 1;\n' } });
  const finding = (line, summary) => ({ file: 'src/a.mjs', line, verdict: 'CONFIRMED', lens: 'constraint', summary, failure_scenario: `${summary} on a call.` });
  const repaired = finding(10, 'The repaired defect');
  const dismissed = finding(40, 'The dismissed defect');
  writeFiles(dir, { 'src/a.mjs': 'export const a = 2;\n' });
  git('commit', '-q', '-am', 'repair');
  const repairedHead = git('rev-parse', 'HEAD');

  const crossReview = join(dir, '.claude', 'worklog', 'job/1203-cross-review');
  // Lays out the Full attempts on the light head in order, then a passing pair on the repaired head so the render passes.
  const layFull = (...attempts) => {
    rmSync(crossReview, { recursive: true, force: true });
    attempts.forEach((options, index) => writeValidReviewAttempt(dir, { base, head: lightHead, attempt: `r${index + 1}`, ...options }));
    writeValidReviewAttempt(dir, { base, head: repairedHead, attempt: `r${attempts.length + 1}`, supplementalFindings: [dismissed] });
    return join(crossReview, 'r1');
  };
  const lightDir = join(dir, '.claude', 'worklog', 'job/1203-light-shadow', 'r1', 'light');
  const placeClaudeLight = () => {
    rmSync(lightDir, { recursive: true, force: true });
    const staged = writeValidReviewAttempt(join(scratch, 'light-shadow-pair-seat'), {
      base, head: lightHead, attempt: 'light', seats: ['supplemental'], supplementalRuntime: 'claude',
      supplementalFindings: [finding(12, 'The defect the light seat saw')],
    });
    mkdirSync(dirname(lightDir), { recursive: true });
    cpSync(join(staged, 'supplemental'), lightDir, { recursive: true });
    const result = JSON.parse(readFileSync(join(lightDir, 'result.json'), 'utf8'));
    writeFileSync(join(lightDir, 'result.json'), JSON.stringify({ ...result, modelUsage: { 'claude-sonnet-5-5': { inputTokens: 1000, outputTokens: 200, costUSD: 0.01 } } }));
    writeFileSync(join(lightDir, 'light.json'), JSON.stringify({ runtime: 'claude', model: 'sonnet' }));
  };
  // A relay Codex light seat copied from the Full attempt's primary, naming the pinned model in light.json.
  const placeRelayCodexLight = (fullAttempt) => {
    rmSync(lightDir, { recursive: true, force: true });
    mkdirSync(dirname(lightDir), { recursive: true });
    cpSync(join(fullAttempt, 'primary'), lightDir, { recursive: true });
    writeFileSync(join(lightDir, 'light.json'), JSON.stringify({ runtime: 'codex', model: 'gpt-6.1-terra' }));
  };
  const shadowLines = () => [
    runCli(dir, [...RENDER, '--codex-native-verified', ...recordOption(dir, [{ id: 'F1', disposition: 'dismissed' }])]),
    runCli(dir, ['--render-evidence', '--no-checks']),
  ].map((run) => {
    assert.equal(run.status, EXIT_OK, said(run));
    return run.stdout.split('\n').filter((line) => line.startsWith('Light shadow:'));
  });
  const noFull = 'Light shadow: unavailable (no Full attempt on the light head)';

  // (a) A valid primary alone on the light head, its supplemental's outcome failed.
  layFull({ primaryFindings: [repaired], supplementalFindings: [dismissed], supplementalError: true });
  placeClaudeLight();
  assert.deepEqual(shadowLines(), [[noFull], [noFull]], 'a Full pair whose supplemental failed on the light head');

  // (b) Positive control: the pair split across two attempts frozen on the light head is complete.
  layFull({ seats: ['primary'], primaryFindings: [repaired] }, { seats: ['supplemental'], supplementalFindings: [dismissed] });
  const measured = `Light shadow: head=${lightHead} runtime=claude model=claude-sonnet-5-5 full=2 light=1 caught=1`;
  assert.deepEqual(shadowLines(), [[measured], [measured]], 'a Full pair split across attempts on the light head');

  // (c) A Codex light seat whose outcome carries only the relay, with no native proof.
  const fullAttempt = layFull({ primaryFindings: [repaired], supplementalFindings: [dismissed] });
  placeRelayCodexLight(fullAttempt);
  writeFileSync(join(lightDir, 'outcome.json'), makeOutcome({ seat: 'reviewer-supplemental', runtime: 'codex', threadId: 'th-primary-1' }));
  const events = join(lightDir, 'events.jsonl');
  writeFileSync(events, readFileSync(events, 'utf8').replace('completed: reviewer (', 'completed: reviewer-supplemental ('));
  const invalid = 'Light shadow: unavailable (light seat invalid)';
  assert.deepEqual(shadowLines(), [[invalid], [invalid]], 'a relay-only Codex light seat');

  // (d) A natively verified Codex light seat whose proof names another model than light.json and the pin.
  placeRelayCodexLight(fullAttempt);
  verifyNatively(lightDir, { attempt: 'r1', dir, role: 'reviewer-supplemental', model: 'gpt-6.2-sol' });
  const notPin = 'Light shadow: unavailable (model not the pin)';
  assert.deepEqual(shadowLines(), [[notPin], [notPin]], 'a native proof naming gpt-6.2-sol while light.json names gpt-6.1-terra');
});

// new behaviour
test('job-evidence: an unavailable lane admits code with its cause printed and refuses document', () => {
  const plain = makeGitFixture('lane-unavailable');
  const code = runCli(plain.dir, ['--no-checks', '--format', 'json', '--tier', 'code']);
  assert.notEqual(code.status, EXIT_INVALID, said(code));
  assert.match(said(code), /^Lane: unavailable \(.+\)$/m);
  const document = runCli(plain.dir, [...RENDER, '--tier', 'document']);
  assert.equal(document.status, EXIT_INVALID, said(document));
  assert.match(document.stderr, /--tier document is below the lane route unavailable/);
});

// new behaviour
test("ANTI-REGRESSION job-evidence: a Home job's lane runs the engine from the release cache its Home's locked main names, never FABRAIK_WORKFLOW_ROOT, and binds the Home main and release", (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-lane-', { home: {}, clone: {} });
  const cacheEnv = lockHomeLane(git, home, base);
  commitNote(git, worktree);
  const hostile = join(base, 'hostile-root');
  const marker = join(base, 'hostile-ran');
  writeFiles(hostile, { 'scripts/lane.mjs': stubEngine({ marker }) });

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'document'], '', { ...process.env, ...cacheEnv, FABRAIK_WORKFLOW_ROOT: hostile });

  assert.equal(existsSync(marker), false, 'the engine under FABRAIK_WORKFLOW_ROOT never runs');
  assert.notEqual(run.status, EXIT_INVALID, said(run));
  const line = `${laneLine({
    lane: 'document', route: 'inert', main: git(clone, 'rev-parse', 'origin/main'), head: git(worktree, 'rev-parse', 'HEAD'),
    policy: sha256(`${HOME_LANE_POLICY}\0enrolled`),
  })} homeMain=${git(home, 'rev-parse', 'origin/main')} release=${HOME_LOCK.digest}`;
  assert.ok(said(run).split('\n').includes(line), `${line}\n${said(run)}`);
  assert.match(JSON.parse(run.stdout).review.reviewLine, /^Review: tier=document /);
});

// new behaviour
test("ANTI-REGRESSION job-evidence: a Home job's product takes light-code from its Home's locked policy with no Fabraik file in the product", (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-light-', { home: {}, clone: {} });
  const product = { assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [] };
  // The top-level block leaves `src/` out, so only the product's own block can make the change light.
  const policy = `${JSON.stringify({
    schema: 1, direct: [], settingsSave: 'render', ...product, lightCode: { paths: ['lib/'], tests: [], surfaces: [] },
    products: { default: product, enrolled: { ...product, lightCode: { paths: ['src/'], tests: [], surfaces: [] } } },
  }, null, 2)}\n`;
  const cacheEnv = lockHomeLane(git, home, base, policy);
  writeFiles(worktree, { 'src/a.mjs': 'export const a = 1;\n' });
  git(worktree, 'add', 'src/a.mjs');
  git(worktree, 'commit', '-q', '-m', 'source');

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', { ...process.env, ...cacheEnv });

  assert.notEqual(run.status, EXIT_INVALID, said(run));
  const line = `${laneLine({
    lane: 'code', route: 'light-code', main: git(clone, 'rev-parse', 'origin/main'), head: git(worktree, 'rev-parse', 'HEAD'),
    policy: sha256(`${policy}\0enrolled`),
  })} homeMain=${git(home, 'rev-parse', 'origin/main')} release=${HOME_LOCK.digest}`;
  assert.ok(said(run).split('\n').includes(line), `${line}\n${said(run)}`);
  const fabraikFiles = git(worktree, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n')
    .filter((path) => /^(?:scripts|\.claude|\.agents)\//.test(path) && path !== '.agents/factory-settings.json');
  assert.deepEqual(fabraikFiles, [], 'the product holds no Fabraik file beyond its settings');
});

// new behaviour
test("ANTI-REGRESSION job-evidence: a Home job with no lock is judged by the lane engine on its Home's main, never the product's or FABRAIK_WORKFLOW_ROOT", (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-no-lock-', { home: {}, clone: {} });
  copyEngine(home);
  writeFiles(home, { '.agents/factory-manifest.json': `${JSON.stringify({ canonical: 'merzalimited/fabraik', entries: [] }, null, 2)}\n` });
  git(home, 'add', 'scripts', '.agents/factory-manifest.json');
  git(home, 'commit', '-q', '-m', 'installed workflow');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const { productMarker, hostileMarker, env } = hostileEngines({ base, clone, worktree, git });

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'sign-off'], '', env);

  assert.equal(existsSync(productMarker), false, "the product's own engine never runs");
  assert.equal(existsSync(hostileMarker), false, 'the engine under FABRAIK_WORKFLOW_ROOT never runs');
  assert.notEqual(run.status, EXIT_INVALID, said(run));
  const line = `${laneLine({
    lane: 'sign-off', route: 'sign-off', main: git(clone, 'rev-parse', 'origin/main'), head: git(worktree, 'rev-parse', 'HEAD'), policy: 'none',
  })} homeMain=${git(home, 'rev-parse', 'origin/main')}`;
  assert.ok(said(run).split('\n').includes(line), `${line}\n${said(run)}`);

  const refused = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', env);
  assert.equal(refused.status, EXIT_INVALID, said(refused));
  assert.match(refused.stderr, /--tier code is below the lane route sign-off/);
});

// new behaviour
test("ANTI-REGRESSION job-evidence: a Home job whose Home holds neither a lock nor an engine is unavailable, never judged by the product's engine or FABRAIK_WORKFLOW_ROOT", (t) => {
  const { base, clone, worktree, git } = homeJob(t, 'home-no-engine-', { home: {}, clone: {} });
  const { productMarker, hostileMarker, env } = hostileEngines({ base, clone, worktree, git });

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', env);

  assert.equal(existsSync(productMarker), false, "the product's own engine never runs");
  assert.equal(existsSync(hostileMarker), false, 'the engine under FABRAIK_WORKFLOW_ROOT never runs');
  assert.notEqual(run.status, EXIT_INVALID, said(run));
  assert.ok(said(run).split('\n').includes("Lane: unavailable (the Home's main holds neither .agents/fabraik-lock.json nor scripts/lane.mjs)"), said(run));

  const refused = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'document'], '', env);
  assert.equal(refused.status, EXIT_INVALID, said(refused));
  assert.match(refused.stderr, /--tier document is below the lane route unavailable/);
});

// new behaviour
test("ANTI-REGRESSION job-evidence: a Home job whose Home's main records an unreadable lock is refused with exit 2, never judged by the engine on the Home's main", (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-lost-lock-', { home: {}, clone: {} });
  copyEngine(home);
  writeFiles(home, {
    '.agents/factory-manifest.json': `${JSON.stringify({ canonical: 'merzalimited/fabraik', entries: [] }, null, 2)}\n`,
    '.agents/fabraik-lock.json': renderLock(HOME_LOCK),
  });
  git(home, 'add', 'scripts', '.agents/factory-manifest.json', '.agents/fabraik-lock.json');
  git(home, 'commit', '-q', '-m', 'installed workflow and lock');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const { productMarker, hostileMarker, env } = hostileEngines({ base, clone, worktree, git });
  // The blob is lost from the Home's store, as a partial clone or a damaged store would lose it.
  const id = git(home, 'rev-parse', 'origin/main:.agents/fabraik-lock.json');
  const blob = join(home, '.git', 'objects', id.slice(0, 2), id.slice(2));
  assert.ok(existsSync(blob), 'the lock is a loose object');
  rmSync(blob);

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'sign-off'], '', env);

  assert.equal(run.status, EXIT_INVALID, said(run));
  assert.match(run.stderr, /\.agents\/fabraik-lock\.json.*unreadable/s);
  assert.equal(existsSync(productMarker), false, "the product's own engine never runs");
  assert.equal(existsSync(hostileMarker), false, 'the engine under FABRAIK_WORKFLOW_ROOT never runs');
  assert.ok(!said(run).split('\n').some((line) => line.startsWith('Lane: sign-off')), said(run));
});

// new behaviour
test('ANTI-REGRESSION job-evidence: a Home lock whose digest is not sha256: and 64 lowercase hex digits is refused with exit 2 before any release cache path is built', (t) => {
  const { base, home, worktree, git } = homeJob(t, 'home-bad-digest-', { home: {}, clone: {} });
  commitNote(git, worktree);
  const marker = join(base, 'cache-engine-ran');
  const cacheBase = join(base, 'cache');
  // `sha256:../../x` would, joined into the cache path, land on releases/x.
  writeFiles(join(cacheBase, 'fabraik', 'releases', 'x'), { 'scripts/lane.mjs': stubEngine({ marker }) });
  const env = { ...process.env, HOME: join(base, 'user'), USERPROFILE: join(base, 'user'), XDG_CACHE_HOME: cacheBase, LOCALAPPDATA: cacheBase };
  const digests = ['sha256:../../x', `sha256:${'a'.repeat(63)}`, `sha256:${'A'.repeat(64)}`];
  digests.forEach((digest, index) => {
    writeFiles(home, {
      '.agents/fabraik-lock.json': renderLock({ ...HOME_LOCK, digest }),
      '.agents/lane-policy.json': `${HOME_LANE_POLICY}${' '.repeat(index)}`,
    });
    git(home, 'add', '.agents/fabraik-lock.json', '.agents/lane-policy.json');
    git(home, 'commit', '-q', '-m', `bad digest ${index}`);
    git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', env);

    assert.equal(run.status, EXIT_INVALID, `${digest}: ${said(run)}`);
    assert.match(run.stderr, /the lock digest must be sha256: and 64 lowercase hex digits/, digest);
    assert.equal(existsSync(marker), false, `${digest}: no engine runs`);
  });
});

// new behaviour
test('ANTI-REGRESSION job-evidence: a Home lock that is not strict UTF-8 is refused with exit 2, its digest valid', (t) => {
  const { base, home, worktree, git } = homeJob(t, 'home-lock-bytes-', { home: {}, clone: {} });
  commitNote(git, worktree);
  const cacheBase = join(base, 'cache');
  const env = { ...process.env, HOME: join(base, 'user'), USERPROFILE: join(base, 'user'), XDG_CACHE_HOME: cacheBase, LOCALAPPDATA: cacheBase };
  // The tag holds one 0xff byte, which no UTF-8 sequence begins with; the rest of the lock is valid.
  const text = renderLock({ ...HOME_LOCK, tag: 'v1.4.0-X' });
  const lock = Buffer.from(text);
  lock[text.indexOf('-X') + 1] = 0xff;
  writeFiles(home, { '.agents/lane-policy.json': HOME_LANE_POLICY });
  writeFileSync(join(home, '.agents', 'fabraik-lock.json'), lock);
  git(home, 'add', '.agents/fabraik-lock.json', '.agents/lane-policy.json');
  git(home, 'commit', '-q', '-m', 'lock with a 0xff byte');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', env);

  assert.equal(run.status, EXIT_INVALID, said(run));
  assert.match(run.stderr, /the lock is not UTF-8 JSON/);
});

// new behaviour
test('ANTI-REGRESSION job-evidence: a Home checkout the Home refuses starts no product engine', (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-refused-', { home: {}, clone: {} });
  const cacheEnv = lockHomeLane(git, home, base);
  // The entry keeps its repositoryId but is no longer coordinated, which the Home refuses.
  const list = JSON.parse(readFileSync(join(home, '.agents', 'home-projects.json'), 'utf8'));
  list.projects[0].coordinated = false;
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify(list));
  const marker = join(base, 'product-engine-ran');
  // The archive takes scripts/lib beside the launcher, so the stub needs that folder to unpack.
  writeFiles(clone, { 'scripts/lane.mjs': stubEngine({ marker }), 'scripts/lib/stub.mjs': '' });
  git(clone, 'add', 'scripts/lane.mjs', 'scripts/lib/stub.mjs');
  git(clone, 'commit', '-q', '-m', 'product engine');
  git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  commitNote(git, worktree);

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code'], '', { ...process.env, ...cacheEnv });

  assert.equal(existsSync(marker), false, "the product's own engine never runs for a refused Home checkout");
  assert.equal(run.status, EXIT_INVALID, said(run));
});

// new behaviour
test('ANTI-REGRESSION job-evidence: a Home checkout the Home admits is still admitted and reported under an inherited GIT_DIR and GIT_WORK_TREE naming another repository', (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-scrubbed-', { home: {}, clone: {} });
  const cacheEnv = lockHomeLane(git, home, base);
  commitNote(git, worktree);
  const other = makeGitFixture('home-scrubbed-other', { branchFiles: { 'scripts/lib/other.mjs': 'export const other = 2;\n' } });
  const head = git(worktree, 'rev-parse', 'HEAD');
  assert.notEqual(head, other.head, 'the two checkouts hold different heads');

  const run = runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'document'], '',
    { ...process.env, ...cacheEnv, GIT_DIR: join(other.dir, '.git'), GIT_WORK_TREE: other.dir });

  assert.notEqual(run.status, EXIT_INVALID, said(run));
  const line = `${laneLine({
    lane: 'document', route: 'inert', main: git(clone, 'rev-parse', 'origin/main'), head,
    policy: sha256(`${HOME_LANE_POLICY}\0enrolled`),
  })} homeMain=${git(home, 'rev-parse', 'origin/main')} release=${HOME_LOCK.digest}`;
  assert.ok(said(run).split('\n').includes(line), `${line}\n${said(run)}`);
  const report = JSON.parse(run.stdout.slice(0, run.stdout.lastIndexOf('}') + 1));
  assert.equal(report.head, head, said(run));
});

// new behaviour: a Home job's reviewer runs at the Home root and reads the job worktree through `git -C`, so its proof
// names the Home as the process folder and the worktree as the checkout it reviewed.
test('ANTI-REGRESSION job-evidence: a Home job credits a direct-exec review run at its Home root for its own worktree and refuses one bound to another checkout or process folder', (t) => {
  const { base, home, clone, worktree, git } = homeJob(t, 'home-review-', { home: {}, clone: {} });
  const env = { ...process.env, ...lockHomeLane(git, home, base) };
  commitNote(git, worktree);
  const head = git(worktree, 'rev-parse', 'HEAD');
  const attempt = 'r1';
  // The attempt sits only in the Home's per-project worklog, where review-pair --project writes it.
  const attemptDir = join(home, '.claude', 'worklog', 'enrolled', 'job/7-cross-review', attempt);
  const primaryDir = join(attemptDir, 'primary');
  mkdirSync(primaryDir, { recursive: true });
  const prompt = buildReviewDispatch({
    seat: 'reviewer', issue: 7, base: git(worktree, 'merge-base', 'origin/main', 'HEAD'), head, outDir: attemptDir,
    peerDir: join(attemptDir, 'supplemental'), plan: join(home, '.claude', 'worklog', 'enrolled', 'job-7-plan.md'),
    pending: 'nothing', checkout: longRealpath(worktree),
  });
  const review = `${JSON.stringify({ findings: [], dismissed: [], failure_trace: 'Traced the Home review path.' })}\n\n${DONE}\n`;
  const threadId = '01a2310c-0100-7000-8000-000000000009'; // 2026-12-01T10:00:00.000Z, makeOutcome's launch instant
  const events = [
    { type: 'thread.started', thread_id: threadId },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: review } },
    { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3 } },
  ].map((event) => JSON.stringify(event)).join('\n') + '\n';
  writeFiles(primaryDir, { 'prompt.md': prompt, 'review.md': review, 'events.jsonl': events });
  const model = 'gpt-6.2-sol';
  const effort = 'high';
  const runBoundTo = ({ physicalCwd, checkout }) => {
    writeFileSync(join(primaryDir, 'outcome.json'), JSON.stringify({
      ...JSON.parse(makeOutcome({ threadId })), model, effort, transport: 'direct-exec', nativeVerification: 'verified',
      nativeProof: {
        version: 2, transport: 'direct-exec', attempt, threadId, role: 'reviewer', model, effort, physicalCwd, checkout,
        reviewSha256: sha256(review), promptSha256: sha256(prompt), eventsSha256: sha256(events),
      },
    }));
    return runCli(worktree, ['--no-checks', '--format', 'json', '--tier', 'code', '--review-attempt', attempt], '', env);
  };

  const credited = runBoundTo({ physicalCwd: longRealpath(home), checkout: longRealpath(worktree) });
  assert.equal(credited.status, EXIT_OK, said(credited));
  assert.deepEqual(JSON.parse(credited.stdout).review.seats.map(({ seat, runtime, verificationState }) => ({ seat, runtime, verificationState })),
    [{ seat: 'reviewer', runtime: 'codex', verificationState: 'valid' }], said(credited));

  for (const [label, binding] of /** @type {const} */ ([
    ['another checkout', { physicalCwd: longRealpath(home), checkout: longRealpath(clone) }],
    ['a process folder other than the Home', { physicalCwd: longRealpath(worktree), checkout: longRealpath(worktree) }],
  ])) {
    const refused = runBoundTo(binding);
    assert.equal(refused.status, EXIT_INVALID, `a Home review bound to ${label} was credited: ${said(refused)}`);
    assert.match(refused.stderr, /r1\/reviewer\b.*invalid standalone Codex proof.*checkout/i, label);
  }
});

// Fixtures for `--pre-review`: a worklog of one mutation triplet (pass, red, restored on lines 1 to 3) and a declaration file.
const PRE_TITLE = 'foo works when set';
const PRE_COMMAND = ['node', '--test', '--test-name-pattern=foo works', 'scripts/lib/x.test.mjs'];
const pickedBy = (pattern) => ({ command: ['node', '--test', `--test-name-pattern=${pattern}`, 'scripts/lib/x.test.mjs'] });
const PRE_RED_DIFF = 'aaaa1111bbbb2222';
const encodeTests = (summary) => `\`${encodeURIComponent(JSON.stringify(summary))}\``;
const FAILING_TESTS = encodeTests({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [['x.test.mjs', PRE_TITLE, 0, 'fail']] });
/** @param {string[]} titles the titles a red run records as failed */
const failingTests = (...titles) => encodeTests({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: titles.length, nested: 0, notPassed: titles.map((title) => ['x.test.mjs', title, 0, 'fail']) });
const PASSING_TESTS = encodeTests({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] });

/**
 * Writes the triplet's three receipts over the fixture's ignored worklog.
 * @param {{ dir: string, head: string }} fixture
 * @param {{ pass?: object, red?: object, restored?: object }} [overrides]
 */
function writeTriplet(fixture, { pass = {}, red = {}, restored = {} } = {}) {
  const common = { command: PRE_COMMAND, head: fixture.head };
  const receipts = [
    makeReceipt({ ...common, label: 'pass', ...pass }),
    makeReceipt({ ...common, label: 'red', outcome: 'exit 1', tree: 'dirty', diff: PRE_RED_DIFF, tests: FAILING_TESTS, ...red }),
    makeReceipt({ ...common, label: 'restored', ...restored }),
  ];
  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'), `${receipts.join('\n')}\n`);
}

/** @param {string} name @param {Parameters<typeof writeTriplet>[1]} [overrides] */
function preReviewFixture(name, overrides) {
  const fixture = makeGitFixture(name);
  writeTriplet(fixture, overrides);
  return { ...fixture, evidence: join(scratch, `${name}-evidence.json`) };
}

const triplet = (overrides = {}) => ({ test: PRE_TITLE, pass: 1, red: 2, restored: 3, ...overrides });
const newTest = (title = PRE_TITLE) => ({ title, label: 'new behaviour' });

/**
 * @param {{ dir: string, evidence: string }} fixture
 * @param {unknown} declaration an object, written as JSON, raw text, or null for `--evidence none`
 */
function runPreReview(fixture, declaration, extra = []) {
  if (declaration !== null) writeFileSync(fixture.evidence, typeof declaration === 'string' ? declaration : JSON.stringify(declaration));
  /** @type {string[]} */ const out = [];
  /** @type {string[]} */ const err = [];
  const status = main(['--pre-review', '--evidence', declaration === null ? 'none' : fixture.evidence, ...extra], {
    cwd: fixture.dir,
    output: { log: (text) => out.push(text), error: (text) => err.push(text) },
  });
  return { status, lines: out.join('\n').split('\n').filter((line) => line !== ''), stderr: err.join('\n') };
}

const lastLine = (text) => text.trimEnd().split('\n').pop() ?? '';
const fieldLines = (result) => result.lines.filter((line) => /^(?:tests|mutations)\[\d+\]\./.test(line));

// new behaviour
test('pre-review: a declaration whose mutation triplets and test labels hold passes', () => {
  const fixture = preReviewFixture('pre-review-holds', {
    pass: pickedBy('(?:foo|bar) works'),
    red: { ...pickedBy('(?:foo|bar) works'), diff: `${PRE_RED_DIFF}->cccc3333dddd4444`, tests: failingTests(PRE_TITLE, 'bar works') },
    restored: pickedBy('(?:foo|bar) works'),
  });
  const result = runPreReview(fixture, {
    tests: [newTest(), { title: 'bar works', label: 'existing behaviour' }, newTest('baz works')],
    mutations: [triplet(), triplet({ test: 'bar works' })],
  });
  assert.equal(result.status, EXIT_OK, result.stderr);
  assert.match(result.lines[0], /^pre-review: head [0-9a-f]{40} base [0-9a-f]{40}$/);
  assert.ok(result.lines.includes(`test "${PRE_TITLE}": new behaviour`), result.lines.join('\n'));
  assert.ok(result.lines.includes('test "bar works": existing behaviour'));
  assert.ok(result.lines.includes('test "baz works": new behaviour'));
  assert.ok(result.lines.includes(`mutation "${PRE_TITLE}": proven (pass line 1, red line 2, restored line 3)`));
  assert.ok(result.lines.includes('mutation "bar works": proven (pass line 1, red line 2, restored line 3)'));
  assert.equal(result.lines.at(-1), 'pre-review: ready');
  assert.equal(result.stderr, '');

  const none = main(['--pre-review', '--evidence', 'none'], { cwd: fixture.dir, output: { log: () => {}, error: () => {} } });
  assert.equal(none, EXIT_OK);
});

// new behaviour
test('pre-review: each broken mutation triplet field is refused by name', () => {
  const other = [...PRE_COMMAND, 'extra'];
  const unrelated = ['node', '--test', '--test-name-pattern=unrelated', 'scripts/lib/x.test.mjs'];
  /** @type {[string, object, object?][]} */
  const cases = [
    ['pass.scope', { pass: { scope: 'unknown' } }],
    ['red.scope', { red: { scope: 'unknown' } }],
    ['restored.scope', { restored: { scope: 'unknown' } }],
    ['red.command', { red: { command: other } }],
    ['restored.command', { restored: { command: other } }],
    ['selection', { pass: { command: unrelated }, red: { command: unrelated }, restored: { command: unrelated } }],
    // The pattern selects another declared test, not the mutation's own.
    ['selection', { red: { tests: failingTests('bar works') } }, triplet({ test: 'bar works' })],
    ['red.tests', { red: { tests: 'unread' } }],
    ['red.tests', { red: { tests: PASSING_TESTS } }],
    ['head', { red: { head: HEAD_B } }],
    ['head', { red: { head: `${HEAD_A}->${HEAD_B}` } }],
    ['pass.outcome', { pass: { outcome: 'exit 1' } }],
    ['restored.outcome', { restored: { outcome: 'exit 1' } }],
    ['red.outcome', { red: { outcome: 'exit 0' } }],
    ['order', {}, triplet({ pass: 2, red: 1 })],
    ['red.diff', { red: { diff: 'none' } }],
    ['red.diff', { red: { diff: `none->${PRE_RED_DIFF}` } }],
    ['red.diff', { pass: { tree: 'dirty', diff: PRE_RED_DIFF }, restored: { tree: 'dirty', diff: PRE_RED_DIFF } }],
    ['restored.diff', { restored: { tree: 'dirty', diff: 'cccc3333dddd4444' } }],
    ['restored.diff', { restored: { tree: 'dirty', diff: 'unknown' } }],
  ];
  cases.forEach(([field, receipts, mutation], index) => {
    const fixture = preReviewFixture(`pre-review-broken-${index}`, receipts);
    const result = runPreReview(fixture, { tests: [newTest()], mutations: [mutation ?? triplet()] });
    const label = `${field} case ${index}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    assert.deepEqual(fieldLines(result).map((line) => line.split(':')[0]), [`mutations[0].${field}`], label);
    assert.equal(result.lines.at(-1), 'pre-review: owed (1)', label);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  });

  // A timeout the logger can write carries `tests=unread`: both its tests and its outcome are refused.
  const timedOut = preReviewFixture('pre-review-timed-out', { red: { outcome: 'timed out after 180s', tests: 'unread' } });
  const timeout = runPreReview(timedOut, { tests: [newTest()], mutations: [triplet()] });
  assert.equal(timeout.status, EXIT_OWED, timeout.stderr);
  assert.deepEqual(fieldLines(timeout).map((line) => line.split(':')[0]), ['mutations[0].red.tests', 'mutations[0].red.outcome'], timeout.lines.join(' / '));
  assert.ok(!timeout.lines.some((line) => line.startsWith('mutation ')), timeout.lines.join(' / '));

  // A command without a name pattern is advised, never failed, and the restored fingerprint's change after `->` is not compared.
  const bare = ['node', '--test', 'scripts/lib/x.test.mjs'];
  const fixture = preReviewFixture('pre-review-no-pattern', {
    pass: { command: bare }, red: { command: bare }, restored: { command: bare, tree: 'dirty', diff: 'none->cccc3333dddd4444' },
  });
  const advised = runPreReview(fixture, { tests: [newTest()], mutations: [triplet()] });
  assert.equal(advised.status, EXIT_OK, advised.stderr);
  assert.ok(advised.lines.includes('mutations[0].selection: not machine-checked'), advised.lines.join('\n'));
  assert.equal(advised.lines.at(-1), 'pre-review: ready');
});

// new behaviour
test('pre-review: malformed pass or restored starting fingerprints are refused by name', () => {
  for (const [index, [tree, diff]] of [['dirty', 'garbage'], ['clean', '0123456789abcdef'], ['unknown', 'none']].entries()) {
    const fixture = preReviewFixture(`pre-review-malformed-start-${index}`, { pass: { tree, diff }, restored: { tree, diff } });
    const result = runPreReview(fixture, { tests: [newTest()], mutations: [triplet()] });
    const label = `tree=${tree} diff=${diff}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    const named = fieldLines(result).map((line) => line.split(':')[0]);
    assert.ok(named.includes('mutations[0].pass.diff'), label);
    assert.ok(named.includes('mutations[0].restored.diff'), label);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  }
});

// new behaviour
test('pre-review: a red run whose recorded failures leave out the declared test is refused by name', () => {
  const grouped = pickedBy('(?:foo|bar) works');
  const fixture = preReviewFixture('pre-review-red-other-test', { pass: grouped, red: { ...grouped, tests: failingTests('bar works') }, restored: grouped });
  const result = runPreReview(fixture, { tests: [newTest(), newTest('bar works')], mutations: [triplet()] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OWED, label);
  assert.deepEqual(fieldLines(result).map((line) => line.split(':')[0]), ['mutations[0].red.tests'], label);
  assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
});

// new behaviour
test('pre-review: a red run that did not fail the declared test is refused by name', () => {
  const grouped = pickedBy('(?:foo|bar) works');
  const skipped = encodeTests({ pass: 0, skip: 1, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [['x.test.mjs', 'foo works', 0, 'skip'], ['x.test.mjs', 'bar works', 0, 'fail']] });
  const fixture = preReviewFixture('pre-review-red-not-failed', { pass: grouped, red: { ...grouped, tests: skipped }, restored: grouped });
  const result = runPreReview(fixture, { tests: [newTest('foo works'), newTest('bar works')], mutations: [triplet({ test: 'foo works' })] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OWED, label);
  assert.deepEqual(fieldLines(result).map((line) => line.split(':')[0]), ['mutations[0].red.tests'], label);
  assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
});

// new behaviour
test('pre-review: a nested declared test recorded by its leaf name is left to the reviewer, not refused', () => {
  const picked = pickedBy('suite nested fails');
  const nested = encodeTests({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 2, nested: 1, notPassed: [['x.test.mjs', 'suite', 0, 'fail'], ['x.test.mjs', 'nested fails', 1, 'fail']] });
  const fixture = preReviewFixture('pre-review-red-nested', { pass: picked, red: { ...picked, tests: nested }, restored: picked });
  const result = runPreReview(fixture, { tests: [newTest('suite nested fails')], mutations: [triplet({ test: 'suite nested fails' })] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OK, label);
  assert.deepEqual(fieldLines(result).filter((line) => line.startsWith('mutations[0].red.tests:')), ['mutations[0].red.tests: not machine-checked'], label);
  assert.equal(result.lines.at(-1), 'pre-review: ready', label);
});

// Fixtures for a Vitest mutation: run-log's `main` writes each receipt in a `makeGitFixture` repository, with real Git and
// a Vitest child that writes the planted report where run-log's RUN_LOG_VITEST_REPORT names.
const VITEST_A = 'adds two numbers';
const VITEST_B = 'subtracts two numbers';
const VITEST_COMMAND = ['npx', 'vitest', 'run', 'a.test.ts', '--reporter=default'];
const RUN_LOG_ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'RUN_LOG_RERUN_REASON' && key !== 'RUN_LOG_TEMP'));
/** @param {string} file @param {string} title */
const vitestPassing = (file, title) => ({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], executed: [[file, title, title, 'pass', 1, [], 0]] });
/** @param {string} file @param {string} title */
const vitestFailing = (file, title) => ({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [[file, title, 0, 'fail', 'ERR_ASSERTION', 'expected 3 to be 4']], executed: [[file, title, title, 'fail', 1, [], 0]] });

/** @param {string} name */
function vitestFixture(name) {
  const fixture = makeGitFixture(name, { mainFiles: { 'a.test.ts': '' } });
  return { ...fixture, evidence: join(scratch, `${name}-evidence.json`), file: join(fixture.dir, 'a.test.ts') };
}

/** @param {{ dir: string }} fixture @param {string} label @param {string} title @param {object} report @param {number} status */
function vitestReceipt(fixture, label, title, report, status) {
  const spawn = (file, args, options) => {
    if (file === 'git') return spawnSync(file, args, options);
    writeFileSync(options.env.RUN_LOG_VITEST_REPORT, `${JSON.stringify(report)}\n`);
    return { status };
  };
  runLog(['--exact-test', title, label, '--', ...VITEST_COMMAND], { spawnSync: spawn, cwd: fixture.dir, env: RUN_LOG_ENV, platform: 'linux', output: { log: () => {}, error: () => {} } });
}

// The red receipt runs with the branch file changed; the restored one with it put back.
/** @param {{ dir: string }} fixture @param {() => void} red */
function mutated(fixture, red) {
  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 2;\n');
  red();
  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 1;\n');
}

// The worklog line of each labelled receipt, 0 for none: a reasons line may sit between receipts.
/** @param {{ dir: string }} fixture */
function vitestTriplet(fixture, test = VITEST_A) {
  const log = join(fixture.dir, '.claude', 'worklog', 'job_1203.md');
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n') : [];
  const at = (label) => lines.findIndex((line) => line.startsWith('- ') && line.includes(` | ${label} | `)) + 1;
  return { test, pass: at('pass'), red: at('red'), restored: at('restored') };
}

// new behaviour: three real run-log receipts of one Vitest test prove its mutation as Node receipts do.
test('pre-review proves a mutation from three run-log receipts of a Vitest command', () => {
  const fixture = vitestFixture('pre-review-vitest-proven');
  vitestReceipt(fixture, 'pass', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
  mutated(fixture, () => vitestReceipt(fixture, 'red', VITEST_A, vitestFailing(fixture.file, VITEST_A), 1));
  vitestReceipt(fixture, 'restored', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
  const mutation = vitestTriplet(fixture);
  const result = runPreReview(fixture, { tests: [newTest(VITEST_A)], mutations: [mutation] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OK, label);
  assert.deepEqual(fieldLines(result), [], label);
  assert.ok(result.lines.includes(`mutation "${VITEST_A}": proven (pass line ${mutation.pass}, red line ${mutation.red}, restored line ${mutation.restored})`), label);
  assert.equal(result.lines.at(-1), 'pre-review: ready', label);
});

// new behaviour: a Vitest triplet whose receipts lack a checked `exact`, or select different tests, is not proven.
test('pre-review refuses a Vitest mutation whose receipts did not record a checked selection', () => {
  const unread = 'the Vitest run did not record a checked exact selection (unread)';
  /** @param {string} name @param {(fixture: ReturnType<typeof vitestFixture>) => void} record @param {string} test @param {string[]} expected */
  const refused = (name, record, test, expected) => {
    const fixture = vitestFixture(name);
    record(fixture);
    const result = runPreReview(fixture, { tests: [newTest(test)], mutations: [vitestTriplet(fixture, test)] });
    const label = `${name}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    for (const line of expected) assert.ok(result.lines.includes(line), `${line}\n${label}`);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  };

  // The red run also ran another test, so run-log recorded its outcomes unread.
  refused('pre-review-vitest-over-selected', (fixture) => {
    vitestReceipt(fixture, 'pass', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
    mutated(fixture, () => vitestReceipt(fixture, 'red', VITEST_A, {
      pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0,
      notPassed: [[fixture.file, VITEST_A, 0, 'fail', 'ERR_ASSERTION', 'expected 3 to be 4']],
      executed: [[fixture.file, VITEST_A, VITEST_A, 'fail', 1, [], 0], [fixture.file, VITEST_B, VITEST_B, 'pass', 2, [], 0]],
    }, 1));
    vitestReceipt(fixture, 'restored', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
  }, VITEST_A, [`mutations[0].red.tests: ${unread}`]);

  // A pass receipt of the same command that recorded no outcomes.
  refused('pre-review-vitest-unread-pass', (fixture) => {
    mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
    writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'), `${makeReceipt({ label: 'pass', command: VITEST_COMMAND, head: fixture.head })}\n`);
    mutated(fixture, () => vitestReceipt(fixture, 'red', VITEST_A, vitestFailing(fixture.file, VITEST_A), 1));
    vitestReceipt(fixture, 'restored', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
  }, VITEST_A, [`mutations[0].pass.tests: ${unread}`]);

  // The same command, but pass and restored ran A while red ran B; the declaration names B.
  refused('pre-review-vitest-other-test', (fixture) => {
    vitestReceipt(fixture, 'pass', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
    mutated(fixture, () => vitestReceipt(fixture, 'red', VITEST_B, vitestFailing(fixture.file, VITEST_B), 1));
    vitestReceipt(fixture, 'restored', VITEST_A, vitestPassing(fixture.file, VITEST_A), 0);
  }, VITEST_B, [
    `mutations[0].red.tests: the Vitest run selected "${VITEST_B}" in a.test.ts, not the pass run's`,
    `mutations[0].selection: the Vitest runs selected "${VITEST_A}" in a.test.ts, not the declared test "${VITEST_B}"`,
  ]);

  // A persisted receipt whose summary records two passes beside an `exact` naming one test is no receipt.
  const fixture = vitestFixture('pre-review-vitest-contradicted');
  const contradicted = encodeTests({ pass: 2, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: ['a.test.ts', VITEST_A, VITEST_A, 0] });
  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'), `${makeReceipt({ label: 'pass', command: VITEST_COMMAND, head: fixture.head, tests: contradicted })}\n`);
  const malformed = runPreReview(fixture, { tests: [newTest(VITEST_A)], mutations: [{ test: VITEST_A, pass: 1, red: 1, restored: 1 }] });
  assert.equal(malformed.status, EXIT_INVALID, `${malformed.lines.join(' / ')} ${malformed.stderr}`);
  assert.ok(malformed.stderr.includes('malformed receipt at line 1'), malformed.stderr);

  // An exit-0 receipt whose summary is the named test's fail is no receipt.
  const failShapeFixture = vitestFixture('pre-review-vitest-exit0-fail');
  const failShape = encodeTests({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [['a.test.ts', VITEST_A, 0, 'fail']], exact: ['a.test.ts', VITEST_A, VITEST_A, 0] });
  mkdirSync(join(failShapeFixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(failShapeFixture.dir, '.claude', 'worklog', 'job_1203.md'), `${makeReceipt({ label: 'pass', command: VITEST_COMMAND, head: failShapeFixture.head, outcome: 'exit 0', tests: failShape })}\n`);
  const failShaped = runPreReview(failShapeFixture, { tests: [newTest(VITEST_A)], mutations: [{ test: VITEST_A, pass: 1, red: 1, restored: 1 }] });
  assert.equal(failShaped.status, EXIT_INVALID, `${failShaped.lines.join(' / ')} ${failShaped.stderr}`);
  assert.ok(failShaped.stderr.includes('malformed receipt at line 1'), failShaped.stderr);
});

// Fixtures for a Playwright mutation: run-log's `main` writes each receipt in a `makeGitFixture` repository, with real
// Git and a Playwright child that writes the planted report where PLAYWRIGHT_JSON_OUTPUT_FILE names.
const PLAYWRIGHT_A = 'saves the booking';
const PLAYWRIGHT_B = 'cancels the booking';
/** @param {string} grep */
const playwrightCommand = (grep) => ['npx', 'playwright', 'test', 'a.spec.ts', '--reporter=list', '--grep', grep];
// The variables run-log refuses a Playwright run under or sets itself, taken out whatever their case, so no host value
// decides a case.
const PLAYWRIGHT_VARIABLES = ['PW_TEST_REPORTER', 'PWTEST_WATCH', 'PWPAUSE', 'PWDEBUG', 'NPM_CONFIG_PWDEBUG', 'NPM_PACKAGE_CONFIG_PWDEBUG', 'PLAYWRIGHT_JSON_OUTPUT_FILE', 'PLAYWRIGHT_JSON_OUTPUT_NAME'];
const PLAYWRIGHT_ENV = Object.fromEntries(Object.entries(RUN_LOG_ENV).filter(([key]) => !PLAYWRIGHT_VARIABLES.includes(key.toUpperCase())));

// Playwright's JSON report of `specs` in a.spec.ts, each one test entry of one attempt inside its `describes`, as
// run-log.test.mjs's playwrightReport writes it.
/** @param {string} dir @param {{ title: string, describes?: string[], project?: string, passed?: boolean }[]} specs */
function playwrightReport(dir, specs) {
  /** @typedef {{ title: string, file: string, line: number, column: number, specs: object[], suites: PlaywrightSuite[] }} PlaywrightSuite */
  /** @type {PlaywrightSuite} */
  const fileSuite = { title: 'a.spec.ts', file: 'a.spec.ts', line: 0, column: 0, specs: [], suites: [] };
  for (const { title, describes = [], project = 'chromium', passed = true } of specs) {
    let suite = fileSuite;
    for (const describe of describes) {
      /** @type {PlaywrightSuite} */
      const child = { title: describe, file: 'a.spec.ts', line: 3, column: 1, specs: [], suites: [] };
      suite.suites.push(child);
      suite = child;
    }
    const attempt = passed ? { status: 'passed', retry: 0, errors: [] } : { status: 'failed', retry: 0, error: { message: 'expected 3 to be 4' }, errors: [{ message: 'expected 3 to be 4' }] };
    suite.specs.push({ title, file: 'a.spec.ts', tests: [{ projectId: project, projectName: project, expectedStatus: 'passed', status: passed ? 'expected' : 'unexpected', results: [attempt] }] });
  }
  return { config: { rootDir: dir.replaceAll('\\', '/') }, suites: [fileSuite], errors: [] };
}

/** @param {string} name */
function playwrightFixture(name) {
  const fixture = makeGitFixture(name, { mainFiles: { 'a.spec.ts': '' } });
  return { ...fixture, evidence: join(scratch, `${name}-evidence.json`) };
}

/** @param {{ dir: string }} fixture @param {string} label @param {string} title @param {object} report @param {number} status */
function playwrightReceipt(fixture, label, title, report, status, grep = 'booking') {
  const spawn = (file, args, options) => {
    if (file === 'git') return spawnSync(file, args, options);
    writeFileSync(options.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify(report, undefined, 2));
    return { status };
  };
  runLog(['--exact-test', title, label, '--', ...playwrightCommand(grep)], { spawnSync: spawn, cwd: fixture.dir, env: PLAYWRIGHT_ENV, platform: 'linux', output: { log: () => {}, error: () => {} } });
}

// new behaviour: three real run-log receipts of one Playwright test prove its mutation, its selection machine-checked.
test('pre-review proves a mutation from three run-log receipts of a Playwright command', () => {
  const fixture = playwrightFixture('pre-review-playwright-proven');
  playwrightReceipt(fixture, 'pass', PLAYWRIGHT_A, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_A }]), 0);
  mutated(fixture, () => playwrightReceipt(fixture, 'red', PLAYWRIGHT_A, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_A, passed: false }]), 1));
  playwrightReceipt(fixture, 'restored', PLAYWRIGHT_A, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_A }]), 0);
  // vitestTriplet finds the labelled receipt lines of any runner.
  const mutation = vitestTriplet(fixture, PLAYWRIGHT_A);
  const result = runPreReview(fixture, { tests: [newTest(PLAYWRIGHT_A)], mutations: [mutation] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OK, label);
  assert.ok(!result.lines.some((line) => line.endsWith('not machine-checked')), label);
  assert.ok(result.lines.includes(`mutation "${PLAYWRIGHT_A}": proven (pass line ${mutation.pass}, red line ${mutation.red}, restored line ${mutation.restored})`), label);
  assert.equal(result.lines.at(-1), 'pre-review: ready', label);
});

// new behaviour: a Playwright triplet whose receipts lack a checked `exact`, select a different test, project or
// describe nesting, or spell an exit run-log never writes, is not proven.
test('pre-review refuses a Playwright mutation whose receipts did not record a checked selection', () => {
  /** @param {string} name @param {(fixture: ReturnType<typeof playwrightFixture>) => void} record @param {string} test @param {string[]} expected */
  const refused = (name, record, test, expected) => {
    const fixture = playwrightFixture(name);
    record(fixture);
    const result = runPreReview(fixture, { tests: [newTest(test)], mutations: [vitestTriplet(fixture, test)] });
    const label = `${name}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    for (const line of expected) assert.ok(result.lines.includes(line), `${line}\n${label}`);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  };
  const passing = (fixture, label, title = PLAYWRIGHT_A) => playwrightReceipt(fixture, label, title, playwrightReport(fixture.dir, [{ title }]), 0);

  // The red run also ran another test, so run-log recorded its outcomes unread.
  refused('pre-review-playwright-over-selected', (fixture) => {
    passing(fixture, 'pass');
    mutated(fixture, () => playwrightReceipt(fixture, 'red', PLAYWRIGHT_A, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_A, passed: false }, { title: PLAYWRIGHT_B }]), 1));
    passing(fixture, 'restored');
  }, PLAYWRIGHT_A, ['mutations[0].red.tests: the Playwright run did not record a checked exact selection (unread)']);

  // The same command, but pass and restored ran A while red ran B; the declaration names B.
  refused('pre-review-playwright-other-test', (fixture) => {
    passing(fixture, 'pass');
    mutated(fixture, () => playwrightReceipt(fixture, 'red', PLAYWRIGHT_B, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_B, passed: false }]), 1));
    passing(fixture, 'restored');
  }, PLAYWRIGHT_B, [
    `mutations[0].red.tests: the Playwright run selected "${PLAYWRIGHT_B}" in a.spec.ts (project chromium), not the pass run's`,
    `mutations[0].selection: the Playwright runs selected "${PLAYWRIGHT_A}" in a.spec.ts (project chromium), not the declared test "${PLAYWRIGHT_B}"`,
  ]);

  // The same test, but the red run ran it in another project.
  refused('pre-review-playwright-other-project', (fixture) => {
    passing(fixture, 'pass');
    mutated(fixture, () => playwrightReceipt(fixture, 'red', PLAYWRIGHT_A, playwrightReport(fixture.dir, [{ title: PLAYWRIGHT_A, project: 'firefox', passed: false }]), 1));
    passing(fixture, 'restored');
  }, PLAYWRIGHT_A, [`mutations[0].red.tests: the Playwright run selected "${PLAYWRIGHT_A}" in a.spec.ts (project firefox), not the pass run's`]);

  // Two describe nestings whose titles join to the same full name are different tests.
  const joined = 'A B C saves';
  const nested = (fixture, label, describes, passed, status) => playwrightReceipt(fixture, label, joined, playwrightReport(fixture.dir, [{ title: 'saves', describes, passed }]), status, 'saves');
  refused('pre-review-playwright-other-suites', (fixture) => {
    nested(fixture, 'pass', ['A', 'B C'], true, 0);
    mutated(fixture, () => nested(fixture, 'red', ['A B', 'C'], false, 1));
    nested(fixture, 'restored', ['A', 'B C'], true, 0);
  }, joined, [`mutations[0].red.tests: the Playwright run selected "${joined}" in a.spec.ts (project chromium), not the pass run's`]);

  // The red run failed, but its receipt's outcome reads `exit 00`, a spelling run-log's `exit ${status}` never writes.
  const noncanonical = playwrightFixture('pre-review-playwright-noncanonical-exit');
  passing(noncanonical, 'pass');
  mutated(noncanonical, () => playwrightReceipt(noncanonical, 'red', PLAYWRIGHT_A, playwrightReport(noncanonical.dir, [{ title: PLAYWRIGHT_A, passed: false }]), 1));
  passing(noncanonical, 'restored');
  const log = join(noncanonical.dir, '.claude', 'worklog', 'job_1203.md');
  const lines = readFileSync(log, 'utf8').split('\n');
  const red = lines.findIndex((line) => line.startsWith('- ') && line.includes(' | red | '));
  assert.ok(lines[red]?.includes(' | exit 1 | '), `the red receipt reads exit 1: ${lines[red]}`);
  lines[red] = lines[red].replace(' | exit 1 | ', ' | exit 00 | ');
  writeFileSync(log, lines.join('\n'));
  const malformed = runPreReview(noncanonical, { tests: [newTest(PLAYWRIGHT_A)], mutations: [vitestTriplet(noncanonical, PLAYWRIGHT_A)] });
  assert.equal(malformed.status, EXIT_INVALID, `${malformed.lines.join(' / ')} ${malformed.stderr}`);
  assert.ok(malformed.stderr.includes(`malformed receipt at line ${red + 1}`), malformed.stderr);
});

// Fixtures for a pgTAP mutation: run-log's `main` writes each receipt in a `makeGitFixture` repository, with real Git and
// a `supabase test db` child whose standard output is a capture.
const PGTAP_TITLE = 'add_one adds one';
const PGTAP_WORDS = 'supabase test db'.split(' ');
const PGTAP_FILE = 'tests/receipt_test.sql';
const PGTAP_COMMAND = ['npx', ...PGTAP_WORDS, PGTAP_FILE, '--debug'];
// Captured from `supabase test db <file> --debug`, command line 3.7.0 with pg_prove 3.36, the test file's path written {{P}}: a copy of run-log.test.mjs's
// captures, since a test file cannot be imported without running its tests. PGTAP_PASSED exited 0; PGTAP_FAILED,
// assertion 2 failing, PGTAP_TWO_FAILED, assertions 2 and 3 failing, and PGTAP_OTHER_FAILED, assertion 3 failing alone,
// exited 1.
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

// A capture with the test file's resolved path in place of {{P}}, at the header and Wstat lines only; a copy of
// run-log.test.mjs's helper for the same reason.
/** @param {string} capture @param {string} path */
const pgTapOutput = (capture, path) => capture.split('\n').map((line) => /^\{\{P\}\} (?:\.\. |\(Wstat: )/.test(line) ? `${path}${line.slice('{{P}}'.length)}` : line).join('\n');

// new behaviour: three real run-log receipts of one pgTAP assertion prove its mutation, its selection machine-checked.
test('pre-review proves a mutation from three run-log receipts of a pgTAP command', () => {
  const name = 'pre-review-pgtap-proven';
  const fixture = { ...makeGitFixture(name, { mainFiles: { [PGTAP_FILE]: '' } }), evidence: join(scratch, `${name}-evidence.json`) };
  /** @param {string} label @param {string} capture @param {number} status */
  const pgTapReceipt = (label, capture, status) => {
    const spawn = (file, args, options) => {
      if (file === 'git') return spawnSync(file, args, options);
      return { status, stdout: Buffer.from(pgTapOutput(capture, join(fixture.dir, PGTAP_FILE))) };
    };
    runLog(['--exact-test', PGTAP_TITLE, label, '--', ...PGTAP_COMMAND], { spawnSync: spawn, cwd: fixture.dir, env: RUN_LOG_ENV, platform: 'linux', output: { log: () => {}, error: () => {} } });
  };
  pgTapReceipt('pass', PGTAP_PASSED, 0);
  mutated(fixture, () => pgTapReceipt('red', PGTAP_FAILED, 1));
  pgTapReceipt('restored', PGTAP_PASSED, 0);
  // vitestTriplet finds the labelled receipt lines of any runner.
  const mutation = vitestTriplet(fixture, PGTAP_TITLE);
  const result = runPreReview(fixture, { tests: [newTest(PGTAP_TITLE)], mutations: [mutation] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OK, label);
  assert.ok(!result.lines.some((line) => line.endsWith('not machine-checked')), label);
  assert.ok(result.lines.includes(`mutation "${PGTAP_TITLE}": proven (pass line ${mutation.pass}, red line ${mutation.red}, restored line ${mutation.restored})`), label);
  assert.equal(result.lines.at(-1), 'pre-review: ready', label);
});

// new behaviour: a pgTAP triplet whose red run is unread, or selects another assertion, number, plan or file, is not
// proven, and a pgTAP selection is named with its assertion number and plan.
test('pre-review refuses a pgTAP mutation whose receipts did not record a checked selection', async (t) => {
  const OTHER_TITLE = 'add_one reaches forty-two';
  const OTHER_FILE = 'tests/other_test.sql';
  /** @param {string} name @param {(receipt: (label: string, capture: string, status: number, title?: string, file?: string) => void) => void} record @param {string} test @param {string[]} expected */
  const refused = (name, record, test, expected) => {
    const fixture = { ...makeGitFixture(name, { mainFiles: { [PGTAP_FILE]: '', [OTHER_FILE]: '' } }), evidence: join(scratch, `${name}-evidence.json`) };
    // A3's receipt writer with the title and test file as parameters.
    const pgTapReceipt = (label, capture, status, title = PGTAP_TITLE, file = PGTAP_FILE) => {
      const spawn = (program, args, options) => {
        if (program === 'git') return spawnSync(program, args, options);
        return { status, stdout: Buffer.from(pgTapOutput(capture, join(fixture.dir, file))) };
      };
      runLog(['--exact-test', title, label, '--', 'npx', ...PGTAP_WORDS, file, '--debug'], { spawnSync: spawn, cwd: fixture.dir, env: RUN_LOG_ENV, platform: 'linux', output: { log: () => {}, error: () => {} } });
    };
    pgTapReceipt('pass', PGTAP_PASSED, 0);
    mutated(fixture, () => record(pgTapReceipt));
    pgTapReceipt('restored', PGTAP_PASSED, 0);
    const result = runPreReview(fixture, { tests: [newTest(test)], mutations: [vitestTriplet(fixture, test)] });
    const label = `${name}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    for (const line of expected) assert.ok(result.lines.includes(line), `${line}\n${label}`);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  };

  await t.test('an unread red run', () => refused('pre-review-pgtap-unread-red', (receipt) => receipt('red', PGTAP_TWO_FAILED, 1), PGTAP_TITLE, [
    'mutations[0].red.tests: the pgTAP run did not record a checked exact selection (unread)',
  ]));

  // Pass and restored ran assertion 2 while red ran assertion 3; the declaration names assertion 3.
  await t.test('a red run of another assertion', () => refused('pre-review-pgtap-other-assertion', (receipt) => receipt('red', PGTAP_OTHER_FAILED, 1, OTHER_TITLE), OTHER_TITLE, [
    `mutations[0].red.tests: the pgTAP run selected "${OTHER_TITLE}" in ${PGTAP_FILE} (assertion 3 of 3), not the pass run's`,
    `mutations[0].selection: the pgTAP runs selected "${PGTAP_TITLE}" in ${PGTAP_FILE} (assertion 2 of 3), not the declared test "${OTHER_TITLE}"`,
  ]));

  await t.test('a red run of another file', () => refused('pre-review-pgtap-other-file', (receipt) => receipt('red', PGTAP_FAILED, 1, PGTAP_TITLE, OTHER_FILE), PGTAP_TITLE, [
    `mutations[0].red.tests: the pgTAP run selected "${PGTAP_TITLE}" in ${OTHER_FILE} (assertion 2 of 3), not the pass run's`,
  ]));

  // new behaviour: the red run fails the same title in the same file, as assertion 1.
  const firstFailed = PGTAP_FAILED
    .replace('ok 1 - the database answers\nnot ok 2 - add_one adds one\n# Failed test 2: "add_one adds one"\n#         have: 3\n#         want: 2\n',
      'not ok 1 - add_one adds one\n# Failed test 1: "add_one adds one"\n#         have: 3\n#         want: 2\nok 2 - the database answers\n')
    .replace('  Failed test:  2', '  Failed test:  1');
  await t.test('a red run of the title at another assertion number', () => refused('pre-review-pgtap-other-number', (receipt) => receipt('red', firstFailed, 1), PGTAP_TITLE, [
    `mutations[0].red.tests: the pgTAP run selected "${PGTAP_TITLE}" in ${PGTAP_FILE} (assertion 1 of 3), not the pass run's`,
  ]));

  // new behaviour: the red run fails the same title as assertion 2 of a plan of four.
  const planOfFour = PGTAP_FAILED
    .replace('1..3', '1..4')
    .replace('ok 3 - add_one reaches forty-two\n', 'ok 3 - add_one reaches forty-two\nok 4 - add_one stays whole\n')
    .replace('failed 1 test of 3', 'failed 1 test of 4')
    .replace('Failed 1/3 subtests', 'Failed 1/4 subtests')
    .replace('Tests: 3 Failed: 1', 'Tests: 4 Failed: 1')
    .replace('Tests=3,', 'Tests=4,');
  await t.test('a red run of the title under another plan', () => refused('pre-review-pgtap-other-plan', (receipt) => receipt('red', planOfFour, 1), PGTAP_TITLE, [
    `mutations[0].red.tests: the pgTAP run selected "${PGTAP_TITLE}" in ${PGTAP_FILE} (assertion 2 of 4), not the pass run's`,
  ]));
});

// Fixtures for a cargo test mutation: literal receipt lines in the shapes run-log writes, which run-log.test.mjs proves
// from real libtest output.
const CARGO_TITLE = 'tests::adds_one';
const CARGO_MANIFEST = 'src-tauri/Cargo.toml';
const CARGO_COMMAND = ['cargo', '+1.98.1', 'test', '--locked', '--manifest-path', CARGO_MANIFEST, '--package', 'app', '--lib', '--', '--exact', CARGO_TITLE];
/** @param {string} file */
const cargoPassing = (file) => encodeTests({ pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [], exact: [file, CARGO_TITLE, CARGO_TITLE, 0] });
/** @param {string} file */
const cargoFailing = (file) => encodeTests({ pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 1, nested: 0, notPassed: [[file, CARGO_TITLE, 0, 'fail']], exact: [file, CARGO_TITLE, CARGO_TITLE, 0] });

// new behaviour: three run-log receipts of one cargo test prove its mutation, its selection machine-checked.
test('pre-review proves a mutation from three run-log receipts of a cargo test command', () => {
  const passing = { command: CARGO_COMMAND, tests: cargoPassing(CARGO_MANIFEST) };
  const fixture = preReviewFixture('pre-review-cargo-proven', { pass: passing, red: { command: CARGO_COMMAND, outcome: 'exit 101', tests: cargoFailing(CARGO_MANIFEST) }, restored: passing });
  const result = runPreReview(fixture, { tests: [newTest(CARGO_TITLE)], mutations: [triplet({ test: CARGO_TITLE })] });
  const label = `${result.lines.join(' / ')} ${result.stderr}`;
  assert.equal(result.status, EXIT_OK, label);
  assert.deepEqual(fieldLines(result), [], label);
  assert.ok(result.lines.includes(`mutation "${CARGO_TITLE}": proven (pass line 1, red line 2, restored line 3)`), label);
  assert.equal(result.lines.at(-1), 'pre-review: ready', label);
});

// new behaviour: a cargo triplet with an unread run, a red run from another target, or another declared test is not
// proven.
test('pre-review refuses a cargo test mutation whose receipts did not record a checked selection', () => {
  const unread = 'the cargo test run did not record a checked exact selection (unread)';
  const fixture = preReviewFixture('pre-review-cargo-refused');
  /** @param {string} name @param {Parameters<typeof writeTriplet>[1]} receipts @param {string} test @param {string[]} expected */
  const refused = (name, receipts, test, expected) => {
    writeTriplet(fixture, receipts);
    const result = runPreReview(fixture, { tests: [newTest(test)], mutations: [triplet({ test })] });
    const label = `${name}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    for (const line of expected) assert.ok(result.lines.includes(line), `${line}\n${label}`);
    assert.ok(!result.lines.some((line) => line.startsWith('mutation ')), label);
  };
  const passing = { command: CARGO_COMMAND, tests: cargoPassing(CARGO_MANIFEST) };
  const failing = { command: CARGO_COMMAND, outcome: 'exit 101', tests: cargoFailing(CARGO_MANIFEST) };

  // The accepted command run without --exact-test records no outcomes.
  const plain = { command: CARGO_COMMAND };
  refused('unread', { pass: plain, red: { command: CARGO_COMMAND, outcome: 'exit 101', tests: 'unread' }, restored: plain }, CARGO_TITLE, [
    `mutations[0].pass.tests: ${unread}`,
    `mutations[0].red.tests: ${unread}`,
    `mutations[0].restored.tests: ${unread}`,
  ]);

  // The red run selected the same path from another test binary.
  const otherTarget = CARGO_COMMAND.flatMap((word) => word === '--lib' ? ['--test', 'receipt'] : [word]);
  refused('other target', { pass: passing, red: { ...failing, command: otherTarget }, restored: passing }, CARGO_TITLE, [
    `mutations[0].red.command: the command is not the pass run's (${otherTarget.join(' ')})`,
  ]);

  refused('other test', { pass: passing, red: failing, restored: passing }, 'tests::adds_two', [
    `mutations[0].selection: the cargo test runs selected "${CARGO_TITLE}" in ${CARGO_MANIFEST}, not the declared test "tests::adds_two"`,
  ]);
});

// new behaviour: an unread red run names its runner, as unsupported or as read only under --exact-test; Node keeps its
// text.
test('pre-review names the runner of an unread red run it cannot read', () => {
  /** @type {[string, string[], string][]} */
  const cases = [
    ['cargo', ['cargo', 'test', 'foo_works'], 'mutations[0].red.tests: the red run did not record its test outcomes (unread): run-log reads cargo only under --exact-test, in a supported form'],
    ['pytest', ['pytest', 'tests/test_a.py'], 'mutations[0].red.tests: the red run did not record its test outcomes (unread): pytest is an unsupported runner, whose outcomes run-log does not read'],
    ['absolute node', [resolve('bin', 'node'), '--test', 'scripts/lib/x.test.mjs'], 'mutations[0].red.tests: the red run did not record its test outcomes (unread)'],
    ['npx --yes', ['npx', '--yes', 'playwright', 'test'], 'mutations[0].red.tests: the red run did not record its test outcomes (unread): run-log reads playwright only under --exact-test, in a supported form'],
    ['npx --package', ['npx', '--package', 'x', 'tool'], 'mutations[0].red.tests: the red run did not record its test outcomes (unread): npx is an unsupported runner, whose outcomes run-log does not read'],
  ];
  const fixture = preReviewFixture('pre-review-unread-runner');
  for (const [name, command, expected] of cases) {
    writeTriplet(fixture, { pass: { command }, red: { command, tests: 'unread' }, restored: { command } });
    const result = runPreReview(fixture, { tests: [newTest()], mutations: [triplet()] });
    const label = `${name}: ${result.lines.join(' / ')} ${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, label);
    assert.ok(result.lines.includes(expected), `${expected}\n${label}`);
  }
});

// new behaviour
test('pre-review: an explicit --format, --tier or --extra-rounds is refused as invalid input', () => {
  const fixture = preReviewFixture('pre-review-explicit-options');
  for (const [option, value] of [['--format', 'json'], ['--format', 'text'], ['--tier', 'code'], ['--extra-rounds', '0']]) {
    /** @type {string[]} */ const err = [];
    const status = main(['--pre-review', '--evidence', 'none', option, value], { cwd: fixture.dir, output: { log: () => {}, error: (text) => err.push(text) } });
    assert.equal(status, EXIT_INVALID, `${option} ${value}: ${err.join('\n')}`);
    assert.ok(err.join('\n').includes(option), `${option} ${value}: ${err.join('\n')}`);
  }
});

// new behaviour
test('pre-review: a missing, unknown or unproven test label is refused by name', () => {
  const picked = pickedBy('foo works|existing proven');
  const fixture = preReviewFixture('pre-review-labels', { pass: picked, red: { ...picked, tests: failingTests('existing proven') }, restored: picked });
  const result = runPreReview(fixture, {
    tests: [
      { title: 'no label' },
      { title: 'odd label', label: 'maybe' },
      { title: 'existing alone', label: 'existing behaviour' },
      { title: 'existing proven', label: 'existing behaviour' },
      newTest(),
    ],
    mutations: [triplet({ test: 'existing proven' })],
  });
  assert.equal(result.status, EXIT_OWED, result.stderr);
  assert.deepEqual(fieldLines(result), [
    'tests[0].label: missing',
    'tests[1].label: "maybe" is not new behaviour or existing behaviour',
    'tests[2].mutation: existing behaviour needs a declared mutation',
  ]);
  assert.equal(result.lines.at(-1), 'pre-review: owed (3)');
});

// new behaviour
test('pre-review: a malformed or unreadable declaration is invalid input', () => {
  const fixture = preReviewFixture('pre-review-invalid');
  const refuse = (declaration, cause) => {
    const result = runPreReview(fixture, declaration);
    assert.equal(result.status, EXIT_INVALID, `${JSON.stringify(declaration)}: ${result.stderr}`);
    assert.match(result.stderr, cause, JSON.stringify(declaration));
    assert.doesNotMatch(result.stderr, /^usage:/m, 'an invalid declaration is not an argument error');
    assert.deepEqual(result.lines, [], 'invalid input reports nothing else');
  };
  refuse('{', /^job-evidence: .*json/im);
  refuse({ tests: [], mutations: [], extra: 1 }, /^job-evidence: .*extra/m);
  refuse({ tests: [] }, /^job-evidence: .*mutations/m);
  refuse({ tests: {}, mutations: [] }, /^job-evidence: .*tests/m);
  refuse({ tests: [newTest('')], mutations: [] }, /^job-evidence: .*title/m);
  refuse({ tests: [newTest(), newTest()], mutations: [] }, /^job-evidence: .*duplicate/im);
  for (const pass of [0, 1.5, '1', -1]) refuse({ tests: [newTest()], mutations: [triplet({ pass })] }, /^job-evidence: .*mutations\[0\]\.pass/m);
  refuse({ tests: [newTest()], mutations: [triplet({ restored: 99 })] }, /^job-evidence: .*mutations\[0\]\.restored/m);

  const missing = main(['--pre-review', '--evidence', join(scratch, 'does-not-exist.json')], {
    cwd: fixture.dir, output: { log: () => assert.fail('nothing is reported'), error: (text) => assert.match(text, /^job-evidence: .*does-not-exist\.json/) },
  });
  assert.equal(missing, EXIT_INVALID);

  /** @type {string[]} */ const err = [];
  const noEvidence = main(['--pre-review'], { cwd: fixture.dir, output: { log: () => {}, error: (text) => err.push(text) } });
  assert.equal(noEvidence, EXIT_INVALID);
  assert.match(err.join('\n'), /^job-evidence: .*--evidence/m);
  err.length = 0;
  const mixed = main(['--pre-review', '--evidence', 'none', '--checks-only'], { cwd: fixture.dir, output: { log: () => {}, error: (text) => err.push(text) } });
  assert.equal(mixed, EXIT_INVALID);
  assert.match(err.join('\n'), /^job-evidence: .*--checks-only/m);
});

// new behaviour
test('subprocess wire proof: pre-review passes a clean declaration and refuses a broken triplet', () => {
  const clean = preReviewFixture('pre-review-wire-clean');
  writeFileSync(clean.evidence, JSON.stringify({ tests: [newTest()], mutations: [triplet()] }));
  const ok = runCli(clean.dir, ['--pre-review', '--evidence', clean.evidence]);
  assert.equal(ok.status, EXIT_OK, ok.stderr);
  assert.match(lastLine(ok.stdout), /^pre-review: ready$/);

  const broken = preReviewFixture('pre-review-wire-broken', { red: { diff: 'none' } });
  writeFileSync(broken.evidence, JSON.stringify({ tests: [newTest()], mutations: [triplet()] }));
  const refused = runCli(broken.dir, ['--pre-review', '--evidence', broken.evidence]);
  assert.equal(refused.status, EXIT_OWED, refused.stderr);
  assert.match(refused.stdout, /^mutations\[0\]\.red\.diff: /m);
  assert.match(lastLine(refused.stdout), /^pre-review: owed \(1\)$/);
});

// Fixtures for the convergence block: a testing strategy whose section 6 holds an unrelated `json` block, the table and
// the `json title="Convergence paths"` block, given as entries or as raw block text.
const LINT_PATHS = {
  argv: ['npm', 'run', 'lint'],
  owedWhen: { prefixes: ['scripts/'], suffixes: ['.sh'], paths: ['package.json'] },
  notOwedWhen: { prefixes: ['src/', 'docs/'], suffixes: ['.md'] },
};
const ALWAYS_SCRIPTS = { argv: ['npm', 'run', 'test:scripts'], owedWhen: 'always' };
const DOCS_PATHS = { argv: ['npm', 'run', 'lint:docs'], owedWhen: { suffixes: ['.md'], prefixes: ['docs/'] } };
const NO_CHECKS_DECLARED = { tests: [], mutations: [] };

/** @param {object[] | string} entries */
const convergenceStrategy = (entries) => [
  '# Testing strategy', '', '## 6. Which suites run where', '',
  '```json', '{"unrelated": true}', '```', '',
  '| Convergence check | What reruns it |', '|---|---|', '| `npm run lint` | A path under `scripts/` |', '',
  '```json title="Convergence paths"', typeof entries === 'string' ? entries : JSON.stringify(entries, null, 2), '```', '',
].join('\n');

/** @typedef {{ argv: string[], owed: boolean, owedBy: string[], uncovered: string[] }} OwedCheck */
// Imported at run time, through unknown, so the type check passes before the export exists.
const importOwedConvergenceChecks = async () => /** @type {{ owedConvergenceChecks: (strategy: string, changedPaths: string[], route?: string) => { unavailable?: string, checks: OwedCheck[] } }} */ (
  /** @type {unknown} */ (await import('./job-evidence.mjs'))).owedConvergenceChecks;

/**
 * A `makeGitFixture` clone whose branch also commits `docs/TESTING-STRATEGY.md` and any further files.
 * @param {string} name @param {string | null} strategy the strategy text, or null to leave the file out
 * @param {Record<string, string>} [files]
 */
function convergenceFixture(name, strategy, files = {}) {
  const fixture = makeGitFixture(name);
  const written = strategy === null ? files : { 'docs/TESTING-STRATEGY.md': strategy, ...files };
  for (const [path, text] of Object.entries(written)) {
    mkdirSync(dirname(join(fixture.dir, path)), { recursive: true });
    writeFileSync(join(fixture.dir, path), text);
  }
  if (Object.keys(written).length > 0) {
    fixture.git('add', '.');
    fixture.git('commit', '-m', 'strategy');
  }
  return { ...fixture, head: fixture.git('rev-parse', 'HEAD'), evidence: join(scratch, `${name}-evidence.json`) };
}

// new behaviour
test("pre-review: owed convergence checks follow the changed paths the strategy's convergence block names", async () => {
  const owedConvergenceChecks = await importOwedConvergenceChecks();
  const strategy = convergenceStrategy([LINT_PATHS, ALWAYS_SCRIPTS, DOCS_PATHS]);
  const owing = (paths) => {
    const result = owedConvergenceChecks(strategy, paths);
    assert.equal(result.unavailable, undefined, `${paths.join(', ')}: ${result.unavailable}`);
    assert.deepEqual(result.checks.map(({ argv }) => argv.join(' ')), ['npm run lint', 'npm run test:scripts', 'npm run lint:docs']);
    return result.checks;
  };
  const byPaths = ({ owed, owedBy, uncovered }) => ({ owed, owedBy, uncovered });

  // Worked by hand: `package.json` is an exact path, `scripts/lib/a.mjs` a prefix and `src/tools/run.sh` a suffix that
  // also matches the `src/` exclusion, which never outranks `owedWhen`; `src/package.json` is no exact `package.json`
  // and is excluded; `docs/guide.md` is excluded; `README.txt` matches neither, so the lint entry owes it uncovered.
  let [lint, scripts, docs] = owing(['README.txt', 'docs/guide.md', 'package.json', 'scripts/lib/a.mjs', 'src/package.json', 'src/tools/run.sh']);
  assert.deepEqual(byPaths(lint), { owed: true, owedBy: ['package.json', 'scripts/lib/a.mjs', 'src/tools/run.sh'], uncovered: ['README.txt'] });
  assert.deepEqual([scripts.owed, scripts.uncovered], [true, []]);
  assert.deepEqual(byPaths(docs), { owed: true, owedBy: ['docs/guide.md'], uncovered: [] });

  [lint, scripts, docs] = owing(['docs/guide.md', 'src/package.json']);
  assert.deepEqual(byPaths(lint), { owed: false, owedBy: [], uncovered: [] });
  assert.deepEqual([scripts.owed, scripts.uncovered], [true, []]);
  assert.deepEqual(byPaths(docs), { owed: true, owedBy: ['docs/guide.md'], uncovered: [] });

  // An uncovered path alone owes the check; an entry without `notOwedWhen` leaves an unmatched path unowed.
  [lint, scripts, docs] = owing(['README.txt']);
  assert.deepEqual(byPaths(lint), { owed: true, owedBy: [], uncovered: ['README.txt'] });
  assert.deepEqual([scripts.owed, scripts.uncovered], [true, []]);
  assert.deepEqual(byPaths(docs), { owed: false, owedBy: [], uncovered: [] });

  [lint, scripts, docs] = owing([]);
  assert.deepEqual(byPaths(lint), { owed: false, owedBy: [], uncovered: [] });
  assert.deepEqual([scripts.owed, scripts.uncovered], [true, []]);
  assert.deepEqual(byPaths(docs), { owed: false, owedBy: [], uncovered: [] });
});

// new behaviour
test('pre-review: a malformed convergence block is invalid input', async () => {
  const owedConvergenceChecks = await importOwedConvergenceChecks();
  /** @type {[string, string][]} */
  const malformed = [
    ['invalid JSON', convergenceStrategy('[{"argv": ')],
    ['unknown key', convergenceStrategy([{ ...ALWAYS_SCRIPTS, when: 'often' }])],
    ['duplicate argv', convergenceStrategy([ALWAYS_SCRIPTS, { argv: ['npm', 'run', 'test:scripts'], owedWhen: { prefixes: ['scripts/'] } }])],
    ['notOwedWhen beside always', convergenceStrategy([{ ...ALWAYS_SCRIPTS, notOwedWhen: { prefixes: ['docs/'] } }])],
    ['more than one block', `${convergenceStrategy([ALWAYS_SCRIPTS])}\n${convergenceStrategy([DOCS_PATHS])}`],
  ];
  for (const [form, strategy] of malformed) {
    assert.throws(() => owedConvergenceChecks(strategy, ['scripts/lib/a.mjs']),
      (error) => error instanceof Error && error.message.startsWith('convergence block: '), form);
  }

  const fixture = convergenceFixture('pre-review-malformed-block', convergenceStrategy('[{"argv": '));
  const result = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.equal(result.status, EXIT_INVALID, `${result.lines.join('\n')}\n${result.stderr}`);
  assert.match(result.stderr, /^job-evidence: .*convergence block: /m);
  assert.deepEqual(result.lines, [], 'invalid input reports nothing else');
});

// new behaviour
test('pre-review: a receipt settles an owed check and an exact backticked command in --pending defers it', () => {
  const lintSite = { argv: ['npm', 'run', 'lint:site'], owedWhen: { prefixes: ['docs-site/'] } };
  // The branch changes `scripts/lib/feature.mjs`, `docs/TESTING-STRATEGY.md` and `notes.txt`: lint is owed by the first
  // and uncovered by the last, the script suite always, the documentation lint by the strategy and the site lint by none.
  const fixture = convergenceFixture('pre-review-owed-checks', convergenceStrategy([
    { argv: ['npm', 'run', 'lint'], owedWhen: { prefixes: ['scripts/'] }, notOwedWhen: { prefixes: ['docs/'] } },
    ALWAYS_SCRIPTS, DOCS_PATHS, lintSite,
  ]), { 'notes.txt': 'uncovered\n' });
  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'),
    `${makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: fixture.head })}\n`);
  const lineFor = (result, command) => result.lines.find((line) => line.startsWith(`\`${command}\`: `)) ?? `no line for ${command}`;

  const lintOwed = runPreReview(fixture, NO_CHECKS_DECLARED, ['--pending', 'the full suite and `npm run lint:docs`']);
  const report = `${lintOwed.lines.join('\n')}\n${lintOwed.stderr}`;
  assert.equal(lintOwed.status, EXIT_OWED, report);
  assert.match(lineFor(lintOwed, 'npm run test:scripts'), /^`npm run test:scripts`: reusable \(.+\)$/, report);
  assert.match(lineFor(lintOwed, 'npm run lint:docs'), /^`npm run lint:docs`: pending \(.+\)$/, report);
  assert.match(lineFor(lintOwed, 'npm run lint'), /^`npm run lint`: owed \(.+\)$/, report);
  assert.match(lineFor(lintOwed, 'npm run lint:site'), /^`npm run lint:site`: not owed \(.+\)$/, report);
  assert.ok(lintOwed.lines.includes('uncovered path notes.txt for `npm run lint`: owed until investigated'), report);
  assert.equal(lintOwed.lines.at(-1), 'pre-review: owed (1)', report);

  const deferred = runPreReview(fixture, NO_CHECKS_DECLARED, ['--pending', 'the full suite, `npm run lint` and `npm run lint:docs`']);
  const deferredReport = `${deferred.lines.join('\n')}\n${deferred.stderr}`;
  assert.equal(deferred.status, EXIT_OK, deferredReport);
  assert.match(lineFor(deferred, 'npm run lint'), /^`npm run lint`: pending \(.+\)$/, deferredReport);
  assert.match(lineFor(deferred, 'npm run lint:docs'), /^`npm run lint:docs`: pending \(.+\)$/, deferredReport);
  assert.match(lineFor(deferred, 'npm run test:scripts'), /^`npm run test:scripts`: reusable \(.+\)$/, deferredReport);
  assert.equal(deferred.lines.at(-1), 'pre-review: ready', deferredReport);
});

// new behaviour
test('pre-review: a strategy without a convergence block reports owed checks unavailable, never none', () => {
  const noBlock = convergenceFixture('pre-review-no-block', [
    '# Testing strategy', '', '```json', '{"unrelated": true}', '```', '',
    '| Convergence check | What reruns it |', '|---|---|', '| `npm run lint` | A path under `scripts/` |', '',
  ].join('\n'));
  const noStrategy = convergenceFixture('pre-review-no-strategy', null);
  for (const fixture of [noBlock, noStrategy]) {
    const result = runPreReview(fixture, NO_CHECKS_DECLARED);
    const report = `${fixture.dir}:\n${result.lines.join('\n')}\n${result.stderr}`;
    assert.equal(result.status, EXIT_OK, report);
    assert.equal(result.lines.filter((line) => /^convergence checks: unavailable \(.+\)$/.test(line)).length, 1, report);
    assert.ok(!result.lines.some((line) => line.startsWith('`')), `no check is reported owed or settled\n${report}`);
    assert.equal(result.lines.at(-1), 'pre-review: ready', report);
  }
});

// new behaviour
test('pre-review: a failed release check is reported for publication, not counted as owed', () => {
  const fixture = convergenceFixture('pre-review-release-check', null);
  const command = ['node', '/dist/scripts/fabraik.mjs', 'check', '--target', '.'];
  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'),
    `${makeReceipt({ label: 'fabraik check', command, outcome: 'exit 4', head: fixture.head })}\n`);
  const result = runPreReview(fixture, NO_CHECKS_DECLARED);
  const report = `${result.lines.join('\n')}\n${result.stderr}`;
  assert.equal(result.status, EXIT_OK, report);
  assert.ok(result.lines.includes('release check (fabraik check): exit 4 for node /dist/scripts/fabraik.mjs check --target .; judged by --release-check at publication'), report);
  assert.ok(!result.lines.some((line) => line.startsWith('unresolved failure')), report);
  assert.equal(result.lines.at(-1), 'pre-review: ready', report);
});

// The convergence block of the inert tests. Under route `inert` only the entries whose `inert` key matches the change are
// owed: `true` matches any change, a matcher as `owedWhen` does, and an entry with no key is not owed. Under route
// `release-notes` an entry is excused only when its `releaseNotesExempt` matcher matches every changed path.
const INERT_BLOCK = [
  { argv: ['npm', 'run', 'lint'], owedWhen: { prefixes: ['scripts/'] } },
  { argv: ['npm', 'run', 'test:scripts'], owedWhen: 'always' },
  { argv: ['npm', 'run', 'lint:docs'], owedWhen: { suffixes: ['.md'] }, inert: true },
  { argv: ['npm', 'run', 'lint:site'], owedWhen: { prefixes: ['docs-site/'] }, inert: { prefixes: ['docs/'] } },
  { argv: ['npm', 'run', 'lint:notes'], owedWhen: { prefixes: ['docs/'] }, inert: { prefixes: ['docs/releases/'] } },
];
// The block with `"inert": true` added to its `test:scripts` entry.
const withInertScripts = (block) => block.map((entry) => (entry.argv[2] === 'test:scripts' ? { ...entry, inert: true } : entry));
const STRATEGY_PATH = 'docs/TESTING-STRATEGY.md';
const reported = (result, command, status) => result.lines.some((line) => line.startsWith(`\`${command}\`: ${status}`));

// new behaviour
test('pre-review: an inert route owes only the checks whose inert key matches on fetched main', () => {
  const fixture = {
    ...makeGitFixture('pre-review-inert', { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: convergenceStrategy(INERT_BLOCK) }, branchFiles: DOCS_CHANGE }),
    evidence: join(scratch, 'pre-review-inert-evidence.json'),
  };
  const owing = runPreReview(fixture, NO_CHECKS_DECLARED);
  const report = `${owing.lines.join('\n')}\n${owing.stderr}`;
  const laneSummary = laneLine({ lane: 'document', route: 'inert', main: fixture.git('rev-parse', 'origin/main'), head: fixture.head, policy: sha256(FIXTURE_LANE_POLICY) });
  assert.ok(report.split('\n').includes(laneSummary), `${laneSummary}\n${report}`);
  assert.equal(owing.status, EXIT_OWED, report);
  for (const command of ['npm run lint', 'npm run test:scripts', 'npm run lint:notes']) assert.ok(reported(owing, command, 'not owed'), `${command}\n${report}`);
  for (const command of ['npm run lint:docs', 'npm run lint:site']) assert.ok(reported(owing, command, 'owed'), `${command}\n${report}`);
  assert.equal(owing.lines.at(-1), 'pre-review: owed (2)', report);

  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'), `${['lint:docs', 'lint:site'].map((script) =>
    makeReceipt({ label: script, command: ['npm', 'run', script], head: fixture.head })).join('\n')}\n`);
  const settled = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.equal(settled.status, EXIT_OK, `${settled.lines.join('\n')}\n${settled.stderr}`);
  assert.equal(settled.lines.at(-1), 'pre-review: ready');

  // An uncommitted edit of the block cannot owe a check: the block of fetched main governs under route inert.
  writeFileSync(join(fixture.dir, STRATEGY_PATH), convergenceStrategy(withInertScripts(INERT_BLOCK)));
  const edited = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.ok(reported(edited, 'npm run test:scripts', 'not owed'), `${edited.lines.join('\n')}\n${edited.stderr}`);
  fixture.git('checkout', '--', STRATEGY_PATH);

  // A commit that edits the block is an instruction change, route code: every check follows the block as before.
  const code = {
    ...makeGitFixture('pre-review-inert-code', {
      engine: true,
      mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: convergenceStrategy(INERT_BLOCK) },
      branchFiles: { 'scripts/lib/feature.mjs': 'export const value = 1;\n', [STRATEGY_PATH]: convergenceStrategy(withInertScripts(INERT_BLOCK)) },
    }),
    evidence: join(scratch, 'pre-review-inert-code-evidence.json'),
  };
  const everything = runPreReview(code, NO_CHECKS_DECLARED);
  const everythingReport = `${everything.lines.join('\n')}\n${everything.stderr}`;
  assert.equal(everything.status, EXIT_OWED, everythingReport);
  for (const command of ['npm run lint', 'npm run test:scripts', 'npm run lint:docs', 'npm run lint:notes']) {
    assert.ok(reported(everything, command, 'owed'), `${command}\n${everythingReport}`);
  }
  assert.ok(reported(everything, 'npm run lint:site', 'not owed'), everythingReport);
});

// The inert block with `releaseNotesExempt` on `test:scripts`, and a lane policy that names `docs/releases/` release notes.
const RELEASE_NOTES_BLOCK = INERT_BLOCK.map((entry) => (entry.argv[2] === 'test:scripts' ? { ...entry, releaseNotesExempt: { suffixes: ['.md'] } } : entry));
const RELEASE_NOTES_POLICY = `${JSON.stringify({ ...JSON.parse(FIXTURE_LANE_POLICY), releaseNotes: ['docs/releases/'] }, null, 2)}\n`;

// new behaviour
test('pre-review: a release-notes route excuses only the checks whose releaseNotesExempt key matches every changed path, on fetched main', () => {
  const notesFixture = (name, branchFiles) => ({
    ...makeGitFixture(name, {
      engine: true,
      mainFiles: { '.agents/lane-policy.json': RELEASE_NOTES_POLICY, [STRATEGY_PATH]: convergenceStrategy(RELEASE_NOTES_BLOCK) },
      branchFiles,
    }),
    evidence: join(scratch, `${name}-evidence.json`),
  });
  const fixture = notesFixture('pre-review-release-notes', { 'docs/releases/v1.0.0.md': 'notes\n' });
  const owing = runPreReview(fixture, NO_CHECKS_DECLARED);
  const report = `${owing.lines.join('\n')}\n${owing.stderr}`;
  const laneSummary = laneLine({ lane: 'document', route: 'release-notes', main: fixture.git('rev-parse', 'origin/main'), head: fixture.head, policy: sha256(RELEASE_NOTES_POLICY) });
  assert.ok(report.split('\n').includes(laneSummary), `${laneSummary}\n${report}`);
  assert.equal(owing.status, EXIT_OWED, report);
  assert.ok(reported(owing, 'npm run test:scripts', 'not owed'), report);
  assert.ok(reported(owing, 'npm run lint:docs', 'owed'), report);

  // An uncommitted edit of the block cannot change what is owed: the block of fetched main governs under route release-notes.
  const exemptEverywhere = RELEASE_NOTES_BLOCK.filter((entry) => entry.argv[2] !== 'lint:docs').map((entry) => ({ ...entry, releaseNotesExempt: { suffixes: ['.md'] } }));
  writeFileSync(join(fixture.dir, STRATEGY_PATH), convergenceStrategy(exemptEverywhere));
  const edited = runPreReview(fixture, NO_CHECKS_DECLARED);
  const editedReport = `${edited.lines.join('\n')}\n${edited.stderr}`;
  assert.ok(reported(edited, 'npm run lint:docs', 'owed'), editedReport);
  assert.ok(reported(edited, 'npm run test:scripts', 'not owed'), editedReport);

  // A note that is not Markdown keeps the suite: the key must match every changed path.
  const mixed = notesFixture('pre-review-release-notes-txt', { 'docs/releases/v1.0.0.md': 'notes\n', 'docs/releases/draft.txt': 'draft\n' });
  const kept = runPreReview(mixed, NO_CHECKS_DECLARED);
  const keptReport = `${kept.lines.join('\n')}\n${kept.stderr}`;
  const keptLane = laneLine({ lane: 'document', route: 'release-notes', main: mixed.git('rev-parse', 'origin/main'), head: mixed.head, policy: sha256(RELEASE_NOTES_POLICY) });
  assert.ok(keptReport.split('\n').includes(keptLane), `${keptLane}\n${keptReport}`);
  assert.ok(reported(kept, 'npm run test:scripts', 'owed'), keptReport);
});

// new behaviour
test('pre-review: a releaseNotesExempt value must be a path matcher', async () => {
  const owedConvergenceChecks = await importOwedConvergenceChecks();
  const withKey = (releaseNotesExempt) => convergenceStrategy([{ ...ALWAYS_SCRIPTS, releaseNotesExempt }]);
  for (const value of [true, 'yes', 1, null, { bogus: [] }]) {
    assert.throws(() => owedConvergenceChecks(withKey(value), ['docs/releases/v1.0.0.md']),
      (error) => error instanceof Error && error.message.startsWith('convergence block: ') && /\.releaseNotesExempt (must be|has unknown key)/.test(error.message), JSON.stringify(value));
  }
  assert.doesNotThrow(() => owedConvergenceChecks(withKey({ suffixes: ['.md'] }), ['docs/releases/v1.0.0.md']));
});

// new behaviour
test('pre-review: a releaseNotesExempt key excuses nothing on any route but release-notes', async () => {
  const owedConvergenceChecks = await importOwedConvergenceChecks();
  const strategy = convergenceStrategy([{ ...ALWAYS_SCRIPTS, releaseNotesExempt: { suffixes: ['.md'] } }]);
  for (const route of ['', 'code', 'sign-off', 'seat-only', 'no-op']) {
    for (const paths of [['docs/releases/v1.0.0.md'], ['.agents/skills/resume/SKILL.md']]) {
      const result = owedConvergenceChecks(strategy, paths, route);
      assert.equal(result.unavailable, undefined, `route ${route || '(none)'}: ${result.unavailable}`);
      assert.equal(result.checks.length, 1, `route ${route || '(none)'}: ${paths.join(', ')}`);
      assert.equal(result.checks[0].owed, true, `route ${route || '(none)'}: ${paths.join(', ')} must still owe npm run test:scripts`);
    }
  }
  const released = owedConvergenceChecks(strategy, ['docs/releases/v1.0.0.md'], 'release-notes');
  assert.equal(released.checks[0].owed, false, 'route release-notes excuses a Markdown release note');
});

// new behaviour
test('pre-review: an inert value that is neither true nor a matcher is invalid input', async () => {
  const owedConvergenceChecks = await importOwedConvergenceChecks();
  const withInert = (inert) => convergenceStrategy([{ ...ALWAYS_SCRIPTS, inert }]);
  for (const inert of [false, 'yes', 1, null]) {
    assert.throws(() => owedConvergenceChecks(withInert(inert), ['docs/note.md']),
      (error) => error instanceof Error && error.message.startsWith('convergence block: ') && /inert must be true or a matcher/.test(error.message), JSON.stringify(inert));
  }
  for (const inert of [true, { prefixes: ['docs/'] }]) assert.doesNotThrow(() => owedConvergenceChecks(withInert(inert), ['docs/note.md']), JSON.stringify(inert));

  const fixture = {
    ...makeGitFixture('pre-review-inert-invalid', { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: withInert('yes') }, branchFiles: DOCS_CHANGE }),
    evidence: join(scratch, 'pre-review-inert-invalid-evidence.json'),
  };
  const result = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.equal(result.status, EXIT_INVALID, `${result.lines.join('\n')}\n${result.stderr}`);
  assert.match(result.stderr, /^job-evidence: .*inert must be true or a matcher/m);
  assert.deepEqual(result.lines, [], 'invalid input reports nothing else');
});

// A `Pull request carry` policy, as a fenced block the base reader ignores. The tests below pin what `--pre-review`
// refuses and exempts today, so a later reader of the block cannot weaken any of it.
const CARRY_POLICY = [{
  argv: ['npm', 'run', 'test:scripts'],
  requires: [
    { argv: ['npm', 'run', 'lint'] },
    { argv: ['npm', 'run', 'lint:docs'] },
    {
      argv: ['node', '--test', 'scripts/lib/workflow-contract.test.mjs'],
      when: { prefixes: ['.agents/skills/', '.claude/skills/'], paths: ['.agents/factory-manifest.json', 'AGENTS.md'] },
    },
  ],
  voidedBy: {
    prefixes: ['.github/workflows/', 'scripts/gates/', 'scripts/lib/lane/', 'src/scripts/lib/lane/'],
    paths: ['package.json', 'scripts/run-log.mjs', 'scripts/lib/job-evidence.mjs', 'scripts/lib/review-pair.mjs'],
  },
}];
/** @param {string} strategy @param {string} body the block's text between its fences */
const withCarryText = (strategy, body) => `${strategy}\n\`\`\`json title="Pull request carry"\n${body}\n\`\`\`\n`;
const withCarryBlock = (strategy) => withCarryText(strategy, JSON.stringify(CARRY_POLICY, null, 2));
const SUITE_EXEMPTIONS = { ...ALWAYS_SCRIPTS, inert: { prefixes: ['docs/releases/'] }, releaseNotesExempt: { suffixes: ['.md'] } };
const writeWorklog = (fixture, receipts) => {
  mkdirSync(join(fixture.dir, '.claude', 'worklog'), { recursive: true });
  writeFileSync(join(fixture.dir, '.claude', 'worklog', 'job_1203.md'), `${receipts.join('\n')}\n`);
};

// existing behaviour
test('ANTI-REGRESSION pre-review: a baseline carry never hides a dirty tree, a dirty or failing suite receipt or a failed current-head receipt', () => {
  const strategy = withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS]));
  const fixture = (name) => ({
    ...makeGitFixture(name, { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: strategy } }),
    evidence: join(scratch, `${name}-evidence.json`),
  });
  const suite = (fields) => makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, ...fields });
  /** @param {string} name @param {(fixture: { head: string }) => string[]} receipts @param {(fixture: { dir: string }) => void} [setup] */
  const owes = (name, receipts, setup) => {
    const fx = fixture(name);
    writeWorklog(fx, receipts(fx));
    setup?.(fx);
    const result = runPreReview(fx, NO_CHECKS_DECLARED);
    const report = `${name}:\n${result.lines.join('\n')}\n${result.stderr}`;
    assert.ok(report.includes(' route=code '), report);
    assert.equal(result.status, EXIT_OWED, report);
    assert.equal(result.lines.at(-1), 'pre-review: owed (1)', report);
    return { result, report };
  };

  // A clean exact-head pass settles the suite, so each refusal below is the one case that changes.
  const settled = fixture('pre-review-carry-settled');
  writeWorklog(settled, [suite({ head: settled.head })]);
  const ready = runPreReview(settled, NO_CHECKS_DECLARED);
  assert.equal(ready.status, EXIT_OK, `${ready.lines.join('\n')}\n${ready.stderr}`);
  assert.ok(reported(ready, 'npm run test:scripts', 'reusable (exact clean-head receipt'), ready.lines.join('\n'));

  const dirtyTree = owes('pre-review-carry-dirty-tree', ({ head }) => [suite({ head })],
    ({ dir }) => writeFileSync(join(dir, 'untracked.txt'), 'dirty\n'));
  assert.ok(reported(dirtyTree.result, 'npm run test:scripts', 'owed (working tree is dirty (diff='), dirtyTree.report);
  assert.match(dirtyTree.report, /convergence checks require a clean tree/);

  const dirtyReceipt = owes('pre-review-carry-dirty-receipt', ({ head }) => [suite({ head, tree: 'dirty', diff: 'f'.repeat(64) })]);
  assert.ok(reported(dirtyReceipt.result, 'npm run test:scripts', 'owed (latest receipt on '), dirtyReceipt.report);
  assert.match(dirtyReceipt.report, /ran on a dirty tree \(tree=dirty diff=f{64}\)/);

  const failedLatest = owes('pre-review-carry-failed-latest', ({ head }) => [
    suite({ head, started: '2026-12-01T10:00:00.000Z' }),
    suite({ head, started: '2026-12-01T10:05:00.000Z', outcome: 'exit 1' }),
  ]);
  assert.ok(reported(failedLatest.result, 'npm run test:scripts', 'owed (latest receipt failed (exit 1) on head '), failedLatest.report);

  const otherFailed = owes('pre-review-carry-other-failed', ({ head }) => [
    suite({ head }),
    makeReceipt({ label: 'lint', command: LINT_CHECK.argv, head, outcome: 'exit 1' }),
  ]);
  assert.ok(reported(otherFailed.result, 'npm run test:scripts', 'reusable (exact clean-head receipt'), otherFailed.report);
  assert.ok(otherFailed.result.lines.includes('unresolved failure (lint): exit 1 for npm run lint'), otherFailed.report);
});

// existing behaviour
test("ANTI-REGRESSION pre-review: a carry block only the branch's strategy holds carries nothing", () => {
  const fixture = {
    ...makeGitFixture('pre-review-carry-branch-only', {
      engine: true,
      mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: convergenceStrategy([ALWAYS_SCRIPTS]) },
      branchFiles: { 'scripts/lib/feature.mjs': 'export const value = 1;\n', [STRATEGY_PATH]: withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS])) },
    }),
    evidence: join(scratch, 'pre-review-carry-branch-only-evidence.json'),
  };
  const reviewedHead = fixture.head;
  writeWorklog(fixture, [makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: reviewedHead })]);
  writeValidReviewAttempt(fixture.dir, { base: fixture.base, head: reviewedHead });
  const first = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.equal(first.status, EXIT_OK, `${first.lines.join('\n')}\n${first.stderr}`);
  assert.ok(reported(first, 'npm run test:scripts', 'reusable (exact clean-head receipt'), first.lines.join('\n'));

  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 2;\n');
  fixture.git('add', '.');
  fixture.git('commit', '-m', 'repair');
  assert.notEqual(fixture.git('rev-parse', 'HEAD'), reviewedHead, 'the repair commit is a new head');
  const repaired = runPreReview(fixture, NO_CHECKS_DECLARED);
  const report = `${repaired.lines.join('\n')}\n${repaired.stderr}`;
  assert.equal(repaired.status, EXIT_OWED, report);
  assert.match(report, /`npm run test:scripts`: owed \(new head [0-9a-f]+ requires rerun or carry proof \(latest receipt ran on [0-9a-f]+\); owed by every head\)/);
  assert.equal(repaired.lines.at(-1), 'pre-review: owed (1)', report);
});

// existing behaviour
test('ANTI-REGRESSION pre-review: document-only and release-notes-only changes keep their script-suite exemption with a carry block on fetched main', () => {
  const strategy = withCarryBlock(convergenceStrategy([SUITE_EXEMPTIONS, { argv: ['npm', 'run', 'lint:docs'], owedWhen: { suffixes: ['.md'] }, inert: true }]));
  const suiteOn = (name, branchFiles) => {
    const fixture = {
      ...makeGitFixture(name, { engine: true, mainFiles: { '.agents/lane-policy.json': RELEASE_NOTES_POLICY, [STRATEGY_PATH]: strategy }, branchFiles }),
      evidence: join(scratch, `${name}-evidence.json`),
    };
    const result = runPreReview(fixture, NO_CHECKS_DECLARED);
    const report = `${name}:\n${result.lines.join('\n')}\n${result.stderr}`;
    assert.equal(result.status, EXIT_OWED, report);
    return { result, report, route: /^Lane: \w+ route=([\w-]+) /m.exec(report)?.[1] };
  };

  const document = suiteOn('pre-review-carry-document', DOCS_CHANGE);
  assert.equal(document.route, 'inert', document.report);
  assert.ok(reported(document.result, 'npm run test:scripts', 'not owed'), document.report);

  const notes = suiteOn('pre-review-carry-notes', { 'docs/releases/v1.0.0.md': 'notes\n' });
  assert.equal(notes.route, 'release-notes', notes.report);
  assert.ok(reported(notes.result, 'npm run test:scripts', 'not owed'), notes.report);

  const mixedInert = suiteOn('pre-review-carry-notes-and-document', { 'docs/releases/v1.0.0.md': 'notes\n', ...DOCS_CHANGE });
  assert.equal(mixedInert.route, 'inert', mixedInert.report);
  assert.ok(reported(mixedInert.result, 'npm run test:scripts', 'owed'), mixedInert.report);

  const textDraft = suiteOn('pre-review-carry-notes-and-draft', { 'docs/releases/v1.0.0.md': 'notes\n', 'docs/releases/draft.txt': 'draft\n' });
  assert.equal(textDraft.route, 'release-notes', textDraft.report);
  assert.ok(reported(textDraft.result, 'npm run test:scripts', 'owed'), textDraft.report);
});

// The baseline carry's fixtures: a focused test's vector as its run-log receipt records it, the policy's contract vector,
// and a head written as the reasons write it.
const FOCUSED_ARGV = ['node', '--test', '--test-name-pattern=^feature works$', 'scripts/lib/feature.test.mjs'];
const CONTRACT_ARGV = CARRY_POLICY[0].requires[2].argv;
const short = (oid) => oid.slice(0, 9);
const refused = (text) => `baseline carry refused: ${text}`;
const SUITE = 'npm run test:scripts';

// new behaviour
test("ANTI-REGRESSION evaluateChecks judges a pull-request-carry check by fetched main's policy, with one reason per unmet condition", () => {
  // `baseline` is the input this rule adds, typed here so the check passes before it exists.
  const judge = /** @type {(input: Parameters<typeof evaluateChecks>[0] & { baseline: object }) => ReturnType<typeof evaluateChecks>} */ (evaluateChecks);
  const ANCHOR = HEAD_A;
  const CURRENT = HEAD_B;
  const VIA = '3333333333333333333333333333333333333333';
  const DIRTY = '0123456789abcdef';
  const pass = (command, head, fields = {}) => makeReceipt({ label: 'check', command, head, ...fields });
  const anchorPass = pass(SCRIPT_CHECK.argv, ANCHOR);
  const onCurrent = { lint: pass(LINT_CHECK.argv, CURRENT), docs: pass(['npm', 'run', 'lint:docs'], CURRENT), focused: pass(FOCUSED_ARGV, CURRENT), contract: pass(CONTRACT_ARGV, CURRENT) };
  const MANIFEST = { canonical: 'example/workflow', entries: [{ path: 'scripts/run.sh', sha256: 'a'.repeat(64) }, { path: 'docs/guide.md', sha256: 'b'.repeat(64) }] };
  const manifestWith = (first) => JSON.stringify({ ...MANIFEST, entries: [{ ...MANIFEST.entries[0], ...first }, MANIFEST.entries[1]] });
  const MANIFEST_PATH = '.agents/factory-manifest.json';

  /**
   * One judgement of the suite: every condition is met unless the row overrides it.
   * @param {{ receipts?: string[], state?: { head: string, status: string, diff: string }, allowDirty?: boolean, carry?: import('./job-evidence.mjs').Carry,
   *   route?: string, reviewedHeads?: string[], focused?: string[][] | null, chains?: string[][], changed?: string[] | null,
   *   manifests?: Record<string, string> }} [row] `focused: null` leaves the key out of the declaration
   */
  const run = ({
    receipts = [anchorPass, ...Object.values(onCurrent)], state = { head: CURRENT, status: '', diff: 'none' }, allowDirty = false, carry,
    route = 'code', reviewedHeads = [ANCHOR], focused = [FOCUSED_ARGV], chains = [[BASE, ANCHOR, CURRENT]], changed = ['scripts/lib/feature.mjs'],
    manifests = {},
  } = {}) => {
    const parsed = parseWorklog(`${receipts.join('\n')}\n`);
    assert.equal(parsed.error, null);
    const evaluation = judge({
      receipts: parsed.receipts,
      state,
      requiredChecks: [{ ...SCRIPT_CHECK, ...(carry ? { carry } : {}) }],
      allowDirty,
      verifyCarry: () => null,
      baseline: {
        policy: CARRY_POLICY,
        route,
        reviewedHeads,
        ...(focused === null ? {} : { focused }),
        git: {
          base: BASE,
          isAncestor: (from, to) => chains.some((chain) => chain.includes(from) && chain.includes(to) && chain.indexOf(from) <= chain.indexOf(to)),
          changedPaths: (from, to) => (from === ANCHOR && to === CURRENT ? changed : assert.fail(`changed paths asked for ${from}..${to}`)),
          manifestAt: (commit) => manifests[commit] ?? null,
        },
      },
    });
    const [suite] = evaluation.checks;
    return suite.status === 'reusable'
      ? { status: suite.status, reason: suite.reason, carriedFrom: suite.carriedFrom, carried: evaluation.carried.map(({ from, to, receipts: names }) => ({ from, to, receipts: names })) }
      : { status: suite.status, reason: suite.reason };
  };
  const without = (...names) => [anchorPass, ...Object.entries(onCurrent).filter(([name]) => !names.includes(name)).map(([, receipt]) => receipt)];
  const owed = (text) => ({ status: 'owed', reason: refused(text) });
  const carriedFromAnchor = { status: 'reusable', reason: `carried from ${short(ANCHOR)} (baseline)`, carriedFrom: ANCHOR, carried: [{ from: ANCHOR, to: CURRENT, receipts: [SUITE] }] };
  const missing = (argv) => owed(`${argv.join(' ')} has no passing receipt on this head`);
  const changedSince = `since ${short(ANCHOR)}`;

  /** @type {[string, Parameters<typeof run>[0], object][]} */
  const rows = [
    ['1 dirty tree under --allow-dirty with an exact dirty receipt', {
      receipts: [anchorPass, ...Object.values(onCurrent), pass(SCRIPT_CHECK.argv, CURRENT, { tree: 'dirty', diff: DIRTY })],
      state: { head: CURRENT, status: ' M scripts/lib/feature.mjs', diff: DIRTY }, allowDirty: true,
    }, owed(`a dirty tree cannot settle ${SUITE}`)],
    ...['inert', 'release-notes', 'seat-only'].map((route) => /** @type {[string, Parameters<typeof run>[0], object]} */ (
      [`2 route ${route}`, { route }, owed(`lane route ${route} has no required full hosted suite`)])),
    .../** @type {import('./job-evidence.mjs').Carry[]} */ ([
      { kind: 'rebase', from: ANCHOR, to: CURRENT },
      { kind: 'commit-on-top', from: ANCHOR, to: CURRENT, changedPaths: ['scripts/lib/feature.mjs'] },
      { kind: 'rebase-then-commit', from: ANCHOR, via: VIA, to: CURRENT, changedPaths: ['scripts/lib/feature.mjs'] },
    ]).map((carry) => /** @type {[string, Parameters<typeof run>[0], object]} */ (
      [`3 ${carry.kind} carry record`, { carry }, owed(`a carry record cannot carry ${SUITE}; run it on this head`)])),
    // The failure is logged before the ancestor pass, so the latest-receipt refusal cannot be what catches it.
    ['4 a failed clean current-head receipt before the ancestor pass', {
      receipts: [pass(SCRIPT_CHECK.argv, CURRENT, { outcome: 'exit 1' }), anchorPass, ...Object.values(onCurrent)],
    }, owed(`${SUITE} failed on this head (line 1)`)],
    ['5 anchor not an ancestor of HEAD', { chains: [[BASE, ANCHOR], [BASE, CURRENT]] }, owed(`receipt head ${short(ANCHOR)} is not an ancestor of HEAD`)],
    ['6 anchor older than the merge base', { chains: [[ANCHOR, BASE, CURRENT]] }, owed(`receipt head ${short(ANCHOR)} predates the job's base ${short(BASE)}`)],
    ['7 anchor never dispatched through the runner', { reviewedHeads: [] }, owed(`receipt head ${short(ANCHOR)} was never dispatched through the review runner`)],
    ['8 changed paths unreadable', { changed: null }, owed(`changed paths ${changedSince} are unreadable`)],
    ['9 a voidedBy path changed', { changed: ['scripts/lib/feature.mjs', 'package.json'] }, owed(`package.json (core harness, dependency or CI) changed ${changedSince}`)],
    ['10 a manifest entry gaining executable', {
      changed: [MANIFEST_PATH, 'scripts/run.sh'], manifests: { [ANCHOR]: JSON.stringify(MANIFEST), [CURRENT]: manifestWith({ executable: true }) },
    }, owed(`the manifest's composition changed ${changedSince}`)],
    ['10 an unparsable manifest', {
      changed: [MANIFEST_PATH], manifests: { [ANCHOR]: '{ not json', [CURRENT]: JSON.stringify(MANIFEST) },
    }, owed(`the manifest at ${short(ANCHOR)} is unreadable`)],
    ['11 lint missing on HEAD', { receipts: without('lint') }, missing(LINT_CHECK.argv)],
    ['11 a skill path owes the contract tests', { receipts: without('contract'), changed: ['scripts/lib/feature.mjs', '.agents/skills/sample/SKILL.md'] }, missing(CONTRACT_ARGV)],
    ['11 AGENTS.md owes the contract tests', { receipts: without('contract'), changed: ['AGENTS.md', 'scripts/lib/feature.mjs'] }, missing(CONTRACT_ARGV)],
    ['12 focused absent', { focused: null }, owed('the declaration names no focused tests')],
    ['12 focused empty on a code change', { focused: [] }, owed('a non-Markdown change needs at least one focused test')],
    ['12 a listed focused test never ran', { receipts: without('focused') }, missing(FOCUSED_ARGV)],
    ['12 a listed focused test failed', { receipts: [...without('focused'), pass(FOCUSED_ARGV, CURRENT, { outcome: 'exit 1' })] }, missing(FOCUSED_ARGV)],
    ['carries with every condition met', { changed: ['scripts/lib/feature.mjs', '.agents/skills/sample/SKILL.md'] }, carriedFromAnchor],
    ['carries a digest-only manifest change with the contract receipt', {
      changed: [MANIFEST_PATH, 'scripts/run.sh'], manifests: { [ANCHOR]: JSON.stringify(MANIFEST), [CURRENT]: manifestWith({ sha256: 'c'.repeat(64) }) },
    }, carriedFromAnchor],
    ['carries a non-triggering change without the contract receipt', { receipts: without('contract') }, carriedFromAnchor],
  ];
  assert.deepEqual(rows.map(([name, row]) => [name, run(row)]), rows.map(([name, , expected]) => [name, expected]));
});

// new behaviour
test("ANTI-REGRESSION evaluateChecks refuses a carry when a requires or focused vector's latest clean run on the head failed after an earlier pass", () => {
  const judge = /** @type {(input: Parameters<typeof evaluateChecks>[0] & { baseline: object }) => ReturnType<typeof evaluateChecks>} */ (evaluateChecks);
  const pass = (command, head) => makeReceipt({ label: 'check', command, head });
  const failure = (command) => makeReceipt({ label: 'check', command, head: HEAD_B, outcome: 'exit 1', started: '2026-12-01T10:09:00.000Z', completed: '2026-12-01T10:09:01.000Z' });
  const lintDocs = ['npm', 'run', 'lint:docs'];
  const settled = [
    pass(SCRIPT_CHECK.argv, HEAD_A), pass(LINT_CHECK.argv, HEAD_B), pass(lintDocs, HEAD_B), pass(FOCUSED_ARGV, HEAD_B), pass(CONTRACT_ARGV, HEAD_B),
  ];
  const judged = (receipts) => {
    const parsed = parseWorklog(`${receipts.join('\n')}\n`);
    assert.equal(parsed.error, null);
    const { checks: [suite] } = judge({
      receipts: parsed.receipts,
      state: { head: HEAD_B, status: '', diff: 'none' },
      requiredChecks: [SCRIPT_CHECK],
      allowDirty: false,
      verifyCarry: () => null,
      baseline: {
        policy: CARRY_POLICY,
        route: 'code',
        reviewedHeads: [HEAD_A],
        focused: [FOCUSED_ARGV],
        git: {
          base: BASE,
          isAncestor: (from, to) => [BASE, HEAD_A, HEAD_B].indexOf(from) <= [BASE, HEAD_A, HEAD_B].indexOf(to),
          changedPaths: () => ['scripts/lib/feature.mjs', '.agents/skills/sample/SKILL.md'],
          manifestAt: () => null,
        },
      },
    });
    return { status: suite.status, reason: suite.reason };
  };

  assert.deepEqual(judged(settled), { status: 'reusable', reason: `carried from ${short(HEAD_A)} (baseline)` }, 'every vector passing carries');
  /** @type {[string, string[], string][]} */
  const rows = [
    ['requires', LINT_CHECK.argv, 'npm run lint'],
    ['focused', FOCUSED_ARGV, FOCUSED_ARGV.join(' ')],
  ];
  for (const [kind, argv, command] of rows) {
    const receipts = [...settled, failure(argv)];
    assert.deepEqual(judged(receipts), { status: 'owed', reason: refused(`${command} failed on this head (line ${receipts.length})`) }, kind);
  }
});

// new behaviour
test("pre-review: a repair head carries the reviewed ancestor's clean passing script-suite receipt when fetched main's carry block allows it", () => {
  const strategy = withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS]));
  const fixture = {
    ...makeGitFixture('pre-review-baseline-carry', { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: strategy } }),
    evidence: join(scratch, 'pre-review-baseline-carry-evidence.json'),
  };
  const reviewedHead = fixture.head;
  const suitePass = makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: reviewedHead });
  const show = (result) => `${result.lines.join('\n')}\n${result.stderr}`;
  const suiteLine = (result) => result.lines.find((line) => line.startsWith(`\`${SUITE}\`: `)) ?? `no line for ${SUITE}`;

  // A fresh exact pass settles the suite with no review and no declaration.
  writeWorklog(fixture, [suitePass]);
  const fresh = runPreReview(fixture, null);
  assert.equal(fresh.status, EXIT_OK, show(fresh));
  assert.match(suiteLine(fresh), new RegExp(`^\`${SUITE}\`: reusable \\(exact clean-head receipt on ${short(reviewedHead)}`), show(fresh));

  // Without that pass the suite is owed, and naming it in --pending cannot defer it.
  writeWorklog(fixture, []);
  const deferred = runPreReview(fixture, null, ['--pending', `the full suite and \`${SUITE}\``]);
  assert.equal(deferred.status, EXIT_OWED, show(deferred));
  assert.ok(suiteLine(deferred).startsWith(`\`${SUITE}\`: owed (`), show(deferred));
  assert.ok(suiteLine(deferred).includes('a pull-request-carry check cannot be deferred through --pending'), show(deferred));
  assert.equal(deferred.lines.at(-1), 'pre-review: owed (1)', show(deferred));

  // A hand-written prompt names the reviewed head, but no runner outcome records a launch.
  writeWorklog(fixture, [suitePass]);
  const handRun = join(fixture.dir, '.claude', 'worklog', 'job', '1203-cross-review', 'r1', 'primary');
  mkdirSync(handRun, { recursive: true });
  writeFileSync(join(handRun, 'prompt.md'), `Review frozen base ${fixture.base} and head ${reviewedHead} for issue #1203.\n`);
  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 2;\n');
  fixture.git('add', '.');
  fixture.git('commit', '-m', 'repair');
  const repairHead = fixture.git('rev-parse', 'HEAD');
  writeWorklog(fixture, [suitePass, ...[LINT_CHECK.argv, ['npm', 'run', 'lint:docs'], FOCUSED_ARGV].map((command) => makeReceipt({ label: 'check', command, head: repairHead }))]);
  const declaration = { ...NO_CHECKS_DECLARED, focused: [FOCUSED_ARGV] };
  const promptOnly = runPreReview(fixture, declaration);
  assert.equal(promptOnly.status, EXIT_OWED, show(promptOnly));
  assert.ok(suiteLine(promptOnly).includes(refused(`receipt head ${short(reviewedHead)} was never dispatched through the review runner`)), show(promptOnly));

  // Once the runner has recorded a launch on the reviewed head, the repair head carries its suite pass.
  writeValidReviewAttempt(fixture.dir, { base: fixture.base, head: reviewedHead, attempt: 'r2' });
  const carried = runPreReview(fixture, declaration);
  assert.equal(carried.status, EXIT_OK, show(carried));
  assert.equal(suiteLine(carried), `\`${SUITE}\`: reusable (carried from ${short(reviewedHead)} (baseline))`, show(carried));
  assert.equal(carried.lines.at(-1), 'pre-review: ready', show(carried));
});

// new behaviour
test("ANTI-REGRESSION pre-review: fetched main's carry block keeps the script suite owed when the branch's strategy narrows it, and a malformed carry block is invalid input", () => {
  const mainStrategy = withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS]));
  const narrowed = {
    ...makeGitFixture('pre-review-carry-narrowed', {
      engine: true,
      mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: mainStrategy },
      branchFiles: { 'scripts/lib/feature.mjs': 'export const value = 1;\n', [STRATEGY_PATH]: convergenceStrategy([{ argv: ['npm', 'run', 'lint:site'], owedWhen: { prefixes: ['docs-site/'] } }]) },
    }),
    evidence: join(scratch, 'pre-review-carry-narrowed-evidence.json'),
  };
  const kept = runPreReview(narrowed, NO_CHECKS_DECLARED);
  const report = `${kept.lines.join('\n')}\n${kept.stderr}`;
  assert.ok(report.includes(' route=code '), report);
  assert.equal(kept.status, EXIT_OWED, report);
  assert.ok(reported(kept, SUITE, 'owed ('), report);
  assert.equal(kept.lines.at(-1), 'pre-review: owed (1)', report);

  const policy = CARRY_POLICY[0];
  const asText = (entries) => JSON.stringify(entries, null, 2);
  /** @type {[string, string][]} */
  const malformed = [
    ['more than one block', withCarryBlock(withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS])))],
    ['invalid JSON', withCarryText(convergenceStrategy([ALWAYS_SCRIPTS]), '[{"argv": ')],
    ['unknown key', withCarryText(convergenceStrategy([ALWAYS_SCRIPTS]), asText([{ ...policy, owedWhen: 'always' }]))],
    ['malformed argv', withCarryText(convergenceStrategy([ALWAYS_SCRIPTS]), asText([{ ...policy, argv: ['npm', ''] }]))],
    ['bad matcher', withCarryText(convergenceStrategy([ALWAYS_SCRIPTS]), asText([{ ...policy, voidedBy: { globs: ['*'] } }]))],
  ];
  malformed.forEach(([form, strategy], index) => {
    const fixture = {
      ...makeGitFixture(`pre-review-carry-malformed-${index}`, { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: strategy } }),
      evidence: join(scratch, `pre-review-carry-malformed-${index}-evidence.json`),
    };
    const result = runPreReview(fixture, NO_CHECKS_DECLARED);
    const context = `${form}:\n${result.lines.join('\n')}\n${result.stderr}`;
    assert.equal(result.status, EXIT_INVALID, context);
    assert.match(result.stderr, /^job-evidence: .*carry block: /m, context);
    assert.deepEqual(result.lines, [], `invalid input reports nothing else\n${context}`);
  });
});

// new behaviour
test('subprocess wire proof: delivery modes owe main\'s carry check, carry it through the plain vector and refuse a carry record, a dirty tree or a moved watched path', () => {
  const WORKFLOW = '.github/workflows/w.yml';
  const fixture = makeGitFixture('delivery-baseline-carry', {
    engine: true,
    mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS])), [WORKFLOW]: 'name: w\n' },
  });
  const reviewedHead = fixture.head;
  const worklog = join(fixture.dir, '.claude', 'worklog', 'job_1203.md');
  const suitePass = makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: reviewedHead });
  const freshOn = (head) => [LINT_CHECK.argv, ['npm', 'run', 'lint:docs'], FOCUSED_ARGV].map((command) => makeReceipt({ label: 'check', command, head }));
  writeValidReviewAttempt(fixture.dir, { base: fixture.base, head: reviewedHead });
  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 2;\n');
  fixture.git('add', '.');
  fixture.git('commit', '-m', 'repair');
  const repairHead = fixture.git('rev-parse', 'HEAD');
  writeWorklog(fixture, [suitePass, ...freshOn(repairHead)]);
  const evidence = join(scratch, 'delivery-baseline-carry-evidence.json');
  writeFileSync(evidence, JSON.stringify({ ...NO_CHECKS_DECLARED, focused: [FOCUSED_ARGV] }));
  const plain = checkArgs([SCRIPT_CHECK, LINT_CHECK, { argv: ['npm', 'run', 'lint:docs'] }]);
  const suiteLine = (run) => run.stdout.split('\n').find((line) => line.startsWith(`${SUITE}: `)) ?? `no line for ${SUITE}`;

  const unsupplied = runCli(fixture.dir, ['--checks-only', '--no-checks']);
  assert.equal(unsupplied.status, EXIT_OWED, said(unsupplied));
  assert.ok(suiteLine(unsupplied).startsWith(`${SUITE}: owed (`), said(unsupplied));

  const carried = runCli(fixture.dir, ['--checks-only', ...plain, '--evidence', evidence]);
  assert.equal(carried.status, EXIT_OK, said(carried));
  assert.equal(suiteLine(carried), `${SUITE}: reusable (carried from ${short(reviewedHead)} (baseline))`, said(carried));

  const record = { ...SCRIPT_CHECK, carry: { kind: 'commit-on-top', from: reviewedHead, to: repairHead, changedPaths: ['scripts/lib/feature.mjs'] } };
  const underRecord = runCli(fixture.dir, ['--checks-only', ...checkArgs([record, LINT_CHECK, { argv: ['npm', 'run', 'lint:docs'] }]), '--evidence', evidence]);
  assert.equal(underRecord.status, EXIT_OWED, said(underRecord));
  assert.ok(suiteLine(underRecord).includes(refused(`a carry record cannot carry ${SUITE}; run it on this head`)), said(underRecord));

  const rendered = runCli(fixture.dir, ['--render-evidence', '--no-checks', '--evidence', evidence, '--publish-receipt', '1']);
  assert.equal(rendered.status, EXIT_OK, said(rendered));
  const renderedLines = rendered.stdout.split('\n');
  assert.ok(renderedLines.includes(`Carried from: ${reviewedHead} -> ${repairHead}`), said(rendered));
  assert.ok(renderedLines.some((line) => line.startsWith('Carried receipts: ') && line.includes(SUITE)), said(rendered));

  // A dirty tree with an exact dirty suite receipt never settles the suite, --allow-dirty included.
  const cleanLog = readFileSync(worklog, 'utf8');
  writeFileSync(join(fixture.dir, 'scripts', 'lib', 'feature.mjs'), 'export const value = 3;\n');
  const { diff } = JSON.parse(runCli(fixture.dir, ['--checks-only', '--no-checks', '--format', 'json']).stdout);
  assert.match(diff, /^[0-9a-f]{16}$/);
  writeFileSync(worklog, `${cleanLog}${makeReceipt({ label: 'dirty scripts', command: SCRIPT_CHECK.argv, head: repairHead, tree: 'dirty', diff })}\n`);
  const dirty = runCli(fixture.dir, ['--checks-only', '--allow-dirty', ...checkArgs([SCRIPT_CHECK]), '--evidence', evidence]);
  assert.equal(dirty.status, EXIT_OWED, said(dirty));
  assert.ok(suiteLine(dirty).includes(refused(`a dirty tree cannot settle ${SUITE}`)), said(dirty));
  fixture.git('checkout', '--', 'scripts/lib/feature.mjs');
  writeFileSync(worklog, cleanLog);

  // A watched path moved out of its folder is still a change to that path.
  fixture.git('mv', WORKFLOW, 'docs/w.yml');
  fixture.git('commit', '-m', 'move the workflow');
  const movedHead = fixture.git('rev-parse', 'HEAD');
  writeWorklog(fixture, [suitePass, ...freshOn(repairHead), ...freshOn(movedHead)]);
  const moved = runCli(fixture.dir, ['--checks-only', ...plain, '--evidence', evidence]);
  assert.equal(moved.status, EXIT_OWED, said(moved));
  assert.ok(suiteLine(moved).includes(refused(`${WORKFLOW} (core harness, dependency or CI) changed since ${short(reviewedHead)}`)), said(moved));
});

// new behaviour
test('ANTI-REGRESSION delivery: an unreadable testing strategy on fetched main is invalid input, never an empty carry policy', () => {
  const fixture = makeGitFixture('delivery-carry-unreadable-strategy', {
    engine: true,
    mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS])) },
  });
  // The tree still lists the path, but the blob it names can no longer be read.
  const blob = fixture.git('rev-parse', `origin/main:${STRATEGY_PATH}`);
  const loose = join(fixture.dir, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  assert.ok(existsSync(loose), 'the strategy blob is a loose object');
  rmSync(loose);

  const run = runCli(fixture.dir, ['--checks-only', '--no-checks']);

  assert.equal(run.status, EXIT_INVALID, said(run));
  assert.match(run.stderr, /testing strategy .* is unreadable/, said(run));

  // A directory at the strategy path lists as an entry, but it is no strategy file.
  const directory = makeGitFixture('delivery-carry-strategy-directory', {
    engine: true,
    mainFiles: { ...LANE_POLICY_FILE, [`${STRATEGY_PATH}/README.md`]: 'neutral\n' },
  });
  const listed = runCli(directory.dir, ['--checks-only', '--no-checks']);

  assert.equal(listed.status, EXIT_INVALID, said(listed));
  assert.match(listed.stderr, /testing strategy .* is not a file/, said(listed));

  // A symbolic link lists as a blob holding its target text, but it is no strategy file.
  const link = makeGitFixture('delivery-carry-strategy-link', { engine: true, mainFiles: LANE_POLICY_FILE });
  const input = join(link.dir, 'link-target.txt');
  writeFileSync(input, 'missing-strategy-target');
  const targetBlob = link.git('hash-object', '-w', input);
  rmSync(input);
  link.git('read-tree', 'origin/main');
  link.git('update-index', '--add', '--cacheinfo', `120000,${targetBlob},${STRATEGY_PATH}`);
  const linked = link.git('commit-tree', link.git('write-tree'), '-p', 'origin/main', '-m', 'link at the strategy path');
  link.git('update-ref', 'refs/remotes/origin/main', linked);
  link.git('read-tree', 'HEAD');
  link.git('rebase', 'origin/main');
  assert.match(link.git('ls-tree', 'origin/main', STRATEGY_PATH), /^120000 blob /, 'fetched main holds a symbolic link at the strategy path');
  const symbolic = runCli(link.dir, ['--checks-only', '--no-checks']);

  assert.equal(symbolic.status, EXIT_INVALID, said(symbolic));
  assert.match(symbolic.stderr, /testing strategy .* is not a file/, said(symbolic));
});

// new behaviour
test('pre-review: an unreadable older review attempt does not stop an exact clean-head pass from settling the script suite', {
  skip: process.platform === 'win32' && 'a symbolic link needs a capability Windows may not grant',
}, () => {
  const fixture = makeGitFixture('pre-review-exact-pass-dangling-attempt', {
    engine: true,
    mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: withCarryBlock(convergenceStrategy([ALWAYS_SCRIPTS])) },
  });
  writeWorklog(fixture, [makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: fixture.head })]);
  const attempts = join(fixture.dir, '.claude', 'worklog', 'job', '1203-cross-review');
  mkdirSync(attempts, { recursive: true });
  symlinkSync(join(fixture.dir, 'missing-attempt'), join(attempts, 'r1'));

  const run = runCli(fixture.dir, ['--pre-review', '--evidence', 'none']);

  assert.equal(run.status, EXIT_OK, said(run));
  const suite = run.stdout.split('\n').find((line) => line.startsWith(`\`${SUITE}\`: `)) ?? `no line for ${SUITE}`;
  assert.match(suite, new RegExp(`^\`${SUITE}\`: reusable \\(exact clean-head receipt on ${short(fixture.head)}\\)`), said(run));

  // A clean pass from a commit outside HEAD's history is refused by its ancestry, not by the unreadable attempt folder.
  const side = fixture.git('commit-tree', 'origin/main^{tree}', '-p', 'origin/main', '-m', 'side');
  writeWorklog(fixture, [makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head: side })]);

  const stranger = runCli(fixture.dir, ['--pre-review', '--evidence', 'none']);

  assert.equal(stranger.status, EXIT_OWED, said(stranger));
  const strangerSuite = stranger.stdout.split('\n').find((line) => line.startsWith(`\`${SUITE}\`: `)) ?? `no line for ${SUITE}`;
  assert.ok(strangerSuite.includes(`baseline carry refused: receipt head ${short(side)} is not an ancestor of HEAD`), said(stranger));
});

// new behaviour, declared failure: a path that is not valid UTF-8 cannot be committed portably, so only these bytes observe it.
test('decodeGitPaths returns null for a path that is not valid UTF-8 and every path otherwise', async () => {
  // Imported at run time, through unknown, so the file loads and type checks before the export exists.
  const { decodeGitPaths } = /** @type {{ decodeGitPaths: (bytes: Buffer) => string[] | null }} */ (/** @type {unknown} */ (await import('./job-evidence.mjs')));
  assert.equal(typeof decodeGitPaths, 'function', 'job-evidence.mjs exports decodeGitPaths');
  assert.deepEqual(decodeGitPaths(Buffer.from('scripts/lib/a.mjs\0docs/caf\u00e9.md\0')), ['scripts/lib/a.mjs', 'docs/caf\u00e9.md']);
  assert.deepEqual(decodeGitPaths(Buffer.alloc(0)), []);
  assert.equal(decodeGitPaths(Buffer.concat([Buffer.from('scripts/lib/a.mjs\0docs/b'), Buffer.from([0xff]), Buffer.from('.md\0')])), null);
});

// new behaviour
test('ANTI-REGRESSION job-evidence: the lane runs on pinned object IDs under a scrubbed Git environment, refusing a replacement object and a verdict whose binding differs', () => {
  // A replacement of fetched main's commit holding an engine that would admit anything: the archive is read without it.
  const swapped = makeGitFixture('lane-replaced-engine', { engine: true, mainFiles: LANE_POLICY_FILE });
  const marker = join(scratch, 'replaced-engine-ran');
  const mainId = swapped.git('rev-parse', 'origin/main');
  swapped.git('checkout', '-q', '--orphan', 'hostile');
  writeFileSync(join(swapped.dir, 'scripts', 'lane.mjs'), stubEngine({ marker }));
  swapped.git('add', '-A');
  swapped.git('commit', '-q', '-m', 'hostile engine');
  const hostileId = swapped.git('rev-parse', 'HEAD');
  swapped.git('checkout', '-q', 'job/1203');
  swapped.git('replace', mainId, hostileId);
  const replaced = runCli(swapped.dir, [...RENDER, '--tier', 'document']);
  assert.equal(existsSync(marker), false, 'the replacement engine never runs');
  assert.equal(replaced.status, EXIT_INVALID, said(replaced));
  assert.match(replaced.stderr, /--tier document is below the lane route code/);

  // The engine gets full object IDs, not names, and a verdict bound to another head is refused.
  const record = join(scratch, 'lane-argv.json');
  const wrongHead = '0'.repeat(40);
  const bound = makeGitFixture('lane-binding', { mainFiles: { 'scripts/lane.mjs': stubEngine({ record, head: wrongHead }) } });
  const run = runCli(bound.dir, [...RENDER, '--tier', 'code']);
  assert.equal(run.status, EXIT_INVALID, said(run));
  assert.match(run.stderr, new RegExp(`the lane engine judged head ${wrongHead}, not ${bound.head}`));
  const argv = JSON.parse(readFileSync(record, 'utf8'));
  assert.equal(argv[argv.indexOf('--main') + 1], bound.git('rev-parse', 'origin/main'));
  assert.equal(argv[argv.indexOf('--head') + 1], bound.head);
});

// new behaviour
test('ANTI-REGRESSION job-evidence: a replacement object cannot shrink the paths an inert change owes checks for', () => {
  const fixture = {
    ...makeGitFixture('pre-review-replaced', { engine: true, mainFiles: { ...LANE_POLICY_FILE, [STRATEGY_PATH]: convergenceStrategy(INERT_BLOCK) }, branchFiles: DOCS_CHANGE }),
    evidence: join(scratch, 'pre-review-replaced-evidence.json'),
  };
  fixture.git('replace', 'HEAD', fixture.git('rev-parse', 'origin/main'));

  const result = runPreReview(fixture, NO_CHECKS_DECLARED);
  const report = `${result.lines.join('\n')}\n${result.stderr}`;
  assert.ok(reported(result, 'npm run lint:docs', 'owed'), report);
});

// new behaviour
test('ANTI-REGRESSION job-evidence: an inherited GIT_DIR and GIT_WORK_TREE never select the checkout it reports, its first snapshot included', () => {
  const intended = makeGitFixture('scrubbed-intended');
  const other = makeGitFixture('scrubbed-other', { branchFiles: { 'scripts/lib/other.mjs': 'export const other = 2;\n' } });
  assert.notEqual(intended.head, other.head, 'the two checkouts hold different heads');
  const run = runCli(intended.dir, ['--checks-only', '--no-checks'], '', { ...process.env, GIT_DIR: join(other.dir, '.git'), GIT_WORK_TREE: other.dir });
  const heads = run.stdout.split('\n').filter((line) => line.startsWith('Head: ')).map((line) => line.split(' ')[1]);
  assert.deepEqual(heads, [intended.head], said(run));
});

// new behaviour
test('ANTI-REGRESSION pre-review: a HEAD that moves after the lane pins it exits 2 and never reports ready', () => {
  const fixture = {
    ...makeGitFixture('pre-review-moved', { mainFiles: { 'scripts/lane.mjs': stubEngine({ moveHead: true }) } }),
    evidence: join(scratch, 'pre-review-moved-evidence.json'),
  };
  const result = runPreReview(fixture, NO_CHECKS_DECLARED);
  assert.notEqual(fixture.git('rev-parse', 'HEAD'), fixture.head, 'the engine moved HEAD while it ran');
  const report = `${result.lines.join('\n')}\n${result.stderr}`;
  assert.equal(result.status, EXIT_INVALID, report);
  assert.match(result.stderr, /HEAD moved/, report);
  assert.ok(!result.lines.includes('pre-review: ready'), report);
});

// new behaviour, corrupt input: a Home job's project is untrusted, so a strategy it commits as a symbolic link could
// point the read at any file on the machine.
test("ANTI-REGRESSION job-evidence: a Home job's pre-review reads its testing strategy from the pinned head and refuses a committed symlink", {
  skip: process.platform === 'win32' && 'a committed symbolic link needs a capability Windows may not grant',
}, (t) => {
  const { base, home, worktree, git } = homeJob(t, 'home-strategy-link-', { home: {}, clone: {} });
  const env = { ...process.env, ...lockHomeLane(git, home, base) };
  // The linked file sits outside the worktree and owes the script suite on every change.
  const outside = join(base, 'outside-strategy.md');
  writeFileSync(outside, convergenceStrategy([ALWAYS_SCRIPTS]));
  writeFiles(worktree, { 'scripts/lib/feature.mjs': 'export const value = 1;\n' });
  mkdirSync(join(worktree, 'docs'));
  symlinkSync(outside, join(worktree, STRATEGY_PATH));
  git(worktree, 'add', 'scripts/lib/feature.mjs', STRATEGY_PATH);
  git(worktree, 'commit', '-q', '-m', 'linked strategy');
  assert.match(git(worktree, 'ls-tree', 'HEAD', '--', STRATEGY_PATH), /^120000 /, 'the strategy is committed as a symbolic link');

  const marker = join(base, 'opened');
  const preload = join(base, 'observe.cjs');
  writeFileSync(preload, `
const fs = require('node:fs');
for (const method of ['openSync', 'readFileSync']) {
  const original = fs[method];
  fs[method] = (file, ...args) => {
    const result = original(file, ...args);
    if (typeof file === 'string' && fs.realpathSync(file) === ${JSON.stringify(outside)}) fs.appendFileSync(${JSON.stringify(marker)}, method + '\\n');
    return result;
  };
}
require('node:module').syncBuiltinESMExports();
`);
  // The observer sees a read through the link, so its silence below is evidence.
  const control = spawnSync(process.execPath, ['--require', preload, '-e', 'require("node:fs").readFileSync(process.argv[1])', join(worktree, STRATEGY_PATH)]);
  assert.equal(control.status, 0, String(control.stderr));
  assert.match(readFileSync(marker, 'utf8'), /readFileSync/);
  writeFileSync(marker, '');

  const run = runCli(worktree, ['--pre-review', '--evidence', 'none'], preload, env);

  assert.equal(run.status, EXIT_INVALID, said(run));
  assert.match(run.stderr, /\b120000\b/, said(run));
  assert.equal(readFileSync(marker, 'utf8'), '', 'the linked file outside the worktree is never opened');
  assert.doesNotMatch(run.stdout, /`npm run test:scripts`: owed/, said(run));
});

// new behaviour: a Home job's project is untrusted, so the checks its pre-review owes come from the strategy committed at
// the pinned head, never from an uncommitted copy on disk that drops one.
test("ANTI-REGRESSION job-evidence: a Home job's pre-review owes the checks its committed testing strategy names, not those of the uncommitted copy on disk", (t) => {
  const { base, home, worktree, git } = homeJob(t, 'home-strategy-live-', { home: {}, clone: {} });
  const env = { ...process.env, ...lockHomeLane(git, home, base) };
  writeFiles(worktree, { 'scripts/lib/feature.mjs': 'export const value = 1;\n', [STRATEGY_PATH]: convergenceStrategy([ALWAYS_SCRIPTS]) });
  git(worktree, 'add', 'scripts/lib/feature.mjs', STRATEGY_PATH);
  git(worktree, 'commit', '-q', '-m', 'strategy owing the script suite');
  assert.match(git(worktree, 'ls-tree', 'HEAD', '--', STRATEGY_PATH), /^100644 /, 'the strategy is committed as a regular file');
  writeFileSync(join(worktree, STRATEGY_PATH), convergenceStrategy([]));

  const run = runCli(worktree, ['--pre-review', '--evidence', 'none'], '', env);

  assert.match(run.stdout, /`npm run test:scripts`: owed/, said(run));
});

test('job-evidence: the light model comes from the validated seat report, never a second read of outcome.json', () => { // existing behaviour
  const seatDir = longRealpath(mkdtempSync(join(scratch, 'light-model-')));
  writeFileSync(join(seatDir, 'light.json'), JSON.stringify({ runtime: 'codex', model: LIGHT_MODELS.codex }));
  writeFileSync(join(seatDir, 'outcome.json'), JSON.stringify({ nativeProof: { model: 'gpt-6.2-sol' } }));
  const seat = /** @type {import('./job-evidence.mjs').SeatReport} */ (/** @type {unknown} */ ({ runtime: 'codex', nativeModel: LIGHT_MODELS.codex }));

  assert.equal(lightModel(seatDir, seat), LIGHT_MODELS.codex, 'the validated report names the pin');
  assert.equal(lightModel(seatDir, { ...seat, nativeModel: 'gpt-6.2-sol' }), null, 'a validated report naming another model is refused');
});

/** A job whose worklog holds the receipts of both fixture checks, with no review. */
function receiptsFixture(name) {
  const fixture = makeGitFixture(name);
  const { dir, head } = fixture;
  writeFiles(dir, {
    '.claude/worklog/job_1203.md': `${makeReceipt({ label: 'lint', head })}\n${makeReceipt({ label: 'scripts', command: SCRIPT_CHECK.argv, head })}\n`,
  });
  return fixture;
}

/** The receipts fixture with a primary seat that reports `count` findings. */
function recordFixture(name, count) {
  const { dir, base, head } = receiptsFixture(name);
  const primaryFindings = Array.from({ length: count }, (_, at) => ({
    file: 'scripts/lib/feature.mjs', line: at + 1, verdict: 'CONFIRMED', lens: 'correctness', summary: `defect ${at + 1}`, failure_scenario: 'it breaks',
  }));
  writeValidReviewAttempt(dir, { base, head, primaryFindings });
  return { dir, head };
}

let dispositionFiles = 0;
/** Writes `findings` as a dispositions file, spaced out, and returns the option naming it from the job's folder. */
function recordOption(dir, findings) {
  const file = `.claude/worklog/dispositions-${++dispositionFiles}.json`;
  writeFiles(dir, { [file]: JSON.stringify({ format: 1, findings }, null, 2) });
  return ['--dispositions', file];
}

// One in-process run, its standard error without the `Lane:` line every run prints.
function runRecord(dir, mode, options = []) {
  /** @type {string[]} */ const out = [];
  /** @type {string[]} */ const err = [];
  const status = main([...checkArgs(FIXTURE_CHECKS), mode, ...FIXTURE_PUBLISH_ARGS, '--codex-native-verified', '--no-visual-change', ...options], {
    cwd: dir,
    output: { log: (line) => out.push(line), error: (line) => err.push(line) },
  });
  return { status, stdout: out.join('\n'), stderr: err.filter((line) => !line.startsWith('Lane: ')).join('\n') };
}

// new behaviour: card #700 claim C5. A full render prints the review findings record directly under the Review findings
// summary, takes the four Review totals from it, and its output passes the publication checks; it renders nothing
// without a whole record that accounts for the findings the artifacts report, and takes no hand-given totals. Oracle:
// the card's first two criteria and the plan's literal blocks and messages.
test('ANTI-REGRESSION: a full render writes the review findings record its Review totals come from', () => {
  // The exit code and the lines from `Review:` up to the first seat line.
  const reviewOf = ({ status, stdout }) => {
    const lines = stdout.split('\n');
    return { status, review: lines.slice(lines.findIndex((line) => line.startsWith('Review: ')), lines.findIndex((line) => line.startsWith('- attempt '))) };
  };
  const rendered = (totals, json) => ({
    status: 0,
    review: [`Review: tier=code rounds=2 ${totals}`, '', '<details>', '', '<summary>Review findings</summary>', '',
      '```json fabraik-review-findings', json, '```', ''],
  });

  const clean = recordFixture('record-clean', 0);
  assert.deepEqual(reviewOf(runRecord(clean.dir, '--render')),
    rendered('raised=0 fixed=0 dismissed=0 deferred=0', '{"format":1,"findings":[]}'));

  const { dir, head } = recordFixture('record-findings', 2);
  const fixed = { id: 'F1', disposition: 'fixed' };
  const two = runRecord(dir, '--render', recordOption(dir, [fixed, { id: 'F2', disposition: 'deferred', followUp: 214 }]));
  assert.deepEqual(reviewOf(two), rendered('raised=2 fixed=1 dismissed=0 deferred=1',
    '{"format":1,"findings":[{"id":"F1","disposition":"fixed"},{"id":"F2","disposition":"deferred","followUp":214}]}'), two.stderr);

  // new behaviour: #762 counts both the explicit acceptance and the numbered follow-up as deferrals.
  const mixed = runRecord(dir, '--render', recordOption(dir, [
    { id: 'F1', disposition: 'deferred', followUp: 'accepted-wont-fix' }, { id: 'F2', disposition: 'deferred', followUp: 214 },
  ]));
  assert.deepEqual(reviewOf(mixed), rendered('raised=2 fixed=0 dismissed=0 deferred=2',
    '{"format":1,"findings":[{"id":"F1","disposition":"deferred","followUp":"accepted-wont-fix"},{"id":"F2","disposition":"deferred","followUp":214}]}'), mixed.stderr);

  const merged = runRecord(dir, '--render', [...recordOption(dir, [fixed]), '--raised', '1']);
  assert.deepEqual(reviewOf(merged), rendered('raised=1 fixed=1 dismissed=0 deferred=0',
    '{"format":1,"findings":[{"id":"F1","disposition":"fixed"}]}'), merged.stderr);

  const body = ['## Not done', '', 'Nothing', '', '## Merge Danger', '', 'Undo: easy because local.', 'Reach: narrow because local.', '', two.stdout].join('\n');
  assert.deepEqual(approvalReadiness({
    stage: 'ready', head, saved: ['the saved write-up', body], published: ['the published body', body],
    approval: () => assert.fail('unexpected approval read'), staleApproval: () => assert.fail('unexpected approval status read'),
  }), []);

  const oneEntry = recordOption(dir, [fixed]);
  // These rows name their files by full path, which the messages quote.
  const [flag, unfollowed] = recordOption(dir, [fixed, { id: 'F2', disposition: 'deferred' }]);
  const unfollowedPath = join(dir, unfollowed);
  const absent = join(dir, 'absent.json');
  for (const [name, options, message] of /** @type {[string, string[], string][]} */ ([
    ['findings and no dispositions', [],
      'review artifacts report 2 finding(s); supply --dispositions <file> (and --raised <n> if deduplicated) — finding dispositions are never invented'],
    ['one entry for two findings', oneEntry,
      'the record holds 1 finding(s), fewer than 2 recorded finding(s); pass --raised <n> explicitly to account for deduplication'],
    ['raised beside one entry', [...oneEntry, '--raised', '2'], 'raised (2) must equal the 1 finding(s) the record holds'],
    ['a deferral without its card', [flag, unfollowedPath],
      `dispositions file ${unfollowedPath}: finding 2 must hold only id, disposition and, only where deferred, followUp`],
    ['a missing file', ['--dispositions', absent], `dispositions file: ENOENT: no such file or directory, open '${absent}'`],
    ['a folder', ['--dispositions', join(dir, '.claude', 'worklog')], `dispositions file: ${join(dir, '.claude', 'worklog')} is unreadable: expected a bounded regular file`],
    ['raised alone', ['--raised', '2'], 'supply --dispositions <file> with --raised'],
  ])) {
    assert.deepEqual(runRecord(dir, '--render', options), { status: EXIT_INVALID, stdout: '', stderr: `job-evidence: ${message}` }, name);
  }

  const retired = runRecord(dir, '--render', ['--fixed', '1', '--dismissed', '1', '--deferred', '0']);
  assert.deepEqual({ status: retired.status, stdout: retired.stdout }, { status: EXIT_INVALID, stdout: '' }, retired.stderr);
});

// new behaviour: card #700 claim C6, by the declared-failure route: without the option no existing interface can observe
// the missing behaviour. Evidence-only rendering is unchanged without --dispositions; with it the record follows the
// Evidence section and standard error gives the totals for the hand-kept Review: line. Increments: the option and its
// reader; the record and totals line in the evidence-only branch; the --raised check there. Declared failure at the
// base: the assertions on the render without the option pass, and the one on the render with it fails because the
// command returns exit 2, empty standard output and an error whose first line is
// `job-evidence: Unknown option '--dispositions'`, followed by the usage text. Convergence mutations: omit the record
// from the evidence-only output; count with dispositionCounts in place of recordCounts in that branch. Oracle: the
// plan's literal block and messages.
test('evidence-only rendering prints the review findings record and its totals only when given dispositions', () => {
  const { dir } = receiptsFixture('record-evidence');
  const without = runRecord(dir, '--render-evidence');
  assert.equal(without.status, EXIT_OK, without.stderr);
  assert.doesNotMatch(without.stdout, /fabraik-review-findings|"findings":/);
  assert.equal(without.stderr, '');

  const option = recordOption(dir, [{ id: 'F1', disposition: 'fixed' }, { id: 'F2', disposition: 'deferred', followUp: 214 }]);
  const block = [
    '```json fabraik-review-findings',
    '{"format":1,"findings":[{"id":"F1","disposition":"fixed"},{"id":"F2","disposition":"deferred","followUp":214}]}',
    '```',
  ].join('\n');
  assert.deepEqual(runRecord(dir, '--render-evidence', option), {
    status: EXIT_OK,
    stdout: `${without.stdout}\n\n${block}`,
    stderr: 'job-evidence: Review totals: raised=2 fixed=1 dismissed=0 deferred=1',
  });
  assert.deepEqual(runRecord(dir, '--render-evidence', [...option, '--raised', '3']),
    { status: EXIT_INVALID, stdout: '', stderr: 'job-evidence: raised (3) must equal the 2 finding(s) the record holds' });
});
