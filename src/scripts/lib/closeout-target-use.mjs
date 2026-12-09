// closeout-target-use.mjs — closeout target-use, listener, and Linux mount verdicts over injected native commands.

import { basename } from 'node:path';
import { atOrBelow, classifyLsofStderr, parseLsof, parseMountinfo, parsePs, relates } from './process-inspection.mjs';

export const UNSUPPORTED_PLATFORM_REASON = 'no in-use check on this platform';
export const UNREADABLE_MOUNT_TABLE = 'could not read the mount table';

/** @typedef {import('./process-inspection.mjs').LsofProcess} LsofProcess */
/** @typedef {import('./process-inspection.mjs').PsRow} PsRow */
/** @typedef {{ absent: true, failed?: undefined, status?: undefined, stdout?: undefined, stderr?: undefined } | { failed: string, absent?: undefined, status?: undefined, stdout?: undefined, stderr?: undefined } | { absent?: false, failed?: undefined, status: number | null, stdout: string, stderr: string }} CommandResult */
/** @typedef {(command: string, args: string[], options?: { env?: NodeJS.ProcessEnv }) => CommandResult} CommandRunner */
/** @typedef {{ reason: string, inUse: boolean }} TargetUseHold */

const SHELLS = new Set(['bash', 'zsh', 'fish', 'sh', 'dash', 'ksh']);

// These tiny helpers stay local so closeout-target-use.mjs does not couple back to closeout-cleanup.mjs.
/** @param {string} text */
function firstLine(text) {
  return (text.split('\n').map((line) => line.trimEnd()).find(Boolean) ?? '').slice(0, 200);
}

/** @param {CommandResult} result */
function describeResult(result) {
  if (result.absent) return 'not installed';
  if (result.failed !== undefined) return `failed: ${result.failed}`;
  return firstLine(result.stderr) || `exit status ${result.status}`;
}

/** @returns {NodeJS.ProcessEnv} */
function nativeEnvironment() {
  return { ...(process.env.PATH === undefined ? {} : { PATH: process.env.PATH }), LC_ALL: 'C' };
}

/**
 * @param {CommandResult} result
 * @returns {result is { absent?: false, failed?: undefined, status: 0, stdout: string, stderr: '' }}
 */
function completeCommand(result) {
  return !result.absent && result.failed === undefined && result.status === 0 && result.stderr === '';
}

/** @param {string} reason @returns {TargetUseHold} */
const unverifiable = (reason) => ({ reason, inUse: false });
/** @param {string} reason @returns {TargetUseHold} */
const found = (reason) => ({ reason, inUse: true });

// Every lsof result read one way: { processes }, or { retain } with the reason when lsof is absent or failed,
// printed unrecognised output, or warned about a mount holding a target or at or below one. Its exit status is
// never read: it exits 1 both when nothing matches and when it warns.
/**
 * @param {CommandResult} result
 * @param {readonly string[]} targets
 * @returns {{ processes: LsofProcess[], retain?: undefined } | { retain: string, processes?: undefined }}
 */
function readLsof(result, targets) {
  if (result.absent) return { retain: 'no in-use check: lsof is not installed' };
  if (result.failed !== undefined) return { retain: `lsof failed: ${result.failed}` };
  const stderr = classifyLsofStderr(result.stderr);
  if (stderr.unrecognised !== undefined) return { retain: `lsof reported: ${firstLine(stderr.unrecognised)}` };
  const mount = stderr.mounts.find((path) => relates(targets, [path], ['equal', 'below', 'above']));
  if (mount) return { retain: `lookup incomplete: lsof could not stat the file system at ${mount}` };
  const processes = parseLsof(result.stdout);
  if (!processes) return { retain: 'lsof printed a field it was not asked for' };
  return { processes };
}

// Every process, read from a ps run that exited 0: { rows }, or { retain } with the reason when ps is absent, failed
// or printed a row that could not be read.
/**
 * @param {CommandRunner} run
 * @returns {{ rows: PsRow[], retain?: undefined } | { retain: string, rows?: undefined }}
 */
function readPs(run) {
  const columns = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'args='];
  const ps = run('ps', ['-ww', '-A', ...columns.flatMap((column) => ['-o', column])]);
  if (ps.absent) return { retain: 'no process check: ps is not installed' };
  if (ps.failed !== undefined) return { retain: `ps failed: ${ps.failed}` };
  if (ps.status !== 0) return { retain: `ps failed: ${describeResult(ps)}` };
  const rows = parsePs(ps.stdout);
  if (!rows) return { retain: 'ps printed a row that could not be read' };
  return { rows };
}

// Whether an lsof process is a shell sitting at a prompt: a shell by name, a login form's leading `-` aside, holding
// at least one file and every file it holds a working directory.
/** @param {LsofProcess} user */
const sittingShell = ({ command, files }) =>
  SHELLS.has(command.replace(/^-/, '')) && files.length > 0 && files.every(({ fd }) => fd === 'cwd');

// Whether a ps row leads its terminal's foreground process group, as a shell at its prompt does; no row, no terminal
// or a terminal ps cannot name never leads.
/** @param {PsRow | undefined} row */
const leadsForeground = (row) =>
  row !== undefined && row.pgid === row.pid && row.tpgid === row.pid && row.tty !== '?' && row.tty !== '??';

// Whether ps arguments are a shell started with nothing to run: the shell program, a path or a login form's leading
// `-` aside, followed only by `-i`, `-l` or `--login`. A script or command string means the shell is working.
/** @param {string} args */
const plainInteractiveStart = (args) => {
  const [program, ...options] = args.trim().split(/\s+/);
  return SHELLS.has(basename(program).replace(/^-/, '')) && options.every((option) => ['-i', '-l', '--login'].includes(option));
};

