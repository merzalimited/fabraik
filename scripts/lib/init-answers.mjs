// init-answers.mjs — the answers `fabraik init` is run with: one validator for an answers file and for typed replies.
//
// validateBoard(board, label): the frozen board of one answered `board` value, or a refusal; move-cards reads its answers with it.
// validateAnswers(raw, label, detected): the frozen answers, or a refusal in the message form of `refusal` (runtimes.mjs).
// Each settings key the raw object leaves out takes the recommended value for the tools `detected` names (NOTHING_DETECTED
// where none is), and `given` lists the settings keys the raw object held. The
// board values are written into a GraphQL query and a JavaScript literal later, so the owner and repository rules
// here are what make them safe to write, not only what makes them GitHub names.
// parseAnswers(text, label, detected): parses an answers file, then validates it.
// askAnswers(ask): builds the same raw object from typed replies, `ask(question)` resolving to the typed line, and
// validates it. Only a yes/no question, the runtimes question, the tracker question, the kind-of-owner question and the
// Linear team question are asked again on a reply outside their set; every other reply is judged once, by the validator. The cross-family
// question is asked only after the answer `both`: its yes is the owner's authorization, recorded in the settings file,
// and is never inferred. Markdown, Linear, Jira and Azure ask no GitHub project or sweep question; every tracker asks the Herdr question.
// Only an answers file can turn the docs site on. Linear asks for its team
// key; Jira asks for its non-secret project, status, issue-type and blocking-link mappings. Azure asks for its existing
// organization, project UUID and JSON mappings, and does not offer direct documentation delivery.
//
// askAtTerminal({ input, output }): asks those questions on the two streams with a readline interface, and rejects with
// an ordinary error, never a declined one, when the input ends before every answer is given.

