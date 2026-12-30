# Light Code route

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

On route `light-code`, which `node scripts/job-evidence.mjs` prints on the lane line, the review floor is `code`: the
route lowers no review. Its first Full attempt also runs `review-pair` with `--shadow-light`, valid only with
`--seats both`, which launches one more `reviewer-supplemental` on the reviewers' family, pinned to a cheaper model, in
the same frozen run. It runs beside a configured Antigravity `reviewer-supplemental` too, which takes no shadow pin and
is denied file reads of the shadow's folder. Where the command refuses because of the shadow alone, its seat file or pin
or a light shadow folder that already exists, run the same Full attempt again without `--shadow-light`, under a new
attempt name if the refused run left an attempt folder, so the shadow never holds the pair. The shadow sends the other
family the same inputs, so it runs only where the settings file, read as **Cross-family authorization** in
[6. Verify and review](review-and-push.md#6-verify-and-review) says, holds `"crossFamilyReview": true`. A request in chat
never covers it, and leaving it out is no declined review. Without that key the shadow does not run and the evidence line
reads `Light shadow: not run`. A Home job runs it from the Home root with `--project <name>`. The shadow writes under
`<branch>-light-shadow/`, never satisfies a required review seat and never changes the evidence status; `job-evidence`
adds its `Light shadow:` line to the evidence block.
