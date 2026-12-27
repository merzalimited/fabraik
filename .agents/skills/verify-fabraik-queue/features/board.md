# Board

The Board is an overlay that shows one project's board in five columns: "Needs you", "Backlog", "Ready to build", "In
progress" and "Merged (24h)". Its header holds the view buttons, the waiting, running and merged today counts, the "Read
at" time, Refresh and the close control, an x with "Esc". A slim row under the header holds the project dropdown, the
Coordinator line, the search box, Open coordinator where the Coordinator runs and the Coordinator controls button.

## Sub-features

- `board.columns`: the five columns, each with its cards or its empty line.
- `board.coordinator`: the Coordinator line, such as "Coordinator working" or "No Herdr space for this project", and the
  Coordinator controls its chevron button opens in a second row.
- `board.settings`: the controls' "Project settings", which opens Settings for that project and which Close and Esc there
  return from.
- `board.card`: each open card under its column; In progress, In review and Awaiting push cards sit under "In progress".
- `board.backlog`: Backlog starts with up to 25 cards. Show more appends up to 25 more. Search covers all cards.
- `board.projects`: the project dropdown, each project with the count of its waiting cards or "not read"; picking one
  opens its Board.
- `board.search`: the search box, which filters cards, Needs you entries and merges, counts "<shown> of <all>", says how
  many cards are hidden beside Clear and stops dragging.
- `board.open-tab`: a card being built carries Open tab where its job has an open tab.
- `board.sheet-moves`: a card's sheet on the Board holds its move controls above the Show me first switch.
- `board.receipts`: a waiting merge's sheet lists the job's test receipts under "Test results".
- `board.full-proof`: that sheet's "Open full proof in Decisions" opens Decisions at that card.
- `board.needs-actions`: a Needs you entry's footer and excerpt: Review merge on a merge, the scope excerpt with "Full scope" and Accept on a suggestion.
- `board.missing`: "No board read for this project" where the read holds no board for the project.
- `board.show-first`: a card sheet's Show me first switch, and the outcome line of an off press that answers its job's
  waiting question.

A claimed card in an agent's stage, such as an In progress card, draws its runtime's icon alone before its number,
with the program's name as its tooltip, or the name as a word where Herdr gives no icon. A Backlog or unclaimed card
draws none.

## How to get to it (user POV)

- Open board in a project's row on the Floor.

## Driving it with the private sway seat

Preconditions: the Floor shows with a `<folder>` row, as in [floor.md](floor.md), and the job's card `<n>` is In
progress on the board.

- Open the Board: take a fresh `shot`, find "Open board" in the `<folder>` row, and press it with `swaymsg -s $SWAYSOCK
  seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`. The Floor overlay is replaced by
  the Board.
- Capture: run the identity read-back, then `node scripts/run-log.mjs <slice>-board -- herdr-app shot $R/board/view.png`.
- Themes: Graphite and Ink are dark and Paper is light; `app.theme` sets only the theme for its own lightness, and the
  window shows the one for its appearance. For Graphite and Ink run `herdr-app do app.theme --name graphite` (then
  `ink`); for Paper run `herdr-app do app.theme --name paper` and set `"appearance": "light"` in
  `$P/home/settings.json`. After each, take a fresh `shot` and check it shows that theme, then run
  `node scripts/run-log.mjs <slice>-board-<theme> -- herdr-app shot $R/board/view-<theme>.png`. Set the appearance
  and theme the run started in back afterwards.
- Frozen observation: the five column heads in capitals, "NEEDS YOU", "BACKLOG", "READY TO BUILD", "IN PROGRESS" and
  "MERGED (24H)", each followed by its count except that, while a problem line shows, such as the expected "files differ from
  release <tag>", NEEDS YOU shows "Not every card was read, so more may be waiting on you" in place of its count, card
  `<n>` under "IN PROGRESS", found by its `#<n>` reference, no "No board read for this project", and no "Reading" word before the read time.
