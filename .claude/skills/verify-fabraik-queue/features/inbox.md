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
  problem, and neither while nothing waits but the waiting menus or a worker's questions are being read, or the stopped
  jobs, a worker or the list of workers cannot be read. While the queue loads it reads "Reading the queue", and with none
  saved "No queue read yet".
- `inbox.retro`: an open weekly retro's card, with "Open in Decisions".
- `inbox.stopped`: a stopped or parked job's card, with its project, card number, summary, "Open job tab" and "Open
  Coordinator". A stopped job with a waiting question shows as that question, and a blocked one with none as this card
  alone. "Open job tab" also reaches an open pane whose agent has ended. It leaves once the job works, its label is
  cleared or its terminal is retired.
- `inbox.unrecordable`: an approving tile of a Needs you card the queue cannot record, drawn off with its cause.
- `inbox.marker`: a Show me first marker question's Needs you card: while the Inbox reads for its decision card, where
  it finds none or fails, once it shows the card, and where the job asked about the saved version or another.
- `inbox.pull-link`: the pull requests a Needs you card's approval questions name and its board card's open ones, each a
  link under its meta line.
- `inbox.receipt`: an approval question's closed "Verification receipt", last in a Needs you card's footer, and the facts
  it opens to.
- `inbox.handled`: the Handled today line. Answer a card, see it leave Needs you and be counted on the line, open the
  line to its row with its receipt and the time it was asked, and press its Undo where one is offered.
- `inbox.running`: the Running section. A job's row shows its space and card number, its card's title, a bar of four steps,
  the step's word and how long it has run; any other session's row shows its space and tab. Open is each row's one control.
- `inbox.problems`: a problem line for each read that failed, such as "Queue cache unreadable: ...", "Waiting menus
  unread: ..." or "Refresh failed: ...".
- `inbox.remote`: the questions and permission prompts of jobs on a worker machine, each card badged with the machine's
  name, the answer relayed to the machine, the lines for a worker not read whole and for an answer not taken, and the last
  known question without controls.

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
- Pull request links (`inbox.pull-link`), where a waiting card's board card has open pull requests or its approval question
  names one: a row under its meta line holds "PR #<n>", or "PR #<n>, draft", for each, the same links its Decisions card
  shows, and "No pull request link: <cause>" where a listed one has no address and no link of its number. Do not press
  one in a stand-in scene, since it opens the owner's browser.
- Verification receipt (`inbox.receipt`), on the stand-in scene of [decisions.md](decisions.md)'s deferral step with its
  ask in Needs you: the card's title is the question's words, with no "Approval covers" line, "PR #<n>" stands under the
  meta line and the closed "Verification receipt" is the last part of the footer, under the answer box. Capture as
  `<slice>-inbox-receipt-closed`. Press the receipt: "Card", "Pull request", "Commit" and "Review", or "Settings policy",
  each read whole and equal to the saved question's last line. Capture as `<slice>-inbox-receipt`. Press it again: the
  facts go and no write is logged. A receipt that starts open, a value cut short or unlike the saved line, or a press
  that writes fails the proof.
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

