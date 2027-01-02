// coordinator-start.test.mjs: the coordinator command's opening of a project's space, its listing of startable cards and unfinished jobs,
// and its start of one card's job under each runtime, including a resumed or stopped kept session.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { BOARD_OWNER_TYPE, KIND_LABELS } from './board-config.mjs';
import { KIND_TYPES } from './board.mjs';
import { issueItemReply, leanBoardPage, leanNode, membership } from './board-fixtures.mjs';
import { GITHUB_TEST_CONFIG, copyToolkit } from './board-toolkit-copy.mjs';
import * as commands from './coordinator.mjs';
import { listCards } from './coordinator.mjs';
import { classifyCard } from './closeout-cleanup.mjs';
import { repairWorkflowSnapshot, verifyWorkflowSnapshot } from './workflow-pin.mjs';
import { OFF_LINUX, OID, settingsText, gitFor, ROOT, space, RESET_SECONDS, SESSION, RUN_AT, committedRoot, KEPT_SESSION, KEPT_RUN, RESUME_PROMPT,
  keptLabels, pinGit, pinMark, WORKFLOW_CAPABILITIES, CODEX_CAPABILITIES, liveRecord, agyRecord, codexProcessProof, argvFor, flagsOf, opened, issue, trackerFor, JOB_PROMPT, escaped,
  jobFixture, READY_BOARD, jobRunArgs, fabraikRepository, jobRefCard, mergedPulls, worktreeOf, addKept, launchesReplacement, unresumable, resumeFixture, resumeOptions,
  workflowLabels, coordinatorListing, listed, trackerWrites, assertStartReadsOnly, codexExecutable, CODEX_PREFLIGHT_FIXTURE, codexJobRunArgs,
  nativeArgv, codex, pinnedProject, advanceMain, pinnedRoot, codexJobFixture, codexClaimFixture, WINDOWS_ROOT, WINDOWS_NODE, WINDOWS_RUNNING,
  automaticRound, MERGE_REPO, runLabels, wakeHash, enrolledBoardPage, enrolledIssue, oweContractDrain, addWorkerJob,
  enrolledRepository, enrolledHome, homeJobFixture } from './coordinator-fixtures.mjs';

test('ANTI-REGRESSION: the coordinator opens in the project space at the settings model and effort with no tool denied', async () => {
  const root = '/srv/projects/fabraik';
  const listing = { spaces: [space('spother', 'elsewhere'), space('spproject1', 'fabraik', [['tb1', '1'], ['tbq', 'Queue']], null, ROOT)] };

  const opens = await opened({ listing, text: settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }) });
  assert.equal(opens.code, 0);
  assert.deepEqual(opens.git[0], ['fetch', '--no-prune', 'origin', 'main']);
  assert.deepEqual(opens.app.map((args) => args.slice(0, 2)), [['ls'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(opens.app[1]), { space: 'spproject1', name: 'Coordinator', folder: root, argv: argvFor('sonnet', 'high', 'owner') });

  const defaults = await opened({ listing });
  assert.equal(defaults.code, 0);
  assert.deepEqual(flagsOf(defaults.app[1]).argv, argvFor('opus', 'medium', 'owner'));

  const there = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord() } });
  assert.equal(there.code, 5);
  assert.match(there.said, /tbc/);
  assert.deepEqual(there.app, [['ls']]);

  const off = await opened({ listing, text: settingsText({ herdr: false }) });
  assert.equal(off.code, 3);
  assert.deepEqual(off.app, []);
});

test('coordinator opens a new project space when none has the repository\'s folder', async () => {
  const root = ROOT;
  // A space of the same folder on another machine, and a local space of the same name with another folder, are not this project's.
  const aside = space('spaside', 'fabraik', [['tb3', 'Coordinator']], null, '/srv/projects/other');
  const listing = { spaces: [space('spother', 'elsewhere', [['tb1', 'Coordinator']]), space('spremote', 'fabraik', [['tb2', 'Coordinator']], 'laptop', root), aside] };
  const opens = await opened({ listing });
  assert.equal(opens.code, 0);
  assert.deepEqual(opens.app.map((args) => args.slice(0, 2)), [['ls'], ['do', 'space.new']]);
  assert.deepEqual(flagsOf(opens.app[1]), { name: 'fabraik', folder: root, tab: 'Coordinator', machine: '', argv: argvFor('opus', 'medium', 'owner') });

  const job = jobFixture({ spaces: [aside], pages: READY_BOARD() });
  assert.equal(await job.start(5), 1);
  assert.deepEqual(job.lines, [`No Herdr space has folder ${root}; open the coordinator first.`]);
  assert.deepEqual(job.app, [['ls']]);
});

test('coordinator refuses an ambiguous or unreadable Herdr space list', async () => {
  const twins = await opened({ listing: { spaces: [space('spone', 'fabraik', [], null, ROOT), space('sptwo', 'other', [], null, ROOT), space('spother', 'elsewhere')] } });
  assert.equal(twins.code, 1);
  assert.equal(twins.said, `Herdr spaces spone, sptwo all have folder ${ROOT}; close all but one.`);
  assert.deepEqual(twins.app, [['ls']]);

  for (const listing of [{ code: 1, stdout: '', stderr: 'no window' }, { code: 0, stdout: 'not json', stderr: '' }, { code: 0, stdout: '{"spaces":"none"}', stderr: '' },
    { code: 0, stdout: '{"spaces":[{"id":"spone","name":"fabraik","folder":"/home/someone","machine":null,"tabs":"none"}]}', stderr: '' },
    { code: 0, stdout: '{"spaces":[{"id":"spone","name":"fabraik","machine":null,"tabs":[]}]}', stderr: '' }]) {
    const refused = await opened({ listing });
    assert.equal(refused.code, 1, JSON.stringify(listing));
    assert.match(refused.said, /herdr-app ls/);
    assert.deepEqual(refused.app, [['ls']]);
  }
});

// A claim by this machine, which the fixtures name `here`.
const CLAIM_HERE = 'Claim: here, Claude Code, 2026-11-18T09:00Z';

// What one board walk asks `gh` for: the project listing, the repository's open issue walk and its recently closed issue walk.
const WALK = ['board', 'issues', 'closedIssues'];

// What a start of a card with no branch, worktree or draft pull request asks `gh` for, in order: the open draft pull requests that
// tell whether the card has one, then the board walk the startable rule reads. It reads no card details.
const START_READS = ['drafts', ...WALK];

test('coordinator lists the startable cards in build order and leaves out blocked ones', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The listing's own order puts 12 before 4 and 6: build order follows it, not the card numbers. 9 has an open blocker; 8's
  // blocker was closed as not planned and 10's closed with no reason, so each still holds its card; 6's was completed; 15 is
  // in Backlog.
  const nodes = [issue(12), issue(4), issue(9, { blockers: [{ number: 20, state: 'OPEN' }] }), issue(15, { status: 'Backlog' }),
    issue(6, { blockers: [{ number: 2, state: 'CLOSED', stateReason: 'COMPLETED' }] }),
    issue(8, { blockers: [{ number: 3, state: 'CLOSED', stateReason: 'NOT_PLANNED' }] }),
    issue(10, { blockers: [{ number: 5, state: 'CLOSED' }] })];
  const { options, log } = trackerFor({ pages: [leanBoardPage(nodes)] });
  const lines = [];
  assert.equal(await listCards({ ...options, print: (line) => lines.push(line) }), 0);
  assert.deepEqual(lines, ['#12 Card 12', '#4 Card 4', '#6 Card 6',
    'Omitted #9 (blocked)', 'Omitted #8 (blocked)', 'Omitted #10 (blocked)']);
  assert.deepEqual(log.gh.sort(), [...WALK].sort());

  const none = trackerFor({ pages: [leanBoardPage([issue(15, { status: 'Backlog' }), issue(9, { blockers: [{ number: 20, state: 'OPEN' }] })])] });
  const said = [];
  assert.equal(await listCards({ ...none.options, print: (line) => said.push(line) }), 0);
  assert.deepEqual(said, ['There is no startable Ready card.', 'Omitted #9 (blocked)']);
  assert.deepEqual(none.log.gh.sort(), [...WALK].sort());
});

// new behaviour: #650 requires a reason for each omitted Ready row, with a safe reference even for a draft.
test('650 ANTI-REGRESSION: cards explains parked, closed and unnumbered Ready rows', async (t) => {
  const toolkit = copyToolkit(GITHUB_TEST_CONFIG.replace('PARKED_LANE = null', "PARKED_LANE = { field: 'Lane', option: 'Parked' }"));
  t.after(toolkit.cleanup);
  cpSync(new URL('.', import.meta.url), toolkit.script('lib'), { recursive: true, force: false, filter: (path) => !path.endsWith('.test.mjs') });
  const board = await toolkit.load('lib/board-fixtures.mjs');
  const coordinator = await toolkit.load('lib/coordinator.mjs');
  const page = board.leanBoardPage([
    board.leanNode({ id: 'PVTI_11', status: 'Ready', content: { __typename: 'Issue', number: 11, title: 'Card 11' } }),
    board.leanNode({ id: 'PVTI_12', status: 'Ready', lane: 'Parked', content: { __typename: 'Issue', number: 12, title: 'Card 12' } }),
    board.leanNode({ id: 'PVTI_13', status: 'Ready', content: { __typename: 'Issue', number: 13, title: 'Card 13', state: 'CLOSED' } }),
    board.leanNode({ id: 'PVTI_draft', status: 'Ready', content: { __typename: 'DraftIssue' }, title: 'First draft' }),
    board.leanNode({ id: 'PVTI_bad\n#14 Forged', status: 'Ready', content: { __typename: 'DraftIssue' }, title: 'Second draft' }),
  ]);
  const { exec } = board.boardReadExec({ board: [page] });
  const lines = [];
  assert.equal(await coordinator.listCards({ rawGh: board.onePageAtATime(exec), print: (line) => lines.push(line) }), 0);
  assert.deepEqual(lines, ['#11 Card 11', 'Omitted #12 (parked)', 'Omitted #13 (closed)',
    'Omitted item PVTI_draft (unnumbered)', 'Omitted board row 5 (unnumbered)']);
});

test('a refused coordinator read prints its reset time and exits 6 without waiting or repeating', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const reset = new Date(RESET_SECONDS * 1000).toISOString();
  const line = `GitHub refused a coordinator tracker read for quota; repeat it after ${reset}.`;
  const pages = [leanBoardPage([issue(12)], { totalCount: 2, pageInfo: { hasNextPage: true, endCursor: 'page-1' } }), leanBoardPage([issue(4)], { totalCount: 2 })];
  const { options, log } = trackerFor({ pages, refuseSecondPage: true });
  const lines = [];
  assert.equal(await listCards({ ...options, print: (text) => lines.push(text) }), 6);
  assert.deepEqual(lines, [line]);
  assert.deepEqual([log.gh.filter((kind) => kind === 'board').length, log.gh.filter((kind) => kind === 'board next').length, log.gh.filter((kind) => kind === 'probe').length], [1, 1, 1], 'the refused page is not repeated');

  // The board page succeeds and the card detail read is the refused one: its failure is not an unknown job.
  // 21 cards in progress, each with a job branch, so card details are read in two batches and the second must not follow the refused first.
  const numbers = Array.from({ length: 21 }, (_, i) => i + 1);
  const many = numbers.map((number) => issue(number, { status: 'In progress' }));
  const job = unfinishedFixture(many, { refuseDetails: true, branches: numbers });
  assert.equal(await job.unfinished(), 6, job.lines.join('\n'));
  assert.deepEqual(job.lines, [line], 'no verdict is printed');
  assert.equal(job.tracker.log.gh.filter((kind) => kind === 'details').length, 1, 'no read follows the refused batch');

  // The same refused detail read on a start of card 5: it ends with the same reset, before any verdict or start.
  const nodes = [issue(5, { status: 'In progress' })];
  const started = unfinishedFixture(nodes, { refuseDetails: true, branches: [5] });
  assert.equal(await started.start(5), 6, started.lines.join('\n'));
  assert.deepEqual(started.lines, [line], 'no verdict or start line is printed');
  assert.deepEqual(started.runs(), [], 'nothing is launched');
  assert.ok(!started.calls.some((args) => ['label', 'send'].includes(args[0])), 'no label or send');
  assert.ok(!started.app.some((args) => args.includes('tab.new')), 'no tab is opened');

  // A held card whose Needs owner: comment is in the first page and whose older comments are the refused read: the verdict is `held`
  // before the unread comments matter, so only the gate's own check ends the start with the reset.
  const held = unfinishedFixture(nodes, { refuseOlder: true, details: { 5: { newest: ['Needs owner: Pick the panel colours.'], older: 1 } }, branches: [5] });
  assert.equal(await held.start(5), 6, held.lines.join('\n'));
  assert.deepEqual(held.lines, [line], 'only the reset line is printed');
  assert.deepEqual(held.runs(), [], 'nothing is launched');
  assert.ok(!held.calls.some((args) => ['label', 'send'].includes(args[0])), 'no label or send');
  assert.ok(!held.app.some((args) => args.includes('tab.new')), 'no tab is opened');
});

test('coordinator starts card N as a kept Claude session running resume in its tab job N', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);

  // No tab job 5 yet: the coordinator opens it in the project space, then runs the kept session as its own child with the exact command.
  const opens = jobFixture({ root, spaces: [space('spother', 'elsewhere'), space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
  assert.equal(await opens.start(5), 0, opens.lines.join('\n'));
  const tabNews = opens.app.filter((args) => args[1] === 'tab.new');
  assert.equal(tabNews.length, 1);
  assert.equal(flagsOf(tabNews[0]).name, 'job 5');
  assert.deepEqual(opens.runs(), [jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root)]);
  assert.equal(opens.calls.at(-1)?.[0], 'run', 'the run is the last hc call');
  assert.deepEqual(opens.lines, [`Card 5's job session fabraik-job-5 is starting in tab job 5 with session ${SESSION}, requesting model sonnet at effort high, not yet confirmed: hc get fabraik-job-5 --json shows it.`]);
  assert.deepEqual(opens.tracker.log.gh, START_READS, 'one board read per start');

  // Tab job 6 is open already with no job terminal in it: it is reused, not refused, and no second tab opens.
  const there = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob6', 'job 6']], null, root)], pages: READY_BOARD() });
  assert.equal(await there.start(6), 0, there.lines.join('\n'));
  assert.deepEqual(there.runs(), [jobRunArgs('fabraik-job-6', 6, 'tbjob6', root)]);
  assert.ok(!there.app.some((args) => args[1] === 'tab.new'), 'the open tab is reused');

  // The name is the folder, lowercased, outside a-z0-9_- as a hyphen, cut so that with -job-7 it holds 32 characters.
  const longName = 'Fab Raik.Project-With-A-Very-Long-Name';
  const longRoot = committedRoot(join(root, longName));
  const long = jobFixture({ root: longRoot, spaces: [space('spproject1', longName, [], null, longRoot)], pages: READY_BOARD() });
  assert.equal(await long.start(7), 0, long.lines.join('\n'));
  const [run] = long.runs();
  assert.equal(run[run.indexOf('--name') + 1], 'fab-raik-project-with-a-ve-job-7');

  // A card that is not startable (blocked, or not on the board) and has no branch starts nothing and opens no tab.
  for (const card of [9, 99]) {
    const refused = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
    assert.equal(await refused.start(card), 1);
    assert.match(refused.lines.join('\n'), new RegExp(`card ${card}\\b.*startable`, 'i'));
    assert.deepEqual(refused.runs(), []);
    assert.ok(!refused.app.some((args) => args[0] === 'do'), 'no tab is opened for a card that does not start');
  }

  // A coordinator setting on fetched main that cannot be read refuses the start, names the cause, and opens and reads nothing.
  /** @type {[string, (args: string[]) => string][]} */
  /** @type {[string, (args: string[]) => string, RegExp][]} */
  const unreadable = [['an effort that is no level', gitFor(settingsText({ coordinator: { effort: 'extreme' } }), []), /coordinator\.effort: must be/],
    ['settings that are not JSON', gitFor('not json', []), /is not valid JSON/],
    ['a fetched main that cannot be resolved', () => { throw new Error('fatal: no origin/main'); }, /unavailable on fetched main/]];
  for (const [label, git, cause] of unreadable) {
    const bare = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
    assert.equal(await bare.start(5, { git }), 1, label);
    assert.match(bare.lines.join('\n'), cause, label);
    assert.deepEqual(bare.runs(), [], label);
    assert.ok(!bare.app.some((args) => args[1] === 'tab.new'), `${label} opens no tab`);
    assert.deepEqual(bare.tracker.log.gh, [], `${label} reads no GitHub`);
  }

  const none = jobFixture({ spaces: [space('spother', 'elsewhere')], pages: READY_BOARD() });
  assert.equal(await none.start(5), 1);
  assert.match(none.lines.join('\n'), /fabraik/);
  assert.deepEqual(none.calls, []);
  assert.deepEqual(none.tracker.log.gh, []);

  const twins = jobFixture({ spaces: [space('spone', 'fabraik', [], null, ROOT), space('sptwo', 'fabraik', [], null, ROOT)], pages: READY_BOARD() });
  assert.equal(await twins.start(5), 1);
  assert.match(twins.lines.join('\n'), /spone/);
  assert.deepEqual(twins.calls, []);

  const failed = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [], null, root)], pages: READY_BOARD(), tabNew: { code: 1, stdout: '', stderr: 'name taken' } });
  assert.equal(await failed.start(5), 1);
  assert.match(failed.lines.join('\n'), /name taken/);
});

test('A fresh Herdr job tab keeps only its own terminal', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const existingTab = { id: 'tb1', name: 'work', terminals: [{ terminal: 't8', pane: 'p-user' }] };
  const project = (tabs) => [{ ...space('spproject1', 'fabraik', [], null, root), tabs }];
  const closeCalls = (job) => job.app.filter(([, command]) => command === 'pane.close' || command === 'tab.close');
  const terminalAddresses = (tab) => tab.terminals.map(({ terminal }) => terminal);

  const [freshSpace] = project([structuredClone(existingTab)]);
  const fresh = jobFixture({ root, spaces: [freshSpace], pages: READY_BOARD() });
  fresh.launch = { code: 0, stdout: JSON.stringify({ address: 't14g' }), stderr: '' };
  assert.equal(await fresh.start(5), 0, fresh.lines.join('\n'));
  const freshTab = freshSpace.tabs.find(({ name }) => name === 'job 5');
  assert.deepEqual(terminalAddresses(freshTab), ['t14g'], 'the fresh job tab contains only the job terminal');
  const [created] = fresh.app.filter(([, command]) => command === 'tab.new');
  assert.deepEqual(flagsOf(created), { space: 'spproject1', name: 'job 5', folder: root, focus: 'false', mod: 'help' });
  assert.deepEqual(fresh.runs(), [jobRunArgs('fabraik-job-5', 5, freshTab.id, root)]);
  assert.equal(closeCalls(fresh).length, 1);
  const [{ pane, listed }] = fresh.paneCloses;
  assert.equal(pane, 'p-tb-job-5');
  const attached = listed.find(({ id }) => id === freshSpace.id)?.tabs.find(({ id }) => id === freshTab.id);
  assert.deepEqual(terminalAddresses(attached), ['t14g'], 'the app listed the exact job in the new tab before the help pane closed');
  assert.equal(fresh.helpPanes.size, 0);
  assert.deepEqual(freshSpace.tabs[0], existingTab);

  const reusedTab = { ...structuredClone(existingTab), id: 'tb-existing', name: 'job 5' };
  const reused = jobFixture({ root, spaces: project([reusedTab]), pages: READY_BOARD() });
  assert.equal(await reused.start(5), 0, reused.lines.join('\n'));
  assert.ok(!reused.app.some(([, command]) => command === 'tab.new'));
  assert.deepEqual(closeCalls(reused), []);
  assert.deepEqual(reusedTab.terminals, [...existingTab.terminals, { terminal: 't10', pane: 'p-t10' }]);

  const [unreadableSpace] = project([structuredClone(existingTab)]);
  const unreadable = jobFixture({ root, spaces: [unreadableSpace], pages: READY_BOARD(), onLaunch: () => {
    unreadable.replies['app ls'] = { code: 1, stdout: '', stderr: 'layout read refused' };
  } });
  await unreadable.start(5);
  assert.match(unreadable.lines.join('\n'), /layout read refused/);
  assert.deepEqual(closeCalls(unreadable), []);
  assert.deepEqual(unreadableSpace.tabs[0], existingTab);
  assert.deepEqual(terminalAddresses(unreadableSpace.tabs[1]), ['t10'], 'the launched terminal is preserved');
  assert.ok(unreadable.helpPanes.has('p-tb-job-5'));
});

test('ANTI-REGRESSION: a coordinated job session starts under its run mark, bound to its one card', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const sessions = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb'];
  for (const [index, card] of [5, 6].entries()) {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    assert.equal(await job.start(card, { newSessionId: () => sessions[index] }), 0, job.lines.join('\n'));
    assert.equal(job.runs().length, 1);
    const [run] = job.runs();
    const command = run.slice(run.indexOf('--', run.indexOf('--label')) + 1);
    const launched = command.slice(command.indexOf('/usr/bin/env') + 1, command.indexOf('claude'));
    // The guard's environment contract: the run mark is a run start in the RUN_START form and the binding is this card alone.
    assert.deepEqual(launched.filter((word) => word.startsWith('PRE_APPROVED_RUN_')), [`PRE_APPROVED_RUN_SESSION=${RUN_AT}`, `PRE_APPROVED_RUN_CARD=${card}`]);
    // The labels hold the same mark and card, and the one session id the command carries.
    const labels = Object.fromEntries(run.flatMap((word, i) => (run[i - 1] === '--label' ? [word.split('=')] : [])));
    assert.equal(labels['fabraik.runstart'], RUN_AT);
    assert.equal(labels['fabraik.card'], String(card));
    assert.equal(labels['fabraik.session'], sessions[index]);
    assert.equal(command[command.indexOf('--session-id') + 1], sessions[index]);
    assert.equal(command.at(-1), JOB_PROMPT(card), 'the prompt names the same card the binding does');
  }
});

