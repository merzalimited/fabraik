---
description: What the Fabraik Queue panel shows and gathers, where its data comes from and its limits.
---

# The queue panel

Fabraik Queue is the Herdr add-on's panel of the work waiting on you. This page explains what it shows and why, for when
you read it or wonder why a card is missing. To install it, follow [Install the queue panel](INSTALL-QUEUE-PANEL.md).

## What the panel shows

![Fabraik Queue Inbox panel showing two items waiting on the owner: a question card from worker machine build-box with two choices and a custom answer box, and a weekly retro card, below the view buttons for Decisions, Floor, Board and Settings](media/queue-inbox.png)

The panel is the Inbox. The install adds an Inbox button beside Files in Herdr's tab bar. It switches the window to the
`fabraik` layout it derives from your own. The Inbox then opens in the panel area beside Herdr's Files and Changes, which
stay as they are. The Inbox reads Herdr's live agent list and the saved queue. Needs you shows blocked sessions and each working Codex session or Antigravity Coordinator
with a verified pending question, with the waiting menu and its answers. A question that was not delivered says so and
offers Dismiss where it can no longer be answered. After the sessions, Needs you shows each open weekly retro as a card with "Open in Decisions", where you
answer it. Between them, Needs you shows each coordinated job on this computer that stopped or parked and is still
unresolved: one the Coordinator labelled `unknown`, `report` or `parked`. Its card names the project, the card and why it
stopped, and has "Open job tab" and "Open Coordinator". A stopped job with a waiting question shows as that question, and
a blocked one with none shows as the stopped card alone. One whose answer was not delivered shows both cards and counts once.
The stopped card takes no answer and leaves by itself once the job works again, its label is cleared or its terminal is
retired. A job you leave parked keeps its card until then. A stopped job on another computer is not shown. The remaining working
sessions appear under
Running, where a job shows its card, how far it has got and how long it has run. Every session there has an Open button that takes you to its space, tab and pane. A Needs you card shows
its agent by icon, with the name as the tooltip, or by name where Herdr gives no icon. A blocked session with no queue menu
reads "Answer in its tab". A native fallback opens the question in the original tab. For a deferral, testing-gaps or settings question, a job's own tab
shows a direction to this panel or the Coordinator in place of the approving choice. The Inbox reads waiting menus with
`queue.mjs menus` at startup, when the folder of asks changes, or when the blocked sessions change. It also reads them when the working Codex sessions or Antigravity Coordinators change, or when a stopped job's label or status changes. It reads the tracker when you press Refresh, and once by
itself for each answerable review question: a deliver question or a Show me first marker question. It does so for one that arrives,
or is already waiting as the Inbox starts, unless the saved queue already holds the decision card of the exact version its
job asked about. Questions found together share one read, and those that arrive during a read
get one queued follow-up. It does not read by itself twice for the same question; only Retry on its card reads again. An
ordinary question starts no tracker read, and the tracker is never read on a timer. Once a minute, while the window shows,
the Inbox, the Floor and the Board redraw, so the running times stay true, and read nothing.

Where this machine's lead file names [worker machines](INSTALL-WORKFLOW.md#place-projects-on-worker-machines), the Inbox
also shows the questions, plan approvals and permission prompts of the Claude Code jobs on them. Decisions, Floor and
Board do not. Such a card carries the machine's name as a badge after its kind, as does the "Answer in its tab" card of a
worker's session. Where Herdr does not list the session, the card has no Open and no line naming its space and tab. A
worker's job changes a small Herdr document, `fabraik.inbox`, when it asks and when the ask ends. It holds no question
text and only says to read again. The Inbox runs one `queue.mjs remote-wait` that ends on that change, so it does not
poll a worker it has read whole. It reads the workers' questions when it opens, when a session, a machine or the list of
workers changes, when the wait names a worker, on Refresh and after an answer sent to a worker.

A press on a worker's card relays the answer through Herdr to that job, which takes it only for the exact question the
card showed, and only once. A question, a plan approval and a permission prompt can be answered here; "Allow once" shows
only where the panel shows the whole call. Answer these in the job's tab:

- a question offering a choice that delivers, removes the Show me first marker or records an approval
- a Codex or Antigravity question
- a question, plan or permission prompt that looks like it holds a credential, or that has a word such as `password`,
  `token` or `Authorization`, or a longer word that ends in one, such as `Reauthorization`, followed by a colon. It also
  counts as unread. A permission prompt whose text the job already withheld still shows, without "Allow once"

A line at the top of the list names each worker that was not read whole:

- `<machine> cannot be reached, so its questions were not read.` The machine is not connected, or its `fabraik.inbox`
  document or job list could not be read.
- `Some questions on <machine> could not be read. Check its tabs.` A job, a reply or Herdr's machine list could not be
  read, a job runs a workflow copy that does not match or cannot list its questions, the lead file gives the worker no
  `home`, or a question looks like it holds a credential.

A question read earlier that such a read does not deliver stays on its card with no controls and the line
`Last known question. It cannot be answered here until <machine> is read again.` So does every worker question while the
list of workers cannot be read. It leaves once its terminal is read and no longer lists it, or its worker leaves the
list. While a worker or the list of workers is not read, or after a failed wait, the Inbox tries again each minute.

An answer that was not taken says so in a line above those, naming its card and machine:
`Card <n> on <machine>: Not sent: <why>.`, or, where no trustworthy reply came,
`Card <n> on <machine>: Not confirmed: <machine> did not reply. If the question still waits here, answer again; it cannot be applied twice.`
The line goes at your next answer to a waiting menu in the Inbox or on Refresh, and a "Not confirmed" line also once a
read shows the answer was sent or delivered.

A running job's bar has four steps: Started, Building, Proof ready and Merging. It shows the furthest one that the card's
column or the job's own delivery report gives, and never moves back during a run, so a job whose delivery was withdrawn
can still read Merging. A row reads "Step not read" where the job's labels cannot be read, or where neither they nor the
saved queue give a step. "Card title not read" means the saved queue has no readable board holding that card.

The Inbox's header reads "<n> need you", counting the sessions, the worker questions with no listed session, the
stopped jobs and the retros that wait, or "Inbox". Its dot is in the
blocked colour while something waits and in the done colour while nothing does. It is in the idle colour while nothing is
known to wait and the panel could not read a session, the stopped jobs, the saved queue or a project in it, has no saved
queue loaded, has not read a worker or the list of workers whole, or is reading the waiting menus or a worker's questions.
Beside it are icon buttons for Decisions, Floor, Board and Settings, then Refresh, whose tooltip gives the time of the
last read, then Close. Board opens the first project the saved queue lists and is off while it lists none. Close or Esc
hides the panel and keeps what you typed in an answer box; the Inbox button shows the panel again.

With nothing in Needs you the list says "Nobody needs you" and how many sessions run. While the saved queue has a
problem it says "No session needs you" and that some projects were not read. While the waiting menus or a worker's
questions are being read it says neither. While a session, the stopped jobs, the saved queue, a worker or the list of
workers cannot be read it says neither, and a problem line names what was not read. While the queue is still loading it says "Reading the
queue", and where none is saved "No queue read yet", in place of either; any waiting session still shows.

An ask you have answered leaves Needs you and the header count. It is counted on one line under Running, "Handled today
(<n>)": the answered asks that were asked today. The line adds how many were asked earlier, or at a time it cannot read,
and how many can still be undone. Press it to open their rows, and again to close them. Each row holds its receipt, the
time the question was asked (not when you answered it) and, where the answer can be taken back, an Undo. A row whose
answer or Undo was refused stays in view while the line is closed. A blocked session's answered ask also leaves Herdr's next and previous agent order;
a working session whose question you answered stays under Running, and so in that order. Undo on a dismissed handoff that was never delivered returns it to Needs you.

In Herdr's Agents list, a job shown under its Coordinator gives how long it has run since it started, such as "42m" or
"3h 12m", between its name and its delivery control. The Queue's Running list, Floor and Board give the same time. Where
the start was not recorded or cannot be read, no time is shown.

For a coordinated delivery, the job's Agents row shows **Open** in green or confirmed **Merged** in purple. Activate
either label to open that pull request on GitHub. A waiting or stopped delivery shows the reason on the row or in
the compact rail's tooltip. Activate the reason to see it in a Herdr notification. From the terminal pane, use Herdr's
left pane navigation to reach Agents. There, press Up or Down to select a delivery control and Enter or Space to
activate it. Press Escape to return to the pane.

