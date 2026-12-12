# Parallel slices

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## When slices run at once

Two or three ready slices may build at once when the plan gives each a set of editable files that shares none with
another's, `.agents/factory-manifest.json` aside. Never run more than three builders at once, which bounds the
coordinator's context. A slice runs serially when it adds or removes a file the manifest lists, and by default when it
edits one; a plan that runs such an edit alongside another slice says why. A `strict-tdd` slice never runs beside
another: its stages build in the job worktree as "5. Build" says, and no isolated builder is dispatched until its
implementation is committed green and the checks `docs/TESTING-STRATEGY.md` runs after that commit have passed.
Builders that run at once are dispatched together from one job commit, and none is dispatched while a landed slice
still owes those after-commit checks.

## Claude Code: isolated builders

This route applies only on Linux or macOS, where the session entered its job worktree with `EnterWorktree` under the
repository's `.claude/worktrees/`, the job worktree holds an installed `node_modules`, and no helper of the job is
retained or pending; anywhere else slices build serially. Before the first isolated dispatch, select a verifier checkout
as step 5 of [Update local main](../../closeout/references/update-local-main.md) says; where none can be selected, build
serially. Each parallel builder is dispatched with `isolation: "worktree"`, and the setting `worktree.baseRef: "head"`
makes Claude Code cut its helper, `.claude/worktrees/agent-<id>`, from the job worktree's commit, on branch
`worktree-agent-<id>` or detached. While helpers run, nothing is edited in the job worktree: its tracked files change
only at merge-back, so its end-of-turn checks never read a half-built slice.

1. **Dispatch.** Run `git rev-parse HEAD` in the job worktree and fill each handoff's `Working directory:` as
   `isolated worktree from <that commit>`, and name in its task the job worktree's absolute `node_modules` path,
   which the builder links into its helper instead of installing dependencies and removes before it reports. Before
   dispatching, append `isolated dispatch <slice> from <commit>: pending` to the job worklog, and as soon as the runtime
   names the helper's path and branch, append them to that line's slice as `helper <slice>: <path> <branch>`, writing
   `detached` for a helper with no branch.
2. **Transport.** Go on only when the builder's report ends with the completion line it was asked for; a stopped or
   capped builder's helper is kept where the runtime left it, and its work follows the handoff template's capped route.
   Leave the job worktree with `ExitWorktree` (`action: "keep"`), which returns to the root checkout, and enter the
   helper from there with `EnterWorktree`; every move between worktrees here passes through the root this way, so a
   removed helper is never the folder `ExitWorktree` returns to. Read `git diff --name-only -z --no-renames HEAD`,
   `git diff --cached --name-only -z --no-renames` and `git ls-files -z --others --exclude-standard`; stop, keeping the
   helper, if any path lies outside the handoff's files, their installed copies and `.agents/factory-manifest.json`.
   Stage them with `git add -- <path>...`, then read `git diff --cached --binary --no-renames` whole and stop, keeping
   the helper, unless it holds only the change the handoff's plan allows. Commit with
   `git commit -m "transport: job/<issue> <slice>"`, so the helper's history names its job. Record `git rev-parse HEAD`
   as the transport commit; `git branch --show-current` prints the helper's branch, or nothing when it is detached.
   Never resume that builder afterwards; a repair is a fresh dispatch. Move the helper's run log,
   `.claude/worklog/<log>.md`, where `<log>` is `worktree-agent-<id>` on a branch or `detached` when detached, to
   `<job worktree>/.claude/worklog/helper-<id>.md` with `mv`, which keeps it, then run `rmdir .claude/worklog`, which
   removes that folder only once it is empty. If `readlink node_modules` still prints the `node_modules` path the
   handoff named, run `unlink node_modules`. Then run `git status --porcelain --untracked-files=normal --ignored=matching`:
   anything it prints stays, and keeps the helper for step 5 to report. Enter the job worktree again through the root and check
   its HEAD. Never bypass a commit gate's refusal.
