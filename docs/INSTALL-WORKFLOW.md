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
- Node.js 26.13.1 or later is the declared minimum for the command and installed checks. The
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

The GitHub board suits one person or a team. Each answer to the cards question needs its own tracker:

| Cards answer | Suits | What it needs |
|---|---|---|
| `github` | One person or a team | The GitHub Project this list names |
| `markdown` | One person working alone | No project. Markdown cards are for one person: nothing coordinates two people or machines on one markdown install until push, which refuses the second claim |
| `linear` | A team that plans in Linear | No project. A Linear team and a personal Linear application programming interface (API) key, set up after the install as [the Linear manual](LINEAR-CARDS.md#team-setup) says |
| `jira` | A team using Jira Cloud | An existing project and nonsecret mappings. [The Jira manual](JIRA-CARDS.md#setup) owns metadata setup and the private classic personal API-token file. Init makes no Jira request and creates no Jira configuration in the service |
| `azure` | A team using Azure Boards | An existing project and nonsecret type/state mappings. [The Azure manual](AZURE-CARDS.md#setup) owns project setup and private Entra or personal access-token credentials. Init contacts no Azure service and offers no direct documentation route or documentation sweep for Azure |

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

For a private release, use the Releases menu on the [private documentation site](HTML-RENDERING.md#release-addresses)
and choose your tag. If the menu lacks the tag, read the guide under `fabraik-{{TAG}}/docs/` or ask your distributor.
Use the matching [private GitHub release page](https://github.com/zaingulel/fabraik/releases) for publication facts.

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

### Protect the branch and finish

4. Only then set up the two branch rulesets and require `test`, as
   [the `shared-files` skill](../.agents/skills/shared-files/SKILL.md) says under "What a repository needs".
   [Branch rulesets](../.agents/skills/shared-files/SKILL.md#branch-rulesets) in that skill gives both as commands.
   Use the commands. GitHub's ruleset screens ask you to confirm access with a passkey or password. Their defaults also leave out
   "Require branches to be up to date before merging", which the first command sets.
5. Turn on the repository's "Allow auto-merge" setting. Delivery outside a Herdr job queues GitHub auto-merge, and GitHub refuses that
   while the setting is off. The [deliver step](../.agents/skills/resume/references/deliver.md) names the merge it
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

With the documentation sweep on, the list also names the three format pages, and one more step follows the
auto-merge step. That step says to require the check named `sweep-scope` and create the two routines, as
[the sweep add-on](INSTALL-INIT-REFERENCE.md#the-documentation-sweep-add-on) says. The command numbers the steps
after it one higher. Where the answer is no, the sweep step and the three format pages are absent.

With markdown cards, the command leaves out the step that creates the labels, since a card holds its kind in a file.
The starter `docs/ISSUE-TRACKER.md` and the document index point to the [card manual](MARKDOWN-CARDS.md).

With a Linear team, the command prints this step in place of the step that creates the labels:

> Set up the Linear team and the key file as the "Team setup" section of `docs/LINEAR-CARDS.md` says, then run
> `node scripts/board.mjs` to check them.

The starter `docs/ISSUE-TRACKER.md` and the document index point to [the Linear manual](LINEAR-CARDS.md). Init makes no Linear
request, never asks for the key and writes none. You set up the team's states, kind labels, pull request automation
and parent setting. You also set up the Linear GitHub app on the repository and the private key file
`~/.config/fabraik/linear-api-key`. `node scripts/board.mjs` lists every mismatch it finds. A second run on a Linear
install accepts only the exact configuration this command writes for the team. It refuses a hand edit of
`LINEAR_STATES` until you move the file aside.

With Jira, the command prints this step in place of the label-creation step:

> Validate the Jira project mappings and set up the private credential file as `docs/JIRA-CARDS.md` says, then run
> `node scripts/board.mjs` to check them.

The starter issue-tracker page and document index point to [the Jira manual](JIRA-CARDS.md). Init asks only for nonsecret
configuration, makes no Jira request and creates no Jira administrative objects. Keep the classic personal API token
in the private file the manual names. Repeated init accepts the exact generated Jira profile and refuses changed
project mappings without overwriting the installation.

With Azure Boards, a step that follows [the Azure manual](AZURE-CARDS.md#setup) replaces the label-creation step.
It says to validate the existing project mappings, set up the private credential file, then run
`node scripts/board.mjs`. The starter issue-tracker page and document index point to that manual. Init asks only for
nonsecret organization, project universally unique identifier (UUID) and type/state mappings; native validation
happens at runtime. It creates no Azure resource and stores no token. Repeated init requires the exact generated
profile. Cloud card builds, direct-main documentation delivery and documentation sweep are unavailable for Azure.
Use the local pull request workflow with the manual's two standalone body lines and explicit In review and Done moves.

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

A repository installed without the gate gets it from a second run of init. That run passes the ordinary init checks first. Azure Boards has no direct documentation route, so init refuses `"directDocs": true` for a repository on Azure Boards.

1. Take a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from. Init refuses any other copy.
2. Write an answers file, as [The questions](INSTALL-INIT-REFERENCE.md#the-questions) describes, with `"directDocs": true`.
3. Give every other answer as the repository holds it: its tracker, board and documents. Where a document's fixed path holds a pointer page, answer the path that page links, so the gate excludes the document itself. Leave out each settings key you do not mean to change: a key the answers leave out takes the settings file's own value, and init compares the settings file only with the keys the answers give. Where you give one, copy it from the settings file: `runtimes`, `greptile`, `docSweep`, `herdr`, `docsSite`, `waitForOwner`, `planApproval`, `coordinator` (its runtime) or `gemini` (true where the file names the Antigravity reviewer). Where one runtime runs, leave `crossFamilyReview` out of the answers file, which refuses it there. Leave `seats` out: the answers file refuses it.
4. Run `init` with `--answers` and that file, as [The command](INSTALL-INIT-REFERENCE.md#the-command) shows. Add `--yes` where there is no terminal to confirm the settings.
5. Read any refusal in [What it refuses](INSTALL-INIT-REFERENCE.md#what-it-refuses). A carried file unlike this copy's, or a different helper at `scripts/lib/docs-route.mjs`, stops the run.
6. Merge the files the run writes through a pull request.

With no gate present, the run writes what the install is missing: here the helper, then the executable wrapper. It then prints `Local documentation gate: installed.` A copy that ends with the closing feature list also shows the gate there as installed.

The pre-push hook reads the gate from the remote's `main`. So the route works only once the gate is there, and only where GitHub permits the bypass described in [GitHub permission and local limits](INSTALL-DOC-ROUTE.md#github-permission-and-local-limits).

## Install a home repository

A home is the one private repository you run Fabraik from. Its sessions work in your projects. A project a home
coordinates needs no install of its own: the job runs on the home's workflow and the project's clone carries no Fabraik
file or git setting. [The sweep-scope check for a zero-copy product](#the-sweep-scope-check-for-a-zero-copy-product)
says how such a project gets its required `sweep-scope` check. Install the home exactly as sections 1 to 3 and
[After it runs](#after-it-runs) describe, with these differences and additions.

1. In the answers file, set `"directDocs": false`, so every home change goes through a pull request. Where the board's
   owner is an organisation, create the board first, since init creates boards only for personal accounts.
2. After the install merges, add the file `home-projects.json` to the home's `.agents` folder. It holds one entry per project: its clone path, its
   GitHub repository, its board, its `repositoryId` and its `cardKinds`. Clone each project to `projects/<name>` under the home, with
   `<name>` made only of letters, digits, `.`, `_` and `-`. Run `node scripts/coordinator.mjs check-enrollment --project
   <name>`, which prints the `repositoryId` to record and, on its `Card kinds` check, the `cardKinds` to record: `labels` for the five card kinds and, for an organisation project using native issue types, `types`. [The `shared-files` skill](../.agents/skills/shared-files/SKILL.md) gives the
   format in its paragraph beginning "A home, the repository whose operating root". An entry marked
   `"coordinated": true` has its jobs started and followed by the one coordinator that runs from the home. The project
   needs no coordinator of its own. Mark one project at a time, once the conditions in
   [the Herdr coordinator reference](../.agents/skills/resume/references/herdr-home.md)
   hold.
3. Set the seat models in the home's settings file under `seats`. They apply to every project the home's sessions work
   in. A project's own `seats` key then applies only to a session started in that project. Then run `node scripts/factory-sync.mjs --render`. Commit the settings file, the seat files it rewrites and `.agents/factory-manifest.json` together, as [the `shared-files` skill](../.agents/skills/shared-files/SKILL.md) says under "Repository settings and requirements".
4. Add a client-facts page named `CLIENTS.md` to the home's `docs` folder and index it in that folder's `README.md`. Give each client one section. A session reads it
   only when a job needs it. Everyone who can read the home can read it, so it never holds passwords, keys or account
   numbers.
5. Add the entries `projects/` and `worktrees/` to `.gitignore`. Create the untracked `settings.local.json` in the home's
   `.claude` folder, with `permissions.additionalDirectories` naming `projects/` and `worktrees/`, and with
   `disableSkillShellExecution` set to `true`.
6. After those changes merge, start one fresh session per runtime at the home root. Confirm that its hooks are trusted
   and loaded, as [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) says.

A project job under a home starts as [the home job reference](../.agents/skills/resume/references/home-job.md) says.

### The sweep-scope check for a zero-copy product

A zero-copy product carries no Fabraik file. It gets the required `sweep-scope` check from Fabraik's central workflow
instead, through an organisation ruleset, so you add no sweep file and no status-check step to the product.

Before you enrol a product, merge its own `docs/DOC-SWEEP.md`, holding the scope table [Scope](DOC-SWEEP.md#scope)
describes, into its default branch. The check reads that table at each pull request's base, so a sweep pull request
against a branch without it fails.

To enrol products, an organisation on GitHub Team or Enterprise adds one organisation ruleset:

1. Target the zero-copy products and their default branch, set its enforcement status to Active,
   and add no bypass actor.
2. Add the rule "Require workflows to pass before merging".
3. Name `merzalimited/fabraik` as the source repository, `.github/workflows/sweep-scope-product.yml` as the path and
   `main` as the ref.

This rule replaces requiring a `sweep-scope` status check. The rule names the source, so a candidate's own workflow
cannot stand in for it.

The check judges a pull request from a `docs-sweep/` or `docs-triage/` branch against the product's own scope table in
`docs/DOC-SWEEP.md`, read at the pull request's base. Every other pull request skips the job without a runner, and
GitHub reports the check as passing. A merge group reports a skipped run, so it does not judge a queued candidate
again.

These limits apply:

- Change the product's `docs/DOC-SWEEP.md` only through the product's own reviewed pull request. The check does not
  judge an ordinary branch, so the reviewer of a policy change there is the control.
- A pull request from a fork with a sweep-prefixed branch fails closed unless its head commit is already on a branch or
  tag of the product, because the check fetches only the product's own branches and tags.
- The sweep and triage routines run the full-copy script `scripts/sweep-scope-check.mjs` locally, so a zero-copy
  product gets the hosted check but cannot run those routines.
- A product outside a GitHub Team or Enterprise organisation, or in another organisation than the source, has no
  proven central route.

### Optional: add a Home Chief

A home can run an optional Chief: an advisor in its own Herdr tab at the home's root that explains waiting decisions
and pushes back, while the Coordinator keeps running jobs. It adds no script, setting, seat or `AGENTS.md` line, and a
home without it is unaffected. [Add a Home Chief advisor](INSTALL-HOME-CHIEF.md) gives the steps and a starter
charter.

## Next steps

- [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) starts each runtime with the settings the hooks need.
- [Complete the project documents](INSTALL-SETUP.md) fills the starter pages init's last step names.
- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
