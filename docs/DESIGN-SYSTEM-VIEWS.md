---
description: The Decisions, Floor, Board and Settings views the Herdr queue panel draws over the window.
---

# Design system: views over the window

## Views over the window

These patterns govern the four views the queue panel's mod draws over the window: Decisions, Floor, a project's Board
and Settings. A view is drawn when the mod is opened as a window overlay with the props `{ view: "decisions" }`,
`{ view: "floor" }`, `{ view: "settings" }`, `{ view: "settings", repository }`, which opens on that project's scope, or
`{ view: "board", repository }`, where `repository` is the project's folder. Read it in Decisions, a retro's Open in
Decisions and a card sheet's Open full proof in Decisions add `fresh: true`, and the last adds `item`, the card
Decisions selects as it opens. The Inbox's Decisions, Floor, Board and Settings controls, a retro's Open in Decisions,
the Board's project dropdown, a card sheet's Open full proof in Decisions and the Floor's Open board control open them.
Any other props draw the [Inbox](DESIGN-SYSTEM-HERDR.md#queue-panel). Each view reads the saved queue as the Inbox's
deliver menus do and the tracker as [the queue panel page](QUEUE-PANEL.md#what-the-panel-shows) says, and takes the
[panel's theme roles](DESIGN-SYSTEM-HERDR.md#queue-panel), so it follows the owner's Herdr theme and adds no colour
value of its own beyond [the per-theme palette](DESIGN-SYSTEM-HERDR.md#per-theme-palette). Each uses Herdr's interface
font and sets only sizes and weights, except the monospace parts that the [shared header](#the-shared-header) names, and
the Board's column titles, which are capitals.

### The shared header

Every view's header is one fixed row, 48 high, on `surface` over a `border` lower edge, 12 at its sides and 12 between
its three parts. At its left are the view buttons "Decisions", "Floor", "Board" and "Settings", 3 apart. Each is a control
32 high outlined in `muted`, 11 at its sides and of 6 radius, holding a 14 icon and 6 beside it the view's name at 12.5
medium in `muted`. The current view's button has `foreground` semibold text on `selected` under a `muted` outline, takes no
press and is labelled "<name>, current view". A button opens its view in the one window overlay, in place of the view
showing. The Board button opens the Board of the Board's own project, of the selected card's project in Decisions, else
of the first project the read lists, and is off, in `dim`, while no project has been read. Where the bar is too narrow
for the left part, the names are cut short and the icons and pills keep their size.

| View button | Icon | Count pill |
|---|---|---|
| Decisions | The panel's own `inbox.svg` | Waiting, in `blocked`, outlined in its chip tint |
| Floor | Herdr's `layers.svg` | Running, in `working` |
| Board | Herdr's `panel-left.svg` | None |
| Settings | Herdr's `settings.svg` | The unsaved drafts, in `working`, only in the open Settings view |

A count pill is 18 high and at least 18 wide, 6 at its sides and of 9 radius, its count in monospace 11 semibold in its
role's text shade on its chip tint. The tint stands on an opaque `surface` ground of the same radius, so the count keeps
4.5:1 on the current and hovered button. A zero count and a count not read draw no pill.

The middle part holds three counts at 12, the same in every view: waiting, running and merged today. Each is a 7 round dot,
a `foreground` semibold monospace number and a `muted` word, 5 apart. A `dim` middle dot stands between the counts, 8 from
each. The middle part keeps its own size between a left and a right part of equal basis, so it sits centred.

| Count | What it counts | Dot | Not read when |
|---|---|---|---|
| "<n> waiting" | The cards that wait on the owner with no handled mark | `blocked`, `idle` at zero | No read is loaded, or the read has a problem |
| "<n> running" | The working sessions in Herdr's agent list | `working`, `idle` at zero | Herdr cannot give the list, or it holds a session the panel cannot read |
| "<n> merged today" | The merges the Floor's Merged today column draws | `done` | No read is loaded, the read is not from today, any project's board or merges cannot be read, a board holds a problem, two boards share a repository, the digest is not read for a project, or the read has a problem and no board |

A count not read says "waiting not read", "running not read" or "merged today not read" beside an `idle` dot, never a
partial number. The pills of the Decisions and Floor buttons take the same waiting and running counts.

The Board and Settings draw a slim row straight under the bar, on `surface` over a `border` lower edge with 12 at its
sides. Settings' is 34 high with 10 between its parts and holds what is unsaved in Settings. The Board's is 51 high with
8 between its parts, holds [the Board's own controls](#board-view) and scrolls sideways where they do not fit.

At the right of the bar are the read time, "Read at 14:02", in monospace 11 `dim`, then the Refresh icon, the panel's
own refresh.svg at 14 in a 26 by 26 ghost control labelled "Refresh", which stays on while a read runs but in Settings,
where it is off while a settings read, a save or a settings pull request runs, and, in the overlay, the close control,
labelled "Close overlay" with the tooltip "Close (Esc)", except in Settings opened from a Board, where it returns to
that Board as the [Board view](#board-view) says. The view buttons, Refresh and Close show before a cache is read. The
close control is one pattern, shared with the side sheet and, 26 high with 6 at its sides, the Inbox header: a ghost
control 28 high with 8 at its sides, a 6 radius and a 1 `muted` outline on `surface`, `border` on the Inbox header's,
holding the 14 x icon and 5 beside it an "Esc" keycap, with no "Close" word. The keycap is monospace 10, padded 1 by 4,
with a 4 radius and its own 1 `border` outline on `canvas`. The icon and keycap are `muted` at rest and `foreground`
under the pointer, where the control's fill is `hover`; on focus its outline turns `foreground`. Monospace, Herdr's
terminal font, sets only digits, clock times, card references and the close control's "Esc" keycap at 10: the view
buttons' count pills and the header's read time at 11, the three counts at 12, [receipts and
diffs](DESIGN-SYSTEM-HERDR.md#monospace-evidence) at 11.5, a verification receipt's values at 11.5, a side sheet's read
time and reference, a sheet receipt's command and outcome, a job's elapsed time, a Decisions rail row's reference and
the digits of its wait time, a section heading's count, the reading column's reference and wait time, a commit in a Show
me first card's footer and the digits of
the Merged today bar's read time, each at 11, and that bar's references and row times at 11.5. On Settings, it sets a
count and the cap and turns boxes, as that view's section names. On the Board, monospace also sets a column's count chip
at 10.5, a card's and a Needs you entry's reference, a merged entry's time and a Ready card's rank digit at 11, and a
blocker link's number at 11.5.

While a read runs, the word "Reading", or "Reading, one more queued" once a press has queued a read, stands before
the read time in 11 interface text in the text shade of `working`; the Refresh icon takes that shade and the
control is labelled "Refresh, reading now" or "Refresh, one more read queued". Settings queues no read, so it shows only
"Reading" and "Refresh, reading now". After a failed read, while no read runs, the icon takes the text shade of
`blocked` and the control is labelled "Refresh, the last read failed". The view's "Refresh failed:" line stays through
any retry until a read succeeds, and a view opened meanwhile shows it
too where the saved queue recorded it. The header adds no motion.

### Decisions view

#### Theme roles

| Role | Use |
|---|---|
| `surface` | View background; the rail's, the response footer's, the Merged today bar's and the close control's background; an outlined Show me first control's fill at rest; the count pill's ground; the Proof Viewer's tab bar, its tabs at rest and the bar over its screenshot |
| `canvas` | The ground of the reading and proof columns and of the empty block; the note box's, the close control's keycap's and a parked row's background; the outline at rest of the card's text, the Test log and the Diff |
| `foreground` | Text, including every problem line, which its label leads, a delivery failure's text, the current half of the rail's switch, the current proof tab, a chip's label on Herdr's own colours, a selected rail row's kind chip label, the current view button, the numbers of the three counts and, on Herdr's own colours, a selected rail row's reference and wait time, since `muted` on `selected` can fall under 4.5:1 there; the label of a Show me first card's Put aside; the outline of a focused control, link or rail row, of the card's text, the Test log or the Diff with the keyboard, and of the project select's highlighted row, a check in the project select |
| `muted` | Secondary text: an unselected rail row's reference and wait time and, in a known palette, a selected one's, a rail section's and a repository's name, the other half of the rail's switch, a receipt's title, an agent's name where Herdr gives no icon, "Agent unknown", a tinted agent icon, a proof tab at rest, a proof line saying what is not recorded, being read or cut short, the names over a pair, a thumbnail's caption, an unchanged line of a diff, the empty block's note, a handled item's chip, the close control's icon and keycap at rest, a view button's icon and name at rest and the words of the three counts; the outline of the rail's switch, of the project select and its list, of a parked row, of a delivery failure's buttons, of the view buttons and of the close control; the outline of an outlined answer control, a Show me first card's included, of Undo, of Clear, of a pull request link, of a verification receipt, of a proof tab, of a screenshot, of Enlarge and of the proof's Try again; an answer box's outline at rest; the reading column's reference, wait time, block labels and lines saying what is not recorded or not linked; a Show me first card's footer lines; the Merged today bar's references, row times, read time and "+<n>", its name where no merge is listed, and the outline of its name, chips and rows |
| `dim` | A disabled control, Send and the Board button included, the Merged today bar's name apart; the read time, and the middle dots between the three counts |
| `raised` | Background of a reading block, a rail row at rest, the rail's switch, the project select, the empty block and a Merged today chip |
| `popover` | Background of the project select's list |
| `selected` | The background of the selected rail row, of the current half of the rail's switch, of the current proof tab and of the current view button |
| `border` | The header's lower edge, the rail's and the reading column's right edges, the line between two repositories, the dashed line above the parked rows, the Merged today bar's upper edge; the tab bar's lower edge; the outline of a reading block, the screenshot's stage, a rail row at rest, a receipt and the close control's keycap; the footer's top edge |
| `done` | The chip tint of a merge's chip; the merged today dot; the Merged today bar's dot on an unseen merge and, in its text shade, the bar's name; an added line of a diff, in its text shade |
| `ansi5` | The chip tint of a question's chip |
| `working` | The chip tint of a usage-limit stop's chip and of the Floor button's count pill; the running dot |
| `accent` | The chip tint of a suggested card's and a weekly retro's chip; the outline of the selected rail row and of the current thumbnail; an "@@" line of a diff, in its text shade; the recommendation's tint and rule; the main Show me first control's background and outline; a pull request link's label, in its text shade |
| `accent_foreground` | The label of the main Show me first control |
| `idle` | The dot of a zero waiting or running count and of a count not read |
| `blocked` | The chip tint of a failed run's and a waiting menu's chip and of the Decisions button's count pill, and of an In review merge's chip; Request changes' label and a removed line of a diff, each in its text shade; a delivery failure's tint, outline and label; the waiting dot |
| `solid`, `solid_foreground` | The main answer's and Send's background and outline at rest, and their text; focused, they take `accent` and `accent_foreground`, as in the panel |
| `background`, `hover` | An answer box's background, and an outlined or ghost control, a rail row and the Merged today bar's name, chips and rows under the pointer, as in the panel; `hover` is also the fill of the project select's highlighted row |

These are the panel's chip roles for the same kinds, so a kind reads the same in the Inbox and here.

A rail row also takes a 3 wide rule at its left in its kind chip's role, except a parked one.

The tolerated literals are the spacing, the sizes and the widths.

- Spacing:
  - the rail controls' 10 at the top and sides, 8 below and 8 between them;
  - the rail list's 8 padding, 12 between its groups and 8 between rows;
  - a rail row's 10 by 9 padding and 5 between its lines;
  - a delivery failure's 11 by 10 padding and 6 between its parts;
  - the reading column's 18 at the sides, 16 above and below and 14 between its parts;
  - a reading block's 13 at the sides, 11 above and below and 5 between its lines;
  - the footer's 16 at the sides, 11 above and below and 8 between its parts, with 7 between its buttons;
  - the proof column's 16 at the sides, 14 above and below and 12 between its parts;
  - 4 around the Diff's text, inside its outline;
  - the proof tab bar's 14 at its sides and 8 between its tabs, and a tab's 10 at its sides;
  - 12 around the screenshot shown, a thumbnail's 6 padding and 4 over its caption, and 8 between thumbnails and between
    the two sides of a pair;
  - the empty block's 24 at the sides of its pane and 20 above;
  - the Merged today bar's 14 at its sides and 8 between its parts, 6 at the sides of its name and between its chips, 8 at
    the sides of a chip, 14 at the sides of its open rows, 8 below them and 4 between them, a row's 6 at its sides and 3
    above and below, and 6 between the parts of a chip or row;
  - the empty block's 18 by 16 padding and 8 between its lines.

  A receipt takes the
  [queue panel's spacing](DESIGN-SYSTEM-HERDR.md#queue-panel). The reading column's meta row has 6 between its parts, and its title
  row puts its agent mark 8 before the title: an 18 icon, or the 11 word. A rail row's first line puts a 13 agent icon
  6 before its reference.
- Shapes:
  - a rail 310 wide that shrinks to no less than 240 before anything scrolls sideways;
  - a switch 32 high and a project select 30 high, each with a 6 radius, list rows 28 high and a list at most 400 high;
  - a delivery failure's buttons 28 high;
  - a Merged today bar whose line is 37 high, with a name 24 high and a 6 radius, chips 200 by 24 with a 5 radius and 32
    kept for their "+<n>", and rows at least 24 high with a 6 radius in an area at most 40 percent of the view's height,
    which then scrolls;
  - a reading and a proof column that share the width beside the rail 42 to 58, the first at least 300 wide and the
    second at least 360, scrolling sideways with the rail where the window is narrower than all three at their least;
  - a footer at most 60 percent of the column's height, which then scrolls within itself;
  - a Show me first control and the note box 30 high with a 6 radius;
  - a pull request link 24 high with 8 at its sides and a 5 radius;
  - a proof tab bar 40 high, its tabs 28 high with a 5 radius;
  - a screenshot's stage with an 8 radius under a bar 39 high, and thumbnails three to a row with a 7 radius;
  - an empty block at most 760 wide, centred in its pane;
  - a 7 radius for a rail row, a delivery failure and a reading block, and a 10 radius for a receipt and the empty block;
  - a 6 dot.
- Sizes:
  - 11 for the monospace parts the shared header names;
  - 11.5 for the Merged today bar's chips and rows, 12 semibold for its name and 11 for its read time;
  - 10.5 bold for a rail section's name and 11.5 semibold for a repository's;
  - 12 semibold for the switch and 12 medium for the project select;
  - 12 semibold for a proof tab and the "Screenshot 1 of 3" line, and 11 for a thumbnail's caption and the names over a pair;
  - 12.5 semibold for a rail row's title, and 11 for its reference and wait time;
  - 10.5 bold for a reading block's label;
  - 11 for the meta row's reference and wait time and a Show me first card's footer lines;
  - 12 for a pull request link, a Show me first control and the note box's label;
  - 13 for the pane's text;
  - 17 for the reading column's title and 18 for the empty block's title.

The pane's line height is 1.45, the reading column's title uses 1.3, and a rail row's title and an open Merged today
row's title 1.35.

#### Component patterns

- The [shared header](#the-shared-header). Under it come any problem line, then the rail at the left and the detail
  pane filling the rest: the reading column, then the proof column. The Merged today bar stands under all three.
- The rail opens with a switch of two equal halves, "Waiting (3)" and "Handled today (2)", which choose what it lists.
  The current half is on `selected`, and its accessible name ends ", current list". Under the switch, while the waiting
  cards show, the project select reads "All projects (3)" or "fabraik (2)" and filters the waiting and parked cards
  alone. It is [the queue panel's select](DESIGN-SYSTEM-HERDR.md#component-patterns). Its list names every project the
  read holds with the count of its waiting cards, 0 included, or "not read". The header's count stays that of every
  project.
- The rail lists the waiting cards in two sections, each headed by its name and drawn only while it has a card:
  - "Holding up work", the merges awaiting a yes, blocking questions, usage-limit stops and waiting menus;
  - "When you can", the suggested cards and failed runs.

  In a section the cards stand in the queue's order under their repository's folder name, the repositories in order of
  first appearance, with "Project not read" for a waiting menu whose project could not be read. A rail row is a button. Its first line
  holds its agent's icon, or the agent's name where there is no icon, then its reference, "card <n>", and its chip at the
  right. Its second holds the whole title, which wraps and is never cut. Its third holds its wait time, "Waiting since
  14:02". The icon is named by the program's name for a screen reader and in its tooltip. A press selects the row.
- A merge and the open question of its own job about it, a deliver, marker or approval question that can be answered
  here, are one card: the question's. An answered question, one whose session has gone and an unrelated one hide nothing.
- A merge or question another computer holds is parked: it stands below the waiting cards under "Parked (<n>)", with a dashed
  outline and no rule, reads "Parked on <machine>" in place of its wait time and is in no count. A press selects it. One held
  on this machine, or whose machine is not known, waits as any card does.
- An answer that did not reach the Coordinator that takes it is an "Unresolved delivery failure", first in the rail in both
  lists and under every filter. It names the project and card and holds the title, one of two fixed causes, "the queue
  refused it" or "the queue command could not run", never the owner's words, and "Open Coordinator" and "Dismiss". It stays
  until the answer is sent or it is dismissed. Open Coordinator selects the pane of that Coordinator while it runs, else asks
  the project's own opener for it with no runtime named and says "Requested this project's Coordinator." An enrolled
  project's opens on its Home; where the read lacks that Home the button is off beside "This project's Home is not in this
  read". Any other reason the button is off, or a refusal, stands in the same place.
- A release of Show me first that did not finish is the same card, with one of three causes: "the marker is off, but the job
  was not told", "the marker is off: the job changed and GitHub did not put it back" or "the release did not finish; check
  Show me first on the Board". "Open job tab" stands in place of Open Coordinator: it selects the job's session and closes
  the view. That session is the most urgent terminal whose folder lies in this card's worktree and in no other card's.
  With none, it is the terminal that asked, only where Herdr ties that one to no card and no terminal in a worktree that
  more than one card names may be this card's. Where there is none the button is off beside "No open tab of this job was
  found". A press finds the session again, and where it is gone selects nothing, leaves the view open and draws the
  button off. The card stays until a release of that card ends or it is dismissed.
- One row is selected: it has a `selected` background and an `accent` outline, and the detail pane shows its card. As
  the view opens, the card its `item` prop names is selected where the rail holds it, and otherwise a waiting card, the
  first where no prop names one. `j` selects the next card of the rail and `k` the one before, stopping at each end,
  while the waiting cards show, no box holds the keyboard, no modifier is held, the project list is closed and no sheet
  is open. When the selected card is handled, leaves the read or is filtered out, the waiting card now in its place is
  selected, else the last. For a card handled in the view or gone from the read, that place is counted over the cards
  the rail drew, so a merge hidden behind its question counts for nothing.
- A kind chip has its label in its role's text shade on its chip tint, outlined in that tint: `done` for a
  merge awaiting a yes, `ansi5` for a blocking question, `working` for a usage-limit stop, `accent` for a suggested
  card and `blocked` for a failed run and a waiting menu. In the rail and the reading column an In review merge and a
  marker question read "Show me first" and every other answerable menu "Live menu", each in `blocked`. A handled card's chip is `muted`, with no fill or outline.
- The detail pane shows the selected card drawn whole. The reading column scrolls and holds, in order:
  - the meta row, which wraps: the kind chip, the reference, "<folder> card <n>", the card's pull request links and the
    wait time in the rail's words;
  - the title at 17 in semibold, led by its agent mark: Herdr's icon for the runtime its card's newest claim names,
    alone, with the program's name for a screen reader and as its tooltip, or the name as a word where Herdr gives no
    icon;
  - for a merge, and for a question that stands for one, the merge's text as reading blocks: "What changed", "Why it
    waited", "Recommendation" and "Rest of the decision card", or, where what changed cannot be told from the rest, the
    whole card under "Decision card" in the first one's place and no last one. A card the read
    did not split, with either part absent or unusable, is drawn as plain text: every line as written under the muted
    note "Shown as written, without formatting or links." One whose read says why it gives no change keeps its
    formatting. For any other item, its detail in one block with no label. A deliver or marker question whose card
    [its version hides](DESIGN-SYSTEM-HERDR.md#states) has that state's line in such a block, in the merge's place;
  - for a marker or approval question, its own words in a block after those;
  - last, for an approval question, [its verification receipt](DESIGN-SYSTEM-HERDR.md#queue-panel).
- A reading block is a `raised` box in a `border` outline, its label in `muted` over its text. The recommendation's has no
  outline: it is on the `accent` tint behind a 3 wide `accent` rule at its left. A block with nothing recorded says "Reason
  not recorded" or "Recommendation not recorded" in `muted`.
- A pull request link is a button in a `muted` outline with its label in the text shade of `accent`: "PR #<n>", or "PR
  #<n>, draft". Its tooltip is "Open pull request <n> in the browser", which a press does. First comes one for each pull
  request the item's approval questions name, at the address in the question's approval line, drawn also where the board
  is unread or the question is a Coordinator's. Then comes one for each open pull request of the card, only at the address
  the queue built for the project's own repository. Each address is drawn once, and one the card's list holds keeps its
  place and label there. Where a listed pull request has no address and no link has its number, a `muted` line says "No
  pull request link: <cause>". Where the list was not read whole, one says "Pull requests not read: <cause>" after them.
  An Inbox card has the same links under its meta line.
- The proof column holds [the Proof Viewer](#proof-viewer), for every card.
- The response footer is pinned under the reading column on `surface` with a `border` upper edge, and never scrolls away.
- The footer of a Show me first card, an In review merge or its job's marker question asked alone, holds in order:
  - the 11 `muted` line "Releases only if the job is still at <commit>. Later repairs merge without asking again.", or
    why the release is off, as [the states](#states) give it;
  - three controls, each 30 high: "Approve & release Show me first", filled in `accent`; "Request changes", in a `muted`
    outline with its label in the text shade of `blocked`; and "Put aside", in a `muted` outline;
  - the note box, labelled "Note for the job", with the placeholder "Say what should change", on `canvas` and with no
    Send. Enter in it presses Request changes.

  The release is bound to the commit, the write-up and the question drawn: a read that lands before the press changes
  nothing it sends. It leaves the receipt "Released at <commit>. Answer queued for the job" or "Marker removed; no
  question of its job was waiting", with no Undo. Request changes sends the note as the typed answer to the marker question
  and leaves the marker on. With no question waiting it is off, there is no note box and the line "No question of this job
  waits for a note. Write it in the job's tab." says so.
- Put aside on a Show me first card runs nothing. It hides the merge and its question together, with the receipt "Put aside
  for now" and Undo, until the job's commit or write-up changes or it asks a later question; a job that stops changes
  nothing. A merge with no complete proof is hidden only while its own question is.
- A marker question asked with others keeps its groups and one "Send answers", and adds the `muted` line "Release Show me
  first on the Board" and Put aside. It offers no release.
- Any other card's footer, answers and refusal line are the panel's, and so are the commands its answers run. Its
  answer box ends in a solid "Send", labelled "Send answer for card <n>". Send is off while the box is empty or a
  command of the card runs, and has the spinner before its word while the answer is sent; Enter in the box presses
  it.
- Under "Handled today" the rail lists the receipts of the cards handled today, newest first, with Undo where the answer can
  be taken back. An answered question counts by when its answer ended. The receipts stay for the day, a view opened again
  included. A card the read still holds that was put aside or dismissed on an earlier day stands below, under "Put aside earlier (<n>)"
  and outside the count. With no receipt for the day the list reads "Nothing handled today". A handled card the queue has
  confirmed waits again if the same version comes back.
- When no card waits under the filter and no problem line shows, the detail pane holds the empty block. It reads "Nothing
  needs you" in semibold and, once the owner has handled a card today, "You handled <n> cards today.", with "card" in the
  singular for one. Under one project it reads "Nothing in <folder> needs you", and for a project not read the cause as a problem
  line in its place.
- The Merged today bar is docked under the three columns, across the whole view, on a `border` upper edge. Its one line
  holds its name "Merged today (<n>)" with a chevron, a chip for each of today's merges, the header's read time and, while
  the digest holds a merge, "Clear (c)". The count is the header's, and its merges stand project by project in the read's
  order, each project's newest first. The name is one button that opens and closes the rows and says in its accessible
  name whether they are open; with no merge today it is off. The bar starts closed at each opening of the view.
- A chip is a button 200 wide holding the reference in monospace `muted`, "<folder> #<n>" where the subject ends
  "(#<n>)" and otherwise "<folder> <first seven of the commit>", then the title, cut; its tooltip is the time and the whole
  subject. The line draws as many whole chips as fit, at the person's zoom, and counts the rest as "+<n>". Before its
  first measure it draws them all, clipped.
- Open, the rows take the chips' place below the line, one for each merge: the reference, the whole title, wrapped, and
  the time. The rows are no taller than their content up to 40 percent of the view's height, then scroll.
- A chip or row opens its merge's sheet. Its accessible name is "<folder>, <subject>, <hh:mm>", led by "Not seen, " where
  it has a 6 dot in `done`: while its merge is unseen and in the digest. Clear empties the digest, which removes the dots
  and changes no count, chip or row. While a sheet is open the bar's controls take no press and no Tab.
- A problem line starts with its label: "Problem:" for the queue's own problems, and the panel's labels for a failed
  Refresh or Clear press. Each sits above the rail and the pane.
- Tab moves through the header, the switch, the project select, the delivery failures, the rail's cards, the card's text, its
  pull request links, its verification receipt, the footer's buttons, the note box, the proof tabs, the Test log or the Diff where one shows, the current
  tab's controls and the Merged today bar, in that order, and wraps.
- The card's text, the Test log and the Diff are Tab stops that scroll from the keyboard, regions named "Card text", "Test
  log" and "Diff" for a screen reader. Each stands in a 1 outline, `canvas` at rest and `foreground` with the keyboard.
  With no modifier held, Page Down and Page Up move the text by 90 percent of the height on screen, Down and Up by 40, and End
  and Home to its ends; in the Diff, Right and Left move it sideways by 40. Every other key acts as it does elsewhere in
  the view, and so does every key while a control inside the text holds the keyboard. Screenshots, Before & after and a diff
  being read or not read have no such stop.
- A press on such a text outlines it as Tab does, since Herdr does not tell the two apart. Where a text gets shorter while the
  same card shows, as when the window widens, blank space can stay below it until the next key or card.
- What the keyboard reaches is brought into view, since Herdr's scroll does not follow it. Tab and Shift-Tab scroll the
  rail, the reading column, the footer, the proof tab or the open merged rows to the part that holds the focused control, and
  `j` and `k` scroll the rail to the card they select. Each rail label, card and receipt, each reading block, the
  verification receipt, each footer line, each part of a proof tab and each merged row is a direct child of its area,
  which is all Herdr can scroll to. Another card
  starts at the top of its text, footer and proof, a new version of the card or of the merge whose proof it draws at the
  top of its text and proof, and another tab at the top of its proof; a read or a redraw of the same version and tab keeps
  the place.
- The view takes the keyboard as a press starts that disables or removes its own control: an answer, a retro choice, a release,
  Request changes, Put aside, a Dismiss, an Undo, Clear, by its button or `c`, or the proof's Try again. It takes it again
  when the shown card gives way to another through `j`, `k`, a command that ends or a read, when a read shows a new version
  of the shown card, or of the merge whose proof that card draws, and when a read after one that drew the cards finds the
  saved queue absent or unreadable. Herdr would otherwise hand it to the terminal behind the view, and what the owner typed
  next would go into that job. A command or read that ends with the same card shown at the same version leaves the keyboard
  where it is, as does a press on a rail card, and an open sheet, Lightbox or project list keeps it.
- Motion is the merge sheet's slide, as on the Floor.
- No all-caps labels, eyebrows or arrow suffixes, no middle dots but the shared header's two, and no monospace beyond what the shared
  header names.

#### Proof Viewer

- A tab bar holds "Screenshots (3)", "Before & after", "Test log" and "Diff". All four are drawn for every card, and the
  current one's accessible name ends ", current tab". A tab scrolls under the bar and opens at its top. Another card, or a new version of the
  card, starts at Screenshots and its first image.
- Screenshots holds a stage: a bar with "Screenshot 1 of 3" and "Enlarge", then that screenshot at the stage's width. Under
  it is one "What to look at" block with the note the job wrote for it, then every screenshot as a thumbnail with its
  number. A press on a thumbnail chooses it. A press on the large one, or Enlarge, opens
  [the Lightbox](DESIGN-SYSTEM-HERDR.md#lightbox) there. The first screenshot that can be shown is chosen at first.
- Before & after holds each pair: its label, then its two screenshots at half the width under "Before" and "After". A press
  opens the Lightbox at that screenshot.
- Test log holds the decision card's Passed, Failed and Untested lines, whole and in the card's order, then the test
  receipts. Diff holds Git's file summary, then the change against `main`. Both follow
  [monospace evidence](DESIGN-SYSTEM-HERDR.md#monospace-evidence).
- Opening Test log or Diff reads both once for the version drawn, in one read. It is kept in memory while the card and its
  version stay drawn, and a reply for another card or version is dropped.
- A note, a pair's label, a receipt and a diff are plain text.

| Proof | Shows |
|---|---|
| A job with no visual change | "Screenshots (0)" and "This job says it has no visual change" |
| A screenshot with no note | "What to look at: not recorded" |
| A path that is not a stored copy | "This screenshot cannot be shown" in its place |
| No pair recorded | "Before and after pairs not recorded" |
| A check label the decision card has no line for | "<Passed, Failed or Untested>: not recorded" |
| No test receipts in the write-up | "Test receipts not recorded" |
| Test log or Diff being read | "Reading" |
| Receipts or a diff not read | "Test receipts not read: <cause>" or "Diff not read: <cause>" with "Try again" |
| Receipts or a diff cut short | "First 1,500 of 3,210 lines shown.", then "Open the pull request for the rest." where the card links a pull request |
| A merge recorded as missing its proof | "Screenshots" with no count and, in each tab, "Screenshots", "Before and after pairs", "Test receipts" or "Diff", then " not read: <fact>" |
| A merge whose version the saved queue does not name | Its screenshots and pairs, and "Test receipts" or "Diff", then " not read: the saved queue does not name its version" |
| A card with no saved merge | "Screenshots" with no count and "This card has no saved proof" in each tab |
| A deliver or marker question whose card [its version hides](DESIGN-SYSTEM-HERDR.md#states) | "Screenshots" with no count and "No proof is shown for the version the job asked about" in each tab |

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue" in the detail pane, under the shared header |
| No cache | "No queue read yet" in the detail pane, under the shared header |
| A cache it cannot read | "Queue cache unreadable: <cause>" in the detail pane, under the shared header |
| A card it cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, and the rest of the view drawn |
| A Show me first card with no complete proof, or whose decision card is blank | "Release needs the saved proof of this version: <cause>" and the release off |
| A marker question whose version was not read or is malformed | No decision card or screenshot, "The version this question asks about was not read: <cause>" and the release off |
| A marker question of another commit | No decision card or screenshot, "The saved proof is commit <commit>. The job asked about <commit>." and the release off |
| A marker question of the same commit and another write-up | No decision card or screenshot, "The saved decision card is not the version the job asked about" and the release off |
| A project whose queue reader cannot release from here | "This project's queue reader predates releasing from Decisions. Use Show me first on the Board." and the release off |
| A release refused, the marker put back included | The card stays with "Approve & release failed: <reason>" in its footer |
| A release that did not finish | A delivery failure in the rail with its cause, and the card stays |
| Request changes with an empty note | The card stays with "Request changes needs a note" in its footer |
| A card key the read repeats | Its first card drawn once, and one "Problem:" line naming the key |
| A card whose read gives no claimed runtime | "Agent unknown" in place of its agent mark, with the card drawn whole |
| Problems in the cache | One "Problem:" line each, first |
| No waiting card and no problem | The empty block, and "0 waiting" in the header |
| A handled card or delivery failure record it cannot read | "Handled card not read: <key>" or "Delivery failure not read: <key>" as a problem line, the record left as it is |
| A whole store of them it cannot read | "Handled cards not read: <cause>" or "Delivery failures not read: <cause>" as a problem line; nothing is written over it, and new ones last as long as the open view |
| A card the owner handled | Its receipt under Handled today and the next card selected, until Undo restores it |
| A reply refused, typed or chosen | The card stays with "<button> failed: the queue refused it", or "<button> failed: the queue command could not run", in its footer |
| Any other press refused | The card stays with "<button> failed: <reason>" in its footer |
| A board entry the view cannot read | The rest of the view drawn |
| No merge today | "Merged today (0)", its button off, and no chip |
| Today's merges not countable | "Merged today not read: <cause>" as a problem line in the bar, with no name button, chip or row |
| A read running, or one queued behind it | "Reading" or "Reading, one more queued" before the read time, the Refresh icon in the text shade of `working`, and Refresh still on, a retry after a failure included |
| A failed Refresh or Clear press | Its problem line above the queue last read, whose time the header keeps showing; after a failed read the line stays until a read succeeds, and while no read runs the Refresh icon takes the text shade of `blocked` |

### Floor view

The Floor is a grid of every project's open cards: a row for each project, a column for each stage. Each card's tile is
a button that opens the card's side sheet, and each merged tile one that opens its merge's sheet; Esc, Close or a press
outside closes it. A Building card may carry an Open tab control, and each project's cell an Open coordinator control
and an Open board control, which opens the project's Board in place of the Floor. Nothing else in the view, beyond the
shared header's view buttons, Refresh and Close, is a control or takes a key.

![Floor with a row for each project, a column for each stage and the stage counts](media/queue-floor-stage-bands.png)

#### Theme roles

| Role | Use |
|---|---|
| `surface` | The heading row, each project's row and side sheet fact boxes; the side sheet's panel and its header; a later rank badge |
| `canvas` | The Floor ground, an empty stage cell, a parked card's tile and the side sheet's body |
| `foreground` | Text on a lit tile and the kind line; a count line of "<n> need you"; every problem line, which its label leads; the focus outlines of tiles, Close, Open tab, Open coordinator and Open board; in the side sheet, its heading and the card's title, outcome, stage, blockers and what it waits on |
| `muted` | Secondary text: the stage headings, a Coordinator state that was not read, and on a tile that is not lit its reference, an agent's name where it has no icon, its step's name, its state line and its blocked note, and an unseen merged tile's time; the outline of Open tab, of Close, of a parked card's tile and of a tile under the pointer; in the side sheet, the card reference, "No visual change", the reading line, the note that the card text goes on, "No What to build section in the card text", the agent line, "No open blockers", "Not read" and "Nothing here waits on you" |
| `dim` | The read time, "Nothing for you", a job's elapsed time and a seen merged tile's time; in the side sheet, fact labels and the times in its head |
| `raised` | Background of a tile that is neither lit nor parked, of an unseen merged tile and of Open tab; transparent fill of a seen merged tile |
| `hover` | A ghost or outlined control under the pointer, Open tab, Open coordinator and Open board among them |
| `border` | The header's lower edge; the lines between cells and rows; the outline of a tile that is neither lit nor parked and the 2 px rule and outline of a seen merged tile; the side sheet's left edge, its header's lower edge and the fact box outline; an action footer's upper edge |
| `chrome` | The shade over the Floor behind the side sheet, with the alpha `a6`, 65 percent, appended |
| `idle` | The rule at the left of a blocked note in the side sheet; a Coordinator idle's pill; a "Parked on <machine>" chip |
| `accent` | A lit tile's outline and, as its faint tint, its fill for a suggested card; the top rule and count chip of the Suggested stage; the step bar's last step while it is the current one |
| `ansi5` | A lit tile's outline and faint fill for a blocking question; the top rule and count chip of the Ready to build stage; the rank 1 badge and "Next" |
| `working` | A lit tile's outline and faint fill for a usage-limit stop; the top rule and count chip of the Building stage; the spinner; the text shade of "Building now"; a step bar's current step before the last |
| `blocked` | A lit tile's outline and faint fill for a failed run, a waiting menu or an agent waiting on the owner; the rule at the left of a tile's blocked note and of a project cell whose Coordinator waits on the owner; a tile's "Show me first" chip; the chip tint of a merge report's chip for a merge whose record does not add up; the chip in a side sheet's head for what waits on the owner |
| `done` | A lit tile's outline and faint fill for a merge awaiting a yes; the top rules and count chips of the Awaiting your yes and Merged today stages; an unseen merged tile's 3 px rule and the chip tint of its New chip; the chip tint of a merge report's chip for a merge that needed nothing or waited; a step bar's finished steps; the `exit 0` badge of a test receipt |
| `selected` | A step bar's steps not yet reached |
| `solid` | The fill and outline of the merge sheet's Open pull request control |
| `solid_foreground` | The text of the merge sheet's Open pull request control |

A lit tile has a 1 px outline in its role and a fill of that role's faint tint, with its reference and blocked note in
`muted`, a working agent's line in the `working` ink and its other text in `foreground`; the kind line and the outline
carry the kind, so colour never carries it alone. A tile that is neither lit nor parked rests on `raised` under a `border` outline.
`muted` is held to 4.5:1 on `raised`; `dim` marks times, counts and side sheet fact labels. A merged tile is never lit. An unseen
merged tile has a 3 px `done` rule and `raised` fill; a seen tile has a 2 px `border` rule, a transparent `border`
outline and a transparent `raised` fill. A tinted agent icon takes the colour of the line it sits in.

In the side sheet, the panel is on `surface` under a `border` left edge, its body on `canvas` and an action footer on
`popover`. A card's blockers appear in its facts; a card waiting on the owner keeps its response actions in the footer.

The project column is 205 native pixels wide; the five stage columns share the remaining width. The grid stands 12 px
in from the view's sides and 10 px under the header, and its project rows touch, each under the line of the one above.
Project cells have 12 px padding, stage cells 8 px. Stage headings use 11.5 px muted semibold labels in sentence case,
left aligned, each with its count chip after it, under 2 px semantic top rules. A tile has 9 px at its sides, 8 px above
and below and 4 px between its parts. Lit tiles and unseen merges have a 3 px rule. A card tile and an unseen merged
tile have a 6 px face radius; a seen merged tile has a 4 px face radius. The outer tile focus wrapper has an 8 px radius.
Under the pointer a tile face lifts 1 px inside its stationary pointer target and takes a `muted` outline, its fill as at
rest. The spinner turns once in 900 milliseconds. A tile has a title capped at three lines of 17 px, a 13 px agent mark
and a 12 px spinner; a step bar 4 px high with 3 px between its steps; a 20 px rank badge; and a 24 px Open tab control
over its lower right corner. Its reference, agent name, state, step name, kind, elapsed time and merge time use 11 px
text, "Next" 10 px bold, its title 12.5 px and a project name 13 px semibold.

#### Shared side sheet

![Card side sheet of a merge awaiting a yes, with its facts, test receipts and answer footer](media/queue-card-side-sheet.png)

![Merge side sheet of a merged change, with its report and test receipts](media/queue-merge-side-sheet.png)

The Card and Merge sheets are shared by Floor, Board and Decisions. The sheet sits at the right edge, 460 native pixels
wide and capped at 92 percent of the view. Its `surface` header, at least 53 px high, holds one row that wraps whole and
cuts nothing: the chip for what the card or merge is, the project's folder name ("<folder> merge" for a merge), the card
or commit reference and the times, with the close control outside that row at the right. A card's times are how long it
has waited, where something waits, and when the read was made; a merge's is "merged at <hh:mm>". The chip is a handled
item's, then the waiting item's kind or "Parked on <machine>", then what lights the card, and otherwise "Suggested",
"Merging" or the Board column's name; a card whose details were not read, or that is in no column, may have none. A
merge's chip says how its report went, where the report says. Its `canvas` body scrolls. Where actions exist, a fixed
`popover` footer, its text 13 px, keeps them visible while the body scrolls. Header and footer have 16 px side insets and
12 px vertical padding; the body has 16 px insets and 14 px gaps.

Four live facts occupy two equal columns and two rows on `surface`, outlined with a 7 px radius, 10 px padding and 8 px
gaps. Labels are 10.5 px and values 12 px. A card shows Stage or Column, Agent, Blockers and Coordinator, with Blockers
"Not read" where the card's details were not read; a merge shows Commit, Merged at, Pull request and Outcome. Pending or
unavailable report facts say so; a direct change says No pull request and Direct change. Recessed `background` evidence
wells have an outline and 7 px radius. Prose uses Herdr's interface face; anchors, clocks, supplied commands and test
results use its terminal face.

A Test results well lists a job's test receipts. Each receipt is its label in `muted` at 11 px with its outcome as a
badge at the right, and under them its command in monospace, at most three lines with the tooltip holding all of it.
Only `exit 0` takes the `done` role; any other outcome is a neutral badge, and where one shows, the line "A non-zero exit
can be a test broken on purpose; the receipt does not say." follows the receipts.

The sheet slides in and out over 150 milliseconds, ease-out. A fresh opening starts off-edge for its first draw.
Escape, Close or a press outside starts dismissal, immediately makes sheet controls inert and returns focus to the
opener, or the view fallback if the opener is gone. The sheet remains mounted through its exit and then unmounts.
Reopening during exit reverses the transition; an earlier transition or report cannot replace the new opening.

#### Component patterns

- The [shared header](#the-shared-header), drawn whenever a cache is shown and, in the overlay, before it is read. Any refresh failure line comes next, then the
  cache's problem lines, then the grid. Each problem line starts with its label.
- The grid is a table labelled "Floor" with six columns. It fits the pane's width and never scrolls sideways, so the
  project column stays in view, which Herdr's lack of a sticky position makes the way to keep it. Its header is fixed
  and only the body scrolls, vertically. The first head is labelled "Project" for a screen reader and draws no text;
  each other head names a stage and shows its count when the read supports an exact total. A known empty stage shows 0; an incomplete read omits any total it cannot establish.
- A row for each project, in the order of the read. Each stage cell holds that stage's tiles in board order; a stage
  with no card is an empty cell.

  | Board card | Cell |
  |---|---|
  | Title starts "Proposed: ", whatever its column | Suggested, the title shown without the prefix |
  | Column Ready | Ready to build |
  | Column In progress | Building |
  | Column In review | Building, with "Merging" as its step |
  | Column Awaiting push | Awaiting your yes |
  | Column Backlog or none | Not drawn |
  | Any other column | Not drawn; the project cell says "Card <ref> is in <column>, which has no stage here" |
  | A merge dated on today's local date | Merged today |

  A reference is "#<n>" for a number and the key as written for a string.
- A project cell starts with the project's folder name at 13 in semibold, which wraps and is never cut, with a tooltip
  holding the whole name. Then come, in order:
  - the Coordinator pill, on every project: "Coordinator <state>" as the header's pill in the state's role, or the line's
    words in `muted` where it has no state. A Coordinator waiting on the owner also puts a 3 wide `blocked` rule at the
    cell's left. The line never has an agent icon or a spinner;
  - the count line, the number of lit tiles in the row, each card counted once whatever lights it: "<n> need you" in
    `foreground`, "Nothing for you" in `dim`, and "At least <n> need you" where something the count rests on was not
    read, with no line at all where that count is none, since a card may need the owner. Not read means a card's
    details, what cards wait on or an agent's state, which the lines below name. A row that cannot be read has no count;
  - a problem line for each part of the board the read could not give;
  - at the cell's foot, their words starting where the name does, a ghost "Open coordinator" control where the
    Coordinator runs, named "Open coordinator of <folder>", and a ghost "Open board →" control, named "Open the <folder>
    board", that opens the project's [Board](#board-view) over the window, in place of the Floor. Neither takes a press
    while the side sheet is open.
- A tile is a rounded `raised` box with an id and a tooltip holding the reference, the full title and, where the card is
  parked or blocked, where or why. It shows, in order: its kind line where it is lit, the head row, the title, a
  Building card's step, its agent's state line, its blocked note and its chips. A merged tile is the same box with its
  time and its subject, with no mark and no state line.
  - The kind line names what lights the tile: the card's own kind, or "Agent waiting on you" where its agent alone
    lights it. A card its own kind already lights keeps that kind and role, so a merge awaiting push stays lit and
    counted until it merges.
  - The head row is the spinner, on a Building card while its agent works, named "Building now", then the agent mark and
    the reference, then at its right "1 Next", the rank badge and word of each project's first Ready card where the order
    is read, or how long the card's job has run ("under 1m", "12m", "1h 5m"), named "Running for <time>". The time shows
    only where a tied terminal's job names this card.
  - A title is capped at three lines with no ellipsis, the tooltip holding the rest. A blocked note reads "Blocked: waits
    for <cards>", with a 2 wide `blocked` rule at its left.
  - A Building card's step is a bar of four steps, finished ones `done` and the current one `working`, or `accent` on the
    last, named "Step <k> of 4, <name>", over the step's name: "Started", "Building", "Proof ready" or "Merging".
  - A card whose waiting question or merge another computer holds is parked: unless its agent lights it, its tile is
    dashed on `canvas`, it carries a "Parked on <machine>" chip, cut to the tile with the whole in the tooltip, and it
    is left out of "need you" and the waiting count. A Building card with a show-me-first marker carries a "Show me
    first" chip.
  - A Building card whose job has an open tab carries an "Open tab" control over the tile's lower right corner, beside
    its button, named "Open tab of card <n> in <folder>". The tile keeps its place clear, and it takes a line of its own
    where the chips leave no room. It selects the job's tab and closes the view. It takes no press while the side sheet
    is open.
- An agent shows on the cards of Ready to build, Building and Awaiting your yes, never on a Suggested or a merged tile.
  Herdr's agent terminals on this computer tie to a card, the first rule that holds winning: a card session's name and
  the project's folder, then the terminal's live folder in the card's job worktree, then its launch folder there. Where
  several terminals tie to one card, the most urgent state wins: waiting on you, working, done, idle, error, none
  reported.
  - The mark is Herdr's own icon for the terminal's program, 13 wide: a one-colour glyph in its line's colour, or a
    picture, each named for a screen reader by the program's name, which is also its tooltip. A program with no icon shows
    its name as an 11 word.
  - A card with no tied terminal shows the program its claim names, with no state line, and a card whose claim names no
    runtime, or whose details were not read, shows no mark.
  - The state line is the spinner and "Building now" for an agent working now, except on a Building card, whose head row
    spinner says it. Otherwise it reads "Agent done", "Agent idle", "Agent state unknown" or "Agent state not reported",
    and none where the kind line already says the agent waits.
  - An agent waiting on the owner lights its card in `blocked`, and the card counts once however many things light it.
- A Merged today cell holds the merges the read lists that fall on today's local date. An unseen merge has a 3 px
  `done` rule; a seen merge has a 2 px `border` rule. Its time is in `muted` while unseen and `dim` once seen, and
  an unseen merge has the New chip before its time, 6 apart.
- A minute timer redraws the elapsed times and reads nothing.
- A card's tile and a merged tile are buttons. A click, Enter or Space opens the side sheet of its card or merge, Tab
  reaches each tile in the order the grid draws them, and each is named by its kind line, where it is lit, and its
  tooltip. A focused tile's outline turns `foreground`, and under the pointer its face lifts with a `muted` outline.
- The side sheet is drawn by the Floor at its right edge, over a `chrome` shade covering the rest of the view; while it
  is open the tiles beneath take no press and no Tab. It is a dialog named "<folder> card <ref>" for a card, or
  "<folder> merge <sha>" for a merge, with the first seven characters of its merge commit, and takes focus when it
  opens. Tab and Shift+Tab move through its controls, Close first, and wrap at either end, so focus stays in the sheet
  while it is open. Every press in its card, and every read that changes or removes its card's answers, gives focus back
  to the sheet itself, as when it opened, unless Close holds it. Its header is the [shared side
  sheet's](#shared-side-sheet), with [the close control](#the-shared-header), named "Close" with the tooltip "Close
  (Esc)". Its body scrolls. A card shows its title, the four facts, its outcome, evidence, including what it waits on,
  and test results; where it waits on the owner, the response actions are in the fixed footer, sent through the queue
  and refused by name where the card moved. The footer of a Building card whose job has an open tab also holds "Open job
  tab", which selects that tab and closes the view, and that of a waiting merge an outlined "Open full proof in
  Decisions", which opens Decisions at that card. Opening a card's sheet reads every project again, and the sheet counts
  a read as current only when the queue cache records that the read began after the sheet opened, or in the same
  millisecond where it is the sheet's own read; until then a line above the earlier read says why. Opening a merge's
  sheet reads no project. A report the queue kept from an earlier read, by any view or by the Board's own reading of its
  merges, shows at once with no reading line. The queue keeps a report for a day unless a part of it could read
  differently later, such as a screenshot whose download failed. Otherwise the sheet runs the queue's report of that
  merge, `queue.mjs report <repository>@<sha>`, or waits on the read of it already running; while that runs the body
  reads "Reading this merge's report", and a run that fails shows "Report not read: <cause>" with Try again, which reads
  it again, and Mark as seen. Only the latest opening's reply is drawn. Dismissal and focus return follow the [shared
  side sheet](#shared-side-sheet) pattern.
- A card sheet's Test results are drawn for a card in Building or Awaiting your yes whose details were read and whose
  item is not handled. A waiting merge shows the job's test receipts, which the sheet reads once, as it opens, with
  `queue.mjs proof`, for a merge whose saved version is whole; they are drawn only for the version the sheet shows, and
  otherwise read "Test receipts not read: this card's proof changed" beside "Try again". A Building card with no waiting
  merge reads "Screenshots and test results show once this job's proof is ready."
- A merge's sheet has the outcome chip in its head, the kind chip's pattern in `done` for "Merged, nothing needed you"
  and "Merged after it waited for you", and in `blocked` for "Merged, but its record does not add up". Where the reasons
  could not be read, no chip says how the merge went. Its report reads in this order:
  - The title, the card's, or the pull request's where the card was not read.
  - The four report facts.
  - "What changed" with the pull request's summary as markdown. A summary that holds anything Herdr could draw as
    an image or as HTML, which includes a less-than sign before a letter such as a command placeholder in backticks,
    is drawn as plain text instead: every line as written under the muted note "Shown as written, without formatting
    or links.", with no markdown and no links. A link in a markdown summary opens only through the system opener's
    http/https guard. HTML comments are left out, as GitHub leaves them out, one written inside backticks included.
  - "Why it did not wait", or "Why it waited" for a merge that waited, in lines. A merge that needed nothing says
    which level its project merges at ("This project merges finished work on its evidence unless something needs you."
    or "...unless it changes what you see."), whether it says it has no visual change or shows its screenshots, and that
    its checks passed with nothing failed or untested and its review settled every finding, that it finished everything
    its card asked, that it needed no sign-off and is easy to undo, and that its card had no Show me first label when it
    merged. A merge that waited shows the "Waiting for you:" line as recorded. A merge whose record does not add up reads
    "Not known: its write-up holds <holds> and its card has no Waiting for you comment."
  - The screenshots, each a [press into the Lightbox](DESIGN-SYSTEM-HERDR.md#screenshots) under its "Screenshot <k>" and
    8 apart, at the body's measured width and the height their own proportions give, at most 360 high, so no empty band
    is drawn above or below one; a taller one is scaled down whole, never cropped, with empty space beside it. Before
    the body's width is first measured, a screenshot's box spans the body's width and is at most 360 high; or, where the
    change says it has no visual change, "No visual change" in `muted`. A merge with neither reads "Screenshots not
    read: it shows no screenshot, and its Evidence section has no line saying no visual change".
  - "Test results": the card's Passed, Failed and Untested lines, then the job's test receipts. Where the lines could not
    be read, "Test results not read: <cause>" stands in their place and the receipts follow.
  - Mark as seen, or the word "Seen" in `muted` once the merge is seen, and "Open pull request #<n>", which opens the pull
    request in the system's browser, in the fixed footer. A report that loads into the open sheet is seen at
    once, and one that lands after the sheet closed is not; Mark as seen is offered where it is not seen, and pressing
    it clears the merge's New chip, and its dot in Decisions, in every view.

  A field the reader could not read is a problem line, "<group> not read: <cause>", in the place of its group, and
  never an empty group; so is a screenshot that could not be fetched, "Screenshot <k> not read: <cause>", and one whose path
  is not a stored copy, "This screenshot cannot be shown", with the others still drawn. A change that went to main with no pull request reads "No report: this change went to main
  without a pull request." above Mark as seen or Seen, and a report the panel cannot read reads "Report not read: the queue
  printed a report this panel cannot read", with Try again and Mark as seen.
- Motion is the spinner, on a card an agent is working on now and nowhere else, and the shared side sheet slide. Herdr
  gives a mod no signal that the owner wants less motion, so the spinner's words, "Building now", shown or given as its
  name, carry its meaning without the motion, and the slide cannot be turned off.
- Herdr gives a mod no sticky position, no line clamp with an ellipsis and no reduced-motion signal. The fit-width grid,
  the height cap with its tooltip and the words each answer one.
- Stage headings use sentence-case labels and monospace counts; other labels follow the shared header.

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue", under the shared header and with no grid |
| No cache | "No queue read yet", under the shared header and with no grid |
| A cache it cannot read | "Queue cache unreadable: <cause>", under the shared header and with no grid |
| Problems in the cache | One "Problem:" line each, above the grid |
| A read with no projects | "No projects in this read" |
| A read with no list of boards | "Problem: this read has no boards this view can read", and no grid |
| A board entry that names no project | "Problem: board entry <n> is not one this view can read", with no row for it |
| A project whose board it cannot read | Its row, the name, its Coordinator line and controls and one cell reading "Board unreadable: <cause>", never an empty row |
| A card in a column with no stage | "Card <ref> is in <column>, which has no stage here" in its project cell |
| Card order, what cards wait on or card details not read | "Order not read: <cause>", "What cards wait on not read: <parts>" or "Details not read: cards <refs>" in its project cell, and the count a floor |
| Herdr's terminal list not read | "Agent state not read: <cause>" above the grid, every card showing its claim's program and no state line, and the counts a floor |
| Herdr's program table not read | "Agent icons not read: <cause>" above the grid, each claim showing its runtime's name |
| Job worktrees not read | "Agents in job worktrees not matched to cards: the worktree list was not read", or "its queue reader's release predates worktree reading", in its project cell, and the count a floor |
| A Coordinator waiting on the owner | Its pill in `blocked` and the rule at the project cell's left |
| A Coordinator state not read | The reason in `muted` in the project cell |
| A card parked on another computer | A dashed tile with its "Parked on <machine>" chip, counted in its stage but not in "need you" |
| A card with no job tab or no run start | No Open tab control or no elapsed time |
| An agent waiting on the owner | The card lit in `blocked`, counted once |
| An agent building now | The spinner, named "Building now", on its card |
| A project's merges not read | "Merges not read", "Merges not in this read" or "Merges unreadable: an entry is not one this view can read" in its Merged today cell |
| A read from an earlier day | "Not read today" in each Merged today cell |
| A read running, or one queued behind it | "Reading" or "Reading, one more queued" before the read time, the Refresh icon in the text shade of `working`, and Refresh still on, a retry after a failure included |
| A failed refresh | Its problem line above the grid until a read succeeds, the header keeping the time of the read drawn, and while no read runs the Refresh icon in the text shade of `blocked` |
| A side sheet opening | "Reading this card's current state. Until that read lands, this is the earlier read." above the earlier read |
| A side sheet whose read failed | "Current state not read: <cause>. This is the earlier read." above the earlier read |
| A side sheet whose read was replaced by one that may have begun before it opened | "Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read." above the earlier read |
| A side sheet over a cache with no read time it can trust | "Current state not confirmed: this read gives no start time the panel can trust." above the read |
| A side sheet's card moved off the Floor | "Not on the Floor now: the card is in <column>", or "Not on the Floor now: the card has no column", in place of its stage |
| A side sheet's card gone from the read | "Not on the board now: this read lists no open card <ref> in <folder>, so it has closed or left the board", and nothing else |
| A side sheet whose card cannot be shown | Its "Card not shown: <cause>" line, or its board's unreadable line, and nothing else |
| A merge sheet reading its report | The opener facts and "Reading this merge's report" in `muted`, with no control but Close |
| A merge sheet whose report was not read | "Report not read: <cause>" as a problem line, with Try again and Mark as seen |
| A merge sheet whose report is not one the panel can read | "Report not read: the queue printed a report this panel cannot read", with Try again and Mark as seen |
| A merge sheet's report | Its groups in order, a field not read named in its group's place, and "Seen" with the pull request link |
| A merge sheet of a change with no pull request | "No report: this change went to main without a pull request." with "Seen" |
| A merge the owner has not seen | The New chip on its tile or entry, and in Decisions a dot on its chip or row while the digest holds it, until its report loads or Mark as seen is pressed |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line above the grid, and every merge with the New chip |
| A side sheet's test receipts | "Reading test receipts", then the receipts, "Test receipts not recorded" or "No command receipt in the saved test receipts" |
| A side sheet's test receipts not read | "Test receipts not read: <cause>" as a problem line; "<n> receipt lines not read" for lines it cannot decode, and "First <n> of <m> lines shown." where cut |
| A side sheet's outcome not read or absent | "Outcome not read: <cause>" or "No What to build section in the card text" |
| A side sheet's agent not matched | "Agent not matched: <cause>" or "Agent state not read: <cause>", and no "Nothing here waits on you" |
| An answer refused in the side sheet | "<button> failed: <reason>", as in the queue |

### Board view

The Board is one project's steering board: five columns, Needs you, Backlog, Ready to build, In progress and Merged. It
says what is approved and in which order the coordinator builds it. Each card's title is a button that opens the card's side
sheet, the Floor's sheet; a Needs you entry and a blocker that is on the board open theirs the same way; a
Merged entry's title opens its merge's sheet; and on a GitHub board a card's move controls, or dragging the card,
change its column or its place, and its Show me first switch sets or removes its show-me-first marker.

#### Theme roles

| Role | Use |
|---|---|
| `surface` | View background; a column's background, a proposal card's and the background of a badge of rank 2 or later |
| `canvas` | A parked Needs you entry's background |
| `raised` | A card's, a Needs you entry's and a merged entry's background; an Open tab control's |
| `popover` | A card's and a Needs you entry's footer, the project dropdown's list and the In review note |
| `background` | The search box |
| `hover` | A ghost or outlined control's background under the pointer, and the Show me first switch's while it is off and enabled |
| `border` | The header's lower edge, the slim row's and a column header's; the outline of a column, a card, a Needs you entry, a merged entry, the In review note and a badge of rank 2 or later; a card footer's and a Needs you entry footer's upper edge |
| `foreground` | Text, including every problem line, which its label leads, a card's and an unseen merged entry's title text, the digit of a badge of rank 2 or later and the Show me first switch's words while it is on; the outline of a focused title, link, entry, search box, move control, Merged column control or Show me first switch |
| `muted` | Secondary text: the Coordinator words where the line has no state, a column's title, a card's reference, its agent's name where it has no icon and a tinted agent icon, a proposal's title, a card's step name, a Needs you entry's summary and scope excerpt, a seen merged entry's title, "Record not checked yet", "Record not read", the hidden-by-the-filter line and an empty column's line; a line saying moves, Show me first or dragging within Ready to build are not offered, the line explaining why the rank 1 card is skipped and the In review note; the search icon; the outline of the project dropdown and its list, the search box, the controls button, Open coordinator, the outlined controls and a parked Needs you entry; the Show me first switch's words, track outline and knob while it is off |
| `dim` | The read time, a column's note, a Needs you entry's reference, a card's elapsed time and a merged entry's time; the Show me first switch's words while it is disabled |
| `blocked` | The Needs you column's rule and count chip; a blocked card's left rule and its "Blocked" chip; a merged entry's "Disagrees" chip; a blocked note's fill, in its faint tint, and its outline, in its chip tint; the text shade of a blocker link |
| `idle` | The Backlog column's rule and count chip; a Coordinator idle's pill; a "Parked on <machine>" chip |
| `ansi5` | The Ready to build column's rule and count chip; the rank 1 badge's outline and, in its chip tint, its fill; the text shade of the "Next" label |
| `working` | The In progress column's rule and count chip; an In review card's left rule; the spinner and a step bar's current step before the last |
| `done` | The Merged column's rule and count chip; an Awaiting push card's left rule and its "Awaiting your yes" chip; an unseen merged entry's 3 wide rule and its New chip; a step bar's finished steps |
| `selected` | A step bar's steps not yet reached |
| `accent`, `accent_foreground` | A proposal's left rule, in its chip tint, and its line; a Needs you entry's "Full scope" link; a step bar's last step while it is the current one; the Show me first switch's track border and fill while it is on, and its knob in `accent_foreground`; the outline of a column a dragged card would land in, the base of the faint fill of that column's list, and the 2 high mark where the card would go in Ready to build |
| `input` | The Show me first switch's track fill while it is off |
| `solid`, `solid_foreground` | A Needs you merge's Review merge background and outline at rest, and its text; focused, it takes `accent` and `accent_foreground` |

A chip, a count chip and a state chip draw their words in their role's text shade on its chip tint, outlined in that tint.

A Needs you entry's rule and kind chip take the role of the item's kind, as Decisions' kind chips do.

The side sheet takes the Floor's roles. The tolerated literals are the spacing, the sizes and the shapes. Spacing: the
slim row's 12 sides and 8 between its parts; the search box's 8 sides and 6 between its parts; the columns' 10 around and
8 between columns; the lines above the columns' 16 sides, 12 above and 8 between lines; a column header's 10 sides, 8
above, 7 below and 3 between its row and the column's note, with 7 between its row's parts, which wrap; its notice's 12
sides and 8 above; its list's 8 around and 6 between cards; the footer slot's 8 sides and 6 above and below; a card's
body of 9 sides, 7 above, 8 below and 5 between its parts, with 6 between its meta row's parts; a card footer's 6 sides,
4 above and below and 4 between its rows, 6 between its controls, which wrap, and 4 inside its lines; a Needs you entry's
body of 9 sides, 7 above, 8 below and 5 between its parts and 6 between its number and its chips, which wrap, with its
footer 30 high at least, 6 at its sides, 3 above and below and 2 between its controls; a merged entry's body of 9 sides,
7 above, 8 below and 5 between its parts, with 6 between the parts of its first line, which wraps; a blocked note's 7
sides, 6 above and below and 3 between lines; the In review note's 7 sides and 6 above and below. Shapes: a 51 high slim
row that scrolls across; a project dropdown 239 wide; a search box 210 by 28 of 6 radius; a controls button 24 wide of 5
radius; a column of 8 radius, equal in width to the others and at least 214 wide, with a 2 high rule at its top in its
role; a 6 radius card, Needs you entry and merged entry, with a 3 wide rule at the left of a card, of a Needs you entry
and of an unseen merged entry; a 13 agent mark and a 12 spinner; a step bar 4 high with 3 between its steps; a 20 by 20
badge of 5 radius; a 19 high chip of 4 radius and 6 sides, with a 6 dot, and a 16 high count chip in a column header of 4
radius and 6 sides; a blocked note and the In review note of 5 radius; a 24 high Show me first switch of 12 radius
holding a 26 by 16 track of 8 radius and a 10 knob, which sits 2 from the track's top and 2 from its left while off and
12 while on; move, Open tab and Mark seen controls 24 high; the Merged column's outlined controls at least 24 by 24 of 6
radius, its Show all control across its footer at least 26 high; a 4 radius focus outline on a title and a link; and a 2
high drop mark inset 8 from each side of a card. Each column takes the full height of the row, and its list scrolls
inside it. Sizes: 13.5 for a Needs you entry's title and a merged entry's subject at a 19 line height; 13 for a card's
title at a 17 line height; 12 for the slim row's words, a proposal's line, a move's or Show me first's success, refusal
or not-read line, Move to Ready, the hidden-by-the-filter line and the line under an In review card's switch in the
sheet; 11.5 for a Needs you entry's summary, scope excerpt, Full scope link, Review merge, Accept and Reject, a column's
notice, a blocked note, the other move controls, Open tab, Mark seen and the switch's words; 11 for a column's title and
note, a card's reference, step name and elapsed time, a Needs you entry's reference, a merged entry's time, a badge's
digit and the In review note; 10.5 for the Coordinator pill, a compact chip and count chip and a merged entry's record
line; 10 for the "Next" label; with weight 600 for a column's title, a count chip, a Needs you entry's title, a merged
entry's subject, a badge's digit and a blocker link, 500 for a card's title, bold for the "Next" label, and a 1.4 line
height on a blocked note. Motion: the side sheet's slide, as on the Floor, the spinner and the switch knob's 120 ms
slide. Opacity: 60 percent on a dragged card while a column would take it, as on a disabled button.

#### Component patterns

- The [shared header](#the-shared-header), whose slim row holds, in order: the project dropdown, the Coordinator's state
  as a pill in the state's role, "Coordinator working", "Coordinator waiting on you", "Coordinator done", "Coordinator
  idle" or "Coordinator starting", the search box, then at its right "Open coordinator" and the Coordinator controls
  button. A line with no state is muted words: "Coordinator not running" where the Coordinator tab has no agent, "No
  Coordinator tab in this project's space", "No Herdr space for this project", or "Coordinator state unread: <cause>"
  where Herdr's layout is loading or unavailable or two spaces open the folder. The row draws no state where the read
  has no entry for the project. The pill has no agent icon. "Open coordinator", named "Open coordinator of <folder>", is
  drawn only where the Coordinator runs, and selects its tab and closes the view. With no project, the row holds the
  dropdown alone. Under the row and any open controls, above the columns, come the failure lines, the project's own
  problem lines, the lines of the whole machine, never another project's, in `muted` the lines saying moves, Show me
  first or dragging within Ready to build are not offered, and the hidden-by-the-filter line.
- The project dropdown is [the queue panel's select](DESIGN-SYSTEM-HERDR.md#component-patterns). It reads "<folder>
  (<n>)" with the count of the project's waiting cards, parked ones left out, "<folder> (not read)" where that cannot be
  counted, or "Choose a project". Its list names every project the read holds, and the Board's own where the read does
  not. Picking another project opens its Board in place of this one; picking the current one only closes the list. It is
  off while the sheet is open or the read names no project.
- The search box holds a magnifier and an input named "Filter cards", with the placeholder "Filter cards or #id...", and
  takes a paste while it holds the keyboard. It is off while the sheet is open. It filters as the owner types, whatever
  the case: cards by reference, title and agent's name, Needs you entries by reference and title, and merges by subject.
  A count reads "<shown> of <all>" where the search hides one, and a column whose every entry it hides reads "No card
  here matches". Where any is hidden, a line above the columns reads "<n> cards hidden by the filter",
  counting hidden merges too, beside a ghost "Clear", which empties the box and gives it the keyboard. While the box holds text, ranks stay true, no card can be
  dragged and the move controls stay.
- The Coordinator controls button stands at the slim row's right end, outside the pill: a control 24 by 24 with a 5
  radius and a `muted` outline, holding a 14 chevron in `muted`, right while the controls are closed and down while they
  are open. Its accessible name is "Coordinator controls, closed" or "Coordinator controls, open" and its tooltip
  "Coordinator controls". A project has it whatever its state, with no board entry too. A press opens or closes the
  controls; they start closed. They stand in a second row under the slim row, on `surface` over a `border` lower edge,
  and each control and line stands on its own row:
  - A GitHub project with readable runtime settings shows its saved default in muted text, then "Project settings", then
    "Choose for this session" and the runtimes to open once.
  - The row holds one outlined "Project settings" control, a 24 high control labelled "Project settings for <folder>",
    whatever its project's state: standalone, enrolled in a Home, unreadable or with no board. It comes after the saved
    default and its notes, or the line saying the saved default is unavailable, and before "Choose for this session". It
    opens Settings scoped to that project, and no Coordinator state disables it.
  - Close and Esc in the Settings view that it opened return to that Board, with the controls open and "Project
    settings" holding the keyboard. There the close control is labelled "Close settings and return to the Board" with the
    tooltip "Back to the Board (Esc)". Settings opened any other way closes the overlay.
  - The left-aligned row of outlined runtime controls wraps with a 6 gap. Each control has a 24 by 24 minimum target and
    8 horizontal padding.
  - The label names its installed runtime: "Open Claude Code once" or "Open Codex once", and "Open Antigravity once"
    where the saved default is `antigravity` and Herdr lists it installed.
  - Where the saved default is `antigravity` and Herdr does not list it installed, muted text reads "Antigravity is not
    installed on this machine.", or "Antigravity availability not read: <cause>" where Herdr's program list cannot be
    read.
  - The locked opener handles the request. Every runtime control is disabled during "Opening…" and when a Coordinator
    is already open or the layout is unreadable.
  - The row names an unread layout or settings and a saved default that is unavailable. It shows a successful open or
    an already-open result in muted text and a refusal as a problem line.
- Five equal-width wells side by side, in this order, with a horizontal scroll where the pane is narrower than they
  are; each well is a `surface` box starting with a 2 high rule in its column's role, and scrolls its cards vertically.
  A well's header is a row on a `border` lower edge: the title in capitals, in `muted` semibold, named in sentence
  case, then a count chip in the column's role, the count in monospace in the role's text shade on its chip tint,
  then the column's action at the row's right end; its note sits under the row in `dim`. Below the list a column
  may hold a footer on a `border` upper edge.

  | Column | Role | Holds |
  |---|---|---|
  | Needs you | `blocked` | This project's items waiting on the owner, each an entry whose title opens the card's sheet; with no count and the notice "Not every card was read, so more may be waiting on you" where a card's details or a source were not read |
  | Backlog | `idle` | Cards in Backlog, cards with no column and cards titled "Proposed: ", whatever their column |
  | Ready to build | `ansi5` | Cards in Ready, in build order |
  | In progress | `working` | Cards in In progress, In review and Awaiting push |
  | Merged (24h) | `done` | The project's merges of the last day, newest first: the newest three and every merge whose record does not add up until "Show all <n> merges" is pressed, or every match while the search box holds text; its count chip reads "<n> new" |

  Any other column is not drawn; the Board says "Card <ref> is in <column>, which has no column here" above the
  columns, one line for each such card.
- A Needs you entry is a `raised` box of 6 radius outlined in `border`, with a 3 wide rule at its left in its kind's
  role. A parked one stands last, dashed in `muted` on `canvas` with no rule and no footer, with a "Parked on <machine>"
  chip after its kind chip, and is in no count. An entry's body holds, in order:
  - a first row of the card's number in monospace 11 `dim`, "#<n>", then the kind chip, led by a dot in that role;
  - the title, a button at least 24 high at 13.5 semibold that opens the card's sheet, named "<kind>, card <n>, <title>", its outline
    clear at rest and `foreground` on focus;
  - a `muted` summary at 11.5, held to one line and cut with an ellipsis;
  - for a suggestion, its scope excerpt: the first three non-blank lines of its scope in `muted` at 11.5, each held to
    one clipped line, the third ending in "…" where more lines follow, then an `accent` "Full scope" link, at least 24 high, that opens the
    card's sheet. A scope that is absent or blank shows "Accept needs its What to build and acceptance criteria:
    answer it in chat" in place of the excerpt;
  - the line naming a refused action, as a problem line.

  A merge's footer is a row on `popover` under a `border` upper edge holding one solid "Review merge", which opens the
  card's sheet. A suggestion's footer holds an outlined "Accept", named "Accept card <n>", drawn only beside its excerpt,
  and a ghost "Reject", named "Reject card <n>", always; each runs its written action with the panel's receipt. A
  question, a usage-limit stop, a failure and a retro have no footer. Every control of the entry is off and out of the
  Tab order while the sheet is open. An entry the owner has handled shows its receipt in the panel's form.
- A card is a `raised` box of 6 radius outlined in `border`, with no fill change under the pointer. Its parts come in
  this order: a left rule where its state has one, a meta row, the title button, a Building card's step, a proposal's
  line, the blocked note, the In review note, and the footer holding the move controls, the switch and Open tab, then a
  Show me first line, a refusal line and a success line. A proposal's title is shown without its "Proposed: " prefix.
  - A card's left rule is 3 wide and takes the first state that fits: a proposal `accent` in its chip tint, a blocked card
    `blocked`, an In review card `working`, an Awaiting push card `done`; any other card has none. A proposal is also
    dashed and on `surface`, its title in `muted`, and its line "Suggested card: accept or reject it in Needs you" in
    `accent`.
  - The meta row of a ranked card starts with the rank badge, then "Next" in bold in the text shade of `ansi5` on the
    rank 1 card. A card in Ready to build, Building or Awaiting your yes then has the spinner, on a Building card while
    its agent works, its agent mark and its reference "#<n>" in monospace `muted`: Herdr's icon alone for the runtime
    its claim names, 13 wide and `muted` where it is a one-colour glyph, named by the program's name for a screen reader
    and in its tooltip, or the name as an 11 word where Herdr gives no icon. An unclaimed card, and a card whose details
    were not read, shows no mark. A Building card's job time stands at the row's right, as on the Floor. A ranked card
    ends with a "Blocked" chip where it is blocked, and an unranked card awaiting push with "Awaiting your yes", each
    compact and dotted. A blocked card with no badge shows its blocked note and no Blocked chip, and keeps the chip of
    its state where it has one.
  - A Building card, one in In progress or In review, shows its step under the title, as on the Floor.
  - The rank is the card's place among the Ready cards whose titles do not start "Proposed: ", in board order. A badge
    is a monospace digit: rank 1 in the text shade of `ansi5` on its chip tint outlined `ansi5`, every other rank in
    `foreground` on `surface` outlined `border`.
  - A badge is drawn only where the order is read. The order is read where the cache does not mark it unread, every
    card's `order` is a positive whole number, and each column's cards, the column of no name included, carry 1, 2, 3
    and on with no gap and no repeat, in the order the cache lists them. Otherwise the Ready column's note is followed
    by "Order not read: <cause>", and no badge is drawn.
  - The title button opens the side sheet. The title is 13 medium, `muted` on a proposal, and underlined on hover. The button is at least 24 high, with a one-line title centred in it. Its outline shows only on focus, when it turns `foreground`, the title is cut
    at three lines with the tooltip holding all of it, and its name is "<ref> <title>. <blocked line>". It takes no
    press while the sheet is open.
  - A blocked note is a box in the faint tint of `blocked` outlined in its chip tint, with one line for each blocker:
    "Blocked: waits for card <n>, <title> to merge first." On a blocker on this board only "#<n>" is a link that opens
    its own sheet, in monospace semibold in the text shade of `blocked`, its outline clear at rest and `foreground` on
    focus, at least 24 high and 24 wide; a line longer than the note wraps onto further lines inside the card at the note's line height. A blocker
    that is not on this board reads "Blocked: waits for card #<n> to merge first. It is not on this board, so the
    panel cannot open it" and is no control, because the read keeps a blocker's number and not its project. The rank 1 card adds
    "Skipped until these blockers merge."
    - An In review card's body also holds a box on `popover` outlined in `border`, in 11 `muted`: "If its merge is already
    queued, Show me first does not stop it: use Disable auto-merge on its pull request", the control's name in
    semibold.
  - The footer is a `popover` box on a `border` upper edge, drawn where the card has a control or a line to hold. Its
    first row holds the move controls; its second holds the switch at the left and, on a Building card whose job has an
    open tab, "Open tab" at the right. Pressing a control starts no drag.
- A column's note and its empty line. Backlog reads "Moving a card to Ready approves it to be built." and, empty,
  "Nothing in the backlog"; Ready to build reads "Cards start from the top." and, empty, "Nothing ready to
  build"; Needs you, empty, reads "Nothing waiting on you", and nothing where some cards or sources were not read; In
  progress, "Nothing in progress"; Merged, "Nothing merged in the last day". Where the project's merges were not read
  the Merged column shows the Floor's merge lines, with no count and no Mark all.
- A merged entry is a `raised` box of 6 radius outlined in `border`. While its merge is unseen it has a 3 wide `done`
  rule at its left. Its first line holds, while unseen, the New chip, the bare time "<hh:mm>" in monospace 11 `dim` and,
  at the line's end, a ghost "Mark seen" named "Mark <subject> as seen" with the tooltip "Mark as seen"; once seen the
  time reads "merged at <hh:mm>" and no control follows. Either way the line says where the merge's record stands: a
  compact "Disagrees" chip in `blocked`, with the tooltip "Merged, but its record does not add up", or "Record not
  checked yet" or "Record not read" in `muted`, and nothing where it adds up. Under it the title button holds the
  subject at the box's full width, wrapping at a card title's line height and cut at three lines with the tooltip
  holding all of it, in `foreground` while the merge is unseen and `muted` once seen; it opens the merge's sheet, is
  named "<subject>, merged at <hh:mm>", led by "New, " while the merge is unseen, and shows its outline only on focus,
  when it turns `foreground`. Mark seen marks the merge seen without opening its sheet and moves focus to its title
  button.
- The Merged column's header ends with an outlined "✓✓ Mark all" control, named "Mark all seen", while any of its merges
  is unseen, on a second line where the column is too narrow for one. It marks every merge the column lists seen at
  once, hidden ones included and only the matching ones during a search, without opening a sheet, and moves focus to the
  newest merge's title button.
- With more than three merges the Merged column shows the newest three and every merge whose report says its record does
  not add up, in the column's order, then, in a footer below the list under a `border` upper edge, an outlined "Show all <n> merges" control across the footer's width, naming the whole count. Pressed, the
  column shows every merge and the control reads "Show fewer"; the control keeps the keyboard. The Board reads its
  merges' reports itself, one at a time and newest first after each queue read, so it knows which merges do not add up.
  While a hidden merge's report has not been read, or could not say how the merge went, the column's notice reads "Not
  every hidden merge has been checked, so one whose record does not add up may be among them".
- Move controls, on a GitHub board only, sit in a row in a card's footer, never inside its title button, on a card that
  is not a proposal and whose version the read gives, and in the footer of that card's side sheet on the Board. Each is
  named as below and carries its label as its tooltip:
  - Backlog, and a card with no column, which is drawn there: an outlined control reading "Move to Ready →", named "Move card <n> to Ready". It approves the card to be built and
    places it last in the build order.
  - Ready to build: a ghost "Backlog", named "Move card <n> back to Backlog", with the tooltip "Back to Backlog", then,
    from rank 2, a ghost "Move up", named "Move card <n> up to place <k>", where <k> is the place above it. Move up is
    the only control that sets the order; dragging sets it too.
  - Where the order is not read, Ready to build offers no Move up and Backlog no Move to Ready; Back to Backlog stays. A
    card the read marks unread offers no control.
  - A move runs `queue.mjs move`, which the reader refuses unless the board read again still holds the card as the Board
    drew it. The pressed control reads "Working" at its natural width, and every move control is off while a move runs,
    while its success line shows and, on the cards, while the side sheet is open. Focus moves at a card's press to its
    title button, and stays in the sheet at a sheet press.
  - A success line, "Moved to Ready; the board confirms on its next read", "Moved back to Backlog; the board confirms on
    its next read" or "Moved up; the board confirms on its next read", shows on the card until a read that began after
    the move ended, or this view's own read begun as it ended, lands, or until the read the move asked for fails with
    no further read queued. A refusal shows "<control> failed: <reason>" on the card until that card's
    next move. When a move ends, a refresh starts.
- Dragging, on a GitHub board only and with the search box empty, takes a card while it offers a move control that is
  on, and shows the grab pointer over it. A press on one of the card's buttons is that button's and starts no drag. A
  Backlog card dropped on Ready to build runs its Move to Ready, a Ready to build card dropped on Backlog runs its Back
  to Backlog, and, where the order is read, a Ready to build card dropped among the others takes the place it is dropped
  at, through `queue.mjs move` with the `place` move. While the card is over a column that would take it, that column
  takes an `accent` outline and the faint `accent` fill on its list, the card is drawn at 60 percent opacity where it
  stands, and Ready to build shows a 2 high `accent` mark along the top edge of the card it would go before, or along
  the bottom edge of the last card where it would go last, as a card from Backlog does. Over its own place or anywhere
  else nothing is marked. A drop on the marked column runs that move as its control would, the control reading "Working"
  while it runs; a place, which has no control, shows "Moved to place <k>; the board confirms on its next read" or "Move
  to place <k> failed:
  <reason>". A release anywhere else or Esc ends the drag with no move, and after a release outside the panel the next
  press ends it with no move. The move controls stay the keyboard route.
- The Show me first switch, on a GitHub board only, sits at the left of a Ready to build or In progress card's
  second footer row, on a card that is not a proposal and whose read gives its marker, and in the fixed footer of that
  card's side sheet. The side sheet shows its Column fact as a bare label with the column value, or "None" where the
  card has no column; see the [shared side sheet](#shared-side-sheet). The switch is a 24 high pill of 12 radius with a clear `foreground` outline at rest, holding a track and its words. The
  track is a 26 by 16 pill with a knob that slides over 120 ms: on, the track is `accent` outlined and filled in
  `accent` with an `accent_foreground` knob at the right; off, a `muted` outline on an `input` fill with a `muted` knob
  at the left. The words read "Show me first", in `foreground` while on, `muted` while off and `dim` while disabled; the
  switch is named "Show me first for card <n>, on" or "Show me first for card <n>, off", announced as a toggle button,
  pressed while on. Its background turns `hover` under the pointer only while it is off and enabled.
  The track, the knob's place, the name and the pressed state carry the state, never colour alone. A press runs `queue.mjs show-first` with the
  state pressed, which the reader writes only on a card still in Ready to build or In progress. The switch reads
  "Working" while it runs. It and every move control are off while a move or switch runs, while a success line shows
  and, on the Board, while the side sheet is open. Focus moves at a Board press to the card's title button, and stays
  in the sheet at a sheet press. "Show me first turned on; the board confirms on its next read" or "Show me first turned
  off; the board confirms on its next read" shows, with the switch drawing the written state, until a read that began after
  the write ended, or this view's own read begun as it ended, lands, or until the read the write asked for fails with
  no further read queued. A refusal shows "Show me first failed: <reason>" until that card's
  next press.  An In review card's sheet adds the line "If its merge is already queued, Show me first does not stop it: use
  Disable auto-merge on its pull request".
- The side sheet is the Floor's, a card's with a Column fact whose value is the column or "None" where it has none, and
  a merge's as on the Floor. A card's footer holds the card's move controls and then the Show me first switch. Esc,
  Close or a press outside gives focus back to the element that opened it while that element, and for a card its card,
  are still drawn, and to the Board otherwise, as where a Needs you entry has become a receipt. While the sheet is open,
  every control that opens a sheet, and every Merged column control, takes no press and no Tab, as do the project
  dropdown, the search box, Open coordinator, the Coordinator controls button, its "Open … once" runtime controls and
  "Project settings".
- Colour never carries meaning alone: a problem line starts with its label, and the badge, the kind chip, the state
  chips and the "Blocked" chip each say it in words. Herdr gives a mod no focus ring, so focus changes an outline's colour.
- No eyebrows, and no middle dots but the shared header's two. Arrow suffixes appear only on Move to Ready and the
  Floor's Open board, as the owner's mockup sets them. The Board alone sets a column's title in capitals and sets card
  references, counts and rank numerals in monospace, and nothing else: no other all-caps label and no other monospace
  beyond what the shared header names.

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue", under the shared header and the slim row |
| No cache | "No queue read yet", under the shared header and the slim row |
| A cache it cannot read | "Queue cache unreadable: <cause>", under the shared header and the slim row |
| Problems of the project or the whole machine | One "Problem:" line each, under the header; another project's problem is not shown |
| A read running, or one queued behind it | "Reading" or "Reading, one more queued" before the read time, the Refresh icon in the text shade of `working`, and Refresh still on, a retry after a failure included |
| A failed refresh | "Refresh failed: <cause>" above the columns until a read succeeds, the header keeping the time of the read drawn, and while no read runs the Refresh icon in the text shade of `blocked` |
| A tab that names no project | "Board not shown: this tab names no project" under a slim row holding the dropdown alone, reading "Choose a project", and no columns |
| A project with no board entry, or a board that cannot be read | The Coordinator controls button, whose open row holds "Project settings" and no saved default or runtime control |
| A read with no board for the project | "No board read for this project" under the header, followed by the whole machine's problem lines that explain it, and no columns |
| A board the view cannot read | Its cause as a problem line under the header, and no columns |
| A card in a column with no place | "Card <ref> is in <column>, which has no column here" above the columns |
| Build order not read | "Order not read: <cause>" under the Ready column's note, where the cause is the cache's own or "the cache's build order is malformed", with no badge, no Move up, no Move to Ready and no drag into or within Ready to build |
| A search that hides entries | "<shown> of <all>" counts, "No card here matches" in an emptied column and "<n> cards hidden by the filter" with Clear above the columns; no drag |
| A project's merges not read | The Floor's merge line in the Merged column, with no count and no Mark all |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line with the notes above the columns, and every merged entry with the New chip and Mark seen |
| An unseen merge | The `done` rule, the New chip, its time and Mark seen on its entry, and "✓✓ Mark all" at the end of the Merged header |
| More than three merges | The newest three and every merge whose record does not add up, then "Show all <n> merges" in the column's footer; every merge and "Show fewer" once pressed |
| A hidden merge not checked | "Not every hidden merge has been checked, so one whose record does not add up may be among them" under the Merged header while the column shows fewer |
| A card's details or a source not read | "Not every card was read, so more may be waiting on you" under the Needs you header, with no count and no "Nothing waiting on you"; its waiting items still draw |
| A reader that predates moves | "Moves and Show me first not offered: this project's queue reader predates them" once above the columns, in `muted`, and no move control or switch |
| A blocked Ready card with no order read | Its blocked note, with no badge and no "Blocked" chip |
| A move running | "Working" on the pressed control, and every move control off |
| A move done | Its success line on the card, every move control off, until a read that began after the move ended, or this view's own read begun as it ended, lands, or the read the move asked for fails with no further read queued |
| A move refused | "<control> failed: <reason>" on the card until that card's next move |
| A card dragged over a column that would take it | That column's `accent` outline and list fill, the card at 60 percent opacity and, in Ready to build, the mark where it would go |
| A card dragged anywhere else | Nothing marked; a release runs no move |
| A reader that predates dragging within Ready | "Dragging a card within Ready to build not offered: this project's queue reader predates it" once above the columns, in `muted`; a Ready to build card drags only to Backlog |
| A reader that predates Show me first | "Show me first not offered: this project's queue reader predates it" once above the columns, in `muted`, and no switch |
| A card whose marker was not read | "Show me first not read: <cause>" as a problem line in place of its switch, never the switch drawn off |
| A Show me first write running | "Working" on the pressed switch, and every move control and switch off |
| A Show me first write done | Its success line on the card, the switch drawing the written state, every move control and switch off, until a read that began after the write ended, or this view's own read begun as it ended, lands, or the read the write asked for fails with no further read queued |
| A Show me first write refused | "Show me first failed: <reason>" on the card until that card's next press |
| A side sheet | As on the Floor, with the Column fact's bare label and value, its footer holding the card's moves and switch, and every card's move control and switch off behind it |


### Settings view

Settings is one scrolling column of the settings the owner may change from the panel, under a pinned scope bar and above
a fixed seats footer, which is drawn only while it has something to say. Its scopes are "This machine", which holds the
cap on agents running at once, and each project the read lists. An editable project holds its seats, Fresh jobs, Review
routes, Owner gates and Add-ons. Nothing in it is drawn for a value that was not read.

#### Theme roles

| Role | Use |
|---|---|
| `surface` | The shared header's background, its slim row's, the scope bar's and a section's note row; the ground under an unsaved pill |
| `canvas` | The view's ground under the scope bar |
| `raised` | The machine card, a project's seat list, a row of it, a setting card and the Enrolled projects card |
| `popover` | The open seat editor's background, the seats footer's and a group footer's parts |
| `background` | The cap and turns boxes, and a toggle at rest |
| `selected` | The current scope pill's and the current runtime control's background, and a toggle on |
| `accent` | The outline of the current scope pill, the 3 wide bar down the open seat's left edge, the chip tint of Changed |
| `foreground` | Text, including every problem note, which its label leads; the outline of a focused control |
| `muted` | Secondary text: a section's 12 note, a helper line, a seat's model, effort and turns summary, an enrolled project's path, a pull line's changes and its note of more pull requests, a count at rest; the cap and turns boxes' outline at rest, as an answer box's; the dot of a closed pull request |
| `dim` | A disabled control, Save included; the read time |
| `border` | The outline of a card, a seat list, a toggle and an outlined control; the scope bar's and a seat row's lower edge; the footer's upper edge, a group footer part's and a setting's; the 3 wide left bar of a group footer's pull line part |
| `working` | The text shade of the slim row's "<n> unsaved" and of the seats footer's naming line, the chip tint of an unsaved pill and of Unsaved, the 3 wide left bar of the seats footer while it holds staged seats and of a group footer that saves or runs, and the dot of an unconfirmed pull request and of one merged but not read back |
| `ansi5` | The text shade of the pull request chip on its tint; the 3 wide left bar of a group footer that opens a pull request and of the Add-ons foot while a change is chosen; the dot of a pull request that is pending or approved |
| `done` | The 3 wide left bar of a saved receipt, the seats' and a group's; the dot of an applied pull request |
| `blocked` | The text shade of a failed save or pull request and its 3 wide left bar on the footer; a problem note's 2 wide left edge and, as its faint tint, its fill; the dot of a pull request that could not be read |
| `hover` | An outlined or ghost control under the pointer |
| `solid`, `solid_foreground` | Save's background and outline at rest, and its text; focused, they take `accent` and `accent_foreground`, as in the panel |

These take the panel's chip and receipt roles, so a state reads the same here as in the Decisions view.

The tolerated literals are the spacing, the sizes and the widths.

- Spacing:
  - the column is 24 at its sides, at most 1008 wide and centred, so its content is at most 960 wide, and the
    scope bar's content keeps the same edges;
  - a scope pill has 11 at its sides;
  - a seat row has 12 at its sides and a minimum height of 40;
  - an open editor's labels are 120 wide, with 10 between its rows and 12 between a label and its control;
  - the seats footer and each part of a group footer have 11 above and below and 14 at its sides, a group footer part 8
    between its lines;
  - a setting in a card has 12 on every side and 8 between its parts, and a toggle 6 between its name and its chip;
  - a pull line has 8 between its dot and its text and 2 between its lines.
- Shapes:
  - a scope pill 28 high and of 14 radius;
  - an unsaved pill, the panel's compact chip, 19 high and of 4 radius;
  - a seat row's name column 178 wide and the Add-ons facts' label column 166 wide;
  - the cap box 84 wide;
  - a 10 radius for a card, the seat list and the seats footer, the panel's card radius;
  - a 3 wide bar for the open seat, a footer part and a saved receipt, and a 2 wide edge for a problem note;
  - a pull line's dot 6 wide and round.
- Sizes:
  - 14 semibold for the slim row's title and 13 for the words beside it;
  - 13 semibold for a section heading, with its note at 12 `muted`, and for a setting's name;
  - 12.5 for the body;
  - 12 for a helper line and a problem note;
  - 11.5 semibold for a chip, the pull request chip included;
  - 11 for a count, and 10.5 semibold for an unsaved pill.

Beyond what the shared header names, monospace sets only the count in "Changed only (<n>)" and in the slim row's
"<n> unsaved in <names>", and the cap and turns boxes.
Seat names, project paths, model names and commit hashes use Herdr's interface font.

#### Component patterns

- The [shared header](#the-shared-header), whose slim row reads "Settings", a `dim` bar and, while a draft is staged,
  "<n> unsaved in <names>" with the project folders in the text shade of `working`, else "Everything is saved".
- The scope bar is pinned under the slim row, on `surface` over a `border` lower edge, and wraps. It reads "Settings
  for" and a scope pill for "This machine" and one for each project, named by its folder. A pill is a button of the
  segmented kind; the current one has `selected` fill under an `accent` outline and takes no press. A project's pill
  carries an unsaved pill, "<n> unsaved", while it holds a draft, staged seats and staged choices counted together, as
  the slim row's count does. The pill is a `working` chip on an opaque `surface` ground, so it keeps 4.5:1 on a current
  or hovered button, and only the project and the runtime that hold the draft carry one. A project that could not be
  read keeps its pill.
- The intro line leads the scrolling column and says what Settings changes and where each change lands. A project's
  scope opens on it when Settings is opened for that project. A scope whose project a successful read no longer lists
  stays the chosen scope: no other pill is current, no footer is drawn, and the column holds only the problem note
  "Problem: <folder> is no longer among this machine's projects, so its settings are not shown. Choose another scope
  above.". Pressing "This machine" opens it as usual, and the project shows again when a later read lists it. An
  editable project's scope draws under the intro, before its first heading, the notes of its settings
  pull requests:
  - a problem note, "Problem: settings pull requests could not be read: <cause>. Refresh to try again.", while the
    latest read of them failed, the pull lines already drawn kept;
  - in `muted` at 12, "<n> more open settings pull requests are not shown here." ("1 more open settings pull request
    is not shown here.") where more are open than a read takes;
  - the pull line of each pull request that proposes none of the ten settings the groups hold, an unread one included.
- The machine scope holds a card of one two-column row, the cap's label and helper at the left and the 84 wide cap box
  at the right. The box takes a number or `off` and saves on Enter, with no Save button. A value that is neither shows
  an inline "Problem:" note under the row and writes nothing. The cap's receipt reads "Saved on this machine. Applies
  at once." A problem note, "Problem: <Home folder>: <cause>", follows it for each Home whose project roster could not
  be read. The Enrolled projects card follows, read-only: each project's name, its path in `muted` at 12, an enrolled
  clone's clone path, else the repository's own, "Runs <Runtime> only." where it has one runtime, and an outlined
  "Open settings" at the right that switches the scope to that project.
- For a project governed by its Home, keep the scope pill, clone path and "Open settings". Under the path, show
  "Manage seats and workflow settings in the Home at <path>." with the Home's path, left aligned in `muted` at 12.
  The selected scope shows only that line as its left-aligned `muted` intro at 12.5. It has no draft count, pull
  request lines, editor or footer.
- An editable project's scope opens on "Seats" with its note, "Saves to main in one commit.". Under it a runtime control of
  the project's runtimes, "Claude Code" and "Codex", is the pill's segmented pattern; each segment carries "<n>
  unsaved" while it holds a draft. A project with one runtime shows "<project> runs <Runtime> only." in its place. At
  the right, the outlined toggle "Changed only (<n>)" filters the list to the seats that differ from their release
  default. A project that could not be read has no scope of its own to edit: the scope shows its problem note alone.
- Under the seat list a project's scope holds four groups, each a section heading with its note over one card, in
  this order: "Fresh jobs", "The next fresh start reads this.", holding Default job runtime, and not drawn, heading
  included, where the project's release does not give that setting; "Review routes", "Running jobs read this at their next review.", holding Supplemental reviewer and
  Antigravity Claude fallback; "Owner gates", "Running jobs read this at delivery.", holding Wait for you and Plan
  approval; and "Add-ons", "Changed by pull request with your sign-off.", described below. A
  project whose Fabraik release cannot open settings pull requests from here shows, in place of every group, the problem
  note "<folder>'s Home runs a Fabraik release that cannot open settings pull requests from here. Update the Home
  first." where an enrolled Home runs the project, else "<folder> runs a Fabraik release that cannot open settings pull
  requests from here. Update it first.", and its pull requests are not read.
- A setting card is one `raised` card outlined in `border`, of 10 radius. Each of its settings is separated from the one
  above by a `border` upper edge and holds its name in 13 semibold, the `Unsaved` chip while its choice differs
  from what was read, its toggles and a 12 `muted` help line. Interface font throughout, sentence case, no monospace.
  - Default job runtime offers "Default" and each runtime the project runs, "Claude Code" then "Codex". Under Default its
    help line reads "A fresh job uses its coordinator's runtime. Under Antigravity it uses Claude Code, or Codex where
    Claude Code is not installed. Resumed jobs keep their runtime. A Home's setting covers the projects it runs." With a
    runtime chosen it reads "A fresh job starts on <Runtime> unless that start names another runtime or model. Resumed
    jobs keep their runtime. A Home's setting covers the projects it runs." Under Codex, "A worker machine runs Claude
    Code jobs only." comes before "Resumed". Every choice,
    Default included, which removes the saved setting, saves directly to main, and its receipt offers no Undo. A Refresh
    that no longer offers a staged runtime drops it.
  - Supplemental reviewer offers "Default seat" and "<model> on Antigravity", which names the exact saved model,
    `gemini-4-neon-high` where none is saved.
  - Antigravity Claude fallback is two fields with 120 wide labels: Model, with "Off" and each model the project's
    schema offers, then Effort, drawn only while a model is chosen, with each effort that model offers. Choosing a model
    starts at the current effort, else Medium, or the model's first where it offers neither. It saves as
    "<model>-<effort>". Its models keep their version, "Claude Opus 5.5", since the setting saves it. Under Off its help
    line reads "No Claude pass runs on Antigravity. When a usage limit, a login failure or an outage stops Claude Code
    from reviewing a job Codex built, a Codex reviewer takes over automatically." With a model chosen it reads "When a
    usage limit, a login failure or an outage stops Claude Code from reviewing a job Codex built, <model> reviews it
    through Antigravity first. If that does not finish, a Codex reviewer takes over automatically.", over "Saves as
    <value>. Any change but Off requires protected PR + owner approval."
  - Wait for you offers "Always", "On screen" and "When needed"; where the project runs Herdr, its help line adds "Jobs a
    Herdr coordinator starts ignore this; Show me first holds those.". Plan approval offers "Required" and "Off".
- The pull request chip, "requires protected PR + owner approval", ends each toggle whose value differs from main's and
  which the reader does not judge Tier 2, so main does not take it directly: the text shade of `ansi5` on its tint at 11.5
  semibold, `foreground` while the toggle is chosen. The toggle's accessible name carries it, "<group>, <label>, requires
  protected PR + owner approval", with ", chosen" after it. Antigravity Claude fallback's efforts carry no chip; its
  last help line says once that any change but Off requires it.
- A group's footer ends its card, below its settings, in parts that each take `popover` on a `border` upper edge with
  a 3 wide left bar in the part's role, in this order, a part drawn only while it has something to say:
  - the pull lines the group holds, each a part of its own on a `border` bar, then, in a part after them on the same
    bar, "Problem: <warning>" where a pull request was opened and the writer then reported a problem;
  - while a press runs, "Saving to main" or "Opening the pull request" with the spinner, a `status`, on the `working`
    bar, with no control; the second stays until the read that follows the opening lands;
  - else the receipt of the group's last save, on the `done` bar: "Saved to main as <first 7 of the commit>", a `status`;
    where the writer said the save can be undone, an outlined "Undo (opens protected PR)", which opens one pull request
    putting back what the save tightened, and, where the save also held a choice that did not tighten, "Undo restores
    <names> only." The receipt stands over the staged choices until the group's choices change or are discarded;
  - the staged choices, one direction and one action. What main takes directly, a choice the reader judges Tier 2, goes
    first, on the `working` bar: "Tightens: saves directly to main" ("Saves directly to main" unless every one
    tightens), "<Name>: <value>." for each, a solid "Save to main" and a ghost "Discard", named "Discard changes to
    <group>". Choices main does not take stay staged, and the part adds "<names> needs your approval, so it stays here
    and goes by pull request next." Where only such choices remain, the part is on the `ansi5` bar: "Loosens: requires
    your approval" ("Changes the fallback: requires your approval" unless every one loosens), the same naming line, a
    solid "Open protected settings pull request" and the same Discard. A pull request already open for a staged key
    adds "Pull request #<n> already proposes a change to this. Opening another leaves both waiting."
- A press that fails stands in the part of its action, on the `blocked` bar, in `blocked`'s text shade, with its choices
  kept and its solid control reading "Retry", named "Retry: <action>":
  - "Save failed: <text>";
  - "Save not confirmed: Refresh to see whether main changed before Retry." where the panel's command limit ended the
    save with no result;
  - "Pull request failed: <text>. Your choices are kept." where nothing was opened;
  - "Pull request not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it
    before Retry." where the branch was pushed and no pull request was seen, "Pull request not confirmed: the change may
    have reached GitHub on a new branch. Refresh to look for it before Retry." where the writer said it was unsure
    whether the change reached GitHub, and "Pull request not confirmed: Refresh to look for it before Retry." where the
    panel's limit ended the press and no branch was seen;
  - on the receipt, for an Undo, "Undo failed: <text>. main is unchanged.", "Undo not confirmed: Refresh to look for it
    before pressing Undo again." or "Undo not confirmed: the change may have reached GitHub on a new branch. Refresh to
    look for it before pressing Undo again." where the writer was unsure, the receipt kept.

  Retry and Undo are off while a save, a pull request or a read runs, and after any "not confirmed" pull request line,
  or an Undo's, until a Refresh has read every settings pull request it lists. After "Save not confirmed" Retry stays on,
  and its line asks for a Refresh first. A read that leaves nothing staged for the failed action clears its failure, an
  Undo's and a pull request's still held excepted.
- The Add-ons card is a `raised` card outlined in `border`, of 10 radius, and never saves to main: its changes go in one
  pull request. It holds, in order:
  - a fact grid of the values main holds, never the draft, each label `muted` in a 166 wide column: Runtimes ("Claude
    Code, Codex"), Herdr, Greptile, Docs site ("Off", "Local" or "Online") and Cross-family review, the
    others "On" or "Off";
  - the pull lines the add-ons hold, each a part of its own as a group's are, then, in the card's foot on `popover`, at
    rest an outlined "Open pull request", named "Open pull request, choose add-on changes", with "Choose the changes first. Nothing opens until you confirm."
    or "<n> change(s) chosen, not sent yet." while a draft stands, on the `border` bar, or `ansi5` while a change is
    chosen. Pressing it opens the editor and sends nothing, and it is not drawn while the editor is open;
  - the editor in that foot: Runtimes, a toggle for each of Claude Code and Codex that may both be chosen, then a toggle
    group for each other add-on, each with a 120 wide label and no pull request chip, then "Change an add-on to open a
    pull request." or the changes, "Herdr: On to Off. Greptile: Off to On.", in the facts' order and the pull line's words,
    then a solid control, off and reading "Open pull request" until something differs, else "Open pull request with <n>
    change(s)", and a ghost "Cancel", named "Cancel add-on changes", which drops the changes and closes the editor.
  The last runtime chosen takes no press, and neither does the toggle of a runtime that is on in main while any of its
  seats has a saved change; under the toggles a `muted` 12 line for each such runtime reads "<Runtime> stays on while
  it has saved seat changes: <seats, in the list's order, comma separated>. Reset each to its default first." A
  read that brings such a seat change drops a staged removal of that runtime, the other staged changes kept. A
  runtime that is off can always be chosen. With one runtime Cross-family review is Off with its On off, and "A project
  runs at least one runtime. Cross-family review needs both, so it is off." is drawn; choosing the second runtime again
  leaves Cross-family review Off until it is chosen. The solid control opens one pull request holding only what differs;
  while it runs the foot reads "Opening the pull request", and when it opens the editor closes, the changes clear and
  the pull line stands in the card. A refused or unconfirmed press keeps the editor and its changes, as a group's does,
  with "Retry". Opening the editor gives the keyboard to the first of its Runtimes and Herdr toggles that takes a press
  and collapses an open seat; opening a seat closes it. Esc closes the editor, keeping its changes, and gives the
  keyboard to its button, or to the view while a write runs, since a write turns the button off and Cancel with it; the next Esc closes the overlay. A scope change or a read
  that leaves it undrawn closes it. Where the opening press's receipt says the
  pull request's branch needs more work, the line "This draft holds only the settings change. Its checks cannot pass
  until a job follows "Settings chosen at install" in the update guide on its branch." stands under that pull line in
  `muted` at 12, kept by the read that follows the opening and removed by a Refresh; a view opened again never draws it.
- A pull line is a 6 dot in its state's role, the state line, a `muted` 12 line "<Label>: <from> to <to>." for each
  change of the ten settings the groups hold, adding "Other settings change too." where it changes another, and, where
  the read gave an address, an outlined "View pull request #<n>" that opens it in the browser. A line is drawn in the
  first group holding one of its settings, else under the intro. The state line is a `status`, and an unread one an
  `alert` with no button:

| Pull request state | Dot | State line, after "Pull request #<n> " |
|---|---|---|
| Pending, awaiting approval | `ansi5` | "opened — Pending (awaiting owner approval). Applied once read back from main." |
| Pending, no approval owed | `ansi5` | "opened, pending. Applied once read back from main." |
| Pending, approval not known | `ansi5` | "opened, pending. This release cannot tell whether it needs your approval. Applied once read back from main." |
| Approved | `ansi5` | "approved, waiting to merge. Applied once read back from main." |
| Opened, content not confirmed | `working` | "opened, but its content could not be confirmed. Refresh to read it." |
| Applied | `done` | "applied. Read back from main." |
| Merged, not read again yet | `working` | "merged. Refresh to read it back from main." |
| Merged, main does not hold it | `working` | "merged, but main does not hold this change. A later change may have replaced it." |
| Closed | `muted` | "closed without merging. Nothing changed." |
| Could not be read | `blocked` | "Problem: pull request #<n> could not be read: <cause>. Refresh to try again." |

  A pull request opened or last read pending, or unread, is read again when the view is opened again, so one merged
  meanwhile reads Applied, or "merged, but main does not hold this change" where main does not hold it. A merged one
  that names no change main lacks reads "merged. Refresh to read it back from main." and stays asked for until a read
  gives Applied; the "main does not hold" line stays for a change main does not hold, a change to settings outside the
  panel's ten included.
- The seat list is one `raised` card outlined in `border`. A seat row is at least 40 high: the seat's name in a 178 wide
  column, "<model>, <effort>, <n> turns" in `muted`, the `Changed` chip while the seat differs from its release default
  and the `Unsaved` chip while its draft differs from what was read, and at the right an outlined "Edit". A
  Codex seat's summary has no turns.
- One seat is open at a time. Its row takes the `popover` fill under a 3 wide `accent` bar, which is the one loud
  mark of the view, and its control reads "Collapse". The editor holds, in order:
  - the line "Release default: <model>, <effort>, <n> turns" with a ghost "Reset to default" at its right, off while the
    draft equals the default;
  - Model, a toggle for each model its runtime offers. A Claude seat saves an alias, so its models read "Claude Opus",
    "Claude Sonnet", "Claude Haiku" and "fable", with no version, over the `muted` 12 line "Saves as <alias>. Claude
    Code picks the version when a job starts, normally the newest your account offers.". A Codex seat's models read as
    their exact names, with no line;
  - Effort, a toggle for each of Low, Medium, High, Extra high and Max on every model, none gated;
  - Turn limit, a monospace box with "From 1 to <cap>." and a `muted` line that this seat may only lower its limit,
    where the runtime has a turn limit. A Codex seat has no Turn limit row and reads "Codex seats carry no turn limit.".
    A value above the seat's cap or below 1 shows an inline "Problem:" note, and Save is off while one stands.
- A toggle is 28 high, at 11 at its sides and of 6 radius, in a `border` outline on `background`; the chosen one takes
  `selected` fill under an `accent` outline and is labelled with its group, "Model, <name>, chosen". A group of toggles
  wraps with 6 between them.
- The seats footer is fixed at the view's foot as a sibling below the scrolling column, never inside it, so no control,
  the open editor and its inline problem included, can sit beneath it. It is drawn only while a seat is staged, a seat
  save runs or a seat save's result stands, and not otherwise. It is `popover` on a `border` upper edge with a
  3 wide left bar in the text shade of `working`. It names the staged seats, "<n> seat changes unsaved: <seat> on
  <Runtime> and <seat> on <Runtime>.", with the pinning note "Applies to next jobs; running jobs stay pinned.", and
  holds a solid "Save <n> seat change(s) to main" and a ghost "Discard". One press of Save sends every staged seat of the
  project, across its runtimes, as one commit. Save and Retry are off while a read runs, and Save, Retry and Discard
  while any save or pull request of the project runs. Staged choices and pull lines are not the footer's: they stand
  in their group's card.
- A draft holds only the settings the owner changed, so a Refresh that moves another setting of the seat on main saves
  nothing of it. A read drops each staged setting main already holds, so a later move of main shows main's value and
  stages nothing. A staged setting back at the seat's release default is saved as `default`, clearing the override.
- While a save runs the footer reads "Saving to main" with the spinner and both controls are off. A saved footer takes
  the `done` bar and reads "Saved to main as <first 7 of the commit>" over the pinning note, with neither Save nor
  Discard, and a read follows it. Once the latest read shows main holding every value the save sent, and the values that
  save replaced are known and not all the same as those sent, the receipt adds "Undo puts the old values back as unsaved
  edits." and an outlined "Undo", named "Undo the seat save, putting the old values back as unsaved edits". Pressing it
  saves nothing and opens no pull request: it collapses the open seat, stages the values the save replaced on main,
  another session's included, and draws the staged footer, whose Save sends them as any edit. An old turn limit now
  above the seat's cap is staged and refused there as a typed one is. Undo is off while a read, a save, This machine's
  cap save included, or a pull request runs. It is not drawn where main has moved off a saved value or no longer has the
  seat, after a failed read of the project until one succeeds, nor after a save that is not confirmed or changed
  nothing. An edit takes the receipt and its Undo away. Where the writer
  confirmed the save and then reported a problem, the problem stands under the receipt as a problem note, "Problem:
  <warning>", and the drafts it saved are cleared as for any save. A failed footer takes the `blocked` bar and reads
  "Save failed: <text>" with a solid "Retry", and keeps the drafts. A save the panel's command limit ends with no
  result reads "Save not confirmed: Refresh to see whether main changed before Retry." in the same form. Retry is off
  while a staged seat's turns are refused, and a Refresh that leaves the project nothing staged clears the failure, and
  with it the footer.
- The saved receipts, the cap's, the seats' and a group's, carry the `status` role, a pull line's state the `status` role
  and an unread one's the `alert` role, and every failure line, "Save failed", "Save not confirmed", "Pull request
  failed", "Pull request not confirmed" and the Undo failures, the `alert` role, so assistive technology announces them.
  A press that ends with a result gives the keyboard to it, to a pull request's "View pull request #<n>" where one was
  opened with an address, only while the view itself still holds the keyboard, so a result never takes it from a control
  the owner has moved to; the result then shows a `foreground` outline.
- A problem note is a `foreground` line starting "Problem:", on the faint `blocked` tint with a 2 wide `blocked` left
  edge; one stands under the scope bar for each project or cap that could not be read, above the column, and alone
  stands for the scope of a project it names. A project
  read before whose later read fails keeps its last read and drafts under "Refresh failed: <folder>: <cause>" instead,
  as does one a read omits while a Home's project roster cannot be read, under that Home's cause.
- A scope, runtime or Changed only change, or a read, that leaves the open seat undrawn collapses it. Esc collapses
  the open seat and returns focus to its Edit, else closes the overlay, or returns to the Board whose
  Project settings opened this view. Tab and Shift-Tab wrap inside the view and
  never reach the window behind it. When the overlay closes, the keyboard stays with Herdr. A press that disables or
  removes its own control, Refresh, Save, Retry, Discard, Undo, Open protected settings pull request, Reset to default
  or Open settings, gives the keyboard to the view; Undo on a seat save then
  gives it to Save, or leaves it with the view where a staged turn limit is refused. Enter or Space presses the focused
  control. Edit gives the keyboard to its seat's Collapse and Collapse gives it back to that seat's Edit. Tab and
  Shift-Tab scroll the column to the part that holds the focused control, each seat, each choice setting, each pull line
  and each other part of a group footer being a separate part of the column, so the focused control is in view.
- No all-caps labels, eyebrows or arrow suffixes, no middle dots but the shared header's two, and no monospace beyond what this section
  names.

#### States

| State | Shows |
|---|---|
| Before the settings are first read | "Reading settings" under the scope bar's place, below the shared header and the slim row |
| A project's read refused | "Problem: <folder>: <cause>" as a problem note, which alone stands for that project's scope, the other projects drawn and its pill kept |
| A project whose release cannot open settings pull requests | The seats, then in place of every group "<folder> runs a Fabraik release that cannot open settings pull requests from here. Update it first." ("<folder>'s Home runs ... Update the Home first." for an enrolled project), and no pull request read |
| A project whose Fabraik release has no settings reader | "Problem: <folder>: its Fabraik release has no settings reader; update it to read its settings here" |
| A cap that cannot be read | "Problem: the cap could not be read: <cause>" in the machine card, with no box |
| A Home whose project roster cannot be read | "Problem: <Home folder>: <cause>" as a problem note in This machine, and each project an earlier read listed that the read omits kept with its drafts under "Refresh failed: <folder>: <cause>" |
| A project the read no longer lists | The scope stays chosen with "Problem: <folder> is no longer among this machine's projects, so its settings are not shown. Choose another scope above." as its only content, and no footer |
| A read running | "Reading" before the read time, Refresh off and every Save, Retry, Undo and Open protected settings pull request off |
| A fetch that failed after an earlier read | The last read kept, with "Refresh failed: <cause>" above the column, or "Refresh failed: <folder>: <cause>" for one project, its drafts kept and no Undo in the seats footer |
| A save or a pull request running | "Saving to main" in the seats footer or the group's, or "Opening the pull request" in the group's, every Save, Retry, Undo, Open protected settings pull request and Discard off, and the header's Refresh off |
| A save done | The saved receipt, "Saved to main as <first 7 of the commit>", on the `done` bar, with "Undo" in the seats footer while the save can be undone, with "Problem: <warning>" under it where the writer reported a problem after confirming the save; a group's receipt adds "Undo (opens protected PR)" where the save can be undone |
| A save refused | "Save failed: <text>" on the `blocked` bar with Retry, the drafts kept |
| Save not confirmed | "Save not confirmed: Refresh to see whether main changed before Retry." on the `blocked` bar with Retry, the drafts kept |
| A pull request refused | "Pull request failed: <text>. Your choices are kept." on the group's `blocked` bar with Retry |
| A pull request not confirmed | "Pull request not confirmed: ..." on the group's `blocked` bar, including the line that says the change may have reached GitHub on a new branch, with Retry off until a Refresh has read every settings pull request it lists |
| An Undo refused or not confirmed | "Undo failed: <text>. main is unchanged." or "Undo not confirmed: ..." under the receipt, including the line that says the change may have reached GitHub on a new branch, Undo off after the second until a Refresh has read every settings pull request it lists |
| A choice staged | The group's part on the `working` bar for a save, on the `ansi5` bar for a pull request, with its direction line, Discard and the one action |
| A settings pull request | Its pull line, in the dot role of its state, as the pull line's table names |
| A staged seat's turns refused | "Save is off until the turns on <seat> on <Runtime> are fixed." in the footer, the seat named even while collapsed, Save off and Discard on |
| Nothing staged, no save running and no result | No seats footer, and no staging or receipt part in a group's footer |
| A cap saved | "Saved on this machine. Applies at once." under the cap row |
| A turns or cap value out of range | An inline "Problem:" note, Save or the cap's Enter writing nothing |

## Where to go next

- [The design system](DESIGN-SYSTEM.md) holds the tokens and indexes the design system page of each surface.
