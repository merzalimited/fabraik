// job-evidence.mjs — read-only inspection of a job worktree's run-log receipts and cross-review outputs,
// reporting reusable vs. owed verification checks and rendering PR Evidence and Review blocks directly
// from recorded artifacts.
//
// Exit 0: all required evidence is present and valid.
// Exit 3: valid inputs, but one or more required checks, unresolved failures, or review artifacts are owed.
// Exit 2: invalid arguments, unreadable/corrupt input, inconsistent counts, or mid-read state change.
//
// `--pre-review --evidence <file|none>` instead checks a job's declared test labels and mutation triplets
// (pass, red and restored run-log lines) against the worklog before any reviewer starts, one line per owed field.
// It also derives the convergence checks the branch's changed paths owe from the `json title="Convergence paths"`
// block in docs/TESTING-STRATEGY.md; a check whose backticked command `--pending` names is deferred, not owed.
//
// The `json title="Pull request carry"` block of the strategy on fetched main, never the branch's, names checks a
// later head may carry from an earlier reviewed head; `evaluateChecks` judges each such check by that block, every
// mode owes it on the pull request routes, and `--pending` cannot defer it.
//
// Every run but the usage errors asks the lane engine on fetched main (a Home job's, the release its Home's main locks, or
// with no lock the engine on that main) for the route of the branch, on pinned object IDs under a scrubbed Git
// environment, and prints the binding as a `Lane:` line. A `--tier` below the route's floor is refused; only route
// `inert` narrows the convergence checks, by the block of the strategy on fetched main. Known limit: this file starts
// the trusted engine and is itself unverified.
//
// A `light-code` job's `--render` and `--render-evidence` also print one `Light shadow:` line comparing the light seat
// under `<branch>-light-shadow/<attempt>/light/` with the cross-review attempt frozen on the same head. The line is
// information only: it never changes the status, the exit code or the review a job owes.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, copyFileSync, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { escapeReceiptField, worklogFileName } from '../run-log.mjs';
import { nodeRunner, parseReceiptAnyScope, singleTestRun, unreadCause } from './run-receipt.mjs';
import { longRealpath, MANIFEST_PATH, parseManifest } from './factory-sync.mjs';
import { admittedOrOrdinary, homeProjectUse, jobHome, jobWorklog, readJobPolicy } from './home-project.mjs';
import { trustedGitEnv } from './lane/command.mjs';
import {
  boundedBytes,
  decodeReviewText,
  dispositionCounts,
  parseReviewFindings,
  readFetchedSettings,
  renderReviewRecord,
} from './merge-evidence.mjs';
import { compareFindings, LIGHT_MODELS, shadowLine } from './light-shadow.mjs';
import { isNativeAgentPath, timestamp } from './review-pair-native.mjs';
import {
  directEventResult,
  isNativeThreadId,
  parseCodexRelayEvents,
  parseReviewVerdict,
  validateAntigravityResult,
  validateClaudeResult,
  validateRelay,
} from './review-result.mjs';

export const EXIT_OK = 0;
export const EXIT_INVALID = 2;
export const EXIT_OWED = 3;

export const CODEX_NATIVE_CAVEAT =
  'relay-valid is not verified: native-child verification (codex.md, "Verify the native result") ' +
  'is still the coordinator\'s step.';

export const JOB_EVIDENCE_USAGE =
  'usage: node scripts/job-evidence.mjs --pre-review --evidence <file|none> [--pending <text>] [--worklog <file>]\n' +
  '       node scripts/job-evidence.mjs [--checks-only | --render | --render-evidence] [--allow-dirty] [--tier document|code|sign-off]\n' +
  "                                     (--check '<JSON>' ... | --no-checks) [--evidence <file|none>] [--no-visual-change] [--worklog <file>]\n" +
  "                                     [--publish-receipt <line> ...] [--release-check '<JSON>']\n" +
  '                                     [--review-attempt <name> ...] [--codex-native-verified] [--extra-rounds <n>]\n' +
  '                                     [--dispositions <file> [--raised <n>]]\n' +
  '                                     [--greptile-rounds <n> --greptile-raised <n> --greptile-true <n>]\n' +
  '                                     [--format text|json]';

// The healthy drift line `fabraik check` prints; its module ships only in the distribution, so it is not imported.
const HEALTHY_DRIFT = 'drift: healthy; no action needed';
const COMMIT_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ATTEMPT_NAME_RE = /^[\w][\w.-]*$/;
const RECEIPT_LINE_START_RE = /^- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| /;
const FROZEN_PROMPT_RE = /^Review frozen base ([0-9a-f]{40}|[0-9a-f]{64}) and head ([0-9a-f]{40}|[0-9a-f]{64}) for issue #(\d+)\./m;
const FOCUSED_FOLLOW_UP_RE = /^Mode:\s*focused follow-up\b/im;

const SEAT_SPECS = Object.freeze([
  { seat: 'reviewer', dir: 'primary' },
  { seat: 'reviewer-supplemental', dir: 'supplemental' },
]);
const LIGHT_SEAT_SPECS = Object.freeze([{ seat: 'reviewer-supplemental', dir: 'light' }]);
const CLAUDE_SONNET_RE = /^claude-sonnet-[A-Za-z0-9._-]+$/;

class InputError extends Error {}

/** @typedef {NonNullable<ReturnType<typeof parseReceiptAnyScope>> & { raw: string, line: number }} ReceiptEntry */
/** @typedef {{ kind: 'rebase', from: string, to: string } |
 *   { kind: 'commit-on-top', from: string, to: string, changedPaths: string[] } |
 *   { kind: 'rebase-then-commit', from: string, to: string, via: string, changedPaths: string[] }} Carry */
/** @typedef {{ argv: string[], invalidated?: true, carry?: Carry }} Check */
/** @typedef {{ receipt: number, drift: string }} ReleaseCheck */
/** @typedef {{ argv: string[], command: string, status: 'reusable' | 'owed', reason: string, receipt: ReceiptEntry | null, carriedFrom: string | null, changedPaths: string[], failed: boolean }} CheckResult */
/** @typedef {{ from: string, to: string, changedPaths: string[], receipts: string[] }} CarriedGroup */
/** @typedef {NonNullable<ReturnType<typeof parseCodexRelayEvents>['usage']>} LauncherUsage */
/** @typedef {{ attempt?: string, transport?: 'herdr-direct' | 'direct-exec', seat: string, dir: string, runtime: 'codex' | 'claude' | 'antigravity' | 'unknown', valid: boolean, outcomeReadable: boolean, recordedFailure: boolean, verificationState: 'valid' | 'relay-valid' | 'invalid', cause: string | null, head: string | null, base: string | null, issue: number | null, threadId: string | null, verdict: { findings: Record<string, unknown>[], dismissed: Record<string, unknown>[], advisory: Record<string, unknown>[], failure_trace: string } | null, usage: LauncherUsage | null, nativeModel?: string }} SeatReport */
/** @typedef {{ attempt: string, seat: string, dir: string, cause: string }} PromptFailure */
/** @typedef {{ argv: string[], requires: { argv: string[], when?: PathMatcher }[], voidedBy: PathMatcher }} CarryPolicy */
/**
 * The input that judges a check fetched main's `Pull request carry` block names: the block's entries, the lane route,
 * the heads on which the review runner recorded a seat launch, the declaration's `focused` vectors, and Git reads.
 * @typedef {{
 *   policy: CarryPolicy[],
 *   route: string,
 *   reviewedHeads: string[],
 *   focused?: string[][],
 *   git: {
 *     base: string,
 *     isAncestor: (from: string, to: string) => boolean,
 *     changedPaths: (from: string, to: string) => string[] | null,
 *     manifestAt: (commit: string) => string | null,
 *   },
 * }} Baseline
 */

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

const shortHead = (oid) => (typeof oid === 'string' && oid.length >= 9 ? oid.slice(0, 9) : String(oid));

function formatCommand(command) {
  return command.join(' ');
}

