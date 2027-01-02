// review-pair.mjs — freezes inputs once, launches the primary and supplemental cross-review seats
// (Codex, Claude via --writer codex, and optional Antigravity), and validates each output.
//
// Exit 0: every selected seat is valid. Exit 1: a seat is invalid or a read or launch failed. Exit 2: bad
// usage, a run inside a Home's enrolled clone or its job worktree, a `--project` run the Home does not admit, a dirty
// tree, owed or invalid pre-review evidence, a HEAD that moved after pre-review, an unsafe or existing attempt path, a
// malformed seat/settings file, a `--project` security profile that is unresolved, planted or not the source attempt's, or
// a Codex review whose session or workflow snapshot reviewWorkflow refuses, with nothing launched.
//
// --project <name>, run from a Home's root checkout, reviews that project's job worktree for --issue: every read of it
// is `git -C <worktree>` from the Home root, every reviewer starts at the Home root on the Home's seats, the attempt is
// written under the Home's worklog for the project, and no job history is recorded. Each seat's frozen lines open with the
// project's name and the one security profile line jobSecurityProfile gives for the frozen base, which the attempt keeps in
// `security-profile.txt`. A run of one seat whose plan, card or settled file comes from a sibling attempt needs that
// attempt's line to be the same up to the Home commit. No line of --context or --pending may open with its marker.
//
// Before any attempt folder it prints `job-evidence --pre-review --evidence <file|none> --pending <text>`'s report
// and refuses while the evidence is owed, or where the head it freezes is not the head that report judged.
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
import {
  ENROLLED_PROJECT_MARKER, SECURITY_PROFILE_MARKER, admittedOrOrdinary, cloneHome, homeProjectUse, jobQuestion,
  jobSecurityProfile, listedProjects, portableProjectName, projectBase, readJobPolicy,
} from './home-project.mjs';
import { recordJobEvent } from './job-history.mjs';
import { trustedGitEnv } from './lane/command.mjs';
import { LIGHT_MODELS } from './light-shadow.mjs';
import { authorizedClaudeReviewFallback, defaultRunner, readFetchedSettings } from './merge-evidence.mjs';
import { ghExecutable } from './posix-shell.mjs';
import { nativeCodexLaunch } from './process-inspection.mjs';
import { LOCAL_HERDR_TERMINAL, readOnlySeatEnv, treeSettings } from './runtimes.mjs';
import { resolveSqliteHome, verifyDirectNativeReview, verifyNativeReview, within } from './review-pair-native.mjs';
import {
  COMPLETION_LINE, ROLELESS_REMAINDER, directEventResult, isNativeThreadId, parseCodexRelayEvents, relayCause,
  validateAntigravityResult, validateClaudeResult,
} from './review-result.mjs';
import { cardRef } from './tracker.mjs';
import { REVIEW_WORKFLOW_ROOT_ENV, launchedWorkflow, onReviewedMain, verifyJobPin } from './workflow-pin.mjs';

export const REVIEW_PAIR_USAGE =
  'usage: node scripts/review-pair.mjs --issue <n> --attempt <name> --plan <file> --pending <text> --settled <file|none> --evidence <file|none>\n' +
  '                                   [--card <file>] [--context <file>] [--seats both|primary|supplemental] [--writer claude|codex] [--claude-fallback]\n' +
  '                                   [--project <name>] [--shadow-light]';

const SEATS = [
  { seat: 'reviewer', dir: 'primary' },
  { seat: 'reviewer-supplemental', dir: 'supplemental' },
];
// The Light shadow's seat: reviewer-supplemental's role in a folder of its own.
const LIGHT_SEAT = { seat: 'reviewer-supplemental', dir: 'light' };
// Every seat a Herdr-direct run launches, each staged in its own folder.
const DIRECT_SEATS = [...SEATS, LIGHT_SEAT];
// The light seat's result is information only, so it is stopped at the Herdr reviewer terminal's own deadline rather
// than holding the Full outcomes; a Full seat has none.
const LIGHT_DEADLINE_MS = 20 * 60_000;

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
  return ['--ask-for-approval', 'never', '-c', 'approval_policy="never"', '--disable', 'apps', '--disable', 'plugins', '--disable', 'memories',
    '-c', 'web_search="disabled"', 'exec', '-m', model, '-c', `model_reasoning_effort=${effort}`,
    '-c', 'agents.max_depth=2', '-s', 'read-only', '--skip-git-repo-check', '--json', '-o', resultPath, '-C', '.', '-'];
}

const ANTIGRAVITY_READS = Object.freeze(['diff', 'show', 'log', 'status', 'rev-parse', 'merge-base', 'ls-files', 'ls-tree']);
// The reads that would otherwise run a configured external diff or text conversion from the project.
const CONTENT_READS = new Set(['diff', 'show', 'log']);
const CONTENT_FLAGS = '--no-ext-diff --no-textconv';

// `path` in POSIX single quotes, as the prompt and the Antigravity allow list both name the reviewed worktree.
const shellQuoted = (path) => `'${path.replaceAll("'", "'\\''")}'`;

/**
 * Session-only permission policy for Antigravity reviews: allows read-only git inspection commands and a read-only
 * mount of the git common directory, which sandboxed git needs in a linked worktree, and denies file-write/edit
 * tools, external URL/MCP actuation and file reads of the peer folder and, with `shadowDir`, of the Light shadow's
 * folder: this run's attempt folder, or the job's saved shadow root. With `checkout`, a Home review's project
 * worktree, each read is allowed only as `git -C <checkout>`, its content reads with external diff and text conversion off.
 * Known limit: sandboxed shell commands still have workspace access; this policy bounds Antigravity's
 * direct file/MCP/URL tools and unsandboxed command allowlist.
 * @param {string} gitCommonDir
 * @param {string} [peerDir]
 * @param {string} [checkout]
 * @param {string} [shadowDir]
 */
function antigravitySettings(gitCommonDir, peerDir, checkout, shadowDir) {
  const deny = ['write_file(*)', 'mcp(*)', 'execute_url(*)', 'download_url(*)'];
  deny.splice(1, 0, ...[peerDir, shadowDir].filter(Boolean).map((dir) => `read_file(${dir})`));
  const reads = ANTIGRAVITY_READS.map((read) => checkout
    ? `command(git -C ${shellQuoted(checkout)} ${read}${CONTENT_READS.has(read) ? ` ${CONTENT_FLAGS}` : ''})`
    : `command(git ${read})`);
  return { permissions: { allow: [...reads, `read_file(${gitCommonDir})`], deny } };
}

/**
 * Antigravity (`agy`) argv for a sandboxed, non-interactive review with tool-level write/peer denies and a
 * read-only mount of the git common directory.
 * @param {{ model: string, prompt: string, gitCommonDir: string, peerDir?: string, checkout?: string,
 *   shadowDir?: string }} input
 */
