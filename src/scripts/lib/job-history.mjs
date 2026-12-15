// job-history.mjs — the v1 job history codec: the one record validator a reader and a writer share, the reader that
// sorts a history file into records and numbered problems, the writer's canonical line, and the recorder that appends
// that line to the job's file under the trusted state root.
// A line holds only the allowlisted keys, each value checked against its field rule, so no free text reaches a file.

import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, writeSync as fsWriteSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { ContainedReadError, containedEntry, readContainedEntry } from './checkout-context.mjs';
import { githubRepositoryOf, gitEnvironment, longRealpath } from './factory-sync.mjs';
import { JOB_BRANCH_REF } from './job-cards.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { CLAUDE_SESSION, CODEX_ROOT_THREAD, treeSettings } from './runtimes.mjs';

export const JOB_HISTORY_SCHEMA = 1;

const MAX_LINE_BYTES = 1024;
// The canonical key order; every key but `schema` holds `{ value, source }`.
const KEYS = ['schema', 'event', 'phase', 'at', 'repository', 'issue', 'parent', 'pr', 'runtime', 'session', 'check'];
// Each event and the phase it opens, or null for an event that opens none.
const PHASE_OF = { claim: null, start: 'plan', build: 'build', verify: 'verify', review: 'review', deliver: 'deliver', merge: null, closeout: null, check: null };
// The events that repeat: every other event is recorded once per job.
const REPEATABLE = ['check'];
// The canonical key order inside a check summary, and inside its test counts.
const CHECK_KEYS = ['started', 'elapsedMs', 'command', 'receipt', 'tests', 'head', 'diff', 'evidence'];
const TEST_KEYS = ['pass', 'skip', 'todo', 'cancelled', 'fail'];
const OUTCOME_CAUSES = ['killed', 'spawn-failed', 'timed-out'];
const HEX_40 = /^[0-9a-f]{40}$/;
const HEX_16 = /^[0-9a-f]{16}$/;
const SOURCES = ['observed', 'declared'];
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const REPOSITORY_SEGMENT = /^[a-z0-9._-]{1,100}$/;
const SESSION_OF = { claude: CLAUDE_SESSION, codex: CODEX_ROOT_THREAD };

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const countOf = (value) => Number.isSafeInteger(value) && value >= 0;
const exitCodeOf = (value) => Number.isInteger(value) && value >= 0 && value <= 4294967295;
const isInstant = (value) => typeof value === 'string' && AT.test(value) && Number.isFinite(Date.parse(value))
  && new Date(Date.parse(value)).toISOString() === value;

const field = (entry) => isPlainObject(entry) && Object.keys(entry).length === 2 && Object.hasOwn(entry, 'value')
  && SOURCES.includes(entry.source);

const repositoryName = (value) => typeof value === 'string' && value.split('/').length === 2
  && value.split('/').every((segment) => REPOSITORY_SEGMENT.test(segment) && segment !== '.' && segment !== '..');

// Whether a value is a check summary: a fixed vocabulary or a hex or time pattern in each key, so no free text fits.
function isCheckSummary(value) {
  if (!isPlainObject(value) || !Object.keys(value).every((key) => CHECK_KEYS.includes(key) && value[key] !== undefined)) return false;
  const { started, elapsedMs, command, receipt, tests, head, diff, evidence } = value;
  const outcome = (entry, extra) => exitCodeOf(entry) || OUTCOME_CAUSES.includes(entry) || (entry !== undefined && entry === extra);
  return isInstant(started) && countOf(elapsedMs) && outcome(command) && outcome(receipt, 'not-written')
    && (tests === undefined || (isPlainObject(tests) && Object.keys(tests).length === TEST_KEYS.length
      && TEST_KEYS.every((key) => countOf(tests[key]))))
    && (head === undefined || (typeof head === 'string' && HEX_40.test(head)))
    && (diff === undefined || (typeof diff === 'string' && (diff === 'none' || HEX_16.test(diff))))
    && (receipt === 'not-written' ? evidence === undefined : typeof evidence === 'string' && HEX_16.test(evidence));
}