function parseNonNegInt(raw, flag) {
  if (!/^(?:0|[1-9]\d*)$/.test(raw)) throw new InputError(`${flag} must be a non-negative integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new InputError(`${flag} is out of safe integer range`);
  return value;
}

/**
 * Parses a worklog written by `scripts/run-log.mjs`. Non-empty logs must end with a newline, and every
 * timestamped receipt line (`- YYYY-MM-DDTHH:MM:SS.sssZ | ...`) must parse cleanly as either `scope=root`
 * or `scope=unknown`; coordinator prose bullets and indented `  reasons:` lines are ignored.
 * @param {string} text
 * @returns {{ receipts: ReceiptEntry[], error: string | null }}
 */
export function parseWorklog(text) {
  if (text === '') return { receipts: [], error: null };
  if (!text.endsWith('\n')) {
    return { receipts: [], error: 'worklog is truncated (missing trailing newline)' };
  }
  /** @type {ReceiptEntry[]} */
  const receipts = [];
  const lines = text.slice(0, -1).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!RECEIPT_LINE_START_RE.test(line)) continue;
    const parsed = parseReceiptAnyScope(line);
    if (!parsed) return { receipts: [], error: `malformed receipt at line ${i + 1}` };
    receipts.push({ ...parsed, raw: line, line: i + 1 });
  }
  return { receipts, error: null };
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {value is string} */
function isCommitId(value) {
  return typeof value === 'string' && COMMIT_RE.test(value);
}

/** @param {unknown} value @returns {value is Carry} */
function isCarry(value) {
  if (!isRecord(value) || !isCommitId(value.from) || !isCommitId(value.to)) return false;
  const fields = ['kind', 'from', 'to'];
  if (value.kind === 'rebase') return Object.keys(value).every((key) => fields.includes(key));
  if (value.kind !== 'commit-on-top' && value.kind !== 'rebase-then-commit') return false;
  fields.push('changedPaths');
  if (value.kind === 'rebase-then-commit') {
    if (!isCommitId(value.via)) return false;
    fields.push('via');
  }
  const paths = value.changedPaths;
  return Object.keys(value).every((key) => fields.includes(key)) && Array.isArray(paths) &&
    paths.every((path) => typeof path === 'string' && path !== '' && !path.includes('\0') &&
      Buffer.from(path).toString('utf8') === path) && new Set(paths).size === paths.length;
}

/** @param {string[]} records @param {boolean} noChecks @returns {Check[]} */
function parseChecks(records, noChecks) {
  if ((records.length === 0) !== noChecks) {
    throw new InputError('supply one or more --check records or --no-checks');
  }
  const seen = new Set();
  return records.map((raw, index) => {
    const flag = `--check record ${index + 1}`;
    /** @type {unknown} */
    let record;
    try {
      record = JSON.parse(raw);
    } catch {
      throw new InputError(`${flag} is not valid JSON`);
    }
    if (!isRecord(record) || Object.keys(record).some((key) => !['argv', 'invalidated', 'carry'].includes(key)) ||
        !Array.isArray(record.argv) || record.argv.length === 0 || !record.argv.every((arg) => typeof arg === 'string') ||
        (Object.hasOwn(record, 'invalidated') && record.invalidated !== true) ||
        (Object.hasOwn(record, 'carry') && !isCarry(record.carry))) {
      throw new InputError(`${flag} has an invalid check or carry shape`);
    }
    const key = JSON.stringify(record.argv);
    if (seen.has(key)) throw new InputError(`${flag} duplicates an argument vector`);
    seen.add(key);
    return /** @type {Check} */ (record);
  });
}

/** @param {unknown} value @returns {value is number} */
function isLineNumber(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** @param {string | undefined} raw @returns {ReleaseCheck | null} */
function parseReleaseCheck(raw) {
  if (raw === undefined) return null;
  /** @type {unknown} */
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw new InputError('--release-check is not valid JSON');
  }
  if (!isRecord(record) || Object.keys(record).length !== 2 || !isLineNumber(record.receipt) || record.drift !== HEALTHY_DRIFT) {
    throw new InputError(`--release-check requires a positive receipt line and the drift line "${HEALTHY_DRIFT}"`);
  }
  return { receipt: record.receipt, drift: record.drift };
}

/** @param {ReceiptEntry} receipt */
function startingFingerprint(receipt) {
  if (receipt.tree === 'clean') return receipt.diff === 'none' ? 'none' : null;
  if (receipt.tree !== 'dirty' || receipt.diff === 'none') return null;
  const diff = /^(none|[0-9a-f]{16})(?:->(none|[0-9a-f]{16}))?$/.exec(receipt.diff);
  return diff && diff[1] !== diff[2] ? diff[1] : null;
}

// Only the release-update check (exit 1 or 4) can be declared accepted; any other failed command, or a check aimed at another directory, stays unresolved.
/** @param {ReceiptEntry} receipt @param {(dir: string) => boolean} isRepositoryRoot */
function isReleaseCheckReceipt(receipt, isRepositoryRoot) {
  const [node, script, check, flag, target] = receipt.command;
  const length = receipt.command.length;
  return node === 'node' && /(?:^|[\\/])scripts[\\/]fabraik\.mjs$/.test(script ?? '') && check === 'check' &&
    (length === 3 || (length === 5 && flag === '--target' && isRepositoryRoot(target))) &&
    (receipt.outcome === 'exit 1' || receipt.outcome === 'exit 4');
}

/** @param {string} root @returns {(dir: string) => boolean} */
const repositoryRootCheck = (root) => (dir) => {
  try {
    return longRealpath(resolve(root, dir)) === longRealpath(root);
  } catch {
    return false;
  }
};

const BASELINE_REFUSED = 'baseline carry refused: ';
// Only these routes require the full hosted suite before a merge, so only they may carry a check across heads.
const CARRY_ROUTES = ['code', 'light-code', 'sign-off'];

/** @param {ReceiptEntry} receipt @param {string} head @param {string[]} argv */
const ranCleanOn = (receipt, head, argv) => receipt.scope === 'root' && receipt.head === head && receipt.tree === 'clean' &&
  receipt.diff === 'none' && JSON.stringify(receipt.command) === JSON.stringify(argv);

/** The manifest's text with every entry's fingerprint removed, or null where it is absent or fails `parseManifest`. @param {string | null} text */
function manifestComposition(text) {
  if (text === null) return null;
  try {
    parseManifest(text, MANIFEST_PATH);
    const manifest = JSON.parse(text);
    return JSON.stringify({ ...manifest, entries: manifest.entries.map(({ sha256: _sha256, ...entry }) => entry) });
  } catch {
    return null;
  }
}

/**
 * Judges carrying a clean passing root receipt of a check fetched main's carry block names from the `anchor` head to
 * `head`, past the refusals `evaluateChecks` makes first: the reason it is refused, without its prefix, or the paths
 * changed since the anchor.
 * @param {{ policy: CarryPolicy, command: string, anchor: string, head: string, carry: Carry | undefined,
 *   receipts: ReceiptEntry[], baseline: Baseline }} input
 * @returns {string | { changedPaths: string[] }}
 */
function judgeBaselineCarry({ policy, command, anchor, head, carry, receipts, baseline }) {
  const { route, focused, git } = baseline;
  const at = shortHead(anchor);
  /**
   * The reason `argv` has no passing clean root receipt on `head`, or null where its latest clean one passed: a failure
   * after an earlier pass is named as a failure. @param {string[]} argv
   */
  const unpassedOnHead = (argv) => {
    const clean = receipts.filter((receipt) => ranCleanOn(receipt, head, argv));
    if (!clean.some((receipt) => receipt.outcome === 'exit 0')) return `${formatCommand(argv)} has no passing receipt on this head`;
    const latest = clean[clean.length - 1];
    return latest.outcome === 'exit 0' ? null : `${formatCommand(argv)} failed on this head (line ${latest.line})`;
  };
  if (!CARRY_ROUTES.includes(route)) return `lane route ${route} has no required full hosted suite`;
  if (carry) return `a carry record cannot carry ${command}; run it on this head`;
  const failed = receipts.find((receipt) => ranCleanOn(receipt, head, policy.argv) && receipt.outcome !== 'exit 0');
  if (failed) return `${command} failed on this head (line ${failed.line})`;
  if (!git.isAncestor(anchor, head)) return `receipt head ${at} is not an ancestor of HEAD`;
  if (!git.isAncestor(git.base, anchor)) return `receipt head ${at} predates the job's base ${shortHead(git.base)}`;
  if (!baseline.reviewedHeads.includes(anchor)) return `receipt head ${at} was never dispatched through the review runner`;
  const changed = git.changedPaths(anchor, head);
  if (changed === null) return `changed paths since ${at} are unreadable`;
  const voided = changed.find((path) => matchesPath(policy.voidedBy, path));
  if (voided !== undefined) return `${voided} (core harness, dependency or CI) changed since ${at}`;
  if (changed.includes(MANIFEST_PATH)) {
    const [before, after] = [anchor, head].map((commit) => manifestComposition(git.manifestAt(commit)));
    if (before === null) return `the manifest at ${at} is unreadable`;
    if (after === null) return `the manifest at ${shortHead(head)} is unreadable`;
    if (before !== after) return `the manifest's composition changed since ${at}`;
  }
  for (const { argv, when } of policy.requires) {
    if (when !== undefined && !changed.some((path) => matchesPath(when, path))) continue;
    const unpassed = unpassedOnHead(argv);
    if (unpassed !== null) return unpassed;
  }
  if (focused === undefined) return 'the declaration names no focused tests';
  if (focused.length === 0 && changed.some((path) => !path.endsWith('.md'))) return 'a non-Markdown change needs at least one focused test';
  for (const argv of focused) {
    const unpassed = unpassedOnHead(argv);
    if (unpassed !== null) return unpassed;
  }
  return { changedPaths: [...changed].sort() };
}

/**
 * Evaluates the repository-selected checks and summarizes other logged receipts for the current Git state.
 * @param {{
 *   receipts: ReceiptEntry[],
 *   state: { head: string, status: string, diff: string },
 *   requiredChecks: Check[],
 *   allowDirty: boolean,
 *   releaseCheck?: (ReleaseCheck & { isRepositoryRoot: (dir: string) => boolean }) | null,
 *   verifyCarry: (carry: Carry) => string | null,
 *   worklogAbsent?: boolean,
 *   baseline?: Baseline | null,
 * }} input
 * A check `baseline.policy` names is judged by `judgeBaselineCarry` wherever an exact clean-head receipt does not settle it.
 */
export function evaluateChecks({
  receipts,
  state,
  requiredChecks,
  allowDirty,
  releaseCheck = null,
  verifyCarry,
  worklogAbsent = false,
  baseline = null,
}) {
  const isClean = state.status === '';
  const checkKeys = new Set(requiredChecks.map(({ argv }) => JSON.stringify(argv)));
  const policyOf = new Map((baseline?.policy ?? []).map((entry) => [JSON.stringify(entry.argv), entry]));
  /** @type {Map<string, ReceiptEntry>} */
  const latestChecks = new Map();
  /** @type {Map<string, ReceiptEntry>} */
  const latestOther = new Map();
  for (const receipt of receipts) {
    const key = JSON.stringify(receipt.command);
    // A required check keeps its latest root receipt; a non-root receipt counts only while none ran at the root.
    if (checkKeys.has(key) && (receipt.scope === 'root' || latestChecks.get(key)?.scope !== 'root')) {
      latestChecks.set(key, receipt);
    }
    if (receipt.scope !== 'root') continue;
    const matchesCurrentState = receipt.head === state.head &&
      (isClean ? receipt.tree === 'clean' && receipt.diff === 'none' : allowDirty && receipt.tree === 'dirty' && receipt.diff === state.diff);
    if (!checkKeys.has(key) && matchesCurrentState) latestOther.set(key, receipt);
  }

  /** @type {Map<string, { changedPaths: Set<string>, receipts: string[] }>} */
  const carriedMap = new Map();
  /** @type {CheckResult[]} */
  const checks = requiredChecks.map(({ argv, invalidated, carry }) => {
    const command = formatCommand(argv);
    const latest = latestChecks.get(JSON.stringify(argv)) ?? null;
    const policy = policyOf.get(JSON.stringify(argv));
    const result = { argv, command, receipt: latest, carriedFrom: null, changedPaths: [], failed: false };
    const owed = (reason, failed = false) => ({ ...result, status: /** @type {const} */ ('owed'), reason, failed });
    const reusable = (reason) => ({ ...result, status: /** @type {const} */ ('reusable'), reason });
    /** @param {string} from @param {string[]} changedPaths @param {string} kind */
    const carried = (from, changedPaths, kind) => {
      const group = carriedMap.get(from) ?? { changedPaths: new Set(), receipts: [] };
      for (const path of changedPaths) group.changedPaths.add(path);
      group.receipts.push(command);
      carriedMap.set(from, group);
      return { ...reusable(`carried from ${shortHead(from)} (${kind})`), carriedFrom: from, changedPaths };
    };

    if (!latest) return owed(worklogAbsent ? 'no receipt (worklog absent)' : 'no receipt logged');
    if (latest.scope !== 'root') return owed(`latest receipt ran outside repository root (scope=${latest.scope})`);
    if (latest.outcome !== 'exit 0') return owed(`latest receipt failed (${latest.outcome}) on head ${shortHead(latest.head)}`, true);
    if (!isCommitId(latest.head)) return owed(`latest receipt has unusable head (${latest.head})`);
    if (latest.tree === 'unknown' || latest.diff === 'unknown') {
      return owed(`latest receipt has unreadable tree/diff state (tree=${latest.tree} diff=${latest.diff})`);
    }
    if (invalidated) return owed('latest receipt was invalidated by the repository check policy');

    if (!isClean) {
      if (!allowDirty || carry) return owed(`working tree is dirty (diff=${state.diff}); convergence checks require a clean tree`);
      if (policy) return owed(`${BASELINE_REFUSED}a dirty tree cannot settle ${command}`);
      if (latest.head !== state.head) {
        return owed(`latest receipt is for head ${shortHead(latest.head)}, not current head ${shortHead(state.head)}`);
      }
      if (latest.tree !== 'dirty' || latest.diff !== state.diff) {
        return owed(`working tree changed since receipt (receipt tree=${latest.tree} diff=${latest.diff}, current diff=${state.diff})`);
      }
      return reusable(`exact dirty-tree receipt (diff=${state.diff})`);
    }

    if (latest.tree !== 'clean' || latest.diff !== 'none') {
      return owed(`latest receipt on ${shortHead(latest.head)} ran on a dirty tree (tree=${latest.tree} diff=${latest.diff})`);
    }
    if (!carry && latest.head === state.head) return reusable(`exact clean-head receipt on ${shortHead(state.head)}`);
    if (policy && baseline) {
      const judged = judgeBaselineCarry({ policy, command, anchor: latest.head, head: state.head, carry, receipts, baseline });
      return typeof judged === 'string' ? owed(`${BASELINE_REFUSED}${judged}`) : carried(latest.head, judged.changedPaths, 'baseline');
    }
    if (!carry) {
      return owed(`new head ${shortHead(state.head)} requires rerun or carry proof (latest receipt ran on ${shortHead(latest.head)})`);
    }
    if (carry.from !== latest.head || carry.to !== state.head) {
      return owed('carry does not bind the latest receipt to the current head');
    }
    const problem = verifyCarry(carry);
    if (problem) return owed(problem);
    return carried(carry.from, carry.kind === 'rebase' ? [] : [...carry.changedPaths].sort(), carry.kind);
  });

  const other = [...latestOther.values()];
  const releaseAccepted = isClean && releaseCheck
    ? other.find((receipt) => receipt.line === releaseCheck.receipt &&
        isReleaseCheckReceipt(receipt, releaseCheck.isRepositoryRoot)) ?? null
    : null;
  /** @type {CarriedGroup[]} */
  const carried = [...carriedMap.entries()].map(([from, group]) => ({
    from,
    to: state.head,
    changedPaths: [...group.changedPaths].sort(),
    receipts: group.receipts,
  }));

  return {
    checks,
    owed: checks.filter((c) => c.status === 'owed'),
    otherPassed: other.filter((receipt) => receipt.outcome === 'exit 0'),
    otherFailed: other.filter((receipt) => receipt !== releaseAccepted && receipt.outcome !== 'exit 0'),
    releaseAccepted,
    carried,
  };
}

function isAntigravityStream(eventsText) {
  for (const line of eventsText.split('\n')) {
    if (line.trim() === '') continue;
    try {
      const event = JSON.parse(line);
      if (event?.event === 'init' || event?.event === 'result') return true;
    } catch {
      // Ignore malformed lines during runtime detection.
    }
  }
  return false;
}

function parseSeatOutcome(outcomeText, seat) {
  if (outcomeText === null) {
    return { ok: false, cause: 'missing outcome.json (observed process exit status was not recorded)' };
  }
  let parsed;
  try {
    parsed = JSON.parse(outcomeText);
  } catch {
    return { ok: false, cause: 'outcome.json is not valid JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, cause: 'outcome.json is not a JSON object' };
  }
  if (parsed.seat !== seat) {
    return { ok: false, cause: `outcome.json seat "${String(parsed.seat)}" does not match "${seat}"` };
  }
  if (!['codex', 'claude', 'antigravity'].includes(parsed.runtime)) {
    return { ok: false, cause: `outcome.json has unrecognized runtime "${String(parsed.runtime)}"` };
  }
  const exitCode = parsed.exitCode === null || typeof parsed.exitCode === 'number' ? parsed.exitCode : undefined;
  if (exitCode === undefined) {
    return { ok: false, cause: 'outcome.json lacks a numeric or null exitCode' };
  }
  if (typeof parsed.valid !== 'boolean') {
    return { ok: false, cause: 'outcome.json lacks a boolean valid field' };
  }
  const spawnError = typeof parsed.spawnError === 'string' && parsed.spawnError.trim() !== '' ? parsed.spawnError : null;
  const { nativeVerification, nativeProof, transport } = parsed;
  if (transport !== undefined && (!STANDALONE_TRANSPORTS.includes(transport) || parsed.runtime !== 'codex'
    || !['reviewer', 'reviewer-supplemental'].includes(seat) || nativeVerification === undefined)) {
    return { ok: false, cause: 'outcome.json has an invalid transport for its seat or native verification status' };
  }
  if (nativeVerification === undefined) {
    if (nativeProof !== undefined) return { ok: false, cause: 'outcome.json native proof lacks its verification status' };
  } else {
    if (parsed.runtime !== 'codex' || !['verified', 'refused', 'not-run'].includes(nativeVerification)) {
      return { ok: false, cause: 'outcome.json has an invalid native verification status for its runtime' };
    }
    const verified = nativeVerification === 'verified';
    if (verified && nativeProof === undefined) {
      return { ok: false, cause: 'outcome.json is missing the verified native Codex proof' };
    }
    if (verified && (transport !== undefined || nativeProof?.version === 2)
      && (transport === undefined || nativeProof?.version !== 2 || nativeProof.transport !== transport)) {
      return { ok: false, cause: 'outcome.json transport conflicts with its native Codex proof version' };
    }
    if (verified !== parsed.valid || (!verified && nativeProof !== undefined)
      || (nativeVerification !== 'not-run' && (exitCode !== 0 || spawnError))) {
      return { ok: false, cause: 'outcome.json native verification status conflicts with the recorded outcome' };
    }
  }
  return {
    ok: true,
    runtime: /** @type {'codex' | 'claude' | 'antigravity'} */ (parsed.runtime),
    exitCode,
    spawnError,
    recordedValid: parsed.valid,
    recordedCause: typeof parsed.cause === 'string' ? parsed.cause : null,
    threadId: typeof parsed.threadId === 'string' ? parsed.threadId : null,
    model: parsed.model,
    effort: parsed.effort,
    transport: /** @type {'herdr-direct' | 'direct-exec' | undefined} */ (transport),
    launchedAt: parsed.launchedAt,
    exitedAt: parsed.exitedAt,
    nativeProof,
    nativeVerification,
  };
}

const STANDALONE_TRANSPORTS = ['herdr-direct', 'direct-exec'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Why the named proof is not bound to this checkout, or null. A Home job's reviewer runs at its Home root
 * `expectedProcessCwd` and its proof names the reviewed `checkout`; any other runs in the checkout itself.
 */
function proofPlaceCause(proof, expectedCwd, expectedProcessCwd) {
  if (expectedProcessCwd === undefined) {
    return expectedCwd === undefined || proof.physicalCwd !== expectedCwd
      ? 'the named proof is missing its physical checkout or it differs from the current physical checkout' : null;
  }
  if (proof.physicalCwd !== expectedProcessCwd) return "the named proof did not run at its Home's root checkout";
  if (expectedCwd === undefined || proof.checkout !== expectedCwd) return 'the named proof is missing its reviewed checkout or it differs from the current physical checkout';
  return null;
}

function nativeProofCause({ proof, attempt, seat, recordedThreadId, threadIds, paths, prompt, review, events, expectedCwd, expectedProcessCwd }) {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) return 'expected a JSON object';
  if (proof.version !== 1) return 'unsupported proof version';
  if (attempt === undefined || proof.attempt !== attempt) return 'saved attempt does not match the selected attempt reservation';
  const placeCause = proofPlaceCause(proof, expectedCwd, expectedProcessCwd);
  if (placeCause) return placeCause;
  const { launcherThreadId, childThreadId, role, agentPath, model, effort, reviewSha256 } = proof;
  if (!isNativeThreadId(launcherThreadId) || launcherThreadId !== recordedThreadId ||
      threadIds.length !== 1 || launcherThreadId !== threadIds[0]) {
    return 'launcher thread ID does not match the outcome and unique relay event';
  }
  if (!isNativeThreadId(childThreadId) || childThreadId === launcherThreadId) {
    return 'expected a valid child thread ID distinct from the launcher';
  }
  if (role !== seat) return 'child role does not match the seat';
  if (!isNativeAgentPath(agentPath) ||
      paths.length !== 1 || agentPath !== paths[0]) {
    return 'logical child path does not match the unique seat completion';
  }
  if (typeof model !== 'string' || !model.trim() || typeof effort !== 'string' || !effort.trim()) {
    return 'missing effective child model or effort';
  }
  for (const [file, bytes, digest] of [
    ['review.md', review, reviewSha256],
    ['prompt.md', prompt, proof.promptSha256],
    ['events.jsonl', events, proof.eventsSha256],
  ]) {
    if (digest !== sha256(bytes)) return `SHA-256 digest does not match ${file}`;
  }
  return null;
}

const nonblank = (value) => typeof value === 'string' && value.trim() !== '';

/** Codex allocates UUIDv7 thread IDs with Unix milliseconds in the first 48 bits; null when not a standard UUIDv7. */
function uuidV7Ms(threadId) {
  if (threadId[14] !== '7' || !/^[89ab]$/.test(threadId[19])) return null;
  return Number.parseInt(threadId.slice(0, 13).replace('-', ''), 16);
}

function directExecCause(outcome, expectedCwd, expectedProcessCwd) {
  const placeCause = proofPlaceCause(outcome.nativeProof, expectedCwd, expectedProcessCwd);
  if (placeCause) return placeCause;
  const createdMs = uuidV7Ms(outcome.nativeProof.threadId);
  if (createdMs === null) return 'standalone thread ID is not a standard UUIDv7';
  const launched = timestamp(outcome.launchedAt);
  const exited = timestamp(outcome.exitedAt);
  if (!Number.isFinite(launched) || !Number.isFinite(exited)) return 'outcome.json lacks the launch interval';
  if (createdMs < launched || createdMs > exited) return 'standalone thread was created outside the launch interval';
  return null;
}

function standaloneTerminalCause(terminal, attempt, expectedCwd, threadId) {
  let witness;
  try {
    witness = JSON.parse(terminal.toString());
  } catch {
    return 'terminal.json is not valid JSON';
  }
  const { start, finish } = witness ?? {};
  if (!nonblank(start?.address) || !nonblank(start?.parent) || start.address === start.parent
    || !nonblank(start.name) || typeof start.cwd !== 'string' || !isAbsolute(start.cwd)
    || !Number.isSafeInteger(start.created_ms) || start.created_ms <= 0) {
    return 'terminal.json lacks the starting terminal generation';
  }
  if (['address', 'parent', 'name', 'cwd', 'created_ms'].some((key) => start[key] !== finish?.[key])
    || start.labels?.['fabraik.review-attempt'] !== attempt || finish?.labels?.['fabraik.review-attempt'] !== attempt) {
    return 'terminal.json terminal generation does not match the attempt reservation';
  }
  if (start.cwd !== expectedCwd) return 'terminal.json terminal checkout does not match the current physical checkout';
  if (start.state !== 'live' || start.finished_ms !== null || start.reason !== null || start.exit_code !== null || start.signal !== null
    || finish.state !== 'finished' || !Number.isFinite(finish.finished_ms) || finish.finished_ms < start.created_ms || finish.reason !== 'exited'
    || finish.exit_code !== 0 || finish.signal !== null) {
    return 'terminal.json does not show the same terminal exiting successfully';
  }
  const createdMs = uuidV7Ms(threadId);
  if (createdMs === null) return 'standalone thread ID is not a standard UUIDv7';
  if (createdMs < start.created_ms || createdMs > finish.finished_ms) {
    return 'standalone thread was created outside the terminal interval';
  }
  return null;
}

function inspectStandaloneProof({ attempt, seat, outcome, prompt, review, events, readTerminal, expectedCwd, expectedProcessCwd }) {
  const invalid = (cause) => ({ cause, usage: null, verdict: null });
  const proof = outcome.nativeProof;
  if (attempt === undefined || proof.attempt !== attempt) return invalid('saved attempt does not match the selected attempt reservation');
  if (proof.role !== seat || !isNativeThreadId(proof.threadId) || proof.threadId !== outcome.threadId) {
    return invalid('standalone thread ID or role does not match the outcome');
  }
  if (!nonblank(proof.model) || proof.model !== outcome.model || !nonblank(proof.effort) || proof.effort !== outcome.effort) {
    return invalid('standalone model or effort is missing or conflicts with the outcome');
  }
  const digests = [
    ['review.md', review, proof.reviewSha256],
    ['prompt.md', prompt, proof.promptSha256],
    ['events.jsonl', events, proof.eventsSha256],
  ];
  if (outcome.transport === 'direct-exec') {
    const directCause = directExecCause(outcome, expectedCwd, expectedProcessCwd);
    if (directCause) return invalid(directCause);
  } else {
    let terminal;
    try {
      terminal = readTerminal?.() ?? null;
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      return invalid(error.message);
    }
    if (terminal === null) return invalid('terminal.json is missing');
    const terminalCause = standaloneTerminalCause(terminal, attempt, expectedCwd, proof.threadId);
    if (terminalCause) return invalid(terminalCause);
    digests.push(['terminal.json', terminal, proof.terminalSha256]);
  }
  for (const [file, bytes, digest] of digests) {
    if (digest !== sha256(bytes)) return invalid(`SHA-256 digest does not match ${file}`);
  }

  const { verdict, proofCause: cause, usage } = directEventResult(events, review, proof.threadId);
  return { cause, verdict, usage };
}

/**
 * Validates one seat's saved review-pair artifacts (Codex, Claude, or Antigravity) purely from file contents
 * against the selected attempt and recorded `outcome.json` process exit status. Never assumes exit code 0.
 * @param {{
 *   attempt?: string,
 *   seat: string,
 *   dir: string,
 *   promptText: string | Buffer | null,
 *   reviewText: string | Buffer | null,
 *   eventsText: string | Buffer | null,
 *   resultText: string | null,
 *   outcomeText?: string | null,
 *   readTerminal?: () => Buffer | null,
 *   expectedCwd?: string, // Required for native evidence. The caller resolves the local checkout.
 *   expectedProcessCwd?: string, // A Home job's resolved Home root, where its native reviewer runs.
 * }} input
 * @returns {SeatReport}
 */
export function inspectSeatArtifacts(input) {
  const { seat, dir, promptText } = input;
  const promptMatch = promptText === null ? null : FROZEN_PROMPT_RE.exec(promptText.toString());
  const base = promptMatch?.[1] ?? null;
  const head = promptMatch?.[2] ?? null;
  const issue = promptMatch ? Number(promptMatch[3]) : null;
  const invalidReport = (runtime, cause, extra = {}) => ({
    seat, dir, runtime, valid: false, outcomeReadable: false, recordedFailure: false, verificationState: /** @type {'invalid'} */ ('invalid'),
    cause, head, base, issue, threadId: null, verdict: null, usage: null, ...extra,
  });

  if (!head || !base) {
    return invalidReport('unknown', 'prompt.md is missing or lacks the frozen base/head line');
  }
  try {
    return inspectFrozenSeatArtifacts(input, { head, base, issue }, invalidReport);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    return invalidReport('unknown', error.message);
  }
}

/** @param {Parameters<typeof inspectSeatArtifacts>[0]} input */
function inspectFrozenSeatArtifacts(input, { head, base, issue }, invalidReport) {
  const { attempt, seat, dir, promptText, outcomeText = null, readTerminal, expectedCwd, expectedProcessCwd } = input;
  const outcome = parseSeatOutcome(outcomeText, seat);
  if (!outcome.ok) {
    return invalidReport('unknown', outcome.cause, { outcomeReadable: false, recordedFailure: false });
  }
  const recordedFailure = !outcome.recordedValid && outcome.nativeVerification !== 'refused';
  if (outcome.spawnError) {
    return invalidReport(outcome.runtime, `seat failed to run: ${outcome.spawnError}`, { outcomeReadable: true, recordedFailure: true });
  }
  if (outcome.transport !== undefined && outcome.nativeVerification === 'refused') {
    const cause = outcome.recordedCause ?? 'no cause recorded';
    return invalidReport('codex', `standalone native verification refused: ${cause}`, {
      transport: outcome.transport, outcomeReadable: true, threadId: outcome.threadId,
    });
  }

  if (outcome.runtime === 'claude') {
    const { resultText } = input;
    if (resultText === null) return invalidReport('claude', 'result.json is missing for Claude seat', { outcomeReadable: true, recordedFailure });
    const validated = validateClaudeResult({ exitCode: outcome.exitCode, raw: resultText });
    if (!validated.valid) return invalidReport('claude', validated.cause, { outcomeReadable: true, recordedFailure, threadId: validated.threadId });
    if (!outcome.recordedValid) return invalidReport('claude', outcome.recordedCause ?? 'outcome.json marked pass invalid', { outcomeReadable: true, recordedFailure: true, threadId: validated.threadId });
    const parsed = parseReviewVerdict(validated.response);
    return {
      seat, dir, runtime: 'claude', valid: true, outcomeReadable: true, recordedFailure: false, verificationState: 'valid', cause: null,
      head, base, issue, threadId: validated.threadId, verdict: parsed.verdict, usage: null,
    };
  }

  const { eventsText } = input;
  if (outcome.runtime === 'antigravity') {
    if (eventsText === null) return invalidReport('antigravity', 'events.jsonl is missing for Antigravity seat', { outcomeReadable: true, recordedFailure });
    const events = eventsText.toString();
    if (!isAntigravityStream(events)) return invalidReport('antigravity', 'events.jsonl holds no Antigravity stream events', { outcomeReadable: true, recordedFailure });
    const validated = validateAntigravityResult({ exitCode: outcome.exitCode, events });
    if (!validated.valid) return invalidReport('antigravity', validated.cause, { outcomeReadable: true, recordedFailure, threadId: validated.threadId });
    if (!outcome.recordedValid) return invalidReport('antigravity', outcome.recordedCause ?? 'outcome.json marked pass invalid', { outcomeReadable: true, recordedFailure: true, threadId: validated.threadId });
    const parsed = parseReviewVerdict(validated.response);
    return {
      seat, dir, runtime: 'antigravity', valid: true, outcomeReadable: true, recordedFailure: false, verificationState: 'valid', cause: null,
      head, base, issue, threadId: validated.threadId, verdict: parsed.verdict, usage: null,
    };
  }

  if (eventsText === null) return invalidReport('codex', 'events.jsonl is missing for Codex seat', { outcomeReadable: true, recordedFailure });
  const { reviewText } = input;
  if (reviewText === null) {
    const exitedUnreviewed = outcome.transport === 'direct-exec' && !outcome.recordedValid && outcome.exitCode !== 0 && outcome.recordedCause;
    return invalidReport('codex', exitedUnreviewed || 'review.md is missing for Codex seat', { outcomeReadable: true, recordedFailure });
  }
  if (outcome.nativeVerification === 'verified' && outcome.transport !== undefined) {
    const { cause, verdict, usage } = inspectStandaloneProof({
      attempt, seat, outcome, prompt: promptText, review: reviewText, events: eventsText, readTerminal, expectedCwd, expectedProcessCwd,
    });
    const { threadId } = outcome;
    if (cause !== null) return invalidReport('codex', `invalid standalone Codex proof: ${cause}`, { outcomeReadable: true, threadId });
    return {
      seat, dir, runtime: 'codex', transport: outcome.transport, valid: true, outcomeReadable: true,
      recordedFailure: false, verificationState: 'valid', cause: null, head, base, issue, threadId, verdict, usage,
      nativeModel: outcome.nativeProof.model,
    };
  }
  const review = reviewText.toString();
  const events = eventsText.toString();
  const relay = parseCodexRelayEvents(seat, events);
  const validated = validateRelay({ seat, exitCode: outcome.exitCode, review, events }, relay);
  if (!validated.valid) return invalidReport('codex', validated.cause, { outcomeReadable: true, recordedFailure, threadId: validated.threadId });
  if (outcome.nativeVerification === 'not-run') {
    return invalidReport('codex', 'outcome.json skipped native verification despite a valid launcher relay', { outcomeReadable: true, threadId: validated.threadId });
  }
  if (outcome.nativeVerification === 'refused') {
    const cause = outcome.recordedCause ?? 'no cause recorded';
    return invalidReport('codex', `native verification refused: ${cause}`, { outcomeReadable: true, recordedFailure: true, threadId: validated.threadId });
  }
  if (!outcome.recordedValid) return invalidReport('codex', outcome.recordedCause ?? 'outcome.json marked pass invalid', { outcomeReadable: true, recordedFailure, threadId: validated.threadId });
  const { usage, threadIds, paths } = relay;
  const hasNativeProof = outcome.nativeVerification === 'verified';
  if (hasNativeProof) {
    const cause = nativeProofCause({
      proof: outcome.nativeProof, attempt, seat, recordedThreadId: outcome.threadId, threadIds, paths,
      prompt: promptText, review: reviewText, events: eventsText, expectedCwd, expectedProcessCwd,
    });
    if (cause !== null) {
      return invalidReport('codex', `invalid native Codex proof: ${cause}`, {
        outcomeReadable: true, threadId: validated.threadId,
      });
    }
  }
  const parsed = parseReviewVerdict(review);
  return {
    seat, dir, runtime: 'codex', valid: true, outcomeReadable: true, recordedFailure: false,
    verificationState: hasNativeProof ? 'valid' : 'relay-valid', cause: null,
    head, base, issue, threadId: validated.threadId, verdict: parsed.verdict, usage,
    ...(hasNativeProof && { nativeModel: outcome.nativeProof.model }),
  };
}

// The raised, fixed, dismissed and deferred totals of the findings; a given `raised` must agree with them.
function recordCounts(findings, raised) {
  const counts = dispositionCounts(findings);
  if (raised !== undefined && raised !== counts[0]) {
    throw new InputError(`raised (${raised}) must equal the ${counts[0]} finding(s) the record holds`);
  }
  return counts;
}

/**
 * Formats and validates the pull request `Review:` line without ever inventing counts or silently reducing findings.
 * @param {{
 *   tier: 'document' | 'code' | 'sign-off',
 *   rounds: number,
 *   rawFindings: number,
 *   findings?: ReturnType<typeof parseReviewFindings>,
 *   raised?: number,
 *   greptile: boolean,
 *   greptileRounds?: number,
 *   greptileRaised?: number,
 *   greptileTrue?: number,
 *   extraRounds?: number,
 * }} input
 */
export function buildReviewLine({
  tier,
  rounds,
  rawFindings,
  findings,
  raised,
  greptile,
  greptileRounds,
  greptileRaised,
  greptileTrue,
  extraRounds = 0,
}) {
  if (!['document', 'code', 'sign-off'].includes(tier)) {
    throw new InputError(`invalid tier "${tier}" (expected document, code, or sign-off)`);
  }
  if (!Number.isSafeInteger(rounds) || rounds < 1) {
    throw new InputError('review line requires at least 1 completed round');
  }

  const anyGreptile = greptileRounds !== undefined || greptileRaised !== undefined || greptileTrue !== undefined;
  if (!greptile && anyGreptile) {
    throw new InputError('greptile counts supplied, but greptile is off in .agents/factory-settings.json');
  }
  if (greptile && anyGreptile && (greptileRounds === undefined || greptileRaised === undefined || greptileTrue === undefined)) {
    throw new InputError('supply --greptile-rounds, --greptile-raised, and --greptile-true together');
  }

  const gr = greptileRounds ?? 0;
  const gn = greptileRaised ?? 0;
  const gt = greptileTrue ?? 0;
  const recordedTotal = rawFindings + gn;
  if (findings === undefined && recordedTotal > 0) {
    throw new InputError(
      `review artifacts report ${recordedTotal} finding(s); supply --dispositions <file> ` +
      '(and --raised <n> if deduplicated) — finding dispositions are never invented',
    );
  }
  const [r, f, d, def] = recordCounts(findings ?? [], raised);
  if (raised === undefined && r < recordedTotal) {
    throw new InputError(
      `the record holds ${r} finding(s), fewer than ${recordedTotal} recorded finding(s); ` +
      'pass --raised <n> explicitly to account for deduplication',
    );
  }
  if (recordedTotal > 0 && r === 0) {
    throw new InputError(`review artifacts report ${recordedTotal} finding(s), so raised cannot be 0`);
  }
  if (tier !== 'document' && extraRounds === 0 && r > recordedTotal) {
    throw new InputError(`raised (${r}) exceeds findings recorded in review artifacts (${recordedTotal})`);
  }

  const base = `Review: tier=${tier} rounds=${rounds} raised=${r} fixed=${f} dismissed=${d} deferred=${def}`;
  if (!greptile) return base;

  if (gr > rounds) throw new InputError(`greptile_rounds (${gr}) cannot exceed rounds (${rounds})`);
  if (gr === 0 && gn > 0) throw new InputError('greptile_raised must be 0 when greptile_rounds is 0');
  if (gn > r) throw new InputError(`greptile_raised (${gn}) cannot exceed raised (${r})`);
  if (gt > gn) throw new InputError(`greptile_true (${gt}) cannot exceed greptile_raised (${gn})`);
  if (gt > f + def) throw new InputError(`greptile_true (${gt}) cannot exceed fixed + deferred (${f + def})`);
  if (gn - gt > d) throw new InputError(`greptile false findings (${gn - gt}) cannot exceed dismissed (${d})`);

  return `${base} greptile_rounds=${gr} greptile_raised=${gn} greptile_true=${gt}`;
}

/** @param {ReceiptEntry[]} receipts @param {number[]} lines */
function selectPublishedReceipts(receipts, lines) {
  const selected = new Set(lines);
  const ordered = receipts.filter((receipt) => selected.has(receipt.line));
  if (ordered.length !== selected.size) throw new InputError('--publish-receipt must name a worklog receipt line');
  for (const receipt of ordered) {
    if (receipt.scope !== 'root' || !isCommitId(receipt.head) || startingFingerprint(receipt) === null) {
      throw new InputError(`cannot publish receipt at line ${receipt.line}: root scope and usable Git state required`);
    }
    // The raw label sits outside a code span and can otherwise alter the surrounding Markdown.
    // eslint-disable-next-line no-control-regex -- raw labels with control characters or line separators cannot be published.
    if (/[<>`[\]\\\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(receipt.label)) {
      throw new InputError(`cannot publish receipt at line ${receipt.line}: structural markup or control characters in label`);
    }
  }
  return ordered;
}

/** @param {string} value */
const inlineCode = (value) => `\`${escapeReceiptField(value).slice(1, -1)}\``;

/** @param {ReceiptEntry} receipt */
function summarizeReceipt(receipt) {
  const cmd = inlineCode(formatCommand(receipt.command));
  // parseReceipt validates the decoded counts before returning them.
  const tests = /** @type {{ pass: number, fail: number, skip: number } | string | null} */ (receipt.tests);
  if (tests && typeof tests === 'object') {
    return `${cmd} (${tests.pass} pass, ${tests.fail} fail, ${tests.skip} skip)`;
  }
  return cmd;
}

/**
 * Renders the pull request Evidence fragment after the selected receipts and required checks are validated.
 * @param {{
 *   head: string,
 *   checks: CheckResult[],
 *   otherPassed: ReceiptEntry[],
 *   publishedReceipts: ReceiptEntry[],
 *   carried: CarriedGroup[],
 *   noVisualChange: boolean,
 *   releaseAccepted: ReceiptEntry | null,
 *   releaseDrift: string | null,
 *   lightShadow: string | null,
 * }} input
 */
function renderEvidenceMarkdown({ head, checks, otherPassed, publishedReceipts, carried, noVisualChange, releaseAccepted, releaseDrift, lightShadow }) {
  const selected = new Set(publishedReceipts.map((receipt) => receipt.line));
  const passedParts = [];
  for (const check of checks) {
    if (!check.receipt || !selected.has(check.receipt.line)) continue;
    const detail = summarizeReceipt(check.receipt);
    passedParts.push(check.carriedFrom ? `${detail} (carried from ${shortHead(check.carriedFrom)})` : detail);
  }
  for (const receipt of otherPassed) {
    if (selected.has(receipt.line)) passedParts.push(`${inlineCode(receipt.label)}: ${summarizeReceipt(receipt)}`);
  }

  const carriedLines = carried.length === 0
    ? ['Carried from: none']
    : carried.flatMap((group) => [
      `Carried from: ${group.from} -> ${group.to}`,
      `Changed paths: ${group.changedPaths.length ? group.changedPaths.map(inlineCode).join(', ') : 'none'}`,
      `Carried receipts: ${group.receipts.map(inlineCode).join(', ')}`,
    ]);

  return [
    '## Evidence',
    '',
    ...(noVisualChange ? ['no visual change', ''] : []),
    `Reviewed commit: ${head}`,
    '',
    `Passed: ${passedParts.length ? passedParts.join('; ') : 'none'}`,
    releaseAccepted
      ? `Failed: ${inlineCode(releaseAccepted.label)}: ${summarizeReceipt(releaseAccepted)} ${releaseAccepted.outcome}, accepted by the release-update rule; drift line ${inlineCode(releaseDrift ?? '')}`
      : 'Failed: none',
    'Untested: none',
    ...(lightShadow ? ['', lightShadow] : []),
    '',
    '<details>',
    '',
    '<summary>Test receipts</summary>',
    '',
    ...(publishedReceipts.length ? publishedReceipts.map((receipt) => receipt.raw) : ['(no receipts selected for publication)']),
    '',
    ...carriedLines,
    '',
    '</details>',
  ].join('\n');
}

/**
 * Renders the pull request `## Review` section directly from validated review-pair seat reports.
 * @param {{
 *   reviewLine: string,
 *   findings: ReturnType<typeof parseReviewFindings>,
 *   seats: SeatReport[],
 *   extraRounds: number,
 * }} input
 */
function renderReviewMarkdown({ reviewLine, findings, seats, extraRounds }) {
  const details = [];
  if (seats.length === 0) {
    details.push('- Self-review (`document` tier); no cross-review seat artifacts required.');
  } else {
    for (const s of seats) {
      const count = s.verdict?.findings.length ?? 0;
      const attemptLabel = s.attempt ? `attempt ${s.attempt}, ` : '';
      let stateTag = '';
      if (s.verificationState === 'relay-valid') {
        stateTag = ', native-child verified by coordinator';
      } else if (s.runtime === 'codex' && s.verificationState === 'valid') {
        stateTag = s.transport !== undefined ? ', standalone verified by runner' : ', native-child verified by runner';
      }
      details.push(`- ${attemptLabel}\`${s.seat}\` (${s.runtime}${stateTag}, head=${shortHead(s.head)}): ${count} finding(s)`);
      if (s.runtime === 'codex' && s.usage) {
        const u = s.usage;
        details.push(
          `  Usage, ${attemptLabel}Codex ${s.seat} ${s.transport !== undefined ? 'standalone' : 'launcher'} turn: ` +
          `input_tokens=${u.input_tokens ?? 'unavailable'} cached_input_tokens=${u.cached_input_tokens ?? 'unavailable'} ` +
          `output_tokens=${u.output_tokens ?? 'unavailable'} reasoning_output_tokens=${u.reasoning_output_tokens ?? 'unavailable'}`,
        );
      }
    }
  }
  if (extraRounds > 0) {
    details.push(`- Additional recorded passes (--extra-rounds): ${extraRounds}`);
  }

  return [
    '## Review',
    '',
    reviewLine,
    '',
    '<details>',
    '',
    '<summary>Review findings</summary>',
    '',
    renderReviewRecord(findings),
    '',
    ...details,
    '',
    '</details>',
  ].join('\n');
}

function gitRun(cwd, env, args, input) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', input });
  return result.error || result.status !== 0 ? null : result.stdout;
}

// Match `run-log.mjs`'s raw-byte working-tree tree-id fingerprint with a temporary Git object directory
// so the reader writes no objects to `.git/objects`.
function workingTreeDiff(cwd, env) {
  const indexPath = gitRun(cwd, env, ['rev-parse', '--path-format=absolute', '--git-path', 'index'])?.trim();
  const objectsPath = gitRun(cwd, env, ['rev-parse', '--path-format=absolute', '--git-path', 'objects'])?.trim();
  const emptyTree = gitRun(cwd, env, ['hash-object', '-t', 'tree', '--stdin'], '')?.trim();
  if (!indexPath || !objectsPath || !emptyTree) return null;
  let scratch;
  try {
    scratch = mkdtempSync(join(tmpdir(), 'job-evidence-index-'));
    const copy = join(scratch, 'index');
    const scratchObjects = join(scratch, 'objects');
    mkdirSync(scratchObjects);
    if (existsSync(indexPath)) copyFileSync(indexPath, copy);
    const gitEnv = {
      ...env,
      GIT_INDEX_FILE: copy,
      GIT_OBJECT_DIRECTORY: scratchObjects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objectsPath,
    };
    const rawAdd = ['-c', 'core.autocrlf=false', `--attr-source=${emptyTree}`, 'add'];
    if (gitRun(cwd, gitEnv, [...rawAdd, '--renormalize', ':/']) === null) return null;
    if (gitRun(cwd, gitEnv, [...rawAdd, '-A']) === null) return null;
    const tree = gitRun(cwd, gitEnv, ['write-tree']);
    return tree ? tree.trim().slice(0, 16) : null;
  } catch {
    return null;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

function readGitSnapshot(cwd, env) {
  const root = gitRun(cwd, env, ['rev-parse', '--show-toplevel'])?.trim() ?? null;
  const head = gitRun(cwd, env, ['rev-parse', '--verify', 'HEAD'])?.trim() ?? null;
  const branch = gitRun(cwd, env, ['branch', '--show-current'])?.trim() || 'detached';
  // --no-optional-locks ensures git status never refreshes or rewrites .git/index.
  const status = gitRun(cwd, env, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal']);
  if (!root || !head || !COMMIT_RE.test(head) || status === null) {
    throw new InputError('unreadable git repository state (HEAD or status unavailable)');
  }
  const diff = status === '' ? 'none' : workingTreeDiff(cwd, env);
  if (diff === null) {
    throw new InputError('could not compute working-tree diff fingerprint');
  }
  return { root, head, branch, status, diff };
}

function isGitAncestor(cwd, env, from, to) {
  return spawnSync('git', ['merge-base', '--is-ancestor', from, to], { cwd, env }).status === 0;
}

/**
 * The NUL-terminated bytes of the paths changed between two commits, a rename listed as both its paths, or null where
 * Git cannot list them. @param {string} cwd @param {NodeJS.ProcessEnv} env @param {string} from @param {string} to
 */
function changedPathBytes(cwd, env, from, to) {
  const diff = spawnSync('git', ['diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', from, to, '--'], { cwd, env });
  return diff.error || diff.status !== 0 ? null : diff.stdout;
}

/**
 * The paths of NUL-separated Git path bytes, or null where any path is not valid UTF-8, so no replacement character
 * ever stands in for a byte a matcher would have read. @param {Buffer} bytes
 * @returns {string[] | null}
 */
export function decodeGitPaths(bytes) {
  // ignoreBOM keeps a leading U+FEFF, which is part of the path.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const paths = [];
  for (let start = 0; start < bytes.length;) {
    const nul = bytes.indexOf(0, start);
    const end = nul < 0 ? bytes.length : nul;
    try {
      paths.push(decoder.decode(bytes.subarray(start, end)));
    } catch {
      return null;
    }
    start = end + 1;
  }
  return paths;
}

/** @param {string} cwd @param {NodeJS.ProcessEnv} env @param {Carry} carry */
function verifyGitCarry(cwd, env, carry) {
  const { from, to } = carry;
  const commits = carry.kind === 'rebase-then-commit' ? [from, carry.via, to] : [from, to];
  for (const oid of commits) {
    if (gitRun(cwd, env, ['rev-parse', '--verify', '--end-of-options', `${oid}^{commit}`])?.trim() !== oid) {
      return `carry commit ${shortHead(oid)} is unavailable`;
    }
  }
  if (carry.kind === 'rebase') return null;

  const parent = carry.kind === 'rebase-then-commit' ? carry.via : from;
  if (carry.kind === 'rebase-then-commit' && (parent === from || parent === to)) {
    return 'carry needs a distinct intermediate commit';
  }
  if (!isGitAncestor(cwd, env, parent, to)) return 'could not verify carry ancestry';

  const actual = changedPathBytes(cwd, env, parent, to);
  if (actual === null) return 'could not list changed paths for carry';
  // Compare Git path bytes directly. Decoding a non-UTF-8 path would let replacement characters match.
  const expected = new Set(carry.changedPaths.map((path) => Buffer.from(path).toString('hex')));
  for (let start = 0; start < actual.length;) {
    const end = actual.indexOf(0, start);
    if (end < 0 || !expected.delete(actual.toString('hex', start, end))) {
      return 'carry changed paths do not match Git';
    }
    start = end + 1;
  }
  return expected.size === 0 ? null : 'carry changed paths do not match Git';
}

/** @param {string} seatDir @param {'prompt.md' | 'outcome.json' | 'review.md' | 'events.jsonl' | 'result.json' | 'terminal.json' | 'light.json'} name */
function readSeatArtifact(seatDir, name) {
  const file = join(seatDir, name);
  try {
    const entry = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (!entry) return null;
    // Keep artifact content inside the reserved physical directory, including when a parent is linked.
    if (!entry.isFile() || entry.nlink !== 1n || longRealpath(file) !== file) throw new Error();
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = fstatSync(fd, { bigint: true });
      if (!opened.isFile() || opened.nlink !== 1n || opened.dev !== entry.dev || opened.ino !== entry.ino) throw new Error();
      return readFileSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new InputError(`${name} could not be read as a single-link regular file in the reserved seat directory`);
  }
}

/** The cause an owed herdr-direct or direct-exec seat's outcome.json records for a launch that left no prompt.md, else null. */
function recordedOwedDirectCause(seatDir, seat) {
  try {
    const outcome = parseSeatOutcome(readSeatArtifact(seatDir, 'outcome.json')?.toString() ?? null, seat);
    return outcome.ok && outcome.transport !== undefined && STANDALONE_TRANSPORTS.includes(outcome.transport) && !outcome.recordedValid ? outcome.recordedCause : null;
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    return null;
  }
}

function readAttemptSeats(expectedCwd, expectedProcessCwd, attemptDir, attemptName, specs = SEAT_SPECS) {
  if (!existsSync(attemptDir) || !statSync(attemptDir).isDirectory()) {
    throw new InputError(`review attempt folder ${attemptDir} does not exist or is not a directory`);
  }
  /** @type {SeatReport[]} */
  const seats = [];
  /** @type {PromptFailure[]} */
  const promptFailures = [];
  /** @type {string[]} */
  const recordedCauses = [];
  let isFocusedFollowUp = false;
  for (const spec of specs) {
    const seatDir = join(attemptDir, spec.dir);
    let promptText;
    try {
      promptText = readSeatArtifact(seatDir, 'prompt.md');
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      promptFailures.push({ attempt: attemptName, ...spec, cause: error.message });
      continue;
    }
    if (promptText === null) {
      const cause = recordedOwedDirectCause(seatDir, spec.seat);
      if (cause !== null) recordedCauses.push(`${spec.seat}: ${cause}`);
      continue;
    }
    if (FOCUSED_FOLLOW_UP_RE.test(promptText.toString())) {
      isFocusedFollowUp = true;
      continue;
    }
    const report = inspectSeatArtifacts({
      attempt: attemptName,
      seat: spec.seat,
      dir: spec.dir,
      promptText,
      get reviewText() { return readSeatArtifact(seatDir, 'review.md'); },
      get eventsText() { return readSeatArtifact(seatDir, 'events.jsonl'); },
      get resultText() { return readSeatArtifact(seatDir, 'result.json')?.toString() ?? null; },
      get outcomeText() { return readSeatArtifact(seatDir, 'outcome.json')?.toString() ?? null; },
      readTerminal: () => readSeatArtifact(seatDir, 'terminal.json'),
      expectedCwd,
      expectedProcessCwd,
    });
    seats.push({ ...report, attempt: attemptName });
  }
  return { attempt: attemptName, seats, isFocusedFollowUp, promptFailures, recordedCauses };
}

function inspectReviews({ root, home, branch, head, tier, requestedAttempts, needsPair, codexNativeVerified, gitEnv }) {
  if (tier === 'document' && requestedAttempts.length === 0) {
    return { status: 'reusable', reason: 'document tier (self-review)', seats: [], attempts: [], evidencedSupplementalOutage: null };
  }
  const expectedCwd = longRealpath(root);
  const expectedProcessCwd = home === null ? undefined : longRealpath(home);
  const crossReviewRoot = join(jobWorklog({ home: jobHome(expectedCwd), worktree: expectedCwd, env: gitEnv }), `${branch}-cross-review`);

  /** @type {string[]} */
  let candidateNames = [];
  if (requestedAttempts.length > 0) {
    candidateNames = requestedAttempts;
  } else if (existsSync(crossReviewRoot)) {
    candidateNames = listAttempts(crossReviewRoot);
  }

  if (candidateNames.length === 0) {
    return {
      status: 'owed',
      reason: `no completed review-pair attempt for head ${shortHead(head)}`,
      seats: [],
      attempts: [],
      evidencedSupplementalOutage: null,
    };
  }

  /** @type {Map<string, SeatReport>} */
  const latestByDir = new Map();
  /** @type {PromptFailure[]} */
  const promptFailures = [];
  const stale = [];
  for (const name of candidateNames) {
    const attemptDir = join(crossReviewRoot, name);
    const read = readAttemptSeats(expectedCwd, expectedProcessCwd, attemptDir, name);
    if (read.seats.length === 0) {
      if (read.isFocusedFollowUp) {
        if (requestedAttempts.length > 0) {
          throw new InputError(`review attempt "${name}" is a focused follow-up and cannot count as a review round`);
        }
        continue;
      }
      if (read.promptFailures.length > 0) {
        promptFailures.push(...read.promptFailures);
        continue;
      }
      if (requestedAttempts.length > 0) {
        throw new InputError(read.recordedCauses.length > 0
          ? `review attempt "${name}" left no seat prompt; recorded failure: ${read.recordedCauses.join('; ')}`
          : `review attempt "${name}" holds no launched seat prompts (primary/prompt.md or supplemental/prompt.md)`);
      }
      continue;
    }

    const heads = new Set(read.seats.map((s) => s.head));
    if (heads.size > 1) {
      throw new InputError(`review attempt "${name}" seats disagree on reviewed head (${[...heads].join(', ')})`);
    }
    const attemptHead = read.seats[0].head;
    if (attemptHead !== head) {
      if (requestedAttempts.length > 0) {
        return {
          status: 'owed',
          reason: `review attempt "${name}" reviewed head ${shortHead(attemptHead)}, not current head ${shortHead(head)}`,
          seats: [],
          attempts: [],
          evidencedSupplementalOutage: null,
        };
      }
      stale.push({ name, head: attemptHead });
      continue;
    }

    promptFailures.push(...read.promptFailures);
    // Only replace an earlier FAILED attempt for a seat on HEAD; refuse ambiguous multiple completed verdicts
    // for the same seat on the same HEAD so an earlier verdict's findings can never be silently erased.
    for (const seat of read.seats) {
      const prev = latestByDir.get(seat.dir);
      if (prev?.valid && seat.valid) {
        throw new InputError(
          `ambiguous multiple completed attempts for ${seat.seat} on head ${shortHead(head)} (${prev.attempt}, ${seat.attempt}); ` +
          'pass --review-attempt explicitly to select one',
        );
      }
      if (!prev || !prev.valid) {
        latestByDir.set(seat.dir, seat);
      }
    }
  }

  const unsafePrompt = promptFailures.find(({ dir }) => !latestByDir.get(dir)?.valid);
  if (unsafePrompt) {
    throw new InputError(`invalid seat output on head ${shortHead(head)}: ${unsafePrompt.attempt}/${unsafePrompt.seat} (${unsafePrompt.cause})`);
  }

  if (latestByDir.size === 0) {
    const latest = stale.at(-1);
    return {
      status: 'owed',
      reason: latest?.head
        ? `latest review-pair attempt "${latest.name}" reviewed head ${shortHead(latest.head)}, not current head ${shortHead(head)}`
        : `no completed review-pair attempt for head ${shortHead(head)}`,
      seats: [],
      attempts: [],
      evidencedSupplementalOutage: null,
    };
  }

  const primary = latestByDir.get('primary') ?? null;
  const supplemental = latestByDir.get('supplemental') ?? null;
  if (primary && !primary.valid) {
    throw new InputError(`invalid seat output on head ${shortHead(head)}: ${primary.attempt}/${primary.seat} (${primary.cause})`);
  }

  // Keep the valid primary available for a retry. Invalid receipts cannot stand in for a recorded failure.
  /** @type {string | null} */
  let supplementalFailure = null;
  /** @type {SeatReport[]} */
  const selectedSeats = [];
  if (primary) selectedSeats.push(primary);
  if (supplemental) {
    if (supplemental.valid) {
      selectedSeats.push(supplemental);
    } else if (primary?.valid && supplemental.outcomeReadable && supplemental.recordedFailure) {
      supplementalFailure = `${supplemental.attempt}/${supplemental.seat}: ${supplemental.cause}`;
    } else {
      throw new InputError(`invalid seat output on head ${shortHead(head)}: ${supplemental.attempt}/${supplemental.seat} (${supplemental.cause})`);
    }
  }

  // Codex launcher and native verification failures need independent provider diagnosis.
  const evidencedSupplementalOutage = supplemental?.runtime === 'codex' ? null : supplementalFailure;
  const attemptNames = [...new Set(selectedSeats.map((s) => s.attempt))];
  if (!primary) {
    return {
      status: 'owed',
      reason: `missing required primary reviewer seat on head ${shortHead(head)} (supplemental alone cannot satisfy ${tier} tier)`,
      seats: selectedSeats,
      attempts: attemptNames,
      evidencedSupplementalOutage,
    };
  }
  if (primary.runtime === 'antigravity') {
    return {
      status: 'owed',
      reason: 'manually record the Primary review fallback: declaration with evidence of Claude Code unavailability for the Antigravity primary verdict',
      seats: selectedSeats,
      attempts: attemptNames,
      evidencedSupplementalOutage,
    };
  }
  const hasValidSupplemental = supplemental?.valid === true;
  if (needsPair && !hasValidSupplemental) {
    return {
      status: 'owed',
      reason: supplementalFailure
        ? `primary valid on ${shortHead(head)}, supplemental failed (${supplementalFailure}); retry supplemental`
          + (evidencedSupplementalOutage ? ' or settle per review-routes.md' : '')
        : `missing required reviewer-supplemental seat on head ${shortHead(head)} for authorized dual-runtime route`,
      seats: selectedSeats,
      attempts: attemptNames,
      evidencedSupplementalOutage,
    };
  }

  const hasLegacyCodex = selectedSeats.some((s) => s.verificationState === 'relay-valid');
  if (hasLegacyCodex && !codexNativeVerified) {
    return {
      status: 'owed',
      reason: `Codex seat on head ${shortHead(head)} is relay-valid only; verify native child per codex.md and pass --codex-native-verified`,
      seats: selectedSeats,
      attempts: attemptNames,
      evidencedSupplementalOutage,
    };
  }

  const codexRoutes = [...new Set(selectedSeats.filter((s) => s.runtime === 'codex').map((s) => (
    s.transport !== undefined ? 'standalone' : 'native-child'
  )))];
  const summary = `${selectedSeats.length} seat(s) across ${attemptNames.join(', ')} on ${shortHead(head)}` +
    (codexRoutes.length > 0 ? ` (Codex ${codexRoutes.join(' and ')} verification confirmed)` : '');
  return {
    status: 'reusable',
    reason: summary,
    seats: selectedSeats,
    attempts: attemptNames,
    evidencedSupplementalOutage,
  };
}

/** The attempt folders under `root`, in natural order. @param {string} root */
function listAttempts(root) {
  return readdirSync(root)
    .filter((name) => ATTEMPT_NAME_RE.test(name) && statSync(join(root, name)).isDirectory())
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * The heads on which the review runner recorded a seat launch: a seat of the job's cross-review attempts whose frozen
 * prompt names the head and whose `outcome.json` parses with a `launchedAt` time and no `spawnError`. A prompt alone, as a
 * hand-run review or an unlaunched seat leaves, and a focused follow-up name no head; an unreadable seat names none.
 * @param {string} root @param {string} branch @param {NodeJS.ProcessEnv} gitEnv
 */
function launchedReviewHeads(root, branch, gitEnv) {
  const checkout = longRealpath(root);
  const crossReviewRoot = join(jobWorklog({ home: jobHome(checkout), worktree: checkout, env: gitEnv }), `${branch}-cross-review`);
  if (!existsSync(crossReviewRoot)) return [];
  const heads = new Set();
  for (const attempt of listAttempts(crossReviewRoot)) {
    for (const { seat, dir } of SEAT_SPECS) {
      const seatDir = join(crossReviewRoot, attempt, dir);
      let prompt;
      let outcome;
      try {
        prompt = readSeatArtifact(seatDir, 'prompt.md')?.toString() ?? '';
        outcome = parseSeatOutcome(readSeatArtifact(seatDir, 'outcome.json')?.toString() ?? null, seat);
      } catch (error) {
        if (!(error instanceof InputError)) throw error;
        continue;
      }
      const head = FOCUSED_FOLLOW_UP_RE.test(prompt) ? undefined : FROZEN_PROMPT_RE.exec(prompt)?.[2];
      if (head !== undefined && outcome.ok && outcome.spawnError === null && Number.isFinite(timestamp(outcome.launchedAt))) heads.add(head);
    }
  }
  return [...heads];
}

/**
 * The concrete model a valid light seat ran, or null when it is not the pin: a Claude seat's one `claude-sonnet-*` key
 * of `result.json` `modelUsage`; a Codex seat's model where its validated native proof (`seat.nativeModel`),
 * `light.json` and the pin all name it.
 * @param {string} seatDir @param {SeatReport} seat
 */
export function lightModel(seatDir, seat) { // exported for its test, which calls it directly
  const parsed = (name) => {
    try {
      return JSON.parse(readSeatArtifact(seatDir, name)?.toString() ?? 'null');
    } catch {
      return null;
    }
  };
  if (seat.runtime === 'claude') {
    const usage = parsed('result.json')?.modelUsage;
    const sonnet = isRecord(usage) ? Object.keys(usage).filter((id) => CLAUDE_SONNET_RE.test(id)) : [];
    return sonnet.length === 1 ? sonnet[0] : null;
  }
  const light = parsed('light.json');
  return seat.runtime === 'codex' && light?.runtime === 'codex' && light.model === LIGHT_MODELS.codex && seat.nativeModel === light.model
    ? light.model
    : null;
}

/**
 * The `Light shadow:` line of a light-code job: its light seat, validated as the Full seats are and, on Codex, natively
 * verified, against the union of the Full findings in the cross-review attempts frozen on the light seat's own head,
 * measured only where valid `reviewer` and `reviewer-supplemental` seats both stand on that head.
 * @param {{ root: string, home: string | null, branch: string, gitEnv: NodeJS.ProcessEnv }} input
 */
function lightShadowLine({ root, home, branch, gitEnv }) {
  const expectedCwd = longRealpath(root);
  const expectedProcessCwd = home === null ? undefined : longRealpath(home);
  const worklog = jobWorklog({ home: jobHome(expectedCwd), worktree: expectedCwd, env: gitEnv });
  const shadowRoot = join(worklog, `${branch}-light-shadow`);
  if (!existsSync(shadowRoot)) return shadowLine({ state: 'not run' });
  const unavailable = (cause) => shadowLine({ state: 'unavailable', cause });

  let light;
  let lightDir;
  try {
    const attempts = listAttempts(shadowRoot);
    if (attempts.length !== 1) return unavailable('light seat invalid');
    const read = readAttemptSeats(expectedCwd, expectedProcessCwd, join(shadowRoot, attempts[0]), attempts[0], LIGHT_SEAT_SPECS);
    if (read.seats.length !== 1 || read.promptFailures.length > 0 || read.seats[0].verificationState !== 'valid') return unavailable('light seat invalid');
    [light] = read.seats;
    lightDir = join(shadowRoot, attempts[0], 'light');
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    return unavailable('light seat invalid');
  }
  const model = lightModel(lightDir, light);
  if (model === null) return unavailable('model not the pin');

  const crossReviewRoot = join(worklog, `${branch}-cross-review`);
  const fullSeats = (existsSync(crossReviewRoot) ? listAttempts(crossReviewRoot) : [])
    .flatMap((name) => readAttemptSeats(expectedCwd, expectedProcessCwd, join(crossReviewRoot, name), name).seats)
    .filter((seat) => seat.valid && seat.head === light.head);
  const fullRoles = new Set(fullSeats.map(({ seat }) => seat));
  if (!SEAT_SPECS.every(({ seat }) => fullRoles.has(seat))) return unavailable('no Full attempt on the light head');
  const findings = (seats) => seats.flatMap((seat) => seat.verdict?.findings ?? []);
  return shadowLine({ head: light.head, runtime: light.runtime, model, ...compareFindings(findings(fullSeats), findings([light])) });
}

/**
 * Reads and parses the job's worklog; a missing default worklog is `worklogAbsent`, a missing named one is invalid input.
 * @param {string} root @param {string} branch @param {string | null} named @param {string} cwd @param {NodeJS.ProcessEnv} gitEnv
 */
function loadWorklog(root, branch, named, cwd, gitEnv) {
  const worklogPath = named ? resolve(cwd, named) : join(jobWorklog({ home: jobHome(root), worktree: root, env: gitEnv }), worklogFileName(branch));
  let worklogText = '';
  let worklogAbsent = false;
  try {
    let worklogStat;
    try {
      worklogStat = statSync(worklogPath);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error;
      worklogAbsent = true;
    }
    if (worklogStat) {
      if (!worklogStat.isFile()) throw new Error('not a regular file');
      worklogText = readFileSync(worklogPath, 'utf8');
    }
  } catch (error) {
    throw new InputError(`worklog ${worklogPath} is unreadable (${messageOf(error)})`);
  }
  if (worklogAbsent && named) throw new InputError(`worklog file ${named} does not exist`);

  const parsedLog = parseWorklog(worklogText);
  if (parsedLog.error) {
    throw new InputError(`invalid worklog ${relative(root, worklogPath) || worklogPath}: ${parsedLog.error}`);
  }
  return { worklogPath, worklogAbsent, parsedLog };
}

const TEST_LABELS = ['new behaviour', 'existing behaviour'];
const MUTATION_RECEIPTS = /** @type {const} */ (['pass', 'red', 'restored']);

/**
 * Reads an evidence declaration: its shape only, so every refusal here is invalid input. Its optional `focused` key lists
 * the focused tests a baseline carry needs, each the argument vector its run-log receipt records.
 * @param {string} evidence a file path, or `none` for a job that declares neither tests nor mutations
 * @param {string} cwd
 * @returns {{ tests: { title: string, label: string | undefined }[], mutations: { test: string, pass: number, red: number, restored: number }[], focused?: string[][] }}
 */
function readDeclaration(evidence, cwd) {
  if (evidence === 'none') return { tests: [], mutations: [] };
  const path = resolve(cwd, evidence);
  /** @type {unknown} */
  let declaration;
  try {
    declaration = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(error instanceof SyntaxError
      ? `evidence file ${path} is not valid JSON (${error.message})`
      : `evidence file ${path} is unreadable (${messageOf(error)})`);
  }
  if (!isRecord(declaration)) throw new InputError('evidence declaration must be an object');
  for (const key of Object.keys(declaration)) {
    if (key !== 'tests' && key !== 'mutations' && key !== 'focused') throw new InputError(`evidence declaration has unknown key "${key}"`);
  }
  const { tests, mutations, focused } = declaration;
  if (!Array.isArray(tests)) throw new InputError('evidence declaration "tests" must be an array');
  if (!Array.isArray(mutations)) throw new InputError('evidence declaration "mutations" must be an array');
  if (focused !== undefined && !Array.isArray(focused)) throw new InputError('evidence declaration "focused" must be an array');
  // The shape a --check record's argv takes.
  const focusedIndex = focused?.findIndex((argv) => !Array.isArray(argv) || argv.length === 0 || !argv.every((arg) => typeof arg === 'string')) ?? -1;
  if (focusedIndex !== -1) throw new InputError(`focused[${focusedIndex}] must be a non-empty array of strings`);
  const titles = new Set();
  const declaredTests = tests.map((entry, index) => {
    const field = `tests[${index}]`;
    if (!isRecord(entry) || Object.keys(entry).some((key) => key !== 'title' && key !== 'label')) {
      throw new InputError(`${field} must be an object with only title and label`);
    }
    if (typeof entry.title !== 'string' || entry.title.trim() === '') throw new InputError(`${field}.title must be a non-blank string`);
    if (entry.label !== undefined && typeof entry.label !== 'string') throw new InputError(`${field}.label must be a string`);
    if (titles.has(entry.title)) throw new InputError(`${field}.title is a duplicate of an earlier test title`);
    titles.add(entry.title);
    return { title: entry.title, label: entry.label };
  });
  const declaredMutations = mutations.map((entry, index) => {
    const field = `mutations[${index}]`;
    if (!isRecord(entry) || Object.keys(entry).some((key) => key !== 'test' && !MUTATION_RECEIPTS.some((name) => name === key))) {
      throw new InputError(`${field} must be an object with only test, pass, red and restored`);
    }
    const { test, pass, red, restored } = entry;
    if (typeof test !== 'string' || test.trim() === '') throw new InputError(`${field}.test must be a non-blank string`);
    if (!isLineNumber(pass)) throw new InputError(`${field}.pass must be a positive integer worklog line number`);
    if (!isLineNumber(red)) throw new InputError(`${field}.red must be a positive integer worklog line number`);
    if (!isLineNumber(restored)) throw new InputError(`${field}.restored must be a positive integer worklog line number`);
    return { test, pass, red, restored };
  });
  return { tests: declaredTests, mutations: declaredMutations, ...(focused === undefined ? {} : { focused }) };
}

/**
 * The owed fields of one mutation triplet, as [field, reason] pairs, and whether its test selection went unchecked.
 * An out-of-order triplet reports only its order, since the other fields compare the wrong receipts.
 * @param {string} test @param {ReceiptEntry} pass @param {ReceiptEntry} red @param {ReceiptEntry} restored
 * `redUnchecked` is set when the red run recorded only a nested failure sharing the declared test's leaf name. A Vitest,
 * Playwright, pgTAP or cargo test triplet is checked by the `exact` selection run-log recorded instead: each receipt must carry one, red
 * and restored the pass run's whole tuple, naming the declared test, so neither flag is set for it.
 * @returns {{ problems: [string, string][], unchecked: boolean, redUnchecked: boolean }}
 */
function mutationProblems(test, pass, red, restored) {
  if (!(pass.line < red.line && red.line < restored.line)) {
    return { problems: [['order', `the receipts are lines ${pass.line}, ${red.line} and ${restored.line}, not pass then red then restored`]], unchecked: false, redUnchecked: false };
  }
  /** @type {[string, string][]} */
  const problems = [];
  for (const [name, receipt] of /** @type {const} */ ([['pass', pass], ['red', red], ['restored', restored]])) {
    if (receipt.scope !== 'root') problems.push([`${name}.scope`, `the receipt ran outside the repository root (scope=${receipt.scope})`]);
  }
  const passCommand = JSON.stringify(pass.command);
  for (const [name, receipt] of /** @type {const} */ ([['red', red], ['restored', restored]])) {
    if (JSON.stringify(receipt.command) !== passCommand) problems.push([`${name}.command`, `the command is not the pass run's (${formatCommand(receipt.command)})`]);
  }
  const patterns = pass.command.filter((arg) => arg.startsWith('--test-name-pattern=')).map((arg) => arg.slice('--test-name-pattern='.length));
  const selected = patterns.some((pattern) => {
    try {
      return new RegExp(pattern).test(test);
    } catch {
      return false;
    }
  });
  if (patterns.length > 0 && !selected) problems.push(['selection', `no --test-name-pattern in the pass run's command matches the test "${test}"`]);
  const runner = singleTestRun(pass.command)?.runner;
  const single = runner !== undefined;
  if (single) {
    const exactOf = (receipt) => (isRecord(receipt.tests) && Array.isArray(receipt.tests.exact) ? receipt.tests.exact : null);
    // The file of an `exact` selection, with its assertion number and plan for pgTAP, whose `exact` alone has six
    // fields, or its project id when Playwright recorded one.
    const fileOf = (exact) => {
      if (exact.length === 6) return `${exact[0]} (assertion ${exact[4]} of ${exact[5]})`;
      return exact[4] === undefined ? exact[0] : `${exact[0]} (project ${exact[4]})`;
    };
    const passExact = exactOf(pass);
    for (const [name, receipt] of /** @type {const} */ ([['pass', pass], ['red', red], ['restored', restored]])) {
      const exact = exactOf(receipt);
      if (!exact) problems.push([`${name}.tests`, `the ${runner} run did not record a checked exact selection (unread)`]);
      else if (passExact && JSON.stringify(exact) !== JSON.stringify(passExact)) problems.push([`${name}.tests`, `the ${runner} run selected "${exact[2]}" in ${fileOf(exact)}, not the pass run's`]);
    }
    if (passExact && passExact[1] !== test && passExact[2] !== test) problems.push(['selection', `the ${runner} runs selected "${passExact[2]}" in ${fileOf(passExact)}, not the declared test "${test}"`]);
  }
  /** @type {unknown} */
  const redTests = red.tests;
  let redUnchecked = false;
  if (redTests === 'unread') {
    if (!single) problems.push(['red.tests', `the red run did not record its test outcomes (unread)${nodeRunner(red.command) ? '' : `: ${unreadCause(red.command)}`}`]);
  } else if (isRecord(redTests) && redTests.fail === 0) problems.push(['red.tests', 'the red run recorded no failing test']);
  else if (!single && isRecord(redTests) && Array.isArray(redTests.notPassed)) {
    const rows = redTests.notPassed.filter(Array.isArray);
    const own = rows.filter((row) => row[1] === test);
    if (own.some((row) => row[3] === 'fail')) {
      // The red run caught the declared test.
    } else if (own.length > 0) {
      problems.push(['red.tests', `the red run recorded the declared test "${test}" as ${own[0][3]}, not failed`]);
    } else if (rows.some((row) => row[2] > 0 && row[3] === 'fail' && test.endsWith(` ${row[1]}`))) {
      redUnchecked = true;
    } else {
      problems.push(['red.tests', `the red run's recorded failures do not include the declared test "${test}"`]);
    }
  }
  if (![pass, red, restored].every(({ head }) => isCommitId(head) && head === pass.head)) {
    problems.push(['head', `the receipts ran on ${[pass, red, restored].map(({ head }) => shortHead(head)).join(', ')}, not on one commit`]);
  }
  for (const [name, receipt] of /** @type {const} */ ([['pass', pass], ['restored', restored]])) {
    if (receipt.outcome !== 'exit 0') problems.push([`${name}.outcome`, `expected exit 0, got ${receipt.outcome}`]);
  }
  if (!/^exit -?\d+$/.test(red.outcome) || red.outcome === 'exit 0') problems.push(['red.outcome', `expected a non-zero exit, got ${red.outcome}`]);
  const passStart = startingFingerprint(pass);
  const redStart = startingFingerprint(red);
  if (passStart === null) problems.push(['pass.diff', `the pass run did not start from a recorded tree fingerprint (tree=${pass.tree} diff=${pass.diff})`]);
  if (redStart === null || !/^[0-9a-f]{16}$/.test(redStart)) {
    problems.push(['red.diff', `the red run did not start from a 16-hex dirty-tree fingerprint (tree=${red.tree} diff=${red.diff})`]);
  } else if (redStart === passStart) {
    problems.push(['red.diff', "the red run started from the pass run's tree, so the mutation changed nothing"]);
  }
  const restoredStart = startingFingerprint(restored);
  if (restoredStart === null || restoredStart !== passStart) {
    problems.push(['restored.diff', `the restored run did not start from the pass run's tree (diff=${restored.diff})`]);
  }
  return { problems, unchecked: !single && patterns.length === 0, redUnchecked };
}

/** @typedef {'document' | 'code' | 'sign-off'} Tier */
/** @type {Tier[]} */
const TIERS = ['document', 'code', 'sign-off'];
// The lowest review tier each route the engine returns allows; an unavailable lane allows `code`.
/** @type {Record<string, Tier>} */
const ROUTE_FLOOR = { inert: 'document', 'seat-only': 'document', 'release-notes': 'code', code: 'code', 'light-code': 'code', 'no-op': 'code', 'sign-off': 'sign-off' };
const VERDICT_KEYS = ['binding', 'direct', 'kinds', 'lane', 'reasons', 'route'];
const LANE_ENGINE = join('scripts', 'lane.mjs');
const STRATEGY_PATH = 'docs/TESTING-STRATEGY.md';
const LOCK_PATH = '.agents/fabraik-lock.json';
const LOCK_LIMIT = 4096;
const LOCK_DIGEST = /^sha256:[0-9a-f]{64}$/;

/** @typedef {{ route: string, floor: Tier, summary: string, productMain: string | null, head: string, home: string | null }} Lane */

/** @param {string} cause @param {{ productMain: string | null, head: string, home: string | null }} pins @returns {Lane} */
const unavailableLane = (cause, pins) => ({ route: 'unavailable', floor: 'code', summary: `Lane: unavailable (${cause})`, ...pins });

/**
 * The release cache folder of a Home's lock digest: the platform rule of `cacheRoot` in home-release.mjs, which a shared
 * file cannot import because adopters do not receive it.
 * @param {NodeJS.ProcessEnv} env @param {string} digest
 */
function releaseFolder(env, digest) {
  let base;
  if (process.platform === 'win32') {
    if (!env.LOCALAPPDATA) throw new InputError('LOCALAPPDATA is not set, so the release cache has no home');
    base = env.LOCALAPPDATA;
  } else {
    base = process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches') : env.XDG_CACHE_HOME || join(homedir(), '.cache');
  }
  if (!isAbsolute(base)) throw new InputError(`the release cache base ${base} is not an absolute path`);
  return join(base, 'fabraik', 'releases', digest.replace(':', '-'));
}

/** The digest of the lock at `spec`: init and check validate the rest of it. @param {Buffer} raw @param {string} spec */
function lockDigest(raw, spec) {
  const fail = (cause) => new InputError(`${spec}: ${cause}`);
  if (raw.length > LOCK_LIMIT) throw fail(`the lock is larger than ${LOCK_LIMIT} bytes`);
  /** @type {unknown} */
  let record;
  try {
    record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw fail('the lock is not UTF-8 JSON');
  }
  if (!isRecord(record)) throw fail('the lock must hold one JSON object');
  if (typeof record.digest !== 'string' || !LOCK_DIGEST.test(record.digest)) throw fail('the lock digest must be sha256: and 64 lowercase hex digits');
  return record.digest;
}

/** The engine on `main`, the fetched main of the repository at `root`, unpacked into a new folder of `scratch`, or null
 * where that commit holds none. */
function unpackEngine(root, env, main, scratch) {
  if (gitRun(root, env, ['cat-file', '-e', `${main}:scripts/lane.mjs`]) === null) return null;
  const archive = join(scratch, 'engine.tar');
  const folder = join(scratch, 'engine');
  mkdirSync(folder);
  if (gitRun(root, env, ['archive', '--format=tar', '-o', archive, main, 'scripts/lane.mjs', 'scripts/lib']) === null ||
      spawnSync('tar', ['-xf', archive, '-C', folder]).status !== 0) {
    throw new InputError(`cannot unpack the lane engine from fetched main ${shortHead(main)} of ${root}`);
  }
  return folder;
}

/**
 * The lane route of the job at `root`, as the engine on fetched main judges it: a Home job's engine is the release cache
 * its Home's locked main names, or with no lock the one on its Home's main, never the product's or
 * `FABRAIK_WORKFLOW_ROOT`. Every Git call runs under the scrubbed `env`, and the engine
 * gets full object IDs, pinned once; a verdict bound to other IDs is refused. No engine is the `unavailable` route. A
 * checkout at a Home project's position that the Home refuses throws before any engine is chosen.
 * @param {string} root @param {NodeJS.ProcessEnv} env the environment `trustedGitEnv` returned
 * @returns {Lane}
 */
function laneOf(root, env) {
  const pin = (cwd, ref) => gitRun(cwd, env, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])?.trim() ?? null;
  const productMain = pin(root, 'origin/main');
  const head = pin(root, 'HEAD');
  if (!isCommitId(head)) throw new InputError('unreadable git repository state (HEAD)');
  let job;
  try {
    job = admittedOrOrdinary(homeProjectUse({ home: jobHome(root), find: { job: root, env } }))?.job ?? null;
  } catch (error) {
    throw new InputError(messageOf(error));
  }
  const pins = { productMain: isCommitId(productMain) ? productMain : null, head, home: job?.home ?? null };
  if (!isCommitId(productMain)) return unavailableLane('origin/main is not fetched', pins);
  const homeMain = job === null ? null : pin(job.home, 'origin/main');
  if (job !== null && !isCommitId(homeMain)) return unavailableLane("the Home's origin/main is not fetched", pins);

  const scratch = mkdtempSync(join(tmpdir(), 'job-evidence-lane-'));
  try {
    let folder;
    /** @type {string | null} */
    let release = null;
    if (job === null) {
      folder = unpackEngine(root, env, productMain, scratch);
      if (folder === null) return unavailableLane('fetched main holds no scripts/lane.mjs', pins);
    } else {
      const spec = `${homeMain}:${LOCK_PATH}`;
      const listed = gitRun(job.home, env, ['ls-tree', '--full-tree', '--name-only', homeMain, '--', LOCK_PATH]);
      if (listed === null) throw new InputError("the Home's main tree is unreadable");
      if (listed.trim() === '') {
        folder = unpackEngine(job.home, env, homeMain, scratch);
        if (folder === null) return unavailableLane(`the Home's main holds neither ${LOCK_PATH} nor scripts/lane.mjs`, pins);
      } else {
        // Read as bytes, so the lock's strict UTF-8 check sees what the Home holds.
        const shown = spawnSync('git', ['show', spec], { cwd: job.home, env });
        if (shown.error || shown.status !== 0) throw new InputError(`${spec} is unreadable`);
        release = lockDigest(shown.stdout, spec);
        folder = releaseFolder(env, release);
        if (!existsSync(join(folder, LANE_ENGINE))) return unavailableLane(`the release cache ${folder} holds no scripts/lane.mjs`, pins);
      }
    }

    const pinned = { main: productMain, head, ...(job === null ? {} : { policyMain: homeMain }) };
    const run = spawnSync(process.execPath, [
      join(folder, LANE_ENGINE), 'verdict', '--json', '--repo', root, '--main', productMain, '--head', head,
      ...(job === null ? [] : ['--policy-repo', job.home, '--policy-main', /** @type {string} */ (homeMain), '--product', job.entry.name]),
    ], { cwd: root, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (run.error || run.status !== 0) {
      throw new InputError(`the lane engine failed (${run.error?.message ?? `exit ${run.status ?? run.signal}`}): ${run.stderr.trim()}`);
    }
    /** @type {unknown} */
    let verdict;
    try {
      verdict = JSON.parse(run.stdout);
    } catch {
      throw new InputError('the lane engine printed no JSON verdict');
    }
    const binding = isRecord(verdict) ? verdict.binding : null;
    if (!isRecord(verdict) || Object.keys(verdict).sort().join() !== VERDICT_KEYS.join() || !isRecord(binding) ||
        Object.keys(binding).sort().join() !== [...Object.keys(pinned), 'policy'].sort().join() ||
        typeof verdict.lane !== 'string' || !TIERS.includes(/** @type {Tier} */ (verdict.lane)) ||
        typeof verdict.route !== 'string' || !Object.hasOwn(ROUTE_FLOOR, verdict.route) || typeof binding.policy !== 'string') {
      throw new InputError('the lane engine printed a verdict of the wrong shape');
    }
    for (const [field, id] of Object.entries(pinned)) {
      if (binding[field] !== id) throw new InputError(`the lane engine judged ${field} ${binding[field]}, not ${id}`);
    }
    const { route } = verdict;
    return {
      route,
      floor: ROUTE_FLOOR[route],
      ...pins,
      summary: `Lane: ${verdict.lane} route=${route} main=${productMain} head=${head} policy=${binding.policy}` +
        (job === null ? '' : ` homeMain=${homeMain}`) + (release === null ? '' : ` release=${release}`),
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const CONVERGENCE_FENCE = '```json title="Convergence paths"';
const MATCHER_KEYS = ['prefixes', 'suffixes', 'paths'];

/** @typedef {{ prefixes?: string[], suffixes?: string[], paths?: string[] }} PathMatcher */

/**
 * @param {unknown} value @param {string} field
 * @param {'convergence block' | 'carry block'} [block] the block named in a refusal; only a convergence matcher may be "always"
 * @returns {PathMatcher}
 */
function readMatcher(value, field, block = 'convergence block') {
  if (!isRecord(value)) throw new Error(`${block}: ${field} must be ${block === 'convergence block' ? '"always" or ' : ''}an object of path lists`);
  for (const [key, list] of Object.entries(value)) {
    if (!MATCHER_KEYS.includes(key)) throw new Error(`${block}: ${field} has unknown key "${key}"`);
    if (!Array.isArray(list) || !list.every((item) => typeof item === 'string' && item !== '')) {
      throw new Error(`${block}: ${field}.${key} must be an array of non-empty strings`);
    }
  }
  return value;
}

/** @param {unknown} value @returns {value is string[]} */
const isArgv = (value) => Array.isArray(value) && value.length > 0 && value.every((arg) => typeof arg === 'string' && arg !== '');

const CARRY_FENCE = '```json title="Pull request carry"';

/**
 * The entries of the testing strategy's `json title="Pull request carry"` block, a JSON array of
 * `{ argv, requires: [{ argv, when? }], voidedBy }`, or none where the strategy holds no such block.
 * @param {string} strategyText
 * @returns {CarryPolicy[]}
 * @throws {Error} `carry block: <problem>` for a malformed block or more than one block
 */
function parseCarryPolicy(strategyText) {
  const lines = strategyText.split(/\r?\n/);
  const starts = lines.flatMap((line, index) => (line === CARRY_FENCE ? [index] : []));
  if (starts.length === 0) return [];
  if (starts.length > 1) throw new Error(`carry block: the testing strategy holds ${starts.length} blocks, not one`);
  const end = lines.indexOf('```', starts[0] + 1);
  if (end === -1) throw new Error('carry block: the block has no closing fence');
  /** @type {unknown} */
  let entries;
  try {
    entries = JSON.parse(lines.slice(starts[0] + 1, end).join('\n'));
  } catch (error) {
    throw new Error(`carry block: invalid JSON (${messageOf(error)})`);
  }
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('carry block: the block must be a non-empty JSON array of entries');
  const seen = new Set();
  return entries.map((entry, index) => {
    const field = `entry ${index + 1}`;
    if (!isRecord(entry)) throw new Error(`carry block: ${field} must be an object`);
    for (const key of Object.keys(entry)) {
      if (!['argv', 'requires', 'voidedBy'].includes(key)) throw new Error(`carry block: ${field} has unknown key "${key}"`);
    }
    const { argv, requires, voidedBy } = entry;
    if (!isArgv(argv)) throw new Error(`carry block: ${field}.argv must be a non-empty array of non-empty strings`);
    const key = JSON.stringify(argv);
    if (seen.has(key)) throw new Error(`carry block: ${field}.argv duplicates an earlier entry's (${formatCommand(argv)})`);
    seen.add(key);
    if (!Array.isArray(requires)) throw new Error(`carry block: ${field}.requires must be an array`);
    return {
      argv,
      requires: requires.map((item, at) => {
        const itemField = `${field}.requires[${at}]`;
        if (!isRecord(item)) throw new Error(`carry block: ${itemField} must be an object`);
        for (const itemKey of Object.keys(item)) {
          if (itemKey !== 'argv' && itemKey !== 'when') throw new Error(`carry block: ${itemField} has unknown key "${itemKey}"`);
        }
        if (!isArgv(item.argv)) throw new Error(`carry block: ${itemField}.argv must be a non-empty array of non-empty strings`);
        return item.when === undefined ? { argv: item.argv } : { argv: item.argv, when: readMatcher(item.when, `${itemField}.when`, 'carry block') };
      }),
      voidedBy: readMatcher(voidedBy, `${field}.voidedBy`, 'carry block'),
    };
  });
}

/**
 * The carry policy of the testing strategy on fetched main, never the branch's; none where main is not fetched or holds
 * no strategy. @param {string} root @param {NodeJS.ProcessEnv} gitEnv @param {string | null} productMain
 */
function readCarryPolicy(root, gitEnv, productMain) {
  if (productMain === null) return [];
  const spec = `${productMain}:${STRATEGY_PATH}`;
  const listing = gitRun(root, gitEnv, ['ls-tree', productMain, '--', STRATEGY_PATH]);
  if (listing === null) throw new InputError(`testing strategy ${spec} is unreadable`);
  if (listing.trim() === '') return [];
  if (!['100644', '100755'].includes(listing.split(/\s+/)[0])) throw new InputError(`testing strategy ${spec} is not a file`);
  const strategy = gitRun(root, gitEnv, ['show', spec]);
  if (strategy === null) throw new InputError(`testing strategy ${spec} is unreadable`);
  return parseCarryPolicy(strategy);
}

/** The merge base of the lane's pinned head with fetched main. @param {string} cwd @param {NodeJS.ProcessEnv} gitEnv @param {Lane} lane */
function laneBase(cwd, gitEnv, lane) {
  const base = lane.productMain === null ? '' : gitRun(cwd, gitEnv, ['merge-base', lane.productMain, lane.head])?.trim() ?? '';
  if (!COMMIT_RE.test(base)) throw new InputError('unreadable git repository state (no merge base with origin/main)');
  return base;
}

/**
 * The `baseline` input of `evaluateChecks`, reading Git at `root` under the scrubbed `gitEnv`.
 * @param {{ root: string, branch: string, gitEnv: NodeJS.ProcessEnv, route: string, base: string, policy: CarryPolicy[], focused: string[][] | undefined }} input
 * @returns {Baseline}
 */
function baselineOf({ root, branch, gitEnv, route, base, policy, focused }) {
  /** @type {string[] | undefined} */
  let reviewedHeads;
  return {
    policy,
    route,
    // Read on first use: an exact clean-head pass or an earlier refusal settles the check without the attempt folders.
    get reviewedHeads() {
      reviewedHeads ??= launchedReviewHeads(root, branch, gitEnv);
      return reviewedHeads;
    },
    ...(focused === undefined ? {} : { focused }),
    git: {
      base,
      isAncestor: (from, to) => isGitAncestor(root, gitEnv, from, to),
      changedPaths: (from, to) => {
        const bytes = changedPathBytes(root, gitEnv, from, to);
        return bytes === null ? null : decodeGitPaths(bytes);
      },
      manifestAt: (commit) => gitRun(root, gitEnv, ['show', `${commit}:${MANIFEST_PATH}`]),
    },
  };
}

/** @param {PathMatcher} matcher @param {string} path */
const matchesPath = ({ prefixes = [], suffixes = [], paths = [] }, path) =>
  prefixes.some((prefix) => path.startsWith(prefix)) || suffixes.some((suffix) => path.endsWith(suffix)) || paths.includes(path);

/**
 * The convergence checks a change owes, from the testing strategy's `json title="Convergence paths"` block: a JSON
 * array of `{ argv, owedWhen, notOwedWhen? }` entries. A path matching `owedWhen` owes the check; otherwise one matching
 * `notOwedWhen` does not; otherwise, where `notOwedWhen` exists, it is `uncovered` and owes the check until investigated.
 * `owedWhen: "always"` owes the check on every head. Checks keep block order and paths keep input order.
 * Under route `inert` only an entry with an `inert` key owes its check: `true` for any change, a matcher for the paths it matches.
 * Under route `release-notes` an entry whose `releaseNotesExempt` matcher matches every changed path is not owed; any other entry follows `owedWhen`.
 * @param {string} strategyText @param {string[]} changedPaths @param {string} [route] the lane route
 * @returns {{ unavailable: string } | { checks: { argv: string[], owed: boolean, owedBy: string[], uncovered: string[] }[] }}
 * @throws {Error} `convergence block: <problem>` for a malformed block or more than one block
 */
export function owedConvergenceChecks(strategyText, changedPaths, route = '') {
  const lines = strategyText.split(/\r?\n/);
  const starts = lines.flatMap((line, index) => (line === CONVERGENCE_FENCE ? [index] : []));
  if (starts.length === 0) return { unavailable: `the testing strategy has no ${CONVERGENCE_FENCE.slice(3)} block` };
  if (starts.length > 1) throw new Error(`convergence block: the testing strategy holds ${starts.length} blocks, not one`);
  const end = lines.indexOf('```', starts[0] + 1);
  if (end === -1) throw new Error('convergence block: the block has no closing fence');
  /** @type {unknown} */
  let entries;
  try {
    entries = JSON.parse(lines.slice(starts[0] + 1, end).join('\n'));
  } catch (error) {
    throw new Error(`convergence block: invalid JSON (${messageOf(error)})`);
  }
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('convergence block: the block must be a non-empty JSON array of entries');
  const seen = new Set();
  return {
    checks: entries.map((entry, index) => {
      const field = `entry ${index + 1}`;
      if (!isRecord(entry)) throw new Error(`convergence block: ${field} must be an object`);
      for (const key of Object.keys(entry)) {
        if (!['argv', 'owedWhen', 'notOwedWhen', 'inert', 'releaseNotesExempt'].includes(key)) throw new Error(`convergence block: ${field} has unknown key "${key}"`);
      }
      const { argv, owedWhen, notOwedWhen, inert, releaseNotesExempt } = entry;
      if (!isArgv(argv)) throw new Error(`convergence block: ${field}.argv must be a non-empty array of non-empty strings`);
      const key = JSON.stringify(argv);
      if (seen.has(key)) throw new Error(`convergence block: ${field}.argv duplicates an earlier entry's (${formatCommand(argv)})`);
      seen.add(key);
      if (owedWhen === 'always' && notOwedWhen !== undefined) {
        throw new Error(`convergence block: ${field}.notOwedWhen cannot sit beside owedWhen "always"`);
      }
      const owes = owedWhen === 'always' ? null : readMatcher(owedWhen, `${field}.owedWhen`);
      const excludes = notOwedWhen === undefined ? null : readMatcher(notOwedWhen, `${field}.notOwedWhen`);
      if (inert !== undefined && inert !== true && !isRecord(inert)) throw new Error(`convergence block: ${field}.inert must be true or a matcher`);
      const inertMatcher = isRecord(inert) ? readMatcher(inert, `${field}.inert`) : null;
      const exempt = releaseNotesExempt === undefined ? null : readMatcher(releaseNotesExempt, `${field}.releaseNotesExempt`);
      if (route === 'inert') {
        const owedBy = inert === true ? changedPaths : changedPaths.filter((path) => inertMatcher !== null && matchesPath(inertMatcher, path));
        return { argv, owed: owedBy.length > 0, owedBy, uncovered: [] };
      }
      if (route === 'release-notes' && exempt !== null && changedPaths.every((path) => matchesPath(exempt, path))) {
        return { argv, owed: false, owedBy: [], uncovered: [] };
      }
      if (owes === null) return { argv, owed: true, owedBy: [], uncovered: [] };
      const owedBy = changedPaths.filter((path) => matchesPath(owes, path));
      const uncovered = excludes ? changedPaths.filter((path) => !matchesPath(owes, path) && !matchesPath(excludes, path)) : [];
      return { argv, owed: owedBy.length > 0 || uncovered.length > 0, owedBy, uncovered };
    }),
  };
}

/**
 * Reads the testing strategy and the paths the branch changed between the merge base and the lane's pinned head, and
 * derives the owed convergence checks; an absent strategy is `unavailable`, never "nothing owed". Under route `inert` or
 * `release-notes` the strategy is the one on fetched main, never the worktree's; any other route of a Home job reads the
 * regular-file blob at the pinned head, so a committed link never opens a file outside the worktree, and any other job's
 * reads `<root>/docs/TESTING-STRATEGY.md`.
 * Every Git read runs under the scrubbed `gitEnv`, so a replacement object cannot shrink the changed paths.
 * @param {string} root @param {string} base @param {NodeJS.ProcessEnv} gitEnv @param {Lane} lane
 */
function readOwedConvergenceChecks(root, base, gitEnv, lane) {
  let strategy;
  if (lane.route === 'inert' || lane.route === 'release-notes') {
    const spec = `${lane.productMain}:${STRATEGY_PATH}`;
    if (gitRun(root, gitEnv, ['cat-file', '-e', spec]) === null) return { unavailable: `${STRATEGY_PATH} is absent on fetched main` };
    strategy = gitRun(root, gitEnv, ['show', spec]);
    if (strategy === null) throw new InputError(`testing strategy ${spec} is unreadable`);
  } else if (lane.home !== null) {
    const listed = gitRun(root, gitEnv, ['ls-tree', '--full-tree', lane.head, '--', STRATEGY_PATH]);
    if (listed === null) throw new InputError(`the tree of the pinned head ${shortHead(lane.head)} is unreadable`);
    if (listed === '') return { unavailable: `${STRATEGY_PATH} is absent at the pinned head ${shortHead(lane.head)}` };
    const [mode, , blob] = listed.split('\t')[0].split(' ');
    if (mode !== '100644' && mode !== '100755') {
      throw new InputError(`testing strategy ${STRATEGY_PATH} at ${shortHead(lane.head)} has mode ${mode}, not a regular file`);
    }
    strategy = gitRun(root, gitEnv, ['cat-file', 'blob', blob]);
    if (strategy === null) throw new InputError(`testing strategy ${lane.head}:${STRATEGY_PATH} is unreadable`);
  } else {
    const strategyPath = join(root, STRATEGY_PATH);
    try {
      strategy = readFileSync(strategyPath, 'utf8');
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return { unavailable: `${STRATEGY_PATH} is absent` };
      throw new InputError(`testing strategy ${strategyPath} is unreadable (${messageOf(error)})`);
    }
  }
  const changed = gitRun(root, gitEnv, ['diff', '-z', '--name-only', '--no-renames', '--ignore-submodules=none', base, lane.head]);
  if (changed === null) throw new InputError(`unreadable changed paths between ${shortHead(base)} and ${shortHead(lane.head)}`);
  return owedConvergenceChecks(strategy, changed.split('\0').filter((path) => path !== ''), lane.route);
}

/**
 * `--pre-review`: checks the declared test labels and mutation triplets against the worklog and reports each owed field.
 * @param {{ evidence: string, pending: string, worklog: string | null }} request
 * @param {ReturnType<typeof readGitSnapshot>} before
 * @param {{ cwd: string, gitEnv: NodeJS.ProcessEnv, lane: Lane, output: Pick<Console, 'log' | 'error'> }} context
 */
function runPreReview({ evidence, pending, worklog }, before, { cwd, gitEnv, lane, output }) {
  const declaration = readDeclaration(evidence, cwd);
  // HEAD is read again once the lane has returned, so a commit made while the engine ran is caught.
  const current = gitRun(cwd, gitEnv, ['rev-parse', '--verify', 'HEAD'])?.trim();
  if (lane.head !== before.head || current !== lane.head) throw new InputError(`HEAD moved from the lane's pinned head ${shortHead(lane.head)}; rerun`);
  const base = laneBase(cwd, gitEnv, lane);
  const convergence = readOwedConvergenceChecks(before.root, base, gitEnv, lane);
  const policy = readCarryPolicy(before.root, gitEnv, lane.productMain);
  const { parsedLog, worklogAbsent } = loadWorklog(before.root, before.branch, worklog, cwd, gitEnv);
  const receiptAt = new Map(parsedLog.receipts.map((receipt) => [receipt.line, receipt]));
  const triplets = declaration.mutations.map((mutation, index) => {
    const [pass, red, restored] = MUTATION_RECEIPTS.map((name) => {
      const receipt = receiptAt.get(mutation[name]);
      if (!receipt) throw new InputError(`mutations[${index}].${name}: line ${mutation[name]} is no receipt line`);
      return receipt;
    });
    return { mutation, index, pass, red, restored };
  });

  let owed = 0;
  const lines = [`pre-review: head ${before.head} base ${base}`, lane.summary];
  /** @param {string} field @param {string} reason */
  const refuse = (field, reason) => {
    owed += 1;
    lines.push(`${field}: ${reason}`);
  };
  declaration.tests.forEach(({ title, label }, index) => {
    if (label === undefined) refuse(`tests[${index}].label`, 'missing');
    else if (!TEST_LABELS.includes(label)) refuse(`tests[${index}].label`, `"${label}" is not new behaviour or existing behaviour`);
    else lines.push(`test "${title}": ${label}`);
    if (label === 'existing behaviour' && !declaration.mutations.some(({ test }) => test === title)) {
      refuse(`tests[${index}].mutation`, 'existing behaviour needs a declared mutation');
    }
  });
  for (const { mutation, index, pass, red, restored } of triplets) {
    const { problems, unchecked, redUnchecked } = mutationProblems(mutation.test, pass, red, restored);
    for (const [field, reason] of problems) refuse(`mutations[${index}].${field}`, reason);
    if (unchecked) lines.push(`mutations[${index}].selection: not machine-checked`);
    if (redUnchecked) lines.push(`mutations[${index}].red.tests: not machine-checked`);
    if (problems.length === 0) {
      lines.push(`mutation "${mutation.test}": proven (pass line ${mutation.pass}, red line ${mutation.red}, restored line ${mutation.restored})`);
    }
  }
  // Off the inert and release-notes routes, whose own rules decide, fetched main's carry block owes each check it names on
  // every head, whatever the branch's convergence block says, and --pending cannot defer it.
  const mainOwed = lane.route === 'inert' || lane.route === 'release-notes' ? new Set() : new Set(policy.map(({ argv }) => JSON.stringify(argv)));
  const convergenceChecks = 'checks' in convergence ? convergence.checks : [];
  const listed = new Set(convergenceChecks.map(({ argv }) => JSON.stringify(argv)));
  const rows = [
    ...convergenceChecks.map((check) => ({ ...check, byMain: !check.owed && mainOwed.has(JSON.stringify(check.argv)) })),
    ...policy.filter(({ argv }) => mainOwed.has(JSON.stringify(argv)) && !listed.has(JSON.stringify(argv)))
      .map(({ argv }) => ({ argv, owed: false, owedBy: [], uncovered: [], byMain: true })),
  ];
  const owedRows = rows.filter((row) => row.owed || row.byMain);
  const evaluation = evaluateChecks({
    receipts: parsedLog.receipts,
    state: before,
    requiredChecks: owedRows.map(({ argv }) => ({ argv })),
    allowDirty: false,
    worklogAbsent,
    verifyCarry: (carry) => verifyGitCarry(before.root, gitEnv, carry),
    baseline: policy.length === 0 ? null : baselineOf({
      root: before.root, branch: before.branch, gitEnv, route: lane.route, base, policy, focused: declaration.focused,
    }),
  });
  if ('unavailable' in convergence) lines.push(`convergence checks: unavailable (${convergence.unavailable})`);
  for (const row of rows) {
    const { argv, owedBy, uncovered } = row;
    const command = formatCommand(argv);
    if (!owedRows.includes(row)) {
      lines.push(`\`${command}\`: not owed (no changed path owes it)`);
      continue;
    }
    const result = evaluation.checks[owedRows.indexOf(row)];
    const cause = owedBy.length > 0
      ? `changed path ${owedBy[0]}${owedBy.length > 1 ? ` and ${owedBy.length - 1} more` : ''}`
      : uncovered.length > 0 ? 'uncovered changed paths' : row.byMain ? "fetched main's Pull request carry block" : 'every head';
    const named = pending.includes(`\`${command}\``);
    if (result.status === 'reusable') lines.push(`\`${command}\`: reusable (${result.reason})`);
    else if (named && !mainOwed.has(JSON.stringify(argv))) lines.push(`\`${command}\`: pending (named in --pending; owed by ${cause})`);
    else if (named) refuse(`\`${command}\``, `owed (${result.reason}; owed by ${cause}; a pull-request-carry check cannot be deferred through --pending)`);
    else refuse(`\`${command}\``, `owed (${result.reason}; owed by ${cause})`);
    for (const path of uncovered) lines.push(`uncovered path ${path} for \`${command}\`: owed until investigated`);
  }
  // A declared mutation's receipts are judged by its triplet fields above, never again as unresolved failures.
  const declaredLines = new Set(triplets.flatMap(({ pass, red, restored }) => [pass.line, red.line, restored.line]));
  const isRepositoryRoot = repositoryRootCheck(before.root);
  for (const receipt of evaluation.otherFailed.filter(({ line }) => !declaredLines.has(line))) {
    if (isReleaseCheckReceipt(receipt, isRepositoryRoot)) {
      lines.push(`release check (${receipt.label}): ${receipt.outcome} for ${formatCommand(receipt.command)}; judged by --release-check at publication`);
      continue;
    }
    refuse(`unresolved failure (${receipt.label})`, `${receipt.outcome} for ${formatCommand(receipt.command)}`);
  }
  lines.push(owed === 0 ? 'pre-review: ready' : `pre-review: owed (${owed})`);
  output.log(lines.join('\n'));
  return owed === 0 ? EXIT_OK : EXIT_OWED;
}

function parseCliArgs(args) {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      strict: true,
      allowPositionals: false,
      options: {
        'pre-review': { type: 'boolean', default: false },
        evidence: { type: 'string' },
        pending: { type: 'string' },
        'checks-only': { type: 'boolean', default: false },
        render: { type: 'boolean', default: false },
        'render-evidence': { type: 'boolean', default: false },
        'publish-receipt': { type: 'string', multiple: true, default: [] },
        'release-check': { type: 'string' },
        'allow-dirty': { type: 'boolean', default: false },
        tier: { type: 'string' },
        check: { type: 'string', multiple: true, default: [] },
        'no-checks': { type: 'boolean', default: false },
        'no-visual-change': { type: 'boolean', default: false },
        worklog: { type: 'string' },
        'review-attempt': { type: 'string', multiple: true, default: [] },
        'codex-native-verified': { type: 'boolean', default: false },
        dispositions: { type: 'string' },
        raised: { type: 'string' },
        'extra-rounds': { type: 'string' },
        'greptile-rounds': { type: 'string' },
        'greptile-raised': { type: 'string' },
        'greptile-true': { type: 'string' },
        format: { type: 'string' },
      },
    }));
  } catch (error) {
    throw new InputError(`${messageOf(error)}\n${JOB_EVIDENCE_USAGE}`);
  }

  if (values['pre-review']) {
    const conflicts = ['checks-only', 'render', 'render-evidence', 'check', 'no-checks', 'publish-receipt', 'release-check',
      'allow-dirty', 'no-visual-change', 'review-attempt', 'codex-native-verified', 'dispositions', 'raised',
      'greptile-rounds', 'greptile-raised', 'greptile-true', 'tier', 'extra-rounds', 'format'].filter((name) => {
      const value = values[name];
      return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== false;
    });
    if (conflicts.length > 0) throw new InputError(`--pre-review cannot be combined with ${conflicts.map((name) => `--${name}`).join(', ')}`);
    if (values.evidence === undefined) throw new InputError('--pre-review requires --evidence <file|none>');
    return { preReview: { evidence: values.evidence, pending: values.pending ?? '', worklog: values.worklog ?? null } };
  }
  if (values.pending !== undefined) throw new InputError(`--pending requires --pre-review\n${JOB_EVIDENCE_USAGE}`);

  const modes = [values['checks-only'], values.render, values['render-evidence']];
  if (modes.filter(Boolean).length > 1) {
    throw new InputError(`--checks-only, --render and --render-evidence are mutually exclusive\n${JOB_EVIDENCE_USAGE}`);
  }
  const publishing = values.render || values['render-evidence'];
  if (values['allow-dirty'] && publishing) {
    throw new InputError(`--allow-dirty cannot be combined with rendering; pull request evidence requires a clean tree\n${JOB_EVIDENCE_USAGE}`);
  }
  const publishLines = values['publish-receipt'].map((line) => parseNonNegInt(line, '--publish-receipt'));
  if (publishLines.length && !publishing) throw new InputError('--publish-receipt requires --render or --render-evidence');
  if (!publishLines.every(isLineNumber) || new Set(publishLines).size !== publishLines.length) {
    throw new InputError('--publish-receipt requires distinct positive worklog line numbers');
  }
  const { tier } = values;
  if (tier !== undefined && !TIERS.includes(/** @type {Tier} */ (tier))) {
    throw new InputError(`invalid --tier "${tier}"\n${JOB_EVIDENCE_USAGE}`);
  }
  const format = values.format ?? 'text';
  if (!['text', 'json'].includes(format)) {
    throw new InputError(`invalid --format "${format}"\n${JOB_EVIDENCE_USAGE}`);
  }
  const seenAttempts = new Set();
  for (const name of values['review-attempt']) {
    if (!ATTEMPT_NAME_RE.test(name)) {
      throw new InputError(`invalid --review-attempt name "${name}"\n${JOB_EVIDENCE_USAGE}`);
    }
    if (seenAttempts.has(name)) {
      throw new InputError(`duplicate --review-attempt "${name}"`);
    }
    seenAttempts.add(name);
  }

  return {
    preReview: null,
    checksOnly: values['checks-only'],
    render: values.render,
    renderEvidence: values['render-evidence'],
    publishLines,
    releaseCheck: parseReleaseCheck(values['release-check']),
    allowDirty: values['allow-dirty'],
    tier: /** @type {Tier | undefined} */ (tier),
    checks: parseChecks(values.check, values['no-checks']),
    evidence: values.evidence ?? null,
    noVisualChange: values['no-visual-change'],
    worklog: values.worklog ?? null,
    reviewAttempts: values['review-attempt'],
    codexNativeVerified: values['codex-native-verified'],
    dispositions: values.dispositions,
    raised: values.raised !== undefined ? parseNonNegInt(values.raised, '--raised') : undefined,
    extraRounds: parseNonNegInt(values['extra-rounds'] ?? '0', '--extra-rounds'),
    greptileRounds: values['greptile-rounds'] !== undefined ? parseNonNegInt(values['greptile-rounds'], '--greptile-rounds') : undefined,
    greptileRaised: values['greptile-raised'] !== undefined ? parseNonNegInt(values['greptile-raised'], '--greptile-raised') : undefined,
    greptileTrue: values['greptile-true'] !== undefined ? parseNonNegInt(values['greptile-true'], '--greptile-true') : undefined,
    format: /** @type {'text' | 'json'} */ (format),
  };
}

// The findings of the --dispositions file, or undefined without one. A refusal never quotes what the file holds.
function readDispositions({ dispositions, raised }, cwd) {
  if (dispositions === undefined) {
    if (raised !== undefined) throw new InputError('supply --dispositions <file> with --raised');
    return undefined;
  }
  const file = resolve(cwd, dispositions);
  let bytes;
  try {
    bytes = boundedBytes(file);
  } catch (error) {
    throw new InputError(`dispositions file: ${messageOf(error)}`);
  }
  try {
    return parseReviewFindings(decodeReviewText(bytes, 'it'));
  } catch (error) {
    throw new InputError(`dispositions file ${file}: ${messageOf(error)}`);
  }
}

/**
 * Entry point for `scripts/job-evidence.mjs`. Strictly read-only and deterministic.
 * @param {string[]} [args]
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, output?: Pick<Console, 'log' | 'error'> }} [dependencies]
 * @returns {number}
 */
export function main(args = process.argv.slice(2), { cwd = process.cwd(), env = process.env, output = console } = {}) {
  try {
    const opts = parseCliArgs(args);
    const findings = opts.preReview ? undefined : readDispositions(opts, cwd);
    const gitEnv = trustedGitEnv(env);
    const before = readGitSnapshot(cwd, gitEnv);
    const lane = laneOf(before.root, gitEnv);
    if (opts.preReview) return runPreReview(opts.preReview, before, { cwd, gitEnv, lane, output });
    const tier = opts.tier ?? lane.floor;
    if (TIERS.indexOf(tier) < TIERS.indexOf(lane.floor)) throw new InputError(`--tier ${tier} is below the lane route ${lane.route}`);
    output.error(lane.summary);
    const root = before.root;
    const isClean = before.status === '';

    const publishing = opts.render || opts.renderEvidence;
    const inspectReview = !opts.checksOnly && !opts.renderEvidence;
    let greptile = false;
    let needsPair = false;
    if (inspectReview) {
      // Read review authorization and add-on settings from fetched origin/main, a home job's from its home's, so a job
      // cannot relax its own bar.
      try {
        const answer = homeProjectUse({ home: jobHome(root), find: { job: root, env: gitEnv } });
        // A refusal deliberately reads the checkout's own settings, as an ordinary checkout does: laneOf has already thrown for it.
        const fetched = answer.use === 'usable' ? readJobPolicy({ cwd: root, home: answer.home, env: gitEnv }) : readFetchedSettings({
          git: (gitArgs) => {
            const out = gitRun(cwd, gitEnv, gitArgs);
            if (out === null) throw new Error(`git ${gitArgs[0] ?? ''} failed`);
            return out;
          },
        });
        greptile = fetched.greptile;
        needsPair = fetched.runtimes.length > 1 && fetched.crossFamilyReview;
      } catch (error) {
        throw new InputError(messageOf(error));
      }
    }

    const focused = opts.evidence === null ? undefined : readDeclaration(opts.evidence, cwd).focused;
    const { worklogPath, worklogAbsent, parsedLog } = loadWorklog(root, before.branch, opts.worklog, cwd, gitEnv);

    // On the pull request routes fetched main's carry block owes each check it names, supplied or not.
    const policy = readCarryPolicy(root, gitEnv, lane.productMain);
    const supplied = new Set(opts.checks.map(({ argv }) => JSON.stringify(argv)));
    const mainChecks = CARRY_ROUTES.includes(lane.route)
      ? policy.filter(({ argv }) => !supplied.has(JSON.stringify(argv))).map(({ argv }) => ({ argv }))
      : [];
    const publishedReceipts = selectPublishedReceipts(parsedLog.receipts, opts.publishLines);
    const evaluation = evaluateChecks({
      receipts: parsedLog.receipts,
      state: before,
      requiredChecks: [...opts.checks, ...mainChecks],
      allowDirty: opts.allowDirty,
      baseline: policy.length === 0 ? null : baselineOf({
        root, branch: before.branch, gitEnv, route: lane.route, base: laneBase(cwd, gitEnv, lane), policy, focused,
      }),
      worklogAbsent,
      releaseCheck: opts.releaseCheck && {
        ...opts.releaseCheck,
        isRepositoryRoot: repositoryRootCheck(root),
      },
      verifyCarry: (carry) => verifyGitCarry(root, gitEnv, carry),
    });

    const review = !inspectReview
      ? { status: 'skipped', reason: opts.checksOnly ? '--checks-only' : '--render-evidence', seats: [], attempts: [], evidencedSupplementalOutage: null }
      : !isClean
        ? { status: 'owed', reason: 'working tree is dirty; pull request review evidence requires a clean tree', seats: [], attempts: [], evidencedSupplementalOutage: null }
        : inspectReviews({
          root, home: lane.home, branch: before.branch, head: before.head, tier,
          requestedAttempts: opts.reviewAttempts, needsPair, codexNativeVerified: opts.codexNativeVerified, gitEnv,
        });

    const after = readGitSnapshot(cwd, gitEnv);
    if (after.head !== before.head || after.diff !== before.diff) {
      throw new InputError('repository state changed during read; rerun');
    }

    const checksOwed = evaluation.owed.length > 0;
    const unresolvedOtherFailures = evaluation.otherFailed.length > 0;
    const reviewOwed = review.status === 'owed';
    const releaseUnmatched = opts.releaseCheck && !evaluation.releaseAccepted
      ? `unmatched release check: line ${opts.releaseCheck.receipt} is no accepted fabraik check receipt at the current clean head`
      : null;
    const allPresent = !checksOwed && !unresolvedOtherFailures && !reviewOwed && !releaseUnmatched;
    const hasCodexSeat = review.seats.some((s) => s.verificationState === 'relay-valid');
    const codexPending = hasCodexSeat && !opts.codexNativeVerified;

    /** @type {string | null} */
    let reviewLine = null;

    if (review.status === 'reusable') {
      const seatRounds = tier === 'document' && review.seats.length === 0 ? 1 : review.seats.length;
      const rawFindings = review.seats.reduce((sum, s) => sum + (s.verdict?.findings.length ?? 0), 0);
      reviewLine = buildReviewLine({
        tier,
        rounds: seatRounds + opts.extraRounds + (opts.greptileRounds ?? 0),
        rawFindings,
        findings,
        raised: opts.raised,
        greptile,
        greptileRounds: opts.greptileRounds,
        greptileRaised: opts.greptileRaised,
        greptileTrue: opts.greptileTrue,
        extraRounds: opts.extraRounds,
      });
    }

    if (publishing) {
      const selectedLines = new Set(opts.publishLines);
      const releaseDrift = opts.releaseCheck?.drift ?? null;
      const releaseUnselected = evaluation.releaseAccepted && !selectedLines.has(evaluation.releaseAccepted.line)
        ? evaluation.releaseAccepted
        : null;
      const missingSelections = evaluation.checks.filter((check) =>
        check.status === 'reusable' && check.receipt && !selectedLines.has(check.receipt.line));
      if (!isClean || !allPresent || missingSelections.length > 0 || releaseUnselected) {
        const missing = [
          ...(!isClean ? ['pull request evidence requires a clean tree'] : []),
          ...evaluation.owed.map((c) => `${c.command}: ${c.reason}`),
          ...evaluation.otherFailed.map((r) => `failed check (${r.label}): ${r.outcome} on ${shortHead(r.head)}`),
          ...(reviewOwed ? [`review: ${review.reason}`] : []),
          ...(releaseUnmatched ? [releaseUnmatched] : []),
          ...missingSelections.map((c) => `select the receipt for ${c.command} with --publish-receipt ${c.receipt?.line}`),
          ...(releaseUnselected
            ? [`select the receipt for ${formatCommand(releaseUnselected.command)} with --publish-receipt ${releaseUnselected.line}`]
            : []),
        ];
        output.error(`job-evidence: cannot render PR blocks while required evidence is owed:\n- ${missing.join('\n- ')}`);
        return EXIT_OWED;
      }
      const lightShadow = lane.route === 'light-code' ? lightShadowLine({ root, home: lane.home, branch: before.branch, gitEnv }) : null;
      const evidence = renderEvidenceMarkdown({
        head: before.head, noVisualChange: opts.noVisualChange, publishedReceipts, releaseDrift, lightShadow, ...evaluation,
      });
      const sections = [evidence];
      if (reviewLine) {
        sections.push(renderReviewMarkdown({ reviewLine, findings: findings ?? [], seats: review.seats, extraRounds: opts.extraRounds }));
      }
      // Evidence-only rendering prints no Review section, so the totals for the hand-kept Review: line go to stderr.
      if (opts.renderEvidence && findings) {
        const [r, f, d, def] = recordCounts(findings, opts.raised);
        output.error(`job-evidence: Review totals: raised=${r} fixed=${f} dismissed=${d} deferred=${def}`);
        sections.push(renderReviewRecord(findings));
      }
      output.log(sections.join('\n\n'));
      return EXIT_OK;
    }

    if (opts.format === 'json') {
      output.log(JSON.stringify({
        status: allPresent ? 'ready' : 'owed',
        head: before.head,
        branch: before.branch,
        tree: isClean ? 'clean' : 'dirty',
        diff: before.diff,
        worklog: relative(root, worklogPath) || worklogPath,
        checks: evaluation.checks.map(({ receipt, ...rest }) => ({ ...rest, receipt: receipt?.raw ?? null })),
        unresolvedFailures: evaluation.otherFailed.map((r) => ({ label: r.label, command: formatCommand(r.command), outcome: r.outcome, raw: r.raw })),
        acceptedFailures: evaluation.releaseAccepted
          ? [{ label: evaluation.releaseAccepted.label, command: formatCommand(evaluation.releaseAccepted.command), outcome: evaluation.releaseAccepted.outcome, raw: evaluation.releaseAccepted.raw, drift: opts.releaseCheck?.drift }]
          : [],
        releaseUnmatched,
        carried: evaluation.carried,
        review: {
          status: review.status,
          reason: review.reason,
          codexNativeVerificationPending: codexPending,
          caveat: codexPending ? CODEX_NATIVE_CAVEAT : null,
          evidencedSupplementalOutage: review.evidencedSupplementalOutage,
          reviewLine,
          seats: review.seats.map(({ attempt, seat, runtime, verificationState, head, threadId, verdict, usage }) => ({
            attempt, seat, runtime, verificationState, head, threadId,
            findingsCount: verdict?.findings.length ?? 0,
            failureTrace: verdict?.failure_trace ?? null,
            usage,
          })),
        },
        rendered: null,
      }, null, 2));
      return allPresent ? EXIT_OK : EXIT_OWED;
    }

    const lines = [
      `Head: ${before.head} (${isClean ? 'clean' : `dirty diff=${before.diff}`}) | Branch: ${before.branch} | Worklog: ${relative(root, worklogPath) || worklogPath}`,
      ...evaluation.checks.map((c) => `${c.command}: ${c.status} (${c.reason})`),
      ...evaluation.otherFailed.map((r) => `unresolved failure (${r.label}): ${r.outcome} for ${formatCommand(r.command)}`),
      ...(evaluation.releaseAccepted
        ? [`accepted failure (${evaluation.releaseAccepted.label}): ${evaluation.releaseAccepted.outcome} for ${formatCommand(evaluation.releaseAccepted.command)}; release-update rule, ${opts.releaseCheck?.drift}`]
        : []),
      ...(releaseUnmatched ? [releaseUnmatched] : []),
    ];
    if (!opts.checksOnly) {
      lines.push(`review: ${review.status} (${review.reason})`);
      if (codexPending) lines.push(CODEX_NATIVE_CAVEAT);
    }
    output.log(lines.join('\n'));
    return allPresent ? EXIT_OK : EXIT_OWED;
  } catch (error) {
    output.error(`job-evidence: ${messageOf(error)}`);
    return EXIT_INVALID;
  }
}
