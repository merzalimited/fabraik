// herdr-queue-chief.test.mjs: Chief delegation, its audit and relays of a job's question, and the Coordinator and Antigravity menus. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { appendFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import * as queueModule from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { ownerMenu } from './owner-menu.mjs';
import { QUEUE, A, B, sha256, temporaryFolder, temporaryHome, releasedHome, installRelease, terminal, terminalList, homeRoute, recordingReader, loadPanel, OK,
  queueItem, panelCache, strings, nodesOf, queueCall, ran, named, controlName, decisionsScene, itemButtons, buttonOf, itemNames, cardOf, itemScene,
  selectedScene, waitingMenu, COLOUR_QUESTION, ASKS_FOLDER, herdrAgent, commandsRun, CODEX, MENU_START, COLOUR, askIdOf, askFolder, GONE_PID, blockedAt,
  writeAsk, PERMISSION, TAKEN, DELIVERED, TAB, menuItem, codexAnswerCommand, CHIEF_TERMINAL, approvalGit, repositoryWithJobs, inboxScene, walk, called,
  agentMarksIn, pressHandled, openHandled, openWaiting, CHIEF, CHIEF_WINDOW, HOUR_MS, chiefAuditFile, appendChiefAudit, openChiefWindow, SYNTHETIC_CREDENTIAL,
  homeRefusal, insideCheckout, NO_PANEL, realFolder, bytesUnder, plantStaleLock } from './herdr-queue-fixtures.mjs';

// The `FABRAIK_QUEUE_NOTIFICATIONS` value each recorded run held, `null` where it was unset.
const recordedSettings = (record) => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean)
  .map((line) => JSON.parse(line)).filter(({ args }) => !args.includes('--projects')).map(({ notifications }) => notifications) : []);

// Expectations from card #368's plan, slice 1 and decisions 3, 5 and 6: the record and audit files, the printed shapes
// and the frozen messages. The process start is the kernel's Linux proc stat field 22, read here.
// new behaviour
test("ANTI-REGRESSION: Chief delegation is off until the owner opens a window bound to Chief's running process, and off again once it expires, is turned off or cannot be read", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = releasedHome(t, [A]);
  const { showChief, run } = codexAnswerCommand(t, home);
  const recordFile = join(state, 'delegation.json');
  const auditFile = join(state, 'delegation-audit.jsonl');
  const readRecord = () => JSON.parse(readFileSync(recordFile, 'utf8'));
  const auditLines = () => readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const HOUR = 60 * 60 * 1000;
  const printed = (result) => {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const refused = (result) => {
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stdout, '');
    return result.stderr;
  };
  const unreadable = /^queue: the Chief delegation record cannot be read: .+; delegation is off\n$/;

  assert.deepEqual(printed(run('delegate', 'status')), { on: false, why: 'never turned on' });

  // Every refused `on` leaves the record and the audit as they were: absent.
  const future = Date.now() + 8 * HOUR;
  // A time with no offset is read as local time; at 12 hours ahead it is future and within a day wherever local time is
  // within 12 hours of UTC, so only the missing offset refuses it.
  const noOffset = new Date(Date.now() + 12 * HOUR).toISOString().replace(/Z$/, '');
  for (const until of [noOffset, new Date(Date.now() - HOUR).toISOString(), new Date(Date.now() + 25 * HOUR).toISOString(), 'tomorrow']) {
    refused(run('delegate', 'on', 't3', until));
  }
  showChief({ ...CHIEF_TERMINAL, state: 'exited' });
  refused(run('delegate', 'on', 't3', new Date(future).toISOString()));
  showChief({ ...CHIEF_TERMINAL, foreground: { ...CHIEF_TERMINAL.foreground, name: 'bash' } });
  refused(run('delegate', 'on', 't3', new Date(future).toISOString()));
  assert.ok(!existsSync(recordFile), 'a refused on writes no record');
  assert.ok(!existsSync(auditFile), 'a refused on writes no audit');
  assert.deepEqual(printed(run('delegate', 'status')), { on: false, why: 'never turned on' });

  showChief(CHIEF_TERMINAL);
  const until = new Date(future).toISOString();
  const stat = readFileSync(`/proc/${process.pid}/stat`, 'utf8');
  const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]; // Linux proc stat field 22, counting from field 3.
  const openedFrom = Date.now();
  const opened = printed(run('delegate', 'on', 't3', until));
  const openedTo = Date.now();
  const window = opened.window;
  assert.match(window, /^[0-9a-f]{32}$/);
  assert.deepEqual(opened, { on: true, window, chief: 't3', until: opened.until });
  assert.equal(Date.parse(opened.until), future);
  const onRecord = readRecord();
  assert.ok(onRecord.openedAt >= openedFrom && onRecord.openedAt <= openedTo, 'the window opened during the command');
  assert.deepEqual({ ...onRecord, chief: { ...onRecord.chief, start: String(onRecord.chief.start) } }, {
    format: 1, window, state: 'on', chief: { address: 't3', createdMs: 1_794_999_999_000, pid: process.pid, start },
    openedAt: onRecord.openedAt, until: future,
  });
  assert.deepEqual(auditLines().map(({ event, window: id }) => ({ event, window: id })), [{ event: 'opened', window }]);

  const closedFrom = Date.now();
  const closed = printed(run('delegate', 'off'));
  const closedTo = Date.now();
  assert.deepEqual(closed, { on: false, window, closedAt: closed.closedAt });
  const closedAt = Date.parse(closed.closedAt);
  assert.ok(closedAt >= closedFrom && closedAt <= closedTo, 'the window closed during the command');
  assert.deepEqual(readRecord(), { ...onRecord, state: 'off', closedAt });
  assert.deepEqual(printed(run('delegate', 'status')), { on: false, why: `turned off at ${closed.closedAt}` });
  assert.deepEqual(auditLines().map(({ event, window: id }) => ({ event, window: id })), [{ event: 'opened', window }, { event: 'closed', window }]);

  // A close the audit cannot take still turns the window off.
  const second = printed(run('delegate', 'on', 't3', until)).window;
  assert.notEqual(second, window);
  const extraLink = join(home, 'audit-link.jsonl');
  linkSync(auditFile, extraLink);
  const audit = readFileSync(auditFile, 'utf8');
  assert.match(refused(run('delegate', 'off')), /^queue: Chief delegation is off, but its close was not recorded in the audit: .+\n$/);
  const offRecord = readRecord();
  assert.equal(offRecord.state, 'off');
  assert.equal(offRecord.window, second);
  assert.deepEqual(printed(run('delegate', 'status')), { on: false, why: `turned off at ${new Date(offRecord.closedAt).toISOString()}` });
  assert.equal(readFileSync(auditFile, 'utf8'), audit, 'the refused close appended nothing');
  rmSync(extraLink);

  const expiredUntil = Date.now() - HOUR;
  writeFileSync(recordFile, JSON.stringify({ ...onRecord, openedAt: expiredUntil - HOUR, until: expiredUntil }));
  const expired = printed(run('delegate', 'status'));
  assert.equal(expired.on, false);
  const [, expiredAt] = /^expired at (.+)$/.exec(expired.why) ?? [];
  assert.equal(Date.parse(expiredAt), expiredUntil, expired.why);

  // Each unreadable record is otherwise an open, unexpired window.
  const elsewhere = join(home, 'elsewhere.json');
  writeFileSync(elsewhere, JSON.stringify(onRecord));
  const corrupt = {
    'bad JSON': () => writeFileSync(recordFile, '{'),
    'an unknown key': () => writeFileSync(recordFile, JSON.stringify({ ...onRecord, extra: 1 })),
    'a linked record': () => { rmSync(recordFile); symlinkSync(elsewhere, recordFile); },
    // Over a mebibyte, the most the queue reads of any menu file.
    'an oversized record': () => { rmSync(recordFile); writeFileSync(recordFile, JSON.stringify(onRecord) + ' '.repeat(1024 * 1024)); },
  };
  for (const [name, make] of Object.entries(corrupt)) {
    make();
    assert.match(refused(run('delegate', 'status')), unreadable, name);
  }
});

// --- Chief delegation: the Chief answer path ---
//
// Expectations from card #368's plan, slice 2, its decisions 1 to 7 and its threat boundary, and from card #464's acceptance
// criteria, its owner decisions and its plan's Eligibility and Record lists: the listed checkpoint kinds and the lone
// `B extra pass` and `B simplify` tabs, the Chief answer record and its rationale, the audit lines with their decision
// record and the frozen messages. `B trade-off` remains only as a legacy audit label. In process, the relay reads Chief's terminal and processes
// through its `readTerminal` and `readProcess` seams and the hook runs on a fake clock; the CLI cases read Linux /proc.

const QUEUE_BUSY = 'the queue is busy: another refresh or Clear held its write lock for 2 s';
const CALLER_NOT_CHIEF = "only the delegation window's Chief terminal answers as chief";
const CHIEF_PROCESS_GONE = 'the Chief process that opened the window is no longer running in its terminal';
const CHIEF_TERMINAL_CHANGED = "Chief's terminal is not the one the window was opened with";
const EXTRA_PASS_SPENT = "the job's 2 Chief extra-pass answers are spent: park the card or ask the owner";
// The queue's exports, looked up when a test calls one, so a test of one the queue does not export fails on its own assertion.
const queueExports = /** @type {Record<string, (options: object) => unknown>} */ (/** @type {unknown} */ (queueModule));

const chiefQuestion = (header, labels, question = `${header}: which way does the job go?`) => ({
  question, header, multiSelect: false, options: labels.map((label) => ({ label, description: `The job goes with ${label}` })),
});
const EXTRA_PASS = chiefQuestion('B extra pass', ['Run one more pass', 'Park the card']);
// A `B simplify` menu, and the trade-off Chief no longer answers; the digest reads legacy audit lines of both headers.
const SIMPLIFY = chiefQuestion('B simplify', ['Remove as proposed', 'Park the card']);
const TRADE_OFF = chiefQuestion('B trade-off', ['Option A', 'Option B']);
// An ordinary checkpoint of a listed kind.
const PLAN = chiefQuestion('B plan', ['Option A', 'Option B']);
const CHIEF_RATIONALE = 'The approved plan already settles this choice.';
const choose = (q, label) => ({ answers: { [q.question]: { choices: [label] } } });
// Chief's pick of each `[question, label]` of `picks`, one per tab.
const chooseEach = (picks) => ({ answers: Object.fromEntries(picks.map(([q, label]) => [q.question, { choices: [label] }])) });
// Chief's answer record, with its rationale unless `body` sets another or leaves it undefined.
const chiefRecord = (askId, body, window = CHIEF_WINDOW) => ({ format: 1, askId, by: 'chief', window, rationale: CHIEF_RATIONALE, ...body });
const chiefAllowEach = (picks) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: {
  questions: picks.map(([q]) => q), answers: Object.fromEntries(picks.map(([q, label]) => [q.question, `Chief, under Class-B delegation: ${label}`])) } } } });
const chiefAllow = (q, label) => chiefAllowEach([[q, label]]);
// The decision record the `answered` line holds for Chief's answer `record` to `ask`: each tab's header, its options with
// their descriptions, and Chief's choice.
const chiefDecisions = (ask, record) => (ask.questions ?? []).map((q) => ({ header: q.header,
  options: q.options.map(({ label, description }) => ({ label, description })),
  choice: record.answers?.[ask.toolName === 'AskUserQuestion' ? q.question : q.id]?.choices?.[0] }));

const chiefAuditText = (state) => (existsSync(chiefAuditFile(state)) ? readFileSync(chiefAuditFile(state), 'utf8') : 'no audit');
const chiefAudit = (state) => readFileSync(chiefAuditFile(state), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

// The morning ledger `delegate digest` prints, laid out from card #489's output contract, with card #824's project and follow-up.
// These take each field's text already written and never quote or withhold it, so every expected text is the test's own.
const ledger = (header, ...entries) => `${[header, ...entries].join('\n\n')}\n`;
const ledgerEntry = ({ k, card = '857', at, project = 'a', repository = A, tabs, rationale, delivery, change,
  followUp = /** @type {string | undefined} */ (undefined) }) => [
  `${k}. card #${card}, answered at ${at}`,
  `   project: ${project}`,
  `   repository: ${repository}`,
  ...tabs.flatMap(({ checkpoint, options, choice }) => [
    `   checkpoint: ${checkpoint}`,
    ...(Array.isArray(options) ? ['   options shown:', ...options.map((option) => `     ${option}`)] : [`   options shown: ${options}`]),
    `   choice picked: ${choice}`,
  ]),
  `   rationale: ${rationale}`,
  `   answer delivery: ${delivery}`,
  ...change.map((line) => `   ${line}`),
  ...(followUp === undefined ? [] : [`   follow-up: ${followUp}`]),
].join('\n');
// The `change` field of a repository folder whose origin names no GitHub repository, and of one that names `name`.
const NO_ORIGIN = ["change: unavailable: the repository folder's origin is not a github.com repository that could be read"];
const changeFrom = (name, ...lines) => [
  `change, read from ${name}, where the repository folder points now (the audit does not say which GitHub repository it was then):`,
  ...lines.map((line) => `  ${line}`),
];
// The entry of a legacy audit line, which kept neither options nor rationale, for card 857 of A.
const legacyEntry = (k, at, header, label, delivery) => ledgerEntry({ k, at, delivery, change: NO_ORIGIN,
  tabs: [{ checkpoint: `"${header}"`, options: 'unavailable: this answer was recorded before the audit kept options', choice: `"${label}"` }],
  rationale: 'unavailable: this answer was recorded before the audit kept rationales' });

// A queue home, with Chief's window open unless `window` is null; `window` overrides the record.
function chiefHome(t, window = {}) {
  const { home, state } = releasedHome(t, [A]);
  if (window !== null) openChiefWindow(state, window);
  return { home, state };
}

// Ask `n` of `terminal` in the home `at`, a `B extra pass` question unless `fields` say otherwise.
function chiefAsk(at, terminal, n, fields = {}) {
  const id = writeAsk(at.home, terminal, n, { fields: { questions: [EXTRA_PASS], ...fields } });
  return { ...at, terminal, id, folder: askFolder(at.home, terminal, id) };
}

// Herdr's record of Chief's terminal and the processes the relay walks: this test's process runs inside Chief's process
// 4242, which runs in the terminal's own process 4000.
const CHIEF_HC = { address: 't3', state: 'live', created_ms: CHIEF.createdMs, pid: 4000, foreground: { pid: CHIEF.pid, name: 'claude' } };
const CHIEF_TREE = { [process.pid]: { ppid: CHIEF.pid, start: '900' }, [CHIEF.pid]: { ppid: 4000, start: CHIEF.start }, 4000: { ppid: 1, start: '100' } };

// Relays `record` to the ask `askId` of `terminal` in process, as answer-menu run from the terminal `caller`; a null caller
// leaves the relay to read HC_TERMINAL_ID.
function relay({ home, terminal = 't1', askId, record, caller = /** @type {string | null} */ ('t3'), chiefTerminal = CHIEF_HC, tree = CHIEF_TREE, seams = {}, approval = {},
  now = /** @type {(() => number) | undefined} */ (undefined), readTerminal = /** @type {((address: string) => object) | undefined} */ (undefined) }) {
  const options = {
    home, terminal, askId, payload: JSON.stringify(record), seams, ...approval, ...(caller !== null && { caller }), ...(now && { now }),
    readTerminal: readTerminal ?? ((address) => {
      if (address !== CHIEF.address) throw new Error(`the stand-in has no record of terminal ${address}`);
      return chiefTerminal;
    }),
    readProcess: (pid) => tree[pid],
  };
  return queueExports.answerMenu(options);
}

// Asserts that relaying `body` from Chief to the ask `at` publishes it as answer.json after its exact `answered` line, which
// holds every tab's decision and Chief's rationale.
function relaysChief(at, body) {
  const record = chiefRecord(at.id, body);
  const before = chiefAudit(at.state).length;
  const from = Date.now();
  assert.doesNotThrow(() => relay({ home: at.home, terminal: at.terminal, askId: at.id, record }),
    `Chief's answer to ${at.terminal}/${at.id} is relayed`);
  const to = Date.now();
  const bytes = readFileSync(join(at.folder, 'answer.json'), 'utf8');
  assert.equal(bytes, `${JSON.stringify(record)}\n`);
  const ask = JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8'));
  const lines = chiefAudit(at.state).slice(before);
  const auditedAt = lines[0]?.at;
  assert.deepEqual(lines, [{ format: 1, event: 'answered', window: CHIEF_WINDOW, at: auditedAt, askId: at.id, terminal: at.terminal,
    repository: ask.repository, worktree: ask.worktree, card: ask.card, decisions: chiefDecisions(ask, record), rationale: record.rationale,
    answer: sha256(bytes) }]);
  assert.ok(auditedAt >= from && auditedAt <= to, 'the answer was audited during the relay');
}

// Asserts that `run` refuses the ask `at` with `why`, the message after the ask's name or a pattern for the whole message,
// and writes no answer and no audit line; `name` names the case.
function refusesUnwritten(at, why, run, name = String(why)) {
  const audit = chiefAuditText(at.state);
  assert.throws(run, { message: typeof why === 'string' ? `${at.terminal}/${at.id}: ${why}` : why }, name);
  assert.ok(!existsSync(join(at.folder, 'answer.json')), `${name}: no answer is written`);
  assert.equal(chiefAuditText(at.state), audit, `${name}: no audit line is written`);
}
const refusedAtAll = (at) => new RegExp(`^${at.terminal}/${at.id}: .+`);

// The job's main checkout is A; any other git call fails.
const chiefJobGit = (args) => {
  if (args.join(' ') === 'rev-parse --path-format=absolute --git-common-dir') return `${join(A, '.git')}\n`;
  throw new Error(`unexpected git ${args.join(' ')}`);
};
// chiefJobGit run in the checkout's top folder, from which git names no climb to its top level.
const chiefJobGitAtTop = (args) => (args.join(' ') === 'rev-parse --show-cdup' ? '\n' : chiefJobGit(args));
const chiefBlockedHc = async (args) => ({ code: 0, stdout: JSON.stringify({ address: args[1], state: 'live', status: { app: 'claude-code', state: 'blocked' } }), stderr: '' });

// A Herdr home for the job's hook, by its real path, whose Chief window is open on the hook's fake clock; `window` overrides
// the record.
function chiefHookHome(t, window = {}) {
  const home = realpathSync(temporaryFolder(t, 'herdr-chief-hook-'));
  const state = join(home, 'fabraik-queue');
  installRelease(home, [A]);
  openChiefWindow(state, { now: MENU_START, ...window });
  return { home, state };
}

// Publishes Chief's answer `record` to `ask` in its folder as the relay does: its `answered` line, holding the decision record
// and rationale, first, then answer.json. `line` overrides the line.
function publishChief(state, folder, ask, { record, line = {} }) {
  const bytes = `${JSON.stringify(record)}\n`;
  appendChiefAudit(state, { event: 'answered', window: record.window, at: ask.askedAt, askId: ask.id, terminal: ask.terminal,
    repository: ask.repository, worktree: ask.worktree, card: ask.card, decisions: chiefDecisions(ask, record), rationale: record.rationale,
    answer: sha256(bytes), ...line });
  writeFileSync(join(folder, 'answer.json'), bytes);
}

// Runs the job's PermissionRequest hook on terminal t1 of `hook.home` for `call`. At its first look, Chief's answer that
// `answer(ask)` gives is published, and at its next look the job's tab ends the ask. `seams` override the hook's. Resolves to
// the hook's decision, whether it took the answer and why it set the answer aside.
async function hookOnChief(hook, call, answer, seams = {}) {
  const store = join(hook.home, 'data', 'fabraik-asks', 't1');
  let clock = MENU_START;
  let looks = 0;
  let folder = '';
  const options = {
    root: hook.home, env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hook.home },
    git: chiefJobGitAtTop, hc: chiefBlockedHc, now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      looks += 1;
      assert.ok(looks <= 2, 'the hook looked a third time');
      if (looks === 2) {
        writeFileSync(join(folder, 'end.json'), `${JSON.stringify(TAB)}\n`);
        return;
      }
      folder = join(store, readdirSync(store)[0]);
      const ask = JSON.parse(readFileSync(join(folder, 'ask.json'), 'utf8'));
      publishChief(hook.state, folder, ask, answer(ask));
    },
    ...seams,
  };
  const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: hook.home, ...call }, options);
  assert.ok(folder, 'the hook published its ask');
  const rejected = join(folder, 'rejected.json');
  return { result, taken: existsSync(join(folder, 'taken.json')),
    setAside: existsSync(rejected) ? JSON.parse(readFileSync(rejected, 'utf8')).reason : undefined };
}

function refuseCodexApproval(t, repository, worktree, question, accept, covers, id) {
  const codex = codexJobMenuFixture(t);
  installRelease(codex.home, [repository]);
  const held = writeAsk(codex.home, 't1', 3, { fields: { ...codex.ask, repository, worktree, card: '857', questions: [{ ...question, id }] } });
  const opened = codex.run('delegate', 'on', 't3', new Date(Date.now() + HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  assert.equal(codex.run('delegate', 'check', 't1').status, 1);
  const state = join(codex.home, 'fabraik-queue');
  const audit = chiefAuditText(state);
  const answer = chiefRecord(held, { answers: { [id]: { choices: [accept] } } }, JSON.parse(opened.stdout).window);
  const relayed = spawnSync(process.execPath, [QUEUE, 'answer-menu', 't1', held, '--answer', JSON.stringify(answer),
    `--covers=${covers}`, `--shown=${question.question}`, '--home', codex.home], { encoding: 'utf8', env: { ...codex.env, HC_TERMINAL_ID: 't3' } });
  assert.equal(relayed.status, 1, relayed.stderr);
  assert.equal(chiefAuditText(state), audit);
  assert.equal(existsSync(codex.file(held, 'answer')), false);
}

// new behaviour: #490. Chief spends an ordinary decision on this one Claude approval. The hook
// checks the same bytes independently, including the audit's hash and its whole-line comparison.
test('490 ANTI-REGRESSION: Claude gap relay and take', async (t) => {
  const repository = join(realpathSync(temporaryFolder(t, 'chief-gap-')), 'clone');
  const worktree = repositoryWithJobs(repository, ['857'])['857'];
  const head = approvalGit(worktree, 'rev-parse', 'HEAD');
  const pull = 'https://github.com/example/project/pull/12';
  const review = sha256('Untested: Windows\n## Review\n\nReview: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0\n');
  const covers = `Approval covers card 857, ${pull}, commit ${head} and review ${review}.`;
  const accept = 'Merge and accept these testing gaps';
  const park = 'Park the card';
  const gap = chiefQuestion('Testing gaps', [accept, park], `Card 857 is ready.\nUntested: Windows\n${covers}`);
  const fields = { repository, worktree, questions: [gap], askedAt: Date.now() };
  const home = releasedHome(t, [repository]);
  openChiefWindow(home.state);
  const at = chiefAsk(home, 't1', 1, fields);
  const record = chiefRecord(at.id, choose(gap, accept));
  const writes = /** @type {{ root: string, args: string[] }[]} */ ([]);
  const writers = { deferral: async (_key, root, args) => { writes.push({ root, args }); } };
  const approval = { writers, covers, shown: gap.question, coordinated: false };
  const deliver = () => queueMicrotask(() => {
    writeFileSync(join(at.folder, 'taken.json'), JSON.stringify({ takenAt: Date.now() }));
    writeFileSync(join(at.folder, 'end.json'), JSON.stringify(DELIVERED));
  });
  await relay({ home: home.home, askId: at.id, record, approval, seams: { beforeLink: deliver } });
  const bytes = `${JSON.stringify(record)}\n`;
  assert.equal(readFileSync(join(at.folder, 'answer.json'), 'utf8'), bytes);
  const lines = chiefAudit(home.state).slice(1);
  assert.deepEqual(lines, [{ format: 1, event: 'answered', window: CHIEF_WINDOW, at: lines[0]?.at, askId: at.id, terminal: 't1',
    repository, worktree, card: '857', decisions: [{ header: gap.header, options: gap.options, choice: accept }],
    rationale: CHIEF_RATIONALE, answer: sha256(bytes) }]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].root, repository);
  assert.deepEqual([...writes[0].args].sort(), ['approve-deferral', '--card=857', `--head=${head}`, `--review=${review}`, `--pull=${pull}`,
    '--kind=testing-gaps', `--shown=${gap.question}`, '--terminal=t1', `--ask-id=${at.id}`, `--window=${CHIEF_WINDOW}`].sort());

  const take = (question, label, line = {}) => hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions: [question] } },
    (ask) => ({ record: chiefRecord(ask.id, choose(question, label)), line }));
  const taken = await take(gap, accept);
  assert.deepEqual(taken.result, chiefAllow(gap, accept), taken.setAside);
  assert.equal(taken.taken, true);
  const retry = { ...gap, header: 'Owner gaps' };
  const reversed = { ...gap, options: gap.options.toReversed() };
  const malformed = { ...gap, question: gap.question.slice(0, -1) };
  for (const refused of [await take(gap, park), await take(retry, accept), await take(reversed, accept),
    await take(malformed, accept), await take(gap, accept, { answer: '0'.repeat(64) })]) {
    assert.deepEqual([refused.result, refused.taken, typeof refused.setAside], [undefined, false, 'string']);
  }

  const refuse = async (n, changes, question = gap, label = accept, ended = false) => {
    const ask = chiefAsk(home, 't1', n, { ...fields, questions: [question], ...changes });
    const audit = chiefAuditText(home.state);
    const beforeLock = () => { if (ended) writeFileSync(join(ask.folder, 'end.json'), JSON.stringify(TAB)); };
    const pick = chiefRecord(ask.id, choose(question, label));
    await assert.rejects(async () => relay({ home: home.home, askId: ask.id, record: pick, seams: { beforeLock },
      approval: { ...approval, shown: question.question, covers: question.question.split('\n').at(-1) } }));
    assert.equal(chiefAuditText(home.state), audit);
    assert.equal(existsSync(join(ask.folder, 'answer.json')), false);
    assert.equal(writes.length, 1);
    writeFileSync(join(ask.folder, 'end.json'), JSON.stringify(TAB));
  };
  await refuse(2, { toolName: undefined });
  if (process.platform === 'linux') refuseCodexApproval(t, repository, worktree, gap, accept, covers, 'gaps');
  await refuse(4, {}, gap, park);
  await refuse(5, {}, retry);
  await refuse(6, {}, reversed);
  await refuse(7, {}, malformed);
  await refuse(8, { versionUnread: 'unreadable' });
  await refuse(9, {}, gap, accept, true);
  for (let n = 10; n < 19; n += 1) {
    relaysChief(chiefAsk(home, 't2', n, { repository, worktree, questions: [PLAN] }), choose(PLAN, 'Option A'));
  }
  await refuse(19, {});
});

