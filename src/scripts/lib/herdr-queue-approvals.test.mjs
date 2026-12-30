// herdr-queue-approvals.test.mjs: the owner's approval picks: deferrals and settings approvals, their records and the git reads behind them. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import { refresh } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import * as queueModule from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { shortAlias } from './board-toolkit-copy.mjs';
import { QUEUE, temporaryFolder, releasedHome, collectorDocument, ENROLLED, homeRoute, recordingReader, called, isDisabled, labelOf, strings,
  nodesOf, queueCall, ran, named, selectCard, itemScene, selectedScene, menuAskId, waitingMenu, herdrAgent, inboxScene, COLOUR, askFolder, GONE_PID,
  blockedAt, writeAsk, DELIVERED, TAB, menuItem, codexAnswerCommand, DEFER_LABEL, SETTINGS_LABEL, approvalGit, repositoryWithJobs, decisionsScene, panelCache,
  queueItem, boardOf, boardCard, DELIVER_VERSION, buttonsIn, nameOf, flowOf, assertInOrder, reload } from './herdr-queue-fixtures.mjs';

// The queue's exports, looked up when a test calls one, so a test of one the queue does not export fails on its own assertion.
const queueExports = /** @type {Record<string, (options: object) => unknown>} */ (/** @type {unknown} */ (queueModule));

// --- Card #393, slice 2: one pick records the approval ---
//
// Expectations from the approved plan's "The two questions", "Who can record an approval" and S2, never read off the code:
// a pick of the approving option in the Queue panel, or relayed by the Coordinator, first records the owner's approval for the
// line the question showed, and only then answers the job. Labels, last lines and refusal sentences are spelled out here.

const APPROVAL_PULL = 'https://github.com/example-owner/palette/pull/12';
const APPROVAL_OTHER_PULL = 'https://github.com/example-owner/second/pull/12';
const APPROVED_COMMIT = '3f2a9c1e5b7d4068a1c2e3f4a5b6c7d8e9f0a1b2';
const APPROVED_REVIEW = 'c1'.repeat(32);
const CHANGED_REVIEW = 'c2'.repeat(32);
const APPROVED_POLICY = 'd2'.repeat(32);

const deferralLine = (pull = APPROVAL_PULL, review = APPROVED_REVIEW, card = '857') => `Approval covers card ${card}, ${pull}, commit ${APPROVED_COMMIT} and review ${review}.`;
const settingsLine = (pull = APPROVAL_PULL, policy = APPROVED_POLICY) => `Approval covers card 857, ${pull}, commit ${APPROVED_COMMIT} and settings policy ${policy}.`;
const IN_THIS_TAB = 'Answer in the Queue panel or tell the Coordinator. An answer in this tab cannot record your approval.';

// The deferral or settings question whose last line is `line`, with the plan's header and options in order.
const approvalQuestion = (kind, line, extra = {}) => ({
  question: [kind === 'deferral' ? 'Card 857 defers one finding: the retry wording is a follow-up card.' : 'Card 857 changes waitForOwner from always to on-screen.', IN_THIS_TAB, line].join('\n'),
  header: kind === 'deferral' ? 'Deferral' : 'Settings', multiSelect: false,
  options: (kind === 'deferral' ? [DEFER_LABEL, 'Run one more pass', 'Park the card'] : [SETTINGS_LABEL, 'Park the card'])
    .map((label) => ({ label, description: `Choose ${label}` })),
  ...extra,
});
const lastLineOf = (question) => question.question.split('\n').at(-1);

// The testing-gaps question: the card merges with no deferred finding, each disclosed Failed or Untested line is copied whole once in
// body order, and the last line is the deferral's `review` line.
const GAPS_LABEL = 'Merge and accept these testing gaps';
const GAP_LINES = ['Failed: the Windows run of the queue panel was not executed', 'Untested: the retry wording on a slow network'];
const gapsQuestion = (line = deferralLine()) => ({
  question: ['Card 857 merges with no deferred finding and these disclosed testing gaps.', ...GAP_LINES, IN_THIS_TAB, line].join('\n'),
  header: 'Testing gaps', multiSelect: false,
  options: [GAPS_LABEL, 'Park the card'].map((label) => ({ label, description: `Choose ${label}` })),
});

// The arguments after the verb in a fixed order, so the order a call names its operands in is not pinned.
const argShape = (args) => [args[0], ...args.slice(1).sort()];
const deferralCall = (folder, pair = []) => ({ kind: 'deferral', folder, answered: false,
  args: argShape(['approve-deferral', '--card=857', `--pull=${APPROVAL_PULL}`, `--head=${APPROVED_COMMIT}`, `--review=${APPROVED_REVIEW}`, ...pair]) });
const gapsCall = (folder, question, pair = []) => ({ kind: 'deferral', folder, answered: false,
  args: argShape(['approve-deferral', '--card=857', `--pull=${APPROVAL_PULL}`, `--head=${APPROVED_COMMIT}`, `--review=${APPROVED_REVIEW}`,
    '--kind=testing-gaps', `--shown=${question.question}`, ...pair]) });
const approvedSettingsCall = (folder, pair = []) => ({ kind: 'settings', folder, answered: false, timeout: true,
  args: argShape(['approve-settings', '--pull=12', `--url=${APPROVAL_PULL}`, `--head=${APPROVED_COMMIT}`, `--base=${APPROVED_POLICY}`, ...pair]) });

// Clears the launch mark and the terminal mark this test's own process may carry, so an in-process pick passes both as it means.
function clearHerdrMarks(t) {
  const saved = { HC_TERMINAL_ID: process.env.HC_TERMINAL_ID, FABRAIK_COORDINATED_JOB: process.env.FABRAIK_COORDINATED_JOB };
  for (const name of Object.keys(saved)) delete process.env[name];
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) if (value !== undefined) process.env[name] = value;
  });
}
const commandEnv = (extra = {}) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'HC_TERMINAL_ID' && name !== 'FABRAIK_COORDINATED_JOB')), ...extra,
});

// A stand-in for scripts/owner-queue.mjs and scripts/settings.mjs: it logs its arguments, the path it was started by and whether
// the ask's answer.json already existed, then fails where STANDIN_FAIL says so. Where STANDIN_PROBE lists variable names, it also logs
// which of them its own environment holds, as `seen`.
const APPROVAL_WRITER = [
  "import { appendFileSync, existsSync } from 'node:fs';",
  'const { STANDIN_LOG: log, STANDIN_ANSWER: answer, STANDIN_FAIL: fail, STANDIN_PROBE: probe } = process.env;',
  "const seen = probe === undefined ? {} : { seen: probe.split(',').filter((name) => name in process.env) };",
  "appendFileSync(log, `${JSON.stringify({ argv: process.argv.slice(2), script: process.argv[1], answered: existsSync(answer), ...seen })}\\n`);",
  "if (fail === '1') {",
  "  process.stderr.write('approve: GitHub refused the status write\\n');",
  '  process.exit(1);',
  '}',
  '',
].join('\n');

// A registered checkout `link` (a folder link to the real `clone`, so git names the other spelling) with job worktrees for cards 857
// and 858; a second registered project with its own 857 worktree; an unregistered checkout with one; and a folder whose .git file
// points at the registered clone, which the clone does not list. `registered(clone, link)` is the spelling the machine record
// holds.
function approvalFixture(t, { registered = (_clone, link) => link } = {}) {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-approval-'));
  const clone = join(base, 'clone');
  const worktrees = repositoryWithJobs(clone, ['857', '858']);
  const link = join(base, 'link');
  symlinkSync(clone, link, 'junction');
  mkdirSync(join(clone, 'scripts'));
  for (const name of ['owner-queue.mjs', 'settings.mjs']) writeFileSync(join(clone, 'scripts', name), APPROVAL_WRITER);
  const second = join(base, 'second');
  const secondWorktrees = repositoryWithJobs(second, ['857']);
  const stray = join(base, 'stray');
  const strayWorktrees = repositoryWithJobs(stray, ['857']);
  const forged = join(base, 'forged');
  mkdirSync(forged);
  writeFileSync(join(forged, '.git'), `gitdir: ${join(clone, '.git')}\n`);
  const spelling = registered(clone, link);
  const { home } = releasedHome(t, [spelling, second]);
  return { base, home, clone, link: spelling, worktree: worktrees['857'], otherCard: worktrees['858'], second, secondWorktree: secondWorktrees['857'],
    strayWorktree: strayWorktrees['857'], forged, log: join(base, 'writer-log.jsonl'), serial: 0 };
}

// The Home route with its clone made a git checkout, the clone's 857 worktree, and a Home whose stand-in reader lists it.
function enrolledApprovalFixture(t) {
  const route = homeRoute(t);
  const worktrees = repositoryWithJobs(route.clone, ['857']);
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(route.base, 'home-calls.jsonl'), { projects: route.roster, enrolled: {} }));
  const { home } = releasedHome(t, [route.homeRepository]);
  return { route, home, worktree: worktrees['857'], serial: 0 };
}

// Ask `n` of the fixture on its own terminal, a Claude Code question of card 857 in the fixture's job worktree unless `fields` say
// otherwise.
function askApproval(fx, question, fields = {}) {
  fx.serial += 1;
  const terminal = fields.terminal ?? `r${fx.serial}`;
  const id = writeAsk(fx.home, terminal, fx.serial, { fields: { worktree: fx.worktree, repository: fx.clone ?? fx.route.clone, card: '857', questions: [question], ...fields, terminal } });
  return { home: fx.home, terminal, id, question: fields.questions?.[0] ?? question, folder: askFolder(fx.home, terminal, id), n: fx.serial };
}
const approvalRecord = (ask, label, by = 'panel', key = ask.question.question) => ({ format: 1, askId: ask.id, by, answers: { [key]: { choices: [label] } } });
const readAnswer = (ask) => (existsSync(join(ask.folder, 'answer.json')) ? JSON.parse(readFileSync(join(ask.folder, 'answer.json'), 'utf8')) : null);

