// fabraik-move.mjs — the move-cards command: what it checks before it writes anything, and the move itself.
//
// preflight({ target, board, exec }): reads the target work tree, the card files and GitHub, and returns { refusals }
// when the move cannot start, or { refusals: [], admitted } with everything the move needs. It writes nothing: no
// mutation, no file, no git write. `board` is the answered board: { owner, ownerType, repository } and `project`, or
// `create: true`.
//   - The first of these stops the check: the target is not a work-tree root, it is the integration checkout, its board
//     configuration cannot be contained, is not a regular file or is not the markdown starter this release writes, or a
//     card is corrupt.
//   - Past them every refusal of the repository and of GitHub is collected.
//
// runMove({ target, board, exec, log, pause }): the command, returning its exit code. 0: every card is an issue on the
// board and the configuration names that board. 1: preflight refused and nothing was written. 4: it stopped after it
// started writing; this run changed neither the card files nor the configuration, GitHub keeps what was made, and
// running it again adopts that by each issue's first line. The configuration is replaced last, in one rename, and only
// after GitHub was read back and the repository and origin's main were found as preflight admitted them.
// issueBody(card): the body of a card's issue. reconcile(cards, observed): the writes GitHub still owes the cards.
//
// Git is reached through gitRunner and GitHub through the injected `exec(args)`, called with one argument. Every GraphQL
// document is a named constant and its values travel only as `-f` variables, an issue body only as `-F body=@<file>`. A
// reply is read strictly: one that is not the shape asked for, or that stops short of its totalCount, is a refusal and
// never a quiet answer.

import { lstatSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { KIND_LABELS, ROUTING_FIELD, TERMINAL_STATUSES } from './board-config.mjs';
import { CARDS_DIR, gitRunner, isIntegrationCheckout, jobRefs, readCards } from './board-markdown.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { acceptedBoard, createBoard, HalfCreatedBoardError } from './init-board.mjs';
import { starterBoardConfig } from './init-project-files.mjs';
import { isWorkTreeRoot } from './init.mjs';
import { checkContained, kindOf } from './runtimes.mjs';

const CONFIG_PATH = 'scripts/lib/board-config.mjs';
const TEMP_PATH = `${CONFIG_PATH}.move-cards`;
const MAIN_REF = 'refs/remotes/origin/main';
const KIND_LABEL_NAMES = Object.values(KIND_LABELS);
const STATUS_FIELD = 'Status';
const ISSUE_STATES = ['OPEN', 'CLOSED'];
const [DONE] = TERMINAL_STATUSES;
const STATUS_ARGS = ['--no-optional-locks', 'status', '--porcelain', '--ignored', '--untracked-files=all', '--'];
const ORIGIN_MAIN_REF = 'refs/heads/main';
const ORIGIN_MAIN_ARGS = ['ls-remote', 'origin', ORIGIN_MAIN_REF];

// ls-remote matches a ref by its tail, so a branch such as backup/refs/heads/main is listed too: only the line whose ref
// is exactly main counts. '' when origin has no main.
const originMain = (listing) => listing.split('\n').map((line) => line.split('\t')).find(([, ref]) => ref === ORIGIN_MAIN_REF)?.[0] ?? '';

// GitHub holds a hundred sub-issues for one parent and nests them eight deep; gh lists at most the limit asked for.
const MAX_CHILDREN = 100;
const MAX_CHAIN = 8;
const PULL_LIMIT = 100;

// The first body line of an issue the move made, which is how a later run finds it again.
const MARKER = /^Moved from markdown card ([1-9]\d*) \(\.agents\/cards\/\1\.md\)\.$/;
const markerLine = (number) => `Moved from markdown card ${number} (${CARDS_DIR}/${number}.md).`;

const VIEWER_QUERY = 'query MoveViewer { viewer { login } }';
const REPOSITORY_QUERY = 'query MoveRepository($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { id hasIssuesEnabled } }';
const LABEL_QUERY = 'query MoveLabel($owner: String!, $name: String!, $label: String!) { repository(owner: $owner, name: $name) { label(name: $label) { id } } }';
const SINGLE_SELECT_VALUE = '... on ProjectV2ItemFieldSingleSelectValue { name }';
// Only the viewer's own issues are read, so an issue another account wrote with a marker line is never adopted.
const SCAN_QUERY = `query MoveScan($owner: String!, $name: String!, $viewer: String!, $endCursor: String) { repository(owner: $owner, name: $name) { issues(first: 100, after: $endCursor, filterBy: { createdBy: $viewer }) { totalCount pageInfo { hasNextPage endCursor } nodes { id number title body state labels(first: 100) { totalCount nodes { name } } parent { id number } blockedBy(first: 100) { totalCount nodes { id number } } projectItems(first: 100, includeArchived: true) { totalCount nodes { id isArchived project { id number } status: fieldValueByName(name: "${STATUS_FIELD}") { ${SINGLE_SELECT_VALUE} } routing: fieldValueByName(name: "${ROUTING_FIELD}") { ${SINGLE_SELECT_VALUE} } } } } } } }`;

// The move's writes, each variable named after the field of GitHub's mutation input it fills.
const CREATE_ISSUE = 'mutation MoveCreateIssue($repositoryId: ID!, $title: String!, $body: String!) { createIssue(input: { repositoryId: $repositoryId, title: $title, body: $body }) { issue { id number } } }';
const UPDATE_ISSUE = 'mutation MoveUpdateIssue($id: ID!, $title: String!, $body: String!) { updateIssue(input: { id: $id, title: $title, body: $body }) { clientMutationId } }';
const ADD_LABEL = 'mutation MoveAddLabel($labelableId: ID!, $labelId: ID!) { addLabelsToLabelable(input: { labelableId: $labelableId, labelIds: [$labelId] }) { clientMutationId } }';
const ADD_ITEM = 'mutation MoveAddItem($projectId: ID!, $contentId: ID!) { addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) { item { id } } }';
const SET_FIELD = 'mutation MoveSetField($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) { updateProjectV2ItemFieldValue(input: { projectId: $projectId, itemId: $itemId, fieldId: $fieldId, value: { singleSelectOptionId: $optionId } }) { clientMutationId } }';
const ADD_SUB_ISSUE = 'mutation MoveAddSubIssue($issueId: ID!, $subIssueId: ID!) { addSubIssue(input: { issueId: $issueId, subIssueId: $subIssueId }) { clientMutationId } }';
const ADD_BLOCKED_BY = 'mutation MoveAddBlockedBy($issueId: ID!, $blockingIssueId: ID!) { addBlockedBy(input: { issueId: $issueId, blockingIssueId: $blockingIssueId }) { clientMutationId } }';
const CLOSE_ISSUE = 'mutation MoveCloseIssue($issueId: ID!, $stateReason: IssueClosedStateReason!) { closeIssue(input: { issueId: $issueId, stateReason: $stateReason }) { clientMutationId } }';
const REOPEN_ISSUE = 'mutation MoveReopenIssue($issueId: ID!) { reopenIssue(input: { issueId: $issueId }) { clientMutationId } }';

// The order the move writes in: every issue exists, and is on the board, before any is linked to another.
const WRITE_ORDER = ['create', 'update', 'label', 'item', 'field', 'parent', 'blocker', 'close', 'reopen'];

const graphql = (exec, query, values = {}, flags = []) => exec([
  'api', 'graphql', ...flags, '-f', `query=${query}`, ...Object.entries(values).flatMap(([name, value]) => ['-f', `${name}=${value}`]),
]);

const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};

