# Decisions

Decisions is an overlay with a rail of the cards that wait on the owner, split into "Holding up work" and "When you
can", the selected card beside it, and a Projects & Coordinators dock at the rail's foot whose rows carry each
project's Coordinator line.

## Sub-features

- `decisions.project`: a dock row per project the panel reads, named by its folder.
- `decisions.coordinator`: the Coordinator line, such as "Coordinator working" or "No Herdr space for this project".
- `decisions.waiting`: each waiting card, how long it has waited and the agent that holds it.
- `decisions.tabs`: the header's Decisions, Floor, Board and Settings buttons, each an icon and a name in an outline, the
  current one filled. Decisions carries the waiting count as a red pill and Floor the running count as an amber one,
  each only above zero.
- `decisions.counts`: the header's middle, "<n> waiting", "<n> running" and "<n> merged today", each after a dot, or
  "waiting not read", "running not read" or "merged today not read" for a count the panel cannot make.
- `decisions.deferral`: the pick that records the owner's approval of deferred findings, and its refusal.
- `decisions.unrecordable`: an approving choice the queue cannot record, drawn off with its cause and never sent.
- `decisions.in-review-merge`: an In review card's show-me-first merge item, answered at its job's waiting menu.
- `decisions.in-review-no-menu`: an In review card's show-me-first merge item while no menu of its job waits, which
  points to the Board.
- `decisions.settings`: an opened dock row's "Project settings", which opens Settings for that project and which Close
  and Esc there return from.

The runtime that holds a card is its program's icon alone, 13 before the reference on a rail row and 18 before the
selected card's title, with the program's name as its tooltip and no name beside it. Where Herdr gives no icon, the
name is written in its place.

## How to get to it (user POV)

- The Decisions control in the Inbox header.
- "Read it in Decisions" on a deliver menu or a Show me first marker question whose decision card the Inbox cannot show,
  once no read runs. The marker question's is driven on the Show me first scene below; a deliver menu's is unverified
  here, since the private core runs no agent.
- "<n> more →" at the end of the Board's "Also waiting on you" strip, shown when more than three items from other
  projects wait on the owner and are not yet handled, waiting menus left out. The stand-in boards in
  [board.md](board.md) show the strip and reach Decisions through it.

## Driving it with the private sway seat

Preconditions: the Inbox shows after Close on the Board, as in [board.md](board.md).

- Open Decisions: take a fresh `shot`, find the Decisions icon, the first of the four view icons at the right of the Inbox header, and press it
  with `swaymsg -s $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-decisions -- herdr-app shot
  $R/decisions/view.png`.
- Frozen observation: a dock row for `<folder>`, the worktree's folder name, with the whole Coordinator line "No
  Herdr space for this project", not cut, since the private window has no space for the worktree, and no problem
  line but the expected "files differ from release <tag>", with no "Reading" word before the read time. While that
  problem line shows, the header's middle reads "waiting not read" and the Decisions button has no pill.
- Failed read: a fresh "Read at" with any other `Problem:` line, or "Coordinator state unread: ...". That fails the
  proof even with the dock row drawn.
- Colours: on the stand-in scene in [board.md](board.md), the header sits on `surface`, the rail on `surface` with `raised`
  rows outlined in `border`, each row's left rule in its kind's role, and the digest's lines carry a green `done` rule
  and the New chip while their merge is unseen.