- Worker machines (`inbox.remote`), in this skill's private core, with no agent and no real worker.
  - Stand-in `hc`: write an executable `hc` into `$R/standin/bin/`. Before the window starts, take `REAL_HC` from
    `command -v hc`, put `$R/standin/bin` first on `PATH` and set `XDG_CONFIG_HOME=$R/standin/config`, all in the window's
    environment. It answers these calls from the files in `$R/standin` and passes every other call, arguments, input and
    exit status unchanged, to `$REAL_HC`. It appends the arguments of each `exec` to `$R/standin/exec.log`.
    - `machine ls --json` prints `machines.json`.
    - `connect` reads one JSON-RPC request a line until its input closes, and replies to each in one line. To
      `events.subscribe`, which names the document `fabraik.inbox`, it replies
      `{"jsonrpc":"2.0","id":<its id>,"result":{"channel":null,"seq":6,"terminals":[]}}`. To `doc.get`, whose `on` is
      `verify-worker`, it replies `{"jsonrpc":"2.0","id":<its id>,"result":{"value":null,"version":1}}`. It sends no
      event.
    - `get verify-worker/<terminal> --json` prints `<terminal>.json`.
    - `exec --on verify-worker --json --timeout 20`, then `--env <pair>` words, then `--` and a command, prints
      `{"timed_out":false,"signal":null,"code":0,"truncated":false,"stdout":"<base64>","stderr":""}`, where `<base64>` is
      the text the command printed. For the command `hc ls --label fabraik.role=job --json` that text is
      `{"hidden_finished":0,"machines":[],"terminals":[{"address":"t7","state":"live"},{"address":"t8","state":"live"}]}`.
      For `node <path>/queue.mjs worker-menus t7 t8` it is `menus.json`. For `node <path>/queue.mjs worker-answer
      <terminal> <askId> <digest> <generation> --answer <json>` it is `answer-<terminal>`, after the number of seconds in
      `delay` where that file exists. Where that text is `{"result":"saved"}` and `menus-after.json` exists, it moves that
      file over `menus.json` before it replies.
  - Lead file: `$R/standin/config/fabraik/lead.json` holds
    `{"workers":{"verify-worker":{"home":"/home/stand-in/home"}}}`.
  - Local asks: open two terminals that run the blocked stand-in script of the Deferral scene in
    [decisions.md](decisions.md), give each a pane, and save
    `$P/home/data/fabraik-asks/<terminal>/<32 hex>/ask.json` for each. Both hold `format` 1, `id` (the folder's 32 hex),
    `terminal`, the sleeping script's `pid`, `card` as text, `worktree`, `repository` and `askedAt`. The question adds
    `kind` `question`, `toolName` `AskUserQuestion` and one ordinary question. The permission adds `kind` `permission`,
    `toolName` `Bash`, `input` `git status --short` and `whole` true.
  - Worker records: `machines.json` holds
    `{"machines":[{"name":"verify-worker","id":"verify-worker-id","state":"connected"}]}`. `t7.json` and `t8.json` hold
    these, where `<C>` is forty times `c`:

    ```json
    {"address":"verify-worker/t7","state":"live","status":{"state":"blocked","app":"claude-code"},"pid":4107,"created_ms":1798416000007,"labels":{"fabraik.role":"job","fabraik.workflow":"<C>"},"argv":["/usr/bin/env","FABRAIK_WORKFLOW_ROOT=/home/stand-in/home/.git/fabraik-workflow/<C>","claude"]}
    {"address":"verify-worker/t8","state":"live","status":{"state":"blocked","app":"claude-code"},"pid":4108,"created_ms":1798416000008,"labels":{"fabraik.role":"job","fabraik.workflow":"<C>"},"argv":["/usr/bin/env","FABRAIK_WORKFLOW_ROOT=/home/stand-in/home/.git/fabraik-workflow/<C>","claude"]}
    ```

  - Reply texts: `menus.json` holds this, where `<now>` is the time of seeding in epoch milliseconds, `<a>` and `<b>` are
    32 times that letter, and `<d>` and `<e>` 64 times that letter:

    ```json
    {"items":[
      {"terminal":"t7","askId":"<a>","card":"907","kind":"question","toolName":"AskUserQuestion","askedAt":<now>,"questions":[{"question":"Which colour should the export button have?","header":"Colour","multiSelect":false,"options":[{"label":"Blue","description":"Matches the toolbar"},{"label":"Green","description":"Matches the report"}]}],"answerable":true,"digest":"<d>","generation":"4107:1798416000007"},
      {"terminal":"t8","askId":"<b>","card":"908","kind":"permission","toolName":"Bash","askedAt":<now>,"input":"git log --oneline -5","whole":true,"answerable":true,"digest":"<e>","generation":"4108:1798416000008"}
    ],"unread":[]}
    ```

    `menus-after.json` holds the same with the `t7` item's `answerable` false and `"delivery":"sent"` added.
    `answer-t7` holds `{"result":"saved"}`.
  - Mixed: open the Inbox. Both local cards and both worker cards show together. Each worker card has the badge
    `verify-worker` after its pill, and no Open and no meta line, since the private core lists no such session. The local
    permission offers "Allow once" and "Deny", as `t8`'s does. Capture as `<slice>-inbox-remote`.
  - Answer: press "Blue" on `t7`. `exec.log` holds one `worker-answer` with `t7`, `<a>`, `<d>` and
    `4107:1798416000007`. The card leaves Needs you, and Handled today, expanded, shows it with "Sent; waiting for the job
    to take it". Capture as `<slice>-inbox-remote-sent`.
  - Unreachable: set the machine's `state` to `disconnected` in `machines.json` and press Refresh. The line
    "verify-worker cannot be reached, so its questions were not read." tops the list, and `t8`'s card stays with no
    controls and "Last known question. It cannot be answered here until verify-worker is read again." Capture as
    `<slice>-inbox-remote-unreachable`.
  - Some unread: set `state` back to `connected`, write `{"items":[],"unread":["t8"]}` into `menus.json` and press Refresh.
    The line reads "Some questions on verify-worker could not be read. Check its tabs.", `t8`'s card stays last known and
    the local cards keep their controls. Capture as `<slice>-inbox-remote-unread`.
  - Not taken: write the first `menus.json` again with 32 times `1` and 32 times `2` as the two `askId`s, and press
    Refresh. Write `{"result":"changed"}` into `answer-t7`, empty `answer-t8` and write `5` into `delay`. Read both
    positions first, then press a choice on `t7` and one on `t8` within those 5 seconds, since a later press takes the
    earlier line away. Both lines top the list: "Card 907 on verify-worker: Not sent: this is no longer the question that
    waits." and "Card 908 on verify-worker: Not confirmed: verify-worker did not reply. If the question still waits here,
    answer again; it cannot be applied twice." Both cards keep their controls. Capture as `<slice>-inbox-remote-refused`.
  - Capture the narrow panel, with the private output set as the Narrow window step in [decisions.md](decisions.md) sets
    it, and one light theme, Paper, set as the Themes step in [board.md](board.md) sets it. The badge row wraps, and
    controls stay at least 28 high. Set the output and theme back afterwards.
  - Take at most ten screenshots, and audit the views in the same drive as
    [the visual reference](../../../../src/.agents/skills/resume/references/visual.md#driving-visual-work-and-the-accessibility-audit)
    says.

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
- `inbox.remote` proves the panel against a stand-in `hc`, not a live worker: no worker's job rings and no worker command
  runs.
- "0 running" counts the private core's agents. A count above the sessions the drive started means the window is reading another core, so stop.