// new behaviour: #701. Both the relay and the hook check the restored menu independently.
test('701 ANTI-REGRESSION: Claude deferral relay and take', async (t) => {
  const repository = join(realpathSync(temporaryFolder(t, 'chief-deferral-')), 'clone');
  const worktree = repositoryWithJobs(repository, ['857'])['857'];
  const head = approvalGit(worktree, 'rev-parse', 'HEAD');
  const pull = 'https://github.com/example/project/pull/12';
  const review = 'd'.repeat(64);
  const covers = `Approval covers card 857, ${pull}, commit ${head} and review ${review}.`;
  const accept = 'Merge and defer these findings';
  const again = 'Run one more pass';
  const park = 'Park the card';
  const question = chiefQuestion('Deferral', [accept, again, park], `Card 857 proposes won't-fix for F1 and defers F2 to #214.\n${covers}`);
  const home = releasedHome(t, [repository]);
  openChiefWindow(home.state);
  const writes = /** @type {{ root: string, args: string[] }[]} */ ([]);
  const writers = { deferral: async (_key, root, args) => { writes.push({ root, args }); } };
  const approval = { writers, covers, shown: question.question, coordinated: false };
  let n = 0;
  const ask = (questions) => chiefAsk(home, 't1', ++n, { repository, worktree, questions, askedAt: Date.now() });
  const at = ask([question]);
  const rationale = "Accept F1 as won't-fix because the typo appears only in a test fixture. F2 is tracked in #214.";
  const record = chiefRecord(at.id, { ...choose(question, accept), rationale });
  const beforeLink = () => queueMicrotask(() => {
    writeFileSync(join(at.folder, 'taken.json'), JSON.stringify({ takenAt: Date.now() }));
    writeFileSync(join(at.folder, 'end.json'), JSON.stringify(DELIVERED));
  });
  await relay({ home: home.home, askId: at.id, record, approval, seams: { beforeLink } });
  const bytes = `${JSON.stringify(record)}\n`;
  assert.equal(readFileSync(join(at.folder, 'answer.json'), 'utf8'), bytes);
  const [line] = chiefAudit(home.state).slice(1);
  assert.deepEqual(line.decisions, [{ header: 'Deferral', options: question.options, choice: accept }]);
  assert.equal(line.rationale, rationale);
  assert.equal(line.answer, sha256(bytes));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].root, repository);
  assert.deepEqual([...writes[0].args].sort(), ['approve-deferral', '--card=857', `--head=${head}`, `--review=${review}`, `--pull=${pull}`,
    '--kind=deferral', `--shown=${question.question}`, '--terminal=t1', `--ask-id=${at.id}`, `--window=${CHIEF_WINDOW}`].sort());

  const take = (questions, pick) => hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions } },
    (held) => ({ record: chiefRecord(held.id, pick) }));
  const taken = await take([question], choose(question, accept));
  assert.deepEqual(taken.result, chiefAllow(question, accept), taken.setAside);
  assert.equal(taken.taken, true);
  const refuse = async (name, questions, pick) => {
    const held = ask(questions);
    const audit = chiefAuditText(home.state);
    await assert.rejects(async () => relay({ home: home.home, askId: held.id, record: chiefRecord(held.id, pick), approval }), name);
    assert.equal(chiefAuditText(home.state), audit, name);
    assert.equal(existsSync(join(held.folder, 'answer.json')), false, name);
    assert.equal(writes.length, 1, name);
    writeFileSync(join(held.folder, 'end.json'), JSON.stringify(TAB));
    const refused = await take(questions, pick);
    assert.deepEqual([refused.result, refused.taken, typeof refused.setAside], [undefined, false, 'string'], name);
  };
  await refuse('swapped choices', [chiefQuestion('Deferral', [accept, park, again], question.question)], choose(question, accept));
  await refuse('owner-only retry', [{ ...question, header: 'Owner defer' }], choose(question, accept));
  const gaps = chiefQuestion('Testing gaps', ['Merge and accept these testing gaps', park], `Untested: Windows\n${covers}`);
  await refuse('mixed menu', [question, gaps], chooseEach([[question, accept], [gaps, 'Merge and accept these testing gaps']]));
  for (const label of [again, park]) await refuse(label, [question], choose(question, label));
  if (process.platform === 'linux') refuseCodexApproval(t, repository, worktree, question, accept, covers, 'deferral');
});

// new behaviour
test("ANTI-REGRESSION: the relay and the job's hook take Chief's answer to an ordinary single- or multi-tab job checkpoint of a listed kind and audit every tab's options with descriptions, its choice and Chief's rationale", async (t) => {
  const repair = chiefQuestion('B repair', ['Fix the parser first', 'Fix the reader first']);
  const testList = chiefQuestion('B test list', ['Keep both', 'Drop the slow one', 'Merge them']);
  const docAlign = chiefQuestion('B doc align', ['Match the code', 'Match the plan', 'Name both', 'Leave a pointer']);
  const scope = chiefQuestion('B scope', ['Inside the outcome', 'Split it off']);
  /** @type {Record<string, [ReturnType<typeof chiefQuestion>, string][]>} */
  const eligible = {
    'a B plan tab': [[PLAN, 'Option B']],
    'a B repair tab': [[repair, 'Fix the reader first']],
    'a B test list tab of three options': [[testList, 'Drop the slow one']],
    'a B doc align tab of four options': [[docAlign, 'Leave a pointer']],
    'a B scope tab': [[scope, 'Inside the outcome']],
    'three tabs of listed kinds': [[PLAN, 'Option A'], [testList, 'Keep both'], [docAlign, 'Match the code']],
  };
  for (const [name, picks] of Object.entries(eligible)) {
    const questions = picks.map(([q]) => q);
    relaysChief(chiefAsk(chiefHome(t), 't1', 1, { questions }), chooseEach(picks));
    const taken = await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions } },
      (ask) => ({ record: chiefRecord(ask.id, chooseEach(picks)) }));
    assert.deepEqual(taken.result, chiefAllowEach(picks), `${name}: the hook takes Chief's answer as Chief's on every tab; set aside: ${taken.setAside}`);
    assert.ok(taken.taken, `${name}: the answer is taken`);
  }

  // Forwarding names the waiting checkpoint by its tabs' headers.
  if (process.platform !== 'linux') {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
    return;
  }
  const { home } = releasedHome(t, [A]);
  const { run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  const id = writeAsk(home, 't1', 1, { fields: { questions: [PLAN, testList, docAlign] } });
  const checked = run('delegate', 'check', 't1');
  assert.deepEqual({ status: checked.status, stdout: checked.stdout, stderr: checked.stderr }, { status: 0, stderr: '', stdout: `${JSON.stringify({
    window: JSON.parse(opened.stdout).window, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B plan, B test list, B doc align' })}\n` });
});

// existing behaviour
test("ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook", async (t) => {
  const CLASS_A = 'Chief answers only a Class-B checkpoint, and ';
  // Each Class-A ask: the fields the relay reads, the call the hook holds and the answer Chief gives. `forwarded: false` marks
  // an ask the forwarding step leaves out: one refused only for its answer, which forwarding never sees, or the
  // trade-off menu. `hooked: false` marks stored asks a hook cannot publish, including the invalid
  // headers covered by the #735 refusal tests. `anyRefusal` allows a relay refusal for a reason other than its class.
  const questionCall = (questions) => ({ fields: { questions }, call: { tool_name: 'AskUserQuestion', tool_input: { questions } } });
  const single = (q, body = /** @type {object} */ (choose(q, q.options[0].label))) => ({ ...questionCall([q]), body });
  const tabs = (picks) => ({ ...questionCall(picks.map(([q]) => q)), body: chooseEach(picks) });
  const passLabels = EXTRA_PASS.options.map(({ label }) => label);
  const credential = 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  const covers = `Approval covers card 857, https://github.com/owner/repository/pull/9, commit ${'a'.repeat(40)} and review ${'b'.repeat(64)}.`;
  const budget = chiefQuestion('Budget', ['Option A', 'Option B'], 'Budget: which plan do we buy?');
  const ownerQuestion = chiefQuestion('Owner', ['Option A', 'Option B']);
  const coordinatorRoot = (hook) => join(hook.home, 'coordinator');
  /** @type {Record<string, { fields: object, call: object, body: object, coordinator?: boolean, unread?: boolean, forwarded?: boolean, hooked?: boolean, anyRefusal?: boolean }>} */
  const classA = {
    'an Owner question': single(ownerQuestion),
    'a B plan tab followed by an Owner tab': tabs([[PLAN, 'Option A'], [ownerQuestion, 'Option B']]),
    'an unfamiliar header with an exact approval line': single(chiefQuestion('Review', ['Park the card', 'Run one more pass'], `Accept this review?\n${covers}`)),
    'an Approve purchase checkpoint': { ...single(chiefQuestion('Purchase', ['Approve purchase', 'Park the card'])), hooked: false },
    'an untagged Budget question': { ...single(chiefQuestion('Budget', passLabels)), hooked: false },
    'the header B extra-pass': { ...single(chiefQuestion('B extra-pass', passLabels)), hooked: false },
    'the exact B simplify template beside a B plan tab': { ...tabs([[SIMPLIFY, 'Remove as proposed'], [PLAN, 'Option A']]), hooked: false },
    'the exact B trade-off menu': { ...single(TRADE_OFF), forwarded: false, hooked: false },
    'the marker answer under B plan': single(chiefQuestion('B plan', ['I removed the marker', 'Park the card'])),
    'a Yes, deliver choice under B plan': single(chiefQuestion('B plan', ['Option A', 'Option B', 'Yes, deliver'])),
    'a deferral approval under B repair': single(chiefQuestion('B repair', ['Fix it now', 'Merge and defer these findings'])),
    'a testing-gaps approval under B repair': single(chiefQuestion('B repair', ['Fix it now', 'Merge and accept these testing gaps'])),
    'a settings approval under B scope': single(chiefQuestion('B scope', ['Keep the settings', 'Approve this settings change'])),
    'a purchase choice under B scope offering an owner-only option':
      single(chiefQuestion('B scope', ['Approve purchase', 'Merge and defer these findings'], 'B scope: buy the paid tier?')),
    'an Approval covers line under B plan': single(chiefQuestion('B plan', ['Park the card', 'Option B'], covers)),
    'a version on a B plan ask': { ...single(PLAN), fields: { questions: [PLAN], version: { head: '1'.repeat(40), identity: '2'.repeat(40) } }, hooked: false },
    'one option': single(chiefQuestion('B plan', ['Option A'])),
    'five options': single(chiefQuestion('B plan', ['Option A', 'Option B', 'Option C', 'Option D', 'Option E'])),
    'an extra pass beside another tab': { ...tabs([[EXTRA_PASS, 'Run one more pass'], [PLAN, 'Option A']]), hooked: false },
    'a mixed menu with an untagged tab': { ...tabs([[PLAN, 'Option A'], [budget, 'Option A']]), hooked: false },
    'a mixed menu whose second tab offers Yes, deliver': tabs([[PLAN, 'Option A'], [chiefQuestion('B scope', ['Option A', 'Yes, deliver']), 'Option A']]),
    'a multi-select question': single({ ...PLAN, multiSelect: true }),
    'a mixed menu whose second tab is multi-select': tabs([[PLAN, 'Option A'], [{ ...chiefQuestion('B test list', ['Keep both', 'Drop one']), multiSelect: true }, 'Keep both']]),
    'a permission ask': { fields: PERMISSION, call: { tool_name: 'Bash', tool_input: { command: 'npm test' } }, body: { choice: 'Allow once' }, anyRefusal: true },
    'a plan ask': { fields: { kind: 'plan', toolName: 'ExitPlanMode', questions: undefined, plan: 'Ship it.' },
      call: { tool_name: 'ExitPlanMode', tool_input: { plan: 'Ship it.' } }, body: { choice: 'Approve plan' }, anyRefusal: true },
    'a Coordinator ask': { ...single(PLAN), coordinator: true,
      fields: { role: 'coordinator', repository: A, worktree: A, card: undefined, terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, questions: [PLAN] } },
    'free text': { ...single(PLAN, { answers: { [PLAN.question]: { text: 'Option A' } } }), forwarded: false, anyRefusal: true },
    'an unread repository': { ...single(PLAN), unread: true,
      fields: { questions: [PLAN], repository: undefined, repositoryUnread: 'the job folder is no git checkout' } },
    'a credential in an option description': single({ ...PLAN, options: [{ label: 'Option A', description: credential }, PLAN.options[1]] }),
    'a terminal control in a question': single({ ...PLAN, question: 'Which way does the job go?\u001b[2J' }),
  };

  const until = new Date(Date.now() + 8 * HOUR_MS).toISOString();
  if (process.platform === 'linux') {
    const { home } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    assert.equal(run('delegate', 'on', 't3', until).status, 0, 'the window opens');
    for (const [index, [name, { fields, forwarded = true }]] of Object.entries(classA).entries()) {
      if (!forwarded) continue;
      const terminalName = `t${10 + index}`;
      writeAsk(home, terminalName, 1, { fields });
      const checked = run('delegate', 'check', terminalName);
      assert.deepEqual({ status: checked.status, stdout: checked.stdout, classA: checked.stderr.startsWith(`queue: ${CLASS_A}`) },
        { status: 1, stdout: '', classA: true }, `forwarding refuses ${name} as Class A: ${checked.stderr}`);
    }

    // Without a marker choice this Codex menu carries no version, so Yes, deliver alone keeps it the owner's.
    const codex = codexJobMenuFixture(t);
    installRelease(codex.home, [A]);
    const deliver = { id: 'deliver-choice', question: 'Ship the preview now?', header: 'B plan', multiSelect: false,
      options: [{ label: 'Keep the draft', description: 'Leave it unmerged' }, { label: 'Yes, deliver', description: 'Push and merge it' }] };
    const held = writeAsk(codex.home, 't1', 1, { fields: { ...codex.ask, questions: [deliver] } });
    const opened = codex.run('delegate', 'on', 't3', until);
    assert.equal(opened.status, 0, opened.stderr);
    const forwardedHeld = codex.run('delegate', 'check', 't1');
    assert.deepEqual({ status: forwardedHeld.status, classA: forwardedHeld.stderr.startsWith(`queue: ${CLASS_A}`) }, { status: 1, classA: true },
      `forwarding refuses the Codex held delivery menu as Class A: ${forwardedHeld.stderr}`);
    const audit = chiefAuditText(join(codex.home, 'fabraik-queue'));
    const relayed = spawnSync(process.execPath, [QUEUE, 'answer-menu', 't1', held, '--answer',
      JSON.stringify(chiefRecord(held, { answers: { 'deliver-choice': { choices: ['Keep the draft'] } } }, JSON.parse(opened.stdout).window)),
      '--home', codex.home], { encoding: 'utf8', env: { ...codex.env, HC_TERMINAL_ID: 't3' } });
    assert.deepEqual({ status: relayed.status, classA: relayed.stderr.startsWith(`queue: t1/${held}: ${CLASS_A}`) }, { status: 1, classA: true },
      `the relay refuses Chief's answer to the Codex held delivery menu as Class A: ${relayed.stderr}`);
    assert.ok(!existsSync(join(askFolder(codex.home, 't1', held), 'answer.json')), 'no answer is published to the Codex held menu');
    assert.equal(chiefAuditText(join(codex.home, 'fabraik-queue')), audit, 'no answer to the Codex held menu is audited');
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step and the Codex held menu are not run here');
  }

  for (const [name, { fields, call, body, coordinator = false, unread = false, hooked = true, anyRefusal = false }] of Object.entries(classA)) {
    // The same ask takes an owner's answer from the queue panel, so only Chief's source and the ask's class refuse Chief's.
    const owner = chiefAsk(chiefHome(t), 't1', 1, fields);
    assert.doesNotThrow(() => relay({ home: owner.home, askId: owner.id, record: { format: 1, askId: owner.id, by: 'panel', ...body }, caller: 't9' }),
      `the panel answers ${name}`);
    const at = chiefAsk(chiefHome(t), 't1', 1, fields);
    refusesUnwritten(at, anyRefusal ? refusedAtAll(at) : new RegExp(`^t1/${at.id}: ${CLASS_A}`),
      () => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, body) }), name);
    if (!hooked) continue;

    const hook = chiefHookHome(t);
    const seams = {};
    if (coordinator) {
      const root = coordinatorRoot(hook);
      mkdirSync(join(root, '.agents'), { recursive: true });
      writeFileSync(join(root, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, herdr: true }));
      const reply = (value) => ({ code: 0, stdout: JSON.stringify(value), stderr: '' });
      Object.assign(seams, {
        env: { FABRAIK_COORDINATED_COORDINATOR: '1', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hook.home },
        git: (args) => {
          if (args.join(' ') === 'rev-parse --path-format=absolute --git-common-dir') return `${join(root, '.git')}\n`;
          throw new Error(`unexpected git ${args.join(' ')}`);
        },
        herdrApp: async () => reply({ spaces: [{ id: 'spproject1', name: 'project', folder: root, machine: null,
          tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't1' }] }] }] }),
        hc: async (args) => reply({ address: args[1], state: 'live', pid: 2401, created_ms: 1_794_999_999_000, argv: ['claude'],
          foreground: { name: 'claude', pid: 2401 }, status: { app: 'claude-code', kind: 'question', msg: 'answer: a menu', state: 'blocked' }, cwd: root }),
      });
    }
    if (unread) Object.assign(seams, { git: () => { throw new Error('the job folder is no git checkout'); } });
    const held = await hookOnChief(hook, { ...call, ...(coordinator && { cwd: coordinatorRoot(hook) }) },
      (ask) => ({ record: chiefRecord(ask.id, body), line: { card: '857' } }), seams);
    assert.deepEqual({ result: held.result, taken: held.taken, setAside: typeof held.setAside }, { result: undefined, taken: false, setAside: 'string' },
      `the hook sets Chief's answer to ${name} aside and the ask waits`);
  }
});

// new behaviour
test('a Chief answer without a rationale, or whose decision record with option descriptions would pass the audit line limit, is refused and the ask stays with the owner', async (t) => {
  const pass = choose(EXTRA_PASS, 'Run one more pass');
  // A `B extra pass` menu whose two option descriptions together pass the 2 KiB audit line limit.
  const long = 'The job keeps its current plan and its focused tests. '.repeat(22);
  const wordy = { ...EXTRA_PASS, options: EXTRA_PASS.options.map(({ label }) => ({ label, description: long })) };
  assert.ok(2 * long.length > 2048 && long.length < 2048, 'each description is under 2 KiB and the two together are over it');
  const BAD_RATIONALE = "Chief's rationale must be 1 to 300 printable characters with no credential";
  /** @type {Record<string, { questions?: object[], body: object, why: string }>} */
  const refused = {
    'no rationale': { body: { ...pass, rationale: undefined }, why: "Chief's answer gives no rationale" },
    'an empty rationale': { body: { ...pass, rationale: '' }, why: BAD_RATIONALE },
    'a rationale of 301 characters': { body: { ...pass, rationale: 'r'.repeat(301) }, why: BAD_RATIONALE },
    'a rationale holding a credential': { body: { ...pass, rationale: 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789' }, why: BAD_RATIONALE },
    'a rationale holding a control character': { body: { ...pass, rationale: 'Settled by the plan.\u001b[2J' }, why: BAD_RATIONALE },
    'option descriptions past the audit line limit': { questions: [wordy], body: choose(wordy, 'Run one more pass'),
      why: 'its decision record is over 2048 bytes' },
  };
  const expected = Object.fromEntries(Object.keys(refused).map((name) => [name, 'refused for its own reason, nothing written']));
  // What the relay did with each answer, read in full before any assertion so every case shows.
  const outcomes = {};
  const asks = {};
  for (const [name, { questions = [EXTRA_PASS], body, why }] of Object.entries(refused)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions });
    const audit = chiefAuditText(at.state);
    let message = 'relayed';
    try {
      relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, body) });
    } catch (error) {
      message = /** @type {Error} */ (error).message;
    }
    const written = existsSync(join(at.folder, 'answer.json')) || chiefAuditText(at.state) !== audit;
    outcomes[name] = message.startsWith(`t1/${at.id}: `) && message.includes(why) && !written ? expected[name]
      : `${message}${written ? '; an answer or an audit line was written' : ''}`;
    asks[name] = at;
  }
  assert.deepEqual(outcomes, expected, 'the relay refuses each answer with its own reason');
  for (const [name, at] of Object.entries(asks)) {
    const ownerRecord = { format: 1, askId: at.id, by: 'panel', ...choose(EXTRA_PASS, 'Park the card') };
    assert.doesNotThrow(() => relay({ home: at.home, askId: at.id, record: ownerRecord, caller: 't9' }), `${name}: the owner still answers the ask`);
    assert.deepEqual(JSON.parse(readFileSync(join(at.folder, 'answer.json'), 'utf8')), ownerRecord, `${name}: the owner's answer is the one published`);
  }

  // A rationale of 300 printable characters is relayed.
  relaysChief(chiefAsk(chiefHome(t), 't1', 1), { ...pass, rationale: 'The approved plan settles this. '.repeat(10).slice(0, 300) });

  // The hook sets aside the same answers, published as the relay would have, each with its own reason; the ask waits and the
  // audit holds only the window's opening and the published line.
  const held = {};
  for (const [name, { questions = [EXTRA_PASS], body, why }] of Object.entries(refused)) {
    const hook = chiefHookHome(t);
    const { result, taken, setAside } = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions } },
      (ask) => ({ record: chiefRecord(ask.id, body) }));
    const events = chiefAudit(hook.state).map(({ event }) => event).join(', ');
    held[name] = result === undefined && !taken && typeof setAside === 'string' && setAside.includes(why) && events === 'opened, answered'
      ? expected[name] : `result ${JSON.stringify(result)}, taken ${taken}, set aside: ${setAside}, audit: ${events}`;
  }
  assert.deepEqual(held, expected, 'the hook sets aside each answer with its own reason');
});

// new behaviour
test('the delegation audit reads legacy checkpoint lines for the digest and the extra pass', async (t) => {
  // The digest prints a legacy `{ checkpoint, label }` line and a decision-record line as one entry each, the second with every
  // tab's header, options and choice; the first says the audit kept no options or rationale for it.
  const { home, state } = releasedHome(t, [A]);
  const W = 'e7'.repeat(16);
  const at = Date.UTC(2026, 11, 15, 22, 0, 0);
  const iso = (ms) => new Date(ms).toISOString();
  const testList = chiefQuestion('B test list', ['Keep both', 'Drop the slow one']);
  appendChiefAudit(state, { event: 'opened', window: W, chief: CHIEF, openedAt: at, until: at + HOUR_MS });
  // Ask `n` with `questions`, Chief's answer `body` and its take, audited with the line fields `fields(record)` give.
  const answered = (n, questions, body, fields) => {
    const id = askIdOf(n);
    const record = chiefRecord(id, body, W);
    const bytes = `${JSON.stringify(record)}\n`;
    writeAsk(home, 't1', n, { fields: { questions }, files: { answer: bytes, taken: TAKEN } });
    appendChiefAudit(state, { event: 'answered', window: W, at: at + n * 60_000, askId: id, terminal: 't1', repository: A, worktree: '/jobs/job-857',
      card: '857', ...fields(record), answer: sha256(bytes) });
  };
  answered(1, [SIMPLIFY], { ...choose(SIMPLIFY, 'Remove as proposed'), rationale: undefined }, () => ({ checkpoint: 'B simplify', label: 'Remove as proposed' }));
  answered(2, [PLAN, testList], chooseEach([[PLAN, 'Option A'], [testList, 'Keep both']]),
    (record) => ({ decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions: [PLAN, testList] }, record), rationale: record.rationale }));
  const digest = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', W, '--home', home], { encoding: 'utf8' });
  assert.deepEqual({ status: digest.status, stdout: digest.stdout, stderr: digest.stderr }, { status: 0, stderr: '', stdout: ledger(
    `Chief delegation window ${W} from ${iso(at)} to ${iso(at + HOUR_MS)}: 2 recorded answer attempts`,
    legacyEntry(1, iso(at + 60_000), 'B simplify', 'Remove as proposed', 'taken, delivery unconfirmed'),
    ledgerEntry({ k: 2, at: iso(at + 120_000), tabs: [
      { checkpoint: '"B plan"', options: ['"Option A": "The job goes with Option A"', '"Option B": "The job goes with Option B"'], choice: '"Option A"' },
      { checkpoint: '"B test list"', options: ['"Keep both": "The job goes with Keep both"', '"Drop the slow one": "The job goes with Drop the slow one"'],
        choice: '"Keep both"' },
    ], rationale: '"The approved plan already settles this choice."', delivery: 'taken, delivery unconfirmed', change: NO_ORIGIN }),
  ) });

  // Each legacy `B extra pass` line spends one of the job's two answers at the relay and the hook; a legacy ordinary line does not.
  const legacy = (checkpoint, label, job = { repository: A, worktree: '/jobs/job-857', card: '857' }) => ({ event: 'answered', window: CHIEF_WINDOW,
    at: Date.now(), askId: 'e'.repeat(32), terminal: 't2', ...job, checkpoint, label, answer: '0'.repeat(64) });
  const spent = chiefAsk(chiefHome(t), 't1', 1);
  appendChiefAudit(spent.state, legacy('B extra pass', 'Run one more pass'));
  appendChiefAudit(spent.state, { ...legacy('B extra pass', 'Run one more pass'), askId: 'f'.repeat(32) });
  refusesUnwritten(spent, EXTRA_PASS_SPENT, () => relay({ home: spent.home, askId: spent.id, record: chiefRecord(spent.id, choose(EXTRA_PASS, 'Run one more pass')) }),
    'two legacy extra pass lines');
  const ordinary = chiefAsk(chiefHome(t), 't1', 1);
  appendChiefAudit(ordinary.state, legacy('B simplify', 'Remove as proposed'));
  relaysChief(ordinary, choose(EXTRA_PASS, 'Run one more pass'));

  const hook = chiefHookHome(t);
  const held = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [EXTRA_PASS] } }, (ask) => {
    for (const askId of ['e'.repeat(32), 'f'.repeat(32)]) {
      appendChiefAudit(hook.state, { ...legacy('B extra pass', 'Run one more pass', { repository: ask.repository, worktree: ask.worktree, card: ask.card }), askId, at: ask.askedAt });
    }
    return { record: chiefRecord(ask.id, choose(EXTRA_PASS, 'Run one more pass')) };
  });
  assert.deepEqual({ result: held.result, taken: held.taken, setAside: held.setAside }, { result: undefined, taken: false, setAside: EXTRA_PASS_SPENT },
    "the hook reads the legacy extra pass lines and sets the job's third extra pass aside");
});