/**
 * Whether a value is a v1 record: the allowlisted keys, each value and its provenance within the field rules.
 * Key order is the canonical serialization's concern, not validity. The field bounds keep every valid record under
 * the 1024-byte line limit, so the writer needs no size check.
 * @param {any} record any because it is parsed JSON or a caller's record, read field by field
 * @returns {boolean}
 */
function isJobRecord(record) {
  if (!isPlainObject(record) || record.schema !== JOB_HISTORY_SCHEMA) return false;
  const keys = Object.keys(record);
  if (!keys.every((key) => KEYS.includes(key)) || !keys.every((key) => key === 'schema' || field(record[key]))) return false;
  const { event, phase, at, repository, issue, parent, pr, runtime, session, check } = record;
  const observed = (entry) => entry.source === 'observed';
  if (!event || !observed(event) || typeof event.value !== 'string' || !Object.hasOwn(PHASE_OF, event.value)) return false;
  const opens = PHASE_OF[event.value];
  if (opens === null ? phase !== undefined : !phase || !observed(phase) || phase.value !== opens) return false;
  if (!at || !observed(at) || !isInstant(at.value)) return false;
  if (event.value === 'check' ? !check || !observed(check) || !isCheckSummary(check.value) || parent || pr : check) return false;
  if (repository && !repositoryName(repository.value)) return false;
  if ([issue, parent, pr].some((entry) => entry && !positiveInteger(entry.value)) || (pr && !observed(pr))) return false;
  if (!runtime !== !session) return false;
  return !runtime || (Object.hasOwn(SESSION_OF, runtime.value) && typeof session.value === 'string'
    && SESSION_OF[runtime.value].test(session.value));
}

// A check summary with its keys, and its test counts' keys, in contract order.
const canonicalCheck = (summary) => Object.fromEntries(CHECK_KEYS.filter((key) => Object.hasOwn(summary, key))
  .map((key) => [key, key === 'tests' ? Object.fromEntries(TEST_KEYS.map((count) => [count, summary.tests[count]])) : summary[key]]));

// The canonical bytes of a valid record, without the line's LF: keys in contract order, each field as value then source.
const canonical = (record) => JSON.stringify(Object.fromEntries(KEYS.filter((key) => Object.hasOwn(record, key))
  .map((key) => [key, key === 'schema' ? record.schema : {
    value: key === 'check' ? canonicalCheck(record.check.value) : record[key].value, source: record[key].source,
  }])));

/**
 * The first problem a terminated line has, in the contract's checking order, or its record.
 * @param {string} line
 * @returns {{ kind: string } | { record: object }}
 */
function readLine(line) {
  if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) return { kind: 'oversize' };
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    return { kind: 'malformed' };
  }
  if (!isPlainObject(value) || !Number.isInteger(value.schema)) return { kind: 'malformed' };
  if (value.schema !== JOB_HISTORY_SCHEMA) return { kind: 'unsupported-schema' };
  if (!isJobRecord(value)) return { kind: 'invalid' };
  if (canonical(value) !== line) return { kind: 'noncanonical' };
  return { record: value };
}

/**
 * The records of a job history file and the problem of every line that is not one, numbered from 1. Text after the
 * last LF is reported as unterminated only and never becomes a record.
 * @param {string} text
 * @returns {{ records: object[], problems: { line: number, kind: string }[] }}
 */
export function parseJobHistory(text) {
  const lines = text.split('\n');
  const tail = lines.pop();
  /** @type {object[]} */
  const records = [];
  /** @type {{ line: number, kind: string }[]} */
  const problems = [];
  lines.forEach((line, index) => {
    // An empty line holds no record: a concurrent writer's LF prefix can leave one.
    if (line === '') return;
    const read = readLine(line);
    if ('record' in read) records.push(read.record);
    else problems.push({ line: index + 1, kind: read.kind });
  });
  if (tail !== '') problems.push({ line: lines.length + 1, kind: 'unterminated' });
  return { records, problems };
}

