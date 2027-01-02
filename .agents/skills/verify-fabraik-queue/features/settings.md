# Settings

Settings is an overlay that shows and changes the settings the owner may set from the panel. Its pinned scope bar holds
"This machine", with the cap on agents running at once, and one pill for each project. A project's scope names the Home that
manages its settings or shows its own seats by runtime, then Fresh jobs, Review routes, Owner gates and Add-ons. Seats
save to `main` in one commit from a footer. A choice in Fresh jobs, Review routes or Owner gates saves to `main` where `main` takes it directly
and otherwise opens a protected pull request. Add-ons always open one pull request. The project's scope lists its open settings
pull requests. [The Settings design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#settings-view) describes each part.

## Sub-features

- `settings.scope`: the scope bar, one pill for "This machine" and one for each project, with an amber "<n> unsaved"
  pill on a scope that holds a draft and on no other.
- `settings.unsaved`: the slim row under the header, "Settings" and then "Everything is saved" or "<n> unsaved in
  <names>", and the header's Settings button, which carries the same count as an amber pill while a draft stands.
- `settings.cap`: the machine scope's cap box, which saves on Enter with its receipt, and the Enrolled projects card.
- `settings.seats`: a runtime's seat list, its `Changed` chip, the "Changed only (<n>)" filter and the one open seat
  editor with its 3 `accent` bar.
- `settings.save`: the seats footer, drawn only with a staged seat, a running save or a result, its batch save, its
  "Saving to main", saved and failed forms, Retry, and the Undo that puts the old values
  back as unsaved edits.
- `settings.fresh`: Fresh jobs, the default job runtime, with its direct save.
- `settings.routes`: Review routes, the supplemental reviewer and the Antigravity Claude fallback with its Model and
  Effort.
- `settings.gates`: Owner gates, Wait for you and Plan approval, with the direct save, its Undo and the held choice.
- `settings.addons`: Add-ons, its five facts and the editor that opens one pull request.
- `settings.pulls`: a project's settings pull request lines, from Pending to Applied.
- `settings.keys`: Esc and the Tab trap, which still work after a press that disables or removes its own control, the
  keyboard Edit and Collapse hand to each other, and the scrolling of each focused control into view.

## How to get to it (user POV)

- The Settings control in the Inbox header, or the Settings button in any view's header.
- "Project settings" in a Board's Coordinator controls, which [board.md](board.md) drives.

## The fixture: stand-in projects, a stand-in Home and a fake `gh`

The settings commands read a project's `main` from its `origin`, open pull requests through `gh` and judge an enrolled
project through its Home. The fixture gives them stand-ins for all three, so a save or pull request lands in a bare
repository in `$R` and nothing reaches GitHub. Build it before the window starts, in this order:

1. **Stand-in project.** The git guard keeps commits to a linked worktree on its own branch, so build each stand-in's
   history in one. Clone the worktree to a seed clone and add `$R/build` to it with `git worktree add ../build -b build`.
   Commit there one change that writes `starterDirectDocsGate()` to `scripts/gates/pre-push-main`, executable, and
   `starterLanePolicy([])` to `.agents/lane-policy.json`, both from `scripts/lib/init-project-files.mjs`, and makes
   `package.json`'s `lint` script `node -e ""`. The bare origin is `$R/ssh/standin/settings`. Fill its `main` by a fetch
   run in it, `git fetch ../../../build build:main`.

   `$R/fake-ssh` serves the GitHub-shaped `git@github.com:standin/settings` from that bare repository, as
   `withSaveRemote` in `scripts/lib/settings-save.test.mjs` does. Write `$R` in it as the full path. The command git
   passes last is such as `git-upload-pack 'standin/settings'`:

   ```sh
   #!/bin/sh
   for command; do :; done
   cd "$R/ssh" && exec sh -c "git ${command#git-}"
   ```

   `$R/standin-settings` is a clone of that address, made with `git clone -c core.sshCommand=$R/fake-ssh -c
   ssh.variant=simple` and `-c` for a local `user.name` and `user.email` (`XDG_CONFIG_HOME=$P/config` hides a git
   identity kept under `~/.config`). Give it an executable `node_modules/.bin/eslint` that only exits 0, since the
   starter gate runs it.

   A GitHub-shaped address gives the pull commands a host to name, and the origin names a repository other than the
   manifest's, so the save takes the adopter route, which Fabraik's own push gate refuses. If `saveToMain` refuses the
   stand-in, stop and report it.
2. **Stand-in Home.** `$R/standin-home` is built as the stand-in project is, with the bare origin `$R/ssh/standin/home`
   and the origin `git@github.com:standin/home`. Keep the installed `client` for saves. Its entry in the Home's
   `.agents/home-projects.json` has `"name": "client"`,
   `"path": "$R/standin-home/projects/client"`, `"repository": "standin/client"`, `"repositoryId": "R_standin_client"`,
   `"board": { "tracker": "github", "owner": "standin", "project": 1 }` and `"coordinated": true`. That path is a third
   clone, built like the stand-in project with the bare origin `$R/ssh/standin/client` and the origin
   `git@github.com:standin/client`.

   Add a second entry with the same board and coordination flag, replacing `client` with `zero` in the name, path,
   `repository` and `repositoryId`. Give `$R/ssh/standin/zero` a `main` branch with one empty commit and clone
   `git@github.com:standin/zero` through the same `$R/fake-ssh` command into `$R/standin-home/projects/zero`. Leave the
   checkout and `main` free of any Fabraik installation.
   Register the worktree, the stand-in project and the Home with `node scripts/fabraik.mjs herdr <tag> --repository
   <worktree root> --repository $R/standin-settings --repository $R/standin-home`. The panel reaches `client` through the
   Home, and the pair `--project=client --clone=$R/standin-home/projects/client` aims the Home's settings command at it.
3. **Fake `gh`.** `$R/fake-gh.cjs` reads its state from `$R/gh-state.json`, which the drive edits, and records every call
   in `$R/gh-calls.log`. It answers these calls, where `<owner>/<name>` is the repository the origin names, and fails every
   other with `fake gh: unexpected call <arguments>` and exit 1:

   | Call | Answer |
   |---|---|
   | `repo view --json id,nameWithOwner,defaultBranchRef -- <origin>` | `{ id, nameWithOwner, defaultBranchRef: { name: "main" } }`, the name read from the origin address |
   | `pr create --repo github.com/<owner>/<name> --head settings/<hex> --base main --draft ...` | the next number `<n>`: it sets `refs/pull/<n>/head` in `$R/ssh/<owner>/<name>` to the branch's commit, records the pull request open and prints `https://github.com/<owner>/<name>/pull/<n>` |
   | `pr list --repo ... --state open --base main --limit 1000 --json number,headRefName,isCrossRepository` | one row for each open pull request, `isCrossRepository` false |
   | `pr view <n> --repo ... --json ...` | `number`, `state` (`OPEN`, `CLOSED` or `MERGED`), `isDraft`, `baseRefName` `main`, `headRefOid`, `isCrossRepository` false, `mergedAt` set only where merged and `mergeCommit` `{ oid }` or null |
   | `api repos/<owner>/<name>/commits/<head>/status?per_page=100 --hostname github.com` | `{ sha, total_count, statuses }` from the state file for that head, none where it holds none |
   | `api graphql` with `projectV2(number:` in the query | an empty board, from `leanBoardPage([])` in `scripts/lib/board-fixtures.mjs`, under the queried owner and number |
   | `api graphql` with ` issues(first:100, after` in the query | one page with no issues |
   | `api user`, `api users/standin` and `api rate_limit` | `standin`, `Organization` and a limit with calls left |

   `BOARD_TOOLKIT_GH` in `$R/env.sh` names it as a JSON array of strings, such as `["node", "$R/fake-gh.cjs"]` with the
   path written out. Set `XDG_CONFIG_HOME=$P/config` there too, so the cap writes no owner file. The board answers let
   the Floor and each stand-in's Board draw. Any `fake gh: unexpected call` problem line belongs to the fixture
   and is no failure of Settings. The frozen observations of the other pages do not apply to this window: start it for
   this page, the Board's Project settings and the `zero` check in [Decisions](decisions.md).
4. **Bootstrap.** The panel install alone uses the real `gh`: run it with `env -u BOARD_TOOLKIT_GH` and `GH_CONFIG_DIR` set
   to the owner's gh folder, which `XDG_CONFIG_HOME=$P/config` hides, so `gh` verifies and loads the release with reads
   only. Record it as bootstrap in the receipts. Copy the `release` object from `$P/home/fabraik-queue/machine.json`
   into the stand-in Home's local `.agents/factory-manifest.json`, keeping the rest of that manifest intact. From
   the window's start every settings call meets the fake.
5. **Isolation proof.** Before the first press, read `/proc/<pid>/environ` of the window's pid. It holds `XDG_CONFIG_HOME`
   and `BOARD_TOOLKIT_GH` naming the fake, and none of `GH_CONFIG_DIR`, `GH_TOKEN` and `GITHUB_TOKEN`. Each stand-in's
   `origin` names no host git can reach but through `$R/fake-ssh`. Any call in `$R/gh-calls.log` the drive did not
   cause, or a change to a real `main`, fails the proof.

Take a pull request from Pending to Applied in this order, since each step is what the next one reads:

1. Open the pull request from the panel. The fake records it open and the line reads Pending.
2. Approve it. Run `node scripts/settings.mjs status --pull=<n> '--project=client' '--clone=<path>'` in the Home, which
   prints `hold: owed at <head>, policy <hex>`. Add to the state file, for that head, the status entry
   `{ context: "fabraik/owner-settings", state: "success", description: "Owner approved settings change at policy <hex>" }`.
3. Merge it for real, in the linked worktree's repository. In `$R/build`, run `git fetch ../ssh/standin/client
   main:client-main settings/<hex>:client-<n>` and `git worktree add ../merge<n> client-main`. In `$R/merge<n>`, run
   `git merge --no-ff -m "Merge pull request #<n>" client-<n>`, which makes a merge commit carrying the settings. In
   the bare `$R/ssh/standin/client`, run `git fetch ../../../merge<n> client-main:main`.
4. Only then have the fake report the pull request `MERGED` with that commit as `mergeCommit`, and press Refresh.

Reporting the merge before step 3 reads "merged, but main does not hold this change", by design.

## Driving it with the private sway seat

Preconditions: the Inbox shows, as in [inbox.md](inbox.md), and the fixture above is built and running. These save real
state, so the window starts only with the fixture's `$R/env.sh`.

The views, each taken in Graphite, and the project, oracle, seat receipt, seat Undo and routes views in Ink and Paper
too, as the [Board page](board.md) sets the theme, each followed by the accessibility audit
as [the visual reference](../../../../src/.agents/skills/resume/references/visual.md#driving-visual-work-and-the-accessibility-audit) says:

- Open Settings: take a fresh `shot`, find the Settings icon, the last of the four view icons in the Inbox header, and press it with `swaymsg -s $SWAYSOCK seat -
  cursor set <x> <y>`, `cursor press button1` and `cursor release button1`. The overlay shows with a "Read at" time and no
  "Problem:" line other than the expected ones. It opens on "This machine", so press the stand-in's scope pill, then
  capture the project view with
  `node scripts/run-log.mjs <slice>-settings-project -- herdr-app shot $R/settings/project.png`.
- Expanded Claude oracle: choose the Claude Code runtime, press Edit on oracle. Its row takes the `popover` fill under a 3
  wide `accent` bar and reads Collapse; the editor shows the release default, Reset to default, Model with
  "Claude Opus", "Claude Sonnet", "Claude Haiku" and "fable" over "Saves as fable. Claude Code picks the version when a
  job starts, normally the newest your account offers.", Effort with all five levels and Turn limit with its cap of 90.
  Capture as `<slice>-settings-oracle`.
- Expanded Codex builder: choose Codex, press Edit on builder. The editor names exact models, such as
  "gpt-6.1-terra", has no Turn limit row and reads "Codex seats carry
  no turn limit." Capture as `<slice>-settings-builder`.
- Machine view with a cap save: press the "This machine" pill, type a number in the cap box and send Enter. The receipt
  reads "Saved on this machine. Applies at once.", and `$P/config` holds the cap while the owner's own config is
  untouched. Check the Enrolled projects card names `client` with its path and "Open settings". Capture as
  `<slice>-settings-machine`.
- In the same card, check that `zero` shows its clone path and "Manage seats and workflow settings in the Home at
  $R/standin-home." with the full path. Press its "Open settings", then Refresh. Before and after Refresh, `zero`
  stays selected and shows the same guidance without a repair or update warning, editor, Save button or pull request
  controls. Check that `$R/gh-calls.log` has no pull request read for `standin/zero`. Capture as
  `<slice>-settings-zero`. Select `client` and check that its seats and settings choices are editable.
- Batch save: in the stand-in's scope change a seat on each runtime. Its scope pill reads "2 unsaved", each runtime
  "1 unsaved", and no other scope carries a pill. The footer names both seats with "Applies to next jobs;
  running jobs stay pinned." and the saved count on Save. Press it: "Saving to main", then "Saved to main as <7
  characters>", and the stand-in's bare origin holds one new commit on `main`, read with a plain `git log`. Capture as
  `<slice>-settings-save`. Once "Read at" moves, the receipt adds "Undo puts the old values back as unsaved edits." and
  "Undo". Capture as `<slice>-settings-seat-receipt`. Press Undo: the footer stages both old values, the keyboard
  outline is on Save, and the bare origin and `$R/gh-calls.log` hold nothing new. Capture as
  `<slice>-settings-seat-undo`. Press Save: one more commit lands on `main` with the old values. A failed Refresh takes
  Undo and its line away until a read succeeds. With no seat staged, no save running and no result the footer is not
  drawn. An Undo that writes to `main` itself or opens a pull request fails the proof.
- Failure and Retry: stage a seat change, move the stand-in's bare origin aside and press Save. The footer reads "Save
  failed: <text>" on the `blocked` bar with Retry and keeps the draft. Restore the bare origin and press Retry; it
  saves. Capture each as `<slice>-settings-failed` and `<slice>-settings-retry`.
- Fresh jobs (`settings.fresh`): in the stand-in's scope, below the seats, find the heading "Fresh jobs" and its note
  "The next fresh start reads this." Default job runtime offers "Default", "Claude Code" and "Codex", with Default
  chosen and a help line that begins "A fresh job uses its coordinator's runtime." Capture as
  `<slice>-settings-fresh-default`. Press Codex: the help line begins "A fresh job starts on Codex", the setting carries
  "Unsaved", no option carries a chip and the footer reads "Saves directly to main" over "Save to main". Capture as
  `<slice>-settings-fresh-staged`. Press Save: "Saving to main", then "Saved to main as <7 characters>" with no Undo,
  and the bare origin of that project holds one new commit on `main`. Capture as `<slice>-settings-fresh-saved`. Then
  choose Default and save: one more commit lands on `main` and its settings file no longer holds `defaultJobRuntime`. A
  pull request, a chip, an Undo or a key left in the file after Default fails the proof.
- Routes (`settings.routes`): in the stand-in's scope, below the seats, find the heading "Review routes" and its note
  "Running jobs read this at their next review." Supplemental reviewer offers "Default seat" and "gemini-4-neon-high
  on Antigravity". Under Antigravity Claude fallback, Off reads "No Claude pass runs on Antigravity." and what takes
  over. Capture as `<slice>-settings-fallback-off`. Press Claude Sonnet 5.5 under its Model: an Effort row of Low,
  Medium and High appears, the help says Claude Sonnet 5.5 reviews through Antigravity first, then "Saves as
  claude-sonnet-5-5-<effort>", the setting carries "Unsaved" and each option whose
  choice would change the saved model carries the chip "requires protected PR + owner approval". Press Off: the Effort
  row goes. The footer for a model reads "Changes the fallback: requires your approval" over "Open protected settings
  pull request", with a ghost control named "Discard changes to Review routes". Press the supplemental reviewer's second
  option instead: the footer reads "Saves directly to main" over "Save to main", and its receipt shows no Undo. Capture
  as `<slice>-settings-routes`. A changed model with no chip, an Effort row beside Off, or a direct save of a model
  fails the proof.
- Gates (`settings.gates`): find "Owner gates" and its note "Running jobs read this at delivery." Tighten Wait for you
  (or turn Plan approval on): the footer reads "Tightens: saves directly to main" over "Save to main" and the option has
  no chip. Capture as `<slice>-settings-gates-tighten`. Press Save: "Saving to main", then "Saved to main as <7
  characters>" with an outlined "Undo (opens protected PR)", and the bare origin of that project holds one new commit on
  `main`. Capture as `<slice>-settings-gates-receipt`. Press Undo: "Opening the pull request", then a pull line that
  reads Pending, and `main` is unchanged. Loosen a setting: its option carries the chip, the footer reads "Loosens:
  requires your approval" over "Open protected settings pull request", and `main` is unchanged until the pull request
  merges. Capture as `<slice>-settings-gates-loosen`. Stage a tightening and a loosening together: Save takes the
  tightening and the footer says "<names> needs your approval, so it stays here and goes by pull request next." A
  loosening that moves a bare `main`, an Undo with no saved tightening before it, or a receipt that names a commit the
  bare origin lacks fails the proof.
- Pulls (`settings.pulls`): take a pull request through the order in the fixture. After the opening the line begins
  "Pull request #<n> opened" and says "Pending (awaiting owner approval). Applied once read back from main.", with the
  changes as "<Label>: <from> to <to>." and an outlined "View pull request #<n>". Capture as
  `<slice>-settings-gates-pending`. After the fake approves it and Refresh reads again: "approved, waiting to merge.
  Applied once read back from main." After the real merge and the fake's `MERGED`, Refresh reads "applied. Read back from
  main." Capture as `<slice>-settings-gates-applied`. On a second pull request, once the fake reports `MERGED`, close
  Settings and open it again in place of pressing Refresh: the reopened view asks for that pull request by number, so it
  reads Applied though the open list no longer holds it. Set the fake's state to `CLOSED` on a third: "closed without
  merging. Nothing changed." Make the fake fail `pr view` for one: "Problem: pull request #<n> could not be read: <cause>.
  Refresh to try again." with no button. Do not press "View pull request": it opens a browser. A line that reads Applied
  before the merge commit is on the bare `main`, a button on an unread line or a reopened view that never reads a merged
  pull request to Applied fails the proof.
- Add-ons (`settings.addons`): find "Add-ons" and its note "Changed by pull request with your sign-off." The card lists
  Runtimes, Herdr, Greptile, Docs site and Cross-family review with the values `main` holds. Capture as
  `<slice>-settings-addons`. Press "Open pull request": the editor opens in the card foot with a toggle for each runtime,
  one for each other add-on and "Change an add-on to open a pull request." The solid button is off. Turn one runtime off:
  the other runtime's toggle can no longer be pressed, cross-family review turns off and cannot be turned on, and the line
  "A project runs at least one runtime. Cross-family review needs both, so it is off." shows. Turn it back on, then
  choose Cross-family review On again before changing Greptile, since turning a runtime back on leaves it off, or the
  button counts two changes. Then change Greptile: the button reads "Open pull request with 1 change". A runtime with a seat
  that holds a saved change takes no press while it is on, and a line under the toggles names the seat. Capture as
  `<slice>-settings-addons-editor`. Press Esc: the editor closes and focus returns to "Open pull request"; `$R/gh-calls.log` holds no `pr create` yet. Open the editor
  again, change Greptile and press the solid button: "Opening the pull request", then a pull line, and with this
  stand-in's adopter origin the receipt adds "This draft holds only the settings change. Its checks cannot pass until a
  job follows "Settings chosen at install" in the update guide on its branch." That line is gone after Refresh while the
  pull request is still pending. A `pr create` call before the solid press, or the branch line with no opening receipt,
  fails the proof.
- Esc, Tab and focus: with a seat open, Esc collapses it and focus returns to its Edit; a second Esc closes the overlay.
  Tab and Shift-Tab wrap at the view's ends and never reach the window behind it. After a pointer Save, Retry, Discard
  or Reset, Esc still collapses or closes. When the overlay closes, the keyboard stays with Herdr.
- Keys (`settings.keys`): by keyboard alone, press Edit with Enter and see the outline on Collapse. Tab through every
  control of the project scope to its end and Shift-Tab all the way back. Each focused control is in view, exactly one
  control is outlined at a time, and neither direction stops short. Esc and Collapse each return the outline to Edit.
  Two controls outlined together, a Tab that moves nothing or an outline out of sight fails the proof.
- Check the [Settings design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#settings-view): the seats footer sits outside the
  scrolling column and each group's footer inside its card, so no control, the open editor's turns problem included, is
  beneath one, and seat names, paths and hashes are in the interface font.
- Failed read: "Problem:" lines for the stand-in or the cap that the stand-in did not provoke fail the proof, and so
  does a Save that wrote to the real `main`.
- Not driven here: the "Update the Home first" and "Update it first" lines need a project on an older release, and the
  line "<n> more open settings pull requests are not shown here." needs more than twelve open ones. Both stay
  unverified.
- Return: press the x at the header's right end, the Close named "Close overlay". Opened from a Board's Project
  settings it is named "Close settings and return to the Board", as [board.md](board.md) drives.
