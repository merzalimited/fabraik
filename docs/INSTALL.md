---
description: Find the page and section that hold each part of the install guide.
---

# Install, check and update

Use this page to find the page and section that hold each part of the install guide. Each page the table lists holds
one purpose. Every heading on this page keeps the address that bookmarks and outside links use, and links the page and
section that hold it.

| Page | Kind | Purpose |
|---|---|---|
| [Ship your first Fabraik card](GETTING-STARTED.md) | Tutorial | Install Fabraik in a new repository and ship its first card |
| [Install the workflow](INSTALL-WORKFLOW.md) | How-to | Install the workflow into a new GitHub repository on a branch |
| [Install a home repository](INSTALL-WORKFLOW.md#install-a-home-repository) | How-to | Install the one private repository you run Fabraik from |
| [Place projects on worker machines](INSTALL-WORKFLOW.md#place-projects-on-worker-machines) | How-to | Run coordinated Claude Code jobs on a second Linux or macOS machine and let the Home start and clean up `Ready` cards there |
| [Add a Home Chief advisor](INSTALL-HOME-CHIEF.md) | How-to | Add an optional advisor tab to a home, with a starter charter and bounded overnight delegation |
| [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) | How-to | Start each runtime with its supported permissions and trust the project |
| [Trust a worker machine](INSTALL-RUNTIME-TRUST.md#trust-a-worker) | How-to | Confirm Claude Code and Codex trust on a worker before running jobs or cross-family reviews there |
| [Complete the project documents](INSTALL-SETUP.md) | How-to | Fill the starter documents through guided setup |
| [Record kind as an issue type](INSTALL-ISSUE-TYPES.md) | How-to | Move each card's kind from a label to a GitHub issue type |
| [Check an install](INSTALL-CHECK.md) | How-to | See which starter pages, shared files, releases and manual size need attention |
| [Update to a named release](INSTALL-UPDATE.md) | How-to | Update an installed copy to a named release, including changing a setting chosen at install |
| [Check and update a Home](INSTALL-INIT-REFERENCE.md#set-up-a-home) | Reference | Set up, check and update a lock-based Home, inspect lock modes and build offline workflow bundles |
| [Install the queue panel](INSTALL-QUEUE-PANEL.md) | How-to | Install the Herdr add-on's queue panel on a machine, from a named release |
| [Open or publish your docs site](INSTALL-DOCS-SITE.md) | How-to | Open the docs site on your computer, or publish it on a host you choose, with Cloudflare Pages as a worked example |
| [Init command reference](INSTALL-INIT-REFERENCE.md) | Reference | The `init` command's options, questions, files, refusals and exit codes |
| [Settings file reference](INSTALL-SETTINGS-REFERENCE.md) | Reference | Every settings key (including `crossFamilyReview`, `securityProfile` and `waitForOwner`), defaults and settings pull requests |
| [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) | Reference | The release format `check` and `update` accept, and what release numbers mean |
| [Install evidence and limits](INSTALL-EVIDENCE.md) | Explanation | What the installation tests establish, and the limits that remain |
| [The documentation route](INSTALL-DOC-ROUTE.md) | Explanation | How documentation reaches `main` directly, and its permission limits |

## Install

### Install Fabraik in a new repository

[Install the workflow](INSTALL-WORKFLOW.md) holds this section. For a first walkthrough, see
[Ship your first Fabraik card](GETTING-STARTED.md).

#### 1. Prepare your tools and board

[1. Prepare your tools and board](INSTALL-WORKFLOW.md#1-prepare-your-tools-and-board) holds this section.

#### 2. Obtain the fixed distribution

[2. Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) holds this section.

#### 3. Create the target and install on a branch

[3. Create the target and install on a branch](INSTALL-WORKFLOW.md#3-create-the-target-and-install-on-a-branch) holds
this section.

#### 4. Select runtime permissions and trust the project

[Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) holds this section.

### Before you start

[Before you start](INSTALL-WORKFLOW.md#before-you-start) holds this section, and
[Board configuration format](INSTALL-INIT-REFERENCE.md#board-configuration-format) holds its board configuration rules.

## The init command

### The command

[The command](INSTALL-INIT-REFERENCE.md#the-command) holds this section.

### The questions

[The questions](INSTALL-INIT-REFERENCE.md#the-questions) holds this section.

### What it writes

[What it writes](INSTALL-INIT-REFERENCE.md#what-it-writes) holds this section.

#### Documentation lint ownership and delivery

[Documentation lint ownership and delivery](INSTALL-INIT-REFERENCE.md#documentation-lint-ownership-and-delivery) holds
this section.

### The default documentation route

[The documentation route](INSTALL-DOC-ROUTE.md) holds this section.

#### GitHub permission and local limits

[GitHub permission and local limits](INSTALL-DOC-ROUTE.md#github-permission-and-local-limits) holds this section.

### What it keeps

[What it keeps](INSTALL-INIT-REFERENCE.md#what-it-keeps) holds this section.

### What it refuses

[What it refuses](INSTALL-INIT-REFERENCE.md#what-it-refuses) holds this section.

### Exit codes

[Exit codes](INSTALL-INIT-REFERENCE.md#exit-codes) holds this section.

### After exit 4

[After exit 4](INSTALL-WORKFLOW.md#after-exit-4) holds this section.

### After it runs

[After it runs](INSTALL-WORKFLOW.md#after-it-runs) holds this section.

## Install evidence

### Installation matrix and evidence

[Installation matrix and evidence](INSTALL-EVIDENCE.md#installation-matrix-and-evidence) holds this section.

### Limits

[Limits](INSTALL-EVIDENCE.md#limits) holds this section.

## After installing

### Complete the project documents

[Complete the project documents](INSTALL-SETUP.md) holds this section.

#### Record kind as a native issue type

[Record kind as an issue type](INSTALL-ISSUE-TYPES.md) holds this section.

### Check an install

[Check an install](INSTALL-CHECK.md) holds this section.

#### The installed release baseline

[The installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) holds this section.

### Update to a named release

[Update to a named release](INSTALL-UPDATE.md) holds this section, including
[Drain the delivery lane](INSTALL-UPDATE.md#drain-the-delivery-lane),
[Herdr machines and the queue panel](INSTALL-UPDATE.md#herdr-machines-and-the-queue-panel) and
[Retire the documentation sweep](INSTALL-UPDATE.md#retire-the-documentation-sweep).
[Eject to zero-copy](INSTALL-UPDATE.md#eject-to-zero-copy) previews, runs and rolls back the removal of an installed
repository's Fabraik files.

#### Activate cleanup protection after an update

[Activate cleanup protection after an update](INSTALL-UPDATE.md#activate-cleanup-protection-after-an-update) holds this
section.

#### When a release needs a setting

[When a release needs a setting](INSTALL-UPDATE.md#when-a-release-needs-a-setting) holds this section.

#### Results and recovery

[Results and recovery](INSTALL-UPDATE.md#results-and-recovery) holds this section.

#### Settings chosen at install

[Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install) holds this section.

#### Settings a session reads

[Settings file reference](INSTALL-SETTINGS-REFERENCE.md) holds this section.

### Move markdown cards to a GitHub board

GitHub Projects is the only supported tracker. If you are upgrading a legacy markdown board, move its cards before
updating using `move-cards` from your installed release and `docs/INSTALL-MOVE-CARDS.md` (git history) at tag
`archive/multi-tracker-2026-12`.

Before updating, remove any `docs/README.md` row or link pointing to a retired tracker's card guide because the update
deletes that guide.

#### Where to run it

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

#### The answers file

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

#### What it refuses

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

#### Exit codes and recovery

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

#### Rate limits

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

#### After exit 0

`docs/INSTALL-MOVE-CARDS.md` (git history) at the tag `archive/multi-tracker-2026-12` holds this section.

### Install the queue panel on a machine

[Install the queue panel](INSTALL-QUEUE-PANEL.md) holds this section.

#### What it writes and replaces

[What it writes and replaces](INSTALL-QUEUE-PANEL.md#what-it-writes-and-replaces) holds this section.

#### Refusals and exit codes

[Refusals and exit codes](INSTALL-QUEUE-PANEL.md#refusals-and-exit-codes) holds this section.

## Releases

### Release protocol reference

[Release protocol reference](INSTALL-RELEASE-REFERENCE.md) holds this section.

### Versions and release records

[Versions and release records](INSTALL-RELEASE-REFERENCE.md#versions-and-release-records) holds this section.

## Where to go next

- [Ship your first Fabraik card](GETTING-STARTED.md) installs Fabraik in a new repository and ships its first card.
- [Install the workflow](INSTALL-WORKFLOW.md) holds the full install steps.
- [How shared files travel](../workflow/AI-WORKFLOW-runtimes.md#how-shared-files-travel) explains what an install and an update carry.