export function antigravityArgs({ model, prompt, gitCommonDir, peerDir, checkout, shadowDir }) {
  return [
    '--model', model, '--sandbox', '--disable-slash-commands',
    '--settings', JSON.stringify(antigravitySettings(gitCommonDir, peerDir, checkout, shadowDir)),
    '--output-format', 'stream-json', '-p', prompt,
  ];
}

/**
 * Claude Code (`claude`) argv for a read-only non-interactive cross-review seat on Codex-built jobs; `model` overrides the
 * seat's own.
 * @param {{ seat: string, model?: string, prompt?: string }} input
 */
export function claudeArgs({ seat, model, prompt }) {
  return ['-p', '--agent', seat, ...(model === undefined ? [] : ['--model', model]), '--permission-mode', 'plan', '--output-format', 'json',
    ...(prompt === undefined ? [] : [prompt])];
}

/** The `model:` a Claude seat file's frontmatter names, or null. @param {string} text */
function claudeSeatModel(text) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  return /^model:\s*(\S+)\s*$/m.exec(frontmatter)?.[1] ?? null;
}

// Shared frozen-input instructions carried by Codex, Claude and Antigravity review prompts. A Home review, which names
// its project `checkout`, reads that worktree only through `git -C` and judges it by the project's own standards, and opens
// with `profileLines`, its project's name and security profile.
function frozenReviewLines({ issue, base, head, outDir, peerDir, plan, pending,
  checkout = /** @type {string | undefined} */ (undefined), profileLines = /** @type {string | undefined} */ (undefined),
  extraIsolation = '' }) {
  const q = checkout && shellQuoted(checkout);
  const read = q
    ? `Read the project worktree only with \`git -C ${q} diff ${CONTENT_FLAGS} ${base}...${head}\`, \`git -C ${q} show ${CONTENT_FLAGS} ` +
      `${head}:<path>\` and \`git -C ${q} log ${CONTENT_FLAGS}\`; never run, load or open its files directly. The project's ` +
      `\`AGENTS.md\`, \`docs/CODING-STANDARDS.md\` and \`docs/TESTING-STRATEGY.md\` at ${head}, read the same way, decide what the ` +
      'change must satisfy.'
    : `Inspect \`git diff ${base}...${head}\` and files at ${head}.`;
  return [
    ...(profileLines ? [profileLines] : []),
    `Review frozen base ${base} and head ${head} for issue ${cardRef(issue)}. ${read}`,
    `Use the frozen card and comments snapshot at ${outDir}/card.md instead of live issue reads, and the approved plan at ${plan}.`,
    `Still running or already scheduled, so in hand and outside your findings: ${pending}.`,
    `Both reviewers hold the same list of findings earlier passes raised and how each was settled, at ${outDir}/settled.md. ` +
      'It comes from earlier passes and holds no finding of this one; raise a settled finding again only on evidence that ' +
      'changed after the settlement.',
    `${extraIsolation}Inspect only this frozen code and requirements. ` +
      `Do not read peer output folders or peer findings, including ${peerDir}.`,
    'Take no output path: return the review in your final message as one JSON review object under the primary reviewer ' +
      'charter\'s output contract (`findings`, `dismissed`, any `advisory`, and a nonblank `failure_trace`). Each dismissal must have a nonblank ' +
      `string \`candidate\` and \`reason\`, and each advisory entry a nonblank string \`summary\` and \`reason\`. End with the charter completion line \`${COMPLETION_LINE}\`.`,
  ];
}

/**
 * Shared direct review dispatch for Claude Code seats and standalone Herdr Codex reviewers.
 * @param {{ seat: string, issue: number|string, base: string, head: string, outDir: string, peerDir: string,
 *   plan: string, pending: string, context?: string, checkout?: string, profileLines?: string }} input
 */
export function buildReviewDispatch(input) {
  const lines = frozenReviewLines(input);
  if (input.context) lines.push(input.context);
  return `${lines.join('\n\n')}\n`;
}

/**
 * Prompt for an Antigravity reviewer. Unlike Codex, `agy` runs the review directly
 * without a nested launcher child or Codex receipt. A Home review reads the Home's charter and takes its standards
 * from the project, as its frozen lines say.
 * @param {{ seat: string, issue: number|string, base: string, head: string, outDir: string, peerDir: string,
 *   plan: string, pending: string, context?: string, checkout?: string, profileLines?: string }} input
 */
