# Decisions

Decisions is an overlay with a rail of the cards that wait on the owner, split into "Holding up work" and "When you
can" and grouped by repository, and the selected card beside it: a reading column over its pinned footer, then its
Proof Viewer. The rail's switch turns it to the cards handled today.

## Sub-features

- `decisions.waiting`: each waiting card, how long it has waited and the agent that holds it.
- `decisions.tabs`: the header's Decisions, Floor, Board and Settings buttons, each an icon and a name in an outline, the
  current one filled. Decisions carries the waiting count as a red pill and Floor the running count as an amber one,
  each only above zero.
- `decisions.counts`: the header's middle, "<n> waiting", "<n> running" and "<n> merged today", each after a dot, or
  "waiting not read", "running not read" or "merged today not read" for a count the panel cannot make.
- `decisions.projects`: the select that filters the rail to one project, with each project's count, or
  "not read" for a project that was not read in full.
- `decisions.handled`: the rail's "Handled today" list, its receipts and their Undo, and "Put aside earlier".
- `decisions.parked`: a merge or question another computer holds, under "Parked (<n>)" and in no count.
- `decisions.delivery-failure`: an answer that did not reach its Coordinator, first in the rail until sent or dismissed.
- `decisions.deferral`: the pick that records the owner's approval of deferred findings, and its refusal.
- `decisions.unrecordable`: an approving choice the queue cannot record, drawn off with its cause and never sent.
- `decisions.in-review-merge`: an In review card's show-me-first merge, drawn as the one card of its job's waiting marker
  question.
- `decisions.in-review-no-menu`: an In review card's show-me-first merge item while no menu of its job waits, with its
  release and Put aside.
- `decisions.release`: a Show me first card's release of the version drawn, its refusal and a release that did not finish.
- `decisions.request-changes`: the note sent to the job as its marker question's answer, with the marker left on.
- `decisions.put-aside`: a Show me first card hidden whole, with its return at a new version or question.
- `decisions.pull-link`: the pull requests the selected card's approval questions name and its open ones, each a link in
  its meta row.
- `decisions.receipt`: an approval question's closed "Verification receipt", last in the reading column, and the facts it
  opens to.
- `decisions.proof`: the Proof Viewer's four tabs, "Screenshots (<n>)", "Before & after", "Test log" and "Diff".
- `decisions.lightbox`: the dialog a press on any screenshot opens, here, in the Inbox, a side sheet or a merge report.
- `decisions.narrow`: the rail and the two columns in a narrow window.

The runtime that holds a card is its program's icon alone, 13 before the reference on a rail row and 18 before the
reading column's title, with the program's name as its tooltip and no name beside it. Where Herdr gives no icon, the
name is written in its place.

## How to get to it (user POV)

- The Decisions control in the Inbox header.
- "Read it in Decisions" on a deliver menu or a Show me first marker question whose decision card the Inbox cannot show,
  once no read runs. The marker question's is driven on the Show me first scene below; a deliver menu's is unverified
  here, since the private core runs no agent.
- "Open full proof in Decisions" on the side sheet of a merge that waits on the owner, which opens Decisions with that
  card selected. The stand-in boards in [board.md](board.md) reach Decisions through it.

## Driving it with the private sway seat

Preconditions: the Inbox shows after Close on the Board, as in [board.md](board.md).

- Open Decisions: take a fresh `shot`, find the Decisions icon, the first of the four view icons at the right of the Inbox header, and press it
  with `swaymsg -s $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-decisions -- herdr-app shot
  $R/decisions/view.png`.
- Frozen observation: the rail beside the selected card's reading and proof columns or the empty block, and no problem
  line but the expected "files differ from release <tag>", with no "Reading" word before the read time. While that
  problem line shows, the header's middle reads "waiting not read" and the Decisions button has no pill.
- Failed read: a fresh "Read at" with any other `Problem:` line. That fails the proof even with the rail drawn.
- Colours: on the stand-in scene in [board.md](board.md), the header sits on `surface`, the rail on `surface` with `raised`
  rows outlined in `border`, each row's left rule in its kind's role, and the Merged today bar's chips carry a green `done`
  dot while their merge is unseen.
