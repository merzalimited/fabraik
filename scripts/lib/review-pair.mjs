// review-pair.mjs — freezes inputs once, launches the primary and supplemental cross-review seats
// (Codex, Claude via --writer codex, and optional Antigravity), and validates each output.
//
// Exit 0: every selected seat is valid. Exit 1: a seat is invalid or a read or launch failed. Exit 2: bad
// usage, a dirty tree, owed or invalid pre-review evidence, an unsafe or existing attempt path or a malformed
// seat/settings file, with nothing launched.
//
// Before any attempt folder it prints `job-evidence --pre-review --evidence <file|none> --pending <text>`'s report
// and refuses while the evidence is owed.
//
// --claude-fallback runs the primary `reviewer` on Antigravity Claude (`agy`) when Claude Code is unavailable on a
// Codex-built job. It needs --writer codex, --seats primary and fetched main settings that name both runtimes,
// `crossFamilyReview: true` and `claudeReviewFallback`, whose model it launches; anything else exits 2 with nothing
// launched. Inputs from different original attempts are refused to keep the supplemental review private.
// An unavailable Antigravity launch exits 1 before any attempt folder. A failed or invalid review exits 1.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readlinkSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseReceipt, worklogFileName } from '../run-log.mjs';
import { longRealpath } from './factory-sync.mjs';
import { recordJobEvent } from './job-history.mjs';
import { authorizedClaudeReviewFallback, readFetchedSettings } from './merge-evidence.mjs';
import { LOCAL_HERDR_TERMINAL, treeSettings } from './runtimes.mjs';
import { isNativeThreadId, resolveSqliteHome, verifyDirectNativeReview, verifyNativeReview } from './review-pair-native.mjs';
import { cardRef, LINEAR_IDENTIFIER } from './tracker.mjs';

export const REVIEW_PAIR_USAGE =
  'usage: node scripts/review-pair.mjs --issue <n|key> --attempt <name> --plan <file> --pending <text> --settled <file|none> --evidence <file|none>\n' +
  '                                   [--card <file>] [--context <file>] [--seats both|primary|supplemental] [--writer claude|codex] [--claude-fallback]';

const COMPLETION_LINE = 'review delivered in full';
const SEATS = [
  { seat: 'reviewer', dir: 'primary' },
  { seat: 'reviewer-supplemental', dir: 'supplemental' },
];

// Bad usage or a refused starting state: reported with exit 2, nothing launched.
class UsageError extends Error {}

/**
 * @param {string} text a seat's .toml
 * @param {string} file named in the error
 */
export function seatSettings(text, file) {
  const model = /^model\s*=\s*"([^"]+)"/m.exec(text)?.[1];
  const effort = /^model_reasoning_effort\s*=\s*"([^"]+)"/m.exec(text)?.[1];
  if (!model || !effort) throw new Error(`${file} lacks a model or model_reasoning_effort line`);
  return { model, effort };
}

// An Astra seat's launcher only relays, so it runs on the primary reviewer's settings (codex.md).
export function launcherSettings(seat, primary) {
  return /astra/i.test(seat.model) ? primary : seat;
}

export function launchArgs({ model, effort, resultPath }) {
  return ['--ask-for-approval', 'never', '-c', 'approval_policy="never"', 'exec', '-m', model, '-c', `model_reasoning_effort=${effort}`,
    '-c', 'agents.max_depth=2', '-s', 'read-only', '--skip-git-repo-check', '--json', '-o', resultPath, '-C', '.', '-'];
}

const ANTIGRAVITY_READ_COMMANDS = Object.freeze([
  'command(git diff)',
  'command(git show)',
  'command(git log)',
  'command(git status)',
  'command(git rev-parse)',
  'command(git merge-base)',
  'command(git ls-files)',
  'command(git ls-tree)',
]);

/**
 * Session-only permission policy for Antigravity reviews: allows read-only git inspection commands and a read-only
 * mount of the git common directory, which sandboxed git needs in a linked worktree, and denies file-write/edit
 * tools, external URL/MCP actuation and file reads of the peer folder.
 * Known limit: sandboxed shell commands still have workspace access; this policy bounds Antigravity's
 * direct file/MCP/URL tools and unsandboxed command allowlist.
 * @param {string} gitCommonDir
 * @param {string} [peerDir]
 */
function antigravitySettings(gitCommonDir, peerDir) {
  const deny = ['write_file(*)', 'mcp(*)', 'execute_url(*)', 'download_url(*)'];
  if (peerDir) deny.splice(1, 0, `read_file(${peerDir})`);
  return { permissions: { allow: [...ANTIGRAVITY_READ_COMMANDS, `read_file(${gitCommonDir})`], deny } };
}

/**
 * Antigravity (`agy`) argv for a sandboxed, non-interactive review with tool-level write/peer denies and a
 * read-only mount of the git common directory.
 * @param {{ model: string, prompt: string, gitCommonDir: string, peerDir?: string }} input
 */
export function antigravityArgs({ model, prompt, gitCommonDir, peerDir }) {
  return [
    '--model', model, '--sandbox', '--disable-slash-commands',
    '--settings', JSON.stringify(antigravitySettings(gitCommonDir, peerDir)),
    '--output-format', 'stream-json', '-p', prompt,
  ];
}

/**
 * Claude Code (`claude`) argv for a read-only non-interactive cross-review seat on Codex-built jobs.
 * @param {{ seat: string, prompt?: string }} input
 */
export function claudeArgs({ seat, prompt }) {
  return ['-p', '--agent', seat, '--permission-mode', 'plan', '--output-format', 'json', ...(prompt === undefined ? [] : [prompt])];
}

// Shared frozen-input instructions carried by Codex, Claude and Antigravity review prompts.
function frozenReviewLines({ issue, base, head, outDir, peerDir, plan, pending, extraIsolation = '' }) {
  return [
    `Review frozen base ${base} and head ${head} for issue ${cardRef(issue)}. Inspect \`git diff ${base}...${head}\` and files at ${head}.`,
    `Use the frozen card and comments snapshot at ${outDir}/card.md instead of live issue reads, and the approved plan at ${plan}.`,
    `Still running or already scheduled, so in hand and outside your findings: ${pending}.`,
    `Both reviewers hold the same list of findings earlier passes raised and how each was settled, at ${outDir}/settled.md. ` +
      'It comes from earlier passes and holds no finding of this one; raise a settled finding again only on evidence that ' +
      'changed after the settlement.',
    `${extraIsolation}Inspect only this frozen code and requirements. ` +
      `Do not read peer output folders or peer findings, including ${peerDir}.`,
    'Take no output path: return the review in your final message as one JSON review object under the primary reviewer ' +
      'charter\'s output contract (`findings`, `dismissed`, and a nonblank `failure_trace`). Each dismissal must have a nonblank ' +
      `string \`candidate\` and \`reason\`. End with the charter completion line \`${COMPLETION_LINE}\`.`,
  ];
}

/**
 * Shared direct review dispatch for Claude Code seats and standalone Herdr Codex reviewers.
 * @param {{ seat: string, issue: number|string, base: string, head: string, outDir: string, peerDir: string,
 *   plan: string, pending: string, context?: string }} input
 */
export function buildReviewDispatch(input) {
  const lines = frozenReviewLines(input);
  if (input.context) lines.push(input.context);
  return `${lines.join('\n\n')}\n`;
}

/**
 * Prompt for an Antigravity reviewer. Unlike Codex, `agy` runs the review directly
 * without a nested launcher child or Codex receipt.
 * @param {{ seat: string, issue: number|string, base: string, head: string, outDir: string, peerDir: string,
 *   plan: string, pending: string, context?: string }} input
 */
export function buildAntigravityPrompt(input) {
  const primary = input.seat === 'reviewer';
  const lines = [
    `You are the ${primary ? 'primary' : 'independent supplemental'} reviewer (\`${input.seat}\`). Work read-only; report findings and do not edit files.`,
    'Read `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md`, `.claude/agents/reviewer.md` (apply its charter body, ' +
      'review lenses and output contract), and the full Surfaces table and standing security guarantees at the end of `AGENTS.md` ' +
      '(in case auto-load truncated the tail of `AGENTS.md`).',
    ...frozenReviewLines({ ...input, extraIsolation: primary ? '' : 'Choose your own failure scenario independently of the primary reviewer. ' }),
  ];
  if (input.context) lines.push(input.context);
  return `${lines.join('\n\n')}\n`;
}

/**
 * @param {{ seat: string, issue: number|string, base: string, head: string, outDir: string, peerDir: string,
 *   plan: string, pending: string, context?: string }} input
 */
export function buildPrompt(input) {
  return buildNamedPrompt(input).promptText;
}

const ROLELESS_REMAINDER = 'spawn_agent has no role parameter';
const ROLELESS_CAUSE = "the runtime's spawn_agent has no role parameter, so the launcher cannot start the seat in its role";

function buildNamedPrompt(input) {
  const label = input.seat.replaceAll('-', '_');
  const expectedDispatch = buildReviewDispatch(input);
  const lines = [
    `You are the launcher for the named read-only Codex seat \`${input.seat}\`. You perform no review or specialist judgment.`,
    `Before starting the child, check that \`spawn_agent\` exposes a role parameter (\`agent_type\`); where it does not, start no child ` +
      `and reply \`Named Codex seat failed: ${input.seat}: ${ROLELESS_REMAINDER}\`.`,
    `Start exactly one native child with the installed seat name \`${input.seat}\` as its role and the task label \`${label}\` ` +
      '(correct the label and retry if the runtime rejects it). Start it with fresh context (`fork_turns: none` where the ' +
      'tool exposes it) and the seat\'s configured model and effort. In the `spawn_agent` `message`, pass the entire ' +
      'remainder after the BEGIN REVIEW DISPATCH line verbatim, including its final LF. Exclude the delimiter line. ' +
      'Send no follow-ups to the child. Await the terminal result and copy its final message verbatim as your own final ' +
      'reply, including the seat\'s completion line.',
    `On success, emit a separate progress message \`Named Codex seat completed: ${input.seat} (<native-child-path>)\`. If the ` +
      `child is missing, wrong, failed or capped, or its output fails that contract, reply \`Named Codex seat failed: ${input.seat}: ` +
      '<cause>\' with a nonblank cause and no success receipt.',
  ];
  return { promptText: `${lines.join('\n\n')}\n\nBEGIN REVIEW DISPATCH\n${expectedDispatch}`, expectedDispatch };
}

const FINDING_LENSES = ['correctness', 'honesty', 'quality', 'canon', 'constraint', 'evidence', 'spec'];
const nonblank = (value) => typeof value === 'string' && value.trim() !== '';

/** The first charter finding field, in charter order, that a findings entry lacks or holds wrongly. */
function missingFindingField(finding) {
  if (!nonblank(finding.file)) return 'file';
  if (!(Number.isInteger(finding.line) && finding.line > 0) && !nonblank(finding.line)) return 'line';
  if (finding.verdict !== 'CONFIRMED' && finding.verdict !== 'PLAUSIBLE') return 'verdict';
  if (!FINDING_LENSES.includes(finding.lens)) return 'lens';
  if (!nonblank(finding.summary)) return 'summary';
  if (!nonblank(finding.failure_scenario)) return 'failure_scenario';
  return null;
}