export function buildAntigravityPrompt(input) {
  const primary = input.seat === 'reviewer';
  const lines = [
    `You are the ${primary ? 'primary' : 'independent supplemental'} reviewer (\`${input.seat}\`). Work read-only; report findings and do not edit files.`,
    input.checkout ? 'Read `.claude/agents/reviewer.md` (apply its charter body, review lenses and output contract).'
      : 'Read `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md`, `.claude/agents/reviewer.md` (apply its charter body, ' +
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

/** @type {NodeJS.ProcessEnv | undefined} */
let trustedEnv;
// Every Git call runs with the inherited variables that would select another repository cleared, computed once.
const gitEnv = () => (trustedEnv ??= trustedGitEnv(process.env));

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8' }).trim();
}

function parseArguments(args) {
  let values;
  try {
    ({ values } = parseArgs({ args, strict: true, allowPositionals: false, options: {
      issue: { type: 'string' }, attempt: { type: 'string' }, plan: { type: 'string' }, pending: { type: 'string' },
      settled: { type: 'string' }, evidence: { type: 'string' }, context: { type: 'string' }, card: { type: 'string' }, seats: { type: 'string', default: 'both' },
      writer: { type: 'string', default: 'claude' }, 'claude-fallback': { type: 'boolean', default: false },
      project: { type: 'string' }, 'shadow-light': { type: 'boolean', default: false },
    } }));
  } catch (error) {
    throw new UsageError(`${messageOf(error)}\n${REVIEW_PAIR_USAGE}`);
  }
  const { issue, attempt, plan, pending, settled, evidence, context, card, seats, writer, project } = values;
  const valid = issue && (card !== '' && /^[1-9]\d*$/.test(issue) && Number.isSafeInteger(Number(issue))) && attempt && /^[\w][\w.-]*$/.test(attempt) && plan && pending && settled && evidence
    && ['both', 'primary', 'supplemental'].includes(seats)
    && ['claude', 'codex'].includes(writer)
    && (project === undefined || portableProjectName(project));
  if (!valid) throw new UsageError(REVIEW_PAIR_USAGE);
  return { issue, attempt, plan, pending, settled, evidence, context, card, seats, writer, project, claudeFallback: values['claude-fallback'],
    shadowLight: values['shadow-light'] };
}

const HOME_ROUTE_REFUSAL = "a Home job's reviewers run from the Home root as home-job.md's Cross-family reviewers says; nothing was launched from the project checkout";

/**
 * Where a review reads and writes. A run inside an enrolled clone or any worktree of one is refused, since a reviewer
 * started there loads the project's configuration. Without --project the checkout is `cwd` and the worklog its own.
 * With it, `cwd` must be a Home's physical root checkout, and the checkout is the job worktree
 * `<home>/worktrees/<name>/job-<issue>` the Home admits, on exactly `job/<issue>`, whose worklog is the Home's for the
 * project. Every refusal is a UsageError.
 * @param {string} cwd @param {{ project?: string, issue: string }} options @param {NodeJS.ProcessEnv} env
 * @returns {{ checkout: string, worklog: string, homeJob: import('./home-project.mjs').HomeJob | null }}
 */
function reviewTarget(cwd, { project, issue }, env) {
  try {
    // Each path is exactly the line git printed, since a POSIX path may end in a space.
    const place = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'],
      { cwd, env, encoding: 'utf8' }).split(process.platform === 'win32' ? /\r?\n/ : '\n');
    if (place.pop() !== '' || place.length !== 2 || place.some((path) => !isAbsolute(path))) {
      throw new Error(`the checkout at ${cwd} could not be located`);
    }
    const [top, commonDir] = place.map((path) => longRealpath(path));
    const clone = dirname(commonDir);
    const runtimesOf = (home) => readJobPolicy({ cwd: home, home, env }).runtimes;
    // A refused job deliberately goes on to the clone question, whose own refusal throws its cause.
    if (homeProjectUse(jobQuestion(top, env)).use === 'usable'
      || admittedOrOrdinary(homeProjectUse({ home: cloneHome(clone), find: { position: clone, runtimesOf } }))) {
      throw new UsageError(HOME_ROUTE_REFUSAL);
    }
    if (project === undefined) return { checkout: cwd, worklog: join(longRealpath(cwd), '.claude', 'worklog'), homeJob: null };
    if (longRealpath(cwd) !== cwd || top !== cwd || commonDir !== join(cwd, '.git') || listedProjects(cwd) === null) {
      throw new UsageError("--project runs only from a Home's root checkout");
    }
    const worktree = join(cwd, 'worktrees', project, `job-${issue}`);
    const homeJob = admittedOrOrdinary(homeProjectUse(jobQuestion(worktree, env)))?.job;
    if (!homeJob || longRealpath(homeJob.home) !== cwd || homeJob.entry.name !== project) {
      throw new UsageError(`the Home at ${cwd} admits no job worktree of ${project} for ${cardRef(issue)}`);
    }
    requireJobBranch(homeJob.worktree, git(cwd, '-C', homeJob.worktree, 'branch', '--show-current'), issue);
    return { checkout: homeJob.worktree, worklog: homeJob.worklog, homeJob };
  } catch (error) {
    throw error instanceof UsageError ? error : new UsageError(messageOf(error));
  }
}

/** @typedef {{ commit: string, root: string }} ReviewWorkflow A coordinated job's verified workflow snapshot. */

/**
 * The verified snapshot a coordinated job's Codex reviewers run from, or null for a hand-started session, one with no
 * coordinator mark in its environment or in Herdr's record. The snapshot must be the one that record names, intact, on
 * reviewed main and equal to the integration checkout in every shared contract. Every refusal is a UsageError, a session
 * in a Herdr terminal whose record cannot be read included, since that record may hold the only mark it has left.
 * @param {{ env: NodeJS.ProcessEnv, cwd: string }} options
 * @returns {ReviewWorkflow | null}
 */
function reviewWorkflow({ env, cwd }) {
  const launched = launchedWorkflow({ env, cwd });
  const claimed = env.FABRAIK_WORKFLOW_ROOT || undefined;
  if (env.FABRAIK_COORDINATED_JOB !== '1' && claimed === undefined && !launched?.coordinated) {
    if (env.HC_TERMINAL_ID && launched === undefined) {
      throw new UsageError("Herdr's record of this terminal could not be read, so this session cannot be shown to be hand-started; run the review again");
    }
    return null;
  }
  try {
    if (launched === undefined) throw new Error("Herdr's record of this terminal could not be read");
    if (launched.root === undefined) throw new Error("Herdr's record of this job's launch names no single workflow root");
    if (launched.root !== claimed) {
      throw new Error(`Herdr's record of this job's launch names ${launched.root}, but its environment names ${claimed ?? 'no workflow root'}`);
    }
    const workflow = verifyJobPin({ env, cwd, drift: true, runtime: 'codex' });
    if (!onReviewedMain({ cwd, commit: workflow.commit })) throw new Error(`the workflow commit ${workflow.commit} is not on origin/main`);
    return workflow;
  } catch (error) {
    // A git failure can span lines; the refusal is one.
    throw new UsageError(`${messageOf(error).replace(/\s*\n\s*/g, ' ')}; resume the job through the coordinator`);
  }
}

