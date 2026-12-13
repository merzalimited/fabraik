// board-portability.test.mjs — the adoption contract for the board toolkit.
// Run: node --test scripts/lib/board-portability.test.mjs
//
// Another repository adopts the toolkit by copying exactly the toolkit's named files
// (TOOLKIT_LIB and CLI_ENTRY_POINTS in board-toolkit-copy.mjs) unchanged and editing only
// board-config.mjs. These tests do exactly that through copyToolkit into a temp directory and
// import the copies, so each test runs against fresh module instances wired to the literal
// config written here, never to this repository's own board-config.mjs. An incomplete
// TOOLKIT_LIB fails these tests at import, the same way it would fail a real adopter.
//
// Price tag: recurring cost is roughly 8 s per suite run, measured on Linux (one temp-directory copy
// of the toolkit per test, the spawned board CLI processes, plus the markdown tests' temporary
// repositories and the commands that fill them; the markdown lifecycle test alone is about 2.3 s, with
// three clones and about 45 spawned commands).
// Removal condition: retire it when the board toolkit is no longer copied into another
// repository.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installFakeGh } from './fake-gh.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { CARDS_DIR } from './board-markdown.mjs';
import { readDetails } from './board-read.mjs';
// Request routing and the empty issue walk only, which read no board configuration.
import { boardRequestKind, issuesPage } from './board-fixtures.mjs';
import { CONFIG_TAIL, GITHUB_KIND_TYPES_TEST_CONFIG, GITHUB_TEST_CONFIG as USER_CONFIG, MARKDOWN_TEST_CONFIG, copyToolkit } from './board-toolkit-copy.mjs';

const ORGANISATION_CONFIG = `export const BOARD_OWNER = 'acme-org';
export const BOARD_OWNER_TYPE = 'organization';
export const BOARD_PROJECT_NUMBER = 7;
export const BOARD_REPOSITORY = 'widgets';
${CONFIG_TAIL}`;

// Each --intake run writes its card files into a folder of its own, outside the install, removed when the file ends.
const intakeFolders = [];
function newIntakeFolder() {
  const folder = mkdtempSync(join(tmpdir(), 'board-portability-intake-'));
  intakeFolders.push(folder);
  return folder;
}
after(() => intakeFolders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function adoptToolkit(t, configSource) {
  const toolkit = copyToolkit(configSource);
  t.after(toolkit.cleanup);
  return toolkit.root;
}

// A board with no routing field.
const NO_ROUTING_CONFIG = `export const BOARD_OWNER = 'acme-org';
export const BOARD_OWNER_TYPE = 'organization';
export const BOARD_PROJECT_NUMBER = 7;
export const BOARD_REPOSITORY = 'widgets';
export const STATUS_OPTIONS = ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done'];
export const PICKABLE_STATUSES = ['Backlog', 'Ready'];
export const WAIT_STATUSES = ['Awaiting push'];
export const TERMINAL_STATUSES = ['Done'];
export const ROUTING_FIELD = null;
export const ROUTING_OPTIONS = [];
export const KIND_LABELS = { epic: 'epic', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' };
export const PARKED_LANE = null;
`;

const load = (root, path) => import(pathToFileURL(join(root, 'scripts', path)).href);

const OPTIONS_BY_FIELD = {
  Status: ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done'],
  Workstream: ['Go-to-market', 'Product', 'Platform'],
  Lane: ['Ours', 'To Sebastiano'],
};

// Answers every read and write the toolkit sends, keying the project-rooted responses
// under `rootKey` the way GitHub would, and records every command it is handed. An
// unanticipated query throws, so a new query surfaces as a failure, not a guessed answer.
// `currentValues` is card #11's value per field, read back through the issue-item query;
// a field it omits carries no value, which GitHub returns as null.
function recordingGh(rootKey, boardPage, currentValues = { Status: 'Ready' }, issueItemReply) {
  const sent = [];
  const exec = (args) => {
    sent.push(args);
    if (args[0] === 'project' && args[1] === 'item-edit') return '';
    const query = args.find((arg) => arg.startsWith('query=')).slice('query='.length);
    // The repository issue walk finds no card the listing lacks.
    if (['issues', 'closedIssues'].includes(boardRequestKind(args))) return JSON.stringify([issuesPage([])]);
    if (args.includes('--paginate')) return JSON.stringify([boardPage]);
    const field = query.match(/field\(name:"([^"]+)"\)/);
    if (field) {
      const options = OPTIONS_BY_FIELD[field[1]].map((name) => ({ id: `opt-${name}`, name }));
      return JSON.stringify({ data: { [rootKey]: { projectV2: { id: 'PVT_adopted', field: { id: `F_${field[1]}`, options } } } } });
    }
    const valueField = query.match(/value: fieldValueByName\(name: "([^"]+)"\)/);
    if (query.includes('projectItems(first:20)')) {
      const current = valueField ? currentValues[valueField[1]] : null;
      const nodes = [{ id: 'PVTI_11', isArchived: false, project: { number: boardPage.data[rootKey].projectV2.number, owner: { login: boardPage.data[rootKey].login } }, value: current ? { name: current } : null }];
      return JSON.stringify(issueItemReply(nodes, { issueId: 'I_11' }));
    }
    if (query.includes('subIssues')) {
      return JSON.stringify({ data: { repository: { issue: { subIssues: { totalCount: 0, nodes: [] } } } } });
    }
    if (query.includes('addProjectV2ItemById')) return JSON.stringify({ data: { addProjectV2ItemById: { item: { id: 'PVTI_11' } } } });
    if (query.includes('updateProjectV2ItemFieldValue')) {
      return JSON.stringify({ data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'PVTI_11' } } } });
    }
    throw new Error(`unanticipated gh call: ${args.join(' ')}`);
  };
  return { exec, sent };
}

async function boardPageFor(root) {
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  return leanBoardPage([
    leanNode({ id: 'PVTI_11', content: { __typename: 'Issue', number: 11, title: 'Adopted card', labels: ['task'] }, status: 'Ready', routing: 'Product' }),
  ]);
}

// Drives every read and write entry point the toolkit exports, each through its own
// recorder, and returns what each one sent.
async function driveEveryPath(root, rootKey) {
  const page = await boardPageFor(root);
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const silent = { log() {}, error() {} };
  const { moveCards } = await load(root, 'lib/board-move.mjs');
  const { main: boardAdd } = await load(root, 'board-add.mjs');
  const { main: verifyPublish } = await load(root, 'verify-issue-publish.mjs');
  await load(root, 'board-move.mjs');

  const move = recordingGh(rootKey, page, undefined, issueItemReply);
  assert.deepEqual(moveCards([{ issueNumber: 11, statusName: 'Done' }], move.exec), [
    { issueNumber: 11, statusName: 'Done', skipped: false, cleared: false },
  ]);
  const add = recordingGh(rootKey, page, undefined, issueItemReply);
  assert.equal(boardAdd(['11', 'Ready', 'Product'], { ghExec: add.exec, output: silent }), 0);
  const verify = recordingGh(rootKey, page, undefined, issueItemReply);
  assert.equal(verifyPublish(['11'], { ghExec: verify.exec, output: silent }), 0);
  return { move: move.sent, add: add.sent, verify: verify.sent };
}

// Every project-rooted query in every path starts from the configured owner root, and
// each path sent at least one, so the assertion can never pass on an empty list.
function assertProjectRoot(sentByPath, expectedRoot, forbiddenRoot) {
  for (const [path, sent] of Object.entries(sentByPath)) {
    const args = sent.flat();
    assert.equal(args.some((arg) => arg.includes(forbiddenRoot)), false, `${path} sent ${forbiddenRoot}: ${args.join(' ')}`);
    const projectRooted = args.filter((arg) => arg.includes('projectV2('));
    assert.ok(projectRooted.length > 0, `${path} sent no project-rooted query`);
    for (const query of projectRooted) assert.ok(query.includes(`${expectedRoot} {`), `${path}: ${query}`);
  }
}

test('an organisation-configured board read queries the organization root and parses the organisation-keyed page', async (t) => {
  const root = adoptToolkit(t, ORGANISATION_CONFIG);
  const { fetchBoard } = await load(root, 'lib/board.mjs');
  const { exec, sent } = recordingGh('organization', await boardPageFor(root));

  const items = fetchBoard(exec);

  assert.deepEqual(items.map((i) => [i.content.number, i.status, i.routing]), [[11, 'Ready', 'Product']]);
  assert.equal(sent.filter((args) => boardRequestKind(args) === 'board').length, 1);
  const query = sent[0].find((arg) => arg.startsWith('query='));
  assert.ok(query.includes('organization(login:"acme-org") { login projectV2(number:7)'), query);
  assert.equal(query.includes('user('), false, query);
});