test('ANTI-REGRESSION: a coordinator start refuses a held unfinished job and starts a released one', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const spaces = () => [space('spproject1', 'fabraik', [['tb1', '1']], null, root)];
  // Card 7's branch job/7 exists and its newest comment asks the owner; card 8's worktree job-8 exists while its card is in
  // Backlog. Each is held as resume holds it: the start refuses, naming the hold, and opens and runs nothing.
  const board = (column) => [leanBoardPage([issue(7, { status: 'In progress' }), issue(8, { status: column })])];
  const details = { 7: [CLAIM_HERE, 'Needs owner: Pick the panel colours. Job: job/7 on here.'] };
  /** @type {[number, string][]} */
  const holds = [[7, 'held: its card has a Needs owner: comment'], [8, 'held: its card is in Backlog']];
  for (const [card, hold] of holds) {
    const job = jobFixture({ root, spaces: spaces(), pages: board('Backlog'), details, branches: [7], worktrees: [8] });
    assert.equal(await job.start(card), 1, `card ${card}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.length, 1, job.lines.join('\n'));
    assert.match(job.lines[0], new RegExp(`^Card ${card} is not started: .*${escaped(hold)}`));
    assert.deepEqual(job.runs(), [], `card ${card} starts nothing`);
    assert.ok(!job.app.some((args) => args[0] === 'do'), `card ${card} opens no tab`);
  }

  // Moving card 8 to Ready releases its column hold: its job starts.
  const released = jobFixture({ root, spaces: spaces(), pages: board('Ready'), details, branches: [7], worktrees: [8] });
  assert.equal(await released.start(8), 0, released.lines.join('\n'));
  assert.deepEqual(released.runs(), [jobRunArgs('fabraik-job-8', 8, 'tb-job-8', root)]);

  // A stopped live terminal of a held card is not continued: the start refuses, changes no label, sends nothing, and unfinished says held.
  const stopped = jobFixture({ root, spaces: spaces(), pages: board('In progress'), details, branches: [7] });
  stopped.addJob('t7', 7, 'claude', 'done', { 'fabraik.stopped': 'limit' });
  assert.equal(await stopped.start(7), 1, stopped.lines.join('\n'));
  assert.equal(stopped.lines.length, 1, stopped.lines.join('\n'));
  assert.match(stopped.lines[0], /^Card 7 is not started: .*held: its card has a Needs owner: comment/);
  assert.deepEqual(stopped.calls.filter(([kind]) => ['label', 'send', 'run'].includes(kind)), [], 'no label, send or launch');
  assert.equal(stopped.details.t7.labels['fabraik.stopped'], 'limit');
  stopped.lines.length = 0;
  assert.equal(await stopped.unfinished(), 0, stopped.lines.join('\n'));
  assert.deepEqual(stopped.lines, ['#7 held: its card has a Needs owner: comment']);
});

// The unfinished jobs' fixture: a project space, the board `nodes` (unless `rest` names its `pages`), and what `rest` says the
// repository and the tracker hold.
const unfinishedFixture = (nodes, rest) => jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage(nodes)], ...rest });

// Card `number` closed as completed, in Done.
const closedIssue = (number) => leanNode({ id: `PVTI_${number}`, title: `Card ${number}`, status: 'Done', content: { __typename: 'Issue', number, state: 'CLOSED', blockers: [] } });

// Adds the live terminal `address` holding only its shell, in folder `cwd`, with no label, as `hc ls --json` and `hc get --json` show it.
function addShell(job, address, cwd) {
  const pid = 2000 + Number(address.slice(1));
  job.terminals.push({ address, agent: 'bash', cwd, name: `shell-${address}`, parent: null, state: 'live', turn: 0 });
  job.details[address] = { address, cwd, state: 'live', keep: true, pid, argv: ['/usr/bin/bash'], foreground: { name: 'bash', pid }, status: null, labels: {} };
}

test('ANTI-REGRESSION: unfinished lists each job from its branch, worktree or draft pull request with the verdict its card and Herdr give', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const nodes = [issue(5, { status: 'In progress' }), issue(6, { status: 'In progress' }), issue(7, { status: 'In progress' }), issue(8, { status: 'Backlog' }),
    issue(9, { status: 'In review' }), issue(10, { status: 'In review' }), issue(11), closedIssue(12), issue(13, { status: 'In progress' }),
    issue(14, { status: 'In review' })];
  // Each draft's newest claim decides, whatever an older claim says.
  const details = { 7: [CLAIM_HERE, 'Needs owner: Pick the panel colours. Job: job/7 on here.'],
    9: [CLAIM_HERE, 'Claim: there, Claude Code, 2026-11-18T10:00Z'], 10: ['Claim: there, Claude Code, 2026-11-18T08:00Z', CLAIM_HERE],
    14: ['Claim: here, Claude Code cloud, 2026-11-18T09:00Z'] };
  const drafts = [{ number: 40, headRefName: 'job/9' }, { number: 41, headRefName: 'job/10' }, { number: 42, headRefName: 'job/14' }];
  const job = unfinishedFixture(nodes, { details, drafts, branches: [5, 6, 7, 11, 12], worktrees: [8, 13] });
  // Card 6's job runs Claude in its labelled terminal; card 13's worktree holds only a shell, which runs nothing for it.
  job.addJob('t6', 6, 'claude', 'working');
  addShell(job, 't13', worktreeOf(13));

  assert.equal(await job.unfinished(), 0, job.lines.join('\n'));
  const expected = [/^#5 continue: .*\bjob\/5\b/, /^#6 running: terminal t6$/, /^#7 held: its card has a Needs owner: comment$/,
    /^#8 held: its card is in Backlog$/, /^#9 elsewhere: draft pull request #40, claimed by there, Claude Code$/, /^#10 continue: .*#41\b/,
    /^#11 continue: .*\bjob\/11\b/, /^#12 held: its card is closed, sweep class unknown$/, /^#13 continue: .*\bjob-13\b/,
    /^#14 elsewhere: draft pull request #42, claimed by here, Claude Code cloud$/];
  assert.equal(job.lines.length, expected.length, job.lines.join('\n'));
  expected.forEach((line, index) => assert.match(job.lines[index], line));
  assert.deepEqual(job.calls.filter(([kind]) => !['ls', 'get'].includes(kind)), [], 'listing only reads Herdr');
  assert.deepEqual(job.app.filter(([kind]) => kind === 'do'), [], 'listing opens nothing');
});

test('ANTI-REGRESSION: unfinished whose Herdr, repository or tracker read fails prints no verdict and exits 1', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 6 has its branch and a labelled job terminal, card 13 its worktree and a shell in it, card 9 a draft claimed elsewhere.
  const nodes = [issue(6, { status: 'In progress' }), issue(9, { status: 'In review' }), issue(13, { status: 'In progress' })];
  const base = { details: { 9: ['Claim: there, Claude Code, 2026-11-18T10:00Z'] }, drafts: [{ number: 40, headRefName: 'job/9' }], branches: [6], worktrees: [13] };
  const arrange = (job) => {
    job.addJob('t6', 6, 'claude', 'working');
    addShell(job, 't13', worktreeOf(13));
  };
  const failing = (text) => () => { throw new Error(text); };
  const repositoryFails = (verb) => () => {
    const git = gitFor(settingsText(), [], { branches: [6], worktrees: [13] });
    return { git: (args) => (args[0] === verb ? failing(`fatal: ${verb} failed`)() : git(args)) };
  };
  /** @type {[string, Record<string, unknown>, (job: ReturnType<typeof jobFixture>) => Record<string, unknown> | void, RegExp][]} */
  const cases = [
    ['the branch read failing', {}, repositoryFails('for-each-ref'), /for-each-ref failed/],
    ['the worktree read failing', {}, repositoryFails('worktree'), /worktree failed/],
    ['hc ls failing', {}, (job) => { job.replies.ls = { code: 1, stdout: '', stderr: 'herdr is not running' }; }, /herdr is not running/],
    ['hc ls answering what is no listing', {}, (job) => { job.replies.ls = { code: 0, stdout: 'not json', stderr: '' }; }, /hc ls/],
    ['hc get of a listed job terminal exiting 3', {}, (job) => { job.replies.t6 = { code: 3, stdout: '', stderr: 'not_found: t6' }; }, /\bt6\b/],
    ['hc get of a shell in a job worktree exiting 3', {}, (job) => { job.replies.t13 = { code: 3, stdout: '', stderr: 'not_found: t13' }; }, /\bt13\b/],
    ['the board read failing', { pages: failing('HTTP 502: Bad Gateway') }, () => {}, /./],
    ['the card detail read failing', { details: failing('HTTP 502: Bad Gateway') }, () => {}, /./],
    ['a draft-only card whose newest comments hold no claim and whose older ones were not read',
      { details: { 9: { newest: ['A later comment'], older: 1 } } }, () => {}, /./],
    ['the draft pull request list failing', { drafts: failing('HTTP 502: Bad Gateway') }, () => {}, /./],
    ['the draft pull request list answering what is no list', { drafts: () => '{"number":40}' }, () => {}, /./],
  ];
  for (const [label, tracker, fail, cause] of cases) {
    const job = unfinishedFixture(nodes, { ...base, ...tracker });
    arrange(job);
    const options = fail(job) ?? {};
    assert.equal(await job.unfinished(options), 1, `${label}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.length, 1, `${label}: ${job.lines.join('\n')}`);
    assert.match(job.lines[0], /^Unfinished jobs unknown: \S/, label);
    assert.match(job.lines[0], cause, `${label} names its cause`);
  }

  // A running job's failed card detail read is not hidden by its running terminal, whatever else is unfinished.
  const alone = unfinishedFixture([issue(6, { status: 'In progress' })], { details: failing('HTTP 502: Bad Gateway'), branches: [6] });
  alone.addJob('t6', 6, 'claude', 'working');
  assert.equal(await alone.unfinished(), 1, alone.lines.join('\n'));
  assert.equal(alone.lines.length, 1, alone.lines.join('\n'));
  assert.match(alone.lines[0], /^Unfinished jobs unknown: \S/);
});

test('ANTI-REGRESSION: unfinished reads the issue of a card missing from the board read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The board holds only card 5; card 29 has a job branch but is not on the board read.
  const board = [issue(5, { status: 'In progress' })];
  const closed = unfinishedFixture(board, { branches: [5, 29], issues: { 29: 'CLOSED' } });
  assert.equal(await closed.unfinished(), 0, closed.lines.join('\n'));
  assert.deepEqual(closed.lines, ['#5 continue: branch job/5', '#29 held: its card is closed, sweep class unknown']);

  const open = unfinishedFixture(board, { branches: [5, 29], issues: { 29: 'OPEN' } });
  assert.equal(await open.unfinished(), 1, open.lines.join('\n'));
  assert.equal(open.lines.length, 1, open.lines.join('\n'));
  assert.equal(open.lines[0], 'Unfinished jobs unknown: card #29 is open but not on the board read');

  const unreadable = unfinishedFixture(board, { branches: [5, 29], issues: {} });
  assert.equal(await unreadable.unfinished(), 1, unreadable.lines.join('\n'));
  assert.equal(unreadable.lines.length, 1, unreadable.lines.join('\n'));
  assert.match(unreadable.lines[0], /^Unfinished jobs unknown: .*#29\b.*Could not resolve to an issue/);
});

test('a coordinator start refuses a card whose job session still runs, and reads nothing', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const spaces = [space('spproject1', 'fabraik', [['tb1', '1']], null, root)];
  const job = jobFixture({ root, spaces, pages: READY_BOARD() });

  // An accepted start reads the board once.
  assert.equal(await job.start(5), 0, job.lines.join('\n'));
  assert.deepEqual(job.tracker.log.gh, START_READS);
  assert.equal(job.runs().length, 1);

  // Its job terminal now runs Claude: asking again is refused, naming it, with no read of GitHub and no start. Another card's
  // terminal and an unlabelled one are not this card's.
  job.addJob('t9', 5, 'claude');
  job.addJob('t8', 6, 'claude');
  job.terminals.push({ address: 't3', agent: 'node', cwd: ROOT, name: 'someone-else', parent: 't0', state: 'live', turn: 0 });
  job.lines.length = 0;
  const tabsBefore = job.app.filter((args) => args[1] === 'tab.new').length;
  assert.equal(await job.start(5), 1);
  assert.equal(job.lines.length, 1);
  assert.match(job.lines[0], /^Card 5 not started: .*\bt9\b/);
  assert.doesNotMatch(job.lines[0], /\bt8\b|\bt3\b/);
  assert.deepEqual(job.tracker.log.gh, START_READS, 'a refused start reads nothing from GitHub');
  assert.equal(job.runs().length, 1, 'a refused start runs nothing');
  assert.equal(job.app.filter((args) => args[1] === 'tab.new').length, tabsBefore);

  // A recovered shell in which Claude was later run by hand (its foreground is another process than the terminal's own) still
  // runs Claude for its card: refused as running, with no kill and no launch.
  const hand = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
  hand.addJob('t70', 5, 'claude');
  Object.assign(hand.details.t70, { pid: 6775, argv: ['/usr/bin/bash'], foreground: { name: 'claude', pid: 26544 } });
  assert.equal(await hand.start(5), 1);
  assert.match(hand.lines.join('\n'), /^Card 5 not started: .*\bt70\b.* is still running a program for it/);
  assert.deepEqual(hand.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], 'a refused start kills and runs nothing');

  // A coordinator terminal that names no HC_TERMINAL_ID refuses before it reads anything.
  const callsBefore = job.calls.length;
  const appBefore = job.app.length;
  job.lines.length = 0;
  assert.equal(await job.start(6, { parent: undefined }), 1);
  assert.deepEqual(job.lines, ['Card 6 not started: HC_TERMINAL_ID names no coordinator terminal.']);
  assert.equal(job.calls.length, callsBefore);
  assert.equal(job.app.length, appBefore, 'no herdr-app call');
  assert.deepEqual(job.tracker.log.gh, START_READS);
});

test('coordinator refuses a board read whose card content did not resolve', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5 is startable; the second Ready item's content did not resolve, so the read cannot say what else is startable.
  const board = () => [leanBoardPage([issue(5), leanNode({ id: 'PVTI_unresolved', title: 'Unresolved', status: 'Ready', content: null })])];
  const listed = trackerFor({ pages: board() });
  const lines = [];
  assert.equal(await listCards({ ...listed.options, print: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.ok(lines.some((line) => /unresolved/i.test(line)), `the refusal names the unresolved content: ${lines.join('\n')}`);
  assert.ok(!lines.some((line) => /no startable/i.test(line)), 'an incomplete read never reports an empty Ready column');

  const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: board() });
  assert.equal(await job.start(5), 1, job.lines.join('\n'));
  assert.ok(job.lines.some((line) => /unresolved/i.test(line)), `the refusal names the unresolved content: ${job.lines.join('\n')}`);
  assert.deepEqual(job.runs(), [], 'no job driver starts');
  assert.ok(!job.app.some((args) => args[0] === 'do'), 'no tab is opened');
});

test('coordinator lists and starts only the cards the lead\'s candidate rule takes', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // An omitted title must never put a forged candidate line into the listing.
  const card = (number, title, content = {}) =>
    leanNode({ id: `PVTI_${number}`, title, status: 'Ready', content: { __typename: 'Issue', number, title, blockers: [], ...content } });
  const board = () => [leanBoardPage([card(5, 'Card 5'), card(6, 'Proposed: Card 6'), card(7, 'Card 7\n#99 Forged candidate', { assignees: ['owner'] }),
    card(8, 'Card 8', { ...(KIND_TYPES ? { issueType: { name: KIND_TYPES.epic } } : { labels: [KIND_LABELS.epic] }), subIssuesSummary: { total: 2, completed: 0 } }),
    card(9, 'Card 9', { closingPullRequests: [{ number: 42 }] })])];
  const listed = trackerFor({ pages: board() });
  const lines = [];
  assert.equal(await listCards({ ...listed.options, print: (line) => lines.push(line) }), 0);
  assert.deepEqual(lines, ['#5 Card 5', 'Omitted #6 (proposal)', 'Omitted #7 (assigned)', 'Omitted #8 (epic)',
    'Omitted #9 (closing pull request)']);
  assert.deepEqual(listed.log.gh.sort(), [...WALK].sort());

  for (const number of [6, 7, 8, 9]) {
    const refused = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: board() });
    assert.equal(await refused.start(number), 1, `card ${number}: ${refused.lines.join('\n')}`);
    assert.deepEqual(refused.runs(), [], `card ${number} starts no job driver`);
    assert.ok(!refused.app.some((args) => args[0] === 'do'), `card ${number} opens no tab`);
  }
  const root = fabraikRepository(t);
  const started = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: board() });
  assert.equal(await started.start(5), 0, started.lines.join('\n'));
  assert.ok(started.app.some((args) => args[1] === 'tab.new'), 'card 5 opens its tab');
});

// A project other than the one starting, holding a running Codex job whose question is active, as 1126 and 331 start from. `start`
// takes the options for the coordinator start and `edit(job)` to reshape the job before it; `bind` takes the card and, for a Home launch, the product root.
const codexQuestionFixture = (t) => {
  const root = fabraikRepository(t);
  const other = join(dirname(root), 'palette');
  const state = join(dirname(root), 'question-state');
  const home = join(dirname(root), 'question-herdr');
  const bindDir = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(other);
  mkdirSync(bindDir, { recursive: true, mode: 0o700 });
  for (const [name, value] of Object.entries({ XDG_STATE_HOME: state, HERDR_APP_HOME: home })) {
    const original = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    });
  }

  const address = 't21';
  const created = 1_795_000_000_100;
  const parent = 't19';
  const runStart = '2026-11-19T15:01:00Z';
  const bind = (card, projectRoot = '') => {
    const bindingKey = createHash('sha256').update(other + '\0t21').digest('hex');
    writeFileSync(join(bindDir, 'bind-' + bindingKey + '.json'), JSON.stringify({
      ...(projectRoot ? { version: 2, projectRoot, spaceId: 'sppalette', tabId: 'tb21', workflow: OID } : { version: 1 }),
      root: other, repositoryId: 'R_palette', card, runStart,
      terminalAddress: 't21', terminalCreatedMs: 1_795_000_000_100, parentAddress: 't19',
      threadId: 'd5f5b050-364c-4c87-b7bf-1539dcbc2dc9',
    }), { mode: 0o600 });
  };
  bind(21);

  const id = '1f2e3d4c5b6a79880123456789abcdef';
  const folder = join(home, 'data', 'fabraik-asks', address, id);
  mkdirSync(folder, { recursive: true });
  const at = Date.now();
  const ask = {
    format: 1, id, terminal: 't21', pid: process.pid, repository: other, worktree: join(dirname(root), 'job-21'),
    card: '21', role: 'job', kind: 'question', toolName: 'request_user_input', terminalPid: 1021,
    terminalCreatedMs: 1_795_000_000_100, askedAt: at - 1000, deadline: at + 60_000,
    questions: [{ id: 'palette', header: 'Palette', question: 'Which palette?', options: [{ label: 'Blue', description: 'Cool shades' }] }],
  };
  /** @param {Record<string, unknown>} [options] @param {(job: ReturnType<typeof jobFixture>) => void} [edit] */
  const start = async (options = {}, edit = () => {}) => {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    job.addJob(address, 21, 'codex', 'working', { 'fabraik.space': 'sppalette', 'fabraik.runtime': 'codex', 'fabraik.runstart': runStart });
    const launch = ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-19T15:01:00Z', 'PRE_APPROVED_RUN_CARD=21',
      'FABRAIK_COORDINATED_JOB=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input'];
    Object.assign(job.details[address], {
      cwd: other, parent, created_ms: created, argv: launch,
      foreground: { name: 'codex', pid: 1021, argv: ['codex', '--no-daemon'], cwd: other },
      status: { app: 'codex', state: 'working' },
    });
    Object.assign(job.terminals[0], { cwd: other, parent, agent: 'codex' });
    edit(job);
    const code = await job.start(5, { cap: () => 1, now: () => at, ...options });
    return { code, runs: job.runs(), said: job.lines.join('\n') };
  };
  return { id, folder, ask, at, created, root, bind, start };
};

test('1126 an active Codex question frees a running place', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { id, folder, ask, at, created, root, bind, start } = codexQuestionFixture(t);

  const check = async (question, invalid, answers, launch) => {
    writeFileSync(join(folder, 'ask.json'), JSON.stringify(question));
    const available = await launch();
    assert.equal(available.code, 0, 'the other project has an active unanswered question: ' + available.said);
    assert.equal(available.runs.length, 1);
    assert.ok(runLabels(available.runs[0]).includes('fabraik.card=5'));

    for (const [why, fields] of Object.entries({ ...invalid, answered: {} })) {
      writeFileSync(join(folder, 'ask.json'), JSON.stringify({ ...question, ...fields }));
      if (why === 'answered') writeFileSync(join(folder, 'answer.json'), JSON.stringify({ format: 1, askId: id, by: 'panel', answers }));
      const occupied = await launch();
      assert.equal(occupied.code, 1, why);
      assert.deepEqual(occupied.runs, [], why);
      assert.match(occupied.said, /1 of 1 running places are taken \(cards 21\)/, why);
    }
  };

  await check(ask, {
    invalid: { questions: [] },
    expired: { deadline: at - 1 },
    repository: { repository: root },
    generation: { terminalCreatedMs: created + 1 },
  }, { palette: { choices: ['Blue'] } }, start);

  unlinkSync(join(folder, 'answer.json'));
  const productRepository = join(ask.repository, 'projects', 'palette');
  const worktree = join(ask.repository, 'worktrees', 'palette', 'job-21');
  mkdirSync(productRepository, { recursive: true });
  mkdirSync(worktree, { recursive: true });
  bind(21, productRepository);
  const marker = { ...ask, productRepository, worktree, questions: [{
    id: 'marker', header: 'Show me first', question: 'Did you remove the marker?',
    options: ['I removed the marker', 'Park the card'].map((label) => ({ label, description: `Choose ${label}` })),
  }] };
  await check(marker, { 'foreign launch': { repository: root } }, { marker: { choices: ['I removed the marker'] } },
    () => start({}, (job) => Object.assign(job.details.t21.labels, {
      'fabraik.repository': 'R_palette', 'fabraik.workflow': OID, 'herdr.space': 'sppalette', 'herdr.tab': 'tb21',
    })));
});

test('331 a Codex question frees the place of a job Herdr shows with no foreground only on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { id, folder, ask, bind, start } = codexQuestionFixture(t);
  writeFileSync(join(folder, 'ask.json'), JSON.stringify(ask));
  // Codex 0.177 reports no foreground for the job; the codexhome label is what its process proof reads.
  const unforegrounded = (labelled = true) => (job) => {
    delete job.details.t21.foreground;
    if (labelled) job.details.t21.labels['fabraik.codexhome'] = '/fixture/codex-home';
  };
  const taken = (attempt, why) => {
    assert.equal(attempt.code, 1, why);
    assert.deepEqual(attempt.runs, [], why);
    assert.match(attempt.said, /1 of 1 running places are taken \(cards 21\)/, why);
  };

  const proven = codexProcessProof();
  const freed = await start({ proveCodexProcess: proven.prove }, unforegrounded());
  assert.equal(freed.code, 0, 'a proven no-foreground job with an unanswered question takes no place: ' + freed.said);
  assert.equal(freed.runs.length, 1);
  assert.deepEqual(proven.calls, [{ address: 't21', thread: 'd5f5b050-364c-4c87-b7bf-1539dcbc2dc9', codexHome: '/fixture/codex-home' }]);

  taken(await start({ proveCodexProcess: codexProcessProof(0).prove }, unforegrounded()), 'a throwing proof');
  taken(await start({ proveCodexProcess: () => undefined }, unforegrounded()), 'a proof that returns no re-verifier');
  taken(await start({}, unforegrounded()), 'no proof given');
  const unlabelled = codexProcessProof();
  taken(await start({ proveCodexProcess: unlabelled.prove }, unforegrounded(false)), 'no codexhome label');
  assert.deepEqual(unlabelled.calls, [], 'no codexhome label: the proof is not called');

  const mismatched = codexProcessProof();
  bind(22);
  taken(await start({ proveCodexProcess: mismatched.prove }, unforegrounded()), 'a binding for another card');
  bind(21);
  writeFileSync(join(folder, 'answer.json'), JSON.stringify({
    format: 1, askId: id, by: 'panel', answers: { palette: { choices: ['Blue'] } },
  }));
  taken(await start({ proveCodexProcess: codexProcessProof().prove }, unforegrounded()), 'an answered ask');
});

test('a coordinator start counts running places from Herdr, and a job waiting on the owner takes none', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const spaces = () => [space('spproject1', 'fabraik', [['tb1', '1']], null, root)];
  // Two jobs run, one waits on the owner at a question menu, and a kept terminal holds a shell where Claude ran.
  const crowd = (job) => {
    job.addJob('t11', 11, 'claude', 'working');
    job.addJob('t12', 12, 'claude', 'blocked');
    job.addJob('t13', 13, 'bash');
    job.addJob('t14', 14, 'claude', 'done');
  };

  // At the cap of two the waiting job and the shell take no place: cards 11 and 14 do, so the start is refused and launches nothing.
  const full = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
  crowd(full);
  assert.equal(await full.start(5, { cap: () => 2 }), 1);
  assert.deepEqual(full.lines, ['Card 5 not started: 2 of 2 running places are taken (cards 11, 14); a job waiting on the owner takes none.']);
  assert.deepEqual(full.runs(), []);
  assert.ok(!full.app.some((args) => args[0] === 'do'), 'a refused start opens no tab');

  // Under the cap of three the same crowd leaves a place, and the launch happens inside the lock.
  const room = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
  crowd(room);
  const capLock = async (work) => {
    room.calls.push(['<lock>']);
    try {
      return await work();
    } finally {
      room.calls.push(['</lock>']);
    }
  };
  assert.equal(await room.start(5, { cap: () => 3, capLock }), 0, room.lines.join('\n'));
  const names = room.calls.map(([kind]) => kind);
  assert.deepEqual(room.runs(), [jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root)]);
  assert.ok(names.indexOf('<lock>') < names.indexOf('run') && names.indexOf('run') < names.indexOf('</lock>'), `the launch is inside the lock: ${names}`);
  assert.ok(room.calls.some(([kind, ...rest]) => kind === 'ls' && rest.includes('fabraik.role=job') && !rest.some((word) => word.startsWith('fabraik.card='))),
    'running places are listed across every job, not only this card');

  // A job just launched still shows the launch form's `env` in the foreground and no status: it takes a place at a cap of one, so
  // two quick starts cannot both take it.
  const starting = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
  starting.addJob('t11', 11, 'env', null);
  assert.equal(await starting.start(5, { cap: () => 1 }), 1);
  assert.deepEqual(starting.lines, ['Card 5 not started: 1 of 1 running places are taken (cards 11); a job waiting on the owner takes none.']);
  assert.deepEqual(starting.runs(), []);

  // A record that holds only the shell Herdr's keep substituted takes none.
  const shell = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
  shell.addJob('t13', 13, 'bash', null);
  assert.equal(await shell.start(5, { cap: () => 1 }), 0, shell.lines.join('\n'));
  assert.deepEqual(shell.runs(), [jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root)]);
});

// new behaviour: card #609. Oracle: its criterion that a per-machine cap counts only the jobs of its machine, and the plan's rule
// that a job's exact record decides. In process: two starts on one repository.
test("ANTI-REGRESSION: 609 a coordinator start counts only this machine's jobs, and a job that ends between the listing and its record takes no place", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const outcomes = {};
  for (const [row, arrange] of Object.entries({
    "another machine's unreadable job and a job that ended": (job) => {
      job.addJob('worker/t21', 21, 'claude', 'working', { 'fabraik.space': 'spremote' });
      job.replies['worker/t21'] = { code: 1, stdout: '', stderr: 'worker did not answer' };
      // Listed live, but its record is finished and shows no foreground.
      Object.assign(job.details.t11, { state: 'finished', reason: 'exited', exit_code: 0, status: null });
      delete job.details.t11.foreground;
    },
    'a live job of this machine': () => {},
    'a finished reply for another terminal': (job) => {
      job.replies.t11 = { code: 0, stdout: JSON.stringify({ ...job.details.t11, address: 't12', state: 'finished', foreground: null }), stderr: '' };
    },
  })) {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    job.addJob('t11', 11, 'claude', 'working', { 'fabraik.space': 'spother' });
    arrange(job);
    const code = await job.start(5, { cap: () => 1 });
    outcomes[row] = { code, launches: job.runs().length, refusal: code === 0 ? undefined : job.lines.join('\n') };
  }
  assert.deepEqual(outcomes, {
    "another machine's unreadable job and a job that ended": { code: 0, launches: 1, refusal: undefined },
    'a live job of this machine': { code: 1, launches: 0,
      refusal: 'Card 5 not started: 1 of 1 running places are taken (cards 11); a job waiting on the owner takes none.' },
    'a finished reply for another terminal': { code: 1, launches: 0,
      refusal: 'Card 5 not started: hc get t11 could not tell whether it is running and its status: unreadable reply' },
  });
});

