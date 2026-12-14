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
   they name another, such as a fork's parent, run `gh repo view OWNER/REPO --json nameWithOwner,viewerPermission` for
   the one they name instead of running `gh repo set-default`. Every command below names that confirmed repository as
   `OWNER/REPO` and never relies on `gh`'s default repository. Run with `GH_HOST` unset so each `gh api` call reaches
   github.com; where `GH_HOST` names another host, every row is `unknown`.
2. Where `viewerPermission` is not `ADMIN`, rows 2, 4, 5 and 6 read `unknown: needs an administrator's read`, since
   GitHub gives the bypass list and deploy keys only to an administrator. The run then reports every row and offers
   nothing.
3. Read the settings file with
   `gh api -H "Accept: application/vnd.github.raw" "repos/OWNER/REPO/contents/.agents/factory-settings.json?ref=main"`,
   a 404 meaning `main` holds none. Where `main` holds none, the install has not merged: read the settings file and the
   workflows from the install pull request's head commit, row 3's `headRefOid`, with `?ref=<headRefOid>`, and the report
   names which commit it read. List the workflows with `gh api "repos/OWNER/REPO/contents/.github/workflows?ref=<ref>"`
   and read each raw the same way; `<ref>` is `main` or that commit.

## Settings file values

Read the settings file as step 3 says; where it holds none, every key takes its default. `docSweep`, `herdr` and
`deliveryLane` are each absent or a JSON boolean. Absent, `docSweep` means the sweep
is on and `herdr` means the add-on is off, as
[Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says, and
`deliveryLane` means `true`. Any other value, or a file that is not one JSON object, makes each row that reads it
`unknown`, naming the key and the value read.

## The settings

| Row | Setting | Read | Matches when | Action |
|---|---|---|---|---|
| 1 | Private repository, default branch `main` | `gh repo view OWNER/REPO --json visibility,defaultBranchRef` | `visibility` is `PRIVATE` and the default branch is `main`, as "What a repository needs" in [Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says | Report; the owner changes it in GitHub |
| 2 | Administrator bypass holders | `gh api --paginate "repos/OWNER/REPO/collaborators?permission=admin"` and `gh api --paginate "repos/OWNER/REPO/keys"` | The whole administrator list is the one login the owner names as the repository's owner, and no key has `read_only` false, as [Administrator bypass](../shared-files/SKILL.md#administrator-bypass) says | Report each extra administrator and each write key for the owner to remove in GitHub |
| 3 | `test` check reported | The owner names the install pull request; `gh pr view <pr> --repo OWNER/REPO --json baseRefName,headRefOid` confirms base `main`; then `gh api "repos/OWNER/REPO/commits/<headRefOid>/check-runs?check_name=test"` | A run whose `app.slug` is `github-actions` | Report; mark the pull request ready, as the steps init printed after install say |
| 4 | `main: required checks` | `gh api --paginate "repos/OWNER/REPO/rulesets"`, then `gh api "repos/OWNER/REPO/rulesets/<id>"` for every listed ruleset whose `source` is `OWNER/REPO` and whose `target` is `branch`; keep those whose `conditions` include `refs/heads/main`, since the list carries no conditions | Exactly one kept ruleset holds a `required_status_checks` rule, and it has `enforcement` `active`, the conditions the first command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) sends, a bypass list that is exactly the one entry `{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }`, and the `test` entry with `integration_id` 15368 and the strict policy. Report any extra rule it holds without judging it | Where no ruleset has this purpose, report the first command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets), shown with `OWNER/REPO` in place of `{owner}/{repo}`. Where one exists and differs, report each differing field and the edit route for the `sweep-scope` entry in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets): read that ruleset, send it back through `gh api --method PUT "repos/OWNER/REPO/rulesets/<id>" --input -` with only those fields changed, and read it again; the ruleset rule below applies. Until row 2 matches, recommend removing the extra administrators and write keys before any ruleset grants the bypass; until row 3 matches, recommend reporting `test` first |
| 5 | `sweep-scope` required | The row 4 ruleset, and `docSweep` from the settings file | Where the sweep is on, that ruleset holds `{ "context": "sweep-scope", "integration_id": 15368 }`; where it is off, it holds no `sweep-scope` entry. Where the sweep is on and step 3 read the install pull request's head, or `main` holds no `.github/workflows/sweep-scope.yml`, the row reads `waits: add sweep-scope once the workflow on main reports it` | Report the planned state, the `sweep-scope` procedure in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) and the ruleset rule below |
| 6 | `main: no force-push or deletion` | As row 4 | Exactly one kept ruleset holds `non_fast_forward` and `deletion`, with `enforcement` `active`, conditions including `refs/heads/main` and an empty bypass list, as the second command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) sends | As row 4, with the second command |
| 7 | Allow squash merging | `gh api "repos/OWNER/REPO" --jq .allow_squash_merge` | `true`: every delivery merges with `--squash`, as [the deliver step](../resume/references/deliver.md) and [the merge route](../resume/references/herdr-job.md#the-merge-route) run it | Offer `gh repo edit OWNER/REPO --enable-squash-merge` |
| 8 | Allow auto-merge | `gh api "repos/OWNER/REPO" --jq .allow_auto_merge` | `true`: [the deliver step](../resume/references/deliver.md) queues `gh pr merge --auto`, which GitHub refuses while the setting is off. Where row 9 matches with exactly one `merge_queue` rule, the row reads `not needed: main merges through the native queue`, since on that route no session queues `gh pr merge --auto`, as [Delivery](../resume/references/deliver.md#delivery) says | Offer `gh repo edit OWNER/REPO --enable-auto-merge`, except where the row reads `not needed`, which offers nothing |
| 9 | Merge queue, only where `herdr` is `true` | `gh api --paginate --slurp "repos/OWNER/REPO/rules/branches/main"` | No `merge_queue` rule; or exactly one, with `merge_method` `SQUASH`, `deliveryLane` `false`, and a workflow under `.github/workflows/` on the ref step 3 reads that reports `test` and lists `merge_group` among its triggers, the route [Choose the delivery route](../resume/references/herdr-job.md#choose-the-delivery-route) defines | Report |

Where `herdr` is `false` or absent, row 9 reads `not checked: the Herdr add-on is off`.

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
