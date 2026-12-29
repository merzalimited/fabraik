<!-- The owner answers a decision card lifted from this body word for word, and can open the whole body, so write each sentence to be lifted: plain and standing alone. Open with what changes for the owner. Leave out anything true of every job, such as the usual gates having run or what a yes normally starts. The collapsed sections keep the complete evidence behind the visible sections, exactly as written; keep the blank line after each `<summary>` line, because GitHub shows the Markdown inside a collapsed section only after one. Write it with the vendored `pr` skill into this template; the resume skill owns which wins where the two differ, and the card's blocks, under "7. Push authorisation". -->

## Summary

<!-- Open with a few plain sentences saying what changes for the owner, naming anything the job carried along beyond its card; they are the card's first block. Then any `**Taste calls I made**` list the resume skill asks for under "4. Plan". Then the problem, the cause and the fix, only where the opening has not already said them. Add a picture, a diagram, a tree or a diff sketch chosen as the `pr` skill says, only where it shows something the sentences cannot; the screenshots a visual change needs go under Evidence either way. -->

Closes #

## Not done

<!-- The material limitations and unresolved risks a yes accepts: anything skipped, deferred, or uncertain, except an applicable check left unrun, which goes on `Untested:` under Evidence. One bullet each, opening on one sentence that stands alone and says what a yes accepts, because the card copies it. A reason follows only where the item is the owner's call or changes what the owner would do. The owner's own calls come first. "Nothing" is a valid answer only when it is true. When a run built the card, this section opens with any `**Needs your ears**` list, saying what to listen for, as the resume skill says under "2. Work-pick". -->

## Merge Danger

<!-- The two answers the review tier was chosen from, each with one sentence of reason, and one sentence more where the gate or the guard rule set the tier. For a mixed change the two answers are those of the part that set the tier, each reason names that part, and one sentence more says what the other parts take, as the resume skill specifies under "6. Verify and review". -->
Undo:
Reach:

## Evidence