// One read through gh: a failure to read and a reply that does not hold its shape are told apart, both naming the read.
/**
 * @template T
 * @param {string} name
 * @param {() => string} ask
 * @param {(reply: any) => T} shape the reply is whatever GitHub sent (any because `shape` judges it and gives its type)
 * @returns {T}
 */
function read(name, ask, shape) {
  let reply;
  try {
    reply = ask();
  } catch (error) {
    throw new Error(`${name} failed: ${/** @type {Error} */ (error).message}`);
  }
  try {
    return shape(JSON.parse(reply));
  } catch (error) {
    throw new Error(`${name} answered a malformed or truncated reply: ${/** @type {Error} */ (error).message}`);
  }
}

// Runs one read or check; a throw becomes a refusal and the step's value is undefined.
/**
 * @template T
 * @param {string[]} refusals
 * @param {() => T} step
 * @returns {T | undefined}
 */
function attempt(refusals, step) {
  try {
    return step();
  } catch (error) {
    refusals.push(/** @type {Error} */ (error).message);
    return undefined;
  }
}

const isNumber = (value) => Number.isSafeInteger(value) && value >= 1;
const isText = (value) => typeof value === 'string' && value !== '';
const isLink = (node) => isText(node?.id) && isNumber(node.number);

// A connection fetched whole: its nodes, or a throw when some are missing.
function wholeNodes(connection, what) {
  expect(Array.isArray(connection?.nodes) && Number.isSafeInteger(connection.totalCount), `${what} is not a connection with nodes and a totalCount`);
  expect(connection.totalCount <= connection.nodes.length, `${what} is truncated: ${connection.nodes.length} of ${connection.totalCount} fetched`);
  return connection.nodes;
}

function valueName(value, what) {
  if (value === null) return null;
  expect(typeof value?.name === 'string', `${what} is neither null nor a single-select value`);
  return value.name;
}

function boardItemOf(node, at) {
  expect(isText(node?.id) && typeof node.isArchived === 'boolean' && isText(node.project?.id) && isNumber(node.project.number), `${at} has a board item without an id, an archived flag and a project`);
  return {
    id: node.id,
    archived: node.isArchived,
    project: { id: node.project.id, number: node.project.number },
    status: valueName(node.status, `${at}'s ${STATUS_FIELD}`),
    routing: valueName(node.routing, `${at}'s ${ROUTING_FIELD}`),
  };
}

