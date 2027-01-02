// Tests for the shared review-pair command (`scripts/review-pair.mjs`, `scripts/lib/review-pair.mjs`),
// covering Codex primary/supplemental, Claude seats (`--writer codex`), and optional Antigravity supplemental
// (`supplementalReviewer` in `.agents/factory-settings.json`, with fallback when `agy` is unavailable).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  antigravityArgs, buildAntigravityPrompt, buildPrompt, buildReviewDispatch, claudeArgs,
  launcherSettings, launchArgs, seatSettings,
} from './review-pair.mjs';
import * as nativeReview from './review-pair-native.mjs';
import { parseReviewVerdict, validateAntigravityResult, validateClaudeResult, validateRelay } from './review-result.mjs';
import { parseJobHistory } from './job-history.mjs';
import { longRealpath } from './factory-sync.mjs';
import { JOB_IDENTITY_ENV, SEAT_ROLE_ENV } from './runtimes.mjs';
import { CODEX_SHARED_CONTRACTS, repairWorkflowSnapshot } from './workflow-pin.mjs';

const SCRIPT = fileURLToPath(new URL('../review-pair.mjs', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'review-pair-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const DONE = 'review delivered in full';
const verdict = (failureTrace) => JSON.stringify({ findings: [], dismissed: [], failure_trace: failureTrace });
const receipt = (seat) => JSON.stringify({ type: 'item.completed', item: { type: 'agent_message',
  text: `Named Codex seat completed: ${seat} (/home/x/.codex/sessions/child.jsonl)` } });
const failure = (seat) => JSON.stringify({ type: 'item.completed', item: { type: 'agent_message',
  text: `Named Codex seat failed: ${seat}: capped` } });
const started = (id) => JSON.stringify({ type: 'thread.started', thread_id: id });

test('review pair: each seat\'s prompt carries the frozen base, head, card, plan, pending list and settled list and excludes the peer folder', () => {
  const input = {
    seat: 'reviewer',
    issue: 1190,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    outDir: '/w/out',
    peerDir: '/w/out/supplemental',
    plan: '/w/plan.md',
    pending: 'full suite and security-reviewer',
  };
  const prompt = buildPrompt(input);
  for (const wanted of [input.base, input.head, '#1190', 'reviewer', '/w/out/card.md', '/w/out/settled.md', '/w/plan.md',
    'full suite and security-reviewer', 'failure_trace', DONE, 'Named Codex seat completed: reviewer (',
    'Named Codex seat failed']) {
    assert.ok(prompt.includes(wanted), `prompt lacks ${wanted}`);
  }
  assert.match(prompt, /only on evidence that changed after (its|the) settlement/);
  const peerLines = prompt.split('\n').filter((line) => line.includes(input.peerDir));
  assert.ok(peerLines.length > 0, 'the peer folder is named only to forbid it');
  for (const line of peerLines) assert.match(line, /Do not read/);
  assert.ok(!prompt.includes('Extra context.'));
  assert.ok(buildPrompt({ ...input, context: 'Extra context.\nSecond line.' }).includes('Extra context.\nSecond line.'));
});

test('review pair: named launcher args keep the primary reviewer settings and disable approval', () => {
  const primary = seatSettings('name = "reviewer"\nmodel = "gpt-6.2-sol"\nmodel_reasoning_effort = "high"\n', 'reviewer.toml');
  const astra = seatSettings('model = "gpt-6.3-astra"\nmodel_reasoning_effort = "xhigh"\n', 'oracle.toml');
  const terra = seatSettings('model = "gpt-6.1-terra"\nmodel_reasoning_effort = "medium"\n', 'reviewer-supplemental.toml');
  assert.deepEqual(primary, { model: 'gpt-6.2-sol', effort: 'high' });
  assert.deepEqual(launcherSettings(astra, primary), { model: 'gpt-6.2-sol', effort: 'high' });
  assert.deepEqual(launcherSettings(terra, primary), { model: 'gpt-6.1-terra', effort: 'medium' });
  assert.throws(() => seatSettings('model = "gpt-6.2-sol"\n', 'a.toml'), /a\.toml/);
  assert.throws(() => seatSettings('model_reasoning_effort = "high"\n', 'b.toml'), /b\.toml/);
  assert.deepEqual(launchArgs({ model: 'gpt-6.2-sol', effort: 'high', resultPath: '/o/review.md' }), [
    '--ask-for-approval', 'never', '-c', 'approval_policy="never"', '--disable', 'apps', '--disable', 'plugins',
    '--disable', 'memories', '-c', 'web_search="disabled"', 'exec', '-m', 'gpt-6.2-sol',
    '-c', 'model_reasoning_effort=high', '-c', 'agents.max_depth=2', '-s', 'read-only', '--skip-git-repo-check',
    '--json', '-o', '/o/review.md', '-C', '.', '-']);
  const codexDoc = readFileSync(new URL('../../src/.agents/skills/resume/references/codex.md', import.meta.url), 'utf8');
  const documented = /```sh\n(env [^`]*?codex --ask-for-approval[\s\S]*?)\n```/.exec(codexDoc)?.[1];
  assert.ok(documented, 'codex.md must document the named launcher command');
  const tokens = documented.replace(/\\\n\s*/g, ' ').replace(/\s*< <private-prompt> > <private-events>$/, '').trim()
    .split(/\s+/).map((token) => token.replace(/^'(.*)'$/, '$1'));
  const codexAt = tokens.indexOf('codex');
  assert.deepEqual(tokens.slice(0, codexAt), ['env', ...JOB_IDENTITY_ENV.flatMap((name) => ['-u', name]), `${SEAT_ROLE_ENV}=<seat>`]);
  assert.deepEqual(tokens.slice(codexAt), ['codex', ...launchArgs({
    model: '<launcher-model>', effort: '<launcher-effort>', resultPath: '<private-result>',
  })]);
});

test('review pair: a relay with the completion line, a JSON object with a nonblank failure_trace and the seat receipt is relay-valid', () => {
  const review = `${verdict('Traced the caller; no failure found.')}\n\n${DONE}\n`;
  const clean = validateRelay({ seat: 'reviewer', exitCode: 0, review,
    events: `${started('th-1')}\n${receipt('reviewer')}\n` });
  assert.deepEqual(clean, { valid: true, cause: null, malformed: 0, threadId: 'th-1' });
  // A malformed events line is skipped and counted, never fatal on its own.
  const noisy = validateRelay({ seat: 'reviewer-supplemental', exitCode: 0, review,
    events: `${started('th-2')}\nWARN not json\n${receipt('reviewer-supplemental')}\n` });
  assert.deepEqual(noisy, { valid: true, cause: null, malformed: 1, threadId: 'th-2' });
  // Prose around the JSON object is tolerated.
  const prose = validateRelay({ seat: 'reviewer', exitCode: 0, review: `Findings follow.\n${verdict('trace')}\n${DONE}`,
    events: receipt('reviewer') });
  assert.equal(prose.valid, true);
  assert.equal(prose.threadId, null);
});

// new behaviour: the launcher's exact report of a missing role parameter gets a runner cause.
test('review pair: a relay reporting that spawn_agent has no role parameter is invalid with that exact cause', () => {
  const report = 'Named Codex seat failed: reviewer: spawn_agent has no role parameter';
  const events = `${started('th-1')}\n${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: report } })}\n`;
  const result = validateRelay({ seat: 'reviewer', exitCode: 0, review: `${report}\n`, events });
  assert.equal(result.valid, false);
  assert.equal(result.cause,
    'the runtime\'s spawn_agent has no role parameter, so the launcher cannot start the seat in its role');
});

// existing behaviour: only the exact remainder is the missing-role report.
test('review pair: a relay reporting a missing role parameter with more words keeps the ordinary cause', () => {
  const report = 'Named Codex seat failed: reviewer: spawn_agent has no role parameter for the requested seat';
  const events = `${started('th-1')}\n${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: report } })}\n`;
  const result = validateRelay({ seat: 'reviewer', exitCode: 0, review: `${report}\n`, events });
  assert.equal(result.valid, false);
  assert.equal(result.cause, 'the review lacks the completion line "review delivered in full" as its last line');
});

// new behaviour: the launcher prompt carries the reply value the relay parser matches.
test('review pair: the launcher prompt names the exact missing-role reply the runner recognises', () => {
  const prompt = buildPrompt({
    seat: 'reviewer',
    issue: 1190,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    outDir: '/w/out',
    peerDir: '/w/out/supplemental',
    plan: '/w/plan.md',
    pending: 'full suite and security-reviewer',
  });
  assert.ok(prompt.includes('`Named Codex seat failed: reviewer: spawn_agent has no role parameter`'));
});

test('review pair: a JSON verdict holding a nested object is relay-valid', () => {
  const review = `${JSON.stringify({ findings: [{ ...{ file: 'a.txt', line: 2, verdict: 'CONFIRMED', lens: 'correctness', summary: 'a defect', failure_scenario: 'it breaks' }, where: { file: 'a.txt', line: 2 } }], dismissed: [], failure_trace: 'trace' })}\n${DONE}\n`;
  const nested = validateRelay({ seat: 'reviewer', exitCode: 0, review, events: receipt('reviewer') });
  assert.equal(nested.valid, true, String(nested.cause));
});

test('review pair: a relay missing the completion line, with a blank failure_trace, a failed-seat line, no receipt, only malformed events lines or a nonzero exit is invalid and names its cause', () => {
  const good = { seat: 'reviewer', exitCode: 0, review: `${verdict('trace')}\n${DONE}\n`,
    events: `${started('th-1')}\n${receipt('reviewer')}\n` };
  /** @type {[string, object, RegExp][]} */
  const cases = [
    ['no completion line', { review: `${verdict('trace')}\n` }, /completion line/],
    ['completion line not last', { review: `${DONE}\n${verdict('trace')}\n` }, /completion line/],
    ['blank failure_trace', { review: `${verdict('   ')}\n${DONE}\n` }, /failure_trace/],
    ['absent failure_trace', { review: `${JSON.stringify({ findings: [], dismissed: [] })}\n${DONE}\n` }, /failure_trace/],
    ['unparseable JSON', { review: `{"findings": [\n${DONE}\n` }, /JSON/],
    ['empty review', { review: '' }, /completion line/],
    ['failed-seat line', { events: `${started('th-1')}\n${receipt('reviewer')}\n${failure('reviewer')}\n` },
      /Named Codex seat failed/],
    ['no receipt', { events: `${started('th-1')}\n` }, /receipt/],
    ['receipt of another seat', { events: `${started('th-1')}\n${receipt('reviewer-supplemental')}\n` }, /receipt/],
    ['nonzero exit', { exitCode: 3 }, /exit.*3/],
  ];
  for (const [name, change, cause] of cases) {
    const result = validateRelay({ ...good, ...change });
    assert.equal(result.valid, false, name);
    assert.match(result.cause, cause, name);
  }
  const malformed = validateRelay({ ...good, events: 'not json\n{"broken"\n' });
  assert.equal(malformed.valid, false);
  assert.match(malformed.cause, /receipt/);
  assert.equal(malformed.malformed, 2);
  assert.equal(malformed.threadId, null);
});

const NATIVE_SEATS = {
  primary: {
    launcherSuffix: '000000000001',
    childSuffix: '000000000002',
    turnId: '019ba000-0000-7000-8000-000000000003',
    launcherTurnId: '019ba000-0000-7000-8000-000000000007',
    taskName: 'reviewer',
  },
  supplemental: {
    launcherSuffix: '000000000004',
    childSuffix: '000000000005',
    turnId: '019ba000-0000-7000-8000-000000000006',
    launcherTurnId: '019ba000-0000-7000-8000-000000000008',
    taskName: 'reviewer_supplemental',
  },
  // The `--shadow-light` run's reviewer-supplemental, under `<branch>-light-shadow/<attempt>/light/`.
  light: {
    launcherSuffix: '000000000009',
    childSuffix: '000000000010',
    turnId: '019ba000-0000-7000-8000-000000000011',
    launcherTurnId: '019ba000-0000-7000-8000-000000000012',
    taskName: 'reviewer_supplemental',
  },
};
const NATIVE_PRIVATE_MESSAGE = 'private text inside a synthetic native session';
const ALTERED_ASSIGNMENT = 'synthetic replacement for the original review assignment';
const PRIVATE_TERMINAL_DIAGNOSTIC = 'synthetic private terminal diagnostic';
const PRIVATE_LAUNCHER_DIAGNOSTIC = 'synthetic private launcher diagnostic';
const INDEX_SUBSTITUTE_SUFFIX = '000000000111';

// A repository with a committed `origin/main` base and one branch commit, the two reviewer seat files, ignored
// worklog, and fake `codex` and `gh` commands on a prepended PATH that record what they were asked.
function makeFixture(name, seatFiles = {}) {
  const root = join(scratch, name);
  const bin = join(root, 'bin');
  const marks = join(root, 'marks');
  const repo = join(root, 'repo');
  for (const dir of [bin, marks, join(repo, '.codex', 'agents')]) mkdirSync(dir, { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', env: cleanEnv() }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(repo, '.codex', 'agents', 'reviewer.toml'), seatFiles.reviewer
    ?? 'name = "reviewer"\nmodel = "gpt-6.2-sol"\nmodel_reasoning_effort = "high"\n'
      + 'sandbox_mode = "read-only"\ndeveloper_instructions = "Synthetic reviewer charter."\n');
  writeFileSync(join(repo, '.codex', 'agents', 'reviewer-supplemental.toml'), seatFiles.supplemental
    ?? 'name = "reviewer-supplemental"\nmodel = "gpt-6.1-terra"\nmodel_reasoning_effort = "medium"\n'
      + 'sandbox_mode = "read-only"\ndeveloper_instructions = "Synthetic supplemental reviewer charter."\n');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  git('checkout', '-q', '-b', 'job-77');
  writeFileSync(join(repo, 'a.txt'), 'two\n');
  git('commit', '-q', '-am', 'change');
  const head = git('rev-parse', 'HEAD');
  mkdirSync(join(repo, '.claude', 'worklog'), { recursive: true });
  const plan = join(repo, '.claude', 'worklog', 'plan.md');
  writeFileSync(plan, 'the approved plan\n');
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
require('node:fs').appendFileSync(${JSON.stringify(join(marks, 'gh.txt'))}, JSON.stringify(process.argv.slice(2)) + '\\n');
process.stdout.write('# Card title\\n\\nCARD-BODY\\n');
`);
  writeFileSync(join(bin, 'codex'), FAKE_CODEX);
  chmodSync(join(bin, 'gh'), 0o755);
  chmodSync(join(bin, 'codex'), 0o755);
  const out = join(repo, '.claude', 'worklog', 'job-77-cross-review', 'a1');
  return { repo, bin, marks, base, head, plan, out, codexHome: join(root, 'codex-home') };
}

// The job terminal identity a read-only seat launch must not inherit, written out here, not imported from the code under test.
const JOB_IDENTITY_NAMES = ['HC_SESSION', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE', 'PRE_APPROVED_RUN_SESSION',
  'PRE_APPROVED_RUN_CARD', 'PRE_APPROVED_RUN_REPO', 'FABRAIK_COORDINATED_JOB', 'FABRAIK_COORDINATED_COORDINATOR',
  'FABRAIK_WORKFLOW_ROOT', 'CODEX_THREAD_ID'];
// Those names set in a run's environment, so a launch that leaks one is observed, except the two whose presence alone
// marks a session as a Herdr terminal's or a coordinated job's.
const SEEDED_JOB_IDENTITY = Object.fromEntries(JOB_IDENTITY_NAMES
  .filter((name) => name !== 'HC_TERMINAL_ID' && name !== 'FABRAIK_WORKFLOW_ROOT').map((name) => [name, `seeded-${name}`]));

// Seat identity comes from the `-o` result path (`.../<primary|supplemental|light>/review.md`). Each seat records its start,
// then waits (bounded) for its peer's start marker and fails if the peer never starts, so a runner that awaits one
// seat before starting the other cannot pass. FAKE_BAD names the seat folder whose review lacks the completion
// line; FAKE_PRIMARY_LAST makes the primary exit only after the supplemental has.
const FAKE_CODEX = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const args = process.argv.slice(2);
const result = args[args.indexOf('-o') + 1];
const seat = path.basename(path.dirname(result));
const peer = seat === 'primary' ? 'supplemental' : 'primary';
const marks = process.env.FAKE_MARKS;
const mark = (name) => path.join(marks, name);
const log = (line) => fs.appendFileSync(mark('log.txt'), line + '\\n');
const sleep = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const waitFor = (name) => {
  const end = Date.now() + 8000;
  while (!fs.existsSync(mark(name))) {
    if (Date.now() > end) return false;
    sleep();
  }
  return true;
};
const prompt = fs.readFileSync(0, 'utf8');
const seats = ${JSON.stringify(NATIVE_SEATS)};
const { launcherSuffix, childSuffix, turnId, launcherTurnId, taskName } = seats[seat];
const now = process.env.FAKE_NATIVE_TIME ? new Date(process.env.FAKE_NATIVE_TIME) : new Date();
const epochHex = now.getTime().toString(16).padStart(12, '0');
const threadId = (suffix) => epochHex.slice(0, 8) + '-' + epochHex.slice(8) + '-7000-8000-' + suffix;
const launcherThreadId = threadId(launcherSuffix);
const childThreadId = threadId(childSuffix);
fs.writeFileSync(mark(seat + '.call.json'), JSON.stringify({ args, cwd: process.cwd(), prompt, launcherThreadId, childThreadId,
  identity: ${JSON.stringify(JOB_IDENTITY_NAMES)}.filter((name) => process.env[name] !== undefined),
  seatRole: process.env.FABRAIK_SEAT_ROLE ?? null }));
log('start ' + seat);
fs.writeFileSync(mark(seat + '.started'), '');
process.stderr.write('stderr-noise-' + seat + '\\n');
const finish = (code) => {
  log('exit ' + seat);
  fs.writeFileSync(mark(seat + '.exited'), '');
  process.exit(code);
};
if (!process.env.FAKE_SOLO && !waitFor(peer + '.started')) finish(9);
if (seat === 'primary' && process.env.FAKE_PRIMARY_LAST && !waitFor('supplemental.exited')) finish(9);
const name = seat === 'primary' ? 'reviewer' : 'reviewer-supplemental';
const agentPath = '/root/' + taskName;
if (process.env.FAKE_ROLELESS === seat) {
  const rolelessReport = 'Named Codex seat failed: ' + name + ': spawn_agent has no role parameter';
  fs.writeFileSync(result, rolelessReport + '\\n');
  process.stdout.write(JSON.stringify({ type: 'thread.started', thread_id: launcherThreadId }) + '\\n');
  process.stdout.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: rolelessReport } }) + '\\n');
  finish(0);
}
const body = JSON.stringify({ findings: [], dismissed: [], failure_trace: 'traced ' + seat });
const final = process.env.FAKE_BAD === seat ? body : body + '\\n\\nreview delivered in full';
fs.writeFileSync(result, final + '\\n');
const event = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
if (process.env.FAKE_NOISE) process.stdout.write('WARN not json\\n');
event({ type: 'thread.started', thread_id: launcherThreadId });
event({ type: 'item.completed', item: { type: 'agent_message', text: 'Named Codex seat completed: ' + name + ' (' + agentPath + ')' } });
if (process.env.FAKE_PRIVATE_FAILURE === seat) {
  event({ type: 'item.completed', item: { type: 'agent_message',
    text: 'Named Codex seat failed: ' + name + ': ' + ${JSON.stringify(PRIVATE_LAUNCHER_DIAGNOSTIC)} } });
}

const defect = seat === 'supplemental' ? process.env.FAKE_NATIVE_DEFECT : undefined;
const dispatchMarker = '\\nBEGIN REVIEW DISPATCH\\n';
const dispatchStart = prompt.lastIndexOf(dispatchMarker);
const dispatch = dispatchStart === -1 ? ${JSON.stringify(NATIVE_PRIVATE_MESSAGE)} : prompt.slice(dispatchStart + dispatchMarker.length);
const assignment = dispatchStart === -1 && defect === 'wrong-dispatch' ? prompt : dispatch;
// The shortest token the dispatch recorder twin treats as encrypted: 92 characters after the prefix.
const encryptedMessage = 'gAAAAAB' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_'.repeat(4).slice(0, 91) + '=';
const spawnMessage = defect === 'wrong-dispatch'
  ? 'gAAAAAabcdefghij' + assignment.replaceAll(process.env.FAKE_REVIEW_HEAD, process.env.FAKE_REVIEW_BASE)
  : defect === 'encrypted-dispatch' ? encryptedMessage : assignment;
if (defect === 'wrong-dispatch' && spawnMessage === assignment) throw new Error('fixture did not change the frozen head');
const seatToml = fs.readFileSync(path.join('.codex', 'agents', name + '.toml'), 'utf8');
const model = seatToml.match(/^model = "([^"]+)"/m)[1];
const effort = seatToml.match(/^model_reasoning_effort = "([^"]+)"/m)[1];
const startSettings = process.env.FAKE_NATIVE_START_SETTINGS;
const codexHome = process.env.FAKE_CODEX_HOME ?? process.env.CODEX_HOME;
const timestamp = now.toISOString();
const pad = (part) => String(part).padStart(2, '0');
const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('-');
const sessionDir = path.join(codexHome, 'sessions', ...date.split('-'));
fs.mkdirSync(sessionDir, { recursive: true });
const record = (type, payload) => JSON.stringify({ timestamp, type, payload });
const rolloutPath = (id) => path.join(sessionDir, 'rollout-' + date + 'T' + time + '-' + id + '.jsonl');
const writeSession = (id, rows) => fs.writeFileSync(rolloutPath(id), rows.join('\\n') + '\\n');
const spawnCall = 'call_' + seat;
const extraSpawn = (task, output) => [
  record('response_item', { type: 'function_call', name: 'spawn_agent', call_id: 'call_extra',
    arguments: JSON.stringify({ task_name: task, agent_type: name, fork_turns: 'none' }) }),
  record('response_item', { type: 'function_call_output', call_id: 'call_extra', output }),
];
const extraRows = defect === 'second-spawn'
  ? extraSpawn('extra_review', JSON.stringify({ task_name: '/root/extra_review' }))
  : defect === 'rejected-label' ? extraSpawn('invalid label', 'task_name must not contain spaces') : [];
const waitCall = 'call_wait_' + seat;
const steeringCall = 'call_steering_' + seat;
const steeringRows = ['send_input', 'send_message', 'followup_task'].includes(defect) ? [
  record('response_item', { type: 'function_call', call_id: steeringCall, name: defect,
    namespace: defect === 'send_message' ? 'collaboration' : undefined,
    arguments: JSON.stringify({ target: defect === 'send_input' ? childThreadId : agentPath,
      message: ${JSON.stringify(ALTERED_ASSIGNMENT)} }) }),
  record('response_item', { type: 'function_call_output', call_id: steeringCall,
    output: defect === 'send_input' ? JSON.stringify({ submission_id: turnId }) : '' }),
] : [];
writeSession(launcherThreadId, [
  record('session_meta', { id: launcherThreadId, timestamp, cwd: process.cwd(), source: 'exec' }),
  record('turn_context', { turn_id: launcherTurnId, model, effort }),
  ...extraRows,
  record('response_item', { type: 'function_call', name: 'spawn_agent', call_id: spawnCall,
    arguments: JSON.stringify({
      task_name: taskName, agent_type: name, model, reasoning_effort: effort,
      fork_turns: defect === 'inherited-context' ? 'all' : 'none', message: spawnMessage,
    }) }),
  record('event_msg', { type: 'item_completed', thread_id: launcherThreadId, turn_id: launcherTurnId,
    item: { type: 'SubAgentActivity', id: spawnCall, kind: 'started', agent_thread_id: childThreadId,
      agent_path: agentPath,
      model: startSettings === 'omitted' ? undefined : startSettings === 'wrong-model' ? 'gpt-6.1-terra' : model,
      reasoning_effort: startSettings === 'omitted' ? undefined : startSettings === 'wrong-effort' ? 'low' : effort } }),
  record('response_item', { type: 'function_call_output', call_id: spawnCall,
    output: JSON.stringify({ task_name: agentPath }) }),
  ...steeringRows,
  record('response_item', { type: 'function_call', call_id: waitCall, name: 'wait_agent',
    arguments: JSON.stringify({ targets: [childThreadId], timeout_ms: 10000 }) }),
  record('response_item', { type: 'function_call_output', call_id: waitCall,
    output: JSON.stringify({ status: { [childThreadId]: { completed: final } }, timed_out: false }) }),
]);
const indexDefect = process.env.FAKE_INDEX_DEFECT;
const substitute = ['stale', 'ambiguous', 'pathname'].includes(indexDefect)
  ? threadId(${JSON.stringify(INDEX_SUBSTITUTE_SUFFIX)}) : null;
const writeChild = (id) => {
  const compacted = ['compacted', 'compacted-wrong-effort', 'compacted-after-completion'].includes(defect);
  const repeatedContext = record('turn_context', {
    turn_id: turnId, model, effort: defect === 'compacted-wrong-effort' ? 'low' : effort,
  });
  const contextAfterCompletion = defect === 'compacted-after-completion';
  const parentThreadId = defect === 'wrong-launcher'
    ? JSON.parse(fs.readFileSync(mark('primary.call.json'), 'utf8')).launcherThreadId : launcherThreadId;
  writeSession(id, [
    record('session_meta', { id, timestamp, cwd: process.cwd(), source: { subagent: { thread_spawn: {
      parent_thread_id: parentThreadId,
      depth: 1, agent_path: agentPath, agent_nickname: 'Fixture',
      agent_role: defect === 'wrong-role' ? 'explorer' : name,
    } } } }),
    defect === 'corrupt' ? '{"timestamp":' : record('turn_context', { turn_id: turnId, model,
      effort: defect === 'wrong-settings' ? 'low' : effort }),
    record('response_item', { type: 'message', role: 'assistant', phase: 'commentary',
      content: [{ type: 'output_text', text: ${JSON.stringify(NATIVE_PRIVATE_MESSAGE)} }] }),
    ...(defect === 'model-reroute' ? [record('event_msg', { type: 'model_reroute', turn_id: turnId })] : []),
    ...(compacted ? [record('compacted', { message: '', replacement_history: [] })] : []),
    ...(compacted && !contextAfterCompletion ? [repeatedContext] : []),
    record('event_msg', { type: 'task_complete', root_turn_id: launcherTurnId, turn_id: turnId,
      last_agent_message: defect === 'message-drift' ? final.replace('traced ', 'also traced ') : final,
      error: defect === 'terminal-error' ? { message: ${JSON.stringify(PRIVATE_TERMINAL_DIAGNOSTIC)} } : undefined,
      started_at: Math.floor(now.getTime() / 1000), completed_at: Math.floor(now.getTime() / 1000),
      duration_ms: 0, time_to_first_token_ms: 0 }),
    ...(contextAfterCompletion ? [repeatedContext] : []),
  ]);
  if (defect === 'truncated-utf8') {
    const file = rolloutPath(id);
    const bytes = fs.readFileSync(file);
    const commentary = ${JSON.stringify(NATIVE_PRIVATE_MESSAGE)};
    const start = bytes.indexOf(commentary);
    if (start === -1) throw new Error('fixture did not write the child commentary');
    const end = start + Buffer.byteLength(commentary);
    // Keep the JSON delimiters intact so a decoder that substitutes invalid bytes can still parse it.
    fs.writeFileSync(file, Buffer.concat([bytes.subarray(0, end), Buffer.from([0xe2, 0x82]), bytes.subarray(end)]));
  }
};
if (defect !== 'missing') writeChild(childThreadId);
if (substitute) writeChild(substitute);

if (indexDefect !== 'missing') {
  const index = new DatabaseSync(path.join(codexHome, 'state_5.sqlite'), { timeout: 5000 });
  try {
    if (indexDefect === 'incompatible') {
      index.exec('CREATE TABLE threads (id TEXT PRIMARY KEY)');
    } else {
      index.exec('BEGIN IMMEDIATE;'
        + 'CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT);'
        + 'CREATE TABLE IF NOT EXISTS thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY);');
      const addThread = index.prepare('INSERT INTO threads (id, rollout_path, agent_path) VALUES (?, ?, ?)');
      const addEdge = index.prepare('INSERT INTO thread_spawn_edges (parent_thread_id, child_thread_id) VALUES (?, ?)');
      addThread.run(launcherThreadId, rolloutPath(launcherThreadId), null);
      if (defect !== 'missing') {
        addThread.run(childThreadId, rolloutPath(indexDefect === 'pathname' ? substitute : childThreadId), agentPath);
        if (indexDefect !== 'stale') addEdge.run(launcherThreadId, childThreadId);
      }
      if (substitute && indexDefect !== 'pathname') {
        addThread.run(substitute, rolloutPath(substitute), agentPath);
        addEdge.run(launcherThreadId, substitute);
      }
      index.exec('COMMIT');
    }
  } finally {
    index.close();
  }
}
finish(0);
`;

/** @template T @param {T | null | undefined} value @returns {T} the value once the test has asserted it present */
function present(value) {
  assert.ok(value !== null && value !== undefined);
  return value;
}

// The suite may itself run inside a coordinated job, whose identity only a case's own `extra` may give a run.
function cleanEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env };
  for (const name of JOB_IDENTITY_NAMES) delete env[name];
  Object.assign(env, extra);
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  return env;
}

// A fixture run's environment: its fake commands first on PATH, its marks folder and its private Codex home.
const fixtureEnv = (fixture, extra = {}) => cleanEnv({ PATH: `${fixture.bin}${delimiter}${process.env.PATH}`, FAKE_MARKS: fixture.marks,
  CODEX_HOME: fixture.codexHome, CODEX_SQLITE_HOME: fixture.codexHome, FAKE_CODEX_HOME: fixture.codexHome, ...fixture.env, ...extra });

function runCommand(fixture, args, extra = {}, preload) {
  return spawnSync(process.execPath, [...(preload ? ['--require', preload] : []), SCRIPT, ...args], {
    cwd: fixture.repo,
    encoding: 'utf8',
    env: fixtureEnv(fixture, extra),
  });
}

// makeFixture's `job-77` checkout is no registered job worktree, so each Codex seat's direct-exec preflight refuses and
// the seat logs its fallback before its named launch reports.
function assertNamedFallback(stdout, seats) {
  const lines = stdout.split('\n');
  const fallbacks = lines.filter((line) => /^[\w-]+: fallback to named Codex reviewer \(/.test(line));
  assert.equal(fallbacks.length, seats.length, stdout);
  for (const seat of seats) {
    const fallback = lines.findIndex((line) => new RegExp(`^${seat}: fallback to named Codex reviewer \\(.+\\)$`).test(line));
    const named = lines.findIndex((line, index) => index > fallback && line.startsWith(`${seat}: `));
    assert.ok(fallback !== -1 && named !== -1, `${seat} must log its fallback before its named result\n${stdout}`);
  }
}

const pairArgs = (fixture, ...more) => ['--issue', '1190', '--attempt', 'a1', '--plan', fixture.plan,
  '--pending', 'the full suite and security-reviewer', '--settled', 'none', '--evidence', 'none', ...more];
const marked = (fixture, name) => existsSync(join(fixture.marks, name));

// A fixture with a GitHub origin whose committed settings turn job history on; its branch is no job branch, so the card
// is the run's `--issue`. The state root is a folder of the fixture and the caller's session variables are dropped, so nothing is written under the
// real home and no line carries a runtime or a session.
function historyFixture(name) {
  const fixture = makeFixture(name);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  git('remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git');
  mkdirSync(join(fixture.repo, '.agents'));
  writeFileSync(join(fixture.repo, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"jobHistory":true}\n');
  git('add', '.agents/factory-settings.json');
  git('commit', '-q', '-m', 'history on');
  const state = join(scratch, name, 'state');
  mkdirSync(state);
  const file = join(state, 'fabraik', 'job-history', 'github.com', 'example-owner', 'example-repo', '1190.jsonl');
  return { ...fixture, state, file, env: { XDG_STATE_HOME: state, CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: undefined } };
}
const calls = (fixture, seat) => JSON.parse(readFileSync(join(fixture.marks, `${seat}.call.json`), 'utf8'));
const savedOutcome = (fixture, seat) => JSON.parse(readFileSync(join(fixture.out, seat, 'outcome.json'), 'utf8'));

const summerLaunch = { launchTime: '2026-07-01T10:00:00.500Z', localSecond: '2026-07-01T11-00-00' };
const concurrentPrivateSession = { id: '019f1d1f-06f4-7000-8000-000000000101',
  timestamp: summerLaunch.launchTime, second: summerLaunch.localSecond };

const spawnEdgesTable = 'CREATE TABLE thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY, status TEXT NOT NULL)';
const fernetToken = 'gAAAAAB' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_'.repeat(4).slice(0, 120) + '=';
// Codex 0.174.0 `-s read-only` records this profile with no active profile.
const readOnlyProfile = { type: 'managed', file_system: { type: 'restricted',
  entries: [{ path: { type: 'special', value: { kind: 'root' } }, access: 'read' }] }, network: 'restricted' };

/** @param {'herdr-direct' | 'direct-exec'} transport */
function standaloneNativeFixture(t, name, transport) {
  const root = join(longRealpath(scratch), name);
  const codexHome = join(root, 'codex-home');
  const cwd = join(root, 'checkout');
  const pinnedHome = join(root, 'pinned-index');
  const { launchTime: timestamp, localSecond } = summerLaunch;
  const threadId = '019f1d1f-06f4-7000-8000-000000000121';
  const turnId = '019f1d1f-06f4-7000-8000-000000000122';
  const sessionDir = join(codexHome, 'sessions', ...localSecond.slice(0, 10).split('-'));
  const rolloutPath = join(sessionDir, `rollout-${localSecond}-${threadId}.jsonl`);
  const indexPath = join(pinnedHome, 'state_5.sqlite');
  for (const dir of [sessionDir, cwd, pinnedHome]) mkdirSync(dir, { recursive: true });

  const openIndex = (path, indexedRollout) => {
    const db = new DatabaseSync(path);
    t.after(() => db.close());
    db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT, agent_role TEXT)');
    db.exec(spawnEdgesTable);
    db.prepare('INSERT INTO threads (id, rollout_path) VALUES (?, ?)').run(threadId, indexedRollout);
    return db;
  };
  const index = openIndex(indexPath, rolloutPath);

  const seat = 'reviewer';
  const requested = { model: 'gpt-6.2-sol', effort: 'low' };
  const charter = 'Synthetic installed reviewer charter.';
  const promptText = `Review ${NATIVE_PRIVATE_MESSAGE}.\n`;
  const finalMessage = `${verdict('verified synthetic direct evidence')}\n\n${DONE}`;
  const activeProfileId = 'fabraik_witness';
  const permissionProfile = {
    type: 'managed',
    file_system: { type: 'restricted', entries: [
      { path: { type: 'special', value: { kind: 'minimal' } }, access: 'read' },
      { path: { type: 'path', path: cwd }, access: 'read' },
    ] },
    network: 'restricted',
  };
  const completed = '2026-07-01T10:00:00.700Z';
  const record = (type, payload, time = timestamp) => ({ timestamp: time, type, payload });
  const message = (role, type, ...texts) => record('response_item', {
    type: 'message', role, content: texts.map((text) => ({ type, text })),
  });
  const childId = '019f1d1f-06f4-7000-8000-000000000123';
  const childPath = join(sessionDir, `rollout-${localSecond}-${childId}.jsonl`);
  const childAgentPath = '/root/explore_scope';
  /** @param {{role?: string, metaRole?: string, agentType?: string, encryptedArgs?: boolean, parent?: string, corrupt?: boolean, edges?: boolean, edge?: boolean, spawn?: boolean}} [child] */
  const placeChild = (child) => {
    index.exec(`DROP TABLE IF EXISTS thread_spawn_edges; ${spawnEdgesTable}`);
    index.prepare('DELETE FROM threads WHERE id = ?').run(childId);
    if (!child) return [];
    const { role = 'explorer', metaRole = 'explorer', agentType = 'explorer', encryptedArgs = false, parent = threadId,
      corrupt = false, edges = true, edge = true, spawn = true } = child;
    index.prepare('INSERT INTO threads (id, rollout_path, agent_path, agent_role) VALUES (?, ?, ?, ?)')
      .run(childId, childPath, childAgentPath, role);
    // `edge: false` keeps the edges table and the child's thread row but indexes no edge for the successful spawn.
    if (edge) {
      index.prepare('INSERT INTO thread_spawn_edges (parent_thread_id, child_thread_id, status) VALUES (?, ?, ?)')
        .run(threadId, childId, 'closed');
    }
    if (!edges) index.exec('DROP TABLE thread_spawn_edges');
    const childRows = [
      JSON.stringify(record('session_meta', { id: childId, timestamp, cwd, source: { subagent: { thread_spawn: {
        parent_thread_id: parent, depth: 1, agent_path: childAgentPath, agent_nickname: 'Fixture', agent_role: metaRole,
      } } } })),
      ...(corrupt ? ['{"timestamp":'] : []),
      JSON.stringify(message('assistant', 'output_text', 'Synthetic explorer findings.')),
    ];
    writeFileSync(childPath, childRows.join('\n') + '\n');
    // `spawn: false` leaves the parent rollout with no `spawn_agent` row for the indexed child.
    if (!spawn) return [];
    return [
      record('response_item', { type: 'function_call', name: 'spawn_agent', namespace: 'collaboration',
        call_id: 'call_explore', arguments: JSON.stringify({ task_name: 'explore_scope', agent_type: agentType,
          fork_turns: 'none', message: fernetToken }),
        ...(encryptedArgs ? { encrypted_function_args: fernetToken } : {}) }),
      record('response_item', { type: 'function_call_output', call_id: 'call_explore',
        output: JSON.stringify({ task_name: childAgentPath }) }),
      record('event_msg', { type: 'agent_message', message: 'Synthetic explorer findings.' }),
    ];
  };
  // Herdr's pinned profile feeds both records. Codex 0.174.0 `-s read-only` writes the sandbox policy only in
  // `turn_context` and adds its runtime fields to `thread_settings_applied`.
  const settingsRecords = (context) => {
    if (transport === 'herdr-direct') {
      const settings = { cwd, model: 'gpt-6.2-sol', approval_policy: 'never', permission_profile: permissionProfile,
        active_permission_profile: { id: 'fabraik_witness' }, ...context };
      return { turnContext: settings, threadSettings: settings };
    }
    return {
      turnContext: { cwd, model: 'gpt-6.2-sol', approval_policy: 'never', sandbox_policy: { type: 'read-only' },
        permission_profile: readOnlyProfile, ...context },
      threadSettings: { model: 'gpt-6.2-sol', model_provider_id: 'openai', service_tier: null,
        approval_policy: 'never', approvals_reviewer: 'user', requested_approvals_reviewer: 'user',
        permission_profile: readOnlyProfile, cwd, runtime_workspace_roots: [cwd], collaboration_mode: null,
        disabled_plugin_ids: [] },
    };
  };
  /** @param {{developer?: string, developerItems?: string[], settingsEvent?: boolean, user?: string, context?: object, final?: string, error?: unknown, path?: string, child?: object}} [options] */
  const writeRollout = ({ developer = charter, developerItems = [developer], settingsEvent = transport === 'direct-exec',
    user = promptText, context = {}, final = finalMessage,
    error, path = rolloutPath, child } = {}) => {
    const { turnContext, threadSettings } = settingsRecords(context);
    const rows = [
      record('session_meta', { id: threadId, timestamp, cwd, source: 'exec' }),
      record('event_msg', { type: 'task_started', turn_id: turnId }),
      record('turn_context', { turn_id: turnId, effort: 'low', multi_agent_version: 'v2', ...turnContext }),
      ...(settingsEvent ? [record('event_msg', { type: 'thread_settings_applied', thread_id: threadId,
        thread_settings: { ...threadSettings, reasoning_effort: 'low' } })] : []),
      message('developer', 'input_text', 'Synthetic runtime instructions.'),
      message('developer', 'input_text', ...developerItems),
      message('user', 'input_text', user),
      ...placeChild(child),
      message('assistant', 'output_text', final),
      record('event_msg', { type: 'task_complete', turn_id: turnId, last_agent_message: final, error }, completed),
    ];
    writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  };
  const input = { transport, threadId, codexHome, indexPath, cwd, seat, requested, prompt: Buffer.from(promptText),
    charter, review: Buffer.from(finalMessage),
    launchedAt: '2026-07-01T10:00:00.400Z', exitedAt: '2026-07-01T10:00:00.800Z',
    ...(transport === 'herdr-direct' ? { permissionProfile, activeProfileId } : { permissionProfile: readOnlyProfile }) };
  return { root, input, index, openIndex, rolloutPath, sessionDir, turnId, promptText, finalMessage, writeRollout,
    verifyDirectNativeReview: Reflect.get(nativeReview, 'verifyDirectNativeReview') };
}

// new behaviour: a standalone review is bound to its exact fresh native thread and frozen inputs.
test('review pair: verifies a direct Herdr reviewer', (t) => {
  const { root, input, index, openIndex, rolloutPath, sessionDir, turnId, promptText, finalMessage, writeRollout,
    verifyDirectNativeReview } = standaloneNativeFixture(t, 'direct-native', 'herdr-direct');
  const { threadId, permissionProfile } = input;
  const wrongPath = join(sessionDir, `rollout-${summerLaunch.localSecond}-${turnId}.jsonl`);
  const ambientHome = join(root, 'ambient-index');
  mkdirSync(ambientHome);
  const originalSqliteHome = process.env.CODEX_SQLITE_HOME;
  process.env.CODEX_SQLITE_HOME = ambientHome;
  t.after(() => {
    if (originalSqliteHome === undefined) delete process.env.CODEX_SQLITE_HOME;
    else process.env.CODEX_SQLITE_HOME = originalSqliteHome;
  });
  const ambient = openIndex(join(ambientHome, 'state_5.sqlite'), wrongPath);
  writeRollout();
  writeRollout({ path: wrongPath });

  const accepted = verifyDirectNativeReview(input);
  assert.equal(accepted.cause, null);
  const { threadId: provedThread, role, model, effort, reviewSha256 } = accepted.proof;
  assert.deepEqual({ provedThread, role, model, effort, reviewSha256 }, {
    provedThread: threadId, role: 'reviewer', model: 'gpt-6.2-sol', effort: 'low',
    reviewSha256: '5edde490b3c6d20c79927e71e4a0566ff5196a0b6be8faf39457a20d94a0e638',
  });

  const refuse = (witness) => {
    const result = verifyDirectNativeReview(input);
    assert.equal(result.proof, null, witness);
    assert.ok(typeof result.cause === 'string' && result.cause.trim(), witness);
    for (const privateValue of [NATIVE_PRIVATE_MESSAGE, PRIVATE_TERMINAL_DIAGNOSTIC, root]) {
      assert.ok(!result.cause.includes(privateValue), `${witness}: cause exposed fixture data`);
    }
  };
  const conflicts = {
    charter: { developer: NATIVE_PRIVATE_MESSAGE },
    prompt: { user: promptText.trimEnd() },
    model: { context: { model: 'gpt-6.1-terra' } },
    effort: { context: { effort: 'medium' } },
    approval: { context: { approval_policy: 'on-request' } },
    'active profile': { context: { active_permission_profile: { id: 'foreign_profile' } } },
    permissions: { context: { permission_profile: { ...permissionProfile, network: 'enabled' } } },
    'terminal error': { error: { message: PRIVATE_TERMINAL_DIAGNOSTIC } },
    'final message': { final: `${finalMessage}\n` },
  };
  for (const [witness, change] of Object.entries(conflicts)) {
    writeRollout(change);
    refuse(witness);
  }

  writeRollout();
  index.prepare('UPDATE threads SET rollout_path = ? WHERE id = ?').run(wrongPath, threadId);
  refuse('indexed path belongs to a different thread');
  index.prepare('DELETE FROM threads WHERE id = ?').run(threadId);
  ambient.prepare('UPDATE threads SET rollout_path = ? WHERE id = ?').run(rolloutPath, threadId);
  refuse('matching thread found only in a foreign ambient index');
});

// new behaviour: the native record can add a generated read and sibling developer items while preserving the pinned protections.
test('review pair: verifies observed standalone native message and permission shapes', (t) => {
  const { root, input, writeRollout, verifyDirectNativeReview } = standaloneNativeFixture(t, 'direct-native-real-shape',
    'herdr-direct');
  const { codexHome, charter, permissionProfile } = input;
  const entry = (path, access) => ({ path: { type: 'path', path }, access });
  const withEntries = (...entries) => ({ ...permissionProfile, file_system: { type: 'restricted',
    entries: [...permissionProfile.file_system.entries, ...entries] } });
  const generated = entry(join(codexHome, 'tmp', 'arg0-linux', 'codex-arg0aB3dE5'), 'read');
  const foreign = entry(join(root, 'foreign-home', 'tmp', 'arg0-linux', 'codex-arg0aB3dE5'), 'read');
  const duplicate = entry(join(codexHome, 'tmp', 'arg0-linux', 'codex-arg0fG6hI7'), 'read');
  const protectedPath = join(root, 'peer-evidence');
  const deny = entry(protectedPath, 'deny');
  const pinnedDeny = withEntries(deny);
  const runtimeInputs = (roleText) => ['Synthetic permission instructions.', roleText, 'Synthetic workspace instructions.'];
  const developerItems = runtimeInputs(charter);
  const cases = [
    { witness: 'generated read alone', native: withEntries(generated) },
    { witness: 'exact deny alone', expected: pinnedDeny },
    { witness: 'exact charter among sibling developer inputs', developerItems },
    { witness: 'generated read, exact deny and multi-item developer message together',
      expected: pinnedDeny, native: withEntries(deny, generated), developerItems },
    { witness: 'missing deny', expected: pinnedDeny, native: permissionProfile, refuse: true },
    { witness: 'deny relabeled read', expected: pinnedDeny, native: withEntries(entry(protectedPath, 'read')), refuse: true },
    { witness: 'foreign-home generated read', native: withEntries(foreign), refuse: true },
    { witness: 'second generated read', native: withEntries(generated, duplicate), refuse: true },
    { witness: 'changed charter among sibling developer inputs', developerItems: runtimeInputs(`${charter}\n`), refuse: true },
  ];
  const failures = [];
  for (const { witness, expected = permissionProfile, native = expected, developerItems, refuse } of cases) {
    writeRollout({ developerItems, settingsEvent: true, context: { permission_profile: native } });
    const { proof, cause } = verifyDirectNativeReview({ ...input, permissionProfile: expected });
    if (refuse ? proof !== null || !cause?.trim() : proof?.role !== 'reviewer' || cause !== null) {
      failures.push(`${witness}: ${cause ?? (refuse ? 'unexpected native proof' : 'missing reviewer proof')}`);
    }
  }
  assert.equal(failures.length, 0, failures.join(' | '));
});

// Each case changes one record of a valid explorer child; collects every unexpected outcome before asserting.
function directChildOutcomes(verifyDirectNativeReview, input, writeRollout, cases) {
  const failures = [];
  for (const { witness, refuse, ...change } of cases) {
    writeRollout(change);
    const { proof, cause } = verifyDirectNativeReview(input);
    if (refuse ? proof !== null || typeof cause !== 'string' || !cause.trim()
      : proof?.role !== 'reviewer' || cause !== null) {
      failures.push(`${witness}: ${cause ?? (refuse ? 'unexpected native proof' : 'missing reviewer proof')}`);
    }
  }
  return failures;
}

// new behaviour: a direct review admits only explorer children, read from both the parent call and the native index.
test('review pair: a direct Herdr review refuses a non-explorer child', (t) => {
  const { input, writeRollout, verifyDirectNativeReview } = standaloneNativeFixture(t, 'direct-child', 'herdr-direct');
  const failures = directChildOutcomes(verifyDirectNativeReview, input, writeRollout, [
    { witness: 'explorer child', child: {} },
    { witness: 'non-explorer index edge', child: { role: 'worker' }, refuse: true },
    { witness: 'non-explorer index child with no parent spawn row', child: { role: 'worker', spawn: false }, refuse: true },
    { witness: 'non-explorer spawn agent_type', child: { agentType: 'worker' }, refuse: true },
    { witness: 'child rollout names a non-explorer role', child: { metaRole: 'worker' }, refuse: true },
    { witness: 'encrypted spawn arguments', child: { encryptedArgs: true }, refuse: true },
    { witness: 'child names a foreign parent', child: { parent: '019f1d1f-06f4-7000-8000-000000000199' }, refuse: true },
    { witness: 'missing edges table', child: { edges: false }, refuse: true },
    { witness: 'successful explorer spawn with no indexed edge', child: { edge: false }, refuse: true },
    { witness: 'corrupt child rollout line', child: { corrupt: true }, refuse: true },
  ]);
  assert.equal(failures.length, 0, failures.join(' | '));
});

// new behaviour: a standalone review proves only through a named transport; a missing or other value is refused.
test('review pair: a direct review refuses a missing or unknown transport', (t) => {
  for (const transport of /** @type {const} */ (['herdr-direct', 'direct-exec'])) {
    const { input, writeRollout, verifyDirectNativeReview } = standaloneNativeFixture(t, `direct-transport-${transport}`,
      transport);
    writeRollout({ child: {} });
    const accepted = verifyDirectNativeReview(input);
    assert.equal(accepted.cause, null, transport);
    assert.equal(accepted.proof?.role, 'reviewer', transport);
    const refused = { 'missing transport': undefined, 'unknown transport': 'herdr' };
    for (const [refusal, value] of Object.entries(refused)) {
      const witness = `${transport} ${refusal}`;
      const { proof, cause } = verifyDirectNativeReview({ ...input, transport: value });
      assert.equal(proof, null, witness);
      assert.ok(typeof cause === 'string' && cause.trim(), witness);
    }
  }
});

// new behaviour: a direct-exec review is verified against the observed Codex `-s read-only` record shapes.
test('review pair: verifies a direct-exec reviewer with an explorer child', (t) => {
  const { input, promptText, writeRollout, verifyDirectNativeReview } = standaloneNativeFixture(t, 'direct-exec',
    'direct-exec');
  const { charter, cwd } = input;
  const failures = directChildOutcomes(verifyDirectNativeReview, input, writeRollout, [
    { witness: 'observed direct-exec shapes', child: {} },
    { witness: 'workspace-write turn context', child: {}, refuse: true, context: { sandbox_policy: {
      type: 'workspace-write', writable_roots: [cwd], network_access: false } } },
    { witness: 'active profile', child: {}, refuse: true,
      context: { active_permission_profile: { id: 'fabraik_witness' } } },
    { witness: '1-byte charter drift', child: {}, refuse: true, developer: `${charter.slice(0, -1)}!` },
    { witness: '1-byte prompt drift', child: {}, refuse: true, user: promptText.replace('Review', 'review') },
    { witness: 'successful explorer spawn with no indexed edge', child: { edge: false }, refuse: true },
  ]);
  assert.equal(failures.length, 0, failures.join(' | '));
});

function observeNativeReview({ name, launchTime, localSecond, privateSessions = [concurrentPrivateSession],
  seat = 'primary', defect = '', indexDefect = '', startSettings = '', defaultHomeAlias = false, observeBusyTimeout = false }) {
  const fixture = makeFixture(name);
  const physicalHome = defaultHomeAlias ? longRealpath(dirname(fixture.codexHome)) : '';
  const defaultHome = defaultHomeAlias ? join(scratch, name + '-alias') : '';
  if (defaultHomeAlias) symlinkSync(physicalHome, defaultHome, process.platform === 'win32' ? 'junction' : 'dir');
  const codexHome = defaultHomeAlias ? join(physicalHome, '.codex') : fixture.codexHome;
  const aliasedCodexHome = defaultHomeAlias ? join(defaultHome, '.codex') : codexHome;
  const homeEnv = defaultHomeAlias
    ? { CODEX_HOME: undefined, CODEX_SQLITE_HOME: codexHome, HOME: defaultHome, USERPROFILE: defaultHome } : {};
  const sessionDir = join(codexHome, 'sessions', ...localSecond.slice(0, 10).split('-'));
  mkdirSync(sessionDir, { recursive: true });
  for (const { id, timestamp, second } of privateSessions) {
    writeFileSync(join(sessionDir, `rollout-${second}-${id}.jsonl`), JSON.stringify({
      timestamp, type: 'session_meta', payload: { id, timestamp, source: 'exec' },
    }) + '\n');
  }

  const observed = join(fixture.marks, 'native-opens.txt');
  const preload = join(fixture.marks, 'observe-native-opens.cjs');
  const busyTimeoutPrefix = 'busy_timeout=';
  writeFileSync(observed, '');
  writeFileSync(preload, `
const fs = require('node:fs');
const { basename, relative, sep } = require('node:path');
${defaultHomeAlias ? `
const assert = require('node:assert/strict');
assert.equal(Object.hasOwn(process.env, 'CODEX_HOME'), false);
assert.equal(require('node:os').homedir(), ${JSON.stringify(defaultHome)});
` : ''}
const open = fs.openSync;
fs.openSync = (file, ...args) => {
  if (typeof file === 'string' && basename(file).startsWith('rollout-')) {
    const alias = ${JSON.stringify(aliasedCodexHome)};
    const home = file.startsWith(alias + sep) ? alias : ${JSON.stringify(codexHome)};
    fs.appendFileSync(${JSON.stringify(observed)}, relative(home, file) + '\\n');
  }
  return open(file, ...args);
};
${observeBusyTimeout ? `
const sqlite = require('node:sqlite');
sqlite.DatabaseSync = class extends sqlite.DatabaseSync {
  constructor(...args) {
    super(...args);
    const { timeout } = this.prepare('PRAGMA busy_timeout').get();
    fs.appendFileSync(${JSON.stringify(observed)}, ${JSON.stringify(busyTimeoutPrefix)} + timeout + '\\n');
  }
};
` : ''}
require('node:module').syncBuiltinESMExports();
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [${JSON.stringify(launchTime)}])); }
};
`);
  const result = runCommand(fixture, pairArgs(fixture, '--seats', seat),
    { FAKE_SOLO: '1', FAKE_NATIVE_TIME: launchTime, FAKE_INDEX_DEFECT: indexDefect,
      FAKE_NATIVE_DEFECT: defect, FAKE_REVIEW_HEAD: fixture.head, FAKE_REVIEW_BASE: fixture.base,
      FAKE_NATIVE_START_SETTINGS: startSettings, FAKE_CODEX_HOME: codexHome, TZ: 'Europe/London', ...homeEnv }, preload);
  const { launcherThreadId, childThreadId } = calls(fixture, seat);
  const rolloutPath = (id) => join(sessionDir, `rollout-${localSecond}-${id}.jsonl`);
  const launcherPath = rolloutPath(launcherThreadId);
  const childPath = rolloutPath(childThreadId);
  for (const file of [launcherPath, childPath]) {
    assert.ok(existsSync(file), `${name}: fixture did not write ${file}`);
  }
  if (['stale', 'ambiguous', 'pathname'].includes(indexDefect)) {
    const substitute = rolloutPath(childThreadId.slice(0, -12) + INDEX_SUBSTITUTE_SUFFIX);
    assert.ok(existsSync(substitute), `${name}: fixture did not write ${substitute}`);
  }
  const outcome = savedOutcome(fixture, seat);
  assert.equal(outcome.exitCode, 0, `${name}: synthetic launcher failed`);
  const observations = readFileSync(observed, 'utf8').split('\n').filter(Boolean);
  const opened = [...new Set(observations.filter((entry) => !entry.startsWith(busyTimeoutPrefix)))].sort();
  const busyTimeouts = observations.filter((entry) => entry.startsWith(busyTimeoutPrefix))
    .map((entry) => Number(entry.slice(busyTimeoutPrefix.length)));
  return {
    actual: { status: result.status, valid: outcome.valid, verification: outcome.nativeVerification,
      childThreadId: outcome.nativeProof?.childThreadId, opened },
    allowed: { launcher: relative(codexHome, launcherPath), child: relative(codexHome, childPath) },
    childThreadId, cause: outcome.cause, stdout: result.stdout, stderr: result.stderr, busyTimeouts,
  };
}

test('review pair: a receipt quoted inside another message or cut before its child path is no receipt, and a review that quotes the failed-seat marker stays valid', () => {
  const message = (text) => JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } });
  const review = `${verdict('trace')}\n${DONE}\n`;
  const good = { seat: 'reviewer', exitCode: 0, review };
  const cases = [
    ['receipt quoted in prose', message('The seat will say: Named Codex seat completed: reviewer (/home/x/child.jsonl) when done.')],
    ['receipt cut before its path', message('Named Codex seat completed: reviewer (')],
    ['receipt with an empty path', message('Named Codex seat completed: reviewer ()')],
    ['receipt with a blank path', message('Named Codex seat completed: reviewer (   )')],
  ];
  for (const [name, event] of cases) {
    const result = validateRelay({ ...good, events: `${started('th-1')}\n${event}\n` });
    assert.equal(result.valid, false, name);
    assert.match(result.cause, /receipt/, name);
  }
  // The relayed final review is data: a failed-seat marker quoted inside it is not a failed-seat progress event.
  const quoting = `${JSON.stringify({ findings: [{ ...{ file: 'a.txt', line: 2, verdict: 'CONFIRMED', lens: 'correctness', summary: 'a defect', failure_scenario: 'it breaks' }, summary: 'the launcher prints Named Codex seat failed: reviewer: capped' }],
    dismissed: [], failure_trace: 'Named Codex seat failed: reviewer: capped is quoted text here.' })}\n${DONE}\n`;
  const result = validateRelay({ seat: 'reviewer', exitCode: 0, review: quoting,
    events: `${started('th-1')}\n${receipt('reviewer')}\n${message(quoting)}\n` });
  assert.equal(result.valid, true, String(result.cause));
});

test('review pair: a verdict missing its findings or dismissed array, or wrapped in an array, is invalid and names its cause', () => {
  const good = { seat: 'reviewer', exitCode: 0, events: `${started('th-1')}\n${receipt('reviewer')}\n` };
  /** @type {[string, object, RegExp][]} */
  const cases = [
    ['no findings', { dismissed: [], failure_trace: 'trace' }, /findings/],
    ['no dismissed', { findings: [], failure_trace: 'trace' }, /dismissed/],
    ['findings not an array', { findings: {}, dismissed: [], failure_trace: 'trace' }, /findings/],
    ['dismissed not an array', { findings: [], dismissed: 'none', failure_trace: 'trace' }, /dismissed/],
  ];
  for (const [name, body, cause] of cases) {
    const result = validateRelay({ ...good, review: `${JSON.stringify(body)}\n${DONE}\n` });
    assert.equal(result.valid, false, name);
    assert.match(result.cause, cause, name);
  }
  const wrapped = validateRelay({ ...good, review: `[${verdict('trace')}]\n${DONE}\n` });
  assert.equal(wrapped.valid, false, 'wrapped in an array');
  assert.match(wrapped.cause, /object/, 'wrapped in an array');
});

test('ANTI-REGRESSION: review pair rejects a dismissal without a candidate and reason', () => {
  const complete = { candidate: 'A missing file could be read', reason: 'The caller checks that the file exists' };
  const review = (dismissed) => `${JSON.stringify({ findings: [], dismissed, failure_trace: 'trace' })}\n${DONE}\n`;
  for (const dismissed of [[], [complete]]) {
    const parsed = parseReviewVerdict(review(dismissed));
    assert.equal(parsed.valid, true, String(parsed.cause));
  }

  /** @type {[string, object][]} */
  const cases = [
    ['empty dismissal', {}],
    ['missing candidate', { reason: complete.reason }],
    ['missing reason', { candidate: complete.candidate }],
    ['empty candidate', { ...complete, candidate: '' }],
    ['blank candidate', { ...complete, candidate: '   ' }],
    ['blank reason', { ...complete, reason: '   ' }],
    ['non-string candidate', { ...complete, candidate: 42 }],
    ['non-string reason', { ...complete, reason: true }],
  ];
  for (const [name, dismissal] of cases) {
    const parsed = parseReviewVerdict(review([dismissal]));
    assert.equal(parsed.valid, false, name);
    assert.match(String(parsed.cause), /dismissed.*entry/i, name);
  }
});

const completeFinding = { file: 'a.txt', line: 2, verdict: 'CONFIRMED', lens: 'correctness', summary: 'a defect', failure_scenario: 'it breaks' };

// new behaviour: card #440: an advisory array rides apart from findings, defaults to [] and a malformed one names advisory.
test('review pair: a verdict\'s advisory array is carried apart from its findings when well-formed and refused with a named cause when malformed', async (t) => {
  const review = (extra) => `${JSON.stringify({ findings: [completeFinding], dismissed: [], failure_trace: 'trace', ...extra })}\n${DONE}\n`;
  await t.test('a well-formed or absent advisory is carried apart from findings', () => {
    const advisory = [{ summary: 'an unlikely edge case', reason: 'no realistic trigger' }];
    const carried = parseReviewVerdict(review({ advisory }));
    assert.equal(carried.valid, true, String(carried.cause));
    const verdictOf = (parsed) => /** @type {Record<string, unknown>} */ (parsed.verdict);
    assert.deepEqual(verdictOf(carried).findings, [completeFinding]);
    assert.deepEqual(verdictOf(carried).advisory, advisory);
    const absent = parseReviewVerdict(review({}));
    assert.equal(absent.valid, true, String(absent.cause));
    assert.deepEqual(verdictOf(absent).advisory, []);
  });
  await t.test('a malformed advisory is invalid and names advisory', () => {
    const entry = { summary: 'an unlikely edge case', reason: 'no realistic trigger' };
    const { summary: _s, ...noSummary } = entry;
    const { reason: _r, ...noReason } = entry;
    /** @type {[string, unknown][]} */
    const cases = [
      ['an object', {}],
      ['a string', 'none'],
      ['null', null],
      ['a null entry', [null]],
      ['an array entry', [[]]],
      ['an empty entry', [{}]],
      ['an entry without summary', [noSummary]],
      ['an entry without reason', [noReason]],
      ['a blank summary', [{ ...entry, summary: '  ' }]],
      ['a blank reason', [{ ...entry, reason: '  ' }]],
      ['a non-string summary', [{ ...entry, summary: 42 }]],
    ];
    for (const [name, advisory] of cases) {
      const parsed = parseReviewVerdict(review({ advisory }));
      assert.equal(parsed.valid, false, name);
      assert.match(String(parsed.cause), /advisory/, name);
    }
  });
});

test('review pair: a primary verdict whose finding lacks a charter field is invalid and names that field', () => {
  const complete = completeFinding;
  const { failure_scenario: _omitted, ...noScenario } = complete;
  /** @type {[string, object, RegExp][]} */
  const cases = [
    ['an empty finding', {}, /file/],
    ['a finding without failure_scenario', noScenario, /failure_scenario/],
    ['a finding with line 0', { ...complete, line: 0 }, /line/],
    ['a finding with a verdict outside the charter set', { ...complete, verdict: 'MAYBE' }, /verdict/],
    ['a finding with a lens outside the charter set', { ...complete, lens: 'style' }, /lens/],
    ['a finding with a blank summary', { ...complete, summary: '  ' }, /summary/],
  ];
  for (const [name, finding, cause] of cases) {
    const review = `${JSON.stringify({ findings: [finding], dismissed: [], failure_trace: 'trace' })}\n${DONE}\n`;
    const parsed = parseReviewVerdict(review);
    assert.equal(parsed.valid, false, `parse: ${name}`);
    assert.match(String(parsed.cause), cause, `parse: ${name}`);
    const claude = validateClaudeResult({ exitCode: 0, raw: JSON.stringify({ session_id: 'cl-1', is_error: false, result: review }) });
    assert.equal(claude.valid, false, `claude: ${name}`);
    assert.match(String(claude.cause), cause, `claude: ${name}`);
    const agy = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({
      event: 'result', result: { conversation_id: 'conv-1', status: 'SUCCESS', response: review },
    }) + '\n' });
    assert.equal(agy.valid, false, `antigravity: ${name}`);
    assert.match(String(agy.cause), cause, `antigravity: ${name}`);
  }
});

// A run that exits 2 with `pattern` in its stderr, having launched no seat of `fixture` and read no card.
function refusedBeforeLaunch(fixture, result, pattern) {
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, pattern);
  assert.ok(!marked(fixture, 'log.txt'), 'a seat was launched');
  assert.ok(!marked(fixture, 'gh.txt'), 'the card was read');
}

test('review pair command: refuses unknown arguments, a dirty tree and an existing attempt folder before any launch', () => {
  const fixture = historyFixture('refusals');
  const refused = (result, pattern) => refusedBeforeLaunch(fixture, result, pattern);
  refused(runCommand(fixture, [...pairArgs(fixture), '--bogus', 'x']), /usage: node scripts\/review-pair\.mjs/);
  refused(runCommand(fixture, ['--issue', '1190']), /usage: node scripts\/review-pair\.mjs/);
  refused(runCommand(fixture, pairArgs(fixture, '--seats', 'neither')), /usage: node scripts\/review-pair\.mjs/);
  assert.ok(!existsSync(fixture.out), 'a refused run froze nothing');

  writeFileSync(join(fixture.repo, 'stray.txt'), 'uncommitted\n');
  refused(runCommand(fixture, pairArgs(fixture)), /dirty|uncommitted|clean/i);
  assert.ok(!existsSync(fixture.out), 'a dirty tree froze nothing');
  rmSync(join(fixture.repo, 'stray.txt'));

  mkdirSync(fixture.out, { recursive: true });
  writeFileSync(join(fixture.out, 'earlier.txt'), 'a previous attempt\n');
  refused(runCommand(fixture, pairArgs(fixture)), /a1|exists/);
  assert.equal(readFileSync(join(fixture.out, 'earlier.txt'), 'utf8'), 'a previous attempt\n');

  const broken = makeFixture('broken-seat', { supplemental: 'name = "reviewer-supplemental"\nmodel = "gpt-6.1-terra"\n' });
  const result = runCommand(broken, pairArgs(broken));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /reviewer-supplemental\.toml/);
  assert.ok(!existsSync(join(broken.marks, 'log.txt')));
  assert.deepEqual(readdirSync(fixture.state), [], 'a refused run recorded no history');
});

// new behaviour: card #352 S4: the Light shadow runs the pinned reviewer-supplemental of the reviewers' family beside the
// Full pair, into its own folder, and a seat file naming another model is refused before anything launches.
test('review-pair: --shadow-light launches the pinned opposite-family reviewer-supplemental into its own folder and refuses another model', () => {
  const lightAttempt = (fixture) => join(fixture.repo, '.claude', 'worklog', 'job-77-light-shadow', 'a1');

  const codex = makeFixture('shadow-light-codex');
  const codexRun = runCommand(codex, pairArgs(codex, '--writer', 'claude', '--seats', 'both', '--shadow-light'));
  assert.ok(marked(codex, 'light.call.json'), `no light seat was launched\n${codexRun.stdout}${codexRun.stderr}`);
  const { args } = calls(codex, 'light');
  assert.equal(args[args.indexOf('-m') + 1], 'gpt-6.1-terra');
  assert.ok(existsSync(join(lightAttempt(codex), 'light', 'review.md')), 'the light review did not land in its own folder');
  assert.deepEqual(JSON.parse(readFileSync(join(lightAttempt(codex), 'light', 'light.json'), 'utf8')),
    { runtime: 'codex', model: 'gpt-6.1-terra' });
  for (const peer of ['primary', 'supplemental']) {
    assert.ok(!existsSync(join(lightAttempt(codex), peer)), `the light attempt holds a ${peer} folder`);
  }

  // Each Claude launch's argv is recorded, since the Full supplemental and the light seat share one agent name.
  const claude = makeFixture('shadow-light-claude');
  writeFileSync(join(claude.bin, 'claude-seat.cjs'), FAKE_CLAUDE);
  writeFileSync(join(claude.bin, 'claude'), `#!/usr/bin/env node
require('node:fs').appendFileSync(require('node:path').join(process.env.FAKE_MARKS, 'claude-argv.jsonl'), JSON.stringify(process.argv.slice(2)) + '\\n');
require('./claude-seat.cjs');
`);
  chmodSync(join(claude.bin, 'claude'), 0o755);
  mkdirSync(join(claude.repo, '.claude', 'agents'));
  writeFileSync(join(claude.repo, '.claude', 'agents', 'reviewer-supplemental.md'),
    '---\nname: reviewer-supplemental\nmodel: sonnet\neffort: medium\n---\nSynthetic supplemental reviewer charter.\n');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'add', '.claude/agents'],
    { cwd: claude.repo, env: cleanEnv() });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'claude seat'],
    { cwd: claude.repo, env: cleanEnv() });
  const claudeRun = runCommand(claude, pairArgs(claude, '--writer', 'codex', '--seats', 'both', '--shadow-light'));
  const argvs = marked(claude, 'claude-argv.jsonl')
    ? readFileSync(join(claude.marks, 'claude-argv.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  assert.equal(argvs.length, 3, `the Full pair and the light seat each launch once\n${claudeRun.stdout}${claudeRun.stderr}`);
  assert.ok(argvs.some((argv) => argv[argv.indexOf('--agent') + 1] === 'reviewer-supplemental' && argv[argv.indexOf('--model') + 1] === 'sonnet'),
    JSON.stringify(argvs));

  const luna = makeFixture('shadow-light-luna', { supplemental: 'name = "reviewer-supplemental"\nmodel = "gpt-6-luna"\n'
    + 'model_reasoning_effort = "medium"\nsandbox_mode = "read-only"\ndeveloper_instructions = "Synthetic supplemental reviewer charter."\n' });
  const refused = runCommand(luna, pairArgs(luna, '--writer', 'claude', '--seats', 'both', '--shadow-light'));
  refusedBeforeLaunch(luna, refused, /gpt-6-luna/);
  assert.match(refused.stderr, /gpt-6\.1-terra/);
  assert.ok(!existsSync(dirname(lightAttempt(luna))), 'a refused run left a light-shadow folder');
});

// new behaviour: card #352 repair: the light seat's result is information only, so a light seat that never exits is
// stopped at its deadline instead of holding the Full outcomes.
test('review-pair: a light seat past its deadline is stopped and the Full outcomes are still written', { timeout: 30_000 }, async (t) => {
  const fixture = makeFixture('shadow-light-deadline');
  const lightPid = join(fixture.marks, 'light.pid');
  const lightChildPid = join(fixture.marks, 'light-child.pid');
  const grandchild = `require('node:fs').writeFileSync(${JSON.stringify(lightChildPid)}, String(process.pid)); setInterval(() => {}, 1 << 30);`;
  // The Claude seat setup of the test above, whose body this change leaves as it is; here the light run, the one launch
  // naming a model, records its process ID, starts one grandchild that records its own and sleeps, and exits after
  // 5 seconds once the grandchild has recorded it.
  writeFileSync(join(fixture.bin, 'claude-seat.cjs'), FAKE_CLAUDE);
  writeFileSync(join(fixture.bin, 'claude'), `#!/usr/bin/env node
if (process.argv.includes('--model')) {
  const fs = require('node:fs');
  fs.writeFileSync(${JSON.stringify(lightPid)}, String(process.pid));
  require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' });
  const wait = setInterval(() => {
    if (!fs.existsSync(${JSON.stringify(lightChildPid)})) return;
    clearInterval(wait);
    setTimeout(() => process.exit(0), 5000);
  }, 10);
} else {
  require('./claude-seat.cjs');
}
`);
  chmodSync(join(fixture.bin, 'claude'), 0o755);
  mkdirSync(join(fixture.repo, '.claude', 'agents'));
  writeFileSync(join(fixture.repo, '.claude', 'agents', 'reviewer-supplemental.md'),
    '---\nname: reviewer-supplemental\nmodel: sonnet\neffort: medium\n---\nSynthetic supplemental reviewer charter.\n');
  for (const args of [['add', '.claude/agents'], ['commit', '-q', '-m', 'claude seat']]) {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
      { cwd: fixture.repo, env: cleanEnv() });
  }
  const evaluate = `
const { main } = await import(${JSON.stringify(new URL('./review-pair.mjs', import.meta.url).href)});
process.exitCode = await main(process.argv.slice(1), { cwd: process.cwd(), lightDeadlineMs: 1000 });
`;
  const runner = spawn(process.execPath, ['--input-type=module', '--eval', evaluate, '--',
    ...pairArgs(fixture, '--writer', 'codex', '--seats', 'both', '--shadow-light')], { cwd: fixture.repo, env: fixtureEnv(fixture) });
  // A run that never resolves fails by the test's timeout; this stops it and its sleeping light seat either way.
  t.after(() => {
    runner.kill('SIGKILL');
    for (const recorded of [lightPid, lightChildPid]) {
      if (!existsSync(recorded)) continue;
      try {
        process.kill(Number(readFileSync(recorded, 'utf8')), 'SIGKILL');
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ESRCH') throw error;
      }
    }
  });
  let output = '';
  runner.stdout.on('data', (chunk) => { output += chunk; });
  runner.stderr.on('data', (chunk) => { output += chunk; });
  const status = await new Promise((done) => runner.once('close', done));

  assert.equal(status, 0, output);
  for (const seat of ['primary', 'supplemental']) assert.equal(savedOutcome(fixture, seat).valid, true, `${seat}\n${output}`);
  const light = JSON.parse(readFileSync(join(fixture.repo, '.claude', 'worklog', 'job-77-light-shadow', 'a1', 'light', 'outcome.json'), 'utf8'));
  assert.equal(light.valid, false, output);
  assert.match(light.cause ?? '', /light seat exceeded its deadline/);
  assert.ok(existsSync(lightPid), `the light seat never launched\n${output}`);
  assert.throws(() => process.kill(Number(readFileSync(lightPid, 'utf8')), 0), { code: 'ESRCH' }, 'the light seat is still running');
  assert.ok(existsSync(lightChildPid), `the light seat's child never started\n${output}`);
  const childPid = Number(readFileSync(lightChildPid, 'utf8'));
  const gone = () => { try { process.kill(childPid, 0); return false; } catch (error) { return /** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH'; } };
  for (let waited = 0; !gone() && waited < 2000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' }, "the light seat's child is still running");
});

// new behaviour: card #352 repair: an interrupt of review-pair must stop the light seat's detached process group too.
test("review-pair: interrupting review-pair stops the light seat's process group", {
  timeout: 60_000, skip: process.platform === 'win32' && 'Windows has no process groups',
}, async (t) => {
  const fixture = makeFixture('shadow-light-interrupt');
  const lightPid = join(fixture.marks, 'light.pid');
  const lightChildPid = join(fixture.marks, 'light-child.pid');
  const grandchild = `require('node:fs').writeFileSync(${JSON.stringify(lightChildPid)}, String(process.pid)); setInterval(() => {}, 1 << 30);`;
  writeFileSync(join(fixture.bin, 'claude-seat.cjs'), FAKE_CLAUDE);
  writeFileSync(join(fixture.bin, 'claude'), `#!/usr/bin/env node
if (process.argv.includes('--model')) {
  require('node:fs').writeFileSync(${JSON.stringify(lightPid)}, String(process.pid));
  require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' });
  setInterval(() => {}, 1 << 30);
} else {
  require('./claude-seat.cjs');
}
`);
  chmodSync(join(fixture.bin, 'claude'), 0o755);
  mkdirSync(join(fixture.repo, '.claude', 'agents'));
  writeFileSync(join(fixture.repo, '.claude', 'agents', 'reviewer-supplemental.md'),
    '---\nname: reviewer-supplemental\nmodel: sonnet\neffort: medium\n---\nSynthetic supplemental reviewer charter.\n');
  for (const args of [['add', '.claude/agents'], ['commit', '-q', '-m', 'claude seat']]) {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
      { cwd: fixture.repo, env: cleanEnv() });
  }
  const harness = join(fixture.marks, 'harness.mjs');
  writeFileSync(harness, `import { main } from ${JSON.stringify(new URL('./review-pair.mjs', import.meta.url).href)};
process.exitCode = await main(process.argv.slice(2), { cwd: process.cwd(), lightDeadlineMs: 120000 });
`);
  const runner = spawn(process.execPath, [harness,
    ...pairArgs(fixture, '--writer', 'codex', '--seats', 'both', '--shadow-light')], { cwd: fixture.repo, env: fixtureEnv(fixture) });
  t.after(() => {
    runner.kill('SIGKILL');
    for (const recorded of [lightPid, lightChildPid]) {
      if (!existsSync(recorded)) continue;
      try {
        process.kill(Number(readFileSync(recorded, 'utf8')), 'SIGKILL');
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ESRCH') throw error;
      }
    }
  });
  let output = '';
  runner.stdout.on('data', (chunk) => { output += chunk; });
  runner.stderr.on('data', (chunk) => { output += chunk; });
  const exited = new Promise((done) => runner.once('close', done));
  for (let waited = 0; !existsSync(lightChildPid) && waited < 20_000; waited += 50) await delay(50);
  assert.ok(existsSync(lightChildPid), `the light seat's child never started\n${output}`);
  const childPid = Number(readFileSync(lightChildPid, 'utf8'));
  runner.kill('SIGINT');
  await exited;
  const gone = () => { try { process.kill(childPid, 0); return false; } catch (error) { return /** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH'; } };
  for (let waited = 0; !gone() && waited < 2000; waited += 50) await delay(50);
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' }, "the light seat's child is still running after an interrupt");
});

// new behaviour: card #250's paired-review stop: in a job worktree of a Home's enrolled clone, a reviewer launched there
// would load the project's configuration, so the command names the Home route and launches nothing. The worktree is
// a linked worktree of the Home's coordinated entry, its clone at projects/<name> recording a repositoryId, under the
// Home's worktrees/<name>/.
test('ANTI-REGRESSION: review pair command: a Home job worktree is refused with the Home route before any seat lookup or launch', () => {
  const fixture = makeFixture('home-job');
  const home = join(longRealpath(scratch), 'home-job', 'home');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: cleanEnv() }).trim();
  mkdirSync(join(home, '.agents'), { recursive: true });
  git(home, 'init', '-q', '-b', 'main');
  writeFileSync(join(home, '.agents', 'factory-settings.json'), '{"version":1,"runtimes":["claude"]}\n');
  git(home, 'add', '.agents/factory-settings.json');
  git(home, 'commit', '-q', '-m', 'home settings');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const clone = join(home, 'projects', 'proj');
  git(home, 'clone', '-q', fixture.repo, clone);
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'proj', path: clone,
    repository: 'example-owner/example-repo', repositoryId: 'R_proj', board: { tracker: 'github', owner: 'example-owner', project: 1 },
    coordinated: true }] }));
  const worktree = join(home, 'worktrees', 'proj', 'job-77');
  git(clone, 'worktree', 'add', '-q', '-b', 'job/77', worktree, 'origin/job-77');

  refusedBeforeLaunch(fixture, runCommand({ ...fixture, repo: worktree }, pairArgs(fixture)),
    /^review-pair: a Home job's reviewers run from the Home root as home-job\.md's Cross-family reviewers says; nothing was launched from the project checkout$/m);
});

test('review pair records review once at its first seat launch', () => {
  const fixture = historyFixture('records-review');
  const first = runCommand(fixture, pairArgs(fixture));
  assert.equal(first.status, 0, first.stdout + first.stderr);
  for (const seat of ['primary', 'supplemental']) assert.ok(marked(fixture, `${seat}.started`), `${seat} did not launch`);
  assert.ok(existsSync(fixture.file), `no history file at ${fixture.file}`);
  const read = () => parseJobHistory(readFileSync(fixture.file, 'utf8'));
  const { records, problems } = read();
  assert.deepEqual(problems, []);
  assert.equal(records.length, 1, JSON.stringify(records));
  const { at, ...fields } = /** @type {Record<string, any>} */ (records[0]); // any because a parsed record's fields are read by name
  assert.equal(at.source, 'observed');
  assert.match(at.value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(fields.event.value, 'review');
  assert.deepEqual(fields.phase, { value: 'review', source: 'observed' });
  assert.equal(fields.repository.value, 'example-owner/example-repo');
  assert.deepEqual(fields.issue, { value: 1190, source: 'declared' });
  assert.deepEqual(Object.keys(fields).filter((key) => ['pr', 'parent', 'runtime', 'session'].includes(key)), []);

  const second = runCommand(fixture, pairArgs(fixture).map((arg) => (arg === 'a1' ? 'a2' : arg)));
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.deepEqual(read().records, records, 'a later review attempt adds no second review record');
});

// existing behaviour: the job's review begins with its first seat launch, so a run whose every seat is owed records nothing.
test('review pair whose every seat is owed records no review', {
  skip: process.platform !== 'linux' && 'the pinned Herdr route is Linux-only',
}, () => {
  const fixture = historyFixture('review-all-owed');
  writeFileSync(join(fixture.repo, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"jobHistory":true,"herdr":true}\n');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-am', 'herdr on'],
    { cwd: fixture.repo, env: cleanEnv() });
  // Herdr's record shows a hand-started session, and every other question to it fails.
  writeFileSync(join(fixture.bin, 'hc'), `#!/usr/bin/env node
if (process.argv.slice(2).join(' ') !== 'get t1 --json') process.exit(1);
process.stdout.write(${JSON.stringify(launchRecord())});
`, { mode: 0o755 });
  const owed = runCommand(fixture, pairArgs(fixture), { HC_TERMINAL_ID: 't1', CODEX_THREAD_ID: '019f1d1f-06f4-7000-8000-000000000999' });
  assert.equal(owed.status, 1, owed.stdout + owed.stderr);
  assert.ok(!marked(fixture, 'log.txt'), 'a seat was launched');
  for (const dir of ['primary', 'supplemental']) {
    assert.equal(savedOutcome(fixture, dir).transport, 'herdr-direct', `${dir} was not left owed`);
  }
  assert.deepEqual(readdirSync(fixture.state), [], 'a run whose every seat is owed recorded a review');
});

test('review pair command: refuses a missing plan, an unreadable settled or context file and an issue that is not a positive card number before any launch', () => {
  const fixture = makeFixture('input-refusals');
  const missing = join(fixture.repo, '.claude', 'worklog', 'no-such-file.md');
  /** @type {[string, string[], string?][]} */
  const cases = [
    ['missing plan', ['--issue', '1190', '--attempt', 'a1', '--plan', missing, '--pending', 'p', '--settled', 'none', '--evidence', 'none']],
    ['unreadable settled', pairArgs(fixture).map((arg, index, all) => (all[index - 1] === '--settled' ? missing : arg)), missing],
    ['unreadable context', pairArgs(fixture, '--context', missing)],
    ['non-numeric issue', pairArgs(fixture).map((arg) => (arg === '1190' ? 'abc' : arg))],
    ['zero issue', pairArgs(fixture).map((arg) => (arg === '1190' ? '0' : arg))],
    ['issue beyond the safe integers', pairArgs(fixture).map((arg) => (arg === '1190' ? '9007199254740993' : arg))],
    ['issue key with a card', pairArgs(fixture, '--card', fixture.plan).map((arg) => (arg === '1190' ? 'ENG-123' : arg))],
  ];
  for (const [name, args, named] of cases) {
    const result = runCommand(fixture, args);
    assert.equal(result.status, 2, `${name}: ${result.stderr}`);
    if (named) assert.ok(result.stderr.includes(named), `${name}: the refusal does not name ${named}: ${result.stderr}`);
    assert.ok(!marked(fixture, 'log.txt'), `${name}: a seat was launched`);
    assert.ok(!marked(fixture, 'gh.txt'), `${name}: the card was read`);
    assert.ok(!existsSync(fixture.out), `${name}: froze something`);
  }
});

// new behaviour: a supplied native tracker snapshot is frozen once and shared without a GitHub lookup.
test('review pair command: freezes supplied native card without a GitHub lookup', () => {
  const fixture = makeFixture('native-card');
  const card = join(fixture.repo, '.claude', 'worklog', 'native-card.md');
  const snapshot = '# #1190: Native card\n\nBody with trailing spaces  \n\nLast line\n';
  writeFileSync(card, snapshot);
  const result = runCommand(fixture, pairArgs(fixture, '--card', card));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const frozen = join(fixture.out, 'card.md');
  assert.deepEqual(readFileSync(frozen), Buffer.from(snapshot));
  assert.ok(!marked(fixture, 'gh.txt'), 'GitHub was queried');
  for (const seat of ['primary', 'supplemental']) {
    assert.ok(marked(fixture, `${seat}.started`), `${seat} did not launch`);
    const prompt = readFileSync(join(fixture.out, seat, 'prompt.md'), 'utf8');
    assert.equal(calls(fixture, seat).prompt, prompt);
    assert.ok(prompt.includes(frozen), `${seat} prompt lacks the frozen card`);
  }

  for (const [name, contents] of [['missing', null], ['blank', '  \n\t']]) {
    const invalid = makeFixture(`native-card-${name}`);
    const path = join(invalid.repo, '.claude', 'worklog', 'card.md');
    if (contents !== null) writeFileSync(path, contents);
    const refused = runCommand(invalid, pairArgs(invalid, '--card', path));
    assert.equal(refused.status, 2, `${name}: ${refused.stderr}`);
    assert.ok(!marked(invalid, 'log.txt'), `${name}: a seat was launched`);
    assert.ok(!marked(invalid, 'gh.txt'), `${name}: GitHub was queried`);
  }

  const empty = makeFixture('native-card-empty-path');
  const emptyArgs = pairArgs(empty, '--card', '');
  const emptyResult = runCommand(empty, emptyArgs);
  assert.equal(emptyResult.status, 2, `empty path was accepted; GitHub queried: ${Boolean(marked(empty, 'gh.txt'))}`);
  assert.ok(!marked(empty, 'log.txt'), 'empty path launched a seat');
  assert.ok(!marked(empty, 'gh.txt'), 'empty path queried GitHub');
});

test('review pair command: freezes the merge base, reads the card once and writes none for an empty settled list', () => {
  const fixture = makeFixture('freeze');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  // origin/main moves past the fork point, so the merge base and the origin/main tip differ.
  git('checkout', '-q', 'main');
  writeFileSync(join(fixture.repo, 'b.txt'), 'later\n');
  git('add', 'b.txt');
  git('commit', '-q', '-m', 'main moves on');
  const tip = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', tip);
  git('checkout', '-q', 'job-77');
  assert.notEqual(tip, fixture.base);

  const result = runCommand(fixture, pairArgs(fixture));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const dir of ['primary', 'supplemental']) {
    const prompt = readFileSync(join(fixture.out, dir, 'prompt.md'), 'utf8');
    assert.ok(prompt.includes(fixture.base), `${dir} prompt lacks the merge base`);
    assert.ok(!prompt.includes(tip), `${dir} prompt carries the origin/main tip`);
  }
  assert.equal(readFileSync(join(fixture.out, 'settled.md'), 'utf8').trim(), 'none');
  assert.equal(readFileSync(join(fixture.marks, 'gh.txt'), 'utf8').trim().split('\n').length, 1, 'the card is read once');
});

test('review pair command: an Astra supplemental seat launches on the primary reviewer\'s model and effort', () => {
  const fixture = makeFixture('astra-supplemental', {
    supplemental: 'name = "reviewer-supplemental"\nmodel = "gpt-6.3-astra"\nmodel_reasoning_effort = "xhigh"\n' });
  const result = runCommand(fixture, pairArgs(fixture), SEEDED_JOB_IDENTITY);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(calls(fixture, 'supplemental').args,
    launchArgs({ model: 'gpt-6.2-sol', effort: 'high', resultPath: join(fixture.out, 'supplemental', 'review.md') }));
  assert.deepEqual([calls(fixture, 'primary'), calls(fixture, 'supplemental')].map(({ identity, seatRole }) => ({ identity, seatRole })),
    [{ identity: [], seatRole: 'reviewer' }, { identity: [], seatRole: 'reviewer-supplemental' }]);
});

test('review pair command: prints the count of malformed events lines a seat skipped', () => {
  const fixture = makeFixture('noisy-events');
  const result = runCommand(fixture, pairArgs(fixture), { FAKE_NOISE: '1' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^reviewer: skipped 1 malformed events lines$/m);
  assert.match(result.stdout, /^reviewer-supplemental: skipped 1 malformed events lines$/m);
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
});

test('review pair command: isolates the fake Codex home from the caller', () => {
  const fixture = makeFixture('fake-home-isolation');
  const callerHome = mkdtempSync(join(scratch, 'caller-codex-home-'));
  const previousHome = process.env.FAKE_CODEX_HOME;
  process.env.FAKE_CODEX_HOME = callerHome;
  let result;
  try {
    result = runCommand(fixture, pairArgs(fixture));
  } finally {
    if (previousHome === undefined) delete process.env.FAKE_CODEX_HOME;
    else process.env.FAKE_CODEX_HOME = previousHome;
  }

  assert.deepEqual(readdirSync(callerHome), [], 'fake Codex wrote to the caller home');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('review pair command: prints the pre-review report and refuses owed evidence before freezing or launching', () => {
  const fixture = makeFixture('pre-review-owed');
  const receipt = (line, outcome) => `- 2026-12-01T10:00:0${line}.000Z | check | \`["node","--test"]\` | ${outcome} | completed=2026-12-01T10:00:0${line}.500Z`
    + ` | elapsedMs=500 | rerunReason=\`null\` | temp=empty | tests=unread | scope=root | head=${fixture.head} tree=clean diff=none`;
  // The red run starts from the pass run's tree, so the mutation changed nothing.
  writeFileSync(join(fixture.repo, '.claude', 'worklog', 'job-77.md'),
    [receipt(1, 'exit 0'), receipt(2, 'exit 1'), receipt(3, 'exit 0')].join('\n') + '\n');
  const evidence = join(fixture.repo, '.claude', 'worklog', 'evidence.json');
  writeFileSync(evidence, JSON.stringify({ tests: [{ title: 'a test', label: 'new behaviour' }],
    mutations: [{ test: 'a test', pass: 1, red: 2, restored: 3 }] }));
  const result = runCommand(fixture, pairArgs(fixture).map((arg, index, all) => (all[index - 1] === '--evidence' ? evidence : arg)));
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stdout, /^mutations\[0\]\.red\.diff: /m);
  assert.ok(!existsSync(join(fixture.repo, '.claude', 'worklog', 'job-77-cross-review')), 'an attempt folder was reserved');
  assert.ok(!existsSync(fixture.out), 'the attempt folder was frozen');
  assert.ok(!marked(fixture, 'log.txt'), 'a seat was launched');
});

// new behaviour
test('review pair command: passes its pending checks to the pre-review check', () => {
  const fixture = makeFixture('pre-review-pending');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  // The branch's change to `a.txt` owes the one check the block names, and no receipt settles it.
  mkdirSync(join(fixture.repo, 'docs'));
  writeFileSync(join(fixture.repo, 'docs', 'TESTING-STRATEGY.md'), ['# Testing strategy', '', '```json title="Convergence paths"',
    JSON.stringify([{ argv: ['npm', 'run', 'lint'], owedWhen: { paths: ['a.txt'] } }]), '```', ''].join('\n'));
  git('add', '-A');
  git('commit', '-q', '-m', 'strategy');
  const result = runCommand(fixture, ['--issue', '1190', '--attempt', 'a1', '--plan', fixture.plan,
    '--pending', 'the full suite and `npm run lint`', '--settled', 'none', '--evidence', 'none']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const outputLines = result.stdout.split('\n');
  const pending = outputLines.findIndex((line) => /^`npm run lint`: pending \(.+\)$/.test(line));
  const ready = outputLines.indexOf('pre-review: ready');
  const firstSeat = outputLines.findIndex((line) => /^(reviewer|reviewer-supplemental): /.test(line));
  assert.ok(pending !== -1, `the pre-review report defers the pending check\n${result.stdout}`);
  assert.ok(ready !== -1 && firstSeat !== -1 && ready < firstSeat, `pre-review: ready must precede the first seat line\n${result.stdout}`);
});

// new behaviour
test('ANTI-REGRESSION review pair command: refuses to dispatch when HEAD moves after the pre-review check passed', () => {
  const fixture = makeFixture('pre-review-head-moved');
  const movedMark = join(fixture.marks, 'moved-head.txt');
  // A commit lands in the checkout the moment the passing pre-review child returns, before the runner freezes its head.
  const preload = join(fixture.marks, 'commit-after-pre-review.cjs');
  writeFileSync(preload, `
const childProcess = require('node:child_process');
const fs = require('node:fs');
const spawnSync = childProcess.spawnSync;
let moved = false;
childProcess.spawnSync = (file, args, options) => {
  const result = spawnSync(file, args, options);
  if (!moved && Array.isArray(args) && args.includes('--pre-review') && result.status === 0) {
    moved = true;
    const git = (...gitArgs) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...gitArgs],
      { cwd: options.cwd, env: process.env, encoding: 'utf8' });
    git('commit', '-q', '--allow-empty', '-m', 'landed while the review started');
    fs.writeFileSync(${JSON.stringify(movedMark)}, git('rev-parse', 'HEAD').stdout.trim());
  }
  return result;
};
require('node:module').syncBuiltinESMExports();
`);
  const result = runCommand(fixture, pairArgs(fixture), {}, preload);
  const said = result.stdout + result.stderr;
  assert.ok(existsSync(movedMark), `the preload never saw a passing pre-review run\n${said}`);
  const movedHead = readFileSync(movedMark, 'utf8');
  assert.match(movedHead, /^[0-9a-f]{40}$/);
  assert.notEqual(movedHead, fixture.head, 'a commit landed after the pre-review check');
  assert.match(result.stdout, new RegExp(`^pre-review: head ${fixture.head} base [0-9a-f]{40}$`, 'm'), said);

  assert.equal(result.status, 2, said);
  // The plan fixes the words; a short head may take any length of at least seven characters.
  assert.match(result.stderr, new RegExp(`HEAD moved from ${fixture.head.slice(0, 7)}[0-9a-f]*, the head pre-review judged, to ${movedHead.slice(0, 7)}[0-9a-f]*; rerun the review`), said);
  assert.ok(!existsSync(fixture.out), 'an attempt folder was created');
  assert.ok(!marked(fixture, 'log.txt'), 'a seat was launched');
});

// new behaviour
test('review pair command: forwards pending text that starts with a hyphen intact', () => {
  const fixture = makeFixture('pre-review-hyphen-pending');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  mkdirSync(join(fixture.repo, 'docs'));
  writeFileSync(join(fixture.repo, 'docs', 'TESTING-STRATEGY.md'), ['# Testing strategy', '', '```json title="Convergence paths"',
    JSON.stringify([{ argv: ['npm', 'run', 'lint'], owedWhen: { paths: ['a.txt'] } }]), '```', ''].join('\n'));
  git('add', '-A');
  git('commit', '-q', '-m', 'strategy');
  const result = runCommand(fixture, ['--issue', '1190', '--attempt', 'a1', '--plan', fixture.plan,
    '--pending=- `npm run lint`', '--settled', 'none', '--evidence', 'none']);
  assert.notEqual(result.status, 2, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /ambiguous/);
  assert.ok(result.stdout.split('\n').some((line) => /^`npm run lint`: pending \(.+\)$/.test(line)), `the pre-review report defers the check\n${result.stdout}${result.stderr}`);
});

test('review pair command: both seats start before either exits and a valid pair exits 0', () => {
  const fixture = makeFixture('valid-pair');
  const context = join(fixture.repo, '.claude', 'worklog', 'context.md');
  writeFileSync(context, 'Context line one.\nContext line two.\n');
  const settled = join(fixture.repo, '.claude', 'worklog', 'settled-in.md');
  writeFileSync(settled, 'Finding 1: fixed in abc.\n');
  const result = runCommand(fixture, ['--issue', '1190', '--attempt', 'a1', '--plan', fixture.plan, '--pending',
    'the full suite and security-reviewer', '--settled', settled, '--context', context, '--evidence', 'none']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const outputLines = result.stdout.split('\n');
  const ready = outputLines.indexOf('pre-review: ready');
  const firstSeat = outputLines.findIndex((line) => /^(reviewer|reviewer-supplemental): /.test(line));
  assert.ok(ready !== -1 && firstSeat !== -1 && ready < firstSeat, `pre-review: ready must precede the first seat line\n${result.stdout}`);

  // Ordering, not timing: both starts precede both exits.
  const order = readFileSync(join(fixture.marks, 'log.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(order.slice(0, 2).sort(), ['start primary', 'start supplemental']);
  assert.deepEqual(order.slice(2).sort(), ['exit primary', 'exit supplemental']);

  // Frozen once: one card, one settled copy, one base and head shared by both prompts.
  assert.equal(readFileSync(join(fixture.out, 'card.md'), 'utf8'), '# Card title\n\nCARD-BODY\n');
  assert.equal(readFileSync(join(fixture.out, 'settled.md'), 'utf8'), 'Finding 1: fixed in abc.\n');
  assert.deepEqual(JSON.parse(readFileSync(join(fixture.marks, 'gh.txt'), 'utf8').trim().split('\n')[0]).slice(0, 5),
    ['issue', 'view', '1190', '--json', 'title,body,comments']);
  const nativeProofs = [];
  for (const [dir, seat, peer] of [['primary', 'reviewer', 'supplemental'], ['supplemental', 'reviewer-supplemental', 'primary']]) {
    const prompt = readFileSync(join(fixture.out, dir, 'prompt.md'), 'utf8');
    assert.equal(calls(fixture, dir).prompt, prompt);
    for (const wanted of [fixture.base, fixture.head, join(fixture.out, 'card.md'), join(fixture.out, 'settled.md'),
      join(fixture.out, 'plan.md'), 'the full suite and security-reviewer', `Named Codex seat completed: ${seat} (`,
      'Context line one.\nContext line two.']) {
      assert.ok(prompt.includes(wanted), `${dir} prompt lacks ${wanted}`);
    }
    assert.ok(prompt.includes(join(fixture.out, peer)), 'the peer folder is named to forbid it');

    // The launch line, run from the repository with stderr kept in the seat folder.
    const call = calls(fixture, dir);
    const model = dir === 'primary' ? ['gpt-6.2-sol', 'high'] : ['gpt-6.1-terra', 'medium'];
    assert.deepEqual(call.args, launchArgs({ model: model[0], effort: model[1], resultPath: join(fixture.out, dir, 'review.md') }));
    assert.equal(call.cwd, fixture.repo);
    assert.equal(readFileSync(join(fixture.out, dir, 'stderr.log'), 'utf8'), `stderr-noise-${dir}\n`);
    assert.ok(readFileSync(join(fixture.out, dir, 'events.jsonl'), 'utf8').includes(call.launcherThreadId));
    const outcome = savedOutcome(fixture, dir);
    assert.equal(outcome.nativeVerification, 'verified', `${dir} must record completed native verification`);
    nativeProofs.push(outcome.nativeProof);
    for (const artifact of ['events.jsonl', 'stderr.log', 'review.md', 'outcome.json']) {
      const saved = readFileSync(join(fixture.out, dir, artifact), 'utf8');
      assert.ok(!saved.includes(NATIVE_PRIVATE_MESSAGE), `${dir}/${artifact} exposes private session text`);
      assert.ok(!saved.includes(fixture.codexHome), `${dir}/${artifact} exposes the session store path`);
    }
  }
  assert.ok(!(result.stdout + result.stderr).includes(NATIVE_PRIVATE_MESSAGE));
  assert.ok(!(result.stdout + result.stderr).includes(fixture.codexHome));

  // A single selected seat starts alone.
  const solo = makeFixture('solo-seat');
  const one = runCommand(solo, pairArgs(solo, '--seats', 'primary'), { FAKE_SOLO: '1' });
  assert.equal(one.status, 0, one.stdout + one.stderr);
  assert.ok(marked(solo, 'primary.started'));
  assert.ok(!marked(solo, 'supplemental.started'));
  assert.doesNotMatch(one.stdout, /reviewer-supplemental:/);
  assertNamedFallback(one.stdout, ['reviewer']);

  // The review digests cover the fixture relay bytes, including the newline written by exec -o.
  const savedSha256 = (seat, artifact) => createHash('sha256')
    .update(readFileSync(join(fixture.out, seat, artifact))).digest('hex');
  const primaryCall = calls(fixture, 'primary');
  const supplementalCall = calls(fixture, 'supplemental');
  assert.deepEqual(nativeProofs, [{
    version: 1,
    attempt: 'a1',
    physicalCwd: longRealpath(fixture.repo),
    launcherThreadId: primaryCall.launcherThreadId,
    childThreadId: primaryCall.childThreadId,
    agentPath: '/root/reviewer',
    role: 'reviewer',
    model: 'gpt-6.2-sol',
    effort: 'high',
    promptSha256: savedSha256('primary', 'prompt.md'),
    eventsSha256: savedSha256('primary', 'events.jsonl'),
    reviewSha256: '77670cf3e0272836845f729c6a3a7709966c3da69cd80fb6137acd9f30da3ec7',
  }, {
    version: 1,
    attempt: 'a1',
    physicalCwd: longRealpath(fixture.repo),
    launcherThreadId: supplementalCall.launcherThreadId,
    childThreadId: supplementalCall.childThreadId,
    agentPath: '/root/reviewer_supplemental',
    role: 'reviewer-supplemental',
    model: 'gpt-6.1-terra',
    effort: 'medium',
    promptSha256: savedSha256('supplemental', 'prompt.md'),
    eventsSha256: savedSha256('supplemental', 'events.jsonl'),
    reviewSha256: 'c513f0a0e92277c2772cb327c5de972b72de69668cf111bfd26a2b06e6883540',
  }], 'both valid seats require a versioned native proof in outcome.json');
  assert.match(result.stdout, new RegExp(`^reviewer: relay-valid thread_id=${primaryCall.launcherThreadId} .*\\bnative-verified\\b`, 'm'));
  assert.match(result.stdout, new RegExp(`^reviewer-supplemental: relay-valid thread_id=${supplementalCall.launcherThreadId} .*\\bnative-verified\\b`, 'm'));
  assert.match(result.stdout, /\blaunched=\d{4}-\d\d-\d\dT[\d:.]+Z exited=\d{4}-\d\d-\d\dT[\d:.]+Z\b/m);
  assert.doesNotMatch(result.stdout, /native-child verification.*still the coordinator/i);
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
});

test('review pair command: refuses an encrypted named assignment with its cause', () => {
  const { actual, allowed, cause } = observeNativeReview({
    ...summerLaunch, name: 'native-encrypted-dispatch', seat: 'supplemental', defect: 'encrypted-dispatch',
  });
  assert.deepEqual(actual, { ...nativeRefusal, opened: [allowed.launcher] },
    'an encrypted native spawn assignment must be refused before the child rollout is opened');
  assert.ok(cause?.includes('the runtime encrypted the child assignment, so it cannot be compared with the frozen review dispatch'), cause);
});

test('review pair command: keeps the ordinary cause for an encrypted look-alike assignment', () => {
  const { actual, allowed, cause } = observeNativeReview({
    ...summerLaunch, name: 'native-lookalike-dispatch', seat: 'supplemental', defect: 'wrong-dispatch',
  });
  assert.deepEqual(actual, { ...nativeRefusal, opened: [allowed.launcher] },
    'a look-alike assignment that is not a full encrypted token must be refused before the child rollout is opened');
  assert.ok(cause?.includes('the native child assignment does not match the frozen review dispatch'), cause);
  assert.ok(!cause?.includes('encrypted'), cause);
});

test('review pair command: rejects a relay without matching native child evidence', async (t) => {
  await t.test('refuses the wrong frozen head before opening the child rollout', () => {
    const { actual, allowed, cause, stdout } = observeNativeReview({
      ...summerLaunch, name: 'native-wrong-dispatch', seat: 'supplemental', defect: 'wrong-dispatch',
    });
    const dispatchCause = /\b(dispatch|assignment)\b/i;
    const refusal = stdout.match(/^reviewer-supplemental: invalid: (.*)$/m)?.[1];
    assert.deepEqual({ ...actual, reportedDispatchMismatch: dispatchCause.test(cause ?? '') && dispatchCause.test(refusal ?? '') },
      { ...nativeRefusal, opened: [allowed.launcher], reportedDispatchMismatch: true },
      'a native spawn for another frozen head must be refused before the child rollout is opened');
  });

  await t.test('accepts the exact assignment followed by a native wait', () => {
    const { actual, allowed, childThreadId, cause } = observeNativeReview({
      ...summerLaunch, name: 'native-wait', seat: 'supplemental',
    });
    assert.deepEqual(actual, { status: 0, valid: true, verification: 'verified', childThreadId,
      opened: [allowed.launcher, allowed.child].sort() }, cause);
  });

  await t.test('refuses truncated UTF-8 in the matched child rollout', () => {
    const { actual, allowed, cause, stdout, stderr } = observeNativeReview({
      ...summerLaunch, name: 'native-truncated-utf8', seat: 'supplemental', defect: 'truncated-utf8',
    });
    assert.deepEqual(actual, { ...nativeRefusal, opened: [allowed.launcher, allowed.child].sort() },
      'malformed UTF-8 in the matched child rollout must prevent native review credit');
    assert.equal(cause, 'a matched native session record is malformed');
    assert.match(stdout, /^reviewer-supplemental: invalid: a matched native session record is malformed thread_id=/m);
    assert.ok(!(cause + stdout + stderr).includes(NATIVE_PRIVATE_MESSAGE), 'private commentary must stay out of diagnostics');
  });

  for (const defect of ['send_input', 'send_message', 'followup_task']) {
    await t.test(`refuses native ${defect} after the exact assignment before opening the child`, () => {
      const { actual, allowed, cause, stdout, stderr } = observeNativeReview({
        ...summerLaunch, name: `native-${defect}`, seat: 'supplemental', defect,
      });
      const diagnostic = /\b(?:steer\w*|follow[- ]?up|followup_task|send_input|send_message|assignment.*chang\w*)\b/i;
      const reportedCause = stdout.match(/^reviewer-supplemental: invalid: (.*)$/m)?.[1];
      assert.ok(!(cause + stdout + stderr).includes(ALTERED_ASSIGNMENT), 'the altered assignment must stay out of diagnostics');
      assert.deepEqual({ ...actual, reportedSteering: diagnostic.test(cause ?? '') && diagnostic.test(reportedCause ?? '') },
        { ...nativeRefusal, opened: [allowed.launcher], reportedSteering: true },
        'a successful native follow-up invalidates the initially correct assignment before the child rollout is opened');
    });
  }

  /** @type {[string, RegExp][]} */
  const cases = [
    ['missing', /\b(missing|no|not found)\b/i],
    ['corrupt', /\b(corrupt|malformed|invalid JSON)\b/i],
    ['wrong-launcher', /\b(launcher|parent)\b/i],
    ['wrong-role', /\brole\b/i],
    ['inherited-context', /\b(fresh context|inherited context|fork_turns)\b/i],
    ['wrong-settings', /\beffort\b/i],
    ['model-reroute', /\brerout/i],
    ['message-drift', /\b(final message|relay mismatch)\b/i],
  ];
  const results = cases.map(([defect, expectedCause]) => {
    const fixture = makeFixture(`native-${defect}`);
    const result = runCommand(fixture, pairArgs(fixture), { FAKE_NATIVE_DEFECT: defect });
    const supplemental = savedOutcome(fixture, 'supplemental');
    const primary = savedOutcome(fixture, 'primary');
    return { defect, expectedCause, result, supplemental, primary };
  });
  const failures = [];
  for (const { defect, expectedCause, result, supplemental, primary } of results) {
    const refusal = result.stdout.match(/^reviewer-supplemental: invalid: (.*)$/m)?.[1];
    if (result.status !== 1 || supplemental.exitCode !== 0 || supplemental.valid !== false ||
        supplemental.nativeVerification !== 'refused' || supplemental.nativeProof != null ||
        !expectedCause.test(supplemental.cause ?? '') || !expectedCause.test(refusal ?? '') || primary.valid !== true) {
      failures.push(`${defect} (exit ${result.status}, supplemental valid=${supplemental.valid}, ` +
        `nativeVerification=${supplemental.nativeVerification}, ${refusal ?? 'no seat refusal'})`);
    }
  }
  const indexResults = ['missing', 'ambiguous', 'incompatible'].map((indexDefect) => {
    const observed = observeNativeReview({ ...summerLaunch, name: `native-index-${indexDefect}`, indexDefect });
    return [indexDefect, refusedNativeReview(observed)];
  });
  assert.deepEqual(Object.fromEntries(indexResults), {
    missing: nativeRefusal, ambiguous: nativeRefusal, incompatible: nativeRefusal,
  });
  assert.deepEqual(failures, [], `expected a seat-specific native refusal: ${failures.join(' | ')}`);
});

// new behaviour: an explicit native terminal error invalidates an otherwise verified review.
test('review pair command: refuses a native terminal error with a final message', () => {
  const clean = makeFixture('native-terminal-clean');
  const control = runCommand(clean, pairArgs(clean), { FAKE_NATIVE_DEFECT: '' });
  const accepted = savedOutcome(clean, 'supplemental');
  assert.equal(control.status, 0);
  assert.equal(accepted.valid, true);
  assert.equal(accepted.nativeVerification, 'verified');
  assert.equal(accepted.nativeProof?.childThreadId, calls(clean, 'supplemental').childThreadId);

  const failed = makeFixture('native-terminal-error');
  const result = runCommand(failed, pairArgs(failed), { FAKE_NATIVE_DEFECT: 'terminal-error' });
  const supplemental = savedOutcome(failed, 'supplemental');
  const primary = savedOutcome(failed, 'primary');
  assert.equal(supplemental.exitCode, 0);
  assert.equal(primary.nativeVerification, 'verified');
  assert.equal(result.status, 1, `explicit native terminal error yielded supplemental ` +
    `valid=${supplemental.valid}, nativeVerification=${supplemental.nativeVerification}`);
  assert.equal(supplemental.valid, false);
  assert.equal(supplemental.nativeVerification, 'refused');
  assert.equal(supplemental.nativeProof, undefined);
  assert.ok(!(JSON.stringify(supplemental) + result.stdout + result.stderr).includes(PRIVATE_TERMINAL_DIAGNOSTIC),
    'private terminal diagnostic appeared in the outcome or command output');
  assert.match(supplemental.cause ?? '', /\bterminal error\b/i);
  assert.match(result.stdout, /^reviewer-supplemental: invalid: .*\bterminal error\b/im);
});

// new behaviour: a repeated context from mid-turn compaction can corroborate, but cannot contradict, the completed turn.
test('review pair command: accepts a compacted native turn with unchanged settings', () => {
  for (const defect of ['compacted-wrong-effort', 'compacted-after-completion']) {
    const fixture = makeFixture(defect);
    const result = runCommand(fixture, pairArgs(fixture), { FAKE_NATIVE_DEFECT: defect });
    const supplemental = savedOutcome(fixture, 'supplemental');
    assert.equal(result.status, 1, `${defect}: ${result.stdout}${result.stderr}`);
    assert.equal(supplemental.exitCode, 0, defect);
    assert.equal(supplemental.nativeVerification, 'refused', defect);
    assert.equal(supplemental.nativeProof, undefined, defect);
    assert.equal(savedOutcome(fixture, 'primary').valid, true, defect);
  }

  const fixture = makeFixture('compacted');
  const result = runCommand(fixture, pairArgs(fixture), { FAKE_NATIVE_DEFECT: 'compacted' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const supplemental = savedOutcome(fixture, 'supplemental');
  assert.equal(supplemental.valid, true);
  assert.equal(supplemental.nativeVerification, 'verified');
  assert.equal(supplemental.nativeProof?.childThreadId, calls(fixture, 'supplemental').childThreadId);
});

// new behaviour: only one successful direct dispatch may substantiate the launcher receipt.
test('review pair command: refuses a second successful direct native spawn', () => {
  const retried = makeFixture('rejected-label');
  const retry = runCommand(retried, pairArgs(retried), { FAKE_NATIVE_DEFECT: 'rejected-label' });
  assert.equal(retry.status, 0, retry.stdout + retry.stderr);
  assert.equal(savedOutcome(retried, 'supplemental').valid, true);

  const duplicate = makeFixture('second-spawn');
  const result = runCommand(duplicate, pairArgs(duplicate), { FAKE_NATIVE_DEFECT: 'second-spawn' });
  const supplemental = savedOutcome(duplicate, 'supplemental');
  assert.equal(result.status, 1, 'a second successful direct spawn must invalidate the launcher receipt');
  assert.equal(supplemental.exitCode, 0);
  assert.equal(supplemental.valid, false);
  assert.equal(supplemental.nativeProof, undefined);
  assert.match(supplemental.cause ?? '', /spawn/i);
  assert.equal(savedOutcome(duplicate, 'primary').valid, true);
});

const nativeRefusal = { status: 1, valid: false, verification: 'refused', childThreadId: undefined, opened: [] };
const refusedNativeReview = ({ actual, allowed }) =>
  ({ ...actual, opened: actual.opened.filter((file) => file !== allowed.launcher) });

// new behaviour: contradictory start settings must be refused before the child is read.
test('review pair command: refuses contradictory native start settings before opening the child', () => {
  const omitted = observeNativeReview({ ...summerLaunch, name: 'native-start-omitted', startSettings: 'omitted' });
  assert.equal(omitted.actual.status, 0, omitted.cause);
  assert.equal(omitted.actual.childThreadId, omitted.childThreadId);

  const cases = ['wrong-model', 'wrong-effort'].map((startSettings) => ({
    startSettings,
    ...observeNativeReview({ ...summerLaunch, name: `native-start-${startSettings}`, startSettings }),
  }));
  const observed = cases.map(({ startSettings, actual, stdout }) => ({
    startSettings, ...actual,
    reportedMismatch: /^reviewer: invalid: (?=.*\bmismatch(?:ed)?\b)(?=.*\b(?:model|effort)\b)/m.test(stdout),
  }));
  const expected = cases.map(({ startSettings, allowed }) => ({
    startSettings, ...nativeRefusal, opened: [allowed.launcher], reportedMismatch: true,
  }));
  assert.deepEqual(observed, expected, 'a contradictory start model or effort must refuse after opening only the launcher');
});

// new behaviour: physical rollout paths can correspond to a default home reached through an alias.
test('review pair command: accepts a physically equivalent default Codex home', () => {
  const { actual, allowed, childThreadId, cause } = observeNativeReview({
    ...summerLaunch, name: 'native-default-home', defaultHomeAlias: true,
  });
  assert.deepEqual(actual, {
    status: 0, valid: true, verification: 'verified', childThreadId, opened: [allowed.launcher, allowed.child].sort(),
  }, cause ?? 'the default home alias must verify the exact native review');
});

// new behaviour: the index reader waits briefly for a transient SQLite lock.
test('review pair command: bounds its wait for a busy native index', () => {
  const { actual, cause, busyTimeouts } = observeNativeReview({
    ...summerLaunch, name: 'native-index-busy', observeBusyTimeout: true,
  });
  assert.equal(actual.status, 0, cause);
  assert.ok(busyTimeouts.length > 0, 'the verifier did not open an observed SQLite connection');
  assert.ok(busyTimeouts.every((timeout) => timeout > 0 && timeout <= 5000),
    `the native index must wait up to 5000 ms for SQLite contention (observed ${busyTimeouts.join(', ')} ms)`);
});

// new behaviour: native review verification opens only its launcher and independently corroborated child.
test('review pair command: opens only native metadata in the launch interval', () => {
  const summer = observeNativeReview({
    ...summerLaunch,
    name: 'native-launch-interval-summer',
    privateSessions: [
      { id: '019f1ce8-1680-7000-8000-000000000098',
        timestamp: '2026-07-01T09:00:00.000Z', second: '2026-07-01T10-00-00' },
      { id: '019f1ce8-1680-7000-8000-000000000099',
        timestamp: '2026-07-01T09:00:00.000Z', second: '2026-07-01T11-00-00' },
      { id: '019f1d1f-06f4-4000-8000-000000000100',
        timestamp: '2026-07-01T10:00:00.500Z', second: '2026-07-01T11-00-00' },
      concurrentPrivateSession,
    ],
  });
  // The second UK 01:30 shares its filename time with the first, an hour earlier.
  const fold = observeNativeReview({
    name: 'native-launch-interval-fold',
    launchTime: '2026-10-25T01:30:00.500Z', localSecond: '2026-10-25T01-30-00',
    privateSessions: [{ id: '01a17076-db40-7000-8000-000000000099',
      timestamp: '2026-10-25T00:30:00.000Z', second: '2026-10-25T01-30-00' }],
  });
  const stale = observeNativeReview({ ...summerLaunch, name: 'native-index-stale', indexDefect: 'stale' });
  const pathname = observeNativeReview({ ...summerLaunch, name: 'native-index-pathname', indexDefect: 'pathname' });

  const verified = ({ allowed, childThreadId }) => ({ status: 0, valid: true, verification: 'verified',
    childThreadId, opened: [allowed.launcher, allowed.child].sort() });
  const actual = { summer: summer.actual, fold: fold.actual, stale: refusedNativeReview(stale),
    pathname: refusedNativeReview(pathname) };
  const expected = { summer: verified(summer), fold: verified(fold), stale: nativeRefusal, pathname: nativeRefusal };
  const unexpected = Object.entries(actual).flatMap(([name, { opened }]) =>
    opened.filter((file) => !expected[name].opened.includes(file)).map((file) => `${name} ${file}`));
  assert.deepEqual(actual, expected, `native rollout privacy mismatch (unexpected opens: ${unexpected.join(', ')})`);
});

// new behaviour: the runner saves the original failure only in its private events.
test('review pair command: Codex launcher failure keeps its private diagnostic private', () => {
  const fixture = makeFixture('private-launcher-failure');
  const result = runCommand(fixture, pairArgs(fixture, '--seats', 'primary'),
    { FAKE_SOLO: '1', FAKE_PRIVATE_FAILURE: 'primary' });
  const outcome = savedOutcome(fixture, 'primary');
  const events = readFileSync(join(fixture.out, 'primary', 'events.jsonl'), 'utf8');
  assert.equal(result.status, 1);
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.valid, false);
  assert.ok(events.includes(PRIVATE_LAUNCHER_DIAGNOSTIC), 'the fixture emitted the private diagnostic');
  assert.match(outcome.cause ?? '', /Named Codex seat failed \(see private launcher events\)/);
  assert.ok(!(JSON.stringify(outcome) + result.stdout + result.stderr).includes(PRIVATE_LAUNCHER_DIAGNOSTIC),
    'private diagnostic appeared in the outcome or command output');
});

// new behaviour: the launcher's exact report of a missing role parameter keeps the seat owed with a runner cause.
test('review pair command: a Codex launcher reporting that spawn_agent has no role parameter leaves the seat owed with that exact cause', () => {
  const fixture = makeFixture('roleless-launcher');
  const result = runCommand(fixture, pairArgs(fixture, '--seats', 'primary'),
    { FAKE_SOLO: '1', FAKE_ROLELESS: 'primary' });
  const outcome = savedOutcome(fixture, 'primary');
  assert.equal(result.status, 1);
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.valid, false);
  assert.equal(outcome.cause,
    'the runtime\'s spawn_agent has no role parameter, so the launcher cannot start the seat in its role');
  assert.equal(outcome.nativeVerification, 'not-run');
});

test('review pair command: a seat with no completion line exits 1 naming that seat after its peer exits', () => {
  const fixture = makeFixture('bad-seat');
  const result = runCommand(fixture, pairArgs(fixture), { FAKE_BAD: 'supplemental', FAKE_PRIMARY_LAST: '1' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /^reviewer-supplemental: invalid: .*completion line/m);
  assert.match(result.stdout, /^reviewer: relay-valid /m);
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
  // The command waited for the peer: its exit marker exists and its relay was read and reported valid.
  assert.ok(marked(fixture, 'primary.exited'));
  const order = readFileSync(join(fixture.marks, 'log.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(order.slice(2), ['exit supplemental', 'exit primary']);
});

// The real tool, found on the caller's PATH, so a fixture can put its own `git` or an isolated PATH in front.
const realTool = (name) => {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) if (existsSync(join(dir, name))) return join(dir, name);
  throw new Error(`no ${name} on PATH`);
};

test('review pair command: a codex executable that cannot start reports each seat invalid and exits 1', () => {
  for (const name of ['no-codex', 'non-executable-codex']) {
    const fixture = makeFixture(name);
    if (name === 'no-codex') rmSync(join(fixture.bin, 'codex'));
    else chmodSync(join(fixture.bin, 'codex'), 0o644);
    // PATH holds only the fixture's tools, plus node and git, so no real codex can be found.
    symlinkSync(process.execPath, join(fixture.bin, 'node'));
    symlinkSync(realTool('git'), join(fixture.bin, 'git'));
    const result = runCommand(fixture, pairArgs(fixture), { PATH: fixture.bin });
    assert.equal(result.status, 1, `${name}: ${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /^reviewer: invalid: .*(ENOENT|EACCES)/m, name);
    assert.match(result.stdout, /^reviewer-supplemental: invalid: .*(ENOENT|EACCES)/m, name);
    assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
    assert.doesNotMatch(result.stderr, /EBADF|Uncaught|node:internal/, name);
  }
});

test('review pair command: freezes a copy of the plan in the attempt folder and refuses a plan that is not a readable file', () => {
  const fixture = makeFixture('plan-copy');
  const previousMask = process.platform === 'win32' ? null : process.umask(0o022);
  let result;
  try {
    result = runCommand(fixture, pairArgs(fixture));
  } finally {
    if (previousMask !== null) process.umask(previousMask);
  }
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const frozen = join(fixture.out, 'plan.md');
  assert.equal(readFileSync(frozen, 'utf8'), 'the approved plan\n');
  for (const dir of ['primary', 'supplemental']) {
    const prompt = readFileSync(join(fixture.out, dir, 'prompt.md'), 'utf8');
    assert.ok(prompt.includes(frozen), `${dir} prompt does not name the frozen copy`);
    assert.ok(!prompt.includes(fixture.plan), `${dir} prompt names the caller's plan path`);
  }

  const directory = makeFixture('plan-directory');
  const refused = runCommand(directory, pairArgs(directory).map((arg) => (arg === directory.plan ? dirname(directory.plan) : arg)));
  assert.equal(refused.status, 2, refused.stdout + refused.stderr);
  assert.ok(!marked(directory, 'log.txt'), 'a seat was launched');
  assert.ok(!existsSync(directory.out), 'a refused plan froze nothing');
  if (previousMask !== null) {
    assert.equal(lstatSync(fixture.out).mode & 0o077, 0, 'the attempt folder grants group or other permissions under umask 022');
  }
});

function assertReservationRefused(fixture, result, advisory) {
  assert.equal(result.status, 2, `${fixture.out}: ${result.stdout}${result.stderr}`);
  assert.match(result.stderr, advisory, fixture.out);
  assert.ok(!marked(fixture, 'log.txt'), `${fixture.out}: a seat was launched`);
  assert.ok(!marked(fixture, 'gh.txt'), `${fixture.out}: the card was read`);
}

test('review pair command: refuses an attempt folder with a redirected parent', () => {
  const fixture = makeFixture('redirected-attempt');
  const target = mkdtempSync(join(scratch, 'attempt-target-'));
  symlinkSync(target, dirname(fixture.out), process.platform === 'win32' ? 'junction' : 'dir');

  assertReservationRefused(fixture, runCommand(fixture, pairArgs(fixture)), /must be a physical directory/);
  assert.deepEqual(readdirSync(target), [], 'the command wrote outside the job');
});

test('review pair command: refuses an attempt folder another run creates after the existence check', () => {
  const fixture = makeFixture('attempt-race');
  const sentinel = join(fixture.out, 'earlier.txt');
  const contents = 'a competing attempt\n';
  // A `git` ahead on PATH creates the competing attempt during merge-base lookup, then delegates to real git.
  writeFileSync(join(fixture.bin, 'git'), `#!/usr/bin/env node
const { mkdirSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args.includes('merge-base')) {
  mkdirSync(${JSON.stringify(fixture.out)}, { recursive: true });
  writeFileSync(${JSON.stringify(sentinel)}, ${JSON.stringify(contents)});
}
const result = spawnSync(${JSON.stringify(realTool('git'))}, args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
`);
  chmodSync(join(fixture.bin, 'git'), 0o755);

  assertReservationRefused(fixture, runCommand(fixture, pairArgs(fixture)), /the attempt folder .* exists: name a new attempt/);
  assert.deepEqual(readFileSync(sentinel), Buffer.from(contents));
  assert.deepEqual(readdirSync(fixture.out), ['earlier.txt'], 'the command added outputs to the competing attempt');
});

test('review pair command: refuses an attempt or seat redirected after creation', () => {
  for (const directory of ['attempt', 'primary', 'supplemental']) {
    const fixture = makeFixture(`redirected-${directory}-after-creation`);
    const attempt = join(longRealpath(fixture.repo), relative(fixture.repo, fixture.out));
    const redirected = directory === 'attempt' ? attempt : join(attempt, directory);
    const target = join(dirname(fixture.repo), 'outside');
    mkdirSync(target);
    const preload = join(fixture.marks, 'redirect-after-create.cjs');
    writeFileSync(preload, `
const fs = require('node:fs');
const redirected = ${JSON.stringify(redirected)};
const mkdirSync = fs.mkdirSync;
fs.mkdirSync = (path, ...args) => {
  const result = mkdirSync(path, ...args);
  if (path === redirected) {
    fs.rmdirSync(path);
    fs.symlinkSync(${JSON.stringify(target)}, path, process.platform === 'win32' ? 'junction' : 'dir');
  }
  return result;
};
require('node:module').syncBuiltinESMExports();
`);

    assertReservationRefused(fixture, runCommand(fixture, pairArgs(fixture), {}, preload), /must be a physical directory/);
    assert.ok(lstatSync(redirected).isSymbolicLink(), `${directory}: the preload did not redirect the directory`);
    assert.deepEqual(readdirSync(target), [], `${directory}: the command wrote outside the job`);
    for (const input of ['plan.md', 'card.md', 'settled.md']) {
      assert.ok(!existsSync(join(attempt, input)), `${directory}: the command froze ${input}`);
    }
  }
});

const FAKE_AGY = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const marks = process.env.FAKE_MARKS;
const mark = (name) => path.join(marks, name);
const log = (line) => fs.appendFileSync(mark('log.txt'), line + '\\n');
const sleep = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const waitFor = (name) => {
  const end = Date.now() + 8000;
  while (!fs.existsSync(mark(name))) {
    if (Date.now() > end) return false;
    sleep();
  }
  return true;
};
const prompt = args[args.indexOf('-p') + 1] ?? '';
const seat = /^You are the primary reviewer/.test(prompt) ? 'primary' : 'supplemental';
const peer = seat === 'primary' ? 'supplemental' : 'primary';
fs.writeFileSync(mark(seat + '.call.json'), JSON.stringify({ args, cwd: process.cwd(), prompt, runtime: 'antigravity',
  foreign: ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].filter((name) => process.env[name] !== undefined) }));
log('start ' + seat);
fs.writeFileSync(mark(seat + '.started'), '');
process.stderr.write('stderr-noise-agy\\n');
const finish = (code) => {
  log('exit ' + seat);
  fs.writeFileSync(mark(seat + '.exited'), '');
  process.exit(code);
};
if (!process.env.FAKE_SOLO && !waitFor(peer + '.started')) finish(9);
const emit = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
emit({ event: 'init', conversation_id: 'conv-agy-1', init: { model: args[args.indexOf('--model') + 1] } });
if (process.env.FAKE_AGY_ERROR) {
  emit({ event: 'result', result: { conversation_id: 'conv-agy-1', status: 'ERROR', response: '', error: 'quota exceeded' } });
  finish(1);
}
const findings = process.env.FAKE_AGY_FINDING === 'empty' ? [{}] : [];
const body = JSON.stringify({ findings, dismissed: [], failure_trace: 'traced ' + seat + ' via agy' });
const response = process.env.FAKE_BAD === seat ? body + '\\n' : body + '\\n\\nreview delivered in full\\n';
emit({ event: 'result', result: { conversation_id: 'conv-agy-1', status: 'SUCCESS', response } });
finish(0);
`;

function enableAntigravity(fixture, extra = {}) {
  mkdirSync(join(fixture.repo, '.agents'), { recursive: true });
  writeFileSync(join(fixture.repo, '.agents', 'factory-settings.json'), JSON.stringify({
    version: 1,
    seats: {},
    supplementalReviewer: { runtime: 'antigravity', ...extra },
  }) + '\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  git('add', '.agents/factory-settings.json');
  git('commit', '-q', '-m', 'enable antigravity supplemental');
}

function installFakeAgy(fixture) {
  writeFileSync(join(fixture.bin, 'agy'), FAKE_AGY);
  chmodSync(join(fixture.bin, 'agy'), 0o755);
}

const AGY_READ_COMMANDS = ['command(git diff)', 'command(git show)', 'command(git log)', 'command(git status)',
  'command(git rev-parse)', 'command(git merge-base)', 'command(git ls-files)', 'command(git ls-tree)'];
const AGY_FLAGS = ['--model', '--sandbox', '--disable-slash-commands', '--settings', '--output-format', '-p'];

// new behaviour: a sandboxed git in a linked worktree needs the common directory, which lives outside the checkout.
test('ANTI-REGRESSION: review pair lets the Antigravity supplemental in a linked worktree read only the common directory and keeps every denial', () => {
  const fixture = makeFixture('agy-common-dir');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  const root = dirname(fixture.repo);
  const git = (...args) => execFileSync('git', args, { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() });
  git('init', '-q', '--separate-git-dir', join(root, 'store '));
  const wt = join(root, 'wt');
  git('worktree', 'add', '-q', '-b', 'job-1190', wt);
  const result = runCommand({ ...fixture, repo: wt }, pairArgs(fixture, '--seats', 'supplemental'), { FAKE_SOLO: '1' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const { args } = calls(fixture, 'supplemental');
  assert.deepEqual(args.filter((arg) => arg.startsWith('-')), AGY_FLAGS);
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { permissions: {
    allow: [...AGY_READ_COMMANDS, `read_file(${longRealpath(join(root, 'store '))})`],
    deny: ['write_file(*)', `read_file(${longRealpath(wt)}/.claude/worklog/job-1190-cross-review/a1/primary)`,
      'mcp(*)', 'execute_url(*)', 'download_url(*)'],
  } });
});

const FAKE_COMMON_GIT = `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
// The runner may name the checkout with a leading \`-C <dir>\`.
if ((args[0] === '-C' ? args.slice(2) : args).join(' ') === 'rev-parse --path-format=absolute --git-common-dir') {
  if (process.env.FAKE_COMMON_HEX === undefined) process.exit(128);
  process.stdout.write(Buffer.from(process.env.FAKE_COMMON_HEX, 'hex'));
  process.exit(0);
}
process.exit(spawnSync(${JSON.stringify(realTool('git'))}, args, { stdio: 'inherit' }).status);
`;

// new behaviour, corrupt input: an unreadable or wildcard common directory must never become a read grant.
test('review pair refuses to launch Antigravity when the common directory cannot be read or holds a wildcard', () => {
  const fixture = makeFixture('agy-common-dir-refused');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  writeFileSync(join(fixture.bin, 'git'), FAKE_COMMON_GIT);
  chmodSync(join(fixture.bin, 'git'), 0o755);
  const root = dirname(fixture.repo);
  const starDir = join(root, 'common*dir');
  mkdirSync(starDir);
  const cases = [
    { attempt: 't2-fail', env: {}, cause: 'review-pair: the git common directory cannot be read for the Antigravity read-only rule' },
    { attempt: 't2-star', env: { FAKE_COMMON_HEX: Buffer.from(starDir + '\n').toString('hex') },
      cause: `review-pair: the git common directory ${longRealpath(starDir)} contains *, which an Antigravity read rule treats as a wildcard` },
  ];
  const observed = [];
  const expected = [];
  for (const { attempt, env, cause } of cases) {
    const marks = join(root, `marks-${attempt}`);
    mkdirSync(marks);
    const result = runCommand({ ...fixture, marks }, ['--issue', '1190', '--attempt', attempt, '--plan', fixture.plan,
      '--pending', 'none', '--settled', 'none', '--evidence', 'none', '--seats', 'supplemental'], { FAKE_SOLO: '1', ...env });
    observed.push({ attempt, status: result.status, cause: result.stderr.split('\n').includes(cause),
      launched: existsSync(join(marks, 'supplemental.call.json')),
      attemptFolder: existsSync(join(dirname(fixture.out), attempt)) });
    expected.push({ attempt, status: 1, cause: true, launched: false, attemptFolder: false });
  }
  assert.deepEqual(observed, expected);
});

// new behaviour, exact bytes: the grant is the directory git reports, decoded as UTF-8 with one line terminator removed.
test('ANTI-REGRESSION: review pair grants Antigravity exactly the common directory git reports and refuses blank, relative or undecodable output', () => {
  const fixture = makeFixture('agy-common-dir-exact');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  writeFileSync(join(fixture.bin, 'git'), FAKE_COMMON_GIT);
  chmodSync(join(fixture.bin, 'git'), 0o755);
  const root = dirname(fixture.repo);
  const unreadable = 'review-pair: the git common directory cannot be read for the Antigravity read-only rule';
  mkdirSync(join(root, 'bad�'));
  mkdirSync(join(root, 'common\r'));
  mkdirSync(join(root, 'common'));
  const cases = [
    { attempt: 'x-blank', bytes: Buffer.from('\n'), cause: unreadable },
    { attempt: 'x-relative', bytes: Buffer.from('.\n'), cause: unreadable },
    { attempt: 'x-undecodable', bytes: Buffer.concat([Buffer.from(join(root, 'bad')), Buffer.from([0xff]), Buffer.from('\n')]),
      cause: unreadable },
    { attempt: 'x-bom', bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(join(root, 'common') + '\n')]),
      cause: unreadable },
    { attempt: 'x-carriage-return', bytes: Buffer.from(join(root, 'common\r') + '\n'),
      allow: [...AGY_READ_COMMANDS, `read_file(${longRealpath(join(root, 'common\r'))})`] },
  ];
  const observed = [];
  const expected = [];
  for (const { attempt, bytes, cause, allow } of cases) {
    const marks = join(root, `marks-${attempt}`);
    mkdirSync(marks);
    const result = runCommand({ ...fixture, marks }, ['--issue', '1190', '--attempt', attempt, '--plan', fixture.plan,
      '--pending', 'none', '--settled', 'none', '--evidence', 'none', '--seats', 'supplemental'], { FAKE_SOLO: '1', FAKE_COMMON_HEX: bytes.toString('hex') });
    const launched = existsSync(join(marks, 'supplemental.call.json'));
    const { args } = launched ? JSON.parse(readFileSync(join(marks, 'supplemental.call.json'), 'utf8')) : { args: [] };
    observed.push({ attempt, status: result.status, cause: result.stderr.split('\n').includes(unreadable), launched,
      allow: launched ? JSON.parse(args[args.indexOf('--settings') + 1]).permissions.allow : null,
      attemptFolder: existsSync(join(dirname(fixture.out), attempt)) });
    expected.push({ attempt, status: cause ? 1 : 0, cause: Boolean(cause), launched: !cause, allow: allow ?? null,
      attemptFolder: !cause });
  }
  assert.deepEqual(observed, expected);
});

// existing behaviour: the lookup belongs to the Antigravity seat alone, so a run with none must not need it.
test('review pair skips the common-directory lookup when no Antigravity seat runs', () => {
  const fixture = makeFixture('agy-common-dir-skipped');
  installFakeClaude(fixture);
  writeFileSync(join(fixture.bin, 'git'), FAKE_COMMON_GIT);
  chmodSync(join(fixture.bin, 'git'), 0o755);
  const result = runCommand(fixture, pairArgs(fixture, '--writer', 'codex'));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(calls(fixture, 'primary').runtime, 'claude');
  assert.equal(calls(fixture, 'supplemental').runtime, 'claude');
});

const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const seatName = args[args.indexOf('--agent') + 1];
const seat = seatName === 'reviewer' ? 'primary' : 'supplemental';
const peer = seat === 'primary' ? 'supplemental' : 'primary';
const marks = process.env.FAKE_MARKS;
const mark = (name) => path.join(marks, name);
const log = (line) => fs.appendFileSync(mark('log.txt'), line + '\\n');
const sleep = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const waitFor = (name) => {
  const end = Date.now() + 8000;
  while (!fs.existsSync(mark(name))) {
    if (Date.now() > end) return false;
    sleep();
  }
  return true;
};
const prompt = args.at(-1) ?? '';
fs.writeFileSync(mark(seat + '.call.json'), JSON.stringify({ args, cwd: process.cwd(), prompt, runtime: 'claude' }));
log('start ' + seat);
fs.writeFileSync(mark(seat + '.started'), '');
const finish = (code) => {
  log('exit ' + seat);
  fs.writeFileSync(mark(seat + '.exited'), '');
  process.exit(code);
};
if (!process.env.FAKE_SOLO && !waitFor(peer + '.started')) finish(9);
const body = JSON.stringify({ findings: [], dismissed: [], failure_trace: 'traced ' + seat + ' via claude' });
const text = body + '\\n\\nreview delivered in full\\n';
process.stdout.write(JSON.stringify({ session_id: 'cl-' + seat, is_error: false, result: text }) + '\\n');
finish(0);
`;

function installFakeClaude(fixture) {
  writeFileSync(join(fixture.bin, 'claude'), FAKE_CLAUDE);
  chmodSync(join(fixture.bin, 'claude'), 0o755);
}

test('review pair: Antigravity args, enforced read-only settings, prompt and stream-json validation follow the review contract without a Codex receipt', () => {
  const argv = antigravityArgs({ model: 'gemini-4-neon-high', prompt: 'review it', gitCommonDir: '/w/repo/.git', peerDir: '/w/out/primary' });
  assert.deepEqual([...argv.slice(0, 5), ...argv.slice(6)], [
    '--model', 'gemini-4-neon-high', '--sandbox', '--disable-slash-commands', '--settings',
    '--output-format', 'stream-json', '-p', 'review it',
  ]);
  assert.deepEqual(JSON.parse(argv[5]), { permissions: {
    allow: [...AGY_READ_COMMANDS, 'read_file(/w/repo/.git)'],
    deny: ['write_file(*)', 'read_file(/w/out/primary)', 'mcp(*)', 'execute_url(*)', 'download_url(*)'],
  } });
  assert.deepEqual(claudeArgs({ seat: 'reviewer', prompt: 'check it' }), [
    '-p', '--agent', 'reviewer', '--permission-mode', 'plan', '--output-format', 'json', 'check it',
  ]);
  assert.ok(buildReviewDispatch({
    seat: 'reviewer', issue: 1202, base: '1111', head: '2222', outDir: '/w/out', peerDir: '/w/out/supplemental',
    plan: '/w/out/plan.md', pending: 'none',
  }).includes('Do not read peer output folders'));

  const prompt = buildAntigravityPrompt({
    seat: 'reviewer-supplemental',
    issue: 1202,
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    outDir: '/w/out',
    peerDir: '/w/out/primary',
    plan: '/w/out/plan.md',
    pending: 'none',
    context: 'Extra context.',
  });
  for (const wanted of ['1111111111111111111111111111111111111111', '2222222222222222222222222222222222222222',
    '#1202', '/w/out/card.md', '/w/out/settled.md', '/w/out/plan.md', 'Do not read', '/w/out/primary',
    'AGENTS.md', 'Surfaces', '.claude/agents/reviewer.md', 'failure_trace', DONE, 'Extra context.']) {
    assert.ok(prompt.includes(wanted), `antigravity prompt lacks ${wanted}`);
  }
  assert.ok(!prompt.includes('Named Codex seat completed'), 'antigravity prompt must not ask for a Codex receipt');

  const okEvents = [
    JSON.stringify({ event: 'init', conversation_id: 'conv-1' }),
    'WARN noise',
    JSON.stringify({ event: 'result', result: { conversation_id: 'conv-1', status: 'SUCCESS',
      response: `${verdict('traced agy')}\n\n${DONE}\n` } }),
  ].join('\n') + '\n';
  const ok = validateAntigravityResult({ exitCode: 0, events: okEvents });
  assert.equal(ok.valid, true, String(ok.cause));
  assert.equal(ok.malformed, 1);
  assert.equal(ok.threadId, 'conv-1');
  assert.ok(ok.response.includes(DONE));

  const errEvents = JSON.stringify({ event: 'result', result: { conversation_id: 'conv-2', status: 'ERROR',
    response: '', error: 'rate limited' } }) + '\n';
  const err = validateAntigravityResult({ exitCode: 1, events: errEvents });
  assert.equal(err.valid, false);
  assert.match(String(err.cause), /rate limited/);
  assert.equal(err.threadId, 'conv-2');

  const noResult = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({ event: 'init', conversation_id: 'conv-3' }) + '\n' });
  assert.equal(noResult.valid, false);
  assert.match(String(noResult.cause), /result/);

  const badReview = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({
    event: 'result', result: { conversation_id: 'conv-4', status: 'SUCCESS', response: `${verdict('   ')}\n${DONE}\n` },
  }) + '\n' });
  assert.equal(badReview.valid, false);
  assert.match(String(badReview.cause), /failure_trace/);

  const nullFinding = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({
    event: 'result', result: { conversation_id: 'conv-5', status: 'SUCCESS',
      response: `${JSON.stringify({ findings: [null], dismissed: [], failure_trace: 'trace' })}\n${DONE}\n` },
  }) + '\n' });
  assert.equal(nullFinding.valid, false);
  assert.match(String(nullFinding.cause), /findings.*non-object/);

  const fencedArray = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({
    event: 'result', result: { conversation_id: 'conv-6', status: 'SUCCESS',
      response: `\`\`\`json\n[${verdict('trace')}]\n\`\`\`\n${DONE}\n` },
  }) + '\n' });
  assert.equal(fencedArray.valid, false);
  assert.match(String(fencedArray.cause), /not one JSON review object/);

  const denied = validateAntigravityResult({ exitCode: 0, events: JSON.stringify({
    event: 'result', result: { conversation_id: 'conv-7', status: 'SUCCESS', response: '',
      denied_actions: [{ action: 'command', display_name: 'Bash' }] },
  }) + '\n' });
  assert.equal(denied.valid, false);
  assert.match(String(denied.cause), /denying required actions: Bash/);

  const claudeOk = validateClaudeResult({ exitCode: 0, raw: JSON.stringify({
    session_id: 's-1', is_error: false, result: `See [review-pair.mjs](scripts/lib/review-pair.mjs):\n${verdict('claude trace')}\n${DONE}\n`,
  }) });
  assert.equal(claudeOk.valid, true, String(claudeOk.cause));
  assert.equal(claudeOk.threadId, 's-1');

  const claudeErr = validateClaudeResult({ exitCode: 0, raw: JSON.stringify({
    session_id: 's-2', is_error: true, result: 'usage limit reached',
  }) });
  assert.equal(claudeErr.valid, false);
  assert.match(String(claudeErr.cause), /usage limit/);

  const claudeExit = validateClaudeResult({ exitCode: 2, raw: 'not json' });
  assert.equal(claudeExit.valid, false);
  assert.match(String(claudeExit.cause), /exit status was 2/);

  const claudeBadJson = validateClaudeResult({ exitCode: 0, raw: 'not json' });
  assert.equal(claudeBadJson.valid, false);
  assert.match(String(claudeBadJson.cause), /not parseable JSON/);
});

test('review pair command: runs primary on Codex and supplemental on Antigravity in parallel when opted in', () => {
  const fixture = makeFixture('agy-pair');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  const result = runCommand(fixture, pairArgs(fixture));
  assert.equal(result.status, 0, result.stdout + result.stderr);

  const order = readFileSync(join(fixture.marks, 'log.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(order.slice(0, 2).sort(), ['start primary', 'start supplemental']);
  assert.deepEqual(order.slice(2).sort(), ['exit primary', 'exit supplemental']);

  const supCall = calls(fixture, 'supplemental');
  assert.equal(supCall.runtime, 'antigravity');
  assert.deepEqual(supCall.args.slice(0, 5), ['--model', 'gemini-4-neon-high', '--sandbox', '--disable-slash-commands', '--settings']);
  const parsedSettings = JSON.parse(supCall.args[5]);
  assert.ok(parsedSettings.permissions.deny.includes('write_file(*)'));
  assert.ok(parsedSettings.permissions.deny.includes(`read_file(${join(fixture.out, 'primary')})`));
  assert.equal(readFileSync(join(fixture.out, 'supplemental', 'review.md'), 'utf8').includes('traced supplemental via agy'), true);
  assert.match(result.stdout, new RegExp(`^reviewer: relay-valid thread_id=${calls(fixture, 'primary').launcherThreadId} `, 'm'));
  assert.match(result.stdout, /^reviewer-supplemental: valid runtime=antigravity model=gemini-4-neon-high conversation_id=conv-agy-1 /m);
  assertNamedFallback(result.stdout, ['reviewer']);
});

test('review pair command: on Codex-built jobs (--writer codex), runs Claude primary + Antigravity supplemental and falls back to Claude when agy is unavailable', () => {
  const fixture = makeFixture('codex-writer-agy');
  enableAntigravity(fixture);
  installFakeClaude(fixture);
  installFakeAgy(fixture);
  const result = runCommand(fixture, pairArgs(fixture, '--writer', 'codex'));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(calls(fixture, 'primary').runtime, 'claude');
  assert.equal(calls(fixture, 'supplemental').runtime, 'antigravity');
  assert.match(result.stdout, /^reviewer: valid runtime=claude session_id=cl-primary /m);
  assert.match(result.stdout, /^reviewer-supplemental: valid runtime=antigravity model=gemini-4-neon-high /m);
  assert.doesNotMatch(result.stdout, /native-child verification/i);

  const fallback = makeFixture('codex-writer-fallback');
  enableAntigravity(fallback);
  installFakeClaude(fallback);
  symlinkSync(process.execPath, join(fallback.bin, 'node'));
  symlinkSync(realTool('git'), join(fallback.bin, 'git'));
  const fb = runCommand(fallback, pairArgs(fallback, '--writer', 'codex'), { PATH: fallback.bin });
  assert.equal(fb.status, 0, fb.stdout + fb.stderr);
  assert.match(fb.stdout, /^reviewer-supplemental: fallback to claude \(agy unavailable on PATH\)$/m);
  assert.match(fb.stdout, /^reviewer: valid runtime=claude session_id=cl-primary /m);
  assert.match(fb.stdout, /^reviewer-supplemental: valid runtime=claude session_id=cl-supplemental /m);
});

const DIRECT_TOML = fileURLToPath(new URL('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs', import.meta.url));
const DIRECT_SEAT_MARKER = 'seat-marker';
// The installed no-matcher handoff hook's Windows form, which Codex 0.174.0 on Windows reports from hooks/list as the
// hook's `command` (observed on a Windows guest reporting platformOs "windows").
const COMMITTED_WINDOWS_HANDOFF = JSON.parse(readFileSync(new URL('../../.codex/hooks.json', import.meta.url), 'utf8'))
  .hooks.PreToolUse.find(({ matcher }) => matcher == null).hooks[0].commandWindows;
const OBSERVED_WINDOWS_HANDOFF = '$r = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir); '
  + "if (-not $r) { $r = '.' }; $h = \"$r/.codex/hooks/check-builder-handoff.mjs\"; $LASTEXITCODE = 1; node $h; exit $LASTEXITCODE";

/**
 * A registered `job/1190` worktree of a Herdr repository with the trusted hook, both direct reviewer seats, same-job
 * receipts and a native index. `hc` doubles the Herdr parent and each reviewer terminal, recording every launch with
 * the seat markers its profile reads and denies; `codex` on PATH only records that it ran. The installed commit holds
 * every shared Codex contract and is on fetched main. With `pinnedIn`, the test the fixture serves, the result's `pinned`
 * is that commit's snapshot, the snapshot of a second commit with the same tree, and a coordinated job's environment.
 * @param {string} name @param {{ herdr?: boolean, pinnedIn?: import('node:test').TestContext }} [options]
 */
function directPreflightFixture(name, { herdr = true, pinnedIn } = {}) {
  const reviewerCharter = 'Synthetic reviewer charter.';
  const supplementalCharter = 'Synthetic supplemental reviewer charter.';
  const seatToml = (seat, model, effort, charter) => `name = "${seat}"\nmodel = "${model}"\nmodel_reasoning_effort = "${effort}"\n`
    + `sandbox_mode = "read-only"\ndeveloper_instructions = "${charter}"\n`;
  const fixture = makeFixture(name, {
    reviewer: seatToml('reviewer', 'gpt-6.2-sol', 'high', reviewerCharter),
    supplemental: seatToml('reviewer-supplemental', 'gpt-6.1-terra', 'medium', supplementalCharter),
  });
  const root = longRealpath(fixture.repo);
  const cwd = join(dirname(root), 'checkout');
  const sqliteHome = join(dirname(root), 'sqlite-home');
  const hookPath = '.codex/hooks.json';
  const entrypointPath = '.codex/hooks/check-builder-handoff.mjs';
  const adapterPath = 'scripts/lib/codex-hook-adapters.mjs';
  const reviewerPath = '.codex/agents/reviewer.toml';
  const settingsPath = '.agents/factory-settings.json';
  const command = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/check-builder-handoff.mjs"';
  writeFileSync(join(root, hookPath), JSON.stringify({ hooks: {
    PreToolUse: [{ hooks: [{ type: 'command', command, commandWindows: COMMITTED_WINDOWS_HANDOFF, onFailure: 'block' }] }],
  } }));
  mkdirSync(join(root, '.codex', 'hooks'));
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  for (const path of CODEX_SHARED_CONTRACTS) {
    if (path !== hookPath) copyFileSync(new URL(`../../${path}`, import.meta.url), join(root, path));
  }
  writeFileSync(join(root, adapterPath), readFileSync(new URL('./codex-hook-adapters.mjs', import.meta.url)));
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, settingsPath), JSON.stringify({ version: 1, seats: {}, herdr }) + '\n');
  const gitExecutable = realTool('git');
  const git = (...args) => execFileSync(gitExecutable, ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: root, env: cleanEnv() });
  git('add', ...CODEX_SHARED_CONTRACTS, adapterPath, settingsPath);
  git('commit', '-q', '-m', 'install direct review hook fixture');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('worktree', 'add', '-q', '-b', 'job/1190', cwd);
  const worklog = join(cwd, '.claude', 'worklog');
  const receiptPath = join(worklog, 'job_1190.md');
  const runLog = fileURLToPath(new URL('../run-log.mjs', import.meta.url));
  const logged = spawnSync(process.execPath, [runLog, 'synthetic check', '--', process.execPath, '-e', '0'], {
    cwd, encoding: 'utf8', env: cleanEnv(),
  });
  assert.ifError(logged.error);
  assert.equal(logged.status, 0, logged.stderr);
  const sessionDir = join(fixture.codexHome, 'sessions', '2026', '07', '01');
  mkdirSync(sessionDir, { recursive: true });
  const codexHome = longRealpath(fixture.codexHome);
  const nativeThreadId = '019f1d1f-06f4-7000-8000-000000000101';
  const nativeRollout = join(sessionDir, `rollout-2026-07-01T11-00-00-${nativeThreadId}.jsonl`);
  writeFileSync(nativeRollout, JSON.stringify({ type: 'session_meta', payload: { id: nativeThreadId } }) + '\n');
  const writeIndex = (home) => {
    mkdirSync(home);
    const index = new DatabaseSync(join(home, 'state_5.sqlite'));
    try {
      index.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL)');
      index.prepare('INSERT INTO threads (id, rollout_path) VALUES (?, ?)').run(nativeThreadId, nativeRollout);
    } finally {
      index.close();
    }
  };
  writeIndex(sqliteHome);
  copyFileSync(join(sqliteHome, 'state_5.sqlite'), join(codexHome, 'state_5.sqlite'));

  const terminals = join(fixture.marks, 'terminals');
  const codexLog = join(fixture.marks, 'codex-invocations.jsonl');
  mkdirSync(terminals);
  symlinkSync(process.execPath, join(fixture.bin, 'node'));
  symlinkSync(gitExecutable, join(fixture.bin, 'git'));
  writeFileSync(join(fixture.bin, 'codex'), `#!/usr/bin/env node
require('node:fs').appendFileSync(${JSON.stringify(codexLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');
process.exit(1);
`);
  writeFileSync(join(fixture.bin, 'hc'), `#!/usr/bin/env node
const fs = require('node:fs');
const { join } = require('node:path');
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const terminals = ${JSON.stringify(terminals)};
const args = process.argv.slice(2);
const reply = (record) => process.stdout.write(JSON.stringify(record));
const markers = (path) => {
  let entries;
  try {
    entries = fs.readdirSync(path, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => entry.name === ${JSON.stringify(DIRECT_SEAT_MARKER)} && entry.isFile()
    ? [fs.readFileSync(join(path, entry.name), 'utf8')] : entry.isDirectory() ? markers(join(path, entry.name)) : []);
};
if (args.join(' ') === 'get --json t1') {
  process.stdout.write(process.env.FAKE_HERDR_LIVE);
} else if (args.join(' ') === 'get t1 --json') {
  // FAKE_HERDR_LAUNCH answers the runner's read of its own launch where a case needs it to differ from the preflight's.
  process.stdout.write(process.env.FAKE_HERDR_LAUNCH ?? process.env.FAKE_HERDR_LIVE);
} else if (args[0] === 'run') {
  const option = (flag) => args[args.indexOf(flag) + 1];
  let address;
  for (let number = 2; !address; number++) {
    try {
      fs.mkdirSync(join(terminals, 't' + number));
      address = 't' + number;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const label = option('--label');
  const split = label.indexOf('=');
  const record = { address, parent: option('--parent'), cwd: option('--cwd'), name: option('--name'),
    labels: { [label.slice(0, split)]: label.slice(split + 1) }, created_ms: Date.now() };
  // Read at launch, while every prepared seat folder still holds its marker.
  const profile = 'fabraik_direct_review';
  const { permissions } = parse(args.find((arg) => arg.startsWith('permissions.' + profile + '=')));
  const reached = { read: [], deny: [] };
  for (const [path, access] of Object.entries(permissions[profile].filesystem)) reached[access]?.push(...markers(path));
  const seatMarkers = Object.fromEntries(Object.entries(reached).map(([access, found]) => [access, [...new Set(found)].sort()]));
  fs.writeFileSync(join(terminals, address, 'record.json'), JSON.stringify(record));
  fs.writeFileSync(join(terminals, address, 'launch.json'), JSON.stringify({ name: record.name, markers: seatMarkers }));
  if (process.env.FAKE_HERDR_RECORDER) {
    // Runs the launch's exact command with the recorder in place of the Codex executable, the sixth word after the shell's name.
    const [program, ...words] = args.slice(args.indexOf('--') + 1);
    words[words.indexOf('fabraik-direct-review') + 6] = process.env.FAKE_HERDR_RECORDER;
    require('node:child_process').execFileSync(program, words);
  }
  reply({ address });
} else if (args.length === 3 && args[0] === 'get' && args[1] === '--json' && /^t[2-9]$/.test(args[2])
  && fs.existsSync(join(terminals, args[2], 'record.json'))) {
  const record = JSON.parse(fs.readFileSync(join(terminals, args[2], 'record.json'), 'utf8'));
  const reads = join(terminals, args[2], 'reads');
  const count = fs.existsSync(reads) ? Number(fs.readFileSync(reads, 'utf8')) : 0;
  fs.writeFileSync(reads, String(count + 1));
  reply(count === 0 ? { ...record, state: 'live', finished_ms: null, exit_code: null, signal: null, reason: null }
    : { ...record, state: 'finished', finished_ms: Date.now(), exit_code: 0, signal: null, reason: 'exited' });
} else {
  process.exit(1);
}
`, { mode: 0o755 });
  const launches = () => readdirSync(terminals).map((address) => JSON.parse(readFileSync(join(terminals, address, 'launch.json'), 'utf8')));
  const codexInvocations = () => (existsSync(codexLog) ? readFileSync(codexLog, 'utf8').trim().split('\n') : []);
  // A Herdr fixture runs inside the bound terminal the doubles' binding names; any other runs outside every Herdr terminal.
  /** @type {NodeJS.ProcessEnv} */
  const env = cleanEnv({ PATH: fixture.bin, CODEX_HOME: codexHome, CODEX_SQLITE_HOME: sqliteHome,
    ...(herdr ? { HC_TERMINAL_ID: 't1', CODEX_THREAD_ID: nativeThreadId } : {}) });
  /** @type {{ commit: string, root: string, otherRoot: string, env: NodeJS.ProcessEnv } | null} */
  let pinned = null;
  if (pinnedIn) {
    const store = join(root, '.git', 'fabraik-workflow');
    pinnedIn.after(() => { spawnSync('chmod', ['-R', 'u+w', store]); }); // a snapshot is read-only
    pinnedIn.mock.method(console, 'log', () => {}); // the repair prints each snapshot's path
    const snapshot = () => {
      const commit = git('rev-parse', 'HEAD').toString().trim();
      repairWorkflowSnapshot({ cwd: root, commit });
      return commit;
    };
    const commit = snapshot();
    git('commit', '-q', '--allow-empty', '-m', 'a second workflow version');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const other = snapshot();
    pinnedIn.mock.restoreAll();
    const workflowRoot = join(store, commit);
    pinned = { commit, root: workflowRoot, otherRoot: join(store, other), env: { ...env, HC_TERMINAL_ID: 't1',
      FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: workflowRoot, FAKE_LAUNCH_ARGV: JSON.stringify(coordinatedLaunch(workflowRoot)) } };
  }
  return { fixture, reviewerCharter, supplementalCharter, root, cwd, sqliteHome, codexHome, nativeRollout, worklog, receiptPath, gitExecutable, git,
    hookPath, entrypointPath, adapterPath, reviewerPath, command, terminals, launches, codexInvocations, env, pinned };
}

// Shared by the direct preflight subprocess scripts, which bind `parse`, `longRealpath` and `rmSync` before it. The live
// record's launch words are a hand-started session's unless FAKE_LAUNCH_ARGV holds a coordinated job's.
const DIRECT_PREFLIGHT_DOUBLES = `
const binding = { card: 1190, terminalAddress: 't1', terminalCreatedMs: 2000 };
process.env.FAKE_HERDR_LIVE = JSON.stringify({
  address: 't1', state: 'live', created_ms: 2000, labels: {}, argv: JSON.parse(process.env.FAKE_LAUNCH_ARGV ?? '["codex"]'),
  foreground: { name: 'codex', pid: process.pid, argv: [process.execPath] },
});
const trustedHook = (sourcePath, command) => ({ source: 'project', sourcePath, eventName: 'preToolUse', matcher: null,
  handlerType: 'command', async: false, command, enabled: true, trustStatus: 'trusted' });
// hooks/list reports the launch profile as the effective configuration, plus the reads a case injects.
const effectiveHookList = ({ cwd, hook, extraReads = [], inheritedSet = {}, inherit = 'none', onList = () => {} }) => async (_program, flags) => {
  onList();
  const profile = 'fabraik_direct_review';
  const { permissions } = parse(flags.find((flag) => flag.startsWith('permissions.' + profile + '=')));
  const filesystem = { glob_scan_max_depth: null, ...permissions[profile].filesystem };
  for (const path of extraReads) filesystem[path] = 'read';
  return {
    config: { shell_environment_policy: { inherit, set: inheritedSet },
      default_permissions: profile, permissions: { [profile]: {
      description: null, extends: null, workspace_roots: null, filesystem,
      network: { enabled: false, proxy_url: null }, credentials: null,
    } } },
    data: [{ cwd, errors: [], hooks: [hook] }],
  };
};
// Off Herdr, hooks/list reports the configuration the launch flags request: each \`-c\` value, the sandbox and approval.
const mergeConfig = (target, source) => {
  for (const [key, value] of Object.entries(source)) {
    const nested = value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object';
    target[key] = nested ? mergeConfig(target[key], value) : value;
  }
  return target;
};
const execHookList = ({ cwd, hook }) => async (_command, flags) => {
  const config = {};
  for (let index = 0; index < flags.length; index++) {
    const value = flags[index + 1];
    if (flags[index] === '-c') mergeConfig(config, parse(value));
    else if (flags[index] === '-s') config.sandbox_mode = value;
    else if (flags[index] === '--ask-for-approval') config.approval_policy = value;
    else continue;
    index++;
  }
  return { config, data: [{ cwd, errors: [], hooks: [hook] }] };
};
// Removes only private folders the runs made directly or deeper under the temporary folder.
const privateTmp = longRealpath('/tmp');
const discardPrivate = (paths) => {
  for (const path of paths) {
    if (typeof path === 'string' && path.startsWith(privateTmp + '/')) rmSync(path, { recursive: true, force: true });
  }
};
`;

// new behaviour: in a Herdr job on Linux both Codex seats launch directly, each in its own Herdr terminal, and each seat's
// profile reads its own private folder and denies its peer's.
test('review pair: a Herdr pair launches both Codex seats with distinct profiles and terminals', { skip: process.platform !== 'linux' }, () => {
  const { fixture, root, cwd, hookPath, command, terminals, launches, codexInvocations, env } = directPreflightFixture('direct-pair');
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectReviewer } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
const made = [];
const roots = [];
try {
  process.exitCode = await main(args, { cwd, output: console, async prepareDirectReviewer(input) {
    made.push(input.stagingRoot);
    roots.push(input.stagingRoot);
    const prepared = await prepareDirectReviewer(input, {
      readBinding: async () => binding,
      listHooks: effectiveHookList({ cwd, hook: trustedHook(sourcePath, command) }),
      listMcp: () => new Map(),
      probeHook: () => true,
    });
    if (prepared.context) {
      made.push(prepared.context.staging);
      writeFileSync(join(prepared.context.inputs, ${JSON.stringify(DIRECT_SEAT_MARKER)}), String(input.seat), { mode: 0o600 });
    }
    return prepared;
  } });
  console.log('STAGING-ROOTS ' + JSON.stringify(roots.map((root) => [root, existsSync(root)])));
} finally {
  discardPrivate(made);
}
`;
  const run = (attempt, ...more) => {
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
      '--issue', '1190', '--attempt', attempt, '--plan', fixture.plan, '--pending', 'the full suite', '--settled', 'none', '--evidence', 'none', ...more], {
      cwd, encoding: 'utf8', env,
    });
    assert.ifError(result.error);
    const observed = { launches: launches(), codexInvocations: codexInvocations(), output: result.stdout + result.stderr,
      stagingRoots: JSON.parse(/^STAGING-ROOTS (.*)$/m.exec(result.stdout)?.[1] ?? 'null') };
    rmSync(terminals, { recursive: true });
    mkdirSync(terminals);
    return observed;
  };

  // Preservation: a selected primary alone still launches directly, once.
  const primaryOnly = run('primary-only', '--seats', 'primary');
  assert.equal(primaryOnly.launches.length, 1, primaryOnly.output);
  assert.deepEqual(primaryOnly.codexInvocations, [], primaryOnly.output);

  const pair = run('pair');
  assert.deepEqual(pair.codexInvocations, [], `no seat may fall back to a named Codex launch\n${pair.output}`);
  assert.equal(pair.launches.length, 2, `both Codex seats must launch in Herdr terminals\n${pair.output}`);
  assert.deepEqual(pair.launches.map(({ markers }) => JSON.stringify(markers)).sort(), [
    { read: ['reviewer'], deny: ['reviewer-supplemental'] },
    { read: ['reviewer-supplemental'], deny: ['reviewer'] },
  ].map((markers) => JSON.stringify(markers)).sort(), 'each seat reads its own folder and denies its peer\'s');
  const [first, second] = pair.launches;
  assert.notEqual(first.name, second.name, 'the two seats need distinct terminal names');
  // The attempt staging root is discarded once `main` returns.
  for (const { stagingRoots } of [primaryOnly, pair]) {
    assert.equal(new Set(stagingRoots?.map(([root]) => root)).size, 1, 'main must hand every seat the one attempt staging root');
    assert.ok(stagingRoots.every(([, exists]) => !exists), `the attempt staging root must be gone after main returns: ${stagingRoots}`);
  }
});

// new behaviour: card #352 repair: the light seat shares reviewer-supplemental's role, so its staging folder follows its
// own seat folder, and each of the three seats denies both others' folders.
test("review-pair: on the Herdr-direct route the light seat stages in its own folder, denied its peers' folders, and all three seats launch", { skip: process.platform !== 'linux' }, () => {
  const { fixture, root, cwd, hookPath, command, launches, env } = directPreflightFixture('direct-light');
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  // Each seat's marker names its folder under the staging root, so a launch's markers show the folders its profile
  // reads and denies.
  const evaluate = `
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectReviewer } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
const made = [];
const staged = [];
try {
  process.exitCode = await main(args, { cwd, output: console, async prepareDirectReviewer(input) {
    made.push(input.stagingRoot);
    const prepared = await prepareDirectReviewer(input, {
      readBinding: async () => binding,
      listHooks: effectiveHookList({ cwd, hook: trustedHook(sourcePath, command) }),
      listMcp: () => new Map(),
      probeHook: () => true,
    });
    if (prepared.context) {
      made.push(prepared.context.staging);
      const folder = relative(input.stagingRoot, prepared.context.staging);
      staged.push([folder, dirname(prepared.context.staging) === input.stagingRoot]);
      writeFileSync(join(prepared.context.inputs, ${JSON.stringify(DIRECT_SEAT_MARKER)}), folder, { mode: 0o600 });
    }
    return prepared;
  } });
  console.log('STAGED ' + JSON.stringify(staged));
} finally {
  discardPrivate(made);
}
`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
    '--issue', '1190', '--attempt', 'light', '--plan', fixture.plan, '--pending', 'the full suite', '--settled', 'none',
    '--evidence', 'none', '--writer', 'claude', '--seats', 'both', '--shadow-light'], { cwd, encoding: 'utf8', env });
  assert.ifError(result.error);
  const output = result.stdout + result.stderr;
  const launched = launches();
  assert.equal(launched.length, 3, `all three seats must launch in Herdr terminals\n${output}`);
  const staged = JSON.parse(/^STAGED (.*)$/m.exec(result.stdout)?.[1] ?? 'null');
  assert.deepEqual(staged?.map(([folder]) => folder).sort(), ['light', 'primary', 'supplemental'], output);
  assert.ok(staged.every(([, underRoot]) => underRoot), `each seat stages directly under the staging root: ${JSON.stringify(staged)}`);
  assert.deepEqual(launched.map(({ markers }) => JSON.stringify(markers)).sort(), [
    { read: ['primary'], deny: ['light', 'supplemental'] },
    { read: ['supplemental'], deny: ['light', 'primary'] },
    { read: ['light'], deny: ['primary', 'supplemental'] },
  ].map((markers) => JSON.stringify(markers)).sort(), "each seat reads its own folder and denies both peers'");
});

// new behaviour: direct preflight admits installed reviewer settings, a verified hook entrypoint and disabled connectors,
// and freezes the job receipts inside the review sandbox.
test('review pair: real preflight requires trusted hooks and disabled connectors', { skip: process.platform !== 'linux' }, async (t) => {
  const { fixture, reviewerCharter, root, cwd, sqliteHome, codexHome, nativeRollout, worklog, receiptPath, gitExecutable, git,
    hookPath, entrypointPath, adapterPath, reviewerPath, command, launches, codexInvocations, env } = directPreflightFixture('direct-preflight');
  const nestedSqliteHome = join(cwd, 'native-sqlite');
  const foreignReadable = join(dirname(root), 'foreign-readable');
  const committedReviewer = git('show', `HEAD:${reviewerPath}`);
  for (const checkout of [root, cwd]) assert.deepEqual(readFileSync(join(checkout, reviewerPath)), committedReviewer);
  const receiptBytes = readFileSync(receiptPath);
  const worklogNote = 'Synthetic coordination note.';
  const reasonsMarker = 'synthetic-disposable-reasons-marker';
  const credentialValue = 'synthetic-review-credential-value';
  writeFileSync(receiptPath, Buffer.concat([
    Buffer.from(`# Synthetic worklog\n\n${worklogNote}\n\n`),
    receiptBytes,
    Buffer.from(`  reasons: \`${JSON.stringify([['ERR_ASSERTION', reasonsMarker]])}\`\n\nSynthetic settled notes.\n`),
  ]));
  mkdirSync(foreignReadable);
  mkdirSync(nestedSqliteHome);
  copyFileSync(join(sqliteHome, 'state_5.sqlite'), join(nestedSqliteHome, 'state_5.sqlite'));
  // Excluded so the pair run below still sees a clean job tree.
  writeFileSync(join(root, '.git', 'info', 'exclude'), 'native-sqlite/\n');

  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const fs = require('node:fs');
const sqlite = require('node:sqlite');
const nestedSqliteHome = ${JSON.stringify(nestedSqliteHome)};
const nativeRollout = ${JSON.stringify(nativeRollout)};
const codexHome = process.env.CODEX_HOME;
const sqliteHome = process.env.CODEX_SQLITE_HOME;
const indexPaths = [codexHome, sqliteHome, nestedSqliteHome].map((home) => join(home, 'state_5.sqlite'));
const nativeOpens = [];
sqlite.DatabaseSync = class extends sqlite.DatabaseSync {
  constructor(path, ...args) {
    if (indexPaths.includes(path)) nativeOpens.push(path);
    super(path, ...args);
  }
};
for (const method of ['openSync', 'readFileSync']) {
  const original = fs[method];
  fs[method] = (path, ...args) => {
    if (path === nativeRollout || indexPaths.includes(path)) nativeOpens.push(path);
    return original(path, ...args);
  };
}
syncBuiltinESMExports();
const { main, prepareDirectReviewer } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const git = (...args) => execFileSync(${JSON.stringify(gitExecutable)}, ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
  '-c', 'commit.gpgsign=false', ...args], { cwd: ${JSON.stringify(root)} });
const hookPath = ${JSON.stringify(hookPath)};
const [cwd, sourcePath, jobHooksPath, command, receiptPath, integrationEntrypoint, jobEntrypoint, integrationAdapter, jobAdapter,
  foreignReadable, integrationReviewer, jobReviewer] = process.argv.slice(1);
const trustedHooks = readFileSync(sourcePath);
const trustedEntrypoint = readFileSync(integrationEntrypoint);
const trustedAdapter = readFileSync(integrationAdapter);
const trustedReviewer = readFileSync(integrationReviewer);
const agentPaths = (seatName) => [integrationReviewer, jobReviewer].map((path) => join(path, '..', seatName + '.toml'));
const trustedSupplemental = readFileSync(agentPaths('reviewer-supplemental')[0]);
const commitAgent = (seatName, message) => {
  git('add', '.codex/agents/' + seatName + '.toml');
  git('commit', '-q', '-m', message);
};
const hook = trustedHook(sourcePath, command);

// A bound Herdr seat whose preflight refuses an extra read is run through the pair command before any case below
// changes the fixture.
const pairOutput = [];
const pairStaging = [];
let pairExit;
try {
  pairExit = await main(${JSON.stringify(['--issue', '1190', '--attempt', 'extra-read', '--plan', fixture.plan,
    '--pending', 'the full suite', '--settled', 'none', '--evidence', 'none', '--seats', 'primary'])}, {
    cwd, output: { log: (line) => pairOutput.push(line), error: (line) => pairOutput.push(line) },
    async prepareDirectReviewer(pairInput) {
      pairStaging.push(pairInput.stagingRoot);
      const prepared = await prepareDirectReviewer(pairInput, {
        readBinding: async () => binding,
        listHooks: effectiveHookList({ cwd, hook, extraReads: [foreignReadable] }),
        listMcp: () => new Map(),
        probeHook: () => true,
      });
      pairStaging.push(prepared.context?.staging);
      return prepared;
    },
  });
} finally {
  discardPrivate(pairStaging);
}

const stagingRoot = mkdtempSync(join(longRealpath('/tmp'), 'fabraik-direct-review-test-'));
const input = { cwd, issue: '1190', seat: 'reviewer', requested: { model: 'gpt-6.2-sol', effort: 'high' }, stagingRoot };
const outcomes = [];
const cases = [
  {}, { hookChanges: { enabled: false } }, { hookChanges: { trustStatus: 'untrusted' } }, { stillEnabled: true },
  { settings: { model: 'gpt-6.1-terra' } }, { settings: { effort: 'medium' } },
  { entrypoint: 'absent' }, { entrypoint: 'stale' }, { extraRead: true }, { staleAdapter: true },
  { inheritedSet: { FAKE_REVIEW_ONLY_CREDENTIAL: ${JSON.stringify(credentialValue)} } }, { executableHook: false },
  { missingFailurePolicy: true }, { editedCharter: true }, { nestedSqlite: true }, { nativeRead: true },
  { sharedHome: true },
  { inheritedSet: { npm_config_ignore_scripts: 'true' } },
  { inheritedSet: { npm_config_ignore_scripts: 'true', PATH: '/tmp' } },
  { inheritedSet: { npm_config_ignore_scripts: 'false' } },
  { inheritedSet: { npm_config_ignore_scripts: true } },
  { inheritedSet: { NPM_CONFIG_IGNORE_SCRIPTS: 'true' } },
  { inheritedSet: { npm_config_ignore_scripts: 'true' }, inherit: 'all' },
  { missingReceipt: true }, { renamedSupplemental: true }, { unknownSeat: true }, { mispairedSeat: true },
];
for (const { hookChanges = {}, stillEnabled = false, settings, missingReceipt, entrypoint, extraRead, staleAdapter,
  inheritedSet = {}, inherit, executableHook = true, missingFailurePolicy, editedCharter, nestedSqlite, nativeRead, sharedHome, renamedSupplemental, unknownSeat, mispairedSeat } of cases) {
  if (missingReceipt) rmSync(receiptPath);
  if (entrypoint === 'absent') rmSync(integrationEntrypoint);
  if (entrypoint === 'stale') {
    for (const path of [integrationEntrypoint, jobEntrypoint]) writeFileSync(path, '// stale synthetic entrypoint\\n');
  }
  if (staleAdapter) {
    for (const path of [integrationAdapter, jobAdapter]) writeFileSync(path, '// stale synthetic adapter\\n');
  }
  const inventories = [];
  const hookProbes = [];
  let hookLists = 0;
  let context;
  nativeOpens.length = 0;
  try {
    if (nestedSqlite) process.env.CODEX_SQLITE_HOME = nestedSqliteHome;
    if (sharedHome) delete process.env.CODEX_SQLITE_HOME;
    if (editedCharter) {
      const editedReviewer = trustedReviewer.toString().replace(${JSON.stringify(reviewerCharter)}, 'Edited synthetic reviewer charter.');
      for (const path of [integrationReviewer, jobReviewer]) writeFileSync(path, editedReviewer);
    }
    if (renamedSupplemental) {
      // Committed, so only the seat-name check can refuse it.
      for (const path of agentPaths('reviewer-supplemental')) {
        writeFileSync(path, trustedSupplemental.toString().replace('name = "reviewer-supplemental"', 'name = "reviewer"'));
      }
      commitAgent('reviewer-supplemental', 'rename the supplemental seat in fixture');
    }
    if (unknownSeat) {
      for (const path of agentPaths('reviewer-extra')) {
        writeFileSync(path, trustedSupplemental.toString().replace('name = "reviewer-supplemental"', 'name = "reviewer-extra"'));
      }
      commitAgent('reviewer-extra', 'add an unknown seat charter in fixture');
    }
    if (missingFailurePolicy) {
      const config = JSON.parse(trustedHooks.toString());
      delete config.hooks.PreToolUse[0].hooks[0].onFailure;
      for (const path of [sourcePath, jobHooksPath]) writeFileSync(path, JSON.stringify(config));
      git('add', hookPath);
      git('commit', '-q', '-m', 'omit native hook failure policy in fixture');
    }
    const seat = renamedSupplemental ? 'reviewer-supplemental' : unknownSeat ? 'reviewer-extra' : input.seat;
    const prepared = await prepareDirectReviewer({ ...input, seat, dir: renamedSupplemental ? 'supplemental' : mispairedSeat ? 'light' : 'primary',
      requested: { ...input.requested, ...settings } }, {
      readBinding: async () => binding,
      listHooks: effectiveHookList({ cwd, hook: { ...hook, ...hookChanges }, inheritedSet, inherit, onList: () => hookLists++,
        extraReads: [...(extraRead ? [foreignReadable] : []), ...(nativeRead ? [codexHome] : [])] }),
      listMcp(_program, flags) {
        inventories.push([...flags]);
        return new Map([['fixture-connector', inventories.length === 1 || stillEnabled]]);
      },
      probeHook(options) {
        hookProbes.push({ cwd: options.cwd, hasPath: Boolean(options.env.PATH), hookLists });
        return executableHook;
      },
    });
    const { cause } = prepared;
    context = prepared.context;
    const snapshot = context && join(context.inputs, 'execution-receipts.md');
    outcomes.push({
      cause, admitted: context !== null, inventories, hookLists, hookProbes, nativeOpens: [...nativeOpens], inputs: context?.inputs,
      staging: context?.staging, permissionEntries: context?.permissionProfile.file_system.entries,
      snapshot: snapshot && existsSync(snapshot) && lstatSync(snapshot).isFile()
        ? readFileSync(snapshot).toString('base64') : null,
    });
  } finally {
    if (nestedSqlite || sharedHome) process.env.CODEX_SQLITE_HOME = sqliteHome;
    if (editedCharter) {
      for (const path of [integrationReviewer, jobReviewer]) writeFileSync(path, trustedReviewer);
    }
    if (renamedSupplemental) {
      for (const path of agentPaths('reviewer-supplemental')) writeFileSync(path, trustedSupplemental);
      commitAgent('reviewer-supplemental', 'restore the supplemental seat in fixture');
    }
    if (missingFailurePolicy) {
      for (const path of [sourcePath, jobHooksPath]) writeFileSync(path, trustedHooks);
      git('add', hookPath);
      git('commit', '-q', '-m', 'restore native hook failure policy in fixture');
    }
    if (context) rmSync(context.staging, { recursive: true, force: true });
    if (entrypoint) {
      for (const path of [integrationEntrypoint, jobEntrypoint]) writeFileSync(path, trustedEntrypoint);
    }
    if (staleAdapter) {
      for (const path of [integrationAdapter, jobAdapter]) writeFileSync(path, trustedAdapter);
    }
  }
}
rmSync(stagingRoot, { recursive: true, force: true });
console.log(JSON.stringify({ outcomes, pair: { exitCode: pairExit, output: pairOutput } }));
`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd,
    join(root, hookPath), join(cwd, hookPath), command, receiptPath, join(root, entrypointPath), join(cwd, entrypointPath),
    join(root, adapterPath), join(cwd, adapterPath), foreignReadable, join(root, reviewerPath), join(cwd, reviewerPath)], {
    cwd, encoding: 'utf8', env,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const { outcomes, pair } = JSON.parse(result.stdout);
  const [accepted, disabled, untrusted, enabledConnector, wrongModel, wrongEffort, absentEntrypoint, staleEntrypoint,
    extraPermission, staleAdapter, inheritedEnvironment, failedProbe, missingFailurePolicy, editedCharter, nestedSqlite,
    nativePermission, sharedHome,
    npmIgnoreScripts, npmBesideOther, npmFalse, npmBoolean, npmUppercase, npmInheritAll,
    missingReceipt, renamedSupplemental, unknownSeat, mispairedSeat] = outcomes;
  assert.equal(accepted.cause, null, `Trusted enabled hook with disabled connectors was refused: ${accepted.cause}`);
  assert.equal(accepted.admitted, true);
  const disableArgument = 'mcp_servers={"fixture-connector"={enabled=false}}';
  assert.equal(accepted.inventories.length, 2);
  const [initial, recheck] = accepted.inventories;
  assert.ok(!initial.includes(disableArgument));
  const overrideIndex = recheck.indexOf(disableArgument);
  assert.ok(overrideIndex > 0, 'recheck must disable the discovered connector');
  assert.equal(recheck[overrideIndex - 1], '-c');
  const hookRefusal = 'the installed standalone reviewer hook is missing, untrusted, or unsupported for this checkout';
  assert.deepEqual({ cause: disabled.cause, admitted: disabled.admitted }, { cause: hookRefusal, admitted: false });
  assert.deepEqual({ cause: untrusted.cause, admitted: untrusted.admitted }, { cause: hookRefusal, admitted: false });
  assert.deepEqual({ cause: enabledConnector.cause, admitted: enabledConnector.admitted }, {
    cause: 'the native Codex MCP configuration could not be verified disabled', admitted: false,
  });

  await t.test('freezes the exact job receipts in the private reviewer inputs', () => {
    const snapshot = Buffer.from(accepted.snapshot, 'base64');
    assert.ok(snapshot.equals(receiptBytes), 'execution-receipts.md must contain exactly the same-job receipt bytes');
  });
  await t.test('keeps worklog prose and receipt reasons out of the snapshot', () => {
    const snapshot = Buffer.from(accepted.snapshot, 'base64');
    assert.deepEqual([snapshot.includes(worklogNote), snapshot.includes(reasonsMarker)], [false, false]);
  });
  await t.test('refuses an effective shell policy that sets an inherited credential', () => {
    assert.ok(!(result.stdout + result.stderr).includes(credentialValue), 'the synthetic credential must stay out of diagnostics');
    assert.equal(inheritedEnvironment.admitted, false, 'an effective shell policy with a set value must refuse before launch');
    assert.match(inheritedEnvironment.cause ?? '', /\beffective\b.*\bshell\b.*\bpolicy\b/i);
    assert.deepEqual(inheritedEnvironment.hookProbes, []);
  });
  // new behaviour
  await t.test('434 ANTI-REGRESSION: the direct reviewer admits an effective shell policy whose only set is npm_config_ignore_scripts = "true", and refuses any other set', () => {
    assert.equal(npmIgnoreScripts.cause, null);
    assert.equal(npmIgnoreScripts.admitted, true);
    for (const refused of [npmBesideOther, npmFalse, npmBoolean, npmUppercase, npmInheritAll]) {
      assert.equal(refused.admitted, false);
      assert.match(refused.cause ?? '', /\beffective\b.*\bshell\b.*\bpolicy\b/i);
      assert.deepEqual(refused.hookProbes, []);
    }
  });
  await t.test('requires an executable hook after verifying the profile and hook trust', () => {
    assert.equal(failedProbe.admitted, false, 'a trusted but non-executable hook must refuse before launch');
    assert.match(failedProbe.cause ?? '', /\b(?:executable.*hook|hook.*execut\w*)\b/i);
    const expectedProbe = [{ cwd, hasPath: true, hookLists: 1 }];
    assert.deepEqual(accepted.hookProbes, expectedProbe);
    assert.deepEqual(failedProbe.hookProbes, expectedProbe);
    for (const refused of [disabled, untrusted, extraPermission, nativePermission]) assert.deepEqual(refused.hookProbes, []);
  });
  await t.test('keeps the whole worklog and native session storage outside reviewer reads', () => {
    assert.equal(sharedHome.admitted, true, sharedHome.cause);
    for (const [outcome, indexHome] of [[accepted, sqliteHome], [sharedHome, codexHome]]) {
      /** @type {[string, string][]} */
      const nativeDenies = indexHome === codexHome ? [[codexHome, 'deny']] : [[codexHome, 'deny'], [indexHome, 'deny']];
      const pathEntries = outcome.permissionEntries.filter(({ path }) => path.type === 'path');
      const paths = new Map(pathEntries.map(({ path, access }) => [path.path, access]));
      assert.equal(pathEntries.length, paths.size, 'physical paths must appear only once');
      assert.deepEqual(outcome.permissionEntries.filter(({ path }) => path.type !== 'path'), [
        { path: { type: 'special', value: { kind: 'minimal' } }, access: 'read' },
      ]);
      assert.deepEqual(outcome.nativeOpens, [join(indexHome, 'state_5.sqlite')]);
      assert.deepEqual(paths, new Map([
        [cwd, 'read'], [longRealpath(process.execPath), 'read'], [join(root, '.git'), 'read'],
        [outcome.inputs, 'read'], [worklog, 'deny'], ...nativeDenies, [join(dirname(outcome.staging), 'supplemental'), 'deny'],
        [join(dirname(outcome.staging), 'light'), 'deny'],
      ]));
    }
  });
  await t.test('refuses nested native SQLite storage before opening it or requesting inventories', () => {
    assert.deepEqual({ admitted: nestedSqlite.admitted, opens: nestedSqlite.nativeOpens,
      hooks: nestedSqlite.hookLists, connectors: nestedSqlite.inventories.length },
    { admitted: false, opens: [], hooks: 0, connectors: 0 });
    assert.match(nestedSqlite.cause ?? '', /native.*(?:home|storage|index)|SQLite/i);
  });
  for (const [setting, outcome] of [['model', wrongModel], ['effort', wrongEffort]]) {
    await t.test(`refuses a different reviewer ${setting} before native lists`, () => {
      assert.deepEqual({ admitted: outcome.admitted, hooks: outcome.hookLists, connectors: outcome.inventories.length },
        { admitted: false, hooks: 0, connectors: 0 });
      assert.ok(outcome.cause?.trim(), `refusing the reviewer ${setting} must carry a cause`);
    });
  }
  await t.test('refuses when the same-job execution receipt is missing', () => {
    assert.equal(missingReceipt.admitted, false, 'a missing same-job receipt must not prepare a direct reviewer');
    assert.ok(missingReceipt.cause?.trim(), 'refusing the missing receipt must carry a cause');
  });
  for (const [witness, outcome] of [['absent', absentEntrypoint], ['stale in both checkouts', staleEntrypoint]]) {
    await t.test(`refuses the hook entrypoint when ${witness}`, () => {
      assert.equal(outcome.admitted, false, `direct preflight admitted a hook entrypoint that is ${witness}`);
      assert.match(outcome.cause ?? '', /hook|handoff|entrypoint/i);
    });
  }
  await t.test('refuses an extra readable directory in the effective permission profile', () => {
    assert.equal(extraPermission.admitted, false, 'the effective standalone reviewer profile admitted an extra read');
    assert.match(extraPermission.cause ?? '', /permissions?|profile/i);
    assert.equal(nativePermission.admitted, false, 'the effective standalone reviewer profile admitted native storage reads');
    assert.equal(nativePermission.cause, extraPermission.cause);
    const pairOutcome = savedOutcome({ out: join(worklog, 'job', '1190-cross-review', 'extra-read') }, 'primary');
    assert.deepEqual({ exitCode: pair.exitCode, valid: pairOutcome.valid, cause: pairOutcome.cause,
      transport: pairOutcome.transport, nativeVerification: pairOutcome.nativeVerification,
      herdrLaunches: launches(), codexInvocations: codexInvocations() },
    { exitCode: 1, valid: false, cause: extraPermission.cause, transport: 'herdr-direct', nativeVerification: 'not-run',
      herdrLaunches: [], codexInvocations: [] },
    `a bound Herdr seat whose preflight fails stays owed with its cause, never downgraded\n${pair.output.join('\n')}`);
  });
  await t.test('refuses matching stale standalone adapters before native inventories', () => {
    assert.deepEqual({ admitted: staleAdapter.admitted, hooks: staleAdapter.hookLists, connectors: staleAdapter.inventories.length },
      { admitted: false, hooks: 0, connectors: 0 }, 'matching adapter copies must still match the installed commit');
    assert.match(staleAdapter.cause ?? '', /adapter|install/i);
  });
  await t.test('refuses matching uncommitted reviewer charters before native inventories', () => {
    assert.deepEqual({ admitted: editedCharter.admitted, hooks: editedCharter.hookLists, connectors: editedCharter.inventories.length },
      { admitted: false, hooks: 0, connectors: 0 }, 'matching reviewer charters must still match the integration commit');
    assert.match(editedCharter.cause ?? '', /\bcharter\b/i);
  });
  await t.test('refuses a seat charter whose name is not the seat before native inventories', () => {
    assert.deepEqual({ admitted: renamedSupplemental.admitted, hooks: renamedSupplemental.hookLists,
      connectors: renamedSupplemental.inventories.length }, { admitted: false, hooks: 0, connectors: 0 });
    assert.equal(renamedSupplemental.cause, 'the installed integration hook or reviewer charter differs or cannot be read');
    assert.deepEqual(launches(), []);
  });
  await t.test('refuses a seat that is not one of the reviewer seats with the charter cause', () => {
    assert.deepEqual({ admitted: unknownSeat.admitted, hooks: unknownSeat.hookLists, connectors: unknownSeat.inventories.length },
      { admitted: false, hooks: 0, connectors: 0 });
    assert.equal(unknownSeat.cause, 'the installed integration hook or reviewer charter differs or cannot be read');
  });
  await t.test('refuses a reviewer seat paired with another seat\'s folder with the charter cause', () => {
    assert.deepEqual({ admitted: mispairedSeat.admitted, hooks: mispairedSeat.hookLists, connectors: mispairedSeat.inventories.length },
      { admitted: false, hooks: 0, connectors: 0 });
    assert.equal(mispairedSeat.cause, 'the installed integration hook or reviewer charter differs or cannot be read');
  });
  await t.test('refuses a trusted hook with no native failure policy before probing it', () => {
    const { admitted, cause, hookProbes } = missingFailurePolicy;
    assert.deepEqual({ admitted, hookProbes }, { admitted: false, hookProbes: [] });
    assert.ok([hookRefusal, 'the installed integration hook or reviewer charter differs or cannot be read'].includes(cause),
      `refusing the hook without a native failure policy must carry a hook diagnostic, got ${cause}`);
  });
});

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// A direct-exec `codex` double: it records each invocation and, for `exec`, writes the native records Codex 0.174.0
// writes, derived only from the arguments it received. Only an explicit `-s read-only` records the read-only sandbox,
// so a launch without it leaves a record the direct-exec verifier refuses. FAKE_NON_EXPLORER_MODEL names the seat model
// whose one child is not an explorer.
const fakeDirectExecCodex = (log) => `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd(), direct: process.env.FABRAIK_CODEX_DIRECT_REVIEWER ?? null,
  sqliteHome: process.env.CODEX_SQLITE_HOME ?? null, workflowRoot: process.env.FABRAIK_REVIEW_WORKFLOW_ROOT ?? null,
  identity: ${JSON.stringify(JOB_IDENTITY_NAMES)}.filter((name) => process.env[name] !== undefined),
  seat: process.env.FABRAIK_SEAT_ROLE ?? null,
  foreign: ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].filter((name) => process.env[name] !== undefined) }) + '\\n');
if (!args.includes('exec')) process.exit(1);
if (process.env.FAKE_EXEC_EXITS) process.exit(Number(process.env.FAKE_EXEC_EXITS));
const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
// Each seat marks its start, and the primary exits 9 unless the light shadow starts while the primary still runs.
if (process.env.FAKE_AWAIT_LIGHT) {
  const seatDir = path.basename(path.dirname(option('-o')));
  const mark = (name) => path.join(process.env.FAKE_MARKS, name + '.started');
  fs.writeFileSync(mark(seatDir), '');
  const end = Date.now() + 8000;
  while (seatDir === 'primary' && !fs.existsSync(mark('light'))) {
    if (Date.now() > end) process.exit(9);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
}
const config = {};
args.forEach((arg, index) => {
  if (args[index - 1] === '-c') Object.assign(config, parse(arg));
});
// Codex resolves \`-C\` against its own working folder.
const cwd = path.resolve(option('-C') ?? '.');
const readOnly = option('-s') === 'read-only';
const approval = option('--ask-for-approval') ?? 'on-request';
const permissionProfile = { type: 'managed', file_system: { type: 'restricted', entries: [
  { path: { type: 'special', value: { kind: 'root' } }, access: readOnly ? 'read' : 'write' }] }, network: 'restricted' };
const sandboxPolicy = readOnly ? { type: 'read-only' } : { type: 'workspace-write', writable_roots: [cwd], network_access: false };
const activeProfile = config.default_permissions ? { id: config.default_permissions } : undefined;
const { model, model_reasoning_effort: effort, developer_instructions: charter } = config;
const prompt = fs.readFileSync(0, 'utf8');
const now = new Date();
const epochHex = now.getTime().toString(16).padStart(12, '0');
const nativeId = () => epochHex.slice(0, 8) + '-' + epochHex.slice(8) + '-7000-8000-' + randomBytes(6).toString('hex');
const [threadId, childId, turnId] = [nativeId(), nativeId(), nativeId()];
const pad = (part) => String(part).padStart(2, '0');
const day = [String(now.getFullYear()), pad(now.getMonth() + 1), pad(now.getDate())];
const second = day.join('-') + 'T' + [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('-');
const sessionDir = path.join(process.env.CODEX_HOME, 'sessions', ...day);
fs.mkdirSync(sessionDir, { recursive: true });
const rolloutPath = (id) => path.join(sessionDir, 'rollout-' + second + '-' + id + '.jsonl');
const timestamp = now.toISOString();
const record = (type, payload) => JSON.stringify({ timestamp, type, payload });
const message = (role, type, text) => record('response_item', { type: 'message', role, content: [{ type, text }] });
const childRole = process.env.FAKE_NON_EXPLORER_MODEL === model ? 'worker' : 'explorer';
const childPath = '/root/explore_scope';
const final = JSON.stringify({ findings: [], dismissed: [], failure_trace: 'traced ' + model }) + '\\n\\n' + ${JSON.stringify(DONE)};
fs.writeFileSync(rolloutPath(childId), [
  record('session_meta', { id: childId, timestamp, cwd, source: { subagent: { thread_spawn: {
    parent_thread_id: threadId, depth: 1, agent_path: childPath, agent_nickname: 'Fixture', agent_role: childRole } } } }),
  message('assistant', 'output_text', 'Synthetic explorer findings.'),
].join('\\n') + '\\n');
fs.writeFileSync(rolloutPath(threadId), [
  record('session_meta', { id: threadId, timestamp, cwd, source: 'exec' }),
  record('event_msg', { type: 'task_started', turn_id: turnId }),
  record('turn_context', { turn_id: turnId, cwd, model, effort, approval_policy: approval, sandbox_policy: sandboxPolicy,
    permission_profile: permissionProfile, active_permission_profile: activeProfile, multi_agent_version: 'v2' }),
  record('event_msg', { type: 'thread_settings_applied', thread_id: threadId, thread_settings: { model,
    model_provider_id: 'openai', service_tier: null, approval_policy: approval, approvals_reviewer: 'user',
    requested_approvals_reviewer: 'user', permission_profile: permissionProfile, active_permission_profile: activeProfile,
    cwd, runtime_workspace_roots: [cwd], collaboration_mode: null, disabled_plugin_ids: [], reasoning_effort: effort } }),
  message('developer', 'input_text', 'Synthetic runtime instructions.'),
  ...(charter === undefined ? [] : [message('developer', 'input_text', charter)]),
  message('user', 'input_text', prompt),
  record('response_item', { type: 'function_call', name: 'spawn_agent', namespace: 'collaboration', call_id: 'call_explore',
    arguments: JSON.stringify({ task_name: 'explore_scope', agent_type: childRole, fork_turns: 'none',
      message: ${JSON.stringify(fernetToken)} }) }),
  record('response_item', { type: 'function_call_output', call_id: 'call_explore', output: JSON.stringify({ task_name: childPath }) }),
  message('assistant', 'output_text', final),
  record('event_msg', { type: 'task_complete', turn_id: turnId, last_agent_message: final }),
].join('\\n') + '\\n');
const sqliteHome = config.sqlite_home ?? process.env.CODEX_SQLITE_HOME ?? process.env.CODEX_HOME;
fs.mkdirSync(sqliteHome, { recursive: true });
const index = new DatabaseSync(path.join(sqliteHome, 'state_5.sqlite'), { timeout: 5000 });
try {
  index.exec('BEGIN IMMEDIATE;'
    + 'CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT, agent_role TEXT);'
    + ${JSON.stringify(`${spawnEdgesTable.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS')};`)});
  const addThread = index.prepare('INSERT INTO threads (id, rollout_path, agent_path, agent_role) VALUES (?, ?, ?, ?)');
  addThread.run(threadId, rolloutPath(threadId), null, null);
  addThread.run(childId, rolloutPath(childId), childPath, childRole);
  index.prepare('INSERT INTO thread_spawn_edges (parent_thread_id, child_thread_id, status) VALUES (?, ?, ?)')
    .run(threadId, childId, 'closed');
  index.exec('COMMIT');
} finally {
  index.close();
}
fs.writeFileSync(option('-o'), final + '\\n');
const event = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
event({ type: 'thread.started', thread_id: threadId });
event({ type: 'turn.started' });
event({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: final } });
event({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } });
`;

/**
 * Puts the direct-exec `codex` double on a direct preflight fixture's PATH and gives its native index the columns
 * Codex 0.174.0 gives `threads`, to which the double adds its rows; returns the double's invocation log.
 * @param {ReturnType<typeof directPreflightFixture>} prepared
 */
function useDirectExecCodex({ fixture, sqliteHome }) {
  const codexLog = join(fixture.marks, 'direct-exec-codex.jsonl');
  writeFileSync(join(fixture.bin, 'codex'), fakeDirectExecCodex(codexLog), { mode: 0o755 });
  const nativeDb = new DatabaseSync(join(sqliteHome, 'state_5.sqlite'));
  try {
    nativeDb.exec('DROP TABLE threads; CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT, agent_role TEXT)');
  } finally {
    nativeDb.close();
  }
  return codexLog;
}

// new behaviour: off Herdr both Codex seats run `codex exec` directly under the read-only sandbox with their committed
// charter, both on the physical native SQLite home, and each is proved as a `direct-exec` review bound to the checkout; a
// post-launch refusal fails the pair and launches no named reviewer. No staging root is made off the Herdr route, and a
// Herdr job outside a Herdr terminal is off that route.
test('review pair command: both Codex seats run direct-exec off Herdr', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  /** @param {string} name @param {boolean} herdr */
  const execFixture = (name, herdr) => {
    const prepared = directPreflightFixture(name, { herdr });
    return { ...prepared, codexLog: useDirectExecCodex(prepared) };
  };
  const offHerdr = execFixture('direct-exec-pair', false);
  const { reviewerCharter, supplementalCharter, sqliteHome, cwd } = offHerdr;
  const physicalSqliteHome = longRealpath(sqliteHome);
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  // Each run's private TMPDIR is listed once every seat's preflight has returned, so a staging root made there is seen.
  const evaluate = `
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
const tmpEntries = [];
process.exitCode = await main(args, { cwd, output: console, async prepareDirectExec(input) {
  const prepared = await prepareDirectExec(input, {
    listHooks: execHookList({ cwd, hook: trustedHook(sourcePath, command) }),
    listMcp: () => new Map(),
    runSync: (_file, args) => args.at(-1) === '--version' ? { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' }
      : { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' },
  });
  tmpEntries.push(...readdirSync(tmpdir()));
  // The preflight admitted the command, but it cannot start at launch.
  if (process.env.FAKE_UNSTARTABLE_CODEX && prepared.context) prepared.context.command = { file: '/nonexistent/codex', prefix: [] };
  return prepared;
} });
console.log('TMP-ENTRIES ' + JSON.stringify([...new Set(tmpEntries)].sort()));
`;
  const run = (attempt, extra = {}, { fixture, root, cwd, worklog, hookPath, command, env, codexLog } = offHerdr) => {
    rmSync(codexLog, { force: true });
    const privateTmpdir = join(fixture.marks, `tmp-${attempt}`);
    mkdirSync(privateTmpdir);
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
      '--issue', '1190', '--attempt', attempt, '--plan', fixture.plan, '--pending', 'the full suite', '--settled', 'none', '--evidence', 'none'], {
      cwd, encoding: 'utf8', env: { ...env, TMPDIR: privateTmpdir, ...extra },
    });
    assert.ifError(result.error);
    const invocations = existsSync(codexLog)
      ? readFileSync(codexLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
    return { result, invocations, out: join(worklog, 'job', '1190-cross-review', attempt), output: result.stdout + result.stderr,
      tmpEntries: JSON.parse(/^TMP-ENTRIES (.*)$/m.exec(result.stdout)?.[1] ?? 'null') };
  };
  const pairOf = (args, flag, value) => args.some((arg, index) => arg === flag && args[index + 1] === value);
  const seats = [
    { dir: 'primary', seat: 'reviewer', charter: reviewerCharter, model: 'gpt-6.2-sol', effort: 'high' },
    { dir: 'supplemental', seat: 'reviewer-supplemental', charter: supplementalCharter, model: 'gpt-6.1-terra', effort: 'medium' },
  ];
  const launchOf = (invocations, charter) => invocations.filter(({ args }) =>
    pairOf(args, '-c', `developer_instructions=${JSON.stringify(charter)}`));

  const pair = run('pair');
  assert.equal(pair.invocations.length, 2, `each seat launches codex once, with no named fallback\n${pair.output}`);
  const sqliteHomes = new Set();
  for (const { seat, charter } of seats) {
    const launches = launchOf(pair.invocations, charter);
    assert.equal(launches.length, 1, `${seat} must launch with its committed charter\n${pair.output}`);
    const [{ args, direct, sqliteHome: launchSqliteHome }] = launches;
    const missing = [['-s', 'read-only'], ['--ask-for-approval', 'never'], ['--disable', 'apps'], ['--disable', 'plugins'],
      ['--disable', 'memories'], ['-c', 'shell_environment_policy.inherit="none"'], ['-c', 'agents.max_depth=1'],
      ['-c', 'agents.max_concurrent_threads_per_session=1'],
      ['-c', 'features.multi_agent_v2={enabled=true,max_concurrent_threads_per_session=2}']]
      .filter(([flag, value]) => !pairOf(args, flag, value));
    assert.deepEqual({ missing, exec: args.includes('exec'), named: args.includes('-m'), direct },
      { missing: [], exec: true, named: false, direct: '1' }, `${seat} launch flags: ${JSON.stringify(args)}`);
    const sqliteArgs = args.filter((arg, index) => args[index - 1] === '-c' && arg.startsWith('sqlite_home='));
    assert.equal(sqliteArgs.length, 1, `${seat} must name one SQLite home`);
    const home = JSON.parse(sqliteArgs[0].slice('sqlite_home='.length));
    assert.equal(home, physicalSqliteHome, `${seat} -c sqlite_home must be the physical native SQLite home`);
    assert.equal(launchSqliteHome, physicalSqliteHome, `${seat} CODEX_SQLITE_HOME must be the physical native SQLite home`);
    sqliteHomes.add(home);
  }
  assert.deepEqual([...sqliteHomes], [physicalSqliteHome], 'both seats use the one native SQLite home');
  assert.equal(pair.result.status, 0, pair.output);
  for (const { dir, seat, model, effort } of seats) {
    const seatDir = join(pair.out, dir);
    const saved = (name) => readFileSync(join(seatDir, name));
    const outcome = JSON.parse(saved('outcome.json').toString());
    assert.deepEqual({ runtime: outcome.runtime, transport: outcome.transport, model: outcome.model, effort: outcome.effort,
      exitCode: outcome.exitCode, valid: outcome.valid, cause: outcome.cause, verification: outcome.nativeVerification },
    { runtime: 'codex', transport: 'direct-exec', model, effort, exitCode: 0, valid: true, cause: null, verification: 'verified' }, seat);
    assert.deepEqual(outcome.nativeProof, { version: 2, transport: 'direct-exec', attempt: 'pair', threadId: outcome.threadId,
      role: seat, model, effort, physicalCwd: cwd, reviewSha256: sha256(saved('review.md')),
      promptSha256: sha256(saved('prompt.md')), eventsSha256: sha256(saved('events.jsonl')) }, seat);
    assert.equal(existsSync(join(seatDir, 'terminal.json')), false, `${seat} has no terminal`);
    assert.match(pair.result.stdout, new RegExp(`^${seat}: valid runtime=codex transport=direct-exec thread_id=${outcome.threadId} `, 'm'));
  }

  const refused = run('non-explorer', { FAKE_NON_EXPLORER_MODEL: 'gpt-6.1-terra' });
  const outcomeOf = (dir) => JSON.parse(readFileSync(join(refused.out, dir, 'outcome.json'), 'utf8'));
  const [primary, supplemental] = [outcomeOf('primary'), outcomeOf('supplemental')];
  assert.deepEqual({ status: refused.result.status, launches: refused.invocations.length,
    named: refused.invocations.some(({ args }) => args.includes('-m')),
    primary: [primary.transport, primary.valid], supplemental: [supplemental.transport, supplemental.valid, supplemental.nativeVerification] },
  { status: 1, launches: 2, named: false, primary: ['direct-exec', true], supplemental: ['direct-exec', false, 'refused'] }, refused.output);
  assert.match(supplemental.cause ?? '', /not an explorer/);

  // A seat whose codex never ran, whether it exits at once or cannot start, is not-run, never a refused review.
  for (const [attempt, extra, spawnFailed] of [['exec-exits', { FAKE_EXEC_EXITS: '1' }, false],
    ['exec-unstartable', { FAKE_UNSTARTABLE_CODEX: '1' }, true]]) {
    const unrun = run(attempt, extra);
    for (const { dir, seat } of seats) {
      const outcome = JSON.parse(readFileSync(join(unrun.out, dir, 'outcome.json'), 'utf8'));
      assert.deepEqual({ transport: outcome.transport, valid: outcome.valid, spawnFailed: outcome.spawnError !== null,
        verification: outcome.nativeVerification }, { transport: 'direct-exec', valid: false, spawnFailed, verification: 'not-run' },
      `${attempt} ${seat}\n${unrun.output}`);
    }
  }

  // With Herdr on, only a Linux job inside a Herdr terminal takes the pinned route. Outside every Herdr terminal both seats
  // run direct-exec; inside one, a failed binding read leaves both seats owed and launches nothing.
  const herdrOn = execFixture('direct-exec-herdr-on', true);
  await t.test('a Herdr job outside every Herdr terminal runs both seats direct-exec', () => {
    const unbound = run('herdr-unbound', { ...SEEDED_JOB_IDENTITY, HC_TERMINAL_ID: undefined }, herdrOn);
    assert.equal(unbound.invocations.length, 2, `outside a Herdr terminal each seat runs direct-exec once\n${unbound.output}`);
    assert.equal(unbound.result.status, 0, unbound.output);
    // new behaviour: each seat starts without the job terminal identity it inherits, stamped with its own role.
    assert.deepEqual(seats.map(({ charter }) => launchOf(unbound.invocations, charter).map(({ identity, seat }) => ({ identity, seat }))),
      [[{ identity: [], seat: 'reviewer' }], [{ identity: [], seat: 'reviewer-supplemental' }]], unbound.output);
    for (const { dir, seat } of seats) {
      const outcome = savedOutcome({ out: unbound.out }, dir);
      assert.deepEqual({ transport: outcome.transport, valid: outcome.valid, verification: outcome.nativeVerification },
        { transport: 'direct-exec', valid: true, verification: 'verified' }, `${seat}\n${unbound.output}`);
    }
  });
  // Only a Codex Herdr job, whose binding read needs HC_TERMINAL_ID and CODEX_THREAD_ID, takes the pinned route.
  await t.test('a Claude Herdr job runs both seats direct-exec', () => {
    const claude = run('herdr-claude', { HC_TERMINAL_ID: 't1', CODEX_THREAD_ID: undefined }, herdrOn);
    assert.equal(claude.invocations.length, 2, `a Claude Herdr job runs each seat direct-exec once\n${claude.output}`);
    assert.equal(claude.result.status, 0, claude.output);
    for (const { dir, seat } of seats) {
      const outcome = savedOutcome({ out: claude.out }, dir);
      assert.deepEqual({ transport: outcome.transport, valid: outcome.valid, verification: outcome.nativeVerification },
        { transport: 'direct-exec', valid: true, verification: 'verified' }, `${seat}\n${claude.output}`);
    }
  });
  // The pinned route is Linux-only, so elsewhere a Herdr terminal changes nothing.
  await t.test('a Codex Herdr job whose binding cannot be read leaves both seats owed', {
    skip: process.platform !== 'linux' && 'the pinned route is Linux-only',
  }, () => {
    const bound = run('herdr-bound-unread', { HC_TERMINAL_ID: 't1', CODEX_THREAD_ID: '019f1d1f-06f4-7000-8000-000000000999' }, herdrOn);
    assert.deepEqual({ status: bound.result.status, launches: bound.invocations.length }, { status: 1, launches: 0 },
      `a seat inside a Herdr terminal whose binding cannot be read is never downgraded\n${bound.output}`);
    for (const { dir, seat } of seats) {
      const outcome = savedOutcome({ out: bound.out }, dir);
      assert.deepEqual({ transport: outcome.transport, valid: outcome.valid, verification: outcome.nativeVerification,
        cause: outcome.cause }, { transport: 'herdr-direct', valid: false, verification: 'not-run',
        cause: 'the current Codex Herdr job binding could not be verified' }, `${seat}\n${bound.output}`);
    }
  });

  assert.deepEqual(pair.tmpEntries?.filter((entry) => entry.startsWith('fabraik-direct-review-')), [],
    `direct-exec creates no private staging root off the Herdr route\n${pair.output}`);
});

/**
 * A Home under a path with a space: the direct preflight fixture's integration checkout is the Home root, keeping its
 * committed hook and reviewer seats, with settings that run the Antigravity supplemental and record job history, a
 * GitHub origin, and a committed project list naming the coordinated `proj` and the uncoordinated `side`; fetched main
 * holds those settings. `proj`'s repository carries its own reviewer seats, its clone sits at projects/proj and its job
 * worktree at worktrees/proj/job-1190 on `job/1190`, whose merge base and head are `base` and `head`.
 * @param {string} name @param {import('node:test').TestContext} [pinnedIn] as directPreflightFixture takes it
 */
function homeReviewFixture(name, pinnedIn) {
  const prepared = directPreflightFixture(name, { herdr: false, pinnedIn });
  const home = prepared.root;
  const gitIn = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: cleanEnv() }).trim();
  const project = join(dirname(home), 'project');
  mkdirSync(join(project, '.codex', 'agents'), { recursive: true });
  gitIn(project, 'init', '-q', '-b', 'main');
  for (const seat of ['reviewer.toml', 'reviewer-supplemental.toml']) {
    copyFileSync(join(home, '.codex', 'agents', seat), join(project, '.codex', 'agents', seat));
  }
  writeFileSync(join(project, 'b.txt'), 'project base\n');
  gitIn(project, 'add', '-A');
  gitIn(project, 'commit', '-q', '-m', 'project base');
  const base = gitIn(project, 'rev-parse', 'HEAD');
  gitIn(project, 'checkout', '-q', '-b', 'job-1190');
  writeFileSync(join(project, 'b.txt'), 'project change\n');
  gitIn(project, 'commit', '-q', '-am', 'project change');
  const head = gitIn(project, 'rev-parse', 'HEAD');

  const clone = join(home, 'projects', 'proj');
  const listPath = join(home, '.agents', 'home-projects.json');
  const board = { tracker: 'github', owner: 'example-owner', project: 1 };
  writeFileSync(listPath, JSON.stringify({ projects: [
    { name: 'proj', path: clone, repository: 'example-owner/example-repo', repositoryId: 'R_proj', board, coordinated: true },
    { name: 'side', path: join(home, 'projects', 'side'), repository: 'example-owner/side-repo', repositoryId: 'R_side', board,
      coordinated: false },
  ] }));
  writeFileSync(join(home, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, herdr: false,
    jobHistory: true, supplementalReviewer: { runtime: 'antigravity' } }) + '\n');
  writeFileSync(join(home, '.gitignore'), '.claude/worklog/\nprojects/\nworktrees/\n');
  gitIn(home, 'add', '.gitignore', '.agents');
  gitIn(home, 'commit', '-q', '-m', 'home settings and project list');
  gitIn(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  gitIn(home, 'remote', 'add', 'origin', 'https://github.com/example-owner/example-home.git');
  gitIn(home, 'clone', '-q', project, clone);
  const worktree = join(home, 'worktrees', 'proj', 'job-1190');
  gitIn(clone, 'worktree', 'add', '-q', '-b', 'job/1190', worktree, 'origin/job-1190');
  gitIn(clone, 'remote', 'set-url', 'origin', 'https://github.com/example-owner/example-repo.git');
  return { ...prepared, home, gitIn, project, clone, worktree, listPath, base, head };
}

// new behaviour: card #431's Home route (home-job.md's Cross-family reviewers): from a Home root, `--project <name>`
// freezes the admitted job worktree through `git -C <worktree>` under a Git environment cleared of the foreign
// GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE it inherits, starts the direct-exec Codex primary and the Antigravity
// supplemental at the Home root with reads granted only through `git -C <worktree>`, writes the attempt under the Home's
// worklog and no job history; a Codex seat whose preflight refuses stays owed and never falls back to the named launcher.
test('ANTI-REGRESSION: review pair command: --project from a Home root reviews the job worktree through git -C and launches direct-exec Codex and Antigravity at the Home root', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  const prepared = homeReviewFixture('home pair');
  const { fixture, home, gitIn, clone, worktree, command, env, base, head } = prepared;
  const codexLog = useDirectExecCodex(prepared);
  installFakeAgy(fixture);
  // A `git` ahead on PATH records each call's arguments, folder and inherited selection variables, then runs real git.
  const gitLog = join(fixture.marks, 'git-calls.jsonl');
  rmSync(join(fixture.bin, 'git'));
  writeFileSync(join(fixture.bin, 'git'), `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(gitLog)}, JSON.stringify({ args, cwd: process.cwd(), ppid: process.ppid,
  foreign: ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].filter((name) => process.env[name] !== undefined) }) + '\\n');
process.exit(spawnSync(${JSON.stringify(prepared.gitExecutable)}, args, { stdio: 'inherit' }).status ?? 1);
`, { mode: 0o755 });
  // The repository the inherited variables select, with a GitHub origin, so a read under them gives other commits.
  const decoy = join(dirname(home), 'decoy');
  mkdirSync(decoy);
  gitIn(decoy, 'init', '-q', '-b', 'main');
  gitIn(decoy, 'commit', '-q', '--allow-empty', '-m', 'decoy');
  gitIn(decoy, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  gitIn(decoy, 'remote', 'add', 'origin', 'https://github.com/example-owner/decoy-repo.git');
  const state = join(dirname(home), 'state');
  mkdirSync(state);
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  // FAKE_HOOK_REFUSED makes the installed hook's probe let the call through, so the seat's preflight refuses.
  const evaluate = `
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
// Each hook list and hook probe records which job identity names its environment holds.
const recordPreflight = (kind, env) => appendFileSync(process.env.FAKE_PREFLIGHT_LOG, JSON.stringify({ kind,
  identity: ${JSON.stringify(JOB_IDENTITY_NAMES)}.filter((name) => env[name] !== undefined) }) + '\\n');
process.exitCode = await main(args, { cwd, output: console, prepareDirectExec: (input) => prepareDirectExec(input, {
  listHooks: (hookCommand, flags, options) => {
    recordPreflight('hook list', options.env);
    return execHookList({ cwd, hook: trustedHook(sourcePath, command) })(hookCommand, flags, options);
  },
  listMcp: () => new Map(),
  runSync: (_file, args, options) => {
    if (args.at(-1) === '--version') return { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' };
    recordPreflight('hook probe', options.env);
    return process.env.FAKE_HOOK_REFUSED ? { status: 0, stdout: '', stderr: '' }
      : { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' };
  },
}) });
`;
  const logLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  const preflightLog = join(fixture.marks, 'preflight-calls.jsonl');
  const run = (attempt, extra = {}) => {
    for (const log of [codexLog, gitLog, preflightLog]) rmSync(log, { force: true });
    const marks = join(fixture.marks, attempt);
    mkdirSync(marks);
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', home, join(home, '.codex', 'hooks.json'),
      command, '--project', 'proj', '--issue', '1190', '--attempt', attempt, '--plan', fixture.plan, '--pending', 'the full suite',
      '--settled', 'none', '--evidence', 'none'], {
      cwd: home, encoding: 'utf8', env: { ...env, ...SEEDED_JOB_IDENTITY, FAKE_MARKS: marks, FAKE_SOLO: '1', XDG_STATE_HOME: state,
        FAKE_PREFLIGHT_LOG: preflightLog,
        GIT_DIR: join(decoy, '.git'), GIT_WORK_TREE: decoy, GIT_INDEX_FILE: join(decoy, '.git', 'index'), ...extra },
    });
    assert.ifError(result.error);
    return { result, marks, output: result.stdout + result.stderr, codex: logLines(codexLog), gitCalls: logLines(gitLog),
      preflight: logLines(preflightLog),
      out: join(home, '.claude', 'worklog', 'proj', 'job', '1190-cross-review', attempt) };
  };
  const outcomeOf = (out, dir) => JSON.parse(readFileSync(join(out, dir, 'outcome.json'), 'utf8'));

  const pair = run('a1');
  assert.equal(pair.result.status, 0, pair.output);
  const freezeReads = [['--no-optional-locks', 'status', '--porcelain'], ['branch', '--show-current'],
    ['show-ref', '--verify', '--hash', 'refs/remotes/origin/main'], ['merge-base', base, 'HEAD'], ['rev-parse', 'HEAD'], ['rev-parse', '--path-format=absolute', '--git-common-dir']];
  assert.deepEqual(freezeReads.map((tail) => {
    const runs = pair.gitCalls.filter(({ args, ppid }) => ppid === pair.result.pid
      && JSON.stringify(args) === JSON.stringify(['-C', worktree, ...tail]));
    return { read: tail.join(' '), ran: runs.length > 0, cwds: [...new Set(runs.map(({ cwd }) => cwd))],
      foreign: [...new Set(runs.flatMap(({ foreign }) => foreign))] };
  }), freezeReads.map((tail) => ({ read: tail.join(' '), ran: true, cwds: [home], foreign: [] })), pair.output);

  assert.deepEqual(pair.codex.map(({ args, cwd }) => ({ cwd, chdir: args[args.indexOf('-C') + 1], addDir: args.includes('--add-dir'),
    exec: args.includes('exec') })), [{ cwd: home, chdir: '.', addDir: false, exec: true }], pair.output);
  // new behaviour: the Codex primary starts without the job terminal identity it inherits, stamped with its seat.
  assert.deepEqual(pair.codex.map(({ identity, seat }) => ({ identity, seat })), [{ identity: [], seat: 'reviewer' }], pair.output);
  // new behaviour: the hook list and the hook probe run in that same environment.
  assert.deepEqual([...new Set(pair.preflight.map(({ kind }) => kind))].sort(), ['hook list', 'hook probe'], pair.output);
  assert.deepEqual(pair.preflight.filter(({ identity }) => identity.length > 0), [], pair.output);
  assert.doesNotMatch(pair.result.stdout, /fallback to named/);
  assert.ok(existsSync(join(home, '.claude', 'worklog', 'proj', 'job', '1190-cross-review', 'a1', 'primary')),
    `the attempt is saved under the Home's worklog for the project\n${pair.output}`);
  const [primary, supplemental] = [outcomeOf(pair.out, 'primary'), outcomeOf(pair.out, 'supplemental')];
  assert.deepEqual({ primary: [primary.transport, primary.valid, primary.nativeVerification],
    supplemental: [supplemental.runtime, supplemental.valid] },
  { primary: ['direct-exec', true, 'verified'], supplemental: ['antigravity', true] }, pair.output);
  assert.deepEqual({ physicalCwd: primary.nativeProof.physicalCwd, checkout: primary.nativeProof.checkout },
    { physicalCwd: longRealpath(home), checkout: longRealpath(worktree) }, 'the proof names the Home root and the reviewed worktree');
  const cardRead = JSON.parse(readFileSync(join(fixture.marks, 'gh.txt'), 'utf8').trim().split('\n')[0]);
  assert.equal(cardRead[cardRead.indexOf('--repo') + 1], 'github.com/example-owner/example-repo',
    `the card is read from the project's repository: ${JSON.stringify(cardRead)}`);

  const agy = JSON.parse(readFileSync(join(pair.marks, 'supplemental.call.json'), 'utf8'));
  const allowed = (read) => `command(git -C '${worktree}' ${read})`;
  assert.deepEqual({ cwd: agy.cwd, settings: JSON.parse(agy.args[agy.args.indexOf('--settings') + 1]) }, { cwd: home, settings: {
    permissions: {
      allow: [allowed('diff --no-ext-diff --no-textconv'), allowed('show --no-ext-diff --no-textconv'),
        allowed('log --no-ext-diff --no-textconv'), allowed('status'), allowed('rev-parse'), allowed('merge-base'),
        allowed('ls-files'), allowed('ls-tree'), `read_file(${longRealpath(join(clone, '.git'))})`],
      deny: ['write_file(*)', `read_file(${join(pair.out, 'primary')})`, 'mcp(*)', 'execute_url(*)', 'download_url(*)'],
    },
  } });

  // The frozen-review line job-evidence reads (its FROZEN_PROMPT_RE), followed by the Home sentence with the worktree
  // in POSIX single quotes.
  const frozenReview = /^Review frozen base ([0-9a-f]{40}|[0-9a-f]{64}) and head ([0-9a-f]{40}|[0-9a-f]{64}) for issue #(\d+)\./;
  const quoted = `'${worktree}'`;
  const frozenLine = `Review frozen base ${base} and head ${head} for issue #1190. Read the project worktree only with `
    + `\`git -C ${quoted} diff --no-ext-diff --no-textconv ${base}...${head}\`, \`git -C ${quoted} show --no-ext-diff --no-textconv `
    + `${head}:<path>\` and \`git -C ${quoted} log --no-ext-diff --no-textconv\`; never run, load or open its files directly. `
    + `The project's \`AGENTS.md\`, \`docs/CODING-STANDARDS.md\` and \`docs/TESTING-STRATEGY.md\` at ${head}, read the same way, `
    + 'decide what the change must satisfy.';
  // It follows the enrolment phrase, the security profile line and a blank line.
  const reviewLine = readFileSync(join(pair.out, 'primary', 'prompt.md'), 'utf8').split('\n')[3];
  assert.deepEqual(frozenReview.exec(reviewLine)?.slice(1), [base, head, '1190'], reviewLine);
  assert.equal(reviewLine, frozenLine);
  assert.ok(agy.prompt.split('\n').includes(frozenLine), agy.prompt);

  assert.deepEqual({ status: gitIn(worktree, 'status', '--porcelain'), claude: existsSync(join(worktree, '.claude')) },
    { status: '', claude: false }, 'the reviewed worktree stays clean, with no .claude folder');
  assert.deepEqual(readdirSync(state), [], 'a Home review records no job history');
  assert.doesNotMatch(pair.output, /job history:/);

  const refused = run('a2', { FAKE_HOOK_REFUSED: '1' });
  const owed = outcomeOf(refused.out, 'primary');
  const hookCause = 'the installed direct-exec reviewer hook could not be executed with its expected behavior on a supporting Codex runtime';
  assert.deepEqual({ status: refused.result.status, codexLaunches: refused.codex.length, fallback: /fallback to named/.test(refused.output),
    primary: [owed.transport, owed.valid, owed.nativeVerification, owed.cause],
    causeLogged: refused.result.stdout.split('\n').some((line) =>
      line.startsWith(`reviewer: invalid: ${hookCause} runtime=codex transport=direct-exec `)) },
  { status: 1, codexLaunches: 0, fallback: false, primary: ['direct-exec', false, 'not-run', hookCause], causeLogged: true },
  refused.output);
});

// new behaviour: card #431's review finding: GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE inherited by a --project run
// would point a reviewer's or the hook probe's git reads at another repository, so none of the three reaches the Codex
// launch, the hook probe or the Antigravity launch.
test('ANTI-REGRESSION: review pair command: --project starts its Codex launch, hook probe and Antigravity launch without the inherited GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  const prepared = homeReviewFixture('home git env');
  const { fixture, home, gitIn, command, env } = prepared;
  const codexLog = useDirectExecCodex(prepared);
  installFakeAgy(fixture);
  const decoy = join(dirname(home), 'decoy');
  mkdirSync(decoy);
  gitIn(decoy, 'init', '-q', '-b', 'main');
  const probeLog = join(fixture.marks, 'probe-calls.jsonl');
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  // The Home route test's runner, keeping its frozen contract unchanged, with a runSync double that also records which
  // of the three variables reach the hook probe.
  const evaluate = `
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
process.exitCode = await main(args, { cwd, output: console, prepareDirectExec: (input) => prepareDirectExec(input, {
  listHooks: execHookList({ cwd, hook: trustedHook(sourcePath, command) }),
  listMcp: () => new Map(),
  runSync: (file, args, options) => {
    if (file === '/bin/sh') appendFileSync(${JSON.stringify(probeLog)}, JSON.stringify(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']
      .filter((name) => options.env[name] !== undefined)) + '\\n');
    return args.at(-1) === '--version' ? { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' }
      : { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' };
  },
}) });
`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', home, join(home, '.codex', 'hooks.json'),
    command, '--project', 'proj', '--issue', '1190', '--attempt', 'a1', '--plan', fixture.plan, '--pending', 'the full suite',
    '--settled', 'none', '--evidence', 'none'], {
    cwd: home, encoding: 'utf8', env: { ...env, FAKE_MARKS: fixture.marks, FAKE_SOLO: '1', XDG_STATE_HOME: join(dirname(home), 'state'),
      GIT_DIR: join(decoy, '.git'), GIT_WORK_TREE: decoy, GIT_INDEX_FILE: join(decoy, '.git', 'index') },
  });
  assert.ifError(result.error);
  const output = result.stdout + result.stderr;
  const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  const agyCall = join(fixture.marks, 'supplemental.call.json');
  assert.deepEqual({
    codex: lines(codexLog).map(({ args, foreign }) => ({ exec: args.includes('exec'), foreign })),
    probe: lines(probeLog),
    antigravity: existsSync(agyCall) ? JSON.parse(readFileSync(agyCall, 'utf8')).foreign : 'not launched',
  }, { codex: [{ exec: true, foreign: [] }], probe: [[]], antigravity: [] }, output);
});

// new behaviour, corrupt input: card #431: a run inside an enrolled project's clone, or a worktree nested in it, would start
// reviewers on the project's configuration, and `--project` admits only a Home's own root checkout, a project the Home
// admits and a worktree on exactly `job/<N>`. Each is refused with its own cause before any seat lookup, card read or
// launch; the nearest allowed run is the Home route test above. The project's seats let a run inside it launch.
test('ANTI-REGRESSION: review pair command: a run inside an enrolled clone or nested worktree, --project from a linked Home checkout or a non-Home, an unadmitted project, a worktree off job/<N> and unreadable Home settings are refused with exit 2 before any launch', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  const { fixture, home, gitIn, project, clone, worktree, listPath, cwd: linked } = homeRefusalFixture('home refusals');
  // A card read marked in gh.txt, in each case's own FAKE_MARKS folder.
  writeFileSync(join(fixture.bin, 'gh'), `#!/usr/bin/env node
require('node:fs').appendFileSync(require('node:path').join(process.env.FAKE_MARKS, 'gh.txt'), JSON.stringify(process.argv.slice(2)) + '\\n');
process.stdout.write('# Card title\\n\\nCARD-BODY\\n');
`, { mode: 0o755 });
  writeFileSync(join(clone, '.git', 'info', 'exclude'), '.claude/\n');
  const nested = join(clone, '.claude', 'worktrees', 'job-1192');
  gitIn(clone, 'worktree', 'add', '-q', '-b', 'job/1192', nested, 'origin/job-1190');
  // job/11910 begins with job/1191, so only the exact branch name tells them apart.
  gitIn(clone, 'worktree', 'add', '-q', '-b', 'job/11910', join(home, 'worktrees', 'proj', 'job-1191'), 'origin/job-1190');
  copyFileSync(listPath, join(linked, '.agents', 'home-projects.json'));

  const exactLine = (text) => new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'm');
  const homeRoute = exactLine("review-pair: a Home job's reviewers run from the Home root as home-job.md's Cross-family reviewers says; nothing was launched from the project checkout");
  const rootOnly = exactLine("review-pair: --project runs only from a Home's root checkout");
  const args = (issue, ...more) => ['--issue', issue, '--attempt', 'a1', '--plan', fixture.plan, '--pending', 'the full suite',
    '--settled', 'none', '--evidence', 'none', ...more];
  const refused = (name, cwd, caseArgs, pattern) => {
    const marks = join(fixture.marks, name);
    mkdirSync(marks);
    refusedBeforeLaunch({ marks }, runCommand({ ...fixture, repo: cwd, marks }, caseArgs), pattern);
  };

  await t.test('a run inside the enrolled clone', () => refused('clone', clone, args('1190'), homeRoute));
  await t.test('a run inside a worktree nested in the clone', () => refused('nested', nested, args('1192'), homeRoute));
  await t.test('--project from a linked Home checkout', () =>
    refused('linked', linked, args('1190', '--project', 'proj', '--seats', 'supplemental'), rootOnly));
  await t.test('--project from a non-Home', () => refused('non-home', project, args('1190', '--project', 'proj'), rootOnly));
  await t.test('--project naming a project the Home does not admit', () => refused('unadmitted', home, args('1190', '--project', 'side'),
    exactLine(`review-pair: ${listPath}: project "side" is not marked "coordinated": true`)));
  await t.test('--project naming a project the Home does not list', () => refused('unlisted', home, args('1190', '--project', 'ghost'),
    exactLine(`review-pair: the Home at ${home} admits no job worktree of ghost for #1190`)));
  await t.test("a run inside a job worktree its Home refuses", () => {
    const listed = readFileSync(listPath);
    try {
      const { projects } = JSON.parse(listed.toString());
      writeFileSync(listPath, JSON.stringify({ projects: projects.map((entry) => entry.name === 'proj' ? { ...entry, coordinated: false } : entry) }));
      refused('refused-worktree', worktree, args('1190'), exactLine(`review-pair: ${listPath}: project "proj" is not marked "coordinated": true`));
    } finally {
      writeFileSync(listPath, listed);
    }
  });
  await t.test('--project whose worktree is off job/<N>', () =>
    refused('off-branch', home, args('1191', '--project', 'proj'), /^review-pair: .*\bjob\/1191\b/m));
  await t.test('--project with unreadable Home settings on fetched main', () => {
    const settings = join(home, '.agents', 'factory-settings.json');
    const valid = readFileSync(settings);
    writeFileSync(settings, '{\n');
    gitIn(home, 'commit', '-q', '-am', 'unreadable settings');
    gitIn(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(settings, valid);
    gitIn(home, 'commit', '-q', '-am', 'readable settings');
    refused('settings', home, args('1190', '--project', 'proj'),
      exactLine('review-pair: pre-approved run setting unavailable on fetched main; fetch origin and verify .agents/factory-settings.json on main'));
  });
});

/**
 * homeReviewFixture whose seats mark log.txt and whose card read marks gh.txt in its marks folder, so a refusal
 * test sees any launch or card read of a --project run from the Home root.
 * @param {string} name
 */
function homeRefusalFixture(name) {
  const prepared = homeReviewFixture(name);
  const { fixture } = prepared;
  writeFileSync(join(fixture.bin, 'codex'), FAKE_CODEX, { mode: 0o755 });
  installFakeAgy(fixture);
  return prepared;
}

// new behaviour: card #431's review finding: the branch read at freezing names the attempt folder, so a worktree that
// leaves job/<N> after admission is refused before freezing anything, never reviewed under another branch's folder.
test('ANTI-REGRESSION: review pair command: a --project worktree that leaves job/<N> between admission and freezing is refused with exit 2 naming the branch before any launch', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  const prepared = homeRefusalFixture('home branch moves');
  const { fixture, home, worktree } = prepared;
  // A `git` ahead on PATH answers the worktree's second branch read as job/1191 and runs real git for every other call.
  const counter = join(fixture.marks, 'branch-reads');
  rmSync(join(fixture.bin, 'git'));
  writeFileSync(join(fixture.bin, 'git'), `#!/usr/bin/env node
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (JSON.stringify(args) === ${JSON.stringify(JSON.stringify(['-C', worktree, 'branch', '--show-current']))}) {
  fs.appendFileSync(${JSON.stringify(counter)}, 'read\\n');
  if (fs.readFileSync(${JSON.stringify(counter)}, 'utf8').split('\\n').length > 2) {
    process.stdout.write('job/1191\\n');
    process.exit(0);
  }
}
process.exit(spawnSync(${JSON.stringify(prepared.gitExecutable)}, args, { stdio: 'inherit' }).status ?? 1);
`, { mode: 0o755 });
  const result = runCommand({ ...fixture, repo: home }, ['--project', 'proj', ...pairArgs(fixture)], { FAKE_SOLO: '1' });
  refusedBeforeLaunch(fixture, result, /^review-pair: .*\bjob\/1191\b/m);
});

// new behaviour, corrupt input: an Antigravity read rule treats `*` as a wildcard, so a Home job worktree whose path holds
// one would widen each allowed `git -C <worktree>` read; it is refused before any launch.
// It exits 1, as the non-Home wildcard refusal does.
test('ANTI-REGRESSION: review pair command: --project refuses a Home job worktree whose path holds * with exit 1 before any launch', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  const { fixture, home, worktree } = homeRefusalFixture('home*star');
  assert.ok(worktree.includes('*'), worktree);
  const result = runCommand({ ...fixture, repo: home }, ['--project', 'proj', ...pairArgs(fixture)], { FAKE_SOLO: '1' });
  assert.deepEqual({ status: result.status,
    cause: result.stderr.split('\n').includes(`review-pair: the job worktree ${worktree} contains *, which an Antigravity read rule treats as a wildcard`),
    launched: marked(fixture, 'log.txt'), cardRead: marked(fixture, 'gh.txt') },
  { status: 1, cause: true, launched: false, cardRead: false }, result.stdout + result.stderr);
});

/**
 * homeReviewFixture with Antigravity and Claude doubles, `proj`'s clone naming its GitHub origin, and a `gh` that answers
 * the live ID read with R_proj, or fails it under FAKE_LIVE_ID_FAILS, and marks only a card read. `saveHome` commits the
 * Home's `securityProfiles`, or an unrelated empty commit where not given, to its fetched main and returns that commit.
 * `review` runs a Codex-written job's Claude primary and Antigravity supplemental from the Home root, with its own marks.
 * @param {string} name
 */
function homeProfileFixture(name) {
  const prepared = homeReviewFixture(name);
  const { fixture, home, gitIn } = prepared;
  installFakeAgy(fixture);
  installFakeClaude(fixture);
  writeFileSync(join(fixture.bin, 'gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'repo' && !process.env.FAKE_LIVE_ID_FAILS) {
  process.stdout.write(JSON.stringify({ id: 'R_proj', nameWithOwner: 'example-owner/example-repo', defaultBranchRef: { name: 'main' } }));
} else if (args[0] === 'issue') {
  require('node:fs').appendFileSync(require('node:path').join(process.env.FAKE_MARKS, 'gh.txt'), JSON.stringify(args) + '\\n');
  process.stdout.write('# Card title\\n\\nCARD-BODY\\n');
} else {
  process.exit(1);
}
`, { mode: 0o755 });
  /** @param {Record<string, string>} [securityProfiles] */
  const saveHome = (securityProfiles) => {
    const file = join(home, '.agents', 'factory-settings.json');
    if (securityProfiles) writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), securityProfiles }) + '\n');
    gitIn(home, 'commit', '-q', '--allow-empty', '-am', 'home change');
    gitIn(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return gitIn(home, 'rev-parse', 'HEAD');
  };
  const attemptDir = (attempt) => join(home, '.claude', 'worklog', 'proj', 'job', '1190-cross-review', attempt);
  /** @param {string} attempt @param {{ plan?: string, pending?: string, extra?: string[], env?: NodeJS.ProcessEnv }} [options] */
  const review = (attempt, { plan = fixture.plan, pending = 'the full suite', extra = [], env = {} } = {}) => {
    const marks = join(fixture.marks, attempt);
    mkdirSync(marks);
    const result = runCommand({ ...fixture, repo: home, marks }, ['--project', 'proj', '--issue', '1190', '--attempt', attempt,
      '--plan', plan, '--pending', pending, '--settled', 'none', '--evidence', 'none', '--writer', 'codex', ...extra],
    { FAKE_SOLO: '1', ...env });
    return { result, marks, out: attemptDir(attempt) };
  };
  return { ...prepared, saveHome, attemptDir, review };
}

// Whether a homeProfileFixture review passed, having launched exactly `seats`.
function assertReviewed({ result, marks }, seats) {
  const log = join(marks, 'log.txt');
  const started = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((line) => line.startsWith('start ')).sort() : [];
  assert.deepEqual({ status: result.status, started }, { status: 0, started: seats.map((seat) => `start ${seat}`) }, result.stdout + result.stderr);
}

function assertNothingReserved({ result, marks, out }, pattern) {
  refusedBeforeLaunch({ marks }, result, pattern);
  assert.ok(!existsSync(out), 'an attempt folder exists');
}

// new behaviour: card #853, claim 3.1. The expected lines are the plan's judgments 2 to 4, in the form `settings.mjs
// profile` prints them. A tag named origin/main on the job's head takes the short ref name, whose merge base is that head.
test('ANTI-REGRESSION: review pair command: --project opens the Claude, Codex and Antigravity prompts with one identical security profile line', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  const prepared = homeProfileFixture('home profile line');
  const { fixture, home, gitIn, clone, env, base, head, saveHome, attemptDir, review } = prepared;
  useDirectExecCodex(prepared);
  const homeMain = saveHome({ R_proj: 'personal-tool' });
  gitIn(clone, 'tag', 'origin/main', head);

  // A valid direct-exec outcome, which exit 0 needs, proves the Codex double received the saved prompt's bytes.
  const pairMarks = join(fixture.marks, 'pair');
  mkdirSync(pairMarks);
  const pair = pinnedPairRun(prepared, { attempt: 'a1', cwd: home, project: 'proj', env: { ...env, FAKE_MARKS: pairMarks, FAKE_SOLO: '1' } });
  assert.equal(pair.status, 0, pair.output);
  const claude = review('a2', { extra: ['--seats', 'primary'] });
  assertReviewed(claude, ['primary']);

  const profile = `Security profile: personal-tool (Home settings; repository R_proj; project base ${base}; Home main ${homeMain})`;
  const opening = (prompt) => {
    const lines = prompt.split('\n');
    const at = lines.findIndex((line) => line.startsWith('Review frozen base '));
    return { at, before: lines.slice(Math.max(0, at - 3), at), frozen: /^Review frozen base (\S+) and head (\S+) /.exec(lines[at])?.slice(1),
      profiles: lines.filter((line) => line.startsWith('Security profile: ')).length };
  };
  const expected = { before: ['Enrolled Home project: proj', profile, ''], frozen: [base, head], profiles: 1 };
  const received = (marks, seat) => JSON.parse(readFileSync(join(marks, `${seat}.call.json`), 'utf8'));
  const claudeCall = received(claude.marks, 'primary');
  const agyCall = received(pairMarks, 'supplemental');
  assert.deepEqual([claudeCall.runtime, agyCall.runtime], ['claude', 'antigravity']);
  assert.deepEqual(opening(readFileSync(join(attemptDir('a1'), 'primary', 'prompt.md'), 'utf8')), { at: 3, ...expected }, 'the Codex prompt');
  assert.deepEqual(opening(claudeCall.prompt), { at: 3, ...expected }, 'the Claude prompt');
  const { at, ...antigravity } = opening(agyCall.prompt);
  assert.ok(at > 3, 'the Antigravity prompt opens with its own role lines');
  assert.deepEqual(antigravity, expected, 'the Antigravity prompt');
  for (const attempt of ['a1', 'a2']) {
    assert.equal(readFileSync(join(attemptDir(attempt), 'security-profile.txt'), 'utf8'), `${profile}\n`, attempt);
  }
});

// new behaviour: card #853, claim 3.1. The causes are the fixed ones `settings.mjs profile` prints for the same states.
test('ANTI-REGRESSION: review pair command: --project launches no seat where the security profile is unresolved', {
  skip: process.platform === 'win32' && 'the Home fixture uses POSIX executables',
}, () => {
  const { gitIn, home, clone, worktree, base, saveHome, review } = homeProfileFixture('home profile unresolved');
  const homeMain = saveHome({ R_proj: 'personal-tool' });
  assertReviewed(review('resolved'), ['primary', 'supplemental']);

  assertNothingReserved(review('lookup', { env: { FAKE_LIVE_ID_FAILS: '1' } }), /^review-pair: .*the repository's live ID cannot be read/m);

  // The live ID still matches, so only the origin tells that the clone is another repository's.
  const origin = gitIn(clone, 'remote', 'get-url', 'origin');
  gitIn(clone, 'remote', 'set-url', 'origin', 'https://github.com/example-owner/other-repo.git');
  assertNothingReserved(review('other-origin'), /^review-pair: .*the clone's origin is not the listed repository/m);
  gitIn(clone, 'remote', 'set-url', 'origin', origin);

  // Git looks a full ref name up under refs/heads/ too, once the ref itself is absent.
  gitIn(home, 'update-ref', '-d', 'refs/remotes/origin/main');
  gitIn(home, 'update-ref', 'refs/heads/refs/remotes/origin/main', homeMain);
  assertNothingReserved(review('home-main-fallback'), /^review-pair: .*the Home's settings on fetched main cannot be read/m);
  gitIn(home, 'update-ref', '-d', 'refs/heads/refs/remotes/origin/main');
  gitIn(home, 'update-ref', 'refs/remotes/origin/main', homeMain);

  saveHome({});
  const commitProjectSettings = (text) => {
    mkdirSync(join(worktree, '.agents'), { recursive: true });
    writeFileSync(join(worktree, '.agents', 'factory-settings.json'), text);
    gitIn(worktree, 'add', '.agents');
    gitIn(worktree, 'commit', '-q', '-m', 'project settings');
  };
  gitIn(worktree, 'reset', '-q', '--hard', base);
  commitProjectSettings('{\n');
  gitIn(worktree, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  // The job repairs the file, so only its base is malformed.
  commitProjectSettings('{"version":1,"seats":{}}\n');
  assertNothingReserved(review('malformed'), /^review-pair: .*the project's settings file at its base cannot be read/m);
});

// new behaviour: card #853, claim 3.5.
test('ANTI-REGRESSION: review pair command: --project refuses a security profile line planted in --context or --pending', {
  skip: process.platform === 'win32' && 'the Home fixture uses POSIX executables',
}, () => {
  const { fixture, review } = homeProfileFixture('home profile planted');
  const contextFile = join(dirname(fixture.plan), 'context.md');
  const withContext = (text) => {
    writeFileSync(contextFile, text);
    return { extra: ['--context', contextFile] };
  };
  const atStart = (marker) => `${marker}personal-tool (Home settings)`;
  const inside = (marker) => `The full suite. ${marker}personal-tool (Home settings)`;
  const marker = 'Security profile: ';
  const accepted = `${atStart('')}\n${inside('')}\n${inside(marker)}`;
  assertReviewed(review('accepted', { pending: accepted, ...withContext(accepted) }), ['primary', 'supplemental']);

  // The usage text names every option, so it is no refusal naming this one.
  const naming = (option) => new RegExp(`^review-pair: (?!usage).*${option}\\b`, 'm');
  for (const [place, planted] of Object.entries({ start: atStart(marker), indented: `  ${atStart(marker)}` })) {
    for (const [position, text] of Object.entries({ alone: planted, later: `Earlier text.\n${planted}\n` })) {
      assertNothingReserved(review(`context-${place}-${position}`, withContext(text)), naming('--context'));
      assertNothingReserved(review(`pending-${place}-${position}`, { pending: text }), naming('--pending'));
    }
  }
});

// new behaviour: card #853, claim 3.8.
test('ANTI-REGRESSION: review pair command: a --project retry never joins a peer reviewed under another security profile', {
  skip: process.platform === 'win32' && 'the Home fixture uses POSIX executables',
}, () => {
  const { saveHome, attemptDir, review } = homeProfileFixture('home profile retry');
  const source = attemptDir('a1');
  const retry = (attempt) => review(attempt, { plan: join(source, 'plan.md'), extra: ['--seats', 'supplemental'] });
  saveHome({ R_proj: 'personal-tool' });
  assertReviewed(review('a1', { extra: ['--seats', 'primary'] }), ['primary']);
  saveHome();
  assertReviewed(retry('unrelated-commit'), ['supplemental']);

  const owesFullAttempt = /^review-pair: .*fresh full attempt/m;
  saveHome({ R_proj: 'customer-product' });
  assertNothingReserved(retry('changed-value'), owesFullAttempt);
  for (const input of ['card', 'settled']) {
    assertNothingReserved(review(`changed-value-${input}`, { extra: ['--seats', 'supplemental', `--${input}`, join(source, `${input}.md`)] }),
      owesFullAttempt);
  }
  saveHome({ R_proj: 'personal-tool' });
  // Any difference in the recorded line before the Home commit refuses the retry, so each altered field is tried alone.
  const record = join(source, 'security-profile.txt');
  const recorded = readFileSync(record, 'utf8');
  const altered = {
    repository: recorded.replace('; repository R_proj;', '; repository R_other;'),
    base: recorded.replace(/; project base [0-9a-f]{40};/, `; project base ${'0'.repeat(40)};`),
  };
  for (const [field, text] of Object.entries(altered)) {
    assert.notEqual(text, recorded, `the ${field} rewrite changes the record`);
    writeFileSync(record, text);
    assertNothingReserved(retry(`other-${field}`), owesFullAttempt);
  }
  writeFileSync(record, recorded);
  assertReviewed(retry('restored'), ['supplemental']);
  rmSync(record);
  assertNothingReserved(retry('no-record'), owesFullAttempt);
});

// new behaviour: the direct-exec preflight carries the one resolved command through every native call, and checks and
// probes the hook form each platform runs: the POSIX command through `/bin/sh`, or on Windows the committed
// `commandWindows`, which hooks/list reports as the hook's command, through PowerShell.
test('review pair: direct-exec preflight carries the resolved command and maps each platform\'s hook', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, () => {
  assert.equal(OBSERVED_WINDOWS_HANDOFF, COMMITTED_WINDOWS_HANDOFF, 'the committed Windows hook form is the observed one');
  const { fixture, root, cwd, hookPath, command, env } = directPreflightFixture('direct-exec-preflight', { herdr: false });
  // A PATH entry that dispatches elsewhere, as a version-manager shim does.
  const shim = join(fixture.bin, 'codex');
  const dispatcher = join(dirname(fixture.bin), 'shims', 'dispatch');
  mkdirSync(dirname(dispatcher));
  writeFileSync(dispatcher, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  rmSync(shim);
  symlinkSync(dispatcher, shim);
  const npmEntry = join(dirname(fixture.bin), 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, posixHook, windowsHook, npmEntry] = process.argv.slice(1);
const prepare = async (platform, resolved, reportedHook) => {
  const native = [];
  const shells = [];
  const { cause, context } = await prepareDirectExec({ cwd, issue: '1190', seat: 'reviewer',
    requested: { model: 'gpt-6.2-sol', effort: 'high' } }, {
    platform,
    ...(resolved ? { commandOnPath: () => resolved } : {}),
    listHooks: (command, flags, options) => {
      native.push({ call: 'app-server', command });
      return execHookList({ cwd, hook: trustedHook(sourcePath, reportedHook) })(command, flags, options);
    },
    listMcp: (command) => {
      native.push({ call: 'mcp list', command });
      return new Map();
    },
    runSync: (file, args) => {
      if (args.at(-1) === '--version') {
        native.push({ call: '--version', command: { file, prefix: args.slice(0, -1) } });
        return { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' };
      }
      shells.push([file, args]);
      return { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' };
    },
  });
  if (context) native.push({ call: 'exec', command: context.command });
  return { cause, admitted: context !== null, calls: [...new Set(native.map(({ call }) => call))].sort(),
    commands: [...new Set(native.map(({ command }) => JSON.stringify([command?.file, command?.prefix])))], shells };
};
const npmPair = { file: process.execPath, prefix: [npmEntry] };
console.log(JSON.stringify({
  linux: await prepare('linux', null, posixHook),
  windows: await prepare('win32', npmPair, windowsHook),
  windowsReportsPosixHook: await prepare('win32', npmPair, posixHook),
  linuxReportsWindowsHook: await prepare('linux', null, windowsHook),
}));
`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
    OBSERVED_WINDOWS_HANDOFF, npmEntry], { cwd, encoding: 'utf8', env });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const { linux, windows, windowsReportsPosixHook, linuxReportsWindowsHook } = JSON.parse(result.stdout);
  const everyCall = ['--version', 'app-server', 'exec', 'mcp list'];
  assert.deepEqual(linux, { cause: null, admitted: true, calls: everyCall, commands: [JSON.stringify([shim, []])],
    shells: [['/bin/sh', ['-c', command]]] }, 'the PATH entry itself runs every native call and the POSIX hook probe');
  assert.deepEqual(windows, { cause: null, admitted: true, calls: everyCall,
    commands: [JSON.stringify([process.execPath, [npmEntry]])],
    shells: [['powershell.exe', ['-NoProfile', '-Command', COMMITTED_WINDOWS_HANDOFF]]] },
  'the npm pair runs every native call and the committed Windows hook form is probed through PowerShell');
  for (const [witness, refused] of Object.entries({ windowsReportsPosixHook, linuxReportsWindowsHook })) {
    assert.deepEqual({ admitted: refused.admitted, shells: refused.shells }, { admitted: false, shells: [] }, witness);
    assert.match(refused.cause ?? '', /hook/, witness);
  }
});

// new behaviour: the direct-exec preflight admits only the exact registered job checkout, a committed reviewer seat charter
// that is read-only, a Codex at or above the verified version, and the one command it was given for every native call; it
// pins the native SQLite home Codex resolves.
test('review pair: direct-exec preflight refuses a wrong checkout, seat, sandbox or version', {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  const { fixture, root, cwd, sqliteHome, codexHome, hookPath, command, env, git } = directPreflightFixture('direct-exec-refusals',
    { herdr: false });
  const mcpLog = join(fixture.marks, 'mcp-inventory.jsonl');
  const prefixed = join(dirname(fixture.bin), 'prefixed', 'codex.js');
  mkdirSync(dirname(prefixed));
  writeFileSync(prefixed, `const args = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(mcpLog)}, JSON.stringify(args) + '\\n');
process.stdout.write(JSON.stringify([{ name: 'fixture-connector', enabled: !args.some((arg) => arg.startsWith('mcp_servers=')) }]));
`);
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, caseJson] = process.argv.slice(1);
const { issue = '1190', seat = 'reviewer', requested = { model: 'gpt-6.2-sol', effort: 'high' },
  version = 'codex-cli 0.174.0', resolved } = JSON.parse(caseJson);
const counts = { hooks: 0, connectors: 0, runs: 0 };
const listHooks = execHookList({ cwd, hook: trustedHook(sourcePath, command) });
const { cause, context } = await prepareDirectExec({ cwd, issue, seat, requested }, {
  ...(resolved ? { commandOnPath: () => resolved } : { listMcp: () => { counts.connectors++; return new Map(); } }),
  listHooks: (...args) => { counts.hooks++; return listHooks(...args); },
  runSync: (_file, args) => {
    counts.runs++;
    return args.at(-1) === '--version' ? { status: 0, stdout: version + '\\n', stderr: '' }
      : { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' };
  },
});
console.log(JSON.stringify({ cause, admitted: context !== null, ...counts, indexPath: context?.indexPath ?? null }));
`;
  const prepare = (input = {}, extraEnv = {}) => {
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
      JSON.stringify(input)], { cwd, encoding: 'utf8', env: { ...env, ...extraEnv } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const unindexedHome = join(dirname(root), 'unindexed-sqlite-home');
  mkdirSync(unindexedHome);
  // Both checkouts hold the same bytes, and the integration commit holds them too, as the preflight demands.
  const commitSeat = (file, text) => {
    for (const checkout of [root, cwd]) writeFileSync(join(checkout, '.codex', 'agents', file), text);
    git('add', `.codex/agents/${file}`);
    git('commit', '-q', '-m', `change ${file} in fixture`);
  };
  const seatText = (file) => readFileSync(join(root, '.codex', 'agents', file), 'utf8');
  const charterRefusal = 'the installed integration hook or reviewer charter differs or cannot be read';
  const hookCause = 'the installed direct-exec reviewer hook could not be executed with its expected behavior on a supporting Codex runtime';

  const accepted = prepare();
  assert.deepEqual({ cause: accepted.cause, admitted: accepted.admitted }, { cause: null, admitted: true },
    'the control case admits the fixture');

  await t.test('refuses a worktree registered on another job branch before any native call', () => {
    // job/1190 begins with job/119, so only the exact branch name tells them apart.
    const refused = prepare({ issue: '119' });
    assert.deepEqual({ cause: refused.cause, admitted: refused.admitted, hooks: refused.hooks, connectors: refused.connectors,
      runs: refused.runs },
    { cause: 'the exact registered job checkout could not be verified', admitted: false, hooks: 0, connectors: 0, runs: 0 });
  });
  await t.test('refuses a seat that is not one of the reviewer seats with the charter cause', () => {
    commitSeat('reviewer-extra.toml', seatText('reviewer-supplemental.toml').replace('name = "reviewer-supplemental"', 'name = "reviewer-extra"'));
    const refused = prepare({ seat: 'reviewer-extra', requested: { model: 'gpt-6.1-terra', effort: 'medium' } });
    assert.deepEqual({ cause: refused.cause, admitted: refused.admitted, hooks: refused.hooks, connectors: refused.connectors },
      { cause: charterRefusal, admitted: false, hooks: 0, connectors: 0 });
  });
  await t.test('refuses a committed seat charter that is not read-only with the charter cause', () => {
    const original = seatText('reviewer.toml');
    commitSeat('reviewer.toml', original.replace('sandbox_mode = "read-only"', 'sandbox_mode = "workspace-write"'));
    try {
      const refused = prepare();
      assert.deepEqual({ cause: refused.cause, admitted: refused.admitted, hooks: refused.hooks, connectors: refused.connectors },
        { cause: charterRefusal, admitted: false, hooks: 0, connectors: 0 });
    } finally {
      commitSeat('reviewer.toml', original);
    }
  });
  await t.test('refuses Codex 0.172.0 and admits 0.173.0', () => {
    const old = prepare({ version: 'codex-cli 0.172.0' });
    assert.deepEqual({ cause: old.cause, admitted: old.admitted }, { cause: hookCause, admitted: false });
    const floor = prepare({ version: 'codex-cli 0.173.0' });
    assert.deepEqual({ cause: floor.cause, admitted: floor.admitted }, { cause: null, admitted: true });
  });
  await t.test('refuses a native SQLite home with no index, with no hook list', () => {
    const refused = prepare({}, { CODEX_SQLITE_HOME: unindexedHome });
    assert.deepEqual({ cause: refused.cause, admitted: refused.admitted, hooks: refused.hooks },
      { cause: 'the physical native Codex home or SQLite index could not be pinned', admitted: false, hooks: 0 });
  });
  await t.test('admits and pins a SQLite home named only by sqlite_home in the Codex configuration', () => {
    // The index lives only in the configured folder: the Codex home's own copy is set aside for this case.
    const homeIndex = join(codexHome, 'state_5.sqlite');
    const setAside = join(dirname(codexHome), 'state_5.sqlite.aside');
    const config = join(codexHome, 'config.toml');
    renameSync(homeIndex, setAside);
    writeFileSync(config, `sqlite_home = ${JSON.stringify(sqliteHome)}\n`);
    try {
      const configured = prepare({}, { CODEX_SQLITE_HOME: undefined });
      assert.deepEqual({ cause: configured.cause, admitted: configured.admitted, indexPath: configured.indexPath },
        { cause: null, admitted: true, indexPath: join(longRealpath(sqliteHome), 'state_5.sqlite') },
        'the configured sqlite_home is resolved before CODEX_SQLITE_HOME and CODEX_HOME');
    } finally {
      rmSync(config);
      renameSync(setAside, homeIndex);
    }
  });
  await t.test('runs the real connector inventory through the command prefix before its flags', () => {
    const real = prepare({ resolved: { file: process.execPath, prefix: [prefixed] } });
    assert.deepEqual({ cause: real.cause, admitted: real.admitted }, { cause: null, admitted: true });
    const calls = readFileSync(mcpLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(calls.length, 2, 'the inventory is read, then read again with the connectors disabled');
    for (const args of calls) assert.deepEqual(args.slice(-3), ['mcp', 'list', '--json']);
    assert.ok(!calls[0].includes('mcp_servers={"fixture-connector"={enabled=false}}'));
    assert.ok(calls[1].includes('mcp_servers={"fixture-connector"={enabled=false}}'));
  });
});

// The snapshot tests below share these. The words Herdr records for a coordinated Codex job's launch, `root` naming its
// workflow version, and one terminal record of the bound terminal `t1`, hand-started unless a case says otherwise.
const coordinatedLaunch = (root) => ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z', 'PRE_APPROVED_RUN_CARD=1190',
  'FABRAIK_COORDINATED_JOB=1', ...(root ? [`FABRAIK_WORKFLOW_ROOT=${root}`] : []), 'codex', '--no-daemon', '--enable',
  'default_mode_request_user_input', '--', 'fixture job'];
const launchRecord = ({ argv = ['codex'] } = {}) => JSON.stringify({ address: 't1', state: 'live', created_ms: 2000, argv, labels: {} });

/**
 * Runs the pair command with both real preflights over the direct preflight doubles. FAKE_HOOK_TRUST replaces the trust
 * status Codex reports for the handoff hook.
 * Both preflights' hook probes pass only where their environment names the snapshot `workflowRoot`, or none where null.
 * @param {ReturnType<typeof directPreflightFixture>} prepared
 * @param {{ attempt: string, env: NodeJS.ProcessEnv, cwd?: string, project?: string, workflowRoot?: string | null, extra?: string[] }} options
 */
function pinnedPairRun({ fixture, root, cwd: job, hookPath, command }, { attempt, env, cwd = job, project, workflowRoot = null, extra = [] }) {
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { main, prepareDirectExec, prepareDirectReviewer } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, ...args] = process.argv.slice(1);
const hook = { ...trustedHook(sourcePath, command), trustStatus: process.env.FAKE_HOOK_TRUST ?? 'trusted' };
const listMcp = () => new Map();
const namesSnapshot = (env) => (env.FABRAIK_REVIEW_WORKFLOW_ROOT ?? null) === ${JSON.stringify(workflowRoot)};
process.exitCode = await main(args, { cwd, output: console,
  prepareDirectExec: (input) => prepareDirectExec(input, { listHooks: execHookList({ cwd, hook }), listMcp,
    runSync: (_file, args, options) => args.at(-1) === '--version' ? { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' }
      : namesSnapshot(options.env) ? { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' }
        : { status: 0, stdout: '', stderr: '' } }),
  prepareDirectReviewer: (input) => prepareDirectReviewer(input, { readBinding: async () => binding,
    listHooks: effectiveHookList({ cwd, hook }), listMcp, probeHook: ({ env }) => namesSnapshot(env) }),
});
`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
    ...(project ? ['--project', project] : []), '--issue', '1190', '--attempt', attempt, '--plan', fixture.plan,
    '--pending', 'the full suite', '--settled', 'none', '--evidence', 'none', ...extra], { cwd, encoding: 'utf8', env });
  assert.ifError(result.error);
  const out = join(cwd, '.claude', 'worklog', ...(project ? [project] : []), 'job', '1190-cross-review', attempt);
  const output = result.stdout + result.stderr;
  return { status: result.status, output, outcomes: () => ['primary', 'supplemental'].map((dir) => {
    assert.ok(existsSync(join(out, dir, 'outcome.json')), `${dir} saved no outcome\n${output}`);
    const { transport, valid, nativeVerification, cause } = savedOutcome({ out }, dir);
    return { transport, valid, nativeVerification, cause };
  }) };
}

const jsonLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
// What each logged `codex` launch was given, by seat, each setting as its TOML text.
const launchFacts = (codexLog) => jsonLines(codexLog).map(({ args, seat, workflowRoot, identity }) => {
  const setting = (key) => args.filter((arg, index) => args[index - 1] === '-c' && arg.startsWith(`${key}=`))
    .map((arg) => arg.slice(key.length + 1));
  return { seat, charter: setting('developer_instructions'), model: setting('model'), effort: setting('model_reasoning_effort'),
    workflowRoot, identity };
}).sort((a, b) => String(a.seat).localeCompare(String(b.seat)));
// The launches both seats owe on the fixture's first commit, written out here.
const committedSeatLaunches = (workflowRoot) => [
  { seat: 'reviewer', charter: ['"Synthetic reviewer charter."'], model: ['"gpt-6.2-sol"'], effort: ['"high"'], workflowRoot, identity: [] },
  { seat: 'reviewer-supplemental', charter: ['"Synthetic supplemental reviewer charter."'], model: ['"gpt-6.1-terra"'],
    effort: ['"medium"'], workflowRoot, identity: [] },
];

// new behaviour: a coordinated job's seats, route and hook version come from the snapshot its launch names, never from the
// root checkout, which has moved on, or from the job's own edited files. Shared contracts stay as they were.
test("ANTI-REGRESSION: 606 review pair command: a coordinated job's direct-exec review runs on its launch's snapshot after main advances", {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  /** Commits another charter and model for both seats, and another hook adapter and `settings` where given. */
  const commitLater = (checkout, charter, settings) => {
    for (const seat of ['reviewer.toml', 'reviewer-supplemental.toml']) {
      const file = join(checkout, '.codex', 'agents', seat);
      writeFileSync(file, readFileSync(file, 'utf8').replace(/^model = .*$/m, 'model = "gpt-6.9-later"')
        .replace(/^developer_instructions = .*$/m, `developer_instructions = "${charter}"`));
    }
    if (settings) {
      writeFileSync(join(checkout, 'scripts', 'lib', 'codex-hook-adapters.mjs'), '// a later synthetic adapter\n');
      writeFileSync(join(checkout, '.agents', 'factory-settings.json'), JSON.stringify(settings) + '\n');
    }
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-am',
      'later reviewer files'], { cwd: checkout, env: cleanEnv() });
  };
  const antigravity = { version: 1, seats: {}, herdr: false, supplementalReviewer: { runtime: 'antigravity' } };
  const reviewed = (prepared, pinned, options = {}) => {
    const { fixture, git } = prepared;
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const codexLog = useDirectExecCodex(prepared);
    installFakeAgy(fixture);
    const state = join(dirname(prepared.root), 'state');
    mkdirSync(state);
    const run = pinnedPairRun(prepared, { attempt: 'a1', ...options, workflowRoot: pinned.root,
      env: { ...SEEDED_JOB_IDENTITY, ...pinned.env, FAKE_MARKS: fixture.marks, FAKE_SOLO: '1', XDG_STATE_HOME: state } });
    assert.deepEqual({ status: run.status, launches: launchFacts(codexLog), antigravity: marked(fixture, 'supplemental.call.json') },
      { status: 0, launches: committedSeatLaunches(pinned.root), antigravity: false }, run.output);
    const verified = { transport: 'direct-exec', valid: true, nativeVerification: 'verified', cause: null };
    assert.deepEqual(run.outcomes(), [verified, verified], run.output);
  };

  await t.test('standalone', (t) => {
    const prepared = directPreflightFixture('pinned-standalone', { herdr: false, pinnedIn: t });
    commitLater(prepared.root, 'Later root charter.', antigravity);
    commitLater(prepared.cwd, 'Edited job charter.', antigravity);
    reviewed(prepared, present(prepared.pinned));
  });
  await t.test('Home', (t) => {
    const prepared = homeReviewFixture('pinned home', t);
    commitLater(prepared.home, 'Later root charter.', { ...antigravity, jobHistory: true });
    commitLater(prepared.worktree, 'Edited job charter.');
    reviewed(prepared, present(prepared.pinned), { cwd: prepared.home, project: 'proj' });
  });
});

// new behaviour, corrupt input: a session with any coordinator mark reviews only from the verified snapshot its launch
// names, and one whose Herdr record cannot be read may have lost its marks, so each case is refused with its cause before
// any launch or card read. The test above holds the nearest allowed run.
test("ANTI-REGRESSION: 606 review pair command: a job whose snapshot is missing, changed, drifted, unreviewed or not its launch's own starts no reviewer", {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  const prepared = directPreflightFixture('pinned-refusals', { herdr: false, pinnedIn: t });
  const { fixture, root, cwd, entrypointPath, git, launches, codexInvocations, env } = prepared;
  const pinned = present(prepared.pinned);
  const codexLog = useDirectExecCodex(prepared);
  const mark = { FABRAIK_COORDINATED_JOB: '1' };
  const marks = { ...mark, FABRAIK_WORKFLOW_ROOT: pinned.root };
  const pinnedRecord = launchRecord({ argv: coordinatedLaunch(pinned.root) });
  const retry = "Herdr's record of this terminal could not be read, so this session cannot be shown to be hand-started; run the review again";
  const noRoot = 'names no single workflow root';
  /** Rewrites one file for a case and returns its restore. */
  const edit = (file) => {
    const bytes = readFileSync(file);
    writeFileSync(file, Buffer.concat([bytes, Buffer.from('\n// drifted\n')]));
    return () => writeFileSync(file, bytes);
  };
  /** @type {{ name: string, session: NodeJS.ProcessEnv, record: string, named: string[], retried?: boolean, change?: () => () => void }[]} */
  const rows = [
    { name: 'a mark with no root', session: mark, record: launchRecord({ argv: coordinatedLaunch() }), named: [noRoot] },
    { name: 'both marks and an unreadable record', session: marks, record: '', named: ["Herdr's record of this terminal could not be read"] },
    { name: 'no mark and an unreadable record', session: {}, record: '', named: [retry], retried: true },
    { name: "no mark and a coordinated job's record", session: {}, record: pinnedRecord, named: [pinned.root] },
    { name: 'an environment naming a second valid snapshot', session: { ...mark, FABRAIK_WORKFLOW_ROOT: pinned.otherRoot },
      record: pinnedRecord, named: [pinned.root, pinned.otherRoot] },
    { name: 'a changed snapshot file that is no shared contract', session: marks, record: pinnedRecord,
      named: [`${join(pinned.root, 'a.txt')}: content `], change: () => {
        chmodSync(join(pinned.root, 'a.txt'), 0o644);
        return edit(join(pinned.root, 'a.txt'));
      } },
    { name: "a drifted handoff trampoline in the root checkout", session: marks, record: pinnedRecord,
      named: [`the integration checkout's .codex/hooks/check-builder-handoff.mjs differ from ${pinned.commit}`],
      change: () => edit(join(root, entrypointPath)) },
    { name: 'a commit that is not on origin/main', session: marks, record: pinnedRecord, named: [pinned.commit, 'origin/main'],
      change: () => {
        git('update-ref', 'refs/remotes/origin/main', fixture.base);
        return () => git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      } },
  ];
  for (const [index, { name, session, record, named, retried = false, change }] of rows.entries()) {
    await t.test(name, () => {
      for (const file of [codexLog, join(fixture.marks, 'gh.txt')]) rmSync(file, { force: true });
      const restore = change?.();
      try {
        const result = runCommand({ ...fixture, repo: cwd }, pairArgs(fixture).map((arg) => (arg === 'a1' ? `row-${index}` : arg)),
          { ...env, HC_TERMINAL_ID: 't1', ...session, FAKE_HERDR_LIVE: record });
        const output = result.stdout + result.stderr;
        assert.deepEqual({ status: result.status, codex: jsonLines(codexLog).length, named: codexInvocations(), herdr: launches(),
          card: marked(fixture, 'gh.txt') }, { status: 2, codex: 0, named: [], herdr: [], card: false }, output);
        const refusal = result.stderr.split('\n').find((line) => line.startsWith('review-pair: ')) ?? '';
        assert.deepEqual(named.filter((cause) => !refusal.includes(cause)), [], `the refusal must name its cause: ${output}`);
        assert.ok(refusal.endsWith(retried ? retry : 'resume the job through the coordinator'), output);
      } finally {
        restore?.();
      }
    });
  }
});

// new behaviour: a coordinated standalone job's refused seat never reaches the named launcher. A hand-started session keeps
// the committed comparison, and drops an inherited snapshot name, so its reviewer's hooks run the root's code.
test("ANTI-REGRESSION: 606 review pair command: a coordinated job's refused seat is owed, and a hand-started review in a Herdr terminal keeps the committed comparison", {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  const prepared = directPreflightFixture('pinned-owed', { herdr: false, pinnedIn: t });
  const pinned = present(prepared.pinned);
  const codexLog = useDirectExecCodex(prepared);

  await t.test('a pinned job with an untrusted hook leaves both seats owed', () => {
    const run = pinnedPairRun(prepared, { attempt: 'untrusted', env: { ...pinned.env, FAKE_HOOK_TRUST: 'untrusted' },
      workflowRoot: pinned.root });
    assert.deepEqual({ status: run.status, launches: jsonLines(codexLog).length, fallback: /fallback to named/.test(run.output) },
      { status: 1, launches: 0, fallback: false }, run.output);
    const owed = { transport: 'direct-exec', valid: false, nativeVerification: 'not-run',
      cause: 'the installed direct-exec reviewer hook is missing, untrusted, or unsupported for this checkout' };
    assert.deepEqual(run.outcomes(), [owed, owed], run.output);
  });
  await t.test('a hand-started session runs both seats on the committed charter', () => {
    rmSync(codexLog, { force: true });
    const run = pinnedPairRun(prepared, { attempt: 'hand-started',
      env: { ...prepared.env, ...SEEDED_JOB_IDENTITY, HC_TERMINAL_ID: 't1', FABRAIK_REVIEW_WORKFLOW_ROOT: pinned.root } });
    assert.deepEqual({ status: run.status, launches: launchFacts(codexLog) }, { status: 0, launches: committedSeatLaunches(null) }, run.output);
  });
});

// new behaviour: the Herdr launch command itself carries the verified snapshot, or drops an inherited one, and still hands
// Codex its homes and arguments. The parent record is read again at preflight, so one that names another version is refused.
test("ANTI-REGRESSION: 606 review pair command: a Herdr-direct reviewer's launch passes its snapshot and arguments to Codex", {
  skip: process.platform !== 'linux' && 'the Herdr-direct route is Linux-only',
}, async (t) => {
  const prepared = directPreflightFixture('pinned-herdr', { pinnedIn: t });
  const { fixture, codexHome, sqliteHome, terminals, launches, codexInvocations, env } = prepared;
  const pinned = present(prepared.pinned);
  const recorderLog = join(fixture.marks, 'recorder.jsonl');
  const recorder = join(fixture.marks, 'recorder');
  writeFileSync(recorder, `#!/usr/bin/env node
const { CODEX_HOME, CODEX_SQLITE_HOME, FABRAIK_REVIEW_WORKFLOW_ROOT = null } = process.env;
require('node:fs').appendFileSync(${JSON.stringify(recorderLog)}, JSON.stringify({ workflowRoot: FABRAIK_REVIEW_WORKFLOW_ROOT,
  codexHome: CODEX_HOME, sqliteHome: CODEX_SQLITE_HOME, first: process.argv[2], last: process.argv.at(-1) }) + '\\n');
`, { mode: 0o755 });
  const review = (attempt, session, /** @type {string | null} */ workflowRoot = null) => {
    rmSync(recorderLog, { force: true });
    rmSync(terminals, { recursive: true });
    mkdirSync(terminals);
    const run = pinnedPairRun(prepared, { attempt, env: { ...session, FAKE_HERDR_RECORDER: recorder }, workflowRoot });
    return { ...run, recorded: jsonLines(recorderLog) };
  };
  const launch = (workflowRoot) => ({ workflowRoot, codexHome, sqliteHome, first: '--ask-for-approval', last: '-' });

  await t.test('a pinned job', () => {
    const { recorded, output } = review('pinned', pinned.env, pinned.root);
    assert.deepEqual(recorded, [launch(pinned.root), launch(pinned.root)], output);
  });
  await t.test('a hand-started session with an inherited snapshot name', () => {
    const { recorded, output } = review('hand-started', { ...env, FABRAIK_REVIEW_WORKFLOW_ROOT: pinned.root });
    assert.deepEqual(recorded, [launch(null), launch(null)], output);
  });
  await t.test("a pinned job whose parent's later record names the second snapshot", () => {
    const run = review('later-record', { ...pinned.env, FAKE_HERDR_LAUNCH: launchRecord({ argv: coordinatedLaunch(pinned.root) }),
      FAKE_LAUNCH_ARGV: JSON.stringify(coordinatedLaunch(pinned.otherRoot)) }, pinned.root);
    assert.deepEqual({ status: run.status, recorded: run.recorded, launches: launches(), codex: codexInvocations() },
      { status: 1, recorded: [], launches: [], codex: [] }, run.output);
    const owed = { transport: 'herdr-direct', valid: false, nativeVerification: 'not-run',
      cause: 'the current Codex Herdr job binding could not be verified' };
    assert.deepEqual(run.outcomes(), [owed, owed], run.output);
  });
});

// new behaviour unless a row says otherwise: with a workflow, the seat and hook definition come from the snapshot, and the
// root's hook definition and handoff hook must be physical files equal to it. The adapter and seat copies may differ.
test("ANTI-REGRESSION: 606 review pair command: a coordinated job's preflight reads its seat and hook definition from the snapshot and holds the root's hook definition and handoff hook to it", {
  skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables',
}, async (t) => {
  const prepared = directPreflightFixture('pinned-preflight', { herdr: false, pinnedIn: t });
  const { root, cwd, hookPath, entrypointPath, adapterPath, reviewerPath, command, env } = prepared;
  const pinned = present(prepared.pinned);
  spawnSync('chmod', ['-R', 'u+w', pinned.root]); // so a row can edit the snapshot
  const moduleUrl = new URL('./review-pair.mjs', import.meta.url).href;
  const evaluate = `
import { createRequire } from 'node:module';
const require = createRequire(${JSON.stringify(moduleUrl)});
const { parse } = require(${JSON.stringify(DIRECT_TOML)});
const { longRealpath } = await import(${JSON.stringify(new URL('./factory-sync.mjs', import.meta.url).href)});
const { prepareDirectExec } = await import(${JSON.stringify(moduleUrl)});
${DIRECT_PREFLIGHT_DOUBLES}
const [cwd, sourcePath, command, workflow] = process.argv.slice(1);
const { cause, context } = await prepareDirectExec({ cwd, issue: '1190', seat: 'reviewer',
  requested: { model: 'gpt-6.2-sol', effort: 'high' }, workflow: JSON.parse(workflow) }, {
  listHooks: execHookList({ cwd, hook: trustedHook(sourcePath, command) }),
  listMcp: () => new Map(),
  runSync: (_file, args, options) => args.at(-1) === '--version' ? { status: 0, stdout: 'codex-cli 0.174.0\\n', stderr: '' }
    : (options.env.FABRAIK_REVIEW_WORKFLOW_ROOT ?? null) === JSON.parse(workflow).root
      ? { status: 2, stdout: '', stderr: 'Blocked: reviewer may start only explorer helpers.\\n' } : { status: 0, stdout: '', stderr: '' },
});
console.log(JSON.stringify({ cause, charter: context && context.flags.filter((flag) => flag.startsWith('developer_instructions=')) }));
`;
  const prepare = () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', evaluate, '--', cwd, join(root, hookPath), command,
      JSON.stringify({ commit: pinned.commit, root: pinned.root })], { cwd, encoding: 'utf8', env });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  /** Prepares with each named file replaced by `change`'s text, or absent where it returns null, then restores it. */
  const prepareWith = (files, change) => {
    const originals = files.map((file) => readFileSync(file));
    try {
      files.forEach((file, index) => {
        const text = change(originals[index].toString());
        if (text === null) rmSync(file);
        else writeFileSync(file, text);
      });
      return prepare();
    } finally {
      files.forEach((file, index) => writeFileSync(file, originals[index]));
    }
  };
  const inBoth = (path) => [root, cwd].map((checkout) => join(checkout, path));
  const reviewerCause = 'the installed integration hook or reviewer charter differs or cannot be read';
  const entrypointCause = 'the integration checkout\'s handoff hook entrypoint could not be read or differs from the verified workflow snapshot';
  const entrypoint = join(root, entrypointPath);

  await t.test("admits a stale adapter and edited charter in root and job, and the job's edited hook definition, on the pinned charter", () => {
    const admitted = prepareWith([...inBoth(adapterPath), ...inBoth(reviewerPath), join(cwd, hookPath)], (text) => {
      if (text.includes('developer_instructions')) return text.replace('Synthetic reviewer charter.', 'Edited synthetic charter.');
      if (!text.startsWith('{"hooks":')) return '// stale\n';
      const config = JSON.parse(text);
      delete config.hooks.PreToolUse[0].hooks[0].onFailure;
      return JSON.stringify(config);
    });
    assert.deepEqual(admitted, { cause: null, charter: ['developer_instructions="Synthetic reviewer charter."'] });
  });
  await t.test('existing behaviour: refuses an absent, then a stale, root handoff entrypoint', () => {
    assert.deepEqual(prepareWith([entrypoint], () => null), { cause: entrypointCause, charter: null });
    assert.deepEqual(prepareWith([entrypoint], () => '// stale synthetic entrypoint\n'), { cause: entrypointCause, charter: null });
  });
  await t.test('existing behaviour: refuses a root handoff entrypoint that links to an equal copy', () => {
    const copy = join(dirname(root), 'entrypoint-copy.mjs');
    renameSync(entrypoint, copy);
    symlinkSync(copy, entrypoint);
    try {
      assert.deepEqual(prepare(), { cause: entrypointCause, charter: null });
    } finally {
      rmSync(entrypoint);
      renameSync(copy, entrypoint);
    }
  });
  await t.test('existing behaviour: refuses a hook with no failure policy in both the snapshot and the root', () => {
    const refused = prepareWith([join(pinned.root, hookPath), join(root, hookPath)], (text) => {
      const config = JSON.parse(text);
      delete config.hooks.PreToolUse[0].hooks[0].onFailure;
      return JSON.stringify(config);
    });
    assert.deepEqual(refused, { cause: reviewerCause, charter: null });
  });
  await t.test("refuses a snapshot seat file that holds another seat's name", () => {
    const refused = prepareWith([join(pinned.root, reviewerPath)], (text) => text.replace('name = "reviewer"', 'name = "reviewer-supplemental"'));
    assert.deepEqual(refused, { cause: reviewerCause, charter: null });
  });
});

// new behaviour: the hooks/list app-server must report this platform's OS, and a Herdr seat's process image must be the
// bound executable.
test('review pair: the hooks/list app-server must report the running platform and, for Herdr, the bound image', async (t) => {
  const directHookList = Reflect.get(await import('./review-pair.mjs'), 'directHookList');
  const dir = mkdtempSync(join(scratch, 'app-server-identity-'));
  const script = join(dir, 'app-server.cjs');
  writeFileSync(script, `let buffered = '';
const reply = (id, result) => process.stdout.write(JSON.stringify({ id, result }) + '\\n');
process.stdin.on('data', (chunk) => {
  buffered += chunk;
  const lines = buffered.split('\\n');
  buffered = lines.pop();
  for (const line of lines) {
    const { id, method } = JSON.parse(line);
    if (method === 'initialize') reply(id, { codexHome: process.env.CODEX_HOME, platformOs: process.env.FAKE_PLATFORM_OS });
    else if (method === 'config/read') reply(id, { config: {} });
    else if (method === 'hooks/list') reply(id, { data: [] });
  }
});
`);
  const platformOs = { linux: 'linux', darwin: 'macos', win32: 'windows' };
  const list = (command, reported, deps) => directHookList(command, [], { cwd: dir,
    env: { ...process.env, CODEX_HOME: dir, FAKE_PLATFORM_OS: reported } }, deps);
  const unverified = /unverified native app-server response/;

  await t.test('refuses an app-server reporting another platform', async () => {
    const node = { file: process.execPath, prefix: [script] };
    assert.deepEqual((await list(node, platformOs[process.platform])).data, [], 'the control app-server answers every request');
    await assert.rejects(list(node, process.platform === 'linux' ? 'windows' : 'linux'), unverified);
  });
  await t.test('refuses a Herdr seat whose process image is not the bound executable', {
    skip: process.platform !== 'linux' && 'reads /proc',
  }, async () => {
    const image = longRealpath(process.execPath);
    const bound = { file: image, prefix: [script] };
    // The shell replaces itself with node, so the process image is node while the bound executable is /bin/sh.
    const interpreted = { file: '/bin/sh', prefix: ['-c', 'exec "$0" "$@"', image, script] };
    assert.deepEqual((await list(bound, 'linux', { herdr: true })).data, [], 'the control image is the bound executable');
    await assert.rejects(list(interpreted, 'linux', { herdr: true }), unverified);
    assert.deepEqual((await list(interpreted, 'linux')).data, [], 'only a Herdr seat binds its process image');
  });
});

// new behaviour: ending the hooks/list app-server ends every process its launcher started: the POSIX process group, or
// on Windows one `taskkill /T` issued while the launcher still runs.
test('review pair: the hooks/list app-server tree ends with its wrapper', async () => {
  const directHookList = Reflect.get(await import('./review-pair.mjs'), 'directHookList');
  const dir = mkdtempSync(join(scratch, 'app-server-tree-'));
  const refusal = `${JSON.stringify({ id: 1, error: { code: -32603, message: 'synthetic refusal' } })}\n`;
  const scripts = {
    // Records its own pid, refuses the request and keeps running past stdin EOF.
    launcher: `require('node:fs').writeFileSync(process.env.FAKE_TREE_PID, String(process.pid));
process.stdin.resume();
process.stdout.write(${JSON.stringify(refusal)});
setInterval(() => {}, 1000);
`,
    // Starts a long-lived child sharing its stdio that ignores stdin EOF, as an npm launcher starts the native app-server.
    wrapper: `const child = require('node:child_process').spawn(process.execPath,
  ['-e', 'process.stdin.resume(); setInterval(() => {}, 1000);'], { stdio: 'inherit' });
require('node:fs').writeFileSync(process.env.FAKE_TREE_PID, String(child.pid));
process.stdout.write(${JSON.stringify(refusal)});
setInterval(() => {}, 1000);
`,
  };
  const running = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH') return false;
      throw error;
    }
  };
  /** @param {'launcher' | 'wrapper'} name @param {object} [deps] */
  const listFrom = async (name, deps) => {
    const script = join(dir, `${name}.cjs`);
    const pidFile = join(dir, `${name}.pid`);
    writeFileSync(script, scripts[name]);
    await assert.rejects(directHookList({ file: process.execPath, prefix: [script] }, [],
      { cwd: dir, env: { ...process.env, FAKE_TREE_PID: pidFile } }, deps));
    return Number(readFileSync(pidFile, 'utf8'));
  };

  /** @type {{ file: string, args: string[], running: boolean }[]} */
  const taskkills = [];
  const launcher = await listFrom('launcher', { platform: 'win32', runSync(file, args) {
    const pid = Number(args[1]);
    taskkills.push({ file, args, running: running(pid) });
    if (file === 'taskkill' && Number.isSafeInteger(pid) && running(pid)) process.kill(pid, 'SIGKILL');
    return { status: 0, stdout: '', stderr: '' };
  } });
  try {
    assert.deepEqual(taskkills, [{ file: 'taskkill', args: ['/PID', String(launcher), '/T', '/F'], running: true }],
      'Windows ends the launcher tree with one taskkill while the launcher runs');
  } finally {
    if (running(launcher)) process.kill(launcher, 'SIGKILL');
  }

  // A launcher that has already exited leaves no pid for taskkill to name, since Windows may reuse it.
  const exited = join(dir, 'exited.cjs');
  writeFileSync(exited, '');
  /** @type {{ file: string, args: string[] }[]} */
  const exitedKills = [];
  await assert.rejects(directHookList({ file: process.execPath, prefix: [exited] }, [], { cwd: dir, env: process.env },
    { platform: 'win32', runSync(file, args) {
      exitedKills.push({ file, args });
      return { status: 0, stdout: '', stderr: '' };
    } }));
  assert.deepEqual(exitedKills, [], 'Windows issues no taskkill for a launcher that has already exited');

  if (process.platform === 'win32') return;
  const appServer = await listFrom('wrapper');
  try {
    let ended = !running(appServer);
    for (let waited = 0; !ended && waited < 2000; waited += 20) {
      await delay(20);
      ended = !running(appServer);
    }
    assert.equal(ended, true, 'the app-server the wrapper started must end with it');
  } finally {
    if (running(appServer)) process.kill(appServer, 'SIGKILL');
  }
});

test('review pair command: falls back to Codex supplemental and reports the fallback when agy is absent or a directory', () => {
  const fixture = makeFixture('agy-fallback');
  enableAntigravity(fixture);
  symlinkSync(process.execPath, join(fixture.bin, 'node'));
  symlinkSync(realTool('git'), join(fixture.bin, 'git'));
  // A searchable directory named `agy` on PATH must not be mistaken for an executable file.
  mkdirSync(join(fixture.bin, 'agy'));
  const result = runCommand(fixture, pairArgs(fixture), { PATH: fixture.bin });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^reviewer-supplemental: fallback to codex \(agy unavailable on PATH\)$/m);
  assert.match(result.stdout, new RegExp(`^reviewer-supplemental: relay-valid thread_id=${calls(fixture, 'supplemental').launcherThreadId} `, 'm'));
  assert.match(result.stdout, new RegExp(`^reviewer: relay-valid thread_id=${calls(fixture, 'primary').launcherThreadId} `, 'm'));
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
});

test('review pair command: when agy fails, exits 1 naming the cause, records outcome.json, and leaves primary intact', () => {
  const fixture = makeFixture('agy-error');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  const result = runCommand(fixture, pairArgs(fixture), { FAKE_AGY_ERROR: '1' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, new RegExp(`^reviewer: relay-valid thread_id=${calls(fixture, 'primary').launcherThreadId} `, 'm'));
  assert.match(result.stdout, /^reviewer-supplemental: invalid: .*quota exceeded.*runtime=antigravity/m);
  assertNamedFallback(result.stdout, ['reviewer']);
  const primaryOutcome = JSON.parse(readFileSync(join(fixture.out, 'primary/outcome.json'), 'utf8'));
  const suppOutcome = JSON.parse(readFileSync(join(fixture.out, 'supplemental/outcome.json'), 'utf8'));
  assert.equal(primaryOutcome.exitCode, 0);
  assert.equal(primaryOutcome.valid, true);
  assert.equal(primaryOutcome.runtime, 'codex');
  assert.equal(suppOutcome.valid, false);
  assert.equal(suppOutcome.runtime, 'antigravity');
  assert.match(suppOutcome.cause, /quota exceeded/);
});

test('review pair command: stays on Codex supplemental when supplementalReviewer is not enabled even if agy is on PATH', () => {
  const fixture = makeFixture('agy-not-opted-in');
  installFakeAgy(fixture);
  const result = runCommand(fixture, pairArgs(fixture));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(calls(fixture, 'supplemental').runtime, undefined);
  assert.match(result.stdout, new RegExp(`^reviewer-supplemental: relay-valid thread_id=${calls(fixture, 'supplemental').launcherThreadId} `, 'm'));
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
});

test('review pair: refuses evidence from another Herdr attempt', async (t) => {
  const runDirectHerdrTerminal = Reflect.get(await import('./review-pair.mjs'), 'runDirectHerdrTerminal');
  assert.equal(typeof runDirectHerdrTerminal, 'function', 'missing export runDirectHerdrTerminal');

  const address = 't26q';
  const parent = 't26c';
  const cwd = '/frozen/review checkout';
  const attempt = 'reviewer-12345678-1234-4123-8123-123456789abc';
  const staging = '/frozen/review staging/primary';
  const name = 'fabraik-review-4d370da5d5420548';
  const label = 'fabraik.review-attempt';
  const privateArgument = 'private transport fixture argument';
  const argv = ['codex', 'exec', '--json', privateArgument, ''];
  const hookPath = '/fixture/reviewer-node/bin:/fixture/reviewer-git/bin';
  const pathAssignment = `PATH=${hookPath}`;
  const created_ms = 1_796_332_905_750;
  const identity = { address, parent, cwd, name, created_ms, labels: { [label]: attempt } };
  const live = { ...identity, state: 'live', finished_ms: null, exit_code: null, signal: null, reason: null };
  const finished = { ...identity, state: 'finished', finished_ms: created_ms + 500, exit_code: 0, signal: null, reason: 'exited' };
  const ok = (record) => ({ code: 0, stdout: JSON.stringify(record), stderr: '' });
  const observe = async (readTerminal, { timeoutMs = 5_000, checkDaemonPath = false } = {}) => {
    /** @type {string[][]} */
    const commands = [];
    let clock = created_ms;
    let reads = 0;
    let killed = false;
    const hc = async (args) => {
      commands.push(args);
      if (args[0] === 'run') {
        const subprocess = args.slice(args.indexOf('--') + 1);
        const prefix = subprocess.slice(0, -argv.length);
        const daemonPath = '/fixture/daemon-without-node/bin';
        const commandPath = prefix.find((arg) => arg.startsWith('PATH='))?.slice('PATH='.length) ?? daemonPath;
        return checkDaemonPath && commandPath !== hookPath
          ? { code: 1, stdout: '', stderr: 'synthetic daemon PATH cannot resolve the installed hook' }
          : ok({ address, parent, cwd, name, state: 'live', argv: subprocess });
      }
      if (args[0] === 'get' && args.includes(address) && args.includes('--json') && reads < 50) {
        return readTerminal(reads++, killed);
      }
      if (args[0] === 'kill' && args.includes(address)) {
        killed = true;
        return ok({ address });
      }
      return { code: 1, stdout: '', stderr: 'unexpected fixture command or exhausted terminal reads' };
    };
    const result = await Reflect.apply(runDirectHerdrTerminal, undefined, [{ hc, parent, cwd, attempt, staging, argv, hookPath,
      timeoutMs, now: () => clock, sleep: async (ms) => { clock += ms; } }]);
    return { result, commands, elapsed: clock - created_ms };
  };

  const success = await observe((index) => ok({ ...(index < 2 ? live : finished), argv }));
  const [launch] = success.commands;
  const separator = launch.indexOf('--');
  const flags = launch.slice(0, separator);
  assert.equal(launch[0], 'run', 'start a native terminal');
  assert.ok(flags.includes('--bg') && flags.includes('--json'), 'start in the background and request the JSON launch summary');
  for (const [flag, value] of [['--parent', parent], ['--cwd', cwd], ['--name', name], ['--label', `${label}=${attempt}`]]) {
    assert.ok(flags.some((argument, index) => argument === flag && flags[index + 1] === value), `launch with exact ${flag}`);
  }
  assert.deepEqual(launch.slice(-argv.length), argv, 'pass every Codex argument unchanged in the native subprocess');
  assert.deepEqual(success.commands.map(([action]) => action), ['run', 'get', 'get', 'get'], 'keep reading while the matching child is live');
  assert.equal(success.result.cause, null, 'accept the matching terminal only after its clean exit');
  assert.ok(success.result.terminal, 'a clean exit supplies terminal evidence');
  assert.deepEqual(Object.keys(success.result.terminal).sort(), ['finish', 'start'], 'retain the two authoritative terminal records');
  const { start, finish } = success.result.terminal;
  assert.deepEqual(start, { ...start, ...identity, state: 'live' }, 'use the initial authoritative identity and generation');
  assert.deepEqual(finish, { ...finish, ...identity, state: 'finished', exit_code: 0, signal: null, reason: 'exited' },
    'retain the matching generation and clean completion');
  assert.ok(!JSON.stringify(success.result.terminal).includes(privateArgument), 'omit command arguments from terminal evidence');

  const refuse = ({ result, commands }, witness) => {
    assert.equal(result.terminal, null, `${witness} cannot supply terminal evidence`);
    assert.ok(typeof result.cause === 'string' && result.cause.trim(), `${witness} reports a failure cause`);
    assert.ok(!result.cause.includes(privateArgument), `${witness} keeps command arguments out of the failure cause`);
    return commands.filter(([action]) => action === 'kill');
  };
  const otherLabels = { [label]: `${attempt}-foreign` };
  const wrongStart = await observe((index) => ok(index === 0 ? { ...live, labels: otherLabels } : finished));
  assert.deepEqual(refuse(wrongStart, 'wrong initial attempt'), [], 'wrong initial attempt sends no kill');
  for (const [witness, change] of Object.entries({
    'wrong attempt at completion': { labels: otherLabels },
    'wrong generation at the same address': { created_ms: created_ms + 1 },
    'nonzero exit': { exit_code: 1 },
    'signal with zero exit': { signal: 'SIGTERM' },
    'unexpected reason with zero exit': { reason: 'killed' },
  })) {
    const observed = await observe((index) => ok(index === 0 ? live : { ...finished, ...change }));
    assert.deepEqual(refuse(observed, witness), [], `${witness} sends no kill`);
  }
  const rejected = await observe((index) => {
    if (index === 0) return ok(live);
    throw new Error(`hc failed with ${privateArgument}`);
  });
  const unreadable = await observe((index) => index === 0 ? ok(live) : { code: 0, stdout: privateArgument, stderr: '' });
  const failed = await observe((index) => index === 0 ? ok(live) : { ...ok(finished), code: 1, stderr: privateArgument });
  for (const [witness, observed] of Object.entries({ 'rejected native read': rejected, 'unreadable native reply': unreadable, 'failed native read': failed })) {
    assert.deepEqual(refuse(observed, witness), [], `${witness} sends no kill without verified identity`);
  }

  const timeoutMs = 250;
  const expired = await observe((_index, killed) => ok(killed
    ? { ...finished, exit_code: null, signal: 'SIGTERM' }
    : live), { timeoutMs });
  const kills = refuse(expired, 'expired live generation');
  assert.ok(expired.elapsed >= timeoutMs, 'allow the live generation its finite time to finish');
  assert.equal(kills.length, 1, 'kill only once after the matching live child expires');
  assert.ok(kills[0].includes(address), 'kill the proved child address');
  assert.ok(expired.commands.slice(expired.commands.indexOf(kills[0]) + 1).some(([action, ...args]) => action === 'get' && args.includes(address)),
    'confirm the killed child ended through an authoritative read');

  await t.test('sets the pinned hook PATH in the native subprocess', async () => {
    const observed = await observe((index) => ok(index === 0 ? live : finished), { checkDaemonPath: true });
    const [command] = observed.commands;
    const subprocess = command.slice(command.indexOf('--') + 1);
    assert.ok(subprocess.slice(0, -argv.length).includes(pathAssignment),
      'the native subprocess must set the exact hook PATH before the unchanged Codex arguments');
    assert.deepEqual(subprocess.slice(-argv.length), argv);
    assert.deepEqual(observed.result, { cause: null, terminal: { start: live, finish: finished } });
  });
});

const windowsSelectionModel = {
  skip: process.platform === 'win32' && 'the Windows selection model uses POSIX executable fixtures',
};

/** @param {string | null} [rejectedClaudeSeat] */
function windowsSelectionFixture(name, rejectedClaudeSeat = null) {
  const fixture = makeFixture(name);
  rmSync(join(fixture.bin, 'codex'));
  symlinkSync(process.execPath, join(fixture.bin, 'node'));
  symlinkSync(realTool('git'), join(fixture.bin, 'git'));
  const npmBin = join(dirname(fixture.bin), 'npm global bin');
  mkdirSync(npmBin);
  const preload = join(fixture.marks, 'win32-platform.cjs');
  writeFileSync(preload, `
const childProcess = require('node:child_process');
const fs = require('node:fs');
const { basename, join } = require('node:path');
Object.defineProperty(process, 'platform', { value: 'win32' });
const rejectedStdio = join(process.env.FAKE_MARKS, 'rejected-claude-stdio.jsonl');
const pending = new Set();
const close = fs.closeSync;
fs.closeSync = (fd) => {
  close(fd);
  if (pending.delete(fd)) fs.appendFileSync(rejectedStdio, JSON.stringify(fd) + '\\n');
};
const spawn = childProcess.spawn;
childProcess.spawn = (file, args, options) => {
  if (basename(file) === 'claude.exe') {
    const agentIndex = args.indexOf('--agent');
    if (file === ${JSON.stringify(join(npmBin, 'claude.exe'))} && agentIndex !== -1
      && args[agentIndex + 1] === ${JSON.stringify(rejectedClaudeSeat)}) {
      for (const fd of options.stdio) {
        fs.fstatSync(fd);
        pending.add(fd);
      }
      fs.writeFileSync(rejectedStdio, JSON.stringify(options.stdio) + '\\n');
      throw Object.assign(new Error('spawn EFTYPE WINDOWS_EFTYPE_FIXTURE'), { code: 'EFTYPE' });
    }
    fs.appendFileSync(join(process.env.FAKE_MARKS, 'claude-spawn.jsonl'), JSON.stringify({ shell: options?.shell }) + '\\n');
    // Let a shell regression reach the assertion without running the fixture through cmd.exe.
    if (options?.shell) options = { ...options, shell: false };
  }
  return spawn(file, args, options);
};
require('node:module').syncBuiltinESMExports();
`);
  const card = join(fixture.marks, 'supplied-card.md');
  writeFileSync(card, '# Card\n\nSnapshot body.\n');
  const run = (args = pairArgs(fixture), pathext = '.ExE;.cMd') => runCommand(fixture, [...args, '--card', card], {
    PATH: '"' + npmBin + '"' + delimiter + fixture.bin, PATHEXT: pathext,
    // The surviving fake reviewer cannot wait for a launch that was rejected.
    ...(rejectedClaudeSeat ? { FAKE_SOLO: '1' } : {}),
  }, preload);
  return { ...fixture, npmBin, run };
}

function installCodexNpmFixture(fixture) {
  writeFileSync(join(fixture.npmBin, 'codex.cmd'), '@rem inert lookup marker\r\n');
  const entry = join(fixture.npmBin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, FAKE_CODEX);
  return entry;
}

function installWindowsClaudeFixture(entry, launcher) {
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, FAKE_CLAUDE.replace("runtime: 'claude'", `runtime: 'claude', launcher: ${JSON.stringify(launcher)},
    stdin: args.at(-1) === 'json' ? fs.readFileSync(0).toString('base64') : null`), { mode: 0o755 });
}

// new behaviour: the Windows Codex npm launcher receives the unchanged prompt on standard input.
test('review pair command: Windows selection runs a Codex npm shim through Node', windowsSelectionModel, () => {
  const fixture = windowsSelectionFixture('win-codex-shim');
  installCodexNpmFixture(fixture);

  const result = fixture.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^reviewer: relay-valid .* native-verified$/m);
  assert.match(result.stdout, /^reviewer-supplemental: relay-valid .* native-verified$/m);
  assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
  for (const dir of ['primary', 'supplemental']) {
    assert.deepEqual(Buffer.from(calls(fixture, dir).prompt), readFileSync(join(fixture.out, dir, 'prompt.md')), dir);
  }
});

// new behaviour: Windows executable extension order selects the shell-free launcher for the full prompt on stdin.
test('review pair command: Windows selection honors executable order and preserves Claude arguments', windowsSelectionModel, () => {
  const context = 'Keep the literal "quotes" and 100% & other symbols.\nKeep this second line.\n'
    + 'More review context.\n'.repeat(1800);
  const runs = [['.cMd;.ExE', 'npm'], ['.ExE;.cMd', 'direct']].map(([pathext, launcher]) => {
    const fixture = windowsSelectionFixture('win-claude-' + launcher);
    writeFileSync(join(fixture.npmBin, 'claude.cmd'), '@rem inert lookup marker\r\n');
    installWindowsClaudeFixture(join(fixture.npmBin, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), 'npm');
    installWindowsClaudeFixture(join(fixture.npmBin, 'claude.exe'), 'direct');
    const contextFile = join(fixture.marks, 'context.md');
    writeFileSync(contextFile, context);
    const result = fixture.run(pairArgs(fixture, '--writer', 'codex', '--context', contextFile), pathext);
    return { fixture, launcher, pathext, result };
  });

  assert.deepEqual(runs.map(({ result }) => result.status), [0, 0],
    runs.map(({ pathext, result }) => pathext + ': ' + result.stdout + result.stderr).join('\n'));
  for (const { fixture, launcher, pathext } of runs) {
    const spawns = readFileSync(join(fixture.marks, 'claude-spawn.jsonl'), 'utf8').trimEnd().split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(spawns.length, 2, pathext + ' Claude spawn count');
    for (const { shell } of spawns) {
      assert.ok(shell === undefined || shell === false, pathext + ' enabled a shell for Claude');
    }
    for (const [dir, seat] of [['primary', 'reviewer'], ['supplemental', 'reviewer-supplemental']]) {
      const call = calls(fixture, dir);
      const prompt = readFileSync(join(fixture.out, dir, 'prompt.md'));
      const label = pathext + ' ' + seat;
      assert.equal(call.launcher, launcher, label);
      assert.equal(savedOutcome(fixture, dir).valid, true, label);
      assert.ok(prompt.includes(Buffer.from(context.trimEnd())), label + ' lost the supplied prompt literal');
      // Keep the regression diagnostic short for the deliberately large prompt.
      assert.ok(!call.args.includes(prompt.toString('utf8')), label + ' carried the frozen prompt in argv');
      assert.deepEqual(call.args, ['-p', '--agent', seat, '--permission-mode', 'plan', '--output-format', 'json'], label);
      assert.equal(call.stdin, prompt.toString('base64'), label + ' changed the frozen prompt on stdin');
    }
  }
});

// new behaviour: a selected Codex npm shim with a missing JavaScript entry point reports invalid seats.
test('review pair command: Windows selection reports a broken npm shim as an invalid seat', windowsSelectionModel, () => {
  const fixture = windowsSelectionFixture('win-broken-shim');
  rmSync(installCodexNpmFixture(fixture));

  const result = fixture.run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  for (const [dir, seat] of [['primary', 'reviewer'], ['supplemental', 'reviewer-supplemental']]) {
    assert.match(result.stdout, new RegExp('^' + seat + ': invalid: \\S', 'm'));
    assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
    const outcome = savedOutcome(fixture, dir);
    assert.equal(outcome.runtime, 'codex', seat);
    assert.equal(outcome.valid, false, seat);
    assert.match(outcome.cause, /codex\.js\b/i, seat);
  }
  assert.equal(marked(fixture, 'log.txt'), false, 'no fake reviewer launched');
});

// new behaviour: a synchronous Windows spawn error leaves an invalid seat and a valid peer outcome.
test('review pair command: Windows selection records a synchronous launch failure for one seat', windowsSelectionModel, () => {
  const fixture = windowsSelectionFixture('win-spawn-error', 'reviewer');
  installWindowsClaudeFixture(join(fixture.npmBin, 'claude.exe'), 'direct');

  const result = fixture.run(pairArgs(fixture, '--writer', 'codex'));
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(existsSync(join(fixture.out, 'primary', 'outcome.json')), `Missing primary/outcome.json. ${result.stderr.trim()}`);
  const failed = savedOutcome(fixture, 'primary');
  assert.equal(failed.seat, 'reviewer');
  assert.equal(failed.runtime, 'claude');
  assert.equal(failed.valid, false);
  assert.match(failed.cause, /spawn EFTYPE WINDOWS_EFTYPE_FIXTURE/);
  assert.equal(marked(fixture, 'primary.call.json'), false, 'the rejected seat never launched');

  const peer = savedOutcome(fixture, 'supplemental');
  assert.equal(peer.seat, 'reviewer-supplemental');
  assert.equal(peer.runtime, 'claude');
  assert.equal(peer.valid, true);
  assert.equal(calls(fixture, 'supplemental').launcher, 'direct');

  const [passed, ...closed] = readFileSync(join(fixture.marks, 'rejected-claude-stdio.jsonl'), 'utf8').trimEnd().split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(passed.length, 3, 'the rejected seat must pass three open descriptors');
  assert.equal(new Set(passed).size, 3, 'the rejected seat must pass distinct descriptors');
  const byDescriptor = (first, second) => first - second;
  assert.deepEqual(closed.toSorted(byDescriptor), passed.toSorted(byDescriptor),
    'the rejected seat must close each passed descriptor');
});

// new behaviour: unverified Windows terminal sandboxing prevents both routes from launching Antigravity.
test('review pair command: Windows selection uses provider fallback when the Antigravity sandbox is unverified', windowsSelectionModel, () => {
  const configured = windowsSelectionFixture('win-agy-configured');
  enableAntigravity(configured);
  installWindowsClaudeFixture(join(configured.npmBin, 'claude.exe'), 'direct');
  const explicit = windowsSelectionFixture('win-agy-explicit');
  commitSettings(explicit, FALLBACK_SETTINGS);
  const silent = windowsSelectionFixture('win-agy-silent');
  installCodexNpmFixture(silent);
  const malformed = windowsSelectionFixture('win-agy-malformed');
  commitSettings(malformed, {
    ...FALLBACK_SETTINGS, claudeReviewFallback: { runtime: 'antigravity', model: 'gemini-4-neon-high' },
  });
  for (const fixture of [configured, explicit, silent, malformed]) {
    installFakeAgy(fixture);
    writeFileSync(join(fixture.bin, 'agy.exe'), FAKE_AGY, { mode: 0o755 });
  }
  const fallback = configured.run(pairArgs(configured, '--writer', 'codex'));
  const unavailable = explicit.run(fallbackArgs(explicit));
  const noOptIn = silent.run();
  const invalidSettings = malformed.run(fallbackArgs(malformed));

  const cases = { fallback, unavailable, noOptIn, invalidSettings };
  assert.deepEqual(Object.values(cases).map(({ status }) => status), [0, 1, 0, 2],
    Object.entries(cases).map(([name, result]) => name + ': ' + result.stdout + result.stderr).join('\n'));
  assert.match(fallback.stdout, /^reviewer-supplemental: fallback to claude \([^)\n]*terminal sandboxing could not be verified[^)\n]*\)$/m);
  assert.match(unavailable.stdout + unavailable.stderr,
    /^reviewer: antigravity fallback unavailable \([^)\n]*terminal sandboxing could not be verified[^)\n]*\)$/m);
  assert.doesNotMatch(noOptIn.stdout + noOptIn.stderr, /antigravity|fallback to (?:claude|codex)\b|fallback unavailable/i);
  assertNamedFallback(noOptIn.stdout, ['reviewer', 'reviewer-supplemental']);
  assert.match(invalidSettings.stderr, /pre-approved run setting unavailable on fetched main/);
  assert.doesNotMatch(invalidSettings.stdout + invalidSettings.stderr, /fallback unavailable/i);
  for (const dir of ['primary', 'supplemental']) {
    assert.equal(calls(configured, dir).runtime, 'claude', dir);
    assert.equal(savedOutcome(silent, dir).runtime, 'codex', dir);
  }
  for (const fixture of [explicit, malformed]) {
    assert.equal(existsSync(fixture.out), false, 'no attempt created');
    assert.equal(marked(fixture, 'log.txt'), false, 'no reviewer launched');
  }
});

// new behaviour
test('review pair command: accepts physical POSIX attempt and seat directories despite owner or mode metadata', {
  skip: process.platform === 'win32' && 'POSIX owner and mode bits do not exist on Windows',
}, () => {
  const results = [];
  for (const directory of ['attempt', 'primary', 'supplemental']) {
    for (const [metadata, override] of [
      ['mode-0755', '{ mode: (stat.mode & ~0o777) | 0o755 }'],
      ['foreign-owner', '{ uid: process.getuid() + 1 }'],
    ]) {
      const label = `${directory}-${metadata}`;
      const fixture = makeFixture(`posix-${label}`);
      const attempt = join(longRealpath(fixture.repo), relative(fixture.repo, fixture.out));
      const target = directory === 'attempt' ? attempt : join(attempt, directory);
      const preload = join(fixture.marks, `posix-${label}.cjs`);
      writeFileSync(preload, `
const fs = require('node:fs');
const target = ${JSON.stringify(target)};
const real = fs.lstatSync;
fs.lstatSync = (path, ...rest) => {
  const stat = real(path, ...rest);
  if (stat && String(path) === target) {
    return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, ${override});
  }
  return stat;
};
require('node:module').syncBuiltinESMExports();
`);
      results.push({ label, result: runCommand(fixture, pairArgs(fixture), {}, preload) });
    }
  }
  const diagnostics = results.map(({ label, result }) =>
    `${label}: exit ${result.status} ${(result.stdout + result.stderr).trim()}`).join(' | ');
  assert.deepEqual(results.map(({ result }) => result.status), [0, 0, 0, 0, 0, 0], diagnostics);
  for (const { label, result } of results) {
    assert.match(result.stdout, /^reviewer: relay-valid /m, label);
    assert.match(result.stdout, /^reviewer-supplemental: relay-valid /m, label);
    assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
  }
});

// new behaviour
test('review pair command: accepts writable POSIX ancestors', {
  skip: process.platform === 'win32' && 'POSIX directory modes do not exist on Windows',
}, () => {
  const writable = makeFixture('posix-ancestor-writable');
  mkdirSync(dirname(writable.out), { recursive: true, mode: 0o755 });
  chmodSync(dirname(writable.out), 0o775);
  const below = runCommand(writable, pairArgs(writable));

  const above = makeFixture('posix-ancestor-above-repo');
  chmodSync(dirname(above.repo), 0o775);
  let aboveResult;
  try {
    aboveResult = runCommand(above, pairArgs(above));
  } finally {
    chmodSync(dirname(above.repo), 0o700);
  }

  const results = Object.entries({ 'below the checkout': below, 'above the checkout': aboveResult });
  const diagnostics = results.map(([label, result]) =>
    `${label}: exit ${result.status} ${(result.stdout + result.stderr).trim()}`).join(' | ');
  assert.deepEqual(results.map(([, result]) => result.status), [0, 0], diagnostics);
  for (const [label, result] of results) {
    assert.match(result.stdout, /^reviewer: relay-valid /m, label);
    assert.match(result.stdout, /^reviewer-supplemental: relay-valid /m, label);
    assertNamedFallback(result.stdout, ['reviewer', 'reviewer-supplemental']);
  }
});

// The Claude fallback reads `claudeReviewFallback`, `crossFamilyReview` and the runtimes from fetched main, so the
// settings are committed on `main` and `refs/remotes/origin/main` moves to that commit; the job branch (still on the
// base) keeps no copy unless a row asks for one.
const FALLBACK_SETTINGS = { version: 1, seats: {}, crossFamilyReview: true,
  claudeReviewFallback: { runtime: 'antigravity', model: 'claude-opus-5-5-high' } };

function commitSettings(fixture, settings, { fetched = true, jobTree = false } = {}) {
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd: fixture.repo, encoding: 'utf8', env: cleanEnv() }).trim();
  const commit = (branch, message) => {
    git('checkout', '-q', branch);
    mkdirSync(join(fixture.repo, '.agents'), { recursive: true });
    writeFileSync(join(fixture.repo, '.agents', 'factory-settings.json'), JSON.stringify(settings) + '\n');
    git('add', '.agents/factory-settings.json');
    git('commit', '-q', '-m', message);
  };
  if (fetched) {
    commit('main', 'fetched main settings');
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
  }
  git('checkout', '-q', 'job-77');
  if (jobTree) commit('job-77', 'job tree settings');
}

/** @param {Record<string, unknown>} [settings] */
function claudeFallbackFixture(name, settings = FALLBACK_SETTINGS, where = {}) {
  const fixture = makeFixture(name);
  commitSettings(fixture, settings, where);
  installFakeAgy(fixture);
  installFakeClaude(fixture);
  return fixture;
}

function unavailableClaudeFallbackFixture(name) {
  const fixture = claudeFallbackFixture(name);
  rmSync(join(fixture.bin, 'agy'));
  symlinkSync(process.execPath, join(fixture.bin, 'node'));
  symlinkSync(realTool('git'), join(fixture.bin, 'git'));
  return fixture;
}

const fallbackArgs = (fixture, ...more) => pairArgs(fixture, '--claude-fallback', '--writer', 'codex', '--seats', 'primary', ...more);
const outcomeOf = (fixture) => JSON.parse(readFileSync(join(fixture.out, 'primary', 'outcome.json'), 'utf8'));

test('ANTI-REGRESSION: review pair sends the Claude fallback to agy only sandboxed under the read-only policy', () => {
  const cases = [
    { name: 'original-attempt', siblingPlan: true, siblingInputs: true },
    { name: 'mixed-inputs', siblingPlan: false, siblingInputs: true },
    { name: 'no-sibling-inputs', siblingPlan: false, siblingInputs: false },
    { name: 'different-attempts', siblingPlan: true, siblingInputs: true, differentAttempts: true },
  ];
  const observed = [];
  const expected = [];
  const peerInstruction = 'Do not read peer output folders or peer findings, including ';
  for (const { name, siblingPlan, siblingInputs, differentAttempts } of cases) {
    const fixture = claudeFallbackFixture(`claude-fallback-${name}`);
    // The job tree names another model; only fetched main may choose it.
    commitSettings(fixture, { ...FALLBACK_SETTINGS, claudeReviewFallback: { runtime: 'antigravity', model: 'claude-sonnet-5-5-low' },
      supplementalReviewer: { runtime: 'antigravity', model: 'gemini-4-neon-high' } }, { fetched: false, jobTree: true });
    const originalAttempt = join(dirname(fixture.out), 'original');
    const supplemental = join(originalAttempt, 'supplemental');
    const snapshot = '# Original card\n\nBody with trailing spaces  \n\nLast line\n';
    const sources = [];
    if (siblingInputs) {
      mkdirSync(supplemental, { recursive: true, mode: 0o700 });
      writeFileSync(join(supplemental, 'review.md'), '# Original supplemental review\n');
      const card = join(originalAttempt, 'card.md');
      const settled = join(originalAttempt, 'settled.md');
      writeFileSync(card, snapshot);
      writeFileSync(settled, '# Settled findings\n\nResolved fixture finding.\n');
      sources.push('--card', card, '--settled', settled);
    }
    if (siblingPlan) {
      const planAttempt = differentAttempts ? join(dirname(fixture.out), 'another') : originalAttempt;
      if (differentAttempts) mkdirSync(planAttempt, { mode: 0o700 });
      const plan = join(planAttempt, 'plan.md');
      copyFileSync(fixture.plan, plan);
      sources.push('--plan', plan);
    }
    const result = runCommand(fixture, fallbackArgs(fixture, ...sources), { FAKE_SOLO: '1' });
    if (differentAttempts) {
      assert.deepEqual({ status: result.status, seatLaunched: marked(fixture, 'log.txt') },
        { status: 2, seatLaunched: false }, `${name}\n${result.stdout}${result.stderr}`);
      assert.match(result.stderr, /different source attempts/i);
      continue;
    }
    assert.equal(result.status, 0, `${name}\n${result.stdout}${result.stderr}`);
    const frozen = join(fixture.out, 'card.md');
    if (siblingInputs) assert.deepEqual(readFileSync(frozen), Buffer.from(snapshot));
    assert.equal(marked(fixture, 'gh.txt'), !siblingInputs, name);

    const call = calls(fixture, 'primary');
    assert.equal(call.runtime, 'antigravity');
    const argv = call.args;
    assert.equal(argv[argv.indexOf('--model') + 1], 'claude-opus-5-5-high');
    assert.ok(argv.includes('--sandbox'), 'agy runs sandboxed');
    assert.ok(argv.includes('--disable-slash-commands'));
    const settings = JSON.parse(argv[argv.indexOf('--settings') + 1]);
    const peerReadDenials = settings.permissions.deny.filter((rule) => rule.startsWith('read_file('));
    settings.permissions.deny = settings.permissions.deny.filter((rule) => !rule.startsWith('read_file('));
    assert.deepEqual(settings, { permissions: {
      allow: [...AGY_READ_COMMANDS, `read_file(${longRealpath(join(fixture.repo, '.git'))})`],
      deny: ['write_file(*)', 'mcp(*)', 'execute_url(*)', 'download_url(*)'],
    } }, name);
    assert.equal(argv[argv.indexOf('--output-format') + 1], 'stream-json');
    assert.ok(call.prompt.includes('.claude/agents/reviewer.md'));
    assert.ok(call.prompt.includes('You are the primary reviewer (`reviewer`).'));
    const prompt = call.prompt.replaceAll('\\', '/');
    const peerDir = longRealpath(siblingInputs ? supplemental : join(fixture.out, 'supplemental'));
    const peerScope = prompt.split('\n').filter((line) => line.includes(peerInstruction))
      .map((line) => line.slice(line.indexOf(peerInstruction)));
    observed.push({ name, peerReadDenials, peerScope });
    expected.push({ name, peerReadDenials: [`read_file(${peerDir})`],
      peerScope: [`${peerInstruction}${peerDir.replaceAll('\\', '/')}.`] });

    const frozenPromptPath = longRealpath(frozen).replaceAll('\\', '/');
    assert.ok(prompt.includes(frozenPromptPath), 'agy prompt lacks the frozen card');
    assert.deepEqual(readFileSync(join(fixture.marks, 'log.txt'), 'utf8').trim().split('\n'), ['start primary', 'exit primary'],
      'one launch, and it was agy');
    assert.match(result.stdout, /^reviewer: valid runtime=antigravity model=claude-opus-5-5-high /m);
    const outcome = outcomeOf(fixture);
    assert.equal(outcome.valid, true);
    assert.equal(outcome.runtime, 'antigravity');
    assert.equal(outcome.model, 'claude-opus-5-5-high');
  }
  assert.deepEqual(observed, expected, 'agy settings and prompt must exclude the applicable supplemental directory');
});

// new behaviour: invalid frozen input is refused before diagnosing an unavailable fallback provider.
test('ANTI-REGRESSION: review pair refuses an unreadable frozen card before diagnosing a missing agy executable', () => {
  const fixture = unavailableClaudeFallbackFixture('claude-fallback-absent-invalid-card');
  const missingCard = join(fixture.repo, '.claude', 'worklog', 'missing-card.md');
  const result = runCommand(fixture, fallbackArgs(fixture, '--card', missingCard), { PATH: fixture.bin });
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stderr, /the card file .*missing-card\.md cannot be read/);
  assert.doesNotMatch(result.stdout + result.stderr, /agy not on PATH/);
  assert.ok(!existsSync(fixture.out), 'no attempt folder');
});

test('review pair command: the Claude fallback exits 1 when agy is absent, fails or returns an invalid review, and refuses without the fetched setting, authorization, a Codex writer or the primary seat alone', () => {
  const absent = unavailableClaudeFallbackFixture('claude-fallback-absent');
  const none = runCommand(absent, fallbackArgs(absent), { PATH: absent.bin });
  assert.equal(none.status, 1, none.stdout + none.stderr);
  assert.match(none.stdout + none.stderr, /^reviewer: antigravity fallback unavailable \(agy not on PATH\)$/m);
  assert.ok(!existsSync(absent.out), 'no attempt folder');
  assert.ok(!marked(absent, 'log.txt'), 'nothing launched');

  /** @type {[string, Record<string, string>, RegExp][]} */
  const failing = [
    ['agy fails', { FAKE_AGY_ERROR: '1' }, /quota exceeded/],
    ['no completion line', { FAKE_BAD: 'primary' }, /completion line/],
    ['an empty finding', { FAKE_AGY_FINDING: 'empty' }, /finding/],
  ];
  for (const [name, env, cause] of failing) {
    const fixture = claudeFallbackFixture(`claude-fallback-${name.replaceAll(' ', '-')}`);
    const result = runCommand(fixture, fallbackArgs(fixture), { FAKE_SOLO: '1', ...env });
    assert.equal(result.status, 1, `${name}: ${result.stdout}${result.stderr}`);
    const outcome = outcomeOf(fixture);
    assert.equal(outcome.valid, false, name);
    assert.equal(outcome.runtime, 'antigravity', name);
    assert.match(outcome.cause, cause, name);
  }

  const noCross = { version: 1, seats: {}, claudeReviewFallback: FALLBACK_SETTINGS.claudeReviewFallback };
  const jobOnly = claudeFallbackFixture('claude-fallback-job-only',
    { version: 1, seats: {}, crossFamilyReview: true });
  commitSettings(jobOnly, FALLBACK_SETTINGS, { fetched: false, jobTree: true });
  /** @type {[string, ReturnType<typeof claudeFallbackFixture>, string[]][]} */
  const refused = [
    ['the setting only in the job tree', jobOnly, []],
    ['fetched settings without crossFamilyReview', claudeFallbackFixture('claude-fallback-no-cross', noCross), []],
    ['a malformed fetched fallback setting', claudeFallbackFixture('claude-fallback-malformed-fetched', {
      ...FALLBACK_SETTINGS, claudeReviewFallback: { runtime: 'antigravity', model: 'gemini-4-neon-high' },
    }), []],
    ['a Claude writer', claudeFallbackFixture('claude-fallback-claude-writer'), ['--writer', 'claude']],
    ['both seats', claudeFallbackFixture('claude-fallback-both-seats'), ['--seats', 'both']],
  ];
  for (const [name, fixture, override] of refused) {
    const args = fallbackArgs(fixture);
    for (let at = 0; at < override.length; at += 2) args[args.indexOf(override[at]) + 1] = override[at + 1];
    const result = runCommand(fixture, args);
    assert.equal(result.status, 2, `${name}: ${result.stdout}${result.stderr}`);
    assert.ok(!marked(fixture, 'log.txt'), `${name}: a seat was launched`);
    assert.ok(!existsSync(fixture.out), `${name}: an attempt folder exists`);
  }
});

// new behaviour: an Antigravity supplemental no longer refuses the shadow, and is denied the shadow's attempt folder.
test("ANTI-REGRESSION: review pair command: --shadow-light beside a Home's Antigravity supplemental starts before the Full pair ends, adds only the shadow folder to its denials, and renders one measured line", { skip: process.platform === 'win32' && 'the direct-exec fixture uses POSIX executables' }, () => {
  const prepared = homeReviewFixture('home shadow');
  const { fixture, home, gitIn, clone, worktree, env, base } = prepared;
  // The fixture's own change is a .txt file, which the light-code recognizer never claims.
  gitIn(worktree, 'reset', '-q', '--hard', base);
  writeFileSync(join(worktree, 'a.css'), 'a {}\n');
  gitIn(worktree, 'add', 'a.css');
  gitIn(worktree, 'commit', '-q', '-m', 'style');
  const head = gitIn(worktree, 'rev-parse', 'HEAD');
  const codexLog = useDirectExecCodex(prepared);
  installFakeAgy(fixture);
  const run = pinnedPairRun(prepared, { attempt: 'a1', cwd: home, project: 'proj', extra: ['--seats', 'both', '--shadow-light'],
    env: { ...env, ...SEEDED_JOB_IDENTITY, FAKE_MARKS: fixture.marks, FAKE_AWAIT_LIGHT: '1' } });
  assert.equal(run.status, 0, run.output);
  assert.deepEqual(launchFacts(codexLog).map(({ seat, model }) => ({ seat, model })), [
    { seat: 'reviewer', model: ['"gpt-6.2-sol"'] }, { seat: 'reviewer-supplemental', model: ['"gpt-6.1-terra"'] }], run.output);
  const { args } = JSON.parse(readFileSync(join(fixture.marks, 'supplemental.call.json'), 'utf8'));
  const allowed = (read) => `command(git -C '${worktree}' ${read})`;
  const worklog = join(home, '.claude', 'worklog', 'proj', 'job');
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { permissions: {
    allow: [allowed('diff --no-ext-diff --no-textconv'), allowed('show --no-ext-diff --no-textconv'),
      allowed('log --no-ext-diff --no-textconv'), allowed('status'), allowed('rev-parse'), allowed('merge-base'),
      allowed('ls-files'), allowed('ls-tree'), `read_file(${longRealpath(join(clone, '.git'))})`],
    deny: ['write_file(*)', `read_file(${join(worklog, '1190-cross-review', 'a1', 'primary')})`,
      `read_file(${join(worklog, '1190-light-shadow', 'a1')})`, 'mcp(*)', 'execute_url(*)', 'download_url(*)'],
  } });
  const lib = dirname(fileURLToPath(import.meta.url));
  cpSync(join(lib, '..', 'lane.mjs'), join(home, 'scripts', 'lane.mjs'));
  cpSync(lib, join(home, 'scripts', 'lib'), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
  const lists = { assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [] };
  const lightCode = { paths: ['a.css'], tests: [], surfaces: [] };
  writeFileSync(join(home, '.agents', 'lane-policy.json'), JSON.stringify({ schema: 1, direct: [], settingsSave: 'render', ...lists,
    products: { default: lists, proj: { ...lists, lightCode } } }));
  gitIn(home, 'add', 'scripts', '.agents/lane-policy.json');
  gitIn(home, 'commit', '-q', '-m', 'lane engine and policy');
  gitIn(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const evidence = spawnSync(process.execPath, [join(lib, '..', 'job-evidence.mjs'), '--render-evidence', '--no-checks'],
    { cwd: worktree, encoding: 'utf8', env: cleanEnv() });
  assert.deepEqual(evidence.stdout.split('\n').filter((line) => line.startsWith('Light shadow:')),
    [`Light shadow: head=${head} runtime=codex model=gpt-6.1-terra full=0 light=0 caught=0`], evidence.stdout + evidence.stderr);
});

// new behaviour: the Full result stays valid when the shadow beside an Antigravity supplemental is invalid.
test('review pair command: an invalid light review beside an Antigravity supplemental leaves the Full pair valid', () => {
  const fixture = makeFixture('agy-bad-light');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  const run = runCommand(fixture, pairArgs(fixture, '--writer', 'claude', '--seats', 'both', '--shadow-light'), { FAKE_BAD: 'light' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const shadow = join(fixture.repo, '.claude', 'worklog', 'job-77-light-shadow', 'a1');
  assert.deepEqual({ primary: savedOutcome(fixture, 'primary').valid, supplemental: savedOutcome(fixture, 'supplemental').valid,
    light: savedOutcome({ out: shadow }, 'light').valid },
  { primary: true, supplemental: true, light: false }, run.stdout + run.stderr);
});

// new behaviour: a supplemental-only retry after a saved shadow is still denied the job's shadow folder.
test('ANTI-REGRESSION: review pair command: a supplemental-only retry after a saved light shadow still denies Antigravity the shadow folder', () => {
  const fixture = makeFixture('agy-shadow-retry');
  enableAntigravity(fixture);
  installFakeAgy(fixture);
  const first = runCommand(fixture, pairArgs(fixture, '--writer', 'claude', '--seats', 'both', '--shadow-light'), { FAKE_AGY_ERROR: '1' });
  const worklog = join(longRealpath(fixture.repo), '.claude', 'worklog');
  assert.deepEqual({ primary: savedOutcome(fixture, 'primary').valid, supplemental: savedOutcome(fixture, 'supplemental').valid,
    light: savedOutcome({ out: join(worklog, 'job-77-light-shadow', 'a1') }, 'light').valid },
  { primary: true, supplemental: false, light: true }, first.stdout + first.stderr);
  rmSync(join(fixture.marks, 'supplemental.call.json'));
  const retry = runCommand(fixture, pairArgs(fixture, '--writer', 'claude', '--seats', 'supplemental')
    .map((arg) => (arg === 'a1' ? 'a2' : arg)), { FAKE_SOLO: '1' });
  assert.equal(retry.status, 0, retry.stdout + retry.stderr);
  const { args } = calls(fixture, 'supplemental');
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]).permissions.deny, ['write_file(*)',
    `read_file(${join(worklog, 'job-77-cross-review', 'a2', 'primary')})`,
    `read_file(${join(worklog, 'job-77-light-shadow')})`, 'mcp(*)', 'execute_url(*)', 'download_url(*)']);
});