// The two writers `answerMenu` takes, recording each call with whether the ask's answer.json already existed. `during` runs inside
// a deferral write, `failWith` makes it throw and `settingsResult` is what a settings write returns.
/** @typedef {{ during?: () => void, failWith?: string, settingsResult?: { missing: boolean, status: number | null, stdout: string, stderr: string } }} WriterOptions */
function approvalWriters(ask, /** @type {WriterOptions} */ { during, failWith, settingsResult = { missing: false, status: 0, stdout: '', stderr: '' } } = {}) {
  const calls = [];
  const writers = {
    deferral: async (_key, folder, args) => {
      calls.push({ kind: 'deferral', folder, args: argShape(args), answered: existsSync(join(ask.folder, 'answer.json')) });
      during?.();
      if (failWith !== undefined) throw new Error(failWith);
      return '';
    },
    settings: async (folder, args, { timeout }) => {
      calls.push({ kind: 'settings', folder, args: argShape(args), answered: existsSync(join(ask.folder, 'answer.json')), timeout: timeout > 0 });
      return settingsResult;
    },
  };
  return { calls, writers };
}

const APPROVAL_CAUSES = [
  'a Herdr job never approves its own deferred findings: the owner does',
  'a Herdr job never approves its own settings change: the owner does',
  'a Herdr job never approves its own testing gaps: the owner does',
  "a Herdr terminal cannot record the owner's panel answer",
  'the question changed since you answered it: read it again',
  'the approval was not recorded, so nothing was answered',
  'the approval was recorded, but the question no longer waits',
];
// A refusal's text after the ask's name it opens with, where it carries one.
const refusalText = (message) => message.replace(/^[A-Za-z0-9_-]+\/[0-9a-f]{32}: /, '');
// Which of the plan's sentences a refusal opens with; any other refusal is named `another refusal`, and the checks of the
// question's own shape are pinned by their whole text (`UNRECORDABLE`).
function causeOf(error) {
  const cause = refusalText(error.message);
  return APPROVAL_CAUSES.find((known) => cause.startsWith(known)) ?? 'another refusal';
}

// Card #540: why an approving pick cannot be recorded, one text per check in the plan's order, spelled out from the plan, never
// read off the code. The Yes, deliver collision keeps the text of card #522.
const UNRECORDABLE = {
  delivery: 'an approval is never picked from a question that also offers Yes, deliver, which the panel draws as a delivery: ask the approval alone',
  questions: (n) => `the approval is asked with ${n} questions; it must be asked alone`,
  multiSelect: 'the approval question allows more than one pick',
  unread: (cause) => `the job's repository could not be read, so the approval has nowhere to be recorded: ${cause}`,
  unreadCredential: "the job's repository could not be read, so the approval has nowhere to be recorded; its recorded cause looks like it holds a credential, so it is not shown",
  worktreeCredential: "the job's worktree could not be checked; its cause looks like it holds a credential, so it is not shown",
  crlf: 'the approval line ends in a Windows line break (CRLF)',
  lineBreak: 'the question ends with a line break after its approval line',
  noLine: 'the question\'s last line is not an "Approval covers card ..." line',
  card: (named, card) => `the approval line names card ${named}, but this job is card ${card}`,
  worktree: (worktree, checkout, card) => `${worktree} is no worktree of ${checkout} on job/${card}`,
};
// The registered clone as git spells it, the checkout a worktree refusal names.
const gitClone = (fx) => approvalGit(fx.clone, 'rev-parse', '--show-toplevel');

// Picks `label` on `ask` in process and returns what the pick did: how it ended, the writer calls and the answer it published,
// with the refusal's whole message beside it for a failing run's report.
/** @typedef {{ label?: string, by?: string, covers?: string | null, shown?: string | null, coordinated?: boolean, caller?: string, record?: object, writerOptions?: WriterOptions, key?: string }} PickOptions */
async function pickApproval(ask, /** @type {PickOptions} */ { label = DEFER_LABEL, by = 'panel', covers = lastLineOf(ask.question), shown = label === GAPS_LABEL ? ask.question.question : null,
  coordinated = false, caller, record, writerOptions, key } = {}) {
  const { calls, writers } = approvalWriters(ask, writerOptions);
  const body = record ?? approvalRecord(ask, label, by, key);
  let cause = 'answered';
  let message = '';
  try {
    await queueExports.answerMenu({ home: ask.home, terminal: ask.terminal, askId: ask.id, payload: JSON.stringify(body), coordinated, writers,
      ...(covers !== null && { covers }), ...(shown !== null && { shown }), ...(caller !== undefined && { caller }) });
  } catch (error) {
    cause = causeOf(/** @type {Error} */ (error));
    message = /** @type {Error} */ (error).message;
  }
  return { actual: { cause, calls, answered: readAnswer(ask) }, message, body };
}
const recorded = (calls, body) => ({ cause: 'answered', calls, answered: body });
const refused = (cause) => ({ cause, calls: [], answered: null });

// Runs `rows`, each `[name, ask, pickOptions, want]` where `want(body)` is the expected outcome, and compares every row at once.
async function checkApprovalRows(rows) {
  const actual = {};
  const expected = {};
  const messages = {};
  for (const [name, ask, options, want] of rows) {
    const result = await pickApproval(ask, options);
    actual[name] = result.actual;
    expected[name] = want(result.body);
    messages[name] = result.message;
  }
  assert.deepEqual(actual, expected, `refusal messages: ${JSON.stringify(messages)}`);
  return messages;
}

const writerCalls = (log) => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => {
  const { argv, ...rest } = JSON.parse(line);
  return { argv: argShape(argv), ...rest };
}) : []);
// Runs answer-menu for `ask` as a command, with the stand-in writers logging to the fixture and `env` added.
function approvalCommand(fx, ask, { record, covers = lastLineOf(ask.question), shown = /** @type {string | null} */ (null), env = {}, log = fx.log }) {
  return spawnSync(process.execPath, [QUEUE, 'answer-menu', ask.terminal, ask.id, '--answer', JSON.stringify(record), ...(covers === null ? [] : [`--covers=${covers}`]),
    ...(shown === null ? [] : [`--shown=${shown}`]), '--home', fx.home],
    { encoding: 'utf8', env: commandEnv({ STANDIN_LOG: log, STANDIN_ANSWER: join(ask.folder, 'answer.json'), ...env }) });
}

