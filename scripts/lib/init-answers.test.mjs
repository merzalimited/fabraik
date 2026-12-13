// init-answers.test.mjs — the one validator for an answers file and for typed replies, and the questions asked.
// The refusal messages are asserted on, so each test goes red when its named rule is dropped.
// Run: node --test scripts/lib/init-answers.test.mjs   (or `npm run test:scripts`)
// Price tag: in-process tests, a few empty temporary folders for PATH, no subprocess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { askAnswers, askAtTerminal, parseAnswers, validateAnswers, validateBoard } from './init-answers.mjs';
import { starterSettings } from './init-project-files.mjs';
import { readSettingsHeader } from './runtimes.mjs';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';


const LABEL = 'answers.json';
const COMPLETE = {
  version: 1,
  runtimes: ['claude', 'codex'],
  crossFamilyReview: true,
  board: { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 },
  greptile: false,
  directDocs: true,
  docSweep: true,
  userInterface: true,
  webInterface: true,
  codingStandards: 'starter',
  testingStrategy: 'docs/engineering/testing.md',
  designSystem: 'starter',
};

// A complete file with `changes` applied; a key set to undefined is left out.
const file = (changes) => JSON.stringify({ ...COMPLETE, ...changes });
const board = (changes) => file({ board: { ...COMPLETE.board, ...changes } });

test('parseAnswers returns the answers of a complete file', () => {
  const answers = parseAnswers(file({ herdr: false, docsSite: 'off' }), LABEL);
  const { given, ...resolved } = answers;
  assert.deepEqual(resolved, { ...COMPLETE, gemini: false, herdr: false, docsSite: 'off', waitForOwner: 'on-screen', planApproval: false });
  assert.deepEqual(given, ['runtimes', 'crossFamilyReview', 'greptile', 'docSweep', 'herdr', 'docsSite']);
  assert.ok([answers, answers.runtimes, answers.board].every(Object.isFrozen), 'answers that can be edited are not validated');
  assert.deepEqual(parseAnswers(board({ project: undefined, create: true }), LABEL).board, { owner: 'octocat', ownerType: 'user', repository: 'widgets', create: true });
  const noInterface = parseAnswers(file({ userInterface: false, webInterface: false, designSystem: undefined }), LABEL);
  assert.equal(/** @type {{ designSystem?: string }} */ (noInterface).designSystem, undefined);
  assert.deepEqual(parseAnswers(file({ runtimes: ['codex'], crossFamilyReview: undefined }), LABEL).runtimes, ['codex']);
});

// A file that answers only what cannot be recommended: the board and the documents. Every other key is left to the setup.
const OPEN = { version: 1, board: COMPLETE.board, userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'docs/engineering/testing.md' };
const openFile = (changes) => JSON.stringify({ ...OPEN, ...changes });
const NOTHING = { claude: false, codex: false, gemini: false, antigravityOnly: false, herdr: false };

test('parseAnswers fills each setting the file leaves out with the recommended setup for what this machine has, and keeps each given answer', () => {
  const everything = parseAnswers(openFile({}), LABEL, { claude: true, codex: true, gemini: true });
  const { given, ...resolved } = everything;
  assert.deepEqual(resolved, {
    version: 1, runtimes: ['claude', 'codex'], crossFamilyReview: true, board: COMPLETE.board, greptile: false, directDocs: true, docSweep: true,
    herdr: true, docsSite: 'local', gemini: true, coordinator: 'claude', waitForOwner: 'on-screen', planApproval: false,
    userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'docs/engineering/testing.md',
  });
  assert.deepEqual(given, []);
  assert.ok(Object.isFrozen(given), 'the list of given keys cannot be edited');

  const codexOnly = parseAnswers(openFile({}), LABEL, { claude: false, codex: true, gemini: false });
  assert.deepEqual(codexOnly.runtimes, ['codex']);
  assert.equal('crossFamilyReview' in codexOnly, false);
  assert.equal(codexOnly.gemini, false);
  assert.equal(codexOnly.herdr, true);
  assert.equal(codexOnly.coordinator, 'codex');

  const kept = parseAnswers(openFile({ herdr: false, waitForOwner: 'always' }), LABEL, { claude: true, codex: true, gemini: true });
  assert.equal(kept.herdr, false);
  assert.equal(kept.waitForOwner, 'always');
  assert.deepEqual(kept.runtimes, ['claude', 'codex']);
  assert.equal(kept.crossFamilyReview, true);
  assert.equal(kept.planApproval, false);
  assert.equal(kept.docsSite, 'local');
  assert.deepEqual(kept.given, ['herdr', 'waitForOwner']);
});

test('parseAnswers refuses a file that names no runtime where none is detected, a coordinator without Herdr or on antigravity without gemini, and a setting the settings check refuses, each with its cause', () => {
  const messageOf = (text, detected) => {
    try {
      parseAnswers(text, LABEL, detected);
    } catch (error) {
      assert.ok(error instanceof Error);
      return error.message;
    }
    return 'no refusal';
  };
  const startsWith = (text, detected, expected) => assert.equal(messageOf(text, detected).slice(0, expected.length), expected);

  assert.equal(messageOf(openFile({}), NOTHING), "answers.json: runtimes: is required, because neither claude nor codex was found on this machine's PATH");
  startsWith(openFile({ runtimes: ['claude'], herdr: false, coordinator: 'claude' }), NOTHING, 'answers.json: coordinator: is refused where herdr is false');
  startsWith(openFile({ runtimes: ['claude', 'codex'], crossFamilyReview: true, herdr: true, coordinator: 'antigravity' }), NOTHING, 'answers.json: coordinator: must be claude or codex, or antigravity where gemini is true');
  startsWith(openFile({ runtimes: ['claude'], herdr: true, coordinator: 'codex' }), NOTHING, 'answers.json: coordinator: must be claude, or antigravity where gemini is true');
  startsWith(openFile({ runtimes: ['claude'], herdr: true, coordinator: { runtime: 'claude', model: 'opus' } }), NOTHING, 'answers.json: coordinator: must be claude, or antigravity where gemini is true');
  assert.equal(messageOf(openFile({ runtimes: ['claude'], planApproval: 'yes' }), NOTHING), 'answers.json: planApproval: must be true or false; found "yes"');
  assert.equal(messageOf(openFile({ runtimes: ['claude'], waitForOwner: 'sometimes' }), NOTHING), 'answers.json: waitForOwner: must be always or on-screen or when-needed; found "sometimes"');
});

test('parseAnswers refuses the retired workflowGuides answer', () => {
  assert.throws(() => parseAnswers(file({ workflowGuides: true }), LABEL), { message: 'answers.json: file: holds a key besides version, runtimes, crossFamilyReview, gemini, board, greptile, directDocs, docSweep, herdr, coordinator, docsSite, waitForOwner, planApproval, userInterface, webInterface, codingStandards, testingStrategy, designSystem, packs; found "workflowGuides"' });
});

test('parseAnswers defaults crossFamilyReview to true where both runtimes run and refuses it where one runs or where it is not true or false', () => {
  assert.equal(parseAnswers(file({ crossFamilyReview: undefined }), LABEL).crossFamilyReview, true);
  for (const crossFamilyReview of ['yes', 1, null, []]) {
    assert.throws(() => parseAnswers(file({ crossFamilyReview }), LABEL), /answers\.json: crossFamilyReview: must be true or false/, `value ${JSON.stringify(crossFamilyReview)}`);
  }
  assert.equal(/** @type {{ crossFamilyReview?: boolean }} */ (parseAnswers(file({ crossFamilyReview: false }), LABEL)).crossFamilyReview, false);
  for (const runtimes of [['claude'], ['codex']]) {
    for (const crossFamilyReview of [true, false]) {
      assert.throws(() => parseAnswers(file({ runtimes, crossFamilyReview }), LABEL), new RegExp(`answers\\.json: crossFamilyReview: is refused where runtimes names one runtime; found ${crossFamilyReview}`), `${runtimes[0]} ${crossFamilyReview}`);
    }
    assert.equal('crossFamilyReview' in parseAnswers(file({ runtimes, crossFamilyReview: undefined }), LABEL), false, runtimes[0]);
  }
});

test('parseAnswers refuses a file that is not one JSON object of version 1 holding exactly the known keys', () => {
  assert.throws(() => parseAnswers('{', LABEL), /^Error: answers\.json: is not valid JSON$/);
  assert.throws(() => parseAnswers('[]', LABEL), /answers\.json: file: must hold one JSON object; found \[\]/);
  assert.throws(() => parseAnswers(file({ version: 2 }), LABEL), /answers\.json: version: is unsupported by this copy \(only 1\); found 2/);
  assert.throws(() => parseAnswers(file({ docsweep: false }), LABEL), /answers\.json: file: holds a key besides .*; found "docsweep"/);
  assert.throws(() => parseAnswers(file({ testingStrategy: undefined }), LABEL), /answers\.json: testingStrategy: is required/);
  assert.throws(() => parseAnswers(file({ runtimes: undefined }), LABEL), /answers\.json: runtimes: is required/);
  assert.throws(() => parseAnswers(file({ runtimes: [] }), LABEL), /answers\.json: runtimes: must be a non-empty array naming claude, codex or both/);
  assert.throws(() => parseAnswers(file({ greptile: 'no' }), LABEL), /answers\.json: greptile: must be true or false; found "no"/);
  assert.throws(() => parseAnswers(board({ extra: 1 }), LABEL), /answers\.json: board: holds a key besides .*; found "extra"/);
  assert.throws(() => validateAnswers(null, LABEL), /answers\.json: file: must hold one JSON object; found null/);
});

