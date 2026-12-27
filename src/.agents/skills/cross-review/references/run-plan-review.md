# Review a plan before the build

This file is part of the `cross-review` skill: a section number in it names a section of [its SKILL.md](../SKILL.md).

Dispatch the other family only where the `resume` skill, under "6. Verify and review", finds cross-family review
authorized or the owner has said yes for this job.

The `resume` skill's Plan step sends a plan-first card's fixed plan to the other family's `plan-reviewer`
seat: a Claude-written plan goes to Codex and a Codex-written plan goes to Claude. Read each seat's settings
from its file and dispatch it as configured. The Plan step owns exceptions and their records.

For [sources the reviewer cannot access](../../resume/references/plan-review.md#grounding-before-design-and-review),
include the source material separately from the plan in the review prompt or point to a file the reviewer can read.
For the commands below, append the material to the Codex prompt before launch or name its file in the Claude request.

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
[Antigravity Claude fallback](../../resume/references/review-routes.md#antigravity-claude-fallback) runs the seat first.

**Own-family native review**: where the Plan step directs this route, dispatch this family's configured
`plan-reviewer` natively with the complete card and plan. A Claude session assigns an output path; a Codex session
asks for the JSON object as the final message because its read-only sandbox cannot write the findings file. Validate
the review and the charter's closing line before accepting it.

Quote the review in the pull request body's Review section, below the review line: the seat that reviewed the
plan, the number of findings at each severity, and, for a Codex command-line run, its usage line as section 3
says, read from `<out>/plan-events.jsonl`. A plan review is no round of the review line, which counts passes over
the tree.
