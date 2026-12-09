# Delivery reservation

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the delivery reservation of step 4 of
[the pull request route](deliver.md#the-pull-request-route) for a coordinated Herdr job; a step number in it names a
step of that route.

**Reserve for the final rebase.** Only once the job's review is settled, every finding is closed and nothing waits on
the owner, since a held reservation keeps every other ready job from delivering, run `node scripts/merge-watch.mjs --hold-delivery`; a Claude Code job runs it as
`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --hold-delivery`, and every later merge-watch command here
takes the same pinned spelling. Start it in
Claude Code with a background Bash task and keep its task ID. In Codex, start it with unified execution,
`tty: true` and `yield_time_ms: 1000`, then keep the yielded holder session ID. A job that learns while its holder is
still queued that it is no longer ready, a new finding, the marker or an owner question, ends that holder as
**Release the reservation** says.

Before readiness, [retire a finished delivery receipt](herdr-recovery.md) as the receipt checks there describe.

Run `node scripts/merge-watch.mjs --delivery-ready <seconds>` (pinned for Claude Code) as a local readiness wait for that same holder.
Use 590 seconds unless the next active communication or observation deadline requires a shorter whole-second
budget. This leaves up to ten seconds to deliver the result within Claude Code's 600-second Bash limit.
In Claude Code, await it in foreground Bash. In Codex, resume a yielded readiness call with `write_stdin` on
that readiness session, bounded by the active deadline. Continue on exit 0. On exit 75, report the waiting
reason at the check-in and wait again on the same holder. On exit 1, follow
[stopped delivery](herdr-recovery.md) before proceeding.

**Push-only turn.** A Claude Code job that armed since it last held, and whose external review add-on needs an
attempt on its head that it has not settled, takes this turn instead of the final rebase once its local review is
settled, every known finding is closed, except an external finding the `greptile` skill closes only once its fix is
pushed, which this turn publishes and which counts as closed for its reservation and recheck, and nothing waits on
the owner. It reserves and takes readiness and the recheck as **Final rebase** in [deliver.md](deliver.md) says, does not rebase, pushes its
local head with `git push --force-with-lease origin job/<issue>` unless GitHub already shows it, replaces the draft's
body and attaches its screenshots again as **Final rebase** in [deliver.md](deliver.md) says, and ends its holder as **Release the reservation**
says without arming, the pull request still a draft. It then requests the attempt as the `greptile` skill says and,
once the attempt settles, reserves again for the final rebase. If the push, the body update or an attachment fails,
it still ends its holder without arming: where the push succeeded, it finishes the draft update and requests the
attempt outside the turn; where the push failed, it settles the cause and gets the attempt as step 1 of [the merge
route](herdr-job.md#the-merge-route) says for a job that has not armed since it last held.

**Verify the pull request.** Use literal values for the pull request number `<pr>` and full checked Git object ID
`<head>`. While holding the reservation, use `node scripts/merge-watch.mjs --delivery-pr <pr> <head>` (pinned for Claude Code) to verify
the draft and show **Open**. A Herdr job uses this command again after its pinned merge, including after a branch
cleanup error. Use the observed GitHub state to decide whether to close out. Codex uses its checked pull
request route through confirmation.

**Watch a Claude Code Herdr merge.** After Ready, follow [Run before merge](merge-on-evidence.md#run-before-merge)
for a declared check. Arm with
`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-pr <pr> <head> --arm`. It writes the receipt and refuses queued auto-merge.
Start `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" <pr> --held-delivery` in background Bash. Keep its task
ID and await its native completion notification. Keep the reservation while idle. For questions or repairs, see **Release while waiting**.
The watch exits 0 with `required checks passed on <head>` when every required check passes or skips on that head,
and 1 on a failed check, moved head or closed pull request. After exit 0 and any declared check's clear
`--before-merge` verdict, run the pinned merge. Confirm with
`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-pr <pr> <head>`, which shows **Merged** only on
GitHub's merged state.

**Release the reservation.** After delivery settles, or before handing off or stopping, end the runtime's
holder. In Claude Code, to stop an active watch, use `TaskStop` on its task ID and await its final cleanup
before ending the holder separately with `TaskStop`. In Codex, send Ctrl+C with `write_stdin` to the holder's
terminal session. If the job stops while GitHub still has its merge queued, the next delivery follows
[stopped delivery](herdr-recovery.md).

**Release while waiting.** A coordinated job holding the reservation releases it before it asks the owner anything
and, on a new finding or a failed required check, before it starts the repair, so the next queued job delivers
meanwhile. Before it releases, where it has an open pull request, GitHub must show it as a draft with no auto-merge
request, on the head it armed where it armed one since it last held, because the next job's reservation stops on a
ready pull request or a moved head; a job with no pull request ends its holder directly. It runs `gh pr ready <pr>
--undo` first where the pull request is ready, and where GitHub shows another head while the pull request is still
ready, it first arms that head with `--delivery-pr <pr> <head GitHub shows> --arm`, pinned for Claude Code, which
replaces its own receipt. Where the pull request is already a draft on another head, it keeps the reservation through
the wait or repair and arms the new head itself, since no other job can settle a receipt that names another head.
An armed Claude Code job may edit the Ready body only to publish the declared same-head settlement while holding.
Pushes and draft-body edits wait for its next reservation. Repair and review stay local until **Final rebase** in [deliver.md](deliver.md)
or **Push-only turn**. Otherwise it releases
as **Release the reservation** says and waits until the holder has ended. Once the answer arrives, or the repair is
done and its review settled with every finding closed, it reserves again as **Reserve for the final rebase** says and
takes the **Final rebase** in [deliver.md](deliver.md) with its open draft rather than opening another. A stop for a job waiting for a machine it
can start itself keeps the reservation and the pull request ready, as **Merge watch results** in [deliver.md](deliver.md) says.
