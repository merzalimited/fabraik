// init-answers.mjs — the answers `fabraik init` is run with: one validator for an answers file and for typed replies.
//
// validateBoard(board, label): the frozen board of one answered `board` value, or a refusal; move-cards reads its answers with it.
// validateAnswers(raw, label, detected): the frozen answers, or a refusal in the message form of `refusal` (runtimes.mjs).
// Each settings key the raw object leaves out takes the recommended value for the tools `detected` names (NOTHING_DETECTED
// where none is), and `given` lists the settings keys the raw object held. The
// board values are written into a GraphQL query and a JavaScript literal later, so the owner and repository rules
// here are what make them safe to write, not only what makes them GitHub names.
// parseAnswers(text, label, detected): parses an answers file, then validates it.
// askAnswers(ask, detected, packs): builds the same raw object from typed replies, `ask(question)` resolving to the typed
// line, and validates it. The questions run in this order: the tools the owner has (claude, codex, gemini); the cross-family
// question, only with both runtimes; the Herdr question, which first explains who does each job; the coordinator runtime,
// only with Herdr; when finished work waits; plan approval; where cards live and the board questions; the docs website,
// the weekly docs check (GitHub only) and Greptile; the direct documentation gate, the interface and the documents; last, the
// packs, whose Enter takes `packs`, the packs detected in the target, with ui-web for a web interface.
// An empty reply takes the recommended answer wherever the question offers one, and any other reply outside a choice is
// asked again with its cause in front of the question. The cross-family yes is the owner's authorization, recorded in the
// settings file. Markdown, Linear, Jira and Azure ask no GitHub project or sweep question. Only an answers file can turn
// the docs website online. Linear asks for its team key; Jira asks for its non-secret project, status, issue-type and
// blocking-link mappings. Azure asks for its existing organization, project UUID and JSON mappings, and does not offer
// direct documentation delivery.
//
// askAtTerminal({ input, output }, target, env): asks those questions on the two streams with a readline interface, the
// packs the root files of `target` show offered as their default, and rejects with an ordinary error, never a declined
// one, when the input ends before every answer is given.
// confirmAtTerminal({ input, output }): an `ask(question)` that puts each question to the terminal the same way, which
// runInit uses to ask for the confirmation of the settings.

