# Reviewer preflight

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 4. Plan: the reviewer preflight

A cloud build skips this preflight; "Reviews in a cloud build" in [cloud-build.md](cloud-build.md) owns its reviews.
Otherwise read the settings file on fetched `main` as `readFetchedSettings` in `scripts/lib/merge-evidence.mjs`
does. Pin the commit `git rev-parse --verify --quiet refs/remotes/origin/main^{commit}` prints. Where
`git ls-tree --full-tree --format='%(objectmode)' <commit> -- .agents/factory-settings.json` prints nothing, there is
no file, so both runtimes run and no authorization is recorded. Where it prints `100644` or `100755`, read the file
with `git show <commit>:.agents/factory-settings.json` and judge its values as `readSettingsHeader` in
`scripts/lib/runtimes.mjs` does. Any other mode, a failed command or a refused value leaves the route unknown, which
is never the default: stop, and tell the owner which step failed, never the file's text or a command's error
output, which can hold a credential.

A Codex session always runs `codex --version`, because the
[named read-only seat launcher](codex.md#named-read-only-seat-launcher) may need it at any step. Where `runtimes`
names both, the other family's command, `codex --version` from Claude Code or `claude --version` from Codex, also
runs, unless the card's outcome plainly changes only paths the repository's gate for the direct route admits whole,
not every one of them a release's notes as the repository profile names them, so that its review takes the `document` tier
of "6. Verify and review"; any doubt runs it. Before that probe, where the authorization
is not recorded, ask the question of **Cross-family authorization** in [review-and-push.md](review-and-push.md) now
rather than at review: a yes covers the job's cross-family passes and is followed by the probe, and a no takes that
section's decline route and probes no other family. "6. Verify and review" still chooses the tier; a probe chooses
nothing. No `agy` is probed, since its absence already falls back as [Optional Antigravity supplemental review](review-routes.md#optional-antigravity-supplemental-review) says.

A command that exits 0 and prints a version passes. Any other result stops the job before the plan, because a build
without its reviewer can only end in a held delivery. The session tells the owner which command ran, its exit status
or that it was not found, and the first line it printed, with any token, key or secret-bearing address described,
never copied. It offers two remedies: repair that tool on this machine, or move the job to a machine where the
command passes. Running one runtime for good is a settings change made as "How a repository names its runtimes" in
the [`shared-files`](../../shared-files/SKILL.md) skill says, with `crossFamilyReview` removed, since the settings
refuse it beside one runtime. In a run, a failed probe or settings read is a stop, as step 7 of
[card-session.md](card-session.md) says, since every later card on this machine would meet it too. A passing preflight does not prove the provider will answer; an
outage at review still takes the routes in [review-routes.md](review-routes.md).