test('parseAnswers refuses a board that names both a project and create, or neither, a kind of owner that is neither user nor organization, or an owner or repository that is not a GitHub name', () => {
  assert.throws(() => parseAnswers(board({ create: true }), LABEL), /answers\.json: board: must hold exactly one of project and create/);
  assert.throws(() => parseAnswers(board({ project: undefined }), LABEL), /answers\.json: board: must hold exactly one of project and create/);
  assert.throws(() => parseAnswers(board({ project: undefined, create: false }), LABEL), /answers\.json: board\.create: must be true; found false/);
  assert.throws(() => parseAnswers(board({ ownerType: 'team' }), LABEL), /answers\.json: board\.ownerType: must be "user" or "organization"; found "team"/);
  for (const owner of ['', '-octo', 'octo-', 'oc--to', 'oc to', 'octo_cat', 'o'.repeat(40), 7]) {
    assert.throws(() => parseAnswers(board({ owner }), LABEL), /answers\.json: board\.owner: must be 1 to 39 letters, digits or hyphens/, `owner ${JSON.stringify(owner)}`);
  }
  for (const repository of ['', '.', '..', 'wid gets', 'wid/gets', 'r'.repeat(101), 7]) {
    assert.throws(() => parseAnswers(board({ repository }), LABEL), /answers\.json: board\.repository: must be 1 to 100 letters, digits, dots, hyphens or underscores/, `repository ${JSON.stringify(repository)}`);
  }
  for (const project of [0, -1, 1.5, '7', Number.MAX_SAFE_INTEGER + 1, null]) {
    assert.throws(() => parseAnswers(board({ project }), LABEL), /answers\.json: board\.project: must be a whole number of 1 or more/, `project ${JSON.stringify(project)}`);
  }
  assert.equal(parseAnswers(board({ owner: 'a-b-1', repository: 'my_repo.v2-x' }), LABEL).board.repository, 'my_repo.v2-x');
});

test('parseAnswers refuses create under an organisation and names the fields a board made by hand must hold', () => {
  const message = /** @type {string} */ ((() => {
    try {
      parseAnswers(board({ ownerType: 'organization', project: undefined, create: true }), LABEL);
    } catch (error) {
      return /** @type {Error} */ (error).message;
    }
    return undefined;
  })());
  assert.match(message, /^answers\.json: board\.create: is refused under an organisation: this command makes a board only under a personal account/);
  assert.ok(message.includes(`single-select field "Status" with the options ${STATUS_OPTIONS.join(', ')}`), message);
  assert.ok(message.includes(`single-select field "${ROUTING_FIELD}" with the options ${ROUTING_OPTIONS.join(', ')}`), message);
  assert.match(message, /answer with the number of that project; found true$/);
  assert.equal(parseAnswers(board({ ownerType: 'organization' }), LABEL).board.ownerType, 'organization');
});

// The board of a markdown install: the GitHub repository its pull requests live in, and no project.
const MARKDOWN_BOARD = { tracker: 'markdown', owner: 'octocat', ownerType: 'user', repository: 'widgets' };
const markdownFile = (changes = {}) => file({ board: MARKDOWN_BOARD, docSweep: false, ...changes });

test('parseAnswers reads a markdown board as the owner, kind of owner and repository with no project, validated as for GitHub, and a github or absent tracker as before', () => {
  const answers = parseAnswers(markdownFile(), LABEL);
  assert.deepEqual(answers.board, MARKDOWN_BOARD);
  assert.ok(Object.isFrozen(answers.board), 'answers that can be edited are not validated');
  assert.equal(parseAnswers(markdownFile({ docSweep: undefined }), LABEL).docSweep, false);
  assert.deepEqual(parseAnswers(markdownFile({ board: { ...MARKDOWN_BOARD, ownerType: 'organization' } }), LABEL).board.ownerType, 'organization');
  assert.deepEqual(parseAnswers(board({ tracker: 'github' }), LABEL).board, COMPLETE.board, 'a github tracker answer is the board answer of today');
  assert.deepEqual(parseAnswers(board({ tracker: 'github', project: undefined, create: true }), LABEL).board, { owner: 'octocat', ownerType: 'user', repository: 'widgets', create: true });
  for (const owner of ['-octo', 'o'.repeat(40), 7]) {
    assert.throws(() => parseAnswers(markdownFile({ board: { ...MARKDOWN_BOARD, owner } }), LABEL), /answers\.json: board\.owner: must be 1 to 39 letters, digits or hyphens/, `owner ${JSON.stringify(owner)}`);
  }
  assert.throws(() => parseAnswers(markdownFile({ board: { ...MARKDOWN_BOARD, ownerType: 'team' } }), LABEL), /answers\.json: board\.ownerType: must be "user" or "organization"; found "team"/);
  assert.throws(() => parseAnswers(markdownFile({ board: { ...MARKDOWN_BOARD, repository: 'wid gets' } }), LABEL), /answers\.json: board\.repository: must be 1 to 100 letters, digits, dots, hyphens or underscores/);
});

test('parseAnswers refuses a board tracker other than github, markdown, linear, jira or azure', () => {
  for (const tracker of ['gitlab', 'Markdown', 'Linear', '', null, true, 7]) {
    assert.throws(() => parseAnswers(board({ tracker }), LABEL), /answers\.json: board\.tracker: must be "github", "markdown", "linear", "jira" or "azure"/, `tracker ${JSON.stringify(tracker)}`);
  }
});

// The board of a Linear install: the GitHub repository its pull requests live in, the team key and no project.
const LINEAR_BOARD = { tracker: 'linear', owner: 'octocat', ownerType: 'user', repository: 'widgets', team: 'ENG' };

test('validateBoard takes a linear board with a team key and refuses a team elsewhere, a project or create under linear, and a lowercase team', () => {
  const taken = validateBoard(LINEAR_BOARD, LABEL);
  assert.deepEqual(taken, LINEAR_BOARD);
  assert.ok(Object.isFrozen(taken), 'answers that can be edited are not validated');
  assert.equal(/** @type {{ team?: string }} */ (validateBoard({ ...LINEAR_BOARD, team: 'A1' }, LABEL)).team, 'A1');
  assert.deepEqual(parseAnswers(file({ board: LINEAR_BOARD, docSweep: false }), LABEL).board, LINEAR_BOARD);

  const teamElsewhere = /answers\.json: board\.team: is refused unless the tracker is "linear"; found "ENG"/;
  for (const held of [{}, { tracker: 'github' }, { tracker: 'markdown', project: undefined }]) {
    assert.throws(() => validateBoard({ ...COMPLETE.board, ...held, team: 'ENG' }, LABEL), teamElsewhere, JSON.stringify(held));
  }

  const noProject = /answers\.json: board: must hold neither project nor create under the linear tracker, which has no GitHub Project; found /;
  for (const held of [{ project: 7 }, { create: true }, { create: false }, { project: 7, create: true }, { project: null }]) {
    assert.throws(() => validateBoard({ ...LINEAR_BOARD, ...held }, LABEL), noProject, JSON.stringify(held));
  }

  for (const team of ['eng', 'Eng', '', '1ENG', 'EN-G', 'ENG ', 7, null]) {
    assert.throws(() => validateBoard({ ...LINEAR_BOARD, team }, LABEL), /answers\.json: board\.team: must be the key of the Linear team, capital letters and digits starting with a letter, such as ENG; found /, `team ${JSON.stringify(team)}`);
  }
  assert.throws(() => validateBoard({ ...LINEAR_BOARD, team: undefined }, LABEL), /answers\.json: board\.team: must be the key of the Linear team/);
});

test('ANTI-REGRESSION: a markdown board answer holding project or create is refused', () => {
  const refused = /answers\.json: board: must hold neither project nor create under the markdown tracker, which has no GitHub Project; found /;
  for (const held of [{ project: 7 }, { create: true }, { create: false }, { project: 7, create: true }, { project: null }]) {
    assert.throws(() => parseAnswers(markdownFile({ board: { ...MARKDOWN_BOARD, ...held } }), LABEL), refused, JSON.stringify(held));
  }
});

test('a markdown or linear board answer with docSweep true is refused', () => {
  assert.throws(() => parseAnswers(markdownFile({ docSweep: true }), LABEL), /answers\.json: docSweep: is refused under the markdown tracker, because the documentation sweep files a GitHub issue; found true/);
  assert.throws(() => parseAnswers(file({ board: LINEAR_BOARD, docSweep: true }), LABEL), /answers\.json: docSweep: is refused under the linear tracker, because the documentation sweep files a GitHub issue; found true/);
  assert.equal(parseAnswers(file({ docSweep: true }), LABEL).docSweep, true, 'the sweep stays available to a GitHub board');
});

test('parseAnswers refuses a web interface without a user interface, and a design system answer without one', () => {
  const none = { userInterface: false, designSystem: undefined };
  assert.throws(() => parseAnswers(file({ ...none, webInterface: true }), LABEL), /answers\.json: webInterface: must be false where userInterface is false; found true/);
  assert.throws(() => parseAnswers(file({ ...none, webInterface: false, designSystem: 'starter' }), LABEL), /answers\.json: designSystem: is refused where userInterface is false; found "starter"/);
  assert.throws(() => parseAnswers(file({ designSystem: undefined }), LABEL), /answers\.json: designSystem: is required where userInterface is true/);
  assert.equal(parseAnswers(file({ ...none, webInterface: false }), LABEL).userInterface, false);
});

