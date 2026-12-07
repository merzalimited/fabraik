# Decisions

Decisions is an overlay that lists, project by project, the cards that wait on the owner. Each project's tile carries
its Coordinator line, which says what the project's Coordinator is doing or why there is none.

## Sub-features

- `decisions.project`: a tile per project the panel reads, named by its folder.
- `decisions.coordinator`: the Coordinator line, such as "Coordinator working" or "No Herdr space for this project".
- `decisions.waiting`: each waiting card, how long it has waited and the agent that holds it.

## How to get to it (user POV)

- The Decisions control in the Inbox header.
- "Read it in Decisions" on a deliver menu that holds no decision card. Unverified here: the private core runs no
  agent, so no deliver menu waits.
- "N more" at the end of the Board's "Also waiting on you" strip, shown when more than three items from other
  projects wait on the owner and are not yet handled, waiting menus left out. Unverified here: the run reads one
  project, so the strip never shows.

## Driving it with the private sway seat

Preconditions: the Inbox shows after Close on the Board, as in [board.md](board.md).

- Open Decisions: take a fresh `shot`, find the "Decisions" control at the Inbox header's right end, and press it
  with `swaymsg -s $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-decisions -- herdr-app shot
  $R/decisions/view.png`.
- Frozen observation: a tile for `<folder>`, the worktree's folder name, with the Coordinator line "No Herdr space for this project", since the
  private window has no space for the worktree, and no problem line, with Refresh drawn at full strength.
- Failed read: a fresh "Read at" with a `Problem:` line, or "Coordinator state unread: ...". That fails the proof even
  with the tile drawn.
- Return: press Close in the header. The overlay closes and the Inbox shows.

## Gotchas

- Answer, put aside, keep, drop, pick, Undo and open coordinator write to the live board or start a session. They are
  unverified here: the run cannot safely write to live data.
- The "Agent unknown" and wait-time lines depend on live claims and asks, so they are not part of the frozen
  observation.
- The "Open Claude Code once", "Open Codex once" and "Open Antigravity once" controls start a coordinator session. Do
  not press them.
- "last fetch unknown" beside "Merged in the last day" is a muted note, not a problem line.