// new behaviour
test("ANTI-REGRESSION: answer-menu takes a Chief answer only from inside the open window's own Chief process and never relays an owner or Coordinator answer from it", (t) => {
  relaysChief(chiefAsk(chiefHome(t), 't1', 1), choose(EXTRA_PASS, 'Run one more pass'));
  const owner = chiefAsk(chiefHome(t), 't1', 1);
  const ownerRecord = { format: 1, askId: owner.id, by: 'panel', ...choose(EXTRA_PASS, 'Park the card') };
  assert.doesNotThrow(() => relay({ home: owner.home, askId: owner.id, record: ownerRecord, caller: 't9' }), "the owner's panel answer is relayed from t9");
  assert.deepEqual(JSON.parse(readFileSync(join(owner.folder, 'answer.json'), 'utf8')), ownerRecord);

  const now = Date.now();
  const pick = (id) => chiefRecord(id, choose(EXTRA_PASS, 'Run one more pass'));
  const refused = {
    'no window': { window: null },
    'a closed window': { window: { state: 'off', closedAt: now - 1000 } },
    'an expired window': { window: { openedAt: now - 9 * HOUR_MS, until: now - HOUR_MS } },
    'a window id that does not match': { record: (id) => chiefRecord(id, choose(EXTRA_PASS, 'Run one more pass'), 'd5'.repeat(16)) },
    'caller unset': { relay: { caller: null }, why: CALLER_NOT_CHIEF },
    'caller t9': { relay: { caller: 't9' }, why: CALLER_NOT_CHIEF },
    't3 not live': { relay: { chiefTerminal: { ...CHIEF_HC, state: 'exited' } }, why: CHIEF_TERMINAL_CHANGED },
    'a changed created_ms': { relay: { chiefTerminal: { ...CHIEF_HC, created_ms: CHIEF_HC.created_ms + 1 } }, why: CHIEF_TERMINAL_CHANGED },
    'a new runtime in the same terminal': { relay: { tree: { ...CHIEF_TREE, [CHIEF.pid]: { ...CHIEF_TREE[CHIEF.pid], start: '778' } } }, why: CHIEF_PROCESS_GONE },
    "a caller outside Chief's process": { relay: { tree: { ...CHIEF_TREE, [process.pid]: { ppid: 1, start: '900' } } }, why: CHIEF_PROCESS_GONE },
    'a panel answer from t3': { record: (id) => ({ format: 1, askId: id, by: 'panel', ...choose(EXTRA_PASS, 'Run one more pass') }) },
    'a Coordinator answer from t3': { record: (id) => ({ format: 1, askId: id, by: 'coordinator', ...choose(EXTRA_PASS, 'Run one more pass') }) },
  };
  const environment = process.env.HC_TERMINAL_ID;
  delete process.env.HC_TERMINAL_ID;
  try {
    for (const [name, { window = {}, record = pick, relay: overrides = {}, why }] of Object.entries(refused)) {
      const at = chiefAsk(chiefHome(t, window), 't1', 1);
      refusesUnwritten(at, why ?? refusedAtAll(at), () => relay({ home: at.home, askId: at.id, record: record(at.id), ...overrides }), name);
    }
  } finally {
    if (environment !== undefined) process.env.HC_TERMINAL_ID = environment;
  }
});

// new behaviour
test('ANTI-REGRESSION: a Chief answer is audited before it is published and a job gets at most two extra-round answers', (t) => {
  const W1 = join('/', 'jobs', 'one', 'job-5');
  const W2 = join('/', 'jobs', 'two', 'job-5');
  const job = { card: '5', worktree: W1 };
  const home = chiefHome(t);
  const first = chiefAsk(home, 't1', 1, job);
  relaysChief(first, choose(EXTRA_PASS, 'Run one more pass'));
  const [line] = chiefAudit(home.state).filter(({ event }) => event === 'answered');
  assert.match(line.window, /^[0-9a-f]{32}$/);
  assert.match(line.askId, /^[0-9a-f]{32}$/);
  assert.equal(line.answer, sha256(readFileSync(join(first.folder, 'answer.json'))), 'the audit holds the hash of answer.json');

  relaysChief(chiefAsk(home, 't2', 2, job), choose(EXTRA_PASS, 'Run one more pass'));
  const third = chiefAsk(home, 't3', 3, job);
  refusesUnwritten(third, EXTRA_PASS_SPENT, () => relay({ home: home.home, terminal: 't3', askId: third.id, record: chiefRecord(third.id, choose(EXTRA_PASS, 'Run one more pass')) }));
  appendChiefAudit(home.state, { event: 'withdrawn', window: CHIEF_WINDOW, askId: first.id, at: Date.now() });
  relaysChief(chiefAsk(home, 't4', 4, job), choose(EXTRA_PASS, 'Run one more pass'));
  relaysChief(chiefAsk(home, 't5', 5, { ...job, worktree: W2 }), choose(EXTRA_PASS, 'Run one more pass'));
  relaysChief(chiefAsk(home, 't6', 6, { ...job, questions: [PLAN] }), choose(PLAN, 'Option A'));

  // An audit the relay cannot read refuses an extra pass, which needs the audit for its cap; the bad line is another job's.
  const badAudits = {
    'an answered line whose answer is 32 hex': (state) => appendChiefAudit(state, { event: 'answered', window: CHIEF_WINDOW, at: Date.now(),
      askId: 'e'.repeat(32), terminal: 't2', repository: A, worktree: W1, card: '6', checkpoint: 'B extra pass', label: 'Run one more pass', answer: '0'.repeat(32) }),
    'a bare answered line': (state) => appendFileSync(chiefAuditFile(state), '{"format":1,"event":"answered"}\n'),
    'an oversized audit': (state) => appendFileSync(chiefAuditFile(state), `${' '.repeat(4 * 1024 * 1024)}\n`),
  };
  for (const [name, spoil] of Object.entries(badAudits)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, job);
    spoil(at.state);
    refusesUnwritten(at, refusedAtAll(at), () => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, choose(EXTRA_PASS, 'Run one more pass')) }), name);
  }

  // The audit swapped for a link to another file between its check and its open takes no line, and no answer is published.
  const swaps = { 'a hard link': linkSync, 'a symlink': symlinkSync };
  for (const [name, swap] of Object.entries(swaps)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
    const unrelated = join(at.home, 'unrelated.txt');
    writeFileSync(unrelated, 'unrelated bytes\n');
    try {
      swap(unrelated, join(at.home, 'probe.txt'));
      rmSync(join(at.home, 'probe.txt'));
    } catch (error) {
      // Windows without Developer Mode or administrator rights refuses an unprivileged symlink with EPERM.
      if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      t.diagnostic(`${name} cannot be made here, so the audit is not swapped for one`);
      continue;
    }
    let swapped = false;
    const beforeAppend = () => {
      rmSync(chiefAuditFile(at.state));
      swap(unrelated, chiefAuditFile(at.state));
      swapped = true;
    };
    assert.throws(() => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, choose(PLAN, 'Option A')), seams: { beforeAppend } }),
      { message: refusedAtAll(at) }, name);
    assert.ok(swapped, `the relay swapped the audit for ${name} before its append`);
    assert.equal(readFileSync(unrelated, 'utf8'), 'unrelated bytes\n', `${name}: the other file keeps its bytes`);
    assert.ok(!existsSync(join(at.folder, 'answer.json')), `${name}: no answer is published`);
  }

  // An answer already there is refused before anything is audited.
  const answered = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  const ownerBytes = `${JSON.stringify({ format: 1, askId: answered.id, by: 'panel', ...choose(PLAN, 'Option A') })}\n`;
  writeFileSync(join(answered.folder, 'answer.json'), ownerBytes);
  const answeredAudit = chiefAuditText(answered.state);
  assert.throws(() => relay({ home: answered.home, askId: answered.id, record: chiefRecord(answered.id, choose(PLAN, 'Option B')) }),
    { message: new RegExp(`^t1/${answered.id}: it is already answered`) });
  assert.equal(readFileSync(join(answered.folder, 'answer.json'), 'utf8'), ownerBytes);
  assert.equal(chiefAuditText(answered.state), answeredAudit, 'the refused answer is not audited');

  // An answer published between the audit line and the link withdraws the audited answer and keeps the one there.
  const lost = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  const before = chiefAudit(lost.state).length;
  let landed = false;
  const beforeLink = () => {
    writeFileSync(join(lost.folder, 'answer.json'), ownerBytes.replace(answered.id, lost.id));
    landed = true;
  };
  const lostRecord = chiefRecord(lost.id, choose(PLAN, 'Option B'));
  assert.throws(() => relay({ home: lost.home, askId: lost.id, record: lostRecord, seams: { beforeLink } }), { message: `t1/${lost.id}: it is already answered` });
  assert.ok(landed, 'the relay reached its link');
  assert.equal(readFileSync(join(lost.folder, 'answer.json'), 'utf8'), ownerBytes.replace(answered.id, lost.id), 'the answer already there stays');
  const lostLines = chiefAudit(lost.state).slice(before);
  assert.deepEqual(lostLines.map(({ event, window, askId }) => ({ event, window, askId })),
    [{ event: 'answered', window: CHIEF_WINDOW, askId: lost.id }, { event: 'withdrawn', window: CHIEF_WINDOW, askId: lost.id }]);
  assert.equal(lostLines[0].answer, sha256(`${JSON.stringify(lostRecord)}\n`));
  assert.deepEqual(Object.keys(lostLines[1]).sort(), ['askId', 'at', 'event', 'format', 'window']);
});

// Expectations from card #464's criterion 5, its owner decisions and its plan's Lifecycle and cap list: one attempt per ask per
// window, and at most 10 ordinary decisions per job, keyed by its main checkout and card, in a window, counted per question
// on its unwithdrawn `answered` lines, legacy or not, an uncertain delivery counted and an extra pass of either shape left out.
// new behaviour
test("ANTI-REGRESSION: Chief's ordinary decisions are capped at 10 per job per window at forwarding and relay, counted per question by repository and card, one attempt per ask, a withdrawal excluded, an uncertain delivery counted, extra passes of both shapes left out, and a new window starting at zero", (t) => {
  const testList = chiefQuestion('B test list', ['Keep both', 'Drop the slow one']);
  const docAlign = chiefQuestion('B doc align', ['Match the code', 'Match the plan']);
  const OTHER_WINDOW = 'e7'.repeat(16);
  // The job's checkout by two spellings, its folder and a link to it, from which git names one main checkout.
  const root = realpathSync(temporaryFolder(t, 'herdr-chief-cap-'));
  const worktree = repositoryWithJobs(join(root, 'main'), ['857'])['857'];
  const link = join(root, 'link-857');
  symlinkSync(worktree, link, 'junction');
  const mainCheckout = (cwd) => dirname(approvalGit(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const job = { repository: mainCheckout(worktree), card: '857' };
  assert.equal(mainCheckout(link), job.repository, "git names the job's main checkout alike from its link");
  const legacy = (checkpoint, label) => ({ decisions: undefined, rationale: undefined, checkpoint, label });
  const firstOptions = (questions) => chooseEach(questions.map((q) => [q, q.options[0].label]));

  let earlierAsks = 0;
  // Appends to the audit in `state` the `answered` line of Chief's pick of each tab's first option for an earlier ask of
  // `questions` from the job's checkout, as the relay writes it, and its withdrawal where `withdrawn`; `fields` override the
  // line. Resolves to the answer's bytes.
  /** @type {(state: string, questions: object[], options?: { window?: string, withdrawn?: boolean, askId?: string, [field: string]: unknown }) => string} */
  const earlier = (state, questions, { window = CHIEF_WINDOW, withdrawn = false, askId = '', ...fields } = {}) => {
    earlierAsks += 1;
    const id = askId || earlierAsks.toString(16).padStart(2, '0').repeat(16);
    const record = chiefRecord(id, firstOptions(questions), window);
    const bytes = `${JSON.stringify(record)}\n`;
    appendChiefAudit(state, { event: 'answered', window, at: Date.now(), askId: id, terminal: 't2', worktree, ...job,
      decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions }, record), rationale: record.rationale, answer: sha256(bytes), ...fields });
    if (withdrawn) appendChiefAudit(state, { event: 'withdrawn', window, askId: id, at: Date.now() });
    return bytes;
  };
  // Ask `n` of `terminal` in the home `at`, of `questions`, asked through the link.
  const asked = (at, terminal, n, questions) => chiefAsk(at, terminal, n, { questions, worktree: link, ...job });
  // What the relay did with Chief's pick of each tab's first option for the ask `at`.
  const attempt = (at) => {
    const audit = chiefAuditText(at.state);
    const { questions } = JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8'));
    let refused;
    try {
      relay({ home: at.home, terminal: at.terminal, askId: at.id, record: chiefRecord(at.id, firstOptions(questions)) });
    } catch (error) {
      refused = /** @type {Error} */ (error).message;
    }
    const written = existsSync(join(at.folder, 'answer.json')) || chiefAuditText(at.state) !== audit;
    if (refused === undefined) return 'relayed';
    return refused.startsWith(`${at.terminal}/${at.id}: `) && !written ? 'refused, nothing written' : `${refused}; written: ${written}`;
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  const refusedAsks = [];

  // Nine of the job's decisions in the window count: a legacy line, three tabs asked through the link, two tabs whose
  // delivery is unconfirmed and three single tabs. The rest count none: a withdrawn answer, an extra pass of each shape,
  // and answers for another card, another main checkout or in another window.
  const capped = chiefHome(t);
  earlier(capped.state, [SIMPLIFY], legacy('B simplify', 'Remove as proposed'));
  earlier(capped.state, [PLAN, testList, docAlign], { worktree: link });
  const unconfirmed = earlier(capped.state, [PLAN, testList], { askId: askIdOf(1) });
  writeAsk(capped.home, 't2', 1, { fields: { questions: [PLAN, testList], worktree, ...job }, files: { answer: unconfirmed, taken: TAKEN } });
  for (let n = 0; n < 3; n += 1) earlier(capped.state, [PLAN]);
  earlier(capped.state, [PLAN, testList], { withdrawn: true });
  earlier(capped.state, [EXTRA_PASS], legacy('B extra pass', 'Run one more pass'));
  earlier(capped.state, [EXTRA_PASS]);
  earlier(capped.state, [PLAN, testList, docAlign], { card: '858' });
  earlier(capped.state, [PLAN, testList, docAlign], { repository: A });
  earlier(capped.state, [PLAN, testList, docAlign], { window: OTHER_WINDOW });
  const twoTabs = asked(capped, 't11', 11, [PLAN, testList]);
  outcomes['two tabs past the cap'] = attempt(twoTabs);
  outcomes['the tenth decision'] = attempt(asked(capped, 't12', 12, [PLAN]));
  const eleventh = asked(capped, 't13', 13, [PLAN]);
  outcomes['the eleventh decision'] = attempt(eleventh);
  refusedAsks.push(twoTabs, eleventh);

  // A second attempt on an ask in the same window is refused, whether the first was withdrawn or its delivery is uncertain.
  /** @type {Record<string, { window?: string, withdrawn?: boolean }>} */
  const firstAttempts = {
    'a second attempt after a withdrawn one': { withdrawn: true },
    'a second attempt after an uncertain one': {},
    'an attempt after one in another window': { window: OTHER_WINDOW },
  };
  for (const [name, first] of Object.entries(firstAttempts)) {
    const at = asked(chiefHome(t), 't1', 1, [PLAN]);
    earlier(at.state, [PLAN], { askId: at.id, terminal: at.terminal, worktree: link, ...first });
    outcomes[name] = attempt(at);
    if (first.window === undefined) refusedAsks.push(at);
  }

  // The job's ten decisions in an earlier window leave a new window's count at zero.
  const renewed = chiefHome(t);
  for (let n = 0; n < 10; n += 1) earlier(renewed.state, [PLAN], { window: OTHER_WINDOW });
  outcomes['three tabs in a new window'] = attempt(asked(renewed, 't1', 1, [PLAN, testList, docAlign]));

  // A first trim is one of the ten: a job at its cap with no earlier trim is refused it for the cap.
  /** @type {Record<string, string>} */
  const firstTrims = {};
  const trimmed = chiefHome(t);
  for (let n = 0; n < 10; n += 1) earlier(trimmed.state, [PLAN]);
  const trim = asked(trimmed, 't1', 1, [SIMPLIFY]);
  firstTrims.relay = relayedOrRefused(trim, chiefRecord(trim.id, firstOptions([SIMPLIFY])));
  // A recorded trim is one of the ten too: with nine plan decisions it leaves no room for another.
  const afterTrim = chiefHome(t);
  for (let n = 0; n < 9; n += 1) earlier(afterTrim.state, [PLAN]);
  earlier(afterTrim.state, [SIMPLIFY]);
  const planAfterTrim = asked(afterTrim, 't1', 1, [PLAN]);
  const afterTrimOutcome = relayedOrRefused(planAfterTrim, chiefRecord(planAfterTrim.id, firstOptions([PLAN])));

  // Forwarding keeps the same count.
  if (process.platform === 'linux') {
    const forwarding = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, forwarding.home);
    const until = new Date(Date.now() + 8 * HOUR_MS).toISOString();
    const open = () => {
      const opened = run('delegate', 'on', 't3', until);
      assert.equal(opened.status, 0, opened.stderr);
      return JSON.parse(opened.stdout).window;
    };
    const forwarded = (terminal) => {
      const checked = run('delegate', 'check', terminal);
      if (checked.status === 0) return 'forwarded';
      return checked.status === 1 && checked.stdout === '' && checked.stderr.startsWith('queue: ') ? 'refused' : `exit ${checked.status}: ${checked.stderr}`;
    };
    const window = open();
    for (let n = 0; n < 9; n += 1) earlier(forwarding.state, [PLAN], { window });
    writeAsk(forwarding.home, 't1', 21, { fields: { questions: [PLAN], worktree: link, ...job } });
    writeAsk(forwarding.home, 't2', 22, { fields: { questions: [PLAN, testList], worktree: link, ...job } });
    writeAsk(forwarding.home, 't4', 24, { fields: { questions: [PLAN], worktree: link, ...job, card: '858' } });
    outcomes['forwarding the tenth decision'] = forwarded('t1');
    outcomes['forwarding two tabs past the cap'] = forwarded('t2');
    earlier(forwarding.state, [PLAN], { window });
    outcomes['forwarding the eleventh decision'] = forwarded('t1');
    outcomes["forwarding another card's decision"] = forwarded('t4');
    const forwardedTrim = writeAsk(forwarding.home, 't5', 25, { fields: { questions: [SIMPLIFY], worktree: link, ...job } });
    firstTrims.forwarding = forwardedOrRefused(run('delegate', 'check', 't5'), forwardedTrim);
    assert.equal(run('delegate', 'off').status, 0, 'the window closes');
    open();
    outcomes['forwarding in a new window'] = forwarded('t1');
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }

  const REFUSED = 'refused, nothing written';
  assert.deepEqual(outcomes, {
    'two tabs past the cap': REFUSED,
    'the tenth decision': 'relayed',
    'the eleventh decision': REFUSED,
    'a second attempt after a withdrawn one': REFUSED,
    'a second attempt after an uncertain one': REFUSED,
    'an attempt after one in another window': 'relayed',
    'three tabs in a new window': 'relayed',
    ...(process.platform === 'linux' && {
      'forwarding the tenth decision': 'forwarded',
      'forwarding two tabs past the cap': 'refused',
      'forwarding the eleventh decision': 'refused',
      "forwarding another card's decision": 'forwarded',
      'forwarding in a new window': 'forwarded',
    }),
  }, 'Chief answers within the cap and once per ask in a window');

  // Each refused ask stays the owner's to answer.
  for (const at of refusedAsks) {
    const { questions } = JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8'));
    const ownerRecord = { format: 1, askId: at.id, by: 'panel', ...firstOptions(questions) };
    assert.doesNotThrow(() => relay({ home: at.home, terminal: at.terminal, askId: at.id, record: ownerRecord, caller: 't9' }),
      `the owner answers ${at.terminal}/${at.id}`);
    assert.deepEqual(JSON.parse(readFileSync(join(at.folder, 'answer.json'), 'utf8')), ownerRecord);
  }

  const PAST_CAP = 'refused: it would take its job past 10 Chief decisions in this window';
  assert.deepEqual(firstTrims, { relay: PAST_CAP, ...(process.platform === 'linux' && { forwarding: PAST_CAP }) },
    'a trim counts as one of the ten decisions');
  assert.equal(afterTrimOutcome, PAST_CAP, 'a recorded trim counts as one of the ten decisions');
});

// Expectations from card #464's first repair plan, R1 to R7, which come from its criteria and its first review's findings:
// the option shape, the rationale, the approval line, the audit schema, the opening line, the lock and the digest's quoting.

// What `delegate check` did for `terminal`: `forwarded` where it printed the ask `askId`, `refused: <why>` where it failed
// and printed nothing, or what it printed.
const forwardedOrRefused = (checked, askId) => {
  if (checked.status === 0 && checked.stderr === '' && JSON.parse(checked.stdout).askId === askId) return 'forwarded';
  if (checked.status === 1 && checked.stdout === '' && checked.stderr.startsWith('queue: ')) return `refused: ${checked.stderr.slice('queue: '.length).trimEnd()}`;
  return `exit ${checked.status}: ${checked.stdout}${checked.stderr}`;
};
// What the relay did with Chief's answer `record` to the ask `at`: `relayed` where it published it and audited it,
// `refused: <why>` where it threw and wrote no answer and no audit line, or what it wrote or left out.
const relayedOrRefused = (at, record) => {
  const audit = chiefAuditText(at.state);
  let refusal;
  try {
    relay({ home: at.home, terminal: at.terminal, askId: at.id, record });
  } catch (error) {
    refusal = `refused: ${/** @type {Error} */ (error).message.replace(`${at.terminal}/${at.id}: `, '')}`;
  }
  const answered = existsSync(join(at.folder, 'answer.json'));
  const audited = chiefAuditText(at.state) !== audit;
  if (refusal !== undefined) return answered || audited ? `${refusal}; an answer or an audit line was written` : refusal;
  if (!answered) return audited ? 'audited, but no answer was written' : 'no answer and no audit line was written';
  return audited ? 'relayed' : 'answered, but no audit line was written';
};
// What the job's hook did with Chief's answer, as hookOnChief resolves it: `taken` where it took `expected`, `refused: <why>`
// where it set the answer aside and the ask waits, or what it did.
const takenOrRefused = ({ result, taken, setAside }, expected) => {
  if (taken && isDeepStrictEqual(result, expected)) return 'taken';
  if (result === undefined && !taken && typeof setAside === 'string') return `refused: ${setAside}`;
  return `result ${JSON.stringify(result)}, taken ${taken}, set aside: ${setAside}`;
};

// Expectations from card #636's acceptance criteria 1, 2 and 4 and its plan's decisions 1 to 4: Chief answers the `B simplify`
// trim once for a job, its main checkout and card, in all windows together, whichever choice it picks; a withdrawn answer
// does not spend it, an extra pass and a trim never spend each other, and the morning ledger records it.
// new behaviour
test('ANTI-REGRESSION: Chief answers the exact Repair-stop trim once per job at forwarding, relay and hook, and the ledger records it', async (t) => {
  const TRIM_SPENT = "the job's one Chief trim is spent";
  const OTHER_WINDOW = 'e7'.repeat(16);
  const decided = (q, label) => chiefDecisions({ toolName: 'AskUserQuestion', questions: [q] }, choose(q, label));
  // Each case: the question asked, Chief's pick, what the one earlier answer changes from a trim of the same job in the open
  // window, whether that answer was withdrawn, and whether it leaves the trim spent. `forwarded` marks the cases also run at
  // forwarding, which starts one command each; the relay and the hook run every case.
  /** @type {Record<string, { question?: ReturnType<typeof chiefQuestion>, label?: string, earlier?: (ask: { id: string }) => object, withdrawn?: boolean, spent?: boolean, forwarded?: boolean }>} */
  const cases = {
    'a first trim that removes': { forwarded: true },
    'a first trim that parks': { label: 'Park the card' },
    'a trim after a spent extra pass': { earlier: () => ({ decisions: decided(EXTRA_PASS, 'Run one more pass') }) },
    'an extra pass after a spent trim': { question: EXTRA_PASS, label: 'Run one more pass', earlier: () => ({}), forwarded: true },
    'a trim after one through another spelling of the worktree': { earlier: () => ({ worktree: '/jobs/link-857' }), spent: true, forwarded: true },
    'a trim after one that parked the card': { earlier: () => ({ decisions: decided(SIMPLIFY, 'Park the card') }), spent: true },
    'a trim after a legacy trim line': { earlier: () => ({ decisions: undefined, rationale: undefined, checkpoint: 'B simplify', label: 'Remove as proposed' }),
      spent: true },
    'a trim after an answer to the same ask in an earlier window': { earlier: (ask) => ({ askId: ask.id, window: OTHER_WINDOW }), spent: true },
    'a trim after a withdrawn one': { earlier: () => ({}), withdrawn: true },
    'a trim after one of another card': { earlier: () => ({ card: '999' }) },
    'a trim after one of another repository': { earlier: () => ({ repository: join('/', 'repos', 'other') }) },
  };
  // Appends to the audit in `state` the earlier answer of case `n` for the job of `ask`, in the open `window`.
  const seed = (state, ask, n, window, /** @type {{ earlier?: (ask: { id: string }) => object, withdrawn?: boolean }} */ { earlier, withdrawn }) => {
    if (earlier === undefined) return;
    const askId = (0xa0 + n).toString(16).repeat(16);
    appendChiefAudit(state, { event: 'answered', window, at: ask.askedAt, askId, terminal: 't2', repository: ask.repository, worktree: ask.worktree,
      card: ask.card, decisions: decided(SIMPLIFY, 'Remove as proposed'), rationale: CHIEF_RATIONALE, answer: '0'.repeat(64), ...earlier(ask) });
    if (withdrawn) appendChiefAudit(state, { event: 'withdrawn', window, askId, at: ask.askedAt });
  };
  const askOf = (at) => JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8'));
  /** @type {Record<string, unknown>} */
  const outcomes = {};
  /** @type {Record<string, unknown>} */
  const expected = {};
  const expect = (key, taken, spent) => { expected[key] = spent ? `refused: ${TRIM_SPENT}` : taken; };

  for (const [n, [name, entry]] of Object.entries(cases).entries()) {
    const { question = SIMPLIFY, label = 'Remove as proposed', spent } = entry;
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [question] });
    seed(at.state, askOf(at), n, CHIEF_WINDOW, entry);
    outcomes[`relay: ${name}`] = relayedOrRefused(at, chiefRecord(at.id, choose(question, label)));
    expect(`relay: ${name}`, 'relayed', spent);

    const hook = chiefHookHome(t);
    outcomes[`hook: ${name}`] = takenOrRefused(await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [question] } }, (ask) => {
      seed(hook.state, ask, n, CHIEF_WINDOW, entry);
      return { record: chiefRecord(ask.id, choose(question, label)) };
    }), chiefAllow(question, label));
    expect(`hook: ${name}`, 'taken', spent);
  }

  if (process.platform === 'linux') {
    // One opened home serves every case, each on its own card and terminal.
    const { home, state } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    const { window } = JSON.parse(opened.stdout);
    for (const [n, [name, entry]] of Object.entries(cases).entries()) {
      const { question = SIMPLIFY, spent, forwarded } = entry;
      if (!forwarded) continue;
      const at = chiefAsk({ home, state }, `t${10 + n}`, n + 1, { questions: [question], card: String(900 + n) });
      seed(state, askOf(at), n, window, entry);
      outcomes[`forwarding: ${name}`] = forwardedOrRefused(run('delegate', 'check', at.terminal), at.id);
      expect(`forwarding: ${name}`, 'forwarded', spent);
    }
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }

  // The morning ledger records a delivered trim with its choices, Chief's pick and rationale.
  const trim = chiefAsk(chiefHome(t), 't1', 1, { questions: [SIMPLIFY] });
  outcomes['ledger relay'] = relayedOrRefused(trim, chiefRecord(trim.id, choose(SIMPLIFY, 'Remove as proposed')));
  expected['ledger relay'] = 'relayed';
  writeFileSync(join(trim.folder, 'taken.json'), `${JSON.stringify(TAKEN)}\n`);
  writeFileSync(join(trim.folder, 'end.json'), `${JSON.stringify(DELIVERED)}\n`);
  const digest = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', CHIEF_WINDOW, '--home', trim.home], { encoding: 'utf8' });
  outcomes.ledger = { status: digest.status, stdout: digest.stdout, stderr: digest.stderr };
  const [opening, answered] = chiefAudit(trim.state);
  const iso = (ms) => new Date(ms).toISOString();
  expected.ledger = { status: 0, stderr: '', stdout: ledger(
    `Chief delegation window ${CHIEF_WINDOW} from ${iso(opening.openedAt)} to ${iso(opening.until)}: 1 recorded answer attempt`,
    ledgerEntry({ k: 1, at: iso(answered?.at ?? 0), tabs: [{ checkpoint: '"B simplify"', options: [
      '"Remove as proposed": "The job goes with Remove as proposed"', '"Park the card": "The job goes with Park the card"',
    ], choice: '"Remove as proposed"' }], rationale: '"The approved plan already settles this choice."', delivery: 'delivered', change: NO_ORIGIN }),
  ) };

  assert.deepEqual(outcomes, expected, 'Chief answers one trim for a job');
});