- Failed read: "No board read for this project", or a fresh "Read at" with a problem line naming the board as
  unreadable. That fails the proof even with the columns drawn.
- Paste, on the combined scene below, as [SKILL.md](../SKILL.md) says under Paste: press Review merge on 901 and press
  the sheet's answer box. Put `Ship it` on the clipboard and send Shift+Insert: the box reads `Ship it` and its Send
  control turns on. Capture with `node scripts/run-log.mjs <slice>-board-paste -- herdr-app shot $R/board/paste.png`.
  Do not press Send.
- Show me first off (`board.show-first`), on the Show me first scene of [decisions.md](decisions.md) after its read:
  - Open the stand-in's Board from its Floor row and press 951's title. Its sheet shows Column "In review" and the Show
    me first switch on; capture as `<slice>-board-sheet-in-review`. Close it and do the same for 952, Column "Awaiting
    push"; capture as `<slice>-board-sheet-awaiting-push`.
  - The outcome line shows only until the next read lands, so first make the stand-in's read wait several seconds while
    a file of the run folder exists. Reopen 951's sheet and press the switch with the pointer. The switch reads off and
    the sheet shows "Show me first turned off; its job's question was answered"; capture as `<slice>-board-show-first-off`.
    Remove the file.
  - Order: the write log's line for `show-first --card=951 --state=off` is earlier than the ask folder's `answer.json`,
    by `stat` of each, and that `answer.json` is written `by` `panel` with the choice `I removed the marker`.
  - After the next read the switch stays off, 951 has left Needs you, and the Inbox's Handled today line, once pressed open, lists it as "card 951
    Show me first" with "Sent; waiting for the job to take it".
  - An `answer.json` before the logged write, another outcome line, or 951 still in Needs you fails the proof. A real
    job's wake and merge are not driven: the private core runs no agent.
- Coordinator line and controls (`board.coordinator`): the slim row holds the whole line "No Herdr space for this
  project", not cut, since the private window has no space for the worktree, and a chevron button named "Coordinator
  controls, closed"; the row scrolls sideways where the window is too narrow for it. Press it: it reads "Coordinator controls, open" and a second row shows. Capture as
  `<slice>-board-coordinator-controls`. A cut line, a missing button or a row that does not open fails the proof.
- Project settings (`board.settings`): with the fixture in [settings.md](settings.md) running, since the shortcut opens
  Settings and its saves write real state. Open each project's Board and press "Coordinator controls". The open row holds
  an outlined "Project settings", named "Project settings for <folder>", between the saved default and "Choose for this
  session", for the stand-in project, for `client`, whose row first says "Saved default unavailable: this project is
  enrolled in a Home, which runs its coordinator", and for a project the panel could not read. Capture the enrolled row
  as `<slice>-board-project-settings`. Press it: Settings opens on that project's scope with its Close named "Close
  settings and return to the Board". Press that Close: that Board shows again with the controls open and "Project
  settings" focused. Do the same with Esc, and by keyboard alone, from each project's Board: Tab to "Project settings",
  Enter, change one setting of the enrolled project and save or propose it as [settings.md](settings.md) drives, Esc,
  and see focus back on "Project settings". Capture the return as `<slice>-board-return`. Esc with a seat or the add-ons
  editor open collapses that first, and Settings opened from its header button or the Inbox keeps the Close named "Close
  overlay" and closes. A row with no button, a Close that leaves the Board closed or its controls shut, and a focus that
  lands elsewhere or out of sight fail the proof.
- Return: press the x at the header's right end, the Close named "Close overlay". The overlay closes and the Inbox shows.

## The combined scene, with read-only stand-in boards

The combined scene shows the project dropdown, the search box, the proposal, the Needs you entries, the blocker box,
the Merged column and the long name on one Board, with no live write. The private Herdr reads two stand-in boards in place of the live board, each one
`scripts/owner-queue.mjs` that prints one fixed queue document and refuses every write. The recipes are written into the
drive's private run folder `$R` and deleted at Cleanup; they are never committed code. A stand-in that drifts from the
queue document fails loudly as "the queue reader failed: its output is not a queue document".

