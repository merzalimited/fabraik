# Inbox

The Inbox is the Fabraik Queue panel's home view. It opens in the panel area of the `fabraik` layout and lists the
sessions that need the owner, the stopped or parked jobs and the open weekly retros as cards on a recessed list, then
the running sessions under Running as boxes and one Handled today line that opens to the answered asks as flat rows. Its
header holds the icon buttons that open the other views, Refresh and Close.

## Sub-features

- `inbox.header`: the hero, "<n> need you" while a session, a stopped job or a retro waits and "Inbox" when none does,
  behind a round dot; then the Decisions, Floor, Board and Settings icon buttons, each opening its view over the window,
  Refresh, and the x and "Esc" close control.
- `inbox.hide`: the close control and Esc each hide the panel, and the Inbox button shows it again.
- `inbox.needs`: the Needs you cards, each with its kind's coloured bar and pill, or "Nobody needs you. N running."
  when nothing waits, or "No session needs you. N running. Some projects were not read." while the saved queue has a
  problem, and neither while nothing waits but the waiting menus are being read or the stopped jobs cannot be read. While the queue loads it reads "Reading the queue", and with none saved "No queue read yet".
- `inbox.retro`: an open weekly retro's card, with "Open in Decisions".
- `inbox.stopped`: a stopped or parked job's card, with its project, card number, summary, "Open job tab" and "Open
  Coordinator". A stopped job with a waiting question shows as that question, and a blocked one with none as this card
  alone. "Open job tab" also reaches an open pane whose agent has ended. It leaves once the job works, its label is
  cleared or its terminal is retired.
- `inbox.unrecordable`: an approving tile of a Needs you card the queue cannot record, drawn off with its cause.
- `inbox.marker`: a Show me first marker question's Needs you card: while the Inbox reads for its decision card, where
  it finds none or fails, once it shows the card, and where the job asked about the saved version or another.
- `inbox.pull-link`: the open pull requests of a Needs you card's board card, each a link under its meta line.
- `inbox.handled`: the Handled today line. Answer a card, see it leave Needs you and be counted on the line, open the
  line to its row with its receipt and the time it was asked, and press its Undo where one is offered.
- `inbox.running`: the Running section. A job's row shows its space and card number, its card's title, a bar of four steps,
  the step's word and how long it has run; any other session's row shows its space and tab. Open is each row's one control.
- `inbox.problems`: a problem line for each read that failed, such as "Queue cache unreadable: ...", "Waiting menus
  unread: ..." or "Refresh failed: ...".

## How to get to it (user POV)

- After the install's switch to the `fabraik` layout, press the Inbox button beside Files in the tab bar. The Inbox
  opens in the panel area at the window's right.
- Close on a Decisions, Floor, Board or Settings overlay returns to it.

## Driving it with the private sway seat

Preconditions: the private window from [SKILL.md](../SKILL.md) is launched and installed, the doctor passes, and its
`status` reads layout `fabraik`.

