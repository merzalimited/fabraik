---
description: The Agents delivery controls, queue panel and spaces list patterns of the Herdr add-on.
---

# Design system: Herdr add-on

## Agents delivery controls

The derived Agents list keeps Herdr's typeface, groups, row actions and selected and hover surfaces. Each job's
delivery control sits before its stock status. The compact rail stacks the control above that status and puts each
state word below its glyph. A verified pending Codex question uses Herdr's compact `!` status with the blocked
  theme role and accessible name `Needs you` in the rail, expanded row and nested row status slots.

A nested job row gives the job's elapsed time after its name and before the delivery control, in the Queue's own words,
such as "3h 12m", with the accessible name `Running for 3h 12m`. It never shrinks; the name truncates instead. A
job with no readable start shows no time. Top-level rows and the rail carry none.

| Herdr role or dimension | Where it goes |
|---|---|
| `ansi2`, green | Supplementary `git-compare.svg` glyph for Open |
| `ansi5`, purple | Supplementary `git-compare.svg` glyph for confirmed Merged |
| `foreground` | State words, waiting and stopped reasons, and keyboard focus outline |
| `muted`, or `foreground` on the shown row | The elapsed time, matching the row's name |
| `selected` and `hover` | The stock row's own surfaces |
| 24 by 24 minimum, 14 px glyph | Native delivery control and its glyph |
| 10 px in the rail, 11 px in the expanded list | Delivery words in Herdr's interface font |
| 11 px, 6 px left and right margins | The elapsed time on a nested job row |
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
[main.js](../src/.agents/herdr/fabraik-queue/main.js). The Decisions, Floor, Board and Settings [views over the
window](DESIGN-SYSTEM-VIEWS.md#views-over-the-window) are drawn by the same mod. Herdr's theme roles, read through its `theme()`, stand in for
tokens, so the panel follows the owner's light or dark Herdr theme and adds no colour value of its own beyond [the per-theme palette](#per-theme-palette). It uses
Herdr's interface font, except the monospace parts that the rule under [component patterns](#component-patterns)
names, and sets only sizes and weights.

### Per-theme palette

The panel draws Graphite, Ink and Paper in the owner's mockup colours, each value under the Herdr role name it replaces,
and every other theme in Herdr's own colours. At each render the panel draws a palette only where Herdr's list of
presets holds a preset named `graphite`, `ink` or `paper` whose colours equal Herdr's current colours in every role the
table below names. A theme that is renamed, or that changes any one of those roles, draws Herdr's own colours, and so
does a list of presets that cannot be read, is not a list or holds an entry with no colours.

On Herdr's own colours the panel draws `done` as `ansi2`, `dim` as `muted` and a role's text in `foreground`. In a
palette `done` is the mockup's green and `dim` its grey that reaches 4.5:1. Only the three palettes carry the 4.5:1
limit on the text shades and tints below; on any other theme the pairs are the theme's own.

| Role | Graphite | Ink | Paper |
|---|---|---|---|
| `surface` | `#1b1d21` | `#151c27` | `#ffffff` |
| `canvas` | `#14161a` | `#0f151e` | `#f4f6f9` |
| `raised` | `#22252b` | `#1c2533` | `#ffffff` |
| `popover` | `#262a31` | `#212c3c` | `#f8f9fb` |
| `chrome` | `#16181c` | `#111722` | `#eef1f5` |
| `selected` | `#2c313a` | `#253347` | `#e5eaf1` |
| `hover` | `#2a2e36` | `#233043` | `#edf0f5` |
| `background` | `#121417` | `#0c1118` | `#ffffff` |
| `foreground` | `#e6e8ec` | `#e7eef8` | `#182230` |
| `muted` | `#98a0ad` | `#93a6be` | `#556375` |
| `dim` | `#89919e` | `#8393a9` | `#637284` |
| `border` | `#313640` | `#2a394e` | `#d5dce6` |
| `input` | `#3c4350` | `#374a64` | `#bcc6d4` |
| `accent` | `#6aa6ff` | `#7cc4fa` | `#1864ab` |
| `accent_foreground` | `#0d131d` | `#0c1520` | `#ffffff` |
| `blocked` | `#f06a6a` | `#f27474` | `#c92a2a` |
| `working` | `#e6b450` | `#f0be67` | `#b4690e` |
| `done`, `ansi2` | `#56c288` | `#58c996` | `#1f7a4c` |
| `idle` | `#7b8494` | `#7c90aa` | `#68778a` |
| `ansi5` | `#b48ef7` | `#c19bf8` | `#7048e8` |
| `solid` | `#e6e8ec` | `#e7eef8` | `#182230` |
| `solid_foreground` | `#14161a` | `#0f151e` | `#ffffff` |

A role the panel tints or shades has a text shade, which carries the words of a chip, a count chip, the "Next" label
and a blocker link, and two tints, written as alphas appended to the role:

| Role | Graphite shade | Ink shade | Paper shade |
|---|---|---|---|
| `blocked` | `#f28181` | `#f48484` | `#bc2727` |
| `working` | `#e6b450` | `#f0be67` | `#93560b` |
| `done` | `#56c288` | `#58c996` | `#1d7247` |
| `accent` | `#6fa9ff` | `#7cc4fa` | `#1864ab` |
| `idle` | `#9ba2ae` | `#96a6bb` | `#596576` |
| `ansi5` | `#b995f8` | `#c19bf8` | `#6b41e7` |

- The chip tint, which fills and outlines a chip, is alpha `29` on every role in Graphite and Ink. Paper's is `24`,
  except `working` at `26` and `idle` at `29`.
- The faint tint, which fills a blocked note, a lit tile, a preferred option tile and
  a column a card would land in, is alpha `1f` on every role in Graphite and Ink. Paper's is `1a`, except `working` at
  `1c` and `idle` at `1f`.
- On Herdr's own colours the chip tint is alpha `26`, 15 percent, the faint tint alpha `14`, 8 percent, and a role's
  text shade is `foreground`.

The values above are the only colour literals in the panel. They live in `MOCKUP_THEMES` in
[main.js](../src/.agents/herdr/fabraik-queue/main.js); every other colour is a Herdr role read through the palette, a
tint of one or a text shade of one.

### Theme roles


| Role | Use |
|---|---|
| `canvas` | The Inbox list's recessed ground, behind its cards and rows; the "Esc" keycap's background |
| `surface` | The Inbox header's background, a compact Needs you card's, a stopped job card's, a Retro card's, a Running row's, an option tile's, the Handled today line's and the header's close control's background |
| `foreground` | Text, including the Inbox hero, a Retro card's title, a Running row's space, tab, card number and card title, every problem line, which its label leads, and a chip's label on Herdr's own colours; the outline of a focused outlined or ghost control, of a focused option tile, of a focused Merged today name, chip or row and of the focused Handled today line; the text of a ghost control and of the Handled today line under the pointer |
| `muted` | Secondary text: the read time, an Inbox anchor, a Needs you card's source and its program's icon or name, a Retro card's project, a Running row's program icon or name, its step word, "Step not read" and "Card title not read", a section count, a ghost control's text or icon at rest, the empty Needs you line, a stop or failure reason, a receipt's title, "No visual change", the "<folder> card <n>" text, a handled item's chip, an option tile's description, an enabled send control's icon, an answer box's outline at rest, the Handled today line with its chevron, and the Running heading and its count |
| `dim` | A disabled control, a disabled send control's icon included; a wait time, a Running row's duration, and the asked time and no-Undo line of a Handled row |
| `raised` | Background of a Needs you card with an ask and, in Decisions, of a reading block |
| `popover` | Background of a card's response footer band |
| `chrome` | The Inbox button at rest, as Herdr draws its own panel buttons; the shade over a view behind a merge's sheet, with the alpha `a6`, 65 percent, appended |
| `selected` | The Inbox button while the Inbox is open; the later steps of a Running row's bar |
| `border` | Outline of a Needs you card, a Retro card, a Running row, the header's close control and its keycap, a detail well, an option tile, the Handled today line, a reading block, a receipt; the Merged today bar's upper edge, the Inbox header's bottom edge, the Running heading's and each Handled row's bottom edge, the footer's top edge; the send control and the outlined controls (Open Decisions, a compact card's Open, a stopped job card's two controls, a Retro card's Open in Decisions) |
| `accent` | The chip tint of a suggested card's chip; the Merging step of a Running row's bar; a focused main answer's background and outline |
| `accent_foreground` | A focused main answer's text |
| `blocked` | The hero's dot while something waits; the header's Refresh icon, in its text shade, after a failed read; the bar and pill of a Blocked, Stopped or Parked card; the chip tint of a waiting menu's and a failure's chip |
| `working` | The header's Refresh icon, in its text shade, while a read runs; a Running row's spinner and the current step of its bar before Merging; the spinner in a detail well while its decision card is read; the bar and pill of a Permission card; the chip tint of a usage-limit stop's chip; the text shade of a permission's "$ " prompt; the send control's spinner |
| `solid`, `solid_foreground` | The main answer's background and its outline at rest, and its text |
| `background` | Background of an answer box and of a Needs you card's detail well |
| `hover` | Background of an outlined, ghost or send control, of an option tile, of a Merged today name, chip or row and of the Handled today line, under the pointer |
| `idle` | The hero's dot while nothing is known to wait and the panel cannot tell; the chip tint of a Needs you card's machine chip |
| `done` | The hero's dot while nothing waits; the bar and pill of an Awaiting your yes card; the chip tint of a merge's chip and of the New chip on an unseen merge; the Merged today bar's dot on an unseen merge; a Handled row's check; the passed steps of a Running row's bar |
| `ansi5` | The bar and pill of a Question and of a Plan card; the preferred option tile's outline and, as its faint tint, its fill |

A chip's fill is its role's chip tint and its outline is that same tint; its text is the role's text shade, which reaches 4.5:1 on the tint, so the kind shows through the tint and the words, never the role colour as text. Herdr gives a mod no focus ring, so focus changes colour: a focused outlined control's outline turns `foreground`, and a focused main answer turns `accent` with `accent_foreground` text, since `solid` and `foreground` are the same colour in Herdr's reference themes. The tolerated literals are the spacing, the sizes, the window overlay's share of the window and the
screenshot height cap. The Inbox's are in the table below. Spacing elsewhere: 8 between cards in a list; a card drawn
whole's 16 sides, 14 above its head, 12 above and below its body and 14 below its footer, with 8 between their parts; 6
between buttons; 4 between a receipt's rows. Shapes: 10 card radius, 6 control, box and send-control radius, 5 chip radius, a 20 high chip with 7 horizontal
padding, a solid button of at least 28 high with 12 horizontal padding, a box at least 28 high with 8 horizontal
padding, a send control 28 wide with a 14 icon, and the outlined controls' 24 minimum height and width with 8
horizontal padding. Sizes: 11 for the "<folder> card <n>" text and its wait time, 11.5 for the chip,
13 for the solid button, and 17 for the title of a card drawn whole in Decisions. A 360 cap bounds a screenshot's height in the Inbox, the side sheet and a merge report. The
window overlay is 0.94 of the window wide and 0.9 high, centred, and the [Lightbox](#lightbox) 0.98 of it each way.

| Inbox part | Literals |
|---|---|
| Header | 12 sides and 10 above and below; 8 between its parts; the hero at 13 semibold, 7 after its 7 round dot; at the right, 3 apart, the view and Refresh controls, each 26 by 26 with a 14 icon and a 5 radius, and the close control, 26 high with 6 at its sides |
| List | On `canvas`; 10 at the sides, 12 above and below; 12 between sections and between Needs you cards |
| Needs you card | 10 radius; a 3 wide bar; body 12 by 10 with 6 between lines; head row 8 between parts; title 14 semibold at line height 1.32; meta line 12, with 6 before its 13 program icon; anchors in monospace 11; text 12.5 for every part that sets no size of its own (the solid answer keeps its 13) |
| Pill | The 20 high chip with 5 between its 6 wide dot of 3 radius and its label |
| Detail well | 6 radius; 10 by 8 padding; 4 between lines; text 12 |
| Footer band | 12 by 10 padding; 6 between lines; answer buttons at least 28 high; the visible label at 11.5 |
| Option tile | Full width; 10 by 8 padding; 6 radius; 2 between label (12.5 semibold) and description (11.5) |
| Compact card | On `surface`, with "Answer in its tab" at 12.5 semibold |
| Retro card | 7 radius; 10 at the sides, 9 above and below; 7 between its lines; 8 between its chip and its project, which is 12; title 13 semibold |
| Ghost control | At least 24 by 24; 8 horizontal padding; 6 radius; a 1 px outline; text 12 |
| Section heading | The name at 12.5 semibold and the count in monospace 11 at the right; 2 at the sides, 6 below |
| Handled row | 4 at the sides, 8 above and below; 6 between its first line's parts, whose check is 14; 3 between its lines; later lines indented 20; receipt 12; the asked time and the no-Undo line 11.5 |
| Handled today line | Full width; at least 24 high; 10 at the sides, 7 above and below; 6 radius; a 1 px outline; text 12; the chevron, 14, at the right |
| Running row | 7 radius; 10 at the sides, 8 above and below; 6 between its lines and between the parts of its first; 8 above each row; a 13 spinner and a 13 program icon; the space 12.5 semibold; the card title 12 medium; four equal segments 4 high, 2 radius, 3 apart; the step word and the duration 11 |

### Component patterns

- The Inbox is one scrolling list on `canvas` under a fixed header on `surface`. The header's hero, in `foreground` at
  13 semibold, reads "<n> need you" while something waits, else "Inbox"; it never reads a zero count, which a session or
  a project the panel cannot read could make untrue. The dot before it is `blocked` while something waits and `done`
  while nothing does. With nothing known to wait it is `idle` while the panel cannot tell: the waiting menus or a worker's
  questions are being read, a session, the stopped jobs, the saved queue, a worker or the list of workers cannot be read,
  the queue is still loading or none is saved, or the saved queue has a problem. A narrow panel cuts the hero short first.
- At the header's other end are six ghost controls. Four show only the icon of
  [their view button](DESIGN-SYSTEM-VIEWS.md#the-shared-header), are labelled and tooltipped "Decisions", "Floor",
  "Board" and "Settings", and open that view; none is drawn as current. Board opens the first project the saved queue
  lists and is off, in `dim`, while it lists none. Then come the views' Refresh, whose tooltip gives the time of the last
  read, or "Refresh" where none is loaded, and the views' close control in its compact size, labelled "Close Side Panel"
  with the tooltip "Close (Esc)". It hides the panel, as Esc does, from an answer box too, and a draft is kept.
- The Inbox reads Herdr's live agent list and the saved queue. It reads the tracker once by itself for each deliver or
  Show me first marker question that arrives or waits as it starts, except one whose exact version the saved queue
  already holds; several found together share one read and those that arrive during a read get one queued follow-up,
  never by itself twice for the same question, only at its card's Retry. While the saved queue loads as the Inbox
  starts, a deliver or marker question shows the [reading state](#states) and an ordinary question its choices at once.
  It also reads at a press of Refresh, never reads the tracker on a timer, and an ordinary question starts no tracker read.
  A failed read is a "Refresh failed:" line at the top of the list. [The queue panel](QUEUE-PANEL.md#what-the-panel-shows)
  says when it reads a worker's questions.
- Needs you has no heading. It draws each blocked session, each working Codex session or Antigravity Coordinator with a
  verified pending question, one that was not delivered included, then each worker's question whose session Herdr does not
  list, then each stopped job, and then each weekly retro in the saved queue with no handled mark. A stopped job with a waiting question shows as that question, and a blocked one with
  none as its stopped card alone. One whose answer was not delivered draws both cards and counts once. Running, under
  its heading, follows Needs you, and the Handled today line follows Running. The hero counts each session, unlisted
  worker's question, stopped job and retro once, a retro whose card cannot be drawn included. Herdr's next and previous agent follow the order Needs
  you, stopped jobs, Running, and skip retros. Any other session is not drawn. An unreadable session counts in "Herdr
  reported <n> sessions this panel cannot read".
- With nothing in Needs you the list opens with one muted line: "Nobody needs you. <n> running.", or "No session needs
  you. <n> running. Some projects were not read." while the saved queue has a problem. Neither is drawn while the waiting
  menus or a worker's questions are being read, while a session, the stopped jobs, the saved queue, a worker or the list
  of workers cannot be read, while the queue is still loading or while none is saved, since something there may need
  the owner. While the queue loads a muted line reads "Reading the queue", and with no saved queue "No queue read yet";
  any waiting session still draws.
- The top of the list holds one problem line for each answer a worker's card sent that was not taken, then at most one for
  each worker not read whole, "cannot be reached" winning. Nothing is drawn on the card for either.
  [The queue panel](QUEUE-PANEL.md#what-the-panel-shows) gives their words and when they go.
- The Inbox button is Herdr's own panel button beside Files in the tab bar the install derives: `selected` while the
  Inbox is open and `chrome` at rest, with the icon and the label "Inbox" and no count.
- A Needs you card is a `raised` box with a `border` outline, a 10 radius and a 3 wide bar at its left in its kind's
  role, as the mapping below gives. A body of 12 by 10 holds, in order, the head row, the title, the meta line, the pull request links and
  the detail well. The head row holds the kind's pill, then on a worker's card the machine chip, then the anchors, then a ghost "Open" named "Open <program> in
  <space>, <tab>" at the right. The pill is the chip with a 6 wide dot in the role before its label, which is in the role's text shade. The anchors are in monospace 11: the recipient in `muted` and the wait time in `dim`, or a permission's tool name in `muted` and the wait time in `dim`. The title is 14 semibold: a deliver ask's or a marker question's merge title where the card shows that merge, or a
  single question's words, and none for any other ask. The meta line is "<space>, <tab>" in `muted`, the
  recipient replacing it for a Coordinator question, then the program's icon in `muted` with its name as label and tooltip, or ", <program>" where Herdr gives no icon. Under it a wrapping row, 6 between its parts, holds [the Decisions view's pull request links](DESIGN-SYSTEM-VIEWS.md#decisions-view), for the pull requests its approvals name and the card's open ones, and why a listed one is not offered; a card with nothing to say there has no such row. The well sits on `background` in a `border`
  outline: a deliver ask's or a marker question's decision card and screenshots, or in their place, while the card is
  read, a 13 spinner in `working` beside the muted line "Reading the decision card", or a muted or problem line saying why
  none is shown, as [the states](#states) give them; a permission's input in monospace with a "$ " in the text shade of `working` before a Bash command,
  or a plan as Markdown; a question has none, since its text is the title. Under the body a footer band on `popover`
  under a `border` top edge holds the ask's answers as the patterns below draw them, then any verification receipt. A
  card with neither has no footer. For a single-question menu or an undelivered handoff the footer's row comes first, then any problem line,
  then its other lines: the answer box under its label, or a handoff's "Not delivered" line; for a menu of several
  questions the question groups come first, then any problem line, then the row ending in "Send answers". Open selects
  the session's space, tab and pane. A session that has asked no menu is a compact card on `surface` in the Blocked
  role: its pill, the machine chip on a worker's session, "Answer in its tab" at 12.5 semibold, an outlined "Open" and the
  meta line.
- The machine chip is the neutral chip in `idle`, 20 high with no dot, since colour on a card means its kind. It holds the
  worker's configured name, cut short, with the full name as its tooltip and `On <machine>` as its accessible name. The
  head row wraps in a narrow panel.
- A worker's question whose session Herdr does not list has no "Open" and no meta line. A worker's last known question
  keeps its bar, pill and text, undimmed so its contrast holds, has no answer controls, and holds one muted line in its
  footer, before any verification receipt: "Last known question. It cannot be answered here until <machine> is read
  again."
- A stopped job is a compact card too, its pill Stopped or Parked: the project's folder name and card number at 12.5
  semibold, the card's title at 12 where the saved queue holds it, the summary at 12, then the outlined Open job tab and
  Open Coordinator, each off with its reason in a line under them. Open job tab also reaches an open pane on this computer
  whose agent has ended. It takes no answer.
- A Retro card is a box on `surface` in a `border` outline with no bar: the "Weekly retro" chip and the project's folder
  name in `muted`, the retro's title, then one outlined control, "Open in Decisions", which opens Decisions with a fresh
  read and does not select the retro there. The retro is answered in Decisions.
- The Inbox's colour for each Needs you card's kind is locked, and no builder or later change picks another:

  | Kind | Role |
  |---|---|
  | Awaiting your yes | `done` |
  | Blocked, Run failed, Coordinator waiting, Stopped, Parked | `blocked` |
  | Question, Plan | `ansi5` |
  | Permission | `working` |
  | Suggested | `accent` |

  Herdr's `done` is blue in its themes, so the panel draws `done` as a known palette's green, else as `ansi2`, a theme role as `ansi5` is for purple.

  The Inbox draws Awaiting your yes, Permission, Plan, Question, Blocked, Stopped, Parked and, on a Retro card's chip, Weekly retro in Suggested's role; a handoff that was not delivered is
  Blocked whatever its kind. The bar and the pill of a card share its role, and the role colour is never text. Decisions' kind chips take this table's roles for the same kinds: a merge awaiting a yes in `done`, a blocking
  question in `ansi5`, a usage-limit stop in `working`, a suggested card in `accent`, and a failed run and a waiting
  menu in `blocked`.
- A ghost control is muted 12 text on no fill whose 1 px outline is clear at rest. Its outline turns `foreground` on
  keyboard focus, and under the pointer its fill is `hover` and its text `foreground`. Open, Undo and the header's controls
  in the Inbox are ghost controls, except a compact card's Open, which is outlined as its pattern above draws it, and the header's close control, outlined in `border` on `surface`. The outlined controls in the Inbox's footer and in Settings keep their `border` outline.
  Those on the Floor, the Board, in Decisions and in a side sheet rest in `muted`, since `border` cannot reach 3:1 against their surface. The views' header controls are
  ghost controls, the view buttons and the close control outlined in `muted`, as [the shared header](DESIGN-SYSTEM-VIEWS.md#the-shared-header) says.
- An approval question's last line names the card, the pull request, the commit and the review or settings policy. The
  panel draws the question's words without that line, wherever it draws the question, and the answer sends the question
  whole. A question whose last line is not exactly such a line, or with no words above it, is drawn whole with no
  receipt.
- The verification receipt is the disclosure reading `Verification receipt`, named "Verification receipt for
  <reference>". Its outline at rest is `border` in the Inbox and `muted` in Decisions. It is the last part of the
  Inbox card's footer band and of the Decisions reading column. A changed question starts it closed.
- The open receipt lies under its button, 10 in at the sides, with one pair per fact and 6 between pairs: the name in
  `muted` 11 over the value in `foreground` monospace 11.5, whole and wrapping, never cut short. The pairs are `Card`,
  `Pull request` (the full address), `Commit` (40 characters), then `Review` or `Settings policy` (64 characters).
- A single question that is not a deliver, permission or plan ask draws each choice as an option tile in the card's
  body: a full-width, left-aligned button on `surface` in a `border` outline, its label in `foreground` and its description in `muted`. The preferred choice, the one the card would approve, takes an `ansi5` outline on a faint `ansi5` fill, and keeps its `muted` description. A tile is named "<choice> for
  <reference>" and sends at once. Hover is `hover`, focus is a `foreground` outline and a disabled or running tile is
  `dim`. The card's footer then holds only the visible label and the answer box, then any verification receipt, and, for
  an approving tile the queue cannot record, the muted line naming why first. That tile is drawn off and is not the
  preferred tile.
- The panel has one disclosure pattern, a full-width button on `surface` in a `border` outline with `muted` text and a
  chevron that points right while closed and down while open. Hover is `hover` with `foreground` text, and focus is a
  `foreground` outline. It is named with its text, then ", open" or ", closed". It starts closed, and a press opens or
  closes it. The Handled today line and the verification receipt use it.
- The asks the owner has answered collapse into the Handled today line, that disclosure. It reads
  "Handled today (<n>)", counting the answered asks that were asked today,
  then ", <k> from earlier" for those asked earlier or at a time that cannot be read, then ", <u> undoable" for those
  whose row offers Undo; a part that would count zero is left out.
- Open, the Handled today line draws each answered ask as a flat row on `canvas` over a `border` bottom edge,
  not a card. Closed, it draws only the rows whose last press was refused, so the cause stays in view. A row's first line is a 14 check in `done`, the reference in monospace 11, the title in `muted` cut short,
  and at the right a ghost "Undo" where the answer can be taken back. Under it, indented to the reference, are the
  receipt, the `dim` time the ask was asked ("Asked 14:02", with the date for another day, or "ask time unreadable" where
  it is not a readable past time; never the time it was answered), any problem line, and the `dim` no-Undo reason. It has no Open control. A section heading is the name at 12.5 semibold in `muted` with its count in monospace 11 `muted` at the right, over a `border` bottom edge.
- A Running row is a box on `surface` in a `border` outline. Its first line holds a spinner in `working`, where the
  session runs in semibold `foreground`, the program marked as on a Needs you card's meta line, and a ghost "Open" at
  the right. A job's row names its space, then "#<card>" in monospace; any other session's row reads "<space>, <tab>"
  and has no other line.
  - A job's row then holds its card's title, cut short, the bar of its step, and a last line with the step's word in
    `muted` at the left and how long the run has gone on in monospace `dim` at the right: "under 1m", "42m" or
    "3h 12m", named "Running for <duration>".
  - The bar is a native progress bar named "Step <n> of 4, <word>", drawn as four segments: passed steps in `done`, the
    current one in `working`, or in `accent` at Merging, and later ones in `selected`. The step is the furthest that the
    card's column and the job's delivery label give: Started; Building, for In progress; Proof ready, for Awaiting push
    or a delivery that waits or stopped; Merging, for In review or a pull request that is open or merged. It never moves
    back within one run, so a job whose delivery was withdrawn can still read Merging; a new run starts over.
  - A job's labels are text any program can set. Each is checked for shape, and only the card number, the step's word and
    the duration are drawn from them.
  - A Running row offers nothing but Open: a working session whose question can be answered or was not delivered is in
    Needs you instead. A Running section with no session is not drawn.
- Decisions, Floor, Board and Settings open over the window in Herdr's one window overlay, 0.94 of the window wide and 0.9 high,
  and a view opened while another shows takes its place. The Inbox's Decisions, Floor, Board and Settings controls, its Open in Decisions and Read it in Decisions, the Board's project dropdown,
  a card sheet's Open full proof in Decisions and a project's
  Open board control open one. Each view's header is [the shared header](DESIGN-SYSTEM-VIEWS.md#the-shared-header): its view buttons switch between the
  views, it counts what waits, what runs and what merged today, and it ends with the time of its read, "Read at 14:02", or "Read 18 Nov, 14:02" for a read from another
  day, then the Refresh icon, which stays on while a read runs, and the close control, an x icon with an "Esc" keycap. Esc ends a drag, else closes the open sheet, else closes the overlay, as the close control
  does. Inbox Open selects the agent's space, tab and pane. A runtime press in Decisions uses the project's locked
  Coordinator opener, which can open a space or replace a stopped Coordinator tab. See
  [views over the window](DESIGN-SYSTEM-VIEWS.md#views-over-the-window).
- A select is one control on `raised` with a `muted` outline, 30 high, its choice and count at the left and a chevron-down
  icon in `muted` at the right. A press, Enter, up or down opens its list below it on `popover`, with a `muted` outline, a
  6 radius and rows 28 high: a 14 check on the current choice, the name, then the count at the right. The list is as high
  as its rows up to 400, then scrolls to the highlighted row. Up and down move the highlight, a row on `hover` with a
  `foreground` outline, and stop at each end; Enter or a press picks; Esc or a press outside closes the list alone. A pick
  or a press outside gives the view the keyboard. The control is a Tab stop. It is Herdr's own `Select` around a `Popup`, whose trigger is a plain element with its own press.
- Answering, receipts, Undo and the Merged today bar with its Clear live in the Decisions view, which draws
  every item whole. The Inbox draws the waiting menu on its Needs you card, a weekly retro as a Retro card and the receipt as a Handled row under the Handled today line.
- An item is drawn whole in the Decisions view's reading and proof columns, with no Close control, as [that view](DESIGN-SYSTEM-VIEWS.md#decisions-view) lays them out: the kind chip with "<folder> card <n>"
  beside it, its pull request links and its wait time: "Waiting since 14:02", with the date for another day, "Wait time not recorded" for any item but a waiting menu, or "Wait time unreadable" where the menu's ask time is not a readable past time; then the title, then the item's detail: a merge's decision card as Markdown with its reason and recommendation,
  and its saved proof in [the Proof Viewer](DESIGN-SYSTEM-VIEWS.md#proof-viewer); a question as plain text; a stop or
  failure reason; a suggested card's scope as Markdown under its reason. Below it a pinned footer on `surface`, under
  a border, holds the item's answers. A usage-limit stop has none, so it draws no footer.
  - A handled card is a receipt: the chip in the muted role and, where the answer can be taken back, Undo at the right, on
    one row; under it "<folder> card <n>, <title>", then what was done, each wrapping inside the card. A sent merge
    answer's receipt reads "Sent to your coordinator chat"; a question's reads "Answer recorded on the card; the queue
    confirms on its next read". Undo on "Dismiss" runs nothing. Undo on "Put aside", "Accept card" or "Reject" runs queue.mjs undo, reads "Working" while
    it runs, and takes the answer back only while the card is as the answer left it; a refusal keeps the receipt with
    "Undo failed: <reason>" naming what moved. Undo opens the card again. A receipt whose answer cannot be taken back
    says why in one muted line, last: "No Undo: your coordinator may already have read this answer, so correct it in
    chat" for a sent answer, and "No Undo: <folder>'s queue reader predates it" where the reader printed no undo
    record.
- The footer's main answer is the one solid button, first in the row, where the card has one; the other answers are
  outlined controls, all in one wrapping row. The answer box is one box spanning the footer's width, outlined in
  `muted`, with a square send control flush at its right end, as high as the box and 28 wide,
  outlined in `border`, with the chevron-right icon at 14 in `muted` from Herdr's workspace-chrome icons and no text arrow. The
  control is labelled "Send answer for card <n>", is off and in `dim` while the box is empty or a command of the card
  runs, and shows the spinner while the answer is sent; Enter in the box presses it. In a view's card the send control is instead a solid "Send" at the box's height, with the same label, off state
  and key, and the spinner before its word while the answer is sent. A complete merge has that box, labelled "Answer to card <n>", with the
  placeholder "Your answer: yes, what to change, or no", and under it a `muted` line: "Your coordinator chat gets this
  answer and carries it to the job." A merge's other answer is "Put aside". A merge whose own job asks an open deliver, marker or approval question about it has neither the box nor "Put aside".
  An In review merge has neither too: its Decisions footer is the Show me first card's, whose "Put aside" is its own.
  Decisions draws that question in its place, and its Board sheet says in `muted` "Answer this card at its waiting menu, where the job waits for your answer". A merge missing its
  proof has no box and says, under its missing fact, "The panel cannot read this card's waiting version, so answer in
  your coordinator chat." An answerable question has the same box
  with the placeholder "Your answer for <folder>", labelled "Answer to card <n>". Any other question offers
  nothing and says, in `muted`, "This question is waiting on <machine>. Answer it in chat." Where that computer
  could not be read it says "Answer this question in chat. The holding computer could not be read." A suggested card
  with a scope offers "Accept card" and "Reject"; without one it says Accept needs its What to build and acceptance
  criteria and offers "Reject". A failure offers "Dismiss".
- A weekly retro is a suggested item that carries card drafts. Its chip and every place that
  names its kind in full read "Weekly retro", in the suggested card's role. What follows is its card in Decisions; the
  Inbox draws the Retro card above.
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
- A waiting menu is a Decisions card in the `blocked` role. Its chip reads "Waiting at a menu", and in the Decisions rail
  "Show me first" for a marker question and "Live menu" for any other it can answer, with "card <n>" beside
  it for a job or the repository and "Coordinator" for a cardless question. Use that same reference in the answer
  controls' labels. The Inbox draws the detail and answers on the session's Needs you card under its own pill.
  A Claude Code job's deliver menu offers "Yes, deliver" in one single-select question and shows "Awaiting your yes".
  Codex and cardless Coordinator questions always use ordinary question controls, even with that label. A choice
  or free text in an ordinary question answers the question alone. A deliver question shows the decision card and
  screenshots of the merge item of its own project and card, in the Inbox and the side sheet each screenshot at the width of
  its place and at most 360 high or "No visual change" in their place, or the muted line "No
  decision card is shown here for card <n>", which goes on ": its project could not be read: <cause>" where the job's
  project was not read; for a permission prompt the tool and its command or path in one muted line, and, where the panel
  does not show the call whole, the muted line "The panel does not show this call whole, so it cannot allow it: deny it
  here, or answer in the job's tab"; for a plan the plan as Markdown; for a question its words with each option's
  description in a muted line.
  - A menu of one single-select question has each choice as a button in the footer's row. The first option is solid
    for a Codex or cardless Coordinator question. A Claude Code job menu gives precedence to "Yes, deliver", "Allow once",
    "Approve plan", "Merge and defer these findings", "Merge and accept these testing gaps" or "Approve this settings
    change" when offered and recordable; an approval the queue cannot record is drawn off and promotes no other choice.
    The other choices use outlined controls at least 24 by 24. Name each choice "<choice> for <reference>" and, in
    Decisions, put the answer box and its send control above the row. The Inbox draws a plain question's choices as
    option tiles in the card's body instead; its deliver, permission and plan menus keep the choices in the row, with the
    answer box under it.
    Its placeholder is "Or type your own answer", with "Other answer for <reference>" as its label above the box.
    A permission prompt the panel does not show whole offers no "Allow once". A deliver or marker question draws its
    decision card and screenshots, in the Inbox, the side sheet and Decisions, only where the saved card is exactly the
    version its job asked about, or the question recorded none; elsewhere [the states](#states) give the line in their
    place. A deliver question offers "Yes, deliver" and the answer box only where the version its job asked about is the
    version of the decision card it shows; the Inbox takes that card from the saved queue, so a saved queue that holds
    no card for the job, or an older one, is the same case. Otherwise a menu of one single-select question offers each
    of its choices but "Yes, deliver", and any other menu offers no control to answer. In the Inbox that case also
    offers, once no read of the queue for it runs, the outlined control "Retry", named "Retry for <reference>", which
    reads the queue for it again, then the outlined control "Read it in Decisions", which opens the Decisions view,
    whose read gives the card. A Show me first marker question keeps
    its own choices in every state, except in Decisions, where one asked alone with its merge saved has the [Show me first card's footer](DESIGN-SYSTEM-VIEWS.md#decisions-view), and the Inbox adds the same two controls where its card is not shown or lacks proof,
    once no read runs. In the Inbox, a single-question deliver menu keeps the choices and those controls in the row with
    any muted line under it, while a menu of several questions has any muted line above its controls alone. A choice
    sends at once; typed words send as the answer.
  - A menu of several questions, or of a multi-select question, draws for each question its text, its options'
    descriptions in muted lines, for a multi-select question the muted line "You may pick more than one", a wrapping
    row of Toggles (each 24 high and rounded 6, outlined in `accent` on `accent26` when on and in `muted` when off,
    named "<choice> for <reference>") and its own answer box with no send control, placeholder "Or type your own
    answer", labelled "Other answer to <header>", that name shown as a line above the box; a single-select question
    keeps one pick, and a pick and typed words take each other's place. One solid "Send answers" button ends the
    footer, off until every question has a choice or words, and Enter in any box presses it. The press runs one
    `queue.mjs answer-menu`, keyed by Codex's native question IDs, the Antigravity hook's `q<n>` IDs or Claude Code's
    question text.
  - Under the answers, the muted Codex and Antigravity line "Answer queued" records the initial answer write and takes away the
    controls. "Sent to Codex" and "Sent to Antigravity" record the hook's successful output write. It confirms that write alone. For Claude
    Code, "Sent; waiting for the job to take it" takes away the controls, and "Delivered to the job" requires a
    Claude-confirmed handoff. The receipt carries "No Undo: the job may already have acted, so correct it in its tab"
    in `muted`. A failed handoff shows "Not delivered: <cause>. Your answer: <words>. Answer in the <session>'s tab
    or send again." with an outlined "Dismiss", or, while its question still waits, with the question's own answer
    controls in its place. Panel answers go through the relay without typing into a terminal.
- A pressed text answer that runs a command reads "Working" while it runs and its card's other controls are off. A
  refused one leaves the card open and a problem line "<button> failed: <reason>" in its footer, a refused send naming
  "Send answer". A command that carried the owner's reply, typed or chosen, gives one of two fixed reasons, since its own
  words could repeat the reply: "the queue refused it", or "the queue command could not run" where it ended with no exit
  status. A sent answer is checked first: an empty answer, or one over 500 characters, runs nothing and says so
  in the same form; a sent one leaves its receipt, as above. A draft kept for a question the
  queue has changed reads "This question changed; your draft was cleared." above the new box.
- Colour never carries meaning alone. A problem line starts with its label, "Problem:", "Proof missing:", "Refresh
  failed:", "Clear failed:", "Waiting menus unread:", "Job steps not read:", "<button> failed:", "Queue cache unreadable:",
  "<folder> card <number> cannot be read:" or "Merged today not read:", and says the cause and, where there is
  one, the next step. A line about a worker leads with what it names: "Card <n> on <machine>:", "<machine> cannot be
  reached" or "Some questions on <machine>".
- The Decisions view's [Merged today bar](DESIGN-SYSTEM-VIEWS.md#decisions-view) lists today's merges. "Clear (c)", an
  outlined control at least 24 by 24, sits at the end of its line only while the digest holds a merge, and the key `c`
  does the same while no box holds the keyboard and no sheet is open. Each chip or row opens its merge's sheet: the
  [Floor's side sheet](DESIGN-SYSTEM-VIEWS.md#floor-view), in the Floor's roles, over a shade on the view.
- A merge the owner has not seen carries the New chip, the chip pattern in `done`, first on a Floor merged tile's first
  row and on a Board merged entry's first line, and a dot in the Merged today bar while the digest holds it. The mark
  clears once the merge's report has loaded in its open sheet, or on Mark as seen, which a report that failed to load
  still offers, or on a Board merged entry's Mark seen or the Merged column's Mark all seen; the sheet's footer then
  shows the word "Seen" in `muted` in place of Mark as seen. The marks are kept by Herdr, not by the panel, so every
  view and a restarted copy share them, and a mark is dropped after 48 hours. Where the stored marks cannot be read,
  each view shows "Seen merges not read: <cause>" as a problem line and every merge shows as unseen. While the sheet is
  open every control beneath it, an answer box included, takes no press and no Tab, and no key reaches the panel.
- Motion is the merge sheet's slide, as on the Floor, and a spinner, which turns once every 900 ms on each Running row,
  in a detail well while its decision card is read and while an answer is sent.
- The Inbox redraws once a minute while Herdr's window shows, so a Running row's duration stays true. That redraw reads
  nothing. Two other timers repeat: one while a [Lightbox](#lightbox) is open, in the view beneath it, and the Inbox's look
  once a second for the Queue companion's request, which draws nothing and starts no read.
- No all-caps labels, eyebrows, middle-dot meta strings or arrow suffixes. The one exception is the `dim` middle dot
  between the three counts of the views' top bar. Monospace sets only the Inbox's anchors, its header's "Esc" keycap,
  its permission well, [receipts and diffs](#monospace-evidence), a verification receipt's values, its Running count, a Handled row's reference and asked time, a Running row's card number and duration and, in the views, the parts
  [the shared header](DESIGN-SYSTEM-VIEWS.md#the-shared-header) names.

#### Screenshots

- Only a copy the queue stored is drawn: `fabraik-queue/shots/`, 64 lowercase hexadecimal digits, then `.png`, `.jpg`,
  `.jpeg`, `.gif` or `.webp`. Any other path shows "This screenshot cannot be shown" in its place, and the screenshots
  beside it stay.
- Every screenshot outside the Lightbox is a button that holds the picture. Its outline is 1 `muted`, `foreground` on
  focus, with a 4 radius, and it is at least 24 by 24. The outline is on the button, never on the picture, since a fitted
  picture can be smaller than its box. Its accessible name is "Enlarge Screenshot <n>", and a press opens the Lightbox at it.
- Give a picture a width in logical pixels, never a share of its place, once its place is measured: a share gives it its own
  pixel height and leaves empty bands. Divide a measured size by the person's zoom before setting it, because Herdr scales
  the sizes the panel sets and reports measures after scaling.

#### Lightbox

- One dialog, 0.98 of the window each way, on `canvas` with no Herdr frame. It shows the screenshots of one card or one
  merge report, one at a time, and leaves out any that cannot be shown.
- Its toolbar is 44 high on `surface` over a `border` edge, 12 at its sides and 8 between its parts: "Screenshot 2 of 3" in
  13 semibold at the left, then "Fit" and "100%", the arrows and the close control.
- "Fit" and "100%" are a two-part switch, each part 28 high in a `muted` outline, 4 apart. The current one is on `selected`,
  and its accessible name ends ", current size".
- The arrows are 32 square with a 16 chevron, in a `muted` outline, named "Previous screenshot" and "Next screenshot" in
  their tooltips too. They wrap at each end and are off with one screenshot. The left and right keys do the same, except
  while the picture at 100% holds the keyboard.
- The close control is the shared one with a `muted` outline. Esc and the control close the Lightbox alone.
- Tab and Shift+Tab wrap inside the Lightbox, from Fit to its last stop, the close control or the picture at 100%, and never
  reach the view beneath.
- It opens on Fit, which sets only the greatest width and height, so it never enlarges a screenshot. 100% sets no size, so any
  saved format is drawn at its own, in an area that scrolls both ways. Moving to another screenshot keeps the choice.
- The picture at 100% is a Tab stop that scrolls by the keys and in the outline of
  [the Diff](DESIGN-SYSTEM-VIEWS.md#component-patterns), a region with the screenshot's label as its name. Another screenshot, or
  100% chosen again, starts at its top left. On Fit there is no such stop.
- Herdr does not give the keyboard back to the view beneath a closed dialog. The press that opens the Lightbox starts a
  150 ms watch for its close, which ends with it or with the view, and gives the keyboard to the control pressed, or to the
  open sheet or the view where that control is gone.
- Herdr counts a press in the Lightbox as one outside a side sheet beneath it. From the press that opens the Lightbox over
  a sheet until the watch sees it close, a press outside leaves the sheet open; the sheet's own Esc and Close still close it.

#### Monospace evidence

- Test receipts and a diff are Herdr's monospace face at 11.5, drawn as plain text: never Markdown, an image or a link.
- Receipts wrap. A diff does not: it scrolls both ways in an area of a fixed height. In the Proof Viewer the
  keyboard scrolls both, as [the Decisions view](DESIGN-SYSTEM-VIEWS.md#component-patterns) says.
- In a diff an added line is the text shade of `done`, a removed line that of `blocked` and an "@@" line that of `accent`.
  Every other line is `muted`, Git's file summary and file headers included. The line's own "+" or "-" says the same
  without colour.
- Herdr offers no setting for the face's joined letter pairs, so some pairs draw as one sign.

### States

| State | Shows |
|---|---|
| No Needs you item | The header reads "Inbox" beside a `done` dot and the list opens with "Nobody needs you. <n> running." |
| No Needs you item and a saved queue with a problem | The header reads "Inbox" beside an `idle` dot and the list opens with "No session needs you. <n> running. Some projects were not read." |
| No Needs you item and a session, stopped jobs or a saved queue the panel cannot read | The header reads "Inbox" beside an `idle` dot and the list draws the problem line and no empty line |
| No Needs you item while the waiting menus or a worker's questions are being read | The header reads "Inbox" beside an `idle` dot and the list draws no empty line |
| No Needs you item while the queue is loading | The header reads "Inbox" beside an `idle` dot and the list draws "Reading the queue" and no empty line |
| No Needs you item and no saved queue | The header reads "Inbox" beside an `idle` dot and the list draws "No queue read yet" and no empty line |
| A worker that cannot be reached | "<machine> cannot be reached, so its questions were not read." as a problem line at the top of the list; with no Needs you item the header reads "Inbox" beside an `idle` dot and no empty line draws |
| A worker with unread questions | "Some questions on <machine> could not be read. Check its tabs." as a problem line at the top of the list; with no Needs you item the header reads "Inbox" beside an `idle` dot and no empty line draws |
| A worker's last known question | Its card with the machine chip, no controls and "Last known question. It cannot be answered here until <machine> is read again." |
| A worker's answer not taken | "Card <n> on <machine>: Not sent: <why>." or "Card <n> on <machine>: Not confirmed: <machine> did not reply. If the question still waits here, answer again; it cannot be applied twice." as a problem line above the worker lines, and nothing on the card |
| One or more Needs you items | The header reads "<n> need you" beside a `blocked` dot |
| A working session's question that was not delivered | Its Needs you card with the "Not delivered" line and Dismiss, or with its answers where it can still be answered |
| An open weekly retro | A Retro card after the sessions, with "Open in Decisions" |
| A retro the Inbox cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, still counted |
| A Refresh in the Inbox that failed | "Refresh failed: <cause>" as a problem line at the top of the list, with the sessions still shown |
| A blocked session with no waiting menu | The compact Blocked card with "Answer in its tab" |
| An ask the owner answered | It leaves Needs you and the header count, and the Handled today line counts it; open, the line shows its row with its receipt and, where allowed, Undo; a blocked session's answered ask also leaves Herdr's agent order, and a working session whose question was answered stays a Running row, so in that order |
| An undelivered handoff the owner dismissed | A Handled row with Undo, which returns it to Needs you; the Handled today line counts it as undoable |
| No Handled item | No Handled today line |
| A refused press on an ask that is now handled, with the line closed | The line, and below it that ask's whole row with "<button> failed: the queue refused it" or "Undo failed: <reason>" |
| A running job whose labels do not say which run it is | A Running row with "<space>, <tab>", Open and "Step not read", with no card, title, bar or duration |
| A running job whose delivery label cannot be read | Its card, title and duration, with the step its run last reached, else "Step not read" and no bar |
| A running job whose card is on no board the saved queue could read | "Card title not read" in place of the title, with the step its delivery label gives, else "Step not read" and no bar |
| A terminal list that could not be read | "Job steps not read: <cause>" as a problem line, and each Running row with its space, tab, program and Open alone |
| A deliver or marker question while the Inbox reads the queue for it, or while the saved queue still loads as the Inbox starts | In the well, the spinner and "Reading the decision card", with no earlier decision card, title, screenshot, "Retry" or "Read it in Decisions". A deliver menu offers no "Yes, deliver" and no answer box, its other choices staying; a marker question keeps its own choices |
| A deliver or marker question whose read failed | "Decision card not read: <cause>" as a problem line in the well, the same where a queue read that began before the question was saved last, the cause being "a queue read that began before this question was saved last"; with "Retry" and "Read it in Decisions"; no "Yes, deliver" on a deliver menu, and a marker question keeps its own choices |
| A deliver or marker question whose read ended with no card to show | "Decision card not read: no saved queue was found" or "Decision card not read: <cause>" as a problem line where the saved queue is absent or unreadable, else the muted "No decision card is shown here for card <n>: <cause>", the cause being that project's own read problems and problem items in the saved queue, without the raw failure lines, joined by "; ", the machine record's own problem where no project was read, that its project could not be read, or "the saved queue holds none for it"; with "Retry" and "Read it in Decisions" |
| A deliver or marker question whose decision card lacks proof | "Proof missing: <fact>. <next>" as a problem line in the well, whatever version the question recorded, with "Retry" and "Read it in Decisions"; no "Yes, deliver" on a deliver menu, and a marker question keeps its own choices |
| A deliver or marker question whose version hides the card, once no read runs | In the well, one muted line in place of the title, decision card and screenshots: "The job could not read the version it asked about: <cause>", with or without a saved card, the cause being "its recorded version is malformed" for a malformed one; "The saved decision card does not name its version"; or "The saved decision card is not the version the job asked about". A marker question keeps its own choices, with "Retry" and "Read it in Decisions". A single-question deliver menu: each choice but "Yes, deliver", then "Retry" and "Read it in Decisions" in the row. A deliver menu of several questions: no choice, "Retry" and "Read it in Decisions" alone |
| A deliver or marker question with no recorded version and a complete saved card | The decision card and screenshots as saved, with no proof that they are the version asked about. A marker question keeps its own choices and adds nothing. A deliver menu offers no "Yes, deliver" and shows the muted line "The job recorded no version with this question", with the choices and controls of the row above |
| An approval the queue cannot record | Its choice drawn off in `dim`, never solid or preferred, and the muted line "This approval cannot be recorded: <cause>" first in its footer |
| Waiting menus that could not be read | "Waiting menus unread: <cause>" as a problem line (its label leads it), above the sessions, which are still shown |
| A saved queue it cannot read | "Queue cache unreadable: <cause>" as a problem line, with the sessions still shown |
| Sessions Herdr reports that the panel cannot read | "Herdr reported <n> sessions this panel cannot read" as a problem line |
| An opened item it cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, and the rest of the view drawn |
| An item the owner handled | Its receipt, until the next read confirms it or Undo takes it back and opens the card |
| An Undo refused | The receipt stays with "Undo failed: <reason>" naming what moved |
| A reply refused, typed or chosen | The card stays with "<button> failed: the queue refused it", or "<button> failed: the queue command could not run", in its footer |
| Any other press refused | The card stays with "<button> failed: <reason>" in its footer |
| A retro proposal made a card, before the next read | The retro stays open with "Proposal <k> is being made a card; the queue confirms on its next read" in place of its control |
| A retro proposal the queue read as a card | "Proposal <k> is now <folder> card <n>" above the footer's controls |
| A retro with no card draft | "No card can be made from this retro." and "Close retro" alone |
| No merge in the digest | The Merged today bar with no dot and no Clear |
| Today's merges not countable | "Merged today not read: <cause>" as a problem line (its label leads it) in the bar, the cause "Merges not read for <folders>" where a project was not read |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line (its label leads it) above the groups, every merge with the New chip on the Floor and the Board and, while the digest holds it, a dot in Decisions |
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
