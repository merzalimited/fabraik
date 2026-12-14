# Settings

Settings is an overlay that shows and changes the settings the owner may set from the panel. Its pinned scope bar holds
"This machine", with the cap on agents running at once, and one pill for each project, whose seats it lists by runtime. A
fixed footer saves every staged seat of a project to `main` in one commit.

## Sub-features

- `settings.scope`: the scope bar, one pill for "This machine" and one for each project, with "<n> not saved" on a pill
  that holds a draft.
- `settings.cap`: the machine scope's cap box, which saves on Enter with its receipt, and the Enrolled projects card.
- `settings.seats`: a runtime's seat list, its `Changed` chip, the "Changed only (<n>)" filter and the one open seat
  editor with its 3 `accent` bar.
- `settings.save`: the fixed footer, its batch save, its "Saving to main", saved and failed forms and Retry.
- `settings.keys`: Esc and the Tab trap, which still work after a press that disables or removes its own control.

## How to get to it (user POV)

- The Settings control in the Inbox header, or the Settings tab in any view's header.

## Driving it with the private sway seat

Preconditions: the Inbox shows, as in [inbox.md](inbox.md), and these two are set before the window starts, since the
save writes real state:

- `XDG_CONFIG_HOME=$P/config` in `$R/env.sh`, so the cap writes no owner file. Set it before the window starts and
  check `/proc/<pid>/environ` of the window's pid holds it.
- A stand-in project `$R/standin-settings`: a clone of the worktree whose `origin` is a bare clone in `$R`, registered
  with `node scripts/fabraik.mjs herdr <tag> --repository <worktree root> --repository $R/standin-settings`. A save
  then commits to the stand-in's bare origin and never to the real `main`. Because its origin is no GitHub address,
  the save takes the adopter route, which Fabraik's own push gate refuses: give the stand-in's `main` one commit that
  writes `starterDirectDocsGate([])` from `scripts/lib/init-project-files.mjs` to `scripts/gates/pre-push-main`,
  copies `scripts/lib/init-docs-route.mjs` to `scripts/lib/docs-route.mjs` and removes
  `scripts/lib/docs-route.test.mjs`, then fetch it into the bare origin's `main`. Set a local `user.name` and
  `user.email` in the stand-in, since `XDG_CONFIG_HOME=$P/config` hides a git identity kept under `~/.config`. Run the
  install with `GH_CONFIG_DIR` set to the owner's gh folder, which the same setting hides. If `saveToMain` refuses the
  stand-in, stop and report it.

The views, each taken in Graphite as the [Board page](board.md) sets the theme, each followed by the accessibility audit
as [the visual reference](../../resume/references/visual.md#driving-visual-work-and-the-accessibility-audit) says:

- Open Settings: take a fresh `shot`, find "Settings" in the Inbox header and press it with `swaymsg -s $SWAYSOCK seat -
  cursor set <x> <y>`, `cursor press button1` and `cursor release button1`. The overlay shows with a "Read at" time and no
  "Problem:" line other than the expected ones. It opens on "This machine", so press the stand-in's scope pill, then
  capture the project view with
  `node scripts/run-log.mjs <slice>-settings-project -- herdr-app shot $R/settings/project.png`.
- Expanded Claude oracle: choose the Claude Code runtime, press Edit on oracle. Its row takes the `popover` fill under a 3
  wide `accent` bar and reads Collapse; the editor shows the release default, Reset to default, Model, Effort with all
  five levels and Turns with its cap of 90. Capture as `<slice>-settings-oracle`.
- Expanded Codex builder: choose Codex, press Edit on builder. The editor has no Turns row and reads "Codex seats carry
  no turn limit." Capture as `<slice>-settings-builder`.
- Machine view with a cap save: press the "This machine" pill, type a number in the cap box and send Enter. The receipt
  reads "Saved on this machine. Applies at once.", and `$P/config` holds the cap while the owner's own config is
  untouched. Check the Enrolled projects card names the stand-in with its clone path and "Open settings". Capture as
  `<slice>-settings-machine`.
- Batch save: in the stand-in's scope change a seat on each runtime. The footer names both seats with "Applies to next jobs;
  running jobs stay pinned." and the saved count on Save. Press it: "Saving to main", then "Saved to main as <7
  characters>", and the stand-in's bare origin holds one new commit on `main`, read with a plain `git log`. Capture as
  `<slice>-settings-save`.
- Failure and Retry: stage a seat change, move the stand-in's bare origin aside and press Save. The footer reads "Save
  failed: <text>" on the `blocked` bar with Retry and keeps the draft. Restore the bare origin and press Retry; it
  saves. Capture each as `<slice>-settings-failed` and `<slice>-settings-retry`.
- Esc, Tab and focus: with a seat open, Esc collapses it and focus returns to its Edit; a second Esc closes the overlay.
  Tab and Shift-Tab wrap at the view's ends and never reach the window behind it. After a pointer Save, Retry, Discard
  or Reset, Esc still collapses or closes. When the overlay closes, the keyboard stays with Herdr.
- Check the [Settings design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#settings-view): the footer sits outside the scrolling
  column, so no control, the open editor's turns problem included, is beneath it, and seat names, paths and hashes are in
  the interface font.
- Failed read: "Problem:" lines for the stand-in or the cap that the stand-in did not provoke fail the proof, and so
  does a Save that wrote to the real `main`.
- Return: press the x at the header's right end, the Close named "Close overlay".