// new behaviour (card #393, claim F)
test("ANTI-REGRESSION: the owner's one pick to defer records the approval for the commit and review shown before the job is answered", async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = approvalQuestion('deferral', deferralLine());
  const ask = (fields) => askApproval(fx, question, fields);

  await t.test('the in-process rows', async () => {
  // The panel's pick and the Coordinator's relay record for the line shown, with no answer there yet, then answer the job.
  /** @type {[string, ReturnType<typeof askApproval>, object, (body: object) => object][]} */
  const rows = [];
  const add = (name, asked, options, want) => rows.push([name, asked, options, want]);
  add('a panel pick records, then answers', ask(), {}, (body) => recorded([deferralCall(fx.link)], body));
  add('a Coordinator relay records, then answers', ask(), { by: 'coordinator', caller: 't9' }, (body) => recorded([deferralCall(fx.link)], body));
  add('another option runs no writer and answers', ask(), { label: 'Run one more pass' }, (body) => recorded([], body));
  const typed = ask();
  add('typed words run no writer and answer', typed, { record: { format: 1, askId: typed.id, by: 'panel', answers: { [question.question]: { text: DEFER_LABEL } } } }, (body) => recorded([], body));

  // Zero writer calls, no answer: the click is bound to the whole line shown, and the ask must be a registered job's.
  const changed = refused('the question changed since you answered it: read it again');
  add('no covers', ask(), { covers: null }, () => changed);
  add('a changed review', ask(), { covers: deferralLine(APPROVAL_PULL, CHANGED_REVIEW) }, () => changed);
  const swapped = ask();
  const replacement = approvalQuestion('deferral', deferralLine(APPROVAL_OTHER_PULL));
  writeAsk(fx.home, swapped.terminal, swapped.n, { fields: { worktree: fx.secondWorktree, repository: fx.second, card: '857', terminal: swapped.terminal,
    questions: [replacement] } });
  add("the ask replaced under its ID by a second registered project's with the same commit and review", swapped, { key: replacement.question }, () => changed);

  const shape = refused('another refusal');
  const noLine = ask({ questions: [approvalQuestion('deferral', 'Merge and defer these findings?')] });
  add('a question with no approval line', noLine, { covers: deferralLine(), record: approvalRecord(noLine, DEFER_LABEL) }, () => shape);
  const malformed = approvalQuestion('deferral', `Approval covers card 857, ${APPROVAL_PULL}, commit ${APPROVED_COMMIT}.`);
  add('a malformed last line', ask({ questions: [malformed] }), { covers: lastLineOf(malformed), key: malformed.question }, () => shape);
  const otherCard = approvalQuestion('deferral', deferralLine(APPROVAL_PULL, APPROVED_REVIEW, '858'));
  add("another card's line", ask({ questions: [otherCard] }), { covers: lastLineOf(otherCard), key: otherCard.question }, () => shape);
  add('a repository that could not be read', ask({ repository: undefined, repositoryUnread: 'the job folder is no git checkout' }), {}, () => shape);
  const two = ask({ questions: [question, COLOUR] });
  add('two questions', two, { record: { format: 1, askId: two.id, by: 'panel',
    answers: { [question.question]: { choices: [DEFER_LABEL] }, [COLOUR.question]: { choices: ['Blue'] } } } }, () => shape);
  const multi = approvalQuestion('deferral', deferralLine(), { multiSelect: true });
  add('a multi-select question', ask({ questions: [multi] }), { key: multi.question }, () => shape);
  const lineBreak = { ...question, question: `${question.question}\n` };
  add('a question ending in a line break', ask({ questions: [lineBreak] }), { key: lineBreak.question }, () => shape);
  const crlf = { ...question, question: `${question.question}\r\n` };
  add('a question ending in a Windows line break', ask({ questions: [crlf] }), { key: crlf.question }, () => shape);
  const carriage = approvalQuestion('deferral', deferralLine().replace(' and review', '\r and review'));
  add('a carriage return inside the last line', ask({ questions: [carriage] }), { covers: lastLineOf(carriage), key: carriage.question }, () => shape);
  const settingsLined = approvalQuestion('deferral', settingsLine());
  add("a settings line under a deferral's pick", ask({ questions: [settingsLined] }), { covers: lastLineOf(settingsLined), key: settingsLined.question }, () => shape);
  // Joined from parts, so no token-shaped string sits in this file.
  const leaked = ['fatal: https://x-access-token:', 'ghs', '_', 'A1b2'.repeat(9), '@github.com'].join('');
  add('a repository whose recorded cause holds a credential', ask({ repository: undefined, repositoryUnread: leaked }), {}, () => shape);
  // A worktree the registered clone does not list on job/857 is refused before any write.
  add("a folder whose .git file points at a registered clone that does not list it", ask({ worktree: fx.forged }), {}, () => shape);
  add("a worktree on another card's branch", ask({ worktree: fx.otherCard }), {}, () => shape);

  const notRecorded = refused('the approval was not recorded, so nothing was answered');
  add('an unregistered checkout', ask({ worktree: fx.strayWorktree, repository: join(fx.base, 'stray') }), {}, () => notRecorded);

  // A failed write answers nothing; a question that ended during a write leaves the approval recorded and no answer.
  add('a failing writer', ask(), { writerOptions: { failWith: 'approve: GitHub refused the status write' } }, () => ({ ...notRecorded, calls: [deferralCall(fx.link)] }));
  const ending = ask();
  add('the question ended during the write', ending, { writerOptions: { during: () => writeFileSync(join(ending.folder, 'end.json'), JSON.stringify(TAB)) } },
    () => ({ cause: 'the approval was recorded, but the question no longer waits', calls: [deferralCall(fx.link)], answered: null }));
  // The ask replaced during the write by one whose option description differs: the answer's key still names the question, so only
  // a recheck of the ask itself can refuse it (a changed question text would change the key).
  const replaced = ask();
  const changedOptions = { ...question, options: question.options.map((option, index) => (index === 0 ? { ...option, description: 'Merge and defer, changed during the write' } : option)) };
  add('the ask replaced by another during the write', replaced, { writerOptions: { during: () => writeAsk(fx.home, replaced.terminal, replaced.n, { fields: {
    worktree: fx.worktree, repository: fx.clone, card: '857', terminal: replaced.terminal, questions: [changedOptions] } }) } },
  () => ({ cause: 'the approval was recorded, but the question no longer waits', calls: [deferralCall(fx.link)], answered: null }));

  const messages = await checkApprovalRows(rows);
  const clone = gitClone(fx);
  const texts = {
    'a question with no approval line': UNRECORDABLE.noLine,
    'a malformed last line': UNRECORDABLE.noLine,
    "another card's line": UNRECORDABLE.card('858', '857'),
    'a repository that could not be read': UNRECORDABLE.unread('the job folder is no git checkout'),
    'two questions': UNRECORDABLE.questions(2),
    'a multi-select question': UNRECORDABLE.multiSelect,
    'a question ending in a line break': UNRECORDABLE.lineBreak,
    'a question ending in a Windows line break': UNRECORDABLE.crlf,
    'a carriage return inside the last line': UNRECORDABLE.noLine,
    "a settings line under a deferral's pick": 'the approval line covers a settings policy, which does not approve deferred findings',
    'a repository whose recorded cause holds a credential': UNRECORDABLE.unreadCredential,
    "a folder whose .git file points at a registered clone that does not list it": UNRECORDABLE.worktree(fx.forged, clone, '857'),
    "a worktree on another card's branch": UNRECORDABLE.worktree(fx.otherCard, clone, '857'),
  };
  assert.deepEqual(Object.fromEntries(Object.keys(texts).map((name) => [name, refusalText(messages[name])])), texts);
  assert.match(messages['an unregistered checkout'], /the machine record does not list/);
  assert.match(messages['a failing writer'], /GitHub refused the status write/);
  });

  // Through the real dispatch, each with its own log: the stand-in writer runs in the registered spelling of the checkout and sees
  // no answer yet.
  const script = join(fx.link, 'scripts', 'owner-queue.mjs');
  await t.test('the command records, then answers', () => {
    const log = join(fx.base, 'success-log.jsonl');
    const first = ask();
    const firstBody = approvalRecord(first, DEFER_LABEL);
    const done = approvalCommand(fx, first, { record: firstBody, log });
    assert.deepEqual({ status: done.status, answered: readAnswer(first), log: writerCalls(log) }, {
      status: 0, answered: firstBody, log: [{ argv: deferralCall(fx.link).args, script, answered: false }],
    }, done.stderr);
  });

  // A failing write answers nothing, so the same command succeeds on the next press.
  await t.test('the command answers nothing when the write fails, then succeeds on the next press', () => {
    const log = join(fx.base, 'retry-log.jsonl');
    const second = ask();
    const secondBody = approvalRecord(second, DEFER_LABEL);
    const failed = approvalCommand(fx, second, { record: secondBody, env: { STANDIN_FAIL: '1' }, log });
    assert.deepEqual({ status: failed.status, answered: readAnswer(second), log: writerCalls(log).length }, { status: 1, answered: null, log: 1 }, failed.stderr);
    assert.match(failed.stderr, /the approval was not recorded, so nothing was answered/);
    assert.match(failed.stderr, /GitHub refused the status write/);
    const again = approvalCommand(fx, second, { record: secondBody, log });
    assert.deepEqual({ status: again.status, answered: readAnswer(second), log: writerCalls(log).length }, { status: 0, answered: secondBody, log: 2 }, again.stderr);
    assert.deepEqual(writerCalls(log).at(-1), { argv: deferralCall(fx.link).args, script, answered: false });
  });
});

// new behaviour (card #540, S5): the queue's git and writer subprocesses start without the variables that would aim them at another
// repository, another GitHub account or another run.
test("the queue's child environment drops git, GitHub, run-mark, Fabraik and Herdr terminal variables and keeps the rest", () => {
  const childEnvironment = /** @type {(env: Record<string, string>, platform: string) => Record<string, string>} */ (/** @type {unknown} */ (queueExports.childEnvironment));
  assert.equal(typeof childEnvironment, 'function', 'queue.mjs exports childEnvironment');
  const env = { GIT_DIR: '/x', GIT_WORK_TREE: '/y', GH_TOKEN: 't', GITHUB_TOKEN: 't2', GITHUB_ENTERPRISE_TOKEN: 't3', GH_REPO: 'o/r', PRE_APPROVED_RUN_REPO: 'R_x', PRE_APPROVED_RUN_CARD: '1', FABRAIK_WORKFLOW_ROOT: '/x',
    FABRAIK_QUEUE_NOTIFICATIONS: 'on', HC_TERMINAL_ID: 't1', HOME: '/home/a', PATH: '/bin', GITHUB_ACTIONS: 'true', GHOST: '1', HC_OTHER: '1', NOT_GIT_DIR: '1' };
  assert.deepEqual(childEnvironment(env, 'linux'), { HOME: '/home/a', PATH: '/bin', GITHUB_ACTIONS: 'true', GHOST: '1', HC_OTHER: '1', NOT_GIT_DIR: '1' });
  // Windows names are case-insensitive, so a lowercase spelling goes too; elsewhere it is another variable.
  const lower = { git_dir: '/x', gh_repo: 'o/r', github_token: 't2', hc_terminal_id: 't1', fabraik_x: '1', Path: 'C:\\bin' };
  assert.deepEqual(childEnvironment(lower, 'win32'), { Path: 'C:\\bin' });
  assert.deepEqual(childEnvironment(lower, 'linux'), lower);
});

test('ANTI-REGRESSION: an approval write runs its git and writer under no inherited git, GitHub, run-mark, Fabraik or Herdr terminal variable', (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const ask = askApproval(fx, approvalQuestion('deferral', deferralLine()));
  const body = approvalRecord(ask, DEFER_LABEL, 'coordinator');
  const inherited = { GIT_DIR: join(fx.base, 'no-such-git-dir'), GH_REPO: 'other/repo', GITHUB_TOKEN: 'x', GITHUB_ENTERPRISE_TOKEN: 'y', PRE_APPROVED_RUN_REPO: 'R_x', FABRAIK_WORKFLOW_ROOT: '/x', HC_TERMINAL_ID: 't9', STANDIN_KEEP: '1' };
  const done = approvalCommand(fx, ask, { record: body, env: { ...inherited, STANDIN_PROBE: Object.keys(inherited).join(',') } });
  assert.deepEqual({ status: done.status, answered: readAnswer(ask), log: writerCalls(fx.log) }, {
    status: 0, answered: body, log: [{ argv: deferralCall(fx.link).args, script: join(fx.link, 'scripts', 'owner-queue.mjs'), answered: false, seen: ['STANDIN_KEEP'] }],
  }, done.stderr);
});

// new behaviour (card #393, claim F): a Codex job at a Home root records through the Home that enrolls the product's checkout.
test("ANTI-REGRESSION: the owner's one pick to defer records a Codex job's approval through the Home that enrolls its checkout", {
  skip: process.platform === 'win32' && 'the stand-in hc that a held question reads its terminal through is a shebang script',
}, async (t) => {
  clearHerdrMarks(t);
  const fx = enrolledApprovalFixture(t);
  const { showTerminal, env } = codexAnswerCommand(t, fx.home);
  showTerminal({ address: 't1', state: 'live', pid: 2401, created_ms: 1_794_999_999_000, foreground: { name: 'codex', pid: 2401 }, status: { state: 'working', app: 'codex' } });
  const path = process.env.PATH;
  process.env.PATH = env.PATH;
  t.after(() => { process.env.PATH = path; });
  const question = approvalQuestion('deferral', deferralLine());
  const ask = askApproval(fx, question, { terminal: 't1', role: 'job', toolName: 'request_user_input', repository: fx.route.homeRepository,
    terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, deadline: Date.now() + 60_000, questions: [{ id: 'approval', ...question }] });
  const result = await pickApproval(ask, { key: 'approval' });
  assert.deepEqual(result.actual, recorded([deferralCall(fx.route.homeRepository, [`--project=${ENROLLED}`, `--clone=${fx.route.clone}`])], result.body), result.message);

  // The terminal's process is replaced during the write, so the ask's own files stay unchanged and only the recheck of the held question refuses.
  const held = askApproval(fx, question, { terminal: 't1', role: 'job', toolName: 'request_user_input', repository: fx.route.homeRepository,
    terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, deadline: Date.now() + 60_000, questions: [{ id: 'approval', ...question }] });
  const replaced = await pickApproval(held, { key: 'approval', writerOptions: { during: () => showTerminal({ address: 't1', state: 'live', pid: 2402, created_ms: 1_794_999_999_500,
    foreground: { name: 'codex', pid: 2402 }, status: { state: 'working', app: 'codex' } }) } });
  assert.deepEqual(replaced.actual, { cause: 'the approval was recorded, but the question no longer waits', calls: [deferralCall(fx.route.homeRepository, [`--project=${ENROLLED}`, `--clone=${fx.route.clone}`])], answered: null }, replaced.message);
});