// new behaviour: card #609. Oracle: its criterion that jobs belong to their machine, so a folder path another machine shows says
// nothing of this machine's folder of that path. In process: two starts on one repository.
test("609 a coordinator start ignores another machine's terminal in the same folder path", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const outcomes = {};
  for (const [row, cwd] of Object.entries({ "the card's worktree path": `${root}/.claude/worktrees/job-5`, 'no folder': undefined })) {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD(), branches: [5], worktrees: [5] });
    job.addJob('worker/t21', 21, 'claude', 'working');
    Object.assign(job.terminals[0], { cwd });
    job.details['worker/t21'].labels = {};
    const code = await job.start(5);
    outcomes[row] = { code, launches: job.runs().length, refusal: code === 0 ? undefined : job.lines.join('\n') };
  }
  const launched = { code: 0, launches: 1, refusal: undefined };
  assert.deepEqual(outcomes, { "the card's worktree path": launched, 'no folder': launched });
});

test('a coordinator start with the cap off admits a job however many running places are taken', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
  for (const card of [11, 12, 13, 14, 15]) job.addJob(`t${card}`, card, 'claude', 'working');
  assert.equal(await job.start(5, { cap: () => 'off' }), 0, job.lines.join('\n'));
  assert.deepEqual(job.runs(), [jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root)]);
  const machineWide = (call) => call[0] === 'ls' && JSON.stringify(call.filter((word, at) => call[at - 1] === '--label')) === JSON.stringify(['fabraik.role=job']);
  assert.ok(!job.calls.some(machineWide),
    'running places are not listed when the cap is off');
});

test('a coordinator start does not count a stopped job\'s place, and counts it again once it works', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const arrange = (status) => {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: [leanBoardPage([issue(12)])] });
    job.addJob('t11', 11, 'claude', status, { 'fabraik.stopped': 'context' });
    return job;
  };

  // A live Claude that is not working and carries the diagnosis label frees its place at a cap of one: card 12 starts.
  const stopped = arrange('done');
  assert.equal(await stopped.start(12, { cap: () => 1 }), 0, stopped.lines.join('\n'));
  assert.deepEqual(stopped.runs(), [jobRunArgs('fabraik-job-12', 12, 'tb-job-12', root)]);

  // The same job working again takes its place back, whatever its label says: the start is refused and launches nothing.
  const working = arrange('working');
  assert.equal(await working.start(12, { cap: () => 1 }), 1);
  assert.deepEqual(working.lines, ['Card 12 not started: 1 of 1 running places are taken (cards 11); a job waiting on the owner takes none.']);
  assert.deepEqual(working.runs(), []);
});

test('a coordinator start continues a stopped live job in its own terminal only when a place is free', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const arrange = () => {
    const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11] });
    job.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'context' });
    return job;
  };
  const changes = (job) => job.calls.filter(([kind]) => ['label', 'send', 'run', 'kill', 'rm'].includes(kind));

  // At the cap of one another running job holds the only place: refused, the label stays and nothing is sent.
  const full = arrange();
  full.addJob('t12', 12, 'claude', 'working');
  assert.equal(await full.start(11, { cap: () => 1 }), 1);
  assert.match(full.lines.join('\n'), /^Card 11 not started: 1 of 1 running places are taken \(cards 12\)/);
  assert.deepEqual(changes(full), [], 'a full cap changes nothing and sends nothing');
  assert.equal(full.details.t11.labels['fabraik.stopped'], 'context');

  // With a place free the label goes first, then the message is sent to the same terminal with no force, and no session launches.
  const room = arrange();
  assert.equal(await room.start(11, { cap: () => 1 }), 0, room.lines.join('\n'));
  assert.deepEqual(changes(room), [['label', 't11', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't11', 'Carry on with card #11.']]);
  assert.equal(room.details.t11.labels['fabraik.stopped'], '');
  assert.deepEqual(room.app.filter((args) => args[1] === 'tab.new'), [], 'no tab opens');

  // A stopped terminal with no job labels, found by its folder in the card's worktree, is continued in place, and no session starts beside it.
  const unlabelled = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage([issue(11, { status: 'In progress' })])],
    branches: [11], worktrees: [11] });
  unlabelled.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'overload' });
  Object.assign(unlabelled.terminals[0], { cwd: worktreeOf(11) });
  unlabelled.details.t11.labels = { 'fabraik.stopped': 'overload' };
  assert.equal(await unlabelled.start(11, { cap: () => 1 }), 0, unlabelled.lines.join('\n'));
  assert.deepEqual(changes(unlabelled), [['label', 't11', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't11', 'Carry on with card #11.']]);
  assert.deepEqual(unlabelled.app.filter((args) => args[1] === 'tab.new'), [], 'no tab opens');

  // Herdr stops showing the job's foreground after the start has judged it under the cap lock: refused, and nothing changes.
  const lost = arrange();
  let coordinatorRead = false;
  let foregroundLost = false;
  let readsSince = 0;
  const hc = async (args) => {
    const reply = await lost.hc(args);
    const [verb, address] = args;
    if (verb !== 'get') return reply;
    if (address === 't0') coordinatorRead = true;
    else if (address === 't11' && foregroundLost) readsSince += 1;
    else if (address === 't11' && coordinatorRead) {
      delete lost.details.t11.foreground;
      foregroundLost = true;
    }
    return reply;
  };
  assert.equal(await lost.start(11, { cap: () => 1, hc }), 1, lost.lines.join('\n'));
  assert.match(lost.lines.join('\n'), /^Card 11 not started: .*\bt11\b/);
  assert.deepEqual(changes(lost), []);
  assert.equal(lost.details.t11.labels['fabraik.stopped'], 'context');
  assert.equal(readsSince, 1);
});

// The commits and merged pull requests of the #514 cases, in MERGE_REPO, whose counted jobs are a home's, of its enrolled clone
// enrolled, and started at 2026-11-19T10:00:00Z.
const [HEAD_11, HEAD_12, OTHER_HEAD] = ['1'.repeat(40), '2'.repeat(40), '3'.repeat(40)];
const pullOf = (card, head, extra = {}) => ({ repo: MERGE_REPO, number: 100 + card, card, head, mergedAt: '2026-11-19T11:00:00Z', ...extra });
const atJob = (root, card, head, branch = `refs/heads/job/${card}`) => ({ path: `${root}/.claude/worktrees/job-${card}`, branch, head });
const mergeClone = (t) => {
  const root = enrolledRepository(t, 'enrolled');
  return { root, home: enrolledHome([root]) };
};
/** @param {{ root: string, home: string }} clone @param {{ branches?: number[], registered?: { path: string, branch?: string, head?: string }[], tips?: Record<number, string>, pulls?: Parameters<typeof mergedPulls>[1], pages?: unknown }} world */
function mergeWorld({ root, home }, { branches = [], registered = [], tips = {}, pulls = [], pages = READY_BOARD() }) {
  const job = homeJobFixture({ root, home, project: space('spproject1', 'enrolled', [['tb1', '1']], null, root), pages });
  const git = gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [], { root, branches, registered, tips, origin: `https://github.com/${MERGE_REPO}.git` });
  return { job, git, rawGh: mergedPulls(job.tracker.options.rawGh, pulls), options: { coordinatorRoot: home, repository: MERGE_REPO } };
}
/** @param {ReturnType<typeof mergeWorld>['job']} job @param {number} card @param {string} [status] @param {Record<string, unknown>} [labels] */
const addCounted = (job, card, status = 'working', labels = {}) => job.addJob(`t${card}`, card, 'claude', status,
  /** @type {Record<string, string>} */ ({ 'fabraik.repository': 'R_enrolled', ...labels }));
// What a start of card 5 came to: every line of a refusal, and of an admission only those about a counted job's place.
const placeOutcome = async (job, options) => {
  const code = await job.start(5, options);
  return { code, launches: job.runs().length, lines: code === 0 ? job.lines.filter((line) => line.includes('keeps its place')) : [...job.lines],
    removals: job.calls.filter(([verb]) => verb === 'kill' || verb === 'rm') };
};
const admitted = { code: 0, launches: 1, lines: [], removals: [] };
const refusedAt = (cap, cards, ...lines) => ({ code: 1, launches: 0, removals: [],
  lines: [`Card 5 not started: ${cap} of ${cap} running places are taken (cards ${cards}); a job waiting on the owner takes none.`, ...lines] });

// new behaviour: card #514, criterion 1. Oracle: the plan's Rule table. In process: three starts from one home on its one
// enrolled clone.
test('514 a coordinator start frees the place of each job whose exact pull request merged in its current run, before any cleanup', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const clone = mergeClone(t);
  const { root } = clone;
  const present = { branches: [11], registered: [atJob(root, 11, HEAD_11)], tips: { 11: HEAD_11 }, pulls: [pullOf(11, HEAD_11)] };
  const second = { branches: [12], registered: [atJob(root, 12, HEAD_12)], tips: { 12: HEAD_12 } };
  const outcomes = {};
  for (const [row, { cards, cap, ...world }] of Object.entries({
    'a card still open, its branch and worktree present': { cards: [11], cap: 1, ...present,
      pages: [leanBoardPage([issue(5), issue(11, { status: 'In progress' })])] },
    'one verified merge of three jobs at a cap of two': { cards: [11, 12, 13], cap: 2, ...second, pulls: [pullOf(12, HEAD_12)] },
    'two verified merges of three jobs at a cap of two': { cards: [11, 12, 13], cap: 2, branches: [...present.branches, ...second.branches],
      registered: [...present.registered, ...second.registered], tips: { ...present.tips, ...second.tips }, pulls: [pullOf(11, HEAD_11), pullOf(12, HEAD_12)] },
  })) {
    const { job, git, rawGh, options } = mergeWorld(clone, world);
    for (const card of cards) addCounted(job, card);
    outcomes[row] = await placeOutcome(job, { ...options, cap: () => cap, git, rawGh });
  }
  assert.deepEqual(outcomes, {
    'a card still open, its branch and worktree present': admitted,
    'one verified merge of three jobs at a cap of two': refusedAt(2, '11, 13'),
    'two verified merges of three jobs at a cap of two': admitted,
  });
});

// new behaviour: card #514, criterion 1. Oracle: the plan's Rule table. Every row but the Windows ones runs card 11 beside card
// 12, whose verified merge frees its place in the same start. Oracle of the two Windows rows, which run card 11 alone: the plan's
// claim R11.2, a home list path with no drive or share frees no place and one on a share is read. A reason the plan does not fix
// is read as <reason>. Recurring cost: one home with its clone, and one start in process for each row.
test('ANTI-REGRESSION: 514 a coordinator start keeps the place of a job whose merge is unproven or older than its current run', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const clone = mergeClone(t);
  const { root } = clone;
  const UNVERIFIED = 'Card 11 keeps its place: its merge could not be verified: ';
  const unverified = `${UNVERIFIED}<reason>.`;
  const reasonless = (line) => (line.startsWith(UNVERIFIED) && line !== `${UNVERIFIED}its checkout is on another branch.`
    && line.endsWith('.') && line.length > UNVERIFIED.length + 1 ? unverified : line);
  /** @param {{ registered?: { path: string, branch?: string, head?: string }[], tip?: string, pulls?: Parameters<typeof mergedPulls>[1] }} [row] */
  const arrange = ({ registered = [atJob(root, 11, HEAD_11)], tip = HEAD_11, pulls = [pullOf(11, HEAD_11)] } = {}) => mergeWorld(clone, {
    branches: [11, 12], registered: [...registered, atJob(root, 12, HEAD_12)], tips: { 11: tip, 12: HEAD_12 }, pulls: [...pulls, pullOf(12, HEAD_12)] });
  const beside = async ({ job, git, rawGh, options }) => {
    addCounted(job, 12);
    const outcome = await placeOutcome(job, { ...options, cap: () => 1, git, rawGh });
    return { ...outcome, lines: outcome.lines.map(reasonless) };
  };
  /** @param {ReturnType<typeof mergeWorld>} world @param {{ created?: string, labels?: Record<string, unknown> }} [run] */
  const counted = (world, { created, labels } = {}) => {
    addCounted(world.job, 11, 'working', labels);
    if (created) world.job.details.t11.created_ms = Date.parse(created);
    return world;
  };
  const outcomes = {};

  // Card 11 merged at 11:00, stopped, then continued in its terminal by a start at 12:00, its tip unchanged and its card closed again.
  const continued = arrange();
  addCounted(continued.job, 11, 'done', { 'fabraik.stopped': 'context' });
  const underway = trackerFor({ pages: [leanBoardPage([issue(11, { status: 'In progress' })])] });
  assert.equal(await continued.job.start(11, { ...continued.options, git: continued.git, rawGh: underway.options.rawGh }), 0, continued.job.lines.join('\n'));
  const labelled = continued.job.calls.filter(([verb]) => verb === 'label');
  continued.job.calls.length = 0;
  continued.job.lines.length = 0;
  outcomes['merged, then continued in the same terminal'] = { labelled, ...await beside(continued) };

  const unreadBranch = arrange({ registered: [] });
  const branchGit = unreadBranch.git;
  unreadBranch.git = (args) => {
    if (args[0] === 'rev-parse' && jobRefCard(args) === '11') throw new Error('fatal: unable to read the branch');
    return branchGit(args);
  };
  const unlisted = arrange();
  const listingGh = unlisted.rawGh;
  unlisted.rawGh = (args) => {
    if (args[1] === 'list' && args.includes('job/11')) throw new Error('HTTP 502: Bad Gateway');
    return listingGh(args);
  };
  const malformed = arrange();
  const viewingGh = malformed.rawGh;
  malformed.rawGh = (args) => (args[1] === 'view' && args.includes('111') ? '{' : viewingGh(args));
  // The listing of card 11's merged pull requests rewritten by `change`; its one valid row stays the one that matches.
  const relisted = (change) => {
    const world = arrange();
    const listing = world.rawGh;
    world.rawGh = (args) => (args[1] === 'list' && args.includes('job/11') ? JSON.stringify(change(JSON.parse(listing(args)))) : listing(args));
    return counted(world);
  };

  for (const [row, world] of Object.entries({
    'a new terminal on the old tip': counted(arrange(), { created: '2026-11-19T11:30:00Z' }),
    'merged at the instant the run started': counted(arrange(), { created: '2026-11-19T11:00:00Z' }),
    'no merged pull request': counted(arrange({ pulls: [] })),
    'its checkout detached on another commit': counted(arrange({ registered: [{ path: `${root}/.claude/worktrees/job-11`, head: OTHER_HEAD }] })),
    'its checkout on another branch': counted(arrange({ registered: [atJob(root, 11, HEAD_11, 'refs/heads/spike')] })),
    'a moved tip': counted(arrange({ registered: [], tip: OTHER_HEAD })),
    'two matching merged pull requests': counted(arrange({ pulls: [pullOf(11, HEAD_11), pullOf(11, HEAD_11, { number: 121 })] })),
    'a pull request from a fork': counted(arrange({ pulls: [pullOf(11, HEAD_11, { cross: true })] })),
    'a pull request onto another base': counted(arrange({ pulls: [pullOf(11, HEAD_11, { base: 'release' })] })),
    'a merge time that is not canonical UTC': counted(arrange({ pulls: [pullOf(11, HEAD_11, { mergedAt: '2026-12-26' })] })),
    'an unreadable run start': counted(arrange(), { labels: { 'fabraik.continued': 'yesterday' } }),
    'a run start that is not text': counted(arrange(), { labels: { 'fabraik.continued': ['1795082400000'] } }),
    'a branch read that fails': counted(unreadBranch),
    'a merged pull request listing that fails': counted(unlisted),
    'a malformed exact pull request read': counted(malformed),
    'a merged pull request listing that is not an array': relisted((rows) => ({ length: 0, rows })),
    'a listed merged pull request with no commit': relisted((rows) => [...rows, { number: 121 }]),
    'a listed merged pull request with a short commit': relisted((rows) => [...rows, { number: 121, headRefOid: HEAD_11.slice(0, 7) }]),
    'a listed merged pull request with a bad number': relisted((rows) => [...rows, { number: 0, headRefOid: OTHER_HEAD }]),
  })) outcomes[row] = await beside(world);

  const listPath = join(clone.home, '.agents', 'home-projects.json');
  const list = readFileSync(listPath);
  // A Windows start with card 11 counted alone, the home list giving its project's folder as `path`.
  const listedAt = async (path, { job, git, rawGh, options }) => {
    const { projects } = JSON.parse(String(list));
    projects[0].path = path;
    writeFileSync(listPath, JSON.stringify({ projects }));
    job.details.t0 = { ...WINDOWS_RUNNING, address: 't0', cwd: clone.home };
    addCounted(job, 11);
    const outcome = await placeOutcome(job, { ...options, platform: 'win32', cap: () => 1, git, rawGh });
    writeFileSync(listPath, list);
    return { ...outcome, lines: outcome.lines.map(reasonless) };
  };
  outcomes['on Windows, a home list path that names no drive or share'] = await listedAt(root, arrange());
  // Linux reads //path as the same folder and win32.parse as a share; the Git double still lists the paths normally spelt.
  outcomes['on Windows, a home list path on a share'] = await listedAt(`/${root}`,
    { ...mergeWorld({ root: `/${root}`, home: clone.home }, { pulls: [pullOf(11, HEAD_11)] }), git: arrange().git });

  const silent = refusedAt(1, '11');
  const named = refusedAt(1, '11', unverified);
  assert.deepEqual(outcomes, {
    'merged, then continued in the same terminal': { labelled: [['label', 't11', 'fabraik.stopped=', 'fabraik.continued=1795089600000']], ...silent },
    'a new terminal on the old tip': silent,
    'merged at the instant the run started': silent,
    'no merged pull request': silent,
    'its checkout detached on another commit': named,
    'its checkout on another branch': refusedAt(1, '11', `${UNVERIFIED}its checkout is on another branch.`),
    'a moved tip': named,
    'two matching merged pull requests': named,
    'a pull request from a fork': named,
    'a pull request onto another base': named,
    'a merge time that is not canonical UTC': named,
    'an unreadable run start': named,
    'a run start that is not text': named,
    'a branch read that fails': named,
    'a merged pull request listing that fails': named,
    'a malformed exact pull request read': named,
    'a merged pull request listing that is not an array': named,
    'a listed merged pull request with no commit': named,
    'a listed merged pull request with a short commit': named,
    'a listed merged pull request with a bad number': named,
    'on Windows, a home list path that names no drive or share': named,
    'on Windows, a home list path on a share': admitted,
  });
});

test('ANTI-REGRESSION: a coordinator start whose running places or cap cannot be read starts nothing and says why', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const bad = (address, replace) => (job) => {
    job.addJob(address, 11, 'claude', 'working');
    replace(job, address);
  };
  /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, Record<string, unknown>, RegExp][]} */
  const cases = [
    ['malformed JSON from hc get', bad('t11', (job, a) => { job.replies[a] = { code: 0, stdout: '{not json', stderr: '' }; }), {}, /t11/],
    ['hc get exiting 1', bad('t11', (job, a) => { job.replies[a] = { code: 1, stdout: '', stderr: 'no terminal t11' }; }), {}, /t11/],
    ['a missing status', bad('t11', (job, a) => { delete job.details[a].status; }), {}, /t11/],
    ['a live terminal with no foreground', bad('t11', (job, a) => { delete job.details[a].foreground; }), {}, /t11/],
    ['a live foreground with no pid', bad('t11', (job, a) => { job.details[a].foreground = {}; }), {}, /t11/],
    ['a live record with an empty argv', bad('t11', (job, a) => { job.details[a].argv = []; }), {}, /t11/],
    ['an hc ls entry with no state', bad('t11', (job) => { delete job.terminals[0].state; }), {}, /t11/],
    ['a cap of 0', (job) => job.addJob('t11', 11, 'claude', 'working'), { cap: () => 0 }, /cap/i],
    ['a cap file that cannot be read', () => {}, { cap: () => { throw new Error('lead.json is not JSON: Unexpected token'); } }, /lead\.json is not JSON/],
    ['a lock that stayed locked', () => {}, { capLock: async () => { throw new Error('cap.lock stayed locked for 5 s'); } }, /cap\.lock stayed locked/],
  ];
  for (const [label, arrange, options, cause] of cases) {
    const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
    arrange(job);
    assert.equal(await job.start(5, options), 1, `${label}: ${job.lines.join('\n')}`);
    assert.deepEqual(job.runs(), [], `${label} starts nothing`);
    assert.match(job.lines.join('\n'), /^Card 5 not started: /, label);
    assert.match(job.lines.join('\n'), cause, `${label} names its cause`);
  }
});

// The line of a start of card 5 refused at the live terminal `address`, whose process Herdr does not show.
const hiddenJobLine = (address) => `Card 5 not started: terminal ${address} is live but Herdr does not show its process; hc get ${address} --json shows its record`;

// new behaviour: card #513. Oracle: its criterion that a terminal whose process Herdr does not show is named with its cause.
// In process: seven starts on one repository.
test('513 a coordinator start names a job Herdr shows with no foreground and starts nothing: any job of this machine under a cap, a job of its own space with the cap off', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const otherSpace = { 'fabraik.space': 'spother' };
  const overloaded = { 'fabraik.stopped': 'overload' };
  const capOff = { cap: () => 'off' };
  const outcomes = {};
  const expected = {};
  for (const { scene, card = 11, status = 'working', labels = {}, options = {}, arrange = () => {} } of
    /** @type {{ scene: string, card?: number, status?: string, labels?: Record<string, string>, options?: object, arrange?: (record: Record<string, any>) => void }[]} */ ([ // any because it is a fixture's Herdr record
      { scene: 'under the cap, another card in another space', labels: otherSpace },
      { scene: 'under the cap, this card blocked in another space', card: 5, status: 'blocked', labels: otherSpace },
      { scene: 'under the cap, this card stopped in this space', card: 5, status: 'done', labels: overloaded },
      { scene: 'under the cap, a labelled Codex job outside the launch form', labels: { 'fabraik.runtime': 'codex' },
        arrange: (record) => Object.assign(record, { argv: ['codex'], status: { app: 'codex', state: 'working' } }) },
      { scene: 'cap off, another card in this space', options: capOff },
      { scene: 'cap off, this card stopped in this space', card: 5, status: 'done', labels: overloaded, options: capOff },
      { scene: 'cap off, a job of this space with no card label', options: capOff, arrange: (record) => delete record.labels['fabraik.card'] },
    ])) {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    job.addJob('t11', card, 'claude', status, labels);
    delete job.details.t11.foreground;
    arrange(job.details.t11);
    const code = await job.start(5, options);
    outcomes[scene] = { code, effects: job.calls.filter(([kind]) => ['run', 'kill'].includes(kind)), last: job.lines.at(-1) };
    expected[scene] = { code: 1, effects: [], last: hiddenJobLine('t11') };
  }
  assert.deepEqual(outcomes, expected);
});

// The exact `hc run` that resumes card `card`'s kept session in its tab `tab`, under the recorded session and run start, from
// the real repository `root` under the workflow version `commit`.
const resumeRunArgs = (card, tab, root, commit) => ['run', '--bg', '--keep', '--parent', 't0', '--outlive-parent', '--name', `fabraik-job-${card}`, '--cwd', root,
  '--label', 'herdr.space=spproject1', '--label', `herdr.tab=${tab}`, '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1',
  '--label', `fabraik.card=${card}`, '--label', `fabraik.session=${KEPT_SESSION}`, '--label', `fabraik.workflow=${commit}`, '--label', 'fabraik.model=sonnet', '--label', 'fabraik.effort=high', '--label', `fabraik.runstart=${KEPT_RUN}`,
  '--json', '--', '/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, `PRE_APPROVED_RUN_CARD=${card}`, 'FABRAIK_COORDINATED_JOB=1', pinMark(root, commit),
  'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(card)];

test('a coordinator start resumes a job whose kept terminal lost its session, under its recorded session and run start', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // After a restart card 5's kept terminal holds a shell where Claude ran; at a cap of one it takes no place, so its own
  // recovery is not refused.
  // Its record carries no workflow version, so it resumes under local main.
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live');
  launchesReplacement(job, 't20', workflowLabels(main));
  const looked = [];
  const options = { cap: () => 1, transcript: (id) => { looked.push(id); return id === KEPT_SESSION ? 'file' : undefined; } };
  assert.equal(await job.start(5, options), 0, job.lines.join('\n'));
  assert.ok(looked.includes(KEPT_SESSION), 'the recorded transcript is checked');

  // The old shell is ended, the replacement launched and read, and only then the old record removed.
  const effects = job.calls.filter(([kind, target]) => ['kill', 'run', 'rm'].includes(kind) || (kind === 'get' && target === 't20'))
    .map(([kind, target]) => (kind === 'run' ? 'run' : `${kind} ${target}`));
  assert.deepEqual(effects, ['kill t11', 'run', 'get t20', 'rm t11']);
  // The replacement resumes the recorded session under the same labels, run mark and card binding, as this coordinator's child.
  assert.deepEqual(job.runs(), [resumeRunArgs(5, 'tbjob5', root, main)]);

  // It is reported as resuming and not yet confirmed, never as resumed.
  const said = job.lines.join('\n');
  assert.match(said, /resuming/i);
  assert.match(said, /not yet confirmed/i);
  assert.doesNotMatch(said, /\bresumed\b/i);
});