// The hold a process other than this command and its ancestors puts on the target by naming it in its arguments, or
// null. The arguments are not reported, since they may carry secrets.
/**
 * @param {readonly string[]} forms
 * @param {readonly PsRow[]} rows
 * @param {number | string} pid
 * @returns {TargetUseHold | null}
 */
function processRetention(forms, rows, pid) {
  const parents = new Map(rows.map((row) => [row.pid, row.ppid]));
  /** @type {Set<string>} */
  const ancestors = new Set();
  /** @type {string | undefined} */
  let current = String(pid);
  while (current !== undefined && !ancestors.has(current)) {
    ancestors.add(current);
    current = parents.get(current);
  }
  const user = rows.find((row) => !ancestors.has(row.pid) && forms.some((form) => namesPath(row.args, form)));
  return user ? found(`pid ${user.pid} names it in its arguments`) : null;
}

// Whether text names the path: holds it followed by its end or a character no path component continues with.
/**
 * @param {string} text
 * @param {string} path
 * @returns {boolean}
 */
export function namesPath(text, path) {
  for (let index = text.indexOf(path); index !== -1; index = text.indexOf(path, index + 1)) {
    if (!/[A-Za-z0-9._-]/.test(text.charAt(index + path.length))) return true;
  }
  return false;
}

// The mount points of this process's mount table, or null when it cannot be read whole. Platforms other than Linux
// have no such table to read.
/**
 * @param {CommandRunner} run
 * @param {string} platform
 * @returns {string[] | null}
 */
export function readMountPoints(run, platform) {
  if (platform !== 'linux') return [];
  const table = run('cat', ['/proc/self/mountinfo'], { env: nativeEnvironment() });
  if (!completeCommand(table)) return null;
  return parseMountinfo(table.stdout);
}

// The first mount point at or below any of the target's path forms, or null when none lies there.
/**
 * @param {readonly string[]} mounts
 * @param {readonly string[]} forms
 * @returns {string | null}
 */
export function findMountAtOrBelow(mounts, forms) {
  return mounts.find((point) => relates([point], forms, ['equal', 'below'])) ?? null;
}

// The reason a listening process serves a target, or null when none does.
/**
 * @param {CommandRunner} run
 * @param {readonly string[]} targets
 * @returns {string | null}
 */
export function inspectListenerUse(run, targets) {
  const listening = readLsof(run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpc']), targets);
  if (listening.retain !== undefined) return listening.retain;
  if (!listening.processes.length) return null;
  const pids = listening.processes.map(({ pid }) => pid).join(',');
  const directories = readLsof(run('lsof', ['-nP', '-a', '-p', pids, '-d', 'cwd', '-Fpn']), targets);
  if (directories.retain !== undefined) return directories.retain;
  for (const { pid, command } of listening.processes) {
    const cwd = directories.processes.find((entry) => entry.pid === pid)?.files[0]?.name;
    if (cwd === undefined) return `pid ${pid} (${command}) listens, and its working directory could not be read`;
    if (targets.some((target) => atOrBelow(cwd, target))) return `pid ${pid} (${command}) serves it`;
  }
  return null;
}

// lsof lists only processes using the target and may escape bytes of the names it prints, so every row it returns is a
// use whatever its names read, except a sitting shell, whose every file lsof lists is its working directory. `-x f`
// makes +D cross into file systems mounted below the target. ps then rules a sitting shell idle: it is no process's
// parent, leads its terminal's foreground process group and was started as a plain interactive shell. A shell with no
// ps row has exited or is not yet listed, so it holds and is waited out to the next run.
/**
 * @param {{
 *   path: string,
 *   forms: readonly string[],
 *   directory: boolean,
 *   run: CommandRunner,
 *   pid: number | string,
 *   note: (message: string) => void,
 * }} options
 * @returns {TargetUseHold | null}
 */
export function inspectTargetUse({ path, forms, directory, run, pid, note }) {
  const lsof = readLsof(run('lsof', directory ? ['-nP', '-Fpcfn', '-x', 'f', '+D', path] : ['-nP', '-Fpcfn', path]), forms);
  if (lsof.retain !== undefined) return unverifiable(lsof.retain);
  const uses = (/** @type {LsofProcess} */ { pid: userPid, command }) => found(`pid ${userPid} (${command}) uses it`);
  const busy = lsof.processes.find((user) => !sittingShell(user));
  if (busy) return uses(busy);
  const ps = readPs(run);
  if (ps.retain !== undefined) return unverifiable(ps.retain);
  const parents = new Set(ps.rows.map(({ ppid }) => ppid));
  const withChild = lsof.processes.find(({ pid: userPid }) => parents.has(userPid));
  if (withChild) return uses(withChild);
  const rowOf = new Map(ps.rows.map((row) => [row.pid, row]));
  const notLeading = lsof.processes.find(({ pid: userPid }) => !leadsForeground(rowOf.get(userPid)));
  if (notLeading) return uses(notLeading);
  const naming = processRetention(forms, ps.rows, pid);
  if (naming) return naming;
  const notPlain = lsof.processes.find(({ pid: userPid }) => {
    const row = rowOf.get(userPid);
    return !row || !plainInteractiveStart(row.args);
  });
  if (notPlain) return uses(notPlain);
  for (const { pid: userPid, command } of lsof.processes) note(`idle shell pid ${userPid} (${command}) in ${path} is not a hold`);
  return null;
}