- Merged today bar: Closed, the bar is one line: "Merged today (<n>)", the chips that fit whole, "+<n>" for the rest,
  the read time and, while the digest holds a merge, "Clear (c)". Press its name: one row for each merge takes the
  chips' place, a long title wrapped whole. Open a row, press Escape and see the keyboard return to that row. Press
  Clear: the green dots go and no count, chip or row does. Capture the open rows as `<slice>-decisions-merged`. Open a
  merge chip and compare its real facts and evidence with the [shared sheet
  design](../../../../docs/DESIGN-SYSTEM-VIEWS.md#shared-side-sheet). Scroll the report and check that its action footer
  stays visible. Exercise Escape, Close and a press outside in separate openings: each slides out, makes controls inert
  immediately and returns focus to the chip. Reopen during exit and check that the transition reverses without losing
  the new content or focus.
- Keys: where two cards wait, press `j` with `wtype -k j` and see the selection move.
- Project select (`decisions.projects`), on the stand-in scene in [board.md](board.md): press the select, move with
  `wtype -k Down` and pick with `wtype -k Return`. The rail holds that project's cards alone and the header's count does not
  change. Press `x` after the pick: the terminal behind the overlay must not receive it. Then press Escape once: the
  overlay closes. Open Decisions again, reach the select by Tab alone, open it with Enter and press Escape: only the list
  closes. Open it once more and press outside it: the list closes, and Escape then closes the overlay. With more projects
  than fit, Down scrolls to the highlighted row. Capture the open list as `<slice>-decisions-projects`. A list that ignores
  the arrow keys, or an Escape that does nothing after a pick, fails the proof.
- Handled today (`decisions.handled`), on the same scene: press Dismiss on a failed run, then the switch's "Handled today"
  half: its receipt and Undo show. Close Decisions, open it again and press that half: the receipt is still there. Capture as
  `<slice>-decisions-handled`, then press Undo and see the card wait again.
- Parked (`decisions.parked`) and a delivery failure (`decisions.delivery-failure`), where the stand-in reader gives a merge
  an `elsewhere` machine and refuses `act ... answer`: the merge stands under "Parked (1)" as "Parked on <machine>" and the
  header does not count it. Send an answer on another merge: "Unresolved delivery failure" stands first in the rail under every
  project, with "the queue refused it" and none of the words sent. Capture as `<slice>-decisions-delivery-failure`, then press
  Dismiss and see it go.
- Scrolling by keys, on a card whose text is longer than its column: Tab to the card's text, the stop after the rail's
  cards. It takes the `foreground` outline. Press Page Down (`wtype -k Next`), End (`wtype -k End`) and Home
  (`wtype -k Home`): the text moves on by most of a screen, to its last line and back to its first, and the outline stays
  whole. Capture as `<slice>-decisions-text-keys`. Then press `j`: the next card shows, at the top of its text.
- Tab: Tab through Decisions from the first control and back. Focus never leaves the overlay. What Tab, `j` and `k`
  reach is scrolled into view, and after Put aside, Clear or a proof tab the next `j` or `k` still moves the rail.
- Paste, on the stand-in scene in [board.md](board.md), as [SKILL.md](../SKILL.md) says under Paste: select the 901
  card in the rail and press its answer box. Put `Ship it` on the clipboard and send Ctrl+Shift+V: the box reads
  `Ship it` and the Send control turns on. Capture with
  `node scripts/run-log.mjs <slice>-decisions-paste -- herdr-app shot $R/decisions/paste.png`. Do not press Send.
- Toggle, where [inbox.md](inbox.md) started an approved live session and it still waits: select its card in the
  rail, press Red, press the Colour question's answer box, put `Green` on the clipboard and send Ctrl+Shift+V: the box
  reads `Green` and Red is no longer pressed. Capture with
  `node scripts/run-log.mjs <slice>-decisions-toggle -- herdr-app shot $R/decisions/toggle.png`. Do not press Send
  answers.
- In the separate [Settings fixture](settings.md), use the fake `gh` and run
  `FABRAIK_QUEUE_NOTIFICATIONS=omit node scripts/owner-queue.mjs --project=zero --clone="$R/standin-home/projects/zero"` in `$R/standin-home`.
  Check that the collector reports the Home manifest's `release.tag` as `release` and that it matches the panel's
  installed tag. Open Decisions and press Refresh. Once the read finishes, open the project list and check that
  it includes `zero` and no release warning names it.
  Capture as `<slice>-decisions-zero`.
- Deferral approval (`decisions.deferral`), on a stand-in scene of its own that starts no agent and reaches no GitHub:
  - Make a stand-in repository `$R/standin` with a linked worktree on `job/901`, and install the panel for it. Its
    `scripts/owner-queue.mjs` prints a fixed read as in [board.md](board.md), logs the arguments of every write, fails
    the first `approve-deferral` and lets the next succeed.
  - Open a space whose terminal runs a script that prints `ESC ]7501;state=blocked:app=claude:kind=question BEL` and
    then sleeps, so Herdr lists it as a session waiting on a question.
  - Save `$P/home/data/fabraik-asks/<terminal>/<32 hex>/ask.json` with `format` 1, its `id`, `terminal`, the sleeping
    script's `pid`, `card`, `worktree`, `repository`, `kind` `question`, `toolName` `AskUserQuestion`, `askedAt` and one question that
    follows the deferral form in [the Herdr job reference](../../../../src/.agents/skills/resume/references/herdr-job.md).
  - Read the findings, the sentence on where to answer, the "PR #<n>" link and the closed "Verification receipt", with
    no "Approval covers" line, and capture as `<slice>-decisions-question`. Open the receipt and read each value whole, as
    under Verification receipt below, then close it. Press the approving choice: the card stays, its choices stay live, and the refusal
    reads "<choice> failed: the queue refused it". Capture as
    `<slice>-decisions-refusal`.
  - Press it again: the card leaves the waiting cards, its receipt under "Handled today" reads "Sent; waiting for the job to
    take it", and the folder holds an
    `answer.json` written `by` `panel`. Both logged writes carry exactly the card, pull request, commit and review the
    receipt shows.
  - An `answer.json` after the refused press, a logged value that differs from the receipt, or a value cut short fails the
    proof. The same press on a settings question is not driven here.
  - The same scene with a testing-gaps question (`decisions.testing-gaps`): its question follows the testing-gaps form
    in [the owner-answer reference](../../../../src/.agents/skills/resume/references/owner-answer.md) (the header `Testing gaps`, the options
    `Merge and accept these testing gaps` and `Park the card`, one `Failed:` and one `Untested:` line copied whole, and
    the last line "Approval covers card <n>, <pull request URL>, commit <40 hex> and review <64 hex>."), and its
    stand-in fails the first `approve-deferral` and lets the next succeed. Read both disclosed lines, the "PR #<n>" link
    and the closed receipt, with no "Approval covers" line, and capture as `<slice>-decisions-gaps-question`. Open the
    receipt, read each value whole and close it. A value cut short fails the proof. The first press shows the refusal
    and the folder holds no `answer.json`; capture as `<slice>-decisions-gaps-refusal`. The second press records and
    its receipt under "Handled today" reads "Sent; waiting for the job to take it"; capture as `<slice>-decisions-gaps-sent`. Both
    logged writes carry `--kind=testing-gaps` and `--shown` equal to the saved question text, its "Approval covers" line
    included, with exactly the card, pull request, commit and review the receipt shows, and the folder then holds an `answer.json` written `by` `panel`.
- Verification receipt (`decisions.receipt`), on the deferral stand-in scene above, with the ask waiting:
  - Closed, "Verification receipt" is the last part of the reading column, its chevron pointing right, and no commit or
    review shows on the card. The meta row holds "PR #<n>" for the question's pull request. Do not press the link.
  - Press the receipt. The chevron points down and the pairs read "Card", "Pull request", "Commit" and "Review", or
    "Settings policy" for a settings question, each value whole and equal to the saved question's last line. Capture as
    `<slice>-decisions-receipt`. Press it again: the facts go and no write is logged.
  - A receipt that starts open, a value cut short or unlike the saved line, a wrong name over a value or a press that
    writes fails the proof.
- Release warning (`decisions.release-warning`), on the deferral stand-in scene above with its stand-in reader reporting
  a release newer than the installed panel's in the same format: read the `Problem:` line in Decisions and Floor. It
  names both releases and says to rerun the Herdr add-on's setup, and the repository's items still show. Capture as
  `<slice>-decisions-release-warning`. A missing line, or one that shows only one release, fails the proof.
- Unknown approval option (`decisions.unknown-approval-option`), on the same scene with the ask offering `Merge and accept
  these new findings` in place of its approving choice: press it. The panel shows "<choice> failed: the queue refused it",
  logs no write and leaves no `answer.json` in the folder. Capture as
  `<slice>-decisions-unknown-option`. A press that sends, or a logged write, fails the proof.
- Unrecordable approval (`decisions.unrecordable`), on the deferral stand-in scene above with two asks saved in place of
  one: the first holds `repositoryUnread` in place of `repository`, and the second's one question ends with a line break
  after its approval line. Both cards show in the rail, each with its approving choice. The first draws its words, the
  "PR #<n>" link and the closed receipt. The second draws its question whole, the "Approval covers" line included, with
  no receipt. For each card, the frozen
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
    Decisions". The rail holds one card for 951, with the chip "Show me first", and no merge beside it, and the header counts
    it once. Select it: the reading column shows its decision card, its `show-me-first` reason under "Why it waited", its
    recommendation and its question, the proof column its screenshot, and the pinned footer the release line, "Approve &
    release Show me first", "Request changes", "Put aside" and the "Note for the job" box, with none of its own choices. Capture as `<slice>-decisions-in-review-merge`. A second card for 951, or a missing one, fails the proof.
  - The question's card in Decisions, loading, shown and failed. Once the read has ended, select card 951's row in the rail,
    the one with the "Show me first" chip: the same
    reason, decision card and screenshot show. Capture as `<slice>-decisions-marker-shown`. Make the hold file and press
    Refresh: "Reading" stands before the read time and the card keeps them. Capture as
    `<slice>-decisions-marker-loading`, then remove the file and wait for the read to end. Make the failed read as
    [inbox.md](inbox.md)'s marker step does and press Refresh: a "Refresh failed: ..." line shows, the Refresh icon takes
    the blocked colour and the card keeps them. Capture as `<slice>-decisions-marker-failed`, then restore the folder. In
    the last two captures the "Reading" word and the failure line are what is observed, an exception to
    [SKILL.md](../SKILL.md)'s rule to wait for a view's read.
- In review merge with no menu (`decisions.in-review-no-menu`), on the Show me first scene with the phase after, the
  marker on and no saved ask: select 951's merge. Its reason, decision card and screenshot show. Its footer holds the
  release line, the release, Request changes drawn off, Put aside and "No question of this job waits for a note. Write it
  in the job's tab.", with no answer box. Capture as `<slice>-decisions-in-review-no-menu`. An answer box, a Request
  changes that takes a press or a missing line fails the proof.
- Release (`decisions.release`), on the same scene with the stand-in reader and its write extended first: the read reports
  what the panel needs to release from Decisions and gives 951's merge a `head` and an `identity`, and the ask names that
  version. Without the first, the release is off beside "This project's queue reader predates releasing from Decisions. Use
  Show me first on the Board.", which is an observation of its own. Press the release: the write log gains one
  `show-first` for 951 to off, and the receipt under "Handled today" reads "Released at <commit>. Answer queued for the
  job". Capture as `<slice>-decisions-release`. With the stand-in's write made to fail, the card stays with "Approve &
  release failed: <reason>". A release that never reports its end stands first in the rail with "Open job tab"; capture it
  as `<slice>-decisions-release-unfinished`. A write for another card or version fails the proof.
  With the ask naming another `head` than the merge's, select 951: the reading column reads "The saved decision card is
  not the version the job asked about" with no decision card or screenshot, each proof tab reads "No proof is shown for
  the version the job asked about", and the release is off under "The saved proof is commit <commit>. The job asked
  about <commit>." Capture as `<slice>-decisions-release-other-version`. A decision card or screenshot in either column,
  or a write on a press of the release, fails the proof.
  Repeat the matching and other-version checks with the [enrolled Codex job](inbox.md#enrolled-codex-job). Select
  the project's 951 in the rail. Only its own decision card and screenshot may appear. With just the screenshot hash
  changed in the ask, or with `versionUnread` in place of `version`, check that the cause replaces the card, the
  screenshot stays hidden and release stays off. On a matching release, check the Home's write log for the project's
  `--project` and `--clone` and the ask's `answer.json` for `I removed the marker` under `answers.removed.choices`.
- Request changes (`decisions.request-changes`), on the same scene with the ask waiting: press it with the note box empty
  and read "Request changes needs a note". Type a note and press it again: the ask folder holds an `answer.json` with the
  note, the write log gains no `show-first` and the marker file is unchanged. Capture the first as
  `<slice>-decisions-note-missing`.
- Put aside (`decisions.put-aside`), on the same scene with the ask waiting: press it. Neither 951's merge nor its question
  waits, the write log is unchanged, and "Handled today" holds "Put aside for now" with Undo. Press Refresh: the card stays
  hidden. Remove the ask folder and refresh: it still does. Change the merge's `head` and refresh: the card waits again.
  Capture the receipt as `<slice>-decisions-put-aside`.
- Pull request links (`decisions.pull-link`), where the read gives a card open pull requests and their address, or a
  card's approval question names one: each reads "PR #<n>", or "PR #<n>, draft", in the meta row, with the tooltip "Open
  pull request <n> in the browser". An approval's link comes first and each address shows once. Do not press one in a
  stand-in scene, since it opens the owner's browser. Where the read gives no address, a listed pull request with no link
  of its number leaves "No pull request link: <cause>" in the row. An approval's link shows with or without the read's
  address.
- Proof Viewer (`decisions.proof`), on the Show me first scene with the stand-in reader extended first: 951's merge has at
  least three screenshots of unequal size, a `lookAt` note for the first alone, one pair, a `head` and an `identity`, and the
  reader's `proof` prints receipts and a diff, one of them cut short. Each step below is a press and a fresh `shot`:
  - Screenshots: the tab bar names the count, the first screenshot fills its stage with no empty band and no cut edge, and its
    note is under it. Press the third thumbnail: it takes the `accent` outline and is shown large, and the note reads "What to
    look at: not recorded". Capture as `<slice>-decisions-proof-screenshots`.
  - Before & after: the pair's label over its two screenshots, side by side. Capture as `<slice>-decisions-proof-pairs`.
  - Test log: the decision card's check lines, then the receipts, wrapped. Capture as `<slice>-decisions-proof-log`. Tab to the
    log, the stop after the tabs, and press Page Down, End and Home: it moves on, to its last line and back to its top.
  - Diff: the file summary, then the change, coloured by line and not wrapped. Wheel down and sideways: both move it. The part
    cut short says how many lines show. Capture as `<slice>-decisions-proof-diff`. Tab to the diff and press Page Down, End,
    Home and Right (`wtype -k Right`): it moves on, to its last line, back to its first, then sideways, and its outline stays
    whole.
  - Select another card and come back: the tab is Screenshots and the first screenshot shows. A card with no merge draws the
    same four tabs, each reading "This card has no saved proof".
  - With the reader's `proof` made to fail, Test log and Diff each give the cause beside "Try again". A hidden tab, a blank
    column or a failure drawn as an empty log fails the proof.
- Lightbox (`decisions.lightbox`), on the same scene: press the large screenshot.
  - It opens over the whole window at that screenshot, on Fit, with the screenshot whole. Capture as
    `<slice>-decisions-lightbox-fit`. Press the right arrow key past the last screenshot: it wraps to the first.
  - Press "100%" on one larger than the window: it is drawn at its own size and the wheel moves it both ways. Capture as
    `<slice>-decisions-lightbox-full`. Tab to the picture, the stop after "Esc": it takes the `foreground` outline. Press Page
    Down, End, Home and Right: the picture moves on, to its foot, back to its top, then sideways, and the same screenshot
    shows. Tab once more to "Fit" and press Right: the next screenshot shows, at its top left.
  - Tab moves through "Fit", "100%", the "Previous screenshot" and "Next screenshot" arrows, the "Esc" close control
    and, at 100%, the picture, and wraps, and never leaves the Lightbox.
  - Press Escape once: Decisions is still open, and the screenshot pressed has the `foreground` outline. Press Enter: the
    Lightbox opens again. Press Escape twice, a second apart: the Lightbox closes, then Decisions. An Escape that closes both
    at once, or a second one that does nothing, fails the proof.
  - Do the same from a merge report's screenshot in the side sheet: after Escape the sheet is still open.
- Narrow window (`decisions.narrow`): set the private output to 1000 by 1000 with `swaymsg -s $SWAYSOCK output
  HEADLESS-1 resolution 1000x1000`. The rail is narrower than before, no less than 240, and all four proof tabs show. At
  900 wide a sideways wheel over the columns brings the last tab into view. Capture as `<slice>-decisions-narrow`, then
  restore the size.
- Switch: press the Floor button, then the Board button; each replaces the view in the one overlay.
- Return: press the x at the header's right end, the Close named "Close overlay". The overlay closes and the Inbox shows.

## Gotchas

- Answer, put aside, keep, drop, pick and Undo write to the live board. Outside a
  stand-in scene they are unverified here: the run cannot safely write to live data.
- The "Agent unknown" and wait-time lines depend on live claims and asks, so they are not part of the frozen
  observation.
