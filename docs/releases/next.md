# Next release

## Councils launch on request

Round 1 starts immediately. One line lists the members by runtime and model and explains any exclusions.
Your request lets each selected member, its necessary relay on the same service and its read-only explorer
read the checkout and receive council files. This supersedes the [v0.22.0](v0.22.0.md) policy of asking
before each council shares material with outside models.

Name models or runtimes to use only those choices. Without names, the council stays on your current service
unless the governing settings enable `crossFamilyReview: true`. In a Home session, Home's settings govern.
Antigravity needs `agy` on `PATH` and either your explicit request or an Antigravity runtime in
`supplementalReviewer`, `claudeReviewFallback` or `coordinator`. Unreadable or invalid settings stop an unnamed
council. Every council needs two to five distinct models.

## One setting turns on cross-family review

This affects a repository that runs both Claude Code and Codex. `"crossFamilyReview": true` in
`.agents/factory-settings.json` on `main` is now the only setting that turns on reviews by the other model family. With
it, those reviews run without a question, as before.

Without it, a job whose review would have gone to the other family no longer asks, and a pre-approved run no longer
parks on that question. One reviewer from the family that wrote the change runs instead. The pull request says that
cross-family review was not authorized, and the finished work is held at `check` rather than merging on its evidence.
Both runtimes without the key remain a supported setup, and jobs that never needed the other family are unchanged.

If you used to answer yes on each job, add the key to keep cross-family reviews. You can also ask in a job's chat, for
that job only, for the other family's plan review, its final review or both; the Light Code shadow review runs only with
the key. An unreadable or invalid settings file still stops the job.