test('an organisation-configured reader handed a user-keyed page fails loud naming the configured owner type', async (t) => {
  const root = adoptToolkit(t, ORGANISATION_CONFIG);
  const { fetchBoard } = await load(root, 'lib/board.mjs');
  const { data: { organization } } = await boardPageFor(root);
  const { exec } = recordingGh('organization', { data: { user: organization } });

  assert.throws(() => fetchBoard(exec), /board page carried no organization data/);
});

test('every board read and write an organisation-configured toolkit sends is rooted at the organisation, never at a user', async (t) => {
  const root = adoptToolkit(t, ORGANISATION_CONFIG);
  assertProjectRoot(await driveEveryPath(root, 'organization'), 'organization(login:"acme-org")', 'user(');
});

test('a user-owned config still roots every board query at user(login:"example-owner")', async (t) => {
  const root = adoptToolkit(t, USER_CONFIG);
  assertProjectRoot(await driveEveryPath(root, 'user'), 'user(login:"example-owner")', 'organization(');
});

function recordingOutput() {
  /** @type {{ log: string[], error: string[] }} */
  const lines = { log: [], error: [] };
  return { lines, log: (line) => lines.log.push(line), error: (line) => lines.error.push(line) };
}

const issue = (number) => ({ __typename: 'Issue', number, title: `Card ${number}` });

// The drift rows the copied scan produces for `nodes`, read through the copied board read.
async function scanRows(root, rootKey, nodes) {
  const { CONFIGURED_KINDS, fetchBoard } = await load(root, 'lib/board.mjs');
  const { scanBoard } = await load(root, 'lib/board-rules.mjs');
  const { leanBoardPage } = await load(root, 'lib/board-fixtures.mjs');
  const { exec } = recordingGh(rootKey, leanBoardPage(nodes));
  return scanBoard(fetchBoard(exec), CONFIGURED_KINDS).drifted.map((row) => [row.number, row.reason]);
}

test('with no routing field, a card with a Status is fielded and a card without one is missing Status only', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  assert.deepEqual(leanBoardPage([]).data.organization.projectV2.fields.nodes.map((f) => f.name), ['Title', 'Status']);

  const rows = await scanRows(root, 'organization', [
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
    leanNode({ id: 'PVTI_12', content: issue(12) }),
  ]);

  assert.deepEqual(rows, [[12, 'card missing Status — set the field(s); item-add leaves them empty']]);
});

test('with no routing field, a whole board of Status-only cards is clean, with no board-wide missing-field summary', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { CONFIGURED_KINDS, fetchBoard } = await load(root, 'lib/board.mjs');
  const { scanBoard } = await load(root, 'lib/board-rules.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const nodes = Array.from({ length: 30 }, (_, i) => leanNode({ id: `PVTI_${i + 1}`, content: issue(i + 1), status: 'Ready' }));
  const { exec } = recordingGh('organization', leanBoardPage(nodes));

  const { drifted, unreadable } = scanBoard(fetchBoard(exec), CONFIGURED_KINDS);

  assert.deepEqual(drifted, []);
  assert.deepEqual(unreadable, []);
});

test('with no routing field, board-add takes an issue number and a Status only', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { main } = await load(root, 'board-add.mjs');
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const { exec, sent } = recordingGh('organization', await boardPageFor(root), undefined, issueItemReply);
  const output = recordingOutput();

  assert.equal(main(['12', 'Backlog'], { ghExec: exec, output }), 0);
  const fieldNames = sent.flat().map((arg) => arg.match(/field\(name:"([^"]+)"\)/)?.[1]).filter(Boolean);
  assert.deepEqual(fieldNames, ['Status']);
  assert.equal(sent.flat().some((arg) => arg.includes('Workstream')), false);
  assert.deepEqual(output.lines, {
    log: ['board-add: #12 on the board (item PVTI_11)', 'board-add: Status = Backlog'],
    error: [],
  });

  const rejected = recordingOutput();
  assert.equal(main(['12', 'Backlog', 'Product'], { ghExec: exec, output: rejected }), 1);
  assert.deepEqual(rejected.lines.error, ['board-add: usage: node scripts/board-add.mjs <issue#> <Status>\n       node scripts/board-add.mjs --help   prints the modes, with no board read']);
});

test('with no routing field, the publish verifier checks Status only', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { fetchBoard } = await load(root, 'lib/board.mjs');
  const { verifyIssuePublication } = await load(root, 'lib/issue-publish.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([leanNode({ id: 'PVTI_11', content: { ...issue(11), labels: ['task'] }, status: 'Ready' })]);
  const { exec } = recordingGh('organization', page);

  const lines = verifyIssuePublication(['11'], { fetchBoard, ghExec: exec });

  assert.equal(lines[1], 'issue-publish: Statuses verified for #11.');
});

test('with no routing field, board-move names a board-add command that takes a Status only for an issue not on the board', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { moveCards } = await load(root, 'lib/board-move.mjs');
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const offBoard = issueItemReply([{ id: 'x', isArchived: false, project: { number: 8, owner: { login: 'acme-org' } }, value: null }]);
  const { exec } = recordingGh('organization', await boardPageFor(root));
  assert.throws(() => moveCards([{ issueNumber: 999, statusName: 'Ready' }], (args) =>
    args[3]?.includes('projectItems') ? offBoard : exec(args)), (error) => {
    assert.equal(/** @type {Error & { cause: Error }} */ (error).cause.message, 'issue #999 is not on the board — add it with a Status: node scripts/board-add.mjs 999 <Status>');
    return true;
  });
});

test('with no routing field, the pick view prints each card with no Unfielded group heading', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { fetchBoard, formatGrouped } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_12', content: issue(12), status: 'Backlog' }),
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
  ]);

  const view = formatGrouped(fetchBoard(recordingGh('organization', page).exec));

  assert.equal(view, '#11 [Ready] Card 11\n    —\n#12 [Backlog] Card 12\n    —');
  assert.equal(view.includes('Unfielded'), false, view);
  assert.equal(view.includes('──'), false, view);
});

test('with no routing field, board-add names a Status-only retry command when the Status update fails after the add', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { main } = await load(root, 'board-add.mjs');
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const { exec: answer } = recordingGh('organization', await boardPageFor(root), undefined, issueItemReply);
  const unset = { data: { node: { fieldValues: { totalCount: 0, nodes: [] } } } };
  const exec = (args) => {
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (query.includes('updateProjectV2ItemFieldValue')) throw new Error('HTTP 502');
    if (query.includes('node(id:')) return JSON.stringify(unset);
    return answer(args);
  };
  const output = recordingOutput();

  assert.equal(main(['12', 'Backlog'], { ghExec: exec, output }), 1);
  assert.equal(output.lines.error.length, 1);
  assert.ok(
    output.lines.error[0].includes("safely re-run the whole command: node scripts/board-add.mjs 12 'Backlog' — HTTP 502"),
    output.lines.error[0],
  );
  assert.equal(output.lines.error[0].includes('undefined'), false, output.lines.error[0]);
});

