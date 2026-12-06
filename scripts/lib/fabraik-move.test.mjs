// fabraik-move.test.mjs — the move-cards command: what it checks before it writes anything (`preflight`), the move
// itself (`runMove`, with `issueBody` and `reconcile`), and the command's wiring (`node scripts/fabraik.mjs move-cards`,
// run as a subprocess against a stateless stand-in `gh`).
// Run: node --test scripts/lib/fabraik-move.test.mjs
//
// Git is real: every case clones a template (a bare origin and a root clone that stays on `main`) and adds a linked
// worktree on `cards/move` cut from origin/main, which is the target. GitHub is an in-process fake that keeps state, answers
// by the GraphQL operation name each Move document carries, records every call and every write, honours the `createdBy`
// filter, and applies the move's writes where a case makes it writable. Each expected value is written by hand from the
// card format in docs/MARKDOWN-CARDS.md, GitHub's GraphQL reference (the shapes the fake answers with) and the plan's
// fixture table, never computed by the module.
//
// Price tag: recurring cost is one template and about 50 small clones, each with a linked worktree and a handful of git
// commands. The preflight cases took about 4 s a suite run, measured on Linux against a stand-in for the module under
// test; the fifteen move cases add an estimated 1 to 2 s, not yet measured. The real module's own git and parsing add to
// both. The three subprocess cases start the command and the stand-in `gh` as real processes, about ten stand-in calls
// each for two of them and six starts of the command for the third, an estimated 2 to 3 s, not yet measured.
// Removal condition: retire it with the move command or the markdown tracker.

import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitEnvironment } from './factory-sync.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { starterBoardConfig } from './init-project-files.mjs';
import { issueBody, preflight, reconcile, runMove } from './fabraik-move.mjs';

const OWNER = 'octo-owner';
const REPOSITORY = 'widgets';
const FULL_NAME = `${OWNER}/${REPOSITORY}`;
const VIEWER = 'mover';
const PROJECT = 7;
const CONFIG_PATH = 'scripts/lib/board-config.mjs';
const TEMP_PATH = `${CONFIG_PATH}.move-cards`;
const CARDS = '.agents/cards';
const CARD_2_PATH = `${CARDS}/2.md`;
const CARD_4_PATH = `${CARDS}/4.md`;
const KIND_LABEL_NAMES = ['epic', 'enhancement', 'task', 'bug', 'documentation'];

const BOARD = { owner: OWNER, ownerType: 'user', repository: REPOSITORY, project: PROJECT };
const CREATE_BOARD = { owner: OWNER, ownerType: 'user', repository: REPOSITORY, create: true };

/** @typedef {typeof BOARD | typeof CREATE_BOARD} Board */
/** @typedef {import('./fabraik-move.mjs').Admitted} Admitted */

const STARTER = starterBoardConfig({ tracker: 'markdown', owner: OWNER, ownerType: 'user', repository: REPOSITORY });
const EDITED = `${STARTER}// edited by hand\n`;
const OTHER_REPOSITORY = starterBoardConfig({ tracker: 'markdown', owner: OWNER, ownerType: 'user', repository: 'gadgets' });

// The fixture cards, in the format docs/MARKDOWN-CARDS.md defines.
const lines = (...parts) => `${parts.join('\n')}\n`;
const CARD_1 = lines('# Epic one', '', 'Status: Ready', 'Kind: epic', 'Workstream: Platform', '', 'The first epic.', '', '## Comments', '', '### 2026-01-02 owner', 'Keep it small.');
const CARD_2 = lines('# Child two', '', 'Status: Backlog', 'Kind: task', 'Workstream: Product', 'Parent: 1', 'Blocked by: 3', '', 'Refers to #3.');
const CARD_3 = lines('# Done three', '', 'Status: Done', 'Kind: bug', 'Workstream: Platform', 'Parent: 1');
const FIXTURE_CARDS = { 1: CARD_1, 2: CARD_2, 3: CARD_3 };
/** @param {string} title @param {{ parent?: number, kind?: string }} [options] */
const card = (title, { parent, kind = 'task' } = {}) => lines(`# ${title}`, '', 'Status: Backlog', `Kind: ${kind}`, 'Workstream: Product', ...(parent === undefined ? [] : [`Parent: ${parent}`]));

const marker = (number) => `Moved from markdown card ${number} (.agents/cards/${number}.md).`;

// ---- git and the fixture ------------------------------------------------------------------------------------------

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-move-')));
after(() => rmSync(scratch, { recursive: true, force: true }));

function git(cwd, ...args) {
  const run = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: gitEnvironment(),
  });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

