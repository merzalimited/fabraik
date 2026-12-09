---
name: cross-review
description: "The required fresh code reviews: independent primary and supplemental opposite-family passes on the normal authorized dual-runtime route, with declared single-primary exceptions; and the other-family plan review of a plan-first card before any build."
---

# cross-review

The `resume` skill's review step for the code and sign-off tiers. A writer's own family shares its blind spots,
so the primary `reviewer` and `reviewer-supplemental` run independently on the other family on the normal authorized
dual-runtime route. The supplemental seat reuses the primary charter body with its own configured settings. Use the
runtime-specific job-directory invocation in `resume` section 3; keep review commands read-only and follow Claude Code's isolated-worktree command restrictions.

Section 4 carries the other review this skill reaches: the plan review the `resume` skill's Plan step names, run
on the other family's `plan-reviewer` seat before any build, with declared exceptions.

Where `scripts/lib/board-config.mjs` exports `TRACKER = "markdown"`, cards are files, and `docs/MARKDOWN-CARDS.md` says
what each card step here becomes. Where it exports `TRACKER = "linear"`, cards are issues in a Linear team, and
`docs/LINEAR-CARDS.md` says what each card step here becomes. Where it exports `TRACKER = "jira"`, read
`docs/JIRA-CARDS.md` before any card action and apply its Jira substitutions throughout this skill. Where it exports
`TRACKER = "azure"`, read `docs/AZURE-CARDS.md` before any card action and apply its Azure substitutions
throughout this skill, including complete native-comment review before claiming.

For Jira or Azure card captures in every route below, use the selected guide's "Review snapshots" substitution, retaining the
route's existing output file and redirection.

## 1. Dispatch the required seats as configured

Dispatch the other family only where the `resume` skill, under "6. Verify and review", finds cross-family review
authorized or the owner has said yes for this job. On the normal authorized dual-runtime code/sign-off route, dispatch
the other family's `reviewer` and `reviewer-supplemental`, each in a fresh context. Read each seat file and pass its
settings unchanged, except a model the owner's instruction names for the seat, as the `shared-files` skill says
under "Model defaults". The supplemental seat reads
only the primary charter body; its own metadata remains authoritative.

