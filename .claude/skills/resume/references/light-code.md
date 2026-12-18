# Light Code route

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

On route `light-code`, which `node scripts/job-evidence.mjs` prints on the lane line, the review floor is `code`: the
route lowers no review. Where no Antigravity `reviewer-supplemental` is configured, its first Full attempt also runs
`review-pair` with `--shadow-light`, valid only with `--seats both`, which launches one more `reviewer-supplemental` on
the reviewers' family, pinned to a cheaper model, in the same frozen run; where one is configured, the Full pair runs
without it and the evidence line reads `Light shadow: not run`. The shadow is a cross-family pass under the Cross-family
authorization rule in [6. Verify and review](review-and-push.md#6-verify-and-review): where authorization is not
recorded and the owner has not said yes for this job, the shadow does not run and the evidence line reads
`Light shadow: not run`. A Home job runs it from the Home root with `--project <name>`. The shadow writes under
`<branch>-light-shadow/`, never satisfies a required review seat and never changes the evidence status; `job-evidence`
adds its `Light shadow:` line to the evidence block.