// existing behaviour: card #513 pins that a record which contradicts its live listing starts nothing. Oracle: the plan's
// governing rule. In process: one start on one repository.
test('513 ANTI-REGRESSION: a coordinator start given a finished record for a job Herdr lists live kills and launches nothing', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live');
  launchesReplacement(job, 't20', workflowLabels(main));
  Object.assign(job.details.t11, { state: 'finished', foreground: null });
  const status = await job.start(5, { cap: () => 1, transcript: (id) => (id === KEPT_SESSION ? 'file' : undefined) });
  const said = job.lines.join('\n');
  assert.equal(status, 1, said);
  assert.match(said, /^Card 5 not started: .*\bt11\b/m);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], said);
});

// new behaviour: card #513. Oracle: the plan's governing rule, that a misdirected or contradictory reply stops the action.
// In process; recurring cost: three starts on one repository, the untouched one last, showing the fixture can act.
test("513 a coordinator start kills and launches nothing when a kept job's readable record names another terminal or has finished", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const startWith = async (fields) => {
    const job = resumeFixture(root);
    addKept(job, 't11', 5, 'live');
    launchesReplacement(job, 't20', workflowLabels(main));
    Object.assign(job.details.t11, fields);
    const status = await job.start(5, { cap: () => 'off', transcript: (id) => (id === KEPT_SESSION ? 'file' : undefined) });
    return { job, status, said: job.lines.join('\n') };
  };
  for (const [fields, line] of /** @type {[object, string][]} */ ([
    [{ address: 't12' }, 'Card 5 not started: hc get t11 could not tell whether it is running and its status: unreadable reply'],
    [{ state: 'finished' }, 'Card 5 not started: hc ls listed terminal t11 live, but its record is finished'],
  ])) {
    const { job, status, said } = await startWith(fields);
    assert.equal(status, 1, said);
    assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], said);
    assert.equal(job.lines.at(-1), line, said);
  }
  const { job, status, said } = await startWith({});
  assert.equal(status, 0, said);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run'].includes(kind)).map(([kind, target]) => (kind === 'run' ? 'run' : `${kind} ${target}`)), ['kill t11', 'run'], said);
});

// On macOS Herdr names a native Claude Code process after its version; the shell that started it is the terminal's own process.
const MAC_CLAUDE = liveRecord({ foreground: '2.1.356', argv: ['/bin/zsh', '-lic', 'claude'], status: { app: 'claude-code', state: 'done' }, pid: 100, foregroundPid: 101 });
MAC_CLAUDE.foreground.argv = ['claude', '--permission-mode', 'auto'];

test('ANTI-REGRESSION: on macOS a version-named Claude Code Coordinator cannot resume a retained job', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live');
  launchesReplacement(job, 't20', workflowLabels(main));
  job.details.t0 = { ...job.details.t0, ...MAC_CLAUDE };
  const options = { cap: () => 1, transcript: (id) => (id === KEPT_SESSION ? 'file' : undefined), platform: 'darwin' };
  assert.notEqual(await job.start(5, options), 0, job.lines.join('\n'));
  assert.match(job.lines.join('\n'), /is not the sole running Claude, Codex or Antigravity Coordinator/);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm', 'label', 'send'].includes(kind)), []);
});

// new behaviour: on macOS the process name is the version, so three signals must agree that it is Claude Code: Herdr's status
// app, the process's own first argument and the name's shape. A start that lacks one, or finds a second Coordinator or another
// parent, launches nothing.
test("on macOS a version-named Claude Code Coordinator starts a fresh job only as the sole Coordinator with Claude Code's status and first argument", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const spaces = () => [space('spproject1', 'fabraik', [['tb1', '1']], null, root)];
  const refusals = /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, Record<string, unknown>][]} */ ([
    ['the status app is codex', (job) => { job.details.t0.status = { app: 'codex', state: 'done' }; }, { platform: 'darwin' }],
    ['the first argument is node', (job) => { job.details.t0.foreground.argv = ['/usr/local/bin/node', '--permission-mode', 'auto']; }, { platform: 'darwin' }],
    ['the name is node', (job) => { job.details.t0.foreground.name = 'node'; }, { platform: 'darwin' }],
    ['the platform is not macOS', () => {}, {}],
    ['a second Coordinator runs', (job) => {
      job.coordinatorAddresses.push('t8');
      job.details.t8 = { ...job.details.t0, address: 't8' };
    }, { platform: 'darwin' }],
    ['the parent is not the Coordinator', () => {}, { platform: 'darwin', parent: 't9' }],
  ]);
  for (const [label, edit, options] of refusals) {
    const job = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
    job.details.t0 = { ...job.details.t0, ...structuredClone(MAC_CLAUDE) };
    edit(job);
    assert.notEqual(await job.start(5, options), 0, `${label}: ${job.lines.join('\n')}`);
    assert.match(job.lines.join('\n'), /is not the sole running Claude, Codex or Antigravity Coordinator/, label);
    assert.deepEqual(job.runs(), [], label);
  }

  const accepted = jobFixture({ root, spaces: spaces(), pages: READY_BOARD() });
  accepted.details.t0 = { ...accepted.details.t0, ...structuredClone(MAC_CLAUDE) };
  assert.equal(await accepted.start(5, { platform: 'darwin' }), 0, accepted.lines.join('\n'));
  assert.deepEqual(accepted.runs(), [jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root)]);
});

// new behaviour
test('1159 a resumed job relaunches on its recorded model and effort, not the settings or a named choice', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The kept record says fable at low; the settings say sonnet at high and the start names haiku at max.
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const recorded = { 'fabraik.model': 'fable', 'fabraik.effort': 'low' };
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), ...recorded });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...recorded });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file'), jobChoice: { model: 'haiku', effort: 'max', runtime: 'claude' } }), 0, job.lines.join('\n'));
  const [args] = job.runs();
  const labels = args.filter((_, i) => args[i - 1] === '--label');
  assert.ok(args.includes('ANTHROPIC_MODEL=fable') && args.includes('CLAUDE_CODE_EFFORT_LEVEL=low'), args.join(' '));
  assert.ok(labels.includes('fabraik.model=fable') && labels.includes('fabraik.effort=low'), labels.join(' '));
  assert.ok(!args.some((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=(sonnet|high|haiku|max)$/.test(word)), args.join(' '));
  assert.ok(job.lines.join('\n').includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), job.lines.join('\n'));
});

// new behaviour
test('1159 a resume whose recorded effort label is malformed is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'extreme' });
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const [, cause] = job.lines.join('\n').trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.ok(cause, `the refusal line: ${job.lines.join('\n')}`);
  assert.match(cause, /fabraik\.effort/);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour
test('1159 a resume whose records carry different model labels is refused and its records kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  addKept(job, 't12', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'sonnet', 'fabraik.effort': 'low' });
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const said = job.lines.join('\n');
  assert.match(said, /^Card 5's session .+ could not be resumed: its records carry different fabraik\.model labels \(fable, sonnet\); nothing was started\./, said);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour
test('1159 a legacy record kept beside its labelled replacement resumes on the replacement\'s model and effort', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Both records carry card 5's session and run start; only the later one carries the model and effort it was started on.
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', keptLabels(5));
  addKept(job, 't12', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  job.details.t12.argv = legacyArgv('ANTHROPIC_MODEL=fable', 'CLAUDE_CODE_EFFORT_LEVEL=low');
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const [args] = job.runs();
  assert.ok(args.includes('ANTHROPIC_MODEL=fable') && args.includes('CLAUDE_CODE_EFFORT_LEVEL=low'), args.join(' '));
});

// new behaviour
test('1159 a legacy record whose launch arguments disagree with its labelled replacement is refused and both kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'finished', keptLabels(5));
  job.details.t11.argv = legacyArgv('ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high');
  addKept(job, 't12', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  job.details.t12.argv = legacyArgv('ANTHROPIC_MODEL=fable', 'CLAUDE_CODE_EFFORT_LEVEL=low');
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  assert.ok(job.lines.join('\n').includes('its fabraik.model and fabraik.effort labels fable and low disagree with its launch arguments sonnet and high'), job.lines.join('\n'));
  assert.deepEqual(job.runs(), [], 'nothing is launched');
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour
test('1159 a Claude record whose launch sets its model twice is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  job.details.t11.argv = legacyArgv('ANTHROPIC_MODEL=fable', 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=low');
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  assert.ok(job.lines.join('\n').includes('its launch arguments carry ANTHROPIC_MODEL more than once'), job.lines.join('\n'));
  assert.deepEqual(job.runs(), [], 'nothing is launched');
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour
test('1159 a job recorded before model labels resumes on the settings even with a named choice', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', keptLabels(5));
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file'), jobChoice: { model: 'haiku', effort: 'max', runtime: 'claude' } }), 0, job.lines.join('\n'));
  const [args] = job.runs();
  assert.ok(args.includes('ANTHROPIC_MODEL=sonnet') && args.includes('CLAUDE_CODE_EFFORT_LEVEL=high'), args.join(' '));
  assert.ok(!args.some((word) => /haiku|max/.test(word)), args.join(' '));
  const said = job.lines.join('\n');
  assert.ok(said.includes('Card 5 started before its model and effort were recorded, so it resumes on sonnet at effort high; a named choice applies only to a job that starts fresh.'), said);
  assert.ok(!said.includes('keeps the model and effort it started on'), said);
});

// new behaviour
test('1211 a job recorded before model labels resumes on opus at medium under a saved Antigravity setting', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', keptLabels(5));
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'opus', 'fabraik.effort': 'medium' });
  const git = gitFor(settingsText({ coordinator: { runtime: 'antigravity' } }), [], { root, branches: [5] });
  assert.equal(await job.start(5, { git, cap: () => 1, ...resumeOptions('file'), jobChoice: { model: 'haiku', effort: 'max', runtime: 'claude' } }), 0, job.lines.join('\n'));
  const [args] = job.runs();
  assert.ok(args.includes('ANTHROPIC_MODEL=opus') && args.includes('CLAUDE_CODE_EFFORT_LEVEL=medium'), args.join(' '));
  assert.ok(!args.some((word) => /gemini/.test(word)), args.join(' '));
});

// A legacy job's record as Herdr keeps it: the argv of the real Claude launch, carrying the pair `entries`.
const legacyArgv = (...entries) => ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...entries,
  'claude', '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(5)];

// new behaviour
test('1159 a job recorded before model labels resumes on the model and effort its launch carried', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The launch carried sonnet at high; the settings now say opus at medium and the start names fable at low.
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'finished', keptLabels(5));
  job.details.t11.argv = legacyArgv('ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high');
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' });
  const git = gitFor(settingsText({ coordinator: { model: 'opus', effort: 'medium' } }), [], { root, branches: [5] });
  assert.equal(await job.start(5, { git, cap: () => 1, ...resumeOptions('file'), jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' } }), 0, job.lines.join('\n'));
  const [args] = job.runs();
  const labels = args.filter((_, i) => args[i - 1] === '--label');
  assert.ok(args.includes('ANTHROPIC_MODEL=sonnet') && args.includes('CLAUDE_CODE_EFFORT_LEVEL=high'), args.join(' '));
  assert.ok(labels.includes('fabraik.model=sonnet') && labels.includes('fabraik.effort=high'), labels.join(' '));
  assert.ok(!args.some((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=(opus|medium|fable|low)$/.test(word)), args.join(' '));
  assert.ok(job.lines.join('\n').includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), job.lines.join('\n'));
});

// new behaviour
test('1159 a legacy resume whose launches carried different models or a half pair is refused and its records kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const pair = (model, effort) => legacyArgv(`ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`);
  for (const { records, cause } of [
    { records: [pair('sonnet', 'high'), pair('haiku', 'low')], cause: 'its records were launched on different models and efforts (sonnet at high, haiku at low)' },
    { records: [legacyArgv('ANTHROPIC_MODEL=sonnet')], cause: 'its launch arguments carry ANTHROPIC_MODEL but no CLAUDE_CODE_EFFORT_LEVEL' },
  ]) {
    const job = resumeFixture(root);
    records.forEach((argv, i) => {
      const address = `t${11 + i}`;
      addKept(job, address, 5, 'finished', keptLabels(5));
      job.details[address].argv = argv;
    });
    launchesReplacement(job, 't20', workflowLabels(main));
    assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
    assert.ok(job.lines.join('\n').includes(cause), `${cause}: ${job.lines.join('\n')}`);
    assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
  }
});

// new behaviour
test('1159 a resumed replacement whose model label differs from its record is refused', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'sonnet', 'fabraik.effort': 'low' });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const said = job.lines.join('\n');
  assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
  assert.match(said, /fabraik\.model/);
  assert.deepEqual(job.calls.filter(([kind]) => kind === 'rm').map(([, target]) => target), ['t20'], 'only the replacement is removed');
  assert.ok(job.terminals.some(({ address }) => address === 't11'), 'the old record is kept');
});

// new behaviour
test('1159 a resumed replacement whose effort label differs from its record is refused', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), 'fabraik.model': 'fable', 'fabraik.effort': 'low' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), 'fabraik.model': 'fable', 'fabraik.effort': 'high' });
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const said = job.lines.join('\n');
  assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
  assert.match(said, /fabraik\.effort/);
  assert.deepEqual(job.calls.filter(([kind]) => kind === 'rm').map(([, target]) => target), ['t20'], 'only the replacement is removed');
  assert.ok(job.terminals.some(({ address }) => address === 't11'), 'the old record is kept');
});

// new behaviour
test('1159 a resume whose record carries only one of the model and effort labels is refused', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', { ...keptLabels(5), 'fabraik.model': 'fable' });
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const [, cause] = job.lines.join('\n').trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.ok(cause, `the refusal line: ${job.lines.join('\n')}`);
  assert.match(cause, /fabraik\.effort/);
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour
test('1159 a Claude resume whose labels disagree with its own launch arguments is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' });
  job.details.t11.argv = legacyArgv('ANTHROPIC_MODEL=fable', 'CLAUDE_CODE_EFFORT_LEVEL=low');
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const [, cause] = job.lines.join('\n').trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.equal(cause, 'its fabraik.model and fabraik.effort labels sonnet and high disagree with its launch arguments fable and low', job.lines.join('\n'));
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

test('1159 a Claude resume whose labels have no pair in its own launch arguments is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' });
  job.details.t11.argv = legacyArgv();
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, job.lines.join('\n'));
  const [, cause] = job.lines.join('\n').trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.equal(cause, 'its fabraik.model and fabraik.effort labels sonnet and high disagree with its launch arguments, which carry none', job.lines.join('\n'));
  assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], 'nothing is ended, launched or removed');
});

// new behaviour: a Herdr job waits in Awaiting push only for the show-me-first marker, so a restart resumes a card there
// as it resumes an underway job only while the card carries the marker; its prompt has it re-run the Herdr wait verdict
// and, where the card is still marked, ask the owner again through its question menu. A claim does not record Herdr, so
// an unmarked card in Awaiting push is an ordinary job waiting on the owner and stays held.
test('967 an Awaiting push card restarts only while it carries show-me-first', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const waiting = (labels) => {
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob5', 'job 5']], null, root)],
      pages: [leanBoardPage([leanNode({ id: 'PVTI_5', title: 'Card 5', status: 'Awaiting push', content: { __typename: 'Issue', number: 5, blockers: [], labels } })])],
      branches: [5] });
    addKept(job, 't11', 5, 'live');
    launchesReplacement(job, 't20', workflowLabels(main));
    return job;
  };

  const marked = waiting(['show-me-first']);
  assert.equal(await marked.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, marked.lines.join('\n'));
  assert.deepEqual(marked.runs(), [resumeRunArgs(5, 'tbjob5', root, main)]);

  const unmarked = waiting([]);
  assert.equal(await unmarked.start(5, { cap: () => 1, ...resumeOptions('file') }), 1, unmarked.lines.join('\n'));
  assert.match(unmarked.lines.join('\n'), /^Card 5 is not started: .*held: .*Awaiting push/m);
  assert.deepEqual(unmarked.runs(), [], 'nothing is launched');
});

test('929 routes fresh jobs from their verified current coordinator', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const ready = (root = ROOT) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root)], pages: READY_BOARD() });
  const settings = (runtime, runtimes = ['claude', 'codex']) => gitFor(settingsText({ runtimes, coordinator: { runtime, model: 'sonnet', effort: 'high' } }), []);
  const observedCodex = { ...liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100 }), cwd: ROOT };

  const root = fabraikRepository(t);
  const claude = ready(root);
  assert.equal(await claude.start(5, { git: settings('codex') }), 0, claude.lines.join('\n'));
  assert.deepEqual(claude.runs(), [jobRunArgs('fabraik-job-5', 5, 'tbjob5', root)], 'the live Claude Coordinator supplies the unchanged child even when Codex is saved');

  const codex = ready();
  codex.details.t0 = { ...observedCodex, address: 't0' };
  const codexExit = await codex.start(5, { git: settings('claude') });
  assertStartReadsOnly(codex, 'the live Codex override must hold, never start a Claude child');
  assert.equal(codexExit, 1, codex.lines.join('\n'));
  assert.match(codex.lines.join('\n'), /(?=.*\bCodex\b)(?=.*(?:bind|guard))/i, 'the hold names the remaining activation gate');

  const wrongCaller = ready();
  const wrongCallerExit = await wrongCaller.start(5, { parent: 't99' });
  assertStartReadsOnly(wrongCaller, 'a different caller address authorizes no mutation');
  assert.equal(wrongCallerExit, 1, wrongCaller.lines.join('\n'));
  assert.match(wrongCaller.lines.join('\n'), /coordinator|parent/i);

  const replaced = ready();
  replaced.details.t1 = { ...replaced.details.t0, address: 't1' };
  const replacedExit = await replaced.start(5, { capLock: (work) => {
    replaced.coordinatorAddresses = ['t1'];
    return work();
  } });
  assertStartReadsOnly(replaced, 'a Coordinator replaced before taking the lock authorizes no mutation');
  assert.equal(replacedExit, 1, replaced.lines.join('\n'));
  assert.match(replaced.lines.join('\n'), /coordinator|parent/i);

  const stopped = ready();
  stopped.details.t0 = { ...liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 }), address: 't0', cwd: ROOT };
  const stoppedExit = await stopped.start(5);
  assertStartReadsOnly(stopped, 'a kept shell cannot route a fresh job');
  assert.equal(stoppedExit, 1, stopped.lines.join('\n'));
  assert.match(stopped.lines.join('\n'), /coordinator/i);

  const mixed = ready();
  mixed.coordinatorAddresses.push('t1');
  mixed.details.t1 = { ...observedCodex, address: 't1' };
  const mixedExit = await mixed.start(5);
  assertStartReadsOnly(mixed, 'multiple live runtimes do not authorize a child');
  assert.equal(mixedExit, 1, mixed.lines.join('\n'));
  assert.match(mixed.lines.join('\n'), /coordinator/i);

  const uninstalled = ready();
  uninstalled.details.t0 = { ...observedCodex, address: 't0' };
  const uninstalledExit = await uninstalled.start(5, { git: settings('claude', ['claude']) });
  assertStartReadsOnly(uninstalled, 'the foreground runtime must be installed');
  assert.equal(uninstalledExit, 1, uninstalled.lines.join('\n'));
  assert.match(uninstalled.lines.join('\n'), /not installed/i);
});

// A Codex job launch keeps the menu flag but carries no session hook setting.
const assertNoHookSetting = (runs, label) => {
  assert.ok(runs.length > 0, `${label}: a launch ran`);
  for (const args of runs) {
    assert.ok(!args.some((arg) => /hooks\.(?:Pre|Post)ToolUse|matcher="\^?request_user_input/.test(arg)), `${label}: no hook setting`);
  }
};

// Card 5's fresh start from `root` under a live `parentRuntime` Coordinator whose fetched main holds the settings `settings`.
/** @param {string} root @param {string} parentRuntime @param {object} settings */
function projectStart(root, parentRuntime, settings) {
  /** @type {Omit<ReturnType<typeof space>, 'tabs'> & {
   *   tabs: { id: string, name: string, terminals?: { terminal: string, pane: string }[] }[]
   * }} */
  const project = space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root);
  const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), project], pages: READY_BOARD() });
  if (parentRuntime === 'codex') job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: root };
  if (parentRuntime === 'antigravity') job.details.t0 = { ...agyRecord('idle'), address: 't0', cwd: root };
  const git = gitFor(settingsText(settings), [], { root });
  const start = (choice = {}) => job.start(5, {
    git,
    checkCodexHooks: async () => ({
      status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => job.calls.push(['<verify-executable>']),
    }),
    readCodexBinding: () => null,
    ...choice,
  });
  return { job, project, start };
}

// new behaviour
test('1127 starts the requested runtime in the same Herdr project tab', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit } = pinnedProject(t);
  const ready = (parentRuntime, savedRuntime, runtimes = ['claude', 'codex']) => projectStart(root, parentRuntime,
    { runtimes, coordinator: { runtime: savedRuntime, model: 'sonnet', effort: 'high' } });

  // An Antigravity Coordinator starts a Claude Code job at opus and medium, whatever model the setting names for itself.
  /** @type {{ model: string, effort: string, runtime: 'codex' }} */
  const named = { model: 'gpt-6-sol', effort: 'high', runtime: 'codex' };
  /** @type {[string, string, string | undefined, string, { runtimes?: string[], jobChoice?: typeof named, carries?: string[] }?][]} */
  const rows = [
    ['claude', 'claude', 'codex', codexExecutable],
    ['codex', 'codex', 'claude', 'claude'],
    ['claude', 'codex', undefined, 'claude'],
    ['codex', 'claude', undefined, codexExecutable],
    ['antigravity', 'antigravity', undefined, 'claude', { carries: ['ANTHROPIC_MODEL=opus', 'CLAUDE_CODE_EFFORT_LEVEL=medium'] }],
    ['antigravity', 'antigravity', undefined, codexExecutable, { runtimes: ['codex'] }],
    ['antigravity', 'antigravity', 'codex', codexExecutable],
    ['antigravity', 'antigravity', undefined, codexExecutable, { jobChoice: named, carries: ['-m gpt-6-sol -c model_reasoning_effort=high'] }],
  ];
  for (const [parentRuntime, savedRuntime, requested, executable, { runtimes, jobChoice, carries = [] } = {}] of rows) {
    const { job, project, start } = ready(parentRuntime, savedRuntime, runtimes);
    const label = [parentRuntime, requested ?? 'omitted', runtimes?.join('+') ?? 'both installed', jobChoice?.model ?? 'no model'].join(', ');
    assert.equal(await start({ ...(requested ? { runtimeOverride: requested } : {}), ...(jobChoice ? { jobChoice } : {}) }), 0, label + ': ' + job.lines.join('\n'));
    assert.equal(job.runs().length, 1, label);
    const [run] = job.runs();
    assert.equal(nativeArgv(run).slice(1).find((word) => !/^\w+=/.test(word)), executable, label);
    for (const words of carries) assert.ok(` ${run.join(' ')} `.includes(` ${words} `), `${label} carries ${words}: ${run.join(' ')}`);
    assert.deepEqual(run.slice(0, 6), ['run', '--bg', '--keep', '--parent', 't0', '--outlive-parent'], label);
    assert.equal(run[run.indexOf('--cwd') + 1], root, label);
    const labels = run.filter((_, i) => run[i - 1] === '--label');
    for (const mark of ['herdr.space=spproject1', 'herdr.tab=tbjob5', 'fabraik.space=spproject1', 'fabraik.card=5', `fabraik.workflow=${commit}`]) {
      assert.ok(labels.includes(mark), label + ' carries ' + mark);
    }
    assert.deepEqual(run.filter((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT=')), [pinMark(root, commit)], label);
    assert.ok(!labels.some((mark) => mark.startsWith('fabraik.repository=')), `${label} carries no repository: ${labels.join(' ')}`);
    assert.deepEqual(project.tabs.find(({ name }) => name === 'job 5')?.terminals, [{ terminal: 't10', pane: 'p-t10' }], label);
    if (requested === 'codex') {
      const launch = job.calls.findIndex(([kind]) => kind === 'run');
      assert.deepEqual(job.calls[launch - 1], ['<verify-executable>'], 'final executable verification directly precedes launch');
    }
  }

  const uninstalled = ready('claude', 'claude', ['claude']);
  assert.equal(await uninstalled.start({ runtimeOverride: 'codex' }), 1, uninstalled.job.lines.join('\n'));
  assert.match(uninstalled.job.lines.join('\n'), /\bjob runtime codex\b[^\n]*\bnot installed\b/i);
  assertStartReadsOnly(uninstalled.job, 'an uninstalled requested job runtime changes nothing');
});

// The program a job launch runs, then the words that choose its model and effort.
const sessionOf = (run) => {
  const argv = nativeArgv(run);
  return [argv.slice(1).find((word) => !/^\w+=/.test(word)),
    ...argv.filter((word, i) => /^(?:ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL|model_reasoning_effort)=/.test(word) || argv[i - 1] === '-m')];
};
const claudeSession = (model, effort) => ['claude', `ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`];
const BOTH_RUNTIMES = { runtimes: ['claude', 'codex'] };

// new behaviour
test('776 a fresh job starts on the configured default runtime under every coordinator, with a model that runtime runs', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root } = pinnedProject(t);
  const saved = (runtime, model) => ({ runtime, model, effort: 'high' });
  /** @type {[string, string, object, object, string[]][]} */
  const rows = [
    ['default codex, live claude', 'claude', { defaultJobRuntime: 'codex', coordinator: saved('claude', 'sonnet') }, {}, [codexExecutable]],
    ['default codex, live codex', 'codex', { defaultJobRuntime: 'codex', coordinator: saved('codex', 'gpt-6.2-sol') }, {}, [codexExecutable]],
    ['default codex, live antigravity', 'antigravity', { defaultJobRuntime: 'codex', coordinator: saved('antigravity', 'gemini-4-neon-high') }, {}, [codexExecutable]],
    ['default claude, saved claude sonnet', 'claude', { defaultJobRuntime: 'claude', coordinator: saved('claude', 'sonnet') }, {}, claudeSession('sonnet', 'high')],
    ['default claude, saved codex gpt-6.2-sol', 'codex', { defaultJobRuntime: 'claude', coordinator: saved('codex', 'gpt-6.2-sol') }, {}, claudeSession('opus', 'medium')],
    ['default claude, saved codex opus', 'codex', { defaultJobRuntime: 'claude', coordinator: saved('codex', 'opus') }, {}, claudeSession('opus', 'high')],
    ['default claude, saved codex us.anthropic.claude-sonnet-4-6', 'codex', { defaultJobRuntime: 'claude', coordinator: saved('codex', 'us.anthropic.claude-sonnet-4-6') }, {},
      claudeSession('us.anthropic.claude-sonnet-4-6', 'high')],
    ['default claude, saved codex gpt-9-unlisted', 'codex', { defaultJobRuntime: 'claude', coordinator: saved('codex', 'gpt-9-unlisted') }, {}, claudeSession('gpt-9-unlisted', 'high')],
    ['default claude, saved antigravity', 'antigravity', { defaultJobRuntime: 'claude', coordinator: saved('antigravity', 'gemini-4-neon-high') }, {}, claudeSession('opus', 'medium')],
    ['no default, --runtime claude, saved codex gpt-6.2-sol', 'codex', { coordinator: saved('codex', 'gpt-6.2-sol') }, { runtimeOverride: 'claude' }, claudeSession('opus', 'medium')],
  ];
  const launched = {};
  for (const [row, live, settings, choice] of rows) {
    const { job, start } = projectStart(root, live, { ...BOTH_RUNTIMES, ...settings });
    assert.equal(await start(choice), 0, `${row}: ${job.lines.join('\n')}`);
    launched[row] = job.runs().map(sessionOf);
  }

  // On macOS a version-named Claude Code Coordinator can start no Codex job, the default included, and says how to start.
  const mac = projectStart(root, 'claude', { ...BOTH_RUNTIMES, defaultJobRuntime: 'codex' });
  mac.job.details.t0 = { ...mac.job.details.t0, ...structuredClone(MAC_CLAUDE) };
  const status = await mac.start({ platform: 'darwin' });
  const remedied = mac.job.lines.some((line) => line.includes('defaultJobRuntime') && line.includes('--runtime claude')
    && !line.includes('is not the sole running'));
  assert.deepEqual({ ...launched, macOS: { refused: status !== 0 && remedied, launched: mac.job.runs().map(sessionOf) } },
    { ...Object.fromEntries(rows.map(([row, , , , session]) => [row, [session]])), macOS: { refused: true, launched: [] } }, mac.job.lines.join('\n'));
});

