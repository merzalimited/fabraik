// herdr-checkout.mjs: the verified integration root, a job's registered checkout, and the process start time that tells a
// reused PID apart. It loads without coordinator.mjs, so the cleanup and the guards verify a checkout without the whole coordinator.

import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { managedPath, readWorktreeRecords } from './pre-approved-run.mjs';

const gitPaths = ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir'];

// Git for Windows prints forward-slash paths; compare them in the host's native form there and exactly elsewhere.
const gitHostPath = (path) => process.platform === 'win32' ? win32.normalize(path) : path;

export function integrationGitDir(root, git) {
  const paths = git(gitPaths).trimEnd().split('\n').map(gitHostPath);
  const gitDir = join(root, '.git');
  if (!isDeepStrictEqual(paths, [root, gitDir, gitDir]) || realpathSync.native(gitDir) !== gitDir) {
    throw new Error('unverified Git integration root');
  }
  return gitDir;
}

export function checkedJobCheckout(root, card, git) {
  const gitDir = integrationGitDir(root, git);
  // Only this job's record is resolved on disk, so a sibling's missing folder cannot fail its check.
  const matches = readWorktreeRecords(git).filter(({ branch }) => branch === `job/${card}`);
  if (matches.length !== 1) throw new Error('job worktree inventory is ambiguous');
  const worktree = gitHostPath(matches[0].path);
  if (worktree === root || !managedPath(worktree) || realpathSync.native(worktree) !== worktree) throw new Error('noncanonical worktree');
  const [top, admin, common, ...extra] = git(['-C', worktree, ...gitPaths]).trimEnd().split('\n').map(gitHostPath);
  if (extra.length || top !== worktree || common !== gitDir || admin === common || !isAbsolute(admin)
      || realpathSync.native(admin) !== admin) throw new Error('unverified linked worktree');
  return { worktree, admin };
}

export const DELIVERY_PROCESS_EXITED = 'FABRAIK_DELIVERY_PROCESS_EXITED';
const DELIVERY_PROCESS_GONE = 'Delivery stopped: the delivery process is no longer live.';

// The start time distinguishes a reused PID: Linux reads /proc, where a zombie cannot own a delivery, and Windows reads
// Get-Process, whose empty answer means the process has gone.
export function deliveryProcessStart(pid, platform = process.platform, exec = execFileSync) {
  if (platform === 'win32') {
    const start = String(exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id $env:FABRAIK_DELIVERY_PID).StartTime.ToUniversalTime().Ticks'], {
      encoding: 'utf8', windowsHide: true, env: { ...process.env, FABRAIK_DELIVERY_PID: String(pid) },
    })).trim();
    if (!/^\d+$/.test(start)) throw new Error(DELIVERY_PROCESS_GONE);
    return start;
  }
  const line = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const fields = line.slice(line.lastIndexOf(')') + 2).split(' ');
  const start = fields[19];
  if (!/^\d+$/.test(start)) throw new Error(DELIVERY_PROCESS_GONE);
  if (fields[0] === 'Z' || fields[0] === 'X') {
    throw Object.assign(new Error(DELIVERY_PROCESS_GONE), { code: DELIVERY_PROCESS_EXITED });
  }
  return start;
}