test('with no routing field, an unreadable card with a Status is reported as unread and does not fail the scan', async (t) => {
  const root = adoptToolkit(t, NO_ROUTING_CONFIG);
  const { CONFIGURED_KINDS, fetchBoard } = await load(root, 'lib/board.mjs');
  const { scanBoard, scanOutcome } = await load(root, 'lib/board-rules.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const outcome = (node) => scanOutcome({ ...scanBoard(fetchBoard(recordingGh('organization', leanBoardPage([node])).exec), CONFIGURED_KINDS), closeout: false });

  assert.deepEqual(outcome(leanNode({ id: 'PVTI_11', content: null, status: 'Ready' })), {
    lines: [
      '⚠ BOARD READ INCOMPLETE — card(s) whose content did not resolve on this read:',
      'PVTI_11 [Ready] (no title) — card content could not be read on this scan — nothing is known about it, including whether it drifted; re-run the read',
      'board: no drift found, but 1 card(s) could not be read — this scan did not cover the whole board.',
    ],
    exitCode: 0,
  });
  assert.equal(outcome(leanNode({ id: 'PVTI_11', content: null })).exitCode, 1);
});

test('with a Workstream configured, a card missing it is still reported and board-add still requires it', async (t) => {
  const root = adoptToolkit(t, USER_CONFIG);
  const { leanNode } = await load(root, 'lib/board-fixtures.mjs');

  const rows = await scanRows(root, 'user', [leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' })]);
  assert.deepEqual(rows, [[11, 'card missing Workstream — set the field(s); item-add leaves them empty']]);

  const { main } = await load(root, 'board-add.mjs');
  const { exec, sent } = recordingGh('user', await boardPageFor(root));
  const output = recordingOutput();
  assert.equal(main(['12', 'Backlog'], { ghExec: exec, output }), 1);
  assert.deepEqual(output.lines.error, ['board-add: usage: node scripts/board-add.mjs <issue#> <Status> <Workstream>\n       node scripts/board-add.mjs --help   prints the modes, with no board read']);
  assert.deepEqual(sent, []);
});

// A board with no routing field and a parked lane.
const PARKED_CONFIG = `export const BOARD_OWNER = 'acme-org';
export const BOARD_OWNER_TYPE = 'organization';
export const BOARD_PROJECT_NUMBER = 7;
export const BOARD_REPOSITORY = 'widgets';
export const STATUS_OPTIONS = ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done'];
export const PICKABLE_STATUSES = ['Backlog', 'Ready'];
export const WAIT_STATUSES = ['Awaiting push'];
export const TERMINAL_STATUSES = ['Done'];
export const ROUTING_FIELD = null;
export const ROUTING_OPTIONS = [];
export const KIND_LABELS = { epic: 'epic', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' };
export const PARKED_LANE = { field: 'Lane', option: 'To Sebastiano' };
`;

// The fake `gh` the copied CLIs are spawned against. It answers the single-process board
// walk from FAKE_BOARD and the repository issue walk with one empty page, telling them apart
// as board-cli.test.mjs's does, and, only when FAKE_LANE is set, the
// Lane field query, the item query of each issue FAKE_LANE.items holds, and item-edit
// writes. Anything else fails loud. With FAKE_GH_CALLS set it logs each argv as a JSON line.
const fakeGh = installFakeGh('board-portability-cli-', `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
if (process.env.FAKE_GH_CALLS) appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');
const query = args.find((arg) => arg.startsWith('query=')) ?? '';
const lane = process.env.FAKE_LANE ? JSON.parse(process.env.FAKE_LANE) : null;
const itemReply = lane?.items[query.match(/issue\\(number:(\\d+)\\)/)?.[1]];
import(${JSON.stringify(new URL('./board-fixtures.mjs', import.meta.url).href)}).then(({ boardRequestKind }) => {
  if (['issues', 'closedIssues'].includes(boardRequestKind(args))) {
    process.stdout.write(process.env.FAKE_ISSUES);
  } else if (args[0] === 'api' && args[1] === 'graphql' && args.includes('--paginate') && args.includes('--slurp')) {
    process.stdout.write(process.env.FAKE_BOARD);
  } else if (lane && args[0] === 'project' && args[1] === 'item-edit') {
    // A successful write prints nothing the caller reads.
  } else if (lane && query.includes('field(name:"Lane")')) {
    process.stdout.write(JSON.stringify(lane.field));
  } else if (itemReply) {
    process.stdout.write(JSON.stringify(itemReply));
  } else {
    process.stderr.write('unexpected gh invocation: ' + args.join(' '));
    process.exitCode = 2;
  }
});
`);
after(() => fakeGh.cleanup());

// Spawned by its real path: the CLI runs main() only when argv[1] resolves to its own
// module URL, and the temp directory can sit behind a symlink (macOS /var → /private/var).
function runCopiedBoard(root, page, args = [], env = {}) {
  return spawnSync(process.execPath, [realpathSync(join(root, 'scripts', 'board.mjs')), ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: fakeGh.env({
      FAKE_BOARD: JSON.stringify([page]),
      FAKE_ISSUES: JSON.stringify([issuesPage([])]),
      ...env,
    }),
  });
}

test('a parked card keeps its Ready column but is never pickable, and parked() names exactly it', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { fetchBoard, parked, pickable } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
    leanNode({ id: 'PVTI_12', content: issue(12), status: 'Ready', lane: 'To Sebastiano' }),
    leanNode({ id: 'PVTI_13', content: issue(13), status: 'Ready', lane: 'Ours' }),
  ]);
  page.data.organization.projectV2.fields.nodes.find((f) => f.name === 'Lane').options.push({ name: 'Ours' });

  const items = fetchBoard(recordingGh('organization', page).exec);

  assert.deepEqual(pickable(items).map((i) => i.content.number), [11, 13]);
  assert.deepEqual(parked(items).map((i) => [i.content.number, i.status]), [[12, 'Ready']]);
  assert.deepEqual(items.filter((i) => i.status === 'Ready').map((i) => i.content.number), [11, 12, 13]);
});

test('the copied CLI names a parked card on its own line and leaves it out of the pick view', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
    leanNode({ id: 'PVTI_12', content: issue(12), status: 'Ready', lane: 'To Sebastiano' }),
  ]);

  const run = runCopiedBoard(root, page);

  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.split('\n');
  assert.ok(lines.includes('Parked (Lane: To Sebastiano), not pickable: #12'), run.stdout);
  assert.ok(lines.includes('#11 [Ready] Card 11'), run.stdout);
  assert.equal(lines.some((line) => line.startsWith('#12 ')), false, run.stdout);
});

test('parkedLine names the parked cards ascending, numberless last as #?, only for the default pick view', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { fetchBoard, parkedLine, parseBoardArgs } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const read = (nodes) => fetchBoard(recordingGh('organization', leanBoardPage(nodes)).exec);
  const items = read([
    leanNode({ id: 'PVTI_draft', content: { __typename: 'DraftIssue' }, title: 'a draft note', status: 'Backlog', lane: 'To Sebastiano' }),
    leanNode({ id: 'PVTI_30', content: issue(30), status: 'Ready', lane: 'To Sebastiano' }),
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
    leanNode({ id: 'PVTI_12', content: issue(12), status: 'Backlog', lane: 'To Sebastiano' }),
  ]);

  assert.equal(parkedLine(items, parseBoardArgs([])), 'Parked (Lane: To Sebastiano), not pickable: #12, #30, #?');
  assert.equal(parkedLine(items, parseBoardArgs(['--json'])), 'Parked (Lane: To Sebastiano), not pickable: #12, #30, #?');
  assert.equal(parkedLine(items, parseBoardArgs(['--all'])), null);
  assert.equal(parkedLine(items, parseBoardArgs(['--status=Ready'])), null);
  assert.equal(parkedLine(read([leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' })]), parseBoardArgs([])), null);
});

test('the copied CLI under --json keeps stdout a parked-free JSON document and sends the parked line to stderr', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' }),
    leanNode({ id: 'PVTI_12', content: issue(12), status: 'Ready', lane: 'To Sebastiano' }),
  ]);

  const run = runCopiedBoard(root, page, ['--json']);

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout).map((i) => i.number), [11]);
  assert.equal(run.stdout.includes('Parked'), false, run.stdout);
  assert.ok(run.stderr.split('\n').includes('Parked (Lane: To Sebastiano), not pickable: #12'), run.stderr);
});

test('a parked-lane board whose Lane field is missing or lacks the parked option fails loud naming board-config.mjs', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { fetchBoard } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const pageWithLane = (options) => {
    const page = leanBoardPage([leanNode({ id: 'PVTI_11', content: issue(11), status: 'Ready' })]);
    const fields = page.data.organization.projectV2.fields;
    fields.nodes = fields.nodes.filter((f) => f.name !== 'Lane');
    if (options) fields.nodes.push({ name: 'Lane', dataType: 'SINGLE_SELECT', options: options.map((name) => ({ name })) });
    fields.totalCount = fields.nodes.length;
    return page;
  };

  assert.throws(
    () => fetchBoard(recordingGh('organization', pageWithLane(null)).exec),
    /the board has no "Lane" field for PARKED_LANE .*scripts\/lib\/board-config\.mjs/,
  );
  assert.throws(
    () => fetchBoard(recordingGh('organization', pageWithLane(['Ours'])).exec),
    /the board's "Lane" field offers Ours but PARKED_LANE in scripts\/lib\/board-config\.mjs parks "To Sebastiano"/,
  );
});

