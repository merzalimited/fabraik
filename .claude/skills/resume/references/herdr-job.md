# Herdr job

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds what a coordinated Herdr job does; the
[Herdr coordinator reference](herdr-lead.md) holds the coordinator it reports to.

A session whose first message is the Home job prompt also reads [home-job.md](home-job.md) whole before any other action, stays at the Home root, starts its worktree as home-job.md's "Worktree startup" says for project `<name>` and card `<N>`, and delivers through this file in the forms home-job.md's table gives.

## Owner questions

Use `AskUserQuestion` in Claude Code, `request_user_input` in Codex or `ask_question` in Antigravity, including when asking from the Coordinator.
State the context in the question so it stands alone. A verified coordinated session's hook makes the native question
available in the Fabraik Queue **Inbox**, where the owner picks an offered option or types an answer. With no queue
answer in flight and the native prompt visible, the owner can answer in the original tab. For relaying or typing into
a job, follow [the Coordinator's answer procedure](herdr-lead.md#coordinator).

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
ask of its own waits, after following **Release while waiting** in [Deliver](deliver-reserve.md).

Worked examples, one per runtime:

- **Claude Code.** Card 12's job messages `Blue or green palette? I recommend blue.` `waiting-menu` shows no ask
  waits and none is in flight, so the Coordinator sends the redirect and opens no menu. The job asks in `AskUserQuestion`. The
  Coordinator reports card 12, its title, both options and the recommendation, and relays the owner's `blue` to that
  `askId` with `answer-menu`.
- **Codex.** The Coordinator redirects card 14's decision, but the job has already asked in `request_user_input`
  when the redirect arrives. The job keeps that one menu, the Coordinator reports it in chat, and the owner's Inbox
  pick returns to it.

Before asking a Class-B checkpoint, or acting on an answer marked as Chief's, read
[Chief delegation](owner-answer.md#chief-delegation) whole.

A button or free text in an ordinary question only answers that question. Tool and plan authorizations use their
permission or plan prompts. The marker release, and the picks that record an approval and cannot be made in the
job's tab, follow [A Herdr job](owner-answer.md#a-herdr-job).

## Project root

When a coordinated job reaches [Update local main](../../closeout/references/update-local-main.md) during intake
or closeout, pin the fetched target in step 1, then go directly to the verifier selection in step 5. The job
remains live and may depend on the root's pinned workflow. The project's coordinator owns the root update.

## Delivery in the job

On the [pinned route](#the-merge-route), taken by a direct push or a `reserved` [verdict](#choose-the-delivery-route),
reserve delivery once the review is settled and before the final rebase,
as [Deliver](deliver-reserve.md) says. Jobs sharing a GitHub repository on that route deliver one at a time.
The reservation and merge watch run inside the job's one Herdr terminal. The job's Agents row shows
a green **Open** or purple **Merged** pull request icon with its state in words and a link to that pull request.
**Merged** requires GitHub confirmation for the exact pull request and head. After the job tab closes, find the
kept merge report in the Fabraik Queue Inbox.

A job whose row shows a waiting or stopped delivery reason, or that a delivery step sends to stopped delivery, reads
[Recover stopped delivery](herdr-recovery.md) whole before it acts on that reason.

### After the merge

Once `closeout` has finished, send `hc send <parent> "Card <N> merged."` to the coordinator. Read `<parent>`
from `hc get $HC_TERMINAL_ID --json`. A merged job stays live at its prompt, so that message frees its running
place. If Herdr refuses the send because the coordinator is blocked, end the turn with `Card <N> merged.`
as the last line of the reply. Forcing the send would type into the owner's question.

## Choose the delivery route

A coordinated Herdr job delivering a pull request runs `node scripts/merge-watch.mjs --delivery-route`, as
`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-route` in Claude Code. A direct push takes no
verdict and reserves. Only exit 0 with the one line `queue` or `reserved` is a verdict. Any other result stops
delivery while draft, releases a held reservation as **Release while waiting** in [Deliver](deliver-reserve.md)
says and reports the printed reason.

- `queue`: fetched `main` sets `deliveryLane` to `false` and GitHub confirms one native squash merge queue rule on
  `main`. Take [the native queue route](#deliver-through-the-native-merge-queue).
- `reserved`: GitHub confirms no merge queue rule on `main`. Take [the merge route](#the-merge-route).

An active queue without `deliveryLane` set to `false`, or one that does not squash, holds.

Run it once review is settled and nothing waits on the owner but a question under **A deferral or a settings change**
in [the merge route](#the-merge-route), and again after the final fetch and any rebase while
draft, before `gh pr ready`; the later run governs. A `queue` job whose second run prints `reserved` leaves the
native route before publishing, reserves, takes the reserved final rebase and runs it a third time. A job holding
the reservation continues only on `reserved`.

## Deliver through the native merge queue

A coordinated Herdr job takes this route on a `queue` [verdict](#choose-the-delivery-route).
Deliver through the job's reviewed pull request without a local reservation or held watch.
[GitHub merge queue rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)

1. Prepare the pull request through [Deliver](deliver.md#the-pull-request-route) steps 1 and 2 and step 3 through
   its draft review and evidence checks. Follow the verdict and owner waits in [the merge route](#the-merge-route)
   and use the native question menu on the job's runtime. For the final attempt, recheck the verdict, fetch `main`,
   rebase while draft and rerun the [route verdict](#choose-the-delivery-route). A job whose deferral, testing-gaps or settings
   approval covers its head fetches but does not rebase. Apply the review carry and receipt
   rules from the pinned route's step 1. Use the draft publication instructions under **Final rebase** in
   [Deliver](deliver.md#delivery) to publish the head, body and screenshots. Settle any renewed review before Ready.
2. Confirm the open draft belongs to the job's branch in the verified origin, targets `main` and has no queue
   entry or auto-merge request. Require the same full lowercase 40-character commit ID on local `HEAD`, the pull
   request and the one `Reviewed commit:` line under `## Evidence` in both the saved write-up and published body.
   Take the repository's `before ready` step and revalidate any recorded skip. Recheck the card verdict, run
   `gh pr ready <number>` and record its UTC time in the worklog. Follow [Run before merge](merge-on-evidence.md#run-before-merge) where a declared
   check applies.
3. Use the repository's runner instructions where they apply, then wait for the required checks as
   [Deliver a pull request](#deliver-a-pull-request) steps 2 and 3 say. If the ready attempt needs a repair before enqueue,
   return the pull request to draft and repeat the evidence and Ready steps.
4. Revalidate the checked head, review, recorded skip and the card verdict. If a declared check applies, require
   the [merge verdict](merge-on-evidence.md#merge-or-return-to-draft). Submit once from the live job's worktree,
   passing the literal reviewed commit. In Codex, run `node scripts/merge-watch.mjs --queue-submit <number> <head>`.
   An already pinned Claude Code job uses `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs"` from its
   verified workflow version with the same arguments. Keep that spelling for all three forms.
   The command checks the effective queue rule and required reports and sends the exact head as the enqueue condition.
   Exit 0 confirms enqueue or exact queue readback with one identifiable queue addition event. Record the
   repository, pull request number, full pinned head, GitHub entry ID, issued admission receipt and submission time in the job worklog; on exit 74 record only its printed lines.
   The receipt pairs the entry with its verified addition event and carries no authorization.
   Keep the reviewed head fixed while the entry is live.
   [GitHub enqueue input](https://docs.github.com/en/graphql/reference/pulls#enqueuepullrequestinput)
5. Run `node scripts/merge-watch.mjs --queue-status <number> <head> <entry-id> <admission-receipt>` every
   30 seconds until 30 minutes after submission. Continue on exit 75. Stop on any other exit. At the deadline, report
   the live entry and hold closeout. Resume on that entry with its receipt, once if past that deadline or unrecorded;
   lacking either, as **74 means uncertain** says. Automatic closeout requires a confirmed merge of the exact repository and pull request on the literal
   reviewed head, with GitHub's merge time and full squash commit ID. It also requires readable GitHub history
   starting at the receipt's addition and showing one uninterrupted attempt ending in that merge.
   Record the status output and apply the repository's runner stop and closeout steps. If history shows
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
  matching history. Resolve an uncertain withdrawal against the recorded entry and check for a merge before
  acting further.
- **1 means refusal or a stopped outcome.** Read the reason. For an evicted, failed or closed entry, confirm the
  outcome against GitHub's queue and pull request timeline. For a replacement, hold and report the mismatch.
  Retry only after resolving the old entry and its cause and settling fresh review, counted as the **Repair stop**
  in [review-routes.md](review-routes.md#repair-stop) says, and checks. Queue commands do not resubmit. A refused submit
  ends the attempt: hold and report.
- **Withdraw before a planned hold.** When the owner marks a queued card, or tells you to, and before any edit to a queued pull request's body, first verify and withdraw its
  recorded entry with `node scripts/merge-watch.mjs --queue-withdraw <number> <old-head> <entry-id>`. Wait for
  exit 0 confirming the exact withdrawal and an open, unqueued pull request. If a late marker or moved head is
  detected, hold closeout and verify and withdraw the same recorded entry if it is still queued. Use the old
  pin even if the pull request head changed. A visible replacement blocks withdrawal. GitHub dequeues by pull
  request ID, so a change can win the race between the read and the withdrawal. GitHub also cannot atomically
  check the card marker with the merge. If a merge wins either race, report it as an exception and hold closeout.
  [GitHub dequeue input](https://docs.github.com/en/graphql/reference/pulls#dequeuepullrequestinput)

## The merge route

A Herdr job's card came from `Ready`, so on either runtime the job merges with no owner question unless the card
carries the `show-me-first` marker, its review defers a finding the owner has not approved deferring, its review defers
nothing but discloses a `Failed:` or `Untested:` line he has not accepted, or its pull request holds a settings change
past Tier 2 that he has not approved.
Only a failed or missing required check, a missing screenshot, an unapproved deferral, unaccepted testing gaps or settings change and that marker hold it. A declared check also holds under [Run before merge](merge-on-evidence.md#run-before-merge). No review
tier, `waitForOwner` level or other wait reason of [merge-on-evidence.md](merge-on-evidence.md) holds it, and
a repair after a first head starts no question until the **Repair stop** in
[review-routes.md](review-routes.md#repair-stop) asks one. `node scripts/board.mjs --waits <card> --herdr` prints
the ordinary verdict.

1. **Review, then reserve.** Rebase onto fetched `main` before dispatching the review. Reserve as [Deliver](deliver-reserve.md) says, a pull request only on a `reserved` [verdict](#choose-the-delivery-route),
   only once the review is settled with every finding closed, the write-up is saved
   naming its head and `node scripts/board.mjs --waits <card> --herdr` prints `merges <card>` or the declared
   check clears the [Ready verdict](merge-on-evidence.md#before-ready). Settle a hold or failed command without
   the reservation. After the final rebase, rerun a pull request's [route verdict](#choose-the-delivery-route). Re-read the external review add-on setting on the `main` the
   final rebase used, as section 6 says. The review stands only if the add-on's skill requires no unsettled attempt for
   the rebased head. Revalidate any owner-directed skip for that head under [Deliver step 2](deliver.md#delivery).
   If the head moved, the Receipt reuse rule's rebase comparisons in [Deliver](deliver.md#delivery) must also hold
   on either route. Use the head the review covered as `<receipt-head>`, taking the head in `Review carried from:`
   where that line already stands. A review kept across a moved head settles its convergence checks under that
   rule and is saved again with its screenshots in the new head's
   review folder, the covered head's folder kept, its `Reviewed commit:` line naming the new head and, beside it under
   `## Evidence`, the line `Review carried from: <head the review covered>`. Where the final rebase leaves the head
   unchanged, the review folder and any `Review carried from:` line stay as they are. Any other final rebase is a
   setback: the job releases as [Deliver](deliver-reserve.md) says under **Release while waiting**, at a conflict stop
   before settling it, then, without the reservation, settles the rebase and its convergence checks,
   reviews the rebased head, counted as the **Repair stop** in [review-routes.md](review-routes.md#repair-stop) says, and reserves again. Where the add-on needs an attempt on an unsettled head, after this setback or a repair after any other, the job gets it before it reserves: a job
   that has not armed since it last held pushes the head, updates
   its draft's body and screenshots as **Final rebase** in [Deliver](deliver.md#delivery) says and takes step 2 there,
   all outside the reservation; a Claude Code job that armed since it last held takes the **Push-only turn** in [deliver-reserve.md](deliver-reserve.md)
   instead.
2. **Name the head.** The saved write-up and the published body each carry exactly one line, `Reviewed commit: <full
   lowercase commit ID>`, under `## Evidence`, naming the head. The guard refuses a ready or merge where either copy
   lacks the line, repeats it or names another commit.
3. **Mark ready.** Holding the reservation step 1 took, confirm any recorded skip still covers the checked head.
   For a declared check, confirm matching draft evidence and recheck the
   [Ready verdict](merge-on-evidence.md#before-ready). Then run `gh pr ready <number>` and record its UTC time.
4. **Wait for the checks.** A Claude Code job arms the pull request and starts its held watch as [Deliver step
   4](deliver-reserve.md) says. A Codex job reads the checks as [Deliver a pull request](#deliver-a-pull-request) says.
   A Claude Code job with a declared check follows [Run before merge](merge-on-evidence.md#run-before-merge)
   from Ready through the merge verdict.
5. **Merge the pinned head.** Revalidate any recorded skip for this head. For a declared check, require
   `node scripts/board.mjs --waits <card> --herdr --before-merge <number>` to print `merges <card>` before submitting. Run
   `gh pr merge --squash --delete-branch --match-head-commit <head> <number>` with the literal full head and the pull
   request number, and no `--auto`. The guard reads the marker and the settings hold at
   submission, and GitHub refuses any other head.
6. **Confirm.** Run `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --delivery-pr <number> <head>` (Codex, the
   same command without the pinned path), then release the reservation and run `closeout`.

**An owner-approved reviewer fallback.** A valid declaration under the [owner-approved primary
fallback](review-routes.md#owner-approved-primary-fallback), which also governs the marker, settles the review part of
`check`. The job continues through the steps above and does not move the card to `Awaiting push`.

**A deferral or a settings change.** On the pull request route, a true finding the **Repair stop** in
[review-routes.md](review-routes.md#repair-stop) lets the owner defer, the testing gaps of a review that defers
nothing, or a settings change past Tier 2, needs his approving pick, as [A Herdr job](owner-answer.md#a-herdr-job)
gives. The job holds no reservation while it waits. The direct route covers none of them, since each approval is a
status on a pushed commit. Every Herdr merge of a body that defers nothing needs its raw `Review:`, `Failed:` and
`Untested:` lines, at every line break, fences and comments included, to equal the guard's reading, with one valid review line deferring nothing; the guard names a differing line to rewrite. Testing gaps also need that line first in its section, both labels, no blank disclosure, no line carrying a fallback or owner skip; else clear the gaps or the owner merges by hand.

1. Settle every other finding and check, and file each follow-up card. Run the
   [route verdict](#choose-the-delivery-route). On `reserved`, hold no reservation, fetch and rebase now, and carry or
   renew the review as step 1 of the merge route says. On `queue`, rebase only where GitHub reports a conflict. Push
   the draft with its final body and screenshots, before judging: the verdict on a deferral or on disclosed lines reads the pushed head. Testing gaps hold only on the exact head, so take any final rebase before asking. Publish as **Final rebase** in
   [Deliver](deliver.md#delivery) says, without its opening verdict recheck, which cannot read an unpushed head.
2. Confirm the deferral, with any `Failed:` or `Untested:` line it discloses, or the disclosed lines of a review that defers nothing, is the only cause of `check`, or that the verdict names `settings`. Run `prepare-approval` as **Prepare the approval** in [A Herdr job](owner-answer.md#a-herdr-job) says, and ask that one question only on `ready-to-ask`. Do
   not mark the card or move it to `Awaiting push`, where a restart would pass it by.
3. On the approving answer, judge again with `node scripts/board.mjs --waits <card> --herdr`, or, with a declared
   check, the [Ready verdict](merge-on-evidence.md#before-ready) with `--before-ready --herdr`, since the bare verdict
   holds a declared check under `check` even once approved. Where only the other approval is still owed, ask its
   question. Where the verdict clears, on `queue` fetch without rebasing and continue. On `reserved`, reserve, take the
   final rebase, push it, update the body and judge again. Where that holds because the change is not identical, or a
   testing-gaps or settings approval no longer fits, release the reservation and return to step 1.
4. With a declared check, record its result under `## Evidence` and require `--herdr --before-merge <number>` before
   submitting. Leave every byte from `## Review` down, and each disclosed `Failed:` or `Untested:` line, unchanged.
5. Where the phase's verdict still holds after the answer, or after a restart, read
   `gh api repos/{owner}/{repo}/commits/<head>/status` for the commit the question named, under a home with the
   project's `<repository>` in place of `{owner}/{repo}`. Where the approval, `fabraik/owner-deferral` or
   `fabraik/owner-settings`, is absent, the pick was not recorded: say so and ask again, naming the Queue panel and the
   Coordinator. Where it is present but the body's disclosed lines or findings changed since, or text from `## Review` down changed, ask again for the current body, on the same head where it has not moved. Repair any other cause as usual.
6. On another option, do that, and close any follow-up card that no longer applies.

A failed check, a missing screenshot or any other repair releases the reservation as [Deliver](deliver-reserve.md) says under **Release while waiting**, is fixed in the job and goes back through steps 1 to 6 of the merge route on the repaired head with no question until the **Repair stop** asks one, its review there a pass under it, except that a job whose deferral, testing-gaps or settings approval no longer covers the repaired head returns to step 1 of **A deferral or a settings change**. A job that clears every disclosure after the owner accepted its testing gaps is refused by the merge guard at that head, so it pushes a new head and runs the route again. A job never clears
the marker itself; where the card carries it, the job moves the card to `Awaiting push`, releases the reservation the
same way where it holds it and asks once through its
question menu for the answer `I removed the marker`, as [A Herdr job](owner-answer.md#a-herdr-job) gives. That answer carries through every later repair, and approves no deferral, testing gaps or settings change.

## Codex Herdr jobs

Follow this route when the coordinator starts or resumes a Codex Herdr job. Run exactly
`node scripts/coordinator.mjs bind-job` from the canonical integration root as the first workflow command. If it
fails, stop before claiming the card or preparing its worktree. If it succeeds, follow `resume` for the named card.
After preparation, use the registered physical Git worktree for that card and run delivery checks from its root.

On restart, the coordinator resumes the recorded Codex thread. Bind again before claims or worktree changes. A job
that was waiting on the owner first runs `node scripts/board.mjs --waits <card> --herdr`, as the resume prompt says.

A Codex Herdr job reads [Wait for the marker](herdr-codex-marker.md) whole before it prepares delivery. On the direct
route it pushes as [Deliver directly to main](deliver-direct.md#deliver-directly-to-main) says.

### Deliver a pull request

1. Holding the reservation, past the final rebase of step 1 of [the merge route](#the-merge-route), start with the
   checked open draft and confirm there is no queue entry or auto-merge request. Take any
   `before ready` step the repository names. Judge the card again as [Wait for the marker](herdr-codex-marker.md)
   says. Confirm any recorded skip still covers the checked head. For a declared check, confirm matching draft
   evidence as [Before Ready](merge-on-evidence.md#before-ready) says.

   Run `gh pr ready <number>` and record its UTC time. Start the repository's local runners where required. For a declared check follow
   [Run before merge](merge-on-evidence.md#run-before-merge) alongside steps 2 and 3. From then until the merge, whenever
   the job knows a required runner only the owner can start is offline, at runner start, while checks report or on any
   watch result, it releases as [Deliver](deliver-reserve.md) says under **Release while waiting**
   before asking him to start it.
2. Run `node scripts/merge-watch.mjs --checks <number> <head> <ready> <deadline>` in queue step 4's spelling, with
   the full head, the worklog's UTC Ready time and a deadline 45 minutes after it or a declared check's earlier
   one, as a long command (`resume`, "5. Build").
3. On exit 0 take the next step. On a failed check, release the same way before the repair. Start a machine a job
   waited 15 minutes for if it can, then repeat step 2, keeping Ready. On no test run in 10 minutes act as
   **Merge watch results** in [Deliver](deliver.md#delivery) says, a queue job by its own step 3. At a declared
   check's deadline follow [Merge or return to draft](merge-on-evidence.md#merge-or-return-to-draft). Hold on no
   report 10 minutes after Ready, any other result or none.
4. Revalidate the head, base, `Reviewed commit:` line, published review, saved decision, the scope of any recorded
   skip, the verdict and absence of queue and auto-merge. For a declared check, require the
   [merge verdict](merge-on-evidence.md#merge-or-return-to-draft). Run the standalone
   `gh pr merge --squash --delete-branch --match-head-commit <head> <number>` with the literal full head and pull
   request number. The guard checks the marker and both `Reviewed commit:` lines immediately before submission.
5. Read the exact pull request again as [Deliver step 4](deliver-reserve.md) says, including after an error during
   branch cleanup. If GitHub confirms the merge, release the reservation, follow the repository's runner stop
   rule and run `closeout`. If the result is uncertain, report the observed state and hold. Follow the runner stop
   rule before parking.

Recording the declared check’s result for the same head, with its result receipt and the matching Evidence and
Decision card summaries, keeps the current Ready attempt. Any other evidence change after Ready takes the pull
request back to draft with `gh pr ready <number> --undo`. Confirm there is no queued merge, release the
reservation, and follow the final-rebase route again after the repair and its review.

## Claude Code Herdr jobs

A Claude Code session whose first message is the job prompt, which names `resume`, card N and Herdr, is a coordinated
job. It is a plain, kept session, run-marked and bound to card N, and follows `resume` for that card with these changes.

- **Its card.** Card N is its pick: it claims a new card as "3. Start the job" says, and carries on an unfinished one
  from its branch and worklog. Resumed after a restart with no branch for card N,
  it claims card N again before any other step, as "3. Start the job" says from a fresh intake: where that intake does
  not show the card in `Ready` with no assignee it claims nothing, and otherwise it handles each `board-claim` exit as
  that step and [exceptions.md](exceptions.md) say. It carries on only after exit 0, and otherwise stops and asks the
  owner through its question menu.
- **Asking the owner.** Where `resume` would park the card or stop for the owner, use [the native question
  menu](#owner-questions) after the decision card where one applies. Keep the question in that menu and the job
  open until the card is merged or the owner ends it, so the answer returns to the waiting job. The question frees the running place.
- **The owner's answer.** Only the marker, a deferral, testing gaps and a settings change wait for him. The marker's
  removal, the answer `I removed the marker` that wakes the job, the approving picks and a restart while waiting follow
  [A Herdr job](owner-answer.md#a-herdr-job).
- **Waiting.** A job waits on a terminal that already runs with `hc wait <terminal>`. For elapsed time alone it starts one
  timer, `hc run --bg --no-notify --name <folder>-job-<N>-wait -- sleep <seconds>`, its `<folder>` cut as in its own
  Herdr name but leaving room for `-wait` within Herdr's 32-character limit, and waits with `hc wait` on that name.
  Before waiting it states in its own session what it waits for and until when. A return for a message or a timeout
  check-in is not the end: it handles the message and waits again. The time has come only when `hc get` shows the timer
  exited 0; any other end means the timer was stopped, which the job reports in its own session before it decides what
  to wait for next. Either way it then removes the timer with `hc rm`, and a wait it gives up ends with `hc kill` and
  `hc rm`. It never polls GitHub while it waits.
