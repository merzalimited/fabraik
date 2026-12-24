// process-inspection.mjs — pure parsers for lsof, ps, and Linux mountinfo output, lsof stderr classification,
// component-boundary path relations, and the Linux /proc proof of a native Codex job's launch, process and thread lock.

import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CODEX_ROOT_THREAD } from './runtimes.mjs';

// Kept local to validate lsof `p` fields without exporting a generic regex helper.
const POSITIVE_INTEGER = /^[1-9]\d*$/;
const LSOF_WARNING = /^lsof: WARNING: can't stat\(\) \S+ file system (\/.*)$/;
const LSOF_INCOMPLETE = '      Output information may be incomplete.';

/** @typedef {'equal' | 'below' | 'above' | 'unrelated'} PathRelation */
/** @typedef {{ fd: string | null, name?: string }} LsofFile */
/** @typedef {{ pid: string, command: string, files: LsofFile[] }} LsofProcess */
/** @typedef {{ pid: string, ppid: string, pgid: string, tpgid: string, tty: string, args: string }} PsRow */
/** @typedef {{ mounts: string[], unrecognised?: undefined } | { unrecognised: string, mounts?: undefined }} LsofStderr */

// How one normalized absolute path stands to another, compared by whole components.
/**
 * @param {string} path
 * @param {string} other
 * @returns {PathRelation}
 */
export function pathRelation(path, other) {
  const within = (inner, outer) => inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);
  if (path === other) return 'equal';
  if (within(path, other)) return 'below';
  if (within(other, path)) return 'above';
  return 'unrelated';
}

/**
 * @param {string} path
 * @param {string} other
 * @returns {boolean}
 */
export function atOrBelow(path, other) {
  return ['equal', 'below'].includes(pathRelation(path, other));
}

/**
 * @param {readonly string[]} paths
 * @param {readonly string[]} others
 * @param {readonly PathRelation[]} relations
 * @returns {boolean}
 */
export function relates(paths, others, relations) {
  return paths.some((p) => others.some((o) => relations.includes(pathRelation(p, o))));
}

// The processes of lsof's field output (-F with p, c, f and n), each { pid, command, files } with a file per f line
// as { fd, name }; a name with no f line before it, as -d cwd prints, is a file of unknown fd. Null on any other line.
/**
 * @param {string} stdout
 * @returns {LsofProcess[] | null}
 */
export function parseLsof(stdout) {
  /** @type {LsofProcess[]} */
  const processes = [];
  for (const line of stdout.split('\n').filter(Boolean)) {
    const [field, value] = [line[0], line.slice(1)];
    const current = processes.at(-1);
    if (field === 'p' && POSITIVE_INTEGER.test(value)) processes.push({ pid: value, command: '', files: [] });
    else if (!current || !['c', 'f', 'n'].includes(field)) return null;
    else if (field === 'c') current.command = value;
    else if (field === 'f') current.files.push({ fd: value });
    else if (field === 'n') {
      const file = current.files.at(-1);
      if (file && file.name === undefined) file.name = value;
      else current.files.push({ fd: null, name: value });
    }
  }
  return processes;
}

// The rows of `ps -ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args=`, right-aligned numbers, the terminal's
// name, then the trailing column, each { pid, ppid, pgid, tpgid, tty, args }; tpgid is the foreground process group of
// the process's terminal, -1 or 0 when it has none; tty is `?` or `??` when ps cannot name the terminal; null when any
// row is unreadable.
/**
 * @param {string} stdout
 * @returns {PsRow[] | null}
 */
export function parsePs(stdout) {
  /** @type {PsRow[]} */
  const rows = [];
  for (const line of stdout.split('\n').filter(Boolean)) {
    const row = /^ *(\d+) +(\d+) +(\d+) +(-?\d+) +(\S+)(?: +(.*))?$/.exec(line);
    if (!row) return null;
    rows.push({ pid: row[1], ppid: row[2], pgid: row[3], tpgid: row[4], tty: row[5], args: row[6] ?? '' });
  }
  return rows;
}