test('a parked claim with no closing pull request is not reported as stalled; the identical unparked claim is', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { CONFIGURED_KINDS, fetchBoard, normalizeItem } = await load(root, 'lib/board.mjs');
  const { scanBoard } = await load(root, 'lib/board-rules.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const claim = (number) => ({ ...issue(number), assignees: ['acme-dev'] });
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_11', content: claim(11), status: 'In progress', lane: 'To Sebastiano' }),
    leanNode({ id: 'PVTI_12', content: claim(12), status: 'In progress', lane: null }),
  ]);

  const items = fetchBoard(recordingGh('organization', page).exec);

  assert.deepEqual(items.map((i) => [i.content.number, normalizeItem(i).parked]), [[11, true], [12, false]]);
  assert.deepEqual(scanBoard(items, CONFIGURED_KINDS).drifted.map((row) => [row.number, row.reason]), [
    [12, 'claimed in "In progress" but no closing pull request exists — if no session is actively building it, resume it or return it to Ready'],
  ]);
});

test('with no parked lane configured, a card carrying a Lane value is still pickable, not parked, and the CLI prints no parked line', async (t) => {
  const root = adoptToolkit(t, USER_CONFIG);
  const { fetchBoard, normalizeItem, parked, pickable } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  assert.throws(() => leanNode({ status: 'Ready', lane: 'To Sebastiano' }), /configures no PARKED_LANE/);
  const fieldValues = (lane) => [
    { name: 'Ready', field: { name: 'Status' } },
    { name: 'Product', field: { name: 'Workstream' } },
    ...(lane ? [{ name: lane, field: { name: 'Lane' } }] : []),
  ];
  const page = leanBoardPage([
    leanNode({ id: 'PVTI_11', content: issue(11), fieldValues: fieldValues(null) }),
    leanNode({ id: 'PVTI_12', content: issue(12), fieldValues: fieldValues('To Sebastiano') }),
  ]);

  const items = fetchBoard(recordingGh('user', page).exec);
  assert.deepEqual(pickable(items).map((i) => i.content.number), [11, 12]);
  assert.deepEqual(parked(items), []);
  assert.equal('lane' in items[1], false);
  assert.deepEqual(items.map((i) => normalizeItem(i).parked), [false, false]);

  const run = runCopiedBoard(root, page);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes('#12 [Ready] Card 12'), run.stdout);
  assert.equal(`${run.stdout}${run.stderr}`.includes('Parked'), false, run.stdout);
});

// The copied moveLanes against the parked-lane board: every write names the Lane field and
// the parked option by the literal ids the organisation-rooted field query answered with.
async function laneMove(t, currentValues, lane) {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { moveLanes } = await load(root, 'lib/board-move.mjs');
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const gh = recordingGh('organization', await boardPageFor(root), currentValues, issueItemReply);
  const run = () => moveLanes([{ issueNumber: 11, statusName: lane }], gh.exec);
  const edits = () => gh.sent.filter((args) => args[0] === 'project');
  return { run, edits, sent: gh.sent };
}

test('the copied moveLanes parks a card by writing the Lane field id and the parked option id', async (t) => {
  const { run, edits, sent } = await laneMove(t, { Status: 'Ready' }, 'To Sebastiano');

  assert.deepEqual(run(), [{ issueNumber: 11, statusName: 'To Sebastiano', skipped: false, cleared: false }]);
  assert.ok(sent[0].at(-1).includes('organization(login:"acme-org")') && sent[0].at(-1).includes('field(name:"Lane")'), sent[0].at(-1));
  assert.deepEqual(edits(), [[
    'project', 'item-edit', '--id', 'PVTI_11', '--project-id', 'PVT_adopted',
    '--field-id', 'F_Lane', '--single-select-option-id', 'opt-To Sebastiano',
  ]]);
});

test('the copied moveLanes releases a parked card with none by clearing the Lane field, naming no option', async (t) => {
  const { run, edits } = await laneMove(t, { Status: 'Ready', Lane: 'To Sebastiano' }, 'none');

  assert.deepEqual(run(), [{ issueNumber: 11, statusName: 'none', skipped: false, cleared: true }]);
  assert.deepEqual(edits(), [[
    'project', 'item-edit', '--id', 'PVTI_11', '--project-id', 'PVT_adopted', '--field-id', 'F_Lane', '--clear',
  ]]);
});

test('the copied moveLanes writes nothing for a card already in the target lane', async (t) => {
  const { run, edits } = await laneMove(t, { Status: 'Ready', Lane: 'To Sebastiano' }, 'to sebastiano');

  assert.deepEqual(run(), [{ issueNumber: 11, statusName: 'to sebastiano', skipped: true, cleared: false }]);
  assert.deepEqual(edits(), []);
});

test('the copied moveLanes writes nothing when releasing a card whose Lane is already clear', async (t) => {
  const { run, edits } = await laneMove(t, { Status: 'Ready' }, 'None');

  assert.deepEqual(run(), [{ issueNumber: 11, statusName: 'None', skipped: true, cleared: true }]);
  assert.deepEqual(edits(), []);
});

test('the copied moveLanes refuses an unknown lane, listing the Lane options', async (t) => {
  const { run, edits } = await laneMove(t, { Status: 'Ready' }, 'To Nobody');

  assert.throws(run, /unknown Lane "To Nobody" — valid options: Ours, To Sebastiano/);
  assert.deepEqual(edits(), []);
});

test('the copied moveCards never clears Status: none is an unknown Status', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { moveCards } = await load(root, 'lib/board-move.mjs');
  const { exec, sent } = recordingGh('organization', await boardPageFor(root));

  assert.throws(
    () => moveCards([{ issueNumber: 11, statusName: 'none' }], exec),
    /unknown Status "none" — valid options: Backlog, Ready, In progress, Awaiting push, In review, Done/,
  );
  assert.deepEqual(sent.filter((args) => args[0] === 'project'), []);
});

test('the copied board-move CLI parks one card and releases another with --lane, writing each by literal ids', async (t) => {
  const root = adoptToolkit(t, PARKED_CONFIG);
  const { issueItemReply } = await load(root, 'lib/board-fixtures.mjs');
  const item = (id, lane) => issueItemReply([{ id, isArchived: false, project: { number: 7, owner: { login: 'acme-org' } }, value: lane ? { name: lane } : null }]);
  const lane = {
    field: {
      data: {
        organization: {
          projectV2: {
            id: 'PVT_acme',
            field: { id: 'PVTSSF_lane', options: [{ id: 'PVTSSO_ours', name: 'Ours' }, { id: 'PVTSSO_sebastiano', name: 'To Sebastiano' }] },
          },
        },
      },
    },
    items: { 12: item('PVTI_12', null), 13: item('PVTI_13', 'To Sebastiano') },
  };
  const callsFile = fakeGh.newCallsFile();
  writeFileSync(callsFile, '');

  const run = spawnSync(process.execPath, [realpathSync(join(root, 'scripts', 'board-move.mjs')), '--lane', '12:To Sebastiano', '13:none'], {
    encoding: 'utf8',
    timeout: 30_000,
    env: fakeGh.env({ FAKE_LANE: JSON.stringify(lane), FAKE_GH_CALLS: callsFile }),
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, 'board-move: #12 → Lane: To Sebastiano\nboard-move: #13 → Lane cleared\n');
  const calls = readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(calls.filter((args) => args[0] === 'project'), [
    ['project', 'item-edit', '--id', 'PVTI_12', '--project-id', 'PVT_acme', '--field-id', 'PVTSSF_lane', '--single-select-option-id', 'PVTSSO_sebastiano'],
    ['project', 'item-edit', '--id', 'PVTI_13', '--project-id', 'PVT_acme', '--field-id', 'PVTSSF_lane', '--clear'],
  ]);
});

// The markdown tracker, run as a spawned CLI against real temporary repositories: a bare origin
// and a working copy that is the toolkit copy itself, whose root the reader takes from its own
// location. The fake `gh` answers `pr list` only, from FAKE_PULLS keyed by head branch, and logs
// every argv as a JSON line.
const markdownGh = installFakeGh('board-portability-markdown-', `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');
if (args[0] === 'pr' && args[1] === 'list') {
  const head = args[args.indexOf('--head') + 1];
  process.stdout.write(JSON.stringify(JSON.parse(process.env.FAKE_PULLS)[head] ?? []));
} else {
  process.stderr.write('unexpected gh invocation: ' + args.join(' '));
  process.exitCode = 2;
}
`);
after(() => markdownGh.cleanup());

function git(cwd, ...args) {
  const run = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: gitEnvironment(),
  });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