When a Home launches a Codex job for an enrolled project, the job's question records both repositories. The
Coordinator checks the launch repository (the Home) when deciding whether the waiting job frees a running place.
The Queue uses the verified project repository and card number to find the review and wake the right job when
you remove the marker.

A Claude Code job records the review version for deliver and Show me first questions. A Codex job records it only
when a question offers `I removed the marker`, even on another tab of the same menu. The version identifies the commit
in the job's worktree and the saved write-up and screenshots. For an enrolled project, the Home keeps those files.

The Inbox and Decisions show the saved decision card and screenshots under a versioned question only when both the
commit and the files match. If the saved card names no version, the versions differ or the job could not read or
record a valid version, the panel shows the cause instead.

A Claude Code deliver menu offers its Yes only where the version matches. While the Inbox reads the queue for it,
its card says "Reading the decision card", hides any earlier decision card and offers no Yes. "No, put aside" stays.

Where the read fails or finds no card, the Inbox card names the cause. Evidence saved by a read begun before the
question is not shown, and the card says so. There, and where the version keeps the card hidden, the menu offers
"No, put aside", "Retry" and "Read it in Decisions". Retry reads the queue again. The other control opens Decisions to
make the read.

A job whose card carries `show-me-first` waits on its question `I removed the marker`, with its draft pull request in
In review or Awaiting push. Its Needs you card shows that card's saved decision card and screenshots, under the same
version rule as a deliver ask's, and Decisions lists the question in the merge's place. While the Inbox reads the queue
for it, the card says "Reading the decision card" and shows no earlier one. Where the read fails, finds no card or finds
one with proof missing, or the version keeps the card hidden, the card says why and adds "Retry" and "Read it in
Decisions". Its own choices, "Park the card" among them, stay throughout in the Inbox.

An older Codex question may name only the launch repository. The Queue then looks there for the card. If an older
marker or deliver question records neither a version nor a read failure, the Inbox still reads once and shows any
saved card without confirming its version. A Claude Code deliver menu then says
`The job recorded no version with this question`, offers no "Yes, deliver" and offers "Retry" and "Read it in Decisions".

In Decisions that card has three buttons while its job waits on the question, and in In review even where it does not:

- **Approve & release Show me first** removes the marker and answers the job's question, which wakes the job to finish
  its merge. It releases exactly the version you are looking at: the line above it names the commit, and where the job
  has moved on nothing is released and the card says why. Repairs the job makes after the release merge without asking
  you again. The button is off, with the cause, where the saved proof is missing, its decision card is empty or it is of
  another version than the job asked about, where that version is malformed or could not be read, or where the project's
  queue reader is too old.
- **Request changes** sends your note to the job as its answer and leaves the marker on. It needs a note, and is off
  where the job no longer waits on its question; write to the job in its own tab instead.
- **Put aside** only hides the card, the merge and its question together, and runs nothing. The card returns when the job
  has a new commit or a new write-up, or asks a new question. Undo brings it back at once.

A release that did not finish stays at the top of the rail and says what is known: the marker is off but the job was not
told, the marker is off and could not be put back after the job changed, or the release did not finish. Its "Open job
tab" takes you to the job. Check Show me first on the Board before you try again. A marker question asked together with
other questions keeps its own choices in Decisions, and is released on the Board.

Turning Show me first off for that card on the Board also removes the marker and then answers that question; the Board
line says whether a question was answered. A merge already queued is listed as missing proof, since Show me first does not stop it.

For an approval question (deferring findings, accepting disclosed testing gaps or approving a settings change past Tier
2), the panel checks whether the approval can be recorded before offering the approving button. Where it cannot be
recorded, that choice stays disabled in Inbox and Decisions and the footer shows `This approval cannot be recorded: <cause>`.

The card shows the question's words and a `PR #<n>` link, not the question's "Approval covers" line. At the bottom of the
card, `Verification receipt` starts closed. Open it to read the card, the full pull request address, the commit and the
review or settings policy the answer covers. Your answer still sends the job's question unchanged. Where the panel cannot
read that line exactly, it draws the line as written and shows no receipt.