// new behaviour (card #393, claim G)
test('ANTI-REGRESSION: a Herdr job never approves its own deferral through answer-menu', async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = approvalQuestion('deferral', deferralLine());
  const job = refused('a Herdr job never approves its own deferred findings: the owner does');
  const terminal = refused("a Herdr terminal cannot record the owner's panel answer");
  const own = askApproval(fx, question, { terminal: 't1' });
  const rows = [
    ['the launch mark, a panel pick', askApproval(fx, question), { coordinated: true }, () => job],
    ['the launch mark, a Coordinator relay', askApproval(fx, question), { coordinated: true, by: 'coordinator', caller: 't9' }, () => job],
    ["the job's own terminal as the panel", own, { caller: 't1' }, () => job],
    ["the job's own terminal as the Coordinator", askApproval(fx, question, { terminal: 't2' }), { caller: 't2', by: 'coordinator' }, () => job],
    ['an unrelated Herdr terminal as the panel', askApproval(fx, question), { caller: 't9' }, () => terminal],
  ];
  await t.test('the in-process rows', async () => {
    await checkApprovalRows(rows);
  });

  // The launch mark the real command reads from its own environment, from a terminal that is not the asking one.
  await t.test('the command refuses a deferral pick carrying the real launch mark', () => {
    const marked = askApproval(fx, question);
    const result = approvalCommand(fx, marked, { record: approvalRecord(marked, DEFER_LABEL, 'coordinator'), env: { HC_TERMINAL_ID: 't9', FABRAIK_COORDINATED_JOB: '1' } });
    assert.deepEqual({ status: result.status, answered: readAnswer(marked), log: writerCalls(fx.log) }, { status: 1, answered: null, log: [] }, result.stderr);
    assert.match(result.stderr, /a Herdr job never approves its own deferred findings: the owner does/);
  });
});

// new behaviour (card #542, claim C10): a question whose last line starts `Approval covers ` is an approval question to this panel, whatever
// its format; a pick of an option the panel does not know on it is refused, never forwarded as a chat reply with no GitHub status, while the
// decline options of the owner-answer reference and typed text still send.
test('ANTI-REGRESSION: answer-menu refuses an option it does not know on a question ending in an approval line and writes no answer, while its decline options and a typed answer still send', async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const UNKNOWN_LABEL = 'Merge and accept these new findings';
  const refusal = "this approval question offers an option this Queue panel does not know, so it cannot record or forward it: rerun the Herdr add-on's setup to refresh the panel, then answer again";
  const newerLine = `Approval covers card 857, ${APPROVAL_PULL}, commit ${APPROVED_COMMIT} and verdict ${'e1'.repeat(32)}.`;
  const offering = (line) => approvalQuestion('deferral', line, { options: [UNKNOWN_LABEL, 'Run one more pass', 'Park the card'].map((label) => ({ label, description: `Choose ${label}` })) });
  const current = offering(deferralLine());
  const newer = offering(newerLine);

  const rows = /** @type {[string, ReturnType<typeof askApproval>, PickOptions, boolean][]} */ ([
    ['a current-format line, a panel pick of the unknown option', askApproval(fx, current), { label: UNKNOWN_LABEL }, false],
    ['a current-format line, a Coordinator relay of the unknown option', askApproval(fx, current), { label: UNKNOWN_LABEL, by: 'coordinator', caller: 't9' }, false],
    ['a newer-format line, a panel pick of the unknown option', askApproval(fx, newer), { label: UNKNOWN_LABEL }, false],
    ['a newer-format line, a Coordinator relay of the unknown option', askApproval(fx, newer), { label: UNKNOWN_LABEL, by: 'coordinator', caller: 't9' }, false],
    ['a newer-format line, a panel pick of Park the card', askApproval(fx, newer), { label: 'Park the card' }, true],
    ['a newer-format line, a Coordinator relay of Park the card', askApproval(fx, newer), { label: 'Park the card', by: 'coordinator', caller: 't9' }, true],
    ['a newer-format line, a panel pick of Run one more pass', askApproval(fx, newer), { label: 'Run one more pass' }, true],
    ['a current-format line, a panel pick of Park the card', askApproval(fx, current), { label: 'Park the card' }, true],
  ]);
  const typed = askApproval(fx, newer);
  rows.push(['a newer-format line, typed text with no choices', typed,
    { record: { format: 1, askId: typed.id, by: 'panel', answers: { [newer.question]: { text: 'one more look first, please' } } } }, true]);

  const multi = { ...newer, multiSelect: true };
  for (const [name, choices] of [['Park the card, then the unknown option', ['Park the card', UNKNOWN_LABEL]], ['the unknown option, then Park the card', [UNKNOWN_LABEL, 'Park the card']]]) {
    const picked = askApproval(fx, multi);
    rows.push([`a multi-select newer-format line, picks of ${name}`, picked,
      { record: { format: 1, askId: picked.id, by: 'panel', answers: { [multi.question]: { choices } } } }, false]);
  }

  // A name every object inherits is no more a known option than any other unknown label.
  for (const inherited of ['toString', 'constructor']) {
    const offered = approvalQuestion('deferral', newerLine, { options: [inherited, 'Park the card'].map((label) => ({ label, description: `Choose ${label}` })) });
    rows.push([`a newer-format line, a panel pick of the inherited name ${inherited}`, askApproval(fx, offered), { label: inherited }, false]);
  }

  const actual = {};
  const expected = {};
  for (const [name, ask, options, sends] of rows) {
    const { actual: result, message } = await pickApproval(ask, options);
    actual[name] = { sent: result.answered !== null, refusal: sends ? null : refusalText(message) };
    expected[name] = { sent: sends, refusal: sends ? null : refusal };
  }
  assert.deepEqual(actual, expected);
});

// new behaviour (card #522, claim C4): the one pick of `Merge and accept these testing gaps` records the testing-gaps approval with
// `--shown` equal to the question, through argv, before the job is answered; only the owner's panel pick or the Coordinator's relay does.
test("ANTI-REGRESSION: the owner's one pick to accept testing gaps records the approval for the commit and review shown before the job is answered", async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = gapsQuestion();
  const ask = (fields) => askApproval(fx, question, fields);
  const job = refused('a Herdr job never approves its own testing gaps: the owner does');
  const pick = { label: GAPS_LABEL };

  await t.test('the in-process rows', async () => {
    const failing = ask();
    await checkApprovalRows([
      ['a panel pick records, then answers', ask(), pick, (body) => recorded([gapsCall(fx.link, question)], body)],
      ['a Coordinator relay records, then answers', ask(), { ...pick, by: 'coordinator', caller: 't9' }, (body) => recorded([gapsCall(fx.link, question)], body)],
      ['a refusing writer answers nothing', failing, { ...pick, writerOptions: { failWith: 'approve: the shown lines are not the live ones' } },
        () => ({ ...refused('the approval was not recorded, so nothing was answered'), calls: [gapsCall(fx.link, question)] })],
      ['the launch mark, a panel pick', ask(), { ...pick, coordinated: true }, () => job],
      ['the launch mark, a Coordinator relay', ask(), { ...pick, coordinated: true, by: 'coordinator', caller: 't9' }, () => job],
      ["the job's own terminal as the panel", askApproval(fx, question, { terminal: 't1' }), { ...pick, caller: 't1' }, () => job],
      ["the job's own terminal as the Coordinator", askApproval(fx, question, { terminal: 't2' }), { ...pick, caller: 't2', by: 'coordinator' }, () => job],
    ]);
    assert.ok(!existsSync(join(failing.folder, 'end.json')), 'the question still waits after the writer refused');
  });

  // Through the real dispatch, the stand-in writer sees the whole question as one argument and no answer yet.
  await t.test('the command records with the question shown, then answers', () => {
    const log = join(fx.base, 'gaps-log.jsonl');
    const picked = ask();
    const body = approvalRecord(picked, GAPS_LABEL);
    const done = approvalCommand(fx, picked, { record: body, log, shown: question.question });
    assert.deepEqual({ status: done.status, answered: readAnswer(picked), log: writerCalls(log) }, {
      status: 0, answered: body, log: [{ argv: gapsCall(fx.link, question).args, script: join(fx.link, 'scripts', 'owner-queue.mjs'), answered: false }],
    }, done.stderr);
  });

  await t.test('the command refuses a testing-gaps pick carrying the real launch mark', () => {
    const log = join(fx.base, 'gaps-marked-log.jsonl');
    const marked = ask();
    const result = approvalCommand(fx, marked, { record: approvalRecord(marked, GAPS_LABEL, 'coordinator'), log, env: { HC_TERMINAL_ID: 't9', FABRAIK_COORDINATED_JOB: '1' } });
    assert.deepEqual({ status: result.status, answered: readAnswer(marked), log: writerCalls(log) }, { status: 1, answered: null, log: [] }, result.stderr);
    assert.match(result.stderr, /a Herdr job never approves its own testing gaps: the owner does/);
  });
});

