# Merging on evidence

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 7. Push authorisation: merging on evidence

A job started from a `Ready` card holds gate two's yes when its evidence does, as `AGENTS.md` says under "Owner
gates": it delivers through section 8 with no question, unless the level below holds every card or a wait reason holds.
A Herdr job, on either runtime, ignores the level and every wait reason but three, as **A Herdr job** below says.

A direct local GitHub start has the same eligibility only when this session retains the actual owner's explicit
named or table pick in the local claimant's chat and the exact exit-0 winning claim address for that repository and
card. A launcher prompt, board comment, claim or summary alone is not the owner's pick. Before the first automatic push
judgement and before each automatic ready judgement for that job, repeat the complete card and board reads in
[claim-reads.md](claim-reads.md), passing the bound repository explicitly as `--repo` to the issue read and typing its
owner and repository as literal values for `-F owner` and `-F repo` in the GraphQL board read. Use the same bound
repository for both reads. Match the configured project in the board read. Corroborate the original winning claim: the card is `OPEN`,
the matching board placement is `In progress` before first push or this job's own `In review` before ready, the current
assignees include the winning claim's author, and the exact claim address still appears as a current `Claim:`. A
withdrawn or superseded claim cannot qualify; another currently plausible claim makes ownership ambiguous until
resolved, never assumed to have won. Check existing holds through the existing rules.

If ownership is lost or cannot be corroborated, stop delivery and surface the reason without board writes that imply
ownership, including `Awaiting push`; leave an open draft in draft before ready. If ownership is corroborated but the
human-pick witness is unavailable, use the existing explicit push-authorisation route. Every wait reason and recorded
approval still applies.

**The level.** `waitForOwner` in `.agents/factory-settings.json` on the fetched `main` sets when finished work waits
for the owner. `when-needed` lets work merge on its evidence; `on-screen` does the same except for work on screen,
which waits for the owner's yes; `always` holds every card for the owner's yes, and is what an absent file or key
means. Any other value, and a settings file still holding the retired run setting it replaced, is refused by name, and
a level that cannot be read is never `when-needed` or `on-screen`.

**The wait reasons.** Eight reasons hold finished work for the owner. Five are judged from the saved write-up at `HEAD`
with its HTML comments and fenced code blocks taken out; `settings` comes from the pull request's settings file, and the
other two from the level and from the card.
`WAIT_REASONS` in `scripts/lib/merge-evidence.mjs` holds them, in the order they are reported:

| Reason | Holds when |
|---|---|
| `check` | the saved write-up shows a `Failed:` or `Untested:` line other than `none` no approval below covers, no single valid and settled review line, or a review declaration that fails the check contract. When judging an open pull request, the published body can also hold `check`. A required check that fails or never reports also blocks the merge on GitHub. A declared check holds under [Run before merge](#run-before-merge) |
| `screenshot` | the saved write-up shows neither "no visual change" nor a `screenshot-<n>` file in the review folder; at a run session's ready and merge, also a screenshot whose image the pull request body does not carry, as [visual.md](visual.md) says under **Attaching screenshots** |
| `beyond-card` | the saved write-up shows a `## Not done` section other than exactly `Nothing`, which block 3, "What a yes accepts", shows |
| `sign-off` | the saved write-up shows a review line whose tier is `sign-off` |
| `hard-to-undo` | the saved write-up shows an `Undo:` line reading `hard` |
| `on-screen` | the level is `on-screen` and the saved write-up does not say "no visual change", so work with a screen change waits even where its screenshot is saved |
| `settings` | the pull request's settings file differs from fetched main's by a Tier 3, Tier 4, untiered or unknown change that the owner's approval at its head does not cover |
| `show-me-first` | the card carries the marker, at every level and however clear the write-up |

**The marker.** The owner holds a card for a look before it merges by giving it the `show-me-first` label. Only the
owner decides to mark a card. It is his way to be shown screen or usability work. A session adds the marker only when he
tells it to, never for a reason of its own; anything else it needs from him is a question in its menu. A card that
carries it never merges on its evidence, and a card whose marker cannot be read is not judged clear.
For a reviewer fallback the owner approved, follow the [owner-approved primary
fallback](review-routes.md#owner-approved-primary-fallback).

**A Herdr job.** A coordinated Herdr job on either runtime merges a card taken from `Ready` with no owner question,
including after a repair. Only `check`, `screenshot`, `settings` and `show-me-first` hold it. A declared check follows [Run before merge](#run-before-merge).
`waitForOwner`, the review tier (`sign-off` included), `hard-to-undo`, `beyond-card` and `on-screen` hold nothing. The `settings` hold clears only on the owner's approval of that change, as [A Herdr job](owner-answer.md#a-herdr-job) says.
`node scripts/board.mjs --waits <card> --herdr` prints that verdict, and the guard reads the marker at the job's
ready and at its pinned merge. The marker waits for one yes, which is the owner removing the label, himself or
through the Herdr coordinator on his own message, and that yes carries through every later repair. A deferral and a
settings change each wait for their own question, whose approving picks are the only menu answers that approve; no note
or comment does, as [A Herdr job](owner-answer.md#a-herdr-job) says. The route is
[the merge route](herdr-job.md#the-merge-route). The
merge report and the queue say where only a merge's route decides: a Herdr job merges past `sign-off`, `hard-to-undo`,
`beyond-card`, `on-screen` and the every-card level, and every other route waits for them.

**The `check` contract.** A valid review line is one line in the base or the add-on form the Review section of
[the pull request template](../../../../.github/pull_request_template.md) defines, with `rounds` at least 1 and counts
with no leading zeros. It is settled when `raised` equals `fixed` plus `dismissed` plus `deferred` and `deferred` is 0,
so a true finding left unfixed waits, except an upstream finding as **Repair** under "6. Verify and review" defines
it, which no count includes; the add-on's counts must also nest as the template says, or the work waits.
A Herdr job's verdict lifts the `deferred` hold, and each disclosed `Failed:` or `Untested:` line's, only where the owner's approval covers them:
the `fabraik/owner-deferral` status on HEAD, or one carried to it, names the same deferred count and the review fingerprint [A Herdr job](owner-answer.md#a-herdr-job) defines. An approval carries from an earlier head only within the pull request it names, only where git shows the identical change at both heads, and only where GitHub shows the earlier head was that pull request's just before a force push. The body holds exactly one line reading `## Review`, the heading of its last section, and keeps the Decision card at the end of Evidence; a body without that line, or with a line above it holding `]:`, as a link or footnote definition does, cannot be approved, and its judgement stops as unreadable. A sign-off fallback still needs `deferred=0`.
`--before-merge` and the guard require it of both the saved write-up and the published body, so a
changed, added or dropped finding holds `check` again. Every other `check` cause holds as before.
[The merge route](herdr-job.md#the-merge-route) gives the delivery sequence.

A declaration of how the review ran holds `check` except for a valid
[Codex primary fallback](review-routes.md#codex-primary-fallback), a valid
[Claude Code primary fallback](review-routes.md#claude-code-primary-fallback) or a valid
[Antigravity Claude fallback](review-routes.md#antigravity-claude-fallback).
Each of those lines also stands with `cause=owner-approved`, on the same conditions, under the
[owner-approved primary fallback](review-routes.md#owner-approved-primary-fallback), and the Claude Code line with
`cause=setting-approved` at the `code` tier outside a Home job where fetched `main` authorizes it.
For the Antigravity fallback, validated fetched
`main` must authorize cross-family review in both runtimes and name the model in `claudeReviewFallback`. For the
`code` tier, the saved declaration suffices for the review part of `check` before publication. When judging an open pull request, a fallback in either copy
requires the same valid declaration in both the saved write-up and published body. A missing or different
fallback declaration holds `check`.

For the `sign-off` fallback, the board judgement and owner queue use the saved write-up, the job worktree's
current `HEAD` and validated fetched `main` settings. Those settings determine which form applies. Use the
[owner-skip form](review-routes.md#sign-off-fallback-with-an-owner-skip) with the add-on enabled and the
[six-field form](review-routes.md#sign-off-fallback-with-the-add-on-off) with the add-on off. The
Antigravity declaration also stands alone with the add-on on after a [completed external
review](review-routes.md#sign-off-fallback-after-a-completed-external-review). Before ready and merge, the
judgement requires matching visible declarations and the full current reviewed commit in both copies. The visible
review line must also match for every Antigravity sign-off form. With the add-on off, the visible six-field review
line must also match. A missing, stale, malformed or mismatched claim holds delivery. The
exception clears only the reviewer part of `check` on the pull request route. Direct squash delivery keeps the
ordinary `check` hold, and all independent holds still apply.

The historical merge report reads the settings at the merge commit's first parent, except for a Home's enrolled
project, whose merge was judged under its Home's settings: there a merge with no recorded wait reads `unread`. A recorded wait or an independently
established hold that applies on every route keeps its outcome. An otherwise eligible published sign-off fallback
reads `unread` when the report cannot establish both matching saved proof and the reviewed pull request head at delivery.

`Untested:` names each applicable check with no result for the merging head under
[Receipt reuse](deliver.md#receipt-reuse), except one the required `test` check runs; a test the testing strategy
lets skip on a platform lacking the facility it tests goes once under `## Not done` instead. A write-up missing its
`Failed:` line, its `Untested:` line, an
`Undo:` line reading `easy` or `hard`, or its `## Not done` section, or one giving `## Review` or `## Not done` twice,
is unreadable, never clear.

**The judgement.** `node scripts/board.mjs --waits <card>` (with `--herdr`, the verdict for a Herdr job), run in the job's worktree, takes a card number. It reads the level and the saved write-up of the card at `HEAD`, then the board for the
card's marker, and no pull request, except that a Herdr job's deferred finding can need its card's one open pull request, pushed as [the merge route](herdr-job.md#the-merge-route) says. It prints `merges <card>` where nothing holds, or `waits <card>: ` followed by the
held reasons in that order and, at `always`, the line `every card waits for you: waitForOwner is always`, joined by a
semicolon and a space. It exits 0 for a judgement, 1 with its usage for a rejected argument, and 2 for a level,
write-up or board it cannot read, or a card the board does not hold, naming it on stderr as `unreadable <card>:
<cause>`. The session runs it; the git guard does not. A held reason stops a pre-approved run's card session for good: no
card record clears it, so the owner answers in the run session, which shows and delivers the work as **Batch review**
under "7. Push authorisation" says.

**At push.** Once the review folder is saved at `HEAD` as Saved write-up says, run the judgement. For a declared
check, use [Run before merge](#run-before-merge) for this and every later delivery judgement.

- `merges <card>`: nobody is asked. The identity Saved write-up gives is written to `shown-hash` all the same, and
  section 8's checks of that folder apply as for a yes. The body's `Decision card` block carries the card on GitHub,
  and on the direct route the commit message carries it. Section 8 runs. Before each `gh pr ready <pr>` the folder is
  saved again where `HEAD` has moved and the judgement runs again, and a `waits` line there is handled as the next
  item says, after `gh pr ready <pr> --undo` where the pull request is ready. After the merge, the session shows the
  owner blocks 1 and 2 of the decision card, each screenshot inline, with the pull request's address, then runs
  `closeout`.
- `waits <card>: <reasons>`: for a Herdr job, a `check` or `screenshot` hold is repaired in the job and judged again,
  except that a finding the owner may defer and a `settings` hold ask their own question,
  as [the merge route](herdr-job.md#the-merge-route) says. Any other hold takes these steps: move the card to
  `Awaiting push`, post the comment `Waiting for you: <reasons>` on the card with the reasons printed, and show that
  line in chat directly before the decision card, then ask the question.
- Exit 2: a write-up the judge cannot read is repaired to the template, saved again and judged again; a level it cannot
  read stops with what the command printed. Nothing is delivered on an unread judgement.

**Rebuilt work.** Work rebuilt on an owner's change request merges without being shown again where the fix path of
**Owner answer** in [owner-answer.md](owner-answer.md) admits it, so its write-up lists no new reason to wait.
Where the path does not admit it, or the owner asked to see it, the write-up lists that request, in the owner's words,
as its first Not done item, so it waits under `beyond-card` and the owner sees it again.

**Holding work back.** The owner prevents automatic pickup by leaving a card out of `Ready`. After an explicit
direct start, the owner holds delivery by marking it
`show-me-first`, and holds every card by setting `waitForOwner` to `always` on `main`. The marker is read at push, before each
`gh pr ready <pr>` and by the guard at a run's ready and merge; a marker set after the merge is queued with `--auto` is
not read, so the owner stops that merge with the Disable auto-merge button on the pull request page. A held card with
no visual change shows `no visual change` in place of a screenshot, as its decision card already does.

**What the guard checks.** At a run session's `gh pr ready` and `gh pr merge` the guard reads the card's
`show-me-first` marker, refusing while the card carries it or its labels cannot be read. In every session, run or not, a
`gh pr ready` (not `--undo`) and a `gh pr merge` also read the `settings` hold on the pull request they target: the one
selector the command names, or the current branch's. The guard judges the head GitHub reports for it, which must be
local, and refuses a settings change past Tier 2 that the owner's approval at that head and policy does not cover. A
merge, `--auto` or not, must carry `--match-head-commit <that head>`, so GitHub refuses the request where the head has moved since the guard judged it; a push after an auto-merge is armed is not judged again, as below. The
guard also refuses a raw write of the `fabraik/owner-settings` status in every session and a Herdr job's own
`approve-settings`. For a Herdr job it also
refuses unless the pull request's head is `HEAD` and the saved write-up and the published body each name `HEAD` on
their one `Reviewed commit:` line. At a Herdr merge it also refuses an owner-deferred finding the owner's approval, at `HEAD` or carried to it, does not cover, as **The `check` contract** above says. It reads no other wait reason than the marker and the settings hold: the session judges those, and only the fresh review and the published body show that the write-up is true.

**What the settings hold does not stop.** Under one shared GitHub login the hold is an accident-catcher: a deliberate bypass, a
spelling the guard does not read, a write through the web page or the API, or a permission mode that skips prompts is
not stopped. The hold is judged at ready and at enqueue; a settings change landing on `main` between enqueue and merge is
not judged again, because the merge queue's required check does not read it. A commit pushed to a pull request after its
auto-merge is armed is not judged again either.

## Fallback revalidation

If either the saved write-up or published body declares the Antigravity Claude fallback or the [Claude Code primary
fallback](review-routes.md#claude-code-primary-fallback), or any [owner-approved primary
fallback](review-routes.md#owner-approved-primary-fallback), `setting-approved` included, require the same literal declaration in both copies.
Each copy must meet the [check contract](#7-push-authorisation-merging-on-evidence) for the
head being delivered. Re-read both copies and repeat this check before Ready, before ordinary merge submission
(including an auto-merge request), and during the Codex Herdr revalidation. For `setting-approved`, also re-read the governing policy at each of those points.

## Run before merge

Use this pull request route when the card requires a declared check that can run after Ready and finish before merge.
For example, a Windows comparison can run on the reviewed pull request head. A release run that needs already merged
code cannot supply this evidence.

### Evidence record

In each body, put one unindented `Run-before-merge:` line under `## Evidence`, outside comments, code fences and
collapsed sections. Put the full lowercase reviewed commit and the three check summaries there too. Keep the
structured line in Evidence alone. Name the pending check in plain language on the Decision card and copy the three
check summaries into that block.

```text title="Pending evidence"
Reviewed commit: 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e
Untested: run-before-merge
Run-before-merge: Windows comparison | pending
```

Use exact case, field order and single spaces around each `|`. The check name begins with an ASCII letter or digit
and continues with ASCII letters, digits, spaces or `._()/+-`, with no trailing space. Use an `https://` result link
with a dotted ASCII DNS host, a nonempty path using letters, digits and `._/-`, and an optional fragment using
letters, digits and `._-`. Verify the result behind the link yourself. The board judges the record without fetching
the link.

When the check finishes, replace the pending line with the applicable settlement line and keep it permanently.
Set `Untested: none`, name the check and actual outcome on `Passed:` or `Failed:` as applicable, and update the
matching Decision card summaries. Replace its pending sentence with the actual outcome.

```text title="Alternative settlement lines"
Run-before-merge: Windows comparison | passed | 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e | https://github.com/example/project/actions/runs/123
Run-before-merge: Windows comparison | failed | 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e | https://github.com/example/project/actions/runs/123
```

### Before Ready

At push judgement, marker wakeup, reservation and rebase rechecks, and immediately before Ready, run
`node scripts/board.mjs --waits <card> --before-ready`. Add `--herdr` only for a coordinated Herdr job.
From a home use the [registered worktree forms](home-job.md). Keep the same rules for ownership, authorization,
review and screenshots. Read the pull request draft before Ready and verify that its reviewed commit and record
match the saved write-up and the head about to become Ready. Revalidate any recorded skip and any approval of the
saved identity before Ready. Keep the approved original for the settlement comparison. On a same-head redraft
with a settled pass, revalidate that original identity and the settlement-only diff before Ready again.

A clear verdict exits 0 and prints `ready <card>: run-before-merge pending` or `ready <card>: run-before-merge passed`.
Use it in place of the ordinary clear verdict at the same delivery decision. Bare `--waits` holds a declaration
under `check`, even with a pass. A coordinator restart may use the bare verdict for the first marker read, then
continue with the phase verdict. On either phase, a missing or invalid declaration holds under `check`.
A holding line is `waits <card>: <reasons>`. An unreadable judgement exits 2 with a diagnostic on stderr and no stdout.

Independent owner holds follow the ordinary approval route. For an explicitly approved ordinary job, a phase verdict
may still list reasons covered by the approval for that version, such as the fetched `waitForOwner` level. Continue
only if the verdict exits 0 and every listed reason is independently covered by that approval. A `check`,
`screenshot`, `settings` or `show-me-first` hold still stops this route. An approval cannot stand in for a phase verdict or
a matching record. Use [Owner answer](owner-answer.md) for the marker wakeup.

If the marker makes the pull request return to draft, keep a matching pass for the same reviewed commit in both
copies. Once the owner removes the marker, use the Ready verdict again and reuse that pass. A changed commit or
a card requirement for a fresh execution calls for matching pending records before Ready and a fresh run afterward.

### After Ready

Start the pending declared check after Ready alongside the required checks. Note the Ready time and use the earlier
of 25 minutes from Ready or the card's deadline. Bound each wait by the remaining time in that combined budget.

**Ordinary and pre-approved jobs.** Poll and watch required checks as steps 2 and 3 of
[Deliver a pull request](herdr-job.md#deliver-a-pull-request) say. A home uses its own scoped commands in
[Job under a home](home-job.md). Keep the pull request Ready when one result arrives first. Use this sequence
instead of the ordinary auto-merge and its watch.

**Codex Herdr jobs.** Use the same polling and watch in [Deliver a pull request](herdr-job.md#deliver-a-pull-request).
Keep the reservation and the same Ready pull request through both results, including when either finishes first.

**Settle the record.** Verify the actual result and receipt against the reviewed head. Save the settlement in the
local write-up with its local screenshot references intact. Use the current verified published body to prepare
the publication, preserving its attached screenshot links byte for byte. While the same head is still Ready, publish
with `gh pr edit <pr> --body-file <body>`. Read back the published body and compare each updated body to its
own original. The only changes are the
declaration, matching result summaries and receipt. For an approved version, verify the original saved identity
against the approval and verify this bounded change before merge. Keep the same Ready attempt and authorization
for this settlement, with no new owner question. A reservation holder publishes while holding.

A Claude Code Herdr job uses the pinned arm and held watch under **Watch a Claude Code Herdr merge** in [Deliver](deliver-reserve.md). Start the pending declared check after Ready alongside the required checks. Keep the same reservation and Ready pull request if either finishes first. The combined watch ends at 25 minutes from Ready or the card's earlier deadline.

Verify the result on the armed head. While that head is still Ready and the reservation is held, save the settlement and publish the matching body with `gh pr edit <pr> --body-file <body>`. Limit the edits to the declaration, result summaries and receipt. After the held watch succeeds and both copies show the pass, run `node scripts/board.mjs --waits <card> --herdr --before-merge <pr>`. Submit the existing pinned merge only on exit 0 with `merges <card>` and after the existing delivery checks.

A failed result holds merge and is recorded as failed. On silence at the deadline, keep the pending record, report the missing result and pause automatic delivery. A failed watch, moved head, failed publication or holding or unreadable verdict also holds merge. Follow **Release while waiting** and **Release the reservation** in [Deliver](deliver-reserve.md). Confirm the exact draft and empty merge queue with auto-merge off before releasing. Stop any active watch and await its cleanup before ending the holder. If custody cannot be settled, use the existing stopped-delivery recovery.

### Merge or return to draft

After the complete required set succeeds and both copies show the pass, run
`node scripts/board.mjs --waits <card> --before-merge <pr>` with the bound pull request number. Add `--herdr`
for a coordinated Herdr job, or use the home command with `--project` and `--worktree` as applicable. The verdict
compares the full matching pass and both reviewed commit lines with local `HEAD` and the open, Ready pull request
head, from `job/<card>` into `main` in the bound repository. It requires an empty merge queue and auto-merge off.

Require exit 0 with `merges <card>`, or only the independently approved owner holds described under **Before Ready**
for an explicitly approved ordinary job. Reconfirm the approved head, the evidence edits, any recorded skip and the
absence of the marker. Submit the standalone
`gh pr merge --squash --delete-branch --match-head-commit <head> <pr>` with the literal full head and pull request
number. A home uses its pinned form with `--repo`. Confirm GitHub shows it merged before closeout. A Herdr job
keeps its reservation until its route confirms the merge or hands back a safe draft.

On failure record the failed result on that head. On silence at the deadline keep matching pending evidence,
report the missing result and pause automatic delivery until the cause is resolved. A moved head, a required check
that fails or does not settle, a failed publication or any holding or unreadable verdict stops submission.
Return the exact pull request to draft with `gh pr ready <pr> --undo` and confirm an empty merge queue and auto-merge
off before releasing any reservation. A Claude Code holder stops any active watch and awaits cleanup before
ending the holder. Follow the custody order in [Deliver](deliver-reserve.md) under **Release while waiting**
and **Release the reservation**. If custody cannot be settled, use [stopped delivery](herdr-recovery.md).
For a required runner confirmed offline that only the owner can start, use the existing runner recovery to ask once
after restoring draft and releasing any reservation. Any unrelated change after Ready returns through the review
and final-rebase route. A marker hold follows the owner route and preserves a matching same-head settlement.

## Baselined checks

A local check that already fails on `main` may compare itself with a baseline file its repository commits, through
the tool's own baseline or suppression feature or a small wrapper the repository owns. The repository's testing
strategy declares each such check on one line, `Baseline: <command> reads <path>`, with the path relative to the
repository root. Every Git command here, base selection included, runs with `GIT_NO_REPLACE_OBJECTS=1`, so a
replacement ref cannot stand in for a commit or its contents. The job's base is the commit `git merge-base HEAD <main>` prints, where `<main>` is the commit
`git rev-parse --verify --quiet refs/remotes/origin/main^{commit}` prints after a fetch. The declaration and the
baseline count only as they stand at that base, never in the working copy, so a job's edit, repoint or removal of
either decides nothing until it merges, and a job that adds a diagnostic to the baseline fails its own check. The
comparison requires `git ls-tree --full-tree --format='%(objectmode)' <base> -- <path>` to print `100644` or
`100755`, so a link or a folder is refused, and takes the bytes from `git show <base>:<path>`. The command exits 0
only when the underlying checker completed with a valid result by its own exit and output contract and found no
diagnostic beyond that baseline, each occurrence counted on its own. It exits non-zero on any new diagnostic, on a
checker that fails to start, crashes or gives output it cannot read, and on a baseline that is missing, not a
regular file or cannot be read. Before the plan, the job reads the declarations from the testing strategy at the
base with `git show` and runs the same `git ls-tree` at the base for each declared path. Anything but `100644` or
`100755` stops the job, because the check would otherwise fail at delivery for a reason the job did not cause: the
session tells the owner which declared baseline failed and what the command printed. At delivery every check declared at the base runs, whether or not the job's copy still declares it, as an ordinary
convergence check: its receipt's exit code puts it on `Passed:` or `Failed:`, and Receipt reuse
in [deliver.md](deliver.md) decides when it runs again. A `Passed:` entry for it names its baseline path in the
repository, never a local log. A failing check with no declaration at the base stays on `Failed:`. A required check
keeps its authority whatever a baseline holds.
