---
description: The Agents delivery controls, queue panel and spaces list patterns of the Herdr add-on.
---

# Design system: Herdr add-on

## Agents delivery controls

The derived Agents list keeps Herdr's typeface, groups, row actions and selected and hover surfaces. Each job's
delivery control sits before its stock status. The compact rail stacks the control above that status and puts each
state word below its glyph. A verified pending Codex question uses Herdr's compact `!` status with the blocked
  theme role and accessible name `Needs you` in the rail, expanded row and nested row status slots.

| Herdr role or dimension | Where it goes |
|---|---|
| `ansi2`, green | Supplementary `git-compare.svg` glyph for Open |
| `ansi5`, purple | Supplementary `git-compare.svg` glyph for confirmed Merged |
| `foreground` | State words, waiting and stopped reasons, and keyboard focus outline |
| `selected` and `hover` | The stock row's own surfaces |
| 24 by 24 minimum, 14 px glyph | Native delivery control and its glyph |
| 10 px in the rail, 11 px in the expanded list | Delivery words in Herdr's interface font |
| 4 px control radius, 1 px outline | The outline is transparent at rest and takes `foreground` on keyboard focus |
| 4 px gap and horizontal padding | Expanded pull request control |
| 2 px horizontal and vertical padding | Compact row with delivery state |
| 8 px horizontal padding and row radius | Expanded reason line uses the stock row's inset and surface |

Open and Merged remain readable in words. The glyphs reach 3:1 on the resting, selected and hover surfaces in
Graphite, Ink, Moss, Paper and Atom One Dark. Win98's optional green falls below 3:1, so the foreground state words
and keyboard outline carry the information and focus there too.

Waiting and stopped reasons appear beneath the job name. The rail shows Waiting or Stopped with the full reason in
its named tooltip. Activating a reason shows it in Herdr's notification. Malformed delivery data displays Pull
request state unavailable, with the full wording in the rail tooltip. Herdr's `pane.go left` reaches the list.
Up and Down follow visible delivery controls in row order, Enter or Space activates, and Escape returns to the pane.

## Queue panel