// new behaviour
test('ANTI-REGRESSION: an ask whose option description is not a string or whose choices repeat a label stays waiting for the owner at forwarding, relay and hook', async (t) => {
  const NOT_DISTINCT = "Chief answers only a Class-B checkpoint, and a tab's choices are not distinct labels with text descriptions";
  /** @type {Record<string, [{ question: string, header: string, multiSelect: boolean, options: { label: string, description: string | null }[] }, string]>} */
  const cases = {
    'a description of null': [{ ...PLAN, options: [{ label: 'Option A', description: null }, PLAN.options[1]] }, 'Option B'],
    'a repeated label': [{ ...PLAN, options: [{ label: 'Keep it', description: 'Keep it as planned' },
      { label: 'Keep it', description: 'Keep it and add a focused test' }] }, 'Keep it'],
  };
  const refused = Object.fromEntries(Object.keys(cases).map((name) => [name, `refused: ${NOT_DISTINCT}`]));
  /** @type {Record<string, string>} */
  const forwarding = {};
  /** @type {Record<string, string>} */
  const relayed = {};
  /** @type {Record<string, string>} */
  const hooked = {};

  if (process.platform === 'linux') {
    const { home, state } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    assert.equal(run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString()).status, 0, 'the window opens');
    for (const [index, [name, [question]]] of Object.entries(cases).entries()) {
      const terminalName = `t${10 + index}`;
      const id = writeAsk(home, terminalName, 1, { fields: { questions: [question] } });
      const audit = chiefAuditText(state);
      const outcome = forwardedOrRefused(run('delegate', 'check', terminalName), id);
      forwarding[name] = chiefAuditText(state) === audit ? outcome : `${outcome}; an audit line was written`;
    }
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }
  for (const [name, [question, label]] of Object.entries(cases)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [question] });
    relayed[name] = relayedOrRefused(at, chiefRecord(at.id, chooseEach([[question, label]])));
    hooked[name] = takenOrRefused(await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions: [question] } },
      (ask) => ({ record: chiefRecord(ask.id, chooseEach([[question, label]])) })), chiefAllowEach([[question, label]]));
  }
  assert.deepEqual({ forwarding, relay: relayed, hook: hooked }, { forwarding: process.platform === 'linux' ? refused : {}, relay: refused, hook: refused },
    'forwarding, the relay and the hook each keep the ask the owner\'s, naming why');
});

// new behaviour
test('a Chief rationale of only whitespace is refused at the relay and the hook and the ask stays with the owner', async (t) => {
  const BAD_RATIONALE = "Chief's rationale must be 1 to 300 printable characters with no credential";
  const cases = { 'one space': ' ', 'three spaces': '   ' };
  const pick = choose(PLAN, 'Option A');
  const refused = Object.fromEntries(Object.keys(cases).map((name) => [name, `refused: ${BAD_RATIONALE}`]));
  /** @type {Record<string, string>} */
  const relayed = {};
  /** @type {Record<string, string>} */
  const hooked = {};
  const asks = {};
  for (const [name, rationale] of Object.entries(cases)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
    relayed[name] = relayedOrRefused(at, chiefRecord(at.id, { ...pick, rationale }));
    asks[name] = at;
    hooked[name] = takenOrRefused(await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions: [PLAN] } },
      (ask) => ({ record: chiefRecord(ask.id, { ...pick, rationale }) })), chiefAllow(PLAN, 'Option A'));
  }
  assert.deepEqual({ relay: relayed, hook: hooked }, { relay: refused, hook: refused }, 'the relay and the hook refuse a blank rationale');
  for (const [name, at] of Object.entries(asks)) {
    const ownerRecord = { format: 1, askId: at.id, by: 'panel', ...choose(PLAN, 'Option B') };
    assert.doesNotThrow(() => relay({ home: at.home, askId: at.id, record: ownerRecord, caller: 't9' }), `${name}: the owner still answers the ask`);
    assert.deepEqual(JSON.parse(readFileSync(join(at.folder, 'answer.json'), 'utf8')), ownerRecord, `${name}: the owner's answer is the one published`);
  }
});

// new behaviour
test("a checkpoint question that only mentions Approval covers is Chief's to answer, and one ending on an approval line stays the owner's", async (t) => {
  const APPROVAL_OR_VERSION = 'Chief answers only a Class-B checkpoint, and it carries an approval line or a version';
  const labels = ['Match the code', 'Match the plan'];
  const mention = chiefQuestion('B doc align', labels, 'Should we update the Approval covers example?');
  const approval = chiefQuestion('B doc align', labels, `${mention.question} Approval covers card 7, https://github.com/o/r/pull/9, commit ${'a'.repeat(40)} and review ${'b'.repeat(64)}.`);
  const cases = { 'a mention of Approval covers': mention, 'a question ending on an approval line': approval };
  /** @type {Record<string, Record<string, string>>} */
  const outcomes = { forwarding: {}, relay: {}, hook: {} };

  if (process.platform === 'linux') {
    const { home } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    assert.equal(run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString()).status, 0, 'the window opens');
    for (const [index, [name, question]] of Object.entries(cases).entries()) {
      const terminalName = `t${10 + index}`;
      const id = writeAsk(home, terminalName, 1, { fields: { questions: [question] } });
      outcomes.forwarding[name] = forwardedOrRefused(run('delegate', 'check', terminalName), id);
    }
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }
  for (const [name, question] of Object.entries(cases)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [question] });
    outcomes.relay[name] = relayedOrRefused(at, chiefRecord(at.id, choose(question, 'Match the plan')));
    outcomes.hook[name] = takenOrRefused(await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions: [question] } },
      (ask) => ({ record: chiefRecord(ask.id, choose(question, 'Match the plan')) })), chiefAllow(question, 'Match the plan'));
  }
  const owners = `refused: ${APPROVAL_OR_VERSION}`;
  assert.deepEqual(outcomes, {
    forwarding: process.platform === 'linux' ? { 'a mention of Approval covers': 'forwarded', 'a question ending on an approval line': owners } : {},
    relay: { 'a mention of Approval covers': 'relayed', 'a question ending on an approval line': owners },
    hook: { 'a mention of Approval covers': 'taken', 'a question ending on an approval line': owners },
  }, 'only a question ending on an approval line stays the owner\'s');
});

// Expectations from card #811's acceptance criteria. A line that ends on an approval line keeps
// the ask the owner's, as L64 says.
// new behaviour
test("ANTI-REGRESSION: Chief answers an ordinary checkpoint whose question holds line feeds, and any other control character, a line feed outside the question, a credential, or a line that ends on an approval line keeps it the owner's at forwarding, relay and hook", async (t) => {
  const TEXT = 'refused: Chief answers only a Class-B checkpoint, and its text holds a credential or a control character';
  const APPROVAL_OR_VERSION = 'refused: Chief answers only a Class-B checkpoint, and it carries an approval line or a version';
  const covers = `Approval covers card 857, https://github.com/owner/repository/pull/9, commit ${'a'.repeat(40)} and review ${'b'.repeat(64)}.`;
  // The second line opens like an approval line and is prose, the nearest text the approval-line refusal lets through.
  const paragraphs = (q) => ({ ...q, question: `${q.header}\nApproval covers nothing beyond this card.\n\nWhich way does the job go?` });
  const planned = (question) => ({ ...PLAN, question });
  // Each case: its tabs, and why it is refused where it is. `forwarded` marks the cases also run at forwarding, which starts
  // one command each; the relay and the hook run every case, picking each tab's first choice. Where the last line is
  // an approval line, the relay refuses every pick but a decline before it reads the class, so that case offers `Park the card` first.
  /** @type {Record<string, { questions: ReturnType<typeof chiefQuestion>[], why?: string, forwarded?: boolean }>} */
  const cases = {
    'a B extra pass question of several paragraphs': { questions: [paragraphs(EXTRA_PASS)], forwarded: true },
    'a B simplify question of several paragraphs': { questions: [paragraphs(SIMPLIFY)] },
    'two listed tabs of several paragraphs': { questions: [paragraphs(PLAN), paragraphs(chiefQuestion('B test list', ['Keep both', 'Drop one']))] },
    'a carriage return in the question': { questions: [planned('One.\r\nTwo?')], why: TEXT },
    'a NUL in the question': { questions: [planned('One.\nTwo\u0000?')], why: TEXT },
    'an escape in the question': { questions: [planned('One.\nTwo?\u001b[2J')], why: TEXT },
    'a bidirectional override in the question': { questions: [planned('One.\n\u202eTwo?')], why: TEXT },
    'a line feed in a header': { questions: [{ ...planned(`One.\nTwo? ${covers}`), header: 'B plan\n' }], why: TEXT },
    'a line feed in a label': { questions: [{ ...PLAN, options: [{ ...PLAN.options[0], label: 'Option\nA' }, PLAN.options[1]] }], why: TEXT },
    'a line feed in a description': { questions: [{ ...PLAN, options: [{ label: 'Option A', description: 'One.\nTwo.' }, PLAN.options[1]] }], why: TEXT },
    'a credential split across two lines': { questions: [planned('One.\nAuthorization: Bearer\nsynthetic0123456789')], why: TEXT },
    'an approval line as the last line': { questions: [chiefQuestion('B plan', ['Park the card', 'Option B'], `One.\n${covers}`)], why: APPROVAL_OR_VERSION, forwarded: true },
    'an approval line ending the last line': { questions: [planned(`One.\nTwo? ${covers}`)], why: APPROVAL_OR_VERSION },
    'an approval line before another line': { questions: [planned(`One.\n${covers}\nTwo?`)], why: APPROVAL_OR_VERSION },
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  /** @type {Record<string, string>} */
  const expected = {};
  for (const [name, { questions, why }] of Object.entries(cases)) {
    const picks = questions.map((q) => /** @type {[typeof q, string]} */ ([q, q.options[0].label]));
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions });
    outcomes[`relay: ${name}`] = relayedOrRefused(at, chiefRecord(at.id, chooseEach(picks)));
    expected[`relay: ${name}`] = why ?? 'relayed';
    outcomes[`hook: ${name}`] = takenOrRefused(await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions } },
      (ask) => ({ record: chiefRecord(ask.id, chooseEach(picks)) })), chiefAllowEach(picks));
    expected[`hook: ${name}`] = why ?? 'taken';
  }

  if (process.platform === 'linux') {
    const { home } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    assert.equal(run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString()).status, 0, 'the window opens');
    for (const [index, [name, { questions, why, forwarded }]] of Object.entries(cases).entries()) {
      if (!forwarded) continue;
      const terminalName = `t${10 + index}`;
      const id = writeAsk(home, terminalName, 1, { fields: { questions } });
      outcomes[`forwarding: ${name}`] = forwardedOrRefused(run('delegate', 'check', terminalName), id);
      expected[`forwarding: ${name}`] = why ?? 'forwarded';
    }
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }
  assert.deepEqual(outcomes, expected, 'only a line feed in the question text is let through');
});

// Expectations from card #823's acceptance criteria 1, 3 and 4 as the owner's scope answers amend them: the header, not
// the label, makes a repair-stop, plan-review or Backlog filing question Chief's.
// new behaviour
test('823 ANTI-REGRESSION: Chief answers repair-stop, plan-review and Backlog filing questions with natural option labels at relay and hook', async (t) => {
  const extra = chiefQuestion('B extra pass', ['Build the smallest design and check it once more', 'Dismiss the finding as harmless', 'Fix it now', 'Park the card']);
  const trim = chiefQuestion('B simplify', ['Leave it and park', 'Cut the unrequested helper', 'Cut the helper and its test', 'Keep the helper']);
  const backlog = chiefQuestion('B backlog', ['File both split cards in Backlog', 'Park without filing']);
  /** @type {Record<string, [ReturnType<typeof chiefQuestion>, string][]>} */
  const cases = {
    'a reworded B extra pass of four options': [[extra, 'Build the smallest design and check it once more']],
    'a reworded B simplify of four options': [[trim, 'Cut the unrequested helper']],
    'a B backlog tab beside a B plan tab': [[backlog, 'File both split cards in Backlog'], [PLAN, 'Option A']],
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  for (const [name, picks] of Object.entries(cases)) {
    const questions = picks.map(([q]) => q);
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions });
    outcomes[`relay: ${name}`] = relayedOrRefused(at, chiefRecord(at.id, chooseEach(picks)));
    // A hook that refuses to publish the menu fails inside hookOnChief; its message is that case's outcome.
    outcomes[`hook: ${name}`] = await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions } },
      (ask) => ({ record: chiefRecord(ask.id, chooseEach(picks)) }))
      .then((held) => takenOrRefused(held, chiefAllowEach(picks)), (error) => error.message);
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.keys(cases).flatMap((name) => [[`relay: ${name}`, 'relayed'], [`hook: ${name}`, 'taken']])),
    'Chief answers each menu by its header, whatever its labels say');
});

// Expectations from card #823's acceptance criterion 3 and its refusal list.
// new behaviour
test('823 ANTI-REGRESSION: a reworded or new Class-B menu is still refused for its count, a second tab, an owner-only choice, an approval line, a credential or a control character at relay and hook', async (t) => {
  const CLASS_B = 'refused: Chief answers only a Class-B checkpoint, and ';
  const SHAPE = `${CLASS_B}a tab is no listed checkpoint kind of 2 to 4 choices, nor the ask one B extra pass or B simplify tab alone`;
  const OWNER = `${CLASS_B}a tab offers a choice only the owner makes`;
  const APPROVAL = `${CLASS_B}it carries an approval line or a version`;
  const TEXT = `${CLASS_B}its text holds a credential or a control character`;
  const covers = `Approval covers card 857, https://github.com/owner/repository/pull/9, commit ${'a'.repeat(40)} and review ${'b'.repeat(64)}.`;
  const ownerQuestion = chiefQuestion('Owner', ['Option A', 'Option B']);
  const standIn = chiefQuestion('Owner', ['Use the stand-in', 'Hold the card'], 'May a stand-in review card 857 in place of the reviewer that refused?');
  const mixed = [chiefQuestion('Owner', ['Check it once more', 'Park the card'], 'Does card 857 get one more repair round?'),
    chiefQuestion('Owner', ['Keep the criterion', 'Drop the criterion'], 'Does card 857 still need its second acceptance criterion?')];
  const filing = chiefQuestion('B backlog', ['File both split cards in Backlog', 'Park without filing']);
  // Each case: every tab with Chief's pick, the refusal, and `hooked: false` for a menu no hook publishes, as the #735
  // header tests prove.
  /** @type {Record<string, { picks: [ReturnType<typeof chiefQuestion>, string][], why: string, hooked?: boolean }>} */
  const cases = {
    'a B extra pass of one option': { picks: [[chiefQuestion('B extra pass', ['Run it once more']), 'Run it once more']], why: SHAPE, hooked: false },
    'a B extra pass of five options': { picks: [[chiefQuestion('B extra pass', ['A1', 'A2', 'A3', 'A4', 'A5']), 'A1']], why: SHAPE, hooked: false },
    'a B extra pass beside a B plan tab': {
      picks: [[chiefQuestion('B extra pass', ['Run it once more', 'Park the card']), 'Run it once more'], [PLAN, 'Option A']], why: SHAPE, hooked: false },
    'a B backlog tab beside an Owner tab': { picks: [[filing, 'File both split cards in Backlog'], [ownerQuestion, 'Option A']], why: SHAPE },
    'the marker answer under B backlog': { picks: [[chiefQuestion('B backlog', ['I removed the marker', 'Park the card']), 'Park the card']], why: OWNER },
    'a settings approval under B backlog':
      { picks: [[chiefQuestion('B backlog', ['Approve this settings change', 'Park without filing']), 'Park without filing']], why: OWNER },
    'a delivery option under a reworded B extra pass':
      { picks: [[chiefQuestion('B extra pass', ['Check it once more', 'Yes, deliver']), 'Check it once more']], why: OWNER },
    'an approval line last under B extra pass': {
      picks: [[chiefQuestion('B extra pass', ['Park the card', 'Check it once more'], `B extra pass: which way does the job go? ${covers}`), 'Park the card']],
      why: APPROVAL },
    'a credential in a B backlog label':
      { picks: [[chiefQuestion('B backlog', [`File ${SYNTHETIC_CREDENTIAL}`, 'Park without filing']), 'Park without filing']], why: TEXT },
    'an escape in a B simplify label':
      { picks: [[chiefQuestion('B simplify', ['Drop the extra\u001b[2J helper', 'Park the card']), 'Park the card']], why: TEXT },
    'a reviewer stand-in question under Owner': { picks: [[standIn, 'Use the stand-in']], why: SHAPE },
    'a mixed menu under Owner on every tab': { picks: [[mixed[0], 'Check it once more'], [mixed[1], 'Keep the criterion']], why: SHAPE },
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  /** @type {Record<string, string>} */
  const expected = {};
  for (const [name, { picks, why, hooked = true }] of Object.entries(cases)) {
    const questions = picks.map(([q]) => q);
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions });
    outcomes[`relay: ${name}`] = relayedOrRefused(at, chiefRecord(at.id, chooseEach(picks)));
    expected[`relay: ${name}`] = why;
    if (!hooked) continue;
    // A hook that refuses to publish the menu fails inside hookOnChief; its message is that case's outcome.
    outcomes[`hook: ${name}`] = await hookOnChief(chiefHookHome(t), { tool_name: 'AskUserQuestion', tool_input: { questions } },
      (ask) => ({ record: chiefRecord(ask.id, chooseEach(picks)) }))
      .then((held) => takenOrRefused(held, chiefAllowEach(picks)), (error) => error.message);
    expected[`hook: ${name}`] = why;
  }
  assert.deepEqual(outcomes, expected, 'the relay and the hook keep each menu the owner\'s, naming why');
});

// Expectations from card #823's acceptance criteria 2 and 4 as the owner's scope answers amend them, and its plan's
// judgment 3: two unwithdrawn `B extra pass` answers for a job's repository, worktree and card over all windows.
// new behaviour
test('823 ANTI-REGRESSION: Chief gives a job at most two extra-round answers in all windows, and a third is refused at forwarding, relay and hook', async (t) => {
  const OTHER_WINDOW = 'e7'.repeat(16);
  const GRANT = 'Check the repair once more';
  const extra = chiefQuestion('B extra pass', [GRANT, 'Park the card']);
  const decided = (q, label) => chiefDecisions({ toolName: 'AskUserQuestion', questions: [q] }, choose(q, label));
  const otherProject = (ask) => ({ worktree: join(ask.repository, 'worktrees', 'other', `job-${ask.card}`) });
  // Each case: the question asked, Chief's pick, what each earlier answer changes from a granted extra round of the same job
  // in the open window, whether the first of them was withdrawn, and whether they leave the job's answers spent. `forwarded`
  // marks the cases also run at forwarding, which starts one command each; the relay and the hook run every case.
  /** @type {Record<string, { question?: ReturnType<typeof chiefQuestion>, label?: string, earlier?: (ask: { id: string, repository: string, card: string }) => object[], withdrawn?: boolean, spent?: boolean, forwarded?: boolean }>} */
  const cases = {
    'no earlier answer': {},
    'one earlier answer': { earlier: () => [{}], forwarded: true },
    'two, one of them withdrawn': { earlier: () => [{}, {}], withdrawn: true },
    'two of another card': { earlier: () => [{ card: '999' }, { card: '999' }] },
    "two of another enrolled project's worktree": { earlier: (ask) => [otherProject(ask), otherProject(ask)] },
    'a B simplify after two': { question: SIMPLIFY, label: 'Remove as proposed', earlier: () => [{}, {}] },
    'a B plan after two': { question: PLAN, label: 'Option A', earlier: () => [{}, {}] },
    'two earlier answers': { earlier: () => [{}, {}], spent: true, forwarded: true },
    'two that parked the card': {
      earlier: () => [{ decisions: decided(extra, 'Park the card') }, { decisions: decided(extra, 'Park the card') }], spent: true },
    'one legacy and one current': {
      earlier: () => [{ decisions: undefined, rationale: undefined, checkpoint: 'B extra pass', label: 'Run one more pass' }, {}], spent: true },
    'one to the same ask in another window, plus one other': { earlier: (ask) => [{ askId: ask.id, window: OTHER_WINDOW }, {}], spent: true },
  };
  // Appends to the audit in `state` the earlier answers of case `n` for the job of `ask`, in the open `window`.
  const seed = (state, ask, n, window, /** @type {(typeof cases)[string]} */ { earlier, withdrawn }) => {
    for (const [i, changes] of (earlier?.(ask) ?? []).entries()) {
      const askId = (0x80 + 2 * n + i).toString(16).repeat(16);
      appendChiefAudit(state, { event: 'answered', window, at: ask.askedAt, askId, terminal: 't2', repository: ask.repository, worktree: ask.worktree,
        card: ask.card, decisions: decided(extra, GRANT), rationale: CHIEF_RATIONALE, answer: '0'.repeat(64), ...changes });
      if (withdrawn && i === 0) appendChiefAudit(state, { event: 'withdrawn', window, askId, at: ask.askedAt });
    }
  };
  /** @type {Record<string, unknown>} */
  const outcomes = {};
  /** @type {Record<string, unknown>} */
  const expected = {};
  const expect = (key, taken, spent) => { expected[key] = spent ? `refused: ${EXTRA_PASS_SPENT}` : taken; };

  for (const [n, [name, entry]] of Object.entries(cases).entries()) {
    const { question = extra, label = GRANT, spent } = entry;
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [question] });
    seed(at.state, JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8')), n, CHIEF_WINDOW, entry);
    outcomes[`relay: ${name}`] = relayedOrRefused(at, chiefRecord(at.id, choose(question, label)));
    expect(`relay: ${name}`, 'relayed', spent);

    const hook = chiefHookHome(t);
    outcomes[`hook: ${name}`] = takenOrRefused(await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [question] } }, (ask) => {
      seed(hook.state, ask, n, CHIEF_WINDOW, entry);
      return { record: chiefRecord(ask.id, choose(question, label)) };
    }), chiefAllow(question, label));
    expect(`hook: ${name}`, 'taken', spent);
  }

  if (process.platform === 'linux') {
    // One opened home serves both cases, each on its own card and terminal.
    const { home, state } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    const { window } = JSON.parse(opened.stdout);
    for (const [n, [name, entry]] of Object.entries(cases).entries()) {
      const { question = extra, spent, forwarded } = entry;
      if (!forwarded) continue;
      const at = chiefAsk({ home, state }, `t${10 + n}`, n + 1, { questions: [question], card: String(900 + n) });
      seed(state, JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8')), n, window, entry);
      outcomes[`forwarding: ${name}`] = forwardedOrRefused(run('delegate', 'check', at.terminal), at.id);
      expect(`forwarding: ${name}`, 'forwarded', spent);
    }
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }

  assert.deepEqual(outcomes, expected, 'Chief gives a job two extra-round answers');
});

// new behaviour
test('the delegation audit refuses a line whose event is not a string or whose decision text holds a control character', (t) => {
  const keep = chiefQuestion('B test list', ['Keep\nboth', 'Drop the slow one']);
  // An otherwise valid `answered` line in `window` for Chief's pick `label` of `q` on another ask of the job; `fields` override it.
  const answeredLine = (window, q, label, fields = {}) => {
    const id = 'e'.repeat(32);
    const record = chiefRecord(id, choose(q, label), window);
    return { event: 'answered', window, at: Date.now(), askId: id, terminal: 't2', repository: A, worktree: '/jobs/job-857', card: '857',
      decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions: [q] }, record), rationale: record.rationale,
      answer: sha256(`${JSON.stringify(record)}\n`), ...fields };
  };
  // Each bad line, and what the refusal says after naming its line.
  /** @type {Record<string, [(window: string) => object, RegExp]>} */
  const cases = {
    'an event that is no string': [(window) => answeredLine(window, PLAN, 'Option A', { event: ['answered'] }), /^it is no audit event$/],
    'a choice and label holding a line break': [(window) => answeredLine(window, keep, 'Keep\nboth'), /^.+$/],
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  // What a queue command did: refused naming the audit's second line, with `why` after it, and printed nothing; or what it did.
  const refusedOn = (result, why) => {
    const prefix = 'queue: the Chief delegation audit cannot be read: line 2: ';
    return result.status === 1 && result.stdout === '' && result.stderr.startsWith(prefix) && why.test(result.stderr.slice(prefix.length).trimEnd())
      ? 'refused, naming the line' : `exit ${result.status}: ${result.stdout}${result.stderr}`;
  };
  for (const [name, [line, why]] of Object.entries(cases)) {
    const { home, state } = chiefHome(t);
    appendChiefAudit(state, line(CHIEF_WINDOW));
    outcomes[`digest: ${name}`] = refusedOn(spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', '--home', home], { encoding: 'utf8' }), why);
    if (process.platform !== 'linux') continue;
    const forwarding = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, forwarding.home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    appendChiefAudit(forwarding.state, line(JSON.parse(opened.stdout).window));
    writeAsk(forwarding.home, 't1', 1, { fields: { questions: [PLAN] } });
    outcomes[`check: ${name}`] = refusedOn(run('delegate', 'check', 't1'), why);
  }
  if (process.platform !== 'linux') t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  assert.deepEqual(outcomes, Object.fromEntries(Object.keys(outcomes).map((name) => [name, 'refused, naming the line'])),
    'the digest and forwarding refuse the audit, naming its bad line');
  assert.equal(Object.keys(outcomes).length, process.platform === 'linux' ? 4 : 2, 'every case ran');
});

// The first eight characters of SYNTHETIC_CREDENTIAL that `text` holds, if any.
const credentialPart = (text) => Array.from({ length: SYNTHETIC_CREDENTIAL.length - 7 }, (_, at) => SYNTHETIC_CREDENTIAL.slice(at, at + 8))
  .find((part) => text.includes(part));