// lsof's stderr as the mounts it warned it could not stat: { mounts }, or { unrecognised } with the first line that
// is not such a warning and its continuation.
/**
 * @param {string} stderr
 * @returns {LsofStderr}
 */
export function classifyLsofStderr(stderr) {
  const lines = stderr.split('\n');
  if (lines.at(-1) === '') lines.pop();
  /** @type {string[]} */
  const mounts = [];
  for (let index = 0; index < lines.length; index += 2) {
    const warning = LSOF_WARNING.exec(lines[index]);
    if (!warning || lines[index + 1] !== LSOF_INCOMPLETE) return { unrecognised: lines[index] };
    mounts.push(warning[1]);
  }
  return { mounts };
}

// Mount points from Linux `/proc/[pid]/mountinfo`, octal-unescaped, or null when the table is truncated or malformed.
/**
 * @param {string} stdout
 * @returns {string[] | null}
 */
export function parseMountinfo(stdout) {
  const lines = stdout.split('\n');
  if (lines.pop() !== '') return null;
  /** @type {string[]} */
  const points = [];
  for (const line of lines) {
    const fields = line.split(' ');
    const separator = fields.indexOf('-');
    if (separator < 5 || fields.length - separator - 1 < 3) return null;
    points.push(fields[4].replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8))));
  }
  return points;
}

export const UTC_SECOND = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

// The guard reads the private launcher prefix from Herdr, independently of the hook's inherited marks. The marks follow
// jobLaunchMarks: a job a home launches for an enrolled project carries both the repository and the workflow root mark,
// any other job pinned to a workflow version the workflow root mark alone, and an unpinned job neither; `repositoryId` and
// `workflowRoot` are undefined where their mark is absent. A repository mark without a workflow root is no job launch. An
// optional `CODEX_HOME` word directly before the program must name an absolute, normalized path. `command` is the program
// and its arguments, the command line the launched process runs.
export function nativeCodexLaunch(argv) {
  if (!Array.isArray(argv)) return undefined;
  const [launcher, run, cardMark, ...rest] = argv;
  const repositoryId = typeof rest[0] === 'string' ? /^PRE_APPROVED_RUN_REPO=([A-Za-z0-9_+/=-]+)$/.exec(rest[0])?.[1] : undefined;
  if (repositoryId !== undefined) rest.shift();
  const [coordinated] = rest.splice(0, 1);
  const workflowRoot = typeof rest[0] === 'string' ? /^FABRAIK_WORKFLOW_ROOT=(.+)$/.exec(rest[0])?.[1] : undefined;
  if (workflowRoot !== undefined) rest.shift();
  const codexHome = typeof rest[0] === 'string' ? /^CODEX_HOME=(.*)$/s.exec(rest[0])?.[1] : undefined;
  if (codexHome !== undefined) rest.shift();
  const [program, daemon, enable, mode] = rest;
  const runStart = typeof run === 'string' ? /^PRE_APPROVED_RUN_SESSION=(.+)$/.exec(run)?.[1] : undefined;
  const card = typeof cardMark === 'string' ? Number(/^PRE_APPROVED_RUN_CARD=([1-9]\d*)$/.exec(cardMark)?.[1]) : NaN;
  if (launcher === '/usr/bin/env' && runStart && UTC_SECOND.test(runStart) && Number.isSafeInteger(card)
      && coordinated === 'FABRAIK_COORDINATED_JOB=1'
      && (repositoryId === undefined || workflowRoot !== undefined) && (workflowRoot === undefined || isAbsolute(workflowRoot))
      && (codexHome === undefined || (isAbsolute(codexHome) && resolve(codexHome) === codexHome))
      && (program === 'codex' || (typeof program === 'string' && isAbsolute(program) && basename(program) === 'codex'))
      && daemon === '--no-daemon' && enable === '--enable' && mode === 'default_mode_request_user_input') {
    return { card, runStart, program, command: [...rest], codexHome, repositoryId, workflowRoot };
  }
  return undefined;
}