3. **Merge back** one slice at a time, in finish order. In the job worktree run
   `git diff --binary --no-renames <base> <transport commit> > .claude/worklog/helper-<name>.patch` and
   `git apply --exclude=.agents/factory-manifest.json .claude/worklog/helper-<name>.patch`, then regenerate what the
   Conventions table's `generated artifacts` row names; in the canonical repository that is
   `node scripts/factory-sync.mjs --write`. Rerun the slice's checks through `node scripts/run-log.mjs` in the job
   worktree, because the helper's own log is never evidence, and commit the slice as "5. Build" says.
4. **Retire** once the slice is committed, its after-commit checks have passed and every break the `tester` reference
   requires for it is `red` or settled. In the job worktree, confirm the slice landed on `job/<issue>`:
   `git diff --quiet --no-renames <transport commit> job/<issue> -- <path>...` exits 0, naming each path
   `git diff --name-only --no-renames <base> <transport commit>` prints apart from `.agents/factory-manifest.json`.
   While a fresh `git worktree list --porcelain` still shows the helper's exact recorded path, confirm nothing uses it:
   check the verifier as step 5 of Update local main does, its `HEAD` equal to the target recorded when it was selected
   and `git status --porcelain` printing nothing, selecting one again by that step when either check fails or its path
   is gone, then run `node "<verifier>/scripts/closeout-cleanup.mjs" --check <path>` on that path, which must report it
   `unused`. Enter the helper as step 2 does and rerun its
   `git status --porcelain --untracked-files=normal --ignored=matching`: anything it prints keeps the helper, because
   `git worktree remove` deletes ignored files without refusing. Back in the job worktree, run
   `git worktree remove <path>` on that path. Git refuses a helper that holds modified or untracked files or is locked;
   its refusal keeps the helper, and nothing unlocks one. Where the listing no longer shows the path, only the helper's
   branch remains to retire. For a helper on a branch, run `git branch -D worktree-agent-<id>` only after the landed check
   passed and `git rev-parse refs/heads/worktree-agent-<id>` still prints the transport commit; a detached helper has no
   branch to delete. Never remove a helper with `--force` or `rm -rf`, which leaves git's record of the worktree behind
   so `scripts/pre-approved-run.mjs` fails with `ENOENT`. A check that fails or cannot run keeps the helper and its
   branch for step 5 to report. Mark the slice's worklog line `retired` only as step 5 settles a dispatch line. While a
   helper of the job is kept, dispatch no further isolated builder: the remaining slices build serially in the job
   worktree.
5. **Before review.** Before "6. Verify and review", run `git worktree list --porcelain` and
   `git branch --list 'worktree-agent-*'`. A dispatch line settles, and is marked `retired`, once that fresh listing
   shows neither its exact recorded worktree path nor its exact recorded branch. A dispatch line with no recorded path
   stays pending: its base commit only points at candidates, since sibling helpers share it, and it settles only on
   independent evidence, such as the runtime's own record of that dispatch naming a helper the listing no longer shows.
   Retire a listed helper of the job by step 4, settle any other listed or pending helper as the `closeout` skill's
   [leftover rule](../../closeout/references/leftover-rule.md) says, then list again. Review starts only when the
   listing shows none of the job's helpers and every `isolated dispatch` line is `retired`. A helper or dispatch line
   that neither settles is reported to the owner as the job's wait, naming it and the check that kept it.

## Codex: serial by default

Codex builders run one at a time in the job worktree. Where two slices meet the rule in "When slices run at once", the
second may run in a named worktree. From the job worktree, give the second its own branch and worktree with
`git worktree add -b slice/<issue>-<name> .claude/worklog/slice-<name> job/<issue>`, since git refuses to check the job
branch out in a second worktree. Once that slice is green and committed there, run
`git merge --no-edit slice/<issue>-<name>` in the job worktree, then `git worktree remove .claude/worklog/slice-<name>`
and `git branch -d slice/<issue>-<name>`. A slice checkout left there by an interrupted session holds the finished job
in every cleanup sweep, which names it; run those two commands for it by hand.
