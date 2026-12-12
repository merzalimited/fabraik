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

This route applies only on Linux or macOS, for a card whose id is a positive whole number, the only id `--helpers`
takes, outside the clone of an enrolled project, where the session entered its job worktree with `EnterWorktree` under
the repository's `.claude/worktrees/`, the job worktree holds an installed `node_modules`, and no helper of the job is retained or pending; anywhere else slices build serially. Before the first
isolated dispatch, select a verifier checkout as step 5 of
[Update local main](../../closeout/references/update-local-main.md) says, and confirm that
`grep -F -- '<issue> --helpers' "<verifier>/scripts/closeout-cleanup.mjs"` finds its usage line; where no verifier can
be selected or its copy lacks that line, build serially. Each parallel builder is dispatched with
`isolation: "worktree"`, and the setting `worktree.baseRef: "head"` makes Claude Code cut its helper,
`.claude/worktrees/agent-<id>` on branch `worktree-agent-<id>`, from the job worktree's commit. While helpers run,
nothing is edited in the job worktree: its tracked files change only at merge-back, so its end-of-turn checks never read
a half-built slice.

1. **Dispatch.** Run `git rev-parse HEAD` in the job worktree and fill each handoff's `Working directory:` as
   `isolated worktree from <that commit>`, and name in its task the job worktree's absolute `node_modules` path,
   which the builder links into its helper instead of installing dependencies and removes before it reports. Before
   dispatching, append `isolated dispatch <slice> from <commit>: pending` to the job worklog, and as soon as the runtime
   names the helper's path and branch, append them to that line's slice as `helper <slice>: <path> <branch>`.
2. **Transport.** Go on only when the builder's report ends with the completion line it was asked for; a stopped or
   capped builder's helper is kept where the runtime left it, and its work follows the handoff template's capped route.
   Enter the helper with `EnterWorktree`. Read `git diff --name-only -z --no-renames HEAD`,
   `git diff --cached --name-only -z --no-renames` and `git ls-files -z --others --exclude-standard`; stop, keeping the
   helper, if any path lies outside the handoff's files, their installed copies and `.agents/factory-manifest.json`.
   Stage them with `git add -- <path>...`, then read `git diff --cached --binary --no-renames` whole and stop, keeping
   the helper, unless it holds only the change the handoff's plan allows. Commit with
   `git commit -m "transport: job/<issue> <slice>"`, exactly so: the cleanup command ties the helper to the job by that
   subject. Record `git rev-parse HEAD` as the transport commit. Never resume that builder afterwards; a repair is a
   fresh dispatch. Enter the job worktree again, check its HEAD, and move the helper's run log,
   `.claude/worklog/worktree-agent-<id>.md` in the helper, to this worktree's `.claude/worklog/helper-<id>.md` with
   `mv`, which keeps it, then run `rmdir <helper>/.claude/worklog`, which removes that folder only once it is empty.
   If `readlink <helper>/node_modules` still prints the `node_modules` path the handoff named, run
   `unlink <helper>/node_modules`; anything else there stays for the cleanup command to keep. Never bypass a commit gate's refusal.
3. **Merge back** one slice at a time, in finish order. In the job worktree run
   `git diff --binary --no-renames <base> <transport commit> > .claude/worklog/helper-<name>.patch` and
   `git apply --exclude=.agents/factory-manifest.json .claude/worklog/helper-<name>.patch`, then regenerate what the
   Conventions table's `generated artifacts` row names; in the canonical repository that is
   `node scripts/factory-sync.mjs --write`. Rerun the slice's checks through `node scripts/run-log.mjs` in the job
   worktree, because the helper's own log is never evidence, and commit the slice as "5. Build" says.
4. **Retire** once the slice is committed, its after-commit checks have passed and every break the `tester` reference
   requires for it is `red` or settled. Immediately before each run of the command, check the verifier as step 5 of
   Update local main does: its `HEAD` equals the target recorded when it was selected, and `git status --porcelain`
   prints nothing; select one again by that step when either check fails or its path is gone. From the job worktree,
   run `node "<verifier>/scripts/closeout-cleanup.mjs" <issue> --helpers`. The command first checks, without changing
   anything, that nothing uses the helper and that it holds nothing beyond its committed files. Only then does it
   unlock a locked helper and check everything again before removing the helper with plain `git worktree remove`,
   relocking it if a check fails. It deletes the
   helper's branch with `git update-ref --no-deref -d` only while the branch still holds the commit it proved landed on
   the local `job/<issue>` branch, and keeps the branch otherwise. It never touches the job worktree or branch, and it
   keeps and reports every other helper. Never remove a helper with `--force` or `rm -rf`, which leaves git's record of
   the worktree behind so `scripts/pre-approved-run.mjs` fails with `ENOENT`. Mark the slice's worklog line `retired`
   only as step 5 settles a dispatch line, once a fresh listing shows neither its exact recorded worktree path nor its
   exact recorded branch. While the command retains a helper of the job, dispatch no further isolated builder: the
   remaining slices build serially in the job worktree.
5. **Before review.** Before "6. Verify and review", run that command once more, then `git worktree list --porcelain`
   and `git branch --list 'worktree-agent-*'`. A dispatch line settles, and is marked `retired`, once that fresh
   listing shows neither its exact recorded worktree path nor its exact recorded branch. A dispatch line with no
   recorded path and branch stays pending: its base commit only points at candidates, since sibling helpers share
   it, and it settles only on independent evidence, such as the runtime's own record of that dispatch naming a
   helper the listing no longer shows. Settle a listed or pending helper as the `closeout` skill's
   [leftover rule](../../closeout/references/leftover-rule.md) says, then run the command again. Review starts only
   when the listing shows none of the job's helpers and every `isolated dispatch` line is `retired`. A helper or
   dispatch that rule does not settle is reported to the owner as the job's wait, naming it and the command's
   retention reason. The closeout run of the command also retires any helper of the job that a later sweep finds.

## Codex: serial by default

Codex builders run one at a time in the job worktree. Where two slices meet the rule in "When slices run at once", the
second may run in a named worktree. From the job worktree, give the second its own branch and worktree with
`git worktree add -b slice/<issue>-<name> .claude/worklog/slice-<name> job/<issue>`, since git refuses to check the job
branch out in a second worktree. Once that slice is green and committed there, run
`git merge --no-edit slice/<issue>-<name>` in the job worktree, then `git worktree remove .claude/worklog/slice-<name>`
and `git branch -d slice/<issue>-<name>`. A slice checkout left there by an interrupted session holds the finished job
in every cleanup sweep, which names it; run those two commands for it by hand.