![Fabraik Queue Decisions view showing the waiting rail grouped by project on the left, the selected merge decision card with What changed, Why it waited, Recommendation and answer box in the center, and the Proof Viewer Test log tab with command receipts on the right](media/queue-decisions.png)

![Fabraik Queue Floor view showing acme-app and client-portal rows across Suggested, Ready to build, Building, Awaiting your yes and Merged today columns, with Next ranks, job progress bars and Show me first badges](media/queue-floor.png)

![Fabraik Queue Board view for acme-app showing Needs you, Backlog, Ready to build, In progress and Merged columns, with Review merge, Move to Ready, Blocked notices and Show me first switches](media/queue-board.png)

Decisions, Floor, Board and Settings open over the window and close with Esc or Close. Each view's header has the buttons Decisions, Floor, Board and Settings, which switch between the views, and shows when it read,
as "Read at 14:02", with Refresh and Close. Its middle counts the cards waiting on you, the sessions running and the
merges made today, and says "not read" in place of a count it cannot make. The Decisions and Floor buttons repeat the
waiting and running counts, and the Settings button counts the unsaved changes while Settings is open. Under the
header, the Board has a project list with each project's waiting count, its Coordinator's state, a search box that
filters its cards, "Open coordinator" while the Coordinator runs and a button that opens the Coordinator controls, and
Settings says what is unsaved. A card being built on the Floor or the Board shows its step, how long its job has run
and, where the job has an open tab, "Open tab". The side sheet of a merge awaiting you shows the job's test receipts and
opens its full proof in Decisions. Decisions lists the waiting cards in a rail, split into "Holding up work"
and "When you can" and grouped by project, with the selected card beside it: its text, which scrolls above its answers, and its saved proof in a column of its own.

The proof has four tabs, and each says so where something was not recorded or could not be read:

- **Screenshots** shows one screenshot large, with what the job says to look at, over all of them small. Press a small
  one to choose it.
- **Before & after** shows the pairs the job named, side by side.
- **Test log** shows what the decision card says passed, failed and went untested, then the job's test receipts.
- **Diff** shows the files changed and the change itself. The panel reads the test receipts and the diff the first time you open either tab. Where one is
  long it shows the first part and says how much.

Press any screenshot in Decisions, the Inbox, a side sheet or a merge report to open it over the whole window. There, Fit shows it
whole and 100% shows it at its own size, the arrows and the left and right keys move between screenshots, and Esc returns you to where you were.

Long text scrolls from the keyboard too. Press Tab until the card's text, the Test log, the Diff or a screenshot at 100% has
the outline, then use Page Down, Page Up, Home, End and the up and down arrows. In the Diff and a screenshot, the left and right
arrows move it sideways, so press Tab again before you use them to change screenshot.

In Decisions, `j` and `k` move the selection. A list at the
top of the rail filters it to one project. The count in the header stays that of every project. A merge and the question its job asks you about it
are one card. Decisions, Floor and Board each read the tracker on their own. One
that opens within 30 seconds of the start of a clean read draws that read with its "Read at" time and skips the
tracker read; a Board so opened still reads its merge reports. A clean read is one with no problem line, no board or
part of a board it could not read, and no failed read recorded after it. Any other of them reads the tracker as it opens, even while another view's read still runs. Such a view
shows no change made since its read, a move made in another view included, until Refresh, and every answer and move
still checks the card's live state before it writes. In those views Refresh stays pressable while a read runs, with
"Reading" before the read time. A press then queues one more read in that view, however often it is pressed, which
starts once the running read ends, and the view says "Reading, one more queued". Closing a view drops the read it
queued, and a read it began still finishes and saves its result. A press of Refresh, Retry, Read it in Decisions, a card's
sheet as it opens, a move or Show me first press on the Board or in its side sheet, a waiting menu answer sent in a view and a picked
retro proposal each take a read that begins after them. Other answers keep their receipt until the next read confirms
it. After a failed read, the Refresh icon is drawn in the blocked colour beside its "Refresh failed:" line. The saved
queue records the failure, so a view opened later shows the line too. A retry shows "Reading" like any read, and the
line stays until a read succeeds. A failure Herdr reports before the queue could finish, or one met before any queue
was saved or while another write or a leftover lock held it, shows only in the view that met it, and a view opened
then may draw a recent clean read without it.