// new behaviour (card #522, repair of claim C4): the pick records only the whole question that was drawn. The panel sends the question
// it drew as `--shown` beside `--covers`, and a pick whose `shown` is missing, or is not the waiting question's text, runs no writer and
// answers nothing, even where the waiting question's last line is the one drawn.
test("ANTI-REGRESSION: the owner's pick to accept testing gaps records only the whole question that was drawn", async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = gapsQuestion();
  const drawn = question.question;
  const pick = { label: GAPS_LABEL };

  await t.test('the in-process rows', async () => {
    // The waiting question's lines above the same last line were replaced after the pick's question was drawn.
    const replaced = { ...question, question: drawn.replace(GAP_LINES[1], 'Untested: nothing at all') };
    assert.notEqual(replaced.question, drawn);
    const rows = /** @type {[string, ReturnType<typeof askApproval>, PickOptions][]} */ ([
      ['the waiting question replaced after drawing', askApproval(fx, question, { questions: [replaced] }), { ...pick, shown: drawn }],
      ['no shown', askApproval(fx, question), { ...pick, shown: null }],
    ]);
    const actual = {};
    for (const [name, ask, options] of rows) {
      const { actual: result } = await pickApproval(ask, options);
      actual[name] = { calls: result.calls, answered: result.answered, refused: result.cause !== 'answered' };
    }
    assert.deepEqual(actual, Object.fromEntries(rows.map(([name]) => [name, { calls: [], answered: null, refused: true }])));
  });

  // Through the real dispatch, a pick whose shown question is not the waiting one runs no writer and answers nothing.
  await t.test('the command refuses a replaced question', () => {
    const other = askApproval(fx, question, { questions: [{ ...question, question: drawn.replace(GAP_LINES[1], 'Untested: nothing at all') }] });
    const refusedLog = join(fx.base, 'shown-refused-log.jsonl');
    const refusal = approvalCommand(fx, other, { record: approvalRecord(other, GAPS_LABEL), log: refusedLog, shown: drawn });
    assert.deepEqual({ status: refusal.status, answered: readAnswer(other), log: writerCalls(refusedLog) }, { status: 1, answered: null, log: [] }, refusal.stderr);
  });

  // The panel's click sends the whole drawn question beside the last line.
  await t.test('the panel sends the whole drawn question as --shown beside --covers', async () => {
    const item = waitingMenu(7, { questions: [question], approvals: { [GAPS_LABEL]: null } });
    const host = await itemScene([item]);
    await selectCard(host, item.key);
    await host.click(named(host.render(), `${GAPS_LABEL} for card 5`));
    const record = { format: 1, askId: item.askId, by: 'panel', answers: { [drawn]: { choices: [GAPS_LABEL] } } };
    assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'answer-menu'),
      [queueCall('answer-menu', item.terminal, item.askId, '--answer', JSON.stringify(record), `--covers=${lastLineOf(question)}`, `--shown=${drawn}`)]);
  });
});

// new behaviour (card #522, repair of RS1): the panel draws a question that also offers `Yes, deliver` as the delivery, so an approving
// pick from it, the owner's or the Coordinator's relay, records nothing and answers nothing.
test('ANTI-REGRESSION: an approving pick from a question that also offers Yes, deliver records nothing and answers nothing', async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const withDelivery = (question) => ({ ...question, options: [...question.options, { label: 'Yes, deliver', description: 'Choose Yes, deliver' }] });
  const gaps = withDelivery(gapsQuestion());
  const deferral = withDelivery(approvalQuestion('deferral', deferralLine()));
  const settings = withDelivery(approvalQuestion('settings', settingsLine()));
  const refusal = 'an approval is never picked from a question that also offers Yes, deliver, which the panel draws as a delivery: ask the approval alone';
  const rows = /** @type {[string, ReturnType<typeof askApproval>, PickOptions][]} */ ([
    ['a panel pick of the testing-gaps label', askApproval(fx, gaps), { label: GAPS_LABEL }],
    ['a panel pick of the deferral label', askApproval(fx, deferral), { label: DEFER_LABEL }],
    ['a panel pick of the settings label', askApproval(fx, settings), { label: SETTINGS_LABEL }],
    ['a Coordinator relay of the settings label', askApproval(fx, settings), { label: SETTINGS_LABEL, by: 'coordinator', caller: 't9' }],
  ]);
  const actual = {};
  const messages = {};
  for (const [name, ask, options] of rows) {
    const { actual: result, message } = await pickApproval(ask, options);
    actual[name] = { calls: result.calls, answered: result.answered, refused: result.cause !== 'answered' };
    messages[name] = message.includes(refusal);
  }
  assert.deepEqual(actual, Object.fromEntries(rows.map(([name]) => [name, { calls: [], answered: null, refused: true }])));
  assert.deepEqual(messages, Object.fromEntries(rows.map(([name]) => [name, true])));
});

// new behaviour (card #393, claim H; first review, findings R1 and R2): the writer is told the pull request URL the owner was shown, so a
// stale or altered question cannot record another repository's pull request of the same number; the real command records through the
// registered checkout's settings script before it answers; a settings script that exits 2 does not know the operand and is an older release.
test("ANTI-REGRESSION: a settings pick records the approval only from the owner's panel", async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const home = enrolledApprovalFixture(t);
  const question = approvalQuestion('settings', settingsLine());
  const ask = (fields) => askApproval(fx, question, fields);
  const job = refused('a Herdr job never approves its own settings change: the owner does');
  await t.test('the in-process rows', async () => {
  const rows = [
    ["a Coordinator's answer publishes and runs no writer", ask(), { label: SETTINGS_LABEL, by: 'coordinator', caller: 't9' }, (body) => recorded([], body)],
    ['another option runs no writer and answers', ask(), { label: 'Park the card' }, (body) => recorded([], body)],
    ['any Herdr terminal as the panel', ask(), { label: SETTINGS_LABEL, caller: 't9' }, () => refused("a Herdr terminal cannot record the owner's panel answer")],
    ['the launch mark', ask(), { label: SETTINGS_LABEL, coordinated: true }, () => job],
    ["the job's own terminal", askApproval(fx, question, { terminal: 't1' }), { label: SETTINGS_LABEL, caller: 't1', by: 'coordinator' }, () => job],
    ['a changed line', ask(), { label: SETTINGS_LABEL, covers: settingsLine(APPROVAL_PULL, 'd3'.repeat(32)) }, () => refused('the question changed since you answered it: read it again')],
    ["another pull request's line", ask(), { label: SETTINGS_LABEL, covers: settingsLine(APPROVAL_OTHER_PULL) }, () => refused('the question changed since you answered it: read it again')],
  ];
  const homeAsk = askApproval(home, question, { repository: home.route.clone });
  rows.push(['a Home project', homeAsk, { label: SETTINGS_LABEL }, (body) => recorded([approvedSettingsCall(home.route.homeRepository, [`--project=${ENROLLED}`, `--clone=${home.route.clone}`])], body)]);
  const failing = ask();
  rows.push(['a failing writer answers nothing', failing, { label: SETTINGS_LABEL, writerOptions: { settingsResult: { missing: false, status: 1, stdout: '', stderr: 'settings: the head moved' } } },
    () => ({ ...refused('the approval was not recorded, so nothing was answered'), calls: [approvedSettingsCall(fx.link)] })]);
  const missing = ask();
  rows.push(['a missing settings script answers nothing', missing, { label: SETTINGS_LABEL, writerOptions: { settingsResult: { missing: true, status: null, stdout: '', stderr: '' } } },
    () => ({ ...refused('the approval was not recorded, so nothing was answered'), calls: [approvedSettingsCall(fx.link)] })]);
  const olderRelease = ask();
  rows.push(['a settings script that exits 2 answers nothing', olderRelease, { label: SETTINGS_LABEL, writerOptions: { settingsResult: { missing: false, status: 2, stdout: '', stderr: 'settings: unknown argument --url' } } },
    () => ({ ...refused('the approval was not recorded, so nothing was answered'), calls: [approvedSettingsCall(fx.link)] })]);
  const deferralLined = approvalQuestion('settings', deferralLine());
  rows.push(["a deferral's line on a settings question", ask({ questions: [deferralLined] }), { label: SETTINGS_LABEL, covers: lastLineOf(deferralLined), key: deferralLined.question }, () => refused('another refusal')]);
  const messages = await checkApprovalRows(rows);
  assert.equal(refusalText(messages["a deferral's line on a settings question"]), 'the approval line covers a review, which does not approve a settings change');
  assert.match(messages['a failing writer answers nothing'], /the head moved/);
  assert.match(messages['a settings script that exits 2 answers nothing'], /its Fabraik release has no settings reader; update it to read its settings here/);
  });

  // Through the real dispatch, with its own log: the stand-in settings script runs in the registered spelling of the checkout and sees no
  // answer yet.
  await t.test('the command records, then answers', () => {
    const log = join(fx.base, 'settings-log.jsonl');
    const picked = ask();
    const body = approvalRecord(picked, SETTINGS_LABEL);
    // GIT_AUTHOR_NAME stands for the inherited git names here: GIT_DIR would fail the checkout's own git call before the writer runs.
    const inherited = { GIT_AUTHOR_NAME: 'x', GH_REPO: 'other/repo', PRE_APPROVED_RUN_REPO: 'R_x', FABRAIK_WORKFLOW_ROOT: '/x', STANDIN_KEEP: '1' };
    const done = approvalCommand(fx, picked, { record: body, log, env: { ...inherited, STANDIN_PROBE: Object.keys(inherited).join(',') } });
    assert.deepEqual({ status: done.status, answered: readAnswer(picked), log: writerCalls(log) }, {
      status: 0, answered: body, log: [{ argv: approvedSettingsCall(fx.link).args, script: join(fx.link, 'scripts', 'settings.mjs'), answered: false, seen: ['STANDIN_KEEP'] }],
    }, done.stderr);
  });

  // Through the real dispatch: a terminal carrying Herdr's mark cannot pose as the panel, and its stand-in writer never runs.
  await t.test('the command refuses a Herdr terminal posing as the panel', () => {
    const posed = ask();
    const body = approvalRecord(posed, SETTINGS_LABEL);
    const command = approvalCommand(fx, posed, { record: body, env: { HC_TERMINAL_ID: 't9' } });
    assert.deepEqual({ status: command.status, answered: readAnswer(posed), log: writerCalls(fx.log) }, { status: 1, answered: null, log: [] }, command.stderr);
    assert.match(command.stderr, /a Herdr terminal cannot record the owner's panel answer/);
  });
});