function issueOf(node) {
  expect(isNumber(node?.number), `an issue has no positive integer number: ${JSON.stringify(node)}`);
  const at = `issue #${node.number}`;
  expect(isText(node.id) && typeof node.title === 'string' && typeof node.body === 'string' && ISSUE_STATES.includes(node.state), `${at} lacks a string id, title and body, or an OPEN or CLOSED state`);
  expect(node.parent === null || isLink(node.parent), `${at} has a parent without an id and a number`);
  return {
    number: node.number,
    id: node.id,
    title: node.title,
    body: node.body,
    state: node.state,
    labels: wholeNodes(node.labels, `${at}'s labels`).map((label) => {
      expect(typeof label?.name === 'string', `${at} has a label without a name`);
      return label.name;
    }),
    parent: node.parent === null ? null : { id: node.parent.id, number: node.parent.number },
    blockedBy: wholeNodes(node.blockedBy, `${at}'s blockers`).map((blocker) => {
      expect(isLink(blocker), `${at} has a blocker without an id and a number`);
      return { id: blocker.id, number: blocker.number };
    }),
    items: wholeNodes(node.projectItems, `${at}'s board items`).map((boardItem) => boardItemOf(boardItem, at)),
  };
}

// The pages `gh api graphql --paginate --slurp` gives, as one list of issues.
function scannedIssues(pages) {
  expect(Array.isArray(pages) && pages.length > 0, 'the reply is not a list of pages');
  const connections = pages.map((page) => page?.data?.repository?.issues);
  expect(connections.every((connection) => Array.isArray(connection?.nodes)), 'a page holds no issues connection');
  return wholeNodes({ totalCount: connections.at(-1).totalCount, nodes: connections.flatMap((connection) => connection.nodes) }, 'the issues').map(issueOf);
}

function pullRequestsOf(list) {
  expect(Array.isArray(list), 'the reply is not a JSON array');
  for (const entry of list) {
    expect(
      isNumber(entry?.number) && typeof entry.headRefName === 'string' && Array.isArray(entry.files) && entry.files.every((file) => typeof file?.path === 'string')
        && Number.isSafeInteger(entry.changedFiles) && entry.changedFiles >= 0,
      `an entry lacks a positive integer number, a headRefName, a files list of paths and a changedFiles count: ${JSON.stringify(entry)}`,
    );
  }
  return list;
}

// A card change in an open pull request would be lost or conflict with the move, so it waits for the move.
function pullRequestRefusals(pulls) {
  const refusals = pulls.length === PULL_LIMIT
    ? [`gh listed ${PULL_LIMIT} open pull requests, which may be only the first page, so a card change among them cannot be ruled out`]
    : [];
  for (const pull of pulls) {
    const at = `pull request #${pull.number} (${pull.headRefName})`;
    const cardPaths = pull.files.map((file) => file.path).filter((path) => path.startsWith(`${CARDS_DIR}/`));
    if (cardPaths.length > 0) refusals.push(`${at} changes ${cardPaths.join(', ')}; merge or close it before the move`);
    else if (pull.changedFiles > pull.files.length) refusals.push(`${at} has ${pull.changedFiles} changed files but gh lists ${pull.files.length}, so a card change cannot be ruled out`);
  }
  return refusals;
}

// The graph the cards describe must fit what GitHub holds; it is judged from the cards alone.
function parentChain(cards, start) {
  const seen = new Set();
  for (let card = start; card !== undefined; card = cards.get(card.parent)) {
    if (seen.has(card.number)) return { cycle: card.number };
    seen.add(card.number);
  }
  return { length: seen.size };
}

function cardGraphRefusals(cards) {
  const refusals = [];
  const children = new Map();
  for (const { parent } of cards.values()) {
    if (parent !== null) children.set(parent, (children.get(parent) ?? 0) + 1);
  }
  for (const [number, count] of children) {
    if (count > MAX_CHILDREN) refusals.push(`card ${number} has ${count} children, and GitHub holds at most ${MAX_CHILDREN} sub-issues for one parent`);
  }
  const chains = [...cards.values()].map((card) => ({ card: card.number, ...parentChain(cards, card) }));
  const cyclic = chains.find((chain) => chain.cycle !== undefined);
  const longest = chains.reduce((best, chain) => ((chain.length ?? 0) > best.length ? /** @type {{ card: number, length: number }} */ (chain) : best), /** @type {{ card: number, length: number }} */ ({ card: 0, length: 0 }));
  if (cyclic) refusals.push(`parent cycle: card ${cyclic.cycle} is its own ancestor`);
  else if (longest.length > MAX_CHAIN) refusals.push(`card ${longest.card} ends a chain of ${longest.length} cards, and GitHub nests sub-issues no more than ${MAX_CHAIN} deep`);
  return refusals;
}

const markerOf = (body) => {
  const match = MARKER.exec(body.split(/\r?\n/, 1)[0]);
  return match === null ? null : Number(match[1]);
};

