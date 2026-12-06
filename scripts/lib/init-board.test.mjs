// init-board.test.mjs — the board check `fabraik init` runs and the board it creates, with GitHub scripted.
// Every test hands in an exec that answers from a script and records its calls; none reaches GitHub. The shared
// check (assertProject, assertFieldSchema) is the oracle for what a board must hold.
// Run: node --test scripts/lib/init-board.test.mjs   (or `npm run test:scripts`)
// Price tag: in-process tests, no disk, no subprocess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HalfCreatedBoardError, createBoard, verifyBoard } from './init-board.mjs';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';

const OWNER = 'octocat';
const NUMBER = 7;
const TITLE = 'Widgets';

const asOptions = (names) => names.map((name, i) => ({ id: `PVTSSO_${i}`, name }));
const field = (id, name, options) => ({ id, name, dataType: 'SINGLE_SELECT', options: asOptions(options) });

// The reply of a project holding the fields the workflow reads; `changes` overrides the project's own keys.
/** @type {(ownerType: string, options?: { fields?: unknown[], [key: string]: unknown }) => string} */
function projectReply(ownerType, { fields, ...changes } = {}) {
  const nodes = fields ?? [
    { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
    field('PVTSSF_status', 'Status', STATUS_OPTIONS),
    field('PVTSSF_routing', ROUTING_FIELD, ROUTING_OPTIONS),
  ];
  return JSON.stringify({
    data: {
      [ownerType]: {
        login: OWNER,
        projectV2: { id: 'PVT_board', number: NUMBER, closed: false, fields: { totalCount: nodes.length, nodes }, ...changes },
      },
    },
  });
}

// What a new project holds before anything is set: GitHub's own three Status options.
const NEW_PROJECT_FIELDS = [
  { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
  field('PVTSSF_new', 'Status', ['Todo', 'In Progress', 'Done']),
];

// Answers each call from `replies`, in order; a reply that is an Error is thrown. Records every call.
function scriptedExec(replies) {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error(`unexpected exec call: ${args.join(' ')}`);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { exec, calls };
}

const CREATE = ['project', 'create', '--owner', OWNER, '--title', TITLE, '--format', 'json'];
const FIELD_CREATE = [
  'project', 'field-create', String(NUMBER), '--owner', OWNER, '--name', ROUTING_FIELD,
  '--data-type', 'SINGLE_SELECT', '--single-select-options', ROUTING_OPTIONS.join(','),
];
const board = { owner: OWNER, ownerType: 'user', title: TITLE };

// The five steps of a creation that goes through, answering the last read with an accepted board.
const creationReplies = (readNewProject = projectReply('user', { fields: NEW_PROJECT_FIELDS })) => [
  JSON.stringify({ number: NUMBER, url: `https://github.com/users/${OWNER}/projects/${NUMBER}` }),
  readNewProject,
  '{}',
  '',
  projectReply('user'),
];

test('verifyBoard accepts a project of a personal account and of an organisation that holds the Status and Workstream fields the workflow reads, sends one query under the answered root and no mutation, and refuses a project that lacks an option, is closed, or answers for another owner or number', () => {
  for (const ownerType of ['user', 'organization']) {
    const { exec, calls } = scriptedExec([projectReply(ownerType)]);
    assert.equal(verifyBoard(exec, { owner: OWNER, ownerType, project: NUMBER }), undefined);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(0, 3), ['api', 'graphql', '-f']);
    assert.match(calls[0][3], new RegExp(`^query=query \\{ ${ownerType}\\(login:"${OWNER}"\\) \\{ login projectV2\\(number:${NUMBER}\\)`));
    assert.doesNotMatch(calls[0][3], /mutation/);
  }

  const refused = (reply, pattern) => assert.throws(
    () => verifyBoard(scriptedExec([reply]).exec, { owner: OWNER, ownerType: 'user', project: NUMBER }),
    (err) => /^The board was not accepted and nothing was written: /.test(/** @type {Error} */ (err).message) && pattern.test(/** @type {Error} */ (err).message),
  );
  refused(projectReply('user', { fields: [field('PVTSSF_status', 'Status', STATUS_OPTIONS.slice(1)), field('PVTSSF_routing', ROUTING_FIELD, ROUTING_OPTIONS)] }), /"Status" field offers/);
  refused(projectReply('user', { closed: true }), /is closed/);
  refused(projectReply('user', { number: NUMBER + 1 }), new RegExp(`answered for project ${NUMBER + 1}`));
  refused(projectReply('user').replace(`"login":"${OWNER}"`, '"login":"someone-else"'), /answered for user "someone-else"/);
  refused(projectReply('organization'), /carried no user data/);
});

test('verifyBoard validates an explicit null-routing parked-lane schema', async (t) => {
  const configuration = {
    routingField: null,
    routingOptions: [],
    parkedLane: { field: 'Lane', option: 'Waiting for product' },
    kindLabels: { epic: 'work-item', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' },
  };
  const board = { owner: 'acme-org', ownerType: 'organization', project: 7 };
  // This local organisation fixture has no canonical Workstream field.
  const fields = [
    { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
    field('PVTSSF_status', 'Status', ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done']),
    field('PVTSSF_lane', 'Lane', ['Ours', 'Waiting for product']),
  ];
  const reply = (nodes, totalCount = nodes.length) => JSON.stringify({ data: { organization: {
    login: 'acme-org', projectV2: { id: 'PVT_prepared', number: 7, closed: false, fields: { totalCount, nodes } },
  } } });
  await t.test('accepts the literal configured schema', () => {
    const { exec, calls } = scriptedExec([reply(fields)]);
    assert.doesNotThrow(() => verifyBoard(exec, board, configuration));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(0, 3), ['api', 'graphql', '-f']);
    assert.match(calls[0][3], /^query=query \{ organization\(login:"acme-org"\) \{ login projectV2\(number:7\)/);
    assert.doesNotMatch(calls[0][3], /mutation|items\(/);
  });
  const cases = /** @type {[string, string, RegExp][]} */ ([
    ['missing Lane', reply(fields.slice(0, 2)), /Lane/],
    ['wrong Lane type', reply([...fields.slice(0, 2), { ...fields[2], dataType: 'TEXT' }]), /Lane|single.select/i],
    ['missing parked option', reply([...fields.slice(0, 2), field('lane', 'Lane', ['Ours'])]), /Waiting for product/],
    ['duplicate required field', reply([...fields, { ...fields[2], id: 'other_lane' }]), /Lane|duplicate|ambiguous/i],
    ['duplicate required Status', reply([...fields, { ...fields[1], id: 'other_status' }]), /Status|duplicate|ambiguous/i],
    ['duplicate Lane option', reply([...fields.slice(0, 2), field('lane', 'Lane', ['Ours', 'Waiting for product', 'Waiting for product'])]), /Lane|duplicate/i],
    ['duplicate Status option', reply([fields[0], field('status', 'Status', ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done', 'Done']), fields[2]]), /Status|duplicate/i],
    ['incomplete connection', reply(fields, 4), /fields|fetched|complete/i],
  ]);
  for (const [name, response, cause] of cases) {
    await t.test(name, () => {
      const { exec, calls } = scriptedExec([response]);
      assert.throws(() => verifyBoard(exec, board, configuration), (error) => (
        /nothing was written/.test(/** @type {Error} */ (error).message) && cause.test(/** @type {Error} */ (error).message)
      ));
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].slice(0, 3), ['api', 'graphql', '-f']);
      assert.doesNotMatch(calls[0][3], /mutation|items\(/);
    });
  }
});

test('createBoard creates the project, sets the six Status options keeping the identity of an existing one, adds the Workstream field and verifies the result', () => {
  const { exec, calls } = scriptedExec(creationReplies());
  assert.equal(createBoard(exec, board), NUMBER);

  const read = ['api', 'graphql', '-f', calls[1][3]];
  assert.match(calls[1][3], new RegExp(`^query=query \\{ user\\(login:"${OWNER}"\\) \\{ login projectV2\\(number:${NUMBER}\\)`));
  const mutation = 'mutation { updateProjectV2Field(input: { fieldId: "PVTSSF_new", singleSelectOptions: ['
    + '{ name: "Backlog", color: GRAY, description: "" }, '
    + '{ name: "Ready", color: BLUE, description: "" }, '
    + '{ name: "In progress", color: YELLOW, description: "" }, '
    + '{ name: "Awaiting push", color: ORANGE, description: "" }, '
    + '{ name: "In review", color: PURPLE, description: "" }, '
    + '{ id: "PVTSSO_2", name: "Done", color: GREEN, description: "" }'
    + '] }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }';
  assert.deepEqual(calls, [
    CREATE,
    read,
    ['api', 'graphql', '-f', `query=${mutation}`],
    FIELD_CREATE,
    ['api', 'graphql', '-f', calls[4][3]],
  ]);
  assert.equal(calls[4][3], calls[1][3], 'the result is verified with the same read');
});

test('createBoard reports a half-created board, with its number, when a step after creation fails or the new project answers for another owner or number', () => {
  const rejected = new Error('GitHub refused the call');
  const steps = /** @type {[string, number][]} */ ([
    ['reading the new project', 1],
    ['setting the Status options', 2],
    ['adding the Workstream field', 3],
  ]);
  for (const [step, failing] of steps) {
    const replies = creationReplies();
    /** @type {(string | Error)[]} */ (replies)[failing] = rejected;
    const { exec } = scriptedExec(replies);
    assert.throws(() => createBoard(exec, board), (err) => {
      assert.ok(err instanceof HalfCreatedBoardError);
      assert.equal(err.number, NUMBER);
      assert.equal(err.step, step);
      assert.equal(err.cause, rejected);
      assert.match(err.message, new RegExp(`project ${NUMBER} was created under ${OWNER}`));
      assert.ok(err.message.includes(`${step} failed: GitHub refused the call`));
      assert.match(err.message, /Nothing was written to the repository/);
      assert.ok(err.message.includes(`gh project delete ${NUMBER} --owner ${OWNER}`));
      assert.ok(err.message.includes(`${STATUS_OPTIONS.join(', ')}`) && err.message.includes(`"${ROUTING_FIELD}"`));
      return true;
    }, step);
  }

  const unaccepted = creationReplies();
  unaccepted[4] = projectReply('user', { closed: true });
  assert.throws(() => createBoard(scriptedExec(unaccepted).exec, board), (err) => (
    err instanceof HalfCreatedBoardError && err.number === NUMBER && err.step === 'verifying the board' && /is closed/.test(err.message)
  ));

  // Security invariant: nothing of a reply is written into a mutation before the reply is known to be the new project's.
  const newProject = projectReply('user', { fields: NEW_PROJECT_FIELDS });
  const strangers = /** @type {[string, string, RegExp][]} */ ([
    ['another number', projectReply('user', { fields: NEW_PROJECT_FIELDS, number: NUMBER + 1 }), new RegExp(`answered for project ${NUMBER + 1}`)],
    ['another owner', newProject.replace(`"login":"${OWNER}"`, '"login":"someone-else"'), /answered for user "someone-else"/],
  ]);
  for (const [what, reply, pattern] of strangers) {
    const { exec, calls } = scriptedExec(creationReplies(reply));
    assert.throws(() => createBoard(exec, board), (err) => (
      err instanceof HalfCreatedBoardError && err.number === NUMBER && err.step === 'reading the new project' && pattern.test(err.message)
    ), what);
    assert.equal(calls.length, 2, `${what}: no mutation is sent`);
  }
});

test('createBoard reports an unconfirmed creation, with no number, when the create call fails or answers without one', () => {
  const failed = new Error('gh timed out');
  for (const reply of [failed, '{}', 'not json', '{"number":0}', '{"number":"7"}', '{"number":1.5}', '[]']) {
    const { exec, calls } = scriptedExec([reply]);
    assert.throws(() => createBoard(exec, board), (err) => {
      assert.ok(err instanceof HalfCreatedBoardError);
      assert.equal(err.number, undefined);
      assert.equal(err.step, 'creating the project');
      assert.ok(err.cause instanceof Error);
      if (reply === failed) assert.equal(err.cause, failed);
      assert.match(err.message, new RegExp(`did not confirm whether a project named "${TITLE}" was created under ${OWNER}`));
      assert.match(err.message, /Nothing was written to the repository/);
      assert.ok(err.message.includes(`gh project list --owner ${OWNER}`));
      assert.ok(err.message.endsWith(`where the project is there, finish it by hand and run again with its number as "project" in place of "create": true, or delete it with \`gh project delete <number> --owner ${OWNER}\` and run again; where it is not, run again.`));
      assert.doesNotMatch(err.message, /project undefined/);
      return true;
    }, String(reply));
    assert.equal(calls.length, 1, 'nothing is read or written after a creation GitHub did not confirm');
  }
});

test('createBoard refuses a field identity that is not a GitHub node identity before it writes it into a mutation', () => {
  const hostile = 'PVTSSF_x", evil: "1';
  const cases = /** @type {[string, unknown[]][]} */ ([
    ['the Status field', [{ ...NEW_PROJECT_FIELDS[1], id: hostile }]],
    ['an existing option', [{ ...NEW_PROJECT_FIELDS[1], options: [{ id: hostile, name: 'Done' }] }]],
  ]);
  for (const [what, fields] of cases) {
    const { exec, calls } = scriptedExec(creationReplies(projectReply('user', { fields })));
    assert.throws(() => createBoard(exec, board), (err) => (
      err instanceof HalfCreatedBoardError
      && err.number === NUMBER
      && err.step === 'setting the Status options'
      && /not a GitHub node identity/.test(/** @type {Error} */ (err.cause).message)
    ), what);
    assert.equal(calls.length, 2, `${what}: no mutation is sent`);
    assert.ok(calls.every((call) => !call.join(' ').includes('mutation')), what);
  }
});