import { createInterface } from 'node:readline/promises';
import { DOC_SWEEP_DEFAULT, DOCS_SITE_LEVELS, isRecord, readRuntimes, readSettingsHeader, refusal, RUNTIMES } from './runtimes.mjs';
import { KIND_LABELS, ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';
import { validateJiraConfig } from './jira-config.mjs';
import { validateAzureConfig } from './azure-config.mjs';
import { detectedPacks, installedTools } from './init-paths.mjs';
import { PACKS } from './init-documents.mjs';

const KEYS = ['version', 'runtimes', 'crossFamilyReview', 'gemini', 'board', 'greptile', 'directDocs', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval', 'userInterface', 'webInterface', 'codingStandards', 'testingStrategy', 'designSystem', 'packs'];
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
const PACK_NAMES = PACKS.map(({ name }) => name);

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

// The first problem with a list of pack names, as the cause and the value it found, or undefined where it has none.
function packProblem(packs, webInterface) {
  if (!Array.isArray(packs)) return { cause: 'must be a list of pack names', found: packs };
  for (const [index, name] of packs.entries()) {
    if (!PACK_NAMES.includes(name)) return { cause: `must each be one of ${PACK_NAMES.join(', ')}`, found: name };
    if (packs.indexOf(name) !== index) return { cause: 'must name each pack once, and one is repeated', found: name };
    if (name === 'ui-web' && !webInterface) return { cause: 'must leave out ui-web without a web interface', found: name };
  }
  return undefined;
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
    if (runtimes.length === 0) throw new Error(`${label}: runtimes: is required, because neither claude nor codex was found on this machine's PATH`);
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
  const packs = raw.packs === undefined ? [] : raw.packs;
  const problem = packProblem(packs, webInterface);
  if (problem !== undefined) throw refusal(label, 'packs', problem.cause, problem.found);
  const answers = /** @type {{ version: 1, runtimes: readonly string[], board: typeof board, greptile: boolean, gemini: boolean, directDocs: boolean, docSweep: boolean, herdr: boolean, docsSite: string, waitForOwner: string, planApproval: boolean, userInterface: boolean, webInterface: boolean, codingStandards: string, testingStrategy: string, given: readonly string[], coordinator?: string, crossFamilyReview?: boolean, designSystem?: string, packs?: readonly string[] }} */ ({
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
  if (packs.length > 0) answers.packs = Object.freeze([...packs]);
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

export const YES_NO = new Map([['yes', true], ['no', false]]);
// The disclosures the terminal questions give, which the settings summary repeats under each value it shows.
export const CROSS_FAMILY_DISCLOSURE = 'With both runtimes, a review the workflow\'s tiers call cross-family goes to the other model family: the code it reads, the diff, the plan and the card with its comments are sent to that runtime\'s provider, so your Claude Code and your Codex subscriptions each receive them.';
export const GEMINI_REVIEW_DISCLOSURE = 'A review Gemini runs sends the code it reads, the diff, the plan and the card with its comments to Google\'s Antigravity.';
export const COORDINATOR_DISCLOSURE = 'antigravity runs it in Google\'s Antigravity, which then receives the coordinator\'s conversation.';
const CROSS_FAMILY_BODY = `${CROSS_FAMILY_DISCLOSURE} Yes records your standing authorization for those reviews as "crossFamilyReview": true in .agents/factory-settings.json; no records nothing, and each job then asks before its first such review. It is not push authorisation or any other approval, and it answers no permission prompt that Claude Code, Codex or the operating system shows.`;
const GEMINI_LINE = 'Gemini reviews only where Claude and Codex check each other\'s work, so this install records no Gemini review; Gemini stays available to run the Herdr coordinator.';
const WHO_LINE = 'Who does each job: the recommended setup gives each job its own seat, a role whose model and effort the workflow ships and retunes with each release. Planning and reviewing run on the strongest models, building on a model sized to the work, and exploring and testing on a fast one. Where Claude and Codex are both present, reviews go to the other family. You can change who does each job later in Settings.';
const HERDR_QUESTION = 'Herdr is highly recommended: it gives you a coordinator that picks up Ready cards and runs several jobs side by side, and a queue panel showing what needs you, what is running and what is next.';
const WAIT_QUESTION = 'When should finished work wait for your yes? always: every finished card waits; on-screen: a card waits when its change shows on screen, and merges on its evidence otherwise; never: a card merges on its evidence, recorded as when-needed. In every choice a card still waits when one of the risky-case wait reasons holds. Herdr jobs do not follow this setting yet: a Herdr job for a Ready card merges on its evidence unless its card carries the show-me-first marker. (always/on-screen/never, Enter for on-screen)';
const WAIT_CHOICES = new Map([['always', 'always'], ['on-screen', 'on-screen'], ['never', 'when-needed']]);
const DOCS_SITE_CHOICES = new Map([['yes', 'local'], ['no', 'off']]);
const DOC_SWEEP_QUESTION = 'Turn on the weekly docs check, the documentation sweep? Yes installs the sweep-scope check and its parser packages, the documentation standard, the sweep and day-after triage manuals and the documentation format pages; the two routines run only once you create them as cloud routines on your Claude account. No leaves all of it out. (yes/no, Enter for yes)';
const TRACKER_QUESTION = 'Where should cards live: a GitHub Project board (teams), Markdown files in this repository (one person), a Linear team, a Jira Cloud project, or an Azure Boards project? (github/markdown/linear/jira/azure)';
const TEAM_QUESTION = 'The key of the Linear team that will hold the cards, the prefix of its issue IDs such as ENG:';
const TRACKER_CHOICES = new Map(TRACKERS.map((tracker) => [tracker, tracker]));
const OWNER_KINDS = new Map([['personal', 'user'], ['organisation', 'organization'], ['organization', 'organization']]);
const TOOLS = [...RUNTIMES, 'gemini'];

// A reply outside the choices is asked again with its cause in front; an empty reply takes the fallback where there is one.
export async function askChoice(ask, question, choices, fallback) {
  let prefix = '';
  for (;;) {
    const reply = (await ask(`${prefix}${question}`)).trim();
    if (reply === '' && fallback !== undefined) return fallback;
    const choice = choices.get(reply.toLowerCase());
    if (choice !== undefined) return choice;
    prefix = `"${reply}" is not one of ${[...choices.keys()].join('/')}, so it was not taken. `;
  }
}

async function askText(ask, question) {
  return (await ask(question)).trim();
}

async function askTeamKey(ask) {
  let prefix = '';
  for (;;) {
    const reply = await askText(ask, `${prefix}${TEAM_QUESTION}`);
    if (TEAM_KEY.test(reply)) return reply;
    prefix = `"${reply}" is not a team key, which starts with a capital letter followed by capital letters and digits, so it was not taken. `;
  }
}

// Question 1: the tools the owner has. The tools found on PATH are only suggested, and an empty reply takes them where
// they name a runtime the workflow runs on.
async function askTools(ask, detected) {
  const suggested = TOOLS.filter((name) => detected[name] === true);
  const offered = suggested.some((name) => RUNTIMES.includes(name));
  const names = suggested.length > 0 ? suggested.join(', ') : 'nothing found';
  const antigravity = detected.antigravityOnly === true ? " Antigravity is on this machine's PATH only as antigravity, and the Gemini routes run agy, so gemini is not suggested; type it once agy is on PATH." : '';
  const windows = process.platform === 'win32' ? " On Windows, Gemini does no reviews, because Antigravity's terminal sandboxing cannot be verified there." : '';
  const question = `Which do you have? Claude (Claude Code), Codex and Gemini (through Antigravity): type the ones you use from claude, codex and gemini, separated by commas. Gemini runs through the agy command. On this machine's PATH: ${names}; that only suggests.${antigravity}${windows}${offered ? ` (Enter for ${names})` : ''}`;
  let prefix = '';
  for (;;) {
    const reply = (await ask(`${prefix}${question}`)).trim();
    const chosen = reply === '' ? (offered ? suggested : []) : reply.split(',').map((name) => name.trim());
    const unknown = chosen.find((name) => !TOOLS.includes(name.toLowerCase()));
    if (unknown !== undefined) {
      prefix = `"${unknown}" is not one of claude, codex and gemini, so the reply was not taken. `;
      continue;
    }
    const lowered = chosen.map((name) => name.toLowerCase());
    const runtimes = RUNTIMES.filter((name) => lowered.includes(name));
    if (runtimes.length > 0) return { runtimes, gemini: lowered.includes('gemini') };
    prefix = `"${reply}" names neither claude nor codex, and the workflow runs on at least one of them, so the reply was not taken. `;
  }
}

// The last question: the packs, the offered ones taken on Enter and "none" taking none. A reply with a problem is asked
// again with its cause in front.
async function askPacks(ask, offered, webInterface) {
  const fallback = offered.length > 0 ? offered.join(', ') : 'none';
  const question = `Which packs apply? Each adds a short rules page read only for that kind of work. (${PACK_NAMES.join(', ')}, comma-separated, or none; Enter for ${fallback})`;
  let prefix = '';
  for (;;) {
    const reply = (await ask(`${prefix}${question}`)).trim().toLowerCase();
    const packs = reply === '' ? offered : reply === 'none' ? [] : reply.split(',').map((name) => name.trim());
    const problem = packProblem(packs, webInterface);
    if (problem === undefined) return packs;
    prefix = `"${reply}" was not taken: the packs ${problem.cause}; found ${JSON.stringify(problem.found)}. `;
  }
}

/**
 * @param {Parameters<typeof validateAnswers>[2]} [detected]
 * @param {readonly string[]} [packs]
 */
export async function askAnswers(ask, detected = NOTHING_DETECTED, packs = []) {
  const { runtimes, gemini } = await askTools(ask, detected);
  const crossFamilyReview = runtimes.length === RUNTIMES.length
    ? await askChoice(ask, `${CROSS_FAMILY_BODY}${gemini ? ` ${GEMINI_REVIEW_DISCLOSURE}` : ''} Authorize cross-family review? (yes/no, Enter for yes)`, YES_NO, true)
    : undefined;
  const geminiLine = gemini && crossFamilyReview !== true ? `${GEMINI_LINE}\n` : '';
  const herdrOnPath = detected.herdr === true ? "Herdr is on this machine's PATH." : "Herdr is not on this machine's PATH; each machine installs it through the herdr-setup skill.";
  const herdr = await askChoice(ask, `${geminiLine}${WHO_LINE}\n${HERDR_QUESTION} ${herdrOnPath} Use Herdr? (yes/no, Enter for yes)`, YES_NO, true);
  let coordinator;
  if (herdr) {
    const coordinators = gemini ? [...runtimes, 'antigravity'] : runtimes;
    const fallback = runtimes.includes('claude') ? 'claude' : 'codex';
    const antigravity = gemini ? ` ${COORDINATOR_DISCLOSURE}` : '';
    coordinator = await askChoice(ask, `Which runtime should run the Herdr coordinator?${antigravity} (${coordinators.join('/')}, Enter for ${fallback})`, new Map(coordinators.map((name) => [name, name])), fallback);
  }
  const waitForOwner = await askChoice(ask, WAIT_QUESTION, WAIT_CHOICES, 'on-screen');
  const planApproval = await askChoice(ask, 'Approve each plan before anything is built? (yes/no, Enter for no)', YES_NO, false);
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
  const docsSite = await askChoice(ask, "Turn on the docs website, which renders this repository's documents as one site you build and open on your machine? (yes/no, Enter for yes)", DOCS_SITE_CHOICES, 'local');
  // The sweep files a GitHub issue, so other trackers are not offered it.
  const docSweep = github ? await askChoice(ask, DOC_SWEEP_QUESTION, YES_NO, true) : undefined;
  const greptile = await askChoice(ask, 'Turn on the Greptile external review add-on? The repository must be connected in the Greptile dashboard first. (yes/no, Enter for no)', YES_NO, false);
  const directDocs = tracker !== 'azure' && await askChoice(ask, `${DIRECT_DOCS_DISCLOSURE} Install the default documentation gate? (yes/no)`, YES_NO);
  const userInterface = await askChoice(ask, 'Does the project have a user interface? (yes/no)', YES_NO);
  const webInterface = userInterface && await askChoice(ask, 'Is it a web interface, driven in a browser? (yes/no)', YES_NO);
  const documentQuestion = (name) => `${name}: the path of your existing document, or "starter" for a blank page to fill:`;
  const raw = {
    version: 1,
    runtimes,
    crossFamilyReview,
    gemini,
    board,
    greptile,
    directDocs,
    docSweep,
    herdr,
    coordinator,
    docsSite,
    waitForOwner,
    planApproval,
    userInterface,
    webInterface,
    codingStandards: await askText(ask, documentQuestion('Coding standards')),
    testingStrategy: await askText(ask, documentQuestion('Testing strategy')),
  };
  if (userInterface) raw.designSystem = await askText(ask, documentQuestion('Design system'));
  raw.packs = await askPacks(ask, PACK_NAMES.filter((name) => packs.includes(name) || (name === 'ui-web' && webInterface)), webInterface);
  return validateAnswers(raw, 'answers', detected);
}

const ENDED = 'The questions ended before every answer was given, so nothing was installed.';

// Runs `use` with a readline interface on the two streams. A readline question never settles once the input has ended,
// so the interface's own close is raced against it and ends the run with an ordinary error.
async function withTerminal({ input, output }, use) {
  const terminal = createInterface({ input, output });
  const closed = new Promise((_, reject) => terminal.once('close', () => reject(new Error(ENDED))));
  try {
    return await Promise.race([use((question) => terminal.question(`${question} `)), closed]);
  } finally {
    terminal.close();
  }
}

// The questions asked at a terminal about the repository at `target`.
export const askAtTerminal = (streams, target, env = process.env) => withTerminal(streams, async (ask) => askAnswers(ask, installedTools(env), detectedPacks(target)));

// A question `ask` that puts one question to the terminal each time it is called, for the confirmation of the settings.
export const confirmAtTerminal = (streams) => (question) => withTerminal(streams, (ask) => ask(question));
