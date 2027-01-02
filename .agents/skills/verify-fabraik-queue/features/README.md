# Fabraik Queue feature map

The maintained map for verifying the Queue panel. Read [the skill](../SKILL.md) first; each page below is the recipe
for one view.

## Baseline preconditions

- A private headless Herdr launched as the skill's Launch section says: its own compositor, herdr-core
  (`HC_SESSION=<run>`) and home under `/run/user/$UID/<run>/`. Its data starts empty and is removed at
  cleanup.
- The input probe holds a virtual pointer and keyboard on the private display.
- The panel installed from the latest release with `--repository <worktree root>`, so the panel reads one project,
  named by the worktree's folder.
- The doctor's expected output: private `status` answers with layout `fabraik` and no errors, and its space and tab
  differ from the owner's. Private `hc server status` names a pid whose environment holds the private `HC_SESSION`
  and `XDG_RUNTIME_DIR`.
- Seed data is the live board, read only. The job's own card is In progress while the job runs.
- Never drive an instance this run did not start, and never send input to the owner's display.

## Driving conventions

- Press controls with `swaymsg -s $SWAYSOCK seat - cursor set <x> <y>`, then `cursor press button1` and
  `cursor release button1`, at positions read from the latest private `herdr-app shot`.
- Send Esc with `wtype -k Escape` on the private display.
- Take each capture after the identity checks, logged through `node scripts/run-log.mjs`, and record the feature and
  entry point with it.
- Drive the pages in this order, since each starts where the last ends: Inbox, Floor, Board, Decisions, then Settings.
  Settings and the Board's Project settings run in a window started with the fixture [settings.md](settings.md) builds,
  whose fake `gh` answers every `gh` call of that window.

## Pages

- [Inbox](inbox.md): the panel's home view, its Needs you list and the controls that open the other views.
- [Floor](floor.md): every project as a row of stage columns, and a card's side sheet.
- [Board](board.md): one project's five-column board, opened from the Floor, its project dropdown, search box,
  Coordinator line and controls, and the Project settings shortcut among them.
- [Decisions](decisions.md): the rail of waiting cards beside the selected card's reading and proof columns, Handled
  today, the parked cards, a delivery failure, the Lightbox and the Merged today bar.
- [Settings](settings.md): the cap, saved on this machine, and each project's seats, Fresh jobs, Review routes, Owner gates
  and Add-ons, saved to `main` or proposed by pull request, with the stand-in fixture that keeps every save and pull request
  off GitHub.
