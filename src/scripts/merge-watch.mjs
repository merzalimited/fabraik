#!/usr/bin/env node
// merge-watch.mjs — waits on GitHub events (one short-lived forwarding webhook, one stall deadline) for one pull request to merge or stop, or, with `--draft`, for an
// origin-owned pull request to open on one job branch.
// With a pull request number: exit 0 only when merged; 1 when closed, a required check failed, the merge is blocked,
// the required set is unknown, a pull request state, check, workflow run or job reply is unreadable, no workflow run
// on the head commit has been unfinished for 10 minutes while a required check has not reported, a test job has
// waited 15 minutes for a runner, or `gh` failed.
// With `--draft job/<issue>`: exit 0 once exactly one origin-owned pull request is open on that branch, printing its
// number; 1 for foreign or unreadable provenance, multiple pull requests, or a failed read.
// Herdr delivery also supports --hold-delivery, --delivery-ready, --delivery-pr and --held-delivery; a held delivery's
// watch exits 0 once the pull request is open at its armed head with every required check passed or skipped.
// --delivery-route is read-only and exits 0 only after printing queue or reserved; it prints hold, with its fixed reason on
// the error stream, when the route cannot be confirmed.
// Native queue submit, status and withdrawal exit 0 on confirmation. Exit 74 means unknown, 75 means pending,
// and 3 means the Herdr add-on is off.
// A coordinated job's run from its workflow version, FABRAIK_WORKFLOW_ROOT, exits 1 before any dispatch unless that
// version verifies, drift included except for the one-argument cleanup `<pull-request-number>` and a Codex job's queue
// status and withdrawal. That cleanup only clears a retained watch record and opens no watch, drifted or not: exit 0 once
// it cleared one, 1 when none was found.
// Exit 2 on a bad argument, before any external read. The reason is always the last line of output.
// A pull request watch reads through the probe-free `startGh`, awaiting each read so timers and other processes keep
// running meanwhile; a `gh` failure, or a stop during a read, makes no further read.
// With `--checks <pull-request-number> <full-head> <ready> <deadline>`, both times UTC `YYYY-MM-DDTHH:MM:SSZ` and the deadline at most 45 minutes after Ready, it only reads, from the explicit github.com repository the worktree's `origin` names and any `GH_REPO` set agrees with, and exits 0 once every required check, the set read again at the end, passed or was skipped on the same open, ready head based on the default branch, counting a failed or cancelled check that a newer unfinished run of its workflow will report again as pending; 1 on any other failed or cancelled required check, a moved head, another base, a draft or closed pull request, an origin that is not that repository, a default branch that is not one plain branch name, a base requiring no checks, an unnamed required rule, either stall stop once a fresh required set still names what blocks it, or no required check listed and no job of an unfinished run started 10 minutes after Ready; 74 when the origin lookup or `gh` fails or a reply is unreadable; 75 once the deadline passes, no read starting after it. Its stall clocks are its own, so the caller keeps one run alive to its exit.
// Run: node scripts/merge-watch.mjs <pull-request-number>
//      node scripts/merge-watch.mjs --draft job/<issue>
//      node scripts/merge-watch.mjs --checks <pull-request-number> <full-head> <ready> <deadline>

import { execFileSync } from 'node:child_process';
import { gitEnvironment } from './lib/factory-sync.mjs';
import { recordJobEvent } from './lib/job-history.mjs';
import { treeSettings } from './lib/runtimes.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { runGh, startGh } from './lib/gh-exec.mjs';
import { homeProjectUse, jobHome, readJobPolicy } from './lib/home-project.mjs';
import { CHECKS_LIMIT_MS, clearRetainedWatch, openEventRoute, queueNodeId, spawnTree, watchChecks, watchDraft, watchMerge } from './lib/merge-watch.mjs';
import { queueRecoveryMode, terminalJobRuntime, verifyJobPin, watchDriftAllowed } from './lib/workflow-pin.mjs';

const USAGE = 'usage: node scripts/merge-watch.mjs <pull-request-number> | --draft job/<issue>';
const ROUTE_USAGE = 'usage: node scripts/merge-watch.mjs --delivery-route';
const CHECKS_USAGE = 'usage: node scripts/merge-watch.mjs --checks <pull-request-number> <full-head> <ready> <deadline>, each time UTC YYYY-MM-DDTHH:MM:SSZ';
const positiveInteger = (value) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));

