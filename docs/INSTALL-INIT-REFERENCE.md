---
description: "`node scripts/fabraik.mjs init` installs the shared workflow into one repository and writes the files that belong to the project."
---

# Init command reference

`node scripts/fabraik.mjs init` installs the shared workflow into one repository and writes the files that belong to
the project.

```sh title="Terminal"
node "../fabraik-{{TAG}}/scripts/fabraik.mjs" init --target "."
```

Replace `{{TAG}}` with the release tag. Run the command from the target repository's root, with the distribution
beside it as [Install the workflow](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) sets up. It asks
[the questions](#the-questions) at the terminal and exits 0 when it writes something. [Exit codes](#exit-codes) lists
every result.

| Entry | What it gives |
|---|---|
| [The command](#the-command) | Options, defaults and the fixed order of work |
| [Set up a Home](#set-up-a-home) | `init --home`: the lock, the cache, the commit, its refusals and rerun; and [`update` in a Home](#update-a-home) |
| [Home lock modes](#home-lock-modes) | Which workflow sources the lock accepts and which commands require a release |
| [Workflow bundles](#workflow-bundles) | Committed inputs, private storage, verification and retention |
| [Run a verified command](#run-a-verified-command) | Launch from Home, pin a Git workflow offline and resume tracking |
| [The questions](#the-questions) | Each question, its answers-file key, whether it is required, accepted values and where the answer is recorded |
| [The settings summary and confirmation](#the-settings-summary-and-confirmation) | What init shows before it writes, how `--yes` and a terminal confirm, and how to run it from a script |
| [What it writes](#what-it-writes) | The shared files, the carried files and the files that belong to the project |
| [Codex compaction configuration](#codex-compaction-configuration) | The two Codex settings init and update merge, and how the merge treats an existing file |
| [Documentation lint ownership and delivery](#documentation-lint-ownership-and-delivery) | Which lint files are shared, which belong to the project, and how an update treats them |
| [Board configuration format](#board-configuration-format) | The rules an existing `scripts/lib/board-config.mjs` must meet |
| [What it keeps](#what-it-keeps) | The notice for each kept file |
| [What it refuses](#what-it-refuses) | Each refusal and its way out |
| [The closing feature list](#the-closing-feature-list) | Each optional feature's state and how to turn it on, then the gate and any warning |
| [Exit codes](#exit-codes) | Each exit code and its meaning |

The command asks questions, or reads the answers from a file. It checks the repository and the GitHub Project board
without writing anything. It then writes the shared files and the files that belong to the project, and turns the git
hooks on. For files already present, it keeps differing bytes or refuses the run, except for the merges in
[What it writes](#what-it-writes).

The install pages own `init` and the other install commands, their questions and the
[named-release protocol](INSTALL-RELEASE-REFERENCE.md). [Guided setup](INSTALL-SETUP.md) fills the project documents,
[`check`](INSTALL-CHECK.md) shows what needs attention, and [`update {{TAG}}`](INSTALL-UPDATE.md) moves an installed copy
to a named release.
[`herdr {{TAG}}`](INSTALL-QUEUE-PANEL.md) installs the Herdr add-on's queue panel on a machine. The `herdr-setup` and `herdr-check` commands set up and check a
machine's panel entry and coordinator for one repository. For an existing install,
go directly to [checking](INSTALL-CHECK.md) or [updating](INSTALL-UPDATE.md). Shared files reach an installed copy only
through `init` or an update to a named release. [AGENTS.md](../AGENTS.md) holds the rules init
installs, and [the repository profile](../.agents/REPOSITORY.md#product) holds the product boundary.

## The command

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" init [--target "{{TARGET}}"] [--answers "{{ANSWERS_FILE}}"] [--yes]
```

Replace `{{FABRAIK_DISTRIBUTION}}` with the path of the Fabraik distribution. The options table describes `{{TARGET}}`
and `{{ANSWERS_FILE}}`.

| Option | Value | Required | Default |
|---|---|---|---|
| `--target {{TARGET}}` | The repository to install into | No | The current directory |
| `--answers {{ANSWERS_FILE}}` | An answers file, as [The questions](#the-questions) describes | No | None: the command asks the questions at the terminal. With no terminal and no answers file, it exits 2 without asking |
| `--yes` | Confirms the settings init shows, in place of a terminal's yes. `init --home` and any other command refuse it as a usage error | No | None: a run with a terminal asks for the confirmation, and a run with neither a terminal nor `--yes` writes nothing and exits 1 |

`init` works in a fixed order. It first checks the arguments. Unknown or repeated options, extra arguments,
or no answers file where standard input is no terminal are usage errors. It reports them before it looks at the
target. It then checks the target: it must be the root of a git work tree, and not the copy the command installs
from.

The command then proves its own copy. Every file the manifest lists must hold the bytes the manifest records, and the
command refuses a damaged copy before any question. It then reads the answers and checks the target by reading only.
After those two target checks, it reports its refusals as [What it refuses](#what-it-refuses) says. A copy at a release
tag is then proven on every run, whether the target is fresh or already installed. The copy
must load as that published release from the canonical repository. Loading needs the GitHub command line, `gh`,
installed and signed in. It verifies the attestation of the release and of its asset `fabraik-release.json`. The
downloads themselves stay anonymous for a public release. The release's manifest entries must equal the copy's, and the
commit the tag names must be the commit the release attests. Init then reads every file it installs from that commit
with replacement objects turned off, never from the work tree. Only a fresh install, where the target holds no manifest,
records the release. A failed proof refuses with nothing written. Sign in to `gh` and retry once read access to
the canonical releases works, or install from a fresh copy. Init makes the reads its closing steps need before it creates a
board or writes a file, so a failed read refuses with nothing written. It then shows the settings it records and asks for
[the confirmation](#the-settings-summary-and-confirmation), and only then checks or creates the board, writes as
[What it writes](#what-it-writes) says, and last requires the installed manifest check to find nothing. Before the
write, the command loads no file of the target as code and invokes none of its hooks. Git reads the target's own
configuration as any git command does, a program that configuration names included.

On Windows, the fallback for folder identity on a random-access memory (RAM) disk uses system Windows PowerShell to
compare the directories. Before it asks questions, it writes compiler files into a temporary directory it owns. It
removes the directory during normal cleanup. If it cannot verify identity, it refuses with this message:

`Directory identity could not be verified, so nothing was installed. Check that the source and target folders exist and are accessible and that Windows PowerShell is available, then run again.`

If cleanup fails, it reports this message:

`The temporary directory "<path>" could not be removed after checking directory identity, so nothing was installed. Remove that directory when no check is running, then run again.`

### Set up a Home

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" init --home "{{TAG}}" [--target "{{TARGET}}"]
```

`init --home` sets up a Home with a [release lock](#home-lock-modes) and a read-only release cache on the machine.
It takes a numbered release tag `{{TAG}}`, asks no questions and refuses `--answers`, `--yes` and `--from` as usage errors.
`--target` defaults to the current directory and must be the top folder of a git work tree.
Where `.agents/factory-manifest.json` is present the repository holds an installed workflow,
and the command refuses it. Setup alone does not start jobs or build a [workflow bundle](#workflow-bundles).

The command proves the release as an install does: `gh` must be installed and signed in, and the release and its asset
`fabraik-release.json` must verify against the canonical repository the distribution's manifest names. Git 2.45 or
later is needed too, to read the Home without fetching. A failed proof refuses with nothing written.

#### The files and the commit

The command writes each missing file in the `.agents` folder and keeps the files already there.

| File | Holds |
|---|---|
| `home-projects.json` | `{"projects":[]}` |
| `factory-settings.json` | `{ "version": 1, "seats": {} }`, the policy a Home's seat overrides go in |
| `lane-policy.json` | The Home lane policy, with no direct routes and the document locations for enrolled projects under `products.default` |
| `fabraik-lock.json` | A version 1 release lock |

The lock is written last. Each file is staged inside the repository's git folder and published by hard link, so a
killed run leaves no partial file in the work tree.

The command then commits whichever of these files `HEAD` does not already track, with the message
`Lock Fabraik Home to <tag>`. The commit covers only these paths. Other staged changes stay staged and out of
the commit. Git commits each of those paths from its work-tree version, so a staged version of one
of them is replaced by that work-tree copy. It uses the repository's own Git identity, which
the command checks before writing if a commit is needed. When `HEAD` already tracks all four files, a fresh
clone can rebuild its cache without a Git identity. For the commit, Git's hooks folder is
pointed at an empty folder, so no hook file in the repository's hooks folder runs. A hook configured with
`hook.<name>.command` in Git's configuration still runs, as it does for any commit in that repository. Without an
identity where a commit is needed, the command refuses with
`no Git identity for the Home commit; set user.name and user.email in the Home repository`.

#### Home lock modes

Do not switch a live Home to Git mode. Job evidence reads the lock on the Home's fetched
`origin/main` and uses its asset digest to find `scripts/lane.mjs` in [the release cache](#the-cache).
A Git lock has no digest, so lane checks reject it even with a verified bundle on disk.

The lock in `<home>/.agents/fabraik-lock.json` holds one UTF-8 JSON object of at most 4096 bytes. Version 1
accepts exactly the seven release fields below. Version 2 also accepts `mode`, which defaults to `release`.
A release update keeps the lock version. Release locks of either version require the same
[release and asset attestations](INSTALL-RELEASE-REFERENCE.md#the-release). A failed proof stops the operation
without switching to Git.

| Field | Accepted value |
|---|---|
| `version` | `1` or `2` |
| `mode` | Version 2 only. Omit or use `"release"` for a release lock. Use `"git"` only in the separate shape below |
| `canonical` | For a release, `merzalimited/fabraik` or `zaingulel/fabraik` |
| `tag` | A numbered release tag |
| `commit` | The attested commit, 40 lowercase hexadecimal digits |
| `id` | The release identifier, a positive safe integer |
| `assetId` | The identifier of `fabraik-release.json`, a positive safe integer |
| `digest` | The asset digest, `sha256:` followed by 64 lowercase hexadecimal digits |

The [bundle materializer](#workflow-bundles) and [launcher](#run-a-verified-command) also accept this exact Git
lock. The lock accepts no other repository, branch, commit, release fields or extra keys.

```json title="Git lock for workflow bundles"
{"version":2,"mode":"git","canonical":"merzalimited/fabraik"}
```

With a Git lock, `init --home`, Home `update`, [Home `check`](INSTALL-CHECK.md#check-a-home) and
`docs preview` using that Home refuse with exit 1 before loading a release. Standalone installations still use
their installed manifest.

#### The cache

The release's files are also written under one folder per release, keyed by the lock's digest with the colon changed to
a hyphen, as `sha256-<64 hex digits>`. The folder holds exactly the release's files at their manifest paths. It sits in
`fabraik/releases` under the cache base of the platform:

| Platform | Cache base |
|---|---|
| Windows | `%LOCALAPPDATA%` |
| macOS | `~/Library/Caches` |
| Other | `$XDG_CACHE_HOME`, or `~/.cache` where it is unset |

A base that is not an absolute path is refused, and so is a Windows machine with no `LOCALAPPDATA`. A link or file at
`fabraik` or `fabraik/releases`, a Windows junction included, is refused, naming the path to replace with a real folder.
Remove nothing through a link there: a removal acts on the folder the link points to. The base itself is the user's
own folder.

The folder is built beside its final name, verified, and then renamed into place, so it never appears half built. A
folder already there that verifies is reused. One that does not verify refuses the run with its first difference and
tells you to make it writable, remove it and run again. On macOS, Linux and other POSIX systems an empty folder at the
final name is replaced by the built one, since it holds nothing.

On macOS, Linux and other POSIX systems, a file is mode `0444`, or `0555` where its manifest entry is executable, and
every folder, the top one included, is `0555`. On Windows a file is read-only. Two limits apply on Windows: a folder
cannot be made read-only, and there is no executable bit, so neither is judged there.

Read-only protection only catches accidents. Integrity rests on [`check`](INSTALL-CHECK.md#check-a-home) verifying the lock
and the cache against the attested release.

#### Refusals and rerun

A refusal prints `init --home: refused (<cause>); nothing was written to the Home.` and exits 1. The causes are:

- The target is not the top folder of a git work tree.
- The Home holds `.agents/factory-manifest.json`.
- The lock selects [Git mode](#home-lock-modes), is invalid, differs from the attested release, or names another tag. The message for the last reads
  `the Home is locked to <tag>; init does not change a Home's lock`.
- A file `HEAD` tracks is missing from the work tree:
  `<path> is tracked at HEAD but missing; restore it from Git history`.
- The lock differs from the lock committed at `HEAD`:
  `lock differs from the lock committed at HEAD; restore .agents/fabraik-lock.json from Git history`.
- The lock committed at `HEAD` is a link, a folder or another entry that is not a regular file:
  `the lock committed at HEAD is not a regular file; commit .agents/fabraik-lock.json as a regular file`.
- Git is older than 2.45, so it cannot read without fetching: `Git 2.45 or later is needed to read a Home without fetching`.
- Git cannot be run, or its probe is ended by a signal: `Git could not be run (<cause>)`.
- The Home's current branch's ref names no commit, with or without a lock: `HEAD does not resolve to a commit`.
- `HEAD` names a ref that is not a branch, such as a tag, where init has a file to commit: `HEAD names <ref>, not a branch; check out a branch`. A cache-only run proceeds on such a `HEAD`, since it moves no ref.
- The project list or the settings file is a link, is not a regular file, or does not parse.
- The lane engine rejects the existing Home policy.
- A commit is needed and there is no Git identity.
- The cache folder is a link: `the cache folder <folder> is a link; remove the link itself, removing nothing through it, and run again`.
- The release cannot be proven, its cache cannot be published, or the staging folder cannot be made in the git folder.

The command is safe to run again, and a rerun adopts whatever an interrupted run left:

- Files already present, including one another run publishes while this one runs, are judged and kept, never
  rewritten, before anything is committed. A file edited by hand after that judgement and before the commit is
  committed as it stands, a known limit; check judges the lock afterwards. A lock must match the release, so a rerun
  after a partial run completes it.
- Files written but not committed are committed.
- A cache folder that is missing is rebuilt, and the run exits 0.

The command exits 3 if all four files are committed, the lock matches the release and the cache verifies.
If only the cache folder was missing, the rerun rebuilds it and exits 0.

| Exit | Meaning |
|---|---|
| 0 | Something was published, committed or rebuilt: `init --home: the Home is locked to <tag> (<digest>), cache <folder> <built or verified>, commit <commit>` |
| 1 | Refused; nothing was written to the Home |
| 2 | Usage error: an unknown option, `--answers`, `--yes`, `--from`, or no valid release tag |
| 3 | Already set up: `already set up: nothing written; the Home is locked to <tag> (<digest>), cache <folder> verified, commit <commit>` |
| 4 | Incomplete |

Exit 4 has five causes, each with a message that names the next step:

- A file was written and a later one failed: `init --home: incomplete: <files> written but the Home is not set up (<cause>); run fabraik init --home <tag> again`.
- The files are written but the commit failed: `init --home: incomplete: the Home files are written but not committed (<cause>); run fabraik init --home <tag> again`.
- The lock committed at `HEAD` or the one in the checkout is not the verified lock, as a Git filter or hook can make it: `init --home: incomplete: the lock committed at HEAD or the one in the checkout is not the lock this run verified; find what changed it before you rely on this Home`.
- The lock committed at `HEAD` cannot be read: `init --home: incomplete: the lock committed at HEAD could not be read (<cause>); run fabraik check to judge it`.
- The staging folder could not be removed: `init --home: incomplete: the staging folder <folder> could not be removed (<cause>); remove it`.

When the staging folder cannot be removed after a refusal or another failure, its line follows that failure's line and
the run exits 4.

#### Check a Home

[`check`](INSTALL-CHECK.md#check-a-home) verifies a release lock and its cache against the attested release.

#### Update a Home

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" update [{{TAG}}] [--target "{{TARGET}}"]
```

In [release mode](#home-lock-modes), `update` moves the Home lock to another release. `{{TAG}}` is optional here, and `--from` and `--answers` are usage
errors. Outside a Home, `update` still needs a tag. The lock's `canonical` repository is the authority for every release
read.

The command works in this order. A step before step 5 that fails leaves the lock unchanged; once step 5 has moved the
branch, a failure exits 4 and says what to do.

1. It requires a branch, a Git identity and no installed manifest. The lock committed at `HEAD`, its staged entry and the
   lock in the checkout must agree.
2. It verifies the active release: its lock and its cache folder. A damaged selection refuses the update.
3. It verifies the target release as an install does and prints its decisions as `decision:` lines. It then builds its
   cache folder, or reuses one that verifies, and checks the Home's seat overrides against it. A cache folder is never
   altered or removed, so every earlier release stays resolvable.
4. It decides the hold, below.
5. It commits the new lock alone, as a child of the commit it started from, and moves the branch only if the branch is
   still at that commit. No hook runs, and no product repository gets a commit.
6. It brings the staged entry and the lock in the checkout to the new lock, then checks them against the commit.

After exit 0 it prints the `adopt:` lines of each release it crossed, as
[What you can adopt](INSTALL-UPDATE.md#what-you-can-adopt) describes, once no delivery lock is held. A release list it
cannot read prints `adopt: unavailable` and leaves the exit at 0. A held update prints the decisions and no `adopt:`
line, an update already at the target prints neither, and a rollback prints `adopt: unavailable` with the older
release's own lines. After exit 4 with the branch moved, read the release notes instead.

Without a tag, the update takes the newest release by publication time, with the release identifier breaking ties.
Prereleases that are eligible count, and the version number is not compared. The command prints
`update: no tag given; newest release by publish time is <tag>`. After a rollback, a tagless update moves the Home
forward again.

| Exit | Meaning |
|---|---|
| 0 | Activated: `update: the Home is locked to <tag> (<digest>), cache <folder> <built or verified>, commit <commit>` |
| 1 | Refused with the lock unchanged. That includes a competing activation that moved the branch first |
| 2 | Usage error, such as a tag that is not a numbered release tag |
| 3 | Already at the target: `update: already at <tag>; nothing written, the lock is unchanged.` |
| 4 | Incomplete, or the hold could not be decided |
| 7 | Held: `update: held (<cause>); the lock is unchanged and <tag>'s cache is staged at <folder>; update again once it drains.` |

##### The hold

The hold applies when the active and target releases differ in the bytes of the delivery-lane contract or of the Home
coordinator contract, a file's presence included. Each contract is judged alone. An update that changes neither is not
held.

For each coordinated project enrolled in the list committed at `HEAD`, a live or retained job holds the update with exit
7. On Linux and Windows the update also takes every such project's delivery locks and holds them through the write:

- A readiness or watcher record of a delivery holds the update with exit 7.
- A receipt holds it only when the delivery-lane contract changes.
- A delivery lock another run holds exits 4, with a message to finish the current delivery.

A held update has staged the target's cache folder, so the update that follows finds it. Where the locks are
unavailable, on macOS and with an installed coordinator, the records are read again just before the write and no lock
excludes a delivery that starts after. Finish or pause deliveries before updating there. No job start waits for an
update, so pause job starts before an update that changes either contract, as step 1 of
[Drain the delivery lane](INSTALL-UPDATE.md#drain-the-delivery-lane) says. If a read cannot be made, such as an
unreadable Herdr reply or a committed project list that does not parse, the update exits 4 with the lock unchanged.

The hold does not compare the other files a running job shares with the Home. Before an update that changes one,
follow step 5 of [Run the update](INSTALL-UPDATE.md#run-the-update).

##### Repair and rollback

When the lock committed at `HEAD`, its staged entry and the lock in the checkout disagree, the update refuses before the
write (exit 1) or reports the state after it (exit 4).

If the refusal names `working-tree-encoding`, follow the printed steps to clear it for the lock before you
restore and retry. For other mismatches, the update prints:

```text title="Output"
wait for any running `fabraik update` to finish; review the lock with `git diff --cached` and `git diff`, saving any edit you mean to keep; then run `git restore --staged --worktree -- .agents/fabraik-lock.json`. A leftover .agents/.fabraik-lock.json.update-* file is safe to delete once no update runs
```

Do not run the restore while another update runs, and save a deliberate edit of the lock first, because the restore
discards it. The command writes the new lock to a `.agents/.fabraik-lock.json.update-*` file and renames it over the
lock, so a killed run can leave that file behind. A failure of the write, a Windows file in use included, exits 4 with
its cause and is not retried.

Roll back only with `fabraik update <older tag>`, which verifies and holds the same way. A rollback that changes a
contract is held while a job or delivery remains. Moving the lock outside the command, with `git revert`, `reset`,
`merge` or `pull`, bypasses these checks, and is a known limit until each job records the release it started on.

#### Workflow bundles

The distribution's [bundle materializer](../scripts/lib/workflow-bundle.mjs) combines verified workflow files
with committed Home configuration. It runs separately from installation, the release cache and
[live job snapshots](INSTALL-RUNTIME-TRUST.md#confirm-trust-and-hooks). Publishing a bundle leaves job pins alone.

In either [lock mode](#home-lock-modes), `materializeWorkflowBundle` requires Git 2.45 or later and the root of a
clean Home checkout on `main` at the same commit as its fetched `origin/main`. It reads the lock and inputs from
that commit with replacement objects and lazy fetching disabled. In addition to the lock, the Home must
supply all the required inputs below as regular Git files. Setup creates only the first three in `.agents`.

| Location | Inputs |
|---|---|
| `.agents` | `factory-settings.json`, `home-projects.json`, non-executable `lane-policy.json` and `REPOSITORY.md` |
| Home root | `GLOSSARY.md` and `AGENTS.md` with its shared region markers in place |
| `scripts/lib` | `board-config.mjs` and, if present, the Home's own `doc-lint.mjs` outside the shared manifest |
| `docs` | `README.md`, `CODING-STANDARDS.md`, `TESTING-STRATEGY.md`, `DESIGN-SYSTEM.md`, `ISSUE-TRACKER.md` and `HOME-COORDINATOR.md` |

Release mode verifies the attested release against every release field, even on reuse. Git mode fetches only
`refs/heads/main` into `refs/remotes/origin/main` from `https://github.com/merzalimited/fabraik.git` in a fresh,
bare repository outside product worktrees. The anonymous fetch uses no inherited Git settings, templates,
redirects, prompts, tags or submodules. Git checks incoming objects and runs `fsck --full --strict`. The ref must
point directly to a commit. The materializer checks blob identities, sizes and modes, manifest ownership, empty
canonical seat defaults and each fingerprint, including the shared region of `AGENTS.md`.

The bundle uses installed paths. It combines the verified shared region with the Home's manual and renders
seat overrides from Home settings in memory, recording the replaced defaults in the bundle manifest.
The Home root keeps its Codex configuration. The bundle omits `.codex/hooks.json` from both files and manifest.

##### Run a verified command

Run the launcher from the physical root of the Home checkout. Replace `{{FABRAIK_DISTRIBUTION}}` with the
absolute path to the complete [fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) outside
Home. Keep that checkout unchanged so a broken update cannot replace the launcher or its imports.
Replace `{{COMMAND}}` with the name of a top-level script in the verified workflow manifest, without `.mjs`.

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/fabraik-run.mjs" run scripts/{{COMMAND}}.mjs
```

Append the script's arguments after its path. The launcher verifies the selected bundle, building it if absent,
and runs the exact listed path from that folder. It keeps Home as the working directory and passes through
arguments, standard streams, exit status and signal termination. A Home wrapper must invoke the distribution's
launcher in place and preserve those behaviours. A script that finds Home from its own file path sees the
bundle instead. Such scripts need separate root handling before use with the launcher.

| Launcher exit before dispatch | Meaning |
|---|---|
| 0 | `pin` or `resume` succeeded |
| 1 | The launcher reports the cause, including an invalid path, unlisted command, refused pin or failed verification |
| 2 | The launcher prints usage for an unknown action, missing operand or extra arguments to `pin` or `resume` |

Without a pin, `run` requires the [clean Home and committed inputs](#workflow-bundles) above. A release lock
requires the full attested release check on every run and refuses a Git pin. With a Git lock, each unpinned
run fetches Fabraik's `main`. The launcher records its tip after Git checks the objects and before testing the
candidate. A failed candidate can therefore be the checked tip even though it never became the current bundle.

##### Roll back a Git workflow

Use one of these commands from the same Home root. Keep a [release lock for live jobs](#home-lock-modes).

| Command | Effect |
|---|---|
| `node "{{FABRAIK_DISTRIBUTION}}/fabraik-run.mjs" pin previous` | Searches publication order newest first for an available verified bundle whose commit is a proper ancestor of the checked Fabraik tip. If B worked and its successor C failed the smoke check, this can select B again |
| `node "{{FABRAIK_DISTRIBUTION}}/fabraik-run.mjs" pin {{COMMIT}}` | Selects a specific proper ancestor. Supply the full commit identifier, 40 lowercase hexadecimal digits. The tip itself, abbreviations, tags and unrelated commits fail |
| `node "{{FABRAIK_DISTRIBUTION}}/fabraik-run.mjs" resume` | Clears the pin locally without fetching or reading the Home lock or inputs. The next unpinned Git run fetches Fabraik's `main` again |

A successful pin prints the full commit and holds it across restarts until you change or clear it. Pinning and
each pinned run check ancestry and read the lock and inputs from the Home's local `refs/remotes/origin/main`.
They ignore the checked-out branch, local commits ahead of that ref and working changes. A change to the
reviewed Home inputs can produce a new bundle for the pinned workflow. Rollback needs no Home commit or push
and leaves running commands on their original bundles.

Offline selection needs the reviewed Home objects, the checked Fabraik tip and the retained Git objects to
prove ancestry and build or verify the selected bundle. A bundle folder alone cannot prove ancestry.
`pin previous` also needs an eligible publication still on disk. The command you launch may itself need
a connection. See
[verification and recovery](INSTALL-CHECK.md#workflow-bundle-verification) if selection fails.

A fresh local process or noninteractive remote command entering the same Home on the same machine with the
same user configuration and state directories reads the pin without session state. A command preparing remote
work runs from the selected folder and can read the full commit from its `bundle.json`. The launcher does
not carry that selection to a separate worker or rebuild the bundle on another machine.

##### Bundle identity and storage

The private store is `fabraik-lead/bundles/<sha256 of physical Home path>/` under `XDG_STATE_HOME`
(default `~/.local/state`). The launcher, materializer and collector share `bundle.lock` there.

| Entry | Meaning |
|---|---|
| `<first 12 hex digits of canonical commit>-<configHash>/` | Read-only bundle directory. The full SHA-256 configuration hash covers the JSON array of Home inputs sorted by path, each with its path, Git mode and blob identifier. For `AGENTS.md` the identifier covers the copy with the shared region emptied and both markers kept |
| `bundle.json` inside each bundle | Full canonical commit, configuration hash, exact input records and a payload inventory with paths, modes and SHA-256 hashes. It records neither a Home commit nor a timestamp |
| `verified.json` beside the bundles | The current key and publication order, with the hash of each bundle's metadata |

The launcher uses the same physical Home path hash for two other private locations on this machine.

| Location | Contents |
|---|---|
| `fabraik/<hash>/pin` under `XDG_CONFIG_HOME` (default `~/.config`) | Full pinned commit or an empty file after `resume`. The launcher replaces the file atomically with mode `0600` on Unix |
| `fabraik-lead/workflow-git/<hash>/` under `XDG_STATE_HOME` | `tip` holds the last checked Fabraik commit. `objects/` retains Git objects for offline verification and incremental fetches. These use disk space outside bundle collection |

A committed change confined to `wiki/` or `sources/` leaves the key unchanged for the same workflow commit.
See [verification and recovery](INSTALL-CHECK.md#workflow-bundle-verification) before handling a damaged store.

##### Bundle retention

Collection does not run automatically. `collectWorkflowBundles` calls a trusted `readReferences` function under
the store lock for a complete inventory. Each of `live`, `parked`, `resumable`, `unresolved` (launches) and `rollback` (pins) must be an array
of exact bundle keys. Supply an empty array only for a known empty category. A Home commit alone cannot identify
a bundle. A missing reader or malformed inventory stops collection before deletion.

The collector keeps every referenced bundle, the current bundle and the five most recent distinct verified
publications in ledger order. Reusing a bundle does not change its publication order. It rechecks each publication
against the ledger, reports damaged or unrecorded entries and leaves them in place.

For each verified bundle it can remove, the collector first writes the ledger without that entry. It then moves
the folder to a `.collect-*` directory and deletes the staged files. An interruption before the move can leave
an unrecorded folder under its original key. An interruption after the move can leave the `.collect-*` directory
for inspection.

## The questions

An answers file is one JavaScript Object Notation (JSON) object with these keys. The terminal asks the same questions
in the order shown. The command refuses a key that is not listed.

| Question | Key | Required | Accepted values | Where the answer is recorded |
|---|---|---|---|---|
| Which do you have? Claude (Claude Code), Codex and Gemini (through Antigravity): type the ones you use from claude, codex and gemini, separated by commas. Gemini runs through the agy command | `runtimes` | No where the target holds a settings file or `claude` or `codex` is on this machine's PATH; otherwise yes | An array naming `claude`, `codex` or both, each once. Left out, it takes the runtimes a settings file the target already holds names, else those found on this machine's PATH, and a file that leaves it out with no settings file held and neither found refuses with `answers.json: runtimes: is required, because neither claude nor codex was found on this machine's PATH`. At the terminal: names from `claude`, `codex` and `gemini` separated by commas, and Enter takes the ones found. The question lists them as `On this machine's PATH: <names>; that only suggests.` and ends `(Enter for <names>)` where they include `claude` or `codex`. Where only `gemini` is found, or `nothing found`, it offers no Enter default. Where `antigravity` is on PATH without `agy`, it says gemini is not suggested, since the Gemini routes run `agy`. On Windows it says Gemini does no reviews, because Antigravity's terminal sandboxing cannot be verified there. A reply with a name outside the three, or with neither `claude` nor `codex`, is asked again with its cause in front | `runtimes` in `.agents/factory-settings.json`; it decides which shared files init writes |
| Asked with the runtimes: whether Gemini is one of the tools you have | `gemini` | No | `true` or `false`. Left out, it is `true` where `agy` is on this machine's PATH, else `false`, unless a settings file is held, as the paragraph after this table says. At the terminal: the reply to the question above | No settings key of its own. Gemini reviews only where Claude and Codex check each other's work, so `"supplementalReviewer": {"runtime": "antigravity"}` is written only where `gemini`, both runtimes and `crossFamilyReview` are all true. Otherwise no Gemini review is recorded, and the Herdr question and the summary say so; Gemini stays available to run the Herdr coordinator |
| Authorize cross-family review? Asked only after both Claude and Codex | `crossFamilyReview` | No; refused where `runtimes` names one | `true` or `false`; `true` when omitted where `runtimes` names both. At the terminal: `yes` or `no`, Enter for `yes`, to a question that says what the other model family's provider receives and that the answer is no push authorisation or other approval. Where gemini was chosen, it adds `A review Gemini runs sends the code it reads, the diff, the plan and the card with its comments to Google's Antigravity.` | `"crossFamilyReview": true` in `.agents/factory-settings.json`, written only for `true`; `false` records nothing, and each job then asks before its first cross-family review |
| Who does each job: the recommended setup gives each job its own seat, a role whose model and effort the workflow ships and retunes with each release. Planning and reviewing run on the strongest models, building on a model sized to the work, and exploring and testing on a fast one. Where Claude and Codex are both present, reviews go to the other family. You can change who does each job later in Settings. Herdr is highly recommended: it gives you a coordinator that picks up Ready cards and runs several jobs side by side, and a queue panel showing what needs you, what is running and what is next. Use Herdr? | `herdr` | No | Boolean: `true` when omitted, or `false`. At the terminal: `yes` or `no`, Enter for `yes`. The question adds whether Herdr is on this machine's PATH, and where it is not, that each machine installs it through the `herdr-setup` skill. Where gemini is chosen and one runtime runs or cross-family review is declined, it first says that this install records no Gemini review. | `herdr` in `.agents/factory-settings.json`, always written; `true` writes the queue panel under `.agents/herdr/`, the queue reader, the coordinator and its cap lock, the weekly local retro, the `herdr-setup` skill with its `.claude/skills/` copy, and their tests, which each machine then follows once, running `herdr-setup` and `herdr-check` |
| Which runtime should run the Herdr coordinator? Asked only with Herdr | `coordinator` | No | A runtime name: one of `runtimes`, or `antigravity` where `gemini` is `true`; `claude` when omitted where Claude runs, else `codex`. At the terminal: Enter takes that default. The question says that `antigravity` runs the coordinator in Google's Antigravity, which then receives the coordinator's conversation. Refused where `herdr` is `false` (`coordinator: is refused where herdr is false`), and refused outside the allowed names, an object included (`coordinator: must be claude or codex, or antigravity where gemini is true`, naming the runtimes of the file) | `"coordinator": {"runtime": "<runtime>"}` in `.agents/factory-settings.json`, written only with Herdr. Init sets only the runtime; a held file's `model` and `effort` are kept |
| When should finished work wait for your yes? always: every finished card waits; on-screen: a card waits when its change shows on screen, and merges on its evidence otherwise; never: a card merges on its evidence, recorded as when-needed | `waitForOwner` | No | `always`, `on-screen` or `when-needed`; `on-screen` when omitted. At the terminal: `always`, `on-screen` or `never`, Enter for `on-screen`; `never` records `when-needed`. The question says that in every choice a card still waits when one of the risky-case wait reasons holds, and that a Herdr job for a Ready card does not follow the setting: it merges on its evidence unless its card carries the `show-me-first` marker. Any other value is refused: `answers.json: waitForOwner: must be always or on-screen or when-needed; found "sometimes"` | `waitForOwner` in `.agents/factory-settings.json`, always written |
| Approve each plan before anything is built? | `planApproval` | No | `true` or `false`; `false` when omitted. At the terminal: `yes` or `no`, Enter for `no` | `planApproval` in `.agents/factory-settings.json`, always written |
| GitHub login that owns the board | `board.owner` | Yes | 1 to 39 letters, digits or hyphens, with no hyphen first, last or doubled | `scripts/lib/board-config.mjs` |
| Is it a personal account or an organisation? | `board.ownerType` | Yes | `user` or `organization`. At the terminal: `personal`, `organisation` or `organization` | `scripts/lib/board-config.mjs`; it chooses how init asks GitHub about the board |
| The name of this repository on GitHub | `board.repository` | Yes | 1 to 100 letters, digits, dots, hyphens or underscores, and neither `.` nor `..` | `scripts/lib/board-config.mjs`; it also heads a new `AGENTS.md`, names a new `package.json` and is the title of a created board. Init does not compare it with the git remote |
| Number of the existing GitHub Project, or `create` | `board.project` (a whole number of 1 or more) or `board.create` (`true`) | Exactly one of them | Init accepts `create` only for a personal account. At the terminal, a yes or no to the question "Create a GitHub Project named ... with the Status and Workstream fields the workflow reads?" follows a `create` reply; no ends the run with nothing written | `scripts/lib/board-config.mjs` holds the project number |
| Turn on the docs website, which renders this repository's documents as one site you build and open on your machine? | `docsSite` | No | `local` when omitted, `off` or `online`. At the terminal: `yes` for `local`, or `no` for `off`, Enter for `yes`; only an answers file turns it `online` | `docsSite` in `.agents/factory-settings.json`, written only for `local` or `online`; `local` writes the docs site's files under `docs-site/`, and `online` also its build workflow `.github/workflows/docs-site-build.yml`; [Open or publish your docs site](INSTALL-DOCS-SITE.md) gives the steps that follow |
| Turn on the Greptile external review add-on? | `greptile` | No | `true` or `false`; `false` when omitted. At the terminal: `yes` or `no`, Enter for `no`. Connect the repository in the Greptile dashboard first | `greptile` in `.agents/factory-settings.json`; init writes the add-on's files only for `true` |
| Install the default documentation gate? Asked after Greptile | `directDocs` | No | Boolean: `true` when omitted from a version-1 answers file; `false` declines creation. At the terminal: an explicit `yes` or `no`, with no blank default | No settings key; controls creation of the customer-owned gate and lane policy [The documentation route](INSTALL-DOC-ROUTE.md) describes. Init preserves existing files, so declining does not disable an existing gate. A later run answering `true` adds a missing gate, as [Add the gate after install](INSTALL-WORKFLOW.md#add-the-gate-after-install) says. |
| Does the project have a user interface? | `userInterface` | Yes | `true` or `false` | `docs/DESIGN-SYSTEM.md` is a starter page for `true` and a page recording that there is none for `false`; also the `visual verification` row of the profile |
| Is it a web interface, driven in a browser? | `webInterface` | Yes, in an answers file even where `userInterface` is `false` | `true` or `false`; `false` where `userInterface` is `false`. Asked only where there is a user interface | The `visual verification` row of the profile and, where Codex runs, `.codex/rules/playwright.rules`. No program reads this answer back |
| Coding standards, testing strategy and (with a user interface) design system: the path of your existing document, or `starter` | `codingStandards`, `testingStrategy`, `designSystem` | `codingStandards` and `testingStrategy`: yes. `designSystem`: where `userInterface` is `true`; refused where it is `false` | `starter` or a repository-relative path of letters, digits, dots, hyphens, underscores and forward slashes, with no empty, `.`, `..` or `.git` segment, `.git` in any letter case | The page at `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md` or `docs/DESIGN-SYSTEM.md`: a starter page, a page that points to the named document, or the named document itself where the answer is that fixed path |
| Which packs apply? Each adds a short rules page read only for that kind of work. Asked last | `packs` | No | A list of `cli-infra`, `ui-web`, `api-data`, `typescript` and `python`, each at most once. Left out or empty, it means none. Refused with its cause: a value that is not a list, a name outside the five, a repeated name, and `ui-web` where `webInterface` is `false`. At the terminal: names separated by commas, or `none`. Enter takes `typescript` where the target root holds a `tsconfig.json` file, `python` where it holds a `pyproject.toml`, `setup.py`, `setup.cfg` or `requirements.txt` file, and `ui-web` for a yes to the web interface question; it takes `none` where none of them applies. A refused reply is asked again with its cause | `docs/packs/<name>.md` for each pack named, and one row for it in `docs/README.md`. The packs also choose the proposed defaults in a new docs/THREAT-MODEL.md, as [The threat model starter](#the-threat-model-starter) says. No settings key |

Every answers file holds `version`, which must be `1`. A key the file leaves out takes the recommended value for what this
machine's PATH shows, as the table gives it; only `runtimes` is then required, and only where no settings file is held and neither `claude` nor
`codex` is found. Where the target holds a settings file, its runtimes stand in for the `claude` and `codex` the PATH shows, and an
Antigravity reviewer or coordinator in it for `agy`, whether or not the answers give `runtimes`. A key in the
file wins over the recommendation. `seats` is refused: init writes `"seats": {}`. At the terminal, a reply outside the
choices of a question with a fixed set is asked again, with the cause in front of the question, for example
`"sometimes" is not one of always/on-screen/never, so it was not taken.`
It judges each free-text reply once, and an answer outside its rule ends the run with exit 2.

An example answers file, for a personal account that has the command make the board:

```json title="JSON"
{
  "version": 1,
  "runtimes": ["claude", "codex"],
  "crossFamilyReview": false,
  "board": { "owner": "octocat", "ownerType": "user", "repository": "hello-world", "create": true },
  "greptile": false,
  "directDocs": true,
  "userInterface": true,
  "webInterface": true,
  "codingStandards": "starter",
  "testingStrategy": "docs/testing.md",
  "designSystem": "starter",
  "packs": ["typescript", "ui-web"]
}
```

These answers install both runtimes' files and the default documentation gate, and create a personal board titled
`hello-world`. They write starter coding standards and design system pages, and a testing strategy page that points
to the named document. They add the rules pages of the `typescript` and `ui-web` packs.

The terminal documentation-gate question explains the
[GitHub bypass boundary](INSTALL-DOC-ROUTE.md) before it asks for an explicit choice. It repeats until the answer is
`yes` or `no`.

In an answers file, `"create": true` is the confirmation to make the board. `"crossFamilyReview": true`, which is also
what a file with both runtimes and no `crossFamilyReview` key gives, records the standing authorization the terminal
question asks for. With it, each cross-family review sends the other model family's provider the code it reads, the diff,
the plan, and the card with its comments. So both the Claude Code and the Codex subscriptions receive them. With
`gemini` true, a review Gemini runs sends the same materials to Google's Antigravity. The
[settings summary](#the-settings-summary-and-confirmation) repeats these disclosures. A document path must name a regular file the target already holds and its ignore
rules do not hide, as the example's `testingStrategy` answer does.

## The settings summary and confirmation

Before it creates a board or writes a file, and after the release proof and the reads its closing steps need, init logs the
settings it records in `.agents/factory-settings.json`:

```text title="Output"
Settings this install writes to .agents/factory-settings.json:
- runtimes: claude and codex
- crossFamilyReview: on
  With both runtimes, a review the workflow's tiers call cross-family goes to the other model family: the code it reads, the diff, the plan and the card with its comments are sent to that runtime's provider, so your Claude Code and your Codex subscriptions each receive them.
- supplementalReviewer: runtime antigravity
  A review Gemini runs sends the code it reads, the diff, the plan and the card with its comments to Google's Antigravity.
- greptile: off
- herdr: on
- coordinator: runtime claude, model opus, effort medium
- docsSite: local
- waitForOwner: on-screen
- planApproval: off
```

Booleans read `on` or `off`, and runtimes join with ` and `. The `coordinator` line appears only with Herdr, and gives
the runtime, model and effort the coordinator runs with, defaults included; a Codex coordinator's line reads `- coordinator: runtime codex, with Codex's own model and effort`, because Codex takes neither setting. The disclosure the terminal questions give
follows each value that sends material to a provider: the cross-family one under `crossFamilyReview: on`, the
Antigravity one under an Antigravity reviewer, and, under an `antigravity` coordinator,
`antigravity runs it in Google's Antigravity, which then receives the coordinator's conversation.` Where Gemini
was chosen but no reviewer is written, the line reads `- supplementalReviewer: off. Gemini reviews only where Claude and Codex check each other's work.`; with no Gemini it reads `- supplementalReviewer: off`. Where the
target already holds the settings file, the heading reads `Settings in .agents/factory-settings.json, which this install keeps as it is and the answers agree with:`
and the lines are the file's own values, which init keeps as they are.

Init then needs a confirmation, and writes nothing and creates no board without one:

| Run | What init does |
|---|---|
| `--yes` given | Logs `Confirmed by --yes.` and goes on |
| A terminal, no `--yes` | Asks `Write these settings and install the workflow? (yes/no)`, again on any other reply. A no logs `Nothing was written to the repository and no board was created. Run again and answer the questions as you want them recorded.` and exits 1. Input that ends before the reply exits 2 |
| No terminal and no `--yes` | Logs `No terminal is attached to confirm these settings, and --yes was not given, so nothing was written to the repository and no board was created. Read the settings above, then run again with --yes to accept them.` and exits 1 |

A settings file that is removed, replaced or appears while init reads the answers is refused once the target checks pass, before the summary, any board call or any write, exit 1, with `.agents/factory-settings.json changed while the answers were being read, so nothing was installed. Run again to answer against the settings as they now stand.` Init compares the settings file's bytes with those the summary showed. A settings file that appears or changes after the summary, or a settings path that stops holding a regular file or whose folder becomes a link, is refused before the board is created, exit 1, with `.agents/factory-settings.json changed after the settings were shown, so nothing was installed. Run again to see the settings as they now stand.` A run that writes nothing because the repository is already installed refuses a change the same way, exit 1, as its last step. A settings file that changes while the install is put live, up to the last step before success, ends the install with a message naming `.agents/factory-settings.json changed after the settings were shown`. Init puts back the other files it wrote and keeps that settings file as it stands, and [Exit codes](#exit-codes) gives the result.

### Run it from a script

Give the answers file and `--yes`: the file answers the board, the interface and the documents, and
init resolves every settings key the file leaves out to the recommended setup for the tools on this machine's PATH, except where the target holds a settings file, whose values govern as [The questions](#the-questions) says.

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" init --target "{{TARGET}}" --answers "{{ANSWERS_FILE}}" --yes
```

Read the summary in the output before relying on it. Without `--yes`, a run with no terminal shows the settings and
exits 1. A key the file gives overrides the recommendation, and a script whose cards are on a GitHub Project still needs
`"create": true` or a project number in the file for the board. With no settings file held and neither `claude` nor `codex` on PATH, the file must name `runtimes`. A script that must not depend on the machine's PATH names every settings key it cares about.

## What it writes

The shared files are the entries of `.agents/factory-manifest.json` that the answers install. The answers leave out a
runtime they do not name, and the Greptile add-on, the Herdr add-on without a yes.
The workflow explanation guides and Fabraik reference pages remain on Fabraik’s own site.
Init writes each shared file only where its path holds nothing, with the mode the manifest gives it. The manifest and
`.agents/factory-settings.json` follow. Then come the four files that the installed checks run or import:
`scripts/doc-lint.mjs`, `scripts/lib/doc-lint.mjs`, `scripts/lib/doc-lint.test.mjs` and `scripts/lib/lint-config.mjs`.
None of these four is in the manifest.

A fresh install from a copy at a release tag writes the manifest with that release's
[record](INSTALL-RELEASE-REFERENCE.md#the-installed-release-record). A copy at no release tag writes no record.
Neither does a copy that is not the top folder of its own git work tree. Both print this line before `installed:`:

```text title="Output"
Release record: none, because this copy of the workflow is not at a release tag, so check and update need --from TAG.
```

Installation and the installed contract test use the same heading, table-row and manual-size policy in
[`scripts/lib/repository-shape.mjs`](../src/scripts/lib/repository-shape.mjs).

These files belong to the project, and the manifest never lists them. Updates leave them untouched except for the
bounded Codex configuration merge, exact stock index-row retirement and the lane policy an update writes where
absent, in their rows.

| File | Where it is absent | Where it is present |
|---|---|---|
| `scripts/lib/board-config.mjs` | Written first, with the project number, so a second run never makes a second board | Must be the default generated configuration or the supported generated-format profile in [Board configuration format](#board-configuration-format), for the same owner, kind of owner and repository; init keeps its bytes, and its project number selects the board. Init verifies its actual configured schema read-only before writes. A file naming a retired `linear`, `jira`, `azure` or `markdown` tracker is refused by that name, citing Fabraik's Git tag `archive/multi-tracker-2026-12`. Init refuses anything else |
| `AGENTS.md` | Written with the title `# <repository>`, the shared section and starter product, constraints, seams and surfaces | With no shared-section markers: init adds the shared section and the starter part at the end, and not a byte before them changes. With the identical shared section: not rewritten, and the part after it must pass the installed test. Init refuses a different shared section |
| `.agents/REPOSITORY.md` | Starter profile | Kept, with a notice; refused if it lacks the headings or the Conventions rows the installed test reads |
| `GLOSSARY.md`, `docs/ISSUE-TRACKER.md` | Starter pages | Kept, with a notice |
| `docs/README.md` | The document index | Kept, with a notice. An update retiring the guides may remove the exact stock guide row, as [the recovery procedure](INSTALL-UPDATE.md#change-the-workflow-guide-selection) bounds |
| `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md`, `docs/DESIGN-SYSTEM.md` | A starter page, a page pointing to the document the answer names, or the no-interface page | Kept, with a notice, unless it contradicts the answers; [What it refuses](#what-it-refuses) says which do |
| `docs/packs/<name>.md` | Written only for each pack the answers select, from the distribution's template for that pack | Customer-owned and never overwritten; a link or a file in the path refuses with nothing written |
| docs/ARCHITECTURE.md, docs/TOURS.md, docs/DIAGRAMS.md | Starter pages | Kept, with a notice |
| docs/THREAT-MODEL.md | Starter page, with proposed defaults for the selected packs | Kept, with a notice |
| `package.json` | Written with the `lint`, `lint:docs`, `prepare`, `test` and `test:scripts` scripts, the Node version, and `eslint`, `@eslint/js` and `globals` | Init adds each missing script, version and package and leaves the rest as it is. It adds a missing `@eslint/js` at the version of the kept `eslint`, and keeps a value that differs, with a notice. |
| `.github/workflows/tests.yml` | The starter workflow, which reports the check named `test`; for a ready pull request to `main` that the lane engine on `main` judges route `inert`, `npm run lint:docs` replaces lint and the script tests | Kept, with a notice |
| `.gitignore` | Written with the ignore block of the workflow | Init adds the block at the end, once |
| `.gitattributes` | The one line `* text=auto eol=lf` | Kept, with a notice |
| `.codex/config.toml` | With Codex selected, written with the two root settings in [Codex compaction configuration](#codex-compaction-configuration) | Owner-controlled. Init and named-release update apply only the bounded merge in that section. Claude-only runs neither inspect nor alter it |
| `.codex/rules/playwright.rules` | Written only for a web interface where Codex runs | Must hold, whole, the two rules this command writes; init refuses anything else |
| `scripts/gates/pre-push-main` | With `directDocs` enabled, written last as an executable shell wrapper over `node scripts/lane.mjs gate`, mode `0755` | Init preserves an existing regular gate without executing it; its behavior is unverified |
| `.agents/lane-policy.json` | With `directDocs` enabled, the lane policy for your answers, written where absent on install. An update writes an absent one beside a present `scripts/gates/pre-push-main`. In a home that holds an installed manifest, a repository with `home-projects.json` in its `.agents` folder, it writes an absent one with or without that gate, and it is the policy `init --home` writes. An update of a home that holds a lock never writes it; [a rerun of `init --home`](#refusals-and-rerun) does | Kept; init refuses one the lane engine would refuse. Where a home that holds an installed manifest has the project policy, which refuses its enrolled projects, repair it in one reviewed pull request: commit the file's removal, run the update, which writes the home policy even at the release already installed, then copy any locations you had added into its `products.default` |

The starter pages hold the marker `<!-- fabraik-starter:blank -->` and sentences that begin "Starter:". Where no hooks
path is in effect, the command also sets `core.hooksPath` to `.githooks` in the repository's own git configuration.

### Staged activation

Init changes the target only through staged activation. It creates the folder `.fabraik-activation-<random>` at the
target's root and writes every planned file under its `staged/` folder with the planned mode. It then checks the staged
files. Each must hold exactly the planned bytes, and the manifest it installs must equal the planned receipt and agree
with every file it lists. Where init writes a file, the file system must also support hard links, which activation
uses to put files live and back. Without them init refuses before any live change with this message:

`this file system does not support hard links (<code>), which activation needs to put files live and back`

Init then publishes each file by hard link, in plan order. A path planned as absent is linked only where nothing stands
there. A file it replaces is first renamed into the folder's `backup/` folder. Init confirms before that it is still
the same regular file, with the bytes, mode and link count it read.

Where the checkout takes no file mode from the disk, init then records the index modes of the files it wrote. It reads
them back. Next it sets `core.hooksPath` to `.githooks` where none was in effect. It requires the installed manifest to
equal the planned receipt and to pass the manifest check, and then the settings file to still hold the bytes the
summary showed. Last it removes the folder.

A failure at any of those steps before the folder's removal puts the target back. So does a SIGINT, SIGTERM or SIGHUP
(SIGBREAK on Windows) that arrives before the last check passes. A folder that cannot be removed after that leaves the
install in place, as [Exit codes](#exit-codes) says. Init removes only the files it published that are still its own. It
links each backup back, restores the index rows it recorded and unsets `core.hooksPath` where it set it.

A file, index row or hooks path that changed after init wrote it is left as it stands. So is any file whose backup
cannot be put back. The folder then stays, and the message names each path that was left and where its previous file
is. [Exit codes](#exit-codes) says which results exit 1 and which exit 4.

Two limits apply:

- Do not stage the files the run writes with Git while an install or update runs. A Git command that stages one of
  those paths just as the run records index modes looks like the run's own write. A rollback can then undo it.
- A run killed outright, rather than signalled, cannot put anything back and leaves its folder behind.
  [After a killed run](INSTALL-WORKFLOW.md#after-a-killed-run) says how to recover.

### Codex compaction configuration

For Codex, init and update merge two root settings into the owner-controlled `.codex/config.toml`:

```toml title="Compaction defaults"
model_auto_compact_token_limit = 200000
model_auto_compact_token_limit_scope = "total"
```

The [merge implementation](../scripts/lib/init-project-files.mjs) changes these settings' parsed values; normalization may also change an unrelated negative-zero float to positive zero.
The threshold must be a positive integer in Tom's Obvious, Minimal Language (TOML), no greater than 9007199254740991.
That number is the safe-integer maximum.
TOML floats, including `200000.0`, are invalid thresholds.

| Root threshold before the run | Threshold after the run | Scope after the run |
|---|---|---|
| Absent | 200000 | `total` |
| Positive integer at or below 200000 | Preserved, including a stricter limit such as 150000 | `total` |
| Integer above 200000 within the safe-integer bound | 200000 | `total` |
| Zero, negative, unsafe integer, float or non-number | Refused before writes | Unchanged |

If neither present setting needs replacement, the merge inserts missing root keys at the beginning, after any leading byte-order mark.
Every original byte remains intact.
If both settings already satisfy the contract, the whole file stays byte-identical.
If either present setting needs replacement, the distribution's vendored parser and stringifier normalize the file.
Unrelated parsed settings remain except that `-0.0` may serialize as `0.0` during normalization.
TOML integers and floats retain their numeric kinds, including integral floats.
Comments and formatting may disappear, and number spelling, date spelling and date-time representations may change.
Normalization may drop a leading byte-order mark.
The command reports normalization without printing configuration contents.

Invalid Unicode Transformation Format (UTF-8), malformed TOML or an invalid threshold refuses the run before writes or external mutation.
Diagnostics identify the path and repair action without quoting configuration values or parser excerpts.
Init and update refuse linked files or parents, and refuse a file with multiple hard links when it needs a write.
Repair the encoding, TOML, threshold or linked path named by the refusal, then retry.

For update, the working `runtimes` settings select this merge, including an uncommitted change that turns Codex on.
Turning Codex off leaves the file in place. Claude-only runs leave even malformed configuration unread and unchanged.
An update accepts dirty owner configuration, preserves its file mode and rechecks captured bytes and links before writing.
You may edit the entire file afterwards; a later Codex init or update reapplies this bound without raising a stricter threshold.
The file has no source twin or manifest entry.
[Native compaction](../workflow/AI-WORKFLOW-runtimes.md#native-early-compaction) explains trusted fresh sessions, configuration overrides and the trigger's limits.

### Documentation lint ownership and delivery

The shared [`docLintVerdict`](../src/scripts/lib/doc-lint-verdict.mjs) module at `scripts/lib/doc-lint-verdict.mjs`
composes the blocking scans and date advisories. Its synchronous interface is
`docLintVerdict({ files, read, settings, resolutionFiles = files, vendoredFiles = files, allowEmpty = false })`. It
takes repository-relative scan paths, a text reader and validated tree settings, and returns `{ errors, advisories }`,
two ordered string arrays. Resolution targets and indexed vendored metadata may use separate path lists. Reader
failures and missing cited manuals throw, and the command reports failure.

The command `scripts/doc-lint.mjs`, policy core `scripts/lib/doc-lint.mjs` and customer test
`scripts/lib/doc-lint.test.mjs` are project-owned, alongside `scripts/lib/lint-config.mjs`, as
[`CARRIED_PATHS`](../scripts/lib/init.mjs) defines. The project-owned command may call the shared verdict. When it
calls that module, its customer test's command fixture must copy every module the command imports, including
`scripts/lib/doc-lint-verdict.mjs`. A release update delivers the shared verdict module and shared tests, and leaves
those four project-owned files byte-identical. An existing command and customer test keep working after a release
update.

Adopting the verdict call is optional and manual. Only after the shared dependency arrives, adapt or copy the paired
command and customer test in one project change. Take them from the matching canonical source revision or verified
release, and preserve project customizations. Keep the project's policy core unchanged. Changing the command alone can
leave its test fixture without an imported dependency.

A completed fresh `init` writes the matching carried command and test and the shared dependency together. A
[named-release update](INSTALL-UPDATE.md) preserves the carried lint files; adopting the command and customer test is a
separate project change. `init` [refuses a differing carried file](#what-it-refuses), so rerunning it does not adopt
the pair for an existing install.

### Board configuration format

An existing GitHub board may use a supported generated-format `scripts/lib/board-config.mjs`, present before init
starts. The [constructor](../scripts/lib/init-project-files.mjs) defines its exact layout, comments, exports and JSON
literal formatting. The file must also meet these rules:

| Value | Rule |
|---|---|
| Owner, owner type and repository | Must match the answers |
| Project | A safe positive decimal integer that matches any answered project number |
| Status values and subsets | Remain canonical |
| Routing | Either the default Workstream/options pair, or `ROUTING_FIELD = null` with `ROUTING_OPTIONS = []` |
| `PARKED_LANE` | Null, or exactly a field/option pair whose field differs from Status and routing |
| `KIND_LABELS` | Exactly the five supported kind keys, with unique labels |
| Lane names, options and labels | Nonempty strings without surrounding whitespace, control characters, double quotes or backslashes |

Init preserves those configuration bytes and verifies the actual configured fields with one read-only query. It
changes no existing board fields or items. It refuses arbitrary JavaScript formatting, changed comments, changed line
endings, legacy exports and executable configurations without executing them.

## The documentation format pages

Every install writes the documentation standard and three starter pages.

- **Shared file.** The [documentation standard](../src/docs/DOCUMENTATION-STANDARD.md), `docs/DOCUMENTATION-STANDARD.md`. A later
  update keeps it current.
- **The project's own files.** The three starter pages are docs/ARCHITECTURE.md, docs/TOURS.md and
  docs/DIAGRAMS.md. Init writes their rows of the document index with them. Once written, the pages belong to the
  project, and no update touches them.
- **Filling the pages.** The `fabraik-setup` skill fills the three starter pages from the product sources.
  `fabraik check` reports a page that still holds the starter marker as a blank wherever the page exists.

## The threat model starter

Every install writes docs/THREAT-MODEL.md where it is absent, and its row in a document index it writes. No answer key
controls it, so an older answers file works unchanged. The page belongs to the project: no update touches it, and a later
run with other packs keeps it as it is.

| Packs selected | Proposed defaults |
|---|---|
| None, `typescript` or `python` | The base entries, with no non-goal proposed |
| `cli-infra` | The base entries, and the trusted account and non-goals of a workstation with one developer |
| `api-data` or `ui-web` | The base entries, and the untrusted client, tenant separation and webhook entries |
| `cli-infra` with `api-data` or `ui-web` | Both sets |

Accepted risks always start empty. Every default is a proposal: init does not link the page from `AGENTS.md`, so no
security review uses it until the `fabraik-setup` skill has confirmed it with the owner and linked it from the
`security review` row. `fabraik check` reports a page that still holds the starter marker, and passes a repository that
has no such page. The page is optional: setup can delete an unedited starter and its index row once the owner confirms.
Running init again writes the page back where it is absent.

## What it keeps

Init names each kept file on its own line, `<path>: <notice>`, and does not touch the file. The notices are:

- `kept, it is your own file.` for a page or file the target already holds. A profile adds that its
  `visual verification` row was left as it is, and prints the row the answers call for.
- `kept, it is your own file. To have sessions read the selected packs only for their work, add to its table any of these rows it lacks: <rows>` for the document index the target already holds, where the answers select a pack. The rows are those of the selected packs, joined by `; `. Each row's first cell links `packs/<name>.md` under that same text, its kind is `instruction` and its last cell is `Read before <trigger>.`, with `<trigger>` set for each pack:
  - `cli-infra`: `work on a command-line tool, a script or infrastructure automation`
  - `ui-web`: `work on the web interface`
  - `api-data`: `work on an API, a data store, a migration or a payment flow`
  - `typescript`: `writing or changing TypeScript or JavaScript`
  - `python`: `writing or changing Python`
- A kept custom gate says its behavior is unverified. A declined
  default reports that declining does not disable an existing gate.
- A held `scripts/lib/docs-route.mjs` (git history) is kept, and its line names the one pull request that replaces the gate with this release's starter gate, keeps `.agents/lane-policy.json` with any path the old gate named added to its `instructionRoots`, and deletes the helper.
- A kept workflow file says that the command cannot tell whether it reports a check named `test`. It also says
  `Require test in a ruleset only after you have seen a check of exactly that name reported.`
- A kept `.gitattributes` says that the command cannot tell whether its rules keep line-feed endings for the workflow
  files. A Windows clone commonly checks out a workflow file with carriage-return endings. That file stops matching its
  fingerprint, and the installed manifest check fails. So keep `* text=auto eol=lf` in it, with no later rule that sets
  `eol` for a workflow path.
- A kept value in `package.json` reads `package.json: <key> is kept as <value>; the workflow expects <value>.`. A kept
  `lint` script reads "your lint script is kept. The stop gate, the pre-push hook and the tests workflow run it". It
  also names the folders this install adds code to. If the kept lint reads them by rules that do not fit them, it
  fails, so leave those folders out of what it reads.

Every run that can measure the manual prints this message, whether it installs, refuses or finds nothing to do:

> AGENTS.md is `<n>` bytes of the 32768 the installed test and Codex allow (the shared section is `<m>`). Keep your
> own part a short index that points to other documents.

This is the install's message. The root-file measurement does not establish Codex's configured allowance or all the
project instructions it loads. [The check's manual report](INSTALL-CHECK.md) makes that limit explicit.

## What it refuses

A refusal exits 1, with nothing written or, where activation fails, with every changed file put back; before it, init asks GitHub nothing but reads. Init prints the refusals of the
target together, except two. A target that is the copy itself stops the run alone, with its own line, before init
checks anything else. So does a target that is not the root of a git work tree. Init judges a path the target's ignore rules hide, written, named
by an answer or linked by the index it writes, only where nothing else refused. So it can appear on the run after you put the others right.

| Refusal | Way out |
|---|---|
| This copy of the workflow differs from its own manifest | Take a fresh copy and run again |
| The target is the Fabraik copy itself, or not the root of a git work tree | Name the root of another repository with `--target` |
| A file that differs from the shared file belongs at a shared path. `CLAUDE.md` is the usual one | Move or remove what is there and run again. For `CLAUDE.md`, move its content into `AGENTS.md` first: the `CLAUDE.md` this install writes loads `AGENTS.md`, and an install without Claude Code holds none |
| The target holds the lock `fabraik-lock.json` in its `.agents` folder, so it is a Fabraik Home: the line reads `.agents/fabraik-lock.json: this repository is a Fabraik Home; ordinary init would add a workflow tree beside its lock`, before any board call | Set up and check a Home with [`init --home`](#set-up-a-home), or name a repository that holds no lock |
| A link or folder stands where a file is written or kept (`AGENTS.md`, the manifest, the settings file or a file of the table in [What it writes](#what-it-writes)), or a parent folder of such a path, a document path included, is a link or a file | Move it aside, or put a real folder there, and run again |
| This copy is at several release tags | Install from a copy at exactly one release tag |
| This copy is at a release tag, and init cannot prove it is that release: `gh` is not installed or signed in, or an attestation fails (`release <tag> attestation could not be verified (<cause>)` or `release asset fabraik-release.json of <tag> attestation could not be verified (<cause>)`); the release cannot be read; its manifest names another canonical repository or differs from the one published with that release; or the tag names a commit other than the one the release attests (`the tag names commit <commit>, and the release attests <commit>`). Init also refuses where git cannot read the copy's tag, or a file of the tagged commit (`<path> is not in release commit <commit>, so nothing was installed`) | Install `gh` and run `gh auth login`, or take a fresh copy of that release, and run again; for a failed read, restore access to the canonical releases |
| The manifest already differs from the one this copy installs, or cannot be read | For an existing install, use [named-release update](INSTALL-UPDATE.md). Restore an unreadable installed manifest from its committed baseline |
| The settings file differs from an answer the answers give, on `runtimes`, `greptile`, `herdr`, `crossFamilyReview`, `docsSite`, `gemini` (whether it names the Antigravity reviewer), `coordinator` (its runtime only), `waitForOwner` or `planApproval`, or it names seat settings while no manifest is installed. The message reads `.agents/factory-settings.json: it holds <key> <held value>, and the answers give <given value>.` for the last four. `gemini` is judged with the runtimes and `crossFamilyReview` that govern, the answers' where they give them and the file's where they leave them out. A `coordinator` answer is refused where the file turns Herdr off and the answers leave `herdr` out: `.agents/factory-settings.json: it turns the Herdr add-on off, and the answers give the coordinator "<runtime>", which runs only with Herdr.` A held file whose coordinator runs on a runtime its own `runtimes` leave out, where Herdr is on by the answers or by the file, is refused, Antigravity aside, because the launcher could not start it: `.agents/factory-settings.json: it runs the Herdr coordinator on <runtime>, which its runtimes, <runtimes>, do not include, so the coordinator could not start.` The runtime reads `<runtime> by default` where the file has no `coordinator` key. | It is the record, and init never rewrites it: change it or the answer and run again. A key the answers leave out takes the file's value, and is compared only as this refusal says |
| `AGENTS.md` already holds a different shared section, or a marker string where it cannot be read as the section | For a different shared section, use [named-release update](INSTALL-UPDATE.md); repair misplaced markers before retrying |
| `AGENTS.md` holds the shared section and the part after it would fail the installed test (its headings, its Surfaces section or rows, or its security review links) | Init changes nothing in the file; put that part right and run again |
| Init cannot read the Surfaces or Conventions heading because its line ends with a carriage return or ends the file | Give the heading a line-feed ending and put its table beneath it; installation leaves the customer file unchanged |
| The manual would reach 32768 bytes | Shorten the part before the shared section, or move text of it into a linked document |
| A document answer names a path with no regular file, or the fixed path holds another file than the pointer page | Answer with the right path or `starter`, or the fixed path itself, which keeps that file as the document, or move the file aside |
| The design system page contradicts the user interface answer | Remove the page, or change the answer |
| `scripts/doc-lint.mjs`, `scripts/lib/doc-lint.mjs`, `scripts/lib/doc-lint.test.mjs` or `scripts/lib/lint-config.mjs` exists and is not, byte for byte, the file this copy installs | Move the file aside, run again and make the changes in the file the command writes |
| `scripts/lib/board-config.mjs` has an unsupported format, invalid profile, mismatched identity/project or a board whose schema does not match | Use the exact supported generated format in [Board configuration format](#board-configuration-format), preserving the intended board semantics. Correct the configuration or identity/schema mismatch the refusal names, or answer with the project number the file holds. Legacy formatting and exports need deliberate normalization before init; init never executes the file or changes the live board to make it pass |
| A board answer holds a key besides `owner`, `ownerType`, `repository`, `project` and `create` | Use the board's closed schema. A `tracker` of `"github"` is accepted and dropped. A retired `linear`, `jira`, `azure` or `markdown` tracker is refused by name, citing Fabraik's Git tag `archive/multi-tracker-2026-12`. The run exits 2 with nothing written |
| `package.json` is not valid JSON, or its `prepare` script is neither `git config core.hooksPath .githooks` nor that line followed by ` \|\| true`, or it holds an `eslint` that names a source (such as `npm:eslint@^9.0.0`, `file:../eslint` or `github:eslint/eslint`) and no `@eslint/js` | Make `prepare` one of the two lines and move other work to a script of another name; add `@eslint/js` to `devDependencies` at the version of that `eslint` |
| `.agents/lane-policy.json` is one the lane engine would refuse | Put it right or move it aside, and run again |
| A hooks path other than `.githooks` is in effect, set in the repository, the user or the system configuration | Unset it there, or move those hooks into `.githooks`, and run again |
| The file system does not support hard links | Install on a file system that does, and run again |
| A file the install reads or writes changed, appeared or became a link or a hard link after init read it, a staged file or the installed manifest failed its check, an index row or `core.hooksPath` changed since it was read, the index records another mode than the plan gives, or the run was interrupted. The message reads `The install was refused and the previous files were restored: <cause>.` | Read the cause, such as `<path> changed since it was read, so it was not overwritten`, `<path> appeared since the preflight, so it was not overwritten; move it aside`, `<path> is a symlink that appeared since the preflight, so nothing was written through it; remove the link`, `<path> is hard-linked, so it was not overwritten; replace the link with an independent file` or `interrupted by <signal>`. Put it right and run again |
| The ignore rules of the target hide a path this install writes, or a documentation page of yours that the `docs/README.md` it writes links | Take that rule out, or narrow it, and run again. For such a page, you can instead supply your own `docs/README.md` |
| The ignore rules of the target hide a document an answer names, so it would stay out of every commit | Take that rule out, or narrow it, or answer with a document the repository commits, and run again |
| An answer names a document under `.claude/` that git does not track, and the ignore rules this install adds for `.claude/` can hide it | Commit the document, or move it out of `.claude/`, and run again |
| The check does not accept the board, or the project does not exist | Fix the board, or answer with another project number |

These exit 2, with nothing written:

- answers outside their rules
- a `create` under an organisation
- an answers file that cannot be read; the line names the file and the cause, such as `ENOENT`
- an answers file that names no `runtimes` where neither `claude` nor `codex` is on this machine's PATH, a `coordinator` where `herdr` is `false` or outside the allowed names, or a `waitForOwner` or `planApproval` outside its values
- questions at the terminal cut short before every answer is given, or the input ending before the confirmation reply
- an unknown argument, or `--yes` given to a command other than `init` or to `init --home`

These exit 1, with nothing written: declining the creation at the terminal, a no to the confirmation of the settings, and
a run with no terminal and no `--yes`, which shows the settings and asks to be run again with `--yes`.

## The closing feature list

After the steps that follow a successful install, the command lists the optional features. It lists each feature with a settings key in settings-key order, then the documentation gate, which has none. Each keyed line gives the feature's key, its state as the settings file reads it and the change that turns it on.

The table gives the wording for a repository whose cards are on GitHub.

| Feature | Key | Turned on by |
|---|---|---|
| Plan approval | `planApproval` | add `"planApproval": true` in a commit of its own that reaches `main` |
| Greptile external review | `greptile` | connect the repository in the Greptile dashboard, then set `"greptile": true` and run a release update with that change uncommitted |
| Herdr add-on | `herdr` | set `"herdr": true`, run a release update with that change uncommitted, then follow the `herdr-setup` skill on each machine |
| Docs site | `docsSite` | set `"docsSite": "local"`, or `"online"` to build it on each push to `main` as the build output `docs-site`, run a release update with that change uncommitted. Then write the site profile, and for `online` publish that output with a workflow of your own, as the distribution's `docs/INSTALL-DOCS-SITE.md` says. |
| Cross-family review | `crossFamilyReview` | where both runtimes run, as they do when `runtimes` is left out, add `"crossFamilyReview": true` in a commit of its own that reaches `main`; that records your standing authorization for every review the tiers call cross-family to send the code it reads, the diff, the plan and the card with its comments to the other runtime's provider |
| Merging on evidence | `waitForOwner` | add `"waitForOwner": "when-needed"`, or `"on-screen"` to hold work on screen, in a commit of its own that reaches `main`, as the `resume` skill's merge-on-evidence reference says. Either value also lets a pre-approved run take `Ready` cards; jobs a Herdr coordinator starts ignore it |
| Job history | `jobHistory` | add `"jobHistory": true` in a commit of its own that reaches `main` |
| Documentation gate | none | run the `init` command again with an answers file, from a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from, as [Add the gate after install](INSTALL-WORKFLOW.md#add-the-gate-after-install) says |

The gate's line says installed where this run wrote the gate, kept and unverified where a gate was already there, and not installed otherwise. A kept gate's line says to review its policy before anyone relies on it.

A run that finds the repository already installed exits 3 and prints no list.

For the values each key accepts, see the [Keys section of the settings file reference](INSTALL-SETTINGS-REFERENCE.md#keys).
For the settings an install chooses, see [Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Installed; something was written |
| 3 | Already installed; `already installed: nothing written` |
| 1 | Refused, or the settings not confirmed; nothing asked of GitHub but reads, and nothing written or every written file put back. That includes a copy at several release tags and a copy at a release tag that cannot be proven to be that release. Where init created a board, the exit is 4 instead |
| 2 | Usage error, answers that are invalid or cannot be read, or questions cut short; nothing written |
| 4 | Incomplete: a board was created or may exist, activation left a path as it stands, or the install is complete with a problem |

[Set up a Home](#set-up-a-home) lists the exit codes of `init --home`, and [Update a Home](#update-a-home) those of `update` in a Home.

Exit 4 has four causes:

- GitHub does not confirm whether init created a board.
- Init creates a board and does not finish it. That includes an install refused after the board was created, whether
  or not its files were put back. Keep the project number the output prints and answer with it.
- Activation could not put back everything it changed. Each item of the message names a path, an index row or
  `core.hooksPath` that was left, and the activation folder stays.
- The install is complete and verified, but a problem remains. Either the activation folder could not be removed, or the
  closing steps could not be listed.

The messages of the last two causes read:

```text title="Output"
The install was refused and not everything could be put back: <cause>. Left as they now stand: <list>. Check each, then run again.
installed and verified, but the folder <folder> with the remaining activation files could not be removed (<cause>); check its contents and delete it
installed and verified, but the next steps could not be listed (<cause>)
```

Every exit 4 after init created a board prints the project number twice. The first is
`created GitHub Project <number> under <owner>` when init makes the board. The second is its own last line:

```text title="Output"
This run created GitHub Project <number> under <owner>. The board exists. Run again with "project": <number> in place of "create": true.
```

A board whose creation failed part way or went unconfirmed gets neither line; its own message says what to do.
[After exit 4](INSTALL-WORKFLOW.md#after-exit-4) gives the recovery for each cause.

## Next steps

- [Install the workflow](INSTALL-WORKFLOW.md#after-it-runs) lists the steps after init runs, among them turning on
  auto-merge. Its last step names the starter pages that check reports blank.
- Once the `test` check has reported on the install pull request, run the
  [`github-settings` skill](../src/.agents/skills/github-settings/SKILL.md) from the repository root. It reports each
  GitHub setting Fabraik relies on as matching or not, with the recommended value and why, changes a merge setting only
  after your yes to that change and reads it back afterwards, and sends each branch ruleset change to the repository's
  Rulesets page for you to make.
- [Check an install](INSTALL-CHECK.md) reports what an installed copy still needs.
- [Settings file reference](INSTALL-SETTINGS-REFERENCE.md) lists every settings key with its default and what it does.
