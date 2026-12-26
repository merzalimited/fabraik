# Recover stopped delivery

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds a coordinated Herdr job's stopped-delivery recovery under
[Delivery in the job](herdr-job.md#delivery-in-the-job), when a
[merged job's running place](#a-merged-jobs-running-place) frees, and how to
[read a held sweep line](#read-a-held-sweep-line).

The job row shows the waiting or stopped reason. Follow the case it names.

Before publishing readiness, the next holder settles any previous delivery receipt. It archives the receipt only
after GitHub confirms the exact pull request on its recorded head is merged or closed, the watch record is absent
and the previous holder is proved to have exited. It prints the archive path. A queued open pull request still waits
for GitHub to settle. An exact open draft with no auto-merge can still recover once the watch record is absent and
the previous holder has exited. Other open states, a live holder or unsafe or unverified state stop readiness.

- **GitHub still has the prior pull request queued.** Keep the same reservation task and continue the local
  readiness wait at the next check-in. The task resumes delivery automatically after it confirms settlement.
  When the earlier job needs a runner, follow that repository's runner instructions to unblock the same request.
- **A previous merge watch still needs cleanup.** If the earlier watch is live, let it finish its own cleanup.
  If the reason persists after it ends, run `node scripts/merge-watch.mjs <number>` from the original job in the
  same verified repository and watch-state context. If it names a hook it cannot prove it owns, the owner confirms
  the old forwarder is stopped and that the named hook has been removed through an authorized GitHub operation
  before rerunning the command. After verified cleanup, retry the waiting job's original reservation and
  readiness steps.
- **GitHub or the watch state cannot verify the recorded target.** Keep delivery stopped until the original job
  verifies its exact repository, pull request, head and watch-state context. The original job can use its guarded
  return-to-draft route to settle its own request and confirm it is no longer queued. After verification,
  retry the waiting job's reservation and readiness steps. Before publishing again, the original job needs
  fresh readiness and current delivery checks.

A Claude Code or Codex job holds a workflow version and runs from its snapshot, as [Guard and capability
activation](../../shared-files/SKILL.md#guard-and-capability-activation) says. Its recovery differs in order and spelling:

1. Resume the job through the coordinator. Resume keeps the recorded workflow version, repairs that version's
   snapshot and prints each path it wrote. A shared contract that has moved on since is named in the job's resume
   notice, and delivery stays stopped until the cleanup in step 3 ends. Where Codex hook definitions changed, the owner
   trusts them in `/hooks` first.
2. While the pull request is still open, the job withdraws it with `gh pr ready <number> --undo`. A queued Codex pull
   request is withdrawn with
   `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --queue-withdraw <number> <head> <entry-id>`.
3. It runs `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" <number>` until no watcher record is retained.
   That one-argument run only clears a retained watcher record and opens no new watch, whether or not a contract has
   moved.
4. Only then are the job's records removed and a new job started.

Take the owner route instead only when the job's commit cannot be read, when the Codex hook preflight still refuses
after the owner reviewed the definitions in `/hooks`, or when he declines to trust them:

1. Confirm the exact repository and the job's original watch-state directory, which the stopped-delivery message
   prints as the directory the record was read from. Where it cannot be established, hold and report.
2. On GitHub, remove the pull request from the merge queue if it is queued, convert it to draft, turn off auto-merge and
   remove the named forwarding hook.
3. Wait for the old watch to end.
4. From the root checkout, with `XDG_STATE_HOME` set so that directory is the state directory, run
   `node scripts/merge-watch.mjs <number>`.
5. Confirm the original record file is absent before removing the predecessor.

A pinned Claude Code job checks itself: an accidentally replaced frozen copy is caught only at the next start or resume,
where it is repaired. Callers without a pinned job keep the bullets above.

## A merged job's running place

A job's running place frees at its merge, without cleanup or card closure. At the cap, `start` frees the place of each
job whose exact pull request merged in its current run, one at a time until fewer places than the cap are taken. Where
it then refuses, it adds `Card <N> keeps its place: its merge could not be verified: <reason>.` for each job whose merge
it could not verify. A job's current run starts at the later of its terminal's `created_ms` and its `fabraik.continued`
label, which `start` writes when it continues a stopped job.

These limits affect the count only; nothing is stopped or removed:

- The run start uses this machine's clock and the merge uses GitHub's, so a difference between them can misjudge a merge
  that falls that close to the run's start.
- A message the workflow does not document, typed into a job after its merge, records no continuation, so the earlier
  merge can free its place while it works.
- An owner's answer continues the current run and starts no new one. A job that does new work on such an answer after
  its merge takes no place.
- A job that `start` continues after its merge, for example to finish closeout, keeps its place until it ends.

## Read a held sweep line

The cleanup sweep prints a hold as `<item>: held: <reason>; clears when <condition>`, or as `not swept: <reason>; clears
when <condition>` for a whole project. The reason is the exact cause and the condition is what ends that hold. The next
sweep checks again, and removes the target only when every other check passes too. A hold on one job leaves the sweep free
to clean the others.

- **The condition names a setting, file, folder, tab, terminal or process.** That item blocks the cleanup. The condition
  approves no change to it: act on it only where another rule lets you, and otherwise report the line.
- **The condition names a check the sweep must complete.** The reason says what failed. Report it, and let the next sweep
  retry.
- **The condition points to a job's `sweep #<N>` lines.** Those lines say why each target was kept.
- **The line has no condition.** A line about a leftover folder that belongs to no job names the folder and the cause but
  no condition. A line that says why one target was retained names what blocks it.

A line that holds a control, formatting or line-separator character prints it as `\u{<hex>}` and doubles each backslash,
so one hold stays on one line. A Git setting's value is never printed.

**The accepted exception.** Cleanup pauses for the whole project when the sweep cannot tell whose terminal it is, when
Herdr returns any local terminal record damaged, even one in a known job's tab, and when a job's folder is replaced,
moved or deleted while the sweep runs. The next sweep starts afresh.

These limits also keep targets in place:

- A folder that holds only the workflow's marker names no owner. While any project or job has unverified cleanup targets,
  an ordinary Home sweep keeps every such folder. They are empty marker folders, never a job.
- A finished job whose original checkout witness is missing or conflicts stays held.

## Retry an evicted entry

A job on [the native queue route](herdr-job.md#deliver-through-the-native-merge-queue) follows this section once
GitHub's queue and pull request timeline confirm that its entry was evicted.

Fetch `main` first. Resubmit the same reviewed commit, with no fresh review and no pass spent under the **Repair
stop** in [repair-stop.md](repair-stop.md), only when all of these hold:

- GitHub's records tie this eviction to a failed required check on this entry's merge group commit, and show that an
  unrelated flake or runner timeout caused the failure, such as a lost runner or the same failure on a run without
  that group's changes. Test output alone is no proof.
- The pull request is open and ready on its reviewed head, GitHub reports no conflict with `main`, and no code edit,
  test change or rebase is needed.
- The [route verdict](herdr-job.md#choose-the-delivery-route) prints `queue`.
- Any security verdict still stands on this fetch, as [Security review](review-routes.md#security-review) says.
- The worklog holds fewer than two such retries for the pull request, whatever its head was.

Before submitting, record the retry's number with the failed run's link and cause in the worklog. Then take steps 3
to 5 of the native queue route, where the new entry ID, admission receipt and submission time replace the earlier
ones. A recorded retry counts as spent once GitHub may have received it. One with no recorded entry ID is first settled
from GitHub's queue and timeline.

A retry with a code edit, a test change or a rebase returns the pull request to draft and starts again at step 1 of
the native queue route. It settles fresh review, counted as the **Repair stop** says, and checks, even where a rebase
would otherwise carry the review.

An unproved cause is no flake: hold and diagnose it. Once two such retries are spent, submit that commit no more, so
that a persistent failure does not loop, and ask the owner through the native question menu to choose a repair or
parking the card, naming each failed run and its cause.
