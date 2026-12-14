# Wait for the marker

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the marker wait of [Codex Herdr jobs](herdr-job.md#codex-herdr-jobs).

Prepare the route under [Deliver](deliver.md) without the reservation. For a pull request, finish the rebase, the draft
and its settled review first. For direct
delivery, finish eligibility and convergence checks and keep the unsquashed head. Judge the card with `node
scripts/board.mjs --waits <card> --herdr` or use the [Ready verdict](merge-on-evidence.md#before-ready) for a
declared check. On a clear verdict, proceed on current evidence. Where the line names
`show-me-first` or `settings`, raise the marker if the card lacks it, move the card to `Awaiting push`, release the reservation where it holds it, as
[Deliver](deliver-reserve.md) says under **Release while waiting**, call `request_user_input` with one question whose first option is
`I removed the marker`, and wait. The answer only wakes the job, which judges the card again as
[A Herdr job](owner-answer.md#a-herdr-job) says. Free text, cancellation or a refusal leaves the job waiting, and a
provider error holds.
