# Herdr job

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds what a coordinated Herdr job does; the
[Herdr coordinator reference](herdr-lead.md) holds the coordinator it reports to.

## Owner questions

Use `AskUserQuestion` in Claude Code, `request_user_input` in Codex or `ask_question` in Antigravity, including when asking from the Coordinator.
State the context in the question so it stands alone. A verified coordinated session's hook makes the native question
available in the Fabraik Queue **Inbox**, where the owner picks an offered option or types an answer. Codex may
report `working` during that wait. With no queue answer in flight and the native prompt visible, the owner can
answer in the original tab. For relaying or typing into a job, follow [the Coordinator's answer
procedure](herdr-lead.md#coordinator).

Each owner decision has one menu, the job's own. In Herdr that menu replaces the message route **Coordinated
sessions** under "5. Build" gives an owner question. A job never sends a decision to the Coordinator as a message,
and the Coordinator never asks a job's decision in its own menu, since a second ask splits the owner's answers and
can block the Coordinator.

When a job's decision reaches the Coordinator, it reads that job as **A job that needs the owner** in
[herdr-lead.md](herdr-lead.md#coordinator) says. Where an ask waits, it reports it in chat with the card's number and
title, each question with its options and any recommendation, and the owner answers by that procedure. It redirects
only a live job whose screen shows no prompt and whose `waiting-menu` exits 1 ending `the relay allows typing into the job`:
`hc send <address> "Ask the owner directly through your native question tool, then wait for his answer: <question>."`
Any other result follows that procedure. A redirected job asks only where the decision is still unanswered and no
ask of its own waits, after following **Release while waiting** in [Deliver](deliver.md#delivery).

Worked examples, one per runtime:

- **Claude Code.** Card 12's job messages `Blue or green palette? I recommend blue.` `waiting-menu` shows no ask
  waits and none is in flight, so the Coordinator sends the redirect and opens no menu. The job asks in `AskUserQuestion`. The
  Coordinator reports card 12, its title, both options and the recommendation, and relays the owner's `blue` to that
  `askId` with `answer-menu`.
- **Codex.** The Coordinator redirects card 14's decision, but the job has already asked in `request_user_input`
  when the redirect arrives. The job keeps that one menu, the Coordinator reports it in chat, and the owner's Inbox
  pick returns to it.

A button or free text in an ordinary question only answers that question. Tool and plan authorizations use their
permission or plan prompts. The marker release follows [A Herdr job](owner-answer.md#a-herdr-job), which keeps
the owner's removal and the job's board recheck as the evidence for proceeding.

## Project root

When a coordinated job reaches [Update local main](../../closeout/references/update-local-main.md) during intake
or closeout, pin the fetched target in step 1, then go directly to the verifier selection in step 5. The job
remains live and may depend on the root's pinned workflow. The project's coordinator owns the root update.

## Delivery in the job

On the [pinned route](#the-merge-route), taken by a direct push or a `reserved` [verdict](#choose-the-delivery-route),
reserve delivery once the review is settled and before the final rebase,
as [Deliver](deliver.md#delivery) says. Jobs sharing a GitHub repository on that route deliver one at a time.
The reservation and merge watch run inside the job's one Herdr terminal. The job's Agents row shows
a green **Open** or purple **Merged** pull request icon with its state in words and a link to that pull request.
**Merged** requires GitHub confirmation for the exact pull request and head. After the job tab closes, find the
kept merge report in the Fabraik Queue Inbox.

### Recover stopped delivery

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

A Claude Code job holds a workflow version and runs from its snapshot, as [Guard and capability
activation](../../shared-files/SKILL.md#guard-and-capability-activation) says. Its recovery differs in order and spelling:

1. Resume the job through the coordinator. Resume keeps the recorded workflow version, repairs that version's
   snapshot and prints each path it wrote. A shared contract that has moved on since is named in the job's resume
   notice, and delivery stays stopped until the cleanup in step 3 ends.
2. While the pull request is still open, the job withdraws it with `gh pr ready <number> --undo`.
3. It runs `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" <number>` until no watcher record is retained.
   That one-argument run only clears a retained watcher record and opens no new watch, whether or not a contract has
   moved.
4. Only then are the job's records removed and a new job started.

Only when the job's commit cannot be read, take the owner route instead:

1. Confirm the exact repository and the job's original watch-state directory, which the stopped-delivery message
   prints as the directory the record was read from. Where it cannot be established, hold and report.
2. On GitHub, convert the pull request to draft, turn off auto-merge and remove the named forwarding hook.
3. Wait for the old watch to end.
4. From the root checkout, with `XDG_STATE_HOME` set so that directory is the state directory, run
   `node scripts/merge-watch.mjs <number>`.
5. Confirm the original record file is absent before removing the predecessor.

A pinned job checks itself: an accidentally replaced frozen copy is caught only at the next start or resume, where
it is repaired. Callers without a pinned job keep the bullets above.

### After the merge

Once `closeout` has finished, send `hc send <parent> "Card <N> merged."` to the coordinator. Read `<parent>`
from `hc get $HC_TERMINAL_ID --json`. A merged job stays live at its prompt, so that message frees its running
place. If Herdr refuses the send because the coordinator is blocked, end the turn with `Card <N> merged.`
as the last line of the reply. Forcing the send would type into the owner's question.

## Choose the delivery route

A coordinated Herdr job delivering a pull request runs `node scripts/merge-watch.mjs --delivery-route`, as
`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-route` in Claude Code. A direct push takes no
verdict and reserves. Only exit 0 with the one line `queue` or `reserved` is a verdict. Any other result stops
delivery while draft, releases a held reservation as **Release while waiting** in [Deliver](deliver.md#delivery)
says and reports the printed reason.

- `queue`: fetched `main` sets `deliveryLane` to `false` and GitHub confirms one native squash merge queue rule on
  `main`. Take [the native queue route](#deliver-through-the-native-merge-queue) without a reservation.
- `reserved`: GitHub confirms no merge queue rule on `main`. Take [the merge route](#the-merge-route).

An active queue without `deliveryLane` set to `false`, or one that does not squash, holds.

Run it once review is settled and nothing waits on the owner, and again after the final fetch and rebase while
draft, before `gh pr ready`; the later run governs. A `queue` job whose second run prints `reserved` leaves the
native route before publishing, reserves, takes the reserved final rebase and runs it a third time. A job holding
the reservation continues only on `reserved`.

## Deliver through the native merge queue

A coordinated Herdr job uses this route on a `queue` verdict from [Choose the delivery route](#choose-the-delivery-route).
Deliver through the job's reviewed pull request without a local reservation or held watch.
[GitHub merge queue rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)

1. Prepare the pull request through [Deliver](deliver.md#the-pull-request-route) steps 1 and 2 and step 3 through
   its draft review and evidence checks. Follow the marker verdict and owner wait in [the merge route](#the-merge-route)
   and use the native question menu on the job's runtime. For the final attempt, recheck the verdict, fetch `main`, rebase while draft and rerun the
   [route verdict](#choose-the-delivery-route); on `reserved`, leave this route there as that section says. Apply the review carry and receipt rules from the pinned route's step 1.
   Use the draft publication instructions under **Final rebase** in [Deliver](deliver.md#delivery) to publish the
   head, body and screenshots. Keep this turn outside the local reservation and settle any renewed review before Ready.
2. Confirm the open draft belongs to the job's branch in the verified origin, targets `main` and has no queue
   entry or auto-merge request. Require the same full lowercase 40-character commit ID on local `HEAD`, the pull
   request and the one `Reviewed commit:` line under `## Evidence` in both the saved write-up and published body.
   Take the repository's `before ready` step and revalidate any recorded skip. Recheck the card verdict and run
   `gh pr ready <number>`. Follow [Run before merge](merge-on-evidence.md#run-before-merge) where a declared
   check applies.
3. On either runtime use the required-check listing and deadlines in [Deliver a pull request](#deliver-a-pull-request)
   steps 2 and 3 without a reservation. Use the repository's runner instructions where they apply. Hold for a
   missing, failed, unreadable or unsettled required check. If the ready attempt needs a repair before enqueue,
   return the pull request to draft and repeat the evidence and Ready steps.
4. Revalidate the checked head, review, recorded skip and the card verdict. If a declared check applies, require
   the [merge verdict](merge-on-evidence.md#merge-or-return-to-draft). Submit once from the live job's worktree,
   passing the literal reviewed commit. In Codex, run `node scripts/merge-watch.mjs --queue-submit <number> <head>`.
   An already pinned Claude Code job uses `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs"` from its
   verified workflow version with the same arguments. Keep that runtime-specific spelling for all three forms.
   The command checks the effective queue rule and required reports and sends the exact head as GitHub's enqueue condition.
   Exit 0 confirms enqueue or exact queue readback with one identifiable GitHub queue addition event. Record the
   repository, pull request number, full pinned head, GitHub entry ID and issued admission receipt in the job worklog.
   The receipt pairs the entry with its verified addition event and carries no authorization.
   Keep the reviewed head fixed while the entry is live.
   [GitHub enqueue input](https://docs.github.com/en/graphql/reference/pulls#enqueuepullrequestinput)
5. Run `node scripts/merge-watch.mjs --queue-status <number> <head> <entry-id> <admission-receipt>` every
   30 seconds for at most 30 minutes. Continue on exit 75. Stop polling on any other exit. At the deadline, report
   the unresolved live entry and hold closeout. Resume observation on that same entry with its recorded admission
   receipt. Automatic closeout requires a confirmed merge of the exact repository and pull request on the literal
   reviewed head, with GitHub's merge time and full squash commit ID. It also requires readable GitHub history
   starting at the addition identified by the receipt and showing one uninterrupted attempt ending in that merge.
   Record the status output and apply the repository's runner stop and closeout instructions. If history shows
   eviction or a later attempt, hold closeout and report the exact merge if known. If a late hold, head change or
   race was detected, hold closeout and report the exception.

Queue recovery uses the worklog's original pull request, pin, entry and issued admission receipt when recorded.

- **75 means pending.** On submission, required reports are pending and no enqueue was attempted. Continue
  the required-check wait within its deadline. Start another submit attempt only after fresh checks and verdict.
  On status, the recorded entry is still queued.
- **74 means uncertain.** Hold delivery and verify the exact pull request, marker and queue entry in GitHub.
  Status returns 74 when the original attempt's history is unavailable, ambiguous or too old. Hold closeout pending
  verification in GitHub. An uncertain submit has already made one readback attempt. If there is no recorded entry ID,
  use the read-only `--queue-status <number> <head>` form to discover an occupied entry on the pinned head. Record the
  returned entry ID on exit 0. Discovery issues no admission receipt. Use `--queue-status <number> <head> <entry-id>`
  for live observation. Status can confirm a merge for closeout only with the issued admission receipt and its
  matching history. Resolve an uncertain withdrawal against the same recorded entry and check for a merge before
  taking any further action.
- **1 means refusal or a stopped outcome.** Read the reason. For an evicted, failed or closed entry, confirm the
  outcome against GitHub's queue and pull request timeline. For a replacement, hold and report the mismatch.
  Retry only after resolving the old entry and its cause and settling fresh review and checks. Queue commands
  do not resubmit. A submit refused for a missing queue rule ends the attempt:
  run `gh pr ready <number> --undo` and report.
- **Withdraw before a planned hold.** To add `show-me-first` to a queued card, first verify and withdraw its
  recorded entry with `node scripts/merge-watch.mjs --queue-withdraw <number> <old-head> <entry-id>`. Wait for
  exit 0 confirming the exact withdrawal and an open, unqueued pull request. If a late marker or moved head is
  detected, hold closeout and verify and withdraw the same recorded entry if it is still queued. Use the old
  pin even if the pull request head changed. A visible replacement blocks withdrawal. GitHub dequeues by pull
  request ID, so a change can win the race between the read and the withdrawal. GitHub also cannot atomically
  check the card marker with the merge. If a merge wins either race, report it as an exception and hold closeout.
  [GitHub dequeue input](https://docs.github.com/en/graphql/reference/pulls#dequeuepullrequestinput)

## The merge route

A Herdr job's card came from `Ready`, so on either runtime the job merges with no owner question unless the card
carries the `show-me-first` marker. Only a failed or missing required check, a missing screenshot and that marker hold
it. A declared check also holds under [Run before merge](merge-on-evidence.md#run-before-merge). No review
tier, `waitForOwner` level or other wait reason of [merge-on-evidence.md](merge-on-evidence.md) holds it, and
a repair after a first head starts no question. `node scripts/board.mjs --waits <card> --herdr` prints the
ordinary verdict.

1. **Review, then reserve.** Rebase onto fetched `main` before dispatching the review. Reserve as [Deliver](deliver.md#delivery) says, a pull request only on a `reserved` [verdict](#choose-the-delivery-route),
   only once the review is settled with every finding closed, the write-up is saved
   naming its head and `node scripts/board.mjs --waits <card> --herdr` prints `merges <card>` or the declared
   check clears the [Ready verdict](merge-on-evidence.md#before-ready). Settle a hold or failed command without
   the reservation. After the final rebase, rerun a pull request's [route verdict](#choose-the-delivery-route). Re-read the external review add-on setting on the `main` the
   final rebase used, as section 6 says. The review stands only if the add-on's skill requires no unsettled attempt for
   the rebased head. Revalidate any owner-directed skip for that head under [Deliver step 2](deliver.md#delivery).
   If the head moved, the Receipt reuse rule's rebase comparisons in [Deliver](deliver.md#delivery) must also hold
   on either route. Use the head the review covered as `<receipt-head>`, taking the head in `Review carried from:`
   where that line already stands. Every `git range-diff` row must be `=`, neither range can hold a merge commit,
   and the two path lists can share only a generated file that case leaves out. A review kept across a
   moved head settles its convergence checks under that rule, which on the direct route leaves some to the pre-push
   hook, and is saved again with its screenshots in the new head's
   review folder, the covered head's folder kept, its `Reviewed commit:` line naming the new head and, beside it under
   `## Evidence`, the line `Review carried from: <head the review covered>`. Where the final rebase leaves the head
   unchanged, the review folder and any `Review carried from:` line stay as they are. Any other final rebase is a
   setback: the job releases as [Deliver](deliver.md#delivery) says under **Release while waiting**, at a conflict stop
   before settling the conflict, and then, without the reservation, settles the rebase and its convergence checks,
   reviews the rebased head and reserves again under this step. Where the add-on needs an attempt on a head that the job
   has not settled, after this setback or a repair after any other, the job gets it first, before it reserves: a job
   that has not armed since it last held pushes the head, which changes nothing where GitHub already shows it, updates
   its draft's body and screenshots as **Final rebase** in [Deliver](deliver.md#delivery) says and takes step 2 there,
   all outside the reservation; a Claude Code job that armed since it last held takes the **Push-only turn** there
   instead.
2. **Name the head.** The saved write-up and the published body each carry exactly one line, `Reviewed commit: <full
   lowercase commit ID>`, under `## Evidence`, naming the head. The guard refuses a ready or merge where either copy
   lacks the line, repeats it or names another commit.
3. **Mark ready.** Holding the reservation step 1 took, confirm any recorded skip still covers the checked head.
   For a declared check, confirm matching draft evidence and recheck the
   [Ready verdict](merge-on-evidence.md#before-ready). Then run `gh pr ready <number>`.
4. **Wait for the checks.** A Claude Code job arms the pull request and starts its held watch as [Deliver step
   4](deliver.md#delivery) says; the watch exits 0 with `required checks passed on <head>` once every required check has
   passed or skipped on that head, and 1 on a failed check, a moved head or a closed pull request. A Codex job reads the
   checks as [Deliver a pull request](#deliver-a-pull-request) says.
   A Claude Code job with a declared check follows [Run before merge](merge-on-evidence.md#run-before-merge)
   from Ready through the merge verdict.
5. **Merge the pinned head.** Revalidate any recorded skip for this head. For a declared check, require
   `node scripts/board.mjs --waits <card> --herdr --before-merge <number>` to print `merges <card>` before submitting. Run
   `gh pr merge --squash --delete-branch --match-head-commit <head> <number>` with the literal full head and the pull
   request number, and no `--auto`. The guard reads the marker at
   submission, and GitHub refuses any other head.
6. **Confirm.** Run `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-pr <number> <head>` (Codex, the
   same command without the pinned path), which reports **Merged** only on GitHub's merged state, then release the
   reservation and run `closeout`.

A failed check, a missing screenshot or any other repair releases the reservation as [Deliver](deliver.md#delivery) says under **Release while waiting**, is fixed in the job and goes back through steps 1 to 6 on the repaired head with no question. A job never clears
the marker itself; where the card carries it, the job moves the card to `Awaiting push`, releases the reservation the
same way where it holds it and asks once through its
question menu for the answer `I removed the marker`, as [A Herdr job](owner-answer.md#a-herdr-job) gives. That answer carries through every later repair.

## Codex Herdr jobs

Follow this route when the coordinator starts or resumes a Codex Herdr job. Run exactly
`node scripts/coordinator.mjs bind-job` from the canonical integration root as the first workflow command. If it
fails, stop before claiming the card or preparing its worktree. If it succeeds, follow `resume` for the named card.
After preparation, use the registered physical Git worktree for that card and run delivery checks from its root.

On restart, the coordinator resumes the recorded Codex thread. Bind again before claims or worktree changes. A job
that was waiting on the marker first runs `node scripts/board.mjs --waits <card> --herdr`, as the resume prompt says.

### Wait for the marker

Prepare the route under [Deliver](deliver.md) without the reservation. For a pull request, finish the rebase, the draft
and its settled review first. For direct
delivery, finish eligibility and convergence checks and keep the unsquashed head. Judge the card with `node
scripts/board.mjs --waits <card> --herdr` or use the [Ready verdict](merge-on-evidence.md#before-ready) for a
declared check. On a clear verdict, proceed on current evidence. Where the line names
`show-me-first`, move the card to `Awaiting push`, release the reservation where it holds it, as
[Deliver](deliver.md#delivery) says under **Release while waiting**, call `request_user_input` with one question whose first option is
`I removed the marker`, and wait. The answer only wakes the job, which judges the card again as
[A Herdr job](owner-answer.md#a-herdr-job) says. Free text, cancellation or a refusal leaves the job waiting, and a
provider error holds.

### Deliver a pull request

1. Holding the reservation, past the final rebase of step 1 of [the merge route](#the-merge-route), start with the
   checked open draft and confirm there is no queue entry or auto-merge request. Take the
   repository's `before ready` step, if it names one. Judge the card again as [Wait for the marker](#wait-for-the-marker)
   says. Confirm any recorded skip still covers the checked head. For a declared check, confirm matching draft
   evidence as [Before Ready](merge-on-evidence.md#before-ready) says.

   Run `gh pr ready <number>`. Start the repository's local runners where required. For a declared check follow
   [Run before merge](merge-on-evidence.md#run-before-merge) alongside steps 2 and 3. From then until the merge, whenever
   the job knows a required runner only the owner can start is offline, at runner start, while checks report or on any
   watch result, a timeout included, it releases as [Deliver](deliver.md#delivery) says under **Release while waiting**
   before asking him to start it.
2. Required checks begin reporting after Ready. Read them with `gh pr checks <number> --required --json name,bucket,link`.
   If the reports for this head have yet to arrive, repeat that read every 30 seconds for up to ten minutes from
   Ready. Hold if they never arrive or GitHub returns a concrete error.
3. Once the checks begin reporting, run `timeout 15m gh pr checks <number> --required --watch --fail-fast`.
   On a failed result, release the same way before the repair; hold on any other pending, unknown or timed-out result. Require the complete required set to be settled
   successfully before merging.
4. Revalidate the head, base, `Reviewed commit:` line, published review, saved decision, the scope of any recorded
   skip, the verdict and absence of queue and auto-merge. For a declared check, require the
   [merge verdict](merge-on-evidence.md#merge-or-return-to-draft). Run the standalone
   `gh pr merge --squash --delete-branch --match-head-commit <head> <number>` with the literal full head and pull
   request number. GitHub checks the pinned head at merge. The guard checks the marker and both `Reviewed commit:`
   lines immediately before submission.
5. Read the exact pull request again as [Deliver step 4](deliver.md#delivery) says, including after an error during
   branch cleanup. If GitHub confirms the merge, release the reservation, follow the repository's runner stop
   rule and run `closeout`. If the result is uncertain, report the observed state and hold. Follow the runner stop
   rule before parking.

Recording the declared check’s result for the same head, with its result receipt and the matching Evidence and
Decision card summaries, keeps the current Ready attempt. Any other evidence change after Ready takes the pull
request back to draft with `gh pr ready <number> --undo`. Confirm there is no queued merge, release the
reservation, and follow the final-rebase route again after the repair and its review.

### Deliver directly to main

Holding the reservation, past the final rebase of step 1 of [the merge route](#the-merge-route), use the [direct-route
preflight and squash recipe](deliver.md#delivery) with the checked pre-squash head, tree and fetched base that rebase
left. Once the card is clear of the marker, squash it. With replacement refs disabled
for the Git reads, check that the squash has the same tree and one parent equal to the fetched base. Check that
the base is an ancestor of the pre-squash head and that the unambiguous `ORIG_HEAD` names that head. Keep
`ORIG_HEAD` and fetched main pinned between the squash and push so the guard can check the approved version.

Run the standalone `git push --no-follow-tags origin <squash>^{object}:refs/heads/main` with the full lowercase
hexadecimal squash ID (40 characters, or 64 in a SHA-256 repository). The `^{object}` suffix selects the object even
if a ref has the same name, and `--no-follow-tags` prevents configured tag following from adding refs to the push.
The pre-push hook checks those objects using the gate on remote main. Release the reservation when the push
tool finishes. On success, run `closeout`.

If the preflight refuses before the squash, nothing is restored and the reservation is released. If the push fails after
the squash, the reservation was released when the push tool finished; use the same recipe to verify and restore the
checked pre-squash version. Either way, then prepare the pull request route and its review before reserving again.

## Claude Code Herdr jobs

A Claude Code session whose first message is the job prompt, which names `resume`, card N and Herdr, is a coordinated
job. It is a plain, kept session, run-marked and bound to card N, and follows `resume` for that card with these changes.

- **Its card.** Card N is its pick: it claims a new card as "3. Start the job" says, and carries on an unfinished one
  from its branch and worklog. Resumed after a restart with no branch for card N,
  it claims card N again before any other step, as "3. Start the job" says from a fresh intake: where that intake does
  not show the card in `Ready` with no assignee it claims nothing, and otherwise it handles each `board-claim` exit as
  that step and [exceptions.md](exceptions.md) say, withdrawing its own claim after exit 4 and never running the command
  again after exit 4 or 5. It carries on only after exit 0, and otherwise stops and asks the owner through its question
  menu.
- **Asking the owner.** Where `resume` would park the card or stop for the owner, use [the native question
  menu](#owner-questions) after the decision card where one applies. Keep the question in that menu and the job
  open until the card is merged or the owner ends it, so the answer returns to the waiting job. The question frees the running place. A job holding the delivery reservation releases it first as
  [Deliver](deliver.md#delivery) says under **Release while waiting**.
- **The owner's answer.** Only the marker holds the job, and the owner removes it, himself or through the coordinator
  on his word. The job's question menu carries the answer `I removed the marker`, which wakes it as
  [A Herdr job](owner-answer.md#a-herdr-job) says. A job resumed after a restart in `Awaiting push` runs
  `node scripts/board.mjs --waits <card> --herdr` first and asks again only where the line still names `show-me-first`.
- **Waiting.** A job waits on a terminal that already runs with `hc wait <terminal>`. For elapsed time alone it starts one
  timer, `hc run --bg --no-notify --name <folder>-job-<N>-wait -- sleep <seconds>`, its `<folder>` cut as in its own
  Herdr name but leaving room for `-wait` within Herdr's 32-character limit, and waits with `hc wait` on that name.
  Before waiting it states in its own session what it waits for and until when. A return for a message or a timeout
  check-in is not the end: it handles the message and waits again. The time has come only when `hc get` shows the timer
  exited 0; any other end means the timer was stopped, which the job reports in its own session before it decides what
  to wait for next. Either way it then removes the timer with `hc rm`, and a wait it gives up ends with `hc kill` and
  `hc rm`. It never polls GitHub while it waits.
