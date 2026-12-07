# Deliver

## Contents

- Delivery
  - A coordinated Herdr job
  - The direct route
  - Receipt reuse
  - Evidence for publication
  - The pull request route
    - Step 1: Rebase, settle the convergence checks, push and open the draft
    - Step 2: The external review
    - Step 3: Re-read, mark ready and merge
    - Step 4: Watch it land

## Delivery

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

When the product directs [native queue delivery](herdr-job.md#deliver-through-the-native-merge-queue), use a pull request.
A coordinated Herdr job uses the queue without a reservation. Other sessions stop after
[draft review](#the-pull-request-route) in step 3 and leave the draft for coordinated Herdr delivery.

### A coordinated Herdr job

On the pinned route, finish direct-route eligibility and convergence or pull request steps 1 and 2 and step 3
up to **Open** before reserving. Use the shared preparation here, including the squash checks and draft review.
Once review is settled, findings are closed and nothing waits on the owner,
step 4 reserves for the final rebase, required checks and merge. Wait for readiness before that rebase. On either
runtime follow [the merge route](herdr-job.md#the-merge-route). In Codex, use [Codex Herdr delivery](herdr-job.md#codex-herdr-jobs)
for the marker wait, final push or merge commands, required checks and confirmation.

### The direct route

**Eligibility.** A job under a home has no direct route: it runs no gate and takes the pull request route below, as [home-job.md](home-job.md) item 7 says. For any other job, after the rebase in step 1, the session checks eligibility for the direct route: record `git rev-parse origin/main` as
`<origin-main>` and `git rev-parse HEAD` as `<head>`, then check the gate with `test -x scripts/gates/pre-push-main`. A
repository where that gate is missing or not executable has no direct route: the gate is not run and the job takes the
pull request route below. Otherwise run `scripts/gates/pre-push-main <origin-main> <head>`; exit 0 means the whole
change qualifies for the direct route, any other exit means the pull request route below. A change section 6 places
above the `document` tier takes the pull request route whatever the gate's exit, and so do a run session other than a
job a Herdr coordinator started, whose mark refuses a push to `main`, and a coordinator delivering a job whose named
session still runs, whose yes covers only that job's branch and pull request.

**Settle and squash.** Settle convergence on `<head>` under **Receipt reuse**, applying only commit-on-top carry
on this route. Use evidence-only rendering as [Review and push](review-and-push.md#7-push-authorisation-owner-gate-two)
says. Record any carry and use the strategy's `Pushed checks:` line in place of receipts for checks it leaves to the
pre-push hook. Then squash with `git reset --soft <origin-main>` and `git commit`. The commit message has the pull
request title, a blank line, the approved body with the refreshed evidence, a blank line, `Closes #<issue>`, and the
attribution lines. Before pushing, confirm `git rev-parse HEAD^{tree}` equals `git rev-parse <head>^{tree}`. If they
differ, stop and settle the checks again.

**Push.** A
Codex Herdr job uses its [checked squash push](herdr-job.md#deliver-directly-to-main). Other sessions push with
`git push origin HEAD:main`. In both cases the pre-push hook uses the gate on remote `main` and refuses an
ineligible change. Keep a coordinated job's reservation while its standalone push command runs, then release it
when the tool finishes. A direct push has no pull request status. Skip the draft, external review, ready, auto-merge
and merge-watch steps and run `closeout` on success.

**After a refusal.** A refusal from the gate or the direct push guard means the pull
request route. After a refused push, which released a coordinated job's holder when the push tool finished, the session
confirms that `git rev-parse HEAD^{tree}` still prints what
`git rev-parse <head>^{tree}` prints and returns its branch to the version it showed with `git reset --soft <head>`, so
the pull request publishes the head the saved write-up and any owner answer name; where the two differ it stops, and the
work is saved and shown again as a new version. A coordinated job whose preflight refused before any squash restores
nothing and releases its holder. Either way it then prepares that route's draft, settles the review that route needs and
reserves again as **Reserve for the final rebase** says.

**The Claude Code Herdr push guard.** For a Claude Code job that a Herdr coordinator started, the guard
admits `git push origin HEAD:main` only where HEAD is one commit whose parent is the fetched `origin/main`, an ancestor
of `<head>`, and whose tree is `<head>`'s, `<head>` being what `ORIG_HEAD` names after the squash's `git reset --soft`,
so nothing that moves `ORIG_HEAD` or fetches `main` again runs between the squash and the push; only where
`core.hooksPath` is `.githooks`, HEAD's `.githooks` is fetched `main`'s and the working tree's `.githooks` has no
uncommitted change and the session user may execute its `pre-push`, so the pre-push hook that judges the push is the
remote `main`'s, and no ref named `ORIG_HEAD` exists; and only where the card carries no `show-me-first` marker and
the saved write-up at `<head>` names `<head>` on its `Reviewed commit:` line.

### Receipt reuse

At convergence and after a delivery head change, run the reader from the clean job worktree root. Pass each
applicable exact argument vector from the testing strategy as `--check` JSON. On the direct route omit checks the
strategy leaves to the pre-push hook. Use `--no-checks` when the strategy and route leave none.

```sh
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"]}' --check '{"argv":["npm","run","test:scripts"]}'
node scripts/job-evidence.mjs --checks-only --no-checks
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"],"invalidated":true}'
```

Use `"invalidated":true` when a known input change such as reinstalled dependencies voids even a same-head receipt.
An unchanged head can reuse its latest exact-command successful root receipt on a clean tree. Exit 0 means usable
receipts for the supplied checks and no unresolved current-state failure in the log. Review, hosted and declared
checks still follow their own gates. Exit 3 means evidence is owed. Run each owed check with
`node scripts/run-log.mjs <label> -- <command> <args>`, settle each reported failure under the strategy, then rerun
the reader. Drop carry or invalidation for a fresh receipt that settles the check. For exit 2, correct the reported
input or read failure and rerun the reader. Rerun tester reuse comparisons on a moved head. Exit 0 confirms reuse.
If exit 1 shows tracked files differ, log fresh mutations before push and pass `--tester-recovery` with the
comparison line and each fresh baseline, break and restore line. Diagnose other nonzero results and rerun the
comparison.

A release update's `check` receipt that the [release-update rule](release-update.md) accepts exits 1 or 4 with the healthy drift line. Pass `--release-check '{"receipt":<line>,"drift":"drift: healthy; no action needed"}'` with that receipt's worklog line and the drift line copied from that run's output, when reading and rendering. The reader accepts only the latest receipt of `node <distribution>/scripts/fabraik.mjs check`, with no option or with `--target` naming this root, at the current clean head; rendering requires its `--publish-receipt` and puts it on `Failed:` with that drift line, which holds merging on evidence under `check`.

Use the applicable carry form with the actual IDs and path set. `from` names the receipt head and `to` the current head.

```sh
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"],"carry":{"kind":"commit-on-top","from":"1111111111111111111111111111111111111111","to":"2222222222222222222222222222222222222222","changedPaths":["fixture-notes.md"]}}'
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"],"carry":{"kind":"rebase","from":"1111111111111111111111111111111111111111","to":"2222222222222222222222222222222222222222"}}'
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"],"carry":{"kind":"rebase-then-commit","from":"1111111111111111111111111111111111111111","via":"2222222222222222222222222222222222222222","to":"3333333333333333333333333333333333333333","changedPaths":["fixture-notes.md"]}}'
```

- **A commit added on top.** Verify `git merge-base --is-ancestor <earlier-commit> HEAD` exits 0. From the root list
  all changed paths with `git -c core.quotePath=false diff --name-only --no-renames --ignore-submodules=none <earlier-commit> HEAD`.
  Decode any quoted path and judge a deletion by the deleted path. Use the receipt's own head as `<earlier-commit>`
  for `commit-on-top`. On the pull request route, for a check the required hosted check runs, use
  `rebase-then-commit` if the draft's carry record corroborates the earlier rebase from the receipt's head to
  `via`. Use `via` as `<earlier-commit>` and list the paths from `via` to `HEAD`. The reader verifies ancestry
  and the complete path set for the commit-on-top stage. Failed ancestry or path comparison leaves the check owed.
  Rerun a check when the strategy names a changed path for it, its command or configuration changes, or it reads the
  changed commit history. Keep receipts for non-file inputs only when the strategy shows them unchanged. Investigate
  any uncovered path or contradicted mapping, record what the path affects and rerun each affected check.
- **A rebase onto a moved `main`.** Before Ready, only carry on the pull request route for a check the strategy
  says the required hosted check runs. Use `git merge-base <receipt-head> origin/main` as `<old-base>` and
  `git merge-base HEAD origin/main` as `<new-base>`. Require every row of
  `git range-diff <old-base>..<receipt-head> <new-base>..HEAD` to be `=`. Require both
  `git rev-list --merges <old-base>..<receipt-head>` and `git rev-list --merges <new-base>..HEAD` to print nothing.
  Require disjoint paths in `git diff --name-only --no-renames <old-base> <new-base>` and
  `git diff --name-only --no-renames <new-base> HEAD`. Exclude a shared generated path only if the strategy on
  `<new-base>` lists it and its rebuild command in the **Generated files** table. Log the rebuild with
  `node scripts/run-log.mjs` on the clean current head. It must exit 0 and leave
  `git status --porcelain --untracked-files=normal` empty. Keep sources in both comparisons. Commit a changed
  rebuild before settling checks again. A missing commit, failed comparison or rebuild, merge commit, unequal row or
  remaining overlap requires a rerun. Always compare from the receipt's own head, even after several rebases. A
  commit added on top shows as a new range-diff row on a later rebase, so that receipt reruns. For rebase carry
  the reader binds the commits and receipt, and the coordinator verifies these comparisons. After Ready, the required
  hosted check must corroborate carry on the exact delivery head, including a commit added after the rebase.

In the body record carry once per receipt head. `Carried from:` names that head, any intermediate rebased head and
the current head in order. `Changed paths:` names the commit-on-top paths and any findings for uncovered paths.
For rebase carry include both path comparisons, any generated exceptions and their rebuild commands. For a rebase
followed by a commit on top give both stages in order. `Carried receipts:` names each carried command. With no carry,
write `Carried from: none` and remove the other two lines, keeping `Changed paths:` with the starting commit and any
uncovered-path findings when investigated.

### Evidence for publication

From the clean head, use the same check arguments with `node scripts/job-evidence.mjs --render` or
`--render-evidence`. Use one `--publish-receipt <worklog-line-number>` for each approved raw receipt, including
every selected convergence receipt and any focused or discrimination proof to publish. Inspect each label, command
arguments, inline rerun reason and outcome fields for private details before selecting it. The indented
`reasons:` lines stay private. Only place the selected raw lines outside comments and code fences.

Use `--render` for selected, validated runner artifacts on this head. Pass `--tier`, the selected
`--review-attempt <name>` values and settled counts as applicable. For native Codex proof requiring coordinator
verification, use `--codex-native-verified` only after the
[native result check](codex.md#verify-the-native-result). For a validated manual review (including Windows and
own-family routes), coordinator-settled repair, carried review, documented fallback or seat unavailability, or
direct delivery, use `--render-evidence` with the validated Review record. Follow the
[review routes](review-routes.md) for the required evidence and declarations.

Exit 0 renders the selected receipts and current head, plus validated structured review output in full mode.
Evidence-only rendering leaves review validation to the session. Exit 3 or 2 emits no publishable blocks. Settle
owed checks under **Receipt reuse**, missing reviews under the authorized review route, and invalid inputs from
their diagnostics, then repeat the render. Use the template's slots and the saved-body and publication checks.

### The pull request route

1. Rebase onto `origin/main`. A rebase replays commits without the commit gate, so in the canonical repository each
   stop on a conflict in `.agents/factory-manifest.json` is settled at that stop: keep every entry and field either
   side adds or changes, taking either side's `sha256` where both changed the same one, and never work out a
   fingerprint by hand. Once that stop's other conflicts are resolved, re-record every fingerprint there as
   [Canonical recording](../../shared-files/SKILL.md#canonical-recording) says after a history replay, with
   `node scripts/factory-sync.mjs --write`, and stage the manifest before `git rebase --continue`, so the replayed
   commit carries it. Once the rebase finishes, run that command again: a manifest it changes means a replayed commit
   carries a stale fingerprint, a failure that is repaired by doing the rebase again from the job's head before
   it, settled as above, and never by committing the manifest alone, which the commit gate refuses while a file the
   commit leaves unchanged disagrees with the fingerprint at HEAD. Every later rebase below is settled the same way.
   Where the rebase stopped on a conflict in any file other than `.agents/factory-manifest.json`, the resolved files are
   reviewed again at the change's tier before the push.
   Settle convergence under **Receipt reuse** and refresh the saved evidence for this head as
   [Review and push](review-and-push.md#7-push-authorisation-owner-gate-two) says. Use ordinary `git push`. The hook remains
   active, except under a home, where [home-job.md](home-job.md) item 6 has the session run each check itself. For a push containing no main ref, it reuses qualified successful `scope=root` receipts for the current
   clean head only when every nondeleted pushed ref names that head, and runs lint without applicable evidence.
   Legacy unscoped, nested or unknown-scope evidence cannot qualify. Main-containing pushes, mixed pushes included,
   retain lint outside the setting-only case the hook's header defines; a push runs lint only,
   never the script suite. Runtime guards refuse `--no-verify` and hook-path overrides. A writable worklog
   cannot authenticate execution.
   Then push; `gh pr create --draft --title '<title>' --body-file <body>` with
   `Closes #<issue>` in the body. The external review is requested only for the sign-off tier in section 6, and only
   where the add-on is on; every other change goes straight to step 3. Move the card to `In review`.
2. For the sign-off tier in a repository that has turned the external review add-on on, read the `greptile` skill and
   follow it on the open draft. Use **Owner-directed skip** where it applies. Otherwise follow the allowance and
   request instructions. If the job removed the skill, read it from fetched `main` as section 6 says.
3. Verify the draft has current evidence, settled findings and threads, accurate review counts, and required
   run-log receipt lines outside comments and code fences.
   Apply [fallback revalidation](merge-on-evidence.md#fallback-revalidation).
   For the sign-off tier with the add-on on, require the reviewed head and a settled `COMPLETE` or `UNAVAILABLE`
   attempt, or use the
   [sign-off fallback](review-routes.md#sign-off-fallback-with-an-owner-skip). Rebase while draft, settle checks
   under **Receipt reuse** and push. On a moved head, refresh the saved and draft evidence after validating
   review for that head, revalidate any skip and repeat step 2 if needed.
   A coordinated Herdr job pushes here only as **Release while waiting** in step 4 allows, then reserves, takes the
   final rebase and publishes the
   draft's **Open** state as step 4 says before Ready. For a Codex Herdr job,
   continue with its [checked pull request route](herdr-job.md#deliver-a-pull-request) from `before ready` through
   confirmation. For other jobs, before each `gh pr ready <pr>`, take the step the `before ready` row of the Conventions
   table in `.agents/REPOSITORY.md` names. A row that is absent, reads "None" or still holds its "Starter:" prompt names
   no step. A declared check follows [Run before merge](merge-on-evidence.md#run-before-merge) before and after Ready.
   Otherwise judge automatic delivery again under **At push** in [Merging on evidence](merge-on-evidence.md).
   Revalidate any skip before Ready and merge. Use `gh pr ready <pr>` to start continuous integration (CI).
   A Claude Code Herdr job arms the pull request and holds its watch as step 4 says before
   [the pinned merge](herdr-job.md#the-merge-route). Other jobs without a declared check run the standalone
   `gh pr merge --auto --squash --delete-branch <pr>` so GitHub waits for the required `test` check.
   If CI needs a repair, use `gh pr ready <pr> --undo` before pushing; a coordinated job instead releases its
   reservation as **Release while waiting** in step 4 says, which orders its return to draft. Complete local repair evidence, settling the
   convergence checks under the Receipt reuse rule, and
   reassess the full pull-request diff against the section 6 tiers; repeat step 2 only when the external review is
   required. An unchanged-head CI retry needs no new review.
4. Watch it land. In an ordinary session, await the one owned watch command under the Waiting rule in "5. Build".
   In a coordinated Herdr job, use the runtime's tasks in the job terminal. Run each delivery command from the
   registered job worktree.

   **Reserve for the final rebase.** Only once the job's review is settled, every finding is closed and nothing waits on
   the owner, since a held reservation keeps every other ready job from delivering, run `node scripts/merge-watch.mjs --hold-delivery`; a Claude Code job runs it as
   `node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --hold-delivery`, and every later merge-watch command here
   takes the same pinned spelling. Start it in
   Claude Code with a background Bash task and keep its task ID. In Codex, start it with unified execution,
   `tty: true` and `yield_time_ms: 1000`, then keep the yielded holder session ID. A job that learns while its holder is
   still queued that it is no longer ready, a new finding, the marker or an owner question, ends that holder as
   **Release the reservation** says.

   Each delivery form reads the job's own `.agents/factory-settings.json` only for `herdr`, so a pull request may
   introduce a setting the pinned copy does not know: that read passes over a top-level key its copy does not know
   and still refuses every other fault the settings check finds at the top level of the file, and the pull request's
   own required check judges the new key. A key already on fetched `main` that the pinned copy does not know still
   stops publication: withdraw the job and start a fresh one from current `main`.

   Before readiness, [retire a finished delivery receipt](herdr-job.md#recover-stopped-delivery) as the receipt checks there describe.

   Run `node scripts/merge-watch.mjs --delivery-ready <seconds>` (pinned for Claude Code) as a local readiness wait for that same holder.
   Use 590 seconds unless the next active communication or observation deadline requires a shorter whole-second
   budget. This leaves up to ten seconds to deliver the result within Claude Code's 600-second Bash limit.
   In Claude Code, await it in foreground Bash. In Codex, resume a yielded readiness call with `write_stdin` on
   that readiness session, bounded by the active deadline. Continue on exit 0. On exit 75, report the waiting
   reason at the check-in and wait again on the same holder. On exit 1, follow
   [stopped delivery](herdr-job.md#recover-stopped-delivery) before proceeding.

   **Final rebase.** On exit 0, before fetching, recheck `node scripts/board.mjs --waits <card> --herdr` or use
   [Run before merge](merge-on-evidence.md#run-before-merge). A hold, failed command or new finding releases at once
   as **Release while waiting** says. Fetch `main` and rebase as step 1 says on every attempt. Step 1 of
   [the merge route](herdr-job.md#the-merge-route) says when the review stands. Where it stands, a pull request job publishes in this turn: it pushes with `git push --force-with-lease
   origin job/<issue>`, which changes nothing where GitHub already shows its head; brings into the saved write-up the
   external review records the `greptile` skill keeps in the published body, its allowance, requests and outcomes each
   with the head it named, and makes the one `Review:` line total every local and external round and disposition so far,
   then replaces the draft's body with it through `gh pr edit <pr> --body-file <body>`; attaches each screenshot again
   from the review folder of its head as [the visual reference](visual.md) says under **Attaching screenshots**; and
   verifies the pull request as below. On the direct route, the eligibility check, `<origin-main>`, `<head>`, the
   receipt settlement and the squash take the base and head this rebase leaves. If the push, body update, attachment
   or verification fails, the job releases as **Release while waiting** says and takes the **Final rebase** again on
   its next turn, starting from what GitHub shows.

   **Push-only turn.** A Claude Code job that armed since it last held, and whose external review add-on needs an
   attempt on its head that it has not settled, takes this turn instead of the final rebase once its local review is
   settled, every known finding is closed, except an external finding the `greptile` skill closes only once its fix is
   pushed, which this turn publishes and which counts as closed for its reservation and recheck, and nothing waits on
   the owner. It reserves and takes readiness and the recheck as **Final rebase** says, does not rebase, pushes its
   local head with `git push --force-with-lease origin job/<issue>` unless GitHub already shows it, replaces the draft's
   body and attaches its screenshots again as **Final rebase** says, and ends its holder as **Release the reservation**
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
   [stopped delivery](herdr-job.md#recover-stopped-delivery).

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
   Pushes and draft-body edits wait for its next reservation. Repair and review stay local until **Final rebase**
   or **Push-only turn**. Otherwise it releases
   as **Release the reservation** says and waits until the holder has ended. Once the answer arrives, or the repair is
   done and its review settled with every finding closed, it reserves again as **Reserve for the final rebase** says and
   takes the **Final rebase** with its open draft rather than opening another. A stop for a job waiting for a machine it
   can start itself keeps the reservation and the pull request ready, as **Merge watch results** says.

   **Merge watch results.** Use the pull request number for `<pr>`. The watch requires `cli/gh-webhook` and repository
   admin access. If either is missing, it stops with a reason and does not poll. It exits 0 only on merge or when
   required checks pass on a held Claude Code Herdr job's head. Otherwise it exits 1 and prints the reason last:
   closed, a failed required check, blocked or behind, an unknown required set, no test run started for the head
   commit within 10 minutes while a required check has not reported, a test job queued with no runner for 15 minutes,
   no event route, a forwarding webhook left on the repository that no watch can prove its own (the reason names it
   and the command that deletes it), another watch running for the repository, or a `gh` failure. The ordinary command is:

   ```sh
   node scripts/merge-watch.mjs <pr>
   ```

   On `stopped by SIGTERM` or a coordinated watch's `SIGTERM`, run `gh pr view <pr> --json state`. If it reports
   `MERGED`, run closeout. Otherwise, repair per step 3.
   Run `closeout` in the same session on confirmed merge. Its approval already holds. Coordinated jobs send the
   [merge note](herdr-job.md#after-the-merge) afterward. On failure, blockage or closure, report the reason and
   repair per step 3. Coordinated jobs use the owner menu when a stop needs the owner.

   Follow the action for the stall reason.

   - **No test run created.** A coordinated job, whatever retry the watch prints, goes straight to **Release while
     waiting** and then **Reserve for the final rebase**, its review standing where the head has not moved. Any other
     job returns the pull request to draft with `gh pr ready <pr> --undo` to cancel the queued merge, follows step 3
     again from its `before ready` step, then uses this step's watch command for the same runtime; step 3 covers an
     unchanged-head CI retry.
   - **A job waiting for a machine.** The stop names the job and its runner labels. Start that runner where the
     repository says how, then run the watch again once the runner is up, never marking the pull request draft for this
     stop. Where only the owner can start it, a coordinated job first releases as **Release while waiting** says, which
     returns the pull request to draft, and then tells the owner which machine is offline and what it waits for; any
     other job tells the owner and keeps the pull request ready.