- Open the Inbox: take a fresh `shot`, find "Inbox" in the tab bar's right end, and press it with `swaymsg -s
  $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`.
- Read the view: run the identity read-back, then `herdr-app shot $R/inbox/view.png`, logged as `node scripts/run-log.mjs
  <slice>-inbox -- herdr-app shot $R/inbox/view.png`, and look at the picture.
- Frozen observation: the hero "Inbox" behind its dot, the four view icons, the Refresh icon and the close control's x
  and "Esc", on one line with nothing overlapping or cut off; "Nobody needs you. 0 running." at the top of the recessed
  list, since the private core runs no agent, and no problem line. On a scene whose saved queue holds a problem or an
  open retro, expect the line or card that `inbox.needs` and `inbox.retro` name instead. Board is drawn off while the
  saved queue lists no project. The Running
  heading and the Handled today line are each drawn only when they have a row. Where a deliver ask waits, its "Awaiting your yes" chip is green, and a chip's text
  is in its role's text shade on the chip tint. This proves the entry point and the empty display only: the Inbox draws the
  same text before its waiting-menu read returns, so that read is unverified here.
- Failed read: a problem line such as "Queue cache unreadable: ..." or "Waiting menus unread: ..." in place of or above
  the list. That fails the proof even with the header drawn.
- Refresh: rest the pointer on the Refresh icon and take a `shot`: its tooltip reads "Refresh, last read" with a time,
  or "Refresh" before any read. Press it: the icon takes the working colour while the read runs, then returns to its rest
  colour, or takes the blocked colour above a "Refresh failed: ..." line. The panel stays open and no view opens.
- Views: press each of the four icons in turn, from the left: Decisions, Floor, Board and Settings open over the window,
  and Esc closes each, leaving the panel open.
- Hide (`inbox.hide`): press the close control, then take a fresh `shot`: the panel is gone. Press the Inbox button and
  it is back. Press inside the panel, press Esc and check the same. Where a card has an answer box, type a draft first:
  Esc from the box hides the panel, and the draft is still there when it returns.
- Retro (`inbox.retro`), on a scene whose saved queue holds an open weekly retro: the hero counts it, and its card, after
  any session's, shows the "Weekly retro" chip, the project's folder name, the title and "Open in Decisions" alone. Press
  that: Decisions opens over the window and reads. Capture the card as `<slice>-inbox-retro`.
- Stopped jobs (`inbox.stopped`): start three stand-in job terminals as the Running drive does, each reporting `done`,
  with cards of the scene's board, the label `fabraik.space=<space id>` and `fabraik.stopped=` set to `unknown`, `report`
  and `parked`. In place of `$R/job.sh`, each runs `sh $R/stopped.sh $P/work-<n>`, where `$R/stopped.sh` holds `printf
  '\033]7501;state=done:app=claude\007'`, `while [ ! -e "$1" ]; do sleep 1; done`, `printf
  '\033]7501;state=working:app=claude\007'` and `sleep 3600`, each on its own line; `<space id>` is what `space.new`
  prints. The hero counts three, and each card shows its Stopped or Parked pill, project, card number, summary and two
  controls. A card's title, and "Open Coordinator", need a saved queue: where none is saved, the control reads "No board
  read for this project" until Refresh has run once. Press "Open job tab": that tab is selected. "Open Coordinator" is on,
  or its reason shows under it; do not press it where it would start a real Coordinator. Capture as
  `<slice>-inbox-stopped`. Then clear one label with `hc label <address> fabraik.stopped=`, make one report `working`
  with `touch $P/work-<n>`, and end one with `hc kill <address>`: each card leaves without Refresh. Capture as
  `<slice>-inbox-stopped-cleared`. Close each terminal with `hc kill` and `hc rm`.
- Look of a card, where a session waits: a bar and pill in one role per kind, anchors in monospace, the agent's icon after the
  space and tab, a footer band under the card's body, and quiet ghost controls. Check the kind against the mapping in the design system's Queue
  panel. A drive that cannot meet a waiting agent leaves this unverified.
- Unrecordable approval (`inbox.unrecordable`), on the stand-in scene of [decisions.md](decisions.md) with its two asks in
  Needs you. The card of the `repositoryUnread` ask shows its approving tile drawn off: the label in `dim` on a `border`
  outline, not outlined in `ansi5` on the faint tint, and no tile solid in its place. The muted line `This approval
  cannot be recorded: <cause>` is the first of the card's answer lines, with the cause the Decisions step names. Press
  the drawn-off tile: nothing happens, and the folder holds no `answer.json`. Capture the card as
  `<slice>-inbox-unrecordable`. The card of the question that ends with a newline is checked the same way, without a
  capture.
- Marker question (`inbox.marker`), on the Show me first scene of [decisions.md](decisions.md). The Inbox reads the
  queue by itself as the ask arrives, so set the phase file to before and make the hold file first, then save the ask.
  - Loading: the card shows the Question pill, card 951 with no title, a spinner and "Reading the decision card" in its
    well and the tiles `I removed the marker` and `Park the card`, with no "Retry" and no "Read it in Decisions".
    Capture as `<slice>-inbox-marker-loading`, then remove the hold file at once.
  - No card: once the read ends, the well reads "No decision card is shown here for card 951: the saved queue holds none
    for it", and "Retry" and "Read it in Decisions" show beside the tiles. Capture as `<slice>-inbox-marker-before`.
  - Failed: move `$P/home/fabraik-queue/reports` aside where it exists, make a plain file at that path and press
    "Retry". The well reads "Decision card not read: " and a cause saying the `reports` path is not a real folder,
    "Retry" and "Read it in Decisions" stay, and a "Refresh failed: ..." line tops the list. That line is what this
    capture observes. Capture as `<slice>-inbox-marker-failed`. Remove the plain file and move the folder back.
  - Shown: set the phase to after and press "Retry". Once the read ends, the card shows the title, the `show-me-first`
    reason, the decision card and the screenshot in its well, with no "Retry" and no "Read it in Decisions". Capture as
    `<slice>-inbox-marker-after`. Press the screenshot: the Lightbox opens at it, as [decisions.md](decisions.md) says, and
    Escape closes it alone and leaves the Inbox showing, with the keyboard on the screenshot.
  - A merge drawn while the phase is before, a control drawn while the read runs, or "Retry" or "Read it in Decisions"
    still drawn once the card shows, fails the proof.
  - Exact version: have the stand-in read give 951's merge a `head` and an `identity` and append a line to a read log
    each time it runs, then press Refresh. With the earlier ask folder removed, save the ask under a new id with a
    `version` of that `head` and `identity`. The card shows the title, the decision card and the screenshot, with no
    "Retry", and the read log gains no line. Capture as `<slice>-inbox-marker-exact` and record the read count.
  - Other version: save it again the same way with another 40 hex `head`. Once the one new read ends, the well reads
    "The saved decision card is not the version the job asked about", with no title, decision card or screenshot, and
    "Retry" and "Read it in Decisions" show beside the tiles. Capture as `<slice>-inbox-marker-other-version`.
  - Repeat Exact version and Other version with the [enrolled Codex job](#enrolled-codex-job). Only the project's
    decision card and screenshot may appear under its question. Check the same refusal with just the screenshot hash
    changed in the ask. Replace `version` with `versionUnread` and a cause. The well shows "The job could not read the
    version it asked about" and that cause in place of the decision card and screenshot.
- Pull request links (`inbox.pull-link`), where a waiting card's board card has open pull requests: a row under its meta
  line holds "PR #<n>", or "PR #<n>, draft", for each, the same links its Decisions card shows, or "No pull request link:
  <cause>" where the read gives no address. Do not press one in a stand-in scene, since it opens the owner's browser.
- Handled, where a session waits: press an answer, then take a fresh `shot`. The card has left Needs you, the hero no
  longer counts it, and the closed Handled today line counts it. Press the line: its Handled row shows the receipt and
  "Asked" with a time, with no Undo, since a sent answer cannot be taken back. Press the line again and the row goes.
  Where the queue refuses the answer, the card stays with "<button> failed: the queue refused it", without the refusal's own words.
- Dismiss, where an undelivered handoff waits: press Dismiss, then take a fresh `shot`. The card has left Needs you
  and the Handled today line counts one undoable. Press the line: its Handled row shows a ghost Undo. Press Undo and the card returns to Needs you.
- Running (`inbox.running`), on a stand-in board read as [board.md](board.md) describes, whose cards include three In
  progress. The rows need no agent: each is a sleeping terminal that carries a job's labels and reports itself working.
  - Write `$R/job.sh`, which holds `printf '\033]7501;state=working:app=claude\007'` and then `sleep 3600`. Take `<time>`
    from `date -u -d '-42 minutes' +%Y-%m-%dT%H:%M:%SZ`.
  - Open a space on the stand-in board's folder with `herdr-app do space.new --name running-check --folder <folder>`,
    then start three terminals with the private environment, each with its own name and card: `hc run --bg --name <name>
    --cwd <folder> --label fabraik.role=job --label fabraik.card=<n> --label fabraik.runstart=<time> sh $R/job.sh`. The
    first has no delivery label, the second adds `--label 'fabraik.delivery={"phase":"waiting"}'` and the third adds
    `--label 'fabraik.delivery={"phase":'`. Give each a pane with `herdr-app do terminal.keep --terminal <terminal>`.
  - The first row reads Building with one segment passed and the second in the working colour; the second reads Proof
    ready with two passed; the third reads "Step not read" with no bar. All three show the space, "#<n>", the card's
    title, a turning spinner, the program's icon, Open and a duration of 42m or a little more. Capture as
    `<slice>-inbox-running`.
  - Leave the panel untouched for over a minute and take another `shot`: each duration has grown. Press Open on one row:
    its terminal takes the keyboard and nothing else changes.
  - Label text drawn in a row, a bar on the third row or a control besides Open fails the proof. Close with `hc kill
    <name>` and `hc rm <name>` for each of the three.
- Paste, with one live session: run it only where the owner has approved a live session for this job, since the
  session runs on the owner's account; otherwise record the Inbox paste and the Decisions toggle as Untested with that
  cause. An Inbox answer box and a waiting menu's choices exist only for a real session whose ask hook writes into the
  private home, so start one in the private core with the private environment:
  `hc run --bg --name paste-ask --cwd <worktree root> env HERDR_APP_HOME=$P/home FABRAIK_COORDINATED_JOB=1
  PRE_APPROVED_RUN_CARD=<n> <marks> claude`, where `<marks>` writes out as `NAME=value` each of `FABRAIK_WORKFLOW_ROOT`,
  `PRE_APPROVED_RUN_SESSION` and `PRE_APPROVED_RUN_REPO` that the launching session holds before `env.sh` clears it,
  so the agent keeps the job's pinned hooks and run binding. Before it is given anything to do, find its `claude`
  process and check that
  `/proc/<pid>/environ` holds `HERDR_APP_HOME=$P/home`; if it does not, kill it, since its ask would reach the owner's
  Queue. Then run `hc send paste-ask "Call AskUserQuestion once with two questions and do nothing else: 'Which colour
  do you pick?' with header Colour, single-select, options Red and Blue; and 'Which letters go in?' with header
  Letters, multi-select, options A, B and C."`. Once `hc` reports `paste-ask` as `blocked`, its ask is
  `$P/home/data/fabraik-asks/<terminal>/<id>/ask.json`. The Inbox lists only terminals with a pane, so give it one:
  where the private window has no space open, run `herdr-app do space.new --name paste-check --folder <worktree root>`
  first, then `herdr-app do terminal.keep --terminal <terminal>`. Needs you then shows it with Colour and Letters.