// new behaviour
test('776 a runtime or model named for one start wins for that start only', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root } = pinnedProject(t);
  const plainCodex = [codexExecutable];
  /** @type {[string, string, string, object, string[], string[]][]} */
  const rows = [
    ['--runtime claude over codex', 'claude', 'codex', { runtimeOverride: 'claude' }, claudeSession('sonnet', 'high'), plainCodex],
    ['a Claude model over codex', 'claude', 'codex', { jobChoice: { model: 'haiku', effort: 'max', runtime: 'claude' } }, claudeSession('haiku', 'max'), plainCodex],
    ['--runtime codex over claude', 'codex', 'claude', { runtimeOverride: 'codex' }, plainCodex, claudeSession('sonnet', 'high')],
    ['a Codex model over claude', 'codex', 'claude', { jobChoice: { model: 'gpt-6-sol', effort: 'low', runtime: 'codex' } },
      [codexExecutable, 'gpt-6-sol', 'model_reasoning_effort=low'], claudeSession('sonnet', 'high')],
  ];
  const launched = {};
  for (const [row, live, defaultJobRuntime, choice] of rows) {
    const settings = { ...BOTH_RUNTIMES, defaultJobRuntime, coordinator: { runtime: live, model: 'sonnet', effort: 'high' } };
    launched[row] = [];
    for (const named of [choice, {}]) {
      const { job, start } = projectStart(root, live, settings);
      assert.equal(await start(named), 0, `${row}: ${job.lines.join('\n')}`);
      launched[row].push(...job.runs().map(sessionOf));
    }
  }
  assert.deepEqual(launched, Object.fromEntries(rows.map(([row, , , , named, next]) => [row, [named, next]])));
});

// new behaviour
test('776 a recorded job resumes on its own runtime under the opposite default', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit: workflow } = pinnedProject(t);
  const settings = (defaultJobRuntime) => ({ ...BOTH_RUNTIMES, defaultJobRuntime, coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } });
  const launched = {};
  for (const [live, defaultJobRuntime] of [['claude', 'codex'], ['codex', 'claude']]) {
    const { job, start } = projectStart(root, live, settings(defaultJobRuntime));
    assert.equal(await start(), 0, job.lines.join('\n'));
    launched[defaultJobRuntime] = job.runs().map(sessionOf);
  }
  assert.deepEqual(launched, { codex: [[codexExecutable]], claude: [claudeSession('sonnet', 'high')] }, 'a fresh start uses the default');

  const git = (defaultJobRuntime) => gitFor(settingsText(settings(defaultJobRuntime)), [], { root, branches: [5] });
  const recorded = { 'fabraik.model': 'fable', 'fabraik.effort': 'low' };
  const claude = resumeFixture(root);
  addKept(claude, 't11', 5, 'live', { ...keptLabels(5), ...recorded });
  launchesReplacement(claude, 't20', { ...workflowLabels(workflow), ...recorded });
  assert.equal(await claude.start(5, { cap: () => 1, ...resumeOptions('file'), git: git('codex') }), 0, claude.lines.join('\n'));
  assert.deepEqual(claude.runs().map(sessionOf), [claudeSession('fable', 'low')]);
  const [resumed] = claude.runs();
  assert.equal(resumed[resumed.indexOf('--resume') + 1], KEPT_SESSION, resumed.join(' '));

  const bound = codexJobFixture(true, undefined, { root, workflow });
  bound.launch('t14h', 't90', KEPT_RUN);
  assert.equal(await bound.start({ git: git('claude') }), 0, bound.job.lines.join('\n'));
  assert.deepEqual(bound.job.runs().map((run) => sessionOf(run)[0]), [codexExecutable]);
  assert.ok(bound.job.runs()[0].includes(KEPT_SESSION), bound.job.runs()[0].join(' '));
});

// new behaviour
test('1127 a runtime request cannot switch a recorded job', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const claude = resumeFixture(root);
  addKept(claude, 't11', 5, 'finished');
  launchesReplacement(claude, 't20', workflowLabels(pinGit(root, 'rev-parse', 'refs/heads/main')));

  const bound = codexJobFixture(true);
  bound.launch('t14h', 't90', KEPT_RUN);

  const stopped = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)],
    pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11], worktrees: [11] });
  stopped.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'overload' });
  Object.assign(stopped.terminals[0], { cwd: worktreeOf(11) });
  Object.assign(stopped.details.t11, { cwd: worktreeOf(11), labels: { 'fabraik.stopped': 'overload' } });

  for (const { job, status, recorded } of [
    { job: claude, status: await claude.start(5, { ...resumeOptions('file'), runtimeOverride: 'codex' }), recorded: /recorded (?:job )?runtime (?:is )?claude\b/i },
    { job: bound.job, status: await bound.start({ runtimeOverride: 'claude' }), recorded: /recorded (?:job )?runtime (?:is )?codex\b/i },
    { job: stopped, status: await stopped.start(11, { runtimeOverride: 'codex' }), recorded: /recorded (?:job )?runtime (?:is )?claude\b/i },
  ]) {
    const output = job.lines.join('\n');
    assert.equal(status, 1, output);
    assert.match(output, recorded);
    assertStartReadsOnly({ ...job, calls: job.calls.filter(([kind]) => !kind.startsWith('<')) }, 'a conflicting choice changes nothing');
  }

  stopped.calls.length = 0;
  stopped.lines.length = 0;
  assert.equal(await stopped.start(11), 0, stopped.lines.join('\n'));
  assert.deepEqual(stopped.calls.filter(([kind]) => !['ls', 'get'].includes(kind)),
    [['label', 't11', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't11', 'Carry on with card #11.']]);
});

// Make the stop marker and the current Herdr records observable through the real start command. With `workflow` a Codex job's
// binding and label name that commit.
/** @param {string} root @param {string} foreground @param {string} [workflow] */
function stoppedRuntimeFixture(root, foreground, workflow) {
  const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root)],
    pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5] });
  job.addJob('t15', 5, foreground, 'done', { 'fabraik.stopped': 'overload' });
  const [entry] = job.terminals;
  entry.cwd = root;
  delete entry.agent;
  const record = job.details.t15;
  record.cwd = root;
  record.foreground.cwd = root;
  // A stopped Codex job continues only on its Codex hooks, binding and proven process, so the record carries what its binding
  // names and every start passes those checks.
  Object.assign(record, { parent: 't90', created_ms: 1795090122663 });
  Object.assign(record.labels, { 'herdr.space': 'spproject1', 'fabraik.runstart': RUN_AT, ...(workflow ? { 'fabraik.workflow': workflow } : {}) });
  const binding = { version: workflow ? 3 : 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT, terminalAddress: 't15',
    terminalCreatedMs: record.created_ms, parentAddress: 't90', threadId: KEPT_SESSION, ...(workflow ? { workflow } : {}) };
  const start = job.start;
  job.start = (card, options = {}) => start(card, {
    checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }),
    readCodexBinding: () => binding,
    proveCodexProcess: codexProcessProof().prove,
    ...options,
  });
  return { job, record };
}

async function assertStoppedRuntimeChoice(job, purpose, options, continued) {
  const status = await job.start(5, options);
  const output = `${purpose}: ${job.lines.join('\n')}`;
  if (!continued) {
    assert.equal(status, 1, output);
    assert.match(output, /the recorded job runtime at t15 could not be verified/i);
    assertStartReadsOnly(job, purpose);
    assert.equal(job.details.t15.labels['fabraik.stopped'], 'overload', purpose);
    return;
  }
  assert.equal(status, 0, output);
  assert.deepEqual(job.calls.filter(([kind]) => !['ls', 'get'].includes(kind)),
    [['label', 't15', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't15', 'Carry on with card #5.']], purpose);
  assert.equal(job.details.t15.labels['fabraik.stopped'], '', purpose);
  assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), [], purpose);
  assert.deepEqual(trackerWrites(job), [], purpose);
}

// new behaviour
test('1127 refuses conflicting stopped job runtime evidence', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const { root } = pin;
  const launch = {
    claude: nativeArgv(jobRunArgs('fabraik-job-5', 5, 'tbjob5', root)),
    codex: nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined)),
    pinned: nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined, undefined, undefined, pin)),
    lost: ['codex', '--no-daemon'],
  };
  const git = gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root, branches: [5] });

  for (const { purpose, retained, foreground, requested, label, claudeSession = false, continued = false } of [
    { purpose: 'a Codex foreground contradicts retained Claude launch', retained: 'claude', foreground: 'codex', requested: 'codex' },
    { purpose: 'a Claude foreground contradicts retained Codex launch', retained: 'codex', foreground: 'claude', requested: 'claude' },
    { purpose: 'a Codex runtime label contradicts the Claude launch and foreground', retained: 'claude', foreground: 'claude', requested: 'claude', label: 'codex' },
    { purpose: 'matching explicit Claude', retained: 'claude', foreground: 'claude', requested: 'claude', continued: true },
    { purpose: 'matching explicit Codex', retained: 'codex', foreground: 'codex', requested: 'codex', label: 'codex', continued: true },
    { purpose: 'matching explicit Codex on its recorded workflow version', retained: 'pinned', foreground: 'codex', requested: 'codex', label: 'codex', continued: true },
    // existing behaviour: with its launch lost, the job's version 1 binding still proves it unpinned.
    { purpose: 'an unpinned Codex job whose launch is lost', retained: 'lost', foreground: 'codex', requested: 'codex', label: 'codex', continued: true },
    { purpose: 'omitted runtime still continues the stopped job', retained: 'claude', foreground: 'claude', continued: true },
    { purpose: 'a Codex foreground contradicts the retained Claude session after the shell replaces its launch', retained: 'shell', foreground: 'codex', requested: 'codex', claudeSession: true },
  ]) {
    const { job, record } = stoppedRuntimeFixture(root, foreground, retained === 'pinned' ? pin.commit : undefined);
    record.argv = retained === 'shell' ? ['/usr/bin/bash'] : launch[retained];
    if (claudeSession) Object.assign(record.labels, keptLabels(5, { session: SESSION, runStart: RUN_AT }), { 'fabraik.workflow': OID });
    record.foreground.argv = foreground === 'claude' ? ['claude', '--session-id', SESSION] : [codexExecutable, '--no-daemon'];
    record.status.app = foreground === 'claude' ? 'claude-code' : 'codex';
    if (label) record.labels['fabraik.runtime'] = label;
    await assertStoppedRuntimeChoice(job, purpose, requested ? { git, runtimeOverride: requested } : { git }, continued);
  }

  // Herdr stops showing the job's foreground after the last read under the cap lock, so only the runtime recheck meets it.
  const { job, record } = stoppedRuntimeFixture(root, 'codex');
  record.argv = launch.codex;
  record.foreground.argv = [codexExecutable, '--no-daemon'];
  record.status.app = 'codex';
  record.labels['fabraik.runtime'] = 'codex';
  let coordinatorRead = false;
  let jobReads = 0;
  const hc = async (args) => {
    const reply = await job.hc(args);
    const [verb, address] = args;
    if (verb !== 'get') return reply;
    if (address === 't0') coordinatorRead = true;
    else if (address === 't15' && coordinatorRead) {
      jobReads += 1;
      if (jobReads === 2) delete job.details.t15.foreground;
    }
    return reply;
  };
  const lost = 'the foreground is lost before the runtime recheck';
  assert.equal(await job.start(5, { git, runtimeOverride: 'codex', hc }), 1, job.lines.join('\n'));
  assertStartReadsOnly(job, lost);
  assert.equal(job.details.t15.labels['fabraik.stopped'], 'overload', lost);
  assert.equal(jobReads - 2, 1, 'only the runtime recheck reads the record without its foreground');
  assert.equal(job.lines.at(-1), hiddenJobLine('t15'));
});

// new behaviour
test('1127 verifies the Windows stopped job launcher', async () => {
  const root = WINDOWS_ROOT;
  // Registry reads use the host's path syntax when the Herdr record is a Windows fixture.
  const git = gitFor(settingsText(), [], { root: process.platform === 'win32' ? root : '/r', branches: [5] });
  const launcher = (node = WINDOWS_NODE, project = root) =>
    [node, win32.join(project, 'scripts', 'coordinator.mjs'), 'launch-job', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`,
      'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${win32.join(root, '.git', 'fabraik-workflow', OID)}`,
      'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--session-id', SESSION, '--', JOB_PROMPT(5)];
  const standard = launcher();
  const portable = launcher('C:\\Tools\\Node\\node-portable.exe');
  const foreign = launcher(WINDOWS_NODE, 'C:\\other');
  const differentArguments = [...standard.slice(0, -1), 'A different job prompt.'];
  const unrelated = launcher('C:\\Windows\\System32\\PING.EXE');

  for (const { purpose, retained, foreground, samePid = false, node = WINDOWS_NODE, name = 'node.exe', continued = false } of [
    { purpose: 'matching Windows launcher in a split foreground process', retained: standard, foreground: standard, continued: true },
    { purpose: 'matching portable launcher in the terminal process', retained: portable, foreground: portable, samePid: true, node: portable[0], name: 'node-portable.exe', continued: true },
    { purpose: 'an unrelated foreground program', retained: standard, foreground: ['C:\\Windows\\System32\\PING.EXE', 'localhost'], name: 'ping.exe' },
    { purpose: 'both launch records refer to a different project', retained: foreign, foreground: foreign },
    { purpose: 'both launcher paths match but the arguments differ', retained: standard, foreground: differentArguments },
    { purpose: 'malformed same-PID foreground cannot fall back to recovery', retained: standard, foreground: [], samePid: true },
    { purpose: 'both launcher records agree on an unrelated executable', retained: unrelated, foreground: unrelated, name: 'ping.exe' },
  ]) {
    const { job, record } = stoppedRuntimeFixture(root, name);
    job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
    record.labels = { ...record.labels, ...keptLabels(5, { session: SESSION, runStart: RUN_AT }), 'fabraik.workflow': OID };
    record.argv = retained;
    record.foreground.pid = samePid ? record.pid : record.pid + 1;
    record.foreground.argv = foreground;
    await assertStoppedRuntimeChoice(job, purpose, { platform: 'win32', git, node, runtimeOverride: 'claude' }, continued);
  }
});

// new behaviour: a stopped Windows job launched through its pinned coordinator continues as one launched through the root's
async function stoppedWindowsLauncherChoice(script, mark = win32.join(WINDOWS_ROOT, '.git', 'fabraik-workflow', OID)) {
  const root = WINDOWS_ROOT;
  const git = gitFor(settingsText(), [], { root: process.platform === 'win32' ? root : '/r', branches: [5] });
  const launcher = [WINDOWS_NODE, script, 'launch-job', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`,
    'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${mark}`,
    'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--session-id', SESSION, '--', JOB_PROMPT(5)];
  const { job, record } = stoppedRuntimeFixture(root, 'node.exe');
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
  record.labels = { ...record.labels, ...keptLabels(5, { session: SESSION, runStart: RUN_AT }), 'fabraik.workflow': OID };
  record.argv = launcher;
  record.foreground.pid = record.pid + 1;
  record.foreground.argv = launcher;
  const code = await job.start(5, { platform: 'win32', git, node: WINDOWS_NODE, runtimeOverride: 'claude' });
  const output = job.lines.join('\n');
  return {
    observed: {
      code,
      continued: isDeepStrictEqual(job.calls.filter(([kind]) => !['ls', 'get'].includes(kind)),
        [['label', 't15', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't15', 'Carry on with card #5.']]),
      refused: /the recorded job runtime at t15 could not be verified/i.test(output),
    },
    output,
  };
}

test('1127 verifies the pinned and legacy Windows stopped job launcher', async () => {
  const pinned = await stoppedWindowsLauncherChoice(win32.join(WINDOWS_ROOT, '.git', 'fabraik-workflow', OID, 'scripts', 'coordinator.mjs'));
  const legacy = await stoppedWindowsLauncherChoice(win32.join(WINDOWS_ROOT, 'scripts', 'coordinator.mjs'));
  // Another project's pinned launcher, whose record's mark names that project's store, is not this root's.
  const foreignStore = win32.join('C:\\other', '.git', 'fabraik-workflow', OID);
  const foreign = await stoppedWindowsLauncherChoice(win32.join(foreignStore, 'scripts', 'coordinator.mjs'), foreignStore);
  assert.deepStrictEqual({ pinned: pinned.observed, legacy: legacy.observed, foreign: foreign.observed }, {
    pinned: { code: 0, continued: true, refused: false },
    legacy: { code: 0, continued: true, refused: false },
    foreign: { code: 1, continued: false, refused: true },
  }, `pinned: ${pinned.output}\nlegacy: ${legacy.output}\nforeign: ${foreign.output}`);
});

test('967 sends Herdr delivery instructions only to Codex Herdr jobs', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const freshArgs = codexJobRunArgs('t90', RUN_AT, undefined, undefined, undefined, pin);
  const firstResume = codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, undefined, undefined, pin);
  const secondResume = codexJobRunArgs('t2', KEPT_RUN, KEPT_SESSION, undefined, undefined, pin);
  const effects = (job) => {
    assert.deepEqual(trackerWrites(job), [], 'binding and ordinary recovery leave the claim unchanged');
    assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), [], 'the existing job tab is reused');
    return job.calls.filter(([kind]) => !['ls', 'get'].includes(kind) && !kind.includes('<'));
  };
  const preserved = (job) => job.terminals.map(({ address }) => address).sort();
  const stop = (job, address) => {
    const entry = job.terminals.find((terminal) => terminal.address === address);
    assert.ok(entry, `the native job ${address} was launched`);
    entry.state = 'finished';
    Object.assign(job.details[address], { state: 'finished', foreground: undefined, status: null });
  };
  const assertFinalVerification = (job) => {
    const checks = job.calls.flatMap(([kind], index) => kind === '<verify-executable>' ? [index] : []);
    assert.deepEqual(checks, [job.calls.findIndex(([kind]) => kind === 'run') - 1], 'the final verification directly precedes launch');
  };
  const assertCleanupOrder = (job, original, replacement) => {
    const closeLaunchLock = job.calls.findIndex(([kind]) => kind === '</lock>');
    const run = job.calls.findIndex(([kind]) => kind === 'run');
    const binding = job.calls.findIndex(([kind, root, address, thread]) => kind === '<binding>' && root === pin.root && address === replacement
      && thread === KEPT_SESSION);
    const reopen = job.calls.findIndex(([kind], index) => kind === '<lock>' && index > closeLaunchLock);
    const remove = job.calls.findIndex(([kind, address]) => kind === 'rm' && address === original);
    assert.ok(job.calls.findIndex(([kind]) => kind === '<lock>') < run && run < closeLaunchLock, 'the exact launch is under the cap lock');
    assert.ok(closeLaunchLock < binding && binding < reopen, 'the exact new address is observed outside the cap lock');
    assert.ok(reopen < remove && remove < job.calls.findLastIndex(([kind]) => kind === '</lock>'), 'only later cleanup holds the cap lock again');
    const rereads = job.calls.slice(reopen + 1, remove);
    assert.ok(rereads.some(([kind]) => kind === 'ls'), 'cleanup rereads native holders');
    assert.ok(rereads.some(([kind, address]) => kind === 'get' && address === original), 'cleanup rereads the stopped predecessor');
    const predecessor = job.calls.findIndex(([kind, , address]) => kind === '<binding>' && address === original);
    assertFinalVerification(job);
    assert.ok(predecessor >= 0 && predecessor < run - 1, 'the predecessor binding is read before final verification');
  };

  const fresh = codexJobFixture(false, undefined, pin);
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  assert.deepEqual(effects(fresh.job), [freshArgs]);
  assertNoHookSetting(fresh.job.runs(), 'fresh launch');
  assertFinalVerification(fresh.job);
  assert.deepEqual(fresh.job.calls.filter(([kind]) => kind === '<hooks>'), [['<hooks>', pin.root]]);
  assert.deepEqual(preserved(fresh.job), ['t14g']);

  const recovery = codexJobFixture(true, undefined, pin);
  addKept(recovery.job, 't9', 6, 'finished');
  let receiptReads = 0;
  recovery.launch('t14h', 't90', KEPT_RUN, (receipt) => () => (++receiptReads === 1 ? null : receipt));
  assert.equal(await recovery.start(), 0, recovery.job.lines.join('\n'));
  assert.deepEqual(effects(recovery.job), [firstResume, ['rm', 't10']]);
  assertNoHookSetting(recovery.job.runs(), 'first resume');
  assert.ok(receiptReads >= 2, 'cleanup waits for the replacement’s own acknowledgment');
  assertCleanupOrder(recovery.job, 't10', 't14h');
  assert.deepEqual(preserved(recovery.job), ['t14h', 't9']);

  recovery.job.calls.length = 0;
  recovery.job.lines.length = 0;
  stop(recovery.job, 't14h');
  recovery.job.coordinatorAddresses = ['t2'];
  recovery.job.details.t2 = { ...liveRecord({ foregroundPid: 100 }), address: 't2', cwd: pin.root };
  recovery.launch('t14j', 't2', KEPT_RUN);
  assert.equal(await recovery.start({ parent: 't2' }), 0, recovery.job.lines.join('\n'));
  assert.deepEqual(effects(recovery.job), [secondResume, ['rm', 't14h']]);
  assertNoHookSetting(recovery.job.runs(), 'second resume');
  assertCleanupOrder(recovery.job, 't14h', 't14j');
  assert.deepEqual(preserved(recovery.job), ['t14j', 't9']);

  const generationChanged = 'native Codex executable generation changed';
  const changedFresh = codexJobFixture(false, [], pin);
  assert.equal(await changedFresh.start({ verifyExecutable: () => {
    const opened = changedFresh.job.app.findIndex(([kind, command]) => kind === 'do' && command === 'tab.new');
    assert.ok(opened >= 0 && changedFresh.job.app.slice(opened + 1).some(([kind]) => kind === 'ls'),
      'the new job tab is opened and confirmed before final verification');
    throw new Error(generationChanged);
  } }), 1, changedFresh.job.lines.join('\n'));
  assert.match(changedFresh.job.lines.join('\n'), new RegExp(generationChanged));
  assert.deepEqual(changedFresh.job.runs(), []);

  const changedResume = codexJobFixture(true, undefined, pin);
  const kept = structuredClone(changedResume.job.details.t10);
  assert.equal(await changedResume.start({ verifyExecutable: () => {
    throw new Error(generationChanged);
  } }), 1, changedResume.job.lines.join('\n'));
  assert.match(changedResume.job.lines.join('\n'), new RegExp(generationChanged));
  assert.deepEqual(effects(changedResume.job), []);
  assert.deepEqual(preserved(changedResume.job), ['t10']);
  assert.deepEqual(changedResume.job.details.t10, kept);

  const untrusted = codexJobFixture(true, undefined, pin);
  untrusted.launch('t11', 't90', KEPT_RUN);
  assert.equal(await untrusted.start({ checkCodexHooks: async () => { throw new Error('installed Bash hook is missing'); } }), 1);
  assert.match(untrusted.job.lines.join('\n'), /installed Bash hook is missing/);
  assert.deepEqual(effects(untrusted.job), []);
  assert.deepEqual(preserved(untrusted.job), ['t10']);

  for (const { reason, alter } of [
    { reason: 'missing prior receipt', alter: () => null },
    { reason: 'corrupt prior receipt', alter: () => () => { throw new Error('corrupt Codex binding'); } },
    { reason: 'receipt for a different address', alter: (receipt) => ({ ...receipt, terminalAddress: 't99' }) },
    { reason: 'receipt for a different launch', alter: (receipt) => ({ ...receipt, terminalCreatedMs: receipt.terminalCreatedMs + 1 }) },
  ]) {
    const refused = codexJobFixture(true, undefined, pin);
    refused.receipts.set('t10', alter(refused.receipts.get('t10')));
    assert.equal(await refused.start(), 1, `${reason}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(effects(refused.job), [], reason);
    assert.deepEqual(preserved(refused.job), ['t10'], reason);
  }

  for (const { reason, alter } of [
    { reason: 'no new receipt', alter: () => null },
    { reason: 'a different root thread', alter: (receipt) => ({ ...receipt, threadId: SESSION }) },
    { reason: 'the old address with the right thread', alter: (receipt) => ({ ...receipt, terminalAddress: 't10' }) },
  ]) {
    const refused = codexJobFixture(true, undefined, pin);
    refused.launch('t11', 't90', KEPT_RUN, alter);
    assert.equal(await refused.start(), 1, `${reason}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(effects(refused.job), [firstResume], reason);
    assert.deepEqual(preserved(refused.job), ['t10', 't11'], reason);
  }

  const mismarked = codexJobFixture(true, undefined, pin);
  mismarked.launch('t11', 't90', KEPT_RUN, (receipt) => {
    mismarked.job.details.t11.argv = mismarked.job.details.t11.argv.filter((arg) => arg !== 'FABRAIK_COORDINATED_JOB=1');
    mismarked.job.details.t11.foreground.argv = mismarked.job.details.t11.argv;
    return receipt;
  });
  assert.equal(await mismarked.start(), 1, mismarked.job.lines.join('\n'));
  assert.deepEqual(effects(mismarked.job), [firstResume], 'an acknowledgment cannot replace the native launch marks');
  assert.deepEqual(preserved(mismarked.job), ['t10', 't11']);

  const contested = codexJobFixture(true, undefined, pin);
  contested.launch('t11', 't90', KEPT_RUN);
  let locks = 0;
  assert.equal(await contested.start({ capLock: (work) => {
    if (++locks === 2) contested.job.addJob('t20', 5, 'claude', 'working');
    return work();
  } }), 1, contested.job.lines.join('\n'));
  assert.ok(locks >= 2, 'the competing holder appears after the launch and before cleanup');
  assert.deepEqual(effects(contested.job), [firstResume]);
  assert.deepEqual(preserved(contested.job), ['t10', 't11', 't20']);

  const missingAddress = codexJobFixture(true, undefined, pin);
  missingAddress.launch('t11', 't90', KEPT_RUN);
  missingAddress.job.launch.stdout = '{}';
  assert.equal(await missingAddress.start(), 1, missingAddress.job.lines.join('\n'));
  assert.deepEqual(effects(missingAddress.job), [firstResume], 'inventory cannot replace the address from this launch reply');
  assert.deepEqual(preserved(missingAddress.job), ['t10', 't11']);

  const ambiguous = codexJobFixture(true, undefined, pin);
  ambiguous.launch('t11', 't90', KEPT_RUN, (receipt) => {
    stop(ambiguous.job, 't11');
    ambiguous.job.details.t11.labels['fabraik.session'] = KEPT_SESSION;
    return { ...receipt, threadId: SESSION };
  });
  assert.equal(await ambiguous.start(), 1, ambiguous.job.lines.join('\n'));
  assert.deepEqual(effects(ambiguous.job), [firstResume]);
  ambiguous.job.calls.length = 0;
  assert.equal(await ambiguous.start(), 1, ambiguous.job.lines.join('\n'));
  assert.deepEqual(effects(ambiguous.job), [], 'copied labels cannot authorize a later replacement of ambiguous records');
  assert.deepEqual(preserved(ambiguous.job), ['t10', 't11']);

  const failed = codexJobFixture(true, undefined, pin);
  failed.job.launch = { code: 1, stdout: '', stderr: 'native launch failed' };
  assert.equal(await failed.start(), 1, failed.job.lines.join('\n'));
  assert.match(failed.job.lines.join('\n'), /native launch failed/);
  assert.deepEqual(effects(failed.job), [firstResume]);
  assert.deepEqual(preserved(failed.job), ['t10']);
});