The rail's second list, "Handled today", keeps a receipt for each card you handled today, with Undo where the answer can
be taken back, and it is still there when you open Decisions again. A card you put aside or dismissed on an earlier day that is still
in the queue is listed below as "Put aside earlier". A merge or question another computer holds stands apart as
"Parked on <machine>" and is not counted as waiting on you.

An answer that did not reach the Coordinator that takes it stays at the top of the rail as an "Unresolved delivery failure"
until you send it again or press Dismiss. The card says that the queue refused the answer or that its command could not run,
and does not repeat what you wrote. "Open Coordinator" goes to that Coordinator, or asks the project to start it in its
saved default runtime. It is off where the project's Home could not be read, and the card says so. Where a Home has come
to run the project since the queue was read, nothing is started and the card says to refresh the queue.

Each waiting card in Decisions shows how long it has waited as the time its agent asked it. An example is "Waiting since 14:02", with the date when that was not today. Only a waiting menu records when its agent asked, so other waiting cards say "Wait time not recorded". A menu whose ask time cannot be read says "Wait time unreadable". The time comes from the job's own ask, never from the board or GitHub.

A card's open pull requests are links on its Decisions card and its Inbox card, "PR #412" or "PR #412, draft", and a press
opens one in your browser. Where the queue has no safe address for them, or could not read the whole list, the card says
so and why.

Each waiting card in Decisions also shows the agent that holds its card, Claude Code, Codex or Antigravity, both in the rail and before the open card's title. It is shown by that agent's icon alone, with its name as the tooltip, or by its name where Herdr gives no icon. It is the runtime the card's newest claim names. A card with no claimed runtime, or whose board was not read, says "Agent unknown". A claimed Board card in Ready to build, Building or Awaiting your yes shows the same mark before its number.

The Board's Coordinator controls offer "Project settings", for any project, which opens Settings for that project. Close
or Esc there returns to that Board with the controls open.

The project line shows its Coordinator from Herdr's live layout. The
coordinator status reads "Coordinator working", "Coordinator waiting on you",
"Coordinator done", "Coordinator idle" or "Coordinator starting", or why there is none: "No Herdr space for this
project", "No Coordinator tab in this project's space" or "Coordinator not running". Where Herdr cannot say, it reads
"Coordinator state unread: <cause>". A Board shows its own project's problem lines and the lines that belong to the whole
machine, never another project's. Where the read holds no board for the project, it says "No board read for this
project".

![Fabraik Queue Settings view for acme-app showing This machine and project scope pills, Claude Code and Codex seat rows with an edited oracle badge, the Fresh jobs group, Review routes and Owner gates with protected pull request markers](media/queue-settings.png)

In Settings, "This machine" holds the cap on agents running at once. It saves at once and applies on this machine only.
If a Home manages a project's seats and workflow settings, the Enrolled projects row and the project's own scope
both point you to that Home. Choose the Home's scope to make changes. The project has no local editor or Save button.

