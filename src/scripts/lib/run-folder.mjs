// run-folder.mjs — the private temporary folder scripts/run-log.mjs gives each run: its name, the processes still
// carrying it, and how they stop.
//
// A run folder is named runFolderPrefix(canonical repository root) plus a random suffix, so every folder of one
// checkout shares a prefix that no other checkout's folders carry.
// A process carries a run folder when its TMPDIR is the folder or a folder below it. Only Linux shows another
// process's environment (under /proc), so the scan answers 'unchecked' elsewhere. /proc is hostile input: an entry
// that cannot be read, has vanished or is malformed is skipped.
// endTree ends a command that passed its time limit together with the processes under it: it freezes the tree from the
// top down, then kills what it froze, so nothing starts a helper as it dies and no SIGTERM is ever sent. A pid is
// signalled only when its parent was confirmed stopped by an earlier scan than the one that listed it: run-log does not
// reap the root while it blocks, and a stopped parent cannot reap, so none of those pids can have been reused. Every
// `ps` and `taskkill` call shares one ten second budget; when the tree cannot be confirmed ended, the root is still sent
// SIGKILL and the result says so.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const POLL_MS = 100;
const POLL_WINDOW_MS = 5000;

export const runFolderPrefix = (canonicalRoot) =>
  `fabraik-run-${createHash('sha256').update(canonicalRoot).digest('hex').slice(0, 12)}-`;

// The pids whose TMPDIR is `folder` or below it, or 'unchecked' off Linux or when the process table cannot be listed.
export function processesUsing(folder, { platform = process.platform, procRoot = '/proc' } = {}) {
  if (platform !== 'linux') return 'unchecked';
  let entries;
  try {
    entries = readdirSync(procRoot);
  } catch {
    return 'unchecked';
  }
  const pids = [];
  for (const entry of entries) {
    if (!/^[1-9]\d*$/.test(entry)) continue;
    let environ;
    try {
      environ = readFileSync(join(procRoot, entry, 'environ'), 'utf8');
    } catch {
      continue;
    }
    // The first TMPDIR wins, as getenv reads it.
    const value = environ.split('\0').find((pair) => pair.startsWith('TMPDIR='))?.slice('TMPDIR='.length);
    if (value && (value === folder || value.startsWith(`${folder}/`))) pids.push(Number(entry));
  }
  return pids;
}

// Blocks the thread: run-log runs synchronously around a synchronous child.
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Sends SIGTERM to each pid still carrying the folder and polls for up to five seconds, sending SIGTERM to any carrier
// that appears meanwhile, the final poll's included, then does the same with SIGKILL for those still carrying it.
// After the SIGKILL window the folder is rescanned every poll, since a killed process takes a moment to exit: each poll
// sends SIGKILL to any carrier never sent it, and polling continues only while some carrier is still unsent or was sent
// SIGKILL less than five seconds ago, so a carrier already a window past its SIGKILL adds no wait. The confirmation wait lasts at most one
// poll window from its start, however many carriers appear; when that cap ends it, the folder is rescanned once more
// after its final SIGKILL pass, with no further wait, and the last rescan decides the survivors.
// `processesUsing` is rescanned before every signal so a pid that has stopped carrying the folder, which may now be
// another process, is never signalled. Returns `survivors`, every pid carrying it at the end, replacements included,
// and `stopped`, every pid actually signalled that no longer carries it; a rescan that cannot read the process table
// keeps every remaining pid as a survivor.
/**
 * @param {number[]} pids
 * @param {{ kill?: (pid: number, signal: NodeJS.Signals) => void, processesUsing: () => number[] | 'unchecked', sleep?: (ms: number) => void }} seams
 * @returns {{ stopped: number[], survivors: number[] }}
 */
export function stopProcesses(pids, { kill = (pid, signal) => process.kill(pid, signal), processesUsing: scan, sleep = pause }) {
  const signalled = new Set();
  // The time spent sleeping so far, the clock each signal's send time is read from.
  let clock = 0;
  const wait = () => {
    sleep(POLL_MS);
    clock += POLL_MS;
  };
  // Sends `name` to each carrier not yet in `sent` that the scan still lists. A pid is recorded in `sent` with the time
  // it was settled: signalled, no longer a carrier, or ended before the signal. A recheck that cannot read the process
  // table settles nothing, so a later poll retries that pid.
  const signal = (carriers, name, sent) => {
    for (const pid of carriers.filter((candidate) => !sent.has(candidate))) {
      const found = scan();
      if (found === 'unchecked') continue;
      sent.set(pid, clock);
      if (!found.includes(pid)) continue;
      try {
        kill(pid, name);
        signalled.add(pid);
      } catch {
        // The process ended between the scan and the signal.
      }
    }
  };
  const rescan = (carriers) => {
    const found = scan();
    return found === 'unchecked' ? carriers : found;
  };
  const round = (carriers, name, sent) => {
    let remaining = carriers;
    for (let waited = 0; ; waited += POLL_MS) {
      signal(remaining, name, sent);
      remaining = rescan(remaining);
      if (!remaining.length) return remaining;
      if (waited >= POLL_WINDOW_MS) {
        signal(remaining, name, sent);
        return rescan(remaining);
      }
      wait();
    }
  };
  let survivors = round(pids, 'SIGTERM', new Map());
  if (survivors.length) {
    const killed = new Map();
    survivors = round(survivors, 'SIGKILL', killed);
    const confirmStart = clock;
    for (;;) {
      signal(survivors, 'SIGKILL', killed);
      if (clock - confirmStart >= POLL_WINDOW_MS) {
        survivors = rescan(survivors);
        break;
      }
      if (!survivors.some((pid) => !killed.has(pid) || clock - killed.get(pid) < POLL_WINDOW_MS)) break;
      wait();
      survivors = rescan(survivors);
    }
  }
  return { stopped: [...signalled].filter((pid) => !survivors.includes(pid)), survivors };
}