import { createInterface } from 'node:readline/promises';
import { DOC_SWEEP_DEFAULT, DOCS_SITE_LEVELS, isRecord, readRuntimes, readSettingsHeader, refusal, RUNTIMES } from './runtimes.mjs';
import { KIND_LABELS, ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';
import { validateJiraConfig } from './jira-config.mjs';
import { validateAzureConfig } from './azure-config.mjs';

const KEYS = ['version', 'runtimes', 'crossFamilyReview', 'gemini', 'board', 'greptile', 'directDocs', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval', 'userInterface', 'webInterface', 'codingStandards', 'testingStrategy', 'designSystem'];
const SETTINGS_KEYS = ['runtimes', 'crossFamilyReview', 'gemini', 'greptile', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'];
const REQUIRED_KEYS = ['version', 'board', 'userInterface', 'webInterface', 'codingStandards', 'testingStrategy'];
const BOARD_KEYS = ['tracker', 'owner', 'ownerType', 'repository', 'project', 'create', 'team'];
const TRACKERS = ['github', 'markdown', 'linear', 'jira', 'azure'];
const OWNER_TYPES = ['user', 'organization'];
const OWNER_NAME = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const REPOSITORY_NAME = /^[A-Za-z0-9._-]+$/;
const TEAM_KEY = /^[A-Z][A-Z0-9]*$/;
const DOCUMENT_PATH = /^[A-Za-z0-9._/-]+$/;
const STARTER = 'starter';

export const NOTHING_DETECTED = Object.freeze({ claude: false, codex: false, gemini: false, antigravityOnly: false, herdr: false });

const DECLINED = 'No board was created and nothing was written. Run again and answer with the number of an existing GitHub Project.';

export function validateBoard(board, label) {
  if (!isRecord(board)) throw refusal(label, 'board', 'must be an object', board);
  const azureBoard = board.tracker === 'azure';
  const reject = (field, reason, value) => azureBoard ? new Error(`${label}: ${field}: ${reason}`) : refusal(label, field, reason, value);
  const keys = azureBoard ? ['tracker', 'owner', 'ownerType', 'repository', 'azure'] : board.tracker === 'jira' ? ['tracker', 'owner', 'ownerType', 'repository', 'jira'] : BOARD_KEYS;
  for (const key of Object.keys(board)) {
    if (!keys.includes(key)) throw reject('board', azureBoard ? 'holds an unsupported key' : board.tracker === 'jira' ? 'holds a key besides tracker, owner, ownerType, repository and jira' : 'holds a key besides tracker, owner, ownerType, repository, project, create and team', key);
  }
  const { tracker, owner, ownerType, repository, project, create, team, jira, azure } = board;
  if (tracker !== undefined && !TRACKERS.includes(tracker)) throw refusal(label, 'board.tracker', 'must be "github", "markdown", "linear", "jira" or "azure"', tracker);
  if (typeof owner !== 'string' || owner.length > 39 || !OWNER_NAME.test(owner)) {
    throw reject('board.owner', 'must be 1 to 39 letters, digits or hyphens, with no hyphen first, last or doubled', owner);
  }
  if (!OWNER_TYPES.includes(ownerType)) throw reject('board.ownerType', 'must be "user" or "organization"', ownerType);
  if (typeof repository !== 'string' || repository.length > 100 || !REPOSITORY_NAME.test(repository) || repository === '.' || repository === '..') {
    throw reject('board.repository', 'must be 1 to 100 letters, digits, dots, hyphens or underscores, and neither "." nor ".."', repository);
  }
  if (azureBoard) return Object.freeze({ tracker, owner, ownerType, repository, azure: validateAzureConfig(azure, `${label}: board.azure`) });
  if (tracker === 'jira') return Object.freeze({ tracker, owner, ownerType, repository, jira: validateJiraConfig(jira, `${label}: board.jira`) });
  if (team !== undefined && tracker !== 'linear') throw refusal(label, 'board.team', 'is refused unless the tracker is "linear"', team);
  if (tracker === 'markdown') {
    if (project !== undefined || create !== undefined) throw refusal(label, 'board', 'must hold neither project nor create under the markdown tracker, which has no GitHub Project', board);
    return Object.freeze({ tracker, owner, ownerType, repository });
  }
  if (tracker === 'linear') {
    if (project !== undefined || create !== undefined) throw refusal(label, 'board', 'must hold neither project nor create under the linear tracker, which has no GitHub Project', board);
    if (typeof team !== 'string' || !TEAM_KEY.test(team)) throw refusal(label, 'board.team', 'must be the key of the Linear team, capital letters and digits starting with a letter, such as ENG', team);
    return Object.freeze({ tracker, owner, ownerType, repository, team });
  }
  if ((project === undefined) === (create === undefined)) throw refusal(label, 'board', 'must hold exactly one of project and create', board);
  if (create !== undefined) {
    if (create !== true) throw refusal(label, 'board.create', 'must be true', create);
    if (ownerType === 'organization') {
      throw refusal(label, 'board.create', `is refused under an organisation: this command makes a board only under a personal account. A board made by hand must hold a single-select field "Status" with the options ${STATUS_OPTIONS.join(', ')}, and a single-select field "${ROUTING_FIELD}" with the options ${ROUTING_OPTIONS.join(', ')}; answer with the number of that project`, create);
    }
    return Object.freeze({ owner, ownerType, repository, create });
  }
  if (!Number.isSafeInteger(project) || project < 1) throw refusal(label, 'board.project', 'must be a whole number of 1 or more', project);
  return Object.freeze({ owner, ownerType, repository, project });
}

function validateBoolean(raw, key, label) {
  if (typeof raw[key] !== 'boolean') throw refusal(label, key, 'must be true or false', raw[key]);
  return raw[key];
}

// A document answer is "starter" or a path written into a Markdown link, so its text alone must name nothing above the
// repository and nothing in git's own folder, whose name a case-insensitive disk reads in any letter case. A linked
// folder on the way is the install preflight's to refuse.
function validateDocument(raw, key, label) {
  const value = raw[key];
  if (value === STARTER) return value;
  if (typeof value !== 'string' || !DOCUMENT_PATH.test(value) || value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..' || segment.toLowerCase() === '.git')) {
    throw refusal(label, key, 'must be "starter" or a repository-relative path of letters, digits, dots, hyphens, underscores and forward slashes, with no empty segment (a leading, trailing or doubled slash) and no ".", ".." or ".git" segment', value);
  }
  return value;
}

/** @param {{ claude?: boolean, codex?: boolean, gemini?: boolean, antigravityOnly?: boolean, herdr?: boolean }} [detected] */
export function validateAnswers(raw, label, detected = NOTHING_DETECTED) {
  if (!isRecord(raw)) throw refusal(label, 'file', 'must hold one JSON object', raw);
  if (raw.version !== 1) throw refusal(label, 'version', 'is unsupported by this copy (only 1)', raw.version);
  for (const key of Object.keys(raw)) {
    if (!KEYS.includes(key)) throw refusal(label, 'file', `holds a key besides ${KEYS.join(', ')}`, key);
  }
  for (const key of REQUIRED_KEYS) {
    if (raw[key] === undefined) throw refusal(label, key, 'is required', undefined);
  }
  const given = Object.freeze(SETTINGS_KEYS.filter((key) => raw[key] !== undefined));
  let runtimes;
  if (raw.runtimes === undefined) {
    runtimes = RUNTIMES.filter((name) => detected[name] === true);
    if (runtimes.length === 0) throw refusal(label, 'runtimes', "is required, because neither claude nor codex was found on this machine's PATH", undefined);
  } else {
    runtimes = readRuntimes(raw.runtimes, label);
  }
  runtimes = Object.freeze([...runtimes]);
  const bothRuntimes = runtimes.length === RUNTIMES.length;
  if (!bothRuntimes && raw.crossFamilyReview !== undefined) throw refusal(label, 'crossFamilyReview', 'is refused where runtimes names one runtime', raw.crossFamilyReview);
  readSettingsHeader(JSON.stringify({ version: 1, runtimes, ...Object.fromEntries(['waitForOwner', 'planApproval'].filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]])) }), label);
  /** @type {ReturnType<typeof validateBoard> & { readonly tracker?: string }} */
  const board = validateBoard(raw.board, label);
  const optional = (key, fallback) => raw[key] === undefined ? fallback : validateBoolean(raw, key, label);
  const greptile = optional('greptile', false);
  const gemini = optional('gemini', detected.gemini === true);
  const directDocs = raw.directDocs === undefined ? board.tracker !== 'azure' : validateBoolean(raw, 'directDocs', label);
  if (board.tracker === 'azure' && directDocs) throw new Error(`${label}: directDocs: is refused under the azure tracker`);
  const docSweep = raw.docSweep === undefined ? board.tracker === undefined && DOC_SWEEP_DEFAULT : validateBoolean(raw, 'docSweep', label);
  if (board.tracker !== undefined && docSweep) throw refusal(label, 'docSweep', `is refused under the ${board.tracker} tracker, because the documentation sweep files a GitHub issue`, docSweep);
  const herdr = optional('herdr', true);
  if (!herdr && raw.coordinator !== undefined) throw refusal(label, 'coordinator', 'is refused where herdr is false', raw.coordinator);
  const coordinators = gemini ? [...runtimes, 'antigravity'] : runtimes;
  if (raw.coordinator !== undefined && !coordinators.includes(raw.coordinator)) {
    throw refusal(label, 'coordinator', `must be ${runtimes.join(' or ')}, or antigravity where gemini is true`, raw.coordinator);
  }
  const docsSite = raw.docsSite === undefined ? 'local' : raw.docsSite;
  if (!DOCS_SITE_LEVELS.includes(docsSite)) throw refusal(label, 'docsSite', 'must be off, local or online', raw.docsSite);
  const userInterface = validateBoolean(raw, 'userInterface', label);
  const webInterface = validateBoolean(raw, 'webInterface', label);
  if (webInterface && !userInterface) throw refusal(label, 'webInterface', 'must be false where userInterface is false', webInterface);
  const codingStandards = validateDocument(raw, 'codingStandards', label);
  const testingStrategy = validateDocument(raw, 'testingStrategy', label);
  const answers = /** @type {{ version: 1, runtimes: readonly string[], board: typeof board, greptile: boolean, gemini: boolean, directDocs: boolean, docSweep: boolean, herdr: boolean, docsSite: string, waitForOwner: string, planApproval: boolean, userInterface: boolean, webInterface: boolean, codingStandards: string, testingStrategy: string, given: readonly string[], coordinator?: string, crossFamilyReview?: boolean, designSystem?: string }} */ ({
    version: 1, runtimes, board, greptile, gemini, directDocs, docSweep, herdr, docsSite,
    waitForOwner: raw.waitForOwner ?? 'on-screen', planApproval: raw.planApproval ?? false,
    userInterface, webInterface, codingStandards, testingStrategy, given,
  });
  if (herdr) answers.coordinator = raw.coordinator ?? (runtimes.includes('claude') ? 'claude' : 'codex');
  if (bothRuntimes) answers.crossFamilyReview = raw.crossFamilyReview === undefined ? true : validateBoolean(raw, 'crossFamilyReview', label);
  if (userInterface) {
    if (raw.designSystem === undefined) throw refusal(label, 'designSystem', 'is required where userInterface is true', undefined);
    answers.designSystem = validateDocument(raw, 'designSystem', label);
  } else if (raw.designSystem !== undefined) {
    throw refusal(label, 'designSystem', 'is refused where userInterface is false', raw.designSystem);
  }
  return Object.freeze(answers);
}