const cardFile = (title, status, extra = []) =>
  [`# ${title}`, '', `Status: ${status}`, 'Kind: task', 'Workstream: Product', ...extra, '', 'Body of the card.', ''].join('\n');

// A markdown install whose `main`, with the given cards, is published on a bare origin.
function markdownInstall(t, cards) {
  const toolkit = copyToolkit(MARKDOWN_TEST_CONFIG);
  t.after(toolkit.cleanup);
  const origin = mkdtempSync(join(tmpdir(), 'board-portability-origin-'));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  git(origin, 'init', '--bare', '-b', 'main');
  git(toolkit.root, 'init', '-b', 'main');
  mkdirSync(join(toolkit.root, CARDS_DIR), { recursive: true });
  for (const [number, text] of Object.entries(cards)) writeFileSync(join(toolkit.root, CARDS_DIR, `${number}.md`), text);
  git(toolkit.root, 'add', '.agents/cards');
  git(toolkit.root, 'commit', '-m', 'file the cards');
  git(toolkit.root, 'remote', 'add', 'origin', origin);
  git(toolkit.root, 'push', 'origin', 'main');
  return toolkit;
}

// Any copied CLI of a checkout, spawned from an unrelated folder: the reader's root is its own location,
// never the working folder. `env` adds to the fake `gh`'s environment; `calls` is the argv log it wrote.
function runScript(root, name, args, pulls = {}, env = {}) {
  const callsFile = markdownGh.newCallsFile();
  writeFileSync(callsFile, '');
  const run = spawnSync(process.execPath, [join(root, 'scripts', name), ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    cwd: tmpdir(),
    env: markdownGh.env({ FAKE_GH_CALLS: callsFile, FAKE_PULLS: JSON.stringify(pulls), ...env }),
  });
  const calls = readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { ...run, calls };
}

// A linked job worktree of a markdown install, carrying the toolkit, since a move is refused in the integration checkout.
function jobWorktree(t, toolkit, number) {
  const worktree = join(realpathSync(mkdtempSync(join(tmpdir(), 'board-portability-worktree-'))), 'job-worktree');
  t.after(() => rmSync(join(worktree, '..'), { recursive: true, force: true }));
  git(toolkit.root, 'add', '-A');
  git(toolkit.root, 'commit', '-m', 'add the toolkit');
  git(toolkit.root, 'worktree', 'add', '-b', `job/${number}`, worktree, 'main');
  return worktree;
}

