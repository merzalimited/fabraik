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
   `OWNER/REPO` and never relies on `gh`'s default repository. Every command, the first `gh repo view` included, runs
   with the environment variable `GH_HOST` set to `github.com` and with `GH_DEBUG` set to `0` and with `GH_REPO` unset,
   so `gh` reaches the confirmed repository on github.com and logs no response, since a logged workflow listing carries
   download links with temporary tokens; the owner confirms the repository as `github.com/OWNER/REPO`.
2. Where `viewerPermission` is not `ADMIN`, rows 2, 4 and 6 read `unknown: needs an administrator's read`, since
   GitHub gives the bypass list and deploy keys only to an administrator. The run then reports every row and offers
   nothing.
3. Read `main`'s commit with `gh api "repos/OWNER/REPO/commits/main" --jq .sha` and use that commit as `<ref>` for
   every read of `main` below. Read the settings file with
   `gh api -H "Accept: application/vnd.github.raw" "repos/OWNER/REPO/contents/.agents/factory-settings.json?ref=<ref>"`,
   a 404 meaning `main` holds none only where the commit read succeeded. Where `main` holds none and row 3's pull
   request is `OPEN` with base `main`, the install has not merged: read the settings file and the workflows at its
   `headRefOid` and label every value read there as proposed, since it is not yet on `main`. Where `main` holds none
   and no such open pull request exists, each row that reads the settings file is `unknown: main holds no settings
   file`. List the workflows with `gh api "repos/OWNER/REPO/contents/.github/workflows?ref=<ref>" --jq '.[].path'`,
   which prints only paths, since a private repository's listing carries download links with temporary tokens, and
   read each raw as the settings file is read. The report names the commit each read used.

## Settings file values

