---
description: Update an installed repository to a release you name, so its shared workflow files match that release's verified bytes. Owner files stay intact except for the bounded Codex configuration merge, exact stock index-row retirement and writing an absent lane policy.
---

# Update to a named release

Update an installed repository to a release you name, so its shared workflow files match that release's verified
bytes. Your files stay intact except for the bounded Codex configuration merge, exact stock index-row retirement and
writing an absent lane policy in [the ownership table](INSTALL-INIT-REFERENCE.md#what-it-writes).

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" update "{{TAG}}" [--target "{{TARGET}}"] [--from "{{BASELINE_TAG}}"] [--answers "{{ANSWERS_FILE}}"]
```

Replace `{{TAG}}` with the release to install, `{{FABRAIK_DISTRIBUTION}}` with the path of your Fabraik distribution
and `{{TARGET}}` with the installed repository's root. `{{BASELINE_TAG}}` is the installed release, which only
an update without a release record needs, as [Run the update](#run-the-update) says.
`{{ANSWERS_FILE}}` is the file [When a release needs a setting](#when-a-release-needs-a-setting) describes. For
example:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" update "{{TAG}}" --target "{{TARGET}}"
```

Update prints the release's decisions, writes the verified shared files, prints what each release it crossed offers to
adopt and exits with a code that
[Results and recovery](#results-and-recovery) explains.

A Home set up by `init --home` holds only a lock and runs no update job. Move it with
[Update a Home](INSTALL-INIT-REFERENCE.md#update-a-home), which replaces no shared file, writes no manifest and commits
the new lock itself. The release it starts from is the `tag` in its committed `fabraik-lock.json`, so read the notes of
each release published after that one first. [What you can adopt](#what-you-can-adopt) covers a Home too. The other
sections describe a repository with an installed workflow, except where that page sends you to one.

## Herdr machines and the queue panel

Read this before the update where the repository has the Herdr add-on on. On every Herdr machine, answer no approval
question in the Queue panel between the update's merge and a passing check. Once the update is merged, fetch it and
bring the root checkout's `main` up to it, so both hold the new release. An enrolled project and its Home adopt the same
release, so update the Home the same way first and bring its root checkout's `main` up to it too. Then run this
distribution's `fabraik.mjs herdr-setup --target "{{ROOT_CHECKOUT}}"`, where `{{ROOT_CHECKOUT}}` is the repository's
root checkout or, for an enrolled project, its Home, and then `fabraik.mjs herdr-check --target` with the repository's
own root checkout, and expect exit 0 from the check. Once the panel is current it refuses an approval option it does not
know, but the panel still running during the first upgrade does not.

## Run the update

Run an update as its own job, on an update card picked like any other card. Publishing a release approves no update,
and neither does the release lag that [the check](INSTALL-CHECK.md) reports. Start the job through
[the `resume` skill](../src/.agents/skills/resume/SKILL.md#3-start-the-job), in a job worktree. `{{TARGET}}` is that
worktree's root, and update refuses the canonical repository.

Allow more than an hour. In one recorded run the update card took about 70 minutes, in one session that came close to
its context limit. Start the card in a fresh session.

1. Find the installed release. Where `.agents/factory-manifest.json` holds a `release` record, its `tag` is the
   installed release. An install from a copy at a release tag records it, and so does every update. An older install
   holds none. Neither does an install from a copy at no release tag, which init reports with a `Release record: none`
   line. Without a record, the installed release is the tag you installed from, kept in your installation records.
   [The installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) explains the record.
2. Get the new release. Choose its tag explicitly, such as the release your update card names. Clone it beside your
   project, outside its repository, as
   [Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) says, with `{{TAG}}` the new
   release. That checkout is `{{FABRAIK_DISTRIBUTION}}`.
3. Read the notes of each release after the installed one, up to `{{TAG}}`, in
   `{{FABRAIK_DISTRIBUTION}}/docs/releases/`. Where any of them asks you to activate a bundled guard and
   capability, follow
   [the bundled activation rule](../src/.agents/skills/shared-files/SKILL.md#guard-and-capability-activation) from this
   step on.
4. Commit the installed baseline. Shared files, their modes, rendered seats and the manifest must match the trusted
   previous release, in both the current commit (`HEAD`) and the working tree. Committing a shared-file edit does
   not make it an accepted baseline. If the guide row is present, commit `docs/README.md` and keep its staged and
   working copies clean. Customer files outside the affected paths may remain dirty.
5. If the update replaces or removes the installed delivery-lane contract, [drain the delivery lane](#drain-the-delivery-lane)
   before you run it.
   If it changes another file a running job shares with the root checkout, follow the pre-merge checks in
   that drain too. [Guard and capability activation](../src/.agents/skills/shared-files/SKILL.md#guard-and-capability-activation)
   lists those files for each runtime. The updater does not check for running jobs. A job left running keeps its
   version, and its delivery stops until you withdraw it.

   Run the update from the job worktree. Where step 1 found a `release` record, leave `--from` out. Where
   it found none, pass the installed release as `--from`. A supplied `--from` must agree with any recorded release.

   ```sh title="Terminal"
   node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" update "{{TAG}}" --target "{{TARGET}}" --from "{{BASELINE_TAG}}"
   ```

   A successful update writes the record for the next one. Keep that run's `adopt:` lines with its run-log receipt,
   in the job notes or the draft pull request body, for the pull request, since a rerun prints none.
6. Check the result with the same distribution, without `--from`, since the update has recorded the new release.

   ```sh title="Terminal"
   node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check --target "{{TARGET}}"
   ```

   Exit 0 means every category is healthy, and [Read the report](INSTALL-CHECK.md#read-the-report) explains any
   finding. Then commit the update with your settings and deliver it, as
   [Results and recovery](#results-and-recovery) says.

The rest of this section describes the update of an installed workflow.

Update verifies the installed release from its recorded canonical repository and the new release from the distribution.
A private-to-public update needs access to the original private release, including **Contents: read** and **Attestations: read**
for a fine-grained token. Restore that access and the original baseline proof if unavailable; do not substitute a public asset.
Public-to-private migration is refused. Use the public distribution for subsequent updates.

Update verifies the asset of the installed release and of the new release and, after a successful update, of each
release published between them, up to ten, as [What you can adopt](#what-you-can-adopt) says. Each
release load also verifies the attestation of the release and of its asset with `gh`. It must be installed and
signed in. The downloads of a public release stay anonymous. It then prints the requested release's decisions and asks for any newly required settings. It checks every affected path before writing. It replaces and re-renders proven shared files, and removes
only proven shared files the release retires or your changed settings leave out. It writes the manifest last.

Update preserves every byte outside `AGENTS.md`'s shared region within that file.
The project files in [the ownership table](INSTALL-INIT-REFERENCE.md#what-it-writes) stay untouched except for the
bounded Codex configuration merge, the exact stock guide-row retirement and writing an absent lane policy.
`.agents/factory-settings.json` and the four carried lint scripts stay untouched.
Update never imports or directly executes downloaded or target modules, invokes hooks, commits, pushes, or changes Git configuration.

Native Git still uses your configured helpers, including attribute filters during file-mode recording; that boundary
is Git's own. On a checkout that does not take executable modes from disk, mode recording may stage affected shared
files. Review the Git index along with the files.

## Drain the delivery lane

If the update replaces or removes the installed `scripts/lib/delivery-lane-contract.test.mjs`, do all four steps
before running the update. Turning the Herdr add-on off removes that file.

If the same update also changes another shared file listed in step 5 of [Run the update](#run-the-update), keep
coordinator starts paused through merge. After review settles, repeat steps 1, 3 and 4 with fresh evidence on
each delivery attempt. Check immediately before reserving delivery, including after releasing a reservation.
Without a reservation, check immediately before marking the pull request ready, including on the native merge
queue route. If neither step applies, check immediately before submitting the update for merge.

Apply the same decision at both checks. Each requires zero reservations and watchers. After the pre-merge check,
continue that attempt without waiting for its own later delivery records to clear.

If step 5 calls for pre-merge checks without a lane replacement or removal, do steps 1, 3 and 4 before merge
with zero jobs.

For a Home, check the Home and every enrolled project marked `"coordinated": true` in the Home's
`home-projects.json` file. Each project has its own space and delivery records even though its jobs use the
Home's workflow.

1. Pause the repository's Herdr coordinators from starting jobs and keep starts paused through the update.
   If you cross the Linux cap lock migration, follow the
   [machine-wide cap drain](releases/v0.15.3.md#compatibility-and-limits) as well.
2. Let every old arm, hold and watch command finish before you proceed. Older arm commands lack the receipt lock.
   On Linux, older `flock` locks and SQLite locks can both be held, so a lock acquired by the updater cannot prove this drain.
3. Use `herdr-app ls` to find the unique space whose folder matches each root checkout. If the Home updater check
   below applies, make its first terminal read before listing jobs. On the same Herdr core, substitute each
   exact space ID for `<space>` in
   `hc ls --label fabraik.role=job --label fabraik.space=<space> --all --json`.
   Require a successful, complete listing for every space, with `hidden_finished` equal to zero. Count all live and
   retained jobs. Require zero jobs in every space unless the Home updater check below applies.
4. Verify that each repository's `ready.json` reservation and watcher record are absent on their original hosts.
   Check under the original operating-system account and merge-watch state directory. If the watch used
   `XDG_STATE_HOME`, use the same value. Keep the update paused if any space, job, command or record check fails
   or gives missing, ambiguous or incomplete evidence.

**Home updater check.** Use this table only when Herdr launched the job updating its own installed Home and
the named release replaces or removes the lane contract. Verify the updater afresh each time you do step 3.

- Take `N` from the assigned update card on the Home's board, independently of the terminal listing. Run
  `git worktree list --porcelain` from the Home root. Confirm that it registers the job's actual update target
  as the worktree on `refs/heads/job/N` for that card.
- From the updater's terminal on the same core, run `hc get "$HC_TERMINAL_ID" --json` immediately before and
  after the listings in step 3. Both reads must give the same positive `created_ms` so a replacement terminal
  at the same address cannot pass.
- Compare both reads with the sole Home row in `hc ls`. All three must show the exact `address` in
  `HC_TERMINAL_ID`, the same `parent`, `state` of `live` and the Home root checkout as the launch folder (`cwd`).
- In both `hc get` results, require `fabraik.role=job`, `fabraik.card=N` and both `herdr.space` and `fabraik.space`
  equal to the Home space ID. Reject any enrolled project binding, including a `fabraik.repository` label or
  `PRE_APPROVED_RUN_REPO` in the launch arguments (`argv`).

Exclude only the verified updater from the Home count. Never exclude a row from a project's listing.
Count other jobs across all spaces and all watchers and reservations across the original hosts. Each job
category and `1+` mean one or more. Proceed only for a verified updater with all three counts at zero.
Pause for every other outcome, including combinations of blockers.

| Updater | Other jobs | Watchers | Reservations | Decision |
| --- | --- | --- | --- | --- |
| verified | 0 | 0 | 0 | proceed |
| verified | Home live | 0 | 0 | pause |
| verified | Home retained | 0 | 0 | pause |
| verified | project live | 0 | 0 | pause |
| verified | project retained | 0 | 0 | pause |
| mismatch | 0 | 0 | 0 | pause |
| missing | 0 | 0 | 0 | pause |
| uncertain | 0 | 0 | 0 | pause |
| verified | 0 | 1+ | 0 | pause |
| verified | 0 | 0 | 1+ | pause |

If only a delivery receipt remains, run the updater from the destination distribution on the original delivery host.
Use the original operating-system account and merge-watch state directory. Use this step if earlier release notes
defer on a receipt alone.

The updater verifies its local readiness and watcher records are absent and checks the receipt against the exact
GitHub pull request and recorded head. If the pull request merged or closed and the updater proves its holder has
exited, it archives the receipt and prints its path before updating the files. An open pull request, live holder or
unverified state stops the update. Follow the printed reason. If application fails after archival, the archive path
and the update failure appear separately.

## Activate cleanup protection after an update

This section applies to a repository that runs Claude Code, after every update reaches its root checkout. A repository
that runs only Codex skips it, since cleanup's automatic approval comes only from Claude Code's trusted root hook.

Apply the reviewed update to the root, as [the bundled activation rule](../src/.agents/skills/shared-files/SKILL.md#guard-and-capability-activation) says.
Then complete [cleanup activation in closeout step 5](../src/.agents/skills/closeout/SKILL.md) before relying on cleanup
grants.

For rollback, keep the static cleanup allowance withdrawn and use ordinary reviewed cleanup until you observe a
corrected root installation and fresh activation. Preserve immutable release tags and the usual publication and update
approval gates.

## When a release needs a setting

A release can require explicit values for `runtimes`, `greptile` or `planApproval`.
`crossFamilyReview` is never a required setting, so an update never asks for it or writes it. Update prints the
decisions before the questions on every attempt.

At a terminal, enter values in JavaScript Object Notation (JSON). Give `runtimes` a nonempty array naming `claude`,
`codex` or both, and give the other keys `true` or `false`. Without a terminal, update names the missing questions
with the `--answers FILE` route. An update answers file is a JSON object containing only missing required keys, for
example:

```json title="JSON"
{ "greptile": true }
```

This is a settings-answer example, not a claim that a release requires that choice. The init answers file has a
separate schema under [the installation questions](INSTALL-INIT-REFERENCE.md#the-questions).

Answers are advisory: update prints the exact JSON members to add yourself and exits 1 with nothing written. If the
settings file is absent, it also names the required `"version": 1` and `"seats": {}` structure. Add the chosen members
to `.agents/factory-settings.json`, leave them **uncommitted**, and run the same update again.

Seat overrides and every other existing value must remain semantically unchanged. The one exception is a `runtimes`,
`greptile`, `herdr` or `docsSite` change made as
[Settings chosen at install](#settings-chosen-at-install) says.
Besides those, you may add only keys the next release requires and committed settings lack. A new settings file may
also add that required structure. After success, review and commit the settings and update together.

The retry verifies old files and omissions using committed settings. It then selects and renders the new files using
your working settings. This permits newly requested runtime or add-on files to appear or disappear without treating
the old install as edited.

If you committed these answers early, restore the committed settings and shared-file baseline for the installed
release. Then add the new answers uncommitted and retry. For conflicting staged settings, restore the index to committed
settings or stage the exact requested working contents. Rendering seat overrides is the remedy for seat drift; it
cannot create or remove runtime or add-on files.

## Add or remove `securityProfiles` in a Home

`securityProfiles` is an optional key of a Home's settings file, and no update requires it.
[Set it from a Home](INSTALL-SETTINGS-REFERENCE.md#set-it-from-a-home) says what it does. A release that does not know
the key refuses a settings file that holds it, which stops that copy's coordinator, hooks and reviews. So keep this
order:

1. Update the Home and every worker machine to a release that knows the key.
2. Finish or park every job pinned to an older workflow.
3. Only then add the key.

Before any rollback to an older release, remove the key first, with `securityProfiles=default` through
[`pull`](INSTALL-SETTINGS-REFERENCE.md#propose-a-change-with-pull), and deliver that change. An empty map already
stored still holds the key, and `pull securityProfiles=default` takes it as no change, so remove it from the file through
an ordinary reviewed Home pull request before the rollback.

## Results and recovery

| Update exit | Meaning and next action |
|---|---|
| 0 | Updated and verified. Review affected paths and the Git index, run check, then commit the update with your settings |
| 1 | Refused, with the target as it stood: nothing written, or every changed path put back, as `update: refused and the previous files were restored: <cause>; correct the cause and retry`. Follow the named cause and retry, including recording any newly required settings yourself |
| 2 | Usage or invalid/unreadable answers. Correct the arguments or supplied answers and retry; update writes nothing |
| 3 | Verified no-op at the requested release. Update changes nothing; take no action |
| 4 | Incomplete: activation left paths as they stand, or the update is complete with a problem. For `update: incomplete ("<cause>"); every other path was restored; left as they now stand: <list>. Review each, save any edits you want to keep, then retry.`, review each item, keep any edit made after the run began, restore a path only from a version you recognise, and retry. The activation folder `.fabraik-activation-<random>` stays at the target's root and holds the previous file of each item; delete it once each item is settled. For `update: installed and verified, but the folder <folder> with the remaining activation files could not be removed (<cause>); check its contents and delete it`, the update is in place; delete the folder |

Update prints its decisions, questions, results, refusals and answer errors on standard output; only a usage error goes
to standard error. After exit 0, deliver the committed update with push authorisation and the
evidence and review that
[Release update in an adopting repository](../src/.agents/skills/resume/references/release-update.md)
gives.
[Closeout](../src/.agents/skills/closeout/SKILL.md) follows the merge. Until that merge, the update exists only on the
job's branch.

A refusal for a missing baseline needs `--from`, as step 5 of [Run the update](#run-the-update) says. A fresh install
from a copy at a release tag holds that record already. An edited rendered seat produces a quoted native Git difference
between the expected old rendering and the observed bytes, and the update refuses before writes. Preserve any
intentional edit separately, then restore the trusted baseline before retrying. Update labels a truncated difference;
inspect the full local file before restoring it.

Update also refuses, with its next action, on any of these:

- an occupied new path
- a symlink or linked parent
- hidden index marks
- ignore rules
- changed shared modes
- corrupt metadata or settings
- an incompatible release

Update stages every planned file in a `.fabraik-activation-<random>` folder at the target's root. It checks them
before it changes any path. It then publishes each file by hard link over a backup of the file it replaces. The file
system must therefore support hard links, or update refuses before any live change.

Where any step of activation fails, or a SIGINT, SIGTERM or SIGHUP (SIGBREAK on Windows) arrives during activation,
update puts back what it changed and exits 1. A file, index row or setting changed after update wrote it is left as it stands. Update then exits 4 and names
that path. Staging works as [init's](INSTALL-INIT-REFERENCE.md#staged-activation) does. That page gives the limits. Do
not stage the paths an update writes with Git while it runs. Recover a run killed outright as
[After a killed run](INSTALL-WORKFLOW.md#after-a-killed-run) says. An interruption after activation, while update
reads the releases for [What you can adopt](#what-you-can-adopt), leaves the update applied: the manifest records the
new release, `check` confirms it, and the release notes list what each release offers.

- Update refuses a proposed write to a file with multiple hard links, so that its customer aliases keep their bytes.
  Replace the named path with an independent regular file before retrying.
- Update refuses invalid Unicode Transformation Format (UTF-8) encoding in the committed or working `AGENTS.md`, to
  preserve customer text. Save the whole manual as valid UTF-8 in both the committed baseline and working tree before
  retrying.

[Install evidence and limits](INSTALL-EVIDENCE.md#limits) says what the automated evidence for update and check
establishes.

## What you can adopt

After exit 0 to a different release, update prints what each release it crossed offers: the packs, optional settings
and standards rules it declares as adoptable in its notes, and the superseded policies, retired checks and improved
starter files it names there. An update in a Home prints the same lines once it has activated the release. It finds the
installed release and the new one in the canonical repository's release catalog, in publication order with prereleases
included, and loads and verifies each release published between them, up to ten. Each release prints under its own tag,
in that order:

| Line | Meaning |
|---|---|
| `adopt: <tag>: "<entry>"` | One entry, quoted |
| `adopt: <tag>: none` | The release offers nothing |
| `adopt: <tag>: none (release predates the list)` | The release's asset carries no list; read its notes |
| `adopt: unavailable ("<cause>"); read the notes of each release in between` | The range could not be proved: a move between repositories, a release missing from the catalog or different from the verified one, a new release published before the installed one, a failed read or load, or more than ten releases between them. The new release's own lines follow, and the update still succeeds |

A release's adoptable entries are in the `fabraikRelease` front matter at the top of its notes file in the repository at its tag, which the documentation site does not show; older releases list them under `You can adopt`.

The catalog supplies the range. A release the catalog leaves out is not listed, so read the notes of each release
between yours and the new one when the list looks short.

A refused update, a no-op and an update to the same release to change settings print no `adopt:` line. Quote the lines
in the update pull request body as
[Release update in an adopting repository](../src/.agents/skills/resume/references/release-update.md) says, even where the
job's installed copy of that reference does not yet say so.

The command files and applies nothing. In a repository that runs jobs, the session that delivers the update compares
each optional entry with what the repository holds and files a `Backlog` card for each one that applies, as [Reconcile
adoption notices](../src/.agents/skills/resume/references/release-update.md#reconcile-adoption-notices) says. It never
edits your documents for one. An update job run from a Home lists those entries in its pull request and files no card,
so open a session in the project to file or decline them. A Home that holds only a lock runs no jobs, so there the lines
are yours to read. A step a release requires is not an optional entry: it keeps the timing and approval this guide or
the release notes give it. To adopt an entry, pick its card. To decline it, say so, and the session records that on the
card and closes it. The card's job applies an entry through its existing route: a pack through [Add packs to an existing
install](INSTALL-SETUP.md#add-packs-to-an-existing-install), a setting through its activation route in [the settings
reference](INSTALL-SETTINGS-REFERENCE.md), and a change to your own documents, such as a standards rule, superseded
policy or starter file, through the [`fabraik-setup` skill](../src/.agents/skills/fabraik-setup/SKILL.md), asking it to
revise the confirmed text. A change that loosens a GitHub ruleset waits for your explicit sign-off.

## Settings chosen at install

You choose the runtimes, the Greptile add-on, the Herdr add-on and the docs site at install. You can change them later through an update to a release that supports the selection.

1. Commit the installed baseline, as for any update.
2. Change `runtimes`, `greptile`, `herdr` or `docsSite` in
   `.agents/factory-settings.json` and leave the change uncommitted.
3. Follow [Run the update](#run-the-update) with the tag. It verifies the installed files against your committed
   settings and the trusted installed release. It then writes the shared files the new value selects and removes those it leaves out. Each write
   or removal gets the same checks as any other: update refuses to remove a file that differs from the release.
4. Run `check`, then commit the settings and the update together.

Update refuses a change committed before its update, naming the shared file the committed settings disagree with.
Commit the previous value back, then make the change uncommitted and retry. A change with no update fails `check` as
drift. Check names each shared file the new value selects that is missing, and each it leaves out that the repository
still holds.

An update applies no other settings change. Make a seat override's or another value's change in its own commit first,
rendering seat overrides with `node scripts/factory-sync.mjs --render`. Before turning a runtime off, remove its seat
overrides that way. Where the new `runtimes` value names one runtime, also remove `crossFamilyReview`.

Beyond shared files, update applies [the bounded Codex configuration merge](INSTALL-INIT-REFERENCE.md#codex-compaction-configuration),
the exact stock guide-row retirement described in [Change the workflow guide selection](#change-the-workflow-guide-selection)
and writing an absent lane policy.
Other project-file changes and GitHub settings follow by hand:

- **A runtime.** Add or remove its hook folder, `.claude/hooks` or `.codex/hooks`, in the `lint` script of
  `package.json`. Run the update from a runtime the repository already runs. Before using a runtime the update turns
  on, follow [the bundled activation rule](../src/.agents/skills/shared-files/SKILL.md#guard-and-capability-activation) and
  [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md). Turning one off removes its hooks and permission
  settings, so stop using it in the repository.
- **The Greptile add-on turned on.** Connect the repository in Greptile's own dashboard first, as at install.
- **The Greptile add-on turned off.** Disconnect the repository in Greptile's own dashboard before you merge the
  update. The update removes the reviewer's configuration that keeps Greptile to the reviews a session requests.
  Greptile then reviews every pull request of a repository still connected.
- **The Herdr add-on turned on.** Do [Herdr machines and the queue panel](#herdr-machines-and-the-queue-panel) first, then
  follow the `herdr-setup` skill once on each machine that works on the repository. Its
  step 4 runs `fabraik.mjs herdr-setup --target "{{ROOT_CHECKOUT}}"`, where `{{ROOT_CHECKOUT}}` is the path of the
  repository's root checkout. That command adds the repository to the machine's [queue panel](INSTALL-QUEUE-PANEL.md),
  refreshes a panel on an older release and opens the project's coordinator. The `herdr-check` command reports whether each step is done. An agent may run both.
- **The Herdr add-on turned off.** The update removes the `herdr-setup` skill and the repository's queue reader. The
  queue panel on each machine then lists the repository as having no queue reader. To stop listing it, rerun
  [the `herdr` command](INSTALL-QUEUE-PANEL.md) on each machine with the tag the machine's record holds. Name every
  other repository the panel lists. Where the repository is the only one, remove the panel. On a machine where the Queue
  companion was set up, first follow "Remove the companion" in
  [its guide](../src/.agents/skills/herdr-setup/references/companion.md), which needs the panel's folder. Then run
  `herdr-app do layout.switch --name main` and delete `{{HERDR_HOME}}/mods/fabraik-queue/`,
  `{{HERDR_HOME}}/mods/fabraik-tabs/`, `{{HERDR_HOME}}/mods/fabraik-spaces/`, `{{HERDR_HOME}}/mods/fabraik-agents/`,
  `{{HERDR_HOME}}/layouts/fabraik.json` and `{{HERDR_HOME}}/fabraik-queue/`. Replace `{{HERDR_HOME}}` with the
  machine's Herdr home. Switching to the stock layout restores Herdr's standard tab bar, Agents list and spaces list.
  The Herdr core service unit that the `herdr-setup` skill saved stays its owner's to keep or remove. A
  Herdr core already running keeps running, past logout too, until you stop it. The unit stays enabled until you
  disable it.

### Retire the documentation sweep

This release removes the documentation sweep and its day-after triage. A settings file that still holds
`docSweep`, true or false, passes the update and `fabraik check`, which ignore it; keep it until the update has
merged, then delete it in a commit of its own if you like. The update removes the six `sweep-scope` files and adds
`docs/DOCUMENTATION-STANDARD.md` where the sweep was off. Before the update, delete the sweep and triage routines,
let any running one finish, and merge or close every open pull request from a `docs-sweep/` or `docs-triage/`
branch. Then, where a ruleset requires `sweep-scope`, remove that entry and only it, with the owner's sign-off, as
[Remove the sweep-scope requirement](#remove-the-sweep-scope-requirement) says, before the update's pull request
merges or enters a merge queue. In the update's pull request, where docs/DOC-SWEEP.md or docs/SWEEP-TRIAGE.md is
present, save any text you want to keep elsewhere, then delete them, their rows in `docs/README.md` and their names in
the `security review` row of your `AGENTS.md`, and remove every other reference to them or to the removed files;
`npm run lint:docs` names any left. Complete or delete any of docs/ARCHITECTURE.md, docs/TOURS.md and
docs/DIAGRAMS.md that still holds its starter marker, since `fabraik check` now reports one wherever it exists.
For a page you delete, also delete its row in `docs/README.md` and every other link to it; `npm run lint:docs` names any left.
Record the documentation routines row of `.agents/REPOSITORY.md` with only the routines still scheduled. On each
machine whose Herdr queue panel reads the repository, install the panel from this release before the update, as
[Install the queue panel](INSTALL-QUEUE-PANEL.md) says; an older panel refuses the updated repository's settings. After
the update's merge, follow [Herdr machines and the queue panel](#herdr-machines-and-the-queue-panel).

#### Remove the sweep-scope requirement

Removing a required check loosens a ruleset, so it waits for the owner's explicit sign-off. The entry to remove is
`{ "context": "sweep-scope", "integration_id": 15368 }` in the required checks of `main: required checks`.

1. Read that ruleset with `gh api "repos/{owner}/{repo}/rulesets/{{RULESET_ID}}"`, `{{RULESET_ID}}` being its `id` from
   `gh api "repos/{owner}/{repo}/rulesets"`, and keep what it prints.
2. Send back its name, target, enforcement, conditions, bypass list and rules exactly as that read shows them, with
   only the `sweep-scope` entry removed, through
   `gh api --method PUT "repos/{owner}/{repo}/rulesets/{{RULESET_ID}}" --input -`: a field left out of what you send
   may be lost.
3. Read the ruleset again; its name, target, enforcement, conditions, bypass list and rules must match the earlier
   read except for that entry. Then read `main: no force-push or deletion` the same way and confirm it is unchanged.

### Change the workflow guide selection

Current releases leave the workflow guides and Fabraik reference pages on Fabraik’s own site, and the settings check refuses `workflowGuides`. Where the committed settings hold it, remove it from the working copy and run the update. The update reads the committed value only to verify the release it replaces. It removes the verified old copies of the guides and lands the key’s removal with the update. It refuses a release whose manifest lists a retired guide before writing anything.

Before an update that retires the guides, save any shared-file edits outside the managed paths. Restore the verified
installed release’s bytes and modes in both the commit and working tree. Retarget customer links to a
retained document, including any guide link in the `security review` row of `AGENTS.md`, and commit that repair.
Other customer Markdown must also pass strict link validation. The site profile is preserved; missing retired
navigation targets are omitted, and customer-authored pages at those addresses can still render.

The updater may remove one exact stock guide row from `docs/README.md` when the previous verified manifest lists the
guide and the destination retires it. It checks committed, staged and working views before writing. If the row was
edited, duplicated or cannot be safely identified, it stops before writes. Save and remove the edited row, or change
both its displayed guide filename and link destination to a retained product document. Commit the repair and retry. If
the row is absent from all three views, no index write is needed. Run the update with editing paused. The row is
removed with the rest of the update or put back with it. A later change to `docs/README.md` is left as it stands and
named under exit 4. Review the affected paths and Git index after the update and run `check`.

## Eject to zero-copy

Eject removes the Fabraik stock files from an installed repository, so the repository runs on a Home's workflow and
carries no Fabraik file. It removes only files it proves equal to the installed release, commits the removal and
changes nothing else.

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" eject [--dry-run] [--target "{{TARGET}}"] [--from "{{BASELINE_TAG}}"]
```

`{{BASELINE_TAG}}` names the installed release, which only a repository without a release record needs, as
[Run the update](#run-the-update) says for an update.

Run the dry run first. It runs in any checkout, prints one verdict line per path, the cause of each refusal and a
summary, lists every path eject would remove, and changes nothing. It also reports whether the real run could start in
that checkout, so it shows a missing worktree or branch before you make one.

| Verdict | Meaning |
|---|---|
| `remove` | A stock file whose bytes in `HEAD`, the index and on disk equal the release, with the release's Git mode |
| `remove record` | `.agents/factory-manifest.json`, which must be a regular file equal in all three views and match the release |
| `keep manual` | `AGENTS.md`, which eject never edits whole; the dry run says whether its shared region is present, absent or unavailable, the last when `AGENTS.md` is not a regular file or its markers are not exactly one start then one end |
| `keep customer-owned` | A file the install writes for you, and the settings file |
| `keep custom` | Another file under a folder that holds a stock file |
| `left out` | A stock path your settings leave out, which must be absent everywhere |
| `refuse modified` | A stock file that differs from the release in any view |
| `refuse ambiguous` | A stock file that is missing, untracked, not a regular file, a case-folded twin of another path, a path whose other-case spelling is also tracked, or behind a link, or a left-out path that exists |

Eject refuses, with exit 1 and nothing changed, on any `refuse` verdict, on a record or seat defaults that differ from
the release, on a record or settings file that is malformed (the message names the file and never quotes its contents), on a modified tracked file outside the stock set, on a Git operation in progress, on a skip-worktree or
assume-unchanged mark, on a Home and on the canonical repository. Stock files you edited are never overwritten or
removed: restore them to the release or move your change to a file of your own, commit, and run the dry run again.

### Run it

Apply runs only where all of these hold, and the dry run says which one fails:

- The checkout is a linked worktree made for the eject (`git worktree add`), never the main checkout.
- The branch is neither `main` nor the default branch. When the default branch is unknown, the dry run says so; run
  `git remote set-head origin --auto` and retry.
- `HEAD` is on a local branch (`refs/heads/`), not detached, and the repository holds no replacement ref
  (`refs/replace/`); eject refuses both.
- Nothing else writes to the worktree while eject runs. Eject checks the files, the index, `HEAD` and the branch again
  just before it removes anything and refuses if one moved, but a write between that check and its commit is not
  protected.

Eject then removes the files with `git rm`, commits that removal on the branch with the message `Eject Fabraik stock
files of <tag>` and prints the commit. It runs none of the hooks or file monitors the checkout configures, and it
leaves Git configuration alone: a `core.hooksPath` that points at a removed folder stays set, and the dry run prints
it.

Eject does not edit `AGENTS.md`. Remove its shared section, the settings file and any retained link to a removed file
as a reviewed edit in the eject pull request.

| Eject exit | Meaning and next action |
|---|---|
| 0 | The dry run found no refusal, even where apply could not run in that checkout, or the eject committed the removal |
| 1 | Refused with nothing changed. Follow the printed cause and retry |
| 2 | Usage error, such as `--answers`, which eject does not take, or an invalid `--from` tag. Correct the arguments |
| 4 | The release, Git or a temporary folder is unavailable, with nothing changed; or eject stopped after `git rm` |

The stop after `git rm` prints `eject stopped after git rm: <Git's error>`, names the branch and the commit it still
holds, and means eject removed files but could not commit them, and changed nothing further. The branch did not move,
and every removed file is still in the commit eject started from. A removed file left on disk after `git rm` also
stops it here. Eject did not touch untracked or ignored files. The removed files are still in `<start>`, the commit eject started from; recover any you need from that commit by hand, then run eject again. Never discard the worktree, which can hold files Git does not track.

### Roll back

To undo a committed eject, run `git revert --no-edit <commit>` with the commit eject printed. It restores the tracked
bytes and Git modes (644 or 755), but not local permission bits such as 0600. To roll back a whole migration, follow [Migrate an installed repository to zero-copy](INSTALL-WORKFLOW.md#migrate-an-installed-repository-to-zero-copy).

## Next steps

- [Check an install](INSTALL-CHECK.md) shows whether the update left the install healthy.
- [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) defines the releases and payload an update accepts.
- [Settings file reference](INSTALL-SETTINGS-REFERENCE.md) lists every settings key with its default and what it does.
