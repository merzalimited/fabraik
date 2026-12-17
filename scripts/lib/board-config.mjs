// board-config.mjs — the ONE home for every Fabraik-specific board string the
// reader (board.mjs) and the writers (board-move/board-add/issue-publish) use.
//
// These values are facts about one live GitHub Projects board, not logic: an owner
// rename, a project move, a Status rename or a routing-option change is a single
// edit here rather than a hunt through five modules that each re-declared them.
// A second, differently-valued copy elsewhere is the bug this file exists to make
// impossible (#572: the absence probe once asked a different project than the board
// read it was confirming).

import { readFileSync } from 'node:fs';

// Which project the board IS.
export const BOARD_OWNER = 'merzalimited';
// The GraphQL root field GitHub serves the owner's Projects under: 'user' for a personal
// account, 'organization' for an organisation. A wrong value fails loudly as a GitHub
// GraphQL error, never as a silently empty board.
export const BOARD_OWNER_TYPE = 'organization';
export const BOARD_PROJECT_NUMBER = 5;
export const BOARD_REPOSITORY = 'fabraik';

// The Status column names, in board order. The three lists below are subsets of it.
export const STATUS_OPTIONS = ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done'];

// The pickable backlog per /resume Step 1: the two columns you draw candidates from.
export const PICKABLE_STATUSES = ['Backlog', 'Ready'];

// Waiting on the owner, not on a session: no stalled-claim clock runs here.
export const WAIT_STATUSES = ['Awaiting push'];

// The end of the line — a card here makes no claim on anything.
export const TERMINAL_STATUSES = ['Done'];

// The single-select field that routes a card to a front of work, and its options in
// display order (the order the pick view groups them in). Adding or renaming an option
// reaches well past this list: every board read throws until the board's own field offers
// the same set, and the routing rule wherever this repository's issue-filing guidance maps
// a kind of work to an option still names the old set.
//
// A board without a routing field sets `ROUTING_FIELD = null` and `ROUTING_OPTIONS = []`.
// Then only Status is required: the board read and scan check Status alone, board-add
// takes `<issue#> <Status>` with no routing argument, and the publish verifier checks
// Status only.
export const ROUTING_FIELD = 'Workstream';
export const ROUTING_OPTIONS = ['Go-to-market', 'Product', 'Platform'];

// A single-select field whose one option parks a card: the card keeps its Status column
// but is never pickable, and the pick view names it on a "Parked" line instead. A board
// with a parked lane sets `{ field: '<single-select field name>', option: '<option name>' }`;
// the board read then requires that field to exist and offer that option. Fabraik has
// no parked lane.
export const PARKED_LANE = null;

// The card kinds this repository declares in `.agents/card-kinds.json`: `labels` names the label that records each kind
// of issue, and `types`, where present, maps each kind (epic, feature, task, bug, docs) to a unique GitHub native issue
// type name. With `types` the board records a card's kind as that type and recognises an epic by its type or its epic
// label, and the labels are those a card must not carry. Fabraik uses label-based kinds and declares no `types`. The file
// is read as strict UTF-8 plain data, with no import, so this module loads from a distribution that tracks only
// sources; the tracker test and Home validate it.
const kinds = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(new URL('../../.agents/card-kinds.json', import.meta.url))));
export const KIND_LABELS = kinds.labels;
export const KIND_TYPES = kinds.types;
