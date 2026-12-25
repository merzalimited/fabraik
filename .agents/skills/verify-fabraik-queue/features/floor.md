# Floor

The Floor is an overlay that shows every project the panel reads as one row. Each row has the project's name, its
Coordinator line, Open coordinator where the Coordinator runs and its Open board control, then its cards as tiles under
the stage columns "Suggested", "Ready to build", "Building", "Awaiting your yes" and "Merged today". A card's tile opens
its side sheet.

## Sub-features

- `floor.read`: the header's "Read at" time, with Refresh and the close control, an x with "Esc".
- `floor.counts`: the header's view buttons and its waiting, running and merged today counts, as in
  [decisions.md](decisions.md). Merged today equals the count over the "Merged today" stage, or reads "merged today not
  read" where that stage shows no count or the read may be missing or repeating a project's merges.
- `floor.row`: one row per project, named by its folder, with its Coordinator pill, Open board and, where the
  Coordinator runs, Open coordinator.
- `floor.tile`: a card's tile under its stage; an In progress card sits under "Building" with its step bar, and "1 Next"
  marks each project's first Ready card. A card whose question or merge another computer holds is dashed, reads "Parked
  on <machine>" and is left out of "need you" and the waiting count.
- `floor.open-tab`: a Building card's Open tab, and Open job tab in its sheet, each drawn only where the job has an open
  tab.
- `floor.sheet`: a tile opens the card's side sheet, and Esc closes it.
- `floor.receipts`: a waiting merge's sheet lists the job's test receipts under "Test results".
- `floor.full-proof`: a waiting merge's sheet's "Open full proof in Decisions" opens Decisions at that card.

A tile that shows its agent draws the program's icon alone before the card's number, with the program's name as its
tooltip, or the name as a word where Herdr gives no icon.

## How to get to it (user POV)

- The Floor control in the Inbox header.

## Driving it with the private sway seat

Preconditions: the Inbox shows, as in [inbox.md](inbox.md). The job's card `<n>` is In progress on the board, read
with `gh issue view <n> --json projectItems`, and `<folder>` is the worktree's folder name: card 52 and `job-52` when
this page was proved.

- Open the Floor: take a fresh `shot`, find the Floor icon, the second of the four view icons at the right of the Inbox header, then `swaymsg -s
  $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`. The overlay shows.
- Open card `<n>`'s sheet: take a fresh `shot`, find the tile marked `#<n>` under "Building" in the `<folder>` row and
  press it the same way. The side sheet slides in over a shade, headed "<folder> card #<n>".
- Check the [shared sheet design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#shared-side-sheet): its facts match the
  card, evidence is readable, and any action footer remains visible when the body scrolls.
- Close the sheet with Escape, Close and a press outside in separate openings. Each starts a slide out and returns focus
  to the tile. Controls are inert during exit. Reopen during exit and check that the sheet reverses and retains the new
  content and focus after the earlier exit would have finished.
- Open a merged tile and check its real report facts, evidence and fixed action footer in the same way.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-floor -- herdr-app shot $R/floor/view.png`.
- Observation: the shared header, project rows and stage headings match the [Floor design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#floor-view). The row named `<folder>` holds card `<n>` under "Building", with no "Reading" word before the read time and no `Problem:` line. Check stage counts against the visible tiles; a known empty stage shows 0, and an incomplete read omits any unsupported total. An unseen merge under "Merged today" has a 3 px `done` rule; a seen merge has a 2 px `border` rule. Where a merge waits on the owner, its tile under "Awaiting your yes" is lit green. The stand-in
  scene in [board.md](board.md) shows both.
- Failed read: a fresh "Read at" with a `Problem:` line, or a `<folder>` row whose stage cell is a problem line such as
  "Board unreadable: ...". That fails the proof even with the grid drawn.
- Paste, on the stand-in scene in [board.md](board.md), as [SKILL.md](../SKILL.md) says under Paste: open the 901
  tile's sheet and press its answer box. Put `Ship it` on the clipboard and send Ctrl+Shift+V: the box reads
  `Ship it` and its Send control turns on. Select the box's text, put `Merge now` on the clipboard and send
  Shift+Insert: the box reads `Merge now`, once. Empty the clipboard and send Ctrl+Shift+V: the box still reads
  `Merge now`. Capture with `node scripts/run-log.mjs <slice>-floor-paste -- herdr-app shot $R/floor/paste.png`. Do
  not press Send.
- Line breaks: select and delete the box's text, put the two lines on the clipboard, send Ctrl+V and capture
  `$R/floor/paste-ctrl-v.png`; select and delete again, send Ctrl+Shift+V and capture
  `$R/floor/paste-ctrl-shift-v.png`. Both boxes show the same text.

## Gotchas

- The Floor reads the live board through the worktree's `scripts/owner-queue.mjs` as it opens. Draft card titles on
  it are unpublished, so the session covers them on a copy before a capture leaves the worklog.
- The sheet's answer, put aside, Show me first and open coordinator controls write to the live board or start a
  session. They are unverified here: the run cannot safely write to live data.
- Open tab, Open job tab and Open coordinator show only where the job or the Coordinator runs in the window, and the
  private core runs no agent. Where none shows, record each as Untested.
- Press positions come from the latest `shot` only; the row height changes with the board's cards.
- Esc reached the panel through `wtype -k Escape` only while the input probe held its own virtual keyboard. Without
  it, the headless seat has no keyboard and the sheet stays open.
