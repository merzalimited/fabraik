// init-board.mjs — the board `fabraik init` checks, and the one it creates when asked.
//
// verifyBoard(exec, { owner, ownerType, project }, configuration): reads the project and applies the shared board check to it. It reads only.
// acceptedBoard(exec, { owner, ownerType, project }, configuration): the same check, returning the project it accepted.
// createBoard(exec, { owner, ownerType, title }): makes a project the check accepts and returns its number. It holds no
// rule about kinds of owner: that a board is made only under a personal account is the validator's (init-answers.mjs).
// HalfCreatedBoardError: a creation that left a project half made, or that GitHub did not confirm.
//
// Every GitHub call goes through the injected `exec(args)`, which returns standard output (`ghExec` fills it). Nothing
// here reads a file of the target.

import { assertFieldSchema, assertProject } from '../../src/scripts/lib/board.mjs';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';

const STATUS_FIELD = 'Status';
const STATUS_COLORS = { Backlog: 'GRAY', Ready: 'BLUE', 'In progress': 'YELLOW', 'Awaiting push': 'ORANGE', 'In review': 'PURPLE', Done: 'GREEN' };
const OTHER_COLOR = 'GRAY';
// A GitHub node identity is written into a mutation's text, so only these characters may reach it.
const NODE_IDENTITY = /^[A-Za-z0-9_=-]+$/;

const CREATING = 'creating the project';
const READING = 'reading the new project';
const SETTING_STATUS = 'setting the Status options';
const ADDING_ROUTING = `adding the ${ROUTING_FIELD} field`;
const VERIFYING = 'verifying the board';

const messageOf = (cause) => (cause instanceof Error ? cause.message : String(cause));

export class HalfCreatedBoardError extends Error {
  /** @param {{ owner: string, title: string, number?: number, step: string, cause: unknown }} details */
  constructor({ owner, title, number, step, cause }) {
    const nothingWritten = 'Nothing was written to the repository.';
    const message = number === undefined
      ? `GitHub did not confirm whether a project named "${title}" was created under ${owner} (${step} failed: ${messageOf(cause)}). ${nothingWritten} Look at \`gh project list --owner ${owner}\` before running again: where the project is there, finish it by hand and run again with its number as "project" in place of "create": true, or delete it with \`gh project delete <number> --owner ${owner}\` and run again; where it is not, run again.`
      : `The board is half made: project ${number} was created under ${owner}, but ${step} failed: ${messageOf(cause)}. ${nothingWritten} Either finish project ${number} by hand (a single-select field "${STATUS_FIELD}" with the options ${STATUS_OPTIONS.join(', ')}, and a single-select field "${ROUTING_FIELD}" with the options ${ROUTING_OPTIONS.join(', ')}) and run again with that project number, or delete it with \`gh project delete ${number} --owner ${owner}\` and run again.`;
    super(message, { cause });
    this.name = 'HalfCreatedBoardError';
    this.number = number;
    this.step = step;
  }
}

// The fields the check reads, plus the identities creation needs. The root field is the answered kind of owner. No items.
export function boardFieldsQuery({ owner, ownerType, project }) {
  return `query { ${ownerType}(login:"${owner}") { login projectV2(number:${project}) { id number closed fields(first:50) { totalCount nodes { ... on ProjectV2FieldCommon { id name dataType } ... on ProjectV2SingleSelectField { options { id name } } } } } } }`;
}

function readBoard(exec, board) {
  return JSON.parse(exec(['api', 'graphql', '-f', `query=${boardFieldsQuery(board)}`]));
}

// The project the shared check accepts, with its fields; reads only.
export function acceptedBoard(exec, board, configuration) {
  try {
    const { project } = assertProject(readBoard(exec, board), board.owner, board.project, board.ownerType);
    assertFieldSchema(project.fields, configuration);
    if (configuration !== undefined) {
      const names = [STATUS_FIELD, configuration.routingField, configuration.parkedLane?.field].filter(Boolean);
      for (const name of names) {
        const matches = project.fields.nodes.filter((field) => field?.name === name);
        if (matches.length !== 1) throw new Error(`the board has duplicate or ambiguous "${name}" fields`);
        const options = matches[0].options;
        if (!Array.isArray(options) || options.some((option) => typeof option?.name !== 'string' || option.name.trim() === '')
          || new Set(options.map((option) => option.name)).size !== options.length) {
          throw new Error(`the board's "${name}" options must be unique nonblank names`);
        }
      }
    }
    return project;
  } catch (err) {
    throw new Error(`${configuration === undefined ? '' : 'Board check for the profile in scripts/lib/board-config.mjs: '}The board was not accepted and nothing was written: ${messageOf(err)}`, { cause: err });
  }
}

export function verifyBoard(exec, board, configuration) {
  acceptedBoard(exec, board, configuration);
}

function createProject(exec, { owner, title }) {
  try {
    const { number } = JSON.parse(exec(['project', 'create', '--owner', owner, '--title', title, '--format', 'json']));
    if (!Number.isSafeInteger(number) || number < 1) throw new Error('the reply held no project number');
    return number;
  } catch (cause) {
    throw new HalfCreatedBoardError({ owner, title, step: CREATING, cause });
  }
}

function nodeIdentity(value) {
  if (typeof value !== 'string' || !NODE_IDENTITY.test(value)) {
    throw new Error(`GitHub answered with ${JSON.stringify(value)}, which is not a GitHub node identity`);
  }
  return value;
}

// Every option is named, coloured and described; one whose name an existing option already has keeps that option's identity.
function statusMutation(statusField) {
  const options = STATUS_OPTIONS.map((name) => {
    const existing = (statusField.options ?? []).find((option) => option.name === name);
    const identity = existing ? `id: "${nodeIdentity(existing.id)}", ` : '';
    return `{ ${identity}name: "${name}", color: ${STATUS_COLORS[name] ?? OTHER_COLOR}, description: "" }`;
  });
  return `mutation { updateProjectV2Field(input: { fieldId: "${nodeIdentity(statusField.id)}", singleSelectOptions: [${options.join(', ')}] }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`;
}

export function createBoard(exec, { owner, ownerType, title }) {
  const number = createProject(exec, { owner, title });
  const project = { owner, ownerType, project: number };
  let step = READING;
  try {
    // Judged before anything of it is used: the Status field of a reply for another project is never changed.
    const fields = assertProject(readBoard(exec, project), owner, number, ownerType).project.fields.nodes;
    const statusField = fields.find((f) => f?.name === STATUS_FIELD && f.dataType === 'SINGLE_SELECT');
    if (!statusField) throw new Error(`the new project has no single-select field "${STATUS_FIELD}"`);
    step = SETTING_STATUS;
    exec(['api', 'graphql', '-f', `query=${statusMutation(statusField)}`]);
    step = ADDING_ROUTING;
    exec([
      'project', 'field-create', String(number), '--owner', owner, '--name', ROUTING_FIELD,
      '--data-type', 'SINGLE_SELECT', '--single-select-options', ROUTING_OPTIONS.join(','),
    ]);
    step = VERIFYING;
    verifyBoard(exec, project);
  } catch (cause) {
    throw new HalfCreatedBoardError({ owner, title, number, step, cause });
  }
  return number;
}