/**
 * The canonical line, LF included, of a v1 record. Throws on a record outside the contract.
 * @param {object} record
 * @returns {string}
 */
export function serializeJobRecord(record) {
  if (!isJobRecord(record)) throw new Error('job history: the record is outside the v1 contract');
  return `${canonical(record)}\n`;
}

/** @typedef {{ outcome: 'written' | 'off' | 'not-applicable' | 'present' | 'failed', cause?: string }} JobEventResult */

const ERROR_CODE = /^E[A-Z0-9]{1,15}$/;
const codeOf = (error) => /** @type {NodeJS.ErrnoException} */ (error)?.code;

// A refusal the recorder reports: one cause from the contract's vocabulary, with an error code only when it has the
// code's form, so no path, setting value or error message reaches a failure line.
class RecordFailure extends Error {
  constructor(cause, code) {
    super(cause);
    this.failure = typeof code === 'string' && ERROR_CODE.test(code) ? `${cause} ${code}` : cause;
  }
}

const HISTORY_FOLDER = ['fabraik', 'job-history', 'github.com'];
// The appended file is never reached through a final link where the platform can refuse one.
const APPEND_FLAGS = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
const SESSION_VARIABLES = { claude: 'CLAUDE_CODE_SESSION_ID', codex: 'CODEX_THREAD_ID' };
const observed = (value) => ({ value, source: 'observed' });
const sameEntry = (one, other) => one.dev === other.dev && one.ino === other.ino;

// The state root of merge-watch.mjs defaultStateDir, copied because that one reads process.env rather than the
// recorder's env and adds its own folder, and importing it would load merge-watch's modules into every guard hook.
function stateRootOf(env) {
  const base = env.XDG_STATE_HOME;
  return base && isAbsolute(base) ? base : join(homedir(), '.local', 'state');
}

