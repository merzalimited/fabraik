// The Fabraik queue panel. Its inbox draws blocked sessions and working Codex and Antigravity sessions with verified pending questions
// and the saved queue's open weekly retros under Needs you, and other working sessions under Running, a job there with its card,
// the furthest of its four steps and how long it has run, read from its terminal's labels and the saved queue. Open selects the session's space, tab and pane. The asks
// the owner has handled collapse into one Handled today line below Running, which counts them and opens to their rows; a
// row whose press was refused stays drawn while the line is closed. The inbox
// reads `queue.mjs menus` with Herdr's terminal list at start-up, when ask files change and when a session enters or leaves
// an answerable state; where the lead file names worker machines it also reads their jobs' asks (`queue.mjs remote-menus`), as the
// Inbox opens, when a session, a machine or that list changes, at a press of Refresh, after an answer sent to one and when `queue.mjs remote-wait`,
// which waits for a worker's asks to change, names it; it reads the tracker (`queue.mjs refresh`) once for each answerable deliver or marker question
// that arrives or waits as it opens, and at a press of its Refresh control or a card's Retry. Such a card says it is reading
// until that read ends, then draws the saved queue's decision card, or names why it cannot beside Retry and the control
// that opens Decisions to read it. A deliver menu offers its yes only where the card drawn is of the version its job asked
// about. `queue.mjs` beside this file builds that saved queue, which the inbox and the views draw. Nothing here reads the
// tracker on a timer: each overlay view runs `queue.mjs refresh` as it opens, unless it draws a clean read begun under 30
// seconds ago, and at each press of its Refresh control (and where a sheet opens or an answer lands), one more queued
// behind a running one, with the herdr-core terminal list it reads as each refresh begins; ages are
// clock times, which stay true with no timer. The inbox, the Floor and the Board each redraw on a minute timer while the
// window shows, for how long each job has run, which reads nothing. While a worker or the list of workers is not read, or after a failed wait, the inbox tries again
// after a minute, and with no worker it has no such timer. Each second, shown or hidden, the inbox also looks for a request of the Queue companion in
// `fabraik-companion/request.json` and answers each once, in `answer-<value>.json` beside it, a long answer in numbered pieces first, with the waiting items it draws, which starts no
// read of the queue; the only other timer watches for the Lightbox to close, and ends with it. Its Clear runs `queue.mjs clear-digest`, and the owner's answers run
// `queue.mjs act` with the
// item's key, action and version (and an answer's text), a waiting menu's `queue.mjs answer-menu`, or `queue.mjs remote-answer` for a worker's, and Undo on a put-aside, accepted or rejected card's receipt runs `queue.mjs undo` with the record `act` printed. Each merge
// a view draws is a button that opens its merge's sheet, which shows at once the report `queue.mjs report`
// kept in `fabraik-queue/reports/`, in the file its sha and a digest of its repository name, else runs `queue.mjs report` with `<repository>@<sha>`, or joins that run
// where one is already going; the Board also reads its merges' reports that way in the background after each queue
// read. A copy opened with the props `{ view: "decisions" }` draws the
// saved queue as the Decisions view: a rail beside the selected card drawn whole, its text above its pinned answers and, in a
// column of its own, the Proof Viewer: its screenshots, its before and after pairs, its test log and its diff. The last two run
// `queue.mjs proof` with the card's key, head and write-up identity, once as either is first opened, and are kept in memory
// only, for the version drawn. An `item` prop names the card it opens at. The rail lists the waiting cards, all
// or one project's, in two sections by repository, Holding up work and When you can, then the cards another computer holds,
// or, under Handled today, the receipts of the day; above both stand the answers that did not reach a Coordinator, whose Open
// Coordinator runs `queue.mjs open-coordinator` with the project alone, and the releases that did not finish. Under the
// columns stands the Merged today bar: today's merges as the header counts them, or why they cannot be counted. A Show me first
// card's release runs `queue.mjs show-first` off with the head, the write-up and the question drawn; its Request changes
// answers its job's marker question and its Put aside runs nothing. Its card and an Inbox card link their open pull requests. j and k move the selection. A merge whose job asks an
// open question about it is that question's one card, and is put aside with it. The handled cards and those failures are kept in Herdr's shared state.
// The Board's Coordinator controls run `queue.mjs open-coordinator` with the registered project and runtime. Each card leads its title with the agent its card's claim names,
// or "Agent unknown". A card the view
// cannot read is a problem line in its place. One opened with `{ view: "floor" }`
// draws it as the Floor: a grid of every project's open cards, a row per project and a column per stage, whose card
// tiles are buttons that open the card's side sheet, which reads the card's current state as it opens, shows its detail and answers from the latest read
// and, for a waiting merge, the test receipts `queue.mjs proof` reads once as it opens and a control that opens Decisions at that card,
// with an Open tab control on a Building card whose job runs on this computer, Open job tab in its sheet, and an Open coordinator one on a project whose Coordinator runs. One opened with
// `{ view: "board", repository }` draws that project's board as the Board: a row with the project dropdown, which opens another project's Board, its Coordinator,
// a search box, which draws only the cards and merges whose number, title or agent holds its text, Open coordinator where one runs and a button
// that opens the Coordinator controls, among them Project settings, which opens Settings on that project and which Close and
// Esc there return from, and five columns, Needs you, Backlog, Ready to build, In progress and Merged (24h),
// whose cards open the same side sheet, an In progress one with its job's step, how long it has run and an Open tab control, and, on a GitHub board, carry the moves Move to Ready, Back to Backlog and Move
// up, which run `queue.mjs move` with the card's key, the move and the version drawn, as those moves in the card's Board sheet do and as dragging the card between Backlog and Ready to build or to a place within it does while nothing is searched for, adding the place, and on a Ready to build or In progress
// card, and in that card's Board sheet, a Show me first switch, which runs `queue.mjs show-first` with the card's key and
// the state pressed, and for off the terminal list, and shows what off did to its job's marker question; a Needs you suggestion carries Reject, and Accept beside its scope excerpt, which run
// `queue.mjs act` drop or keep with the item's key and the version drawn. One opened with `{ view: "lightbox", shots, at }` is the
// Lightbox, the dialog a press on any screenshot opens: the screenshots of one card or report, one at a time, fitted or at their own size, stepped
// by its arrows and, but from a picture at its own size, which they scroll, the left and right keys. It reads nothing, checks each path again, keeps Tab and Shift+Tab on its own controls, and
// Esc closes it alone. One opened with `{ view: "settings" }` draws the
// Settings view: it runs `queue.mjs settings-read` as it opens and at each Refresh, and shows the machine's concurrency cap,
// which Enter saves through `queue.mjs settings-cap`, and the enrolled projects, whose Open settings control switches the
// scope to that project. A Home-governed scope names the Home where settings are managed. An installed project's scope
// edits its seats across its runtimes, and its Save sends every staged seat of the
// project in one `queue.mjs settings-save`, then reads again, and stages its Fresh jobs, Review routes and Owner gates, which go to main
// through `settings-save` where the reader's tier allows and otherwise by pull request through `settings-pull`; a tightening
// saved is undone by pull request through `settings-undo`, and `settings-pulls` reads the project's settings pull requests as
// its scope is first shown, at each Refresh and after one is opened. Opened with a `repository` too, it starts on that
// project's scope. The inbox's Decisions, Floor, Board and Settings controls, a retro card's Open in Decisions, the Board's project dropdown and the Floor's Open board
// control on a project open their view over the window in Herdr's one window overlay keyed `fabraik-queue-view`, which a
// later press replaces in place. Inbox Open selects the agent's space, tab and pane. The Board's runtime controls
// leave a new or stopped Coordinator's tab handling to the project's locked opener. A view's top bar counts what waits,
// what runs and what merged today, and shows when it read, with Refresh and Close. Esc in a view ends a drag, else closes
// its open sheet, else closes the overlay, as its Close control does; in the inbox it hides the panel, as the panel's close control does. Ctrl+Shift+V and Shift+Insert paste the clipboard text into the focused answer or search box.
// @ts-expect-error Herdr supplies this module at panel load and ships no type declarations
import { View, div, image, svg } from "gpui-kit";
// @ts-expect-error Herdr supplies this module at panel load and ships no type declarations
import { v_flex, h_flex, ScrollHandle, TextView, Button, Toggle, Select, Popup, InputState, Input, Progress, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "gpui-base";
// @ts-expect-error Herdr supplies this module at panel load and ships no type declarations
import { exec, appHome, checking, readTextFile, writeTextFile, terminals, knownAgents, agents, panes, spaces, machines, setAgentOrder, run, watchFolder, theme, themes, props, shared, setShared, openOverlay, closeOverlay, settings, window as appWindow } from "herdr";

// Herdr's longest exec: queue.mjs gives each repository's reader up to 120 s, all at once, and ends a `remote-wait` itself
// after 540 s.
const EXEC_OPTIONS = { timeout: 600000 };
// How long the inbox leaves a worker it could not read whole, an unread list of workers or a failed wait before it tries again.
const REMOTE_RETRY_MS = 60000;
// How often the inbox looks for a request of the Queue companion, and the one shape of value it answers: the value names a file.
const REQUEST_MS = 1000;
const REQUEST_VALUE = /^[0-9a-f]{32}$/;
// The most characters of an answer that one file holds. Herdr refuses a file over 1 MiB, and a character takes up to 3 bytes.
const ANSWER_LENGTH = 262144;
const PROOF_UNCONFIRMED = "Herdr has not confirmed that this question still waits.";
const PROOF_UNREAD = "The saved proof for this question could not be read.";
// Each live copy of the inbox, which share this module. Two can hold different marks and answers, so the companion is given neither's list.
const liveInboxes = new Set();
// GPUI gives an image whose width is a share, such as w_full, its picture's own pixel height, leaving bands above and
// below a wide screenshot; a width in pixels gives it the height its proportions give. A taller one in the Inbox, the side
// sheet or a merge report is held to this.
const SHOT_MAX_HEIGHT = 360;
// The one shape of path `queue.mjs` stores a screenshot under, relative to Herdr's folder. A saved path is untrusted, so
// nothing else is ever drawn.
const STORED_SHOT = /^fabraik-queue\/shots\/[0-9a-f]{64}\.(?:png|jpe?g|gif|webp)$/;
const SHOT_REFUSED = "This screenshot cannot be shown";
// The shared key under which a closing Lightbox marks its own overlay, which the copy that opened it watches.
const shotClosedKey = (overlay) => `fabraik-queue.lightbox-closed.${overlay}`;
const SHOT_WATCH_MS = 150;
const CACHE_FORMAT = 2;
const MAX_ANSWER = 500;
// The kit takes an alpha as a last hex pair: 26 is 15 %, a chip's tint on Herdr's own colours.
const CHIP_ALPHA = "26";
// 00 is fully clear: a ghost control's outline at rest.
const GHOST_ALPHA = "00";
const TIER_1 = ["merge", "question", "usage-limit"];
const TIER_2 = ["suggested", "failure"];
const TIERS = [...TIER_1, ...TIER_2];
// The categories that wait on the owner: each is counted and drawn as a card.
const WAITING = [...TIERS, "menu"];
const CATEGORIES = [...WAITING, "problem", "digest"];
const LABELS = {
  merge: "Merge awaiting your yes",
  question: "Blocking question",
  "usage-limit": "Stopped at a usage limit",
  suggested: "Suggested card",
  failure: "Run failed",
  menu: "Waiting at a menu",
};
// A weekly retro is a suggested item carrying its card drafts, and is named as its own kind.
const isRetro = (item) => item.proposals !== undefined;
const kindLabel = (item) => (isRetro(item) ? "Weekly retro" : isDeliver(item) ? DELIVER_CHIP : LABELS[item.category]);
// A kind chip and a Floor tile take the same role for their kind.
const KIND_ROLES = {
  merge: "done",
  question: "ansi5",
  failure: "blocked",
  menu: "blocked",
  "usage-limit": "working",
  suggested: "accent",
};
// The Decisions rail's sections: the cards that hold up work and those that wait until the owner can.
const HOLDING = "Holding up work";
const WHEN_YOU_CAN = "When you can";
const railSections = (items) => [
  [HOLDING, items.filter((item) => TIER_1.includes(item.category) || item.category === "menu")],
  [WHEN_YOU_CAN, items.filter((item) => TIER_2.includes(item.category))],
];
// A section's cards by repository, the repositories in order of first appearance.
const byRepository = (items) => [...new Set(items.map((item) => item.repository))]
  .map((repository) => items.filter((item) => item.repository === repository));
// What sets a part of the rail apart from the one before, over the 8 between rows: 12 before a group, and a line with 12 on
// either side before another repository or list.
const railGroup = (el) => el.mt(4);
const railRule = (t) => (el) => railGroup(el).pt(12).border_t(1).border_color(t.border);
// The rail's cards in drawn order, its sections one after the other.
const railOrder = (items) => railSections(items).flatMap(([, group]) => byRepository(group).flat());
// Whether another computer holds the card, which the queue says only of a merge or a question. One whose computer has no
// name the panel can draw still waits.
const PARKED_KINDS = ["merge", "question"];
const isParked = (item) => PARKED_KINDS.includes(item.category) && isMachineName(item.elsewhere);
const SEND_LABEL = "Send answer";
// Waiting menus and native questions are queue.mjs `menu` items. The Claude deliver, marker, permission and plan labels
// repeat scripts/lib/owner-menu.mjs, which this panel cannot import.
const DELIVER_APPROVE = "Yes, deliver";
const MARKER_REMOVED = "I removed the marker";
const DELIVER_CHIP = "Awaiting your yes";
const MENU_LABELS = { permission: ["Allow once", "Deny"], plan: ["Approve plan", "Keep planning"] };
// The approving choices of a deferral, testing-gaps or settings question repeat queue.mjs's APPROVAL_LABELS. The queue's `approvals`
// says which of them it can record.
const ACCEPT_GAPS = "Merge and accept these testing gaps";
const APPROVAL_CHOICES = ["Merge and defer these findings", ACCEPT_GAPS, "Approve this settings change"];
const APPROVING = [DELIVER_APPROVE, "Allow once", "Approve plan", ...APPROVAL_CHOICES];
const CANNOT_RECORD = "This approval cannot be recorded: ";
const NO_VERDICT = "the queue did not say whether it can record this approval";
const MENU_PLACEHOLDER = "Or type your own answer";
const MENU_SEND_ALL = "Send answers";
const MENU_SEVERAL = "You may pick more than one";
const MENU_NOT_WHOLE = "The panel does not show this call whole, so it cannot allow it: deny it here, or answer in the job's tab";
const MERGE_AT_MENU = "Answer this card at its waiting menu, where the job waits for your answer";
// The Board sheet's line on an In review merge with no waiting menu: it waits on Show me first, whose switch is beside it.
const SHOW_FIRST_AT_BOARD = "Turn Show me first off on the Board to let its job finish its merge.";
// The Decisions footer of a Show me first card: its two named controls, and why one is off. A marker question asked with
// others is released on the Board, since a release answers that question alone.
const RELEASE_LABEL = "Approve & release Show me first";
const CHANGES_LABEL = "Request changes";
const NOTE_LABEL = "Note for the job";
const NOTE_PLACEHOLDER = "Say what should change";
const NOTE_MISSING = "Request changes needs a note";
const NO_NOTE_LINE = "No question of this job waits for a note. Write it in the job's tab.";
const RELEASE_AT_BOARD = "Release Show me first on the Board";
const RELEASE_OLD_READER = "This project's queue reader predates releasing from Decisions. Use Show me first on the Board.";
// What a review question says of the version its job asked about: why its saved decision card is not drawn, that a card
// drawn under it cannot be matched to it as the job recorded none, and what the Proof Viewer says where no card is drawn.
const MENU_OTHER_VERSION = "The saved decision card is not the version the job asked about";
const MENU_VERSION_UNREAD = "The job could not read the version it asked about";
const MENU_VERSION_MALFORMED = "its recorded version is malformed";
const MENU_UNNAMED_VERSION = "The saved decision card does not name its version";
const MENU_NO_VERSION = "The job recorded no version with this question";
const MENU_NO_PROOF = "No proof is shown for the version the job asked about";
// The inbox's control beside a deliver menu that offers no yes, or a marker question whose card is not shown or lacks
// proof: Decisions reads the card's current version.
const READ_IN_DECISIONS = "Read it in Decisions";
const CARD_NOT_READ = "Decision card not read";
// A waiting menu whose ask could not read its job's repository is grouped in the Decisions view under this heading.
const PROJECT_UNREAD = "Project not read";
const NEXT_READ = "; the queue confirms on its next read";
const RECEIPTS = {
  dismissed: "Dismissed",
  aside: "Put aside for now",
  park: `Put aside${NEXT_READ}`,
  answer: `Answer recorded on the card${NEXT_READ}`,
  relay: "Sent to your coordinator chat",
  keep: `Accepted${NEXT_READ}`,
  drop: `Rejected${NEXT_READ}`,
  close: `Closed${NEXT_READ}`,
};
const PLAIN_NOTE = "Shown as written, without formatting or links.";
// The line under a merge's answer box, and the line of a merge whose waiting version the panel cannot read.
const CARRY_LINE = "Your coordinator chat gets this answer and carries it to the job.";
const UNREAD_VERSION_LINE = "The panel cannot read this card's waiting version, so answer in your coordinator chat.";
const HELD_UNREAD_LINE = "Answer this question in chat. The holding computer could not be read.";
// The saved queue is a file anyone can leave malformed, so only a name of one unbroken word is drawn as a computer's.
const isMachineName = (machine) => typeof machine === "string" && /^\S+$/.test(machine);
const heldLine = (machine) => (isMachineName(machine)
  ? `This question is waiting on ${machine}. Answer it in chat.` : HELD_UNREAD_LINE);
const NO_UNDO_COORDINATOR = "No Undo: your coordinator may already have read this answer, so correct it in chat";
// The written actions `queue.mjs undo` takes back; an answer has none.
const UNDOABLE = ["park", "keep", "drop"];
const NO_SCOPE_LINE = "Accept needs its What to build and acceptance criteria: answer it in chat";
const REPLACED_LINE = "This question changed; your draft was cleared.";
// The tab of a project's Herdr space its Coordinator runs in, and the state word of the line for each status Herdr gives
// its pane, after the muted label "Coordinator", with the role the Board header's pill draws it in; null is an agent that
// reports none yet.
const COORDINATOR_TAB = "Coordinator";
const COORDINATOR_OPEN = "Coordinator is already open.";
const COORDINATOR_RUNTIMES = new Map([["claude", "Claude Code"], ["codex", "Codex"], ["antigravity", "Antigravity"]]);
const coordinatorUnread = (cause) => `Coordinator state unread: ${cause}`;
const COORDINATOR_LINES = new Map([
  ["working", { word: "working", role: "working" }], ["blocked", { word: "waiting on you", role: "blocked", blocked: true }],
  ["done", { word: "done", role: "done" }], ["idle", { word: "idle", role: "idle" }], [null, { word: "starting", role: "idle" }],
]);
const PANEL_MOD = "fabraik-queue";
const VIEW_CLOSE_ID = "fabraik-queue-view-close";
const VIEW_REFRESH_ID = "fabraik-queue-view-refresh";
const VIEW_TAB_ID = "fabraik-queue-view-tab-";
const REFRESH = `mods/${PANEL_MOD}/refresh.svg`;
const VIEW_ICONS = { decisions: `mods/${PANEL_MOD}/inbox.svg`, floor: "mods/workspace-chrome/layers.svg",
  board: "mods/workspace-chrome/panel-left.svg", settings: "mods/workspace-chrome/settings.svg" };
const LIGHTBOX_ID = "fabraik-queue-lightbox-";
const LIGHTBOX_CONTEXT = "FabraikQueueLightbox";
const LIGHTBOX_NEXT = `${LIGHTBOX_ID}next`;
const LIGHTBOX_PREV = `${LIGHTBOX_ID}prev`;
const FLOOR_ID = "fabraik-queue-floor-";
const SHEET_ID = `${FLOOR_ID}sheet`;
const SHEET_CLOSE_ID = `${FLOOR_ID}sheet-close`;
const SHEET_BODY_ID = `${FLOOR_ID}sheet-body`;
const SHEET_PANEL_ID = `${FLOOR_ID}sheet-panel`;
const SHEET_END_ID = `${FLOOR_ID}sheet-end`;
const SHEET_SHOTS_ID = `${FLOOR_ID}sheet-shots`;
const SHEET_TRY_ID = `${FLOOR_ID}sheet-try-again`;
const SHEET_SEEN_ID = `${FLOOR_ID}sheet-seen`;
const SHEET_PULL_ID = `${FLOOR_ID}sheet-pull`;
const SHEET_SHOW_FIRST_ID = `${FLOOR_ID}sheet-show-first`;
const SHEET_MOVE_ID = `${FLOOR_ID}sheet-move-`;
const SHEET_JOB_TAB_ID = `${FLOOR_ID}sheet-job-tab`;
const SHEET_PROOF_ID = `${FLOOR_ID}sheet-proof`;
const SHEET_PROOF_TRY_ID = `${FLOOR_ID}sheet-proof-try-again`;
const DIGEST_ID = "fabraik-queue-digest-";
// The Merged today bar: a chip's width, the gap between chips, the room kept for the count of those that do not fit, and
// the pull request number ending a merge's subject.
const MERGE_CHIP_WIDTH = 200;
const MERGE_CHIP_GAP = 6;
const MERGE_COUNT_WIDTH = 32;
const MERGE_NUMBER = /\s*\(#(\d+)\)$/;
const SHEET_CONTEXT = "FabraikQueueSheet";
const SHEET_NEXT = "fabraik-queue-sheet-next";
const SHEET_PREV = "fabraik-queue-sheet-prev";
const SETTINGS_CONTEXT = "FabraikQueueSettings";
const SETTINGS_NEXT = "fabraik-queue-settings-next";
const SETTINGS_PREV = "fabraik-queue-settings-prev";
const SETTINGS_VIEW_ID = "fabraik-queue-settings-view";
const SETTINGS_END_ID = "fabraik-queue-settings-end";
const DECISIONS_CONTEXT = "FabraikQueueDecisions";
const DECISIONS_NEXT = "fabraik-queue-decisions-next";
const DECISIONS_PREV = "fabraik-queue-decisions-prev";
const DECISIONS_ID = "fabraik-queue-decisions";
const DECISIONS_END_ID = "fabraik-queue-decisions-end";
// Dispatched after Tab or Shift+Tab in Settings, Decisions or the Lightbox: in Settings the row of the scroll area that
// holds the keyboard handles it and scrolls itself into view, as Herdr's scroll does not follow the keyboard.
const REVEAL = "fabraik-queue-reveal";
const PANEL_CONTEXT = "FabraikQueuePanel";
const PASTE = "fabraik-queue-paste";
// A merge report's chips by outcome, and the sentences of why it did not wait that hold whatever its level and screen.
const REPORT_CHIPS = {
  nothing: "Merged, nothing needed you",
  waited: "Merged after it waited for you",
  disagrees: "Merged, but its record does not add up",
};
const REPORT_OUTCOMES = {
  nothing: "Nothing needed you",
  waited: "Waited for you",
  disagrees: "Not known",
  unread: "Not read",
};
const REPORT_WHEN_NEEDED = "This project merges finished work on its evidence unless something needs you.";
const REPORT_ON_SCREEN = "This project merges finished work on its evidence unless it changes what you see.";
const REPORT_NOTHING_NEEDED = [
  "Its checks passed with nothing failed or untested, and its review settled every finding.",
  "It finished everything its card asked.",
  "It needed no sign-off and is easy to undo.",
  "Its card had no Show me first label when it merged.",
];
const SHEET_WIDTH = 460;
const SHEET_MAX_WIDTH = "92%";
// The sheet's slide in: its length, and the wait that lets the off-edge draw paint first, two frames at 60 Hz.
const SLIDE_MS = 150;
const SLIDE_WAIT_MS = 32;
// a6 is 65 %, the shade over the Floor or the Board behind the sheet.
const SHADE_ALPHA = "a6";
// The Floor's stages, each headed by a rule and its count in the stage's role.
const STAGES = [
  { id: "suggested", label: "Suggested", role: "accent" },
  { id: "ready", label: "Ready to build", role: "ansi5" },
  { id: "building", label: "Building", role: "working" },
  { id: "awaiting", label: "Awaiting your yes", role: "done" },
  { id: "merged", label: "Merged today", role: "done" },
];
const COLUMN_STAGES = new Map([["Ready", "ready"], ["In progress", "building"], ["In review", "building"], ["Awaiting push", "awaiting"]]);
const PROPOSED = "Proposed: ";
// The kinds that light a Floor tile.
const LIT_KINDS = [...TIER_1, "suggested", "failure"];
const PROJECT_WIDTH = 205;
const UNREADABLE_ENTRY = "Board unreadable: its board entry is not one this view can read";
const ORDER_MALFORMED = "the cache's build order is malformed";
// What stands for the saved queue while it loads and where none is saved.
const QUEUE_PENDING = { loading: "Reading the queue", absent: "No queue read yet" };
// A card's version as queue.mjs writes it.
const CARD_VERSION = /^[0-9a-f]{64}$/;
const BOARD_ID = "fabraik-queue-board-";
const NEEDS_INCOMPLETE = "Not every card was read, so more may be waiting on you";
const PROBLEMS_UNREADABLE = "Project problems unreadable: the queue entry is not a list";
const NO_BOARD = "No board read for this project";
const NO_JOB_TAB = "No open tab of this job was found";
// The kinds of stopped job `queue.mjs menus` prints as items.
const STOPPED_KINDS = ["unknown", "report", "parked"];
const HOME_UNREAD = "This project's Home could not be read";
// A saved list of problem lines: an absent list is none; a present one that is not a list is a line saying so.
const listedProblems = (list) => (list === undefined ? [] : Array.isArray(list) ? list : [PROBLEMS_UNREADABLE]);
// The Merged column collapses to this many of the newest merges, plus any a report says does not add up.
const MERGED_SHOWN = 3;
const MERGED_UNCHECKED = "Not every hidden merge has been checked, so one whose record does not add up may be among them";
const BACKLOG_PAGE_SIZE = 25;
// The Board's columns, each a well under a 2 high rule in its role.
const BOARD_COLUMNS = [
  { id: "needs", label: "Needs you", role: "blocked", empty: "Nothing waiting on you" },
  { id: "backlog", label: "Backlog", role: "idle", note: "Moving a card to Ready approves it to be built.", empty: "Nothing in the backlog" },
  { id: "ready", label: "Ready to build", role: "ansi5", note: "Cards start from the top.", empty: "Nothing ready to build" },
  { id: "progress", label: "In progress", role: "working", empty: "Nothing in progress" },
  { id: "merged", label: "Merged (24h)", role: "done", empty: "Nothing merged in the last day" },
];
const BOARD_PLACES = new Map([[null, "backlog"], ["Backlog", "backlog"], ["Ready", "ready"], ["In progress", "progress"],
  ["In review", "progress"], ["Awaiting push", "progress"]]);
// The line under a proposal's title, and the state of a card of a column In progress gathers: its rule's role and, where its
// step does not say it, its chip's label.
const SUGGESTED_LINE = "Suggested card: accept or reject it in Needs you";
const CARD_STATES = new Map([["In review", { role: "working" }], ["Awaiting push", { role: "done", label: "Awaiting your yes" }]]);
// What a Board column says in place of its cards while a search matches none of them.
const NO_MATCH = "No card here matches";
// 14 is 8 %, the faint tint on Herdr's own colours: the fill of a blocked note and of a column list a dragged card would
// land in.
const FAINT_ALPHA = "14";
// The owner's mockup draws its Graphite, Ink and Paper themes in its own colours, each under its Herdr role name, with
// `ansi2` as its `done` and `dim` as the shade of it that reaches 4.5:1. `shades` is each role's text shade, `chip` and
// `faint` its two tints as alphas.
const TINTED_ROLES = ["blocked", "working", "done", "accent", "idle", "ansi5"];
const everyRole = (alpha) => Object.fromEntries(TINTED_ROLES.map((role) => [role, alpha]));
const MOCKUP_THEMES = {
  graphite: {
    roles: {
      surface: "#1b1d21", canvas: "#14161a", raised: "#22252b", popover: "#262a31", chrome: "#16181c", selected: "#2c313a",
      hover: "#2a2e36", background: "#121417", foreground: "#e6e8ec", muted: "#98a0ad", dim: "#89919e", border: "#313640",
      input: "#3c4350", accent: "#6aa6ff", accent_foreground: "#0d131d", blocked: "#f06a6a", working: "#e6b450", done: "#56c288",
      idle: "#7b8494", ansi5: "#b48ef7", solid: "#e6e8ec", solid_foreground: "#14161a", ansi2: "#56c288",
    },
    shades: { blocked: "#f28181", working: "#e6b450", done: "#56c288", accent: "#6fa9ff", idle: "#9ba2ae", ansi5: "#b995f8" },
    chip: everyRole("29"),
    faint: everyRole("1f"),
  },
  ink: {
    roles: {
      surface: "#151c27", canvas: "#0f151e", raised: "#1c2533", popover: "#212c3c", chrome: "#111722", selected: "#253347",
      hover: "#233043", background: "#0c1118", foreground: "#e7eef8", muted: "#93a6be", dim: "#8393a9", border: "#2a394e",
      input: "#374a64", accent: "#7cc4fa", accent_foreground: "#0c1520", blocked: "#f27474", working: "#f0be67", done: "#58c996",
      idle: "#7c90aa", ansi5: "#c19bf8", solid: "#e7eef8", solid_foreground: "#0f151e", ansi2: "#58c996",
    },
    shades: { blocked: "#f48484", working: "#f0be67", done: "#58c996", accent: "#7cc4fa", idle: "#96a6bb", ansi5: "#c19bf8" },
    chip: everyRole("29"),
    faint: everyRole("1f"),
  },
  paper: {
    roles: {
      surface: "#ffffff", canvas: "#f4f6f9", raised: "#ffffff", popover: "#f8f9fb", chrome: "#eef1f5", selected: "#e5eaf1",
      hover: "#edf0f5", background: "#ffffff", foreground: "#182230", muted: "#556375", dim: "#637284", border: "#d5dce6",
      input: "#bcc6d4", accent: "#1864ab", accent_foreground: "#ffffff", blocked: "#c92a2a", working: "#b4690e", done: "#1f7a4c",
      idle: "#68778a", ansi5: "#7048e8", solid: "#182230", solid_foreground: "#ffffff", ansi2: "#1f7a4c",
    },
    shades: { blocked: "#bc2727", working: "#93560b", done: "#1d7247", accent: "#1864ab", idle: "#596576", ansi5: "#6b41e7" },
    chip: { blocked: "24", accent: "24", done: "24", ansi5: "24", working: "26", idle: "29" },
    faint: { blocked: "1a", accent: "1a", done: "1a", ansi5: "1a", working: "1c", idle: "1f" },
  },
};
// The palette's own key for the mockup theme it draws, which `tint`, `faint` and `ink` read; none on Herdr's colours.
const MOCKUP = Symbol("mockup theme");

// Herdr's presets, or none where it cannot list them, so a failed list never stops a view drawing.
function presetThemes() {
  try {
    return themes();
  } catch {
    return [];
  }
}

// The colours the panel draws: a mockup theme's where Herdr shows its preset of that name unchanged in every role the
// mockup replaces, else Herdr's own with `done` as `ansi2` (green) and `dim` as `muted`.
/** @returns {Record<string, string>} */
function palette(colours, presets) {
  const mockup = Array.isArray(presets) ? Object.entries(MOCKUP_THEMES).find(([name, { roles }]) => presets.some((preset) =>
    preset?.name === name && typeof preset.colors === "object" && preset.colors !== null
    && Object.keys(roles).every((role) => colours[role] === preset.colors[role])))?.[1] : undefined;
  const drawn = mockup === undefined ? { done: colours.ansi2, dim: colours.muted } : mockup.roles;
  // An empty target: Herdr's own object may hold its roles fixed, which a proxy over it could not answer differently.
  return new Proxy({}, { get: (_target, name) => (name === MOCKUP ? mockup : drawn[name] ?? colours[name]) });
}

// The role a mockup theme draws in `colour`: every colour the panel tints or shades is one of TINTED_ROLES.
const tintedRole = (mockup, colour) => /** @type {string} */ (TINTED_ROLES.find((role) => mockup.roles[role] === colour));
// `colour` at the tint the mockup theme gives the role it draws, keyed by its value, or at Herdr's `alpha` on its own colours.
const tinted = (t, colour, kind, alpha) => {
  const mockup = t[MOCKUP];
  return colour + (mockup === undefined ? alpha : mockup[kind][tintedRole(mockup, colour)]);
};
const tint = (t, colour) => tinted(t, colour, "chip", CHIP_ALPHA);
const faint = (t, colour) => tinted(t, colour, "faint", FAINT_ALPHA);
// The text shade of the role `colour` draws, which reaches 4.5:1 on the mockup's grounds and tints; `foreground` on
// Herdr's own colours, whose pairs are the theme's.
const ink = (t, colour) => {
  const mockup = t[MOCKUP];
  return mockup === undefined ? t.foreground : mockup.shades[tintedRole(mockup, colour)];
};
// What a Board write's success line adds to its words, and the lines for a board whose reader predates moves or Show me first.
const MOVE_CONFIRMS = "; the board confirms on its next read";
const MOVES_OLD_READER = "Moves and Show me first not offered: this project's queue reader predates them";
const SHOW_FIRST = "Show me first";
const SHOW_FIRST_OLD_READER = "Show me first not offered: this project's queue reader predates it";
// The success line of Show me first off: what the last line `queue.mjs show-first ... off` printed says of its job's
// marker question, and, where it printed no `wake:` line, that it did not say, never a quiet success.
function showFirstOffLine(stdout) {
  const last = stdout.trimEnd().split("\n").at(-1) ?? "";
  const turned = `${SHOW_FIRST} turned off; `;
  if (last === "wake: none waiting") return `${turned}no question of its job was waiting`;
  if (last.startsWith("wake: answered ")) return `${turned}its job's question was answered`;
  if (last.startsWith("wake: not answered: ")) return `${turned}its job's question was not answered: ${last.slice("wake: not answered: ".length)}`;
  return `${turned}the queue did not say whether its job's question was answered`;
}
const PLACES_OLD_READER = "Dragging a card within Ready to build not offered: this project's queue reader predates it";
// The space between a Board list's cards, which is also how far past a card a drag still reads it as the nearest.
const BOARD_LIST_GAP = 6;
// Once a merge is queued its marker is not read again, so an In review card's switch says so.
const SHOW_FIRST_QUEUED = "If its merge is already queued, Show me first does not stop it: use Disable auto-merge on its pull request";
// The stages whose cards show the agent that holds them.
const AGENT_STAGES = /** @type {(string | null)[]} */ (["ready", "building", "awaiting"]);
// The states a tied terminal reports, most urgent first; null is no report.
const AGENT_STATES = ["blocked", "working", "done", "idle", "error", null];
const AGENT_WAITING = "Agent waiting on you";
// The line under a card's title for its agent's state.
const AGENT_LINES = new Map([["blocked", AGENT_WAITING], ["working", "Building now"], ["done", "Agent done"], ["idle", "Agent idle"],
  ["error", "Agent state unknown"], [null, "Agent state not reported"]]);
// The runtimes a claim names, each with the key of Herdr's program for it.
const RUNTIME_PROGRAMS = new Map([["Claude Code", "claude"], ["Claude Code cloud", "claude"], ["Codex", "codex"], ["Antigravity", "antigravity"]]);
const SPINNER = "mods/workspace-chrome/spinner.svg";
const CHEVRON_RIGHT = "mods/workspace-chrome/chevron-right.svg";
const CHEVRON_DOWN = "mods/workspace-chrome/chevron-down.svg";
const CHEVRON_LEFT = "mods/workspace-chrome/chevron-left.svg";
const X = "mods/workspace-chrome/x.svg";
const CHECK = "mods/workspace-chrome/check.svg";
const SEARCH = "mods/workspace-chrome/search.svg";
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
const folderName = (path) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const twoDigits = (number) => String(number).padStart(2, "0");
const clock = (iso) => { const at = new Date(iso); return `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const datedClock = (at) => { const day = new Date(at); return `${day.getDate()} ${MONTHS[day.getMonth()]}, ${clock(at)}`; };
const plural = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"}`;
const isCoordinatorMenu = (item) => item.category === "menu" && item.role === "coordinator";
// The hook-held native questions by tool, each with the Herdr app its terminal must report while it waits, and the receipt
// each app's hook records once it has written its output.
const HELD_QUESTIONS = { request_user_input: "codex", ask_question: "antigravity" };
const HELD_APPS = Object.values(HELD_QUESTIONS);
const HELD_RECEIPTS = new Map([["sent-to-codex", "Sent to Codex"], ["sent-to-antigravity", "Sent to Antigravity"]]);
const isHeldMenu = (item) => item?.category === "menu" && Object.hasOwn(HELD_QUESTIONS, item.toolName);
const menuSession = (item) => (isCoordinatorMenu(item) ? "Coordinator" : "job");
const sentReceipt = (item) => (isHeldMenu(item) ? "Answer queued" : `Sent; waiting for the ${menuSession(item)} to take it`);
const menuRecipient = (item) => (isCoordinatorMenu(item) ? `${folderName(item.repository)} Coordinator` : `card ${item.card}`);
const cardRef = (item) => (item.category === "menu" ? menuRecipient(item) : `${folderName(item.repository)} card ${item.card}`);
const firstLine = (text) => text.split("\n").map(oneLine).find(Boolean) ?? "";
// A suggested card's scope as a Needs you entry shows it: up to its first three non-blank lines, each on one line, and
// whether a further one follows; no lines where the scope is absent, not text or only blank.
function scopeExcerpt(scope) {
  const lines = typeof scope === "string" ? scope.split("\n").map(oneLine).filter(Boolean) : [];
  return { lines: lines.slice(0, 3), more: lines.length > 3 };
}
// What a suggested card offers: Reject always, and Accept only beside an excerpt of its scope, so the card accepted is the
// one shown.
function suggestedChoices(item) {
  const excerpt = scopeExcerpt(item.scope);
  return { excerpt, accept: excerpt.lines.length > 0 };
}
// The key a mark and a draft are kept by: the item as drawn, at the version the owner saw. A local waiting menu's version is
// the record its job asked about, not text, so its ask id stands for it; a worker's is text naming its exact ask.
const textVersion = (item) => (isText(item.version) ? item.version : undefined);
const versioned = (item) => `${item.key}@${textVersion(item) ?? item.askId}`;
const sameKeys = (a, b) => a.size === b.size && [...a].every((key) => b.has(key));
const localDate = () => new Date().toDateString();
// A waiting menu draws its own questions or one synthetic question for a Claude permission prompt or plan.
// A permission prompt offers Allow once only where the panel shows its call whole, as the hook allows only then.
const menuForm = (item) => (item.kind === "question" ? item.questions
  : [{ question: item.kind, header: item.kind, multiSelect: false, options: MENU_LABELS[item.kind]
    .filter((label) => !(item.kind === "permission" && item.whole !== true && label === "Allow once")).map((label) => ({ label })) }]);
// A job's question, held or not, offering `label`. A malformed question offers none rather than throwing, since the menus
// read asks this of every menu, outside any card's own guard.
const asksJob = (item, label) => item.category === "menu" && !isCoordinatorMenu(item) && item.kind === "question"
  && Boolean(item.questions?.some((q) => q?.options?.some((option) => option?.label === label)));
// A Claude job's deliver question needs a matching delivery version before the yes is offered.
const isDeliver = (item) => asksJob(item, DELIVER_APPROVE) && !isHeldMenu(item);
// A job's marker question, held or not, which waits for its card's show-me-first marker to be removed, shows its merge as
// a deliver question does, each only where `versionFault` finds no fault.
const isMarkerQuestion = (item) => asksJob(item, MARKER_REMOVED);
const showsMerge = (item) => isDeliver(item) || isMarkerQuestion(item);
// A menu with one single-select question is answered by one press on a choice; any other is answered by one send.
const isSimple = (item) => menuForm(item).length === 1 && !menuForm(item)[0].multiSelect;
const menuDraftKey = (item, index) => `${versioned(item)}#${isHeldMenu(item) ? item.questions[index]?.id : index}`;
const menuTitle = (item) => (item.kind === "question" ? item.questions[0].header : item.kind === "permission" ? item.toolName : "Plan");
const menuLine = (item) => (item.kind === "question" ? item.questions[0].question : item.kind === "permission" ? `Wants to run ${item.toolName}` : "Plan ready");
// The last line of an approval question, a strict subset of `queue.mjs`'s `APPROVAL_LINE`, which the panel cannot import:
// only a line that matches whole is read into its facts, so a drift between the two draws the line as written.
const APPROVAL_LINE = /^Approval covers card ([1-9]\d*), (https:\/\/github\.com\/(?!\.\.?\/)[A-Za-z0-9._-]+\/(?!\.\.?\/)[A-Za-z0-9._-]+\/pull\/([1-9]\d*)), commit ([0-9a-f]{40}) and (review|settings policy) ([0-9a-f]{64})\.$/;
// The question `text` read as an approval: its words above that line and the line's facts. Undefined where the last line
// is no such line, its pull request number is past a safe integer or no words stand above it.
function approvalOf(text) {
  if (!isText(text)) return undefined;
  const lines = text.split("\n");
  const line = String(lines.pop()).match(APPROVAL_LINE);
  const words = lines.join("\n").replace(/[\r\n]+$/, "");
  if (line === null || words.trim() === "") return undefined;
  const [, card, url, number, commit, kind, digest] = line;
  if (!Number.isSafeInteger(Number(number))) return undefined;
  return { words, card, url, number: Number(number), commit, kind, digest };
}
const approvalsOf = (item) => (item.category === "menu" && item.kind === "question"
  ? item.questions.map((q) => approvalOf(q.question)).filter((approval) => approval !== undefined) : []);
// A question as the panel draws it. A pick and every record key keep the question whole.
const wordsOf = (question) => approvalOf(question)?.words ?? question;
const titleOf = (item) => (item.category === "menu" ? menuTitle(item) : item.title);
// An Inbox ask's pill label, its theme role and the anchors leading its card; an undelivered handoff, whatever its kind,
// and a session with no ask are Blocked.
function askKind(ask) {
  if (ask === undefined) return { label: "Blocked", role: "blocked", anchors: [] };
  const anchors = [ask.kind === "permission" && ask.delivery !== "undelivered" ? ask.toolName : menuRecipient(ask), waitedText(ask)];
  if (ask.delivery === "undelivered") return { label: "Blocked", role: "blocked", anchors };
  if (isDeliver(ask)) return { label: DELIVER_CHIP, role: "done", anchors };
  if (ask.kind === "permission") return { label: "Permission", role: "working", anchors };
  if (ask.kind === "plan") return { label: "Plan", role: "ansi5", anchors };
  return { label: "Question", role: "ansi5", anchors };
}
// Herdr's monospace face where its setting names one, else the face Herdr ships.
const monoFace = () => {
  const face = settings().font_family;
  return typeof face === "string" && face !== "" ? face : "JetBrains Mono";
};
// The person's zoom. Herdr scales every size the panel sets by it, while a measure reports sizes after it, so a measured
// side is divided by it before it is set.
const zoomOf = () => {
  const { zoom } = settings();
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
};
// Digits or a clock time set in the monospace face, inside a line of interface text.
const monoSpan = (text) => div().font_family(monoFace()).child(text);
// The merge of a waiting menu's own repository and card, none where its repository was not read: the hook records the card
// as the string the job's mark holds.
const mergeOf = (items, menu) => (isCoordinatorMenu(menu) || menu.repository === undefined ? undefined
  : items.find((found) => found.category === "merge" && found.repository === menu.repository && found.card === Number(menu.card)));
// The shapes of a version's head and identity, as the queue's `proof` and `show-first` take them.
const VERSION_HEAD = /^[0-9a-f]{40}$/;
const VERSION_IDENTITY = /^[0-9a-f]{40}(?:,[0-9a-f]{40})*$/;
// Whether `value` names one version by a head and an identity of those shapes.
const isVersion = (value) => isText(value?.head) && VERSION_HEAD.test(value.head)
  && isText(value.identity) && VERSION_IDENTITY.test(value.identity);
// Whether `merge` carries the proof of one version, its head and its saved files' identity.
const isComplete = (merge) => merge?.missing === undefined && isVersion(merge);
// Whether a menu's job asked about the version `merge` shows: its head and its saved files' identities, both well formed.
const askedAbout = (merge, menu) => isComplete(merge) && isVersion(menu.version)
  && merge.head === menu.version.head && merge.identity === menu.version.identity;
// Why the version a menu's job asked about cannot be used, or undefined where it can or none was recorded. The panel reads
// the saved queue without its reader's decoder, so it judges a saved version itself.
const versionCause = (menu) => {
  if (menu.versionUnread !== undefined) return isText(menu.versionUnread) ? menu.versionUnread : MENU_VERSION_MALFORMED;
  return menu.version === undefined || isVersion(menu.version) ? undefined : MENU_VERSION_MALFORMED;
};
// Why `merge` may not be drawn under the question `menu`, or undefined where it may. A merge missing its proof draws only
// the line saying so, which shows no version.
const versionFault = (merge, menu) => {
  if (merge?.missing) return undefined;
  const cause = versionCause(menu);
  if (cause !== undefined) return `${MENU_VERSION_UNREAD}: ${cause}`;
  if (menu.version === undefined || merge === undefined) return undefined;
  if (!isComplete(merge)) return MENU_UNNAMED_VERSION;
  return askedAbout(merge, menu) ? undefined : MENU_OTHER_VERSION;
};
// Whether `item` is a question of a job about its card's merge: its marker, deliver or approval question.
const asksAboutMerge = (item) => showsMerge(item) || APPROVAL_CHOICES.some((label) => asksJob(item, label));
// Whether `item` is such a question, open here, which stands for that merge.
const standsForMerge = (item) => item.answerable === true && asksAboutMerge(item);
// Names the version of the proof `merge` shows: a change of it starts the Proof Viewer again. A version the merge does not
// carry whole has one name, since a malformed head or identity may not be made text.
const proofVersion = (merge) => (isComplete(merge) ? `${merge.head} ${merge.identity}` : "unnamed");
// Whether the fence of the handled `record` names the version `merge` shows.
const isFenced = ({ fence }, merge) => fence !== undefined && isComplete(merge) && fence.head === merge.head && fence.identity === merge.identity;
// Whether the question `ask` was asked after the owner handled its card as `record`: it is not the one he handled, and its
// time is later than the fence's, or either time is not known.
const isFresh = ({ item, fence }, ask) => !(item.category === "menu" && item.askId === ask.askId)
  && !(fence.asked !== undefined && askTimeReadable(ask.askedAt) && ask.askedAt <= fence.asked);
// Why the queue cannot record the choice `label` of the waiting menu `item`, or undefined where it can or `label` is no approval.
// A missing verdict is a refusal.
function unrecordable(item, label) {
  if (!APPROVAL_CHOICES.includes(label)) return undefined;
  const verdict = item.approvals?.[label];
  return verdict === null ? undefined : typeof verdict === "string" ? verdict : NO_VERDICT;
}
// The record `answer-menu` writes: `entries` hold, for each question of the form, its `choices` and its `text`.
function menuAnswer(item, entries) {
  const base = { format: 1, askId: item.askId, by: "panel" };
  if (item.kind === "question") return { ...base, answers: Object.fromEntries(item.questions.map((q, index) => [
    isHeldMenu(item) ? q.id : q.question, entries[index],
  ])) };
  const [{ choices, text }] = entries;
  return { ...base, ...(text === undefined ? { choice: choices[0] } : { text }) };
}
// The keys of the drafts an item holds: one answer box for a merge not In review or an answerable question, one for each
// question of an answerable waiting menu.
const draftKeys = (item) => (item.category === "menu" ? (item.answerable ? menuForm(item).map((_, index) => menuDraftKey(item, index)) : [])
  : (item.category === "merge" && item.column !== "In review") || (item.category === "question" && item.answerable === true) ? [versioned(item)] : []);
const digestOf = (cache) => cache.items.filter((item) => item.category === "digest");
const problemTexts = ({ problems, items }) => [
  ...problems,
  ...items.filter((item) => item.category === "problem").map((item) => `${folderName(item.repository)}: ${item.problem}`),
];

// The queue receives the status used by Claude menus, plus the minimal generation evidence for held questions and, for a job
// labelled as stopped, its life state, its role, card and stopped labels and the folder of its local space.
function menuTerminalReports() {
  try {
    return terminals().map(({ address, report, pid, foreground, created_ms, state, labels }) => {
      const record = HELD_APPS.includes(report?.app)
        ? { address, report: { state: report.state, app: report.app }, pid, foreground: foreground && { pid: foreground.pid }, created_ms, state }
        : { address, report: report && { state: report.state } };
      const stopped = labels?.["fabraik.stopped"];
      if (labels?.["fabraik.role"] !== "job" || stopped === undefined || stopped === "") return record;
      const own = spaces().filter((space) => space.id === labels["fabraik.space"] && space.machine === null);
      return { ...record, state, project: own.length === 1 ? own[0].folder : null,
        labels: { "fabraik.role": labels["fabraik.role"], "fabraik.card": labels["fabraik.card"], "fabraik.stopped": stopped } };
    });
  } catch (error) {
    return { unread: String(/** @type {{ message?: string } | null} */ (error)?.message ?? error) };
  }
}

// The sessions the inbox draws, from Herdr's live agent list: the blocked and the working, each a record with the fields the
// inbox draws and Open selects by, and the count of records without them, which are never drawn.
const isAgent = (agent) => typeof agent === "object" && agent !== null && typeof agent.program?.name === "string"
  && ["address", "status", "space", "tab", "space_name", "tab_name"].every((field) => typeof agent[field] === "string");
function inboxAgents() {
  const list = agents();
  const readable = list.filter(isAgent);
  return {
    blocked: readable.filter((agent) => agent.status === "blocked"),
    running: readable.filter((agent) => agent.status === "working"),
    unreadable: list.length - readable.length,
  };
}
const workingHeldAgent = (agent) => HELD_APPS.includes(agent.app) && agent.status === "working";

// Herdr's terminal list, which names the Running jobs, or null and why it was not read.
function terminalRead() {
  try {
    const list = terminals();
    return Array.isArray(list) ? { list, cause: null } : { list: null, cause: "Herdr gave no terminal list" };
  } catch (error) {
    return { list: null, cause: oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error) };
  }
}

// The value a companion's request file asks with, or null where its `text` holds none.
function requestValue(text) {
  try {
    const value = JSON.parse(text)?.value;
    return isText(value) && REQUEST_VALUE.test(value) ? value : null;
  } catch {
    return null;
  }
}

// An ask may be published before its session reports working. A replaced session can reuse its address. A stopped job's
// label, status, life state or project may change while no session does.
function menuReadKey({ blocked, running }, reports) {
  const listed = Array.isArray(reports) ? reports : [];
  return JSON.stringify([
    blocked.map((agent) => agent.address).sort(),
    running.filter(workingHeldAgent).map(({ address }) => {
      const terminal = listed.find((entry) => entry.address === address);
      return [address, terminal?.pid, terminal?.foreground?.pid, terminal?.created_ms, terminal?.state, terminal?.report?.state];
    }).sort(),
    Array.isArray(reports)
      ? reports.filter((entry) => entry.labels).map(({ address, state, report, labels, project }) => [address, state, report?.state, labels, project]).sort()
      : "unread",
  ]);
}

// What a run of `queue.mjs menus` printed, as `{ menus }`, the `{ items, problems, stopped }` it read, each item a waiting menu
// with the fields the inbox finds it by and `stopped` the `{ items, problems }` of the stopped jobs, each item with the fields
// its card draws, with `workers`, the names of the worker machines, absent for none and null where their list was not read; or
// `{ failure }`, why the panel cannot read it.
// A menu item's `approvals`, when it has one, maps each approving label to the queue's refusal or null.
const isApprovals = (approvals) => approvals === undefined
  || (typeof approvals === "object" && approvals !== null && !Array.isArray(approvals) && Object.values(approvals).every((verdict) => verdict === null || typeof verdict === "string"));
const isMenuItem = (item) => typeof item === "object" && item !== null && item.category === "menu"
  && typeof item.key === "string" && typeof item.terminal === "string" && typeof item.askId === "string" && Number.isFinite(item.askedAt)
  && isApprovals(item.approvals);
const isStoppedItem = (item) => typeof item === "object" && item !== null
  && ["key", "terminal", "card", "summary"].every((field) => isText(item[field])) && STOPPED_KINDS.includes(item.kind)
  && (item.project === null || isText(item.project));
const isTextList = (value) => Array.isArray(value) && value.every(isText);
function readMenusOutput(stdout) {
  let read;
  try {
    read = JSON.parse(stdout);
  } catch {
    return { failure: "the queue printed no JSON" };
  }
  return Array.isArray(read?.items) && read.items.every(isMenuItem) && Array.isArray(read.problems) && read.problems.every(isText)
    && Array.isArray(read.stopped?.items) && read.stopped.items.every(isStoppedItem)
    && Array.isArray(read.stopped.problems) && read.stopped.problems.every(isText)
    && (read.workers === undefined || read.workers === null || isTextList(read.workers))
    ? { menus: read } : { failure: "the queue printed no list of waiting menus" };
}

// The list a worker command printed under `field`, each entry passing `valid`, or null where the run failed or printed no such list.
function remoteList({ failure, stdout }, field, valid) {
  if (failure !== null) return null;
  try {
    const list = JSON.parse(stdout)?.[field];
    return Array.isArray(list) && list.every(valid) ? list : null;
  } catch {
    return null;
  }
}
const isRemoteItem = (item) => isRecord(item) && ["terminal", "askId", "card", "digest", "generation"].every((field) => isText(item[field]))
  && Number.isFinite(item.askedAt);
const isRemoteRead = (read) => isRecord(read) && isText(read.name) && Array.isArray(read.items) && read.items.every(isRemoteItem)
  && (read.unread === "all" || isTextList(read.unread)) && (read.reached === false || (read.reached === true && Number.isInteger(read.version)));
// Whether a worker's read missed nothing.
const isWholeRead = (read) => read !== undefined && read.reached && read.unread.length === 0;

// An ask `item` of the worker `machine` as a waiting menu, with the exact ask its answer goes to. A last known one takes no
// answer, and one not delivered is not said to be, since that line asks for the answer again.
function remoteMenu(machine, machineId, item) {
  const terminal = `${machine}/${item.terminal}`;
  const undelivered = item.delivery === "undelivered";
  return { ...item, category: "menu", terminal, key: `menu:${terminal}/${item.askId}`, version: `${item.askId}:${item.digest}:${item.generation}`, machine, machineId,
    ...(undelivered && { cause: `the job on ${machine} did not confirm that it took it` }),
    ...(item.lastKnown && { answerable: false, delivery: undelivered ? undefined : item.delivery }) };
}

// Why a worker did not take an answer, by the word `remote-answer` printed.
const REMOTE_REFUSALS = new Map([
  ["changed", () => "this is no longer the question that waits"],
  ["answered", () => "an answer is already saved"],
  ["elsewhere", (machine) => `answer this in its tab on ${machine}`],
  ["invalid", () => "this answer does not fit the question, or looks like it holds a credential"],
  ["caller", () => "this command refused the calling session or answer source"],
  ["machine", (machine) => `${machine} is not connected as the computer shown`],
]);
// The word a `remote-answer` run printed: `saved`, one of the refusals, or `unconfirmed` for any other end.
function remoteWord({ failure, stdout }) {
  if (failure !== null) return "unconfirmed";
  try {
    const word = JSON.parse(stdout)?.result;
    return word === "saved" || REMOTE_REFUSALS.has(word) ? word : "unconfirmed";
  } catch {
    return "unconfirmed";
  }
}
// The line for an answer to a worker's ask that ended with `word`, which quotes nothing the worker sent.
function remoteResultLine({ card, machine }, word) {
  const refusal = REMOTE_REFUSALS.get(word)?.(machine);
  return `Card ${card} on ${machine}: ${refusal === undefined
    ? `Not confirmed: ${machine} did not reply. If the question still waits here, answer again; it cannot be applied twice.` : `Not sent: ${refusal}.`}`;
}

// When a read or fetch was made, as a clock time that needs no timer to stay true: "Read at 14:02", and with the date,
// "Read 18 Nov, 14:02", when it was not today.
function stamp(verb, iso) {
  return isToday(iso) ? `${verb} at ${clock(iso)}` : `${verb} ${datedClock(iso)}`;
}

// The same stamp as one line whose digits and clock time are monospace spans and whose words keep the interface font.
function stampLine(verb, iso) {
  return timeLine(isToday(iso) ? `${verb} at ` : `${verb} `, iso);
}

// `lead`, then the clock time of `at` as a monospace span, with its date where that was not today.
function timeLine(lead, at) {
  if (isToday(at)) return h_flex().child(lead).child(monoSpan(clock(at)));
  const day = new Date(at);
  return h_flex().child(lead).child(monoSpan(String(day.getDate()))).child(` ${MONTHS[day.getMonth()]}, `).child(monoSpan(clock(at)));
}

function problemLine(t, text) {
  return div().text_color(t.foreground).child(text);
}

function mutedLine(t, text) {
  return div().text_color(t.muted).child(text);
}

// A problem line that wraps within its list's width.
function noticeLine(t, text) {
  return problemLine(t, text).w_full().min_w(0);
}

// Both sheets read left to right across two equal columns, then on to the next row.
function sheetFacts(t, facts) {
  const fact = ([label, value]) => v_flex().flex_1().flex_basis(0).min_w(0)
    .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(label))
    .child(value.text_size(12));
  const row = (pairs) => h_flex().gap(8).children(pairs.map(fact));
  return v_flex().gap(8).p(10).rounded(7).bg(t.surface).border_1().border_color(t.border)
    .child(row(facts.slice(0, 2))).child(row(facts.slice(2)));
}

const sheetWell = (t, lines) => v_flex().gap(8).px(12).py(11).rounded(7).bg(t.background).border_1().border_color(t.border).children(lines);
const sheetHeading = (t, text) => mutedLine(t, text).text_size(11).font_semibold();
const sheetTitle = (text) => div().text_size(17).font_semibold().line_height(1.28).child(text);

// A Coordinator's state as a pill in the state's role, or its muted words where the line has no state.
const coordinatorPill = (t, coordinator) => (coordinator.role === undefined ? mutedLine(t, coordinator.text).text_size(12)
  : roleChip(t, t[coordinator.role], `Coordinator ${coordinator.word}`, true).h(24).px(9).rounded(12).text_size(10.5));

// A view button's count in the text shade of `role` on its tint, outlined in that tint where `outlined`: a round pill,
// where `countChip` is square and has no shaded form without an outline. The tint is translucent and stands on `surface`:
// without that ground the count falls under 4.5:1 on the current or hovered button.
const countPill = (t, role, count, outlined = false) => div().flex_none().rounded(9).bg(t.surface)
  .child(div().h(18).min_w(18).px(6).rounded(9).flex().items_center().justify_center()
    .font_family(monoFace()).text_size(11).font_semibold().text_color(ink(t, role)).bg(tint(t, role))
    .when(outlined, (el) => el.border_1().border_color(tint(t, role))).child(String(count)));

// The row under the top bar of the Board and Settings that says what the view shows; the Board draws its own taller.
const slimRow = (t, parts) => h_flex().flex_none().h(34).px(12).gap(10).items_center().bg(t.surface).border_b(1).border_color(t.border)
  .children(parts);

// Whether a handled item's receipt offers Undo: a mark only this panel holds, or a written one with a record.
const offersUndo = (mark) => mark.local || Boolean(mark.record);

// A button pressed by `onClick`, or, where it is null, a button beneath the open sheet, which takes no press and no Tab.
const pressedBy = (button, onClick) => (onClick === null ? button.tab_stop(false) : button.on_click(onClick));

// A full-width line that opens what follows it and closes it, its chevron saying which.
function disclosure(t, id, text, name, open, outline, onClick) {
  return pressedBy(Button.new(id).w_full().min_h(24).px(10).py(7).flex().items_center().justify_between().gap(6)
    .rounded(6).border_1().border_color(outline).bg(t.surface).text_size(12).text_color(t.muted)
    .focus((s) => s.border_color(t.foreground)).accessibility_label(`${name}, ${open ? "open" : "closed"}`), onClick)
    .when(onClick !== null, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .child(div().min_w(0).child(text))
    .child(svg(open ? CHEVRON_DOWN : CHEVRON_RIGHT).size(14).flex_none().text_color(t.muted));
}

function controlButton(t, id, label, onClick, disabled = false, outline = t.border) {
  return pressedBy(Button.new(id).h(24).min_w(24).px(8).flex().items_center().justify_center().rounded(6).border_1()
    .border_color(outline).focus((s) => s.border_color(t.foreground)).disabled(disabled), onClick)
    .when(!disabled && onClick !== null, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
    .when(disabled, (el) => el.text_color(t.dim)).child(label);
}

// A borderless control: muted text whose outline is clear at rest and turns foreground on focus, on hover on its background.
function ghostButton(t, id, label, onClick, disabled = false) {
  return pressedBy(Button.new(id).h(24).min_w(24).px(8).flex().items_center().justify_center().rounded(6).border_1()
    .border_color(t.foreground + GHOST_ALPHA).focus((s) => s.border_color(t.foreground)).text_size(12)
    .text_color(disabled ? t.dim : t.muted).disabled(disabled), onClick)
    .when(!disabled && onClick !== null, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))).child(label);
}

// One part of a switch, or a tab: the current one on `selected` and named as the current `kind`, any other on `rest`.
function switchPart(t, id, label, kind, current, rest, onClick) {
  return pressedBy(Button.new(id).flex().items_center().justify_center().rounded(4)
    .border_1().border_color(t.muted).focus((s) => s.border_color(t.foreground))
    .text_size(12).font_semibold().text_color(current ? t.foreground : t.muted).bg(current ? t.selected : rest)
    .accessibility_label(current ? `${label}, current ${kind}` : label), onClick)
    .when(onClick !== null, (el) => el.cursor_pointer().when(!current, (button) => button.hover((s) => s.bg(t.hover))))
    .child(label);
}

// The one close control of a view header, the Lightbox, the side sheet and, `compact`, the inbox header: a ghost control on
// `surface`, outlined in `muted` and 28 high, or in `border` and 26 where compact, holding the x icon and an "Esc" keycap on `canvas`.
function closeControl(t, id, label, tooltip, onClick, compact = false) {
  return ghostButton(t, id, h_flex().items_center().gap(5).child(svg(X).size(14).flex_none())
    .child(div().px(4).py(1).rounded(4).border_1().border_color(t.border).bg(t.canvas).font_family(monoFace())
      .text_size(10).child("Esc")), onClick)
    .flex_none().h(compact ? 26 : 28).px(compact ? 6 : 8).bg(t.surface).border_color(compact ? t.border : t.muted).accessibility_label(label).tooltip(tooltip);
}

// The main answer's solid face: filled and outlined in `solid`, in `accent` on focus.
const solidFace = (t, button) => button.px(12).flex().items_center().justify_center().rounded(6).bg(t.solid).border_1()
  .border_color(t.solid).text_color(t.solid_foreground).font_medium()
  .focus((s) => s.bg(t.accent).border_color(t.accent).text_color(t.accent_foreground));

function solidButton(t, id, label, onClick, disabled) {
  return pressedBy(solidFace(t, Button.new(id).min_h(28)).text_size(13).disabled(disabled), onClick)
    .when(!disabled && onClick !== null, (el) => el.cursor_pointer()).when(disabled, (el) => el.opacity(0.6)).child(label);
}

// A Show me first card's footer button, 30 high: outlined in `muted` with its label in `colour`, or, as the main one,
// filled in `accent`, whose focus is the foreground outline.
const releaseButton = (colour, main = false) => (t, id, label, onClick, disabled) => pressedBy(Button.new(id).h(30).px(12)
  .flex().items_center().justify_center().rounded(6).border_1().border_color(main ? t.accent : t.muted).bg(main ? t.accent : t.surface)
  .focus((s) => s.border_color(t.foreground)).text_size(12).font_medium()
  .text_color(disabled && !main ? t.dim : colour).disabled(disabled), onClick)
  .when(!disabled && onClick !== null, (el) => el.cursor_pointer().when(!main, (button) => button.hover((s) => s.bg(t.hover))))
  .when(main && disabled, (el) => el.opacity(0.6)).child(label);

// A part of the Settings column: its rows, each `[key, element]`, the key naming what the row holds so that it never changes
// with its place or its content. The column's direct children are these rows, each of which scrolls itself into view.
const part = (...rows) => rows.map(([key, node], index) => ({ key, node, start: index === 0 }));

// A setting's control beside its 120 wide label, a wrapping row of its toggles, and one toggle of `group`: the one `on`
// takes `selected` under an `accent` outline, and a `marked` one ends with the chip saying it goes by pull request.
const settingField = (t, label, control) => h_flex().w_full().items_start().gap(12)
  .child(div().flex_none().w(120).min_h(28).flex().items_center().text_color(t.muted).child(label)).child(control);
const settingToggles = (toggles) => h_flex().flex_1().min_w(0).flex_wrap().gap(6).children(toggles);
function settingToggle(t, id, group, name, on, off, onChoose, marked = false) {
  return Toggle.new(id).pressed(on).disabled(off)
    .accessibility_label([group, name, ...(marked ? [PULL_NOTE] : []), ...(on ? ["chosen"] : [])].join(", "))
    .h(28).px(11).flex().items_center().gap(6).rounded(6).border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.background)
    .focus((s) => s.border_color(t.foreground)).text_color(off ? t.dim : t.foreground)
    .when(!off, (el) => el.cursor_pointer()).when(!off && !on, (el) => el.hover((s) => s.bg(t.hover)))
    .on_change((_checked, cx) => onChoose(cx)).child(name)
    .when(marked, (el) => el.child(roleChip(t, t.ansi5, PULL_NOTE).when(on, (chip) => chip.text_color(t.foreground))));
}

// A part of a group's foot on `popover`, with a 3 wide left bar in `bar`; the row above it ends in the border.
const footPart = (t, bar, ...children) => h_flex().w_full().items_stretch().bg(t.popover)
  .child(div().flex_none().w(3).bg(bar))
  .child(v_flex().flex_1().min_w(0).px(14).py(11).gap(8).children(children));

// The 12 spinner of work that runs now.
const workingSpinner = (t) => svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900);

// The spinner of a card whose agent works now, its name read by a screen reader.
const buildingMark = (t) => div().flex_none().accessibility_label("Building now").child(workingSpinner(t));

// What a running save or pull request says, beside the spinner.
const savingLine = (t, text) => h_flex().items_center().gap(6).text_color(ink(t, t.working))
  .child(workingSpinner(t)).child(text);

// The item's kind: its label in its role's text shade on a tint of its role, outlined in that tint.
const kindChip = (t, item) => roleChip(t, t[KIND_ROLES[item.category]], kindLabel(item));

// A handled item's kind, muted, with no tint or outline.
const handledChip = (t, label) => chipBox().text_color(t.muted).child(label);

// A rail card's chip and its left rule: the words the owner acts on, where another view names the item's kind.
function railKind(item) {
  const held = item.category === "merge" && item.column === "In review";
  return {
    label: held || isMarkerQuestion(item) ? SHOW_FIRST : item.category === "menu" && item.answerable === true ? "Live menu" : kindLabel(item),
    role: held ? "blocked" : KIND_ROLES[item.category],
  };
}

// `compact` is the Board's chip: 19 high, in 10.5 text.
const chipBox = (compact = false) => (compact ? div().flex_none().h(19).px(6).flex().items_center().rounded(4).text_size(10.5)
  : div().flex_none().h(20).px(7).flex().items_center().rounded(5).text_size(11.5)).font_semibold();

// A chip's box in `role`: its text shade on a tint of it, outlined in that tint.
const inRole = (t, role, box) => box.text_color(ink(t, role)).bg(tint(t, role)).border_1().border_color(tint(t, role));

// A chip's label in `role`, led where `dotted` by a dot in that role.
const roleChip = (t, role, label, dotted = false, compact = false) => inRole(t, role, chipBox(compact))
  .when(dotted, (el) => el.gap(5).child(div().flex_none().size(6).rounded(3).bg(role))).child(label);

// A count in the foreground, monospace, on a tint of `role`; the Board's, with `compact`, is 10.5 in the role's text shade,
// outlined in its tint.
const countChip = (t, role, text, compact = false) => div().flex_none().h(16).px(compact ? 6 : 5).rounded(4).flex().items_center().justify_center()
  .font_family(monoFace()).text_size(compact ? 10.5 : 11).font_semibold().text_color(compact ? ink(t, role) : t.foreground).bg(tint(t, role))
  .when(compact, (el) => el.border_1().border_color(tint(t, role))).child(text);

// Herdr holds the merges the owner has seen under one shared key, `{ "<repository>@<sha>": "<ISO time>" }`, so every view
// and a restarted copy find them; each write drops the marks older than 48 hours. A store that is no such record reads as
// no marks, with the cause: every merge then shows as unseen, and the next write replaces the store.
const SEEN_KEY = "fabraik-queue.seen";
const SEEN_KEEP_MS = 48 * 3600000;
const isTime = (at) => typeof at === "string" && Number.isFinite(Date.parse(at));
function seenStore() {
  const held = shared(SEEN_KEY);
  if (held === undefined || held === null) return { marks: {}, cause: null };
  if (typeof held === "object" && !Array.isArray(held) && Object.values(held).every(isTime)) return { marks: held, cause: null };
  return { marks: {}, cause: "the stored marks are not a record of times" };
}
const isUnseen = (repository, sha) => !Object.hasOwn(seenStore().marks, `${repository}@${sha}`);
// Marks each of the repository's merges in `shas` seen, in one write.
function markSeen(repository, shas) {
  const kept = Object.entries(seenStore().marks).filter(([, at]) => Date.now() - Date.parse(at) < SEEN_KEEP_MS);
  const now = new Date().toISOString();
  setShared(SEEN_KEY, { ...Object.fromEntries(kept), ...Object.fromEntries(shas.map((sha) => [`${repository}@${sha}`, now])) });
}
// The line naming a seen store the panel cannot read, or none.
const seenNotice = (t) => {
  const { cause } = seenStore();
  return cause === null ? [] : [problemLine(t, `Seen merges not read: ${cause}`)];
};

// Two more shared keys hold, by the item's key and version, the cards the owner handled, and, by the item's key, the answers
// that did not reach a Coordinator and the releases that did not finish, so a copy opened again finds them. No record leaves by age: a handled one leaves by Undo
// and a failure by Dismiss, or by an answer that is sent or a release that ends. A record that fails its check is named by its key, draws nothing and
// is left in place; a store that is no record is named and never written over.
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isAbsentOr = (check, value) => value === undefined || check(value);
// What a receipt draws of the item handled, its `title` and kind as words, and nothing of its question or its answer.
const receiptItem = (item, title) => ({
  category: item.category, key: item.key, version: textVersion(item), askId: item.askId, repository: item.repository, card: item.card,
  role: item.role, title, label: kindLabel(item), askedAt: item.askedAt,
});
// The version of a Show me first card and when its question was asked, or its read began, where that time is known.
const isFence = (fence) => isRecord(fence) && isText(fence.head) && isText(fence.identity) && isAbsentOr(Number.isFinite, fence.asked);
const isReceiptItem = (item) => isRecord(item) && WAITING.includes(item.category) && [item.key, item.title, item.label].every(isText)
  && [item.version, item.askId, item.role].every((value) => isAbsentOr(isText, value)) && isAbsentOr(Number.isFinite, item.askedAt)
  && (item.category !== "menu" ? isText(item.repository) && isCardId(item.card)
    : isCoordinatorMenu(item) ? isText(item.repository) : isAbsentOr(isText, item.repository) && isAbsentOr(isText, item.card));
const isHandledRecord = (key, record) => isRecord(record) && isTime(record.at) && isText(record.receipt)
  && typeof record.local === "boolean" && typeof record.confirmed === "boolean"
  && isAbsentOr(isText, record.action) && isAbsentOr(isText, record.record) && isAbsentOr(isFence, record.fence)
  && isReceiptItem(record.item) && versioned(record.item) === key;
// The one cause a failure card gives, chosen by how the command ended: its own text may hold the owner's reply.
const ANSWER_REFUSED = "the queue refused it";
const ANSWER_NOT_RUN = "the queue command could not run";
const FAILURE_CAUSES = {
  answer: [ANSWER_REFUSED, ANSWER_NOT_RUN],
  release: ["the marker is off, but the job was not told", "the marker is off: the job changed and GitHub did not put it back",
    "the release did not finish; check Show me first on the Board"],
};
const isFailureRecord = (_key, record) => isRecord(record) && isTime(record.at) && isText(record.repository)
  && (record.kind === "release" ? isCardId(record.card) : isAbsentOr(isCardId, record.card)) && isText(record.title) && isAbsentOr(isText, record.terminal)
  && Object.hasOwn(FAILURE_CAUSES, record.kind) && FAILURE_CAUSES[record.kind].includes(record.cause);
const HANDLED = { key: "fabraik-queue.handled", valid: isHandledRecord, one: "Handled card not read", all: "Handled cards not read" };
const FAILURES = { key: "fabraik-queue.failures", valid: isFailureRecord, one: "Delivery failure not read", all: "Delivery failures not read" };
function storeRead({ key }) {
  const held = shared(key) ?? {};
  return isRecord(held) ? { records: held, cause: null } : { records: {}, cause: "the store is not a record of cards" };
}

// The chip naming the computer that holds a parked card.
const parkedChip = (t, machine) => roleChip(t, t.idle, div().min_w(0).truncate().child(`Parked on ${machine}`), false, true).max_w_full();

// The chip naming the worker machine whose session a Needs you card is for.
const machineChip = (t, machine) => roleChip(t, t.idle, div().min_w(0).truncate().child(machine)).max_w_full()
  .tooltip(machine).accessibility_label(`On ${machine}`);

// The parked chip in the side sheet's head, which cuts nothing: it grows in height as a long name wraps.
const parkedHeadChip = (t, machine) => inRole(t, t.idle, div().min_w(0).max_w_full().min_h(20).px(7).flex().items_center().rounded(5)
  .text_size(11.5).font_semibold()).child(div().min_w(0).child(`Parked on ${machine}`));

// The computer that holds each parked card of `items`, by `<repository>#<card>`.
const parkedCards = (items) => new Map(items.filter(isParked).map((item) => [`${item.repository}#${item.card}`, item.elsewhere]));

// The chip leading a Floor or Board merge the owner has not seen: "New" in done's text shade on a tint of done, outlined in it.
const newChip = (t) => roleChip(t, t.done, "New");

// A merged opener's first row: its first line, led by the New chip while the merge is unseen.
const mergeRow = (t, unseen, first) => (unseen ? h_flex().max_w_full().items_center().gap(6).child(newChip(t)).child(first.min_w_0()) : first);

// How long a card has waited, as the clock time its agent asked it, which needs no timer to stay true. Only a waiting
// menu records that time; one that is not a readable past time is said to be unreadable, never drawn as a clock.
function waitedText(item) {
  const unread = waitUnread(item);
  if (unread !== null) return unread;
  return `waiting since ${isToday(item.askedAt) ? clock(item.askedAt) : datedClock(item.askedAt)}`;
}

// Whether the time of an ask can be read: a date that is not later than now.
const askTimeReadable = (at) => Number.isFinite(at) && at <= Date.now() && !Number.isNaN(new Date(at).getTime());

// Why a card's wait time is not drawn as a clock, or null where it is.
function waitUnread(item) {
  if (item.category !== "menu") return "wait time not recorded";
  return askTimeReadable(item.askedAt) ? null : "wait time unreadable";
}

// The same wait as a rail card's own line, whose clock time is monospace.
function waitedLine(item) {
  const unread = waitUnread(item);
  return unread === null ? timeLine("Waiting since ", item.askedAt) : div().child(unread[0].toUpperCase() + unread.slice(1));
}

// When a handled ask was asked, which is not when it was answered.
const askedLine = (at) => (askTimeReadable(at) ? timeLine("Asked ", at) : div().child("ask time unreadable"));

// A line of small text whose sentences each end in the short form of a commit, monospace, where they name one.
const commitLine = (t, sentences) => h_flex().flex_wrap().text_size(11).text_color(t.muted)
  .children(sentences.flatMap(([words, head]) => [div().min_w(0).child(words),
    ...(head === undefined ? [] : [h_flex().child(monoSpan(head.slice(0, 7))).child(".")])]));

// A block of the Decisions reading column under its label, if any; `advice`, the recommendation's, stands on a tint of
// `accent` behind a rule in it, in place of the outline.
const readingBlock = (t, label, children, advice = false) => v_flex().w_full().flex_none().px(13).py(11).gap(5).rounded(7).text_size(13)
  .when(advice, (el) => el.bg(tint(t, t.accent)).border_l(3).border_color(t.accent))
  .when(!advice, (el) => el.bg(t.raised).border_1().border_color(t.border))
  .when(label !== null, (el) => el.child(div().text_size(10.5).font_bold().text_color(t.muted).child(label))).children(children);

// A merge's decision card as the reading column's blocks: what changed, why it waited, the recommendation and the rest, or,
// where what changed cannot be told from the rest or either part is absent or unusable, the whole card under one label. A
// part carried as plain text is drawn line by line under its note, and so is a card that could not be split, since
// nothing says it holds no image or HTML. Each block is a part of the reading column, keyed by its label.
function mergeBlocks(t, merge) {
  const { key, changed, rest } = merge;
  const [reason, recommendation] = [textOf(merge.reason), textOf(merge.recommendation)];
  const text = (name, value) => (isPlainField(value) ? [mutedLine(t, PLAIN_NOTE), ...value.plain.split("\n").map((line) => div().child(line))]
    : [TextView.markdown(`queue-${name}-${key}`, value)]);
  const isDrawable = (value) => isText(value) || isPlainField(value);
  const split = isReadOr(changed, isDrawable) && isDrawable(rest);
  const whole = !split || isUnreadField(changed);
  const card = split ? rest : merge.decisionCard && { plain: merge.decisionCard };
  const block = (label, children, advice = false) => [label, readingBlock(t, label, children, advice)];
  return [
    ...(whole ? (card ? [block("Decision card", text("card", card))] : []) : [block("What changed", text("changed", changed))]),
    block("Why it waited", [reason ? div().child(reason) : mutedLine(t, "Reason not recorded")]),
    block("Recommendation", [recommendation ? div().child(recommendation) : mutedLine(t, "Recommendation not recorded")], true),
    ...(!whole && rest ? [block("Rest of the decision card", text("rest", rest))] : []),
  ];
}

const isStoredShot = (path) => isText(path) && STORED_SHOT.test(path);
// A merge's saved screenshots as the Lightbox takes them, each its path and its label.
const shotsOf = (merge) => (merge.visual === "none" ? [] : merge.screenshots.map((path, at) => ({ path, label: `Screenshot ${at + 1}` })));
// A saved pair: its label and the places of its two screenshots.
const isPair = (pair) => isRecord(pair) && isText(pair.label) && Number.isInteger(pair.before) && Number.isInteger(pair.after);
// A screenshot `width` wide, or, before its column is measured, as wide as what holds it.
const sizedShot = (width) => (picture) => (width === null ? picture.w_full() : picture.w(width));
// The place at the top left of a text that scrolls.
const TOP = { x: 0, y: 0 };
// An area of a fixed height that scrolls both ways: Herdr's `overflow_scrollbar()` does not scroll down.
const scrollBoth = (id) => v_flex().id(id).size_full().items_start().overflow_scroll();

// The Proof Viewer's tabs in order: each one's label, and the subject its lines name.
const PROOF_TABS = new Map([["shots", { label: "Screenshots", subject: "Screenshots" }], ["pairs", { label: "Before & after", subject: "Before and after pairs" }],
  ["log", { label: "Test log", subject: "Test receipts" }], ["diff", { label: "Diff", subject: "Diff" }]]);
// The reader's own words for a write-up with no receipts, which is no failed read.
const NO_RECEIPTS = "the saved write-up has no test receipts";
const VERSION_UNNAMED = "the saved queue does not name its version";
const CHECK_LABELS = ["Passed:", "Failed:", "Untested:"];
// The check lines of a decision card, whole and in card order, then a line for each label it has none for.
function checkLines(card) {
  const lines = (card ?? "").split("\n").map((line) => line.trim()).filter((line) => CHECK_LABELS.some((label) => line.startsWith(label)));
  return [...lines, ...CHECK_LABELS.filter((label) => !lines.some((line) => line.startsWith(label))).map((label) => `${label} not recorded`)];
}
// A diff's text as runs of lines of one role, so that a long one is a few elements: an added or a removed line or a hunk's
// head, and `plain` for the rest, Git's file summary and headers among it, whose own + and - mark no change.
function diffRuns(text) {
  const runs = [];
  let inHunk = false;
  for (const line of text.split("\n")) {
    const head = line.startsWith("@@");
    if (head) inHunk = true;
    else if (line.startsWith("diff --git ")) inHunk = false;
    const role = head ? "hunk" : inHunk && line.startsWith("+") ? "added" : inHunk && line.startsWith("-") ? "removed" : "plain";
    if (runs.at(-1)?.role === role) runs.at(-1).lines.push(line);
    else runs.push({ role, lines: [line] });
  }
  return runs.map(({ role, lines }) => ({ role, text: lines.join("\n") }));
}
const thousands = (count) => String(count).replace(/\B(?=(\d{3})+$)/g, ",");
const evidence = (text) => div().font_family(monoFace()).text_size(11.5).child(text);
// How much of a proof part the reader cut is shown.
const cutLine = ({ shown, lines }) => `First ${thousands(shown)} of ${thousands(lines)} lines shown.`;

const RECEIPT_START = /^- \d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const RECEIPT_LINE = /^- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| (.*) \| `([^`]*)` \| (exit -?\d+|spawn failed \([^)]*\)|killed by [A-Z0-9]+|timed out after [1-9]\d{0,5}s) \| completed=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| elapsedMs=([0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?) \| rerunReason=`([^`]*)` \| (?:temp=[A-Za-z0-9_-]+ \| )?(?:tests=(unread|`[A-Za-z0-9\-_.!~*'()":,[\]%]*`) \| )?scope=root \| head=\S+ tree=\S+ diff=\S+$/;
// One receipt line's label, command and outcome, or null where it does not decode.
function receiptRow(line) {
  const receipt = RECEIPT_LINE.exec(line);
  if (receipt === null) return null;
  const [, label, list, outcome, elapsed, rerun, tests] = receipt;
  try {
    const command = JSON.parse(list);
    const reason = JSON.parse(rerun);
    if (!Array.isArray(command) || command.length === 0 || !command.every(isText) || !(reason === null || isText(reason))
      || !Number.isFinite(Number(elapsed)) || (outcome.startsWith("timed out") && tests !== "unread")) return null;
    if (tests?.startsWith("`")) {
      // Every character the pattern takes here is one byte.
      if (tests.length > 8192) return null;
      JSON.parse(decodeURIComponent(tests.slice(1, -1)));
    }
    return { label, command: command.join(" "), outcome };
  } catch {
    return null;
  }
}
// The receipt lines of `text`, those beginning with a bullet and a date and time: `rows`, each one's label, command and
// outcome, and `unread`, the count that do not decode. A twin of run-receipt.mjs's `parseReceipt`, which a panel cannot
// import, with one limit: it does not judge the shape or the counts of a decoded `tests` summary, which no sheet draws.
function receiptRows(text) {
  const read = text.split("\n").filter((line) => RECEIPT_START.test(line)).map(receiptRow);
  const rows = read.filter((row) => row !== null);
  return { rows, unread: read.length - rows.length };
}

// A receipt's label with its recorded outcome as a badge at the right, over its command, of which three 17 px lines at most
// are drawn and the whole is in the tooltip. Only `exit 0` takes the done role.
function receiptPart(t, { label, command, outcome }) {
  const badge = outcome === "exit 0" ? roleChip(t, t.done, outcome, false, true) : chipBox(true).text_color(t.muted).child(outcome);
  return v_flex().flex_none().w_full().min_w(0).gap(4)
    .child(h_flex().w_full().items_start().justify_between().gap(8)
      .child(mutedLine(t, label).flex_1().min_w(0).text_size(11)).child(badge.font_family(monoFace())))
    .child(evidence(command).flex_none().w_full().min_w(0).line_height("17px").max_h(51).overflow_hidden().tooltip(command));
}

// The parts a `receipts` field draws, all as plain text: its rows, then what they leave unsaid, or why there are none.
// The field is another repository's text; a reader older than the field sends none, and a report kept from before it
// holds none.
function receiptParts(t, receipts) {
  const notRead = (cause) => [problemLine(t, `Test receipts not read: ${cause}`)];
  if (receipts === undefined) return notRead("this merge's report does not hold them");
  if (!isProofPart(receipts)) return notRead("the queue printed test receipts this panel cannot read");
  if (receipts.unread === NO_RECEIPTS) return [mutedLine(t, "Test receipts not recorded")];
  if (isUnreadField(receipts)) return notRead(receipts.unread);
  const { rows, unread } = receiptRows(receipts.text);
  return [
    ...rows.map((row) => receiptPart(t, row)),
    ...(rows.some(({ outcome }) => outcome !== "exit 0") ? [mutedLine(t, "A non-zero exit can be a test broken on purpose; the receipt does not say.")] : []),
    ...(unread > 0 ? [problemLine(t, `${plural(unread, "receipt line")} not read`)] : []),
    ...(rows.length + unread === 0 ? [mutedLine(t, "No command receipt in the saved test receipts")] : []),
    ...(receipts.shown < receipts.lines ? [mutedLine(t, cutLine(receipts))] : []),
  ];
}

// The Test results group of a sheet over its `parts`.
const resultsWell = (t, parts) => sheetWell(t, [sheetHeading(t, "Test results"), ...parts]);

// A merge's Test results group: the check lines, or why they were not read, over the parts of the `receipts` field.
const testResults = (t, checks, receipts) => (isUnreadField(checks)
  ? sheetWell(t, [problemLine(t, `Test results not read: ${checks.unread}`), ...receiptParts(t, receipts)])
  : resultsWell(t, [...checks.map(monoSpan), ...receiptParts(t, receipts)]));

// The one line a closed item shows under its title.
function summary(item) {
  if (item.category === "menu") return menuLine(item);
  if (item.category === "merge") return item.missing ? `Proof missing: ${item.missing.fact}. ${item.missing.next}` : textOf(item.reason) ?? firstLine(item.decisionCard ?? "");
  return item.category === "question" ? item.question : textOf(item.reason) ?? "";
}

// A weekly retro's write-up, as Markdown or, where it is carried as plain text, line by line under its note, then its
// card drafts: each as plain lines and never through the Markdown view, so a draft reads exactly as it will be filed.
function retroDetail(t, { key, writeUp, proposals }) {
  const lines = (text) => text.split("\n").map((line) => div().child(line));
  const under = (name, texts) => [mutedLine(t, name), ...texts.flatMap(lines)];
  const draft = ({ n, repository, title, label, type, workstream, problem, build, criteria }) => v_flex().gap(6).children([
    ...lines(`Proposal ${n} for ${repository}`),
    ...lines(`Title: ${title}`),
    ...lines(label === undefined ? `Type: ${type}` : `Label: ${label}`),
    ...(workstream === undefined ? [] : lines(`Workstream: ${workstream}`)),
    ...under("Problem", [problem]),
    ...under("What to build", [build]),
    ...under("Acceptance criteria", criteria),
  ]);
  return [
    ...(typeof writeUp === "string" ? [TextView.markdown(`queue-retro-${key}`, writeUp)] : [mutedLine(t, PLAIN_NOTE), ...lines(writeUp.plain)]),
    ...(proposals.length === 0 ? [mutedLine(t, "No card can be made from this retro.")] : [v_flex().gap(12)
      .child(v_flex().gap(6).child(div().text_size(13).font_semibold().child("Cards you can make"))
        .child(mutedLine(t, "Each card is shown exactly as it will be filed, without formatting or links.")))
      .children(proposals.map(draft))]),
  ];
}

// A project's one local space, undefined where none is open, or why this computer's layout cannot tell.
function coordinatorSpace(board) {
  const layout = machines().find((machine) => machine.name === null)?.layout;
  if (layout === "loading") return { unread: coordinatorUnread("Herdr is still loading this computer's spaces") };
  if (layout !== "ready") return { unread: coordinatorUnread("Herdr reports this computer's layout unavailable") };
  const own = spaces().filter((space) => space.machine === null && [board.repository, board.folder].includes(space.folder));
  if (own.length > 1) return { unread: coordinatorUnread("two spaces open this folder") };
  const [space] = own;
  if (space && !Array.isArray(space.tabs)) return { unread: coordinatorUnread("its tabs cannot be read") };
  return { space };
}

// A project's Coordinator line and its flag, whether it waits on the owner, from the project's board entry: the
// Coordinator pane's most urgent reported status, so a running coordinator never reads as done.
/** @typedef {{ text?: string, word?: string, role?: string, blocked?: boolean }} CoordinatorLine A Coordinator line and its flag. */

/** @returns {CoordinatorLine} */
function coordinatorStatus(board) {
  const { space, unread } = coordinatorSpace(board);
  if (unread) return { text: unread };
  if (!space) return { text: "No Herdr space for this project" };
  const tabs = new Set(space.tabs.filter((tab) => tab?.name === COORDINATOR_TAB).map((tab) => tab.id));
  if (tabs.size === 0) return { text: "No Coordinator tab in this project's space" };
  const states = panes().filter((pane) => tabs.has(pane.tab) && pane.program?.agent === true).map((pane) => pane.status);
  const state = ["blocked", "working", "done", "idle", null].find((status) => states.includes(status));
  return state === undefined ? { text: "Coordinator not running" } : /** @type {CoordinatorLine} */ (COORDINATOR_LINES.get(state));
}

// Opening requires an unambiguous raw tab and pane. The display line can summarize several panes, which cannot
// authorize replacing a stopped Coordinator. A project whose Home could not be read has none to open: its own opener would
// run a program of the clone.
function coordinatorOpenBlock(board) {
  if (board.homeUnread !== undefined) return HOME_UNREAD;
  const { space, unread } = coordinatorSpace(board);
  if (unread) return unread;
  if (!space) return null;
  if (space.tabs.some((tab) => typeof tab?.name !== "string")) return coordinatorUnread("its tabs cannot be read");
  const tabs = space.tabs.filter((tab) => tab.name === COORDINATOR_TAB);
  if (tabs.length === 0) return null;
  const [tab] = tabs;
  if (tabs.length !== 1 || typeof tab.id !== "string" || !tab.id) return coordinatorUnread("its Coordinator tab is ambiguous");
  const matching = panes().filter((pane) => pane?.tab === tab.id);
  const [pane] = matching;
  if (tab.panes !== 1 || matching.length !== 1 || typeof pane.pane !== "string" || !pane.pane
    || typeof pane.terminal !== "string" || !pane.terminal) {
    return coordinatorUnread("its Coordinator pane is ambiguous");
  }
  const { program, status } = pane;
  if (program?.shell === true && program.agent === false && status === null) return null;
  if (program?.shell === false && program.agent === true && COORDINATOR_RUNTIMES.has(program.key)
    && COORDINATOR_LINES.has(status)) return COORDINATOR_OPEN;
  return coordinatorUnread("its Coordinator pane has no recognized program state");
}

// Recheck the collector's optional settings because the mod reads the saved cache without loading queue.mjs.
function coordinatorChoice(board) {
  if (board?.moves !== true || !Array.isArray(board.cards) || board.unreadable !== undefined) return null;
  const choice = board.coordinator;
  if (choice === undefined) return { unread: "Saved default unavailable. Refresh after updating this project's Fabraik release." };
  if (typeof choice?.unread === "string" && oneLine(choice.unread) && Object.keys(choice).length === 1) {
    return { unread: `Saved default unavailable: ${firstLine(choice.unread).slice(0, 500)}` };
  }
  if (choice && Object.keys(choice).length === 2 && COORDINATOR_RUNTIMES.has(choice.runtime) && Array.isArray(choice.installed)
    && choice.installed.length > 0 && choice.installed.every((runtime) => COORDINATOR_RUNTIMES.has(runtime))
    && new Set(choice.installed).size === choice.installed.length
    && choice.installed.includes("antigravity") === (choice.runtime === "antigravity")) return choice;
  return { unread: "Saved default unavailable: the queue returned invalid coordinator settings" };
}

// The Floor stage a board card is drawn in, or null where it is not drawn: a proposed card is Suggested whatever its
// column, and Backlog, a null column and a column with no stage are not drawn.
function floorStage(card) {
  if (card.title.startsWith(PROPOSED)) return "suggested";
  return COLUMN_STAGES.get(card.column) ?? null;
}
const floorRef = (id) => `#${id}`;
const floorTitle = (title) => (title.startsWith(PROPOSED) ? title.slice(PROPOSED.length) : title);
const isToday = (iso) => new Date(iso).toDateString() === localDate();

// The panel cannot load queue.mjs, which checks the board first, so the Floor and the Board check again each field they
// draw.
const isOptionalText = (value) => value === undefined || value === null || typeof value === "string";
const isOutcome = (outcome) => outcome === undefined || outcome === null
  || (typeof outcome === "object" && typeof outcome.unread === "string")
  || (typeof outcome === "object" && typeof outcome.text === "string" && typeof outcome.more === "boolean");
const isCardId = (id) => Number.isSafeInteger(id) && id > 0;
// A card's Show me first marker as queue.mjs admits it: absent where its reader predates it, a boolean, or exactly
// `{ unread: <cause> }`.
const isMarker = (marker) => marker === undefined || typeof marker === "boolean"
  || (typeof marker === "object" && marker !== null && Object.keys(marker).join() === "unread" && typeof marker.unread === "string");
const isFloorCard = (card) => typeof card === "object" && card !== null && isCardId(card.card) && typeof card.title === "string"
  && (card.column === null || typeof card.column === "string")
  && Array.isArray(card.blockers) && card.blockers.every(isCardId)
  && (card.waitsOn === undefined || card.waitsOn === null || TIERS.includes(card.waitsOn))
  && (card.unread === undefined || typeof card.unread === "string")
  && isOutcome(card.outcome)
  && (card.claim === undefined || card.claim === null || (typeof card.claim === "object" && typeof card.claim.machine === "string"
    && (card.claim.runtime === undefined || typeof card.claim.runtime === "string")))
  && isOptionalText(card.worktree)
  && (card.version === undefined || (typeof card.version === "string" && CARD_VERSION.test(card.version)))
  && isMarker(card.showFirst);
const isProject = (board) => typeof board?.repository === "string";
const isMerge = (merge) => typeof merge?.sha === "string" && typeof merge.subject === "string" && typeof merge.at === "string"
  && !Number.isNaN(Date.parse(merge.at));

// A merge's report as `queue.mjs report` prints it, checked field by field before it is drawn: a field the reader could
// not read is `{ unread }`, and each outcome carries only its own fields. Anything else is a report the panel cannot read.
const isText = (value) => typeof value === "string";
// An optional text field as saved, absent where it is not text.
const textOf = (value) => (isText(value) ? value : undefined);
// A field of a cache item as text; anything else throws, since loading the cache does not check it.
function textField(item, field) {
  if (!isText(item[field])) throw new Error(`its ${field} is not text`);
  return item[field];
}
const isUnreadField = (value) => typeof value === "object" && value !== null && isText(value.unread);
const isPlainField = (value) => typeof value === "object" && value !== null && isText(value.plain);
const isReadOr = (value, isRead) => isUnreadField(value) || isRead(value);
const isReportShot = (shot) => typeof shot === "object" && shot !== null && isText(shot.alt) && (isText(shot.path) || isText(shot.unread));
const OUTCOME_FIELDS = new Map([
  ["nothing", (report) => ["when-needed", "on-screen"].includes(report.level)],
  ["waited", (report) => isText(report.waiting)],
  ["disagrees", (report) => Array.isArray(report.holds) && report.holds.every(isText)],
  ["unread", (report) => isText(report.cause)],
]);
const isReport = (report) => typeof report === "object" && report !== null && report.format === 1
  && (report.direct === true || (
    typeof report.pull === "object" && report.pull !== null && isText(report.pull.title) && Number.isSafeInteger(report.pull.number)
    && isText(report.pull.url) && report.pull.url.startsWith("https://")
    && isReadOr(report.card, (card) => typeof card === "object" && card !== null && isText(card.title))
    && isReadOr(report.changed, (changed) => isText(changed) || isPlainField(changed))
    && isReadOr(report.checks, (checks) => Array.isArray(checks) && checks.every(isText))
    && typeof report.noScreen === "boolean"
    && OUTCOME_FIELDS.get(report.outcome)?.(report) === true
    && Array.isArray(report.screenshots) && report.screenshots.every(isReportShot)));

// What a run of `queue.mjs report` gives the sheet: the report it printed, or why the panel cannot read it.
function readReportOutput(stdout) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    report = undefined;
  }
  return isReport(report) ? { report } : { failure: "the queue printed a report this panel cannot read" };
}

const isProofPart = (value) => (isUnreadField(value) ? value.unread !== ""
  : isRecord(value) && isText(value.text) && [value.lines, value.shown].every(Number.isSafeInteger) && value.shown >= 0 && value.shown <= value.lines);
// What a run of `queue.mjs proof` gives the Proof Viewer and a waiting card's sheet: its two parts, the diff's lines told apart once, or why the panel
// cannot read it.
function readProofOutput(stdout) {
  let proof;
  try {
    proof = JSON.parse(stdout);
  } catch {
    proof = undefined;
  }
  if (proof?.format !== 1 || !isProofPart(proof.receipts) || !isProofPart(proof.diff)) return { failure: "the queue printed a proof this panel cannot read" };
  const { receipts, diff } = proof;
  return { receipts, diff: isUnreadField(diff) ? diff : { ...diff, runs: diffRuns(diff.text) } };
}

// A merge sha the queue reads: the twin of the sha half of queue.mjs's `REPORT_KEY`, so a kept report's file name is only
// ever one the queue could have written.
const MERGE_SHA = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
// A kept report's file name: the merge sha and the 32-bit FNV-1a hash of the repository in eight hex characters, so the
// name stays short whatever the repository's path. queue.mjs computes the same name.
function keptReportName(repository, sha) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < repository.length; at += 1) hash = Math.imul(hash ^ repository.charCodeAt(at), 0x01000193);
  return `${sha}-${(hash >>> 0).toString(16).padStart(8, "0")}.json`;
}
// What a report says of its merge: "direct" for a change with no pull request, else its outcome.
const reportOutcome = (report) => (report.direct ? "direct" : report.outcome);

// Herdr's terminal list and program table are checked whole too: a list holding one entry the view cannot read is
// refused, never filtered, so no card shows an agent read from it.
const isProgram = (program) => typeof program === "object" && program !== null && typeof program.name === "string"
  && (program.icon === null || typeof program.icon === "string") && typeof program.tint === "boolean";
const isTerminal = (terminal) => typeof terminal === "object" && terminal !== null && typeof terminal.address === "string"
  && isOptionalText(terminal.name) && isOptionalText(terminal.cwd)
  && (terminal.foreground === undefined || terminal.foreground === null
    || (typeof terminal.foreground === "object" && isOptionalText(terminal.foreground.cwd)))
  && (terminal.report === null || (typeof terminal.report === "object" && typeof terminal.report.state === "string"
    && AGENT_STATES.includes(terminal.report.state)))
  && isProgram(terminal.program) && typeof terminal.program.agent === "boolean";
const isTerminalList = (list) => Array.isArray(list) && list.every(isTerminal);
const isProgramList = (list) => Array.isArray(list) && list.every((program) => isProgram(program) && typeof program.key === "string");

// Whether a folder is a card's job worktree or inside it, after either platform's separator.
const inWorktree = (folder, worktree) => typeof folder === "string" && typeof worktree === "string"
  && (folder === worktree || folder.startsWith(`${worktree}/`) || folder.startsWith(`${worktree}\\`));
const urgency = (terminal) => AGENT_STATES.indexOf(terminal.report?.state ?? null);

// Each card's most urgent tied terminal, by `<repository>#<card>`, from readable boards and a checked terminal list. Only
// this computer's agents take part. A terminal ties to one card at most, by the first of two folder rules that holds,
// boards in cache order: its live folder in a card's job worktree; then its launch folder there. `holders` holds each
// tied terminal with every card whose worktree its deciding folder lies in.
function tieAgents(boards, list) {
  const ties = new Map();
  const holders = new Map();
  for (const terminal of list) {
    if (terminal.address.includes("/") || terminal.program.agent !== true) continue;
    const holding = (folder) => new Set(boards.flatMap((board) => board.cards
      .filter((card) => inWorktree(folder, card.worktree)).map(({ card }) => `${board.repository}#${card}`)));
    const live = holding(terminal.foreground?.cwd);
    const keys = live.size > 0 ? live : holding(terminal.cwd);
    if (keys.size === 0) continue;
    const [key] = keys;
    holders.set(terminal, keys);
    if (!ties.has(key) || urgency(terminal) < urgency(ties.get(key))) ties.set(key, terminal);
  }
  return { ties, holders };
}

// The program a card's claim names: Herdr's own from `programs` (null where Herdr's table was not read), else the
// runtime's name with no icon; null where the claim names no runtime. A program Herdr gives no name is named by the runtime.
function claimProgram(claim, programs) {
  if (typeof claim?.runtime !== "string" || claim.runtime.trim() === "") return null;
  const key = RUNTIME_PROGRAMS.get(claim.runtime);
  const program = programs?.find((entry) => entry.key === key);
  if (program === undefined) return { name: claim.runtime, icon: null };
  return typeof program.name === "string" && program.name.trim() !== "" ? program : { ...program, name: claim.runtime };
}

// A job's four steps in order, and the step each board column and each phase of its delivery label puts it at. A card in any
// other column has started and no more.
const JOB_STEPS = ["Started", "Building", "Proof ready", "Merging"];
const COLUMN_STEPS = new Map([["In progress", 2], ["Awaiting push", 3], ["In review", 4]]);
const PHASE_STEPS = new Map([["waiting", 3], ["stopped", 3], ["open", 4], ["merged", 4]]);
const RUN_START = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// The phase a job's delivery label names: "" where the label is absent or blank, null where it cannot be read.
function deliveryPhase(label) {
  if (label === undefined || label === "") return "";
  try {
    const phase = JSON.parse(label)?.phase;
    return PHASE_STEPS.has(phase) ? phase : null;
  } catch {
    return null;
  }
}

// The job a terminal's labels name, null where the terminal runs none. Any program can set a label, so each is checked for
// shape: `{ unread: true }` where the labels, the card or the run's start cannot be read, and a null `phase` where only the
// delivery label cannot.
/** @returns {{ unread: true } | { unread?: undefined, card: string, runStart: string, phase: string | null } | null} */
function jobRun(terminal, now) {
  if (terminal === undefined) return null;
  const { labels } = terminal;
  if (typeof labels !== "object" || labels === null || Array.isArray(labels)) return { unread: true };
  if (labels["fabraik.role"] !== "job") return null;
  const card = labels["fabraik.card"];
  const runStart = labels["fabraik.runstart"];
  if (typeof card !== "string" || !/^[1-9]\d*$/.test(card)) return { unread: true };
  if (typeof runStart !== "string" || !RUN_START.test(runStart) || !(Date.parse(runStart) <= now)) return { unread: true };
  // Date.parse carries a day its month lacks into the next month, so the time must print back as the label.
  if (new Date(runStart).toISOString() !== runStart.replace("Z", ".000Z")) return { unread: true };
  return { card, runStart, phase: deliveryPhase(labels["fabraik.delivery"]) };
}

// The furthest step a job's board column (undefined where its card was not read) and its phase put it at, or null where
// neither gives one.
function jobStep(column, phase) {
  return Math.max(column === undefined ? 0 : COLUMN_STEPS.get(column) ?? 1, PHASE_STEPS.get(phase) ?? 0) || null;
}

// How long a run has gone on: "under 1m", "42m" or "3h 12m".
function runDuration(runStart, now) {
  const minutes = Math.floor((now - Date.parse(runStart)) / 60000);
  if (minutes < 1) return "under 1m";
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const UNKNOWN_AGENT = { name: "Agent unknown", icon: null };

// The program the newest claim of an item's card names, from the cache's boards; "Agent unknown" where the read gives none:
// the repository on more than one board, a board or card that cannot be read, or a claim naming no runtime.
function itemProgram(item, boards, programs) {
  const matches = boards.filter((entry) => isProject(entry) && entry.repository === item.repository);
  const card = matches.length === 1 && boardCause(matches[0]) === null ? matches[0].cards.find((entry) => String(entry.card) === String(item.card)) : undefined;
  return (card?.unread === undefined ? claimProgram(card?.claim, programs) : null) ?? UNKNOWN_AGENT;
}

// What lights a Floor card, as its kind line and role: its own lit kind, unless another computer holds the card for it, else its agent waiting on the owner; null where neither does. The tile and the row's count both read it, so a card
// counts once whatever lights it.
function floorLight(card, state, parked) {
  if (LIT_KINDS.includes(card.waitsOn) && !(parked && PARKED_KINDS.includes(card.waitsOn))) return { label: LABELS[card.waitsOn], role: KIND_ROLES[card.waitsOn] };
  return state === "blocked" ? { label: AGENT_WAITING, role: "blocked" } : null;
}

// A card's blockers as one line, or null where it has none.
const blockedNote = (card) => (card.blockers.length > 0 ? `Blocked: waits for ${card.blockers.join(", ")}` : null);

// A board card with its stage and the agent that holds it: a card in an agent's stage shows the agent a terminal ties to
// it, else the one its claim names, never a claim the read did not give. `ctx` holds the ties and programs and, where the
// caller draws it, `parked`, the computer that holds each parked card by `<repository>#<card>`.
function stagedCard(board, card, { ties, programs, parked = new Map() }) {
  const stage = floorStage(card);
  const key = `${board.repository}#${card.card}`;
  const machine = parked.get(key);
  if (!AGENT_STAGES.includes(stage)) return { card, stage, agent: undefined, program: null, machine, light: floorLight(card, null, machine !== undefined) };
  const agent = ties?.get(key);
  const program = agent ? agent.program : card.unread === undefined ? claimProgram(card.claim, programs) : null;
  return { card, stage, agent, program, machine, light: floorLight(card, agent?.report?.state, machine !== undefined) };
}

// Herdr's icon for a program at `size`: a one-colour glyph in `colour` or a picture.
const programIcon = (program, colour, size) => (program.tint ? svg(program.icon).size(size).text_color(colour) : image(program.icon).w(size).h(size)).flex_none();

// An agent's name as the 11 word in its line's colour.
const agentWord = (program, colour) => div().text_size(11).text_color(colour).child(program.name);

// An agent's mark: its icon at `size`, its name read by a screen reader and shown as its tooltip; a program with no icon
// is its name as a word.
function agentMark(program, colour, size) {
  if (!program.icon) return agentWord(program, colour);
  return div().flex_none().accessibility_label(program.name).tooltip(program.name).child(programIcon(program, colour, size));
}

// Where a session runs, then its program: Herdr's 13 icon, or its name in words where Herdr gives no icon.
const sourceLine = (t, program, source) => h_flex().min_w(0).items_center().text_color(t.muted)
  .when(Boolean(program.icon), (el) => el.gap(6)).child(source)
  .children(program.icon ? [agentMark(program, t.muted, 13)] : [", ", program.name]);

// A job's bar: four equal segments, the passed steps in done, the current one in working, or in accent at the last, and the
// later ones in selected, announced as "Step 2 of 4, Building".
const stepBar = (t, id, step) => Progress.new(id).value(step * 100 / JOB_STEPS.length).w_full()
  .accessibility_label(`Step ${step} of ${JOB_STEPS.length}, ${JOB_STEPS[step - 1]}`)
  .child(h_flex().w_full().gap(3).children(JOB_STEPS.map((_name, at) => div().flex_1().h(4).rounded(2)
    .bg(at + 1 < step ? t.done : at + 1 > step ? t.selected : step === JOB_STEPS.length ? t.accent : t.working))));

// A Floor tile's or Board card's job: its bar over its step's name, and, at the right of the first line, how long it has run.
const stepLines = (t, id, step) => [stepBar(t, id, step), div().text_size(11).text_color(t.muted).child(JOB_STEPS[step - 1])];
const runTime = (t, duration) => monoSpan(duration).ml_auto().flex_none().text_size(11).text_color(t.dim).accessibility_label(`Running for ${duration}`);

// Why a project's Floor row or Board cannot draw its cards, or null where it can.
function boardCause(board) {
  if (typeof board.unreadable === "string") return `Board unreadable: ${board.unreadable}`;
  const readable = board.unreadable === undefined && Array.isArray(board.cards) && board.cards.every(isFloorCard)
    && new Set(board.cards.map((card) => String(card.card))).size === board.cards.length
    && (board.orderUnread === undefined || typeof board.orderUnread === "string")
    && (board.waitsOnUnread === undefined || (Array.isArray(board.waitsOnUnread) && board.waitsOnUnread.every((part) => typeof part === "string")))
    && (board.merged === undefined || board.merged === null || Array.isArray(board.merged))
    && (board.moves === undefined || board.moves === true)
    && (board.places === undefined || typeof board.places === "boolean");
  return readable ? null : UNREADABLE_ENTRY;
}

// Why the Board's build order cannot be trusted, or null where it can: the cache's own word, else each column's cards,
// null column included, must carry 1, 2, 3 and on in the order the cache lists them.
function orderCause(board) {
  if (typeof board.orderUnread === "string") return board.orderUnread;
  const placed = new Map();
  for (const card of board.cards) {
    const place = (placed.get(card.column) ?? 0) + 1;
    if (card.order !== place) return ORDER_MALFORMED;
    placed.set(card.column, place);
  }
  return null;
}

// When the cache says its read began, as milliseconds, or null where it gives no such time or one later than now.
function readStart(cache) {
  const began = typeof cache.readStartedAt === "string" ? Date.parse(cache.readStartedAt) : NaN;
  return began <= Date.now() ? began : null;
}

// A row's count line: its lit tiles, each card once. Where a card's wait was not read the count is a floor, and a floor
// of none is no line, since that card may need the owner.
function countLine(t, lit, unsure) {
  if (unsure) return lit > 0 ? [div().child(`At least ${lit} need you`)] : [];
  return [lit > 0 ? div().child(`${lit} need you`) : div().text_color(t.dim).child("Nothing for you")];
}

// The focus ring and pointer target stay fixed while the face lifts.
function floorTile(t, button, id, tooltip, tiles, face) {
  return button.tooltip(tooltip).flex_none().flex().flex_col().min_h(24).rounded(8).border_1()
    .border_color(t.foreground + GHOST_ALPHA).focus((s) => s.border_color(t.foreground))
    .when(!tiles.inert, (el) => el.on_hover(tiles.hover(id)))
    .child(face.when(!tiles.inert && tiles.hovered === id, (el) => el.top(-1).border_color(t.muted)));
}

function floorTileFace(t, { role = null, unseen = false, seen = false, parked = false } = {}) {
  const rule = role ?? (unseen ? t.done : seen ? t.border : null);
  return v_flex().relative().overflow_hidden().w_full().gap(4).px(9).py(8).rounded(seen ? 4 : 6).border_1()
    .when(parked, (el) => el.border_dashed())
    .border_color(role ?? (seen ? t.border + GHOST_ALPHA : parked ? t.muted : t.border))
    .bg(role ? faint(t, role) : seen ? t.raised + GHOST_ALPHA : parked ? t.canvas : t.raised)
    .when(rule !== null, (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(seen ? 2 : 3).bg(rule)));
}

// Three 17 px lines at most: the kit has no line clamp, so the rest is cut with no ellipsis.
const tileTitle = (text) => div().text_size(12.5).line_height("17px").max_h(51).overflow_hidden().child(text);

// A card's tile: its kind line where it is lit; its agent's mark and its ref, led on a Building card by the spinner while
// its agent works and ended by how long its job has run, or on the project's next card by that mark; its title; a Building
// card's step; the state line of its tied agent, none where the kind line already says the agent waits or a Building card's
// spinner that it works; its blocked note; and its chips. A parked card no agent lights is dashed on `canvas`. While the
// sheet is open, `tiles.inert` keeps every tile from a press and from Tab; the opening tile keeps the handle focus goes
// back to. Open tab stands over the tile's lower right corner, beside its button: the chips' row ends with an empty place
// its size, which takes a line of its own where the chips leave no room. The reference row wraps, so the time is not cut.
function cardTile(t, repository, { card, stage, agent, program, machine, light, next }, tiles) {
  const role = light ? t[light.role] : null;
  const ref = floorRef(card.card);
  const title = floorTitle(card.title);
  const blocked = blockedNote(card);
  const quiet = role ? t.foreground : t.muted;
  const state = agent?.report?.state ?? null;
  const building = stage === "building";
  const job = building ? tiles.job(repository, card, agent) : null;
  const openTab = job?.openTab ?? null;
  const parked = machine === undefined ? null : `Parked on ${machine}`;
  const tooltip = [`${ref} ${title}`, parked, blocked].filter((part) => part !== null).join(". ");
  const returned = tiles.focus(repository, card.card);
  const id = `${FLOOR_ID}${repository}#${card.card}`;
  const button = Button.new(id).accessibility_label(light ? `${light.label}, ${tooltip}` : tooltip).tab_stop(!tiles.inert)
    .when(!tiles.inert, (el) => el.cursor_pointer().on_click(tiles.open(repository, card.card)))
    .when(returned !== null, (el) => el.track_focus(returned));
  const chips = [
    ...(parked === null ? [] : [parkedChip(t, machine)]),
    ...(building && card.showFirst === true ? [roleChip(t, t.blocked, SHOW_FIRST, false, true)] : []),
  ];
  const face = floorTileFace(t, { role, parked: parked !== null })
    .when(Boolean(light), (el) => el.child(div().text_size(11).font_semibold().child(light.label)))
    .child(h_flex().flex_wrap().items_center().gap(4)
      .when(building && state === "working", (el) => el.child(buildingMark(t)))
      .when(Boolean(program), (el) => el.child(agentMark(program, quiet, 13)))
      .child(div().text_size(11).text_color(t.muted).child(ref))
      .when(next, (el) => el.child(h_flex().ml_auto().flex_none().items_center().gap(4).children(nextMark(t))))
      .when(Boolean(job?.duration), (el) => el.child(runTime(t, job.duration))))
    .child(tileTitle(title))
    .when(building, (el) => el.children(stepLines(t, `${FLOOR_ID}step-${repository}#${card.card}`, job.step)))
    .when(Boolean(agent) && light?.label !== AGENT_WAITING && !(building && state === "working"), (el) => el.child(h_flex().items_center().gap(4)
      .text_size(11).text_color(quiet)
      .when(state === "working", (line) => line.text_color(ink(t, t.working)).child(workingSpinner(t)))
      .child(AGENT_LINES.get(state))))
    .when(Boolean(blocked), (el) => el.child(div().text_size(11).text_color(t.muted).border_l(2).border_color(t.blocked).pl(6).child(blocked)))
    .when(chips.length > 0 || openTab !== null, (el) => el.child(h_flex().flex_wrap().items_center().gap(4)
      .children(chips).when(openTab !== null, (row) => row.child(div().flex_none().w(68).h(24).ml_auto()))));
  const tile = floorTile(t, button, id, tooltip, tiles, face);
  return openTab === null ? tile : v_flex().relative().flex_none().child(tile).child(openTab.absolute().right(11).bottom(10));
}

// Why a board's merge list cannot be drawn, or null where it can.
function mergesCause(merged) {
  if (merged === undefined) return "Merges not in this read";
  if (merged === null) return "Merges not read";
  return merged.every(isMerge) ? null : "Merges unreadable: an entry is not one this view can read";
}

// A readable board's merges of today, or the cause they cannot be told; `readToday` is whether the read is today's.
function mergesToday(board, readToday) {
  const cause = mergesCause(board.merged) ?? (readToday ? null : "Not read today");
  return { cause, entries: cause === null ? board.merged.filter((merge) => isToday(merge.at)) : [] };
}

function mergeTile(t, repository, merge, tiles) {
  const time = clock(merge.at);
  const tooltip = `${time} ${merge.subject}`;
  const id = `${FLOOR_ID}${repository}@${merge.sha}`;
  const button = tiles.opener(id, { repository, sha: merge.sha, at: merge.at }).accessibility_label(tooltip);
  const unseen = isUnseen(repository, merge.sha);
  const face = floorTileFace(t, { unseen, seen: !unseen })
    .child(mergeRow(t, unseen, div().text_size(11).text_color(unseen ? t.muted : t.dim).child(time)))
    .child(tileTitle(merge.subject));
  return floorTile(t, button, id, tooltip, tiles, face);
}

// These lists drive both the stage cells and the totals. An unread project can hide tiles in every stage. `next` marks the
// project's first card in the build order, none where that order is not read.
function floorProject(board, readToday, agents) {
  const cause = boardCause(board);
  if (cause !== null) return { board, cause };
  const cards = board.cards.map((card) => stagedCard(board, card, agents));
  const first = orderCause(board) === null ? cards.find(({ stage }) => stage === "ready") : undefined;
  const staged = cards.map((entry) => ({ ...entry, next: entry === first }));
  const columns = STAGES.map(({ id }) => id === "merged" ? mergesToday(board, readToday)
    : { cause: null, entries: staged.filter(({ stage }) => stage === id) });
  return { board, cause, staged, columns };
}

function floorStageCount(rows, position, missingProject) {
  if (missingProject) return null;
  let count = 0;
  for (const { cause, columns } of rows) {
    if (cause !== null || columns[position].cause !== null) return null;
    count += columns[position].entries.length;
  }
  return count;
}

// The project cell names partial reads; a board that cannot be read has its own row with its cause.
function floorRow(t, { board, cause, staged, columns }, index, { ties, tiles }) {
  const rowId = `${FLOOR_ID}row-${index}`;
  const cell = (column) => TableCell.new(`${rowId}-${column}`, column);
  const stageCell = (column) => cell(column).flex_1().flex_basis(0).min_w(0).flex().flex_col().gap(6).p(8).text_size(12)
    .border_l(1).border_color(t.border);
  const name = folderName(board.repository);
  const coordinator = coordinatorStatus(board);
  const openCoordinator = tiles.openCoordinator(`${FLOOR_ID}coordinator-${index}`, board);
  const project = (lines) => cell(1).flex_none().w(PROJECT_WIDTH).min_w(0).flex().flex_col().gap(6).p(12).text_size(12).relative()
    .when(coordinator.blocked, (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(3).bg(t.blocked)))
    .child(div().min_w(0).text_size(13).font_semibold().tooltip(name).child(name))
    .child(v_flex().items_start().child(coordinatorPill(t, coordinator)))
    .children(lines)
    // The ghost controls' 8 padding and outline hang left of the cell's edge, so their words start where the name does.
    .child(v_flex().mt_auto().ml(-9).pt(6).items_start().children(openCoordinator === null ? [] : [openCoordinator])
      .child(ghostButton(t, `${FLOOR_ID}open-${index}`, "Open board →", tiles.openBoard(board.repository), tiles.inert)
        .accessibility_label(`Open the ${name} board`)));
  const row = TableRow.new(rowId, index + 2).flex().flex_row().w_full().flex_none().bg(t.surface)
    .border_1().border_t(0).border_color(t.border).overflow_hidden();
  if (cause !== null) return row.child(project([])).child(stageCell(2).child(problemLine(t, cause)));
  const { cards, orderUnread } = board;
  const waitsUnread = board.waitsOnUnread ?? [];
  const lit = staged.filter(({ stage, light }) => stage !== null && light !== null).length;
  const details = cards.filter((card) => card.unread !== undefined).map((card) => floorRef(card.card));
  const worktreeUnread = cards.some((card) => card.worktree === undefined);
  const agentsUnread = (ties === null || worktreeUnread) && staged.some(({ stage }) => AGENT_STAGES.includes(stage));
  return row
    .child(project([
      ...countLine(t, lit, details.length > 0 || waitsUnread.length > 0 || agentsUnread),
      ...(orderUnread === undefined ? [] : [problemLine(t, `Order not read: ${orderUnread}`)]),
      ...(waitsUnread.length === 0 ? [] : [problemLine(t, `What cards wait on not read: ${waitsUnread.join(", ")}`)]),
      ...(details.length === 0 ? [] : [problemLine(t, `Details not read: cards ${details.join(", ")}`)]),
      ...(worktreeUnread ? [problemLine(t, `Agents in job worktrees not matched to cards: ${waitsUnread.includes("worktrees")
        ? "the worktree list was not read" : "its queue reader's release predates worktree reading"}`)] : []),
      ...staged.filter(({ card, stage }) => stage === null && card.column !== null && card.column !== "Backlog")
        .map(({ card }) => problemLine(t, `Card ${floorRef(card.card)} is in ${card.column}, which has no stage here`)),
    ]))
    .children(columns.map(({ cause, entries }, position) => {
      const stage = stageCell(position + 2);
      if (cause !== null) return stage.child(problemLine(t, cause));
      if (entries.length === 0) return stage.bg(t.canvas);
      const draw = STAGES[position].id === "merged" ? mergeTile : cardTile;
      return stage.children(entries.map((entry) => draw(t, board.repository, entry, tiles)));
    }));
}

// The fixed header and the scrolling rows share the table's column positions, side borders and insets, so each heading
// starts where the cards beneath it do.
function floorTable(t, projects, readToday, agents, missingProject) {
  const rows = projects.map((board) => floorProject(board, readToday, agents));
  const heads = STAGES.map(({ label, role }, position) => {
    const count = floorStageCount(rows, position, missingProject);
    return TableHead.new(`${FLOOR_ID}head-${position + 2}`, position + 2).flex_1().flex_basis(0).min_w(0).border_l(1).border_color(t.border)
      .child(div().h(2).bg(t[role]))
      .child(h_flex().min_h(24).px(8).py(6).flex_wrap().items_center().gap(7)
        .child(div().min_w(0).text_size(11.5).font_semibold().text_color(t.muted).child(label))
        .when(count !== null, (el) => el.child(countChip(t, t[role], String(count), true))));
  });
  return Table.new(`${FLOOR_ID}grid`).accessibility_label("Floor").row_count(rows.length + 1).column_count(STAGES.length + 1)
    .flex().flex_col().flex_1().min_h(0).w_full()
    .child(TableHeader.new(`${FLOOR_ID}header`).flex_none()
      .child(TableRow.new(`${FLOOR_ID}head`, 1).flex().flex_row().w_full().bg(t.surface).border_1().border_color(t.border)
        .child(TableHead.new(`${FLOOR_ID}head-1`, 1).flex_none().w(PROJECT_WIDTH).accessibility_label("Project"))
        .children(heads)))
    .child(v_flex().id(`${FLOOR_ID}list`).flex_1().min_h(0).overflow_y_scrollbar().pb(14)
      .child(TableBody.new(`${FLOOR_ID}body`).flex().flex_col().w_full()
        .children(rows.map((row, index) => floorRow(t, row, index, agents)))));
}

// The Board column a card is drawn in, or null where it has none: a proposed card is in Backlog whatever its column, as
// is a card with no column.
const boardColumn = (card) => (card.title.startsWith(PROPOSED) ? "backlog" : BOARD_PLACES.get(card.column) ?? null);

// The chip of a card that nothing else gives a state: a proposal's Suggested, Merging in review, else the Board column
// that draws it in that column's role; null where the Board has no column for it.
function stateChip(t, card) {
  if (card.title.startsWith(PROPOSED)) return roleChip(t, t.accent, "Suggested");
  if (card.column === "In review") return roleChip(t, t.working, "Merging");
  const column = BOARD_COLUMNS.find(({ id }) => id === boardColumn(card));
  return column === undefined ? null : roleChip(t, t[column.role], column.label);
}

// The lines above the Board's columns.
const boardNotes = (lines) => v_flex().flex_none().px(16).pt(12).gap(8).children(lines);

// The moves a Board card offers: Move to Ready on a Backlog card or one with no column, which the Board draws in Backlog,
// and on a Ready one Back to Backlog and, from rank 2, Move up. A proposal, a card whose details were not read, one with no version and any card on a board that takes no
// moves have none; a build order that is not read (`ordered` false, `rank` null) withholds Move to Ready and Move up.
function cardMoves(board, card, rank, ordered) {
  if (board.moves !== true || card.version === undefined || card.unread !== undefined || card.title.startsWith(PROPOSED)) return [];
  const number = card.card;
  if (card.column === "Backlog" || card.column === null) {
    return ordered ? [{ move: "ready", label: "Move to Ready", name: `Move card ${number} to Ready`, done: "Moved to Ready" }] : [];
  }
  if (card.column !== "Ready") return [];
  return [
    { move: "backlog", label: "Back to Backlog", name: `Move card ${number} back to Backlog`, done: "Moved back to Backlog" },
    ...(rank > 1 ? [{ move: "up", label: "Move up", name: `Move card ${number} up to place ${rank - 1}`, done: "Moved up" }] : []),
  ];
}

// The Board write a move runs, from its control or a drop: `queue.mjs move` with the card's key, the move, the version
// drawn and, for a place move, the place.
const moveWrite = (key, card, move) => ({
  args: ["move", key, move.move, card.version, ...(move.to === undefined ? [] : [String(move.to)])], label: move.label, done: move.done,
});

// Where a dragged card would land, or null where a release runs nothing: `{ column, before, move }`, `before` being the
// Ready to build place it would go before, `count + 1` for last, and absent on Backlog. The column is the one the pointer
// is inside; a Backlog card lands last in Ready to build and a Ready one in Backlog, each by its own control's move, and a
// Ready one within Ready to build, where `places` holds, before or after the card nearest the pointer, read within one
// list gap of that card's edges, else last. A drop at its own place lands nowhere.
function dragTarget({ from, rank, count, moves, places, pointer, over, near }) {
  if (over === null) return null;
  const { x, y, width, height } = over.bounds;
  if (pointer.x < x || pointer.x > x + width || pointer.y < y || pointer.y > y + height) return null;
  if (from === "backlog" && over.column === "ready") {
    const move = moves.find((each) => each.move === "ready");
    return move === undefined ? null : { column: "ready", before: count + 1, move };
  }
  if (from === "ready" && over.column === "backlog") {
    const move = moves.find((each) => each.move === "backlog");
    return move === undefined ? null : { column: "backlog", move };
  }
  if (from !== "ready" || over.column !== "ready" || !places) return null;
  const banded = near !== null && pointer.y >= near.bounds.y - BOARD_LIST_GAP && pointer.y <= near.bounds.y + near.bounds.height + BOARD_LIST_GAP;
  const before = !banded ? count + 1 : pointer.y < near.bounds.y + near.bounds.height / 2 ? near.rank : near.rank + 1;
  if (before === rank || before === rank + 1) return null;
  const to = before < rank ? before : before - 1;
  return { column: "ready", before, move: { move: "place", to, label: `Move to place ${to}`, done: `Moved to place ${to}` } };
}

// Whether a card offers Show me first: on a board that takes moves, a card the Board draws in Ready to build or In
// progress, a proposal never, whose read gives its marker. A marker not read is then a line in the switch's place.
const offersShowFirst = (board, card) => board.moves === true && card.showFirst !== undefined
  && /** @type {(string | null)[]} */ (["ready", "progress"]).includes(boardColumn(card));

// A Board column: its header, its note, its notice, then its entries, which scroll, or the line saying it has none.
// `count` is a number or its text, or null where the column cannot say how many it holds; `action` is a control that ends
// the header; `footer` is a control in the slot below the list; the data's `empty` replaces the column's empty line, and null leaves it out. `drop`, on a column a card can
// be dragged to, is `{ marked, move, release }`: whether a dragged card would land in it, which draws its outline and its
// list's fill in `accent`, and the handlers that follow the pointer over it and take the release.
/**
 * @param {Handle} t
 * @param {{ id: string, label: string, role: string, note?: string, empty: string }} column
 * @param {{ count: number | null, list: Handle[], scroll?: Handle, notice?: Handle | null, empty?: string | null, action?: Handle | null, footer?: Handle | null }} entries
 * @param {{ marked: boolean, move: unknown, release: unknown } | null} [drop]
 */
function kanbanColumn(t, { id, label, role, note, empty: columnEmpty }, { count, list, scroll, notice, empty = columnEmpty, action = null, footer = null }, drop = null) {
  return v_flex().id(`${BOARD_ID}column-${id}`).flex_1().flex_basis(0).min_w(214).min_h(0).rounded(8).bg(t.surface).border_1().border_t(0)
    .border_color(drop?.marked ? t.accent : t.border).overflow_hidden()
    .when(drop !== null, (el) => el.on_mouse_move(drop?.move).on_mouse_up("left", drop?.release))
    .child(div().flex_none().h(2).bg(t[role]))
    .child(v_flex().flex_none().px(10).pt(8).pb(7).gap(3).border_b(1).border_color(t.border)
      .child(h_flex().min_h(24).flex_wrap().items_center().gap(7)
        .child(div().text_size(11).font_semibold().text_color(t.muted).accessibility_label(label).child(label.toUpperCase()))
        .when(count !== null, (el) => el.child(countChip(t, t[role], String(count), true)))
        .when(action !== null, (el) => el.child(div().flex_1()).child(action)))
      .when(Boolean(note), (el) => el.child(mutedLine(t, note).text_size(11).text_color(t.dim))))
    .when(Boolean(notice), (el) => el.child(notice.flex_none().text_size(11.5).px(12).pt(8)))
    .child(v_flex().id(`${BOARD_ID}list-${id}`).flex_1().min_h(0).overflow_y_scrollbar().p(8).gap(BOARD_LIST_GAP)
      .when(scroll !== undefined, (el) => el.track_scroll(scroll))
      .when(drop?.marked === true, (el) => el.bg(faint(t, t.accent)))
      .children(list.length === 0 && empty !== null ? [mutedLine(t, empty)] : list))
    .when(footer !== null, (el) => el.child(div().flex_none().px(8).py(6).border_t(1).border_color(t.border).child(footer)));
}

// A Ready card's place in the build order, a monospace digit: rank 1 on a tint of the Ready role in its text shade,
// outlined in it, the others in the foreground on `surface` outlined in `border`.
const rankBadge = (t, rank) => div().flex_none().size(20).rounded(5).flex().items_center().justify_center().font_family(monoFace())
  .text_size(11).font_semibold().text_color(rank === 1 ? ink(t, t.ansi5) : t.foreground).border_1()
  .border_color(rank === 1 ? t.ansi5 : t.border).bg(rank === 1 ? tint(t, t.ansi5) : t.surface).child(String(rank));

// The mark of a project's next card: its rank badge, then "Next".
const nextMark = (t) => [rankBadge(t, 1), div().text_size(10).font_bold().text_color(ink(t, t.ansi5)).accessibility_label("Next").child("Next")];

// Whether one of `texts`, what a card or merge is known by, holds `search`, a lower-case text, as it stands: never a pattern.
const holdsText = (search, texts) => texts.some((text) => text.toLowerCase().includes(search));

// How the record of a merge whose report ended as `outcome` stands, as the badge of its Merged entry: none where it adds up.
function recordBadge(t, outcome) {
  if (outcome === "disagrees") return [roleChip(t, t.blocked, "Disagrees", false, true).tooltip("Merged, but its record does not add up")];
  if (outcome !== undefined && outcome !== "unread") return [];
  return [mutedLine(t, outcome === undefined ? "Record not checked yet" : "Record not read").text_size(10.5)];
}

// A sentence as one child per word, each keeping the space after it: Herdr's wrapping row breaks only between children.
const words = (text) => text.match(/\S+\s*/g);

// The note on an In review card that its switch does not stop a queued merge: a box on `popover` outlined in `border`, in
// 11 muted with the control that does in semibold.
const queuedNote = (t) => h_flex().flex_wrap().px(7).py(6).rounded(5).bg(t.popover).border_1().border_color(t.border).text_size(11).text_color(t.muted)
  .children(words("If its merge is already queued, Show me first does not stop it: use "))
  .child(div().font_semibold().child("Disable ")).child(div().font_semibold().child("auto-merge ")).children(words("on its pull request"));

// Opens `view` over the window in Herdr's one window overlay of this key, so a view opened while another shows takes its
// place there. `fresh` props ask the view to read as it opens, whatever read it finds.
function openView(view, repository, fields = {}) {
  openOverlay({ mod: PANEL_MOD, props: { view, repository, ...fields }, kind: "window", key: "fabraik-queue-view", width: 0.94, height: 0.9 });
}

// What `queue.mjs settings-read` printed, checked as far as the Settings view draws it: `{ readAt, cap, projects }`, the cap
// holding a `value` or a `problem`, each project its repository and folder.
const isSettingsRead = (read) => typeof read?.readAt === "string" && isTime(read.readAt) && typeof read.cap === "object" && read.cap !== null
  && Array.isArray(read.projects) && read.projects.every((project) => typeof project?.repository === "string" && typeof project.folder === "string");
const editableProject = (project) => project.problem === undefined && project.governingHome === undefined;
const homeGuidance = (project) => `Manage seats and workflow settings in the Home at ${project.governingHome}.`;
// A cap is `off` or a whole number from 1.
const CAP_VALUE = /^(off|[1-9]\d*)$/;
const CAP_PROBLEM = "Problem: the cap is a whole number from 1, or off.";
// The Settings view's words for a runtime, an effort level and a model: a Claude seat saves an alias
// and Claude Code picks its version, so its name carries none; `fable` and a Codex model keep their id.
const runtimeName = (runtime) => COORDINATOR_RUNTIMES.get(runtime) ?? runtime;
const EFFORT_NAMES = new Map([["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Max"]]);
const effortName = (effort) => EFFORT_NAMES.get(effort) ?? effort;
const modelName = (runtime, model) => (runtime === "claude" && model !== "fable" ? `Claude ${model.charAt(0).toUpperCase()}${model.slice(1)}` : model);
// The setting a runtime saves its effort as, of the names its schema lists.
const effortSetting = (names) => (names.includes("effort") ? "effort" : "model_reasoning_effort");
const SEATS_SAVE = "seats save";
const ALIAS_NOTE = "Claude Code picks the version when a job starts, normally the newest your account offers.";
const UNDO_NOTE = "Undo puts the old values back as unsaved edits.";
const PIN_NOTE = "Applies to next jobs; running jobs stay pinned.";
const listWords = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
// A seat's identity across reads, its draft's key.
const seatKey = (repository, seat) => JSON.stringify([repository, seat.runtime, seat.seat]);
const settingNames = (project, seat) => project.schema.seats[seat.runtime].settings;
// A seat's values on main: its shipped values under its saved override.
const savedValues = (seat) => ({ ...seat.shipped, ...seat.override });
// The settings of `draft` that differ from what main holds for `seat`.
const unsavedPart = (seat, draft) => {
  const saved = savedValues(seat);
  return Object.fromEntries(Object.entries(draft).filter(([name, value]) => String(value) !== String(saved[name])));
};
// Values compare as text, since a draft's turns are the box's text.
const sameValues = (names, a, b) => names.every((name) => String(a[name]) === String(b[name]));
// The runtime a project's scope shows: the one chosen where the project runs it, else its first.
const shownRuntime = (project, chosen) => (project.runtimes.includes(chosen) ? chosen : project.runtimes[0]);
const NOT_CONFIRMED = "Save not confirmed: Refresh to see whether main changed before Retry.";
// The project settings the view offers besides seats, in four groups, each in the order it is drawn and sent. The add-ons
// are staged as text: the runtimes as the operand `settings-pull` takes, `claude`, `codex` or `claude,codex`.
const ADDON_RUNTIMES = ["claude", "codex"];
const ADDON_GROUP = { id: "addons", name: "Add-ons", note: "Changed by pull request with your sign-off.",
  keys: ["runtimes", "herdr", "greptile", "docsSite", "crossFamilyReview"] };
const CHOICE_GROUPS = [
  { id: "fresh", name: "Fresh jobs", note: "The next fresh start reads this.", keys: ["defaultJobRuntime"] },
  { id: "routes", name: "Review routes", note: "Running jobs read this at their next review.", keys: ["supplementalReviewer", "claudeReviewFallback"] },
  { id: "gates", name: "Owner gates", note: "Running jobs read this at delivery.", keys: ["waitForOwner", "planApproval"] },
  ADDON_GROUP,
];
const CHOICE_LABELS = new Map([["defaultJobRuntime", "Default job runtime"], ["supplementalReviewer", "Supplemental reviewer"], ["claudeReviewFallback", "Antigravity Claude fallback"],
  ["waitForOwner", "Wait for you"], ["planApproval", "Plan approval"], ["runtimes", "Runtimes"], ["herdr", "Herdr"], ["greptile", "Greptile"],
  ["docsSite", "Docs site"], ["crossFamilyReview", "Cross-family review"]]);
const ON_OFF = new Map([[true, ["On"]], [false, ["Off"]]]);
const JOBS_KEPT = "Resumed jobs keep their runtime. A Home's setting covers the projects it runs.";
// Each value of a toggled setting, with its word and its help line.
const CHOICE_WORDS = {
  defaultJobRuntime: new Map(/** @type {[string | null, string[]][]} */ ([
    [null, ["Default", `A fresh job uses its coordinator's runtime. Under Antigravity it uses Claude Code, or Codex where Claude Code is not installed. ${JOBS_KEPT}`]],
    ...ADDON_RUNTIMES.map((runtime) => [runtime,
      [runtimeName(runtime), `A fresh job starts on ${runtimeName(runtime)} unless that start names another runtime or model. ${runtime === "codex" ? "A worker machine runs Claude Code jobs only. " : ""}${JOBS_KEPT}`]]),
  ])),
  waitForOwner: new Map([["always", ["Always", "Every finished card waits for your yes."]],
    ["on-screen", ["On screen", "A card waits when its change shows on screen. Any other merges on its evidence."]],
    ["when-needed", ["When needed", "A card merges on its evidence unless a wait reason holds."]]]),
  planApproval: new Map([[true, ["Required", "Each plan waits for your approval before anything is built."]],
    [false, ["Off", "Builds start without your approval of the plan."]]]),
  herdr: ON_OFF,
  greptile: ON_OFF,
  docsSite: new Map([["off", ["Off"]], ["local", ["Local"]], ["online", ["Online"]]]),
  crossFamilyReview: ON_OFF,
};
const PULL_NOTE = "requires protected PR + owner approval";
const NEON_MODEL = "gemini-4-neon-high";
// What main holds for `key`, as the reader's choices name a value: a fallback's model, a supplemental reviewer's runtime,
// null for neither.
const savedChoice = ({ values }, key) => (key === "claudeReviewFallback" ? values[key]?.model ?? null
  : key === "supplementalReviewer" ? values[key]?.runtime ?? null
    : key === "runtimes" ? ADDON_RUNTIMES.filter((runtime) => values.runtimes.includes(runtime)).join(",") : values[key]);
// The seats of a runtime that is on in main whose saved override keeps it on, in the read's order.
const keepingSeats = (project, runtime) => (savedChoice(project, "runtimes").split(",").includes(runtime)
  ? project.seats.filter((seat) => seat.runtime === runtime && Object.keys(seat.override).length > 0).map(({ seat }) => seat) : []);
// The words for a value of `key`, whether a choice's or the settings file's own.
function choiceText(key, value) {
  if (key === "runtimes") return (Array.isArray(value) ? value : String(value).split(",")).map(runtimeName).join(", ");
  if (key === "claudeReviewFallback") return value?.model ?? value ?? "Off";
  if (key !== "supplementalReviewer") return CHOICE_WORDS[key].get(value)?.[0] ?? String(value);
  if (value === null) return "Default seat";
  return `${value.model ?? NEON_MODEL} on Antigravity`;
}
// The reader's judgement of a value main does not hold: only its tier 2 goes straight to main.
const judgedChoice = (project, key, value) => project.choices.find((choice) => choice.key === key && choice.value === value);
const needsPull = (project, key, value) => value !== savedChoice(project, key) && judgedChoice(project, key, value)?.tier !== 2;
const choiceOperand = ({ key, to }) => `${key}=${to ?? (key === "claudeReviewFallback" ? "off" : "default")}`;
// A fallback value is its model, a hyphen and its effort.
function fallbackParts(value) {
  const at = value.lastIndexOf("-");
  return { model: value.slice(0, at), effort: value.slice(at + 1) };
}
// "claude-opus-5-5" as "Claude Opus 5.5".
function fallbackName(model) {
  const parts = model.split("-");
  const isNumber = (part) => /^\d+$/.test(part);
  return [...parts.filter((part) => !isNumber(part)).map((part) => part.charAt(0).toUpperCase() + part.slice(1)), parts.filter(isNumber).join(".")].join(" ").trim();
}
/** @param {Choice} choice */
const isTightening = ({ direction }) => direction === "tighten";
const choiceLabels = (choices) => listWords(choices.map(({ key }) => CHOICE_LABELS.get(key)));
// Changes as "<Label>: <from> to <to>." sentences, the words a pull request line and the add-ons editor share.
const changeText = (changes) => `${changes.map(({ key, from, to }) => `${CHOICE_LABELS.get(key)}: ${choiceText(key, from)} to ${choiceText(key, to)}`).join(". ")}.`;
const flowKey = (project, group) => JSON.stringify([project.repository, group.id]);
const SAVE_CHOICES = "Save to main";
const BRANCH_WORK = "This draft holds only the settings change. Its checks cannot pass until a job follows \"Settings chosen at install\" in the update guide on its branch.";
const LAST_RUNTIME = "A project runs at least one runtime. Cross-family review needs both, so it is off.";
const OPEN_PULL = "Open protected settings pull request";
const asSentence = (text) => `${text.replace(/\.$/, "")}.`;
// Each settings pull request state's dot role and its words after "Pull request #<n> "; a pending one goes by its hold,
// and a merged one main does not yet show by whether it names a change.
const PULL_LINES = {
  owed: ["ansi5", "opened — Pending (awaiting owner approval). Applied once read back from main."],
  none: ["ansi5", "opened, pending. Applied once read back from main."],
  unknown: ["ansi5", "opened, pending. This release cannot tell whether it needs your approval. Applied once read back from main."],
  approved: ["ansi5", "approved, waiting to merge. Applied once read back from main."],
  unconfirmed: ["working", "opened, but its content could not be confirmed. Refresh to read it."],
  applied: ["done", "applied. Read back from main."],
  "merged-not-read-back": ["working", "merged, but main does not hold this change. A later change may have replaced it."],
  "merged-unread": ["working", "merged. Refresh to read it back from main."],
  closed: ["muted", "closed without merging. Nothing changed."],
};
// The key of a read pull request's line in PULL_LINES. A merged one main does not hold has not been read back from main yet
// only where it names no change and `other` is not true; the queue prints `other` for a change outside the panel's settings,
// which Refresh cannot read back, so that one keeps the merged-not-read-back line.
function pullKind({ state, hold, changes = [], other }) {
  if (state === "pending") return hold ?? "none";
  return state === "merged-not-read-back" && changes.length === 0 && other !== true ? "merged-unread" : state;
}
// The pull requests opened, or last read pending, unread or merged and not yet read back, of each repository. It outlives a
// view, so one opened again asks for a pull request that has since left the open list.
/** @type {Map<string, Set<number>>} */
const pendingPulls = new Map();
function pendingOf(repository) {
  const held = pendingPulls.get(repository) ?? new Set();
  pendingPulls.set(repository, held);
  return held;
}
// What `queue.mjs settings-pull` or `settings-undo` printed: the pull request's number, null where its branch was pushed and
// no pull request was seen, whether the push itself may have landed (`unsure`), and whether its branch needs more work;
// undefined for no receipt.
function pullReceipt(stdout) {
  try {
    const { pull, unconfirmed = false, unsure = false, warning = null, branchWork = false } = JSON.parse(stdout);
    return (pull === null || Number.isInteger(pull)) && (warning === null || typeof warning === "string")
      ? { number: pull, unconfirmed: unconfirmed === true, unsure: unsure === true, warning, branchWork: branchWork === true } : undefined;
  } catch {
    return undefined;
  }
}
// What `queue.mjs settings-pulls` printed, or undefined.
function pullsRead(stdout) {
  try {
    const { pulls, more = 0 } = JSON.parse(stdout);
    return Array.isArray(pulls) && pulls.every((pull) => Number.isInteger(pull?.number) && (typeof pull.problem === "string" || Array.isArray(pull.changes)))
      ? { pulls, more } : undefined;
  } catch {
    return undefined;
  }
}
// A seat's turns are a whole number from 1, and at most its cap where it has one.
const turnsFit = (text, cap) => /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)) && (typeof cap !== "number" || Number(text) <= cap);
// What `queue.mjs settings-save` printed: the commit saved, null where there was nothing to save, with the warning of a
// save the writer confirmed and then reported a problem after, null for none, whether the save can be undone, and the value
// each seat change replaced, by its `seat.<runtime>.<seat>.<setting>`, none where they are not known; undefined
// for no receipt.
function saveReceipt(stdout) {
  try {
    const { saved, warning = null, undo = false, replaced = {} } = JSON.parse(stdout);
    return (saved === null || (typeof saved === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(saved)))
      && (warning === null || typeof warning === "string") ? { commit: saved, warning, undo: undo === true, replaced } : undefined;
  } catch {
    return undefined;
  }
}

// Whether an optional list of problems or unread names is absent or empty.
const noneListed = (list) => list === undefined || (Array.isArray(list) && list.length === 0);
const repeatsRepository = (boards) => new Set(boards.map((board) => board?.repository)).size !== boards.length;

// Whether a loaded cache may be drawn instead of reading again: nothing in it is a problem, unread, repeated, failed or
// not drawn.
function cleanRead(cache) {
  return problemTexts(cache).length === 0 && cache.digestUnread.length === 0 && cache.failedRead === undefined
    && noneListed(cache.machineProblems)
    && Array.isArray(cache.boards) && !repeatsRepository(cache.boards)
    && cache.boards.every((board) => isProject(board) && boardCause(board) === null
      && orderCause(board) === null
      && board.waitsOnUnread === undefined && noneListed(board.problems)
      && mergesCause(board.merged) === null && coordinatorChoice(board)?.unread === undefined
      && board.cards.every((card) => boardColumn(card) !== null && card.unread === undefined && card.worktree !== undefined
        && typeof card.showFirst !== "object" && typeof card.outcome?.unread !== "string"));
}

// Whether a cache's read began under 30 seconds ago; a read with no start the panel can trust is never young.
const REUSE_MS = 30_000;
function young(cache) {
  const began = readStart(cache);
  return began !== null && Date.now() - began < REUSE_MS;
}

/** @typedef {{ checking?: boolean, reading?: boolean, failure?: string, report?: any }} ReportState What a merge sheet's report read gave; any because the report is parsed JSON that `isReport` checks field by field. */
/** @typedef {any} SettingsRead The parsed `queue.mjs settings-read` output, which `readSettings` checks field by field; any because it is parsed JSON. */
/** @typedef {{ read: SettingsRead | null, failure: string | null, reading: boolean, scope: string | null, box: Handle, capRead: string | null,
 *   saving: boolean, attempt: string | null, receipt: boolean, capProblem: string | null, saveFailure: string | null,
 *   runtime: string | null, changedOnly: boolean, open: { repository: string, runtime: string, seat: string } | null,
 *   escaped: { repository: string, runtime: string, seat: string } | null, turns: Handle | null, drafts: Map<string, Record<string, unknown>>, seatSave: SeatSave | null,
 *   choices: Map<string, Record<string, ChoiceValue>>, flows: Map<string, ChoiceFlow>, held: Map<string, HeldPull>, pulls: Map<string, ProjectPulls>, landed: string | null,
 *   editing: string | null, branchWork: Set<string>, scopeFolder: string | null }} SettingsState The Settings view's state: `scope` the repository of the project shown, null for This machine, which stays the scope where a read no longer lists the project; `scopeFolder` the folder name that project was last read under; `editing` the repository whose add-ons editor is open, `branchWork` the `<repository>#<number>` of each pull request whose opening receipt said its branch needs more work. */
/** @typedef {string | boolean | null} ChoiceValue A setting's value as the reader's choices name it. */
/** @typedef {{ key: string, from: ChoiceValue, to: ChoiceValue, tier?: number, direction?: string | null }} Choice A staged choice: main's value, the one chosen and the reader's judgement of it, none where it gave none. */
/** @typedef {{ running: string | null, receipt: { commit: string, warning: string | null, undo: boolean, sent: Choice[] } | null, failure: { step: "save" | "open" | "undo", line: string, waiting: boolean } | null, warning: string | null }} ChoiceFlow What a group's latest press is doing or ended with: `running` its words while it runs, `receipt` the save that stands, `failure.waiting` until a read has given every pull request it lists, `warning` a problem reported after a pull request was opened. */
/** @typedef {{ line: string, waiting: boolean }} HeldPull A group's pull request that may be open though none was seen: its line, and `waiting` until a read has given every pull request it lists. */
/** @typedef {any} SettingsPull A pull request of `queue.mjs settings-pulls`, or one just opened; any because it is parsed JSON, which `pullsRead` checks. */
/** @typedef {{ pulls: SettingsPull[], more: number, failure: string | null, due: boolean }} ProjectPulls A project's settings pull requests as last read: how many more are open, why the latest read failed, and whether a Refresh has asked for another. */
/** @typedef {{ repository: string, saving: boolean, commit: string | null, warning: string | null, failure: string | null, unconfirmed: boolean, changes: { key: string, name: string, from: unknown, to: unknown }[] }} SeatSave A project's seat save: running, or what it ended with; `changes` each setting it saved, by its seat's `seatKey`, with the value it replaced, undefined where that is not known, and the one sent, none until it lands; `warning` where the writer confirmed the save and then reported a problem; `unconfirmed` where the panel's command limit ended it with no result, so main may or may not hold it. */
/** @typedef {{ reading?: boolean, failure?: string, receipts?: any, diff?: any }} ProofRead What a `queue.mjs proof` run gave; any because each part is parsed JSON that `isProofPart` checks. */
/** @typedef {{ key: string, version: string, tab: string, at: number | null, read: ProofRead | null }} Proof The Proof Viewer's state for one card at one version. */
/** @typedef {{ shots: { path: string, label: string }[], at: number, fit: boolean, box: { width: number, height: number } | null }} Lightbox The Lightbox's state. */
/** @typedef {any} Handle A focus handle, task or other object Herdr's kit hands the panel, which ships no declarations; any because Herdr's kit has no types. */
/** @typedef {{ key: string, board: { repository: string }, card: { card: unknown }, from: string | null, rank: unknown, count: number, moves: unknown, places: boolean, at: { x: number, y: number }, pointer: unknown,
 *   over: { column: unknown, bounds: unknown } | null, near: { rank: unknown, bounds: unknown } | null, target: { column: string, before?: unknown, move: unknown } | null }} Drag The Board card being dragged. */

export default class Queue extends View {
  init(_props, cx) {
    this.home = appHome();
    const view = props()?.view;
    this.view = ["decisions", "floor", "board", "settings", "lightbox"].includes(view) ? view : "panel";
    // The project the Board draws, as its props name it; anything but text names none.
    this.repository = props()?.repository;
    // The overlay this copy is drawn in, or null for the panel in its place in the layout.
    this.overlay = props()?.overlay ?? null;
    /** @type {{ kind: string, cache?: any, error?: string }} any because the cache is the collector document, parsed JSON read field by field. */
    this.state = { kind: "loading" };
    this.refreshing = false;
    this.refreshAgain = false;
    // This copy's reads, numbered from 1 as they begin: the latest begun, the last to end, the last to succeed and the
    // identifier its refresh printed (null where it printed none), all 0 or null for none; the last to succeed and then
    // finish its load; the last to end and finish its load, succeeded or not; and its loads begun, with the latest one's promise.
    /** @type {number} */
    this.reads = 0;
    /** @type {number} */
    this.ended = 0;
    /** @type {number} */
    this.landed = 0;
    /** @type {string | null} */
    this.landedId = null;
    /** @type {number} */
    this.drawn = 0;
    /** @type {number} */
    this.settled = 0;
    /** @type {number} */
    this.loads = 0;
    /** @type {Promise<void> | undefined} */
    this.loading = undefined;
    // By the ask of each review question the Inbox read the queue for: that read's number and when it was asked. Kept for
    // as long as the panel is, so an ask that leaves and returns is not read for twice.
    /** @type {Map<string, { read: number, at: number }>} */
    this.askReads = new Map();
    this.clearing = false;
    this.refreshFailure = null;
    this.clearFailure = null;
    // Per item key: the button pressed while a command runs, and the line saying why the last press was refused.
    /** @type {Map<string, string>} */
    this.running = new Map();
    /** @type {Map<string, string>} */
    this.failures = new Map();
    /** @type {Map<string, { text: string, pending?: boolean, problem?: boolean }>} */
    this.coordinatorOpens = new Map();
    // The handled cards and delivery failures the shared stores could not take, which last as long as this copy.
    /** @type {Record<string, Map<string, any>>} any because a record is what the stores hold, checked as it is read. */
    this.unstored = { [HANDLED.key]: new Map(), [FAILURES.key]: new Map() };
    // One InputState per merge answer box and answerable question, by `<key>@<version>`; the draft keys whose input
    // holds the keyboard, each with the item and question index that made the draft; and the questions whose draft a
    // changed version cleared.
    /** @type {Map<string, Handle>} */
    this.drafts = new Map();
    /** @type {Map<string, { item: any, index: number }>} any because an item is the parsed queue read the panel checks field by field. */
    this.typing = new Map();
    /** @type {Set<string>} */
    this.replaced = new Set();
    // The labels picked for each question of a waiting menu that takes several, by draft key; and the item keys of the asks whose
    // answer this panel sent, which read as sent at once, before the next read.
    /** @type {Map<string, Set<string>>} */
    this.chosen = new Map();
    /** @type {Set<string>} */
    this.sent = new Set();
    // `<key>#<proposal>` of each retro proposal this panel made a card and no read has yet shown as one.
    /** @type {Set<string>} */
    this.picks = new Set();
    // The key of the card the Decisions view selects, first the one its props name, or null for the first waiting card;
    // `selectedItem` resolves it.
    /** @type {string | null} */
    this.selected = props()?.item ?? null;
    // The Decisions rail: whether it lists the handled cards, the repository its waiting cards are filtered to, or null for
    // every project; and the project list's state and its highlighted row, there and on the Board.
    this.handledListed = false;
    /** @type {string | null} */
    this.project = null;
    this.projectsOpen = false;
    this.projectAt = 0;
    // The Board's search box, null in another view, and whether it holds the keyboard.
    /** @type {Handle | null} */
    this.search = this.view === "board" ? this.newSearch() : null;
    this.searchFocused = false;
    // The view's scroll handle, which the Settings column and the project list track, brings a row into view: Herdr's scroll does not follow the
    // keyboard, so a row asks for itself when Tab moves it.
    this.scroll = ScrollHandle.new();
    // The key of the rail card that j or k selected and the next draw brings into view, or null.
    /** @type {string | null} */
    this.railSought = null;
    // Whether the Inbox's Handled today line is open on its rows.
    this.handledOpen = false;
    // The versioned keys of the items whose verification receipt is open.
    /** @type {Set<string>} */
    this.receiptsOpen = new Set();
    // Whether the Board's Coordinator controls are open, which lasts only for this opening; they start open where Close in
    // Settings returns here, and their Project settings then takes the keyboard.
    this.controlsOpen = this.view === "board" && props()?.controls === true;
    /** @type {Handle | null} */
    this.shortcutFocus = null;
    this.focusHandle = cx.focus_handle();
    // The areas that scroll in Decisions, and the Lightbox's picture at 100%, each with a handle of its own, since a handle
    // brings only a direct child of its area into view; `shown`, which `showTop` keeps for all but the rail and the merged
    // rows: what the area showed when last drawn, null where it was not drawn; and, for the four that `scrollFrame` draws, the
    // focus handle of the frame and the place of its marker, `at`.
    const area = (/** @type {Handle} */ focus) => ({ scroll: ScrollHandle.new(), shown: null, focus, at: TOP });
    const framed = () => area(cx.focus_handle());
    /** @type {Record<string, { scroll: Handle, shown: string | null, focus: Handle, at: { x: number, y: number } }>} */
    this.areas = { rail: area(null), reading: framed(), footer: area(null), proof: framed(), merged: area(null), diff: framed(), picture: framed() };
    // The handles of the Decisions and Board project select's control and list, made here so that the control is a Tab stop
    // before its first press. Null in another view.
    /** @type {{ trigger: Handle, list: Handle } | null} */
    this.projectsFocus = ["decisions", "board"].includes(this.view) ? { trigger: cx.focus_handle(), list: cx.focus_handle() } : null;
    // The Tab trap of the Settings view, Decisions and the Lightbox: the view, its first control (the Decisions button in
    // Settings, the Floor button in Decisions, Fit in the Lightbox) and the end stop after its last. Settings
    // alone has the Edit or Collapse control that a seat's press and Esc give the keyboard to, and the result a group's press ended with. Null in another view.
    const trapped = this.view === "settings";
    const trap = trapped || this.view === "decisions" || this.view === "lightbox";
    this.settingsFocus = trapped ? cx.focus_handle() : null;
    this.trapFirst = trap ? cx.focus_handle() : null;
    this.trapEnd = trap ? cx.focus_handle() : null;
    this.seatReturn = trapped ? cx.focus_handle() : null;
    this.resultFocus = trapped ? cx.focus_handle() : null;
    // The add-ons button Esc and Cancel give the keyboard to, and the editor's toggles that opening it can. Each toggle keeps
    // its own handle, since one that moved to another toggle would take the keyboard with it.
    this.addonReturn = trapped ? cx.focus_handle() : null;
    const toggleFocus = () => (trapped ? cx.focus_handle() : null);
    /** @type {Record<string, Handle>} */
    this.addonFocus = { claude: toggleFocus(), codex: toggleFocus(), herdr: toggleFocus() };
    // Herdr gives an opened window no keyboard, so an overlay copy takes it, for Esc, and in Settings for Tab.
    if (this.overlay !== null) (this.settingsFocus ?? this.focusHandle).focus();
    // Herdr moves focus on Tab by a binding no key handler hears; these, in the sheet's, the Settings view's, Decisions'
    // and the Lightbox's own deeper contexts, run first. The paste shortcuts, which Herdr binds only to its terminals,
    // run the panel's own paste. A reload binds them again, which changes nothing.
    cx.bind_keys([
      { keystroke: "ctrl-shift-v", action: PASTE, context: PANEL_CONTEXT },
      { keystroke: "shift-insert", action: PASTE, context: PANEL_CONTEXT },
      { keystroke: "tab", action: SHEET_NEXT, context: SHEET_CONTEXT },
      { keystroke: "shift-tab", action: SHEET_PREV, context: SHEET_CONTEXT },
      { keystroke: "tab", action: SETTINGS_NEXT, context: SETTINGS_CONTEXT },
      { keystroke: "shift-tab", action: SETTINGS_PREV, context: SETTINGS_CONTEXT },
      { keystroke: "tab", action: DECISIONS_NEXT, context: DECISIONS_CONTEXT },
      { keystroke: "shift-tab", action: DECISIONS_PREV, context: DECISIONS_CONTEXT },
      { keystroke: "tab", action: LIGHTBOX_NEXT, context: LIGHTBOX_CONTEXT },
      { keystroke: "shift-tab", action: LIGHTBOX_PREV, context: LIGHTBOX_CONTEXT },
    ]);
    // Each opening's return handle is also its identity for delayed motion callbacks.
    this.sheetOpen = false;
    this.sheetClosing = false;
    /** @type {number | null} */
    this.sheetOpenedAt = null;
    // The number of the read that answers the open card sheet.
    /** @type {number} */
    this.sheetRead = 0;
    this.opener = null;
    // The last proof read a card's sheet began for a waiting merge and the version it reads, or null before the first.
    // Each read takes a new object, so a late reply lands in the old one and is dropped.
    /** @type {{ version: string, read: ProofRead | null } | null} */
    this.sheetProof = null;
    this.sheetFocus = null;
    this.sheetReturn = null;
    this.returnDrawn = false;
    this.sheetClose = null;
    this.sheetEnd = null;
    this.sheetEntering = false;
    /** @type {string | null} */
    this.floorHovered = null;
    // Whether the Merged today bar is open on its rows, which lasts only for this opening.
    this.mergedOpen = false;
    // The width of the Merged today bar's chip area, of a merge report's screenshots and of the Proof Viewer's content, as
    // the last layout of each measured it; null until then.
    /** @type {number | null} */
    this.mergedWidth = null;
    /** @type {number | null} */
    this.shotWidth = null;
    /** @type {number | null} */
    this.proofWidth = null;
    // What the Proof Viewer shows of the card drawn: its tab, the chosen screenshot (null for the first) and the read of its
    // test receipts and diff. Another card or version takes a new one, so a late reply lands in the old one and is dropped.
    /** @type {Proof | null} */
    this.proof = null;
    // The screenshot press the keyboard goes back to once its Lightbox closes: its control's id, the handle made for it,
    // whether the last draw held that control, whether that Lightbox is open still, and the watch of its close.
    /** @type {{ id: string, handle: Handle, drawn: boolean, open: boolean, watch: { cancel(): void } } | null} */
    this.shotReturn = null;
    // The Lightbox's own state: the screenshots it was handed whose path is a stored copy, the one shown, whether it is
    // fitted to the box, and that box as last measured. Only the Lightbox reads it; another view holds none.
    /** @type {Lightbox} */
    this.lightbox = /** @type {Lightbox} */ (/** @type {unknown} */ (null));
    if (this.view === "lightbox") {
      const { shots: handed, at } = props();
      const shots = handed.filter((shot) => isStoredShot(shot.path));
      this.lightbox = { shots, at: Math.max(0, shots.indexOf(handed[at])), fit: true, box: null };
    }
    // A merge sheet's report: the count of report runs, so a reply to any but the latest is dropped, and what the latest
    // gave: `{ checking: true }` while it looks for the report the queue kept, `{ reading: true }` while the queue runs,
    // then `{ failure }`, the line saying why it failed, or `{ report }`, the document the queue kept or printed.
    /** @type {number} */
    this.reportRuns = 0;
    /** @type {ReportState | null} */
    this.report = null;
    // The queue's report runs going, by `<repository>@<sha>`, each a promise of `{ failure }` or `{ report }` that every
    // read of that merge joins, removed once it settles; and the outcome each merge's kept or read report gave, "direct"
    // or its outcome, kept while a board of the latest read lists the merge.
    /** @type {Map<string, Promise<any>>} any because each promise holds a `{ failure }` or `{ report }` read that its callers narrow. */
    this.reading = new Map();
    /** @type {Map<string, string>} */
    this.outcomes = new Map();
    // The Board's background read of its merges' reports: whether a pass runs, and the read's `refreshedAt` the last pass
    // began on, and the sha of the merge whose run failed in the last pass, which the next pass reads last.
    this.mergesReading = false;
    this.mergesReadOn = null;
    this.mergeFailed = null;
    // The Board's writes, a move or a Show me first state: the one running (its card key and control label), the line each
    // card keeps for a refused write, the write whose success line shows (its card key, line, the time it ended, the number
    // of the read that confirms it and, for Show me first, the state written), and the card title that holds the keyboard
    // after a Board press with the handle made for it.
    this.boardMove = null;
    /** @type {Map<string, string>} */
    this.boardFailures = new Map();
    /** @type {{ key: string, line: string, at: number, read: number, showFirst?: unknown } | null} */
    this.boardMoved = null;
    /** @type {{ key: string, handle: Handle } | null} */
    this.boardReturn = null;
    // The Board card being dragged, or null: `{ key, board, card, from, rank, count, moves, places, at, pointer, over, near,
    // target }`, `from` its column, `count` the cards in Ready to build, `places` whether it may take a place there, `at`
    // the press and `pointer` the latest position, `over` the column (`{ column, bounds }`) and `near` the Ready card
    // (`{ rank, bounds }`) the pointer was last over, and `target` where a release would land it.
    /** @type {Drag | null} */
    this.drag = null;
    this.backlogShown = BACKLOG_PAGE_SIZE;
    this.backlogScroll = ScrollHandle.new();
    // Whether the Merged column shows every merge, and the handle that keeps the keyboard on its Show all control.
    this.mergedExpanded = false;
    this.mergedMore = null;
    // The inbox's waiting menus: what the latest `queue.mjs menus` read printed (null before one lands or where it failed),
    // why the latest read or a watch failed, the eligible sessions the latest read was given (null before the first), whether
    // a read runs and whether a change during it asks for one more; and the watches it keeps, which `close` cancels.
    /** @type {{ items: any[], problems: unknown[], stopped: { items: any[], problems: string[] }, workers?: string[] | null } | null} any because the items and problems are parsed collector JSON read field by field. */
    this.menus = null;
    /** @type {string | null} */
    this.menusFailure = null;
    /** @type {string | null} */
    this.watchFailure = null;
    /** @type {string | null} */
    this.menusReadKey = null;
    this.menusReading = false;
    this.menusAgain = false;
    /** @type {Set<Handle>} */
    this.watches = new Set();
    this.closed = false;
    // The inbox's worker machines: when the latest `menus` read began, the workers it last named and whether their list is
    // unread; each worker's latest read by name, with when it began and its items as printed, a kept one marked `lastKnown`,
    // and all those items as waiting menus; whether a read of them runs and the workers one more is to read after it, null for
    // none and empty for all; whether a wait runs, whether the last one failed and whether the one delay before trying again is
    // pending; what became of each answer not taken, by item key; and Herdr's machine list as last drawn.
    /** @type {number} */
    this.menusBegan = 0;
    /** @type {string[]} */
    this.workers = [];
    this.workersUnread = false;
    /** @type {Map<string, any>} any because each read is parsed `remote-menus` JSON, which `isRemoteRead` checks. */
    this.remotes = new Map();
    /** @type {any[]} any because each item is that JSON's, as `remoteMenu` gives it. */
    this.remoteItems = [];
    this.remoteReading = false;
    /** @type {string[] | null} */
    this.remoteAgain = null;
    this.waiting = false;
    this.waitFailed = false;
    this.retrying = false;
    /** @type {Map<string, { word: string, line: string }>} */
    this.remoteResults = new Map();
    /** @type {string | null} */
    this.machinesKey = null;
    // The Settings view's own state: the latest `settings-read` (null before one lands), why the latest read failed, whether
    // one runs, the scope drawn (null for This machine, else a project's repository), the cap box with the cap last read or
    // saved, the cap save in flight, the value it last tried, the receipt of a saved cap, and why a save was refused or failed;
    // then the runtime whose seats show (null for the project's first), the Changed only filter, the one open seat, the seat Esc
    // last collapsed, the open seat's turn-limit box, each seat's draft by `seatKey`, holding only the settings the owner changed, and
    // the latest seat save; then each project's staged choices by repository, holding only the values that differ from main,
    // each group's latest press and its held pull request by `flowKey`, each project's settings pull requests by repository,
    // and the result the keyboard was last given. Only the Settings view reads it; another view holds none, which no code of
    // the Settings view's reaches.
    /** @type {SettingsState} */
    this.settings = /** @type {SettingsState} */ (this.view === "settings" ? this.newSettings() : null);
    // The panel starts by loading the saved queue it finds and reads the tracker only for a review question, Refresh or
    // Retry. A view opening draws a clean read begun under 30 seconds ago, unless its props ask it to read fresh, and
    // otherwise reads the tracker; a read a press began as it loaded, running or ended, answers the opening too.
    // The Lightbox draws only what it was handed.
    if (this.view !== "lightbox") cx.spawn(async (cx) => {
      await this.load();
      if (this.controlsOpen) this.shortcutFocus = cx.focus_handle();
      cx.notify();
      // Herdr refuses a focus during render, so the open controls' Project settings takes the keyboard here, once the load
      // ends; otherwise the view keeps it.
      this.shortcutFocus?.focus();
      if (this.view === "settings") {
        if (!this.closed) this.readSettings(cx);
        return;
      }
      if (this.view === "panel" || this.closed || this.reads > 0) return;
      if (props()?.fresh !== true && this.state.kind === "read" && cleanRead(this.state.cache) && young(this.state.cache)) this.readMerges(cx);
      else this.refresh(cx);
    });
    // The furthest step each job drawn has reached, by its terminal's address, with the start of the run it belongs to.
    /** @type {Map<string, { runStart: string, step: number }>} */
    this.steps = new Map();
    // The minute redraw of the inbox, the Floor and the Board, null in the other views.
    /** @type {{ cancel(): void } | null} */
    this.minute = null;
    // The inbox's look for the companion's requests, null in the other views and in Herdr's check, and the value it last answered.
    /** @type {{ cancel(): void } | null} */
    this.requests = null;
    /** @type {string | null} */
    this.answeredRequest = null;
    if (this.view === "panel") {
      this.watchAsks(cx);
      this.watchCache(cx);
    }
    if (["panel", "floor", "board"].includes(this.view)) this.minute = cx.timer.every(60000, (cx) => { if (appWindow()?.visible) cx.notify(); });
    if (this.view === "panel" && !checking()) {
      liveInboxes.add(this);
      this.requests = cx.timer.every(REQUEST_MS, () => this.answerRequest());
    }
  }

  async close() {
    this.closed = true;
    for (const watch of this.watches) watch.cancel();
    this.minute?.cancel();
    this.requests?.cancel();
    liveInboxes.delete(this);
    this.shotReturn?.watch.cancel();
    this.search?.release();
    if (this.view === "lightbox") setShared(shotClosedKey(this.overlay), true);
  }

  // A second request during a read runs after it, to observe a change the first request might have missed. A review
  // question the read finds then reads the queue once by itself, unless the loaded queue holds the version it asked about.
  readAsks(cx, inbox = inboxAgents(), reports = menuTerminalReports()) {
    if (this.menusReading) {
      this.menusAgain = true;
      return;
    }
    this.menusReading = true;
    this.menusReadKey = menuReadKey(inbox, reports);
    const began = Date.now();
    // Whether a review question starts a read: not one whose exact version the loaded queue already holds.
    const needsRead = (item) => showsMerge(item) && item.answerable === true && !this.answeredAsk(item)
      && !this.askReads.has(item.askId) && !askedAbout(mergeOf(this.cachedItems(), item), item);
    cx.spawn(async (cx) => {
      const { failure, stdout } = await this.run("menus", JSON.stringify(reports));
      const read = failure === null ? readMenusOutput(stdout) : { failure };
      // Each reads as `reading` from before it is published until the load ends, so no other card shows under it.
      const marked = new Set((this.closed ? [] : read.menus?.items ?? []).filter(needsRead).map((item) => item.askId));
      for (const askId of marked) this.askReads.set(askId, { read: Infinity, at: Infinity });
      this.menusFailure = read.failure ?? null;
      this.menus = read.menus ?? null;
      this.menusBegan = began;
      const workersMoved = this.syncWorkers();
      this.syncAsks();
      this.menusReading = false;
      if (this.menusAgain) {
        this.menusAgain = false;
        this.readAsks(cx);
      }
      if (workersMoved) this.readRemote(cx);
      this.watchWorkers(cx);
      cx.notify();
      // The load is awaited only after the menus are published, so no ordinary question waits for it.
      if (marked.size === 0) return;
      await this.loading;
      if (this.closed) return;
      for (const askId of marked) this.askReads.delete(askId);
      const unread = (this.menus?.items ?? []).filter((item) => marked.has(item.askId) && needsRead(item));
      if (unread.length > 0) this.readFor(cx, unread);
      cx.notify();
    });
  }

  // Takes the list of workers from the latest `menus` read and says whether every worker is to be read again: the list
  // changed or was unread before. While it is unread, each ask read before is last known.
  syncWorkers() {
    const wasUnread = this.workersUnread;
    this.workersUnread = this.menus === null ? wasUnread || this.workers.length > 0 : this.menus.workers === null;
    if (this.workersUnread) {
      for (const read of this.remotes.values()) read.items = read.items.map((item) => ({ ...item, lastKnown: true }));
      return false;
    }
    const before = this.workers;
    this.workers = this.menus?.workers ?? [];
    for (const name of this.remotes.keys()) if (!this.workers.includes(name)) this.remotes.delete(name);
    return wasUnread || JSON.stringify(before) !== JSON.stringify(this.workers);
  }

  // The workers whose latest read is missing or not whole.
  unreadWorkers() {
    return this.workers.filter((name) => !isWholeRead(this.remotes.get(name)));
  }

  // Brings the drafts and marks in step with the local and the workers' asks, after a read of either.
  syncAsks() {
    const reads = [...this.remotes];
    this.remoteItems = reads.flatMap(([machine, { id, items }]) => items.map((item) => remoteMenu(machine, id, item)));
    this.syncItems([...(this.menus?.items ?? []), ...this.remoteItems],
      this.menus?.problems.length === 0 && !this.workersUnread && this.unreadWorkers().length === 0,
      Math.min(this.menusBegan, ...reads.map(([, { began }]) => began)));
  }

  // Reads the asks of the workers `names`, or of every worker where it is empty. A request during a read runs after it. With
  // the list of workers unread it reads none, since the read that finds the list again reads them all.
  readRemote(cx, names = []) {
    if (this.closed || this.workersUnread || this.workers.length === 0) return;
    if (this.remoteReading) {
      this.remoteAgain = names.length === 0 || this.remoteAgain?.length === 0 ? [] : [...new Set([...(this.remoteAgain ?? []), ...names])];
      return;
    }
    this.remoteReading = true;
    const asked = names.length === 0 ? this.workers : names;
    const began = Date.now();
    cx.spawn(async (cx) => {
      const reads = remoteList(await this.run("remote-menus", ...names), "machines", isRemoteRead) ?? [];
      if (this.closed) return;
      // A read of every worker queued behind this one overtakes it, so only the queued one lands.
      if (this.remoteAgain?.length !== 0) {
        for (const name of asked.filter((each) => this.workers.includes(each))) {
          this.landRemote(name, reads.find((read) => read.name === name) ?? { id: null, version: null, reached: true, unread: "all", items: [] }, began);
        }
      }
      this.remoteReading = false;
      this.syncAsks();
      const again = this.remoteAgain;
      this.remoteAgain = null;
      if (again !== null) this.readRemote(cx, again);
      this.watchWorkers(cx);
      cx.notify();
    });
  }

  // Keeps the `read` of the worker `name`, and as last known each ask it did not deliver from a terminal it could not read. An
  // ask it shows as taken settles an answer that was not confirmed; one it shows as not delivered is no longer sent.
  landRemote(name, read, began) {
    const delivered = new Set(read.items.map((item) => item.askId));
    const kept = (this.remotes.get(name)?.items ?? [])
      .filter((item) => !delivered.has(item.askId) && (read.unread === "all" || read.unread.includes(item.terminal)))
      .map((item) => ({ ...item, lastKnown: true }));
    for (const item of read.items) {
      const { key } = remoteMenu(name, read.id, item);
      if (item.delivery === "undelivered") this.sent.delete(key);
      else if (item.delivery !== undefined && this.remoteResults.get(key)?.word === "unconfirmed") this.remoteResults.delete(key);
    }
    this.remotes.set(name, { ...read, began, items: [...read.items.map((item) => ({ ...item, lastKnown: this.workersUnread })), ...kept] });
  }

  // Once no read of the workers runs, starts what they still need: the one wait for a change, unless the last one failed, and,
  // while a worker or their list is unread or after a failed wait, the one delay before trying again. With no worker, neither.
  watchWorkers(cx) {
    if (this.closed || this.remoteReading || (this.workersUnread && this.menusReading)) return;
    if (this.workersUnread || this.waitFailed || this.unreadWorkers().length > 0) this.retryLater(cx);
    if (!this.waiting && !this.waitFailed && !this.workersUnread && this.workers.length > 0) this.waitForWorkers(cx);
  }

  // Waits until a worker's asks may have changed from the versions last read whole, then reads the workers it names. One that
  // fails, or names only machines the panel does not know, starts again after the delay, so none that ends at once repeats.
  waitForWorkers(cx) {
    this.waiting = true;
    const seen = Object.fromEntries([...this.remotes].filter(([, read]) => isWholeRead(read)).map(([name, { version }]) => [name, version]));
    cx.spawn(async (cx) => {
      const changed = remoteList(await this.run("remote-wait", JSON.stringify(seen)), "changed", isText);
      this.waiting = false;
      if (this.closed) return;
      const known = (changed ?? []).filter((name) => this.workers.includes(name));
      this.waitFailed = changed === null || (changed.length > 0 && known.length === 0);
      if (known.length > 0) this.readRemote(cx, known);
      this.watchWorkers(cx);
    });
  }

  // Tries again after the delay: the list of workers where it is unread, else the workers not read whole; then the wait.
  retryLater(cx) {
    if (this.retrying) return;
    this.retrying = true;
    cx.timer.after(REMOTE_RETRY_MS, (cx) => {
      this.retrying = false;
      if (this.closed) return;
      this.waitFailed = false;
      const unread = this.unreadWorkers();
      if (this.workersUnread) this.readAsks(cx);
      else if (unread.length > 0) this.readRemote(cx, unread);
      this.watchWorkers(cx);
    });
  }

  // Reads the queue for these review questions, which share the one read.
  readFor(cx, asks) {
    const record = { read: this.refresh(cx), at: Date.now() };
    for (const ask of asks) this.askReads.set(ask.askId, record);
  }

  // Where the read for a waiting menu's card stands: `reading` until the refresh it asked for has settled. Then `read`
  // where the saved queue on screen is a read begun after it was asked, or this copy's own landed read, or where no saved
  // queue could be read and its refresh succeeded; else `reading` while a refresh runs and `failed` once none does. A menu
  // with no read of its own, as in every view, is `read`: its question and its merge come from one saved read.
  reviewRead(item) {
    const record = this.askReads.get(item.askId);
    if (record === undefined) return "read";
    if (this.settled < record.read) return "reading";
    const cache = this.state.kind === "read" ? this.state.cache : null;
    const began = cache === null ? null : readStart(cache);
    if (began !== null && began > record.at) return "read";
    if (this.drawn >= record.read && (cache === null || (cache.readId ?? null) === this.landedId)) return "read";
    return this.refreshing ? "reading" : "failed";
  }

  // The merge that may be drawn under a waiting menu: none until the read for it is drawn, nor where `versionFault` finds
  // one. Code that needs the merge for anything but drawing takes `mergeOf`.
  savedMerge(item) {
    if (this.reviewRead(item) !== "read") return undefined;
    const merge = mergeOf(this.cachedItems(), item);
    return versionFault(merge, item) === undefined ? merge : undefined;
  }

  // Starts each watch, then reads, so no change is lost between them: the waiting menus at start-up and at each batch of
  // changes under the ask folder, an empty batch included, as where Herdr took the watch back. Where that folder cannot be
  // watched, as before any job has asked, the panel watches the Herdr data folder until a batch names it.
  watchAsks(cx) {
    const data = `${this.home}/data`;
    const asks = `${data}/fabraik-asks`;
    cx.spawn(async (cx) => {
      let folder = asks;
      for (let read = true; !this.closed;) {
        const watch = this.watch(folder);
        if (read) this.readAsks(cx);
        let batch;
        try {
          batch = await watch;
        } catch (error) {
          if (folder === data) {
            this.watchFailure = oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error);
            cx.notify();
            return;
          }
          folder = data;
          read = false;
          continue;
        } finally {
          this.watches.delete(watch);
        }
        read = folder === asks || batch.some((path) => path === data || path === asks || path.startsWith(`${asks}/`));
        if (read) folder = asks;
      }
    });
  }

  // Loads the saved queue again at each batch of changes under its folder, so a read a view makes in an overlay reaches the
  // inbox's deliver menus and retros. The next watch starts before each load, so a write during that load starts another.
  watchCache(cx) {
    cx.spawn(async (cx) => {
      let watch = this.watch(`${this.home}/fabraik-queue`);
      while (!this.closed) {
        try {
          await watch;
        } catch (error) {
          this.watchFailure = oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error);
          cx.notify();
          return;
        } finally {
          this.watches.delete(watch);
        }
        if (this.closed) return;
        watch = this.watch(`${this.home}/fabraik-queue`);
        await this.load();
        cx.notify();
      }
    });
  }

  watch(folder) {
    const watch = watchFolder(folder);
    this.watches.add(watch);
    return watch;
  }

  // Run one queue.mjs command. Keep the code so the runtime picker can distinguish a concurrent open from failure.
  async run(...args) {
    try {
      const result = await exec("node", [`${this.home}/mods/fabraik-queue/queue.mjs`, ...args, "--home", this.home], EXEC_OPTIONS);
      return { code: result.code, failure: result.code === 0 ? null : oneLine(result.stderr || result.stdout) || `exit ${result.code}`, stdout: result.stdout };
    } catch (error) {
      return { code: null, failure: oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error), stdout: "" };
    }
  }

  // A load that a later one began after changes nothing and ends when the later one does, so the later one's read stays
  // drawn and no caller goes on before it is.
  load() {
    const ticket = ++this.loads;
    this.loading = this.readSaved(ticket);
    return this.loading;
  }

  async readSaved(ticket) {
    // Herdr's agent programs, which the Floor, the Decisions cards and the side sheet show for a card's claim: `{ list }`,
    // or `{ unread }` naming why not.
    const programs = this.view === "panel" ? null : await knownAgents().then(
      (list) => (isProgramList(list) ? { list } : { unread: "it is not a program list" }),
      (error) => ({ unread: oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error) }),
    );
    const read = await readTextFile(`${this.home}/fabraik-queue/queue.json`).then((text) => ({ text }), (error) => ({ error }));
    if (ticket !== this.loads) return this.loading;
    if (programs !== null) this.programs = programs;
    try {
      if (read.error !== undefined) throw read.error;
      const { text } = read;
      if (text === null) { this.showNoQueue({ kind: "absent" }); return; }
      let cache = JSON.parse(text);
      if (cache?.format !== CACHE_FORMAT || !Array.isArray(cache.problems) || !Array.isArray(cache.items)
        || !Array.isArray(cache.digestUnread) || !cache.digestUnread.every((path) => typeof path === "string")
        || Number.isNaN(Date.parse(cache.refreshedAt))
        || (cache.fetchedAt !== null && (typeof cache.fetchedAt !== "string" || Number.isNaN(Date.parse(cache.fetchedAt))))
        || ![cache.failedRead, cache.readId].every((field) => field === undefined || (typeof field === "string" && oneLine(field) !== ""))) {
        throw new Error(`it is not a format ${CACHE_FORMAT} queue cache`);
      }
      if (!cache.items.every((item) => CATEGORIES.includes(item?.category))) throw new Error("an entry has no known category");
      if (!cache.items.every((item) => (!TIERS.includes(item.category) || (typeof item.repository === "string" && isCardId(item.card)))
        && (item.category !== "problem" || (typeof item.repository === "string" && typeof item.problem === "string"))
        && (item.category !== "menu" || isApprovals(item.approvals)))) {
        throw new Error("an entry is not one this view can read");
      }
      // A waiting card whose key an earlier waiting card holds is not drawn; one problem line names each repeated key.
      const firsts = new Set();
      const repeated = new Set();
      const items = cache.items.filter((item) => {
        if (!WAITING.includes(item.category)) return true;
        if (!firsts.has(item.key)) { firsts.add(item.key); return true; }
        repeated.add(item.key);
        return false;
      });
      if (repeated.size > 0) {
        cache = { ...cache, items, problems: [...cache.problems, ...[...repeated].map((key) => `${key} appears more than once in the read; only its first copy is drawn`)] };
      }
      const before = this.cachedItems();
      this.keepPlace(() => {
        if (!this.projectRows(cache).some(({ repository }) => repository === this.project)) this.project = null;
        if (this.view !== "panel") this.syncItems(cache.items, problemTexts(cache).length === 0, readStart(cache) ?? Infinity);
        this.state = { kind: "read", cache };
      });
      const { boardReturn } = this;
      if (this.view === "board" && boardReturn?.handle.is_focused() && this.searchText() === "") {
        const { board, cause } = this.shownBoard(cache);
        if (cause === null) {
          const index = board.cards.filter((card) => boardColumn(card) === "backlog")
            .findIndex((card) => `${board.repository}#${card.card}` === boardReturn.key);
          if (index >= this.backlogShown) {
            this.backlogShown = index + 1;
            this.backlogScroll.scroll_to_item(index);
          }
        }
      }
      const listed = new Set((Array.isArray(cache.boards) ? cache.boards : []).filter(isProject)
        .flatMap((board) => (Array.isArray(board.merged) ? board.merged.map((merge) => `${board.repository}@${merge?.sha}`) : [])));
      for (const key of this.outcomes.keys()) if (!listed.has(key)) this.outcomes.delete(key);
      // A Board write's line stays until a read lands begun after the write's end, or begun in its millisecond where that
      // read is this copy's own one the write asked for, or a later one.
      const began = readStart(cache);
      if (this.boardMoved !== null && began !== null && (began > this.boardMoved.at
        || (began === this.boardMoved.at && this.landed >= this.boardMoved.read && cache.readId === this.landedId))) this.boardMoved = null;
      if (this.sheetOpen && this.opener.sha === undefined && !sameKeys(this.sheetKeys(before), this.sheetKeys(cache.items))) {
        this.takeKeyboardInSheet();
      }
    } catch (error) {
      this.showNoQueue({ kind: "unreadable", error: oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error) });
    }
  }

  // Keeps `state`, a read that left nothing to draw. The controls of the cards a read before it drew go with them.
  showNoQueue(state) {
    if (this.state.kind === "read") this.takeKeyboard();
    this.state = state;
  }

  // The items the view answers changed: the inbox's waiting menus, local and on workers, or another view's cache items. A `clean` read, one with no
  // problem, that began after an item was handled and no longer holds it at that version confirms it: its receipt stays for
  // the day, and the same version coming back waits again. The inbox reads menus alone, so it confirms no other kind.
  syncItems(items, clean, began) {
    this.syncDrafts(items);
    if (!clean) return;
    const held = new Set(items.map(versioned));
    for (const [key, record] of this.stored(HANDLED).good) {
      if (record.confirmed || held.has(key) || began < Date.parse(record.at) || (this.view === "panel" && record.item.category !== "menu")) continue;
      this.store(HANDLED, key, { ...record, confirmed: true });
    }
  }

  // The good records of `store`, those of this copy alone included, the keys of the malformed ones, and why the whole store
  // cannot be read, or null.
  stored(store) {
    const { records, cause } = storeRead(store);
    const entries = Object.entries(records);
    return {
      good: new Map([...entries.filter(([key, record]) => store.valid(key, record)), ...this.unstored[store.key]]),
      bad: entries.filter(([key, record]) => !store.valid(key, record)).map(([key]) => key),
      cause,
    };
  }

  // Writes `record` beside the others, without its absent fields, which Herdr would keep as null, or keeps it in this copy
  // where the store cannot be read, the key holds a malformed record or no later read could take this one.
  store(store, key, record) {
    const { records, cause } = storeRead(store);
    if (cause !== null || !store.valid(key, record) || (Object.hasOwn(records, key) && !store.valid(key, records[key]))) {
      this.unstored[store.key].set(key, record);
    } else setShared(store.key, { ...records, [key]: JSON.parse(JSON.stringify(record)) });
  }

  unstore(store, key) {
    this.unstored[store.key].delete(key);
    const { records } = storeRead(store);
    if (Object.hasOwn(records, key) && store.valid(key, records[key])) {
      setShared(store.key, Object.fromEntries(Object.entries(records).filter(([held]) => held !== key)));
    }
  }

  // The texts naming a store, or a record in one, that the panel cannot read.
  storeProblems(...stores) {
    return stores.flatMap((store) => {
      const { bad, cause } = this.stored(store);
      return [...(cause === null ? [] : [`${store.all}: ${cause}`]), ...bad.map((key) => `${store.one}: ${key}`)];
    });
  }

  storeNotices(t, ...stores) {
    return this.storeProblems(...stores).map((text) => noticeLine(t, text));
  }

  // A draft whose key left the items is dropped; an answerable question that came back at another version starts a
  // new draft and says the old one was cleared. A made retro proposal the read shows as a card, or no longer shows, is
  // forgotten.
  syncDrafts(items) {
    const wanted = new Map(items.flatMap((item) => draftKeys(item).map((key, index) => [key, [item, index]])));
    const stale = [...this.drafts.keys()].filter((key) => !wanted.has(key));
    for (const [key, [item, index]] of wanted) {
      if (this.drafts.has(key)) continue;
      if (item.category === "question" && stale.some((old) => old.startsWith(`${item.key}@`))) this.replaced.add(item.key);
      this.drafts.set(key, this.newDraft(item, key, index, items));
    }
    for (const key of stale) {
      this.drafts.get(key).release();
      this.drafts.delete(key);
      this.chosen.delete(key);
      this.typing.delete(key);
    }
    for (const key of this.sent) if (!items.some((item) => item.key === key)) this.sent.delete(key);
    for (const key of this.replaced) if (!items.some((item) => item.key === key)) this.replaced.delete(key);
    const unmade = new Set(items.flatMap((item) => (item.proposals ?? []).filter((draft) => draft.card === undefined).map((draft) => `${item.key}#${draft.n}`)));
    for (const pick of this.picks) if (!unmade.has(pick)) this.picks.delete(pick);
  }

  newDraft(item, key, index, items) {
    const menu = item.category === "menu";
    const placeholder = this.releasedBy(item, items) !== undefined ? NOTE_PLACEHOLDER : menu ? MENU_PLACEHOLDER : item.category === "merge" ? "Your answer: yes, what to change, or no" : `Your answer for ${folderName(item.repository)}`;
    const state = InputState.new({ placeholder });
    state.on("change", (_event, cx) => this.draftChanged(item, key, index, cx));
    state.on("submit", (_event, cx) => {
      if (!this.draftLive(item)) return;
      if (this.releasedBy(item) !== undefined) this.requestChanges(item, cx);
      else if (menu) this.sendMenu(item, this.menuEntries(item), isSimple(item) ? SEND_LABEL : MENU_SEND_ALL, cx);
      else this.send(item, cx);
    });
    state.on("focus", () => this.typing.set(key, { item, index }));
    state.on("blur", () => this.typing.delete(key));
    return state;
  }

  // Typing into a single-select question's box takes its picked choice back: it takes one choice or a text, never both.
  draftChanged(item, key, index, cx) {
    this.replaced.delete(item.key);
    if (item.category === "menu" && !menuForm(item)[index].multiSelect && this.drafts.get(key).value().trim() !== "") this.chosen.delete(key);
    cx.notify();
  }

  // Whether the item's draft takes input now: a Floor or Board draft only through its own card's sheet while that sheet
  // is open, not during its exit, and a Decisions draft not while a sheet is open over Decisions.
  draftLive(item) {
    if ((this.view === "floor" || this.view === "board")
      && (!this.sheetOpen || this.opener.repository !== item.repository || this.opener.card !== item.card)) return false;
    return !this.beneathSheet();
  }

  // The Board's search box. A search turns dragging off, so typing in it ends a drag.
  newSearch() {
    const state = InputState.new({ placeholder: "Filter cards or #id..." });
    const focused = (/** @type {boolean} */ held) => (_event, cx) => { this.searchFocused = held; cx.notify(); };
    state.on("change", (_event, cx) => { this.endDrag(cx); cx.notify(); });
    state.on("focus", focused(true));
    state.on("blur", focused(false));
    return state;
  }

  // What the Board is searched for, in lower case with no outer spaces, or "" for nothing.
  searchText() {
    return this.search.value().trim().toLowerCase();
  }

  // Herdr takes these shortcuts before a focused Input sees them, so an eligible press is always taken, whatever the clipboard holds.
  paste(cx) {
    // Herdr does not say whether replace fires change; a second run of the change changes nothing.
    const into = (state, changed) => {
      cx.stop_propagation();
      const text = cx.read_from_clipboard();
      if (typeof text !== "string" || text === "") return;
      state.replace(text);
      changed();
    };
    if (this.searchFocused && !this.sheetOpen) {
      into(this.search, () => { this.endDrag(cx); cx.notify(); });
      return;
    }
    const [entry] = this.typing;
    if (entry === undefined) return;
    const [key, { item, index }] = entry;
    if (!this.draftLive(item) || this.running.has(item.key)) return;
    into(this.drafts.get(key), () => this.draftChanged(item, key, index, cx));
  }

  // Starts a read and returns its number, or, while one runs, queues one more however often it is asked, which starts once
  // the running read ends, and returns that one's number; the header shows either at once. A failed read keeps the queue
  // last read beside its line, and takes down a Board write's success line once the read the write asked for has failed
  // with no further read queued. A copy closed while its read runs loads nothing and starts no queued read.
  refresh(cx) {
    if (this.refreshing) {
      this.refreshAgain = true;
      cx.notify();
      return this.reads + 1;
    }
    this.refreshing = true;
    this.reads += 1;
    const read = this.reads;
    cx.notify();
    cx.spawn(async (cx) => {
      const { failure, stdout } = await this.run("refresh", JSON.stringify(menuTerminalReports()));
      if (this.closed) return;
      this.ended = read;
      this.refreshFailure = failure;
      if (failure === null) {
        this.landed = read;
        this.landedId = stdout.trim() || null;
      } else if (this.boardMoved !== null && !this.refreshAgain && read >= this.boardMoved.read) this.boardMoved = null;
      await this.load();
      if (this.closed) return;
      this.settled = read;
      if (failure === null) this.drawn = read;
      this.readMerges(cx);
      this.refreshing = false;
      if (this.refreshAgain && !this.closed) {
        this.refreshAgain = false;
        this.refresh(cx);
      }
      cx.notify();
    });
    return read;
  }

  // The Settings view's state before its first read, its scope the project its props name, if any. The cap box is made here,
  // never while rendering, and Enter in it saves.
  newSettings() {
    const settings = { read: null, failure: null, reading: false, scope: typeof this.repository === "string" ? this.repository : null, box: InputState.new({ placeholder: "off or a number" }),
      capRead: null, saving: false, attempt: null, receipt: false, capProblem: null, saveFailure: null,
      runtime: null, changedOnly: false, open: null, escaped: null, turns: null, drafts: new Map(), seatSave: null,
      choices: new Map(), flows: new Map(), held: new Map(), pulls: new Map(), landed: null, editing: null, branchWork: new Set(),
      scopeFolder: typeof this.repository === "string" ? folderName(this.repository) : null };
    settings.box.on("submit", (_event, cx) => this.saveCap(cx));
    return settings;
  }

  // Runs `queue.mjs settings-read`, then the pull request read the scope shown is due, each eligible project's due again after a
  // Refresh; Refresh and Save take no press while either runs, so one read runs at a time. A read that
  // lands keeps the cap box's text where the owner has changed it since the last read, and a project scope whose project
  // the read no longer lists stays the scope, named by the folder it was last read under, and shows again when a read lists
  // it. A project read before whose read now fails keeps its last read, its
  // drafts and their count, under "Refresh failed", as does one the read omits while a Home's roster cannot be read, under
  // that cause. A read drops each staged setting main now holds. A read that leaves the open seat undrawn collapses it;
  // one that leaves the open seat's turns undrafted sets its turn-limit box to main's; and one that leaves a project nothing
  // staged clears its failed save, as it does a group's failure whose press no longer fits what is staged. A failed read keeps
  // the last read.
  readSettings(cx, refreshed = false) {
    const settings = this.settings;
    settings.reading = true;
    if (refreshed) {
      for (const pulls of settings.pulls.values()) pulls.due = true;
      settings.branchWork.clear();
    }
    cx.notify();
    cx.spawn(async (cx) => {
      const { failure, stdout } = await this.run("settings-read");
      if (this.closed) return;
      /** @type {SettingsRead | null} */
      let read = null;
      if (failure === null) {
        try {
          const parsed = JSON.parse(stdout);
          if (isSettingsRead(parsed)) read = parsed;
        } catch { /* a read that is no JSON is no settings */ }
      }
      settings.failure = failure ?? (read === null ? "the queue printed no settings" : null);
      if (read !== null) {
        const last = new Map((settings.read?.projects ?? []).filter((project) => project.problem === undefined).map((project) => [project.repository, project]));
        const rosterProblem = read.projects.find((project) => typeof project.rosterProblem === "string")?.rosterProblem;
        read.projects = read.projects.map((project) => {
          const kept = project.problem === undefined ? undefined : last.get(project.repository);
          return kept === undefined ? project : { ...kept, refreshFailed: project.problem };
        });
        if (rosterProblem !== undefined) {
          const listed = new Set(read.projects.map((project) => project.repository));
          read.projects.push(...[...last.values()].filter((project) => !listed.has(project.repository))
            .map((project) => ({ ...project, refreshFailed: rosterProblem })));
        }
        for (const project of read.projects.filter(editableProject)) {
          for (const seat of project.seats) {
            const key = seatKey(project.repository, seat);
            const draft = settings.drafts.get(key);
            if (draft === undefined) continue;
            const unsaved = unsavedPart(seat, draft);
            if (Object.keys(unsaved).length === 0) settings.drafts.delete(key);
            else settings.drafts.set(key, unsaved);
          }
          this.settleChoices(project);
        }
        const shown = [...read.projects, ...(settings.read?.projects ?? [])].find((project) => project.repository === settings.scope);
        if (shown !== undefined) settings.scopeFolder = shown.folder;
        settings.read = read;
        if (read.cap.value !== undefined) {
          const value = String(read.cap.value);
          if (settings.capRead === null || settings.box.value() === settings.capRead) settings.box.set_value(value);
          settings.capRead = value;
        }
        this.collapseHidden(cx);
        const open = this.openSeat();
        if (open !== undefined && settings.turns !== null && settings.drafts.get(seatKey(open.project.repository, open.seat))?.maxTurns === undefined) {
          settings.turns.set_value(String(savedValues(open.seat).maxTurns));
        }
        const save = settings.seatSave;
        const target = read.projects.find((project) => project.repository === save?.repository && editableProject(project));
        if (save !== null && save.failure !== null && (target === undefined || this.stagedSeats(target).length === 0)) settings.seatSave = null;
      }
      cx.notify();
      await this.readDuePulls(cx);
    });
  }

  // Draws `scope`, null for This machine, and reads its project's pull requests where they are due.
  showScope(scope, cx) {
    this.settings.scope = scope;
    this.collapseHidden(cx);
    this.loadPulls(cx);
    cx.notify();
  }

  // Starts the pull request read the scope shown is due; a read or a write that runs starts it as it ends.
  loadPulls(cx) {
    if (this.settings.reading || this.writing() || this.duePulls() === undefined) return;
    this.settings.reading = true;
    cx.spawn((cx) => this.readDuePulls(cx));
  }

  // The project of the scope shown whose pull requests no read has asked for since it was first shown or last refreshed; none
  // for a project unread, governed by its Home or of a release that has no pull request route.
  duePulls() {
    const { read, scope, pulls } = this.settings;
    const project = read?.projects.find((found) => found.repository === scope && editableProject(found) && Array.isArray(found.choices));
    return project !== undefined && pulls.get(project.repository)?.due !== false ? project : undefined;
  }

  // Ends a running read with the pull requests of the scope shown, and of the one it changed to meanwhile.
  async readDuePulls(cx) {
    for (let project = this.duePulls(); project !== undefined && !this.closed; project = this.duePulls()) await this.readPulls(project);
    this.settings.reading = false;
    cx.notify();
  }

  // Reads `project`'s settings pull requests: the open ones and, by number, those still pending when last read. A read that
  // gives every one it lists lets a held press be repeated; one with a pull request it could not read may have missed the one
  // that may be open, so it holds the press still. One that fails keeps what was drawn and says why, and draws `opened`, the
  // pull request just opened, from what the press sent.
  /** @param {SettingsPull} [opened] */
  async readPulls(project, opened) {
    const settings = this.settings;
    const { repository } = project;
    const pending = pendingOf(repository);
    const { failure, stdout } = await this.run("settings-pulls", repository, ...[...pending].sort((a, b) => b - a).map(String));
    if (this.closed) return;
    const read = failure === null ? pullsRead(stdout) : undefined;
    if (read === undefined) {
      const cause = failure ?? "the queue printed no pull requests";
      const last = settings.pulls.get(repository) ?? { pulls: [], more: 0 };
      const added = opened === undefined ? [] : [opened.unconfirmed ? { ...opened, state: "unconfirmed" } : { ...opened, problem: cause }];
      settings.pulls.set(repository, { pulls: [...added, ...last.pulls], more: last.more, failure: cause, due: false });
      return;
    }
    for (const pull of read.pulls) {
      if (pull.problem !== undefined || pull.state === "pending" || pullKind(pull) === "merged-unread") pending.add(pull.number);
      else pending.delete(pull.number);
    }
    settings.pulls.set(repository, { ...read, failure: null, due: false });
    if (read.pulls.some((pull) => pull.problem !== undefined)) return;
    for (const group of CHOICE_GROUPS) {
      const key = flowKey(project, group);
      const failed = settings.flows.get(key)?.failure;
      if (failed) failed.waiting = false;
      const held = settings.held.get(key);
      if (held === undefined) continue;
      held.waiting = false;
      if (this.nextStep(project, group) !== "open") settings.held.delete(key);
    }
  }

  // Whether a save or a pull request runs; the view runs one write at a time.
  writing() {
    return this.settings.seatSave?.saving === true || [...this.settings.flows.values()].some((flow) => flow.running !== null);
  }

  // The value `project` shows for `key`: the one staged, else main's.
  choiceValue(project, key) {
    const draft = this.settings.choices.get(project.repository) ?? {};
    return Object.hasOwn(draft, key) ? draft[key] : savedChoice(project, key);
  }

  /** @returns {Choice[]} The staged choices of `project` in `group`, in the group's order. */
  stagedChoices(project, group) {
    const draft = this.settings.choices.get(project.repository) ?? {};
    return group.keys.filter((key) => Object.hasOwn(draft, key))
      .map((key) => ({ ...judgedChoice(project, key, draft[key]), key, from: savedChoice(project, key), to: draft[key] }));
  }

  // What `group` offers next: to save the staged choices main takes, then to open a pull request for the rest; null for none.
  nextStep(project, group) {
    const staged = this.stagedChoices(project, group);
    return staged.length === 0 ? null : staged.some(({ tier }) => tier === 2) ? "save" : "open";
  }

  // Keeps only the staged choices that `keep` holds for.
  keepChoices(project, keep) {
    const { choices } = this.settings;
    const kept = Object.entries(choices.get(project.repository) ?? {}).filter(([key, value]) => keep(key, value));
    if (kept.length === 0) choices.delete(project.repository);
    else choices.set(project.repository, Object.fromEntries(kept));
  }

  // After a read: drops each staged choice main now holds, staged runtimes that leave out one a saved seat change keeps on,
  // a staged default job runtime no longer offered, all of them where the project's release offers none, and each failure whose press no longer fits what is staged.
  settleChoices(project) {
    const dropsKept = (runtimes) => ADDON_RUNTIMES.some((runtime) => !runtimes.split(",").includes(runtime) && keepingSeats(project, runtime).length > 0);
    this.keepChoices(project, (key, value) => Array.isArray(project.choices) && value !== savedChoice(project, key)
      && !(key === "runtimes" && dropsKept(value))
      && !(key === "defaultJobRuntime" && judgedChoice(project, key, value) === undefined));
    for (const group of CHOICE_GROUPS) {
      const flow = this.settings.flows.get(flowKey(project, group));
      if (flow?.failure && flow.failure.step !== "undo" && flow.failure.step !== this.nextStep(project, group)) flow.failure = null;
    }
  }

  // Clears what `group`'s last press ended with, but a held pull request a Refresh has not yet looked for.
  clearResult(project, group) {
    const key = flowKey(project, group);
    this.settings.flows.delete(key);
    if (this.settings.held.get(key)?.waiting === false) this.settings.held.delete(key);
  }

  // Stages `value` for `key`, or drops it where main holds it.
  setChoice(project, group, key, value, cx) {
    const { choices } = this.settings;
    choices.set(project.repository, { ...choices.get(project.repository), [key]: value });
    this.keepChoices(project, (each, staged) => staged !== savedChoice(project, each));
    this.clearResult(project, group);
    cx.notify();
  }

  discardChoices(project, group, cx) {
    this.keepChoices(project, (key) => !group.keys.includes(key));
    this.clearResult(project, group);
    cx.notify();
  }

  // Starts `group`'s press, which draws `running` until it ends. The last save's receipt stands through it.
  startFlow(project, group, running, cx) {
    const { flows } = this.settings;
    const key = flowKey(project, group);
    /** @type {ChoiceFlow} */
    const flow = { running, receipt: flows.get(key)?.receipt ?? null, failure: null, warning: null };
    flows.set(key, flow);
    cx.notify();
    return flow;
  }

  // Gives the keyboard to the result named `spot` where the view itself still holds it, so a result never takes it from a
  // control the owner has moved to.
  landOn(spot) {
    if (!this.settingsFocus.is_focused()) return;
    this.settings.landed = spot;
    this.resultFocus.focus();
  }

  // Saves the staged choices of `group` that main takes in one `queue.mjs settings-save` and reads again, the others staying
  // staged. A failed save keeps them all, as does one the panel's command limit ends with no result, which is not confirmed.
  saveChoices(project, group, cx) {
    const { flows } = this.settings;
    const sent = this.stagedChoices(project, group).filter(({ tier }) => tier === 2);
    if (this.writing() || sent.length === 0) return;
    const flow = this.startFlow(project, group, "Saving to main", cx);
    cx.spawn(async (cx) => {
      const { code, failure, stdout } = await this.run("settings-save", project.repository, ...sent.map(choiceOperand));
      if (this.closed) return;
      const receipt = failure === null ? saveReceipt(stdout) : undefined;
      const key = flowKey(project, group);
      flow.running = null;
      if (receipt === undefined) {
        flow.failure = { step: "save", line: code === null ? NOT_CONFIRMED : `Save failed: ${failure ?? "the queue printed no save receipt"}`, waiting: false };
        this.landOn(`${key} failure`);
        this.loadPulls(cx);
      } else {
        this.keepChoices(project, (each) => !sent.some((choice) => choice.key === each));
        if (receipt.commit === null) flows.delete(key);
        else {
          flow.receipt = { ...receipt, commit: receipt.commit, sent };
          this.landOn(`${key} receipt`);
        }
        this.readSettings(cx);
      }
      cx.notify();
    });
  }

  // Opens one protected pull request for `group`: of its staged choices, or, with the `receipt` of its last save, of what that
  // save tightened, put back. One opened clears what it sent and is read at once. A refused one opened nothing, so its press
  // can be repeated; one that may be open though none was seen waits for a Refresh to look for it.
  openPull(project, group, receipt, cx) {
    const settings = this.settings;
    if (this.writing()) return;
    const key = flowKey(project, group);
    const undoing = receipt !== null;
    const changes = undoing ? receipt.sent.filter(isTightening).map((choice) => ({ key: choice.key, from: choice.to, to: choice.from }))
      : this.stagedChoices(project, group);
    const args = undoing ? ["settings-undo", project.repository, receipt.commit] : ["settings-pull", project.repository, ...changes.map(choiceOperand)];
    if (!undoing) settings.held.delete(key);
    const flow = this.startFlow(project, group, "Opening the pull request", cx);
    cx.spawn(async (cx) => {
      const { code, failure, stdout } = await this.run(...args);
      const opened = failure === null ? pullReceipt(stdout) : undefined;
      const number = opened?.number ?? null;
      if (number !== null) pendingOf(project.repository).add(number);
      if (this.closed) return;
      if (number !== null) {
        await this.readPulls(project, { number, changes, unconfirmed: opened?.unconfirmed });
        if (this.closed) return;
        if (undoing) flow.receipt = null;
        else this.keepChoices(project, (each) => !group.keys.includes(each));
        if (group === ADDON_GROUP) settings.editing = null;
        if (opened?.branchWork) settings.branchWork.add(`${project.repository}#${number}`);
        flow.warning = opened?.warning ?? null;
        this.landOn(`pull ${number}`);
      } else {
        const waiting = failure === null || code === null;
        const seen = opened === undefined ? "" : opened.unsure ? "the change may have reached GitHub on a new branch. " : "the change is on a new branch, but no pull request was seen. ";
        const look = `${seen}Refresh to look for it before ${undoing ? "pressing Undo again" : "Retry"}.`;
        const line = waiting ? `${undoing ? "Undo" : "Pull request"} not confirmed: ${look}`
          : undoing ? `Undo failed: ${asSentence(failure)} main is unchanged.` : `Pull request failed: ${asSentence(failure)} Your choices are kept.`;
        if (waiting && !undoing) settings.held.set(key, { line, waiting });
        else flow.failure = { step: undoing ? "undo" : "open", line, waiting };
        this.landOn(`${key} failure`);
      }
      flow.running = null;
      this.loadPulls(cx);
      cx.notify();
    });
  }

  // Whether `runtime`'s toggle cannot be turned off: it is the last one chosen, or a saved seat change keeps it on.
  runtimeFixed(project, runtime) {
    const chosen = this.choiceValue(project, "runtimes").split(",");
    return chosen.includes(runtime) && (chosen.length === 1 || keepingSeats(project, runtime).length > 0);
  }

  // Opens the add-ons editor of `project`, collapsing an open seat, and gives the keyboard to the first of its Runtimes and
  // Herdr toggles that takes a press, since one that is off takes no keyboard.
  openAddons(project, cx) {
    if (this.settings.open !== null) this.collapseSeat(cx);
    this.settings.editing = project.repository;
    this.addonFocus[ADDON_RUNTIMES.find((runtime) => !this.runtimeFixed(project, runtime)) ?? "herdr"].focus();
    cx.notify();
  }

  // Closes the add-ons editor, keeping its changes, and gives its button the keyboard, or the view while a write runs, which
  // turns that button off.
  closeAddons(cx) {
    this.settings.editing = null;
    (this.writing() ? this.settingsFocus : this.addonReturn).focus();
    cx.notify();
  }

  // Toggles `runtime` among the runtimes `project` would run; one runtime turns cross-family review off with it.
  chooseRuntime(project, runtime, cx) {
    const chosen = this.choiceValue(project, "runtimes").split(",");
    const next = ADDON_RUNTIMES.filter((each) => chosen.includes(each) !== (each === runtime)).join(",");
    this.setChoice(project, ADDON_GROUP, "runtimes", next, cx);
    if (!next.includes(",")) this.setChoice(project, ADDON_GROUP, "crossFamilyReview", false, cx);
  }

  // Saves the cap the box holds, or `value` where Retry sends the one that failed: a value that is neither `off` nor a whole
  // number from 1 writes nothing and is an inline problem.
  saveCap(cx, value = this.settings.box.value().trim()) {
    const settings = this.settings;
    if (settings.saving) return;
    settings.receipt = false;
    settings.saveFailure = null;
    settings.capProblem = CAP_VALUE.test(value) ? null : CAP_PROBLEM;
    if (settings.capProblem !== null) {
      cx.notify();
      return;
    }
    settings.saving = true;
    settings.attempt = value;
    cx.notify();
    cx.spawn(async (cx) => {
      const { failure } = await this.run("settings-cap", value);
      settings.saving = false;
      settings.receipt = failure === null;
      settings.saveFailure = failure;
      if (failure === null) settings.capRead = value;
      cx.notify();
    });
  }

  // What a seat shows and would save: what main holds under its draft.
  seatValues(project, seat) {
    return { ...savedValues(seat), ...this.settings.drafts.get(seatKey(project.repository, seat)) };
  }

  // The settings of `seat` whose draft differs from what main holds.
  stagedNames(project, seat) {
    const draft = this.settings.drafts.get(seatKey(project.repository, seat)) ?? {};
    const saved = savedValues(seat);
    return settingNames(project, seat).filter((name) => Object.hasOwn(draft, name) && String(draft[name]) !== String(saved[name]));
  }

  // The seats of `project`, across its runtimes in the read's order, whose draft differs from what main holds.
  stagedSeats(project) {
    return project.seats.filter((seat) => this.stagedNames(project, seat).length > 0);
  }

  // The staged seats whose turns are refused, which keep Save off.
  refusedSeats(project) {
    return this.stagedSeats(project).filter((seat) => settingNames(project, seat).includes("maxTurns")
      && !turnsFit(String(this.seatValues(project, seat).maxTurns), seat.turnCap));
  }

  // The open seat and its project as the latest read gives them, or undefined.
  openSeat() {
    const { read, open } = this.settings;
    const project = open === null ? undefined : read?.projects.find((found) => found.repository === open.repository && editableProject(found));
    const seat = project?.seats.find((found) => found.runtime === open?.runtime && found.seat === open?.seat);
    return seat === undefined ? undefined : { project, seat };
  }

  // Collapses the open seat where the scope, the runtime shown, the Changed only filter or a read leaves it undrawn, and
  // closes the add-ons editor where the scope or a read leaves it undrawn, so Esc finds neither hidden.
  collapseHidden(cx) {
    const settings = this.settings;
    const editor = settings.read?.projects.find((found) => found.repository === settings.editing && editableProject(found) && Array.isArray(found.choices));
    if (editor === undefined || settings.scope !== settings.editing) settings.editing = null;
    if (settings.open === null) return;
    const open = this.openSeat();
    const drawn = open !== undefined && settings.scope === open.project.repository && shownRuntime(open.project, settings.runtime) === open.seat.runtime
      && (!settings.changedOnly || open.seat.changed.length > 0);
    if (!drawn) this.collapseSeat(cx);
  }

  // Opens `seat`, collapsing any other; a seat whose runtime has a turn limit gets a turn-limit box, made here, never while
  // rendering, whose text is the seat's draft turns.
  expandSeat(project, seat, cx) {
    const settings = this.settings;
    settings.turns?.release();
    settings.turns = null;
    settings.editing = null;
    settings.open = { repository: project.repository, runtime: seat.runtime, seat: seat.seat };
    if (settingNames(project, seat).includes("maxTurns")) {
      const box = InputState.new({ placeholder: "Turn limit" });
      box.set_value(String(this.seatValues(project, seat).maxTurns));
      box.on("change", (_event, cx) => {
        const open = this.openSeat();
        if (open !== undefined) this.setDraft(open.project, open.seat, { maxTurns: box.value() }, cx);
      });
      settings.turns = box;
    }
    cx.notify();
  }

  // Collapses the open seat and gives its Edit the keyboard, as Esc does and the seat's Collapse press.
  leaveSeat(cx) {
    this.settings.escaped = this.settings.open;
    this.collapseSeat(cx);
    this.seatReturn.focus();
  }

  collapseSeat(cx) {
    const settings = this.settings;
    settings.turns?.release();
    settings.turns = null;
    settings.open = null;
    cx.notify();
  }

  // Stages `patch` on `seat`: its draft keeps only the settings that differ from main, and is dropped when none does; an
  // edit clears the project's last save result.
  setDraft(project, seat, patch, cx) {
    const settings = this.settings;
    const key = seatKey(project.repository, seat);
    const next = unsavedPart(seat, { ...settings.drafts.get(key), ...patch });
    if (Object.keys(next).length === 0) settings.drafts.delete(key);
    else settings.drafts.set(key, next);
    if (settings.seatSave?.repository === project.repository) settings.seatSave = null;
    cx.notify();
  }

  // Puts `seat`'s draft at its release default, its turn-limit box included.
  resetSeat(project, seat, cx) {
    if (settingNames(project, seat).includes("maxTurns")) this.settings.turns?.set_value(String(seat.shipped.maxTurns));
    this.setDraft(project, seat, seat.shipped, cx);
  }

  // Drops every draft of `project`, the open seat's turn-limit box going back to main's turns.
  discardSeats(project, cx) {
    const settings = this.settings;
    for (const seat of project.seats) settings.drafts.delete(seatKey(project.repository, seat));
    const open = this.openSeat();
    if (open !== undefined && open.project === project && settings.turns !== null) settings.turns.set_value(String(savedValues(open.seat).maxTurns));
    if (settings.seatSave?.repository === project.repository) settings.seatSave = null;
    cx.notify();
  }

  // Whether an Undo of `save` has a value to give back and would reverse nothing main took since: every value it replaced
  // is known and one differs from the one sent, and the latest read did not fail and shows main holding every value sent.
  undoable(project, save) {
    return this.settings.failure === null && project.refreshFailed === undefined
      && save.changes.some(({ from, to }) => String(from) !== String(to))
      && save.changes.every(({ key, name, from, to }) => {
        const seat = project.seats.find((found) => seatKey(project.repository, found) === key);
        return from !== undefined && seat !== undefined && String(savedValues(seat)[name]) === String(to);
      });
  }

  // Stages the values `save` replaced, which Save to main then saves as any edit. One equal to the value sent is left out,
  // or a later move of main would show it as an edit.
  undoSeats(project, save, cx) {
    const settings = this.settings;
    this.collapseSeat(cx);
    for (const { key, name, from } of save.changes.filter((change) => String(change.from) !== String(change.to))) {
      settings.drafts.set(key, { ...settings.drafts.get(key), [name]: from });
    }
    settings.seatSave = null;
    if (this.refusedSeats(project).length === 0) this.landOn(SEATS_SAVE);
    cx.notify();
  }

  // Saves every staged seat of `project`, across its runtimes, in one `queue.mjs settings-save`: each setting whose draft
  // differs from main is one change, sent as `default` where it is the seat's release default, so the save clears the
  // override. A save that lands drops those drafts and reads again; a failed one keeps them, as does one the panel's command
  // limit ends with no result, which is not confirmed.
  saveSeats(project, cx) {
    const settings = this.settings;
    const staged = this.stagedSeats(project);
    if (this.writing() || staged.length === 0 || this.refusedSeats(project).length > 0) return;
    const sent = staged.flatMap((seat) => {
      const values = this.seatValues(project, seat);
      return this.stagedNames(project, seat).map((name) => ({ key: seatKey(project.repository, seat), name, to: values[name],
        setting: `seat.${seat.runtime}.${seat.seat}.${name}`, value: String(values[name]) === String(seat.shipped[name]) ? "default" : values[name] }));
    });
    /** @type {SeatSave} */
    const save = { repository: project.repository, saving: true, commit: null, warning: null, failure: null, unconfirmed: false, changes: [] };
    settings.seatSave = save;
    cx.notify();
    cx.spawn(async (cx) => {
      const { code, failure, stdout } = await this.run("settings-save", project.repository, ...sent.map(({ setting, value }) => `${setting}=${value}`));
      if (this.closed) return;
      const receipt = failure === null ? saveReceipt(stdout) : undefined;
      save.saving = false;
      save.unconfirmed = code === null;
      save.failure = failure ?? (receipt === undefined ? "the queue printed no save receipt" : null);
      if (save.failure === null) {
        save.commit = receipt?.commit ?? null;
        save.warning = receipt?.warning ?? null;
        save.changes = sent.map(({ key, name, to, setting }) => ({ key, name, from: receipt?.replaced[setting], to }));
        for (const seat of staged) settings.drafts.delete(seatKey(project.repository, seat));
        this.readSettings(cx);
      } else this.loadPulls(cx);
      cx.notify();
    });
  }

  clear(cx) {
    if (this.clearing) return;
    this.clearing = true;
    this.takeKeyboard();
    cx.spawn(async (cx) => {
      this.clearFailure = (await this.run("clear-digest")).failure;
      await this.load();
      this.clearing = false;
      cx.notify();
    });
  }

  // Runs one queue.mjs command for an item: its pressed button reads "Working" and its other controls are off until
  // the command ends. A refusal leaves the item open with one line naming the button; a success leaves `receipt`
  // and starts no refresh, since the next read confirms it; a made retro proposal instead keeps its
  // item open, its control giving way to the line saying so, and starts the refresh that reads the card it became; a sent
  // waiting menu answer reads the waiting menus again in the inbox and refreshes in a view, and one to a worker reads the
  // workers again however it ends, its refusal a line above the list and never on its card; the next menu answer takes such lines away; a written put-aside, accept or reject keeps
  // the record the queue printed, which its Undo hands back, and an undo that succeeds takes the receipt away. A command that
  // carried the owner's reply, typed or chosen, may repeat it as it fails, so its refusal is one of two fixed causes; one a
  // Coordinator was to take also leaves a delivery failure, until it is sent or dismissed. The panel hands queue.mjs the
  // item's key and never a path.
  press(item, label, args, receipt, cx) {
    if (this.running.has(item.key)) return;
    const [command, , action] = args;
    const remote = command === "remote-answer";
    if (remote || command === "answer-menu") this.remoteResults.clear();
    this.running.set(item.key, label);
    this.failures.delete(item.key);
    this.keepFocusInSheet(item);
    this.takeKeyboard();
    cx.notify();
    cx.spawn(async (cx) => {
      const { code, failure, stdout } = await this.run(...args);
      this.running.delete(item.key);
      if (remote) {
        const word = remoteWord({ failure, stdout });
        if (word === "saved") this.sent.add(item.key);
        else this.remoteResults.set(item.key, { word, line: remoteResultLine(item, word) });
        this.readRemote(cx);
        cx.notify();
        return;
      }
      const typed = command === "act" && action === "answer";
      const cause = failure !== null && (typed || command === "answer-menu") ? (code === null ? ANSWER_NOT_RUN : ANSWER_REFUSED) : failure;
      if (typed || (command === "answer-menu" && isCoordinatorMenu(item))) this.noteHandoff(item, cause);
      if (cause !== null) this.failures.set(item.key, `${label} failed: ${cause}`);
      else if (command === "undo") this.unmark(item, cx);
      else if (command === "answer-menu") {
        this.keepPlace(() => this.sent.add(item.key));
        if (this.view === "panel") this.readAsks(cx);
        else this.refresh(cx);
      } else if (action === "pick") {
        this.picks.add(`${item.key}#${args[4]}`);
        this.refresh(cx);
      } else if (receipt) this.mark(item, receipt, false, cx, { action, record: UNDOABLE.includes(action) ? stdout.trim() : "" });
      cx.notify();
    });
  }

  // Keeps the delivery failure of an answer a Coordinator was to take, or, where `cause` is null since it was sent, drops it.
  noteHandoff(item, cause) {
    if (cause === null) this.unstore(FAILURES, item.key);
    else {
      this.store(FAILURES, item.key, { at: new Date().toISOString(), repository: item.repository, card: item.card, title: titleOf(item),
        kind: "answer", cause, terminal: item.terminal });
    }
  }

  // Turns Show me first off for the merge drawn, at its head and write-up, and answers the marker question drawn, where
  // `item` is one. Its exit status and its last line say what is known of the marker and the job: told, or no question
  // waiting, leaves a receipt; refused leaves the card open with the reason; any other end leaves a delivery failure. The
  // queue is read again after each.
  release(item, merge, written, cx) {
    if (this.running.has(item.key)) return;
    const key = `${merge.repository}#${merge.card}`;
    const failureKey = `${key}:release`;
    const question = item.category === "menu" ? item : undefined;
    const args = ["show-first", key, "off", JSON.stringify(menuTerminalReports()), merge.head, merge.identity,
      ...(question === undefined ? [] : [question.terminal, question.askId])];
    this.running.set(item.key, RELEASE_LABEL);
    this.failures.delete(item.key);
    this.takeKeyboard();
    cx.notify();
    cx.spawn(async (cx) => {
      const { code, failure, stdout } = await this.run(...args);
      this.running.delete(item.key);
      const wake = code === 0 ? stdout.trim().split("\n").at(-1) : "";
      const receipt = wake.startsWith("wake: answered ") ? `Released at ${merge.head.slice(0, 7)}. Answer queued for the job`
        : wake === "wake: none waiting" ? "Marker removed; no question of its job was waiting" : undefined;
      if (receipt !== undefined) {
        this.unstore(FAILURES, failureKey);
        this.mark(item, receipt, false, cx, { action: "release", ...written });
      } else if (code === 1 || code === 2) this.failures.set(item.key, `Approve & release failed: ${failure}`);
      else {
        const [notTold, leftOff, unfinished] = FAILURE_CAUSES.release;
        this.store(FAILURES, failureKey, { at: new Date().toISOString(), repository: merge.repository, card: merge.card, title: merge.title,
          kind: "release", cause: code === 6 ? notTold : code === 7 ? leftOff : unfinished, terminal: question?.terminal });
      }
      this.refresh(cx);
      cx.notify();
    });
  }

  // Sends the note as the typed answer to the marker question `item`, which leaves Show me first on.
  requestChanges(item, cx) {
    const text = this.drafts.get(menuDraftKey(item, 0)).value().trim();
    if (text === "") {
      this.failures.set(item.key, NOTE_MISSING);
      cx.notify();
      return;
    }
    this.sendMenu(item, [{ text }], CHANGES_LABEL, cx);
  }

  // A written receipt also holds its action and the record that action's Undo hands back, "" where the queue printed none; a
  // Show me first card's holds its `fence`. A `local` one is its own press, which runs no command.
  mark(item, receipt, local, cx, written = {}) {
    this.keepPlace(() => this.store(HANDLED, versioned(item), { at: new Date().toISOString(), receipt, local, ...written, item: receiptItem(item, this.cardTitle(item)), confirmed: false }));
    this.failures.delete(item.key);
    this.keepFocusInSheet(item);
    if (this.boardReturn?.key === item.key) {
      this.boardReturn?.handle.release();
      this.boardReturn = null;
      this.focusHandle.focus();
    }
    cx.notify();
  }

  unmark(item, cx) {
    this.keepPlace(() => this.unstore(HANDLED, versioned(item)));
    this.keepFocusInSheet(item);
    cx.notify();
  }

  // Takes the keyboard to the Board title tracking `key`, which keeps it through the redraw that follows.
  holdBoardFocus(key, cx) {
    this.boardReturn?.handle.release();
    this.boardReturn = { key, handle: cx.focus_handle() };
    this.boardReturn.handle.focus();
  }

  // Runs one Board write for a card, the queue.mjs command `args`: a move at the version the panel drew, or a Show me first
  // state, which also carries `showFirst`, the state written. Its success line is `done` with MOVE_CONFIRMS, or, where the
  // write carries `outcome`, what that gives of the command's output. The pressed control reads "Working" and every Board move
  // control and switch is off until the write ends and, on success, until a read begun after it, or the one it asked for,
  // lands, or that one fails with no further read queued. A refusal leaves
  // one line naming the control on its card. The keyboard goes to the card's title, which keeps it through the refresh
  // that follows every press, or, for a press in the side sheet, stays in the sheet; a press while a refresh runs asks for
  // one more, since that one began before the write ended.
  /**
   * @param {{ repository: string }} board
   * @param {{ card: unknown }} card
   * @param {{ args: unknown[], label: string, done?: string, outcome?: (stdout: string) => string, showFirst?: unknown }} write
   * @param {Handle} cx
   * @param {boolean} [fromSheet]
   */
  writeCard(board, card, { args, label, done, outcome, showFirst }, cx, fromSheet = false) {
    if (this.boardMove !== null || this.boardMoved !== null) return;
    const key = `${board.repository}#${card.card}`;
    this.boardMove = { key, label };
    this.boardFailures.delete(key);
    if (fromSheet) this.takeKeyboardInSheet();
    else this.holdBoardFocus(key, cx);
    cx.notify();
    cx.spawn(async (cx) => {
      const { failure, stdout } = await this.run(...args);
      if (this.closed) return;
      this.boardMove = null;
      const at = Date.now();
      const read = this.refresh(cx);
      if (failure === null) this.boardMoved = { key, line: outcome?.(stdout) ?? `${done}${MOVE_CONFIRMS}`, at, read, showFirst };
      else this.boardFailures.set(key, `${label} failed: ${failure}`);
      cx.notify();
    });
  }

  // Takes hold of a Board card at a press, and gives the keyboard to the Board, whose Esc then ends the drag. Each
  // handler below records only what it saw and the pointer, so the target after one pointer event is the same whatever
  // order the card's, the column's and the Board's handlers run in.
  holdCard(board, card, rank, moves, event, cx) {
    this.drag = {
      key: `${board.repository}#${card.card}`, board, card, from: boardColumn(card), rank,
      count: board.cards.filter((each) => boardColumn(each) === "ready").length, moves, places: rank !== null && board.places === true,
      at: event.position, pointer: event.position, over: null, near: null, target: null,
    };
    this.focusHandle.focus();
    cx.notify();
  }

  dragOver(column, event, cx) {
    if (this.drag === null) return;
    this.drag.over = { column, bounds: event.bounds };
    this.drag.pointer = event.position;
    this.showDrag(cx);
  }

  dragNear(rank, event, cx) {
    if (this.drag === null) return;
    this.drag.near = { rank, bounds: event.bounds };
    this.drag.pointer = event.position;
    this.showDrag(cx);
  }

  dragPointer(event, cx) {
    if (this.drag === null) return;
    this.drag.pointer = event.position;
    this.showDrag(cx);
  }

  // Redraws only when where the card would land has changed.
  showDrag(cx) {
    const drag = /** @type {Drag} */ (this.drag);
    const target = dragTarget(drag);
    if (target?.column === drag.target?.column && target?.before === drag.target?.before) return;
    drag.target = target;
    cx.notify();
  }

  // A release over `column` ends the drag and runs the move it would land by, where it lands in that column.
  /** @param {string} column */
  dropCard(column, cx) {
    if (this.drag === null) return;
    const { key, board, card, target } = this.drag;
    this.endDrag(cx);
    if (target?.column === column) this.writeCard(board, card, moveWrite(key, card, target.move), cx);
  }

  endDrag(cx) {
    if (this.drag === null) return;
    this.drag = null;
    cx.notify();
  }

  // A press on a card's control is that control's, never its tile's and never a drag: it stops there and ends any drag in progress.
  controlPress(cx) {
    cx.stop_propagation();
    this.endDrag(cx);
  }

  // A press that reaches a view's root: an overlay stops it there, since Herdr drags the window by any press that reaches
  // it, and on the Board a press other than the one that began a drag ends that drag.
  rootPress(event, cx) {
    if (this.overlay !== null) cx.stop_propagation();
    if (this.drag !== null && (event.position.x !== this.drag.at.x || event.position.y !== this.drag.at.y)) this.endDrag(cx);
  }

  // Opens the side sheet of `opener`, a card (`{ repository, card }`) or a merge (`{ repository, sha, at }`), and moves
  // focus into it. A card's sheet reads every project again, and once the proof of the whole version its waiting merge
  // shows; a merge's reads only that merge's report. Each opening makes its own handle for focus to go back to; `from`
  // names the control that opened it, since a Board card has several.
  openSheet(opener, cx, from = null) {
    this.sheetFocus ??= cx.focus_handle();
    this.sheetClose ??= cx.focus_handle();
    this.sheetEnd ??= cx.focus_handle();
    this.sheetReturn?.release();
    this.sheetReturn = cx.focus_handle();
    this.returnDrawn = true;
    this.boardReturn?.handle.release();
    this.boardReturn = null;
    this.opener = { ...opener, from };
    this.sheetEntering = !this.sheetOpen && !this.sheetClosing;
    this.sheetOpen = true;
    this.sheetClosing = false;
    this.floorHovered = null;
    this.sheetOpenedAt = Date.now();
    if (opener.sha !== undefined) this.readReport(cx);
    else {
      const item = this.sheetItem();
      if (item?.category === "merge" && isComplete(item)) this.readSheetProof(item, cx);
      this.sheetRead = this.refresh(cx);
    }
    this.sheetFocus.focus();
    cx.notify();
    if (!this.sheetEntering) return;
    const opening = this.sheetReturn;
    cx.spawn(async (cx) => {
      await cx.sleep(SLIDE_WAIT_MS);
      if (this.sheetReturn !== opening || !this.sheetEntering) return;
      this.sheetEntering = false;
      cx.notify();
    });
  }

  // The opening card's board and card in the latest read (card undefined where the board lists no open card of that
  // number), or the cause why the read cannot show it.
  openerCard() {
    const state = this.state;
    if (state.kind === "unreadable") return { cause: `Card not shown: the queue cache is unreadable: ${state.error}` };
    if (state.kind !== "read") return { cause: "Card not shown: no queue read yet" };
    const { boards } = state.cache;
    if (!Array.isArray(boards)) return { cause: "Card not shown: this read has no boards this view can read" };
    const { repository, card } = this.opener;
    const board = boards.find((found) => found?.repository === repository);
    if (board === undefined) return { cause: `Card not shown: this read has no board for ${folderName(repository)}` };
    const cause = boardCause(board);
    if (cause !== null) return { cause };
    return { board, card: board.cards.find((found) => found.card === card) };
  }

  // The item of the latest read that the opening card's sheet shows, if any.
  sheetItem() {
    const { repository, card } = this.opener;
    return this.cachedItems().find((item) => item.repository === repository && item.card === card && TIERS.includes(item.category));
  }

  // Give focus back before the exit, including when the opener has become a receipt or left the view.
  closeSheet(cx) {
    if (!this.sheetOpen) return;
    this.sheetOpen = false;
    this.sheetEntering = false;
    this.sheetClosing = true;
    this.reportRuns += 1;
    let drawn = this.returnDrawn;
    if (this.opener.sha === undefined) {
      const { card } = this.openerCard();
      drawn = card !== undefined && (this.view === "board" ? boardColumn(card) !== null && this.returnDrawn : floorStage(card) !== null);
    }
    (drawn ? this.sheetReturn : this.focusHandle).focus();
    cx.notify();
    const opening = this.sheetReturn;
    cx.spawn(async (cx) => {
      // Herdr exposes no transition completion event. Allow time for the first draw of the exit target.
      await cx.sleep(SLIDE_MS + SLIDE_WAIT_MS);
      if (this.sheetReturn !== opening || !this.sheetClosing) return;
      this.sheetClosing = false;
      cx.notify();
    });
  }

  // Native events from a previous draw can arrive after Close or after another sheet opens.
  sheetAction(action) {
    if (!this.sheetOpen) return null;
    const opening = this.sheetReturn;
    return (...args) => {
      if (this.sheetOpen && this.sheetReturn === opening) action(...args);
    };
  }

  // A control that opens the side sheet of `opener`, a card or a merge: inert while the sheet is open, and the one that
  // opened it keeps the handle focus goes back to, which the render records as drawn.
  sheetOpener(id, opener) {
    const inert = this.sheetOpen;
    const opened = this.opener?.from === id;
    if (opened) this.returnDrawn = true;
    return Button.new(id).tab_stop(!inert)
      .when(!inert, (el) => el.cursor_pointer().on_click((_event, cx) => this.openSheet(opener, cx, id)))
      .when(opened, (el) => el.track_focus(this.sheetReturn));
  }

  // The report the queue kept for the repository's merge `sha`, noting its outcome, or null where the sha is none the
  // queue reads, or the kept file is missing, unreadable or not that merge's report in a form this panel reads.
  async keptReport(repository, sha) {
    if (!MERGE_SHA.test(sha)) return null;
    let kept;
    try {
      const text = await readTextFile(`${this.home}/fabraik-queue/reports/${keptReportName(repository, sha)}`);
      if (text === null) return null;
      kept = JSON.parse(text);
    } catch {
      return null;
    }
    if (kept?.format !== 1 || kept.key !== `${repository}@${sha}` || !isReport(kept.report) || kept.report.sha !== sha) return null;
    this.outcomes.set(kept.key, reportOutcome(kept.report));
    return kept.report;
  }

  // Runs the queue's report of the repository's merge `sha`, or joins the run of it already going, and notes the
  // outcome of a report it reads unless that report is unread for a passing reason, which the queue keeps no file of and
  // a later read may change; resolves to `{ failure }` or `{ report }`.
  runReport(repository, sha) {
    const key = `${repository}@${sha}`;
    if (!this.reading.has(key)) {
      this.reading.set(key, this.run("report", key).then(({ failure, stdout }) => {
        this.reading.delete(key);
        const read = failure === null ? readReportOutput(stdout) : { failure };
        if (read.report !== undefined && !(read.report.outcome === "unread" && read.report.lasting !== true)) {
          this.outcomes.set(key, reportOutcome(read.report));
        }
        return read;
      }));
    }
    return this.reading.get(key);
  }

  // On the Board, reads the reports of the merges its project's board lists, one at a time, skipping a merge already
  // noted: the kept report, else the queue's run of it, which an opening joins. A pass starts on a read whose
  // `refreshedAt` the last pass did not begin on, while none runs. It walks the list from just after the merge whose run
  // failed in the last pass, wrapping round so that merge comes last, or in the list's order with none. It looks at every
  // kept report but starts no run once one has failed, so an exhausted allowance costs one refused run per pass and a
  // merge whose run always fails blocks no other. A pass without a failed run forgets the failed merge. It marks no
  // merge seen.
  readMerges(cx) {
    if (this.view !== "board" || this.state.kind !== "read" || this.mergesReading) return;
    const { cache } = this.state;
    if (cache.refreshedAt === this.mergesReadOn) return;
    this.mergesReadOn = cache.refreshedAt;
    const { board, cause } = this.shownBoard(cache);
    if (cause !== null || mergesCause(board.merged) !== null) return;
    this.mergesReading = true;
    const after = board.merged.findIndex(({ sha }) => sha === this.mergeFailed) + 1;
    const walk = [...board.merged.slice(after), ...board.merged.slice(0, after)];
    cx.spawn(async (cx) => {
      let failed = null;
      for (const { sha } of walk) {
        if (this.outcomes.has(`${this.repository}@${sha}`)) continue;
        if (await this.keptReport(this.repository, sha) === null) {
          if (failed !== null) continue;
          if ((await this.runReport(this.repository, sha)).report === undefined) {
            failed = sha;
            continue;
          }
        }
        cx.notify();
      }
      this.mergeFailed = failed;
      this.mergesReading = false;
    });
  }

  // Shows the open merge's report: the one the queue kept at once, else the queue's run of it, and marks the merge seen
  // once a report shows. Each opening and Try again is counted, and closing the sheet counts one, so a reply to an
  // earlier one, or one landing after the sheet closed, is dropped, whenever it lands.
  readReport(cx) {
    const run = (this.reportRuns += 1);
    const { repository, sha } = this.opener;
    this.report = { checking: true };
    cx.notify();
    cx.spawn(async (cx) => {
      const kept = await this.keptReport(repository, sha);
      if (run !== this.reportRuns) return;
      if (kept === null) {
        this.report = { reading: true };
        cx.notify();
        const read = await this.runReport(repository, sha);
        if (run !== this.reportRuns) return;
        this.report = read;
      } else {
        this.report = { report: kept };
      }
      if (this.report?.report !== undefined) markSeen(repository, [sha]);
      cx.notify();
    });
  }

  // Moves focus one step inside the trap of the sheet (`first` its Close) or of a view `tabIn` serves, `container` the trap
  // itself. The end stop after its last control marks the place past it, whatever the trap draws, so a step onto it goes on
  // to `first`, and a step back from `first` or the trap itself starts from it; Herdr's own order takes every other step.
  moveInTrap(backward, { container, first, end }) {
    if (backward) {
      if (first.is_focused() || container.is_focused()) end.focus();
      // @ts-expect-error Herdr's window global has focus_prev, which the DOM Window type lacks
      window.focus_prev();
      return;
    }
    // @ts-expect-error Herdr's window global has focus_next, which the DOM Window type lacks
    if (!end.is_focused()) window.focus_next();
    if (end.is_focused()) first.focus();
  }

  // A press of Tab or Shift+Tab in the Settings view, Decisions or the Lightbox: moves inside the trap, then dispatches the
  // reveal, which in Settings and Decisions the part of a scroll area holding the keyboard handles by scrolling itself into
  // view, and stops the press there.
  tabIn(backward, cx) {
    const settings = this.view === "settings";
    this.moveInTrap(backward, { container: settings ? this.settingsFocus : this.focusHandle, first: this.trapFirst, end: this.trapEnd });
    // @ts-expect-error Herdr's window global has dispatch_action, which the DOM Window type lacks
    window.dispatch_action(REVEAL);
    cx.stop_propagation();
  }

  // `element` as the holder of this view's Tab trap: its key context, whose bindings dispatch `next` and `prev`. It ends the
  // reveal no row handles.
  trapsTab(element, context, next, prev) {
    return element.key_context(context).on_action(REVEAL, () => {})
      .on_action(next, (_action, cx) => this.tabIn(false, cx)).on_action(prev, (_action, cx) => this.tabIn(true, cx));
  }

  // The end stop of this view's Tab trap, drawn after its last control.
  trapStop(id) {
    return div().id(id).track_focus(this.trapEnd).tab_stop(true);
  }

  // The reveal handler of the row at `index` of the scroll area the handle `scroll` tracks.
  revealRow(scroll, index) {
    return (_action, cx) => {
      scroll.scroll_to_item(index);
      cx.notify();
    };
  }

  // `area` drawn as the Decisions area `name` over its `parts`, each `[key, part, apart]`: a key named for what the part
  // holds, since Herdr drops the keyboard from an element whose id changes, and what sets it apart from the part before,
  // if anything does beyond the area's gap.
  scrollArea(area, name, parts) {
    const { scroll } = this.areas[name];
    return area.track_scroll(scroll).children(parts.map(([key, part, apart], index) => div().id(`fabraik-queue-${name}-part:${key}`)
      .w_full().flex_none().when(index > 0 && apart !== undefined, apart).on_action(REVEAL, this.revealRow(scroll, index)).child(part)));
  }

  // `area`, the text that scrolls by the handle of the area `name` and holds `count` children, in a frame that is a Tab stop
  // named `label`. Herdr cannot scroll by an amount, so the frame's keys place a marker, the text's last child, at the edge
  // the view should reach and scroll to it; Left and Right are taken only where the text also scrolls `sideways`. The frame
  // holds the outline, since one on the text would scroll away with it. `shown` is what `showTop` is told once the draw ends:
  // where it is another thing than when last drawn, the marker is at the top from this draw on.
  scrollFrame(t, name, { label, shown, count, sideways = false }, area) {
    const text = this.areas[name];
    const { scroll, focus } = text;
    const at = text.shown === shown ? text.at : TOP;
    // Where the marker goes for a move of `step` along one axis: the last pixel to come into view forward, the first back.
    const edge = (offset, view, content, step) => (step > 0 ? Math.min(offset + view + step, content) - 1 : Math.max(offset + step, 0));
    const onKey = ({ key, modifiers }, cx) => {
      if (!focus.is_focused() || modifiers.control || modifiers.alt || modifiers.platform || modifiers.shift) return;
      const [offset, view, content] = [scroll.offset(), scroll.viewport_size(), scroll.content_size()];
      const page = view.height * 0.9;
      const down = { pagedown: page, pageup: -page, down: 40, up: -40, end: Infinity, home: -Infinity }[key];
      const across = sideways ? { right: 40, left: -40 }[key] : undefined;
      if (down !== undefined) text.at = { x: offset.x, y: edge(offset.y, view.height, content.height, down) };
      else if (across !== undefined) text.at = { x: edge(offset.x, view.width, content.width, across), y: offset.y };
      else return;
      scroll.scroll_to_item(count);
      cx.stop_propagation();
      cx.notify();
    };
    return v_flex().id(`fabraik-queue-frame-${name}`).w_full().flex_1().min_h(0).role("region").accessibility_label(label)
      .track_focus(focus).tab_stop(true).border_1().border_color(t.canvas).focus((s) => s.border_color(t.foreground)).on_key_down(onKey)
      .child(area.relative().child(div().absolute().left(at.x).top(at.y).w(1).h(1)));
  }

  // Asks for the top of the area `name` where it shows another thing than when last drawn, since its handle keeps its place
  // from one to the next, and puts its marker back there; `shown` is null where the area is not drawn. Called once its
  // content is built, so that a draw that fails changes nothing.
  showTop(name, shown) {
    const area = this.areas[name];
    if (area.shown === shown) return;
    area.shown = shown;
    area.at = TOP;
    if (shown !== null) area.scroll.scroll_to_item(0);
  }

  // Closes this copy's overlay, of which the panel has none, or, in Settings opened from a Board, replaces it with that Board, its Coordinator controls
  // open; the one keyed overlay is replaced in place, so nothing is closed. The keyboard stays with Herdr, which refuses a
  // focus during render, and the Board gives it to Project settings once it loads.
  // A Lightbox marks its close for the copy that opened it.
  closeView() {
    if (this.view === "lightbox") setShared(shotClosedKey(this.overlay), true);
    if (this.returnsToBoard()) openView("board", this.repository, { controls: true });
    else if (this.view !== "panel") closeOverlay(this.overlay);
  }

  // Hides the panel in Herdr's layout, which keeps this copy alive.
  hidePanel() {
    run("layout.hide", { id: "panel" });
  }

  // Whether Close and Esc return to the Board: this copy is Settings that a Board's Project settings opened.
  returnsToBoard() {
    return this.view === "settings" && props()?.from === "board";
  }

  // A press that replaces the control holding the keyboard, an answer drawing its receipt or Undo, leaves Esc and Tab
  // reaching nothing in the sheet, so the sheet takes the keyboard, as when it opened, unless Close, which no press
  // replaces, holds it. A read that changes or removes the sheet card's answers replaces their controls as a press does.
  // A command's answer lands after its press, when the sheet may be closed or show another card. Its button drops the
  // keyboard as it disables, so its press calls this as it starts too.
  keepFocusInSheet(item) {
    if (!this.sheetOpen || item.repository !== this.opener.repository || item.card !== this.opener.card) return;
    this.takeKeyboardInSheet();
  }

  takeKeyboardInSheet() {
    if (!this.sheetClose.is_focused()) this.sheetFocus.focus();
  }

  // A Settings press that disables or removes its own control, Refresh, Save, Retry, Discard, Reset to default, Open settings,
  // a group's pull request control or Undo, drops the keyboard with it, leaving Esc and Tab reaching nothing, so the view takes
  // the keyboard as its press starts.
  takeKeyboardInSettings() {
    this.settingsFocus.focus();
  }

  // Gives the Decisions view the keyboard as a press starts that disables or removes its own control, where the shown card
  // gives way to another or to a new version, and where a read leaves nothing to draw: Herdr would hand it to the terminal
  // behind the overlay, which would take what the owner types next. An open sheet, Lightbox or project list keeps it.
  takeKeyboard() {
    if (this.view !== "decisions" || this.sheetOpen || this.shotReturn?.open || this.projectsOpen) return;
    this.focusHandle.focus();
  }

  // The versioned keys of the queue items of the card the sheet shows.
  sheetKeys(items) {
    const { repository, card } = this.opener;
    return new Set(items.filter((item) => item.repository === repository && item.card === card).map(versioned));
  }

  send(item, cx) {
    const reply = this.drafts.get(versioned(item)).value().trim();
    if (reply === "" || reply.length > MAX_ANSWER) {
      this.failures.set(item.key, `${SEND_LABEL} failed: ${reply === "" ? "the answer is empty" : `the answer is ${reply.length} characters, over the ${MAX_ANSWER} limit`}`);
      cx.notify();
      return;
    }
    this.press(item, SEND_LABEL, ["act", item.key, "answer", item.version, reply], item.category === "merge" ? RECEIPTS.relay : RECEIPTS.answer, cx);
  }

  // What the owner has picked and typed for each question of the waiting menu `item`.
  menuEntries(item) {
    return menuForm(item).map((q, index) => {
      const key = menuDraftKey(item, index);
      const picked = this.chosen.get(key) ?? new Set();
      const choices = q.options.map((option) => option.label).filter((label) => picked.has(label));
      const text = this.drafts.get(key).value().trim();
      return { ...(choices.length > 0 && { choices }), ...(text !== "" && { text }) };
    });
  }

  // Sends one answer covering every question of the waiting menu `item` through `queue.mjs answer-menu`, which checks it and
  // writes it for the job's hook; nothing is typed into the job's terminal. A question whose last line begins `Approval covers `
  // sends that line as `--covers=<line>`, so the pick is bound to what was drawn; a pick accepting testing gaps also sends the
  // whole drawn question as `--shown=<question>`, since its writer compares the lines it lists. A worker's goes through
  // `queue.mjs remote-answer` with the exact ask drawn, and never holds an approval.
  sendMenu(item, entries, label, cx) {
    if (entries.some((entry) => Object.keys(entry).length === 0)) {
      this.failures.set(item.key, `${label} failed: choose or type an answer for every question`);
      cx.notify();
      return;
    }
    const answer = JSON.stringify(menuAnswer(item, entries));
    if (item.machine !== undefined) {
      this.press(item, label, ["remote-answer", item.machine, item.machineId, item.terminal.slice(item.machine.length + 1), item.askId, item.digest, item.generation,
        "--answer", answer], null, cx);
      return;
    }
    const form = menuForm(item);
    const last = form.length === 1 ? form[0].question.split("\n").at(-1) : "";
    const approval = last.startsWith("Approval covers ")
      ? [`--covers=${last}`, ...(entries[0].choices?.includes(ACCEPT_GAPS) ? [`--shown=${form[0].question}`] : [])] : [];
    this.press(item, label, ["answer-menu", item.terminal, item.askId, "--answer", answer, ...approval], null, cx);
  }

  // Picks or drops `label` for question `q`: a single-select question keeps one pick and clears its typed text.
  choose(item, q, key, label, on, cx) {
    const picked = new Set(q.multiSelect ? this.chosen.get(key) : []);
    if (on) picked.add(label);
    else picked.delete(label);
    this.chosen.set(key, picked);
    if (on && !q.multiSelect) this.drafts.get(key).set_value("");
    cx.notify();
  }

  // Esc ends a drag, closes the sheet, is consumed during its exit, in Settings collapses the open seat, giving the keyboard to
  // its Edit, or closes the add-ons editor, giving the keyboard to its button (the view while a write runs), or closes this
  // copy's overlay, or returns to
  // the Board whose Project settings opened it, or hides the panel, whose drafts Herdr keeps. In Decisions c clears the digest, and j selects the next
  // card of the rail and k the one before, stopping at each end, with no modifier held; none of them acts while an input holds
  // the keyboard, where it is typed text, while the project list is open, or while the sheet is open, which keeps every key
  // from the view beneath. The Lightbox has its own keys: Esc, which goes no further, and left and right.
  // A text or picture that scrolls takes its own keys first, in `scrollFrame`.
  keyDown({ key, modifiers }, cx) {
    if (this.view === "lightbox") {
      if (key === "escape") {
        cx.stop_propagation();
        this.closeView();
      } else if (key === "left" || key === "right") this.stepShot(key === "left" ? -1 : 1, cx);
      return;
    }
    if (key === "escape") {
      if (this.drag !== null) this.endDrag(cx);
      else if (this.sheetOpen) this.closeSheet(cx);
      else if (this.sheetClosing) cx.stop_propagation();
      else if (this.view === "settings" && this.settings.open !== null) this.leaveSeat(cx);
      else if (this.view === "settings" && this.settings.editing !== null) this.closeAddons(cx);
      else if (this.overlay !== null) this.closeView();
      else if (this.view === "panel") this.hidePanel();
      return;
    }
    if (this.view !== "decisions" || this.state.kind !== "read") return;
    if (this.sheetOpen || this.projectsOpen || modifiers.control || modifiers.alt || modifiers.platform || this.typing.size > 0) return;
    if (key === "c" && digestOf(this.state.cache).length > 0) this.clear(cx);
    if ((key === "j" || key === "k") && !modifiers.shift) this.step(key === "j" ? 1 : -1, cx);
  }

  // The open question that stands for `merge` among `items`: its job's marker, deliver or approval question, while it can be
  // answered here and has not been. A merge gives up its place and its controls to that question alone.
  askFor(merge, items = this.cachedItems()) {
    return merge.category !== "merge" ? undefined : items.find((item) => standsForMerge(item)
      && item.repository === merge.repository && Number(item.card) === merge.card && !this.answeredAsk(item));
  }

  // The title of an item's card and receipt: its merge's for a question that stands for its card's merge or did until it was
  // answered, while the read holds that merge, else its own. An undelivered question whose session has gone stands for none.
  cardTitle(item) {
    const stands = standsForMerge(item) || (asksAboutMerge(item) && item.delivery !== "undelivered" && this.answeredAsk(item));
    return (stands ? mergeOf(this.cachedItems(), item)?.title : undefined) ?? titleOf(item);
  }

  // The items of `items` that wait on the owner here, each card once, which Decisions, the Inbox and the header draw and
  // count. Every other item of a waiting kind is handled, parked, put aside with its card, or a merge its own question
  // stands for.
  waitingItems(items) {
    return items.filter((item) => !isParked(item) && this.isOpen(item, items));
  }

  // The items another computer holds, which no count includes.
  parkedItems(items) {
    return items.filter((item) => isParked(item) && this.isOpen(item, items));
  }

  isOpen(item, items) {
    return WAITING.includes(item.category) && !this.answeredAsk(item) && this.askFor(item, items) === undefined && !this.isAside(item, items);
  }

  // Whether the owner handled the card of `item`, a merge or a question that stands for one, in either form: a record's fence
  // holds for its merge and no fresh question is asked, or its merge's own question is put aside. A put-aside's fence holds
  // through every read; a release's only until a read confirms it.
  isAside(item, items) {
    const asks = standsForMerge(item);
    const merge = item.category === "merge" ? item : asks ? mergeOf(items, item) : undefined;
    if (merge === undefined) return false;
    if (!asks && items.some((ask) => standsForMerge(ask) && mergeOf(items, ask) === merge && this.markOf(ask)?.local === true)) return true;
    return [...this.stored(HANDLED).good.values()].some((record) => this.fenceHolds(record, items)
      && mergeOf(items, record.item) === merge && !(asks && isFresh(record, item)));
  }

  fenceHolds(record, items) {
    return (record.local || !record.confirmed) && isFenced(record, mergeOf(items, record.item));
  }

  inProject(item) {
    return this.project === null || item.repository === this.project;
  }

  // The rail's cards under the project filter, in drawn order: the waiting ones, then the parked ones.
  railCards(items) {
    return [railOrder(this.waitingItems(items)), this.parkedItems(items)].map((cards) => cards.filter((item) => this.inProject(item)));
  }

  // Selects the card `by` places along the rail from the selected one, stopping at each end. The handled cards have none.
  step(by, cx) {
    if (this.handledListed) return;
    const { items } = this.state.cache;
    const cards = this.railCards(items).flat();
    const shown = this.selectedItem(items);
    const next = cards[Math.min(Math.max(cards.indexOf(shown) + by, 0), cards.length - 1)];
    if (next === undefined) return;
    if (next !== shown) this.takeKeyboard();
    this.selected = next.key;
    this.railSought = next.key;
    cx.notify();
  }

  // The card the Decisions view selects among `items`: the one `this.selected` names while the rail holds it; else, as under
  // another project's filter, the waiting card at its rail position, counting the waiting cards before it, else the last; the
  // first waiting card where none is named. A parked card is selected only by name.
  selectedItem(items) {
    const [waiting, parked] = this.railCards(items);
    const named = [...waiting, ...parked].find((item) => item.key === this.selected);
    if (named !== undefined) return named;
    const open = this.waitingItems(items);
    const counted = items.filter((item) => item.key === this.selected || open.includes(item));
    const order = [...railOrder(counted.filter((item) => !isParked(item))), ...counted.filter(isParked)];
    const at = order.findIndex((item) => item.key === this.selected);
    return waiting[at === -1 ? 0 : order.slice(0, at).filter((item) => waiting.includes(item)).length] ?? waiting.at(-1);
  }

  // Runs `change`, which may take the shown Decisions card from the rail. That card stays selected while the rail holds it;
  // else the waiting card the rail then draws in its place is, or the last, as for a parked one, and the view takes the
  // keyboard, since the shown card's controls go with it. It takes it too where the card stays at a new version, its own or
  // that of the merge whose proof it draws: the proof starts again, and the note box and the release go with their version.
  keepPlace(change) {
    if (this.view !== "decisions") {
      change();
      return;
    }
    const before = this.cachedItems();
    const shown = this.selectedItem(before);
    const place = this.railCards(before)[0].indexOf(shown);
    const was = shown === undefined ? undefined : this.drawnVersion(shown);
    change();
    const items = this.cachedItems();
    const [waiting, parked] = this.railCards(items);
    if (shown === undefined) this.selected = this.selectedItem(items)?.key ?? null;
    else {
      const kept = [...waiting, ...parked].find((item) => item.key === shown.key);
      this.selected = (kept ?? waiting[place] ?? waiting.at(-1))?.key ?? null;
      if (kept === undefined || this.drawnVersion(kept) !== was) this.takeKeyboard();
    }
  }

  // Whether the Decisions view's own controls lie beneath the open sheet, which holds none of them, so that each takes no
  // press and no Tab. The Floor and the Board draw their items' controls inside the sheet, and the inbox opens none; a Board
  // Needs you entry's own Accept and Reject are made inert by `needsFooter`.
  beneathSheet() {
    return this.sheetOpen && this.view === "decisions";
  }

  itemControlsInert(fromSheet) {
    return fromSheet ? !this.sheetOpen : this.beneathSheet();
  }

  itemAction(fromSheet, action) {
    if (fromSheet) return this.sheetAction(action);
    return this.beneathSheet() ? null : action;
  }

  // The item's response button, drawn by `build`: the pressed one reads "Working", and every one is off while a command of
  // the item runs. An outlined one rests in `border` in the Inbox and in `muted` elsewhere.
  response(t, item, name, label, onClick, solid = false, off = false, build = /** @type {typeof controlButton} */ (solid ? solidButton : controlButton)) {
    const running = this.running.get(item.key);
    return build(t, `fabraik-queue-${name}-${item.key}`, running === label ? "Working" : label, onClick,
      running !== undefined || off, this.view === "panel" ? t.border : t.muted);
  }

  // The answer box with its send control at the box's height: off while the box is empty or a command of the item runs.
  // The Inbox's is a square arrow, a spinner while the answer is sent; a view's is a solid "Send", led by the spinner then.
  // A waiting menu's box is its draft `key`, and its send control sends the menu's answer.
  answerBox(t, item, label, fromSheet, key = versioned(item)) {
    const sending = this.running.get(item.key) === SEND_LABEL;
    const off = this.running.has(item.key) || this.drafts.get(key).value().trim() === "";
    const send = this.itemAction(fromSheet, (_event, cx) => {
      if (item.category === "menu") this.sendMenu(item, this.menuEntries(item), SEND_LABEL, cx);
      else this.send(item, cx);
    });
    const id = `fabraik-queue-answer-${item.key}`;
    const name = `Send answer for ${menuRecipient(item)}`;
    const box = h_flex().w_full().items_stretch().gap(6).child(this.answerInput(t, key, label, fromSheet));
    if (this.view !== "panel") {
      const word = sending ? h_flex().items_center().gap(6).child(svg(SPINNER).size(14).flex_none().text_color(t.solid_foreground).spin(900)).child("Send") : "Send";
      return box.child(solidButton(t, id, word, send, off).flex_none().accessibility_label(name));
    }
    const icon = svg(sending ? SPINNER : CHEVRON_RIGHT).size(14).flex_none().text_color(sending ? t.working : off ? t.dim : t.muted);
    return box
      .child(pressedBy(Button.new(id).accessibility_label(name).w(28).flex_none()
        .flex().items_center().justify_center().rounded(6).border_1().border_color(t.border)
        .focus((s) => s.border_color(t.foreground)).disabled(off), send)
        .when(!off && send !== null, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .child(sending ? icon.spin(900) : icon));
  }

  answerInput(t, key, label, fromSheet) {
    return Input.new(this.drafts.get(key)).accessibility_label(label).flex_1().min_w(0).min_h(28).px(8).rounded(6).border_1()
      .border_color(t.muted).bg(t.background).when(this.itemControlsInert(fromSheet), (el) => el.tab_stop(false).disabled(true));
  }

  // A waiting menu's open card: a deliver or marker question shows the decision card and screenshots of the merge item of
  // its own repository and card, exactly as that item shows them, once the read for it is drawn and where `versionFault`
  // finds none, that it is reading while that read runs, or why it shows none; a permission prompt its tool and command,
  // and where the call is not shown whole a line saying so; a plan as Markdown; a single question's text with its options'
  // descriptions (a menu with several questions draws them with its answers).
  menuDetail(item, t, fromSheet = false) {
    if (showsMerge(item)) {
      const state = this.reviewRead(item);
      if (state === "reading") {
        return [h_flex().items_center().gap(6).child(svg(SPINNER).size(13).flex_none().text_color(t.working).spin(900))
          .child(mutedLine(t, "Reading the decision card"))];
      }
      if (state === "failed") {
        return [problemLine(t, `${CARD_NOT_READ}: ${this.readFailure() ?? "a queue read that began before this question was saved last"}`)];
      }
      if (this.state.kind === "absent") return [problemLine(t, `${CARD_NOT_READ}: no saved queue was found`)];
      if (this.state.kind === "unreadable") return [problemLine(t, `${CARD_NOT_READ}: ${this.state.error}`)];
      const none = `No decision card is shown here for card ${item.card}`;
      if (item.repository === undefined) return [mutedLine(t, `${none}: its project could not be read: ${item.repositoryUnread}`)];
      const merge = this.savedMerge(item);
      if (merge) return this.itemDetail(merge, t, fromSheet);
      const fault = versionFault(mergeOf(this.cachedItems(), item), item);
      if (fault !== undefined) return [mutedLine(t, fault)];
      const cache = this.state.kind === "read" ? this.state.cache : undefined;
      const board = Array.isArray(cache?.boards) ? cache.boards.find((found) => found?.repository === item.repository) : undefined;
      // A raw failure line is left out, since the line before it already gives the cause.
      const lines = (cache === undefined ? [] : this.projectProblems(cache, board, item.repository))
        .filter((text) => typeof text === "string" && !text.includes(" raw failure: "));
      const causes = [...new Set([
        // An empty `boards` with no line of its own means no project was read, so the machine record's problem is the cause.
        ...(lines.length > 0 ? lines : cache?.boards?.length === 0 ? listedProblems(cache.machineProblems) : [board?.unreadable]),
        ...this.cachedItems().filter((found) => found.category === "problem" && found.repository === item.repository)
          .map((found) => found.problem),
      ].filter((text) => typeof text === "string"))];
      return [mutedLine(t, `${none}: ${causes.join("; ") || "the saved queue holds none for it"}`)];
    }
    if (item.kind === "permission") {
      return [mutedLine(t, oneLine(`${item.toolName}: ${item.input ?? ""}`)), ...(item.whole === true ? [] : [mutedLine(t, MENU_NOT_WHOLE)])];
    }
    if (item.kind === "plan") return [TextView.markdown(`queue-plan-${item.key}`, item.plan)];
    return isSimple(item) ? this.questionLines(t, item.questions[0]) : [];
  }

  questionLines(t, q) {
    return [div().child(wordsOf(q.question)), ...q.options.filter((option) => option.description).map((option) => mutedLine(t, `${option.label}: ${option.description}`))];
  }

  itemDetail(item, t, fromSheet = false) {
    if (item.category === "menu") return this.menuDetail(item, t, fromSheet);
    if (item.category === "merge") {
      if (item.missing) return [problemLine(t, `Proof missing: ${item.missing.fact}. ${item.missing.next}`)];
      return [
        ...(textOf(item.reason) ? [mutedLine(t, item.reason)] : []),
        ...(item.decisionCard ? [TextView.markdown(`queue-card-${item.key}`, item.decisionCard)] : []),
        ...(item.visual === "none" ? [mutedLine(t, "No visual change")] : shotsOf(item).map((_shot, at, shots) =>
          this.enlargeShot(t, `fabraik-queue-shot:${item.key}:${at}`, shots, at, fromSheet, (picture) => picture.w_full().max_h(SHOT_MAX_HEIGHT)))),
      ];
    }
    if (item.category === "question") return [div().child(item.question)];
    return [
      ...(textOf(item.reason) ? [mutedLine(t, item.reason)] : []),
      ...(isRetro(item) ? retroDetail(t, item) : item.scope ? [TextView.markdown(`queue-scope-${item.key}`, item.scope)] : []),
    ];
  }

  // The saved queue's items, none where the inbox found it absent or unreadable.
  cachedItems() {
    return this.state.kind === "read" ? this.state.cache.items : [];
  }

  // The inbox's controls on a waiting menu whose card it does not show whole: Retry, which reads the queue for it again,
  // and the control that opens Decisions to read it. None while it is reading, and none in any other view.
  readInDecisions(t, item) {
    if (this.view !== "panel" || this.reviewRead(item) === "reading") return [];
    return [
      controlButton(t, `fabraik-queue-retry-${item.key}`, "Retry", (_event, cx) => this.readFor(cx, [item]))
        .accessibility_label(`Retry for ${menuRecipient(item)}`),
      controlButton(t, `fabraik-queue-read-${item.key}`, READ_IN_DECISIONS, () => openView("decisions", undefined, { fresh: true })),
    ];
  }

  // A waiting menu's controls. A deliver menu whose job did not ask about the version of a decision card drawn for it
  // offers no yes, as while its card is not read or `versionFault` draws none: one question offers its other choices and
  // several offer no answer control, with `readInDecisions`'s controls and, where a complete card is drawn, the line saying
  // the job recorded no version; a marker question whose card is not shown, or lacks proof, adds those controls to its
  // own. Otherwise one single-select question: each choice is a button, the approving one solid, beside the answer box,
  // and in the inbox a question's choices are option tiles instead; several questions or a multi-select: a group of
  // toggles and a box for each question and one Send answers. Where it was sent or could not be delivered, the line saying
  // so, with Dismiss; an undelivered answer on a question that still waits keeps the line above the same controls and no
  // Dismiss. In Decisions a marker question asked alone, its merge saved, has its merge's release footer instead, and one
  // asked with others adds Put aside. An approving choice the queue cannot record is drawn off, is never the solid or
  // preferred one and promotes no other, and its cause is the first line. A worker's last known ask has one line alone.
  menuResponses(item, t, local, fromSheet) {
    if (item.lastKnown) {
      return { lines: [["last-known", mutedLine(t, `Last known question. It cannot be answered here until ${item.machine} is read again.`)]], buttons: [] };
    }
    const session = menuSession(item);
    if (item.delivery === "undelivered") {
      const words = item.words === undefined ? "" : ` Your answer: ${item.words}.`;
      const problem = problemLine(t, `Not delivered: ${item.cause}.${words} Answer in the ${session}'s tab or send again.`);
      if (!item.answerable) return { lines: [["undelivered", problem]], buttons: [local("dismiss", "Dismiss", RECEIPTS.dismissed)] };
      const again = this.menuResponses({ ...item, delivery: undefined }, t, local, fromSheet);
      return { ...again, lines: [["undelivered", problem], ...again.lines] };
    }
    if (HELD_RECEIPTS.has(item.delivery)) return { lines: [["sent", mutedLine(t, HELD_RECEIPTS.get(item.delivery))]], buttons: [] };
    if (item.delivery === "queued" || item.delivery === "sent" || this.sent.has(item.key)) {
      return { lines: [["sent", mutedLine(t, sentReceipt(item))]], buttons: [] };
    }
    if (!item.answerable) return { lines: [], buttons: [] };
    const released = this.releasedBy(item);
    if (released !== undefined) return this.releaseResponses(item, released, t);
    const form = menuForm(item);
    const preferred = isCoordinatorMenu(item) || isHeldMenu(item) ? undefined
      : form[0].options.find((option) => APPROVING.includes(option.label) && unrecordable(item, option.label) === undefined);
    const approving = preferred === undefined && form[0].options.some((option) => unrecordable(item, option.label) !== undefined)
      ? undefined : (preferred ?? form[0].options[0]).label;
    const recipient = menuRecipient(item);
    const refusals = [...new Set(form.flatMap((q) => q.options.map((option) => unrecordable(item, option.label))).filter((cause) => cause !== undefined))]
      .map((cause) => [`unrecordable:${cause}`, mutedLine(t, `${CANNOT_RECORD}${cause}`)]);
    const choice = ({ label }, index) => {
      const off = unrecordable(item, label) !== undefined;
      return this.response(t, item, `choice-${index}`, label,
        this.itemAction(fromSheet, (_event, cx) => this.sendMenu(item, [{ choices: [label] }], label, cx)), label === approving, off).accessibility_label(`${label} for ${recipient}`);
    };
    if (isDeliver(item)) {
      const merge = this.savedMerge(item);
      if (!askedAbout(merge, item)) {
        // A complete card drawn here is an unversioned question's; a fault's line stands in the card's place.
        return {
          lines: [...refusals, ...(isComplete(merge) ? [["version", mutedLine(t, MENU_NO_VERSION)]] : [])],
          buttons: [
            ...(isSimple(item) ? form[0].options.flatMap((option, index) => (option.label === DELIVER_APPROVE ? [] : [choice(option, index)])) : []),
            ...this.readInDecisions(t, item),
          ],
        };
      }
    }
    const shown = this.savedMerge(item);
    const reading = isMarkerQuestion(item) && (shown === undefined || shown.missing) ? this.readInDecisions(t, item) : [];
    if (!isSimple(item)) {
      const complete = this.menuEntries(item).every((entry) => Object.keys(entry).length > 0);
      const send = this.response(t, item, "send", MENU_SEND_ALL,
        this.itemAction(fromSheet, (_event, cx) => this.sendMenu(item, this.menuEntries(item), MENU_SEND_ALL, cx)), true, !complete);
      const asideToo = this.view === "decisions" && isMarkerQuestion(item);
      return {
        lines: [...refusals, ...form.map((q, index) => [`question:${index}`, this.menuGroup(t, item, q, menuDraftKey(item, index), fromSheet)]),
          ...(asideToo ? [["release", mutedLine(t, RELEASE_AT_BOARD)]] : [])],
        buttons: [send.when(isCoordinatorMenu(item) || isHeldMenu(item), (el) => el.accessibility_label(`${MENU_SEND_ALL} for ${recipient}`)), ...reading,
          ...(asideToo ? [this.asideButton(t, item, this.fenceOf(item, mergeOf(this.cachedItems(), item)))] : [])],
      };
    }
    const label = `Other answer for ${recipient}`;
    if (this.view !== "panel") return { lines: [...refusals, ["label", div().child(label)], ["answer", this.answerBox(t, item, label, fromSheet, menuDraftKey(item, 0))]], buttons: form[0].options.map(choice) };
    // The Inbox draws a single question's choices as tiles in the card's body, and its visible label muted.
    const lines = [...refusals, ["label", mutedLine(t, label).text_size(11.5)], ["answer", this.answerBox(t, item, label, fromSheet, menuDraftKey(item, 0))]];
    if (item.kind !== "question" || isDeliver(item)) return { lines, buttons: form[0].options.map(choice) };
    return { lines, buttons: reading, tiles: form[0].options.map((option, index) => this.optionTile(t, item, index, option, option.label === approving)) };
  }

  // An Inbox option tile: one choice of a single question, its label over its description, the preferred one outlined and
  // tinted in the question's role, its description in the foreground since muted on that tint is under 4.5:1. It sends at
  // once, reads "Working" while its answer is sent and is off while a command of the ask runs.
  optionTile(t, item, index, { label, description }, preferred) {
    const running = this.running.get(item.key);
    const off = running !== undefined || unrecordable(item, label) !== undefined;
    return pressedBy(Button.new(`fabraik-queue-choice-${index}-${item.key}`).accessibility_label(`${label} for ${menuRecipient(item)}`)
      .w_full().px(10).py(8).flex().flex_col().items_start().gap(2).rounded(6).border_1()
      .border_color(preferred ? t.ansi5 : t.border).bg(preferred ? faint(t, t.ansi5) : t.surface)
      .focus((s) => s.border_color(t.foreground)).disabled(off), (_event, cx) => this.sendMenu(item, [{ choices: [label] }], label, cx))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .child(div().text_size(12.5).font_semibold().text_color(off ? t.dim : t.foreground).child(running === label ? "Working" : label))
      .when(typeof description === "string" && description !== "", (el) => el.child(div().text_size(11.5).text_color(off ? t.dim : t.muted).child(description)));
  }

  // One question of a waiting menu that takes several or several picks: its text, its options' descriptions, a line saying
  // where it takes more than one pick, a toggle for each option and its own answer box under its visible name.
  menuGroup(t, item, q, key, fromSheet) {
    const change = this.itemAction(fromSheet, (checked, cx, label) => this.choose(item, q, key, label, checked, cx));
    const picked = this.chosen.get(key) ?? new Set();
    const toggle = ({ label }, index) => {
      const refused = unrecordable(item, label) !== undefined;
      const on = picked.has(label) && !refused;
      const off = change === null || this.running.has(item.key) || refused;
      return Toggle.new(`fabraik-queue-choice-${index}-${key}`).pressed(on).disabled(off).accessibility_label(`${label} for ${menuRecipient(item)}`)
        .h(24).min_w(24).px(8).flex().items_center().rounded(6).border_1().border_color(on ? t.accent : t.muted)
        .focus((s) => s.border_color(t.foreground)).text_color(off ? t.dim : t.foreground)
        .when(on, (el) => el.bg(tint(t, t.accent)))
        .when(!off, (el) => el.cursor_pointer())
        .when(!off && !on, (el) => el.hover((s) => s.bg(t.hover)))
        .when(change !== null, (el) => el.on_change((checked, cx) => change(checked, cx, label)))
        .child(label);
    };
    const label = `Other answer to ${q.header}`;
    return v_flex().gap(6).children(this.questionLines(t, q))
      .when(q.multiSelect, (el) => el.child(mutedLine(t, MENU_SEVERAL)))
      .child(h_flex().flex_wrap().gap(6).children(q.options.map(toggle)))
      .child(div().child(label))
      .child(this.answerInput(t, key, isCoordinatorMenu(item) || isHeldMenu(item) ? `${label} for ${menuRecipient(item)}` : label, fromSheet));
  }

  // The merge whose Show me first the Decisions footer of `item` releases: an In review merge itself, or the saved merge of
  // its job's marker question, where that is asked alone and can be answered here; none in any other view.
  releasedBy(item, items = this.cachedItems()) {
    if (this.view !== "decisions") return undefined;
    if (item.category === "merge") return item.column === "In review" ? item : undefined;
    return isMarkerQuestion(item) && isSimple(item) && item.answerable === true ? mergeOf(items, item) : undefined;
  }

  // The line saying why the version drawn cannot be released, or null where it can.
  releaseOff(item, merge, t) {
    const line = (text) => mutedLine(t, text).text_size(11);
    if (!isComplete(merge)) return line(`Release needs the saved proof of this version: ${merge.missing?.fact ?? "the saved queue does not name it"}`);
    if (!isText(merge.decisionCard) || merge.decisionCard.trim() === "") return line("Release needs the saved proof of this version: its decision card is empty");
    // An In review merge's own `version` is its card's, so only a question's is judged.
    if (item.category === "menu") {
      const cause = versionCause(item);
      if (cause !== undefined) return line(`The version this question asks about was not read: ${cause}`);
      if (item.version !== undefined && !askedAbout(merge, item)) {
        return item.version.head === merge.head ? line(MENU_OTHER_VERSION)
          : commitLine(t, [["The saved proof is commit ", merge.head], [" The job asked about ", item.version.head]]);
      }
    }
    const board = this.boardOf(merge.repository);
    if (board === undefined) return line(NO_BOARD);
    return board.releases === true ? null : line(RELEASE_OLD_READER);
  }

  // What a put-aside of the Show me first card `item`, its merge drawn as `merge`, keeps of it: its version and when its
  // question was asked, else when its read began. Nothing where its merge has no complete proof.
  fenceOf(item, merge) {
    if (!isComplete(merge)) return {};
    const asked = item.category === "menu" && askTimeReadable(item.askedAt) ? item.askedAt : readStart(this.state.cache) ?? undefined;
    return { fence: { head: merge.head, identity: merge.identity, ...(asked !== undefined && { asked }) } };
  }

  asideButton(t, item, written) {
    return this.response(t, item, "aside", "Put aside", this.itemAction(false, (_event, cx) => this.mark(item, RECEIPTS.aside, true, cx, written)),
      false, false, releaseButton(t.foreground));
  }

  // The Decisions footer of a Show me first card, `item` the form of it drawn and `merge` its merge: the line saying what a
  // release is bound to, or why it is off, then the three controls, then the note that Request changes sends, which has no
  // Send of its own. The controls hold the version and the question drawn, so a read landing before the press changes
  // nothing it sends.
  releaseResponses(item, merge, t) {
    const asks = item.category === "menu";
    const off = this.releaseOff(item, merge, t);
    const written = this.fenceOf(item, merge);
    return {
      lines: [
        ["release", off ?? commitLine(t, [["Releases only if the job is still at ", merge.head], [" Later repairs merge without asking again."]])],
        ...(asks ? [] : [["no-note", mutedLine(t, NO_NOTE_LINE).text_size(11)]]),
      ],
      buttons: [
        this.response(t, item, "release", RELEASE_LABEL, this.itemAction(false, (_event, cx) => this.release(item, merge, written, cx)),
          false, off !== null, releaseButton(t.accent_foreground, true)),
        this.response(t, item, "changes", CHANGES_LABEL, this.itemAction(false, (_event, cx) => this.requestChanges(item, cx)),
          false, !asks, releaseButton(ink(t, t.blocked))),
        this.asideButton(t, item, written),
      ],
      tail: asks ? [["note", v_flex().w_full().gap(4).child(div().text_size(12).child(NOTE_LABEL))
        .child(h_flex().w_full().child(this.answerInput(t, menuDraftKey(item, 0), NOTE_LABEL, false).min_h(30).bg(t.canvas)))]] : [],
    };
  }

  // The lines and buttons that answer an item, and what follows its buttons; the solid button is its main answer and comes
  // first. Each line, and what follows, is a part `[role, element]`, its role distinct within the item.
  responses(item, t, fromSheet = false) {
    const local = (name, label, receipt, solid = false) => this.response(t, item, name, label,
      this.itemAction(fromSheet, (_event, cx) => this.mark(item, receipt, true, cx)), solid);
    const written = (name, label, args, receipt, solid = false) => this.response(t, item, name, label,
      this.itemAction(fromSheet, (_event, cx) => this.press(item, label, args, receipt, cx)), solid);
    const act = (action) => ["act", item.key, action, item.version];
    if (item.category === "menu") return this.menuResponses(item, t, local, fromSheet);
    if (this.askFor(item) !== undefined) return { lines: [["merge-at-menu", mutedLine(t, MERGE_AT_MENU)]], buttons: [] };
    const released = this.releasedBy(item);
    if (released !== undefined) return this.releaseResponses(item, released, t);
    if (item.category === "merge" && item.column === "In review") {
      return { lines: [["release", mutedLine(t, item.missing === undefined ? SHOW_FIRST_AT_BOARD : UNREAD_VERSION_LINE)]], buttons: [] };
    }
    if (item.category === "merge") {
      const lines = item.missing === undefined
        ? [["answer", this.answerBox(t, item, `Answer to card ${item.card}`, fromSheet)], ["carry", mutedLine(t, CARRY_LINE)]]
        : [["version", mutedLine(t, UNREAD_VERSION_LINE)]];
      return { lines, buttons: [written("park", "Put aside", act("park"), RECEIPTS.park)] };
    }
    if (item.category === "question" && item.answerable) {
      return {
        lines: [...(this.replaced.has(item.key) ? [["replaced", mutedLine(t, REPLACED_LINE)]] : []), ["answer", this.answerBox(t, item, `Answer to card ${item.card}`, fromSheet)]],
        buttons: [],
      };
    }
    if (item.category === "question") return { lines: [["held", mutedLine(t, heldLine(item.heldOn))]], buttons: [] };
    if (isRetro(item)) {
      const making = ({ n }) => this.picks.has(`${item.key}#${n}`);
      const unmade = item.proposals.filter((draft) => draft.card === undefined);
      return {
        lines: [
          ...item.proposals.filter((draft) => draft.card !== undefined)
            .map(({ n, card }) => [`proposal:${n}`, mutedLine(t, `Proposal ${n} is now ${folderName(card.repository)} card ${card.number}`)]),
          ...unmade.filter(making).map(({ n }) => [`proposal:${n}`, mutedLine(t, `Proposal ${n} is being made a card${NEXT_READ}`)]),
        ],
        buttons: [
          ...unmade.filter((draft) => !making(draft)).map(({ n, title }) => written(`pick-${n}`, `Make proposal ${n} a card`, [...act("pick"), String(n)], null)
            .accessibility_label(`Make proposal ${n} a card: ${title}`)),
          written("drop", "Close retro", act("drop"), RECEIPTS.close),
        ],
      };
    }
    if (item.category === "suggested") {
      const { accept } = suggestedChoices(item);
      return {
        lines: accept ? [] : [["no-scope", mutedLine(t, NO_SCOPE_LINE)]],
        buttons: [...(accept ? [written("keep", "Accept card", act("keep"), RECEIPTS.keep, true)] : []), written("drop", "Reject", act("drop"), RECEIPTS.drop)],
      };
    }
    if (item.category === "failure") {
      return {
        lines: [],
        buttons: [local("dismiss", "Dismiss", RECEIPTS.dismissed, true)],
      };
    }
    return { lines: [], buttons: [] };
  }

  // An item's responses as parts, its refusal line above its buttons.
  responseContent(item, t, fromSheet) {
    const { lines, buttons, tail = [] } = this.responses(item, t, fromSheet);
    if (lines.length === 0 && buttons.length === 0) return [];
    const refused = this.failures.get(item.key);
    return [
      ...lines,
      ...(refused ? [["refused", problemLine(t, refused)]] : []),
      ...(buttons.length > 0 ? [["buttons", h_flex().flex_wrap().gap(fromSheet ? 6 : 7).children(buttons)]] : []),
      ...tail,
    ];
  }

  // A card's open pull requests, in the order its board entry gives them, with that board and whether its address is the one
  // the queue builds, without which none is linked. Null for a Coordinator's question or a card with no board read.
  pullsOf(item) {
    const board = this.state.kind === "read" && !isCoordinatorMenu(item) ? this.boardOf(item.repository) : undefined;
    if (board === undefined || boardCause(board) !== null) return null;
    return { board, pulls: board.cards.find((card) => card.card === Number(item.card))?.pulls ?? [],
      safe: isText(board.pullsAt) && board.pullsAt.startsWith("https://github.com/") };
  }

  // The links to the pull requests an item's approvals name and to its card's open ones, each address once whatever
  // its capitals, then why a listed one is not offered or the list may be short.
  pullLinks(t, item) {
    const { board, pulls = [], safe = false } = this.pullsOf(item) ?? {};
    const listed = safe ? pulls.map(({ number, draft }) => ({ number, draft, url: `${board.pullsAt}/pull/${number}` })) : [];
    const approved = new Map(approvalsOf(item).map(({ number, url }) => [url.toLowerCase(), { number, url, draft: false }]));
    for (const { url } of listed) approved.delete(url.toLowerCase());
    const links = [...approved.values(), ...listed];
    const link = ({ number, draft, url }) => {
      const open = this.itemAction(false, (_event, cx) => cx.open_url(url));
      return pressedBy(Button.new(`fabraik-queue-pull:${item.key}:${url}`).h(24).min_w(24).px(8).flex().items_center().justify_center()
        .rounded(5).border_1().border_color(t.muted).focus((s) => s.border_color(t.foreground)).text_size(12).text_color(ink(t, t.accent)), open)
        .when(open !== null, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .tooltip(`Open pull request ${number} in the browser`).child(`PR #${number}${draft ? ", draft" : ""}`);
    };
    const cause = (text) => mutedLine(t, text).min_w(0).text_size(11);
    return [
      ...links.map(link),
      ...(pulls.some(({ number }) => !links.some((drawn) => drawn.number === number))
        ? [cause(`No pull request link: ${board.pullsAtUnread ?? "the saved queue holds no address for it"}`)] : []),
      ...(board?.pullsUnread === undefined ? [] : [cause(`Pull requests not read: ${board.pullsUnread}`)]),
    ];
  }

  // The disclosure holding what an item's approval lines name, and, open, those facts, each value whole. Nothing for an
  // item with no approval. It starts closed, again for a changed question.
  approvalReceipt(t, item) {
    const approvals = approvalsOf(item);
    if (approvals.length === 0) return [];
    const key = versioned(item);
    const open = this.receiptsOpen.has(key);
    const toggle = this.itemAction(false, (_event, cx) => {
      if (!this.receiptsOpen.delete(key)) this.receiptsOpen.add(key);
      cx.notify();
    });
    const text = "Verification receipt";
    const button = disclosure(t, `fabraik-queue-receipt:${item.key}`, text, `${text} for ${cardRef(item)}`, open,
      this.view === "panel" ? t.border : t.muted, toggle);
    if (!open) return [button];
    const facts = approvals.flatMap(({ card, url, commit, kind, digest }) => [["Card", card], ["Pull request", url], ["Commit", commit],
      [kind === "review" ? "Review" : "Settings policy", digest]]);
    const fact = ([name, value]) => v_flex().w_full().min_w(0)
      .child(div().text_size(11).text_color(t.muted).child(name))
      .child(div().w_full().min_w(0).font_family(monoFace()).text_size(11.5).text_color(t.foreground).child(value));
    return [button, v_flex().w_full().px(10).gap(6).children(facts.map(fact))];
  }

  // The selected item drawn whole, in two columns: the reading column, its chip, reference, pull requests, wait and
  // title over its text and any verification receipt, which scroll above the pinned footer of its answers, and the
  // Proof Viewer. A question that stands for a merge draws that merge's text and proof. A card that cannot be drawn is
  // one problem line in place of both, so it fails neither the rail nor the view.
  fullCard(item, t) {
    try {
      const { boards } = this.state.cache;
      const { label, role } = railKind(item);
      const responses = this.responseContent(item, t, false);
      const merge = this.proofMerge(item);
      const proved = merge !== undefined && !merge.missing;
      const detail = proved ? [] : this.itemDetail(item, t);
      // A single marker or approval question's merge says nothing of the question, so its words follow the merge's blocks.
      // Where no merge is drawn the detail above gives them.
      const asked = !(isMarkerQuestion(item) || (proved && item.category === "menu" && !isDeliver(item))) || !isSimple(item) ? []
        : this.releasedBy(item) === undefined ? this.questionLines(t, item.questions[0]) : [div().child(wordsOf(item.questions[0].question))];
      const project = item.category === "menu" && !isCoordinatorMenu(item) && isText(item.repository) ? `${folderName(item.repository)} ` : "";
      const column = (share, narrowest) => v_flex().flex_grow(share).flex_basis(0).min_w(narrowest).min_h(0).overflow_hidden().bg(t.canvas);
      const receipt = this.approvalReceipt(t, item);
      // The first part of the text and of the footer makes up, with the gap after it, the area's top padding.
      const reading = [
        ["top", div().h(2)],
        ["meta", h_flex().w_full().flex_wrap().items_center().gap(6)
          .child(roleChip(t, t[role], label))
          .child(monoSpan(`${project}${cardRef(item)}`).text_size(11).text_color(t.muted))
          .children(this.pullLinks(t, item))
          .child(waitedLine(item).text_size(11).text_color(t.muted))],
        ["title", h_flex().w_full().items_start().gap(8)
          .child(agentMark(itemProgram(item, Array.isArray(boards) ? boards : [], this.programs?.list ?? null), t.muted, 18))
          .child(div().flex_1().min_w(0).text_size(17).font_semibold().line_height(1.3).child(this.cardTitle(item)))],
        ...(proved ? mergeBlocks(t, merge) : detail.length > 0 ? [["detail", readingBlock(t, null, detail)]] : []),
        ...(asked.length > 0 ? [["question", readingBlock(t, null, asked)]] : []),
        ...(receipt.length > 0 ? [["receipt", v_flex().w_full().flex_none().gap(6).children(receipt)]] : []),
      ];
      const version = this.drawnVersion(item);
      const text = this.scrollArea(v_flex().id(`fabraik-queue-reading:${item.key}`).flex_1().min_h(0).overflow_y_scrollbar().px(18).pb(16).gap(14), "reading", reading);
      const card = h_flex().w_full().flex_1().min_h(0).items_stretch().overflow_hidden()
        .child(column(42, 300).border_r(1).border_color(t.border)
          .child(this.scrollFrame(t, "reading", { label: "Card text", shown: version, count: reading.length }, text))
          .when(responses.length > 0, (el) => el.child(this.scrollArea(v_flex().id(`fabraik-queue-footer:${item.key}`).flex_none().max_h("60%").overflow_y_scroll()
            .px(16).pb(11).gap(8).bg(t.surface).border_t(1).border_color(t.border), "footer", [["top", div().h(3)], ...responses]))))
        .child(column(58, 360).children(this.proofPane(t, item, this.proofMerge(item))));
      const { tab, read } = /** @type {Proof} */ (this.proof);
      this.showTop("reading", version);
      this.showTop("footer", responses.length > 0 ? item.key : null);
      this.showTop("proof", tab === "diff" ? null : this.drawnProof(item));
      this.showTop("diff", tab === "diff" && read?.diff?.runs ? this.drawnProof(item) : null);
      return card;
    } catch (error) {
      return div().px(18).py(16).child(problemLine(t, `${cardRef(item)} cannot be read: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`));
    }
  }

  // The merge whose saved proof the card of `item` draws: itself, or the one its question shows or stands for.
  proofMerge(item) {
    if (item.category === "merge") return item;
    return showsMerge(item) || standsForMerge(item) ? this.savedMerge(item) : undefined;
  }

  // The version of `item` that its card draws: its own and that of the merge whose proof it draws.
  drawnVersion(item) {
    return `${versioned(item)} ${proofVersion(this.proofMerge(item))}`;
  }

  // What the Proof Viewer shows of `item`: its drawn version and the current tab.
  drawnProof(item) {
    return `${this.drawnVersion(item)} ${/** @type {Proof} */ (this.proof).tab}`;
  }

  // The Proof Viewer of `item`, whose saved proof is `merge`'s: its tab bar, then the current tab, which scrolls. Every card
  // draws the four tabs, and each names what it cannot show.
  proofPane(t, item, merge) {
    const version = proofVersion(merge);
    const held = this.proof;
    const proof = held !== null && held.key === item.key && held.version === version ? held : { key: item.key, version, tab: "shots", at: null, read: null };
    this.proof = proof;
    const counted = merge !== undefined && !merge.missing;
    const tab = ([name, { label }]) => switchPart(t, `fabraik-queue-tab-${name}:${item.key}:tab`,
      name === "shots" && counted ? `Screenshots (${shotsOf(merge).length})` : label, "tab", proof.tab === name, t.surface,
      this.itemAction(false, (_event, cx) => {
        proof.tab = name;
        if ((name === "log" || name === "diff") && isComplete(merge) && proof.read === null) this.readProof(proof, merge, cx);
        cx.notify();
      })).flex_none().h(28).px(10).rounded(5);
    const content = this.proofContent(t, item, merge);
    // The diff scrolls inside its own area, both ways. Another tab's first part makes up, with the gap after it, the area's
    // top padding, and measures the width its parts have.
    const scrolled = () => {
      const parts = [
        ["top", div().w_full().h(2).on_size_change(({ width }, cx) => { if (width !== this.proofWidth) { this.proofWidth = width; cx.notify(); } })],
        ...content,
      ];
      const area = this.scrollArea(v_flex().id(`fabraik-queue-proof-${proof.tab}:${item.key}:scroll`).flex_1().min_h(0).overflow_y_scrollbar()
        .px(16).pb(14).gap(12).text_size(13), "proof", parts);
      return proof.tab === "log" ? this.scrollFrame(t, "proof", { label: "Test log", shown: this.drawnProof(item), count: parts.length }, area) : area;
    };
    return [
      h_flex().flex_none().h(40).px(14).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border).children([...PROOF_TABS].map(tab)),
      v_flex().id(`fabraik-queue-proof:${item.key}`).flex_1().min_h(0).child(proof.tab === "diff"
        ? v_flex().w_full().flex_1().min_h(0).px(16).py(14).gap(12).text_size(13).children(content.map(([, part]) => part)) : scrolled()),
    ];
  }

  // The current tab's parts, each `[key, element]`.
  proofContent(t, item, merge) {
    const { tab } = /** @type {Proof} */ (this.proof);
    const subject = PROOF_TABS.get(tab)?.subject;
    if (merge === undefined) {
      const faulted = (showsMerge(item) || standsForMerge(item)) && versionFault(mergeOf(this.cachedItems(), item), item) !== undefined;
      return [["unread", mutedLine(t, faulted ? MENU_NO_PROOF : "This card has no saved proof")]];
    }
    if (merge.missing) return [["unread", problemLine(t, `${subject} not read: ${merge.missing.fact}`)]];
    if (tab === "shots") return this.proofShots(t, item, merge);
    if (tab === "pairs") return this.proofPairs(t, item, merge);
    if (tab === "log") {
      return [["checks", v_flex().w_full().gap(4).children(checkLines(merge.decisionCard).map((line) => div().child(line)))],
        ...this.proofPart(t, item, merge, subject, "receipts", ({ text }) => evidence(text).w_full().min_w(0))];
    }
    const colours = { added: ink(t, t.done), removed: ink(t, t.blocked), hunk: ink(t, t.accent), plain: t.muted };
    // The inset is the frame's: a both-ways area adds its own padding past the marker, so the text would grow at every End.
    return this.proofPart(t, item, merge, subject, "diff", ({ runs }) => this.scrollFrame(t, "diff",
      { label: "Diff", shown: this.drawnProof(item), count: runs.length, sideways: true },
      scrollBoth(`fabraik-queue-proof-diff:${item.key}:scroll`).track_scroll(this.areas.diff.scroll)
        .children(runs.map(({ role, text }) => evidence(text).flex_none().whitespace_nowrap().text_color(colours[role])))).p(4));
  }

  // The Screenshots tab: the chosen screenshot, else the first that can be drawn, over its own What to look at, then the
  // whole strip, where a press only chooses.
  proofShots(t, item, merge) {
    if (merge.visual === "none") return [["none", mutedLine(t, "This job says it has no visual change")]];
    const proof = /** @type {Proof} */ (this.proof);
    const shots = shotsOf(merge);
    const at = proof.at ?? shots.findIndex(({ path }) => isStoredShot(path));
    const width = this.proofWidth === null ? null : Math.floor(this.proofWidth / zoomOf());
    const third = width === null ? null : Math.floor((width - 16) / 3);
    const note = merge.lookAt?.[at];
    const enlargeId = `fabraik-queue-shot:${item.key}:enlarge`;
    const thumbnail = ({ path }, place) => {
      const current = place === at;
      const label = `Screenshot ${place + 1}`;
      const choose = this.itemAction(false, (_event, cx) => { proof.at = place; cx.notify(); });
      return div().flex_none().min_w(0).w(third ?? "32%").child(this.shotButton(t, `fabraik-queue-thumb:${item.key}:${place}`, path,
        `Show screenshot ${place + 1}${current ? ", current" : ""}`, choose, sizedShot(third === null ? null : third - 14))
        .when(isStoredShot(path), (el) => el.w_full().p(6).gap(4).rounded(7).border_color(current ? t.accent : t.muted)
          .child(div().text_size(11).text_color(t.muted).child(label))));
    };
    return [
      ...(at === -1 ? [] : [
        ["frame", v_flex().w_full().flex_none().rounded(8).border_1().border_color(t.border).overflow_hidden()
          .child(h_flex().w_full().flex_none().h(39).px(12).gap(8).items_center().justify_between().bg(t.surface).border_b(1).border_color(t.border)
            .child(div().text_size(12).font_semibold().child(`Screenshot ${at + 1} of ${shots.length}`))
            .child(this.returnsHere(controlButton(t, enlargeId, "Enlarge",
              this.itemAction(false, (_event, cx) => this.openLightbox(enlargeId, shots, at, cx))).border_color(t.muted).text_size(12), enlargeId)))
          // The stage's outline and padding and the press's own outline stand beside the picture.
          .child(div().w_full().p(12).child(this.enlargeShot(t, `fabraik-queue-shot:${item.key}:preview`, shots, at, false,
            sizedShot(width === null ? null : width - 28))))],
        ["note", isText(note) ? readingBlock(t, "What to look at", [div().child(note)]) : mutedLine(t, "What to look at: not recorded")],
      ]),
      ["strip", h_flex().w_full().flex_none().flex_wrap().items_start().gap(8).children(shots.map(thumbnail))],
    ];
  }

  // The Before & after tab: each pair its label over its two screenshots, side by side, or the line saying it cannot be read.
  proofPairs(t, item, merge) {
    const pairs = Array.isArray(merge.pairs) ? merge.pairs : [];
    if (pairs.length === 0) return [["none", mutedLine(t, "Before and after pairs not recorded")]];
    const shots = shotsOf(merge);
    const half = this.proofWidth === null ? null : Math.floor((this.proofWidth / zoomOf() - 8) / 2) - 2;
    // A version's pairs never change, so a pair's place among them names it.
    return pairs.map((pair, index) => {
      if (!isPair(pair)) return [`pair:${index}`, problemLine(t, "This pair cannot be read")];
      const side = (name, at) => v_flex().flex_1().flex_basis(0).min_w(0).gap(4).child(mutedLine(t, name).text_size(11).font_semibold())
        .child(this.enlargeShot(t, `fabraik-queue-pair:${item.key}:${index}:${name}`, shots, at, false, sizedShot(half)));
      return [`pair:${index}`, v_flex().w_full().flex_none().gap(8).child(div().font_semibold().child(pair.label))
        .child(h_flex().w_full().items_start().gap(8).child(side("Before", pair.before)).child(side("After", pair.after)))];
    });
  }

  // The parts of one half of the proof read, `receipts` or `diff`, drawn by `draw`, with how much of it is shown where it was cut; or
  // that it is being read, that none is recorded, or why it was not read, with Try again where another run can help.
  proofPart(t, item, merge, subject, name, draw) {
    if (!isComplete(merge)) return [["unread", problemLine(t, `${subject} not read: ${VERSION_UNNAMED}`)]];
    const proof = /** @type {Proof} */ (this.proof);
    const read = proof.read;
    if (read === null || read.reading) return [["reading", mutedLine(t, "Reading")]];
    const part = read.failure === undefined ? read[name] : { unread: read.failure };
    if (name === "receipts" && part.unread === NO_RECEIPTS) return [["none", mutedLine(t, "Test receipts not recorded")]];
    if (part.unread !== undefined) {
      const again = this.itemAction(false, (_event, cx) => {
        this.takeKeyboard();
        this.readProof(proof, merge, cx);
      });
      return [["unread", problemLine(t, `${subject} not read: ${part.unread}`)],
        ["again", h_flex().flex_none().child(controlButton(t, `fabraik-queue-proof-again:${item.key}:${name}`, "Try again", again).border_color(t.muted))]];
    }
    const pulls = this.pullsOf(item);
    const linked = pulls !== null && pulls.safe && pulls.pulls.length > 0;
    return [
      ...(part.shown < part.lines ? [["cut", mutedLine(t, `${cutLine(part)}${linked ? " Open the pull request for the rest." : ""}`).flex_none()]] : []),
      [name, draw(part)],
    ];
  }

  // Reads the receipts and the diff of the version `merge` shows into `proof`, which nothing draws once the card or its
  // version changes.
  readProof(proof, merge, cx) {
    proof.read = { reading: true };
    cx.notify();
    cx.spawn(async (cx) => {
      const { failure, stdout } = await this.run("proof", `${merge.repository}#${merge.card}`, merge.head, merge.identity);
      proof.read = failure === null ? readProofOutput(stdout) : { failure };
      cx.notify();
    });
  }

  // Reads the proof of the version `merge` shows for the open card sheet, apart from the Proof Viewer's.
  readSheetProof(merge, cx) {
    this.sheetProof = { version: proofVersion(merge), read: null };
    this.readProof(this.sheetProof, merge, cx);
  }

  // Every screenshot the panel draws outside the Lightbox: a press target holding the picture `sized` by its place, or the
  // line saying why it is not drawn. The outline stands on the button, since a fitted picture can be smaller than its box.
  shotButton(t, id, path, name, onClick, sized) {
    if (!isStoredShot(path)) return problemLine(t, SHOT_REFUSED);
    return this.returnsHere(pressedBy(Button.new(id).min_w(24).min_h(24).flex().flex_col().items_start().rounded(4).border_1().border_color(t.muted)
      .focus((s) => s.border_color(t.foreground)).accessibility_label(name), onClick)
      .when(onClick !== null, (el) => el.cursor_pointer()), id).child(sized(image(path)));
  }

  // The screenshot at `at` of `shots`, whose press opens the Lightbox over them all.
  enlargeShot(t, id, shots, at, fromSheet, sized) {
    const shot = shots[at];
    return this.shotButton(t, id, shot?.path, `Enlarge ${shot?.label}`,
      this.itemAction(fromSheet, (_event, cx) => this.openLightbox(id, shots, at, cx)), sized);
  }

  // `button`, which takes the keyboard back where its press opened the Lightbox, noting that it is drawn.
  returnsHere(button, id) {
    const opened = this.shotReturn;
    if (opened === null || opened.id !== id) return button;
    opened.drawn = true;
    return button.track_focus(opened.handle);
  }

  // Opens the Lightbox over the stored screenshots of `shots` at the one pressed. Herdr does not give the keyboard back to
  // the view beneath a closed dialog, so a watch waits for the mark the dialog leaves as it closes, then ends and returns
  // it to the control `id`, or to the sheet or the view where that is no longer drawn.
  openLightbox(id, shots, at, cx) {
    const drawable = ({ path }) => isStoredShot(path);
    const overlay = openOverlay({ mod: PANEL_MOD, props: { view: "lightbox", shots: shots.filter(drawable), at: shots.slice(0, at).filter(drawable).length },
      kind: "dialog", modal: true, frame: "none", width: 0.98, height: 0.98 });
    // A mark outlives a restart, after which Herdr may give the same overlay id again.
    const closed = shotClosedKey(overlay);
    setShared(closed, null);
    this.shotReturn?.watch.cancel();
    this.shotReturn?.handle.release();
    const opened = { id, handle: cx.focus_handle(), drawn: true, open: true, watch: cx.timer.every(SHOT_WATCH_MS, (cx) => {
      if (!shared(closed)) return;
      setShared(closed, null);
      opened.watch.cancel();
      opened.open = false;
      (opened.drawn ? opened.handle : this.sheetOpen ? this.sheetFocus : this.focusHandle).focus();
      cx.notify();
    }) };
    this.shotReturn = opened;
    cx.notify();
  }

  // Moves the Lightbox `by` screenshots, wrapping at each end.
  stepShot(by, cx) {
    const { shots, at } = this.lightbox;
    if (shots.length < 2) return;
    this.lightbox.at = (at + by + shots.length) % shots.length;
    cx.notify();
  }

  // The Lightbox over the view's root `page`, inside its Tab trap: its toolbar, then one screenshot. Fit holds
  // it to the measured box, which never enlarges it; 100% sets no size, so it is drawn at its own and scrolls in its frame.
  lightboxView(page, t) {
    const { shots, at, fit, box } = this.lightbox;
    const zoom = zoomOf();
    const shot = shots[at];
    const single = shots.length < 2;
    const mode = (name, label, fitted) => switchPart(t, `${LIGHTBOX_ID}${name}`, label, "size", fit === fitted, t.surface,
      (_event, cx) => { this.lightbox.fit = fitted; cx.notify(); }).h(28).min_w(24).px(10);
    const arrow = (name, icon, by) => ghostButton(t, `${LIGHTBOX_ID}${name.toLowerCase()}`, svg(icon).size(16).flex_none(),
      (_event, cx) => this.stepShot(by, cx), single).flex_none().w(32).h(32).px(0).border_color(t.muted)
      .accessibility_label(`${name} screenshot`).tooltip(`${name} screenshot`);
    const whole = (picture) => (box === null ? picture.max_w("100%").max_h("100%") : picture.max_w(box.width / zoom).max_h(box.height / zoom));
    // The picture's holder, which gives it its name for a screen reader; at 100% it stands inside the area that scrolls.
    const named = (holder) => holder.role("image").accessibility_label(shot.label);
    const stage = (picture) => (fit
      ? named(div().size_full()).child(h_flex().size_full().items_center().justify_center().overflow_hidden().child(whole(picture)))
      : this.scrollFrame(t, "picture", { label: shot.label, shown: String(at), count: 1, sideways: true },
        scrollBoth(`${LIGHTBOX_ID}shot-${at}`).track_scroll(this.areas.picture.scroll).child(named(div().flex_none()).child(picture))));
    page.bg(t.canvas)
      .child(h_flex().flex_none().h(44).px(12).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(13).font_semibold().child(shot === undefined ? "Screenshot" : `Screenshot ${at + 1} of ${shots.length}`))
        .child(h_flex().flex_none().gap(4).child(mode("fit", "Fit", true).track_focus(this.trapFirst)).child(mode("full", "100%", false)))
        .child(arrow("Previous", CHEVRON_LEFT, -1)).child(arrow("Next", CHEVRON_RIGHT, 1))
        .child(closeControl(t, `${LIGHTBOX_ID}close`, "Close screenshot", "Close (Esc)", () => this.closeView())))
      .child(v_flex().id(`${LIGHTBOX_ID}box`).w_full().flex_1().min_h(0).overflow_hidden()
        .on_size_change(({ width, height }, cx) => {
          if (width === this.lightbox.box?.width && height === this.lightbox.box?.height) return;
          this.lightbox.box = { width, height };
          cx.notify();
        })
        .child(shot === undefined ? problemLine(t, SHOT_REFUSED).p(16)
          : stage(image(shot.path).flex_none())));
    this.showTop("picture", fit || shot === undefined ? null : String(at));
    return this.trapsTab(v_flex().id(`${LIGHTBOX_ID}trap`).size_full(), LIGHTBOX_CONTEXT, LIGHTBOX_NEXT, LIGHTBOX_PREV)
      .child(page).child(this.trapStop(`${LIGHTBOX_ID}end`));
  }

  // A handled card: its chip, with Undo where the answer can be taken back, above its reference and title and what was done,
  // which wrap inside the card; then the line saying why Undo failed, and where
  // the answer cannot be taken back the line saying why. The Inbox draws it as a flat Handled row: a check, the reference
  // and the title, with a ghost Undo, above those lines indented, when it was asked among them.
  // `item` is what `receiptItem` kept of it, whether the read still holds it or not.
  receipt(item, mark, t, fromSheet = false) {
    const refused = this.failures.get(item.key);
    const undoable = offersUndo(mark);
    const why = item.category === "menu" || mark.action === "release" ? `No Undo: the ${menuSession(item)} may already have acted, so correct it in its tab`
      : mark.action !== "answer" ? `No Undo: ${folderName(item.repository)}'s queue reader predates it`
      : NO_UNDO_COORDINATOR;
    const panel = this.view === "panel";
    // A question names its project as a merge does, so that receipts of several projects are not ambiguous.
    const reference = item.category === "menu" && !isCoordinatorMenu(item) && isText(item.repository)
      ? `${folderName(item.repository)} ${cardRef(item)}` : cardRef(item);
    const undo = () => this.response(t, item, "undo", "Undo", this.itemAction(fromSheet, (_event, cx) => {
      if (mark.local) {
        this.takeKeyboard();
        this.unmark(item, cx);
      } else this.press(item, "Undo", ["undo", item.key, mark.action, mark.record], null, cx);
    }), false, false, panel ? ghostButton : controlButton).accessibility_label(`Undo for ${reference}`);
    if (panel) {
      return v_flex().w_full().px(4).py(8).gap(3).border_b(1).border_color(t.border)
        .child(h_flex().w_full().items_center().gap(6)
          .child(svg(CHECK).size(14).flex_none().text_color(t.done))
          .child(div().flex_none().font_family(monoFace()).text_size(11).text_color(t.muted).child(reference))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(item.title))
          .when(undoable, (el) => el.child(undo())))
        .child(v_flex().w_full().min_w(0).pl(20).gap(3)
          .child(div().w_full().min_w(0).text_size(12).child(mark.receipt))
          .child(askedLine(item.askedAt).text_color(t.dim).w_full().min_w(0).text_size(11.5))
          .when(Boolean(refused), (el) => el.child(problemLine(t, refused).w_full().min_w(0)))
          .when(!undoable, (el) => el.child(mutedLine(t, why).text_color(t.dim).w_full().min_w(0).text_size(11.5))));
    }
    return v_flex().w_full().gap(4)
      .when(!fromSheet, (el) => el.px(12).py(10).rounded(10).border_1().border_color(t.border))
      .child(h_flex().w_full().justify_between().items_center().gap(8)
        .child(handledChip(t, item.label))
        .when(undoable, (el) => el.child(undo())))
      .child(div().w_full().min_w(0).text_color(t.muted).child(`${reference}, ${item.title}`))
      .child(div().w_full().min_w(0).child(mark.receipt))
      .when(Boolean(refused), (el) => el.child(problemLine(t, refused).w_full().min_w(0)))
      .when(!undoable, (el) => el.child(mutedLine(t, why).w_full().min_w(0).text_size(12)));
  }

  // The owner's own mark on this version of the item, which a read that no longer held it has not confirmed. One with a
  // fence ends where the card's merge shows another version, so its question waits again with it.
  markOf(item) {
    const key = versioned(item);
    const kept = this.unstored[HANDLED.key].get(key);
    const { records } = storeRead(HANDLED);
    const record = kept ?? (Object.hasOwn(records, key) && isHandledRecord(key, records[key]) ? records[key] : undefined);
    if (record === undefined || record.confirmed) return undefined;
    const merge = record.fence === undefined ? undefined : mergeOf(this.cachedItems(), record.item);
    return isComplete(merge) && !isFenced(record, merge) ? undefined : record;
  }

  // A handled item has the owner's mark or, for a menu alone, a receipt from its own runtime hook.
  handledMark(item) {
    const receipt = item.category !== "menu" ? undefined : HELD_RECEIPTS.has(item.delivery) ? HELD_RECEIPTS.get(item.delivery)
      : item.delivery === "delivered" ? `Delivered to the ${menuSession(item)}` : undefined;
    return this.markOf(item) ?? (receipt === undefined ? undefined : { receipt, local: false });
  }

  // An ask the owner has answered: handled, sent or queued, and not an undelivered handoff the owner has not put aside. An
  // item that is no menu is handled by the owner's mark alone, whatever delivery its project's reader gives it.
  answeredAsk(ask) {
    return this.handledMark(ask) !== undefined || (ask.category === "menu" && (ask.delivery === "queued" || ask.delivery === "sent"
      || (this.sent.has(ask.key) && ask.delivery !== "undelivered")));
  }

  // The receipt of an answered ask: its mark, else the line saying its answer was sent.
  answerReceipt(ask) {
    return this.handledMark(ask) ?? { receipt: sentReceipt(ask), local: false };
  }

  // The Merged today bar under the Decisions columns: one line, then, while open, a row for each of today's merges in an
  // area no taller than its rows that scrolls past 40%. Both are children of the view's column, whose height the 40% is of.
  // A chip, or its row, opens its merge's sheet and is dotted while the merge is unseen and in the digest, which Clear
  // empties.
  mergedBar(t, cache) {
    const { cause, merges } = this.mergedToday(cache);
    const digest = digestOf(cache);
    const uncleared = new Set(digest.map(({ repository, sha }) => `${repository}@${sha}`));
    const inert = this.beneathSheet();
    const open = this.mergedOpen && merges.length > 0;
    const opener = ({ repository, merge: { sha, at, subject } }, row) => {
      const folder = folderName(repository);
      const numbered = MERGE_NUMBER.exec(subject);
      const reference = `${folder} ${numbered ? `#${numbered[1]}` : sha.slice(0, 7)}`;
      const title = numbered ? subject.slice(0, numbered.index) : subject;
      const time = clock(at);
      const unseen = uncleared.has(`${repository}@${sha}`) && isUnseen(repository, sha);
      return this.sheetOpener(`${DIGEST_ID}${repository}@${sha}`, { repository, sha, at })
        .flex().justify_start().items_center().gap(6).border_1().border_color(t.muted)
        .focus((s) => s.border_color(t.foreground)).hover((s) => s.bg(t.hover)).text_size(11.5)
        .accessibility_label(`${unseen ? "Not seen, " : ""}${folder}, ${subject}, ${time}`)
        // A row without a dot keeps its place, so that the rows' references stand in one column.
        .when(unseen || row, (el) => el.child(div().flex_none().size(6).rounded(3).when(unseen, (dot) => dot.bg(t.done))))
        .child(monoSpan(reference).flex_none().text_color(t.muted))
        .child(div().min_w(0).when(row, (el) => el.flex_1().line_height(1.35)).when(!row, (el) => el.truncate()).child(title))
        .when(row, (el) => el.child(monoSpan(time).flex_none().text_color(t.muted)).w_full().min_h(24).px(6).py(3).rounded(6))
        .when(!row, (el) => el.tooltip(`${time} ${subject}`).flex_none().w(MERGE_CHIP_WIDTH).h(24).px(8).overflow_hidden()
          .rounded(5).bg(t.raised));
    };
    const chips = () => {
      // Herdr draws each chip at the person's zoom. Before the area is measured every chip is drawn, clipped.
      const width = this.mergedWidth === null ? null : this.mergedWidth / zoomOf();
      const step = MERGE_CHIP_WIDTH + MERGE_CHIP_GAP;
      const fit = width === null || merges.length * step - MERGE_CHIP_GAP <= width ? merges.length
        : Math.max(0, Math.floor((width - MERGE_COUNT_WIDTH) / step));
      return [...merges.slice(0, fit).map((entry) => opener(entry, false)),
        ...(fit < merges.length ? [div().flex_none().w(MERGE_COUNT_WIDTH).text_color(t.muted).child(`+${merges.length - fit}`)] : [])];
    };
    const unread = `Merged today not read: ${cause}`;
    const name = `Merged today (${merges.length})`;
    const toggle = () => pressedBy(Button.new("fabraik-queue-merged-toggle").flex_none().h(24).px(6).flex().items_center()
      .gap(5).rounded(6).border_1().border_color(t.muted).focus((s) => s.border_color(t.foreground)).font_semibold()
      .text_color(merges.length === 0 ? t.muted : ink(t, t.done)).disabled(merges.length === 0)
      .accessibility_label(`${name}, ${open ? "open" : "closed"}`),
    inert || merges.length === 0 ? null : (_event, cx) => { this.mergedOpen = !this.mergedOpen; cx.notify(); })
      .when(!inert && merges.length > 0, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .child(svg(open ? CHEVRON_DOWN : CHEVRON_RIGHT).size(14).flex_none())
      .child(name);
    // The chip area takes what the line leaves, whatever it holds, so measuring it changes nothing it measures.
    const line = h_flex().flex_none().h(37).px(14).gap(8).items_center().bg(t.surface).border_t(1).border_color(t.border)
      .text_size(12)
      .children(cause !== null ? [problemLine(t, unread).flex_1().min_w(0).truncate().tooltip(unread)]
        : [toggle(), h_flex().flex_1().min_w(0).overflow_hidden().items_center().gap(MERGE_CHIP_GAP)
          .on_size_change(({ width }, cx) => { if (width !== this.mergedWidth) { this.mergedWidth = width; cx.notify(); } })
          .children(open ? [] : chips())])
      .child(stampLine("Read", cache.refreshedAt).flex_none().text_size(11).text_color(t.muted))
      .when(digest.length > 0, (el) => el.child(controlButton(t, "fabraik-queue-clear", "Clear (c)",
        inert ? null : (_event, cx) => this.clear(cx), false, t.muted).flex_none()));
    return [line, ...(open ? [this.scrollArea(v_flex().id("fabraik-queue-merged-lines").flex_none().max_h("40%").overflow_y_scroll()
      .px(14).pb(8).gap(4).bg(t.surface), "merged", merges.map((entry) => [`${entry.repository}@${entry.merge.sha}`, opener(entry, true)]))] : [])];
  }

  body(t) {
    const state = this.state;
    if (state.kind === "loading") return [mutedLine(t, QUEUE_PENDING.loading)];
    if (state.kind === "absent") return [div().child(QUEUE_PENDING.absent)];
    if (state.kind === "unreadable") return [problemLine(t, `Queue cache unreadable: ${state.error}`)];
    try {
      if (this.view === "floor") return this.floorLines(state.cache, t);
      if (this.view === "board") return this.boardLines(state.cache, t);
      return this.decisionLines(state.cache, t);
    } catch (error) {
      return [problemLine(t, `Queue cache unreadable: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`)];
    }
  }

  // Asks a project's own opener for its Coordinator, in `runtime`, or, with none, in the default the opener reads itself.
  openCoordinator(board, runtime, cx) {
    const { repository } = board;
    if (this.sheetOpen || this.coordinatorOpens.get(repository)?.pending || coordinatorOpenBlock(board) !== null) return;
    this.coordinatorOpens.set(repository, { pending: true, text: "Opening…" });
    cx.notify();
    cx.spawn(async (cx) => {
      const { code, failure } = await this.run("open-coordinator", repository, ...(runtime === undefined ? [] : [runtime]));
      const result = code === 0 ? { text: runtime === undefined ? "Requested this project's Coordinator." : `Requested ${COORDINATOR_RUNTIMES.get(runtime)} for this session.` }
        : code === 5 ? { text: COORDINATOR_OPEN } : { text: `Coordinator could not open: ${failure}`, problem: true };
      this.coordinatorOpens.set(repository, result);
      cx.notify();
    });
  }

  // The Board's open Coordinator controls: the saved default and its notes, then `shortcut`, Project settings, which every
  // project has, then the controls that open a Coordinator for this session where the project has a choice of them.
  coordinatorControls(t, board, line, shortcut) {
    const choice = coordinatorChoice(board);
    if (!choice) return [shortcut];
    if (choice.unread) return [problemLine(t, choice.unread).text_size(12), shortcut];
    const { repository } = board;
    const { runtime, installed } = choice;
    const blocked = coordinatorOpenBlock(board);
    const opened = this.coordinatorOpens.get(repository);
    // Antigravity is offered only where the saved setting opts in and Herdr lists it installed.
    const listed = this.programs?.list?.filter((program) => program.key === "antigravity");
    const listedCause = listed?.length > 1 ? "Herdr lists Antigravity more than once"
      : listed?.length === 1 && typeof listed[0].installed !== "boolean" ? "Herdr's Antigravity entry has no installed state" : null;
    const antigravityNote = !installed.includes("antigravity") ? null
      : this.programs?.list === undefined ? `Antigravity availability not read: ${this.programs?.unread ?? "the program list was not read"}`
      : listedCause !== null ? `Antigravity availability not read: ${listedCause}`
      : listed[0]?.installed === true ? null : "Antigravity is not installed on this machine.";
    const choices = [...COORDINATOR_RUNTIMES].filter(([value]) => installed.includes(value) && (value !== "antigravity" || antigravityNote === null));
    const controls = choices.map(([value, name]) => controlButton(t, `fabraik-queue-open-${value}-${repository}`, `Open ${name} once`,
      this.sheetOpen ? null : (_event, cx) => this.openCoordinator(board, value, cx), blocked !== null || opened?.pending === true, t.muted));
    return [
      mutedLine(t, `Saved default: ${COORDINATOR_RUNTIMES.get(runtime)}`).text_size(12),
      ...(!installed.includes(runtime) ? [mutedLine(t, "The saved default is unavailable because it is not installed.").text_size(12)] : []),
      ...(antigravityNote === null ? [] : [mutedLine(t, antigravityNote).text_size(12)]),
      shortcut,
      div().child("Choose for this session"),
      h_flex().flex_wrap().gap(6).children(controls),
      ...(blocked && blocked !== line.text ? [mutedLine(t, blocked).text_size(12)] : []),
      ...(opened && opened.text !== blocked ? [(opened.problem ? problemLine : mutedLine)(t, opened.text).text_size(12)] : []),
    ];
  }

  // The Decisions view: problem lines, then the rail, the reading column and the proof column, which scroll sideways together
  // where the window cannot hold their least widths, by `overflow_x_scroll()`: Herdr's `overflow_x_scrollbar()` lays its
  // content at its own width, where the rail would not shrink. The rail holds its switch, the project select
  // and one scrolling list: the delivery failures, whatever the filter, then the waiting cards in two sections by repository
  // with the parked ones below, or, under Handled today, the receipts. The two columns draw the
  // selected card whole, or the empty block where nothing waits. The Merged today bar stands under all three.
  decisionLines(cache, t) {
    const { items } = cache;
    const projects = [{ repository: null, name: "All projects", count: this.waitingCount(cache) }, ...this.projectRows(cache)];
    const handled = this.handledLists(items, t);
    const selected = this.selectedItem(items);
    const notes = [...problemTexts(cache).map((text) => problemLine(t, `Problem: ${text}`)), ...seenNotice(t), ...this.storeNotices(t, HANDLED, FAILURES)];
    const parts = [
      ...[...this.stored(FAILURES).good].map(([key, record]) => [`failure:${key}`, this.deliveryFailure(t, key, record), railGroup]),
      ...(this.handledListed ? this.handledCards(t, handled) : this.waitingCards(t, items, selected)),
    ];
    const rail = v_flex().w(310).min_w(240).flex_shrink(1).min_h(0).bg(t.surface).border_r(1).border_color(t.border)
      .child(v_flex().flex_none().px(10).pt(10).pb(8).gap(8)
        .child(this.railSwitch(t, this.waitingCount(cache), handled.today.length))
        .when(!this.handledListed, (el) => el.child(this.projectSelect(t, projects, {
          current: Math.max(projects.findIndex(({ repository }) => repository === this.project), 0), width: 290, inert: this.beneathSheet(),
          choose: (repository) => { this.project = repository; },
        }))))
      .child(this.scrollArea(v_flex().id("fabraik-queue-rail").flex_1().min_h(0).overflow_y_scrollbar().p(8).gap(8), "rail", parts));
    const pane = v_flex().flex_1().min_w(660).min_h(0)
      .child(v_flex().id("fabraik-queue-list").flex_1().min_h(0).bg(t.canvas)
        .child(selected === undefined ? v_flex().w_full().max_w(760).mx_auto().px(24).py(20).children(this.nothingWaits(t, cache, handled.today.length))
          : this.fullCard(selected, t)));
    const sought = this.railSought === null ? -1 : parts.findIndex(([key]) => key === `card:${this.railSought}`);
    if (sought !== -1) this.areas.rail.scroll.scroll_to_item(sought);
    this.railSought = null;
    return [v_flex().flex_1().min_h(0)
      .when(notes.length > 0, (el) => el.child(v_flex().flex_none().px(20).pt(12).gap(8).children(notes)))
      .child(h_flex().id("fabraik-queue-columns").flex_1().min_h(0).items_stretch().overflow_x_scroll().child(rail).child(pane))
      .children(this.mergedBar(t, cache))];
  }

  // A rail card or receipt; one that cannot be drawn is one problem line in its place, so it fails neither the cards beside
  // it nor the view.
  isolated(t, item, draw) {
    try {
      return draw();
    } catch (error) {
      let ref;
      try { ref = cardRef(item); } catch { ref = item.key; }
      return problemLine(t, `${ref} cannot be read: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`);
    }
  }

  // The empty block under the project filter. A project that was not read says why, and one with a problem line above says
  // no more: neither is known to need nothing.
  nothingWaits(t, cache, handled) {
    const board = this.project === null ? undefined : this.boardOf(this.project);
    const cause = board === undefined ? null : boardCause(board);
    if (cause !== null) return [problemLine(t, cause)];
    if ((this.project === null ? problemTexts(cache) : this.boardProblems(cache, board, this.project)).length > 0) return [];
    return [v_flex().px(18).py(16).gap(8).rounded(10).bg(t.raised)
      .child(div().text_size(18).font_semibold().child(this.project === null ? "Nothing needs you" : `Nothing in ${folderName(this.project)} needs you`))
      .when(this.project === null && handled > 0, (el) => el.child(mutedLine(t, `You handled ${plural(handled, "card")} today.`)))];
  }

  // The rail's switch between the waiting and the handled cards, its current half on `selected` and named as current;
  // `waiting` is null where that count is not read.
  railSwitch(t, waiting, handled) {
    const half = (name, label, listed) => {
      const choose = (_event, cx) => { this.handledListed = listed; this.projectsOpen = false; cx.notify(); };
      return switchPart(t, `fabraik-queue-rail-${name}`, label, "list", this.handledListed === listed, t.raised, this.itemAction(false, choose))
        .flex_1().h_full().border_color(t.foreground + GHOST_ALPHA);
    };
    return h_flex().w_full().h(32).p(2).rounded(6).border_1().border_color(t.muted).bg(t.raised)
      .child(half("waiting", `Waiting (${waiting ?? "not read"})`, false)).child(half("handled", `Handled today (${handled})`, true));
  }

  // The rows of the project select: each project the read names, with the count of its waiting items, or null where it was
  // not read whole.
  projectRows(cache) {
    const listed = (entries) => (Array.isArray(entries) ? entries.filter(isProject) : []);
    const boards = listed(cache.boards);
    const waiting = this.waitingItems(cache.items);
    const read = [...boards, ...cache.items.filter((item) => WAITING.includes(item.category) && isText(item.repository))].map((entry) => entry.repository);
    const unread = [...boards.filter((board) => boardCause(board) !== null), ...listed(cache.unboarded)].map((entry) => entry.repository);
    const partial = (repository) => unread.includes(repository)
      || this.boardProblems(cache, boards.find((board) => board.repository === repository), repository).length > 0;
    return [...new Set([...read, ...unread])].map((repository) => ({ repository, name: folderName(repository),
      count: partial(repository) ? null : waiting.filter((item) => item.repository === repository).length }));
  }

  // The select of a project, which filters the Decisions rail or changes the Board, over the kit's own. `rows` are its
  // projects, `current` the place of the one shown, -1 for none, `width` its list's and `choose` what a pick does. It opens the list, takes Enter as the pick and
  // Esc as the close, while the list moves its highlight on up and down. A pick gives the view the keyboard on a timer: the
  // kit's own Enter handling runs after the pick and would undo an immediate focus, leaving the keys to the terminal behind.
  projectSelect(t, rows, { current, width, inert, choose }) {
    const open = this.projectsOpen && !inert;
    const at = Math.min(this.projectAt, rows.length - 1);
    const focus = /** @type {{ trigger: Handle, list: Handle }} */ (this.projectsFocus);
    const show = (cx) => {
      this.projectsOpen = true;
      this.projectAt = Math.max(current, 0);
      focus.list.focus();
      cx.notify();
    };
    const hide = (cx) => { this.projectsOpen = false; cx.notify(); };
    const pick = ({ repository }, cx) => {
      choose(repository);
      hide(cx);
      // A pick on the Board opens a copy in this one's place, which then holds the keyboard.
      cx.timer.after(0, () => { if (!this.closed) this.focusHandle.focus(); });
    };
    const shown = current === -1 ? "Choose a project" : `${rows[current].name} (${rows[current].count ?? "not read"})`;
    const trigger = h_flex().id("fabraik-queue-project").w_full().h(30).px(9).gap(6).items_center().justify_between().rounded(6)
      .border_1().border_color(t.muted).bg(t.raised).focus((s) => s.border_color(t.foreground)).text_size(12).font_medium()
      .track_focus(focus.trigger).tab_stop(!inert)
      .when(!inert, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => (this.projectsOpen ? hide(cx) : show(cx))))
      .child(div().min_w(0).truncate().child(shown))
      .child(svg(CHEVRON_DOWN).size(14).flex_none().text_color(t.muted));
    const row = (entry, index) => h_flex().id(`fabraik-queue-project-${index}`).role("list_box_option").aria_selected(index === current)
      .flex_none().h(28).px(8).gap(6).items_center().rounded(4).cursor_pointer()
      .border_1().border_color(index === at ? t.foreground : t.popover)
      .when(index === at, (el) => el.bg(t.hover).aria_active_descendant())
      .on_hover((hovered, cx) => { if (hovered && index !== at) { this.projectAt = index; cx.notify(); } })
      .on_click((_event, cx) => pick(entry, cx))
      .child(div().flex_none().w(14).when(index === current, (el) => el.child(svg(CHECK).size(14).text_color(t.foreground))))
      .child(div().flex_1().min_w(0).truncate().child(entry.name))
      .child(entry.count === null ? div().flex_none().child("not read") : monoSpan(String(entry.count)).flex_none());
    // The list has a definite height, its rows and the 10 of its padding and outline, since the kit scrolls no list that has
    // only a maximum.
    const list = () => v_flex().id("fabraik-queue-projects").w(width).h(Math.min(rows.length * 28 + 10, 400)).overflow_y_scrollbar().track_scroll(this.scroll).p(4).rounded(6)
      .border_1().border_color(t.muted).bg(t.popover).text_size(12)
      .track_focus(focus.list)
      // A press on the control, the 30 high strip directly above the list, is left to the control's own click, which closes
      // the list. Any other gives the view the keyboard at once, so that an answer box pressed then takes it.
      .on_mouse_down_out(({ position, bounds }, cx) => {
        if (bounds && position.x >= bounds.x && position.x <= bounds.x + bounds.width
          && position.y >= bounds.y - 30 && position.y < bounds.y) return;
        this.focusHandle.focus();
        hide(cx);
      })
      .on_key_down(({ key }, cx) => {
        if (key !== "up" && key !== "down") return;
        this.projectAt = Math.min(Math.max(at + (key === "down" ? 1 : -1), 0), rows.length - 1);
        this.scroll.scroll_to_item(this.projectAt);
        cx.stop_propagation();
        cx.notify();
      })
      .children(rows.map(row));
    return Select.new("fabraik-queue-project-select").accessibility_label("Project").open(open)
      .track_focus(focus.trigger).content_focus_handle(focus.list)
      .when(!inert, (el) => el.on_open_change((opened, cx) => (opened ? show(cx) : hide(cx))).on_confirm((_event, cx) => pick(rows[at], cx)))
      .child(Popup.new("fabraik-queue-project-popup", trigger).anchor("top_left").when(open, (el) => el.content(list())));
  }

  // The rail's waiting cards as its parts: each section's label, then its cards under their repository's name, a line between
  // repositories; and, below a dashed line, the parked ones.
  waitingCards(t, items, selected) {
    const [waiting, parked] = this.railCards(items);
    const label = (text) => div().text_size(10.5).font_bold().text_color(t.muted).child(text);
    const cards = (group) => group.map((item) => [`card:${item.key}`, this.isolated(t, item, () => this.railRow(t, item, item === selected))]);
    const repository = (section, group, index) => [
      [`repository:${section}:${group[0].repository}`, div().text_size(11.5).font_semibold().text_color(t.muted)
        .child(isText(group[0].repository) ? folderName(group[0].repository) : PROJECT_UNREAD), index > 0 ? railRule(t) : railGroup],
      ...cards(group),
    ];
    return [
      ...railSections(waiting).filter(([, group]) => group.length > 0)
        .flatMap(([name, group]) => [[`section:${name}`, label(name), railGroup],
          ...byRepository(group).flatMap((held, index) => repository(name, held, index))]),
      ...(parked.length === 0 ? [] : [["parked", label(`Parked (${parked.length})`), (el) => railRule(t)(el).border_dashed()], ...cards(parked)]),
    ];
  }

  // A rail card: a button that selects it, holding its agent's mark, its reference and its kind chip, its title whole, then
  // its wait time. It rests on `raised`, outlined in `border`, with its kind's 3 wide rule, and goes `hover` under the pointer.
  // The selected one is on `selected` with an `accent` outline, its chip's label in `foreground` and its secondary text in
  // `foreground`, or `muted` in a mockup theme. A parked one has no rule and a dashed outline on `canvas`, and names its
  // computer in place of the time.
  railRow(t, item, selected) {
    const parked = isParked(item);
    const secondary = selected && t[MOCKUP] === undefined ? t.foreground : t.muted;
    const agent = itemProgram(item, Array.isArray(this.state.cache.boards) ? this.state.cache.boards : [], this.programs?.list ?? null);
    const inert = this.beneathSheet();
    const { label, role } = railKind(item);
    return pressedBy(Button.new(parked ? `fabraik-queue-parked:${item.key}:card` : `fabraik-queue-row:${item.key}`)
      .w_full().px(10).py(9).flex().flex_col().items_start().gap(5).rounded(7).relative().overflow_hidden().border_1()
      .when(parked, (el) => el.border_dashed()).border_color(selected ? t.accent : parked ? t.muted : t.border)
      .bg(selected ? t.selected : parked ? t.canvas : t.raised)
      .focus((s) => s.border_color(t.foreground)), inert ? null : (_event, cx) => { this.selected = item.key; cx.notify(); })
      .when(!inert, (el) => el.cursor_pointer().when(!selected, (row) => row.hover((s) => s.bg(t.hover))))
      .child(h_flex().w_full().flex_wrap().items_center().gap(6)
        .child(agentMark(agent, secondary, 13))
        .child(monoSpan(item.category === "menu" ? menuRecipient(item) : `card ${item.card}`).flex_grow(1).text_size(11).text_color(secondary))
        .child(roleChip(t, t[role], label).when(selected, (chip) => chip.text_color(t.foreground))))
      .child(div().w_full().text_size(12.5).font_semibold().line_height(1.35).child(this.cardTitle(item)))
      .child((parked ? div().child(`Parked on ${item.elsewhere}`) : waitedLine(item)).text_size(11).text_color(secondary))
      .when(!parked, (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(3).bg(t[role])));
  }

  // The receipts the rail lists, newest first: `today`'s, the cards the owner handled today and the read's answered
  // questions with no receipt of today whose answer ended today or has no recorded end, and `earlier`'s, the cards
  // handled on an earlier day that still keep a card of the read out of Waiting, so that none stays hidden with no word.
  // Each receipt is a part of the rail.
  handledLists(items, t) {
    const held = new Set(items.map(versioned));
    const { good } = this.stored(HANDLED);
    const own = [...good].map(([key, record]) => ({
      at: Date.parse(record.at), hides: (held.has(key) && this.markOf(record.item) !== undefined) || this.fenceHolds(record, items),
      name: `receipt:${key}`, item: record.item, draw: () => this.receipt(record.item, record, t),
    }));
    const answered = items.filter((item) => item.category === "menu" && !isToday(Date.parse(good.get(versioned(item))?.at))
      && this.markOf(item) === undefined && this.answeredAsk(item))
      .map((item) => ({ at: Number.isFinite(item.handledAt) ? item.handledAt : Date.now(), name: `answered:${versioned(item)}`, item,
        draw: () => this.receipt(receiptItem(item, this.cardTitle(item)), this.answerReceipt(item), t) }));
    const newest = (receipts) => receipts.sort((a, b) => b.at - a.at).map(({ name, item, draw }) => [name, this.isolated(t, item, draw)]);
    return {
      today: newest([...own, ...answered].filter(({ at }) => isToday(at))),
      earlier: newest(own.filter(({ at, hides }) => !isToday(at) && hides)),
    };
  }

  handledCards(t, { today, earlier }) {
    return [
      ...(today.length === 0 ? [["none", mutedLine(t, "Nothing handled today"), railGroup]]
        : today.map(([key, receipt], index) => [key, receipt, index === 0 ? railGroup : undefined])),
      ...(earlier.length === 0 ? [] : [["earlier", div().text_size(10.5).font_bold().text_color(t.muted).child(`Put aside earlier (${earlier.length})`), railRule(t)],
        ...earlier]),
    ];
  }

  boardOf(repository) {
    const { boards } = this.state.cache;
    return Array.isArray(boards) ? boards.find((board) => isProject(board) && board.repository === repository) : undefined;
  }

  // The control of a failed answer's card, which opens the Coordinator that takes it: the project's own, or its Home's for
  // an enrolled project; whether it is off, and the line saying why, or what its press did.
  coordinatorAction(repository) {
    const own = this.boardOf(repository);
    const target = own?.home === undefined ? own : this.boardOf(own.home);
    const blocked = target !== undefined ? coordinatorOpenBlock(target) : own === undefined ? NO_BOARD : "This project's Home is not in this read";
    const running = blocked === COORDINATOR_OPEN;
    const off = blocked !== null && !running;
    return { label: "Open Coordinator", off, said: off ? blocked : this.coordinatorOpens.get(target?.repository)?.text,
      open: (cx) => (running ? this.goToCoordinator(target, cx) : this.openCoordinator(target, undefined, cx)) };
  }

  // The session of a failed release's job, from the boards and terminals of this moment: the most urgent terminal whose
  // deciding folder lies in this card's worktree alone. With none, the terminal that asked, unless Herdr ties it to a card,
  // a terminal more than one card holds may be this card's, or the terminal list was not read.
  jobSession({ repository, card, terminal }) {
    const { boards } = this.state.cache;
    const { holders } = this.floorAgents(Array.isArray(boards) ? boards.filter(isProject) : []);
    const key = `${repository}#${card}`;
    const held = [...holders ?? []].filter(([, keys]) => keys.has(key));
    const [own] = held.filter(([, keys]) => keys.size === 1).map(([holder]) => holder).sort((a, b) => urgency(a) - urgency(b));
    const address = own?.address ?? (holders !== null && held.length === 0
      && [...holders.keys()].every((holder) => holder.address !== terminal) ? terminal : undefined);
    return agents().filter(isAgent).find((agent) => agent.address === address);
  }

  // The control of a failed release's card, or of a card's job, as `coordinatorAction` gives it, which goes to the job's
  // tab. Where `drawnFor` names the terminal it was drawn for, another session counts as none found. The press finds the
  // session again, since the boards or the terminals may have changed since the drawing; with none it only asks for a
  // redraw, which turns a failed release's button off and takes a card's away.
  jobAction(record, drawnFor) {
    const find = () => {
      const session = this.jobSession(record);
      return drawnFor === undefined || session?.address === drawnFor ? session : undefined;
    };
    const off = find() === undefined;
    return { label: "Open job tab", off, said: off ? NO_JOB_TAB : undefined,
      open: (cx) => {
        const session = find();
        if (session === undefined) { cx.notify(); return; }
        this.goTo(session);
        this.closeView();
      } };
  }

  // An answer that did not reach the Coordinator that takes it, or a release that did not finish. The card stays until the
  // answer is sent, a release of its card ends or Dismiss.
  deliveryFailure(t, key, record) {
    const { repository, card, title, cause } = record;
    const { label: action, off, said, open } = record.kind === "release" ? this.jobAction(record) : this.coordinatorAction(repository);
    const name = `${folderName(repository)} ${card === undefined ? COORDINATOR_TAB : `card ${card}`}`;
    const inert = this.beneathSheet();
    const control = (id, label, onClick, disabled = false) => controlButton(t, `fabraik-queue-failure:${key}:${id}`, label, inert ? null : onClick, disabled)
      .h(28).border_color(t.muted).text_size(12).accessibility_label(`${label} for ${name}`);
    return v_flex().w_full().px(11).py(10).gap(6).rounded(7).bg(tint(t, t.blocked)).border_1().border_color(t.blocked)
      .child(div().text_size(10.5).font_bold().text_color(ink(t, t.blocked)).child("Unresolved delivery failure"))
      .child(monoSpan(name).text_size(11))
      .child(div().w_full().text_size(12.5).font_semibold().child(title))
      .child(div().w_full().text_size(12).child(cause))
      .child(h_flex().flex_wrap().gap(6)
        .child(control("open", action, (_event, cx) => open(cx), off))
        .child(control("dismiss", "Dismiss", (_event, cx) => { this.unstore(FAILURES, key); this.takeKeyboard(); cx.notify(); })))
      .when(said !== undefined, (el) => el.child(div().w_full().text_size(12).child(said)));
  }

  // Selects the pane of a Coordinator that runs and closes this view, which covers it. The press reads its one tab and pane
  // again, since they may have gone since the drawing; then it only asks for a redraw.
  goToCoordinator(board, cx) {
    if (coordinatorOpenBlock(board) !== COORDINATOR_OPEN) { cx.notify(); return; }
    const { space } = coordinatorSpace(board);
    const { id: tab } = space.tabs.find(({ name }) => name === COORDINATOR_TAB);
    this.goTo({ space: space.id, tab, address: panes().find((pane) => pane.tab === tab).terminal });
    this.closeView();
  }

  // The control that goes to the project's Coordinator, null where none runs: a ghost on the Floor, outlined in `muted` on
  // the Board. It is off beneath the sheet.
  coordinatorButton(t, id, board, build = /** @type {typeof controlButton} */ (ghostButton)) {
    if (coordinatorOpenBlock(board) !== COORDINATOR_OPEN) return null;
    return build(t, id, "Open coordinator", (_event, cx) => this.goToCoordinator(board, cx), this.sheetOpen, t.muted)
      .accessibility_label(`Open coordinator of ${folderName(board.repository)}`);
  }

  // The agents the Floor and the Board read for their projects: each card's most urgent terminal and every card that may hold each
  // tied terminal (ties and holders are null where the terminal list was not read, and terminalsUnread says why) and
  // Herdr's program table (programs is null where it was not, programsUnread says why).
  floorAgents(projects) {
    /** @type {string | null} */
    let terminalsUnread = null;
    /** @type {Map<string, { address: string }> | null} */
    let ties = null;
    /** @type {Map<{ address: string, report?: { state: string } | null }, Set<string>> | null} */
    let holders = null;
    try {
      const list = terminals();
      if (isTerminalList(list)) {
        ({ ties, holders } = tieAgents(projects.filter((board) => boardCause(board) === null), list));
        this.dropGoneSteps(list);
      } else terminalsUnread = "the terminal list is not one this view can read";
    } catch (error) {
      terminalsUnread = oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error);
    }
    const { list: programs = null, unread: programsUnread } = this.programs;
    return { ties, holders, programs, terminalsUnread, programsUnread };
  }

  // The Floor's lines: problem lines, then the grid. A board entry naming no project is a problem line, never a row.
  // Herdr's terminal list is read at each render, which Herdr repeats as terminals change, so a card's agent is live;
  // a list it cannot read, or a program table, is a line above the grid and leaves each card to its claim.
  floorLines(cache, t) {
    const problems = problemTexts(cache).map((text) => problemLine(t, `Problem: ${text}`));
    const { boards } = cache;
    if (!Array.isArray(boards)) return [...problems, problemLine(t, "Problem: this read has no boards this view can read")];
    if (boards.length === 0) return [...problems, mutedLine(t, "No projects in this read")];
    const projects = boards.filter(isProject);
    const { ties, programs, terminalsUnread, programsUnread } = this.floorAgents(projects);
    const parked = parkedCards(cache.items);
    const tiles = {
      inert: this.sheetOpen,
      hovered: this.floorHovered,
      hover: (id) => (hovered, cx) => {
        if (this.sheetOpen || (hovered ? this.floorHovered === id : this.floorHovered !== id)) return;
        this.floorHovered = hovered ? id : null;
        cx.notify();
      },
      open: (repository, card) => (_event, cx) => this.openSheet({ repository, card }, cx),
      opener: (id, merge) => this.sheetOpener(id, merge),
      openBoard: (repository) => () => openView("board", repository),
      openCoordinator: (id, board) => this.coordinatorButton(t, id, board),
      job: (repository, card, agent) => this.cardJob(t, `${FLOOR_ID}tab-${repository}#${card.card}`, repository, card, agent),
      focus: (repository, card) => (this.opener?.repository === repository && this.opener.card === card ? this.sheetReturn : null),
    };
    return [
      ...problems,
      ...seenNotice(t),
      ...boards.flatMap((board, index) => (isProject(board) ? [] : [problemLine(t, `Problem: board entry ${index + 1} is not one this view can read`)])),
      ...(terminalsUnread === null ? [] : [problemLine(t, `Agent state not read: ${terminalsUnread}`)]),
      ...(programsUnread === undefined ? [] : [problemLine(t, `Agent icons not read: ${programsUnread}`)]),
      ...(projects.length === 0 ? [] : [floorTable(t, projects, isToday(cache.refreshedAt), { ties, programs, parked, tiles }, projects.length !== boards.length)]),
    ];
  }

  // The Board's project's entry in the read, with why it cannot be drawn (null where it can); no board where the tab
  // names no project or the read has none for it.
  shownBoard(cache) {
    if (typeof this.repository !== "string") return { cause: "Board not shown: this tab names no project" };
    const board = Array.isArray(cache.boards) ? cache.boards.find((found) => found?.repository === this.repository) : undefined;
    if (board === undefined) return { cause: NO_BOARD };
    return { board, cause: boardCause(board) };
  }

  // A project's own problem lines: its board entry's, or with no entry, as where it has no queue reader, its `unboarded`
  // entry's, each found by the repository's full path.
  projectProblems(cache, board, repository) {
    const entry = board ?? (Array.isArray(cache.unboarded) ? cache.unboarded.find((found) => found?.repository === repository) : undefined);
    return listedProblems(entry?.problems);
  }

  // A project's problem texts, which the Board draws of its own: the project's lines, then its problem items, then every
  // machine-wide line, never another project's.
  boardProblems(cache, board, repository = this.repository) {
    return [
      ...this.projectProblems(cache, board, repository),
      ...cache.items.filter((item) => item.category === "problem" && item.repository === repository)
        .map((item) => `${folderName(item.repository)}: ${item.problem}`),
      ...listedProblems(cache.machineProblems),
    ];
  }

  // The Board's project dropdown: every project the read names, then the Board's own where the read does not. A pick of
  // another project opens its Board in this one's place; a pick of the current one only closes the list.
  boardProjects(t, cache) {
    const { repository } = this;
    const read = cache === null ? [] : this.projectRows(cache);
    const known = typeof repository !== "string" || read.some((row) => row.repository === repository);
    const rows = known ? read : [...read, { repository, name: folderName(repository), count: null }];
    return v_flex().flex_none().w(239).child(this.projectSelect(t, rows, {
      current: rows.findIndex((row) => row.repository === repository), width: 239, inert: this.sheetOpen || rows.length === 0,
      choose: (picked) => { if (picked !== repository) openView("board", picked); },
    }));
  }

  // The Board's search box, its outline `foreground` while it holds the keyboard; inert while the sheet is open.
  searchBox(t) {
    return h_flex().flex_none().w(210).h(28).px(8).gap(6).items_center().rounded(6).border_1()
      .border_color(this.searchFocused ? t.foreground : t.muted).bg(t.background)
      .child(svg(SEARCH).size(13).flex_none().text_color(t.muted))
      .child(Input.new(this.search).accessibility_label("Filter cards").flex_1().min_w(0).h(26).text_color(t.foreground)
        .when(this.sheetOpen, (el) => el.tab_stop(false).disabled(true)));
  }

  // The Board's row under the top bar: the project dropdown, its Coordinator's state, a pill in the state's role, or muted
  // words where the line has no state, and the search box; then, at the right, Open coordinator where one runs and the
  // button that shows or hides the Coordinator controls, which stand in a second row. A project with no board entry, or one
  // that cannot be read, still has the button. The row scrolls across where it is narrower than its parts, and cuts none.
  boardHeader(t, cache) {
    const { board } = cache === null ? {} : this.shownBoard(cache);
    const coordinator = board === undefined ? null : coordinatorStatus(board);
    const { repository } = this;
    const row = (parts) => slimRow(t, [this.boardProjects(t, cache), ...parts]).id(`${BOARD_ID}row`).h(51).gap(8)
      .overflow_x_scroll().whitespace_nowrap().text_size(12);
    if (typeof repository !== "string") return [row([])];
    const folder = folderName(repository);
    const open = this.controlsOpen;
    const toggle = ghostButton(t, `${BOARD_ID}coordinator`,
      svg(open ? CHEVRON_DOWN : CHEVRON_RIGHT).size(14).flex_none().text_color(t.muted), this.sheetOpen ? null : (_event, cx) => {
        this.controlsOpen = !this.controlsOpen;
        cx.notify();
      }).flex_none().w(24).px(0).rounded(5).border_color(t.muted).accessibility_label(`Coordinator controls, ${open ? "open" : "closed"}`)
      .tooltip("Coordinator controls");
    const goes = board === undefined ? null : this.coordinatorButton(t, `${BOARD_ID}go-coordinator`, board, controlButton);
    const header = row([
      ...(coordinator === null ? [] : [coordinatorPill(t, coordinator).flex_none()]),
      this.searchBox(t),
      div().flex_1(),
      ...(goes === null ? [] : [goes.flex_none()]),
      toggle,
    ]);
    if (!open) return [header];
    const shortcut = controlButton(t, `${BOARD_ID}settings`, "Project settings",
      this.sheetOpen ? null : () => openView("settings", repository, { from: "board" }), false, t.muted)
      .accessibility_label(`Project settings for ${folder}`)
      .when(this.shortcutFocus !== null, (el) => el.track_focus(this.shortcutFocus));
    return [header, v_flex().flex_none().items_start().gap(6).px(12).py(8).bg(t.surface).border_b(1).border_color(t.border)
      .text_size(13).line_height(1.35).children(this.coordinatorControls(t, board, coordinator, shortcut))];
  }

  // Only projects with their own readable settings can have staged seats and choices.
  draftCount(project) {
    if (!editableProject(project)) return 0;
    return this.stagedSeats(project).length + CHOICE_GROUPS.reduce((sum, group) => sum + this.stagedChoices(project, group).length, 0);
  }

  // The drafts of every project the Settings read lists.
  unsavedCount() {
    return (this.settings.read?.projects ?? []).reduce((sum, project) => sum + this.draftCount(project), 0);
  }

  // The Settings row under the top bar: its title, a dim bar and what is staged, "<n> unsaved in <names>" in working's
  // text shade, else that everything is saved.
  settingsHeader(t) {
    const total = this.unsavedCount();
    const names = (this.settings.read?.projects ?? []).filter((project) => this.draftCount(project) > 0).map((project) => project.folder);
    return slimRow(t, [
      div().text_size(14).font_semibold().child("Settings"),
      div().text_color(t.dim).child("|"),
      total === 0 ? div().text_size(13).text_color(t.muted).child("Everything is saved")
        : h_flex().min_w(0).text_size(13).text_color(ink(t, t.working)).child(monoSpan(String(total)))
          .child(div().min_w(0).truncate().child(` unsaved in ${listWords(names)}`)),
    ]);
  }

  // A count of drafts, "<n> unsaved", as a compact chip of `working` on an opaque `surface` ground, so it reads the same
  // on a pill that is current, hovered or at rest.
  unsavedPill(t, count) {
    return div().flex_none().rounded(4).bg(t.surface).child(roleChip(t, t.working, `${count} unsaved`, false, true));
  }

  // A problem note: a foreground line on the faint tint of `blocked` with a 2 wide `blocked` left edge.
  problemNote(t, text) {
    return h_flex().w_full().items_stretch().rounded(4).bg(faint(t, t.blocked)).overflow_hidden()
      .child(div().flex_none().w(2).bg(t.blocked))
      .child(problemLine(t, text).flex_1().min_w(0).px(10).py(6).text_size(12));
  }

  // A pill of a segmented control, a scope's or a runtime's: the current one on `selected` under an `accent` outline and
  // taking no press, each carrying "<n> unsaved" while `count` drafts stand.
  segmentPill(t, id, name, kind, count, current, onPress) {
    const label = [name, ...(count > 0 ? [`${count} unsaved`] : []), ...(current ? [`current ${kind}`] : [])].join(", ");
    return pressedBy(Button.new(id).h(28).px(11).flex().items_center().gap(6).rounded(14).border_1()
      .border_color(current ? t.accent : t.border).bg(current ? t.selected : t.background).text_size(12.5)
      .focus((s) => s.border_color(t.foreground)).when(current, (el) => el.font_semibold())
      .accessibility_label(label), current ? null : onPress)
      .when(!current, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))).child(name)
      .when(count > 0, (el) => el.child(this.unsavedPill(t, count)));
  }

  scopePill(t, scope, name, count = 0) {
    return this.segmentPill(t, `fabraik-queue-scope-${scope ?? "machine"}`, name, "scope", count, this.settings.scope === scope,
      (_event, cx) => this.showScope(scope, cx));
  }

  // The Settings view under its header: before a read, its state line; after one, the pinned scope bar over the scrolling
  // column of the scope drawn, a problem note above the column for each project that could not be read, which alone stands for
  // the scope of one, and, in a project's scope, the seats footer, while it has something to say, below the column as its
  // sibling, so no scrolled control can sit beneath it. A scope whose project the read no longer lists keeps its pill and
  // says it is gone, where its project's settings would be. Each part of the column is a child of the scroll area, a card's rows
  // each a child of their own, drawn as fragments of one card.
  settingsLines(t) {
    const { read, scope } = this.settings;
    const failed = this.readFailure();
    if (read === null) {
      return [v_flex().flex_1().min_h(0).px(24).py(20).bg(t.canvas).text_size(13)
        .child(failed === null ? mutedLine(t, "Reading settings") : this.problemNote(t, `Problem: settings could not be read: ${failed}`))];
    }
    const projects = read.projects.filter((found) => found.problem === undefined);
    const column = () => v_flex().w_full().max_w(1008).mx_auto().px(24);
    const project = projects.find((found) => found.repository === scope);
    const footer = project !== undefined && editableProject(project) ? this.seatFooter(t, project) : null;
    const gone = scope !== null && project === undefined && !read.projects.some((found) => found.repository === scope);
    const parts = [
      ...(failed === null ? [] : [part(["refresh-failed", problemLine(t, `Refresh failed: ${failed}`).text_size(12)])]),
      ...read.projects.filter((found) => found.refreshFailed !== undefined)
        .map((found) => part([`refresh-failed:${found.repository}`, problemLine(t, `Refresh failed: ${found.folder}: ${found.refreshFailed}`).text_size(12)])),
      ...read.projects.filter((found) => found.problem !== undefined)
        .map((found) => part([`problem:${found.repository}`, this.problemNote(t, `Problem: ${found.folder}: ${found.problem}`)])),
      ...(project !== undefined ? this.projectScope(t, project) : scope === null ? this.machineScope(t, projects)
        : gone ? [part(["gone", this.problemNote(t, `Problem: ${this.settings.scopeFolder} is no longer among this machine's projects, so its settings are not shown. Choose another scope above.`)])] : []),
    ];
    return [
      v_flex().flex_none().bg(t.surface).border_b(1).border_color(t.border)
        .child(column().py(8).child(h_flex().w_full().flex_wrap().items_center().gap(8)
          .child(div().text_size(12.5).text_color(t.muted).child("Settings for"))
          .child(this.scopePill(t, null, "This machine"))
          .children(read.projects.map((found) => this.scopePill(t, found.repository, found.folder, this.draftCount(found))))
          .when(gone, (el) => el.child(this.scopePill(t, scope, this.settings.scopeFolder))))),
      v_flex().id("fabraik-queue-settings").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).bg(t.canvas).text_size(12.5).line_height(1.4).py(16)
        .children(parts.flat().map(({ key, node, start }, index) => column().id(`fabraik-queue-part:${key}`).when(start && index > 0, (el) => el.mt(12))
          .on_action(REVEAL, this.revealRow(this.scroll, index)).child(node))),
      ...(footer === null ? [] : [v_flex().flex_none().bg(t.canvas).text_size(12.5).py(10).child(column().child(footer))]),
    ];
  }

  // A section's heading with its 12 muted note.
  settingsHeading(t, name, note) {
    return h_flex().items_baseline().gap(8)
      .child(div().text_size(13).font_semibold().child(name))
      .child(mutedLine(t, note).text_size(12));
  }

  // The machine scope, as parts of the column: the cap card, a problem note for each Home whose project roster could not be
  // read, then the read-only Enrolled projects card.
  machineScope(t, projects) {
    const settings = this.settings;
    const { cap } = settings.read;
    const receipt = (bar, ...children) => h_flex().items_stretch().gap(8).child(div().flex_none().w(3).bg(bar)).child(h_flex().items_center().gap(8).py(2).children(children));
    const label = v_flex().flex_1().min_w(0).gap(3)
      .child(div().font_semibold().child("Concurrency cap"))
      .child(mutedLine(t, "Jobs this machine runs at once across enrolled projects: a whole number from 1, or off. Press Enter to save.").text_size(12))
      .when(settings.capProblem !== null, (el) => el.child(this.problemNote(t, settings.capProblem)))
      .when(settings.receipt, (el) => el.child(receipt(t.done, div().role("status").text_size(12).child("Saved on this machine. Applies at once."))))
      .when(settings.saveFailure !== null, (el) => el.child(receipt(t.blocked, div().role("alert").text_size(12).child(`Save failed: ${settings.saveFailure}`),
        controlButton(t, "fabraik-queue-cap-retry", "Retry", settings.saving ? null : (_event, cx) => { this.takeKeyboardInSettings(); this.saveCap(cx, settings.attempt); }, settings.saving))));
    return [
      part(["machine-note", mutedLine(t, "Saved on this machine and never committed to a repository.")]),
      part(["machine-heading", this.settingsHeading(t, "This machine", "Saves at once, with no Save button.")]),
      part(...this.cardRows(t, [["cap", cap.value === undefined
        ? v_flex().px(12).py(10).child(this.problemNote(t, `Problem: the cap could not be read: ${cap.problem}`))
        : h_flex().w_full().px(12).py(10).gap(12).items_start()
          .child(label)
          .child(Input.new(settings.box).accessibility_label("Concurrency cap").flex_none().w(84).min_h(28).px(8).rounded(6).border_1()
            .border_color(t.muted).bg(t.background).font_family(monoFace()))]])),
      ...settings.read.projects.filter((found) => typeof found.rosterProblem === "string" && found.refreshFailed === undefined)
        .map((found) => part([`roster-problem:${found.repository}`, this.problemNote(t, `Problem: ${found.folder}: ${found.rosterProblem}`)])),
      ...(projects.length === 0 ? [] : [
        part(["enrolled-heading", this.settingsHeading(t, "Enrolled projects", "The clones this machine coordinates. Read only here.")]),
        part(...this.cardRows(t, projects.map((project) => [`enrolled:${project.repository}`, h_flex().w_full().px(12).py(10).gap(12).items_center()
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().font_semibold().child(project.folder))
            .child(mutedLine(t, typeof project.clone === "string" ? project.clone : project.repository).text_size(12))
            .when(project.governingHome !== undefined, (el) => el.child(mutedLine(t, homeGuidance(project)).text_size(12)))
            .when(project.runtimes.length === 1, (el) => el.child(mutedLine(t, `Runs ${runtimeName(project.runtimes[0])} only.`).text_size(12))))
          .child(controlButton(t, `fabraik-queue-scope-open-${project.repository}`, "Open settings",
            (_event, cx) => { this.takeKeyboardInSettings(); this.showScope(project.repository, cx); }).accessibility_label(`Open settings for ${project.folder}`))]))),
      ]),
    ];
  }

  // `rows`, each `[key, element]`, as fragments of one card: each row its own child of the column, with the card's side
  // borders and the bottom border its next row sits on, the first rounded and topped by a border, the last rounded below.
  cardRows(t, rows) {
    return rows.map(([key, row], index) => [key, v_flex().w_full().bg(t.raised).border_x(1).border_b(1).border_color(t.border).overflow_hidden()
      .when(index === 0, (el) => el.border_t(1).rounded_t(10)).when(index === rows.length - 1, (el) => el.rounded_b(10)).child(row)]);
  }

  // A project's scope, as parts of the column: its intro with the pull request lines no group holds, the Seats heading, the
  // runtime control, or the one runtime it runs, beside the Changed only filter, the seat list of the runtime shown, each
  // seat a row of the card, then a card for each group of choices, or why the project's release offers none.
  projectScope(t, project) {
    if (project.governingHome !== undefined) return [part(["intro", mutedLine(t, homeGuidance(project))])];
    const settings = this.settings;
    const { runtimes } = project;
    const runtime = shownRuntime(project, settings.runtime);
    const seats = project.seats.filter((seat) => seat.runtime === runtime);
    const changed = seats.filter((seat) => seat.changed.length > 0);
    const shown = settings.changedOnly ? changed : seats;
    const staged = new Set(this.stagedSeats(project));
    const off = this.writing();
    const control = runtimes.length === 1 ? mutedLine(t, `${project.folder} runs ${runtimeName(runtime)} only.`)
      : h_flex().flex_wrap().items_center().gap(6).children(runtimes.map((each) => this.segmentPill(t, `fabraik-queue-runtime-${each}`,
        runtimeName(each), "runtime", project.seats.filter((seat) => seat.runtime === each && staged.has(seat)).length, each === runtime,
        (_event, cx) => { settings.runtime = each; this.collapseHidden(cx); cx.notify(); })));
    const filter = Toggle.new("fabraik-queue-changed-only").pressed(settings.changedOnly)
      .accessibility_label(`Changed only, ${changed.length} ${runtimeName(runtime)} seats differ from their release default`)
      .h(28).px(11).flex().items_center().rounded(6).border_1().border_color(settings.changedOnly ? t.accent : t.border)
      .bg(settings.changedOnly ? t.selected : t.background).focus((s) => s.border_color(t.foreground)).cursor_pointer()
      .when(!settings.changedOnly, (el) => el.hover((s) => s.bg(t.hover)))
      .on_change((checked, cx) => { settings.changedOnly = checked; this.collapseHidden(cx); cx.notify(); })
      .child(h_flex().child("Changed only (").child(monoSpan(String(changed.length)).text_size(11)).child(")"));
    const open = this.openSeat();
    return [
      part(["intro", mutedLine(t, `${project.folder}'s settings live in its repository on main${typeof project.clone === "string" ? `, cloned at ${project.clone}` : ""}.`)]),
      ...this.pullNotes(t, project),
      part(["seats-heading", this.settingsHeading(t, "Seats", "Saves to main in one commit.")]),
      part(["seats-control", h_flex().w_full().items_center().gap(8).child(control).child(div().flex_1()).child(filter)]),
      part(...this.cardRows(t, shown.length === 0
        ? [["seats-none", mutedLine(t, `No ${runtimeName(runtime)} seat differs from its release default.`).px(12).py(10)]]
        : shown.map((seat) => [`seat:${seat.runtime}:${seat.seat}`, this.seatRow(t, project, seat, staged.has(seat), open?.seat === seat, off)]))),
      ...(Array.isArray(project.choices) ? CHOICE_GROUPS.filter(({ keys }) => keys.some((key) => Object.hasOwn(project.values, key)))
        .flatMap((group) => [part([`${group.id}-heading`, this.settingsHeading(t, group.name, group.note)]),
          group === ADDON_GROUP ? this.addonsCard(t, project) : this.choiceCard(t, project, group, off)])
        : [part(["old-release", this.problemNote(t, typeof project.clone === "string"
          ? `${project.folder}'s Home runs a Fabraik release that cannot open settings pull requests from here. Update the Home first.`
          : `${project.folder} runs a Fabraik release that cannot open settings pull requests from here. Update it first.`)])]),
    ];
  }

  // `project`'s settings pull requests that `group` draws, the first group holding one of its settings; with no group, those
  // no group holds.
  pullsIn(project, group) {
    const pulls = this.settings.pulls.get(project.repository)?.pulls ?? [];
    return pulls.filter((pull) => CHOICE_GROUPS.find(({ keys }) => (pull.changes ?? []).some(({ key }) => keys.includes(key))) === group);
  }

  // What stands under a project's intro, as parts of the column: why its settings pull requests could not be read, how many
  // more are open, and those no group holds.
  pullNotes(t, project) {
    const { failure = null, more = 0 } = this.settings.pulls.get(project.repository) ?? {};
    return [
      ...(failure === null ? [] : [part(["pulls-failure", this.problemNote(t, `Problem: settings pull requests could not be read: ${asSentence(failure)} Refresh to try again.`)])]),
      ...(more === 0 ? [] : [part(["pulls-more", mutedLine(t, `${plural(more, "more open settings pull request")} ${more === 1 ? "is" : "are"} not shown here.`).text_size(12)])]),
      ...this.pullsIn(project).map((pull) => part([`pull:${pull.number}`, this.pullLine(t, project, pull)])),
    ];
  }

  // A settings pull request's line: a dot in its state's role, its state, the changes the view has words for with a word for
  // any other, the branch work line where its opening receipt gave it, and, where the read gave its address, the control that
  // opens it.
  pullLine(t, project, pull) {
    const spot = `pull ${pull.number}`;
    const landed = this.settings.landed === spot;
    const unread = pull.problem !== undefined;
    const [role, state] = unread ? ["blocked", ""] : PULL_LINES[pullKind(pull)];
    const text = unread ? `Problem: pull request #${pull.number} could not be read: ${asSentence(pull.problem)} Refresh to try again.`
      : `Pull request #${pull.number} ${state}`;
    const changes = pull.changes ?? [];
    const known = changes.filter(({ key }) => CHOICE_LABELS.has(key));
    const details = [...(known.length === 0 ? [] : [changeText(known)]),
      ...(pull.other === true || known.length < changes.length ? ["Other settings change too."] : [])];
    const linked = typeof pull.url === "string";
    return h_flex().w_full().items_start().gap(8)
      .child(div().flex_none().size(6).mt(6).rounded(3).bg(t[role]))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(this.resultLine(t, unread ? "alert" : "status", text, landed && !linked))
        .when(details.length > 0, (el) => el.child(mutedLine(t, details.join(" ")).text_size(12)))
        .when(this.settings.branchWork.has(`${project.repository}#${pull.number}`), (el) => el.child(mutedLine(t, BRANCH_WORK).text_size(12))))
      .when(linked, (el) => el.child(controlButton(t, `fabraik-queue-settings-pull-${pull.number}`, `View pull request #${pull.number}`,
        (_event, cx) => cx.open_url(pull.url)).when(landed, (button) => button.track_focus(this.resultFocus))));
  }

  // A result's line, which assistive technology announces, outlined on focus while it is the one the keyboard was given.
  resultLine(t, role, text, landed) {
    return div().role(role).when(landed, (el) => el.track_focus(this.resultFocus).rounded(6).border_1().border_color(t.foreground + GHOST_ALPHA)
      .focus((s) => s.border_color(t.foreground))).child(text);
  }

  // A group's card, as a part of the column: a row for each of its settings, then, on `popover`, its pull request lines and
  // what its staged choices and last press need.
  choiceCard(t, project, group, off) {
    const staged = this.stagedChoices(project, group).map(({ key }) => key);
    return part(...this.cardRows(t, [
      ...group.keys.map((key) => [`choice:${key}`, v_flex().w_full().p(12).gap(8)
        .child(h_flex().items_center().gap(8).child(div().text_size(13).font_semibold().child(CHOICE_LABELS.get(key)))
          .when(staged.includes(key), (el) => el.child(roleChip(t, t.working, "Unsaved"))))
        .children(this.choiceControls(t, project, group, key, off))]),
      ...this.choiceFooter(t, project, group)]));
  }

  // The controls of one setting and its help line. An option whose choice main does not take directly carries the pull
  // request chip, but a fallback's efforts, for which the help line says it once.
  choiceControls(t, project, group, key, off) {
    const value = this.choiceValue(project, key);
    const help = (text) => mutedLine(t, text).text_size(12);
    const toggles = (name, options, marked = true) => settingToggles(options.map(([to, label, on = to === value, spot = to]) =>
      settingToggle(t, `fabraik-queue-choice-${key}-${spot}`, name, label, on, off, (cx) => this.setChoice(project, group, key, to, cx),
        marked && needsPull(project, key, to))));
    const label = CHOICE_LABELS.get(key);
    if (key === "supplementalReviewer") {
      return [toggles(label, [[null, choiceText(key, null)], ["antigravity", choiceText(key, project.values[key] ?? "antigravity")]]),
        help(value === null ? "The repository's own supplemental reviewer seat." : "Uses Antigravity where this machine has it, else the repository's own seat.")];
    }
    if (key === "claudeReviewFallback") {
      const offered = project.schema.claudeFallbackModels.map(fallbackParts);
      const shown = value === null ? null : fallbackParts(value);
      const from = value ?? savedChoice(project, key);
      const effort = from === null ? "medium" : fallbackParts(from).effort;
      const effortsOf = (model) => offered.filter((each) => each.model === model).map((each) => each.effort);
      const models = [...new Set(offered.map(({ model }) => model))].map((model) =>
        [`${model}-${effortsOf(model).includes(effort) ? effort : effortsOf(model)[0]}`, fallbackName(model), model === shown?.model, model]);
      const modelField = settingField(t, "Model", toggles(`${label} model`, [[null, "Off"], ...models]));
      if (shown === null) return [modelField, help("No Claude pass runs on Antigravity. When a usage limit, a login failure or an outage stops Claude Code from reviewing a job Codex built, a Codex reviewer takes over automatically.")];
      return [modelField,
        settingField(t, "Effort", toggles(`${label} effort`, effortsOf(shown.model).map((each) => [`${shown.model}-${each}`, effortName(each), undefined, each]), false)),
        help(`When a usage limit, a login failure or an outage stops Claude Code from reviewing a job Codex built, ${fallbackName(shown.model)} reviews it through Antigravity first. If that does not finish, a Codex reviewer takes over automatically.`),
        help(`Saves as ${value}. Any change but Off ${PULL_NOTE}.`)];
    }
    const herdr = key === "waitForOwner" && project.values.herdr === true ? " Jobs a Herdr coordinator starts ignore this; Show me first holds those." : "";
    const words = [...CHOICE_WORDS[key]].filter(([to]) => key !== "defaultJobRuntime" || to === null || project.runtimes.includes(to));
    return [toggles(label, words.map(([to, [word]]) => [to, word])), help(`${CHOICE_WORDS[key].get(value)?.[1] ?? ""}${herdr}`)];
  }

  // A group's press: the view takes the keyboard as it starts, since the press may disable or remove its own control.
  pressing(act) {
    return (_event, cx) => { this.takeKeyboardInSettings(); act(cx); };
  }

  // The failure line of a group's press, an alert in `blocked`'s text shade that takes the keyboard where its press landed on it.
  failedLine(t, key, line) {
    return this.resultLine(t, "alert", line, this.settings.landed === `${key} failure`).text_color(ink(t, t.blocked));
  }

  // The Add-ons card, as a part of the column: the values main holds in a 166 wide label column, then its foot.
  addonsCard(t, project) {
    return part(...this.cardRows(t, [
      ["addons-facts", v_flex().w_full().p(12).gap(8).children(ADDON_GROUP.keys.map((key) => h_flex().w_full().items_start().gap(12)
        .child(div().flex_none().w(166).text_color(t.muted).child(CHOICE_LABELS.get(key)))
        .child(div().flex_1().min_w(0).child(choiceText(key, savedChoice(project, key))))))],
      ...this.choiceFooter(t, project, ADDON_GROUP)]));
  }

  // The Add-ons foot under its pull request lines: at rest the button that opens the editor and what is chosen; open, one
  // control for each add-on, what would change and the press that opens one pull request with every change. The bar is
  // `blocked` after a failure, `ansi5` while something differs.
  addonEnd(t, project) {
    const settings = this.settings;
    const key = flowKey(project, ADDON_GROUP);
    const staged = this.stagedChoices(project, ADDON_GROUP);
    const failure = settings.flows.get(key)?.failure;
    const stop = settings.held.get(key) ?? (failure?.step === "open" ? failure : undefined);
    const off = this.writing();
    const bar = stop !== undefined ? t.blocked : staged.length > 0 ? t.ansi5 : t.border;
    const failed = stop === undefined ? [] : [this.failedLine(t, key, stop.line)];
    if (settings.editing !== project.repository) {
      return footPart(t, bar, h_flex().w_full().flex_wrap().items_center().gap(8)
        .child(controlButton(t, "fabraik-queue-addons-edit", "Open pull request", this.pressing((cx) => this.openAddons(project, cx)), off)
          .accessibility_label("Open pull request, choose add-on changes").track_focus(this.addonReturn))
        .child(mutedLine(t, staged.length === 0 ? "Choose the changes first. Nothing opens until you confirm." : `${plural(staged.length, "change")} chosen, not sent yet.`)
          .text_size(12)), ...failed);
    }
    const chosen = this.choiceValue(project, "runtimes").split(",");
    const one = chosen.length === 1;
    const flag = (each) => settingField(t, CHOICE_LABELS.get(each), settingToggles([...CHOICE_WORDS[each]].map(([to, [word]], index) => settingToggle(t,
      `fabraik-queue-choice-${each}-${to}`, CHOICE_LABELS.get(each), word, this.choiceValue(project, each) === to,
      off || (each === "crossFamilyReview" && one && to === true), (cx) => this.setChoice(project, ADDON_GROUP, each, to, cx))
      .when(each === "herdr" && index === 0, (toggle) => toggle.track_focus(this.addonFocus.herdr)))));
    const runtimes = ADDON_RUNTIMES.map((runtime) => settingToggle(t, `fabraik-queue-choice-runtimes-${runtime}`, "Runtimes", runtimeName(runtime),
      chosen.includes(runtime), off || this.runtimeFixed(project, runtime), (cx) => this.chooseRuntime(project, runtime, cx))
      .track_focus(this.addonFocus[runtime]));
    return footPart(t, bar,
      settingField(t, "Runtimes", v_flex().flex_1().min_w(0).gap(6).child(settingToggles(runtimes))
        .when(one, (el) => el.child(mutedLine(t, LAST_RUNTIME).text_size(12)))
        .children(ADDON_RUNTIMES.filter((runtime) => keepingSeats(project, runtime).length > 0).map((runtime) =>
          mutedLine(t, `${runtimeName(runtime)} stays on while it has saved seat changes: ${keepingSeats(project, runtime).join(", ")}. Reset each to its default first.`).text_size(12)))),
      ...["herdr", "greptile", "docsSite", "crossFamilyReview"].map(flag),
      staged.length === 0 ? mutedLine(t, "Change an add-on to open a pull request.").text_size(12) : div().text_size(12).child(changeText(staged)),
      ...failed,
      h_flex().w_full().flex_wrap().items_center().gap(8)
        .child(solidButton(t, "fabraik-queue-addons-open", stop !== undefined ? "Retry" : staged.length === 0 ? "Open pull request"
          : `Open pull request with ${plural(staged.length, "change")}`, this.pressing((cx) => this.openPull(project, ADDON_GROUP, null, cx)),
        off || staged.length === 0 || settings.reading || stop?.waiting === true)
          .when(stop !== undefined, (el) => el.accessibility_label("Retry: Open pull request")))
        .child(ghostButton(t, "fabraik-queue-addons-cancel", "Cancel", this.pressing((cx) => { this.discardChoices(project, ADDON_GROUP, cx); this.closeAddons(cx); }), off)
          .accessibility_label("Cancel add-on changes")));
  }

  // The foot of a group's card, as rows `[key, element]` of it: each of its pull request lines in a row of its own, so that
  // Tab brings each into view; the warning of its last opening; while its press runs, only what runs; else
  // the last save's receipt, with Undo where the save can be undone, over the staged choices. Those name one
  // direction and hold one action: what main takes is saved first, and the rest then goes by pull request. Each part has a
  // 3 wide left bar in its state's role.
  choiceFooter(t, project, group) {
    const settings = this.settings;
    const key = flowKey(project, group);
    const { running = null, receipt = null, failure = null, warning = null } = settings.flows.get(key) ?? {};
    const row = (name, bar, ...children) => [`${group.id}-${name}`, footPart(t, bar, ...children)];
    const muted = (text) => mutedLine(t, text).text_size(12);
    const failed = (line) => this.failedLine(t, key, line);
    const press = (act) => this.pressing(act);
    const off = this.writing();
    const id = `fabraik-queue-${group.id}`;
    const parts = [...this.pullsIn(project, group).map((pull) => row(`pull-${pull.number}`, t.border, this.pullLine(t, project, pull))),
      ...(warning === null ? [] : [row("warning", t.border, this.problemNote(t, `Problem: ${warning}`))])];
    if (running !== null) return [...parts, row("running", t.working, savingLine(t, running).role("status"))];
    if (group === ADDON_GROUP) return [...parts, [`${group.id}-foot`, this.addonEnd(t, project)]];
    if (receipt !== null) {
      const undone = receipt.sent.filter(isTightening);
      parts.push(row("receipt", t.done,
        h_flex().w_full().flex_wrap().items_center().gap(8)
          .child(this.resultLine(t, "status", `Saved to main as ${receipt.commit.slice(0, 7)}`, settings.landed === `${key} receipt`))
          .when(receipt.undo, (el) => el.child(controlButton(t, `${id}-undo`, "Undo (opens protected PR)", press((cx) => this.openPull(project, group, receipt, cx)),
            off || settings.reading || (failure?.step === "undo" && failure.waiting)))),
        ...(receipt.warning === null ? [] : [this.problemNote(t, `Problem: ${receipt.warning}`)]),
        ...(receipt.undo && undone.length < receipt.sent.length ? [muted(`Undo restores ${choiceLabels(undone)} only.`)] : []),
        ...(failure?.step === "undo" ? [failed(failure.line)] : [])));
    }
    const step = this.nextStep(project, group);
    if (step === null) return parts;
    const staged = this.stagedChoices(project, group);
    const direct = staged.filter(({ tier }) => tier === 2);
    const held = staged.filter(({ tier }) => tier !== 2);
    const saves = step === "save";
    const sent = saves ? direct : held;
    const direction = saves ? (direct.every(isTightening) ? "Tightens: saves directly to main" : "Saves directly to main")
      : held.every((choice) => choice.direction === "loosen") ? "Loosens: requires your approval" : "Changes the fallback: requires your approval";
    const twin = saves ? undefined : settings.pulls.get(project.repository)?.pulls.find((pull) =>
      (pull.problem !== undefined || ["pending", "unconfirmed"].includes(pull.state)) && (pull.changes ?? []).some((change) => held.some((choice) => choice.key === change.key)));
    const stop = (saves ? undefined : settings.held.get(key)) ?? (failure?.step === step ? failure : undefined);
    const action = saves ? SAVE_CHOICES : OPEN_PULL;
    return [...parts, row("staged", stop !== undefined ? t.blocked : saves ? t.working : t.ansi5,
      v_flex().w_full().gap(2).child(div().font_semibold().child(direction))
        .child(muted(`${sent.map((choice) => `${CHOICE_LABELS.get(choice.key)}: ${choiceText(choice.key, choice.to)}`).join(". ")}.`))
        .when(saves && held.length > 0, (el) => el.child(muted(`${choiceLabels(held)} needs your approval, so it stays here and goes by pull request next.`)))
        .when(twin !== undefined, (el) => el.child(muted(`Pull request #${twin.number} already proposes a change to this. Opening another leaves both waiting.`))),
      ...(stop === undefined ? [] : [failed(stop.line)]),
      h_flex().w_full().flex_wrap().items_center().gap(8)
        .child(solidButton(t, `${id}-${step}`, stop === undefined ? action : "Retry",
          press((cx) => (saves ? this.saveChoices(project, group, cx) : this.openPull(project, group, null, cx))), off || settings.reading || stop?.waiting === true)
          .when(stop !== undefined, (el) => el.accessibility_label(`Retry: ${action}`)))
        .child(ghostButton(t, `${id}-discard`, "Discard", press((cx) => this.discardChoices(project, group, cx)), off)
          .accessibility_label(`Discard changes to ${group.name}`)))];
  }

  // A seat's values as one line: "<model>, <effort>, <n> turns", with no turns where its runtime has no turn limit.
  seatSummary(project, seat, values) {
    const names = settingNames(project, seat);
    return [modelName(seat.runtime, String(values.model)), effortName(String(values[effortSetting(names)])).toLowerCase(),
      ...(names.includes("maxTurns") ? [`${values.maxTurns} turns`] : [])].join(", ");
  }

  // A seat's row: its name in a 178 wide column, its values, Changed while main differs from its release default and
  // Unsaved while its draft differs from main, and Edit, or Collapse on the open seat, whose row takes `popover` under a
  // 3 wide `accent` bar above its editor. The open seat's control, or with none open that of the seat last collapsed, is the
  // one its own press and Esc give the keyboard to.
  seatRow(t, project, seat, staged, open, off) {
    const back = this.settings.open ?? this.settings.escaped;
    const returns = back !== null && seatKey(back.repository, back) === seatKey(project.repository, seat);
    const row = h_flex().w_full().min_h(40).px(12).py(6).gap(12).items_center()
      .child(div().flex_none().w(178).truncate().font_semibold().child(seat.seat))
      .child(mutedLine(t, this.seatSummary(project, seat, this.seatValues(project, seat))).flex_1().min_w(0).truncate())
      .when(seat.changed.length > 0, (el) => el.child(roleChip(t, t.accent, "Changed")))
      .when(staged, (el) => el.child(roleChip(t, t.working, "Unsaved")))
      .child(controlButton(t, `fabraik-queue-seat-${seat.runtime}-${seat.seat}`, open ? "Collapse" : "Edit",
        (_event, cx) => {
          if (open) this.leaveSeat(cx);
          else {
            this.expandSeat(project, seat, cx);
            this.seatReturn.focus();
          }
        }).accessibility_label(`${open ? "Collapse" : "Edit"} ${seat.seat}`)
        .when(returns, (el) => el.track_focus(this.seatReturn)));
    if (!open) return v_flex().w_full().child(row);
    return h_flex().w_full().items_stretch().bg(t.popover)
      .child(div().flex_none().w(3).bg(t.accent))
      .child(v_flex().flex_1().min_w(0).child(row).child(this.seatEditor(t, project, seat, off)));
  }

  // The open seat's editor: its release default with Reset to default, a Model toggle for each model its runtime offers, an
  // Effort toggle for each level, and Turn limit where its runtime has one, refused inline above its cap or below 1.
  seatEditor(t, project, seat, off) {
    const settings = this.settings;
    const names = settingNames(project, seat);
    const effort = effortSetting(names);
    const values = this.seatValues(project, seat);
    const atDefault = sameValues(names, values, seat.shipped);
    const toggles = (group, setting, options, nameOf) => settingToggles(options.map((option) =>
      settingToggle(t, `fabraik-queue-seat-${setting}-${option}`, group, nameOf(option), String(values[setting]) === option, off,
        (cx) => this.setDraft(project, seat, { [setting]: option }, cx))));
    const { schema } = project;
    const editor = v_flex().w_full().px(12).pb(12).gap(10)
      .child(h_flex().w_full().items_center().gap(8)
        .child(mutedLine(t, `Release default: ${this.seatSummary(project, seat, seat.shipped)}`).flex_1().min_w(0))
        .child(ghostButton(t, `fabraik-queue-seat-reset-${seat.runtime}-${seat.seat}`, "Reset to default",
          (_event, cx) => { this.takeKeyboardInSettings(); this.resetSeat(project, seat, cx); }, off || atDefault)))
      .child(settingField(t, "Model", v_flex().flex_1().min_w(0).gap(6)
        .child(toggles("Model", "model", schema.seats[seat.runtime].models, (model) => modelName(seat.runtime, model)))
        .when(seat.runtime === "claude", (el) => el.child(mutedLine(t, `Saves as ${values.model}. ${ALIAS_NOTE}`).text_size(12)))))
      .child(settingField(t, "Effort", toggles("Effort", effort, schema.efforts, effortName)));
    if (!names.includes("maxTurns")) return editor.child(mutedLine(t, `${runtimeName(seat.runtime)} seats carry no turn limit.`));
    const cap = typeof seat.turnCap === "number" ? seat.turnCap : null;
    const fits = turnsFit(String(values.maxTurns), cap);
    return editor.child(settingField(t, "Turn limit", v_flex().flex_1().min_w(0).gap(6)
      .child(h_flex().items_center().gap(10)
        .child(Input.new(settings.turns).accessibility_label(`Turn limit for ${seat.seat}`).flex_none().w(84).min_h(28).px(8).rounded(6).border_1()
          .border_color(t.muted).bg(t.background).font_family(monoFace()).when(off, (el) => el.disabled(true)))
        .child(mutedLine(t, cap === null ? "A whole number, 1 or more." : `From 1 to ${cap}. This seat may only lower its shipped limit.`).text_size(12)))
      .when(!fits, (el) => el.child(this.problemNote(t, `Problem: turns are a whole number from 1${cap === null ? "" : ` to ${cap}`}.`)))));
  }

  // The seats footer under the column: the staged seats with the pinning note, Save and Discard; Saving to main while the
  // save runs; the saved receipt, a status, with Undo while `undoable`; or Save failed, or Save not confirmed where the save
  // ended with no result, an alert with Retry, off while a staged seat's turns are refused. Its 3 wide left bar takes the
  // state's role. Null, for no footer, with no seat staged, no save running and no result.
  seatFooter(t, project) {
    const settings = this.settings;
    const save = settings.seatSave?.repository === project.repository ? settings.seatSave : null;
    const staged = this.stagedSeats(project);
    const off = this.writing();
    const failed = save !== null && save.failure !== null;
    const saved = save !== null && !save.saving && !failed && save.commit !== null;
    if (staged.length === 0 && !saved) return null;
    const undo = saved && this.undoable(project, save);
    const refused = this.refusedSeats(project);
    const names = staged.map((seat) => (project.runtimes.length > 1 ? `${seat.seat} on ${runtimeName(seat.runtime)}` : seat.seat));
    const lines = save?.saving ? [savingLine(t, "Saving to main")]
      : saved ? [div().role("status").child(`Saved to main as ${save.commit?.slice(0, 7)}`),
        ...(save.warning === null ? [] : [this.problemNote(t, `Problem: ${save.warning}`)]), mutedLine(t, undo ? `${PIN_NOTE} ${UNDO_NOTE}` : PIN_NOTE).text_size(12)]
      : [...(refused.length > 0
          ? [div().text_color(ink(t, t.working))
            .child(`Save is off until the turns on ${listWords(refused.map((seat) => `${seat.seat} on ${runtimeName(seat.runtime)}`))} are fixed.`)]
          : [div().text_color(ink(t, t.working)).child(`${plural(staged.length, "seat change")} unsaved: ${listWords(names)}.`),
            mutedLine(t, PIN_NOTE).text_size(12)]),
        ...(failed ? [div().role("alert").text_color(ink(t, t.blocked)).child(save.unconfirmed ? NOT_CONFIRMED : `Save failed: ${save.failure}`)] : [])];
    const bar = failed ? t.blocked : saved ? t.done : ink(t, t.working);
    const press = (_event, cx) => { this.takeKeyboardInSettings(); this.saveSeats(project, cx); };
    const held = off || settings.reading || refused.length > 0;
    return h_flex().w_full().items_stretch().rounded(10).overflow_hidden().bg(t.popover).border_t(1).border_color(t.border)
      .child(div().flex_none().w(3).bg(bar))
      .child(h_flex().flex_1().min_w(0).px(14).py(11).gap(12).items_center()
        .child(v_flex().flex_1().min_w(0).gap(2).children(lines))
        .when(undo, (el) => el.child(controlButton(t, "fabraik-queue-seats-undo", "Undo", this.pressing((cx) => this.undoSeats(project, save, cx)), off || settings.saving || settings.reading)
          .accessibility_label("Undo the seat save, putting the old values back as unsaved edits")))
        .when(!saved, (el) => el.child(failed ? solidButton(t, "fabraik-queue-seats-retry", "Retry", press, held)
          : solidButton(t, "fabraik-queue-seats-save", `Save ${plural(staged.length, "seat change")} to main`, press, held).when(settings.landed === SEATS_SAVE, (button) => button.track_focus(this.resultFocus)))
          .child(ghostButton(t, "fabraik-queue-seats-discard", "Discard", (_event, cx) => { this.takeKeyboardInSettings(); this.discardSeats(project, cx); }, off))));
  }

  // Every view's top bar: the view buttons, the three counts, then the read time, Refresh and Close. The counts keep their
  // own size between a left and a right part that grow from the same basis, so they sit centred.
  viewHeader(t, cache, readAt = cache === null ? null : cache.refreshedAt) {
    const { cause, merges } = this.mergedToday(cache);
    const counts = {
      waiting: cache === null ? null : this.waitingCount(cache),
      running: this.runningCount(),
      merged: cause === null ? merges.length : null,
    };
    return h_flex().flex_none().h(48).px(12).gap(12).items_center().bg(t.surface).border_b(1).border_color(t.border)
      .child(h_flex().flex_1().min_w(0).items_center().child(this.viewTabs(t, cache, counts)))
      .child(this.topCounts(t, counts))
      .child(this.headerEnd(t, readAt));
  }

  // The count of working sessions, or null where Herdr's list cannot be read whole.
  runningCount() {
    try {
      const { running, unreadable } = inboxAgents();
      return unreadable > 0 ? null : running.length;
    } catch {
      return null;
    }
  }

  // Today's merges over every board of the read, project by project in its order, or, with no merge, the cause they cannot
  // be counted: any project of the read may be missing, repeated or not read whole. Only a project not read is named.
  mergedToday(cache) {
    const refused = (cause) => ({ cause, merges: [] });
    const incomplete = "This read is incomplete";
    if (!Array.isArray(cache?.boards)) return refused(incomplete);
    if (!isToday(cache.refreshedAt)) return refused("Not read today");
    if (cache.boards.length === 0 && problemTexts(cache).length > 0) return refused("No projects in this read");
    if (repeatsRepository(cache.boards) || !cache.boards.every(isProject)) return refused(incomplete);
    const unread = new Set(cache.digestUnread);
    const merges = [];
    for (const board of cache.boards) {
      const found = boardCause(board) === null && noneListed(board.problems) ? mergesToday(board, true) : null;
      if (found === null || found.cause !== null) unread.add(board.repository);
      else merges.push(...found.entries.map((merge) => ({ repository: board.repository, merge })));
    }
    return unread.size > 0 ? refused(`Merges not read for ${[...unread].map(folderName).join(", ")}`) : { cause: null, merges };
  }

  // The middle of the top bar: a dot, a number and a word for each count, or its word and "not read" where it is null.
  topCounts(t, { waiting, running, merged }) {
    const group = (count, word, role) => h_flex().items_center().gap(5)
      .child(div().flex_none().size(7).rounded(3.5).bg(count === null ? t.idle : role))
      .children(count === null ? [mutedLine(t, `${word} not read`)]
        : [monoSpan(String(count)).font_semibold().text_color(t.foreground), mutedLine(t, word)]);
    const separator = () => div().text_color(t.dim).child("·");
    return h_flex().flex_none().items_center().gap(8).text_size(12).whitespace_nowrap()
      .child(group(waiting, "waiting", waiting === 0 ? t.idle : t.blocked)).child(separator())
      .child(group(running, "running", running === 0 ? t.idle : t.working)).child(separator())
      .child(group(merged, "merged today", t.done));
  }

  // The project the Board button opens from the inbox, Decisions or the Floor: in Decisions the selected card's, else the first the
  // read lists, boards before items; none while no project has been read.
  boardTarget(cache) {
    if (cache === null) return undefined;
    const boarded = Array.isArray(cache.boards) ? cache.boards.filter(isProject).map((board) => board.repository) : [];
    return (this.view === "decisions" ? this.selectedItem(cache.items)?.repository : undefined)
      ?? [...boarded, ...cache.items.map((item) => item.repository)].find((path) => typeof path === "string");
  }

  // The Decisions, Floor, Board and Settings buttons, each outlined in `muted` with its view's icon and name: each opens its view in the one overlay,
  // in place of the view showing. The current one is semibold foreground text on `selected` and, off, takes no press; the
  // Board's is off while it has no project to open. Decisions ends with the waiting count, Floor with the running count and,
  // in the open Settings view, Settings with its drafts, each a pill drawn for no zero and no unread count. In a narrow bar
  // the names are cut short before the icons and pills. All are beneath the sheet, so inert, while one is open. In Settings
  // the Decisions button, never current or off there, is the first control of its Tab trap.
  viewTabs(t, cache, { waiting, running }) {
    const repository = this.boardTarget(cache);
    const unsaved = this.view === "settings" ? this.unsavedCount() : 0;
    const tabs = [
      { view: "decisions", name: "Decisions", pill: waiting > 0 ? [countPill(t, t.blocked, waiting, true)] : [] },
      { view: "floor", name: "Floor", pill: running > 0 ? [countPill(t, t.working, running)] : [] },
      { view: "board", name: "Board", pill: [], off: repository === undefined },
      { view: "settings", name: "Settings", pill: unsaved > 0 ? [countPill(t, t.working, unsaved)] : [] },
    ];
    return h_flex().min_w(0).items_center().gap(3).children(tabs.map(({ view, name, pill, off = false }) => {
      const current = view === this.view;
      const onClick = current || this.sheetOpen ? null : () => openView(view, view === "board" ? repository : undefined);
      const button = ghostButton(t, `${VIEW_TAB_ID}${view}`, svg(VIEW_ICONS[view]).size(14).flex_none(), onClick, current || off)
        .h(32).px(11).gap(6).border_color(t.muted).text_size(12.5)
        .child(div().min_w(0).truncate().child(name)).children(pill);
      if (current) {
        return button.bg(t.selected).text_color(t.foreground).font_semibold().accessibility_label(`${name}, current view`);
      }
      return button.font_medium()
        .when(view === (this.view === "decisions" ? "floor" : "decisions") && this.trapFirst !== null, (el) => el.track_focus(this.trapFirst));
    }));
  }

  // The failed read this view shows until a read succeeds: its own last read's, else the one the saved queue records, as
  // one line of at most 500 characters; null for none.
  readFailure() {
    const failure = this.view === "settings" ? this.settings.failure
      : this.refreshFailure ?? (this.state.kind === "read" ? this.state.cache.failedRead : undefined) ?? null;
    return failure === null ? null : oneLine(failure).slice(0, 500);
  }

  // Where this copy's read stands: the word its header says while one runs, the Refresh icon's colour, none at rest, and
  // the Refresh control's name.
  refreshState(t) {
    const again = this.view !== "settings" && this.refreshAgain;
    if (this.view === "settings" ? this.settings.reading : this.refreshing) {
      return { word: again ? "Reading, one more queued" : "Reading", icon: ink(t, t.working), label: again ? "Refresh, one more read queued" : "Refresh, reading now" };
    }
    return this.readFailure() !== null ? { word: null, icon: ink(t, t.blocked), label: "Refresh, the last read failed" } : { word: null, icon: null, label: "Refresh" };
  }

  // The one Refresh control of the view headers and the inbox: its icon, drawn in working's shade while a read runs and in
  // blocked's while the last read failed and none runs. It stays on but in Settings, where it is off while a read, a save or
  // a pull request runs, since Settings runs one read at a time and reads once a save ends. It is beneath the sheet, so
  // inert, while one is open. In the inbox a press also reads every worker and takes away the lines of answers not taken.
  refreshControl(t) {
    const settings = this.view === "settings";
    const { icon, label } = this.refreshState(t);
    const off = settings && (this.settings.reading || this.writing());
    return ghostButton(t, VIEW_REFRESH_ID, svg(REFRESH).size(14).flex_none().when(icon !== null, (el) => el.text_color(icon)),
      this.sheetOpen ? null : (_event, cx) => {
        if (!settings) {
          this.remoteResults.clear();
          this.readRemote(cx);
          this.refresh(cx);
        } else {
          this.takeKeyboardInSettings();
          this.readSettings(cx, true);
        }
      }, off).w(26).h(26).px(0).rounded(5)
      .accessibility_label(label);
  }

  // A view header's right end: while this view's read runs, a word saying so in working's text shade; the read's time once
  // a read is loaded; Refresh; then, in an overlay, the close control, which in Settings opened from a Board is named
  // for its return to that Board and is beneath the sheet, so inert, while one is open.
  headerEnd(t, readAt) {
    const { word } = this.refreshState(t);
    return h_flex().flex_1().justify_end().items_center().gap(4)
      .when(word !== null, (el) => el.child(div().flex_none().text_size(11).text_color(ink(t, t.working)).child(word)))
      .when(readAt !== null, (el) => el.child(stampLine("Read", readAt).font_family(monoFace()).text_size(11).text_color(t.dim)))
      .child(this.refreshControl(t))
      .when(this.overlay !== null, (el) => el.child(closeControl(t, VIEW_CLOSE_ID,
        this.returnsToBoard() ? "Close settings and return to the Board" : "Close overlay",
        this.returnsToBoard() ? "Back to the Board (Esc)" : "Close (Esc)",
        this.sheetOpen ? null : () => this.closeView())));
  }

  // An item of this project waiting on the owner, as a Needs you entry under a 3 wide rule in its kind's role: its
  // monospace card number and dotted kind chip, its title, which opens its card's sheet, and its summary; a suggestion's
  // scope excerpt; the line naming a refused action; and its footer, where its kind has one. Its receipt once handled. One
  // another computer holds is dashed on `canvas` with no rule and no footer, and names that computer.
  needsEntry(t, item) {
    const mark = this.markOf(item);
    if (mark) return this.receipt(receiptItem(item, this.cardTitle(item)), mark, t);
    const text = summary(item);
    const role = t[KIND_ROLES[item.category]];
    const opener = { repository: item.repository, card: item.card };
    const refused = this.failures.get(item.key);
    const choices = item.category === "suggested" && !isRetro(item) ? suggestedChoices(item) : null;
    const parked = isParked(item);
    const footer = parked ? null : this.needsFooter(t, item, opener, choices);
    return h_flex().id(`${BOARD_ID}needs-entry-${item.key}`).w_full().items_stretch().overflow_hidden().rounded(6).border_1()
      .when(parked, (el) => el.border_dashed().border_color(t.muted).bg(t.canvas))
      .when(!parked, (el) => el.border_color(t.border).bg(t.raised).border_l(0).child(div().flex_none().w(3).bg(role)))
      .child(v_flex().flex_1().min_w(0)
        .child(v_flex().pt(7).px(9).pb(8).gap(5)
          .child(h_flex().flex_wrap().items_center().gap(6).child(monoSpan(floorRef(item.card)).text_size(11).text_color(t.dim))
            .child(roleChip(t, role, kindLabel(item), true, true))
            .when(parked, (el) => el.child(parkedChip(t, item.elsewhere))))
          .child(this.sheetOpener(`${BOARD_ID}needs-${item.key}`, opener).accessibility_label(`${kindLabel(item)}, card ${item.card}, ${item.title}`)
            .w_full().min_w(0).min_h(24).flex().flex_col().items_start().justify_center().rounded(4).border_1().border_color(t.foreground + GHOST_ALPHA)
            .focus((s) => s.border_color(t.foreground))
            .when(this.boardReturn?.key === item.key, (el) => el.track_focus(this.boardReturn?.handle))
            .child(div().text_size(13.5).font_semibold().line_height("19px").child(item.title)))
          .when(Boolean(text), (el) => el.child(div().w_full().truncate().text_size(11.5).text_color(t.muted).child(text)))
          .children(choices === null ? [] : this.scopeLines(t, item, opener, choices.excerpt))
          .when(Boolean(refused), (el) => el.child(problemLine(t, refused).text_size(12))))
        .when(footer !== null, (el) => el.child(footer)));
  }

  // A suggestion's scope excerpt in 11.5 `muted`, each line held to one clipped line and the third ending in "…" where more
  // follows, then the accent Full scope link to its card's sheet; with no excerpt, the line saying why there is no Accept.
  scopeLines(t, item, opener, { lines, more }) {
    if (lines.length === 0) return [mutedLine(t, NO_SCOPE_LINE).text_size(11.5)];
    return [
      ...lines.map((line, at) => div().w_full().min_w(0).whitespace_nowrap().overflow_hidden().text_ellipsis().text_size(11.5)
        .text_color(t.muted).child(more && at === lines.length - 1 ? `${line} …` : line)),
      h_flex().child(this.sheetOpener(`${BOARD_ID}scope-${item.key}`, opener).rounded(4).border_1().border_color(t.foreground + GHOST_ALPHA)
        .focus((s) => s.border_color(t.foreground)).min_h(24).text_size(11.5).text_color(t.accent).child("Full scope")),
    ];
  }

  // A Needs you entry's footer row on `popover`: a merge's solid Review merge, which opens its card's sheet, or a
  // suggestion's outlined Accept, drawn only beside its excerpt, and ghost Reject, each running its written action with its
  // receipt; none for any other kind. `choices` is a suggestion's, from the read its excerpt shows. Every control is inert
  // while the sheet is open. A press takes the keyboard to the entry's title, which keeps it through the command and a
  // refusal, and gives it to the view once a success turns the entry into its receipt.
  needsFooter(t, item, opener, choices) {
    const choice = (action, label, receipt, build) => this.response(t, item, `board-${action}`, label,
      this.sheetOpen ? null : (_event, cx) => {
        this.holdBoardFocus(item.key, cx);
        this.press(item, label, ["act", item.key, action, item.version], receipt, cx);
      }, false, false, build)
      .text_size(11.5).accessibility_label(`${label} card ${item.card}`);
    const controls = item.category === "merge"
      ? [solidFace(t, this.sheetOpener(`${BOARD_ID}review-${item.key}`, opener)).min_h(24).text_size(11.5).child("Review merge")]
      : choices !== null
        ? [...(choices.accept ? [choice("keep", "Accept", RECEIPTS.keep, controlButton).border_color(t.muted)] : []),
          choice("drop", "Reject", RECEIPTS.drop, ghostButton)]
        : [];
    if (controls.length === 0) return null;
    return h_flex().flex_wrap().items_center().gap(2).min_h(30).py(3).px(6).bg(t.popover).border_t(1).border_color(t.border)
      .children(controls);
  }

  // A merge of this project's last day, as a Merged entry: while unseen, a `done` rule at its left and a line holding the New
  // chip, the bare time in `dim` monospace, its record's badge and a ghost Mark seen that marks it without opening the sheet;
  // once seen, the time as "merged at hh:mm" in `dim` and the badge. Under the line, its title, which opens its merge's sheet and keeps the keyboard
  // through the mark: in the foreground while unseen, muted once seen. Both controls are inert while the sheet is open.
  mergedEntry(t, merge) {
    const { repository } = this;
    const unseen = isUnseen(repository, merge.sha);
    const key = `${repository}@${merge.sha}`;
    const time = `merged at ${clock(merge.at)}`;
    const stamp = div().text_size(11).text_color(t.dim).font_family(monoFace()).child(unseen ? clock(merge.at) : time);
    return h_flex().id(`${BOARD_ID}merged-entry-${merge.sha}`).flex_none().w_full().items_stretch().overflow_hidden().rounded(6).bg(t.raised)
      .border_1().border_color(t.border)
      .when(unseen, (el) => el.border_l(0).child(div().flex_none().w(3).bg(t.done)))
      .child(v_flex().flex_1().min_w(0).pt(7).px(9).pb(8).gap(5)
        .child(h_flex().id(`${BOARD_ID}merged-line-${merge.sha}`).flex_wrap().items_center().gap(6)
          .when(unseen, (el) => el.child(newChip(t)))
          .child(stamp)
          .children(recordBadge(t, this.outcomes.get(key)))
          .when(unseen, (el) => el.child(div().flex_1()).child(ghostButton(t, `${BOARD_ID}merged-seen-${merge.sha}`, "Mark seen",
            this.sheetOpen ? null : (_event, cx) => this.markMergedSeen(key, [merge.sha], cx)).text_size(11.5)
            .tooltip("Mark as seen").accessibility_label(`Mark ${merge.subject} as seen`))))
        .child(this.sheetOpener(`${BOARD_ID}merged-${merge.sha}`, { repository, sha: merge.sha, at: merge.at })
          .accessibility_label(`${unseen ? "New, " : ""}${merge.subject}, ${time}`).tooltip(merge.subject)
          .w_full().min_w(0).flex().flex_col().items_start().rounded(4).border_1().border_color(t.raised)
          .focus((s) => s.border_color(t.foreground))
          .when(this.boardReturn?.key === key, (el) => el.track_focus(this.boardReturn?.handle))
          .child(div().text_size(13.5).font_semibold().text_color(unseen ? t.foreground : t.muted).line_height("19px").max_h(57).overflow_hidden()
            .child(merge.subject))));
  }

  // Marks the repository's merges `shas` seen in one write and moves the keyboard to the title tracking `key`.
  markMergedSeen(key, shas, cx) {
    markSeen(this.repository, shas);
    this.holdBoardFocus(key, cx);
    cx.notify();
  }

  // The Merged column's data: the newest MERGED_SHOWN merges and every merge noted `disagrees` as entries, in the list's
  // order, or every merge once expanded; the footer control that shows all or fewer, drawn only where collapsing hides a merge;
  // while collapsed, the notice that a hidden merge is not noted or noted `unread`; the count of merges still New and,
  // while one is, "✓✓ Mark all", named Mark all seen, which marks every listed merge seen at once and moves the keyboard to the first title; or
  // the line naming the list it cannot read. A search draws every merge that holds `search`, wherever it stands, with no
  // footer; "Mark all" then marks those alone; `hides` is how many it leaves out.
  mergedColumn(t, { merged: listed }, search) {
    const cause = mergesCause(listed);
    if (cause !== null) return { count: null, list: [problemLine(t, cause)], hides: 0 };
    const merged = listed.filter((merge) => holdsText(search, [merge.subject]));
    const hides = listed.length - merged.length;
    const unseen = merged.filter((merge) => isUnseen(this.repository, merge.sha));
    const outcomeOf = (merge) => this.outcomes.get(`${this.repository}@${merge.sha}`);
    const collapsed = merged.filter((merge, index) => search !== "" || index < MERGED_SHOWN || outcomeOf(merge) === "disagrees");
    const hidden = merged.filter((merge) => !collapsed.includes(merge));
    const shown = this.mergedExpanded ? merged : collapsed;
    return {
      count: hides > 0 ? `${merged.length} of ${listed.length}` : `${unseen.length} new`,
      list: shown.map((merge) => this.mergedEntry(t, merge)),
      hides,
      ...(listed.length > 0 && merged.length === 0 ? { empty: NO_MATCH } : {}),
      ...(hidden.length === 0 ? {} : { footer: this.mergedMoreControl(t, merged.length) }),
      ...(this.mergedExpanded || !hidden.some((merge) => [undefined, "unread"].includes(outcomeOf(merge)))
        ? {} : { notice: problemLine(t, MERGED_UNCHECKED) }),
      action: unseen.length === 0 ? null : controlButton(t, `${BOARD_ID}merged-seen-all`, "✓✓ Mark all",
        this.sheetOpen ? null : (_event, cx) => this.markMergedSeen(`${this.repository}@${merged[0].sha}`, unseen.map((merge) => merge.sha), cx), false, t.muted)
        .accessibility_label("Mark all seen").flex_none(),
    };
  }

  // The Merged column's Show all control, or Show fewer once expanded, which keeps the keyboard through its press and is
  // inert while the sheet is open.
  mergedMoreControl(t, count) {
    const press = (_event, cx) => {
      this.mergedExpanded = !this.mergedExpanded;
      this.mergedMore ??= cx.focus_handle();
      this.mergedMore.focus();
      cx.notify();
    };
    const control = controlButton(t, `${BOARD_ID}merged-more`, this.mergedExpanded ? "Show fewer" : `Show all ${count} merges`,
      this.sheetOpen ? null : press, false, t.muted);
    return (this.mergedMore === null ? control : control.track_focus(this.mergedMore)).min_h(26).w_full();
  }

  // A card's Show me first control, a kit Toggle (a button that stays down) whose focus and hover styles the kit honours,
  // unlike a Switch's; `id` its own: checked as its read gives the marker, or as the write whose success line shows wrote
  // it, and reading "Working" while its own write runs. A pill with a clear outline at rest: a track whose knob, its own
  // id, slides right on an `accent` track while on and rests left on a `muted` outline on `input` while off, then its
  // words alone; the state is in its name and its pressed state.
  showFirstSwitch(t, id, board, card, off, fromSheet) {
    const key = `${board.repository}#${card.card}`;
    const written = this.boardMoved?.key === key && typeof this.boardMoved.showFirst === "boolean";
    const on = written ? this.boardMoved?.showFirst : card.showFirst;
    const working = this.boardMove?.key === key && this.boardMove.label === SHOW_FIRST;
    // Off hands the queue the terminal list a refresh reads, so it can answer the job's marker question.
    const write = (checked, cx) => this.writeCard(board, card, {
      args: checked ? ["show-first", key, "on"] : ["show-first", key, "off", JSON.stringify(menuTerminalReports())],
      label: SHOW_FIRST,
      ...(checked ? { done: `${SHOW_FIRST} turned on` } : { outcome: showFirstOffLine }),
      showFirst: checked,
    }, cx, fromSheet);
    const change = fromSheet ? this.sheetAction(write) : write;
    return Toggle.new(id).pressed(on).disabled(off).accessibility_label(`${SHOW_FIRST} for card ${card.card}, ${on ? "on" : "off"}`)
      .h(24).px(6).gap(6).flex().items_center().rounded(12).border_1().border_color(t.foreground + GHOST_ALPHA)
      .focus((s) => s.border_color(t.foreground)).text_size(11.5).text_color(off ? t.dim : on ? t.foreground : t.muted)
      .child(div().relative().flex_none().w(26).h(16).rounded(8).border_1().border_color(on ? t.accent : t.muted).bg(on ? t.accent : t.input)
        .child(div().id(`${id}-knob`).absolute().top(2).left(on ? 12 : 2).size(10).rounded(5).bg(on ? t.accent_foreground : t.muted)
          .transition("left", 120)))
      .when(!off, (el) => el.cursor_pointer())
      .when(!off && !on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(change !== null, (el) => el.on_change(change))
      .when(working, (el) => el.child("Working"))
      .when(!working, (el) => el.child(SHOW_FIRST));
  }

  // What a card that offers Show me first draws for it: its switch, or, where its marker was not read, the line saying so
  // in the switch's place, and whether the card is In review, where its switch does not stop a queued merge.
  showFirstSlot(t, id, board, card, off, fromSheet) {
    if (!offersShowFirst(board, card)) return { toggle: null, lines: [], queued: false };
    if (typeof card.showFirst === "object") {
      return { toggle: null, lines: [problemLine(t, `${SHOW_FIRST} not read: ${card.showFirst.unread}`).text_size(12)], queued: false };
    }
    return {
      toggle: this.showFirstSwitch(t, id, board, card, off, fromSheet),
      lines: [],
      queued: card.column === "In review",
    };
  }

  // A card's `move` control, a button named for its card and move and tooltipped with the move: Move to Ready outlined
  // in its words and an arrow, Back to Backlog and Move up ghost words, "Backlog" and "Move up"; "Working" while its own
  // write runs. `id` is its own, and `fromSheet` keeps a press in the side sheet.
  moveControl(t, id, board, card, move, off, fromSheet) {
    const key = `${board.repository}#${card.card}`;
    const working = this.boardMove?.key === key && this.boardMove?.label === move.label;
    const face = working ? "Working" : move.move === "ready" ? `${move.label} →` : move.move === "backlog" ? "Backlog" : move.label;
    const write = (_event, cx) => this.writeCard(board, card, moveWrite(key, card, move), cx, fromSheet);
    const press = fromSheet ? this.sheetAction(write) : write;
    const button = move.move === "ready" && !working ? controlButton(t, id, face, press, off, t.muted).text_size(12) : ghostButton(t, id, face, press, off).text_size(11.5);
    return button.accessibility_label(move.name).tooltip(move.label);
  }

  // A Board card: a 3 wide rule at its left in the role of its state, where one applies; a meta row of a Ready card's
  // rank, Next on the first, on a card In progress or In review the spinner while its agent works, in an agent's stage the
  // runtime's mark, its monospace reference and, where it has one, how long its job has run or a chip of its state; its title,
  // which opens its sheet; the step of a card In progress or In review; a
  // proposal's line, dashed on `surface`; the box of what blocks it; the note that an In review card's queued merge is not
  // stopped; and, on a `popover` footer drawn only when it holds one, a row of its move controls, a row of its Show me first
  // switch and, at the right, Open tab, then the lines of that switch and of its last write. `entry` is the card as `stagedCard`
  // gives it. `rank` is null outside Ready and where the build order is not read, which `ordered` says. While `drags` it
  // drags where it offers a move control that is on, and a ranked card tells a drag the pointer is near it.
  boardCard(t, board, { card, stage, agent, program }, { rank = null, ordered, drags }) {
    const ref = floorRef(card.card);
    const title = floorTitle(card.title);
    const blocked = blockedNote(card);
    const name = blocked ? `${ref} ${title}. ${blocked}` : `${ref} ${title}`;
    const proposal = card.title.startsWith(PROPOSED);
    const state = proposal ? undefined : CARD_STATES.get(card.column);
    const rule = proposal ? tint(t, t.accent) : blocked ? t.blocked : state === undefined ? null : t[state.role];
    const key = `${board.repository}#${card.card}`;
    const moves = cardMoves(board, card, rank, ordered);
    const off = this.boardMove !== null || this.boardMoved !== null || this.sheetOpen;
    const { toggle, lines, queued } = this.showFirstSlot(t, `${BOARD_ID}show-first-${card.card}`, board, card, off, false);
    const failure = this.boardFailures.get(key);
    const job = stage === "building" ? this.cardJob(t, `${BOARD_ID}tab-${card.card}`, board.repository, card, agent) : null;
    // A press on one of these starts no drag.
    const still = (control) => control.on_mouse_down("left", (_event, cx) => this.controlPress(cx));
    const controls = [
      moves.map((move) => still(this.moveControl(t, `${BOARD_ID}move-${card.card}-${move.move}`, board, card, move, off, false))),
      [...(toggle === null ? [] : [still(toggle)]),
        ...(job === null || job.openTab === null ? [] : [job.openTab.ml_auto()])],
    ].filter((row) => row.length > 0).map((row) => h_flex().flex_wrap().items_center().gap(6).min_h(24).children(row));
    const notes = [
      ...lines,
      ...(failure === undefined ? [] : [problemLine(t, failure).text_size(12)]),
      ...(this.boardMoved?.key === key ? [mutedLine(t, this.boardMoved.line).text_size(12)] : []),
    ].map((line) => line.px(4));
    // The 2 high mark a drag draws where the card it holds would go in Ready to build: before this card, or after the last.
    const before = this.drag?.target?.before;
    const mark = rank === null || before === undefined ? null
      : before === rank ? "top" : before === (this.drag?.count ?? 0) + 1 && rank === this.drag?.count ? "bottom" : null;
    return h_flex().id(`${BOARD_ID}card-${card.card}`).flex_none().items_stretch().rounded(6).border_1().border_color(t.border)
      .overflow_hidden().bg(proposal ? t.surface : t.raised)
      .when(proposal, (el) => el.border_dashed())
      .when(rule !== null, (el) => el.border_l(0).child(div().flex_none().w(3).bg(rule)))
      .child(v_flex().flex_1().min_w(0)
        .child(v_flex().pt(7).px(9).pb(8).gap(5)
          .child(h_flex().items_center().gap(6)
            .when(rank !== null, (row) => row.children(rank === 1 ? nextMark(t) : [rankBadge(t, rank)]))
            .when(job !== null && agent?.report?.state === "working", (row) => row.child(buildingMark(t)))
            .when(Boolean(program), (row) => row.child(agentMark(program, t.muted, 13)))
            .child(monoSpan(ref).text_size(11).text_color(t.muted))
            .when(Boolean(job?.duration), (row) => row.child(runTime(t, job?.duration)))
            .when(rank !== null && Boolean(blocked), (row) => row.child(roleChip(t, t.blocked, "Blocked", true, true).ml_auto()))
            .children(rank === null && state?.label !== undefined ? [roleChip(t, t[state.role], state.label, true, true)] : []))
          .child(this.sheetOpener(`${BOARD_ID}title-${card.card}`, { repository: board.repository, card: card.card }).accessibility_label(name).tooltip(name)
            .w_full().min_w(0).min_h(24).flex().flex_col().items_start().justify_center().rounded(4).border_1().border_color(t.foreground + GHOST_ALPHA)
            .focus((s) => s.border_color(t.foreground)).hover((s) => s.underline())
            .when(this.boardReturn?.key === key, (el) => el.track_focus(this.boardReturn?.handle))
            .child(div().text_size(13).font_medium().line_height("17px").max_h(51).overflow_hidden()
              .when(proposal, (el) => el.text_color(t.muted)).child(title)))
          .children(job === null ? [] : stepLines(t, `${BOARD_ID}step-${card.card}`, job.step))
          .when(proposal, (el) => el.child(div().text_size(12).text_color(t.accent).child(SUGGESTED_LINE)))
          .when(Boolean(blocked), (el) => el.child(this.blockerNote(t, board, card, rank === 1)))
          .when(queued, (el) => el.child(queuedNote(t))))
        .when(controls.length + notes.length > 0, (el) => el.child(v_flex().px(6).py(4).gap(4).bg(t.popover).border_t(1).border_color(t.border)
          .children(controls).children(notes))))
      .when(drags && moves.length > 0 && !off, (el) => el.cursor_grab().on_mouse_down("left", (event, cx) => this.holdCard(board, card, rank, moves, event, cx)))
      .when(rank !== null, (el) => el.on_mouse_move((event, cx) => this.dragNear(rank, event, cx)))
      .when(this.drag?.key === key && this.drag.target !== null, (el) => el.opacity(0.6))
      .when(mark !== null, (el) => el.relative().child(div().absolute().left(8).right(8).h(2).bg(t.accent)
        .when(mark === "top", (edge) => edge.top(0)).when(mark === "bottom", (edge) => edge.bottom(0))));
  }

  // What a card waits for, in a box tinted and outlined in the blocked role, a line per blocker: one on this board is a
  // link opening its own sheet, one off it is named with why it does not open. The next card says it is skipped until
  // the blockers merge.
  blockerNote(t, board, card, next) {
    return v_flex().gap(3).px(7).py(6).rounded(5).bg(faint(t, t.blocked)).border_1().border_color(tint(t, t.blocked))
      .text_size(11.5).line_height(1.4)
      .children(card.blockers.map((blocker) => {
        const found = board.cards.find((other) => other.card === blocker);
        if (found === undefined) return div().child(`Blocked: waits for card ${floorRef(blocker)} to merge first. It is not on this board, so the panel cannot open it.`);
        const link = this.sheetOpener(`${BOARD_ID}blocker-${card.card}-${blocker}`, { repository: board.repository, card: blocker }).flex_none()
          .min_h(24).min_w(24).flex().items_center().justify_center().rounded(4).border_1().border_color(t.foreground + GHOST_ALPHA).focus((s) => s.border_color(t.foreground))
          .font_family(monoFace()).font_semibold().text_color(ink(t, t.blocked)).child(floorRef(blocker));
        return h_flex().flex_wrap().items_center().children(words("Blocked: waits for card "))
          .child(h_flex().flex_none().child(link).child(", ")).children(words(`${floorTitle(found.title)} to merge first.`));
      }))
      .when(next, (el) => el.child(mutedLine(t, "Skipped until these blockers merge.")));
  }

  // The Board's lines and columns: problem lines, a line for each card in a column the Board has no place for, the line
  // saying how many cards a search hides, then the five columns. A search draws a card in every column that holds it where
  // one of its texts there matches; a hidden card counts once, and ranks are places among all the cards. A board the view
  // cannot draw is the line naming why, never empty columns.
  boardLines(cache, t) {
    const { board, cause } = this.shownBoard(cache);
    const problems = this.boardProblems(cache, board).map((text) => problemLine(t, `Problem: ${text}`));
    // With no entry for its project, the machine-wide lines that follow are what explain it.
    if (cause === NO_BOARD) return [boardNotes([problemLine(t, cause), ...problems])];
    if (cause !== null) return [boardNotes([...problems, problemLine(t, cause)])];
    const orderIssue = orderCause(board);
    const ordered = orderIssue === null;
    const { ties, programs } = this.floorAgents(cache.boards.filter(isProject));
    const places = { backlog: [], ready: [], progress: [] };
    const unplaced = [];
    for (const card of board.cards) {
      const place = boardColumn(card);
      if (place === null) unplaced.push(problemLine(t, `Card ${floorRef(card.card)} is in ${card.column}, which has no column here`));
      else places[place].push(stagedCard(board, card, { ties, programs }));
    }
    const waits = cache.items.filter((item) => TIERS.includes(item.category) && item.repository === this.repository);
    const needs = [...waits.filter((item) => !isParked(item)), ...waits.filter(isParked)];
    const search = this.searchText();
    const placed = Object.values(places).flat();
    const listed = new Set([...placed.map(({ card }) => card.card), ...needs.map((item) => item.card)]);
    const found = new Set([
      ...placed.filter(({ card, program }) => holdsText(search, [floorRef(card.card), floorTitle(card.title), program?.name ?? ""])).map(({ card }) => card.card),
      ...needs.filter((item) => holdsText(search, [floorRef(item.card), item.title])).map((item) => item.card),
    ]);
    // A column's cards that match, the count of those that count, of all where the search hides one, and its words where it hides all.
    const matching = (entries, cardOf, counts = (/** @type {unknown} */ _entry) => true) => {
      const shown = entries.filter((entry) => found.has(cardOf(entry)));
      const [all, left] = [entries.filter(counts).length, shown.filter(counts).length];
      return { shown, count: left < all ? `${left} of ${all}` : all, ...(entries.length > 0 && shown.length === 0 ? { empty: NO_MATCH } : {}) };
    };
    const drags = search === "";
    const cardColumn = (entries, options = (/** @type {number} */ _at) => ({})) => {
      const { shown, ...column } = matching(entries, ({ card }) => card.card);
      const visible = entries === places.backlog && search === "" ? shown.slice(0, this.backlogShown) : shown;
      const list = visible.map((entry) => this.boardCard(t, board, entry, { ordered, drags, ...options(entries.indexOf(entry)) }));
      const firstNewIndex = visible.length;
      if (firstNewIndex < shown.length) {
        const label = `Show more (${shown.length - firstNewIndex} remaining)`;
        const press = (_event, cx) => {
          this.backlogShown = Math.min(firstNewIndex + BACKLOG_PAGE_SIZE, shown.length);
          this.holdBoardFocus(`${board.repository}#${shown[firstNewIndex].card.card}`, cx);
          this.backlogScroll.scroll_to_item(firstNewIndex);
          cx.notify();
        };
        list.push(controlButton(t, `${BOARD_ID}backlog-more`, label, this.sheetOpen ? null : press, false, t.muted)
          .accessibility_label(label).min_h(26).w_full()
          .on_key_up((event, cx) => {
            if (event.key === "tab") this.revealRow(this.backlogScroll, firstNewIndex)(event, cx);
          }));
      }
      return { ...column, list };
    };
    // Cards or sources not read may hide waiting items, so Needs you claims no count and no empty line then.
    const incomplete = problems.length > 0 || (board.waitsOnUnread ?? []).length > 0 || board.cards.some((card) => card.unread !== undefined);
    const { shown: needsShown, count: needsCount, ...needsEmpty } = matching(needs, (item) => item.card, (item) => !isParked(item) && this.markOf(item) === undefined);
    const { hides, ...merged } = this.mergedColumn(t, board, search);
    const columns = {
      needs: {
        count: incomplete ? null : needsCount,
        list: needsShown.map((item) => this.needsEntry(t, item)),
        ...(incomplete ? { notice: problemLine(t, NEEDS_INCOMPLETE), empty: null } : {}),
        ...needsEmpty,
      },
      backlog: { ...cardColumn(places.backlog), scroll: this.backlogScroll },
      ready: { ...cardColumn(places.ready, (at) => ({ rank: ordered ? at + 1 : null })),
        notice: ordered ? null : problemLine(t, `Order not read: ${orderIssue}`) },
      progress: cardColumn(places.progress),
      merged,
    };
    const hidden = listed.size - found.size + hides;
    const noMoves = board.moves === undefined ? MOVES_OLD_READER : null;
    const oldMarkers = board.moves === true && board.cards.some((card) => card.showFirst === undefined);
    const notes = [...problems, ...seenNotice(t), ...this.storeNotices(t, HANDLED), ...unplaced, ...(noMoves === null ? [] : [mutedLine(t, noMoves)]),
      ...(board.moves === true && board.places !== true ? [mutedLine(t, PLACES_OLD_READER)] : []),
      ...(oldMarkers ? [mutedLine(t, SHOW_FIRST_OLD_READER)] : []),
      ...(hidden === 0 ? [] : [h_flex().flex_wrap().items_center().gap(6)
        .child(mutedLine(t, `${plural(hidden, "card")} hidden by the filter`).text_size(12))
        .child(ghostButton(t, `${BOARD_ID}search-clear`, "Clear", this.sheetOpen ? null : (_event, cx) => this.clearSearch(cx)))])];
    // Backlog and Ready to build follow a dragged card and take its release, but not in a search.
    const drop = (id) => ({ marked: this.drag?.target?.column === id, move: (event, cx) => this.dragOver(id, event, cx),
      release: (_event, cx) => this.dropCard(id, cx) });
    return [
      ...(notes.length === 0 ? [] : [boardNotes(notes)]),
      h_flex().id(`${BOARD_ID}kanban`).flex_1().min_h(0).items_stretch().overflow_x_scrollbar().p(10).gap(8)
        .children(BOARD_COLUMNS.map((column) => kanbanColumn(t, column, columns[column.id], drags && ["backlog", "ready"].includes(column.id) ? drop(column.id) : null))),
    ];
  }

  // Empties the search box and gives it the keyboard, since the Clear control goes with its line.
  clearSearch(cx) {
    this.search.set_value("");
    this.search.focus();
    cx.notify();
  }

  // The count every view's top bar and the rail give of the items that wait on the owner, or null where a problem of the read
  // may hide some.
  waitingCount(cache) {
    return problemTexts(cache).length > 0 ? null : this.waitingItems(cache.items).length;
  }

  // The line above the earlier read where the loaded read is not one begun after the opening, or in its millisecond where
  // it is this copy's own read the sheet asked for or a later one: reading, failed, a read that finished last and may have
  // begun before the opening, or a read time the panel cannot trust.
  readLine(t, cache) {
    const began = cache === null ? null : readStart(cache);
    const opened = /** @type {number} */ (this.sheetOpenedAt);
    if (began !== null && (began > opened || (began === opened && this.landed >= this.sheetRead && cache.readId === this.landedId))) return [];
    if (this.ended < this.sheetRead) {
      return [mutedLine(t, "Reading this card's current state. Until that read lands, this is the earlier read.")];
    }
    if (this.landed < this.sheetRead) return [problemLine(t, `Current state not read: ${this.refreshFailure}. This is the earlier read.`)];
    if (cache === null) return [];
    return [problemLine(t, began === null
      ? "Current state not confirmed: this read gives no start time the panel can trust."
      : "Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read.")];
  }

  // A card's sheet: the head's state `chip` and the `wait` its Decisions card draws, each null where there is none, the
  // body's parts and the footer's.
  sheetDetail(t, cache) {
    const { repository, card: number } = this.opener;
    const { board, card, cause } = this.openerCard();
    const freshness = this.readLine(t, cache);
    if (cause !== undefined) return { chip: null, wait: null, body: [...freshness, problemLine(t, cause)], actions: [] };
    if (card === undefined) {
      const gone = `Not on the board now: this read lists no open card ${floorRef(number)} in ${folderName(repository)}, so it has closed or left the board`;
      return { chip: null, wait: null, body: [...freshness, div().child(gone)], actions: [] };
    }
    const { ties, programs, terminalsUnread } = this.floorAgents(cache.boards.filter(isProject));
    const { stage, agent, program, light } = stagedCard(board, card, { ties, programs, parked: parkedCards(cache.items) });
    const detailsUnread = card.unread !== undefined;
    const waitsUnread = board.waitsOnUnread ?? [];
    const coordinator = coordinatorStatus(board);
    const blocked = blockedNote(card);
    const { outcome, claim } = card;
    /** @type {string | null} */
    let unmatched = null;
    if (!detailsUnread && AGENT_STAGES.includes(stage) && agent === undefined) {
      if (ties === null) unmatched = `Agent state not read: ${terminalsUnread}`;
      else if (card.worktree === undefined) {
        unmatched = waitsUnread.includes("worktrees") ? "Agent not matched: the worktree list was not read"
          : "Agent not matched: this project's queue reader predates worktree reading";
      }
    }
    const outcomeLines = detailsUnread ? [problemLine(t, `Details not read: ${card.unread}`)]
      : outcome === undefined ? [problemLine(t, "Outcome not read: this project's queue reader predates it")]
      : outcome === null ? [mutedLine(t, "No What to build section in the card text")]
      : typeof outcome.unread === "string" ? [problemLine(t, `Outcome not read: ${outcome.unread}`)]
      : [div().child(outcome.text), ...(outcome.more ? [mutedLine(t, "The card text goes on past this paragraph.").text_size(12)] : [])];
    const onBoard = this.view === "board";
    const stageLine = onBoard ? card.column ?? "None"
      : stage === null ? `Not on the Floor now: the card ${card.column === null ? "has no column" : `is in ${card.column}`}`
      : `${/** @type {{ label: string }} */ (STAGES.find(({ id }) => id === stage)).label}${stage === "building" && card.column === "In review" ? ", merging" : ""}`;
    const agentLine = detailsUnread ? "Not read" : agent ? `${program.name}: ${AGENT_LINES.get(agent.report?.state ?? null)}`
      : claim ? `Claimed on ${claim.machine}${claim.runtime ? ` in ${claim.runtime}` : ""}` : unmatched === null ? "Not claimed" : "Not matched";
    const item = this.sheetItem();
    const title = floorTitle(card.title);
    const well = [
      ...(unmatched === null ? [] : [problemLine(t, unmatched)]),
      ...(detailsUnread || waitsUnread.length === 0 ? [] : [problemLine(t, `What cards wait on not read: ${waitsUnread.join(", ")}`)]),
      ...(detailsUnread || light || item || waitsUnread.length > 0 || unmatched !== null ? [] : [mutedLine(t, "Nothing here waits on you")]),
    ];
    const { openTab } = stage === "building" ? this.cardJob(t, SHEET_JOB_TAB_ID, repository, card, agent, true) : { openTab: null };
    const actions = [...(onBoard ? this.sheetBoardWrites(t, board, card) : []), ...(openTab === null ? [] : [h_flex().child(openTab)])];
    const mark = item === undefined ? undefined : this.handledMark(item);
    // The item Decisions draws for this one: the open question that stands for a merge, else itself.
    const drawn = item === undefined || mark !== undefined ? undefined : this.askFor(item) ?? item;
    const merge = drawn !== undefined && item.category === "merge" ? item : undefined;
    if (item !== undefined) {
      if (mark !== undefined) actions.push(this.receipt(receiptItem(item, this.cardTitle(item)), mark, t, true));
      else {
        try {
          const itemTitle = titleOf(item);
          const detail = this.itemDetail(item, t, true);
          const responses = this.responseContent(item, t, true);
          if (itemTitle !== title) well.push(sheetHeading(t, itemTitle));
          well.push(...detail);
          actions.push(...responses.map(([, part]) => part));
        } catch (error) {
          well.push(problemLine(t, `${cardRef(item)} cannot be read: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`));
        }
      }
    }
    if (merge !== undefined) {
      const open = this.sheetAction(() => openView("decisions", undefined, { fresh: true, item: drawn.key }));
      actions.push(h_flex().child(controlButton(t, SHEET_PROOF_ID, "Open full proof in Decisions", open, false, t.muted)));
    }
    const chip = mark !== undefined ? handledChip(t, kindLabel(item))
      : item !== undefined ? (isParked(item) && light === null ? parkedHeadChip(t, item.elsewhere) : kindChip(t, item))
      : detailsUnread ? null : light ? roleChip(t, t[light.role], light.label) : stateChip(t, card);
    const wait = drawn === undefined || isParked(drawn) ? null : waitedLine(drawn);
    const results = detailsUnread || mark !== undefined || !(stage === "building" || stage === "awaiting") ? []
      : merge !== undefined ? [resultsWell(t, this.sheetReceipts(t, merge))]
      : stage === "building" ? [resultsWell(t, [mutedLine(t, "Screenshots and test results show once this job's proof is ready.")])] : [];
    const body = [
      ...freshness,
      sheetTitle(title),
      sheetFacts(t, [
        [onBoard ? "Column" : "Stage", div().child(stageLine)],
        ["Agent", mutedLine(t, agentLine)],
        ["Blockers", detailsUnread ? mutedLine(t, "Not read") : blocked ? div().border_l(2).border_color(t.idle).pl(6).child(blocked) : mutedLine(t, "No open blockers")],
        ["Coordinator", coordinator.word === undefined ? mutedLine(t, coordinator.text)
          : div().when(coordinator.blocked === true, (el) => el.text_color(ink(t, t.blocked))).child(coordinator.word)],
      ]),
      sheetWell(t, [sheetHeading(t, "Outcome"), ...outcomeLines]),
      ...(well.length > 0 ? [sheetWell(t, [sheetHeading(t, "Evidence"), ...well])] : []),
      ...results,
    ];
    return { chip, wait, body, actions };
  }

  // The test receipts of the waiting `merge` a card's sheet shows, drawn only from a read of the version it now shows, or
  // why there are none. A version that changed or arrived since the sheet opened is read at a press of Try again alone.
  sheetReceipts(t, merge) {
    if (merge.missing) return receiptParts(t, { unread: merge.missing.fact });
    if (!isComplete(merge)) return receiptParts(t, { unread: VERSION_UNNAMED });
    if (this.sheetProof?.version !== proofVersion(merge)) {
      const again = this.sheetAction((_event, cx) => { this.takeKeyboardInSheet(); this.readSheetProof(merge, cx); });
      return [...receiptParts(t, { unread: "this card's proof changed" }), h_flex().child(controlButton(t, SHEET_PROOF_TRY_ID, "Try again", again, false, t.muted))];
    }
    const { read } = this.sheetProof;
    if (read === null || read.reading) return [mutedLine(t, "Reading test receipts")];
    return receiptParts(t, read.failure === undefined ? read.receipts : { unread: read.failure });
  }

  // What a Board card's sheet writes from its footer: the moves its Board card offers, then its Show me first switch, or
  // the line in its place, then the card's refused or written line. The controls are off while a Board write runs or its
  // line shows, never for the open sheet.
  sheetBoardWrites(t, board, card) {
    const key = `${board.repository}#${card.card}`;
    const off = !this.sheetOpen || this.boardMove !== null || this.boardMoved !== null;
    const { toggle, lines, queued } = this.showFirstSlot(t, SHEET_SHOW_FIRST_ID, board, card, off, true);
    const failure = this.boardFailures.get(key);
    const ordered = orderCause(board) === null;
    const rank = ordered ? board.cards.filter((each) => boardColumn(each) === "ready").indexOf(card) + 1 : null;
    const moves = cardMoves(board, card, rank, ordered).map((move) => this.moveControl(t, `${SHEET_MOVE_ID}${move.move}`, board, card, move, off, true));
    return [
      ...(moves.length === 0 ? [] : [h_flex().flex_wrap().items_center().gap(6).children(moves)]),
      ...(toggle === null ? [] : [h_flex().child(toggle)]),
      ...lines,
      ...(queued ? [mutedLine(t, SHOW_FIRST_QUEUED).text_size(12)] : []),
      ...(failure === undefined ? [] : [problemLine(t, failure).text_size(12)]),
      ...(this.boardMoved?.key === key ? [mutedLine(t, this.boardMoved.line).text_size(12)] : []),
    ];
  }

  // The merge sheet's Mark as seen control, or the muted word once the merge is seen.
  seenControl(t) {
    const { repository, sha } = this.opener;
    return isUnseen(repository, sha)
      ? controlButton(t, SHEET_SEEN_ID, "Mark as seen",
        this.sheetAction((_event, cx) => { this.takeKeyboardInSheet(); markSeen(repository, [sha]); cx.notify(); }), false, t.muted)
      : mutedLine(t, "Seen").h(24).flex().items_center().px(8);
  }

  // A merge sheet's footer controls: Try again and the seen control where the report was not read, the seen control
  // alone for a direct change, and the seen control and the pull request link for a report.
  reportFooter(t) {
    const { checking, reading, failure, report } = /** @type {ReportState} */ (this.report);
    if (checking || reading) return [];
    const row = h_flex().items_center().justify_between().flex_wrap().gap(8);
    if (failure !== undefined) {
      return [row
        .child(controlButton(t, SHEET_TRY_ID, "Try again", this.sheetAction((_event, cx) => { this.takeKeyboardInSheet(); this.readReport(cx); }), false, t.muted))
        .child(this.seenControl(t))];
    }
    if (report.direct) return [row.child(this.seenControl(t))];
    const { pull } = report;
    return [row.child(this.seenControl(t))
      .child(solidButton(t, SHEET_PULL_ID, `Open pull request #${pull.number}`, this.sheetAction((_event, cx) => cx.open_url(pull.url)), false))];
  }

  // The outcome chip in a merge sheet's head, null for a direct change and until a report is read.
  reportChip(t) {
    const { report } = /** @type {ReportState} */ (this.report);
    if (report === undefined || report.direct || report.outcome === "unread") return null;
    return roleChip(t, t[report.outcome === "disagrees" ? "blocked" : "done"], REPORT_CHIPS[report.outcome]);
  }

  // The merge body keeps its opener facts while the report is pending. Each unavailable report field names its state,
  // with the reader's cause where the evidence would have appeared.
  reportBody(t) {
    const { checking, reading, failure, report } = /** @type {ReportState} */ (this.report);
    const { sha, at } = this.opener;
    const pending = checking || reading;
    const unavailable = pending ? "Reading report" : failure !== undefined ? "Not read" : null;
    const facts = sheetFacts(t, [
      ["Commit", monoSpan(sha.slice(0, 7))],
      ["Merged at", monoSpan(clock(at))],
      ["Pull request", unavailable !== null ? mutedLine(t, unavailable)
        : report.direct ? mutedLine(t, "No pull request") : monoSpan(`#${report.pull.number}`)],
      ["Outcome", div().child(unavailable ?? (report.direct ? "Direct change" : REPORT_OUTCOMES[report.outcome]))],
    ]);
    if (checking) return [facts];
    if (reading) return [facts, mutedLine(t, "Reading this merge's report")];
    if (failure !== undefined) return [facts, sheetWell(t, [problemLine(t, `Report not read: ${failure}`)])];
    if (report.direct) return [facts, mutedLine(t, "No report: this change went to main without a pull request.")];
    const { pull, card, changed, checks, receipts, noScreen, outcome, screenshots } = report;
    const openLink = this.sheetAction((url, cx) => cx.open_url(url));
    const group = (...children) => v_flex().gap(6).children(children);
    const notRead = (name, unread) => problemLine(t, `${name} not read: ${unread}`);
    const reasons = {
      nothing: () => [report.level === "on-screen" ? REPORT_ON_SCREEN : REPORT_WHEN_NEEDED,
        noScreen ? "It says it has no visual change." : "It shows its screenshots.", ...REPORT_NOTHING_NEEDED],
      waited: () => [report.waiting],
      disagrees: () => [`Not known: its write-up holds ${report.holds.join("; ")} and its card has no Waiting for you comment.`],
    };
    const shots = screenshots.map(({ alt, path }, at) => ({ path, label: `Screenshot ${/^screenshot-(\d+)/.exec(alt)?.[1] ?? at + 1}` }));
    const width = this.shotWidth === null ? null : this.shotWidth / zoomOf();
    const shot = ({ unread }, at) => {
      const { path, label } = shots[at];
      if (unread !== undefined) return notRead(label, unread);
      // The press's outline stands in the well's padding, so the picture keeps the whole measured width.
      return group(div().child(label), this.enlargeShot(t, `${SHEET_SHOTS_ID}:${report.sha}:${at}`, shots, at, true,
        (picture) => sizedShot(width)(picture).max_h(SHOT_MAX_HEIGHT)).when(isStoredShot(path), (el) => el.mx(-1)));
    };
    return [
      sheetTitle(isUnreadField(card) ? pull.title : card.title),
      facts,
      sheetWell(t, isUnreadField(changed) ? [notRead("What changed", changed.unread)]
        : isPlainField(changed) ? [sheetHeading(t, "What changed"), mutedLine(t, PLAIN_NOTE),
          ...changed.plain.split("\n").map((line) => div().child(line))]
        : [sheetHeading(t, "What changed"), TextView.markdown(`queue-report-changed-${report.sha}`, changed)
          .when(openLink !== null, (el) => el.on_link_click(openLink))]),
      sheetWell(t, outcome === "unread" ? [notRead("Why it did not wait", report.cause)]
        : [sheetHeading(t, outcome === "waited" ? "Why it waited" : "Why it did not wait"), ...reasons[outcome]().map((line) => div().child(line))]),
      ...(noScreen
        ? [sheetWell(t, [mutedLine(t, "No visual change")])]
        : [sheetWell(t, screenshots.length === 0
          ? [notRead("Screenshots", "it shows no screenshot, and its Evidence section has no line saying no visual change")]
          : [v_flex().id(SHEET_SHOTS_ID).gap(8).on_size_change(({ width }, cx) => { if (width !== this.shotWidth) { this.shotWidth = width; cx.notify(); } }).children(screenshots.map(shot))])]),
      testResults(t, checks, receipts),
    ];
  }

  // The side sheet of a card or a merge over a shade on the rest of the view. A press outside it closes it, save while a
  // Lightbox opened over it is up, since Herdr counts a press in that dialog as one outside the sheet. The controls
  // beneath that open a sheet are inert while it is open, so a press on the shade opens nothing. The head wraps and cuts
  // nothing, its Close beside the first line.
  sheet(t, cache, readAge) {
    const { repository, card, sha, at } = this.opener;
    const merge = sha !== undefined;
    const { chip, wait, body, actions } = merge
      ? { chip: this.reportChip(t), wait: h_flex().child("merged at ").child(monoSpan(clock(at))), body: this.reportBody(t), actions: this.reportFooter(t) }
      : this.sheetDetail(t, cache);
    const times = [...(wait === null ? [] : [wait]), ...(!merge && cache ? [readAge()] : [])];
    const project = `${folderName(repository)}${merge ? " merge" : ""}`;
    const anchor = merge ? sha.slice(0, 7) : floorRef(card);
    const heading = `${folderName(repository)} ${merge ? "merge" : "card"} ${anchor}`;
    const close = this.sheetAction((_event, cx) => this.closeSheet(cx));
    const outside = this.sheetAction((_event, cx) => { if (!this.shotReturn?.open) this.closeSheet(cx); });
    const escape = this.sheetAction((event, cx) => {
      if (event.key !== "escape") return;
      this.closeSheet(cx);
      cx.stop_propagation();
    });
    const trap = { container: this.sheetFocus, first: this.sheetClose, end: this.sheetEnd };
    const tab = (backward) => this.sheetAction((_event, cx) => { this.moveInTrap(backward, trap); cx.stop_propagation(); });
    return [
      div().absolute().inset_0().bg(t.chrome + SHADE_ALPHA),
      v_flex().id(SHEET_ID).absolute().top(0).right(0).bottom(0).w(SHEET_WIDTH).max_w(SHEET_MAX_WIDTH)
        .overflow_hidden()
        .when(this.sheetOpen, (el) => el.role("dialog").accessibility_label(heading).track_focus(this.sheetFocus)
          .key_context(SHEET_CONTEXT).on_action(SHEET_NEXT, tab(false)).on_action(SHEET_PREV, tab(true))
          .on_key_down(escape).on_mouse_down_out(outside))
        // Keep the same clipped native panel while the target changes, including a reversal during exit.
        .child(v_flex().id(SHEET_PANEL_ID).relative().size_full().bg(t.surface).border_l(1).border_color(t.border)
          .left(this.sheetEntering || this.sheetClosing ? SHEET_WIDTH : 0).transition("left", { duration: SLIDE_MS, easing: "ease-out" })
          .child(h_flex().flex_none().min_h(53).px(16).py(12).gap(10).items_start().border_b(1).border_color(t.border)
            // The 4 above centres a 20 high first line on the 28 high Close.
            .child(h_flex().flex_1().min_w(0).flex_wrap().items_center().gap(6).pt(4)
              .children(chip === null ? [] : [chip])
              .child(div().min_w(0).text_size(13).font_semibold().child(project))
              .child(monoSpan(anchor).min_w(0).text_size(11.5).text_color(t.muted))
              .children(times.map((time) => time.min_w(0).text_size(11).text_color(t.dim))))
            .child(closeControl(t, SHEET_CLOSE_ID, "Close", "Close (Esc)", close).when(this.sheetOpen, (el) => el.track_focus(this.sheetClose))))
          .child(v_flex().id(SHEET_BODY_ID).flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(14).text_size(13)
            .bg(t.canvas).line_height(1.45).children(body))
          .when(actions.length > 0, (el) => el.child(v_flex().flex_none().px(16).py(12).gap(8).text_size(13).line_height(1.45).bg(t.popover)
            .border_t(1).border_color(t.border).children(actions)))
          .when(this.sheetOpen, (el) => el.child(div().id(SHEET_END_ID).track_focus(this.sheetEnd).tab_stop(true)))),
    ];
  }

  // Selects the space, tab and pane of the session `agent`.
  goTo(agent) {
    run("space.select", { id: agent.space });
    run("tab.select", { id: agent.tab });
    run("pane.focus", { terminal: agent.address });
  }

  // Open: a ghost control on a Needs you card and a Running row, outlined on a card with no ask.
  goControl(t, agent, build = ghostButton) {
    return build(t, `fabraik-queue-go-${agent.address}`, "Open", () => this.goTo(agent))
      .accessibility_label(`Open ${agent.program.name} in ${agent.space_name}, ${agent.tab_name}`);
  }

  // The latest waiting menu the session at `address`, here or on a worker, asked, if any.
  askOf(address) {
    return [...(this.menus?.items ?? []), ...this.remoteItems].filter((item) => item.terminal === address)
      .reduce((latest, item) => (latest === undefined || item.askedAt > latest.askedAt ? item : latest), undefined);
  }

  // What a Needs you card draws of its ask: its title; its pull request links; its body, the detail well and a single
  // question's option tiles; and its footer, the answer row, any problem line, then the answer box under its label, or,
  // for several questions, each question's group before the one Send answers, and last any verification receipt. The
  // footer is empty where the ask has neither an answer nor a receipt. An ask that cannot be drawn is one problem line
  // in its body, on a Blocked bar. `kind` is the card's bar, chip and anchors.
  askParts(t, ask) {
    try {
      const kind = askKind(ask);
      const { lines, buttons, tiles = [] } = this.responses(ask, t);
      const said = lines.map(([, line]) => line);
      const refused = this.failures.get(ask.key);
      const row = buttons.length > 0 ? [h_flex().flex_wrap().gap(6).children(buttons.map((button) => button.min_h(28)))] : [];
      const problem = refused ? [problemLine(t, refused)] : [];
      const rowFirst = isSimple(ask) || ask.delivery === "undelivered";
      return {
        kind,
        title: this.askTitle(ask),
        links: this.pullLinks(t, ask),
        body: [...this.askWell(t, ask), ...tiles],
        footer: [...(rowFirst ? [...row, ...problem, ...said] : [...said, ...problem, ...row]), ...this.approvalReceipt(t, ask)],
      };
    } catch (error) {
      const cause = oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error);
      return { kind: askKind(undefined), title: undefined, links: [], body: [problemLine(t, `${cardRef(ask)} cannot be read: ${cause}`)], footer: [] };
    }
  }

  // A Needs you card's title: a deliver or marker ask's merge title, where the card shows that merge, a single
  // question's words, and none for any other ask.
  askTitle(ask) {
    if (showsMerge(ask)) return this.savedMerge(ask)?.title;
    return ask.kind === "question" && isSimple(ask) ? wordsOf(ask.questions[0].question) : undefined;
  }

  // A Needs you card's detail well: a deliver or marker ask's decision card, that it is being read, or why none is shown;
  // a permission's input in the monospace face, after a muted "$ " for Bash, with the line where the call is not shown
  // whole under the well; a plan as Markdown. A question has none, since its text is the card's title.
  askWell(t, ask) {
    const well = (lines) => v_flex().w_full().px(10).py(8).gap(4).rounded(6).bg(t.background).border_1().border_color(t.border)
      .text_size(12).children(lines);
    if (showsMerge(ask)) return [well(this.menuDetail(ask, t))];
    if (ask.kind === "permission") {
      return [
        well([h_flex().w_full().items_start().font_family(monoFace())
          .when(ask.toolName === "Bash", (el) => el.child(div().flex_none().text_color(ink(t, t.working)).child("$ ")))
          .child(div().flex_1().min_w(0).child(oneLine(ask.input ?? "")))]),
        ...(ask.whole === true ? [] : [mutedLine(t, MENU_NOT_WHOLE)]),
      ];
    }
    if (ask.kind === "plan") return [well([TextView.markdown(`queue-plan-${ask.key}`, ask.plan)])];
    return [];
  }

  // A Needs you card, also holding a working Codex or Antigravity session's unanswered question: the bar in its kind's role,
  // then its head row of pill, anchors and Open, its title, its meta line, which ends with the runtime's mark, or its name
  // where Herdr gives no icon, its pull request links and its body, over its footer band. A session
  // with no ask is a compact card on the surface sending the owner to its tab. A worker's card names its machine after the
  // pill; its ask whose session Herdr does not list, so with no `agent`, has no Open and no meta line. A last
  // known ask has no Open either.
  needsCard(t, agent, ask) {
    const machine = ask === undefined ? this.workers.find((name) => agent.address.startsWith(`${name}/`)) : ask.machine;
    const { kind, title, links, body, footer } = ask === undefined ? { kind: askKind(undefined), title: undefined, links: [], body: [], footer: [] } : this.askParts(t, ask);
    const { label, role, anchors } = kind;
    const head = (lead, build) => h_flex().w_full().justify_between().items_start().gap(8)
      .child(h_flex().min_w(0).flex_wrap().items_center().gap(8).child(roleChip(t, t[role], label, true))
        .children(machine === undefined ? [] : [machineChip(t, machine)]).children(lead))
      .children(agent === undefined || ask?.lastKnown ? [] : [this.goControl(t, agent, build)]);
    const meta = agent === undefined ? []
      : [sourceLine(t, agent.program, ask && isCoordinatorMenu(ask) ? menuRecipient(ask) : `${agent.space_name}, ${agent.tab_name}`).flex_wrap().text_size(12)];
    const card = (ground) => h_flex().w_full().items_stretch().rounded(10).bg(ground).border_1().border_color(t.border).overflow_hidden().text_size(12.5)
      .child(div().flex_none().w(3).bg(t[role]));
    if (ask === undefined) {
      return card(t.surface).child(v_flex().flex_1().min_w(0).px(12).py(10).gap(6)
        .child(head([div().text_size(12.5).font_semibold().child("Answer in its tab")], controlButton))
        .children(meta));
    }
    const face = monoFace();
    return card(t.raised).child(v_flex().flex_1().min_w(0)
      .child(v_flex().w_full().px(12).py(10).gap(6)
        .child(head(anchors.map((anchor, at) => div().font_family(face).text_size(11).text_color(at === anchors.length - 1 ? t.dim : t.muted).child(anchor)), ghostButton))
        .when(typeof title === "string" && title !== "", (el) => el.child(div().text_size(14).font_semibold().line_height(1.32).child(title)))
        .children(meta)
        .when(links.length > 0, (el) => el.child(h_flex().w_full().flex_wrap().items_center().gap(6).children(links)))
        .children(body))
      .when(footer.length > 0, (el) => el.child(v_flex().w_full().px(12).py(10).gap(6).bg(t.popover).border_t(1).border_color(t.border)
        .children(footer))));
  }

  // An open weekly retro's Needs you card: its kind chip and project, its title and its one control, which opens Decisions
  // without selecting it there; or one problem line in its place where it cannot be read.
  retroCard(t, item) {
    try {
      return v_flex().w_full().px(10).py(9).gap(7).rounded(7).bg(t.surface).border_1().border_color(t.border)
        .child(h_flex().min_w(0).items_center().gap(8).child(kindChip(t, item))
          .child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(folderName(item.repository))))
        .child(div().text_size(13).font_semibold().child(textField(item, "title")))
        .child(h_flex().child(controlButton(t, `fabraik-queue-retro-${textField(item, "key")}`, "Open in Decisions",
          () => openView("decisions", undefined, { fresh: true }))));
    } catch (error) {
      const name = isText(item.repository) ? cardRef(item) : "A weekly retro";
      return problemLine(t, `${name} cannot be read: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`);
    }
  }

  // The saved queue's retros that wait. One whose key or version is not text matches no mark, so it stays open.
  openRetros() {
    const retros = this.cachedItems().filter(isRetro);
    const waiting = this.waitingItems(retros);
    return retros.filter((item) => waiting.includes(item) || !isText(item.key) || !isText(item.version));
  }

  // A Handled row, or one problem line in its place where its ask cannot be read, so the rest of the Inbox still draws.
  handledRow(ask, t) {
    try {
      return this.receipt(receiptItem(ask, this.cardTitle(ask)), this.answerReceipt(ask), t);
    } catch (error) {
      return problemLine(t, `${cardRef(ask)} cannot be read: ${oneLine(/** @type {{ message?: string } | null} */ (error)?.message ?? error)}`);
    }
  }

  // The Inbox's Handled today line, which opens the rows of the handled `asks` and closes them. It counts those asked
  // today, then, where there are any, those asked earlier or at a time that cannot be read, and those with Undo.
  handledToggle(t, asks) {
    const today = asks.filter((ask) => askTimeReadable(ask.askedAt) && isToday(ask.askedAt)).length;
    const undoable = asks.filter((ask) => offersUndo(this.answerReceipt(ask))).length;
    const text = [`Handled today (${today})`, ...(asks.length > today ? [`${asks.length - today} from earlier`] : []),
      ...(undoable > 0 ? [`${undoable} undoable`] : [])].join(", ");
    return disclosure(t, "fabraik-queue-handled", text, text, this.handledOpen, t.border,
      (_event, cx) => { this.handledOpen = !this.handledOpen; cx.notify(); });
  }

  // The saved queue's one board whose repository or folder is `folder`, undefined where none or several are.
  folderBoard(folder) {
    if (!isText(folder) || folder === "") return undefined;
    const boards = this.state.kind === "read" && Array.isArray(this.state.cache.boards) ? this.state.cache.boards : [];
    const matches = boards.filter((board) => isProject(board) && [board.repository, board.folder].includes(folder));
    return matches.length === 1 ? matches[0] : undefined;
  }

  // The saved queue's card `number` of the one project the local space `id` opens, undefined where none is read.
  spaceCard(id, number) {
    const board = this.folderBoard(spaces().find((entry) => entry.id === id && entry.machine === null)?.folder);
    return board !== undefined && boardCause(board) === null ? board.cards.find((card) => String(card.card) === number) : undefined;
  }

  // A stopped or parked job's Needs you card, compact and taking no answer: its kind's pill, project and card number, its
  // card's title where the saved queue holds it, why it stopped, then Open job tab and Open Coordinator, each control's reason
  // or result in a line under them. Open job tab goes to the job's session, or else to a pane on this computer that holds its
  // terminal.
  stoppedCard(t, { key, terminal, project, card, kind, summary }) {
    const folder = project === null ? "Project not read" : folderName(project);
    const board = this.folderBoard(project);
    const title = board !== undefined && boardCause(board) === null ? board.cards.find((entry) => String(entry.card) === card)?.title : undefined;
    const place = () => {
      const agent = agents().filter(isAgent).find((entry) => entry.address === terminal);
      if (agent !== undefined) return agent;
      const local = spaces().filter((space) => space.machine === null && Array.isArray(space.tabs));
      for (const pane of panes()) {
        if (pane?.terminal !== terminal) continue;
        const space = local.find((entry) => entry.tabs.some((tab) => tab?.id === pane.tab));
        if (space !== undefined) return { space: space.id, tab: pane.tab, address: terminal };
      }
      return undefined;
    };
    const absent = place() === undefined;
    const job = { id: "job", label: "Open job tab", off: absent, said: absent ? NO_JOB_TAB : undefined,
      open: (cx) => {
        const target = place();
        if (target === undefined) cx.notify();
        else this.goTo(target);
      } };
    const coordinator = { id: "coordinator", ...(board === undefined ? { label: "Open Coordinator", off: true, said: NO_BOARD, open: undefined }
      : this.coordinatorAction(board.repository)) };
    return h_flex().w_full().items_stretch().rounded(10).bg(t.surface).border_1().border_color(t.border).overflow_hidden().text_size(12.5)
      .child(div().flex_none().w(3).bg(t.blocked))
      .child(v_flex().flex_1().min_w(0).px(12).py(10).gap(6)
        .child(h_flex().w_full().flex_wrap().items_center().gap(8)
          .child(roleChip(t, t.blocked, kind === "parked" ? "Parked" : "Stopped", true))
          .child(div().min_w(0).text_size(12.5).font_semibold().child(`${folder} #${card}`)))
        .when(isText(title), (el) => el.child(div().w_full().text_size(12).font_medium().child(title)))
        .child(div().w_full().text_size(12).child(summary))
        .child(h_flex().flex_wrap().gap(6).children([job, coordinator].map(({ id, label, off, open }) =>
          controlButton(t, `fabraik-queue-stopped-${id}-${key}`, label, (_event, cx) => open?.(cx), off)
            .accessibility_label(`${label} for ${folder} card ${card}`))))
        .children([job, coordinator].filter(({ said }) => said !== undefined).map(({ said }) => div().w_full().text_size(12).child(said))));
  }

  // How far the job `job`, as `jobRun` reads it, of the terminal at `address` has got and how long it has run. The step is
  // the furthest its run has reached, since the coordinator blanks the delivery label before it writes the next phase; a
  // delivery label that cannot be read leaves the step as it was. `column` is its card's, undefined where not read.
  jobProgress(address, job, column) {
    const kept = this.steps.get(address);
    const reached = kept !== undefined && kept.runStart === job.runStart ? kept.step : null;
    const step = job.phase === null ? reached : Math.max(reached ?? 0, jobStep(column, job.phase) ?? 0) || null;
    if (step !== null) this.steps.set(address, { runStart: job.runStart, step });
    return { step, duration: runDuration(job.runStart, Date.now()) };
  }

  // Drops the step kept for each terminal that `list` no longer holds.
  dropGoneSteps(list) {
    const listed = new Set(list.map((terminal) => terminal?.address));
    for (const address of this.steps.keys()) if (!listed.has(address)) this.steps.delete(address);
  }

  // What a card in progress or in review draws of its job: its step, its column's own where no job has gone further, how
  // long the job has run and the control that goes to it, Open tab, or Open job tab in the card's sheet (`fromSheet`). The last
  // two are null unless the labels of `agent`, the terminal tied to the card, name this card, and the control is also null
  // where the job's session found is not that terminal's.
  cardJob(t, id, repository, card, agent, fromSheet = false) {
    const job = jobRun(agent, Date.now());
    const own = job !== null && !job.unread && job.card === String(card.card) ? this.jobProgress(agent.address, job, card.column) : null;
    const tab = own === null ? null : this.jobAction({ repository, card: card.card }, agent.address);
    return {
      step: Math.max(own?.step ?? 0, COLUMN_STEPS.get(card.column) ?? 0),
      duration: own?.duration ?? null,
      openTab: tab === null || tab.off ? null
        // The press may find its session gone, and the control then goes with the keyboard.
        : fromSheet ? controlButton(t, id, tab.label, this.sheetAction((_event, cx) => { this.takeKeyboardInSheet(); tab.open(cx); }), false, t.muted)
        : controlButton(t, id, "Open tab", this.sheetOpen ? null : (_event, cx) => tab.open(cx), false, t.muted).bg(t.raised).text_size(11.5).font_medium()
          .accessibility_label(`Open tab of card ${card.card} in ${folderName(repository)}`)
          .on_mouse_down("left", (_event, cx) => this.controlPress(cx)),
    };
  }

  // The job a Running row draws, as `jobRun` reads it, with its card's title, its step and its duration.
  runningJob(agent, terminal) {
    const job = jobRun(terminal, Date.now());
    if (job === null || job.unread) return job;
    const card = this.spaceCard(agent.space, job.card);
    return { card: job.card, title: card?.title, ...this.jobProgress(agent.address, job, card?.column) };
  }

  // The job of each Running session, null for one that is no job or where the terminal list, which names them, was not read.
  runningJobs(running, { list }) {
    if (list === null) return running.map(() => null);
    this.dropGoneSteps(list);
    return running.map((agent) => this.runningJob(agent, list.find((terminal) => terminal?.address === agent.address)));
  }

  // A Running row, which offers nothing but Open: the spinner, where the session runs and its program; for a job, its space
  // and card, then the card's title, the bar of its step, and the step beside how long it has run. A job whose labels do not
  // say which run it is keeps its space and tab and says its step is not read.
  runningLine(t, agent, job) {
    const known = job !== null && !job.unread;
    const place = div().min_w(0).truncate().font_semibold().text_color(t.foreground);
    const source = known
      ? h_flex().min_w(0).overflow_hidden().gap(6).child(place.child(agent.space_name)).child(monoSpan(`#${job.card}`).flex_none().text_color(t.foreground))
      : place.child(`${agent.space_name}, ${agent.tab_name}`);
    const step = known ? job.step : null;
    return v_flex().w_full().mt(8).px(10).py(8).gap(6).rounded(7).bg(t.surface).border_1().border_color(t.border).text_size(12.5)
      .child(h_flex().w_full().items_center().gap(6)
        .child(svg(SPINNER).size(13).flex_none().text_color(t.working).spin(900))
        .child(sourceLine(t, agent.program, source).flex_1())
        .child(this.goControl(t, agent)))
      .when(known, (el) => el.child(div().w_full().min_w(0).truncate().text_size(12).font_medium()
        .text_color(job.title === undefined ? t.muted : t.foreground).child(job.title ?? "Card title not read")))
      .when(step !== null, (el) => el.child(stepBar(t, `fabraik-queue-step-${agent.address}`, step)))
      .when(job !== null, (el) => el.child(h_flex().w_full().justify_between().items_center().gap(8).text_size(11).text_color(t.muted)
        .child(step === null ? "Step not read" : JOB_STEPS[step - 1])
        .when(known, (line) => line.child(monoSpan(job.duration).flex_none().text_color(t.dim).accessibility_label(`Running for ${job.duration}`)))));
  }

  // Whether a session the waiting menus depend on, and whether Herdr's machine list, changed since the latest reads.
  inboxMoves(inbox, reports) {
    return {
      sessions: this.menusReadKey !== null && menuReadKey(inbox, reports) !== this.menusReadKey,
      machines: this.machinesKey !== null && JSON.stringify(machines()) !== this.machinesKey,
    };
  }

  // What the inbox draws, once the reads that a changed session or machine calls for have started.
  inboxItems(cx) {
    const inbox = inboxAgents();
    const reports = menuTerminalReports();
    const moves = this.inboxMoves(inbox, reports);
    if (moves.sessions) this.readAsks(cx, inbox, reports);
    if (moves.sessions || moves.machines) this.readRemote(cx);
    this.machinesKey = JSON.stringify(machines());
    return this.inboxList();
  }

  // What the header and the list draw: the sessions that need the owner, with the stopped jobs and the open retros, those whose
  // ask is handled and those running; Herdr's agent navigation follows the sessions without the retros. `waiting` counts the
  // first three, a session a stopped job also names once, and `unsure` says that a session, the stopped jobs, the saved queue
  // or a project in it was not read, so more may wait. The stopped jobs are unread while a read of the waiting menus is
  // pending, too; `remotesUnread` says so of the workers' asks. A worker's ask whose session Herdr does not list is an entry
  // with no `agent`; `listed` holds the address of every session it does. `moved` says that a session or machine changed since
  // the latest reads, and `settled` that the latest read of the waiting menus ended whole and no session has changed since.
  // It only computes, so the companion's answer can take it without starting a read.
  inboxList() {
    const inbox = inboxAgents();
    const reports = menuTerminalReports();
    const local = Array.isArray(reports) ? reports : [];
    const moves = this.inboxMoves(inbox, reports);
    const needs = [];
    const handled = [];
    const stopped = this.menus?.stopped.items ?? [];
    const namedByStopped = (agent) => stopped.some((item) => item.terminal === agent.address);
    for (const agent of inbox.blocked) {
      const ask = this.askOf(agent.address);
      const entry = { agent, ask: isHeldMenu(ask) ? undefined : ask };
      // A stopped job with no ask to draw has its stopped card alone.
      if (entry.ask === undefined && namedByStopped(agent)) continue;
      (entry.ask !== undefined && this.answeredAsk(entry.ask) ? handled : needs).push(entry);
    }
    const running = [];
    for (const agent of inbox.running) {
      const latest = workingHeldAgent(agent) ? this.askOf(agent.address) : undefined;
      const terminal = isHeldMenu(latest) ? local.find((entry) => entry.address === agent.address) : undefined;
      const pid = latest?.role === "coordinator" ? terminal?.foreground?.pid : terminal?.pid;
      const ask = terminal !== undefined && terminal.report?.app === HELD_QUESTIONS[latest.toolName] && terminal.report.state === "working"
        && pid === latest.terminalPid && terminal.created_ms === latest.terminalCreatedMs
        && (terminal.state === undefined || terminal.state === "live") ? latest : undefined;
      if (ask !== undefined && this.answeredAsk(ask)) {
        handled.push({ agent, ask });
        running.push(agent);
      } else if (ask?.answerable || ask?.delivery === "undelivered") needs.push({ agent, ask });
      else running.push(agent);
    }
    const listed = new Set(agents().filter(isAgent).map((agent) => agent.address));
    for (const address of new Set(this.remoteItems.map((item) => item.terminal))) {
      if (listed.has(address)) continue;
      const ask = this.askOf(address);
      (this.answeredAsk(ask) ? handled : needs).push({ agent: undefined, ask });
    }
    const retros = this.openRetros();
    const remotesUnread = this.workersUnread || this.remoteReading || this.unreadWorkers().length > 0;
    const stoppedUnread = this.menusReading || this.menus === null || this.menus.stopped.problems.length > 0;
    const unreadProjects = this.state.kind === "read" && problemTexts(this.state.cache).length > 0;
    return {
      needs, stopped, retros, handled, running, unreadable: inbox.unreadable, unreadProjects, stoppedUnread, remotesUnread, listed,
      jobTerminals: terminalRead(), moved: moves.sessions || moves.machines,
      settled: !this.menusReading && this.menus !== null && this.menusFailure === null && this.watchFailure === null && !moves.sessions,
      waiting: needs.filter(({ agent }) => agent === undefined || !namedByStopped(agent)).length + stopped.length + retros.length,
      unsure: inbox.unreadable > 0 || stoppedUnread || remotesUnread || unreadProjects || this.state.kind !== "read",
    };
  }

  // The inbox's header: its hero, the count of what waits, which never reads zero since an unread session or project could
  // make that untrue, behind a dot in blocked while something waits, in idle while the panel cannot tell and in done
  // otherwise; then the view buttons, the Board's off while it has no project to open, Refresh, whose tooltip gives the last
  // read's time, and the close control. In a narrow panel the hero is cut short first.
  inboxHeader(t, cache, { waiting, unsure }) {
    const repository = this.boardTarget(cache);
    const views = [["decisions", "Decisions"], ["floor", "Floor"], ["board", "Board"], ["settings", "Settings"]];
    return h_flex().flex_none().px(12).py(10).gap(8).justify_between().items_center().bg(t.surface).border_b(1).border_color(t.border)
      .child(h_flex().min_w(0).items_center().gap(7)
        .child(div().flex_none().size(7).rounded(3.5).bg(waiting > 0 ? t.blocked : unsure ? t.idle : t.done))
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground)
          .child(waiting > 0 ? `${waiting} need you` : "Inbox")))
      .child(h_flex().flex_none().items_center().gap(3)
        .children(views.map(([view, name]) => ghostButton(t, `fabraik-queue-open-${view}`, svg(VIEW_ICONS[view]).size(14).flex_none(),
          () => openView(view, view === "board" ? repository : undefined), view === "board" && repository === undefined)
          .w(26).h(26).px(0).rounded(5).accessibility_label(name).tooltip(name)))
        .child(this.refreshControl(t).tooltip(cache === null ? "Refresh" : `Refresh, ${stamp("last read", cache.refreshedAt)}`))
        .child(closeControl(t, "fabraik-queue-panel-close", "Close Side Panel", "Close (Esc)", () => this.hidePanel(), true)));
  }

  // The lines above the inbox's cards, each as the line that draws it and its text: those of a worker's answers not taken,
  // then one for each worker not read whole, lead them.
  inboxProblems({ running, unreadable, jobTerminals }) {
    const unreadWorker = (name) => {
      const read = this.remotes.get(name);
      if (read === undefined || isWholeRead(read)) return [];
      return [[problemLine, read.reached ? `Some questions on ${name} could not be read. Check its tabs.` : `${name} cannot be reached, so its questions were not read.`]];
    };
    return [
      ...[...this.remoteResults.values()].map(({ line }) => [problemLine, line]),
      ...this.workers.flatMap(unreadWorker),
      ...(this.menusFailure ? [[problemLine, `Waiting menus unread: ${this.menusFailure}`]] : []),
      ...(this.watchFailure ? [[problemLine, `Waiting menus unread: ${this.watchFailure}`]] : []),
      ...(this.menus?.problems ?? []).map((text) => [problemLine, text]),
      ...(this.menus?.stopped.problems ?? []).map((text) => [problemLine, text]),
      ...this.storeProblems(HANDLED).map((text) => [noticeLine, text]),
      ...(this.state.kind === "unreadable" ? [[problemLine, `Queue cache unreadable: ${this.state.error}`]] : []),
      ...(Object.hasOwn(QUEUE_PENDING, this.state.kind) ? [[mutedLine, QUEUE_PENDING[this.state.kind]]] : []),
      ...(unreadable > 0 ? [[problemLine, `Herdr reported ${plural(unreadable, "session")} this panel cannot read`]] : []),
      ...(jobTerminals.cause !== null && running.length > 0 ? [[problemLine, `Job steps not read: ${jobTerminals.cause}`]] : []),
    ];
  }

  // Answers the companion's request, once for each value it asks with. A request that is absent or malformed asks nothing.
  async answerRequest() {
    const folder = `${this.home}/fabraik-companion`;
    const value = requestValue(await readTextFile(`${folder}/request.json`).catch(() => null));
    if (this.closed || value === null || value === this.answeredRequest) return;
    this.answeredRequest = value;
    const text = JSON.stringify(this.companionAnswer());
    const parts = Math.ceil(text.length / ANSWER_LENGTH);
    // Each piece is a JSON string, which keeps a surrogate pair cut in two. The companion waits for the file with no number, so it is last.
    const files = parts === 1 ? [["", text]] : [
      ...Array.from({ length: parts }, (_, at) => [`-${at + 1}`, JSON.stringify(text.slice(at * ANSWER_LENGTH, (at + 1) * ANSWER_LENGTH))]),
      ["", JSON.stringify({ format: 1, parts })],
    ];
    try {
      for (const [suffix, content] of files) await writeTextFile(`${folder}/answer-${value}${suffix}.json`, content, null);
    } catch {
      // Refused where another copy has answered this value first, or the folder takes no file; the companion says it got no answer.
    }
  }

  // The waiting items the inbox draws, in drawn order, with the lines above them; refused while another copy is live.
  companionAnswer() {
    if (liveInboxes.size > 1) return { format: 1, refused: "two-inboxes" };
    const inbox = this.inboxList();
    const none = { agent: null, ask: null, item: null, merge: null, shots: [], shotsUnread: null };
    return {
      format: 1, waiting: inbox.waiting, unsure: inbox.unsure || inbox.moved,
      problems: [
        ...this.inboxProblems(inbox).map(([, text]) => text),
        ...(inbox.unreadProjects ? ["Some projects were not read."] : []),
        ...(inbox.moved ? ["Sessions changed and their questions were not read yet."] : []),
      ],
      items: [
        ...inbox.needs.map(({ agent, ask }) => ({
          ...none, kind: "session", ask: ask ?? null, ...(ask !== undefined && this.companionProof(ask, inbox.settled)),
          ...(agent !== undefined && { agent: { address: agent.address, space_name: agent.space_name, tab_name: agent.tab_name, status: agent.status, app: agent.app } }),
        })),
        ...inbox.stopped.map((item) => ({ ...none, kind: "stopped", item })),
        ...inbox.retros.map((item) => ({ ...none, kind: "retro", item })),
      ],
    };
  }

  // The merge drawn under `ask` and its stored screenshots, or why none is named. The inbox goes on drawing a question that may
  // have ended, so a screenshot is named only where the latest read, `settled`, found this one waiting and its deadline is ahead.
  companionProof(ask, settled) {
    const merge = showsMerge(ask) ? this.savedMerge(ask) : undefined;
    if (merge === undefined) return {};
    if (ask.answerable !== true || !settled || (isHeldMenu(ask) && !(Date.now() < ask.deadline))) return { merge, shotsUnread: PROOF_UNCONFIRMED };
    try {
      return { merge, shots: merge.missing ? [] : shotsOf(merge).map(({ path }) => path).filter(isStoredShot) };
    } catch {
      return { merge, shotsUnread: PROOF_UNREAD };
    }
  }

  // A session, the stopped jobs, a worker or a saved queue the panel has not read, a pending read of the waiting menus or of a worker included, may
  // still need the owner, so the empty state is not drawn then, and it claims only the sessions while a project was not read.
  inboxLines(t, inbox) {
    const { needs, stopped, retros, handled, running, unreadable, unreadProjects, stoppedUnread, remotesUnread, listed, waiting, jobTerminals } = inbox;
    setAgentOrder([...new Set([...needs.flatMap(({ agent }) => (agent === undefined ? [] : [agent.address])),
      ...stopped.map((item) => item.terminal).filter((address) => listed.has(address)), ...running.map((agent) => agent.address)])]);
    const empty = unreadProjects ? `No session needs you. ${running.length} running. Some projects were not read.`
      : `Nobody needs you. ${running.length} running.`;
    const jobs = this.runningJobs(running, jobTerminals);
    return [
      ...this.inboxProblems(inbox).map(([line, text]) => line(t, text)),
      ...(waiting === 0 && (unreadable > 0 || stoppedUnread || remotesUnread || this.state.kind !== "read") ? [] : [v_flex().gap(12)
        .children(waiting === 0 ? [mutedLine(t, empty)]
          : [...needs.map(({ agent, ask }) => this.needsCard(t, agent, ask)), ...stopped.map((item) => this.stoppedCard(t, item)),
            ...retros.map((item) => this.retroCard(t, item))])]),
      // Running: its heading with its count at the right, over its rows.
      ...(running.length === 0 ? [] : [v_flex()
        .child(h_flex().w_full().justify_between().items_center().px(2).pb(6).border_b(1).border_color(t.border)
          .child(div().text_size(12.5).font_semibold().text_color(t.muted).child("Running"))
          .child(div().font_family(monoFace()).text_size(11).text_color(t.muted).child(String(running.length))))
        .children(running.map((agent, at) => this.runningLine(t, agent, jobs[at])))]),
      // A refused press stays in view: its row is drawn while the line is closed.
      ...(handled.length === 0 ? [] : [v_flex()
        .child(this.handledToggle(t, handled.map(({ ask }) => ask)))
        .children(handled.filter(({ ask }) => this.handledOpen || this.failures.has(ask.key))
          .map(({ ask }) => this.handledRow(ask, t)))]),
    ];
  }

  render(cx) {
    const t = palette(theme(), presetThemes());
    const cache = this.state.kind === "read" ? this.state.cache : null;
    const readAge = () => stampLine("Read", cache.refreshedAt);
    const failed = this.readFailure();
    const failures = [
      ...(failed !== null ? [problemLine(t, `Refresh failed: ${failed}`)] : []),
      ...(this.clearFailure ? [problemLine(t, `Clear failed: ${this.clearFailure}`)] : []),
    ];
    // Every view's root takes the keys keyDown handles and the presses rootPress does.
    const page = v_flex().id("fabraik-queue").size_full().min_h(0).bg(t.surface).text_color(t.foreground).relative()
      .track_focus(this.focusHandle).on_key_down((event, cx) => this.keyDown(event, cx))
      .key_context(PANEL_CONTEXT).on_action(PASTE, (_action, cx) => this.paste(cx))
      .on_mouse_down("left", (event, cx) => this.rootPress(event, cx));
    // The controls that open the sheet record whether the one that opened it is drawn, for focus to go back to.
    this.returnDrawn = false;
    if (this.shotReturn !== null) this.shotReturn.drawn = false;
    if (this.view === "lightbox") return this.lightboxView(page, t);
    // The Floor's controls are its card and merged tiles, which open the side sheet, its Open tab, Open coordinator and Open board controls, the header's
    // view buttons, Refresh and, in an overlay, Close, and the sheet's own; its keys are Esc and Tab and Shift+Tab, which
    // the sheet keeps inside itself. c clears the digest, which the Floor does not draw.
    if (this.view === "floor") {
      return page
        .child(this.viewHeader(t, cache))
        .child(v_flex().flex_1().min_h(0).px(12).pt(10).gap(8).bg(t.canvas).text_size(13).line_height(1.35)
          .children(failures).children(this.body(t)))
        .when(this.sheetOpen || this.sheetClosing, (el) => el.children(this.sheet(t, cache, readAge)));
    }
    // The Board's controls open the side sheet, as the Floor's tiles do, and its project dropdown opens another Board; it has
    // the Floor's keys, and those its search box types.
    if (this.view === "board") {
      const lines = cache ? [] : this.body(t);
      return page
        .child(this.viewHeader(t, cache)).children(this.boardHeader(t, cache))
        // The Board follows the pointer through a drag. A release over Backlog or Ready to build reaches that column first,
        // which ends the drag; any other release, Esc, a press other than the one that began it, as after a release the
        // Board never saw, and a press outside the Board end it with no move.
        .on_mouse_move((event, cx) => this.dragPointer(event, cx))
        .on_mouse_up("left", (_event, cx) => this.endDrag(cx))
        .on_mouse_down_out((_event, cx) => this.endDrag(cx))
        .child(v_flex().flex_1().min_h(0).text_size(13).line_height(1.35)
          .when(failures.length + lines.length > 0, (el) => el.child(boardNotes([...failures, ...lines])))
          .children(cache ? this.body(t) : []))
        .when(this.sheetOpen || this.sheetClosing, (el) => el.children(this.sheet(t, cache, readAge)));
    }
    // The Decisions view draws the sheet of a merge over its own controls, which it leaves inert. Before a read is drawn,
    // its state line stands where the detail pane will.
    if (this.view === "decisions") {
      const lines = this.body(t);
      const notes = [...failures, ...(cache ? [] : lines)];
      return this.trapsTab(v_flex().id(DECISIONS_ID).size_full(), DECISIONS_CONTEXT, DECISIONS_NEXT, DECISIONS_PREV)
        .child(page
          .child(this.viewHeader(t, cache))
          .child(v_flex().flex_1().min_h(0).text_size(13).line_height(1.45)
            .when(notes.length > 0, (el) => el.child(v_flex().flex_none().px(24).pt(20).gap(8).children(notes)))
            .children(cache ? lines : []))
          .when(this.sheetOpen || this.sheetClosing, (el) => el.children(this.sheet(t, cache, readAge))))
        .child(this.trapStop(DECISIONS_END_ID));
    }
    // The Settings view draws its own state, with no queue read to wait on, inside its Tab trap, whose end stop follows the
    // footer.
    if (this.view === "settings") {
      return page.child(this.trapsTab(v_flex().id(SETTINGS_VIEW_ID).flex_1().min_h(0).track_focus(this.settingsFocus),
        SETTINGS_CONTEXT, SETTINGS_NEXT, SETTINGS_PREV)
        .child(this.viewHeader(t, cache, this.settings.read?.readAt ?? null)).child(this.settingsHeader(t))
        .child(v_flex().flex_1().min_h(0).children(this.settingsLines(t)))
        .child(this.trapStop(SETTINGS_END_ID)));
    }
    const inbox = this.inboxItems(cx);
    return page
      .child(this.inboxHeader(t, cache, inbox))
      .child(v_flex().id("fabraik-queue-list").flex_1().min_h(0).overflow_y_scrollbar().bg(t.canvas).px(10).py(12).gap(12).text_size(12.5)
        .children(failures).children(this.inboxLines(t, inbox)));
  }
}
