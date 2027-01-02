---
name: shared-files
description: "The reference for how shared workflow files are kept, recorded and overridden: fingerprints, canonical recording, seat overrides, the runtimes, the external review add-on, the Herdr add-on a repository's settings choose, the settings file's other keys, and what a repository needs before it runs the workflow."
---

# shared-files

This skill owns what is shared, where it is authored and how it reaches another repository, under
[Shared workflow adoption](#shared-workflow-adoption); how shared files are fingerprinted, pinned and kept; and what a
repository needs before it runs the workflow.

**How shared files are kept.** The manifest's `canonical` repository authors and tracks each shared file under `src/`,
with its fingerprint in the same commit, and every install and release reads it there. Its root keeps an installed copy
of only the ten files its own `.agents/REPOSITORY.md` points to, and a test in its suite refuses any other. The contract
test runs there in a complete installed layout composed from `src/` and requires every manifest entry in it, whatever
the settings file leaves out. [Canonical recording](#canonical-recording) below owns how that fingerprint is recorded.
Each adopter holds a copy pinned at the named release it installed or last updated to, and a release update records that
release in the adopter's manifest. A shared file edited without its manifest hash following fails the contract test.
Shared files are real files, never symlinks, since a symlink reaches a Windows checkout as plain text: a skill lives in
`.agents/skills/` and is copied whole to `.claude/skills/`, and each hook directory carries its own `.gitattributes` so
hooks keep LF endings wherever line endings are converted; the contract test fails on a symlink, a copy that differs
from its source, or a missing rule. A git hook's run permission is its committed file mode. For upstream pins and
licences, see [Vendored skills and libraries](#vendored-skills-and-libraries).

## Vendored skills and libraries

Some skills come whole from other repositories. Each upstream repository has its own folder under `.agents/upstream/`, a
verbatim copy kept with its licence. The canonical repository keeps that folder under `src/` and copies each such skill
whole from it to the skill's source there, never to an installed path. So you invoke a vendored skill by the same name,
and reach it by the same path, as a first-party one. Fifteen skills come from upstream this way.

| Upstream repository | Commit | What it supplies | Kept in |
|---|---|---|---|
| mattpocock/skills | 24fe0ef7737efae15c87225755e9f6f5965e4888 | Thirteen skills | `.agents/upstream/mattpocock-skills/` |
| anthropics/claude-plugins-official | 44490cccaf6d9f82fdeec9416fbf7c9bd72575dc | `frontend-design`, from its `plugins/frontend-design/skills/frontend-design/` folder | `.agents/upstream/anthropics-claude-plugins-official/` |
| anthropics/knowledge-work-plugins | 2d6f7e22dd25593f0f748010430ef86f19659735 | `accessibility-review`, from its `design/skills/accessibility-review/` folder, with the licence from that repository's root `LICENSE` | `.agents/upstream/anthropics-knowledge-work-plugins/` |
| squirrelchat/smol-toml, version 1.9.1 from its npm package | None: taken from the package | The TOML parser's CommonJS build, `dist/index.cjs`, with its BSD-3-Clause `LICENSE`. The closeout cleanup helper loads it to read Codex's settings | `.agents/upstream/squirrelchat-smol-toml/` |

Nobody edits a vendored copy. An upgrade replaces the upstream folder and each source copied from it whole, all under
`src/`.

`create-verification-skill` is not vendored: it is first-party text adapted from pstack at the commit its credit line names, and it keeps that upstream's MIT licence in its own `LICENSE`.

The accessibility skill links to a `CONNECTORS.md` two folders up from itself. Upstream keeps that file at
`design/CONNECTORS.md`, to explain the plugin's placeholders for connected tools. It is an optional reference the
workflow does not carry, so the link resolves to nothing by intent. From each of the skill's three copies it would
point outside the vendored folder, at a different place each time. The accessibility audit follows no connector note.

## Shared workflow adoption

The files `.agents/factory-manifest.json` lists are shared workflow bytes, and `AGENTS.md` shares only the text between
its `factory-shared` markers. Each shared file is authored only in the manifest's `canonical` repository, under
`src/`, and reaches any other repository only through the manifest. A workflow install writes a shared file only
where none is and leaves an identical one as it is. A workflow update uses a named release of the canonical
repository and its verified manifest. The standalone docs command extracts only its listed builder files from the
same verified release into a versioned folder.
An adopter's copy of a shared file differs from the canonical bytes only in the value of a seat's model, effort or
turn-limit line that the adopter's own committed seat settings file names. An adopter carries no file
of a runtime its settings file does not name, of the external review add-on unless that file turns it on, of the Herdr
add-on unless that file turns it on.
A file at any such path is refused like a changed byte. A shared change reaches adopters when the owner publishes a
release and each adopter applies it on an update card; an urgent fix is authored in the canonical repository, released,
and applied on the owner's decision.

## Canonical recording

Where the canonical repository's local profile, `.agents/REPOSITORY.md`, names an automatic recording gate, stage the
authored sources and only the retained root copies that profile says to stage with them. One source serves both
installed skill paths. The coordinating session then commits the green slice before fingerprint-dependent convergence
checks. The gate reads the active commit index, requires the source of every manifest entry there, refuses a retained
root copy that differs from its source in bytes or mode, comparing only the shared region for a region entry, and
records the sources' fingerprints in the manifest in that same index and in the working tree. It stages only the
manifest; staging the sources and any retained root copy remains the session's work. An unchanged manifest is left byte
for byte as it is. This gate is a canonical-local seam, not a shared file supplied to adopters; another canonical
repository follows its own local profile.

Ordinary commits, `git commit -a`, path-only commits and a caller-selected `GIT_INDEX_FILE` use the index Git will
commit. An alternate index leaves the other index untouched. After a path-only or caller-selected-index commit,
inspect the retained manifest staging in the normal index before continuing: Git may retain different manifest
staging there. A later normal commit revalidates and recomputes its own fingerprints.

A refusal names its cause. Repair a retained root copy that differs from its source, a missing source or membership,
hidden index flags or existing integrity failures before retrying; preserve unstaged manifest edits and stage or restore
that manifest deliberately. The destination must be a single-link regular manifest under unlinked directories. A write
failure reports which effects completed, so inspect the active index and working manifest and preserve user edits before
staging or restoring and retrying; a refusal after a write is not a rollback promise.

After history replay (rebase or cherry-pick) or resolving a manifest conflict, verify the intended source bytes and
modes, any retained root copy and fingerprint integrity; if recording did not run and fingerprints are stale, use the
explicit recovery below and stage the resulting manifest with the sources and any retained root copy before continuing
or committing. A replay that already committed a stale fingerprint is done again from the commit before it, recording
the fingerprint while the source change is staged; [the pull request
route](../resume/references/deliver.md#the-pull-request-route) gives the steps for a rebase.

In the canonical repository, the recording command its Conventions table's `generated artifacts` row names remains
explicit canonical recovery after the cause has been diagnosed and repaired, and the recording route for a canonical
repository whose local profile supplies no automatic gate. Verify the intended source bytes and modes and any retained
root copy first, then stage the resulting manifest with them. Its canonical-origin check remains in force. In an
adopter, restore local shared drift and apply the release that carries the change with a release update; use `--render`
for named seat settings as below. Neither route blesses a local shared edit by refreshing canonical fingerprints.

## Repository settings and requirements

**How a repository overrides a seat.** Each seat file's setting lines, as the canonical repository ships them, are
the defaults: a model, an effort and a turn limit in a Claude seat file, and a model and an effort in a Codex seat
file, which carries no turn limit. An adopter that wants another value names the seat and the value in its seat
settings file, a committed file of its own that the manifest never lists and no tool writes but the settings save below; the head of
`scripts/lib/seat-settings.mjs` gives its path, its schema and what it refuses. `node scripts/factory-sync.mjs --render`
applies the file to the seat files and records each replaced default in the manifest, and every release update applies
it again to the release's bytes, so a setting the adopter does not name follows the canonical's next retune and a named
one stays.
The settings file, the seat files and the manifest are committed together; the contract test refuses a seat that
differs from the shared file anywhere but in a named value. An override changes a value the seat already carries. It
may raise or lower any seat's effort, put any model the agent check knows on any seat, the costliest included, or
lower a turn limit: the model limits `AGENTS.md` gives under "Runtime notes" are defaults the settings file overrides.
It may never raise the turn limit of the `oracle` seat above 90 or of the `security-reviewer` seat above 150, or leave a seat's model to the
session with `inherit`; a release update and `--render` refuse such a settings file before they write anything. Both
judge only the values the settings file names: a release update judges them with the validator of the Fabraik
distribution that invokes it, and `--render` with the copy of the workflow the repository has installed, so a value only
a newer copy admits can be named after the release update that installs it. Where a skill, a guide page or a seat's own
description names a seat's model or effort, it names the canonical default.

**Model defaults.** The model limits `AGENTS.md` gives under "Runtime notes" are cost defaults, and the owner's choice
of model wins over them: an owner instruction naming a model for a session, a job, a seat or a question, or an entry in
the seat settings file, is followed as given. Without one, no session or seat reaches a costliest model on its own
initiative, and a session never overrides a seat's configured model or effort. An owner instruction naming another
model for a seat replaces the configured model wherever a skill says to dispatch or verify that seat as configured; its
effort stays as configured. When the owner asks for a named seat's or model's opinion, the session obtains it: it
dispatches that seat, or for a named model the read-only seat that best fits the question at that model, with the
question and the statement that the owner asked for it, and a seat answers such a question whatever its usual trigger.
The handoff check admits a builder only with a working directory, a real focused verification command and a construction
mode, so the session puts a builder's question on its handoff form, as its Claim, with no file to edit and a
verification command that changes nothing. The architect takes it as its Decision. Each seat's charter says how it
answers.

**How a repository names its runtimes.** The same settings file may carry `runtimes`, a list naming `claude`, `codex` or
both; without it the repository runs both. Everything shared under `.claude/`, and `CLAUDE.md`, belongs to Claude Code;
everything under `.codex/` to Codex; `scripts/lib/runtimes.mjs` names the few scripts tied to each; every other shared
file belongs to every install. An install and a release update write only the named runtimes' files and keep every entry
in the manifest. The contract test requires each path of a runtime the file leaves out to hold nothing and refuses
anything found there, and the agent check reads only the named runtimes' seats, comparing the first-party charter bodies
only where both run, with backticked `/name` versus `$name` skill invocations the only allowed body differences and
runtime metadata validated separately. The commit guard reads staged installed seats and their matching staged validator
using staged runtime settings; canonical `src/` seat checks use the matching staged source validator and always require
both runtimes. Repair a charter mismatch by editing both canonical source charters and staging them together; a consumer
receives that repair through a release update. The runtimes are chosen at install and changed later by a release update,
to the installed release or a newer one, run with the changed value left uncommitted: it writes the files of a runtime
the value adds and removes those of one it drops, under the same proof as any other write or removal.

**How a repository turns the external review add-on on or off.** The same settings file may carry `greptile`, `true` or
`false`; without it, as with `false`, the add-on is off. The add-on is an outside review of a `sign-off` tier change,
which the `resume` skill requests under "6. Verify and review". Its own files are the `greptile` skill, that skill's
`.claude/skills/` copy and the reviewer's configuration; `scripts/lib/runtimes.mjs` names their paths. An install and
a release update write them only where the add-on is on and keep every entry in the manifest, and the contract test
requires each of their paths to hold nothing where it is off and refuses anything found there; a consumer that turns
the add-on on is held to every one of its files. The add-on is chosen at
install, after the owner connects the repository to the review service in that service's own dashboard, which no
install does; it is changed later the same way as the runtimes: the update writes or removes the add-on's files to match, and the
owner connects or disconnects the repository in the service's dashboard, which no update does.

**How the owner records the external review as unavailable.** The same file may carry `externalReviewUnavailable`, `true` or a re-check date written `YYYY-MM-DD`; the `greptile` skill owns what jobs do with it, under "Read the allowance". Set it only once the installed release knows the key: a job pinned to an older copy stops at publication, as [deliver](../resume/references/deliver.md#delivery) says. The owner sets it with `File and start a card that sets externalReviewUnavailable to true on main, and deliver it`, a date written `YYYY-MM-DD` in place of `true`, and clears it with `File and start a card that removes externalReviewUnavailable from main, and deliver it`. The session that receives either message files a card quoting it, whose outcome and only acceptance criterion is that one-key change. That message is the owner's naming of the card under owner gate one and the push authorisation of owner gate two. The session builds the change as a commit of its own in that card's job, presents the plan where plan approval is on, and delivers it through a pull request, since the settings save refuses a key with no tier.

A job that changes the setting is delivered under the value the fetched `main` held. A job that turns the add-on off
therefore still owes the external review where its tier is `sign-off`, though its own change has removed the add-on's
files from its worktree: it reads the add-on's skill from the fetched `main` with
`git show origin/main:.agents/skills/<name>/SKILL.md`, `<name>` being that skill's name, `greptile`, and follows what
that prints wherever the `resume` skill's "8. Deliver" says to read the skill. A read that fails is told to the owner
with the draft kept open; it is never `UNAVAILABLE`.

**How a repository turns the Herdr add-on on or off.** The same settings file may carry `herdr`, `true` or `false`;
without it, as with `false`, the add-on is off. The add-on runs the repository's work in Herdr, a terminal app. Its own
files are the `herdr-setup` skill, that skill's `.claude/skills/` copy, the queue panel, the queue reader with its library
and tests, the coordinator with its cap and process library and tests, and the weekly local retro with its library
and tests. `scripts/lib/runtimes.mjs` names their paths. An install and a release update write them only where the add-on
is on and keep every entry in the manifest, and
the contract test requires each of their paths to hold nothing where it is off and refuses anything found there; a
consumer that turns the add-on on is held to every one of its files. The add-on is chosen at install, by the `herdr`
answer of `fabraik init`, off unless answered `true`; it is changed later the same way as the runtimes: the update
writes or removes the add-on's files to match, removing a file only where it still matches the trusted release and
refusing an edited one. The steps each machine follows once to run the repository's work in Herdr are the `herdr-setup`
skill's, which no install or update runs, so adopting any release in a repository with the add-on on is complete only
after each Herdr machine brings its root checkout's `main`, and an enrolled project's Home's, up to the same merged release, reruns `herdr-setup` at the root checkout (an enrolled project's Home) and `herdr-check` at the repository's own root checkout exits 0;
a machine's unit and queue panel stay its owner's when the add-on is turned
off, and the `herdr-setup` skill says how a machine stops listing the repository or removes the panel.

**How a repository using GitHub's merge queue lets Herdr jobs skip the delivery lane.** The same settings file may
carry `deliveryLane`, `true` or `false`. Without it, as with `true`, coordinated Herdr jobs deliver one at a time
through the local delivery reservation, and a job holds where GitHub's merge queue is active on `main`. With
`false`, a job whose `--delivery-route` verdict is `queue` enqueues without the reservation, as
[Choose the delivery route](../resume/references/herdr-job.md#choose-the-delivery-route) says; where GitHub shows
no merge queue rule it keeps the reservation. Set it only once the installed release knows the key, since older
code refuses a settings key it does not know. A repository whose coordinated jobs already deliver through a
working native queue adds the key in the same reviewed update pull request, after applying the new files in that
worktree; otherwise its jobs hold once the update merges.

**Workflow guides.** The explanation guides and reference pages belong to Fabraik’s site, while its documentation
tooling can be installed in a repository. `workflowGuides` is retired: the settings check refuses it and says to remove it. A release update reads a committed value only to verify the release it replaces, refuses a release that lists a retired guide, and removes verified old copies. Before an update removes them, retarget any customer link to a guide, as the destination distribution’s update guide says.

**How a repository turns the docs site on.** The same settings file may carry `docsSite`, `off`, `local` or
`online`; without it, as with `off`, the docs site is off, and the settings check refuses any other value. The docs
site renders the repository's own documents as one website. `local` installs the `docs-site/` folder: the site's
build, its page, link and search checks, and one command, `npm --prefix docs-site run docs:open`, which installs the
site's locked packages, builds the site inside that folder and opens it on the owner's machine. It needs no account,
credential, sign-in or publishing workflow, reads no published release, and says so on every page, linking no hosted
site. `online` installs the same and the build workflow `docs-site-build.yml` under the repository's workflows, which
runs only on a push to `main`, builds with no secret and keeps the finished site as a build output; where it is
published is the repository's own choice. `off` installs none of them.
`scripts/lib/runtimes.mjs` names their paths. An install and a release update write them only where the setting asks
for them and keep every entry in the manifest, and the contract test requires each of their paths to hold nothing
where the setting leaves it out and refuses anything found there. The setting is chosen at install, by the
`docsSite` answer of `fabraik init`, off unless answered, and changed later the same way as the runtimes: the update
writes or removes the files to match, removing a file only where it still matches the trusted release and refusing
an edited one. Before turning it `online`, read [the docs site reference](references/docs-site.md).

**How Herdr selects a coordinator runtime.** Set `coordinator.runtime` to `claude`, `codex` or `antigravity` in the
project's settings on `main`. Install and update validate this setting. If omitted, it defaults to `claude` even on a
Codex-only install. The opener refuses a runtime absent from the installed list; Antigravity opens only where the setting is saved. A Codex-only project can set
`codex` as the default or choose it for one open. The one-off choice leaves the saved setting intact. The
[Herdr coordinator reference](../resume/references/herdr-lead.md#coordinator) gives the launch commands and controls.

**How a repository sets the runtime of fresh jobs.** The same settings file may carry `defaultJobRuntime`, `claude` or
`codex`; install, update and save refuse an unknown or uninstalled value. Without it a fresh job follows its
coordinator. [Start](../resume/references/herdr-lead.md#coordinator) gives the precedence. A Home's setting covers the
projects it runs. It is Tier 2 in both directions; save it alone, with
`node scripts/settings.mjs main defaultJobRuntime=codex` or in the Queue panel; the
[save keeps automatic reconciliation armed](../resume/references/coordinator-runtime.md#default-job-runtime). To remove
a runtime the key names, clear the key first. Set it only once the installed release knows the key and jobs pinned to an
older one have finished, since older code refuses a settings key it does not know.

**What else the settings file may hold.** A consumer's settings file may hold `planApproval`, `true` or `false`,
which the settings check then admits: no script acts on the value, so it changes no byte an update writes, no seat
and no runtime a repository runs. It may not hold `productManager`: the product manager run is retired, and the settings check refuses the key by name and says to remove it. It may hold `waitForOwner`,
`when-needed`, `on-screen` or `always`, without changing update bytes, seats or runtimes; the launcher and the `--waits`
judgement read it on fetched `main`, as
[resume](../resume/references/merge-on-evidence.md) says. A consumer's settings file may hold `"crossFamilyReview": true` where both runtimes run, which the settings check then admits, any
other value and a file naming one runtime still refused: no update, check or hook acts on the value, so it changes no
byte an update writes, no seat and no runtime; `fabraik init` writes it only on a yes to its cross-family disclosure,
and a session reads it on `main` as the owner's standing authorization for the reviews the tiers call cross-family. It is the only setting that authorizes them; **Cross-family authorization** in [the review reference](../resume/references/review-and-push.md#6-verify-and-review) says what a job does without it. It may also hold `claudeReviewFallback`, `{ "runtime": "antigravity", "model": <ID> }` with an Antigravity Claude ID the settings check lists, read on fetched `main` only: no update byte, seat or runtime changes. It may hold `autoReviewFallback`, `true` or `false`, read on this repository's fetched `main` only, and never by a Home job, as [the stand-in reference](../resume/references/owner-approved-fallback.md) says: it changes no byte an update writes, no seat and no runtime, and is set only once the installed release knows the key. It may hold `jobHistory`, `true` or `false`, which the settings check admits: it turns on content-free per-job history records kept outside the checkout, and changes no byte an update writes, no seat and no runtime.

**How a repository chooses its security profile.** The `security-reviewer` charter reads `securityProfile` at the
reviewed project's original base commit. An absent file or key means `"customer-product"`, with full multi-tenant
review. For a single-owner tool, even one published as open source, `"personal-tool"` trusts the owner's devices
and keeps credential custody and the project's stated threat boundaries. Both profiles keep the same review
triggers, test-driven development, red and green receipts, discrimination proofs and executed mutations.

Install a release that supports the key in the project and any Home running the command before opting in with
`node scripts/settings.mjs pull securityProfile=personal-tool`. A change in either direction, including removing
`"personal-tool"` to restore the default, opens a draft requiring the owner's approval of the exact head and base
policy. The proposed value never governs its own review.

A Home with the installed workflow can set it for an enrolled project with `securityProfiles` in the Home's own
settings, which governs only where that project has no settings file at its base.
`<distribution>/docs/INSTALL-SETTINGS-REFERENCE.md#set-it-from-a-home` in the Fabraik distribution owns the key, and
[Job under a home](../resume/references/home-job.md) owns the dispatch step.

**How a Tier 2 settings change reaches `main`.** `node scripts/settings.mjs main <changes>`, for example
`node scripts/settings.mjs main waitForOwner=always`, saves one batch of Tier 2 settings changes to `main` as one commit
with no pull request, and reports `Saved to main` only once `main` holds that commit. A change is `<key>=<value>` or
`seat.<runtime>.<seat>.<setting>=<value>`, and `default` removes the key. The save refuses a batch holding a change above
Tier 2 and names the route that change needs, and it refuses `externalReviewUnavailable`, `version`, `deliveryLane`,
`coordinator`, `jobHistory`, `securityProfile` and `securityProfiles`, which have no tier. A change to `.agents/factory-settings.json` takes
the pull request route whatever the gate's exit, and a job never delivers it directly. Only the save takes it to `main`, run by the
owner, or by an agent after the owner's yes to that exact batch, given through the runtime's prompt or, where the agent
cannot show one, in chat; a yes to one batch never covers another. Claude Code asks before a save through its permission
list; Codex asks through `.codex/rules/settings.rules`, which only a repository that runs Codex receives; the
Antigravity guard answers a save with `force_ask`, which asks and never approves.

A repository takes the save only once the push gate on its `main` admits it. A stock gate admits it once the repository
copies the release's updated stock gate helper in its own reviewed change, and a custom gate once the repository adds
the case in its own reviewed change. A repository whose `main` has no push gate has no settings route: the save
refuses and names the pull request route, and a follow-up card covers those repositories.

**What a repository needs.** The supported profiles are Claude Code alone, Codex alone, or both, with or without
`crossFamilyReview`. It needs a private repository whose default branch is `main`, a workflow that reports the `test` check,
the two branch rulesets [Branch rulesets](#branch-rulesets) gives, the board,
dependencies installed at the repository root for the hooks, and each runtime having trusted the repository's
hooks, since a hook file a runtime has not trusted does not run. For a first install without a lockfile,
run `npm install` and commit that lockfile; use `npm ci` with an existing lockfile. The pre-push hook refuses a missing
installed ESLint before lint and names both recovery paths. A repository that runs one runtime removes its own files of the other runtime and leaves the
other runtime's hook folder out of the `lint` script in its `package.json`; no release update carries those
project-owned changes. The shared `docLintVerdict` in `scripts/lib/doc-lint-verdict.mjs`, delivered with the shared
files, accepts a path reference, link or `CLAUDE.md` citation for whose target `needNotResolveCause` in
`scripts/lib/runtimes.mjs` gives a cause, and reads `CLAUDE.md` only where `leftOutCause` there gives none for it.
Older project-owned `scripts/doc-lint.mjs` commands that
compose the scans themselves must observe those same runtime rules; calling the shared verdict avoids
reimplementing them. Its `scripts/lib/doc-lint.test.mjs` command fixture must copy all modules the command imports,
including `scripts/lib/runtimes.mjs` and, when the command calls the shared verdict, `scripts/lib/doc-lint-verdict.mjs`.
The shared documents still name both runtimes, and the shared tests use the verdict's resolution rules.

## Branch rulesets

`main` carries two active branch rulesets, each targeting `refs/heads/main`. They are two because a bypass list covers a
whole ruleset: the administrator role may bypass the required checks, which the direct documentation route depends on,
and nobody may force-push to or delete `main`. [Administrator bypass](#administrator-bypass) says who may hold that
role. Run each command from a checkout of the repository, signed in to `gh` as one of its administrators; `gh` fills in
`{owner}` and `{repo}` from its default repository, which in a fork may be the parent, so first run
`gh repo set-default OWNER/REPO`, naming this repository's owner and name. Each runs as shown in a POSIX shell or in
PowerShell.

`main: required checks` requires the `test` check from GitHub Actions, integration 15368, on a branch up to date
with `main`. The administrator repository role, actor 5, may bypass it at any time:

```sh title="Terminal"
echo '{
  "name": "main: required checks",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }],
  "rules": [{
    "type": "required_status_checks",
    "parameters": {
      "strict_required_status_checks_policy": true,
      "do_not_enforce_on_create": false,
      "required_status_checks": [{ "context": "test", "integration_id": 15368 }]
    }
  }]
}' | gh api --method POST "repos/{owner}/{repo}/rulesets" --input -
```

`main: no force-push or deletion` refuses a force-push to `main` and its deletion, with no bypass:

```sh title="Terminal"
echo '{
  "name": "main: no force-push or deletion",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [{ "type": "non_fast_forward" }, { "type": "deletion" }]
}' | gh api --method POST "repos/{owner}/{repo}/rulesets" --input -
```

Each command prints the ruleset GitHub created, with its `id`.

To confirm both, list them with `gh api "repos/{owner}/{repo}/rulesets"`, then read each with
`gh api "repos/{owner}/{repo}/rulesets/{{RULESET_ID}}"`. Its target, enforcement, conditions, bypass list and rules must
match what you sent, and its `source` must name this repository. On the first ruleset's page in the repository settings,
the bypass list holds the repository admin role, set to Always allow.

The [`github-settings` skill](../github-settings/SKILL.md) reads each GitHub setting this section, [Administrator bypass](#administrator-bypass) and "What a repository needs" name, reports whether it matches with the recommended value, and offers a change for the settings its procedure may write; a setting added to those sections is added to that skill's table in the same change.

## Administrator bypass

Whoever can use the administrator bypass of the required check on `main` can put any commit on `main` when the local
hook is skipped: the holders of that role and every write deploy key, which GitHub admits by the same bypass, so the
repository keeps the role to the owner and carries no write deploy key.

## Guard and capability activation

A Claude Code session started in the root checkout keeps that checkout's git guard after it enters a job worktree,
while it reads the permission allow list from the worktree. A card or release may carry both a guard and the
capability it bounds. Activate that combined update independently in each affected repository: stop its old Claude
Code sessions before applying it; merge and check the reviewed change in the canonical repository, or apply and
check the reviewed named release in an adopter; advance the operating root to the reviewed state; then start fresh
sessions, review and trust the current hooks, and verify matching guard and
permission configuration before expanded use. Updating a job alone leaves its operating root unchanged. An
incomplete update, stale root or unavailable activation keeps expanded use unavailable: report the cause and use
the update's existing recovery, preserving intentional edits and restoring the trusted baseline before retrying an
incomplete update. An intentional adopter exception needs owner agreement and lives outside the shared files.

A home, the repository whose operating root's `.agents` folder holds `home-projects.json`, keeps project clones under `projects/`
and Claude Code job worktrees under `worktrees/`. Its settings are: that file, which lists each project as
`{ "projects": [ { "name": "<project>", "path": "projects/<project>", "repository": "<owner>/<name>", "board":
{ "tracker": "github", "owner": "<board owner>", "project": <project number> }, "repositoryId": "<GitHub node ID>",
"cardKinds": { "labels": { "<kind>": "<label>" }, "types": { "<kind>": "<issue type>" } },
"coordinated": true } ] }` for finding its clone and reading its cards. `path` may instead be the clone's absolute path. `repositoryId` is the ID `gh api
repos/<owner>/<name> --jq .node_id` prints, and each is unique; `check-enrollment` prints the one to record. A project declares its card kinds in a `card-kinds.json` file in its own `.agents` folder, which its `board-config` reads, and the home reads that file from the clone's fetched `origin/main`; `cardKinds` maps the five card kinds to their labels and, only for an organisation project using native issue types, to their issue types, and is a fallback used only where fetched main holds no such file. The `Card kinds` check of `check-enrollment` passes valid kinds, fails naming the cause and warns where the entry's `cardKinds` is ignored; a fallback is copied from the project's own `board-config` on its `main`. The queue panel and the local retro read an enrolled project through this entry and its Home, never a script in the clone. A job
starts and publishes only for an entry that records `repositoryId`, while an entry without `repositoryId` still serves reads and keeps its
ordinary cleanup. A job's entry has its clone at `<home>/projects/<name>`, and `<name>` holds only letters, digits, `.`, `_` and `-`, ends in no `.` and is
no Windows device name. A project's clone carries no Fabraik file or git setting. `coordinated` is optional and a boolean; `true` makes the home's coordinator
start and follow that project's jobs, as [the Herdr coordinator reference](../resume/references/herdr-home.md)
says. Names are unique, clone paths are unique, and each coordinated entry's key, its clone's folder name lowercased with
each character other than a letter, digit, `_` or `-` as `-`, cut to 16 characters, is unique among coordinated entries; in the home's Claude Code `settings.local.json`, `permissions.additionalDirectories` naming `projects/`,
`worktrees/` and any sibling clone, and `disableSkillShellExecution: true`; and `.gitignore` entries `projects/` and
`worktrees/`. The home's settings file sets the seat models for every project its sessions work in, since a home
session loads only the home's seats; a project's own `seats` key applies only to a session started in that project. A
session reaches
a clone through `permissions.additionalDirectories`, never `--add-dir`, which loads the project's own skills into the
home session. For a project job, follow the [home job startup commands](../resume/references/home-job.md)
under ordinary runtime permission review.

A coordinated Claude Code Herdr job is pinned to the workflow version recorded when it started: its hook definitions
run that version's copy, as `$FABRAIK_WORKFLOW_ROOT/.claude/hooks/<x>`, and its merge-watch commands run from that
copy, as [Deliver](../resume/references/deliver-reserve.md) spells them; no guard checks that spelling. The pin covers the
`hooks` of `.claude/settings.json`, `scripts/lib/workflow-pin.mjs` and the delivery-lane contract, the blob of
its test file. Before applying an update that changes any of them or the Herdr capability marker, check the
repository and, in a Home, every project it coordinates. Defer and report while any `ready.json` reservation or
watcher record remains. Defer and report on any live or retained Herdr job record too, except where a named
release replaces or removes the installed lane contract. For that release, even when another shared file also
changes, follow the destination distribution's [delivery drain](../resume/references/release-update.md) for
the job count and all other drain steps. Defer and report if the drain pauses.
Once that drain leaves only a receipt, run the destination updater on the original delivery host, under the original
account and merge-watch state directory. The updater archives the receipt only after verifying its exact pull request
merged or closed and its holder exited.
A Codex Herdr job is pinned the same way: the root hook files dispatch to its verified snapshot. Its pin covers
`CODEX_SHARED_CONTRACTS` in `scripts/lib/workflow-pin.mjs`: `.codex/hooks.json`, the six hook files it runs on Linux or
Windows, `scripts/lib/workflow-pin.mjs`, `scripts/lib/process-inspection.mjs`, `scripts/lib/posix-shell.mjs` and the
delivery-lane contract. The same defer rule applies to each of them.

Two limits stay accepted. A pinned Claude Code job checks itself, so a frozen copy replaced by accident, the owner-menu
writer included, is caught only at the next start or resume, where it is repaired. A bypassed drain can briefly split the
delivery lock until local `main` is moved back.