Recipe A, for the Board shown, is `$R/standin-a-long-project-name-for-the-header/scripts/owner-queue.mjs`. Each raw
column numbers its cards from 1 in list order, every card has `showFirst`, and 901 and 902 carry `waitsOn`:

```js
// Stand-in queue reader A for the private drive: prints one fixed read and refuses every write.
if (process.argv.length > 2) { process.stderr.write('stand-in: refuses every write\n'); process.exit(1); }
const version = (n) => n.toString(16).padStart(64, '0');
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const card = (n, title, column, order, extra = {}) => ({ card: n, title, column, order, blockers: [], showFirst: false, version: version(n), ...extra });
const scope = 'Pass one terminal snapshot through refresh instead of reading the terminals three times per overlay render, so a refresh costs one poll and the overlay never draws from two different reads.\n\n- One terminals() call per refresh.\n- The queue tests pass.\n- The overlay draws once.\n- No new setting.';
process.stdout.write(JSON.stringify({
  format: 1, release: null, host: 'stand-in', readAt: ago(0), fetchedAt: null,
  sources: [{ name: 'board', ok: true }],
  items: [
    { card: 901, title: 'Stand-in merge', category: 'merge', decisionCard: 'Stand-in decision card.', visual: 'none', version: version(901) },
    { card: 902, title: 'Stand-in question', category: 'question', question: 'Which theme first?', version: version(902) },
    { card: 903, title: 'Stand-in failed run', category: 'failure', reason: 'Stand-in failure.', version: version(903) },
    { card: 904, title: 'Stand-in usage limit', category: 'usage-limit', reason: 'Stand-in limit.', version: version(904) },
    { card: 905, title: 'Proposed: Stand-in suggestion', category: 'suggested', reason: 'Found during a stand-in review.', scope, version: version(905) },
  ],
  digest: [1, 2, 3, 4].map((n) => ({ sha: String(n).repeat(40), subject: `Stand-in merge ${n} (#${920 + n})`, at: ago(n * 30) })),
  board: { moves: true, places: true, cards: [
    card(901, 'Stand-in merge', 'Awaiting push', 1, { waitsOn: 'merge' }),
    card(902, 'Stand-in question', 'In progress', 1, { waitsOn: 'question' }),
    card(903, 'Stand-in failed run', 'In progress', 2),
    card(904, 'Stand-in usage limit', 'In progress', 3),
    card(905, 'Proposed: Stand-in suggestion', 'Backlog', 1),
    card(906, 'Stand-in blocked first', 'Ready', 1, { blockers: [908], showFirst: true }),
    card(907, 'Stand-in second', 'Ready', 2),
    card(908, 'Stand-in in review', 'In review', 1),
    card(909, 'Stand-in backlog card', 'Backlog', 2),
  ] },
}));
```

Recipe B, for the dropdown's second project, is `$R/standin-b/scripts/owner-queue.mjs`. Its Backlog holds proposal 915
followed by cards 1002 through 1052. It has no merges.

```js
// Stand-in queue reader B for the private drive: prints one fixed read and refuses every write.
if (process.argv.length > 2) { process.stderr.write('stand-in: refuses every write\n'); process.exit(1); }
const version = (n) => n.toString(16).padStart(64, '0');
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const card = (n, title, column, order, extra = {}) => ({ card: n, title, column, order, blockers: [], showFirst: false, version: version(n), ...extra });
const scope = 'Pass one terminal snapshot through refresh instead of reading the terminals three times per overlay render, so a refresh costs one poll and the overlay never draws from two different reads.\n\n- One terminals() call per refresh.\n- The queue tests pass.\n- The overlay draws once.\n- No new setting.';
process.stdout.write(JSON.stringify({
  format: 1, release: null, host: 'stand-in', readAt: ago(0), fetchedAt: null,
  sources: [{ name: 'board', ok: true }],
  items: [
    { card: 911, title: 'Stand-in merge', category: 'merge', decisionCard: 'Stand-in decision card.', visual: 'none', version: version(911) },
    { card: 912, title: 'Stand-in question', category: 'question', question: 'Which theme first?', version: version(912) },
    { card: 913, title: 'Stand-in failed run', category: 'failure', reason: 'Stand-in failure.', version: version(913) },
    { card: 914, title: 'Stand-in usage limit', category: 'usage-limit', reason: 'Stand-in limit.', version: version(914) },
    { card: 915, title: 'Proposed: Stand-in suggestion', category: 'suggested', reason: 'Found during a stand-in review.', scope, version: version(915) },
  ],
  digest: [],
  board: { moves: true, places: true, cards: [
    card(911, 'Stand-in merge', 'Awaiting push', 1, { waitsOn: 'merge' }),
    card(912, 'Stand-in question', 'In progress', 1, { waitsOn: 'question' }),
    card(913, 'Stand-in failed run', 'In progress', 2),
    card(914, 'Stand-in usage limit', 'In progress', 3),
    card(915, 'Proposed: Stand-in suggestion', 'Backlog', 1),
    ...Array.from({ length: 50 }, (_, i) => card(1002 + i, `Ticket ${i + 2}`, 'Backlog', i + 2)),
    card(1052, 'Lighthouse', 'Backlog', 52),
  ] },
}));
```

In both temporary stand-ins, replace `release: null` with `release: "<tag>"` using the installed release tag from
Launch step 8. Leaving it null adds a second machine warning.
Enrol both folders in the private window with `node scripts/fabraik.mjs herdr <tag> --repository
$R/standin-a-long-project-name-for-the-header --repository $R/standin-b`, then copy the panel per
[SKILL.md](../SKILL.md) Launch step 8. Where the launch also enrols the worktree's repository, the dropdown lists it
too, and the observed list is recorded.

Expected omissions: "files differ from release <tag>" holds throughout. The Decisions button shows no count,
the header reads "waiting not read", the dropdown reads "not read" in place of each project's count, and Needs you shows
"Not every card was read, so more may be waiting on you". A populated count in any of them fails the proof.

On A's Board, opened from its Floor row, in each of Graphite, Ink and Paper, the scene shows:

- The slim row: the dropdown, reading A's folder name and "(not read)" or cut short, the Coordinator words, the search
  box and the controls button.
- On the same screen:
  - Proposal 905, dashed.
  - Needs you 901, with Review merge.
  - Needs you 905, with its excerpt of three single lines, the long first one clipped with "…" and the third ending "…",
    and "Full scope".
  - Ready 906: badge 1, Next, and the box naming "#908" with its second line.
  - Ready 907, with "Backlog" then "Move up".
  - In review 908, with its note.
- The Merged column collapsed: "4 new", three New entries and "Show all 4 merges".
- The long name stands in the dropdown, whole or cut short.

Steps, each capture through `node scripts/run-log.mjs`:

1. In each theme, capture the scene, then:
   - Floor: the header, the 901 tile lit green, the 902 tile purple and the merged tiles' green rule.
   - Press a Needs you title, a Board card title and a merged entry in turn. Each opens its corresponding
     [shared sheet](../../../../docs/DESIGN-SYSTEM-VIEWS.md#shared-side-sheet) with real facts and evidence. Scroll each
     sheet with actions and check that its footer stays visible. Dismiss each and check that focus returns to its opener.
     Exercise Escape, Close and a press outside across the openings; dismissal slides out with inert controls. Reopen
     during exit and check the transition reverses without losing the new content or focus.
   - Press 901's title, then "Open full proof in Decisions" in the sheet's footer: Decisions shows a `surface` rail,
     `raised` rows with rules, 901 selected, and the Merged today bar with its green dots.
2. In Graphite only:
   - Check that the dropdown lists both stand-in folders and pick B. Backlog counts 52. Scroll past proposal 915
     to Ticket 25 and capture the full-width "Show more (27 remaining)" button immediately below it.
   - Search for `Lighthouse` and then `#1051`. Each search shows the one matching card, "1 of 52" and 55 cards hidden
     by the filter. Search for `Ticket` and check all 50 matches, "50 of 52" and 6 cards hidden. No search shows
     Show more. Clear restores the first 25 cards.
   - Return Backlog to the top with proposal 915 visible. Use only Tab to reach Show more. Check that the button
     scrolls into view with its focus outline before pressing Enter. Capture the visible focus outline on Ticket 26.
     Open its sheet, check that Move to Ready is available, and press Esc. Scroll to Ticket 50 and check
     "Show more (2 remaining)" below it.
     Search for `Lighthouse` and press Clear. The same 50 cards and button return.
   - Press the button with the pointer. Capture focus on Ticket 51, with Lighthouse last and no Show more.
     Backlog counts 52 throughout the unfiltered views. Pick A again.
   - Type `907` in the search box: only Ready 907 stays, the other columns read "No card here matches", the counts read
     "<shown> of <all>" and a line says how many cards are hidden. Press "Clear".
   - Press 901's title: its sheet's "Test results" reads "Test receipts not read: the saved queue does not name its
     version". Press 902's: it reads "Screenshots and test results show once this job's proof is ready." Press Esc after
     each.
   - Press 907's title: the footer holds "Backlog", "Move up" and the Show me first switch. Press "Move up": the sheet
     shows the refusal "stand-in: refuses every write". Press Esc.
   - Press "Full scope" on 905: the sheet shows the whole scope. Press Esc.
   - Press Review merge on 901, then Esc.
   - Press Accept on 905: it shows the refusal "stand-in: refuses every write".
   - Press "Show all 4 merges": the fourth entry and "Show fewer" appear. Press it again.