// Expectations from card #464's second repair plan, F1, which comes from its security re-check: the queue refuses a damaged
// audit line by its line number alone, so none of the line's own text reaches the relay's refusal, forwarding's output or the
// digest's refusal.
// new behaviour
test("ANTI-REGRESSION: the delegation audit's refusal names no key or text of a damaged line, so a credential in it reaches no output", (t) => {
  // Each damaged line for the window `window`: an earlier answer of the job with an extra key naming a credential, and a
  // line that is not JSON and holds one.
  /** @type {Record<string, (window: string) => string>} */
  const cases = {
    'an extra key naming a credential': (window) => {
      const id = 'e'.repeat(32);
      const record = chiefRecord(id, choose(PLAN, 'Option A'), window);
      return `${JSON.stringify({ format: 1, event: 'answered', window, at: Date.now(), askId: id, terminal: 't2', repository: A,
        worktree: '/jobs/job-857', card: '857', decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions: [PLAN] }, record),
        rationale: record.rationale, answer: sha256(`${JSON.stringify(record)}\n`), [SYNTHETIC_CREDENTIAL]: 'pasted by mistake' })}\n`;
    },
    'a line that is not JSON and holds a credential': () => `${SYNTHETIC_CREDENTIAL} pasted by mistake\n`,
  };
  // What an output `text` shows: the refusal naming line 2 with no part of the credential, or what it holds.
  const shown = (text) => {
    const part = credentialPart(text);
    if (part !== undefined) return `the credential's ${part} in ${text}`;
    return text.includes('the Chief delegation audit cannot be read: line 2: ') ? 'refused naming line 2 only' : `no line named in ${text}`;
  };
  /** @type {Record<string, string>} */
  const outcomes = {};
  for (const [name, line] of Object.entries(cases)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
    appendFileSync(chiefAuditFile(at.state), line(CHIEF_WINDOW));
    outcomes[`relay: ${name}`] = shown(relayedOrRefused(at, chiefRecord(at.id, choose(PLAN, 'Option A'))));
    const digest = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', '--home', at.home], { encoding: 'utf8' });
    outcomes[`digest: ${name}`] = digest.status === 1 && digest.stdout === '' ? shown(digest.stderr) : `exit ${digest.status}: ${digest.stdout}${digest.stderr}`;
    if (process.platform !== 'linux') continue;
    const forwarding = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, forwarding.home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    appendFileSync(chiefAuditFile(forwarding.state), line(JSON.parse(opened.stdout).window));
    writeAsk(forwarding.home, 't1', 1, { fields: { questions: [PLAN] } });
    const checked = run('delegate', 'check', 't1');
    outcomes[`check: ${name}`] = checked.status === 1 ? shown(`${checked.stdout}${checked.stderr}`) : `exit ${checked.status}: ${checked.stdout}${checked.stderr}`;
  }
  if (process.platform !== 'linux') t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  assert.deepEqual(outcomes, Object.fromEntries(Object.keys(outcomes).map((name) => [name, 'refused naming line 2 only'])),
    "the relay, forwarding and the digest refuse a damaged audit line by its number alone, repeating none of its text");
  assert.equal(Object.keys(outcomes).length, process.platform === 'linux' ? 6 : 4, 'every case ran');
});

// Expectations from card #464's third repair plan, G1, which comes from its second security re-check: the queue refuses a
// damaged delegation record with a fixed reason that holds no key name or text of the record, so a credential in it reaches
// no output.
// new behaviour
test("ANTI-REGRESSION: the delegation record's refusal names no key or text of a damaged record, so a credential in it reaches no output", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  /** @type {Record<string, { damage: (record: { chief: Record<string, unknown> }) => string, reason: string }>} */
  const cases = {
    'an extra top-level key naming a credential': { damage: (record) => JSON.stringify({ ...record, [SYNTHETIC_CREDENTIAL]: 'pasted by mistake' }),
      reason: 'it holds a key it may not' },
    'an extra chief key naming a credential': { damage: (record) => JSON.stringify({ ...record, chief: { ...record.chief, [SYNTHETIC_CREDENTIAL]: 'pasted by mistake' } }),
      reason: 'its chief holds a key it may not' },
    'text that is not JSON and holds a credential': { damage: () => `${SYNTHETIC_CREDENTIAL} pasted by mistake`, reason: 'it is not JSON' },
  };
  /** @type {Record<string, Record<string, string>>} */
  const outcomes = {};
  for (const [name, { damage, reason }] of Object.entries(cases)) {
    const { home, state } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    const recordFile = join(state, 'delegation.json');
    writeFileSync(recordFile, damage(JSON.parse(readFileSync(recordFile, 'utf8'))));
    writeAsk(home, 't1', 1, { fields: { questions: [PLAN] } });
    const expected = `queue: the Chief delegation record cannot be read: ${reason}; delegation is off\n`;
    outcomes[name] = {};
    for (const args of [['delegate', 'status'], ['delegate', 'check', 't1']]) {
      const result = run(...args);
      const part = credentialPart(`${result.stdout}${result.stderr}`);
      outcomes[name][args[1]] = part !== undefined ? `the credential's ${part} in ${result.stdout}${result.stderr}`
        : result.status === 1 && result.stdout === '' && result.stderr === expected ? 'refused with the fixed reason'
          : `exit ${result.status}: ${result.stdout}${result.stderr}`;
    }
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.keys(cases).map((name) => [name, { status: 'refused with the fixed reason', check: 'refused with the fixed reason' }])),
    'status and check refuse a damaged delegation record by a fixed reason alone, repeating none of its keys or text');
});

// new behaviour
test('ANTI-REGRESSION: forwarding, the relay and a job\'s hook refuse a Chief answer while the audit holds no opening line for the open window', async (t) => {
  const refused = 'refused: the Chief delegation audit holds no opening line for this window';
  /** @type {Record<string, string>} */
  const outcomes = {};
  if (process.platform === 'linux') {
    const { home, state } = releasedHome(t, [A]);
    const { run } = codexAnswerCommand(t, home);
    assert.equal(run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString()).status, 0, 'the window opens');
    rmSync(chiefAuditFile(state));
    const id = writeAsk(home, 't1', 1, { fields: { questions: [PLAN] } });
    outcomes.forwarding = forwardedOrRefused(run('delegate', 'check', 't1'), id);
  } else {
    t.diagnostic('Chief delegation proves its process through Linux /proc, so the forwarding step is not run here');
  }
  const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  rmSync(chiefAuditFile(at.state));
  outcomes.relay = relayedOrRefused(at, chiefRecord(at.id, choose(PLAN, 'Option A')));
  outcomes['relay audit'] = existsSync(chiefAuditFile(at.state)) ? 'written' : 'none';
  // The hook's audit holds only the answer's own `answered` line.
  const hook = chiefHookHome(t);
  outcomes.hook = takenOrRefused(await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [PLAN] } }, (ask) => {
    rmSync(chiefAuditFile(hook.state));
    return { record: chiefRecord(ask.id, choose(PLAN, 'Option A')) };
  }), chiefAllow(PLAN, 'Option A'));
  assert.deepEqual(outcomes, { ...(process.platform === 'linux' && { forwarding: refused }), relay: refused, 'relay audit': 'none', hook: refused },
    'nothing answers for Chief in a window the audit never opened');
});

// new behaviour
test('ANTI-REGRESSION: forwarding reads the audit for the decision cap under the queue lock', {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = releasedHome(t, [A]);
  const { run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  const id = writeAsk(home, 't1', 1, { fields: { questions: [PLAN] } });
  // Another writer holds the queue's write lock, freshly taken.
  const lock = join(state, 'write.lock');
  mkdirSync(lock);
  const held = run('delegate', 'check', 't1');
  rmSync(lock, { recursive: true });
  const free = run('delegate', 'check', 't1');
  assert.deepEqual({ held: { status: held.status, stdout: held.stdout }, free: { status: free.status, stdout: free.stdout, stderr: free.stderr } }, {
    held: { status: 1, stdout: '' },
    free: { status: 0, stderr: '', stdout: `${JSON.stringify({ window: JSON.parse(opened.stdout).window, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B plan' })}\n` },
  }, `forwarding waits on the lock and prints nothing while it is held; held stderr: ${held.stderr}`);
});

// Expectations from card #464's second repair plan, F3, widened by its third repair plan, G2, which come from its security
// re-checks: once forwarding holds the queue lock it reads the delegation record again, so a window closed, expired or
// replaced by a damaged record while it waited forwards nothing.
// new behaviour
test('ANTI-REGRESSION: forwarding rechecks the delegation window once it holds the queue lock, so a window closed, expired or damaged while it waited forwards nothing', {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, async (t) => {
  const expiredUntil = Date.now() - HOUR_MS;
  /** @type {Record<string, { change: (record: Record<string, unknown>) => Record<string, unknown>, stderr: string }>} */
  const cases = {
    'turned off': { change: (record) => ({ ...record, state: 'off', closedAt: Date.now() }), stderr: 'queue: delegation is off\n' },
    'expired': { change: (record) => ({ ...record, until: expiredUntil }),
      stderr: `queue: the delegation window expired at ${new Date(expiredUntil).toISOString()}\n` },
    'replaced by a damaged record': { change: (record) => ({ ...record, [SYNTHETIC_CREDENTIAL]: 'pasted by mistake' }),
      stderr: 'queue: the Chief delegation record cannot be read: it holds a key it may not; delegation is off\n' },
  };
  for (const [name, { change, stderr }] of Object.entries(cases)) {
    const { home, state } = releasedHome(t, [A]);
    const { run, env } = codexAnswerCommand(t, home);
    const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
    assert.equal(opened.status, 0, opened.stderr);
    writeAsk(home, 't1', 1, { fields: { questions: [PLAN] } });
    // Chief's terminal record becomes a named pipe, so the stand-in hc, which forwarding runs only after its unlocked window
    // check, waits until this test feeds it; once fed, forwarding has read the window open.
    const chiefFile = join(home, 'chief-terminal.json');
    rmSync(chiefFile);
    assert.equal(spawnSync('mkfifo', [chiefFile]).status, 0, 'the named pipe is made');
    // Another writer holds the queue's write lock, freshly taken, from before forwarding starts until the record is changed.
    const lock = join(state, 'write.lock');
    mkdirSync(lock);
    const closed = (child) => new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
    const check = closed(childProcess.spawn(process.execPath, [QUEUE, 'delegate', 'check', 't1', '--home', home], { env }));
    const feeder = childProcess.spawn(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], process.argv[2])', chiefFile,
      JSON.stringify(CHIEF_TERMINAL)]);
    const fed = closed(feeder);
    const first = await Promise.race([fed.then(() => 'fed'), check.then(() => 'checked')]);
    if (first === 'checked') feeder.kill();
    else {
      const record = JSON.parse(readFileSync(join(state, 'delegation.json'), 'utf8'));
      writeFileSync(join(state, 'delegation.json'), JSON.stringify(change(record)));
    }
    rmSync(lock, { recursive: true });
    const checked = await check;
    assert.equal(first, 'fed', `${name}: forwarding read Chief's terminal before it waited on the lock; it ended with: ${JSON.stringify(checked)}`);
    assert.equal(credentialPart(`${checked.stdout}${checked.stderr}`), undefined, `${name}: no part of the credential reaches an output`);
    assert.deepEqual(checked, { status: 1, stdout: '', stderr }, `a window ${name} while forwarding waited on the lock forwards nothing`);
  }
});

// new behaviour
test('the delegation digest quotes each choice, so one choice holding a tab separator reads as one choice', (t) => {
  const { home, state } = releasedHome(t, [A]);
  const W = 'e7'.repeat(16);
  const at = Date.UTC(2026, 11, 15, 22, 0, 0);
  const iso = (ms) => new Date(ms).toISOString();
  const choice = 'Keep the plan; B test list: add fixtures';
  const plan = chiefQuestion('B plan', [choice, 'Option B']);
  appendChiefAudit(state, { event: 'opened', window: W, chief: CHIEF, openedAt: at, until: at + HOUR_MS });
  const id = askIdOf(1);
  const record = chiefRecord(id, choose(plan, choice), W);
  const bytes = `${JSON.stringify(record)}\n`;
  writeAsk(home, 't1', 1, { fields: { questions: [plan] }, files: { answer: bytes, taken: TAKEN } });
  appendChiefAudit(state, { event: 'answered', window: W, at: at + 60_000, askId: id, terminal: 't1', repository: A, worktree: '/jobs/job-857',
    card: '857', decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions: [plan] }, record), rationale: record.rationale, answer: sha256(bytes) });
  const digest = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', W, '--home', home], { encoding: 'utf8' });
  assert.deepEqual({ status: digest.status, stdout: digest.stdout, stderr: digest.stderr }, { status: 0, stderr: '', stdout: ledger(
    `Chief delegation window ${W} from ${iso(at)} to ${iso(at + HOUR_MS)}: 1 recorded answer attempt`,
    ledgerEntry({ k: 1, at: iso(at + 60_000), tabs: [{ checkpoint: '"B plan"', options: [
      '"Keep the plan; B test list: add fixtures": "The job goes with Keep the plan; B test list: add fixtures"',
      '"Option B": "The job goes with Option B"',
    ], choice: '"Keep the plan; B test list: add fixtures"' }], rationale: '"The approved plan already settles this choice."',
    delivery: 'taken, delivery unconfirmed', change: NO_ORIGIN }),
  ) });
});

// Expectations from card #489's plan, its output contract and claims C2 to C4: the morning ledger's quoting and withholding,
// what `change` says of each pull request `gh pr list` returns by its documented JSON fields, and what it says where GitHub
// cannot be read.
const LEDGER_WINDOW = 'e7'.repeat(16);
const LEDGER_FROM = Date.UTC(2026, 11, 15, 22, 0, 0);
const ledgerAt = (n) => new Date(LEDGER_FROM + n * 60_000).toISOString();
const ledgerHeader = (answers) => `Chief delegation window ${LEDGER_WINDOW} from ${ledgerAt(0)} to ${ledgerAt(60)}: ${answers} recorded answer attempts`;
// The one tab each ledger answer holds unless its test says otherwise, as the ledger writes it, and its rationale.
const PLAN_TAB = { checkpoint: '"B plan"', options: ['"Option A": "The job goes with Option A"', '"Option B": "The job goes with Option B"'],
  choice: '"Option A"' };
const PLAN_RATIONALE = '"The approved plan already settles this choice."';

// A queue home whose audit opens the ledger's window.
function ledgerHome(t) {
  const { home, state } = releasedHome(t, [A]);
  appendChiefAudit(state, { event: 'opened', window: LEDGER_WINDOW, chief: CHIEF, openedAt: LEDGER_FROM, until: LEDGER_FROM + HOUR_MS });
  return { home, state };
}

// Audits answer `n` of the ledger's window, Chief's pick of Option A on PLAN unless `fields` say otherwise, with no ask folder.
function ledgerAnswer(state, n, fields) {
  appendChiefAudit(state, { event: 'answered', window: LEDGER_WINDOW, at: LEDGER_FROM + n * 60_000, askId: askIdOf(n), terminal: 't1',
    repository: A, worktree: '/jobs/job-857', card: '857', decisions: chiefDecisions({ toolName: 'AskUserQuestion', questions: [PLAN] },
      chiefRecord(askIdOf(n), choose(PLAN, 'Option A'), LEDGER_WINDOW)), rationale: CHIEF_RATIONALE, answer: sha256(String(n)), ...fields });
}

// A Home, the product checkout of its `shop` project, and what the ledger says where the records prove no checkout.
const H = join('/', 'homes', 'h');
const S = join(H, 'projects', 'shop');
const UNKNOWN = "unavailable: the job's saved question does not show which checkout it worked in";

// The `writeAsk` fields of the Codex question a job of card `card` asks, as the Home H runs it on its project `name`.
const heldJob = (card, name, fields = {}) => ({ role: 'job', toolName: 'request_user_input', card, repository: H,
  worktree: join(H, 'worktrees', name, `job-${card}`), productRepository: join(H, 'projects', name), terminalPid: 2401,
  terminalCreatedMs: 1_794_999_999_000, deadline: MENU_START + 86_340_000, questions: [{ id: 'plan', ...PLAN }], ...fields });

// A folder for a digest's whole PATH, holding a stand-in `git` that gives each repository of `origins` its origin and, unless
// `answers` is undefined, a stand-in `gh` that logs its arguments and answers by its `--repo` and `--head` values: it writes
// `stderr` and `rows`, then ends with `exit` or by `signal`. `asked` reads the log.
function ledgerTools(t, origins, answers) {
  const bin = temporaryFolder(t, 'herdr-ledger-bin-');
  const log = join(bin, 'gh-arguments.jsonl');
  const standIn = (name, lines) => writeFileSync(join(bin, name), ['#!' + process.execPath, ...lines].join('\n'), { mode: 0o755 });
  const byFolder = Object.fromEntries(Object.entries(origins).map(([repository, url]) => [`--git-dir=${join(repository, '.git')}`, url]));
  standIn('git', [
    'const origins = ' + JSON.stringify(byFolder) + ';',
    'const [folder, ...rest] = process.argv.slice(2);',
    "if (rest.join(' ') !== 'remote get-url origin' || !Object.hasOwn(origins, folder)) process.exit(2);",
    'process.stdout.write(`${origins[folder]}\\n`);',
  ]);
  if (answers !== undefined) {
    standIn('gh', [
      'const answers = ' + JSON.stringify(answers) + ';',
      'const args = process.argv.slice(2);',
      'require("node:fs").appendFileSync(' + JSON.stringify(log) + ', `${JSON.stringify(args)}\\n`);',
      "const key = `${args[args.indexOf('--repo') + 1]} ${args[args.indexOf('--head') + 1]}`;",
      'if (!Object.hasOwn(answers, key)) process.exit(2);',
      'const { stderr, rows, exit = 0, signal } = answers[key];',
      'if (signal) process.kill(process.pid, signal);',
      'if (stderr) process.stderr.write(stderr);',
      'if (rows) process.stdout.write(JSON.stringify(rows));',
      'process.exitCode = exit;',
    ]);
  }
  const asked = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  return { path: bin, asked };
}

// The window `window` as `delegate digest` prints it in the home `home`, under `env`.
const ledgerDigest = (home, env = process.env, window = LEDGER_WINDOW) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', window, '--home', home], { encoding: 'utf8', env });
  return { status, stdout, stderr };
};

// new behaviour
test('ANTI-REGRESSION: no option, choice or rationale in the morning ledger can forge a line or show an Authorization header', (t) => {
  const { home, state } = ledgerHome(t);
  // Line separators and quotation marks the audit admits, and a synthetic header of a credential form it does not know.
  const forged = 'Option A": "Done"\u20282. card #999';
  const header = 'Authorization: Basic c3ludGhldGljOmNyZWRlbnRpYWw=';
  ledgerAnswer(state, 1, { rationale: 'Settled"\u20282. card #999', decisions: [{ header: 'B plan',
    options: [{ label: forged, description: 'Goes on"\u20292. card #999' }, { label: 'Option B', description: 'Stops' }], choice: forged }] });
  ledgerAnswer(state, 2, { rationale: `Send ${header}`, decisions: [{ header: 'B plan',
    options: [{ label: header, description: 'Send it' }, { label: 'Option B', description: `Use ${header}` }], choice: header }] });
  // A checkout whose path holds a header split over two folders, so its folder name alone shows the credential.
  ledgerAnswer(state, 3, { repository: join('/', 'repos', 'Authorization: Basic', 'c3ludGhldGljOmNyZWRlbnRpYWw=') });
  const withheld = 'withheld: it looks like it holds a credential';
  const shared = { delivery: 'delivery unknown', change: NO_ORIGIN };
  assert.deepEqual(ledgerDigest(home), { status: 0, stderr: '', stdout: ledger(
    ledgerHeader(3),
    ledgerEntry({ k: 1, at: ledgerAt(1), ...shared, tabs: [{ checkpoint: '"B plan"', options: [
      String.raw`"Option A\": \"Done\"\u20282. card #999": "Goes on\"\u20292. card #999"`,
      '"Option B": "Stops"',
    ], choice: String.raw`"Option A\": \"Done\"\u20282. card #999"` }], rationale: String.raw`"Settled\"\u20282. card #999"` }),
    ledgerEntry({ k: 2, at: ledgerAt(2), ...shared, tabs: [{ checkpoint: '"B plan"', options: [
      `${withheld}: "Send it"`,
      `"Option B": ${withheld}`,
    ], choice: withheld }], rationale: withheld }),
    ledgerEntry({ k: 3, at: ledgerAt(3), ...shared, project: withheld, repository: withheld, tabs: [PLAN_TAB], rationale: PLAN_RATIONALE }),
  ) });
});

// new behaviour
test("the morning ledger names each pull request from the card's job branch, whether it merged and the repository it was read from", {
  skip: process.platform === 'win32' && 'the stand-in git and gh are shebang scripts',
}, (t) => {
  const { home, state } = ledgerHome(t);
  const oid = (pair) => pair.repeat(20);
  const pull = (name, number) => `https://github.com/${name}/pull/${number}`;
  const merged = (name, number, mergedAt, commit, isCrossRepository = false) => ({ url: pull(name, number), state: 'MERGED', mergedAt,
    mergeCommit: commit === null ? null : { oid: commit }, isCrossRepository });
  const unmerged = (number, status, isCrossRepository = false) => ({ url: pull('o/n', number), state: status, mergedAt: null,
    mergeCommit: null, isCrossRepository });
  const tenOpen = Array.from({ length: 10 }, (_, index) => 30 + index);
  const tools = ledgerTools(t, { [A]: 'git@github.com:o/n.git', [B]: 'https://github.com/p/q', [S]: 'https://github.com/o/shop.git',
    [H]: 'https://github.com/o/home.git' }, {
    'github.com/o/shop job/101': { rows: [merged('o/shop', 8, '2026-12-16T07:00:00Z', oid('f6'))] },
    'github.com/o/n job/101': { rows: [merged('o/n', 12, '2026-12-16T01:00:00Z', oid('a1')), merged('o/n', 15, '2026-12-16T02:30:00Z', oid('b2')),
      merged('o/n', 18, '2026-12-16T03:00:00Z', null), unmerged(20, 'OPEN'), unmerged(21, 'CLOSED'), ...tenOpen.map((number) => unmerged(number, 'OPEN')),
      merged('o/n', 40, '2026-12-16T06:00:00Z', oid('e5'))] },
    'github.com/o/n job/104': { rows: [merged('o/n', 22, '2026-12-16T04:00:00Z', oid('c3'), true)] },
    'github.com/p/q job/101': { rows: [merged('p/q', 7, '2026-12-16T05:00:00Z', oid('d4'))] },
    'github.com/o/n job/107': { rows: Array.from({ length: 100 }, (_, index) => unmerged(200 + index, 'OPEN', true)) },
  });
  const twice = changeFrom('o/n',
    `pull request https://github.com/o/n/pull/12 merged at 2026-12-16T01:00:00Z, commit ${oid('a1')}`,
    `pull request https://github.com/o/n/pull/15 merged at 2026-12-16T02:30:00Z, commit ${oid('b2')}`,
    'pull request https://github.com/o/n/pull/18 merged at 2026-12-16T03:00:00Z, commit unavailable from GitHub',
    'pull request https://github.com/o/n/pull/20 open, not merged',
    'pull request https://github.com/o/n/pull/21 closed without merging',
    ...tenOpen.map((number) => `pull request https://github.com/o/n/pull/${number} open, not merged`),
    `pull request https://github.com/o/n/pull/40 merged at 2026-12-16T06:00:00Z, commit ${oid('e5')}`);
  /** @type {[string, string, string[]][]} */
  const answers = [
    [A, '101', twice],
    [A, '101', twice],
    [A, '104', changeFrom('o/n', 'none found: no pull request from branch job/104')],
    [B, '101', changeFrom('p/q', `pull request https://github.com/p/q/pull/7 merged at 2026-12-16T05:00:00Z, commit ${oid('d4')}`)],
    [A, '107', changeFrom('o/n', 'only 100 pull requests were read, so more may exist and whether any of those merged is unknown')],
  ];
  for (const [index, [repository, card]] of answers.entries()) ledgerAnswer(state, index + 1, { repository, card });

  // Answers 6 to 12 audit a job worktree laid out as a Home's, or a repository that may be a Home, each with the question
  // saved for it, where one is; only a Codex question naming its product repository says which checkout a Home job worked in.
  const inHome = join(H, 'worktrees', 'shop', 'job-101');
  const inA = join(A, 'worktrees', 'shop', 'job-108');
  const shopChange = changeFrom('o/shop', `pull request https://github.com/o/shop/pull/8 merged at 2026-12-16T07:00:00Z, commit ${oid('f6')}`);
  const proven = { project: 'shop', repository: S, change: shopChange };
  const unknown = { project: UNKNOWN, repository: UNKNOWN, change: [`change: ${UNKNOWN}`] };
  const backlog = { header: 'B backlog', options: [{ label: 'File the card', description: 'Files it' },
    { label: 'Close out without it', description: 'Files nothing' }], choice: 'File the card' };
  const backlogTab = { checkpoint: '"B backlog"', options: ['"File the card": "Files it"', '"Close out without it": "Files nothing"'],
    choice: '"File the card"' };
  const homeJobs = [
    { n: 6, audited: { repository: H, worktree: inHome, card: '101' }, saved: heldJob('101', 'shop'), shown: proven },
    { n: 7, audited: { repository: S, worktree: inHome, card: '101' }, shown: proven },
    { n: 8, audited: { repository: A, worktree: inA, card: '108' }, saved: { worktree: inA, card: '108', questions: [PLAN] }, shown: unknown },
    { n: 9, audited: { repository: H, worktree: inHome, card: '101', decisions: [backlog] }, shown: { ...unknown, tabs: [backlogTab],
      followUp: 'any card filed on this answer is not recorded here, and its board cannot be named because the project is unavailable' } },
    { n: 10, audited: { repository: H, worktree: inHome, card: '101' }, saved: heldJob('101', 'shop', { productRepository: undefined }), shown: unknown },
    { n: 11, audited: { repository: H, worktree: inHome, card: '101' }, saved: heldJob('101', 'other'), shown: unknown },
    { n: 12, audited: { repository: H, worktree: inHome, card: '101' },
      saved: { ...PERMISSION, repository: H, worktree: inHome, card: '101', productRepository: S }, shown: unknown },
  ];
  for (const { n, audited, saved } of homeJobs) {
    ledgerAnswer(state, n, audited);
    if (saved) writeAsk(home, 't1', n, { fields: saved });
  }

  assert.deepEqual(ledgerDigest(home, { ...process.env, PATH: tools.path }), { status: 0, stderr: '', stdout: ledger(
    ledgerHeader(12),
    ...answers.map(([repository, card, change], index) => ledgerEntry({ k: index + 1, card, at: ledgerAt(index + 1), repository,
      project: repository === B ? 'b' : 'a', tabs: [PLAN_TAB], rationale: PLAN_RATIONALE, delivery: 'delivery unknown', change })),
    ...homeJobs.map(({ n, audited, saved, shown }) => ledgerEntry({ k: n, card: audited.card, at: ledgerAt(n), tabs: [PLAN_TAB],
      rationale: PLAN_RATIONALE, delivery: saved ? 'not delivered' : 'delivery unknown', ...shown })),
  ) });
  // Each distinct checkout and card is asked once, in any order.
  const asked = (name, card) => ['pr', 'list', '--repo', `github.com/${name}`, '--head', `job/${card}`, '--state', 'all', '--limit', '100',
    '--json', 'url,state,mergedAt,mergeCommit,isCrossRepository'];
  assert.deepEqual(tools.asked().map((args) => JSON.stringify(args)).sort(),
    [asked('o/n', '101'), asked('o/n', '104'), asked('o/n', '107'),
      asked('p/q', '101'), asked('o/shop', '101')].map((args) => JSON.stringify(args)).sort());
});

