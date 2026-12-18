# Review routes

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## Plan review

Where a Codex-built job's Claude Code `plan-reviewer` dispatch is evidenced out of usage, unauthenticated or failing
and the [Antigravity Claude fallback](#antigravity-claude-fallback) is eligible, run it first. Run this family's own
`plan-reviewer` natively by `cross-review` section 4 if authorization is declined, or if the other family's provider
has an evidenced outage and that fallback is ineligible or did not complete. The pull request body records
“&lt;seat&gt; reviewed the plan; &lt;reason&gt;; the cross-family plan review was therefore not met”, with the refusal or
unavailable provider and its evidence as the reason. That record is the whole exception: an undeclared substitution
is a skip. A review that failed or was capped for any other reason is diagnosed and run again, never substituted or
claimed clean.

In a repository whose settings file names one runtime, run its own `plan-reviewer` natively and record
“&lt;seat&gt; reviewed the plan; &lt;reason&gt;; the cross-family plan review does not apply”, naming the single runtime as the
reason. An undeclared single-family review is a skip.

## The review of the final tree

For each primary-only dispatch here, use `cross-review` section 1's frozen inputs, pending list and validation,
with one fresh native context and the primary seat's configured settings. For a Codex primary, follow the
[Codex review routes](codex.md#codex-review-routes) with the frozen review dispatch from
`cross-review` section 1. These routes proceed on the one validated result.

After an evidenced Claude Code primary outage on a Codex-built job, use the [Antigravity Claude
fallback](#antigravity-claude-fallback) where eligible, then the [Codex primary fallback](#codex-primary-fallback) if
Antigravity is ineligible or did not complete. Retain any valid supplemental evidence and keep its findings private
from either retry. After an evidenced Codex primary outage on a Claude-built job, use the [Claude Code primary fallback](#claude-code-primary-fallback).
Where the primary cannot review for any other cause, use the [owner-approved primary
fallback](#owner-approved-primary-fallback).
Record in the pull request body which family reviewed, which was unavailable, how that was established, and that
the cross-family gate was unmet. This route launches only a primary. An undeclared substitution is a skip.

In a repository whose settings file names one runtime there is no other family: the same `reviewer` charter runs on
this family's own seat, in a fresh context, and the pull request body records which family reviewed, that the
repository runs that runtime alone, and that the cross-family gate therefore does not apply. That recording is the
whole of the route: a single-family review the body does not declare is a skip. It runs one primary pass and no
supplemental pass.

When cross-family authorization is declined, run one configured primary `reviewer` on this family's own seat and no
supplemental pass. Record that cross-family review was not authorized and the cross-family gate therefore not met.

Where the `code` tier in "6. Verify and review" gives a change of release notes alone one primary pass, run the other
family's primary `reviewer`, dispatched as `cross-review` section 1 says for that family's seats, and no supplemental
pass. Cross-family authorization, the declined-authorization route and the primary-unavailability routes above apply to
it unchanged. The pull request body records the admission under `## Merge Danger`, as that section says, never as a
declaration after the review line.

On the normal authorized dual-runtime route, if only the supplemental pass is unavailable through login, rate limit
or service interruption, retain the completed primary evidence and declare the missing supplemental pass. Add no
same-family supplemental substitute. Directly after the review line, outside the collapsed findings block, write the declaration as plain body text without code fences:
```text
Supplemental review not completed: <seat>; <reason>; the supplemental cross-family review was not met.
```
Name the seat and evidenced cause. This declaration applies only where the supplemental pass is normally required, never
to the single-runtime, cloud, declined-authorization or primary-unavailability fallback routes or the release-notes
one-pass route.

For result validation, use `cross-review` section 1. The [merging-on-evidence judgement](merge-on-evidence.md)
still holds these declared limitations.

Where the add-on is on, a `sign-off` tier diff whose other family is unavailable and whose external review attempt
settles as `UNAVAILABLE` by either of the routes section 8 step 2 points to proceeds on the substituted pass plus that
record, both declared in the pull request body, because there is no further reviewer to wait for.

In a repository that runs one runtime the `sign-off` tier's first pass is the single-family review above, declared the
same way, then the external review where the add-on is on; where that review settles as `UNAVAILABLE` it proceeds on
that pass plus that record, both declared.

On route `light-code`, which `node scripts/job-evidence.mjs` prints on the lane line, the review floor is `code`: the
route lowers no review. Its first Full attempt also runs `review-pair` with `--shadow-light`, valid only with
`--seats both`, which launches one more `reviewer-supplemental` on the reviewers' family, pinned to a cheaper model, in
the same frozen run. The shadow is a cross-family pass under the Cross-family authorization rule in [6. Verify and
review](review-and-push.md#6-verify-and-review): where authorization is not recorded and the owner has not said yes for
this job, the shadow does not run and the evidence line reads `Light shadow: not run`. A Home job runs it from the Home
root with `--project <name>`. The shadow writes under `<branch>-light-shadow/`, never satisfies a required review seat
and never changes the evidence status; `job-evidence` adds its `Light shadow:` line to the evidence block.

### Antigravity Claude fallback

Use this fallback for a Codex-built job on the already-authorized dual-runtime route when the actual Claude Code
dispatch of `reviewer`, `plan-reviewer` or `security-reviewer` reports a usage limit, a login failure or a service
interruption, the session records that observation, and fetched `main` settings name both runtimes,
`crossFamilyReview: true` and `claudeReviewFallback`. Read the settings as the [reviewer preflight](reviewer-preflight.md) does, never from
the job tree. Diagnose other dispatch failures under the seat's existing rerun rules. For an ineligible outage or
an Antigravity attempt that does not complete, follow the [Codex primary fallback](#codex-primary-fallback) where
eligible for `reviewer`, the own-family [plan route](#plan-review) for `plan-reviewer`, or the own-family route of
[Security review](#security-review) for `security-reviewer`. An absent `agy` executable, failed invocation or
invalid result leaves the Antigravity attempt incomplete.

For an eligible primary `reviewer`, retry with the [review runner](../../cross-review/SKILL.md#run-the-pair) from
the same clean committed tree. Confirm the base and head still match the original attempt. Use a fresh attempt name
and point `--card`, `--plan` and `--settled` at that attempt's frozen inputs. Reuse the issue, pending text and
context input if supplied.

```sh
node scripts/review-pair.mjs --issue <n> --attempt <fresh-name> --writer codex --seats primary --claude-fallback \
  --card <original>/card.md --plan <original>/plan.md --settled <original>/settled.md --pending <same-text> --evidence <file|none> [--context <same-file>]
```

Read the runner's validated primary outcome from the new attempt. Keep the original supplemental output private
and give the retry only the frozen shared inputs. A Home job runs this from the Home root with `--project <name>`
added, as [Job under a home](home-job.md) says.

When the runner is unavailable, use a fresh [verified private reservation](codex.md#private-attempt-reservation) for
the manual primary retry on the same frozen inputs. The `plan-reviewer` and `security-reviewer` use this manual
Antigravity invocation too. Run the installed `.claude/agents/<seat>.md` through `agy` with the model
`claudeReviewFallback` names and the sandbox, disabled slash commands, session-only read-only policy and
`stream-json` invocation under [Optional Antigravity supplemental review](#optional-antigravity-supplemental-review).
For a primary retry with a peer, use the original supplemental output path as `<peer-out>`. Tell the reviewer
to leave that folder and its findings unread. For a seat with no peer, omit the peer-directory entry from the policy.
Give the prompt the seat's role and frozen inputs. For `reviewer` use the base,
head, card, plan, pending list, settled list and any original context. For `security-reviewer` use the base, head,
card, plan, pending list and settled list. For `plan-reviewer` use the card and plan. Direct it to read its charter,
`docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md` and the Surfaces and standing security guarantees at the end
of `AGENTS.md`. Give the reviewer no output path. Ask it to return its complete JSON verdict and
completion line in its final message.

Every seat's result needs the `result` event's `status` of `SUCCESS` and a nonblank `response`. Then each seat's own
verdict: `reviewer` the [JSON review object](../../cross-review/SKILL.md#dispatch-barrier-and-validation) and the
closing line `review delivered in full`; `plan-reviewer` its envelope and the closing line
`plan review delivered in full`; `security-reviewer` `findings`, `dismissed`, an empty `open` array and the closing
line `security review delivered in full`. The session validates the seats whose result no command validates, as the
charters say.

Records:

- `reviewer`: write the declaration below as the Codex primary fallback's slot and visibility rules direct, with the
  `code` tier and both `sign-off` forms of that section. It names the ID `claudeReviewFallback` holds, and the
  [check contract](merge-on-evidence.md#7-push-authorisation-merging-on-evidence) accepts it only for that ID. For the
  `sign-off` tier with Greptile on, the declaration alone, with no `Greptile review:` line, also stands where the
  add-on review line is settled with at least one external round; the Codex line does not.

```text
Primary review fallback: completed=antigravity model=claude-opus-5-5-high unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.
```

Start the observation after `evidence=` with a visible letter or number.

- `plan-reviewer`: record “plan-reviewer reviewed the plan on Antigravity with &lt;ID&gt;; Claude Code was unavailable:
  &lt;CAUSE&gt;, &lt;EVIDENCE&gt;” inside the collapsed Review findings block, never in the declaration slot. The
  cross-family plan review is met.
- `security-reviewer`: record “security-reviewer ran on Antigravity with &lt;ID&gt;; Claude Code was unavailable:
  &lt;CAUSE&gt;, &lt;EVIDENCE&gt;” inside the collapsed Review findings block, never in the declaration slot. The
  cross-family security review is met.

The classifier validates the shape of the `reviewer` declaration; the reviewer verifies the outage and the verdict.

### Codex primary fallback

Use this fallback on the already-authorized dual-runtime route when the actual Claude Code primary dispatch reports
a usage limit, a login failure or a service interruption, where the [Antigravity Claude
fallback](#antigravity-claude-fallback) is not eligible or did not complete. Run one fresh, independent native Codex `reviewer` pass on
the frozen final tree and validate the completed verdict under `cross-review` section 1. One primary pass satisfies
this route's reviewer requirement. Record the verdict and each finding's disposition in Review findings, with zero
deferred findings.
A skipped or declined review, a capped pass, a bad invocation, unresolved findings or unavailability of only the
supplemental seat follows its existing route. The `code` tier uses the declaration below. For the `sign-off` tier,
use the [owner-skip conditions](#sign-off-fallback-with-an-owner-skip) when Greptile is on and the
[add-on-off conditions](#sign-off-fallback-with-the-add-on-off) when it is off.

In the saved write-up's `## Review`, put one visible, unindented declaration after the settled review line and
before the first `<details>`. Use plain text outside HTML comments and code fences. For the `code` tier this is the
only declaration in that slot. Publish the same line verbatim in the pull request body. For a usage limit, write
this declaration.

```text
Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.
```

Use `quota`, `login` or `service` for the observed cause.
Only the [owner-approved primary fallback](#owner-approved-primary-fallback) writes `owner-approved`.
After `evidence=`, write a redacted observation from the actual attempt in one line that starts with a visible letter or number and is free of control characters, format characters and Unicode line separators.
Keep the review line in the template's base or add-on form as applicable. In the add-on form all three external
review counts are zero. The classifier validates the shape of this account-controlled declaration and the reviewer
verifies the underlying evidence and verdict. The [check contract](merge-on-evidence.md#7-push-authorisation-merging-on-evidence)
governs when this declaration clears the review hold.

For each `sign-off` fallback form, put exactly one visible, unindented `Reviewed commit: <full lowercase commit ID>`
in `## Evidence` of each copy, outside comments, code fences and collapsed sections. Name the current job head,
which must match the pull request head at ready and merge. Follow the governing review-carry checks when a clean
final rebase moves the reviewed head. The fallback settles only the reviewer part of `check`. The applicable
security review, owner and sign-off approvals, required checks, screenshots and owner holds still apply under the
delivery route.

#### Sign-off fallback with an owner skip

Use this route for a pull request when fetched `main` has the external review add-on enabled and the owner's scoped skip
covers the head at delivery under [Deliver step 2](deliver.md#delivery). In both the saved
write-up and the pull request body, the settled `sign-off` review line uses the add-on form with
`greptile_rounds=0 greptile_raised=0 greptile_true=0`. In `## Review`, write the fallback declaration followed by
`Greptile review: skipped by owner`. Keep both lines visible, unindented and verbatim in both copies, between the
review line and the findings block. Use each declaration once in `## Review` and keep that slot to those two lines.

#### Sign-off fallback with the add-on off

Use this route for a pull request when validated fetched `main` settings leave Greptile off. A `greptile` value of
`false`, an omitted key in valid settings or a verified absent settings file means off. Unavailable or invalid
settings hold delivery.

In both copies, start `## Review` with the same visible, settled six-field `sign-off` review line with `deferred=0`.
Copy it verbatim. Put the single visible outage declaration immediately after it and before the collapsed findings.
Keep that slot to the outage declaration alone and leave `## Review` free of `Greptile review:` declarations.

#### Sign-off fallback after a completed external review

Use this route only with the Antigravity declaration, when fetched `main` has the add-on enabled and its review line is
the settled add-on form with the Antigravity primary and at least one external round counted separately. Put the
declaration alone in the slot after the review line, with no `Greptile review:` line and no Codex or Claude Code declaration. The
same review line belongs in the saved write-up and published body.

### Claude Code primary fallback

Use this fallback on the already-authorized dual-runtime route for a Claude-built job when the actual Codex primary
dispatch reports a usage limit, a login failure or a service interruption. Run one fresh, independent native Claude
Code `reviewer` pass on the frozen final tree and validate the completed verdict under `cross-review` section 1. The
other rules of the [Codex primary fallback](#codex-primary-fallback) apply unchanged: its tier forms, declaration
slot, visibility, causes, evidence and `Reviewed commit:` rules, and its
[owner-skip](#sign-off-fallback-with-an-owner-skip) and [add-on-off](#sign-off-fallback-with-the-add-on-off)
`sign-off` forms. For a usage limit, write this declaration.

```text
Primary review fallback: completed=claude-code unavailable=codex cause=quota evidence=Codex reported its usage limit on dispatch.
```

The [completed-external form](#sign-off-fallback-after-a-completed-external-review) and the Antigravity Claude
fallback do not apply to a Codex outage.

### Owner-approved primary fallback

Use this on the already-authorized dual-runtime route when the primary `reviewer` cannot review for a cause the
fallbacks above do not cover, such as a pre-launch check that refuses a change to the reviewer's own hook files, and
diagnosis and a rerun leave that cause standing. A cause the job can repair, a capped pass or an unwelcome finding is
not one.

1. **Ask once.** Unless the owner already approved this stand-in in the job's chat, ask through the job's native
   question, as an ordinary question and never a Class-B checkpoint. Name the card, the refusal and its evidence, the
   stand-in, whether a supplemental pass runs, and that after a yes the work continues on its normal merge route. Only the
   owner's own yes approves it. That yes covers every later pass of this job with the same cause and stand-in; another
   cause or stand-in asks again. It approves no merge, deferral or other hold.
2. **Give the stand-in the answer.** In the private, ignored `.claude/worklog/<branch>-owner-approval.md`, write a redacted
   record: the refusal, the proposal as the owner saw it, his actual answer quoted, and the instruction to confirm that the
   answer is a yes covering this seat and cause and to report a finding where it is not. Every stand-in pass gets the
   record before it starts: through the review runner's `--context` file, after any original context, or whole in the
   frozen prompt or child assignment of a native or manual pass. It carries no review finding and is never published.
3. **Run the stand-in.** It is the seat the matching section above names: [Claude Code](#claude-code-primary-fallback)
   for Codex, [Codex](#codex-primary-fallback) for Claude Code, or [Antigravity](#antigravity-claude-fallback) for Claude
   Code where fetched `main` settings name its model. Every rule of that section applies except its outage condition and
   cause. Like them it needs one valid primary: keep a valid supplemental result, which never replaces the primary, and a
   missing one holds nothing and needs no declaration. On the normal paired route, where the primary completed, a missing
   supplemental pass still holds `check`.
4. **Declare it.** Write that section's declaration line with `cause=owner-approved` and an observation naming the
   refusal and the approval, such as `evidence=Codex refused its own hook files before launch; the owner approved this
   stand-in.` Never write an outage cause for it or leave the line out. Put the rest of the record of how the review ran in
   Review findings, not under `## Not done`, where it would hold `beyond-card`.

The job never adds `show-me-first` because this fallback ran. The classifier validates only the line's shape; the
stand-in verifies the refusal and the approval from the record.

### Security review

On the authorized dual-runtime route `security-reviewer` runs on the other family from the session that wrote the diff.
A Claude session uses the [named read-only seat launcher](codex.md#named-read-only-seat-launcher). A Codex session runs

```sh
claude -p --agent security-reviewer --permission-mode plan --output-format json \
  "Review frozen base <base> and head <head> for issue #<issue>. Use the frozen card/comments snapshot at .claude/worklog/<branch>-review-card.md instead of live issue reads. Judge findings within the Threat boundary of the approved plan at .claude/worklog/<branch>-plan.md. Take no output path and return the review envelope as your final message." > .claude/worklog/<branch>-security-result.json
```

with the frozen base, head, card snapshot and plan below. For these routes and the fallbacks below,
save the validated envelope at `.claude/worklog/<branch>-security-review.md`. A cloud build keeps its route in
[cloud-build.md](cloud-build.md).

Start an owed `security-reviewer` alongside the review pass the tier runs, on the same frozen inputs. Write the card
snapshot with the command of `cross-review` section 1 once, to `.claude/worklog/<branch>-review-card.md`, outside any
attempt folder, and pass that file to the review runner with `--card`, to a manual or single-seat route as its
`<out>/card.md`, and to `security-reviewer`. Every `security-reviewer` route, a scoped repair pass included, also gets
the approved plan at `.claude/worklog/<branch>-plan.md`, where the session first saves its own short plan; a cloud draft
finished locally has none, so its review stops and goes to the owner, since a verdict without the plan's threat boundary
judges against an assumed one. Once `node scripts/job-evidence.mjs --pre-review` exits 0 with the `--evidence` and
`--pending` text the runner will get, `--pending` naming `security-reviewer`, start `security-reviewer` on base `git
merge-base origin/main HEAD` and head `git rev-parse HEAD`, then invoke the runner or launch the primary under a fresh
attempt name, with no fetch or commit in between, so both freeze the same base and head. The pair's barrier does not
wait for it, but no repair, edit or commit starts in the job worktree while its attempt runs, so its findings are
settled with the pair's. Its envelope is validated and saved on its own as this section says, its findings are settled
as **Repair** in [review-and-push.md](review-and-push.md) says, its repair passes counting under the [Repair
stop](#repair-stop), and delivery still waits for its validated verdict.

Where a Codex-built job's Claude Code dispatch hit a quota, login or service failure, try the [Antigravity Claude
fallback](#antigravity-claude-fallback) first if eligible. When authorization is declined, an outage leaves no other
family review, or the repository runs one runtime, run the own-family seat. Assign the envelope path to a native
Claude Code seat. For a native Codex seat, use the named read-only seat launcher and save its validated reply.
In the collapsed Review findings block, record
“security-reviewer ran on &lt;family&gt;; &lt;reason&gt;; the cross-family security review was not met”, or “does not
apply” for one runtime.

### Optional Antigravity supplemental review

Where `.agents/factory-settings.json` sets `"supplementalReviewer": { "runtime": "antigravity" }` (with optional
`model`, defaulting to `gemini-4-neon-high`), `reviewer-supplemental` runs through `agy` on both cross-family routes
(Claude-built: Codex primary + Antigravity supplemental; Codex-built: Claude primary + Antigravity supplemental).
The `fabraik-guard` plugin's git guard also runs in the supplemental review and decides nothing else.

For the normal pair, the [review runner](../../cross-review/SKILL.md#run-the-pair) launches and validates this seat.
A Home job's manual policy prefixes each allowed read with `git -C <worktree>`, as
[Job under a home](home-job.md) says.
For manual fallback, launch `agy` non-interactively with terminal sandboxing, slash commands disabled and a
session-only permission policy that allows read-only git inspection and a read-only mount of the repository's git
common directory, and denies direct file writes, peer-folder file reads and external MCP/URL tools (known limit:
sandboxed shell commands keep workspace access, so shell-level isolation relies on the reviewer charter).
`<git-common-dir>` is the physical path of what `git rev-parse --path-format=absolute --git-common-dir` prints in
the job worktree, without its line ending, written as a JSON string; without it, git inside the sandbox cannot reach
the repository from a linked worktree. A path containing `*` cannot be granted, because the rule would match every
file; the review cannot run on this route from such a checkout. Write the session-only policy to
`<seat-out>/settings.json`:

```json
{
  "permissions": {
    "allow": [
      "command(git diff)",
      "command(git show)",
      "command(git log)",
      "command(git status)",
      "command(git rev-parse)",
      "command(git merge-base)",
      "command(git ls-files)",
      "command(git ls-tree)",
      "read_file(<git-common-dir>)"
    ],
    "deny": [
      "write_file(*)",
      "read_file(<peer-out>)",
      "mcp(*)",
      "execute_url(*)",
      "download_url(*)"
    ]
  }
}
```

Then run:

```sh
agy --model <model> --sandbox --disable-slash-commands --settings <seat-out>/settings.json --output-format stream-json -p "<prompt>" > <seat-out>/events.jsonl
```

Pass the same frozen refs, `card.md`, `plan.md`, `settled.md`, pending list and peer-folder exclusion, and direct it to
read `.claude/agents/reviewer.md`, `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md` and the Surfaces and standing
security guarantees at the end of `AGENTS.md`. Validate the `result` event's `status` (`SUCCESS`) and `response`
against the [JSON review object contract](../../cross-review/SKILL.md#dispatch-barrier-and-validation)
(plain-object entries in `findings`, `dismissed` and any `advisory`, nonblank `failure_trace`,
not a top-level array) and the `review delivered in full` closing line; no Codex native-child receipt applies. Where
`agy` is unavailable as an executable file on `PATH`, fall back to the repository's configured supplemental seat (Codex
or Claude, matching the primary reviewer) and record the fallback in `## Review`.

## Repair stop

**Repair** is the bullet of that name under "6. Verify and review" in [review-and-push.md](review-and-push.md).

A job has two repair passes in all, since a job whose repairs keep finding new kinds of fault, or keep building what the
card never asked for, does not converge by repairing more. A pass is any seat's check of repaired work, a `tester` run
and a return to the seat that wrote the plan once building began included, and any review a classification finding, a
delivery repair or a rebase sends the job back through: the resolved files' review in [Deliver](deliver.md#delivery),
and a Herdr job's setback review after its final rebase and fresh review before a queue retry in
[herdr-job.md](herdr-job.md). A carried review, a retry that needs no new review, an attempt of the external review
add-on, which follows its own skill, and a settlement the session makes as **Repair** says are none. The job's worklog
records each pass before it starts, the kinds of true findings the first review and each pass raised, and any named-pass
yes, which the pass it buys spends. A resumed job reads that record first, and the session counts it before any pass
starts, after a clean second pass too; a count it cannot read is spent.

An owner yes renews nothing. Past the cap only a yes to one named pass buys it: a push approval, a marker release or a
deferral approval buys none, and an owner's approval of optional machinery adds no acceptance criterion. Where the cap
is spent and work still needs a pass, the job asks the owner for one named pass or recommends parking the card.

Besides that yes, a Chief answer of `Run one more pass` to a `B extra pass` checkpoint, as
[Chief delegation](owner-answer.md#chief-delegation) says, buys one pass past the cap, once per job, and only while no
pass has been non-converging.

A pass is non-converging when it raises a true finding of a kind neither the first review nor an earlier pass raised.
When the second pass, or a named pass after it, still leaves true findings, no further pass runs: judge them. Where the
job is non-converging, or most passes' true findings land on code, tests or a refusal the job added that the card's
acceptance criteria do not name, stop repairing and recommend to the owner, never more repair, either parking the card
or the smallest design without such additions that still meets every acceptance criterion and keeps every required test
and constraint, saying what it gives up. A job may ask that design as a `B simplify` checkpoint only within the rule
[Chief delegation](owner-answer.md#chief-delegation) gives. The job builds the owner's pick, or Chief's valid `Remove as proposed`, and findings it removes are settled by
removal; where the removal is a repair **Repair** sends to a reviewer seat, it stays unsettled until a re-check the
owner directs has run. Otherwise the session settles a remaining finding itself as **Repair** says, or simplifies its
claim by cutting it and linking its owning rule, only where the result needs no pass. Every other remaining finding goes
to the owner unsettled, as a choice with a recommendation, and so does one that needs an unsettled design, owner
judgment or evidence that cannot be bounded, or that would change the card's outcome, product meaning or a trade-off it
rests on.

The owner may defer a true finding **Repair** lets him set aside, except one the **Finding bar**'s floor names, one on behaviour the card requires or one that
a test does not discriminate a protected invariant: at any round, that finding is never deferred and never ships
unsettled, and the owner's answer buys one named pass or parks the card. A Herdr job puts a deferral to him only as the
one deferral question [A Herdr job](owner-answer.md#a-herdr-job) gives, after every other finding is settled. Findings are never ignored: **Repair** settles
an upstream finding at any round, and a known limit of an accident-catcher, as the first standing security guarantee in
`AGENTS.md` defines it, by its dismissal at any round, never by a repair.
