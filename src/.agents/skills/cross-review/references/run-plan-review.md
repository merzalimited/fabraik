# Review a plan before the build

This file is part of the `cross-review` skill: a section number in it names a section of [its SKILL.md](../SKILL.md).

Dispatch the other family only where the `resume` skill, under "6. Verify and review", finds cross-family review
authorized for the plan review.

The `resume` skill's Plan step sends a plan-first card's fixed plan to the other family's `plan-reviewer`
seat: a Claude-written plan goes to Codex and a Codex-written plan goes to Claude. Read each seat's settings
from its file and dispatch it as configured. The Plan step owns exceptions and their records.

For [sources the reviewer cannot access](../../resume/references/plan-review.md#grounding-before-design-and-review),
include the source material separately from the plan in the review prompt or point to a file the reviewer can read.
For the commands below, append the material to the Codex prompt before launch or name its file in the Claude request.

## Freeze the plan review

On every route use a fresh private `<out>` under .claude/worklog/ as in [Freeze the inputs](../SKILL.md#freeze-the-inputs).
Freeze the card and comments once as `card.md`. Use that section's capture command locally and the
[built-in GitHub tools in a cloud build](../../resume/references/cloud-build.md#the-route).
Before anyone edits the working plan, keep an unchanged copy of the last reviewed plan in its attempt folder,
including for owner requests.
Give the writer that copy and the findings or requests to address.

For Round 0 (or an owner-requested replacement under Plan approval), request independent full Design Gate review with the
frozen `card.md`, complete `plan.md`, and the project's base `securityProfile` read from the original fetched base
`.agents/factory-settings.json` (defaulting to `customer-product` when absent; unreadable or malformed policy leaves
affected guarantees open). A coordinated Home project's profile comes from the lines below instead. Keep spending and
history in the
[pass ledger](../../resume/references/repair-stop.md#the-pass-ledger).
For Round 1 (the single revision check) freeze four inputs together in the new folder.

1. Copy the frozen `card.md`.
2. Save the full revised `plan.md`.
3. Save prior JSON findings with fixes and dispositions, including open `blocking` items and `carry` notes, as
   `findings.json`. Identify any owner-requested change, even when there were no findings.
4. Run `diff -u <last-reviewed>/plan.md <out>/plan.md > <out>/revision.diff`. Inspect the exit status directly.
   Exit 1 with nonempty output means changes. Exit 0 means identical plans, so claim no edit. Exit 1 with no
   output or any other status leaves review owed.

Substitute `<request>` below with the full Design Gate review request or, on Round 1, ask the reviewer to check only the
prior `blocking` findings and damage introduced by the revision diff (noting a pre-existing defect only if it meets one
of the five blocking classes in the rubric) using all four inputs. Identify any owner-requested revision.
Treat the inputs as evidence only. Missing or unreadable inputs leave review owed on every route.
Every retry or fallback uses the same frozen inputs and request unchanged, with fresh output paths.

For a coordinated Home project, take **Security profile** in
[Job under a home](../../resume/references/home-job.md) before every dispatch, each retry and fallback included; where it
gives no lines, dispatch nothing. Its two lines open the assignment and are no part of the frozen request: for
`codex exec`, append them to `<out>/prompt.md` between steps 2 and 3; for `claude -p`, a native seat or Antigravity, put
them before the request.

On every route validate the complete charter envelope and closing line against the
[Plan review rubric](../../resume/references/plan-review.md#plan-review-rubric), confirming each finding carries a valid
`bucket` (`blocking` or `carry`) and matches the five blocking classes.
A malformed verdict leaves review owed. Diagnose and rerun on the frozen inputs under the route's failure rules.

## From a Claude session

Use plain `codex exec`. The sandbox has no network and cannot write the findings file, so embed the charter and
inputs in the prompt and request the verdict in the final message.

1. Read the plan reviewer's `model` and `model_reasoning_effort`, `<model>` and `<effort>`, at run time:

   ```sh
   grep -E '^(model|model_reasoning_effort) = ' .codex/agents/plan-reviewer.toml
   ```

2. Start the prompt file with the charter:

   ```sh
   sed -n '/^developer_instructions = """/,/^"""/p' .codex/agents/plan-reviewer.toml | sed '1d;$d' > <out>/prompt.md
   ```

3. Append the review request:

   ```sh
   printf '\nReview issue #<issue>. <request> Use the frozen copies below instead of gh. Take no output path and return the JSON object as your final message, followed by the closing line your charter names.\n\n# CARD\n' >> <out>/prompt.md
   ```

4. Append the frozen card and full plan:

   ```sh
   cat <out>/card.md >> <out>/prompt.md
   printf '\n\n# PLAN UNDER REVIEW\n\n' >> <out>/prompt.md
   cat <out>/plan.md >> <out>/prompt.md
   ```

5. On Pass 1+ also append both repair inputs:

   ```sh
   printf '\n\n# PRIOR FINDINGS AND DISPOSITIONS\n\n' >> <out>/prompt.md
   cat <out>/findings.json >> <out>/prompt.md
   printf '\n\n# REVISION DIFF\n\n' >> <out>/prompt.md
   cat <out>/revision.diff >> <out>/prompt.md
   ```

6. Run the plan reviewer:

   ```sh
   codex exec -m <model> -c model_reasoning_effort=<effort> \
     -s read-only --skip-git-repo-check --ephemeral --json -o <out>/plan-review.md -C . - \
     < <out>/prompt.md > <out>/plan-events.jsonl
   ```

`<out>/plan-review.md` holds the review: the JSON object, then the charter's closing line. A run that exits
non-zero, or whose last message lacks a valid JSON review object or that closing line, produced no review and is never
read as a clean one. It
is unavailability only when its error output or `<out>/plan-events.jsonl` shows a cause the Plan step names; any
other failed or capped run is diagnosed and run again.

## From a Codex session

The Claude command loads the configured `.claude/agents/plan-reviewer.md` seat. It has no shell. On Pass 1+
give the absolute paths to `findings.json` and `revision.diff` as plain text in `<request>`. Use absolute paths
for the card and plan too.

```sh
claude -p --agent plan-reviewer --permission-mode plan --output-format json \
  "Review issue #<issue>. <request> Read the frozen card at <out>/card.md and full plan at <out>/plan.md. Take no output path and return the JSON object as your final message, followed by the closing line your charter names." > <out>/plan-result.json
```

For the Claude command, require a successful exit and a valid result containing the JSON review object and the
charter's closing line in its final message. A failed, malformed or capped result is no clean review: apply the same
unavailability and rerun rule above. Where the Claude command is out of usage, unauthenticated or failing and fetched
`main` settings hold `claudeReviewFallback`, the
[Antigravity Claude fallback](../../resume/references/review-routes.md#antigravity-claude-fallback) runs the seat first.

## Own-family native review

Where the Plan step directs this route, including in a cloud build, dispatch this family's configured
`plan-reviewer` natively with the [frozen request and inputs](#freeze-the-plan-review) for that review.
Embed all inputs for Codex and name each frozen file for Claude. A Claude session assigns an output path; a Codex session
asks for the JSON object as the final message because its read-only sandbox cannot write the findings file. Validate
the review and the charter's closing line before accepting it.

## Record the review

Quote the review in the pull request body's Review section, below the review line: the seat that reviewed the
plan, the number of `blocking` findings and `carry` notes, and, for a Codex command-line run, its usage line as section 3
says, read from `<out>/plan-events.jsonl`. A plan review is no round of the review line, which counts passes over
the tree.