A project with its own installation has five sections, even when a Home enrolls it.
Seats lists the project's seats by runtime, Claude Code or Codex, with their model, effort and turn limit. Opening a seat
edits its draft, and one Save commits every staged seat of the project to `main` in one commit. A Claude seat
names its model without a version, since Claude Code picks the version when a job starts. A seat's change applies
to next jobs; running jobs stay pinned. Once Settings has read the save back from `main`, its receipt offers "Undo",
which puts the values that save replaced back as unsaved edits for you to save and opens no pull request. There is no
"Undo" where Settings cannot tell what the save replaced, as when another change reached `main` just before it.
Fresh jobs holds the default job runtime, the runtime a fresh job starts on: "Default", which follows the coordinator's
runtime (under Antigravity, Claude Code, or Codex where Claude Code is not installed), or a runtime the project runs. A
worker machine runs Claude Code jobs only. A start that names another runtime or model still wins, resumed jobs keep
their runtime, and a Home's setting covers the projects it runs. Every choice saves directly to `main` with "Save to main", opens no pull request and offers no "Undo".
The section is left out where the project's release does not give the setting.
Review routes (the supplemental reviewer and the Antigravity Claude fallback) and Owner gates
(Wait for you and Plan approval) offer each value as a choice. A choice `main` takes directly saves with "Save to main":
a tightening of Wait for you, Plan approval on, the Antigravity Claude fallback Off, or any supplemental reviewer. Any
other choice opens a protected pull request that waits for your approval of that exact change, and its option is marked
"requires protected PR + owner approval" before you choose it. Where a group holds both, "Save to main" takes the first
kind and the rest stay staged for the pull request. A
saved tightening of Wait for you, Plan approval or the Antigravity Claude fallback offers "Undo (opens protected PR)",
which opens a pull request restoring only what it tightened. Add-ons (Runtimes, Herdr, Greptile, Docs site and
Cross-family review) always go by one pull request: "Open pull request" opens an editor, nothing is sent until you
confirm, a project keeps at least one runtime, and with one runtime cross-family review is off. A runtime cannot be
turned off while one of its seats has a saved change; reset those seats to their default first. A project's pull
requests read
Pending until `main` holds their change, when they read Applied, and each has a "View pull request" button. A pull
request that merged while Settings was closed is read to Applied when Settings opens again, until Herdr restarts. For
an adopter's `runtimes`, `herdr`, `greptile` or `docsSite` change, the receipt of the press that opens the
pull request says its branch needs more work, since its checks cannot pass until a job follows "Settings chosen at
install" on it. [The settings reference](INSTALL-SETTINGS-REFERENCE.md#changes-past-tier-2) says which changes save
directly and which need a pull request. A project whose Fabraik release cannot open settings pull requests shows
"Update the Home first" or "Update it first" in place of the four sections after Seats.

Settings reads each project's `main` when it opens and on Refresh. For projects that offer settings pull requests, it
reads them when you first open the scope, on Refresh and after a pull request opens. It never reads on a timer.
A read keeps your unsaved drafts and drops any change `main` already holds. Settings runs one read and one write at
a time. Refresh is off during a read or save, and Save is off during a read.

