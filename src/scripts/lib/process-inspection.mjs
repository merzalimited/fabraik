// process-inspection.mjs — pure parsers for lsof, ps, and Linux mountinfo output, lsof stderr classification,
// and component-boundary path relations.

import { sep } from 'node:path';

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
