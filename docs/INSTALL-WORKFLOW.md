---
description: Install the Fabraik workflow into a new GitHub repository on a branch, so its sessions run with the shared skills, hooks and board. You run `init` from a fixed release of the distribution, then finish the setup steps it prints.
---

# Install the workflow

Install the Fabraik workflow into a new GitHub repository on a branch, so its sessions run with the shared skills,
hooks and board. You run `init` from a fixed release of the distribution, then finish the setup steps it prints.

The commands use `{{TAG}}` for a published, immutable release tag. Use the tag your distributor gave you, or choose
one when a [public release](https://github.com/merzalimited/fabraik/releases) is available. The selected tag's GitHub
release page gives its publication and asset facts. If the tag or release is absent, or GitHub refuses access, stop
and ask the distributor. Keep to the selected tag throughout the install.

## Before you start

When a public release is available, you can clone it anonymously. Private releases require authorized GitHub access.
Init, check and update also verify the release's attestation with `gh`, so they need `gh` installed and signed in even
for a public release.
Use GitHub on `github.com`, which the board, checks and release commands depend on.

- The target is the root of a git work tree, and its default branch, `main`, already exists on the remote. The
  installed pre-push hook refuses a push that creates `main`.
- Node.js 26.15.1 or later is the declared minimum for the command and installed checks. The
  [installation matrix](INSTALL-EVIDENCE.md#installation-matrix-and-evidence) distinguishes that floor from exercised
  versions.
- Git and a Portable Operating System Interface (POSIX) shell, `sh`, are available. On native Windows, Git for Windows
  supplies that shell, and [Native Windows](#native-windows) covers its fallbacks.
- The GitHub command line, `gh`, is installed and signed in. Where you choose GitHub Projects as the board, it also
  holds the scopes [step 1](#1-prepare-your-tools-and-board) gives. Init uses it to verify the attestation of the
  release the copy is at.
- Where you choose GitHub Projects as the board, a GitHub Project to use as the board, owned by a personal account or
  by an organisation. By default it must hold two single-select fields. `Status` has the options Backlog, Ready,
  In progress, Awaiting push, In review and Done. `Workstream` has the options Go-to-market, Product and Platform. An
  existing board may instead use a supported generated-format `scripts/lib/board-config.mjs`, present before init
  starts.
  [Board configuration format](INSTALL-INIT-REFERENCE.md#board-configuration-format) gives its exact rules.
- A copy of Fabraik to run the command from. It need not be a git repository. It must not be the target. The command
  fetches only the board and, for a copy at a release tag, that published release. Downloading the public release needs
  no sign-in, but verifying its attestation needs `gh` signed in. Board access is separate and depends on your tracker
  and board permissions.

GitHub Projects is the only supported tracker; the Jira, Linear, Azure Boards and Local Markdown trackers are kept at Fabraik's Git tag `archive/multi-tracker-2026-12`, and init and the board tools refuse them by that name.

Pull requests, checks and merges still run on GitHub in every case.

## 1. Prepare your tools and board

Install Node.js, Git and the GitHub command-line tool, `gh`, using the requirements under
[Before you start](#before-you-start). Use a normal terminal on Linux or macOS, or native PowerShell on Windows.
Install and sign in to each runtime you intend to select, Claude Code, Codex or both, using its provider's setup
instructions. You need access to the configured seats' models too.

Confirm the tools are available and check your GitHub sign-in:

```sh title="Terminal"
node --version
git --version
gh --version
gh auth status --hostname github.com
```

Each tool prints its version, and the last command reports whether you are signed in to `github.com`.

If you are not signed in, run `gh auth login --hostname github.com` and complete the prompts. Your account needs
access to your target repository. Only where you choose GitHub Projects as the board does it need the project access
and scopes the rest of this section gives. The status command prints a `Token scopes:` line. For an existing GitHub
Project that line needs `'read:project'` or `'project'`, and for a personal board
init creates it needs `'project'`. Where the line already lists the scope, skip the refresh. Otherwise, for an existing
board, run `gh auth refresh --hostname github.com --scopes read:project`. If you want init to create a personal board,
run `gh auth refresh --hostname github.com --scopes project` instead. The refresh starts a sign-in in your browser. It
prints a one-time code, copies it to your clipboard and finishes once you enter the code and approve the access. The
[scope refresh command](https://cli.github.com/manual/gh_auth_refresh) applies to an OAuth login of `gh`.
Externally supplied tokens need equivalent permissions from their issuer. Never paste a credential into a repository,
command example or issue.

For an existing GitHub Project, use the default fields or prepare the supported generated-format configuration in
[Board configuration format](INSTALL-INIT-REFERENCE.md#board-configuration-format). Keep its owner, owner kind and
project number for the installer. An organisation board must already exist, as
[the init questions](INSTALL-INIT-REFERENCE.md#the-questions) say. For a personal account, you can instead answer
`create` and confirm creation when init asks. Creation uses the default Status and Workstream fields.

### Native Windows

Use Git for Windows, which supplies the shell for the installed Git hooks and shell-based runtime hooks. The
[shell locator](../src/scripts/lib/posix-shell.mjs) also finds Git for Windows' shell beside Git when it is absent
from `PATH`. Keep system Windows PowerShell available for the
[directory-identity fallback](INSTALL-INIT-REFERENCE.md#the-command). PowerShell 7 alone does not supply that
executable. Windows Subsystem for Linux is a separate environment.

## 2. Obtain the fixed distribution

Choose a parent folder you can write to and open the terminal there. Keep the Fabraik copy beside your project,
outside its repository. These examples use sibling folders named `fabraik-{{TAG}}` and `my-project`. Quote paths as
shown, including when you replace them with paths that contain spaces. Run one line at a time in either POSIX shells or
PowerShell.

If your tag is available as a public release, clone it over HTTPS without signing in to GitHub.

```sh title="Terminal"
git clone --branch "{{TAG}}" --single-branch "https://github.com/merzalimited/fabraik.git" "fabraik-{{TAG}}"
git -C "fabraik-{{TAG}}" describe --tags --exact-match
```

For a private-only tag, use the following commands with a signed-in GitHub CLI account that has access.

```sh title="Terminal"
gh repo clone "zaingulel/fabraik" "fabraik-{{TAG}}" -- --branch "{{TAG}}" --single-branch
git -C "fabraik-{{TAG}}" describe --tags --exact-match
```

In the block you chose, the second command must print `{{TAG}}`. If the selected release is unavailable, stop and ask
the distributor.

Keep this checkout unchanged, and keep the original tag in your project
installation records. Run the installer with Node from this complete distribution; init runs without `npm ci` in the
distribution. Do not copy only `scripts/fabraik.mjs`, because it needs its modules and bundled files.

For a public release, read this guide under `fabraik-{{TAG}}/docs/`. Read the fixed release notes at
`docs/releases/{{TAG}}.md` and `LICENSE`, `COPYRIGHT` and `THIRD-PARTY-NOTICES.md` at the root of the same checkout.
Use that tag's [GitHub release page](https://github.com/merzalimited/fabraik/releases) for publication time,
immutable status and asset details.

For a private release, read the guide under `fabraik-{{TAG}}/docs/` or ask your distributor. The public site's Releases
menu ([release addresses](HTML-RENDERING.md#release-addresses)) offers a versioned site for each release it lists,
which are releases of `merzalimited/fabraik`.

## 3. Create the target and install on a branch

Create your new project repository with a README so it has an initial commit. Replace `{{OWNER}}/{{PROJECT}}` with
that repository's GitHub name:

```sh title="Terminal"
gh repo create "{{OWNER}}/{{PROJECT}}" --private --add-readme
```

The command prints the new repository's address. Make sure its default branch is `main` before you continue. From the
same parent folder, clone it and create the separate installation branch:

```sh title="Terminal"
gh repo clone "{{OWNER}}/{{PROJECT}}" "my-project"
cd "my-project"
git switch "main"
git switch -c "install-fabraik"
node "../fabraik-{{TAG}}/scripts/fabraik.mjs" init --target "."
```

Init asks the [installation questions](INSTALL-INIT-REFERENCE.md#the-questions) at the terminal. Answer them for this
project:

- Name the tools you use from Claude, Codex and Gemini. Init suggests the ones it finds on your PATH, and Enter takes them where they include Claude or Codex. When you select both Claude and Codex, decide whether to authorize cross-family sharing.
- Herdr is recommended, and Enter takes yes. Choose when finished work waits for your yes, and whether each plan needs approval.
- Unless you have connected the repository and chosen that service, leave Greptile off.
- Choose your real interface type and your existing standards or starter pages.

Before it writes anything, init shows the settings it will record and asks you to confirm them. For noninteractive use, init
reads an [answers file](INSTALL-INIT-REFERENCE.md#the-questions) instead and takes the recommended setup for what your PATH shows;
add `--yes` to confirm the settings it shows, as [Run it from a script](INSTALL-INIT-REFERENCE.md#run-it-from-a-script) says.
The workflow explanation guides and reference pages are on Fabraik’s own site. The installed skills and checks
govern the workflow.

On success, init reports how many files it wrote, lists each kept file and prints the remaining setup steps. A refusal
needs the remedy under [exit codes](INSTALL-INIT-REFERENCE.md#exit-codes). An incomplete result needs
[recovery after exit 4](#after-exit-4). A run killed outright needs [recovery after a killed run](#after-a-killed-run).

Then follow [After it runs](#after-it-runs) in full; init does not perform those steps for you. Each one matters:
dependencies, the committed lockfile, installed checks, the installation pull request, the verified `test` check,
rulesets, auto-merge, trusted hooks, labels and starter documents. [Set runtime permissions and
trust](INSTALL-RUNTIME-TRUST.md) covers each runtime's settings. After you merge the install, complete
project-specific starter pages through [guided setup](INSTALL-SETUP.md).

## After it runs

The command prints these steps, in this order, then lists every optional feature, as [The closing feature list](INSTALL-INIT-REFERENCE.md#the-closing-feature-list) says.

### Merge the install

1. Run `npm install` and commit `package-lock.json`, which the `tests` workflow needs.
2. Commit the install on a branch without `.github/workflows/tests.yml` and push it, then commit that workflow alone
   and push again, and open the pull request. The command prints this order where the workflow is the starter one and
   the last commit lacks it. A repository that has never run a workflow can miss one that first arrives in
   a push of more than 300 files. Direct pushes require a qualifying gate already on remote `main`.
3. Mark the pull request ready and see the `tests` workflow report the check named `test`.

### Codex jobs and workflow updates

New Codex Herdr jobs use the reviewed version on local `main`; running and resumed ones keep theirs. Every Codex job
shares a few root files, which `CODEX_SHARED_CONTRACTS` in `scripts/lib/workflow-pin.mjs` names: the hook definitions,
the six files they run on Linux or Windows, the pin, launch and shell modules and the delivery-lane contract. Before you
apply an update that changes one, let every live job finish and remove the records of finished ones. If one changed
anyway, resume the job, let it withdraw its pull request and clear its retained watch, then remove its records and start
a new job. On Linux, a running Codex Herdr job lets the automatic update of the root checkout pass once it is proven
settled in its own worktree, as [the runtime trust guide](INSTALL-RUNTIME-TRUST.md) says. A job that is not proven
settled, and any running Codex job on macOS or Windows, holds the update. An update that changes a shared Codex file, in
the home or in the project the job works on, still waits until every live Codex job has finished and the records of
finished ones are removed.

### Protect the branch and finish

4. Only then set up the two branch rulesets and require `test`, as
   [the `shared-files` skill](../src/.agents/skills/shared-files/SKILL.md) says under "What a repository needs".
   [Branch rulesets](../src/.agents/skills/shared-files/SKILL.md#branch-rulesets) in that skill gives both as commands.
   Use the commands. GitHub's ruleset screens ask you to confirm access with a passkey or password. Their defaults also leave out
   "Require branches to be up to date before merging", which the first command sets.
5. Turn on the repository's "Allow auto-merge" setting. Delivery outside a Herdr job queues GitHub auto-merge, and GitHub refuses that
   while the setting is off. The [deliver step](../src/.agents/skills/resume/references/deliver.md) names the merge it
   queues.
6. Have each runtime trust the hooks.
7. Create any missing GitHub issue-kind labels. By default these are `epic`, `enhancement`, `task`, `bug` and
   `documentation`. A board configuration you prepared may name other labels in its `KIND_LABELS`.
8. Fill the starter pages: the paths after the colon, separated by commas.

Init prints step 5 without a repository name, because `gh` reads the repository from the folder it runs in:

```text title="Output"
Turn on the repository's "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.
```

Step 8 names the starter pages that [check](INSTALL-CHECK.md) reports as blank, and no others. It names a page that
still holds the starter marker, a kept page included. It names `AGENTS.md`, and it leaves out `docs/README.md`, which
check does not judge. The command leaves out step 8 where no page holds the marker. A second run that finishes a
stopped install names the pages that still hold it.

Two steps depend on what init kept. Where init kept your workflow file, it prints this step in place of the one that
marks the pull request ready:

```text title="Output"
Mark the pull request ready and look for a check named `test` from your own workflow; if none is reported, add a job named `test` to it before any ruleset requires `test`.
```

Where init kept a `lint` script, the command adds a step after the first:

> Run `npm run lint`, and if it reports files this install wrote, leave those folders out of what your lint reads.

The command numbers the steps after it one higher.

The first `npm install` may end with an audit notice that counts vulnerabilities in development dependencies. Expect
it, and do not run the `--force` fix it suggests. The first commit may print documentation-lint warnings, each
starting with `⚠`, about date stamps in a bundled skill. They are warnings, and the commit still goes through.

After the first dependency install, use `npm ci` for later installs from the committed lockfile. Run
`npm run lint` and `npm run test:scripts` in the target to check its installed files.

### Running the Herdr Coordinator

With Herdr enabled, open the Coordinator as [the Coordinator guide](../src/.agents/skills/resume/references/herdr-lead.md#coordinator)
describes. Before automatic checks begin, the runtime verifies that the monitor
survives the first turn. Until it prints
`reconciliation-ready`, or if monitoring fails, the Coordinator handles wakes and checks manually.
[Startup and recovery](../src/.agents/skills/resume/references/coordinator-runtime.md#automatic-reconciliation)
covers the retained command and the fallback.

Once active, the monitor can retire verified merged jobs, advance eligible `main` checkouts and start the first
eligible `Ready` card in board order without waking the AI. It respects machine capacity, placement and update
holds. An outstanding `Needs owner:` comment holds that card. Look in the project's `job notes` tab for new
or changed reasons a card has yet to start.

A fresh automatic start needs proof that no job is running, waiting or already reserved in that repository.
With another job underway, the Coordinator receives the candidate list, omissions, worktree changes, open pull
request files, plan paths and any gaps for [overlap judgment](../src/.agents/skills/resume/references/start-overlap.md).
The signed-in account needs read access to the repository's pull requests, including drafts.

Owner messages, escalations, parked cards and uncertain outcomes still reach the Coordinator for judgment.
A job marked `show-me-first` still waits for you before merging.

## Confirm the install

A fresh install from this tagged checkout records the release in `.agents/factory-manifest.json`, so check and update
need no `--from`. Init first reads that release from the canonical repository and verifies its attestation. It installs only
if the manifest matches the checkout's and the tag names the commit the release attests. Check the install from its
target root:

```sh title="Terminal"
node "../fabraik-{{TAG}}/scripts/fabraik.mjs" check --target "."
```

Check reports four categories, `blanks`, `drift`, `lag` and `manual`, each as healthy, a finding or unavailable.
Until you fill the starter pages, `blanks` reports them as a finding.

If the copy is at no release tag, init records nothing and prints this line before `installed:`:

```text title="Output"
Release record: none, because this copy of the workflow is not at a release tag, so check and update need --from TAG.
```

Supply the original tag with `--from "{{TAG}}"` for such a copy and for an older install that holds no record, as
[the installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) explains. Init refuses, with nothing
written, a copy at several release tags. It also refuses a copy at a tag it cannot prove is that release, such as one
whose attestation `gh` cannot verify.

Use the [check report and exit codes](INSTALL-CHECK.md) to tell a healthy install from findings or unavailable
release evidence. Incomplete starter pages are findings, not installation success evidence. To update later, choose
an actual published tag under [Update to a named release](INSTALL-UPDATE.md).

### After exit 4

An install that fails after staging puts the target back and exits 1. The message reads:

```text title="Output"
The install was refused and the previous files were restored: <cause>.
```

Put the cause right and run again. The run starts from the state the first began in. Where init created the board,
the same line is followed by the board line and the exit is 4. Exit 4 means a board was created, a path was kept, or
the install is complete with a problem. [Exit codes](INSTALL-INIT-REFERENCE.md#exit-codes) lists its four causes.
Recover by cause:

- **An unconfirmed creation:** list the board owner's projects with `gh project list --owner "{{BOARD_OWNER}}"`. Where
  the project is there, finish it by hand or delete it, as the message says. Where it is not, run again. Init never
  retries a creation blindly.
- **A half-made board:** finish the project by hand and run again with that project number in place of `create`. Or
  delete it with `gh project delete "{{NUMBER}}" --owner "{{BOARD_OWNER}}"`, with that project number as
  `{{NUMBER}}`, and run again.
- **A board this run created:** the message ends with the line that says to run again with `"project": <number>` in
  place of `"create": true`. Keep that number and answer with it, so the second run makes no second board. Where the
  message says the previous files were restored, nothing else needs repair.
- **A path kept:** activation could not put back everything it changed. The message reads:

  ```text title="Output"
  The install was refused and not everything could be put back: <cause>. Left as they now stand: <list>. Check each, then run again.
  ```

  The activation folder `.fabraik-activation-<random>` stays at the target's root. Each item names a path and, where a
  file was replaced, its previous file under the folder's `backup/` folder. Compare the live file with that previous
  file. Keep any edit made after the run began, and restore a file only from a version you recognise. Do not delete the
  folder until each item is settled. Then run again.
- **Installed with a problem:** the files are in place and verified. The message is one of these:

  ```text title="Output"
  installed and verified, but the folder <folder> with the remaining activation files could not be removed (<cause>); check its contents and delete it
  installed and verified, but the next steps could not be listed (<cause>)
  ```

  Delete the folder where it is named. Read the steps in [After it runs](#after-it-runs).
- **A link or file that appeared after the checks:** activation refuses it and writes nothing through it. It puts back
  what it had written. The cause reads `<path> is a symlink that appeared since the preflight, so nothing was written
  through it; remove the link`. Remove the link and run again.
- **A checkout that takes no file mode from the disk:** `core.fileMode` is false, as a Windows checkout commonly has
  it. A stopped run may have written executable shared files or the default gate. The index may not record them as
  executable, so the second run refuses them. The message prints the command that records them:
  `git update-index --add --chmod=+x -- <paths>`. That command stages those files and changes no byte of them. Run it
  for the reported paths, then run the install again.
- **A helper written before its wrapper:** rerun with the default enabled. Init keeps an identical helper and writes
  the missing wrapper. It refuses a differing helper; preserve your changes and use a pull request to adapt the pair,
  or decline the default. Once a gate exists, init preserves it and any helper, even a missing or changed helper.
  Inspect and repair that pair through a pull request; a rerun is no behavior check.

### After a killed run

A run killed outright, rather than signalled, cannot put anything back. The target may hold a
`.fabraik-activation-<random>` folder. It holds the planned files under `staged/` and the files it replaced under
`backup/`. Some of the install may already be live. The same holds for an update. Do not delete the folder, copy files
over the tree or reset the index wholesale. The folder is the only record of the files it replaced.

1. Copy the folder somewhere safe.
2. For the paths it lists, run `git status`, `git diff -- <paths>` and `git diff --cached -- <paths>`.
3. Restore only a version you recognise. For `.codex/config.toml`, compare the live file with
   `backup/.codex/config.toml` before you restore it.
4. Delete the folder once each path is settled, then run the install or update again.

While an install or update runs, do not stage the files it writes with Git. A rollback can undo such a staging, as
[Staged activation](INSTALL-INIT-REFERENCE.md#staged-activation) says.

## Add the gate after install

A repository installed without the gate gets it from a second run of init. That run passes the ordinary init checks first.

1. Take a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from. Init refuses any other copy.
2. Write an answers file, as [The questions](INSTALL-INIT-REFERENCE.md#the-questions) describes, with `"directDocs": true`.
3. Give every other answer as the repository holds it: its tracker, board and documents. Where a document's fixed path holds a pointer page, answer the path that page links, so the gate excludes the document itself. Leave out each settings key you do not mean to change: a key the answers leave out takes the settings file's own value, and init compares the settings file only with the keys the answers give. Where you give one, copy it from the settings file: `runtimes`, `greptile`, `herdr`, `docsSite`, `waitForOwner`, `planApproval`, `coordinator` (its runtime) or `gemini` (true where the file names the Antigravity reviewer). Where one runtime runs, leave `crossFamilyReview` out of the answers file, which refuses it there. Leave `seats` out: the answers file refuses it.
4. Run `init` with `--answers` and that file, as [The command](INSTALL-INIT-REFERENCE.md#the-command) shows. Add `--yes` where there is no terminal to confirm the settings.
5. Read any refusal in [What it refuses](INSTALL-INIT-REFERENCE.md#what-it-refuses). A carried file unlike this copy's, or a lane policy the engine would refuse, stops the run.
6. Merge the files the run writes through a pull request.

With no gate present, the run writes what the install is missing: here the policy, then the executable wrapper. It then prints `Local documentation gate: installed.` A copy that ends with the closing feature list also shows the gate there as installed.

The pre-push hook reads the gate from the remote's `main`. So the route works only once the gate is there, and only where GitHub permits the bypass described in [GitHub permission and local limits](INSTALL-DOC-ROUTE.md#github-permission-and-local-limits).

## Install a home repository

A home is the one private repository you run Fabraik from. Its sessions work in your projects. A project a home
coordinates needs no install of its own: the job runs on the home's workflow and the project's clone carries no Fabraik
file or git setting. Install the home exactly as sections 1 to 3 and
[After it runs](#after-it-runs) describe, with these differences and additions.

1. In the answers file, set `"directDocs": false`, so every home change goes through a pull request. Where the board's
   owner is an organisation, create the board first, since init creates boards only for personal accounts.
2. After the install merges, add the file `home-projects.json` to the home's `.agents` folder. It holds one entry per project: its clone path, its
   GitHub repository, its board, and its `repositoryId`. Clone each project to `projects/<name>` under the home, with
   `<name>` made only of letters, digits, `.`, `_` and `-`. Record its `path` as `projects/<name>`, which resolves
   under the home on each machine; an absolute path still works on one machine. Convert an existing absolute entry only
   once the home runs a release that accepts this form and no job from an earlier release is live or retained, because
   an earlier release refuses the whole list. Run `node scripts/coordinator.mjs check-enrollment --project
   <name>`, which prints the `repositoryId` to record and runs its `Card kinds` check, which passes valid kinds, fails naming the cause and warns where the entry's `cardKinds` is ignored. The project declares them in its own `.agents/card-kinds.json`, which Home reads from the clone's fetched `origin/main`; an entry's `cardKinds` (`labels` for the five card kinds and, for an organisation project using native issue types, `types`) is a fallback only, for a project whose fetched main holds no such file. [The `shared-files` skill](../src/.agents/skills/shared-files/SKILL.md) gives the
   format in its paragraph beginning "A home, the repository whose operating root". An entry marked
   `"coordinated": true` has its jobs started and followed by the one coordinator that runs from the home. The project
   needs no coordinator of its own. Mark one project at a time, once the conditions in
   [the Herdr coordinator reference](../src/.agents/skills/resume/references/herdr-home.md)
   hold.
3. Set the seat models in the home's settings file under `seats`. They apply to every project the home's sessions work
   in. A project's own `seats` key then applies only to a session started in that project. Then run `node scripts/factory-sync.mjs --render`. Commit the settings file, the seat files it rewrites and `.agents/factory-manifest.json` together, as [the `shared-files` skill](../src/.agents/skills/shared-files/SKILL.md) says under "Repository settings and requirements".
4. Add a client-facts page named `CLIENTS.md` to the home's `docs` folder and index it in that folder's `README.md`. Give each client one section. A session reads it
   only when a job needs it. Everyone who can read the home can read it, so it never holds passwords, keys or account
   numbers.
5. Add the entries `projects/` and `worktrees/` to `.gitignore`. Create the untracked `settings.local.json` in the home's
   `.claude` folder, with `permissions.additionalDirectories` naming `projects/` and `worktrees/`, and with
   `disableSkillShellExecution` set to `true`.
6. After those changes merge, start one fresh session per runtime at the home root. Confirm that its hooks are trusted
   and loaded, as [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) says.

A project job under a home starts as [the home job reference](../src/.agents/skills/resume/references/home-job.md) says.

### Check a worker machine

A worker machine is a second machine, connected through Herdr, that holds its own clone of the home and of a project.
`check-worker` reports whether it is ready for that project's Claude Code jobs. It only reads: it starts no job and
changes no board, and it runs no script stored in the worker's clones. It sends the coordinating home's reviewed
check code to run on the worker. It reads the `origin/main` each home already has and fetches nothing. A start does
fetch: it gets `main` of the home and of the project clone from GitHub.

For that fetch, the worker's account must be able to use the same GitHub address as the coordinating home's `origin`,
and the address the project clone on the worker has. Both must be HTTPS or SSH addresses. Put any sign-in helper, proxy
or SSH command the account needs in its own Git configuration, such as `~/.gitconfig`, because the fetch does not use
what is set inside a home or clone. It cannot stop to ask for a password.

Both machines must run Linux or macOS and need Git 2.45 or later. The worker also needs Node.js 26.15.1 or later, the
GitHub CLI and Claude Code. A prerelease of the lowest version does not count. Run this at the home root on the
coordinating machine:

```sh title="Terminal"
node scripts/coordinator.mjs check-worker --project {{PROJECT_NAME}} --machine {{MACHINE_NAME}} --home "{{WORKER_HOME}}"
```

`{{MACHINE_NAME}}` is the name `hc machine ls` shows. `{{WORKER_HOME}}` is the absolute path of the home on the worker.
Give its real path, not a symbolic link. Keep the options in this order.

| Exit code | Meaning |
|---|---|
| 0 | Ready. The JSON line holds `"ready":true` and the reviewed home `commit`. The worker's home is at that commit or one equivalent to it |
| 1 | Not ready. The JSON line names the first `check` that failed and its `cause` |
| 2 | The arguments are wrong, and nothing ran |

The checks run in this order and stop at the first failure:

| `check` | What must hold |
|---|---|
| `home` | You are at the home root on Linux or macOS, with Git 2.45 or later. Its local `main` is on the fetched `origin/main`, and the settings and project list committed there can be read |
| `entry` | The committed list marks the project `"coordinated": true`, records its `repositoryId` and gives its path as `projects/<name>` |
| `settings` | The committed settings turn Herdr on and include Claude Code |
| `machine` | `hc machine ls` shows exactly one machine with that name, and it is connected |
| `git`, `node`, `gh`, `claude` | The tool answers with its version, and Git and Node.js are recent enough. The check of the worker's home also needs that Git in `/usr/bin`, `/bin`, `/usr/local/bin` or `/opt/homebrew/bin` |
| `checkout` | The worker's home is an ordinary clone at `{{WORKER_HOME}}`, on `main`, at the reviewed commit or one equivalent to it. Its fetched `origin/main` holds both commits. The coordinating home must already have fetched the worker's commit; if not, run `git fetch origin` there |
| `clean` | The worker's home has no changed, staged or untracked file, no entry hidden by an index flag, no submodule, and Git could read all of it |
| `clone` | The project is an ordinary clone at `projects/<name>` in the worker's home, not a symbolic link |
| `repository` | That clone's origin is the listed `repository`, and GitHub gives it the recorded `repositoryId` |
| `account` | Both machines are signed in to the same GitHub account |

**An equivalent commit** is another commit on reviewed `main` where these files and folders match the reviewed one:

- `scripts`
- `.claude/settings.json`, `.claude/hooks` and `.claude/agents`, and `settings.local.json` in the `.claude` folder where
  the home tracks it
- `.codex/hooks.json`, `.codex/hooks`, `.codex/config.toml`, `.codex/rules` and `.codex/agents`
- `.agents/plugins`, `.agents/factory-settings.json` and the home's project list, `home-projects.json` in the `.agents`
  folder
- `.githooks`
- `.gitignore` and `.gitattributes` at the root and in `.claude`, `.codex` and `.agents`

One difference is allowed: a Codex seat's `model` and `model_reasoning_effort`, in `.agents/factory-settings.json` and
in that seat's file under `.codex/agents`. The settings file is compared by what it says, not by its layout. Each
listed file must be a regular file, not a symbolic link. Anything outside this list, such as a wiki page, may differ.

When `clean` fails, run this in the home folder on the worker. Keep the option, because a clone can be set to hide
untracked files:

```sh title="Terminal"
git status --untracked-files=normal
```

Then run `git ls-files -v | grep -v '^H '`. Each line it prints is a file whose edits Git was told to hide. For a line
that starts with a lower-case letter, run `git update-index --no-assume-unchanged -- <file>`. For one that starts with
`S`, run `git update-index --no-skip-worktree -- <file>`. A lower-case `s` needs both. Then run the status again.

- **A changed, deleted or staged file:** decide whether you want the change. Keep a wanted change by moving it into a
  reviewed change. Undo an unwanted one with the command `git status` prints for that file, typing the file's exact name
  in quotes. Then run the status again.
- **An untracked file:** move it out of the home. If every home should ignore it, add it to `.gitignore` through a
  reviewed change instead, then update both machines.
- **A submodule:** `git ls-files --stage | grep '^160000'` prints each one. The home may hold none, so remove it through a
  reviewed change, then update both machines.
- **"Could not be read completely":** the status prints a warning that names the folder or the fault. Correct that,
  usually the folder's permissions, then run the check again.

In an ordinary clone, the check leaves both `.git` folders unchanged. In every setup, the command itself asks for no
fetch and no write. Two limits remain:

- **Hidden changes.** The check cannot see ignored files, stale cached file details, or anything hidden by local or
  user Git settings.
- **Side effects in an unusual setup.** Git may update a split index's housekeeping files.

A ready result does not prove:

- that the worker's other listed projects are usable. If another listed path there links to the same clone, the
  worker's own home commands refuse the whole list;
- that Claude Code is signed in, or that the worker can run Codex jobs;
- that the worker can fetch from GitHub, which a start needs;
- that Codex on the worker is signed in and trusts the home folder and its hooks. Without that trust, a job there cannot
  start its Codex reviews;
- what each machine's fetched `origin/main` settings say;
- that `gh`, `node` or `claude` wrote no cache of its own;
- that a fact still holds after it was read, so every start proves the worker again.

### Place projects on worker machines

You can tell the home which machine each coordinated project belongs to, and how many jobs each machine may run at
once. The home starts a placed project's jobs on its worker. They run Claude Code only, the worker runs macOS or Linux,
and the coordinating machine cannot be Windows. With automatic reconciliation on, the home also starts
the first eligible `Ready` card of a placed project on its worker, when the worker is ready, has a free place and runs
no other job of that project. Further cards wait for the Coordinator's overlap check. If the worker is offline or not
ready, only the projects placed on it wait, and their `job notes` tab says why. No job there is resumed for you.

The settings live in `~/.config/fabraik/lead.json` on the coordinating machine, or under `$XDG_CONFIG_HOME` where you
set it. Edit the file yourself or ask an agent to. This example gives this machine five places, gives a worker two and
places one project there:

```json title="lead.json"
{
  "cap": 5,
  "workers": { "worker": { "cap": 2, "home": "/Users/me/home" } },
  "placement": { "my-project": "worker" }
}
```

| Key | What it accepts | When left out |
|---|---|---|
| `cap` | This machine's running places: a whole number from 1, or `"off"` to stop counting | 5 |
| `workers` | One entry for each worker, under the name `hc machine ls` shows. A name starts with a letter or digit, holds only letters, digits, `.`, `_` and `-`, has at most 64 characters and is not `local` | No workers |
| `workers.<name>.cap` | That worker's running places, under the same rule as `cap` | 5 |
| `workers.<name>.home` | The home's folder on that worker: a normalized absolute path below `/` with no trailing slash | Nothing starts there |
| `placement` | A project's name from the home's project list, then a name from `workers`, or `local` for this machine | Every project runs here |

Without `workers`, every project runs here and no command checks another machine. The home's own cards always run here.

A start refuses a file it cannot accept, and names the file and the rule. The pending update of a project stops the same
way when the file is not valid JSON or its `workers` or `placement` is wrong, and so does an update of the home that an
unknown worker would hold, as below. Starting or updating a project also refuses a placement that names a project the
home's list does not hold, so a misspelt name cannot run that project here by mistake.

**Unknown workers.** A worker is unknown when Herdr cannot show, within 2 seconds, that it is connected and has a
complete, readable job list. The command prints why, and holds these:

- starts and resumes of the projects placed on that worker;
- the update of each of those projects;
- an update of the home that changes the parts of the workflow that running jobs depend on, its coordinator cleanup
  script or a coordinated project's entry in the project list.

It holds nothing else: work on projects placed elsewhere goes on, and it pauses no fresh start during a workflow change.
While `workers` names any machine, a listed project's card also does not start here where Herdr shows a job record for it
on a worker, or cannot give the complete list.

**Running places.** Each machine counts only its own jobs. On a worker, a running job takes a place whichever project
it belongs to. A finished, stopped or blocked job takes none. A start whose outcome is unknown takes one until it is
settled, beside the place of its job if that did appear. A Codex job there that is waiting on a question still takes
one.

**Updates.** A job record on a worker, running or finished, holds the update of the project it belongs to. It holds an
update of the home only where that update changes the parts of the workflow that running jobs depend on or its
coordinator cleanup script, and the home coordinates the project, or where it changes the project's entry in the
project list. A change to that entry counts only where it adds or removes the project, marks it coordinated or not, or
changes its path, repository or board. The hold lasts until someone removes the record. Other updates of the home, such
as a wiki page, do not read the workers. These records also pause a fresh start while a change to the workflow or the
home's project list is waiting for jobs to finish.

Before you change `placement` or `workers`, follow this order, so that no job drops out of sight:

1. Keep a project's placement until its jobs on that worker are gone. The project's own update only holds on an unknown
   worker while the project is placed there.
2. Remove a worker from `workers` last. The home no longer reads a worker you have removed, so its jobs hold nothing.
   So let a worker's jobs finish and remove their records before you move a project off it or remove it.

Three limits apply:

- **One home for each account.** Every coordinator on your account reads this file, so use `workers` and `placement`
  with one home only.
- **One coordinating machine.** The places are counted on this machine. Nothing stops a coordinator on a second machine
  from using the same worker, and the two do not wait for each other.
- **A connection that drops for a moment.** If a worker's connection drops and returns within about 2 seconds while a
  start reads the combined job list, that worker's jobs can be missing from it without a sign. A start on a worker also
  asks that worker itself, so it does not miss a job there. A start on this machine does not, and neither asks any other
  worker, so a card with a job there can start a second time.

**Set up a worker once.** Clone the home and its projects there. Turn npm install scripts off for Claude Code: in
`~/.claude/settings.json` on the worker, set `npm_config_ignore_scripts` to `"true"` under `env`. Trust the home folder,
as [Trust a worker](INSTALL-RUNTIME-TRUST.md#trust-a-worker) says. If the home's settings include Codex, also sign in to
Codex on the worker, open it once in that folder, trust the folder, then review and trust its hooks in `/hooks`: a job's
Codex reviews start from there. Then run the full command under [Check a worker machine](#check-a-worker-machine). Each
start prepares its own read-only copy of the reviewed home. Start jobs from one machine only.

**What a start leaves.** A project's first job on a worker opens its space there with one spare shell. Each later job
tab keeps one Help pane. The job's record must be gone before its card starts again. Closing a job's tab ends whatever
runs in it without asking.

**After a merge.** During automatic reconciliation, the Coordinator runs a project sweep that also checks the
project's assigned worker. On macOS and Linux, including headless Linux, the worker can retire a Claude Code job
only after these checks pass.

- The terminal, session, worktree and branch match the original launch. The worker still has its startup record and
  the read-only copy of the reviewed home that launched the job.
- The commit the job was launched with is on reviewed `main`, and the job is judged by it. The sweep first checks the
  worker's home. It may be at another commit than at the launch, but must be equivalent to the launch commit, as
  [Check a worker machine](#check-a-worker-machine) says, with no change, and the coordinating home must have fetched
  its commit.
- GitHub shows the closed card and the same claim for this run, with the original account, worker hostname and Claude
  Code. Exactly one pull request from `job/<N>` in that repository merged into `main`. Both the checkout and the branch
  still point to the pull request's last commit.
- The worktree has no staged or unstaged changes, untracked files, submodule changes, nested checkouts or mounted
  storage. Git flags that can hide edits also block cleanup. The only ignored content allowed is a real
  `node_modules` directory at the root beside a tracked `package.json`. Cleanup deletes its contents too.

**Herdr can escalate to a forced stop.** The sweep asks Herdr to stop a verified live job only if Claude Code is
in the foreground and Herdr reports `done` or `idle`. It leaves working jobs alone.

Once the worker confirms that the original terminal has finished, it removes the worktree without force, deletes the
unused branch only at the verified commit, then removes the finished terminal record. It checks each step and closes
no tab or pane.

**If the sweep reports a hold,** check the named worker and what remains before retrying. An unreachable worker,
a failed check or conflicting records stop cleanup for that job. A lost reply can mean a step already ran.

Restore the connection or save any local work outside the checkout. Keep the terminal record and have the
Coordinator run the project sweep again from the home root on the coordinating machine.

```sh title="Terminal"
node scripts/coordinator.mjs sweep --project {{PROJECT_NAME}}
```

A worker hold gives this command exit 4. Automatic reconciliation reports the hold and can continue. The worker
rechecks the launch, claim, merge and remaining targets. It accepts a missing worktree or branch only with saved
proof from the earlier sweep. The sweep never updates the worker's home or clones and never frees a claim.

**If you must clean up by hand,** for example when an older job lacks its startup record, first verify the worker,
job, claim and merge yourself. Check that the job has stopped and the branch still ends at the merged pull request's
last commit. Work added later may exist nowhere else. Run both commands in the job's worktree because a plain
`git status` can hide files.

```sh title="Terminal"
git status --untracked-files=normal --ignored
git ls-files -v | grep -v '^H '
```

The first must list nothing you want to keep. The second must print nothing. A line there names a file whose edits
Git may be hiding. If any check fails or you are unsure, keep what remains. Otherwise remove only that job's
worktree and unused branch without force, then its finished terminal record.

While the worktree or the branch remains, a start for that card is refused, with `could not prepare the job: destination`
or `could not prepare the job: branch` where no earlier check stops it. The same line can answer a second start of a job
that is still running. Neither starts anything.

**An interrupted start.** Before each launch the start saves a journal in `~/.local/state/fabraik-lead/`, or under
`XDG_STATE_HOME` where you set it, and removes it once the job is proven running or Herdr clearly refused. If the
outcome stays unknown, the journal holds that card everywhere and `start` prints its path. Nothing deletes it for you.
To free the card:

1. Check that the worker is connected and the project is placed on it. Have the Coordinator pause all starts, and wait
   until every `start` command has ended. Then have it start this card again, on its own.
2. Read what that start prints. If it says the launch lock is not free, wait and repeat it. If it calls an earlier launch
   unresolved, with or without naming a worker, go on to step 3. After any other line, empty nothing and let
   starts resume.
3. Keep starts paused. Empty the worker the line names, or every worker where it names none: let its jobs finish or end
   them, close every other terminal there, and remove every finished record.
4. For each worker you emptied, run `hc exec --on <worker> -- hc ls --all --table` on the coordinating machine. Only
   once each prints `no live terminals`, delete the journal, if it is still there, and let starts resume.

If you cannot reach a worker, or it still lists a terminal, keep the journal. It holds this card and takes one of the
worker's places. It also stops automatic starts of its project until the card is closed or back in `Backlog`.

**A card left claimed by a worker's job.** Only you free it. Look at the worker, end anything still running for the card
and remove its old job record. Then clear the card's assignee and move the card to `Ready`. If a journal still stands,
the next start refuses and prints its path: follow **An interrupted start**.

**Update a worker.** A wiki commit or a Codex seat save needs no update: the worker's home counts as
[equivalent](#check-a-worker-machine). Before a change to scripts, hooks, Claude seats, Codex permissions, settings, the
project list or anything else that must match, start no new jobs there and let the sweep retire its jobs. Then update the
coordinating home, fast-forward `main` in the worker's home and run the full check again. Project clones need no
fast-forward. You also remove old prepared copies yourself, only once no job uses them.

### Migrate an installed repository to zero-copy

A repository installed with its own Fabraik files can move to a home's workflow, so its clone carries none. Do the
steps in this order, each as its own commit or pull request, so any one can be reverted.

1. Find which stock files the repository's own checks use. Copy each module they import to a path
   of your own and repoint its users, and remove any use of a stock file from `package.json` and the workflows, in a
   pull request of its own. Eject does not look for a retained file that still uses a removed one; your product's own checks in step 3 find
   it.
2. Enrol the repository in the home as [Install a home repository](#install-a-home-repository) describes, and prove one
   merge delivered through the home before you eject. Before that merge, where the repository's
   `.agents/lane-policy.json` differs from the stock starter, copy its locations, instruction roots and citations into a
   `products.<name>` entry of the home's `.agents/lane-policy.json` in a reviewed home pull request: a home job reads only
   the home's policy.
3. In a job worktree the home makes for the repository, run `git remote set-head origin --auto`, then
   eject with `--dry-run`, as [Eject to zero-copy](INSTALL-UPDATE.md#eject-to-zero-copy) shows, and read every `keep` and `refuse` line. Fix each refusal and rerun until it exits 0 and
   reports that the apply preconditions hold. Run eject again without `--dry-run`, which commits the removal of the
   stock files and the record on the branch. Add a second commit that removes the shared section of `AGENTS.md`,
   the settings file and the customer-owned direct-docs route eject keeps (`scripts/gates/pre-push-main`,
   `.agents/lane-policy.json` and the `docs-route.mjs` helper an older install wrote), and corrects each retained link to a removed file. Run the product's own checks on this tree.
4. Prove the rollback on that branch: revert the reviewed edit and then the eject commit with `git revert --no-edit
   <commit>`, check the stock files are back, and revert those reverts to return to the migrated tree.
5. Merge the pull request through the home.
6. Check for an old standalone coordinator startup entry that still launches a coordinator from the repository itself,
   and retire it, so the home's coordinator is the only one.

To roll back before the merge, revert the migration's commits on its branch newest first: the reviewed edit, then the eject commit, each with `git revert --no-edit <commit>`. After the merge, revert the one commit the merge landed on the default branch, in a pull request of its own. [Eject to zero-copy](INSTALL-UPDATE.md#eject-to-zero-copy) gives the
verdicts, the exit codes and what to do after a stop.

### The sweep-scope check for a zero-copy product

Fabraik no longer ships the `sweep-scope` check. Where an organisation ruleset runs
.github/workflows/sweep-scope-product.yml from `merzalimited/fabraik` on its products, remove that rule with the
owner's sign-off, keep the ruleset's other rules, and read the ruleset back to confirm them.

### Optional: add a Home Chief

A home can run an optional Chief: an advisor in its own Herdr tab at the home's root that explains waiting decisions
and pushes back, while the Coordinator keeps running jobs. It adds no script, setting, seat or `AGENTS.md` line, and a
home without it is unaffected. [Add a Home Chief advisor](INSTALL-HOME-CHIEF.md) gives the steps and a starter
charter.

## Next steps

- [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) starts each runtime with the settings the hooks need.
- [Complete the project documents](INSTALL-SETUP.md) fills the starter pages init's last step names.
- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