Read the settings file as step 3 says; where it holds none, every key takes its default. `herdr` and
`deliveryLane` are each absent or a JSON boolean. Absent, `herdr` means the add-on is off, as
[Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says, and
`deliveryLane` means `true`. Any other value, or a file that is not one JSON object, makes each row that reads it
`unknown`, naming the key and the value read.

## The settings

| Row | Setting | Read | Matches when | Action |
|---|---|---|---|---|
| 1 | Private repository, default branch `main` | `gh repo view OWNER/REPO --json visibility,defaultBranchRef` | `visibility` is `PRIVATE` and the default branch is `main`, as "What a repository needs" in [Repository settings and requirements](../shared-files/SKILL.md#repository-settings-and-requirements) says | Report; the owner changes it in GitHub |
| 2 | Administrator bypass holders | `gh api --paginate "repos/OWNER/REPO/collaborators?permission=admin"` and `gh api --paginate "repos/OWNER/REPO/keys"` | The whole administrator list is the one login the owner names as the repository's owner, and no key has `read_only` false, as [Administrator bypass](../shared-files/SKILL.md#administrator-bypass) says | Report each extra administrator and each write key for the owner to remove in GitHub |
| 3 | `test` check reported | The owner names the install pull request by its number in `OWNER/REPO`; a link counts only where it names `github.com/OWNER/REPO`, and only its number is used. `gh pr view <number> --repo OWNER/REPO --json state,baseRefName,headRefOid` confirms base `main`; then `gh api "repos/OWNER/REPO/commits/<headRefOid>/check-runs?check_name=test"` | A run whose `app.slug` is `github-actions` | Report; mark the pull request ready, as the steps init printed after install say |
| 4 | `main: required checks` | `gh api --paginate "repos/OWNER/REPO/rulesets"`, then `gh api "repos/OWNER/REPO/rulesets/<id>"` for every listed ruleset whose `source` is `OWNER/REPO` and whose `target` is `branch`; keep those whose `name` is `main: required checks` or `main: no force-push or deletion`, or whose `conditions` include `refs/heads/main`, since the list carries no conditions. A kept ruleset has a row's purpose where it bears that row's name or holds that row's rules | Exactly one kept ruleset has this row's purpose, and it has `enforcement` `active`, conditions exactly `{ "ref_name": { "include": ["refs/heads/main"], "exclude": [] } }`, a bypass list that is exactly the one entry `{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }`, and the `test` entry with `integration_id` 15368 and the strict policy. Report any extra rule it holds without judging it; row 5 judges the required checks | Report each field that differs from the planned state, or that no ruleset has this purpose. The owner makes the change on the repository's Rulesets page, `https://github.com/OWNER/REPO/settings/rules`, to the values [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) gives. Where the ruleset with this purpose also includes a branch other than `main`, report that narrowing it would take that branch out of its scope, and recommend a separate ruleset for `main`. Until row 2 matches, recommend removing the extra administrators and write keys before any ruleset grants the bypass; until row 3 matches, recommend reporting `test` first |
| 5 | Required checks with a live producer | `gh api --paginate --slurp "repos/OWNER/REPO/rules/branches/main"` and `gh api "repos/OWNER/REPO/branches/main"`, compared with the workflow files on `main` and each workflow's state, from `gh api --paginate "repos/OWNER/REPO/actions/workflows" --jq '.workflows[] \| [.path, .state] \| @tsv'` | Every required check is live, and reported in the merge queue where `main` has one, as [Required check producers](#required-check-producers) says. Where neither read requires a check, the row reads `none required`, which row 4 reports | Report each check missing from the merge queue, and each disabled one with the workflow for the owner to enable. Report each orphaned check and where it is set, for the owner to remove: its ruleset on the Rulesets page, or classic protection on the repository's Branches settings page |
| 6 | `main: no force-push or deletion` | As row 4 | Exactly one kept ruleset has this row's purpose, with `enforcement` `active`, conditions exactly `{ "ref_name": { "include": ["refs/heads/main"], "exclude": [] } }`, an empty bypass list, and `non_fast_forward` and `deletion`, as the second command in [Branch rulesets](../shared-files/SKILL.md#branch-rulesets) sends | As row 4 |
| 7 | Allow squash merging | `gh api "repos/OWNER/REPO" --jq .allow_squash_merge` | `true`: every delivery merges with `--squash`, as [the deliver step](../resume/references/deliver.md) and [the merge route](../resume/references/herdr-job.md#the-merge-route) run it | Offer `gh repo edit OWNER/REPO --enable-squash-merge` |
| 8 | Allow auto-merge | `gh api "repos/OWNER/REPO" --jq .allow_auto_merge` | `true`: [the deliver step](../resume/references/deliver.md) queues `gh pr merge --auto`, which GitHub refuses while the setting is off. Where `herdr` is `true` and `gh api --paginate --slurp "repos/OWNER/REPO/rules/branches/main"` holds a `merge_queue` rule, the row reads `not needed: main merges through its merge queue`, since on that route no session queues `gh pr merge --auto`, as [Delivery](../resume/references/deliver.md#delivery) says; row 9 judges the queue itself. Where `herdr` is not `true` and that read holds a `merge_queue` rule, the row reads `not matching: main requires a merge queue, which only the Herdr add-on delivers through`, and its action reports turning the Herdr add-on on or removing the queue rather than offering auto-merge | Offer `gh repo edit OWNER/REPO --enable-auto-merge`, except where the row reads `not needed` or names the merge queue, which offers nothing |
| 9 | Merge queue, only where `herdr` is `true` | `gh api --paginate --slurp "repos/OWNER/REPO/rules/branches/main"` | No `merge_queue` rule; or exactly one, with `merge_method` `SQUASH`, `deliveryLane` `false`, and a workflow under `.github/workflows/` on the ref step 3 reads that reports `test` and lists `merge_group` among its triggers, the route [Choose the delivery route](../resume/references/herdr-job.md#choose-the-delivery-route) defines | Report |

Where `herdr` is `false` or absent, row 9 reads `not checked: the Herdr add-on is off`.

A ruleset is a guard with no file, so this skill writes none: its change needs the owner's sign-off of the planned
state and then a reviewed commit recording the state read back, bypass list included, as the guard rule under
[6. Verify and review](../resume/references/review-and-push.md#6-verify-and-review) says. The owner makes the change on
the Rulesets page.

## Required check producers

Row 5 takes the required checks from each `required_status_checks` rule and from classic branch protection,
`protection.required_status_checks`. It compares them only with the workflow files at `main`'s commit: where step 3
read the install pull request's files instead, the row is `unknown: the install has not merged`.

- **Live**: a job reports exactly that name before the merge, in a workflow whose state is `active` and that runs for a
  pull request into `main` or a push to its branch; one that runs only on pushes to `main` reports too late. The name is
  the job's `name`, or its job ID where it has none. A name holding an expression counts where the expression plainly
  gives that name for such an event, such as `test` for a ready pull request and another name for a draft. A job that
  calls a reusable workflow reports `<calling job> / <called job>`: read the called file, as data, from the github.com
  repository and ref its `uses` names, the one read here that may leave `OWNER/REPO`.
- **Missing from the merge queue**: a live check on a `main` with a `merge_queue` rule, where no job reports it for
  `merge_group`, so the queue waits on it forever. Recommend making a job report that name for `merge_group`, adding the
  trigger only where the workflow lacks it, not removing the check.
- **`unknown`**, with its reason: the check names an app other than GitHub Actions (15368) in `integration_id` or
  `app_id`; or a matrix job, an expression that does not plainly settle, or a called file or a workflow state that
  cannot be read could give the name. A `workflows` or `code_scanning` rule also counts as one `unknown`, since it
  requires checks it does not name.
- **Disabled**: a check that only a workflow whose state is not `active` would report, so a pull request waits on it
  until that workflow is enabled. Name the workflow and recommend enabling it. Recommend removing the check only where
  the owner says it is retired.
- **Orphaned**: any other check. No workflow file produces it before the merge, so a pull request can wait on it
  forever. Recommend that the owner remove it once they confirm that nothing without a workflow file, such as an outside
  service or CodeQL default setup, still reports it. Where the orphaned check is `test`, recommend restoring its
  workflow instead, since row 4 requires that check.

One check that is orphaned, disabled or missing from the merge queue makes the row not matching; otherwise one `unknown`
makes it `unknown`.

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
