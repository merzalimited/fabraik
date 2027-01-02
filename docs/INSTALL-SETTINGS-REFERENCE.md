---
description: Every key of `.agents/factory-settings.json`, with its accepted values, its default when left out and what it does. It also says how `waitForOwner` sets when finished work waits for the owner.
---

# Settings file reference

Every key of `.agents/factory-settings.json`, with its accepted values, its default when left out and what it does. It also
says how `waitForOwner` sets when finished work waits for the owner.

```json title="JSON"
{ "waitForOwner": "when-needed" }
```

Added beside the other keys of `.agents/factory-settings.json`, this member lets an eligible job merge on its evidence.
Once it is on fetched `main`, it also turns the pre-approved run on. Without it every finished card waits
for the owner's yes, except a job a Herdr coordinator starts, which ignores the key.

| Entry | What it gives |
|---|---|
| [Keys](#keys) | Every key's accepted values, default when left out and purpose |
| [Security review](#security-review) | How to opt in to review for a single-owner tool, and how a Home [sets it for an enrolled project](#set-it-from-a-home) |
| [Merging on evidence](#merging-on-evidence) | What `on-screen` and `when-needed` let through, and the pages that hold their rules |
| [Changes past Tier 2](#changes-past-tier-2) | What holds a pull request's settings change for the owner's approval, and what that hold does not stop |
| [Propose a change with pull](#propose-a-change-with-pull) | How a change past Tier 2 becomes a held draft pull request, and what it prints |
| [Take back a tightening with undo](#take-back-a-tightening-with-undo) | How a tightening a `main` save recorded is proposed back |
| [Read a pull request with status](#read-a-pull-request-with-status) | The statuses of a settings pull request, and the list of open ones |
| [Run it for an enrolled project](#run-it-for-an-enrolled-project) | The pair that aims `main`, `pull`, `undo` and `status` at a Home's project, what then runs, and the [`profile` command](#read-an-enrolled-projects-security-profile) |
| [Keys with no tier](#keys-with-no-tier) | Which keys `main` refuses, and the pointer to `pull` |
| [One push destination](#one-push-destination) | The remote configuration a run refuses |

## Keys

The settings check refuses a key not listed here and any value a row does not accept. The `shared-files` skill's
"Repository settings and requirements" gives each key's rules, and the head of `scripts/lib/seat-settings.mjs` lists
what the check refuses. A pull request may
introduce a key that a pinned Herdr job's copy does not know: [delivery](../src/.agents/skills/resume/references/deliver.md#delivery)
passes over it, and the pull request's own required check judges it.

| Key | Accepted values | Default when left out | What it does |
|---|---|---|---|
| `version` | `1` | None; the file must hold it | Names the file format. The settings check refuses any other number |
| `runtimes` | A non-empty list naming `claude`, `codex` or both, each once | Both runtimes | Sets which runtimes the repository installs files for |
| `seats` | An object with the optional keys `claude` and `codex`, each mapping a seat name to its settings | None; the file must hold it, and an empty object names no override | Overrides a seat's model, effort or turn limit |
| `planApproval` | `true` or `false` | Off unless the file holds `"planApproval": true` | Asks the owner to approve each plan before anything is built. The session reads it from the fetched `main` and enforces it; an install reports its state. [Owner gate 3](../AGENTS.md#owner-gates) owns its meaning |
| `greptile` | `true` or `false` | Off | Installs the external review add-on |
| `herdr` | `true` or `false` | Off | Installs the Herdr add-on, which runs the repository's work in a terminal app |
| `deliveryLane` | `true` or `false` | On | Keeps coordinated Herdr jobs delivering one at a time through the local delivery reservation. With `false`, a job delivers through GitHub's native squash merge queue without it once GitHub confirms that queue on `main`; an active queue without `false` holds delivery. Set it only once the installed release knows the key. See [Choose the delivery route](../src/.agents/skills/resume/references/herdr-job.md#choose-the-delivery-route) |
| `docsSite` | `"off"`, `"local"` or `"online"` | `"off"` | Installs the docs site's folder at `local`, and also its build workflow at `online`, which keeps the finished site as a build output the repository publishes itself |
| `crossFamilyReview` | `true`, and only where both runtimes run, as they do when `runtimes` is left out | No setting authorizes cross-family review. With both runtimes, a review that would have gone to the other family is done by the family that wrote the change, without asking, unless the owner asks for the other family in that job's chat | Records the owner's authorization of a review by the other runtime's seat. The session reads it from the fetched `main`; an install reports its state. No update or check acts on it |
| `waitForOwner` | `"always"`, `"on-screen"` or `"when-needed"` | `always` when the file or the key is missing | Sets when finished work waits for the owner. The session reads it from the fetched `main`; the launcher, the Herdr coordinator and every board check also read it. At `always` every finished card waits for the owner and a run takes no card; at `on-screen` or `when-needed` a run takes `Ready` cards. A job a Herdr coordinator starts ignores it. An update never asks for it and never writes it |
| `jobHistory` | `true` or `false` | Off unless the file holds `"jobHistory": true` | Turns on content-free per-job history records, kept outside the checkout; [Job history](JOB-HISTORY.md) holds the record format, storage and deletion. The recorder reads it from the checkout the command runs in; an install reports its state |
| `securityProfile` | `"customer-product"` or `"personal-tool"` | `"customer-product"` when the file or key is absent | Sets the assumptions for [security review](#security-review) at the reviewed project's original base commit |
| `securityProfiles` | An object from an enrolled project's GitHub repository ID to `"customer-product"` or `"personal-tool"` | `{}` | In a Home, sets an enrolled project's security profile. It is read from the Home's fetched `main` and governs only where that project has no settings file |
| `coordinator` | An object of the optional keys `runtime` (`claude`, `codex` or `antigravity`), `model` (a model name) and `effort` (`low`, `medium`, `high`, `xhigh` or `max`) | Claude Code, `opus`, `medium` | Sets the runtime of the Herdr coordinator's session. Where `runtime` is `claude` or `antigravity`, `model` and `effort` set its model and effort; an Antigravity coordinator defaults to `gemini-4-neon-high` at `medium`, and the Claude Code jobs it starts run at `opus` and `medium`; a Codex coordinator's own session ignores both |
| `defaultJobRuntime` | `"claude"` or `"codex"`, and only one `runtimes` installs | `null`: a fresh job uses its coordinator's runtime, or under an Antigravity coordinator Claude Code, or Codex where Claude Code is not installed | Sets the runtime a fresh job starts on, unless that start names another runtime or model |
| `externalReviewUnavailable` | `true`, or a re-check date written `"YYYY-MM-DD"` | Off | Records the external review as unavailable for every job, so none reads the allowance or asks about it, until the key is removed or the date arrives. The session reads it from one fetched `main` commit; the `greptile` skill owns its rules |
| `supplementalReviewer` | An object with `runtime` (`"antigravity"`) and optional `model` (a model name, defaulting to `"gemini-4-neon-high"`) | Off (uses the repository's existing supplemental seat) | Routes the supplemental review pass to Antigravity (`agy`) on both cross-family routes when `agy` is available on the machine; falls back to the repository's configured supplemental seat and records the fallback when `agy` is unavailable |
| `autoReviewFallback` | `true` or `false` | Off unless the file holds `"autoReviewFallback": true` | Read on this repository's fetched `main` only; a Home job never takes it. Where it holds with `crossFamilyReview` and both runtimes, a Claude-built `code`-tier job takes a confirmed Codex reviewer-charter refusal's Claude Code stand-in without asking and declares `cause=setting-approved`; every other non-outage refusal, a Home job and the `sign-off` tier still ask the owner, and an evidenced quota, login or service outage keeps its own fallback route. Only a session started by hand can meet it: a coordinated job's review takes its charter from its verified workflow snapshot, so a changed charter refuses nothing there. Turning it on is past Tier 2, and an update changes no byte for it |
| `claudeReviewFallback` | An object with `runtime` (`"antigravity"`) and `model` (one of `claude-opus-5-5-low`, `claude-opus-5-5-medium`, `claude-opus-5-5-high`, `claude-sonnet-5-5-low`, `claude-sonnet-5-5-medium`, `claude-sonnet-5-5-high`) | Off (no Claude review fallback) | Read on fetched `main`; names the Antigravity Claude model the Claude review seats fall back to on Codex-built jobs |

`docSweep` is retired: a file holding it, true or false, is accepted and the key ignored.
`preApprovedRun` is retired: the settings check refuses a file that holds it, naming the key, so remove it.
`productManager` is retired with the product manager run. The settings check refuses a file that holds it and says to
remove it; a pre-approved run builds from `Ready`.

`workflowGuides` is retired with the workflow guides. The settings check refuses a file that holds it and says to remove it. `fabraik update` reads a committed value only to verify the release it replaces.

## Security review

`customer-product` keeps strict review for customer and multi-tenant risks. Choose `personal-tool` for a tool
with one owner, even if its source is public. The reviewer trusts all the owner's devices, enforces credential
custody and the project's stated threat model, and dismisses hypothetical hostile-host and multi-tenant risks.
Simplifying or removing an overbuilt guard still requires the owner's approval for that exact change.

Both profiles keep the same review triggers, test-driven development, red and green receipts, discrimination
proofs and executed mutation tests. A proposed profile change cannot govern its own review.

First install a release that supports `securityProfile` in the project and in any Home running the command.
To opt in, run `node scripts/settings.mjs pull securityProfile=personal-tool`. To restore the default, use
`node scripts/settings.mjs pull securityProfile=default`. Either change of profile opens a
[held draft](#keys-with-no-tier) for the owner's approval of the exact head and base policy.

### Set it from a Home

A Home can set the profile of an enrolled project, one its `<home>/.agents/home-projects.json` lists as
`"coordinated": true`, with `securityProfiles` in the Home's own `.agents/factory-settings.json`. The key maps the
project's GitHub repository ID, which is its `repositoryId` in that list, to `"customer-product"` or `"personal-tool"`.
The Home needs the installed workflow. A lock-based Home, set up by [`init --home`](INSTALL-INIT-REFERENCE.md#set-up-a-home) with
`<home>/.agents/fabraik-lock.json`, can neither propose nor approve this setting. Before adding the key, follow
[the update and rollback order](INSTALL-UPDATE.md#add-or-remove-securityprofiles-in-a-home).

Which value governs a job is decided at the project base, the commit the job's work starts from on the project's `main`:

| Home entry for the repository | Project settings file at the base | Value |
|---|---|---|
| Yes | None | The Home entry |
| No | Present and readable | The file's `securityProfile`, or `customer-product` where the file leaves it out |
| No | None | `customer-product` |
| Yes | Any file, readable or not | Unresolved |
| No | Malformed | Unresolved |

Unresolved stops that project's reviews. Home settings that cannot be read are unresolved too, and so is a project whose
clone's effective origin is not the listed repository, whatever the map holds. Only the project base and the Home's
fetched `main` are read, so no worktree file, project head or Home pull request head chooses the value.

| Cause | Remedy |
|---|---|
| A readable project settings file beside a Home entry | Remove the Home entry through a Home pull request, so the file governs; or the owner removes the file from the project's `main` and the job is rebased onto it, so the entry governs |
| A malformed project settings file, no Home entry | The owner repairs the project's `main` and the job is rebased onto it |
| A malformed project settings file beside a Home entry | The owner repairs the project's `main` and the job is rebased onto it. Removing the entry cannot repair the file. If the repair keeps a settings file, remove the entry too |

Adding, changing or removing an entry, or moving it to another ID, in either direction, is a change with
[no tier](#keys-with-no-tier). In the Home, propose it for the Home itself with `pull`, without the `--project` and
`--clone` pair, which would edit the project's settings instead. The draft waits for the owner's approval of the exact
head and base policy.

> The value replaces the whole map. Repeat every other project's entry, or the change removes it.

```sh title="Terminal"
node scripts/settings.mjs pull 'securityProfiles={"{{REPOSITORY_ID}}":"personal-tool","{{OTHER_REPOSITORY_ID}}":"customer-product"}'
```

Replace each placeholder with a repository ID. To remove one entry, give the map without it.
`securityProfiles=default` removes them all, and is also how to remove the last entry: never give an empty map, which
stays in the file as a stored key.

An entry follows the repository ID:

| What happens to the project | What happens to its entry |
|---|---|
| The repository is renamed or transferred | The ID stays, and so does the value |
| The project is removed from the list | The entry stays and does nothing |
| The same repository is enrolled again | The entry applies again |
| The repository is recreated | It has a new ID and no entry |

While the map is not empty, an enrolled project whose listed ID differs from GitHub's live ID is unresolved, whether or
not it has an entry. The [`profile` command](#read-an-enrolled-projects-security-profile) shows what governs a job.

## Merging on evidence

Under [owner gate 2](../AGENTS.md#owner-gates), `waitForOwner` is the one switch behind merging on evidence. At
`when-needed`, an eligible job merges with no yes unless a wait reason holds; `on-screen` does the
same but also holds work on screen. [Owner gate 2](../AGENTS.md#owner-gates) and its linked procedure define eligibility.
Leaving a card out of `Ready` prevents automatic pickup; after a direct start, mark it `show-me-first` or set
`waitForOwner` to `always` to hold delivery. The write-up the judgement reads is one the session declares itself:
only the fresh review and the published body show that it is true. A Herdr job ignores
`waitForOwner`. See [the Herdr merge route](../src/.agents/skills/resume/references/herdr-job.md#the-merge-route) for its holds.

- The resume skill's [merge-on-evidence reference](../src/.agents/skills/resume/references/merge-on-evidence.md) owns the
  levels, the eight wait reasons and the `node scripts/board.mjs --waits` command, which reads the board for the
  card's marker. It also owns that command's output lines and exit codes, and what happens at push.
- The [pre-approved run](../src/.agents/skills/resume/references/pre-approved-run.md) rules own the launch, the
  enforcement of the setting check and the recovery from it.

## Changes past Tier 2

A settings change that tightens `waitForOwner`, turns `planApproval` on, turns `autoReviewFallback` off, removes `claudeReviewFallback`, changes
`supplementalReviewer`, sets, changes or clears `defaultJobRuntime`, or changes a seat override in `seats` is Tier 2, and `main` takes it directly, `defaultJobRuntime` only when
saved alone. Every other change, a loosening, an add-on, an untiered
key or an unknown key included, is past Tier 2 and reaches `main` only through a pull request that carries the owner's
approval of that exact change. A direct push of it is refused. For a key the settings file knows, `node scripts/settings.mjs pull` opens that pull request.

A pull request whose settings file differs from fetched `main`'s by such a change holds under the `settings` wait
reason. `gh pr ready` and `gh pr merge` refuse it in every session, and a Herdr job's merge route holds it under the
`settings` reason until he approves it in the Queue panel or through the Coordinator. A panel pick records his approval
with no further prompt, except for an enrolled project, which needs the Coordinator. Elsewhere the owner approves it with
`node scripts/settings.mjs approve-settings --pull=<n> --head=<40 hex> --base=<64 hex>`, which asks him through the
runtime's permission prompt. Either way the approval is written only for the pull request, head and base policy he was shown. A new head, or a change to `main`'s settings file or classifier,
asks again. Every merge, `--auto` or not, names the judged head with `--match-head-commit`.

> This hold is an accident-catcher under one shared GitHub login. The owner and every agent act as the same GitHub
> account, so GitHub cannot tell the owner's approval from an agent's. It stops a settings change past Tier 2 that a
> pull request carries by accident, an agent's plainly written raw approval, and a Herdr job's approval of its own
> change. Run directly, the approval command asks the owner through the runtime's permission prompt. A Queue panel pick
> runs it without that prompt, so an agent in a terminal outside Herdr could imitate the pick while a settings question
> waits. The hold does not stop an agent that
> deliberately bypasses the local hooks or prompts or writes the approval under the owner's account, and a change to
> `main` after a pull request joins the merge queue is not judged again. A commit pushed to a pull request after its
> auto-merge is armed is not judged again either. No hardware or keychain signing path exists
> to make the approval a separate identity.

### Propose a change with pull

`node scripts/settings.mjs pull <key>=<value|default> ...` takes the same changes as `main`, except a seat address, which
it refuses with a pointer to `main`. It acts on the repository it runs in, or on an enrolled project's clone where it is
given that project's pair, as [Run it for an enrolled project](#run-it-for-an-enrolled-project) says.

1. It fetches `main` from `origin` now, never moving `origin/main`, and judges the batch as the one settings file it
   gives, so a change valid only beside another in the batch is admitted. It refuses a batch that `main`'s classifier does
   not hold for the owner, saying that nothing needs a pull request and that `main` takes it. For an enrolled project the
   running copy's own tier rules judge the change, and the project's classifier is never run.
2. From a disposable copy of `main` it commits that settings file alone, pushes the commit to a new branch
   `settings/<16 hex>` with no hook, no tag and no force, and opens a draft pull request of it against `main`. It reads
   no GitHub status first, and it never touches `main`'s push gate.
3. It reads the pull request back and prints, for each changed key, `<key>: <old> -> <new>` and a line saying what the
   new value does, drawn from the table above, then one outcome:

| Outcome printed | Exit |
|---|---|
| `Opened draft pull request #<n> at <head>`, the `status` command, then the approval command | 0 |
| `Pushed settings/<hex> to <repository>, but no pull request was confirmed: check that branch for a draft before running pull again` | 1 |
| `Opened #<n>, but its head could not be confirmed`, with the `status` command | 1 |

A refused batch, or a push that fails, exits 1 with the reason on stderr and no pull request. Check the repository for the
branch before running `pull` again after a failed push or an unconfirmed pull request: the command never deletes a remote
branch.

The printed approval command is preceded by the line "To approve it, run `git fetch origin` first, then:", because
`approve-settings` does not fetch. For an enrolled project that line reads "To approve it, in <name>'s own clone run
`git fetch origin` first, then:", and the approval command is run in that project's own clone, where it takes no pair.
The order is the draft, `git fetch origin`, the owner's `approve-settings`, `gh pr ready`, the pull request's checks and
the merge. A change to `waitForOwner` in a repository with `herdr` on also prints that Herdr jobs ignore it and keep their
`show-me-first` hold.

In an adopter, `runtimes`, `herdr`, `greptile` and `docsSite` also install or remove files. For them `pull`
opens the draft with only the settings change, prints no approval command and says to follow "Settings chosen at install"
in [Update an install](INSTALL-UPDATE.md#settings-chosen-at-install) on the branch before CI can pass, then to approve
the head that results. The canonical repository's required checks have not been run against each of these keys, so this
manual states no result for them.

### Take back a tightening with undo

A `main` save that tightens `waitForOwner`, `planApproval` or `claudeReviewFallback` records each such key's prior
effective value in its commit message, as `Settings-Prior: <key>=<JSON value>`, and prints the line
`Undo the tightening with: node scripts/settings.mjs undo <40 hex>` on stderr. Its stdout stays `Saved to main as <commit>`.
For an enrolled project that line ends with the project's pair, as [Run it for an enrolled
project](#run-it-for-an-enrolled-project) says.

`node scripts/settings.mjs undo <40 hex>` accepts only a commit that has one parent and is in `main`'s history as fetched
now, whose every `Settings-Prior` key is one of those three, once each, and really tightened between the commit's parent
and the commit, with the recorded value the one its parent held. It refuses where `main` no longer holds the commit's
value of a key. Paths the commit changed outside the settings file do not matter. It then runs `pull` for only those keys,
restoring their prior values, so the loosening waits for the owner like any other and prints the same outcomes. A refusal
exits 1 with the reason on stderr, before anything is pushed.

### Read a pull request with status

`node scripts/settings.mjs status --pull=<n>` reads pull request `<n>` of `origin`'s repository, which must be from that
repository and based on `main`. It fetches `main` and the pull request's head into private refs, requires the head to be
the one GitHub reports, removes the refs and moves no `origin` ref. It prints `<key>: <old> -> <new>` for each key whose
effective value the pull request changes, measured from where its head left `main` (from the merge commit's first parent
for a merged pull request), then one line, `Pull request #<n>: <status>`:

| Status | Meaning | Exit |
|---|---|---|
| `pending` | The pull request is open. The line adds `hold: owed`, `hold: approved`, `hold: none` or `hold: unknown`. With the first two it names the head and the policy: owed until the owner's approval of that head names the current policy, approved once it does. `none` means `main`'s classifier holds nothing; for an enrolled project it means the running copy's classifier holds nothing. `unknown` is for an enrolled project whose own `main` carries a settings classifier that is not this release's: no approval is read, and the line is followed by `This project's own main decides whether an approval is needed: its settings rule differs from this release's.` | 0 |
| `applied` | The pull request merged and `main` now holds every proposed value | 0 |
| `merged-not-read-back` | The pull request merged, but its merge commit is not in `main`'s history or `main` no longer holds a proposed value, as after a later revert | 0 |
| `closed` | The pull request closed without merging | 0 |
| `no-settings-change` | The pull request changes no setting | 1 |

A read that fails, a head that moved since GitHub reported it, or a pull request from another repository or not based on
`main` exits 1 with the reason on stderr and nothing on stdout. A private ref that could not be removed is named on
stderr and turns the exit status to 1, after any status already printed. `status` never prints an approval command, so
it cannot send an adopter to approve a head whose files are not yet prepared.

`status --json --pull=<n>` makes the same read and exit codes, and prints one JSON line in place of the text:
`{"number","url","state","hold","changes"}`. `url` is built from the checked origin and `<n>`, as
`https://<host>/<owner>/<name>/pull/<n>`, never taken from GitHub's reply. `state` is the status in the table, `hold` is
`owed`, `approved` or `none`, `unknown` for an enrolled project whose own `main` carries a settings classifier that is not this release's, or null where the pull request is not pending, and `changes` lists `{ "key", "from", "to" }`
for each key the text form prints.

`status --json` alone lists the open settings pull requests and fetches nothing. It prints
`{"repository":"https://<host>/<owner>/<name>","pulls":[<n>,...]}`. `repository` is built from the checked origin as a
single read builds its `url`, so a caller can check that each link it reads lies under it. `pulls` holds the numbers,
newest first, of the open pull requests from `origin`'s repository into `main` whose branch is `settings/` and 16
hex, the form `pull` pushes. It leaves out pull requests from a fork, onto another branch or from any other branch name.
GitHub's search index can lag a new pull request, so the rows are filtered here. It exits 1, with the reason on stderr and
nothing on stdout, where the list cannot be read or holds 1000 rows, which may not be the whole list.

### Run it for an enrolled project

A Home runs `state`, `main`, `pull`, `undo`, `status` and `approve-settings` for a project it enrolls by adding the pair
`--project=<name> --clone=<path>`: `<name>` is the project's entry in the Home's `home-projects.json`, listed as
`"coordinated": true`, and `<path>` is that entry's clone. Run them in the Home. The command is the Home's own copy and
acts on the clone. Give both options, each with a value: half a pair exits 2 with the usage on stderr. A name the Home does
not enroll, a clone that is not that project's clone, or a clone whose `origin` git sends to another repository than the listed one by a URL rewrite, exits 1 with the reason on stderr, before any fetch or write.

For an enrolled clone, `state` checks `.agents/factory-settings.json` and `.agents/factory-manifest.json` at the same
fetched `main` commit. If both are absent, it prints `readAt`, `cap` and `"project": { "homeGoverned": true }`.
Queue Settings points to the Home listed for that clone. Manage seats and workflow settings in the Home's own scope.
A project with its own installation keeps its own saves and pull requests.

A standalone repository and the Home itself need both files. A single missing file or a malformed file fails the read
for any repository. The command exits 1, prints only the cap on standard output and reports the error on standard
error. Settings checks the manifest without requiring a release tag.

No code of the project runs, since its clone's `core.hooksPath` can name a folder the project commits:

- Every git command of the run has hooks off, the fetch of `main` included.
- A proposal (`pull` or `undo`) checks no file out, so no filter the clone configures runs. A `main` save does check out, since its renderer and push gate need the files.
- The running copy's tier rules judge the change, and the project's classifier is never run. The policy an approval names
  is still the one the merge path reads, since it hashes the repository name and the blob ids of `main`'s settings file
  and classifier, and runs nothing. Where the Home's release and the project's judge a change differently, the merge path
  still decides by the project's own `main`, so the difference can delay a merge and never let one through.
- A `main` save is the one exception, and it is a limit of this route: its one push still runs the project's own pre-push
  hook and push gate from its `main`, because skipping them would let through what the gate refuses.

The commands an enrolled run prints for the Home to run end with the pair, each argument in single quotes for a POSIX
shell, as in `node scripts/settings.mjs status --pull=<n> '--project=<name>' '--clone=<path>'`. The `undo` line a `main`
save prints and the `status` line a `pull` prints carry it. The approval command does not, as above.

The pair aims a command at the project's settings. [`securityProfiles`](#set-it-from-a-home) is the Home's own key, so
`pull` takes no pair for it.

#### Read an enrolled project's security profile

`profile` is a read for a job's reviews. Run it in the Home; a coordinated job runs the script from
`$FABRAIK_WORKFLOW_ROOT`, and a lock-based Home with no pinned workflow through the
[verified launcher](INSTALL-INIT-REFERENCE.md#run-a-verified-command):

```sh title="Terminal"
node scripts/settings.mjs profile --project={{PROJECT_NAME}} --clone={{CLONE_PATH}} --issue={{CARD_NUMBER}}
```

All three options are required and no other is accepted. The one worktree of the clone on branch `job/<N>` gives the
project base: where its `HEAD` left the clone's `origin/main`. The command fetches the Home's `main` and fetches nothing
in the project's clone, to which it writes nothing.

| Exit | Output | Meaning |
|---|---|---|
| 0 | `Enrolled Home project: <name>`, then `Security profile: <value> (<source>; repository <id>; project base <commit>; Home main <commit>)` | The value governs. `<source>` is `Home settings`, `project settings` or `default` |
| 1 | `Security profile: unresolved (<cause>)` | No value governs. The cause quotes no settings |
| 2 | Nothing on standard output; the reason on stderr | A bad argument, a project or clone the Home does not admit, or not exactly one worktree on `job/<N>` |

[The job steps](../src/.agents/skills/resume/references/home-job.md), under **Security profile**, say
when a session runs it and what it does with each result.

### Keys with no tier

`version`, `deliveryLane`, `coordinator`, `externalReviewUnavailable`, `jobHistory`, `securityProfile` and
`securityProfiles` have no tier.
`main` refuses a batch that changes one, naming `node scripts/settings.mjs pull`. `pull` opens them as a held draft like any other change past Tier 2.
`main` refuses a batch whole, so a refused key saves nothing beside it.

`pull` and `undo` are held by the same accident-catcher as the approval above. An agent's plain call opens only a draft
that still waits for the owner's approval of its exact head. Nothing here stops an agent that bypasses the hooks, acts
under the shared login or writes the approval itself.

## One push destination

A pre-approved run publishes only to the repository it fetches from. A `pushurl` or a rewrite rule can make
`git remote get-url --push origin` differ from `git remote get-url origin`. The guard then refuses every publish in the
run until the difference is gone. It also refuses a push while `remote.origin.push` is set, because that setting can
send the push to another branch.

## Next steps

- [Init command reference](INSTALL-INIT-REFERENCE.md) lists every question, file and exit code of `init`.
- [Check an install](INSTALL-CHECK.md) reports what an installed copy still needs.
