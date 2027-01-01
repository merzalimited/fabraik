---
description: Install the Herdr add-on's queue panel on this machine from a named release, so Herdr shows an Inbox of what your agents wait on. The panel also shows the Decisions, Floor, Board and Settings views of every repository it reads.
---

# Install the queue panel

Install the Herdr add-on's queue panel on this machine from a named release, so Herdr shows an Inbox of what your
agents wait on. The panel also shows the Decisions, Floor, Board and Settings views of every repository it reads.

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" herdr "{{TAG}}" [--repository "{{REPOSITORY}}"]...
```

Replace `{{FABRAIK_DISTRIBUTION}}` with the path of your Fabraik distribution and `{{TAG}}` with the release to install
the panel from. `{{REPOSITORY}}` is the folder of a repository the panel reads; repeat `--repository` for each one. For
example:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" herdr "{{TAG}}" --repository "{{REPOSITORY}}"
```

On success, it prints `herdr: installed the queue panel from release <tag> at <panel folder>; repositories <list>` and
exits 0.

The [`herdr-setup` skill](../src/.agents/skills/herdr-setup/SKILL.md) says when a machine runs the command. Its
`herdr-setup` command registers the repository with the panel, refreshes a panel on an older release to the release the
repository records and opens the project's coordinator. For the
derived Agents list on a machine with a registered panel, run the install command that opens this page with the selected verified
tag. Omit `--repository` to keep the registered list. `herdr-check` reports whether the panel lists the
repository, is on the repository's release and the coordinator is open. The install command
writes outside any repository, under the Herdr home, `{{HERDR_HOME}}`. That is `HERDR_APP_HOME` where it is set, and
`~/.config/herdr-app` otherwise. Explicit installation proves the release from the running distribution’s repository.
Public downloads are anonymous, and private reads need signed-in `gh` with repository access. Both need `gh`
installed and signed in, because the release's attestation is verified on every load. Automatic missing-panel setup
proves the installed repository’s release and matches its complete receipt before writing.

## What it writes and replaces

- **The panel**, `{{HERDR_HOME}}/mods/fabraik-queue/`: each file the release carries directly under
  `.agents/herdr/fabraik-queue/`. The command reads these files from the release once it verifies the release as an
  update does.
- **The record**, `{{HERDR_HOME}}/fabraik-queue/machine.json`. It holds the release's tag, release and asset
  identifiers and digest. It also holds the hash of each panel file and the absolute path of each repository the panel
  reads.
- **The spaces list**, `{{HERDR_HOME}}/mods/fabraik-spaces/`, shows each repository's logo beside its name. On Herdr
  0.1.20 the expanded list uses the logo in the stock mark's place, and the collapsed rail uses Herdr's own marks.
  A repository supplies one square `herdr-logo.svg` or `herdr-logo.png` of at most 1 MiB in its `.agents` folder. The
  installer copies that logo into the mod folder and the panel reads the copy.
- **The Agents list**, `{{HERDR_HOME}}/mods/fabraik-agents/`, adds delivery links, question marks and, on a job shown
  under its Coordinator, its elapsed time to the existing job rows. Under each agent it shows only the agents it
  started, leaving out plain background commands such as a watch or a timer. On earlier layouts the folder holds
  `main.js` and `mod.json`.
- **The Inbox tab bar and layout** live at `{{HERDR_HOME}}/mods/fabraik-tabs/` and `{{HERDR_HOME}}/layouts/fabraik.json`.
  The layout binds each derived mod to its stock slot.
- **Staging** under `{{HERDR_HOME}}/fabraik-queue/` holds temporary files and folders until installation completes.

On Herdr 0.1.20's sheet layout, the tabs folder holds `main.js`, `mod.json`, and `sidebar.js`. The Spaces and Agents
folders each hold `main.js`, `mod.json`, `agents.js`, `spaces.js`, `menus.js`, and `sidebar.js`. Spaces also holds the
copied logos. The stock top and footer stay bound to Herdr's own sheet mod.

The record holds the hash of each derived file. A later run replaces a derived path when its bytes match the record.
An unrecorded or modified derived folder, including an empty folder, makes the install refuse before it writes.

The panel itself keeps its cache `queue.json`, its Clear marks `dismissed.json` and its screenshot copies `shots/`
beside the record. Herdr writes `gpui-kit.d.ts` and `jsconfig.json` into the panel's folder once it shows the panel.

The panel's files include `companion.mjs`, [the Queue companion](../src/.agents/skills/herdr-setup/references/companion.md),
which the install does not start. The companion keeps what it writes in `{{HERDR_HOME}}/fabraik-companion/`. While the
Inbox is loaded, set up or not, it looks there once a second for the companion's request and writes an answer only when
it finds a new one.

The Decisions view has controls for the park, answer, keep, drop and pick actions. They put a merge aside, send an
answer, and accept or reject a suggested card. They also make a weekly retro's proposal a card or close the retro. Each
runs `queue.mjs act`, which runs the repository's `scripts/owner-queue.mjs` with no shell: `relay` for a merge answer,
which sends it to your coordinator chat, and `act` for every other action. Either command refuses unless what the panel
drew still matches the card. A pick carries its proposal's number and files only the card draft the retro's issue
stores, in the project that draft names.
Use **Move to Ready** or drag a card onto Ready to build to approve the card for work. For a waiting merge, the panel
shows the wait reasons and an answer box. Send sends your words to your coordinator chat, which carries them to the
job, and writes nothing to the card. Where the panel cannot read the card's waiting version, it directs you to
coordinator chat. For a coordinated Herdr job, including one in a Home-enrolled project, you approve a deferral,
disclosed testing-gaps or settings question by picking its approving answer in the Queue panel (Inbox or Decisions) or
through the Coordinator, and a marked card by removing its marker.