const listed = (issues) => issues.map(({ number }) => `#${number}`).join(', ').replace(/, ([^,]*)$/, ' and $1');
const whereOf = (issue) => issue.items.map((boardItem) => `project ${boardItem.project.number}`).join(' and ') || 'no project';

// What a moved issue holds that its card does not name, which the move would have to take away. A link is judged by the
// node id of the issue the card names, never by number: an issue in another repository can carry the same number.
function issueConflicts(issue, card, project, idOfCard) {
  const at = `issue #${issue.number} (card ${card.number})`;
  const conflicts = [];
  if (issue.parent !== null && issue.parent.id !== idOfCard(card.parent)) {
    conflicts.push(`${at} has parent #${issue.parent.number} (node id ${issue.parent.id}), which card ${card.number} does not name`);
  }
  const blockers = card.blockedBy.map(idOfCard);
  for (const blocker of issue.blockedBy.filter(({ id }) => !blockers.includes(id))) {
    conflicts.push(`${at} is blocked by #${blocker.number} (node id ${blocker.id}), which card ${card.number} does not name`);
  }
  for (const label of issue.labels.filter((name) => KIND_LABEL_NAMES.includes(name) && name !== KIND_LABELS[card.kind])) {
    conflicts.push(`${at} has the kind label ${label}, which card ${card.number} (${card.kind}) does not name`);
  }
  for (const boardItem of project === null ? [] : issue.items) {
    if (boardItem.project.id !== project.id) conflicts.push(`${at} is on project ${boardItem.project.number}, not on the board, project ${project.number}`);
    else if (boardItem.archived) conflicts.push(`${at} has an archived item on project ${project.number}; restore it from the project's archive, since an archived item cannot be updated`);
  }
  return conflicts;
}

// The issues carrying a move's marker line, by card number, with every way they disagree with the cards or the board
// reported, and their links as issue numbers once those were judged by id. `project` is null where the board is to be
// created.
function observe(issues, cards, project, refusals) {
  const marked = issues.map((issue) => ({ issue, number: markerOf(issue.body) })).filter(({ number }) => number !== null);
  const byCard = new Map();
  for (const { issue, number } of marked) byCard.set(number, [...(byCard.get(number) ?? []), issue]);
  const idOfCard = (number) => byCard.get(number)?.[0].id;

  if (project === null && marked.length > 0) {
    const where = marked.map(({ issue }) => `#${issue.number} on ${whereOf(issue)}`).join(', ');
    refusals.push(`"create": true would make a second board, but issues moved from cards already exist (${where}); answer with the "project" number of the board they are on instead`);
  }
  for (const [number, group] of byCard) {
    const card = cards.get(number);
    if (card === undefined) {
      for (const issue of group) refusals.push(`issue #${issue.number} carries the marker of card ${number}, which has no card file in ${CARDS_DIR}`);
    } else {
      if (group.length > 1) refusals.push(`issues ${listed(group)} each carry the marker of card ${number}; delete all but one, or remove the first line from the others`);
      for (const issue of group) refusals.push(...issueConflicts(issue, card, project, idOfCard));
    }
  }
  return Object.fromEntries(marked.map(({ issue, number }) => {
    const { items, parent, blockedBy, ...fields } = issue;
    const onBoard = items.find((boardItem) => boardItem.project.id === project?.id);
    return [number, {
      ...fields,
      parent: parent?.number ?? null,
      blockedBy: blockedBy.map((blocker) => blocker.number),
      item: onBoard === undefined ? null : { id: onBoard.id, status: onBoard.status, routing: onBoard.routing },
    }];
  }));
}

// The issues the viewer made in the repository, every page of them.
const scanIssues = (exec, board, viewer) => read(
  'MoveScan',
  () => graphql(exec, SCAN_QUERY, { owner: board.owner, name: board.repository, viewer }, ['--paginate', '--slurp']),
  scannedIssues,
);