function deliveryForm(args) {
  const [command, target, head, arm, receipt] = args;
  if (positiveInteger(target) && /^[a-f0-9]{40}$/.test(head)) {
    const pr = Number(target);
    const entryId = queueNodeId(arm) ? arm : undefined;
    const admissionReceipt = /^[a-f0-9]{64}$/.test(receipt) ? receipt : undefined;
    if (command === '--queue-submit' && args.length === 3) return { mode: /** @type {const} */ ('queue-submit'), pr, head };
    if (command === '--queue-status' && (args.length === 3
      || (entryId !== undefined && (args.length === 4 || (args.length === 5 && admissionReceipt !== undefined))))) {
      return { mode: /** @type {const} */ ('queue-status'), pr, head, entryId, admissionReceipt };
    }
    if (command === '--queue-withdraw' && args.length === 4 && entryId !== undefined) {
      return { mode: /** @type {const} */ ('queue-withdraw'), pr, head, entryId };
    }
  }
  if (command === '--hold-delivery' && args.length === 1) return { mode: /** @type {const} */ ('hold') };
  if (command === '--delivery-route' && args.length === 1) return { mode: /** @type {const} */ ('route') };
  if (command === '--delivery-ready' && args.length === 2 && positiveInteger(target) && Number(target) <= 590) {
    return { mode: /** @type {const} */ ('ready'), seconds: Number(target) };
  }
  if (command === '--delivery-pr' && positiveInteger(target) && /^[a-f0-9]{40}$/.test(head)
    && (args.length === 3 || (args.length === 4 && arm === '--arm'))) {
    return { mode: /** @type {const} */ ('pr'), pr: Number(target), head, arm: arm === '--arm' };
  }
  if (positiveInteger(command) && args.length === 2 && target === '--held-delivery') {
    return { mode: /** @type {const} */ ('watch'), pr: Number(command) };
  }
  return undefined;
}

// `--checks <pull-request-number> <full-head> <ready> <deadline>`, with both times as milliseconds, or undefined when malformed.
function checksForm(args) {
  const [command, pr, head, ...times] = args;
  if (args.length !== 5 || command !== '--checks' || !/^[1-9]\d*$/.test(pr) || !/^[0-9a-f]{40}$/.test(head)) return undefined;
  const [ready, deadline] = times.map((time) => {
    const ms = Date.parse(time);
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(time) && Number.isFinite(ms) && new Date(ms).toISOString() === time.replace('Z', '.000Z') ? ms : undefined;
  });
  return ready === undefined || deadline === undefined ? undefined : { pr, head, ready, deadline };
}

// job/<N>
const isJobBranch = (head) => head.startsWith('job/') && positiveInteger(head.slice(4));