// new behaviour (card #540, S3): the menu item of a waiting question that offers an approving choice says whether that pick can be
// recorded, null or the refusal `answer-menu` gives the same pick on the same ask; an ask whose recorded cause is no text is a
// problem line, never a menu item, and the asks beside it stay listed.
test('ANTI-REGRESSION: each waiting menu item carries the recordability answer-menu gives its approving choice', async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = approvalQuestion('deferral', deferralLine());
  const ask = (fields) => askApproval(fx, question, fields);
  const crlf = { ...question, question: `${question.question}\r\n` };
  const collision = { ...question, options: [...question.options, { label: 'Yes, deliver', description: 'Choose Yes, deliver' }] };
  const rows = /** @type {[string, ReturnType<typeof askApproval>, string | null][]} */ ([
    ['recordable', ask(), null],
    ['a repository that could not be read', ask({ repository: undefined, repositoryUnread: 'the job folder is no git checkout' }),
      UNRECORDABLE.unread('the job folder is no git checkout')],
    ['a question ending in a Windows line break', ask({ questions: [crlf] }), UNRECORDABLE.crlf],
    ['a question that also offers Yes, deliver', ask({ questions: [collision] }), UNRECORDABLE.delivery],
    ["a worktree on another card's branch", ask({ worktree: fx.otherCard }), UNRECORDABLE.worktree(fx.otherCard, gitClone(fx), '857')],
  ]);
  const malformed = ask({ repositoryUnread: {} });

  const listed = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt(...[...rows.map(([, asked]) => asked), malformed].map(({ terminal: name }) => name)),
    '--home', fx.home], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const printed = JSON.parse(listed.stdout);
  assert.deepEqual(Object.fromEntries(rows.map(([name, asked]) => [name, menuItem(printed, asked.id)?.approvals])),
    Object.fromEntries(rows.map(([name, , verdict]) => [name, { [DEFER_LABEL]: verdict }])), `the menus: ${listed.stdout}`);
  assert.equal(menuItem(printed, malformed.id), undefined, 'the ask whose recorded cause is no text is not listed');
  assert.deepEqual(printed.problems, [`Waiting menu ${malformed.terminal}/${malformed.id}: ask.json records why its repository was not read as no text`]);

  // The same pick through answer-menu: the recordable one records, then answers; each other refuses with the item's text, unwritten.
  const actual = {};
  const expected = {};
  for (const [name, asked, verdict] of rows) {
    const { actual: result, message, body } = await pickApproval(asked);
    actual[name] = { ...result, refusal: message === '' ? null : refusalText(message) };
    expected[name] = verdict === null ? { ...recorded([deferralCall(fx.link)], body), refusal: null } : { cause: 'another refusal', calls: [], answered: null, refusal: verdict };
  }
  assert.deepEqual(actual, expected);
  const refusal = await pickApproval(malformed);
  assert.deepEqual({ ...refusal.actual, message: refusal.message }, { cause: 'another refusal', calls: [], answered: null,
    message: `${malformed.terminal}/${malformed.id}: no such waiting ask: ask.json records why its repository was not read as no text` });
});

// new behaviour (card #540, review repair R2): a checkout diagnostic that looks like it holds a credential is withheld whole, as a
// recorded repository cause is (owner decision O2), so neither the menus output nor an answer-menu refusal carries it.
test('ANTI-REGRESSION: a checkout diagnostic that looks like it holds a credential reaches no menus output or answer-menu refusal', async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const SECRET = 's3cretvalue';
  const question = approvalQuestion('deferral', deferralLine());
  const unreadCause = `the folder /x/token=${SECRET} is no git checkout`;
  const rows = /** @type {[string, ReturnType<typeof askApproval>, string][]} */ ([
    ['a worktree whose name looks like a credential', askApproval(fx, question, { worktree: join(fx.base, `token=${SECRET}`) }), UNRECORDABLE.worktreeCredential],
    ['a repository cause that looks like a credential', askApproval(fx, question, { repository: undefined, repositoryUnread: unreadCause }), UNRECORDABLE.unreadCredential],
  ]);
  const listed = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt(...rows.map(([, asked]) => asked.terminal)), '--home', fx.home], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const printed = JSON.parse(listed.stdout);
  assert.deepEqual(Object.fromEntries(rows.map(([name, asked]) => [name, menuItem(printed, asked.id)?.approvals])),
    Object.fromEntries(rows.map(([name, , verdict]) => [name, { [DEFER_LABEL]: verdict }])), `the menus: ${listed.stdout}`);
  assert.equal(menuItem(printed, rows[1][1].id)?.repositoryUnread, 'its recorded cause looks like it holds a credential, so it is not shown');
  assert.equal(`${listed.stdout}${listed.stderr}`.includes(SECRET), false, 'the menus output holds no secret');

  const refusals = [];
  for (const [name, asked, verdict] of rows) {
    const { actual, message } = await pickApproval(asked);
    refusals.push(message);
    assert.deepEqual({ ...actual, refusal: refusalText(message) }, { cause: 'another refusal', calls: [], answered: null, refusal: verdict }, name);
  }
  assert.equal(refusals.some((message) => message.includes(SECRET)), false, 'no refusal holds the secret');
});

// A stand-in `git` first on the child's PATH: it appends one JSON line per call, its argv and whether the cache write lock exists at
// that moment, to a log, then runs the real git with the same argv and streams. Returns the PATH to run under and the calls so far.
function gitSpy(t, fx) {
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const folder = temporaryFolder(t, 'herdr-queue-git-');
  const log = join(folder, 'git-log.jsonl');
  const lock = join(fx.home, 'fabraik-queue', 'write.lock');
  writeFileSync(join(folder, 'git'), [
    '#!/usr/bin/env node',
    "const { appendFileSync, existsSync } = require('node:fs');",
    "const { spawnSync } = require('node:child_process');",
    `appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), locked: existsSync(${JSON.stringify(lock)}) }) + '\\n');`,
    `const result = spawnSync(${JSON.stringify(real)}, process.argv.slice(2), { stdio: 'inherit' });`,
    'process.exit(result.status ?? 1);',
    '',
  ].join('\n'), { mode: 0o755 });
  return { path: `${folder}${delimiter}${process.env.PATH}`,
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []) };
}

// new behaviour (card #540, review repair R3): the approval git reads of a waiting menu run before the cache write lock is taken, so a
// slow git never holds the lock (the lock contract above `clearDigest`).
test("ANTI-REGRESSION: a refresh runs a waiting approval's git reads before it takes the cache write lock", {
  skip: process.platform === 'win32' && 'the stand-in git is a shebang script',
}, async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const ask = askApproval(fx, approvalQuestion('deferral', deferralLine()));
  const spy = gitSpy(t, fx);
  const path = process.env.PATH;
  process.env.PATH = spy.path;
  t.after(() => { process.env.PATH = path; });
  await refresh({ home: fx.home, runCollector: () => collectorDocument(), terminals: blockedAt(ask.terminal) });
  process.env.PATH = path;
  const saved = JSON.parse(readFileSync(join(fx.home, 'fabraik-queue', 'queue.json'), 'utf8'));
  assert.deepEqual(menuItem(saved, ask.id)?.approvals, { [DEFER_LABEL]: null }, 'the saved menu item holds the verdict');
  const calls = spy.calls();
  assert.ok(calls.some(({ argv }) => argv.includes('worktree') && argv.includes('list')), `the approval read listed the worktrees: ${JSON.stringify(calls)}`);
  assert.deepEqual(calls.filter(({ locked }) => locked), [], 'no git call ran while the lock was held');
});

// new behaviour (card #540, review repair R4): a menus read runs the approval checks only for an ask the owner can still answer, so a
// delivered or dead ask costs no git call and carries no verdicts.
test('ANTI-REGRESSION: a menus read checks recordability only for an ask the owner can still answer', {
  skip: process.platform === 'win32' && 'the stand-in git is a shebang script',
}, (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t);
  const question = approvalQuestion('deferral', deferralLine());
  const delivered = askApproval(fx, question);
  writeFileSync(join(delivered.folder, 'end.json'), JSON.stringify(DELIVERED));
  const dead = askApproval(fx, question, { pid: GONE_PID });
  const spy = gitSpy(t, fx);
  const menus = (...asks) => {
    const read = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt(...asks.map(({ terminal: name }) => name)), '--home', fx.home],
      { encoding: 'utf8', env: commandEnv({ PATH: spy.path }) });
    assert.equal(read.status, 0, read.stderr);
    return JSON.parse(read.stdout);
  };

  const printed = menus(delivered, dead);
  assert.deepEqual({ delivered: menuItem(printed, delivered.id)?.delivery, hasApprovals: Object.hasOwn(menuItem(printed, delivered.id) ?? {}, 'approvals'), dead: menuItem(printed, dead.id) },
    { delivered: 'delivered', hasApprovals: false, dead: undefined });
  assert.deepEqual(spy.calls(), [], 'no git call ran for a delivered or dead ask');

  const waiting = askApproval(fx, question);
  assert.deepEqual(menuItem(menus(delivered, dead, waiting), waiting.id)?.approvals, { [DEFER_LABEL]: null }, 'a waiting ask carries its verdict');
  assert.notDeepEqual(spy.calls(), [], 'the stand-in git ran for the waiting ask');
});

// Card #540, claim S4. The panel draws each approving choice from the queue's verdict `approvals[label]`: a string refuses it, null
// records it, and a missing entry is read as a refusal.
const PARK = 'Park the card';
const CANNOT_RECORD = 'This approval cannot be recorded: ';
const NO_VERDICT_CAUSE = 'the queue did not say whether it can record this approval';
const parkFirst = (question) => ({ ...question, options: [...question.options.filter(({ label }) => label === PARK), ...question.options.filter(({ label }) => label !== PARK)] });
const isSolidButton = (button) => called(button, 'bg').some(([role]) => role === 'solid');
const isPreferredTile = (tile) => called(tile, 'border_color').at(-1)?.[0] === 'ansi5';
const answerMenus = (host) => ran(host).filter(({ args }) => args[1] === 'answer-menu');
// The item drawn in Decisions with its card selected and in the Inbox, each with how that view shows a preferred choice.
// `boards` are the saved queue's boards, none unless a test gives them.
async function approvalViews(item, boards = []) {
  const decisions = await decisionsScene({ ...panelCache([item]), boards });
  await selectCard(decisions, item.key);
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [item], problems: [] }), cache: { ...panelCache([]), boards } });
  return [{ view: 'Decisions', host: decisions, preferred: isSolidButton }, { view: 'the Inbox', host: inbox, preferred: isPreferredTile }];
}