// The workflow version labels and launch marks of the job launches of `job`.
const launchPins = (job) => ({
  labels: job.runs().flatMap((run) => run.filter((word) => word.startsWith('fabraik.workflow='))),
  marks: job.runs().flatMap((run) => run.filter((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT='))),
});

// new behaviour: a standalone Codex job resumes on the workflow version it recorded once main has moved on, and only a new job
// takes the new version. Oracle: both commits in the run's label and launch mark. Recurring cost: one repository and two
// starts in process, no network.
test('ANTI-REGRESSION: 25 a standalone Codex job resumes on its recorded version after main advances, and a new job takes the new one', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit: recorded } = pinnedProject(t);
  const advanced = advanceMain(root, 'M2');
  const resumed = codexJobFixture(true, undefined, { root, workflow: recorded });
  resumed.launch('t14h', 't90', KEPT_RUN);
  const resumedCode = await resumed.start();
  const fresh = codexJobFixture(false, undefined, { root });
  fresh.launch('t14g', 't90', RUN_AT);
  const freshCode = await fresh.start();
  assert.deepStrictEqual({
    resumed: { code: resumedCode, ...launchPins(resumed.job), removed: resumed.job.calls.filter(([kind]) => kind === 'rm') },
    fresh: { code: freshCode, ...launchPins(fresh.job) },
  }, {
    resumed: { code: 0, labels: [`fabraik.workflow=${recorded}`], marks: [pinMark(root, recorded)], removed: [['rm', 't10']] },
    fresh: { code: 0, labels: [`fabraik.workflow=${advanced}`], marks: [pinMark(root, advanced)] },
  }, `resumed: ${resumed.job.lines.join('\n')}\nfresh: ${fresh.job.lines.join('\n')}`);
});

// new behaviour: a stopped Codex job whose Codex contracts drifted is told what drifted and both ways to withdraw, in a
// replacement's prompt and in the message that continues it in place, whose damaged version is repaired before its stop label is
// cleared; a hook preflight that refuses leaves it stopped. Oracle: the notice written out here and the snapshot read at each
// act. Recurring cost: one repository and three starts in process, no network.
test('25 a stopped Codex job is told its drift and how to withdraw, in a replacement and in place', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit } = pinnedProject(t);
  writeFileSync(join(root, '.codex', 'hooks.json'), '{"hooks":{"Stop":[]}}\n');
  advanceMain(root, 'Change the Codex hooks');
  const notice = `Workflow drift: the integration checkout's .codex/hooks.json differ from this job's workflow version ${commit}, which it keeps, so its delivery stays stopped. `
    + 'Recover by withdrawing with gh pr ready <n> --undo while the pull request is still open, or with node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" --queue-withdraw <n> <head> <entry-id> where it is queued, '
    + 'then running node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" <n> until no record is retained; only then are its records removed and a new job started.';

  const replaced = codexJobFixture(true, undefined, { root, workflow: commit });
  replaced.launch('t14h', 't90', KEPT_RUN);
  const replacedCode = await replaced.start();

  // The same job live and stopped for overload, its version's copy damaged: what its label and send did, and whether the copy was
  // intact at each.
  const continueInPlace = async (options = {}) => {
    repairWorkflowSnapshot({ cwd: root, commit });
    const dir = pinnedRoot(root, commit);
    chmodSync(join(dir, 'notes.txt'), 0o644);
    writeFileSync(join(dir, 'notes.txt'), 'damaged\n');
    const { job, start } = codexJobFixture(true, undefined, { root, workflow: commit });
    const record = job.details.t10;
    Object.assign(record, { state: 'live', status: { app: 'codex', state: 'done' }, foreground: { name: 'codex', pid: codex.pid, argv: record.argv, cwd: root } });
    record.labels['fabraik.stopped'] = 'overload';
    Object.assign(job.terminals.find(({ address }) => address === 't10') ?? {}, { state: 'live' });
    const acts = [];
    const code = await start({ ...options, hc: (args) => {
      if (!['ls', 'get'].includes(args[0])) {
        let intact = true;
        try {
          verifyWorkflowSnapshot({ cwd: root, commit, dir });
        } catch {
          intact = false;
        }
        acts.push({ args, intact });
      }
      return job.hc(args);
    } });
    return { seen: { code, acts, state: job.details.t10?.state, stopped: job.details.t10?.labels['fabraik.stopped'] }, said: job.lines.join('\n') };
  };
  const continued = await continueInPlace();
  const refused = await continueInPlace({ checkCodexHooks: async () => { throw new Error('installed Bash hook is missing'); } });

  assert.deepStrictEqual({
    replaced: { code: replacedCode, told: replaced.job.runs().map((run) => run.at(-1).includes(` Otherwise carry on with card #5. ${notice} For delivery follow `)) },
    continued: continued.seen,
    refused: refused.seen,
  }, {
    replaced: { code: 0, told: [true] },
    continued: { code: 0, state: 'live', stopped: '', acts: [{ args: ['label', 't10', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], intact: true },
      { args: ['send', 't10', `Carry on with card #5. ${notice}`], intact: true }] },
    refused: { code: 1, state: 'live', stopped: 'overload', acts: [] },
  }, `replaced: ${replaced.job.lines.join('\n')}\ncontinued: ${continued.said}\nrefused: ${refused.said}`);
});

// new behaviour: a stopped Codex job bound to a workflow version is not continued once Herdr's record of it has lost both the
// launch and the label that name the version, though the version's copy is intact. Oracle: card #25's rule that a pinned job
// carries on only at its proven version, read as no act on the terminal and its stop label still set. Recurring cost: one
// repository and one start in process, no network.
test('ANTI-REGRESSION: 25 a stopped pinned Codex job whose launch and workflow label are lost is not continued', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit } = pinnedProject(t);
  repairWorkflowSnapshot({ cwd: root, commit });
  const { job, start } = codexJobFixture(true, undefined, { root, workflow: commit });
  const record = job.details.t10;
  const bare = ['codex', '--no-daemon'];
  Object.assign(record, { state: 'live', status: { app: 'codex', state: 'done' }, argv: bare, foreground: { name: 'codex', pid: codex.pid, argv: bare, cwd: root } });
  record.labels['fabraik.stopped'] = 'overload';
  delete record.labels['fabraik.workflow'];
  Object.assign(job.terminals.find(({ address }) => address === 't10') ?? {}, { state: 'live' });
  const code = await start();
  assert.deepStrictEqual({
    code, acts: job.calls.filter(([verb]) => ['label', 'send'].includes(verb)), stopped: job.details.t10?.labels['fabraik.stopped'],
  }, { code: 1, acts: [], stopped: 'overload' }, job.lines.join('\n'));
});

test('929 repairs a Codex stale claim only for its verified current parent', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const { root: project } = pin;
  const { repo, issueUrl, earlierClaim, claim, claimReceipt } = codexClaimFixture();
  const laterClaim = { ...claim, id: 'IC_later', createdAt: '2026-11-19T12:12:00Z', url: `${issueUrl}#issuecomment-4123456790`,
    body: 'Claim: here, Codex, 2026-11-19T12:12Z' };
  const replacementClaim = { ...laterClaim, createdAt: '2026-11-19T12:31:00Z', body: 'Claim: here, Codex, 2026-11-19T12:31Z' };
  const history = [claimReceipt(claim, [earlierClaim], { cwd: project })];
  const removeAssignee = ['issue', 'edit', '5', '--remove-assignee', 'owner'];
  const moveReady = ['project', 'item-edit', '--id', 'PVTI_5', '--project-id', 'PVT_fixture',
    '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-ready'];
  const staleClaim = ({ parent = 't90', items = history, ready = false, trackerChanged = false, herdrChanged = false,
    afterLaunch = '', sourceAppears = false, workflow = /** @type {string | undefined} */ (undefined) } = {}) => {
    let status = ready ? 'Ready' : 'In progress';
    let assignees = ready ? [] : ['owner'];
    let evidence = ready ? [earlierClaim] : [earlierClaim, claim];
    let itemId = 'PVTI_5';
    let commentReads = 0;
    const branches = [];
    const { job, start, launch } = codexJobFixture(true, undefined, { root: project, workflow, branches, pages: () => {
      job.calls.push(['<board>', status, itemId]);
      return [leanBoardPage([leanNode({ id: itemId, title: 'Card 5', status, content: { __typename: 'Issue', number: 5, assignees } })])];
    } });
    job.coordinatorAddresses = [parent];
    job.details[parent] = { ...job.details.t90, address: parent };
    const publishReplacementClaim = (verified) => {
      status = 'In progress';
      assignees = ['owner'];
      if (verified) items = [...items, claimReceipt(replacementClaim, evidence, { cwd: project })];
      evidence = [...evidence, replacementClaim];
      job.calls.push(['<replacement-claim>']);
    };
    launch('t11', parent, KEPT_RUN, (receipt) => {
      if (sourceAppears) branches.push(5);
      if (afterLaunch === 'different item') itemId = 'PVTI_replaced';
      if (afterLaunch.endsWith(' claim')) {
        if (afterLaunch === 'late verified claim') {
          // The replacement finishes claiming during the cleanup read of the old Herdr record.
          Object.defineProperty(job.replies, 't10', { get: () => {
            if (status === 'Ready') publishReplacementClaim(true);
            return undefined;
          } });
        } else {
          publishReplacementClaim(afterLaunch === 'verified claim');
        }
        const created = Date.parse('2026-11-19T12:30:00Z');
        job.details.t11.created_ms = created;
        return { ...receipt, terminalCreatedMs: created };
      }
      return receipt;
    });
    const original = structuredClone(job.details.t10);
    const rawGh = (args) => {
      const [tool, verb, number] = args;
      const repoFlag = args.indexOf('--repo');
      assert.ok(repoFlag === -1 || args[repoFlag + 1] === repo, 'issue calls target the configured repository');
      const invocation = repoFlag === -1 ? args : args.filter((_, i) => i !== repoFlag && i !== repoFlag + 1);
      if (tool === 'issue' && verb === 'view') {
        assert.equal(number, '5');
        const fields = invocation[invocation.indexOf('--json') + 1].split(',');
        const comments = fields.includes('comments');
        job.tracker.log.calls.push(args);
        job.calls.push(['<card>', assignees.join(','), ...(comments ? ['comments'] : [])]);
        if (comments && trackerChanged && ++commentReads === 2) {
          evidence = [...evidence, laterClaim];
          job.calls.push(['<tracker-changed>']);
        }
        const reply = { state: 'OPEN', assignees: assignees.map((login) => ({ login })), comments: evidence };
        return JSON.stringify(Object.fromEntries(fields.map((field) => [field, reply[field]])));
      }
      const query = args.find((arg) => arg.startsWith('query=')) ?? '';
      if (query.includes('field(name:"Status")')) {
        return JSON.stringify({ data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_fixture', field: {
          id: 'PVTSSF_status', options: [{ id: 'opt-ready', name: 'Ready' }, { id: 'opt-progress', name: 'In progress' }],
        } } } } });
      }
      if (query.includes('projectItems(first:20)') && query.includes('issue(number:5)')) {
        job.calls.push(['<board>', status, itemId]);
        return JSON.stringify(issueItemReply([{ ...membership(itemId), value: { name: status } }]));
      }
      if (tool === 'issue' && verb === 'edit' || tool === 'project' && verb === 'item-edit') {
        job.tracker.log.calls.push(invocation);
        if (tool === 'issue') {
          assert.deepEqual(invocation, removeAssignee);
          assignees = [];
          job.calls.push(['<remove-assignee>']);
        } else {
          assert.deepEqual(invocation, moveReady);
          status = 'Ready';
          job.calls.push(['<move-ready>']);
        }
        return '{}';
      }
      return job.tracker.options.rawGh(args);
    };
    const run = (options = {}) => start({ parent, rawGh, now: () => Date.parse('2026-11-19T12:30:00Z'), ...options,
      readCodexClaimHistory: ({ root, threadId }) => {
        job.calls.push(['<claim-history>', root, threadId]);
        if (herdrChanged && !job.details.t20) job.addJob('t20', 5, 'claude', 'working');
        return root === project && threadId === KEPT_SESSION ? structuredClone(items) : [];
      },
    });
    const writes = () => trackerWrites(job).filter(([tool, verb]) => !(tool === 'issue' && verb === 'view'));
    return { job, run, writes, original };
  };

  const resumed = codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, undefined, undefined, pin);
  const terminalWrites = (job) => job.calls.filter(([kind]) => !['ls', 'get'].includes(kind) && !kind.includes('<'));
  const replacementBoundAt = (job) => job.calls.findIndex(([kind, root, address, thread]) => kind === '<binding>' && root === project
    && address === 't11' && thread === KEPT_SESSION);

  const mismatched = structuredClone(history);
  mismatched[0].item.aggregatedOutput = mismatched[0].item.aggregatedOutput.replaceAll(claim.url, laterClaim.url);
  for (const { reason, ...options } of [
    { reason: 'same parent without a native claim receipt', items: [] },
    { reason: 'same parent with a receipt for a different claim', items: mismatched },
    { reason: 'a replacement Coordinator', parent: 't2' },
    { reason: 'a different tracker claim on reread', trackerChanged: true },
    { reason: 'a competing Herdr holder on reread', herdrChanged: true },
  ]) {
    const { job, run, writes, original } = staleClaim(options);
    assert.equal(await run(), 1, `${reason}: ${job.lines.join('\n')}`);
    assert.deepEqual(writes(), [], reason);
    assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), [], reason);
    assert.deepEqual(terminalWrites(job), [], reason);
    assert.deepEqual(job.details.t10, original, reason);
  }

  const { job, run, writes } = staleClaim();
  assert.equal(await run(), 0, job.lines.join('\n'));
  assert.deepEqual(writes(), [removeAssignee, moveReady]);
  assert.deepEqual(job.runs(), [resumed]);
  assertNoHookSetting(job.runs(), 'resumed launch');
  assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), [], 'the resumed job uses the existing tab');
  const removeAt = job.calls.findIndex(([kind]) => kind === '<remove-assignee>');
  const moveAt = job.calls.findIndex(([kind]) => kind === '<move-ready>');
  const runAt = job.calls.findIndex(([kind]) => kind === 'run');
  const beforeRepair = job.calls.slice(0, removeAt);
  const historyAt = beforeRepair.findIndex(([kind, root, thread]) => kind === '<claim-history>' && root === project && thread === KEPT_SESSION);
  assert.ok(historyAt >= 0, 'repair observes native history for the verified project and original thread');
  assert.ok(beforeRepair.slice(0, historyAt).some(([kind, , evidence]) => kind === '<card>' && evidence === 'comments'));
  const rereads = beforeRepair.slice(historyAt + 1);
  assert.ok(rereads.some(([kind, , evidence]) => kind === '<card>' && evidence === 'comments'), 'the tracker claim is rechecked before repair');
  assert.ok(rereads.some(([kind, status]) => kind === '<board>' && status === 'In progress'), 'the board is rechecked before repair');
  assert.ok(rereads.some(([kind, address]) => kind === 'get' && address === 't10'), 'the stopped Herdr record is rechecked before repair');
  const readback = job.calls.slice(moveAt + 1, runAt);
  assert.ok(readback.some(([kind, assignees]) => kind === '<card>' && assignees === ''), 'resume checks that the assignee was cleared');
  assert.ok(readback.some(([kind, status]) => kind === '<board>' && status === 'Ready'), 'resume checks the board move');

  await t.test('resumes an untouched Ready card without a tracker write', async () => {
    const { job, run, writes } = staleClaim({ ready: true, items: [] });
    const code = await run();
    assert.deepEqual(writes(), []);
    assert.equal(code, 0, job.lines.join('\n'));
    assert.deepEqual(terminalWrites(job), [resumed, ['rm', 't10']]);
    assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), []);
    const launchAt = job.calls.findIndex(([kind]) => kind === 'run');
    const boundAt = replacementBoundAt(job);
    const removeAt = job.calls.findIndex(([kind]) => kind === 'rm');
    assert.ok(launchAt < boundAt && boundAt < removeAt, 'cleanup follows the replacement’s exact binding');
    const checksReady = (calls) => calls.some(([kind, status, id]) => kind === '<board>' && status === 'Ready' && id === 'PVTI_5');
    const checksUnassigned = (calls) => calls.some(([kind, assignee, field]) => kind === '<card>' && assignee === '' && field === 'comments');
    assert.ok(checksReady(job.calls.slice(0, launchAt)) && checksUnassigned(job.calls.slice(0, launchAt)), 'launch checks the Ready item and tracker evidence');
    assert.ok(checksReady(job.calls.slice(boundAt + 1, removeAt)) && checksUnassigned(job.calls.slice(boundAt + 1, removeAt)),
      'cleanup rereads the Ready item and tracker evidence');
  });

  await t.test('keeps the predecessor if Ready evidence changes before launch', async () => {
    const { job, run, writes, original } = staleClaim({ ready: true, items: [], trackerChanged: true });
    assert.equal(await run(), 1, job.lines.join('\n'));
    assert.deepEqual(writes(), []);
    assert.deepEqual(terminalWrites(job), []);
    assert.deepEqual(job.details.t10, original);
    assert.ok(job.calls.some(([kind]) => kind === '<tracker-changed>'), 'the change reaches the pre-launch reread');
  });

  for (const { name, afterLaunch, code, sourceAppears } of [
    { name: 'keeps the predecessor if the Ready item changes before cleanup', afterLaunch: 'different item', code: 1 },
    { name: 'keeps the predecessor if the replacement claim is unproved', afterLaunch: 'unverified claim', code: 1 },
    { name: 'keeps the predecessor with a new job branch and an unproved claim', afterLaunch: 'unverified claim', code: 1, sourceAppears: true },
    { name: 'removes the predecessor once the replacement proves its own claim', afterLaunch: 'verified claim', code: 0 },
  ]) {
    await t.test(name, async () => {
      const { job, run, writes, original } = staleClaim({ ready: true, items: [], afterLaunch, sourceAppears });
      const result = await run();
      assert.deepEqual(writes(), []);
      assert.deepEqual(terminalWrites(job), code === 0 ? [resumed, ['rm', 't10']] : [resumed], job.lines.join('\n'));
      assert.equal(result, code, job.lines.join('\n'));
      assert.deepEqual(job.details.t10, code === 0 ? undefined : original);
    });
  }

  await t.test('keeps the predecessor if the replacement process changes at the final claim read', async () => {
    const { job, run, writes, original } = staleClaim({ ready: true, items: [], afterLaunch: 'verified claim' });
    // The process changes at the final tracker read before the predecessor is removed: each re-verifier passes before a card
    // read that follows its proof and throws after it.
    const read = [];
    const atFinalRead = () => {
      const before = job.calls.length;
      return () => {
        const after = job.calls.slice(before).some(([kind]) => kind === '<card>');
        read.push(after);
        if (after) throw new Error('the Codex job process, launch file or thread writer lock changed');
      };
    };
    const result = await run({ proveCodexProcess: atFinalRead });
    assert.equal(result, 1, job.lines.join('\n'));
    assert.deepEqual(writes(), []);
    assert.deepEqual(terminalWrites(job), [resumed], job.lines.join('\n'));
    assert.deepEqual(job.details.t10, original);
    assert.deepEqual(read, [true], 'the re-verifier ran after the final claim read');
  });

  await t.test('removes the predecessor when the replacement proves its claim during the Herdr read', async () => {
    const { job, run, writes } = staleClaim({ ready: true, items: [], afterLaunch: 'late verified claim' });
    const result = await run();
    const boundAt = replacementBoundAt(job);
    const claimAt = job.calls.findIndex(([kind]) => kind === '<replacement-claim>');
    assert.ok(boundAt >= 0 && boundAt < claimAt, 'the bound replacement finishes claiming during cleanup');
    assert.deepEqual(writes(), []);
    assert.equal(result, 0, job.lines.join('\n'));
    assert.deepEqual(terminalWrites(job), [resumed, ['rm', 't10']]);
    assert.ok(claimAt < job.calls.findIndex(([kind]) => kind === 'rm'), 'cleanup follows the durable claim');
    assert.deepEqual(job.terminals.map(({ address }) => address), ['t11']);
  });

  const quoted = claimReceipt(claim, [earlierClaim], { cwd: project });
  quoted.item.command = `/usr/bin/bash -lc 'node scripts/board-claim.mjs 5 --intake intake.txt --runtime "Codex"'`;
  for (const { name, items } of [
    { name: 'accepts the quoted operational Codex runtime', items: [quoted] },
    { name: 'ignores a successful claim from an earlier launch', items: [claimReceipt(earlierClaim, [], { cwd: project }), ...history] },
  ]) {
    await t.test(name, async () => {
      const { job, run, writes } = staleClaim({ items });
      assert.equal(await run(), 0, job.lines.join('\n'));
      assert.deepEqual(writes(), [removeAssignee, moveReady]);
      assert.deepEqual(terminalWrites(job), [resumed, ['rm', 't10']]);
    });
  }

  // new behaviour: a resume at a version whose capability marker cannot be read stops before the stale claim repair, whether
  // the job recorded that version or takes it from local main; at a readable one the same setup repairs the claim. It runs last
  // because it advances the project's main. Oracle: the tracker writes, launches and kept record. Recurring cost: four starts.
  await t.test('25 a resume whose workflow version cannot be read leaves the stale claim alone', async () => {
    const resumeAt = async (marker, recorded) => {
      writeFileSync(join(project, WORKFLOW_CAPABILITIES), marker);
      pinGit(project, 'add', WORKFLOW_CAPABILITIES);
      const commit = advanceMain(project, `marker ${marker}, recorded ${recorded}`);
      const { job, run, writes, original } = staleClaim(recorded ? { workflow: commit } : {});
      const code = await run();
      return { seen: { code, writes: writes(), terminals: terminalWrites(job).map(([kind]) => kind), kept: isDeepStrictEqual(job.details.t10, original),
        named: job.lines.some((line) => line.includes(`${commit}:${WORKFLOW_CAPABILITIES}`)) }, said: job.lines.join('\n') };
    };
    const rows = {
      readableAdopted: await resumeAt(CODEX_CAPABILITIES, false),
      readableRecorded: await resumeAt(CODEX_CAPABILITIES, true),
      malformedAdopted: await resumeAt('{"capabilities":', false),
      malformedRecorded: await resumeAt('{"capabilities":', true),
    };
    const repaired = { code: 0, writes: [removeAssignee, moveReady], terminals: ['run', 'rm'], kept: false, named: false };
    const refused = { code: 1, writes: [], terminals: [], kept: true, named: true };
    assert.deepStrictEqual(Object.fromEntries(Object.entries(rows).map(([row, { seen }]) => [row, seen])), {
      readableAdopted: repaired, readableRecorded: repaired, malformedAdopted: refused, malformedRecorded: refused,
    }, Object.entries(rows).map(([row, { seen, said }]) => `${row}: ${JSON.stringify(seen)} ${said}`).join('\n'));
  });
});

