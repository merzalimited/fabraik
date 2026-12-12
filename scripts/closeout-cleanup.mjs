#!/usr/bin/env node
// closeout-cleanup.mjs — sweeps one card's job: classes it from the card, its merged pull requests and fetched main,
// and only when the job is finished stops processes still running from its run folders and removes its containers,
// run folders, named scratch, worktree, the empty folder Codex made around the worktree and the branch, each only when
// every check passes; an open card's job is left untouched, an unmerged or unclassifiable one held; with --check, reads whether anything uses a path and removes nothing;
// with <issue> --helpers, mid-job, removes only the card's helper worktrees and branches whose work its job branch holds;
// with --sweep, sweeps every job, with the
// entries the temporary folder names for it and the worktrees registered there, Codex outer folder and, at a home root,
// coordinated project on the machine, first ending, on Linux, each finished job's recorded
// merge watch, webhook forward and delivery hold and clearing the watch record and its recorded hook. Run the verifier checkout's copy, never
// the job worktree's:
//   node scripts/closeout-cleanup.mjs <issue> [--scratch <absolute path>]...
//   node scripts/closeout-cleanup.mjs <issue> --helpers
//   node scripts/closeout-cleanup.mjs --check <absolute path> [--check <absolute path>]...
//   node scripts/closeout-cleanup.mjs --sweep
// The worktree is the one git registers for job/<issue>. Prints the card's sweep line,
// then one line per target removed, retained with its reason, or absent, each indented beneath it, then the sweep's
// summary and complete or incomplete lines; --sweep prints the background process lines, a card's line for each job and a line for each outer folder
// it acts on or holds, then the summary. --check prints one line per path, unused, in use, unverifiable or absent.
// --helpers prints one line per helper target removed, retained or absent and the summary line.
// Exit 0 when it removed something and retained nothing (--check: every path unused or absent; --sweep: nothing held or
// left); 3 when there was nothing to do, or the tracker is not GitHub or the issue not a number; 4 when it retained
// something (--sweep: or left a background process or watch record it could not attribute or end; --check: any path in
// use or unverifiable); 1 when git is unavailable or the worktree list or branch could not be read, having done nothing;
// 2 on a bad argument, before any external call.

import { homedir } from 'node:os';
import * as boardConfig from './lib/board-config.mjs';
import { checkPaths, jobSeams, parseCleanupArgs, retireJobHelpers, runCommand, sweepJob, sweepJobs, sweepReport } from './lib/closeout-cleanup.mjs';
import { trackerOf } from './lib/tracker.mjs';

const USAGE =
  'usage: node scripts/closeout-cleanup.mjs <issue> [--scratch <absolute path>]...';
const CHECK_USAGE = 'usage: node scripts/closeout-cleanup.mjs --check <absolute path> [--check <absolute path>]...';
const HELPERS_USAGE = 'usage: node scripts/closeout-cleanup.mjs <issue> --helpers';

// Prints a result's lines, a sweep's framed, and returns its exit code.
function printed(result, output) {
  const lines = 'sweep' in result ? sweepReport(result) : result.lines;
  for (const line of lines) {
    if (result.exitCode === 1) output.error(line);
    else output.log(line);
  }
  return result.exitCode;
}

/** @returns {number | Promise<number>} */
export function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  const request = parseCleanupArgs(args);
  if (request.error) {
    output.error(`closeout-cleanup: ${request.error}`);
    output.error(args.includes('--helpers') ? HELPERS_USAGE : args.includes('--check') ? CHECK_USAGE : USAGE);
    return 2;
  }
  const run = dependencies.run ?? runCommand;
  const platform = dependencies.platform ?? process.platform;
  const pid = dependencies.pid ?? process.pid;
  const home = dependencies.home ?? homedir();
  if (request.check) return printed(checkPaths(request.check, { run, platform, pid, home }), output);
  const operate = (work) => {
    const seams = jobSeams({ ...dependencies, run, platform, pid, home });
    if (!seams) {
      output.error('closeout-cleanup: git is not available');
      return 1;
    }
    return work(seams).then((result) => printed(result, output));
  };
  if (request.helpers) return operate((seams) => retireJobHelpers(request, seams));
  const tracker = dependencies.tracker ?? trackerOf(boardConfig);
  if (tracker !== 'github' || (!request.sweep && !/^[1-9]\d*$/.test(/** @type {string} */ (request.issue)))) {
    output.log(`cleanup sweep: not applicable, the ${tracker} tracker's cards are not read by the sweep`);
    return 3;
  }
  return operate((seams) => (request.sweep ? sweepJobs(seams) : sweepJob(request, seams)));
}

if (import.meta.main) {
  process.exitCode = await main();
}