// Records the job history of a pull request the checked-out job owns: its head is that job's branch, in this repository.
// The recorder says nothing when job history is off or the checkout is on no job branch, and never changes the watch's
// output or exit.
/** @param {string} pr @param {{ cwd: string, env?: NodeJS.ProcessEnv }} history */
function historyRecorder(pr, { cwd, env }) {
  return (event, { headRefName, isCrossRepository }) => {
    if (isCrossRepository !== false) return;
    let ref;
    try {
      ref = execFileSync('git', ['-C', cwd, 'symbolic-ref', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment(), stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return;
    }
    if (headRefName !== ref.slice('refs/heads/'.length)) return;
    recordJobEvent(event, { root: cwd, pr: Number(pr) }, { env });
  };
}

// Opens the event route, watches the pull request on it and closes it on every way out, `untilSignal` included, whose
// promise resolves with a signal name or a delivery stop message; once stopped, the watch's next read is refused, so a
// read in flight at the stop is its last. Prints the gh call count on the error stream, then the reason.
async function watchPullRequest(pr, { output, ghExec, now, openRoute, untilSignal,
  stateDir = /** @type {string | undefined} */ (undefined),
  history = /** @type {{ cwd: string, env?: NodeJS.ProcessEnv } | undefined} */ (undefined),
  coordinated = /** @type {import('./lib/merge-watch.mjs').CoordinatedWatch | undefined} */ (undefined),
}) {
  const ghEnv = coordinated && { ...process.env, GH_HOST: 'github.com', GH_REPO: `github.com/${coordinated.repo}` };
  const counts = { start: 0, events: 0, deadlines: 0, stop: 0 };
  /** @type {keyof typeof counts} */
  let phase = 'start';
  const countedGh = (ghArgs) => {
    counts[phase] += 1;
    return ghEnv ? ghExec(ghArgs, ghEnv) : ghExec(ghArgs);
  };
  // The `gh webhook forward` invocation is spawned rather than run through `ghExec`, and counts the same.
  const countedForwarder = (forwardArgs, events) => {
    counts[phase] += 1;
    return spawnTree(forwardArgs, events, process.platform, ghEnv);
  };
  let signal;
  const stopped = untilSignal().then((reason) => {
    signal = reason;
    return { exitCode: 1, reason: coordinated ? reason : `stopped by ${reason}` };
  });
  let result;
  let route;
  try {
    route = await (openRoute ?? (() => openEventRoute({ ghExec: countedGh, spawnForwarder: countedForwarder, coordinated, stateDir })))();
  } catch (err) {
    result = { exitCode: 1, reason: err instanceof Error ? err.message : String(err) };
  }
  if (route) {
    const nextWake = async (wait) => {
      const next = await route.nextWake(wait);
      if (phase !== 'stop' && next.wake !== 'ended') phase = next.wake === 'event' ? 'events' : 'deadlines';
      return next;
    };
    try {
      const watchRead = (ghArgs) => signal !== undefined ? Promise.reject(new Error('the merge watch has stopped')) : countedGh(ghArgs);
      result = signal !== undefined ? await stopped : await Promise.race([stopped, watchMerge({ pr, ghExec: watchRead, now, nextWake, coordinated, record: history && historyRecorder(pr, history) })]);
    } finally {
      phase = 'stop';
      try {
        await route.close();
      } catch (err) {
        result = { exitCode: 1, reason: err instanceof Error ? err.message : String(err) };
      }
    }
  }
  const total = counts.start + counts.events + counts.deadlines + counts.stop;
  output.error(`merge watch made ${total} gh calls: ${counts.start} to start, ${counts.events} after events, ${counts.deadlines} at deadlines, ${counts.stop} to stop`);
  output.log(result.reason);
  return result.exitCode;
}

export async function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  const ghExec = dependencies.ghExec ?? runGh;
  // The pull request watch's own read, which must not block the process while GitHub answers.
  const ghRead = dependencies.ghRead ?? dependencies.ghExec ?? startGh;
  if (args.length === 1 && /^[1-9]\d*$/.test(args[0])) {
    return watchPullRequest(args[0], {
      output,
      ghExec: ghRead,
      now: dependencies.now ?? Date.now,
      openRoute: dependencies.openRoute,
      untilSignal: dependencies.untilSignal ?? (() => new Promise(() => {})),
      history: { cwd: dependencies.cwd ?? process.cwd(), env: dependencies.env },
    });
  }
  if (args.length === 2 && args[0] === '--draft' && isJobBranch(args[1])) {
    const { exitCode, reason } = await watchDraft({
      head: args[1],
      gitExec: dependencies.gitExec ?? ((gitArgs) => execFileSync('git', gitArgs, { encoding: 'utf8', stdio: 'pipe' })),
      ghExec,
      sleep: dependencies.sleep ?? delay,
    });
    output.log(reason);
    return exitCode;
  }
  if (args[0] === '--checks') {
    const form = checksForm(args);
    if (!form) {
      output.error(CHECKS_USAGE);
      return 2;
    }
    const now = dependencies.now ?? Date.now;
    if (form.ready > now()) {
      output.error(`the Ready time must not be in the future: ${args[3]}`);
      return 2;
    }
    if (form.deadline - form.ready > CHECKS_LIMIT_MS) {
      output.error(`the deadline must be at most 45 minutes after Ready: ${args[4]}`);
      return 2;
    }
    const { exitCode, reason } = await watchChecks({
      ...form,
      gitEnv: dependencies.gitEnv ?? (() => gitEnvironment(15_000)),
      gitExec: dependencies.gitExec ?? ((gitArgs, env) => execFileSync('git', gitArgs, { env, encoding: 'utf8', stdio: 'pipe', timeout: 15_000 })),
      ghExec,
      ghRead,
      env: dependencies.env ?? process.env,
      now,
      sleep: dependencies.sleep ?? delay,
    });
    output.log(reason);
    return exitCode;
  }
  const delivery = deliveryForm(args);
  if (delivery) {
    // The route form prints only its verdict line, so its unavailability is a hold with a fixed sentence.
    const routeUnavailable = () => routeHold(output, 'Herdr delivery is unavailable in this checkout.');
    try {
      const cwd = dependencies.cwd ?? process.cwd();
      const answer = homeProjectUse({ home: jobHome(cwd), find: { job: cwd } });
      // A home job's policy is its home's fetched main. Otherwise, a job its home refuses deliberately included, it is the
      // checkout's own, whose settings may add a key this pinned copy does not know; the pull request's own required check
      // judges it.
      if (!(answer.use === 'usable' ? readJobPolicy({ cwd, home: answer.home }) : treeSettings(cwd, { admitUnknownKeys: true })).herdr) {
        if (delivery.mode === 'route') return routeUnavailable();
        output.log('Herdr delivery is unavailable: the Herdr add-on is off.');
        return 3;
      }
      const optional = new URL('./lib/coordinator.mjs', import.meta.url);
      const coordinator = await import('./lib/coordinator.mjs').catch((error) => {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && error.url === optional.href) {
          throw new Error('Herdr delivery is unavailable: install the Herdr add-on files, then retry.');
        }
        throw error;
      });
      return await coordinator.runDelivery(delivery, { ...dependencies, output, ghExec, ghRead, watch: dependencies.watch ?? watchPullRequest });
    } catch (error) {
      if (delivery.mode === 'route') return routeUnavailable();
      output.log(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }
  if (args[0] === '--delivery-route') {
    output.error(ROUTE_USAGE);
    return 2;
  }
  const queueUsage = {
    '--queue-submit': '',
    '--queue-status': ' [<entry-id> [<admission-receipt>]]',
    '--queue-withdraw': ' <entry-id>',
  };
  output.error(Object.hasOwn(queueUsage, args[0])
    ? `usage: node scripts/merge-watch.mjs ${args[0]} <pull-request-number> <full-head>${queueUsage[args[0]]}` : USAGE);
  return 2;
}

// SIGINT, SIGTERM and SIGHUP stop a pull request watch or delivery hold through its cleanup; the draft wait keeps their default.
const untilSignal = () => new Promise((resolveSignal) => {
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, () => resolveSignal(name));
});

const messageOf = (error) => error instanceof Error ? error.message : String(error);

// The delivery route's hold: its fixed sentence on the error stream and the one verdict line, never a caught refusal.
function routeHold(output, sentence) {
  output.error(sentence);
  output.log('hold');
  return 1;
}

// A pinned run's standing: `{ refusal }` with the cause its workflow version fails to verify for, or `{ cleanupOnly }`, true
// for the one-argument cleanup; an unpinned run gets `{}`. That cleanup and a Codex job's queue status and withdrawal verify
// with drift allowed. Herdr's record of the terminal tells the job's runtime, never CODEX_THREAD_ID alone, and where it does
// not, no shared contract is compared, as whose apply is unknown, and every form but the cleanup is refused; the delivery
// decides again from that record and the job's binding.
function pinStanding(args) {
  if (process.env.FABRAIK_COORDINATED_JOB !== '1' || !process.env.FABRAIK_WORKFLOW_ROOT) return {};
  const cleanupOnly = watchDriftAllowed(args);
  try {
    const runtime = terminalJobRuntime({ env: process.env, cwd: process.cwd() });
    const driftAllowed = cleanupOnly || (runtime === 'codex' && queueRecoveryMode(deliveryForm(args)?.mode));
    verifyJobPin({ env: process.env, cwd: process.cwd(), drift: !driftAllowed && runtime !== undefined, runtime });
    // Only after the pin verifies, so that a damaged pin keeps its own cause.
    if (runtime === undefined && !cleanupOnly) {
      return { refusal: "Herdr's live record of this terminal does not show whether the job runs Codex or Claude Code" };
    }
  } catch (error) {
    return { refusal: messageOf(error) };
  }
  return { cleanupOnly };
}

// Clears the retained watch record a coordinated job's one-argument run is for, opening no new watch.
async function clearPinnedWatch() {
  try {
    if (!await clearRetainedWatch({ ghExec: runGh })) {
      console.log('a coordinated job\'s one-argument run only clears a retained watch record, and none was found');
      return 1;
    }
  } catch (error) {
    console.log(messageOf(error));
    return 1;
  }
  console.log('the retained watch record was cleared; a coordinated job\'s one-argument run opens no new watch');
  return 0;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const routeForm = args[0] === '--delivery-route';
  const { refusal, cleanupOnly } = routeForm && args.length !== 1 || args[0] === '--checks' && !checksForm(args) ? {} : pinStanding(args);
  if (refusal !== undefined && routeForm) {
    process.exitCode = routeHold(console, 'The live job or its origin repository could not be verified.');
  } else if (refusal !== undefined) {
    console.log(`merge watch refused: ${refusal}`);
    process.exitCode = 1;
  } else {
    process.exitCode = cleanupOnly ? await clearPinnedWatch() : await main(args, { untilSignal });
  }
}