- Paste observation, as [SKILL.md](../SKILL.md) says under Paste: press Red, press the Colour question's answer box,
  put `Green` on the clipboard and send Ctrl+Shift+V: the box reads `Green` and Red is no longer pressed. Press the
  Letters question's answer box, put `D` on the clipboard and send Shift+Insert: the box reads `D` and no letter is
  pressed. Capture with `node scripts/run-log.mjs <slice>-inbox-paste -- herdr-app shot $R/inbox/paste.png`. Do not
  press Send answers.
- Close the live session once the Decisions toggle check in [decisions.md](decisions.md) is done: `hc kill
  paste-ask`, then `hc rm paste-ask`, then remove its ask folder `$P/home/data/fabraik-asks/<terminal>/` after
  checking that it holds only the ask this run made, and nothing else. If the ask never reaches Needs you, record the
  Inbox paste and the toggle check as Untested with that cause.

## Enrolled Codex job

Use the [Show me first scene](decisions.md) with `$R/standin` as the registered Home. Enrol `projects/sample` under it
in `.agents/home-projects.json` and the stand-in reader's `--projects` reply. Return the scene for `--project=sample`
and a different card 951 with its own text and screenshot for the Home. Count only the project's reads in the read
log. Give each merge a 40-digit lowercase hexadecimal `head` and an `identity` made of the Git blob hashes of its
write-up and screenshot, in that order, joined by a comma.

Have the sleeping terminal report `state=working:app=codex`. In the saved ask, set `toolName` to `request_user_input`,
`role` to `job` and `card` to `"951"`. Use absolute paths for `repository` (the Home), `productRepository` (its
`projects/sample`) and `worktree` (its `worktrees/sample/job-951`). Copy the terminal's `pid` and `created_ms` into
`terminalPid` and `terminalCreatedMs` and set a future `deadline` in epoch milliseconds. Give the marker question
`id` `removed` and `multiSelect` `false`. Start with the project's `head` and `identity` in the ask's `version`.

## Gotchas

- The stand-in scene in [board.md](board.md) has no native agent, so the Inbox draws no ask. Record the populated Inbox
  and its live contrast as Untested.
- The default private core runs no agent, so Needs you, Handled today and Running are empty unless the drive adds stand-in
  sessions, with saved asks for the first two. An answer through a waiting menu writes to a live session and is unverified here: the run cannot
  safely meet a waiting agent without starting one against the live board.
- "0 running" counts the private core's agents. A count above the sessions the drive started means the window is reading another core, so stop.