// The relay is external data: nothing in it is trusted until each part is present.
/**
 * Parses and validates one review response against the primary reviewer charter output contract.
 * @param {string} review
 * @returns {{ valid: boolean, cause: string | null, verdict: { findings: Record<string, unknown>[], dismissed: Record<string, unknown>[], failure_trace: string } | null }}
 */
export function parseReviewVerdict(review) {
  const lines = review.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (lines.at(-1) !== COMPLETION_LINE) {
    return { valid: false, cause: `the review lacks the completion line "${COMPLETION_LINE}" as its last line`, verdict: null };
  }
  const body = lines.slice(0, -1).join('\n');
  // Strip the last fenced JSON block when present so a fenced top-level array `[...]` is judged as an array, while
  // leading prose containing `[link](path)` before an unfenced `{...}` review still parses cleanly.
  const fencedMatches = [...body.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n```/gi)];
  const candidate = (fencedMatches.at(-1)?.[1] ?? body).trim();
  const slice = candidate.startsWith('[')
    ? candidate
    : candidate.slice(candidate.indexOf('{'), candidate.lastIndexOf('}') + 1);
  let verdict;
  try {
    verdict = JSON.parse(slice);
  } catch {
    return { valid: false, cause: 'the review holds no parseable JSON review object', verdict: null };
  }
  if (verdict === null || typeof verdict !== 'object' || Array.isArray(verdict)) {
    return { valid: false, cause: 'the review is not one JSON review object', verdict: null };
  }
  for (const field of ['findings', 'dismissed']) {
    if (!Array.isArray(verdict[field])) {
      return { valid: false, cause: `the review JSON lacks a ${field} array`, verdict: null };
    }
    if (verdict[field].some((item) => item === null || typeof item !== 'object' || Array.isArray(item))) {
      return { valid: false, cause: `the review JSON ${field} array holds a non-object entry`, verdict: null };
    }
  }
  if (verdict.dismissed.some((entry) => !nonblank(entry.candidate) || !nonblank(entry.reason))) {
    return { valid: false, cause: 'the review JSON dismissed entry needs a nonblank string candidate and reason', verdict: null };
  }
  for (const finding of verdict.findings) {
    const missing = missingFindingField(finding);
    if (missing) {
      return { valid: false, cause: `the review JSON findings entry lacks a valid ${missing}`, verdict: null };
    }
  }
  if (typeof verdict.failure_trace !== 'string' || verdict.failure_trace.trim() === '') {
    return { valid: false, cause: 'the review JSON lacks a nonblank failure_trace', verdict: null };
  }
  return {
    valid: true,
    cause: null,
    verdict: { findings: verdict.findings, dismissed: verdict.dismissed, failure_trace: verdict.failure_trace },
  };
}

function reviewCause(review) {
  return parseReviewVerdict(review).cause;
}

export function parseCodexRelayEvents(seat, events) {
  let malformed = 0;
  /** @type {{ input_tokens?: number, cached_input_tokens?: number, output_tokens?: number, reasoning_output_tokens?: number } | null} */
  let usage = null;
  const threadIds = [];
  const paths = [];
  let failed = false;
  let roleless = false;
  const failurePrefix = `Named Codex seat failed: ${seat}: `;
  // Only a whole progress event counts: text quoted inside the relayed review or another message never does.
  const receipt = new RegExp(`^Named Codex seat completed: ${seat} \\(\\s*(\\S[^]*)\\)$`);
  for (const line of events.split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    if (event?.type === 'thread.started') threadIds.push(event.thread_id);
    if (event?.type === 'turn.completed' && event.usage && typeof event.usage === 'object') {
      usage = {
        input_tokens: typeof event.usage.input_tokens === 'number' ? event.usage.input_tokens : undefined,
        cached_input_tokens: typeof event.usage.cached_input_tokens === 'number' ? event.usage.cached_input_tokens : undefined,
        output_tokens: typeof event.usage.output_tokens === 'number' ? event.usage.output_tokens : undefined,
        reasoning_output_tokens: typeof event.usage.reasoning_output_tokens === 'number' ? event.usage.reasoning_output_tokens : undefined,
      };
    }
    if (event?.type !== 'item.completed' || event.item?.type !== 'agent_message' || typeof event.item.text !== 'string') continue;
    const text = event.item.text.trim();
    const path = receipt.exec(text)?.[1]?.trim();
    if (path) paths.push(path);
    if (text.startsWith(failurePrefix)) {
      const remainder = text.slice(failurePrefix.length).trim();
      if (remainder !== '') failed = true;
      if (remainder === ROLELESS_REMAINDER) roleless = true;
    }
  }
  return { malformed, threadIds, paths, failed, roleless, usage };
}

function relayCause({ seat, exitCode, review }, { paths, failed, roleless }) {
  if (exitCode !== 0) return `the launcher exit status was ${exitCode}`;
  if (roleless) return ROLELESS_CAUSE;
  const reviewProblem = reviewCause(review);
  if (reviewProblem !== null) return reviewProblem;
  // Launcher diagnostics can quote private records. Their original text stays in the private events.
  if (failed) return 'the launcher reported: Named Codex seat failed (see private launcher events)';
  return paths.length ? null : `the events hold no receipt "Named Codex seat completed: ${seat} (<native-child-path>)"`;
}

/**
 * @typedef {{ valid: boolean, cause: any, malformed: number, threadId: string|null }} RelayVerdict `cause` is any because it is null when valid and a string otherwise, and callers match it as text
 * @param {{ seat: string, exitCode: number|null, review: string, events: string }} input
 * @param {ReturnType<typeof parseCodexRelayEvents>} [parsed]
 * @returns {RelayVerdict}
 */
export function validateRelay(input, parsed = parseCodexRelayEvents(input.seat, input.events)) {
  const cause = relayCause(input, parsed);
  const threadId = parsed.threadIds.filter((id) => typeof id === 'string').at(-1) ?? null;
  return { valid: cause === null, cause, malformed: parsed.malformed, threadId };
}

/**
 * Validates an Antigravity (`agy --output-format stream-json`) review stream against the review contract.
 * @param {{ exitCode: number|null, events: string }} input
 * @returns {{ valid: boolean, cause: string|null, malformed: number, threadId: string|null, response: string }}
 */
export function validateAntigravityResult({ exitCode, events }) {
  let malformed = 0;
  /** @type {string | null} */
  let threadId = null;
  /** @type {{ conversation_id?: unknown, status?: unknown, response?: unknown, error?: unknown, denied_actions?: unknown } | null} */
  let resultEvent = null;
  for (const line of events.split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    if (event?.event === 'init' && typeof event.conversation_id === 'string' && event.conversation_id !== '') {
      threadId = event.conversation_id;
    }
    if (event?.event === 'result' && event.result && typeof event.result === 'object') {
      resultEvent = event.result;
      if (typeof event.result.conversation_id === 'string' && event.result.conversation_id !== '') {
        threadId = event.result.conversation_id;
      }
    }
  }
  const response = typeof resultEvent?.response === 'string' ? resultEvent.response : '';
  const denied = Array.isArray(resultEvent?.denied_actions)
    ? resultEvent.denied_actions.map((a) => (a && typeof a === 'object' ? String(a.display_name ?? a.action ?? '') : '')).filter(Boolean)
    : [];
  /** @type {string | null} */
  let cause = null;
  if (resultEvent?.status === 'ERROR') {
    const detail = typeof resultEvent.error === 'string' && resultEvent.error.trim() !== '' ? resultEvent.error.trim() : 'Antigravity reported ERROR';
    cause = detail;
  } else if (exitCode !== 0) {
    cause = `the antigravity exit status was ${exitCode}`;
  } else if (!resultEvent) {
    cause = 'the events hold no final result event';
  } else if (resultEvent.status !== 'SUCCESS') {
    cause = `the antigravity result status was ${String(resultEvent.status)}`;
  } else if (response.trim() === '' && denied.length > 0) {
    cause = `Antigravity produced no output after denying required actions: ${denied.join(', ')}`;
  } else {
    cause = reviewCause(response);
  }
  return { valid: cause === null, cause, malformed, threadId, response };
}

/**
 * Validates a Claude Code (`claude -p --output-format json`) review output against the review contract.
 * @param {{ exitCode: number|null, raw: string }} input
 * @returns {{ valid: boolean, cause: string|null, threadId: string|null, response: string }}
 */
export function validateClaudeResult({ exitCode, raw }) {
  /** @type {{ session_id?: unknown, result?: unknown, is_error?: unknown } | null} */
  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }
  const threadId = typeof payload?.session_id === 'string' && payload.session_id !== '' ? payload.session_id : null;
  const response = typeof payload?.result === 'string' ? payload.result : '';
  /** @type {string | null} */
  let cause = null;
  if (exitCode !== 0) {
    cause = payload?.is_error && response.trim() !== '' ? response.trim() : `the claude exit status was ${exitCode}`;
  } else if (!payload || typeof payload !== 'object') {
    cause = 'the claude output is not parseable JSON';
  } else if (payload.is_error) {
    cause = response.trim() || 'claude reported an error';
  } else {
    cause = reviewCause(response);
  }
  return { valid: cause === null, cause, threadId, response };
}

function isExecutableFile(path) {
  try {
    if (!statSync(path).isFile()) return false;
    if (process.platform !== 'win32') accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function commandOnPath(name, pathValue = process.env.PATH ?? '') {
  const windows = process.platform === 'win32';
  const extensions = windows ? (process.env.PATHEXT ?? '.EXE;.CMD').toLowerCase().split(';') : [''];
  const npmEntry = name === 'codex' ? '@openai/codex/bin/codex.js'
    : name === 'claude' ? '@anthropic-ai/claude-code/bin/claude.exe' : null;
  for (const pathEntry of pathValue.split(delimiter)) {
    const dir = windows ? pathEntry.replace(/^"(.*)"$/, '$1') : pathEntry;
    if (!dir || (windows && !isAbsolute(dir))) continue;
    for (const extension of extensions) {
      if (windows && extension !== '.exe' && (extension !== '.cmd' || !npmEntry)) continue;
      const candidate = join(dir, name + extension);
      if (!isExecutableFile(candidate)) continue;
      if (extension === '.cmd' && npmEntry) {
        // A batch marker selects the published sibling without interpreting batch content.
        const entry = join(dir, 'node_modules', npmEntry);
        if (!isExecutableFile(entry)) throw new Error(`${candidate} has no usable npm entry at ${entry}`);
        return name === 'codex' ? { file: process.execPath, prefix: [entry] } : { file: entry, prefix: [] };
      }
      return { file: candidate, prefix: [] };
    }
  }
  return null;
}

function antigravityUnavailableReason(missingOnPath) {
  if (process.platform === 'win32') return 'terminal sandboxing could not be verified on Windows';
  return commandOnPath('agy') ? null : missingOnPath;
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function parseArguments(args) {
  let values;
  try {
    ({ values } = parseArgs({ args, strict: true, allowPositionals: false, options: {
      issue: { type: 'string' }, attempt: { type: 'string' }, plan: { type: 'string' }, pending: { type: 'string' },
      settled: { type: 'string' }, evidence: { type: 'string' }, context: { type: 'string' }, card: { type: 'string' }, seats: { type: 'string', default: 'both' },
      writer: { type: 'string', default: 'claude' }, 'claude-fallback': { type: 'boolean', default: false },
    } }));
  } catch (error) {
    throw new UsageError(`${messageOf(error)}\n${REVIEW_PAIR_USAGE}`);
  }
  const { issue, attempt, plan, pending, settled, evidence, context, card, seats, writer } = values;
  const valid = issue && (card !== '' && (/^\d+$/.test(issue) || (card && LINEAR_IDENTIFIER.test(issue)))) && attempt && /^[\w][\w.-]*$/.test(attempt) && plan && pending && settled && evidence
    && ['both', 'primary', 'supplemental'].includes(seats)
    && ['claude', 'codex'].includes(writer);
  if (!valid) throw new UsageError(REVIEW_PAIR_USAGE);
  return { issue, attempt, plan, pending, settled, evidence, context, card, seats, writer, claudeFallback: values['claude-fallback'] };
}

function readInput(file, what) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new UsageError(`the ${what} file ${file} cannot be read`);
  }
}

const REVIEW_ATTEMPT_LABEL = 'fabraik.review-attempt';
const DIRECT_PROFILE = 'fabraik_direct_review';
const DIRECT_PREFLIGHT_MS = 5_000;
const PREFLIGHT_BYTES = 1024 * 1024;
const EXECUTION_RECEIPTS = 'execution-receipts.md';
const CODEX_HOOKS = '.codex/hooks.json';
const CODEX_ADAPTER = 'scripts/lib/codex-hook-adapters.mjs';
const HANDOFF_ENTRYPOINT = '.codex/hooks/check-builder-handoff.mjs';
const HANDOFF_COMMAND = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/' + HANDOFF_ENTRYPOINT + '"';
const HOOK_ENV_UNSET = ['NODE_OPTIONS', 'NODE_PATH', 'BASH_ENV', 'ENV'];
// Both direct transports run with no approval, no environment inherited into shell commands and one child agent at most.
const DIRECT_REVIEWER_FLAGS = ['--ask-for-approval', 'never', '--disable', 'apps', '--disable', 'plugins', '--disable', 'memories',
  '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
  '-c', 'shell_environment_policy.inherit="none"', '-c', 'agents.max_depth=1',
  '-c', 'agents.max_concurrent_threads_per_session=1',
  // V2 counts the root against its native concurrency limit.
  '-c', 'features.multi_agent_v2={enabled=true,max_concurrent_threads_per_session=2}'];
// The `platformOs` the app-server reports for each Node platform it runs on.
const CODEX_PLATFORM_OS = { linux: 'linux', darwin: 'macos', win32: 'windows' };
// Codex 0.174.0 records `exec -s read-only` as this profile, with no active profile.
const READ_ONLY_PROFILE = { type: 'managed', file_system: { type: 'restricted',
  entries: [{ path: { type: 'special', value: { kind: 'root' } }, access: 'read' }] }, network: 'restricted' };
const DIRECT_SHELL = 'umask 077\nexport CODEX_HOME="$1" CODEX_SQLITE_HOME="$2" FABRAIK_CODEX_DIRECT_REVIEWER=1\n' +
  'exec <"$3" >"$4" 2>"$5"\nshift 5\nexec "$@"';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const tomlString = (value) => JSON.stringify(value).replaceAll(String.fromCharCode(127), '\\u007f');

function within(root, path) {
  const subpath = relative(root, path);
  return subpath === '' || (!isAbsolute(subpath) && subpath !== '..' && !subpath.startsWith(`..${sep}`));
}

function boundedRead(program, args, { cwd, env = process.env }) {
  return execFileSync(program, args, { cwd, env, encoding: 'buffer', timeout: DIRECT_PREFLIGHT_MS,
    killSignal: 'SIGKILL', maxBuffer: PREFLIGHT_BYTES, stdio: ['ignore', 'pipe', 'ignore'] });
}

function installedRead(root, path) {
  const file = join(root, path);
  if (longRealpath(file) !== file || !lstatSync(file).isFile()) throw new Error('unverified installed file');
  return readFileSync(file);
}

function verifyCommittedEntrypoint(root, cwd, path) {
  const installed = installedRead(root, path);
  if (!installed.equals(installedRead(cwd, path))
    || !installed.equals(boundedRead('git', ['--no-replace-objects', 'show', `HEAD:${path}`], { cwd: root }))) throw new Error();
  return installed;
}

function readExecutionReceipts(file) {
  // Pin the same-job leaf before reading so redirection cannot disclose other worklogs or private files.
  const named = lstatSync(file, { bigint: true });
  if (!named.isFile() || named.nlink !== 1n || named.size <= 0n || named.size > BigInt(PREFLIGHT_BYTES)
    || longRealpath(file) !== file) throw new Error();
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || opened.dev !== named.dev || opened.ino !== named.ino
      || opened.size !== named.size) throw new Error();
    const size = Number(opened.size);
    const bytes = Buffer.alloc(size + 1);
    if (readSync(fd, bytes, 0, bytes.length, 0) !== size) throw new Error();
    const lines = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size)).split('\n');
    lines.pop(); // A receipt is complete only when its terminating LF was read.
    const receipts = lines.filter(parseReceipt);
    if (receipts.length === 0) throw new Error();
    return Buffer.from(`${receipts.join('\n')}\n`);
  } finally {
    closeSync(fd);
  }
}

// Pins the SQLite home Codex resolves: `sqlite_home` in the home's configuration, then CODEX_SQLITE_HOME, then the home.
function nativeIndex(readable) {
  const home = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  if (!isAbsolute(home)) throw new Error('nonabsolute native location');
  const codexHome = longRealpath(home);
  const sqliteHome = longRealpath(resolveSqliteHome(codexHome));
  if ([codexHome, sqliteHome].some((native) => [...readable].some((path) => within(path, native) || within(native, path)))) {
    throw new Error('native storage overlaps the reviewer read scope');
  }
  const indexPath = join(sqliteHome, 'state_5.sqlite');
  if (!statSync(codexHome).isDirectory() || longRealpath(indexPath) !== indexPath || !lstatSync(indexPath).isFile()) {
    throw new Error('unverified native location');
  }
  accessSync(indexPath, constants.R_OK | constants.W_OK);
  const db = new DatabaseSync(indexPath, { readOnly: true, timeout: DIRECT_PREFLIGHT_MS });
  try {
    db.prepare('SELECT rollout_path FROM threads WHERE id = ?');
  } finally {
    db.close();
  }
  return { codexHome, sqliteHome, indexPath };
}

/**
 * @typedef {{ file: string, prefix: string[] }} NativeCommand The program and leading arguments that run Codex.
 * @typedef {(file: string, args: string[], options: import('node:child_process').SpawnSyncOptionsWithStringEncoding)
 *   => { error?: Error, status: number | null, stdout: string, stderr: string }} RunSync
 */

// Ends every process the launcher started: a wrapper such as the npm `codex.js` leaves its native app-server running.
function endProcessTree(child, platform, runSync) {
  if (platform === 'win32') {
    // taskkill names a pid, so it runs only while that pid is still this child's.
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      runSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8', stdio: 'ignore', timeout: DIRECT_PREFLIGHT_MS });
    }
    child.kill('SIGKILL');
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

/**
 * Reads the effective configuration and active hooks under the launch configuration without starting a thread. Only a
 * Herdr seat has a foreground process image to bind, so only it checks the app-server's image against `command.file`.
 * @param {NativeCommand} command @param {readonly string[]} flags @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
 * @param {{ platform?: NodeJS.Platform, runSync?: RunSync, herdr?: boolean }} [dependencies]
 */
export async function directHookList(command, flags, options, { platform = process.platform, runSync = spawnSync, herdr = false } = {}) {
  const child = spawn(command.file, [...command.prefix, ...flags, 'app-server', '--listen', 'stdio://'],
    { ...options, stdio: ['pipe', 'pipe', 'ignore'], detached: platform !== 'win32' });
  const closed = new Promise((done) => child.once('close', done));
  let timer;
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  try {
    return await new Promise((done, refuse) => {
      let id = 1;
      let config;
      const invalid = () => id === 2 ? done({ config: null, data: null })
        : refuse(new Error('unverified native app-server response'));
      let bytes = 0;
      let buffered = '';
      const decoder = new TextDecoder('utf8', { fatal: true });
      timer = setTimeout(invalid, DIRECT_PREFLIGHT_MS);
      child.once('error', invalid);
      child.stdin.on('error', invalid);
      child.stdout.on('error', invalid);
      void closed.then(invalid);
      child.stdout.on('data', (chunk) => {
        try {
          bytes += chunk.length;
          if (bytes > PREFLIGHT_BYTES) return invalid();
          const lines = (buffered + decoder.decode(chunk, { stream: true })).split('\n');
          buffered = lines.pop() ?? '';
          for (const line of lines) {
            const message = JSON.parse(line);
            if (typeof message?.method === 'string' && !('id' in message)) continue;
            if (message?.id !== id || 'method' in message || 'error' in message || !message.result
              || typeof message.result !== 'object' || Array.isArray(message.result)) return invalid();
            if (id === 3) return done({ config, data: message.result.data });
            if (id === 1) {
              if (message.result.codexHome !== options.env.CODEX_HOME
                || message.result.platformOs !== CODEX_PLATFORM_OS[platform]) return invalid();
              if (herdr && readlinkSync(`/proc/${child.pid}/exe`) !== command.file) return invalid();
              id = 2;
              send({ method: 'initialized' });
              send({ id, method: 'config/read', params: { cwd: options.cwd, includeLayers: false } });
            } else {
              const effective = message.result.config;
              const shell = effective?.shell_environment_policy;
              config = { default_permissions: effective?.default_permissions,
                permissions: { [DIRECT_PROFILE]: effective?.permissions?.[DIRECT_PROFILE] },
                shell_environment_policy: { inherit: shell?.inherit, set: shell?.set } };
              id = 3;
              send({ id, method: 'hooks/list', params: { cwds: [options.cwd] } });
            }
          }
        } catch {
          invalid();
        }
      });
      send({ id, method: 'initialize', params: { clientInfo: { name: 'fabraik-direct-review', version: '1' },
        capabilities: { experimentalApi: true } } });
    });
  } finally {
    clearTimeout(timer);
    child.stdin.destroy();
    child.stdout.destroy();
    endProcessTree(child, platform, runSync);
    await closed;
  }
}

function matchesDirectProfile(config, filesystem) {
  const profile = config?.permissions?.[DIRECT_PROFILE];
  if (config?.default_permissions !== DIRECT_PROFILE || !profile || typeof profile !== 'object' || Array.isArray(profile)
    || Object.entries(profile).some(([field, value]) => !['description', 'filesystem', 'network'].includes(field) && value !== null)) {
    return false;
  }
  const { filesystem: effective, network } = profile;
  if (!effective || typeof effective !== 'object' || Array.isArray(effective) || network?.enabled !== false
    || Object.entries(network).some(([field, value]) => field !== 'enabled' && value !== null)) return false;
  const entries = Object.entries(effective).filter(([field, value]) => field !== 'glob_scan_max_depth' || value !== null);
  const planned = new Map(filesystem);
  return entries.length === planned.size && entries.every(([field, value]) => planned.has(field) && planned.get(field) === value);
}

function matchesDirectShellPolicy(config) {
  const policy = config?.shell_environment_policy;
  return policy?.inherit === 'none' && (policy.set == null
    || (Object.getPrototypeOf(policy.set) === Object.prototype && Object.keys(policy.set).length === 0));
}

/**
 * Runs the hook the platform's Codex runs, the POSIX command through `/bin/sh` or the Windows form through PowerShell.
 * @param {{ command: NativeCommand, cwd: string, env: NodeJS.ProcessEnv }} options
 * @param {{ platform?: NodeJS.Platform, hookCommand?: string, runSync?: RunSync }} [dependencies]
 */
function probeInstalledHook({ command, cwd, env }, { platform = process.platform, hookCommand = HANDOFF_COMMAND, runSync = spawnSync } = {}) {
  const run = (file, args, input) => runSync(file, args, { cwd, env, input, encoding: 'utf8',
    timeout: DIRECT_PREFLIGHT_MS, killSignal: 'SIGKILL', maxBuffer: PREFLIGHT_BYTES });
  const reported = run(command.file, [...command.prefix, '--version']);
  // Codex 0.173.0 is the verified baseline for native hook blocking.
  const version = !reported.error && reported.status === 0
    && /^codex-cli (0|[1-9]\d*)\.(0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.exec(reported.stdout.trimEnd());
  if (!version || (version[1] === '0' && Number(version[2]) < 173)) return false;
  if (platform !== 'win32') accessSync('/usr/bin/env', constants.X_OK);
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', cwd, tool_name: 'spawn_agent', tool_input: { agent_type: 'oracle' } });
  const probe = platform === 'win32' ? run('powershell.exe', ['-NoProfile', '-Command', hookCommand], input)
    : run('/bin/sh', ['-c', hookCommand], input);
  return !probe.error && probe.status === 2 && probe.stdout === '' && probe.stderr === 'Blocked: reviewer may start only explorer helpers.\n';
}

/** @param {NativeCommand} command @param {readonly string[]} flags @param {{ cwd: string, env: NodeJS.ProcessEnv }} options */
function mcpInventory(command, flags, options) {
  const entries = JSON.parse(boundedRead(command.file, [...command.prefix, ...flags, 'mcp', 'list', '--json'], options).toString());
  if (!Array.isArray(entries) || entries.some((row) => typeof row?.name !== 'string' || !row.name.trim()
    || typeof row.enabled !== 'boolean') || new Set(entries.map(({ name }) => name)).size !== entries.length) {
    throw new Error('unverified server inventory');
  }
  return new Map(entries.map(({ name, enabled }) => [name, enabled]));
}

function discardDirectStaging(staging) {
  // A failed cleanup leaves only a private directory outside the checkout and native home.
  try { rmSync(staging, { recursive: true, force: true }); } catch { /* retain private files */ }
}

/** @param {readonly string[]} args */
function verifyDirectHookTrustArgs(args, root, parse) {
  const source = `${join(root, CODEX_HOOKS)}:`;
  for (let index = 0; index < args.length; index += 2) {
    const arg = args[index + 1];
    if (args[index] !== '-c' || !arg) throw new Error();
    if (arg === `projects={${tomlString(root)}={trust_level="trusted"}}`) continue;
    if (!arg.startsWith('hooks.state=')) throw new Error();
    const config = parse(arg);
    const state = config.hooks.state;
    if (!state || typeof state !== 'object' || Array.isArray(state) || Object.keys(config).length !== 1
      || Object.keys(config.hooks).length !== 1 || Object.entries(state).some(([key, entry]) => !key.startsWith(source)
        || !entry || typeof entry !== 'object' || Object.keys(entry).length !== 1 || !('trusted_hash' in entry)
        || typeof entry.trusted_hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(entry.trusted_hash))) throw new Error();
  }
}

/**
 * The physical git common directory of `cwd`. The path becomes a read grant, so it must be exactly the directory git
 * named: git ends its output with one LF, and only on Windows, where a path cannot hold a carriage return, is a CR
 * before it stripped, while a POSIX path may end in CR or space and both belong to it. Undecodable, blank, relative or
 * byte-order-marked output would grant a different directory and throws.
 * @param {string} cwd
 */
function gitCommonDirectory(cwd) {
  const reported = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(boundedRead('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd }))
    .replace(process.platform === 'win32' ? /\r?\n$/ : /\n$/, '');
  if (!isAbsolute(reported)) throw new Error();
  return longRealpath(reported);
}

/**
 * The git common directory an Antigravity launch may read. Refuses one that cannot be read, and one containing `*`,
 * which an Antigravity read rule treats as a wildcard that would widen the grant to every file.
 * @param {string} cwd
 */
function antigravityGitCommonDir(cwd) {
  let dir;
  try {
    dir = gitCommonDirectory(cwd);
  } catch {
    throw new Error('the git common directory cannot be read for the Antigravity read-only rule');
  }
  if (dir.includes('*')) throw new Error(`the git common directory ${dir} contains *, which an Antigravity read rule treats as a wildcard`);
  return dir;
}

/**
 * The integration root of the one worktree registered on `job/<issue>`, which must be `cwd` itself. Windows Git lists
 * forward-slash paths, so each listed path is compared through its long resolution.
 * @param {string} cwd @param {string} issue
 */
async function registeredJobCheckout(cwd, issue) {
  const { parseWorktreeList } = await import('./job-cards.mjs');
  const inventory = parseWorktreeList(boundedRead('git', ['worktree', 'list', '--porcelain', '-z'], { cwd }).toString());
  const listedRoot = inventory?.[0]?.path;
  const jobs = inventory?.filter((record) => record.branch === `refs/heads/job/${issue}`);
  const root = listedRoot && longRealpath(listedRoot);
  if (!root || longRealpath(cwd) !== cwd || root === cwd || jobs?.length !== 1 || longRealpath(jobs[0].path) !== cwd) throw new Error();
  const gitCommon = gitCommonDirectory(cwd);
  if (gitCommon !== join(root, '.git')) throw new Error();
  return { root, listedRoot, gitCommon };
}

/**
 * Verifies the integration checkout's committed hook, seat charter, handoff entrypoint, hook adapter and seat settings,
 * naming each step's cause through `step` before it runs. `reportedHook` is the hook command Codex on `platform` reports.
 * @param {{ root: string, cwd: string, seat: string, requested: ReturnType<typeof seatSettings>, platform: NodeJS.Platform,
 *   trustArgs: readonly string[] }} input @param {(cause: string) => void} step
 */
function verifyInstalledReviewer({ root, cwd, seat, requested, platform, trustArgs }, step) {
  step('the installed integration hook or reviewer charter differs or cannot be read');
  const hookGroups = JSON.parse(verifyCommittedEntrypoint(root, cwd, CODEX_HOOKS).toString()).hooks.PreToolUse;
  const expectedHooks = hookGroups.flatMap(({ matcher, hooks }) => matcher == null
    ? hooks.filter(({ type, command }) => type === 'command' && command === HANDOFF_COMMAND) : []);
  // hooks/list verifies active trust but does not expose the native failure policy.
  if (expectedHooks.length !== 1 || expectedHooks[0].onFailure !== 'block') throw new Error();
  const reportedHook = platform === 'win32' ? expectedHooks[0].commandWindows : HANDOFF_COMMAND;
  if (typeof reportedHook !== 'string' || !reportedHook.trim()) throw new Error();
  const { parse } = createRequire(import.meta.url)('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs');
  const { name, sandbox_mode: sandbox, developer_instructions: charter, model, model_reasoning_effort: effort } =
    parse(verifyCommittedEntrypoint(root, cwd, `.codex/agents/${seat}.toml`).toString());
  if (name !== seat || sandbox !== 'read-only' || typeof charter !== 'string' || !charter.trim()) throw new Error();
  verifyDirectHookTrustArgs(trustArgs, root, parse);

  step('the installed handoff hook entrypoint could not be read or differs from the trusted integration commit');
  verifyCommittedEntrypoint(root, cwd, HANDOFF_ENTRYPOINT);

  step('the installed Codex hook adapter could not be read or differs from the trusted integration commit');
  verifyCommittedEntrypoint(root, cwd, CODEX_ADAPTER);

  step('the requested model or effort does not match the installed integration reviewer settings');
  if (typeof model !== 'string' || !model.trim() || typeof effort !== 'string' || !effort.trim()
    || model !== requested.model || effort !== requested.effort) throw new Error();
  return { charter, model, effort, reportedHook };
}

/**
 * Turns every configured MCP server off in `flags` and confirms the inventory then reports each one off.
 * @param {typeof mcpInventory} listMcp @param {NativeCommand} command @param {string[]} flags
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
 */
function disableMcpServers(listMcp, command, flags, options) {
  const servers = listMcp(command, flags, options);
  const disabled = [...servers.keys()].map((server) => `${tomlString(server)}={enabled=false}`).join(',');
  flags.push('-c', `mcp_servers={${disabled}}`);
  const rechecked = listMcp(command, flags, options);
  if (servers.size !== rechecked.size || [...rechecked].some(([name, enabled]) => enabled !== false || !servers.has(name))) throw new Error();
}

/** The one active, trusted, blocking project handoff hook hooks/list reports for `cwd`, as `hookCommand`. */
function verifyListedHook(data, { cwd, sourcePath, hookCommand }) {
  const { cwd: reportedCwd, errors, hooks } = Array.isArray(data) && data.length === 1 ? data[0] : {};
  if (reportedCwd !== cwd || !Array.isArray(errors) || errors.length !== 0 || !Array.isArray(hooks)) throw new Error();
  const matches = hooks.filter((hook) => hook?.sourcePath === sourcePath && hook.eventName === 'preToolUse'
    && (hook.matcher == null || hook.command === hookCommand));
  if (matches.length !== 1) throw new Error();
  const [hook] = matches;
  if (hook.source !== 'project' || hook.matcher != null || hook.handlerType !== 'command' || hook.async !== false
    || hook.command !== hookCommand || hook.enabled !== true || hook.trustStatus !== 'trusted') throw new Error();
}

/**
 * An in-process proof can compose the live binding with a disposable checkout and its trust settings. The seat's
 * private folder is made under the caller's attempt staging root, beside its peer's, which its profile denies.
 * @param {{cwd: string, issue: string, seat: string, requested: ReturnType<typeof seatSettings>, stagingRoot: string}} input
 * @param {{readBinding?: typeof import('./coordinator.mjs').readLiveCodexBinding, codexConfigArgs?: readonly string[],
 * listHooks?: typeof directHookList, listMcp?: typeof mcpInventory, probeHook?: typeof probeInstalledHook}} dependencies
 */
export async function prepareDirectReviewer({ cwd, issue, seat, requested, stagingRoot }, {
  readBinding, codexConfigArgs = [], listHooks = directHookList, listMcp = mcpInventory, probeHook = probeInstalledHook,
} = {}) {
  const hookTrustArgs = Object.freeze([...codexConfigArgs]);
  let cause = 'the exact registered job checkout could not be verified';
  const step = (next) => { cause = next; };
  let staging;
  try {
    if (!/^[1-9]\d*$/.test(issue) || !Number.isSafeInteger(Number(issue))) throw new Error();
    const { root, listedRoot, gitCommon } = await registeredJobCheckout(cwd, issue);
    const worklog = join(cwd, '.claude', 'worklog');
    if (listedRoot !== root || longRealpath(worklog) !== worklog) throw new Error();

    cause = 'the current Codex Herdr job binding could not be verified';
    const { herdrCommand, readLiveCodexBinding } = await import('./coordinator.mjs');
    const hc = herdrCommand('hc', DIRECT_PREFLIGHT_MS);
    const binding = await (readBinding ?? readLiveCodexBinding)({ root, hc });
    const parent = binding.terminalAddress;
    if (binding.card !== Number(issue) || !LOCAL_HERDR_TERMINAL.test(parent)) throw new Error();

    cause = 'the exact native Codex executable could not be verified';
    const live = await readHerdrJson(hc, ['get', '--json', parent]);
    const foreground = live?.foreground;
    const argv0 = Array.isArray(foreground?.argv) ? foreground.argv[0] : undefined;
    if (live?.address !== parent || live.state !== 'live' || live.created_ms !== binding.terminalCreatedMs
      || foreground?.name !== 'codex' || !Number.isSafeInteger(foreground.pid) || foreground.pid <= 0
      || typeof argv0 !== 'string' || !isAbsolute(argv0)) throw new Error();
    const executable = longRealpath(argv0);
    if (readlinkSync(`/proc/${foreground.pid}/exe`) !== executable || !lstatSync(executable).isFile()) throw new Error();

    cause = 'the installed integration hook or reviewer charter differs or cannot be read';
    const seatDir = SEATS.find((entry) => entry.seat === seat)?.dir;
    if (!seatDir) throw new Error();
    const { charter, model, effort } = verifyInstalledReviewer({ root, cwd, seat, requested, platform: process.platform,
      trustArgs: hookTrustArgs }, step);

    cause = 'the same-job execution receipts are missing or could not be safely frozen';
    const receipts = readExecutionReceipts(join(worklog, worklogFileName(`job/${issue}`)));

    const readable = new Set([cwd, executable, gitCommon]);
    cause = 'the physical native Codex home or SQLite index could not be pinned';
    const { codexHome, sqliteHome, indexPath } = nativeIndex(readable);
    const hookPath = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter);
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, PATH: hookPath, CODEX_HOME: codexHome, CODEX_SQLITE_HOME: sqliteHome, FABRAIK_CODEX_DIRECT_REVIEWER: '1' };
    for (const name of HOOK_ENV_UNSET) delete env[name];
    const options = { cwd, env };
    const flags = [...hookTrustArgs, ...DIRECT_REVIEWER_FLAGS,
      '-c', `sqlite_home=${tomlString(sqliteHome)}`,
      '-c', `model=${tomlString(model)}`, '-c', `model_reasoning_effort=${tomlString(effort)}`,
      '-c', `developer_instructions=${tomlString(charter)}`];

    cause = 'a private standalone review staging directory could not be isolated';
    const seatStaging = join(stagingRoot, seatDir);
    mkdirSync(seatStaging, { mode: 0o700 });
    staging = seatStaging;
    if ((statSync(stagingRoot).mode & 0o777) !== 0o700
      || [...readable, codexHome, sqliteHome].some((path) => within(path, stagingRoot))) throw new Error();
    const inputs = join(staging, 'inputs');
    mkdirSync(inputs, { mode: 0o700 });
    writeFileSync(join(inputs, EXECUTION_RECEIPTS), receipts, { mode: 0o600 });
    // Explicit denies keep private storage out of the broader read grants, including :minimal.
    const peer = join(stagingRoot, seatDir === 'primary' ? 'supplemental' : 'primary');
    const denied = new Set([worklog, codexHome, sqliteHome, peer]);
    const filesystem = [[':minimal', 'read'], ...[...readable, inputs].map((path) => [path, 'read']),
      ...[...denied].map((path) => [path, 'deny'])];
    const permissionProfile = { type: 'managed', network: 'restricted', file_system: { type: 'restricted',
      entries: filesystem.map(([path, access]) => ({ access, path: path === ':minimal'
        ? { type: 'special', value: { kind: 'minimal' } } : { type: 'path', path } })) } };
    const permissions = filesystem.map(([path, access]) => `${tomlString(path)}=${tomlString(access)}`).join(',');
    flags.push('-c', `permissions.${DIRECT_PROFILE}={filesystem={${permissions}},network={enabled=false}}`,
      '-c', `default_permissions=${tomlString(DIRECT_PROFILE)}`);

    cause = 'the native Codex MCP configuration could not be verified disabled';
    const command = { file: executable, prefix: [] };
    disableMcpServers(listMcp, command, flags, options);

    const hookCause = 'the installed standalone reviewer hook is missing, untrusted, or unsupported for this checkout';
    cause = hookCause;
    const { config, data } = await listHooks(command, flags, options, { herdr: true });
    cause = 'the effective standalone reviewer permission profile could not be verified';
    if (!matchesDirectProfile(config, filesystem)) throw new Error();

    cause = 'the effective standalone reviewer shell policy could not be verified';
    if (!matchesDirectShellPolicy(config)) throw new Error();

    cause = hookCause;
    verifyListedHook(data, { cwd, sourcePath: join(root, CODEX_HOOKS), hookCommand: HANDOFF_COMMAND });

    cause = 'the installed standalone reviewer hook could not be executed with its expected behavior on a supporting Codex runtime';
    if (!hookPath || probeHook({ ...options, command }) !== true) throw new Error();

    return { cause: null, context: { hc, parent, cwd, codexHome, sqliteHome, indexPath, executable, flags, staging, inputs,
      charter, permissionProfile, receipts, hookPath } };
  } catch {
    if (staging) discardDirectStaging(staging);
    return { cause, context: null };
  }
}

/**
 * Prepares a seat to run `codex exec` directly under its committed read-only sandbox where no Herdr binding applies.
 * The one command PATH gives the job runs every native call; there is no foreground process image to bind. The seat
 * writes only into its reserved worklog folder; the native index is the pinned one.
 * @param {{cwd: string, issue: string, seat: string, requested: ReturnType<typeof seatSettings>}} input
 * @param {{platform?: NodeJS.Platform, commandOnPath?: (name: string) => NativeCommand | null,
 *   listHooks?: typeof directHookList, listMcp?: typeof mcpInventory, runSync?: RunSync}} [dependencies]
 */
export async function prepareDirectExec({ cwd, issue, seat, requested }, {
  platform = process.platform, commandOnPath: resolveCommand = commandOnPath, listHooks = directHookList,
  listMcp = mcpInventory, runSync = spawnSync,
} = {}) {
  let cause = 'the exact registered job checkout could not be verified';
  const step = (next) => { cause = next; };
  try {
    const { root } = await registeredJobCheckout(cwd, issue);

    cause = 'the installed integration hook or reviewer charter differs or cannot be read';
    if (!SEATS.some((entry) => entry.seat === seat)) throw new Error();
    const { charter, model, effort, reportedHook } = verifyInstalledReviewer({ root, cwd, seat, requested, platform,
      trustArgs: [] }, step);

    cause = 'codex could not be resolved on PATH';
    const command = resolveCommand('codex');
    if (!command) throw new Error();

    cause = 'the physical native Codex home or SQLite index could not be pinned';
    const { codexHome, sqliteHome, indexPath } = nativeIndex(new Set([cwd]));

    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, CODEX_HOME: codexHome, CODEX_SQLITE_HOME: sqliteHome, FABRAIK_CODEX_DIRECT_REVIEWER: '1' };
    for (const name of HOOK_ENV_UNSET) delete env[name];
    const options = { cwd, env };
    const flags = [...DIRECT_REVIEWER_FLAGS, '-c', `sqlite_home=${tomlString(sqliteHome)}`,
      '-c', `model=${tomlString(model)}`, '-c', `model_reasoning_effort=${tomlString(effort)}`,
      '-c', `developer_instructions=${tomlString(charter)}`];

    cause = 'the native Codex MCP configuration could not be verified disabled';
    disableMcpServers(listMcp, command, flags, options);

    cause = 'the installed direct-exec reviewer hook is missing, untrusted, or unsupported for this checkout';
    const { data } = await listHooks(command, flags, options, { platform, runSync });
    verifyListedHook(data, { cwd, sourcePath: join(root, CODEX_HOOKS), hookCommand: reportedHook });

    cause = 'the installed direct-exec reviewer hook could not be executed with its expected behavior on a supporting Codex runtime';
    if (!probeInstalledHook({ ...options, command }, { platform, hookCommand: reportedHook, runSync })) throw new Error();

    return { cause: null, context: { cwd, codexHome, indexPath, command, flags, env, charter } };
  } catch {
    return { cause, context: null };
  }
}

async function readHerdrJson(hc, args) {
  try {
    const { code, stdout } = await hc(args);
    return code === 0 ? JSON.parse(stdout) : null;
  } catch {
    return null;
  }
}

/**
 * The caller supplies an already resolved checkout and a bounded native command.
 * @param {{ hc: import('./board-claim.mjs').HerdrCommand, parent: string, cwd: string, attempt: string, staging: string,
 *   argv: string[], hookPath?: string, now?: () => number, sleep?: (ms: number) => Promise<void>, timeoutMs?: number }} options
 */
export async function runDirectHerdrTerminal({ hc, parent, cwd, attempt, staging, argv, hookPath, now = Date.now,
  sleep = delay, timeoutMs = 20 * 60_000 }) {
  const fail = (cause) => ({ terminal: null, cause });
  // The seat folder keeps the two seats of one attempt on distinct terminal names.
  const digest = createHash('sha256').update(cwd).update('\0').update(attempt).update('\0').update(staging).digest('hex');
  const name = `fabraik-review-${digest.slice(0, 16)}`;
  const deadline = now() + timeoutMs;
  const command = hookPath === undefined ? argv
    : ['/usr/bin/env', ...HOOK_ENV_UNSET.flatMap((name) => ['-u', name]), `PATH=${hookPath}`, ...argv];
  const launched = await readHerdrJson(hc, ['run', '--bg', '--json', '--no-notify', '--parent', parent, '--cwd', cwd,
    '--name', name, '--label', `${REVIEW_ATTEMPT_LABEL}=${attempt}`, '--', ...command]);
  const address = launched?.address;
  if (typeof address !== 'string' || !LOCAL_HERDR_TERMINAL.test(address) || address === parent) {
    return fail('Herdr did not return a distinct local reviewer terminal address');
  }

  /** @param {number} [createdMs] */
  const readTerminal = async (createdMs) => {
    const record = await readHerdrJson(hc, ['get', '--json', address]);
    if (record?.address !== address || record.parent !== parent || record.cwd !== cwd || record.name !== name
      || record.labels?.[REVIEW_ATTEMPT_LABEL] !== attempt || !Number.isSafeInteger(record.created_ms)
      || record.created_ms <= 0 || (createdMs !== undefined && record.created_ms !== createdMs)) return null;
    const { created_ms, state, finished_ms, exit_code, signal, reason } = record;
    if (state === 'live') {
      if (finished_ms !== null || exit_code !== null || signal !== null || reason !== null) return null;
    } else if (state !== 'finished' || !Number.isFinite(finished_ms) || finished_ms < created_ms) {
      return null;
    }
    return { address, parent, cwd, name, created_ms, labels: { [REVIEW_ATTEMPT_LABEL]: attempt },
      state, finished_ms, exit_code, signal, reason };
  };

  const start = await readTerminal();
  if (start?.state !== 'live') return fail('Herdr could not verify the live reviewer terminal for this attempt');
  for (;;) {
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(remaining, 500));
    const observed = await readTerminal(start.created_ms);
    if (!observed) return fail('Herdr could not verify the same reviewer terminal generation');
    if (observed.state === 'finished') {
      if (observed.finished_ms >= deadline) return fail('Herdr reviewer terminal exceeded its deadline');
      if (observed.reason !== 'exited' || observed.exit_code !== 0 || observed.signal !== null) {
        return fail('Herdr reviewer terminal did not exit successfully');
      }
      return { terminal: { start, finish: observed }, cause: null };
    }
  }

  // Only the matching live generation observed above can authorize a stop.
  try {
    await hc(['kill', address]);
  } catch {
    // The authoritative read below checks whether the stop took effect.
  }
  const stopped = await readTerminal(start.created_ms);
  return fail(stopped?.state === 'finished' ? 'Herdr reviewer terminal exceeded its deadline and is finished'
    : 'Herdr reviewer terminal exceeded its deadline and termination could not be confirmed');
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof prepareDirectReviewer>>['context']>} DirectContext */

/** @param {DirectContext} direct */
async function launchDirect(entry, direct, attempt, snapshots) {
  const { staging, inputs, hc, parent, cwd, codexHome, sqliteHome, executable, flags, hookPath } = direct;
  const prompt = Buffer.from(entry.promptText);
  const paths = { review: join(staging, 'review.md'), events: join(staging, 'events.jsonl'), stderr: join(staging, 'stderr.log') };
  const promptPath = join(staging, 'prompt.md');
  const result = { seat: entry.seat, dir: entry.dir, runtime: entry.runtime, model: entry.requested.model,
    requested: entry.requested, direct, attempt, prompt, paths, transport: /** @type {const} */ ('herdr-direct') };
  let observed;
  try {
    for (const [name, bytes] of Object.entries(snapshots)) writeFileSync(join(inputs, name), bytes, { mode: 0o600 });
    writeFileSync(promptPath, prompt, { mode: 0o600 });
  } catch {
    discardDirectStaging(staging);
    return { ...result, terminal: null, exitCode: null, launchedAt: null, exitedAt: null,
      spawnError: 'the standalone frozen review inputs could not be staged' };
  }
  try {
    const argv = ['/bin/sh', '-c', DIRECT_SHELL, 'fabraik-direct-review', codexHome, sqliteHome, promptPath, paths.events, paths.stderr,
      executable, ...flags, 'exec', '--skip-git-repo-check', '--json', '-o', paths.review, '-C', cwd, '-'];
    observed = await runDirectHerdrTerminal({ hc, parent, cwd, attempt, staging, argv, hookPath });
  } catch {
    observed = { terminal: null, cause: 'the standalone Herdr transport could not be confirmed' };
  }
  const { terminal, cause } = observed;
  return { ...result, terminal, exitCode: terminal ? 0 : null, spawnError: cause ?? undefined,
    launchedAt: terminal ? new Date(terminal.start.created_ms).toISOString() : null,
    exitedAt: terminal ? new Date(terminal.finish.finished_ms).toISOString() : null };
}

/**
 * A bound Herdr seat whose preflight refused stays owed with that cause: nothing launches on any other transport.
 * @param {{ seat: string, dir: string, runtime: string }} entry
 * @param {ReturnType<typeof seatSettings>} requested @param {string} cause
 */
function owedDirect({ seat, dir, runtime }, requested, cause) {
  return { seat, dir, runtime, model: requested.model, requested, direct: null, terminal: null, exitCode: null,
    launchedAt: null, exitedAt: null, spawnError: cause, transport: /** @type {const} */ ('herdr-direct') };
}

/** @param {string | Buffer} events @param {string | Buffer} review @param {string} [expectedThreadId] */
export function directEventResult(events, review, expectedThreadId) {
  const refuse = (cause, proofCause = cause) => ({ cause, proofCause, threadId: null, verdict: null, usage: null });
  const malformed = () => refuse('the standalone stream reports a failed or malformed event', 'events.jsonl contains a malformed or failed Codex event');
  let records;
  try {
    records = new TextDecoder('utf8', { fatal: true, ignoreBOM: true })
      .decode(typeof events === 'string' ? Buffer.from(events) : events)
      .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
  } catch {
    return refuse('the standalone review events are not valid JSON Lines', 'events.jsonl is not valid JSON Lines');
  }
  if (records.some((row) => typeof row?.type !== 'string' || !row.type.trim() || row.type === 'turn.failed')) return malformed();
  // Codex emits this typed notice even when the turn succeeds under a different model.
  if (records.some(({ type, item }) => type === 'item.completed' && item?.type === 'error'
    && typeof item.message === 'string' && item.message.startsWith('model rerouted: '))) {
    return refuse('events.jsonl reports a Codex model reroute');
  }
  const threads = records.filter(({ type }) => type === 'thread.started');
  const threadId = threads[0]?.thread_id;
  if (threads.length !== 1 || !isNativeThreadId(threadId) || (expectedThreadId !== undefined && threadId !== expectedThreadId)) {
    return refuse('the standalone stream does not show one scoped successful thread and turn', 'events.jsonl does not identify the unique standalone thread');
  }
  const starts = records.filter(({ type }) => type === 'turn.started');
  const finishes = records.filter(({ type }) => type === 'turn.completed');
  const start = records.indexOf(starts[0]);
  const finish = records.indexOf(finishes[0]);
  if (starts.length !== 1 || finishes.length !== 1 || finishes[0].error != null
    || records.indexOf(threads[0]) >= start || start >= finish) {
    return refuse('the standalone stream does not show one scoped successful thread and turn', 'events.jsonl does not show one successful standalone turn');
  }
  const final = records.findLast(({ type, item }) => type === 'item.completed' && item?.type === 'agent_message');
  const last = records.indexOf(final);
  const message = final?.item.text;
  const reviewBytes = typeof review === 'string' ? Buffer.from(review) : review;
  // The native last-message file can append one LF to the streamed text.
  if (last <= start || last >= finish || typeof message !== 'string'
    || !['', '\n'].some((ending) => reviewBytes.equals(Buffer.from(message + ending)))) {
    return refuse('the final standalone stream message differs from the saved review', 'the final standalone message differs from review.md');
  }
  // Codex flattens recovered errors into the same record as other errors, without the retry flag.
  if (records.some((row, index) => row.type === 'error'
    && (index <= start || index >= last || typeof row.message !== 'string' || !row.message.trim()))) return malformed();
  const { cause, verdict } = parseReviewVerdict(reviewBytes.toString());
  const rawUsage = finishes[0].usage;
  const usage = rawUsage && typeof rawUsage === 'object' ? Object.fromEntries(
    ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens']
      .filter((field) => typeof rawUsage[field] === 'number').map((field) => [field, rawUsage[field]]),
  ) : null;
  return { cause, proofCause: cause, threadId, verdict, usage };
}

/** @param {Awaited<ReturnType<typeof launchDirect>>} exit */
function saveDirectReview(exit, seatDir) {
  const refusal = (cause, threadId = null) => ({ cause, threadId, proof: null });
  if (!exit.terminal) return refusal(exit.spawnError);
  try {
    const staging = mkdtempSync(join(seatDir, '.receipts-'));
    try {
      const snapshot = join(staging, EXECUTION_RECEIPTS);
      writeFileSync(snapshot, exit.direct.receipts, { mode: 0o600 });
      renameSync(snapshot, join(seatDir, EXECUTION_RECEIPTS));
    } finally {
      discardDirectStaging(staging);
    }
  } catch {
    return refusal('the frozen standalone execution receipts could not be saved');
  }
  try {
    const review = readFileSync(exit.paths.review);
    const events = readFileSync(exit.paths.events);
    const terminal = Buffer.from(`${JSON.stringify(exit.terminal, null, 2)}\n`);
    const { charter, permissionProfile } = exit.direct;
    const verified = verifyStandaloneReview(exit, { transport: 'herdr-direct', events, review, prompt: exit.prompt, charter,
      permissionProfile, activeProfileId: DIRECT_PROFILE });
    if (!verified.proof) return verified;
    for (const [name, bytes] of Object.entries({ 'review.md': review, 'events.jsonl': events, 'terminal.json': terminal })) {
      writeFileSync(join(seatDir, name), bytes, { mode: 0o600 });
    }
    discardDirectStaging(exit.direct.staging);
    return { ...verified, proof: { ...verified.proof, terminalSha256: sha256(terminal) } };
  } catch {
    return refusal('the private standalone review artifacts could not be read or saved');
  }
}

/**
 * Verifies a standalone review's stream and native records, returning the proof fields both transports record.
 * @param {{ seat: string, requested: ReturnType<typeof seatSettings>, attempt: string, launchedAt: string | null,
 *   exitedAt: string | null, direct: { cwd: string, codexHome: string, indexPath: string } }} exit
 * @param {{ transport: 'herdr-direct' | 'direct-exec', events: Buffer, review: Buffer, prompt: Buffer, charter: string,
 *   permissionProfile: object, activeProfileId?: string }} saved
 */
function verifyStandaloneReview(exit, { transport, events, review, prompt, charter, permissionProfile, activeProfileId }) {
  const parsed = directEventResult(events, review);
  if (parsed.cause) return { cause: parsed.cause, threadId: parsed.threadId, proof: null };
  const { cwd, codexHome, indexPath } = exit.direct;
  const { cause, proof } = verifyDirectNativeReview({ transport, cwd, codexHome, indexPath, charter, permissionProfile,
    seat: exit.seat, requested: exit.requested, launchedAt: exit.launchedAt, exitedAt: exit.exitedAt,
    prompt, review, activeProfileId, threadId: parsed.threadId });
  if (!proof) return { cause, threadId: parsed.threadId, proof: null };
  const { threadId, role, model, effort, reviewSha256, promptSha256 } = proof;
  return { cause: null, threadId, proof: { version: 2, transport, attempt: exit.attempt,
    threadId, role, model, effort, reviewSha256, promptSha256, eventsSha256: sha256(events) } };
}

/**
 * Proves a `direct-exec` review from the files Codex wrote into the seat folder, bound to the physical checkout.
 * @param {Awaited<ReturnType<typeof launch>> & { transport: 'direct-exec', direct: DirectExecContext }} exit
 * @param {string} seatDir @param {string} attempt
 */
function saveDirectExecReview(exit, seatDir, attempt) {
  if (exit.spawnError || exit.exitCode !== 0) {
    return { cause: exit.spawnError ?? `the codex exit status was ${exit.exitCode}`, threadId: null, proof: null };
  }
  try {
    const verified = verifyStandaloneReview({ ...exit, attempt }, { transport: 'direct-exec', events: readFileSync(join(seatDir, 'events.jsonl')),
      review: readFileSync(join(seatDir, 'review.md')), prompt: Buffer.from(exit.promptText), charter: exit.direct.charter,
      permissionProfile: READ_ONLY_PROFILE });
    return verified.proof ? { ...verified, proof: { ...verified.proof, physicalCwd: exit.direct.cwd } } : verified;
  } catch {
    return { cause: 'the direct-exec review artifacts could not be read', threadId: null, proof: null };
  }
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof prepareDirectExec>>['context']>} DirectExecContext */

// Starts one launcher, or a prepared `direct-exec` reviewer, and returns the promise of its exit; nothing is awaited here.
function launch({ seat, dir, runtime, settings, outDir, peerDir, promptText, cwd, gitCommonDir,
  expectedDispatch = /** @type {string | undefined} */ (undefined),
  requested = /** @type {ReturnType<typeof seatSettings> | null | undefined} */ (undefined),
  direct = /** @type {DirectExecContext | null} */ (null) }) {
  const seatDir = join(outDir, dir);
  const resultPath = join(seatDir, 'review.md');
  const launchedAt = new Date().toISOString();
  const name = runtime === 'antigravity' ? 'agy' : runtime;
  const physicalCwd = runtime === 'codex' ? longRealpath(cwd) : undefined;
  const isWindows = process.platform === 'win32';
  const promptOnStdin = runtime === 'codex' || (isWindows && runtime === 'claude');
  const args = direct ? [...direct.flags, 'exec', '-s', 'read-only', '--skip-git-repo-check', '--json', '-o', resultPath, '-C', direct.cwd, '-']
    : runtime === 'antigravity' ? antigravityArgs({ model: settings.model, prompt: promptText, gitCommonDir, peerDir })
      : runtime === 'claude' ? claudeArgs({ seat, prompt: promptOnStdin ? undefined : promptText })
        : launchArgs({ ...settings, resultPath });
  const fds = [
    ...(promptOnStdin ? [openSync(join(seatDir, 'prompt.md'), 'r')] : []),
    openSync(join(seatDir, runtime === 'claude' ? 'result.json' : 'events.jsonl'), 'w'),
    openSync(join(seatDir, 'stderr.log'), 'w'),
  ];
  return new Promise((done) => {
    let settled = false;
    const finish = (exitCode, spawnError) => {
      if (settled) return;
      settled = true;
      for (const fd of fds) closeSync(fd);
      done({ seat, dir, runtime, model: direct ? requested?.model ?? null : settings?.model ?? null, requested, promptText,
        expectedDispatch, physicalCwd, launchedAt, exitedAt: new Date().toISOString(), exitCode, spawnError, direct,
        transport: direct ? /** @type {const} */ ('direct-exec') : undefined });
    };
    let child;
    try {
      const command = direct ? direct.command : isWindows ? commandOnPath(name) : { file: name, prefix: [] };
      if (command) {
        child = spawn(command.file, [...command.prefix, ...args], {
          cwd: physicalCwd, env: direct?.env, stdio: promptOnStdin ? fds : ['ignore', ...fds],
        });
      }
    } catch (error) {
      finish(null, messageOf(error));
      return;
    }
    if (!child) {
      finish(null, `${name} not on PATH`);
      return;
    }
    child.once('error', (error) => finish(null, error.message));
    child.once('close', (code, signal) => finish(code, signal ? `killed by ${signal}` : undefined));
  });
}

function requirePhysicalAttemptDirectory(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || longRealpath(path) !== path) {
    throw new UsageError(`the attempt path ${path} must be a physical directory to keep review files inside the job`);
  }
}

/**
 * @param {string[]} [args]
 * @param {{ cwd?: string, output?: Pick<Console, 'log' | 'error'>, prepareDirectReviewer?: typeof prepareDirectReviewer,
 *   prepareDirectExec?: typeof prepareDirectExec }} [options]
 * @returns {Promise<number>}
 */
export async function main(args = process.argv.slice(2), {
  cwd = process.cwd(), output = console, prepareDirectReviewer: prepareDirect = prepareDirectReviewer,
  prepareDirectExec: prepareExec = prepareDirectExec,
} = {}) {
  // The private attempt staging root that holds each Herdr-direct seat's folder.
  /** @type {string | undefined} */
  let directRoot;
  try {
    const options = parseArguments(args);
    const selected = SEATS.filter(({ dir }) => options.seats === 'both' || options.seats === dir);
    const peerFamily = options.writer === 'codex' ? 'claude' : 'codex';
    let settings;
    try {
      settings = treeSettings(cwd);
    } catch (error) {
      throw new UsageError(messageOf(error));
    }
    const { supplementalReviewer: configuredSupplemental, herdr } = settings;
    /** @type {{ model: string } | null} */
    let claudeFallback = null;
    if (options.claudeFallback) {
      if (options.writer !== 'codex' || options.seats !== 'primary') {
        throw new UsageError('--claude-fallback needs --writer codex and --seats primary');
      }
      // Fetched main, not the job tree, decides whether the fallback is on and which model it runs.
      try {
        claudeFallback = authorizedClaudeReviewFallback(readFetchedSettings({ git: (gitArgs) => git(cwd, ...gitArgs) })) ?? null;
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
      if (!claudeFallback) {
        throw new UsageError('--claude-fallback needs fetched main settings naming both runtimes, crossFamilyReview true and claudeReviewFallback');
      }
    }
    const wantsAntigravity = configuredSupplemental?.runtime === 'antigravity';
    /** @type {string | null} */
    let supplementalFallback = null;
    const useAntigravity = wantsAntigravity && selected.some(({ dir }) => dir === 'supplemental') && (() => {
      const reason = antigravityUnavailableReason('agy unavailable on PATH');
      if (!reason) return true;
      supplementalFallback = `reviewer-supplemental: fallback to ${peerFamily} (${reason})`;
      return false;
    })();
    const settingsOf = (dir) => {
      const file = `.codex/agents/${dir === 'primary' ? 'reviewer' : 'reviewer-supplemental'}.toml`;
      try {
        return seatSettings(readFileSync(join(cwd, file), 'utf8'), file);
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
    };
    /** @type {Buffer | null} */
    let cardSnapshot = null;
    const cardSource = options.card && resolve(cwd, options.card);
    if (cardSource) {
      try {
        cardSnapshot = readFileSync(cardSource);
      } catch {
        throw new UsageError(`the card file ${options.card} cannot be read`);
      }
      if (cardSnapshot.toString('utf8').trim() === '') throw new UsageError('the card file is blank');
    }
    const planSource = resolve(cwd, options.plan);
    const planText = readInput(planSource, 'plan');
    const settledSource = options.settled === 'none' ? null : resolve(cwd, options.settled);
    const settledText = settledSource ? readInput(settledSource, 'settled') : 'none\n';
    const context = options.context && readInput(resolve(cwd, options.context), 'context');
    const needsCodexPrimary = peerFamily === 'codex' && (selected.some(({ dir }) => dir === 'primary')
      || (selected.some(({ dir }) => dir === 'supplemental') && !useAntigravity));
    const primary = needsCodexPrimary ? settingsOf('primary') : null;
    const launchers = selected.map((entry) => {
      if (claudeFallback) return { ...entry, runtime: 'antigravity', settings: { model: claudeFallback.model } };
      if (entry.dir === 'supplemental' && useAntigravity && configuredSupplemental) {
        return { ...entry, runtime: 'antigravity', settings: { model: configuredSupplemental.model } };
      }
      if (peerFamily === 'claude') {
        return { ...entry, runtime: 'claude', settings: {} };
      }
      const requested = entry.dir === 'primary' ? primary : settingsOf(entry.dir);
      return { ...entry, runtime: 'codex', settings: launcherSettings(requested, primary), requested };
    });

    if (git(cwd, 'status', '--porcelain') !== '') {
      throw new UsageError('the tree is dirty: commit or discard uncommitted changes before a review');
    }
    const preReview = spawnSync(process.execPath, [fileURLToPath(new URL('../job-evidence.mjs', import.meta.url)), '--pre-review',
      `--evidence=${options.evidence === 'none' ? 'none' : resolve(cwd, options.evidence)}`, `--pending=${options.pending}`], { cwd, encoding: 'utf8' });
    if (preReview.stdout) output.log(preReview.stdout.trimEnd());
    if (preReview.error || preReview.status !== 0) {
      throw new UsageError(preReview.error ? messageOf(preReview.error) : preReview.stderr.trimEnd() || 'pre-review evidence is owed');
    }
    const branch = git(cwd, 'branch', '--show-current');
    const physicalCwd = longRealpath(cwd);
    const outDir = join(physicalCwd, '.claude', 'worklog', `${branch}-cross-review`, options.attempt);
    if (existsSync(outDir)) throw new UsageError(`the attempt folder ${outDir} exists: name a new attempt`);
    /** @type {string | null} */
    let claudeFallbackPeerDir = null;
    if (claudeFallback) {
      const attemptRoot = dirname(outDir);
      const sourceAttempts = new Set();
      for (const source of [planSource, cardSource, settledSource]) {
        if (!source) continue;
        const parent = dirname(longRealpath(source));
        if (dirname(parent) === attemptRoot && parent !== outDir) sourceAttempts.add(parent);
      }
      if (sourceAttempts.size > 1) {
        throw new UsageError('--claude-fallback inputs come from different source attempts, so the supplemental peer folder cannot be identified');
      }
      const [sourceAttempt] = sourceAttempts;
      claudeFallbackPeerDir = join(sourceAttempt ?? outDir, 'supplemental');
      const reason = antigravityUnavailableReason('agy not on PATH');
      if (reason) {
        output.log(`reviewer: antigravity fallback unavailable (${reason})`);
        return 1;
      }
    }

    const base = git(cwd, 'merge-base', 'origin/main', 'HEAD');
    const head = git(cwd, 'rev-parse', 'HEAD');
    const gitCommonDir = launchers.some(({ runtime }) => runtime === 'antigravity') ? antigravityGitCommonDir(cwd) : null;
    let parent = physicalCwd;
    for (const component of relative(physicalCwd, dirname(outDir)).split(sep)) {
      parent = join(parent, component);
      try {
        mkdirSync(parent, { mode: 0o700 });
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
      }
      requirePhysicalAttemptDirectory(parent);
    }
    // The exclusive create is the reservation: a folder another run made since the check above is refused.
    try {
      mkdirSync(outDir, { mode: 0o700 });
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') throw new UsageError(`the attempt folder ${outDir} exists: name a new attempt`);
      throw error;
    }
    requirePhysicalAttemptDirectory(outDir);
    for (const { dir } of SEATS) {
      const seatDir = join(outDir, dir);
      mkdirSync(seatDir, { mode: 0o700 });
      requirePhysicalAttemptDirectory(seatDir);
    }
    const plan = join(outDir, 'plan.md');
    writeFileSync(plan, planText);
    const card = cardSnapshot ?? execFileSync('gh', ['issue', 'view', options.issue, '--json', 'title,body,comments', '--jq',
      '"# \\(.title)\\n\\n\\(.body)\\n\\n## Comments\\n\\n" + (.comments | map(.body) | join("\\n\\n---\\n\\n"))'],
    { cwd, encoding: 'utf8' });
    writeFileSync(join(outDir, 'card.md'), card);
    writeFileSync(join(outDir, 'settled.md'), settledText);

    // A Codex seat in a Codex Herdr job on Linux, inside a Herdr terminal with a Codex thread, launches directly, or stays
    // owed with its preflight cause and launches nothing. Anywhere else, including a Claude Herdr job, it runs
    // `direct-exec`, or the named launcher once its direct-exec preflight has refused.
    /** @type {Map<string, DirectContext>} */
    const direct = new Map();
    /** @type {Map<string, DirectExecContext>} */
    const directExec = new Map();
    /** @type {Map<string, ReturnType<typeof owedDirect>>} */
    const owed = new Map();
    if (launchers.some(({ runtime }) => runtime === 'codex')) {
      const herdrRoute = herdr && process.platform === 'linux' && Boolean(process.env.HC_TERMINAL_ID) && Boolean(process.env.CODEX_THREAD_ID);
      if (herdrRoute) directRoot = mkdtempSync(join(longRealpath('/tmp'), 'fabraik-direct-review-'));
      for (const entry of launchers) {
        // Only a Codex launcher carries requested seat settings.
        const requested = 'requested' in entry ? entry.requested : null;
        if (!requested) continue;
        const input = { cwd: longRealpath(cwd), issue: options.issue, seat: entry.seat, requested };
        if (directRoot) {
          const { cause, context } = await prepareDirect({ ...input, stagingRoot: directRoot });
          if (context) direct.set(entry.dir, context);
          else owed.set(entry.dir, owedDirect(entry, requested, cause));
        } else {
          const { cause, context } = await prepareExec(input);
          if (context) directExec.set(entry.dir, context);
          else output.log(`${entry.seat}: fallback to named Codex reviewer (${cause})`);
        }
      }
    }
    const running = launchers.map((entry) => {
      const owedExit = owed.get(entry.dir);
      if (owedExit) return { ...entry, owedExit, directContext: null, execContext: null };
      const execContext = directExec.get(entry.dir) ?? null;
      const peerDir = claudeFallbackPeerDir ?? join(outDir, entry.dir === 'primary' ? 'supplemental' : 'primary');
      const directContext = direct.get(entry.dir) ?? null;
      const promptContext = directContext
        ? [`Inspect the frozen test evidence at ${join(directContext.inputs, EXECUTION_RECEIPTS)}.`, context].filter(Boolean).join('\n\n')
        : context || undefined;
      const promptInput = {
        seat: entry.seat, issue: options.issue, base, head, peerDir,
        outDir: directContext?.inputs ?? outDir, plan: directContext ? join(directContext.inputs, 'plan.md') : plan,
        pending: options.pending, context: promptContext,
      };
      const prompt = entry.runtime === 'antigravity'
        ? { promptText: buildAntigravityPrompt(promptInput) }
        : entry.runtime === 'claude' || directContext || execContext
          ? { promptText: buildReviewDispatch(promptInput) }
          : buildNamedPrompt(promptInput);
      writeFileSync(join(outDir, entry.dir, 'prompt.md'), prompt.promptText);
      return { ...entry, peerDir, ...prompt, owedExit: undefined, directContext, execContext };
    });
    if (supplementalFallback) output.log(supplementalFallback);
    // The job's review begins with its first seat launch, so a run whose every seat is owed records nothing.
    if (running.some((entry) => !entry.owedExit)) {
      recordJobEvent('review', { root: cwd, ...(/^[1-9]\d*$/.test(options.issue) && { issue: Number(options.issue) }) });
    }
    // Every selected seat starts before any is awaited, and no relay is read until all have exited.
    const exits = await Promise.all(running.map((entry) => entry.owedExit ?? (entry.directContext
      ? launchDirect(entry, entry.directContext, options.attempt, { 'card.md': card, 'plan.md': planText, 'settled.md': settledText })
      : launch({ ...entry, outDir, cwd, gitCommonDir, direct: entry.execContext }))));

    let allValid = true;
    for (const exit of exits) {
      const seatDir = join(outDir, exit.dir);
      const read = (name) => (existsSync(join(seatDir, name)) ? readFileSync(join(seatDir, name), 'utf8') : '');
      const times = `launched=${exit.launchedAt} exited=${exit.exitedAt}`;
      /**
       * @param {{ valid: boolean, cause: string|null, threadId: string|null,
       *   nativeProof?: (NonNullable<ReturnType<typeof verifyNativeReview>['proof']> & {
       *     attempt: string, physicalCwd: string, promptSha256: string, eventsSha256: string,
       *   }) | NonNullable<ReturnType<typeof saveDirectReview>['proof']>
       *     | NonNullable<ReturnType<typeof saveDirectExecReview>['proof']>,
       *   nativeVerification?: 'verified' | 'refused' | 'not-run' }} outcome
       */
      const writeOutcome = ({ valid, cause, threadId, nativeProof, nativeVerification }) => {
        writeFileSync(join(seatDir, 'outcome.json'), `${JSON.stringify({
          seat: exit.seat,
          runtime: exit.runtime,
          model: exit.model ?? null,
          effort: exit.transport ? exit.requested?.effort : undefined,
          transport: exit.transport,
          exitCode: exit.exitCode,
          spawnError: exit.spawnError ?? null,
          valid,
          cause: cause ?? null,
          threadId: threadId ?? null,
          nativeProof,
          nativeVerification,
          launchedAt: exit.launchedAt,
          exitedAt: exit.exitedAt,
        }, null, 2)}\n`);
      };
      if (exit.transport) {
        const { cause, threadId, proof } = exit.transport === 'direct-exec' ? saveDirectExecReview(exit, seatDir, options.attempt)
          : exit.direct ? saveDirectReview(exit, seatDir) : { cause: exit.spawnError, threadId: null, proof: null };
        const ran = exit.transport === 'direct-exec' ? exit.exitCode === 0 && !exit.spawnError : Boolean(exit.terminal);
        const valid = proof !== null;
        writeOutcome({ valid, cause, threadId, nativeProof: proof ?? undefined,
          nativeVerification: valid ? 'verified' : ran ? 'refused' : 'not-run' });
        if (valid) output.log(`${exit.seat}: valid runtime=codex transport=${exit.transport} thread_id=${threadId} ${times} native-verified`);
        else output.log(`${exit.seat}: invalid: ${cause} runtime=codex transport=${exit.transport} ${times}`);
        allValid &&= valid;
      } else if (exit.runtime === 'antigravity') {
        const result = validateAntigravityResult({ exitCode: exit.exitCode, events: read('events.jsonl') });
        if (result.response !== '') writeFileSync(join(seatDir, 'review.md'), result.response);
        const conv = result.threadId ?? 'unavailable: the events hold no conversation_id';
        const effectiveCause = exit.spawnError ?? result.cause ?? null;
        writeOutcome({ valid: result.valid && !exit.spawnError, cause: effectiveCause, threadId: result.threadId });
        if (result.valid) {
          output.log(`${exit.seat}: valid runtime=antigravity model=${exit.model} conversation_id=${conv} ${times}`);
        } else {
          output.log(`${exit.seat}: invalid: ${effectiveCause ?? ''} runtime=antigravity conversation_id=${conv} ${times}`);
        }
        if (result.malformed > 0) output.log(`${exit.seat}: skipped ${result.malformed} malformed events lines`);
        allValid &&= result.valid;
      } else if (exit.runtime === 'claude') {
        const result = validateClaudeResult({ exitCode: exit.exitCode, raw: read('result.json') });
        if (result.response !== '') writeFileSync(join(seatDir, 'review.md'), result.response);
        const session = result.threadId ?? 'unavailable: the output holds no session_id';
        const effectiveCause = exit.spawnError ?? result.cause ?? null;
        writeOutcome({ valid: result.valid && !exit.spawnError, cause: effectiveCause, threadId: result.threadId });
        if (result.valid) {
          output.log(`${exit.seat}: valid runtime=claude session_id=${session} ${times}`);
        } else {
          output.log(`${exit.seat}: invalid: ${effectiveCause ?? ''} runtime=claude session_id=${session} ${times}`);
        }
        allValid &&= result.valid;
      } else {
        const reviewPath = join(seatDir, 'review.md');
        const eventsPath = join(seatDir, 'events.jsonl');
        const review = existsSync(reviewPath) ? readFileSync(reviewPath) : Buffer.alloc(0);
        const events = existsSync(eventsPath) ? readFileSync(eventsPath) : Buffer.alloc(0);
        const parsed = parseCodexRelayEvents(exit.seat, events.toString('utf8'));
        const launchProblem = exit.spawnError ?? relayCause({ ...exit, review: review.toString('utf8') }, parsed);
        const result = launchProblem
          ? { cause: launchProblem, proof: null }
          : verifyNativeReview({ ...exit, ...parsed, review });
        // Hash the same UTF-8 prompt written before launch so a later edit cannot rebind the proof.
        const nativeProof = result.proof ? { ...result.proof, attempt: options.attempt, physicalCwd: exit.physicalCwd,
          promptSha256: sha256(exit.promptText), eventsSha256: sha256(events) } : undefined;
        const valid = nativeProof !== undefined;
        const [reportedId] = parsed.threadIds;
        const threadId = parsed.threadIds.length === 1 && isNativeThreadId(reportedId) ? reportedId : null;
        const nativeVerification = valid ? 'verified' : launchProblem ? 'not-run' : 'refused';
        writeOutcome({ valid, cause: result.cause, threadId, nativeProof, nativeVerification });
        const thread = threadId ?? 'unavailable: the events hold no unique native launcher thread ID';
        if (valid) output.log(`${exit.seat}: relay-valid thread_id=${thread} ${times} native-verified`);
        else output.log(`${exit.seat}: invalid: ${result.cause} thread_id=${thread} ${times}`);
        if (parsed.malformed > 0) output.log(`${exit.seat}: skipped ${parsed.malformed} malformed events lines`);
        allValid &&= valid;
      }
    }
    return allValid ? 0 : 1;
  } catch (error) {
    output.error(`review-pair: ${messageOf(error)}`);
    return error instanceof UsageError ? 2 : 1;
  } finally {
    if (directRoot) discardDirectStaging(directRoot);
  }
}
