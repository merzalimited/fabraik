# Board

The Board is an overlay that shows one project's board in five columns: "Needs you", "Backlog", "Ready to build", "In
progress" and "Merged". Its header holds the view tabs, the project and its Coordinator line, the "Read at" time, Refresh and the
Close icon.

## Sub-features

- `board.columns`: the five columns, each with its cards or its empty line.
- `board.card`: each open card under its column; In progress, In review and Awaiting push cards sit under "In progress".
- `board.missing`: "No board read for this project" where the read holds no board for the project.

## How to get to it (user POV)

- Open board in a project's row on the Floor.

## Driving it with the private sway seat

Preconditions: the Floor shows with a `<folder>` row, as in [floor.md](floor.md), and the job's card `<n>` is In
progress on the board.

- Open the Board: take a fresh `shot`, find "Open board" in the `<folder>` row, and press it with `swaymsg -s $SWAYSOCK
  seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`. The Floor overlay is replaced by
  the Board.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-board -- herdr-app shot $R/board/view.png`.
- Themes: Graphite and Ink are dark and Paper is light; `app.theme` sets only the theme for its own lightness, and the
  window shows the one for its appearance. For Graphite and Ink run `herdr-app do app.theme --name graphite` (then
  `ink`); for Paper run `herdr-app do app.theme --name paper` and set `"appearance": "light"` in
  `$P/home/settings.json`. After each, take a fresh `shot` and check it shows that theme, then run
  `node scripts/run-log.mjs <slice>-board-<theme> -- herdr-app shot $R/board/view-<theme>.png`. Set the appearance
  and theme the run started in back afterwards.
- Frozen observation: the five column heads in capitals, "NEEDS YOU", "BACKLOG", "READY TO BUILD", "IN PROGRESS" and
  "MERGED", each followed by its count except that, while a problem line shows, such as the expected "files differ from
  release <tag>", NEEDS YOU shows "Not every card was read, so more may be waiting on you" in place of its count, card
  `<n>` under "IN PROGRESS", found by its `#<n>` reference, no "No board read for this project", and Refresh drawn at
  full strength.
- Failed read: "No board read for this project", or a fresh "Read at" with a problem line naming the board as
  unreadable. That fails the proof even with the columns drawn.
- Return: press the x at the header's right end, the Close named "Close overlay". The overlay closes and the Inbox shows.

## Gotchas

- Move to Ready, Back to Backlog, Move up, a drag between columns and the Show me first switch write to the live
  board. They are unverified here: the run cannot safely write to live data.
- A press that starts on a card and moves begins a drag. Press and release at the same position.
- The Merged column's note "Not every hidden merge has been checked, ..." is the panel's own caution about collapsed
  merges, not a problem line.