These patterns govern the Herdr add-on's queue panel, the Inbox, whose implementation lives in
[main.js](../src/.agents/herdr/fabraik-queue/main.js). The Decisions, Floor and Board [views over the
window](DESIGN-SYSTEM-VIEWS.md#views-over-the-window) are drawn by the same mod. Herdr's theme roles, read through its `theme()`, stand in for
tokens, so the panel follows the owner's light or dark Herdr theme and adds no colour value of its own. It uses
Herdr's interface font throughout and sets only sizes and weights.

### Theme roles

| Role | Use |
|---|---|
| `surface` | Panel background; the outline of a digest line at rest |
| `foreground` | Text, including every problem line, which its label leads, a kind chip's label and an enabled send control's icon; the state word of a coordinator line; the outline of a focused outlined control and of a focused digest line |
| `muted` | Secondary text: the read time, the fetch age, the "<n> need you" count, a Needs you card's project and tab line, a Running line, "Nobody needs you. <n> running.", the label of a coordinator line, a stop or failure reason, a receipt's title and its no-Undo line, "No visual change", the empty-digest line, the "<folder> card <n>" text and its wait time, and a handled item's chip |
| `dim` | A disabled control, a disabled send control's icon included |
| `raised` | Background of a Needs you card and of a card drawn whole |
| `popover` | Background of a card's response footer, and of a digest line under the pointer |
| `chrome` | The Inbox button at rest, as Herdr draws its own panel buttons; the shade over a view behind a merge's sheet, with a 60 percent alpha appended |
| `selected` | The Inbox button while the Inbox is open |
| `border` | Outline of a Needs you card, a card drawn whole, a receipt, the digest box, the footer's top edge, the send control and the Decisions, Floor, Open, Refresh, Close, Clear, Open Decisions and Undo controls |
| `accent` | The outline and the base of the 15 percent fill of a suggested card's chip and of the New chip on an unseen merge; a focused main answer's background and outline |
| `accent_foreground` | A focused main answer's text |
| `blocked` | A Needs you card's marker bar; the outline and the base of the 15 percent fill of a merge's, a question's, a waiting menu's and a failure's chip |
| `working` | A Running line's dot; the outline and the base of the 15 percent fill of a usage-limit stop's chip; the send control's spinner |
| `solid`, `solid_foreground` | The main answer's background and its outline at rest, and its text |
| `input`, `background` | Outline and background of an answer box |
| `hover` | Background of an outlined or send control under the pointer |
| `done` | The digest's marker bar |

A chip's fill is its role with a 15 percent alpha appended, and its outline is the role itself. Chip text and card references are held to 4.5:1, so the role colour carries the kind through the outline and fill rather than the text. Herdr gives a mod no focus ring, so focus changes colour: a focused outlined control's outline turns `foreground`, and a focused main answer turns `accent` with `accent_foreground` text, since `solid` and `foreground` are the same colour in Herdr's reference themes. The tolerated literals are the spacing, the sizes, the window overlay's share of the window and the
screenshot height cap. Spacing: 12 horizontal and 10 vertical header padding; the list's 10 sides, 12 below and 16
between sections; 8 between a section's heading and its cards and between cards; a Needs you card's 12 by 10 padding and
6 between its lines; 8 between a Running line's dot, text and control; a card drawn whole's 16 sides, 14 above its head,
12 above and below its body and 14 below its footer, with 8 between their parts; 6 between buttons; the digest box's 12
by 10 padding and 8 between its parts; 4 between digest lines, whose own padding is 6 at the sides with a 24 minimum
height, and between a receipt's rows and 8 before a marker bar's 3 width. Shapes: a 3 wide marker bar, a 6 Running dot of
3 radius, 10 card and digest-box radius, 6 control, box and send-control radius, 5 chip radius, a 20 high chip with 7
horizontal padding, a solid button of at least 28 high with 12 horizontal padding, a box at least 28 high with 8
horizontal padding, a send control 28 wide with a 14 icon, and the outlined controls' 24 minimum height and width with 8
horizontal padding. Sizes: 11 for the "<folder> card <n>" text and its wait time, 11.5 for the chip, 12 for a Needs you card's project and
tab line and the fetch age, 13 for the solid button, 13.5 for the header's "Inbox" and a Needs you card's program name,
and 16 for the title of a card drawn whole. A 360 cap bounds a screenshot's height. The window overlay is 0.94 of the
window wide and 0.9 high, centred.

### Component patterns

- The Inbox is one scrolling column under a fixed header. The header reads "Inbox" in semibold, then "<n> need you" in
  `muted`, and at its other end holds the outlined controls "Decisions" and "Floor", each at least 24 by 24. The Inbox
  reads Herdr's live agent list and never the tracker, so it shows no read time and has no Refresh. "Needs you" draws
  each blocked session and each working Codex session or Antigravity Coordinator with a verified pending question once. "Running" draws the
  other working sessions. Both headings are semibold. The header count, empty state and Herdr's next and previous
  agent use the same classification and drawn order. A session in neither group is not drawn. An unreadable session
  counts in "Herdr reported <n> sessions this panel cannot read". With such a session and no known Needs you item, the
  header's count and the Needs you section are hidden, since that session may need the owner.
- The Inbox button is Herdr's own panel button beside Files in the tab bar the install derives: `selected` while the
  Inbox is open and `chrome` at rest, with the icon and the label "Inbox" and no count.
- A Needs you card is a `raised` box with a `border` outline and a 3 wide `blocked` marker bar at its left. It shows the
  session's program name, under it "<space>, <tab>" in `muted`, an outlined "Open" control named "Open <program> in
  <space>, <tab>" at the right, and under them the session's waiting menu as the patterns below draw it, or the muted
  line "Answer in its tab" where the session has asked no menu. Open selects the session's space, tab and pane. With no
  Needs you item the section holds the muted line "Nobody needs you. <n> running."
- A Running line is a 6 `working` dot, the text "<program>, <space>, <tab>" in `muted` cut when too long, and the same
  Open control. When a Codex question is handled, its session returns to its Running row with the handoff receipt.
  A Running section with no session is not drawn.
- Decisions, Floor and Board open over the window in Herdr's one window overlay, 0.94 of the window wide and 0.9 high,
  and a view opened while another shows takes its place. The Inbox's Decisions and Floor controls, the Board strip's
  "<n> more" control and a project's Open board control open one. Each view's header ends with the time of its read,
  "Read at 14:02", or "Read 18 Nov, 14:02" for a read from another day, then the outlined controls "Refresh", which is
  off while a read runs, and "Close". Esc ends a drag, else closes the open sheet, else closes the overlay, as Close
  does. Inbox Open selects the agent's space, tab and pane. A runtime press in Decisions uses the project's locked
  Coordinator opener, which can open a space or replace a stopped Coordinator tab. See
  [views over the window](DESIGN-SYSTEM-VIEWS.md#views-over-the-window).
- Answering, receipts, Undo and the merged-in-the-last-day box with its Clear live in the Decisions view, which draws
  every item whole. The Inbox draws the waiting menu and the Running row receipt as above.
- An item is a card drawn whole, with a `border` outline and no Close control: the kind chip with "<folder> card <n>"
  beside it, followed by its wait time: ", waiting since 14:02", with the date for another day, ", wait time not recorded" for any item but a waiting menu, or ", wait time unreadable" where the menu's ask time is not a readable past time; then the title, then the item's detail: a merge's reasons as a muted line, then its decision card as Markdown
  and each screenshot at the view's width, at most 360 high, or "No visual change"; a question as plain text; a stop or
  failure reason; a suggested card's scope as Markdown under its reason. Below it a footer on the popover role, under
  a border, holds the item's answers. A usage-limit stop has none, so it draws no footer.
  - A handled card is a receipt: the chip in the muted role, "<folder> card <n>, <title>" cut with an ellipsis, and Undo
    where the answer can be taken back, on one row, with what was done under it, wrapping inside the card. A sent merge
    answer's receipt reads "Sent to your coordinator chat"; a question's reads "Answer recorded on the card; the queue
    confirms on its next read". Undo on "Dismiss" runs nothing. Undo on "Put aside", "Accept card" or "Reject" runs queue.mjs undo, reads "Working" while
    it runs, and takes the answer back only while the card is as the answer left it; a refusal keeps the receipt with
    "Undo failed: <reason>" naming what moved. Undo opens the card again. A receipt whose answer cannot be taken back
    says why in one muted line, last: "No Undo: your coordinator may already have read this answer, so correct it in
    chat" for a sent answer, and "No Undo: <folder>'s queue reader predates it" where the reader printed no undo
    record.
- The footer's main answer is the one solid button, first in the row, where the card has one; the other answers are
  outlined controls, all in one wrapping row. The answer box is one box spanning the footer's width with a square send
  control flush at its right end, as high as the box and 28 wide, outlined in `border`, with the chevron-right icon at
  14 from Herdr's workspace-chrome icons and no text arrow. The control is labelled "Send answer for card <n>", is off
  and in `dim` while the box is empty or a command of the card runs, and shows the spinner while the answer is sent;
  Enter in the box presses it. A complete merge has that box on every tracker, labelled "Answer to card <n>", with the
  placeholder "Your answer: yes, what to change, or no", and under it a `muted` line: "Your coordinator chat gets this
  answer and carries it to the job." A merge's other answer is "Put aside". A merge whose project and card have a waiting menu has neither the box nor "Put aside",
  and says in `muted` "Answer this card at its waiting menu, where the job waits for your answer". A merge missing its
  proof has no box and says, under its missing fact, "The panel cannot read this card's waiting version, so answer in
  your coordinator chat." An answerable question has the same box
  with the placeholder "Your answer for <folder>", labelled "Answer to card <n>". Any other question offers
  nothing and says, in `muted`, "This question is waiting on <machine>. Answer it in chat." Where that computer
  could not be read it says "Answer this question in chat. The holding computer could not be read." A suggested card
  with a scope offers "Accept card" and "Reject"; without one it says Accept needs its What to build and acceptance
  criteria and offers "Reject". A failure offers "Dismiss".
- A weekly retro is a suggested item that carries card drafts. Its chip and every place that
  names its kind in full read "Weekly retro", in the suggested card's role.
  - Its card shows the reason, "<p> proposals and <w> places I think you were wrong" or "Nothing to report this week",
    as a muted line, then the write-up as Markdown with no link handler. A write-up
    carried as plain text is drawn as the report's plain field is: the muted note "Shown as written, without
    formatting or links." and then its lines.
  - Under the write-up, the heading "Cards you can make" at 13 in semibold, the muted line "Each card is shown exactly
    as it will be filed, without formatting or links.", then each draft as plain `foreground` lines, never through the
    Markdown view: "Proposal <k> for <repository>", "Title: <title>", "Label: <label>" or "Type: <type>", "Workstream:
    <value>" where it has one, then "Problem", "What to build" and "Acceptance criteria", each a muted line over its
    text, one line per criterion, with 6 between lines and 12 between drafts. A retro with no draft shows the one muted
    line "No card can be made from this retro." in place of the section.
  - Its footer has no solid button, because no answer is the main one. It holds one outlined "Make proposal <k> a
    card" per draft not yet made a card, in proposal order, each with the accessible name "Make proposal <k> a card:
    <title>", then "Close retro" last. Above the row, one muted line per made proposal reads "Proposal <k> is now
    <folder> card <n>", the folder being the last part of the repository's name.
  - A made card keeps the retro open: its control gives way at once to the muted line "Proposal <k> is being made a
    card; the queue confirms on its next read", and the panel refreshes. It has no Undo. "Close retro" leaves the
    receipt "Closed; the queue confirms on its next read", with Undo.
- A waiting menu is a Decisions card in the `blocked` role. Its chip reads "Waiting at a menu", with "card <n>" beside
  it for a job or the repository and "Coordinator" for a cardless question. Use that same reference in the answer
  controls' labels. The Inbox draws the detail and answers under the session's Needs you card without the chip.
  A Claude Code job's deliver menu offers "Yes, deliver" in one single-select question and shows "Awaiting your yes".
  Codex and cardless Coordinator questions always use ordinary question controls, even with that label. A choice
  or free text in an ordinary question answers the question alone. A deliver question shows the decision card and
  screenshots of the merge item of its own project and card as that item shows them, or the muted line "No
  decision card is shown here for card <n>", which goes on ": its project could not be read: <cause>" where the job's
  project was not read; for a permission prompt the tool and its command or path in one muted line, and, where the panel
  does not show the call whole, the muted line "The panel does not show this call whole, so it cannot allow it: deny it
  here, or answer in the job's tab"; for a plan the plan as Markdown; for a question its text with each option's
  description in a muted line.
  - A menu of one single-select question has each choice as a button in the footer's row. The first option is solid
    for a Codex or cardless Coordinator question. A Claude Code job menu gives precedence to "Yes, deliver", "Allow
    once" or "Approve plan" when offered. The other choices use outlined controls at least 24 by 24. Name each
    choice "<choice> for <reference>" and put the answer box and its send control above the row.
    Its placeholder is "Or type your own answer", with "Other answer for <reference>" as its label above the box.
    A permission prompt the panel does not show whole offers no "Allow once". A deliver question offers "Yes, deliver"
    and the answer box only where the version its job asked about is the version of the decision card it shows; the
    Inbox takes that card from the saved queue, so a saved queue that holds no card for the job, or an older one, is the
    same case. Otherwise a menu of one single-select question offers each of its choices but "Yes, deliver", and any
    other menu offers no control to answer, under the muted line "The job could not read the version it asked
    about:
    <cause>" where the job could not read it, or "The decision card shown is not the version the job asked about" where
    a decision card is shown. In the Inbox that case also offers the outlined control "Read it in Decisions", which
    opens the Decisions view, whose read gives the card. A choice sends at once; typed
    words send as the answer.
  - A menu of several questions, or of a multi-select question, draws for each question its text, its options'
    descriptions in muted lines, for a multi-select question the muted line "You may pick more than one", a wrapping row
    of Toggles (the Show me first switch's pattern, each named "<choice> for <reference>") and its own answer box with no
    send control, placeholder "Or type your own answer", labelled "Other answer to <header>", that name shown as a line
    above the box; a single-select question keeps one pick, and a pick and typed words take each other's place. One solid
    "Send answers" button ends the footer, off until every question has a choice or words, and Enter in any box presses
    it. The press runs one `queue.mjs answer-menu`, keyed by Codex's native question IDs, the Antigravity hook's `q<n>` IDs or Claude Code's question text.
  - Under the answers, the muted Codex and Antigravity line "Answer queued" records the initial answer write and takes away the
    controls. "Sent to Codex" and "Sent to Antigravity" record the hook's successful output write. It confirms that write alone. For Claude
    Code, "Sent; waiting for the job to take it" takes away the controls, and "Delivered to the job" requires a
    Claude-confirmed handoff. The receipt carries "No Undo: the job may already have acted, so correct it in its tab"
    in `muted`. A failed handoff shows "Not delivered: <cause>. Your answer: <words>. Answer in the <session>'s tab
    or send again." with an outlined "Dismiss". Panel answers go through the relay without typing into a terminal.
- A pressed text answer that runs a command reads "Working" while it runs and its card's other controls are off. A
  refused one leaves the card open and a problem line "<button> failed: <reason>" in its footer, a refused send naming
  "Send answer". A sent answer is checked first: an empty answer, or one over 500 characters, runs nothing and says so
  in the same form; a sent one leaves its receipt, as above. A draft kept for a question the
  queue has changed reads "This question changed; your draft was cleared." above the new box.
- Colour never carries meaning alone. A problem line starts with its label, "Problem:", "Proof missing:", "Refresh
  failed:", "Clear failed:", "Waiting menus unread:", "<button> failed:", "Queue cache unreadable:",
  "<folder> card <number> cannot be read:", "Merges not read for" or "Not read:", and says the cause and, where there is
  one, the next step.
- The digest is a bordered box. Its heading "Merged in the last day" is followed by a muted note on how stale the digest
  may be, such as "Fetched at 11:40", from the oldest time the repositories were last fetched, or "last fetch unknown" where that
  time is not known; like the read time it is a clock time that stays true with no timer. "Clear (c)", an
  outlined control at least 24 by 24, sits at the end of the heading only while the digest has a line, and the key `c`
  does the same while no box holds the keyboard and no sheet is open. A digest line reads "<repository folder>:
  <subject>, <hh:mm>", newest first, under the marker bar. Each line is a button, at least 24 high with 6 at its sides
  and a 6 radius, outlined in `surface` at rest and `foreground` when focused, on `popover` under the pointer, that
  opens its merge's sheet: the [Floor's side sheet](DESIGN-SYSTEM-VIEWS.md#floor-view), in the Floor's roles, over a shade on the view. A
  merge the owner has not seen carries the New chip first on its line, 6 before the text: the chip pattern, "New" in
  `foreground` on a 15 percent fill of `accent`, outlined in `accent`. The Floor's merged tiles and the Decisions view's
  digest lines carry it the same way, on their first row; a Board merged entry carries it first on its bottom line. It
  clears once the merge's report has loaded in its open sheet, or on Mark as seen, which a report that failed to load
  still offers, or on a Board merged entry's Mark as seen or the Merged column's Mark all seen; the sheet's footer then
  shows the word "Seen" in `muted` in place of Mark as seen. The marks are kept by Herdr, not by the panel, so every
  view and a restarted copy share them, and a mark is dropped after 48 hours. Where the stored marks cannot be read,
  each view shows "Seen merges not read: <cause>" as a problem line and every merge shows as New. While the sheet is
  open every control beneath it, an answer box included, takes no press and no Tab, and no key reaches the panel. Where
  a repository's digest was not read, the digest shows it as a problem line naming the repository folders: "Merges not
  read for <folders>" in place of the empty-digest line, or "Not read: <folders>" after the digest lines.
- Motion is the merge sheet's slide, as on the Floor.
- No all-caps labels, eyebrows, middle-dot meta strings, arrow suffixes or monospace text.

### States

| State | Shows |
|---|---|
| No Needs you item | "Nobody needs you. <n> running." under "Needs you", unless a session the panel cannot read is reported |
| A blocked session with no waiting menu | The card with "Answer in its tab" |
| A deliver menu whose asked version is not the saved card's | Each choice but "Yes, deliver", or no answer control where the menu has several questions, under the muted line "The decision card shown is not the version the job asked about" or "The job could not read the version it asked about: <cause>", and the control "Read it in Decisions" |
| Waiting menus that could not be read | "Waiting menus unread: <cause>" as a problem line (its label leads it), first, with the sessions still shown |
| A saved queue it cannot read | "Queue cache unreadable: <cause>" as a problem line, with the sessions still shown |
| Sessions Herdr reports that the panel cannot read | "Herdr reported <n> sessions this panel cannot read" as a problem line |
| An opened item it cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, and the rest of the view drawn |
| An item the owner handled | Its receipt, until the next read confirms it or Undo takes it back and opens the card |
| An Undo refused | The receipt stays with "Undo failed: <reason>" naming what moved |
| An answer refused | The card stays with "<button> failed: <reason>" in its footer |
| A retro proposal made a card, before the next read | The retro stays open with "Proposal <k> is being made a card; the queue confirms on its next read" in place of its control |
| A retro proposal the queue read as a card | "Proposal <k> is now <folder> card <n>" above the footer's controls |
| A retro with no card draft | "No card can be made from this retro." and "Close retro" alone |
| No digest line | "Nothing new merged in the last day", with no Clear |
| No digest line and a digest not read | "Merges not read for <folders>" as a problem line (its label leads it), with no Clear |
| Digest lines and a digest not read | The digest lines, then "Not read: <folders>" as a problem line (its label leads it) |
| Fetch time not known | "last fetch unknown" beside the digest heading |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line (its label leads it) above the groups, and every merge with the New chip |
| A failed Refresh or Clear press | Its problem line above the queue last read, whose time the header keeps showing |

## Spaces list

The install derives the spaces list from Herdr's own, and a repository's logo takes the letter tile's slot in its row.
Herdr's row geometry is kept.

| Part | Value |
|---|---|
| Logo slot | 18 by 18, radius 5, `flex_none`, the letter tile's own size and radius, which are Herdr's own and tolerated literals |
| Drawing | `image(...)`, full colour; never `svg(...)`, which tints |
| Fill behind it | None; the artwork's own ground shows |
| Artwork | A square with its own background, so it reads on light and dark themes and on a selected row |
| Without a logo | Herdr's letter tile unchanged: the space colour with the white bold first letter |

A worktree's child rows keep the branch glyph, the narrow rail keeps its index numbers, and a space on another machine
keeps the letter tile. The logo is the only element added.


## Where to go next

- [The design system](DESIGN-SYSTEM.md) holds the tokens and indexes the design system page of each surface.