<!-- A before and an after. For a visual change they are representative screenshots per [Review and visual verification](../AGENTS.md#review-and-visual-verification), driven in the built artifact over local HTTP, and the accessibility audit's result follows them, as the resume skill specifies under "6. Verify and review"; say "no visual change" when true. For any other change the before is the output or the failing run and the after is the output or the passing run. Then the three plain lines the card copies, written as the outcome-reporting paragraph of AGENTS.md says: group related passes, naming the review and its tier, and leave the log's path to chat, because this body is published; state each failure's cause or say it is unknown; on `Untested:`, name each applicable check with no result for the head commit under [Receipt reuse](../.agents/skills/resume/references/deliver.md#receipt-reuse), such as a check left unrun on a platform that supports it or one whose earlier result a later change to its inputs no longer covers, why, and what follows, leaving out a check the required `test` check runs. A test the repository's testing strategy lets skip on a platform that lacks the facility the test is about goes once under Not done and never on `Untested:`; a check that strategy keeps as a manual check on a supported platform stays on `Untested:` when unrun. Clear an unresolved `Failed:` or `Untested:` line only by running its check on the final head and recording the result, never by rewording or removing it; an owner approval covering its hold leaves it standing, and a declared check's retry follows [Run before merge](../.agents/skills/resume/references/merge-on-evidence.md#run-before-merge). Where a line has nothing to say, it reads none. Insert or refresh exactly one visible rendered `Reviewed commit: <full lowercase commit ID>` in the saved and published Evidence, naming the current delivery head. Keep the authored Before/After, visuals, Passed/Failed/Untested and their Decision card mirrors, review-carry and hosted or declared check records. Use [Evidence for publication](../.agents/skills/resume/references/deliver.md#evidence-for-publication) for rendering. Apply its output in the slots described here.

If the card declares a check that runs after Ready, follow [Run before merge](../.agents/skills/resume/references/merge-on-evidence.md#run-before-merge). Put the full reviewed commit and exactly one unindented declaration in this Evidence section, outside comments, fences and collapsed sections. Use the real values and mirror the three check summaries in the Decision card at the end of this section. Keep the declaration visible here alone. The pending example is:

```text title="Pending evidence"
Reviewed commit: 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e
Untested: run-before-merge
Run-before-merge: Windows comparison | pending
```

On completion, replace the pending line with one of these and keep it permanently. Set `Untested: none` and name the actual result on `Passed:` or `Failed:`.

```text title="Alternative settlement lines"
Run-before-merge: Windows comparison | passed | 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e | https://github.com/example/project/actions/runs/123
Run-before-merge: Windows comparison | failed | 5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e | https://github.com/example/project/actions/runs/123
```

This section may also carry three optional lines, which the owner's queue records from the saved write-up. No check or merge judgement reads them.

```text title="Optional proof lines"
Recommendation: <one or two sentences>
Look at: screenshot-<n> | <what to look at>
Before and after: screenshot-<n> | screenshot-<m> | <label>
```

Write each unindented and visible, above this section's first collapsed block and outside comments and fences. `screenshot-<n>` and `screenshot-<m>` are screenshots saved beside the write-up, so a write-up saying no visual change records only a recommendation. A recommendation over 600 characters, a note on what to look at over 200 or a label over 80 is not recorded. Two recommendations, two notes for one screenshot or two pairs naming the same before and after record none of those lines. A line naming a screenshot that is not saved, or the same one twice in a pair, records nothing. More than 10 pair lines record no pairs.
-->

- **Before:**
  **After:**

Passed:
Failed:
Untested:

<details>

<summary>Test receipts</summary>

<!-- Insert or refresh the approved raw receipts from the render here, outside comments and code fences. The indented `reasons:` lines stay in the log. Keep the claim table and name the selected route there: qualifying ordinary pre-fix red/unchanged-test green, required mutation red/restored green, or a declared alternative. For a narrow fix proven by a throwaway check, name the route `throwaway proof` and give the proof record the `tdd` skill's "Throwaway proof" requires: the admission reason, the failing and the passing receipt, and the whole check, quoted, now removed from the final diff. -->

| Claim | Construction mode | Focused test | Discrimination proof | Result |
|---|---|---|---|---|
| | | | | |

<!-- Fill these authored lines under [Receipt reuse](../.agents/skills/resume/references/deliver.md#receipt-reuse), including the comparisons and exceptions the render cannot report. -->
Carried from:
Changed paths:
Carried receipts:

</details>

<details>

<summary>Decision card</summary>

<!-- Blocks 1 to 5 of the card, word for word as chat shows them, as the resume skill says under "7. Push authorisation". For a declared check, name the pending check in plain language and mirror the three check summaries. It never copies or quotes the review line, a Reviewed commit or Run-before-merge line, the closing line or the carried-receipt lines, because what reads those takes a second copy for an error. -->

</details>

## Review

<!-- Insert or refresh one visible Review line from full rendering, or retain the validated line with evidence-only rendering. The line comes first, in the format below, for example `Review: tier=sign-off rounds=7 raised=16 fixed=13 dismissed=2 deferred=1`. Where the repository has turned the external review add-on on, the add-on's three fields follow `deferred`, as below. Any declaration the resume skill requires of how a review ran, such as a pass on the writer's own family or an external review recorded as unavailable, follows the line here, outside the collapsed section. A failed or missing pass counts as neither clean nor a completed round. Keep Review the body's last section and its heading the only line reading `## Review`, with no line above it holding `]:`, as a link or footnote definition does, since an owner's approval of a deferred finding covers the body from that line to its end and each disclosed `Failed:` or `Untested:` line, as **The deferral approval** in the `resume` skill's `owner-answer.md` reference defines.

```text title="Review line, base form"
Review: tier=sign-off rounds=7 raised=16 fixed=13 dismissed=2 deferred=1
```

This example records a `sign-off` tier review over seven passes that raised 16 findings: 13 fixed, 2 dismissed and 1
deferred.

| Field | Value |
|---|---|
| `tier` | `document`, `code` or `sign-off`: the tier the `resume` skill chose from the two questions. `document` is the session's own review, `code` the required cross-family reviews, and `sign-off` those reviews followed by the external review where the repository has turned that add-on on. A change whose parts answer the two questions differently carries the tier of its heaviest part, and the required reviews cover the whole change at that tier. A pass keeps its tier when it runs on the writing family's seat because the other family was unavailable, because the repository's settings file names one runtime, or because the owner did not authorize cross-family review; the pull request body declares each such substitution |
| `rounds` | Reviewer passes over the tree, at least 1. On the normal dual-runtime route the completed primary and supplemental initial passes count one round each; otherwise the fresh review counts one. Each scoped repair review, `security-reviewer` pass and external review of a commit also counts once. A pass counts once it records its verdict, zero findings included |
| `raised` | Findings reported across every round, the external review's included, a finding reported more than once counted once. In a self-review, the findings the session records in the Review section. A candidate the reviewer discarded itself is not one, nor is an upstream finding, as the `resume` skill defines it under "6. Verify and review", which no field of the line counts |
| `fixed` | Raised findings repaired in this pull request |
| `dismissed` | Raised findings judged false and dismissed with a reason |
| `deferred` | True findings left unfixed here. Name each follow-up card or mark the proposed exception with `"followUp":"accepted-wont-fix"` in the structured record. Only the owner or [Chief where eligible](../.agents/skills/resume/references/chief-delegation.md#claude-code-deferrals) may accept a deferral without a ticket |

The line holds exactly these six fields, in this order. It begins at the start of a line with `Review: ` and ends after
the `deferred` value. A parser ignores trailing whitespace and a carriage return. Single spaces separate the fields.
Each field is the lowercase name, `=`, and a value with no spaces. Counts are whole numbers with no leading zeros. The
session settles every finding before merge, so `raised` equals `fixed` plus `dismissed` plus `deferred`. A repository
with the external review add-on on writes three more fields after `deferred`, as
the add-on form below shows. No other repository writes them. A line inside a fenced code block or an HTML comment is not a review line. A
body that carries more than one valid line is invalid.

A repository with the add-on on writes three more fields in its review line, in this order after `deferred`.

```text title="Review line, add-on form"
Review: tier=sign-off rounds=7 raised=16 fixed=13 dismissed=2 deferred=1 greptile_rounds=2 greptile_raised=1 greptile_true=1
```

This example adds that two of the seven passes were external reviews, which raised one finding that proved true.

| Field | Value |
|---|---|
| `greptile_rounds` | External reviews of a commit, a share of `rounds` and already counted in it |
| `greptile_raised` | Findings the external review reported, a share of `raised` and already counted in it |
| `greptile_true` | External review findings fixed or deferred rather than dismissed as false, a share of `greptile_raised` |

The line then holds exactly those nine fields and ends after the `greptile_true` value. Every pull request in that
repository carries all nine, whatever its tier. The counts nest: `greptile_rounds` never exceeds `rounds`,
`greptile_raised` never exceeds `raised`, and `greptile_true` never exceeds `greptile_raised`. Also, `greptile_true`
never exceeds `fixed` plus `deferred`, and `greptile_raised` minus `greptile_true` never exceeds `dismissed`. So the
external review's true findings are among the fixed or deferred ones, and its false findings among the dismissed ones.

A pull request the external review never read carries `greptile_rounds=0` and so `greptile_raised=0`. That happens
when its tier requests no external review, or when every attempt was `UNAVAILABLE`. The zero means the external review
did not look, never that it found the change clean.

For each sign-off fallback form, use a settled, visible `sign-off` review line with `deferred=0`. In both the
saved write-up and published body, immediately below the review line and before the collapsed findings, record the actual failed primary dispatch. For a failed Claude Code dispatch use `Primary review fallback: completed=codex unavailable=claude-code cause=<quota|login|service> evidence=<redacted observation>`
or, for the Antigravity Claude fallback, `Primary review fallback: completed=antigravity model=<ID> unavailable=claude-code cause=<quota|login|service> evidence=<redacted observation>`.
For a failed Codex dispatch use `Primary review fallback: completed=claude-code unavailable=codex cause=<quota|login|service> evidence=<redacted observation>`.
Where the owner approved the stand-in for a cause other than an outage, write `cause=owner-approved` in the same line.
Keep this declaration unindented and outside comments, code fences and collapsed sections. Copy it verbatim. For
Antigravity sign-off forms, also copy the visible review line verbatim in both copies.
Record the fresh independent verdict in Review findings and the current `Reviewed commit:` under Evidence.

When validated fetched `main` settings have Greptile off, copy the six-field review line verbatim between the saved
and published copies. Use the outage declaration alone and leave Review free of `Greptile review:` declarations.
See the [add-on-off rules](../.agents/skills/resume/references/review-routes.md#sign-off-fallback-with-the-add-on-off).

When those settings have Greptile on and the add-on review line is settled with at least one external round distinct
from the primary round, the Antigravity declaration alone stands in that slot, with no `Greptile review:` line. See
the [completed-external sign-off rules](../.agents/skills/resume/references/review-routes.md#sign-off-fallback-after-a-completed-external-review)
for the completed-external review rule.

When those settings have Greptile on and the owner's scoped skip applies, use the add-on review line with all three
external counts at zero. Follow the outage declaration with `Greptile review: skipped by owner`. Use each
declaration once in Review, outside comments and code fences, and copy both verbatim. See the
[owner-skip rules](../.agents/skills/resume/references/review-routes.md#sign-off-fallback-with-an-owner-skip).
-->
Review: tier= rounds= raised= fixed= dismissed= deferred=

<details>

<summary>Review findings</summary>

<!-- Put the rendered finding record above this comment, directly under the summary line, and never edit it. Open each finding the record lists with its record id, such as F1; an upstream finding has none. Insert or refresh validated structured seat and usage output from full rendering here. Keep the authored verdicts and each finding with its disposition, plan-review and remaining usage proof, and each repair settlement with its source or passing test and covered head. Dispositions are fixed, dismissed with reason, deferred as the review line's `deferred` field defines it above, or, for an upstream finding, the link of its card in the canonical repository. Then come the usage and plan-review lines the cross-review skill specifies. Where the external review add-on is on, its threads are resolved on the pull request itself. -->

</details>