// One git read of the checkout, trimmed, or null when it fails, in an environment no inherited GIT_DIR can redirect.
function checkoutReader(root, env) {
  const git = gitExecutable({ env });
  let gitEnv;
  return (args) => {
    if (!git) return null;
    try {
      gitEnv ??= gitEnvironment(undefined, { executable: git, env, cwd: root, platform: process.platform, spawnSync });
      return execFileSync(git, ['-C', root, ...args], { encoding: 'utf8', env: gitEnv, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return null;
    }
  };
}

// The runtime and session the facts or the environment name, or neither when both variables are set or the ID does not
// have its runtime's form.
function sessionFields(facts, env) {
  let { runtime, session } = facts;
  if (runtime === undefined && session === undefined) {
    const named = Object.entries(SESSION_VARIABLES).filter(([, variable]) => env[variable]);
    if (named.length !== 1) return {};
    [runtime, session] = [named[0][0], env[named[0][1]]];
  }
  return Object.hasOwn(SESSION_OF, runtime) && typeof session === 'string' && SESSION_OF[runtime].test(session)
    ? { runtime: observed(runtime), session: observed(session) } : {};
}

// The history file's text, '' when it is absent, read only through real folders into a regular file with one link.
function readHistory(existing, segments) {
  try {
    const found = containedEntry(existing, segments);
    if (found.entry === null) return '';
    if (found.entry.nlink > 1) throw new RecordFailure('not-a-regular-file');
    return readContainedEntry(found);
  } catch (error) {
    if (!(error instanceof ContainedReadError)) throw error;
    if (!error.step.startsWith('use ')) throw new RecordFailure('read-failed', error.cause);
    throw new RecordFailure(String(error.cause).endsWith('not a directory') ? 'redirected-folder' : 'not-a-regular-file');
  }
}

// Whether the history already holds the event; a deliver or merge record counts only for the same pull request, and a
// repeatable event is never held.
function isRecorded(text, event, pr) {
  if (REPEATABLE.includes(event)) return false;
  const records = /** @type {{ event: { value: string }, pr?: { value: number } }[]} */ (parseJobHistory(text).records);
  return records.some((record) => record.event.value === event && (!['deliver', 'merge'].includes(event) || record.pr?.value === pr));
}

// Each folder below an existing one, created owner-only where missing and checked as a real folder after; returns the
// last folder's lstat. A umask can only narrow mkdir's mode, so a created folder is never more open than owner-only.
function makeFolders(existing, segments) {
  let folder = existing;
  let stat;
  for (const name of segments) {
    folder = join(folder, name);
    try {
      mkdirSync(folder, { mode: 0o700 });
    } catch (error) {
      if (codeOf(error) !== 'EEXIST') throw new RecordFailure('write-failed', codeOf(error));
    }
    stat = lstatSync(folder);
    if (!stat.isDirectory()) throw new RecordFailure('redirected-folder');
  }
  return /** @type {import('node:fs').Stats} */ (stat);
}

/**
 * @param {string} event
 * @param {Parameters<typeof recordJobEvent>[1]} facts
 * @param {{ env: NodeJS.ProcessEnv, now: () => Date, writeSync: (fd: number, buffer: Uint8Array) => number }} options
 * @returns {JobEventResult}
 */
function appendJobEvent(event, facts, { env, now, writeSync }) {
  let on;
  try {
    on = treeSettings(facts.root, { admitUnknownKeys: true }).jobHistory;
  } catch {
    throw new RecordFailure('settings-unreadable');
  }
  if (!on) return { outcome: 'off' };

  const read = checkoutReader(facts.root, env);
  let issue = facts.issue === undefined ? null : { value: facts.issue, source: 'declared' };
  if (issue === null) {
    const branch = JOB_BRANCH_REF.exec((Object.hasOwn(facts, 'branch') ? facts.branch : read(['symbolic-ref', '--quiet', 'HEAD'])) ?? '');
    if (!branch) return { outcome: 'not-applicable' };
    issue = observed(Number(branch[1]));
  }
  let repository;
  if (facts.repository === undefined) {
    const slug = githubRepositoryOf(read(['remote', 'get-url', 'origin']))?.toLowerCase();
    if (!slug || !repositoryName(slug)) throw new RecordFailure('not-a-github-origin');
    repository = observed(slug);
  } else {
    repository = { value: facts.repository.value.toLowerCase(), source: facts.repository.source };
  }
  // Serialized before any path is built, so the repository and issue that name the file have passed their field rules.
  const phase = PHASE_OF[event];
  const line = serializeJobRecord({
    schema: JOB_HISTORY_SCHEMA,
    event: observed(event),
    ...(phase ? { phase: observed(phase) } : {}),
    at: observed(now().toISOString()),
    repository,
    issue,
    ...(facts.parent === undefined ? {} : { parent: observed(facts.parent) }),
    ...(facts.pr === undefined ? {} : { pr: observed(facts.pr) }),
    ...sessionFields(facts, env),
    ...(facts.check === undefined ? {} : { check: observed(facts.check) }),
  });

  // The state root may not exist yet: its deepest existing folder is resolved, and the missing folders below it are
  // created only with the history folders, after the checkout refusal and the read have passed.
  let existing;
  const missing = [];
  try {
    let unresolved = resolve(stateRootOf(env));
    while (!lstatSync(unresolved, { throwIfNoEntry: false })) {
      if (dirname(unresolved) === unresolved) throw new RecordFailure('read-failed', 'ENOENT');
      missing.unshift(basename(unresolved));
      unresolved = dirname(unresolved);
    }
    existing = longRealpath(unresolved);
    if (missing.includes('.git')) throw new RecordFailure('state-root-in-checkout');
    for (let folder = existing; ; folder = dirname(folder)) {
      // Git's repository discovery: a .git file, or a .git folder holding HEAD, marks a checkout; any other .git does not.
      const dotGit = lstatSync(join(folder, '.git'), { throwIfNoEntry: false });
      if (dotGit?.isFile() || (dotGit?.isDirectory() && lstatSync(join(folder, '.git', 'HEAD'), { throwIfNoEntry: false }))) {
        throw new RecordFailure('state-root-in-checkout');
      }
      if (dirname(folder) === folder) break;
    }
  } catch (error) {
    if (error instanceof RecordFailure) throw error;
    throw new RecordFailure('read-failed', codeOf(error));
  }

  const segments = [...missing, ...HISTORY_FOLDER, ...repository.value.split('/'), `${issue.value}.jsonl`];
  const text = readHistory(existing, segments);
  if (isRecorded(text, event, facts.pr)) return { outcome: 'present' };

  const parent = makeFolders(existing, segments.slice(0, -1));
  const path = join(existing, ...segments);
  const before = constants.O_NOFOLLOW === undefined ? lstatSync(path, { throwIfNoEntry: false }) : undefined;
  let fd;
  try {
    fd = openSync(path, APPEND_FLAGS, 0o600);
  } catch (error) {
    throw new RecordFailure('write-failed', codeOf(error));
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || !sameEntry(opened, lstatSync(path)) || (before && !sameEntry(opened, before))) {
      throw new RecordFailure('not-a-regular-file');
    }
    if (!sameEntry(parent, lstatSync(dirname(path)))) throw new RecordFailure('redirected-folder');
    const bytes = Buffer.from(text !== '' && !text.endsWith('\n') ? `\n${line}` : line);
    // A fragment a short write left is ended at once, so it stays its own problem line and the next record parses.
    const terminate = (cause, code) => {
      try {
        writeSync(fd, Buffer.from('\n'));
      } catch {
        // The fragment stays unterminated; the next append's LF prefix ends it.
      }
      return new RecordFailure(cause, code);
    };
    let written;
    try {
      written = writeSync(fd, bytes);
    } catch (error) {
      if (fstatSync(fd).size === opened.size) throw new RecordFailure('write-failed', codeOf(error));
      throw terminate('short-write', codeOf(error));
    }
    if (written < bytes.length) throw terminate('short-write');
    return { outcome: 'written' };
  } finally {
    closeSync(fd);
  }
}

/**
 * Appends one event's record to the job's history file under the trusted state root, when the checkout's settings turn
 * job history on. Never throws: a refusal prints one failure line through `output` and returns `failed` with its cause,
 * while `off`, `not-applicable` and `present` print nothing and leave the file as it is.
 * @param {string} event
 * @param {{ root: string, issue?: number, repository?: { value: string, source: 'observed' | 'declared' }, parent?: number, pr?: number, runtime?: string, session?: string, check?: object, branch?: string | null }} facts, `branch` being the full ref
 *   `git symbolic-ref --quiet HEAD` printed before the command, or null for a detached HEAD, read in place of the recorder's own
 * @param {{ env?: NodeJS.ProcessEnv, output?: (line: string) => void, now?: () => Date,
 *   writeSync?: (fd: number, buffer: Uint8Array) => number }} [options]
 * @returns {JobEventResult}
 */
export function recordJobEvent(event, facts, {
  env = process.env,
  output = (line) => { process.stderr.write(`${line}\n`); },
  now = () => new Date(),
  writeSync = fsWriteSync,
} = {}) {
  try {
    return appendJobEvent(event, facts, { env, now, writeSync });
  } catch (error) {
    const { failure } = error instanceof RecordFailure ? error : new RecordFailure('write-failed', codeOf(error));
    output(`job history: not recorded (${event}): ${failure}`);
    return { outcome: 'failed', cause: failure };
  }
}