/** @param {Parameters<typeof validateAnswers>[2]} [detected] */
export function parseAnswers(text, label, detected) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${label}: is not valid JSON`);
  }
  return validateAnswers(raw, label, detected);
}

export const DIRECT_DOCS_DISCLOSURE = 'The direct documentation route uses a local hook and requires GitHub to allow your identity to bypass the required checks on main. This command does not check or change that setting. Skipping the hook bypasses its path restriction. Push authorisation is still required.';

const YES_NO = new Map([['yes', true], ['no', false]]);
const RUNTIME_CHOICES = new Map([['claude', ['claude']], ['codex', ['codex']], ['both', RUNTIMES]]);
const CROSS_FAMILY_QUESTION = 'With both runtimes, a review the workflow\'s tiers call cross-family goes to the other model family: the code it reads, the diff, the plan and the card with its comments are sent to that runtime\'s provider, so your Claude Code and your Codex subscriptions each receive them. Yes records your standing authorization for those reviews as "crossFamilyReview": true in .agents/factory-settings.json; no records nothing, and each job then asks before its first such review. It is not push authorisation or any other approval, and it answers no permission prompt that Claude Code, Codex or the operating system shows. Authorize cross-family review? (yes/no)';
const DOC_SWEEP_QUESTION = 'Turn on the documentation sweep? Yes installs the sweep-scope check and its parser packages, the documentation standard, the sweep and day-after triage manuals and the documentation format pages; the two routines run only once you create them as cloud routines on your Claude account. No leaves all of it out. (yes/no)';
const HERDR_QUESTION = 'Turn on the Herdr add-on, which runs this repository\'s work in the Herdr terminal app? Each machine then follows the herdr-setup skill. (yes/no)';
const TRACKER_QUESTION = 'Where should cards live: a GitHub Project board (teams), Markdown files in this repository (one person), a Linear team, a Jira Cloud project, or an Azure Boards project? (github/markdown/linear/jira/azure)';
const TEAM_QUESTION = 'The key of the Linear team that will hold the cards, the prefix of its issue IDs such as ENG:';
const TRACKER_CHOICES = new Map(TRACKERS.map((tracker) => [tracker, tracker]));
const OWNER_KINDS = new Map([['personal', 'user'], ['organisation', 'organization'], ['organization', 'organization']]);

async function askChoice(ask, question, choices) {
  for (;;) {
    const choice = choices.get((await ask(question)).trim().toLowerCase());
    if (choice !== undefined) return choice;
  }
}

async function askText(ask, question) {
  return (await ask(question)).trim();
}

async function askTeamKey(ask) {
  for (;;) {
    const reply = await askText(ask, TEAM_QUESTION);
    if (TEAM_KEY.test(reply)) return reply;
  }
}

export async function askAnswers(ask) {
  const runtimes = await askChoice(ask, 'Which runtimes will this repository run? (claude, codex, both)', RUNTIME_CHOICES);
  const crossFamilyReview = runtimes.length === RUNTIMES.length ? await askChoice(ask, CROSS_FAMILY_QUESTION, YES_NO) : undefined;
  const tracker = await askChoice(ask, TRACKER_QUESTION, TRACKER_CHOICES);
  const owner = await askText(ask, 'GitHub login that owns the board, a personal account or an organisation:');
  const ownerType = await askChoice(ask, `Is ${owner} a personal account or an organisation? (personal/organisation)`, OWNER_KINDS);
  const repository = await askText(ask, 'The name of this repository on GitHub:');
  const github = tracker === 'github';
  const board = github ? { owner, ownerType, repository } : { tracker, owner, ownerType, repository };
  if (tracker === 'linear') board.team = await askTeamKey(ask);
  if (tracker === 'jira') {
    board.jira = {
      site: await askText(ask, 'Jira site origin, such as https://example.atlassian.net:'),
      project: await askText(ask, 'Jira project key, such as ENG:'),
      states: {}, issueTypes: {},
    };
    for (const column of STATUS_OPTIONS) board.jira.states[column] = await askText(ask, `Jira status ID for ${column}:`);
    for (const kind of Object.keys(KIND_LABELS)) board.jira.issueTypes[kind] = await askText(ask, `Jira issue type ID for ${kind}:`);
    board.jira.blockLinkType = await askText(ask, 'Jira blocking link type ID:');
  }
  if (tracker === 'azure') {
    const organization = await askText(ask, 'Azure organization slug, such as example-org:');
    const project = await askText(ask, 'UUID of the existing Azure Boards project:');
    let workItemTypes;
    let states;
    try {
      workItemTypes = JSON.parse(await askText(ask, 'Azure work item types as a JSON object with epic, feature, task, bug and docs keys:'));
      states = JSON.parse(await askText(ask, 'Azure states as a JSON object mapping each configured work item type to Backlog, Ready, In progress, Awaiting push, In review and Done:'));
    } catch {
      throw new Error('answers: board.azure: work item types and states must be valid JSON objects');
    }
    board.azure = { organization, project, workItemTypes, states };
  }
  if (github) {
    const boardQuestion = ownerType === 'user'
      ? 'Number of the existing GitHub Project to use as the board, or "create" to have one made:'
      : 'Number of the existing GitHub Project to use as the board (this command makes a board only under a personal account):';
    const reply = await askText(ask, boardQuestion);
    if (reply.toLowerCase() === 'create') {
      board.create = true;
      // Under an organisation the validator refuses `create`, so the confirmation offers nothing the command can do.
      if (ownerType === 'user' && !await askChoice(ask, `Create a GitHub Project named "${repository}" under ${owner}, with the Status and Workstream fields the workflow reads? (yes/no)`, YES_NO)) {
        throw Object.assign(new Error(DECLINED), { declined: true });
      }
    } else {
      board.project = /^\d+$/.test(reply) ? Number(reply) : reply;
    }
  }
  const greptile = await askChoice(ask, 'Turn on the Greptile external review add-on? The repository must be connected in the Greptile dashboard first. (yes/no)', YES_NO);
  const directDocs = tracker !== 'azure' && await askChoice(ask, `${DIRECT_DOCS_DISCLOSURE} Install the default documentation gate? (yes/no)`, YES_NO);
  // The sweep files a GitHub issue, so other trackers are not offered it.
  const docSweep = github && await askChoice(ask, DOC_SWEEP_QUESTION, YES_NO);
  const herdr = await askChoice(ask, HERDR_QUESTION, YES_NO);
  const userInterface = await askChoice(ask, 'Does the project have a user interface? (yes/no)', YES_NO);
  const webInterface = userInterface && await askChoice(ask, 'Is it a web interface, driven in a browser? (yes/no)', YES_NO);
  const documentQuestion = (name) => `${name}: the path of your existing document, or "starter" for a blank page to fill:`;
  const raw = {
    version: 1,
    runtimes,
    crossFamilyReview,
    board,
    greptile,
    directDocs,
    docSweep,
    herdr,
    userInterface,
    webInterface,
    codingStandards: await askText(ask, documentQuestion('Coding standards')),
    testingStrategy: await askText(ask, documentQuestion('Testing strategy')),
  };
  if (userInterface) raw.designSystem = await askText(ask, documentQuestion('Design system'));
  return validateAnswers(raw, 'answers');
}

const ENDED = 'The questions ended before every answer was given, so nothing was installed.';

// The questions asked at a terminal. A readline question never settles once the input has ended, so the interface's
// own close is raced against the answers and ends the run with an ordinary error.
export async function askAtTerminal({ input, output }) {
  const terminal = createInterface({ input, output });
  const closed = new Promise((_, reject) => terminal.once('close', () => reject(new Error(ENDED))));
  try {
    return await Promise.race([askAnswers((question) => terminal.question(`${question} `)), closed]);
  } finally {
    terminal.close();
  }
}