// new behaviour: the oracle is the plan's selection rule: the five fixed packs, none when left out or empty, and each
// refusal naming the packs answer, its cause and the value it found.
test('parseAnswers reads packs as an optional list of the five fixed packs, none when left out or empty, and refuses a non-list, an unknown or repeated pack, and ui-web without a web interface, each with its cause', () => {
  const packsOf = (changes) => /** @type {{ packs?: string[] }} */ (parseAnswers(file(changes), LABEL)).packs;
  for (const changes of [{}, { packs: [] }]) {
    assert.equal('packs' in parseAnswers(file(changes), LABEL), false, JSON.stringify(changes));
  }
  assert.deepEqual(packsOf({ packs: ['api-data', 'python'] }), ['api-data', 'python']);
  assert.deepEqual(packsOf({ packs: ['cli-infra', 'ui-web', 'api-data', 'typescript', 'python'] }), ['cli-infra', 'ui-web', 'api-data', 'typescript', 'python']);

  const noWeb = { userInterface: false, webInterface: false, designSystem: undefined };
  const refused = [
    [{ packs: 'python' }, /^answers\.json: packs: .*\b(list|array)\b.*; found "python"$/],
    [{ packs: { python: true } }, /^answers\.json: packs: .*\b(list|array)\b.*; found \{"python":true\}$/],
    [{ packs: null }, /^answers\.json: packs: .*\b(list|array)\b.*; found null$/],
    [{ packs: ['python', 7] }, /^answers\.json: packs: .*cli-infra, ui-web, api-data, typescript(,| or) python.*; found 7$/],
    [{ packs: ['rust'] }, /^answers\.json: packs: .*cli-infra, ui-web, api-data, typescript(,| or) python.*; found "rust"$/],
    [{ packs: ['../python'] }, /^answers\.json: packs: .*cli-infra, ui-web, api-data, typescript(,| or) python.*; found "\.\.\/python"$/],
    [{ packs: ['packs/python'] }, /^answers\.json: packs: .*cli-infra, ui-web, api-data, typescript(,| or) python.*; found "packs\/python"$/],
    [{ packs: ['Python'] }, /^answers\.json: packs: .*cli-infra, ui-web, api-data, typescript(,| or) python.*; found "Python"$/],
    [{ packs: ['python', 'api-data', 'python'] }, /^answers\.json: packs: .*(repeat|more than once|twice|duplicate).*; found "python"$/],
    [{ ...noWeb, packs: ['ui-web'] }, /^answers\.json: packs: .*web ?interface.*; found "ui-web"$/i],
    [{ webInterface: false, packs: ['python', 'ui-web'] }, /^answers\.json: packs: .*web ?interface.*; found "ui-web"$/i],
  ];
  for (const [changes, cause] of refused) {
    assert.throws(() => parseAnswers(file(changes), LABEL), { message: cause }, JSON.stringify(changes));
  }
});

test('parseAnswers refuses a document path that leaves the repository, cannot be written as a link, or holds a .git segment in any letter case', () => {
  for (const key of ['codingStandards', 'testingStrategy', 'designSystem']) {
    for (const path of ['../outside.md', 'docs/../outside.md', 'docs/./a.md', '/etc/a.md', 'docs/a b.md', 'docs\\a.md', 'docs/a(1).md', 'docs//a.md', 'docs/', '', 7, '.git/config', 'docs/.GIT/a.md', 'docs/.Git']) {
      assert.throws(() => parseAnswers(file({ [key]: path }), LABEL), new RegExp(`answers\\.json: ${key}: must be "starter" or a repository-relative path`), `${key} ${JSON.stringify(path)}`);
    }
    for (const path of ['docs/Team_notes-v2.1/ENGINEERING.md', 'docs/.github/a.md', 'docs/a.git']) {
      assert.equal(parseAnswers(file({ [key]: path }), LABEL)[key], path);
    }
  }
});

// A scripted `ask`: it checks each question against the next expected one and answers it, and fails loudly on a
// question that was not expected, so a question asked too early or too often cannot pass.
function scripted(script) {
  const remaining = [...script];
  const asked = [];
  const ask = async (question) => {
    asked.push(question);
    const next = remaining.shift();
    assert.ok(next, `unexpected question: ${question}`);
    assert.equal(question, next.question);
    return next.reply;
  };
  return { ask, asked, finished: () => remaining.length === 0 };
}

const TRACKER_Q = 'Where should cards live: a GitHub Project board (teams), Markdown files in this repository (one person), a Linear team, a Jira Cloud project, or an Azure Boards project? (github/markdown/linear/jira/azure)';
const TEAM_Q = 'The key of the Linear team that will hold the cards, the prefix of its issue IDs such as ENG:';
const teamRefusal = (reply) => `"${reply}" is not a team key, which starts with a capital letter followed by capital letters and digits, so it was not taken. `;
const OWNER_Q = 'GitHub login that owns the board, a personal account or an organisation:';
const REPOSITORY_Q = 'The name of this repository on GitHub:';
const DIRECT_DOCS_Q = 'The direct documentation route uses a local hook and requires GitHub to allow your identity to bypass the required checks on main. This command does not check or change that setting. Skipping the hook bypasses its path restriction. Push authorisation is still required. Install the default documentation gate? (yes/no)';
const INTERFACE_Q = 'Does the project have a user interface? (yes/no)';
const WEB_Q = 'Is it a web interface, driven in a browser? (yes/no)';
const document = (name) => `${name}: the path of your existing document, or "starter" for a blank page to fill:`;
const PACKS_Q = (fallback) => `Which packs apply? Each adds a short rules page read only for that kind of work. (cli-infra, ui-web, api-data, typescript, python, comma-separated, or none; Enter for ${fallback})`;

const bothFront = () => [
  { question: NOTHING_Q, reply: 'neither' },
  { question: `"neither" is not one of claude, codex and gemini, so the reply was not taken. ${NOTHING_Q}`, reply: ' claude, Codex ' },
];