test('markdown board: intake shows the columns derived from real local, origin and origin/main refs, with only this repository\'s pull requests counted', (t) => {
  const toolkit = markdownInstall(t, {
    1: cardFile('Card one', 'Ready'),
    2: cardFile('Card two', 'Backlog', ['Blocked by: 1']),
    3: cardFile('Card three', 'Ready'),
    4: cardFile('Card four', 'Ready'),
    5: cardFile('Card five', 'Ready'),
    6: cardFile('Card six', 'Done'),
    7: cardFile('Card seven', 'Ready'),
  });
  const { root } = toolkit;
  git(root, 'branch', 'job/3');
  git(root, 'branch', 'job/4');
  git(root, 'push', 'origin', 'job/4');
  git(root, 'push', 'origin', 'main:refs/heads/job/7');
  git(root, 'switch', '-c', 'job/5');
  writeFileSync(join(root, CARDS_DIR, '5.md'), cardFile('Card five', 'Done'));
  git(root, 'commit', '-a', '-m', 'close card five');
  git(root, 'switch', 'main');
  const pulls = {
    'job/4': [{ number: 12, headRefName: 'job/4', isCrossRepository: false }],
    'job/7': [{ number: 99, headRefName: 'job/7', isCrossRepository: true }],
  };

  const folder = newIntakeFolder();
  const run = runScript(toolkit.root, 'board.mjs', ['--intake', folder], pulls);

  assert.equal(run.status, 3, run.stderr);
  const document = run.stdout.split('\n');
  assert.equal(document[0], 'Board markdown .agents/cards — Backlog/Ready: 2 of 7 item(s)');
  assert.deepEqual(document.filter((line) => line.startsWith('=== ')), [
    '=== #1 [Ready] Card one ===',
    '=== #2 [Backlog] Card two ===',
    '=== #3 [In progress] Card three ===',
    '=== #5 [Awaiting push] Card five ===',
    '=== #7 [In progress] Card seven ===',
  ]);
  assert.deepEqual(document.filter((line) => line.startsWith('claim: ')), [
    'claim: none',
    'claim: none',
    'claim: branch job/3 (local)',
    'claim: branch job/5 (local)',
    'claim: branch job/7 (origin)',
  ]);
  assert.ok(document.includes('open blockers: #1'), run.stdout);
  // Each card is named in its summary alone: no listing row repeats it.
  assert.deepEqual(document.filter((line) => /^#\d+ \[/.test(line)), [], run.stdout);
  // The summary names each card's file; the body is in the file alone.
  assert.equal(document.includes('| Body of the card.'), false, run.stdout);
  assert.deepEqual(readdirSync(folder).sort(), ['1.txt', '2.txt', '3.txt', '5.txt', '7.txt']);
  assert.ok(document.includes(`card text: ${join(folder, '3.txt')}, 11 line(s)`), run.stdout);
  assert.ok(readFileSync(join(folder, '3.txt'), 'utf8').split('\n').includes('| Body of the card.'));
  // The two pushed branches with no counted draft are the stalled claims; the Awaiting push card is not.
  const stalled = (number, word) =>
    `#${number} [In progress] Card ${word} — claimed in "In progress" with no closing pull request — unknown: no claim names a machine — if no session is building it, resume it or return it to Ready`;
  const stderr = run.stderr.split('\n');
  assert.deepEqual(stderr.filter((line) => line.startsWith('#')), [stalled(3, 'three'), stalled(7, 'seven')]);
  assert.ok(stderr.includes('⚠ BOARD DRIFT — cards out of sync with reality:'), run.stderr);
  assert.ok(stderr.includes('board intake: details complete for 5 card(s).'), run.stderr);
  // Only the two cards whose branch origin lists were asked, each bound to this repository.
  assert.deepEqual(run.calls, ['job/4', 'job/7'].map((head) => [
    'pr', 'list', '--repo', 'example-owner/example-repo', '--head', head, '--state', 'open', '--json', 'number,headRefName,isCrossRepository',
  ]));

  const all = runScript(toolkit.root, 'board.mjs', ['--all'], pulls);

  assert.equal(all.status, 1, all.stderr);
  const rows = all.stdout.split('\n');
  assert.equal(rows[0], 'Board markdown .agents/cards — all columns: 7 of 7 item(s)');
  // The listing puts the last pickable column first, then ascending card number; the two stalled-claim
  // drift rows follow it on stdout in this mode.
  assert.deepEqual(rows.filter((line) => line.startsWith('#')).slice(0, 7), [
    '#1 [Ready] Card one',
    '#2 [Backlog] Card two',
    '#3 [In progress] Card three',
    '#4 [In review] Card four',
    '#5 [Awaiting push] Card five',
    '#6 [Done] Card six',
    '#7 [In progress] Card seven',
  ]);
});

test('markdown board: a corrupt card fails the read with exit 2, naming the file and line', (t) => {
  const toolkit = markdownInstall(t, {
    1: cardFile('Card one', 'Ready'),
    2: ['# Card two', '', 'Status: Ready', 'Colour: red', 'Kind: task', 'Workstream: Product', '', 'Body', ''].join('\n'),
  });

  const run = runScript(toolkit.root, 'board.mjs', ['--intake', newIntakeFolder()]);

  assert.equal(run.status, 2, run.stderr);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr, `board: failed to read the markdown cards — ${CARDS_DIR}/2.md:4: unknown field "Colour"\n`);
  assert.deepEqual(run.calls, []);
});

test('markdown board: a linked .agents/cards is refused and the outside card is untouched', (t) => {
  const toolkit = copyToolkit(MARKDOWN_TEST_CONFIG);
  t.after(toolkit.cleanup);
  const outside = mkdtempSync(join(tmpdir(), 'board-portability-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const outsideCard = join(outside, '1.md');
  writeFileSync(outsideCard, cardFile('Outside card', 'Ready'));
  mkdirSync(join(toolkit.root, '.agents'));
  // A junction needs no privilege on Windows and is a directory link everywhere else.
  symlinkSync(outside, join(toolkit.root, CARDS_DIR), 'junction');
  const before = readFileSync(outsideCard);

  const run = runScript(toolkit.root, 'board.mjs', ['--intake', newIntakeFolder()]);

  assert.equal(run.status, 2, run.stderr);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, /^board: failed to read the markdown cards — /);
  assert.ok(run.stderr.includes(`its parent ${join(toolkit.root, CARDS_DIR)} is a symlink`), run.stderr);
  assert.deepEqual(readFileSync(outsideCard), before);

  const write = runScript(toolkit.root, 'board-move.mjs', ['1', 'Done']);

  assert.equal(write.status, 1, write.stderr);
  assert.equal(write.stdout, '');
  assert.match(write.stderr, /^board-move: /);
  assert.ok(write.stderr.includes(`its parent ${join(toolkit.root, CARDS_DIR)} is a symlink`), write.stderr);
  assert.deepEqual(readFileSync(outsideCard), before);
});

test('markdown board-move: a status the tracker cannot write or check, and a lane, are refused', (t) => {
  const toolkit = markdownInstall(t, { 1: cardFile('Card one', 'Ready') });
  const cardBefore = readFileSync(join(toolkit.root, CARDS_DIR, '1.md'));

  const unknown = runScript(toolkit.root, 'board-move.mjs', ['1', 'Parked']);

  assert.equal(unknown.status, 1, unknown.stderr);
  assert.equal(unknown.stdout, '');
  assert.equal(
    unknown.stderr,
    'board-move: failed to move #1 → "Parked" (already completed: none) — unknown Status "Parked" — valid options: Backlog, Ready, Done, In progress, Awaiting push, In review\n',
  );
  const top = runScript(toolkit.root, 'board-move.mjs', ['--top', '1', 'Ready']);

  assert.equal(top.status, 1, top.stderr);
  assert.equal(top.stdout, '');
  assert.equal(top.stderr, "board-move: --top needs the GitHub Projects tracker; this repository's tracker is markdown\n");
  assert.deepEqual(readFileSync(join(toolkit.root, CARDS_DIR, '1.md')), cardBefore);
  const batch = runScript(toolkit.root, 'board-move.mjs', ['--batch', '1:Ready', '1:Parked']);
  assert.equal(batch.status, 1, batch.stderr);
  assert.equal(batch.stdout, '');
  assert.ok(batch.stderr.startsWith('board-move: failed to move #1 → "Parked" (already completed: #1 → Ready) — '), batch.stderr);
  assert.deepEqual(readFileSync(join(toolkit.root, CARDS_DIR, '1.md')), cardBefore);

  const noLane = runScript(toolkit.root, 'board-move.mjs', ['--lane', '1:Ours']);

  assert.equal(noLane.status, 1, noLane.stderr);
  assert.equal(noLane.stderr, 'board-move: --lane needs a parked lane, but scripts/lib/board-config.mjs sets PARKED_LANE = null\n');

  const handLane = copyToolkit(MARKDOWN_TEST_CONFIG.replace('export const PARKED_LANE = null;', "export const PARKED_LANE = { field: 'Lane', option: 'Ours' };"));
  t.after(handLane.cleanup);
  const byHand = runScript(handLane.root, 'board-move.mjs', ['--lane', '1:Ours']);

  assert.equal(byHand.status, 1, byHand.stderr);
  assert.equal(byHand.stderr, 'board-move: the markdown tracker has no parked lane\n');
});

test('markdown board-move: only the real Status line is rewritten, whatever the title holds and the line endings are', (t) => {
  const crlf = (text) => text.replaceAll('\n', '\r\n');
  const titles = { 1: 'Card one\u2028Status: Ready', 2: 'Card two\rStatus: Ready' };
  const toolkit = markdownInstall(t, { 1: cardFile(titles[1], 'Ready'), 2: crlf(cardFile(titles[2], 'Ready')) });
  const worktree = jobWorktree(t, toolkit, 1);

  const move = runScript(worktree, 'board-move.mjs', ['--batch', '1:Backlog', '2:Backlog']);

  assert.equal(move.status, 0, move.stderr);
  assert.equal(readFileSync(join(worktree, CARDS_DIR, '1.md'), 'utf8'), cardFile(titles[1], 'Backlog'));
  assert.equal(readFileSync(join(worktree, CARDS_DIR, '2.md'), 'utf8'), crlf(cardFile(titles[2], 'Backlog')));
});

test('markdown board: ANTI-REGRESSION: a card file that is a link is refused on read and on write and the file it points to is untouched', (t) => {
  const toolkit = markdownInstall(t, { 2: cardFile('Card two', 'Ready') });
  const worktree = jobWorktree(t, toolkit, 2);
  const outside = mkdtempSync(join(tmpdir(), 'board-portability-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const outsideCard = join(outside, '1.md');
  writeFileSync(outsideCard, cardFile('Outside card', 'Ready'));
  try {
    symlinkSync(outsideCard, join(worktree, CARDS_DIR, '1.md'), 'file');
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code !== 'EPERM') throw error;
    t.skip(`this account cannot create a file symlink (${code})`);
    return;
  }
  const before = readFileSync(outsideCard);

  const read = runScript(worktree, 'board.mjs', ['--intake', newIntakeFolder()]);

  assert.equal(read.status, 2, read.stderr);
  assert.equal(read.stdout, '');
  assert.ok(read.stderr.includes(`${CARDS_DIR}/1.md: only regular files named <N>.md`), read.stderr);
  assert.ok(read.stderr.endsWith('found a symlink\n'), read.stderr);
  assert.deepEqual(readFileSync(outsideCard), before);

  const write = runScript(worktree, 'board-move.mjs', ['1', 'Backlog']);

  assert.equal(write.status, 1, write.stderr);
  assert.equal(write.stdout, '');
  assert.ok(write.stderr.includes(`${CARDS_DIR}/1.md: only regular files named <N>.md`), write.stderr);
  assert.ok(write.stderr.endsWith('found a symlink\n'), write.stderr);
  assert.deepEqual(readFileSync(outsideCard), before);
});

test('readDetails refuses a markdown details read with no board snapshot', () => {
  assert.throws(
    () => readDetails('markdown', { executor: () => { throw new Error('no executor call expected'); } }, [7]),
    { name: 'Error', message: 'readDetails: a markdown details read needs the board snapshot readBoard returned' },
  );
});

// The markdown lifecycle, every step through the spawned CLIs: a bare origin, an integration clone A
// with a linked job worktree, and a second clone B. The expectations are written from the card
// format and from the repository's own refs and files, never read back from the module.
test('markdown lifecycle: file, claim, close, interrupted push, race, draft, integration checkout, merge', (t) => {
  const N = 3;
  const UNPUBLISHED = 4;
  const NO_CARD = 9;
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'board-portability-lifecycle-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const origin = join(scratch, 'origin');
  const cloneB = join(scratch, 'b');
  const worktree = join(scratch, 'job-worktree');
  const cardPath = (root, number) => join(root, CARDS_DIR, `${number}.md`);
  const view = (root, pulls) => {
    const run = runScript(root, 'board.mjs', ['--all', '--json'], pulls);
    assert.notEqual(run.stdout, '', run.stderr);
    return Object.fromEntries(JSON.parse(run.stdout).map((entry) => [entry.number, [entry.status, entry.state]]));
  };
  const intake = (root, pulls) => {
    const folder = newIntakeFolder();
    const run = runScript(root, 'board.mjs', ['--intake', folder], pulls);
    const out = run.stdout.split('\n');
    return {
      run,
      folder,
      sections: out.filter((line) => line.startsWith('=== ')),
      claimed: out.find((line) => line.startsWith('Card summaries: ')),
      claims: out.filter((line) => line.startsWith('claim: ')),
    };
  };
  const claimCount = (count) => `Card summaries: 0 pickable card(s), then ${count} claimed card(s) with no closing pull request.`;
  const draft = { 'job/3': [{ number: 21, headRefName: 'job/3', isCrossRepository: false }] };

  // The integration clone A holds the toolkit and the filed card on main, published to the bare origin.
  const toolkit = copyToolkit(MARKDOWN_TEST_CONFIG);
  t.after(toolkit.cleanup);
  const cloneA = toolkit.root;
  mkdirSync(origin);
  git(origin, 'init', '--bare', '-b', 'main');
  git(cloneA, 'init', '-b', 'main');
  git(cloneA, 'remote', 'add', 'origin', origin);

  // 1. Filing is refused by the CLI; the card is a file, committed and published as Ready.
  const filing = runScript(cloneA, 'board-add.mjs', [String(N), 'Ready']);
  assert.equal(filing.status, 1, filing.stderr);
  assert.equal(filing.stdout, '');
  assert.equal(filing.stderr, 'board-add: the markdown tracker files a card by writing .agents/cards/<N>.md; see docs/MARKDOWN-CARDS.md\n');
  mkdirSync(join(cloneA, CARDS_DIR), { recursive: true });
  writeFileSync(cardPath(cloneA, N), cardFile('Card three', 'Ready'));
  git(cloneA, 'add', '-A');
  git(cloneA, 'commit', '-m', 'file card three');
  git(cloneA, 'push', 'origin', 'main');
  git(cloneA, 'worktree', 'add', '-b', `job/${N}`, worktree, 'main');
  git(scratch, 'clone', origin, cloneB);

  const verified = runScript(worktree, 'verify-issue-publish.mjs', [String(N)]);
  assert.equal(verified.status, 0, verified.stderr);
  assert.equal(verified.stderr, '');
  assert.equal(verified.stdout, [
    'issue-publish: card files verified for #3.',
    'issue-publish: Statuses and Workstreams verified for #3.',
    'issue-publish: exactly one kind verified for #3.',
    'issue-publish: #3 verified as a standalone card; it has 0 child cards (none supplied; pass them as arguments to verify an Epic).',
    '',
  ].join('\n'));
  const missing = runScript(worktree, 'verify-issue-publish.mjs', [String(NO_CARD)]);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.equal(missing.stderr, `issue-publish: #9 has no card file ${CARDS_DIR}/9.md in this checkout\n`);

  const claim = runScript(worktree, 'board-move.mjs', [String(N), 'In progress']);
  assert.equal(claim.status, 0, claim.stderr);
  assert.equal(claim.stdout, 'board-move: #3 at In progress — branch job/3\n');
  const claimed = intake(worktree);
  assert.deepEqual(claimed.sections, ['=== #3 [In progress] Card three ===']);
  assert.equal(claimed.claimed, claimCount(1));
  assert.deepEqual(readdirSync(claimed.folder), ['3.txt']);
  assert.ok(readFileSync(join(claimed.folder, '3.txt'), 'utf8').split('\n').includes('claim: branch job/3 (local)'));

  // 2. A card never published cannot be closed or read Done; a closing edit stays pending until the merge.
  const unpublished = cardFile('Card four', 'Ready');
  writeFileSync(cardPath(worktree, UNPUBLISHED), unpublished);
  const refused = runScript(worktree, 'board-move.mjs', [String(UNPUBLISHED), 'Done']);
  assert.equal(refused.status, 1, refused.stderr);
  assert.equal(refused.stdout, '');
  assert.ok(refused.stderr.includes('#4 is not on origin/main; publish the card as Backlog or Ready through a merged change before closing it'), refused.stderr);
  assert.equal(readFileSync(cardPath(worktree, UNPUBLISHED), 'utf8'), unpublished);
  writeFileSync(cardPath(worktree, UNPUBLISHED), cardFile('Card four', 'Done'));
  const handDone = runScript(worktree, 'board.mjs', ['--intake', newIntakeFolder()]);
  assert.equal(handDone.status, 2, handDone.stderr);
  assert.equal(handDone.stdout, '');
  assert.ok(handDone.stderr.includes(`${CARDS_DIR}/4.md says Done but is not on origin/main; a card is first published as Backlog or Ready through a merged change`), handDone.stderr);
  rmSync(cardPath(worktree, UNPUBLISHED));

  // A published card moves between Ready and Backlog by rewriting its Status line alone.
  for (const status of ['Backlog', 'Ready']) {
    const rewrite = runScript(worktree, 'board-move.mjs', [String(N), status]);
    assert.equal(rewrite.status, 0, rewrite.stderr);
    assert.equal(rewrite.stdout, `board-move: #3 → ${status}\n`);
    assert.equal(readFileSync(cardPath(worktree, N), 'utf8'), cardFile('Card three', status));
  }

  const closing = runScript(worktree, 'board-move.mjs', [String(N), 'Done']);
  assert.equal(closing.status, 0, closing.stderr);
  assert.equal(closing.stdout, 'board-move: #3 → Done\n');
  assert.equal(readFileSync(cardPath(worktree, N), 'utf8'), cardFile('Card three', 'Done'));
  git(worktree, 'add', '-A');
  git(worktree, 'commit', '-m', 'close card three');
  assert.deepEqual(view(worktree), { 3: ['Awaiting push', 'OPEN'] });
  const pending = intake(worktree);
  assert.deepEqual(pending.sections, ['=== #3 [Awaiting push] Card three ===']);
  assert.equal(pending.claimed, claimCount(1));
  const waiting = runScript(worktree, 'board-move.mjs', [String(N), 'Awaiting push']);
  assert.equal(waiting.status, 0, waiting.stderr);
  assert.equal(waiting.stdout, 'board-move: #3 at Awaiting push — branch job/3\n');

  // 3. The push is interrupted before its draft: the card stays a visible claim, and In review is refused.
  git(worktree, 'push', 'origin', `job/${N}`);
  const originTip = git(origin, 'rev-parse', `refs/heads/job/${N}`).trim();
  const noDraft = runScript(worktree, 'board-move.mjs', [String(N), 'In review']);
  assert.equal(noDraft.status, 1, noDraft.stderr);
  assert.equal(noDraft.stdout, '');
  assert.ok(noDraft.stderr.includes('no open pull request from job/3 in example-owner/example-repo'), noDraft.stderr);
  const stillWaiting = intake(worktree);
  assert.deepEqual(stillWaiting.sections, ['=== #3 [Awaiting push] Card three ===']);
  assert.equal(stillWaiting.claimed, claimCount(1));
  git(cloneB, 'fetch', 'origin');
  const other = intake(cloneB);
  assert.deepEqual(other.sections, ['=== #3 [In progress] Card three ===']);
  assert.equal(other.claimed, claimCount(1));
  assert.deepEqual(other.claims, ['claim: branch job/3 (origin)']);
  assert.ok(other.run.stderr.includes('#3 [In progress] Card three — claimed in "In progress" with no closing pull request — unknown: no claim names a machine — if no session is building it, resume it or return it to Ready'), other.run.stderr);

  // 4. The race: B's own job/3 does not hold origin's tip, so B's claim command refuses.
  git(cloneB, 'switch', '-c', `job/${N}`, 'main');
  const race = runScript(cloneB, 'board-move.mjs', [String(N), 'In progress']);
  assert.equal(race.status, 1, race.stderr);
  assert.equal(race.stdout, '');
  assert.ok(race.stderr.includes(`origin's job/3 (${originTip}) is not in this branch`), race.stderr);
  assert.equal(git(origin, 'rev-parse', `refs/heads/job/${N}`).trim(), originTip);

  // 5. The draft opens: In review holds, and the card leaves the claims list on both clones.
  const review = runScript(worktree, 'board-move.mjs', [String(N), 'In review'], draft);
  assert.equal(review.status, 0, review.stderr);
  assert.equal(review.stdout, 'board-move: #3 at In review — branch job/3\n');
  for (const root of [worktree, cloneB]) {
    assert.deepEqual(view(root, draft), { 3: ['In review', 'OPEN'] });
    assert.equal(intake(root, draft).claimed, claimCount(0));
  }

  // 6. Nothing is written to the integration checkout, plainly or through an inherited GIT_DIR.
  const integrationCard = readFileSync(cardPath(cloneA, N));
  const worktreeGitDir = git(worktree, 'rev-parse', '--absolute-git-dir').trim();
  for (const env of [{}, { GIT_DIR: worktreeGitDir }]) {
    const integration = runScript(cloneA, 'board-move.mjs', [String(N), 'Done'], {}, env);
    assert.equal(integration.status, 1, integration.stderr);
    assert.equal(integration.stdout, '');
    assert.ok(integration.stderr.includes('this is the integration checkout'), integration.stderr);
    assert.deepEqual(readFileSync(cardPath(cloneA, N)), integrationCard);
  }

  // 7. The merge publishes the closing edit: Done and CLOSED everywhere, and closeout is clean.
  git(cloneA, 'push', 'origin', `job/${N}:refs/heads/main`);
  git(cloneA, 'fetch', 'origin');
  git(cloneB, 'fetch', 'origin');
  git(cloneA, 'merge', '--ff-only', 'origin/main');
  for (const root of [worktree, cloneB]) assert.deepEqual(view(root, draft), { 3: ['Done', 'CLOSED'] });
  const noop = runScript(cloneA, 'board-move.mjs', [String(N), 'Done']);
  assert.equal(noop.status, 0, noop.stderr);
  assert.equal(noop.stdout, 'board-move: #3 already at Done — no-op\n');
  const closeout = runScript(cloneA, 'board.mjs', ['--closeout']);
  assert.equal(closeout.status, 0, closeout.stdout + closeout.stderr);
});

test('native types: a malformed issue type stops the board read', async (t) => {
  const root = adoptToolkit(t, GITHUB_KIND_TYPES_TEST_CONFIG);
  const { parseBoardPage } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  /** @param {unknown} issueType */
  const pageWith = (issueType) => {
    /** @type {ReturnType<typeof issue> & { labels: string[], issueType?: unknown }} */
    const content = { ...issue(11), labels: ['task'], issueType };
    const node = leanNode({ id: 'PVTI_11', content, status: 'Ready' });
    if (issueType === undefined) delete (/** @type {{ issueType?: unknown }} */ (node.content)).issueType;
    return leanBoardPage([node]);
  };

  assert.equal('issueType' in pageWith(undefined).data.organization.projectV2.items.nodes[0].content, false);
  for (const issueType of [{ name: 7 }, {}, undefined]) {
    assert.throws(() => parseBoardPage(pageWith(issueType)), /carried no usable issue type/);
  }
  assert.doesNotThrow(() => parseBoardPage(pageWith(null)));
});

test('native types: the lean fixture spells an untyped card with a null issue type, as GitHub returns it', async (t) => {
  const root = adoptToolkit(t, GITHUB_KIND_TYPES_TEST_CONFIG);
  const { fetchBoard } = await load(root, 'lib/board.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const untyped = leanNode({ id: 'PVTI_11', content: { ...issue(11) }, status: 'Ready' });
  const epic = leanNode({ id: 'PVTI_12', content: { ...issue(12), issueType: { name: 'Epic' } }, status: 'Ready' });
  const explicitNull = leanNode({ id: 'PVTI_13', content: { ...issue(13), issueType: null }, status: 'Ready' });

  assert.equal('issueType' in untyped.content, true);
  assert.equal(untyped.content.issueType, null);
  assert.deepEqual(epic.content.issueType, { name: 'Epic' });
  assert.equal(explicitNull.content.issueType, null);
  const items = fetchBoard(recordingGh('organization', leanBoardPage([untyped, epic, explicitNull])).exec);
  assert.deepEqual(items.map((i) => i.issueType), [null, 'Epic', null]);

  const labelRoot = adoptToolkit(t, ORGANISATION_CONFIG);
  const { leanNode: labelNode } = await load(labelRoot, 'lib/board-fixtures.mjs');
  assert.equal('issueType' in labelNode({ content: { ...issue(11) } }).content, false);
});

// A board card of the types configuration, spelling its issue type as the query returns it.
/**
 * @param {number} number
 * @param {string | null} issueType
 * @param {{ labels?: string[], status?: string, content?: object }} [fields]
 */
const typedCard = (number, issueType, { labels = [], status = 'Ready', content = {} } = {}) => ({
  id: `PVTI_${number}`,
  content: { ...issue(number), issueType: issueType === null ? null : { name: issueType }, labels, ...content },
  status,
  routing: 'Product',
});

test('native types: the board read asks for the type and recognises an epic by it alone', async (t) => {
  const root = adoptToolkit(t, GITHUB_KIND_TYPES_TEST_CONFIG);
  const { CONFIGURED_KINDS, fetchBoard, normalizeItem } = await load(root, 'lib/board.mjs');
  const { isEpic, scanBoard } = await load(root, 'lib/board-rules.mjs');
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const finished = { content: { subIssuesSummary: { total: 2, completed: 2 } } };
  const claimed = { status: 'In progress', content: { assignees: ['acme-dev'] } };
  const page = leanBoardPage([
    typedCard(11, 'Epic', { labels: ['area:ui'], ...finished }),
    typedCard(12, 'Task', { labels: ['epic'], ...finished }),
    typedCard(13, null, { labels: ['epic'] }),
    typedCard(14, 'Epic', claimed),
    typedCard(15, 'Task', { labels: ['epic'], ...claimed }),
  ].map((card) => leanNode(card)));
  const { exec, sent } = recordingGh('organization', page);

  const items = fetchBoard(exec);

  assert.ok(sent[0].find((arg) => arg.startsWith('query=')).includes('issueType { name }'), sent[0].join(' '));
  assert.deepEqual(items.map((i) => [i.content.number, i.issueType]), [[11, 'Epic'], [12, 'Task'], [13, null], [14, 'Epic'], [15, 'Task']]);
  assert.deepEqual(items.map((i) => [i.content.number, isEpic(normalizeItem(i), CONFIGURED_KINDS)]), [[11, true], [12, false], [13, false], [14, true], [15, false]]);
  assert.deepEqual(scanBoard(items, CONFIGURED_KINDS).drifted.map((row) => [row.number, row.reason]), [
    [11, 'epic open but all 2 child issues closed — close it and move to Done'],
    [14, 'claimed in "In progress" but has no sub-issues — if no session is actively decomposing it, decompose it or return it to Ready'],
    [15, 'claimed in "In progress" but no closing pull request exists — if no session is actively building it, resume it or return it to Ready'],
  ]);
});

test('native types: the copied board CLI shows the type and judges the epic by it', async (t) => {
  const root = adoptToolkit(t, GITHUB_KIND_TYPES_TEST_CONFIG);
  const { leanBoardPage, leanNode } = await load(root, 'lib/board-fixtures.mjs');
  const page = leanBoardPage([
    typedCard(11, 'Epic', { labels: ['area:ui'], content: { subIssuesSummary: { total: 2, completed: 2 } } }),
    typedCard(12, null),
  ].map((card) => leanNode(card)));
  const callsFile = fakeGh.newCallsFile();

  const json = runCopiedBoard(root, page, ['--all', '--json'], { FAKE_GH_CALLS: callsFile });
  const listing = runCopiedBoard(root, page, ['--all']);

  assert.deepEqual(JSON.parse(json.stdout).map((i) => [i.number, i.issueType]), [[11, 'Epic'], [12, null]]);
  const queries = readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    .filter((args) => boardRequestKind(args) === 'board').map((args) => args.find((arg) => arg.startsWith('query=')));
  assert.equal(queries.length, 1);
  assert.ok(queries[0].includes('issueType { name }'), queries[0]);
  assert.ok((json.stdout + json.stderr).includes('epic open but all 2 child issues closed — close it and move to Done'), json.stdout + json.stderr);
  const lines = listing.stdout.split('\n');
  assert.ok(lines.includes('    Epic, area:ui'), listing.stdout);
  assert.ok(lines.includes('    no issue type'), listing.stdout);
});

test('native types: the copied board CLI refuses a personal account before any gh call', async (t) => {
  const root = adoptToolkit(t, `${USER_CONFIG}export const KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };\n`);
  const { leanBoardPage } = await load(root, 'lib/board-fixtures.mjs');
  const callsFile = fakeGh.newCallsFile();

  const run = runCopiedBoard(root, leanBoardPage([]), ['--all'], { FAKE_GH_CALLS: callsFile });

  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.ok(run.stderr.includes("which only an organisation's repositories have"), run.stderr);
  assert.equal(existsSync(callsFile), false);
});

test('kept labels: no request asks for an issue type and no card publishes one', async (t) => {
  const root = adoptToolkit(t, ORGANISATION_CONFIG);
  const { boardQuery, fetchBoard, normalizeItem } = await load(root, 'lib/board.mjs');
  const { issueItemQuery } = await load(root, 'lib/board-move.mjs');

  assert.equal(boardQuery().includes('issueType'), false);
  assert.equal(issueItemQuery(1, { card: true }).includes('issueType'), false);
  const items = fetchBoard(recordingGh('organization', await boardPageFor(root)).exec);
  assert.deepEqual(Object.keys(normalizeItem(items[0])).sort(), [
    'assignees', 'closingPullRequests', 'labels', 'number', 'openBlockers', 'parked', 'routing', 'state', 'status', 'subIssues', 'title',
  ]);
});