// GitHub's side: the account, the repository, the kind labels, the board, the open pull requests and the moved issues.
function readGithub(exec, board, cards, refusals) {
  const fullName = `${board.owner}/${board.repository}`;
  const repositoryValues = { owner: board.owner, name: board.repository };

  const viewer = attempt(refusals, () => read('MoveViewer', () => graphql(exec, VIEWER_QUERY), (reply) => {
    expect(isText(reply?.data?.viewer?.login), 'the reply holds no viewer login');
    return /** @type {string} */ (reply.data.viewer.login);
  }));
  const repository = attempt(refusals, () => read('MoveRepository', () => graphql(exec, REPOSITORY_QUERY, repositoryValues), (reply) => {
    const found = reply?.data?.repository;
    expect(isText(found?.id) && typeof found.hasIssuesEnabled === 'boolean', 'the reply holds no repository id and issues flag');
    return /** @type {{ id: string, hasIssuesEnabled: boolean }} */ (found);
  }));
  if (repository?.hasIssuesEnabled === false) refusals.push(`issues are disabled for ${fullName}; enable them in the repository settings`);

  const labelIds = attempt(refusals, () => {
    const ids = {};
    for (const name of KIND_LABEL_NAMES) {
      const id = read(`MoveLabel for ${name}`, () => graphql(exec, LABEL_QUERY, { ...repositoryValues, label: name }), (reply) => {
        const { label } = reply?.data?.repository ?? {};
        expect(label === null || isText(label?.id), 'the reply holds neither a label with an id nor null');
        return /** @type {string | null} */ (label?.id ?? null);
      });
      if (id === null) refusals.push(`the label ${name} does not exist in ${fullName}; create it with: gh label create ${name} --repo ${fullName}`);
      else ids[name] = id;
    }
    return ids;
  });

  const project = board.create === true ? null : attempt(refusals, () => acceptedBoard(exec, board));

  const pulls = attempt(refusals, () => read('gh pr list', () => exec([
    'pr', 'list', '--repo', fullName, '--state', 'open', '--json', 'number,headRefName,files,changedFiles', '--limit', String(PULL_LIMIT),
  ]), pullRequestsOf));
  if (pulls !== undefined) refusals.push(...pullRequestRefusals(pulls));

  const issues = viewer === undefined ? undefined : attempt(refusals, () => scanIssues(exec, board, viewer));
  const observed = issues !== undefined && project !== undefined ? observe(issues, cards, project, refusals) : undefined;

  return { viewer, repositoryId: repository?.id, labelIds, project, observed };
}

const headBranch = (run) => {
  try {
    return run(['symbolic-ref', '--short', 'HEAD']).trim();
  } catch {
    return null;
  }
};

// The job/<N> branches, sorted by number, that this clone and origin each hold.
function jobNames(run) {
  const refs = jobRefs(run);
  const names = (claims) => [...claims.keys()].sort((a, b) => a - b).map((number) => `job/${number}`);
  return { local: names(refs.local), origin: names(refs.remote) };
}

// The repository's side: what the move would overwrite or collide with, and the facts the switch compares again.
function readRepository(run, refusals) {
  const git = (...args) => {
    try {
      return run(args);
    } catch (error) {
      throw new Error(`git ${args.join(' ')} failed: ${/** @type {Error} */ (error).message}`);
    }
  };

  const status = attempt(refusals, () => {
    const found = git(...STATUS_ARGS, CARDS_DIR, CONFIG_PATH, TEMP_PATH);
    for (const line of found.split('\n').filter(Boolean)) {
      refusals.push(`${line.slice(3)} is not clean (git status shows "${line}"); commit, restore or delete it, then run again`);
    }
    return found;
  });

  const main = attempt(refusals, () => {
    let tip;
    try {
      tip = run(['rev-parse', '--verify', '--quiet', MAIN_REF]).trim();
    } catch {
      throw new Error('origin/main is missing; run: git fetch origin main');
    }
    for (const path of git('diff', '--name-only', MAIN_REF, 'HEAD', '--', CARDS_DIR, CONFIG_PATH).split('\n').filter(Boolean)) {
      refusals.push(`${path} differs between origin/main and HEAD; the move needs the cards and the configuration as published`);
    }
    const origin = originMain(git(...ORIGIN_MAIN_ARGS));
    if (origin !== tip) throw new Error(`origin/main is stale: this clone has ${tip}, origin has ${origin || 'no main'}; run: git fetch origin main`);
    return origin;
  });

  const jobs = attempt(refusals, () => {
    const found = jobNames(run);
    for (const name of new Set([...found.local, ...found.origin])) {
      const places = [found.local.includes(name) && 'locally', found.origin.includes(name) && 'on origin'].filter(Boolean).join(' and ');
      refusals.push(`${name} exists ${places}: a claim is in flight, and the move waits until it is merged or released (see "Releasing a claim" in docs/MARKDOWN-CARDS.md)`);
    }
    return found;
  });

  const head = attempt(refusals, () => {
    const branch = headBranch(run);
    if (branch === null) refusals.push('HEAD is detached; run the move on a branch cut from origin/main, such as cards/<slug>');
    else if (branch === 'main') refusals.push('HEAD is on main; run the move on a branch cut from origin/main, such as cards/<slug>');
    return { object: git('rev-parse', 'HEAD').trim(), branch };
  });

  return { status, jobs, head, main };
}

function cardFiles(target) {
  let names;
  try {
    names = readdirSync(join(target, CARDS_DIR));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return {};
    throw error;
  }
  // An entry that is not a regular file is never read, and stands as null, which no card file's bytes equal.
  return Object.fromEntries(names.map((name) => {
    const path = join(target, CARDS_DIR, name);
    return [name, lstatSync(path).isFile() ? readFileSync(path, 'utf8') : null];
  }));
}

// The config is read or replaced only through folders inside the target and only as a regular file, never through a
// link or a special file; throws otherwise.
function checkConfigEntry(target) {
  checkContained(target, CONFIG_PATH);
  const stat = lstatSync(join(target, CONFIG_PATH));
  if (!stat.isFile()) throw new Error(`${CONFIG_PATH} is ${kindOf(stat)}, not a regular file`);
}