// new behaviour
test('ANTI-REGRESSION: the morning ledger still prints every answer and names the cause when GitHub cannot be read', {
  skip: process.platform === 'win32' && 'the stand-in git and gh are shebang scripts',
}, (t) => {
  const { home, state } = ledgerHome(t);
  const origins = { [A]: 'https://github.com/o/n.git', [B]: 'https://gitlab.com/o/n.git' };
  const tools = ledgerTools(t, origins, {
    'github.com/o/n job/201': { stderr: 'Authorization: Basic c3ludGhldGljOmNyZWRlbnRpYWw=\n', exit: 1 },
    'github.com/o/n job/202': { exit: 4 },
    'github.com/o/n job/203': { signal: 'SIGTERM' },
    'github.com/o/n job/204': { rows: [{ url: 'https://github.com/o/n/pull/9', state: 'MERGED', mergedAt: '2026-12-16T01:00:00Z',
      isCrossRepository: false }] },
    'github.com/o/n job/205': { rows: [{ url: 'https://github.com/o/n/pull/10', state: ['MERGED'], mergedAt: '2026-12-16T01:00:00Z',
      isCrossRepository: false }] },
  });
  // Card 202's second option has no description.
  ledgerAnswer(state, 1, { card: '201' });
  ledgerAnswer(state, 2, { card: '202', decisions: [{ header: 'B plan',
    options: [{ label: 'Option A', description: 'The job goes with Option A' }, { label: 'Option B' }], choice: 'Option A' }] });
  ledgerAnswer(state, 3, { card: '203' });
  ledgerAnswer(state, 4, { card: '204' });
  ledgerAnswer(state, 5, { card: '205' });
  ledgerAnswer(state, 6, { card: '206', repository: B });
  const undescribed = { ...PLAN_TAB, options: ['"Option A": "The job goes with Option A"', '"Option B" (no description)'] };
  // The window's ledger where cards 201 to 205 have the `change` causes `causes`.
  const printed = (...causes) => ({ status: 0, stderr: '', stdout: ledger(
    ledgerHeader(6),
    ...[...causes.map((cause) => changeFrom('o/n', `unavailable: ${cause}`)), NO_ORIGIN].map((change, index) => ledgerEntry({ k: index + 1,
      card: String(201 + index), at: ledgerAt(index + 1), project: index === 5 ? 'b' : 'a', repository: index === 5 ? B : A, tabs: [index === 1 ? undescribed : PLAN_TAB],
      rationale: PLAN_RATIONALE, delivery: 'delivery unknown', change })),
  ) });

  assert.deepEqual(ledgerDigest(home, { ...process.env, PATH: tools.path }), printed('gh failed with exit 1', 'gh is not signed in to github.com',
    'gh stopped without an answer', 'GitHub gave an answer that could not be read', 'GitHub gave an answer that could not be read'));
  const noGh = ledgerTools(t, origins);
  const missing = 'gh is not installed or not on the PATH';
  assert.deepEqual(ledgerDigest(home, { ...process.env, PATH: noGh.path }), printed(missing, missing, missing, missing, missing));
});

// new behaviour
test('824 ANTI-REGRESSION: every decision Chief answers in a window reaches the morning ledger with its project, card, choice, rationale and follow-up', {
  skip: process.platform === 'win32' && 'the stand-in git and gh are shebang scripts',
}, (t) => {
  const at = chiefHome(t);
  const repair = chiefQuestion('B repair', ['Fix the parser first', 'Fix the reader first']);
  const plan = chiefQuestion('B plan', ['Keep the plan', 'Split the slice']);
  const testList = chiefQuestion('B test list', ['Keep both tests', 'Merge the two tests']);
  const backlog = chiefQuestion('B backlog', ['File both split cards in Backlog', 'Park without filing']);
  const why = { repair: 'Every ask goes through the reader.', plan: 'The plan already covers this case.',
    split: 'One test proves both, and the split has two outcomes.' };
  const put = (folder, name, record) => writeFileSync(join(folder, name), `${JSON.stringify(record)}\n`);

  // A Home's Codex job: published as the relay does, since the in-process relay reads a Codex job's live terminal through `hc`.
  const codexId = writeAsk(at.home, 't11', 1, { fields: heldJob('901', 'shop', { questions: [{ id: 'repair', ...repair }] }) });
  const codexFolder = askFolder(at.home, 't11', codexId);
  publishChief(at.state, codexFolder, JSON.parse(readFileSync(join(codexFolder, 'ask.json'), 'utf8')),
    { record: chiefRecord(codexId, { answers: { repair: { choices: ['Fix the reader first'] } }, rationale: why.repair }) });
  put(codexFolder, 'taken.json', TAKEN);
  put(codexFolder, 'end.json', { reason: 'sent-to-codex', via: 'chief' });
  const relayed = (terminalName, n, card, picks, rationale) => {
    const ask = chiefAsk(at, terminalName, n, { worktree: `/jobs/job-${card}`, card, questions: picks.map(([q]) => q) });
    assert.equal(relayedOrRefused(ask, chiefRecord(ask.id, { ...chooseEach(picks), rationale })), 'relayed', `card ${card}`);
    return ask;
  };
  put(relayed('t12', 2, '902', [[plan, 'Keep the plan']], why.plan).folder, 'taken.json', TAKEN);
  relayed('t13', 3, '903', [[testList, 'Merge the two tests'], [backlog, 'File both split cards in Backlog']], why.split);

  const oid = 'a1'.repeat(20);
  const pull = (name, number, state, mergedAt = /** @type {string | null} */ (null), commit = /** @type {string | null} */ (null)) => ({ url: `https://github.com/${name}/pull/${number}`, state, mergedAt,
    mergeCommit: commit === null ? null : { oid: commit }, isCrossRepository: false });
  const tools = ledgerTools(t, { [A]: 'https://github.com/o/n.git', [S]: 'https://github.com/o/shop.git' }, {
    'github.com/o/shop job/901': { rows: [pull('o/shop', 1, 'OPEN')] },
    'github.com/o/n job/902': { rows: [pull('o/n', 2, 'MERGED', '2026-12-16T01:00:00Z', oid)] },
    'github.com/o/n job/903': { rows: [] },
  });

  const [opening, ...answered] = chiefAudit(at.state);
  const iso = (ms) => new Date(ms).toISOString();
  // A tab as the ledger writes it, each option described as `chiefQuestion` describes it.
  const tab = (q, choice) => ({ checkpoint: `"${q.header}"`, options: q.options.map(({ label }) => `"${label}": "The job goes with ${label}"`),
    choice: `"${choice}"` });
  const entry = (k, card, fields) => ledgerEntry({ k, card, at: iso(answered[k - 1]?.at ?? 0), ...fields });
  assert.deepEqual(ledgerDigest(at.home, { ...process.env, PATH: tools.path }, CHIEF_WINDOW), { status: 0, stderr: '', stdout: ledger(
    `Chief delegation window ${CHIEF_WINDOW} from ${iso(opening.openedAt)} to ${iso(opening.until)}: 3 recorded answer attempts`,
    entry(1, '901', { project: 'shop', repository: S, tabs: [tab(repair, 'Fix the reader first')], rationale: `"${why.repair}"`,
      delivery: 'delivered', change: changeFrom('o/shop', 'pull request https://github.com/o/shop/pull/1 open, not merged') }),
    entry(2, '902', { tabs: [tab(plan, 'Keep the plan')], rationale: `"${why.plan}"`, delivery: 'taken, delivery unconfirmed',
      change: changeFrom('o/n', `pull request https://github.com/o/n/pull/2 merged at 2026-12-16T01:00:00Z, commit ${oid}`) }),
    entry(3, '903', { tabs: [tab(testList, 'Merge the two tests'), tab(backlog, 'File both split cards in Backlog')], rationale: `"${why.split}"`,
      delivery: 'not delivered', change: changeFrom('o/n', 'none found: no pull request from branch job/903'),
      followUp: "any card filed on this answer is not recorded here, so look on the project's board" }),
  ) });
});

// new behaviour
test("ANTI-REGRESSION: turning delegation off between the relay's unlocked checks and its lock leaves the ask unanswered", (t) => {
  const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  let off;
  const beforeLock = () => {
    off = spawnSync(process.execPath, [QUEUE, 'delegate', 'off', '--home', at.home], { encoding: 'utf8' });
  };
  assert.throws(() => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, choose(PLAN, 'Option A')), seams: { beforeLock } }),
    { message: `t1/${at.id}: delegation is off` });
  assert.equal(off?.status, 0, off?.stderr);
  assert.equal(JSON.parse(readFileSync(join(at.state, 'delegation.json'), 'utf8')).state, 'off');
  assert.ok(!existsSync(join(at.folder, 'answer.json')), 'no answer is published');
  assert.deepEqual(chiefAudit(at.state).map(({ event }) => event), ['opened', 'closed'], 'no answer is audited');
});

// Expectations from card #636's acceptance criterion 3 and its plan's decision 5: under the queue's write lock the relay
// refuses an ask it cannot confirm as still waiting, or a window that expired during that check, before it writes anything.
// new behaviour
test("ANTI-REGRESSION: Chief's answer to an ask that stopped waiting before the relay's lock is refused with nothing audited, charged or published", (t) => {
  const GONE = 'the question could not be confirmed as still waiting, so nothing was recorded';
  const refused = (why) => ({ outcome: `refused: ${why}`, auditChanged: false, staged: [], chiefAnswer: false });
  // What relaying `record` to the ask `at` did: its outcome and what it audited, left staged and published as Chief's.
  const attempt = (at, record, options = {}) => {
    const audit = chiefAuditText(at.state);
    let outcome = 'relayed';
    try {
      relay({ home: at.home, terminal: at.terminal, askId: at.id, record, ...options });
    } catch (error) {
      outcome = `refused: ${/** @type {Error} */ (error).message.replace(`${at.terminal}/${at.id}: `, '')}`;
    }
    const answer = join(at.folder, 'answer.json');
    return { outcome, auditChanged: chiefAuditText(at.state) !== audit, staged: readdirSync(at.folder).filter((name) => name.endsWith('.tmp')),
      chiefAnswer: existsSync(answer) && JSON.parse(readFileSync(answer, 'utf8')).by === 'chief' };
  };
  /** @type {Record<string, unknown>} */
  const outcomes = {};
  /** @type {Record<string, unknown>} */
  const expected = {};

  // What happens to the ask after the relay's unlocked checks and before its lock.
  const changes = {
    'the owner answered it': (at) => writeFileSync(join(at.folder, 'answer.json'),
      `${JSON.stringify({ format: 1, askId: at.id, by: 'panel', ...choose(PLAN, 'Option B') })}\n`),
    'a newer ask replaced it': (at) => writeAsk(at.home, at.terminal, 2, { fields: { questions: [PLAN] } }),
    'its ask was rewritten': (at) => {
      const file = join(at.folder, 'ask.json');
      const ask = JSON.parse(readFileSync(file, 'utf8'));
      ask.questions[0].options[1].description = 'Another description';
      writeFileSync(file, `${JSON.stringify(ask)}\n`);
    },
  };
  for (const [name, change] of Object.entries(changes)) {
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
    outcomes[name] = attempt(at, chiefRecord(at.id, choose(PLAN, 'Option A')), { seams: { beforeLock: () => change(at) } });
    expected[name] = refused(GONE);
  }

  // The relay reads Chief's terminal a second time once it holds the lock, so the job's tab ends the ask from inside it.
  const ended = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  let reads = 0;
  const readTerminal = () => {
    reads += 1;
    if (reads === 2) writeFileSync(join(ended.folder, 'end.json'), `${JSON.stringify(TAB)}\n`);
    return CHIEF_HC;
  };
  outcomes["the job's tab ended it inside the lock"] = attempt(ended, chiefRecord(ended.id, choose(PLAN, 'Option A')), { readTerminal });
  expected["the job's tab ended it inside the lock"] = refused(GONE);

  // A held Codex question also needs its job's terminal, which the relay reads with `hc`.
  if (process.platform !== 'win32') {
    const heldPlan = { id: 'plan-route', header: 'B plan', question: 'Which route does the plan take?', multiSelect: false,
      options: [{ label: 'Keep the route', description: 'The plan as approved' }, { label: 'Split the slice', description: 'Two smaller slices' }] };
    const heldTrim = { id: 'trim', header: 'B simplify', question: 'Remove the unused flag?', multiSelect: false,
      options: [{ label: 'Remove as proposed', description: 'Drop the flag' }, { label: 'Park the card', description: 'Stop and park it' }] };
    // A held ask of `question` in a home whose window is open, with the stand-in `hc` of its job's terminal.
    const held = (question) => {
      const { home, ask, raw, showTerminal, env } = codexJobMenuFixture(t);
      installRelease(home, [A]);
      const state = join(home, 'fabraik-queue');
      const window = openChiefWindow(state);
      const id = writeAsk(home, 't1', 1, { fields: { ...ask, questions: [question] } });
      const record = chiefRecord(id, { answers: { [question.id]: { choices: [question.options[0].label] } } });
      return { at: { home, state, terminal: 't1', id, folder: askFolder(home, 't1', id) }, record, window, raw, showTerminal, path: env.PATH ?? '',
        deadline: ask.deadline };
    };
    // Relays it in this process with `path` as its PATH, so the queue finds the stand-in `hc`.
    const attemptHeld = ({ at, record }, path, options) => {
      const before = process.env.PATH;
      process.env.PATH = path;
      try {
        return attempt(at, record, options);
      } finally {
        process.env.PATH = before;
      }
    };

    const replaced = held(heldPlan);
    const beforeLock = () => replaced.showTerminal({ ...replaced.raw, pid: replaced.raw.pid + 1 });
    outcomes["a held question's terminal process changed"] = attemptHeld(replaced, replaced.path, { seams: { beforeLock } });
    expected["a held question's terminal process changed"] = refused(GONE);

    // The window expires during the live read inside the lock: a second `hc` ahead of the fixture's logs each address it
    // is asked for, and the clock passes the window's end once the job's terminal has been read twice.
    const expiring = held(heldPlan);
    const bin = temporaryFolder(t, 'herdr-chief-expiry-bin-');
    const log = join(bin, 'reads.log');
    writeFileSync(join(bin, 'hc'), [
      '#!' + process.execPath,
      'require("node:fs").appendFileSync(' + JSON.stringify(log) + ', `${process.argv[3]}\\n`);',
      'const fixture = ' + JSON.stringify(join(expiring.path.split(delimiter)[0], 'hc')) + ';',
      'process.exit(require("node:child_process").spawnSync(fixture, process.argv.slice(2), { stdio: "inherit" }).status ?? 1);',
    ].join('\n'), { mode: 0o755 });
    const jobReads = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((address) => address === 't1').length : 0);
    const now = () => (jobReads() < 2 ? Date.now() : expiring.window.until + 1);
    outcomes['the window expired during the live read'] = attemptHeld(expiring, bin + delimiter + expiring.path, { now });
    expected['the window expired during the live read'] = refused(`the delegation window expired at ${new Date(expiring.window.until).toISOString()}`);

    // The ask's deadline passes while its record is reread under the lock, after the job's live terminal read: once the relay
    // holds the lock, which Chief's second terminal read marks, reading that ask.json moves the clock past the deadline.
    const late = held(heldPlan);
    assert.ok(late.deadline + 1 < late.window.until, 'the deadline passes well inside the window');
    const askFile = join(late.at.folder, 'ask.json');
    const { now: clock } = Date;
    const { readFileSync: read } = fs;
    let chiefReads = 0;
    let passed = false;
    const dateMock = t.mock.method(Date, 'now', () => (passed ? late.deadline + 1 : clock()));
    const readMock = t.mock.method(fs, 'readFileSync', (path, options) => {
      if (chiefReads >= 2 && path === askFile) passed = true;
      return read(path, options);
    });
    syncBuiltinESMExports();
    try {
      outcomes["a held question's deadline passed while its record was reread"] = attemptHeld(late, late.path, {
        readTerminal: () => {
          chiefReads += 1;
          return CHIEF_HC;
        },
      });
    } finally {
      readMock.mock.restore();
      dateMock.mock.restore();
      syncBuiltinESMExports();
    }
    assert.ok(passed, 'the relay reread the ask under its lock');
    expected["a held question's deadline passed while its record was reread"] = refused(GONE);

    // The control: an unchanged held question, here the trim, is relayed.
    const unchanged = held(heldTrim);
    outcomes['an unchanged held trim'] = attemptHeld(unchanged, unchanged.path);
    expected['an unchanged held trim'] = { outcome: 'relayed', auditChanged: true, staged: [], chiefAnswer: true };
  } else {
    t.diagnostic('The stand-in hc is a shebang script, so the held Codex cases are not run here');
  }

  assert.deepEqual(outcomes, expected, 'the relay records nothing for an ask that stopped waiting');
});

// new behaviour
test("ANTI-REGRESSION: turning delegation off and a job's hook taking a Chief answer are ordered by the queue lock", async (t) => {
  const hook = chiefHookHome(t);
  const recordState = () => JSON.parse(readFileSync(join(hook.state, 'delegation.json'), 'utf8')).state;
  let busy = 'the hook never took Chief answer under its lock';
  let during;
  const duringTake = () => {
    try {
      queueExports.delegateOff({ home: hook.home });
      busy = 'delegate off ran while the hook held the lock';
    } catch (error) {
      busy = /** @type {Error} */ (error).message;
    }
    during = recordState();
  };
  const taken = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [PLAN] } },
    (ask) => ({ record: chiefRecord(ask.id, choose(PLAN, 'Option A')) }), { duringTake });
  assert.deepEqual(taken.result, chiefAllow(PLAN, 'Option A'), `the hook takes Chief's answer; set aside: ${taken.setAside}`);
  assert.equal(busy, QUEUE_BUSY, 'delegate off waits out the lock the hook holds');
  assert.equal(during, 'on', 'the window stays on while the hook takes the answer');

  const from = Date.now();
  const closed = JSON.parse(String(queueExports.delegateOff({ home: hook.home })));
  const to = Date.now();
  assert.deepEqual(closed, { on: false, window: CHIEF_WINDOW, closedAt: closed.closedAt });
  assert.ok(Date.parse(closed.closedAt) >= from && Date.parse(closed.closedAt) <= to, 'the window closed once the hook let go');
  assert.equal(recordState(), 'off');
});

// new behaviour
test("ANTI-REGRESSION: a job's hook sets aside Chief's trim when the delegation window ends while the take is checked, and records no take", async (t) => {
  const hook = chiefHookHome(t);
  const { until } = JSON.parse(readFileSync(join(hook.state, 'delegation.json'), 'utf8'));
  let at = MENU_START;
  const duringTake = () => { at = until; };
  const taken = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [SIMPLIFY] } },
    (ask) => ({ record: chiefRecord(ask.id, choose(SIMPLIFY, 'Remove as proposed')) }), { duringTake, now: () => at });
  assert.equal(takenOrRefused(taken, chiefAllow(SIMPLIFY, 'Remove as proposed')), 'refused: the delegation window has expired');
});

// new behaviour
test("a Chief relay through waiting-menu and answer-menu reaches the job's waiting hook as Chief's answer", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, async (t) => {
  const home = realpathSync(releasedHome(t, [A]).home);
  const { env, run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  const { window } = JSON.parse(opened.stdout);
  // The relay runs as a child of this test's process, which the stand-in hc names as Chief's foreground process.
  const fromChief = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', env: { ...env, HC_TERMINAL_ID: 't3' } });
  /** @type {[ReturnType<typeof chiefQuestion>, string][][]} */
  const menus = [
    [[{ ...EXTRA_PASS, question: 'One finding is still open.\n\nRun one more repair pass?' }, 'Run one more pass']],
    [[chiefQuestion('B repair', ['Build the smaller design', 'Park the card']), 'Build the smaller design'],
      [chiefQuestion('B backlog', ['File both split cards in Backlog', 'Park without filing'], 'Does card 857 split in two?'), 'File both split cards in Backlog'],
      [chiefQuestion('B backlog', ['File the card', 'Close out without it'], 'Does card 857 file its follow-up card in Backlog?'), 'Close out without it']],
  ];
  for (const [index, picks] of menus.entries()) {
    const terminalName = `t${index + 1}`;
    const store = join(home, 'data', 'fabraik-asks', terminalName);
    const questions = picks.map(([q]) => q);
    let looks = 0;
    let relayed;
    const options = {
      root: home, env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: terminalName, HERDR_APP_HOME: home },
      git: chiefJobGitAtTop, hc: chiefBlockedHc, now: () => Date.now(),
      sleep: async () => {
        looks += 1;
        assert.ok(looks <= 2, 'the hook looked a third time');
        if (looks === 2) {
          writeFileSync(join(store, readdirSync(store)[0], 'end.json'), `${JSON.stringify(TAB)}\n`);
          return;
        }
        let askId;
        if (index === 0) {
          const waiting = fromChief('waiting-menu', terminalName);
          assert.equal(waiting.status, 0, waiting.stderr);
          ({ askId } = JSON.parse(waiting.stdout));
        } else {
          askId = readdirSync(store)[0];
          const forwarded = run('delegate', 'check', terminalName);
          assert.deepEqual({ status: forwarded.status, stderr: forwarded.stderr, stdout: forwarded.stdout },
            { status: 0, stderr: '', stdout: `${JSON.stringify({ window, chief: 't3', terminal: terminalName, askId, card: '857', checkpoint: 'B repair, B backlog, B backlog' })}\n` });
        }
        relayed = fromChief('answer-menu', terminalName, askId, '--answer', JSON.stringify(chiefRecord(askId, chooseEach(picks), window)));
      },
    };
    const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: home, tool_name: 'AskUserQuestion', tool_input: { questions } }, options);
    assert.equal(relayed?.status, 0, relayed?.stderr);
    assert.deepEqual(result, chiefAllowEach(picks), questions.map(({ header }) => header).join(', '));
  }
});

// new behaviour
test("answer-menu refuses a Chief answer from a terminal other than the window's Chief", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = releasedHome(t, [A]);
  const { env, run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  const { window } = JSON.parse(opened.stdout);
  const id = writeAsk(home, 't1', 1, { fields: { questions: [EXTRA_PASS] } });
  const audit = chiefAuditText(state);
  const refused = spawnSync(process.execPath, [QUEUE, 'answer-menu', 't1', id, '--answer',
    JSON.stringify(chiefRecord(id, choose(EXTRA_PASS, 'Run one more pass'), window)), '--home', home], { encoding: 'utf8', env: { ...env, HC_TERMINAL_ID: 't9' } });
  assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 1, stderr: `queue: t1/${id}: ${CALLER_NOT_CHIEF}\n` });
  assert.ok(!existsSync(join(askFolder(home, 't1', id), 'answer.json')), 'no answer is published');
  assert.equal(chiefAuditText(state), audit, 'no answer is audited');
});

function codexJobMenuFixture(t) {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const repository = join('/', 'repos', 'palette');
  const raw = {
    address: 't1', state: 'live', pid: 2401, created_ms: 1_794_999_999_000,
    foreground: { name: 'codex', pid: 2401 }, status: { state: 'working', app: 'codex' },
  };
  const terminals = (state) => [{
    ...terminal('t1', { state, app: 'codex' }, repository), pid: 2401, created_ms: 1_794_999_999_000,
  }];
  const { commandCanReadTerminal, showTerminal, run, env } = codexAnswerCommand(t, home);
  showTerminal(raw);
  const answer = (askId) => ({ format: 1, askId, by: 'panel', answers: { 'preview-confirmation': { choices: ['Yes, deliver'] } } });
  const submit = (askId) => run('answer-menu', 't1', askId, '--answer', JSON.stringify(answer(askId)));
  const now = Date.now();
  const ask = {
    role: 'job', card: '5', repository, worktree: join(repository, '.claude', 'worktrees', 'job-5'),
    toolName: 'request_user_input', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, askedAt: now - 1000, deadline: now + 60_000,
    questions: [{ id: 'preview-confirmation', question: 'Use this preview?', header: 'Preview', multiSelect: false,
      options: [{ label: 'Yes, deliver', description: 'Choose these words for the preview' }] }],
  };
  const file = (id, name) => join(askFolder(home, 't1', id), name + '.json');
  const menus = (terminalRecords) => {
    const result = run('menus', terminalList(terminalRecords));
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { home, repository, raw, terminals, commandCanReadTerminal, showTerminal, run, env, answer, submit, now, ask, file, menus };
}

test('1126 the queue answers only the current working Codex question', async (t) => {
  const { home, repository, raw, terminals, commandCanReadTerminal, showTerminal, run, answer, submit, now, ask, file, menus } = codexJobMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: ask });
  const key = 'menu:t1/' + id;
  const askFile = (name) => file(id, name);
  const read = (state) => menus(terminals(state));
  assert.equal(menuItem(read('idle'), id)?.answerable ?? false, false);
  const listed = read('working');
  const item = menuItem(listed, id);
  assert.ok(item?.answerable, 'the queue lists the live working Codex question as answerable: ' + listed.problems.join(' | '));
  assert.equal(item.deadline, ask.deadline, 'the answerable question publishes its fixture deadline');

  const merge = queueItem('merge', 5, { repository, decisionCard: 'Ship card 5.' });
  const decisions = await selectedScene([item, merge], merge.key);
  assert.ok(itemNames(decisions.render(), merge.key).includes('Put aside'), 'an ordinary question leaves the same card’s merge controls available');

  const host = await loadPanel((_program, args) => {
    if (args[1] !== 'menus' && args[1] !== 'answer-menu') return OK;
    if (args[1] === 'answer-menu' && !commandCanReadTerminal) {
      writeFileSync(askFile('answer'), JSON.stringify(answer(id)));
      return OK;
    }
    const result = run(...args.slice(1, -2));
    return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  }, {}, { lifecycle: true });
  const codexAgent = (status) => ({ ...herdrAgent('t1', status, 1), app: 'codex', program: CODEX, tab_name: 'job 5' });
  host.terminalList = terminals('idle');
  host.agentList = [codexAgent('idle')];
  host.setCache(panelCache([merge]));
  await host.started();
  assert.deepEqual(itemNames(host.render(), key), [], 'the published question waits for the working transition');

  host.terminalList = terminals('working');
  host.agentList = [codexAgent('working')];
  await host.task(() => host.render());
  const shown = host.render();
  assert.deepEqual(commandsRun(host), ['menus', 'menus']);
  assert.ok(strings(shown).includes('1 need you'));
  assert.equal(strings(shown).filter((line) => line === 'Use this preview?').length, 1, 'the question appears once');
  assert.deepEqual(host.agentOrders.at(-1), ['t1']);
  // The plan's Visual direction draws the choice as an option tile named for its card, its description under its label.
  const choice = named(shown, 'Yes, deliver for card 5');

  if (commandCanReadTerminal) {
    showTerminal({ ...raw, created_ms: raw.created_ms + 1 });
    const stale = submit(id);
    assert.equal(stale.status, 1, stale.stderr);
    assert.ok(!existsSync(askFile('answer')), 'a replacement terminal cannot receive the old answer');
    showTerminal(raw);
  }

  await host.click(choice);
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'answer-menu'), [
    queueCall('answer-menu', 't1', id, '--answer', JSON.stringify(answer(id))),
  ]);
  const sealed = readFileSync(askFile('answer'), 'utf8');
  assert.deepEqual(JSON.parse(sealed), answer(id));
  assert.deepEqual(itemNames(host.render(), key), []);
  await pressHandled(host);
  assert.ok(strings(host.render()).includes('Answer queued'));
  assert.ok(!strings(host.render()).includes('Sent to Codex'));
  if (commandCanReadTerminal) {
    const duplicate = run('answer-menu', 't1', id, '--answer',
      JSON.stringify({ ...answer(id), answers: { 'preview-confirmation': { text: 'Something else' } } }));
    assert.equal(duplicate.status, 1, duplicate.stderr);
    assert.equal(readFileSync(askFile('answer'), 'utf8'), sealed, 'the first answer stays intact');
  }

  writeFileSync(askFile('end'), JSON.stringify({ reason: 'sent-to-codex', via: 'panel' }));
  await host.batch(ASKS_FOLDER, [askFile('end')]);
  const handled = host.render();
  assert.ok(strings(handled).includes('Running'));
  assert.ok(strings(handled).includes('Sent to Codex'));
  assert.ok(!strings(handled).includes('Answer queued'));
  assert.deepEqual(itemNames(handled, key), []);
  await host.panel.close();

  for (const [why, { number, ...change }] of Object.entries({
    expired: { number: 2, deadline: now },
    'dead waiter': { number: 3, pid: GONE_PID },
  })) {
    const invalid = writeAsk(home, 't1', number, { fields: { ...ask, askedAt: now + number, ...change } });
    assert.equal(menuItem(read('working'), invalid)?.answerable ?? false, false, why);
    if (commandCanReadTerminal) {
      const refused = submit(invalid);
      assert.equal(refused.status, 1, refused.stderr);
      assert.ok(!existsSync(join(askFolder(home, 't1', invalid), 'answer.json')), why);
    }
  }
});

