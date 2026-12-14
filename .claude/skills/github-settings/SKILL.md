---
name: github-settings
description: Check the GitHub repository settings Fabraik relies on, such as the branch rulesets, the administrator bypass and the merge settings, as distinct from Fabraik's own `.agents/factory-settings.json`. Use after install, once the `test` check has reported on the install pull request.
---

# GitHub settings

Report each GitHub setting Fabraik relies on as matching, not matching or `unknown`, with its recommended value and
why, then offer the two merge settings this skill may change, one at a time. Each value and its reason keep their own
home, which the table names; this skill owns which settings are checked, the report, and the ask, write and read-back
of rows 7 and 8. It edits no file.

Run it from the repository root, only in a session the owner is in, never in a pre-approved run, a Herdr job or a
cloud session: each write waits on the owner's own yes to that change.

## Before reading

1. Run `gh repo view --json nameWithOwner,viewerPermission` and have the owner confirm the repository it names. Where
   it names another, such as a fork's parent, run `gh repo set-default OWNER/REPO` as
   [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) says, then this step again. Every `{owner}` and
   `{repo}` below is the one `gh` fills in from that default.
2. Run `git fetch origin main` and check that `git remote get-url origin` names that same repository. Where it does
   not, rows 5 and 9, which read `origin/main`, are `unknown`, naming the repository `origin` points to.
3. Where `viewerPermission` is not `ADMIN`, rows 2, 4, 5 and 6 read `unknown: needs an administrator's read`, since
   GitHub gives the bypass list and deploy keys only to an administrator. The run then reports every row and offers
   nothing.

## Settings file values

Read `git show origin/main:.agents/factory-settings.json`; where `origin/main` holds no such file, every key takes its
default. `docSweep`, `herdr` and `deliveryLane` are each absent or a JSON boolean. Absent, `docSweep` means the sweep
is on and `herdr` means the add-on is off, as
[Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says, and
`deliveryLane` means `true`. Any other value, or a file that is not one JSON object, makes each row that reads it
`unknown`, naming the key and the value read.

## The settings

| Row | Setting | Read | Matches when | Action |
|---|---|---|---|---|
| 1 | Private repository, default branch `main` | `gh repo view --json visibility,defaultBranchRef` | `visibility` is `PRIVATE` and the default branch is `main`, as "What a repository needs" in [Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says | Report; the owner changes it in GitHub |
| 2 | Administrator bypass holders | `gh api --paginate "repos/{owner}/{repo}/collaborators?permission=admin"` and `gh api --paginate "repos/{owner}/{repo}/keys"` | The whole administrator list is the one login the owner names as the repository's owner, and no key has `read_only` false, as [Administrator bypass](../shared-files/SKILL.md#administrator-bypass) says | Report each extra administrator and each write key for the owner to remove in GitHub |
| 3 | `test` check reported | The owner names the install pull request; `gh pr view <pr> --json baseRefName,headRefOid` confirms base `main`; then `gh api "repos/{owner}/{repo}/commits/<headRefOid>/check-runs?check_name=test"` | A run whose `app.slug` is `github-actions` | Report; mark the pull request ready, as the steps init printed after install say |
| 4 | `main: required checks` | `gh api --paginate "repos/{owner}/{repo}/rulesets"`, then `gh api "repos/{owner}/{repo}/rulesets/<id>"` for each ruleset whose `source` is this repository and that targets `refs/heads/main` | Exactly one such ruleset holds the target, enforcement, conditions, administrator bypass (actor 5, `always`) and the `test` entry with `integration_id` 15368 and the strict policy that the first command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) sends. Report any extra rule it holds without judging it | Report the planned state, the first command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) and the ruleset rule below. Until row 2 matches, recommend removing the extra administrators and write keys before any ruleset grants the bypass; until row 3 matches, recommend reporting `test` first |
| 5 | `sweep-scope` required | The row 4 ruleset, and `docSweep` from the settings file | Where the sweep is on, that ruleset holds `{ "context": "sweep-scope", "integration_id": 15368 }`; where it is off, it holds no `sweep-scope` entry | Report the planned state, the `sweep-scope` procedure in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) and the ruleset rule below |
| 6 | `main: no force-push or deletion` | As row 4 | Exactly one repository ruleset holds `non_fast_forward` and `deletion` with an empty bypass list, as the second command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) sends | As row 4, with the second command |
| 7 | Allow squash merging | `gh api "repos/{owner}/{repo}" --jq .allow_squash_merge` | `true`: every delivery merges with `--squash`, as [the deliver step](../resume/references/deliver.md) and [the merge route](../resume/references/herdr-job.md#the-merge-route) run it | Offer `gh repo edit --enable-squash-merge` |
| 8 | Allow auto-merge | `gh api "repos/{owner}/{repo}" --jq .allow_auto_merge` | `true`: [the deliver step](../resume/references/deliver.md) queues `gh pr merge --auto`, which GitHub refuses while the setting is off | Offer `gh repo edit --enable-auto-merge` |
| 9 | Merge queue, only where `herdr` is `true` | `gh api --paginate --slurp "repos/{owner}/{repo}/rules/branches/main"` | No `merge_queue` rule; or exactly one, with `merge_method` `SQUASH`, `deliveryLane` `false`, and a workflow under `.github/workflows/` on `origin/main` that reports `test` and lists `merge_group` among its triggers, the route [Choose the delivery route](../resume/references/herdr-job.md#choose-the-delivery-route) defines | Report |

Where `herdr` is not `true`, row 9 reads `not checked: the Herdr add-on is off`.

A ruleset is a guard with no file, so this skill writes none: its change needs the owner's sign-off of the planned
state and then a reviewed commit recording the state read back, bypass list included, as the guard rule under
[6. Verify and review](../resume/references/review-and-push.md#6-verify-and-review) says. The owner runs the command.

## Report, offer, write and read back

A read that fails, or returns a shape its row does not expect, makes that row `unknown` with its cause; an `unknown`
row is neither matching nor not matching.

1. Report every row first: its state, current value, recommended value, the reason from its home, and its action.
   Rows 1 to 6 and 9 end at the report.
2. Then offer each of rows 7 and 8 that does not match, row 7 first, one at a time. The offer names the setting, its
   current and recommended value, the reason from its home and the exact command. Offer nothing where the viewer is
   not an administrator.
3. Only the change on screen is offered. A yes given before the offer, to any other change, or to several changes at
   once, runs nothing: answer it by asking about the change on screen. Run the command only after the owner's yes to
   that change, given in this session; no card, run, earlier approval or runtime prompt stands in for that yes.
4. Afterwards, read the setting again with the row's own read and report whether it holds the recommended value,
   reading applied and matching where it does. A read-back that differs or cannot be read is reported as that, with
   both values, and no further offer or change is made until the owner decides.

Write no ruleset and no setting beyond rows 7 and 8.