test('929 refuses a live holder in a registered sibling worktree', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = (root = ROOT) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tbjob11', 'job 11']], null, root)],
    pages: [leanBoardPage([issue(11, { status: 'In progress' })])] });
  const branched = { path: '/srv/projects/jobs/Card 11 work', branch: 'refs/heads/job/11' };
  const detached = { path: '/srv/projects/jobs/11' };
  const legacy = { path: '/srv/projects/fabraik/.claude/worktrees/job-11', branch: 'refs/heads/job/11' };
  const registered = (...records) => gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [],
    { branches: records.some(({ branch }) => branch === 'refs/heads/job/11') ? [11] : [], registered: records });
  const addHolder = (fixture, cwd) => {
    fixture.terminals.push({ address: 't40', agent: 'codex', cwd, name: 'manual-codex', parent: null, state: 'live' });
    fixture.details.t40 = { ...liveRecord({ foreground: 'codex', argv: ['/usr/bin/codex', '--no-daemon'], status: { state: 'working' }, foregroundPid: 100 }),
      address: 't40', cwd, labels: {} };
  };

  const beside = job();
  beside.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'context' });
  addHolder(beside, branched.path);
  const besideExit = await beside.start(11, { git: registered(branched) });
  assertStartReadsOnly(beside, 'an active registered holder takes precedence over a diagnosis-stopped terminal');
  assert.equal(besideExit, 1, beside.lines.join('\n'));
  assert.match(beside.lines.join('\n'), /\bt40\b/);
  assert.equal(beside.details.t11.labels['fabraik.stopped'], 'context');

  for (const { record, cwd } of [{ record: detached, cwd: `${detached.path}/src` }, { record: legacy, cwd: legacy.path }]) {
    const occupied = job();
    addHolder(occupied, cwd);
    const exit = await occupied.start(11, { git: registered(record) });
    assertStartReadsOnly(occupied, cwd);
    assert.equal(exit, 1, occupied.lines.join('\n'));
    assert.match(occupied.lines.join('\n'), /\bt40\b/);
  }

  const appeared = job();
  const appearedExit = await appeared.start(11, { git: registered(branched), capLock: (work) => {
    addHolder(appeared, `${branched.path}/src`);
    return work();
  } });
  assertStartReadsOnly(appeared, 'worktree holders must be rechecked under the cap lock');
  assert.equal(appearedExit, 1, appeared.lines.join('\n'));
  assert.match(appeared.lines.join('\n'), /\bt40\b/);

  const root = fabraikRepository(t);
  const prefixOnly = job(root);
  addHolder(prefixOnly, `${branched.path}-other/src`);
  assert.equal(await prefixOnly.start(11, { git: registered(branched) }), 0, prefixOnly.lines.join('\n'));
  assert.deepEqual(prefixOnly.runs(), [jobRunArgs('fabraik-job-11', 11, 'tbjob11', root)], 'a similarly prefixed sibling does not hold the worktree');

  const malformed = job();
  const correct = registered(branched);
  const malformedExit = await malformed.start(11, { git: (args) => args.join(' ') === 'worktree list --porcelain -z'
    ? `worktree ${branched.path}\0HEAD ${OID}\0branch refs/heads/job/11` : correct(args) });
  assertStartReadsOnly(malformed, 'an incomplete worktree tuple does not authorize a launch');
  assert.equal(malformedExit, 1, malformed.lines.join('\n'));
  assert.match(malformed.lines.join('\n'), /worktree/i);

  const duplicate = job();
  const duplicateExit = await duplicate.start(11, { git: registered(branched, { ...branched, path: '/srv/projects/jobs/another-11' }) });
  assertStartReadsOnly(duplicate, 'two registered paths for the card do not authorize a launch');
  assert.equal(duplicateExit, 1, duplicate.lines.join('\n'));
  assert.match(duplicate.lines.join('\n'), /worktree/i);
});

// new behaviour
test('unfinished: a closed-card job shows its sweep class', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 12's branch tip is fetched main's commit and card 13's is a commit outside it; both cards are closed with no merged
  // pull request, so the sweep's own classification gives nothing-own and unmerged.
  const main = 'c'.repeat(40);
  const tips = { 12: main, 13: 'd'.repeat(40) };
  const answer = (status, stdout = '', stderr = '') => ({ status, stdout, stderr });
  const git = (...args) => {
    const line = args.join(' ');
    if (line === 'remote get-url origin') return answer(0, 'https://github.com/example/one.git\n');
    if (line === 'rev-parse --verify --quiet refs/remotes/origin/main') return answer(0, `${main}\n`);
    if (args[0] === 'merge-base' && args[1] === '--is-ancestor') return answer(args[2] === main ? 0 : 1);
    if (line.startsWith('log -1 --format=%B ')) return answer(0, 'Tidy the panel\n');
    return answer(128, '', `unexpected git ${line}`);
  };
  const run = (command, args) => {
    if (command === 'gh' && args[0] === 'issue' && args[1] === 'view') return answer(0, JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
    if (command === 'gh' && args[0] === 'pr' && args[1] === 'list' && args.includes('merged')) return answer(0, '[]');
    return answer(1, '', `unexpected ${command} ${args.join(' ')}`);
  };
  const classified = [];
  const classify = (card) => {
    classified.push(card);
    return classifyCard({ issue: String(card), tip: tips[card] }, { git, run });
  };
  const job = unfinishedFixture([issue(5, { status: 'In progress' }), closedIssue(12), closedIssue(13)], { branches: [5, 12, 13] });
  assert.equal(await job.unfinished({ classify }), 0, job.lines.join('\n'));
  assert.deepEqual(job.lines, ['#5 continue: branch job/5', '#12 held: its card is closed, sweep class nothing-own',
    '#13 held: its card is closed, sweep class unmerged']);
  assert.deepEqual(classified, [12, 13], 'only the closed cards are classed');
});

// new behaviour
test('ANTI-REGRESSION: unfinished reports a closed draft-only card as unknown without a local commit', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = unfinishedFixture([closedIssue(13)], { drafts: [{ number: 41, headRefName: 'job/13' }] });
  const classified = [];
  const classify = (card) => {
    classified.push(card);
    return { cls: 'nothing-own' };
  };
  assert.equal(await job.unfinished({ classify }), 0, job.lines.join('\n'));
  assert.deepEqual(job.lines, ['#13 held: its card is closed, sweep class unknown']);
  assert.deepEqual(classified, []);
});

// The label that makes a worker's job this project's.
const OWN_REPOSITORY = { 'fabraik.repository': 'R_enrolled' };

// An unfinished fixture whose card 21 is In progress, with the worker `macbook` connected.
function placedFixture(rest) {
  const job = unfinishedFixture([issue(21, { status: 'In progress' })], rest);
  job.machines.push({ name: 'macbook', state: 'connected' });
  return job;
}

// What the command hands listUnfinished for the project `enrolled`, placed on `machine` where one is given.
const placedOptions = (job, machine) => ({
  fleet: () => ({ workers: new Map([['macbook', 2]]), placement: new Map(machine === undefined ? [] : [['enrolled', machine]]) }),
  project: { name: 'enrolled', repositoryId: 'R_enrolled' }, workerReads: { hc: () => job.hc, clock: () => 0 },
});

// new behaviour: card #675, criterion 2. Oracle: the plan's classification table. The record shapes are built here; no macOS worker
// record was captured. In process.
test('ANTI-REGRESSION: 675 unfinished tells a remote Claude job from a kept shell on Linux and macOS', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const done = { app: 'claude-code', state: 'done' };
  const mac = (argv, status) => ({ argv, pid: 100, status, foreground: { name: '2.1.356', pid: 101, argv: ['claude', '--permission-mode', 'auto'] } });
  const shell = (program, name, pid) => ({ argv: [program], status: null, foreground: { name, pid } });
  const running = [0, '#21 running: terminal macbook/t21'];
  const kept = [0, '#21 continue: terminal macbook/t21 no longer runs its job'];
  const unshown = [1, 'Unfinished jobs unknown: terminal macbook/t21 on worker macbook cannot be shown running or stopped'];
  // Each row's changes to the Linux launch form's record, its answer, and further labels. The record's own pid is 1021.
  /** @type {Record<string, [object, (string | number)[], Record<string, string>?]>} */
  const rows = {
    'Linux, the launch form running claude': [{}, running],
    'macOS, a version-named Claude Code under a shell': [mac(['/bin/zsh', '-lic', 'claude'], done), running],
    'macOS, a version-named Claude Code under the launch form': [mac(['/usr/bin/env', 'claude'], done), running],
    'an idle bash': [shell('/usr/bin/bash', 'bash', 1021), kept],
    'bash running sleep': [shell('/usr/bin/bash', 'sleep', 3021), kept],
    'an idle zsh': [shell('/bin/zsh', 'zsh', 1021), kept],
    'zsh running sleep': [shell('/bin/zsh', 'sleep', 3021), kept],
    'Linux, the launch form with foreground PID 0': [{ foreground: { name: 'claude', pid: 0 } }, unshown],
    'Linux, the launch form with terminal PID 0': [{ pid: 0 }, unshown],
    'an idle bash with terminal PID 0': [{ ...shell('/usr/bin/bash', 'bash', 1021), pid: 0 }, unshown],
    'the launch form running node': [{ foreground: { name: 'node', pid: 1021 } }, unshown],
    'a shell running node with a claude-code status': [{ argv: ['/usr/bin/bash'], foreground: { name: 'node', pid: 3021 } }, unshown],
    'a version name without that status': [mac(['/bin/zsh', '-lic', 'claude'], { state: 'done' }), unshown],
    'a Codex foreground': [{ argv: ['/usr/bin/env', 'codex'], foreground: { name: 'codex', pid: 1021 }, status: { app: 'codex', state: 'working' } },
      unshown, { 'fabraik.runtime': 'codex' }],
    'no foreground': [{ foreground: undefined },
      [1, 'Unfinished jobs unknown: worker macbook is unknown: one of its job records could not be read or is not valid']],
  };
  const outcomes = {};
  const expected = {};
  for (const [row, [record, [code, line], labels]] of Object.entries(rows)) {
    const job = placedFixture();
    job.addJob('macbook/t21', 21, 'claude', 'done', { ...OWN_REPOSITORY, ...labels });
    Object.assign(job.details['macbook/t21'], record);
    outcomes[row] = { code: await job.unfinished(placedOptions(job, 'macbook')), lines: job.lines };
    expected[row] = { code, lines: [line] };
  }
  assert.deepEqual(outcomes, expected, JSON.stringify(outcomes));
});

// new behaviour: card #675, criterion 3. Oracle: the plan's output table. In process.
// The two rows for `unknown` and `parked` are new behaviour for card #562, claim 3a; oracle: the verdict order in herdr-stopped-job.md and the card's stopped kinds.
test("ANTI-REGRESSION: 675 unfinished lists a placed project's live remote jobs beside local ones", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const held = { details: { 21: ['Needs owner: Pick the panel colours.'] } };
  const claude = (job, address = 'macbook/t10') => job.addJob(address, 21, 'claude', 'working', OWN_REPOSITORY);
  const stopped = (kind) => (job) => job.addJob('macbook/t10', 21, 'claude', 'done', { ...OWN_REPOSITORY, 'fabraik.stopped': kind });
  const kept = (job) => job.addJob('macbook/t10', 21, 'bash', null, OWN_REPOSITORY);
  // Jobs that are not listed and make nothing unknown, though none has a valid card label: a finished one, another repository's
  // and one with no repository label, none in this project's space.
  const skipped = (job) => {
    const labels = { 'fabraik.space': 'spworker', 'fabraik.card': '04' };
    job.addJob('macbook/t31', 31, 'claude', 'done', { ...OWN_REPOSITORY, ...labels });
    Object.assign(job.details['macbook/t31'], { state: 'finished', foreground: null, status: null });
    Object.assign(job.terminals.at(-1), { state: 'finished' });
    job.addJob('macbook/t32', 32, 'claude', 'working', { 'fabraik.repository': 'R_other', ...labels });
    job.addJob('macbook/t33', 33, 'claude', 'working', labels);
  };
  /** @type {Record<string, [Record<string, unknown>, (job: ReturnType<typeof jobFixture>) => void, string]>} */
  const rows = {
    'a remote Claude job beside jobs that are not listed': [{}, (job) => { claude(job); skipped(job); }, '#21 running: terminal macbook/t10'],
    'a local running job and two remote ones': [{ branches: [21] },
      (job) => { job.addJob('t10', 21, 'claude', 'working'); claude(job, 'macbook/t11'); claude(job); },
      '#21 running: terminal t10, terminal macbook/t10, terminal macbook/t11'],
    'a labelled stopped job': [{}, stopped('limit'), '#21 stopped: limit, terminal macbook/t10'],
    'a job stopped at the tracker': [{}, stopped('tracker'), '#21 stopped: tracker, terminal macbook/t10'],
    'a job stopped by overload': [{}, stopped('overload'), '#21 stopped: overload, terminal macbook/t10'],
    'a job stopped at its report': [{}, stopped('report'), '#21 stopped: report, terminal macbook/t10'],
    'a job stopped at a question': [{}, stopped('question'), '#21 stopped: question, terminal macbook/t10'],
    'a job stopped for an unknown reason': [{}, stopped('unknown'), '#21 stopped: unknown, terminal macbook/t10'],
    'a job that parked its card': [held, stopped('parked'), '#21 held: its card has a Needs owner: comment, terminal macbook/t10 stopped: parked'],
    'a kept shell with no other source': [{}, kept, '#21 continue: terminal macbook/t10 no longer runs its job'],
    'a kept shell and a local branch': [{ branches: [21] }, kept, '#21 continue: branch job/21, terminal macbook/t10 no longer runs its job'],
    'a held card with a kept shell': [held, kept, '#21 held: its card has a Needs owner: comment, terminal macbook/t10 no longer runs its job'],
    'a held card with a stopped job': [held, stopped('limit'), '#21 held: its card has a Needs owner: comment, terminal macbook/t10 stopped: limit'],
    "another worker's kept shell in this project's space": [{ branches: [21] }, (job) => {
      job.addJob('peer/t12', 21, 'bash', null, OWN_REPOSITORY);
      job.details['peer/t12'].foreground = { name: 'sleep', pid: 3012 };
    }, '#21 continue: branch job/21'],
  };
  const outcomes = {};
  const expected = {};
  for (const [row, [rest, arrange, line]] of Object.entries(rows)) {
    const job = placedFixture(rest);
    arrange(job);
    outcomes[row] = { code: await job.unfinished(placedOptions(job, 'macbook')), lines: job.lines };
    expected[row] = { code: 0, lines: [line] };
  }
  assert.deepEqual(outcomes, expected, JSON.stringify(outcomes));
});

// new behaviour: card #675, criterion 3. Oracle: the plan's fail-closed causes, in its own words for a worker. Nothing is
// unfinished on this machine, and no tracker read precedes the worker's. In process.
test('ANTI-REGRESSION: 675 unfinished is unknown whenever the placed worker cannot be read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const SECRET = { code: 1, stdout: '', stderr: 'sk-SECRET timed out after 5 ms' };
  const listingAnswers = (job, listing) => ({ workerReads: { clock: () => 0, hc: () => (args) => (args[0] === 'ls' ? listing() : job.hc(args)) } });
  const unknown = 'worker macbook is unknown: ';
  /** @type {Record<string, [(job: ReturnType<typeof jobFixture>) => object | void, string]>} */
  const rows = {
    'a disconnected worker': [(job) => { job.machines[0].state = 'needs_login'; }, `${unknown}Herdr does not show it connected`],
    'a worker with no machine row': [(job) => { job.machines.length = 0; }, `${unknown}Herdr does not list that machine exactly once`],
    'a failed listing': [(job) => listingAnswers(job, async () => SECRET), `${unknown}Herdr could not list its jobs`],
    'a failed record': [(job) => { job.replies['macbook/t21'] = SECRET; }, `${unknown}one of its job records could not be read or is not valid`],
    'a listing that ran out of time': [(job) => listingAnswers(job, async () => {
      throw new Error('hc ls --label fabraik.role=job --all --json timed out after 2000 ms');
    }), `${unknown}it did not answer in time`],
    'a project with no repository ID': [() => ({ project: { name: 'enrolled' } }),
      'project enrolled records no repository ID, so its jobs on worker macbook cannot be told apart'],
    'a bad card label': [(job) => { job.details['macbook/t21'].labels['fabraik.card'] = '04'; },
      'terminal macbook/t21 on worker macbook has no valid card label'],
    'a stopped label of no supported kind': [(job) => {
      job.details['macbook/t21'].labels['fabraik.stopped'] = 'skSECRET';
      job.details['macbook/t21'].status.state = 'done';
    }, 'terminal macbook/t21 on worker macbook cannot be shown running or stopped'],
    'an empty stopped label': [(job) => {
      job.details['macbook/t21'].labels['fabraik.stopped'] = '';
      job.details['macbook/t21'].status.state = 'done';
    }, 'terminal macbook/t21 on worker macbook cannot be shown running or stopped'],
    'a false stopped label': [(job) => {
      job.details['macbook/t21'].labels['fabraik.stopped'] = false;
      job.details['macbook/t21'].status.state = 'done';
    }, 'terminal macbook/t21 on worker macbook cannot be shown running or stopped'],
    'a null stopped label': [(job) => {
      job.details['macbook/t21'].labels['fabraik.stopped'] = null;
      job.details['macbook/t21'].status.state = 'done';
    }, 'terminal macbook/t21 on worker macbook cannot be shown running or stopped'],
    'a lead file that cannot be read': [() => ({ fleet: () => { throw new Error('lead.json is not JSON'); } }), 'lead.json is not JSON'],
  };
  const outcomes = {};
  const expected = {};
  for (const [row, [arrange, cause]] of Object.entries(rows)) {
    const job = placedFixture();
    job.addJob('macbook/t21', 21, 'claude', 'working', OWN_REPOSITORY);
    const changed = arrange(job);
    outcomes[row] = { code: await job.unfinished({ ...placedOptions(job, 'macbook'), ...changed }), lines: job.lines, tracker: job.tracker.log.gh };
    expected[row] = { code: 1, lines: [`Unfinished jobs unknown: ${cause}`], tracker: [] };
  }
  assert.deepEqual(outcomes, expected, JSON.stringify(outcomes));
});

// new behaviour: card #675, criterion 3. Oracle: the plan's rule that only a project placed on a worker reads one. The control on
// `macbook` shows the count finds a worker listing. In process.
test('675 unfinished makes no worker read for a project that is not placed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const run = async (options) => {
    const job = placedFixture({ branches: [21] });
    job.addJob('t10', 21, 'claude', 'working');
    return { code: await job.unfinished(options(job)), lines: job.lines, calls: job.calls };
  };
  const unplaced = await run(() => ({}));
  const listings = ({ calls }) => calls.filter((args) => args.join(' ') === 'ls --label fabraik.role=job --all --json').length;
  assert.deepEqual([unplaced.code, unplaced.lines, listings(unplaced)], [0, ['#21 running: terminal t10'], 0]);
  assert.deepEqual(await run((job) => placedOptions(job)), unplaced, 'no placement');
  assert.deepEqual(await run((job) => placedOptions(job, 'local')), unplaced, 'placed on this machine');
  const placed = await run((job) => placedOptions(job, 'macbook'));
  assert.equal(listings(placed), 1, `a project placed on a worker: ${JSON.stringify(placed)}`);
});

const automaticProject = (root) => space('spproject1', 'enrolled', [], null, root);
const automaticBoard = (...nodes) => [enrolledBoardPage(nodes, BOARD_OWNER_TYPE)];

// new behaviour: #612 and start-overlap.md. Owner waits release a place but retain the sibling's files.
test('ANTI-REGRESSION: 612 waiting, reserved and unknown siblings require overlap judgment', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  /** @type {{ card: number }[]} */
  let atLaunch = [];
  const job = jobFixture({ root, spaces: [automaticProject(root)], pages: [leanBoardPage([issue(5), issue(6)])],
    origin: 'https://github.com/example/one.git', onLaunch: () => { atLaunch = first.file.read().reservations; } });
  const first = automaticRound(t, job);
  assert.equal(await first.run(), 4, first.report());
  assert.deepEqual(first.launched(), ['fabraik.card=5']);
  assert.deepEqual(atLaunch.map(({ card }) => card), [5], 'reserve before hc run, while both cards are still Ready');
  const { pending, next } = first.file.read();
  assert.deepEqual(pending.candidates.map(({ number }) => number), [6]);
  assert.deepEqual(pending.jobs.map(({ card }) => card), [5]);
  assert.equal(next, null);

  const clone = mergeClone(t);
  const waiting = enrolledIssue(11, 'Awaiting push');
  const candidate = enrolledIssue(5);
  const space = automaticProject(clone.root);
  const boardOnly = homeJobFixture({ ...clone, project: space, pages: automaticBoard(candidate, waiting) });
  const wait = automaticRound(t, boardOnly, clone.home);
  assert.equal(await wait.run(), 4, wait.report());
  assert.deepEqual(wait.launched(), []);
  assert.deepEqual(wait.file.read().pending.jobs.map(({ card }) => card), [11]);

  const tree = join(clone.home, 'worktrees/enrolled/job-11');
  pinGit(clone.root, 'worktree', 'add', '-q', '-b', 'job/11', tree);
  for (const path of ['committed.txt', 'before.txt', 'unstaged.txt', 'mode.sh']) writeFileSync(join(tree, path), path);
  pinGit(tree, 'add', '.');
  pinGit(tree, 'commit', '-qm', 'sibling changes');
  pinGit(tree, 'mv', 'before.txt', 'after.txt');
  writeFileSync(join(tree, 'staged.txt'), 'stage');
  pinGit(tree, 'add', 'staged.txt');
  writeFileSync(join(tree, 'unstaged.txt'), 'unstaged');
  writeFileSync(join(tree, 'untracked.txt'), 'new');
  chmodSync(join(tree, 'mode.sh'), 0o755);
  for (const [directory, path] of [[join(clone.home, '.claude/worklog/enrolled'), 'home-only.mjs'],
    [join(tree, '.claude/worklog'), 'tree-only.mjs']]) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'job-11-plan.md'), 'Files to edit for this claim:\n\n- `' + path + '`\n');
  }
  const blocked = issue(9, { blockers: [{ number: 20, state: 'OPEN' }] });
  Object.assign(blocked.content ?? {}, { repository: { nameWithOwner: MERGE_REPO } });
  const pages = automaticBoard(candidate, waiting, enrolledIssue(12, 'In review'), blocked);
  const draft = { number: 41, headRefName: 'job/11', headRefOid: pinGit(tree, 'rev-parse', 'HEAD'), isDraft: true, changedFiles: 1,
    files: [{ filename: 'draft.txt', previous_filename: 'old-draft.txt', status: 'renamed' }] };
  const published = { number: 42, headRefName: 'job/12', headRefOid: OID, isDraft: false, changedFiles: 101,
    files: Array.from({ length: 101 }, (_, i) => ({ filename: `published-${i}.txt`, status: 'modified' })) };
  for (const [label, reply, gap] of /** @type {const} */ ([
    ['complete', published, null],
    ['short file list', { ...published, changedFiles: 102 }, /incomplete|count|missing|truncated/i],
    ['moving pull', { ...published, changedHead: 'b'.repeat(40) }, /head|changed/i],
  ])) {
    const sibling = homeJobFixture({ ...clone, project: automaticProject(clone.root), pages });
    const tracker = trackerFor({ pages, repository: { id: 'R_enrolled', nameWithOwner: MERGE_REPO }, drafts: [draft], pulls: [draft, reply] });
    const round = automaticRound(t, sibling, clone.home);
    assert.equal(await round.run(tracker.options), 4, round.report());
    assert.deepEqual(round.launched(), [], label);
    const batch = round.file.read().pending;
    assert.deepEqual(batch.candidates.map(({ number }) => number), [5]);
    assert.ok(batch.omissions.some(({ ref, reason }) => ref === '#9' && reason === 'blocked'));
    const evidence = batch.jobs.find(({ card }) => card === 11);
    for (const path of ['committed.txt', 'before.txt', 'after.txt', 'staged.txt', 'unstaged.txt', 'untracked.txt', 'mode.sh',
      'home-only.mjs', 'tree-only.mjs', 'draft.txt', 'old-draft.txt']) assert.ok(JSON.stringify(evidence).includes(path), path);
    assert.match(JSON.stringify(evidence), /100755|executable|mode change/i);
    if (gap) {
      assert.ok(batch.gaps.some((item) => /12|42/.test(JSON.stringify(item)) && gap.test(JSON.stringify(item))), label);
    } else {
      const paths = JSON.stringify(batch.jobs.find(({ card }) => card === 12));
      for (const { filename } of published.files) assert.ok(paths.includes(filename), filename);
      assert.ok(!batch.gaps.some((item) => /pull|files.*incomplete/i.test(JSON.stringify(item))));
    }
  }
  const unknown = homeJobFixture({ ...clone, project: automaticProject(clone.root), pages });
  unknown.replies.ls = { code: 1, stdout: '', stderr: 'inventory unavailable' };
  const unreadable = automaticRound(t, unknown, clone.home);
  assert.equal(await unreadable.run(), 1, unreadable.report());
  assert.deepEqual(unreadable.launched(), []);
  assert.match(JSON.stringify(unreadable.file.read().pending.gaps), /inventory|terminal|hc ls/i);
});