// new behaviour
// new behaviour: a running session whose held question is answered stays a plain Running row; its receipt is drawn once, in Handled.
test('a running session whose held question is answered stays a plain Running row', async (t) => {
  const { home, repository, terminals, commandCanReadTerminal, run, answer, ask, file, menus } = codexJobMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: ask });
  const key = 'menu:t1/' + id;
  assert.ok(menuItem(menus(terminals('working')), id)?.answerable, 'the held question is answerable while Codex works');
  const merge = queueItem('merge', 5, { repository, decisionCard: 'Ship card 5.' });
  const host = await loadPanel((_program, args) => {
    if (args[1] !== 'menus' && args[1] !== 'answer-menu') return OK;
    if (args[1] === 'answer-menu' && !commandCanReadTerminal) {
      writeFileSync(file(id, 'answer'), JSON.stringify(answer(id)));
      return OK;
    }
    const result = run(...args.slice(1, -2));
    return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  }, {}, { lifecycle: true });
  host.terminalList = terminals('working');
  host.agentList = [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX, tab_name: 'job 5' }];
  host.setCache(panelCache([merge]));
  await host.started();
  await host.task(() => host.render());
  // The plan's Visual direction draws the choice as an option tile named "<label> for <reference>".
  await host.click(named(host.render(), 'Yes, deliver for card 5'));
  await pressHandled(host);
  const tree = host.render();
  const drawn = strings(tree);
  assert.ok(drawn.includes('Running'), `the session runs: ${drawn.join(' | ')}`);
  assert.deepEqual(itemNames(tree, key), [], 'the Running row offers no answer');
  assert.equal(drawn.filter((line) => line === 'Answer queued').length, 1, `the receipt is drawn once, in Handled, not again under Running: ${drawn.join(' | ')}`);
  assert.deepEqual(host.agentOrders.at(-1), ['t1'], 'the running session stays in the agent order');
  await host.panel.close();
});

test('1126 the Codex receipt stays sent after terminal replacement', (t) => {
  const { home, ask, answer, submit, commandCanReadTerminal, terminals, menus, file } = codexJobMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: ask });
  if (commandCanReadTerminal) {
    const accepted = submit(id);
    assert.equal(accepted.status, 0, accepted.stderr);
  } else {
    writeFileSync(file(id, 'answer'), JSON.stringify(answer(id)));
  }
  writeFileSync(file(id, 'end'), JSON.stringify({ reason: 'sent-to-codex', via: 'panel' }));
  const live = terminals('working');
  const replaced = [{ ...live[0], created_ms: live[0].created_ms + 1 }];
  const delivery = (records) => menuItem(menus(records), id)?.delivery;
  assert.deepEqual({
    live: delivery(live), replaced: delivery(replaced), gone: delivery([]),
  }, {
    live: 'sent-to-codex', replaced: 'sent-to-codex', gone: 'sent-to-codex',
  });
});

// new behaviour
test('1126 the Codex queue refuses multiply linked records', (t) => {
  const { home, ask, answer, submit, commandCanReadTerminal, terminals, menus, file } = codexJobMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: ask });
  const read = (askId) => menuItem(menus(terminals('working')), askId);
  assert.equal(read(id)?.answerable, true, 'the ask is valid before adding another link');
  linkSync(file(id, 'ask'), join(home, 'linked-ask.json'));
  const answerable = read(id)?.answerable ?? false;
  const submitted = commandCanReadTerminal ? submit(id) : undefined;
  const wroteAnswer = existsSync(file(id, 'answer'));

  const receiptId = askIdOf(2);
  writeAsk(home, 't1', 2, { fields: { ...ask, askedAt: ask.askedAt + 1 }, files: { answer: answer(receiptId) } });
  const stagedAnswer = file(receiptId, 'staged-answer');
  linkSync(file(receiptId, 'answer'), stagedAnswer);
  assert.equal(read(receiptId)?.delivery, 'queued', 'a staged answer remains queued before the hook records delivery');
  writeFileSync(file(receiptId, 'end'), JSON.stringify({ reason: 'sent-to-codex', via: 'panel' }));
  const settledLinkedAnswer = menus(terminals('working'));
  const sentWithLinkedAnswer = menuItem(settledLinkedAnswer, receiptId)?.delivery === 'sent-to-codex';
  assert.ok(settledLinkedAnswer.problems.some((problem) => problem.includes(`Waiting menu t1/${receiptId}:`)
    && problem.includes('answer.json has another link')), 'the linked answer diagnostic names this ask and its extra link');
  rmSync(stagedAnswer);
  assert.equal(read(receiptId)?.delivery, 'sent-to-codex', 'a settled single-link answer supports the receipt');
  linkSync(file(receiptId, 'end'), join(home, 'linked-end.json'));
  assert.deepEqual({
    answerable,
    submission: submitted?.status,
    wroteAnswer,
    sentWithLinkedAnswer,
    sent: read(receiptId)?.delivery === 'sent-to-codex',
  }, {
    answerable: false,
    submission: commandCanReadTerminal ? 1 : undefined,
    wroteAnswer: false,
    sentWithLinkedAnswer: false,
    sent: false,
  }, submitted?.stderr ?? '');
});

// new behaviour
test('1126 the Codex queue refuses tied newest questions', (t) => {
  const seen = [false, true].map((deadSibling) => {
    const { home, ask, submit, commandCanReadTerminal, terminals, menus, file } = codexJobMenuFixture(t);
    const first = writeAsk(home, 't1', 1, { fields: deadSibling ? { ...ask, pid: GONE_PID } : ask });
    const second = writeAsk(home, 't1', 2, { fields: ask });
    const listed = menus(terminals('working'));
    return [first, second].map((id) => ({
      answerable: menuItem(listed, id)?.answerable ?? false,
      submission: commandCanReadTerminal ? submit(id).status : undefined,
      wroteAnswer: existsSync(file(id, 'answer')),
    }));
  });
  const refused = { answerable: false, submission: process.platform === 'win32' ? undefined : 1, wroteAnswer: false };
  assert.deepEqual(seen, [[refused, refused], [refused, refused]]);
});

test('1126 the queue uses the Codex Coordinator foreground generation', async (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const repository = temporaryFolder(t, 'herdr-queue-repository-');
  const { commandCanReadTerminal, showTerminal, run } = codexAnswerCommand(t, home);
  const live = {
    address: 't1', state: 'live', pid: 5180, created_ms: 1_794_999_999_000,
    foreground: { pid: 6080, name: process.platform === 'win32' ? 'node.exe' : 'codex' },
    status: { state: 'working', app: 'codex' },
  };
  const replaced = { ...live, foreground: { ...live.foreground, pid: 6081 } };
  const sameOuterPid = { ...replaced, pid: 6080 };
  const core = ({ status, ...record }) => ({ ...terminal(record.address, status, repository), ...record });
  const at = Date.now();
  const question = {
    role: 'coordinator', card: undefined, repository, worktree: repository, toolName: 'request_user_input',
    terminalPid: 6080, terminalCreatedMs: 1_794_999_999_000, askedAt: at - 1000, deadline: at + 60_000,
    questions: [{ id: 'palette', question: 'Use blue?', header: 'Palette', multiSelect: false, options: [{ label: 'Blue', description: 'Cool colours' }] }],
  };
  const id = writeAsk(home, 't1', 1, { fields: question });
  const answer = { format: 1, askId: id, by: 'panel', answers: { palette: { choices: ['Blue'] } } };
  const relayId = askIdOf(2);
  writeAsk(home, 't2', 2, { fields: question, files: {
    answer: { ...answer, askId: relayId, by: 'coordinator' }, end: { reason: 'sent-to-codex', via: 'coordinator' },
  } });
  // Keep the relay receipt independently observable even if split-PID admission is broken.
  const relayed = { ...live, address: 't2', pid: 6080 };
  const menus = (raw) => {
    const result = run('menus', terminalList([core(raw), core(relayed)]));
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const valid = menus(live);
  const stale = menus(replaced);
  const outer = menus(sameOuterPid);
  const count = (document) => document.items.filter((item) => item.askId === id && item.answerable).length;
  assert.deepEqual({
    liveForeground: count(valid),
    changedForeground: count(stale),
    rawPidMatchesOldForeground: count(outer),
    relayReceipt: menuItem(valid, relayId)?.delivery,
  }, {
    liveForeground: 1, changedForeground: 0, rawPidMatchesOldForeground: 0, relayReceipt: 'sent-to-codex',
  }, valid.problems.join(' | '));

  const host = await loadPanel((_program, args) => {
    if (args[1] !== 'menus') return OK;
    const result = run(...args.slice(1, -2));
    return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  }, {}, { lifecycle: true });
  host.terminalList = [core(live)];
  host.agentList = [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX, tab_name: 'Coordinator' }];
  await host.started();
  const shown = host.render();
  assert.equal(strings(shown).filter((line) => line === 'Use blue?').length, 1);
  // The plan's Visual direction draws the choice as an option tile named "<label> for <reference>".
  assert.ok(named(shown, `Blue for ${basename(repository)} Coordinator`).elementId.endsWith(`-menu:t1/${id}`), 'the Blue tile answers this ask');
  await host.panel.close();

  if (commandCanReadTerminal) {
    const file = join(askFolder(home, 't1', id), 'answer.json');
    const submit = () => run('answer-menu', 't1', id, '--answer', JSON.stringify(answer));
    for (const raw of [replaced, sameOuterPid]) {
      showTerminal(raw);
      const refused = submit();
      assert.equal(refused.status, 1, refused.stderr);
      assert.match(refused.stderr, /live terminal generation no longer matches/);
      assert.ok(!existsSync(file), 'the changed foreground cannot receive the old answer');
    }
    showTerminal(live);
    const accepted = submit();
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), answer);
  }
});

// An Antigravity Coordinator's hook-held `ask_question`, built by hand in the format the Antigravity question hook writes:
// tool `ask_question`, role `coordinator`, the root as worktree and repository, the foreground generation and a deadline,
// each question with id `q<n>`, header `Question <n>`, a boolean multiSelect and one label per option. The expected
// outcomes follow the Codex fixtures above and herdr-lead.md's answer contract, never the queue's output.
const ANTIGRAVITY_PROGRAM = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true };
const PALETTE = {
  id: 'q1', question: 'Which palette should the site use?', header: 'Question 1', multiSelect: false,
  options: [{ label: 'Blue' }, { label: 'Green' }],
};
const PAGES = {
  id: 'q2', question: 'Which pages get the new palette?', header: 'Question 2', multiSelect: true,
  options: [{ label: 'Home' }, { label: 'Blog' }, { label: 'Docs' }],
};

function antigravityMenuFixture(t) {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const repository = join('/', 'repos', 'palette');
  const raw = {
    address: 't1', state: 'live', pid: 5180, created_ms: 1_794_999_999_000,
    foreground: { name: 'agy', pid: 6080 }, status: { state: 'working', app: 'antigravity' },
  };
  const core = ({ status, ...record }) => ({ ...terminal(record.address, status, repository), ...record });
  const { showTerminal, run } = codexAnswerCommand(t, home);
  showTerminal(raw);
  const now = Date.now();
  const ask = {
    role: 'coordinator', card: undefined, repository, worktree: repository, toolName: 'ask_question',
    terminalPid: 6080, terminalCreatedMs: 1_794_999_999_000, askedAt: now - 1000, deadline: now + 60_000, questions: [PALETTE],
  };
  const answer = (askId) => ({ format: 1, askId, by: 'panel', answers: { q1: { choices: ['Blue'] } } });
  const file = (id, name) => join(askFolder(home, 't1', id), name + '.json');
  const menus = (records) => {
    const result = run('menus', terminalList(records.map(core)));
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { home, repository, raw, core, showTerminal, run, ask, answer, file, menus };
}

// new behaviour
test("1213 a working Antigravity Coordinator's question shows in the Inbox under the project and Coordinator", async (t) => {
  const { home, raw, core, run, ask, menus } = antigravityMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: ask });
  const key = 'menu:t1/' + id;
  const listed = menus([raw]);
  assert.ok(menuItem(listed, id)?.answerable, 'the queue lists the working Antigravity Coordinator question as answerable: ' + listed.problems.join(' | '));

  // `read` gives what the panel's `menus` run prints, from the arguments the panel passed.
  const drawn = async (live, read) => {
    const host = await loadPanel((_program, args) => {
      if (args[1] !== 'menus') return OK;
      const result = read(args);
      return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
    }, {}, { lifecycle: true });
    host.terminalList = [core(live)];
    host.agentList = [{ ...herdrAgent('t1', 'working', 1), app: 'antigravity', program: ANTIGRAVITY_PROGRAM, space_name: 'palette', tab_name: 'Coordinator' }];
    host.setCache(panelCache([]));
    await host.started();
    const tree = host.render();
    await host.panel.close();
    return tree;
  };

  const shown = await drawn(raw, (args) => run(...args.slice(1, -2)));
  assert.ok(strings(shown).includes('1 need you'), strings(shown).join(' | '));
  const card = cardOf(shown, key);
  assert.ok(strings(card).includes('palette Coordinator') && !strings(card).includes('Antigravity'),
    `the card names the repository's Coordinator and spells no runtime out: ${strings(card).join(' | ')}`);
  assert.deepEqual(agentMarksIn(card), [{ kind: 'image', path: 'icons/antigravity.svg', label: 'Antigravity' }], 'and marks its program by icon, labelled with its name');
  assert.equal(strings(card).filter((line) => line === PALETTE.question).length, 1, 'the question appears once');
  for (const choice of ['Blue', 'Green']) assert.equal(controlName(buttonOf(shown, key, choice)), choice);
  assert.equal(nodesOf(card, 'input').length, 1, 'the card holds one answer box');

  // The queue's read stays the one taken while the terminal reported Antigravity, so only the panel's own check of the live
  // terminal's app decides whether the ask is drawn once that terminal reports Codex.
  const codex = await drawn({ ...raw, status: { state: 'working', app: 'codex' } }, () => run('menus', terminalList([core(raw)])));
  assert.deepEqual(itemButtons(codex, key), [], 'no answer controls for the ask once the terminal reports Codex');
  assert.ok(!strings(codex).includes(PALETTE.question), 'the question is not drawn');
  assert.ok(!strings(codex).includes('1 need you'), strings(codex).join(' | '));
});

// new behaviour
test('1213 answer-menu queues a valid Antigravity answer and refuses a mismatched ask, generation or app', {
  skip: process.platform === 'win32' && 'the stand-in hc that answer-menu reads the live terminal through is a shebang script',
}, (t) => {
  const { home, repository, raw, showTerminal, run, ask, file } = antigravityMenuFixture(t);
  const id = writeAsk(home, 't1', 1, { fields: { ...ask, questions: [PALETTE, PAGES] } });
  const valid = { format: 1, askId: id, by: 'panel', answers: { q1: { choices: ['Blue'] }, q2: { choices: ['Home', 'Docs'] } } };
  const submit = (at, askId, record) => run('answer-menu', at, askId, '--answer', JSON.stringify(record));
  const refusals = {
    'another askId': { record: { ...valid, askId: askIdOf(2) }, cause: /the answer names another ask/ },
    'a changed pid': { live: { ...raw, foreground: { ...raw.foreground, pid: 6081 } }, cause: /live terminal generation no longer matches/ },
    'a changed created time': { live: { ...raw, created_ms: raw.created_ms + 1 }, cause: /live terminal generation no longer matches/ },
    'a Codex report': { live: { ...raw, status: { state: 'working', app: 'codex' } }, cause: /no longer reports a working/ },
  };
  for (const [why, { record = valid, live = raw, cause }] of Object.entries(refusals)) {
    showTerminal(live);
    const refused = submit('t1', id, record);
    assert.equal(refused.status, 1, `${why}: ${refused.stderr}`);
    assert.match(refused.stderr, cause, why);
    assert.ok(!existsSync(file(id, 'answer')), why);
  }

  showTerminal(raw);
  const accepted = submit('t1', id, valid);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.deepEqual(JSON.parse(readFileSync(file(id, 'answer'), 'utf8')), valid, 'the valid answer is queued for the hook');

  const job = writeAsk(home, 't2', 3, { fields: { ...ask, role: 'job', card: '5', worktree: join(repository, '.claude', 'worktrees', 'job-5') } });
  const refused = submit('t2', job, { ...valid, askId: job, answers: { q1: { choices: ['Blue'] } } });
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /no such waiting ask/, 'an ask_question from a job is no question the queue answers');
  assert.ok(!existsSync(join(askFolder(home, 't2', job), 'answer.json')));

  // A held ask's toolName must be a string: an array naming it is no Antigravity question, though it coerces to the key.
  const malformed = antigravityMenuFixture(t);
  const arrayId = writeAsk(malformed.home, 't1', 1, { fields: { ...malformed.ask, toolName: ['ask_question'] } });
  assert.equal(menuItem(malformed.menus([malformed.raw]), arrayId), undefined, 'an ask whose toolName is an array is not shown');
  const arrayRefused = malformed.run('answer-menu', 't1', arrayId, '--answer', JSON.stringify({ ...valid, askId: arrayId, answers: { q1: { choices: ['Blue'] } } }));
  assert.equal(arrayRefused.status, 1, arrayRefused.stderr);
  assert.ok(!existsSync(malformed.file(arrayId, 'answer')), 'its answer is not queued');
});

// new behaviour
test('1213 an expired or ended Antigravity question is not answerable', (t) => {
  const observed = {};
  const cases = {
    'past deadline': { fields: { deadline: Date.now() - 1 } },
    ended: { fields: { pid: GONE_PID }, ended: true },
    'hook gone': { fields: { pid: GONE_PID } },
    'Esc in the tab': { fields: { pid: GONE_PID }, state: 'idle' },
  };
  for (const [why, { fields, ended, state = 'working' }] of Object.entries(cases)) {
    const { home, raw, showTerminal, run, ask, answer, menus } = antigravityMenuFixture(t);
    const live = { ...raw, status: { state, app: 'antigravity' } };
    showTerminal(live);
    const files = ended ? { answer: answer(askIdOf(1)), taken: TAKEN, end: { reason: 'sent-to-antigravity', via: 'panel' } } : {};
    const id = writeAsk(home, 't1', 1, { fields: { ...ask, ...fields }, files });
    const waiting = run('waiting-menu', 't1');
    observed[why] = {
      offered: menuItem(menus([live]), id)?.answerable ?? false,
      waitingMenu: waiting.status,
      typingClause: waiting.stderr.trimEnd().endsWith('; the relay allows typing into the job'),
    };
  }
  const refused = (typingClause) => ({ offered: false, waitingMenu: 1, typingClause });
  assert.deepEqual(observed, {
    'past deadline': refused(false),
    ended: refused(true),
    'hook gone': refused(true),
    'Esc in the tab': refused(true),
  }, 'none is answerable, and once its hook is gone the relay may type into the tab');
});

// new behaviour
test('1213 the Antigravity receipt reads Sent to Antigravity only from its own handoff', async (t) => {
  const handoffs = {
    own: { reason: 'sent-to-antigravity', via: 'panel' },
    codex: { reason: 'sent-to-codex', via: 'panel' },
    'wrong via': { reason: 'sent-to-antigravity', via: 'coordinator' },
  };
  const observed = {};
  for (const [why, end] of Object.entries(handoffs)) {
    const { home, raw, ask, answer, menus } = antigravityMenuFixture(t);
    const id = writeAsk(home, 't1', 1, { fields: { ...ask, pid: GONE_PID }, files: { answer: answer(askIdOf(1)), taken: TAKEN, end } });
    const item = menuItem(menus([raw]), id);
    // An answered ask is drawn under Handled today and an undelivered one under Waiting, so both lists are read.
    const lines = [];
    if (item !== undefined) {
      const host = await itemScene([item]);
      await openHandled(host);
      lines.push(...strings(host.render()));
      await openWaiting(host);
      lines.push(...strings(host.render()));
    }
    observed[why] = {
      delivery: item?.delivery,
      sentToAntigravity: lines.includes('Sent to Antigravity'),
      sentToCodex: lines.includes('Sent to Codex'),
    };
  }
  assert.deepEqual(observed, {
    own: { delivery: 'sent-to-antigravity', sentToAntigravity: true, sentToCodex: false },
    codex: { delivery: 'undelivered', sentToAntigravity: false, sentToCodex: false },
    'wrong via': { delivery: 'undelivered', sentToAntigravity: false, sentToCodex: false },
  });
});

// new behaviour
test('1213 the waiting-menu typing clause follows a Sent to Antigravity handoff only from the panel', (t) => {
  const handoffs = {
    own: { reason: 'sent-to-antigravity', via: 'panel' },
    codex: { reason: 'sent-to-codex', via: 'panel' },
    'wrong via': { reason: 'sent-to-antigravity', via: 'coordinator' },
  };
  const observed = {};
  for (const [why, end] of Object.entries(handoffs)) {
    const { home, raw, showTerminal, run, ask, answer } = antigravityMenuFixture(t);
    showTerminal(raw);
    writeAsk(home, 't1', 1, { fields: { ...ask, pid: GONE_PID }, files: { answer: answer(askIdOf(1)), taken: TAKEN, end } });
    observed[why] = run('waiting-menu', 't1').stderr.trimEnd().endsWith('; the relay allows typing into the job');
  }
  assert.deepEqual(observed, { own: true, codex: false, 'wrong via': false });
});

// The coordinator holds only the job's terminal: `waiting-menu` tells it the ask and `answer-menu` built from that output alone
// answers the real hook, which returns the owner's words as the answer to the question.
test("a coordinator relay through waiting-menu and answer-menu reaches the job's waiting hook", async (t) => {
  const home = temporaryFolder(t, 'herdr-relay-');
  const colour = { ...COLOUR, header: 'Owner' };
  const WORDS = "it's the green one, please";
  let clock = MENU_START;
  let looks = 0;
  const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: home, tool_name: 'AskUserQuestion', tool_input: { questions: [colour] } }, {
    root: home, env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: home },
    git: () => { throw new Error('the relay folder is no checkout'); },
    hc: async () => ({ code: 0, stdout: JSON.stringify({ status: { state: 'blocked' } }), stderr: '' }),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      looks += 1;
      assert.ok(looks <= 5, 'the hook looked a sixth time');
      if (looks > 1) return;
      const waiting = spawnSync(process.execPath, [QUEUE, 'waiting-menu', 't1', '--home', home], { encoding: 'utf8' });
      assert.equal(waiting.status, 0, waiting.stderr);
      const { askId, questions } = JSON.parse(waiting.stdout);
      const answer = { format: 1, askId, by: 'coordinator', answers: { [questions[0].question]: { text: WORDS } } };
      // The argument as the relay instruction writes it: the JSON in single quotes with each `'` written `'\''`, which a shell
      // delivers as one argument. Windows has no such shell, so there the JSON is the one argument.
      const quoted = `'${JSON.stringify(answer).replaceAll("'", "'\\''")}'`;
      const answered = process.platform === 'win32'
        ? spawnSync(process.execPath, [QUEUE, 'answer-menu', 't1', askId, '--answer', JSON.stringify(answer), '--home', home], { encoding: 'utf8' })
        : spawnSync('sh', ['-c', `exec "$0" "$1" answer-menu t1 ${askId} --answer ${quoted} --home "$2"`, process.execPath, QUEUE, home], { encoding: 'utf8' });
      assert.equal(answered.status, 0, answered.stderr);
    },
  });
  assert.deepEqual(result, {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: { behavior: 'allow', updatedInput: { questions: [colour], answers: { [colour.question]: WORDS } } },
    },
  });
});

// new behaviour: card #326. A refresh never shows notification evidence, so it asks each collector to omit it; a
// notification tick needs it, so it never passes the setting on, even when its own environment holds it. Oracle: the
// plan's S3 design, the setting each collector run held as the recording reader saw it.
test('a refresh asks each collector to omit notifications and a notification tick never does, even when the panel inherits the setting', { skip: process.platform !== 'linux' && 'notification flock, private modes and directory sync require Linux' }, (t) => {
  const route = homeRoute(t);
  const homeCalls = join(route.base, 'home-calls.jsonl');
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(homeCalls,
    { own: route.documents.own, projects: route.roster, enrolled: route.documents.enrolled }));
  const { home } = releasedHome(t, [route.homeRepository]);
  const account = join(route.base, 'account');
  const trustedDirectory = join(route.base, 'sender');
  const configHome = join(route.base, 'config');
  const stateHome = join(route.base, 'state');
  for (const path of [account, trustedDirectory, join(configHome, 'fabraik'), stateHome]) mkdirSync(path, { recursive: true, mode: 0o700 });
  writeFileSync(join(configHome, 'fabraik', 'notifications.json'), JSON.stringify({ format: 1, login: 'owner', claudeConfigDir: account,
    trustedDirectory, morning: { time: '08:00', timeZone: 'Europe/London' } }), { mode: 0o600 });
  const { FABRAIK_QUEUE_NOTIFICATIONS: _setting, ...clean } = process.env;
  const env = { ...clean, XDG_CONFIG_HOME: configHome, XDG_STATE_HOME: stateHome };
  const queue = (setting, ...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home],
    { encoding: 'utf8', env: setting === undefined ? env : { ...env, FABRAIK_QUEUE_NOTIFICATIONS: setting } });

  const refreshed = queue(undefined, 'refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const refreshSettings = recordedSettings(homeCalls);
  assert.ok(refreshSettings.length >= 2, 'the Home and its enrolled clone were each read');
  assert.deepEqual([...new Set(refreshSettings)], ['omit'], 'each collector is asked to omit notifications');

  const initialized = queue(undefined, 'notify', '--initialize');
  assert.equal(initialized.status, 0, initialized.stderr);
  rmSync(homeCalls);
  // The stub carries no notifications, so the tick ends unavailable; what it read is already recorded.
  queue('omit', 'notify');
  const notifySettings = recordedSettings(homeCalls);
  assert.ok(notifySettings.length >= 2, 'the tick read each collector');
  assert.deepEqual([...new Set(notifySettings)], [null], 'no collector is asked to omit, whatever the panel inherited');
});

