---
description: Move the cards of a markdown install onto a GitHub Project board, where a team can share them and cloud builds can start. The command moves cards in one direction only.
---

# Move cards to a GitHub board

Move the cards of a markdown install onto a GitHub Project board, where a team can share them and cloud builds can
start. The command moves cards in one direction only.

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" move-cards --answers "{{ANSWERS_FILE}}" [--target "{{TARGET}}"]
```

Replace `{{FABRAIK_DISTRIBUTION}}` with the path of the distribution you installed the repository from.
`{{ANSWERS_FILE}}` is [the answers file](#the-answers-file), and `{{TARGET}}` is the worktree that
[Where to run it](#where-to-run-it) describes. For example:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" move-cards --answers "{{ANSWERS_FILE}}" --target "{{TARGET}}"
```

On success, it prints the lines and the steps that [After exit 0](#after-exit-0) lists.

[The card manual](MARKDOWN-CARDS.md#moving-to-a-github-board) says what a moved card becomes. The command makes GitHub
match the cards and reads GitHub back to confirm it. Only then does it replace the board settings file,
`scripts/lib/board-config.mjs`, in one rename. It never touches a card file, and it never commits or pushes. Azure
Boards is not a supported source or destination of this command.

## Where to run it

- Run it from the Fabraik distribution you installed the repository from, the same release every run. The board
  settings file must be, byte for byte, the markdown starter that release writes for the answered owner, kind of owner
  and repository. The command refuses a file edited since, or written by another release.
- Run it in a linked worktree of the repository on a branch cut from fresh `origin/main`, such as `cards/{{SLUG}}`.
  Replace `{{SLUG}}` with a name you choose. Name that worktree's top folder with `--target`; without it, the command
  uses the current folder. The command refuses the integration checkout. The move is not a job: it needs no card and no
  `job/<N>` branch. The command refuses to run while any `job/<N>` branch exists.
- Use the same GitHub account for every run. The command finds the issues it made by their first line, among the
  issues that account created. So it never adopts another account's issue with that line. That first line is
  `Moved from markdown card <N> (.agents/cards/<N>.md).`
- Sign `gh` in as in [Before you start](INSTALL-WORKFLOW.md#before-you-start), with the right to create issues in
  the repository. The repository already holds the five kind labels `epic`, `enhancement`, `task`, `bug` and
  `documentation`; the command creates none.

## The answers file

```json title="JSON"
{ "board": { "owner": "octocat", "ownerType": "user", "repository": "hello-world", "project": 7 } }
```

This file moves the cards onto board 7 of the personal account `octocat`, for its repository `hello-world`.

- `board` is the only key, and the command refuses `board.tracker`. `board` holds `owner`, `ownerType` and
  `repository` as at install, and exactly one of `project` and `create`.
- `project` is the number of an existing board with the `Status` and `Workstream` fields
  [Before you start](INSTALL-WORKFLOW.md#before-you-start) lists.
- `create` is `true` to have the command make that board under a personal account, as `init` does. Make an
  organisation's board by hand first and answer its number.
- Where a run created the board and then stopped, answer the number it printed in place of `create` on the next run.
  The command refuses `create` once issues moved from the cards exist.

## After exit 0

The output prints one `card <N> is #<M> (<Status>)` line for each card, then these steps, in this order:

1. Remove the cards in the move's own commit with `git rm -r -q .agents/cards`. The output leaves this step out where
   there are no cards.
2. Edit the "The tracker", "Triage labels" and "When a skill says publish" sections of `docs/ISSUE-TRACKER.md` for the
   GitHub board.
3. Commit on the branch and open a pull request. Where the output lists cards, put its `card <N> is #<M>` lines in the
   description. A reader can then map each card number to its issue.
4. File or move no cards until that pull request merges.

The move leaves `docSweep` as it was, `false` for markdown cards. Turn the documentation sweep on only through the
uncommitted settings change and update that [Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install)
describes. A cloud build, which a markdown install cannot start, becomes available for the cards on the GitHub board.

## Exit codes and recovery

| Code | Meaning |
|---|---|
| 0 | Moved: every card is an issue on the board, and the board settings file names that board |
| 1 | Refused; nothing written. [What it refuses](#what-it-refuses) lists each cause |
| 2 | Usage error, or answers that are invalid or that the command cannot read; nothing written |
| 4 | Incomplete; the run changes neither the card files nor the board settings file |

The command prints its report, refusals and answer errors on standard output; only a usage error goes to standard
error.

Exit 4 comes after the command starts writing. GitHub keeps the issues and links made so far, and the output lists
them as `card <N> is #<M>`. The causes are:

- a write or a read that failed;
- GitHub disagreeing with the cards when read back;
- the repository changing during the move: a card file, the settings file, `HEAD`, the git status of those paths or a
  `job/<N>` branch;
- the remote's `main` moving on during the move;
- an occupied temporary twin of the settings file (its name with `.move-cards` added), which the command leaves as
  it was;
- a temporary folder of the run's that the run could not remove after its writes.

Where the output says removing the twin failed, the twin is one the run made itself and left behind. Where the run
did not confirm a board's creation, or left the board half made, the command prints a message for it. That message
says whether to finish it by hand or delete it with `gh project delete`, and what to answer.

Where the run stops while creating an issue, the output adds
`GitHub may have made an issue for card <N> without confirming it`. The issue may exist although no
`card <N> is #<M>` line lists it.

- **Resume.** Put the cause right and run the same command again, from the same account. Each run reads GitHub first,
  adopts every issue found by its first line, and writes only what is missing. So a card never gets a second issue.
  Where the run created the board, the output says to answer its `project` number in place of `"create": true`.
- **Abandon.** The repository holds no change to undo, except a twin the output says the run could not remove:
  delete it. Delete the issues the output lists, and any issue carrying the first line of a card it names as possibly
  made. If the run created the project, delete it too. A later run adopts any issue carrying the first line, closed
  ones included. Closing is therefore enough only when you never run the move again.

## What it refuses

A refusal exits 1 with nothing written. The output prints the line `The move was refused and nothing was written:`,
then one line for each cause. The first three rows stop the run alone; the command collects every other refusal and
prints them together.

| Refusal | Way out |
|---|---|
| The target is not the top folder of a git work tree, or it is the integration checkout | Name the top folder of a linked worktree cut from `origin/main` |
| The board settings file is not a regular file reached only through folders inside the repository, or is not the markdown starter this release writes for the answered board | Run the release the repository is installed at, and answer the owner, kind of owner and repository the file names |
| The card reader refuses a card file | Correct it as [the card manual](MARKDOWN-CARDS.md#the-card-file) says, in a change that merges first |
| A card path, the board settings file or its temporary twin (the same name with `.move-cards` added) has uncommitted, untracked or ignored changes, or a card or the settings file differs between `origin/main` and `HEAD` | Commit, restore or delete the change, or cut the branch from the published `origin/main` |
| `origin/main` is missing, or differs from the remote's `main` | Run `git fetch origin main` |
| A `job/<N>` branch exists, locally or on origin | Merge it or release its claim, as [the card manual](MARKDOWN-CARDS.md#releasing-a-claim) says |
| `HEAD` is detached or on `main` | Cut a `cards/{{SLUG}}` branch from `origin/main` |
| An open pull request changes a card, or changes more files than `gh` lists so that the command cannot rule out a card change, or `gh` lists 100 open pull requests | Merge or close the pull request |
| A card has more than 100 children, ends a parent chain deeper than 8 cards, or is its own ancestor | Reshape the cards; GitHub allows no more |
| Issues are disabled, or a kind label is missing | Enable issues, or run the `gh label create <name> --repo <owner>/<repository>` line the refusal prints |
| The check does not accept the board, or the board does not exist | Fix the board, or answer with another number |
| An issue carrying a card's first line is a second one for that card, is for a card that has no file, names a parent, blocker or kind label its card does not, sits on another board, or has an archived board item | Of issues carrying the same first line, delete all but one, or remove the first line from the others; otherwise delete or correct the issue the refusal names, and restore an archived item from the project's archive. Closing an issue settles none of these |
| The answers hold `create`, and issues moved from the cards already exist | Answer with the `project` number of the board they are on |
| A read of GitHub failed or answered something other than the shape asked for | Put the cause right and run again; the message names the read |

Answers outside their rules exit 2 with nothing written, before the command asks GitHub anything. They are:

- a file the command cannot read, or one that is not JavaScript Object Notation (JSON)
- a key besides `board`, or a `tracker`
- a `create` under an organisation
- an extra argument, a missing `--answers` or a `--from`

## Rate limits

The command pauses one second before each write, as GitHub asks between writes. GitHub also caps writes per minute and
per hour. A board with many cards can reach the hourly cap, and the move then stops with exit 4. Once the cap clears,
run it again: the command makes nothing twice.

## Next steps

- [Record kind as an issue type](INSTALL-ISSUE-TYPES.md) makes each card's kind a native issue type, for a GitHub
  tracker whose owner is an organisation.
- [Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install) turns the documentation sweep on.
- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