- Digest: open a merged line and compare its real facts and evidence with the
  [shared sheet design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#shared-side-sheet). Scroll the report and check that
  its action footer stays visible. Exercise Escape, Close and a press outside in separate openings: each slides out,
  makes controls inert immediately and returns focus to the line. Reopen during exit and check that the transition
  reverses without losing the new content or focus.
- Project settings (`decisions.settings`): with the fixture in [settings.md](settings.md) running, since the shortcut
  opens Settings and its saves write real state. Press a dock row's button, named "<folder>, show project controls", so
  it reads "hide project controls". The opened row holds an outlined "Project settings", named "Project settings for
  <folder>", between the saved default and "Choose for this session", for the stand-in project, for `client`, whose row
  first says "Saved default unavailable: this project is enrolled in a Home, which runs its coordinator", and for a
  project the panel could not read. Capture the enrolled row as `<slice>-decisions-dock-project-settings`. Press it:
  Settings opens on that project's scope with its Close named "Close settings and return to Decisions". Press that
  Close: Decisions shows again with the same row open, scrolled into view, and "Project settings" focused. Do the same
  with Esc, and by keyboard alone, from each project's row: Tab to "Project settings", Enter, change one setting of the
  enrolled project and save or propose it as [settings.md](settings.md) drives, Esc, and see focus back on "Project
  settings". Capture the return as `<slice>-decisions-return`. Esc with a seat or the add-ons editor open collapses that
  first, and Settings opened from its header button or the Inbox keeps the Close named "Close overlay" and closes. A row with no
  button, a Close that leaves Decisions closed or its row shut, and a focus that lands elsewhere or out of sight until
  the dock is scrolled fail the proof.
- Keys: where two cards wait, press `j` with `wtype -k j` and see the selection move.
- Tab (`decisions.settings`): Tab through Decisions from the first control and back. Focus never leaves the overlay, and
  each opened project row's "Project settings" scrolls into view. Two limits hold the keyboard out of view and are not
  failures: a merged line below the digest's visible part, and in a short window a once-only control of an opened row.
  Where the merged list holds more lines than it shows, press Clear (c) before the first Tab, while no merged line holds
  the keyboard, then reopen Decisions, so the walk reaches its end.
- Paste, on the stand-in scene in [board.md](board.md), as [SKILL.md](../SKILL.md) says under Paste: select the 901
  card in the rail and press its answer box. Put `Ship it` on the clipboard and send Ctrl+Shift+V: the box reads
  `Ship it` and the Send control turns on. Capture with
  `node scripts/run-log.mjs <slice>-decisions-paste -- herdr-app shot $R/decisions/paste.png`. Do not press Send.
- Toggle, where [inbox.md](inbox.md) started an approved live session and it still waits: select its card in the
  rail, press Red, press the Colour question's answer box, put `Green` on the clipboard and send Ctrl+Shift+V: the box
  reads `Green` and Red is no longer pressed. Capture with
  `node scripts/run-log.mjs <slice>-decisions-toggle -- herdr-app shot $R/decisions/toggle.png`. Do not press Send
  answers.
- Deferral approval (`decisions.deferral`), on a stand-in scene of its own that starts no agent and reaches no GitHub:
  - Make a stand-in repository `$R/standin` with a linked worktree on `job/901`, and install the panel for it. Its
    `scripts/owner-queue.mjs` prints a fixed read as in [board.md](board.md), logs the arguments of every write, fails
    the first `approve-deferral` and lets the next succeed.
  - Open a space whose terminal runs a script that prints `ESC ]7501;state=blocked:app=claude:kind=question BEL` and
    then sleeps, so Herdr lists it as a session waiting on a question.
  - Save `$P/home/data/fabraik-asks/<terminal>/<32 hex>/ask.json` with `format` 1, its `id`, `terminal`, the sleeping
    script's `pid`, `card`, `worktree`, `repository`, `kind` `question`, `toolName` `AskUserQuestion`, `askedAt` and one question that
    follows the deferral form in [the Herdr job reference](../../../../src/.agents/skills/resume/references/herdr-job.md).
  - Read the findings, the sentence on where to answer and the whole "Approval covers" line, uncut, and capture as
    `<slice>-decisions-question`. Press the approving choice: the card stays, its choices stay live, and the refusal
    reads "the approval was not recorded, so nothing was answered" with the cause. Capture as
    `<slice>-decisions-refusal`.
  - Press it again: the choices give way to "Sent; waiting for the job to take it", and the folder holds an
    `answer.json` written `by` `panel`. Both logged writes carry exactly the card, pull request, commit and review the
    line shows.
  - An `answer.json` after the refused press, a logged value that differs from the line, or a line cut short fails the
    proof. The same press on a settings question is not driven here.
  - The same scene with a testing-gaps question (`decisions.testing-gaps`): its question follows the testing-gaps form
    in [the owner-answer reference](../../../../src/.agents/skills/resume/references/owner-answer.md) (the header `Testing gaps`, the options
    `Merge and accept these testing gaps` and `Park the card`, one `Failed:` and one `Untested:` line copied whole, and
    the last line "Approval covers card <n>, <pull request URL>, commit <40 hex> and review <64 hex>."), and its
    stand-in fails the first `approve-deferral` and lets the next succeed. Read both disclosed lines and the whole
    "Approval covers" line, uncut, and capture as `<slice>-decisions-gaps-question`. The first press shows the refusal
    and the folder holds no `answer.json`; capture as `<slice>-decisions-gaps-refusal`. The second press records and
    the choices give way to "Sent; waiting for the job to take it"; capture as `<slice>-decisions-gaps-sent`. Both
    logged writes carry `--kind=testing-gaps` and `--shown` equal to the question text, with exactly the card, pull
    request, commit and review the line shows, and the folder then holds an `answer.json` written `by` `panel`.
- Release warning (`decisions.release-warning`), on the deferral stand-in scene above with its stand-in reader reporting
  a release newer than the installed panel's in the same format: read the `Problem:` line in Decisions and Floor. It
  names both releases and says to rerun the Herdr add-on's setup, and the repository's items still show. Capture as
  `<slice>-decisions-release-warning`. A missing line, or one that shows only one release, fails the proof.
- Unknown approval option (`decisions.unknown-approval-option`), on the same scene with the ask offering `Merge and accept
  these new findings` in place of its approving choice: press it. The panel shows the refusal that says the question
  offers an option this Queue panel does not know, logs no write and leaves no `answer.json` in the folder. Capture as
  `<slice>-decisions-unknown-option`. A press that sends, or a logged write, fails the proof.
- Unrecordable approval (`decisions.unrecordable`), on the deferral stand-in scene above with two asks saved in place of
  one: the first holds `repositoryUnread` in place of `repository`, and the second's one question ends with a line break
  after its approval line. Both cards show in the rail, each with its approving choice. For each card, the frozen
  observation: the approving choice, `<label> for card <n>`, is drawn off in `dim`, is neither solid nor the preferred
  tile, and no other choice is solid or preferred in its place; the muted line `This approval cannot be recorded:
  <cause>` is the first line in its footer. The cause is "the job's repository could not be read, so the approval has
  nowhere to be recorded: <repositoryUnread text>" for the first ask and "the question ends with a line break after its
  approval line" for the second. Capture the first card as `<slice>-decisions-unrecordable`. Press the drawn-off choice:
  nothing is sent, no write is logged and the folder holds no `answer.json`. A press that writes, a choice drawn solid
  or preferred, or a line that is missing or names another cause fails the proof.
- In review merge (`decisions.in-review-merge`), on the Show me first scene, the deferral stand-in scene above with card
  951 on `job/951` and these changes:
  - Its stand-in reader prints `release` as the installed tag and reads a phase file. Before, 951 is In progress with no
    merge item. After, 951 is In review and, while the marker is on, has a merge item with `column` `In review`,
    `reason` `show-me-first`, a decision card and one screenshot. Card 952 sits in Awaiting push with `showFirst` true
    and a merge item with `reason` `show-me-first` and `visual` `none`. 951's `showFirst` reads a marker file.
  - Its read waits while a hold file in the run folder exists. Remove that file as soon as the capture it serves is taken.
  - Its write `show-first --card=951 --state=<on|off>` writes the marker file, appends a line with a sequence number,
    the time in milliseconds and its arguments to a write log, and exits 0.
  - The saved ask's one question follows the marker form in
    [the owner-answer reference](../../../../src/.agents/skills/resume/references/owner-answer.md): "Card 951 is marked
    show-me-first. Did you remove the marker?", the header `Show me first`, and the options `I removed the marker` and
    `Park the card`.
  - With the phase at before, save the ask, under a new id and with the earlier ask folder removed where a step already
    saved one. Once the Inbox's card shows no decision card, set the phase to after and press its "Read it in
    Decisions". The rail holds 951's merge and the menu "Show me first". Select the merge: its `show-me-first` reason, its
    decision card and its screenshot show, and its footer reads "Answer this card at its waiting menu, where the job waits
    for your answer", with no Put aside. Capture as `<slice>-decisions-in-review-merge`. A missing merge item or a Put
    aside fails the proof.
  - The menu's card in Decisions, loading, shown and failed. Once the read has ended, select "Show me first": the same
    reason, decision card and screenshot show. Capture as `<slice>-decisions-marker-shown`. Make the hold file and press
    Refresh: "Reading" stands before the read time and the card keeps them. Capture as
    `<slice>-decisions-marker-loading`, then remove the file and wait for the read to end. Make the failed read as
    [inbox.md](inbox.md)'s marker step does and press Refresh: a "Refresh failed: ..." line shows, the Refresh icon takes
    the blocked colour and the card keeps them. Capture as `<slice>-decisions-marker-failed`, then restore the folder. In
    the last two captures the "Reading" word and the failure line are what is observed, an exception to
    [SKILL.md](../SKILL.md)'s rule to wait for a view's read.
- In review merge with no menu (`decisions.in-review-no-menu`), on the Show me first scene with the phase after, the
  marker on and no saved ask: select 951's merge. Its reason, decision card and screenshot show, and its footer's one
  line reads "Turn Show me first off on the Board to let its job finish its merge.", with no answer box and no Put
  aside. Capture as `<slice>-decisions-in-review-no-menu`. An answer box, a Put aside or another footer line fails the
  proof.
- Switch: press the Floor button, then the Board button; each replaces the view in the one overlay.
- Return: press the x at the header's right end, the Close named "Close overlay". The overlay closes and the Inbox shows.

## Gotchas

- Answer, put aside, keep, drop, pick, Undo and open coordinator write to the live board or start a session. Outside a
  stand-in scene they are unverified here: the run cannot safely write to live data.
- The "Agent unknown" and wait-time lines depend on live claims and asks, so they are not part of the frozen
  observation.
- The "Open Claude Code once", "Open Codex once" and "Open Antigravity once" controls start a coordinator session. Do
  not press them.
- "last fetch unknown" beside "Merged in the last day" is a muted note, not a problem line.