// Expectations from card #368's plan, slice 3 and decision 4: what `delegate check` prints for the Coordinator to forward and
// the refusals it keeps. Chief's terminal and process are the ones the stand-in hc and this test's process give.
// new behaviour
test('delegate check names the window and a waiting Class-B ask, and refuses a replaced Chief, a closed window or a Class-A ask', {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = releasedHome(t, [A]);
  const { showChief, run } = codexAnswerCommand(t, home);
  const recordFile = join(state, 'delegation.json');
  const until = new Date(Date.now() + 8 * HOUR_MS).toISOString();
  const open = () => {
    const opened = run('delegate', 'on', 't3', until);
    assert.equal(opened.status, 0, opened.stderr);
    return JSON.parse(opened.stdout).window;
  };
  const checked = (terminal, expected) => {
    const result = run('delegate', 'check', terminal);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, `${JSON.stringify(expected)}\n`);
  };
  const refused = (terminal, why) => {
    const result = run('delegate', 'check', terminal);
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.startsWith('queue: ') && result.stderr.includes(why), result.stderr);
  };
  const id = writeAsk(home, 't1', 1, { fields: { questions: [EXTRA_PASS] } });
  writeAsk(home, 't2', 1);
  // existing behaviour: a plan ask that carries a valid Class-B question, card and checkout is still no job question.
  writeAsk(home, 't4', 1, { fields: { kind: 'plan', toolName: 'ExitPlanMode', plan: 'Ship it.', questions: [EXTRA_PASS] } });

  const first = open();
  checked('t1', { window: first, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B extra pass' });

  // A later window names the same waiting ask under its own id.
  assert.equal(run('delegate', 'off').status, 0);
  const second = open();
  assert.notEqual(second, first);
  checked('t1', { window: second, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B extra pass' });

  // A replaced Chief terminal, then a replaced Chief process in the same terminal.
  showChief({ ...CHIEF_TERMINAL, created_ms: CHIEF_TERMINAL.created_ms + 1 });
  refused('t1', CHIEF_TERMINAL_CHANGED);
  showChief(CHIEF_TERMINAL);
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  writeFileSync(recordFile, JSON.stringify({ ...record, chief: { ...record.chief, start: `${record.chief.start}1` } }));
  refused('t1', CHIEF_PROCESS_GONE);
  writeFileSync(recordFile, JSON.stringify(record));
  checked('t1', { window: second, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B extra pass' });

  // A Chief process that is live and recorded but runs outside Chief's terminal's own process forwards nothing.
  showChief({ ...CHIEF_TERMINAL, pid: 1 });
  refused('t1', CHIEF_PROCESS_GONE);
  showChief(CHIEF_TERMINAL);
  checked('t1', { window: second, chief: 't3', terminal: 't1', askId: id, card: '857', checkpoint: 'B extra pass' });

  // A Class-A ask is not forwarded.
  refused('t2', '');
  refused('t4', 'Chief answers only a Class-B checkpoint, and this is no job question');

  // A closed window forwards nothing.
  assert.equal(run('delegate', 'off').status, 0);
  refused('t1', '');
});

// Expectations from card #368's plan, slice 4 and decision 9, as the coordinator settled them, and card #464's plan for the
// header's words: the digest's header (the count of recorded answer attempts pluralised, withdrawn attempts counted,
// every time as an ISO string of the stored milliseconds) and, from card #489's output contract, one numbered entry per
// answered ask in audit order, each with what the runtime's own receipt proves. Audit lines are written as `delegate on` and
// the relay write them; the answers' bytes are the ones their audited hash covers.
// new behaviour
test("the morning digest reports each window's Chief answers with their runtime delivery receipt, keeps an earlier window reportable and fails loudly on an invalid audit", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = releasedHome(t, [A]);
  const { run } = codexAnswerCommand(t, home);
  const iso = (ms) => new Date(ms).toISOString();
  const [W0, W1, W2] = ['a0', 'a1', 'b2'].map((pair) => pair.repeat(16));
  const base = Date.UTC(2026, 11, 14, 22, 0, 0);
  const minute = (n) => base + n * 60_000;
  const window = (id, from, to) => ({ event: 'opened', window: id, chief: CHIEF, openedAt: minute(from), until: minute(to) });

  // One answer as the relay publishes it: the Chief record's exact bytes, which the audited hash covers.
  const answerBytes = (askId, q, label) => `${JSON.stringify(chiefRecord(askId, choose(q, label), W1))}\n`;
  const audited = (window_, n, askId, q, label, bytes) => appendChiefAudit(state, { event: 'answered', window: window_, at: minute(n), askId,
    terminal: 't1', repository: A, worktree: join(A, 'job-857'), card: '857', checkpoint: q.header, label, answer: sha256(bytes) });
  const ask = (n, q, files, fields) => writeAsk(home, 't1', n, { fields: { questions: [q], ...fields }, files });
  // A Codex ask of SIMPLIFY as the Codex hook holds it.
  const heldCodex = { role: 'job', toolName: 'request_user_input', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000,
    deadline: MENU_START + 86_340_000 };
  const codexSimplify = { id: 'simplify', ...SIMPLIFY };
  const [delivered, codex, taken, withdrawn, waiting] = [1, 2, 3, 4, 5].map(askIdOf);
  const forClaude = (n, q, label, files) => {
    const bytes = answerBytes(askIdOf(n), q, label);
    ask(n, q, { answer: bytes, ...files });
    return bytes;
  };

  appendChiefAudit(state, window(W0, 0, 60));
  appendChiefAudit(state, { event: 'closed', window: W0, at: minute(30) });
  appendChiefAudit(state, window(W1, 100, 700));
  const deliveredBytes = forClaude(1, EXTRA_PASS, 'Run one more pass', { taken: TAKEN, end: DELIVERED });
  audited(W1, 110, delivered, EXTRA_PASS, 'Run one more pass', deliveredBytes);
  const codexBytes = answerBytes(codex, SIMPLIFY, 'Remove as proposed');
  ask(2, codexSimplify, { answer: codexBytes, taken: TAKEN, end: { reason: 'sent-to-codex', via: 'chief' } }, heldCodex);
  audited(W1, 120, codex, SIMPLIFY, 'Remove as proposed', codexBytes);
  const takenBytes = forClaude(3, TRADE_OFF, 'Option A', { taken: TAKEN });
  audited(W1, 130, taken, TRADE_OFF, 'Option A', takenBytes);
  // existing behaviour: a Codex receipt with another `via`, or none, is not the receipt the runtime writes for Chief's answer.
  for (const { n, end } of [{ n: 6, end: { reason: 'sent-to-codex', via: 'panel' } }, { n: 7, end: { reason: 'sent-to-codex' } }]) {
    const bytes = answerBytes(askIdOf(n), SIMPLIFY, 'Remove as proposed');
    ask(n, codexSimplify, { answer: bytes, taken: TAKEN, end }, heldCodex);
    audited(W1, 125 + n, askIdOf(n), SIMPLIFY, 'Remove as proposed', bytes);
  }
  // The withdrawn attempt was audited and its link failed, so the ask holds no answer.
  ask(4, EXTRA_PASS, {});
  audited(W1, 140, withdrawn, EXTRA_PASS, 'Run one more pass', answerBytes(withdrawn, EXTRA_PASS, 'Run one more pass'));
  appendChiefAudit(state, { event: 'withdrawn', window: W1, askId: withdrawn, at: minute(141) });
  // Ask A was forwarded in W1 and stays waiting there; W2 answers it.
  ask(5, EXTRA_PASS, {});
  appendChiefAudit(state, { event: 'closed', window: W1, at: minute(300) });
  appendChiefAudit(state, window(W2, 400, 900));
  const lateBytes = answerBytes(waiting, EXTRA_PASS, 'Run one more pass').replace(W1, W2);
  writeFileSync(join(askFolder(home, 't1', waiting), 'answer.json'), lateBytes);
  writeFileSync(join(askFolder(home, 't1', waiting), 'taken.json'), JSON.stringify(TAKEN));
  writeFileSync(join(askFolder(home, 't1', waiting), 'end.json'), JSON.stringify(DELIVERED));
  audited(W2, 410, waiting, EXTRA_PASS, 'Run one more pass', lateBytes);

  const entry = (k, n, checkpoint, label, delivery) => legacyEntry(k, iso(minute(n)), checkpoint, label, delivery);
  const printed = (result, header, ...entries) => {
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, ledger(header, ...entries));
  };

  // The newest window by default.
  printed(run('delegate', 'digest'),
    `Chief delegation window ${W2} from ${iso(minute(400))} to ${iso(minute(900))}: 1 recorded answer attempt`,
    entry(1, 410, 'B extra pass', 'Run one more pass', 'delivered'));
  // An earlier window by its id: its answers in audit order, its withdrawn attempt, and no entry for the ask it left waiting.
  printed(run('delegate', 'digest', W1),
    `Chief delegation window ${W1} from ${iso(minute(100))} to ${iso(minute(700))}, closed at ${iso(minute(300))}: 6 recorded answer attempts`,
    entry(1, 110, 'B extra pass', 'Run one more pass', 'delivered'),
    entry(2, 120, 'B simplify', 'Remove as proposed', 'delivered'),
    entry(3, 130, 'B trade-off', 'Option A', 'taken, delivery unconfirmed'),
    entry(4, 131, 'B simplify', 'Remove as proposed', 'taken, delivery unconfirmed'),
    entry(5, 132, 'B simplify', 'Remove as proposed', 'taken, delivery unconfirmed'),
    entry(6, 140, 'B extra pass', 'Run one more pass', 'withdrawn'));
  // A window that answered nothing.
  printed(run('delegate', 'digest', W0),
    `Chief delegation window ${W0} from ${iso(minute(0))} to ${iso(minute(60))}, closed at ${iso(minute(30))}: no recorded answer attempts`);

  // An invalid audit line is refused whole, naming its line and what is wrong, and prints nothing.
  const valid = { event: 'answered', window: W2, at: minute(410), askId: waiting, terminal: 't1', repository: A, worktree: join(A, 'job-857'),
    card: '857', checkpoint: 'B extra pass', label: 'Run one more pass', answer: sha256(lateBytes) };
  const { label: _label, ...unlabelled } = valid;
  const invalid = { 'a repository holding a control sequence': [{ ...valid, repository: '\u001b[2J' }, 'its repository is missing or invalid'],
    'a line lacking a field': [unlabelled, 'its label is missing or invalid'],
    // existing behaviour
    'a label of another checkpoint': [{ ...valid, label: 'Remove as proposed' }, 'its label is not one of its checkpoint'] };
  for (const [why, [entry, cause]] of Object.entries(invalid)) {
    const { home: badHome, state: badState } = releasedHome(t, [A]);
    const bad = codexAnswerCommand(t, badHome);
    appendChiefAudit(badState, window(W2, 400, 900));
    appendChiefAudit(badState, entry);
    const result = bad.run('delegate', 'digest');
    assert.equal(result.status, 1, `${why}: ${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, '', why);
    assert.equal(result.stderr, `queue: the Chief delegation audit cannot be read: line 2: ${cause}\n`, why);
  }
});

// --- Chief delegation: review repair ---
//
// Expectations from card #368's code review findings S1, Sp1, Sp2, Sp4, P4 and P6 and the contracts each names: the
// extra-pass cap keyed on the job's checkout, the relay's owner-source refusal bound to the recorded Chief generation,
// `delegate check`'s Class-A reason, `delegate off` on an installed home never turned on, a set-aside answer leaving its ask
// answerable, and the digest reading the ask as the Inbox does and the receipt as menuSettled compares it.

// new behaviour
test("review repair: S1 a Claude job's extra pass asked from a subfolder of its checkout is capped by the relay and the hook", async (t) => {
  const hook = chiefHookHome(t, { now: Date.now() });
  const worktree = join(hook.home, 'worktrees', 'job-857');
  mkdirSync(join(worktree, 'src'), { recursive: true });
  // Git run in the checkout or any folder below it names the climb to the checkout's top level; the job's main checkout is A.
  const gitFrom = (cwd) => (args) => {
    const plain = args[0] === '-C' ? args.slice(2) : args;
    if (!plain.includes('--show-cdup')) return chiefJobGit(plain);
    const climb = relative(cwd, worktree);
    return climb === '' ? '\n' : `${climb}${sep}\n`;
  };
  const store = join(hook.home, 'data', 'fabraik-asks', 't1');
  const pick = (id) => chiefRecord(id, choose(EXTRA_PASS, 'Run one more pass'));
  let clock = MENU_START;
  // Runs the job's hook from `cwd`. At its first look Chief's answer is relayed to the new ask or, where the relay refuses it,
  // published by hand as the relay would, so the hook's own cap decides too; at its next look the job's tab ends the ask.
  const askFrom = async (cwd) => {
    const before = new Set(existsSync(store) ? readdirSync(store) : []);
    let folder = '';
    let refused;
    let looks = 0;
    const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd, tool_name: 'AskUserQuestion', tool_input: { questions: [EXTRA_PASS] } }, {
      root: worktree, env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hook.home },
      git: gitFrom(cwd), hc: chiefBlockedHc, now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        looks += 1;
        assert.ok(looks <= 2, 'the hook looked a third time');
        if (looks === 2) {
          writeFileSync(join(folder, 'end.json'), `${JSON.stringify(TAB)}\n`);
          return;
        }
        folder = join(store, readdirSync(store).filter((id) => !before.has(id))[0]);
        const ask = JSON.parse(readFileSync(join(folder, 'ask.json'), 'utf8'));
        try {
          relay({ home: hook.home, askId: ask.id, record: pick(ask.id) });
        } catch (error) {
          refused = /** @type {Error} */ (error).message;
          publishChief(hook.state, folder, ask, { record: pick(ask.id) });
        }
      },
    });
    const rejected = join(folder, 'rejected.json');
    return { ask: JSON.parse(readFileSync(join(folder, 'ask.json'), 'utf8')), result, refused, taken: existsSync(join(folder, 'taken.json')),
      setAside: existsSync(rejected) ? JSON.parse(readFileSync(rejected, 'utf8')).reason : undefined };
  };

  appendChiefAudit(hook.state, { event: 'answered', window: CHIEF_WINDOW, at: Date.now(), askId: 'e'.repeat(32), terminal: 't2', repository: A, worktree,
    card: '857', checkpoint: 'B extra pass', label: 'Run one more pass', answer: '0'.repeat(64) });

  const first = await askFrom(worktree);
  assert.equal(first.ask.worktree, worktree, 'the ask from the checkout names the checkout');
  assert.deepEqual({ refused: first.refused, result: first.result }, { refused: undefined, result: chiefAllow(EXTRA_PASS, 'Run one more pass') },
    `the job's second extra pass is relayed and taken; set aside: ${first.setAside}`);

  const second = await askFrom(join(worktree, 'src'));
  assert.equal(second.ask.worktree, worktree, "the ask from a subfolder names the checkout's top level, not the subfolder");
  assert.equal(second.refused, `t1/${second.ask.id}: ${EXTRA_PASS_SPENT}`, 'the relay refuses the third extra pass');
  assert.deepEqual({ result: second.result, taken: second.taken, setAside: second.setAside }, { result: undefined, taken: false, setAside: EXTRA_PASS_SPENT },
    'the hook sets the third extra pass aside and the ask waits');
});

// new behaviour
test('review repair: Sp1 after the window closes, the relay refuses an owner-source answer only from the recorded Chief generation', (t) => {
  const closed = { state: 'off', closedAt: Date.now() - 1000 };
  const coordinatorRecord = (id) => ({ format: 1, askId: id, by: 'coordinator', ...choose(EXTRA_PASS, 'Park the card') });
  const reused = chiefAsk(chiefHome(t, closed), 't1', 1);
  assert.doesNotThrow(() => relay({ home: reused.home, askId: reused.id, record: coordinatorRecord(reused.id),
    chiefTerminal: { ...CHIEF_HC, created_ms: CHIEF_HC.created_ms + 1 } }), "a Coordinator answer from a later terminal at Chief's old address is relayed");
  assert.deepEqual(JSON.parse(readFileSync(join(reused.folder, 'answer.json'), 'utf8')), coordinatorRecord(reused.id));

  const recorded = chiefAsk(chiefHome(t, closed), 't1', 1);
  refusesUnwritten(recorded, refusedAtAll(recorded), () => relay({ home: recorded.home, askId: recorded.id, record: coordinatorRecord(recorded.id) }),
    'a Coordinator answer from the recorded Chief generation after the window closed');
});

// new behaviour
test('review repair: Sp2 delegate check refuses a waiting permission ask with the Class-A reason', {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home } = releasedHome(t, [A]);
  const { run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  writeAsk(home, 't5', 1, { fields: PERMISSION });
  const result = run('delegate', 'check', 't5');
  assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr },
    { status: 1, stdout: '', stderr: 'queue: Chief answers only a Class-B checkpoint, and this is no job question\n' });
});

// new behaviour
test('review repair: Sp4 delegate off on an installed Herdr home never turned on prints the off status', (t) => {
  const { home } = releasedHome(t, [A]);
  const run = (verb) => spawnSync(process.execPath, [QUEUE, 'delegate', verb, '--home', home], { encoding: 'utf8' });
  const off = run('off');
  const status = run('status');
  assert.deepEqual({ status: status.status, stdout: status.stdout }, { status: 0, stdout: '{"on":false,"why":"never turned on"}\n' });
  assert.deepEqual({ status: off.status, stdout: off.stdout, stderr: off.stderr }, { status: 0, stdout: status.stdout, stderr: '' },
    'delegate off on a home never turned on prints the off status');
});

// new behaviour
test('review repair: P4 an ask whose Chief answer was set aside stays answerable by the owner and shows why', (t) => {
  const reason = 'delegation is off';
  const setAside = { rejected: { format: 1, reason } };
  const codex = codexJobMenuFixture(t);
  const question = { id: 'extra-pass', question: 'Run one more repair pass?', header: 'B extra pass', multiSelect: false,
    options: [{ label: 'Run one more pass', description: 'One more repair round' }, { label: 'Park the card', description: 'Stop and park it' }] };
  const held = writeAsk(codex.home, 't1', 1, { fields: { ...codex.ask, questions: [question] }, files: setAside });
  const heldItem = menuItem(codex.menus(codex.terminals('working')), held);
  assert.equal(heldItem?.answerable, true, `the waiting Codex question stays answerable: ${JSON.stringify(heldItem)}`);
  assert.ok(String(heldItem?.cause).includes(reason), `the Codex question shows why Chief's answer was set aside: ${JSON.stringify(heldItem)}`);

  const { home } = temporaryHome(t);
  const id = writeAsk(home, 't1', 1, { fields: { questions: [EXTRA_PASS] }, files: setAside });
  const listed = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt('t1'), '--home', home], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const item = menuItem(JSON.parse(listed.stdout), id);
  assert.equal(item?.answerable, true, `the waiting Claude question stays answerable: ${JSON.stringify(item)}`);
  assert.ok(String(item?.cause).includes(reason), `the Claude question shows why Chief's answer was set aside: ${JSON.stringify(item)}`);
});

// new behaviour
test('review repair: P6 the morning digest reads a Codex ask as the Inbox does and its receipt by its keys and values', (t) => {
  const { home, state } = releasedHome(t, [A]);
  const W = 'd6'.repeat(16);
  const at = Date.UTC(2026, 11, 14, 23, 0, 0);
  const iso = (ms) => new Date(ms).toISOString();
  appendChiefAudit(state, { event: 'opened', window: W, chief: CHIEF, openedAt: at, until: at + HOUR_MS });
  const worktree = join(A, '.claude', 'worktrees', 'job-857');
  // Ask `n` as the Codex hook holds it, its first choice described by `description`, with Chief's answer, its take and `end`.
  const heldAsk = (n, description, end) => {
    const id = askIdOf(n);
    const question = { id: 'simplify', question: 'Remove the unused flag?', header: 'B simplify', multiSelect: false,
      options: [{ label: 'Remove as proposed', description }, { label: 'Park the card', description: 'Keep the flag' }] };
    const bytes = `${JSON.stringify(chiefRecord(id, { answers: { simplify: { choices: ['Remove as proposed'] } } }, W))}\n`;
    writeAsk(home, 't1', n, { fields: { role: 'job', toolName: 'request_user_input', worktree, terminalPid: 2401,
      terminalCreatedMs: 1_794_999_999_000, deadline: at + 86_340_000, questions: [question] }, files: { answer: bytes, taken: TAKEN, end } });
    appendChiefAudit(state, { event: 'answered', window: W, at: at + n * 60_000, askId: id, terminal: 't1', repository: A, worktree,
      card: '857', checkpoint: 'B simplify', label: 'Remove as proposed', answer: sha256(bytes) });
    return id;
  };
  const large = 'The flag is read nowhere. '.repeat(3000);
  assert.ok(large.length > 64 * 1024 && large.length < 1024 * 1024, 'the large ask is over 64 KiB and under 1 MiB');
  heldAsk(1, large, '{"reason":"sent-to-codex","via":"chief"}\n');
  heldAsk(2, 'Drop it', '{"via":"chief","reason":"sent-to-codex"}\n');
  const empty = heldAsk(3, 'Drop it', '{"reason":"sent-to-codex","via":"chief"}\n');
  writeFileSync(join(askFolder(home, 't1', empty), 'ask.json'), '{}\n');

  const result = spawnSync(process.execPath, [QUEUE, 'delegate', 'digest', W, '--home', home], { encoding: 'utf8' });
  const entry = (n, delivery) => legacyEntry(n, iso(at + n * 60_000), 'B simplify', 'Remove as proposed', delivery);
  assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr }, { status: 0, stderr: '', stdout: ledger(
    `Chief delegation window ${W} from ${iso(at)} to ${iso(at + HOUR_MS)}: 3 recorded answer attempts`,
    entry(1, 'delivered'),
    entry(2, 'delivered'),
    entry(3, 'delivery unknown'),
  ) });
});

// new behaviour
test('review repair: P4 panel an answerable undelivered ask keeps its answer controls beside the Not delivered line and no Dismiss', async () => {
  const HELD_QUESTION = { id: 'colour', ...COLOUR_QUESTION };
  const kinds = [
    { why: 'a Claude Code question', fields: { questions: [COLOUR_QUESTION] } },
    { why: 'a Codex held question', fields: { toolName: 'request_user_input', questions: [HELD_QUESTION] } },
  ];
  const cause = 'delegation is off';
  const draw = async (ask) => (await decisionsScene(panelCache([ask]))).render();
  for (const { why, fields } of kinds) {
    const plain = waitingMenu(1, fields);
    const expected = itemNames(await draw(plain), plain.key);
    assert.ok(expected.length > 0, `${why}: the item with no delivery field draws answer controls`);
    assert.ok(!expected.includes('Dismiss'), `${why}: and no Dismiss`);

    const answerable = waitingMenu(1, { ...fields, delivery: 'undelivered', cause });
    const tree = await draw(answerable);
    assert.ok(strings(tree).some((line) => line.startsWith(`Not delivered: ${cause}.`) && line.includes("tab or send again.")), `${why}: the problem line shows: ${strings(tree).join(' | ')}`);
    assert.deepEqual(itemNames(tree, answerable.key), expected, `${why}: the answerable undelivered item keeps the same answer controls and no Dismiss`);

    const closed = waitingMenu(1, { ...fields, delivery: 'undelivered', answerable: false, cause });
    assert.deepEqual(itemNames(await draw(closed), closed.key), ['Dismiss'], `${why}: an undelivered item that is not answerable keeps only Dismiss`);
  }
});

// new behaviour (card #413): Dismiss is an undelivered ask's only control, so it must stay reachable where Running rows
// only inform: a working session's undelivered question waits under Needs you.
test("a working session's undelivered question waits under Needs you with its Dismiss", async () => {
  const ask = waitingMenu(1, { card: '7', toolName: 'request_user_input', questions: [{ id: 'colour', ...COLOUR_QUESTION }],
    delivery: 'undelivered', answerable: false, cause: 'the job did not read it', terminalPid: 100, terminalCreatedMs: 5 });
  const host = await inboxScene({ agents: [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX }],
    printed: () => ({ items: [ask], problems: [] }) });
  host.terminalList = [{ address: 't1', report: { app: 'codex', state: 'working' }, pid: 100, created_ms: 5, state: 'live' }];
  await host.task(() => host.render());
  const tree = host.render();
  assert.ok(strings(tree).includes('1 need you'), `the undelivered ask needs the owner: ${strings(tree).join(' | ')}`);
  const parents = new Map(walk(tree));
  const opens = [...parents.keys()].filter((node) => node.elementId === 'fabraik-queue-go-t1');
  assert.equal(opens.length, 1, 'the session is drawn once');
  let card = opens[0];
  while (card !== null && called(card, 'overflow_hidden').length === 0) card = parents.get(card);
  assert.ok(card, 'the session is a Needs you card');
  assert.deepEqual(itemNames(card, ask.key), ['Dismiss'], 'the card offers Dismiss');
  assert.ok(strings(card).some((line) => line.startsWith('Not delivered: the job did not read it.')), 'and says why');
  assert.ok(!strings(tree).includes('Running'), 'it is not drawn again under Running');
  await host.panel.close();
});

// --- Chief delegation: the wrong home ---
//
// Expectations from card #556's first acceptance criterion and its plan's frozen messages: Chief's answer refuses a home
// inside a Git checkout, or with no installed queue panel, writing nothing. herdr-queue-chief-home.test.mjs holds the same
// for the delegation commands.

// new behaviour
test("ANTI-REGRESSION: Chief's answer to a waiting ask is refused while its Herdr home is inside a Git checkout or has no installed queue panel", (t) => {
  const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [PLAN] });
  plantStaleLock(at.state);
  const pick = choose(PLAN, 'Option A');
  const refusesRelay = (row, home, fault) => {
    const before = bytesUnder(home);
    refusesUnwritten(at, homeRefusal(home, fault), () => relay({ home, askId: at.id, record: chiefRecord(at.id, pick) }), row);
    assert.deepEqual(bytesUnder(home), before, `${row}: nothing is written and the stale lock stays`);
  };

  approvalGit(at.home, 'init', '-q');
  refusesRelay('a home inside a checkout', at.home, insideCheckout(at.home));
  rmSync(join(at.home, '.git'), { recursive: true });
  rmSync(join(at.state, 'machine.json'));
  refusesRelay('a home with no machine record', at.home, NO_PANEL);
  // The folder holds no ask, so the home is named as wrong before the ask is looked for.
  refusesRelay('an empty folder', realFolder(t), NO_PANEL);

  installRelease(at.home, [A]);
  relaysChief(at, pick);
});