// new behaviour (card #540, claim S4): the panel never offers a pick the queue cannot record, and says why.
test('ANTI-REGRESSION: the panel draws an approval the queue cannot record off, with its cause, in Decisions and the Inbox', async () => {
  const unread = "the job's repository could not be read, so the approval has nowhere to be recorded: the job folder is no git checkout";
  const question = parkFirst(approvalQuestion('deferral', deferralLine()));
  const approval = `${DEFER_LABEL} for card 5`;
  const refused = /** @type {[string, object, string][]} */ ([
    ['a refusal', { approvals: { [DEFER_LABEL]: unread }, repository: undefined, repositoryUnread: 'the job folder is no git checkout' }, `${CANNOT_RECORD}${unread}`],
    ['a missing entry', { approvals: {} }, `${CANNOT_RECORD}${NO_VERDICT_CAUSE}`],
    ['no verdicts at all', {}, `${CANNOT_RECORD}${NO_VERDICT_CAUSE}`],
  ]);
  for (const [why, fields, line] of refused) {
    for (const { view, host, preferred } of await approvalViews(waitingMenu(1, { questions: [question], ...fields }))) {
      const tree = host.render();
      const control = named(tree, approval);
      assert.ok(isDisabled(control), `${why}, ${view}: the approving choice is drawn off`);
      assert.ok(!preferred(control), `${why}, ${view}: the approving choice is not the preferred one`);
      const drawn = strings(tree);
      assert.deepEqual(drawn.filter((text) => text.startsWith(CANNOT_RECORD)), [line], `${why}, ${view}: one line names the cause`);
      assert.ok(drawn.indexOf('Other answer for card 5') > drawn.indexOf(line) && drawn.indexOf(line) >= 0, `${why}, ${view}: the line comes first in the footer`);
      for (const other of [PARK, 'Run one more pass']) assert.ok(!preferred(named(tree, `${other} for card 5`)), `${why}, ${view}: ${other} is not promoted`);
      await host.click(control);
      assert.deepEqual(answerMenus(host), [], `${why}, ${view}: a press on it sends nothing`);
    }
  }
  for (const { view, host, preferred } of await approvalViews(waitingMenu(1, { questions: [question], approvals: { [DEFER_LABEL]: null } }))) {
    const tree = host.render();
    const control = named(tree, approval);
    assert.ok(!isDisabled(control) && preferred(control), `a recordable approval, ${view}: the approving choice is on and preferred`);
    assert.ok(!preferred(named(tree, `${PARK} for card 5`)), `a recordable approval, ${view}: ${PARK} is not preferred`);
    assert.deepEqual(strings(tree).filter((text) => text.startsWith(CANNOT_RECORD)), [], `a recordable approval, ${view}: no cause line`);
  }
});

// existing behaviour (card #540, review repair R5): the grouped send already requires every question; the refused toggle is S4's
test("ANTI-REGRESSION: a grouped question's refused approval toggle is off, and its answers send only once every question has one", async () => {
  const deferral = approvalQuestion('deferral', deferralLine());
  const cause = 'the approval is asked with 2 questions; it must be asked alone';
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)],
    printed: () => ({ items: [waitingMenu(1, { questions: [deferral, COLOUR], approvals: { [DEFER_LABEL]: cause } })], problems: [] }) });
  const toggle = (label) => nodesOf(host.render(), 'toggle').find((found) => labelOf(found) === `${label} for card 5`);
  const pick = (label) => host.task((cx) => called(toggle(label), 'on_change').at(-1)[0](true, cx));
  const sendControl = () => named(host.render(), 'Send answers');
  assert.ok(isDisabled(toggle(DEFER_LABEL)), 'the refused approval toggle is drawn off');
  assert.ok(!isDisabled(toggle('Blue')), 'the other answer stays on');
  assert.deepEqual(strings(host.render()).filter((text) => text.startsWith(CANNOT_RECORD)), [`${CANNOT_RECORD}${cause}`], 'one line names the cause');
  await pick('Blue');
  assert.ok(isDisabled(sendControl()), 'Send answers is drawn off while a question has no answer');
  await host.click(sendControl());
  assert.deepEqual(answerMenus(host), [], 'a press on it sends nothing');
  await pick(PARK);
  await host.click(sendControl());
  const sent = answerMenus(host);
  assert.equal(sent.length, 1, 'one send');
  assert.deepEqual(JSON.parse(sent[0].args[5]), { format: 1, askId: menuAskId(1), by: 'panel',
    answers: { [deferral.question]: { choices: [PARK] }, [COLOUR.question]: { choices: ['Blue'] } } }, 'the answer holds every question');
});

// new behaviour (card #540, claim S4): each of the three approval choices is the preferred one of a Claude Code job's question.
test("the panel prefers each approval choice of a Claude Code job's question", async () => {
  const rows = /** @type {[string, object][]} */ ([
    [DEFER_LABEL, approvalQuestion('deferral', deferralLine())],
    [GAPS_LABEL, gapsQuestion()],
    [SETTINGS_LABEL, approvalQuestion('settings', settingsLine())],
  ]);
  for (const [label, question] of rows) {
    for (const { view, host, preferred } of await approvalViews(waitingMenu(1, { questions: [parkFirst(question)], approvals: { [label]: null } }))) {
      const tree = host.render();
      assert.ok(preferred(named(tree, `${label} for card 5`)), `${label}, ${view}: the approval is the preferred choice`);
      assert.ok(!preferred(named(tree, `${PARK} for card 5`)), `${label}, ${view}: ${PARK} is not`);
    }
  }
});

// new behaviour (card #393, claim J): the panel sends the line it drew, so the pick is bound to that exact question.
test('ANTI-REGRESSION: the panel sends an approval pick with the line it drew', async () => {
  const deferral = approvalQuestion('deferral', deferralLine());
  const settings = approvalQuestion('settings', settingsLine());
  const colour = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
  const unlined = approvalQuestion('deferral', 'Merge and defer these findings?');
  // The last field is whether the control is drawn off, which is where the queue's verdict on the pick is a refusal.
  const cases = [
    ['a Codex deferral', waitingMenu(1, { toolName: 'request_user_input', role: 'job', questions: [{ id: 'approval', ...deferral }], approvals: { [DEFER_LABEL]: null } }), DEFER_LABEL, 'approval', deferral, false],
    ['a Claude Code deferral', waitingMenu(2, { questions: [deferral], approvals: { [DEFER_LABEL]: null } }), DEFER_LABEL, deferral.question, deferral, false],
    ['a Claude Code deferral, another option', waitingMenu(3, { questions: [deferral], approvals: { [DEFER_LABEL]: null } }), 'Park the card', deferral.question, deferral, false],
    ['a settings item', waitingMenu(4, { questions: [settings], approvals: { [SETTINGS_LABEL]: null } }), SETTINGS_LABEL, settings.question, settings, false],
    ['a deferral question whose last line is no approval line', waitingMenu(5, { questions: [unlined], approvals: { [DEFER_LABEL]: UNRECORDABLE.noLine } }), DEFER_LABEL, unlined.question, undefined, true],
    ['an ordinary question', waitingMenu(6, { questions: [colour] }), 'Blue', colour.question, undefined, false],
  ];
  const actual = {};
  const expected = {};
  for (const [name, item, label, key, line, off] of cases) {
    const host = await itemScene([item]);
    await selectCard(host, item.key);
    const control = named(host.render(), `${label} for card 5`);
    assert.equal(isDisabled(control), off, `${name}: the control is drawn ${off ? 'off' : 'on'}`);
    await host.click(control);
    actual[name] = ran(host).filter(({ args }) => args[1] === 'answer-menu');
    const record = { format: 1, askId: item.askId, by: 'panel', answers: { [key]: { choices: [label] } } };
    expected[name] = off ? [] : [queueCall('answer-menu', item.terminal, item.askId, '--answer', JSON.stringify(record), ...(line === undefined ? [] : [`--covers=${lastLineOf(line)}`]))];
  }
  assert.deepEqual(actual, expected);
});

// existing behaviour (card #741, claim C3): a line that is not exactly an approval line stays in front of the owner, who approves it.
test('ANTI-REGRESSION: a question whose last line is not exactly an approval line is drawn whole', async () => {
  const line = deferralLine();
  const asked = (last) => approvalQuestion('deferral', last);
  const rows = /** @type {[string, ReturnType<typeof approvalQuestion>][]} */ ([
    ['an address on another host', asked(deferralLine('https://example.com/example-owner/palette/pull/12'))],
    ['an owner with a character outside the name set', asked(deferralLine('https://github.com/example?owner/palette/pull/12'))],
    ['a commit of 39 characters', asked(line.replace(APPROVED_COMMIT, APPROVED_COMMIT.slice(1)))],
    ['a commit in upper case', asked(line.replace(APPROVED_COMMIT, APPROVED_COMMIT.toUpperCase()))],
    ['a review of 63 characters', asked(deferralLine(APPROVAL_PULL, APPROVED_REVIEW.slice(1)))],
    ['no final full stop', asked(line.slice(0, -1))],
    ['words after the line on the same line', asked(`${line} Merge it now.`)],
    ['a line break after the approval line', asked(`${line}\n`)],
    ['another line of words after the approval line', asked(`${line}\nMerge it now.`)],
    ['an approval line ending in a carriage return', asked(`${line}\r`)],
    ['nothing but the approval line', { ...asked(line), question: line }],
    ['a pull request number past the safe integer range', asked(deferralLine('https://github.com/example-owner/palette/pull/9007199254740993'))],
    ['an owner that is a double dot segment', asked(deferralLine('https://github.com/../palette/pull/12'))],
    ['a repository that is a double dot segment', asked(deferralLine('https://github.com/example-owner/../pull/12'))],
    ['an owner that is a single dot segment', asked(deferralLine('https://github.com/./palette/pull/12'))],
    ['a repository that is a single dot segment', asked(deferralLine('https://github.com/example-owner/./pull/12'))],
    ['words of spaces alone above the line', { ...asked(line), question: `   \n${line}` }],
  ]);
  for (const [why, question] of rows) {
    for (const { view, host } of await approvalViews(waitingMenu(1, { questions: [question], approvals: { [DEFER_LABEL]: null } }))) {
      const tree = host.render();
      assert.ok(strings(tree).includes(question.question), `${why}, ${view}: the whole question is drawn`);
      assert.deepEqual(nodesOf(tree, 'button').map(labelOf).filter((label) => label?.startsWith('Verification receipt')), [], `${why}, ${view}: no receipt`);
    }
  }
});