const standalone = (root, nodes = [issue(5)], details = {}) => jobFixture({ root, spaces: [automaticProject(root)],
  origin: 'https://github.com/example/one.git', pages: [leanBoardPage(nodes)], details });
const commit = (folder, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
    pinGit(folder, 'add', '--', path);
  }
  pinGit(folder, 'commit', '-qm', 'fixture revision');
  pinGit(folder, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(folder, 'rev-parse', 'HEAD');
};
const incoming = (folder, files) => {
  const local = pinGit(folder, 'rev-parse', 'HEAD');
  const target = commit(folder, files);
  pinGit(folder, 'reset', '--hard', local);
  return [local, target];
};
const strategy = (command) => '## Generated files\n\n| Generated file | Rebuild command |\n|---|---|\n| `.agents/factory-manifest.json` | ' + command + ' |\n';

// new behaviour: #612 and the existing guarded starts. Only the held scope stops, and no automatic route can merge a card.
test('ANTI-REGRESSION: 612 automatic starts preserve authority, placement, caps, drains and owner holds', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const noMerge = (job) => assert.deepEqual(job.tracker.log.calls.filter((args) =>
    args.includes('merge') || args.includes('--auto') || args.includes('edit') || args.some((arg) => /^query=\s*mutation\b/.test(arg))), []);
  const root = fabraikRepository(t);
  const marked = leanNode({ id: 'PVTI_6', status: 'Ready', title: 'Review before merge',
    content: { __typename: 'Issue', number: 6, labels: ['show-me-first'] } });
  const held = standalone(root, [issue(5), marked], { 5: { previous: ['Needs owner: Choose a region.'], older: 1,
    newest: ['Returned: a separate decision was made.'] } });
  const owner = automaticRound(t, held);
  await owner.run();
  assert.ok(held.tracker.log.gh.includes('older comments'), owner.report());
  assert.deepEqual(owner.launched(), ['fabraik.card=6'], owner.report());
  assert.match(owner.report() + JSON.stringify(owner.file.read().reports), /Needs owner:/i);
  noMerge(held);

  for (const [name, change, reason] of /** @type {const} */ ([
    ['generation', (job) => { job.details.t9.created_ms++; }, /generation|identity|monitor/i],
    ['second Coordinator', (job) => {
      job.coordinatorAddresses.push('t8');
      job.details.t8 = { ...job.details.t9, address: 't8', pid: 200 };
    }, /sole|more than one|ambiguous/i],
    ['full machine', (job) => job.addJob('t21', 21, 'claude', 'working', { 'fabraik.space': 'spother' }), /cap|place/i],
  ])) {
    const job = standalone(root);
    const round = automaticRound(t, job);
    let locked = false;
    await round.run({ cap: () => 1, capLock: (work) => {
      if (!locked) change(job);
      locked = true;
      return work();
    } });
    assert.ok(locked, name);
    assert.deepEqual(round.launched(), [], name);
    assert.match(round.report() + JSON.stringify(round.file.read().pending), reason, name);
    noMerge(job);
  }

  const clone = mergeClone(t);
  const projectJob = () => homeJobFixture({ ...clone, project: automaticProject(clone.root), pages: automaticBoard(enrolledIssue(5)) });
  for (const name of ['placement changes', 'worker unknown', 'unaffected local project']) {
    const job = projectJob();
    const round = automaticRound(t, job, clone.home);
    let locked = false;
    if (name === 'placement changes') job.machines.push({ name: 'worker', state: 'connected' });
    await round.run({ fleet: () => ({ cap: 2, workers: new Map([['worker', 1]]),
      placement: new Map(name === 'worker unknown' || (name === 'placement changes' && locked) ? [['enrolled', 'worker']] : []) }),
    workerReads: { hc: () => job.hc, clock: () => 0 },
    capLock: (work) => { locked = true; return work(); } });
    const local = name === 'unaffected local project';
    assert.deepEqual(round.launched(), local ? ['fabraik.card=5'] : [], name + round.report());
    if (!local) assert.match(round.report() + JSON.stringify(round.file.read().pending),
      name === 'worker unknown' ? /worker.*unknown/i : /placement|placed/i, name);
    noMerge(job);
  }

  for (const scope of ['Home', 'project']) {
    const folder = scope === 'Home' ? clone.home : clone.root;
    const local = scope === 'Home'
      ? incoming(folder, { 'scripts/lib/herdr-cleanup.mjs': '// Home contract\n' })[0] : oweContractDrain(folder);
    const job = projectJob();
    job.machines.push({ name: 'worker', state: 'connected' });
    addWorkerJob(job, 'worker/t21', 'R_enrolled');
    const round = automaticRound(t, job, clone.home);
    await round.run({ fleet: () => ({ cap: 2, workers: new Map([['worker', 1]]), placement: new Map() }),
      workerReads: { hc: () => job.hc, clock: () => 0 } });
    assert.deepEqual(round.launched(), [], scope);
    assert.deepEqual(round.updates, [], scope);
    assert.equal(pinGit(folder, 'rev-parse', 'HEAD'), local);
    assert.match(round.report() + JSON.stringify(round.file.read().pending), /drain|contract|activation/i, scope);
    noMerge(job);
    pinGit(folder, 'update-ref', 'refs/remotes/origin/main', local);
  }

  const manifest = '.agents/factory-manifest.json';
  const doc = 'src/docs/guide.md';
  const fingerprint = (body, extra = {}) => JSON.stringify({ entries: [{ path: 'docs/guide.md', sha256: wakeHash(body), ...extra }] }, null, 2) + '\n';
  commit(root, { [doc]: 'original', [manifest]: fingerprint('original'),
    'docs/TESTING-STRATEGY.md': strategy('`node scripts/rebuild-manifest.mjs`') });
  for (const [name, files, advances] of /** @type {const} */ ([
    ['notes', { 'notes.txt': 'routine\n' }, true],
    ['missing rebuild command', { [doc]: 'updated', [manifest]: fingerprint('updated'), 'docs/TESTING-STRATEGY.md': strategy('') }, false],
    ['hash only', { [doc]: 'updated', [manifest]: fingerprint('updated') }, true],
    ['guard', { 'src/scripts/gates/pre-push-main': 'guard\n' }, false],
    ['structure', { [doc]: 'structural', [manifest]: fingerprint('structural', { region: 'shared' }) }, false],
    ['unreadable manifest', { [manifest]: '{' }, false],
  ])) {
    const pair = incoming(root, files);
    const job = standalone(root);
    const round = automaticRound(t, job);
    await round.run();
    assert.deepEqual(round.updates, advances ? [pair] : [], name + round.report());
    assert.deepEqual(round.writes, [], 'fast-forward only through followMain');
    assert.equal(pinGit(root, 'rev-parse', 'HEAD'), pair[Number(advances)], name);
    assert.deepEqual(round.launched(), [], 're-enter before a fresh start');
    if (!advances) assert.match(round.report() + JSON.stringify(round.file.read().pending), /activation|manifest|guard/i, name);
    noMerge(job);
  }
});

// new behaviour
test('ANTI-REGRESSION: 776 an automatic round advances past a commit that changes only defaultJobRuntime, and holds on any companion change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const SETTINGS = '.agents/factory-settings.json';
  const AUTHORED = `src/${SETTINGS}`;
  const text = (extra = {}) => JSON.stringify({ version: 1, runtimes: ['claude', 'codex'], jobHistory: false, herdr: true, waitForOwner: 'on-screen',
    coordinator: { model: 'sonnet', effort: 'high' }, ...extra }, null, 2) + '\n';
  const [omitted, codexDefault, claudeDefault] = [text(), text({ defaultJobRuntime: 'codex' }), text({ defaultJobRuntime: 'claude' })];
  const claudeOnly = { runtimes: ['claude'] };
  const gate = { 'scripts/gates/pre-push-main': 'gate change\n' };
  // Moves `folder`'s fetched main past its own main by `commits`, each its files or a function that stages the change.
  /** @returns {[string, string]} */
  const arrives = (folder, commits) => {
    const local = pinGit(folder, 'rev-parse', 'HEAD');
    const target = commits.map((files) => commit(folder, typeof files === 'function' ? files(folder) ?? {} : files)).at(-1);
    pinGit(folder, 'reset', '--hard', local);
    return [local, target];
  };
  const executable = (folder) => {
    writeFileSync(join(folder, SETTINGS), codexDefault);
    pinGit(folder, 'add', '--', SETTINGS);
    pinGit(folder, 'update-index', '--chmod=+x', '--', SETTINGS);
  };
  // The link's own text is the keyed settings file, so only its mode tells it from a plain change.
  const symbolicLink = (folder) => {
    unlinkSync(join(folder, SETTINGS));
    symlinkSync(codexDefault, join(folder, SETTINGS));
    pinGit(folder, 'add', '--', SETTINGS);
  };
  const removed = (folder) => { pinGit(folder, 'rm', '-q', '--', SETTINGS); };

  const rows = /** @type {[string, 'advanced' | 'held', string | null, (Record<string, string> | ((folder: string) => void))[]][]} */ ([
    ['omitted to codex', 'advanced', omitted, [{ [SETTINGS]: codexDefault }]],
    ['codex to claude', 'advanced', codexDefault, [{ [SETTINGS]: claudeDefault }]],
    ['claude to omitted', 'advanced', claudeDefault, [{ [SETTINGS]: omitted }]],
    ['jobHistory changes too', 'held', omitted, [{ [SETTINGS]: text({ defaultJobRuntime: 'codex', jobHistory: true }) }]],
    ['a key at its default value is added too', 'held', omitted, [{ [SETTINGS]: text({ defaultJobRuntime: 'codex', planApproval: false }) }]],
    ['scripts/lib/runtimes.mjs changes too', 'held', omitted, [{ [SETTINGS]: codexDefault, 'scripts/lib/runtimes.mjs': '// runtimes change\n' }]],
    ['README.md changes too', 'held', omitted, [{ [SETTINGS]: codexDefault, 'README.md': 'a companion change\n' }]],
    ['an uninstalled runtime', 'held', text(claudeOnly), [{ [SETTINGS]: text({ ...claudeOnly, defaultJobRuntime: 'codex' }) }]],
    ['invalid JSON', 'held', omitted, [{ [SETTINGS]: codexDefault.slice(0, -2) }]],
    ['an unknown key', 'held', omitted, [{ [SETTINGS]: text({ defaultJobRuntime: 'codex', futureKey: true }) }]],
    ['an executable file', 'held', omitted, [executable]],
    ['a symbolic link', 'held', omitted, [symbolicLink]],
    ['a settings file where there was none', 'held', null, [{ [SETTINGS]: codexDefault }]],
    ['no settings file left', 'held', codexDefault, [removed]],
    ['the src/ copy instead', 'held', omitted, [{ [AUTHORED]: codexDefault }]],
    ['a reformat with no value change', 'held', codexDefault, [{ [SETTINGS]: JSON.stringify(JSON.parse(codexDefault)) }]],
    ['a key change, then a gate change', 'held', omitted, [{ [SETTINGS]: codexDefault }, gate]],
    ['a gate change, then a key change', 'held', omitted, [gate, { [SETTINGS]: codexDefault }]],
  ]);
  const observed = [];
  // One round, whose outcome is `expected` only if every fact of that outcome holds.
  const settles = async (row, expected, folder, [local, target], round, advanced) => {
    const status = await round.run();
    const facts = { status, updates: round.updates, launched: round.launched(), atTarget: pinGit(folder, 'rev-parse', 'main') === target,
      unmoved: pinGit(folder, 'rev-parse', 'main') === local, gaps: round.file.read().pending?.gaps ?? [] };
    const held = status === 4 && /guard|activation/i.test(facts.gaps.join(' ')) && !round.updates.length && !facts.launched.length && facts.unmoved;
    observed.push({ row, expected, outcome: held ? 'held' : advanced(facts) ? 'advanced' : JSON.stringify(facts) });
  };

  const root = fabraikRepository(t);
  const bare = pinGit(root, 'rev-parse', 'HEAD');
  for (const [row, expected, base, commits] of rows) {
    pinGit(root, 'reset', '--hard', bare);
    if (base !== null) commit(root, { [SETTINGS]: base, [AUTHORED]: omitted });
    const pair = arrives(root, commits);
    await settles(row, expected, root, pair, automaticRound(t, standalone(root), root, { realSettings: true }),
      ({ status, updates, launched, atTarget }) => status === 0 && isDeepStrictEqual(updates, [pair]) && atTarget && !launched.length);
  }

  // The Home's own main is moved by its own round, so there an advance is the project's round going on to its Ready card.
  const clone = mergeClone(t);
  commit(clone.home, { [SETTINGS]: omitted });
  for (const [row, expected, next] of /** @type {const} */ ([
    ["the Home's range sets only the key", 'advanced', claudeDefault],
    ["the Home's range changes jobHistory too", 'held', text({ defaultJobRuntime: 'claude', jobHistory: true })],
  ])) {
    const pair = arrives(clone.home, [{ [SETTINGS]: next }]);
    const job = homeJobFixture({ ...clone, project: automaticProject(clone.root), pages: automaticBoard(enrolledIssue(5)) });
    await settles(row, expected, clone.home, pair, automaticRound(t, job, clone.home, { realSettings: true }),
      ({ status, launched }) => status === 0 && isDeepStrictEqual(launched, ['fabraik.card=5']));
  }

  assert.deepEqual(observed.filter(({ expected, outcome }) => outcome !== expected).map(({ row }) => row), [],
    observed.map(({ row, expected, outcome }) => `${row}: expected ${expected}, observed ${outcome}`).join('\n'));
});

async function assertGuardActivationHeld(t, paths) {
  const root = fabraikRepository(t);
  const advanced = [];
  for (const prefix of ['', 'src/']) {
    for (const path of paths) {
      const name = prefix + path;
      const [local] = incoming(root, { [name]: 'guard change\n' });
      const round = automaticRound(t, standalone(root));
      const status = await round.run();
      assert.deepEqual(round.launched(), [], name);
      if (round.updates.length || pinGit(root, 'rev-parse', 'HEAD') !== local) advanced.push(name);
      else {
        assert.equal(status, 4, round.report());
        assert.match(round.file.read().pending.gaps.join(' '), /guard|activation/i, name);
      }
    }
  }
  assert.deepEqual(advanced, [], 'guard activation must wait for judgment before follow-main');
}

// new behaviour: #612. Both layouts can activate the plugin and the modules its guard loads.
test('ANTI-REGRESSION: 612 automatic activation refers plugin guards and their dependencies', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const paths = ['.agents/plugins/fabraik-guard/hooks.json', 'scripts/antigravity-guard.mjs',
    ...['job-cards', 'workflow-pin', 'process-inspection', 'posix-shell', 'seat-settings', 'check-agents',
      'gh-exec', 'tracker', 'run-receipt'].map((name) => 'scripts/lib/' + name + '.mjs')];
  await assertGuardActivationHeld(t, paths);
});

// new behaviour: #612. The push and Stop guards rely on run-log and its run-folder import to reuse checks.
test('ANTI-REGRESSION: 612 automatic activation holds both check reuse dependencies', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  await assertGuardActivationHeld(t, ['scripts/run-log.mjs', 'scripts/lib/run-folder.mjs']);
});

// new behaviour: #612. A healthy worker needs overlap evidence when an eligible sibling appears.
test('ANTI-REGRESSION: 612 healthy remote jobs need judgment only beside a candidate', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const clone = mergeClone(t);
  const running = enrolledIssue(21, 'In progress');
  for (const nodes of [[running, enrolledIssue(5)], [running]]) {
    const job = homeJobFixture({ ...clone, project: automaticProject(clone.root), pages: automaticBoard(...nodes) });
    job.machines.push({ name: 'macbook', state: 'connected' });
    addWorkerJob(job, 'macbook/t21', 'R_enrolled', 'live');
    const round = automaticRound(t, job, clone.home);
    const status = await round.run(placedOptions(job, 'macbook'));
    assert.deepEqual(round.launched(), []);
    const { pending } = round.file.read();
    if (nodes.length === 2) {
      assert.equal(status, 4, round.report());
      assert.deepEqual(pending.candidates.map(({ number }) => number), [5]);
      assert.deepEqual(pending.jobs.map(({ card }) => card), [21]);
      assert.match(pending.gaps.join(' '), /#21.*remote/i);
    } else {
      assert.equal(status, 0, round.report());
      assert.equal(pending, null);
    }
  }
});

// new behaviour: #612. A manual start can settle an uncertain launch without starting a duplicate.
test('ANTI-REGRESSION: 612 a live same-card job settles an addressless launch reservation', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const job = standalone(root);
  job.launch = { code: 1, stdout: '', stderr: 'native launch failed' };
  const round = automaticRound(t, job);
  assert.equal(await round.run(), 4, round.report());
  const { reservations } = round.file.read();
  assert.deepEqual(reservations.map(({ card, address }) => [card, address]), [[5, undefined]]);
  assert.equal(await round.run(), 4, round.report());
  assert.deepEqual(round.file.read().reservations, reservations, 'absence does not prove the launch outcome');
  job.addJob('t6', 6, 'claude', 'working');
  job.details.t6.cwd = root;
  job.addJob('t7', 5, 'claude', 'working', { 'fabraik.space': 'spother', 'fabraik.repository': 'R_other' });
  assert.equal(await round.run(), 4, round.report());
  assert.deepEqual(round.file.read().reservations, reservations, 'a different card or repository cannot settle the launch');
  job.addJob('t5', 5, 'claude', 'working');
  job.details.t5.cwd = root;
  const status = await round.run();
  assert.deepEqual(round.launched(), ['fabraik.card=5']);
  assert.deepEqual(round.file.read().reservations, [], 'the matching live job accounts for the reserved place');
  assert.equal(status, 0, round.report());
});

// new behaviour: #612. A gap in manifest proof leaves all observed changes and plan clues available.
test('ANTI-REGRESSION: 612 overlap reads alternate plans and keeps paths without manifest proof', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const clone = mergeClone(t);
  const tree = join(clone.home, 'worktrees/enrolled/job-11');
  pinGit(clone.root, 'worktree', 'add', '-q', '-b', 'job/11', tree);
  const manifest = '.agents/factory-manifest.json';
  mkdirSync(join(tree, '.agents'), { recursive: true });
  writeFileSync(join(tree, manifest), '{"entries":[]}\n');
  writeFileSync(join(tree, 'sibling-change.mjs'), 'export const edited = true;\n');
  pinGit(tree, 'add', manifest, 'sibling-change.mjs');
  pinGit(tree, 'commit', '-qm', 'sibling without a declared manifest rebuild');
  writeFileSync(join(tree, 'sibling-untracked.txt'), 'untracked');
  const plans = [];
  for (const [source, directory] of [['home', join(clone.home, '.claude/worklog/enrolled')], ['tree', join(tree, '.claude/worklog')]]) {
    for (const [form, name] of [['underscore', 'job_11-plan.md'], ['nested', 'job/11-plan.md']]) {
      const path = join(directory, name);
      const marker = source + '-' + form + '.mjs';
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'Files to edit for this claim:\n\n- `' + marker + '`\n');
      plans.push({ path, paths: [marker] });
    }
  }
  const pages = automaticBoard(enrolledIssue(5), enrolledIssue(11, 'In progress'));
  const job = homeJobFixture({ ...clone, project: automaticProject(clone.root), pages });
  const round = automaticRound(t, job, clone.home);
  assert.equal(await round.run(), 4, round.report());
  assert.deepEqual(round.launched(), []);
  const { pending } = round.file.read();
  assert.deepEqual(pending.candidates.map(({ number }) => number), [5]);
  const sibling = pending.jobs.find(({ card }) => card === 11);
  const changes = JSON.stringify(sibling.worktree ?? {});
  const missing = [manifest, 'sibling-change.mjs', 'sibling-untracked.txt'].filter((name) => !changes.includes(name));
  for (const { path, paths } of plans) {
    if (!sibling.plans.some((plan) => plan.path === path && plan.paths.includes(paths[0]))) missing.push(paths[0]);
  }
  assert.deepEqual(missing, [], 'incomplete manifest proof must preserve the worktree and both worklogs');
  assert.match(pending.gaps.join(' '), /#11.*manifest/i);
});

// new behaviour: #612. factory-commit.mjs records both skill copies from one authored file.
test('ANTI-REGRESSION: 612 paired skill fingerprints follow the authored source', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const source = 'src/.agents/skills/example/SKILL.md';
  const manifest = '.agents/factory-manifest.json';
  const paired = (text, authored = text) => JSON.stringify({ entries: ['.agents', '.claude'].map((folder) => ({
    path: folder + '/skills/example/SKILL.md', sha256: wakeHash(folder === '.agents' ? authored : text),
  })) }, null, 2) + '\n';
  commit(root, { [source]: 'original', [manifest]: paired('original'),
    'docs/TESTING-STRATEGY.md': strategy('`node scripts/rebuild-manifest.mjs`') });
  for (const changed of ['src/.agents/skills/other/SKILL.md', source]) {
    const matched = changed === source;
    const pair = incoming(root, { [changed]: 'updated', [manifest]: paired('updated', matched ? 'updated' : 'original') });
    const round = automaticRound(t, standalone(root));
    const status = await round.run();
    assert.deepEqual(round.launched(), []);
    assert.deepEqual(round.updates, matched ? [pair] : [], changed + ': ' + round.report());
    assert.equal(status, matched ? 0 : 4, round.report());
    assert.equal(pinGit(root, 'rev-parse', 'HEAD'), pair[Number(matched)]);
    if (!matched) assert.match(round.file.read().pending.gaps.join(' '), /manifest/i);
  }
});

// new behaviour: #612. Acknowledging a guard change covers that commit alone, even when the path stays the same.
test('ANTI-REGRESSION: 612 a second guard commit needs a new judgment', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const job = standalone(root);
  const round = automaticRound(t, job);
  const path = 'src/scripts/gates/pre-push-main';
  const [local, first] = incoming(root, { [path]: 'first guard change\n' });
  assert.equal(await round.run(), 4, round.report());
  const { pending } = round.file.read();
  assert.match(pending.gaps.join(' '), /guard|activation/i);
  const original = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = round.file.env.XDG_STATE_HOME;
  try {
    assert.equal(await commands.reconciliationBatch({ ...job.startOptions, coordinatorRoot: root, command: 'ack', id: pending.id }), 0);
  } finally {
    if (original === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = original;
  }
  assert.equal(await round.run(), 4, round.report());
  assert.equal(round.file.read().pending, null, 'the acknowledged target stays quiet');
  const [, second] = incoming(root, { [path]: 'second guard change\n' });
  assert.notEqual(second, first);
  assert.equal(await round.run(), 4, round.report());
  const changed = round.file.read().pending;
  assert.deepEqual(changed?.gaps, pending.gaps);
  assert.notEqual(changed.id, pending.id);
  assert.deepEqual(round.updates, []);
  assert.deepEqual(round.launched(), []);
  assert.equal(pinGit(root, 'rev-parse', 'HEAD'), local);
});