test('askAnswers builds the same answers from typed replies, records the kind of owner as user or organization, and asks only the questions earlier replies call for', async () => {
  // Approved: the tools question names the refusal cause and an empty or typed reply is taken (plan, Questions and Refusal with cause);
  // each defaulted prompt takes Enter and a reply outside its choices is asked again with its cause in front.
  const personal = scripted([
    ...bothFront(),
    { question: CROSS_Q(false), reply: 'yes' },
    { question: `${WHO_LINE}\n${herdrQuestion(false)}`, reply: 'maybe' },
    { question: notTaken('maybe', 'yes/no', `${WHO_LINE}\n${herdrQuestion(false)}`), reply: ' Yes ' },
    { question: 'Which runtime should run the Herdr coordinator? (claude/codex, Enter for claude)', reply: '' },
    { question: WAIT_Q, reply: '' },
    { question: PLAN_Q, reply: '' },
    { question: TRACKER_Q, reply: 'unsupported' },
    { question: notTaken('unsupported', 'github/markdown/linear/jira/azure', TRACKER_Q), reply: ' GitHub ' },
    { question: OWNER_Q, reply: 'octocat' },
    { question: PERSONAL_Q, reply: 'person' },
    { question: notTaken('person', 'personal/organisation/organization', PERSONAL_Q), reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: PROJECT_Q, reply: '7' },
    { question: SITE_Q, reply: '' },
    { question: SWEEP_Q, reply: 'yes' },
    { question: GREPTILE_DEFAULT_Q, reply: 'maybe' },
    { question: notTaken('maybe', 'yes/no', GREPTILE_DEFAULT_Q), reply: 'no' },
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'YES' },
    { question: WEB_Q, reply: 'yes' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'docs/engineering/testing.md' },
    { question: document('Design system'), reply: 'starter' },
    { question: PACKS_Q('ui-web'), reply: 'none' },
  ]);
  assert.deepEqual(await askAnswers(personal.ask), { ...COMPLETE, herdr: true, docsSite: 'local', coordinator: 'claude', gemini: false, waitForOwner: 'on-screen', planApproval: false, given: ['runtimes', 'crossFamilyReview', 'gemini', 'greptile', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'] });
  assert.ok(personal.finished());

  const organisation = scripted([
    ...frontSteps('claude'),
    { question: TRACKER_Q, reply: 'github' },
    { question: OWNER_Q, reply: 'acme' },
    { question: 'Is acme a personal account or an organisation? (personal/organisation)', reply: 'Organisation' },
    { question: REPOSITORY_Q, reply: 'tools' },
    { question: 'Number of the existing GitHub Project to use as the board (this command makes a board only under a personal account):', reply: '12' },
    { question: SITE_Q, reply: '' },
    { question: SWEEP_Q, reply: 'no' },
    { question: GREPTILE_DEFAULT_Q, reply: 'yes' },
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  assert.deepEqual(await askAnswers(organisation.ask), {
    version: 1,
    runtimes: ['claude'],
    board: { owner: 'acme', ownerType: 'organization', repository: 'tools', project: 12 },
    greptile: true,
    directDocs: true,
    docSweep: false,
    herdr: false,
    docsSite: 'local',
    gemini: false,
    waitForOwner: 'on-screen',
    planApproval: false,
    given: ['runtimes', 'gemini', 'greptile', 'docSweep', 'herdr', 'docsSite', 'waitForOwner', 'planApproval'],
    userInterface: false,
    webInterface: false,
    codingStandards: 'starter',
    testingStrategy: 'starter',
  });
  assert.ok(organisation.finished());

  const created = scripted([
    ...frontSteps('codex'),
    { question: TRACKER_Q, reply: 'github' },
    { question: OWNER_Q, reply: 'octocat' },
    { question: PERSONAL_Q, reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: PROJECT_Q, reply: 'create' },
    { question: 'Create a GitHub Project named "widgets" under octocat, with the Status and Workstream fields the workflow reads? (yes/no)', reply: 'no' },
  ]);
  await assert.rejects(askAnswers(created.ask), (error) => {
    assert.equal(/** @type {{ declined?: boolean }} */ (error).declined, true);
    assert.equal(/** @type {Error} */ (error).message, 'No board was created and nothing was written. Run again and answer with the number of an existing GitHub Project.');
    return true;
  });
  assert.ok(created.finished(), 'the extras must not be asked after a no');

  const malformed = scripted([
    ...frontSteps('codex'),
    { question: TRACKER_Q, reply: 'github' },
    { question: OWNER_Q, reply: '-octocat' },
    { question: 'Is -octocat a personal account or an organisation? (personal/organisation)', reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: PROJECT_Q, reply: 'seven' },
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: '../x.md' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  await assert.rejects(askAnswers(malformed.ask), (error) => {
    assert.equal(/** @type {{ declined?: boolean }} */ (error).declined, undefined);
    assert.match(/** @type {Error} */ (error).message, /^answers: board\.owner: must be 1 to 39 letters/);
    return true;
  });

  const organisationCreate = scripted([
    ...frontSteps('codex'),
    { question: TRACKER_Q, reply: 'github' },
    { question: OWNER_Q, reply: 'acme' },
    { question: 'Is acme a personal account or an organisation? (personal/organisation)', reply: 'organization' },
    { question: REPOSITORY_Q, reply: 'tools' },
    { question: 'Number of the existing GitHub Project to use as the board (this command makes a board only under a personal account):', reply: 'create' },
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  await assert.rejects(askAnswers(organisationCreate.ask), (error) => {
    assert.equal(/** @type {{ declined?: boolean }} */ (error).declined, undefined);
    assert.match(/** @type {Error} */ (error).message, /^answers: board\.create: is refused under an organisation: .*Status.*answer with the number of that project; found true$/);
    return true;
  });
  assert.ok(organisationCreate.finished(), 'no confirmation question is asked under an organisation');
});

test('askAnswers asks the cross-family question only where both runtimes run and records a yes as true and a no as false', async () => {
  // Everything after the settings questions, for a project with no user interface.
  const rest = (owner) => [
    { question: TRACKER_Q, reply: 'github' },
    { question: OWNER_Q, reply: owner },
    { question: `Is ${owner} a personal account or an organisation? (personal/organisation)`, reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: PROJECT_Q, reply: '7' },
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ];
  // Both runtimes with Herdr off: the settings questions after the cross-family one.
  const both = (cross) => [
    { question: NOTHING_Q, reply: 'claude, codex' },
    ...cross,
    { question: `${WHO_LINE}\n${herdrQuestion(false)}`, reply: 'no' },
    { question: WAIT_Q, reply: '' },
    { question: PLAN_Q, reply: '' },
  ];
  const declined = scripted([...both([{ question: CROSS_Q(false), reply: 'maybe' }, { question: notTaken('maybe', 'yes/no', CROSS_Q(false)), reply: 'no' }]), ...rest('octocat')]);
  assert.equal(/** @type {{ crossFamilyReview?: boolean }} */ (await askAnswers(declined.ask)).crossFamilyReview, false);
  assert.ok(declined.finished());

  const authorized = scripted([...both([{ question: CROSS_Q(false), reply: ' YES ' }]), ...rest('octocat')]);
  assert.equal(/** @type {{ crossFamilyReview?: boolean }} */ (await askAnswers(authorized.ask)).crossFamilyReview, true);
  assert.ok(authorized.finished());

  for (const runtime of ['claude', 'codex']) {
    const single = scripted([...frontSteps(runtime), ...rest('octocat')]);
    assert.equal('crossFamilyReview' in await askAnswers(single.ask), false, runtime);
    assert.ok(single.finished(), runtime);
  }
});

test('askAnswers asks where cards live first among the board questions, naming each choice and who it is for', async () => {
  const asked = [];
  const replies = ['claude', 'no', '', '', 'github', 'octocat', 'personal', 'widgets', '7', '', '', '', 'yes', 'no', 'starter', 'starter', ''];
  await askAnswers(async (question) => {
    asked.push(question);
    return replies.shift();
  });
  assert.equal(asked[4], TRACKER_Q);
  assert.equal(asked[5], OWNER_Q);
});

test('askAnswers on markdown asks the owner, kind of owner and repository, never the project or the sweep, and records the sweep as off', async () => {
  const markdown = scripted([
    ...frontSteps('claude', 'yes'),
    { question: TRACKER_Q, reply: ' Markdown ' },
    { question: OWNER_Q, reply: 'octocat' },
    { question: PERSONAL_Q, reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: SITE_Q, reply: '' },
    { question: GREPTILE_DEFAULT_Q, reply: 'no' },
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  assert.deepEqual(await askAnswers(markdown.ask), {
    version: 1,
    runtimes: ['claude'],
    board: MARKDOWN_BOARD,
    greptile: false,
    directDocs: true,
    docSweep: false,
    herdr: true,
    docsSite: 'local',
    coordinator: 'claude',
    gemini: false,
    waitForOwner: 'on-screen',
    planApproval: false,
    given: ['runtimes', 'gemini', 'greptile', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'],
    userInterface: false,
    webInterface: false,
    codingStandards: 'starter',
    testingStrategy: 'starter',
  });
  assert.ok(markdown.finished());
});

test('askAnswers under linear asks for the team key until it is valid and skips the documentation sweep', async () => {
  const linear = scripted([
    ...frontSteps('claude', 'yes'),
    { question: TRACKER_Q, reply: ' Linear ' },
    { question: OWNER_Q, reply: 'octocat' },
    { question: PERSONAL_Q, reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: TEAM_Q, reply: 'eng' },
    { question: `${teamRefusal('eng')}${TEAM_Q}`, reply: '' },
    { question: `${teamRefusal('')}${TEAM_Q}`, reply: '1ENG' },
    { question: `${teamRefusal('1ENG')}${TEAM_Q}`, reply: ' ENG ' },
    { question: SITE_Q, reply: '' },
    { question: GREPTILE_DEFAULT_Q, reply: 'no' },
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  assert.deepEqual(await askAnswers(linear.ask), {
    version: 1,
    runtimes: ['claude'],
    board: LINEAR_BOARD,
    greptile: false,
    directDocs: true,
    docSweep: false,
    herdr: true,
    docsSite: 'local',
    coordinator: 'claude',
    gemini: false,
    waitForOwner: 'on-screen',
    planApproval: false,
    given: ['runtimes', 'gemini', 'greptile', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'],
    userInterface: false,
    webInterface: false,
    codingStandards: 'starter',
    testingStrategy: 'starter',
  });
  assert.ok(linear.finished(), 'every scripted question was asked, and none beyond them');
  assert.ok(!linear.asked.some((question) => /documentation sweep|Number of the existing GitHub Project|API key|token/i.test(question)), JSON.stringify(linear.asked));
});

// The onboarding questions, written out by hand from the settled flow. `detected` is passed to askAnswers as its second
// argument, so the suggestions never depend on this machine's PATH.
const askDetecting = (ask, detected) => askAnswers(ask, detected);
const DETECTED = { claude: true, codex: true, gemini: true, antigravityOnly: false, herdr: true };
const WINDOWS_NOTE = process.platform === 'win32' ? " On Windows, Gemini does no reviews, because Antigravity's terminal sandboxing cannot be verified there." : '';
const found = (names) => `Which do you have? Claude (Claude Code), Codex and Gemini (through Antigravity): type the ones you use from claude, codex and gemini, separated by commas. Gemini runs through the agy command. On this machine's PATH: ${names}; that only suggests.${WINDOWS_NOTE} (Enter for ${names})`;
const CROSS_FAMILY_BODY = `With both runtimes, a review the workflow's tiers call cross-family goes to the other model family: the code it reads, the diff, the plan and the card with its comments are sent to that runtime's provider, so your Claude Code and your Codex subscriptions each receive them. Yes records your standing authorization for those reviews as "crossFamilyReview": true in .agents/factory-settings.json; no records nothing, and each job then asks before its first such review. It is not push authorisation or any other approval, and it answers no permission prompt that Claude Code, Codex or the operating system shows.`;
const ANTIGRAVITY_NOTE = " A review Gemini runs sends the code it reads, the diff, the plan and the card with its comments to Google's Antigravity.";
const CROSS_Q = (gemini) => `${CROSS_FAMILY_BODY}${gemini ? ANTIGRAVITY_NOTE : ''} Authorize cross-family review? (yes/no, Enter for yes)`;
const GEMINI_LINE = "Gemini reviews only where Claude and Codex check each other's work, so this install records no Gemini review; Gemini stays available to run the Herdr coordinator.";
const WHO_LINE = 'Who does each job: the recommended setup gives each job its own seat, a role whose model and effort the workflow ships and retunes with each release. Planning and reviewing run on the strongest models, building on a model sized to the work, and exploring and testing on a fast one. Where Claude and Codex are both present, reviews go to the other family. You can change who does each job later in Settings.';
const herdrQuestion = (onPath) => `Herdr is highly recommended: it gives you a coordinator that picks up Ready cards and runs several jobs side by side, and a queue panel showing what needs you, what is running and what is next. ${onPath ? "Herdr is on this machine's PATH." : "Herdr is not on this machine's PATH; each machine installs it through the herdr-setup skill."} Use Herdr? (yes/no, Enter for yes)`;
const COORDINATOR_Q_GEMINI = "Which runtime should run the Herdr coordinator? antigravity runs it in Google's Antigravity, which then receives the coordinator's conversation. (claude/codex/antigravity, Enter for claude)";
const WAIT_Q = 'When should finished work wait for your yes? always: every finished card waits; on-screen: a card waits when its change shows on screen, and merges on its evidence otherwise; never: a card merges on its evidence, recorded as when-needed. In every choice a card still waits when one of the risky-case wait reasons holds. Herdr jobs do not follow this setting yet: a Herdr job for a Ready card merges on its evidence unless its card carries the show-me-first marker. (always/on-screen/never, Enter for on-screen)';
const PLAN_Q = 'Approve each plan before anything is built? (yes/no, Enter for no)';
const SITE_Q = "Turn on the docs website, which renders this repository's documents as one site you build and open on your machine? (yes/no, Enter for yes)";
const SWEEP_Q = 'Turn on the weekly docs check, the documentation sweep? Yes installs the sweep-scope check and its parser packages, the documentation standard, the sweep and day-after triage manuals and the documentation format pages; the two routines run only once you create them as cloud routines on your Claude account. No leaves all of it out. (yes/no, Enter for yes)';
const GREPTILE_DEFAULT_Q = 'Turn on the Greptile external review add-on? The repository must be connected in the Greptile dashboard first. (yes/no, Enter for no)';
const PROJECT_Q = 'Number of the existing GitHub Project to use as the board, or "create" to have one made:';
const PERSONAL_Q = 'Is octocat a personal account or an organisation? (personal/organisation)';
const NOTHING_Q = found('nothing found').replace(' (Enter for nothing found)', '');
const notTaken = (reply, choices, question) => `"${reply}" is not one of ${choices}, so it was not taken. ${question}`;

// The questions asked first on a machine where nothing is detected, for one runtime: the tools, the Herdr question with
// its explanation, the coordinator where Herdr is on, when work waits and plan approval. The coordinator names the
// runtime, which is the one choice and the default.
const frontSteps = (tools, herdr = 'no') => [
  { question: NOTHING_Q, reply: tools },
  { question: `${WHO_LINE}\n${herdrQuestion(false)}`, reply: herdr },
  ...(herdr === 'yes' ? [{ question: `Which runtime should run the Herdr coordinator? (${tools}, Enter for ${tools})`, reply: '' }] : []),
  { question: WAIT_Q, reply: '' },
  { question: PLAN_Q, reply: '' },
];
// The extras that follow a GitHub board, then the questions after them.
const extraSteps = (greptile = 'no') => [
  { question: SITE_Q, reply: '' },
  { question: SWEEP_Q, reply: '' },
  { question: GREPTILE_DEFAULT_Q, reply: greptile },
];

// The board questions and the rest, answered with literal replies.
const boardSteps = [
  { question: TRACKER_Q, reply: 'github' },
  { question: OWNER_Q, reply: 'octocat' },
  { question: PERSONAL_Q, reply: 'personal' },
  { question: REPOSITORY_Q, reply: 'widgets' },
  { question: PROJECT_Q, reply: '7' },
];
const tailSteps = [
  { question: DIRECT_DOCS_Q, reply: 'yes' },
  { question: INTERFACE_Q, reply: 'no' },
  { question: document('Coding standards'), reply: 'starter' },
  { question: document('Testing strategy'), reply: 'starter' },
  { question: PACKS_Q('none'), reply: '' },
];

test('askAnswers asks the onboarding questions in order, explains who does each job before the Herdr question, and skips each one an earlier answer makes moot', async () => {
  const everything = scripted([
    { question: found('claude, codex, gemini'), reply: '' },
    { question: CROSS_Q(true), reply: '' },
    { question: `${WHO_LINE}\n${herdrQuestion(true)}`, reply: '' },
    { question: COORDINATOR_Q_GEMINI, reply: '' },
    { question: WAIT_Q, reply: '' },
    { question: PLAN_Q, reply: '' },
    ...boardSteps,
    { question: SITE_Q, reply: '' },
    { question: SWEEP_Q, reply: '' },
    { question: GREPTILE_DEFAULT_Q, reply: '' },
    ...tailSteps,
  ]);
  const answers = await askDetecting(everything.ask, DETECTED);
  assert.ok(everything.finished(), 'every question was asked, in order, and none beyond them');
  assert.equal(answers.coordinator, 'claude');
  assert.equal(answers.herdr, true);

  const single = scripted([
    { question: found('claude, gemini'), reply: 'claude, gemini' },
    { question: `${GEMINI_LINE}\n${WHO_LINE}\n${herdrQuestion(false)}`, reply: 'no' },
    { question: WAIT_Q, reply: 'always' },
    { question: PLAN_Q, reply: 'yes' },
    ...boardSteps,
    { question: SITE_Q, reply: 'yes' },
    { question: SWEEP_Q, reply: 'no' },
    { question: GREPTILE_DEFAULT_Q, reply: 'no' },
    ...tailSteps,
  ]);
  const claudeOnly = await askDetecting(single.ask, { ...DETECTED, codex: false, herdr: false });
  assert.ok(single.finished(), 'neither the cross-family question nor the coordinator question is asked');
  assert.deepEqual(claudeOnly.runtimes, ['claude']);
  assert.equal(claudeOnly.gemini, true);
  assert.equal(claudeOnly.herdr, false);
  assert.equal('coordinator' in claudeOnly, false);
});

test('askAnswers suggests the recommended setup on each empty reply and refuses any other reply with its cause', async () => {
  const script = scripted([
    { question: found('claude, codex, gemini'), reply: 'cobol' },
    { question: `"cobol" is not one of claude, codex and gemini, so the reply was not taken. ${found('claude, codex, gemini')}`, reply: 'gemini' },
    { question: `"gemini" names neither claude nor codex, and the workflow runs on at least one of them, so the reply was not taken. ${found('claude, codex, gemini')}`, reply: '' },
    { question: CROSS_Q(true), reply: '' },
    { question: `${WHO_LINE}\n${herdrQuestion(true)}`, reply: '' },
    { question: COORDINATOR_Q_GEMINI, reply: '' },
    { question: WAIT_Q, reply: 'sometimes' },
    { question: `"sometimes" is not one of always/on-screen/never, so it was not taken. ${WAIT_Q}`, reply: '' },
    { question: PLAN_Q, reply: '' },
    ...boardSteps,
    { question: SITE_Q, reply: '' },
    { question: SWEEP_Q, reply: '' },
    { question: GREPTILE_DEFAULT_Q, reply: '' },
    ...tailSteps,
  ]);
  const answers = await askDetecting(script.ask, DETECTED);
  assert.ok(script.finished());
  assert.deepEqual(answers, {
    version: 1, runtimes: ['claude', 'codex'], crossFamilyReview: true, gemini: true, herdr: true, coordinator: 'claude',
    waitForOwner: 'on-screen', planApproval: false, docsSite: 'local', docSweep: true, greptile: false,
    board: { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 }, directDocs: true,
    userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter',
    given: ['runtimes', 'crossFamilyReview', 'gemini', 'greptile', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'],
  });
});

// new behaviour: the oracle is the brief's question 1, which keeps the PATH sentence and offers no Enter for gemini alone.
test('askAnswers, where only agy is on PATH, names gemini as found and offers no Enter, since gemini alone cannot run the workflow', async () => {
  const script = scripted([
    { question: found('gemini').replace(' (Enter for gemini)', ''), reply: 'claude' },
    ...frontSteps('claude').slice(1),
    ...boardSteps,
    ...extraSteps(),
    ...tailSteps,
  ]);
  await askDetecting(script.ask, { ...NOTHING, gemini: true });
  assert.ok(script.finished(), 'every question was asked, in order, and none beyond them');
});

// new behaviour: the oracle is the plan's packs question, asked last, whose Enter takes ui-web for a web interface and
// none otherwise.
test('askAnswers asks the packs question last, offers ui-web for a web interface as the Enter default, and asks again with the cause after a refused reply', async () => {
  const web = scripted([
    ...frontSteps('claude'),
    ...boardSteps,
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'yes' },
    { question: WEB_Q, reply: 'yes' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: document('Design system'), reply: 'starter' },
    { question: PACKS_Q('ui-web'), reply: '' },
  ]);
  assert.deepEqual(/** @type {{ packs?: string[] }} */ (await askAnswers(web.ask)).packs, ['ui-web']);
  assert.ok(web.finished(), 'every question was asked, in order, and none beyond them');

  // Without a web interface the packs question offers none; a reply naming no pack is asked again with its cause in front.
  const before = scripted([
    ...frontSteps('claude'),
    ...boardSteps,
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
  ]);
  const packQuestions = [];
  const replies = ['rust', 'api-data, python'];
  const answers = await askAnswers(async (question) => {
    if (!question.endsWith(PACKS_Q('none'))) return before.ask(question);
    assert.ok(before.finished(), `the packs question was asked before: ${JSON.stringify(before.asked)}`);
    packQuestions.push(question);
    return replies.shift() ?? assert.fail(`asked again after an accepted reply: ${question}`);
  });
  assert.deepEqual(/** @type {{ packs?: string[] }} */ (answers).packs, ['api-data', 'python']);
  assert.equal(packQuestions.length, 2, JSON.stringify(packQuestions));
  assert.equal(packQuestions[0], PACKS_Q('none'));
  assert.match(packQuestions[1].slice(0, -PACKS_Q('none').length), /"rust"/);

  // ui-web typed without a web interface is refused with the web interface as its cause, then a valid reply is taken.
  const noWeb = scripted([
    ...frontSteps('claude'),
    ...boardSteps,
    ...extraSteps(),
    { question: DIRECT_DOCS_Q, reply: 'yes' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
  ]);
  const webQuestions = [];
  const webReplies = ['ui-web', 'python'];
  const webAnswers = await askAnswers(async (question) => {
    if (!question.endsWith(PACKS_Q('none'))) return noWeb.ask(question);
    webQuestions.push(question);
    return webReplies.shift() ?? assert.fail(`asked again after an accepted reply: ${question}`);
  });
  assert.deepEqual(/** @type {{ packs?: string[] }} */ (webAnswers).packs, ['python']);
  assert.equal(webQuestions.length, 2, JSON.stringify(webQuestions));
  assert.match(webQuestions[1].slice(0, -PACKS_Q('none').length), /web ?interface/i);
});

// new behaviour: the oracle is the brief's disclosure, written by hand: a review Gemini runs sends its materials to Google.
test('askAnswers, where Gemini is chosen with both runtimes, says in the cross-family question what a review Gemini runs sends to Google', async () => {
  const asked = [];
  const replies = ['claude, codex, gemini'];
  const ended = new Error('the questions this test reads were asked');
  await assert.rejects(askDetecting(async (question) => {
    asked.push(question);
    if (replies.length === 0) throw ended;
    return /** @type {string} */ (replies.shift());
  }, DETECTED), ended);
  assert.equal(asked[1], CROSS_Q(true));
});

// One row per value that differs from the recommended setup. `typed` holds the reply to each settings question the row
// is asked; a key left out is a question the earlier replies make moot. `file` holds exactly the settings keys answered.
const RECOMMENDED_TYPED = { runtimes: '', cross: '', herdr: '', coordinator: '', wait: '', plan: '', site: '', sweep: '', greptile: '' };
const RECOMMENDED_FILE = { runtimes: ['claude', 'codex'], crossFamilyReview: true, gemini: true, herdr: true, coordinator: 'claude', waitForOwner: 'on-screen', planApproval: false, docsSite: 'local', docSweep: true, greptile: false };
const RECOMMENDED_SETTINGS = {
  version: 1, runtimes: ['claude', 'codex'], seats: {}, greptile: false, herdr: true, docSweep: true, docsSite: 'local', crossFamilyReview: true,
  planApproval: false, waitForOwner: 'on-screen', coordinator: { runtime: 'claude' }, supplementalReviewer: { runtime: 'antigravity' },
};
const without = (object, ...keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));
const ROWS = [
  { name: 'runtimes codex', typed: { ...RECOMMENDED_TYPED, runtimes: 'codex', cross: undefined },
    file: { ...without(RECOMMENDED_FILE, 'crossFamilyReview'), runtimes: ['codex'], gemini: false, coordinator: 'codex' },
    settings: { ...without(RECOMMENDED_SETTINGS, 'crossFamilyReview', 'supplementalReviewer'), runtimes: ['codex'], coordinator: { runtime: 'codex' } } },
  { name: 'crossFamilyReview no', typed: { ...RECOMMENDED_TYPED, cross: 'no' },
    file: { ...RECOMMENDED_FILE, crossFamilyReview: false },
    settings: without(RECOMMENDED_SETTINGS, 'crossFamilyReview', 'supplementalReviewer') },
  { name: 'gemini no', typed: { ...RECOMMENDED_TYPED, runtimes: 'claude, codex' },
    file: { ...RECOMMENDED_FILE, gemini: false },
    settings: without(RECOMMENDED_SETTINGS, 'supplementalReviewer') },
  { name: 'herdr no', typed: { ...RECOMMENDED_TYPED, herdr: 'no', coordinator: undefined },
    file: { ...without(RECOMMENDED_FILE, 'coordinator'), herdr: false },
    settings: { ...without(RECOMMENDED_SETTINGS, 'coordinator'), herdr: false } },
  { name: 'coordinator antigravity', typed: { ...RECOMMENDED_TYPED, coordinator: 'antigravity' },
    file: { ...RECOMMENDED_FILE, coordinator: 'antigravity' },
    settings: { ...RECOMMENDED_SETTINGS, coordinator: { runtime: 'antigravity' } } },
  { name: 'waitForOwner never', typed: { ...RECOMMENDED_TYPED, wait: 'never' },
    file: { ...RECOMMENDED_FILE, waitForOwner: 'when-needed' },
    settings: { ...RECOMMENDED_SETTINGS, waitForOwner: 'when-needed' } },
  { name: 'planApproval yes', typed: { ...RECOMMENDED_TYPED, plan: 'yes' },
    file: { ...RECOMMENDED_FILE, planApproval: true },
    settings: { ...RECOMMENDED_SETTINGS, planApproval: true } },
  { name: 'docsSite no', typed: { ...RECOMMENDED_TYPED, site: 'no' },
    file: { ...RECOMMENDED_FILE, docsSite: 'off' },
    settings: without(RECOMMENDED_SETTINGS, 'docsSite') },
  { name: 'docSweep no', typed: { ...RECOMMENDED_TYPED, sweep: 'no' },
    file: { ...RECOMMENDED_FILE, docSweep: false },
    settings: { ...RECOMMENDED_SETTINGS, docSweep: false } },
  { name: 'greptile yes', typed: { ...RECOMMENDED_TYPED, greptile: 'yes' },
    file: { ...RECOMMENDED_FILE, greptile: true },
    settings: { ...RECOMMENDED_SETTINGS, greptile: true } },
];

// The typed replies of a row in the order they are asked, each question matched by what it opens or asks.
function typedSteps(typed) {
  const settings = [
    ['runtimes', /^Which do you have\?/], ['cross', /Authorize cross-family review\?/], ['herdr', /Use Herdr\?/], ['coordinator', /^Which runtime should run the Herdr coordinator\?/],
    ['wait', /^When should finished work wait for your yes\?/], ['plan', /^Approve each plan before anything is built\?/],
  ];
  const after = [['site', /^Turn on the docs website/], ['sweep', /^Turn on the weekly docs check/], ['greptile', /^Turn on the Greptile external review add-on\?/]];
  const pick = (list) => list.filter(([key]) => typed[key] !== undefined).map(([key, match]) => ({ match, reply: typed[key] }));
  const literal = (steps) => steps.map(({ question, reply }) => ({ match: question, reply }));
  return [...pick(settings), ...literal(boardSteps), ...pick(after), ...literal(tailSteps)];
}

test('typed replies and an answers file with the same answers write the same settings file, one setting at a time', async () => {
  for (const row of ROWS) {
    const remaining = typedSteps(row.typed);
    const ask = async (question) => {
      const next = remaining.shift();
      assert.ok(next, `${row.name}: unexpected question: ${question}`);
      if (typeof next.match === 'string') assert.equal(question, next.match, row.name);
      else assert.match(question, next.match, row.name);
      return next.reply;
    };
    const typed = await askDetecting(ask, DETECTED);
    assert.deepEqual(remaining, [], `${row.name}: every scripted reply was asked for`);
    const fromFile = parseAnswers(JSON.stringify({
      version: 1, ...row.file, board: { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 }, directDocs: true,
      userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter',
    }), LABEL, DETECTED);
    const expected = `${JSON.stringify(row.settings, null, 2)}\n`;
    assert.equal(starterSettings(typed), expected, `${row.name}: typed replies`);
    assert.equal(starterSettings(fromFile), expected, `${row.name}: answers file`);
  }
});

// Streams standing in for a terminal: each prompt written to `output` is answered with the next reply, and the input
// ends at the first prompt left with no reply, which is how a closed terminal looks to the interface. Only a prompt,
// which ends in the space the interface adds, is answered, and `prompts` keeps each one for the test to read.
function terminalStreams(replies) {
  const input = new PassThrough();
  const output = new PassThrough();
  const remaining = [...replies];
  const prompts = [];
  output.on('data', (chunk) => {
    const text = String(chunk);
    if (!text.endsWith(' ')) return;
    prompts.push(text);
    const reply = remaining.shift();
    if (reply === undefined) input.end();
    else input.write(`${reply}\n`);
  });
  return { input, output, prompts };
}

test('askAtTerminal returns the answers of a full set of typed lines and rejects, as an ordinary error, when the input ends before every question is answered', async (t) => {
  const target = mkdtempSync(join(tmpdir(), 'init-answers-target-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  const typed = ['claude, codex', 'yes', 'yes', '', '', '', 'github', 'octocat', 'personal', 'widgets', '7', 'yes', 'yes', 'no', 'yes', 'yes', 'yes', 'starter', 'docs/engineering/testing.md', 'starter', 'none'];
  assert.deepEqual(await askAtTerminal(terminalStreams(typed), target), { ...COMPLETE, herdr: true, docsSite: 'local', coordinator: 'claude', gemini: false, waitForOwner: 'on-screen', planApproval: false, given: ['runtimes', 'crossFamilyReview', 'gemini', 'greptile', 'docSweep', 'herdr', 'coordinator', 'docsSite', 'waitForOwner', 'planApproval'] });

  await assert.rejects(askAtTerminal(terminalStreams(typed.slice(0, 1)), target), (error) => {
    assert.equal(/** @type {{ declined?: boolean }} */ (error).declined, undefined);
    assert.equal(/** @type {Error} */ (error).message, 'The questions ended before every answer was given, so nothing was installed.');
    return true;
  });
});

test("askAtTerminal suggests in its first question what this machine's PATH can run, a quoted entry included, names an antigravity command the Gemini routes cannot run, and takes the typed reply over it", async () => {
  const windows = process.platform === 'win32';
  const root = mkdtempSync(join(tmpdir(), 'init-answers-path-'));
  const folder = (name, commands) => {
    const directory = join(root, name);
    mkdirSync(directory);
    for (const command of commands) {
      const file = join(directory, windows ? `${command}.exe` : command);
      writeFileSync(file, '');
      chmodSync(file, 0o755);
    }
    return directory;
  };
  const rest = ['', '', '', '', 'github', 'octocat', 'personal', 'widgets', '7', '', '', '', 'yes', 'no', 'starter', 'starter', ''];
  // An empty target, so no file of its own offers a pack.
  const target = folder('target', []);
  // The first question is checked even where the run then fails, so a missing suggestion is reported as itself.
  const run = async (path, first, firstQuestion) => {
    const held = process.env.PATH;
    process.env.PATH = path;
    const streams = terminalStreams([first, ...rest]);
    try {
      const answers = await askAtTerminal(streams, target).catch((error) => {
        assert.equal(streams.prompts[0]?.trimEnd(), firstQuestion);
        throw error;
      });
      const prompts = streams.prompts.map((prompt) => prompt.trimEnd());
      assert.equal(prompts[0], firstQuestion);
      return { answers, prompts };
    } finally {
      process.env.PATH = held;
    }
  };
  const base = "Which do you have? Claude (Claude Code), Codex and Gemini (through Antigravity): type the ones you use from claude, codex and gemini, separated by commas. Gemini runs through the agy command. On this machine's PATH: ";
  const windowsNote = windows ? " On Windows, Gemini does no reviews, because Antigravity's terminal sandboxing cannot be verified there." : '';
  const who = 'Who does each job: the recommended setup gives each job its own seat, a role whose model and effort the workflow ships and retunes with each release. Planning and reviewing run on the strongest models, building on a model sized to the work, and exploring and testing on a fast one. Where Claude and Codex are both present, reviews go to the other family. You can change who does each job later in Settings.';
  const herdr = 'Herdr is highly recommended: it gives you a coordinator that picks up Ready cards and runs several jobs side by side, and a queue panel showing what needs you, what is running and what is next.';
  const geminiOnly = 'Gemini reviews only where Claude and Codex check each other\'s work, so this install records no Gemini review; Gemini stays available to run the Herdr coordinator.';
  try {
    const quoted = `"${folder('found', ['claude', 'agy', 'herdr'])}"${delimiter}${folder('empty', [])}`;
    const enter = await run(quoted, '', `${base}claude, gemini; that only suggests.${windowsNote} (Enter for claude, gemini)`);
    assert.equal(enter.prompts[1], `${geminiOnly}\n${who}\n${herdr} Herdr is on this machine's PATH. Use Herdr? (yes/no, Enter for yes)`);
    assert.deepEqual(enter.answers.runtimes, ['claude']);
    assert.equal(enter.answers.gemini, true);
    const typed = await run(quoted, 'codex', `${base}claude, gemini; that only suggests.${windowsNote} (Enter for claude, gemini)`);
    assert.deepEqual(typed.answers.runtimes, ['codex']);
    assert.equal(typed.answers.gemini, false);

    const antigravity = `${folder('antigravity', ['claude', 'antigravity'])}`;
    const onlyQuestion = `${base}claude; that only suggests. Antigravity is on this machine's PATH only as antigravity, and the Gemini routes run agy, so gemini is not suggested; type it once agy is on PATH.${windowsNote} (Enter for claude)`;
    const only = await run(antigravity, '', onlyQuestion);
    assert.deepEqual(only.answers.runtimes, ['claude']);
    assert.equal(only.answers.gemini, false);
    const both = await run(antigravity, 'claude, gemini', onlyQuestion);
    assert.equal(both.answers.gemini, true);

    const agyToo = `${folder('agy-too', ['claude', 'agy', 'antigravity'])}`;
    const agy = await run(agyToo, '', `${base}claude, gemini; that only suggests.${windowsNote} (Enter for claude, gemini)`);
    assert.equal(agy.answers.gemini, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// new behaviour: the oracle is the plan's detection rule: only a regular file at the target's root offers its pack, and
// every pack so offered is the Enter default, in the fixed order.
test("askAtTerminal offers the packs its target's root files show as the Enter default: typescript for a tsconfig.json, python for a Python project file, and none for a folder at those names or a marker below the root", async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'init-answers-packs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // A markdown board and no user interface, the packs question last and answered with Enter.
  const typed = ['claude', 'no', '', '', 'markdown', 'octocat', 'personal', 'widgets', '', 'no', 'yes', 'no', 'starter', 'starter', ''];
  const offered = async (name, files, folders = [], links = []) => {
    const target = join(root, name);
    mkdirSync(target);
    for (const path of files) {
      mkdirSync(join(target, path, '..'), { recursive: true });
      writeFileSync(join(target, path), '');
    }
    for (const path of folders) mkdirSync(join(target, path), { recursive: true });
    for (const [path, held] of links) {
      try {
        symlinkSync(join(target, held), join(target, path), 'file');
      } catch (error) {
        // Only Windows without Developer Mode or administrator rights refuses an unprivileged file link, with EPERM.
        if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return null;
        throw error;
      }
    }
    const streams = terminalStreams(typed);
    const answers = await askAtTerminal(streams, target, { PATH: '' });
    return { question: streams.prompts.at(-1)?.trimEnd(), packs: /** @type {{ packs?: string[] }} */ (answers).packs };
  };

  assert.deepEqual(await offered('typescript', ['tsconfig.json']), { question: PACKS_Q('typescript'), packs: ['typescript'] });
  for (const marker of ['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt']) {
    assert.deepEqual(await offered(`python-${marker}`, [marker]), { question: PACKS_Q('python'), packs: ['python'] }, marker);
  }
  assert.deepEqual(await offered('both', ['requirements.txt', 'tsconfig.json']), { question: PACKS_Q('typescript, python'), packs: ['typescript', 'python'] });
  assert.deepEqual(await offered('empty', []), { question: PACKS_Q('none'), packs: undefined });
  assert.deepEqual(await offered('folders', [], ['tsconfig.json', 'pyproject.toml']), { question: PACKS_Q('none'), packs: undefined });
  const linked = await offered('linked', ['held.txt'], [], [['tsconfig.json', 'held.txt'], ['pyproject.toml', 'held.txt']]);
  if (linked) assert.deepEqual(linked, { question: PACKS_Q('none'), packs: undefined });
  assert.deepEqual(await offered('under-src', ['src/tsconfig.json', 'src/pyproject.toml']), { question: PACKS_Q('none'), packs: undefined });
  assert.deepEqual(await offered('below', ['app/tsconfig.json', 'service/pyproject.toml']), { question: PACKS_Q('none'), packs: undefined });
});

// new behaviour: the oracle is the claim that a caller catching askAtTerminal's rejection sees one error and nothing after it.
test("askAtTerminal ends as the marker read's own error, with no unhandled rejection, when a pack marker at its target cannot be read", async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'init-answers-unreadable-'));
  const unhandled = [];
  const record = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', record);
  t.after(() => {
    process.off('unhandledRejection', record);
    rmSync(root, { recursive: true, force: true });
  });
  // A target that is a link to itself: reading a marker at its root has to resolve the target first, which the system
  // gives up on with ELOOP. The read finds the marker neither present nor absent, so the claim's failure is not ENOENT.
  const target = join(root, 'loop');
  try {
    symlinkSync(target, target, 'dir');
  } catch (error) {
    // Only Windows without Developer Mode or administrator rights refuses an unprivileged link, with EPERM.
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return;
    throw error;
  }

  await assert.rejects(askAtTerminal(terminalStreams([]), target, { PATH: '' }), (error) => {
    assert.equal(/** @type {NodeJS.ErrnoException} */ (error).code, 'ELOOP');
    return true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(unhandled, []);
});

test('parseAnswers reads docSweep as an optional boolean that, left out on a GitHub board, is the sweep state a settings file without the key reads', () => {
  const omitted = parseAnswers(file({ docSweep: undefined }), LABEL).docSweep;
  assert.equal(omitted, readSettingsHeader('{"version":1}', LABEL).docSweep);
  assert.equal(omitted, true);
  assert.equal(parseAnswers(file({ docSweep: true }), LABEL).docSweep, true);
  assert.equal(parseAnswers(file({ docSweep: false }), LABEL).docSweep, false);
  assert.throws(() => parseAnswers(file({ docSweep: 'yes' }), LABEL), /answers\.json: docSweep: must be true or false; found "yes"/);
});

test('parseAnswers reads herdr as an optional boolean that is true when omitted, and refuses any other value', () => {
  assert.equal(parseAnswers(file({ herdr: undefined }), LABEL).herdr, true);
  assert.equal(parseAnswers(file({ herdr: true }), LABEL).herdr, true);
  assert.equal(parseAnswers(file({ herdr: false }), LABEL).herdr, false);
  for (const herdr of ['yes', 1, null, []]) {
    assert.throws(() => parseAnswers(file({ herdr }), LABEL), { message: `answers.json: herdr: must be true or false; found ${JSON.stringify(herdr)}` }, `value ${JSON.stringify(herdr)}`);
  }
});

test('parseAnswers reads docsSite as off, local or online, local when omitted, and refuses any other value', () => {
  assert.equal(parseAnswers(file({ docsSite: undefined }), LABEL).docsSite, 'local');
  for (const docsSite of ['off', 'local', 'online']) assert.equal(parseAnswers(file({ docsSite }), LABEL).docsSite, docsSite);
  for (const docsSite of [true, false, 'on', 'Online', '', 1, null, []]) {
    assert.throws(() => parseAnswers(file({ docsSite }), LABEL), { message: `answers.json: docsSite: must be off, local or online; found ${JSON.stringify(docsSite)}` }, `value ${JSON.stringify(docsSite)}`);
  }
});

test('directDocs defaults on, accepts decline, and rejects malformed answers', () => {
  assert.equal(parseAnswers(file({ directDocs: undefined }), LABEL).directDocs, true);
  assert.equal(parseAnswers(file({ directDocs: true }), LABEL).directDocs, true);
  assert.equal(parseAnswers(file({ directDocs: false }), LABEL).directDocs, false);
  for (const directDocs of ['yes', 0, null, [], {}]) {
    assert.throws(() => parseAnswers(file({ directDocs }), LABEL), /directDocs: must be true or false/);
  }
});


test('directDocs asks for an explicit choice and discloses the bypass boundary', async () => {
  const disclosure = 'The direct documentation route uses a local hook and requires GitHub to allow your identity to bypass the required checks on main. This command does not check or change that setting. Skipping the hook bypasses its path restriction. Push authorisation is still required.';
  for (const [reply, expected] of [[' YES ', true], ['no', false]]) {
    const replies = ['claude', 'no', '', '', 'github', 'octocat', 'personal', 'widgets', '7', '', '', '', '', 'maybe', reply, 'no', 'starter', 'starter', ''];
    const questions = [];
    const answers = await askAnswers(async (question) => {
      questions.push(question);
      assert.ok(replies.length > 0, question);
      return replies.shift();
    });
    assert.equal(answers.directDocs, expected);
    assert.equal(replies.length, 0);
    assert.ok(questions[11].includes('Greptile'));
    for (const question of questions.slice(12, 15)) {
      assert.ok(question.includes(disclosure), question);
      assert.match(question, /\(yes\/no\)$/);
    }
    assert.equal(questions[10], SWEEP_Q);
    assert.ok(questions[15].includes('user interface'));
  }
});

test('Azure answers select an existing project without external writes', (t) => {
  // The literal mapping is the approved Azure contract, independent of the validator and installer renderer.
  const azure = {
    organization: 'example-org',
    project: '11111111-1111-4111-8111-111111111111',
    workItemTypes: { epic: 'Epic', feature: 'User Story', task: 'Task', bug: 'Bug', docs: 'Task' },
    states: {
      Epic: { Backlog: 'New', Ready: 'Ready', 'In progress': 'Active', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', Done: 'Closed' },
      'User Story': { Backlog: 'New', Ready: 'Ready', 'In progress': 'Active', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', Done: 'Closed' },
      Task: { Backlog: 'New', Ready: 'Ready', 'In progress': 'Active', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', Done: 'Closed' },
      Bug: { Backlog: 'New', Ready: 'Ready', 'In progress': 'Active', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', Done: 'Closed' },
    },
  };
  const raw = {
    version: 1, runtimes: ['claude'],
    board: { tracker: 'azure', owner: 'example-owner', ownerType: 'user', repository: 'example-repo', azure },
    greptile: false, directDocs: false, docSweep: false, herdr: false, userInterface: false, webInterface: false,
    codingStandards: 'starter', testingStrategy: 'starter',
  };
  const before = structuredClone(raw);
  const externalCalls = [];
  t.mock.method(globalThis, 'fetch', (...args) => {
    externalCalls.push(args);
    assert.fail('validating Azure answers must not contact a provider');
  });
  let answers;
  assert.doesNotThrow(() => { answers = validateAnswers(raw, LABEL); }, 'the exact existing-project Azure answer is accepted');
  assert.deepEqual(answers, { ...before, gemini: false, docsSite: 'local', waitForOwner: 'on-screen', planApproval: false, given: ['runtimes', 'greptile', 'docSweep', 'herdr'] });
  assert.deepEqual(raw, before, 'validation preserves the supplied mappings');
  assert.deepEqual(Object.keys(answers.board).sort(), ['azure', 'owner', 'ownerType', 'repository', 'tracker']);
  assert.deepEqual(externalCalls, []);
});

test('Jira init asks for configuration without credentials', async () => {
  const jira = {
    site: 'https://example.atlassian.net', project: 'ENG',
    states: { Backlog: '10', Ready: '11', 'In progress': '12', 'Awaiting push': '13', 'In review': '14', Done: '15' },
    issueTypes: { epic: '10001', feature: '10002', task: '10002', bug: '10002', docs: '10002' }, blockLinkType: '10003',
  };
  const asked = [];
  let trackerPrompts = 0;
  const answers = await askAnswers(async (question) => {
    asked.push(question);
    if (question === NOTHING_Q) return 'claude';
    if (/Use Herdr\?/.test(question)) return 'no';
    if ([WAIT_Q, PLAN_Q, SITE_Q].includes(question)) return '';
    if (/Where should cards live/.test(question)) {
      trackerPrompts++;
      assert.equal(trackerPrompts, 1, 'the existing tracker interface rejected the typed Jira fourth choice');
      return 'jira';
    }
    if (question === OWNER_Q) return 'example-owner';
    if (/Is example-owner a personal account/.test(question)) return 'personal';
    if (question === REPOSITORY_Q) return 'example-repo';
    const lower = question.toLowerCase();
    if (/jira.*site|site.*jira/.test(lower)) return jira.site;
    if (/project.*key/.test(lower)) return jira.project;
    if (/status|state/.test(lower)) {
      const column = Object.keys(jira.states).find((name) => lower.includes(name.toLowerCase()));
      if (column) return jira.states[column];
    }
    if (/issue.?type/.test(lower)) {
      const kind = Object.keys(jira.issueTypes).find((name) => lower.includes(name) || (name === 'docs' && lower.includes('documentation')));
      if (kind) return jira.issueTypes[kind];
    }
    if (/block.*link|link.*block/.test(lower)) return jira.blockLinkType;
    if (question === GREPTILE_DEFAULT_Q) return 'no';
    if (question === DIRECT_DOCS_Q) return 'yes';
    if (question === INTERFACE_Q) return 'no';
    if (question === document('Coding standards') || question === document('Testing strategy')) return 'starter';
    if (question === PACKS_Q('none')) return '';
    assert.fail('Unexpected Jira initialization question: ' + question);
  });
  assert.match(asked.find((question) => /Where should cards live/.test(question)), /jira/i);
  assert.deepEqual(answers, {
    version: 1, runtimes: ['claude'], board: { tracker: 'jira', owner: 'example-owner', ownerType: 'user', repository: 'example-repo', jira },
    greptile: false, gemini: false, directDocs: true, docSweep: false, herdr: false, docsSite: 'local', waitForOwner: 'on-screen', planApproval: false,
    userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter', given: ['runtimes', 'gemini', 'greptile', 'herdr', 'docsSite', 'waitForOwner', 'planApproval'],
  });
  assert.equal(asked.some((question) => /documentation sweep|Number of the existing GitHub Project|email|password|API token|API key/i.test(question)), false);
  assert.equal(Object.hasOwn(answers.board.jira, 'email'), false);
  assert.equal(Object.hasOwn(answers.board.jira, 'token'), false);
});

// new behaviour
test('validateBoard refuses each retired tracker with its own settings, naming the archive tag archive/multi-tracker-2026-12', () => {
  const base = { owner: 'octocat', ownerType: 'user', repository: 'widgets', team: 'ENG' };
  const boards = { linear: { tracker: 'linear', ...base }, jira: { tracker: 'jira', ...base, jira: {} }, azure: { tracker: 'azure', ...base, azure: {} } };
  for (const [tracker, board] of Object.entries(boards)) {
    assert.throws(
      () => validateBoard(board, 'answers'),
      { message: `answers: board.tracker: is retired; GitHub Projects is the only supported tracker, and the retired trackers are kept in Fabraik's Git tag archive/multi-tracker-2026-12; found "${tracker}"` },
      tracker,
    );
  }
});

test('Jira init keeps tracker settings closed and rejects credentials', () => {
  const jira = {
    site: 'https://example.atlassian.net', project: 'ENG',
    states: { Backlog: '10', Ready: '11', 'In progress': '12', 'Awaiting push': '13', 'In review': '14', Done: '15' },
    issueTypes: { epic: '10001', feature: '10002', task: '10002', bug: '10002', docs: '10002' }, blockLinkType: '10003',
  };
  const configured = { tracker: 'jira', owner: 'example-owner', ownerType: 'user', repository: 'example-repo', jira };
  assert.deepEqual(validateBoard(configured, LABEL), configured);
  for (const extra of [{ project: 7 }, { create: true }, { team: 'ENG' }]) {
    assert.throws(() => validateBoard({ ...configured, ...extra }, LABEL), /board/i);
  }
  for (const configured of [COMPLETE.board, { ...COMPLETE.board, tracker: 'github' }, MARKDOWN_BOARD, LINEAR_BOARD]) {
    assert.throws(() => validateBoard({ ...configured, jira }, LABEL), /board/i);
  }
  for (const key of ['email', 'token']) {
    assert.throws(() => validateBoard({ ...configured, jira: { ...jira, [key]: 'must remain private' } }, LABEL), new RegExp(key));
  }
  assert.throws(() => validateAnswers({ ...COMPLETE, board: configured, docSweep: true }, LABEL), /docSweep.*refused/);
  assert.equal(validateAnswers({ ...COMPLETE, board: configured, docSweep: false }, LABEL).board.tracker, 'jira');
});

test('Azure prompts collect existing mappings without credentials or direct documentation setup', async () => {
  // A single native type is also a valid mapping, separate from the frozen four-type acceptance fixture.
  const workItemTypes = { epic: 'Task', feature: 'Task', task: 'Task', bug: 'Task', docs: 'Task' };
  const states = { Task: { Backlog: 'New', Ready: 'Ready', 'In progress': 'Active', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', Done: 'Closed' } };
  const replies = scripted([
    ...frontSteps('claude', 'yes'),
    { question: TRACKER_Q, reply: 'azure' },
    { question: OWNER_Q, reply: 'octocat' },
    { question: PERSONAL_Q, reply: 'personal' },
    { question: REPOSITORY_Q, reply: 'widgets' },
    { question: 'Azure organization slug, such as example-org:', reply: 'example-org' },
    { question: 'UUID of the existing Azure Boards project:', reply: '11111111-1111-4111-8111-111111111111' },
    { question: 'Azure work item types as a JSON object with epic, feature, task, bug and docs keys:', reply: JSON.stringify(workItemTypes) },
    { question: 'Azure states as a JSON object mapping each configured work item type to Backlog, Ready, In progress, Awaiting push, In review and Done:', reply: JSON.stringify(states) },
    { question: SITE_Q, reply: '' },
    { question: GREPTILE_DEFAULT_Q, reply: 'no' },
    { question: INTERFACE_Q, reply: 'no' },
    { question: document('Coding standards'), reply: 'starter' },
    { question: document('Testing strategy'), reply: 'starter' },
    { question: PACKS_Q('none'), reply: '' },
  ]);
  const answers = await askAnswers(replies.ask);
  assert.deepEqual(answers.board, { tracker: 'azure', owner: 'octocat', ownerType: 'user', repository: 'widgets',
    azure: { organization: 'example-org', project: '11111111-1111-4111-8111-111111111111', workItemTypes, states } });
  assert.equal(answers.directDocs, false);
  assert.equal(answers.docSweep, false);
  assert.equal(answers.herdr, true);
  assert.ok(replies.finished());
  assert.equal(replies.asked.some((question) => /credential|token|password|documentation gate|documentation sweep|GitHub Project to use/i.test(question)), false);
  const raw = { ...Object.fromEntries(Object.entries(answers).filter(([key]) => key !== 'given')), directDocs: undefined };
  assert.equal(validateAnswers(raw, LABEL).directDocs, false);
  assert.throws(() => validateAnswers({ ...raw, directDocs: true }, LABEL), /directDocs: is refused under the azure tracker/);
  for (const configured of [
    { ...answers.board, 'secret-key-sentinel': 'secret-value-sentinel' },
    { ...answers.board, owner: 'secret-value-sentinel!' },
    { ...answers.board, azure: { ...answers.board.azure, 'secret-key-sentinel': 'secret-value-sentinel' } },
  ]) {
    assert.throws(() => validateBoard(configured, LABEL), (error) => {
      assert.doesNotMatch(/** @type {Error} */ (error).message, /secret-key-sentinel|secret-value-sentinel/);
      assert.match(/** @type {Error} */ (error).message, /board/);
      return true;
    });
  }
});