// existing behaviour (card #741, claim C4): the queue binds a pick to the raw question, however the panel draws it.
test('ANTI-REGRESSION: an approval picked in Decisions or the Inbox sends its question whole, its last line as covers and a testing-gaps question as shown', async () => {
  const deferral = approvalQuestion('deferral', deferralLine());
  const gaps = gapsQuestion();
  const settings = approvalQuestion('settings', settingsLine());
  const rows = /** @type {[string, string, { question: string }, string[]][]} */ ([
    ['a deferral', DEFER_LABEL, deferral, [`--covers=${deferralLine()}`]],
    ['testing gaps', GAPS_LABEL, gaps, [`--covers=${deferralLine()}`, `--shown=${gaps.question}`]],
    ['a settings change', SETTINGS_LABEL, settings, [`--covers=${settingsLine()}`]],
  ]);
  for (const [why, label, question, operands] of rows) {
    const item = waitingMenu(1, { questions: [question], approvals: { [label]: null } });
    for (const { view, host } of await approvalViews(item)) {
      await host.click(named(host.render(), `${label} for card 5`));
      const record = { format: 1, askId: item.askId, by: 'panel', answers: { [question.question]: { choices: [label] } } };
      assert.deepEqual(answerMenus(host), [queueCall('answer-menu', item.terminal, item.askId, '--answer', JSON.stringify(record), ...operands)], `${why}, ${view}`);
    }
  }
});

// Card #741, claims C1 and C2. The expected words, link, facts and names are written by hand from the card's acceptance criteria,
// the Visual direction and the owner-answer reference's line forms, never read off the panel.
const wordsAbove = (question) => question.question.split('\n').slice(0, -1).join('\n');
const RECEIPT = 'Verification receipt';
const receiptsIn = (tree) => buttonsIn(tree).filter((button) => nameOf(button) === RECEIPT);

// new behaviour (card #741, claim C1)
test('an approval question draws its words and a pull request link in Decisions and the Inbox, never its raw approval line', async () => {
  const deferral = approvalQuestion('deferral', deferralLine());
  const gaps = gapsQuestion();
  const settings = approvalQuestion('settings', settingsLine());
  // The words each row draws, no raw line or value of it, and one link to the pull request that runs no command.
  const assertReadable = async (host, words, why, link = { name: 'PR #12', url: 'https://github.com/example-owner/palette/pull/12' }) => {
    const tree = host.render();
    const drawn = strings(tree);
    for (const text of words) assert.ok(drawn.includes(text), `${why}: the words are drawn without the approval line: ${drawn.join(' | ')}`);
    for (const hidden of ['Approval covers', APPROVAL_PULL, APPROVED_COMMIT, APPROVED_REVIEW, APPROVED_POLICY]) {
      assert.deepEqual(drawn.filter((text) => text.includes(hidden)), [], `${why}: ${hidden} is not drawn`);
    }
    const links = buttonsIn(tree).filter((button) => nameOf(button).startsWith('PR #'));
    assert.deepEqual(links.map(nameOf), [link.name], `${why}: one link`);
    const before = ran(host).length;
    await host.click(links[0]);
    assert.deepEqual(host.opened, [link.url], `${why}: the address opened`);
    assert.deepEqual(ran(host).slice(before), [], `${why}: the link runs no command`);
  };
  const listed = [boardOf('a', [boardCard(5, 'a5', 'In review', 1, { pulls: [{ number: 12, draft: false }] })],
    { pullsFrom: 'example-owner/palette', pullsAt: 'https://github.com/example-owner/palette' })];
  const recased = [boardOf('a', [boardCard(5, 'a5', 'In review', 1, { pulls: [{ number: 12, draft: true }] })],
    { pullsFrom: 'Example-Owner/Palette', pullsAt: 'https://github.com/Example-Owner/Palette' })];
  const unread = [boardOf('a', [], { unreadable: 'the board could not be read' })];
  const menu = (question, label, fields) => waitingMenu(1, { questions: [question], approvals: { [label]: null }, ...fields });
  const rows = /** @type {[string, ReturnType<typeof waitingMenu>, string[], object[]?, { name: string, url: string }?][]} */ ([
    ['a deferral', menu(deferral, DEFER_LABEL), [wordsAbove(deferral)]],
    ['testing gaps', menu(gaps, GAPS_LABEL), [wordsAbove(gaps)]],
    ['a settings change', menu(settings, SETTINGS_LABEL), [wordsAbove(settings)]],
    ['a pull request the board already lists', menu(deferral, DEFER_LABEL), [wordsAbove(deferral)], listed],
    ["a Coordinator's question", menu(deferral, DEFER_LABEL, { role: 'coordinator', card: undefined }), [wordsAbove(deferral)]],
    ['a board that is unread', menu(deferral, DEFER_LABEL), [wordsAbove(deferral)], unread],
    ['a draft pull request the board lists in other capitals', menu(deferral, DEFER_LABEL), [wordsAbove(deferral)], recased,
      { name: 'PR #12, draft', url: 'https://github.com/Example-Owner/Palette/pull/12' }],
    ['two questions, one an approval', waitingMenu(1, { questions: [deferral, COLOUR], approvals: { [DEFER_LABEL]: 'the approval is asked with 2 questions; it must be asked alone' } }),
      [wordsAbove(deferral), COLOUR.question]],
  ]);
  for (const [why, item, words, boards, link] of rows) {
    for (const { view, host } of await approvalViews(item, boards)) await assertReadable(host, words, `${why}, ${view}`, link);
  }

  // A released question, a job's marker question over its saved merge, draws its words in the reading column alone.
  const marked = { ...deferral, options: ['I removed the marker', PARK].map((label) => ({ label, description: `Choose ${label}` })) };
  const marker = waitingMenu(1, { version: DELIVER_VERSION, questions: [marked] });
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION, column: 'In review' });
  const released = await decisionsScene({ ...panelCache([merge, marker]),
    boards: [boardOf('a', [boardCard(5, 'a5', 'In review', 1)], { moves: true, places: true, releases: true })] });
  await selectCard(released, marker.key);
  assert.equal(buttonsIn(released.render()).filter((button) => nameOf(button) === 'Approve & release Show me first').length, 1, 'the question is drawn released');
  await assertReadable(released, [wordsAbove(marked)], 'a released question in Decisions');
});

// new behaviour (card #741, claim C2)
test("ANTI-REGRESSION: an approval's verification receipt starts closed and opens to the card, pull request, commit and review or settings policy its line names", async () => {
  const rows = /** @type {[string, ReturnType<typeof approvalQuestion>, string, string, string][]} */ ([
    ['a deferral', approvalQuestion('deferral', deferralLine()), DEFER_LABEL, 'Review', APPROVED_REVIEW],
    ['testing gaps', gapsQuestion(), GAPS_LABEL, 'Review', APPROVED_REVIEW],
    ['a settings change', approvalQuestion('settings', settingsLine()), SETTINGS_LABEL, 'Settings policy', APPROVED_POLICY],
  ]);
  for (const [why, question, label, digestName, digest] of rows) {
    const facts = ['Card', '857', 'Pull request', APPROVAL_PULL, 'Commit', APPROVED_COMMIT, digestName, digest];
    for (const { view, host } of await approvalViews(waitingMenu(1, { questions: [question], approvals: { [label]: null } }))) {
      const receipt = () => {
        const found = receiptsIn(host.render());
        assert.equal(found.length, 1, `${why}, ${view}: one ${RECEIPT} button`);
        return found[0];
      };
      const assertClosed = (when) => {
        assert.equal(labelOf(receipt()), 'Verification receipt for card 5, closed', `${why}, ${view}, ${when}: the name`);
        const drawn = strings(host.render());
        assert.deepEqual(drawn.filter((text) => text === '857' || text === 'Commit'
          || [APPROVAL_PULL, APPROVED_COMMIT, digest].some((value) => text.includes(value))), [], `${why}, ${view}, ${when}: no value is drawn`);
      };
      assertClosed('at first');
      // The receipt is the last reading block in Decisions, above the answers, and the last part of the card in the Inbox.
      const [words, answer] = [wordsAbove(question), 'Other answer for card 5'];
      assertInOrder(flowOf(host.render()), view === 'Decisions' ? [words, RECEIPT, answer] : [words, answer, RECEIPT], `${why}, ${view}: the receipt's place`);
      const before = ran(host).length;
      await host.click(receipt());
      assert.equal(labelOf(receipt()), 'Verification receipt for card 5, open', `${why}, ${view}: the name once open`);
      const drawn = strings(host.render());
      const from = drawn.indexOf('Card');
      assert.deepEqual(drawn.slice(from, from + facts.length), facts, `${why}, ${view}: the facts in order, each whole: ${drawn.join(' | ')}`);
      await host.click(receipt());
      assertClosed('pressed again');
      assert.deepEqual(ran(host).slice(before), [], `${why}, ${view}: neither press runs a command`);
    }
  }

  // A changed question starts closed, though the one it replaced was open.
  // Two successive local asks on one terminal and card, which carry no version.
  const asked = (n, question) => waitingMenu(1, { key: `menu:t1/${menuAskId(n)}`, askId: menuAskId(n), questions: [question], approvals: { [DEFER_LABEL]: null } });
  const earlier = asked(1, approvalQuestion('deferral', deferralLine()));
  const host = await selectedScene([earlier], earlier.key);
  await host.click(receiptsIn(host.render())[0]);
  assert.equal(labelOf(receiptsIn(host.render())[0]), 'Verification receipt for card 5, open', 'the earlier question was open');
  await reload(host, [asked(2, approvalQuestion('deferral', deferralLine(APPROVAL_PULL, CHANGED_REVIEW)))]);
  assert.deepEqual(receiptsIn(host.render()).map(labelOf), ['Verification receipt for card 5, closed'], 'the changed question starts closed');
  await host.click(receiptsIn(host.render())[0]);
  assert.ok(strings(host.render()).includes(CHANGED_REVIEW), 'the second ask is the one drawn');
});

// new behaviour (card #393, claim K): the comparison is by folder, so a registered checkout is found through its 8.3 alias and a
// foreign one is refused.
test('short name: an approval finds its registered checkout through its 8.3 alias and refuses a foreign checkout', {
  skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name',
}, async (t) => {
  clearHerdrMarks(t);
  const fx = approvalFixture(t, { registered: (clone) => shortAlias(t, clone) });
  const worktree = shortAlias(t, fx.worktree);
  const question = approvalQuestion('deferral', deferralLine());
  await checkApprovalRows([
    ['a worktree and a registered checkout named by their 8.3 aliases', askApproval(fx, question, { worktree }), {}, (body) => recorded([deferralCall(fx.link)], body)],
    ['a foreign checkout', askApproval(fx, question, { worktree: fx.strayWorktree, repository: join(fx.base, 'stray') }), {},
      () => refused('the approval was not recorded, so nothing was answered')],
  ]);
});