const END_TREE_MS = 10000;
const END_TREE_POLL_MS = 10;
// Some `ps` pad the last column, so trailing spaces are allowed.
const PS_ROW = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*$/;

// Ends `rootPid` and the processes under it. Returns `confirmed`, true only when the tree settled, every process
// frozen is gone and no other process a scan listed under the root is still running, and `remaining`, the pids that may
// still be running. Only the pids frozen are ever signalled; a listed process that outlived its parent before it was
// frozen may now be any process, so it is named in `remaining` and sent nothing. A process that starts and loses its
// parent between two scans is never listed, so it is not named. `run` has spawnSync's shape. Synchronous, like the
// sleeps it takes: the caller has nothing else to do while the tree ends.
/**
 * @param {number} rootPid
 * @param {{ run: (file: string, args: string[], options: object) => { error?: Error, status?: number | null, stdout?: string },
 *   kill?: (pid: number, signal: NodeJS.Signals) => void, sleep?: (ms: number) => void, now?: () => number,
 *   platform?: string, systemRoot?: string }} seams
 * @returns {{ confirmed: boolean, remaining: number[] }}
 */
export function endTree(rootPid, { run, kill = (pid, signal) => process.kill(pid, signal), sleep = pause, now = () => performance.now(), platform = process.platform, systemRoot = process.env.SystemRoot }) {
  const deadline = now() + END_TREE_MS;
  const msLeft = () => Math.floor(deadline - now());
  // A tool never starts with no time left, and is killed when its share runs out.
  const tool = (file, args, options) => {
    const timeout = msLeft();
    return timeout < 1 ? { error: new Error('the end-of-tree budget is spent') } : run(file, args, { ...options, timeout, killSignal: 'SIGKILL' });
  };
  const send = (pid, signal) => {
    try {
      kill(pid, signal);
    } catch {
      // The process ended already; the next scan decides.
    }
  };
  if (platform === 'win32') {
    const ended = systemRoot && tool(`${systemRoot}\\System32\\taskkill.exe`, ['/PID', String(rootPid), '/T', '/F'], { windowsHide: true });
    if (ended && !ended.error && ended.status === 0) return { confirmed: true, remaining: [] };
    send(rootPid, 'SIGKILL');
    return { confirmed: false, remaining: [rootPid] };
  }
  // The process table as a pid -> { ppid, state } map, or null when the scan is unusable. A scan lists the root unless
  // `rootMayBeGone`.
  const scan = (rootMayBeGone) => {
    // detached: a Ctrl-C during cleanup goes to the terminal's foreground group, and must not kill the scan with it.
    const result = tool('/bin/ps', ['-A', '-o', 'pid=,ppid=,stat='], { encoding: 'utf8', detached: true });
    if (result.error || result.status !== 0) return null;
    const table = new Map();
    for (const row of String(result.stdout).split('\n')) {
      if (row === '') continue;
      const fields = PS_ROW.exec(row);
      if (!fields) return null;
      table.set(Number(fields[1]), { ppid: Number(fields[2]), state: fields[3][0] });
    }
    return rootMayBeGone || table.has(rootPid) ? table : null;
  };
  // Freeze: only the root, and children of processes an earlier scan showed stopped, are looked at.
  send(rootPid, 'SIGSTOP');
  const order = [rootPid];
  // Every process any freeze scan showed under the root, at any depth, zombies left out.
  const listed = new Set([rootPid]);
  const stopSent = new Set([rootPid]);
  const confirmed = new Set();
  let settled = false;
  while (msLeft() > 0) {
    const table = scan(false);
    if (!table) break;
    const children = Map.groupBy(table, ([, { ppid }]) => ppid);
    const queue = [rootPid];
    for (const pid of queue) {
      for (const [child, { state }] of children.get(pid) ?? []) {
        if (child === rootPid || queue.includes(child)) continue;
        queue.push(child);
        if (state !== 'Z') listed.add(child);
      }
    }
    const earlier = new Set(confirmed);
    const seen = [rootPid, ...[...table].filter(([pid, { ppid }]) => pid !== rootPid && earlier.has(ppid)).map(([pid]) => pid)]
      .filter((pid) => table.get(pid)?.state !== 'Z');
    for (const pid of seen) {
      if (!order.includes(pid)) order.push(pid);
      if (table.get(pid)?.state === 'T') confirmed.add(pid);
      else if (!stopSent.has(pid)) {
        stopSent.add(pid);
        send(pid, 'SIGSTOP');
      }
    }
    if (seen.every((pid) => earlier.has(pid))) {
      settled = true;
      break;
    }
    sleep(END_TREE_POLL_MS);
  }
  for (const pid of [...order].reverse()) send(pid, 'SIGKILL');
  if (!settled) return { confirmed: false, remaining: [...listed] };
  const running = (table, pid) => table.has(pid) && table.get(pid)?.state !== 'Z';
  for (;;) {
    const table = scan(true);
    if (!table) return { confirmed: false, remaining: [...listed] };
    const remaining = order.filter((pid) => running(table, pid));
    if (!remaining.length) {
      // Nothing was sent to these, so waiting for them would not end them.
      const outlived = [...listed].filter((pid) => !order.includes(pid) && running(table, pid));
      return { confirmed: !outlived.length, remaining: outlived };
    }
    if (msLeft() <= 0) return { confirmed: false, remaining };
    sleep(END_TREE_POLL_MS);
  }
}