Answer an ordinary held question in chat. If the holding computer is readable, Decisions and the Floor card sheet
name it. The panel keeps the answer control when an older repository's collector explicitly supplies an answerable
question. That collector handles the reply.

Undo on the receipt of a merge put aside, or of a suggested card accepted or rejected, runs queue.mjs undo with the
record act printed. It runs the repository's scripts/owner-queue.mjs undo, which takes the answer back under your
GitHub login. It does so only while the card is as the answer left it, and otherwise names what moved. A closed weekly retro is
undone the same way. A sent answer and a proposal made a card have no Undo.

A project's Board, opened by Open board on the Floor, offers Move to Ready, Back to Backlog and Move up on a GitHub board. Each runs `queue.mjs move`, which runs the repository's `scripts/owner-queue.mjs move` with no shell. That command refuses unless the board read again still holds the card as the panel drew it. Move to Ready approves the card to be built and places it last in the build order. Back to Backlog takes it back, and Move up sets the order of the board's Ready column. You can also drag a card from Backlog onto Ready to build and back, or to another place within Ready to build. A drop runs `queue.mjs move` as the buttons do, and a drop within Ready to build sets the card's place in the build order. Each Ready to build or In progress card also carries a Show me first switch. It runs `queue.mjs show-first`, which sets or removes the card's `show-me-first` label. While the label is on, the card's merge waits for you. It does not stop a merge already queued.

The outcome depends on whether this is a first install and whether you pass `--repository`.

| Input | Outcome |
|---|---|
| First install, with one or more `--repository` | Installs the panel and records those repositories. |
| First install, with no `--repository` | Usage error with exit 2; the command writes nothing. |
| Later run, with `--repository` | Replaces the panel and the record's whole list of repositories with the ones named. |
| Later run, with no `--repository` | Replaces the panel and keeps the recorded list. |

A later run replaces the panel whole, and only where the record proves this command installed it. That proof needs a
valid record and a panel folder holding exactly the recorded files with their recorded hashes. Beside them, the folder
may hold only Herdr's own `gpui-kit.d.ts` and `jsconfig.json`, as regular files.

The replacement discards those two files, and Herdr writes them again when it next shows the panel. So an update loses
any edit to the panel's `jsconfig.json`. The cache, the Clear marks and the screenshot copies stay as they are.

## What the panel shows

[What the panel shows](QUEUE-PANEL.md#what-the-panel-shows) holds this section.

## What the panel gathers

[What the panel gathers](QUEUE-PANEL.md#what-the-panel-gathers) holds this section.

## Where it comes from

[Where it comes from](QUEUE-PANEL.md#where-it-comes-from) holds this section.

## Limits

[Limits](QUEUE-PANEL.md#limits) holds this section.

## Refusals and exit codes

A refusal prints `herdr: refused (<cause>); nothing was written; <remedy>` and exits 1 before any write.

| Refusal | Way out |
|---|---|
| The Herdr home does not exist | Install Herdr, or set `HERDR_APP_HOME`, then retry |
| `{{HERDR_HOME}}/mods` or `{{HERDR_HOME}}/fabraik-queue` is not a real folder | Move it aside, then retry |
| A staging path is present: an earlier install stopped part way | Remove it, then retry |
| The record names a panel that is not at `{{HERDR_HOME}}/mods/fabraik-queue/` | Move the record aside, then retry; the next run is a first install |
| The panel folder is not the panel the record proves this command installed | Move it aside, then retry |
| A derived folder or the layout is unrecorded or changed: `{{HERDR_HOME}}/mods/fabraik-tabs/`, `{{HERDR_HOME}}/mods/fabraik-spaces/`, `{{HERDR_HOME}}/mods/fabraik-agents/` or `{{HERDR_HOME}}/layouts/fabraik.json` | Move it aside, then retry |
| A repository's `.agents` is a link or a file | Move it aside, then retry |
| `.agents` holds both `herdr-logo.svg` and `herdr-logo.png` | Keep one, then retry |
| The logo is a link or a folder, not a regular file | Replace it with the image itself, then retry |
| The logo is over 1 MiB | Use a smaller image, then retry |
| The logo is not a PNG, or not an SVG | Replace it with a PNG or SVG image, then retry |
| Git cannot read the repository the logo belongs to | Name a repository Git can read, then retry |
| The release cannot be read or fails verification | Restore access to the release repository or choose a valid release, then retry |
| The release carries no queue panel files | Choose a release that carries the panel, then retry |

| Code | Meaning |
|---|---|
| 0 | Installed: `herdr: installed the queue panel from release <tag> at <panel folder>; repositories <list>` |
| 1 | Refused; nothing written |
| 2 | Usage: the tag is not a numbered release tag, a `--repository` is not an existing folder, a first install names no `--repository`, or the arguments have another shape. The command prints the `usage:` line to standard error and writes nothing |
| 4 | Incomplete: `herdr: incomplete (<cause>); left in place <paths>; remove them, then retry. No rollback was performed.` |

After exit 4, remove the staging paths the line lists and run the same command again. Where the run stopped between
its renames, the command refuses that next run, because the panel and the record no longer agree. Then take the way
out each refusal names until the command runs as a first install, naming every repository.

## Next steps

- [The `herdr-setup` skill](../src/.agents/skills/herdr-setup/SKILL.md) sets Herdr up on a machine, including the steps
  that run `herdr-setup` and `herdr-check`.
- [Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install) turns the Herdr add-on on or off.
- [Update to a named release](INSTALL-UPDATE.md) moves an installed repository to a release you name.
- [The queue panel](QUEUE-PANEL.md) explains what the panel shows and gathers, and its limits.