A project whose settings cannot be read, or whose Fabraik release has no settings reader, shows
a "Problem:" line while the others are drawn, as does a Home whose project list cannot be read. A failed save shows
"Save failed:" and its cause with Retry, and keeps your drafts; a failed pull request shows "Pull request failed:" and
keeps your choices. A save or pull request that ended with no result reads "not confirmed". After a pull request or an
Undo, Retry or Undo stays off until a Refresh has read every settings pull request it lists. After a save Retry stays on, and the line asks
for a Refresh first. A project this machine no longer lists stays the chosen scope with a "Problem:" line until you
choose another. [The Settings view](DESIGN-SYSTEM-VIEWS.md#settings-view) describes how it is drawn.

## Read it from a phone

The optional Queue companion lets your phone, through Tailscale, or a browser on this computer read what waits in the
Inbox, and its screenshots. It is read-only, so you answer and approve in Herdr. Run it only on a Linux computer with one
login account. [The companion guide](../src/.agents/skills/herdr-setup/references/companion.md) says who else must not
use it, and how to set it up, pair a device and remove it.

## What the panel gathers

The `boards` list in the panel's `queue.json` cache holds an entry for each repository with a queue reader.

- **Open cards.** Each open card on the board, in the order the board gives them. For each card the panel records its
  column, which is the board's Status, and its place in that column. It also records its open blockers and the machine
  and runtime of its newest claim. Last, it records the kind of item the card waits on, such as a merge or a question.
  A Done card is left out.

## Where it comes from

- **The board.** The board read that each repository's collector, `scripts/owner-queue.mjs`, already makes for the queue.
  A project that a registered Home enrolls is read through that Home's `owner-queue.mjs`, never a script in its clone: the
  Home's project list names the clone, and the Home reads its board and merge reports. A clone that is also registered on
  its own is read once, through its Home.
- **Workflow release.** The collector checks the [release record](INSTALL-RELEASE-REFERENCE.md#the-installed-release-record)
  in the checkout's `.agents/factory-manifest.json`. Only an enrolled clone with no local manifest uses its Home's
  manifest. A malformed manifest stops collection for that project. Decisions warns if the governing manifest is
  missing, its release record is missing or invalid, or the release is newer than the panel's.
- **Settings.** The `state` command of `scripts/settings.mjs` reads fetched `main`, including just before a seat save
  so "Undo" knows what the save replaced. For a project with its own installation, `main` saves, `pull` and `undo`
  open a pull request, and `status` reads the open settings pull requests and each one's state.
  For an enrolled project the panel runs the Home's `scripts/settings.mjs` with `--project` and `--clone`. If fetched
  `main` has neither the settings file nor the manifest, the panel shows the Home's path and skips the project's
  settings pull requests. The Home skips the clone's classifier and git hooks except for the project's own pre-push
  hook and push gate on the one push of a save to `main`, as [the settings
  reference](INSTALL-SETTINGS-REFERENCE.md#run-it-for-an-enrolled-project) says. The machine cap is written through the
  script that serves the first registered repository: its own, or its Home's where a Home enrolls it.
- **Worker machines.** The lead file names the workers. Each job's questions are read from its own computer, by the
  workflow copy the job was launched from, and the ask files there are their only record. A worker that sets its own
  `HERDR_APP_HOME` reads as fully read with no questions, because Herdr's remote command does not carry that setting; its
  waiting session still shows with "Answer in its tab".
- **Card claims.** The newest comment on a card that begins with `Claim:`. It names the machine and runtime that took the
  card.

## Limits

- **Unreadable is never left out or empty.** The panel records a repository's board as unreadable, with its cause, when the
  board read fails. The same holds when a card's content does not resolve. No partial list stands in for it.
- **Unread details.** A card whose details were not read keeps its column, place and blockers. It records its cause in
  place of its claim and what it waits on, so its claim is not known.
- **Unnamed sources.** When a queue source such as worktrees fails, the board names that source. A card with no
  named wait may still be waiting.
- **Place in the column.** Only a board read that left no card out gives a card its place. A read that recovered
  omitted cards gives no place, and the board says why.
- **Enrolled projects.** The panel shows an enrolled project's cards and merge report and gives it the controls any
  project has: answer, put aside, undo, move, Show me first and relay. Each runs the Home's `owner-queue.mjs` with
  `--project` and `--clone`, in the Home and never in the clone, and writes to the board and repository the Home lists
  for that project; an answer to a waiting merge goes to the Home's Coordinator. Picking a weekly retro proposal is
  refused for an enrolled project; pick it in chat. An action is refused with its cause, before any write, for a
  folder the machine record neither lists nor reaches through a listed Home, a clone two Homes enroll, and a folder
  under a Home whose project list cannot be read. When a Home's project list cannot be read, the Home's problem line
  names the cause and the panel withholds each folder under that Home's `projects/`. The panel marks no card as an
  epic, on any board.
- **Repositories without a queue reader.** A repository with no queue reader has no entry, and its problem line says
  why.
- **Logos.** Only a space on this machine shows its logo. A space on another machine keeps Herdr's letter tile, as does
  a repository with no logo. The narrow rail keeps its index numbers. A change to a logo, a repository added through
  `herdr-setup` or an upgrade of Herdr waits for the next run of `fabraik.mjs herdr`, which [the queue panel install
  guide](INSTALL-QUEUE-PANEL.md) explains. That run derives the spaces list again.
- **Size.** When the cache would be over one mebibyte (1 MiB), the panel's read limit, the panel records every board as too
  large to show.
- **Companion and another computer.** The companion lists a question from another computer without a decision card or
  screenshot.
- **Companion and a hidden Inbox.** While the Inbox is hidden, a session that has only changed state can be listed
  without its question or screenshot, and the companion's page says that not everything was read. With Herdr closed, it
  gives no list.
- **Companion and a question that just changed.** Where the process holding a question is killed and writes nothing, the
  companion can list it and serve its screenshot until the panel's next read. A screenshot whose sending began before a
  question's deadline can arrive after it.
- **Companion exposure.** The companion finds a wrong Tailscale setting after it is made and does not prevent it, and it
  cannot detect a tunnel made with anything else. [What it
  exposes](../src/.agents/skills/herdr-setup/references/companion.md#what-it-exposes) says what that puts at risk.

## Where to go next

- [Install the queue panel](INSTALL-QUEUE-PANEL.md) gives the install steps.
- [The life of one change](../workflow/AI-WORKFLOW-job.md) follows one card from approval to a commit on main.