// The branch names the attempt folder, so a Home review reads only the card's own branch, at admission and at freezing.
function requireJobBranch(worktree, branch, issue) {
  if (branch !== `job/${issue}`) {
    throw new UsageError(`the job worktree ${worktree} is on ${branch || 'no branch'}, not job/${issue}`);
  }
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
const HOOK_ENV_UNSET = ['NODE_OPTIONS', 'NODE_PATH', 'BASH_ENV', 'ENV', REVIEW_WORKFLOW_ROOT_ENV];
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

// Only Git reads take the default environment; every other program is given its own.
function boundedRead(program, args, { cwd, env = gitEnv() }) {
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

// The snapshot's copy of a file Codex loads from the integration checkout, whose own copy must be a physical file equal to it.
function verifyPinnedEntrypoint(root, workflowRoot, path) {
  const pinned = installedRead(workflowRoot, path);
  if (!installedRead(root, path).equals(pinned)) throw new Error();
  return pinned;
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
  if (policy?.inherit !== 'none') return false;
  if (policy.set == null) return true;
  if (Object.getPrototypeOf(policy.set) !== Object.prototype) return false;
  const keys = Object.keys(policy.set);
  // The one admitted variable only stops npm running lifecycle scripts, such as prepare, in the reviewer's shell.
  return keys.length === 0 || (keys.length === 1 && keys[0] === 'npm_config_ignore_scripts' && policy.set[keys[0]] === 'true');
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
 * byte-order-marked output would grant a different directory and throws. Git runs from `from`.
 * @param {string} cwd @param {string} [from]
 */
function gitCommonDirectory(cwd, from = cwd) {
  const reported = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(boundedRead('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: from }))
    .replace(process.platform === 'win32' ? /\r?\n$/ : /\n$/, '');
  if (!isAbsolute(reported)) throw new Error();
  return longRealpath(reported);
}

/**
 * The git common directory an Antigravity launch may read. Refuses one that cannot be read, and one containing `*`,
 * which an Antigravity read rule treats as a wildcard that would widen the grant to every file. A Home review reads
 * its project `homeCheckout`'s, and that worktree, which each allowed read names, is refused on the same ground.
 * @param {string} cwd @param {string} [homeCheckout]
 */
function antigravityGitCommonDir(cwd, homeCheckout) {
  if (homeCheckout?.includes('*')) {
    throw new Error(`the job worktree ${homeCheckout} contains *, which an Antigravity read rule treats as a wildcard`);
  }
  let dir;
  try {
    dir = gitCommonDirectory(homeCheckout ?? cwd, cwd);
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
 * Verifies the hook, seat charter, handoff entrypoint, hook adapter and seat settings a reviewer runs on, naming each
 * step's cause through `step` before it runs. With no `workflow` they are the integration checkout's committed copies.
 * With one, the hook and seat are its snapshot's and the integration checkout's hook definition and handoff hook must
 * equal it. The adapter and the other shared files need no step, because the caller verified the whole snapshot and its
 * drift. `reportedHook` is the hook command Codex on `platform` reports.
 * @param {{ root: string, cwd: string, seat: string, requested: ReturnType<typeof seatSettings>, platform: NodeJS.Platform,
 *   trustArgs: readonly string[], workflow: ReviewWorkflow | null }} input @param {(cause: string) => void} step
 */
function verifyInstalledReviewer({ root, cwd, seat, requested, platform, trustArgs, workflow }, step) {
  step('the installed integration hook or reviewer charter differs or cannot be read');
  const definition = workflow ? verifyPinnedEntrypoint(root, workflow.root, CODEX_HOOKS) : verifyCommittedEntrypoint(root, cwd, CODEX_HOOKS);
  const hookGroups = JSON.parse(definition.toString()).hooks.PreToolUse;
  const expectedHooks = hookGroups.flatMap(({ matcher, hooks }) => matcher == null
    ? hooks.filter(({ type, command }) => type === 'command' && command === HANDOFF_COMMAND) : []);
  // hooks/list verifies active trust but does not expose the native failure policy.
  if (expectedHooks.length !== 1 || expectedHooks[0].onFailure !== 'block') throw new Error();
  const reportedHook = platform === 'win32' ? expectedHooks[0].commandWindows : HANDOFF_COMMAND;
  if (typeof reportedHook !== 'string' || !reportedHook.trim()) throw new Error();
  const { parse } = createRequire(import.meta.url)('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs');
  const seatFile = `.codex/agents/${seat}.toml`;
  const { name, sandbox_mode: sandbox, developer_instructions: charter, model, model_reasoning_effort: effort } =
    parse((workflow ? installedRead(workflow.root, seatFile) : verifyCommittedEntrypoint(root, cwd, seatFile)).toString());
  if (name !== seat || sandbox !== 'read-only' || typeof charter !== 'string' || !charter.trim()) throw new Error();
  verifyDirectHookTrustArgs(trustArgs, root, parse);

  if (workflow) {
    step("the integration checkout's handoff hook entrypoint could not be read or differs from the verified workflow snapshot");
    verifyPinnedEntrypoint(root, workflow.root, HANDOFF_ENTRYPOINT);
  } else {
    step('the installed handoff hook entrypoint could not be read or differs from the trusted integration commit');
    verifyCommittedEntrypoint(root, cwd, HANDOFF_ENTRYPOINT);

    step('the installed Codex hook adapter could not be read or differs from the trusted integration commit');
    verifyCommittedEntrypoint(root, cwd, CODEX_ADAPTER);
  }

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
 * private folder, named by its seat folder `dir`, is made under the caller's attempt staging root, beside its peers',
 * which its profile denies. With a coordinated job's verified `workflow`, the parent terminal's launch must still name it,
 * and the seat and its hooks run from it.
 * @param {{cwd: string, issue: string, seat: string, dir: string, requested: ReturnType<typeof seatSettings>, stagingRoot: string,
 *   workflow?: ReviewWorkflow | null}} input
 * @param {{readBinding?: typeof import('./herdr-binding.mjs').readLiveCodexBinding, codexConfigArgs?: readonly string[],
 * listHooks?: typeof directHookList, listMcp?: typeof mcpInventory, probeHook?: typeof probeInstalledHook}} dependencies
 */
export async function prepareDirectReviewer({ cwd, issue, seat, dir, requested, stagingRoot, workflow = null }, {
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
    const { herdrCommand } = await import('./board-claim.mjs');
    const { readLiveCodexBinding } = await import('./herdr-binding.mjs');
    const hc = herdrCommand('hc', DIRECT_PREFLIGHT_MS);
    const binding = await (readBinding ?? readLiveCodexBinding)({ root, hc });
    const parent = binding.terminalAddress;
    if (binding.card !== Number(issue) || !LOCAL_HERDR_TERMINAL.test(parent)) throw new Error();

    const live = await readHerdrJson(hc, ['get', '--json', parent]);
    if (workflow && nativeCodexLaunch(live?.argv)?.workflowRoot !== workflow.root) throw new Error();

    cause = 'the exact native Codex executable could not be verified';
    const foreground = live?.foreground;
    const argv0 = Array.isArray(foreground?.argv) ? foreground.argv[0] : undefined;
    if (live?.address !== parent || live.state !== 'live' || live.created_ms !== binding.terminalCreatedMs
      || foreground?.name !== 'codex' || !Number.isSafeInteger(foreground.pid) || foreground.pid <= 0
      || typeof argv0 !== 'string' || !isAbsolute(argv0)) throw new Error();
    const executable = longRealpath(argv0);
    if (readlinkSync(`/proc/${foreground.pid}/exe`) !== executable || !lstatSync(executable).isFile()) throw new Error();

    cause = 'the installed integration hook or reviewer charter differs or cannot be read';
    if (!DIRECT_SEATS.some((entry) => entry.seat === seat && entry.dir === dir)) throw new Error();
    const { charter, model, effort } = verifyInstalledReviewer({ root, cwd, seat, requested, platform: process.platform,
      trustArgs: hookTrustArgs, workflow }, step);

    cause = 'the same-job execution receipts are missing or could not be safely frozen';
    const receipts = readExecutionReceipts(join(worklog, worklogFileName(`job/${issue}`)));

    const readable = new Set([cwd, executable, gitCommon]);
    cause = 'the physical native Codex home or SQLite index could not be pinned';
    const { codexHome, sqliteHome, indexPath } = nativeIndex(readable);
    const hookPath = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter);
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, PATH: hookPath, CODEX_HOME: codexHome, CODEX_SQLITE_HOME: sqliteHome, FABRAIK_CODEX_DIRECT_REVIEWER: '1' };
    for (const name of HOOK_ENV_UNSET) delete env[name];
    if (workflow) env[REVIEW_WORKFLOW_ROOT_ENV] = workflow.root;
    const options = { cwd, env };
    const flags = [...hookTrustArgs, ...DIRECT_REVIEWER_FLAGS,
      '-c', `sqlite_home=${tomlString(sqliteHome)}`,
      '-c', `model=${tomlString(model)}`, '-c', `model_reasoning_effort=${tomlString(effort)}`,
      '-c', `developer_instructions=${tomlString(charter)}`];

    cause = 'a private standalone review staging directory could not be isolated';
    const seatStaging = join(stagingRoot, dir);
    mkdirSync(seatStaging, { mode: 0o700 });
    staging = seatStaging;
    if ((statSync(stagingRoot).mode & 0o777) !== 0o700
      || [...readable, codexHome, sqliteHome].some((path) => within(path, stagingRoot))) throw new Error();
    const inputs = join(staging, 'inputs');
    mkdirSync(inputs, { mode: 0o700 });
    writeFileSync(join(inputs, EXECUTION_RECEIPTS), receipts, { mode: 0o600 });
    // Explicit denies keep private storage out of the broader read grants, including :minimal.
    const peers = DIRECT_SEATS.filter((entry) => entry.dir !== dir).map((entry) => join(stagingRoot, entry.dir));
    const denied = new Set([worklog, codexHome, sqliteHome, ...peers]);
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
      charter, permissionProfile, receipts, hookPath, workflow } };
  } catch {
    if (staging) discardDirectStaging(staging);
    return { cause, context: null };
  }
}

/**
 * Prepares a seat to run `codex exec` directly under its committed read-only sandbox where no Herdr binding applies.
 * The one command PATH gives the job runs every native call; there is no foreground process image to bind. The seat
 * writes only into its reserved worklog folder; the native index is the pinned one. With `homeRoot`, `cwd` is the Home
 * root checkout the caller has verified. The reviewer runs on the hook and seats of a coordinated job's verified
 * `workflow`, or on the integration checkout's committed ones where there is none.
 * @param {{cwd: string, issue: string, seat: string, requested: ReturnType<typeof seatSettings>, homeRoot?: boolean,
 *   workflow?: ReviewWorkflow | null}} input
 * @param {{platform?: NodeJS.Platform, commandOnPath?: (name: string) => NativeCommand | null,
 *   listHooks?: typeof directHookList, listMcp?: typeof mcpInventory, runSync?: RunSync}} [dependencies]
 */
export async function prepareDirectExec({ cwd, issue, seat, requested, homeRoot = false, workflow = null }, {
  platform = process.platform, commandOnPath: resolveCommand = commandOnPath, listHooks = directHookList,
  listMcp = mcpInventory, runSync = spawnSync,
} = {}) {
  let cause = 'the exact registered job checkout could not be verified';
  const step = (next) => { cause = next; };
  try {
    const root = homeRoot ? cwd : (await registeredJobCheckout(cwd, issue)).root;

    cause = 'the installed integration hook or reviewer charter differs or cannot be read';
    if (!SEATS.some((entry) => entry.seat === seat)) throw new Error();
    const { charter, model, effort, reportedHook } = verifyInstalledReviewer({ root, cwd, seat, requested, platform,
      trustArgs: [], workflow }, step);

    cause = 'codex could not be resolved on PATH';
    const command = resolveCommand('codex');
    if (!command) throw new Error();

    cause = 'the physical native Codex home or SQLite index could not be pinned';
    const { codexHome, sqliteHome, indexPath } = nativeIndex(new Set([cwd]));

    // A Home review's seat starts with the inherited variables that would select another repository cleared.
    /** @type {NodeJS.ProcessEnv} */
    const env = readOnlySeatEnv({ ...(homeRoot ? gitEnv() : process.env), CODEX_HOME: codexHome,
      CODEX_SQLITE_HOME: sqliteHome, FABRAIK_CODEX_DIRECT_REVIEWER: '1' }, seat);
    for (const name of HOOK_ENV_UNSET) delete env[name];
    if (workflow) env[REVIEW_WORKFLOW_ROOT_ENV] = workflow.root;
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
  const { staging, inputs, hc, parent, cwd, codexHome, sqliteHome, executable, flags, hookPath, workflow } = direct;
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
    // The /usr/bin/env prefix runDirectHerdrTerminal adds reads the leading word as an assignment.
    const argv = [...(workflow ? [`${REVIEW_WORKFLOW_ROOT_ENV}=${workflow.root}`] : []), '/bin/sh', '-c', DIRECT_SHELL, 'fabraik-direct-review', codexHome, sqliteHome, promptPath, paths.events, paths.stderr,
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
 * A bound Herdr seat, or the direct-exec seat of a coordinated job or a Home review, whose preflight refused stays owed
 * with that cause on its `transport`: nothing launches on any other transport.
 * @param {{ seat: string, dir: string, runtime: string }} entry
 * @param {ReturnType<typeof seatSettings>} requested @param {string} cause
 * @param {'herdr-direct' | 'direct-exec'} [transport]
 */
function owedDirect({ seat, dir, runtime }, requested, cause, transport = 'herdr-direct') {
  return { seat, dir, runtime, model: requested.model, requested, direct: null, terminal: null, exitCode: null,
    launchedAt: null, exitedAt: null, spawnError: cause, transport };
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
 * Proves a `direct-exec` review from the files Codex wrote into the seat folder, bound to the physical checkout, and
 * for a Home review to the project worktree `homeCheckout` it read.
 * @param {Awaited<ReturnType<typeof launch>> & { transport: 'direct-exec', direct: DirectExecContext }} exit
 * @param {string} seatDir @param {string} attempt @param {string} [homeCheckout]
 */
function saveDirectExecReview(exit, seatDir, attempt, homeCheckout) {
  if (exit.spawnError || exit.exitCode !== 0) {
    return { cause: exit.spawnError ?? `the codex exit status was ${exit.exitCode}`, threadId: null, proof: null };
  }
  try {
    const verified = verifyStandaloneReview({ ...exit, attempt }, { transport: 'direct-exec', events: readFileSync(join(seatDir, 'events.jsonl')),
      review: readFileSync(join(seatDir, 'review.md')), prompt: Buffer.from(exit.promptText), charter: exit.direct.charter,
      permissionProfile: READ_ONLY_PROFILE });
    return verified.proof ? { ...verified, proof: { ...verified.proof, physicalCwd: exit.direct.cwd,
      ...(homeCheckout ? { checkout: homeCheckout } : {}) } } : verified;
  } catch {
    return { cause: 'the direct-exec review artifacts could not be read', threadId: null, proof: null };
  }
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof prepareDirectExec>>['context']>} DirectExecContext */

// Starts one launcher, or a prepared `direct-exec` reviewer, and returns the promise of its exit; nothing is awaited here.
// A Home review's seats start at the Home root, with the inherited variables that would select another repository
// cleared, reading its project worktree `homeCheckout` only through `git -C`. A seat still running at `deadlineMs` is
// killed, and its exit records that as its spawn error.
function launch({ seat, dir, runtime, settings, outDir, peerDir, promptText, cwd, gitCommonDir,
  homeCheckout = /** @type {string | undefined} */ (undefined),
  shadowDir = /** @type {string | undefined} */ (undefined),
  deadlineMs = /** @type {number | undefined} */ (undefined),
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
  const args = direct ? [...direct.flags, 'exec', '-s', 'read-only', '--skip-git-repo-check', '--json', '-o', resultPath,
    '-C', homeCheckout ? '.' : direct.cwd, '-']
    : runtime === 'antigravity' ? antigravityArgs({ model: settings.model, prompt: promptText, gitCommonDir, peerDir, checkout: homeCheckout, shadowDir })
      : runtime === 'claude' ? claudeArgs({ seat, model: settings.model, prompt: promptOnStdin ? undefined : promptText })
        : launchArgs({ ...settings, resultPath });
  const fds = [
    ...(promptOnStdin ? [openSync(join(seatDir, 'prompt.md'), 'r')] : []),
    openSync(join(seatDir, runtime === 'claude' ? 'result.json' : 'events.jsonl'), 'w'),
    openSync(join(seatDir, 'stderr.log'), 'w'),
  ];
  return new Promise((done) => {
    let settled = false;
    let timer;
    let overdue = false;
    // An interrupt of review-pair stops the detached seat's whole process group, then takes its default course.
    const interrupted = (signal) => {
      endProcessTree(child, process.platform, spawnSync);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
      process.kill(process.pid, signal);
    };
    const finish = (exitCode, spawnError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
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
          cwd: physicalCwd, env: direct?.env ?? (runtime === 'codex' ? readOnlySeatEnv(homeCheckout ? gitEnv() : process.env, seat)
            : homeCheckout ? gitEnv() : undefined),
          stdio: promptOnStdin ? fds : ['ignore', ...fds],
          detached: deadlineMs !== undefined && !isWindows,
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
    if (deadlineMs !== undefined && !isWindows) {
      process.on('SIGINT', interrupted);
      process.on('SIGTERM', interrupted);
    }
    child.once('error', (error) => finish(null, error.message));
    child.once('close', (code, signal) => finish(code, overdue ? 'light seat exceeded its deadline' : signal ? `killed by ${signal}` : undefined));
    if (deadlineMs !== undefined) {
      timer = setTimeout(() => {
        overdue = true;
        endProcessTree(child, process.platform, spawnSync);
      }, deadlineMs);
    }
  });
}

// The name a seat's log lines carry; the light seat shares reviewer-supplemental's seat name.
const seatLabel = ({ seat, dir }) => (dir === 'light' ? `${seat} light shadow` : seat);

// The sibling attempt folders of `outDir` that hold any of the input files `sources`.
function sourceAttemptsOf(sources, outDir) {
  const parents = sources.filter(Boolean).map((source) => dirname(longRealpath(source)));
  return new Set(parents.filter((parent) => dirname(parent) === dirname(outDir) && parent !== outDir));
}

// Where an attempt records its security profile line.
const PROFILE_RECORD = 'security-profile.txt';
const HOME_COMMIT_FIELD = '; Home main ';

// Refuses a retry whose source attempt was reviewed under another security profile, or records none. The Home commit ends
// the line and may differ, since an unrelated Home commit leaves the profile as it was.
function requireSameProfile(sourceAttempt, profileLine) {
  const governed = profileLine.slice(0, profileLine.lastIndexOf(HOME_COMMIT_FIELD) + HOME_COMMIT_FIELD.length);
  let recorded = '';
  try {
    recorded = readFileSync(join(sourceAttempt, PROFILE_RECORD), 'utf8');
  } catch {
    // A missing or unreadable record is refused below.
  }
  if (!recorded.startsWith(governed) || !/^[0-9a-f]+\)\n$/.test(recorded.slice(governed.length))) {
    throw new UsageError(`the source attempt ${sourceAttempt} does not record this run's security profile; run a fresh full attempt`);
  }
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
 *   prepareDirectExec?: typeof prepareDirectExec, lightDeadlineMs?: number }} [options]
 * @returns {Promise<number>}
 */
export async function main(args = process.argv.slice(2), {
  cwd = process.cwd(), output = console, prepareDirectReviewer: prepareDirect = prepareDirectReviewer,
  prepareDirectExec: prepareExec = prepareDirectExec, lightDeadlineMs = LIGHT_DEADLINE_MS,
} = {}) {
  // The private attempt staging root that holds each Herdr-direct seat's folder.
  /** @type {string | undefined} */
  let directRoot;
  try {
    const options = parseArguments(args);
    const { checkout, worklog, homeJob } = reviewTarget(cwd, options, gitEnv());
    // Set only for a Home review, whose project worktree every read names.
    const homeCheckout = homeJob ? checkout : undefined;
    const selected = SEATS.filter(({ dir }) => options.seats === 'both' || options.seats === dir);
    const peerFamily = options.writer === 'codex' ? 'claude' : 'codex';
    const workflow = peerFamily === 'codex' ? reviewWorkflow({ env: process.env, cwd }) : null;
    // A coordinated job's Codex review takes its route settings and seats from its verified snapshot.
    const reviewerRoot = workflow?.root ?? cwd;
    let settings;
    try {
      settings = treeSettings(reviewerRoot);
    } catch (error) {
      throw new UsageError(messageOf(error));
    }
    const { supplementalReviewer: configuredSupplemental, herdr } = settings;
    if (options.shadowLight) {
      if (options.seats !== 'both') throw new UsageError('--shadow-light needs --seats both');
      if (options.claudeFallback) throw new UsageError('--shadow-light cannot run with --claude-fallback');
    }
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
        return seatSettings(readFileSync(join(reviewerRoot, file), 'utf8'), file);
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
    };
    // The Light shadow's reviewer-supplemental, of the reviewers' family, runs only on that family's pin.
    const lightPin = LIGHT_MODELS[peerFamily];
    if (options.shadowLight) {
      const file = peerFamily === 'codex' ? '.codex/agents/reviewer-supplemental.toml' : '.claude/agents/reviewer-supplemental.md';
      let found;
      if (peerFamily === 'codex') {
        found = settingsOf('supplemental').model;
      } else {
        try {
          found = claudeSeatModel(readFileSync(join(cwd, file), 'utf8'));
        } catch {
          throw new UsageError(`the light seat file ${file} cannot be read`);
        }
      }
      if (found !== lightPin) throw new UsageError(`the light seat ${file} names model ${found ?? 'none'}, not the pin ${lightPin}`);
    }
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
    if (homeJob) {
      for (const [option, text] of [['--context', context], ['--pending', options.pending]]) {
        // Known limit: the marker after any other character on its line is a quotation, which the charters read as evidence.
        if (text?.split(/[\n\r\u2028\u2029]/).some((line) => line.trimStart().startsWith(SECURITY_PROFILE_MARKER))) {
          throw new UsageError(`${option} has a line that opens with "${SECURITY_PROFILE_MARKER}", which only this command may write in a Home review`);
        }
      }
    }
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
    if (options.shadowLight) {
      const requested = peerFamily === 'codex' ? settingsOf('supplemental') : null;
      launchers.push(requested ? { ...LIGHT_SEAT, runtime: 'codex', settings: launcherSettings(requested, primary), requested }
        : { ...LIGHT_SEAT, runtime: 'claude', settings: { model: lightPin } });
    }

    // Every freeze read names the reviewed checkout and runs from `cwd`; a Home review takes no index lock in the project.
    const frozen = (...readArgs) => git(cwd, '-C', checkout, ...readArgs);
    if (frozen(...(homeJob ? ['--no-optional-locks'] : []), 'status', '--porcelain') !== '') {
      throw new UsageError('the tree is dirty: commit or discard uncommitted changes before a review');
    }
    const preReview = spawnSync(process.execPath, [fileURLToPath(new URL('../job-evidence.mjs', import.meta.url)), '--pre-review',
      `--evidence=${options.evidence === 'none' ? 'none' : resolve(cwd, options.evidence)}`, `--pending=${options.pending}`],
    { cwd: checkout, env: gitEnv(), encoding: 'utf8' });
    if (preReview.stdout) output.log(preReview.stdout.trimEnd());
    if (preReview.error || preReview.status !== 0) {
      throw new UsageError(preReview.error ? messageOf(preReview.error) : preReview.stderr.trimEnd() || 'pre-review evidence is owed');
    }
    const judgedHead = /^pre-review: head ([0-9a-f]{40}|[0-9a-f]{64}) /m.exec(preReview.stdout)?.[1];
    if (judgedHead === undefined) throw new UsageError('pre-review printed no `pre-review: head <sha>` line; rerun the review');
    const branch = frozen('branch', '--show-current');
    if (homeJob) requireJobBranch(checkout, branch, options.issue);
    const physicalCwd = longRealpath(cwd);
    const outDir = join(worklog, `${branch}-cross-review`, options.attempt);
    if (existsSync(outDir)) throw new UsageError(`the attempt folder ${outDir} exists: name a new attempt`);
    // The light seat writes only here, so the cross-review attempt's folders, outcomes and receipts stay the Full pair's.
    const lightShadowRoot = join(worklog, `${branch}-light-shadow`);
    const lightOutDir = options.shadowLight ? join(lightShadowRoot, options.attempt) : null;
    if (lightOutDir && existsSync(lightShadowRoot)) {
      throw new UsageError(`the light shadow folder ${lightShadowRoot} exists: a job's Light shadow runs once`);
    }
    const comparesProfile = homeJob !== null && selected.length === 1;
    const sourceAttempts = claudeFallback || comparesProfile ? sourceAttemptsOf([planSource, cardSource, settledSource], outDir) : new Set();
    /** @type {string | null} */
    let claudeFallbackPeerDir = null;
    if (claudeFallback) {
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

    const base = projectBase((readArgs) => frozen(...readArgs));
    const head = frozen('rev-parse', 'HEAD');
    // The review must freeze the head pre-review judged, or a commit landing in between would be reviewed unchecked.
    if (head !== judgedHead) {
      throw new UsageError(`HEAD moved from ${judgedHead.slice(0, 9)}, the head pre-review judged, to ${head.slice(0, 9)}; rerun the review`);
    }
    /** @type {string | null} */
    let profileLine = null;
    if (homeJob) {
      const { home, entry } = homeJob;
      const { value, line } = jobSecurityProfile({ home, entry, base, gh: defaultRunner(ghExecutable(), 'gh.exe', { cwd, env: gitEnv() }) });
      if (value === undefined) throw new UsageError(`${line}; no seat is launched and the review stays owed`);
      if (comparesProfile) for (const sourceAttempt of sourceAttempts) requireSameProfile(sourceAttempt, line);
      profileLine = line;
    }
    const gitCommonDir = launchers.some(({ runtime }) => runtime === 'antigravity') ? antigravityGitCommonDir(cwd, homeCheckout) : null;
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
    if (lightOutDir) {
      for (const path of [lightShadowRoot, lightOutDir, join(lightOutDir, 'light')]) {
        try {
          mkdirSync(path, { mode: 0o700 });
        } catch (error) {
          if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') throw new UsageError(`the light shadow folder ${path} exists: a job's Light shadow runs once`);
          throw error;
        }
        requirePhysicalAttemptDirectory(path);
      }
    }
    if (profileLine !== null) writeFileSync(join(outDir, PROFILE_RECORD), `${profileLine}\n`);
    const plan = join(outDir, 'plan.md');
    writeFileSync(plan, planText);
    const card = cardSnapshot ?? execFileSync('gh', ['issue', 'view', options.issue,
      ...(homeJob ? ['--repo', `github.com/${homeJob.entry.repository}`] : []), '--json', 'title,body,comments', '--jq',
      '"# \\(.title)\\n\\n\\(.body)\\n\\n## Comments\\n\\n" + (.comments | map(.body) | join("\\n\\n---\\n\\n"))'],
    { cwd, encoding: 'utf8' });
    writeFileSync(join(outDir, 'card.md'), card);
    writeFileSync(join(outDir, 'settled.md'), settledText);
    if (lightOutDir) {
      for (const [name, text] of Object.entries({ 'plan.md': planText, 'card.md': card, 'settled.md': settledText })) {
        writeFileSync(join(lightOutDir, name), text);
      }
    }

    // A Codex seat in a Codex Herdr job on Linux, inside a Herdr terminal with a Codex thread, launches directly, or stays
    // owed with its preflight cause and launches nothing. Anywhere else, including a Claude Herdr job, it runs
    // `direct-exec`, or the named launcher once its direct-exec preflight has refused. A coordinated job's seat never takes
    // the named launcher, and a Home review's runs only `direct-exec` at the Home root: each stays owed instead.
    /** @type {Map<string, DirectContext>} */
    const direct = new Map();
    /** @type {Map<string, DirectExecContext>} */
    const directExec = new Map();
    /** @type {Map<string, ReturnType<typeof owedDirect>>} */
    const owed = new Map();
    if (launchers.some(({ runtime }) => runtime === 'codex')) {
      const herdrRoute = !homeJob && herdr && process.platform === 'linux' && Boolean(process.env.HC_TERMINAL_ID)
        && Boolean(process.env.CODEX_THREAD_ID);
      if (herdrRoute) directRoot = mkdtempSync(join(longRealpath('/tmp'), 'fabraik-direct-review-'));
      for (const entry of launchers) {
        // Only a Codex launcher carries requested seat settings.
        const requested = 'requested' in entry ? entry.requested : null;
        if (!requested) continue;
        const input = { cwd: longRealpath(cwd), issue: options.issue, seat: entry.seat, requested, workflow };
        if (directRoot) {
          const { cause, context } = await prepareDirect({ ...input, dir: entry.dir, stagingRoot: directRoot });
          if (context) direct.set(entry.dir, context);
          else owed.set(entry.dir, owedDirect(entry, requested, cause));
        } else {
          const { cause, context } = await prepareExec({ ...input, homeRoot: Boolean(homeJob) });
          if (context) directExec.set(entry.dir, context);
          else if (homeJob || workflow) owed.set(entry.dir, owedDirect(entry, requested, cause, 'direct-exec'));
          else output.log(`${seatLabel(entry)}: fallback to named Codex reviewer (${cause})`);
        }
      }
    }
    const running = launchers.map((entry) => {
      const seatOutDir = entry.dir === 'light' && lightOutDir ? lightOutDir : outDir;
      const owedExit = owed.get(entry.dir);
      if (owedExit) return { ...entry, outDir: seatOutDir, owedExit, directContext: null, execContext: null };
      const execContext = directExec.get(entry.dir) ?? null;
      // The light seat's peers are both Full seats, so its prompt names their whole attempt folder.
      const peerDir = claudeFallbackPeerDir ?? (entry.dir === 'light' ? outDir : join(outDir, entry.dir === 'primary' ? 'supplemental' : 'primary'));
      const directContext = direct.get(entry.dir) ?? null;
      const promptContext = directContext
        ? [`Inspect the frozen test evidence at ${join(directContext.inputs, EXECUTION_RECEIPTS)}.`, context].filter(Boolean).join('\n\n')
        : context || undefined;
      const promptInput = {
        seat: entry.seat, issue: options.issue, base, head, peerDir,
        outDir: directContext?.inputs ?? seatOutDir, plan: join(directContext?.inputs ?? seatOutDir, 'plan.md'),
        pending: options.pending, context: promptContext, checkout: homeCheckout,
        profileLines: homeJob ? `${ENROLLED_PROJECT_MARKER}${homeJob.entry.name}\n${profileLine}` : undefined,
      };
      const prompt = entry.runtime === 'antigravity'
        ? { promptText: buildAntigravityPrompt(promptInput) }
        : entry.runtime === 'claude' || directContext || execContext
          ? { promptText: buildReviewDispatch(promptInput) }
          : buildNamedPrompt(promptInput);
      writeFileSync(join(seatOutDir, entry.dir, 'prompt.md'), prompt.promptText);
      if (entry.dir === 'light') {
        writeFileSync(join(seatOutDir, 'light', 'light.json'), `${JSON.stringify({ runtime: entry.runtime, model: lightPin })}\n`);
      }
      return { ...entry, outDir: seatOutDir, peerDir, shadowDir: lightOutDir ?? (existsSync(lightShadowRoot) ? lightShadowRoot : undefined), ...prompt, owedExit: undefined, directContext, execContext };
    });
    if (supplementalFallback) output.log(supplementalFallback);
    // The job's review begins with its first seat launch, so a run whose every seat is owed records nothing. A Home review
    // records no job history.
    if (!homeJob && running.some((entry) => !entry.owedExit)) {
      recordJobEvent('review', { root: cwd, issue: Number(options.issue) });
    }
    // Every selected seat starts before any is awaited, and no relay is read until all have exited.
    const exits = await Promise.all(running.map((entry) => entry.owedExit ?? (entry.directContext
      ? launchDirect(entry, entry.directContext, options.attempt, { 'card.md': card, 'plan.md': planText, 'settled.md': settledText })
      : launch({ ...entry, cwd, gitCommonDir, homeCheckout, direct: entry.execContext,
        deadlineMs: entry.dir === 'light' ? lightDeadlineMs : undefined }))));

    let allValid = true;
    for (const [index, exit] of exits.entries()) {
      const seatDir = join(running[index].outDir, exit.dir);
      // The light seat's result is information only, so it never decides the run's exit.
      const light = exit.dir === 'light';
      const label = seatLabel(exit);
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
        const { cause, threadId, proof } = exit.transport === 'direct-exec' ? saveDirectExecReview(exit, seatDir, options.attempt, homeCheckout)
          : exit.direct ? saveDirectReview(exit, seatDir) : { cause: exit.spawnError, threadId: null, proof: null };
        const ran = exit.transport === 'direct-exec' ? exit.exitCode === 0 && !exit.spawnError : Boolean(exit.terminal);
        const valid = proof !== null;
        writeOutcome({ valid, cause, threadId, nativeProof: proof ?? undefined,
          nativeVerification: valid ? 'verified' : ran ? 'refused' : 'not-run' });
        if (valid) output.log(`${label}: valid runtime=codex transport=${exit.transport} thread_id=${threadId} ${times} native-verified`);
        else output.log(`${label}: invalid: ${cause} runtime=codex transport=${exit.transport} ${times}`);
        allValid &&= light || valid;
      } else if (exit.runtime === 'antigravity') {
        const result = validateAntigravityResult({ exitCode: exit.exitCode, events: read('events.jsonl') });
        if (result.response !== '') writeFileSync(join(seatDir, 'review.md'), result.response);
        const conv = result.threadId ?? 'unavailable: the events hold no conversation_id';
        const effectiveCause = exit.spawnError ?? result.cause ?? null;
        writeOutcome({ valid: result.valid && !exit.spawnError, cause: effectiveCause, threadId: result.threadId });
        if (result.valid) {
          output.log(`${label}: valid runtime=antigravity model=${exit.model} conversation_id=${conv} ${times}`);
        } else {
          output.log(`${label}: invalid: ${effectiveCause ?? ''} runtime=antigravity conversation_id=${conv} ${times}`);
        }
        if (result.malformed > 0) output.log(`${label}: skipped ${result.malformed} malformed events lines`);
        allValid &&= light || result.valid;
      } else if (exit.runtime === 'claude') {
        const result = validateClaudeResult({ exitCode: exit.exitCode, raw: read('result.json') });
        if (result.response !== '') writeFileSync(join(seatDir, 'review.md'), result.response);
        const session = result.threadId ?? 'unavailable: the output holds no session_id';
        const effectiveCause = exit.spawnError ?? result.cause ?? null;
        writeOutcome({ valid: result.valid && !exit.spawnError, cause: effectiveCause, threadId: result.threadId });
        if (result.valid) {
          output.log(`${label}: valid runtime=claude session_id=${session} ${times}`);
        } else {
          output.log(`${label}: invalid: ${effectiveCause ?? ''} runtime=claude session_id=${session} ${times}`);
        }
        allValid &&= light || result.valid;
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
        if (valid) output.log(`${label}: relay-valid thread_id=${thread} ${times} native-verified`);
        else output.log(`${label}: invalid: ${result.cause} thread_id=${thread} ${times}`);
        if (parsed.malformed > 0) output.log(`${label}: skipped ${parsed.malformed} malformed events lines`);
        allValid &&= light || valid;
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