// Every Linux Codex is non-dumpable, which hides its exe, cwd and fd; its stat, command line and owner stay readable.
function codexProcess(pid, command) {
  const proc = `/proc/${pid}`;
  const stat = readFileSync(join(proc, 'stat'), 'utf8');
  const [state, , group, , tty, activeGroup, ...fields] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  const start = fields[13]; // Linux proc stat field 22, after the six fields above and pid/comm.
  const cmdline = readFileSync(join(proc, 'cmdline'), 'utf8').split('\0');
  if (cmdline.at(-1) === '') cmdline.pop();
  if (!stat.startsWith(`${pid} (codex) `) || !/^[RSD]$/.test(state) || !/^[1-9]\d*$/.test(start)
      || group !== String(pid) || group !== activeGroup || !/^-?[1-9]\d*$/.test(tty)
      || statSync(proc).uid !== process.getuid?.() || !isDeepStrictEqual(cmdline, command)) {
    throw new Error('unverified Codex job process');
  }
  return { start, tty };
}

// A rewrite, link or mode change of the launch file sets its kernel change time, which no user can set back; renaming a
// folder above it does not, so a same-user folder swap after the terminal began is not seen. Herdr's `created` is
// wall-clock time, so this assumes the clock was not stepped backward since the terminal began.
function launchFile(program, created) {
  const file = isAbsolute(program) && realpathSync.native(program) === program ? lstatSync(program, { bigint: true }) : undefined;
  if (!file?.isFile() || file.ctimeMs > BigInt(created)) throw new Error('unverified Codex launch file');
  const { dev, ino, ctimeNs, size } = file;
  return { dev, ino, ctimeNs, size };
}

// Codex holds an exclusive flock on its thread writer lock while the thread runs. /proc/locks names the superblock
// device, not the file's, so only the inode is compared. A lock renamed or linked into place has changed since its birth.
// Where statx is unavailable, Node reports the change time as the birth time, so a moved lock is not seen.
const HELD_FLOCK = /^\d+: FLOCK\s+ADVISORY\s+WRITE\s+(\d+)\s+[0-9a-f]+:[0-9a-f]+:(\d+)\s+0\s+EOF$/;
function heldThreadLock(path, pid) {
  const lock = realpathSync.native(path) === path ? lstatSync(path, { bigint: true }) : undefined;
  const held = (line) => {
    const flock = HELD_FLOCK.exec(line);
    return flock?.[1] === String(pid) && flock[2] === String(lock?.ino);
  };
  if (!lock?.isFile() || lock.nlink !== 1n || Number(lock.uid) !== process.getuid?.() || lock.ctimeNs !== lock.birthtimeNs
      || !readFileSync('/proc/locks', 'utf8').split('\n').some(held)) throw new Error('unverified thread writer lock');
  return { dev: lock.dev, ino: lock.ino, ctimeNs: lock.ctimeNs };
}

// Proves a live native Herdr job record's Codex process: its stat, its exact launched command line, its launch file and
// the writer lock it holds on `thread` under `codexHome`, which a launch recorded with its CODEX_HOME word must name.
// Throws when the proof fails; returns the re-verifier, which throws when anything proved has changed.
export function proveCodexRecord({ native, codexHome, thread }) {
  const launch = nativeCodexLaunch(native?.argv);
  const { pid, created_ms: created } = native ?? {};
  if (!launch || (launch.codexHome ?? codexHome) !== codexHome || typeof codexHome !== 'string' || !isAbsolute(codexHome)
      || typeof thread !== 'string' || !CODEX_ROOT_THREAD.test(thread)
      || !Number.isSafeInteger(pid) || pid < 1 || !Number.isSafeInteger(created)) throw new Error('unverified Codex job launch');
  const lock = join(codexHome, 'thread-writer-locks', `${thread}.lock`);
  const observe = () => ({
    process: codexProcess(pid, launch.command), launch: launchFile(launch.program, created), lock: heldThreadLock(lock, pid),
  });
  const proven = observe();
  return () => {
    if (!isDeepStrictEqual(observe(), proven)) throw new Error('the Codex job process, launch file or thread writer lock changed');
  };
}