function writeFiles(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

const cardFiles = (cards) => Object.fromEntries(Object.entries(cards).map(([number, text]) => [`${CARDS}/${number}.md`, text]));

// Published on origin/main before the worktree is cut: the given cards in place of the fixture's, or the given config.
const publishCards = (cards) => (root) => {
  rmSync(join(root, CARDS), { recursive: true, force: true });
  writeFiles(root, cardFiles(cards));
};
const publishConfig = (text) => (root) => writeFiles(root, { [CONFIG_PATH]: text });

// The template: a bare origin whose `main` holds the starter config and the three fixture cards.
const TEMPLATE = join(scratch, 'template.git');
{
  const seed = join(scratch, 'seed');
  mkdirSync(seed);
  git(seed, 'init', '-b', 'main');
  writeFiles(seed, { [CONFIG_PATH]: STARTER, ...cardFiles(FIXTURE_CARDS) });
  git(seed, 'add', '-A');
  git(seed, 'commit', '-m', 'the install and its cards');
  git(scratch, 'init', '--bare', '-b', 'main', TEMPLATE);
  git(seed, 'push', TEMPLATE, 'main');
}

let cases = 0;

// A case's own origin, root clone and linked target worktree, none shared with another case. `publish` adds one
// commit to origin/main before the worktree is cut from it.
/** @typedef {{ dir: string, origin: string, root: string, target: string }} World a case's world with a linked target */

/**
 * @overload
 * @param {{ publish?: (root: string) => void, linked?: true }} [options]
 * @returns {World}
 */
/**
 * @overload
 * @param {{ publish?: (root: string) => void, linked: false }} options
 * @returns {{ dir: string, origin: string, root: string, target: undefined }}
 */
/** @param {{ publish?: (root: string) => void, linked?: boolean }} [options] */
function world({ publish, linked = true } = {}) {
  cases += 1;
  const dir = join(scratch, `case-${cases}`);
  mkdirSync(dir);
  const origin = join(dir, 'origin.git');
  const root = join(dir, 'root');
  const target = join(dir, 'target');
  git(dir, 'clone', '--bare', TEMPLATE, origin);
  git(dir, 'clone', origin, root);
  if (publish) {
    publish(root);
    git(root, 'add', '-A');
    git(root, 'commit', '-m', 'publish');
    git(root, 'push', 'origin', 'main');
  }
  if (linked) git(root, 'worktree', 'add', '--no-track', '-b', 'cards/move', target, 'origin/main');
  return { dir, origin, root, target: linked ? target : undefined };
}

const exclude = (w, pattern) => {
  mkdirSync(join(w.root, '.git', 'info'), { recursive: true });
  appendFileSync(join(w.root, '.git', 'info', 'exclude'), `${pattern}\n`);
};

// Every file below `folder` by relative path, except git's own: its bytes, or where it points when it is a link.
function filesOf(folder, prefix = '') {
  const found = {};
  for (const entry of readdirSync(join(folder, prefix), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) found[path] = `link to ${readlinkSync(join(folder, path))}`;
    else if (entry.isDirectory()) Object.assign(found, { [`${path}/`]: '' }, filesOf(folder, path));
    else found[path] = readFileSync(join(folder, path), 'utf8');
  }
  return found;
}

const PORCELAIN = ['status', '--porcelain', '--ignored', '--untracked-files=all'];
const repositoryState = (folder) => ({
  status: git(folder, ...PORCELAIN),
  refs: git(folder, 'for-each-ref'),
  head: git(folder, 'rev-parse', 'HEAD'),
  files: filesOf(folder),
});
// The target and its root clone, whichever a case has, as one value to compare before and after.
const watched = (w) => [w.target, w.root].filter(Boolean);
const stateOf = (w) => watched(w).map(repositoryState);

// ---- the fake GitHub ----------------------------------------------------------------------------------------------
//
// The wire the move uses. Every GraphQL document starts `query <Name>` or `mutation <Name>` and its values travel as
// `-f name=value` variables, except an issue body, which travels only as `-F body=@<file>` and is read from that file
// during the call, as gh reads it; the fake rejects a call that does not match, and records the rejection in `violations`.
//   MoveViewer      no variables             { data: { viewer: { login } } }
//   MoveRepository  owner, name              { data: { repository: { id, hasIssuesEnabled } } }
//   MoveLabel       owner, name, label       { data: { repository: { label: { id, name } | null } } }, one call per kind label
//   MoveScan        owner, name, viewer      `gh api graphql --paginate --slurp`; the issues of the repository, filtered
//                                            to the viewer's own when the document says `filterBy: { createdBy: $viewer }`
//   a board read    the query init-board.mjs boardFieldsQuery writes, for the board GitHub holds
//   pr list         gh pr list --repo octo-owner/widgets --state open --json number,headRefName,files,changedFiles --limit 100
// Any `mutation` document and any `gh project` command is a write: it is recorded in `mutations` and, unless the case
// makes the fake `writable`, refused. A writable fake applies each write to its state and answers `{ data: <payload> }`.
// A write's variables are exactly these, each named after the field of GitHub's mutation input it fills:
//   MoveCreateIssue   repositoryId, title, body                 createIssue: { issue: { id, number } }; numbers run on from 41
//   MoveUpdateIssue   id, title, body                           updateIssue
//   MoveAddLabel      labelableId, labelId (one, as labelIds)   addLabelsToLabelable; a label the issue has is kept once
//   MoveAddItem       projectId, contentId                      addProjectV2ItemById: { item: { id } }; an issue already
//                                                               on the project keeps its item, as GitHub does
//   MoveSetField      projectId, itemId, fieldId, optionId      updateProjectV2ItemFieldValue (singleSelectOptionId)
//   MoveAddSubIssue   issueId, subIssueId                       addSubIssue; refused, as GitHub does, for a sub-issue
//                                                               that has another parent
//   MoveAddBlockedBy  issueId, blockingIssueId                  addBlockedBy
//   MoveCloseIssue    issueId, stateReason                      closeIssue
//   MoveReopenIssue   issueId                                   reopenIssue
//   createBoard       gh project create, the unnamed Status options mutation and gh project field-create, as
//                     init-board.mjs writes them: the project created is number 12, holding GitHub's own Title and
//                     Status fields until the options and the Workstream field are written
// A payload not given above is `{ clientMutationId: null }`. `pause` and `timeline` record the calls and the pauses in
// order; `onScan(n)` runs as the n-th MoveScan arrives, before it is answered; each of `faults` fails one matching write
// (throws, and keeps nothing), drops it (answers as if it held, and keeps nothing) or loses its reply (keeps it, and
// throws). The operation `BoardRead`, handed `{ read }`, the ordinal of the board read, fails a board read the same way.

const PULL_LIST = ['pr', 'list', '--repo', FULL_NAME, '--state', 'open', '--json', 'number,headRefName,files,changedFiles', '--limit', '100'].join(' ');
const FILTERED_BY_VIEWER = /filterBy:\s*\{\s*createdBy:\s*\$viewer\s*\}/;
const BOARD_READ = /^query \{ (user|organization)\(login:"([^"]+)"\) \{ login projectV2\(number:(\d+)\)/;
const DOCUMENT = /^(?:query|mutation) (Move[A-Za-z]+)/;
const STATUS_OPTIONS_WRITE = /^mutation \{ updateProjectV2Field\(input: \{ fieldId: "([^"]+)", singleSelectOptions: \[(.*)\] \}\)/;
const OPTION_WRITTEN = /\{ (?:id: "([^"]+)", )?name: "([^"]+)", color: [A-Z]+, description: "" \}/g;
const CREATED = 12;
const PAUSE = 'pause';
const FAILURE = 'HTTP 502: Bad Gateway (https://api.github.com/graphql)';
const sameArgs = (args, expected) => args.length === expected.length && expected.every((arg, at) => args[at] === arg);

const option = (id, name) => ({ id, name });
const PROJECT_NODE = {
  id: 'PVT_board',
  number: PROJECT,
  closed: false,
  fields: {
    totalCount: 3,
    nodes: [
      { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
      {
        id: 'PVTSSF_status',
        name: 'Status',
        dataType: 'SINGLE_SELECT',
        options: [option('S_backlog', 'Backlog'), option('S_ready', 'Ready'), option('S_progress', 'In progress'), option('S_push', 'Awaiting push'), option('S_review', 'In review'), option('S_done', 'Done')],
      },
      {
        id: 'PVTSSF_routing',
        name: 'Workstream',
        dataType: 'SINGLE_SELECT',
        options: [option('W_market', 'Go-to-market'), option('W_product', 'Product'), option('W_platform', 'Platform')],
      },
    ],
  },
};
const ON_BOARD = { id: 'PVT_board', number: PROJECT };
const ON_ANOTHER = { id: 'PVT_other', number: 8 };

// An issue the viewer (or `createdBy`) made, in the fake's own terms: label names, links, plain board items. A link (a
// parent or a blocker) is the number of an issue in this repository, whose node id is `I_<number>` as every issue here
// has, or `{ id, number }` for an issue elsewhere, whose number may also be one of this repository's.
/**
 * @typedef {{ id: string, number: number }} FakeLink
 * @typedef {{ id: string, archived: boolean, project: FakeLink, status: string | null, routing: string | null }} FakeItem
 * @typedef {{ number: number, id: string, createdBy: string, title: string, body: string, state: string, stateReason?: string | null, labels: string[], parent: number | FakeLink | null, blockedBy: (number | FakeLink)[], items: FakeItem[] }} FakeIssue
 */
/** @param {number} number @param {number} cardNumber @param {Partial<FakeIssue>} [changes] @returns {FakeIssue} */
const issue = (number, cardNumber, changes = {}) => ({
  number, id: `I_${number}`, createdBy: VIEWER, title: `Moved ${cardNumber}`, body: marker(cardNumber), state: 'OPEN', labels: [], parent: null, blockedBy: [], items: [], ...changes,
});
/** @param {Partial<FakeItem>} [changes] @returns {FakeItem} */
const item = (changes = {}) => ({ id: 'PVTI_1', archived: false, project: ON_BOARD, status: 'Ready', routing: 'Platform', ...changes });

const valueOf = (name) => (name === null ? null : { name });
const connection = (nodes) => ({ totalCount: nodes.length, nodes });

// A project as `gh project create` makes it: a Title field, and a Status field offering GitHub's own three options.
const NEW_PROJECT = {
  id: 'PVT_created',
  number: CREATED,
  closed: false,
  fields: connection([
    { id: 'PVTF_new_title', name: 'Title', dataType: 'TITLE' },
    { id: 'PVTSSF_new_status', name: 'Status', dataType: 'SINGLE_SELECT', options: [option('S_todo', 'Todo'), option('S_in_progress', 'In Progress'), option('S_done', 'Done')] },
  ]),
};

const linkNode = (link) => (typeof link === 'number' ? { id: `I_${link}`, number: link } : link);

const issueNode = (entry) => ({
  id: entry.id,
  number: entry.number,
  title: entry.title,
  body: entry.body,
  state: entry.state,
  labels: connection(entry.labels.map((name) => ({ name }))),
  parent: entry.parent === null ? null : linkNode(entry.parent),
  blockedBy: connection(entry.blockedBy.map(linkNode)),
  projectItems: connection(entry.items.map((boardItem) => ({
    id: boardItem.id,
    isArchived: boardItem.archived,
    project: boardItem.project,
    status: valueOf(boardItem.status),
    routing: valueOf(boardItem.routing),
  }))),
});

// `changes` overrides the state; `tamper` maps an operation (a Move name, 'board' or 'pr list') to a function that
// receives a copy of the faithful reply and returns the reply to send (an object, or a string sent as it is) or throws.
// `project` is the board GitHub holds (null for none), `writable` lets writes through, `onScan` and `faults` are as the
// wire above says; a fault is { operation, effect: 'fail' | 'drop' | 'lose', when(variables) }, `when` matching any by
// default.
/**
 * @typedef {{ id: string, name: string, dataType: string, options?: { id: string, name: string }[] }} FakeField
 * @typedef {{ id: string, number: number, closed: boolean, fields: { totalCount: number, nodes: FakeField[] } }} FakeProject
 * @typedef {{ operation: string, effect: string, when?: (variables: { body: string, read: number }) => boolean }} FakeFault
 * @typedef {{ viewer: string, issuesEnabled: boolean, missingLabels: string[], project: FakeProject | null, pulls: unknown[], issues: FakeIssue[], pageSize: number, tamper: Record<string, (reply: unknown) => unknown>, writable: boolean, faults: FakeFault[], onScan: (scan: number) => void }} FakeState
 */
/** @param {Partial<FakeState>} [changes] */
function fakeGithub(changes = {}) {
  /** @type {FakeState} */
  const state = {
    viewer: VIEWER, issuesEnabled: true, missingLabels: [], project: PROJECT_NODE, pulls: [], issues: [], pageSize: 100, tamper: {},
    writable: false, faults: [], onScan: () => {}, ...changes,
  };
  // The fake writes to its own copies, never to the shared fixtures they came from.
  state.project = structuredClone(state.project);
  state.issues = structuredClone(state.issues);
  const calls = [];
  const mutations = [];
  const violations = [];
  const timeline = [];
  const bodyFiles = [];
  let scans = 0;
  let boardReads = 0;

  const reply = (operation, faithful) => {
    const sent = state.tamper[operation] ? state.tamper[operation](structuredClone(faithful)) : faithful;
    return typeof sent === 'string' ? sent : JSON.stringify(sent);
  };
  const violate = (message) => {
    violations.push(message);
    throw new Error(message);
  };

  const bodyOf = (path) => {
    bodyFiles.push(path);
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      return violate(`the body file ${path} cannot be read during the call: ${/** @type {Error} */ (error).message}`);
    }
  };

  // The values of a GraphQL call by name, the document aside.
  function variablesOf(args) {
    const variables = {};
    for (let at = 0; at < args.length - 1; at += 1) {
      const flag = args[at];
      if (flag !== '-f' && flag !== '-F') continue;
      at += 1;
      const assignment = args[at];
      if (!/^\w+=/.test(assignment)) violate(`${flag} ${assignment} is not name=value`);
      const name = assignment.slice(0, assignment.indexOf('='));
      const value = assignment.slice(name.length + 1);
      if (name === 'query') continue;
      if (flag === '-f' && name !== 'body') variables[name] = value;
      else if (flag === '-F' && name === 'body' && value.startsWith('@')) variables.body = bodyOf(value.slice(1));
      else violate(`${flag} ${assignment}: an issue body travels only as -F body=@<file>, and every other value as -f`);
    }
    return variables;
  }

  const issueWithId = (id) => state.issues.find((entry) => entry.id === id) ?? violate(`no issue has the node id ${id}`);
  const onBoard = (projectId) => {
    if (projectId !== state.project?.id) violate(`${projectId} is not the id of the board, ${state.project?.id}`);
  };
  const done = (payload) => ({ [payload]: { clientMutationId: null } });

  // Each write: the variables it takes, and what it does to the state, returning its payload.
  const writes = {
    MoveCreateIssue: [['repositoryId', 'title', 'body'], ({ repositoryId, title, body }) => {
      if (repositoryId !== 'R_widgets') violate(`MoveCreateIssue names the repository ${repositoryId}`);
      const number = Math.max(40, ...state.issues.map((entry) => entry.number)) + 1;
      state.issues.push({
        number, id: `I_${number}`, createdBy: state.viewer, title, body, state: 'OPEN', stateReason: null, labels: [], parent: null, blockedBy: [], items: [],
      });
      return { createIssue: { issue: { id: `I_${number}`, number } } };
    }],
    MoveUpdateIssue: [['id', 'title', 'body'], ({ id, title, body }) => {
      Object.assign(issueWithId(id), { title, body });
      return done('updateIssue');
    }],
    MoveAddLabel: [['labelableId', 'labelId'], ({ labelableId, labelId }) => {
      const name = labelId.replace(/^LA_/, '');
      if (labelId === name || !KIND_LABEL_NAMES.includes(name) || state.missingLabels.includes(name)) violate(`${labelId} is not the id of a kind label the repository has`);
      const labelled = issueWithId(labelableId);
      if (!labelled.labels.includes(name)) labelled.labels.push(name);
      return done('addLabelsToLabelable');
    }],
    MoveAddItem: [['projectId', 'contentId'], ({ projectId, contentId }) => {
      onBoard(projectId);
      const content = issueWithId(contentId);
      let added = content.items.find((boardItem) => boardItem.project.id === projectId);
      if (added === undefined) {
        added = { id: `PVTI_${content.number}`, archived: false, project: { id: /** @type {FakeProject} */ (state.project).id, number: /** @type {FakeProject} */ (state.project).number }, status: null, routing: null };
        content.items.push(added);
      }
      return { addProjectV2ItemById: { item: { id: added.id } } };
    }],
    MoveSetField: [['projectId', 'itemId', 'fieldId', 'optionId'], ({ projectId, itemId, fieldId, optionId }) => {
      onBoard(projectId);
      const boardItem = state.issues.flatMap((entry) => entry.items).find((found) => found.id === itemId && found.project.id === projectId)
        ?? violate(`no item ${itemId} is on the board`);
      const field = /** @type {FakeProject} */ (state.project).fields.nodes.find((node) => node.id === fieldId) ?? violate(`the board has no field ${fieldId}`);
      const chosen = field.options?.find((choice) => choice.id === optionId) ?? violate(`the ${field.name} field has no option ${optionId}`);
      if (field.name === 'Status') boardItem.status = chosen.name;
      else if (field.name === 'Workstream') boardItem.routing = chosen.name;
      else violate(`the move sets the ${field.name} field`);
      return done('updateProjectV2ItemFieldValue');
    }],
    MoveAddSubIssue: [['issueId', 'subIssueId'], ({ issueId, subIssueId }) => {
      const parent = issueWithId(issueId);
      const child = issueWithId(subIssueId);
      if (child.parent !== null && child.parent !== parent.number) throw new Error(`GraphQL: #${child.number} already has a parent, #${child.parent} (addSubIssue)`);
      child.parent = parent.number;
      return done('addSubIssue');
    }],
    MoveAddBlockedBy: [['issueId', 'blockingIssueId'], ({ issueId, blockingIssueId }) => {
      const blocked = issueWithId(issueId);
      const blocking = issueWithId(blockingIssueId);
      if (!blocked.blockedBy.includes(blocking.number)) blocked.blockedBy.push(blocking.number);
      return done('addBlockedBy');
    }],
    MoveCloseIssue: [['issueId', 'stateReason'], ({ issueId, stateReason }) => {
      Object.assign(issueWithId(issueId), { state: 'CLOSED', stateReason });
      return done('closeIssue');
    }],
    MoveReopenIssue: [['issueId'], ({ issueId }) => {
      Object.assign(issueWithId(issueId), { state: 'OPEN', stateReason: 'REOPENED' });
      return done('reopenIssue');
    }],
  };

  const takeFault = (operation, variables) => {
    const at = state.faults.findIndex((fault) => fault.operation === operation && (fault.when === undefined || fault.when(variables)));
    return at === -1 ? undefined : state.faults.splice(at, 1)[0].effect;
  };

  // createBoard's Status options: an option named with an identity keeps it, any other is new.
  function setStatusOptions(document) {
    const [, fieldId, written] = /** @type {RegExpExecArray} */ (STATUS_OPTIONS_WRITE.exec(document));
    const field = state.project?.fields.nodes.find((node) => node.id === fieldId && node.name === 'Status') ?? violate(`${fieldId} is not the board's Status field`);
    field.options = [...written.matchAll(OPTION_WRITTEN)].map(([, id, name], at) => {
      if (id !== undefined && !/** @type {{ id: string, name: string }[]} */ (field.options).some((kept) => kept.id === id)) violate(`the Status options keep ${id}, which the field does not offer`);
      return option(id ?? `S_new_${at}`, name);
    });
    return JSON.stringify({ data: { updateProjectV2Field: { projectV2Field: { id: fieldId } } } });
  }

  function write(args, document) {
    mutations.push(args);
    if (!state.writable) throw new Error('this fake accepts no write');
    if (STATUS_OPTIONS_WRITE.test(document)) return setStatusOptions(document);
    const operation = /** @type {string} */ (DOCUMENT.exec(document)?.[1]);
    if (!Object.hasOwn(writes, operation)) violate(`unexpected write: ${document}`);
    const [names, apply] = writes[operation];
    const variables = variablesOf(args);
    const sent = Object.keys(variables).sort();
    if (sent.join() !== [...names].sort().join()) violate(`${operation} sends the variables ${sent.join(', ')}, not ${names.join(', ')}`);
    const effect = takeFault(operation, variables);
    if (effect === 'fail') throw new Error(FAILURE);
    const kept = structuredClone(state.issues);
    const payload = apply(variables);
    if (effect === 'drop') state.issues = kept;
    if (effect === 'lose') throw new Error(FAILURE);
    return JSON.stringify({ data: payload });
  }

  // createBoard's two gh project commands.
  function projectCommand(args) {
    mutations.push(args);
    if (!state.writable) throw new Error('this fake accepts no write');
    if (sameArgs(args, ['project', 'create', '--owner', OWNER, '--title', args[5], '--format', 'json'])) {
      state.project = structuredClone(NEW_PROJECT);
      return JSON.stringify({ number: CREATED, url: `https://github.com/users/${OWNER}/projects/${CREATED}`, id: NEW_PROJECT.id, title: args[5] });
    }
    const fieldCreate = ['project', 'field-create', String(state.project?.number), '--owner', OWNER, '--name', args[6], '--data-type', 'SINGLE_SELECT', '--single-select-options', args[10]];
    if (sameArgs(args, fieldCreate)) {
      const { fields } = /** @type {FakeProject} */ (state.project);
      fields.nodes.push({ id: `PVTSSF_new_${args[6]}`, name: args[6], dataType: 'SINGLE_SELECT', options: args[10].split(',').map((name, at) => option(`W_new_${at}`, name)) });
      fields.totalCount = fields.nodes.length;
      return '';
    }
    return violate(`unexpected gh call: ${args.join(' ')}`);
  }

  function exec(...given) {
    if (given.length !== 1) violate('exec was handed more than the argument list');
    const [args] = given;
    calls.push(args);
    timeline.push(args);
    if (args[0] === 'project') return projectCommand(args);
    if (args.join(' ') === PULL_LIST) return reply('pr list', state.pulls);
    if (args[0] !== 'api' || args[1] !== 'graphql') violate(`unexpected gh call: ${args.join(' ')}`);
    const document = args.find((arg) => arg.startsWith('query='))?.slice('query='.length) ?? '';
    if (document.startsWith('mutation')) return write(args, document);
    const variables = variablesOf(args);
    const read = BOARD_READ.exec(document);
    if (read) {
      boardReads += 1;
      if (takeFault('BoardRead', { read: boardReads }) === 'fail') throw new Error(FAILURE);
      if (read[1] !== 'user' || read[2] !== OWNER || Number(read[3]) !== state.project?.number) violate(`the board read asks for ${read[0]}`);
      return reply('board', { data: { user: { login: OWNER, projectV2: state.project } } });
    }
    const operation = DOCUMENT.exec(document)?.[1];
    const repositoryVariables = variables.owner === OWNER && variables.name === REPOSITORY;
    if (operation === 'MoveViewer') return reply(operation, { data: { viewer: { login: state.viewer } } });
    if (operation === 'MoveRepository' && repositoryVariables) {
      return reply(operation, { data: { repository: { id: 'R_widgets', hasIssuesEnabled: state.issuesEnabled } } });
    }
    if (operation === 'MoveLabel' && repositoryVariables && KIND_LABEL_NAMES.includes(variables.label)) {
      const label = state.missingLabels.includes(variables.label) ? null : { id: `LA_${variables.label}`, name: variables.label };
      return reply(operation, { data: { repository: { label } } });
    }
    if (operation === 'MoveScan' && repositoryVariables && args.includes('--paginate') && args.includes('--slurp')) {
      scans += 1;
      state.onScan(scans);
      const filtered = FILTERED_BY_VIEWER.test(document);
      if (filtered && variables.viewer === undefined) violate('MoveScan filters by $viewer but sends no viewer variable');
      const nodes = state.issues.filter((entry) => !filtered || entry.createdBy === variables.viewer).map(issueNode);
      const pages = [];
      for (let at = 0; at < Math.max(nodes.length, 1); at += state.pageSize) pages.push(nodes.slice(at, at + state.pageSize));
      return reply(operation, pages.map((page, index) => ({
        data: { repository: { issues: { totalCount: nodes.length, pageInfo: { hasNextPage: index < pages.length - 1, endCursor: `cursor-${index}` }, nodes: page } } },
      })));
    }
    return violate(`unexpected gh call: ${args.join(' ')}`);
  }

  const pause = () => {
    timeline.push(PAUSE);
  };

  return { exec, pause, state, calls, mutations, violations, timeline, bodyFiles };
}

// ---- running and judging a preflight ------------------------------------------------------------------------------

// Runs preflight against a world and a fake, and holds the two things every case owes: no write reached GitHub (or
// anywhere), and the repository, its root clone included, is as it was before the call.
/**
 * @overload
 * @param {World} w
 * @param {ReturnType<typeof fakeGithub>} github
 * @param {{ board?: Board, target?: string }} [options]
 */
/**
 * @overload
 * @param {Omit<World, 'target'> & { target?: string }} w a world with no linked target, so the options name one
 * @param {ReturnType<typeof fakeGithub>} github
 * @param {{ board?: Board, target: string }} options
 */
/** @param {World} w @param {ReturnType<typeof fakeGithub>} github @param {{ board?: Board, target?: string }} [options] */
function attempt(w, github, { board = BOARD, target = w.target } = {}) {
  const before = stateOf(w);
  const result = preflight({ target, board, exec: github.exec });
  assert.deepEqual(github.violations, [], 'the fake GitHub saw a call outside its contract');
  assert.deepEqual(github.mutations, [], 'a write reached GitHub');
  assert.deepEqual(stateOf(w), before, 'the repository changed');
  return result;
}

const holds = (message, fragments) => fragments.every((fragment) => message.includes(fragment));
const shown = (result) => result.refusals.map((message) => `  - ${message}`).join('\n');

// The result is a refusal: no admission, and one refusal for each list of fragments, each message holding its fragments.
function assertRefusals(label, result, ...expected) {
  assert.deepEqual(Object.keys(result), ['refusals'], `${label}: a refusal admits nothing`);
  assert.equal(result.refusals.length, expected.length, `${label}: refusals were\n${shown(result)}`);
  for (const fragments of expected) {
    assert.ok(result.refusals.some((message) => holds(message, fragments)), `${label}: no refusal holds ${JSON.stringify(fragments)}; refusals were\n${shown(result)}`);
  }
}

// The result is a refusal, among others if the check reports more than one message for one cause.
function assertRefusedAmong(label, result, fragments) {
  assert.deepEqual(Object.keys(result), ['refusals'], `${label}: a refusal admits nothing`);
  assert.ok(result.refusals.some((message) => holds(message, fragments)), `${label}: no refusal holds ${JSON.stringify(fragments)}; refusals were\n${shown(result)}`);
}

// ---- P1 -----------------------------------------------------------------------------------------------------------

const rewriteCard2AndCommit = (w) => {
  appendFileSync(join(w.target, CARD_2_PATH), 'More.\n');
  git(w.target, 'commit', '-a', '-m', 'edit card 2');
};
const pulls = (count) => Array.from({ length: count }, (_, at) => ({ number: at + 1, headRefName: `feature/${at}`, files: [{ path: 'README.md' }], changedFiles: 1 }));

// Another clone pushes a commit to origin's main, which the target's origin/main then lags.
const advanceOrigin = (w) => {
  const other = join(w.dir, 'other');
  git(w.dir, 'clone', w.origin, other);
  writeFiles(other, { 'NOTES.md': 'newer\n' });
  git(other, 'add', '-A');
  git(other, 'commit', '-m', 'move origin/main on');
  git(other, 'push', 'origin', 'main');
};


/** @type {[string, { publish?: (root: string) => void }, (w: World) => void, Partial<FakeState>, string[][] | { among: string[] }][]} */
const NOT_READY = [
  ['a card file with uncommitted changes', {}, (w) => appendFileSync(join(w.target, CARD_2_PATH), 'More.\n'), {}, [[`${CARD_2_PATH} is not clean`]]],
  ['an untracked card file', {}, (w) => writeFiles(w.target, { [CARD_4_PATH]: card('Four') }), {}, [[`${CARD_4_PATH} is not clean`]]],
  ['an ignored card file', {}, (w) => {
    exclude(w, CARD_4_PATH);
    writeFiles(w.target, { [CARD_4_PATH]: card('Four') });
  }, {}, [[`${CARD_4_PATH} is not clean`]]],
  ['a config with uncommitted changes that still equals the starter', { publish: publishConfig(EDITED) }, (w) => writeFiles(w.target, { [CONFIG_PATH]: STARTER }), {}, [[`${CONFIG_PATH} is not clean`]]],
  ['an untracked temporary config file', {}, (w) => writeFiles(w.target, { [TEMP_PATH]: 'occupied' }), {}, [[`${TEMP_PATH} is not clean`]]],
  ['an ignored temporary config file', {}, (w) => {
    exclude(w, 'board-config.mjs.move-cards');
    writeFiles(w.target, { [TEMP_PATH]: 'occupied' });
  }, {}, [[`${TEMP_PATH} is not clean`]]],
  ['a card file that differs between origin/main and HEAD', {}, rewriteCard2AndCommit, {}, [[`${CARD_2_PATH} differs between origin/main and HEAD`]]],
  ['a config that differs between origin/main and HEAD', { publish: publishConfig(EDITED) }, (w) => {
    writeFiles(w.target, { [CONFIG_PATH]: STARTER });
    git(w.target, 'commit', '-a', '-m', 'restore the starter');
  }, {}, [[`${CONFIG_PATH} differs between origin/main and HEAD`]]],
  ['an origin/main this clone does not hold', {}, (w) => git(w.target, 'update-ref', '-d', 'refs/remotes/origin/main'), {}, { among: ['origin/main is missing'] }],
  ['an origin/main behind origin', {}, advanceOrigin, {}, [['origin/main is stale', 'git fetch origin main']]],
  ['a local job branch', {}, (w) => git(w.target, 'branch', 'job/2'), {}, [['job/2', 'Releasing a claim']]],
  ['a job branch on origin', {}, (w) => git(w.target, 'push', 'origin', 'HEAD:refs/heads/job/3'), {}, [['job/3', 'Releasing a claim']]],
  ['a detached HEAD', {}, (w) => git(w.target, 'checkout', '--detach'), {}, [['HEAD is detached']]],
  ['HEAD on main', {}, (w) => {
    git(w.root, 'checkout', '--detach');
    git(w.target, 'checkout', 'main');
  }, {}, [['HEAD is on main']]],
  ['an open pull request that changes a card', {}, () => {}, {
    pulls: [{ number: 12, headRefName: 'docs/cards', files: [{ path: CARD_2_PATH }], changedFiles: 1 }],
  }, [['pull request #12', CARD_2_PATH]]],
  ['a hundred open pull requests, which may be only the first page', {}, () => {}, { pulls: pulls(100) }, [['100 open pull requests']]],
  ['a pull request whose changed files are not all listed', {}, () => {}, {
    pulls: [{ number: 14, headRefName: 'big', files: [{ path: 'README.md' }], changedFiles: 3 }],
  }, [['pull request #14', '3 changed files']]],
];

test('move-cards preflight refuses a repository whose cards are not ready to move, and writes nothing', () => {
  for (const [label, options, prepare, githubState, expected] of NOT_READY) {
    const w = world(options);
    prepare(w);
    const result = attempt(w, fakeGithub(githubState));
    if (Array.isArray(expected)) assertRefusals(label, result, ...expected);
    else assertRefusedAmong(label, result, expected.among);
  }

  // Every repository refusal is collected, not only the first.
  const w = world();
  appendFileSync(join(w.target, CARD_2_PATH), 'More.\n');
  git(w.target, 'branch', 'job/2');
  git(w.target, 'checkout', '--detach');
  assertRefusals('three causes at once', attempt(w, fakeGithub()), [`${CARD_2_PATH} is not clean`], ['job/2', 'Releasing a claim'], ['HEAD is detached']);

  // A folder inside the work tree is not its top folder.
  const nested = world();
  assertRefusals('a folder below the top', attempt(nested, fakeGithub(), { target: join(nested.target, 'scripts') }), ['is not the top folder of a git work tree']);

  // The ordinary clone is the integration checkout, which nothing is written to, though it is on a branch and clean.
  const integration = world({ linked: false });
  git(integration.root, 'checkout', '-b', 'cards/move');
  assertRefusals('the integration checkout', attempt(integration, fakeGithub(), { target: integration.root }), ['integration checkout']);

  // Isolation: the cases above wrote to their own origins, and the template they were cloned from is as it was built.
  assert.equal(git(TEMPLATE, 'for-each-ref', '--format=%(refname)'), 'refs/heads/main\n');
});

// ---- P2 -----------------------------------------------------------------------------------------------------------

const cardsWithChildren = (children) => ({
  1: card('Epic', { kind: 'epic' }),
  ...Object.fromEntries(Array.from({ length: children }, (_, at) => [at + 2, card(`Child ${at + 2}`, { parent: 1 })])),
});
const chainOf = (length) => Object.fromEntries(Array.from({ length }, (_, at) => [at + 1, card(`Link ${at + 1}`, at === 0 ? {} : { parent: at })]));
const movedIssue = (changes) => [issue(41, 1, changes)];
const DUPLICATE_MARKERS = { issues: [issue(41, 1), issue(44, 1)] };
// Card 2's issue has a parent numbered 41, as card 1's issue is, but that parent is another issue: GitHub links a
// sub-issue to a parent in another repository, which numbers its issues on its own.
const ELSEWHERE_41 = { id: 'I_elsewhere_41', number: 41 };
// The same holds for a blocker: card 2's issue is blocked by an issue numbered 43, as card 3's issue is, but another issue.
const ELSEWHERE_43 = { id: 'I_elsewhere_43', number: 43 };

/** @type {[string, Partial<FakeState>, Board, string[][]][]} */
const GITHUB_SIDE = [
  ['issues disabled', { issuesEnabled: false }, BOARD, [[`issues are disabled for ${FULL_NAME}`]]],
  ['a missing kind label, named with the command that makes it', { missingLabels: ['task'] }, BOARD, [[`gh label create task --repo ${FULL_NAME}`]]],
  ['issues disabled and a kind label missing, both reported', { issuesEnabled: false, missingLabels: ['bug'] }, BOARD, [[`issues are disabled for ${FULL_NAME}`], [`gh label create bug --repo ${FULL_NAME}`]]],
  ['a board the shared check does not accept', { project: { ...PROJECT_NODE, closed: true } }, BOARD, [['is closed']]],
  ['a marker for a card that no longer exists', { issues: [issue(50, 9)] }, BOARD, [['#50', 'card 9', 'no card file']]],
  ['two issues with the same marker', DUPLICATE_MARKERS, BOARD, [['#41 and #44', 'card 1', 'delete all but one, or remove the first line from the others']]],
  ['create mode while moved issues exist, naming their projects', {
    issues: [issue(41, 1, { items: [item()] }), issue(42, 2, { items: [item({ id: 'PVTI_2', project: ON_ANOTHER })] })],
  }, CREATE_BOARD, [['create', 'project 7', 'project 8']]],
  ['a moved issue on another project', { issues: movedIssue({ items: [item({ project: ON_ANOTHER })] }) }, BOARD, [['#41', 'project 8']]],
  ['a parent the card does not name', { issues: movedIssue({ parent: 99 }) }, BOARD, [['#41', 'parent #99']]],
  ['a parent with the number of the issue the card names, which is another issue', {
    issues: [issue(41, 1), issue(42, 2, { parent: ELSEWHERE_41 })],
  }, BOARD, [['#42', 'parent #41', ELSEWHERE_41.id]]],
  ['a blocker the card does not name', { issues: movedIssue({ blockedBy: [99] }) }, BOARD, [['#41', 'blocked by #99']]],
  ['a blocker with the number of the issue the card names, which is another issue', {
    issues: [issue(43, 3), issue(42, 2, { blockedBy: [ELSEWHERE_43] })],
  }, BOARD, [['#42', 'blocked by #43', ELSEWHERE_43.id]]],
  ['a kind label the card does not name', { issues: movedIssue({ labels: ['bug'] }) }, BOARD, [['#41', 'kind label bug']]],
  ['an archived board item', { issues: movedIssue({ items: [item({ archived: true })] }) }, BOARD, [['#41', 'archived']]],
];

test('move-cards preflight refuses a GitHub side it cannot move onto, and writes nothing', () => {
  const w = world();
  for (const [label, githubState, board, expected] of GITHUB_SIDE) {
    assertRefusals(label, attempt(w, fakeGithub(githubState), { board }), ...expected);
  }
  // A closed issue still carries its marker and is scanned again, so closing a duplicate would not settle it.
  const duplicates = attempt(w, fakeGithub(DUPLICATE_MARKERS)).refusals;
  assert.ok(duplicates.every((message) => !message.includes('close')), `the duplicate advice never says to close; refusals were\n${duplicates.join('\n')}`);

  // GitHub nests sub-issues eight levels deep and holds a hundred children for one parent: the limits are admitted,
  // one past them is refused. The graph is judged from the cards alone, so a healthy GitHub answers each case.
  const graphs = [
    ['a parent cycle', { 1: card('One', { parent: 2 }), 2: card('Two', { parent: 1 }) }, ['parent cycle']],
    ['a card with a hundred and one children', cardsWithChildren(101), ['card 1 has 101 children']],
    ['a chain of nine cards', chainOf(9), ['chain of 9 cards']],
  ];
  for (const [label, cards, fragments] of graphs) {
    assertRefusedAmong(label, attempt(world({ publish: publishCards(cards) }), fakeGithub()), fragments);
  }
  for (const [label, cards] of /** @type {[string, Record<number, string>][]} */ ([['a card with a hundred children', cardsWithChildren(100)], ['a chain of eight cards', chainOf(8)]])) {
    const result = attempt(world({ publish: publishCards(cards) }), fakeGithub());
    assert.deepEqual(result.refusals, [], label);
    assert.notEqual(result.admitted, undefined, label);
  }
});

// ---- P3 -----------------------------------------------------------------------------------------------------------

const onFirstIssue = (change) => (pages) => {
  change(pages[0].data.repository.issues.nodes[0], pages[0].data.repository.issues);
  return pages;
};

const FAILING_READS = ['MoveViewer', 'MoveRepository', 'MoveLabel', 'MoveScan', 'board', 'pr list'];
const MALFORMED_REPLIES = [
  ['MoveViewer', () => ({ data: { viewer: {} } })],
  ['MoveViewer', () => 'not json'],
  ['MoveRepository', () => ({ data: { repository: { id: 'R_widgets', hasIssuesEnabled: 'yes' } } })],
  ['MoveRepository', () => ({ data: { repository: null } })],
  ['MoveLabel', () => ({ data: { repository: { label: { name: 'task' } } } })],
  ['MoveScan', () => ({ data: {} })],
  ['MoveScan', onFirstIssue((node) => { node.number = '41'; })],
  ['MoveScan', onFirstIssue((node) => { node.state = 'WEIRD'; })],
  ['MoveScan', onFirstIssue((node) => { node.labels = null; })],
  ['MoveScan', onFirstIssue((node) => { delete node.projectItems.nodes; })],
  ['pr list', () => ({})],
  ['pr list', () => [{ number: 5 }]],
];
const TRUNCATED_CONNECTIONS = [
  ['the issues', onFirstIssue((node, issues) => { issues.totalCount = issues.nodes.length + 1; })],
  ['the labels of an issue', onFirstIssue((node) => { node.labels.totalCount = node.labels.nodes.length + 1; })],
  ['the blockers of an issue', onFirstIssue((node) => { node.blockedBy.totalCount = node.blockedBy.nodes.length + 1; })],
  ['the board items of an issue', onFirstIssue((node) => { node.projectItems.totalCount = node.projectItems.nodes.length + 1; })],
];
const SEEDED = () => ({ issues: [issue(41, 1, { labels: ['epic'], items: [item()] })] });

function withTamper(operation, tamper) {
  return fakeGithub({ ...SEEDED(), tamper: { [operation]: tamper } });
}

test('move-cards preflight refuses a corrupt card, a board configuration it did not write or cannot contain, and a malformed or truncated GitHub reply', (t) => {
  // Each of these stops the check at once: the dirty config or the job branch beside them is not collected.
  const unreadable = world({ publish: publishCards({ 1: CARD_1, 2: CARD_2.replace('Kind: task', 'Kind: chore'), 3: CARD_3 }) });
  git(unreadable.target, 'branch', 'job/9');
  assertRefusals('a card with an unknown kind', attempt(unreadable, fakeGithub()), [`${CARD_2_PATH}:4: Kind must be one of`]);

  const stray = world({ publish: (root) => writeFiles(root, { [`${CARDS}/notes.txt`]: 'not a card\n' }) });
  assertRefusals('a stray file among the cards', attempt(stray, fakeGithub()), [`${CARDS}/notes.txt`, 'only regular files named <N>.md']);

  const edited = world();
  writeFiles(edited.target, { [CONFIG_PATH]: EDITED });
  const another = world();
  writeFiles(another.target, { [CONFIG_PATH]: OTHER_REPOSITORY });
  for (const [label, w] of /** @type {[string, World][]} */ ([['an edited config', edited], ['the config of another repository', another]])) {
    assertRefusals(label, attempt(w, fakeGithub()), [CONFIG_PATH, 'edited', 'another release', 'installed at']);
  }

  const folder = world();
  rmSync(join(folder.target, CONFIG_PATH));
  mkdirSync(join(folder.target, CONFIG_PATH));
  assertRefusals('a folder where the config belongs', attempt(folder, fakeGithub()), [CONFIG_PATH, 'a directory']);

  // The folder that holds the config is a link to a folder outside the repository, which holds the starter config.
  const linked = world();
  const outside = join(linked.dir, 'outside');
  mkdirSync(outside);
  writeFiles(outside, { 'board-config.mjs': STARTER });
  rmSync(join(linked.target, 'scripts', 'lib'), { recursive: true });
  symlinkSync(outside, join(linked.target, 'scripts', 'lib'), 'junction');
  const outsideBefore = filesOf(outside);
  assertRefusals('scripts/lib as a junction', attempt(linked, fakeGithub()), [CONFIG_PATH, 'is a symlink']);
  assert.deepEqual(filesOf(outside), outsideBefore, 'the folder outside the repository is byte-unchanged');

  // The config itself is a link to a copy of the starter outside the repository. Windows makes a link to a file only
  // for an account allowed to create symbolic links, so the case is left out only where Windows refuses the link.
  const fileLink = world();
  const copy = join(fileLink.dir, 'board-config.mjs');
  writeFileSync(copy, STARTER);
  rmSync(join(fileLink.target, CONFIG_PATH));
  let linkMade = false;
  try {
    symlinkSync(copy, join(fileLink.target, CONFIG_PATH));
    linkMade = true;
  } catch (error) {
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.diagnostic('the config-as-link case is left out: this Windows account may not create symbolic links (EPERM)');
  }
  if (linkMade) {
    assertRefusals('the config as a link', attempt(fileLink, fakeGithub()), [CONFIG_PATH, 'not a regular file']);
    assert.equal(readFileSync(copy, 'utf8'), STARTER, 'the file the link points to is byte-unchanged');
  }

  // A read that fails, a reply that is not the shape asked for and a reply that stops short are each refused.
  const w = world();
  for (const operation of FAILING_READS) {
    const github = withTamper(operation, () => { throw new Error('boom'); });
    assertRefusedAmong(`${operation} fails`, attempt(w, github), operation === 'board' ? ['boom'] : [operation, 'boom']);
  }
  for (const [operation, tamper] of MALFORMED_REPLIES) {
    assertRefusedAmong(`${operation} answers a malformed reply`, attempt(w, withTamper(operation, tamper)), [operation, 'malformed']);
  }
  for (const [label, tamper] of TRUNCATED_CONNECTIONS) {
    assertRefusedAmong(`${label} are truncated`, attempt(w, withTamper('MoveScan', tamper)), ['MoveScan', 'truncated']);
  }

  const offline = world();
  git(offline.target, 'remote', 'set-url', 'origin', join(offline.dir, 'nowhere.git'));
  assertRefusedAmong('origin cannot be read', attempt(offline, fakeGithub()), ['ls-remote']);
});

// ---- P4 -----------------------------------------------------------------------------------------------------------

test('move-cards preflight never admits an issue another account wrote with the move\'s marker line', () => {
  const github = fakeGithub({
    issues: [
      issue(41, 1, { title: 'Epic one' }),
      // Adopting either would be a conflict: a second issue for card 1, and a card that has no file, on another project.
      issue(44, 1, { createdBy: 'someone-else', title: 'Planted' }),
      issue(45, 9, { createdBy: 'someone-else', items: [item({ id: 'PVTI_45', project: ON_ANOTHER })] }),
    ],
  });
  const result = attempt(world(), github);

  assert.deepEqual(result.refusals, []);
  assert.deepEqual(Object.keys(/** @type {Admitted} */ (result.admitted).observed), ['1']);
  assert.equal(/** @type {Admitted} */ (result.admitted).observed[1].number, 41);
  assert.equal(/** @type {Admitted} */ (result.admitted).observed[1].title, 'Epic one');
  const scans = github.calls.filter((args) => args.some((arg) => arg.startsWith('query=query MoveScan')));
  assert.equal(scans.length, 1);
  assert.ok(scans[0].includes(`viewer=${VIEWER}`), 'the scan names the account whose issues it asks for');
});

// ---- P5 -----------------------------------------------------------------------------------------------------------

// The fixture cards as readCards gives them, by number.
const parsedCards = () => new Map([
  [1, { number: 1, title: 'Epic one', status: 'Ready', kind: 'epic', routing: 'Platform', parent: null, blockedBy: [], body: 'The first epic.', comments: [{ heading: '2026-01-02 owner', text: 'Keep it small.' }], fieldLines: {} }],
  [2, { number: 2, title: 'Child two', status: 'Backlog', kind: 'task', routing: 'Product', parent: 1, blockedBy: [3], body: 'Refers to #3.', comments: [], fieldLines: { Parent: 6, 'Blocked by': 7 } }],
  [3, { number: 3, title: 'Done three', status: 'Done', kind: 'bug', routing: 'Platform', parent: 1, blockedBy: [], body: '', comments: [], fieldLines: { Parent: 6 } }],
]);

// The admitted value, written out in full.
//   snapshot  what the switch compares again before it replaces the config:
//             cards   card file name to its bytes, for every file in the card folder
//             config  the config's bytes
//             head    { object, branch }: the commit HEAD is at and the branch it is on
//             status  git status --porcelain --ignored --untracked-files=all over the card folder, the config and its
//                     temporary file ('' when all are clean)
//             jobs    { local, origin }: the sorted names of the job/<N> branches each side holds
//             main    the commit origin's main is at
//   cards     the parsed cards by number, as readCards gives them
//   viewer, repositoryId, labelIds (label name to id), project (the board's project node, null when it is to be created)
//   observed  what the scan found, by card number, for each issue the viewer made with a marker line: its issue number and
//             node id, title, body, state, label names, parent and blockers as issue numbers, and its item on the board
//             as { id, status, routing } (null when it is on none). An issue with no marker is not observed.
test('move-cards preflight admits a ready repository with the snapshot, cards and GitHub state the move needs', () => {
  const w = world();
  const github = fakeGithub({
    pageSize: 2,
    pulls: [{ number: 5, headRefName: 'docs/readme', files: [{ path: 'README.md' }], changedFiles: 1 }],
    issues: [
      issue(41, 1, { title: 'Old title', body: `${marker(1)}\n\nOld text.`, state: 'CLOSED', labels: ['epic', 'help wanted'], items: [item({ id: 'PVTI_41' })] }),
      issue(42, 2, { title: 'Child two', labels: ['task'], parent: 41 }),
      issue(99, 0, { title: 'Unrelated', body: 'Nothing to do with the move.' }),
      issue(98, 3, { createdBy: 'someone-else' }),
    ],
  });

  const result = attempt(w, github);

  const expected = {
    snapshot: {
      cards: { '1.md': CARD_1, '2.md': CARD_2, '3.md': CARD_3 },
      config: STARTER,
      head: { object: git(w.target, 'rev-parse', 'HEAD').trim(), branch: 'cards/move' },
      status: '',
      jobs: { local: [], origin: [] },
      main: git(w.origin, 'rev-parse', 'refs/heads/main').trim(),
    },
    cards: parsedCards(),
    viewer: VIEWER,
    repositoryId: 'R_widgets',
    labelIds: { epic: 'LA_epic', enhancement: 'LA_enhancement', task: 'LA_task', bug: 'LA_bug', documentation: 'LA_documentation' },
    project: PROJECT_NODE,
    observed: {
      1: { number: 41, id: 'I_41', title: 'Old title', body: `${marker(1)}\n\nOld text.`, state: 'CLOSED', labels: ['epic', 'help wanted'], parent: null, blockedBy: [], item: { id: 'PVTI_41', status: 'Ready', routing: 'Platform' } },
      2: { number: 42, id: 'I_42', title: 'Child two', body: marker(2), state: 'OPEN', labels: ['task'], parent: 41, blockedBy: [], item: null },
    },
  };
  assert.deepEqual(result, { refusals: [], admitted: expected });

  // The repository is exactly the fixture: the config and every card byte-equal it, and git has nothing to say.
  assert.deepEqual(filesOf(w.target), { 'scripts/': '', 'scripts/lib/': '', [CONFIG_PATH]: STARTER, '.agents/': '', [`${CARDS}/`]: '', ...cardFiles(FIXTURE_CARDS) });
  assert.equal(git(w.target, ...PORCELAIN), '');

  // A board to be created has no project to read and, with no moved issues on GitHub, nothing to adopt.
  const creating = fakeGithub();
  const created = attempt(world(), creating, { board: CREATE_BOARD });
  assert.deepEqual(/** @type {Admitted} */ (created.admitted).project, null);
  assert.deepEqual(/** @type {Admitted} */ (created.admitted).observed, {});
  assert.deepEqual(created.refusals, []);
  assert.ok(creating.calls.every((args) => !args.join(' ').includes('projectV2(number')), 'no board is read');

  // A branch named backup/refs/heads/main is listed for refs/heads/main too, and first; origin's main is the line whose
  // ref is exactly refs/heads/main.
  const lookalike = world({ publish: (root) => writeFiles(root, { 'NOTES.md': 'newer\n' }) });
  git(lookalike.root, 'push', 'origin', 'main~1:refs/heads/backup/refs/heads/main');
  const originMain = git(lookalike.origin, 'rev-parse', 'refs/heads/main').trim();
  assert.notEqual(git(lookalike.root, 'rev-parse', 'main~1').trim(), originMain, 'the backup branch is at an older commit than main');
  const beside = attempt(lookalike, fakeGithub());
  assert.deepEqual(beside.refusals, []);
  assert.equal(/** @type {Admitted} */ (beside.admitted).snapshot.main, originMain);
});

// ---- the move -----------------------------------------------------------------------------------------------------

// Each fixture card's issue body: the marker line, the card's body, then its comments, parts joined by blank lines.
const BODY_1 = 'Moved from markdown card 1 (.agents/cards/1.md).\n\nThe first epic.\n\n## Comments\n\n### 2026-01-02 owner\nKeep it small.';
const BODY_2 = 'Moved from markdown card 2 (.agents/cards/2.md).\n\nRefers to #3.';
const BODY_3 = 'Moved from markdown card 3 (.agents/cards/3.md).';

const switchedTo = (project) => starterBoardConfig({ owner: OWNER, ownerType: 'user', repository: REPOSITORY, project });

// The fixture moved onto `project`, as issuesOf shows it.
const movedOnto = (project) => [
  { number: 41, title: 'Epic one', body: BODY_1, state: 'OPEN', labels: ['epic'], parent: null, blockedBy: [], board: [{ project, status: 'Ready', routing: 'Platform', archived: false }] },
  { number: 42, title: 'Child two', body: BODY_2, state: 'OPEN', labels: ['task'], parent: 41, blockedBy: [43], board: [{ project, status: 'Backlog', routing: 'Product', archived: false }] },
  { number: 43, title: 'Done three', body: BODY_3, state: 'CLOSED COMPLETED', labels: ['bug'], parent: 41, blockedBy: [], board: [{ project, status: 'Done', routing: 'Platform', archived: false }] },
];

// The fixture moved onto project 7, as preflight observes it.
const movedObserved = () => ({
  1: { number: 41, id: 'I_41', title: 'Epic one', body: BODY_1, state: 'OPEN', labels: ['epic'], parent: null, blockedBy: [], item: { id: 'PVTI_41', status: 'Ready', routing: 'Platform' } },
  2: { number: 42, id: 'I_42', title: 'Child two', body: BODY_2, state: 'OPEN', labels: ['task'], parent: 41, blockedBy: [43], item: { id: 'PVTI_42', status: 'Backlog', routing: 'Product' } },
  3: { number: 43, id: 'I_43', title: 'Done three', body: BODY_3, state: 'CLOSED', labels: ['bug'], parent: 41, blockedBy: [], item: { id: 'PVTI_43', status: 'Done', routing: 'Platform' } },
});

// GitHub's issues in the terms the expectations are written in: a closed issue shows its state reason, and the labels
// and blockers are sorted, since their order is not the move's to keep.
const issuesOf = (github) => github.state.issues.map((entry) => ({
  number: entry.number,
  title: entry.title,
  body: entry.body,
  state: entry.state === 'CLOSED' ? `CLOSED ${entry.stateReason}` : 'OPEN',
  labels: [...entry.labels].sort(),
  parent: entry.parent,
  blockedBy: [...entry.blockedBy].sort((a, b) => a - b),
  board: entry.items.map((boardItem) => ({ project: boardItem.project.number, status: boardItem.status, routing: boardItem.routing, archived: boardItem.archived })),
}));

const isIssueWrite = (args) => args.some((arg) => arg.startsWith('query=mutation Move'));
const writesOf = (github, operation) => github.mutations.filter((args) => args.some((arg) => new RegExp(`^query=mutation ${operation}\\b`).test(arg)));

// Runs the move against a world and a fake, and holds what every run owes: no call outside the fake's contract, and no
// body file or its folder left behind.
/** @param {Board} [board] */
function move(w, github, board = BOARD) {
  const output = [];
  const code = runMove({ target: w.target, board, exec: github.exec, log: (...parts) => output.push(parts.join(' ')), pause: github.pause });
  assert.deepEqual(github.violations, [], 'the fake GitHub saw a call outside its contract');
  for (const path of github.bodyFiles) assert.equal(existsSync(dirname(path)), false, `the body folder ${dirname(path)} was left behind`);
  return { code, output: output.join('\n') };
}

// The config, and nothing else, now holds the GitHub starter for `project`; HEAD, the refs and the root clone are as
// `before` holds them. `cards` is what the card folder holds, by path.
function assertSwitched(label, w, before, project, cards) {
  assert.deepEqual(filesOf(w.target), { 'scripts/': '', 'scripts/lib/': '', [CONFIG_PATH]: switchedTo(project), ...cards }, `${label}: the files`);
  assert.equal(git(w.target, ...PORCELAIN), ` M ${CONFIG_PATH}\n`, `${label}: only the config changed`);
  const [target, root] = stateOf(w);
  assert.deepEqual({ head: target.head, refs: target.refs }, { head: before[0].head, refs: before[0].refs }, `${label}: HEAD and the refs`);
  assert.deepEqual(root, before[1], `${label}: the root clone`);
}

// Each of the move's issue writes comes straight after a pause.
function assertPaced(label, github) {
  const writes = github.timeline.flatMap((entry, at) => (entry !== PAUSE && isIssueWrite(entry) ? [at] : []));
  assert.notEqual(writes.length, 0, `${label}: the move wrote no issue`);
  for (const at of writes) assert.equal(github.timeline[at - 1], PAUSE, `${label}: no pause before ${github.timeline[at].join(' ')}`);
}

// A finished move of the fixture onto `project`.
function assertMoved(label, w, github, result, before, project = PROJECT) {
  assert.equal(result.code, 0, `${label}: the output was\n${result.output}`);
  assert.deepEqual(issuesOf(github), movedOnto(project), `${label}: GitHub's issues`);
  assertPaced(label, github);
  for (const line of ['card 1 is #41 (Ready)', 'card 2 is #42 (Backlog)', 'card 3 is #43 (Done)', 'git rm -r -q .agents/cards']) {
    assert.ok(result.output.includes(line), `${label}: the output holds ${line}; it was\n${result.output}`);
  }
  assertSwitched(label, w, before, project, { '.agents/': '', [`${CARDS}/`]: '', ...cardFiles(FIXTURE_CARDS) });
}

// A move that stopped after it started writing: exit 4, the message's fixed parts and `fragments`, no next steps, and
// the repository as `before` holds it.
function assertStopped(label, w, result, before, ...fragments) {
  assert.equal(result.code, 4, `${label}: the output was\n${result.output}`);
  for (const fragment of ['The move stopped before it finished: ', 'This run changed neither the cards nor the board configuration.', ...fragments]) {
    assert.ok(result.output.includes(fragment), `${label}: the output holds ${fragment}; it was\n${result.output}`);
  }
  assert.ok(!result.output.includes('git rm'), `${label}: a stopped move gives no next steps`);
  assert.deepEqual(stateOf(w), before, `${label}: the repository changed`);
}

// A move during whose post-write scan, the second, `change` alters the repository; `changed` is the repository as the
// change left it, which the move must then leave alone.
function moveWhile(w, change) {
  let changed;
  const github = fakeGithub({
    writable: true,
    onScan: (scan) => {
      if (scan !== 2) return;
      change(w);
      changed = stateOf(w);
    },
  });
  const result = move(w, github);
  assert.notEqual(changed, undefined, 'the move scanned GitHub again after its writes');
  return { result, changed };
}

// A write that carries card `number`'s issue body.
const isCard = (number) => ({ body }) => body.split('\n')[0] === marker(number);

// ---- M1 to M10 ----------------------------------------------------------------------------------------------------

test('move-cards moves every card to an issue with its title, body, column, Workstream, parent and blockers, closes the Done card, and switches the board configuration', () => {
  const w = world();
  const github = fakeGithub({ writable: true });
  const before = stateOf(w);
  assertMoved('the fixture', w, github, move(w, github), before);

  const cards = parsedCards();
  assert.deepEqual([1, 2, 3].map((number) => issueBody(cards.get(number))), [BODY_1, BODY_2, BODY_3]);
  assert.deepEqual(reconcile(cards, movedObserved()), [], 'GitHub holding the moved fixture owes no write');
});

test('move-cards adopts the issues an earlier run created from their marker line and creates only the rest', () => {
  const w = world();
  const github = fakeGithub({
    writable: true,
    issues: [issue(41, 1, { title: 'Old title', body: `${marker(1)}\n\nOld text.`, state: 'CLOSED', stateReason: 'COMPLETED', labels: ['epic'] })],
  });
  const before = stateOf(w);
  assertMoved('an earlier run\'s issue', w, github, move(w, github), before);
  assert.equal(writesOf(github, 'MoveCreateIssue').length, 2, 'only cards 2 and 3 get a new issue');
});

test('move-cards creates the board when asked and moves the cards onto it', () => {
  const w = world();
  const github = fakeGithub({ writable: true, project: null });
  const before = stateOf(w);
  const result = move(w, github, CREATE_BOARD);
  assert.deepEqual(github.calls.filter((args) => args[0] === 'project' && args[1] === 'create'), [['project', 'create', '--owner', OWNER, '--title', REPOSITORY, '--format', 'json']]);
  assertMoved('a created board', w, github, result, before, CREATED);
});

test('move-cards switches a repository with no cards folder and writes no issue', () => {
  const w = world({ publish: publishCards({}) });
  const github = fakeGithub({ writable: true });
  const before = stateOf(w);
  const result = move(w, github);
  assert.equal(result.code, 0, `the output was\n${result.output}`);
  assert.deepEqual(github.mutations, [], 'no write reaches GitHub');
  assert.doesNotMatch(result.output, /card \d+ is #/);
  assert.ok(!result.output.includes('git rm'), 'there is no card folder to remove');
  assertSwitched('no cards folder', w, before, PROJECT, {});
});

test('move-cards prints every refusal with exit 1 and writes nothing when preflight refuses', () => {
  const w = world();
  git(w.target, 'branch', 'job/2');
  const github = fakeGithub({ writable: true, missingLabels: ['task'] });
  const before = stateOf(w);
  const result = move(w, github);

  assert.equal(result.code, 1, `the output was\n${result.output}`);
  const printed = result.output.split('\n');
  const heading = printed.indexOf('The move was refused and nothing was written:');
  assert.notEqual(heading, -1, `the output was\n${result.output}`);
  const causes = printed.slice(heading + 1, heading + 3);
  assert.ok(causes.every((line) => line.startsWith('- ')), `one "- <cause>" line per refusal; the output was\n${result.output}`);
  assert.ok(causes.some((line) => holds(line, ['job/2', 'Releasing a claim'])), `the claim is refused; the output was\n${result.output}`);
  assert.ok(causes.some((line) => line.includes(`gh label create task --repo ${FULL_NAME}`)), `the missing label is refused; the output was\n${result.output}`);
  assert.equal(printed.filter((line) => line.startsWith('- ')).length, 2, `two refusals; the output was\n${result.output}`);
  assert.deepEqual(github.mutations, [], 'no write reaches GitHub');
  assert.deepEqual(stateOf(w), before, 'the repository changed');
});

test('move-cards stops with exit 4 when GitHub fails part-way, names the issues it made, leaves the repository unchanged, and a second run finishes with no duplicate', () => {
  // GitHub made card 1's issue but its reply was lost, so the move cannot tell that the issue exists, nor that none does.
  const unconfirmed = world();
  const lost = fakeGithub({ writable: true, faults: [{ operation: 'MoveCreateIssue', effect: 'lose', when: isCard(1) }] });
  const unconfirmedBefore = stateOf(unconfirmed);
  const unanswered = move(unconfirmed, lost);
  assert.ok(unanswered.output.includes('GitHub may have made an issue for card 1 without confirming it'), `card 1 is named as possibly on GitHub; the output was\n${unanswered.output}`);
  assert.ok(!unanswered.output.includes('No card is on GitHub yet.'), `the output was\n${unanswered.output}`);
  assertStopped('card 1 was made but not confirmed', unconfirmed, unanswered, unconfirmedBefore, FAILURE);
  assert.deepEqual(lost.state.issues.map((entry) => entry.number), [41], 'GitHub made card 1\'s issue');
  assertMoved('the run after an unconfirmed create', unconfirmed, lost, move(unconfirmed, lost), unconfirmedBefore);

  const w = world();
  const github = fakeGithub({ writable: true, faults: [{ operation: 'MoveCreateIssue', effect: 'fail', when: isCard(3) }] });
  const before = stateOf(w);
  const stopped = move(w, github);
  assertStopped('card 3 cannot be created', w, stopped, before, FAILURE, '#41', '#42');
  assert.ok(!stopped.output.includes('#43'), `no issue was made for card 3; the output was\n${stopped.output}`);
  assert.deepEqual(github.state.issues.map((entry) => entry.number), [41, 42]);

  assertMoved('the second run', w, github, move(w, github), before);

  // When removing the folder that held the issue bodies fails too, the stop report keeps GitHub's failure and adds the
  // removal's after it. Only the move's own body folder is refused; the removal is then done here with the real function.
  const remove = fs.rmSync;
  const w2 = world();
  const failing = fakeGithub({ writable: true, faults: [{ operation: 'MoveCreateIssue', effect: 'fail', when: isCard(3) }] });
  const before2 = stateOf(w2);
  const both = moveWithFs(w2, { rmSync: refuseBodyFolder(remove) }, () => moveLeavingFolders(w2, failing));
  try {
    assert.deepEqual(failing.violations, [], 'the fake GitHub saw a call outside its contract');
    assert.equal(both.result.code, 4, `the output was\n${both.result.output}`);
    assert.ok(causeOf(both.result).includes(FAILURE), `the cause holds GitHub's failure; the output was\n${both.result.output}`);
    const failureAt = both.result.output.indexOf(FAILURE);
    assert.ok(both.result.output.indexOf('folder removal refused') > failureAt, `the removal's message comes after GitHub's; the output was\n${both.result.output}`);
    assert.deepEqual(stateOf(w2), before2, 'the repository changed');
  } finally {
    removeRefused(both, remove);
  }

  // When GitHub holds every write and only the folder's removal fails, the move still stops, and the report says which
  // step failed, which folder it was and that the writes had been made, so a rerun adopting the issues is not a surprise.
  const w3 = world();
  const github3 = fakeGithub({ writable: true });
  const before3 = stateOf(w3);
  const cleanup = moveWithFs(w3, { rmSync: refuseBodyFolder(remove) }, () => moveLeavingFolders(w3, github3));
  try {
    assert.deepEqual(github3.violations, [], 'the fake GitHub saw a call outside its contract');
    const refused = cleanup.mocks.rmSync.mock.calls.filter((call) => call.error !== undefined);
    assert.equal(refused.length, 1, 'the move tried the one folder removal that was refused');
    assert.equal(cleanup.result.code, 4, `the output was\n${cleanup.result.output}`);
    assert.ok(causeOf(cleanup.result).includes(`removing ${refused[0].arguments[0]} failed after the writes: folder removal refused`), `the cause names the folder and the writes; the output was\n${cleanup.result.output}`);
    assert.deepEqual(stateOf(w3), before3, 'the repository changed');
  } finally {
    removeRefused(cleanup, remove);
  }
  assertMoved('the run after a refused folder removal', w3, github3, move(w3, github3), before3);
});

// The `rmSync` stand-in that refuses the folder holding the move's issue bodies, a folder of the move's directly in the
// temporary folder, and passes every other removal to `remove`.
function refuseBodyFolder(remove) {
  return (path, options) => {
    if (dirname(path) !== tmpdir() || !basename(path).startsWith('fabraik-move-')) return remove(path, options);
    throw Object.assign(new Error('folder removal refused'), { code: 'EBUSY' });
  };
}

// A move of `w` against `github` that, unlike `move`, does not hold each body folder to have been removed.
function moveLeavingFolders(w, github) {
  const output = [];
  const code = runMove({ target: w.target, board: BOARD, exec: github.exec, log: (...parts) => output.push(parts.join(' ')), pause: github.pause });
  return { result: { code, output: output.join('\n') } };
}

// Removes, with the real function, each folder the stand-in refused.
function removeRefused({ mocks }, remove) {
  for (const call of mocks.rmSync.mock.calls) if (call.error !== undefined) remove(call.arguments[0], { recursive: true, force: true });
}

test('move-cards checks GitHub after its writes and stops with exit 4, the repository unchanged, when a write did not hold', () => {
  const w = world();
  const github = fakeGithub({ writable: true, faults: [{ operation: 'MoveAddBlockedBy', effect: 'drop' }] });
  const before = stateOf(w);
  assertStopped('the blocker did not hold', w, move(w, github), before);
  assert.deepEqual(github.state.faults, [], 'the blocker was written, and dropped');
  assert.deepEqual(/** @type {FakeIssue} */ (github.state.issues.find((entry) => entry.number === 42)).blockedBy, []);

  const observed = movedObserved();
  observed[2].blockedBy = [];
  assert.notDeepEqual(reconcile(parsedCards(), observed), [], 'the missing blocker is still owed');
});

test('move-cards names the project it created when a later step fails', () => {
  const w = world();
  const github = fakeGithub({ writable: true, project: null, faults: [{ operation: 'MoveCreateIssue', effect: 'fail' }] });
  const before = stateOf(w);
  assertStopped('the first issue cannot be created', w, move(w, github, CREATE_BOARD), before, FAILURE, `"project": ${CREATED} in place of "create": true`);
  assert.equal(/** @type {FakeProject} */ (github.state.project).number, CREATED, 'the board was created');

  // createBoard reads the board twice (before it sets Status, and to verify), so the third read is the move's own.
  const unread = fakeGithub({ writable: true, project: null, faults: [{ operation: 'BoardRead', effect: 'fail', when: ({ read }) => read === 3 }] });
  const unreadBefore = stateOf(w);
  const unreadStop = move(w, unread, CREATE_BOARD);
  assertStopped('the created board cannot be read', w, unreadStop, unreadBefore, FAILURE, `"project": ${CREATED} in place of "create": true`);
  assert.ok(!unreadStop.output.includes('nothing was written'), `a board was created; the output was\n${unreadStop.output}`);
  assert.deepEqual(unread.state.faults, [], 'the third board read was the one that failed');
});

// The line of a stopped move that gives its cause.
const causeOf = (result) => result.output.split('\n').find((line) => line.startsWith('The move stopped before it finished: ')) ?? '';

// Each change, then a check of what the move left, handed the case's world and the move's result.
/** @type {[string, (w: World) => void, (w: World, result: { code: number, output: string }) => void][]} */
const DURING_THE_MOVE = [
  ['origin\'s main moved on', advanceOrigin, (w, result) => {
    assert.ok(causeOf(result).includes('origin\'s main'), `the cause names origin's main; the output was\n${result.output}`);
    assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  }],
  ['origin\'s main moved on beside a branch named like it', (w) => {
    git(w.root, 'push', 'origin', 'main:refs/heads/backup/refs/heads/main');
    advanceOrigin(w);
  }, (w, result) => {
    assert.ok(causeOf(result).includes('origin\'s main'), `the cause names origin's main; the output was\n${result.output}`);
    assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  }],
  ['card 2 edited', (w) => appendFileSync(join(w.target, CARD_2_PATH), 'Edited during the move.\n'), (w) => {
    assert.equal(readFileSync(join(w.target, CARD_2_PATH), 'utf8'), `${CARD_2}Edited during the move.\n`, 'the edit survives');
    assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  }],
  ['card 2 replaced by a folder', (w) => {
    rmSync(join(w.target, CARD_2_PATH));
    mkdirSync(join(w.target, CARD_2_PATH));
  }, (w, result) => {
    assert.ok(causeOf(result).includes('the card files'), `the cause names the card files; the output was\n${result.output}`);
    assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  }],
  ['scripts/lib made a junction', (w) => {
    writeFiles(join(w.dir, 'outside'), { 'board-config.mjs': STARTER });
    rmSync(join(w.target, 'scripts', 'lib'), { recursive: true });
    symlinkSync(join(w.dir, 'outside'), join(w.target, 'scripts', 'lib'), 'junction');
  }, (w) => assert.deepEqual(filesOf(join(w.dir, 'outside')), { 'board-config.mjs': STARTER }, 'the outside folder and the config it holds are unchanged')],
  ['a job/2 branch', (w) => git(w.target, 'branch', 'job/2'), () => {}],
];

test('move-cards stops with exit 4 and overwrites nothing when a card or the board configuration changed during the move', () => {
  for (const [label, change, check] of DURING_THE_MOVE) {
    const w = world();
    const { result, changed } = moveWhile(w, change);
    assertStopped(label, w, result, changed);
    check(w, result);
  }
});

// A move of `w` while the given `fs` functions are the stand-ins; the mocks are installed inside the `try`, so the
// `finally` always puts them back.
/**
 * @param {World} w
 * @param {{ renameSync?: typeof fs.renameSync, rmSync?: typeof fs.rmSync }} standIns
 * @param {() => { result: { code: number, output: string }, changed?: ReturnType<typeof stateOf> }} [run]
 */
function moveWithFs(w, standIns, run = () => moveWhile(w, () => {})) {
  const mocks = {};
  try {
    for (const [name, standIn] of Object.entries(standIns)) mocks[name] = mock.method(fs, /** @type {'renameSync' | 'rmSync'} */ (name), standIn);
    syncBuiltinESMExports();
    return { ...run(), mocks };
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
}

test('move-cards stops with exit 4, the cards and board configuration unchanged, when the configuration cannot be replaced', () => {
  const w = world();
  const { result, changed } = moveWhile(w, (moving) => writeFileSync(join(moving.target, TEMP_PATH), 'occupied'));
  assertStopped('an occupied temporary path', w, result, changed);
  assert.equal(readFileSync(join(w.target, TEMP_PATH), 'utf8'), 'occupied', 'the entry the move did not create is left as it was');
  assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  for (const [path, text] of Object.entries(cardFiles(FIXTURE_CARDS))) assert.equal(readFileSync(join(w.target, path), 'utf8'), text, `${path} is unchanged`);

  // The rename cannot be made to fail from outside, so the move's `renameSync` stands in for a program that holds the
  // config, as on Windows: only the rename onto the config fails.
  const rename = fs.renameSync;
  const w2 = world();
  const moved = moveWithFs(w2, {
    renameSync: (from, to) => {
      if (to !== join(w2.target, CONFIG_PATH)) return rename(from, to);
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    },
  });
  assertStopped('a rename that fails', w2, moved.result, moved.changed, 'operation not permitted');
  assert.equal(moved.mocks.renameSync.mock.callCount(), 1, 'the move tried the rename once');
  assert.equal(existsSync(join(w2.target, TEMP_PATH)), false, 'the temporary file is removed');
  assert.equal(readFileSync(join(w2.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  for (const [path, text] of Object.entries(cardFiles(FIXTURE_CARDS))) assert.equal(readFileSync(join(w2.target, path), 'utf8'), text, `${path} is unchanged`);

  // When removing the temporary file fails too, the stop report keeps the rename's message and adds the removal's after it.
  const remove = fs.rmSync;
  const w3 = world();
  const both = moveWithFs(w3, {
    renameSync: (from, to) => {
      if (to !== join(w3.target, CONFIG_PATH)) return rename(from, to);
      throw Object.assign(new Error('rename refused'), { code: 'EPERM' });
    },
    rmSync: (path, options) => {
      if (path !== join(w3.target, TEMP_PATH)) return remove(path, options);
      throw Object.assign(new Error('unlink refused'), { code: 'EBUSY' });
    },
  });
  assert.equal(both.result.code, 4, `the output was\n${both.result.output}`);
  const renameAt = both.result.output.indexOf('rename refused');
  assert.notEqual(renameAt, -1, `the report holds the rename's message; the output was\n${both.result.output}`);
  assert.ok(both.result.output.indexOf('unlink refused') > renameAt, `the removal's message comes after the rename's; the output was\n${both.result.output}`);
  assert.equal(readFileSync(join(w3.target, CONFIG_PATH), 'utf8'), STARTER, 'the config is unchanged');
  for (const [path, text] of Object.entries(cardFiles(FIXTURE_CARDS))) assert.equal(readFileSync(join(w3.target, path), 'utf8'), text, `${path} is unchanged`);
});

// ---- E1 to E3 -----------------------------------------------------------------------------------------------------

// The real command, started as a process. `gh` is a stand-in reached through BOARD_TOOLKIT_GH that keeps no state: it
// logs each call as a line of JSON and answers by the operation name of the GraphQL document, with the replies the case
// hands it in FAKE_GITHUB, on the wire the fake GitHub above documents. It accepts no write.
const SCRIPT = fileURLToPath(new URL('../fabraik.mjs', import.meta.url));
const standIn = installFakeGh('fabraik-move-cli-', `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');
const github = JSON.parse(process.env.FAKE_GITHUB);
const document = (args.find((arg) => arg.startsWith('query=')) ?? '').slice('query='.length);
const variable = (name) => args.find((arg) => arg.startsWith(name + '=')).slice(name.length + 1);
const reply = (value) => process.stdout.write(JSON.stringify(value));
if (args[0] === 'project' || document.startsWith('mutation')) {
  process.stderr.write('this stand-in accepts no write: ' + args.join(' '));
  process.exitCode = 2;
} else if (args[0] === 'pr' && args[1] === 'list') {
  reply([]);
} else if (document.startsWith('query { user(login:')) {
  reply(github.board);
} else if (document.startsWith('query MoveViewer')) {
  reply({ data: { viewer: { login: 'mover' } } });
} else if (document.startsWith('query MoveRepository')) {
  reply({ data: { repository: { id: 'R_widgets', hasIssuesEnabled: true } } });
} else if (document.startsWith('query MoveLabel')) {
  const label = variable('label');
  reply({ data: { repository: { label: github.missingLabels.includes(label) ? null : { id: 'LA_' + label } } } });
} else if (document.startsWith('query MoveScan')) {
  reply(github.scan);
} else {
  process.stderr.write('unexpected gh invocation: ' + args.join(' '));
  process.exitCode = 2;
}
`);
after(() => standIn.cleanup());

const answersFile = (w, name, text) => {
  const path = join(w.dir, name);
  writeFileSync(path, text);
  return path;
};
const boardAnswers = (w) => answersFile(w, 'answers.json', JSON.stringify({ board: BOARD }));

// `issues` are what the stand-in's scan shows, in the terms of `issue` above.
/** @param {string[]} args @param {{ missingLabels?: string[], issues?: FakeIssue[] }} [options] */
function runCli(args, { missingLabels = [], issues = [] } = {}) {
  const callsFile = standIn.newCallsFile();
  writeFileSync(callsFile, '');
  const github = {
    missingLabels,
    board: { data: { user: { login: OWNER, projectV2: PROJECT_NODE } } },
    scan: [{ data: { repository: { issues: { totalCount: issues.length, pageInfo: { hasNextPage: false, endCursor: 'cursor-0' }, nodes: issues.map(issueNode) } } } }],
  };
  // The Git variables a hook sets are dropped, as the fixture's own git calls drop them.
  const kept = gitEnvironment();
  const env = standIn.env({ FAKE_GH_CALLS: callsFile, FAKE_GITHUB: JSON.stringify(github) }, Object.keys(process.env).filter((name) => !(name in kept)));
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'], env });
  assert.equal(run.error, undefined, `the command did not run: ${run.error}`);
  return { ...run, calls: readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}

const shownRun = (result) => `exit ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`;
const writeCalls = (result) => result.calls.filter((args) => args[0] === 'project' || args.some((arg) => arg.startsWith('query=mutation')));

test('fabraik move-cards reaches GitHub through gh and refuses, with exit 1 and no write, a repository that lacks a kind label', () => {
  const w = world();
  const before = stateOf(w);
  const result = runCli(['move-cards', '--answers', boardAnswers(w), '--target', w.target], { missingLabels: ['task'] });

  assert.equal(result.status, 1, shownRun(result));
  assert.ok(result.stdout.includes('The move was refused and nothing was written:'), shownRun(result));
  assert.ok(result.stdout.includes(`gh label create task --repo ${FULL_NAME}`), shownRun(result));
  assert.equal(result.stdout.split('\n').filter((line) => line.startsWith('- ')).length, 1, `one refusal; ${shownRun(result)}`);
  assert.ok(result.calls.some((args) => args.some((arg) => arg.startsWith('query=query MoveLabel'))), 'the label was asked of GitHub through gh');
  assert.deepEqual(writeCalls(result), [], 'no write reached GitHub');
  assert.deepEqual(stateOf(w), before, 'the repository changed');
});

test('fabraik move-cards exits 2 and calls no gh for a missing or unreadable answers file, an answers file that is not JSON or names a tracker, an extra positional, and --from', () => {
  const w = world();
  const before = stateOf(w);
  const answers = boardAnswers(w);
  const absent = join(w.dir, 'absent.json');
  const notJson = answersFile(w, 'not-json.json', '{"board": ');
  const tracker = answersFile(w, 'markdown-board.json', JSON.stringify({ board: { tracker: 'markdown', owner: OWNER, ownerType: 'user', repository: REPOSITORY } }));

  // Each case with what its output must hold, which shows the refusal came from where the case aims: a usage case prints
  // the usage line on stderr, an answers case names its file and its problem in the installer's report, on stdout.
  const USAGE = 'usage: ';
  const cases = [
    { what: 'no answers file', args: ['move-cards', '--target', w.target], says: [USAGE], usage: true },
    { what: 'an unreadable answers file', args: ['move-cards', '--answers', absent, '--target', w.target], says: [absent, 'could not be read'] },
    { what: 'an answers file that is not JSON', args: ['move-cards', '--answers', notJson, '--target', w.target], says: [notJson, 'is not valid JSON'] },
    { what: 'an answers file that names a tracker', args: ['move-cards', '--answers', tracker, '--target', w.target], says: [tracker, 'tracker'] },
    { what: 'an extra positional', args: ['move-cards', 'extra', '--answers', answers, '--target', w.target], says: [USAGE], usage: true },
    { what: '--from', args: ['move-cards', '--answers', answers, '--target', w.target, '--from', w.dir], says: [USAGE], usage: true },
  ];
  for (const { what, args, says, usage } of cases) {
    const refused = runCli(args);
    assert.equal(refused.status, 2, `${what}: ${shownRun(refused)}`);
    const output = usage ? refused.stderr : refused.stdout + refused.stderr;
    for (const fragment of says) assert.ok(output.includes(fragment), `${what}: the output holds ${fragment}; ${shownRun(refused)}`);
    assert.deepEqual(refused.calls, [], `${what}: gh was called`);
    assert.deepEqual(stateOf(w), before, `${what}: the repository changed`);
  }
});

test('fabraik move-cards exits 0 and switches the board configuration when every card is already on GitHub', () => {
  const w = world({ publish: publishCards({ 1: CARD_1 }) });
  const before = stateOf(w);
  const reconciled = issue(41, 1, { title: 'Epic one', body: BODY_1, labels: ['epic'], items: [item()] });
  const result = runCli(['move-cards', '--answers', boardAnswers(w), '--target', w.target], { issues: [reconciled] });

  assert.equal(result.status, 0, shownRun(result));
  assert.ok(result.stdout.includes('card 1 is #41 (Ready)'), shownRun(result));
  assert.deepEqual(writeCalls(result), [], 'no write reached GitHub');
  assert.equal(readFileSync(join(w.target, CONFIG_PATH), 'utf8'), starterBoardConfig({ owner: OWNER, ownerType: 'user', repository: REPOSITORY, project: PROJECT }));
  assert.equal(git(w.target, ...PORCELAIN), ` M ${CONFIG_PATH}\n`, 'only the config changed');
  assert.deepEqual(stateOf(w)[1], before[1], 'the root clone changed');
});