// The checks that stop at once; each throws its refusal. Returns what the rest of the check reads.
function groundOf(target, board) {
  if (!isWorkTreeRoot(target, gitEnvironment())) {
    throw new Error(`${target} is not the top folder of a git work tree; name the top folder of a linked cards/<slug> worktree`);
  }
  const run = gitRunner(target);
  if (isIntegrationCheckout(run)) {
    throw new Error(`${target} is the integration checkout, which nothing is written to; run the move in a linked worktree cut from origin/main`);
  }
  checkConfigEntry(target);
  const config = readFileSync(join(target, CONFIG_PATH), 'utf8');
  if (config !== starterBoardConfig({ tracker: 'markdown', owner: board.owner, ownerType: board.ownerType, repository: board.repository })) {
    throw new Error(`${CONFIG_PATH} is not the markdown starter this release writes for ${board.owner}/${board.repository}: it was edited, or the repository is installed from another release; run move-cards from the release the repository is installed at`);
  }
  return { run, config, cards: readCards(target), files: cardFiles(target) };
}

/**
 * What the move needs, once GitHub and the repository were read without a refusal: every read GitHub made holds a value.
 * @typedef {{ snapshot: Record<string, unknown>, cards: ReturnType<typeof readCards> } & { [Key in keyof GithubRead]-?: Exclude<GithubRead[Key], undefined> }} Admitted
 * @typedef {ReturnType<typeof readGithub>} GithubRead
 */

/** @returns {{ refusals: string[], admitted?: Admitted }} */
export function preflight({ target, board, exec }) {
  let ground;
  try {
    ground = groundOf(target, board);
  } catch (error) {
    return { refusals: [/** @type {Error} */ (error).message] };
  }
  const { run, config, cards, files } = ground;
  const refusals = [];
  const { status, jobs, head, main } = readRepository(run, refusals);
  refusals.push(...cardGraphRefusals(cards));
  const github = readGithub(exec, board, cards, refusals);
  if (refusals.length > 0) return { refusals };
  return { refusals, admitted: /** @type {Admitted} */ ({ snapshot: { cards: files, config, head, status, jobs, main }, cards, ...github }) };
}

// ---- the move -----------------------------------------------------------------------------------------------------

// GitHub asks for a pause of at least one second between mutative requests.
const waitOneSecond = () => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
};

// The marker line, then the card's body, then its comments, each part apart from the next by a blank line.
export function issueBody(card) {
  const comments = card.comments.map(({ heading, text }) => (text === '' ? `### ${heading}` : `### ${heading}\n${text}`));
  return [markerLine(card.number), card.body, ...(comments.length === 0 ? [] : ['## Comments', ...comments])]
    .filter((part) => part !== '')
    .join('\n\n');
}

// The writes GitHub still owes the cards, in the order the move makes them: { write, card } with `field` and `value`
// for a field, and `blocker` (a card number) for a blocker. `observed` is preflight's, by card number.
export function reconcile(cards, observed) {
  const owed = [];
  for (const card of cards.values()) {
    const issue = observed[card.number];
    const owe = (write, details = {}) => owed.push({ write, card: card.number, ...details });
    if (issue === undefined) owe('create');
    else if (issue.title !== card.title || issue.body !== issueBody(card)) owe('update');
    if (!issue?.labels.includes(KIND_LABELS[card.kind])) owe('label');
    if (!issue?.item) owe('item');
    if (issue?.item?.status !== card.status) owe('field', { field: STATUS_FIELD, value: card.status });
    if (issue?.item?.routing !== card.routing) owe('field', { field: ROUTING_FIELD, value: card.routing });
    if (card.parent !== null && (issue === undefined || issue.parent !== observed[card.parent]?.number)) owe('parent');
    for (const blocker of card.blockedBy) {
      if (!issue?.blockedBy.includes(observed[blocker]?.number)) owe('blocker', { blocker });
    }
    const closed = issue?.state === 'CLOSED';
    if (card.status === DONE && !closed) owe('close');
    else if (card.status !== DONE && closed) owe('reopen');
  }
  return owed.sort((a, b) => WRITE_ORDER.indexOf(a.write) - WRITE_ORDER.indexOf(b.write));
}

const describeWrite = ({ write, card, field, value, blocker }) => `card ${card}'s ${write}${field === undefined ? '' : ` of ${field} to ${value}`}${blocker === undefined ? '' : ` by card ${blocker}`}`;