3. In Moss, run `herdr-app do app.theme --name moss` and capture the Board once: it shows the fallback with green merges.
   Set the starting theme back afterwards.
4. Last, in Paper, press "Mark seen" on one merge: it shows "merged at hh:mm" and a muted title. This
   writes only the private seen store, which Cleanup removes with the run folder.
5. In Graphite, Tab to the project dropdown, the search box, "Full scope", Move to Ready on 909, "Move up" on 907 and
   the switch on 907. Each shows the
   `foreground` outline and acts on Enter or Space, a write meeting the stand-in's refusal, and each sheet returns focus
   to its opener. A name or pressed state the drive cannot read is recorded as Untested.
6. In all three themes, audit per `.agents/skills/resume/references/visual.md` "Driving visual work and the accessibility
   audit":
   - WCAG 2.1 AA contrast for each shaded text, chip, the excerpt, the proposal line and the blocker box.
   - Non-text contrast (3:1) of the switch's track, knob and focus outline, in both states.
   - 24 by 24 targets for the dropdown, the suggestion title, "Full scope", "Move up", "Backlog", "Mark seen", Show all,
     Clear, Refresh, Close and the switch.
   - A text shade under 4.5:1 returns to the planner with the measured pair. A switch-state failure under the mockup
     colours goes to the owner, because fixing it changes a mockup colour.
7. The private launch has no native agent, so the Inbox draws no ask ([inbox.md](inbox.md)). Its populated view and live
   contrast are recorded as Untested.

The drive stops if either stand-in is unread, a write reaches anything but a stand-in, or a live contrast fails.

## Gotchas

- Move to Ready, Back to Backlog, Move up, on a card or in its sheet, a drag between columns and the Show me first switch
  write to the live board. They are unverified against it: the run cannot safely write to live data. Against the stand-in boards a write
  meets the stand-in's refusal and changes nothing. The Show me first scene of [decisions.md](decisions.md) is the
  exception: its stand-in records the switch's write in the run folder.
- The "Open Claude Code once", "Open Codex once" and "Open Antigravity once" controls start a coordinator session. Do
  not press them.
- A press that starts on a card and moves begins a drag. Press and release at the same position.
- The Merged column's note "Not every hidden merge has been checked, ..." is the panel's own caution about collapsed
  merges, not a problem line.