For a single-runtime repository, a cloud build, declined authorization, primary-provider unavailability or a change of
release notes alone that `resume` gives one primary pass, follow
`resume`'s [review routes](../resume/references/review-routes.md) or
[cloud route](../resume/references/cloud-build.md). Those routes launch only a primary. Keep the document tier,
plan review in section 4 and external review on their existing routes. When the diff needs `security-reviewer`,
follow [Security review](../resume/references/review-routes.md#security-review).

### Run the pair

Use the runtime-specific job-directory invocation in `resume` section 3 from a clean committed tree:

```sh
node scripts/review-pair.mjs --issue <n|key> --attempt <name> --writer <claude|codex> \
  --plan <file> --pending <text> --settled <file|none> --evidence <file|none> [--card <file>] [--context <file>] [--seats both|primary|supplemental]
```

Before invoking the runner for a Codex seat, verify the installed matching hooks are active and trusted, because the runner can start the named Codex launcher in the same invocation that logs its fallback. The runner starts both Codex seats directly where it can. Where it logs `<seat>: fallback to named Codex reviewer (<cause>)` or leaves a Codex seat owed, read [Codex review routes](../resume/references/codex.md#codex-review-routes) for its result and recovery: they own the route rule, the exact proof and the fallback.

Set `--writer` to the family that wrote the diff. Give the command a fresh attempt name. Supply the approved plan,
the pending checks and reviews, and the settled findings described in [Freeze the inputs](#freeze-the-inputs).
`--evidence` names a JSON file declaring each new test with its `tdd` label and each mutation by its three run-log line
numbers,
`{"tests":[{"title":"<full title>","label":"new behaviour"}],"mutations":[{"test":"<full title>","pass":<line>,"red":<line>,"restored":<line>}]}`,
or reads `none` when the job declares neither; before freezing anything the runner prints the
`node scripts/job-evidence.mjs --pre-review` report and refuses with exit 2 while a declaration is mismatched or a
check is owed that `--pending` does not name in backticks. It freezes the base, head, plan,
pending list, settled list and card once, starts selected seats independently and waits for all selected attempts
before reading any result. It writes the snapshot and private seat outcomes under
`.claude/worklog/<branch>-cross-review/<attempt>/`. Exit 0 means every selected seat validated. Exit 1 reports a
failure; exit 2 refuses the inputs or starting state.

For a non-GitHub tracker, capture its card and comments using that tracker's substitutions and pass the resulting
file with `--card`. A supplied snapshot is read once without a GitHub lookup. To retry one failed seat, use a
new attempt name, the original attempt's `card.md`, `plan.md` and `settled.md`, the same pending text, context,
writer, base and head, and `--seats primary` or `--seats supplemental`. Confirm the frozen refs still match before
retrying. Retain valid peer evidence and keep peer findings private from the retry.

If the runner refuses or fails, record the reason and diagnose it. A refusal before an attempt is reserved creates
no snapshot and leaves no peer result to retain; establish a
[verified private reservation](../resume/references/codex.md#private-attempt-reservation) and freeze the inputs once
before any [manual fallback](#manual-fallback), or leave every requested seat owed. On native Windows, the runner
uses the ordinary peer fallback or reports the seat unavailable when it cannot verify the Antigravity terminal
sandbox. For manual Antigravity on native Windows, follow the
[private attempt reservation's sandbox verification rule](../resume/references/codex.md#private-attempt-reservation).
After an evidenced Claude Code primary outage on a Codex-built job, follow the
[Antigravity Claude fallback](../resume/references/review-routes.md#antigravity-claude-fallback). For other
provider outages, follow the [review routes](../resume/references/review-routes.md). For another seat failure after
an attempt has started, retry as described here or use manual fallback on the same frozen inputs, retaining any
valid peer outcome. If an owner-directed seat model differs from its installed
settings, the runner cannot express it: record that limit and manually launch the affected seat. If the other seat
uses the runner, start its single-seat attempt and the manual launch independently before awaiting either. Launch only
the required seats, and follow the barrier and validation below.

### Freeze the inputs

For manual fallback and single-seat routes, freeze the clean committed tree and requirements once. Use the runtime-specific
job-directory invocation in `resume` section 3. `<out>` is a distinct attempt folder under the job's ignored
`.claude/worklog/<branch>-cross-review/`. Before writing any frozen input or other review artifact, follow the
[private attempt reservation](../resume/references/codex.md#private-attempt-reservation) procedure for `<out>`.
Give each seat its own private `<out>/primary/` or `<out>/supplemental/` output folder and create both before preparing
prompts. Use a fresh reservation for every attempt.

Read `<branch>` with `git branch --show-current`, `<base>` with `git merge-base origin/main HEAD`, and `<head>` with
`git rev-parse HEAD`. Use those full commit values in both dispatches, never moving branch names. Both seats inspect
`git diff <base>...<head>` and files at `<head>`. Capture the card and comments once as `<out>/card.md`:

```sh
gh issue view <issue> --json title,body,comments \
  --jq '"# \(.title)\n\n\(.body)\n\n## Comments\n\n" + (.comments | map(.body) | join("\n\n---\n\n"))' > <out>/card.md
```

That file is the frozen requirements snapshot. Include the same approved plan material in both prompts where the
review needs it. `<pending>` names every check and review still running or already scheduled for this branch, the
full suite, a convergence check, `security-reviewer` or the external review among them, or reads `none`. Freeze that
list once too. Then run `node scripts/job-evidence.mjs --pre-review --evidence=<file|none> --pending=<pending>`
with that frozen list, as the review runner does, and dispatch only on its exit 0. Write `<out>/settled.md` once as
well: a summary of every finding an earlier pass on this job raised that is already settled, each with its
settlement, which is fixed, dismissed with its reason, or set aside by the owner. It holds the one word `none` before
any finding is settled, and never a private attempt file. Every dispatch carries the frozen refs, requirements,
pending list and that settled list, a native own-family primary dispatch included, so each reviewer reports only on
what is already settled.

### Manual fallback

For a Codex seat run by hand, use the [named read-only seat launcher](../resume/references/codex.md#named-read-only-seat-launcher) once per
seat; it refuses an encrypted child assignment as [Codex review routes](../resume/references/codex.md#codex-review-routes) say. Use the private `<seat-out>` folder for the separate frozen child assignment and the launcher's `prompt.md`,
`review.md` and `events.jsonl`.
Give each child the frozen base, head, issue, pending list, card/comments snapshot and settled list plus any frozen
plan material. Tell each child that both reviewers hold the same settled list, that it comes from earlier passes and
holds no finding of this one, and that it raises a settled finding again only on evidence that changed after the
settlement. Scope it to those inputs and exclude the peer's private folder and findings to preserve independence.
Require the full review output contract in the primary charter. The named seat loads its own charter.

For each Claude `<seat>` (`reviewer`, then `reviewer-supplemental`), read `.claude/agents/<seat>.md`; the CLI loads its
model, effort, tools, turn limit and charter whole. Use separate private `<seat-out>` folders and the same frozen
values and snapshot in each request. Prepare one invocation per missing seat:

```sh
claude -p --agent <seat> --permission-mode plan --output-format json \
  "Review frozen base <base> and head <head> for issue #<issue>. Use the frozen card/comments snapshot at <out>/card.md instead of live issue reads. Still running or already scheduled, so in hand and outside your findings: <pending>. Both reviewers hold the same list of findings earlier passes raised and how each was settled, at <out>/settled.md; it holds no finding of this pass, and you raise a settled finding again only on evidence that changed after its settlement. Inspect only this frozen code and requirements. Do not read peer output folders or peer findings, including <peer-out>. Take no output path and return the JSON review object as your final message followed by the charter completion line." > <seat-out>/result.json
```

### Optional Antigravity supplemental pass (both routes)

In the manual fallback, where `.agents/factory-settings.json` holds `"supplementalReviewer": { "runtime": "antigravity" }`, follow [the Antigravity supplemental route](../resume/references/review-routes.md#optional-antigravity-supplemental-review) on both Claude-built and Codex-built jobs.

Read-only is not instruction isolation: each reviewer reads the checkout's `AGENTS.md`, rules and skills as its
charter directs. Its prompt explicitly forbids peer outputs and findings, and supplies no earlier pass's conclusions
except the settled list. That list keeps a pass independent: both seats receive the same one, and it holds only
findings already settled, never the peer's findings in this pass.

### Dispatch barrier and validation

For manual fallback of both seats, start them independently and in parallel before awaiting either or reading a result.
When retaining a valid peer, launch only the missing seat and keep the peer's findings private from it. Use `resume`'s Waiting rule for
the native awaited operations. Keep their outputs private. Until both
attempts return, copy neither pass's findings into the shared
worklog, show neither to the other reviewer and make no repairs or changes to the frozen inputs. Observe command
completion and errors while waiting without reading findings. A failed attempt still returns to this barrier;
its failure never permits reading the other result early.

After the manual attempts return, validate each required result separately. Require successful exit, a valid JSON review object
under the primary charter's output contract (including a nonblank `failure_trace`), and the literal closing
line `review delivered in full`. Every `dismissed` entry requires nonblank `candidate` and `reason` strings.
For Codex, read the relay in `<seat-out>/review.md`, require the named completion
receipt in a launcher progress event in `<seat-out>/events.jsonl`, and
[verify the native result](../resume/references/codex.md#verify-the-native-result). For Claude, read the final message
inside `<seat-out>/result.json`. A clean verdict requires the same evidence. Missing, capped, unavailable,
wrong-seat or malformed results fail validation. Diagnose and rerun malformed or capped attempts
against the same frozen inputs with peer findings still private. For provider unavailability, follow
[review routes](../resume/references/review-routes.md).

**A review too large to finish.** A seat that returns incomplete because the change is too large to read whole, in
its own words or by stopping at its turn or output limit while still reading, has given no review: discard that
attempt and count it neither as a clean review nor as a round. Rerun that seat in parts against the same frozen
inputs, with no peer findings supplied. List the changed paths with
`git diff --no-renames --ignore-submodules=none --name-only <base>...<head>`, so a moved file lists its old and new
path and a changed submodule is listed, and group them into parts that together cover every listed path, keeping
files whose changes depend on each other in one part. Run each part as its own fresh attempt of that seat, with its
own private output folder and the same prompt plus this sentence: "Your part replaces the whole diff: judge every
changed line of these paths and hunk ranges, reading any file at <base> or <head>, other changed files included,
where needed to judge how these changes affect it: <part>." Where a part still returns incomplete, split only that
part again, down to hunk ranges within one file, each named by its path and the hunk headers of the frozen diff it
holds. Validate each part as above. The parts of one seat stand together as that seat's one pass only once every
part has validated and together they cover every listed path and, for a file split into hunk ranges, every hunk of
that file. Record each part, with the paths and any hunk ranges it covered, under that seat's verdict in the pull
request body's collapsed Review findings block.

## 2. Settle the findings

After the barrier and validation, reread the **Finding bar**, **Repair** and **Repair stop** bullets of `resume`'s
[review reference](../resume/references/review-and-push.md) before judging or repairing any finding; they are the one
home of the finding bar and the repair rules. Then record each completed seat's verdict and findings, deduplicate
overlapping findings, and settle each finding as those bullets say. A finding whose remedy rewrites the writer's design
is a scope question for the owner, not a fix. The pull request template owns review counts; `resume`'s [review routes](../resume/references/review-routes.md) own declarations.

**Focused follow-up.** After both full reviews validate on the same frozen inputs, ask at most one of those
configured seats one question if a specific source check or bounded probe can settle a material open question.
Start a fresh private attempt on that seat's authorized runtime route. Give it the same frozen inputs and its
own verdict only. Use an explicit `Mode: focused follow-up` line and exactly one `Question: <question>` line.
Keep the peer's verdict and findings private to preserve review independence.

Require successful exit, the charter's focused JSON and the literal closing line
`focused follow-up delivered in full`. For Codex, also require the named completion receipt in the private launcher
events and [verify the native result](../resume/references/codex.md#verify-the-native-result). An incomplete or
unavailable follow-up leaves the question open. This attempt adds no review round. Repairs still settle as **Repair**
says.

## 3. Quote the price

Use the Usage view for Claude passes and recorded Codex sessions when it shows the actual reviewing seat.
When the view cannot show a Codex command-line pass and its private events file has a `turn.completed`
event with `usage`, quote those raw fields side by side so cached input is counted once. For the named
launcher, label those fields as launcher-turn usage and leave the child usage unknown unless directly
observed. For example,
`Usage, pass 1, Codex reviewer launcher turn: input_tokens=N cached_input_tokens=N output_tokens=N reasoning_output_tokens=N`.
Section 4's ephemeral command-line plan review quotes its own turn usage. When usage is neither directly
observed nor present in a matching event, report it as unavailable. Report a failed run as failed and
retain its raw events in the private attempt folder.

## 4. Review a plan before the build

Dispatch the other family only where the `resume` skill, under "6. Verify and review", finds cross-family review
authorized or the owner has said yes for this job.

The `resume` skill's Plan step sends a plan-first card's fixed plan to the other family's `plan-reviewer`
seat: a Claude-written plan goes to Codex and a Codex-written plan goes to Claude. Read each seat's settings
from its file and dispatch it as configured. The Plan step owns exceptions and their records.

**From a Claude session**: plain `codex exec` again. The sandbox has no network, so the prompt carries the
charter, the card and the whole plan. The charter writes its findings to an assigned file, which the sandbox
cannot do, so the request assigns none and asks for the JSON object as the final message. `<plan>` is the plan
file's absolute path and `<out>` is as in section 1. Each step is one command.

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
   printf '\nReview the fixed plan for issue #<issue>. Its card, which is your issue snapshot, follows, and the
   plan follows the card under the heading PLAN UNDER REVIEW. The sandbox has no network and cannot write a file,
   so use these copies instead of gh, take no output path, and return the JSON object as your final message,
   followed by the closing line your charter names.\n\n' >> <out>/prompt.md
   ```

4. Append the card with the capture command under section 1, **Freeze the inputs**, redirecting it to
   `<out>/prompt.md` with `>>` instead of to `<out>/card.md` with `>`.

5. Append the plan heading:

   ```sh
   printf '\n\n# PLAN UNDER REVIEW\n\n' >> <out>/prompt.md
   ```

6. Append the plan:

   ```sh
   cat <plan> >> <out>/prompt.md
   ```

7. Run the plan reviewer:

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

**From a Codex session**: the Claude `plan-reviewer` seat, `.claude/agents/plan-reviewer.md`, which the CLI
loads whole, model, effort, tools and charter. It has no shell, so the card is written to a file first:

```sh
gh issue view <issue> --json title,body,comments \
  --jq '"# \(.title)\n\n\(.body)\n\n## Comments\n\n" + (.comments | map(.body) | join("\n\n---\n\n"))' > <out>/card.md
```

```sh
claude -p --agent plan-reviewer --permission-mode plan --output-format json \
  "Review the fixed plan at <plan> for issue #<issue>, whose issue snapshot is the file <out>/card.md. Take no output path and return the JSON object as your final message, followed by the closing line your charter names." > <out>/plan-result.json
```

For the Claude command, require a successful exit and a valid result containing the JSON review object and the
charter's closing line in its final message. A failed, malformed or capped result is no clean review: apply the same
unavailability and rerun rule above. Where the Claude command is out of usage, unauthenticated or failing and fetched
`main` settings hold `claudeReviewFallback`, the
[Antigravity Claude fallback](../resume/references/review-routes.md#antigravity-claude-fallback) runs the seat first.

**Own-family native review**: where the Plan step directs this route, dispatch this family's configured
`plan-reviewer` natively with the complete card and plan. A Claude session assigns an output path; a Codex session
asks for the JSON object as the final message because its read-only sandbox cannot write the findings file. Validate
the review and the charter's closing line before accepting it.

Quote the review in the pull request body's Review section, below the review line: the seat that reviewed the
plan, the number of findings at each severity, and, for a Codex command-line run, its usage line as section 3
says, read from `<out>/plan-events.jsonl`. A plan review is no round of the review line, which counts passes over
the tree.
