# Baselined checks

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the baseline comparison [merge-on-evidence.md](merge-on-evidence.md#baselined-checks)
reads where a repository's testing strategy declares a `Baseline:` line.

A local check that already fails on `main` may compare itself with a baseline file its repository commits, through
the tool's own baseline or suppression feature or a small wrapper the repository owns. The repository's testing
strategy declares each such check on one line, `Baseline: <command> reads <path>`, with the path relative to the
repository root. Every Git command here, base selection included, runs with `GIT_NO_REPLACE_OBJECTS=1`, so a
replacement ref cannot stand in for a commit or its contents. The job's base is the commit `git merge-base HEAD <main>` prints, where `<main>` is the commit
`git rev-parse --verify --quiet refs/remotes/origin/main^{commit}` prints after a fetch. The declaration and the
baseline count only as they stand at that base, never in the working copy, so a job's edit, repoint or removal of
either decides nothing until it merges, and a job that adds a diagnostic to the baseline fails its own check. The
comparison requires `git ls-tree --full-tree --format='%(objectmode)' <base> -- <path>` to print `100644` or
`100755`, so a link or a folder is refused, and takes the bytes from `git show <base>:<path>`. The command exits 0
only when the underlying checker completed with a valid result by its own exit and output contract and found no
diagnostic beyond that baseline, each occurrence counted on its own. It exits non-zero on any new diagnostic, on a
checker that fails to start, crashes or gives output it cannot read, and on a baseline that is missing, not a
regular file or cannot be read. Before the plan, the job reads the declarations from the testing strategy at the
base with `git show` and runs the same `git ls-tree` at the base for each declared path. Anything but `100644` or
`100755` stops the job, because the check would otherwise fail at delivery for a reason the job did not cause: the
session tells the owner which declared baseline failed and what the command printed. At delivery every check declared at the base runs, whether or not the job's copy still declares it, as an ordinary
convergence check: its receipt's exit code puts it on `Passed:` or `Failed:`, and Receipt reuse
in [deliver.md](deliver.md) decides when it runs again. A `Passed:` entry for it names its baseline path in the
repository, never a local log. A failing check with no declaration at the base stays on `Failed:`. A required check
keeps its authority whatever a baseline holds.