// Makes the owed writes in order, each straight after a pause. `moved` maps a card number to its issue's
// { id, number, item } and learns the identities each create and each board item return. `context.creating` names the
// card whose create was begun and not yet confirmed: it is set before the body file is written and the pause, so the
// create may not have been sent, and if it was, GitHub may have made its issue without the move learning of it.
function makeWrites(context, owed) {
  const { exec, pause, admitted, project, moved } = context;
  const folder = mkdtempSync(join(tmpdir(), 'fabraik-move-'));
  const bodyFile = join(folder, 'body.md');
  const removeFolder = () => rmSync(folder, { recursive: true, force: true });
  try {
    for (const action of owed) {
      const card = admitted.cards.get(action.card);
      const issue = moved.get(card.number);
      /**
       * @template [T=undefined]
       * @param {string} name
       * @param {string} document
       * @param {Record<string, unknown>} values
       * @param {{ body?: boolean, shape?: (reply: any) => T }} [options] any because the reply is whatever GitHub sent, which `shape` judges
       * @returns {T}
       */
      const send = (name, document, values, { body = false, shape = /** @type {(reply: any) => T} any because the reply is whatever GitHub sent, which `shape` judges */ (/** @type {unknown} */ (() => undefined)) } = {}) => {
        if (body) writeFileSync(bodyFile, issueBody(card));
        pause();
        return read(`${name} for card ${card.number}`, () => graphql(exec, document, values, body ? ['-F', `body=@${bodyFile}`] : []), shape);
      };
      switch (action.write) {
        case 'create': {
          context.creating = card.number;
          const made = send('MoveCreateIssue', CREATE_ISSUE, { repositoryId: admitted.repositoryId, title: card.title }, {
            body: true,
            shape: (reply) => {
              const found = reply?.data?.createIssue?.issue;
              expect(isText(found?.id) && isNumber(found.number), 'the reply holds no issue id and number');
              return /** @type {{ id: string, number: number }} */ (found);
            },
          });
          moved.set(card.number, { id: made.id, number: made.number, item: null });
          context.creating = undefined;
          break;
        }
        case 'update':
          send('MoveUpdateIssue', UPDATE_ISSUE, { id: issue.id, title: card.title }, { body: true });
          break;
        case 'label':
          send('MoveAddLabel', ADD_LABEL, { labelableId: issue.id, labelId: admitted.labelIds[KIND_LABELS[card.kind]] });
          break;
        case 'item':
          issue.item = send('MoveAddItem', ADD_ITEM, { projectId: project.id, contentId: issue.id }, {
            shape: (reply) => {
              const id = reply?.data?.addProjectV2ItemById?.item?.id;
              expect(isText(id), 'the reply holds no item id');
              return /** @type {string} */ (id);
            },
          });
          break;
        case 'field': {
          const field = project.fields.nodes.find(({ name }) => name === action.field);
          const optionId = field.options.find(({ name }) => name === action.value).id;
          send(`MoveSetField of ${action.field}`, SET_FIELD, { projectId: project.id, itemId: issue.item, fieldId: field.id, optionId });
          break;
        }
        case 'parent':
          send('MoveAddSubIssue', ADD_SUB_ISSUE, { issueId: moved.get(card.parent).id, subIssueId: issue.id });
          break;
        case 'blocker':
          send('MoveAddBlockedBy', ADD_BLOCKED_BY, { issueId: issue.id, blockingIssueId: moved.get(action.blocker).id });
          break;
        case 'close':
          send('MoveCloseIssue', CLOSE_ISSUE, { issueId: issue.id, stateReason: 'COMPLETED' });
          break;
        case 'reopen':
          send('MoveReopenIssue', REOPEN_ISSUE, { issueId: issue.id });
          break;
      }
    }
  } catch (error) {
    try {
      removeFolder();
    } catch (removal) {
      /** @type {Error} */ (error).message += `; removing ${folder} also failed: ${/** @type {Error} */ (removal).message}`;
    }
    throw error;
  }
  try {
    removeFolder();
  } catch (removal) {
    /** @type {Error} */ (removal).message = `removing ${folder} failed after the writes: ${/** @type {Error} */ (removal).message}`;
    throw removal;
  }
}

// GitHub read back after the writes: every write held, and nothing there disagrees with the cards.
function checkWritesHeld({ exec, board, admitted, project }) {
  const conflicts = [];
  const observed = observe(scanIssues(exec, board, admitted.viewer), admitted.cards, project, conflicts);
  if (conflicts.length > 0) throw new Error(`GitHub disagrees with the cards after the writes: ${conflicts.join('; ')}`);
  const owed = reconcile(admitted.cards, observed);
  if (owed.length > 0) throw new Error(`GitHub did not keep every write; it still lacks ${owed.map(describeWrite).join(', ')}`);
}

const SNAPSHOT_PARTS = {
  cards: 'the card files',
  config: 'the board configuration',
  head: 'HEAD',
  status: 'the git status of the cards and the board configuration',
  jobs: 'the job branches',
  main: "origin's main",
};

// The containment check again, before the switch reads or replaces the config. Its own message is not passed on: the
// advice it gives an install, to remove a linked folder, would remove the config here.
function recheckConfigEntry(target) {
  try {
    checkConfigEntry(target);
  } catch {
    throw new Error(`${CONFIG_PATH} is no longer a regular file reached only through folders inside the repository, so nothing was read through it or replaced`);
  }
}

// Replaces the config with the GitHub starter for project `number`, only while the repository and origin's main are as
// preflight admitted them. The status compared leaves out the temporary path: an entry there is met by the exclusive
// create, which leaves it as it is.
function switchConfig(target, board, snapshot, number) {
  recheckConfigEntry(target);
  const run = gitRunner(target);
  const now = {
    cards: cardFiles(target),
    config: readFileSync(join(target, CONFIG_PATH), 'utf8'),
    head: { object: run(['rev-parse', 'HEAD']).trim(), branch: headBranch(run) },
    status: run([...STATUS_ARGS, CARDS_DIR, CONFIG_PATH]),
    jobs: jobNames(run),
    main: originMain(run(ORIGIN_MAIN_ARGS)),
  };
  const changed = Object.keys(SNAPSHOT_PARTS).filter((part) => !isDeepStrictEqual(now[part], snapshot[part]));
  if (changed.length > 0) {
    throw new Error(`${changed.map((part) => SNAPSHOT_PARTS[part]).join(', ')} changed during the move, so the board configuration was not replaced`);
  }
  recheckConfigEntry(target);
  const temporary = join(target, TEMP_PATH);
  try {
    writeFileSync(temporary, starterBoardConfig({ owner: board.owner, ownerType: board.ownerType, repository: board.repository, project: number }), { flag: 'wx' });
    renameSync(temporary, join(target, CONFIG_PATH));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') throw new Error(`${TEMP_PATH} already exists, so the board configuration was not replaced and that entry was left as it was; move it aside`);
    try {
      rmSync(temporary, { force: true });
    } catch (removal) {
      /** @type {Error} */ (error).message += `; removing ${TEMP_PATH} also failed: ${/** @type {Error} */ (removal).message}`;
    }
    throw error;
  }
}

// `unconfirmed` is the card whose create the run stopped in, if it stopped in one.
function reportStopped(log, cause, moved, created, unconfirmed) {
  const onGithub = [...moved].sort(([a], [b]) => a - b).map(([card, { number }]) => `card ${card} is #${number}`);
  log(`The move stopped before it finished: ${cause.replace(/\.$/, '')}.`);
  if (onGithub.length > 0) log(`On GitHub so far: ${onGithub.join(', ')}.`);
  else if (unconfirmed === undefined) log('No card is on GitHub yet.');
  if (unconfirmed !== undefined) log(`GitHub may have made an issue for card ${unconfirmed} without confirming it.`);
  log('This run changed neither the cards nor the board configuration.');
  log(`Put the cause right and run the same command again, from the same account: it finds the issues made so far by their first line and makes none of them twice.${
    created === undefined ? '' : ` This run created project ${created}, so answer "project": ${created} in place of "create": true.`}`);
}

export function runMove({ target, board, exec, log, pause = waitOneSecond }) {
  const { refusals, admitted } = preflight({ target, board, exec });
  if (admitted === undefined) {
    log('The move was refused and nothing was written:');
    for (const refusal of refusals) log(`- ${refusal}`);
    return 1;
  }
  const moved = new Map(Object.entries(admitted.observed).map(([card, { id, number, item }]) => [Number(card), { id, number, item: item?.id ?? null }]));
  let created;
  let context;
  let project = admitted.project;
  try {
    if (project === null) {
      created = createBoard(exec, { owner: board.owner, ownerType: board.ownerType, title: board.repository });
      try {
        project = acceptedBoard(exec, { owner: board.owner, ownerType: board.ownerType, project: created });
      } catch (error) {
        // acceptedBoard's "nothing was written" is untrue here: the board exists, so the cause is reported without it.
        throw new Error(`The board was created but could not be read back: ${/** @type {Error} */ (/** @type {Error} */ (error).cause).message}`);
      }
    }
    context = { exec, pause, board, admitted, project, moved };
    makeWrites(context, reconcile(admitted.cards, admitted.observed));
    checkWritesHeld(context);
    switchConfig(target, board, admitted.snapshot, project.number);
  } catch (error) {
    if (error instanceof HalfCreatedBoardError) log(error.message);
    else reportStopped(log, /** @type {Error} */ (error).message, moved, created, context?.creating);
    return 4;
  }

  for (const card of admitted.cards.values()) log(`card ${card.number} is #${/** @type {{ number: number }} */ (moved.get(card.number)).number} (${card.status})`);
  const hasCards = admitted.cards.size > 0;
  const steps = [
    ...(hasCards ? [`Remove the cards in the move's own commit: git rm -r -q ${CARDS_DIR}`] : []),
    'Edit the "The tracker", "Triage labels" and "When a skill says publish" sections of docs/ISSUE-TRACKER.md for the GitHub board.',
    `Commit on this branch and open a pull request${hasCards ? ' whose description carries the card lines above' : ''}.`,
    'File or move no cards until that pull request merges.',
  ];
  log(`The board configuration now names project ${project.number}. Next:`);
  steps.forEach((step, at) => log(`${at + 1}. ${step}`));
  return 0;
}
