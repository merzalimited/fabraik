// coordinator.test.mjs: the coordinator command, which opens a project's coordinator as a Coordinator tab in the
// project's Herdr space, lists the startable Ready cards and the unfinished jobs, and starts one card's job as a kept Claude session running the
// resume skill, in its own tab `job N`, under its run mark and bound to its one card, as the coordinator's own hc child.
//
// The openCoordinator, listCards, listUnfinished and startJob cases use an injected git, a fake herdrApp and a fake
// hc, each answering { code, stdout, stderr }, so they reach no Herdr; the git fake serves the fetch, the fetched-main settings
// read, so the settings come through the real readCoordinator, and the job branch and worktree reads. The tracker cases hand
// listCards, listUnfinished and startJob a fake raw `gh` behind the real tracker gate, so they reach no GitHub. The
// coordinator wire cases run scripts/coordinator.mjs with command doubles on PATH, from a fixture repository root.
// Delivery cases run the installed merge-watch entry with isolated state and controlled provider and native replies.
// Local-lane cases use the real lane lock. Subprocess admission checks use a temporary Git tree and block native calls before dispatch.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, closeSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir, userInfo } from 'node:os';
import { basename, delimiter, dirname, join, relative, sep, win32 } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { main as mergeWatch } from '../merge-watch.mjs';
import { main as settingsCommand } from '../settings.mjs';
import { BOARD_OWNER, BOARD_OWNER_TYPE, BOARD_REPOSITORY, KIND_LABELS } from './board-config.mjs';
import { KIND_TYPES } from './board.mjs';
import { boardReadExec, boardRequestKind, issueItemReply, leanBoardPage, leanNode, membership, onePageAtATime } from './board-fixtures.mjs';
import { wakeCoordinator as wakeAfterMove } from './board-move.mjs';
import { changedCoordinatedProjects, deliveryProcessStart, followMain, forwardNotes, jobPrompt, launchCoordinator, listCards, listUnfinished, openCoordinator, relayToCoordinator, runDelivery, sameLaunchFolder, startForwarder, startJob, wakeCoordinator, windowsSettlementPath } from './coordinator.mjs';
import * as coordinatorModule from './coordinator.mjs';
import { observeCodexBinding } from './herdr-binding.mjs';
import { checkedJobCheckout } from './herdr-checkout.mjs';
import { coordinatorTerminals } from './herdr-roster.mjs';
import { classifyCard } from './closeout-cleanup.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { runGh } from './gh-exec.mjs';
import { aclGrantsOthers, capLock, lockLeadFile, lockMachineCap } from './cap-lock.mjs';
import { readCap } from './settings-state.mjs';
import { parseJobHistory } from './job-history.mjs';
import { openEventRoute } from './merge-watch.mjs';
import { isHerdrPath, treeSettings } from './runtimes.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { localHomeProject } from './home-project.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { STORE, repairWorkflowSnapshot, verifyWorkflowSnapshot } from './workflow-pin.mjs';
import { shortAlias, shortNameOf } from './board-toolkit-copy.mjs';
import { SCRIPTS, COMMAND, OFF_LINUX, OID, settingsText, gitFor, ROOT, space, withCoordinator, cardDetail, RESET_SECONDS, SESSION, RUN_AT,
  committedRoot, KEPT_SESSION, KEPT_RUN, RESUME_PROMPT, keptLabels, keptTerminal, pinGit, LANE_CONTRACT, writable, pinnedRoot, pinMark,
  WORKFLOW_CAPABILITIES, SETTLED_CAPABILITIES, BOUND_CAPABILITIES, settledProcessOps, fixtureHolders, liveRecord, agyRecord, CAP_LOCK_URL, externalLockProbe, wireFixture,
  DELIVERY_REPO, DELIVERY_ID, DELIVERY_ORIGIN, DELIVERY_LOCK_LEAF, DELIVERY_FIELDS, READY, OPEN_PR, deliveryWorld, nodeProcessFixture,
  WIRE_COORDINATOR_GET, ENROLLED_OWNER, HOME_KIND_LABELS, homeListing, projectFolder, writeHomeList, writeCoordinatedList, NO_TERMINALS, codexProcessProof,
  CAPTURED_RECORDS, capturedName } from './coordinator-fixtures.mjs';
/** @typedef {import('./coordinator-fixtures.mjs').SettledProcess} SettledProcess */

const NO_EXTENSIONLESS_FAKES = process.platform === 'win32' && 'the fixture\'s fake git and hc are extensionless #! scripts on a colon-separated PATH, which Windows cannot run';

const prompt = (login) => `Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"${login}"}`;
const argvFor = (model, effort, login) => ['/usr/bin/env', `ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`, 'FABRAIK_COORDINATED_COORDINATOR=1', 'claude',
  '--permission-mode', 'auto', '--', prompt(login)];

// A herdrApp whose `ls` answers `listing` (a value, or a { code, stdout, stderr } to answer as it is) and which records
// every call; `do` answers success.
function herdrAppFor(listing, calls) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'ls') return listing.code === undefined ? { code: 0, stdout: JSON.stringify(listing), stderr: '' } : listing;
    return { code: 0, stdout: '{}', stderr: '' };
  };
}

// The flags of a `do <command>` call, by name, with the --argv value parsed.
function flagsOf(args) {
  const flags = {};
  for (let i = 2; i < args.length; i += 2) flags[args[i].slice(2)] = args[i + 1];
  if (flags.argv !== undefined) flags.argv = JSON.parse(flags.argv);
  return flags;
}

// A hc whose `get` fills missing addresses from the request, preserves explicit addresses, and records every call.
function hcFor(records, calls) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'get') {
      const record = records[args[1]];
      if (record === undefined) return { code: 1, stdout: '', stderr: 'no such terminal' };
      const reply = record !== null && typeof record === 'object' && !Array.isArray(record) && !Object.hasOwn(record, 'address')
        ? { ...record, address: args[1] } : record;
      return { code: 0, stdout: JSON.stringify(reply), stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
  };
}

// One open of the coordinator over `listing`, the `hc get` records `records` and a settings file of `text`, on `platform` (Linux
// unless given) with `node` as the Node executable, on `runtime` where one is chosen for this open: its exit code and what it did.
/** @param {{ listing: object, records?: Record<string, unknown>, text?: string, root?: string, login?: string, platform?: string, node?: string, runtime?: string }} options */
async function opened({ listing, records = {}, text = settingsText(), root = ROOT, login = 'owner', platform = 'linux', node, runtime }) {
  const git = [];
  const app = [];
  const hcCalls = [];
  const lines = [];
  const options = { root, login, runtimeOverride: runtime, git: gitFor(text, git), herdrApp: herdrAppFor(listing, app), hc: hcFor(records, hcCalls),
    capLock: (work) => work(), platform, node, print: (line) => lines.push(line) };
  const code = await openCoordinator(options);
  return { code, git, app, hcCalls, said: lines.join('\n') };
}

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

// A board card as the project listing returns it: an open issue of the configured repository with the given blockers.
/** @type {(number: number, options?: { status?: string, blockers?: { number: number, state: string, stateReason?: string }[] }) => ReturnType<typeof leanNode>} */
const issue = (number, { status = 'Ready', blockers = [] } = {}) =>
  leanNode({ id: `PVTI_${number}`, title: `Card ${number}`, status, content: { __typename: 'Issue', number, blockers } });

// A claim by this machine, which the fixtures name `here`.
const CLAIM_HERE = 'Claim: here, Claude Code, 2026-11-18T09:00Z';

// The tracker side of a test: a raw `gh` that answers the board read one page per request from `pages`, behind the real
// tracker gate. `options` is what listCards and startJob take; `log` holds each raw `gh` request as its kind and what
// the coordinator was told. With `refuseSecondPage` the first request for the listing's second page is refused for quota,
// and the `rate_limit` probe that follows answers that the allowance resets at RESET_SECONDS; without it the probe answers an
// allowance left, so a failed read stays the failure it is. The card detail read
// (`details` in the log) answers each card's comments from `details` by card number (see cardDetail), a complete read of none
// for a card it does not name; a read of the older comments (`older comments`) fails. The open draft pull request list
// (`drafts`) answers `drafts`, each `{ number, headRefName }`. Where `details` or `drafts` is a function, its read answers what
// the function returns, or fails with what it throws. A direct read of one card's issue (`issue` in the log) answers that card's
// state from `issues` by card number, only for the exact `--repo <board repository> --json state` form, and fails as GitHub does for a card it does not name.
// With `repository`, `repo view --json id,nameWithOwner,defaultBranchRef -- <url>` answers its id and nameWithOwner on the default branch main.
/** @typedef {Record<number, string[] | { newest: string[], older: number }> | ((args: string[]) => string)} DetailReplies */
/** @typedef {{ number: number, headRefName: string }[] | ((args: string[]) => string)} DraftReplies */
/** @param {{ pages: unknown, refuseSecondPage?: boolean, refuseDetails?: boolean, refuseOlder?: boolean, details?: DetailReplies, drafts?: DraftReplies, issues?: Record<number, string>, repository?: { id: string, nameWithOwner: string } }} options */
function trackerFor({ pages, refuseSecondPage = false, refuseDetails = false, refuseOlder = false, details = {}, drafts = [], issues = {}, repository }) {
  const paged = onePageAtATime(boardReadExec({ board: pages }).exec);
  /** @type {{ gh: string[], calls: string[][] }} */
  const log = { gh: [], calls: [] };
  let refused = false;
  let detailsRefused = false;
  const rawGh = (args) => {
    log.calls.push(args);
    if (args[1] === 'rate_limit') {
      log.gh.push('probe');
      return JSON.stringify({ resources: { graphql: { limit: 5000, remaining: refuseSecondPage || refuseDetails || refuseOlder ? 0 : 4999, reset: RESET_SECONDS } } });
    }
    if (repository && args.slice(0, 5).join(' ') === 'repo view --json id,nameWithOwner,defaultBranchRef --' && args.length === 6) {
      return JSON.stringify({ ...repository, defaultBranchRef: { name: 'main' } });
    }
    if (args[0] === 'pr' && args[1] === 'list' && args.includes('--draft')) {
      log.gh.push('drafts');
      return typeof drafts === 'function' ? drafts(args) : JSON.stringify(drafts);
    }
    if (args[0] === 'issue' && args[1] === 'view') {
      log.gh.push('issue');
      if (JSON.stringify(args) !== JSON.stringify(['issue', 'view', args[2], '--repo', `${BOARD_OWNER}/${BOARD_REPOSITORY}`, '--json', 'state'])) {
        throw new Error(`unexpected issue read: ${JSON.stringify(args)}`);
      }
      const state = issues[Number(args[2])];
      if (state === undefined) throw new Error(`GraphQL: Could not resolve to an issue with the number of ${args[2]}.`);
      return JSON.stringify({ state });
    }
    if (args.some((arg) => arg.startsWith('before='))) {
      log.gh.push('older comments');
      throw new Error(refuseOlder ? 'API rate limit exceeded for user ID 12345' : 'HTTP 502: Bad Gateway');
    }
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (query.includes('fragment CardDetails')) {
      log.gh.push('details');
      if (refuseDetails && !detailsRefused) {
        detailsRefused = true;
        throw new Error('API rate limit exceeded for user ID 12345');
      }
      if (typeof details === 'function') return details(args);
      const cards = [...query.matchAll(/\bi(\d+): issue\(number:/g)].map(([, number]) => Number(number));
      return JSON.stringify({ data: { repository: Object.fromEntries(cards.map((number) => [`i${number}`, cardDetail(number, details[number] ?? [])])) } });
    }
    const kind = boardRequestKind(args);
    const later = args.some((arg) => arg.startsWith('endCursor='));
    log.gh.push(later ? `${kind} next` : kind);
    if (refuseSecondPage && kind === 'board' && later && !refused) {
      refused = true;
      throw new Error('API rate limit exceeded for user ID 12345');
    }
    return paged(args);
  };
  const options = { rawGh };
  return { options, log };
}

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
  assert.deepEqual(lines, ['#12 Card 12', '#4 Card 4', '#6 Card 6']);
  assert.deepEqual(log.gh.sort(), [...WALK].sort());

  const none = trackerFor({ pages: [leanBoardPage([issue(15, { status: 'Backlog' }), issue(9, { blockers: [{ number: 20, state: 'OPEN' }] })])] });
  const said = [];
  assert.equal(await listCards({ ...none.options, print: (line) => said.push(line) }), 0);
  assert.equal(said.length, 1);
  assert.match(said[0], /no startable/i);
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

// One project's coordinator tools over fakes: `spaces` is what herdr-app lists, the local space whose folder is
// `coordinatorFolder` (the root unless given) with a Coordinator tab of `coordinatorAddresses`. A `tab.new` adds a tab with either a
// shell or a help pane, and `hc run` attaches to the tab in its labels. The fake hc answers by subcommand: `ls` lists
// `terminals` (those carrying every `--label k=v` it is given, by the labels of their entry or else of their `details`
// record, as a real Herdr filters; a finished one only with `--all`, an entry with no state of its own by the state of its record), `get` answers `details` by address (a real `hc get
// --json` record, where its `pid`, `foreground.pid` and `argv` tell a running program from the shell Herdr substituted, or what `replies` holds by
// address; `ls` answers what `replies.ls` holds where it holds one), `run` answers `launch`, `kill` finishes the
// terminal it names, keeping its record and labels, and answers that record, and `rm` removes it.
// A test changes `terminals` and `details` between starts. `start` runs from coordinator terminal t0 unless its options say
// otherwise, with the injected clock, session id, host name `here`, transcript lookup, model and effort a coordinator
// wires; the repository holds the job branches `branches` and job worktrees `worktrees` (see gitFor), and the tracker answers
// the card comments `details` and the draft pull requests `drafts` and the origin's repository `repository` (see trackerFor),
// and the origin URL reads as `origin` (see gitFor). `unfinished` lists the unfinished jobs over the same tools.
// The transcript lookup answers what `{id}.jsonl` is in a Claude project folder: 'file' a regular file, 'link' a symbolic
// link, undefined none; by default there is none.
const JOB_PROMPT = (card) => `Run the resume skill for card #${card} as a Herdr job.`;
const CODEX_BIND_FIRST = 'First run exactly node scripts/coordinator.mjs bind-job from the integration root. Stop if it fails.';
const CODEX_DELIVERY_GUIDANCE = 'For delivery follow the Codex Herdr job route in .agents/skills/resume/references/herdr-job.md. Merge only with the pinned merge once the required checks pass; only the waits its merge route names wait for the owner.';
const CODEX_JOB_PROMPT = (card) => `${CODEX_BIND_FIRST} ${JOB_PROMPT(card)} ${CODEX_DELIVERY_GUIDANCE}`;
// `text` as a regular expression that matches it literally.
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {{ root?: string, coordinatorFolder?: string, spaces: any[], pages: unknown, refuseDetails?: boolean, refuseOlder?: boolean, details?: DetailReplies, drafts?: DraftReplies, issues?: Record<number, string>, branches?: number[], worktrees?: number[], origin?: string, repository?: { id: string, nameWithOwner: string }, tabNew?: { code: number, stdout: string, stderr: string }, onLaunch?: () => void }} options any because a typed space fails tsc at `spaces.find(...).tabs.push` (TS2532 Object is possibly undefined at 395) without a runtime or assertion change */
function jobFixture({ root = ROOT, coordinatorFolder = root, spaces, pages, refuseDetails, refuseOlder, details, drafts, issues, branches = [], worktrees = [], origin, repository, tabNew, onLaunch }) {
  const tracker = trackerFor({ pages, refuseDetails, refuseOlder, details, drafts, issues, repository });
  const fixture = { terminals: /** @type {{ address: string, state?: string, labels?: Record<string, string>, [field: string]: unknown }[]} */ ([]),
    details: /** @type {Record<string, any>} */ ({ t0: { ...liveRecord({ foregroundPid: 100 }), address: 't0', cwd: root } }), // any because a typed record fails tsc where tests read `details.t7.labels` (TS18048 at 680, 1045 and 1051 if optional) and the liveRecord and listing builders set `labels` on none or `status` to null (TS2322 at 1640 and 1776 if required)
    coordinatorAddresses: ['t0'], app: /** @type {string[][]} */ ([]), helpPanes: new Set(),
    paneCloses: /** @type {{ pane: string, listed: { id: string, tabs: { id: string, terminals?: unknown }[] }[] }[]} */ ([]),
    replies: /** @type {Record<string, { code: number, stdout: string, stderr: string }>} */ ({}),
    launch: { code: 0, stdout: JSON.stringify({ address: 't10' }), stderr: '' },
    calls: /** @type {string[][]} */ ([]), lines: /** @type {string[]} */ ([]), tracker };
  let lastListing = [];
  const herdrApp = async (args) => {
    fixture.app.push(args);
    if (args[0] === 'ls') {
      if (fixture.replies['app ls']) return fixture.replies['app ls'];
      const projected = spaces.map((project) => project.folder === coordinatorFolder && project.machine === null
        ? withCoordinator(project, fixture.coordinatorAddresses) : project);
      lastListing = structuredClone(projected);
      return { code: 0, stdout: JSON.stringify({ spaces: projected }), stderr: '' };
    }
    if (args[1] === 'tab.new') {
      if (tabNew) return tabNew;
      const { space, name, mod } = flagsOf(args);
      const tab = `tb-${name.replace(' ', '-')}`;
      const terminals = [];
      spaces.find(({ id }) => id === space).tabs.push({ id: tab, name, terminals });
      const pane = `p-${tab}`;
      if (mod === 'help') {
        fixture.helpPanes.add(pane);
        return { code: 0, stdout: JSON.stringify({ space, tab, pane }), stderr: '' };
      }
      const terminal = 't99';
      terminals.push({ terminal, pane });
      return { code: 0, stdout: JSON.stringify({ space, tab, terminal }), stderr: '' };
    }
    if (args[1] === 'pane.close') {
      const { pane } = args.length === 3 ? JSON.parse(args[2]) : flagsOf(args);
      fixture.paneCloses.push({ pane, listed: lastListing });
      if (!fixture.helpPanes.delete(pane)) return { code: 1, stdout: '', stderr: 'no help pane to close' };
    }
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const hc = async (args) => {
    fixture.calls.push(args);
    if (args[0] === 'ls') {
      if (fixture.replies.ls) return fixture.replies.ls;
      const wanted = args.flatMap((arg, i) => (args[i - 1] === '--label' ? [arg.split('=')] : []));
      const listed = fixture.terminals.filter(({ address, state = fixture.details[address]?.state, labels = fixture.details[address]?.labels }) =>
        (state === 'live' || args.includes('--all')) && wanted.every(([key, value]) => labels?.[key] === value));
      return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, machines: [], terminals: listed }), stderr: '' };
    }
    const record = fixture.details[args[1]];
    const missing = { code: 1, stdout: '', stderr: `no terminal ${args[1]}` };
    if (args[0] === 'get') {
      if (fixture.replies[args[1]]) return fixture.replies[args[1]];
      if (!record && /^watch-[0-9a-f]{26}$/.test(args[1])) {
        return { code: 3, stdout: '', stderr: JSON.stringify({ error: { kind: 'not_found', message: missing.stderr } }) };
      }
      return record ? { code: 0, stdout: JSON.stringify(record), stderr: '' } : missing;
    }
    if (args[0] === 'kill') {
      if (!record) return missing;
      delete record.foreground;
      Object.assign(record, { state: 'finished', reason: 'killed', signal: 1, finished_ms: 1795090122648 });
      Object.assign(fixture.terminals.find(({ address }) => address === args[1]) ?? {}, { state: 'finished' });
      return { code: 0, stdout: JSON.stringify(record), stderr: '' };
    }
    if (args[0] === 'rm') {
      if (!record) return missing;
      delete fixture.details[args[1]];
      fixture.terminals = fixture.terminals.filter(({ address }) => address !== args[1]);
      return { code: 0, stdout: '{}', stderr: '' };
    }
    if (args[0] === 'label') {
      if (!record) return missing;
      const [key, value] = args[2].split('=');
      record.labels = { ...record.labels, [key]: value };
      return { code: 0, stdout: JSON.stringify(record), stderr: '' };
    }
    if (args[0] === 'send') return fixture.replies[`send ${args[1]}`] ?? { code: 0, stdout: '{}', stderr: '' };
    if (args[0] === 'read') return fixture.replies[`read ${args[1]}`] ?? missing;
    if (args[0] === 'run' && fixture.launch.code === 0) {
      const label = (name) => args.find((arg, index) => args[index - 1] === '--label' && arg.startsWith(`${name}=`))?.slice(name.length + 1);
      const tab = spaces.find(({ id }) => id === label('herdr.space'))?.tabs.find(({ id }) => id === label('herdr.tab'));
      const { address } = JSON.parse(fixture.launch.stdout);
      if (tab && address) (tab.terminals ??= []).push({ terminal: address, pane: `p-${address}` });
      onLaunch?.();
    }
    return fixture.launch;
  };
  const git = gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [], { root, branches, worktrees, origin });
  // The options a coordinator wires beyond the tracker tools are typed loosely so the fake hands startJob what the command does.
  fixture.herdrApp = herdrApp;
  fixture.hc = hc;
  fixture.start = (card, options = {}) => startJob(/** @type {Parameters<typeof startJob>[0]} */ ({ root, login: 'owner', card, herdrApp, hc, parent: 't0', ...tracker.options, now: () => Date.parse(RUN_AT),
    newSessionId: () => SESSION, hostname: 'here', transcript: () => undefined, cap: () => 10, capLock: (work) => work(), git,
    ...options, print: (line) => fixture.lines.push(line) }));
  fixture.unfinished = (options = {}) => listUnfinished(/** @type {Parameters<typeof listUnfinished>[0]} */ ({ root, login: 'owner', herdrApp, hc, ...tracker.options, hostname: 'here', git,
    ...options, print: (line) => fixture.lines.push(line) }));
  fixture.forward = (options = {}) => startForwarder(/** @type {Parameters<typeof startForwarder>[0]} */ ({ root, herdrApp, hc, parent: 't0', ...options, print: (line) => fixture.lines.push(line) }));
  fixture.runs = () => fixture.calls.filter((args) => args[0] === 'run');
  // A live job terminal of card `card` as `hc ls --json` lists it (no labels, as a real Herdr lists) and `hc get --json` reads it
  // (with its labels), running `foreground`: 'bash' is the shell a kept terminal holds once its program is gone, any other name a
  // program started by the launch form `/usr/bin/env ...`, which keeps the terminal's pid.
  // Its `hc get` status is `status` (a real Herdr state: `working`, `blocked` at a question menu, `done`), or null where the session is still starting.
  // `labels` are further labels of its record, such as the `fabraik.stopped` kind. A test sets `replies['send <address>']` to make
  // `hc send` answer otherwise than exit 0, and `replies['read <address>']` to answer `hc read`, which fails otherwise;
  // `hc label <address> k=v` (or `k=`) sets that label on the record.
  fixture.addJob = (address, card, foreground, status = 'done', labels = {}) => {
    const name = `fabraik-job-${card}`;
    const pid = 1000 + Number(address.slice(1));
    fixture.terminals.push({ address, agent: 'claude', cwd: ROOT, name, parent: 't0', state: 'live', turn: 1 });
    fixture.details[address] = { address, name, state: 'live', keep: true, pid, argv: foreground === 'bash' ? ['/usr/bin/bash'] : ['/usr/bin/env', 'claude'],
      foreground: { name: foreground, pid }, status: status === null ? null : { app: 'claude-code', state: status },
      labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1', 'fabraik.card': String(card), ...labels } };
  };
  return fixture;
}

const READY_BOARD = () => [leanBoardPage([issue(5), issue(6), issue(7), issue(9, { blockers: [{ number: 20, state: 'OPEN' }] })])];

// The exact `hc run` of card `card`'s job session in the tab `tab` of space spproject1, from the coordinator t0, started from
// the real repository `root` under its local main.
const jobRunArgs = (name, card, tab, root) => {
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  return ['run', '--bg', '--keep', '--parent', 't0', '--outlive-parent', '--name', name, '--cwd', root,
    '--label', 'herdr.space=spproject1', '--label', `herdr.tab=${tab}`, '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1',
    '--label', `fabraik.card=${card}`, '--label', `fabraik.session=${SESSION}`, '--label', `fabraik.workflow=${main}`, '--label', 'fabraik.model=sonnet', '--label', 'fabraik.effort=high', '--label', `fabraik.runstart=${RUN_AT}`,
    '--json', '--', '/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`, `PRE_APPROVED_RUN_CARD=${card}`, 'FABRAIK_COORDINATED_JOB=1', pinMark(root, main),
    'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--session-id', SESSION, '--', JOB_PROMPT(card)];
};
// A clone of workflowRepository's repository in a folder named `name`, fabraik unless given, so its jobs carry ROOT's job
// names; the clone's path. With `marker`, the repository first commits it as its capability marker.
/** @param {import('node:test').TestContext} t @param {string} [name] @param {string | null} [marker] */
function fabraikRepository(t, name = 'fabraik', marker = null) {
  const source = workflowRepository(t);
  if (marker !== null) {
    writeFileSync(join(source, WORKFLOW_CAPABILITIES), marker);
    pinGit(source, 'add', WORKFLOW_CAPABILITIES);
    pinGit(source, 'commit', '-m', 'Workflow capabilities');
    pinGit(source, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  pinGit(source, 'clone', '--quiet', source, name);
  return join(source, name);
}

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
const worktreeOf = (card) => `${ROOT}/.claude/worktrees/job-${card}`;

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
  // A Ready card as the lead's candidate rule judges it: card 6 is still a proposal, card 7 is assigned and card 8 is an
  // epic parent, so only card 5 is a candidate.
  const card = (number, title, content = {}) =>
    leanNode({ id: `PVTI_${number}`, title, status: 'Ready', content: { __typename: 'Issue', number, title, blockers: [], ...content } });
  const board = () => [leanBoardPage([card(5, 'Card 5'), card(6, 'Proposed: Card 6'), card(7, 'Card 7', { assignees: ['owner'] }),
    card(8, 'Card 8', { ...(KIND_TYPES ? { issueType: { name: KIND_TYPES.epic } } : { labels: [KIND_LABELS.epic] }), subIssuesSummary: { total: 2, completed: 0 } })])];
  const listed = trackerFor({ pages: board() });
  const lines = [];
  assert.equal(await listCards({ ...listed.options, print: (line) => lines.push(line) }), 0);
  assert.deepEqual(lines, ['#5 Card 5']);

  for (const number of [6, 7, 8]) {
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
// takes the options for the coordinator start and `edit(job)` to reshape the job before it; `bind` rewrites the binding's card.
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
  const bind = (card) => {
    const bindingKey = createHash('sha256').update(other + '\0t21').digest('hex');
    writeFileSync(join(bindDir, 'bind-' + bindingKey + '.json'), JSON.stringify({
      version: 1, root: other, repositoryId: 'R_palette', card, runStart,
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
  const { id, folder, ask, at, created, root, start } = codexQuestionFixture(t);

  writeFileSync(join(folder, 'ask.json'), JSON.stringify(ask));
  const available = await start();
  assert.equal(available.code, 0, 'the other project has an active unanswered question: ' + available.said);
  assert.equal(available.runs.length, 1);

  for (const [why, fields] of Object.entries({
    invalid: { questions: [] },
    expired: { deadline: at - 1 },
    repository: { repository: root },
    generation: { terminalCreatedMs: created + 1 },
    answered: {},
  })) {
    writeFileSync(join(folder, 'ask.json'), JSON.stringify({ ...ask, ...fields }));
    if (why === 'answered') writeFileSync(join(folder, 'answer.json'), JSON.stringify({
      format: 1, askId: id, by: 'panel', answers: { palette: { choices: ['Blue'] } },
    }));
    const occupied = await start();
    assert.equal(occupied.code, 1, why);
    assert.deepEqual(occupied.runs, [], why);
    assert.match(occupied.said, /1 of 1 running places are taken \(cards 21\)/, why);
  }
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
  assert.deepEqual(changes(room), [['label', 't11', 'fabraik.stopped='], ['send', 't11', 'Carry on with card #11.']]);
  assert.equal(room.details.t11.labels['fabraik.stopped'], '');
  assert.deepEqual(room.app.filter((args) => args[1] === 'tab.new'), [], 'no tab opens');

  // A stopped terminal with no job labels, found by its folder in the card's worktree, is continued in place, and no session starts beside it.
  const unlabelled = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage([issue(11, { status: 'In progress' })])],
    branches: [11], worktrees: [11] });
  unlabelled.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'overload' });
  Object.assign(unlabelled.terminals[0], { cwd: worktreeOf(11) });
  unlabelled.details.t11.labels = { 'fabraik.stopped': 'overload' };
  assert.equal(await unlabelled.start(11, { cap: () => 1 }), 0, unlabelled.lines.join('\n'));
  assert.deepEqual(changes(unlabelled), [['label', 't11', 'fabraik.stopped='], ['send', 't11', 'Carry on with card #11.']]);
  assert.deepEqual(unlabelled.app.filter((args) => args[1] === 'tab.new'), [], 'no tab opens');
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

// Adds a kept terminal to a job fixture.
function addKept(job, address, card, state, labels) {
  const { entry, record } = keptTerminal(address, card, state, labels);
  job.terminals.push(entry);
  job.details[address] = record;
}

// Makes the fixture's `hc run` launch the replacement `address`, live and running Claude, which `hc get` reads with `labels`.
function launchesReplacement(job, address, labels) {
  job.launch = { code: 0, stdout: JSON.stringify({ address, agent: 'claude', cwd: ROOT, name: 'fabraik-job-5', parent: 't0', state: 'live', turn: 0 }), stderr: '' };
  job.details[address] = { address, argv: ['/usr/bin/env'], cwd: ROOT, exit_code: null, finished_ms: null, foreground: { name: 'claude' }, keep: true, labels,
    name: 'fabraik-job-5', parent: 't0', state: 'live', status: null };
}

// The exact `hc run` that resumes card `card`'s kept session in its tab `tab`, under the recorded session and run start, from
// the real repository `root` under the workflow version `commit`.
const resumeRunArgs = (card, tab, root, commit) => ['run', '--bg', '--keep', '--parent', 't0', '--outlive-parent', '--name', `fabraik-job-${card}`, '--cwd', root,
  '--label', 'herdr.space=spproject1', '--label', `herdr.tab=${tab}`, '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1',
  '--label', `fabraik.card=${card}`, '--label', `fabraik.session=${KEPT_SESSION}`, '--label', `fabraik.workflow=${commit}`, '--label', 'fabraik.model=sonnet', '--label', 'fabraik.effort=high', '--label', `fabraik.runstart=${KEPT_RUN}`,
  '--json', '--', '/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, `PRE_APPROVED_RUN_CARD=${card}`, 'FABRAIK_COORDINATED_JOB=1', pinMark(root, commit),
  'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(card)];

// The line a start prints when card `card`'s session `id` cannot be resumed, its record at `address`; the cause is free.
const unresumable = (card, id, address) =>
  new RegExp(`^Card ${card}'s session ${escaped(id)} could not be resumed: (.+); nothing was started\\. hc rm ${escaped(address)} lets start begin card ${card} as a new session\\.$`);

// Card 5's job with its tab open and its branch job/5; the options give it the recorded transcript `kind`.
const resumeFixture = (root = ROOT) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob5', 'job 5']], null, root)], pages: READY_BOARD(), branches: [5] });
const resumeOptions = (kind) => ({ transcript: (id) => (id === KEPT_SESSION ? kind : undefined) });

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

// A real repository standing for the root checkout a coordinator starts jobs from, so version selection, the snapshot
// store and drift run on git itself. It holds the shared contracts drift compares, and its main and origin/main start at
// one commit; git, never the coordinator, says which commit each ref names.
// The root write: the fast-forward that runs without hooks or automatic housekeeping and never overwrites an ignored file.
const isFastForward = (args) => isDeepStrictEqual(args.slice(0, 7),
  ['-c', 'core.hooksPath=', '-c', 'gc.auto=0', 'merge', '--ff-only', '--no-overwrite-ignore']);

function workflowRepository(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-pin-')));
  t.after(() => {
    writable(root);
    rmSync(root, { recursive: true, force: true });
  });
  commitWorkflow(root);
  return root;
}
// Makes `root` a repository whose one commit M1, on main and origin/main, holds the three shared contracts and notes.txt.
function commitWorkflow(root) {
  pinGit(root, 'init', '-b', 'main');
  for (const [path, text] of [['.claude/settings.json', '{"hooks":{}}\n'], ['scripts/lib/workflow-pin.mjs', '// pin\n'], [LANE_CONTRACT, '// lane\n'], ['notes.txt', 'M1\n']]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  pinGit(root, 'add', '.');
  pinGit(root, 'commit', '-m', 'M1');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(root, 'rev-parse', 'HEAD');
}
// Commits a change to a file no shared contract names and moves origin/main with main; the new commit.
function advanceMain(root, text) {
  writeFileSync(join(root, 'notes.txt'), `${text}\n`);
  pinGit(root, 'commit', '-am', text);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(root, 'rev-parse', 'refs/heads/main');
}
// The argv Herdr retains for a Claude job of card 5 launched with the extra launch marks `marks`.
const retainedArgv = (marks) => ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...marks,
  'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(5)];
const workflowLabels = (commit) => ({ ...keptLabels(5), 'fabraik.workflow': commit, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' });
// Adds card 5's finished kept terminal `address`, whose Claude exited, with its retained `argv` and `labels`.
function addRetained(job, address, argv, labels) {
  addKept(job, address, 5, 'finished', labels);
  job.details[address].argv = argv;
}
// The workflow root marks between /usr/bin/env and claude, and the fabraik.workflow labels, of one `hc run`.
function launchedPin(run) {
  const command = run.slice(run.indexOf('--json') + 2);
  return { marks: command.slice(0, command.indexOf('claude')).filter((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT=')),
    labels: run.filter((word, i) => run[i - 1] === '--label' && word.startsWith('fabraik.workflow=')) };
}
const launchedUnder = (root, commit) => ({ marks: [pinMark(root, commit)], labels: [`fabraik.workflow=${commit}`] });
// Card 5's job over the real repository `root`, its tab open and its branch job/5; `onLaunch` runs at its `hc run`.
const pinnedFixture = (root, onLaunch) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob5', 'job 5']], null, root)],
  pages: READY_BOARD(), branches: [5], onLaunch });
const endsLaunchesOrRemoves = (job) => job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind));
// Everything a start told the coordinator or the job: its printed lines, the launched prompts and any text sent.
const toldOf = (job) => [...job.lines, ...job.runs().map((run) => run.at(-1)),
  ...job.calls.filter(([kind]) => kind === 'send').map((args) => args.slice(2).join(' '))].join('\n');

const ROOT_ADVANCED = /\b(?:advanced|fast-forwarded)\b/i;
function assertRootFollowReport(line, reason) {
  assert.match(line, /^[^\r\n]+\r?\n?$/);
  assert.match(line, reason);
}

test('coordinator keeps the root while a project job runs and catches up when idle', async (t) => {
  const root = workflowRepository(t);
  pinGit(root, 'config', 'core.autocrlf', 'false');
  const notes = join(root, 'notes.txt');
  const workflowPin = join(root, 'scripts', 'lib', 'workflow-pin.mjs');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const fetchedNotes = readFileSync(notes);
  pinGit(root, 'reset', '--hard', localOid);
  const otherRoot = dirname(root);
  const job = jobFixture({ root, spaces: [
    space('spproject1', basename(root), [], null, root),
    space('spother', 'Other project', [], null, otherRoot),
  ], pages: [] });
  const posix = process.platform !== 'win32';
  const pidFor = (address) => 1000 + 2 * Number(address.slice(1));
  const nativeRoots = new Map();
  const holderPid = 80;
  const callerPid = 101;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  if (posix) {
    job.details.t1 = { ...job.details.t0, address: 't1', pid: pidFor('t1'), created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  }
  /** @param {string} address @param {string} cwd @param {string[]} [terminalArgv] @param {string} [executable] */
  const setNative = (address, cwd, terminalArgv, executable) => {
    const pid = pidFor(address);
    const foregroundPid = terminalArgv ? pid : pid + 1;
    nativeRoots.set(pid, { address, cwd, foregroundPid, terminalArgv, executable });
  };
  if (posix) setNative('t1', root, ['/bin/bash', '-i'], '/bin/bash');
  const processes = () => [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: callerPid, parent: pidFor('t1'), group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    ...[...nativeRoots].flatMap(([pid, { foregroundPid }]) => {
      const terminal = { pid, parent: holderPid, group: pid, fg: foregroundPid, tty: `pts/${pid}`,
        session: pid, device: 34816 + pid, tick: 200, time: '10:00:00' };
      return foregroundPid === pid ? [terminal] : [terminal, { ...terminal, pid: foregroundPid, parent: pid,
        group: foregroundPid, tick: 300, time: '10:00:01' }];
    }),
  ];
  const manualProcessOps = {
    socket, callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const fields = 'pid= ppid= pgid= tpgid= tty= lstart=';
      const global = argv.join(' ') === '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o lstart=';
      const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === fields;
      if (!global && !scoped) throw new Error('unexpected native process arguments');
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const stdout = processes().filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      return { status: 0, stdout, stderr: '' };
    },
    openProcess(pid) {
      if (!processes().some((entry) => entry.pid === pid)) throw new Error('unexpected native process');
      return {
        readFile(field) {
          const row = processes().find((entry) => entry.pid === pid);
          if (!row) throw new Error('native identity disappeared');
          if (field === 'stat') {
            const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(13).fill(0), row.tick];
            return Buffer.from(`${pid} (command) ${stat.join(' ')}\n`);
          }
          const terminal = nativeRoots.get(pid);
          if (field === 'environ' && terminal) return Buffer.from(`HC_TERMINAL_ID=${terminal.address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          if (field === 'cmdline' && terminal?.terminalArgv) return Buffer.from(`${terminal.terminalArgv.join('\0')}\0`);
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const terminal = [...nativeRoots.values()].find(({ foregroundPid }) => foregroundPid === pid);
          if (field === 'cwd' && terminal) return terminal.cwd;
          if (field === 'exe' && terminal?.executable) return terminal.executable;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const accountHome = win32.normalize(otherRoot);
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const windowsProcessOps = {
    accountHome: () => accountHome,
    resolveWindowsPath(path, kind) {
      if (kind === 'directory') return win32.normalize(realpathSync.native(path));
      assert.equal(win32.normalize(path), interpreter);
      return interpreter;
    },
    /** @param {string} tool @param {string[]} argv @param {string} [input] */
    run(tool, argv, input) {
      assert.equal(tool, interpreter);
      assert.deepEqual(argv.slice(0, 4), ['-I', '-B', '-S', '-c']);
      assert.equal(argv.length, 5);
      assert.ok(argv[4].trim());
      assert.ok(typeof input === 'string');
      const { holders, terminals } = JSON.parse(input);
      assert.deepEqual(holders, [holderPid]);
      const before = [];
      const roots = [];
      const directories = [];
      for (const { address, pid } of terminals) {
        const nativeRoot = nativeRoots.get(pid);
        assert.ok(nativeRoot?.address === address, 'unexpected native terminal root');
        const image = nativeRoot.executable ? win32.basename(nativeRoot.executable) : 'node.exe';
        const idle = image === 'powershell.exe';
        before.push({ rootPid: pid, pid, ppid: holderPid, birth: 200, image });
        roots.push({ pid, creatorPid: holderPid, creatorBirth: 100, verified: true, idle });
        if (!idle) directories.push({ pid, path: win32.normalize(nativeRoot.cwd) });
      }
      return { status: 0, stdout: JSON.stringify({ before, after: before, roots, directories, launches: [] }), stderr: '' };
    },
  };
  const hc = async (args) => args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args);
  const addLive = (address, cwd, labels = {}, state = 'working') => {
    job.terminals.push({ address, cwd, state: 'live' });
    const pid = pidFor(address);
    const record = liveRecord({ status: { state }, pid, foregroundPid: pid + 1 });
    const detail = { ...record, address, cwd, ...(posix ? { created_ms: created } : {}), foreground: { ...record.foreground, cwd }, labels };
    job.details[address] = detail;
    return detail;
  };
  const remove = (address) => {
    nativeRoots.delete(pidFor(address));
    job.terminals = job.terminals.filter((terminal) => terminal.address !== address);
    delete job.details[address];
  };
  const active = /\b(?:running|live|active|blocked)\b.*\b(?:job|terminal|holder)\b|\b(?:job|terminal|holder|worktree)\b.*\b(?:running|live|active|blocked|in use)\b/i;
  /** @param {number} code @param {RegExp} reason @param {{ target?: string, recordedLocalOid?: string, beforeLock?: () => void }} [options] */
  const expect = async (code, reason, { target = fetchedOid, recordedLocalOid, beforeLock = () => {} } = {}) => {
    const mainBefore = pinGit(root, 'rev-parse', 'refs/heads/main');
    const fetchedBefore = pinGit(root, 'rev-parse', 'refs/remotes/origin/main');
    const statusBefore = pinGit(root, 'status', '--porcelain');
    const notesBefore = readFileSync(notes);
    const pinBefore = readFileSync(workflowPin);
    const lines = [];
    const mergeLockStates = [];
    let locked = false;
    const capLock = async (work) => {
      beforeLock();
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) mergeLockStates.push(locked);
      return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    };
    const result = await followMain({
      root, herdrApp: job.herdrApp, hc, parent: posix ? 't1' : 't0', capLock, git, print: (line) => lines.push(line),
      platform: posix ? 'linux' : process.platform, localOid: recordedLocalOid ?? mainBefore, fetchedOid: target,
      manualProcessOps: posix ? manualProcessOps : windowsProcessOps,
    });
    assert.equal(result, code, lines.join('\n'));
    assert.equal(lines.length, 1);
    assertRootFollowReport(lines[0], reason);
    assert.deepEqual(mergeLockStates, code === 0 ? [true] : [], 'merge only on advance and while the cap lock is held');
    assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), code === 0 ? target : mainBefore);
    assert.equal(pinGit(root, 'rev-parse', 'refs/remotes/origin/main'), fetchedBefore);
    assert.equal(pinGit(root, 'status', '--porcelain'), code === 0 ? '' : statusBefore);
    assert.deepEqual(readFileSync(notes), code === 0 ? fetchedNotes : notesBefore);
    assert.deepEqual(readFileSync(workflowPin), pinBefore);
  };

  addLive('t6', otherRoot, { ...keptLabels(6), 'fabraik.space': 'spother', 'herdr.space': 'spother' });
  setNative('t6', otherRoot);
  // A plain running pre-pin job: a workflow label without a root mark would be an unreadable claim instead.
  addLive('t5', root, keptLabels(5), 'blocked');
  await expect(7, active);
  remove('t5');
  await expect(0, ROOT_ADVANCED);
  await expect(7, /\b(?:stale|moved|changed)\b|no longer match/i, { recordedLocalOid: localOid });
  pinGit(root, 'reset', '--hard', localOid);

  job.replies.ls = { code: 0, stdout: '{"terminals":null}', stderr: '' };
  await expect(1, /\bunavailable\b|\bunreadable\b|\b(?:could not|cannot) (?:read|list)\b/i);
  delete job.replies.ls;

  const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-follow-job-')));
  t.after(() => rmSync(worktree, { recursive: true, force: true }));
  pinGit(root, 'worktree', 'add', '-b', 'job/9', worktree);
  const jobFolder = join(worktree, 'scripts');
  addLive('t9', jobFolder);
  setNative('t9', jobFolder);
  await expect(7, active);
  remove('t9');
  // A holder appears at lock entry, after any unlocked observation would have seen an idle project.
  await expect(7, active, {
    beforeLock: () => {
      addLive('t7', jobFolder);
      setNative('t7', jobFolder);
    },
  });
  remove('t7');

  const restoreAfter = (child, address) => {
    child.after(() => {
      remove(address);
      pinGit(root, 'reset', '--hard', localOid);
    });
  };
  await t.test('a foreground holder entering the worktree under the lock holds main', async (child) => {
    restoreAfter(child, 't7');
    await expect(7, active, {
      beforeLock: () => {
        const holder = addLive('t7', otherRoot);
        holder.foreground.cwd = jobFolder;
        setNative('t7', jobFolder);
      },
    });
  });

  await t.test('a worktree command with the terminal PID holds main but an idle shell allows catch-up', async (child) => {
    restoreAfter(child, 't8');
    const holder = addLive('t8', jobFolder);
    const command = [process.execPath, 'task.mjs'];
    setNative('t8', jobFolder, command, process.execPath);
    Object.assign(holder, {
      argv: command, status: null,
      foreground: { name: basename(process.execPath), pid: holder.pid, cwd: jobFolder, argv: command },
    });
    try {
      await expect(7, active);
    } finally {
      // A failed hold can advance main, so the idle shell still needs the original tip.
      pinGit(root, 'reset', '--hard', localOid);
      const shell = posix ? ['/bin/bash', '-i'] : ['powershell.exe', '-NoExit'];
      setNative('t8', jobFolder, shell, shell[0]);
      Object.assign(holder, {
        argv: shell,
        foreground: { ...holder.foreground, name: basename(shell[0]), argv: shell },
      });
      await expect(0, ROOT_ADVANCED);
    }
  });

  // The Coordinator's own record with only its program changed: its address, process and creation fields stay the fixture's.
  const coordinatorAddress = posix ? 't1' : 't0';
  const asCoordinator = (child, foreground, status) => {
    const original = job.details[coordinatorAddress];
    child.after(() => {
      job.details[coordinatorAddress] = original;
      pinGit(root, 'reset', '--hard', localOid);
    });
    job.details[coordinatorAddress] = { ...original, argv: ['/usr/bin/env', foreground], foreground: { ...original.foreground, name: foreground }, status };
  };
  await t.test('1211 an idle root advances beside an Antigravity Coordinator', async (child) => {
    asCoordinator(child, 'agy', { app: 'antigravity', state: 'idle' });
    await expect(0, ROOT_ADVANCED);
  });
  await t.test('1211 a running Coordinator terminal of an unrecognised program changes nothing', async (child) => {
    asCoordinator(child, 'python', { state: 'idle' });
    await expect(1, /^Root update unavailable: the sole Coordinator could not be verified for this terminal\.$/);
  });

  writeFileSync(notes, 'local changes\n');
  await expect(7, /\b(?:dirty|uncommitted)\b|local changes|not clean/i);
  pinGit(root, 'commit', '-am', 'Local changes');
  await expect(7, /\bdiverg(?:e[ds]?|ent|ence)\b|not (?:an? )?ancestor/i);
  pinGit(root, 'reset', '--hard', localOid);

  pinGit(root, 'update-ref', 'refs/remotes/origin/main', localOid);
  await expect(7, /\b(?:stale|moved|changed)\b|no longer match/i);

  writeFileSync(workflowPin, '// changed pin contract\n');
  pinGit(root, 'commit', '-am', 'Change the pin contract');
  const pinTarget = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', pinTarget);
  pinGit(root, 'reset', '--hard', localOid);
  const retained = keptTerminal('t5', 5, 'finished', workflowLabels(localOid));
  job.terminals.push({ ...retained.entry, cwd: root });
  job.details.t5 = { ...retained.record, pid: pidFor('t5'), cwd: root, argv: retainedArgv([pinMark(root, localOid)]) };
  await expect(7, /\b(?:retained|kept|finished)\b.*\b(?:job|terminal|record)\b|\b(?:job|terminal|record)\b.*\b(?:retained|kept|finished)\b/i,
    { target: pinTarget });
});

// new behaviour: manual worktree activity is decided by the native foreground observed at the write.
test('coordinator holds main for an uncached POSIX worktree command', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-manual-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  writeFileSync(join(scratch, 'note'), '');
  symlinkSync(join(worktree, 'gone'), join(scratch, 'dangling'));
  symlinkSync(worktree, join(scratch, 'worktree-link'));
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const shellLink = `/proc/${shellPid}/cwd`;
  const commandLink = `/proc/${commandPid}/cwd`;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];
  const shellImage = ['-ww', '-p', String(shellPid), '-o', 'pid=', '-o', 'ucomm='];
  const shellArgs = ['-ww', '-p', String(shellPid), '-o', 'pid=', '-o', 'args='];
  const sentinel = 'token=fixture-private-manual-probe-123';
  const unavailable = /^Root update unavailable: .+/;
  const stageRefusal = (stage, detail) => new RegExp(`^Root update unavailable: terminal worktree activity could not be verified \\(stage: ${stage}${
    detail ? `; terminal: ${detail.terminal}; pid: ${detail.pid}; errno: ${detail.errno}` : ''}\\)\\.$`);
  const sampleComparison = stageRefusal('sample comparison');
  const processTable = stageRefusal('process table');
  const attributed = (pid, errno = 'none') => ({ terminal: 't9', pid, errno });
  const terminalMarkers = stageRefusal('terminal markers', attributed(4100));
  const identityRefusals = [stageRefusal('process identity', attributed(4100)), stageRefusal('process identity', attributed(4102)),
    stageRefusal('process identity', { terminal: 'none', pid: 80, errno: 'none' })];
  const [identityReplaced, identityZombie, identityHolder] = identityRefusals;
  const nondumpableRefusal = stageRefusal('working directories', attributed(4103, 'EACCES'));
  const workingDirectories = stageRefusal('working directories');
  // Card #331 scope item 2: the job terminal the inventory cannot read is named with its cause.
  const jobInventory = /^Root update unavailable: terminal worktree activity could not be verified \(stage: job inventory; terminal: t10; cause: record unreadable\)\.$/;
  const herdrServerList = stageRefusal('Herdr server list');
  const shellDetection = stageRefusal('shell detection', attributed(4100));
  const holder = /\bterminal t9\b/i;
  const cases = [
    { name: 'stable foreground changes from outside to the worktree', code: 1, reason: sampleComparison, cwdChanges: true },
    { name: 'same process runs a command after its first idle sample', code: 1, reason: sampleComparison, idleChanges: true },
    { name: 'active executable carries a shell-shaped title', code: 7, reason: holder, falseShell: true },
    { name: 'local terminal PID has a different native holder', code: 1, reason: processTable, wrongHolder: true, noPrivate: true },
    { name: 'Coordinator-only inventory omits a native holder terminal', code: 1, reason: processTable, coordinatorOnly: true, noPrivate: true },
    { name: 'holder child carries the wrong terminal marker', code: 1, reason: terminalMarkers, wrongMarker: true },
    { name: 'Linux process identity changes between census and descriptor reads', code: 1, reason: identityReplaced, linuxReplaced: true, noPrivate: true },
    { name: 'verified idle shell has an unreadable directory', code: 0, reason: ROOT_ADVANCED, idle: true, missingCwd: true },
    { name: 'active command has an unreadable directory', code: 1, reason: stageRefusal('working directories', attributed(4101)), missingCwd: true },
    { name: 'active command has a non-dumpable child', code: 1, reason: nondumpableRefusal, outside: true, nondumpableChild: true },
    { name: 'Darwin verifies a live foreground with a shell title and a different image', code: 7, reason: /^Root update held: .+/, darwin: true, falseShell: true },
    { name: 'Darwin holder has an unlisted native terminal', code: 1, reason: processTable, darwin: true, extraRoot: true, noPrivate: true },
    { name: 'Darwin private read would target a changed native process', code: 1, reason: workingDirectories, darwin: true, falseShell: true, darwinReplaced: true },
    { name: 'Darwin second inventory reveals a pending newly registered root', code: 1, reason: jobInventory, darwin: true, pendingRoot: true, noPrivate: true },
    { name: 'Darwin caller belongs outside the excluded Coordinator ancestry', code: 1, reason: processTable, darwin: true, wrongCaller: true, noPrivate: true },
    { name: 'early project inventory failure stays private', code: 1, reason: unavailable, earlyFailure: 'app' },
    { name: 'early terminal list failure stays private', code: 1, reason: unavailable, earlyFailure: 'ls' },
    { name: 'early terminal detail failure stays private', code: 1, reason: unavailable, earlyFailure: 'get' },
    { name: 'cached outside while a command enters the worktree', code: 7, reason: holder },
    { name: 'terminal and worktree appear at ancestry completion', code: 7, reason: holder, newCandidate: true },
    { name: 'cached inside after the command ends', code: 0, reason: ROOT_ADVANCED, idle: true },
    { name: 'idle shell executable unreadable', code: 1, reason: shellDetection, idle: true, unreadableShellExe: true },
    { name: 'ANTI-REGRESSION: an interactive shell with an empty command name names its terminal, PID, stage and errno', code: 1, reason: shellDetection, idle: true, emptyShellName: true },
    { name: 'live command stays outside', code: 0, reason: ROOT_ADVANCED, outside: true },
    { name: 'outside command changes birth identity', code: 1, reason: stageRefusal('process recheck', attributed(4100)), outside: true, changedBirth: true },
    { name: 'native observer fails', code: 1, reason: processTable, probeFails: true },
    { name: 'Herdr server list unreadable', code: 1, reason: herdrServerList, unreadableHolders: true },
    { name: 'registered worktree folder missing', code: 1, reason: workingDirectories, missingWorktree: true },
    { name: 'foreground member exits between samples', code: 1, reason: stageRefusal('process recheck', attributed(4102)), outside: true, zombie: { before: 'S', state: 'Z', threads: 1 } },
    { name: 'stable one-thread zombie beside a live outside command', code: 0, reason: ROOT_ADVANCED, outside: true, zombie: { state: 'Z', threads: 1 }, zombieCwdUnread: true },
    { name: 'stable zombie beside a live command in the worktree', code: 7, reason: holder, zombie: { state: 'Z', threads: 1 } },
    { name: 'idle shell with a zombie in its own foreground group', code: 0, reason: ROOT_ADVANCED, idle: true, zombie: { state: 'Z', threads: 1 }, zombieCwdUnread: true },
    { name: 'foreground group of only exited zombies', code: 1, reason: identityReplaced, outside: true, zombie: { state: 'Z', threads: 1, only: true } },
    { name: 'zombie with surviving threads', code: 1, reason: identityZombie, outside: true, zombie: { state: 'Z', threads: 2 } },
    // existing behaviour: a Herdr server or terminal leader that exited keeps refusing the write.
    { name: 'exited Herdr server stays unavailable', code: 1, reason: identityHolder, outside: true, exited: 'holder' },
    { name: 'exited terminal leader stays unavailable', code: 1, reason: identityReplaced, outside: true, exited: 'leader' },
    // existing behaviour: a launch folder that fails to resolve for a reason other than being missing keeps refusing the write.
    { name: 'launch folder resolves through a file', code: 1, reason: workingDirectories, outside: true, launch: join(scratch, 'note', 'job') },
    // new behaviour: a deleted launch folder is judged by its nearest existing ancestor.
    { name: 'deleted launch folder outside every worktree', code: 0, reason: ROOT_ADVANCED, outside: true, launch: join(scratch, 'removed-job', 'src') },
    { name: 'deleted launch folder inside the worktree', code: 7, reason: holder, outside: true, launch: join(worktree, 'removed', 'src') },
    { name: 'deleted launch folder through a link into the worktree', code: 7, reason: holder, outside: true, launch: join(scratch, 'worktree-link', 'removed', 'src') },
    { name: 'launch folder is a dangling link',code: 1, reason: workingDirectories, outside: true, launch: join(scratch, 'dangling', 'src') },
  ];
  const zombiePid = 4102;
  const nondumpablePid = 4103;
  const rootState = () => ({
    local: pinGit(root, 'rev-parse', 'refs/heads/main'),
    fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    status: pinGit(root, 'status', '--porcelain'),
  });
  const snapshots = [];
  for (const scenario of cases) {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const noReply = { code: 1, stdout: '', stderr: sentinel };
    job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
    if (scenario.earlyFailure === 'app') job.replies['app ls'] = noReply;
    if (scenario.earlyFailure === 'get') job.replies.t1 = noReply;
    if (scenario.earlyFailure === 'ls') job.replies.ls = noReply;

    const addCandidate = () => {
      pinGit(root, 'worktree', 'add', worktree, 'job/9');
      if (scenario.coordinatorOnly) return;
      job.terminals.push({ address, cwd: scenario.launch ?? scratch, state: 'live' });
      const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
      const foreground = scenario.idle
        ? { name: basename(process.execPath), pid: commandPid, cwd: worktree, argv: [process.execPath, 'task.mjs'] }
        : { ...detail.foreground, cwd: scratch, argv: shell };
      job.details[address] = { ...detail, address, created_ms: created, cwd: scenario.launch ?? scratch, foreground, labels: {} };
    };
    if (!scenario.newCandidate) addCandidate();
    if (scenario.missingWorktree) rmSync(worktree, { recursive: true });

    let locked = false;
    let metadataReads = 0;
    let cwdReads = 0;
    let zombieStatReads = 0;
    let argumentReads = 0;
    let darwinImageRead = false;
    const selfForeground = scenario.idle || scenario.idleChanges || scenario.falseShell;
    const events = [];
    const record = (kind) => events.push({ kind, locked });
    const capLock = async (work) => {
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) record('merge');
      const stdout = execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
      if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
        record('ancestry');
        if (scenario.newCandidate) addCandidate();
      }
      if (args[0] === 'worktree' && args[1] === 'list' && stdout.includes('refs/heads/job/9')) record('registered worktree');
      return stdout;
    };
    const hc = async (args) => {
      if (args.join(' ') === 'server status --json') {
        record('holder census');
        const holders = scenario.unreadableHolders
          ? [{ pid: holderPid, instance: 'fixture-holder' }, { pid: holderPid + 1, instance: 'fixture-holder' }]
          : [{ pid: holderPid, instance: 'fixture-holder', current: true }];
        return { code: 0, stdout: JSON.stringify({ holders }), stderr: '' };
      }
      if (scenario.pendingRoot && args[0] === 'ls' && !args.includes('--label') && metadataReads > 0 && !job.details.t10) {
        record('pending root appears');
        job.terminals.push({ address: 't10', cwd: worktree, state: 'live' });
        job.details.t10 = { ...job.details[address], address: 't10', pid: null, cwd: worktree };
      }
      const reply = await job.hc(args);
      if (args[0] === 'ls' && reply.code === 0 && JSON.parse(reply.stdout).terminals.some((terminal) => terminal.address === address)) record('candidate census');
      if (args[0] === 'get' && args[1] === address) record('candidate detail');
      return reply;
    };
    const zombieState = () => (scenario.zombie?.before && zombieStatReads <= 1 ? scenario.zombie.before : scenario.zombie?.state);
    const processes = () => {
      const terminal = scenario.darwin ? 'ttys007' : 'pts/7';
      const coordinatorTerminal = scenario.darwin ? 'ttys005' : 'pts/5';
      const shellParent = scenario.wrongHolder ? 1 : holderPid;
      const shellGroup = selfForeground ? shellPid : commandPid;
      const changedBirth = (scenario.changedBirth && metadataReads > 1) || (scenario.darwinReplaced && darwinImageRead);
      const rows = [
        { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59',
          ...(scenario.exited === 'holder' && { state: 'Z', threads: 1 }) },
        { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: coordinatorTerminal,
          session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
        { pid: callerPid, parent: scenario.wrongCaller ? 1 : coordinatorPid, group: callerPid, fg: -1, tty: '?',
          session: callerPid, device: 0, tick: 300, time: '10:00:01' },
        { pid: shellPid, parent: shellParent, group: shellPid, fg: shellGroup, tty: terminal,
          session: shellPid, device: 34823, tick: changedBirth ? 400 : 200, time: changedBirth && selfForeground ? '10:00:02' : '10:00:00',
          ...(scenario.exited === 'leader' && { state: 'Z', threads: 1 }) },
      ];
      if (scenario.zombie) rows.push({ pid: zombiePid, parent: selfForeground ? shellPid : commandPid, group: shellGroup, fg: shellGroup, tty: terminal,
        session: shellPid, device: 34823, tick: 300, time: '10:00:01', state: zombieState(), threads: scenario.zombie.threads });
      if (!selfForeground && !scenario.zombie?.only) rows.push({ pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: terminal,
        session: shellPid, device: 34823, tick: changedBirth ? 400 : 300, time: changedBirth ? '10:00:02' : '10:00:01' });
      if (scenario.nondumpableChild) rows.push({ pid: nondumpablePid, parent: commandPid, group: commandPid, fg: commandPid, tty: terminal,
        session: shellPid, device: 34823, tick: 300, time: '10:00:01' });
      if (scenario.extraRoot) rows.push({ pid: 4200, parent: holderPid, group: 4200, fg: 4200, tty: 'ttys008',
        session: 4200, device: 34824, tick: 300, time: '10:00:01' });
      return rows;
    };
    const readCwd = (pid) => {
      record(`/proc/${pid}/cwd`);
      if (scenario.missingCwd) throw new Error(sentinel);
      if (pid === shellPid) return selfForeground ? worktree : scratch;
      if (pid === nondumpablePid) throw Object.assign(new Error(sentinel), { code: 'EACCES' });
      if (pid === zombiePid) {
        if (zombieState() === 'Z') throw new Error(sentinel);
        return scratch;
      }
      if (pid === commandPid) {
        cwdReads += 1;
        return scenario.outside || (scenario.cwdChanges && cwdReads === 1) ? scratch : worktree;
      }
      throw new Error('unexpected native directory read');
    };
    const readShellArgs = () => {
      record('native shell arguments');
      argumentReads += 1;
      if (scenario.emptyShellName) return [''];
      return scenario.idleChanges && argumentReads > 1 ? ['/bin/bash', '-c', 'task'] : shell;
    };
    const reply = (stdout) => ({ status: 0, stdout, stderr: '' });
    const manualProcessOps = {
      socket,
      callerPid,
      run(tool, argv) {
        if (scenario.darwin && tool === 'lsof') {
          record('native macOS directory');
          const target = selfForeground ? shellPid : commandPid;
          assert.deepEqual(argv, ['-nP', '-a', '-p', String(target), '-d', 'cwd', '-Fpcfn']);
          return reply(`p${target}\ncnode\nfcwd\nn${worktree}\n`);
        }
        if (tool !== 'ps') throw new Error('unexpected native process tool');
        const global = argv.join(' ') === metadata.join(' ');
        const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
        if (global || scoped) {
          record('native metadata');
          metadataReads += 1;
          if (scenario.probeFails) return { status: 1, stdout: '', stderr: sentinel };
          const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
          return reply(processes().filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
            `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join(''));
        }
        if (argv.join(' ') === shellImage.join(' ') && scenario.darwin) {
          record('native shell executable');
          darwinImageRead = true;
          return reply(`${shellPid} ${scenario.falseShell ? 'node' : 'bash'}\n`);
        }
        if (argv.join(' ') === shellArgs.join(' ')) return reply(`${shellPid} ${readShellArgs().join(' ')}\n`);
        throw new Error('unexpected native process arguments');
      },
      openProcess(pidValue) {
        const pid = Number(pidValue);
        if (!processes().some((entry) => entry.pid === pid)) throw new Error('unexpected native process');
        record(`open process ${pid}`);
        return {
          readFile(field) {
            if (field === 'stat') {
              if (pid === zombiePid) zombieStatReads += 1;
              const row = processes().find((entry) => entry.pid === pid);
              if (!row) throw new Error('native identity disappeared');
              const parent = scenario.linuxReplaced && pid === shellPid ? 1 : row.parent;
              const stat = [row.state ?? 'S', parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), row.threads ?? 0, 0, row.tick];
              return Buffer.from(`${pid} (command name (with parentheses)) ${stat.join(' ')}\n`);
            }
            if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
              record(`environment ${pid}`);
              const marker = pid === coordinatorPid ? 't1' : scenario.wrongMarker ? 't10' : address;
              return Buffer.from(`HC_TERMINAL_ID=${marker}\0HC_TERMINAL_SOCKET=${socket}\0PRIVATE=${sentinel}\0`);
            }
            if (field === 'cmdline' && pid === shellPid) return Buffer.from(`${readShellArgs().join('\0')}\0`);
            throw new Error('unexpected scoped process file read');
          },
          readLink(field) {
            if (field === 'cwd') return readCwd(pid);
            if (field === 'exe' && pid === shellPid) {
              if (scenario.unreadableShellExe) throw new Error('shell executable unreadable');
              record('native shell executable');
              return scenario.falseShell ? process.execPath : '/bin/bash';
            }
            throw new Error('unexpected scoped process link');
          },
          close() {
            record(`close process ${pid}`);
          },
        };
      },
    };
    const options = {
      root, herdrApp: job.herdrApp, hc, parent: 't1', capLock, git, print: (line) => job.lines.push(line),
      platform: /** @type {NodeJS.Platform} */ (scenario.darwin ? 'darwin' : 'linux'), localOid, fetchedOid, manualProcessOps,
    };
    const result = await followMain(options);
    snapshots.push({ scenario, result, root: rootState(), events, lines: job.lines });
    pinGit(root, 'worktree', ...(scenario.missingWorktree ? ['prune'] : ['remove', worktree]));
  }

  // Capture all cases before asserting so the first failure still leaves the complete baseline observation.
  for (const { scenario, result, root: observedRoot, events } of snapshots) {
    const tip = observedRoot.local === localOid ? 'local' : observedRoot.local === fetchedOid ? 'fetched' : 'unexpected';
    t.diagnostic(`${scenario.name}: status ${result}, merges ${events.filter(({ kind }) => kind === 'merge').length}, tip ${tip}`);
  }
  for (const { scenario, result, root: observedRoot, events, lines } of snapshots) {
    const { name, code, reason } = scenario;
    assert.equal(result, code, name);
    assert.equal(lines.length, 1, name);
    assertRootFollowReport(lines[0], reason);
    assert.ok(lines[0].length <= 300, name);
    const merges = events.filter(({ kind }) => kind === 'merge');
    assert.deepEqual(merges, code === 0 ? [{ kind: 'merge', locked: true }] : [], name);
    assert.deepEqual(observedRoot, { local: code === 0 ? fetchedOid : localOid, fetched: fetchedOid, status: '' }, name);
    if (scenario.probeFails) assert.ok(!lines[0].includes(sentinel), 'native observer output stays private');
    assert.ok(!lines[0].includes(sentinel), `${name}: private process or Herdr data stays private`);

    const ancestry = events.findIndex(({ kind }) => kind === 'ancestry');
    const native = events.findIndex(({ kind }) => kind === 'native metadata');
    if (scenario.earlyFailure) {
      assert.equal(ancestry, -1, name);
      assert.equal(native, -1, name);
      continue;
    }
    if (scenario.unreadableHolders) {
      assert.ok(ancestry >= 0 && events[ancestry].locked, name);
      assert.equal(native, -1, name);
      continue;
    }
    if (scenario.missingWorktree) {
      assert.ok(ancestry >= 0 && events[ancestry].locked, name);
      assert.ok(!events.some(({ kind }) => kind.startsWith('/proc/') || kind.startsWith('environment ')), `${name}: refuse before private reads`);
      continue;
    }
    assert.ok(ancestry >= 0 && native > ancestry && events[ancestry].locked, name);
    assert.ok(events.slice(native).every(({ locked }) => locked), name);
    const beforeNative = ['registered worktree', 'holder census'];
    if (!scenario.coordinatorOnly) beforeNative.push('candidate census', 'candidate detail');
    for (const kind of beforeNative) {
      assert.ok(events.slice(ancestry + 1, native).some((event) => event.kind === kind && event.locked), `${name}: fresh ${kind}`);
    }

    const reads = events.map(({ kind }) => kind);
    const privateReads = reads.filter((kind) => kind.startsWith('/proc/') || kind.startsWith('environment ') || kind.startsWith('native shell ') || kind === 'native macOS directory');
    if (scenario.noPrivate) assert.deepEqual(privateReads, [], `${name}: reject before private reads`);
    if (scenario.wrongMarker) {
      assert.equal(privateReads.filter((kind) => kind === `environment ${shellPid}`).length, 1, `${name}: discover bad marker on the scoped root`);
      assert.ok(privateReads.every((kind) => kind === `environment ${shellPid}` || kind === `environment ${coordinatorPid}`), `${name}: no arguments or directory after bad marker`);
    }
    if (scenario.zombieCwdUnread) assert.ok(!reads.includes(`/proc/${zombiePid}/cwd`), `${name}: an exited member's directory is never read`);
    if (scenario.pendingRoot) assert.ok(reads.includes('pending root appears'), name);
    if (scenario.darwinReplaced) {
      assert.ok(reads.includes('native shell executable'), name);
      assert.ok(!reads.includes('native macOS directory'), `${name}: recheck identity before targeted directory read`);
    }
    if (scenario.darwin && code === 7) {
      assert.ok(reads.indexOf('native shell executable') > native, name);
      assert.ok(reads.indexOf('native macOS directory') > reads.indexOf('native shell executable'), name);
      assert.doesNotMatch(lines[0], /\bterminal t9\b/i, name);
    }
    if (scenario.idle && !scenario.unreadableShellExe) {
      assert.ok(events.slice(native + 1, events.indexOf(merges[0])).some(({ kind }) => kind === 'native shell arguments'), name);
      assert.ok(!reads.includes(shellLink), `${name}: verified idle never needs its directory`);
    }
    if (scenario.idleChanges) assert.ok(reads.filter((kind) => kind === 'native shell arguments').length >= 2, name);
    if (scenario.cwdChanges) assert.ok(reads.filter((kind) => kind === commandLink).length >= 2, name);
    if ((!scenario.darwin && code === 7) || (scenario.outside && !identityRefusals.includes(reason))) {
      const cwdRead = events.findIndex(({ kind }) => kind === (scenario.falseShell ? shellLink : commandLink));
      assert.ok(cwdRead > native, name);
      if (scenario.outside && reason !== workingDirectories && reason !== nondumpableRefusal) {
        const lastRead = events.findLastIndex(({ kind }) => kind === 'native metadata');
        assert.ok(lastRead > cwdRead && (code !== 0 || events.indexOf(merges[0]) > lastRead), name);
      }
    }
    const handles = reads.filter((kind) => kind.startsWith('open process ')).map((kind) => kind.slice('open process '.length));
    const closed = reads.filter((kind) => kind.startsWith('close process ')).map((kind) => kind.slice('close process '.length));
    assert.deepEqual(closed.sort(), handles.sort(), `${name}: close every acquired process descriptor`);
  }
});

// new behaviour: a terminal's whole process tree decides worktree activity, except the Coordinator's own.
test('ANTI-REGRESSION: a detached worktree command under a root terminal holds main, and the Coordinator\'s own detached caller does not', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-detached-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const detachedPid = 4103;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];

  // The root terminal's foreground command stays at the root; only `detached` adds its own-session child in the worktree.
  const observe = async ({ detached }) => {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
    pinGit(root, 'worktree', 'add', worktree, 'job/9');
    job.terminals.push({ address, cwd: root, state: 'live' });
    const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
    job.details[address] = { ...detail, address, created_ms: created, cwd: root, foreground: { ...detail.foreground, cwd: root, argv: shell }, labels: {} };

    const rows = [
      { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
      { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
        session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
      { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?',
        session: callerPid, device: 0, tick: 300, time: '10:00:01' },
      { pid: shellPid, parent: holderPid, group: shellPid, fg: commandPid, tty: 'pts/7',
        session: shellPid, device: 34823, tick: 200, time: '10:00:00' },
      { pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: 'pts/7',
        session: shellPid, device: 34823, tick: 300, time: '10:00:01' },
    ];
    if (detached) rows.push({ pid: detachedPid, parent: commandPid, group: detachedPid, fg: -1, tty: '?',
      session: detachedPid, device: 0, tick: 400, time: '10:00:02' });
    // The Coordinator's caller and the detached child work in the worktree; the root terminal's foreground does not.
    const directories = new Map([[commandPid, root], [detachedPid, worktree], [callerPid, worktree]]);

    const hc = async (args) => (args.join(' ') === 'server status --json'
      ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
      : job.hc(args));
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const manualProcessOps = {
      socket,
      callerPid,
      run(tool, argv) {
        if (tool !== 'ps') throw new Error('unexpected native process tool');
        const global = argv.join(' ') === metadata.join(' ');
        const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
        if (!global && !scoped) throw new Error('unexpected native process arguments');
        const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
        return { status: 0, stderr: '', stdout: rows.filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
          `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('') };
      },
      openProcess(pidValue) {
        const pid = Number(pidValue);
        const row = rows.find((entry) => entry.pid === pid);
        if (!row) throw new Error('unexpected native process');
        return {
          readFile(field) {
            if (field === 'stat') {
              const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), 1, 0, row.tick];
              return Buffer.from(`${pid} (command name) ${stat.join(' ')}\n`);
            }
            if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
              return Buffer.from(`HC_TERMINAL_ID=${pid === coordinatorPid ? 't1' : address}\0HC_TERMINAL_SOCKET=${socket}\0`);
            }
            throw new Error('unexpected scoped process file read');
          },
          readLink(field) {
            const directory = directories.get(pid);
            if (field === 'cwd' && directory) return directory;
            throw new Error('unexpected scoped process link');
          },
          close() {},
        };
      },
    };
    const code = await followMain({
      root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps,
    });
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    pinGit(root, 'worktree', 'remove', worktree);
    return { code, tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected', lines: job.lines };
  };

  const detachedWorktree = await observe({ detached: true });
  const coordinatorCaller = await observe({ detached: false });
  t.diagnostic(`detached worktree: ${detachedWorktree.lines.join(' | ')}`);
  t.diagnostic(`Coordinator caller: ${coordinatorCaller.lines.join(' | ')}`);
  assert.deepStrictEqual(
    { detachedWorktree: { code: detachedWorktree.code, tip: detachedWorktree.tip }, coordinatorCaller: { code: coordinatorCaller.code, tip: coordinatorCaller.tip } },
    { detachedWorktree: { code: 7, tip: 'local' }, coordinatorCaller: { code: 0, tip: 'fetched' } },
  );
});

// existing behaviour: the Coordinator's own process churn between process reads never holds or breaks the root update.
test('a Coordinator child that appears between process reads neither holds main nor breaks the scope comparison', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-churn-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const lateChildPid = 102;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];

  pinGit(root, 'reset', '--hard', localOid);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  pinGit(root, 'worktree', 'add', worktree, 'job/9');
  job.terminals.push({ address, cwd: root, state: 'live' });
  const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
  job.details[address] = { ...detail, address, created_ms: created, cwd: root, foreground: { ...detail.foreground, cwd: root, argv: shell }, labels: {} };

  const rows = [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
      session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
    { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?',
      session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    { pid: shellPid, parent: holderPid, group: shellPid, fg: commandPid, tty: 'pts/7',
      session: shellPid, device: 34823, tick: 200, time: '10:00:00' },
    { pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: 'pts/7',
      session: shellPid, device: 34823, tick: 300, time: '10:00:01' },
  ];
  // Nothing works in the job worktree: the root terminal's foreground command stays at the root.
  const directories = new Map([[commandPid, root]]);
  let tableReads = 0;

  const hc = async (args) => (args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args));
  const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const manualProcessOps = {
    socket,
    callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const global = argv.join(' ') === metadata.join(' ');
      const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
      if (!global && !scoped) throw new Error('unexpected native process arguments');
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const output = rows.filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      // The Coordinator starts a short-lived detached child of its own after the first full process table read.
      if (global && ++tableReads === 1) rows.push({ pid: lateChildPid, parent: coordinatorPid, group: lateChildPid, fg: -1, tty: '?',
        session: lateChildPid, device: 0, tick: 400, time: '10:00:02' });
      return { status: 0, stderr: '', stdout: output };
    },
    openProcess(pidValue) {
      const pid = Number(pidValue);
      const row = rows.find((entry) => entry.pid === pid);
      if (!row) throw new Error('unexpected native process');
      return {
        readFile(field) {
          if (field === 'stat') {
            const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), 1, 0, row.tick];
            return Buffer.from(`${pid} (command name) ${stat.join(' ')}\n`);
          }
          if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
            return Buffer.from(`HC_TERMINAL_ID=${pid === coordinatorPid ? 't1' : address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          }
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const directory = directories.get(pid);
          if (field === 'cwd' && directory) return directory;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const code = await followMain({
    root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
    platform: 'linux', localOid, fetchedOid, manualProcessOps,
  });
  const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'worktree', 'remove', worktree);
  t.diagnostic(job.lines.join(' | '));
  assert.deepStrictEqual(
    { code, tip: tip === fetchedOid ? 'fetched' : tip === localOid ? 'local' : 'unexpected', childSeenByLaterReads: tableReads > 1 },
    { code: 0, tip: 'fetched', childSeenByLaterReads: true },
  );
});

// ── a pinned Claude job settled in its own worktree ──────────────────────────
// The expected outcomes come from the plan: on Linux a Claude job is settled only when its retained launch mark and label
// name the canonical store copy of a commit whose marker file lists settled-root-advance, its live process environment
// holds that mark, and every live process of its terminal works in the worktree registered for its card in this root.
// Every other pinned job holds with the plan's named reason.
const SETTLED_HOLDS = ['not yet settled in its worktree', 'its workflow version predates settled root updates',
  'its live process is not bound to its recorded workflow version', 'Codex jobs hold the root in this release',
  'settled root updates are verified only on Linux and Windows in this release'];
// The named hold reason a report line carries, or the whole line where it carries none.
const settledHold = (line) => SETTLED_HOLDS.find((reason) => line.includes(reason)) ?? line;

// The configured Node's 8.3 alias, a portable Node a job could be launched by, and another file a native image could name.
const WINDOWS_NODE_ALIAS = 'C:\\PROGRA~1\\nodejs\\node.exe';
const PORTABLE_NODE = 'C:\\Tools\\Node\\node-portable.exe';
const FOREIGN_NODE = 'C:\\Tools\\Other\\node.exe';
const NETWORK_NODE = '\\\\server\\share\\node.exe';
/**
 * The Windows conditions settledJobFollow breaks one at a time: `script` 'root' launches the root's own coordinator script;
 * `node` 'alias' records the launcher's Node by its 8.3 alias, and 'portable' records and runs another Node; `image`
 * 'foreign' reads another file as the launcher's native image; `argv` 'stale' gives the native launcher a later prompt than
 * its record; `children` 'two' adds a second claude.exe beside the first, and 'not-claude' runs node.exe in its place;
 * `launcherAt` 'worktree' or 'other-card' moves the launcher into card 5's or card 9's worktree, and 'subfolder' into the project root's `docs` folder; `claudeAt` 'root',
 * 'case-sibling' (JOB-5 beside job-5), 'other-card', 'alias' (the worktree's 8.3 alias) or 'foreign' (a sibling folder)
 * moves Claude and its tool; `toolAt` 'root' moves the tool alone; `foreground` 'claude' makes Claude the foreground Herdr
 * reports in place of the launcher; `probe` 'denied' fails the native probe, 'malformed-launches' adds a key to its launch
 * fact, 'duplicate-launch' lists the launch twice and 'changed-sample' changes Claude's birth between its two samples; `longPath` replaces the fake resolver, which
 * keeps each spelling and its case and maps only the Node alias to the configured Node, and with `junction` also card 5's
 * registered worktree to the project root; `labelCard` 9 gives the terminal the label of card 9 while its launch names
 * card 5, `labelCard` '05' gives it the noncanonical label text 05 for card 5, and `node` 'network' records a UNC Node program; `launchCard` 'claude-argument-only' moves the launch's card word
 * after `claude`, 'noncanonical' spells it 05, and 'repeated-in-claude' adds card 9's word after `claude`.
 * @typedef {{ labelCard?: number | string, junction?: true, script?: 'root', node?: 'alias' | 'portable' | 'network', image?: 'foreign', argv?: 'stale', children?: 'two' | 'not-claude', launcherAt?: 'worktree' | 'other-card' | 'subfolder', claudeAt?: 'worktree' | 'root' | 'case-sibling' | 'other-card' | 'alias' | 'foreign', toolAt?: 'root', foreground?: 'claude', probe?: 'denied' | 'malformed-launches' | 'duplicate-launch' | 'changed-sample', launchCard?: 'claude-argument-only' | 'noncanonical' | 'repeated-in-claude', longPath?: (path: string) => string }} WindowsSettledJob
 */

/** @typedef {{ cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string, toolOutside?: boolean, grandchild?: { cwd?: string, cwdError?: string, ppid?: string } }} SettledChild */
/**
 * Runs follow-main once over a real repository whose main is the pinned commit of card 5's live Claude job t5, working
 * in its registered worktree, and whose origin/main is one non-contract commit ahead. Each option breaks one settled
 * condition: `marker` is the marker file's text, null for none or 'symlink' for a link to a valid copy; `worktree`
 * 'none' registers no worktree, 'other-card' registers only card 9's, where the job then works, 'both' registers card 5's
 * and card 9's, where the job works; `processesAt` 'root'
 * puts the job's processes at the root, and 'leaderAtRoot' only the terminal's own process; `foreground` 'child' runs the
 * tool command in its own foreground group, which Herdr then reports as the foreground, and with `runtime` 'codex' 'none' gives
 * t5 no foreground, as Codex 0.177 shows, its launch-form argv, a `fabraik.codexhome` label and its Codex binding, written
 * under a test-scoped XDG_STATE_HOME, while `prove` is the process proof follow-main is given; `inventory` 'unprintable' lists t5 under UNPRINTABLE_ADDRESS, 'duplicate' lists t5's row twice and 'no-folder' lists it with
 * no folder, each in the job-labelled listing only; 'disagree' leaves t5
 * out of the unlabelled `hc ls` only; `record` 'label-only' keeps a restored shell's argv, and a Codex record its bare
 * `codex`; `mark` 'outside' names a
 * copy of the snapshot outside the store in both the argv mark and the process environment, and 'no-commit' a mark that names no commit; `environ` 'other-root'
 * names another root's store copy in the process environment only; `wait` adds the job's child terminal t6 named as its
 * wait timer, running `sleep` ('timer') or a Node command ('work') in the worktree; `child` adds the tool's child process 4102 working in
 * `cwd` or failing to read it with `cwdError`, or with `cwdErrorAfter` reading the worktree once and then failing with that code,
 * or with `cwdErrorFirst` failing once with that code and then reading `cwd` or the worktree, `grandchild` adds its child
 * process 4104 the same way, under `ppid` where given and otherwise under 4102 in the same group, and `toolOutside` moves the tool itself out of the worktree;
 * `native` gives t5 a captured Herdr record in place of the built one: its `detail` keeps its own keys, status and omitted
 * foreground, and its `row` replaces t5's listing entry, each taking t5's address, name, parent and folder, the detail also its
 * creation time, keep, pid, launch argv and labels.
 * `terminalCwdErrorAfter` has the terminal's process 4100 read its folder once and then fail with that code. The job's
 * processes, terminal 4100, tool 4101, child and grandchild, are in pid order. With `home`, the repository is instead
 * the coordinated project `enrolled` of a home beside it, whose Coordinator t1 runs from the home, and follow-main runs for
 * the home, whose origin/main is one empty commit ahead of its committed project list; the tip is then the home's. The home
 * is then the workflow owner: its committed main holds the marker file and is the pinned commit, and the mark names the
 * home's store. `homeWorktree` then registers the home's own job worktree for card 3, where nothing works, and `launchAt`
 * 'home' lists t5, its foreground and every Linux process of the job at the home root, where a Home job's Claude stays.
 *
 * On `platform` 'win32' t5 is a Windows tab instead: its terminal process is the job's `launch-job` launcher, which the
 * configured Node runs from the pin's script with the record's argv at the project root, and its sole child claude.exe,
 * with a tool beneath it, works in card 5's registered worktree; `worktree` 'both' still registers card 9's worktree, where
 * nothing works unless `windows` moves it there. Git keeps the host paths, and every Windows-facing path is projected onto
 * drive C: on a Linux host and kept on a Windows host. There `mark` 'case' spells the store in other letter case, `environ`
 * 'two-marks' gives the child the mark twice, `record` 'wrong-pin' labels the record with fetched main, and each `windows`
 * option breaks one more condition, as WindowsSettledJob says. The result names the exit code, the report line, the tip and
 * the record's `mark` and `label`.
 * @param {import('node:test').TestContext} t
 * @param {{ marker?: string | null, platform?: NodeJS.Platform, runtime?: 'claude' | 'codex', worktree?: 'registered' | 'none' | 'other-card' | 'both', processesAt?: 'worktree' | 'root' | 'leaderAtRoot', foreground?: 'leader' | 'child' | 'none', prove?: (proof: { native: Record<string, unknown>, thread: unknown, codexHome: unknown }) => unknown, inventory?: 'disagree' | 'unprintable' | 'duplicate' | 'no-folder', record?: 'launched' | 'label-only' | 'wrong-pin', mark?: 'store' | 'outside' | 'no-commit' | 'case', environ?: 'mark' | 'other-root' | 'two-marks', wait?: 'timer' | 'work', home?: boolean, homeWorktree?: boolean, launchAt?: 'project' | 'home', child?: SettledChild, terminalCwdErrorAfter?: string, native?: { detail: Record<string, unknown>, row?: Record<string, unknown> }, windows?: WindowsSettledJob }} [options]
 */
async function settledJobFollow(t, { marker = SETTLED_CAPABILITIES, platform = 'linux', runtime = 'claude', worktree = 'registered',
  processesAt = 'worktree', foreground = 'leader', prove, inventory, record = 'launched', mark = 'store', environ = 'mark', wait, home = false, homeWorktree = false, launchAt = 'project', child, terminalCwdErrorAfter, native, windows = {} } = {}) {
  const root = workflowRepository(t);
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-settled-')));
  t.after(() => {
    writable(scratch);
    rmSync(scratch, { recursive: true, force: true });
  });
  const homeRoot = home ? committedRoot(join(scratch, 'home')) : undefined;
  // The workflow owner, which holds the capability marker and the pinned copy: the home for an enrolled project's job.
  const owner = homeRoot ?? root;
  if (marker !== null) {
    mkdirSync(join(owner, 'scripts', 'lib'), { recursive: true });
    if (marker === 'symlink') {
      writeFileSync(join(owner, 'scripts', 'lib', 'capabilities-copy.json'), SETTLED_CAPABILITIES);
      symlinkSync('capabilities-copy.json', join(owner, WORKFLOW_CAPABILITIES));
    } else {
      writeFileSync(join(owner, WORKFLOW_CAPABILITIES), marker);
    }
    pinGit(owner, 'add', '.');
    pinGit(owner, 'commit', '-m', 'Workflow capabilities');
    pinGit(owner, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  let behind;
  if (homeRoot) {
    mkdirSync(join(homeRoot, '.agents'), { recursive: true });
    writeFileSync(join(homeRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: root,
      repository: `${ENROLLED_OWNER}/enrolled`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
    behind = homeRootBehind(homeRoot, () => pinGit(homeRoot, 'commit', '--allow-empty', '-m', 'Fetched main'));
    if (homeWorktree) pinGit(homeRoot, 'worktree', 'add', '-b', 'job/3', join(scratch, 'home-job-3'));
  }
  const pin = pinGit(owner, 'rev-parse', 'refs/heads/main');
  repairWorkflowSnapshot({ cwd: owner, commit: pin });
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);
  const checkout = join(scratch, 'job-5');
  if (worktree !== 'none') pinGit(root, 'worktree', 'add', '-b', worktree === 'other-card' ? 'job/9' : 'job/5', checkout, localOid);
  const otherCheckout = join(scratch, 'job-9');
  if (worktree === 'both') pinGit(root, 'worktree', 'add', '-b', 'job/9', otherCheckout, localOid);
  const processDir = launchAt === 'home' && homeRoot ? homeRoot
    : processesAt === 'root' || worktree === 'none' ? root : worktree === 'both' ? otherCheckout : checkout;
  const win = platform === 'win32';
  // Git acts on the host paths; only what Windows reports or Herdr records is projected, as in the uncached Windows
  // worktree command test.
  const facing = (path) => (!win || process.platform === 'win32' ? path : win32.normalize('C:' + path));
  const projectRoot = facing(root);
  // Where Herdr lists the job's terminal: the project root, or with `launchAt` 'home' the home root.
  const launchFolder = launchAt === 'home' && homeRoot ? facing(homeRoot) : projectRoot;
  // The store a Windows job's mark must name: the projected common dir's store, joined in Windows form.
  const commonDir = win ? facing(pinGit(owner, 'rev-parse', '--path-format=absolute', '--git-common-dir')) : '';
  let markRoot = win ? win32.join(commonDir, STORE, pin) : pinnedRoot(owner, pin);
  if (mark === 'outside') {
    const copy = join(scratch, 'copy', pin);
    cpSync(pinnedRoot(owner, pin), copy, { recursive: true });
    markRoot = facing(copy);
  }
  if (mark === 'no-commit') markRoot = '/not/a/commit';
  if (mark === 'case') markRoot = win32.join(commonDir, STORE.toUpperCase(), pin);
  const environRoot = environ === 'other-root' ? facing(pinnedRoot(join(scratch, 'other'), pin)) : markRoot;
  const coordinatorFolder = facing(homeRoot ?? root);

  const job = jobFixture({ root: projectRoot, coordinatorFolder, pages: [],
    spaces: [...(homeRoot ? [space('sphome', 'home', [], null, facing(homeRoot))] : []), space('spproject1', basename(root), [], null, projectRoot)] });
  const created = Date.parse('2026-11-27T10:00:00Z');
  const socket = '/tmp/fixture-herdr.sock';
  const [holderPid, coordinatorPid, callerPid, jobPid, toolPid, waitPid] = [80, 100, 101, 4100, 4101, 4200];
  job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created, cwd: coordinatorFolder };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: coordinatorFolder, state: 'live' });
  const folder = basename(root).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const claude = runtime === 'claude';
  const { 'fabraik.session': _session, 'fabraik.workflow': _workflow, ...codexLabels } = workflowLabels(pin);
  const label = record === 'wrong-pin' ? fetchedOid : pin;
  const markWord = `FABRAIK_WORKFLOW_ROOT=${markRoot}`;
  const configuredNode = process.platform === 'win32' ? process.execPath : WINDOWS_NODE;
  const recordedNode = windows.node === 'alias' ? WINDOWS_NODE_ALIAS : windows.node === 'portable' ? PORTABLE_NODE
    : windows.node === 'network' ? NETWORK_NODE : configuredNode;
  const retained = retainedArgv([markWord]).slice(1);
  const launchCards = { 'claude-argument-only': ['PRE_APPROVED_RUN_CARD=5'], 'repeated-in-claude': ['PRE_APPROVED_RUN_CARD=9'] }[windows.launchCard] ?? [];
  const launcher = [recordedNode, win32.join(windows.script === 'root' ? projectRoot : markRoot, 'scripts', 'coordinator.mjs'), 'launch-job',
    ...retained.filter((word) => windows.launchCard !== 'claude-argument-only' || word !== 'PRE_APPROVED_RUN_CARD=5')
      .map((word) => (windows.launchCard === 'noncanonical' && word === 'PRE_APPROVED_RUN_CARD=5' ? 'PRE_APPROVED_RUN_CARD=05' : word)), ...launchCards];
  const runStart = codexLabels['fabraik.runstart'];
  const unforegrounded = !claude && foreground === 'none';
  const codexLaunch = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    'codex', '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const argv = !claude ? (unforegrounded && record === 'launched' ? codexLaunch : ['codex']) : record === 'label-only' ? (win ? WINDOWS_RESTORED.argv : ['/usr/bin/bash']) : win ? launcher : retainedArgv([markWord]);
  const program = claude ? ['claude', '--resume', KEPT_SESSION] : ['codex'];

  // The Windows tree under t5: the launcher, its Claude child or children, and the tool Claude runs.
  const claudePid = 4101;
  const claudeAt = windows.claudeAt ?? 'worktree';
  if (claudeAt === 'case-sibling') mkdirSync(join(scratch, 'JOB-5'), { recursive: true });
  if (claudeAt === 'foreign') mkdirSync(join(scratch, 'elsewhere'));
  const claudeDir = claudeAt === 'root' ? projectRoot : claudeAt === 'case-sibling' ? facing(join(scratch, 'JOB-5'))
    : claudeAt === 'other-card' ? facing(otherCheckout) : claudeAt === 'alias' ? shortNameOf(checkout)
      : claudeAt === 'foreign' ? facing(join(scratch, 'elsewhere')) : facing(checkout);
  const launcherDir = windows.launcherAt === 'worktree' ? facing(checkout) : windows.launcherAt === 'other-card' ? facing(otherCheckout) : windows.launcherAt === 'subfolder' ? win32.join(projectRoot, 'docs') : projectRoot;
  const nativeImage = windows.image === 'foreign' ? FOREIGN_NODE : windows.node === 'portable' ? PORTABLE_NODE : configuredNode;
  const registeredWorktree = facing(checkout);
  /** @type {{ pid: number, parent: number, image: string, cwd: string, workflow?: string[] }[]} */
  const tree = [
    { pid: jobPid, parent: holderPid, image: win32.basename(nativeImage).toLowerCase(), cwd: launcherDir },
    { pid: claudePid, parent: jobPid, image: windows.children === 'not-claude' ? 'node.exe' : 'claude.exe', cwd: claudeDir,
      workflow: environ === 'two-marks' ? [markRoot, markRoot] : [environRoot] },
    { pid: 4102, parent: claudePid, image: 'bash.exe', cwd: windows.toolAt === 'root' ? projectRoot : claudeAt === 'root' ? facing(checkout) : claudeDir },
    ...(windows.children === 'two' ? [{ pid: 4103, parent: jobPid, image: 'claude.exe', cwd: facing(checkout), workflow: [markRoot] }] : []),
  ];
  const claudeArgv = launcher.slice(launcher.indexOf('claude'));
  const terminalForeground = () => {
    if (win && claude) {
      return windows.foreground === 'claude' || record === 'label-only' ? { name: 'claude.exe', pid: claudePid, cwd: claudeDir, argv: claudeArgv }
        : { name: win32.basename(recordedNode), pid: jobPid, cwd: launcherDir, argv: launcher };
    }
    return foreground === 'child' ? { name: 'bash', pid: toolPid, cwd: processDir, argv: ['bash'] }
      : { name: program[0], pid: jobPid, cwd: facing(processDir), argv: program };
  };
  const jobName = `${folder.slice(0, 32 - '-job-5'.length)}-job-5`;
  const jobLabels = claude ? { ...workflowLabels(pin), 'fabraik.workflow': label, ...(windows.labelCard ? { 'fabraik.card': String(windows.labelCard) } : {}) }
    : { ...codexLabels, 'fabraik.runtime': 'codex', ...(unforegrounded ? { 'fabraik.codexhome': '/fixture/codex-home' } : {}) };
  job.terminals.push(native?.row ? { ...native.row, address: 't5', name: jobName, parent: 't1', cwd: launchFolder } : { address: 't5', cwd: launchFolder, state: 'live' });
  job.details.t5 = native ? { ...native.detail, address: 't5', name: jobName, parent: 't1', cwd: launchFolder, created_ms: created, keep: true, pid: jobPid, argv, labels: jobLabels }
    : { address: 't5', name: jobName, state: 'live', keep: true, cwd: launchFolder,
      created_ms: created, parent: 't1', pid: jobPid, reason: null, argv, foreground: unforegrounded ? null : terminalForeground(),
      status: { app: claude ? 'claude-code' : 'codex', state: 'working' }, labels: jobLabels };
  if (unforegrounded) {
    // The job's Codex binding, as the host writes it, from t5's own folder, creation time and parent.
    const state = join(scratch, 'state');
    const bindDir = join(state, 'fabraik-lead', 'codex-delivery');
    mkdirSync(bindDir, { recursive: true, mode: 0o700 });
    const bindingKey = createHash('sha256').update(launchFolder + '\0t5').digest('hex');
    writeFileSync(join(bindDir, 'bind-' + bindingKey + '.json'), JSON.stringify({
      version: 1, root: launchFolder, repositoryId: 'R_settled', card: 5, runStart,
      terminalAddress: 't5', terminalCreatedMs: created, parentAddress: 't1', threadId: '7c1e2a90-5b3d-4f6e-8a21-c4d9e0f1a2b3',
    }), { mode: 0o600 });
  }
  const timerArgv = wait === 'timer' ? ['sleep', '600'] : [process.execPath, 'build.mjs'];
  if (wait) {
    job.terminals.push({ address: 't6', cwd: checkout, state: 'live' });
    job.details.t6 = { address: 't6', name: `${folder.slice(0, 32 - '-job-5-wait'.length)}-job-5-wait`, state: 'live', keep: false,
      cwd: checkout, created_ms: created + 1, parent: 't5', pid: waitPid, reason: null, argv: timerArgv,
      foreground: { name: basename(timerArgv[0]), pid: waitPid, cwd: checkout, argv: timerArgv }, status: null, labels: {} };
  }

  const toolGroup = foreground === 'child' ? toolPid : jobPid;
  /** @type {SettledProcess[]} */
  const rows = [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
      session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00', address: 't1' },
    { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    // The job's Claude keeps the terminal's process; its tool command runs beside it in the same foreground group, or with
    // `foreground` 'child' in its own group, which then owns the terminal's foreground.
    { pid: jobPid, parent: holderPid, group: jobPid, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 200, time: '10:00:00',
      address: 't5', cwd: processesAt === 'leaderAtRoot' ? root : processDir, exe: `/usr/local/bin/${program[0]}`, workflow: claude ? environRoot : undefined,
      ...(terminalCwdErrorAfter ? { cwdErrorAfter: terminalCwdErrorAfter } : {}) },
    { pid: toolPid, parent: jobPid, group: toolGroup, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 300, time: '10:00:01',
      cwd: child?.toolOutside ? scratch : processDir, exe: '/usr/bin/bash' },
  ];
  /** @type {{ pid: number, parent: number, cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string }[]} */
  const descendants = child ? [{ pid: 4102, parent: toolPid, ...child },
    ...(child.grandchild ? [{ ...child.grandchild, pid: 4104, parent: Number(child.grandchild.ppid ?? 4102) }] : [])] : [];
  for (const { pid, parent, cwd, cwdError, cwdErrorAfter, cwdErrorFirst } of descendants) {
    rows.push({ pid, parent, group: toolGroup, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 300, time: '10:00:01',
      ...(cwdError ? { cwdError } : { cwd: cwd ?? processDir }), ...(cwdErrorAfter ? { cwdErrorAfter } : {}), ...(cwdErrorFirst ? { cwdErrorFirst } : {}) });
  }
  if (wait) rows.push({ pid: waitPid, parent: holderPid, group: waitPid, fg: waitPid, tty: 'pts/8', session: waitPid, device: 34824,
    tick: 300, time: '10:00:01', address: 't6', cwd: checkout, exe: wait === 'timer' ? '/usr/bin/sleep' : process.execPath, argv: timerArgv });
  const accountHome = facing(join(scratch, 'account'));
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const nativeArgv = windows.argv === 'stale' ? [...launcher.slice(0, -1), 'a later prompt'] : launcher;
  const manualProcessOps = win ? {
    accountHome: () => accountHome,
    /** @param {string} path @param {'file' | 'directory'} kind */
    resolveWindowsPath(path, kind) {
      if (kind === 'directory' || win32.normalize(path) === interpreter) return win32.normalize(path);
      throw new Error('unexpected native path resolution');
    },
    longPath: windows.longPath ?? ((path) => (path === WINDOWS_NODE_ALIAS ? configuredNode
      : windows.junction && win32.normalize(path) === registeredWorktree ? projectRoot : win32.normalize(path))),
    /** @param {string} _tool @param {string[]} _argv @param {string} [input] */
    run(_tool, _argv, input) {
      if (windows.probe === 'denied') return { status: 1, stdout: '', stderr: '' };
      assert.ok(typeof input === 'string');
      const request = JSON.parse(input);
      if (!isDeepStrictEqual(request.terminals, [{ address: 't5', pid: jobPid }])) throw new Error('unexpected observed terminals');
      const sample = tree.map(({ pid, parent, image }, index) => ({ rootPid: jobPid, pid, ppid: parent, birth: 1_795_725_666 + index, image }));
      const after = structuredClone(sample);
      if (windows.probe === 'changed-sample') after[1].birth += 1;
      const launches = request.launches.flatMap((pid) => {
        if (pid !== jobPid) throw new Error('unexpected launch pid');
        const fact = { pid, image: nativeImage, argv: nativeArgv,
          children: tree.filter(({ parent }) => parent === pid).map((child) => ({ pid: child.pid, workflow: child.workflow })) };
        if (windows.probe === 'duplicate-launch') return [fact, fact];
        return [windows.probe === 'malformed-launches' ? { ...fact, cwd: launcherDir } : fact];
      });
      return { status: 0, stderr: '', stdout: JSON.stringify({ before: sample, after,
        roots: [{ pid: jobPid, creatorPid: holderPid, creatorBirth: 1_795_725_665, verified: true, idle: false }],
        directories: tree.map(({ pid, cwd }) => ({ pid, path: cwd })), launches }) };
    },
  } : settledProcessOps({ rows, socket, callerPid });
  const hc = async (args) => {
    if (args.join(' ') === 'server status --json') return fixtureHolders(holderPid);
    const reply = await job.hc(args);
    if (!inventory || args[0] !== 'ls') return reply;
    const listing = JSON.parse(reply.stdout);
    if (inventory !== 'disagree') {
      if (!args.includes('--label')) return reply;
      const terminals = inventory === 'duplicate' ? [...listing.terminals, listing.terminals.find(({ address }) => address === 't5')]
        : listing.terminals.map((terminal) => terminal.address !== 't5' ? terminal
          : { ...terminal, ...(inventory === 'unprintable' ? { address: UNPRINTABLE_ADDRESS } : { cwd: null }) });
      return { ...reply, stdout: JSON.stringify({ ...listing, terminals }) };
    }
    if (args.includes('--label')) return reply;
    return { ...reply, stdout: JSON.stringify({ ...listing, terminals: listing.terminals.filter(({ address }) => address !== 't5') }) };
  };
  const gitIn = (cwd) => (args) => {
    const stdout = execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    if (facing(cwd) === cwd) return stdout;
    if (args[0] === 'worktree' && args[1] === 'list') return stdout.replace(/(^|\0)worktree ([^\0]+)/g, (_, start, path) => start + 'worktree ' + facing(path));
    if (args.includes('--show-toplevel') || args.includes('--git-common-dir')) return facing(stdout.trimEnd()) + '\n';
    return stdout;
  };
  const git = gitIn(root);
  const follow = { root: projectRoot, git, localOid, fetchedOid, proveCodexProcess: prove };
  let tipRoot = root;
  if (homeRoot) {
    Object.assign(follow, { root: facing(homeRoot), git: gitIn(homeRoot), ...behind,
      enrolledProjects: () => [{ name: 'enrolled', root: projectRoot, git }] });
    tipRoot = homeRoot;
  }
  // existing behaviour: the binding's XDG_STATE_HOME holds only during this call, so the process keeps its own value
  // however many calls one test makes.
  const stateHome = process.env.XDG_STATE_HOME;
  if (unforegrounded) process.env.XDG_STATE_HOME = join(scratch, 'state');
  let code;
  try {
    code = await followMain({
      herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), print: (line) => job.lines.push(line),
      platform, manualProcessOps, ...(win ? { node: configuredNode } : {}), ...follow,
    });
  } finally {
    if (unforegrounded) {
      if (stateHome === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = stateHome;
    }
  }
  const tip = pinGit(tipRoot, 'rev-parse', 'refs/heads/main');
  return { code, line: job.lines.join(' | '), tip: tip === follow.localOid ? 'local' : tip === follow.fetchedOid ? 'fetched' : 'unexpected', mark: markRoot, label };
}

// new behaviour: a pinned job holds the root with a named reason until every condition of settlement is proven
test('ANTI-REGRESSION: a pinned Claude job holds main until it is settled in its own worktree', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const rows = {
    startup: { worktree: 'none' },
    closeout: { processesAt: 'root' },
    leaderAtRootBehindForegroundChild: { processesAt: 'leaderAtRoot', foreground: 'child' },
    noMarker: { marker: null },
    codex: { runtime: 'codex' },
    unregisteredWorktree: { worktree: 'other-card' },
    otherCardsWorktree: { worktree: 'both' },
    labelOnlyRestoredShell: { record: 'label-only' },
    // Herdr names Claude Code's status app claude-code while a restored shell's foreground is Claude's subcommand.
    restoredShellRunningSubcommand: { record: 'label-only', foreground: 'child', processesAt: 'root' },
    markOutsideStore: { mark: 'outside' },
    environNamesAnotherRoot: { environ: 'other-root' },
    macOS: { platform: 'darwin' },
    malformedMarker: { marker: '{"capabilities":["settled-root-advance"]\n' },
    symlinkedMarker: { marker: 'symlink' },
  };
  const observed = {};
  const reports = [];
  for (const [row, options] of Object.entries(rows)) {
    const { code, line } = await settledJobFollow(t, /** @type {Parameters<typeof settledJobFollow>[1]} */ (options));
    observed[row] = row.endsWith('Marker') && row !== 'noMarker' ? { code } : { code, reason: settledHold(line) };
    reports.push(`${row}: ${line}`);
  }
  const held = (reason) => ({ code: 7, reason });
  assert.deepStrictEqual(observed, {
    startup: held('not yet settled in its worktree'),
    closeout: held('not yet settled in its worktree'),
    leaderAtRootBehindForegroundChild: held('not yet settled in its worktree'),
    noMarker: held('its workflow version predates settled root updates'),
    codex: held('Codex jobs hold the root in this release'),
    unregisteredWorktree: held('not yet settled in its worktree'),
    otherCardsWorktree: held('not yet settled in its worktree'),
    labelOnlyRestoredShell: held('its live process is not bound to its recorded workflow version'),
    restoredShellRunningSubcommand: held('its live process is not bound to its recorded workflow version'),
    markOutsideStore: held('its live process is not bound to its recorded workflow version'),
    environNamesAnotherRoot: held('its live process is not bound to its recorded workflow version'),
    macOS: held('settled root updates are verified only on Linux and Windows in this release'),
    malformedMarker: { code: 1 },
    symlinkedMarker: { code: 1 },
  }, reports.join('\n'));
});

// new behaviour: a settled pinned job no longer holds a non-contract root update
test('follow-main advances past a settled pinned Claude job', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t);
  assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
});

// new behaviour: only the settled job's own wait timer, `sleep` under its exact name and parent in its worktree, is exempt
test("ANTI-REGRESSION: a settled job's wait timer does not hold main, but a same-parent -wait terminal running real work does", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const timer = await settledJobFollow(t, { wait: 'timer' });
  const realWork = await settledJobFollow(t, { wait: 'work' });
  assert.deepStrictEqual({ timer: timer.code, realWork: realWork.code }, { timer: 0, realWork: 7 },
    `timer: ${timer.line}\nreal work: ${realWork.line}`);
});

// A job terminal address outside Herdr's plain form: an escape sequence and a space.
const UNPRINTABLE_ADDRESS = '\u001b[2Jt5 x';

// The line follow-main prints when it cannot read job terminal t5 of the job inventory, for `cause`.
const unreadJob = (cause) => `Root update unavailable: terminal worktree activity could not be verified (stage: job inventory; terminal: t5; cause: ${cause}).`;

// new behaviour: Codex 0.177 shows a live job with no foreground; only its proven process makes it the job that holds the root
test('331 a root update holds on a live Codex job Herdr shows with no foreground only on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const proven = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof().prove });
  assert.deepStrictEqual({ code: proven.code, line: proven.line },
    { code: 7, line: 'Root update held: the live job in terminal t5 is running: Codex jobs hold the root in this release.' });
  const unproven = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof(0).prove });
  assert.deepStrictEqual({ code: unproven.code, line: unproven.line }, { code: 1, line: unreadJob('Codex process unproven') });
});

// existing behaviour: the root update holds on every captured Codex record, working, idle or done. Oracle: the CODEX_HOLDS line of
// coordinator.mjs's follow-main job judgment. Recurring cost: one settled follow-main fixture per captured Codex record, no network.
test('443 a root update holds on a live Codex 0.177 job as Herdr prints it, working or done', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const CODEX_HELD = { code: 7, line: 'Root update held: the live job in terminal t5 is running: Codex jobs hold the root in this release.' };
  const ROOT_UPDATE = { 'codex working': CODEX_HELD, 'codex idle': CODEX_HELD, 'codex done': CODEX_HELD };
  for (const entry of CAPTURED_RECORDS.filter((captured) => captured.runtime === 'codex')) {
    const name = capturedName(entry);
    const expected = ROOT_UPDATE[`${entry.runtime} ${entry.detail.status.state}`];
    assert.ok(expected, `${name}: no expected root-update outcome`);
    assert.equal('foreground' in entry.detail, false, name);
    const { code, line } = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof().prove, native: { detail: entry.detail, row: entry.row } });
    assert.deepStrictEqual({ code, line }, expected, name);
  }
});

// new behaviour: a job terminal the root update cannot read, or that the two listings disagree about, is named with its cause
test('331 a root update names the job terminal it cannot read and why', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A Codex record with no foreground whose argv is not the launch form cannot be read as a job.
  /** @type {Parameters<typeof settledJobFollow>[1]} */
  const bare = { runtime: 'codex', foreground: 'none', record: 'label-only', prove: codexProcessProof().prove };
  /** @type {[string, Parameters<typeof settledJobFollow>[1], string][]} */
  const rows = [
    ['launch form missing', bare, 'record unreadable'],
    ['launch form missing in an enrolled project', { ...bare, home: true }, 'record unreadable'],
    ['listings disagree', { inventory: 'disagree' }, 'listings disagree'],
    // new behaviour: a job-labelled row with an address but a repeated entry or no folder is named with its cause.
    ['repeated row', { inventory: 'duplicate' }, 'duplicate record'],
    ['row with no folder', { inventory: 'no-folder' }, 'record unreadable'],
  ];
  for (const [row, options, cause] of rows) {
    const { code, line } = await settledJobFollow(t, options);
    assert.deepStrictEqual({ code, line }, { code: 1, line: unreadJob(cause) }, row);
  }
  // An address outside Herdr's plain form is printed as `unprintable`, never as given.
  const { code, line } = await settledJobFollow(t, { inventory: 'unprintable' });
  assert.deepStrictEqual({ code, line }, { code: 1, line: unreadJob('listings disagree').replace('terminal: t5', 'terminal: unprintable') },
    'an address with an escape character and a space');
});

// The report and tip of a follow-main that a live Windows job t5 holds with the named `reason`.
const windowsJobHeld = (reason) => ({ code: 7, line: `Root update held: the live job in terminal t5 is running: ${reason}.`, tip: 'local' });

// new behaviour: on Windows a pinned job holds the root with a named reason until its launcher and Claude child are bound to
// its pin and settle in its own worktree; an unreadable claim or native observation leaves the update unavailable.
test('ANTI-REGRESSION: on Windows a pinned Claude job holds main until its launcher and Claude child are bound and settled in its own worktree', async (t) => {
  /** @type {Record<string, Parameters<typeof settledJobFollow>[1]>} */
  const rows = {
    rootScriptLauncher: { windows: { script: 'root' } },
    noncanonicalMark: { mark: 'case' },
    markOutsideStore: { mark: 'outside' },
    labelOnlyRestored: { record: 'label-only' },
    nativeArgvDiffers: { windows: { argv: 'stale' } },
    imageDiffersFromNode: { windows: { node: 'portable' } },
    foreignImage: { windows: { image: 'foreign' } },
    twoChildren: { windows: { children: 'two' } },
    childNotClaude: { windows: { children: 'not-claude' } },
    childEnvOtherRoot: { environ: 'other-root' },
    childEnvTwoMarks: { environ: 'two-marks' },
    claudeAtRoot: { windows: { claudeAt: 'root' } },
    toolAtRoot: { windows: { toolAt: 'root' } },
    caseOnlySibling: { windows: { claudeAt: 'case-sibling' } },
    otherCardsWorktree: { worktree: 'both', windows: { claudeAt: 'other-card' } },
    launcherInOtherCardsWorktree: { worktree: 'both', windows: { launcherAt: 'other-card' } },
    launcherInProjectSubfolder: { windows: { launcherAt: 'subfolder' } },
    // The worktree is chosen by the card the verified launch names; a terminal label that disagrees holds.
    // The launch's card is read only from its leading environment words, and its text must be the label's own.
    launchCardOnlyInClaudeArguments: { windows: { launchCard: 'claude-argument-only' } },
    launchCardNoncanonical: { windows: { launchCard: 'noncanonical' } },
    launchCardDiffersFromLabel: { worktree: 'both', windows: { labelCard: 9, claudeAt: 'other-card', launcherAt: 'other-card' } },
    labelCardNoncanonical: { windows: { labelCard: '05' } },
    // A registered worktree that resolves to the project root never settles a job.
    worktreeResolvesToRoot: { windows: { junction: true, claudeAt: 'root', toolAt: 'root' } },
    // A stale record's network program is never resolved: the argv comparison fails first.
    staleRecordNetworkProgram: { windows: { node: 'network', argv: 'stale', longPath: (path) => {
      if (path.startsWith('\\\\')) throw new Error('network access');
      return win32.normalize(path);
    } } },
    startup: { worktree: 'none' },
    noMarker: { marker: null },
    codex: { runtime: 'codex' },
    macOS: { platform: 'darwin' },
    wrongPin: { record: 'wrong-pin' },
    deniedProbe: { windows: { probe: 'denied' } },
    malformedLaunches: { windows: { probe: 'malformed-launches' } },
    duplicateLaunch: { windows: { probe: 'duplicate-launch' } },
    changedSample: { windows: { probe: 'changed-sample' } },
  };
  const observed = {};
  let wrongPin = { mark: '', label: '' };
  for (const [row, options] of Object.entries(rows)) {
    const { code, line, tip, mark, label } = await settledJobFollow(t, { platform: 'win32', ...options });
    observed[row] = { code, line, tip };
    if (row === 'wrongPin') wrongPin = { mark, label };
  }
  const notBound = windowsJobHeld('its live process is not bound to its recorded workflow version');
  const notSettled = windowsJobHeld('not yet settled in its worktree');
  const unavailable = { code: 1, line: 'Root update unavailable: terminal worktree activity could not be verified (stage: native process observation).', tip: 'local' };
  assert.deepStrictEqual(observed, {
    rootScriptLauncher: notBound,
    noncanonicalMark: notBound,
    markOutsideStore: notBound,
    labelOnlyRestored: notBound,
    nativeArgvDiffers: notBound,
    imageDiffersFromNode: notBound,
    foreignImage: notBound,
    twoChildren: notBound,
    childNotClaude: notBound,
    childEnvOtherRoot: notBound,
    childEnvTwoMarks: notBound,
    claudeAtRoot: notSettled,
    toolAtRoot: notSettled,
    caseOnlySibling: notSettled,
    otherCardsWorktree: notSettled,
    launcherInOtherCardsWorktree: notSettled,
    launcherInProjectSubfolder: notSettled,
    launchCardOnlyInClaudeArguments: notSettled,
    launchCardNoncanonical: notSettled,
    launchCardDiffersFromLabel: notSettled,
    labelCardNoncanonical: notSettled,
    worktreeResolvesToRoot: notSettled,
    staleRecordNetworkProgram: notBound,
    startup: notSettled,
    noMarker: windowsJobHeld('its workflow version predates settled root updates'),
    codex: windowsJobHeld('Codex jobs hold the root in this release'),
    macOS: windowsJobHeld('settled root updates are verified only on Linux and Windows in this release'),
    // follow-main prints each report line cut to its 300-character report cap, which a long checkout path reaches.
    wrongPin: { code: 1, tip: 'local',
      line: `Root update unavailable: its record t5 carries the workflow root mark ${wrongPin.mark} but the fabraik.workflow label ${wrongPin.label}.`.slice(0, 300) },
    deniedProbe: unavailable,
    malformedLaunches: unavailable,
    duplicateLaunch: unavailable,
    changedSample: unavailable,
  });
});

// new behaviour: a settled Windows job no longer holds a non-contract root update, whether Herdr reports its launcher waiting
// at the project root or its Claude as the foreground, and a home advances past one in its enrolled project.
test('on Windows follow-main advances past a settled pinned Claude job whichever of its launcher or Claude Herdr reports as the foreground', async (t) => {
  /** @type {Record<string, Parameters<typeof settledJobFollow>[1]>} */
  const rows = {
    launcherForeground: { windows: { node: 'alias' } },
    claudeForeground: { windows: { launcherAt: 'worktree', foreground: 'claude' } },
    enrolledProject: { home: true },
    cardWordAmongClaudeArguments: { windows: { launchCard: 'repeated-in-claude' } },
  };
  const observed = {};
  const reports = [];
  for (const [row, options] of Object.entries(rows)) {
    const { code, line, tip } = await settledJobFollow(t, { platform: 'win32', ...options });
    observed[row] = { code, tip };
    reports.push(`${row}: ${line}`);
  }
  const advanced = { code: 0, tip: 'fetched' };
  assert.deepStrictEqual(observed, { launcherForeground: advanced, claudeForeground: advanced, enrolledProject: advanced, cardWordAmongClaudeArguments: advanced }, reports.join('\n'));

  const held = await settledJobFollow(t, { platform: 'win32', home: true, windows: { script: 'root' } });
  assert.deepStrictEqual({ code: held.code, line: held.line, tip: held.tip }, {
    code: 7, tip: 'local',
    line: 'Root update held: a live job of project enrolled is running in terminal t5: its live process is not bound to its recorded workflow version.',
  });
});

// new behaviour: Claude's working folder spelt by its worktree's 8.3 alias resolves to that worktree, so the job settles,
// while a real sibling folder outside the worktree still holds.
test('short name: on Windows a settled pinned Claude job reached through its worktree\'s 8.3 alias advances main and a foreign path holds',
  { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' }, async (t) => {
    const volume = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-short-name-')));
    t.after(() => rmSync(volume, { recursive: true, force: true }));
    if (shortAlias(t, volume) === undefined) return;
    const longPath = (path) => windowsSettlementPath(path);
    const shortAliasWorktree = await settledJobFollow(t, { platform: 'win32', windows: { claudeAt: 'alias', longPath } });
    const foreignPath = await settledJobFollow(t, { platform: 'win32', windows: { claudeAt: 'foreign', longPath } });
    assert.deepStrictEqual({
      shortAliasWorktree: { code: shortAliasWorktree.code, tip: shortAliasWorktree.tip },
      foreignPath: { code: foreignPath.code, line: foreignPath.line, tip: foreignPath.tip },
    }, {
      shortAliasWorktree: { code: 0, tip: 'fetched' },
      foreignPath: windowsJobHeld('not yet settled in its worktree'),
    }, `short alias: ${shortAliasWorktree.line}`);
  });

// new behaviour: a late Windows observation overrides stale Herdr foreground activity.
test('coordinator holds main for an uncached Windows worktree command', async (t) => {
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-windows-manual-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  const sibling = join(scratch, 'job-copy');
  const home = join(scratch, 'account');
  mkdirSync(sibling);
  mkdirSync(home);
  pinGit(root, 'branch', 'job/9', localOid);

  // Git still acts on the host paths. Only Windows-facing folder observations need projection.
  const windowsPath = (path) => process.platform === 'win32' ? path : win32.normalize('C:' + path);
  const projectRoot = windowsPath(root);
  const outside = windowsPath(scratch);
  const worktreeFolder = windowsPath(worktree);
  const commandFolder = windowsPath(join(worktree, 'scripts'));
  const siblingFolder = windowsPath(sibling);
  const accountHome = windowsPath(home);
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const redirectedInterpreter = win32.join(outside, 'python.exe');

  const address = 't9';
  const creatorPid = 4000;
  const shellPid = 4100;
  const wrapperPid = 4101;
  const commandPid = 4102;
  const birth = 1795725665;
  const image = 'powershell.exe';
  const promptArgv = WINDOWS_RESTORED.foreground.argv;
  const arbitraryCommand = 'Start-Sleep -Seconds 30';
  const arbitraryArgv = [...promptArgv.slice(0, 3), arbitraryCommand];
  const malformedSecret = 'fixture-private-malformed-output-4102';
  const protectedSecret = 'fixture-private-native-argv-4100';
  const held = /\bterminal t9\b/i;
  const unavailable = /^Root update unavailable: terminal worktree activity could not be verified \(stage: native process observation\)\.$/;
  const setupUnavailable = /^Root update unavailable: .+/;
  const cases = [
    { name: 'retained labelled prompt with cached child after the verified prompt returns', kind: 'retained idle', code: 0, reason: ROOT_ADVANCED },
    { name: 'cached outside when a native command enters the worktree', kind: 'late command', code: 7, reason: held },
    { name: 'cached inside after the verified prompt returns', kind: 'idle', code: 0, reason: ROOT_ADVANCED },
    { name: 'arbitrary same-process PowerShell command in the worktree', kind: 'arbitrary command', code: 7, reason: held },
    { name: 'active command in an unrelated sibling with the same path prefix', kind: 'outside', code: 0, reason: ROOT_ADVANCED },
    { name: 'both snapshots agree on a creator absent from the holder inventory', kind: 'wrong creator', code: 1, reason: unavailable },
    { name: 'native command birth changes between snapshots', kind: 'changed birth', code: 1, reason: unavailable },
    { name: 'reachable intermediate process lacks required identity', kind: 'incomplete ancestry', code: 1, reason: unavailable },
    { name: 'scoped command directory is missing', kind: 'missing directory', code: 1, reason: unavailable },
    { name: 'interpreter is missing', kind: 'missing provider', code: 1, reason: setupUnavailable },
    { name: 'interpreter resolves outside its fixed location', kind: 'redirected provider', code: 1, reason: setupUnavailable },
    { name: 'native process probe fails', kind: 'failed provider', code: 1, reason: unavailable },
    { name: 'native output is malformed', kind: 'malformed output', code: 1, reason: unavailable },
    { name: 'native output contains a protected field', kind: 'protected field', code: 1, reason: unavailable },
    { name: 'branch changes after native probe', kind: 'idle', late: 'branch', code: 7, reason: /root is not attached to main/ },
    { name: 'local tip changes after native probe', kind: 'idle', late: 'local', code: 7, reason: /recorded main refs no longer match/ },
    { name: 'tracking tip changes after native probe', kind: 'idle', late: 'tracking', code: 7, reason: /recorded main refs no longer match/ },
    { name: 'root becomes dirty after native probe', kind: 'idle', late: 'dirty', code: 7, reason: /root checkout is dirty/ },
    // existing behaviour: a launch folder that cannot be read for a reason other than being missing keeps refusing the write.
    { name: 'launch folder cannot be read', kind: 'outside', launch: win32.join(outside, 'locked'), code: 1, reason: unavailable },
    // new behaviour: a deleted launch folder is judged by its nearest existing ancestor.
    { name: 'deleted launch folder outside every worktree', kind: 'outside', launch: win32.join(outside, 'removed-job', 'src'), code: 0, reason: ROOT_ADVANCED },
    { name: 'deleted launch folder inside the worktree', kind: 'outside', launch: win32.join(worktreeFolder, 'removed', 'src'), code: 7, reason: held },
  ];

  const observations = [];
  for (const scenario of cases) {
    const { kind } = scenario;
    pinGit(root, 'reset', '--hard', localOid);
    pinGit(root, 'worktree', 'add', worktree, 'job/9');
    const job = jobFixture({ root: projectRoot, spaces: [space('spproject1', basename(root), [], null, projectRoot)], pages: [] });
    job.details.t0 = { ...WINDOWS_RUNNING, address: 't0', cwd: projectRoot };
    const launchFolder = scenario.launch ?? (kind === 'idle' || kind === 'retained idle' ? worktreeFolder : outside);
    const cachedForeground = kind === 'idle' || kind === 'retained idle'
      ? { name: 'node.exe', pid: commandPid, cwd: commandFolder, argv: [WINDOWS_NODE, 'task.mjs'] }
      : { name: image, pid: shellPid, cwd: outside, argv: promptArgv };
    job.terminals.push({ address, cwd: launchFolder, state: 'live' });
    job.details[address] = {
      ...WINDOWS_RESTORED, address, pid: shellPid, cwd: launchFolder, labels: kind === 'retained idle' ? workflowLabels(localOid) : {},
      argv: kind === 'arbitrary command' ? arbitraryArgv : WINDOWS_RESTORED.argv, foreground: cachedForeground,
    };

    let locked = false;
    let ancestryComplete = false;
    const events = [];
    const launches = [];
    const record = (name) => events.push({ name, locked });
    const capLock = async (work) => {
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) {
        record('merge');
        if (scenario.late) throw new Error('test fixture blocked late-state merge');
      }
      const stdout = execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
      if (scenario.late && events.some(({ name }) => name === 'native probe')) {
        const command = args.join(' ');
        if (scenario.late === 'branch' && command === 'symbolic-ref --quiet --no-recurse HEAD') return 'refs/heads/job/9\n';
        if (scenario.late === 'local' && command === 'rev-parse --verify refs/heads/main') return fetchedOid + '\n';
        if (scenario.late === 'tracking' && command === 'rev-parse --verify refs/remotes/origin/main') return localOid + '\n';
        if (scenario.late === 'dirty' && command === 'status --porcelain --untracked-files=all --ignore-submodules=none') return '?? synthetic\n';
      }
      if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
        record('ancestry');
        ancestryComplete = true;
      }
      if (args[0] === 'worktree' && args[1] === 'list') {
        if (stdout.includes('refs/heads/job/9')) record('registered worktree');
        return process.platform === 'win32' ? stdout : stdout.replace(/(^|\0)worktree ([^\0]+)/g,
          (_, start, path) => start + 'worktree ' + windowsPath(path));
      }
      if (process.platform !== 'win32' && args.join(' ') === 'rev-parse --show-toplevel') return windowsPath(stdout.trimEnd()) + '\n';
      return stdout;
    };
    const hc = async (args) => {
      if (args.join(' ') === 'server status --json') {
        record('holder inventory');
        const holders = [{ pid: creatorPid, current: false, instance: 'fixture-holder', terminals: 1 }];
        return { code: 0, stdout: JSON.stringify({ holder: null, holders }), stderr: '' };
      }
      const reply = await job.hc(args);
      if (args[0] === 'ls' && JSON.parse(reply.stdout).terminals.some((terminal) => terminal.address === address)) record('candidate census');
      if (args[0] === 'get' && args[1] === address) record('candidate detail');
      return reply;
    };
    const manualProcessOps = {
      accountHome: () => accountHome,
      resolveWindowsPath(path, pathKind) {
        const absolute = win32.normalize(path);
        if (pathKind === 'file' && absolute === interpreter) {
          record('interpreter resolution');
          if (kind === 'missing provider') throw Object.assign(new Error(malformedSecret), { code: 'ENOENT' });
          return kind === 'redirected provider' ? redirectedInterpreter : interpreter;
        }
        if (pathKind === 'directory' && absolute === commandFolder) record('command directory');
        if (pathKind === 'directory' && absolute === win32.join(outside, 'locked')) throw Object.assign(new Error(malformedSecret), { code: 'EACCES' });
        const missing = [win32.join(outside, 'removed-job', 'src'), win32.join(outside, 'removed-job'),
          win32.join(worktreeFolder, 'removed', 'src'), win32.join(worktreeFolder, 'removed')];
        if (pathKind === 'directory' && missing.includes(absolute)) throw Object.assign(new Error(malformedSecret), { code: 'ENOENT' });
        if (pathKind === 'directory' && [projectRoot, outside, worktreeFolder, commandFolder, siblingFolder, accountHome].includes(absolute)) return absolute;
        throw new Error('unexpected native path resolution');
      },
      /** @param {string} tool @param {string[]} argv @param {string} [input] */
      run(tool, argv, input) {
        record('native probe');
        launches.push({ tool, argv, input });
        if (kind === 'failed provider') return { status: 1, stdout: '', stderr: malformedSecret };
        if (kind === 'malformed output') return { status: 0, stdout: '{"error":"' + malformedSecret, stderr: '' };

        const idle = kind === 'idle' || kind === 'retained idle' ? ancestryComplete : kind === 'late command' && !ancestryComplete;
        const observedCreator = kind === 'wrong creator' ? creatorPid + 1 : creatorPid;
        const roots = [{ pid: shellPid, creatorPid: observedCreator, creatorBirth: birth - 1, verified: true, idle }];
        /** @type {{rootPid: number, pid: number, ppid: number, birth?: number, image: string}[]} */
        const before = [{ rootPid: shellPid, pid: shellPid, ppid: observedCreator, birth, image }];
        const directories = [];
        if (!idle) {
          directories.push({ pid: shellPid, path: kind === 'arbitrary command' ? commandFolder : outside });
          if (kind !== 'arbitrary command') {
            before.push({ rootPid: shellPid, pid: wrapperPid, ppid: shellPid,
              birth: kind === 'incomplete ancestry' ? undefined : birth + 1, image: 'cmd.exe' });
            before.push({ rootPid: shellPid, pid: commandPid, ppid: wrapperPid, birth: birth + 2, image: 'node.exe' });
            directories.push({ pid: wrapperPid, path: outside });
            if (kind !== 'missing directory') directories.push({ pid: commandPid, path: kind === 'outside' ? siblingFolder : commandFolder });
          }
        }
        if (kind === 'protected field') Object.assign(before[0], { argv: [...promptArgv, protectedSecret] });
        const after = structuredClone(before);
        if (kind === 'changed birth') after[2].birth = birth + 3;
        return { status: 0, stdout: JSON.stringify({ before, after, roots, directories, launches: [] }), stderr: '' };
      },
    };
    const result = await followMain({
      root: projectRoot, herdrApp: job.herdrApp, hc, parent: 't0', capLock, git, print: (line) => job.lines.push(line),
      platform: 'win32', localOid, fetchedOid, manualProcessOps,
    });
    const state = (path) => ({ head: pinGit(path, 'rev-parse', 'HEAD'), status: pinGit(path, 'status', '--porcelain') });
    observations.push({
      scenario, result, events, launches, lines: job.lines, rootState: state(root), worktreeState: state(worktree),
      branch: pinGit(root, 'symbolic-ref', '--quiet', '--no-recurse', 'HEAD'),
      main: pinGit(root, 'rev-parse', 'refs/heads/main'), originMain: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    });
    pinGit(root, 'worktree', 'remove', '--force', worktree);
  }

  // Preserve the full baseline observation even when the first stale-foreground assertion fails.
  for (const { scenario, result, events, main } of observations) {
    t.diagnostic(scenario.name + ': status ' + result + ', merges ' + events.filter(({ name }) => name === 'merge').length
      + ', main ' + (main === localOid ? 'original' : main === fetchedOid ? 'fetched' : main));
  }
  for (const { scenario, result, events, launches, lines, rootState, worktreeState, branch, main, originMain } of observations) {
    const { name, kind, code, reason } = scenario;
    assert.equal(result, code, name);
    assert.equal(lines.length, 1, name);
    assertRootFollowReport(lines[0], reason);
    assert.ok(lines[0].length <= 300, name);
    for (const privateValue of [malformedSecret, protectedSecret, commandFolder, siblingFolder, arbitraryCommand, promptArgv[3], interpreter]) {
      assert.ok(!lines[0].includes(privateValue), name + ': private native evidence stays out of the result');
    }
    const rootTip = code === 0 ? fetchedOid : localOid;
    assert.deepEqual(rootState, { head: rootTip, status: '' }, name);
    assert.deepEqual(worktreeState, { head: localOid, status: '' }, name);
    assert.equal(branch, 'refs/heads/main', name);
    assert.equal(main, rootTip, name);
    assert.equal(originMain, fetchedOid, name);
    const merges = events.filter((event) => event.name === 'merge');
    assert.deepEqual(merges, code === 0 ? [{ name: 'merge', locked: true }] : [], name);

    const ancestry = events.findIndex((event) => event.name === 'ancestry');
    const holderStatus = events.findIndex((event) => event.name === 'holder inventory');
    const resolution = events.findIndex((event) => event.name === 'interpreter resolution');
    assert.ok(ancestry >= 0 && resolution > ancestry, name);
    assert.ok(events.slice(ancestry).every((event) => event.locked), name);
    const censusEnd = holderStatus < 0 ? resolution : holderStatus;
    for (const fresh of ['registered worktree', 'candidate census', 'candidate detail']) {
      assert.ok(events.slice(ancestry + 1, censusEnd).some((event) => event.name === fresh), name + ': fresh ' + fresh);
    }
    if (kind === 'missing provider' || kind === 'redirected provider') {
      assert.equal(launches.length, 0, name);
      continue;
    }
    assert.equal(launches.length, 1, name);
    const [{ tool, argv, input }] = launches;
    assert.equal(tool, interpreter, name);
    assert.deepEqual(argv.slice(0, 4), ['-I', '-B', '-S', '-c'], name);
    assert.equal(argv.length, 5, name);
    assert.ok(typeof argv[4] === 'string' && argv[4].trim().length > 0, name);
    assert.ok(typeof input === 'string', name);
    assert.deepEqual(JSON.parse(input), { holders: [creatorPid], terminals: [{ address, pid: shellPid }], launches: [] }, name);
    const probe = events.findIndex((event) => event.name === 'native probe');
    assert.ok(holderStatus > ancestry && probe > holderStatus && probe > resolution, name);
    if (code === 0) assert.ok(events.indexOf(merges[0]) > probe, name);
    if (kind === 'wrong creator') assert.ok(!events.slice(probe + 1).some((event) => event.name === 'command directory'), name);
  }
});

// Python that loads the embedded Windows observer's definitions into `scope` without invoking its command-line entry point.
const OBSERVER_HARNESS = String.raw`
import ast
import sys

probe = ast.parse(sys.stdin.read())
assert isinstance(probe.body[-1], ast.Try)
probe.body.pop()
scope = {"__name__": "fixture"}
exec(compile(probe, "<embedded Windows observer>", "exec"), scope)
`;

// Python for the fake Windows kernel the observer tests share: three synthetic processes, their creation times and
// handles, and `install_kernel(image)`, which installs it with the test's own native image query.
const OBSERVER_KERNEL = String.raw`
import ctypes
from ctypes import wintypes
import io
import json
import os
from types import SimpleNamespace

events = []
epochs = {90: 1_700_000_000, 91: 1_700_000_001, 92: 1_700_000_002}
filetimes = {90: 133_444_736_000_000_000, 91: 133_444_736_010_000_000, 92: 133_444_736_020_000_000}
handles = {}

def open_process(rights, inherit, pid):
    assert rights == 0x101000 and not inherit and pid in epochs
    handle = pid + 1000
    assert handle not in handles
    handles[handle] = pid
    events.append(("open", pid))
    return handle

def wait(handle, interval):
    assert handle in handles and interval == 0
    events.append(("live", handles[handle]))
    return 258

def times(handle, creation, *_unused):
    value = filetimes[handles[handle]]
    created = ctypes.cast(creation, ctypes.POINTER(wintypes.FILETIME)).contents
    created.dwLowDateTime = value & 0xffffffff
    created.dwHighDateTime = value >> 32
    return True

def close(handle):
    events.append(("close", handles.pop(handle)))
    return True

class Call:
    def __init__(self, function):
        self.function = function

    def __call__(self, *args):
        return self.function(*args)

def install_kernel(image):
    kernel = SimpleNamespace(OpenProcess=Call(open_process), WaitForSingleObject=Call(wait), GetProcessTimes=Call(times),
                             QueryFullProcessImageNameW=Call(image), CloseHandle=Call(close))
    ctypes.WinDLL = lambda *_args, **_kwargs: kernel

sys.platform = "win32"
os.environ["HC_TERMINAL_SOCKET"] = "fixture"
`;

/**
 * Runs `fixture` in the scope of the embedded Windows observer under the account's Python, undefined where it is missing.
 * @param {string} fixture
 */
function runWindowsObserver(fixture) {
  const coordinatorSource = readFileSync(new URL('./coordinator.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const probe = coordinatorSource.split('const WINDOWS_MANUAL_PROBE = String.raw`\n', 2)[1]?.split('\n`;', 1)[0];
  assert.ok(probe, 'the embedded Windows observer must be present');
  const interpreter = process.platform === 'win32'
    ? join(userInfo().homedir, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe')
    : 'python3';
  const result = spawnSync(interpreter, ['-I', '-B', '-S', '-c', OBSERVER_HARNESS + fixture], {
    input: probe, encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  return /** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code === 'ENOENT' ? undefined : result;
}

test('Windows observer uses verified package files and synthetic process identities', async (t) => {
  const run = (name, fixture) => t.test(name, (subtest) => {
    const result = runWindowsObserver(fixture);
    if (!result) {
      subtest.skip('Python interpreter for the Windows observer fixture is missing');
      return;
    }
    if (result.stdout) subtest.diagnostic(result.stdout.trimEnd());
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });

  await run('loads only the verified package and refuses redirected package children', String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

with TemporaryDirectory(prefix="observer-package-") as tmp:
    root = Path(tmp).resolve()
    sys.executable = str(root / "Scripts" / "python.exe")
    Path(sys.executable).parent.mkdir()
    Path(sys.executable).touch()
    (root / "pyvenv.cfg").write_text("include-system-site-packages = false\n", encoding="utf-8")
    package = root / "Lib" / "site-packages" / "psutil"
    package.mkdir(parents=True)
    marker = root / "initialized"
    (package / "__init__.py").write_text(
        f"from pathlib import Path\nPath({str(marker)!r}).touch()\nfrom .version import __version__\n",
        encoding="utf-8",
    )
    (package / "version.py").write_text('__version__ = "7.2.2"\n', encoding="utf-8")
    entry = package / "unused.txt"
    entry.write_text("package fixture", encoding="utf-8")
    destination = root / "data.txt"
    destination.write_text("redirect fixture", encoding="utf-8")

    sys.platform = "win32"
    original_path = sys.path[:]
    assert scope["load_psutil"]().__version__ == "7.2.2", "The package must support its relative import"
    assert sys.path == original_path, "Loading the verified package must leave sys.path unchanged"
    marker.unlink()
    sys.modules.pop("psutil.version", None)
    sys.modules.pop("psutil", None)

    original_resolve = Path.resolve

    def resolve(path, *args, **kwargs):
        if path == entry:
            return destination
        return original_resolve(path, *args, **kwargs)

    with patch.object(Path, "resolve", resolve):
        try:
            scope["load_psutil"]()
        except OSError:
            pass
        else:
            raise AssertionError("The loader must reject a package child that resolves elsewhere")
    assert not marker.exists(), "The initializer must not run before rejecting a redirected package child"
`);

  await run('confirms synthetic process identities and keeps their handles through final verification', OBSERVER_KERNEL + String.raw`
class FakeProcess:
    def __init__(self, pid):
        assert pid in epochs
        self.pid = pid

    def create_time(self):
        return epochs[self.pid]

    def environ(self):
        events.append(("read", self.pid, "terminal tag"))
        return {"HC_TERMINAL_ID": "t1", "HC_TERMINAL_SOCKET": "fixture"}

    def cwd(self):
        events.append(("read", self.pid, "working directory"))
        return r"C:\example\project"

    def cmdline(self):
        events.append(("read", self.pid, "argv"))
        return ["node.exe"]

def table():
    events.append(("snapshot",))
    return {90: (80, "holder.exe"), 91: (90, "node.exe"), 92: (91, "worker.exe")}

def image(handle, flags, buffer, size):
    path = ctypes.create_unicode_buffer(r"C:\Program Files\nodejs\node.exe")
    ctypes.memmove(buffer, path, ctypes.sizeof(path))
    ctypes.cast(size, ctypes.POINTER(wintypes.DWORD)).contents.value = len(path) - 1
    return True

install_kernel(image)
scope["process_table"] = table
scope["load_psutil"] = lambda: SimpleNamespace(Process=FakeProcess)
request = json.dumps({"holders": [90], "terminals": [{"pid": 91, "address": "t1"}], "launches": []})
sys.stdin = io.StringIO(request)
sample = scope["observe"]()

assert sample["before"] == sample["after"] and [row["pid"] for row in sample["before"]] == [91, 92]
assert [row["pid"] for row in sample["directories"]] == [91, 92]
first_read = next(index for index, event in enumerate(events) if event[0] == "read")
before_activity = events[:first_read]
assert before_activity.count(("snapshot",)) >= 2, "Confirm the scoped tree before observing activity"
assert {event[1] for event in before_activity if event[0] == "open"} == set(epochs), "Hold all scoped handles before activity"
last_snapshot = max(index for index, event in enumerate(events) if event[0] == "snapshot")
first_close = next(index for index, event in enumerate(events) if event[0] == "close")
assert first_close > last_snapshot, "Keep the handles through the final metadata snapshot"
assert {event[1] for event in events[last_snapshot + 1:first_close] if event[0] == "live"} == set(epochs), (
    "Confirm each scoped identity after the final snapshot and before releasing the handles"
)
assert not handles, "Close all scoped handles when observation completes"

epochs[91] += 5
sys.stdin = io.StringIO(request)
events.clear()
try:
    scope["observe"]()
except OSError:
    pass
else:
    raise AssertionError("The observer must reject a mismatched process birth")
assert not any(event[0] == "read" for event in events), "Reject a mismatched birth before reading activity"
assert not handles, "Close all scoped handles when observation rejects a mismatched birth"
`);
});

// new behaviour: the observer reads a settling launcher's native image and argv, and each direct child's raw workflow root
// entries, each under the held handle with its creation time confirmed around the read, and compares them across both reads.
test('Windows observer binds a settling launcher and its Claude child under the handle and creation checks', (t) => {
  const fixture = OBSERVER_KERNEL + String.raw`
IMAGE = r"C:\Program Files\nodejs\node.exe"
MARK = r"C:\r\.git\fabraik-workflow\0123456789abcdef0123456789abcdef01234567"
ARGV = [IMAGE, MARK + r"\scripts\coordinator.mjs", "launch-job", "FABRAIK_WORKFLOW_ROOT=" + MARK, "claude"]
ONE_MARK = "FABRAIK_WORKFLOW_ROOT=" + MARK + "\0PATH=C:\\Windows\0"

faults = set()
blocks = {92: ONE_MARK}
argv_reads = []

class FakeProcess:
    def __init__(self, pid):
        assert pid in epochs
        self.pid = pid

    def create_time(self):
        return epochs[self.pid]

    def environ(self):
        events.append(("read", self.pid, "environ"))
        if self.pid == 91:
            return {"HC_TERMINAL_ID": "t1", "HC_TERMINAL_SOCKET": "fixture"}
        # psutil's dictionary keeps one upper-cased entry per name.
        return {"FABRAIK_WORKFLOW_ROOT": MARK}

    def cwd(self):
        events.append(("read", self.pid, "working directory"))
        return r"C:\example\project"

    def cmdline(self):
        events.append(("read", self.pid, "argv"))
        argv_reads.append(self.pid)
        if "bump" in faults:
            faults.discard("bump")
            epochs[self.pid] += 5
        if "drift" in faults and len(argv_reads) > 1:
            return ARGV + ["--later"]
        return list(ARGV)

def raw_environ(pid):
    events.append(("read", pid, "raw environ"))
    return blocks[pid]

def table():
    events.append(("snapshot",))
    return {90: (80, "holder.exe"), 91: (90, "node.exe"), 92: (91, "claude.exe")}

def image(handle, flags, buffer, size):
    events.append(("read", handles[handle], "image"))
    if "zero image" in faults:
        return 0
    length = ctypes.cast(size, ctypes.POINTER(wintypes.DWORD)).contents
    path = ctypes.create_unicode_buffer(IMAGE)
    assert length.value >= len(path)
    ctypes.memmove(buffer, path, ctypes.sizeof(path))
    length.value = len(IMAGE)
    return True

install_kernel(image)
scope["process_table"] = table
psutil = SimpleNamespace(Process=FakeProcess, _psplatform=SimpleNamespace(cext=SimpleNamespace(proc_environ=raw_environ)))
scope["load_psutil"] = lambda: psutil
request = json.dumps({"holders": [90], "terminals": [{"pid": 91, "address": "t1"}], "launches": [91]})

def observe():
    events.clear()
    argv_reads.clear()
    sys.stdin = io.StringIO(request)
    return scope["observe"]()

def refused(fault, message):
    faults.add(fault)
    try:
        observe()
    except OSError:
        pass
    else:
        raise AssertionError(message)
    finally:
        faults.discard(fault)
    assert not handles, "Close all scoped handles when observation refuses: " + fault

sample = observe()
assert sample.get("launches") == [{"pid": 91, "image": IMAGE, "argv": ARGV, "children": [{"pid": 92, "workflow": [MARK]}]}], (
    "Report the launcher's native image and argv and its child's workflow root entries: " + repr(sample.get("launches"))
)
for read in [("read", 91, "image"), ("read", 91, "argv"), ("read", 92, "raw environ")]:
    assert read in events, "Read " + repr(read)
    own = [event for event in events if len(event) > 1 and event[1] == read[1]]
    for index, event in enumerate(own):
        if event == read:
            assert 0 < index < len(own) - 1 and own[index - 1] == own[index + 1] == ("live", read[1]), (
                "Confirm the creation time of the process around " + repr(read)
            )
for index, event in enumerate(events):
    if event == ("read", 91, "image"):
        # The creator's check that follows the next read would otherwise stand in for the launcher's own check.
        assert events[index - 1] == events[index + 1] == ("live", 91), (
            "Confirm the launcher's creation time immediately before and after its native image read: " + repr(events[index - 1:index + 2])
        )
assert not handles, "Close all scoped handles when observation completes"

refused("bump", "Refuse a launcher whose process changes inside its own argv read")
bumped = events.index(("read", 91, "argv"))
assert all(event == ("live", 91) for event in events[bumped + 1:] if event[0] != "close"), (
    "Refuse the changed launcher at its own argv read, before any later check or read"
)
epochs[91] -= 5

refused("zero image", "Refuse a launcher whose native image cannot be read, never falling back to its argv")
assert ("read", 91, "image") in events, "Read the native image of the launcher"

blocks[92] = "FABRAIK_WORKFLOW_ROOT=" + MARK + "\0fabraik_workflow_root=" + MARK + "\0"
assert len(observe()["launches"][0]["children"][0]["workflow"]) == 2, "Keep every workflow root entry of the raw block"

# Like psutil's parse_environ_block, read entries only up to the first empty one.
blocks[92] = "A=1\0FABRAIK_WORKFLOW_ROOT=" + MARK + "\0\0FABRAIK_WORKFLOW_ROOT=" + r"C:\stale" + "\0"
after_empty = observe()["launches"][0]["children"][0]["workflow"]
blocks[92] = "A=1\0\0FABRAIK_WORKFLOW_ROOT=" + MARK + "\0"
after_first = observe()["launches"][0]["children"][0]["workflow"]
blocks[92] = ONE_MARK
assert (after_empty, after_first) == ([MARK], []), (
    "Read entries only up to the first empty one: " + repr((after_empty, after_first))
)

refused("drift", "Refuse a launch fact that changes between the two reads")
`;
  const result = runWindowsObserver(fixture);
  if (!result) {
    t.skip('Python interpreter for the Windows observer fixture is missing');
    return;
  }
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

async function assertWindowsJobLauncherHoldsMain(t, executable) {
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);

  const tab = 'tbjob5';
  const project = space('spproject1', basename(root), [[tab, 'job 5']], null, root);
  const job = jobFixture({ root, spaces: [project], pages: [] });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };

  const address = 't5';
  const labels = { ...keptLabels(5, { session: SESSION, runStart: RUN_AT }), 'fabraik.workflow': localOid };
  const { entry, record } = keptTerminal(address, 5, 'live', labels);
  const launch = jobRunArgs(record.name, 5, tab, root);
  const name = win32.basename(executable);
  const argv = [executable, win32.join(root, 'scripts', 'coordinator.mjs'), 'launch-job', ...launch.slice(launch.indexOf('/usr/bin/env') + 1)];
  const cwd = win32.normalize(root);
  job.terminals.push({ ...entry, cwd, agent: name });
  job.details[address] = { ...record, cwd, argv, foreground: { name, pid: record.pid, cwd, argv } };

  let merges = 0;
  const git = (args) => {
    if (isFastForward(args)) merges += 1;
    return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  };
  const rootState = () => ({
    local: pinGit(root, 'rev-parse', 'refs/heads/main'),
    fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    status: pinGit(root, 'status', '--porcelain'),
  });
  const follow = () => followMain({
    root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
    platform: 'win32', localOid, fetchedOid,
  });

  assert.equal(await follow(), 7, job.lines.join('\n'));
  assert.equal(job.lines.length, 1);
  assertRootFollowReport(job.lines[0], /\bterminal t5\b/i);
  assert.equal(merges, 0);
  assert.deepEqual(rootState(), { local: localOid, fetched: fetchedOid, status: '' });

  assert.equal((await job.hc(['kill', address])).code, 0);
  job.lines.length = 0;
  assert.equal(await follow(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1);
  assertRootFollowReport(job.lines[0], ROOT_ADVANCED);
  assert.equal(merges, 1);
  assert.deepEqual(rootState(), { local: fetchedOid, fetched: fetchedOid, status: '' });
}

// new behaviour: Windows can expose the Node wrapper as the live foreground while its Claude child runs.
test('coordinator holds main for a live Windows job launcher before its worktree exists', (t) =>
  assertWindowsJobLauncherHoldsMain(t, WINDOWS_NODE));

// new behaviour: a portable Node executable can have a different Windows process image name.
test('coordinator holds main for a live Windows job launcher using portable Node', (t) =>
  assertWindowsJobLauncherHoldsMain(t, 'C:\\Tools\\Node\\node-portable.exe'));

test('ANTI-REGRESSION: a resumed Herdr job keeps its recorded workflow version', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);

  await t.test('a fresh start records local main in its argv mark and label', async (t) => {
    const root = workflowRepository(t);
    const main = pinGit(root, 'rev-parse', 'refs/heads/main');
    // origin/main is one reviewed commit ahead, with the newest snapshot in the store; local main stays the version.
    const ahead = advanceMain(root, 'ahead');
    pinGit(root, 'reset', '--hard', main);
    repairWorkflowSnapshot({ cwd: root, commit: ahead });
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    assert.equal(await job.start(5), 0, job.lines.join('\n'));
    assert.equal(job.runs().length, 1);
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, main));
    verifyWorkflowSnapshot({ cwd: root, commit: main, dir: pinnedRoot(root, main) });
  });

  await t.test('a resume after main moved keeps the recorded commit', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    const moved = advanceMain(root, 'moved');
    assert.notEqual(moved, recorded);
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels(recorded));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.equal(job.runs().length, 1);
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded));
  });

  await t.test('an argv mark and label that disagree are refused', async (t) => {
    const root = workflowRepository(t);
    const marked = pinGit(root, 'rev-parse', 'refs/heads/main');
    const labelled = advanceMain(root, 'labelled');
    for (const commit of [marked, labelled]) repairWorkflowSnapshot({ cwd: root, commit });
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, marked)]), workflowLabels(labelled));
    launchesReplacement(job, 't20', workflowLabels(labelled));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    assert.equal(job.lines.length, 1, job.lines.join('\n'));
    const [, cause] = job.lines[0].match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
    assert.ok(cause, `the refusal line: ${job.lines[0]}`);
    assert.match(cause, /workflow/i);
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
  });

  await t.test('a replacement carrying another workflow label is removed and its predecessor left untouched', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels('b'.repeat(40)));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
    assert.match(said, /fabraik\.workflow/);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'kill' || kind === 'rm').map(([kind, target]) => `${kind} ${target}`), ['kill t20', 'rm t20']);
    assert.ok(job.terminals.some(({ address }) => address === 't11'), 'the predecessor record is kept');
  });

  await t.test('a restored shell with an agreeing label resumes under it, and a lost label beside a pin mark is refused', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    advanceMain(root, 'moved');
    const restored = pinnedFixture(root);
    addKept(restored, 't11', 5, 'live', workflowLabels(recorded));
    launchesReplacement(restored, 't20', workflowLabels(recorded));
    assert.equal(await restored.start(5, resumeOptions('file')), 0, restored.lines.join('\n'));
    assert.deepEqual(launchedPin(restored.runs()[0]), launchedUnder(root, recorded));

    const lost = pinnedFixture(root);
    addRetained(lost, 't11', retainedArgv([pinMark(root, recorded)]), keptLabels(5));
    assert.equal(await lost.start(5, resumeOptions('file')), 1, lost.lines.join('\n'));
    assert.equal(lost.lines.length, 1, lost.lines.join('\n'));
    assert.match(lost.lines[0], unresumable(5, KEPT_SESSION, 't11'));
    assert.deepEqual(endsLaunchesOrRemoves(lost), []);
  });

  await t.test('a recorded commit that is not on the reviewed main is refused, and nothing is materialized or launched', async (t) => {
    const root = workflowRepository(t);
    // A readable commit on no branch: a child of main that origin/main never reached.
    const unreviewed = pinGit(root, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'unreviewed');
    const job = pinnedFixture(root);
    addKept(job, 't11', 5, 'live', workflowLabels(unreviewed));
    launchesReplacement(job, 't20', workflowLabels(unreviewed));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
    assert.ok(said.includes(unreviewed) && said.includes('origin/main') && said.includes('nothing was started'), said);
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
    assert.equal(existsSync(pinnedRoot(root, unreviewed)), false, 'no snapshot of the unreviewed commit is materialized');
  });

  await t.test('a proven pre-pin record records current main and says so', async (t) => {
    const root = workflowRepository(t);
    const main = advanceMain(root, 'current');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([]), keptLabels(5));
    launchesReplacement(job, 't20', workflowLabels(main));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, main));
    verifyWorkflowSnapshot({ cwd: root, commit: main, dir: pinnedRoot(root, main) });
    assert.ok(job.lines.some((line) => line.includes(main) && /workflow version/i.test(line)), `a line names the recorded main: ${job.lines.join('\n')}`);
  });

  await t.test('drift keeps the version and sends the recovery notice', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    writeFileSync(join(root, LANE_CONTRACT), '// a changed lane\n');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels(recorded));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded));
    const told = toldOf(job);
    assert.ok(told.split('\n').some((line) => line.includes(LANE_CONTRACT) && line.includes(recorded)), `the notice names the drifted contract and the kept version: ${told}`);
    // The withdrawal applies only while the pull request is still open: its step, from the sentence or clause that
    // names it up to the cleanup command, states a condition on the pull request being open.
    const notice = told.split('\n').find((line) => line.includes('Workflow drift') && line.includes('--undo')) ?? '';
    const withdraw = notice.indexOf('--undo');
    const withdrawStep = notice.slice(Math.max(notice.lastIndexOf(';', withdraw), notice.lastIndexOf('. ', withdraw)) + 1, notice.indexOf('merge-watch.mjs', withdraw));
    assert.ok(withdraw >= 0 && /\b(if|while|only|when)\b/i.test(withdrawStep) && /\bopen\b/i.test(withdrawStep), `the withdrawal is conditional on an open pull request: ${withdrawStep || told}`);
  });

  await t.test('a damaged or deleted snapshot is repaired before relaunch, and an unreadable commit is refused with the owner route', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (...words) => { logged.push(words.join(' ')); });
    for (const harm of ['damaged', 'deleted']) {
      const root = workflowRepository(t);
      const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
      repairWorkflowSnapshot({ cwd: root, commit: recorded });
      const canonical = pinnedRoot(root, recorded);
      writable(canonical);
      if (harm === 'damaged') {
        chmodSync(join(canonical, 'notes.txt'), 0o644);
        writeFileSync(join(canonical, 'notes.txt'), 'tampered\n');
      } else {
        rmSync(canonical, { recursive: true, force: true });
      }
      logged.length = 0;
      let intactAtLaunch;
      const job = pinnedFixture(root, () => {
        try {
          verifyWorkflowSnapshot({ cwd: root, commit: recorded, dir: canonical });
          intactAtLaunch = true;
        } catch (error) {
          intactAtLaunch = /** @type {Error} */ (error).message;
        }
      });
      addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
      launchesReplacement(job, 't20', workflowLabels(recorded));
      assert.equal(await job.start(5, resumeOptions('file')), 0, `${harm}: ${job.lines.join('\n')}`);
      assert.equal(intactAtLaunch, true, `${harm}: the snapshot verifies when the job relaunches`);
      assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded), harm);
      const printed = [...logged, ...job.lines].join('\n');
      assert.ok(printed.includes(canonical), `${harm}: the repaired path is printed: ${printed}`);
      if (harm === 'damaged') {
        assert.ok(existsSync(`${canonical}.damaged-1`), 'the damaged copy is kept');
        assert.ok(printed.includes(`${canonical}.damaged-1`), `the kept path is printed: ${printed}`);
      }
    }

    const root = workflowRepository(t);
    const unreadable = 'f'.repeat(40);
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, unreadable)]), workflowLabels(unreadable));
    launchesReplacement(job, 't20', workflowLabels(unreadable));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.includes(unreadable), `the refusal names the commit: ${said}`);
    assert.match(said, /draft/i, 'the owner route converts the pull request to draft');
    assert.match(said, /auto-merge/i, 'the owner route turns off auto-merge');
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
    assert.ok(!existsSync(pinnedRoot(root, unreadable)), 'no snapshot is written for an unreadable commit');
  });
});

// new behaviour: a Home job's waits are judged in its Home job worktree through its project, so its resumed prompt names
// both; a job of a repository's own coordinator keeps the plain --waits line.
test('ANTI-REGRESSION: coordinator home: a resumed Home job\'s prompt reads its waits through --project and its Home job worktree, and a non-Home job keeps today\'s prompt', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A non-Home job: card 5's kept session resumes under its recorded workflow version.
  const root = workflowRepository(t);
  const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
  repairWorkflowSnapshot({ cwd: root, commit: recorded });
  const plain = pinnedFixture(root);
  addKept(plain, 't11', 5, 'live', workflowLabels(recorded));
  launchesReplacement(plain, 't20', workflowLabels(recorded));
  assert.equal(await plain.start(5, resumeOptions('file')), 0, plain.lines.join('\n'));
  const [plainRun, ...plainMore] = plain.runs();
  assert.deepEqual(plainMore, [], plain.lines.join('\n'));
  assert.ok(plainRun.includes('--resume') && plainRun.includes(KEPT_SESSION), plainRun.join(' '));
  assert.equal(plainRun.at(-1), 'Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
    + '--waits 5 --herdr; if it still names show-me-first, ask again through your question menu with the answer I removed the marker. '
    + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
    + 'Otherwise carry on with card #5.');

  // A Home job: card 5's finished session of the enrolled project, bound to its repository, resumes from the Home.
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), run.join(' '));
  // The clone's own workflow contracts differ from the Home's version the job keeps, so the start appends its drift notice
  // after the prompt; the prompt is the text before it.
  const [prompt] = run.at(-1).split(' Workflow drift: ');
  assert.equal(prompt, 'Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
    + `--project enrolled --waits 5 --worktree ${join(home, 'worktrees', 'enrolled', 'job-5')} --herdr; if it still names show-me-first, `
    + 'ask again through your question menu with the answer I removed the marker. '
    + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
    + 'Otherwise carry on with card #5.');
});

// new behaviour: a Home under a folder whose name holds a space reaches board.mjs as one --worktree argument.
test('ANTI-REGRESSION: coordinator home: a resumed Home job\'s prompt quotes a worktree path the shell would split', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home with space', 'projects', 'enrolled'));
  const home = enrolledHome([enrolled]);
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  const [prompt] = run.at(-1).split(' Workflow drift: ');
  assert.ok(home.includes(' '), home);
  assert.ok(prompt.includes(` --worktree '${join(home, 'worktrees', 'enrolled', 'job-5')}' --herdr`), prompt);
});

test('ANTI-REGRESSION: a job whose session cannot be resumed is reported with its cause and no session starts', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Each failed check refuses before any kill or launch, naming the session, its cause and the record to remove.
  /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, string | undefined, string, string, RegExp][]} */
  const checks = [
    ['a missing transcript', (job) => addKept(job, 't11', 5, 'finished'), undefined, KEPT_SESSION, 't11', /transcript/i],
    ['a session label that is no v4 UUID', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { session: '11111111-1111-1111-8111-111111111111' })),
      'file', '11111111-1111-1111-8111-111111111111', 't11', /session/i],
    ['a session label that is a path', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { session: '../../../tmp/x' })), 'file', '../../../tmp/x', 't11', /session/i],
    ['a run start not in the RUN_START form', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { runStart: '2026-11-19T12:06:00.000Z' })),
      'file', KEPT_SESSION, 't11', /run ?start/i],
    ['a transcript that is a link', (job) => addKept(job, 't11', 5, 'live'), 'link', KEPT_SESSION, 't11', /link/i],
  ];
  for (const [label, arrange, transcript, id, address, cause] of checks) {
    const job = resumeFixture();
    arrange(job);
    assert.equal(await job.start(5, resumeOptions(transcript)), 1, `${label}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.length, 1, `${label}: ${job.lines.join('\n')}`);
    const [, said] = job.lines[0].match(unresumable(5, id, address)) ?? [];
    assert.ok(said, `${label} prints the refusal line: ${job.lines[0]}`);
    assert.match(said, cause, `${label} names its cause`);
    assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], `${label} ends, launches and removes nothing`);
  }

  // Records of card 5 carrying different sessions refuse, naming each record.
  const twins = resumeFixture();
  addKept(twins, 't11', 5, 'live');
  addKept(twins, 't12', 5, 'finished', keptLabels(5, { session: 'bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb' }));
  assert.equal(await twins.start(5, resumeOptions('file')), 1, twins.lines.join('\n'));
  assert.equal(twins.lines.length, 1, twins.lines.join('\n'));
  assert.match(twins.lines[0], /^Card 5's session .+ could not be resumed: .+; nothing was started\. hc rm .+ lets start begin card 5 as a new session\.$/);
  assert.match(twins.lines[0], /\bt11\b/);
  assert.match(twins.lines[0], /\bt12\b/);
  assert.deepEqual(twins.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), []);

  // A launch that fails, or a replacement whose labels differ, removes only the replacement and keeps the old record so a
  // later start tries again; nothing falls back to a fresh session.
  /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, string[], RegExp][]} */
  const launches = [
    ['hc run failing', (job) => { job.launch = { code: 1, stdout: '', stderr: 'name_taken: fabraik-job-5' }; }, [], /name_taken/],
    ['a replacement whose labels differ', (job) => launchesReplacement(job, 't20', keptLabels(5, { runStart: '2026-11-19T13:00:00Z' })), ['t20'], /./],
  ];
  const root = fabraikRepository(t);
  for (const [label, arrange, removed, cause] of launches) {
    const job = resumeFixture(root);
    addKept(job, 't11', 5, 'live');
    arrange(job);
    assert.equal(await job.start(5, resumeOptions('file')), 1, `${label}: ${job.lines.join('\n')}`);
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), `${label}: ${said}`);
    assert.match(said, cause, `${label} names its cause`);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'rm').map(([, target]) => target), removed, `${label} removes only the replacement`);
    assert.ok(job.terminals.some(({ address }) => address === 't11'), `${label} keeps the old record`);
    assert.equal(job.runs().length, 1, `${label} launches once`);
    assert.ok(job.runs().every((run) => run.includes('--resume') && !run.includes('--session-id')), `${label} starts no fresh session`);
    assert.doesNotMatch(said, /\bresuming\b/i);
  }
});

// A project space whose Coordinator tab holds the terminals `entries`, as `herdr-app ls` lists them.
const coordinatorListing = (terminals) => ({ spaces: [{ ...space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT),
  tabs: [{ id: 'tb1', name: '1', terminals: [] }, { id: 'tbc', name: 'Coordinator', terminals }] }] });
const listed = (...addresses) => addresses.map((terminal) => ({ terminal }));

const trackerWrites = (job) => job.tracker.log.calls.filter(([tool, verb, ...args]) => !(tool === 'pr' && verb === 'list')
  && !(tool === 'api' && verb === 'graphql' && args.some((arg) => arg.startsWith('query=') && !/^query=\s*mutation\b/.test(arg))));

function assertStartReadsOnly(job, reason) {
  assert.deepEqual({
    app: job.app.filter(([kind]) => kind !== 'ls'),
    terminals: job.calls.filter(([kind]) => !['ls', 'get'].includes(kind)),
    tracker: trackerWrites(job),
  }, { app: [], terminals: [], tracker: [] }, reason);
}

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

const codexExecutable = '/fixture/codex/0.173.0-alpha.4/codex';
// The preflight result every Codex job stub carries beside its executable: the release the preflight's source reported.
const CODEX_PREFLIGHT_FIXTURE = { release: '0.171.0', codexHome: '/home/fixture/.codex' };
const resumedPrompt = `${CODEX_BIND_FIRST} Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs --waits 5 --herdr; `
  + 'if it still names show-me-first, ask again through your question menu with the answer I removed the marker. '
  + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
  + `Otherwise carry on with card #5. ${CODEX_DELIVERY_GUIDANCE}`;
const codexJobRunArgs = (parent, runStart, thread, program = codexExecutable, choice) => ['run', '--bg', '--keep', '--parent', parent, '--outlive-parent',
  '--name', 'fabraik-job-5', '--cwd', ROOT, '--label', 'herdr.space=spproject1', '--label', 'herdr.tab=tbjob5',
  '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1', '--label', 'fabraik.card=5',
  '--label', 'fabraik.runtime=codex', '--label', `fabraik.codexhome=${CODEX_PREFLIGHT_FIXTURE.codexHome}`, ...(choice ? ['--label', `fabraik.model=${choice.model}`, '--label', `fabraik.effort=${choice.effort}`] : []),
  '--label', `fabraik.runstart=${runStart}`, '--json', '--', '/usr/bin/env',
  `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`,
  program, '--no-daemon', '--enable', 'default_mode_request_user_input',
  ...(thread ? ['resume', thread] : []), ...(choice ? ['-m', choice.model, '-c', `model_reasoning_effort=${choice.effort}`] : []),
  '--', thread ? resumedPrompt : CODEX_JOB_PROMPT(5)];
// A Codex job launch keeps the menu flag but carries no session hook setting.
const assertNoHookSetting = (runs, label) => {
  assert.ok(runs.length > 0, `${label}: a launch ran`);
  for (const args of runs) {
    assert.ok(!args.some((arg) => /hooks\.(?:Pre|Post)ToolUse|matcher="\^?request_user_input/.test(arg)), `${label}: no hook setting`);
  }
};

const nativeArgv = (command) => command.slice(command.indexOf('--') + 1);
const codex = liveRecord({ foreground: 'codex', argv: ['codex', '--no-daemon'], status: { state: 'working' }, foregroundPid: 100 });
/** @param {boolean} [restart] @param {[string, string][]} [tabs] @param {{ branches?: number[], pages?: unknown }} [tracker] */
const codexJobFixture = (restart = false, tabs = [['tbjob5', 'job 5']], {
  branches = restart ? [5] : [],
  pages = restart ? [leanBoardPage([issue(5, { status: 'In progress' })])] : READY_BOARD(),
} = {}) => {
  const receipts = new Map();
  let onLaunch = () => {};
  const job = jobFixture({ spaces: [space('spproject1', 'fabraik', tabs, null, ROOT)],
    pages, branches, onLaunch: () => onLaunch() });
  job.coordinatorAddresses = ['t90'];
  job.details.t90 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't90', cwd: ROOT };
  const record = (address, parent, runStart, argv, state, extra = {}) => {
    const labels = { 'herdr.space': 'spproject1', 'herdr.tab': 'tbjob5', 'fabraik.role': 'job', 'fabraik.space': 'spproject1',
      'fabraik.card': '5', 'fabraik.runtime': 'codex', 'fabraik.runstart': runStart, ...extra };
    const created_ms = 1795090122648 + Number.parseInt(address.slice(1), 36);
    const entry = { address, agent: 'codex', cwd: ROOT, name: 'fabraik-job-5', parent, state };
    const foreground = state === 'live' ? { name: 'codex', pid: codex.pid, argv, cwd: ROOT } : undefined;
    job.terminals.push(entry);
    job.details[address] = { ...entry, keep: true, created_ms, pid: codex.pid, argv, labels, foreground,
      status: state === 'live' ? { app: 'codex', state: 'working' } : null };
    return { version: 1, root: ROOT, repositoryId: 'R_1', card: 5, runStart, terminalAddress: address,
      terminalCreatedMs: created_ms, parentAddress: parent, threadId: KEPT_SESSION };
  };
  if (restart) receipts.set('t10', record('t10', 't90', KEPT_RUN, nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex')), 'finished'));
  const launch = (address, parent, runStart, alter = (receipt) => receipt, labels = {}) => {
    job.launch = { code: 0, stdout: JSON.stringify({ address }), stderr: '' };
    onLaunch = () => {
      const run = job.runs().at(-1);
      const homeLabel = run.find((word) => word.startsWith('fabraik.codexhome='));
      const launched = homeLabel ? { 'fabraik.codexhome': homeLabel.slice('fabraik.codexhome='.length) } : {};
      const receipt = record(address, parent, runStart, nativeArgv(run), 'live', { ...launched, ...labels });
      receipts.set(address, alter(receipt));
    };
  };
  /** @param {{ verifyExecutable?: () => void, [key: string]: unknown }} [options] */
  const start = ({ verifyExecutable = () => {}, ...options } = {}) => job.start(5, {
    parent: 't90',
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }), [], { branches }),
    checkCodexHooks: async ({ root }) => {
      job.calls.push(['<hooks>', root]);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {
        job.calls.push(['<verify-executable>']);
        verifyExecutable();
      } };
    },
    readCodexBinding: ({ root, address }) => {
      const receipt = receipts.get(address);
      const observed = typeof receipt === 'function' ? receipt() : receipt ?? null;
      job.calls.push(['<binding>', root, address, observed?.threadId ?? 'absent']);
      return observed;
    },
    capLock: async (work) => {
      job.calls.push(['<lock>']);
      try { return await work(); } finally { job.calls.push(['</lock>']); }
    },
    proveCodexProcess: codexProcessProof().prove,
    ...options,
  });
  return { job, launch, receipts, start };
};

// new behaviour
test('1127 starts the requested runtime in the same Herdr project tab', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const ready = (parentRuntime, savedRuntime, runtimes = ['claude', 'codex']) => {
    /** @type {Omit<ReturnType<typeof space>, 'tabs'> & {
     *   tabs: { id: string, name: string, terminals?: { terminal: string, pane: string }[] }[]
     * }} */
    const project = space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root);
    const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), project], pages: READY_BOARD() });
    if (parentRuntime === 'codex') job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: root };
    if (parentRuntime === 'antigravity') job.details.t0 = { ...agyRecord('idle'), address: 't0', cwd: root };
    const git = gitFor(settingsText({ runtimes, coordinator: { runtime: savedRuntime, model: 'sonnet', effort: 'high' } }), [], { root });
    const start = (choice = {}) => job.start(5, {
      git,
      checkCodexHooks: async () => ({
        status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => job.calls.push(['<verify-executable>']),
      }),
      readCodexBinding: () => null,
      ...choice,
    });
    return { job, project, start };
  };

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
    for (const mark of ['herdr.space=spproject1', 'herdr.tab=tbjob5', 'fabraik.space=spproject1', 'fabraik.card=5']) {
      assert.ok(labels.includes(mark), label + ' carries ' + mark);
    }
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
    [['label', 't11', 'fabraik.stopped='], ['send', 't11', 'Carry on with card #11.']]);
});

// Make the stop marker and the current Herdr records observable through the real start command.
function stoppedRuntimeFixture(root, foreground) {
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
  Object.assign(record.labels, { 'herdr.space': 'spproject1', 'fabraik.runstart': RUN_AT });
  const binding = { version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT, terminalAddress: 't15',
    terminalCreatedMs: record.created_ms, parentAddress: 't90', threadId: KEPT_SESSION };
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
    [['label', 't15', 'fabraik.stopped='], ['send', 't15', 'Carry on with card #5.']], purpose);
  assert.equal(job.details.t15.labels['fabraik.stopped'], '', purpose);
  assert.deepEqual(job.app.filter(([kind]) => kind !== 'ls'), [], purpose);
  assert.deepEqual(trackerWrites(job), [], purpose);
}

// new behaviour
test('1127 refuses conflicting stopped job runtime evidence', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const launch = {
    claude: nativeArgv(jobRunArgs('fabraik-job-5', 5, 'tbjob5', root)),
    codex: nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined)),
  };
  const git = gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root, branches: [5] });

  for (const { purpose, retained, foreground, requested, label, claudeSession = false, continued = false } of [
    { purpose: 'a Codex foreground contradicts retained Claude launch', retained: 'claude', foreground: 'codex', requested: 'codex' },
    { purpose: 'a Claude foreground contradicts retained Codex launch', retained: 'codex', foreground: 'claude', requested: 'claude' },
    { purpose: 'a Codex runtime label contradicts the Claude launch and foreground', retained: 'claude', foreground: 'claude', requested: 'claude', label: 'codex' },
    { purpose: 'matching explicit Claude', retained: 'claude', foreground: 'claude', requested: 'claude', continued: true },
    { purpose: 'matching explicit Codex', retained: 'codex', foreground: 'codex', requested: 'codex', label: 'codex', continued: true },
    { purpose: 'omitted runtime still continues the stopped job', retained: 'claude', foreground: 'claude', continued: true },
    { purpose: 'a Codex foreground contradicts the retained Claude session after the shell replaces its launch', retained: 'shell', foreground: 'codex', requested: 'codex', claudeSession: true },
  ]) {
    const { job, record } = stoppedRuntimeFixture(root, foreground);
    record.argv = retained === 'shell' ? ['/usr/bin/bash'] : launch[retained];
    if (claudeSession) Object.assign(record.labels, keptLabels(5, { session: SESSION, runStart: RUN_AT }), { 'fabraik.workflow': OID });
    record.foreground.argv = foreground === 'claude' ? ['claude', '--session-id', SESSION] : [codexExecutable, '--no-daemon'];
    record.status.app = foreground === 'claude' ? 'claude-code' : 'codex';
    if (label) record.labels['fabraik.runtime'] = label;
    await assertStoppedRuntimeChoice(job, purpose, requested ? { git, runtimeOverride: requested } : { git }, continued);
  }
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
        [['label', 't15', 'fabraik.stopped='], ['send', 't15', 'Carry on with card #5.']]),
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
  const freshArgs = codexJobRunArgs('t90', RUN_AT, undefined);
  const firstResume = codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION);
  const secondResume = codexJobRunArgs('t2', KEPT_RUN, KEPT_SESSION);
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
    const binding = job.calls.findIndex(([kind, root, address, thread]) => kind === '<binding>' && root === ROOT && address === replacement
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

  const fresh = codexJobFixture();
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  assert.deepEqual(effects(fresh.job), [freshArgs]);
  assertNoHookSetting(fresh.job.runs(), 'fresh launch');
  assertFinalVerification(fresh.job);
  assert.deepEqual(fresh.job.calls.filter(([kind]) => kind === '<hooks>'), [['<hooks>', ROOT]]);
  assert.deepEqual(preserved(fresh.job), ['t14g']);

  const recovery = codexJobFixture(true);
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
  recovery.job.details.t2 = { ...liveRecord({ foregroundPid: 100 }), address: 't2', cwd: ROOT };
  recovery.launch('t14j', 't2', KEPT_RUN);
  assert.equal(await recovery.start({ parent: 't2' }), 0, recovery.job.lines.join('\n'));
  assert.deepEqual(effects(recovery.job), [secondResume, ['rm', 't14h']]);
  assertNoHookSetting(recovery.job.runs(), 'second resume');
  assertCleanupOrder(recovery.job, 't14h', 't14j');
  assert.deepEqual(preserved(recovery.job), ['t14j', 't9']);

  const generationChanged = 'native Codex executable generation changed';
  const changedFresh = codexJobFixture(false, []);
  assert.equal(await changedFresh.start({ verifyExecutable: () => {
    const opened = changedFresh.job.app.findIndex(([kind, command]) => kind === 'do' && command === 'tab.new');
    assert.ok(opened >= 0 && changedFresh.job.app.slice(opened + 1).some(([kind]) => kind === 'ls'),
      'the new job tab is opened and confirmed before final verification');
    throw new Error(generationChanged);
  } }), 1, changedFresh.job.lines.join('\n'));
  assert.match(changedFresh.job.lines.join('\n'), new RegExp(generationChanged));
  assert.deepEqual(changedFresh.job.runs(), []);

  const changedResume = codexJobFixture(true);
  const kept = structuredClone(changedResume.job.details.t10);
  assert.equal(await changedResume.start({ verifyExecutable: () => {
    throw new Error(generationChanged);
  } }), 1, changedResume.job.lines.join('\n'));
  assert.match(changedResume.job.lines.join('\n'), new RegExp(generationChanged));
  assert.deepEqual(effects(changedResume.job), []);
  assert.deepEqual(preserved(changedResume.job), ['t10']);
  assert.deepEqual(changedResume.job.details.t10, kept);

  const untrusted = codexJobFixture(true);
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
    const refused = codexJobFixture(true);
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
    const refused = codexJobFixture(true);
    refused.launch('t11', 't90', KEPT_RUN, alter);
    assert.equal(await refused.start(), 1, `${reason}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(effects(refused.job), [firstResume], reason);
    assert.deepEqual(preserved(refused.job), ['t10', 't11'], reason);
  }

  const mismarked = codexJobFixture(true);
  mismarked.launch('t11', 't90', KEPT_RUN, (receipt) => {
    mismarked.job.details.t11.argv = mismarked.job.details.t11.argv.filter((arg) => arg !== 'FABRAIK_COORDINATED_JOB=1');
    mismarked.job.details.t11.foreground.argv = mismarked.job.details.t11.argv;
    return receipt;
  });
  assert.equal(await mismarked.start(), 1, mismarked.job.lines.join('\n'));
  assert.deepEqual(effects(mismarked.job), [firstResume], 'an acknowledgment cannot replace the native launch marks');
  assert.deepEqual(preserved(mismarked.job), ['t10', 't11']);

  const contested = codexJobFixture(true);
  contested.launch('t11', 't90', KEPT_RUN);
  let locks = 0;
  assert.equal(await contested.start({ capLock: (work) => {
    if (++locks === 2) contested.job.addJob('t20', 5, 'claude', 'working');
    return work();
  } }), 1, contested.job.lines.join('\n'));
  assert.ok(locks >= 2, 'the competing holder appears after the launch and before cleanup');
  assert.deepEqual(effects(contested.job), [firstResume]);
  assert.deepEqual(preserved(contested.job), ['t10', 't11', 't20']);

  const missingAddress = codexJobFixture(true);
  missingAddress.launch('t11', 't90', KEPT_RUN);
  missingAddress.job.launch.stdout = '{}';
  assert.equal(await missingAddress.start(), 1, missingAddress.job.lines.join('\n'));
  assert.deepEqual(effects(missingAddress.job), [firstResume], 'inventory cannot replace the address from this launch reply');
  assert.deepEqual(preserved(missingAddress.job), ['t10', 't11']);

  const ambiguous = codexJobFixture(true);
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

  const failed = codexJobFixture(true);
  failed.job.launch = { code: 1, stdout: '', stderr: 'native launch failed' };
  assert.equal(await failed.start(), 1, failed.job.lines.join('\n'));
  assert.match(failed.job.lines.join('\n'), /native launch failed/);
  assert.deepEqual(effects(failed.job), [firstResume]);
  assert.deepEqual(preserved(failed.job), ['t10']);
});

// Card 5's Codex claims on the board repository: an earlier one by `owner` at 11:50 and the current one at 12:11. A native
// claim history item is `claimReceipt(posted, prior)`: the completed claim command `command`, run in `cwd`, that posted
// `posted` after the comments `prior`, with the claim script's receipt lines as its output.
function codexClaimFixture() {
  const repo = `${BOARD_OWNER}/${BOARD_REPOSITORY}`;
  const issueUrl = `https://github.com/${repo}/issues/5`;
  const earlierClaim = { id: 'IC_prior', author: { login: 'owner' }, createdAt: '2026-11-19T11:50:00Z',
    url: `${issueUrl}#issuecomment-4123456788`, body: 'Claim: here, Codex, 2026-11-19T11:50Z' };
  const claim = { id: 'IC_current', author: { login: 'owner' }, createdAt: '2026-11-19T12:11:00Z',
    url: `${issueUrl}#issuecomment-4123456789`, body: 'Claim: here, Codex, 2026-11-19T12:11Z' };
  const claimLine = ({ createdAt, url, body }, index) => JSON.stringify(['claim', index + 1, 'owner', createdAt, url, body]);
  const claimReceipt = (posted, prior, { cwd = ROOT, command = "/usr/bin/bash -lc 'node scripts/board-claim.mjs 5 --intake intake.txt --runtime Codex'" } = {}) => ({
    turnId: `turn-${posted.id}`,
    startedAtMs: Date.parse(posted.createdAt) - 1000,
    completedAtMs: Date.parse(posted.createdAt) + 1000,
    item: {
      type: 'commandExecution', id: `command-${posted.id}`, cwd, status: 'completed', exitCode: 0,
      command,
      aggregatedOutput: [
        'before: ["state","OPEN"]',
        'before: ["assignees",[]]',
        ...prior.map((comment, index) => `before: ${claimLine(comment, index)}`),
        `before: ["comments",${prior.length}]`,
        'before: ["board","Ready"]',
        'before: ["boards",1]',
        'wrote: ["column","In progress"]',
        'wrote: ["assignee","@me"]',
        `wrote: ${JSON.stringify(['claim', posted.body, posted.url])}`,
        'after: ["state","OPEN"]',
        'after: ["assignees",["owner"]]',
        ...[...prior, posted].map((comment, index) => `after: ${claimLine(comment, index)}`),
        `after: ["comments",${prior.length + 1}]`,
        `outcome: Free: the session's own claim, comment ${prior.length + 1} at ${posted.url}, is the first new claim, so it holds the card`,
        '',
      ].join('\n'),
    },
  });
  return { repo, issueUrl, earlierClaim, claim, claimReceipt };
}

test('929 repairs a Codex stale claim only for its verified current parent', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { repo, issueUrl, earlierClaim, claim, claimReceipt } = codexClaimFixture();
  const laterClaim = { ...claim, id: 'IC_later', createdAt: '2026-11-19T12:12:00Z', url: `${issueUrl}#issuecomment-4123456790`,
    body: 'Claim: here, Codex, 2026-11-19T12:12Z' };
  const replacementClaim = { ...laterClaim, createdAt: '2026-11-19T12:31:00Z', body: 'Claim: here, Codex, 2026-11-19T12:31Z' };
  const history = [claimReceipt(claim, [earlierClaim])];
  const removeAssignee = ['issue', 'edit', '5', '--remove-assignee', 'owner'];
  const moveReady = ['project', 'item-edit', '--id', 'PVTI_5', '--project-id', 'PVT_fixture',
    '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-ready'];
  const staleClaim = ({ parent = 't90', items = history, ready = false, trackerChanged = false, herdrChanged = false,
    afterLaunch = '', sourceAppears = false } = {}) => {
    let status = ready ? 'Ready' : 'In progress';
    let assignees = ready ? [] : ['owner'];
    let evidence = ready ? [earlierClaim] : [earlierClaim, claim];
    let itemId = 'PVTI_5';
    let commentReads = 0;
    const branches = [];
    const { job, start, launch } = codexJobFixture(true, undefined, { branches, pages: () => {
      job.calls.push(['<board>', status, itemId]);
      return [leanBoardPage([leanNode({ id: itemId, title: 'Card 5', status, content: { __typename: 'Issue', number: 5, assignees } })])];
    } });
    job.coordinatorAddresses = [parent];
    job.details[parent] = { ...job.details.t90, address: parent };
    const publishReplacementClaim = (verified) => {
      status = 'In progress';
      assignees = ['owner'];
      if (verified) items = [...items, claimReceipt(replacementClaim, evidence)];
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
        return root === ROOT && threadId === KEPT_SESSION ? structuredClone(items) : [];
      },
    });
    const writes = () => trackerWrites(job).filter(([tool, verb]) => !(tool === 'issue' && verb === 'view'));
    return { job, run, writes, original };
  };

  const resumed = codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION);
  const terminalWrites = (job) => job.calls.filter(([kind]) => !['ls', 'get'].includes(kind) && !kind.includes('<'));
  const replacementBoundAt = (job) => job.calls.findIndex(([kind, root, address, thread]) => kind === '<binding>' && root === ROOT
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
  const historyAt = beforeRepair.findIndex(([kind, root, thread]) => kind === '<claim-history>' && root === ROOT && thread === KEPT_SESSION);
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

  const quoted = claimReceipt(claim, [earlierClaim]);
  quoted.item.command = `/usr/bin/bash -lc 'node scripts/board-claim.mjs 5 --intake intake.txt --runtime "Codex"'`;
  for (const { name, items } of [
    { name: 'accepts the quoted operational Codex runtime', items: [quoted] },
    { name: 'ignores a successful claim from an earlier launch', items: [claimReceipt(earlierClaim, []), ...history] },
  ]) {
    await t.test(name, async () => {
      const { job, run, writes } = staleClaim({ items });
      assert.equal(await run(), 0, job.lines.join('\n'));
      assert.deepEqual(writes(), [removeAssignee, moveReady]);
      assert.deepEqual(terminalWrites(job), [resumed, ['rm', 't10']]);
    });
  }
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

// One wake over `listing` and the `hc get` records `records` by address; its exit code, output and the calls of both fakes.
async function woke({ listing, records = {}, jobQuestion = false }) {
  const app = [];
  const hcCalls = [];
  const lines = [];
  const code = await wakeCoordinator({ root: ROOT, ...{ jobQuestion }, herdrApp: herdrAppFor(listing, app), hc: hcFor(records, hcCalls), print: (line) => lines.push(line) });
  return { code, hcCalls, sends: hcCalls.filter(([kind]) => kind === 'send'), said: lines.join('\n') };
}

test('1126 a published job question wakes only its local Coordinator', async () => {
  const active = (state) => ({ ...liveRecord({
    foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: { state },
  }), cwd: ROOT });
  // t8 was the original coordinator. A working replacement t9 is still the sole local recipient.
  const local = coordinatorListing(listed('t8', 't9'));
  const another = { ...withCoordinator(space('spother', 'other', [], null, '/srv/projects/other'), ['t20']),
    tabs: [{ id: 'tbother', name: 'Coordinator', terminals: listed('t20') }] };
  const remote = { id: 'spremote', name: 'remote', machine: 'laptop', folder: ROOT,
    tabs: [{ id: 'tbremote', name: 'Coordinator', terminals: listed('t30') }] };
  const listing = { spaces: [...local.spaces, another, remote] };
  const notify = (replacement, original = liveRecord({ state: 'finished' })) => woke({
    listing, jobQuestion: true, records: { t8: original, t9: replacement, t20: active('working'), t30: active('working') },
  });

  const sent = await notify(active('working'));
  assert.deepEqual(sent.sends, [['send', 't9', 'A job is waiting for an answer in the queue.']], sent.said);
  for (const result of [await notify(active('blocked')), await notify(active('working'), active('working'))]) {
    assert.deepEqual(result.sends, [], 'blocked or ambiguous targets get no input: ' + result.said);
  }
});

test('coordinator wake types the fixed line into an idle Claude coordinator without force', async () => {
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord() } });
  assert.equal(woken.code, 0, woken.said);
  assert.deepEqual(woken.sends, [['send', 't9', 'A card moved to Ready.']]);
});

test('929 wakes a Codex coordinator only when it can receive the notice', async () => {
  const codex = (state) => liveRecord({
    foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100,
    status: state === null ? null : { state },
  });
  const notice = 'A card moved to Ready.';
  const wakeOne = (state) => woke({ listing: coordinatorListing(listed('t9')), records: { t9: codex(state) } });
  for (const state of ['idle', 'done', 'working']) {
    const result = await wakeOne(state);
    assert.equal(result.code, 0, `${state}: ${result.said}`);
    assert.deepEqual(result.sends, [['send', 't9', notice]], state);
  }
  const refusedStates = [
    { state: null, cause: /still starting/ },
    { state: 'blocked', cause: /asking the owner/ },
    { state: 'error', cause: /\berror\b/ },
    { state: 'unknown-status', cause: /\bunknown-status\b/ },
  ];
  for (const { state, cause } of refusedStates) {
    const result = await wakeOne(state);
    assert.deepEqual(result.sends, [], result.said);
    assert.match(result.said, cause);
  }

  const wakePair = (other) => woke({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: codex('done'), t8: other } });
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  for (const other of [codex('idle'), starting]) {
    const ambiguous = await wakePair(other);
    assert.deepEqual(ambiguous.sends, [], ambiguous.said);
    assert.match(ambiguous.said, /ambiguous|more than one/i);
  }

  const claude = await wakePair(liveRecord());
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(claude.sends, [['send', 't8', notice]]);
  const blockedClaude = await wakePair(liveRecord({ status: { state: 'blocked' } }));
  assert.equal(blockedClaude.code, 4, blockedClaude.said);
  assert.deepEqual(blockedClaude.sends, []);
  assert.match(blockedClaude.said, /t8 is asking the owner/);
});

test('coordinator wake sends nothing to a coordinator asking the owner', async () => {
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord({ status: { state: 'blocked' } }) } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /asking the owner/);
});

test('coordinator wake sends nothing to a coordinator still starting', async () => {
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: starting } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /still starting/);
});

test('coordinator wake sends nothing to a tab that holds only a shell', async () => {
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: shell } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /No coordinator is running Claude/);
});

test('coordinator wake exits 4 where the project has no Coordinator tab', async () => {
  const woken = await woke({ listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.hcCalls, []);
});

test('coordinator wake exits 1 and sends nothing where the Coordinator tab lists terminals it cannot read', async () => {
  const woken = await woke({ listing: coordinatorListing({}) });
  assert.equal(woken.code, 1);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /terminals this command does not read/);
});

// One relay of the panel line over `listing` and the `hc get` records `records` by address: its result and the sends.
/** @param {{ listing: object, records?: Record<string, unknown> }} scene */
async function relayed({ listing, records = {} }) {
  const hcCalls = [];
  const result = await relayToCoordinator({ root: ROOT, herdrApp: herdrAppFor(listing, []), hc: hcFor(records, hcCalls), line: PANEL_LINE });
  return { ...result, sends: hcCalls.filter(([kind]) => kind === 'send') };
}
const PANEL_LINE = `Queue panel answer for card #27: job/27 at ${'a'.repeat(40)} ${'b'.repeat(40)}: yes`;

test('relay sends the panel line only to the one receptive coordinator terminal and sends nothing to a blocked, starting, missing or doubled coordinator', async () => {
  const codex = (state) => liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: state === null ? null : { state } });
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const one = (record) => ({ listing: coordinatorListing(listed('t9')), records: { t9: record } });
  const two = (first, second) => ({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: first, t8: second } });
  for (const [why, scene] of /** @type {[string, { listing: object, records?: Record<string, unknown> }][]} */ ([
    ['an idle Claude Code coordinator', one(liveRecord())],
    ['an idle Codex coordinator', one(codex('idle'))],
    ['a Codex coordinator that is done', one(codex('done'))],
  ])) {
    const result = await relayed(scene);
    assert.equal(result.code, 0, `${why}: ${result.message}`);
    assert.deepEqual(result.sends, [['send', 't9', PANEL_LINE]], `${why}: the one line is sent to it`);
  }
  for (const [why, scene] of /** @type {[string, { listing: object, records?: Record<string, unknown> }][]} */ ([
    ['a Claude Code coordinator asking the owner', one(liveRecord({ status: { state: 'blocked' } }))],
    ['a working Codex coordinator', one(codex('working'))],
    ['a Codex coordinator still starting', one(codex(null))],
    ['a coordinator still starting', one(starting)],
    ['a Coordinator tab holding only a shell', one(shell)],
    ['a project with no Coordinator tab', { listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] } }],
    ['two idle Claude Code coordinators', two(liveRecord(), liveRecord())],
    ['an idle Codex and an idle Claude Code coordinator', two(codex('idle'), liveRecord())],
  ])) {
    const result = await relayed(scene);
    assert.equal(result.code, 4, `${why}: ${result.message}`);
    assert.deepEqual(result.sends, [], `${why}: nothing is sent`);
    assert.match(result.message, /^[^\n]+$/, `${why}: one line says why`);
  }
});

// new behaviour: a mismatched terminal record cannot authorize a relay.
test('relay refuses a record for a different coordinator terminal', async () => {
  const result = await relayed({
    listing: coordinatorListing(listed('t9')),
    records: { t9: { ...liveRecord(), address: 't8' } },
  });
  assert.deepEqual(result.sends, []);
  assert.equal(result.code, 1);
  assert.match(result.message, /\bt9\b/);
  assert.match(result.message, /\bt8\b/);
});

// new behaviour: an agy started directly, whose foreground is the terminal's own process, is a running Coordinator
test('1211 a live agy Coordinator started directly counts as running and is never replaced', async () => {
  const direct = liveRecord({ foreground: 'agy', argv: ['agy', '--mode', 'auto', '--model', 'gemini-4-neon-high', '--effort', 'medium', '-i', 'prompt'],
    status: { app: 'antigravity', state: 'idle' }, pid: 100, foregroundPid: 100 });
  for (const text of [settingsText(), ANTIGRAVITY_SETTING]) {
    const there = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: direct }, text });
    assert.equal(there.code, 5, there.said);
    assert.match(there.said, /tbc/);
    assert.deepEqual(there.app, [['ls']], 'no tab is opened or closed');
    assert.deepEqual(there.hcCalls.filter(([kind]) => kind !== 'get'), [], 'nothing is killed or sent');
  }
});

test('1211 wakes an Antigravity Coordinator only at the statuses it can receive', async () => {
  for (const jobQuestion of [false, true]) {
    const notice = jobQuestion ? 'A job is waiting for an answer in the queue.' : 'A card moved to Ready.';
    for (const state of ['idle', 'done', 'working']) {
      const result = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) }, jobQuestion });
      assert.equal(result.code, 0, `${state}: ${result.said}`);
      assert.deepEqual(result.sends, [['send', 't9', notice]], state);
    }
    for (const state of ['blocked', null]) {
      const result = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) }, jobQuestion });
      assert.equal(result.code, 4, `${state}: ${result.said}`);
      assert.deepEqual(result.sends, [], `${state}: nothing is sent`);
    }
    const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
    for (const other of [agyRecord('idle'), starting]) {
      const ambiguous = await woke({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: agyRecord('done'), t8: other }, jobQuestion });
      assert.equal(ambiguous.code, 4, ambiguous.said);
      assert.deepEqual(ambiguous.sends, [], ambiguous.said);
      assert.match(ambiguous.said, /ambiguous|more than one/i);
    }
  }
});

test('1211 relays a panel answer to an idle or done Antigravity Coordinator only', async () => {
  for (const state of ['idle', 'done']) {
    const result = await relayed({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) } });
    assert.equal(result.code, 0, `${state}: ${result.message}`);
    assert.deepEqual(result.sends, [['send', 't9', PANEL_LINE]], state);
  }
  for (const state of ['working', 'blocked']) {
    const result = await relayed({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) } });
    assert.equal(result.code, 4, `${state}: ${result.message}`);
    assert.deepEqual(result.sends, [], `${state}: nothing is sent`);
    assert.match(result.message, /^[^\n]+$/, `${state}: one line says why`);
    assert.match(result.message, new RegExp(`its status is "${state}"`), `${state}: names its status, not a start`);
  }
});

test('1211 a Codex or Antigravity Coordinator whose Herdr status names another program takes no wake or answer', async () => {
  const mismatched = [
    ['an agy foreground with a Claude Code status', liveRecord({ foreground: 'agy', argv: ['/usr/bin/env', 'agy'], status: { app: 'claude-code', state: 'idle' } })],
    ['a codex foreground with an Antigravity status', liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: { app: 'antigravity', state: 'idle' } })],
  ];
  for (const [why, record] of mismatched) {
    const scene = { listing: coordinatorListing(listed('t9')), records: { t9: record } };
    for (const jobQuestion of [false, true]) {
      const woken = await woke({ ...scene, jobQuestion });
      assert.equal(woken.code, 4, `${why}: ${woken.said}`);
      assert.deepEqual(woken.sends, [], `${why}: no wake is sent`);
    }
    const answered = await relayed(scene);
    assert.equal(answered.code, 4, `${why}: ${answered.message}`);
    assert.deepEqual(answered.sends, [], `${why}: no answer is sent`);
    assert.match(answered.message, /^[^\n]+$/, `${why}: one line says why`);
  }
});

test('1211 an Antigravity terminal that is not live is not running, and a Claude Coordinator is woken beside a running one', async () => {
  const stopped = liveRecord({ foreground: 'agy', argv: ['/usr/bin/env', 'agy'], status: { app: 'antigravity', state: 'idle' }, state: 'finished' });
  const replaced = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: stopped }, text: ANTIGRAVITY_SETTING });
  assert.equal(replaced.code, 0, replaced.said);

  const both = await woke({ listing: coordinatorListing(listed('t8', 't9')), records: { t8: liveRecord({ status: { state: 'idle' } }), t9: agyRecord('idle') } });
  assert.equal(both.code, 0, both.said);
  assert.deepEqual(both.sends, [['send', 't8', 'A card moved to Ready.']]);
});

const closes = (app) => app.filter(([kind, command]) => kind === 'do' && command === 'tab.close');
const newTabs = (app) => app.filter(([kind, command]) => kind === 'do' && command === 'tab.new');

test('coordinator open replaces a Coordinator tab in which nothing runs', async () => {
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const replaced = await opened({ listing: coordinatorListing(listed('t8', 't9')), records: { t8: liveRecord({ state: 'finished' }), t9: shell } });
  assert.equal(replaced.code, 0, replaced.said);
  assert.deepEqual(replaced.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.close'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(closes(replaced.app)[0]), { id: 'tbc' });
  assert.equal(flagsOf(newTabs(replaced.app)[0]).name, 'Coordinator');
  assert.match(replaced.said, /Replaced the Coordinator tab tbc, in which nothing ran\./);
});

test('929 reopens a sole stopped Coordinator tab in its existing space', async () => {
  const codexArgv = ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('owner')];
  for (const outcome of ['replaced', 'launch failed', 'close failed', 'old tab changed', 'old terminal running']) {
    const listing = withCoordinator(space('spproject1', 'fabraik', [], null, ROOT));
    const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash', '-i'], status: null, foregroundPid: 100 });
    const records = { t0: shell, t1: shell };
    const app = [];
    const lines = [];
    const herdrApp = async (args) => {
      app.push(args);
      if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces: [listing] }), stderr: '' };
      if (args[1] === 'tab.new') {
        if (outcome === 'launch failed') return { code: 1, stdout: '', stderr: 'native launch failed' };
        const { argv } = flagsOf(args);
        listing.tabs.push({ id: 'tbnew', name: 'Coordinator', terminals: listed('tnew') });
        records.tnew = liveRecord({ foreground: 'codex', argv, foregroundPid: 100, status: null });
        if (outcome === 'old tab changed') listing.tabs[0].terminals = listed('t1');
        if (outcome === 'old terminal running') records.t0 = liveRecord();
        return { code: 0, stdout: '{"space":"spproject1","tab":"tbnew","terminal":"tnew"}', stderr: '' };
      }
      assert.equal(args[1], 'tab.close');
      // In Herdr a last-tab close delegates to space.close and needs confirmation.
      if (listing.tabs.length === 1) return { code: 1, stdout: '', stderr: 'space.close needs confirmation' };
      if (outcome === 'close failed') return { code: 1, stdout: '', stderr: 'native close failed' };
      listing.tabs = listing.tabs.filter(({ id }) => id !== flagsOf(args).id);
      return { code: 0, stdout: '{}', stderr: '' };
    };
    const code = await openCoordinator({ root: ROOT, login: 'owner', runtimeOverride: 'codex', platform: 'linux',
      git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude' } }), []),
      herdrApp, hc: hcFor(records, []), capLock: (work) => work(), print: (line) => lines.push(line) });

    const said = lines.join('\n');
    assert.equal(code, outcome === 'replaced' ? 0 : 1, `${outcome}: ${said}`);
    assert.deepEqual(newTabs(app).map(flagsOf), [{ space: 'spproject1', name: 'Coordinator', folder: ROOT, argv: codexArgv }], outcome);
    const shouldClose = outcome === 'replaced' || outcome === 'close failed';
    assert.deepEqual(closes(app).map(flagsOf), shouldClose ? [{ id: 'tbc' }] : [], outcome);
    assert.deepEqual(app.filter(([kind]) => kind === 'do').map(([, command]) => command),
      shouldClose ? ['tab.new', 'tab.close'] : ['tab.new'], outcome);
    assert.deepEqual(listing.tabs.map(({ id }) => id),
      outcome === 'replaced' ? ['tbnew'] : outcome === 'launch failed' ? ['tbc'] : ['tbc', 'tbnew'], outcome);
    if (shouldClose) {
      const created = app.indexOf(newTabs(app)[0]);
      const closing = app.indexOf(closes(app)[0]);
      assert.ok(app.slice(created + 1, closing).some(([kind]) => kind === 'ls'), 'read back the same space before closing');
    }
    if (outcome === 'launch failed') {
      assert.match(said, /native launch failed/);
    } else if (outcome !== 'replaced') {
      assert.match(said, /\bopened\b/i, outcome);
      assert.doesNotMatch(said, /\bnot opened\b/i, outcome);
      assert.match(said, /\btbc\b/, outcome);
      if (outcome === 'close failed') assert.match(said, /native close failed/);
    }
  }
});

test('929 recognizes the stopped native Herdr Coordinator shell', async () => {
  // Herdr keeps its original launch argv after the wrapper execs an interactive shell at the same PID.
  const bash = '/usr/bin/bash';
  const launchArgv = [bash, '-ic', '"$@"; exec "$0" -i', bash, ...argvFor('opus', 'medium', 'owner')];
  const wrapper = liveRecord({ foreground: 'bash', argv: launchArgv, status: null, foregroundPid: 100 });
  const shell = { ...wrapper, foreground: { ...wrapper.foreground, argv: [bash, '-i'] } };
  const listing = coordinatorListing(listed('t9'));
  const replaced = await opened({ listing, records: { t9: shell } });
  assert.equal(replaced.code, 0, replaced.said);
  assert.deepEqual(closes(replaced.app).map(flagsOf), [{ id: 'tbc' }]);
  assert.equal(newTabs(replaced.app).length, 1);

  for (const { kind, record } of [
    { kind: 'wrapper still running', record: { ...wrapper, foreground: { ...wrapper.foreground, argv: launchArgv } } },
    { kind: 'child process', record: { ...shell, foreground: { ...shell.foreground, pid: 101 } } },
    { kind: 'active status', record: { ...shell, status: { state: 'working' } } },
    { kind: 'different live task', record: { ...shell, foreground: { ...shell.foreground, argv: [bash, '-c', 'other-task'] } } },
    { kind: 'unreadable foreground', record: { ...shell, foreground: { ...shell.foreground, argv: [] } } },
  ]) {
    const kept = await opened({ listing, records: { t9: record } });
    assert.notEqual(kept.code, 0, kind);
    assert.deepEqual(kept.app, [['ls']], kind);
    if (kind === 'unreadable foreground') assert.match(kept.said, /hc get t9/);
  }
});

// The project folder and Node executable of the Windows cases; a project space at `folder` with no Coordinator tab; and a project
// space at the Windows folder whose Coordinator tab holds `terminals`.
const WINDOWS_ROOT = 'C:\\r';
const WINDOWS_NODE = 'C:\\Program Files\\nodejs\\node.exe';
const windowsSpace = (folder = WINDOWS_ROOT) => ({ spaces: [space('spproject1', 'r', [['tb1', '1']], null, folder)] });
const windowsListing = (terminals) => {
  const listing = coordinatorListing(terminals);
  listing.spaces[0].folder = WINDOWS_ROOT;
  return listing;
};
// `hc get --json` records recorded on Windows, labelled with this fixture's space and tab: a coordinator running through Herdr's
// PowerShell wrapper, the same wrapper after its program exited to the `-NoExit` shell, and a Coordinator tab Herdr restored after a restart.
const WINDOWS_RUNNING = JSON.parse(String.raw`{"address":"t5","argv":["powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner' '--model' 'opus' '--effort' 'medium'"],"cols":120,"created_ms":1795726188608,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\Program Files\\nodejs\\node.exe","C:\\r\\scripts\\coordinator.mjs","launch","--runtime","claude","--login","owner","--model","opus","--effort","medium"],"cwd":"C:\\Users\\tester","name":"node.exe","pid":6080},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / probe-claude"},"name":null,"notify":true,"parent":null,"pid":5180,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"claude","turn":0}`);
const WINDOWS_EXITED = JSON.parse(String.raw`{"address":"t6","argv":["powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'"],"cols":120,"created_ms":1795726203733,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'"],"cwd":"C:\\Users\\tester","name":"powershell.exe","pid":3220},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / probe-exited"},"name":null,"notify":true,"parent":null,"pid":3220,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"Administrator: C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","turn":0}`);
const WINDOWS_RESTORED = JSON.parse(String.raw`{"address":"t1","argv":["powershell.exe","-NoExit","-Command","$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }"],"cols":120,"created_ms":1795725665994,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","-NoExit","-Command","$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }"],"cwd":"C:\\Users\\tester","name":"powershell.exe","pid":5124},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / 1"},"name":null,"notify":true,"parent":null,"pid":5124,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"Administrator: C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","turn":0}`);

// new behaviour: on Windows the Coordinator tab runs this Node through the coordinator command's launch, with no prompt in its argv
test('on Windows the coordinator opens a tab that runs the launch command with the settings model and effort', async () => {
  const listing = windowsSpace();
  const claude = await opened({ listing, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE,
    text: settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }) });
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(newTabs(claude.app).map(flagsOf), [{ space: 'spproject1', name: 'Coordinator', folder: 'C:\\r',
    argv: ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner',
      '--model', 'sonnet', '--effort', 'high'] }]);

  const codex = await opened({ listing, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE,
    text: settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } }) });
  assert.equal(codex.code, 0, codex.said);
  assert.deepEqual(newTabs(codex.app).map((args) => flagsOf(args).argv),
    [['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'codex', '--login', 'owner']]);
});

// new behaviour: Herdr lists a Windows space's folder with forward slashes, which is still the project's folder
test("on Windows the coordinator opens its tab in the project's space where Herdr lists that space's folder with forward slashes", async () => {
  const opens = await opened({ listing: windowsSpace('C:/r'), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(opens.code, 0, opens.said);
  assert.deepEqual(opens.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.new']]);
  assert.equal(flagsOf(newTabs(opens.app)[0]).space, 'spproject1');
});

test("on Windows the coordinator reads the Coordinator tab of the project's space that Herdr lists with forward slashes", async () => {
  const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, 'C:/r'), ['t5']);
  const read = await coordinatorTerminals({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []),
    hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
  assert.equal(read.space?.id, 'spproject1');
  assert.deepEqual(read.terminals.map(({ address, running }) => ({ address, running })), [{ address: 't5', running: true }]);
});

// A Windows project whose git prints its worktrees with forward slashes: the main worktree and the detached job worktrees at `paths`.
const forwardSlashJobs = (paths, cards) => {
  const windowsRoot = 'C:\\ft\\repo';
  const job = jobFixture({ root: windowsRoot, spaces: [space('spproject1', 'repo', [['tb1', '1']], null, windowsRoot)],
    pages: [leanBoardPage(cards.map((card) => issue(card, { status: 'In progress' })))] });
  const git = gitFor(settingsText(), [], { root: 'C:/ft/repo', registered: paths.map((path) => ({ path })) });
  return { job, unfinished: () => job.unfinished({ root: windowsRoot, platform: 'win32', git }) };
};

test("on Windows the unfinished jobs check reads git's forward-slash worktree paths in both job layouts", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, unfinished } = forwardSlashJobs(['C:/ft/repo/.claude/worktrees/job-7', 'C:/ft/jobs/8'], [7, 8]);
  assert.equal(await unfinished(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 2, job.lines.join('\n'));
  assert.match(job.lines[0], /^#7 continue: /);
  assert.match(job.lines[1], /^#8 continue: /);
});

test('on Windows a job terminal whose Herdr folder uses forward slashes is matched to its backslash worktree', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, unfinished } = forwardSlashJobs(['C:/ft/jobs/8'], [8]);
  job.addJob('t8', 8, 'claude', 'working');
  job.terminals[0].cwd = 'C:/FT/jobs/8/src';
  job.details.t8.cwd = 'C:/FT/jobs/8/src';
  job.details.t8.labels = {};
  assert.equal(await unfinished(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1, job.lines.join('\n'));
  assert.match(job.lines[0], /^#8 running: terminal t8$/);
});

test("on Windows the unfinished-jobs list reads job tabs of the project's space that Herdr lists with forward slashes", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = jobFixture({ spaces: [space('spproject1', 'r', [['tb1', '1']], null, 'C:/r')], pages: [leanBoardPage([issue(6, { status: 'In progress' })])], branches: [6] });
  job.addJob('t6', 6, 'claude', 'working');
  assert.equal(await job.unfinished({ root: WINDOWS_ROOT, platform: 'win32' }), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1, job.lines.join('\n'));
  assert.match(job.lines[0], /^#6 running: terminal t6$/);
});

// new behaviour: an empty or relative folder is resolved against no directory, so it is no project's root, however the command's
// working directory sits against the root
test('on Windows the coordinator matches no space whose listed folder is empty, relative or the current directory', async () => {
  const here = process.cwd();
  for (const [folder, root] of [['', here], ['.', here], ['sub', `${here}/sub`], ['..\\r', `${here}/../r`]]) {
    const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, folder), ['t5']);
    const read = await coordinatorTerminals({ root, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []), hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
    assert.equal(read.space, undefined, `${JSON.stringify(folder)} against ${root}`);
    assert.deepEqual(read.terminals, [], JSON.stringify(folder));
  }
});

test('on Linux the coordinator matches a project space only by its exact folder', async () => {
  const listing = space('spproject1', 'r', [['tb1', '1']], null, '/srv//r');
  const read = await coordinatorTerminals({ root: '/srv/r', platform: 'linux', herdrApp: herdrAppFor({ spaces: [withCoordinator(listing, ['t5'])] }, []), hc: hcFor({ t5: liveRecord() }, []) });
  assert.equal(read.space, undefined);
  assert.deepEqual(read.terminals, []);
});

// new behaviour: Herdr wraps a Windows tab's argv in single-quoted PowerShell, so a path holding a single quote is refused before any tab
test('on Windows the coordinator refuses a Node or project path holding a single quote before opening any tab', async () => {
  const quotedRoot = "C:\\o'r";
  const byRoot = await opened({ listing: windowsSpace(quotedRoot), root: quotedRoot, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(byRoot.code, 1, byRoot.said);
  assert.equal(byRoot.said, "Coordinator not opened: C:\\o'r holds a single quote, which a Windows Herdr tab cannot pass.");
  assert.deepEqual(byRoot.app.filter(([kind]) => kind === 'do'), []);

  const quotedNode = "C:\\it's\\node.exe";
  const byNode = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: quotedNode });
  assert.equal(byNode.code, 1, byNode.said);
  assert.equal(byNode.said, "Coordinator not opened: C:\\it's\\node.exe holds a single quote, which a Windows Herdr tab cannot pass.");
  assert.deepEqual(byNode.app.filter(([kind]) => kind === 'do'), []);
});

// new behaviour: a coordinator running through Herdr's PowerShell wrapper is kept
test('on Windows a Coordinator tab whose wrapper runs the coordinator is kept', async () => {
  const kept = await opened({ listing: windowsListing(listed('t5')), records: { t5: WINDOWS_RUNNING }, root: WINDOWS_ROOT, platform: 'win32',
    node: WINDOWS_NODE });
  assert.equal(kept.code, 5, kept.said);
  assert.equal(kept.said, 'The Coordinator tab tbc is already open in space spproject1; use it.');
  assert.deepEqual(kept.app, [['ls']]);
});

// new behaviour: the wrapper's -NoExit shell left after the coordinator exits, and a tab Herdr restored after a restart, are stopped
test('on Windows a Coordinator tab left at its PowerShell prompt or restored after a restart is replaced', async () => {
  for (const [address, record] of [['t6', WINDOWS_EXITED], ['t1', WINDOWS_RESTORED]]) {
    const replaced = await opened({ listing: windowsListing(listed(address)), records: { [address]: record }, root: WINDOWS_ROOT, platform: 'win32',
      node: WINDOWS_NODE });
    assert.equal(replaced.code, 0, `${address}: ${replaced.said}`);
    assert.deepEqual(replaced.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.close'], ['do', 'tab.new']], address);
    assert.deepEqual(flagsOf(closes(replaced.app)[0]), { id: 'tbc' }, address);
    assert.equal(replaced.said, 'Replaced the Coordinator tab tbc, in which nothing ran.\nCoordinator opened in space spproject1.', address);
  }
});

test('on Windows a Coordinator tab whose PowerShell wrapper lacks -NoExit is not read as a stopped coordinator', async () => {
  const [program, , ...command] = WINDOWS_EXITED.argv;
  const unread = await opened({ listing: windowsListing(listed('t6')), records: { t6: { ...WINDOWS_EXITED, argv: [program, '-NoLogo', ...command] } },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t6/);
});

// new behaviour: a program the wrapper's shell started that is not Node is no coordinator, whatever its process id
test('on Windows a Coordinator tab whose foreground is another program than node.exe is not read as a coordinator or as a stopped one', async () => {
  for (const [name, argv, pid] of /** @type {[string, string[], number][]} */ ([['ping.exe', ['C:\\WINDOWS\\System32\\PING.EXE', 'localhost'], 4242],
    ['powershell.exe', ['C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '-NoProfile'], 4243]])) {
    const record = { ...WINDOWS_EXITED, foreground: { ...WINDOWS_EXITED.foreground, name, argv, pid } };
    const unread = await opened({ listing: windowsListing(listed('t6')), records: { t6: record }, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
    assert.equal(unread.code, 1, `${name}: ${unread.said}`);
    assert.deepEqual(unread.app, [['ls']], name);
    assert.match(unread.said, /hc get t6/, name);
  }
});

// new behaviour: only a node.exe running this project's launch command is a coordinator; another Node program is neither it nor a stopped tab
const WINDOWS_LAUNCHER = [WINDOWS_NODE, 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'medium'];
const withNodeForeground = (argv) => ({ ...WINDOWS_RUNNING, foreground: { ...WINDOWS_RUNNING.foreground, name: 'node.exe', argv } });

test('on Windows a Coordinator tab whose foreground node.exe runs the coordinator launch command is kept', async () => {
  const kept = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground(WINDOWS_LAUNCHER) }, root: WINDOWS_ROOT,
    platform: 'win32', node: WINDOWS_NODE });
  assert.equal(kept.code, 5, kept.said);
  assert.deepEqual(kept.app, [['ls']]);
});

// new behaviour: on Windows the relay and the wake reach a coordinator running under the launcher once Herdr reports its status, by the Linux rules
test('on Windows the relay and the wake reach a launcher coordinator by its status', async () => {
  const listing = windowsListing(listed('t5'));
  const scene = async (status) => {
    const records = { t5: { ...withNodeForeground(WINDOWS_LAUNCHER), status } };
    const relayCalls = [];
    const relay = await relayToCoordinator({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, relayCalls), line: PANEL_LINE });
    const wakeCalls = [];
    const wakeLines = [];
    const wakeCode = await wakeCoordinator({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, wakeCalls), print: (line) => wakeLines.push(line) });
    return { relay, relaySends: relayCalls.filter(([kind]) => kind === 'send'), wakeCode, wakeSends: wakeCalls.filter(([kind]) => kind === 'send'), said: wakeLines.join('\n') };
  };

  const done = await scene({ app: 'claude-code', state: 'done' });
  assert.equal(done.relay.code, 0, done.relay.message);
  assert.deepEqual(done.relaySends, [['send', 't5', PANEL_LINE]]);
  assert.equal(done.wakeCode, 0, done.said);
  assert.deepEqual(done.wakeSends, [['send', 't5', 'A card moved to Ready.']]);

  const blocked = await scene({ app: 'claude-code', state: 'blocked' });
  assert.equal(blocked.relay.code, 4, blocked.relay.message);
  assert.deepEqual(blocked.relaySends, []);
  assert.equal(blocked.wakeCode, 4, blocked.said);
  assert.deepEqual(blocked.wakeSends, []);
  assert.match(blocked.said, /is asking the owner/);
});

test('on Linux the relay and the wake never call a running Coordinator terminal whose foreground is named node.exe the Windows launcher', async () => {
  const listing = coordinatorListing(listed('t9'));
  const records = { t9: liveRecord({ foreground: 'node.exe', status: null, foregroundPid: 100 }) };

  const relayCalls = [];
  const relay = await relayToCoordinator({ root: ROOT, platform: 'linux', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, relayCalls), line: PANEL_LINE });
  assert.equal(relay.code, 4, relay.message);
  assert.deepEqual(relayCalls.filter(([kind]) => kind === 'send'), []);
  assert.doesNotMatch(relay.message, /Windows launcher/);

  const wakeCalls = [];
  const wakeLines = [];
  const wakeCode = await wakeCoordinator({ root: ROOT, platform: 'linux', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, wakeCalls), print: (line) => wakeLines.push(line) });
  const said = wakeLines.join('\n');
  assert.equal(wakeCode, 4, said);
  assert.deepEqual(wakeCalls.filter(([kind]) => kind === 'send'), []);
  assert.doesNotMatch(said, /Windows launcher/);
});

test('on Windows a Coordinator tab whose foreground node.exe runs another program is not read as a coordinator or as a stopped one', async () => {
  for (const [kind, argv] of /** @type {[string, string[]][]} */ ([['another script', [WINDOWS_NODE, 'C:\\tools\\build.mjs']],
    ['the Node interactive shell', [WINDOWS_NODE]], ['launch of another script', [WINDOWS_NODE, 'C:\\tools\\other.mjs', 'launch']]])) {
    const unread = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground(argv) }, root: WINDOWS_ROOT, platform: 'win32',
      node: WINDOWS_NODE });
    assert.equal(unread.code, 1, `${kind}: ${unread.said}`);
    assert.deepEqual(unread.app, [['ls']], kind);
    assert.match(unread.said, /hc get t5/, kind);
  }
});

test('on Windows a Coordinator tab whose foreground node.exe runs coordinator.mjs with another command than launch is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground([WINDOWS_NODE, 'C:\\r\\scripts\\coordinator.mjs', 'status']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

test('on Windows a Coordinator tab whose foreground node.exe runs another script given the coordinator launch as arguments is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')),
    records: { t5: withNodeForeground([WINDOWS_NODE, 'C:\\tools\\watch.mjs', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

test('on Windows a Coordinator tab whose foreground node.exe takes a Node option naming coordinator.mjs is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')),
    records: { t5: withNodeForeground([WINDOWS_NODE, '--import=file:///C:/tools/coordinator.mjs', 'launch']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

// new behaviour: Herdr's spelling of a Windows folder may differ from the project's in the drive letter's case, a trailing separator or case
test("on Windows the coordinator reads the Coordinator tab of the project's space that Herdr lists with another drive letter case or a trailing separator", async () => {
  for (const [folder, root] of [['c:/r', WINDOWS_ROOT], ['C:/r/', WINDOWS_ROOT], ['c:/R/', WINDOWS_ROOT], ['C:/r', 'C:\\r\\']]) {
    const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, folder), ['t5']);
    const read = await coordinatorTerminals({ root, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []), hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
    assert.equal(read.space?.id, 'spproject1', `${folder} against ${root}`);
  }
});

test('on Windows the coordinator opens a new space named for the last folder of the project path', async () => {
  const root = 'C:\\work\\proj';
  const opens = await opened({ listing: windowsSpace(), root, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(opens.code, 0, opens.said);
  assert.deepEqual(opens.app.map((args) => args.slice(0, 2)), [['ls'], ['do', 'space.new']]);
  assert.equal(flagsOf(opens.app[1]).name, 'proj');
  assert.equal(flagsOf(opens.app[1]).folder, root);
});

test('on Windows the sole stopped Coordinator tab is closed only after its replacement is verified against the Windows terminal record', async () => {
  const listing = withCoordinator(space('spproject1', 'r', [], null, WINDOWS_ROOT), ['t6']);
  const app = [];
  const herdrApp = async (args) => {
    app.push(args);
    if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces: [listing] }), stderr: '' };
    if (args[1] === 'tab.new') {
      listing.tabs.push({ id: 'tbnew', name: 'Coordinator', terminals: listed('tnew') });
      return { code: 0, stdout: '{"space":"spproject1","tab":"tbnew","terminal":"tnew"}', stderr: '' };
    }
    listing.tabs = listing.tabs.filter(({ id }) => id !== flagsOf(args).id);
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const lines = [];
  const code = await openCoordinator({ root: WINDOWS_ROOT, login: 'owner', git: gitFor(settingsText(), []), herdrApp, hc: hcFor({ t6: WINDOWS_EXITED }, []),
    capLock: (work) => work(), platform: 'win32', node: WINDOWS_NODE, print: (line) => lines.push(line) });
  assert.equal(code, 0, lines.join('\n'));
  assert.deepEqual(app.filter(([kind]) => kind === 'do').map(([, command]) => command), ['tab.new', 'tab.close']);
  assert.deepEqual(listing.tabs.map(({ id }) => id), ['tbnew']);
});

// new behaviour: only Windows takes the launch form; macOS opens the same tab argv as Linux
test('on macOS the coordinator opens the same tab argv as on Linux', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] };
  const mac = await opened({ listing, platform: 'darwin', node: '/usr/local/bin/node' });
  assert.equal(mac.code, 0, mac.said);
  assert.deepEqual(newTabs(mac.app).map((args) => flagsOf(args).argv), [argvFor('opus', 'medium', 'owner')]);
});

// One launch with a recording `spawn` answering `reply`: its exit code, the spawn calls and what it printed.
/** @param {Record<string, string>} options @param {{ status: number | null, signal: string | null, error?: Error }} [reply] */
async function launched(options, reply = { status: 0, signal: null }) {
  const calls = [];
  const lines = [];
  const code = await launchCoordinator({ ...options, env: { PATH: 'C:\\bin' }, print: (line) => lines.push(line),
    spawn: (program, args, spawnOptions) => {
      calls.push({ program, args, stdio: spawnOptions.stdio, env: spawnOptions.env });
      return reply;
    } });
  return { code, calls, said: lines.join('\n') };
}

// new behaviour: the launch passes the prompt as one argument, so its double quotes reach the runtime intact
test('the coordinator launch starts Claude with the prompt intact and the model and effort in its environment, and Codex with neither', async () => {
  const coordinatorPromptText = 'Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"owner"}';
  const claude = await launched({ runtime: 'claude', login: 'owner', model: 'sonnet', effort: 'high' });
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(claude.calls, [{ program: 'claude', args: ['--permission-mode', 'auto', '--', coordinatorPromptText], stdio: 'inherit',
    env: { PATH: 'C:\\bin', ANTHROPIC_MODEL: 'sonnet', CLAUDE_CODE_EFFORT_LEVEL: 'high', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);

  const codex = await launched({ runtime: 'codex', login: 'owner' }, { status: 3, signal: null });
  assert.equal(codex.code, 3, codex.said);
  assert.deepEqual(codex.calls, [{ program: 'codex', args: ['--no-daemon', '--enable', 'default_mode_request_user_input', '--', coordinatorPromptText],
    stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);
});

test('1126 the Codex Coordinator launches with the question role on POSIX and Windows', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [], null, ROOT)] };
  const text = settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } });
  const posix = await opened({ listing, text });
  const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text });
  const winChild = await launched({ runtime: 'codex', login: 'owner' });
  assert.equal(posix.code, 0, posix.said);
  assert.equal(winTab.code, 0, winTab.said);
  assert.equal(winChild.code, 0, winChild.said);
  assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'codex', '--login', 'owner'],
  ]);
  const promptText = 'Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"owner"}';
  const args = ['--no-daemon', '--enable', 'default_mode_request_user_input', '--', promptText];
  assert.deepEqual({ posix: flagsOf(newTabs(posix.app)[0]).argv, windows: winChild.calls }, {
    posix: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', ...args],
    windows: [{ program: 'codex', args, stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }],
  });
});

const ANTIGRAVITY_SETTING = settingsText({ coordinator: { runtime: 'antigravity' } });
const agyArgs = (model, effort, login = 'owner') => ['--mode', 'auto', '--model', model, '--effort', effort, '-i', prompt(login)];

// new behaviour: an Antigravity Coordinator opens only where fetched main saves it, in auto mode with no permission flag
test('1211 opens an Antigravity Coordinator only where the settings opt in, as agy in auto mode with the settings model and effort', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] };
  for (const [why, text, runtime, argv] of /** @type {[string, string, string | undefined, string[]][]} */ ([
    ['the saved default', ANTIGRAVITY_SETTING, undefined, ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium')]],
    ['a chosen Antigravity open', ANTIGRAVITY_SETTING, 'antigravity', ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium')]],
    ['a named model and effort', settingsText({ coordinator: { runtime: 'antigravity', model: 'gemini-4-neon-low', effort: 'high' } }), undefined,
      ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-low', 'high')]],
  ])) {
    const opens = await opened({ listing, text, runtime });
    assert.equal(opens.code, 0, `${why}: ${opens.said}`);
    assert.deepEqual(newTabs(opens.app).map((args) => flagsOf(args).argv), [argv], why);
  }

  const refused = await opened({ listing, runtime: 'antigravity' });
  assert.equal(refused.code, 1, refused.said);
  assert.match(refused.said, /antigravity/);
  assert.deepEqual(refused.app.filter(([kind]) => kind === 'do'), [], 'nothing is started');
});

test('1211 the Windows Coordinator launch runs agy in auto mode with the model and effort and no permission flag', async () => {
  const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text: ANTIGRAVITY_SETTING });
  assert.equal(winTab.code, 0, winTab.said);
  assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'antigravity', '--login', 'owner',
      '--model', 'gemini-4-neon-high', '--effort', 'medium'],
  ]);
  const winChild = await launched({ runtime: 'antigravity', login: 'owner', model: 'gemini-4-neon-low', effort: 'high' });
  assert.equal(winChild.code, 0, winChild.said);
  assert.deepEqual(winChild.calls, [{ program: 'agy', args: agyArgs('gemini-4-neon-low', 'high'), stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);
});

test('1211 a one-off Claude Code open under a saved Antigravity setting launches opus at medium', async () => {
  const named = settingsText({ coordinator: { runtime: 'antigravity', model: 'gemini-4-neon-low', effort: 'high' } });
  for (const text of [ANTIGRAVITY_SETTING, named]) {
    const posix = await opened({ listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] }, text, runtime: 'claude' });
    assert.equal(posix.code, 0, posix.said);
    assert.deepEqual(newTabs(posix.app).map((args) => flagsOf(args).argv), [argvFor('opus', 'medium', 'owner')]);
    const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text, runtime: 'claude' });
    assert.equal(winTab.code, 0, winTab.said);
    assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
      ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'medium'],
    ]);
  }
});

test('1211 the command line accepts an Antigravity open and launch and still refuses an Antigravity start', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const opens = wireFixture(t, { listing, text: ANTIGRAVITY_SETTING });
  for (const args of [['open', '--runtime', 'antigravity'], ['open', '--login', 'owner', '--runtime', 'antigravity']]) {
    const done = opens.run(args);
    assert.equal(done.status, 0, args.join(' ') + done.stdout + done.stderr);
  }
  const agy = (login) => ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium', login)];
  assert.deepEqual(newTabs(opens.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args)).map((args) => flagsOf(args).argv),
    [agy('octocat'), agy('owner')]);

  const wire = wireFixture(t, { listing, text: ANTIGRAVITY_SETTING });
  const launch = wire.run(['launch', '--runtime', 'antigravity', '--login', 'owner', '--model', 'gemini-4-neon-low', '--effort', 'high']);
  assert.doesNotMatch(launch.stderr, /^usage: /, 'the launch parses');
  const refused = wire.run(['start', '5', '--login', 'owner', '--runtime', 'antigravity']);
  assert.equal(refused.status, 2, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs /);
});

// new behaviour: a runtime that cannot be started is named with its cause
test('the coordinator launch prints why the runtime did not run and exits 1', async () => {
  const failed = await launched({ runtime: 'claude', login: 'owner', model: 'opus', effort: 'medium' },
    { error: new Error('spawnSync claude ENOENT'), status: null, signal: null });
  assert.equal(failed.code, 1);
  assert.equal(failed.said, 'Coordinator not started: claude did not run: spawnSync claude ENOENT');
});

test('the coordinator launch exits 1 where a signal ended the runtime', async () => {
  const ended = await launched({ runtime: 'claude', login: 'owner', model: 'opus', effort: 'medium' }, { status: null, signal: 'SIGTERM', error: undefined });
  assert.equal(ended.code, 1, ended.said);
});

test('the coordinator cap reader defaults to 5 and accepts a whole number from 1 or off', (t) => {
  const state = mkdtempSync(join(tmpdir(), 'coordinator-cap-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const path = join(state, 'lead.json');
  const whole = (cap) => `${path} must set cap to a whole number from 1, or "off", not ${JSON.stringify(cap)}`;

  assert.equal(readCap(path), 5);
  for (const text of ['{}', '{"other":1}']) {
    writeFileSync(path, text);
    assert.equal(readCap(path), 5, text);
  }
  for (const cap of [1, 17, 9007199254740991, 'off']) {
    writeFileSync(path, JSON.stringify({ cap }));
    assert.equal(readCap(path), cap);
  }
  for (const cap of [0, -1, 2.5, '4', 'OFF', null]) {
    writeFileSync(path, JSON.stringify({ cap }));
    assert.throws(() => readCap(path), { message: whole(cap) }, JSON.stringify(cap));
  }
  writeFileSync(path, '{"cap":9007199254740992}');
  assert.throws(() => readCap(path), { message: `${path} sets cap too large to store exactly; the largest is 9007199254740991` });
  writeFileSync(path, '{"cap": 1e309}');
  assert.throws(() => readCap(path), { message: `${path} sets cap too large to store exactly; the largest is 9007199254740991` });
  writeFileSync(path, '{"cap": -1e309}');
  assert.throws(() => readCap(path), { message: `${path} must set cap to a whole number from 1, or "off", not -Infinity` });
  for (const root of ['[]', 'null', '"x"']) {
    writeFileSync(path, root);
    assert.throws(() => readCap(path), { message: `${path} must hold a JSON object` }, root);
  }
  for (const text of ['{', '{"token":"sk-SECRET-789"']) {
    writeFileSync(path, text);
    assert.throws(() => readCap(path), (error) => {
      assert.equal(/** @type {Error} */ (error).message, `${path} is not JSON`);
      assert.ok(!/** @type {Error} */ (error).message.includes('sk-SECRET'));
      return true;
    }, text);
  }
});

test('two coordinator opens racing leave one Coordinator tab, and the second closes no starting coordinator', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const state = mkdtempSync(join(tmpdir(), 'coordinator-race-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const spaces = [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)];
  const app = [];
  const herdrApp = async (args) => {
    app.push(args);
    if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces }), stderr: '' };
    if (args[1] === 'tab.new') spaces[0].tabs.push(/** @type {{ id: string, name: string }} */ ({ id: 'tbnew', name: 'Coordinator', terminals: [{ terminal: 'tnew' }] }));
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const open = () => openCoordinator({ root: ROOT, login: 'owner', git: gitFor(settingsText(), []), herdrApp, hc: hcFor({ tnew: starting }, []),
    capLock: (work) => capLock(state, work), print: () => {} });
  const codes = await Promise.all([open(), open()]);
  assert.deepEqual([...codes].sort(), [0, 5]);
  assert.equal(newTabs(app).length, 1, 'one Coordinator tab is made');
  assert.deepEqual(closes(app), [], 'the starting coordinator is not closed');
});

// Whether this machine lets an unprivileged process create a file symlink. Copied from factory-sync.test.mjs, which no test file imports from.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(tmpdir(), 'coordinator-symlink-probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FILE_SYMLINKS = fileSymlinksAvailable();
const NEEDS_FILE_SYMLINK = { skip: !FILE_SYMLINKS && 'creating a file symlink on Windows needs Developer Mode or administrator rights' };

// A child process that holds `lockLeadFile(path)` exclusively, or `capLock` over `path`'s folder when `viaCap`, prints `held`
// and stays alive until `stop` kills it.
async function lockHolder(path, viaCap = false) {
  const code = `import { capLock, lockLeadFile } from ${JSON.stringify(CAP_LOCK_URL)};
    const hold = () => { console.log('held'); return new Promise(() => setInterval(() => {}, 1e6)); };
    ${viaCap ? `await capLock(${JSON.stringify(dirname(path))}, hold);` : `await lockLeadFile(${JSON.stringify(path)}); await hold();`}`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  const first = await Promise.race([once(child.stdout, 'data').then(([chunk]) => String(chunk).trim()), closed.then(([code, signal]) => `exited with ${code ?? signal} before holding the lock`)]);
  assert.equal(first, 'held');
  return { running: () => child.exitCode === null, stop: async () => { child.kill('SIGKILL'); await closed; } };
}

// existing behaviour: the cap lock makes the count and the launch one step across coordinators
test('cap lock: two coordinator starts at a cap of one launch one job and refuse the other', async (t) => {
  const state = lockFolder(t);
  const cardOf = (fixture) => fixture.runs().at(-1).find((arg, index, args) => args[index - 1] === '--label' && arg.startsWith('fabraik.card=')).slice('fabraik.card='.length);
  const rootA = workflowRepository(t);
  const first = jobFixture({ root: rootA, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, rootA)], pages: READY_BOARD(),
    onLaunch: () => first.addJob('t10', cardOf(first), 'env', null) });
  const rootB = workflowRepository(t);
  const second = jobFixture({ root: rootB, spaces: [space('spproject2', 'fabraik2', [['tb1', '1']], null, rootB)], pages: READY_BOARD(),
    onLaunch: () => second.addJob('t20', cardOf(second), 'env', null, { 'fabraik.space': 'spproject2' }) });
  second.coordinatorAddresses = ['t1'];
  second.details.t1 = { ...liveRecord({ foregroundPid: 101 }), address: 't1', cwd: rootB };
  delete second.details.t0;
  second.launch = { code: 0, stdout: JSON.stringify({ address: 't20' }), stderr: '' };

  // Each contender lists the jobs of both fixtures, waiting up to 1 s for the other to reach its own listing first.
  const listed = [];
  const arrived = Promise.withResolvers();
  let arrivals = 0;
  const machine = (own, other) => async (args) => {
    if (args.join(' ') === 'ls --label fabraik.role=job --json') {
      if (++arrivals === 2) arrived.resolve(undefined);
      const timer = setTimeout(() => arrived.resolve(undefined), 1000);
      await arrived.promise;
      clearTimeout(timer);
      const terminals = (await Promise.all([own.hc(args), other.hc(args)])).flatMap((reply) => JSON.parse(reply.stdout).terminals);
      listed.push(terminals.length);
      return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, machines: [], terminals }), stderr: '' };
    }
    const reply = await own.hc(args);
    return args[0] === 'get' && reply.code !== 0 ? other.hc(args) : reply;
  };
  const options = (own, other) => ({ cap: () => 1, capLock: (work) => capLock(state, work), hc: machine(own, other) });
  const codes = await Promise.all([first.start(5, { ...options(first, second), parent: 't0' }), second.start(6, { ...options(second, first), parent: 't1' })]);
  assert.deepEqual([...codes].sort(), [0, 1]);
  assert.equal(first.runs().length + second.runs().length, 1);
  assert.deepEqual(listed, [0, 1], 'the second count saw the first launch');
  const [[winner], [loser, refused]] = codes[0] === 0 ? [[5, first], [6, second]] : [[6, second], [5, first]];
  assert.deepEqual(refused.lines, [`Card ${loser} not started: 1 of 1 running places are taken (cards ${winner}); a job waiting on the owner takes none.`]);
});

// existing behaviour: a lock lives as long as its holding process and no longer
test('cap lock: a live holder in another process keeps the lock and a dead one frees it', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const holder = await lockHolder(path, true);
  try {
    assert.equal(await lockLeadFile(path, { waitMs: 0 }), undefined, 'a live holder keeps the lock');
    assert.equal(holder.running(), true, 'the holder is still alive after the busy check');
  } finally {
    await holder.stop();
  }
  assert.equal(await capLock(state, () => 'worked'), 'worked', 'a killed holder frees the lock');
});

// the wait budget runs on the monotonic clock: a wall clock that stands still must not keep a waiter waiting
test('cap lock: the wait budget ignores a wall clock that stands still', { timeout: 5000 }, async (t) => {
  const path = join(lockFolder(t), 'cap.lock');
  const holder = await lockHolder(path);
  try {
    t.mock.timers.enable({ apis: ['Date'] });
    assert.equal(await lockLeadFile(path, { waitMs: 200 }), undefined, 'the waiter gave up on a stopped wall clock');
  } finally {
    t.mock.timers.reset();
    await holder.stop();
  }
});

// existing behaviour: shared probes wait for no one but an exclusive holder
test('cap lock: shared probes see an exclusive holder and do not block each other', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const holder = await lockHolder(path);
  try {
    assert.equal(await lockLeadFile(path, { shared: true, waitMs: 0, create: false }), undefined, 'an exclusive holder is seen');
  } finally {
    await holder.stop();
  }
  const one = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
  const two = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
  try {
    assert.notEqual(one, undefined);
    assert.notEqual(two, undefined, 'a second shared probe is not blocked');
    assert.equal(await lockLeadFile(path, { waitMs: 0 }), undefined, 'shared holders keep an exclusive lock out');
  } finally {
    for (const lock of [one, two]) lock?.release();
  }
  const gone = join(state, 'gone.lock');
  await assert.rejects(lockLeadFile(gone, { create: false, shared: true, waitMs: 0 }));
  assert.equal(existsSync(gone), false, 'a read-only probe creates no file');
});

// existing behaviour: a symbolic link is never opened as a lock file
test('cap lock: a symbolic link in place of a lock file is refused', NEEDS_FILE_SYMLINK, async (t) => {
  const state = lockFolder(t);
  writeFileSync(join(state, 'target.lock'), '', { mode: 0o600 });
  symlinkSync('target.lock', join(state, 'cap.lock'), 'file');
  await assert.rejects(lockLeadFile(join(state, 'cap.lock')), (/** @type {Error} */ error) => /symbolic link/.test(error.message) && !/while it was being locked/.test(error.message));
});

// A physical lock folder of mode 0700, as the lock requires of its folder off Windows.
function lockFolder(t) {
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-cap-lock-')));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  return state;
}

// The error a lock refuses with, after checking that the work it guards never ran; `take` locks and runs the work it is given.
async function refusal(take) {
  let ran = false;
  const error = await take(() => { ran = true; }).then(() => undefined, (/** @type {Error} */ failure) => failure);
  assert.equal(ran, false, 'the work never runs');
  assert.ok(error instanceof Error, 'the lock is refused');
  return error;
}

// Runs work under an exclusive `lockLeadFile(path, options)` as `capLock` runs its work, releasing the lock after.
const underLock = (path, options) => async (work) => {
  const lock = await lockLeadFile(path, options);
  assert.ok(lock, 'the lock is acquired');
  try {
    return work();
  } finally {
    lock.release();
  }
};

// The lock's own way of opening a file, which an injected `open` calls once it has changed the file.
const openDefault = (path, options) => new DatabaseSync(path, options);

// new behaviour: a lock file holding data is not a lock file
test('cap lock: a lock file holding data is refused', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  writeFileSync(path, 'not a lock', { mode: 0o600 });
  assert.match((await refusal((work) => capLock(state, work))).message, /is not a lock file/);
  await assert.rejects(lockLeadFile(path, { shared: true, waitMs: 0 }), /is not a lock file/);
});

// new behaviour: a lock file is refused while a SQLite journal sits beside it
test('cap lock: a lock file with a SQLite journal beside it is refused', async (t) => {
  const state = lockFolder(t);
  writeFileSync(join(state, 'cap.lock'), '', { mode: 0o600 });
  writeFileSync(join(state, 'cap.lock-journal'), '', { mode: 0o600 });
  assert.match((await refusal((work) => capLock(state, work))).message, /a SQLite journal is beside it/);
});

// new behaviour: a lock folder others can read is refused, naming the folder, and a private one is used
test('cap lock: a lock folder not private to this account is refused', { skip: process.platform === 'win32' && 'Windows has no folder modes' }, async (t) => {
  const state = lockFolder(t);
  chmodSync(state, 0o755);
  const { message } = await refusal((work) => capLock(state, work));
  assert.ok(message.startsWith(`${state} must be `), message);
  chmodSync(state, 0o700);
  assert.equal(await capLock(state, () => 'worked'), 'worked');

  // A private folder under a parent another account can change is refused too.
  const parent = lockFolder(t);
  const folder = join(parent, 'state');
  mkdirSync(folder, { mode: 0o700 });
  chmodSync(parent, 0o770);
  const ancestor = await refusal((work) => capLock(folder, work));
  assert.equal(ancestor.message, `${folder} has an ancestor ${parent} that another account can change`);
  chmodSync(parent, 0o700);
  assert.equal(await capLock(folder, () => 'worked'), 'worked');

  // On macOS an access control list lets another account change a 0700 parent's entries.
  if (process.platform === 'darwin') {
    execFileSync('/bin/chmod', ['+a', 'group:everyone allow add_subdirectory,delete_child', parent]);
    const listed = await refusal((work) => capLock(folder, work));
    assert.equal(listed.message, `${folder} has an ancestor ${parent} that another account can change`);
    execFileSync('/bin/chmod', ['-N', parent]);
    assert.equal(await capLock(folder, () => 'worked'), 'worked');

    // An inherit-only entry on the lock folder reaches the lock files it holds.
    execFileSync('/bin/chmod', ['+a', 'group:everyone allow add_file,file_inherit,only_inherit', folder]);
    const own = await refusal((work) => capLock(folder, work));
    assert.equal(own.message, `${folder} has an access control list that lets another account change it`);
    execFileSync('/bin/chmod', ['-N', folder]);
    assert.equal(await capLock(folder, () => 'worked'), 'worked');
  }
});

// new behaviour: a macOS access control list entry that lets another account change entries is a grant
test('cap lock: an access control list that lets another account change entries is a grant', () => {
  const head = 'drwx------+ 3 me  staff  96 Nov 26 10:00 /tmp/x';
  const listing = (...entries) => [head, ...entries].join('\n');
  const owner = ' 0: user:me allow add_subdirectory,delete_child';
  const denied = ' 0: group:everyone deny delete';
  const staff = ' 0: group:staff inherited allow list,add_subdirectory';
  const root = ' 0: user:root allow delete_child';
  const other = ' 1: user:other allow writesecurity';
  const spaced = ' 0: group:Domain Users allow add_subdirectory,delete_child';
  const inheritOnly = ' 0: group:staff allow delete,file_inherit,only_inherit';
  assert.equal(aclGrantsOthers(listing(owner), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(denied), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(staff), 'me'), staff);
  assert.equal(aclGrantsOthers(listing(root), 'me'), undefined);
  assert.equal(aclGrantsOthers(head, 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(owner, other), 'me'), other);
  assert.equal(aclGrantsOthers(listing(spaced), 'me'), spaced);
  assert.equal(aclGrantsOthers(listing(inheritOnly), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(inheritOnly), 'me', true), inheritOnly);
});

// new behaviour: on Windows the lock refuses a folder outside the user profile, whose default permissions it relies on
test('cap lock: on Windows a lock folder outside the user profile is refused', { skip: process.platform !== 'win32' && 'the user profile boundary applies on Windows only' }, async (t) => {
  const state = lockFolder(t);
  const elsewhere = lockFolder(t);
  const code = `import { capLock } from ${JSON.stringify(CAP_LOCK_URL)};
    console.log(await capLock(${JSON.stringify(state)}, () => 'worked'));`;
  const run = (profile) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, USERPROFILE: profile } });
  const outside = run(elsewhere);
  assert.notEqual(outside.status, 0, outside.stdout);
  assert.match(outside.stderr, /must be inside the user profile/);
  const inside = run(dirname(state));
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(inside.stdout.trim(), 'worked');
});

// new behaviour: a held lock whose file another takes the place of fails its check
test('cap lock: a held lock whose file is replaced fails its check', { skip: process.platform === 'win32' && 'a held file cannot be renamed on Windows' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const lock = await lockLeadFile(path);
  assert.ok(lock, 'the lock is acquired');
  t.after(() => lock.release());
  writeFileSync(join(state, 'fresh.lock'), '', { mode: 0o600 });
  renameSync(join(state, 'fresh.lock'), path);
  assert.throws(() => lock.check(), /changed while locked: another file took its place/);
});

// new behaviour: a lock file swapped for another between its admission and its lock is refused
test('cap lock: a lock file replaced before it is locked is refused', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const fresh = join(state, 'fresh.lock');
  const open = (file, options) => {
    writeFileSync(fresh, '', { mode: 0o600 });
    renameSync(fresh, file);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.match(message, /changed while it was being locked: another file took its place/);
});

// new behaviour: a busy answer from a file swapped in before the lock is refused rather than reported as busy
test('cap lock: a busy lock file replaced before it is locked is refused', { skip: process.platform === 'win32' && 'a held file cannot be renamed on Windows' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const other = join(state, 'other.lock');
  const holder = await lockHolder(other);
  try {
    const open = (file, options) => {
      renameSync(other, file);
      return openDefault(file, options);
    };
    await assert.rejects(lockLeadFile(path, { waitMs: 0, open }), /changed while it was being locked: another file took its place/);
  } finally {
    await holder.stop();
  }
});

// new behaviour: a probe never creates the lock file it reads, even when the file vanishes after admission
test('cap lock: a probe whose lock file vanishes before it opens creates no file', async (t) => {
  const state = lockFolder(t);
  const gone = join(state, 'gone.lock');
  writeFileSync(gone, '', { mode: 0o600 });
  const open = (file, options) => {
    unlinkSync(file);
    return openDefault(file, options);
  };
  await assert.rejects(lockLeadFile(gone, { shared: true, waitMs: 0, create: false, open }));
  assert.equal(existsSync(gone), false, 'the probe creates no file');
});

// new behaviour: a lock file whose properties stop qualifying while it is locked is refused
test('cap lock: a lock file that stops qualifying while it is being locked is refused', { skip: process.platform === 'win32' && 'Windows has no file modes' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const open = (file, options) => {
    chmodSync(file, 0o644);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.match(message, /changed while it was being locked: .*mode 0644/);
});

// new behaviour: a SQLite database swapped in at the lock path keeps its journal mode, because the lock refuses a file with pages before its pragma
test('cap lock: a SQLite database swapped in before it is locked keeps its journal mode', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const staged = join(state, 'staged.db');
  const database = new DatabaseSync(staged);
  database.exec("PRAGMA journal_mode = WAL; CREATE TABLE kept (value TEXT); INSERT INTO kept VALUES ('row')");
  database.close();
  const journalMode = (file) => [...readFileSync(file).subarray(18, 20)];
  assert.deepEqual(journalMode(staged), [2, 2]);
  const open = (file, options) => {
    renameSync(staged, file);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.deepEqual(journalMode(path), [2, 2]);
  const swapped = new DatabaseSync(path);
  try {
    assert.equal(swapped.prepare('SELECT value FROM kept').get()?.value, 'row');
  } finally {
    swapped.close();
  }
  assert.equal(message, `${path} is not a lock file: is not empty`);
});

// new behaviour
test('cap lock: a cap save writes inside a held cap lock and keeps other keys', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-cap-save-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"herdr":true}');
  const state = lockFolder(t);
  mkdirSync(join(state, 'fabraik-lead'), { mode: 0o700 });
  const path = join(state, 'fabraik-lead', 'cap.lock');
  const config = join(root, 'config');
  const lead = join(config, 'fabraik', 'lead.json');
  mkdirSync(dirname(lead), { recursive: true });
  writeFileSync(lead, '{"cap":3,"keep":"x"}');
  const holder = await lockHolder(path, true);
  t.after(() => holder.stop());

  const attempted = Promise.withResolvers();
  // Set before the holder is stopped, so work that runs while the holder still holds the lock sees it false.
  let released = false;
  let recorded;
  const loadCapLock = async () => ({
    lockMachineCap: (work, env) => {
      attempted.resolve(undefined);
      return lockMachineCap(async () => {
        assert.equal(released, true, 'the save waited for the holder to exit');
        const probe = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
        probe?.release();
        assert.equal(probe, undefined, 'the save holds the cap lock while it writes');
        const result = await work();
        recorded = readFileSync(lead, 'utf8');
        return result;
      }, env);
    },
  });
  const printed = [];
  const errors = [];
  const saving = settingsCommand(['machine', 'cap=7'], { root, env: { XDG_CONFIG_HOME: config, XDG_STATE_HOME: state },
    print: (line) => printed.push(line), printError: (line) => errors.push(line), loadCapLock });
  await Promise.race([attempted.promise, saving.then(() => { throw new Error('saved without taking the cap lock'); })]);
  assert.equal(readFileSync(lead, 'utf8'), '{"cap":3,"keep":"x"}');
  assert.equal(holder.running(), true, 'the holder still holds the cap lock');
  released = true;
  await holder.stop();
  assert.equal(await saving, 0, [...printed, ...errors].join('\n'));
  assert.deepEqual(JSON.parse(recorded), { cap: 7, keep: 'x' });
  assert.deepEqual(printed, ['Saved on this machine. Applies at once.']);
});

test('ANTI-REGRESSION: coordinator open closes nothing it cannot prove stopped', async () => {
  const running = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord() } });
  assert.equal(running.code, 5);
  assert.deepEqual(closes(running.app), []);
  assert.deepEqual(newTabs(running.app), []);

  const unreadable = await opened({ listing: coordinatorListing(listed('t9')) });
  assert.equal(unreadable.code, 1);
  assert.match(unreadable.said, /hc get t9/);
  assert.deepEqual(closes(unreadable.app), []);
  assert.deepEqual(newTabs(unreadable.app), []);

  const unknown = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord({ state: 'unknown' }) } });
  assert.equal(unknown.code, 1);
  assert.deepEqual(closes(unknown.app), []);
  assert.deepEqual(newTabs(unknown.app), []);
});

test('coordinator open refuses a space holding more than one Coordinator tab', async () => {
  const listing = { spaces: [{ ...space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT),
    tabs: [{ id: 'tb1', name: '1', terminals: [] }, { id: 'tbc1', name: 'Coordinator', terminals: listed('t8') }, { id: 'tbc2', name: 'Coordinator', terminals: listed('t9') }] }] };
  const refused = await opened({ listing, records: { t8: liveRecord({ state: 'finished' }), t9: liveRecord() } });
  assert.equal(refused.code, 1);
  assert.deepEqual(closes(refused.app), []);
  assert.deepEqual(newTabs(refused.app), []);
  assert.match(refused.said, /tbc1/);
  assert.match(refused.said, /tbc2/);
});

const DELIVERY_OFF = 'Herdr delivery is unavailable: the Herdr add-on is off.';
const DELIVERY_MISSING = 'Herdr delivery is unavailable: install the Herdr add-on files, then retry.';
const DELIVERY_LINUX_ONLY = process.platform === 'linux' ? undefined : 'requires Linux /proc process identity';

// The shared launcher is exercised from its own temporary installation, with no attached Herdr terminal.
function deliveryWire(t) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-wire-')));
  const root = join(scratch, 'repo');
  const callsFile = join(scratch, 'calls.jsonl');
  const settings = join(root, '.agents', 'factory-settings.json');
  const optionalModule = join(root, 'scripts', 'lib', 'coordinator.mjs');
  const cli = join(root, 'scripts', 'merge-watch.mjs');
  const home = join(scratch, 'home');
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  for (const path of [dirname(settings), home, state, temporary]) mkdirSync(path, { recursive: true });
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const fake = installFakeGh('delivery-gh-', `
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: 'gh', args }) + '\\n');
const replies = [
  [['repo', 'view', '--json', 'id', '--', '${DELIVERY_ORIGIN}'], { id: '${DELIVERY_ID}' }],
  [['pr', 'list', '--repo', '${DELIVERY_ORIGIN}', '--head', 'job/17', '--state', 'open', '--json', 'number,state,headRefName,headRepository,isCrossRepository'],
    [{ number: 17, state: 'OPEN', headRefName: 'job/17', headRepository: { id: '${DELIVERY_ID}' }, isCrossRepository: false }]],
  [['pr', 'view', '17', '--json', 'baseRefName,headRefName,isCrossRepository'], { baseRefName: 'main', headRefName: 'job/17', isCrossRepository: false }],
  [['api', 'repos/{owner}/{repo}/branches/main'], { protected: false }],
  [['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/rules/branches/main'], [[]]],
  [['pr', 'view', '17', '--json', 'state,mergeStateStatus,headRefOid,autoMergeRequest'],
    { state: 'MERGED', mergeStateStatus: 'CLEAN', headRefOid: '${OID}', autoMergeRequest: null }],
];
const reply = replies.find(([request]) => JSON.stringify(request) === JSON.stringify(args));
if (!reply) throw new Error('unexpected provider call: ' + args.join(' '));
process.stdout.write(JSON.stringify(reply[1]));
`);
  t.after(fake.cleanup);
  // Trap native calls before the launcher imports its subprocess bindings, including on Windows.
  const preload = 'data:text/javascript,' + encodeURIComponent(`
import child from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
for (const key of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
  const original = child[key];
  child[key] = (file, ...args) => {
    if (/(?:^|[\\\\/])(?:hc|herdr-app)(?:\\.exe)?$/i.test(file)) {
      appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: file }) + '\\n');
      throw new Error('fixture blocks Herdr calls');
    }
    return original(file, ...args);
  };
  // The wrapper would drop execFile's promisify.custom, so promisify(execFile) would resolve a bare string.
  if (original[promisify.custom]) {
    child[key][promisify.custom] = (file, ...args) => {
      if (/(?:^|[\\\\/])(?:hc|herdr-app)(?:\\.exe)?$/i.test(file)) {
        appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ tool: file }) + '\\n');
        throw new Error('fixture blocks Herdr calls');
      }
      return original[promisify.custom](file, ...args);
    };
  }
}
syncBuiltinESMExports();
`);
  const env = fake.env({
    HOME: home, USERPROFILE: home, XDG_STATE_HOME: state, TMPDIR: temporary, TMP: temporary, TEMP: temporary,
    GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
  }, Object.keys(process.env).filter((name) =>
    (name.startsWith('GIT_') && !['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'].includes(name))
    || name === 'NODE_OPTIONS'));
  /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */
  const options = { cwd: root, env, encoding: 'utf8', timeout: 20_000 };
  const git = (args) => {
    const result = spawnSync('git', args, options);
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  };
  cpSync(SCRIPTS, join(root, 'scripts'), { recursive: true, filter: (source) => {
    const name = relative(dirname(SCRIPTS), source).split(sep).join('/');
    return !isHerdrPath(name) && !name.endsWith('.test.mjs');
  } });
  if (existsSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'))) cpSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  const configure = (enabled) => {
    writeFileSync(settings, settingsText({ herdr: enabled }));
    git(['add', '--', '.agents/factory-settings.json']);
  };
  git(['init', '--quiet']);
  git(['remote', 'add', 'origin', DELIVERY_ORIGIN]);
  configure(false);
  git(['add', '--', 'scripts']);
  const calls = () => existsSync(callsFile) ? readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  const run = (args) => spawnSync(process.execPath, ['--import', preload, cli, ...args], options);
  const runOrdinary = (args) => spawnSync(process.execPath, ['--import', preload, '--input-type=module', '-e',
    `import { main } from ${JSON.stringify(pathToFileURL(cli).href)};
process.exitCode = await main(${JSON.stringify(args)}, {
  openRoute: async () => ({
    nextWake: () => { throw new Error('the fixture PR is already merged'); },
    close: async () => {},
  }),
});`], options);
  const assertNoEffects = () => {
    assert.deepEqual(calls(), []);
    for (const path of [home, state, temporary]) assert.deepEqual(readdirSync(path), []);
  };
  return { configure, optionalModule, calls, run, runOrdinary, assertNoEffects };
}

function assertDeliveryOff(wire) {
  const run = wire.run(['--hold-delivery']);
  wire.assertNoEffects();
  assertDisabledDelivery(run);
}

function assertDisabledDelivery(run) {
  assert.equal(run.status, 3, run.error?.message ?? run.stdout + run.stderr);
  assert.equal((run.stdout + run.stderr).trimEnd(), DELIVERY_OFF);
}

test('Herdr delivery dispatch is optional and leaves the ordinary watch available', (t) => {
  const wire = deliveryWire(t);
  const disabled = wire.run(['--hold-delivery']);
  wire.assertNoEffects();
  wire.configure(true);
  assert.equal(existsSync(wire.optionalModule), false);
  const missing = wire.run(['--hold-delivery']);
  wire.assertNoEffects();

  wire.configure(false);
  writeFileSync(wire.optionalModule, 'throw new Error("ordinary watches may not import the optional coordinator");\n');
  for (const [args, expected] of [[['17'], 'merged'], [['--draft', 'job/17'], '17']]) {
    const result = wire.runOrdinary(args);
    assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
    assert.equal(result.stdout.trimEnd(), expected);
  }
  assert.equal(wire.calls().length, 6);
  assert.ok(wire.calls().every(({ tool }) => tool === 'gh'));
  assertDisabledDelivery(disabled);
  assert.equal(missing.status, 1, missing.error?.message ?? missing.stdout + missing.stderr);
  assert.equal((missing.stdout + missing.stderr).trimEnd(), DELIVERY_MISSING);
});

// A settings file the delivery form refuses (`content` null means a directory at its path) exits 1 with one logged reason
// and runs no gh, git or hc call.
async function refusedSettings(t, label, content, reason) {
  const cwd = mkdtempSync(join(tmpdir(), 'delivery-settings-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.agents'));
  if (content === null) mkdirSync(join(cwd, '.agents', 'factory-settings.json'));
  else writeFileSync(join(cwd, '.agents', 'factory-settings.json'), content);
  const lines = [];
  const calls = [];
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { code: 0, stdout: '', stderr: '' }; };
  const result = await mergeWatch(['--hold-delivery'], {
    cwd, output: { log: (line) => lines.push(line), error: (line) => lines.push(line) },
    ghExec: record('gh'), gitExec: record('git'), hc: record('hc'),
  });
  assert.equal(result, 1, label);
  assert.equal(lines.length, 1, label);
  assert.match(lines[0], reason, label);
  assert.deepEqual(calls, [], label);
}

// existing behaviour: the settings check refuses these files at delivery today.
test('ANTI-REGRESSION: Herdr delivery refuses a malformed or forbidden settings file before any delivery step', async (t) => {
  /** @type {[string, string | null, RegExp][]} */
  const cases = [
    ['not JSON', 'not json', /is not valid JSON/],
    ['not an object', '[]', /file: must hold one JSON object/],
    ['version 2', '{"version":2,"herdr":true}', /version: is unsupported/],
    ['herdr "yes"', '{"version":1,"herdr":"yes"}', /herdr: must be true or false/],
    ['docsSite "hosted"', '{"version":1,"herdr":true,"docsSite":"hosted"}', /docsSite: must be off, local or online/],
    ['preApprovedRun', '{"version":1,"herdr":true,"preApprovedRun":true}', /preApprovedRun is retired/],
    ['productManager', '{"version":1,"herdr":true,"productManager":true}', /productManager is retired/],
    ['a directory', null, /is not a regular file/],
  ];
  for (const [label, content, reason] of cases) await refusedSettings(t, label, content, reason);
});

const PREVIOUS_WAIT = 'Waiting for GitHub to settle previous pull request example/one#17.';
const WATCH_WAIT = 'Waiting for the previous merge watch to finish cleaning up.';
const WATCH_RETAINED = 'Delivery stopped: previous pull request example/one#17 still needs its merge-watch cleanup. In the original job run `node scripts/merge-watch.mjs 17` once its old watch has ended.';
const PR_UNVERIFIED = 'Delivery stopped: GitHub could not confirm the exact previous pull request example/one#17 on its recorded head. Check that pull request in its original job before retrying delivery.';
const EXISTING_WATCH = 'Delivery stopped: an existing merge watch for example/one still needs cleanup. Check its owning job before retrying.';
const CONTENTION_WAIT = 'Waiting for another delivery in this repository';
const ARM_PREVIOUS = ['--delivery-pr', '17', OID, '--arm'];
const HOLD = ['--hold-delivery'];

const QUEUED_PR = {
  ...OPEN_PR, autoMergeRequest: { enabledAt: RUN_AT, enabledBy: { login: 'octocat' }, mergeMethod: 'SQUASH' },
};
const MERGED_PR = { ...OPEN_PR, state: 'MERGED', mergedAt: '2026-11-19T12:03:00Z', mergeCommit: { oid: 'c'.repeat(40) } };

async function heldDelivery(world, job, hold = job.go(HOLD)) {
  await world.observed(() => hold.done || world.sleeping(job));
  assert.equal(hold.done, false, job.output.join('\n'));
  assert.equal(await job.run(READY), 0, job.output.join('\n'));
  return hold;
}

async function stopDelivery(job, hold, expected = 0) {
  job.stop();
  assert.equal(await hold.result, expected);
}

function archivedDeliveryReceipt(world) {
  const archives = readdirSync(world.durableDir).filter((name) => name.startsWith(`delivery-${DELIVERY_LOCK_LEAF}.retired-`));
  assert.equal(archives.length, 1);
  return readFileSync(join(world.durableDir, archives[0], 'receipt.json'), 'utf8');
}

const QUEUE_PULLS = [
  { card: 17, number: 41, id: 'PR_queue_alpha', head: 'a721703df82011ab072e6293942e7d79eb4f4065', entry: 'MQE_queue_alpha', additionId: 'ATMQE_queue_alpha', thread: SESSION },
  { card: 18, number: 73, id: 'PR_queue_beta', head: 'b64d62d01c25ce4d3a6b92789ef7c92f67a21e83', entry: 'MQE_queue_beta', additionId: 'ATMQE_queue_beta', thread: KEPT_SESSION },
];
const QUEUE_GROUP_HEAD = '5dc12f6a4808279b86e1532aff34729a6c2c1730';
const queueAddition = (id) => ({ __typename: 'AddedToMergeQueueEvent', id });
const queueTimeline = (nodes, hasPreviousPage = false) => ({ nodes, pageInfo: { hasPreviousPage, hasNextPage: false } });

function queueDeliveryWorld(t, { claude = false } = {}) {
  const pinnedWorld = claude ? pinnedDeliveryWorld(t) : undefined;
  const world = pinnedWorld ?? deliveryWorld(t);
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  const mutationAttempts = [];
  const reservationCalls = [];
  const unexpectedCalls = [];
  const noReservation = (operation) => () => {
    reservationCalls.push(operation);
    assert.fail('native queue command accessed the local delivery lane');
  };
  const assertNoReservation = () => {
    assert.deepEqual(reservationCalls, []);
    assert.deepEqual(readdirSync(world.lockRoot), []);
    assert.equal(existsSync(world.durableDir), false);
    assert.deepEqual(readdirSync(world.watchStateDir), []);
  };
  const reviewBody = (head) => [
    '## Evidence',
    'Passed: npm run lint.',
    '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=empty | tests=unread | scope=root | head=' + head + ' tree=clean diff=none',
    'Failed: none',
    `Reviewed commit: ${head}`,
    'Untested: none',
  ].join('\n');
  const repo = { id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } };
  const checks = ['test', 'sweep-scope'].map((name) => ({ name, bucket: 'pass', link: '' }));
  const command = (fixture, { overlap = false, unbound = '', repositoryId = repo.id, pullChanges = {},
    marked = false, markerRepositoryId = repo.id, markerCard = fixture.card,
    paginatedLabels = false, partialCard = false, busyCard = false, originUnavailable = false, reports = checks,
    savedHead = fixture.head, publishedHead = fixture.head, method = 'SQUASH', noRequiredChecks = false,
    review = '\n\n## Review\n\nReview: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0\n',
    statuses = /** @type {Record<string, string> | undefined} */ (undefined),
    workflowLabel = '', missingWorkflowRoot = false, boundRepository = '',
    existingJob = /** @type {ReturnType<ReturnType<typeof deliveryWorld>['job']> | undefined} */ (undefined),
    mode = '--queue-submit', entryId = '', admissionReceipt = '', enqueueReply = '', dequeueReply = '',
    observations = /** @type {{ pull?: { mergeQueueEntry?: object, timelineItems?: ReturnType<typeof queueTimeline> }, repoId?: string, unreadable?: boolean }[]} */ ([]),
    args = /** @type {string[] | undefined} */ (undefined), fetched = /** @type {string | undefined} */ (undefined),
    rulesReply = '', rulesError = /** @type {Error | undefined} */ (undefined), originChanges = /** @type {Partial<typeof repo>} */ ({}),
    output = /** @type {{ log: (line: string) => void, error: (line: string) => void } | undefined} */ (undefined),
    history = /** @type {string | undefined} */ (undefined), settingsRepository = /** @type {string | undefined} */ (undefined) } = {}) => {
    const { card, number, id, head, entry, additionId, thread } = fixture;
    const job = existingJob ?? world.job(card, { codex: !claude, head, thread, fetched });
    // The job's git answers each read made past replacement objects, the settings verdict's, in `settingsRepository`, a
    // real repository holding `head`, where one is given, and otherwise as a head whose settings file is fetched main's;
    // it answers every other read as the world's job does.
    const listed = gitFor(fetched ?? settingsText(), [], { root: world.repository, registered: [{ path: job.worktree, branch: `refs/heads/job/${card}`, head }] });
    const unchangedSettings = (args) => {
      if (args[1] === 'rev-parse') return `${OID}\n`;
      if (args[1] === 'ls-tree') return `100644 ${'e'.repeat(40)} .agents/factory-settings.json\n`;
      throw new Error(`unexpected settings read: ${args.join(' ')}`);
    };
    const settingsGit = {
      gitExec: (args) => {
        if (args[0] === '--no-replace-objects') {
          return settingsRepository ? execFileSync('git', args, { cwd: settingsRepository, encoding: 'utf8', env: gitEnvironment() }) : unchangedSettings(args);
        }
        if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
        if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return job.worktree + '\n';
        if (args[0] === 'symbolic-ref' && args.includes('HEAD')) return (args.includes('--short') ? `job/${card}` : `refs/heads/job/${card}`) + '\n';
        if (args.includes('rev-parse') && args.at(-1) === 'HEAD') return head + '\n';
        return listed(args);
      },
    };
    const launch = pinnedWorld?.pinned(job);
    /** @type {NodeJS.ProcessEnv | undefined} */
    const env = launch?.env;
    // Job history is on in the job's checkout, and its state root is the folder the case names; the job's own variables stay.
    if (history) writeFileSync(join(job.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
    if (workflowLabel) job.terminal.labels['fabraik.workflow'] = workflowLabel;
    if (missingWorkflowRoot) delete env?.FABRAIK_WORKFLOW_ROOT;
    // A bound Claude job carries the repository id the Home enrolled it under.
    if (boundRepository && env) env.PRE_APPROVED_RUN_REPO = boundRepository;
    const folder = join(job.worktree, '.claude', 'worklog', `job_${card}-review-${head}`);
    mkdirSync(folder, { recursive: true });
    // `review` is a Review section both the saved write-up and the published body end with, a clear code-tier review
    // unless the case gives another.
    writeFileSync(join(folder, 'body.md'), reviewBody(savedHead) + review);
    const pull = {
      ...OPEN_PR, id, number, url: `https://github.com/example/one/pull/${number}`, headRefName: `job/${card}`, headRefOid: head,
      headRepository: { id: repo.id }, repository: { id: repo.id }, isInMergeQueue: false, isMergeQueueEnabled: true, mergeQueueEntry: null,
      body: reviewBody(publishedHead) + review, ...pullChanges,
    };
    const seen = new Set();
    const queueCalls = [];
    const providerCalls = [];
    let observationIndex = 0;
    const ghReply = (args, env) => {
      const [tool, verb] = args;
      if (tool === 'repo' && verb === 'view' && args.includes(DELIVERY_ORIGIN)) {
        seen.add('origin');
        return originUnavailable ? '{' : JSON.stringify({ ...repo, ...originChanges });
      }
      const explicitRepo = args.includes(`github.com/${DELIVERY_REPO}`);
      const scopedRepo = env?.GH_HOST === 'github.com' && env.GH_REPO === `github.com/${DELIVERY_REPO}`;
      assert.ok(scopedRepo || explicitRepo || args.includes('github.com') || env?.GH_HOST === 'github.com', args.join(' '));
      if (tool === 'api' && args.includes('graphql')) {
        const fields = (name) => args.filter((arg) => arg.startsWith(`${name}=`)).map((arg) => arg.slice(name.length + 1));
        const [query] = fields('query');
        const pullFields = ({ timelineItems = queueTimeline([]), ...details }) =>
          /\btimelineItems\s*[({]/u.test(query) ? { ...details, timelineItems } : details;
        const values = (field) => [...query.matchAll(new RegExp(`\\b${field}\\s*:\\s*(\\$\\w+|"[^"]*")`, 'gu'))]
          .flatMap(([, value]) => value.startsWith('$') ? fields(value.slice(1)) : [JSON.parse(value)]);
        // The deferral approval's force-push read: the job's one own open pull request, never force pushed.
        if (/HeadRefForcePushedEvent/u.test(query)) {
          return JSON.stringify({ data: { repository: { id: repositoryId, pullRequests: { nodes: [{ number: pull.number, url: pull.url, baseRefName: 'main',
            headRefOid: pull.headRefOid, isCrossRepository: false, timelineItems: { nodes: [] } }] } } } });
        }
        if (/\benqueuePullRequest\s*\(/u.test(query)) {
          const input = { id: values('pullRequestId'), head: values('expectedHeadOid') };
          mutationAttempts.push({ number, ...input, seen: [...seen] });
          queueCalls.push({ operation: 'enqueue', ...input });
          const receipt = enqueueReply || JSON.stringify({ data: { enqueuePullRequest: {
            mergeQueueEntry: {
              id: entry, headCommit: { oid: QUEUE_GROUP_HEAD },
              pullRequest: pullFields({ id, number, headRefOid: head, timelineItems: queueTimeline([queueAddition(additionId)]) }),
            },
          } } });
          if (!overlap) return receipt;
          if (mutationAttempts.length === 2) reached.resolve(undefined);
          return release.promise.then(() => receipt);
        }
        if (/\bdequeuePullRequest\s*\(/u.test(query)) {
          assert.ok(seen.has('pull') && seen.has('hold'), 'read the GitHub entry and the card marker before withdrawal');
          queueCalls.push({ operation: 'dequeue', id: values('id') });
          assert.deepEqual(values('expectedHeadOid'), []);
          return dequeueReply || JSON.stringify({ data: { dequeuePullRequest: { mergeQueueEntry: { id: entry } } } });
        }
        assert.match(query, /^\s*query\b/u);
        assert.deepEqual(fields('owner'), ['example']);
        assert.deepEqual(fields('name'), ['one']);
        if (/\bissue\s*\(/u.test(query)) {
          assert.deepEqual(fields('number'), [String(card)]);
          seen.add('hold');
          const labels = { nodes: marked ? [{ name: 'show-me-first' }] : [], pageInfo: { hasNextPage: paginatedLabels } };
          const issue = busyCard && !/\bcomments\s*\(/u.test(query) ? { number: markerCard, labels } : {
            number: markerCard, state: 'OPEN', title: 'Queue delivery fixture', lastEditedAt: null,
            comments: { nodes: [], pageInfo: { hasNextPage: busyCard } },
            labels,
          };
          return JSON.stringify({
            data: { viewer: { login: 'octocat' }, repository: { id: markerRepositoryId, issue } },
            ...(partialCard && { errors: [{ message: 'Could not resolve one field in the card read.' }] }),
          });
        }
        assert.match(query, /\bpullRequest\s*\(/u);
        assert.deepEqual(fields('number'), [String(number)]);
        if (!/\bmergeQueueEntry\s*\{/u.test(query)) {
          seen.add('pin');
          return JSON.stringify({ data: { repository: { id: repositoryId, pullRequest: pullFields(pull) } } });
        }
        const afterEnqueue = queueCalls.some(({ operation }) => operation === 'enqueue');
        queueCalls.push({ operation: 'read', number });
        seen.add('pull');
        if (mode !== '--queue-submit' || afterEnqueue) {
          const observation = observations[observationIndex++];
          assert.ok(observation, 'unexpected queue observation');
          if (observation.unreadable) return '{';
          if (observation.pull?.mergeQueueEntry) {
            const fields = query.match(/\bmergeQueueEntry\s*\{[^]*?\bpullRequest\s*\{([^{}]*)\}/u)?.[1] ?? '';
            for (const field of ['id', 'number', 'headRefOid']) assert.ok(fields.split(/[,\s]+/u).includes(field), query);
          }
          return JSON.stringify({ data: { repository: { id: observation.repoId ?? repo.id, pullRequest: pullFields({ ...pull, ...observation.pull }) } } });
        }
        return JSON.stringify({ data: { repository: { id: repositoryId, pullRequest: pullFields(pull) } } });
      }
      if (tool === 'api') {
        const route = args.find((arg) => arg.startsWith('repos/'));
        assert.ok(route?.startsWith(`repos/${DELIVERY_REPO}/`) || (scopedRepo && route?.startsWith('repos/{owner}/{repo}/')), args.join(' '));
        if (route.endsWith('/rules/branches/main')) {
          seen.add('rules');
          if (rulesError) throw rulesError;
          if (rulesReply) return rulesReply;
          const rules = [
            ...(method ? [{ type: 'merge_queue', parameters: { merge_method: method } }] : []),
            ...(!noRequiredChecks ? [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'sweep-scope' }] } }] : []),
          ];
          return JSON.stringify(args.includes('--slurp') ? [rules] : rules);
        }
        // The commit status of a sha answers its reply in `statuses`, or no status for a sha it holds none for.
        const status = /\/commits\/([0-9a-f]{40})\/status\?per_page=100$/u.exec(route);
        if (status && route === `repos/${DELIVERY_REPO}${status[0]}`) {
          seen.add('deferral approval');
          return statuses?.[status[1]] ?? JSON.stringify({ sha: status[1], total_count: 0, statuses: [] });
        }
        assert.ok(route.endsWith('/branches/main'), args.join(' '));
        seen.add('protection');
        return JSON.stringify({ protected: true, protection: { required_status_checks: { contexts: noRequiredChecks ? [] : ['test'] } } });
      }
      assert.ok(scopedRepo || explicitRepo, args.join(' '));
      if (tool === 'repo' && verb === 'view') {
        seen.add('acting');
        return JSON.stringify(repo);
      }
      assert.equal(tool, 'pr', args.join(' '));
      assert.ok(args.includes(String(number)), args.join(' '));
      if (verb === 'checks') {
        assert.ok(args.includes('--required'), args.join(' '));
        seen.add('checks');
        return JSON.stringify(reports);
      }
      assert.equal(verb, 'view', args.join(' '));
      if (args[args.indexOf('--json') + 1].split(',').includes('body')) seen.add('published review');
      return JSON.stringify(pull);
    };
    const ghExec = (args, env) => {
      providerCalls.push(args);
      try {
        return ghReply(args, env);
      } catch (error) {
        // A provider failure the case injects is the case's subject, not an unexpected call.
        if (error !== rulesError) unexpectedCalls.push({ args, error });
        throw error;
      }
    };
    const initialLength = job.history().length;
    const initialOutput = job.output.length;
    const result = job.run(args ?? [mode, String(number), head, ...[entryId, admissionReceipt].filter(Boolean)], {
      ...launch, ...(history && { env: { HC_TERMINAL_ID: job.address, ...(!claude && { CODEX_THREAD_ID: thread }), ...launch?.env, XDG_STATE_HOME: history } }),
      ...(output && { output }), ...settingsGit, ghExec, ghRead: ghExec, lockRecord: noReservation('lock'), readDeliveryLease: noReservation('lease'), watch: noReservation('watch'),
      ...(unbound && { readLiveCodexBinding: async () => {
        if (unbound === 'throws') throw new Error('no live Codex job binding');
        return undefined;
      } }),
    });
    return {
      job, result, queueCalls, providerCalls,
      invocationHistory: () => job.history().slice(initialLength),
      invocationOutput: () => job.output.slice(initialOutput).join('\n'),
    };
  };
  return { command, reached, release, mutationAttempts, assertNoReservation, unexpectedCalls, checks, repository: world.repository };
}

// new behaviour: a coordinated job skips the local delivery lane only where fetched main opts out of it and GitHub
// confirms one active native squash merge queue rule on main; any other answer holds with a fixed sentence.
test('ANTI-REGRESSION: Herdr delivery route serializes unless fetched main opts out and GitHub confirms a squash merge queue', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const [fixture] = QUEUE_PULLS;
  const RULES = 'repos/{owner}/{repo}/rules/branches/main';
  const ROUTE = ['--delivery-route'];
  const optedOut = settingsText({ deliveryLane: false });
  const squashQueue = { type: 'merge_queue', parameters: { merge_method: 'SQUASH' } };
  const activeQueue = 'GitHub\'s merge queue is active on main: set deliveryLane to false in .agents/factory-settings.json on main to deliver through it.';
  const unconfirmed = 'GitHub did not confirm one native squash merge queue rule on main, or that none applies.';
  const unread = 'GitHub\'s rules for main could not be read.';
  const unverified = 'The live job or its origin repository could not be verified.';
  const settingsUnavailable = 'pre-approved run setting unavailable on fetched main; fetch origin and verify .agents/factory-settings.json on main';
  const hostile = 'boom\nqueue\nqueue: confirmed';
  const rulesError = Object.assign(new Error(hostile), { code: 1, stderr: hostile });
  for (const [row, changes, exit, stdout, stderr, rulesRead, anyProviderCall = true] of /** @type {[number, NonNullable<Parameters<typeof command>[1]>, number, string[], string[], boolean, boolean?][]} */ ([
    [1, { fetched: settingsText() }, 1, ['hold'], [activeQueue], true],
    [2, { fetched: settingsText({ deliveryLane: true }) }, 1, ['hold'], [activeQueue], true],
    [3, { fetched: optedOut }, 0, ['queue'], [], true],
    [4, { fetched: optedOut, method: '' }, 0, ['reserved'], [], true],
    [5, { fetched: settingsText(), method: '' }, 0, ['reserved'], [], true],
    [6, { fetched: optedOut, method: 'MERGE' }, 1, ['hold'], [unconfirmed], true],
    [7, { fetched: optedOut, rulesReply: JSON.stringify([[squashQueue, null]]) }, 1, ['hold'], [unconfirmed], true],
    [8, { fetched: optedOut, rulesReply: JSON.stringify([[squashQueue, squashQueue]]) }, 1, ['hold'], [unconfirmed], true],
    [9, { fetched: optedOut, rulesError }, 1, ['hold'], [unread], true],
    [10, { fetched: settingsText({ deliveryLane: 'false' }) }, 1, ['hold'], [settingsUnavailable], false],
    [11, { fetched: optedOut, unbound: 'missing' }, 1, ['hold'], [unverified], false, false],
    [12, { fetched: optedOut, originChanges: { nameWithOwner: 'example/two' } }, 1, ['hold'], [unverified], false],
    [13, { args: [...ROUTE, 'extra'] }, 2, [], ['usage: node scripts/merge-watch.mjs --delivery-route'], false, false],
    // A failed binding lookup throws into runDelivery's shared catch after the label exists, before the route branch.
    [14, { fetched: optedOut, unbound: 'throws' }, 1, ['hold'], [unverified], false, false],
  ])) {
    const log = [];
    const error = [];
    const { result, queueCalls, providerCalls, invocationHistory } = command(fixture, {
      args: ROUTE, ...changes, output: { log: (line) => log.push(line), error: (line) => error.push(line) },
    });
    const observed = await result;
    const condition = `row ${row}: stdout ${JSON.stringify(log)}, stderr ${JSON.stringify(error)}`;
    assert.equal(observed, exit, condition);
    assert.deepEqual(log, stdout, condition);
    assert.deepEqual(error, stderr, condition);
    assert.equal(providerCalls.some((call) => call.at(-1) === RULES), rulesRead, condition);
    if (!anyProviderCall) assert.deepEqual(providerCalls, [], condition);
    assertNoReservation();
    assert.deepEqual(mutationAttempts, [], condition);
    assert.deepEqual(queueCalls.filter(({ operation }) => operation === 'enqueue'), [], condition);
    assert.equal(invocationHistory().some(({ phase }) => phase === 'stopped'), false, condition);
    assert.deepEqual(unexpectedCalls, [], condition);
  }
});

// new behaviour: a native queue accepts independent pinned entries without the repository-wide delivery lane.
test('ANTI-REGRESSION: bound Herdr jobs submit two checked queue entries without a local reservation', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const fixtures = QUEUE_PULLS;
  const { command, reached, release, mutationAttempts, assertNoReservation, unexpectedCalls, checks } = queueDeliveryWorld(t);
  const running = fixtures.map((fixture) => command(fixture, { overlap: true }));
  try {
    await Promise.race([reached.promise, ...running.map(({ job, result }) => result.then((exit) => {
      assert.equal(exit, 0, `Expected native enqueue before the command exited. Output: ${job.output.join('\n')}`);
      assert.fail('the command returned before both native requests reached GitHub');
    }))]);
    assertNoReservation();
    for (const { number, id, head } of fixtures) {
      const attempts = mutationAttempts.filter((attempt) => attempt.number === number);
      assert.equal(attempts.length, 1);
      assert.deepEqual(attempts[0].id, [id]);
      assert.deepEqual(attempts[0].head, [head]);
      for (const read of ['origin', 'acting', 'pull', 'rules', 'protection', 'checks', 'published review', 'hold', 'pin']) {
        assert.ok(attempts[0].seen.includes(read), `PR #${number} must verify ${read} before enqueue`);
      }
    }
  } finally {
    release.resolve(undefined);
    await Promise.allSettled(running.map(({ result }) => result));
  }
  for (const [index, { job, result }] of running.entries()) {
    const { number, head, entry } = fixtures[index];
    const output = job.output.join('\n');
    assert.equal(await result, 0, output);
    assert.match(output, /\benqueued\b/i);
    assert.doesNotMatch(output, /\bmerged\b/i);
    for (const value of [String(number), head, entry]) assert.ok(output.includes(value), output);
    assert.equal(job.history().some(({ phase }) => phase === 'merged'), false);
  }
  assert.equal(mutationAttempts.length, 2);
  assert.deepEqual(unexpectedCalls, []);

  for (const [condition, changes, exit] of /** @type {[string, NonNullable<Parameters<typeof command>[1]>, number][]} */ ([
    ['missing live binding', { unbound: 'missing' }, 1],
    ['failed live binding lookup', { unbound: 'throws' }, 1],
    ['different GraphQL repository', { repositoryId: 'R_other_repository' }, 1],
    ['different pull number', { pullChanges: { number: 74 } }, 1],
    ['different head branch', { pullChanges: { headRefName: 'job/99' } }, 1],
    ['different base branch', { pullChanges: { baseRefName: 'other' } }, 1],
    ['different head commit', { pullChanges: { headRefOid: fixtures[1].head } }, 1],
    ['no effective native rule', { method: '' }, 1],
    ['non-squash native rule', { method: 'MERGE' }, 1],
    ['no configured required checks', { noRequiredChecks: true, reports: [] }, 1],
    ['unreported required sweep check', { reports: [checks[0]] }, 75],
    ['stale saved review', { savedHead: fixtures[1].head }, 1],
    ['stale published review', { publishedHead: fixtures[1].head }, 1],
    ['owner hold', { marked: true }, 1],
  ])) {
    const { job, result, invocationHistory, providerCalls } = command(fixtures[0], changes);
    const observed = await result;
    assert.equal(mutationAttempts.length, 2, `${condition} must prevent native enqueue`);
    assert.equal(observed, exit, `${condition}: ${job.output.join('\n')}`);
    assert.deepEqual(unexpectedCalls, [], condition);
    if (changes.unbound) {
      assert.deepEqual(providerCalls, [], condition);
      assert.match(job.output.join('\n'), /live Codex job binding/i, condition);
    }
    if (changes.noRequiredChecks) {
      assert.match(job.output.join('\n'), /GitHub reported no configured required checks on main\./, condition);
    }
    if (exit === 75) {
      assert.doesNotMatch(job.output.join('\n'), /Delivery stopped/i);
      assert.equal(invocationHistory().some(({ phase }) => phase === 'stopped'), false);
    }
  }
  assertNoReservation();
});

// new behaviour: a bound Herdr job whose write-up defers one finding to the owner submits its queue entry only where the
// owner's approval at its head, the commit status `fabraik/owner-deferral`, names that count and the review fingerprint:
// the SHA-256 of the write-up from its one `## Review` line through its last non-empty line, each line followed by a
// line feed, computed here over the literal suffix both the saved write-up and the published body end with. An entry
// without it is refused before any enqueue. The
// expected outcomes come from card #213's acceptance criteria 1 and 2.
test("213 a bound Herdr job's queue submit enqueues an owner-approved deferral and refuses an unapproved one", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const HOLD = "merges nothing while an owner-deferred finding lacks the owner's approval of that review at HEAD";
  const [approvedPull, unapprovedPull] = QUEUE_PULLS;
  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const section = ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', '<details>',
    '<summary>Review findings</summary>', '', '- The retry message names no cause; deferred to #214.', '', '</details>', ''].join('\n');
  const suffix = `## Review\n${section}`;
  const review = `\n\n${suffix}`;
  const approval = (sha) => JSON.stringify({ sha, total_count: 1, statuses: [{ context: 'fabraik/owner-deferral', state: 'success', target_url: null,
    description: `Owner approved 1 deferred finding at review ${createHash('sha256').update(suffix).digest('hex')}` }] });

  const approved = command(approvedPull, { review, statuses: { [approvedPull.head]: approval(approvedPull.head) } });
  assert.equal(await approved.result, 0, approved.job.output.join('\n'));
  assert.match(approved.job.output.join('\n'), /\benqueued\b/i);
  assert.equal(mutationAttempts.length, 1, 'the approved entry is enqueued');

  const unapproved = command(unapprovedPull, { review, statuses: {} });
  assert.equal(await unapproved.result, 1, unapproved.job.output.join('\n'));
  assert.ok(unapproved.job.output.join('\n').includes(HOLD), unapproved.job.output.join('\n'));
  assert.equal(mutationAttempts.length, 1, 'the unapproved entry makes no enqueue mutation');
  assert.deepEqual(unapproved.queueCalls.filter(({ operation }) => operation === 'enqueue'), []);
  assert.deepEqual(unexpectedCalls, []);
  assert.ok(mutationAttempts[0].seen.includes('deferral approval'), 'the approval is read before enqueue');
  assertNoReservation();
});

// new behaviour: the same live pinned Claude job submits, observes and withdraws its native queue entry.
test('ANTI-REGRESSION: native queue accepts only a verified pinned Claude job with passed checks', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, assertNoReservation, unexpectedCalls, checks, repository } = queueDeliveryWorld(t, { claude: true });
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const read = { operation: 'read', number };
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const run = async (condition, options, exit, notice, /** @type {object[] | undefined} */ calls = undefined) => {
    const { job, result, queueCalls, invocationHistory, invocationOutput } = command(fixture, options);
    const actual = await result;
    const output = invocationOutput();
    assert.deepEqual(unexpectedCalls, [], condition);
    assert.equal(actual, exit, `${condition}: ${output}`);
    assert.match(output, notice, condition);
    if (calls) assert.deepEqual(queueCalls, calls, condition);
    else assert.deepEqual(queueCalls.filter(({ operation }) => operation !== 'read'), [], condition);
    assert.equal(invocationHistory().some(({ phase }) => phase === 'merged'), false, condition);
    assertNoReservation();
    return { job, output };
  };
  const { job, output } = await run('the verified pinned Claude job submits', { mode: '--queue-submit' }, 0,
    /\benqueued\b/i, [read, { operation: 'enqueue', id: [id], head: [head] }]);
  for (const value of [`${DELIVERY_REPO}#${number}`, head, entry]) assert.ok(output.includes(value), output);

  const recorded = { existingJob: job, entryId: entry };
  await run('the same Claude job observes its recorded entry', {
    ...recorded, mode: '--queue-status', observations: [{ pull: occupied }],
  }, 75, /\b(queued|pending)\b/i, [read]);
  await run('the same Claude job withdraws its recorded entry after a hold', {
    ...recorded, mode: '--queue-withdraw', marked: true, observations: [{ pull: occupied }, {}],
  }, 0, /\bwithdrawn\b/i, [read, { operation: 'dequeue', id: [id] }, read]);
  await run('a replacement entry is not withdrawn', {
    ...recorded, mode: '--queue-withdraw', marked: true,
    observations: [{ pull: { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, id: other.entry } } }],
  }, 1, /\breplacement\b/i, [read]);

  await run('the workflow label names another version', { workflowLabel: other.head }, 1, /\bworkflow\b/i);
  await run('the workflow root is absent', { missingWorkflowRoot: true }, 1, /\bworkflow\b/i);
  const drifted = 'scripts/lib/workflow-pin.mjs';
  const contract = join(repository, drifted);
  const saved = readFileSync(contract);
  try {
    writeFileSync(contract, Buffer.concat([saved, Buffer.from('// drift\n')]));
    await run('the tracked workflow input drifted', {}, 1, /workflow-pin\.mjs/u);
  } finally {
    writeFileSync(contract, saved);
  }
  await run('the card carries an owner hold', { marked: true }, 1, /show-me-first/u);
  await run('the card marker read has another page', { paginatedLabels: true }, 1, /\blabels\b/i);
  await run('the card marker read includes GraphQL errors', { partialCard: true }, 1, /\bincomplete\b/i);
  await run('the saved review covers a stale head', { savedHead: other.head }, 1, /\bsaved\b/i);
  await run('the published review covers a stale head', { publishedHead: other.head }, 1, /\bpublished\b/i);
  for (const bucket of ['fail', 'cancel']) {
    await run(`the required sweep check reports ${bucket}`, { reports: [checks[0], { ...checks[1], bucket }] },
      1, new RegExp(`required check.*sweep-scope.*${bucket}`, 'i'));
  }

  // new behaviour: the same job whose pinned head changes the settings file by a Tier 4 add-on (greptile on) against
  // fetched main's, with no owner approval at that head, submits nothing: card #275's acceptance criteria 2 and 3, by
  // the tier table at the job base.
  const settingsRepository = mkdtempSync(join(tmpdir(), 'queue-settings-'));
  t.after(() => rmSync(settingsRepository, { recursive: true, force: true }));
  committedRoot(settingsRepository, pinGit, {
    '.agents/factory-settings.json': settingsText(),
    'scripts/lib/runtimes.mjs': readFileSync(new URL('./runtimes.mjs', import.meta.url), 'utf8'),
  });
  writeFileSync(join(settingsRepository, '.agents', 'factory-settings.json'), settingsText({ greptile: true }));
  pinGit(settingsRepository, 'commit', '-q', '-am', 'greptile');
  const owed = command({ ...fixture, head: pinGit(settingsRepository, 'rev-parse', 'HEAD') }, { settingsRepository, statuses: {} });
  const owedExit = await owed.result;
  const owedOutput = owed.invocationOutput();
  assert.deepEqual(unexpectedCalls, [], owedOutput);
  assert.deepEqual({ exit: owedExit, writes: owed.queueCalls.filter(({ operation }) => operation !== 'read') }, { exit: 1, writes: [] }, owedOutput);
  assert.match(owedOutput, /\bsettings\b/u);
  assert.doesNotMatch(owedOutput, /cannot be judged|unexpected/u);
  assertNoReservation();
});

// new behaviour: readback and withdrawal settle the exact native entry without taking a local delivery lane.
test('ANTI-REGRESSION: Herdr observes and withdraws only the exact native queue entry', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t);
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const moved = {
    headRefOid: other.head, isInMergeQueue: true,
    mergeQueueEntry: { ...occupied.mergeQueueEntry, pullRequest: { id, number, headRefOid: other.head } },
  };
  const replaced = { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, id: 'MQE_replacement' } };
  const foreign = { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, pullRequest: { id: other.id, number, headRefOid: head } } };
  const merged = { state: 'MERGED', mergedAt: MERGED_PR.mergedAt, mergeCommit: MERGED_PR.mergeCommit };
  const terminalEvents = [
    { __typename: 'MergedEvent', id: 'ME_queue_alpha', commit: merged.mergeCommit },
    { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_merged', reason: 'merged' },
  ];
  const mergedOriginal = { ...merged, timelineItems: queueTimeline([queueAddition(additionId), ...terminalEvents]) };
  const replacementAdditionId = 'ATMQE_queue_replacement';
  const replacementHistory = [
    queueAddition(additionId),
    { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_evicted', reason: 'evicted' },
    queueAddition(replacementAdditionId),
  ];
  const mergedReplacement = { ...merged, timelineItems: queueTimeline([...replacementHistory, ...terminalEvents]) };
  // These fixture hashes were computed independently from the literal tuples.
  const admissionReceipt = 'cafc54f8758da9e37a76b561be9952dd71580dd6a022415484c9aed0941faf6b';
  const replacementReceipt = '2172017027028a986633e25d6bdea69bebb8b855f96b709d16c7a4199e479958';
  const read = { operation: 'read', number };
  const enqueue = { operation: 'enqueue', id: [id], head: [head] };
  const dequeue = { operation: 'dequeue', id: [id] };

  const run = async (condition, options, exit, calls, notice = /./u, identities = [], mergedLabel = false) => {
    const { job, result, queueCalls, invocationHistory, invocationOutput } = command(fixture, options);
    const actual = await result;
    const output = invocationOutput();
    assert.deepEqual(unexpectedCalls, [], condition);
    assert.equal(actual, exit, `${condition}: ${output}`);
    assert.deepEqual(queueCalls, calls, condition);
    const labels = invocationHistory();
    assert.deepEqual(labels.filter(({ phase }) => phase === 'merged'), mergedLabel
      ? [{ address: job.address, phase: 'merged', repo: DELIVERY_REPO, pr: number }] : [], condition);
    if (exit === 74 || exit === 75) {
      assert.doesNotMatch(output, /Delivery stopped/i, condition);
      assert.equal(labels.some(({ phase }) => phase === 'stopped'), false, condition);
    }
    assert.match(output, notice, condition);
    for (const value of identities) assert.ok(output.includes(value), `${condition}: ${output}`);
    if (options.mode === '--queue-withdraw' && exit !== 0) assert.doesNotMatch(output, /\bwithdrawn\b/i, condition);
    assertNoReservation();
    return output;
  };

  const target = [`${DELIVERY_REPO}#${number}`, head];
  const exactEntry = [...target, entry];
  const issuedReceipt = [...target, `${entry} (admission receipt ${admissionReceipt})`];
  await t.test('enqueue reports the verified admission receipt', async () => {
    await run('enqueue with a distinct group commit', {}, 0, [read, enqueue], /\benqueued\b/i, issuedReceipt);
  });
  await t.test('readback reports the same verified admission receipt', async () => {
    await run('read back the original entry after an unreadable enqueue', {
      enqueueReply: '{', observations: [{ pull: occupied }],
    }, 0, [read, enqueue, read], /\bobserved\b/i, issuedReceipt);
  });
  const nonconfirming = JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: null } } });
  for (const [condition, observation] of [
    ['no occupied entry', {}],
    ['another repository', { repoId: 'R_other_repository', pull: occupied }],
    ['another PR in the entry', { pull: foreign }],
    ['a moved branch head', { pull: moved }],
    ['unreadable observation', { unreadable: true }],
  ]) {
    await run(`unknown submission with ${condition}`, { enqueueReply: nonconfirming, observations: [observation] },
      74, [read, enqueue, read], /\bunknown\b/i, target);
  }

  await t.test('an occupied entry with ambiguous admission history leaves submission unknown', async () => {
    const output = await run('unknown submission with an eviction and readdition', {
      enqueueReply: nonconfirming,
      observations: [{ pull: { ...replaced, timelineItems: queueTimeline(replacementHistory) } }],
    }, 74, [read, enqueue, read], /\bunknown\b/i, target);
    assert.doesNotMatch(output, /\badmission receipt\b/i);
  });

  const discovery = { mode: '--queue-status' };
  const status = { ...discovery, entryId: entry };
  await run('discover the exact occupied entry without an ID', { ...discovery, observations: [{ pull: occupied }] },
    0, [read], /\bobserved\b/i, exactEntry);
  await run('discovery cannot confirm a merge', { ...discovery, observations: [{ pull: merged }] }, 1, [read]);
  await run('the recorded entry is active', { ...status, observations: [{ pull: occupied }] },
    75, [read], /\b(queued|pending)\b/i, exactEntry);
  await run('the recorded entry is unmergeable', {
    ...status, observations: [{ pull: { ...occupied, mergeQueueEntry: { ...occupied.mergeQueueEntry, state: 'UNMERGEABLE' } } }],
  }, 1, [read], /\bunmergeable\b/i, exactEntry);
  await run('status response is unreadable', { ...status, observations: [{ unreadable: true }] }, 74, [read], /\bunknown\b/i);
  for (const [condition, pull, marked] of [
    ['the card has a hold marker', occupied, true],
    ['the merge has a hold marker', merged, true],
    ['the branch head changed', moved, false],
    ['the queue evicted the entry', {}, false],
    ['the queue replaced the entry', replaced, false],
    ['a different head merged', { ...merged, headRefOid: other.head }, false],
    ['the merge has no valid time', { ...merged, mergedAt: 'not a timestamp' }, false],
    ['the merge has no full commit', { ...merged, mergeCommit: { oid: '293f07c' } }, false],
  ]) {
    await run(condition, { ...status, marked, observations: [{ pull }] }, 1, [read]);
  }
  const statusWithAdmission = { ...status, admissionReceipt };
  const exactMerge = [...target, merged.mergedAt, merged.mergeCommit.oid];
  const unknownAdmission = /^(?=.*\b(?:unknown|uncertain|unavailable|ambiguous|cannot|could not|unable|missing)\b)(?=.*\b(?:admission|addition|attempt|episode|history)\b)/is;
  await t.test('a recorded entry ID alone cannot confirm the original attempt merged', async () => {
    await run('the exact merge has no recorded admission receipt', { ...status, observations: [{ pull: mergedOriginal }] },
      74, [read], unknownAdmission, exactMerge);
  });
  await t.test('the recorded admission receipt confirms the exact reviewed merge', async () => {
    await run('the original attempt merged', { ...statusWithAdmission, observations: [{ pull: mergedOriginal }] },
      0, [read], /\bmerged\b/i, exactMerge, true);
  });
  await t.test('a replacement attempt on the same reviewed head holds closeout', async () => {
    await run('a replacement attempt merged the exact reviewed head', {
      ...statusWithAdmission, observations: [{ pull: mergedReplacement }],
    }, 1, [read], /\b(?:replac\w*|evict\w*)\b/i, exactMerge);
  });
  await t.test('a replacement entry’s receipt cannot confirm the original entry merged', async () => {
    await run('the original entry is paired with a genuine replacement receipt', {
      ...status, admissionReceipt: replacementReceipt,
      observations: [{ pull: mergedReplacement }],
    }, 74, [read], unknownAdmission,
    [`GitHub merged ${DELIVERY_REPO}#${number} at ${head} at ${merged.mergedAt} as ${merged.mergeCommit.oid}.`]);
  });
  await t.test('a merge with truncated history and no recorded addition holds closeout', async () => {
    const timelineItems = queueTimeline(terminalEvents, true);
    await run('the original admission is missing from the timeline window', {
      ...statusWithAdmission, observations: [{ pull: { ...merged, timelineItems } }],
    }, 74, [read], unknownAdmission, exactMerge);
  });

  const withdraw = { mode: '--queue-withdraw', entryId: entry };
  await run('withdraw the marked card’s recorded entry', { ...withdraw, marked: true, observations: [{ pull: occupied }, {}] },
    0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  await run('withdraw the recorded entry after the branch head moves', {
    ...withdraw, observations: [{ pull: moved }, { pull: { headRefOid: other.head } }],
  }, 0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  await run('refuse a replacement without dequeuing', { ...withdraw, observations: [{ pull: replaced }] }, 1, [read]);
  await run('the merge won the withdrawal race', { ...withdraw, observations: [{ pull: occupied }, { pull: merged }] },
    1, [read, dequeue, read], /\brace(?:d)?\b/i, exactEntry);
  await run('withdrawal verification is unreadable', { ...withdraw, observations: [{ pull: occupied }, { unreadable: true }] },
    74, [read, dequeue, read], /\bunknown\b/i, exactEntry);

  await t.test('status refuses a merge object ID encoded as an array', async () => {
    const malformedMerge = { ...merged, mergeCommit: { oid: [merged.mergeCommit.oid] } };
    await run('merge object ID is an array', { ...status, observations: [{ pull: malformedMerge }] }, 1, [read]);
  });
  await t.test('status preserves the live delivery when the origin lookup is unavailable', async () => {
    await run('origin repository lookup is unavailable', { ...status, originUnavailable: true }, 74, [], /\bunknown\b/i);
  });
  for (const [reason, marker] of Object.entries({
    'a different repository': { markerRepositoryId: 'R_other_repository' },
    'a different issue number': { markerCard: other.card },
    'another labels page': { paginatedLabels: true },
  })) {
    await t.test(`marked withdrawal is uncertain when the marker reply has ${reason}`, async () => {
      await run(reason, { ...withdraw, ...marker, marked: true, observations: [{ pull: occupied }] },
        74, [read], /\bunknown\b.*\bcard marker\b/i, exactEntry);
    });
  }
  await t.test('withdraws the marked card’s recorded entry when its comments have another page', async () => {
    await run('withdraw a marked entry from a card with paginated comments', {
      ...withdraw, marked: true, busyCard: true, observations: [{ pull: occupied }, {}],
    }, 0, [read, dequeue, read], /\bwithdrawn\b/i, exactEntry);
  });
});

// new behaviour: the native queue route records job history only at its two verified outcomes, a verified admission
// (`deliver`) and a verified merge (`merge`), and once each however often the outcome is reported again.
test('queue delivery records deliver at verified admission and merge at verified merge, once each', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, unexpectedCalls } = queueDeliveryWorld(t);
  const state = mkdtempSync(join(tmpdir(), 'queue-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const [fixture, other] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const fileOf = ({ card }) => join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', `${card}.jsonl`);
  const recorded = (pull = fixture) => {
    if (!existsSync(fileOf(pull))) return [];
    const { records, problems } = parseJobHistory(readFileSync(fileOf(pull), 'utf8'));
    assert.deepEqual(problems, []);
    return /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
  };
  const run = async (options, exit, pull = fixture) => {
    const { result, invocationOutput } = command(pull, { history: state, ...options });
    assert.equal(await result, exit, invocationOutput());
    assert.deepEqual(unexpectedCalls, []);
  };
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const mergedOriginal = {
    state: 'MERGED', mergedAt: MERGED_PR.mergedAt, mergeCommit: MERGED_PR.mergeCommit,
    timelineItems: queueTimeline([queueAddition(additionId),
      { __typename: 'MergedEvent', id: 'ME_queue_alpha', commit: MERGED_PR.mergeCommit },
      { __typename: 'RemovedFromMergeQueueEvent', id: 'RFMQE_queue_merged', reason: 'merged' }]),
  };
  const admissionReceipt = 'cafc54f8758da9e37a76b561be9952dd71580dd6a022415484c9aed0941faf6b';
  const steps = () => recorded().map((record) => [record.event.value, record.pr.value]);

  await run({}, 0);
  assert.deepEqual(steps(), [['deliver', number]]);
  const [deliver] = recorded();
  assert.equal(deliver.at.source, 'observed');
  assert.deepEqual(deliver.phase, { value: 'deliver', source: 'observed' });
  assert.deepEqual(deliver.repository, { value: DELIVERY_REPO, source: 'observed' });
  assert.equal(deliver.issue.value, fixture.card);
  assert.deepEqual(deliver.pr, { value: number, source: 'observed' });

  await run({}, 0);
  await run({ mode: '--queue-status', observations: [{ pull: occupied }] }, 0);
  assert.deepEqual(steps(), [['deliver', number]], 'a second admission report adds no second deliver');

  const status = { mode: '--queue-status', entryId: entry, admissionReceipt, observations: [{ pull: mergedOriginal }] };
  await run(status, 0);
  assert.deepEqual(steps(), [['deliver', number], ['merge', number]]);
  const merge = recorded()[1];
  assert.equal('phase' in merge, false);
  assert.deepEqual(merge.repository, { value: DELIVERY_REPO, source: 'observed' });
  assert.deepEqual(merge.pr, { value: number, source: 'observed' });
  await run({ ...status, observations: [{ pull: mergedOriginal }] }, 0);
  assert.deepEqual(steps(), [['deliver', number], ['merge', number]], 'a second merge report adds no second merge');

  const nonconfirming = JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: null } } });
  await run({ enqueueReply: nonconfirming, observations: [{}] }, 74, other);
  assert.deepEqual(recorded(other), [], 'an unverified admission records nothing');
});

// existing behaviour: a withdrawal reports the card open again, and open is the outcome a verified admission records,
// so the withdrawal itself records nothing.
test('a queue withdrawal records nothing', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const { command, unexpectedCalls } = queueDeliveryWorld(t);
  const state = mkdtempSync(join(tmpdir(), 'queue-withdraw-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const [fixture] = QUEUE_PULLS;
  const { number, id, head, entry, additionId } = fixture;
  const occupied = {
    isInMergeQueue: true,
    mergeQueueEntry: {
      id: entry, headCommit: { oid: QUEUE_GROUP_HEAD }, state: 'AWAITING_CHECKS',
      pullRequest: { id, number, headRefOid: head },
    },
    timelineItems: queueTimeline([queueAddition(additionId)]),
  };
  const { result, invocationOutput } = command(fixture, {
    history: state, mode: '--queue-withdraw', entryId: entry, marked: true, observations: [{ pull: occupied }, {}],
  });
  assert.equal(await result, 0, invocationOutput());
  assert.match(invocationOutput(), /\bwithdrawn\b/i);
  assert.deepEqual(unexpectedCalls, []);
  assert.deepEqual(readdirSync(state), [], 'a withdrawal wrote a history file');
});

test('Herdr delivery queues jobs on the same repository and isolates other repositories', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  assertDeliveryOff(deliveryWire(t));
  const world = deliveryWorld(t);
  const a = world.job(17);
  const b = world.job(18);
  const c = world.job(19, { repo: 'example/two' });
  /** @type {[ReturnType<ReturnType<typeof deliveryWorld>["job"]>, { result: Promise<number> }][]} */
  const holds = [];
  try {
    const first = a.go(HOLD);
    holds.push([a, first]);
    await heldDelivery(world, a, first);
    assert.deepEqual(readdirSync(world.lockRoot), [DELIVERY_LOCK_LEAF]);
    assert.equal(existsSync(join(world.lockRoot, 'R_kgDO')), false);
    const leaf = join(world.lockRoot, DELIVERY_LOCK_LEAF);
    const record = lstatSync(join(leaf, 'ready.json'), { bigint: true });
    const results = [];
    for (const path of [join(leaf, 'delivery.lock'), join(leaf, `ready-${record.dev}-${record.ino}.lock`)]) {
      const probe = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
      probe?.release();
      results.push(probe);
    }
    assert.deepEqual(results, [undefined, undefined], 'the first job holds both delivery locks');
    const stableLock = join(leaf, 'delivery.lock');
    const inode = lstatSync(stableLock).ino;
    // The record lock's first attempt reports one used-up wait; the holder retries instead of stopping.
    const recordCalls = [];
    const lockRecord = (path, options) => {
      recordCalls.push(path);
      return recordCalls.length === 1 ? undefined : lockLeadFile(path, options);
    };
    const competing = b.go(HOLD, { lockRecord });
    holds.push([b, competing]);
    await b.waitLabel(CONTENTION_WAIT);
    assert.equal(b.history().at(-1)?.phase, 'waiting');
    assert.equal(competing.done, false);
    const independent = c.go(HOLD);
    holds.push([c, independent]);
    await heldDelivery(world, c, independent);
    assert.equal(first.done, false);
    assert.equal(competing.done, false);
    assert.equal(await a.run(READY), 0);
    await stopDelivery(a, first);
    await heldDelivery(world, b, competing);
    assert.doesNotMatch(b.output.join('\n'), /could not be locked/);
    assert.equal(lstatSync(stableLock).ino, inode);
    assert.equal(externalLockProbe(stableLock), 'busy');
    await stopDelivery(b, competing);
    await stopDelivery(c, independent);

    // A job whose terminal vanishes while its record lock is busy stops on the liveness check, not after another wait.
    const gone = world.job(20);
    const vanishCalls = [];
    const vanish = (path, options) => {
      vanishCalls.push(path);
      if (vanishCalls.length > 1) return lockLeadFile(path, options);
      world.terminals.delete(gone.address);
      return undefined;
    };
    const vanished = gone.go(HOLD, { lockRecord: vanish });
    holds.push([gone, vanished]);
    await world.observed(() => vanished.done || world.sleeping(gone));
    assert.deepEqual([recordCalls.length, vanishCalls.length], [2, 1]);
    assert.equal(recordCalls[1], recordCalls[0]);
    assert.match(recordCalls[0], /ready-\d+-\d+\.lock$/);
    assert.equal(vanished.done, true);
    assert.equal(await vanished.result, 1);
    assert.match(gone.output.join('\n'), /could not verify the delivery job: no such terminal/);
    const free = await lockLeadFile(stableLock, { waitMs: 0 });
    assert.ok(free, 'the lane is free');
    free.release();

    for (const loss of ['holder process', 'terminal']) {
      const next = deliveryWorld(t);
      const runtime = await nodeProcessFixture(t, { root: next.scratch }, 'scripts/merge-watch.mjs', '--hold-delivery');
      const former = next.job(17, { pid: runtime.pid });
      const later = next.job(18);
      const holding = await heldDelivery(next, former);
      const contender = later.go(HOLD);
      await later.waitLabel(CONTENTION_WAIT);
      if (loss === 'holder process') {
        const exited = once(runtime.child, 'exit');
        runtime.child.kill('SIGTERM');
        await exited;
      } else {
        next.terminals.delete(former.address);
      }
      next.tick(5_000);
      assert.equal(await holding.result, 1);
      assert.match(former.output.join('\n'), /delivery stopped/i);
      if (loss === 'holder process') assert.equal(former.history().at(-1)?.phase, 'stopped');
      else assert.deepEqual(former.history().filter(({ phase }) => phase === 'stopped'), []);
      await heldDelivery(next, later, contender);
      await stopDelivery(later, contender);
    }
  } finally {
    for (const [job] of holds) job.stop();
    for (const [, hold] of holds) await hold.result;
  }
});

// new behaviour: a held delivery whose record lock file is replaced ends, and no later hold removes the replacement
test('ANTI-REGRESSION: a Herdr delivery holder stops when its record lock is replaced', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job17 = world.job(17);
  const job18 = world.job(18);
  const hold = job17.go(HOLD);
  let next;
  try {
    await heldDelivery(world, job17, hold);
    const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
    const sidecars = readdirSync(lane).filter((name) => /^ready-.*\.lock$/.test(name));
    assert.equal(sidecars.length, 1, `the lane holds one record lock: ${readdirSync(lane).join(', ')}`);
    const sidecar = join(lane, sidecars[0]);
    const replacement = join(lane, 'replacement.lock');
    writeFileSync(replacement, 'recovery', { flag: 'wx', mode: 0o600 });
    const replacedInode = lstatSync(replacement).ino;
    renameSync(replacement, sidecar);

    const sleeps = world.sleepCount(job17);
    world.tick(5_000);
    await world.observed(() => hold.done || world.sleepCount(job17) > sleeps);
    assert.equal(hold.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await hold.result, 1);
    assert.match(job17.output.join('\n'), /changed while locked/);

    // Whether this hold succeeds depends on whether its record reuses the inode; either way the replacement stays.
    const later = job18.go(HOLD);
    next = later;
    await world.observed(() => later.done || world.sleeping(job18));
    assert.equal(lstatSync(sidecar).ino, replacedInode);
    assert.equal(readFileSync(sidecar, 'utf8'), 'recovery');
  } finally {
    job17.stop();
    await hold.result;
    if (next) {
      job18.stop();
      await next.result;
    }
  }
});

// new behaviour: a delivery form passes over a top-level settings key its pinned copy does not know and still refuses a
// retired one beside it; the pull request's own required check judges the new key.
test('ANTI-REGRESSION: Herdr delivery holds and readies a pull request whose settings add a key its pinned copy does not know', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  await refusedSettings(t, 'preApprovedRun', '{"version":1,"herdr":true,"futureSetting":"on","preApprovedRun":true}', /preApprovedRun is retired/);

  const world = deliveryWorld(t);
  const job = world.job(17);
  writeFileSync(join(job.worktree, '.agents', 'factory-settings.json'), settingsText({ futureSetting: 'on' }));
  const hold = await heldDelivery(world, job);
  try {
    await armPrior(world, job);
    const watched = [];
    assert.equal(await job.run(['17', '--held-delivery'], { watch: async (_pr, { output, coordinated }) => {
      watched.push(coordinated.head);
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    } }), 0, job.output.join('\n'));
    assert.deepEqual(watched, [OID]);
    world.setProvider(MERGED_PR);
    assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
    assert.equal(job.history().at(-1)?.phase, 'merged', 'the exact read of the merged pull request labels the row merged');
  } finally {
    await stopDelivery(job, hold);
  }
  assert.equal(job.output.some((line) => /holds a key besides/.test(line)), false, job.output.join('\n'));
});

// new behaviour: a held delivery's merge watch reads GitHub through the watch's own read, never the delivery's own `gh`.
test("a held Herdr delivery hands its merge watch the watch's own GitHub read", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const hold = await heldDelivery(world, job);
  try {
    await armPrior(world, job);
    const ghRead = async () => { throw new Error('the stub watch makes no GitHub read'); };
    const handed = [];
    assert.equal(await job.run(['17', '--held-delivery'], { ghRead, watch: async (_pr, { output, ghExec, coordinated }) => {
      handed.push(ghExec);
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    } }), 0, job.output.join('\n'));
    assert.equal(handed.length, 1, 'the delivery opens one watch');
    assert.ok(handed[0] === ghRead, handed[0] === job.ghExec ? "the watch was handed the delivery's own gh" : 'the watch was handed another read');
  } finally {
    await stopDelivery(job, hold);
  }
});

// The Windows process chain a job's delivery runs in: the delivery under claude.exe, which the job terminal's foreground (pid 4100) started.
const windowsProcessTable = () => [
    { pid: process.pid, ppid: 4300, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4300, ppid: 4100, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
];

// new behaviour: on Windows the delivery lane, like the cap lock, accepts only a folder inside the user profile.
test('ANTI-REGRESSION: on Windows the delivery lane refuses a lane folder outside the user profile', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(world.scratch, 'outside-lanes');
  mkdirSync(lockRoot, { mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane directory must be inside the user profile on Windows.']);
  assert.deepEqual(readdirSync(lockRoot), [], 'no reservation is left in the lane folder');
  assert.notEqual(job.history().at(-1)?.phase, 'waiting', 'the job holds no waiting reservation');
});

// new behaviour: on Windows the merge-watch state folder, like the lane, accepts only a folder inside the user profile.
// The state folder is checked before the lane, so a lane the profile rule would refuse never masks it. The existing lane
// test is the control: with the default state folder inside the profile, the refusal moves on to the lane.
test('ANTI-REGRESSION: on Windows the delivery state folder is refused outside the user profile', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const outsideState = join(world.scratch, 'outside-state');
  mkdirSync(outsideState, { mode: 0o700 });
  const job = world.job(17, { watchDir: outsideState });
  const accountHome = join(world.scratch, 'account');
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot: world.lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state directory must be inside the user profile on Windows.']);
});

// new behaviour: on Windows the job proof walks the delivery's parent processes to the first claude.exe, whose parent must
// be the job terminal's foreground. The foreground passes the Linux name and folder check, so only the chain can refuse it.
test('ANTI-REGRESSION: on Windows delivery refuses a process chain with no claude.exe under the job terminal', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4200, started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4200, ppid: 4100, started: '20261126210200.000000+000', args: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoProfile' },
    { pid: 4100, ppid: 4000, started: '20261126210100.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\coordinator.mjs launch-job' },
    { pid: 4000, ppid: 1, started: '20261126210000.000000+000', args: 'powershell.exe -NoExit' },
  ];
  const overrides = { platform: 'win32', accountHome: join(world.scratch, 'account'), readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
  assert.deepEqual(readdirSync(world.lockRoot), [], 'no reservation is left in the lane folder');
  assert.notEqual(job.history().at(-1)?.phase, 'waiting', 'the job holds no waiting reservation');
});

// new behaviour: on Windows the job proof walks past the delivery's intermediate parents to the nearest claude.exe.
test('on Windows delivery passes the job proof through an intermediate parent below claude.exe', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4200, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4200, ppid: 4300, name: 'powershell.exe', started: '20261126210250.000000+000', args: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoProfile' },
    { pid: 4300, ppid: 4100, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
  ];
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the proof passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// Simulates on Linux a path the host normalize rewrites: git for Windows and Herdr print one the host form differs from.
const unnormalized = (path) => path.replace(/\/([^/]+)$/, '//$1');

// new behaviour: on Windows delivery compares the paths git and Herdr print after normalizing them, not in their own form.
test("on Windows delivery compares git's and Herdr's paths in their normalized form", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100, cwd: unnormalized(job.worktree) });
  job.terminal.cwd = unnormalized(job.root);
  const listed = gitFor(settingsText(), [], { root: unnormalized(job.root), registered: [{ path: unnormalized(job.worktree), branch: 'refs/heads/job/17' }] });
  const gitExec = (args) => {
    if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
    if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return unnormalized(job.worktree) + '\n';
    return listed(args);
  };
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, gitExec, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the worktree check passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// new behaviour: Windows paths are case-insensitive, so Herdr's launch folder in another letter case is the same folder.
test("on Windows delivery reads git's and Herdr's paths as the same folder whatever their letter case", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  job.terminal.cwd = job.root.toUpperCase();
  assert.notEqual(job.terminal.cwd, job.root);
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  // This host is not Windows, so the lane folder's own check is the next to refuse; reaching it shows the worktree check passed.
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);

  // A launch from the worktree in another letter case is the same folder too.
  const worktreeJob = world.job(18);
  assert.ok(worktreeJob.terminal.foreground);
  Object.assign(worktreeJob.terminal.foreground, { pid: 4100 });
  worktreeJob.terminal.cwd = worktreeJob.worktree.toUpperCase();
  assert.notEqual(worktreeJob.terminal.cwd, worktreeJob.worktree);
  const worktreeOverrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  assert.equal(await worktreeJob.run(HOLD, worktreeOverrides), 1, worktreeJob.output.join('\n'));
  assert.deepEqual(worktreeJob.output, ['Delivery stopped: the delivery lane path must be physical and absolute.']);
});

// new behaviour: the state folder exclusion compares case-insensitively on Windows. The registered worktree is real on disk,
// and only git's listing spells it in another letter case, so only the exclusion can refuse the state folder inside it.
test('ANTI-REGRESSION: on Windows the delivery state folder is refused inside a job worktree spelled with another letter case', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const accountHome = join(world.scratch, 'account');
  const other = join(accountHome, 'other-worktree');
  const insideOther = join(other, 'state');
  mkdirSync(insideOther, { recursive: true, mode: 0o700 });
  const job = world.job(17, { watchDir: insideOther });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const listed = gitFor(settingsText(), [], { root: job.root, registered: [
    { path: job.worktree, branch: 'refs/heads/job/17' }, { path: other.toUpperCase(), branch: 'refs/heads/job/18' }] });
  const gitExec = (args) => {
    if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return DELIVERY_ORIGIN + '\n';
    if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return job.worktree + '\n';
    return listed(args);
  };
  const table = windowsProcessTable();
  const overrides = { platform: 'win32', accountHome, lockRoot: world.lockRoot, gitExec, readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the merge-watch state path is within a writable job or temporary directory.']);
});

// new behaviour: on Windows delivery refuses a job whose Herdr launch folder is missing, as the exact comparison did.
test('ANTI-REGRESSION: on Windows delivery refuses a job whose Herdr launch folder is missing', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  Object.assign(job.terminal, { cwd: null });
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
});

// new behaviour: on Windows delivery refuses a launch folder that names another folder, as the exact comparison did.
test('ANTI-REGRESSION: on Windows delivery refuses a job whose Herdr launch folder names another folder', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { recursive: true, mode: 0o700 });
  const overrides = { platform: 'win32', accountHome, lockRoot, readProcessTable: windowsProcessTable, readProcessStart: () => '638680000000000000' };
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  Object.assign(job.terminal, { cwd: world.job(37, { repo: 'example/two' }).root });
  assert.equal(await job.run(HOLD, overrides), 1, `another folder: ${job.output.join('\n')}`);
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.'], 'another folder');
});

// new behaviour: the comparison resolves nothing, so a launch folder without a drive is never the current drive's folder.
test('ANTI-REGRESSION: on Windows a launch folder that names no drive is not the drive\'s folder', () => {
  for (const folder of ['\\r', 'C:r', null]) assert.equal(sameLaunchFolder(folder, 'C:\\r', 'win32'), false, String(folder));
  assert.equal(sameLaunchFolder('c:\\R', 'C:\\r', 'win32'), true);
  assert.equal(sameLaunchFolder('/r', '/r', 'linux'), true);
  assert.equal(sameLaunchFolder('/R', '/r', 'linux'), false);
});

// new behaviour: on Windows the nearest claude.exe must be a child of the job terminal's foreground, however it is named.
test('on Windows delivery refuses a nearest claude.exe that the job terminal did not start', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  assert.ok(job.terminal.foreground);
  Object.assign(job.terminal.foreground, { pid: 4100 });
  const table = [
    { pid: process.pid, ppid: 4300, name: 'node.exe', started: '20261126210300.000000+000', args: '"C:\\Program Files\\nodejs\\node.exe" C:\\r\\scripts\\merge-watch.mjs --hold-delivery' },
    { pid: 4300, ppid: 4000, name: 'claude.exe', started: '20261126210200.000000+000', args: 'C:\\Users\\a\\.local\\bin\\claude.exe' },
    { pid: 4000, ppid: 4100, name: 'powershell.exe', started: '20261126210100.000000+000', args: 'powershell.exe -NoExit' },
  ];
  const overrides = { platform: 'win32', accountHome: join(world.scratch, 'account'), readProcessTable: () => table, readProcessStart: () => '638680000000000000' };
  assert.equal(await job.run(HOLD, overrides), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: the native job does not match its registered physical worktree.']);
});

// new behaviour: Windows has no /proc, so the delivery reads its own start time from Get-Process.
test('on Windows the delivery process start time is read through PowerShell', () => {
  const calls = [];
  const exec = (file, args, options) => {
    calls.push({ file, args, pid: options.env.FABRAIK_DELIVERY_PID });
    return '638680000000000000\r\n';
  };
  // The fake returns the string `encoding: 'utf8'` gives, which execFileSync's declared Buffer overloads do not admit.
  const start = deliveryProcessStart(4242, 'win32', /** @type {typeof execFileSync} */ (/** @type {unknown} */ (exec)));
  assert.equal(start, '638680000000000000');
  assert.deepEqual(calls, [{ file: 'powershell.exe', pid: '4242',
    args: ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id $env:FABRAIK_DELIVERY_PID).StartTime.ToUniversalTime().Ticks'] }]);
});

// existing behaviour: coordinated delivery runs on Linux and Windows only.
test('delivery on macOS is still refused', { timeout: 30_000 }, async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const job = deliveryWorld(t).job(17);
  assert.equal(await job.run(HOLD, { platform: 'darwin' }), 1, job.output.join('\n'));
  assert.deepEqual(job.output, ['Delivery stopped: coordinated delivery requires Linux.']);
});

test('ANTI-REGRESSION: Herdr readiness waits for the new attempt after a stopped delivery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  job.terminal.labels['fabraik.delivery'] = JSON.stringify({ phase: 'stopped', reason: 'The previous delivery ended.' });
  const readyPath = join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json');
  const readiness = job.go(READY);
  let hold;
  try {
    await world.observed(() => readiness.done || world.sleeping(job));
    const waitedBeforeHold = !readiness.done;
    hold = job.go(HOLD);
    const holder = hold;
    await world.observed(() => holder.done || existsSync(readyPath));
    assert.equal(holder.done, false, job.output.join('\n'));
    assert.ok(existsSync(readyPath));
    world.tick(1_000);
    assert.equal(await readiness.result, 0, job.output.join('\n'));
    assert.equal(waitedBeforeHold, true, 'readiness waits while the new reservation is pending');
  } finally {
    job.stop();
    await readiness.result;
    await hold?.result;
  }
});

test('ANTI-REGRESSION: Herdr clears a completed wait from the reservation row', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const b = world.job(18);
  const first = a.go(HOLD);
  let competing;
  try {
    await heldDelivery(world, a, first);
    competing = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);
    assert.equal(b.history().at(-1)?.phase, 'waiting');
    a.stop();
    await first.result;
    await heldDelivery(world, b, competing);
    assert.equal(b.terminal.labels['fabraik.delivery'], undefined);
  } finally {
    a.stop();
    b.stop();
    await first.result;
    await competing?.result;
  }
});

test('ANTI-REGRESSION: Herdr releases a ready reservation without reporting failure', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const open = { phase: 'open', repo: DELIVERY_REPO, pr: 17 };
  const releases = [];
  for (const observeOpen of [false, true]) {
    const world = deliveryWorld(t);
    const job = world.job(17);
    const hold = job.go(HOLD);
    let exit;
    try {
      await heldDelivery(world, job, hold);
      if (observeOpen) {
        assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
        assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);
      }
    } finally {
      job.stop();
      exit = await hold.result;
    }
    const value = job.terminal.labels['fabraik.delivery'];
    releases.push({ exit, label: value && JSON.parse(value) });
  }
  assert.deepEqual(releases, [{ exit: 0, label: undefined }, { exit: 0, label: open }]);
});

test('ANTI-REGRESSION: Herdr viewing a delivery keeps its live reservation', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { address: 't14g', parent: 't9y' });
  const hold = job.go(HOLD);
  const open = { phase: 'open', repo: DELIVERY_REPO, pr: 17 };
  try {
    await heldDelivery(world, job, hold);
    assert.equal(await job.run(['--delivery-pr', '17', OID]), 0, job.output.join('\n'));
    assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);

    const labels = { ...job.terminal.labels, 'herdr.seen': '0', 'herdr.pinned': '1' };
    job.terminal.labels = labels;
    const sleepCount = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => hold.done || world.sleepCount(job) > sleepCount);

    assert.equal(hold.done, false, job.output.join('\n'));
    assert.equal(await job.run(READY), 0, job.output.join('\n'));
    assert.deepEqual(JSON.parse(job.terminal.labels['fabraik.delivery']), open);
  } finally {
    job.stop();
    await hold.result;
  }
});

test('ANTI-REGRESSION: Herdr readiness ignores malformed records for unrelated repositories', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const foreign = world.job(18, { repo: 'example/two' });
  const hold = job.go(HOLD);
  try {
    await heldDelivery(world, job, hold);
    const repositoryId = 'R_example_two';
    const foreignLane = join(world.lockRoot, createHash('sha256').update(repositoryId).digest('hex'));
    mkdirSync(foreignLane, { mode: 0o700 });
    const foreignReady = join(foreignLane, 'ready.json');
    writeFileSync(foreignReady, JSON.stringify({
      repositoryId, origin: 'https://github.com/example/two.git', worktree: foreign.worktree,
      terminal: { address: foreign.address },
    }), { flag: 'wx', mode: 0o600 });
    const invalidRecord = await job.run(READY);
    writeFileSync(foreignReady, '{');
    const invalidJson = await job.run(READY);
    assert.deepEqual({ invalidRecord, invalidJson }, { invalidRecord: 0, invalidJson: 0 }, job.output.join('\n'));

    // A bound job reads readiness only where its origin verifies as its bound repository, and refuses before any lease read.
    const bound = { env: { HC_TERMINAL_ID: job.address, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
    const elsewhere = (args) => args[0] === 'repo'
      ? JSON.stringify({ id: 'R_other_repository', nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } })
      : job.ghExec(args);
    let leaseReads = 0;
    const countedLease = async () => {
      leaseReads += 1;
      throw new Error('the fixture counts lease reads');
    };
    const boundElsewhere = await job.run(READY, { ...bound, ghExec: elsewhere });
    await job.run(READY, { ...bound, ghExec: elsewhere, readDeliveryLease: countedLease });
    const boundHere = await job.run(READY, bound);
    assert.deepEqual({ boundElsewhere, leaseReads, boundHere }, { boundElsewhere: 1, leaseReads: 0, boundHere: 0 }, job.output.join('\n'));

    // A bound job whose origin verifies reads only its bound repository's lane, so a lease recorded for another repository id is not ready.
    rmSync(foreignReady);
    const foreignHold = foreign.go(HOLD);
    try {
      await world.observed(() => foreignHold.done || world.sleeping(foreign));
      assert.equal(foreignHold.done, false, foreign.output.join('\n'));
      assert.equal(await foreign.run(READY), 0, foreign.output.join('\n'));
      const boundToOther = { env: { HC_TERMINAL_ID: foreign.address, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
      const verifiesAsBound = (args) => args[0] === 'repo'
        ? JSON.stringify({ id: DELIVERY_ID, nameWithOwner: 'example/two', defaultBranchRef: { name: 'main' } })
        : foreign.ghExec(args);
      const sleeps = world.sleepCount(foreign);
      const otherLease = foreign.go(READY, { ...boundToOther, ghExec: verifiesAsBound });
      await world.observed(() => otherLease.done || world.sleepCount(foreign) > sleeps);
      if (!otherLease.done) world.tick(1_000);
      assert.equal(await otherLease.result, 75, foreign.output.join('\n'));
    } finally {
      foreign.stop();
      await foreignHold.result;
    }
  } finally {
    job.stop();
    await hold.result;
  }
});

// new behaviour: a bound Claude job reserves and submits only where its origin verifies as its bound repository id, and a
// mismatch is refused before the lane, the lease or the native queue.
test('a bound Claude delivery refuses an origin that is not its bound repository before any lane read', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const bound = (repositoryId) => ({ env: { HC_TERMINAL_ID: job.address, PRE_APPROVED_RUN_REPO: repositoryId } });
  const refused = job.go(HOLD, bound('R_other_repository'));
  await world.observed(() => refused.done || world.sleeping(job));
  const held = !refused.done;
  if (held) {
    // A held reservation is released before the test fails, so the failure cannot hang.
    try {
      await heldDelivery(world, job, refused);
    } finally {
      await stopDelivery(job, refused);
      job.restart();
    }
  }
  const hold = { held, status: held ? 'released' : await refused.result, lanes: readdirSync(world.lockRoot), receipt: existsSync(world.durable) };

  const { command, mutationAttempts, assertNoReservation, unexpectedCalls } = queueDeliveryWorld(t, { claude: true });
  const [fixture] = QUEUE_PULLS;
  const elsewhere = command(fixture, { boundRepository: 'R_other_repository' });
  const submit = { status: await elsewhere.result, enqueues: mutationAttempts.length };
  assert.deepEqual({ hold, submit }, {
    hold: { held: false, status: 1, lanes: [], receipt: false },
    submit: { status: 1, enqueues: 0 },
  }, `${job.output.join('\n')}\n${elsewhere.invocationOutput()}`);
  assertNoReservation();

  // The binding is the job's Herdr record label, not the caller's environment: an environment that omits the mark or
  // names another id cannot drop or replace it.
  const recorded = { held: false, status: 1, lanes: [], receipt: false };
  const holdWithRecord = async (recordId, env) => {
    const recordWorld = deliveryWorld(t);
    const recordJob = recordWorld.job(17);
    recordJob.terminal.labels['fabraik.repository'] = recordId;
    const attempt = recordJob.go(HOLD, { env: { HC_TERMINAL_ID: recordJob.address, ...env } });
    await recordWorld.observed(() => attempt.done || recordWorld.sleeping(recordJob));
    const heldNow = !attempt.done;
    if (heldNow) {
      try {
        await heldDelivery(recordWorld, recordJob, attempt);
      } finally {
        await stopDelivery(recordJob, attempt);
        recordJob.restart();
      }
    }
    return { held: heldNow, status: heldNow ? 'released' : await attempt.result, lanes: readdirSync(recordWorld.lockRoot), receipt: existsSync(recordWorld.durable) };
  };
  assert.deepEqual({
    recordOnly: await holdWithRecord('R_other_repository', {}),
    recordOverEnvironment: await holdWithRecord('R_other_repository', { PRE_APPROVED_RUN_REPO: DELIVERY_ID }),
    environmentOverRecord: await holdWithRecord(DELIVERY_ID, { PRE_APPROVED_RUN_REPO: 'R_other_repository' }),
  }, { recordOnly: recorded, recordOverEnvironment: recorded, environmentOverRecord: recorded }, 'the record decides the binding');
  const recordedHolder = deliveryWorld(t);
  const recordedJob = recordedHolder.job(17);
  recordedJob.terminal.labels['fabraik.repository'] = DELIVERY_ID;
  await stopDelivery(recordedJob, await heldDelivery(recordedHolder, recordedJob, recordedJob.go(HOLD)));

  const holder = await heldDelivery(world, job, job.go(HOLD, bound(DELIVERY_ID)));
  await stopDelivery(job, holder);
  const here = command(fixture, { boundRepository: DELIVERY_ID });
  assert.equal(await here.result, 0, here.invocationOutput());
  assert.deepEqual(here.queueCalls.filter(({ operation }) => operation === 'enqueue').length, 1, here.invocationOutput());
  assert.deepEqual(unexpectedCalls, []);
});

// existing behaviour: a held delivery whose readiness record was replaced ends instead of sleeping again
test('ANTI-REGRESSION: Herdr readiness requires the original locked record', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { codex: true });
  const holder = await heldDelivery(world, job);
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  const ready = join(lane, 'ready.json');
  const replacement = join(lane, 'replacement.json');
  const record = readFileSync(ready);
  try {
    const originalInode = lstatSync(ready).ino;
    writeFileSync(replacement, record, { flag: 'wx', mode: 0o600 });
    renameSync(replacement, ready);
    assert.notEqual(lstatSync(ready).ino, originalInode);
    assert.deepEqual(readFileSync(ready), record);
    assert.equal(externalLockProbe(join(lane, 'delivery.lock')), 'busy', 'the same-repository lock remains held');

    assert.equal(await job.run(READY), 1, 'the unlocked replacement cannot confirm readiness');
    assert.match(job.output.at(-1) ?? '', /reservation/i);

    const sleeps = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => holder.done || world.sleepCount(job) > sleeps);
    assert.equal(holder.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await holder.result, 1);
    assert.match(job.output.join('\n'), /ready\.json has more than one link/);
  } finally {
    job.stop();
    await holder.result;
  }
  assert.deepEqual(readFileSync(ready), record, 'the prior holder leaves the replacement alone');
});

// existing behaviour: a held delivery whose readiness record stops being a private file ends
test('ANTI-REGRESSION: a Herdr delivery holder stops when its readiness record stops being private', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17, { codex: true });
  const holder = await heldDelivery(world, job);
  try {
    chmodSync(join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json'), 0o644);
    const sleeps = world.sleepCount(job);
    world.tick(5_000);
    await world.observed(() => holder.done || world.sleepCount(job) > sleeps);
    assert.equal(holder.done, true, 'the holder stops instead of sleeping again');
    assert.equal(await holder.result, 1);
    assert.match(job.output.join('\n'), /not an owned private file/);
  } finally {
    job.stop();
    await holder.result;
  }
});

// existing behaviour: a Codex job's launch cwd must be the repository root
test('ANTI-REGRESSION: Herdr delivery refuses a Codex job not launched from the repository root', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const refused = world.job(17, { codex: true });
  refused.terminal.cwd = refused.worktree;
  assert.equal(await refused.run(['--delivery-pr', '17', OID]), 1, refused.output.join('\n'));
  assert.ok(refused.output.join('\n').split('\n').includes('Delivery stopped: the native job does not match its registered physical worktree.'), refused.output.join('\n'));
  const allowed = world.job(18, { codex: true });
  const hold = await heldDelivery(world, allowed);
  await stopDelivery(allowed, hold);
});

// The launch folder and exactly the labels a start sent its job's terminal, so a fixture default cannot hide a missing label.
function adoptLaunch(job, started) {
  const launch = started.runs().at(-1);
  job.terminal.cwd = launch[launch.indexOf('--cwd') + 1];
  job.terminal.labels = {};
  for (const [index, arg] of launch.entries()) {
    if (launch[index - 1] !== '--label') continue;
    const at = arg.indexOf('=');
    job.terminal.labels[arg.slice(0, at)] = arg.slice(at + 1);
  }
}

// new behaviour: a Claude job that start launches runs from the root, its Claude session in the worktree
test('a Claude job that start launches fresh passes the delivery worktree match', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(5);
  committedRoot(job.root);
  const started = jobFixture({ root: job.root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, job.root)], pages: READY_BOARD() });
  assert.equal(await started.start(5), 0, started.lines.join('\n'));
  adoptLaunch(job, started);
  await stopDelivery(job, await heldDelivery(world, job));
});

// new behaviour: an enrolled project's Claude job runs from the Home, which owns its workflow: the job is launched at the Home
// root, pinned to the Home's reviewed main in the Home's store, and told it is a Home job.
test("ANTI-REGRESSION: coordinator home: an enrolled Claude job launches at the Home root pinned to the Home's reviewed commit with the Home job prompt", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = committedRoot(dirname(dirname(enrolled)), pinGit, { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'] }),
    [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled, repository,
    repositoryId: 'R_enrolled', board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
  const homeMain = pinGit(home, 'rev-parse', 'refs/heads/main');
  assert.notEqual(homeMain, pinGit(enrolled, 'rev-parse', 'refs/heads/main'), 'the Home and the clone pin different commits');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  const git = gitFor(settingsText({ runtimes: ['claude'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository, git }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.equal(runFlag(run, '--cwd'), home, run.join(' '));
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  assert.ok(run.includes(`FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`), run.join(' '));
  assert.ok(runLabels(run).includes(`fabraik.workflow=${homeMain}`), runLabels(run).join(' '));
  assert.equal(run.at(-1), 'Run the resume skill for card #5 of the Home project enrolled as a Herdr job, from the Home root.');
  assert.equal(run.at(-1), coordinatorModule.homeJobPrompt(5, 'enrolled'));
});

// new behaviour: a Claude job that start resumes runs from the root, its Claude session in the worktree
test('a Claude job that start resumes passes the delivery worktree match', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(5);
  const main = pinGit(committedRoot(job.root), 'rev-parse', 'refs/heads/main');
  const started = resumeFixture(job.root);
  addKept(started, 't11', 5, 'live');
  launchesReplacement(started, 't20', workflowLabels(main));
  assert.equal(await started.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, started.lines.join('\n'));
  adoptLaunch(job, started);
  await stopDelivery(job, await heldDelivery(world, job));
});

// new behaviour: a Claude job is admitted only while its live Claude session is in its registered worktree
test('ANTI-REGRESSION: Herdr delivery admits a Claude job only while its live Claude session is in its registered worktree', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const refusal = 'Delivery stopped: the native job does not match its registered physical worktree.';
  const refuses = async (card, edit) => {
    const job = world.job(card);
    edit(job.terminal, job);
    assert.equal(await job.run(['--delivery-pr', String(card), OID]), 1, job.output.join('\n'));
    assert.ok(job.output.join('\n').split('\n').includes(refusal), job.output.join('\n'));
  };
  await refuses(31, (terminal, job) => { terminal.foreground.cwd = job.root; });
  await refuses(32, (terminal) => { terminal.foreground.cwd = world.job(36).worktree; });
  await refuses(33, (terminal) => { delete terminal.foreground; });
  await refuses(34, (terminal, job) => { terminal.foreground = { name: 'bash', cwd: job.worktree }; });
  await refuses(35, (terminal) => { terminal.cwd = world.job(37, { repo: 'example/two' }).root; });
  await refuses(38, (terminal, job) => { terminal.cwd = job.worktree; terminal.foreground = { name: 'bash', cwd: job.worktree }; });

  const root = world.job(17);
  await stopDelivery(root, await heldDelivery(world, root));
  const relaunched = world.job(18);
  relaunched.terminal.cwd = relaunched.worktree;
  await stopDelivery(relaunched, await heldDelivery(world, relaunched));
});

const WATCH_TIME = 'Thu Nov 19 12:00:00 2026';
const WATCH_SELF = { pid: process.pid, ppid: 1, started: WATCH_TIME, args: 'node scripts/merge-watch.mjs 17 --held-delivery' };
const WATCH_LAUNCH = { pid: 4200, ppid: process.pid, started: WATCH_TIME, args: 'gh webhook forward --repo example/one --events pull_request' };
const WATCH_FORWARD = { pid: 4300, ppid: 4200, started: WATCH_TIME, args: 'gh-webhook forward --repo example/one --events pull_request' };
const WATCH_IDENTITY = ({ pid, started }) => ({ pid, started });
const replacementRecord = () => ({
  watch: { pid: 4100, started: WATCH_TIME }, launcher: WATCH_IDENTITY(WATCH_LAUNCH), forwarder: WATCH_IDENTITY(WATCH_FORWARD), hookId: 77,
});

// The real event route handles its record, while the fixture controls the process table and hook replies.
function deliveryEventHost(world, { failDelete = false } = {}) {
  const calls = [];
  const ended = [];
  const claims = [];
  const hooks = new Set();
  const beforeClose = Promise.withResolvers();
  const started = Promise.withResolvers();
  const closing = Promise.withResolvers();
  const routeOptions = {
    stateDir: world.watchStateDir,
    readProcessTable: () => [WATCH_SELF, ...world.watchProcesses],
    endProcess: async (row) => { ended.push(row.pid); },
    sleep: async (_ms, value) => value,
    ghExec: (args) => {
      calls.push(args);
      const line = args.join(' ');
      if (line === 'api repos/{owner}/{repo}') return '{"full_name":"example/one"}';
      if (line === 'api --paginate --slurp repos/example/one/hooks?per_page=100') {
        return JSON.stringify([[...hooks].map((id) => ({ id, name: 'cli', active: true, created_at: RUN_AT }))]);
      }
      if (line === 'api -X DELETE repos/example/one/hooks/77') {
        if (failDelete) throw new Error('fixture hook deletion refused');
        hooks.delete(77);
        return '';
      }
      const ordinary = new Map([
        ['pr view 17 --json baseRefName,headRefName,isCrossRepository', '{"baseRefName":"main","headRefName":"job/17","isCrossRepository":false}'],
        ['api repos/{owner}/{repo}/branches/main', '{"protected":false}'],
        ['api --paginate --slurp repos/{owner}/{repo}/rules/branches/main', '[[]]'],
        ['pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest', JSON.stringify({ state: 'MERGED', mergeStateStatus: 'CLEAN', headRefOid: OID, autoMergeRequest: null })],
      ]);
      assert.ok(ordinary.has(line), `unexpected watcher provider call: ${line}`);
      return ordinary.get(line);
    },
    spawnForwarder: async (args, { onStderr, onExit }) => {
      calls.push(args);
      world.watchProcesses.push(WATCH_LAUNCH, WATCH_FORWARD);
      hooks.add(77);
      onStderr('Forwarding Webhook events from GitHub');
      return {
        pid: WATCH_LAUNCH.pid,
        stop: async () => {
          world.watchProcesses.length = 0;
          onExit(null);
        },
      };
    },
  };
  const open = (coordinated) => {
    const options = { ...routeOptions, coordinated: coordinated && {
      ...coordinated,
      beforeForward: () => {
        claims.push(JSON.parse(readFileSync(world.watchFile, 'utf8')));
        return coordinated.beforeForward();
      },
    } };
    return openEventRoute(options);
  };
  const watch = async (pr, { coordinated, untilSignal, output }) => {
    assert.equal(pr, '17');
    try {
      const route = await open(coordinated);
      world.watchProcesses.push(WATCH_SELF);
      started.resolve(undefined);
      await untilSignal();
      closing.resolve(undefined);
      await beforeClose.promise;
      await route.close();
    } catch (error) {
      output.log(/** @type {Error} */ (error).message);
    }
    return 1;
  };
  const watchCommand = (pr, { output, coordinated, untilSignal }) => mergeWatch([pr], {
    output, untilSignal,
    ghExec: routeOptions.ghExec,
    openRoute: () => open(coordinated),
  });
  const standalone = (lines) => watchCommand('17', {
    output: { log: (line) => lines.push(line), error: () => {} }, coordinated: undefined, untilSignal: undefined,
  });
  return { started: started.promise, closing: closing.promise, releaseCleanup: () => beforeClose.resolve(undefined),
    watch, watchCommand, standalone, calls, ended, claims, hooks };
}

async function armPrior(world, job) {
  assert.equal(await job.run(ARM_PREVIOUS), 0, job.output.join('\n'));
  return readFileSync(world.durable, 'utf8');
}

test('ANTI-REGRESSION: a held Herdr watch pins every GitHub subprocess to its verified repository', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const job = world.job(17);
  const calls = join(world.scratch, 'gh-calls.jsonl');
  const hook = join(world.scratch, 'hook');
  const stopped = join(world.scratch, 'forwarder-stopped');
  const extension = join(world.scratch, 'gh-webhook.cjs');
  const record = `
const { appendFileSync, existsSync, unlinkSync, writeFileSync } = require('node:fs');
const args = process.argv.slice(2);
const record = (tool) => appendFileSync(${JSON.stringify(calls)}, JSON.stringify({
  tool, args, target: [process.env.GH_HOST, process.env.GH_REPO],
}) + '\\n');
`;
  writeFileSync(extension, `${record}
record('extension');
const expiry = setTimeout(() => process.exit(1), 30_000);
process.once('SIGTERM', () => {
  writeFileSync(${JSON.stringify(stopped)}, '');
  clearTimeout(expiry);
});
writeFileSync(${JSON.stringify(hook)}, '');
process.stderr.write('Forwarding Webhook events from GitHub\\n');
`);
  const fake = installFakeGh('held-watch-gh-', `${record}
record('gh');
const hook = ${JSON.stringify(hook)};
const command = args.join(' ');
if (command.startsWith('webhook forward --repo example/one --events ')) {
  const { spawn } = require('node:child_process');
  // Reap the extension after both processes receive the watch's group stop.
  process.on('SIGTERM', () => {});
  const child = spawn(process.execPath, [${JSON.stringify(extension)}, ...args.slice(1)], { stdio: 'inherit' });
  child.once('exit', (code) => { process.exitCode = code ?? 1; });
} else if (command === 'api -X DELETE repos/example/one/hooks/77') {
  unlinkSync(hook);
} else {
  const replies = {
    'api --paginate --slurp repos/example/one/hooks?per_page=100':
      [existsSync(hook) ? [{ id: 77, name: 'cli', active: true, created_at: ${JSON.stringify(RUN_AT)} }] : []],
    'pr view 17 --json baseRefName,headRefName,isCrossRepository': { baseRefName: 'main', headRefName: 'job/17', isCrossRepository: false },
    'api repos/{owner}/{repo}/branches/main': { protected: false },
    'api --paginate --slurp repos/{owner}/{repo}/rules/branches/main': [[]],
    'pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest': { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefOid: ${JSON.stringify(OID)}, autoMergeRequest: null },
    'pr checks 17 --required --json name,bucket,link': [],
  };
  if (!Object.hasOwn(replies, command)) throw new Error('unexpected provider call: ' + command);
  process.stdout.write(JSON.stringify(replies[command]));
}
`);
  t.after(fake.cleanup);
  const { BOARD_TOOLKIT_GH } = /** @type {{ BOARD_TOOLKIT_GH: string }} */ (fake.env());
  const shadow = { BOARD_TOOLKIT_GH, GH_HOST: 'shadow.invalid', GH_REPO: 'shadow.invalid/example/wrong' };
  const saved = new Map(Object.keys(shadow).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, shadow);

  const holder = job.go(HOLD);
  try {
    await heldDelivery(world, job, holder);
    await armPrior(world, job);
    const status = await job.run(['17', '--held-delivery'], {
      ghExec: (...invocation) => {
        const [args] = invocation;
        if (args[0] === 'repo' || args.includes(DELIVERY_FIELDS)) return job.ghExec(args);
        return Reflect.apply(runGh, undefined, invocation);
      },
    });
    assert.equal(status, 0, job.output.join('\n'));
    assert.equal(job.history().at(-1)?.phase, 'open');
    assert.equal(existsSync(world.watchFile), false);
    assert.equal(existsSync(stopped), true, 'the extension received the stop signal');
    assert.equal(existsSync(hook), false, 'the watch deleted its recorded hook');
  } finally {
    await stopDelivery(job, holder);
  }

  const receipts = readFileSync(calls, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
  const commands = receipts.map(({ tool, args }) => [tool, ...args].join(' '));
  const events = 'pull_request,push,check_run,status,workflow_job';
  for (const command of [
    'gh pr view 17 --json baseRefName,headRefName,isCrossRepository',
    'gh api repos/{owner}/{repo}/branches/main',
    'gh pr view 17 --json state,mergeStateStatus,headRefOid,autoMergeRequest',
    'gh pr checks 17 --required --json name,bucket,link',
    `gh webhook forward --repo example/one --events ${events}`,
    `extension forward --repo example/one --events ${events}`,
    'gh api -X DELETE repos/example/one/hooks/77',
  ]) {
    assert.equal(commands.filter((actual) => actual === command).length, 1, `one actual process for ${command}`);
  }
  assert.deepEqual(receipts.map(({ target }, index) => [commands[index], target]),
    commands.map((command) => [command, ['github.com', 'github.com/example/one']]));
});

test('ANTI-REGRESSION: a stopped Herdr auto-merge settles before the next delivery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  assertDeliveryOff(deliveryWire(t));
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const outsider = world.job(18);
  const b = world.job(19, { codex: true });
  const codexFirst = await heldDelivery(world, b);
  assert.equal(await b.run(ARM_PREVIOUS), 1);
  assert.equal(existsSync(world.durableDir), false, 'a Codex holder cannot create the protected directory');
  await stopDelivery(b, codexFirst);

  const owned = await heldDelivery(world, a);
  assert.equal(await outsider.run(ARM_PREVIOUS), 1);
  assert.equal(existsSync(world.durable), false);
  const armed = await armPrior(world, a);
  assert.equal(await a.run(['--delivery-pr', '18', OID, '--arm']), 1);
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  world.setProvider(QUEUED_PR);
  await stopDelivery(a, owned);
  a.exitHolder();
  assert.equal(a.terminal.state, 'live');
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  rmSync(join(world.lockRoot, DELIVERY_LOCK_LEAF), { force: true, recursive: true });

  const codexSuccessor = world.job(20, { codex: true });
  const recovering = codexSuccessor.go(HOLD);
  const priorReads = () => world.reads.filter(({ address }) => address === codexSuccessor.address);
  await codexSuccessor.waitLabel(PREVIOUS_WAIT);
  await world.observed(() => recovering.done || world.sleeping(codexSuccessor, 5_000));
  const sleepCount = world.sleepCount(codexSuccessor);
  const readiness = codexSuccessor.go(READY);
  await world.observed(() => readiness.done || world.sleepCount(codexSuccessor) > sleepCount);
  world.tick(1_000);
  assert.equal(await readiness.result, 75, codexSuccessor.output.join('\n'));
  assert.equal(recovering.done, false, 'a local readiness timeout does not cancel its holder');
  let elapsed = 1_000;
  for (const [index, at] of [5_000, 15_000, 35_000, 74_000].entries()) {
    world.tick(at - elapsed);
    await world.observed(() => recovering.done || priorReads().length === index + 2);
    assert.equal(recovering.done, false);
    assert.equal(priorReads().at(-1)?.at, priorReads()[0].at + at);
    elapsed = at;
    await world.observed(() => recovering.done || world.sleeping(codexSuccessor));
  }
  assert.equal(codexSuccessor.history().at(-1)?.reason, PREVIOUS_WAIT);
  assert.deepEqual(readdirSync(join(world.lockRoot, DELIVERY_LOCK_LEAF)).sort(), ['delivery.lock', 'receipt-write.lock'],
    'pending settlement publishes no readiness');
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  world.setProvider(MERGED_PR);
  // Advance the local probes one deadline at a time while keeping the same holder alive across windows.
  for (let advanced = 0; advanced < 74_000; advanced += 5_000) {
    world.tick(Math.min(5_000, 74_000 - advanced));
    await world.observed(() => recovering.done || world.sleeping(codexSuccessor, 1));
  }
  await world.observed(() => recovering.done || priorReads().length === 6);
  await heldDelivery(world, codexSuccessor, recovering);
  assert.equal(priorReads().at(-1)?.at, priorReads()[0].at + 148_000);
  assert.equal(existsSync(world.durable), false);
  assert.equal(archivedDeliveryReceipt(world), armed, 'the Codex successor archives the exact terminal receipt');
  await stopDelivery(codexSuccessor, recovering);
  const claudeSuccessor = world.job(21);
  const cleaned = await heldDelivery(world, claudeSuccessor);
  assert.equal(existsSync(world.durable), false);
  assert.equal(archivedDeliveryReceipt(world), armed, 'the Claude successor leaves the archive intact');
  await stopDelivery(claudeSuccessor, cleaned);

  const surplus = deliveryWorld(t);
  const surplusFirst = surplus.job(17);
  const surplusHold = await heldDelivery(surplus, surplusFirst);
  const surplusReceipt = JSON.stringify({ ...JSON.parse(await armPrior(surplus, surplusFirst)), surplus: true });
  await stopDelivery(surplusFirst, surplusHold);
  writeFileSync(surplus.durable, surplusReceipt);
  surplus.setProvider(MERGED_PR);
  assert.equal(existsSync(surplus.watchFile), false);
  const surplusNext = surplus.job(18);
  assert.equal(await surplusNext.run(HOLD), 1, surplusNext.output.join('\n'));
  assert.equal(surplusNext.history().at(-1)?.reason,
    'Delivery stopped: the previous delivery receipt does not match the verified repository and merge-watch state context.');
  assert.equal(readFileSync(surplus.durable, 'utf8'), surplusReceipt, 'a refused receipt keeps its bytes');

  await previousRouteRecovery(t);
  await lateWatchRecovery(t);
});

test('a delivery receipt naming another repository id stops the next delivery and keeps its bytes', async (t) => { // existing behaviour
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const first = world.job(17);
  const hold = await heldDelivery(world, first);
  const foreign = JSON.stringify({ ...JSON.parse(await armPrior(world, first)), repositoryId: 'R_another_repository' });
  await stopDelivery(first, hold);
  writeFileSync(world.durable, foreign);
  world.setProvider(MERGED_PR);
  const next = world.job(18);
  assert.equal(await next.run(HOLD), 1, next.output.join('\n'));
  assert.equal(next.history().at(-1)?.reason,
    'Delivery stopped: the previous delivery receipt does not match the verified repository and merge-watch state context.');
  assert.equal(readFileSync(world.durable, 'utf8'), foreign, 'a refused receipt keeps its bytes');
  assert.equal(next.history().some((entry) => entry.phase === 'ready'), false, 'no readiness is published');
});

// new behaviour: a held Claude delivery arms its watch only on a pull request with no auto-merge request, since the
// job merges the checked head itself; one already queued is refused, even where the job's own receipt names it, and
// the receipt keeps its bytes.
test('967 a held Claude delivery arms only a pull request with no auto-merge request', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  world.setProvider(QUEUED_PR);
  assert.equal(await a.run(ARM_PREVIOUS), 1, 'a queued pull request with no receipt');
  assert.equal(existsSync(world.durable), false, 'the refused arm writes no receipt');
  world.setProvider(OPEN_PR);
  const armed = await armPrior(world, a);
  world.setProvider(QUEUED_PR);
  assert.equal(await a.run(ARM_PREVIOUS), 1, a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), armed);
  await stopDelivery(a, holder);
});

// existing behaviour: a held watch that ends on a failed required check leaves the delivery unsettled. The job returns
// the pull request to draft (gh pr ready 17 --undo) and releases its reservation, so the next queued job settles the
// receipt, takes the turn and is ready. The first job then holds again behind it, and once it has the turn back it
// marks its repaired head ready, arms and watches that head as it did the first.
test('967 a held Claude delivery whose watch failed a required check releases for its repair, lets the next job deliver and rearms its repaired head', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const b = world.job(19);
  const aHold = a.go(HOLD);
  let bHold;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    const failed = 'required check "test" failed';
    assert.equal(await a.run(['17', '--held-delivery'], { watch: async (_pr, { output }) => { output.log(failed); return 1; } }), 1, a.output.join('\n'));
    assert.match(a.history().at(-1)?.reason ?? '', new RegExp(escaped(failed)));

    bHold = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);
    world.setProvider({ ...OPEN_PR, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    await heldDelivery(world, b, bHold);
    assert.equal(existsSync(world.durable), false, "the released job's receipt is settled");

    a.restart();
    const retake = a.go(HOLD);
    try {
      await a.waitLabel(CONTENTION_WAIT);
      assert.equal(a.history().at(-1)?.phase, 'waiting');
      assert.equal(retake.done, false);
      assert.equal(bHold.done, false);
      await stopDelivery(b, bHold);
      await heldDelivery(world, a, retake);

      // The repair: the repaired head pushed, then gh pr ready 17 again, so GitHub reads it ready there.
      const repaired = 'b'.repeat(40);
      world.setProvider({ ...OPEN_PR, headRefOid: repaired });
      assert.equal(await a.run(READY), 0, a.output.join('\n'));
      assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
      assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, repaired, 'the receipt names the repaired head');
      const watched = [];
      assert.equal(await a.run(['17', '--held-delivery'], { watch: async (pr, { output, coordinated }) => {
        watched.push([pr, coordinated.head]);
        output.log(`required checks passed on ${coordinated.head}`);
        return 0;
      } }), 0, a.output.join('\n'));
      assert.deepEqual(watched, [['17', repaired]]);
      assert.equal(a.output.at(-1), `required checks passed on ${repaired}`);
      assert.equal(a.history().at(-1)?.phase, 'open');
    } finally {
      a.stop();
      await retake.result;
    }
  } finally {
    a.stop();
    b.stop();
    await aHold.result;
    await bHold?.result;
  }
});

// existing behaviour: a held Claude delivery whose still-ready pull request now shows a head the job did not arm
// rearms that head itself (its own receipt is replaced), returns the pull request to draft and releases, so the next
// queued job settles a receipt naming the head GitHub shows, takes the turn and the receipt is gone.
test('967 a held Claude delivery whose pull request head moved rearms the moved head, returns to draft and lets the next job deliver', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const b = world.job(19);
  const aHold = a.go(HOLD);
  let bHold;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    bHold = b.go(HOLD);
    await b.waitLabel(CONTENTION_WAIT);

    const moved = 'c'.repeat(40);
    world.setProvider({ ...OPEN_PR, headRefOid: moved });
    assert.equal(await a.run(['--delivery-pr', '17', moved, '--arm']), 0, a.output.join('\n'));
    assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, moved, 'the receipt names the moved head');
    world.setProvider({ ...OPEN_PR, headRefOid: moved, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    await heldDelivery(world, b, bHold);
    assert.equal(existsSync(world.durable), false, "the released job's receipt is settled");
  } finally {
    a.stop();
    b.stop();
    await aHold.result;
    await bHold?.result;
  }
});

// existing behaviour: the receipt stays while the first holder is gone and no other job has followed. The job's next
// hold settles the open draft and removes the receipt, then the job marks its repaired head ready and arms it.
test('967 a released Claude delivery with no successor settles its own receipt when it holds again and arms its repaired head', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17, { simulatedHolder: true });
  const aHold = a.go(HOLD);
  let retake;
  try {
    await heldDelivery(world, a, aHold);
    await armPrior(world, a);
    world.setProvider({ ...OPEN_PR, isDraft: true });
    await stopDelivery(a, aHold);
    a.exitHolder();
    assert.equal(existsSync(world.durable), true, 'with no successor the receipt still stands');

    a.restart();
    retake = a.go(HOLD);
    await heldDelivery(world, a, retake);
    assert.equal(existsSync(world.durable), false, 'its own hold settles and removes its receipt');

    const repaired = 'b'.repeat(40);
    world.setProvider({ ...OPEN_PR, headRefOid: repaired });
    assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
    assert.equal(JSON.parse(readFileSync(world.durable, 'utf8')).head, repaired, 'the receipt names the repaired head');
  } finally {
    a.stop();
    await aHold.result;
    await retake?.result;
  }
});

// existing behaviour: while a held Claude delivery's receipt stands, arming another pull request, or the same pull
// request under another holder, is refused and the receipt keeps its bytes; only its own holder rearms its own pull
// request on a repaired head.
test("967 a held Claude delivery never replaces another pull request's receipt", async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const refusal = 'another armed pull request still owns the delivery receipt.';
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  const armed = await armPrior(world, a);
  a.output.length = 0;
  assert.equal(await a.run(['--delivery-pr', '18', OID, '--arm']), 1, 'another pull request');
  assert.ok(a.output.join('\n').includes(refusal), a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), armed);

  // Its own holder rearming its own pull request on a repaired head replaces the receipt.
  const repaired = 'b'.repeat(40);
  world.setProvider({ ...OPEN_PR, headRefOid: repaired });
  assert.equal(await a.run(['--delivery-pr', '17', repaired, '--arm']), 0, a.output.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(world.durable, 'utf8')), { ...JSON.parse(armed), head: repaired }, 'the receipt is the armed one on the repaired head');
  world.setProvider(OPEN_PR);

  // A standing receipt that names another holder of the same pull request is not this holder's to replace.
  const elsewhere = JSON.stringify({ ...JSON.parse(armed), holder: { pid: process.ppid, start: '1' } });
  writeFileSync(world.durable, elsewhere);
  a.output.length = 0;
  assert.equal(await a.run(ARM_PREVIOUS), 1, 'another holder');
  assert.ok(a.output.join('\n').includes(refusal), a.output.join('\n'));
  assert.equal(readFileSync(world.durable, 'utf8'), elsewhere);
  await stopDelivery(a, holder);
});

// existing behaviour: a held delivery's watch start is the job's delivery, so it records one `deliver` for the armed pull
// request, however often the watch is run again, and no `merge`, since a held watch never ends on a merge.
test('a held delivery watch records deliver once for its armed pull request', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const state = mkdtempSync(join(tmpdir(), 'held-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  writeFileSync(join(a.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
  const holder = await heldDelivery(world, a);
  try {
    await armPrior(world, a);
    const watch = async (_pr, { output, coordinated }) => {
      output.log(`required checks passed on ${coordinated.head}`);
      return 0;
    };
    const env = { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state };
    for (let run = 0; run < 2; run += 1) assert.equal(await a.run(['17', '--held-delivery'], { env, watch }), 0, a.output.join('\n'));
    const file = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
    assert.ok(existsSync(file), `no history file at ${file}`);
    const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
    assert.deepEqual(problems, []);
    const parsed = /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver']);
    assert.deepEqual(parsed[0].repository, { value: DELIVERY_REPO, source: 'observed' });
    assert.equal(parsed[0].issue.value, 17);
    assert.deepEqual(parsed[0].pr, { value: 17, source: 'observed' });
  } finally {
    await stopDelivery(a, holder);
  }
});

// The exact delivery read verifies the job's pull request: an open one is recorded as the job's `deliver`, a merged one as
// its `merge`, each once per pull request, and a pull request closed without merging is refused and records nothing.
test('a held delivery read records merge for its merged pull request and deliver for an open one', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const state = mkdtempSync(join(tmpdir(), 'read-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  writeFileSync(join(a.worktree, '.agents', 'factory-settings.json'), settingsText({ jobHistory: true }));
  const holder = await heldDelivery(world, a);
  try {
    const env = { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state };
    const file = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
    const events = () => {
      if (!existsSync(file)) return [];
      const { records, problems } = parseJobHistory(readFileSync(file, 'utf8'));
      assert.deepEqual(problems, []);
      return /** @type {Record<string, any>[]} */ (records); // any because a parsed record's fields are read by name
    };
    const read = () => a.run(['--delivery-pr', '17', OID], { env });

    world.setProvider({ ...OPEN_PR, state: 'CLOSED' });
    assert.equal(await read(), 1, 'a pull request closed without merging is refused');
    assert.deepEqual(events(), [], 'a refused read records nothing');

    world.setProvider(OPEN_PR);
    assert.equal(await read(), 0, a.output.join('\n'));
    assert.deepEqual(events().map((record) => record.event.value), ['deliver']);

    world.setProvider(MERGED_PR);
    assert.equal(await read(), 0, a.output.join('\n'));
    let parsed = events();
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver', 'merge']);
    for (const record of parsed) {
      assert.deepEqual(record.repository, { value: DELIVERY_REPO, source: 'observed' });
      assert.deepEqual(record.pr, { value: 17, source: 'observed' });
    }

    assert.equal(await read(), 0, a.output.join('\n'));
    parsed = events();
    assert.deepEqual(parsed.map((record) => record.event.value), ['deliver', 'merge'], 'a second merged read adds nothing');
  } finally {
    await stopDelivery(a, holder);
  }
});

// existing behaviour: before a held Claude delivery's merge watch opens its webhook, the watch confirms with GitHub
// that the verified origin is the armed repository, and stops the delivery before any forwarder starts when it is not.
test('967 a held Claude delivery stops before the webhook when GitHub does not confirm the armed repository', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = deliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  await armPrior(world, a);
  const confirming = (verified) => (args) => args[0] === 'repo'
    ? JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' }, ...verified })
    : a.ghExec(args);
  const unconfirmed = /** @type {{ differs: string, verified: { id?: string, nameWithOwner?: string } }[]} */ ([
    { differs: 'the id', verified: { id: 'R_other_repository' } },
    { differs: 'the name', verified: { nameWithOwner: 'Example/One' } },
  ]);
  for (const { differs, verified } of unconfirmed) {
    const routes = deliveryEventHost(world);
    // A watch that reached the webhook ends at once, so the assertions below fail instead of the run waiting.
    routes.releaseCleanup();
    const endAtOnce = (pr, options) => routes.watch(pr, { ...options, untilSignal: async () => 'stopped' });
    a.output.length = 0;
    assert.equal(await a.run(['17', '--held-delivery'], { ghExec: confirming(verified), watch: endAtOnce }), 1, differs);
    assert.ok(a.output.includes('Delivery stopped: GitHub did not confirm the armed repository.'), `${differs}: ${a.output.join('\n')}`);
    assert.deepEqual(routes.calls, [], `${differs}: no forwarder or hook call`);
    assert.equal(routes.hooks.size, 0, differs);
  }

  // A bound job's watch refuses an origin that verifies as another id before its receipt read: no deliver event and no
  // watch-state record. Its bound id with a name GitHub reports differently still reaches the webhook check.
  const state = mkdtempSync(join(tmpdir(), 'bound-watch-history-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const settings = join(a.worktree, '.agents', 'factory-settings.json');
  writeFileSync(settings, settingsText({ jobHistory: true }));
  const historyFile = join(state, 'fabraik', 'job-history', 'github.com', 'example', 'one', '17.jsonl');
  const bound = { env: { HC_TERMINAL_ID: a.address, XDG_STATE_HOME: state, PRE_APPROVED_RUN_REPO: DELIVERY_ID } };
  for (const [name, verified, events, claims] of /** @type {[string, { id?: string, nameWithOwner?: string }, string[], number][]} */ ([
    ['another id', { id: 'R_other_repository' }, [], 0],
    ['its bound id', { nameWithOwner: 'Example/One' }, ['deliver'], 1],
  ])) {
    const routes = deliveryEventHost(world);
    routes.releaseCleanup();
    const endAtOnce = (pr, options) => routes.watch(pr, { ...options, untilSignal: async () => 'stopped' });
    a.output.length = 0;
    assert.equal(await a.run(['17', '--held-delivery'], { ...bound, ghExec: confirming(verified), watch: endAtOnce }), 1, `${name}: ${a.output.join('\n')}`);
    const records = /** @type {Record<string, any>[]} */ (existsSync(historyFile) ? parseJobHistory(readFileSync(historyFile, 'utf8')).records : []); // any because a parsed record's fields are read by name
    const recorded = records.map((record) => record.event.value);
    assert.deepEqual({ events: recorded, claims: routes.claims.length, watchRecord: existsSync(world.watchFile) },
      { events, claims, watchRecord: false }, `bound watch, origin verifies as ${name}: ${a.output.join('\n')}`);
    assert.deepEqual(routes.calls, [], `${name}: no forwarder or hook call`);
  }
  writeFileSync(settings, settingsText());

  const routes = deliveryEventHost(world);
  const watching = a.go(['17', '--held-delivery'], { ghExec: confirming({}), watch: routes.watch });
  await Promise.race([routes.started, watching.result]);
  assert.equal(watching.done, false, a.output.join('\n'));
  assert.equal(routes.hooks.has(77), true, 'a confirmed repository opens the webhook');
  routes.releaseCleanup();
  a.stop();
  await watching.result;
  await holder.result;
});

async function previousRouteRecovery(t) {
  for (const condition of ['draft', 'wrong head', 'malformed', 'mismatched watch root', 'unsafe watch root', 'unreadable record', 'retained watch']) {
    const world = deliveryWorld(t);
    const a = world.job(17, { simulatedHolder: true });
    const holder = await heldDelivery(world, a);
    const armed = await armPrior(world, a);
    await stopDelivery(a, holder);
    a.exitHolder();
    const routes = deliveryEventHost(world);
    let watchDir = world.watchStateDir;
    if (condition === 'mismatched watch root') {
      watchDir = join(dirname(world.watchStateDir), 'separate-state');
      mkdirSync(watchDir, { mode: 0o700 });
    }
    if (condition === 'unsafe watch root') {
      const ancestor = dirname(world.watchStateDir);
      const moved = join(dirname(ancestor), 'real-xdg');
      renameSync(ancestor, moved);
      symlinkSync(moved, ancestor, 'dir');
    }
    if (condition === 'retained watch' || condition === 'unreadable record') {
      writeFileSync(world.watchFile, JSON.stringify({ ...replacementRecord(), launcher: null, forwarder: null, hookId: null }),
        { mode: condition === 'unreadable record' ? 0o644 : 0o600 });
      routes.hooks.add(99);
    }
    world.setProvider(condition === 'malformed' ? '{' : {
      ...OPEN_PR, isDraft: condition !== 'wrong head', ...(condition === 'wrong head' ? { headRefOid: 'b'.repeat(40) } : {}),
    });
    const b = world.job(18, { codex: true, watchDir });
    if (condition === 'draft') {
      const next = await heldDelivery(world, b);
      await stopDelivery(b, next);
    } else {
      assert.equal(await b.run(HOLD), 1, condition);
      assert.equal(b.history().at(-1)?.phase, 'stopped', condition);
      if (condition === 'wrong head' || condition === 'malformed') assert.equal(b.history().at(-1)?.reason, PR_UNVERIFIED);
      assert.deepEqual(routes.calls, [], condition);
    }
    assert.equal(readFileSync(world.durable, 'utf8'), armed, condition);
    if (condition === 'retained watch') {
      assert.equal(b.history().at(-1)?.reason, WATCH_RETAINED);
      const retained = readFileSync(world.watchFile, 'utf8');
      const lines = [];
      assert.equal(await routes.standalone(lines), 1);
      assert.match(lines.at(-1) ?? '', /forwarding webhook 99.*no merge watch.*prove/);
      assert.equal(readFileSync(world.watchFile, 'utf8'), retained);
      assert.equal(routes.calls.some((args) => args.includes('DELETE')), false);
      assert.equal(routes.hooks.delete(99), true, 'fixture host confirms removal of the unproved hook');
      assert.equal(await routes.standalone(lines), 0);
      assert.equal(existsSync(world.watchFile), false);
      assert.deepEqual(routes.calls.filter((args) => args.includes('DELETE')), [['api', '-X', 'DELETE', 'repos/example/one/hooks/77']]);
      const next = await heldDelivery(world, b);
      await stopDelivery(b, next);
    }
  }
}

async function lateWatchRecovery(t) {
  for (const result of ['kept shell', 'claim abandoned', 'existing record', 'success while open', 'cleanup failed', 'confirmed merged']) {
    const world = deliveryWorld(t);
    const a = world.job(17, { simulatedHolder: true });
    const b = world.job(18, { codex: result !== 'existing record' });
    const routes = deliveryEventHost(world, { failDelete: result === 'cleanup failed' });
    const holder = await heldDelivery(world, a);
    const armed = await armPrior(world, a);
    const watchArgs = ['17', '--held-delivery'];
    if (['success while open', 'cleanup failed', 'confirmed merged'].includes(result)) {
      let atWatchExit;
      let commandStatus;
      const watched = await a.run(watchArgs, { watch: async (pr, options) => {
        commandStatus = await routes.watchCommand(pr, options);
        atWatchExit = world.reads.length;
        return commandStatus;
      } });
      assert.equal(typeof watched, 'number');
      assert.ok(atWatchExit !== undefined, 'the held watcher reached its ordinary command outcome');
      assert.equal(commandStatus, result === 'cleanup failed' ? 1 : 0);
      if (result !== 'cleanup failed') {
        assert.ok(world.reads.length > atWatchExit, 'successful watch must be followed by provider verification');
        assert.equal(a.history().at(-1)?.phase, 'open', result);
      }
      // The job's own pinned merge follows the held watch; the exact read after it labels the row merged.
      if (result === 'confirmed merged') {
        world.setProvider(MERGED_PR);
        assert.equal(await a.run(['--delivery-pr', '17', OID]), 0, a.output.join('\n'));
      }
      assert.equal(a.history().some(({ phase }) => phase === 'merged'), result === 'confirmed merged', result);
      if (result === 'cleanup failed') {
        assert.ok(a.output.some((line) => line.includes('fixture hook deletion refused')));
        assert.equal(existsSync(world.watchFile), true);
        assert.equal(routes.hooks.has(77), true);
        assert.equal(a.history().at(-1)?.phase, 'stopped');
      }
      if (result === 'confirmed merged') {
        assert.deepEqual(a.history().at(-1), { address: a.address, phase: 'merged', repo: DELIVERY_REPO, pr: 17 });
        const last = a.history().at(-1);
        a.stop();
        await holder.result;
        assert.deepEqual(a.history().at(-1), last, 'lease shutdown preserves the confirmed merged label');
      } else await stopDelivery(a, holder);
      continue;
    }
    if (result === 'kept shell') {
      const kept = await nodeProcessFixture(t, { root: world.scratch }, 'fixture/kept-shell.mjs');
      a.terminal.status.state = 'working';
      const watch = a.go(watchArgs, { watch: routes.watch });
      await Promise.race([routes.started, watch.result]);
      assert.equal(watch.done, false);
      const recorded = readFileSync(world.watchFile, 'utf8');
      a.terminal.status.state = 'idle';
      world.tick(5_000);
      await world.observed(() => watch.done || world.sleeping(a, 5_000));
      assert.equal(await a.run(READY), 0);
      assert.equal(readFileSync(world.watchFile, 'utf8'), recorded);
      assert.equal(watch.done, false);
      const waiting = b.go(HOLD);
      await b.waitLabel(CONTENTION_WAIT);
      a.terminal.pid = kept.pid;
      world.setProvider(MERGED_PR);
      world.tick(5_000);
      assert.equal(await holder.result, 1);
      a.exitHolder();
      await Promise.race([routes.closing, watch.result]);
      await b.waitLabel(WATCH_WAIT);
      assert.equal(waiting.done, false);
      assert.equal(readFileSync(world.watchFile, 'utf8'), recorded);
      routes.releaseCleanup();
      assert.equal(await watch.result, 1);
      world.tick(5_000);
      await heldDelivery(world, b, waiting);
      assert.equal(a.history().at(-1)?.phase, 'stopped');
      assert.equal(existsSync(world.durable), false);
      assert.equal(archivedDeliveryReceipt(world), armed);
      assert.equal(existsSync(world.watchFile), false);
      await stopDelivery(b, waiting);
      continue;
    }

    const began = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const watch = a.go(watchArgs, { watch: async (pr, options) => {
      began.resolve(undefined);
      await resume.promise;
      return routes.watch(pr, options);
    } });
    await Promise.race([began.promise, watch.result]);
    assert.equal(watch.done, false);
    await stopDelivery(a, holder);
    a.exitHolder();
    world.setProvider(MERGED_PR);
    const successor = await heldDelivery(world, b);
    const replacement = JSON.stringify(replacementRecord());
    let protectedReceipt;
    if (result === 'existing record') {
      world.setNextBranch('job/18');
      assert.equal(await b.run(['--delivery-pr', '18', OID, '--arm']), 0);
      protectedReceipt = readFileSync(world.durable, 'utf8');
      assert.notEqual(protectedReceipt, armed);
      writeFileSync(world.watchFile, replacement, { mode: 0o600 });
      world.watchProcesses.push(WATCH_LAUNCH, WATCH_FORWARD);
      routes.hooks.add(77);
    }
    const reads = world.reads.length;
    resume.resolve(undefined);
    assert.equal(await watch.result, 1);
    assert.deepEqual(routes.calls, [], result);
    assert.deepEqual(routes.ended, [], result);
    assert.equal(world.reads.length, reads, result);
    if (result === 'existing record') {
      assert.ok(a.output.includes(EXISTING_WATCH), a.output.join('\n'));
      assert.equal(readFileSync(world.watchFile, 'utf8'), replacement);
      assert.equal(routes.hooks.has(77), true);
      assert.deepEqual(routes.claims, []);
    } else {
      assert.deepEqual(routes.claims, [{ watch: WATCH_IDENTITY(WATCH_SELF), launcher: null, forwarder: null, hookId: null }]);
      assert.equal(existsSync(world.watchFile), false);
    }
    assert.equal(await b.run(READY), 0);
    if (protectedReceipt === undefined) assert.equal(existsSync(world.durable), false);
    else assert.equal(readFileSync(world.durable, 'utf8'), protectedReceipt);
    assert.equal(archivedDeliveryReceipt(world), armed, result);
    await stopDelivery(b, successor);
  }
}

// ── a pinned Claude job's delivery ───────────────────────────────────────────
// The expected outcomes come from the plan: for a pinned record, the reserve and readiness routes check drift at
// their head, before any lane, lock or lease access, and a stopped delivery names the repair-first recovery order with
// the owner route as a separate alternative. Unpinned jobs keep today's outcomes.

// A delivery world whose repository example/one is a real Git repository at the commit `commitWorkflow` makes, with
// that commit's verified snapshot at its canonical store path. `pinned(job)` labels a Claude job of it with that
// commit, as Herdr records a pinned job, and returns the run overrides carrying the job's launch marks.
function pinnedDeliveryWorld(t) {
  let repository;
  // Registered before the world's own removal, which cannot remove a read-only snapshot.
  t.after(() => {
    if (repository) writable(repository);
  });
  const world = deliveryWorld(t);
  repository = world.repository;
  const commit = commitWorkflow(repository);
  repairWorkflowSnapshot({ cwd: repository, commit });
  const pinned = (job) => {
    job.terminal.labels['fabraik.workflow'] = commit;
    return { env: { HC_TERMINAL_ID: job.address, FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pinnedRoot(repository, commit) } };
  };
  return { ...world, pinned };
}

test('ANTI-REGRESSION: delivery routes check drift before the lease', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  const lock = join(lane, 'delivery.lock');
  const drifted = 'scripts/lib/workflow-pin.mjs';
  // Runs one route to its end, ticking a readiness wait past its deadline or releasing a held reservation. The lane and
  // its lock are read once the route has stopped or waits, and the lease reader counts its calls and finds no lease.
  const route = async (job, args) => {
    let leaseReads = 0;
    const readDeliveryLease = async () => {
      leaseReads += 1;
      return undefined;
    };
    const operation = job.go(args, { ...world.pinned(job), readDeliveryLease });
    await world.observed(() => operation.done || world.sleeping(job));
    const present = { lane: existsSync(lane), lock: existsSync(lock) };
    if (!operation.done && args === READY) world.tick(1_000);
    else if (!operation.done) job.stop();
    const status = await operation.result;
    const line = job.output.at(-1);
    const reason = line?.startsWith('Delivery stopped: ') && line.includes(drifted) ? 'the drift reason' : line;
    return { status, reason, leaseReads, ...present };
  };

  const contract = readFileSync(join(world.repository, drifted));
  writeFileSync(join(world.repository, drifted), Buffer.concat([contract, Buffer.from('// moved on\n')]));
  const a = world.job(17);
  const driftReadiness = await route(a, READY);
  const driftReserve = await route(a, HOLD);
  writeFileSync(join(world.repository, drifted), contract);
  const b = world.job(18);
  const readiness = await route(b, READY);
  const reserve = await route(b, HOLD);

  assert.deepEqual({
    'drift: readiness': { status: driftReadiness.status, reason: driftReadiness.reason, leaseReads: driftReadiness.leaseReads },
    'drift: reserve': { status: driftReserve.status, reason: driftReserve.reason, lane: driftReserve.lane, lock: driftReserve.lock },
    'no drift: readiness': { status: readiness.status, reason: readiness.reason, leaseRead: readiness.leaseReads > 0 },
    'no drift: reserve': { status: reserve.status, lane: reserve.lane, lock: reserve.lock },
  }, {
    'drift: readiness': { status: 1, reason: 'the drift reason', leaseReads: 0 },
    'drift: reserve': { status: 1, reason: 'the drift reason', lane: false, lock: false },
    'no drift: readiness': { status: 75, reason: 'Waiting for delivery readiness.', leaseRead: true },
    'no drift: reserve': { status: 0, lane: true, lock: true },
  }, [...a.output, '---', ...b.output].join('\n'));
});

// existing behaviour: the pin is checked against the job's own commit, so a root that moved past a non-contract merge still passes
test('a settled job passes its pinned delivery check after root advanced past a non-contract merge, and a contract change still refuses it', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const contract = 'scripts/lib/workflow-pin.mjs';
  // Runs the readiness route to its first wait, ticked past its deadline, or to the refusal.
  const readiness = async (job) => {
    const operation = job.go(READY, world.pinned(job));
    await world.observed(() => operation.done || world.sleeping(job));
    if (!operation.done) world.tick(1_000);
    const status = await operation.result;
    const line = job.output.at(-1);
    return { status, reason: line?.startsWith('Delivery stopped: ') && line.includes(contract) ? 'the drift reason' : line };
  };

  advanceMain(world.repository, 'M2');
  const advanced = await readiness(world.job(17));
  writeFileSync(join(world.repository, contract), '// moved on\n');
  pinGit(world.repository, 'commit', '-am', 'Contract change');
  const changed = await readiness(world.job(18));

  assert.deepStrictEqual({ advanced, changed }, {
    advanced: { status: 75, reason: 'Waiting for delivery readiness.' },
    changed: { status: 1, reason: 'the drift reason' },
  });
});

// The labels of the `steps` that `text` names in order, stopping at the first it does not name after the one before.
function namedInOrder(text, steps) {
  const named = [];
  let at = 0;
  for (const step of steps) {
    const rest = text.slice(at);
    const index = typeof step === 'string' ? rest.indexOf(step) : rest.search(step);
    if (index < 0) break;
    named.push(String(step));
    at += index + 1;
  }
  return named;
}

test('ANTI-REGRESSION: a stopped Claude delivery names the repair-first recovery', async (t) => {
  if (DELIVERY_LINUX_ONLY) return t.skip(DELIVERY_LINUX_ONLY);
  const world = pinnedDeliveryWorld(t);
  const a = world.job(17);
  const holder = await heldDelivery(world, a);
  await armPrior(world, a);
  await stopDelivery(a, holder);
  // The previous job's watch has ended and left its record behind.
  writeFileSync(world.watchFile, JSON.stringify({ ...replacementRecord(), launcher: null, forwarder: null, hookId: null }), { mode: 0o600 });
  const b = world.job(18);
  assert.equal(await b.run(HOLD, world.pinned(b)), 1, b.output.join('\n'));
  // The plan's recovery order: resume the job, which repairs its snapshot; withdraw; run the pinned cleanup until no
  // record is retained; only then start a new job. Then the separate owner route, which prints the watch-state
  // directory the record was read from and runs the root checkout's cleanup with that directory as the state directory.
  const steps = [
    /\bresume\b/i, 'gh pr ready 17 --undo', 'node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" 17', /\bnew job\b/i,
    /\bowner route\b/i, world.watchStateDir, 'XDG_STATE_HOME', 'node scripts/merge-watch.mjs 17',
  ];
  assert.deepEqual(namedInOrder(b.output.at(-1) ?? '', steps), steps.map(String), b.output.join('\n'));
  // The withdrawal applies only while the pull request is still open: its step, from the clause that names it up to the
  // cleanup command, states a condition on the pull request being open.
  const stopped = b.output.at(-1) ?? '';
  const withdraw = stopped.indexOf('gh pr ready 17 --undo');
  const withdrawStep = stopped.slice(stopped.lastIndexOf(';', withdraw) + 1, stopped.indexOf('node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" 17', withdraw));
  assert.ok(/\b(if|while|only|when)\b/i.test(withdrawStep) && /\bopen\b/i.test(withdrawStep), `the withdrawal is conditional on an open pull request: ${withdrawStep}`);

  // The foreground readiness check after that stop gives the whole recovery, in its output or in a file its output
  // names, never one cut short.
  const outputBefore = b.output.length;
  const readiness = b.go(READY, world.pinned(b));
  await world.observed(() => readiness.done || world.sleeping(b));
  if (!readiness.done) world.tick(1_000);
  assert.equal(await readiness.result, 1, b.output.join('\n'));
  const said = b.output.slice(outputBefore).join('\n');
  const named = [...said.matchAll(/\/[^\s`'"]+/g)].map(([path]) => path.replace(/[.,;:]+$/, ''))
    .filter((path) => existsSync(path) && lstatSync(path).isFile()).map((path) => readFileSync(path, 'utf8'));
  const fullest = [said, ...named].map((text) => namedInOrder(text, steps)).sort((x, y) => y.length - x.length)[0];
  assert.deepEqual(fullest, steps.map(String), said);
});

function bindReadbackFixture(t, { address = 't10', parent = 't9', live = {}, labels = {}, record = {}, file = 'regular' } = {}) {
  const hc = {};
  const created = 1795090122648;
  const { root, calls, run } = wireFixture(t, { hc, listing: (_name, root) => {
    hc[`get:${address}:--json`] = JSON.stringify({ address, state: 'live', cwd: root, created_ms: created, parent, ...live,
      labels: { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '5', 'fabraik.runstart': RUN_AT, ...labels } });
    return { spaces: [] };
  } });
  const state = join(dirname(root), 'state');
  const lead = join(state, 'fabraik-lead');
  const delivery = join(lead, 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  const hash = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  const bind = join(delivery, `bind-${hash}.json`);
  const content = JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT, terminalAddress: address,
    terminalCreatedMs: created, parentAddress: parent, threadId: SESSION, ...record });
  if (file === 'symlink' || file === 'hard link') {
    const original = join(delivery, 'original.json');
    writeFileSync(original, content, { mode: 0o600 });
    if (file === 'symlink') symlinkSync(original, bind);
    else linkSync(original, bind);
  } else if (file !== 'absent') {
    writeFileSync(bind, file === 'corrupt' ? '{' : content, { mode: 0o600 });
  }
  const snapshot = () => [state, lead, delivery, ...readdirSync(delivery).sort().map((name) => join(delivery, name))].map((path) => {
    const stat = lstatSync(path);
    const { mode, dev, ino, nlink } = stat;
    const contents = stat.isDirectory() ? readdirSync(path).sort() : stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path);
    return { path, mode, dev, ino, nlink, contents };
  });
  return { calls, snapshot, run: (env = {}, args = []) => run(['bind-job', ...args],
    { XDG_STATE_HOME: state, HC_TERMINAL_ID: address, CODEX_THREAD_ID: SESSION, ...env }) };
}

test('929 reads only its own host-confirmed Herdr bind', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const fixture = bindReadbackFixture(t, { address: 't14g', parent: 't9y' });
  const original = fixture.snapshot();
  const result = fixture.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stdout, `Bound Codex Herdr job #5 at t14g to thread ${SESSION}.\n`);
  assert.equal(result.stderr, '');
  assert.deepEqual(fixture.calls(), [
    { tool: 'git', args: ['rev-parse', '--local-env-vars'] },
    { tool: 'git', args: ['rev-parse', '--path-format=absolute', '--git-common-dir'] },
    { tool: 'hc', args: ['get', 't14g', '--json'] },
  ]);
  assert.deepEqual(fixture.snapshot(), original, 'the existing bind is read without replacing or changing it');
});

test('929 refuses malformed or unavailable Herdr bind read-back', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    { name: 'extra arguments', args: ['extra'], cause: /^usage: node scripts\/coordinator\.mjs / },
    { name: 'absent record', file: 'absent', cause: /absent|missing|not found|does not exist|ENOENT/i },
    { name: 'symbolic link', file: 'symlink', cause: /symbolic link|symlink/i },
    { name: 'hard link', file: 'hard link', cause: /hard.link|link count|single.link/i },
    { name: 'corrupt record', file: 'corrupt', cause: /corrupt|JSON|pars(?:e|ing)/i },
    { name: 'wrong address', record: { terminalAddress: 't11' }, cause: /address/i },
    { name: 'wrong thread', record: { threadId: KEPT_SESSION }, cause: /thread/i },
    { name: 'wrong root', record: { root: realpathSync(tmpdir()) }, cause: /root/i },
    { name: 'reused terminal address', live: { created_ms: 1795090122649 }, cause: /creation|generation|created/i },
    { name: 'live card mismatch', labels: { 'fabraik.card': '6' }, cause: /\bcard\b/i },
    { name: 'live run mismatch', labels: { 'fabraik.runstart': '2026-11-19T13:00:00Z' }, cause: /\brun(?:start)?\b/i },
    { name: 'live parent mismatch', live: { parent: 't1' }, cause: /\bparent\b/i },
    { name: 'missing terminal context', env: { HC_TERMINAL_ID: undefined }, cause: /HC_TERMINAL_ID|terminal/i },
    { name: 'machine-qualified terminal', env: { HC_TERMINAL_ID: 'remote/t14g' }, cause: /local terminal/i },
    { name: 'malformed terminal', env: { HC_TERMINAL_ID: 't14a' }, cause: /local terminal/i },
    { name: 'missing thread context', env: { CODEX_THREAD_ID: undefined }, cause: /CODEX_THREAD_ID|thread/i },
  ];

  const outcomes = cases.map(({ name, args, env, cause, ...recordOptions }) => {
    const fixture = bindReadbackFixture(t, recordOptions);
    const original = fixture.snapshot();
    const result = fixture.run(env, args);
    assert.deepEqual(fixture.snapshot(), original, `${name} leaves the bind and its directory intact`);
    const calls = fixture.calls();
    assert.deepEqual(calls.filter(({ tool, args }) => tool === 'gh' || tool === 'herdr-app' ||
      (tool === 'hc' && !['ls', 'get'].includes(args[0]))), [], `${name} makes no provider call or Herdr mutation`);
    if (args) assert.deepEqual(calls, [], 'argument refusal precedes external work');
    return { name, args, cause, result };
  });
  for (const { name, args, cause, result } of outcomes) {
    const output = result.stdout + result.stderr;
    if (args) {
      assert.equal(result.status, 2, output);
      assert.match(result.stderr, cause);
      assert.equal(result.stdout, '');
    } else {
      assert.equal(result.status, 1, `${name}: ${output}`);
      assert.match(output, /bind/i, name);
      assert.match(output, cause, name);
    }
  }
});

// existing behaviour: the observer start uses to confirm a Codex replacement reads the binding bind-job records, and gives up with null at once or after its wait budget. Oracle: scripts/coordinator.mjs at the job base, whose observer this is.
test('89 the Codex binding observer returns a recorded binding, and with no binding returns null at once or once its wait is spent', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-observe-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const address = 't10';
  const state = join(root, 'state');
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const clock = () => {
    let at = 0;
    const pauses = [];
    return { pauses, elapsed: () => at, now: () => at, delay: async (ms) => { pauses.push(ms); at += ms; } };
  };

  const immediate = clock();
  assert.equal(await observeCodexBinding({ root, address, wait: false, env, ...immediate }), null);
  assert.deepEqual(immediate.pauses, [], 'asked not to wait, it never pauses');

  const spent = clock();
  assert.equal(await observeCodexBinding({ root, address, wait: true, env, ...spent }), null);
  assert.equal(spent.elapsed(), 120_000, 'it gives up only once its 2-minute budget is spent');
  assert.ok(spent.pauses.length > 0 && spent.pauses.every((ms) => ms <= 100), spent.pauses.join(','));

  const key = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  writeFileSync(join(delivery, `bind-${key}.json`), JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT,
    terminalAddress: address, terminalCreatedMs: 1795090122648, parentAddress: 't9', threadId: SESSION }), { mode: 0o600 });
  const found = clock();
  const binding = await observeCodexBinding({ root, address, wait: true, env, ...found });
  assert.ok(binding, 'the recorded binding is returned');
  assert.equal(binding.terminalAddress, address);
  assert.deepEqual(found.pauses, [], 'a binding already on disk is returned without a pause');
});

// new behaviour: start confirms a resumed Codex replacement whose model writes its binding after the 5 seconds the job base waited; live run 3's replacement wrote it about 6 seconds after launch. Oracle: the owner-approved 2-minute wait on card 89.
test('ANTI-REGRESSION: 89 a resumed Codex replacement whose binding bind-job records 6 seconds in is confirmed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-observe-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const address = 't10';
  const state = join(root, 'state');
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const key = createHash('sha256').update(`${root}\0${address}`).digest('hex');
  let at = 0;
  let written = false;
  const now = () => at;
  const delay = async (ms) => {
    at += ms;
    if (at >= 6_000 && !written) {
      written = true;
      writeFileSync(join(delivery, `bind-${key}.json`), JSON.stringify({ version: 1, root, repositoryId: 'R_1', card: 5, runStart: RUN_AT,
        terminalAddress: address, terminalCreatedMs: 1795090122648, parentAddress: 't9', threadId: SESSION }), { mode: 0o600 });
    }
  };

  const binding = await observeCodexBinding({ root, address, wait: true, env, now, delay });
  assert.ok(binding, 'a binding recorded 6 seconds in is confirmed');
  assert.equal(binding.terminalAddress, address);
  assert.ok(at >= 6_000 && at < 6_100, `the wait ends as the binding appears, at ${at}`);
});

test('coordinator command refuses unknown arguments with exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const unknown = [[], ['open'], ['open', '--login'], ['open', '--login', 'bad/name'], ['open', '--login', 'owner', '--extra', 'x'], ['frobnicate', '--login', 'owner'], ['host', '--space', 'sp1'],
    ['cards'], ['cards', '--login', 'owner', '--extra', 'x'], ['start', '--login', 'owner'], ['start', '0', '--login', 'owner'], ['start', 'five', '--login', 'owner'],
    ['start', '5', '6', '--login', 'owner'], ['start', '5', '--login', 'owner', '--extra', 'x'], ['start', '5'], ['wake', 'now'], ['wake', '--login', 'owner'],
    ['unfinished'], ['unfinished', '--login'], ['unfinished', '--login', 'bad/name'], ['unfinished', '--login', 'owner', '--extra', 'x'], ['unfinished', '5', '--login', 'owner']];
  for (const args of unknown) {
    const refused = run(args);
    assert.equal(refused.status, 2, args.join(' '));
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs /);
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused command reaches neither git, herdr-app nor hc');
});

// new behaviour: the launch command refuses a malformed model, an unknown effort and a missing login before any call
test('coordinator launch refuses a malformed model, an unknown effort or a missing login with its usage and exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  for (const args of [['launch', '--runtime', 'claude', '--login', 'owner', '--model', 'a b', '--effort', 'medium'],
    ['launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'huge'],
    ['launch', '--runtime', 'claude', '--model', 'opus', '--effort', 'medium']]) {
    const refused = run(args);
    assert.equal(refused.status, 2, args.join(' '));
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\blaunch --runtime\b/, args.join(' '));
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused launch reaches neither git, herdr-app nor hc');
});

test('coordinator launch refuses a login that is not a GitHub login with its usage and exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  for (const login of ['bad login', 'bad/name', 'owner-']) {
    const refused = run(['launch', '--runtime', 'codex', '--login', login]);
    assert.equal(refused.status, 2, login);
    assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs .*\blaunch --runtime\b/, login);
    assert.equal(refused.stdout, '');
  }
  assert.deepEqual(calls(), [], 'a refused launch reaches neither git, herdr-app nor hc');
});

test('coordinator command lists unfinished jobs through the tools on PATH', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5's branch is underway, card 7's asks the owner, and card 9's draft is newest claimed by this machine.
  const { calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }),
    hc: { ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }) },
    repository: { branches: [5, 7], worktrees: [] },
    tracker: { nodes: [issue(5, { status: 'In progress' }), issue(7, { status: 'In progress' }), issue(9, { status: 'In review' })],
      comments: { 7: ['Needs owner: Pick the panel colours.'], 9: [`Claim: ${hostname()}, Claude Code, 2026-11-18T09:00Z`] },
      drafts: [{ number: 40, headRefName: 'job/9' }] } });
  const listed = run(['unfinished', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  const lines = listed.stdout.trim().split('\n');
  assert.equal(lines.length, 3, listed.stdout);
  assert.match(lines[0], /^#5 continue: .*\bjob\/5\b/);
  assert.equal(lines[1], '#7 held: its card has a Needs owner: comment');
  assert.match(lines[2], /^#9 continue: .*#40\b/);
  assert.ok(calls().some(({ tool, args }) => tool === 'gh' && args[0] === 'pr'), 'the draft pull requests are read through the gh on PATH');
  assert.ok(calls().some(({ tool, args }) => tool === 'git' && args[0] === 'for-each-ref'), 'the branches are read through the git on PATH');
  assert.ok(calls().some(({ tool, args }) => tool === 'hc' && args[0] === 'ls'), 'Herdr is read through the hc on PATH');
  assert.deepEqual(calls().filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) || (tool === 'herdr-app' && args[0] === 'do')), [],
    'listing changes nothing in Herdr');
});

test('coordinator command reads the cards where no state folder can be created', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }) });
  // The state path lies under a regular file, so no folder can be made there.
  const blocker = join(root, 'blocker');
  writeFileSync(blocker, '');
  const listed = run(['cards', '--login', 'owner'], { XDG_STATE_HOME: blocker });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.ok(calls().some(({ tool }) => tool === 'gh'), 'the board is read through the gh on PATH');
});

test('coordinator command opens through the herdr-app on PATH', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, root)] }) });
  const opened = run(['open', '--login', 'owner']);
  assert.equal(opened.status, 0, opened.stderr);
  const made = calls().filter(({ tool }) => tool === 'herdr-app');
  assert.deepEqual(made.map(({ args }) => args.slice(0, 2)), [['ls'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(made[1].args), { space: 'spproject1', name: 'Coordinator', folder: root, argv: argvFor('sonnet', 'high', 'owner') });
  assert.ok(calls().some(({ tool, args }) => tool === 'git' && args.join(' ') === 'fetch --no-prune origin main'), 'main is fetched first');
  assert.ok(!calls().some(({ tool }) => tool === 'hc'), 'opening the coordinator starts no job');
});

test('929 opens the selected installed coordinator runtime', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const open = ['open', '--login', 'owner'];
  const codex = ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('owner')];
  const openedArgv = (fixture) => newTabs(fixture.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args))
    .map((args) => flagsOf(args).argv);

  // The wire fixture returns the same empty layout on each open, modeling a fresh tab after the one-off ends.
  const claudeDefault = wireFixture(t, { listing, text: settingsText({ runtimes: ['claude', 'codex'],
    coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }) });
  const once = claudeDefault.run([...open, '--runtime', 'codex']);
  assert.equal(once.status, 0, once.stdout + once.stderr);
  assert.deepEqual(openedArgv(claudeDefault), [codex]);
  assert.equal(existsSync(join(claudeDefault.root, '.agents', 'factory-settings.json')), false);
  const normal = claudeDefault.run(open);
  assert.equal(normal.status, 0, normal.stdout + normal.stderr);
  assert.deepEqual(openedArgv(claudeDefault), [codex, argvFor('sonnet', 'high', 'owner')]);

  const codexDefault = wireFixture(t, { listing, text: settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } }) });
  const saved = codexDefault.run(open);
  assert.equal(saved.status, 0, saved.stdout + saved.stderr);
  assert.deepEqual(openedArgv(codexDefault), [codex]);

  const runningCodex = wireFixture(t, {
    listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root),
      tabs: [{ id: 'tbc', name: 'Coordinator', terminals: listed('t1') }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord({ foreground: 'codex', argv: codex, foregroundPid: 100 }),
      address: 't1', status: { app: 'codex', state: 'working' } }) },
  });
  const repeat = runningCodex.run([...open, '--runtime', 'codex']);
  assert.equal(repeat.status, 5, repeat.stdout + repeat.stderr);
  assert.deepEqual(runningCodex.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args), [['ls']]);

  const claudeOnly = wireFixture(t, { listing, text: settingsText({ runtimes: ['claude'] }) });
  const malformed = claudeOnly.run([...open, '--runtime', 'unknown']);
  assert.equal(malformed.status, 2, malformed.stdout + malformed.stderr);
  assert.deepEqual(claudeOnly.calls(), []);
  const uninstalled = claudeOnly.run([...open, '--runtime', 'codex']);
  assert.equal(uninstalled.status, 1, uninstalled.stdout + uninstalled.stderr);
  assert.match(uninstalled.stdout + uninstalled.stderr, /codex.*not installed/i);
  assert.deepEqual(claudeOnly.calls().filter(({ tool }) => tool === 'herdr-app' || tool === 'hc'), []);
});

const chooserHerdrCalls = (fixture) => fixture.calls().filter(({ tool }) => tool === 'herdr-app' || tool === 'hc');

test('929 resolves the session chooser login at the project root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const open = ['open', '--runtime', 'codex'];
  const text = settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude' } });
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const fixture = (options = {}) => wireFixture(t, { listing, text, ...options });
  const gh = (made) => made.calls().filter(({ tool }) => tool === 'gh').map(({ args }) => args);
  const loginRead = ['api', 'user', '--jq', '.login'];
  const assertRefusal = (made, result, cause) => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, cause);
    assert.deepEqual(chooserHerdrCalls(made), [], 'a refusal before launch reaches no Herdr command');
  };

  const ready = fixture();
  const opened = ready.run(open);
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  assert.deepEqual(gh(ready), [loginRead]);
  const calls = ready.calls();
  assert.ok(calls.findIndex(({ tool }) => tool === 'gh') < calls.findIndex(({ tool }) => tool === 'herdr-app'));
  assert.deepEqual(chooserHerdrCalls(ready).map(({ args }) => args.slice(0, 2)), [['ls'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(chooserHerdrCalls(ready)[1].args), { space: 'spproject1', name: 'Coordinator', folder: ready.root,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('octocat')] });

  for (const login of ['bad/name\n', null]) {
    const refused = fixture({ login });
    assertRefusal(refused, refused.run(open), /login/i);
    assert.deepEqual(gh(refused), [loginRead]);
  }
  const offRoot = fixture();
  const nested = join(offRoot.root, 'nested');
  mkdirSync(nested);
  assertRefusal(offRoot, offRoot.run(open, {}, nested), /root/i);
  assert.deepEqual(gh(offRoot), [], 'a different working folder is refused before the login read');

  const coordinator = (id, terminals) => ({ id, name: 'Coordinator', terminals });
  for (const { cause, tabs, hc, noCoordinatorReads } of [
    { cause: /tab|duplicate/i, tabs: [coordinator('tbc', listed('t1')), coordinator('tbc', listed('t2'))] },
    { cause: 'herdr-app ls lists duplicate terminals in the Coordinator tab tbc', tabs: [coordinator('tbc', listed('t1', 't1'))], noCoordinatorReads: true },
    { cause: /terminal|state/i, tabs: [coordinator('tbc', listed('t1'))], hc: { get: JSON.stringify({ address: 't1', state: 'unknown' }) } },
    { cause: /terminal|state/i, tabs: [coordinator('tbc', listed('t1'))],
      hc: { get: JSON.stringify({ ...liveRecord({ foreground: 'unknown', argv: ['unknown'] }), address: 't1' }) } },
  ]) {
    const changed = fixture({ hc, listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root), tabs }] }) });
    const refused = changed.run(open);
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    if (typeof cause === 'string') assert.equal(refused.stdout.trim(), cause);
    else assert.match(refused.stdout + refused.stderr, cause);
    if (noCoordinatorReads) assert.deepEqual(changed.calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'get'), [],
      'duplicate terminals are rejected before any coordinator terminal is read');
    assert.deepEqual(chooserHerdrCalls(changed).filter(({ tool, args }) => tool === 'herdr-app' && args[0] === 'do'), [],
      'the locked opener changes no tab when the layout became ambiguous');
  }
});

test('coordinator command opens a missing coordinator with only PATH and HOME set', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const opened = run(['open', '--login', 'owner'], { BOARD_TOOLKIT_GH: undefined });
  assert.equal(opened.status, 0, opened.stderr);
  const made = newTabs(calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args));
  assert.equal(made.length, 1);
  assert.deepEqual(flagsOf(made[0]).argv, argvFor('sonnet', 'high', 'owner'));
});

test('coordinator wake command refuses an extra argument with exit 2', (t) => {
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] }) });
  const refused = run(['wake', 'now']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /\| wake$/m);
  assert.deepEqual(calls(), []);
});

test('coordinator command advances only the clean idle project root', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { root, main: localOid, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [], null, folder))] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't0' }), ls: JSON.stringify({ terminals: [] }) },
  });
  pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  const command = ['follow-main', localOid, fetchedOid];
  const observe = (parent) => {
    const result = run(command, { HC_TERMINAL_ID: parent });
    return { status: result.status, report: result.stdout + result.stderr, main: pinGit(root, 'rev-parse', 'refs/heads/main'),
      fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'), changes: pinGit(root, 'status', '--porcelain') };
  };
  const refused = observe('t9');
  const advanced = observe('t0');
  assert.equal(refused.status, 1, refused.report);
  assertRootFollowReport(refused.report, /\bunauthori[sz]ed\b|\bsole\b.*\bcoordinator\b|\bHC_TERMINAL_ID\b/i);
  assert.equal(refused.main, localOid);
  assert.equal(advanced.status, 0, advanced.report);
  assertRootFollowReport(advanced.report, ROOT_ADVANCED);
  assert.equal(advanced.main, fetchedOid);
  assert.equal(refused.fetched, fetchedOid);
  assert.equal(advanced.fetched, fetchedOid);
  assert.equal(refused.changes, '');
  assert.equal(advanced.changes, '');
});

// existing behaviour: a forwarder's launch folder is the coordinating root, outside every registered job worktree, so it never holds main
test('a forward-ready forwarder at the coordinating root does not hold main, and a command in a registered job worktree does', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  pinGit(root, 'config', 'core.autocrlf', 'false');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);
  const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-follow-job-')));
  t.after(() => rmSync(worktree, { recursive: true, force: true }));
  pinGit(root, 'worktree', 'add', '-b', 'job/9', worktree);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  const socket = '/tmp/fixture-herdr.sock';
  const holderPid = 80;
  const callerPid = 101;
  const created = Date.parse('2026-11-27T10:00:00Z');
  const pidFor = (address) => 1000 + 2 * Number(address.slice(1));
  job.details.t1 = { ...job.details.t0, address: 't1', pid: pidFor('t1'), created_ms: created };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  /** @type {Map<number, { address: string, cwd: string, foregroundPid: number, terminalArgv?: string[], executable?: string }>} */
  const natives = new Map([[pidFor('t1'), { address: 't1', cwd: root, foregroundPid: pidFor('t1'), terminalArgv: ['/bin/bash', '-i'], executable: '/bin/bash' }]]);
  // A live terminal `address` whose foreground command runs in `cwd`, as Herdr records `detail`.
  const addTerminal = (address, cwd, detail) => {
    job.terminals.push({ address, cwd, state: 'live' });
    job.details[address] = { ...detail, address, cwd, pid: pidFor(address), created_ms: created, foreground: { ...detail.foreground, pid: pidFor(address) + 1, cwd } };
    natives.set(pidFor(address), { address, cwd, foregroundPid: pidFor(address) + 1 });
  };
  const processes = () => [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: callerPid, parent: pidFor('t1'), group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    ...[...natives].flatMap(([pid, { foregroundPid }]) => {
      const terminal = { pid, parent: holderPid, group: pid, fg: foregroundPid, tty: `pts/${pid}`, session: pid, device: 34816 + pid, tick: 200, time: '10:00:00' };
      return foregroundPid === pid ? [terminal] : [terminal, { ...terminal, pid: foregroundPid, parent: pid, group: foregroundPid, tick: 300, time: '10:00:01' }];
    }),
  ];
  const manualProcessOps = {
    socket, callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const scoped = argv[0] === '-ww' && argv[1] === '-p';
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const stdout = processes().filter(({ pid }) => !scoped || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      return { status: 0, stdout, stderr: '' };
    },
    openProcess(pid) {
      const row = processes().find((entry) => entry.pid === pid);
      if (!row) throw new Error('unexpected native process');
      return {
        readFile(field) {
          if (field === 'stat') return Buffer.from(`${pid} (command) ${['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(13).fill(0), row.tick].join(' ')}\n`);
          const terminal = natives.get(pid);
          if (field === 'environ' && terminal) return Buffer.from(`HC_TERMINAL_ID=${terminal.address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          if (field === 'cmdline' && terminal?.terminalArgv) return Buffer.from(`${terminal.terminalArgv.join('\0')}\0`);
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const terminal = [...natives.values()].find(({ foregroundPid }) => foregroundPid === pid);
          if (field === 'cwd' && terminal) return terminal.cwd;
          if (field === 'exe' && terminal?.executable) return terminal.executable;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const hc = async (args) => args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args);
  const observe = async () => {
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await followMain({ root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps });
    return { code, report: lines.join('\n'), main: pinGit(root, 'rev-parse', 'refs/heads/main') };
  };

  const watch = ['forward-watch', '--coordinator', 't1', '--space', 'spproject1'];
  addTerminal('t7', root, forwardWatcherRecord('t7', 't1', root, 'spproject1', watch));
  const forwarder = await observe();
  pinGit(root, 'reset', '--hard', localOid);
  addTerminal('t8', worktree, liveRecord({ status: { state: 'working' } }));
  const command = await observe();
  assert.deepStrictEqual({
    forwarder: { code: forwarder.code, advanced: forwarder.main === fetchedOid, reported: ROOT_ADVANCED.test(forwarder.report) },
    command: { code: command.code, advanced: command.main === fetchedOid, holder: /\bterminal t8\b/.test(command.report) },
  }, {
    forwarder: { code: 0, advanced: true, reported: true },
    command: { code: 7, advanced: false, holder: true },
  }, `${forwarder.report}\n${command.report}`);
});

// existing behaviour: a routine change under src/ leaves the installed contracts equal, so a retained contract-equal job record does not hold the root
test('follow-main advances a self-hosting root past a routine src change while a contract-equal job is retained', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const jobCwd = '/job';
  const retained = { ...liveRecord({ state: 'finished' }), address: 't5', cwd: jobCwd, labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1' } };
  const { root, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [], null, folder))] }),
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS,
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--all:--json': JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: jobCwd }] }),
      'get:t5:--json': JSON.stringify(retained) },
  });
  const commit = (message, files) => {
    for (const [path, text] of files) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    pinGit(root, 'add', '.');
    pinGit(root, 'commit', '-m', message);
    return pinGit(root, 'rev-parse', 'refs/heads/main');
  };
  // The root installs each shared contract from its own src/ copy.
  const contracts = ['.claude/settings.json', 'scripts/lib/workflow-pin.mjs', LANE_CONTRACT];
  const text = (path) => (path === '.claude/settings.json' ? '{"hooks":{}}\n' : `// ${path}\n`);
  const localOid = commit('Self-hosting root', [...contracts.flatMap((path) => [[path, text(path)], [`src/${path}`, text(path)]]),
    ['src/scripts/lib/routine.mjs', '// before\n']]);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', localOid);
  const fetchedOid = commit('Routine src change', [['src/scripts/lib/routine.mjs', '// after\n']]);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assertRootFollowReport(report, ROOT_ADVANCED);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), fetchedOid, report);
});

// new behaviour: a retained job's pin is compared with fetched main object by object, and a contract object that cannot be
// read as a regular blob makes the comparison fail rather than count as unchanged
test("ANTI-REGRESSION: follow-main compares each retained pin's contract objects with fetched main", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const gitWith = (root, input, ...args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', input }).trim();
  // Commits `files` on main and returns the new commit.
  const commit = (root, message, files) => {
    for (const [path, text] of files) writeFileSync(join(root, path), text);
    pinGit(root, 'commit', '-am', message);
    return pinGit(root, 'rev-parse', 'refs/heads/main');
  };
  // The tree `tree` with the entry at `path` replaced by `entry` ('<mode> <type> <object>'); mktree --missing writes it
  // whether or not the object exists.
  const withEntry = (root, tree, path, entry) => {
    const [name, ...rest] = path.split('/');
    const lines = pinGit(root, 'ls-tree', tree).split('\n');
    const current = lines.find((line) => line.endsWith(`\t${name}`)) ?? '';
    const replaced = rest.length ? `040000 tree ${withEntry(root, current.split(/\s/)[2], rest.join('/'), entry)}` : entry;
    return gitWith(root, [...lines.filter((line) => line !== current), `${replaced}\t${name}`].join('\n') + '\n', 'mktree', '--missing');
  };
  // A commit on `parent` whose tree is the parent's with `path` replaced by `entry`.
  const commitEntry = (root, parent, path, entry) =>
    pinGit(root, 'commit-tree', withEntry(root, `${parent}^{tree}`, path, entry), '-p', parent, '-m', `replace ${path}`);
  const PIN = 'scripts/lib/workflow-pin.mjs';
  const SETTINGS = '.claude/settings.json';
  // Each row returns the retained job's pinned commit and fetched main, whose parent is local main.
  const rows = {
    olderPinContractChangedBeforeLocal: (root, m1) => {
      commit(root, 'Contract change before local', [[PIN, '// pin v2\n']]);
      return { pin: m1, fetched: commit(root, 'Routine change', [['notes.txt', 'M3\n']]) };
    },
    crlfOnlyBlobChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'CRLF only', [[PIN, '// pin\r\n']]) }),
    unreadablePinCommit: (root) => ({ pin: 'deadbeef'.repeat(5), fetched: commit(root, 'Routine change', [['notes.txt', 'M2\n']]) }),
    missingBlobBehindReadableTree: (root, m1) => ({ pin: m1, fetched: commitEntry(root, m1, PIN, `100644 blob ${'deadbeef'.repeat(5)}`) }),
    treeAtBlobMode: (root, m1) => {
      // mktree refuses a type it can see, so the entry names the tree before the tree is written.
      const tree = Buffer.concat([Buffer.from('100644 notes.txt\0'), Buffer.from(pinGit(root, 'rev-parse', `${m1}:notes.txt`), 'hex')]);
      const fetched = commitEntry(root, m1, PIN, `100644 blob ${gitWith(root, tree, 'hash-object', '-t', 'tree', '--stdin')}`);
      gitWith(root, tree, 'hash-object', '-w', '-t', 'tree', '--stdin');
      return { pin: m1, fetched };
    },
    settingsSymlinkToBraces: (root, m1) => ({ pin: m1, fetched: commitEntry(root, m1, SETTINGS, `120000 blob ${gitWith(root, '{}', 'hash-object', '-w', '--stdin')}`) }),
    nonHooksSettingsChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
    hooksChange: (root, m1) => ({ pin: m1, fetched: commit(root, 'Hooks', [[SETTINGS, '{"hooks":{"Stop":[]}}\n']]) }),
    // A record whose workflow root mark names no commit has a workflow claim that cannot be read, so it is not unpinned.
    markNamesNoCommit: (root, m1) => ({ pin: m1, marks: ['FABRAIK_WORKFLOW_ROOT=/not/a/commit'],
      fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
    // A live job's unreadable claim leaves the drain unreadable, which outranks the hold its running job would give.
    liveMarkNamesNoCommit: (root, m1) => ({ pin: m1, marks: ['FABRAIK_WORKFLOW_ROOT=/not/a/commit'], live: true,
      fetched: commit(root, 'Settings', [[SETTINGS, '{"hooks":{},"model":"opus"}\n']]) }),
  };
  const reports = [];
  const codes = {};
  for (const [row, build] of Object.entries(rows)) {
    const root = workflowRepository(t);
    pinGit(root, 'config', 'core.autocrlf', 'false');
    const m1 = pinGit(root, 'rev-parse', 'refs/heads/main');
    const { pin, fetched, marks, live } = build(root, m1);
    const localOid = pinGit(root, 'rev-parse', `${fetched}^`);
    pinGit(root, 'reset', '--hard', localOid);
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetched);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    if (live) {
      addKept(job, 't5', 5, 'live', workflowLabels(pin));
      Object.assign(job.details.t5, { argv: retainedArgv(marks), foreground: { ...job.details.t5.foreground, name: 'claude', argv: ['claude'] },
        status: { app: 'claude-code', state: 'working' } });
    } else if (marks) addRetained(job, 't5', retainedArgv(marks), workflowLabels(pin));
    else addKept(job, 't5', 5, 'finished', workflowLabels(pin));
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git,
      print: (line) => lines.push(line), platform: 'linux', localOid, fetchedOid: fetched });
    codes[row] = live ? { code, line: lines.join(' ') } : code;
    reports.push(`${row}: ${lines.join(' ')}`);
  }
  assert.deepStrictEqual(codes, {
    olderPinContractChangedBeforeLocal: 7,
    crlfOnlyBlobChange: 7,
    unreadablePinCommit: 1,
    missingBlobBehindReadableTree: 1,
    treeAtBlobMode: 1,
    settingsSymlinkToBraces: 1,
    nonHooksSettingsChange: 0,
    hooksChange: 7,
    markNamesNoCommit: 1,
    liveMarkNamesNoCommit: { code: 1,
      line: 'Root update unavailable: its record t5 carries the workflow root mark /not/a/commit, which names no commit.' },
  }, reports.join('\n'));

  // An enrolled project's retained job is pinned to a commit of its Home, which the clone's object store lacks. The
  // project-scoped update compares that pin in the Home, from the pin to the Home's fetched main, whose shared contracts
  // are unchanged, so the clone advances past its own routine change.
  const home = workflowRepository(t);
  const homePin = advanceMain(home, 'Home');
  advanceMain(home, 'Home fetched');
  const clone = workflowRepository(t);
  const cloneLocal = pinGit(clone, 'rev-parse', 'refs/heads/main');
  const cloneFetched = advanceMain(clone, 'M2');
  pinGit(clone, 'reset', '--hard', cloneLocal);
  assert.notEqual(spawnSync('git', ['cat-file', '-e', `${homePin}^{commit}`], { cwd: clone, env: gitEnvironment() }).status, 0,
    "the Home's pin is absent from the clone's object store");
  const enrolled = jobFixture({ root: clone, coordinatorFolder: home, pages: [],
    spaces: [space('sphome', 'home', [], null, home), space('spproject1', basename(clone), [], null, clone)] });
  enrolled.details.t0.cwd = home;
  addKept(enrolled, 't5', 5, 'finished', workflowLabels(homePin));
  const enrolledLines = [];
  const enrolledCode = await followMain({ root: clone, coordinatorRoot: home, herdrApp: enrolled.herdrApp, hc: enrolled.hc, parent: 't0',
    capLock: (work) => work(), git: (args) => execFileSync('git', args, { cwd: clone, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }),
    print: (line) => enrolledLines.push(line), platform: 'linux', localOid: cloneLocal, fetchedOid: cloneFetched });
  assert.equal(enrolledCode, 0, enrolledLines.join('\n'));
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), cloneFetched, enrolledLines.join('\n'));
});

// new behaviour: a fast-forward that fails reports the root's staged and changed files and main's tip, and never resets or
// restores them
test('ANTI-REGRESSION: a failed fast-forward reports the root state and never resets or restores', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  // Follows main once while the fast-forward fails with `staged` listed as staged and edited.txt as changed.
  const attempt = async (staged) => {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const lines = [];
    const rewrites = [];
    let merged = false;
    const git = (args) => {
      if (args.includes('merge')) {
        merged = true;
        throw new Error('merge refused');
      }
      if (args.includes('reset') || args.includes('restore')) {
        rewrites.push(args.join(' '));
        throw new Error('the root must not be rewritten');
      }
      if (merged && args[0] === 'rev-parse') return `${localOid}\n`;
      if (merged && args[0] === 'diff') return args.includes('--cached') ? staged.map((path) => `${path}\n`).join('') : 'edited.txt\n';
      return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    };
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git,
      print: (line) => lines.push(line), platform: 'linux', localOid, fetchedOid });
    return { code, lines, rewrites };
  };
  assert.deepStrictEqual(await attempt(['staged.txt']), {
    code: 1,
    lines: [`Root update unavailable: the fast-forward to ${fetchedOid} failed; main is at ${localOid}; staged: staged.txt; changed: edited.txt; nothing was reset or restored.`],
    rewrites: [],
  });
  // A long staged list is cut short with a marker, and never cuts off the changed files after it.
  const long = await attempt(Array.from({ length: 40 }, (_, index) => `staged-${String(index).padStart(2, '0')}.txt`));
  const [line] = long.lines;
  assert.deepStrictEqual({ code: long.code, rewrites: long.rewrites, lines: long.lines.length, fitsTheReport: line.length <= 300,
    stagedStart: line.includes('; staged: staged-00.txt, staged-01.txt'), stagedMarked: line.includes('…; changed: '),
    changedShown: line.endsWith('; changed: edited.txt; nothing was reset or restored.') }, {
    code: 1, rewrites: [], lines: 1, fitsTheReport: true, stagedStart: true, stagedMarked: true, changedShown: true,
  }, line);
});

// new behaviour: while a delivery reservation, watcher record or retained receipt remains, a root update that changes a
// shared contract is held; a receipt holds only a lane-contract change, and the hold sends it to the owner
test('ANTI-REGRESSION: follow-main holds a contract change while a delivery record or receipt remains', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const contractChange = {
    pin: ['scripts/lib/workflow-pin.mjs', '// pin v2\n'],
    lane: [LANE_CONTRACT, '// lane v2\n'],
    hooks: ['.claude/settings.json', '{"hooks":{"Stop":[]}}\n'],
  };
  // A private record at `path`, in folders only the account can enter, as the delivery lane keeps them.
  const placeRecord = (path, value) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  };
  const placeReceipt = (world) => placeRecord(world.durable, { base: 'main', branch: 'job/17', card: 17, head: OID,
    holder: { pid: process.pid, start: '1' }, pr: 17, repo: DELIVERY_REPO, repositoryId: DELIVERY_ID,
    watchDigest: createHash('sha256').update(world.watchStateDir).digest('hex') });
  // Each row names the contract its fetched commit changes and places what the delivery lane still holds.
  const rows = {
    readyWithNoHerdrRecord: { change: contractChange.pin, place: (world) => placeRecord(join(world.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json'), {}) },
    watcherRecord: { change: contractChange.pin,
      place: (world) => placeRecord(world.watchFile, { ...replacementRecord(), launcher: null, forwarder: null, hookId: null }) },
    laneContractWithReceipt: { change: contractChange.lane, place: placeReceipt },
    hooksOnlyWithReceipt: { change: contractChange.hooks, place: placeReceipt },
    allCleared: { change: contractChange.lane, place: () => {} },
    // Only Linux and Windows keep a locked delivery lane; elsewhere the cleared lane is read again and no lane folder made.
    macOSCleared: { change: contractChange.pin, place: () => {}, platform: 'darwin' },
  };
  const reports = [];
  const observed = {};
  for (const [row, { change: [path, text], place, platform = 'linux' }] of Object.entries(rows)) {
    const root = workflowRepository(t);
    pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
    const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
    writeFileSync(join(root, path), text);
    pinGit(root, 'commit', '-am', `Change ${path}`);
    const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
    pinGit(root, 'reset', '--hard', localOid);
    const world = deliveryWorld(t);
    place(world);
    const receiptBefore = existsSync(world.durable) ? readFileSync(world.durable, 'utf8') : undefined;
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const lines = [];
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const gh = (args) => {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
      return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
    };
    const delivery = { gh,
      deliveryState: { platform, accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir } };
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, ...delivery,
      print: (line) => lines.push(line), platform, localOid, fetchedOid });
    const report = lines.join(' ');
    reports.push(`${row}: ${report}`);
    if (row === 'macOSCleared') {
      observed[row] = { code, tip: pinGit(root, 'rev-parse', 'refs/heads/main') === fetchedOid ? 'fetched' : 'local',
        lane: existsSync(join(world.lockRoot, DELIVERY_LOCK_LEAF)) ? 'created' : 'absent' };
    } else if (row === 'laneContractWithReceipt') observed[row] = { code, ownerRoute: /\bowner\b/i.test(report) };
    else if (row === 'hooksOnlyWithReceipt') {
      observed[row] = { code, receipt: existsSync(world.durable) && readFileSync(world.durable, 'utf8') === receiptBefore ? 'kept' : 'changed' };
    } else observed[row] = code;
  }
  assert.deepStrictEqual(observed, {
    readyWithNoHerdrRecord: 7,
    watcherRecord: 7,
    laneContractWithReceipt: { code: 7, ownerRoute: true },
    hooksOnlyWithReceipt: { code: 0, receipt: 'kept' },
    allCleared: 0,
    macOSCleared: { code: 0, tip: 'fetched', lane: 'absent' },
  }, reports.join('\n'));
});

// new behaviour: a root update that changes a shared contract takes the lane's delivery lock first, so a delivery that
// holds it keeps the root where it is
test('ANTI-REGRESSION: follow-main never advances a contract change while the delivery lock is held', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = workflowRepository(t);
  pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  writeFileSync(join(root, 'scripts/lib/workflow-pin.mjs'), '// pin v2\n');
  pinGit(root, 'commit', '-am', 'Change the workflow pin');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  const world = deliveryWorld(t);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const gh = (args) => {
    assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
    return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
  };
  const delivery = { gh,
    deliveryState: { platform: 'linux', accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir } };
  const reports = [];
  // Follows main from local main and returns the exit code and which commit root main is left on.
  const observe = async (row) => {
    pinGit(root, 'reset', '--hard', localOid);
    const lines = [];
    const code = await followMain({ root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, ...delivery,
      print: (line) => lines.push(line), platform: 'linux', localOid, fetchedOid });
    reports.push(`${row}: ${lines.join(' ')}`);
    const main = pinGit(root, 'rev-parse', 'refs/heads/main');
    return { code, tip: main === fetchedOid ? 'fetched' : main === localOid ? 'local' : main };
  };
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  mkdirSync(lane, { mode: 0o700 });
  const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
  assert.ok(lock, 'the test holds the lane delivery lock');
  let held;
  try {
    held = await observe('held');
  } finally {
    lock.release();
  }
  const released = await observe('released');
  assert.deepStrictEqual({ held, released }, {
    held: { code: 1, tip: 'local' },
    released: { code: 0, tip: 'fetched' },
  }, reports.join('\n'));
});

test('ANTI-REGRESSION: waking the coordinator makes no tracker request', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { calls, run } = wireFixture(t, { listing: (name, root) => ({ spaces: [{ ...space('spproject1', name, [], null, root), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't9' }) } });
  const woken = run(['wake']);
  assert.equal(woken.status, 0, woken.stdout + woken.stderr);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args), [['send', 't9', 'A card moved to Ready.']]);
});

// The board tools' wake, run through the real coordinator.mjs under the wire fixture's folder and fakes.
function wakeAfterMoveIn(root, command = COMMAND) {
  const env = { PATH: `${join(dirname(root), 'bin')}:/usr/bin:/bin`, HOME: dirname(root) };
  return wakeAfterMove(command, (file, args, options) => spawnSync(file, args, { ...options, cwd: root, env }));
}

test('board wake sends one hc send through the real command and returns undefined', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { root, calls } = wireFixture(t, { listing: (name, folder) => ({ spaces: [{ ...space('spproject1', name, [], null, folder), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] }),
    hc: { get: JSON.stringify({ ...liveRecord(), address: 't9' }) } });
  assert.equal(wakeAfterMoveIn(root), undefined);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args), [['send', 't9', 'A card moved to Ready.']]);
});

test('board wake returns the cause when the real command exits 1 on unreadable Herdr output', (t) => {
  const { root, calls } = wireFixture(t, { listing: () => 'not a listing' });
  const cause = wakeAfterMoveIn(root);
  assert.equal(typeof cause, 'string');
  assert.notEqual(cause, '');
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc'), []);
});

test('board wake returns undefined and runs nothing when the command path is missing', (t) => {
  const { root, calls } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [], null, folder)] }) });
  assert.equal(wakeAfterMoveIn(root, join(root, 'absent', 'coordinator.mjs')), undefined);
  assert.deepEqual(calls(), []);
});

// The `hc get --json` record of card `card`'s job terminal, a child of `parent` in space sp1, live at `status` since
// `statusMs` unless `state` is finished.
const forwardRecord = (card, { parent = 't2', state = 'live', status = 'working', statusMs = 100 } = {}) => ({
  state, pid: 200, argv: ['/usr/bin/env', 'claude'], foreground: { name: 'claude', pid: 201 }, parent,
  status: state === 'live' ? { state: status } : null, status_ms: state === 'live' ? statusMs : null,
  labels: { 'fabraik.role': 'job', 'fabraik.space': 'sp1', 'fabraik.card': card } });

// A hc over the job terminals `jobs` holds by address, which a case changes as its events arrive, recording every call:
// `ls` lists the live ones, finished ones too with --all, and each address `twice` holds two times; `get` answers a record;
// `send` answers the codes `sendCodes` gives in order, then 0.
/** @param {Record<string, { state?: unknown }>} jobs @param {string[][]} calls @param {number[]} sendCodes @param {Set<string>} twice */
function forwardHc(jobs, calls, sendCodes, twice) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'ls') {
      const terminals = Object.entries(jobs).filter(([, { state }]) => state === 'live' || args.includes('--all'))
        .flatMap(([address, { state }]) => Array.from({ length: twice.has(address) ? 2 : 1 }, () => ({ address, state })));
      return { code: 0, stdout: JSON.stringify({ terminals }), stderr: '' };
    }
    if (args[0] === 'get' && jobs[args[1]]) return { code: 0, stdout: JSON.stringify({ address: args[1], ...jobs[args[1]] }), stderr: '' };
    if (args[0] === 'send') {
      const code = sendCodes.shift() ?? 0;
      return { code, stdout: '', stderr: code === 9 ? 'blocked' : '' };
    }
    return { code: 1, stdout: '', stderr: `fake hc: unexpected ${args.join(' ')}` };
  };
}

// Resolve backoffs immediately. An available test snapshot settles before its deadline.
const immediateForwardRetries = (ms) => ms <= 1_000 ? Promise.resolve() : new Promise(() => {});

// Observe any Herdr call or print before the first snapshot enters the watcher.
async function forwarded(lines) {
  const calls = [];
  const said = [];
  const early = [];
  let subscribed = false;
  const hc = forwardHc({}, calls, [], new Set());
  const code = await forwardNotes({ hc: (args) => {
    if (!subscribed) early.push(args.join(' '));
    return hc(args);
  }, events: () => (async function* () {
    for (const line of lines.splice(0)) {
      subscribed = true;
      yield line;
    }
  })(), coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries,
  print: (line) => {
    if (!subscribed) early.push(line);
    said.push(line);
  } });
  return { code, calls, sends: calls.filter(([verb]) => verb === 'send'), said: said.join('\n'), early };
}

// The live snapshot is silent, and its stream ending with a live job fails loudly.
test('forwardNotes exits 1 when the event stream ends with a job still running', async () => {
  const run = await forwarded([nativeForwardSnapshot([{ ...nativeForwardJob('t5', '42'), status: { state: 'blocked' } }])]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.sends, []);
  assert.match(run.said, /(?:forward-recovering|forward-paused): hc events ended\.$/m);
});

// The validated snapshot supplies the baseline before readiness and before a later real stop.
test('forwardNotes reads its baseline and shows forward-ready only after Herdr\'s subscription snapshot', async () => {
  const run = await forwarded([nativeForwardSnapshot([nativeForwardJob('t5', '42')]),
    nativeForwardEvent(11, 'finished', 't5', NATIVE_FORWARD_FINISH)]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.early.filter((line) => !line.startsWith('forward-starting') && !line.startsWith('forward-recovering:')), [],
    'no read and no forward-ready before the snapshot');
  assert.match(run.said, /^forward-ready$/m);
  assert.match(run.said, /hc events ended/);
  assert.deepEqual(run.sends, [['send', 't9', 'Fabraik job watch sp1: card #42 terminal t5: finished.']]);
});

// The snapshot contains all the baseline data, so no inventory or job detail is read.
test('forwardNotes takes the subscription snapshot as no cue to read the jobs again', async () => {
  const run = await forwarded([nativeForwardSnapshot([{ ...nativeForwardJob('t5', '42'), status: { state: 'blocked' } }])]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.calls, [], 'no hc ls, get or send');
});

// A stream ending before Herdr's snapshot fails loudly with no baseline read and no forward-ready.
test('forwardNotes exits 1 with no baseline read when the stream ends before Herdr\'s snapshot', async () => {
  const run = await forwarded([]);
  assert.equal(run.code, 1, run.said);
  assert.deepEqual(run.calls, [], 'no hc ls, get or send');
  assert.doesNotMatch(run.said, /forward-ready/);
  assert.match(run.said, /hc events ended before Herdr subscribed/);
});

// The native wire's snapshot and notifications share this sequence. Status is emitted before its paired turn.
/** @param {object[]} [terminals] */
const nativeForwardSnapshot = (terminals = []) => JSON.stringify({ channel: null, seq: 10, terminals });
const nativeForwardEvent = (seq, type, terminal, data) => JSON.stringify({ jsonrpc: '2.0', method: 'event',
  params: { seq, type, terminal, data } });
const nativeForwardStatus = (seq, terminal, state) => nativeForwardEvent(seq, 'status', terminal,
  { status: state === null ? null : { state }, records: {}, reported: true });
const nativeForwardJob = (address, card, parent = 't2') => ({
  ...forwardRecord(card, { parent }), address, created_ms: 1795090121000, turn: 0, keep: false, reason: null,
});
const NATIVE_FORWARD_FINISH = { reason: 'exited', exit_code: 0, signal: null, finished_ms: 1795090123000 };

/** @param {(string | (() => string))[]} lines @param {{ legacy?: Record<string, object>, holdFirst?: boolean, sendCodes?: number[], now?: () => number }} [options] */
async function observeNativeForwarding(lines, { legacy = {}, holdFirst = false, sendCodes = [], now } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const said = [];
  const end = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  const firstReply = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  let consumed = 0;
  let sendCount = 0;
  let outstanding = 0;
  let maxOutstanding = 0;
  const stream = {
    [Symbol.asyncIterator]() { return this; },
    async next() {
      if (consumed === lines.length) {
        await end.promise;
        return { done: true, value: undefined };
      }
      const line = lines[consumed++];
      return { done: false, value: typeof line === 'string' ? line : line() };
    },
    async return() {
      end.resolve();
      return { done: true, value: undefined };
    },
  };
  const hc = forwardHc(legacy, calls, sendCodes, new Set());
  let subscribed = false;
  const watching = forwardNotes({ hc: async (args) => {
    if (args[0] !== 'send') return hc(args);
    const first = sendCount++ === 0;
    maxOutstanding = Math.max(maxOutstanding, ++outstanding);
    try {
      const reply = await hc(args);
      if (first && holdFirst) await firstReply.promise;
      return reply;
    } finally {
      outstanding--;
    }
  }, events: () => {
    if (subscribed) return (async function* () {})();
    subscribed = true;
    return stream;
  }, coordinator: 't9', space: 'sp1', authenticate: async () => true, delay: immediateForwardRetries, print: (line) => said.push(line), now });
  let held;
  try {
    // All available replies and lines are microtasks. Observe what can progress before either gate opens.
    await new Promise((resolve) => setImmediate(resolve));
    held = { consumed, outstanding, calls: calls.slice() };
  } finally {
    firstReply.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    end.resolve();
  }
  const code = await watching;
  return { code, held, calls, maxOutstanding, sends: calls.filter(([verb]) => verb === 'send'), said };
}

// new behaviour: native stops are distinct from title traffic and queued in order while delivery is outstanding
test('forwardNotes drains title bursts and forwards each eligible stop once', async (t) => {
  const own = await observeNativeForwarding([
    nativeForwardSnapshot(),
    nativeForwardEvent(11, 'created', 't6', { ...nativeForwardJob('t6', '43', 't9'), status: null, status_ms: null, reported: false }),
    nativeForwardStatus(12, 't6', 'idle'),
    nativeForwardStatus(13, 't6', 'working'),
    nativeForwardEvent(14, 'title', 't6', { title: 'own job' }),
    nativeForwardStatus(15, 't6', 'done'),
    '{"jsonrpc":"2.0","method":"event","params":{"seq":16,"type":"turn","terminal":"t6","data":{"turn":1,"state":"done"}}}',
    nativeForwardStatus(17, 't6', 'idle'),
    nativeForwardStatus(18, 't6', 'blocked'),
    nativeForwardStatus(19, 't6', 'error'),
    nativeForwardStatus(20, 't6', null),
    nativeForwardEvent(21, 'finished', 't6', NATIVE_FORWARD_FINISH),
    nativeForwardEvent(22, 'created', 'peer/t7', nativeForwardJob('peer/t7', '53', 'peer/t2')),
    nativeForwardStatus(23, 'peer/t7', 'blocked'),
    nativeForwardEvent(24, 'turn', 'peer/t7', { turn: 1, state: 'blocked' }),
    nativeForwardEvent(25, 'created', 't3', { ...nativeForwardJob('t3', '54', 't9'), keep: true }),
    nativeForwardStatus(26, 't3', null),
    nativeForwardEvent(27, 'turn', 't3', { turn: 1, state: null }),
    nativeForwardEvent(28, 'lost', 't3', { reason: 'signaled', exit_code: null, signal: 9, finished_ms: null }),
  ]);

  const inherited = nativeForwardJob('t5', '42');
  const firstNotice = 'Fabraik job watch sp1: card #42 terminal t5: done.';
  const firstSend = ['send', 't9', firstNotice];
  const pendingJobs = [nativeForwardJob('t7', '44'), nativeForwardJob('t8', '45'), nativeForwardJob('t4', '46'),
    ...Array.from({ length: 6 }, (_, index) => nativeForwardJob(`t${10 + index}`, String(47 + index)))];
  /** @param {ReturnType<typeof nativeForwardJob>[]} jobs @param {number[]} sendCodes @param {string[]} changes */
  const heldTrace = (jobs, sendCodes, changes) => {
    const legacy = { t5: inherited };
    const trace = [
      nativeForwardSnapshot([inherited, ...jobs]),
      () => {
        legacy.t5 = { ...inherited, status: { state: 'done' }, status_ms: 200 };
        return '{"jsonrpc":"2.0","method":"event","params":{"seq":11,"type":"status","terminal":"t5","data":{"status":{"state":"done"},"records":{},"reported":true}}}';
      },
      nativeForwardEvent(12, 'turn', 't5', { turn: 1, state: 'done' }),
      ...changes,
    ];
    return { length: trace.length, watched: observeNativeForwarding(trace, { legacy, holdFirst: true, sendCodes }) };
  };
  const burst = Array.from({ length: 16 }, (_, index) => [
    nativeForwardEvent(13 + index * 2, 'title', 't5', { title: `work ${index}` }),
    nativeForwardEvent(14 + index * 2, 'foreground', 't5', index % 2 ? inherited.foreground : null),
  ]).flat();
  const pendingChanges = [...burst,
    nativeForwardStatus(45, 't7', 'blocked'), nativeForwardEvent(46, 'turn', 't7', { turn: 1, state: 'blocked' }),
    nativeForwardStatus(47, 't8', 'error'), nativeForwardEvent(48, 'turn', 't8', { turn: 1, state: 'error' }),
    nativeForwardStatus(49, 't4', null), nativeForwardEvent(50, 'turn', 't4', { turn: 1, state: null }),
    nativeForwardEvent(51, 'finished', 't4', NATIVE_FORWARD_FINISH), nativeForwardEvent(52, 'removed', 't4', {}),
    ...pendingJobs.slice(3).flatMap(({ address }, index) => [
      nativeForwardStatus(53 + index * 2, address, 'blocked'),
      nativeForwardEvent(54 + index * 2, 'turn', address, { turn: 1, state: 'blocked' }),
    ])];
  const batch = heldTrace(pendingJobs, [], pendingChanges);
  const sent = await batch.watched;
  const deferred = await heldTrace(pendingJobs, [9, 9], pendingChanges).watched;
  const overflowJobs = Array.from({ length: 65 }, (_, index) => ({
    ...nativeForwardJob(`t${20 + index}`, String(60 + index)), status: { state: 'idle' },
  }));
  const overflow = await heldTrace(overflowJobs, [], overflowJobs.map(({ address }, index) =>
    nativeForwardStatus(13 + index, address, 'blocked'))).watched;

  const expectedSends = [firstSend, ['send', 't9', [
    'Fabraik job watch sp1: card #44 terminal t7: blocked.',
    'Fabraik job watch sp1: card #45 terminal t8: error.',
    'Fabraik job watch sp1: card #46 terminal t4: finished.',
    'Fabraik job watch sp1: card #47 terminal t10: blocked.',
    'Fabraik job watch sp1: card #48 terminal t11: blocked.',
    'Fabraik job watch sp1: card #49 terminal t12: blocked.',
    'Fabraik job watch sp1: card #50 terminal t13: blocked.',
    'Fabraik job watch sp1: card #51 terminal t14: blocked.',
  ].join(' | ')], ['send', 't9', 'Fabraik job watch sp1: card #52 terminal t15: blocked.']];

  for (const result of [sent, deferred]) {
    assert.deepEqual(result.held, { consumed: batch.length, outstanding: 1, calls: [firstSend] },
      'All native events drain while the first send is held, with no inventory or detail reads.');
    assert.deepEqual(result.calls, expectedSends, 'One eight-fact batch and one remaining fact follow the first send.');
    assert.equal(result.maxOutstanding, 1, 'Only one send can be in flight.');
  }
  assert.deepEqual(own.calls, [
    ['send', 't9', 'Fabraik job watch sp1: card #43 terminal t6: done.'],
    ['send', 't9', 'Fabraik job watch sp1: card #54 terminal t3: lost.'],
  ], 'An own done-plus-turn and loss cue once each, while native-noted and remote stops stay quiet.');
  assert.equal(overflow.code, 1);
  assert.equal(overflow.maxOutstanding, 1, 'Overflow occurs with one send still in flight.');
  assert.deepEqual(overflow.calls, [firstSend], 'Overflow ends delivery without sending or replaying the affected queue.');
  const overflowDiagnostic = overflow.said.join('\n');
  assert.match(overflowDiagnostic, /\boverflow\b/i);
  for (let index = 0; index < 65; index++) {
    assert.ok(overflowDiagnostic.includes(`Fabraik job watch sp1: card #${60 + index} terminal t${20 + index}: blocked.`),
      `Overflow names pending fact ${index + 1} for reconciliation.`);
  }
  await t.test('repair keeps the ready state visible on each deferred send', () => {
    const diagnostics = deferred.said.flatMap((line, index) =>
      line.includes('Deferred while the Coordinator is blocked:') ? [[line, deferred.said[index + 1]]] : []);
    assert.deepEqual(diagnostics, expectedSends.slice(0, 2).map(([, , note]) =>
      ['forward-ready: Deferred while the Coordinator is blocked: ' + note, 'forward-ready']));
  });
});

// new behaviour: invalid native lifecycle records fail closed and diagnostics disclose only validated addresses
test('forwardNotes refuses malformed lifecycle data without sending it', async () => {
  const valid = nativeForwardJob('t5', '42');
  const cases = [
    ['noncanonical card', { ...valid, labels: { ...valid.labels, 'fabraik.card': '04' } }, 'malformed card for t5.'],
    ['unsafe card', { ...valid, labels: { ...valid.labels, 'fabraik.card': '9007199254740992' } }, 'malformed card for t5.'],
    ['state', { ...valid, state: 'running' }, 'malformed state for t5.'],
    ['parent', { ...valid, parent: 'peer/t2' }, 'malformed parent for t5.'],
    ['address', { ...valid, address: 'host:t5\nuntrusted' }, 'malformed address.'],
    ['scope', { ...valid, labels: { ...valid.labels, 'fabraik.space': 'sp2' } }, 'malformed scope for t5.'],
    ['generation', { ...valid, created_ms: -1 }, 'malformed generation for t5.'],
    ['turn', { ...valid, turn: -1 }, 'malformed turn for t5.'],
    ['duplicate', [{ ...valid }, { ...valid, created_ms: valid.created_ms + 1 }], 'duplicate address for t5.'],
  ];
  for (const [name, record, reason] of /** @type {[string, typeof valid | typeof valid[], string][]} */ (cases)) {
    const legacy = { t5: forwardRecord('42') };
    const lines = Array.isArray(record)
      ? [nativeForwardSnapshot(record)]
      : [nativeForwardSnapshot(), nativeForwardEvent(11, 'created', record.address, record)];
    const run = await observeNativeForwarding([...lines, () => {
      legacy.t5 = forwardRecord('42', { status: 'blocked', statusMs: 200 });
      return nativeForwardStatus(12, 't5', 'blocked');
    }], { legacy });
    assert.ok(run.said.some((line) => line === `forward-recovering: ${reason}` || line === `Job notes unavailable: ${reason}`), name);
    assert.ok(!run.said.join('\n').includes('untrusted'), name);
    assert.deepEqual(run.sends, [], name);
    assert.equal(run.code, 1, name);
  }
});

// new behaviour: native reconnect and miss recovery preserve observed facts and close each stalled subscription
test('forwardNotes reconciles missed and reconnected snapshots without repeating stops', async (t) => {
  const scope = 'spenrolled';
  const subscribe = ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spenrolled', '--json'];
  const job = (address, card) => ({
    ...nativeForwardJob(address, card), labels: { 'fabraik.role': 'job', 'fabraik.space': scope, 'fabraik.card': card },
  });
  const snapshot = (seq, terminals) => JSON.stringify({ channel: null, seq, terminals });
  const missed = (seq, terminals) => JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq, terminals } });
  const t5 = job('t5', '42');
  const t6 = job('t6', '46');
  const t7 = job('t7', '44');
  const t11 = job('t11', '45');
  const t12 = { ...job('t12', '47'), keep: true };
  const lost = { ...t12, pid: null, foreground: undefined, status: null, reason: 'signaled', exit_code: null, signal: 9, finished_ms: null };
  const retained = [{ ...t6, turn: 1, status: { state: 'done' } }, { ...t7, turn: 1, status: { state: 'blocked' } },
    { ...t11, turn: 1, status: { state: 'error' } }, lost];

  /** @param {(Array<string | readonly [number, string]> | null)[]} attempts */
  async function observe(attempts) {
    let now = 0;
    let ended = false;
    const subscriptions = [];
    const timeline = [];
    /** @type {string[][]} */
    const calls = [];
    /** @type {{ at: number, line: string }[]} */
    const said = [];
    /** @type {{ at: number, wake: () => void }[]} */
    const timers = [];
    /** @type {Set<() => void>} */
    const closePending = new Set();
    const at = (time) => new Promise((resolve) => timers.push({ at: time, wake: () => resolve(undefined) }));
    const delay = (ms) => {
      timeline.push(['delay', now, ms]);
      return at(now + ms);
    };
    const sendTimes = [];
    const hc = forwardHc({}, calls, [], new Set());
    const options = {
      hc: (args) => {
        if (args[0] === 'send') sendTimes.push(now);
        return hc(args);
      },
      coordinator: 't9', space: scope, authenticate: async () => true,
      now: () => now, delay, print: (line) => said.push({ at: now, line }),
      events(args) {
        const attempt = subscriptions.push(args);
        timeline.push(['subscribe', now]);
        const lines = (attempts[attempt - 1] ?? []).slice();
        const closed = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
        const close = () => closed.resolve();
        closePending.add(close);
        let first = true;
        return {
          [Symbol.asyncIterator]() { return this; },
          async next() {
            if (first && attempts[attempt - 1] === null) await closed.promise;
            first = false;
            const line = lines.shift();
            if (typeof line === 'string' || line === undefined) return { done: line === undefined, value: line };
            await at(line[0]);
            return { done: false, value: line[1] };
          },
          async return() {
            timeline.push(['close', now]);
            closePending.delete(close);
            close();
            return { done: true, value: undefined };
          },
        };
      },
    };
    const completion = forwardNotes(options).finally(() => { ended = true; });
    while (!ended) {
      await new Promise((resolve) => setImmediate(resolve));
      if (ended) break;
      const next = timers.sort((a, b) => a.at - b.at).shift();
      if (!next) {
        // The one-subscription baseline ignores the clock; release its pending read to observe its exit.
        for (const close of closePending) close();
        break;
      }
      now = next.at;
      next.wake();
    }
    return { code: await completion, subscriptions, timeline, calls, said, sendTimes };
  }

  const recovered = await observe([
    [snapshot(10, [t5, job('t8', '43')]), nativeForwardEvent(11, 'finished', 't8', NATIVE_FORWARD_FINISH),
      nativeForwardEvent(12, 'removed', 't8', {}), missed(40, []), nativeForwardEvent(39, 'created', 't5', t5),
      nativeForwardStatus(40, 't5', 'blocked'), missed(40, [])],
    [snapshot(3, [t6, t7, t11, t12]), nativeForwardStatus(4, 't6', 'done'), missed(8, retained),
      missed(8, retained), nativeForwardStatus(9, 't7', 'blocked'), nativeForwardStatus(10, 't11', 'error')],
  ]);
  assert.deepEqual(recovered.subscriptions.slice(0, 2), [subscribe, subscribe],
    'After the gap and old stream ending, the watcher must open the scoped recovery subscription.');
  assert.ok(recovered.calls.every(([verb, recipient]) => verb === 'send' && recipient === 't9'),
    'The lost scope is reported from saved identity without any inventory or vanished job read.');
  const notices = recovered.calls.flatMap(([, , line]) => line.split(' | '));
  assert.deepEqual(notices.sort(), [
    'Fabraik job watch spenrolled: card #42 terminal t5: outcome unavailable.',
    'Fabraik job watch spenrolled: card #43 terminal t8: finished.',
    'Fabraik job watch spenrolled: card #44 terminal t7: blocked.',
    'Fabraik job watch spenrolled: card #45 terminal t11: error.',
    'Fabraik job watch spenrolled: card #46 terminal t6: done.',
    'Fabraik job watch spenrolled: card #47 terminal t12: lost.',
  ]);

  for (const snapshotAt of [10_200, undefined]) {
    const attempt = await observe([null, null, snapshotAt === undefined ? null : [[snapshotAt, snapshot(3, [])]]]);
    assert.equal(attempt.code, 1);
    assert.deepEqual(attempt.subscriptions, [subscribe, subscribe, subscribe]);
    assert.deepEqual(attempt.timeline.filter(([action, , ms]) => action !== 'delay' || ms === 250 || ms === 1_000), [
      ['subscribe', 0], ['close', 3_000], ['delay', 3_000, 250], ['subscribe', 3_250],
      ['close', 6_250], ['delay', 6_250, 1_000], ['subscribe', 7_250], ['close', snapshotAt ?? 10_250],
    ]);
    assert.deepEqual(attempt.said.filter(({ line }) => line === 'forward-ready').map(({ at }) => at),
      snapshotAt === undefined ? [] : [10_200]);
    assert.deepEqual(attempt.said.filter(({ line }) => line.startsWith('forward-starting')).map(({ at }) => at), [0]);
    const recoveries = attempt.said.filter(({ line }) => line.startsWith('forward-recovering'));
    assert.equal(recoveries.length, 2);
    for (const { line } of recoveries) assert.match(line, /snapshot|subscrib/i);
    if (snapshotAt === undefined) {
      const paused = attempt.said.filter(({ line }) => line.startsWith('forward-paused'));
      assert.equal(paused.length, 1);
      assert.equal(paused[0].at, 10_250);
      assert.match(paused[0].line, /snapshot|subscrib/i);
    }
    assert.deepEqual(attempt.calls, []);
  }
  const heartbeat = JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 10 } });
  const healthy = await observe([null, null, [snapshot(10, []), [22_250, heartbeat], [37_250, heartbeat]], [], []]);
  assert.equal(healthy.code, 1);
  assert.deepEqual(healthy.subscriptions, Array.from({ length: 5 }, () => subscribe));
  assert.deepEqual(healthy.timeline.filter(([action]) => action !== 'delay'), [
    ['subscribe', 0], ['close', 3_000], ['subscribe', 3_250], ['close', 6_250], ['subscribe', 7_250],
    ['close', 37_250], ['subscribe', 37_500], ['close', 37_500], ['subscribe', 38_500], ['close', 38_500],
  ], 'A heartbeat at 30 seconds restores both retry slots, each on its due backoff.');

  await t.test('repair recovers stops of own jobs first seen after a stream gap', async () => {
    const own = (address, card, state, turn) => ({ ...job(address, card), parent: 't9', turn, status: { state } });
    const baseline = own('t13', '50', 'done', 1);
    const missedJobs = [baseline, own('t14', '51', 'done', 1),
      own('t17', '54', 'idle', 0), own('t18', '55', 'blocked', 1), own('t19', '56', 'error', 1),
      { ...own('t20', '57', 'working', 1), ...NATIVE_FORWARD_FINISH, state: 'finished', pid: null, status: null },
      own('t21', '58', 'working', 1)];
    const reconnectedJobs = [...missedJobs, own('t15', '52', 'idle', 1), own('t16', '53', 'done', 0)];
    const result = await observe([
      [snapshot(10, [baseline]), missed(11, missedJobs), missed(12, missedJobs)],
      [snapshot(3, reconnectedJobs), missed(4, reconnectedJobs)],
    ]);
    assert.deepEqual(result.calls.flatMap(([, , line]) => line.split(' | ')), [
      'Fabraik job watch spenrolled: card #51 terminal t14: done.',
      'Fabraik job watch spenrolled: card #52 terminal t15: idle.',
      'Fabraik job watch spenrolled: card #53 terminal t16: done.',
    ]);
  });

  await t.test('repair recovers newer inherited blocked and error turns once', async () => {
    const idleBlocked = { ...job('t13', '50'), status: { state: 'idle' } };
    const idleError = { ...job('t14', '51'), status: { state: 'idle' } };
    const stopped = [{ ...idleBlocked, status: { state: 'blocked' } }, { ...idleError, status: { state: 'error' } }];
    const stoppedAt = (turn) => [...stopped, { ...t7, turn, status: { state: 'blocked' } },
      { ...t11, turn, status: { state: 'error' } }];
    const result = await observe([[
      snapshot(10, [idleBlocked, idleError, t7, t11]),
      nativeForwardStatus(11, 't13', 'blocked'), nativeForwardStatus(12, 't14', 'error'),
      nativeForwardStatus(13, 't7', 'blocked'), nativeForwardStatus(14, 't11', 'error'),
      [10, missed(16, stoppedAt(1))], [20, missed(17, stoppedAt(2))], [30, missed(18, stoppedAt(2))],
    ]]);
    assert.deepEqual(result.calls.flatMap(([, , line], index) =>
      line.split(' | ').map((note) => [result.sendTimes[index], note])), [
      [0, 'Fabraik job watch spenrolled: card #50 terminal t13: blocked.'],
      [0, 'Fabraik job watch spenrolled: card #51 terminal t14: error.'],
      [0, 'Fabraik job watch spenrolled: card #44 terminal t7: blocked.'],
      [0, 'Fabraik job watch spenrolled: card #45 terminal t11: error.'],
      [20, 'Fabraik job watch spenrolled: card #44 terminal t7: blocked.'],
      [20, 'Fabraik job watch spenrolled: card #45 terminal t11: error.'],
    ]);
  });
});

// A trace step is [clock in ms, line]. Returns the stall notices the watcher sent, in sorted order.
async function observeStallNotices(steps) {
  let clock = 0;
  const run = await observeNativeForwarding(steps.map(([ms, line]) => () => {
    clock = ms;
    return line;
  }), { now: () => clock });
  return run.sends.flatMap(([, , text]) => text.split(' | ')).filter((notice) => notice.includes('quiet for')).sort();
}

const stallBeat = (ms) => [ms, JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 10 } })];
const stallInherited = nativeForwardJob('t5', '42');
const stallOwn = nativeForwardJob('t6', '43', 't9');
const stallNotice = (card, address) => `Fabraik job watch sp1: card #${card} terminal ${address}: quiet for 45 minutes while working.`;
const missed = (seq, terminals) => JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq, terminals } });

// new behaviour: a live working job quiet for 45 minutes is reported once, for own and inherited jobs alike
test('forwardNotes sends one stall notice for each job quiet in working for 45 minutes', async () => {
  const start = [[0, nativeForwardSnapshot([stallInherited, stallOwn])], stallBeat(0)];
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_699_999)]), [],
    'One millisecond short of 45 minutes sends nothing.');
  const expected = [stallNotice(42, 't5'), stallNotice(43, 't6')];
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000)]), expected);
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000), stallBeat(2_715_000), stallBeat(9_000_000)]),
    expected, 'Later heartbeats in the same quiet period add no second notice.');
});

// new behaviour: status, turn and restart activity of a working job each start the 45 minute window again
test('forwardNotes restarts the quiet window when a working job shows activity', async () => {
  const activities = {
    'a status event that stays working': [nativeForwardStatus(11, 't5', 'working')],
    'a turn advance': [nativeForwardEvent(11, 'turn', 't5', { turn: 1, state: 'working' })],
    'working to blocked to working': [nativeForwardStatus(11, 't5', 'blocked'), nativeForwardStatus(12, 't5', 'working')],
    'a restarted record': [nativeForwardEvent(11, 'restarted', 't5', stallInherited)],
  };
  const start = [[0, nativeForwardSnapshot([stallInherited])], stallBeat(0)];
  for (const [name, lines] of Object.entries(activities)) {
    const active = [...start, ...lines.map((line) => [1_800_000, line]), stallBeat(1_800_000)];
    assert.deepEqual(await observeStallNotices([...active, stallBeat(4_499_999)]), [], `${name}: window not yet over`);
    assert.deepEqual(await observeStallNotices([...active, stallBeat(4_500_000)]), [stallNotice(42, 't5')],
      `${name}: 45 minutes after the activity`);
  }
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000),
    [2_800_000, nativeForwardStatus(11, 't5', 'working')], stallBeat(2_800_000), stallBeat(5_500_000)]),
  [stallNotice(42, 't5'), stallNotice(42, 't5')], 'Activity after a notice opens a new window with its own notice.');
});

// new behaviour: a refresh that changes nothing keeps the window, and a job that is not working is never reported
test('forwardNotes keeps the quiet window across an unchanged snapshot and never reports a job that is not working', async () => {
  const start = [[0, nativeForwardSnapshot([stallInherited])], stallBeat(0)];
  assert.deepEqual(await observeStallNotices([...start, [1_800_000, missed(20, [stallInherited])], stallBeat(2_700_000)]),
    [stallNotice(42, 't5')], 'An unchanged missed snapshot keeps the window open since 0.');
  assert.deepEqual(await observeStallNotices([...start, stallBeat(2_700_000), [2_800_000, missed(20, [stallInherited])],
    stallBeat(2_900_000), stallBeat(9_000_000)]), [stallNotice(42, 't5')],
  'An unchanged missed snapshot after a notice adds none.');
  const advanced = [1_800_000, missed(20, [{ ...stallInherited, turn: 1 }])];
  assert.deepEqual(await observeStallNotices([...start, advanced, stallBeat(1_800_000), stallBeat(4_499_999)]), [],
    'A missed snapshot with a higher turn restarts the window.');
  assert.deepEqual(await observeStallNotices([...start, advanced, stallBeat(1_800_000), stallBeat(4_500_000)]),
    [stallNotice(42, 't5')]);

  const quiet = ['idle', 'done', 'blocked', 'error', null].map((state, index) => ({
    ...nativeForwardJob(`t${20 + index}`, String(60 + index)), status: state === null ? null : { state },
  }));
  const working = [nativeForwardJob('t30', '70'), nativeForwardJob('t31', '71')];
  assert.deepEqual(await observeStallNotices([[0, nativeForwardSnapshot([...quiet, ...working])], stallBeat(0),
    [1_000, nativeForwardEvent(11, 'lost', 't30', { reason: 'signaled', exit_code: null, signal: 9, finished_ms: null })],
    [1_000, nativeForwardEvent(12, 'finished', 't31', NATIVE_FORWARD_FINISH)], stallBeat(9_000_000)]), [],
  'Jobs not working, lost or finished are never reported.');
});

// new behaviour: a snapshot that shows a new status message restarts the 45 minute window, one that shows the same does not
test('forwardNotes restarts the quiet window when a snapshot shows a new status message', async () => {
  const compiling = { ...stallInherited, status: { state: 'working', msg: 'Compiling' } };
  const linking = { ...compiling, status: { state: 'working', msg: 'Linking' } };
  const start = [[0, nativeForwardSnapshot([compiling])], stallBeat(0)];
  const changed = [...start, [1_800_000, missed(20, [linking])], stallBeat(1_800_000)];
  assert.deepEqual(await observeStallNotices([...changed, stallBeat(4_499_999)]), [],
    'A missed snapshot with a new status message restarts the window.');
  assert.deepEqual(await observeStallNotices([...changed, stallBeat(4_500_000)]), [stallNotice(42, 't5')]);
  const event = nativeForwardEvent(11, 'status', 't5', { status: linking.status, records: {}, reported: true });
  assert.deepEqual(await observeStallNotices([...start, [1_800_000, event], stallBeat(1_800_000),
    [3_000_000, missed(20, [linking])], stallBeat(4_500_000)]), [stallNotice(42, 't5')],
  'A snapshot that shows the same message as the status event changes nothing.');
});

// The forward-watch wire listing: the project space with its Coordinator tab holding t9.
const forwardListing = (name, folder) => ({ spaces: [{ ...space('sp1', name, [], null, folder), tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] });

const forwardWatcherRecord = (address, parent, cwd, scope, watch) => ({
  ...liveRecord({ foreground: 'node', argv: [process.execPath, join(cwd, 'scripts', 'coordinator.mjs'), ...watch], status: null, pid: 300, foregroundPid: 300 }),
  address, parent, cwd, created_ms: 1795090122648, labels: { 'fabraik.role': 'forwarder', 'fabraik.space': scope, 'herdr.space': scope, 'herdr.tab': 'tb-job-notes' },
});

function forwardFinishWire(t, { parent = 't9', replace = false } = {}) {
  const watch = ['forward-watch', '--coordinator', 't9', '--space', 'sp1'];
  const hc = {
    events: [[nativeForwardSnapshot([nativeForwardJob('t5', '42')]), nativeForwardStatus(11, 't5', null),
      nativeForwardEvent(12, 'turn', 't5', { turn: 1, state: null }),
      nativeForwardEvent(13, 'finished', 't5', NATIVE_FORWARD_FINISH), ''].join('\n'), '', ''],
    'get:t8:--json': '',
    'get:t9:--json': /** @type {string | string[]} */ (''),
  };
  const { calls, run } = wireFixture(t, { hc, listing: (name, root) => {
    const coordinator = { ...liveRecord({ foregroundPid: 100 }), address: 't9', cwd: root, parent: null,
      created_ms: 1795090122000, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' } };
    hc['get:t8:--json'] = JSON.stringify(forwardWatcherRecord('t8', parent, root, 'sp1', watch));
    hc['get:t9:--json'] = replace ? [JSON.stringify(coordinator), JSON.stringify({ ...coordinator, created_ms: 1795090123000 })] : JSON.stringify(coordinator);
    return forwardListing(name, root);
  } });
  return { calls, run: () => run(watch, { HC_TERMINAL_ID: 't8' }) };
}

// new behaviour: only the recipient's own watcher can send, and a replacement cannot inherit that consent
test('ANTI-REGRESSION: forward-watch refuses a valid address owned by another coordinator', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const observe = (options) => {
    const { run, calls } = forwardFinishWire(t, options);
    const watched = run();
    return { status: watched.status, output: watched.stdout + watched.stderr,
      sends: calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args) };
  };
  const foreign = observe({ parent: 't7' });
  const replaced = observe({ replace: true });
  assert.deepEqual({ foreign: foreign.sends, replaced: replaced.sends }, { foreign: [], replaced: [] },
    `Both watches must refuse before sending.\nWrong parent: ${foreign.output}\nReplaced recipient: ${replaced.output}`);
  assert.equal(foreign.status, 1, foreign.output);
  assert.ok(foreign.output.split('\n').includes('Job notes refused: watcher t8 is not a child of coordinator t9.'), foreign.output);
  assert.equal(replaced.status, 1, replaced.output);
  assert.match(replaced.output, /^forward-ready$/m);
  assert.match(replaced.output, /^Job notes refused: (?=[^\n]*\bt9\b)[^\n]*\b(?:identity|generation|creat(?:ion|ed))\b/m);
});

// new behaviour: the forward-watch command sends one line to its verified coordinator without reading a tracker
test('ANTI-REGRESSION: forwarding an earlier coordinator job notes makes no tracker request', (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const { calls, run } = forwardFinishWire(t);
  const watched = run();
  assert.equal(watched.status, 1, watched.stdout + watched.stderr);
  assert.match(watched.stdout, /^forward-ready$/m);
  assert.match(watched.stdout, /hc events ended/);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'events').map(({ args }) => args),
    Array.from({ length: 3 }, () => ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=sp1', '--json']));
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'send').map(({ args }) => args),
    [['send', 't9', 'Fabraik job watch sp1: card #42 terminal t5: finished.']]);
});

// new behaviour: forward-watch refuses a malformed operand shape with exit 2 and its usage, before any call
test('forward-watch with malformed operands prints usage and calls nothing', (t) => {
  const { calls, run } = wireFixture(t, { listing: forwardListing });
  for (const operands of [[], ['--coordinator', 't9'], ['--space', 'sp1'], ['--coordinator', 'host:t9', '--space', 'sp1'],
    ['--coordinator', 't9', '--space', 'sp1', 'extra'], ['--coordinator', 't9', '--space'],
    ['--project'], ['--project', '--bad', '--coordinator', 't9', '--space', 'sp1']]) {
    const refused = run(['forward-watch', ...operands]);
    assert.equal(refused.status, 2, `${operands.join(' ')}: ${refused.stdout}${refused.stderr}`);
    assert.ok(refused.stderr.includes('forward-watch [--project <name>] --coordinator <address> --space <space id>'), refused.stderr);
  }
  assert.deepEqual(calls(), []);
});

// A jobFixture for the coordinator `coordinator` (t1 unless given) of the named space, whose tabs are `tabs`, holding `jobs`:
// each a job terminal of card `card`, a child of `parent`, `working` unless finished; and `forwarders`: each a note forwarder
// terminal, a child of `parent`, live or finished with `exit`, labelled `herdr.tab=<tab>` where it names a `tab`. `ls` and `get`
// both carry each terminal's parent and state. `forward` runs from `coordinator` unless its options say otherwise.
/** @param {{ coordinator?: string, scope?: string, tabs?: [string, string][], jobs?: { address: string, card: number, parent: string, state?: string }[], forwarders?: { address: string, parent: string, state?: string, exit?: number | null, tab?: string }[] }} options */
function forwardFixture({ coordinator = 't1', scope = 'spproject1', tabs = [['tb1', '1']], jobs = [], forwarders = [] }) {
  const fixture = jobFixture({ spaces: [space(scope, 'fabraik', tabs, null, ROOT)], pages: READY_BOARD() });
  const record = fixture.details.t0;
  delete fixture.details.t0;
  fixture.details[coordinator] = { ...record, address: coordinator };
  fixture.coordinatorAddresses = [coordinator];
  fixture.details.t10 = forwardWatcherRecord('t10', coordinator, ROOT, scope, ['forward-watch', '--coordinator', coordinator, '--space', scope]);
  const forward = fixture.forward;
  fixture.forward = (options = {}) => forward({ parent: coordinator, ...options });
  for (const { address, card, parent, state = 'live' } of jobs) {
    fixture.addJob(address, card, 'claude', 'working', { 'fabraik.space': scope });
    Object.assign(fixture.terminals[fixture.terminals.length - 1], { parent, state });
    Object.assign(fixture.details[address], { parent, state, status_ms: 100 });
    if (state !== 'live') Object.assign(fixture.details[address], { status: null, status_ms: null, exit_code: 0, reason: 'exited' });
  }
  for (const { address, parent, state = 'finished', exit = 0, tab } of forwarders) {
    const finished = state === 'finished' ? { exit_code: exit, reason: 'exited' } : { exit_code: null };
    fixture.terminals.push({ address, name: `${parent}-notes`, parent, state, ...finished });
    fixture.details[address] = { address, name: `${parent}-notes`, state, parent, pid: 300, argv: [process.execPath], foreground: { name: 'node', pid: 300 },
      created_ms: 1795090122648, status: null, ...finished, labels: { 'fabraik.role': 'forwarder', 'fabraik.space': scope, ...(tab ? { 'herdr.tab': tab } : {}) } };
  }
  return fixture;
}

test("forward replaces a predecessor's finished watcher in the job notes tab and leaves other tabs open when no job of an earlier coordinator runs", async () => {
  const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tbnotes', 'job notes'], ['tbother', 'job notes']],
    jobs: [{ address: 't4', card: 41, parent: 't1' }, { address: 't5', card: 42, parent: 't3', state: 'finished' }],
    forwarders: [{ address: 't6', parent: 't3', exit: 0, tab: 'tbnotes' }] });
  fixture.replies['watch-69de693fe527f11db8c61a54f2'] = { code: 0, stdout: JSON.stringify(fixture.details.t6), stderr: '' };
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 0, fixture.lines.join('\n'));
  assert.equal(fixture.runs().length, 1);
  assert.ok(fixture.runs()[0].includes('herdr.tab=tbnotes'), 'the watcher reuses the job notes tab');
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm'), [['rm', 't6']]);
  assert.deepEqual(fixture.app.filter(([, command]) => command === 'tab.close' || command === 'tab.new'), [],
    'the job notes tab and the unrelated tab both stay open');
});

// new behaviour: a live job of an earlier coordinator starts one notifying forwarder, the coordinator's child, in tab job notes
test('forward starts the watch in the job notes tab as a child of the coordinator', async () => {
  const scope = 'spf3b4b3fb4f3db9fe3e0711507bdc212c';
  const fixture = forwardFixture({ scope, jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  fixture.details.t10 = forwardWatcherRecord('t10', 't1', ROOT, scope, ['forward-watch', '--coordinator', 't1', '--space', scope]);
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 0, fixture.lines.join('\n'));
  const [created] = fixture.app.filter(([, command]) => command === 'tab.new');
  assert.deepEqual(flagsOf(created), { space: scope, name: 'job notes', folder: ROOT, focus: 'false', mod: 'help' });
  assert.deepEqual(fixture.runs(), [['run', '--bg', '--parent', 't1', '--name', 'watch-2e9c61648614813d5e33aa2b38', '--cwd', ROOT,
    '--label', 'herdr.space=spf3b4b3fb4f3db9fe3e0711507bdc212c', '--label', 'herdr.tab=tb-job-notes', '--label', 'fabraik.role=forwarder', '--label', 'fabraik.space=spf3b4b3fb4f3db9fe3e0711507bdc212c',
    '--json', '--', process.execPath, join(ROOT, 'scripts', 'coordinator.mjs'), 'forward-watch', '--coordinator', 't1', '--space', 'spf3b4b3fb4f3db9fe3e0711507bdc212c']]);
  for (const flag of ['--no-notify', '--keep', '--outlive-parent']) assert.ok(!fixture.runs()[0].includes(flag), `the run carries no ${flag}`);
  assert.equal(fixture.helpPanes.size, 0, 'the Help pane is closed once the watch is adopted');
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'read').at(-1), ['read', 't10', '--lines', '5']);
});

// new behaviour: forward refuses before any change unless HC_TERMINAL_ID is the sole running Claude, Codex or Antigravity Coordinator
test('forward refuses when it is not run from the sole coordinator', async () => {
  const other = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  const twin = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  twin.coordinatorAddresses = ['t1', 't8'];
  twin.details.t8 = { ...liveRecord({ foregroundPid: 100 }), address: 't8', cwd: ROOT };
  for (const [label, fixture, parent] of /** @type {const} */ ([['another terminal', other, 't7'], ['a second coordinator', twin, 't1'], ['no terminal', other, undefined]])) {
    fixture.lines.length = 0;
    assert.equal(await fixture.forward({ parent }), 1, label);
    assert.match(fixture.lines.join('\n'), /HC_TERMINAL_ID/, label);
    assert.deepEqual(fixture.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), [], label);
    assert.ok(!fixture.app.some(([verb]) => verb === 'do'), `${label} changes no tab`);
  }
});

test('1211 forward starts the watch from the sole Antigravity Coordinator and refuses an unrecognised foreground', async () => {
  const running = (foreground, status) => ({ ...liveRecord({ foreground, argv: ['/usr/bin/env', foreground], status, foregroundPid: 100 }), address: 't1', cwd: ROOT });
  const antigravity = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  antigravity.details.t1 = running('agy', { app: 'antigravity', state: 'idle' });
  antigravity.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await antigravity.forward(), 0, antigravity.lines.join('\n'));
  assert.deepEqual(antigravity.runs().map((run) => run.slice(0, 4)), [['run', '--bg', '--parent', 't1']]);

  const unrecognised = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  unrecognised.details.t1 = running('python', { state: 'idle' });
  assert.equal(await unrecognised.forward(), 1, unrecognised.lines.join('\n'));
  assert.match(unrecognised.lines.join('\n'), /HC_TERMINAL_ID/);
  assert.deepEqual(unrecognised.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), []);
  assert.ok(!unrecognised.app.some(([verb]) => verb === 'do'), 'no tab is changed');
});

// new behaviour: the coordinator's own forwarder that stopped with a failure is reported, kept for reading, and not replaced
test('forward reports a stopped forwarder and starts none', async () => {
  const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tbnotes', 'job notes']], jobs: [{ address: 't5', card: 42, parent: 't3' }],
    forwarders: [{ address: 't6', parent: 't1', exit: 1 }] });
  const lastLine = 'Job notes stopped: hc events ended while a job of an earlier coordinator is still running.';
  fixture.replies['read t6'] = { code: 0, stdout: `forward-ready\n${lastLine}\n`, stderr: '' };
  assert.equal(await fixture.forward(), 4, fixture.lines.join('\n'));
  const said = fixture.lines.join('\n');
  assert.ok(said.includes(lastLine), said);
  assert.match(said, /\bexit\b[^\n]*\b1\b/i, 'its exit is printed');
  assert.deepEqual(fixture.runs(), []);
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm' || verb === 'kill'), [], 'the stopped forwarder is kept');
});

// new behaviour: a watch that never prints forward-ready fails the start and stays visible for the coordinator to read
test('forward fails when the watch never shows forward-ready', async () => {
  const fixture = forwardFixture({ jobs: [{ address: 't5', card: 42, parent: 't3' }] });
  fixture.replies['read t10'] = { code: 0, stdout: 'Job notes stopped: hc ls could not list the job terminals: exit 1\n', stderr: '' };
  let now = 0;
  assert.equal(await fixture.forward({ now: () => now, delay: async (ms) => { now += ms; } }), 4, fixture.lines.join('\n'));
  assert.match(fixture.lines.join('\n'), /forward-ready.*deadline/);
  assert.equal(fixture.runs().length, 1);
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'read'), Array.from({ length: 120 }, () => ['read', 't10', '--lines', '5']));
  assert.deepEqual(fixture.calls.filter(([verb]) => verb === 'rm' || verb === 'kill'), [], 'the watch terminal is left visible');
});

// new behaviour: a screen marker establishes readiness only after a fresh scoped live identity check
test('forward reports exhausted recovery only for confirmed live jobs', async (t) => {
  const scope = 'spproject1';
  const name = 'watch-69de693fe527f11db8c61a54f2';
  const paused = 'forward-paused: hc events ended before Herdr subscribed.';
  const inventory = ['ls', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1', '--json'];
  const watch = ['forward-watch', '--coordinator', 't1', '--space', scope];
  const read = (address) => ['read', address, '--lines', '5'];
  const get = (address) => ['get', address, '--json'];
  const reply = (marker) => ({ code: 0, stdout: marker, stderr: '' });

  async function supervise(scenario, { screen = paused, allowRetry = true } = {}) {
    const finished = scenario === 'retry';
    const fixture = forwardFixture({ tabs: [['tb1', '1'], ['tb-job-notes', 'job notes']],
      jobs: [{ address: 't5', card: 42, parent: 't3' }, { address: 't4', card: 41, parent: 't3', state: 'finished' }],
      forwarders: [{ address: 't6', parent: 't1', state: finished ? 'finished' : 'live', exit: finished ? 1 : null },
        { address: 't7', parent: 't1', exit: 1 }] });
    Object.assign(fixture.terminals.find(({ address }) => address === 't6') ?? {}, { name });
    Object.assign(fixture.details.t6, forwardWatcherRecord('t6', 't1', ROOT, scope, watch), {
      name, state: finished ? 'finished' : 'live', exit_code: finished ? 1 : null,
    });
    fixture.details.t7.labels['fabraik.space'] = 'spother';
    if (scenario === 'empty') fixture.details.t5.labels['fabraik.space'] = 'spother';
    fixture.replies['read t6'] = reply(screen);
    fixture.replies['read t10'] = reply('forward-ready');
    let now = 0;
    let atReady;
    let whenFinalRead;
    let beforeCandidateRead;
    let beforeRemoval;
    let finishedAt;
    /** @type {{ args: string[], at: number, remaining: number }[]} */
    const timed = [];
    const confirmReady = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const hc = async (args) => {
      const [verb, address] = args;
      if (verb === 'get' && address === name && fixture.details.t6) {
        fixture.calls.push(args);
        return reply(JSON.stringify(fixture.details.t6));
      }
      if (scenario === 'unreadable' && args.join(' ') === inventory.join(' ')) {
        fixture.calls.push(args);
        return { code: 1, stdout: '', stderr: 'native inventory unavailable' };
      }
      if (verb === 'get' && address === 't6' && finished) beforeCandidateRead = fixture.lines.join('\n');
      if (verb === 'rm') beforeRemoval = fixture.lines.join('\n');
      const response = await fixture.hc(args);
      if (verb === 'run' && response.code === 0) {
        fixture.details.t10 = { ...forwardWatcherRecord('t10', 't1', ROOT, scope, watch), name };
      }
      return response;
    };
    const readinessHc = async (args, remaining) => {
      timed.push({ args, at: now, remaining });
      const [verb, address] = args;
      if (verb === 'get' && address === 't6' && atReady !== undefined) {
        whenFinalRead = now;
        if (scenario === 'late') await confirmReady.promise;
      }
      if (verb !== 'read' || address !== 't6' || finished) return hc(args);
      fixture.calls.push(args);
      if (scenario === 'deadline') return reply('forward-recovering: stream closed.');
      if (scenario === 'late' && now < 10_200) return reply(now === 0 ? 'forward-starting' : 'forward-recovering: stream closed.');
      atReady = now;
      if (scenario === 'replaced') fixture.details.t6.created_ms++;
      if (['live', 'empty', 'unreadable'].includes(scenario)) {
        Object.assign(fixture.details.t6, { ...NATIVE_FORWARD_FINISH, state: 'finished', exit_code: 1 });
      }
      return reply('forward-ready');
    };
    const options = { hc, retry: allowRetry && (finished || scenario === 'late'), readinessHc, now: () => now,
      delay: async (ms) => { now += ms; } };
    const result = fixture.forward(options).then((code) => { finishedAt = now; return code; });
    let pendingDuringFinalRead;
    if (scenario === 'late') {
      // The fake native get remains pending after the screen exposes its ready marker.
      await new Promise((resolve) => setImmediate(resolve));
      pendingDuringFinalRead = atReady === 10_200 && whenFinalRead === 10_200 && finishedAt === undefined;
      confirmReady.resolve();
    }
    const code = await result;
    return { fixture, timed, code, atReady, whenFinalRead, finishedAt, pendingDuringFinalRead, beforeCandidateRead, beforeRemoval,
      output: fixture.lines.join('\n') };
  }

  const late = await supervise('late');
  assert.equal(late.finishedAt, 10_200, 'A recovering watcher is observed in place until the late ready marker.');
  assert.equal(late.code, 0, late.output);
  assert.equal(late.pendingDuringFinalRead, true, 'Ready remains pending while the post-marker identity read is in flight.');
  assert.deepEqual(late.timed.filter(({ args }) => args[0] === 'read').map(({ at }) => at),
    Array.from({ length: 103 }, (_, index) => index * 100));
  assert.deepEqual(late.timed.slice(-2).map(({ args }) => args), [read('t6'), get('t6')]);
  assert.deepEqual(late.fixture.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb)), []);

  for (const [scenario, code, cause] of /** @type {const} */ ([
    ['live', 4, /finished|lost|exited|no longer live/i], ['empty', 0, /forward-empty[^\n]*(?:finished|lost|exited|no longer live)/i],
    ['unreadable', 1, /native inventory unavailable/i], ['replaced', 4, /replaced|generation|identity/i],
    ['deadline', 4, /forward-ready|deadline|timed out/i],
  ])) {
    const unavailable = await supervise(scenario);
    assert.equal(unavailable.code, code, unavailable.output);
    assert.match(unavailable.output, cause);
    if (code === 4) assert.match(unavailable.output, /spproject1/);
    const { calls } = unavailable.fixture;
    if (scenario !== 'deadline') {
      assert.equal(unavailable.atReady, 0);
      assert.equal(unavailable.whenFinalRead, 0);
      assert.deepEqual(calls.slice(calls.findLastIndex(([verb]) => verb === 'read')), [read('t6'), get('t6'), inventory],
        'Read the retained marker first, then current native identity, then fresh scoped live inventory.');
    } else {
      assert.equal(unavailable.finishedAt, 12_000);
      assert.deepEqual(unavailable.timed.filter(({ args }) => args[0] === 'read').map(({ at }) => at),
        Array.from({ length: 120 }, (_, index) => index * 100));
    }
    assert.deepEqual(calls.filter(([verb, , label]) => verb === 'ls' && label === 'fabraik.role=job'), [inventory]);
    assert.deepEqual(calls.filter(([verb, address]) => ['run', 'kill', 'rm'].includes(verb) || (verb === 'get' && ['t4', 't5'].includes(address))), []);
    for (const { at, remaining } of unavailable.timed) assert.equal(remaining, 12_000 - at);
  }
  for (const { at, remaining } of late.timed) assert.equal(remaining, 12_000 - at);

  const retried = await supervise('retry');
  assert.equal(retried.code, 0, retried.output);
  assert.match(retried.beforeRemoval ?? '', /hc events ended before Herdr subscribed/, 'Print the retained failure before replacing the paused child.');
  const { calls } = retried.fixture;
  const removed = calls.findIndex(([verb]) => verb === 'rm');
  assert.deepEqual(calls.filter(([verb]) => verb === 'kill' || verb === 'rm'), [['rm', 't6']]);
  assert.ok(calls.findIndex(([verb, address]) => verb === 'read' && address === 't6') < removed);
  assert.ok(calls.findIndex(([verb]) => verb === 'run') > removed);
  assert.deepEqual(retried.timed.slice(-2).map(({ args }) => args), [read('t10'), get('t10')]);
  assert.ok(retried.fixture.details.t7, 'The other scope retains its paused child.');

  await t.test('repair explicitly retries a verified finished watcher with no marker', async () => {
    const screen = 'Job notes refused: watcher t6 has an invalid or changed creation generation.';
    const cause = 'the note forwarder t6 stopped with exit 1: ' + screen;
    const ordinary = await supervise('retry', { screen, allowRetry: false });
    assert.equal(ordinary.code, 4, ordinary.output);
    assert.ok(ordinary.output.includes(cause), ordinary.output);
    assert.deepEqual(ordinary.fixture.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb)), []);

    const replacement = await supervise('retry', { screen });
    assert.equal(replacement.code, 0, replacement.output);
    assert.ok(replacement.beforeCandidateRead?.includes(cause), 'Print the cause before re-reading the exact candidate.');
    assert.ok(replacement.beforeRemoval?.includes(cause), 'Print the cause before removing the candidate.');
    const { calls } = replacement.fixture;
    const removed = calls.findIndex(([verb]) => verb === 'rm');
    assert.deepEqual(calls.slice(removed - 2, removed + 1), [read('t6'), get('t6'), ['rm', 't6']]);
    assert.deepEqual(calls.filter(([verb]) => verb === 'kill' || verb === 'rm'), [['rm', 't6']]);
    assert.equal(calls[removed + 1]?.[0], 'run');
    assert.equal(replacement.fixture.runs().length, 1);
    assert.deepEqual(replacement.timed.slice(-2).map(({ args }) => args), [read('t10'), get('t10')]);
    assert.ok(replacement.fixture.details.t7, 'The other scope retains its finished child.');
  });
});

// new behaviour: a coordinator address Herdr cannot give is refused before any change, even from the sole coordinator
test('forward refuses a coordinator address that is no local Herdr terminal', async () => {
  const fixture = forwardFixture({ coordinator: 't0', tabs: [['tb1', '1'], ['tbnotes', 'job notes']], jobs: [{ address: 't5', card: 42, parent: 't3' }],
    forwarders: [{ address: 't6', parent: 't3', exit: 0 }] });
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward(), 1, fixture.lines.join('\n'));
  assert.match(fixture.lines.join('\n'), /HC_TERMINAL_ID/);
  assert.deepEqual(fixture.calls.filter(([verb]) => ['run', 'rm', 'send', 'kill'].includes(verb)), []);
  assert.ok(!fixture.app.some(([verb]) => verb === 'do'), 'it changes no tab');
});

// new behaviour: the enrolled operands forward launches reach readiness through the real watcher command
test('forward launches a forward-watch the real command accepts', async (t) => {
  if (NO_EXTENSIONLESS_FAKES) return t.skip(NO_EXTENSIONLESS_FAKES);
  const project = (home) => space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, join(dirname(home), 'enrolled'));
  const expected = ['forward-watch', '--project', 'enrolled', '--coordinator', 't1', '--space', 'spenrolled'];
  const hc = {};
  const { root: home, calls, run } = wireFixture(t, { projects: ['enrolled'], hc, listing: (name, home) => {
    const enrolled = project(home);
    const job = { ...forwardRecord('42', { parent: 't3' }), address: 't5', cwd: enrolled.folder, created_ms: 1795090121000,
      turn: 0, keep: true, reason: null, labels: { 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': '42' } };
    Object.assign(hc, {
      'get:t1:--json': JSON.stringify({ ...liveRecord({ foregroundPid: 100 }), address: 't1', cwd: home, parent: null,
        created_ms: 1795090122000, labels: { 'herdr.space': 'sphome', 'herdr.tab': 'tbc' } }),
      'get:t10:--json': JSON.stringify(forwardWatcherRecord('t10', 't1', home, 'spenrolled', expected)),
      'get:t5:--json': JSON.stringify(job),
      ls: JSON.stringify({ terminals: [job] }),
      events: [`${JSON.stringify({ channel: null, seq: 79880, terminals: [job] })}\n`, '', ''],
    });
    return { spaces: [withCoordinator(space('sphome', name, [], null, home), ['t1']), enrolled] };
  } });
  writeHomeList(home);

  const enrolled = project(home);
  const fixture = homeJobFixture({ root: enrolled.folder, home, project: enrolled });
  fixture.coordinatorAddresses = ['t1'];
  fixture.details.t1 = { ...fixture.details.t0, address: 't1', created_ms: 1795090122000 };
  fixture.addJob('t5', 42, 'claude', 'working', { 'fabraik.space': 'spenrolled' });
  fixture.details.t5.parent = 't3';
  fixture.details.t10 = forwardWatcherRecord('t10', 't1', home, 'spenrolled', expected);
  fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
  assert.equal(await fixture.forward({ parent: 't1', coordinatorRoot: home, project: 'enrolled' }), 0, fixture.lines.join('\n'));
  const [launched] = fixture.runs();
  const watch = launched.slice(launched.indexOf('--') + 3);
  const watched = run(watch, { HC_TERMINAL_ID: 't10' });
  const output = watched.stdout + watched.stderr;
  assert.deepEqual(watch, expected, `Enrolled forward-watch launch operands.\n${output}`);
  assert.equal(watched.status, 1, output);
  assert.match(watched.stdout, /^forward-ready$/m);
  assert.match(watched.stdout, /^forward-ready$\n[\s\S]*?^forward-paused[^\n]*hc events ended/m);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'no gh call');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'no fetch');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'events').map(({ args }) => args),
    Array.from({ length: 3 }, () => ['events', '--label', 'fabraik.role=job', '--label', 'fabraik.space=spenrolled', '--json']));
});

// Card 5's job underway: its branch job/5 exists and its card is In progress, with no comment and no draft pull request.
const CARD_5_UNDERWAY = {
  repository: { branches: [5], worktrees: [] },
  tracker: { nodes: [issue(5, { status: 'In progress' })], comments: {}, drafts: [] },
  listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [['tb1', '1'], ['tbjob5', 'job 5']], null, folder))] }),
};

test('929 admits only a known versioned native Codex install', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const requireVersionedCodex = Reflect.get(await import('./coordinator.mjs'), 'requireVersionedCodex');
  assert.equal(typeof requireVersionedCodex, 'function', 'version-addressed mise Codex installation verifier is unavailable');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-mise-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = '0.173.0-alpha.4';
  const installs = join(root, 'mise', 'installs', 'codex');
  const releaseDir = join(installs, release);
  const makeCodex = (folder) => {
    const executable = join(folder, 'bin', 'codex');
    mkdirSync(dirname(executable), { recursive: true });
    writeFileSync(executable, '', { mode: 0o755 });
    return executable;
  };
  const executable = makeCodex(releaseDir);
  const lookedUp = [];
  assert.equal(requireVersionedCodex(executable, (requestedRelease) => {
    lookedUp.push(requestedRelease);
    return releaseDir;
  }), release);
  assert.deepEqual(lookedUp, [release], 'mise must be asked for the concrete release');

  const fixed = makeCodex(join(root, 'fixed'));
  const foreign = makeCodex(join(root, 'foreign', release));
  const otherRelease = join(installs, '0.173.0-alpha.3');
  makeCodex(otherRelease);
  const alias = join(root, 'alias', release);
  mkdirSync(dirname(alias));
  symlinkSync(releaseDir, alias);
  const missing = join(root, 'missing', release);
  const unavailable = /version-addressed mise Codex installation/;
  assert.throws(() => requireVersionedCodex(fixed, () => releaseDir), unavailable, 'fixed path');
  assert.throws(() => requireVersionedCodex(foreign, () => releaseDir), unavailable, 'same release at a foreign path');
  assert.throws(() => requireVersionedCodex(executable, () => otherRelease), unavailable, 'lookup reports a different release');
  assert.throws(() => requireVersionedCodex(join(alias, 'bin', 'codex'), () => releaseDir), unavailable, 'symlink release path');
  assert.throws(() => requireVersionedCodex(executable, () => alias), unavailable, 'lookup reports a symlink release directory');
  assert.throws(() => requireVersionedCodex(join(missing, 'bin', 'codex'), () => missing), unavailable, 'nonexistent install');
  assert.throws(() => requireVersionedCodex(executable, () => { throw new Error('release unavailable'); }), unavailable, 'missing lookup');
});

// new behaviour; declared failure `Codex selector is unavailable`: the runnable interface would run the machine's root-owned pacman against its real database.
test('307 selects a mise Codex first and queries the package only when mise selects none', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const selectCodex = Reflect.get(await import('./coordinator.mjs'), 'selectCodex');
  assert.equal(typeof selectCodex, 'function', 'Codex selector is unavailable');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-select-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = '0.173.0-alpha.4';
  const releaseDir = join(root, 'mise', 'installs', 'codex', release);
  const executable = join(releaseDir, 'bin', 'codex');
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, '', { mode: 0o755 });
  const packaged = { executable: '/usr/lib/openai-codex/bin/codex', release: '0.177.3' };
  /** @type {(which: string | null, queryPackage?: { executable: string, release: string } | Error) => { run: () => unknown, queried: string[], looked: string[] }} */
  const choose = (which, queryPackage = packaged) => {
    const queried = [];
    const looked = [];
    const run = () => selectCodex({ which: () => which, findRelease: (requested) => (looked.push(requested), releaseDir),
      queryPackage: () => { queried.push('query'); if (queryPackage instanceof Error) throw queryPackage; return queryPackage; } });
    return { run, queried, looked };
  };

  const valid = choose(executable);
  assert.deepEqual(valid.run(), { executable, release });
  assert.deepEqual(valid.looked, [release], 'mise is asked for the concrete release');
  assert.deepEqual(valid.queried, [], 'a valid mise Codex never queries the package');

  const invalid = choose(join(root, 'fixed', 'codex'));
  assert.throws(invalid.run, /version-addressed mise Codex installation/);
  assert.deepEqual(invalid.queried, [], 'an invalid mise Codex never falls through to the package');

  const none = choose(null);
  assert.deepEqual(none.run(), packaged);
  assert.deepEqual(none.queried, ['query']);

  const refused = choose(null, new Error('package query is not trustworthy: /usr/bin/pacman is not owned by root'));
  assert.throws(refused.run, { message: 'no Codex installation the preflight can verify: mise selects none for the integration root, '
    + 'and package query is not trustworthy: /usr/bin/pacman is not owned by root' });
});

// new behaviour; declared failure `native Codex executable pin is unavailable`
test('307 refuses a launcher wrapper as the native Codex app-server', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const coordinator = await import('./coordinator.mjs');
  const pinCodexExecutable = Reflect.get(coordinator, 'pinCodexExecutable');
  const requireResponderIdentity = Reflect.get(coordinator, 'requireResponderIdentity');
  assert.equal(typeof pinCodexExecutable, 'function', 'native Codex executable pin is unavailable');
  assert.equal(typeof requireResponderIdentity, 'function', 'native Codex executable pin is unavailable');

  const executable = '/fixture/mise/installs/codex/0.171.0/bin/codex';
  const release = '0.171.0';
  const client = 'fabraik-hook-inspection';
  const answer = { pid: 4242, executable, release, client, userAgent: `${client}/${release} (fixture)` };
  const evidence = ({ children = ['', ''], cmdline = [executable, 'app-server', '--listen', 'stdio://'], threads = ['4242', '4243'] } = {}) => ({
    list: (path) => {
      assert.equal(path, '/proc/4242/task');
      return threads;
    },
    read: (path) => {
      const child = /^\/proc\/4242\/task\/(\d+)\/children$/.exec(path);
      if (child) return children[threads.indexOf(child[1])];
      assert.equal(path, '/proc/4242/cmdline');
      return `${cmdline.join('\0')}\0`;
    },
  });
  const pinned = 'native Codex app-server is not the pinned executable: ';
  assert.equal(requireResponderIdentity(answer, evidence()), undefined, 'the matching responder passes');
  assert.throws(() => requireResponderIdentity(answer, evidence({ children: ['', '4300 '] })), { message: `${pinned}it has child processes` });
  assert.throws(() => requireResponderIdentity(answer, evidence({ cmdline: ['/usr/bin/node', executable, 'app-server', '--listen', 'stdio://'] })),
    { message: `${pinned}its command line differs from its start` });
  assert.throws(() => requireResponderIdentity(answer, evidence({ children: ['4300', ''], cmdline: ['/bin/sh', executable] })),
    { message: `${pinned}it has child processes` }, 'children are checked before the command line');
  assert.throws(() => requireResponderIdentity({ ...answer, userAgent: `${client}/0.177.3 (fixture)` }, evidence()),
    { message: `${pinned}it reports ${client}/0.177.3 (fixture), not ${client}/0.171.0` });
  assert.throws(() => requireResponderIdentity({ ...answer, userAgent: `${client}/0.171.01 (fixture)` }, evidence()),
    { message: `${pinned}it reports ${client}/0.171.01 (fixture), not ${client}/0.171.0` }, 'the release ends at a space');
  const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  assert.throws(() => requireResponderIdentity(answer, { ...evidence(), read: () => { throw denied; } }),
    { message: `${pinned}its process evidence is unreadable (EACCES)` });
  assert.throws(() => requireResponderIdentity(answer, { ...evidence(), list: () => { throw new Error('gone'); } }),
    { message: `${pinned}its process evidence is unreadable (gone)` });

  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-pin-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const native = join(folder, 'native', 'codex');
  const script = join(folder, 'script', 'codex');
  const link = join(folder, 'link', 'codex');
  for (const file of [native, script, link]) mkdirSync(dirname(file));
  writeFileSync(native, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]), { mode: 0o755 });
  writeFileSync(script, '#!/bin/sh\nexec "$0.real" "$@"\n', { mode: 0o755 });
  symlinkSync(native, link);

  const pin = pinCodexExecutable(native, release);
  assert.equal(pin.executable, native);
  assert.equal(pin.release, release);
  assert.equal(pin.verifyExecutable(), undefined, 'a native executable verifies');
  const wrapper = pinCodexExecutable(script, release);
  assert.throws(wrapper.verifyExecutable, { message: `native Codex executable ${script} is not a native executable` });
  assert.throws(() => pinCodexExecutable(link, release), { message: `native Codex executable ${link} is not a canonical regular file` });
});

// new behaviour; declared failure `native Codex executable pin is unavailable`
test('307 refuses a changed native Codex executable generation', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pinCodexExecutable = Reflect.get(await import('./coordinator.mjs'), 'pinCodexExecutable');
  assert.equal(typeof pinCodexExecutable, 'function', 'native Codex executable pin is unavailable');

  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-generation-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
  const changed = (executable) => ({ message: `native Codex executable ${executable} changed since the preflight` });
  const place = (name) => {
    const executable = join(folder, name, 'codex');
    mkdirSync(dirname(executable));
    writeFileSync(executable, elf, { mode: 0o755 });
    return executable;
  };

  const replaced = place('replaced');
  const pin = pinCodexExecutable(replaced, '0.171.0');
  assert.equal(pin.verifyExecutable(), undefined, 'the pinned file verifies before any replacement');
  writeFileSync(`${replaced}.new`, elf, { mode: 0o755 });
  renameSync(`${replaced}.new`, replaced);
  assert.throws(pin.verifyExecutable, changed(replaced), 'a native file renamed over the pinned path is another generation');

  const removed = place('removed');
  const gone = pinCodexExecutable(removed, '0.171.0');
  unlinkSync(removed);
  assert.throws(gone.verifyExecutable, changed(removed), 'a removed file');

  const linked = place('linked');
  const other = place('other');
  const swapped = pinCodexExecutable(linked, '0.171.0');
  unlinkSync(linked);
  symlinkSync(other, linked);
  assert.throws(swapped.verifyExecutable, changed(linked), 'a symbolic link to another native file');
});

// new behaviour
test('307 refuses a native Codex executable rewritten in place since the preflight', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pinCodexExecutable = Reflect.get(coordinatorModule, 'pinCodexExecutable');
  const executable = '/opt/codex/bin/codex';
  const changed = { message: `native Codex executable ${executable} changed since the preflight` };
  // The pinned file as a bigint `lstat` reports it: the same device and inode throughout, its change time and size given.
  const file = (ctimeMs, size) => ({ dev: 1n, ino: 7n, size, ctimeMs, ctimeNs: ctimeMs * 1000000n, isFile: () => true });
  const rewritten = (later) => {
    let current = file(1795090122648n, 4096n);
    const lstat = /** @type {typeof lstatSync} */ (/** @type {unknown} */ (() => current));
    const pin = pinCodexExecutable(executable, '0.177.3', { lstat, realpath: (path) => path, native: () => true });
    assert.equal(pin.verifyExecutable(), undefined, 'the pinned file verifies before it is rewritten');
    current = later;
    return pin;
  };
  assert.throws(rewritten(file(1795090122649n, 4096n)).verifyExecutable, changed, 'the same device and inode with a later change time');
  assert.throws(rewritten(file(1795090122648n, 8192n)).verifyExecutable, changed, 'the same device and inode with another size');
});

// The installed openai-codex package as a fake `lstat` sees it, so no test reads the machine's own pacman or Codex.
const codexPackageFixture = () => {
  const TYPE = { file: 0o100000, directory: 0o040000, link: 0o120000, fifo: 0o010000 };
  let inode = 0;
  const node = (kind, uid, permission) => ({ uid, mode: TYPE[kind] | permission, dev: 1, ino: ++inode,
    isFile: () => kind === 'file', isDirectory: () => kind === 'directory', isSymbolicLink: () => kind === 'link', isFIFO: () => kind === 'fifo' });
  const full = '1:0.177.3-2';
  const entry = `/var/lib/pacman/local/openai-codex-${full}`;
  const library = '/usr/lib/openai-codex/bin/codex';
  /** The packaged world as root leaves it; each case changes one node. */
  const world = (changes = {}) => {
    const nodes = {};
    for (const folder of ['/', '/usr', '/usr/bin', '/usr/lib', '/usr/lib/openai-codex', '/usr/lib/openai-codex/bin', '/etc', '/var', '/var/lib',
      '/var/lib/pacman', '/var/lib/pacman/local', entry]) nodes[folder] = node('directory', 0, 0o755);
    for (const [file, permission] of [['/usr/bin/pacman', 0o755], ['/etc/pacman.conf', 0o644], ['/usr/bin/codex', 0o755], [library, 0o755],
      [`${entry}/files`, 0o644]]) nodes[file] = node('file', 0, permission);
    Object.assign(nodes, changes);
    return { nodes, lstat: (path) => {
      if (!(path in nodes)) throw Object.assign(new Error(`no ${path}`), { code: 'ENOENT' });
      return nodes[path];
    } };
  };
  return { node, full, entry, library, world };
};

// new behaviour; declared failure `packaged Codex verifier is unavailable`
test('307 admits only a native codex the openai-codex package records and only root can write', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const coordinator = await import('./coordinator.mjs');
  const queryCodexPackage = Reflect.get(coordinator, 'queryCodexPackage');
  const requirePackagedCodex = Reflect.get(coordinator, 'requirePackagedCodex');
  assert.equal(typeof queryCodexPackage, 'function', 'packaged Codex verifier is unavailable');
  assert.equal(typeof requirePackagedCodex, 'function', 'packaged Codex verifier is unavailable');

  const { node, full, entry, library, world } = codexPackageFixture();
  const listed = ['/usr/', '/usr/bin/', '/usr/bin/codex', '/usr/lib/', '/usr/lib/openai-codex/', '/usr/lib/openai-codex/bin/', library];
  const nativeFiles = (...paths) => { const seen = []; return { seen, native: (path) => (seen.push(path), paths.includes(path)) }; };
  const isRefusal = (error) => error instanceof Error && error.constructor === Error && error.message !== '';

  const calls = [];
  const queried = queryCodexPackage({ lstat: world().lstat, run: (file, args, options) => {
    calls.push({ file, args, options });
    return args.at(-2) === '-Qlq' ? `${listed.join('\n')}\n` : `openai-codex ${full}\n`;
  } });
  assert.deepEqual(queried, { files: listed, query: `openai-codex ${full}` });
  const pacman = (action) => ({ file: '/usr/bin/pacman', args: ['--root', '/', '--config', '/etc/pacman.conf', '--dbpath', '/var/lib/pacman/', action, 'openai-codex'],
    options: { env: { LC_ALL: 'C', PATH: '/usr/bin' }, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 } });
  assert.deepEqual(calls.sort((a, b) => a.args.at(-2).localeCompare(b.args.at(-2))), [pacman('-Q'), pacman('-Qlq')]);

  for (const [label, changes] of /** @type {[string, Record<string, object>][]} */ ([
    ['a program owned by another user', { '/usr/bin/pacman': node('file', 1000, 0o755) }],
    ['a database writable by group and others', { '/var/lib/pacman/local': node('directory', 0, 0o775) }],
  ])) {
    const ran = [];
    assert.throws(() => queryCodexPackage({ lstat: world(changes).lstat, run: () => ran.push('run') }),
      { message: /^package query is not trustworthy: \/\S+ / }, label);
    assert.deepEqual(ran, [], `${label}: nothing runs`);
  }
  assert.throws(() => queryCodexPackage({ lstat: world({ [entry]: node('directory', 1000, 0o755) }).lstat,
    run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : `openai-codex ${full}\n`) }), isRefusal, 'a package entry another user owns');
  assert.throws(() => queryCodexPackage({ lstat: world({ [`${entry}/files`]: node('file', 1000, 0o644) }).lstat,
    run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : `openai-codex ${full}\n`) }), isRefusal, 'a files record another user owns');
  assert.throws(() => queryCodexPackage({ lstat: world().lstat, run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : 'openai-codex-other 1-1\n') }),
    isRefusal, 'a query that is not the package');

  const admitted = nativeFiles(library);
  assert.deepEqual(requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world().lstat, native: admitted.native }),
    { executable: library, release: '0.177.3' });
  assert.deepEqual(requirePackagedCodex(listed, 'openai-codex 0.177.3-1', { lstat: world().lstat, native: nativeFiles(library).native }),
    { executable: library, release: '0.177.3' });

  for (const [label, changes] of /** @type {[string, Record<string, object>][]} */ ([
    ['a file another user owns, with native bytes', { [library]: node('file', 1000, 0o755) }],
    ['a group-writable file', { [library]: node('file', 0, 0o775) }],
    ['an ancestor another user owns', { '/usr/lib/openai-codex': node('directory', 1000, 0o755) }],
    ['an other-writable ancestor', { '/usr/lib/openai-codex/bin': node('directory', 0, 0o757) }],
    ['a symbolic link ancestor', { '/usr/lib/openai-codex': node('link', 0, 0o755) }],
    ['a listed codex that is a pipe', { [library]: node('fifo', 0, 0o755) }],
  ])) {
    const natives = nativeFiles(library);
    assert.throws(() => requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world(changes).lstat, native: natives.native }), isRefusal, label);
    assert.deepEqual(natives.seen, [], `${label}: no byte is read before trust`);
  }
  assert.throws(() => requirePackagedCodex(['/usr/', '/usr/share/', '/usr/share/doc/openai-codex/README'], `openai-codex ${full}`,
    { lstat: world().lstat, native: nativeFiles(library).native }), isRefusal, 'a root-owned codex the package does not list');
  assert.throws(() => requirePackagedCodex(['/usr/bin/codex'], `openai-codex ${full}`, { lstat: world().lstat, native: nativeFiles(library).native }),
    isRefusal, 'only the launcher script is listed');
  assert.throws(() => requirePackagedCodex(listed, 'openai-codex 0.177.3alpha1-1', { lstat: world().lstat, native: nativeFiles(library).native }),
    isRefusal, 'a package version that is not a Codex release');
});

// new behaviour: `pacman -Qlq` lists a folder with a trailing `/`, so a folder named codex is no candidate executable.
test('307 ignores a folder named codex in the openai-codex package list', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { full, library, world } = codexPackageFixture();
  const listed = ['/usr/', '/usr/lib/', '/usr/lib/openai-codex/', '/usr/lib/openai-codex/bin/', library, '/usr/share/', '/usr/share/doc/', '/usr/share/doc/codex/'];
  assert.deepEqual(coordinatorModule.requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world().lstat, native: (path) => path === library }),
    { executable: library, release: '0.177.3' });
});

function codexHookWireFixture(t) {
  const bash = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/block-unsafe-git.mjs"';
  const question = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/owner-menu.mjs"';
  const questionMatcher = '^request_user_input$';
  const hookConfig = '.codex/hooks.json';
  const rows = (root) => {
    const projectSource = join(root, hookConfig);
    return [
      { key: `${projectSource}:pre_tool_use:0:0`, eventName: 'preToolUse', command: bash, matcher: 'Bash', sourcePath: projectSource,
        source: 'project', timeoutSec: 600, currentHash: 'sha256:0fec215ff240b47cd1bbb60855b6aa0d637329ec0ba48b01696af90fa5d615bc' },
      { key: projectSource + ':pre_tool_use:2:0', eventName: 'preToolUse', command: question, matcher: questionMatcher, sourcePath: projectSource,
        source: 'project', timeoutSec: 86_400, currentHash: 'sha256:' + 'a'.repeat(64) },
    ].map((hook, displayOrder) => ({ ...hook, handlerType: 'command', async: false, statusMessage: null, additionalContextLimit: null,
      pluginId: null, environmentId: null, displayOrder, enabled: true, isManaged: false, trustStatus: 'trusted' }));
  };
  // With `home`, the fixture's root is a Home coordinating the enrolled project at its projects/enrolled, whose card 5 is Ready.
  /** @param {(root: string) => unknown} [result] @param {{ parent?: string, openJobTab?: boolean, home?: boolean, accountHome?: string, reportedCodexHome?: string }} [options] */
  const fixture = (result = (root) => ({ data: [{ cwd: root, hooks: rows(root), errors: [] }] }), { parent = 'codex', openJobTab = true, home = false, accountHome, reportedCodexHome } = {}) => {
    const hc = { ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
    const made = wireFixture(t, { hc, codexHooks: result, accountHome, reportedCodexHome, text: settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude' } }),
      tracker: { nodes: [issue(5)], comments: {}, drafts: [], ...(home ? { boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } : {}) },
      ...(home ? { projects: ['enrolled'], enrolled: true } : {}),
      listing: (name, root, enrolled) => {
        hc['get:t0:--json'] = JSON.stringify({ ...liveRecord({ foreground: parent,
          argv: parent === 'codex' ? ['/usr/bin/env', 'codex', '--no-daemon'] : ['/usr/bin/env', 'claude'], foregroundPid: 100 }), address: 't0', cwd: root,
          status: { app: parent === 'codex' ? 'codex' : 'claude-code', state: 'working' } });
        return home ? homeListing(name, root, enrolled) : { spaces: [withCoordinator(space('spproject1', name, openJobTab ? [['tbjob5', 'job 5']] : [], null, root))] };
      } });
    if (home) writeHomeList(made.root, true);
    const files = {
      [hookConfig]: JSON.stringify({ hooks: { PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: bash }] },
        { hooks: [{ type: 'command', command: 'node .codex/hooks/check-builder-handoff.mjs' }] },
        { matcher: questionMatcher, hooks: [{ type: 'command', command: question, timeout: 86_400 }] },
      ] } }),
      '.codex/hooks/block-unsafe-git.mjs': 'export {};\n',
      '.codex/hooks/owner-menu.mjs': 'export {};\n',
    };
    const entries = Object.entries(files).map(([path, contents]) => {
      const file = join(made.root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, contents);
      return { path, sha256: createHash('sha256').update(contents).digest('hex') };
    });
    mkdirSync(join(made.root, '.agents'), { recursive: true });
    writeFileSync(join(made.root, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical: 'example-owner/example-repo', entries }));
    return made;
  };
  const start = (made, ...choice) => made.run(['start', '5', '--login', 'octocat', ...choice], { HC_TERMINAL_ID: 't0' });
  const isGitHubRead = (args) => args.join(' ') === 'api rate_limit' || args.join(' ') === 'api user --jq .login'
    || args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- https://github.com/${ENROLLED_OWNER}/enrolled.git`
    || args.join(' ') === `api users/${ENROLLED_OWNER} --jq .type`
    || (args[0] === 'pr' && args[1] === 'list')
    || (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => /^query=query[ (]/.test(arg)));
  const isMutation = ({ tool, args }) => (tool === 'herdr-app' && args[0] !== 'ls')
    || (tool === 'hc' && !['ls', 'get'].includes(args[0]))
    || (tool === 'gh' && !isGitHubRead(args));
  const callsOfInterest = (made) => made.calls().filter((call) => ['codex', 'codex-rpc'].includes(call.tool) || isMutation(call));
  // The app-server starts under `codexHome`, the folder the run's HOME names unless the switcher or the environment picks another.
  const assertRead = (made, calls, label, codexHome = join(dirname(made.root), '.codex')) => {
    const [launch, initialize, initialized, list] = calls;
    assert.deepEqual(launch, { tool: 'codex', args: ['app-server', '--listen', 'stdio://'], cwd: made.root, codexHome }, label);
    assert.ok(!launch.args.some((arg) => /request_user_input|fabraik-codex-delivery|hooks\.(?:Pre|Post)ToolUse/.test(arg)), `${label}: no delivery hook flag`);
    assert.deepEqual([initialize, initialized, list].map((call) => call?.message?.method), ['initialize', 'initialized', 'hooks/list'], label);
    assert.match(initialize.message.params.clientInfo.name, /^fabraik\b/i, label);
    assert.equal(initialize.message.params.capabilities.experimentalApi, true, label);
    assert.equal(initialized.message.id, undefined, label);
    assert.deepEqual(made.calls().filter(({ tool }) => tool === 'codex-decoy'), [], `${label}: the codex on PATH never runs`);
    assert.deepEqual(list.message.params, { cwds: [made.root] }, label);
  };
  const report = (change) => (root) => ({ data: [{ cwd: root, hooks: change(rows(root)), errors: [] }] });
  return { fixture, start, callsOfInterest, assertRead, report, rows };
}

const nativeCodexIdentityRefusal = /native Codex app-server is not the pinned executable: its command line differs from its start/;

// existing behaviour
test('967 holds real Codex child launch until the Bash guard is verified', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report, rows } = codexHookWireFixture(t);

  const trusted = fixture();
  const held = start(trusted);
  const calls = callsOfInterest(trusted);
  assertRead(trusted, calls, 'the native hook inventory is read with no delivery hook flag');
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  // The fixture executable is a script. Its responding process runs Node, so its command line differs from its start.
  assert.match(output, nativeCodexIdentityRefusal);
  assert.deepEqual(calls.slice(4), [], 'trusted registrations hold before any Herdr or GitHub mutation');

  // Each cause names only its own refusal, so none can pass on the later executable identity refusal.
  /** @type {[string, (root: string) => unknown, RegExp][]} */
  const rejected = [
    ['missing Bash guard', report(([, question]) => [question]), /hooks\/list reported 0 registrations for the project Bash guard/],
    ['untrusted Bash guard', report(([guard, question]) => [{ ...guard, trustStatus: 'untrusted' }, question]), /\bis untrusted\b/],
    // Only the guard's own check refuses an enabled managed guard; the prompting check passes a managed registration.
    ['managed Bash guard', report(([guard, question]) => [{ ...guard, trustStatus: 'managed' }, question]), /the project Bash guard is managed\b/],
    // Only the prompting check refuses the required trusted registrations beside an enabled registration awaiting review.
    ['modified second registration', report(([guard, question]) => [guard, question, {
      ...guard, key: guard.key.replace(':pre_tool_use:', ':post_tool_use:'), eventName: 'postToolUse', displayOrder: 2, trustStatus: 'modified',
    }]), /enabled registration [^\n]*:post_tool_use:0:0 is modified\b/],
    ['malformed hook row', report(([guard, question]) => [{ ...guard, async: null }, question]), /the project Bash guard differs from the required registration/],
    ['foreign project result', (root) => ({ data: [{ cwd: dirname(root), hooks: rows(root), errors: [] }] }),
      /hooks\/list did not report exactly the integration root/],
    ['app-server process failure', () => null, /app-server exited with code 1/],
  ];
  for (const [label, result, cause] of rejected) {
    const refused = fixture(result);
    const held = start(refused);
    assert.equal(held.status, 1, `${label}: ${held.stdout}${held.stderr}`);
    assert.match(held.stdout + held.stderr, cause, label);
    assert.doesNotMatch(held.stdout + held.stderr, nativeCodexIdentityRefusal, `${label}: not the responder refusal`);
    assert.doesNotMatch(held.stdout + held.stderr, /is not a native executable/, `${label}: not the file refusal`);
    const calls = callsOfInterest(refused);
    assertRead(refused, calls, label);
    assert.deepEqual(calls.slice(4), [], `${label} holds before any Herdr or GitHub mutation`);
  }
});

// new behaviour; declared failure `Codex home chooser is unavailable`
test('307 runs the Codex app-server under the account folder its switcher picks', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const chooseCodexHome = Reflect.get(await import('./coordinator.mjs'), 'chooseCodexHome');
  assert.equal(typeof chooseCodexHome, 'function', 'Codex home chooser is unavailable');

  // Wire: the switcher prints an existing account folder, which the app-server runs under and reports back.
  const { fixture, start, callsOfInterest, assertRead } = codexHookWireFixture(t);
  const parent = mkdtempSync(join(tmpdir(), 'coordinator-account-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const account = join(realpathSync(parent), 'accounts', 'codex-b');
  mkdirSync(account, { recursive: true });
  const made = fixture(undefined, { accountHome: account });
  const held = start(made);
  const calls = callsOfInterest(made);
  assertRead(made, calls, 'the switcher folder reaches the app-server', account);
  assert.equal(held.status, 1, held.stdout + held.stderr);
  assert.match(held.stdout + held.stderr, nativeCodexIdentityRefusal);
  assert.deepEqual(made.calls().filter(({ tool }) => tool === 'omarchy-agent-account-home').map(({ args }) => args), [['codex']],
    'the switcher is asked for the codex account');

  // Pure: the environment wins, then the switcher, then the default folder.
  const home = join(realpathSync(parent), 'user');
  const environment = join(realpathSync(parent), 'env', 'home');
  for (const folder of [join(home, '.codex'), environment]) mkdirSync(folder, { recursive: true });
  const spelled = `${account}/../${basename(account)}`;
  assert.equal(chooseCodexHome({ CODEX_HOME: environment }, home, () => account), environment, 'the environment wins');
  assert.equal(chooseCodexHome({ CODEX_HOME: '' }, home, () => account), account, 'an empty environment value falls to the switcher');
  assert.equal(chooseCodexHome({}, home, () => account), account, 'the switcher folder');
  assert.equal(chooseCodexHome({}, home, () => ''), join(home, '.codex'), 'an empty output is the default folder');
  assert.equal(chooseCodexHome({}, home, () => null), join(home, '.codex'), 'no switcher is the default folder');
  for (const output of ['accounts/codex-b', join(parent, 'accounts', 'missing'), spelled]) {
    assert.throws(() => chooseCodexHome({}, home, () => output),
      { message: `Codex home chooser printed ${output}, not an existing absolute folder` }, output);
  }
  assert.throws(() => chooseCodexHome({}, home, () => { throw new Error('switcher exploded'); }),
    { message: 'Codex home chooser failed: switcher exploded' });
});

// new behaviour
test('307 runs a Codex job under the physical path of its Codex home', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { chooseCodexHome } = coordinatorModule;
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-codex-home-')));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const folder = join(parent, 'accounts', 'codex-a');
  const link = join(parent, 'linked');
  const home = join(parent, 'user');
  for (const made of [folder, join(home, '.codex')]) mkdirSync(made, { recursive: true });
  symlinkSync(folder, link);
  const noSwitcher = () => null;

  assert.equal(chooseCodexHome({ CODEX_HOME: link }, home, noSwitcher), folder, 'a linked environment folder');
  assert.equal(chooseCodexHome({}, home, () => link), folder, 'a linked switcher folder');
  assert.equal(chooseCodexHome({ CODEX_HOME: `${folder}/` }, home, noSwitcher), folder, 'a trailing slash');
  assert.equal(chooseCodexHome({ CODEX_HOME: folder }, home, noSwitcher), folder, 'a physical folder');
  assert.throws(() => chooseCodexHome({ CODEX_HOME: 'relative' }, home, noSwitcher), { message: 'CODEX_HOME relative is not an absolute path' });
  const missing = join(parent, 'missing');
  assert.throws(() => chooseCodexHome({ CODEX_HOME: missing }, home, noSwitcher), { message: `Codex home ${missing} is not an existing folder` });
});

// new behaviour
test('307 refuses a Codex app-server that reports another Codex home', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest } = codexHookWireFixture(t);
  const made = fixture(undefined, { reportedCodexHome: '/elsewhere/.codex' });
  const held = start(made);
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.match(output, /app-server used Codex home \/elsewhere\/\.codex, not /);
  const methods = callsOfInterest(made).filter(({ tool }) => tool === 'codex-rpc').map(({ message }) => message.method);
  assert.ok(!methods.includes('hooks/list'), `no hook inventory is requested from it: ${methods.join(' ')}`);
});

// new behaviour
test('1126 Codex jobs require the exact trusted question hook', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report } = codexHookWireFixture(t);
  const exactQuestion = /project (?:Codex )?question hook\b/i;
  const cases = {
    trusted: fixture(),
    disabled: fixture(report(([guard, question]) => [guard, { ...question, enabled: false }])),
    missing: fixture(report(([guard]) => [guard])),
    'wrong timeout': fixture(report(([guard, question]) => [guard, { ...question, timeoutSec: 600 }])),
    untrusted: fixture(report(([guard, question]) => [guard, { ...question, trustStatus: 'untrusted' }])),
  };
  const observed = Object.fromEntries(Object.entries(cases).map(([name, made]) => {
    const held = start(made);
    const output = held.stdout + held.stderr;
    const calls = callsOfInterest(made);
    assert.equal(held.status, 1, output);
    assertRead(made, calls, name);
    assert.deepEqual(calls.slice(4), [], name + ' stops before any Herdr or GitHub mutation');
    return [name, {
      identity: nativeCodexIdentityRefusal.test(output),
      question: exactQuestion.test(output),
    }];
  }));
  const beforeIdentity = { identity: false, question: true };
  assert.deepEqual(observed, {
    trusted: { identity: true, question: false },
    disabled: beforeIdentity,
    missing: beforeIdentity,
    'wrong timeout': beforeIdentity,
    untrusted: beforeIdentity,
  });
});

// new behaviour: the PATH decoy exits 1, so a start that spawned the PATH codex would reach an app-server failure instead.
test('307 refuses a selected mise Codex that is not version-addressed before any app-server', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start } = codexHookWireFixture(t);
  const made = fixture();
  made.fake('mise', `process.stdout.write(args[0] === 'which' ? 'codex' : '');`, false);
  const held = start(made);
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.match(output, /does not match a version-addressed mise Codex installation/);
  assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
});

// What mise 2026.12.7 prints, exiting 1, for a configuration file it does not trust.
const UNTRUSTED_MISE = 'mise ERROR error parsing config file: /fixture/mise.toml\nmise ERROR Config files in /fixture/mise.toml are not trusted.\n'
  + 'Trust them with `mise trust`. See https://mise.jdx.dev/cli/trust.html for more information.\nmise ERROR Version: 2026.12.7 linux-x64 (2026-12-12)\n'
  + 'mise ERROR Run with --verbose or MISE_VERBOSE=1 for more information\n';
// What mise 2026.12.7 prints, exiting 1, for a trusted mise.toml that is not valid TOML and holds a credential.
const INVALID_MISE = 'mise WARN  Error loading settings file /fixture/mise.toml: TOML parse error at line 2, column 38\n  |\n'
  + '2 | API_TOKEN = "fixture-secret-value-123\n  |                                      ^\ninvalid basic string, expected `"`\n\n'
  + 'mise::config::parse_error\n\n  \u00d7 Invalid TOML in config file\n   \u256d\u2500[/fixture/mise.toml:2:38]\n'
  + ' 1 \u2502 [env]\n 2 \u2502 API_TOKEN = "fixture-secret-value-123\n'
  + '   \u00b7                                      \u2572\n   \u00b7                                      \u2570\u2500\u2500 invalid basic string, expected `"`\n'
  + '   \u2570\u2500\u2500\u2500\u2500\n';

// new behaviour: a mise that cannot read its configuration refuses the start with a code-owned reason, never mise's excerpt.
test("331 refuses a start whose mise cannot read its configuration with mise's reason before any Codex process", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start } = codexHookWireFixture(t);
  for (const [stderr, reason] of [[UNTRUSTED_MISE, 'mise configuration is not trusted'], [INVALID_MISE, 'mise configuration is invalid']]) {
    const made = fixture();
    made.fake('mise', `process.stderr.write(${JSON.stringify(stderr)});\nprocess.exit(1);`, false);
    const held = start(made);
    const output = held.stdout + held.stderr;
    assert.equal(held.status, 1, output);
    assert.ok(output.includes(`mise which codex failed: ${reason}`), output);
    assert.ok(!output.includes('fixture-secret-value-123'), output);
    assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
  }
});

// existing behaviour: a mise that selects no Codex falls back to the package query at the command boundary. A preload makes
// only /usr/bin/pacman unreadable, so the start never runs the machine's own pacman or Codex.
test('331 a start whose mise selects no Codex falls back to the package query instead of refusing with mise', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture } = codexHookWireFixture(t);
  const made = fixture();
  made.fake('mise', `if (args[0] === 'which') {
  process.stderr.write('mise ERROR codex is not a mise bin. Perhaps you need to install it first.\\n');
  process.exit(1);
}
process.stdout.write('[]');`);
  const preload = join(dirname(made.root), 'no-pacman.mjs');
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const lstat = fs.lstatSync;
fs.lstatSync = (path, ...args) => {
  if (path === '/usr/bin/pacman') throw Object.assign(new Error("ENOENT: no such file or directory, lstat '/usr/bin/pacman'"), { code: 'ENOENT', path });
  return lstat(path, ...args);
};
syncBuiltinESMExports();
`);
  const held = made.run(['start', '5', '--login', 'octocat'], { HC_TERMINAL_ID: 't0', NODE_OPTIONS: `--import=${preload}` });
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.ok(output.includes('mise selects none for the integration root, and package query is not trustworthy: /usr/bin/pacman is unreadable (ENOENT)'), output);
  assert.ok(!output.includes('Config files in'), output);
  assert.deepEqual(made.calls().filter(({ tool }) => tool === 'mise').map(({ args }) => args), [['which', 'codex'], ['ls', '--current', '--json', 'codex']],
    'mise is asked exactly these, in this order');
  assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
});

// new behaviour; declared failure `mise Codex reader is unavailable`
test('307 reports a mise lookup that did not finish instead of reading it as no mise Codex', async () => {
  const readMiseCodex = Reflect.get(await import('./coordinator.mjs'), 'readMiseCodex');
  assert.equal(typeof readMiseCodex, 'function', 'mise Codex reader is unavailable');

  const executable = '/fixture/mise/installs/codex/0.171.0/bin/codex';
  const asked = [];
  assert.equal(readMiseCodex((args) => (asked.push(args), ` ${executable}\n`)), executable, 'the output, trimmed');
  assert.deepEqual(asked, [['which', 'codex']]);
  assert.equal(readMiseCodex(() => '\n'), null, 'an empty output selects none');
  // The error shapes execFileSync throws: a missing program, a signal, a timeout and an oversized reply.
  const failing = (shape) => () => { throw Object.assign(new Error('Command failed: mise which codex'), shape); };
  assert.equal(readMiseCodex(failing({ code: 'ENOENT' })), null, 'no mise selects none');
  for (const [shape, cause] of /** @type {[object, string][]} */ ([
    [{ status: null, signal: 'SIGKILL' }, 'SIGKILL'],
    [{ code: 'ETIMEDOUT', signal: 'SIGKILL' }, 'SIGKILL'],
    [{ code: 'ENOBUFS' }, 'ENOBUFS'],
  ])) {
    assert.throws(() => readMiseCodex(failing(shape)), { message: `mise which codex failed: ${cause}` }, JSON.stringify(shape));
  }
});

// new behaviour
test("331 a mise lookup that cannot read its configuration refuses with mise's cause, while mise selecting no Codex falls back", async () => {
  const { readMiseCodex, selectCodex } = coordinatorModule;

  const packaged = { executable: '/usr/bin/codex', release: '0.177.4' };
  const notABin = 'mise ERROR codex is not a mise bin. Perhaps you need to install it first.\n';
  const failure = (stderr) => Object.assign(new Error('Command failed: mise'), { status: 1, stderr });
  // existing behaviour: a fake mise that records each argv it is asked and answers only two: `which codex` throws `which`;
  // `ls --current --json codex` returns `ls` or throws it when it is an Error. Any other argv throws.
  const lookup = (which, ls) => {
    const queried = [];
    const asked = [];
    const run = (args) => {
      asked.push(args);
      const answer = isDeepStrictEqual(args, ['which', 'codex']) ? which
        : isDeepStrictEqual(args, ['ls', '--current', '--json', 'codex']) ? ls : new Error(`fake mise: unexpected ${args.join(' ')}`);
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const select = () => selectCodex({ which: () => readMiseCodex(run), findRelease: () => { throw new Error('no release lookup'); },
      queryPackage: () => (queried.push('query'), packaged) });
    return { select, queried, asked };
  };

  const none = lookup(failure(notABin), '[]');
  assert.deepEqual(none.select(), packaged, 'mise selecting no Codex falls back to the package');
  assert.deepEqual(none.queried, ['query']);
  assert.deepEqual(none.asked, [['which', 'codex'], ['ls', '--current', '--json', 'codex']], 'mise is asked exactly these, in this order');

  for (const [label, which, ls, cause] of /** @type {[string, Error, string | Error, string][]} */ ([
    // new behaviour: a configuration mise does not trust, or cannot parse, refuses with a fixed reason, never mise's excerpt.
    ['configuration error', failure(UNTRUSTED_MISE), failure('same'), 'mise configuration is not trusted'],
    ['a warning before the error', failure(`mise WARN deprecated setting: experimental is ignored\n${UNTRUSTED_MISE}`), failure('same'),
      'mise configuration is not trusted'],
    ['invalid configuration with a credential', failure(INVALID_MISE), failure('same'), 'mise configuration is invalid'],
    // new behaviour: configuration text mise quotes never selects the trust reason.
    ['invalid configuration quoting the trust words', failure(INVALID_MISE.replaceAll('fixture-secret-value-123', 'Config files in /fixture/mise.toml are not trusted')),
      failure('same'), 'mise configuration is invalid'],
    // existing behaviour: any other failure keeps mise's first line.
    ['a selected Codex that is not installed', failure(notABin), '[{"version":"0.1.0","installed":false}]',
      'mise ERROR codex is not a mise bin. Perhaps you need to install it first.'],
    // existing behaviour: control and line-separator characters, a U+2028 among them, print as single spaces; only the first line stays.
    ['hostile stderr', failure('\u001b[31mmise ERROR bad\u2028fake line token=abc123\u0007\r\nsecond'), failure('same'),
      '[31mmise ERROR bad fake line token=[redacted]'],
    ['empty stderr', failure(''), failure('same'), 'exit status 1'],
  ])) {
    const refused = lookup(which, ls);
    assert.throws(refused.select, { message: `mise which codex failed: ${cause}` }, label);
    assert.deepEqual(refused.queried, [], `${label} never queries the package`);
  }
});

// new behaviour
test('1127 the start command checks the requested runtime before launching', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report } = codexHookWireFixture(t);
  const claude = wireFixture(t, { ...CARD_5_UNDERWAY,
    text: settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'codex' } }),
    hc: { 'get:t0:--json': JSON.stringify({ ...codex, address: 't0' }),
      ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) } });

  for (const flags of [['--runtime', 'unknown'], ['--runtime', 'claude', '--runtime', 'codex']]) {
    const invalid = start(claude, ...flags);
    assert.equal(invalid.status, 2, invalid.stdout + invalid.stderr);
    assert.deepEqual(claude.calls(), [], flags.join(' '));
  }

  const launched = start(claude, '--runtime', 'claude');
  assert.equal(launched.status, 0, launched.stdout + launched.stderr);
  const ran = callsOfInterest(claude).filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
  assert.equal(ran.length, 1);
  assert.equal(nativeArgv(ran[0].args).slice(1).find((word) => !/^\w+=/.test(word)), 'claude');
  assert.ok(ran[0].args.includes('herdr.tab=tbjob5'));

  const before = callsOfInterest(claude).length;
  pinGit(claude.root, 'commit', '--allow-empty', '-m', 'Unreviewed local main');
  const unreviewed = pinGit(claude.root, 'rev-parse', 'refs/heads/main');
  const denied = start(claude, '--runtime', 'claude');
  const denial = denied.stdout + denied.stderr;
  assert.equal(denied.status, 1, denial);
  assert.ok(denial.includes('local main ' + unreviewed + ' is not on origin/main'), denial);
  assert.deepEqual(callsOfInterest(claude).slice(before), [], 'unreviewed Claude workflow changes nothing');

  const untrusted = fixture(report(([guard, question]) => [{ ...guard, trustStatus: 'untrusted' }, question]),
    { parent: 'claude', openJobTab: false });
  const held = start(untrusted, '--runtime', 'codex');
  const refusal = held.stdout + held.stderr;
  assert.equal(held.status, 1, refusal);
  assert.match(refusal, /\bproject Bash guard is untrusted\b/);
  const calls = callsOfInterest(untrusted);
  assertRead(untrusted, calls, 'the requested Codex runtime reads the required registrations');
  assert.deepEqual(calls.slice(4), [], 'untrusted Codex registration changes nothing');
});

// new behaviour: an enrolled project's Codex job runs the Home's hooks, so the real start checks the Home's installed Bash
// guard against the Home's manifest and refuses a changed one before any Herdr or GitHub mutation.
test('89 refuses an enrolled Codex start on a tampered Home hook before any mutation', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, callsOfInterest } = codexHookWireFixture(t);
  const made = fixture(undefined, { parent: 'claude', home: true });
  // The Home owns the job's workflow version, which declares project-bound publication on its fetched main.
  mkdirSync(dirname(join(made.root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(made.root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(made.root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(made.root, 'commit', '-m', 'Workflow capabilities');
  pinGit(made.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(made.root, '.codex', 'hooks', 'block-unsafe-git.mjs'), 'export const tampered = true;\n');
  const held = made.run(['start', '--project', 'enrolled', '5', '--login', 'octocat', '--runtime', 'codex'], { HC_TERMINAL_ID: 't0' });
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.ok(output.includes('Codex native hook preflight failed. .codex/hooks/block-unsafe-git.mjs differs from .agents/factory-manifest.json.'), output);
  assert.deepEqual(callsOfInterest(made).filter(({ tool }) => !['codex', 'codex-rpc'].includes(tool)), [], 'a tampered Home hook changes nothing');
});

test('coordinator command starts an unfinished job through the hc on PATH under its run mark', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, main, calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) } });
  const started = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(started.status, 0, started.stdout + started.stderr);
  const hcCalls = calls().filter(({ tool }) => tool === 'hc').map(({ args }) => args[0]);
  assert.ok(hcCalls.indexOf('ls') !== -1 && hcCalls.indexOf('ls') < hcCalls.indexOf('run'), `hc ls precedes hc run: ${hcCalls}`);
  const runs = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
  assert.equal(runs.length, 1);
  const { args } = runs[0];
  const labels = Object.fromEntries(args.flatMap((word, i) => (args[i - 1] === '--label' ? [word.split('=')] : [])));
  const runStart = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
  assert.match(labels['fabraik.runstart'], runStart);
  assert.match(labels['fabraik.session'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(args[args.indexOf('--session-id') + 1], labels['fabraik.session']);
  assert.equal(labels['fabraik.card'], '5');
  assert.equal(labels['herdr.tab'], 'tbjob5');
  assert.equal(labels['fabraik.workflow'], main);
  const command = args.slice(args.indexOf('--') + 1);
  assert.deepEqual(command.slice(0, command.indexOf('claude')), ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${labels['fabraik.runstart']}`, 'PRE_APPROVED_RUN_CARD=5',
    'FABRAIK_COORDINATED_JOB=1', pinMark(root, main), 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high']);
  assert.equal(command.at(-1), JOB_PROMPT(5));
  assert.ok(args.includes('--keep'), 'the session is kept');
});

// new behaviour
test('the coordinator command honours the cap the settings command saved, refusing at 1 and starting at off', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 11's running job terminal, in the shapes `hc ls` and `hc get` give it, is seen only by the machine-wide count.
  const running = jobFixture({ spaces: [], pages: READY_BOARD() });
  running.addJob('t11', 11, 'claude', 'working');
  const listing = (terminals) => JSON.stringify({ hidden_finished: 0, machines: [], terminals });
  const { root, calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: listing([]), run: JSON.stringify({ address: 't10' }),
      'ls:--label:fabraik.role=job:--json': listing(running.terminals),
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--label:fabraik.card=5:--all:--json': listing([]),
      'get:t11:--json': JSON.stringify(running.details.t11) } });
  const XDG_CONFIG_HOME = join(dirname(root), 'config');
  const XDG_STATE_HOME = lockFolder(t);
  assert.equal(treeSettings(dirname(SCRIPTS)).herdr, true, 'the settings command runs from a tree with Herdr on');
  const save = (value) => spawnSync(process.execPath, [join(SCRIPTS, 'settings.mjs'), 'machine', `cap=${value}`],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME, XDG_STATE_HOME } });
  const start = () => run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', XDG_CONFIG_HOME, XDG_STATE_HOME });
  const runs = () => calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');

  const one = save('1');
  assert.equal(one.status, 0, one.stdout + one.stderr);
  const refused = start();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.ok((refused.stdout + refused.stderr).includes('1 of 1 running places are taken'), refused.stdout + refused.stderr);
  assert.equal(runs().length, 0);

  const off = save('off');
  assert.equal(off.status, 0, off.stdout + off.stderr);
  const started = start();
  assert.equal(started.status, 0, started.stdout + started.stderr);
  assert.equal(runs().length, 1);
});

test('coordinator command starts the job at the settings model and effort whatever its environment holds', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  const modelOf = (calls) => calls().find(({ tool, args }) => tool === 'hc' && args[0] === 'run').args.filter((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=/.test(word));

  // The settings name sonnet at high: a coordinator environment of haiku at low changes nothing.
  const named = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
  const overridden = named.run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', ANTHROPIC_MODEL: 'haiku', CLAUDE_CODE_EFFORT_LEVEL: 'low' });
  assert.equal(overridden.status, 0, overridden.stdout + overridden.stderr);
  assert.deepEqual(modelOf(named.calls), ['ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high']);

  // The settings name no coordinator and the environment holds neither variable: the default opus at medium starts.
  const bare = wireFixture(t, { ...CARD_5_UNDERWAY, hc, text: settingsText() });
  const defaulted = bare.run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(defaulted.status, 0, defaulted.stdout + defaulted.stderr);
  assert.deepEqual(modelOf(bare.calls), ['ANTHROPIC_MODEL=opus', 'CLAUDE_CODE_EFFORT_LEVEL=medium']);
});

// new behaviour
test('1159 start runs a fresh Claude job on the named model and effort and labels it', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  // The settings name sonnet at high; the named choice fable at low wins.
  const named = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
  const started = named.run(['start', '5', '--login', 'owner', '--model', 'fable', '--effort', 'low'], { HC_TERMINAL_ID: 't0' });
  assert.equal(started.status, 0, started.stdout + started.stderr);
  const { args } = named.calls().find(({ tool, args: argv }) => tool === 'hc' && argv[0] === 'run');
  assert.deepEqual(args.filter((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=/.test(word)), ['ANTHROPIC_MODEL=fable', 'CLAUDE_CODE_EFFORT_LEVEL=low']);
  const labels = args.filter((_, i) => args[i - 1] === '--label');
  assert.ok(labels.includes('fabraik.model=fable'), labels.join(' '));
  assert.ok(labels.includes('fabraik.effort=low'), labels.join(' '));
});

// new behaviour
test('1159 start refuses an unknown model or effort with its cause and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  for (const [model, effort, cause] of [
    ['opsu', 'low', 'unknown model opsu (known: opus, sonnet, haiku, fable, gpt-6-astra, gpt-6-sol, gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna, gpt-6.2-sol, gpt-6.3-astra)'],
    ['fable', 'extreme', 'unknown effort extreme (known: low, medium, high, xhigh, max)'],
  ]) {
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
    const refused = run(['start', '5', '--login', 'owner', '--model', model, '--effort', effort], { HC_TERMINAL_ID: 't0' });
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.ok(refused.stdout.includes(cause), `${cause}: ${refused.stdout}`);
    assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
  }
});

// existing behaviour
test('1159 start with only one of --model and --effort is a usage error and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  for (const choice of [['--model', 'fable'], ['--effort', 'low'], ['--runtime', 'claude', '--model', 'fable']]) {
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
    const refused = run(['start', '5', '--login', 'owner', ...choice], { HC_TERMINAL_ID: 't0' });
    assert.equal(refused.status, 2, `${choice.join(' ')}: ${refused.stdout + refused.stderr}`);
    assert.ok(refused.stderr.includes('usage: node scripts/coordinator.mjs'), `${choice.join(' ')}: ${refused.stderr}`);
    assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
  }
});

// new behaviour
test('1159 a stopped job told to carry on with a named choice says it keeps its own model and effort', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11] });
  job.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'context' });
  assert.equal(await job.start(11, { cap: () => 1, jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' } }), 0, job.lines.join('\n'));
  assert.deepEqual(job.lines.filter((line) => line.startsWith('Card 11')), [
    "Card 11's stopped job t11 was told to carry on.",
    'Card 11 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.',
  ]);
});

// new behaviour
test('1159 a model of the other runtime is refused before anything starts', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const project = space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root);
  const refuse = async (options, cause) => {
    const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), project], pages: READY_BOARD() });
    const code = await job.start(5, { git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }), [], { root }), ...options });
    assert.equal(code, 1, job.lines.join('\n'));
    assert.ok(job.lines.join('\n').includes(cause), job.lines.join('\n'));
    assert.deepEqual(job.runs(), [], 'no job is launched');
  };
  await refuse({
    checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }),
    readCodexBinding: () => null,
    runtimeOverride: 'codex',
    jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' },
  }, 'the model fable runs only a Claude Code job, not this Codex job');
  await refuse({
    runtimeOverride: 'claude',
    jobChoice: { model: 'gpt-6.1-terra', effort: 'high', runtime: 'codex' },
  }, 'the model gpt-6.1-terra runs only a Codex job, not this Claude Code job');
});

// new behaviour
test('1159 a fresh Codex job runs on the named model and effort and labels it', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const choice = { model: 'gpt-6.1-terra', effort: 'xhigh', runtime: 'codex' };
  const fresh = codexJobFixture();
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start({ jobChoice: choice }), 0, fresh.job.lines.join('\n'));
  assert.deepEqual(fresh.job.runs(), [codexJobRunArgs('t90', RUN_AT, undefined, codexExecutable, choice)]);
  assert.ok(fresh.job.lines.includes("Card 5's Codex job session fabraik-job-5 is starting in tab job 5, requesting model gpt-6.1-terra at effort xhigh: hc get fabraik-job-5 --json shows it."), fresh.job.lines.join('\n'));
});

// new behaviour
test('1159 a resumed Codex job relaunches on its recorded model and effort, not a named choice', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start({ jobChoice: { model: 'gpt-6.2-sol', effort: 'low', runtime: 'codex' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded)]);
  assert.ok(resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the stopped predecessor is removed');
  assert.ok(resumed.job.lines.includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), resumed.job.lines.join('\n'));
});

// new behaviour: a resumed Codex job's replacement that Herdr shows with no foreground is accepted on its proven native Codex
// process, proven again before its predecessor is removed, and a replacement that already exited is refused. Oracle: the
// injected process proof, which passes or throws.
test('307 resumes a Codex job whose replacement Herdr shows with no foreground on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resume = async (proof, state) => {
    const resumed = codexJobFixture(true);
    Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
    resumed.launch('t14h', 't90', KEPT_RUN, (receipt) => {
      delete resumed.job.details.t14h.foreground;
      if (state !== undefined) {
        Object.assign(resumed.job.details.t14h, { state });
        Object.assign(resumed.job.terminals.find(({ address }) => address === 't14h') ?? {}, { state });
      }
      return receipt;
    }, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    const code = await resumed.start({ proveCodexProcess: proof.prove });
    return { code, job: resumed.job, said: resumed.job.lines.join('\n') };
  };
  const removed = (job) => job.calls.some(([kind, address]) => kind === 'rm' && address === 't10');

  const proven = codexProcessProof();
  const accepted = await resume(proven);
  assert.equal(accepted.code, 0, accepted.said);
  assert.ok(removed(accepted.job), 'the stopped predecessor is removed');
  assert.ok(proven.calls.length >= 2, `the process is proven at the bind and again before the predecessor is removed: ${JSON.stringify(proven.calls)}`);
  for (const call of proven.calls) {
    assert.deepEqual(call, { address: 't14h', thread: KEPT_SESSION, codexHome: CODEX_PREFLIGHT_FIXTURE.codexHome }, JSON.stringify(proven.calls));
  }

  const changed = await resume(codexProcessProof(1));
  assert.equal(changed.code, 1, changed.said);
  assert.ok(!removed(changed.job), 'the predecessor is kept');
  assert.ok(changed.said.includes('lacks its proven native Codex process'), changed.said);

  const exited = await resume(codexProcessProof(), 'finished');
  assert.equal(exited.code, 1, exited.said);
  assert.ok(!removed(exited.job), 'the predecessor is kept');
  assert.ok(exited.said.includes('lacks its expected native Codex launch'), exited.said);
});

// new behaviour
test('307 keeps a Codex predecessor whose replacement\'s proven process changes before the predecessor is removed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  // Every proof of the replacement passes; the re-verifier each returns finds its process changed.
  const proven = [];
  const prove = ({ native }) => {
    proven.push(native?.address);
    return () => { throw new Error('the Codex job process, launch file or thread writer lock changed'); };
  };
  const code = await resumed.start({ proveCodexProcess: prove });
  const said = resumed.job.lines.join('\n');
  assert.ok(proven.includes('t14h'), `the replacement's process was proven: ${JSON.stringify(proven)}`);
  assert.equal(code, 1, said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
  assert.ok(said.includes("Card 5's Codex replacement t14h could not be confirmed: ")
    && said.includes('the Codex job process, launch file or thread writer lock changed; the previous record t10 was kept.'), said);
});

// new behaviour
test('1159 a labelled Codex job whose terminal Herdr restored as a shell resumes on its labels', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = ['/bin/bash'];
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start(), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded)]);
  assert.ok(resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the stopped predecessor is removed');
});

// new behaviour
test('307 refuses to resume a restored Codex shell under another Codex home', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const labelled = '/accounts/a';
  const restored = async (codexHome) => {
    const resumed = codexJobFixture(true);
    resumed.job.details.t10.labels['fabraik.codexhome'] = labelled;
    resumed.job.details.t10.argv = ['/bin/bash'];
    resumed.launch('t14h', 't90', KEPT_RUN);
    const code = await resumed.start({ checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, codexHome,
      executable: codexExecutable, verifyExecutable: () => {} }) });
    return { code, job: resumed.job, said: resumed.job.lines.join('\n') };
  };

  const other = await restored('/accounts/b');
  assert.equal(other.code, 1, other.said);
  assert.ok(other.said.includes('the Codex job at t10 ran under Codex home /accounts/a, not the selected /accounts/b'), other.said);
  assert.deepEqual(other.job.runs(), [], 'no job is launched');
  assert.ok(!other.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');

  const same = await restored(labelled);
  assert.equal(same.code, 0, same.said);
  assert.deepEqual(same.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION)
    .map((word) => word.replace(CODEX_PREFLIGHT_FIXTURE.codexHome, labelled))], 'the resumed job runs and is labelled under its own home');

  const fresh = codexJobFixture();
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  const [run] = fresh.job.runs();
  assert.equal(run[run.indexOf(`fabraik.codexhome=${CODEX_PREFLIGHT_FIXTURE.codexHome}`) - 1], '--label', run.join(' '));
});

// new behaviour
test('1159 a resumed Codex job given a Claude Code model keeps its own model and effort', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start({ jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded)]);
  assert.ok(resumed.job.lines.includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), resumed.job.lines.join('\n'));
});

// new behaviour
test('307 refuses a Codex replacement that does not carry its Codex home label', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { codexHome } = CODEX_PREFLIGHT_FIXTURE;
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.codexhome': codexHome, 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high', 'fabraik.codexhome': undefined });
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  assert.ok(resumed.job.lines.join('\n').includes(`the replacement at t14h does not carry the fabraik.codexhome label ${codexHome}`), resumed.job.lines.join('\n'));
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('307 a coordinator start refuses a card whose live Codex job Herdr shows with no foreground', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A labelled Codex job on its launch form, which Herdr cannot dump a foreground for, still runs its card.
  const codex = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
  codex.addJob('t71', 5, 'codex', 'working', { 'fabraik.runtime': 'codex' });
  codex.details.t71.argv = nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined, codexExecutable));
  delete codex.details.t71.foreground;
  assert.equal(await codex.start(5), 1, codex.lines.join('\n'));
  assert.match(codex.lines.join('\n'), /^Card 5 not started: .*\bt71\b.* is still running a program for it/);
  assert.deepEqual(codex.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], 'a refused start kills and runs nothing');

  // Any other live record with no foreground stays unreadable.
  const hand = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
  hand.addJob('t70', 5, 'claude');
  delete hand.details.t70.foreground;
  assert.equal(await hand.start(5), 1, hand.lines.join('\n'));
  assert.match(hand.lines.join('\n'), /^Card 5 not started: .*\bt70\b.*unreadable reply/);
  assert.deepEqual(hand.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], 'a refused start kills and runs nothing');
});

// new behaviour
test('307 a coordinator start reads a labelled Codex job with a malformed foreground as unreadable', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Only an omitted or null foreground is Herdr's no-foreground record; any other value that is no foreground is malformed.
  for (const [label, foreground, refusal] of /** @type {[string, unknown, RegExp][]} */ ([
    ['false', false, /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['0', 0, /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['an empty string', '', /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['null', null, /^Card 5 not started: .*\bt71\b.* is still running a program for it/],
  ])) {
    const codex = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
    codex.addJob('t71', 5, 'codex', 'working', { 'fabraik.runtime': 'codex' });
    codex.details.t71.argv = nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined, codexExecutable));
    codex.details.t71.foreground = foreground;
    const code = await codex.start(5);
    const said = `${label}: ${codex.lines.join('\n')}`;
    assert.equal(code, 1, said);
    assert.match(codex.lines.join('\n'), refusal, said);
    assert.deepEqual(codex.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], `${label}: a refused start kills and runs nothing`);
  }
});

// new behaviour
test('1159 a Codex replacement without its predecessor\'s model and effort labels is refused and the predecessor kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN);
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes('could not be confirmed') && said.includes("does not carry its predecessor's fabraik.model and fabraik.effort labels"), said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('1159 a Codex replacement whose effort label differs from its predecessor\'s is refused and the predecessor kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const resumed = codexJobFixture(true);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'low' });
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes('could not be confirmed') && said.includes("does not carry its predecessor's fabraik.model and fabraik.effort labels"), said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('1159 a Codex resume whose labels are not a Codex model and effort is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const labels of [
    { 'fabraik.model': 'fable', 'fabraik.effort': 'high' },
    { 'fabraik.model': 'gpt-6.1-terra' },
    { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'extreme' },
  ]) {
    const refused = codexJobFixture(true);
    Object.assign(refused.job.details.t10.labels, labels);
    refused.launch('t14h', 't90', KEPT_RUN);
    const label = JSON.stringify(labels);
    assert.equal(await refused.start(), 1, `${label}: ${refused.job.lines.join('\n')}`);
    const cause = 'fabraik.effort' in labels ? `its fabraik.model and fabraik.effort labels ${labels['fabraik.model']} and ${labels['fabraik.effort']} are not a Codex model and effort; its record was kept`
      : 'its record carries fabraik.model but no fabraik.effort; its record was kept';
    assert.ok(refused.job.lines.join('\n').includes(cause), `${label}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(refused.job.runs(), [], label);
    assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], label);
  }
});

// new behaviour
test('1159 a Codex resume whose labels disagree with its own launch arguments is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const labelled = { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' };
  const launched = { model: 'gpt-6.1-terra', effort: 'medium' };
  for (const { labels, argv, cause } of [
    { labels: labelled, argv: launched,
      cause: 'its fabraik.model and fabraik.effort labels gpt-6.1-terra and high disagree with its launch arguments gpt-6.1-terra and medium; its record was kept' },
    { labels: {}, argv: launched,
      cause: 'its launch arguments carry gpt-6.1-terra and medium but its record has no fabraik.model and fabraik.effort labels; its record was kept' },
    { labels: labelled, argv: undefined,
      cause: 'its fabraik.model and fabraik.effort labels gpt-6.1-terra and high disagree with its launch arguments, which carry none; its record was kept' },
  ]) {
    const refused = codexJobFixture(true);
    Object.assign(refused.job.details.t10.labels, labels);
    refused.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', argv));
    refused.launch('t14h', 't90', KEPT_RUN);
    assert.equal(await refused.start(), 1, `${cause}: ${refused.job.lines.join('\n')}`);
    assert.ok(refused.job.lines.join('\n').includes(cause), `${cause}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(refused.job.runs(), [], cause);
    assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
  }
});

// new behaviour
test('1159 a Codex record whose launch sets its model twice is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('--'), 0, '-m', 'gpt-6.2-sol');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = ', not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch carries its effort without -c is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('model_reasoning_effort=high') - 1, 1);
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = ', not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch carries -m without a model is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex'));
  argv.splice(argv.indexOf('--'), 0, '-m');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN);
  const cause = 'its launch arguments carry -m, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch sets its effort again in another form is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('--'), 0, '--config=model_reasoning_effort=low');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = 'its launch arguments carry -m gpt-6.1-terra -c model_reasoning_effort=high --config=model_reasoning_effort=low, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch resumes something other than its bound thread is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex'));
  argv.splice(argv.indexOf('--'), 0, 'resume', SESSION);
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN);
  const cause = `its launch arguments carry resume ${SESSION}, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept`;
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a fresh start naming only a model runs on that model\'s runtime', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  /** @type {[string, { model: string, effort: string, runtime: 'claude' | 'codex' }, string][]} */
  const cases = [
    ['claude', { model: 'gpt-6.1-terra', effort: 'high', runtime: 'codex' }, codexExecutable],
    ['codex', { model: 'fable', effort: 'medium', runtime: 'claude' }, 'claude'],
  ];
  for (const [parentRuntime, choice, executable] of cases) {
    const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root)], pages: READY_BOARD() });
    if (parentRuntime === 'codex') job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: root };
    const git = gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: parentRuntime, model: 'sonnet', effort: 'high' } }), [], { root });
    const code = await job.start(5, { git, jobChoice: choice, checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }), readCodexBinding: () => null });
    assert.equal(code, 0, `${choice.model}: ${job.lines.join('\n')}`);
    const [run] = job.runs();
    assert.ok(run, `${choice.model}: a job launched`);
    const command = nativeArgv(run);
    assert.equal(command.slice(1).find((word) => !/^\w+=/.test(word)), executable, `${choice.model}: ${run.join(' ')}`);
    const labels = run.filter((_, i) => run[i - 1] === '--label');
    assert.ok(labels.includes(`fabraik.model=${choice.model}`) && labels.includes(`fabraik.effort=${choice.effort}`), `${choice.model}: ${labels.join(' ')}`);
    if (choice.runtime === 'codex') {
      assert.ok(command.join(' ').includes(`-m ${choice.model} -c model_reasoning_effort=${choice.effort}`), command.join(' '));
    } else {
      assert.ok(command.includes(`ANTHROPIC_MODEL=${choice.model}`) && command.includes(`CLAUDE_CODE_EFFORT_LEVEL=${choice.effort}`), command.join(' '));
    }
  }
});

// new behaviour
test('1159 a legacy resume with no recoverable model and effort says it resumes on the settings', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', keptLabels(5));
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const said = job.lines.join('\n');
  assert.ok(said.includes('Card 5 started before its model and effort were recorded, so it resumes on sonnet at effort high.'), said);
});

// new behaviour
test('1159 a resumed Codex job with no recorded model and effort given a named choice says Codex chooses them', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const resumed = codexJobFixture(true);
  resumed.launch('t14h', 't90', KEPT_RUN);
  assert.equal(await resumed.start({ jobChoice: { model: 'gpt-6.2-sol', effort: 'low', runtime: 'codex' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable)]);
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes("Card 5's Codex job has no recorded model and effort, so Codex chooses them as it resumes; a named choice applies only to a job that starts fresh."), said);
  assert.ok(!said.includes('keeps the model and effort it started on'), said);
});

test('coordinator command refuses a start whose coordinator setting cannot be read, names the fault and opens nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }),
    text: settingsText({ coordinator: { model: 'sonnet', effort: 'extreme' } }) });
  const refused = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /Card 5 not started: .*coordinator\.effort/);
  assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
});

test('coordinator command refuses a job whose session cannot be resumed and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5's resume failed (S1, v); its record keeps good labels, but the fixture's home holds no transcript of its session.
  const { entry, record } = keptTerminal('t11', 5, 'finished');
  const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [entry] }), get: JSON.stringify(record), run: JSON.stringify({ address: 't20' }) } });
  const refused = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  const [, cause] = refused.stdout.trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.ok(cause, `the refusal line: ${refused.stdout}`);
  assert.match(cause, /transcript/i);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && ['kill', 'run', 'rm'].includes(args[0])), [], 'nothing is ended, launched or removed');
});

test('coordinator command resumes a session whose transcript is a regular file and refuses one that is a symbolic link', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The real transcript lookup reads {CLAUDE_CONFIG_DIR}/projects/*/{session}.jsonl; the fixture's recovered record holds only a shell.
  /** @type {[string, boolean, boolean][]} */
  const transcripts = [['a regular file', false, true], ['a symbolic link', true, false]];
  for (const [label, link, resumed] of transcripts) {
    const { entry, record } = keptTerminal('t11', 5, 'live');
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
      // Its replacement t20 carries the record's labels and local main as its workflow version.
      hc: (main) => ({ ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [entry] }), get: JSON.stringify(record),
        'get:t20:--json': JSON.stringify({ ...record, address: 't20', labels: workflowLabels(main) }), run: JSON.stringify({ address: 't20' }) }) });
    const config = mkdtempSync(join(tmpdir(), 'coordinator-config-'));
    t.after(() => rmSync(config, { recursive: true, force: true }));
    const project = join(config, 'projects', 'any-project');
    mkdirSync(project, { recursive: true });
    const transcript = join(project, `${KEPT_SESSION}.jsonl`);
    if (link) {
      writeFileSync(join(config, 'elsewhere.jsonl'), '{}\n');
      symlinkSync(join(config, 'elsewhere.jsonl'), transcript);
    } else {
      writeFileSync(transcript, '{}\n');
    }
    const started = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', CLAUDE_CONFIG_DIR: config });
    const runs = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    if (resumed) {
      assert.equal(started.status, 0, `${label}: ${started.stdout}${started.stderr}`);
      assert.equal(runs.length, 1, label);
      assert.equal(runs[0].args[runs[0].args.indexOf('--resume') + 1], KEPT_SESSION, `${label} resumes the recorded session`);
      assert.match(started.stdout, /is resuming session/, label);
    } else {
      assert.equal(started.status, 1, `${label}: ${started.stdout}${started.stderr}`);
      const [, cause] = started.stdout.trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
      assert.ok(cause, `${label} prints the refusal line: ${started.stdout}`);
      assert.match(cause, /symbolic link/i, `${label} names its cause`);
      assert.deepEqual(runs, [], `${label} launches nothing`);
    }
  }
});

test('the resume skill names the job prompt the coordinator sends', () => {
  const skill = readFileSync(join(SCRIPTS, '..', '.agents', 'skills', 'resume', 'SKILL.md'), 'utf8');
  assert.ok(skill.includes(`\`${jobPrompt('<N>')}\``), `SKILL.md names the job prompt ${jobPrompt('<N>')} in backticks`);
  const homePrompt = coordinatorModule.homeJobPrompt('<N>', '<name>');
  assert.ok(skill.includes(`\`${homePrompt}\``), `SKILL.md names the Home job prompt ${homePrompt} in backticks`);
});

// new behaviour: Windows has no /usr/bin/env, so the job tab runs the coordinator command's launch-job with the same marks and claude arguments
test('on Windows a job starts in a tab that runs the launch-job command with the job marks', async (t) => {
  const root = fabraikRepository(t);
  const project = withCoordinator(space('spproject1', 'fabraik', [['tb1', '1']], null, `${root.toUpperCase()}/`));
  const job = jobFixture({ root, spaces: [project], pages: READY_BOARD() });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
  assert.equal(await job.start(5, { platform: 'win32' }), 0, job.lines.join('\n'));
  // Git prints the profile's long name where the temporary folder may hold its 8.3 short one, and the pinned root is built from git's.
  const common = pinGit(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const pin = join(common, 'fabraik-workflow', pinGit(root, 'rev-parse', 'refs/heads/main'));
  const linux = jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root).map((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT=')
    ? `FABRAIK_WORKFLOW_ROOT=${pin}` : word);
  const env = linux.indexOf('/usr/bin/env');
  assert.deepEqual(job.runs(), [[...linux.slice(0, env), process.execPath, win32.join(pin, 'scripts', 'coordinator.mjs'), 'launch-job', ...linux.slice(env + 1)]]);
  assert.equal(job.helpPanes.size, 0);
});

// new behaviour: the Windows job tab runs the coordinator of the job's pinned workflow version, never the root's live copy
test("on Windows a pinned job's launcher runs the pinned coordinator", async (t) => {
  const root = fabraikRepository(t);
  const project = withCoordinator(space('spproject1', 'fabraik', [['tb1', '1']], null, `${root.toUpperCase()}/`));
  const job = jobFixture({ root, spaces: [project], pages: READY_BOARD() });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
  assert.equal(await job.start(5, { platform: 'win32' }), 0, job.lines.join('\n'));
  const common = pinGit(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const pin = join(common, 'fabraik-workflow', pinGit(root, 'rev-parse', 'refs/heads/main'));
  const launched = job.runs().map((run) => ({ script: run[run.indexOf('--json') + 3] }));
  assert.deepStrictEqual(launched, [{ script: win32.join(pin, 'scripts', 'coordinator.mjs') }], JSON.stringify(job.runs()));
});

test('the launch-job command starts claude with the job marks in its environment', { skip: process.platform === 'win32' && 'the fake claude is a POSIX shell script' }, (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'launch-job-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho "A=$A B=$B"\necho "args=$*"\nexit 7\n');
  chmodSync(join(bin, 'claude'), 0o755);
  const run = spawnSync(process.execPath, [COMMAND, 'launch-job', 'A=1', 'B=2', 'claude', '--x', 'y'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
  assert.equal(run.stdout, 'A=1 B=2\nargs=--x y\n', run.stderr);
  assert.equal(run.status, 7);
});

// The home coordinator runs each enrolled project from the home: the owner of every enrolled project below, its board number
// 7, and an enrolled clone whose origin reads as that owner's GitHub repository of the clone's name while fetches stay local.
// Its workflow version carries the capability marker `marker`, BOUND_CAPABILITIES unless given, or none where null. The clone is
// at `folder`, relative to the repository it is cloned from, home/projects/<name> unless given, where enrolledHome lists it.
/** @param {import('node:test').TestContext} t @param {string} name @param {string | null} [marker] @param {string} [folder] */
function enrolledRepository(t, name, marker = BOUND_CAPABILITIES, folder = join('home', 'projects', name)) {
  const clone = fabraikRepository(t, folder, marker);
  const origin = `https://github.com/${ENROLLED_OWNER}/${name}.git`;
  pinGit(clone, 'remote', 'set-url', 'origin', origin);
  pinGit(clone, 'config', `url.${clone.slice(0, -(folder.length + 1))}.insteadOf`, origin);
  return clone;
}
// The home whose projects folder holds the enrolled clones `clones`, the folder above the first's: a repository whose fetched
// main holds `settings`, listing each clone as a coordinated project of its folder's name on board 7, bound to the repository ID
// R_<folder> that homeJobFixture's GitHub gives its origin. The settings default to those jobFixture's git answers, a copy kept
// here because an enrolled start reads its coordinator model from the home. The home owns its projects' workflow version, which
// carries the capability marker `marker`, BOUND_CAPABILITIES unless given, or none where null.
/** @param {string[]} clones @param {string} [settings] @param {string | null} [marker] */
function enrolledHome(clones, settings = settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), marker = BOUND_CAPABILITIES) {
  const home = committedRoot(dirname(dirname(clones[0])), pinGit, { '.agents/factory-settings.json': settings,
    ...(marker === null ? {} : { [WORKFLOW_CAPABILITIES]: marker }) });
  const projects = clones.map((clone) => ({ name: basename(clone), path: clone, repository: `${ENROLLED_OWNER}/${basename(clone)}`,
    repositoryId: `R_${basename(clone)}`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  return home;
}
// A start of the clone `root` from `home`: the home space holds the Coordinator t0, running from the home, and an empty tab
// job 5 tbhomejob5; `project` is the clone's own space and `others` the further spaces listed between them. The clone's origin
// reads as `origin`, its enrolled GitHub repository unless given, and GitHub names that origin's repository R_<folder> as
// `nameWithOwner`, the enrolled owner's repository of the folder's name unless given.
/** @param {{ root: string, home: string, project: object, others?: object[], pages?: unknown, branches?: number[], origin?: string, nameWithOwner?: string }} options */
function homeJobFixture({ root, home, project, others = [], pages = READY_BOARD(), branches = [],
  origin = `https://github.com/${ENROLLED_OWNER}/${basename(root)}.git`, nameWithOwner = `${ENROLLED_OWNER}/${basename(root)}` }) {
  const job = jobFixture({ root, coordinatorFolder: home, pages, branches, origin, repository: { id: `R_${basename(root)}`, nameWithOwner },
    spaces: [space('sphome', 'home', [['tbhomejob5', 'job 5']], null, home), ...others, project] });
  job.details.t0.cwd = home;
  return job;
}
const runFlag = (run, flag) => run[run.indexOf(flag) + 1];
const runLabels = (run) => run.filter((_, index) => run[index - 1] === '--label');
const changingCalls = (job) => job.calls.filter(([verb]) => ['label', 'send', 'run'].includes(verb));
const repoLookups = (job) => job.tracker.log.calls.filter(([tool, verb]) => tool === 'repo' && verb === 'view').length;

// The clone `root` owing a drain: fetched main changes a shared workflow contract that local main lacks.
function oweContractDrain(root) {
  const local = pinGit(root, 'rev-parse', 'refs/heads/main');
  writeFileSync(join(root, 'scripts', 'lib', 'workflow-pin.mjs'), '// pin changed\n');
  pinGit(root, 'commit', '-am', 'Change a shared contract');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  pinGit(root, 'reset', '--hard', local);
  return local;
}
// A runner for the clone `root` that reads its refs and trees from the real repository and answers every other call, the origin
// `origin` included, as the fake git of `job` does.
const realRefsGit = (root, fake) => (args) => (args[0] === 'rev-parse' && (args.includes('--verify') || args.includes('--absolute-git-dir')) || ['ls-tree', 'cat-file'].includes(args[0])
  ? execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }) : fake(args));

// new behaviour
test('coordinator home: an enrolled start looks up its origin once and refuses an origin changed during the follow-main drain', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const fixture = (origin) => {
    const enrolled = enrolledRepository(t, 'enrolled');
    const home = enrolledHome([enrolled]);
    oweContractDrain(enrolled);
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    const fake = gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [], { root: enrolled, origin: origin ?? `https://github.com/${ENROLLED_OWNER}/enrolled.git` });
    return { enrolled, home, job, git: realRefsGit(enrolled, fake) };
  };
  // The root owes a drain that no job holds, and the origin names another repository: the start is refused with no lookup of it.
  const foreign = fixture(`https://github.com/${ENROLLED_OWNER}/renamed.git`);
  assert.equal(await foreign.job.start(5, { coordinatorRoot: foreign.home, repository, git: foreign.git }), 1, foreign.job.lines.join('\n'));
  assert.equal(repoLookups(foreign.job), 0, `repo view calls; ${foreign.job.lines.join('\n')}`);
  assert.equal(foreign.job.lines.at(-1), `Card 5 not started: the origin of ${foreign.enrolled} is ${ENROLLED_OWNER}/renamed, not the enrolled ${repository}.`);
  assert.deepEqual(changingCalls(foreign.job), [], 'no label, send or run');
  // With the enrolled origin and a retained job pinned to the home's local main, which the home's fetched main changes a
  // shared contract of, the drain still pauses the start.
  const held = fixture(undefined);
  const homeLocal = pinGit(held.home, 'rev-parse', 'refs/heads/main');
  mkdirSync(join(held.home, '.claude'), { recursive: true });
  writeFileSync(join(held.home, '.claude', 'settings.json'), '{}\n');
  pinGit(held.home, 'add', '.claude/settings.json');
  pinGit(held.home, 'commit', '-m', 'Change a shared contract');
  pinGit(held.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  pinGit(held.home, 'reset', '--hard', homeLocal);
  addRetained(held.job, 't11', retainedArgv([pinMark(held.home, homeLocal)]), { ...workflowLabels(homeLocal), 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' });
  assert.equal(await held.job.start(6, { coordinatorRoot: held.home, repository, git: held.git }), 1, held.job.lines.join('\n'));
  assert.ok(held.job.lines.at(-1)?.includes(FRESH_STARTS_PAUSE), held.job.lines.join('\n'));
  // A delivery state in a scratch folder, so the drain's lane read touches nothing of the host's.
  const scratchDelivery = () => {
    const world = deliveryWorld(t);
    return { platform: 'linux', accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir };
  };
  // With the enrolled origin and no job holding the drain, the drain reaches the clear delivery lane: the origin is looked up
  // once, the job launches bound to that lookup's repository id, and the open-draft read names the enrolled repository.
  const clear = fixture(undefined);
  assert.equal(await clear.job.start(5, { coordinatorRoot: clear.home, repository, git: clear.git, deliveryState: scratchDelivery() }), 0, clear.job.lines.join('\n'));
  assert.equal(repoLookups(clear.job), 1, `repo view calls; ${clear.job.lines.join('\n')}`);
  const { id } = JSON.parse(clear.job.tracker.options.rawGh(['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', `https://github.com/${repository}.git`]));
  const [run, ...more] = clear.job.runs();
  assert.deepEqual(more, [], clear.job.lines.join('\n'));
  const launched = run.slice(run.indexOf('--json') + 2);
  assert.deepEqual(launched.filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), [`PRE_APPROVED_RUN_REPO=${id}`], launched.join(' '));
  assert.deepEqual(runLabels(run).filter((label) => label.startsWith('fabraik.repository=')), [`fabraik.repository=${id}`], run.join(' '));
  const draftReads = clear.job.tracker.log.calls.filter(([tool, verb]) => tool === 'pr' && verb === 'list');
  assert.notEqual(draftReads.length, 0, 'the open draft pull requests are read');
  for (const read of draftReads) assert.equal(read[read.indexOf('--repo') + 1], `github.com/${repository}`, read.join(' '));
  // The effective origin switches to another repository at the drain's first Herdr call and stays switched: the start is
  // refused after the drain, with no lookup of the new origin and nothing labelled, sent or run.
  const changed = fixture(undefined);
  let switched = false;
  const git = (args) => (switched && args[0] === 'remote' && args[1] === 'get-url' ? `https://github.com/${ENROLLED_OWNER}/foreign.git\n` : changed.git(args));
  const herdrApp = (args) => {
    if (repoLookups(changed.job) > 0) switched = true;
    return changed.job.herdrApp(args);
  };
  assert.equal(await changed.job.start(5, { coordinatorRoot: changed.home, repository, git, herdrApp, deliveryState: scratchDelivery() }), 1, changed.job.lines.join('\n'));
  assert.equal(repoLookups(changed.job), 1, `repo view calls; ${changed.job.lines.join('\n')}`);
  assert.ok(!changed.job.tracker.log.calls.some(([tool, verb, ...rest]) => tool === 'repo' && verb === 'view' && rest.some((arg) => arg.includes('foreign'))), 'no lookup of the changed origin');
  assert.equal(changed.job.lines.at(-1), `Card 5 not started: the origin of ${changed.enrolled} changed while the workflow drain was read; nothing was started.`);
  assert.deepEqual(changingCalls(changed.job), [], 'no label, send or run');
  // GitHub names the enrolled repository but with an id longer than delivery accepts: the start is refused as delivery
  // would refuse it, before any drain or launch.
  const malformed = fixture(undefined);
  const longId = (args) => {
    const reply = malformed.job.tracker.options.rawGh(args);
    return args[0] === 'repo' && args[1] === 'view' ? JSON.stringify({ ...JSON.parse(reply), id: 'R'.repeat(257) }) : reply;
  };
  assert.equal(await malformed.job.start(5, { coordinatorRoot: malformed.home, repository, git: malformed.git, rawGh: longId, deliveryState: scratchDelivery() }), 1, malformed.job.lines.join('\n'));
  assert.deepEqual(changingCalls(malformed.job), [], 'no label, send or run');
  assert.deepEqual(malformed.job.runs(), [], malformed.job.lines.join('\n'));
  assert.equal(malformed.job.lines.at(-1), `Card 5 not started: GitHub did not return a usable repository identity for the origin of ${malformed.enrolled}.`);
  // A delivery readiness record in the lane of the verified repository id holds the start: the drain reads the project's own lane.
  const own = fixture(undefined);
  const ownState = scratchDelivery();
  const ownLane = join(ownState.lockRoot, createHash('sha256').update(id).digest('hex'));
  mkdirSync(ownLane, { mode: 0o700 });
  writeFileSync(join(ownLane, 'ready.json'), JSON.stringify({}), { mode: 0o600 });
  assert.equal(await own.job.start(5, { coordinatorRoot: own.home, repository, git: own.git, deliveryState: ownState }), 1, own.job.lines.join('\n'));
  assert.deepEqual(changingCalls(own.job), [], 'no label, send or run');
  assert.ok(own.job.lines.at(-1)?.includes('a delivery readiness record must drain before a shared contract changes.'), own.job.lines.join('\n'));
  // The effective origin cannot be read after the drain: the start is refused as unreadable, not as changed.
  const unreadable = fixture(undefined);
  let failing = false;
  const unreadableGit = (args) => {
    if (failing && args[0] === 'remote' && args[1] === 'get-url') throw new Error('fatal: not a git repository');
    return unreadable.git(args);
  };
  const failingHerdr = (args) => {
    if (repoLookups(unreadable.job) > 0) failing = true;
    return unreadable.job.herdrApp(args);
  };
  assert.equal(await unreadable.job.start(5, { coordinatorRoot: unreadable.home, repository, git: unreadableGit, herdrApp: failingHerdr, deliveryState: scratchDelivery() }), 1, unreadable.job.lines.join('\n'));
  assert.equal(repoLookups(unreadable.job), 1, `repo view calls; ${unreadable.job.lines.join('\n')}`);
  assert.deepEqual(changingCalls(unreadable.job), [], 'no label, send or run');
  assert.equal(unreadable.job.lines.at(-1), `Card 5 not started: the origin of ${unreadable.enrolled} could not be read after the workflow drain; nothing was started.`);
});

// new behaviour
test("coordinator home: two enrolled projects each start card 5 under the home's coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  // The second clone moves beside the first, into the one home's projects folder; its fetches still reach its own source.
  const second = join(dirname(enrolled), 'second');
  renameSync(enrolledRepository(t, 'second'), second);
  const home = enrolledHome([enrolled, second]);
  const first = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  // The second start also lists the first project's live job 5, in the first project's own space.
  const next = homeJobFixture({ root: second, home, project: space('spsecond', 'second', [['tbprojjob5', 'job 5']], null, second),
    others: [space('spenrolled', 'enrolled', [['tbfirstjob5', 'job 5']], null, enrolled)] });
  next.addJob('t20', 5, 'claude', 'working', { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbfirstjob5' });
  Object.assign(next.terminals[0], { name: 'enrolled-job-5', cwd: enrolled });
  next.details.t20.name = 'enrolled-job-5';
  next.launch = { code: 0, stdout: JSON.stringify({ address: 't21' }), stderr: '' };
  const bound = [];
  for (const { job, root, projectSpace, name } of [{ job: first, root: enrolled, projectSpace: 'spenrolled', name: 'enrolled-job-5' },
    { job: next, root: second, projectSpace: 'spsecond', name: 'second-job-5' }]) {
    assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/${basename(root)}` }), 0, `${name}: ${job.lines.join('\n')}`);
    const runs = job.runs();
    assert.equal(runs.length, 1, name);
    const [run] = runs;
    assert.equal(runFlag(run, '--parent'), 't0', name);
    assert.equal(runFlag(run, '--name'), name);
    assert.equal(runFlag(run, '--cwd'), home, name);
    const labels = runLabels(run);
    for (const label of [`herdr.space=${projectSpace}`, 'herdr.tab=tbprojjob5', `fabraik.space=${projectSpace}`, 'fabraik.card=5']) {
      assert.ok(labels.includes(label), `${name}: ${label} in ${labels.join(' ')}`);
    }
    assert.ok(!job.app.some((args) => args[1] === 'tab.new'), `${name}: the project's open tab job 5 is reused`);
    // The job is bound to its own project's repository id, in its launch environment and on its record.
    const id = `R_${basename(root)}`;
    const launched = run.slice(run.indexOf('--json') + 2);
    assert.deepEqual(launched.filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), [`PRE_APPROVED_RUN_REPO=${id}`], `${name}: ${launched.join(' ')}`);
    assert.deepEqual(labels.filter((label) => label.startsWith('fabraik.repository=')), [`fabraik.repository=${id}`], `${name}: ${labels.join(' ')}`);
    bound.push(id);
  }
  assert.notEqual(bound[0], bound[1], 'each project binds its own repository id');
});

// new behaviour
test('coordinator home: an enrolled start refuses an origin that is not the enrolled github.com repository and a workflow version without project-bound publication', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  // The clone's raw config names the enrolled repository throughout; the effective origin is what the fake git prints.
  for (const { label, marker, origin, nameWithOwner, lookups, refusal } of [
    { label: 'an effective origin on another host', origin: `https://gitlab.com/${repository}.git`, lookups: 0,
      refusal: () => 'Card 5 not started: Delivery stopped: the origin is not an explicit github.com repository.' },
    { label: 'an effective github.com origin carrying credentials', origin: `https://user:token@github.com/${repository}.git`, lookups: 0,
      refusal: () => 'Card 5 not started: admission origin must not contain credentials' },
    { label: 'a GitHub repository of another name', nameWithOwner: `${ENROLLED_OWNER}/other`, lookups: 1,
      refusal: (root) => `Card 5 not started: the origin of ${root} is ${repository} on GitHub as ${ENROLLED_OWNER}/other, not the enrolled ${repository}.` },
    { label: 'an origin naming another repository that GitHub redirects to the enrolled one', origin: `https://github.com/${ENROLLED_OWNER}/renamed.git`, lookups: 0,
      refusal: (root) => `Card 5 not started: the origin of ${root} is ${ENROLLED_OWNER}/renamed, not the enrolled ${repository}.` },
    { label: 'a workflow version without the marker', marker: null,
      refusal: (root, home) => `Card 5 not started: its workflow version ${pinGit(home, 'rev-parse', 'refs/heads/main')} predates project-bound publication.` },
  ]) {
    const enrolled = enrolledRepository(t, 'enrolled');
    const home = enrolledHome([enrolled], undefined, marker);
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
      origin, nameWithOwner });
    const status = await job.start(5, { coordinatorRoot: home, repository });
    if (lookups !== undefined) assert.equal(repoLookups(job), lookups, `${label}: repo view calls; ${job.lines.join('\n')}`);
    assert.equal(status, 1, `${label}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.at(-1), refusal(enrolled, home), label);
    assert.deepEqual(changingCalls(job), [], `${label}: no label, send or run`);
  }
  // The enrolled effective origin is looked up exactly once and starts the card.
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository }), 0, job.lines.join('\n'));
  assert.equal(repoLookups(job), 1, 'the enrolled origin makes one repo view call');
});

// new behaviour
test('coordinator home: an enrolled recorded session resumes only under its recorded repository binding', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const refusal = (bound) => `Card 5's session ${KEPT_SESSION} could not be resumed: its record is bound to ${bound}, not ${repository} (R_enrolled); `
    + 'nothing was started. hc rm t11 lets start begin card 5 afresh.';
  const unconfirmed = (carried) => `Card 5's session ${KEPT_SESSION} could not be resumed: its replacement t20 carries fabraik.repository ${carried}, not R_enrolled; the replacement was removed, and the old record t11 is kept, so start 5 tries again.`;
  for (const { label, binding, second, replacementBinding = 'R_enrolled', replaced, refused } of [
    { label: 'another repository id', binding: 'R_old', refused: refusal('R_old') },
    { label: 'no repository label', binding: undefined, refused: refusal('no repository') },
    { label: 'records carrying different repository ids', binding: 'R_enrolled', second: 'R_old',
      refused: `Card 5's session ${KEPT_SESSION} could not be resumed: its records carry different fabraik.repository labels; nothing was started. hc rm t11 and hc rm t12 lets start begin card 5 as a new session.` },
    { label: 'a replacement whose read-back omits the repository label', binding: 'R_enrolled', replacementBinding: null, replaced: true, refused: unconfirmed('undefined') },
    { label: 'a replacement whose read-back carries another repository id', binding: 'R_enrolled', replacementBinding: 'R_old', replaced: true, refused: unconfirmed('R_old') },
    { label: 'the enrolled repository id', binding: 'R_enrolled', refused: undefined },
  ]) {
    // Card 5's finished job of the enrolled project, kept in its tab job 5 with its session, run start and binding.
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
    const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
    addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, ...(binding === undefined ? {} : { 'fabraik.repository': binding }) });
    if (second) addKept(job, 't12', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': second });
    Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
    for (const address of second ? ['t11', 't12'] : ['t11']) Object.assign(job.details[address], { cwd: enrolled, name: 'enrolled-job-5' });
    launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, ...(replacementBinding === null ? {} : { 'fabraik.repository': replacementBinding }) });
    const status = await job.start(5, { coordinatorRoot: home, repository, ...resumeOptions('file') });
    const said = `${label}: ${job.lines.join('\n')}`;
    if (refused) {
      assert.equal(status, 1, said);
      assert.equal(job.lines.at(-1), refused, said);
      const changes = job.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb));
      if (replaced) {
        assert.deepEqual(changes.map(([verb, address]) => (verb === 'run' ? verb : `${verb} ${address}`)), ['run', 'kill t20', 'rm t20'], `${label}: only the replacement is removed`);
        assert.ok(job.details.t11, `${label}: the old record stays`);
      } else {
        assert.deepEqual(changes, [], `${label}: nothing is started or removed`);
      }
    } else {
      assert.equal(status, 0, said);
      const [run, ...more] = job.runs();
      assert.deepEqual(more, [], said);
      assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), `${label}: ${run.join(' ')}`);
      assert.deepEqual(run.slice(run.indexOf('--json') + 2).filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), ['PRE_APPROVED_RUN_REPO=R_enrolled'], `${label}: ${run.join(' ')}`);
      assert.ok(runLabels(run).includes('fabraik.repository=R_enrolled'), `${label}: ${run.join(' ')}`);
    }
  }
  // A live stopped job is continued only under the verified repository id.
  for (const { label, binding } of [
    { label: 'a stopped job bound to another repository id', binding: 'R_old' },
    { label: 'a stopped job with no repository label', binding: undefined },
    { label: 'a stopped job bound to the enrolled repository id', binding: 'R_enrolled' },
  ]) {
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
      pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5] });
    job.addJob('t15', 5, 'claude', 'done', { 'fabraik.stopped': 'overload', 'fabraik.space': 'spenrolled', ...(binding === undefined ? {} : { 'fabraik.repository': binding }) });
    Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
    Object.assign(job.details.t15, { cwd: enrolled, name: 'enrolled-job-5' });
    const status = await job.start(5, { coordinatorRoot: home, repository });
    const said = `${label}: ${job.lines.join('\n')}`;
    const carried = job.calls.filter(([verb]) => ['label', 'send'].includes(verb));
    if (binding === 'R_enrolled') {
      assert.equal(status, 0, said);
      assert.deepEqual(carried, [['label', 't15', 'fabraik.stopped='], ['send', 't15', 'Carry on with card #5.']], said);
    } else {
      assert.deepEqual(carried, [], `${label}: no label cleared and no carry-on sent`);
      assert.equal(status, 1, said);
      assert.equal(job.details.t15.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
    }
  }
});

// existing behaviour: resuming an unfinished job reads no card kinds, so a coordinated entry recording none still resumes.
test('coordinator home: an unfinished enrolled job resumes though its coordinated entry records no card kinds', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  // Card 5's finished job of the enrolled project, kept in its tab job 5 with its session, run start and binding.
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  const status = await job.start(5, { coordinatorRoot: home, repository, ...resumeOptions('file'),
    cardKinds: localHomeProject({ home, name: 'enrolled' }).cardKinds });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), run.join(' '));
  assert.deepEqual(run.slice(run.indexOf('--json') + 2).filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), ['PRE_APPROVED_RUN_REPO=R_enrolled'], run.join(' '));
  assert.ok(runLabels(run).includes('fabraik.repository=R_enrolled'), run.join(' '));
});

// new behaviour
test("coordinator home: start refuses while the project's own space still runs a Coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const project = withCoordinator(space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), ['t7']);
  project.tabs = project.tabs.map((tab) => (tab.name === 'Coordinator' ? { ...tab, id: 'tbownc' } : tab));
  const job = homeJobFixture({ root: enrolled, home, project });
  job.details.t7 = { ...liveRecord({ pid: 107, foregroundPid: 108 }), address: 't7', cwd: enrolled };
  assert.equal(await job.start(5, { coordinatorRoot: home }), 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    `Card 5 not started: ${enrolled} is coordinated from the home, but its own space spenrolled still runs a Coordinator; close it first.`);
  assert.deepEqual(changingCalls(job), []);
});

// new behaviour
test("coordinator home: an enrolled project's notes forwarder runs the home's copy under its own name", async () => {
  const home = '/srv/projects/home';
  /** @type {Record<string, string>} */
  const roots = { spenrolled: '/srv/projects/enrolled', spsecond: '/srv/projects/second' };
  // A forward for the project of space `id` from the home's Coordinator t1, whose spaces hold an earlier coordinator's live job
  // in each project space `jobs` names, and the finished forwarders of t1 `forwarders` names.
  /** @param {string} id @param {{ jobs?: string[], forwarders?: { address: string, space: string, tab: string }[] }} options */
  const forwardFor = (id, { jobs = [], forwarders = [] }) => {
    const fixture = jobFixture({ root: roots[id], coordinatorFolder: home, pages: READY_BOARD(), spaces: [space('sphome', 'home', [['tbhome1', '1']], null, home),
      space('spenrolled', 'enrolled', [['tbenrolled1', '1']], null, roots.spenrolled),
      space('spsecond', 'second', forwarders.length ? [['tbsecond1', '1'], ['tbsecondnotes', 'job notes']] : [['tbsecond1', '1']], null, roots.spsecond)] });
    const { t0: coordinatorRecord } = fixture.details;
    delete fixture.details.t0;
    fixture.details.t1 = { ...coordinatorRecord, address: 't1', cwd: home };
    fixture.coordinatorAddresses = ['t1'];
    jobs.forEach((jobSpace, index) => {
      const address = `t${5 + index}`;
      fixture.addJob(address, 42 + index, 'claude', 'working', { 'fabraik.space': jobSpace });
      Object.assign(fixture.terminals[fixture.terminals.length - 1], { parent: 't3', cwd: roots[jobSpace] });
      Object.assign(fixture.details[address], { parent: 't3', status_ms: 100 });
    });
    for (const { address, space: forwarderSpace, tab } of forwarders) {
      const name = `t1-notes-${forwarderSpace.slice(2)}`;
      fixture.terminals.push({ address, name, parent: 't1', state: 'finished', exit_code: 0, reason: 'exited' });
      fixture.details[address] = { address, name, state: 'finished', parent: 't1', pid: 300, argv: [process.execPath], foreground: { name: 'node', pid: 300 },
        created_ms: 1795090122648, status: null, exit_code: 0, reason: 'exited',
        labels: { 'fabraik.role': 'forwarder', 'fabraik.space': forwarderSpace, 'herdr.tab': tab } };
    }
    fixture.details.t10 = forwardWatcherRecord('t10', 't1', home, id, ['forward-watch', '--coordinator', 't1', '--space', id]);
    fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
    return fixture;
  };

  // One parent starts a forwarder for each project, with distinct names and the home's checkout.
  for (const [id, key, name] of [['spenrolled', 'enrolled', 'watch-eacd2eb81a3869882b1681e593'],
    ['spsecond', 'second', 'watch-9c73a985385691f7dc7b641ad6']]) {
    const fixture = forwardFor(id, { jobs: ['spenrolled', 'spsecond'] });
    assert.equal(await fixture.forward({ parent: 't1', coordinatorRoot: home, project: key }), 0, `${key}: ${fixture.lines.join('\n')}`);
    const created = fixture.app.filter(([, command]) => command === 'tab.new');
    assert.deepEqual(created.map((args) => flagsOf(args).space), [id], `${key}: the job notes tab opens in the project's space`);
    assert.deepEqual(fixture.runs(), [['run', '--bg', '--parent', 't1', '--name', name, '--cwd', home,
      '--label', `herdr.space=${id}`, '--label', 'herdr.tab=tb-job-notes', '--label', 'fabraik.role=forwarder', '--label', `fabraik.space=${id}`,
      '--json', '--', process.execPath, join(home, 'scripts', 'coordinator.mjs'), 'forward-watch', '--project', key, '--coordinator', 't1', '--space', id]], key);
  }

  // The finished record is removed in its own scope and the new watcher reuses its tab.
  const finished = forwardFor('spsecond', { forwarders: [{ address: 't8', space: 'spsecond', tab: 'tbsecondnotes' },
    { address: 't7', space: 'spenrolled', tab: 'tbenrollednotes' }] });
  assert.equal(await finished.forward({ parent: 't1', coordinatorRoot: home, project: 'second' }), 0, finished.lines.join('\n'));
  assert.deepEqual(finished.calls.filter(([verb]) => verb === 'rm'), [['rm', 't8']]);
  assert.deepEqual(finished.app.filter(([, command]) => command === 'tab.close' || command === 'tab.new'), []);
  assert.equal(finished.runs().length, 1);
  assert.ok(finished.runs()[0].includes('herdr.tab=tbsecondnotes'));
  assert.ok(finished.details.t7, 'the enrolled project retains its unrelated finished watcher');
});

// new behaviour
test('coordinator home: a Codex job for an enrolled project is refused before any label, send or run', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const refusal = 'Card 5 not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.';
  const project = () => space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled);
  const settings = settingsText({ runtimes: ['claude', 'codex'] });
  /** @param {ReturnType<typeof homeJobFixture>} job @param {number[]} branches @param {Record<string, unknown>} options */
  const startFrom = async (job, branches, options) => {
    const hooks = [];
    const status = await job.start(5, { coordinatorRoot: home, git: gitFor(settings, [], { root: enrolled, branches }),
      checkCodexHooks: async () => {
        hooks.push('checked');
        return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
      },
      readCodexBinding: () => null, platform: 'darwin', ...options });
    return { status, hooks };
  };

  // A fresh start that asks for Codex.
  const fresh = homeJobFixture({ root: enrolled, home, project: project() });
  const freshly = await startFrom(fresh, [], { runtimeOverride: 'codex' });
  assert.equal(freshly.status, 1, fresh.lines.join('\n'));
  assert.equal(fresh.lines.at(-1), refusal);
  assert.deepEqual(changingCalls(fresh), [], 'a fresh Codex choice');
  assert.deepEqual(freshly.hooks, [], 'a fresh Codex choice checks no Codex hooks');

  // A retained stopped Codex job of card 5, which the stopped branch would label and tell to carry on.
  const stopped = homeJobFixture({ root: enrolled, home, project: project(), pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5] });
  stopped.addJob('t15', 5, 'codex', 'done', { 'fabraik.stopped': 'overload', 'fabraik.space': 'spenrolled', 'fabraik.runtime': 'codex' });
  Object.assign(stopped.terminals[0], { agent: 'codex', cwd: enrolled, name: 'enrolled-job-5' });
  const record = stopped.details.t15;
  Object.assign(record, { name: 'enrolled-job-5', cwd: enrolled, argv: nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined)),
    foreground: { name: 'codex', pid: record.pid, argv: [codexExecutable, '--no-daemon'], cwd: enrolled }, status: { app: 'codex', state: 'done' } });
  const retained = await startFrom(stopped, [5], {});
  assert.equal(retained.status, 1, stopped.lines.join('\n'));
  assert.equal(stopped.lines.at(-1), refusal);
  assert.deepEqual(changingCalls(stopped), [], 'a retained stopped Codex job');
  assert.deepEqual(retained.hooks, [], 'a retained stopped Codex job checks no Codex hooks');
  assert.equal(record.labels['fabraik.stopped'], 'overload', 'the stop marker stays');
});

// new behaviour: on Linux an enrolled project's Codex job runs from the Home, whose trusted hooks it loads: it is launched at
// the Home root, bound to the project's repository and pinned to the Home's reviewed commit in the Home's store.
test('coordinator home: a Linux Codex job for an enrolled project launches at the Home root bound to its repository and Home pin', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled], settingsText({ runtimes: ['claude', 'codex'], coordinator: { model: 'sonnet', effort: 'high' } }));
  const homeMain = pinGit(home, 'rev-parse', 'refs/heads/main');
  assert.notEqual(homeMain, pinGit(enrolled, 'rev-parse', 'refs/heads/main'), 'the Home and the clone pin different commits');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  const hookRoots = [];
  const status = await job.start(5, { coordinatorRoot: home, repository, runtimeOverride: 'codex', platform: 'linux',
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` }),
    checkCodexHooks: async ({ root }) => {
      hookRoots.push(root);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: () => null });
  assert.equal(status, 0, job.lines.join('\n'));
  assert.deepEqual(hookRoots, [home], 'the Home root\'s hooks are the ones checked');
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.equal(runFlag(run, '--cwd'), home, run.join(' '));
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const launched = run.slice(run.indexOf('--json') + 2);
  assert.deepEqual(launched.slice(0, launched.indexOf(codexExecutable)), ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`,
    'PRE_APPROVED_RUN_CARD=5', 'PRE_APPROVED_RUN_REPO=R_enrolled', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`, `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`], run.join(' '));
  const labels = runLabels(run);
  for (const label of ['herdr.space=spenrolled', 'herdr.tab=tbprojjob5', 'fabraik.runtime=codex', 'fabraik.repository=R_enrolled', `fabraik.workflow=${homeMain}`]) {
    assert.ok(labels.includes(label), `${label} in ${labels.join(' ')}`);
  }
  assert.ok(run.at(-1).includes('Run the resume skill for card #5 of the Home project enrolled as a Herdr job, from the Home root.'), run.at(-1));
});

// Card 5's retained Codex job of an enrolled project `enrolled`, launched at the Home root by the Home Coordinator t1 into the
// project's tab job 5 and pinned to the Home's main: its record t11, finished with the retained argv `argv`, its full enrolled
// launch unless given, or with `live` a live Codex stopped for overload on that launch; and its version 2 binding to the thread
// 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at the Home root, kept by address in `receipts`. As the real reader, a binding is found
// only at the root it was written for. The roster lists t11 in the project's tab `tab`, job 5 tbprojjob5 unless given,
// whatever its labels say, or in no tab when `tab` is null. `jobTab` is the id of the roster's tab named job 5, tbprojjob5 unless
// given, or null for none; t11 is listed in the job 5 tab when `tab` is it, and otherwise in a tab named scratch. Every tab lists
// its terminals, none beyond t11, and `unreadableTab` adds a tab tbunread that lists none, as a Herdr that cannot read it
// would. A launch makes the replacement t20, live Codex in the launch folder with that launch's labels and argv, bound at the
// Home root to the same thread in the tab its herdr.tab label names. `branches` and `pages` are the clone's job branches and the
// board; `store` is the Home's workflow store and `project` the roster's space.
/** @param {import('node:test').TestContext} t @param {{ argv?: string[], live?: boolean, tab?: string | null, jobTab?: string | null, unreadableTab?: boolean, branches?: number[], pages?: unknown }} [options] */
function enrolledCodexJob(t, { argv, live = false, tab = 'tbprojjob5', jobTab = 'tbprojjob5', unreadableTab = false, branches = [5], pages } = {}) {
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled], settingsText({ runtimes: ['claude', 'codex'], coordinator: { model: 'sonnet', effort: 'high' } }));
  const homeMain = pinGit(home, 'rev-parse', 'refs/heads/main');
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const marks = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'PRE_APPROVED_RUN_REPO=R_enrolled',
    'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`, `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`];
  const tabs = /** @type {[string, string][]} */ ([...(jobTab === null ? [] : [[jobTab, 'job 5']]), ...(tab === null || tab === jobTab ? [] : [[tab, 'scratch']])]);
  const project = space('spenrolled', 'enrolled', tabs, null, enrolled);
  project.tabs = project.tabs.map((entry) => ({ ...entry, terminals: entry.id === tab ? [{ terminal: 't11', pane: 'p-t11' }] : [] }));
  if (unreadableTab) project.tabs.push({ id: 'tbunread', name: 'scratch' });
  const job = homeJobFixture({ root: enrolled, home, project, branches, ...(pages === undefined ? {} : { pages }) });
  // A real bind record names its Coordinator by a local terminal address, which t0 is not, so the Home Coordinator here is t1.
  job.coordinatorAddresses = ['t1'];
  job.details.t1 = { ...job.details.t0, address: 't1' };
  delete job.details.t0;
  const binding = (address, terminalCreatedMs, tabId = 'tbprojjob5') => ({ version: 2, root: home, projectRoot: enrolled, repositoryId: 'R_enrolled', card: 5,
    runStart: KEPT_RUN, terminalAddress: address, terminalCreatedMs, parentAddress: 't1', threadId: '9cfca99b-cf2b-447c-a7c8-bfca98b32db7',
    spaceId: 'spenrolled', tabId, workflow: homeMain });
  const kept = { address: 't11', agent: 'codex', cwd: home, name: 'enrolled-job-5', parent: 't1', state: live ? 'live' : 'finished' };
  const launch = argv ?? [...marks, codexExecutable, '--no-daemon', '--enable', 'default_mode_request_user_input', '--', CODEX_JOB_PROMPT(5)];
  job.terminals.push(kept);
  job.details.t11 = { ...kept, keep: true, created_ms: 1795090122659, pid: codex.pid, argv: launch,
    ...(live ? { foreground: { name: 'codex', pid: codex.pid, argv: launch, cwd: home }, status: { app: 'codex', state: 'done' } } : { status: null }),
    labels: { 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5', 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': '5',
      'fabraik.runtime': 'codex', 'fabraik.runstart': KEPT_RUN, 'fabraik.repository': 'R_enrolled', 'fabraik.workflow': homeMain,
      ...(live ? { 'fabraik.stopped': 'overload' } : {}) } };
  const receipts = new Map([['t11', binding('t11', 1795090122659)]]);
  job.launch = { code: 0, stdout: JSON.stringify({ address: 't20' }), stderr: '' };
  const hc = async (args) => {
    const reply = await job.hc(args);
    if (args[0] === 'run' && reply.code === 0) {
      const created = 1795090122700;
      const launched = { address: 't20', agent: 'codex', cwd: runFlag(args, '--cwd'), name: runFlag(args, '--name'), parent: runFlag(args, '--parent'), state: 'live' };
      job.terminals.push(launched);
      job.details.t20 = { ...launched, keep: true, created_ms: created, pid: codex.pid, argv: nativeArgv(args),
        labels: Object.fromEntries(runLabels(args).map((label) => [label.slice(0, label.indexOf('=')), label.slice(label.indexOf('=') + 1)])),
        foreground: { name: 'codex', pid: codex.pid, argv: nativeArgv(args), cwd: launched.cwd }, status: { app: 'codex', state: 'working' } };
      receipts.set('t20', binding('t20', created, job.details.t20.labels['herdr.tab']));
    }
    return reply;
  };
  const hookRoots = [];
  const bindingRoots = [];
  /** @param {Record<string, unknown>} [options] */
  const start = (options = {}) => job.start(5, { coordinatorRoot: home, repository, platform: 'linux', parent: 't1', hc,
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches, origin: `https://github.com/${repository}.git` }),
    checkCodexHooks: async ({ root }) => {
      hookRoots.push(root);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: ({ root, address }) => {
      bindingRoots.push(root);
      return root === home ? receipts.get(address) ?? null : null;
    },
    proveCodexProcess: codexProcessProof().prove,
    ...options });
  return { home, enrolled, homeMain, marks, store: join(homeCommonDir, STORE), job, project, receipts, start, hookRoots, bindingRoots };
}

// new behaviour: the launch carries the preflight's Codex home before the executable, a recorded launch under another account is
// refused, and a launch recorded before the word existed is still recognized.
test("307 launches a Codex job under the preflight's Codex home and still recognizes an older launch", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const home = `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`;

  const fresh = codexJobFixture();
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  const launched = nativeArgv(fresh.job.runs()[0]);
  assert.equal(launched[launched.indexOf(codexExecutable) - 1], home, launched.join(' '));

  const live = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  const another = enrolledCodexJob(t, live);
  const recorded = another.job.details.t11.argv.map((word) => (word.startsWith('CODEX_HOME=') ? 'CODEX_HOME=/accounts/a' : word));
  another.job.details.t11.argv = recorded;
  another.job.details.t11.foreground.argv = recorded;
  const refused = await another.start({ checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, codexHome: '/accounts/b',
    executable: codexExecutable, verifyExecutable: () => {} }) });
  assert.equal(refused, 1, another.job.lines.join('\n'));
  assert.match(another.job.lines.join('\n'), /ran under Codex home \/accounts\/a, not the selected \/accounts\/b/);
  assert.deepEqual(another.job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], 'nothing is labelled, sent, killed, removed or run');

  const older = enrolledCodexJob(t);
  older.job.details.t11.argv = older.job.details.t11.argv.filter((word) => !word.startsWith('CODEX_HOME='));
  const resumed = await older.start();
  assert.equal(resumed, 0, older.job.lines.join('\n'));
  assert.equal(older.job.runs().length, 1, 'the older launch is recognized and resumed');
  assert.ok(nativeArgv(older.job.runs()[0]).includes(home), 'the replacement launch carries the preflight\'s Codex home');
});

// new behaviour: a stopped Home Codex job is continued only on its proven native Codex process, looked up under the
// selected Codex home when its launch predates the CODEX_HOME word, and a requested runtime still meets its recorded one.
// Oracle: the injected process proof, which passes or throws, and the recorded Codex launch.
test('307 continues a stopped Home Codex job only on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const thread = '9cfca99b-cf2b-447c-a7c8-bfca98b32db7';
  const selected = { address: 't11', thread, codexHome: CODEX_PREFLIGHT_FIXTURE.codexHome };
  const sent = (job) => job.calls.filter(([verb]) => verb === 'send');
  for (const { label, older = false, runtime = 'codex', passes = Infinity, check } of [
    { label: 'a proven process', check: ({ code, job, said, proof }) => {
      assert.equal(code, 0, said);
      assert.ok(job.lines.includes("Card 5's stopped job t11 was told to carry on."), said);
      assert.equal(job.details.t11.labels['fabraik.stopped'], '', said);
      assert.ok(proof.calls.length > 0, said);
      for (const call of proof.calls) assert.deepEqual(call, selected, JSON.stringify(proof.calls));
    } },
    { label: 'a launch recorded before the CODEX_HOME word', older: true, check: ({ code, said, proof }) => {
      assert.equal(code, 0, said);
      assert.ok(proof.calls.length > 0, said);
      for (const call of proof.calls) assert.deepEqual(call, selected, JSON.stringify(proof.calls));
    } },
    { label: 'an unproven process', passes: 0, check: ({ code, job, said }) => {
      assert.equal(code, 1, said);
      assert.ok(said.includes('was not continued') && said.includes('lacks its proven native Codex process'), said);
      assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', said);
      assert.deepEqual(sent(job), [], said);
    } },
    { label: 'a requested Claude Code runtime', runtime: 'claude', check: ({ code, job, said }) => {
      assert.equal(code, 1, said);
      assert.match(said, /recorded (?:job )?runtime (?:is )?codex\b/i);
      assert.deepEqual(sent(job), [], said);
    } },
  ]) await t.test(label, async (row) => {
    const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
    if (older) job.details.t11.argv = job.details.t11.argv.filter((word) => !word.startsWith('CODEX_HOME='));
    const proof = codexProcessProof(passes);
    const code = await start({ runtimeOverride: runtime, proveCodexProcess: proof.prove });
    check({ code, job, said: `${label}: ${job.lines.join('\n')}`, proof });
  });
});

// A stopped Codex job t10 on the plain root, bound and launched as codexJobFixture records it, which Herdr shows live with its
// stop label and no foreground.
const plainStoppedCodexJob = () => {
  const stopped = codexJobFixture(true);
  const record = stopped.job.details.t10;
  Object.assign(record, { state: 'live', status: { app: 'codex', state: 'done' } });
  delete record.foreground;
  record.labels['fabraik.stopped'] = 'overload';
  Object.assign(stopped.job.terminals.find(({ address }) => address === 't10') ?? {}, { state: 'live' });
  return stopped;
};

// new behaviour
test('307 refuses to continue a stopped Codex job whose proven process changes before its stop label is cleared', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const changed = 'the Codex job process, launch file or thread writer lock changed';
  for (const { label, address, setup } of [
    { label: 'a Home', address: 't11', setup: (row) => {
      const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
      // The process changes at the Home placement read, the last Herdr read before the stop label is cleared: the re-verifier
      // passes before that read and throws after it.
      const placed = [];
      const atPlacement = () => {
        const before = job.app.length;
        return () => {
          const read = job.app.slice(before).some(([verb]) => verb === 'ls');
          placed.push(read);
          if (read) throw new Error(changed);
        };
      };
      return { job, start: () => start({ runtimeOverride: 'codex', proveCodexProcess: atPlacement }),
        ranAfter: () => assert.deepEqual(placed, [true], 'the re-verifier ran after the Home placement read') };
    } },
  ]) await t.test(label, async (row) => {
    const { job, start, ranAfter } = setup(row);
    const code = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(code, 1, said);
    ranAfter();
    assert.ok(said.includes(`Card 5's stopped job ${address} was not continued: `) && said.includes(changed), said);
    assert.equal(job.details[address].labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => verb === 'send' || verb === 'label'), [], said);
  });
});

// new behaviour: a stopped Codex job that Herdr shows with no foreground, whether a Home's, a plain root's or a holder its
// card's job records do not show, is refused in place before any hook check, proof, label or send, naming how to stop it.
// The refusal promises no resume: a live check showed that hc kill closes a Home job's tab, so start cannot resume it. Oracle: the refusal line and the untouched terminal.
test('307 refuses to continue in place a stopped Codex job that Herdr shows with no foreground', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {{ card?: string, finishedClaude?: boolean }} [options] */
  const holder = ({ card, finishedClaude = false } = {}) => () => {
    const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)],
      pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11], worktrees: [11] });
    if (finishedClaude) {
      job.addJob('t10', 11, 'claude', 'done');
      Object.assign(job.terminals[0], { state: 'finished' });
      Object.assign(job.details.t10, { state: 'finished' });
      delete job.details.t10.foreground;
    }
    job.addJob('t11', 11, 'codex', 'done');
    Object.assign(job.terminals.at(-1) ?? {}, { agent: 'codex', cwd: worktreeOf(11) });
    const record = job.details.t11;
    Object.assign(record, { cwd: worktreeOf(11), argv: ['/usr/bin/env', 'bash'], parent: 't0', created_ms: 1795090122659,
      status: { app: 'codex', state: 'done' },
      labels: { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.stopped': 'overload', ...(card ? { 'fabraik.card': card } : {}) } });
    delete record.foreground;
    const binding = { version: 1, root: ROOT, repositoryId: 'R_1', card: 11, runStart: RUN_AT, terminalAddress: 't11',
      terminalCreatedMs: record.created_ms, parentAddress: 't0', threadId: KEPT_SESSION };
    return { job, card: 11, address: 't11', start: (options) => job.start(11, { readCodexBinding: () => binding, ...options }) };
  };
  for (const { label, setup } of [
    { label: 'a Home job', setup: (row) => {
      const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
      delete job.details.t11.foreground;
      return { job, card: 5, address: 't11', start: (options) => start({ runtimeOverride: 'codex', ...options }) };
    } },
    { label: 'a plain root job', setup: () => ({ ...plainStoppedCodexJob(), card: 5, address: 't10' }) },
    { label: 'a holder with no card label', setup: holder() },
    { label: 'a holder with a non-canonical card label', setup: holder({ card: '05' }) },
    { label: 'a holder beside a finished Claude record', setup: holder({ finishedClaude: true }) },
  ]) await t.test(label, async (row) => {
    const { job, card, address, start } = setup(row);
    const hooks = [];
    const proof = codexProcessProof();
    const code = await start({
      checkCodexHooks: async ({ root }) => {
        hooks.push(root);
        return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
      },
      proveCodexProcess: proof.prove,
    });
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(code, 1, said);
    const line = `Card ${card}'s stopped Codex job ${address} was not continued in place: Herdr does not show its process; nothing was sent. hc kill ${address} stops it.`;
    assert.ok(job.lines.includes(line), said);
    assert.ok(!job.lines.some((text) => text.includes('resume')), said);
    assert.equal(job.details[address].labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => ['label', 'send', 'kill', 'rm', 'run'].includes(verb)), [], said);
    assert.deepEqual(hooks, [], 'the hooks preflight is not called');
    assert.deepEqual(proof.calls, [], 'the process proof is not called');
  });
});

// new behaviour: a process proof that returns no re-verifier proves nothing, for a stopped job's continuation and for a
// replacement's recovery. Oracle: the `lacks its proven native Codex process` cause.
test('307 refuses a Codex process proof that returns no re-verifier', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cause = 'the proof returned no re-verifier';
  const prove = () => undefined;

  await t.test('a stopped job continuation', async (row) => {
    const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
    const code = await start({ runtimeOverride: 'codex', proveCodexProcess: prove });
    const said = job.lines.join('\n');
    assert.equal(code, 1, said);
    assert.ok(said.includes("Card 5's stopped job t11 was not continued: ") && said.includes(cause), said);
    assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => verb === 'send' || verb === 'label'), [], said);
  });

  await t.test('a replacement recovery', async () => {
    const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
    const resumed = codexJobFixture(true);
    Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
    resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    const code = await resumed.start({ proveCodexProcess: prove });
    const said = resumed.job.lines.join('\n');
    assert.equal(code, 1, said);
    assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
    assert.ok(said.includes(cause), said);
  });
});

// new behaviour: a retained enrolled Codex job resumes from the Home, whose trusted hooks it loads, on its bound thread and Home
// pin, whether Herdr kept its launch or restored its terminal as a shell.
test('coordinator home: an enrolled Codex job resumes its exact thread on its Home pin after a finished run and a restored shell', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const { label, argv } of [
    { label: 'a finished run', argv: undefined },
    { label: 'a restored shell', argv: ['/bin/bash'] },
  ]) {
    const { home, homeMain, marks, job, start, hookRoots, bindingRoots } = enrolledCodexJob(t, { argv });
    const status = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 0, said);
    assert.ok(hookRoots.length > 0 && hookRoots.every((root) => root === home), `${label}: hooks checked at ${hookRoots.join(', ')}`);
    assert.ok(bindingRoots.length > 0 && bindingRoots.every((root) => root === home), `${label}: bindings read at ${bindingRoots.join(', ')}`);
    const [run, ...more] = job.runs();
    assert.deepEqual(more, [], said);
    assert.equal(runFlag(run, '--cwd'), home, `${label}: ${run.join(' ')}`);
    const launched = run.slice(run.indexOf('--json') + 2);
    assert.deepEqual(launched.slice(0, launched.indexOf(codexExecutable)), marks, `${label}: ${run.join(' ')}`);
    const resumeAt = launched.indexOf('resume');
    assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], `${label}: ${run.join(' ')}`);
    const labels = runLabels(run);
    for (const expected of ['herdr.space=spenrolled', 'herdr.tab=tbprojjob5', 'fabraik.runtime=codex', `fabraik.runstart=${KEPT_RUN}`,
      'fabraik.repository=R_enrolled', `fabraik.workflow=${homeMain}`]) {
      assert.ok(labels.includes(expected), `${label}: ${expected} in ${labels.join(' ')}`);
    }
    assert.ok(run.at(-1).includes('Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
      + `--project enrolled --waits 5 --worktree ${join(home, 'worktrees', 'enrolled', 'job-5')} --herdr; if it still names show-me-first, `
      + 'ask again through your question menu with the answer I removed the marker. '
      + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
      + 'Otherwise carry on with card #5.'), `${label}: ${run.at(-1)}`);
    assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
    assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `${label}: the predecessor is removed`);
  }
});

// new behaviour: an enrolled Codex job resumes or continues only on its own Home pin, tab, project and repository. Any other
// refuses, naming its cause and the `hc rm` recovery, before it opens a tab, labels, sends, kills or runs, writes the tracker,
// or writes the Home's workflow store.
test('coordinator home: an enrolled Codex resume or continue refuses a moved Home, a foreign pin mark, a restored label naming another valid Home commit, a moved tab, another project or repository before any tab, label, send, kill, tracker or store change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A second reviewed commit of the Home, checked out as its main.
  const advance = (home) => {
    pinGit(home, 'commit', '--allow-empty', '-m', 'second');
    pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return pinGit(home, 'rev-parse', 'HEAD');
  };
  const retarget = (argv, name, value) => argv.map((word) => (word.startsWith(`${name}=`) ? `${name}=${value}` : word));
  const liveOptions = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  const foreignMark = ({ home, homeMain, job }) => {
    const mark = join(home, 'elsewhere', STORE, homeMain);
    job.details.t11.argv = retarget(job.details.t11.argv, 'FABRAIK_WORKFLOW_ROOT', mark);
    return { causes: [mark] };
  };
  // A parentless commit that does not contain the pin, made the Home's reviewed origin/main.
  const offReviewedMain = ({ home, homeMain }) => {
    pinGit(home, 'update-ref', 'refs/remotes/origin/main',
      pinGit(home, 'commit-tree', '-m', 'unrelated', pinGit(home, 'hash-object', '-t', 'tree', '/dev/null')));
    return { causes: [homeMain, 'is not on the reviewed origin/main'] };
  };
  /** @type {{ label: string, options?: Parameters<typeof enrolledCodexJob>[1], change?: (fixture: ReturnType<typeof enrolledCodexJob>) => { causes: string[], absent?: string } | undefined, causes?: string[] }[]} */
  const rows = [
    { label: 'a moved Home', change: ({ home, homeMain }) => {
      advance(home);
      return { causes: [home, homeMain] };
    } },
    { label: 'a foreign pin mark', change: foreignMark },
    { label: 'a restored label naming another valid Home commit', options: { argv: ['/bin/bash'] }, change: ({ home, homeMain, job, store }) => {
      const second = advance(home);
      job.details.t11.labels['fabraik.workflow'] = second;
      return { causes: [second, homeMain], absent: join(store, second) };
    } },
    { label: 'a stopped live job whose tab moved', options: { live: true, tab: 'tbmoved', pages: [leanBoardPage([issue(5, { status: 'In progress' })])] },
      causes: ['tbprojjob5'] },
    { label: 'a finished job whose tab moved', options: { tab: 'tbmoved' }, causes: ['tbprojjob5'] },
    { label: 'a finished job labelled for another tab whose tab Herdr removed', options: { jobTab: null, tab: null },
      change: ({ job }) => {
        job.details.t11.labels['herdr.tab'] = 'tbelse';
      }, causes: ['tbprojjob5'] },
    { label: 'a finished job whose tab Herdr removed beside an unreadable tab', options: { jobTab: null, tab: null, unreadableTab: true },
      causes: ['spenrolled'] },
    { label: 'a finished job another tab lists whose tab Herdr removed', options: { jobTab: null, tab: 'tbmoved' }, causes: ['tbprojjob5'] },
    { label: 'a finished job whose bound tab is listed without it', options: { tab: null }, causes: ['tbprojjob5'] },
    { label: 'a stopped live job whose tab Herdr removed', options: { ...liveOptions, jobTab: null, tab: null }, causes: ['tbprojjob5'] },
    { label: 'a stopped live job whose launch carries a foreign pin mark', options: liveOptions, change: foreignMark },
    { label: 'a finished job whose pin is not on the reviewed origin/main', change: offReviewedMain },
    { label: 'a stopped live job whose pin is not on the reviewed origin/main', options: liveOptions, change: offReviewedMain },
    { label: 'another project', change: ({ enrolled, receipts }) => {
      pinGit(dirname(enrolled), 'clone', '--quiet', enrolled, 'other');
      const other = join(dirname(enrolled), 'other');
      const bound = receipts.get('t11');
      assert.ok(bound);
      bound.projectRoot = other;
      return { causes: [other, enrolled] };
    } },
    { label: 'another repository', change: ({ job, receipts }) => {
      const bound = receipts.get('t11');
      assert.ok(bound);
      bound.repositoryId = 'R_other';
      job.details.t11.labels['fabraik.repository'] = 'R_other';
      job.details.t11.argv = retarget(job.details.t11.argv, 'PRE_APPROVED_RUN_REPO', 'R_other');
      return { causes: ['R_other', 'R_enrolled'] };
    } },
    { label: 'a restored shell whose native repository label alone names another repository', options: { argv: ['/bin/bash'] }, change: ({ job }) => {
      job.details.t11.labels['fabraik.repository'] = 'R_other';
      return { causes: ['R_other', 'R_enrolled'] };
    } },
  ];
  for (const { label, options, change, causes: fixed = [] } of rows) await t.test(label, async (row) => {
    const fixture = enrolledCodexJob(row, options);
    const { job, start, store } = fixture;
    const { causes = fixed, absent } = change?.(fixture) ?? {};
    const listing = () => (existsSync(store) ? readdirSync(store).sort() : []);
    const before = listing();
    if (absent) assert.ok(!existsSync(absent), `${label}: ${absent} starts absent`);
    const status = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 1, said);
    const refusal = job.lines.at(-1) ?? '';
    for (const expected of [...causes, 'hc rm t11 lets start begin card 5 afresh.']) assert.ok(refusal.includes(expected), `${label}: ${expected} in ${refusal}`);
    assert.deepEqual(job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], `${label}: no tab, label, send, kill, rm or run`);
    assert.deepEqual(job.app.filter(([verb]) => verb !== 'ls'), [], `${label}: no Herdr change`);
    // The origin lookup is a read, which trackerWrites would count as a write.
    assert.deepEqual(trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view')), [], `${label}: no tracker write`);
    assert.deepEqual(listing(), before, `${label}: the workflow store is unchanged`);
    if (absent) assert.ok(!existsSync(absent), `${label}: ${absent} stays absent`);
    if (options?.live) assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
  });
});
// new behaviour: a finished Home Codex job whose tab Herdr removed with it, labelled for that tab and with every tab of its space
// listing its terminals, resumes its exact thread in a job tab the start opens. Oracle: card #89's criteria and the live run, where
// Herdr listed no tab and no terminal for the finished job; the replacement's run labels and argv, and the tab Herdr is asked to open.
test('89 resumes a finished Home Codex job whose tab Herdr removed, in the job tab the start opens', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const status = await start();
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const opened = job.app.filter((args) => args[1] === 'tab.new');
  assert.equal(opened.length, 1, said);
  assert.ok(opened[0].join(' ').includes('--mod help'), opened[0].join(' '));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tb-job-5'), runLabels(run).join(' '));
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// existing behaviour: start waits for a resumed Codex replacement's binding, so one its model records 6 seconds in, as live run 3's did, is confirmed and the predecessor removed. Oracle: the owner-approved 2-minute wait on card 89 and live run 3's timing; the production observer with a fake clock.
test('ANTI-REGRESSION: 89 a Home Codex resume confirms a replacement whose binding bind-job records 6 seconds in', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { home, job, receipts, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-resume-')));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const record = (address) => writeFileSync(join(delivery, `bind-${createHash('sha256').update(`${home}\0${address}`).digest('hex')}.json`),
    JSON.stringify(receipts.get(address)), { mode: 0o600 });
  record('t11');
  let at = 0;
  /** @type {number | null} */
  let waitedFrom = null;
  const status = await start({ readCodexBinding: (options) => {
    if (options.address === 't20' && options.wait && waitedFrom === null) waitedFrom = at;
    return observeCodexBinding({ ...options, env, now: () => at, delay: async (ms) => {
      at += ms;
      if (waitedFrom !== null && at - waitedFrom >= 6_000 && !existsSync(join(delivery, `bind-${createHash('sha256').update(`${home}\0t20`).digest('hex')}.json`))) record('t20');
    } });
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
  assert.ok(waitedFrom !== null && at - waitedFrom >= 6_000, `the confirmation waited, to ${at - (waitedFrom ?? 0)} ms`);
});

// new behaviour: the start chooses the resumed job's tab from the placement read, so a bound job tab the first roster read listed and Herdr then removed is not reused; a fresh job tab opens. Oracle: card #89's live run, where Herdr removed the finished job's tab, and the placement read, which lists no tbprojjob5.
test('ANTI-REGRESSION: 89 a Home Codex resume whose bound tab Herdr removes between roster reads opens its job tab from the placement read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, project, start } = enrolledCodexJob(t, { tab: null });
  const status = await start({ checkCodexHooks: async () => {
    project.tabs.splice(0, project.tabs.length, ...project.tabs.filter(({ id }) => id !== 'tbprojjob5'));
    return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const opened = job.app.filter((args) => args[1] === 'tab.new');
  assert.equal(opened.length, 1, said);
  assert.ok(opened[0].join(' ').includes('--mod help'), opened[0].join(' '));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tb-job-5'), runLabels(run).join(' '));
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// existing behaviour: a finished Home Codex job the placement read lists once in its bound tab is placed by that read alone, as at the job base; the herdr.tab label is read only where the bound tab is gone. Oracle: the job base, which resumed this record, and the fifty-fourth guard loosening, which keeps the exact placement rule where the bound tab is listed.
test('ANTI-REGRESSION: 89 a finished Home Codex job still listed once in its bound tab resumes there whatever its tab label names', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, start } = enrolledCodexJob(t);
  job.details.t11.labels['herdr.tab'] = 'tbelse';
  const status = await start();
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tbprojjob5'), runLabels(run).join(' '));
  assert.ok(!job.app.some((args) => args[1] === 'tab.new'), said);
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// new behaviour: the replacement of a Home Codex job whose start opened its tab is confirmed only on that tab, so a replacement
// bound to any other tab is refused and the predecessor is kept. Oracle: the tab the start opened, tb-job-5, and the binding
// recorded for t20 naming tbelse.
test('ANTI-REGRESSION: 89 a Home Codex replacement in a tab its start opened is confirmed only on that tab', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { home, job, receipts, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const status = await start({ readCodexBinding: ({ root, address }) => {
    const bound = root === home ? receipts.get(address) ?? null : null;
    return address === 't20' && bound ? { ...bound, tabId: 'tbelse' } : bound;
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 1, said);
  assert.equal(job.runs().length, 1, said);
  assert.ok(job.lines.some((line) => line.includes('the Codex binding at t20 does not preserve the original repository, run, thread, project, space, tab and workflow version')
    && line.includes('the previous record t11 was kept')), said);
  assert.ok(!job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), 'the predecessor is kept');
});

// existing behaviour: a home's enrolled Codex resume or continue is held unless the Home's hooks report ready with a verifiable Codex
// executable. Oracle: the Home's hooks status, here untrusted; the hold names the launch hold and nothing is changed.
test("89 an enrolled Codex resume or continue is held when the Home's Codex hooks are not ready, before any change", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const liveOptions = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  for (const { label, options } of [
    { label: 'a finished job', options: undefined },
    { label: 'a stopped live job', options: liveOptions },
  ]) await t.test(label, async (row) => {
    const { job, start, store } = enrolledCodexJob(row, options);
    const listing = () => (existsSync(store) ? readdirSync(store).sort() : []);
    const before = listing();
    const status = await start({ checkCodexHooks: async () => ({ status: 'untrusted', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }) });
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 1, said);
    assert.ok(job.lines.some((line) => line.includes('Codex child launch is held pending job binding and guard activation')), said);
    assert.deepEqual(job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], `${label}: no tab, label, send, kill, rm or run`);
    assert.deepEqual(job.app.filter(([verb]) => verb !== 'ls'), [], `${label}: no Herdr change`);
    assert.deepEqual(trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view')), [], `${label}: no tracker write`);
    assert.deepEqual(listing(), before, `${label}: the workflow store is unchanged`);
    if (options?.live) assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
  });
});

// new behaviour: a Home start reads its enrolled project's board and repository, never the Home's own, so the recovery of an
// enrolled Codex job rereads the same sources its first read judged. Oracle: the enrolled project's board and repository the
// Home list names. Here only the enrolled board holds card 5, and only the Home's own repository holds a draft from job/5.
test("89 recovers an enrolled Codex resume against its own project's board and repository", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const board = { owner: ENROLLED_OWNER, ownerType: BOARD_OWNER_TYPE, project: 7, repository: 'enrolled' };
  const enrolledPage = leanBoardPage([leanNode({ id: 'PVTI_5', title: 'Card 5', status: 'In progress',
    content: { __typename: 'Issue', number: 5, repository: { nameWithOwner: repository } } })]);
  Object.assign(enrolledPage.data[BOARD_OWNER_TYPE], { login: ENROLLED_OWNER });
  enrolledPage.data[BOARD_OWNER_TYPE].projectV2.number = 7;
  const { home, job, start } = enrolledCodexJob(t, { pages: [leanBoardPage([issue(6)])] });
  /** @type {string[][]} */
  const pullLists = [];
  const rawGh = (args) => {
    if (args[0] === 'pr' && args[1] === 'list') {
      pullLists.push(args);
      const named = args.includes('--repo') ? args[args.indexOf('--repo') + 1] : undefined;
      return JSON.stringify(named === `github.com/${repository}` ? [] : [{ number: 77, headRefName: 'job/5' }]);
    }
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (boardRequestKind(args) === 'board' && query.includes(`login:"${ENROLLED_OWNER}"`) && query.includes('projectV2(number:7)')) {
      return JSON.stringify(enrolledPage);
    }
    return job.tracker.options.rawGh(args);
  };
  const status = await start({ rawGh, readBoard: () => board });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  assert.equal(runFlag(job.runs()[0] ?? [], '--cwd'), home, said);
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
  assert.ok(pullLists.length > 0, said);
  assert.deepEqual(pullLists.filter((args) => !args.includes('--repo') || args[args.indexOf('--repo') + 1] !== `github.com/${repository}`), [],
    'every pull request list names the enrolled repository');
});

// new behaviour: a pre-branch enrolled Codex start rechecks its job sources in its own project's repository, never the Home's.
// Oracle: the enrolled repository the Home list names. Card 5 is Ready and unassigned with no job branch, and only the
// Home's own repository holds a draft from job/5.
test("89 checks an enrolled Codex pre-branch start against its own project's repository", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const { job, start } = enrolledCodexJob(t, { branches: [], pages: [leanBoardPage([issue(5)])] });
  /** @type {string[][]} */
  const pullLists = [];
  const rawGh = (args) => {
    if (args[0] === 'pr' && args[1] === 'list') {
      pullLists.push(args);
      const named = args.includes('--repo') ? args[args.indexOf('--repo') + 1] : undefined;
      return JSON.stringify(named === `github.com/${repository}` ? [] : [{ number: 77, headRefName: 'job/5' }]);
    }
    if (args[0] === 'issue' && args[1] === 'view' && args.includes('state,assignees,comments')) {
      return JSON.stringify({ state: 'OPEN', assignees: [], comments: [] });
    }
    return job.tracker.options.rawGh(args);
  };
  const status = await start({ rawGh });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(pullLists.length > 0, said);
  assert.deepEqual(pullLists.filter((args) => !args.includes('--repo') || args[args.indexOf('--repo') + 1] !== `github.com/${repository}`), [],
    'every pull request list names the enrolled repository');
});

// Starts a stopped enrolled Codex job with no job branch on card 5, in progress, assigned to owner and claimed by the job's
// thread from the Home with the claim command `args`. 929's tracker answers through its own fixture's closures; this one
// answers the same claim card reads and repair writes. `jobTab` is as enrolledCodexJob's, and `onHooks` is called with the roster's
// space once, as the Home's hooks are checked, so a test can change the roster between the start's reads.
/** @param {import('node:test').TestContext} t @param {{ args: string, labels?: string[], cardKinds?: Function, jobTab?: string | null, onHooks?: (project: ReturnType<typeof enrolledCodexJob>['project']) => void }} options */
async function enrolledStaleClaimStart(t, { args, labels, cardKinds, jobTab, onHooks }) {
  const { earlierClaim, claim, claimReceipt } = codexClaimFixture();
  let status = 'In progress';
  let assignees = ['owner'];
  const pages = () => [leanBoardPage([leanNode({ id: 'PVTI_5', title: 'Card 5', status,
    content: { __typename: 'Issue', number: 5, ...(labels ? { labels } : {}), assignees } })])];
  const { home, job, project, store, start } = enrolledCodexJob(t, { branches: [], pages, ...(jobTab === undefined ? {} : { jobTab }) });
  let hooked = false;
  const checkCodexHooks = async () => {
    if (!hooked) onHooks?.(project);
    hooked = true;
    return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
  };
  const items = [claimReceipt(claim, [earlierClaim], { cwd: home,
    command: `/usr/bin/bash -lc 'node scripts/board-claim.mjs ${args}'` })];
  const rawGh = (ghArgs) => {
    const repoFlag = ghArgs.indexOf('--repo');
    const invocation = repoFlag === -1 ? ghArgs : ghArgs.filter((_, i) => i !== repoFlag && i !== repoFlag + 1);
    const query = ghArgs.find((arg) => arg.startsWith('query=')) ?? '';
    if (ghArgs[0] === 'issue' && ghArgs[1] === 'view') {
      job.tracker.log.calls.push(ghArgs);
      const fields = invocation[invocation.indexOf('--json') + 1].split(',');
      const reply = { state: 'OPEN', assignees: assignees.map((login) => ({ login })), comments: [earlierClaim, claim] };
      return JSON.stringify(Object.fromEntries(fields.map((field) => [field, reply[field]])));
    }
    if (query.includes('field(name:"Status")')) {
      return JSON.stringify({ data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_fixture', field: {
        id: 'PVTSSF_status', options: [{ id: 'opt-ready', name: 'Ready' }, { id: 'opt-progress', name: 'In progress' }],
      } } } } });
    }
    if (query.includes('projectItems(first:20)') && query.includes('issue(number:5)')) {
      return JSON.stringify(issueItemReply([{ ...membership('PVTI_5'), value: { name: status } }]));
    }
    if (ghArgs[0] === 'issue' && ghArgs[1] === 'edit' || ghArgs[0] === 'project' && ghArgs[1] === 'item-edit') {
      job.tracker.log.calls.push(invocation);
      if (ghArgs[0] === 'issue') assignees = [];
      else status = 'Ready';
      return '{}';
    }
    return job.tracker.options.rawGh(ghArgs);
  };
  const code = await start({ rawGh, cardKinds, ...(onHooks ? { checkCodexHooks } : {}),
    readCodexClaimHistory: ({ root, threadId }) => (root === home && threadId === '9cfca99b-cf2b-447c-a7c8-bfca98b32db7' ? structuredClone(items) : []) });
  // The origin lookup is a read, which trackerWrites would count as a write.
  const writes = trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view'));
  return { job, store, outcome: { repaired: job.lines.includes("Card 5's stale Codex claim was repaired and verified Ready and unassigned."), writes, code,
    tracker: { status, assignees } } };
}

const STALE_CLAIM_REPAIRED = { repaired: true, code: 0, tracker: { status: 'Ready', assignees: [] }, writes: [
  ['issue', 'edit', '5', '--remove-assignee', 'owner'],
  ['project', 'item-edit', '--id', 'PVTI_5', '--project-id', 'PVT_fixture', '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-ready'],
] };
const STALE_CLAIM_REFUSED = { repaired: false, writes: [], code: 1, tracker: { status: 'In progress', assignees: ['owner'] } };

// new behaviour: a Home Codex job claims its card from the Home with the claim command naming its project, so its stale claim
// is repaired on that form only where the form carries `--project` and the name is its own project's, bare or double-quoted.
test('89 repairs an enrolled Codex stale claim only for a Home claim command naming its own project', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const outcomes = {};
  for (const { form, args } of [
    { form: '--project enrolled', args: '5 --project enrolled --intake intake.txt --runtime Codex' },
    { form: '--project "enrolled"', args: '5 --project "enrolled" --intake intake.txt --runtime Codex' },
    { form: '--project other', args: '5 --project other --intake intake.txt --runtime Codex' },
    { form: 'no --project', args: '5 --intake intake.txt --runtime Codex' },
  ]) {
    outcomes[form] = (await enrolledStaleClaimStart(t, { args })).outcome;
  }
  assert.deepEqual(outcomes, { '--project enrolled': STALE_CLAIM_REPAIRED, '--project "enrolled"': STALE_CLAIM_REPAIRED,
    '--project other': STALE_CLAIM_REFUSED, 'no --project': STALE_CLAIM_REFUSED });
});

// new behaviour: a Home Codex resume whose placement read shows its bound tab renamed, or another tab named job 5, refuses before
// its stale claim is repaired, its store written or any tab opened or terminal launched. Oracle: the tab ids the roster lists;
// the refusal names the bound tab tbprojjob5 and, for another job tab, tbother.
test('ANTI-REGRESSION: 89 a Home Codex resume that finds its bound tab renamed or another job tab refuses before any claim, store or Herdr change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const args = '5 --project enrolled --intake intake.txt --runtime Codex';
  for (const { row, options, causes } of [
    { row: 'renamed bound tab', options: { jobTab: null }, causes: ['tbprojjob5'] },
    { row: 'another job tab appearing after the first roster read', options: { onHooks: (project) => project.tabs.push({ id: 'tbother', name: 'job 5', terminals: [] }) },
      causes: ['tbprojjob5', 'tbother'] },
  ]) await t.test(row, async (subtest) => {
    const { job, store, outcome } = await enrolledStaleClaimStart(subtest, { args, ...options });
    const said = `${row}: ${job.lines.join('\n')}`;
    assert.deepEqual(outcome, STALE_CLAIM_REFUSED, said);
    for (const cause of causes) assert.ok((job.lines.at(-1) ?? '').includes(cause), `${row}: ${cause} in ${said}`);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'run'), [], `${row}: nothing is launched`);
    assert.deepEqual(job.app.filter((call) => call[1] === 'tab.new'), [], `${row}: no tab is opened`);
    assert.deepEqual(existsSync(store) ? readdirSync(store) : [], [], `${row}: the workflow store is unchanged`);
  });
});

// new behaviour: a stopped enrolled Codex job's pre-branch claim repair judges epics by its project's recorded card kinds, as a
// fresh start does, and refuses before any write when they cannot be read.
test('89 an enrolled Codex pre-branch claim repair judges the card by its project\'s recorded card kinds and refuses before any write when they cannot be read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const outcomes = {};
  for (const { row, cardKinds, labels } of [
    { row: 'Home epic label, project kinds TYPE_EPIC_LABELS', cardKinds: () => ({ kinds: { labels: TYPE_EPIC_LABELS } }), labels: ['epic'] },
    { row: 'project epic label', cardKinds: () => ({ kinds: { labels: TYPE_EPIC_LABELS } }), labels: ['type: epic'] },
    { row: 'unreadable card kinds', cardKinds: () => ({ unread: 'the coordinated entry records no cardKinds' }), labels: [] },
  ]) {
    const { job, outcome } = await enrolledStaleClaimStart(t, { args: '5 --project enrolled --intake intake.txt --runtime Codex', labels, cardKinds });
    outcomes[row] = outcome;
    if (row === 'unreadable card kinds') {
      assert.equal(job.lines.at(-1), 'Card 5 not started: the coordinated entry records no cardKinds', job.lines.join('\n'));
      assert.deepEqual(job.calls.filter(([kind]) => ['run', 'kill'].includes(kind)), [], 'nothing is launched or killed');
    }
  }
  assert.deepEqual(outcomes, { 'Home epic label, project kinds TYPE_EPIC_LABELS': STALE_CLAIM_REPAIRED, 'project epic label': STALE_CLAIM_REFUSED,
    'unreadable card kinds': STALE_CLAIM_REFUSED });
});

// new behaviour: the project's own-space Coordinator check runs under the shared lock, so a product Coordinator opened while
// the start waits for the lock still refuses it.
test('coordinator home: a product Coordinator opened before the shared lock refuses the start naming its space, with no launch', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const project = space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled);
  const job = homeJobFixture({ root: enrolled, home, project });
  const status = await job.start(5, { coordinatorRoot: home, repository, capLock: (work) => {
    // The product's own Coordinator opens between the start's first read and its taking the lock.
    project.tabs = withCoordinator(project, ['t7']).tabs.map((tab) => (tab.name === 'Coordinator' ? { ...tab, id: 'tbownc' } : tab));
    job.details.t7 = { ...liveRecord({ pid: 107, foregroundPid: 108 }), address: 't7', cwd: enrolled };
    return work();
  } });
  assert.equal(status, 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    `Card 5 not started: ${enrolled} is coordinated from the home, but its own space spenrolled still runs a Coordinator; close it first.`);
  assert.deepEqual(job.runs(), [], 'nothing is launched');
  // The origin lookup is a read, which the shared start check would count as a tracker write.
  const tracker = { log: { calls: job.tracker.log.calls.filter(([tool, verb]) => !(tool === 'repo' && verb === 'view')) } };
  assertStartReadsOnly({ ...job, tracker }, 'a product Coordinator opened before the lock changes nothing');
});

// new behaviour
test("coordinator home: follow-main for an enrolled project advances that project's main under the home's coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const localOid = pinGit(enrolled, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(enrolled, 'M2');
  pinGit(enrolled, 'reset', '--hard', localOid);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [], null, enrolled), pages: [] });
  const lines = [];
  const git = (args) => execFileSync('git', args, { cwd: enrolled, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  // Held in a variable first, since the home's root is a new option of followMain.
  const options = { root: enrolled, coordinatorRoot: home, herdrApp: job.herdrApp, hc: job.hc, parent: 't0',
    capLock: (work) => work(), git, print: (line) => lines.push(line), platform: /** @type {const} */ ('linux'), localOid, fetchedOid };
  const result = await followMain(options);
  assert.equal(result, 0, lines.join('\n'));
  assert.equal(pinGit(enrolled, 'rev-parse', 'refs/heads/main'), fetchedOid);
});

// A card of the enrolled board, and that board's listing page.
const enrolledIssue = (number, status = 'Ready', { labels = /** @type {string[]} */ ([]), issueType = /** @type {string | undefined} */ (undefined) } = {}) => leanNode({ id: `PVTI_enrolled${number}`, title: `Enrolled card ${number}`, status,
  content: { __typename: 'Issue', number, blockers: [], labels, ...(issueType === undefined ? {} : { issueType: { name: issueType } }),
    repository: { nameWithOwner: `${ENROLLED_OWNER}/enrolled` } } });
function enrolledBoardPage(nodes, ownerKey = 'user') {
  const { projectV2 } = Object.values(leanBoardPage(nodes).data)[0];
  return { data: { [ownerKey]: { login: ENROLLED_OWNER, projectV2: { ...projectV2, number: 7 } } } };
}

// The repository ID GitHub gives the enrollment candidate's origin.
const CANDIDATE_ID = 'R_kgDOCandidate';
// A Home and product that both turn Herdr on, with the entry recording the candidate's repository ID.
/** @type {EnrollmentHome} */
const ENROLLED_HOME = { herdr: true, productHerdr: true, repositoryId: CANDIDATE_ID, cardKinds: { labels: HOME_KIND_LABELS } };

/** @typedef {{ herdr: boolean, productHerdr: boolean, name?: string, folder?: string, slug?: string, repositoryId?: string, cardKinds?: object }} EnrollmentHome */
// With `home`, the Home's fetched main sets `herdr` and names `mainRuntimes`, Claude Code unless given, the product's GitHub main
// sets `productHerdr`, and
// the entry `name`, candidate unless given, records `repositoryId` and `cardKinds` where given, for the clone of `<owner>/<slug>` at the Home's
// projects/<folder>, the name and slug unless given. `productConfig` is the source of the clone's scripts/lib/board-config.mjs,
// none unless given, `fetchedKinds` the card-kinds file committed on the clone's fetched main, none unless given, and
// `ownerType` is the account type GitHub gives the board's owner, User unless given.
/** @param {{ listBoardProject?: number, boardClosed?: boolean, mainRuntimes?: string[], rewriteOrigin?: boolean, unreadableInventory?: 'herdr-app' | 'hc', home?: EnrollmentHome, productConfig?: string, fetchedKinds?: string, ownerType?: 'User' | 'Organization' }} [overrides] */
function enrollmentFixture(t, blocked = false, overrides = {}) {
  const { listBoardProject = 8, boardClosed, mainRuntimes, rewriteOrigin = false, unreadableInventory, home, productConfig, fetchedKinds, ownerType = 'User' } = overrides;
  const ownerKey = ownerType.toLowerCase();
  const name = home?.name ?? 'candidate';
  const folder = home ? home.folder ?? name : 'candidate.name';
  const slug = home?.slug ?? folder;
  const repository = `${ENROLLED_OWNER}/${slug}`;
  const board = { tracker: 'github', owner: ENROLLED_OWNER, project: 8 };
  const otherFolder = 'CANDIDATE-NAME';
  const cloneOf = (homeRoot) => (home ? join(homeRoot, 'projects', folder) : join(dirname(homeRoot), folder));
  const { root, calls, run, fake, git } = wireFixture(t, {
    projects: blocked ? [...(home ? [] : [folder]), otherFolder] : home ? [] : [folder], useRealGit: true, privateCommands: true, recordGitCwd: Boolean(home),
    listing: (_name, homeRoot) => ({ spaces: unreadableInventory === 'herdr-app' ? null : blocked ? [] : [withCoordinator(
      space('spcandidate', 'Candidate', [['tbjob5', 'job 5']], null, cloneOf(homeRoot)), ['t10'])] }),
  });
  const clone = cloneOf(root);
  if (home) {
    committedRoot(clone, git);
    git(clone, 'remote', 'add', 'origin', `https://github.com/${repository}.git`);
    mkdirSync(join(root, '.agents'), { recursive: true });
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText({ herdr: home.herdr, runtimes: mainRuntimes ?? ['claude'] }));
    git(root, 'add', '.agents/factory-settings.json');
    git(root, 'commit', '-m', 'Home settings');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    if (productConfig !== undefined) {
      mkdirSync(join(clone, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(clone, 'scripts', 'lib', 'board-config.mjs'), productConfig);
    }
    if (fetchedKinds !== undefined) commitFetchedKinds(clone, fetchedKinds);
  }
  const listPath = join(root, '.agents', 'home-projects.json');
  const projects = [{ name, path: clone, repository, board: { ...board, project: listBoardProject }, coordinated: false,
    ...(home?.repositoryId === undefined ? {} : { repositoryId: home.repositoryId }),
    ...(home?.cardKinds === undefined ? {} : { cardKinds: home.cardKinds }) }];
  const otherOrigin = `https://github.com/${ENROLLED_OWNER}/other-repository.git`;
  if (blocked) {
    projects.push({ name: 'other', path: join(dirname(root), otherFolder), repository: `${ENROLLED_OWNER}/${otherFolder}`,
      board: { ...board, project: 9 }, coordinated: true });
    git(clone, 'remote', 'set-url', 'origin', otherOrigin);
  }
  if (rewriteOrigin) {
    const storedOrigin = git(clone, 'config', '--get', 'remote.origin.url');
    git(clone, 'config', '--local', `url.${otherOrigin}.insteadOf`, storedOrigin);
  }
  mkdirSync(dirname(listPath), { recursive: true });
  const list = JSON.stringify({ projects });
  writeFileSync(listPath, list);

  const { id, closed, fields } = enrolledBoardPage([]).data.user.projectV2;
  if (blocked) {
    const replaced = fields.nodes.find(({ name }) => name === 'Status')?.options?.find(({ name }) => name === 'Ready');
    assert.ok(replaced, 'the board fixture has a Ready status to replace');
    replaced.name = 'Ready for enrollment';
  }
  const boardReply = { data: { [ownerKey]: { login: board.owner, projectV2: { id, number: board.project, closed: boardClosed ?? closed, fields } } } };
  const settings = settingsText({ herdr: home ? home.productHerdr : !blocked, ...(mainRuntimes ? { runtimes: mainRuntimes } : {}) });
  fake('gh', `
const argValue = (...flags) => args.find((arg, index) => flags.includes(args[index - 1]))
  ?? args.find((arg) => flags.some((flag) => arg.startsWith(flag + '=')))?.split(/=(.*)/s)[1];
const method = argValue('-X', '--method');
const query = args.find((arg) => arg.startsWith('query='))?.slice(6) ?? '';
const endpoint = args.find((arg) => /^(?:\\/?repos\\/|https:\\/\\/api\\.github\\.com\\/repos\\/)/.test(arg));
const url = endpoint && new URL(endpoint, 'https://api.github.com/');
const say = (read, text) => { record({ read }); process.stdout.write(text); };
if (args[0] === 'api' && (!method || method === 'GET')
    && url?.pathname === '/repos/${repository}/contents/.agents/factory-settings.json'
    && (url.searchParams.get('ref') === 'main' || (method === 'GET' && args.includes('ref=main')))) {
  const accept = argValue('-H', '--header');
  const select = argValue('-q', '--jq');
  const settings = ${JSON.stringify(settings)};
  const content = Buffer.from(settings).toString('base64');
  say('settings', accept?.includes('raw') || select?.includes('@base64d') ? settings
    : select === '.content' ? content : JSON.stringify({ encoding: 'base64', content }));
} else if (args.slice(0, 6).join(' ') === ${JSON.stringify(`repo view --json id,nameWithOwner,defaultBranchRef -- https://github.com/${repository}.git`)}) {
  say('repository id', ${JSON.stringify(JSON.stringify({ id: CANDIDATE_ID, nameWithOwner: repository, defaultBranchRef: { name: 'main' } }))});
} else if (args[0] === 'api' && args.includes('users/${board.owner}') && (!method || method === 'GET')) {
  say('owner', argValue('-q', '--jq') === '.type' ? '${ownerType}' : JSON.stringify({ type: '${ownerType}' }));
} else if (args[0] === 'api' && args.includes('graphql') && (!method || method === 'POST')
    && !/\\b(?:mutation|items)\\b/.test(query) && /\\bfields\\s*\\(/.test(query)
    && /\\b${ownerKey}\\s*\\(\\s*login\\s*:\\s*"${board.owner}"/.test(query)
    && /\\bprojectV2\\s*\\(\\s*number\\s*:\\s*${board.project}\\s*\\)/.test(query)) {
  say('board fields', ${JSON.stringify(JSON.stringify(boardReply))});
} else {
  process.stderr.write('unexpected GitHub request in enrollment fixture');
  process.exitCode = 1;
}`);
  fake('claude', `
if (args.length !== 1 || args[0] !== '--version') process.exit(1);
${blocked ? "process.stderr.write('Claude version probe failed\\n'); process.exitCode = 9;" : "process.stdout.write('2.1.0 (Claude Code)\\n');"}`);

  const retained = keptTerminal('t15', 5, 'finished', {
    ...keptLabels(5), 'fabraik.space': 'spcandidate', 'herdr.space': 'spcandidate',
    'fabraik.runtime': 'codex', 'fabraik.stopped': 'overload',
  });
  const terminals = [{ ...retained.entry, agent: 'codex', cwd: clone }];
  fake('hc', `
if (${unreadableInventory === 'hc'} && args[0] === 'get') process.exit(1);
if (args[0] === 'ls') process.stdout.write(args.includes('--all') ? ${JSON.stringify(JSON.stringify({
    ...JSON.parse(NO_TERMINALS), terminals: blocked ? [] : terminals,
  }))} : ${JSON.stringify(NO_TERMINALS)});
else if (args[0] === 'get' && args.includes('t10')) process.stdout.write(${JSON.stringify(JSON.stringify({
    ...liveRecord(), address: 't10', cwd: clone,
  }))});
else if (args[0] === 'get' && args.includes('t15')) process.stdout.write(${JSON.stringify(JSON.stringify({
    ...retained.record, cwd: clone, argv: ['codex'], status: { app: 'codex', state: 'done' },
  }))});
else process.exitCode = 1;`);

  const gitState = () => [root, ...projects.map(({ path }) => path)].map((path) => [
    git(path, 'rev-parse', 'HEAD'), git(path, 'show-ref'), git(path, 'status', '--porcelain=v1', '--untracked-files=all'),
    readFileSync(join(path, '.git', 'config'), 'utf8'),
  ]);
  const before = gitState();
  return (status) => {
    const fixtureSecret = 'enrollment-fixture-secret';
    const result = run(['check-enrollment', '--project', name], { GH_TOKEN: fixtureSecret, CLAUDE_CODE_OAUTH_TOKEN: fixtureSecret });
    const said = result.stdout + result.stderr;
    assert.equal(said.includes(fixtureSecret), false, 'enrollment output does not expose credentials');
    assert.equal(result.status, status, said);
    assert.equal(readFileSync(listPath, 'utf8'), list);
    assert.deepEqual(gitState(), before);
    const history = calls();
    const reads = history.flatMap(({ read }) => read ? [read] : []);
    if (listBoardProject === 0) {
      assert.deepEqual(history.filter(({ tool }) => ['gh', 'herdr-app', 'hc'].includes(tool)), [], 'an invalid list prevents GitHub and Herdr reads');
    } else if (home) {
      assert.ok(!reads.includes('settings') && reads.includes('board fields'), 'reads no settings from GitHub and the listed board fields');
      // Where each Git call runs, after its leading -C, -c and --no-optional-locks options, and its verb.
      const homeReads = history.filter(({ tool }) => tool === 'git').filter(({ args, cwd }) => {
        let at = cwd;
        let gitArgs = args;
        while (['-C', '-c', '--no-optional-locks'].includes(gitArgs[0])) {
          if (gitArgs[0] === '-C') at = gitArgs[1];
          gitArgs = gitArgs.slice(gitArgs[0] === '--no-optional-locks' ? 1 : 2);
        }
        return at === root && ['show', 'cat-file'].includes(gitArgs[0]);
      });
      assert.notEqual(homeReads.length, 0, 'the Home\'s main is read by a local show or cat-file');
    } else {
      assert.ok(reads.includes('settings') && reads.includes('board fields'), 'reads the listed repository at main and the listed board fields');
    }
    assert.equal(history.filter(({ tool }) => tool === 'gh').length, reads.length, 'GitHub receives only enrollment reads');
    if (mainRuntimes) assert.deepEqual(reads.sort(), ['board fields', 'owner', home ? 'repository id' : 'settings']);
    assert.deepEqual(history.filter(({ tool }) => tool === 'claude').map(({ args }) => args), [['--version']]);
    for (const { tool, args } of history) {
      if (tool === 'git') {
        let gitArgs = args;
        while (['-C', '-c', '--no-optional-locks'].includes(gitArgs[0])) {
          gitArgs = gitArgs.slice(gitArgs[0] === '--no-optional-locks' ? 1 : 2);
        }
        const [verb, operation] = gitArgs;
        assert.ok(['rev-parse', 'status', 'show', 'show-ref', 'ls-tree', 'for-each-ref', 'cat-file'].includes(verb)
          || (verb === 'config' && ['--get', '--get-all', 'get'].includes(operation))
          || (verb === 'remote' && ['get-url', '-v', '--verbose'].includes(operation))
          || (verb === 'worktree' && operation === 'list'), `unexpected Git call: ${args.join(' ')}`);
      }
      if (tool === 'herdr-app') assert.equal(args[0], 'ls');
      if (tool === 'hc') assert.ok(['ls', 'get'].includes(args[0]), `unexpected Herdr call: ${args.join(' ')}`);
    }
    return said;
  };
}

// new behaviour
test('Home enrollment passes with both read-only Herdr warnings', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: ENROLLED_HOME })(0);
  for (const result of [/^PASS Home list entry\b/m, /^PASS Clone origin\b/m, /^PASS Claude Code\b/m,
    /^PASS Main Herdr setting\b/m, /^PASS Board schema\b/m, /^PASS Folder key\b/m]) assert.match(said, result);
  const warnings = said.match(/^WARN\b.*$/gm) ?? [];
  assert.equal(warnings.length, 2, said);
  assert.ok(warnings.some((line) => /\bCoordinator\b/.test(line)), said);
  assert.ok(warnings.some((line) => /\bretained Codex job\b/i.test(line)), said);
});

// new behaviour: the Home, not the product, decides Herdr; a launch needs the clone at the Home's projects/<name> under a
// portable name; and the entry must record the repository ID GitHub gives its origin, which enrollment prints to record.
test("ANTI-REGRESSION: Home enrollment reads Herdr from the Home's main, refuses a clone outside projects/<name> or a non-portable name, and prints the origin's repositoryId for a legacy or mismatched entry", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const failures = (said) => said.match(/^FAIL [^.]+(?=\.)/gm);
  const recorded = { repositoryId: CANDIDATE_ID, cardKinds: { labels: HOME_KIND_LABELS } };

  const homeOn = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: false, ...recorded } })(0);
  for (const result of [/^PASS Main Herdr setting\b/m, /^PASS Repository ID\b/m, /^PASS Folder key\b/m]) assert.match(homeOn, result);
  const homeOff = enrollmentFixture(t, false, { home: { herdr: false, productHerdr: true, ...recorded } })(1);
  assert.deepEqual(failures(homeOff), ['FAIL Main Herdr setting'], homeOff);

  const service = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: true, folder: 'candidate-service', ...recorded } })(1);
  assert.deepEqual(failures(service), ['FAIL Folder key'], service);
  const spaced = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: true, name: 'Example Project', slug: 'example-project', ...recorded } })(1);
  assert.deepEqual(failures(spaced), ['FAIL Folder key'], spaced);

  for (const [row, home] of /** @type {[string, EnrollmentHome][]} */ ([
    ['a legacy entry', { herdr: true, productHerdr: true, cardKinds: { labels: HOME_KIND_LABELS } }],
    ['the right slug with the wrong ID', { herdr: true, productHerdr: true, repositoryId: 'R_kgDOOther', cardKinds: { labels: HOME_KIND_LABELS } }],
  ])) {
    const said = enrollmentFixture(t, false, { home })(1);
    assert.deepEqual(failures(said), ['FAIL Repository ID'], `${row}: ${said}`);
    assert.ok(said.includes(CANDIDATE_ID), `${row}: the origin's ID is printed; ${said}`);
  }
});

// existing behaviour
test('ANTI-REGRESSION: Home enrollment discloses unreadable Herdr inventory without failing', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  for (const unreadableInventory of /** @type {const} */ (['herdr-app', 'hc'])) {
    const said = enrollmentFixture(t, false, { unreadableInventory, home: ENROLLED_HOME })(0);
    assert.match(said, /^WARN Herdr warnings unavailable\b/m);
    assert.doesNotMatch(said, /^WARN\b.*\b(?:Coordinator|retained Codex job)\b/im);
  }
});

// new behaviour
test('Home enrollment names unmet prerequisites and exits nonzero', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  // The name's folder shares its project key, candidate-name, with the other coordinated entry's.
  const said = enrollmentFixture(t, true, { home: { ...ENROLLED_HOME, herdr: false, name: 'candidate.name' } })(1);
  for (const result of [/^PASS Home list entry\b/m, /^FAIL Clone origin\b.*enrolled-owner\/other-repository\b/m,
    /^FAIL Claude Code\b.*(?:--version|version probe)/im, /^FAIL Main Herdr setting\b.*\bfalse\b/m,
    /^FAIL Board schema\b.*\bReady for enrollment\b/m, /^FAIL Folder key\b.*\bcandidate-name\b/m]) assert.match(said, result);
});

// new behaviour
test('Home enrollment reports the invalid list entry cause', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { listBoardProject: 0 })(1);
  assert.match(said, /^WARN\b.*unavailable.*verified Home list entry\b/im);
  assert.match(said, /^FAIL Home list entry\b.*\bcandidate\b.*\bboard\b.*\bproject number\b.*\b1 or more\b/im);
});

// new behaviour
test('Home enrollment names the closed board', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { boardClosed: true, mainRuntimes: ['claude', 'codex'], home: ENROLLED_HOME })(1);
  assert.deepEqual(said.match(/^FAIL [^.]+(?=\.)/gm), ['FAIL Board schema'], said);
  assert.match(said, /^FAIL Board schema\b.*\bproject 8 is closed\b/im);
});

// new behaviour
test('Home enrollment refuses Codex-only main settings', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { mainRuntimes: ['codex'], home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Main Herdr setting\b(?=.*\bcodex\b)(?=.*\bclaude\b)(?=.*\brequir(?:es?|ed)\b)/im);
});

// The card kinds the issue-types install guide gives an organization board, written by hand.
const ORG_KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };
const productKinds = (labels) => `export const TRACKER = 'github';
export const KIND_LABELS = ${JSON.stringify(labels)};`;
const cardKindsFailures = (said) => said.match(/^FAIL [^.]+(?=\.)/gm);
// The host's own labels with the task label replaced by one longer than every label it joins, so it is unique and the
// map differs from the Home's labels whatever the host's board configuration declares.
const NOT_HOME_KIND_LABELS = { ...KIND_LABELS, task: Object.values(KIND_LABELS).join('-') };

// The warning enrollment prints where both the clone's fetched main and the entry declare card kinds, the cause it fails with
// where neither does, and the value-to-record lines it never prints, as card #442's plan fixes them.
const BOTH_KINDS_WARNING = "WARN The entry's cardKinds is ignored: the clone's fetched main declares .agents/card-kinds.json. Remove cardKinds from the entry.";
const NO_KINDS_CAUSE = 'project "candidate" declares no card kinds: its clone\'s fetched main has no .agents/card-kinds.json and its entry records no cardKinds';
const recordLines = (said) => said.split('\n').filter((line) => line.startsWith('Record "cardKinds":'));

// new behaviour: card #442. Oracle: the card's words, that enrollment reads a project's card kinds from its clone's fetched main
// and never runs the clone's code. The clone's board-config.mjs writes a marker when imported, and the fetched-main file labels
// the task kind unlike that configuration and the entry, so a pass where the entry records none can come only from the file.
test("ANTI-REGRESSION: Home enrollment never imports a verified clone's board-config.mjs and reads card kinds from its fetched main", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const marker = join(realpathSync(mkdtempSync(join(tmpdir(), 'enrollment-marker-'))), 'evaluated');
  t.after(() => rmSync(dirname(marker), { recursive: true, force: true }));
  const productConfig = `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'evaluated');
${productKinds(HOME_KIND_LABELS)}`;
  const fetchedKinds = JSON.stringify({ labels: NOT_HOME_KIND_LABELS });
  for (const [row, cardKinds, warned] of /** @type {[string, object | undefined, boolean][]} */ ([
    ['the entry also records cardKinds', { labels: HOME_KIND_LABELS }, true],
    ['the entry records none', undefined, false],
  ])) {
    const said = enrollmentFixture(t, false, { productConfig, fetchedKinds, home: { ...ENROLLED_HOME, cardKinds } })(0);
    assert.match(said, /^PASS Card kinds\b/m, `${row}: ${said}`);
    assert.equal(existsSync(marker), false, `${row}: the clone's board-config.mjs was imported`);
    assert.equal(said.split('\n').includes(BOTH_KINDS_WARNING), warned, `${row}: ${said}`);
  }
});

// new behaviour: card #442. Oracle: the card's words, that the clone's fetched-main card-kinds file declares the project's card
// kinds, types only where an organization owns the board. The entry records none, so only the file can pass the check.
test("Home enrollment checks the card kinds the clone's fetched main declares, types only on an organization board", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const home = { ...ENROLLED_HOME, cardKinds: undefined };
  const labelsOnly = enrollmentFixture(t, false, { fetchedKinds: JSON.stringify({ labels: NOT_HOME_KIND_LABELS }), home })(0);
  assert.match(labelsOnly, /^PASS Card kinds\b/m, labelsOnly);

  const fetchedKinds = JSON.stringify({ labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES });
  const organization = enrollmentFixture(t, false, { ownerType: 'Organization', fetchedKinds, home })(0);
  assert.match(organization, /^PASS Card kinds\b/m, organization);
});

// new behaviour: card #442. Oracle: the plan's missing-source cause, for a clone whose fetched main has no card-kinds file and
// whose entry records no cardKinds; enrollment prints no value to record.
test('Home enrollment fails card kinds for a clone declaring none in its fetched main or entry', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: undefined } })(1);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.ok(said.split('\n').some((line) => line.startsWith('FAIL Card kinds') && line.includes(NO_KINDS_CAUSE)), said);
  assert.deepEqual(recordLines(said), [], said);
});

// new behaviour: card #442. Oracle: the card's words, that an unusable fetched-main card-kinds file fails its project with no
// fallback to the entry, and that types need an organization's board. The entry keeps valid card kinds, so a fallback passes.
test('Home enrollment fails card kinds for a fetched-main file that is malformed or declares types on a user-owned board', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const malformed = enrollmentFixture(t, false, { fetchedKinds: '{"labels":', home: ENROLLED_HOME })(1);
  assert.deepEqual(cardKindsFailures(malformed), ['FAIL Card kinds'], malformed);
  assert.match(malformed, /^FAIL Card kinds\b.*\.agents\/card-kinds\.json/m, malformed);

  const fetchedKinds = JSON.stringify({ labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES });
  const typed = enrollmentFixture(t, false, { fetchedKinds, home: ENROLLED_HOME })(1);
  assert.deepEqual(cardKindsFailures(typed), ['FAIL Card kinds'], typed);
  assert.match(typed, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, typed);
});

// new behaviour: a clone whose origin did not verify is never asked for its code
test('Home enrollment never imports the product configuration of a clone whose origin did not verify', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const marker = join(realpathSync(mkdtempSync(join(tmpdir(), 'enrollment-marker-'))), 'evaluated');
  t.after(() => rmSync(dirname(marker), { recursive: true, force: true }));
  const productConfig = `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'evaluated');
${productKinds(HOME_KIND_LABELS)}`;
  const said = enrollmentFixture(t, false, { rewriteOrigin: true, productConfig, home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Clone origin\b/m, said);
  assert.match(said, /^FAIL Card kinds\b.*Unavailable without a verified clone origin\./m, said);
  assert.equal(existsSync(marker), false, 'the product configuration was evaluated');
});

// new behaviour: a script-free clone's entry may declare its own labels, and types only where the board is an organization's
test("Home enrollment accepts a script-free clone's declared card kinds, types only on an organization board", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const labelsOnly = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: NOT_HOME_KIND_LABELS } } })(0);
  assert.match(labelsOnly, /^PASS Card kinds\b/m, labelsOnly);

  const typed = { labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES };
  const organization = enrollmentFixture(t, false, { ownerType: 'Organization', home: { ...ENROLLED_HOME, cardKinds: typed } })(0);
  assert.match(organization, /^PASS Card kinds\b/m, organization);

  const user = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: typed } })(1);
  assert.deepEqual(cardKindsFailures(user), ['FAIL Card kinds'], user);
  assert.match(user, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, user);
});

// new behaviour: card #442. Oracle: the card's words, that enrollment prints no value to record, so a script-free clone's entry
// that declares types on a personal board fails with its cause alone.
test("Home enrollment fails a script-free clone's entry that declares types on a personal board, printing no value to record", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: NOT_HOME_KIND_LABELS, types: ORG_KIND_TYPES } } })(1);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.match(said, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, said);
  assert.deepEqual(recordLines(said), [], said);
});

// new behaviour: a recorded value that is not a card-kind declaration is named, with its problem
test('Home enrollment fails card kinds that are malformed, naming cardKinds', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: { epic: 'epic' } } } })(1);
  assert.match(said, /^PASS Home list entry\b/m, said);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.match(said, /^FAIL Card kinds\b(?=.*\bcardKinds\b)(?=.*needs labels mapping exactly the kinds)/m, said);
});

// new behaviour
test('Home enrollment checks the effective clone origin', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { rewriteOrigin: true, home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Clone origin\b.*\benrolled-owner\/other-repository\b/m);
});

// new behaviour
test('coordinator home: start --project refuses a name the home does not coordinate, before any Herdr call', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  const refused = run(['start', '--project', 'idle', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = refused.stdout + refused.stderr;
  assert.notEqual(refused.status, 0, said);
  assert.ok(said.includes(`${join(root, '.agents', 'home-projects.json')}: project "idle" is not marked "coordinated": true`), said);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc' || tool === 'herdr-app'), []);
});

// new behaviour
test("coordinator home: start --project starts only on the project's own Ready state", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const { label, enrolled, configured, started } of [
    { label: "the project's card 5 is Ready and the home's is absent", enrolled: [enrolledIssue(5)], configured: [], started: true },
    { label: "the home's card 5 is Ready and the project's is in Backlog", enrolled: [enrolledIssue(5, 'Backlog')], configured: [issue(5)], started: false },
  ]) {
    const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
      tracker: { nodes: configured, comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage(enrolled) } } });
    writeHomeList(root, true);
    // The home owns the job's workflow version, which declares project-bound publication on its fetched main.
    mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
    writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
    pinGit(root, 'add', WORKFLOW_CAPABILITIES);
    pinGit(root, 'commit', '-m', 'Workflow capabilities');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
    const said = `${label}: ${ran.stdout}${ran.stderr}`;
    const launches = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    if (started) {
      assert.equal(ran.status, 0, said);
      assert.equal(launches.length, 1, said);
      assert.ok(launches[0].args.includes('PRE_APPROVED_RUN_REPO=R_enrolled'), `${said}\n${launches[0].args.join(' ')}`);
    } else {
      assert.equal(ran.status, 1, said);
      assert.ok(ran.stdout.split('\n').includes('Card 5 is not a startable Ready card.'), said);
      assert.deepEqual(launches, [], said);
    }
    const boardQueries = calls().filter(({ tool }) => tool === 'gh')
      .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
    assert.ok(boardQueries.length > 0, `${label}: the board is read`);
    for (const query of boardQueries) {
      assert.match(query, /\buser\(login:"enrolled-owner"\)/, label);
      assert.match(query, /\bprojectV2\(number:7\)/, label);
    }
  }
});

// new behaviour
test("coordinator home: unfinished --project reads the project's issues", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5 has a job branch and worktree but is not on the enrolled board read, so its issue is read: it is closed.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    repository: { branches: [5], worktrees: [5] },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) }, issues: { 5: 'CLOSED' } } });
  writeHomeList(root);
  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#5 held: its card is closed, sweep class unknown');
  const views = calls().filter(({ tool, args }) => tool === 'gh' && args[0] === 'issue' && args[1] === 'view');
  assert.ok(views.length > 0, 'the card missing from the board read is read from its issue');
  for (const { args } of views) assert.equal(args[args.indexOf('--repo') + 1], `${ENROLLED_OWNER}/enrolled`, args.join(' '));
});

// new behaviour
test("ANTI-REGRESSION: coordinator home unfinished displays the enrolled project's proven closed-card sweep class", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    useRealGit: true, tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) },
      issues: { 5: 'CLOSED' }, emptyMergedHead: 'job/5' } });
  writeHomeList(root);
  const enrolled = join(dirname(root), 'enrolled');
  pinGit(enrolled, 'commit', '--allow-empty', '-m', 'Enrolled job tip');
  const tip = pinGit(enrolled, 'rev-parse', 'HEAD');
  pinGit(enrolled, 'update-ref', 'refs/heads/job/5', tip);
  pinGit(enrolled, 'update-ref', 'refs/remotes/origin/main', tip);

  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner'], { GIT_ALLOW_PROTOCOL: 'file' });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#5 held: its card is closed, sweep class nothing-own\n');
  const trace = calls();
  const repo = `${ENROLLED_OWNER}/enrolled`;
  const views = trace.filter(({ tool, args }) => tool === 'gh' && args[0] === 'issue' && args[1] === 'view');
  assert.ok(views.length > 0, 'the closed card is read from its issue');
  for (const { args } of views) assert.equal(args[args.indexOf('--repo') + 1]?.replace(/^github\.com\//, ''), repo, args.join(' '));
  const merged = trace.filter(({ tool, args }) => tool === 'gh' && args[0] === 'pr' && args[1] === 'list' &&
    args[args.indexOf('--state') + 1] === 'merged');
  assert.ok(merged.length > 0, 'the merged pull requests are read');
  for (const { args } of merged) {
    assert.equal(args[args.indexOf('--head') + 1], 'job/5', args.join(' '));
    assert.equal(args[args.indexOf('--repo') + 1], `github.com/${repo}`, args.join(' '));
  }
  assert.deepEqual(trace.filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) ||
    (tool === 'herdr-app' && args[0] !== 'ls')), []);
});

// new behaviour
test('coordinator home: a Codex default runtime for an enrolled project is refused before any label, send or run', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  // The home's Coordinator runs Codex, so a fresh job with no override, choice or record defaults to Codex.
  job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: home };
  const hooks = [];
  const status = await job.start(5, { coordinatorRoot: home,
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches: [] }),
    checkCodexHooks: async () => {
      hooks.push('checked');
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: () => null, platform: 'win32' });
  assert.equal(status, 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    'Card 5 not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.');
  assert.deepEqual(changingCalls(job), []);
  assert.deepEqual(hooks, [], 'no Codex hooks are checked');
});

// new behaviour
test("coordinator home: cards --project lists the project's Ready cards from its own board", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The configured board holds Ready card 5 and the enrolled board Ready card 6. The run inherits a Git directory naming the
  // `idle` clone, whose origin is another repository, so the enrolled clone's origin is read only with that variable removed.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled', 'idle'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [issue(5)], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
  writeHomeList(root);
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner'], { GIT_DIR: join(dirname(root), 'idle', '.git') });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#6 Enrolled card 6');
  const queries = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
  assert.ok(queries.length > 0, 'the board is read');
  for (const query of queries) {
    assert.match(query, /\buser\(login:"enrolled-owner"\)/);
    assert.match(query, /\bprojectV2\(number:7\)/);
  }
});

// The wire home's list with its `enrolled` entry recording `cardKinds`, in place of the labels writeHomeList records.
/** @param {string} root @param {object | undefined} cardKinds */
function recordCardKinds(root, cardKinds) {
  const listPath = join(root, '.agents', 'home-projects.json');
  const list = JSON.parse(readFileSync(listPath, 'utf8'));
  list.projects[0].cardKinds = cardKinds;
  writeFileSync(listPath, JSON.stringify(list));
  return listPath;
}
// An organization project's recorded card kinds, whose epic is the native type Initiative.
const INITIATIVE_KINDS = { labels: HOME_KIND_LABELS, types: { epic: 'Initiative', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' } };
const TYPE_EPIC_LABELS = { ...HOME_KIND_LABELS, epic: 'type: epic' };

// new behaviour
test("coordinator home: cards --project leaves out the project's epics by the epic label its Home records, not the Home's own", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(6, 'Ready', { labels: ['type: epic'] }), enrolledIssue(7, 'Ready', { labels: ['epic'] }), enrolledIssue(8)]) } } });
  writeHomeList(root);
  recordCardKinds(root, { labels: TYPE_EPIC_LABELS });
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\n#8 Enrolled card 8\n');
});

// new behaviour
test('coordinator home: a fresh start --project of a Ready card its Home records as an epic launches nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5, 'Ready', { labels: ['type: epic'] })]) } } });
  writeHomeList(root, true);
  recordCardKinds(root, { labels: TYPE_EPIC_LABELS });
  mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(root, 'commit', '-m', 'Workflow capabilities');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = `${ran.stdout}${ran.stderr}`;
  assert.equal(ran.status, 1, said);
  assert.ok(ran.stdout.split('\n').includes('Card 5 is not a startable Ready card.'), said);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run'), [], said);
});

// new behaviour
test('coordinator home: cards for an enrolled organization project reads issue types and leaves out the cards of its recorded epic type', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS }, ownerType: 'Organization',
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(5, 'Ready', { issueType: 'Initiative' }), enrolledIssue(6, 'Ready', { labels: ['epic'], issueType: 'Task' }), enrolledIssue(7, 'Ready', { issueType: 'Task' })], 'organization') } } });
  writeHomeList(root);
  recordCardKinds(root, INITIATIVE_KINDS);
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\n');
  const queries = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
  assert.ok(queries.length > 0, 'the board is read');
  for (const query of queries) assert.ok(query.includes('issueType { name }'), query);
});

// The refusal's cause, shown after the home list's path, for the enrolled entry.
const KINDS_TAIL = ', so its epics cannot be told; run check-enrollment for it and act on what it reports';

// new behaviour
test('ANTI-REGRESSION: coordinator home: cards --project refuses, naming cardKinds, a coordinated project whose card kinds are malformed, before any GitHub read of it', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
  writeHomeList(root);
  const listPath = recordCardKinds(root, { labels: {} });
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  const said = `${listed.stdout}${listed.stderr}`;
  assert.equal(listed.status, 1, said);
  assert.equal(listed.stdout, `The startable Ready cards are unknown: ${listPath}: project "enrolled" records a cardKinds that needs labels mapping exactly the kinds epic, feature, task, bug, docs to non-empty strings${KINDS_TAIL}\n`);
  const reads = calls().filter(({ tool, args }) => tool === 'gh' && (args.some((arg) => arg.includes('users/enrolled-owner')) || args.some((arg) => /\bprojectV2\(/.test(arg))));
  assert.deepEqual(reads, [], said);
});

// new behaviour
test('ANTI-REGRESSION: coordinator home: a fresh start --project refuses, naming cardKinds, a coordinated project recording issue types on a personal board', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
  writeHomeList(root, true);
  const listPath = recordCardKinds(root, INITIATIVE_KINDS);
  mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(root, 'commit', '-m', 'Workflow capabilities');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = `${ran.stdout}${ran.stderr}`;
  assert.equal(ran.status, 1, said);
  assert.ok(ran.stdout.split('\n').includes(`Card 5 not started: ${listPath}: project "enrolled" records a cardKinds with types, which only an organization's board has, but its board owner enrolled-owner is a User${KINDS_TAIL}`), said);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run'), [], said);
});

const CARD_KINDS_FILE = '.agents/card-kinds.json';
// Commits `content` as the clone's card-kinds file, a symbolic link to `link` where given, and moves its fetched main there.
/** @param {string} clone @param {string | Buffer | { link: string }} content */
function commitFetchedKinds(clone, content) {
  const file = join(clone, CARD_KINDS_FILE);
  mkdirSync(dirname(file), { recursive: true });
  if (typeof content === 'object' && !Buffer.isBuffer(content)) symlinkSync(content.link, file);
  else writeFileSync(file, content);
  pinGit(clone, 'add', '--', CARD_KINDS_FILE);
  pinGit(clone, 'commit', '-m', 'Card kinds');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}
const projectBoardReads = (calls) => calls().filter(({ tool, args }) => tool === 'gh' && args.some((arg) => /\bprojectV2\(/.test(arg)));

// new behaviour: card #442. Oracle: the card's words, that Home reads a project's card kinds from its clone's fetched main and
// nowhere else. Fetched main types the epic Initiative and labels it `epic`; the entry, a local commit, the checkout and a
// replace ref each tell another set of cards as epics, so only the fetched-main file lists card 7 alone.
test("ANTI-REGRESSION: coordinator home: cards --project tells epics by the clone's fetched-main card-kinds file, not its checkout or the Home entry", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS }, ownerType: 'Organization',
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(5, 'Ready', { issueType: 'Initiative' }), enrolledIssue(6, 'Ready', { labels: ['epic'], issueType: 'Task' }), enrolledIssue(7, 'Ready', { issueType: 'Task' })], 'organization') } } });
  // The entry records labels only, whose epic label is `epic`.
  writeHomeList(root);
  const clone = projectFolder(root, 'enrolled');
  commitFetchedKinds(clone, JSON.stringify(INITIATIVE_KINDS));
  // A replace ref swaps the fetched file's blob for one whose epic type is Task.
  const swapped = join(dirname(root), 'swapped-card-kinds.json');
  writeFileSync(swapped, JSON.stringify({ labels: HOME_KIND_LABELS, types: { ...INITIATIVE_KINDS.types, epic: 'Task', task: 'Initiative' } }));
  pinGit(clone, 'replace', pinGit(clone, 'rev-parse', `refs/remotes/origin/main:${CARD_KINDS_FILE}`), pinGit(clone, 'hash-object', '-w', '--', swapped));
  // Labels only, whose epic label is `other`: committed on the local branch alone, then changed again in the checkout.
  const otherKinds = { labels: { ...HOME_KIND_LABELS, epic: 'other' } };
  writeFileSync(join(clone, CARD_KINDS_FILE), JSON.stringify(otherKinds));
  pinGit(clone, 'commit', '-am', 'Local card kinds');
  writeFileSync(join(clone, CARD_KINDS_FILE), JSON.stringify(otherKinds, null, 2));
  const plain = spawnSync('git', ['show', `refs/remotes/origin/main:${CARD_KINDS_FILE}`], { cwd: clone, encoding: 'utf8', env: gitEnvironment() });
  assert.match(plain.stdout, /"epic":"Task"/, `the replace ref is followed by a plain read: ${plain.stderr}`);

  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\n');
});

// new behaviour: card #442. Oracle: the card's words, that an unusable fetched-main card-kinds file refuses its project, naming
// the file, rather than falling back, and never shows what the file holds. The entry keeps valid card kinds in every row, so a
// fallback lists card 6, and each row's file holds the marker.
test('ANTI-REGRESSION: coordinator home: cards --project refuses a project whose fetched-main card-kinds file is unusable, and never falls back', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const marker = 'MARKER_442_FILE_BYTES';
  const validWith = (epic) => JSON.stringify({ labels: { ...HOME_KIND_LABELS, epic } });
  /** @type {[string, (clone: string, scratch: string) => void][]} */
  const rows = [
    ['not JSON', (clone) => commitFetchedKinds(clone, `{"labels":{"epic":"${marker}`)],
    ['the wrong shape', (clone) => commitFetchedKinds(clone, JSON.stringify({ labels: { epic: marker } }))],
    ['a symbolic link', (clone) => commitFetchedKinds(clone, { link: validWith(marker) })],
    ['a control character in a name', (clone) => commitFetchedKinds(clone, validWith(`${marker}\u0007`))],
    ['invalid UTF-8', (clone) => commitFetchedKinds(clone, Buffer.concat([Buffer.from(`{"labels":{"epic":"${marker}`), Buffer.from([0xff]),
      Buffer.from('","feature":"enhancement","task":"task","bug":"bug","docs":"documentation"}}')]))],
    ['types on a User board', (clone) => commitFetchedKinds(clone, JSON.stringify({ ...INITIATIVE_KINDS, types: { ...INITIATIVE_KINDS.types, epic: marker } }))],
    ['origin/main naming a blob, not a commit', (clone) => {
      commitFetchedKinds(clone, validWith(marker));
      pinGit(clone, 'update-ref', '--no-deref', 'refs/remotes/origin/main', pinGit(clone, 'rev-parse', `HEAD:${CARD_KINDS_FILE}`));
    }],
    ['a missing promisor object', (clone, scratch) => {
      // A blob-filtered clone, with no checkout, of a source whose main holds the file, so the clone has its tree but not its blob.
      const source = committedRoot(join(scratch, 'kinds-source'), pinGit, { [CARD_KINDS_FILE]: validWith(marker) });
      const bare = join(scratch, 'kinds-source.git');
      pinGit(scratch, 'clone', '--quiet', '--bare', source, bare);
      pinGit(bare, 'config', 'uploadpack.allowFilter', 'true');
      rmSync(clone, { recursive: true, force: true });
      pinGit(scratch, 'clone', '--quiet', '--no-checkout', '--filter=blob:none', '--origin', 'source', pathToFileURL(bare).href, clone);
      pinGit(clone, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/enrolled.git`);
      pinGit(clone, 'update-ref', 'refs/remotes/origin/main', 'refs/remotes/source/main');
      const held = spawnSync('git', ['cat-file', '-e', `refs/remotes/origin/main:${CARD_KINDS_FILE}`], { cwd: clone, env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' } });
      assert.notEqual(held.status, 0, 'the clone already holds the blob its fetched main names');
    }],
  ];
  for (const [row, build] of rows) {
    await t.test(row, (st) => {
      const { root, calls, run } = wireFixture(st, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
        tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
      writeHomeList(root);
      build(projectFolder(root, 'enrolled'), dirname(root));
      const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
      const said = `${listed.stdout}${listed.stderr}`;
      assert.equal(listed.status, 1, said);
      assert.ok(listed.stdout.includes(CARD_KINDS_FILE), said);
      assert.ok(!said.includes(marker), said);
      assert.deepEqual(projectBoardReads(calls), [], said);
    });
  }
});

// new behaviour
test("coordinator home: unfinished --project reads card details from the project's board", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5 has a job branch and worktree; the configured board holds card 9 and the enrolled board no card.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    repository: { branches: [5], worktrees: [5] },
    tracker: { nodes: [issue(9)], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) }, issues: { 5: 'CLOSED' } } });
  writeHomeList(root);
  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#5 held: its card is closed, sweep class unknown');
  const reads = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && arg.includes('fragment CardDetails')));
  assert.ok(reads.length > 0, 'the card details are read');
  for (const query of reads) assert.ok(query.includes(`repository(owner:"${ENROLLED_OWNER}" name:"enrolled")`), query);
});

// new behaviour
test("coordinator home: follow-main --project updates the project's clone, not the home", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, main: homeOid, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeHomeList(root);
  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assert.match(report, ROOT_ADVANCED);
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), fetchedOid);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), homeOid, "the home's main stays");
});

// existing behaviour
test("coordinator home: follow-main --project is not held by another enrolled project's live job", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of `other` is live in its own space; `--project enrolled` judges only enrolled's root and jobs, so it still updates.
  const listing = (_name, home) => ({ spaces: [withCoordinator(space('sphome', 'Wire Project', [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const { root, main: homeOid, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed, 'ls:--json': listed, 'get:t5:--json': record } });
  const entry = (name, project) => ({ name, path: join(dirname(root), name), repository: `${ENROLLED_OWNER}/${name}`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project }, coordinated: true });
  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'home-projects.json'), JSON.stringify({ projects: [entry('enrolled', 7), entry('other', 8)] }));
  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), fetchedOid);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), homeOid, "the home's main stays");
});

// The home's root with its project list committed, and the main `commit` makes fetched while the root stays at the list's commit.
function homeRootBehind(root, commit) {
  pinGit(root, 'add', '.agents/home-projects.json');
  pinGit(root, 'commit', '-m', 'Home project list');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  commit();
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  return { localOid, fetchedOid };
}
// Commits the home's project list as `edit` changes its parsed projects.
function editCoordinatedList(home, edit) {
  const path = join(home, '.agents', 'home-projects.json');
  const list = JSON.parse(readFileSync(path, 'utf8'));
  edit(list.projects);
  writeFileSync(path, JSON.stringify(list));
  pinGit(home, 'commit', '-am', 'Edit the home project list');
}

// new behaviour
test("coordinator home: follow-main holds the home's root while a job of an enrolled project uses it", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The job belongs to the second of two coordinated projects, the first being idle. Its folder is only compared between its
  // listing and its record, so any one absolute path serves. A live job holds the home's root while fetched main changes
  // the home's project list, here the job's own project's board number; a retained one while it changes a shared contract,
  // the capability marker included.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const cwd = '/other';
  const listed = (state) => JSON.stringify({ terminals: [{ address: 't5', state, cwd }] });
  const record = (state) => JSON.stringify({ ...liveRecord({ state }), address: 't5', cwd,
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const jobKey = 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json';
  const empty = (root) => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  for (const { label, status, report, replies, commit } of [
    { label: 'retained', status: 7, report: /retained job record t5\b/,
      replies: { [jobKey]: listed('finished'), 'get:t5:--json': record('finished') },
      commit: (root) => {
        mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
        writeFileSync(join(root, 'scripts', 'lib', 'workflow-pin.mjs'), '// pin\n');
        pinGit(root, 'add', 'scripts/lib/workflow-pin.mjs');
        pinGit(root, 'commit', '-m', 'Fetched main');
      } },
    { label: 'capability', status: 7, report: /retained job record t5\b/,
      replies: { [jobKey]: listed('finished'), 'get:t5:--json': record('finished') },
      commit: (root) => {
        mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
        writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
        pinGit(root, 'add', WORKFLOW_CAPABILITIES);
        pinGit(root, 'commit', '-m', 'Fetched main');
      } },
    { label: 'idle', status: 0, report: ROOT_ADVANCED, replies: {}, commit: empty },
    { label: 'live', status: 7, report: /^live: Root update held: the home's project list changes while a job of project other is live or retained\.$/m,
      commit: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }),
      replies: { [jobKey]: listed('live'), 'ls:--json': listed('live'), 'get:t5:--json': record('live') } },
  ]) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'],
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, ...replies } });
    writeCoordinatedList(root, ['enrolled', 'other']);
    const { localOid, fetchedOid } = homeRootBehind(root, () => commit(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${label}: ${followed.stdout}${followed.stderr}`;
    assert.equal(followed.status, status, said);
    assert.match(said, report, said);
    assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), status === 0 ? fetchedOid : localOid, said);
  }
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when an enrolled project shares its Herdr space", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Herdr lists the enrolled project's folder under the home's own space id, so no read of it could show that project's jobs.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('sphome', 'enrolled', [], null, join(dirname(home), 'enrolled'))] });
  const { root, run } = wireFixture(t, { listing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeCoordinatedList(root, ['enrolled']);
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.includes('Root update unavailable: the local Herdr project space could not be verified.'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when its project list names a project twice", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeCoordinatedList(root, ['enrolled', 'enrolled']);
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.startsWith('Root update unavailable:'), said);
  assert.ok(said.includes('is listed more than once'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when its project list cannot be read", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'home-projects.json'), '{');
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.startsWith('Root update unavailable:'), said);
  assert.ok(said.includes('home-projects.json'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// The two home drain holds, as the plan fixes them, naming the first project in list order whose job is live or retained.
const HOME_LIST_HOLD = (name) => `Root update held: the home's project list changes while a job of project ${name} is live or retained.`;
const HOME_CONTRACT_HOLD = (name) => `Root update held: a home coordinator contract changes while a job of project ${name} is live or retained.`;
const FRESH_STARTS_PAUSE = 'fresh starts pause while a workflow contract change drains';
// The first line of a follow-main report, or the whole output where none starts as one.
const rootReport = (output) => output.split('\n').find((line) => line.startsWith('Root ')) ?? output;
// Commits a home coordinator contract, the coordinator's cleanup module, to the home `root`.
function commitHomeCleanup(root) {
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
  pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
  pinGit(root, 'commit', '-m', 'Change the home coordinator contract');
}

// Runs follow-main against a live Codex job Herdr shows with no foreground, through the real process proof; as in the
// workflow contract's guard test, only the job's /proc entry and /proc/locks are redirected. `locked` says whether the
// redirected /proc/locks shows the process holding the thread writer lock.
function followMainOnCodexJobWithoutForeground(t, locked) {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-codex-proof-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const pid = 2147483647;
  const thread = '7c1e2a90-5b3d-4f6e-8a21-c4d9e0f1a2b3';
  const runStart = '2026-11-27T10:00:00Z';
  const jobFolder = join(scratch, 'job');
  const codexHome = join(scratch, 'codex-home');
  const binary = join(scratch, 'bin', 'codex');
  for (const folder of [jobFolder, dirname(binary), join(codexHome, 'thread-writer-locks')]) mkdirSync(folder, { recursive: true });
  // The absolute launch file, unchanged since Herdr created the terminal.
  writeFileSync(binary, '', { mode: 0o755 });
  const created = Math.floor(lstatSync(binary).ctimeMs);
  // Codex holds an exclusive flock on its thread writer lock, a single-link file unchanged since its birth.
  const lock = join(codexHome, 'thread-writer-locks', `${thread}.lock`);
  closeSync(openSync(lock, 'wx', 0o600));
  const command = [binary, '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const record = { address: 't5', state: 'live', keep: true, cwd: jobFolder, created_ms: created, parent: 't1', pid, reason: null,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...command],
    foreground: null, status: { app: 'codex', state: 'working' },
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1', 'fabraik.card': '5', 'fabraik.runstart': runStart,
      'fabraik.runtime': 'codex', 'fabraik.codexhome': codexHome } };
  // The job's Codex binding, as the host writes it, from t5's own folder, creation time and parent.
  const state = join(scratch, 'state');
  const bindDir = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(bindDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(bindDir, `bind-${createHash('sha256').update(`${jobFolder}\0t5`).digest('hex')}.json`), JSON.stringify({
    version: 1, root: jobFolder, repositoryId: 'R_proof', card: 5, runStart, terminalAddress: 't5', terminalCreatedMs: created,
    parentAddress: 't1', threadId: thread }), { mode: 0o600 });
  const observed = join(scratch, 'proc');
  mkdirSync(observed);
  writeFileSync(join(observed, 'stat'), [`${pid} (codex)`, 'S', 1, pid, 2, 1, pid, ...Array(13).fill(0), 123].join(' '));
  writeFileSync(join(observed, 'cmdline'), `${command.join('\0')}\0`);
  writeFileSync(join(observed, 'locks'), locked ? `1: FLOCK  ADVISORY  WRITE ${pid} 00:20:${lstatSync(lock).ino} 0 EOF\n` : '');
  const preload = join(scratch, 'observe-process.mjs');
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const proc = ${JSON.stringify(`/proc/${pid}`)};
const observed = ${JSON.stringify(observed)};
const observedPath = (path) => {
  if (path === '/proc/locks') return observed + '/locks';
  if (typeof path !== 'string' || (path !== proc && !path.startsWith(proc + '/'))) return path;
  return observed + path.slice(proc.length);
};
for (const name of ['readFileSync', 'readdirSync', 'readlinkSync', 'lstatSync', 'statSync']) {
  const read = fs[name];
  fs[name] = (path, ...args) => read(observedPath(path), ...args);
}
const nativeRealpath = fs.realpathSync.native;
fs.realpathSync.native = (path, ...args) => nativeRealpath(observedPath(path), ...args);
syncBuiltinESMExports();
`);
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: jobFolder }] });
  const { root, main, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [['tbjob5', 'job 5']], null, folder))] }),
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--json': listed,
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--all:--json': listed, 'get:t5:--json': JSON.stringify(record) },
  });
  pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', main);
  const followed = run(['follow-main', main, fetchedOid], { HC_TERMINAL_ID: 't0', XDG_STATE_HOME: state, NODE_OPTIONS: `--import=${preload}` });
  const said = followed.stdout + followed.stderr;
  return { code: followed.status, report: rootReport(said), said, mainNow: pinGit(root, 'rev-parse', 'refs/heads/main'), main };
}

// existing behaviour: the real process proof proves the job, so the root is held.
test('331 the follow-main command holds the root on a live Codex job with no foreground that its real process proof proves', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, report, said, mainNow, main } = followMainOnCodexJobWithoutForeground(t, true);
  assert.deepStrictEqual({ code, report },
    { code: 7, report: 'Root update held: the live job in terminal t5 is running: Codex jobs hold the root in this release.' }, said);
  assert.equal(mainNow, main, said);
});

// existing behaviour: with no process holding the thread writer lock in /proc/locks, the proof fails and the command refuses.
test('331 the follow-main command refuses a live Codex job with no foreground whose real process proof fails', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, report, said, mainNow, main } = followMainOnCodexJobWithoutForeground(t, false);
  assert.deepStrictEqual({ code, report },
    { code: 1, report: 'Root update unavailable: terminal worktree activity could not be verified (stage: job inventory; terminal: t5; cause: Codex process unproven).' }, said);
  assert.equal(mainNow, main, said);
});

// new behaviour: a fresh start waits out a contract drain its own root or, for a project, its home's root still owes
test("ANTI-REGRESSION: a pending contract drain pauses fresh starts in its scope and its home's projects, and still resumes a recorded job", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Own scope: card 5's retained job is pinned to local main, and origin/main changes a shared contract after it, so the
  // root's follow-main would hold. A fresh start of card 6 pauses; card 5's own resume continues.
  const ownScope = async (card) => {
    const root = workflowRepository(t);
    const local = oweContractDrain(root);
    repairWorkflowSnapshot({ cwd: root, commit: local });
    pinGit(root, 'branch', 'job/5');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, local)]), workflowLabels(local));
    launchesReplacement(job, 't20', workflowLabels(local));
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await job.start(card, { git, ...resumeOptions('file') });
    return { code, launches: job.runs().length, paused: job.lines.some((line) => line.includes(FRESH_STARTS_PAUSE)), said: job.lines.join(' | ') };
  };
  // Home scope: the home's origin/main changes only its coordinator contract while project other keeps a retained job t5,
  // so the home's follow-main would hold; a fresh start of the enrolled project's card 5 pauses.
  const projectStart = () => {
    const listing = (name, home, enrolled) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
      space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, projectFolder(home, 'enrolled', enrolled)),
      space('spother', 'other', [['tbotherjob5', 'job 5']], null, projectFolder(home, 'other', enrolled))] });
    const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
    const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
      labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
    const { root, calls, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], enrolled: true, useRealGit: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }),
        'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed, 'get:t5:--json': record },
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
    writeCoordinatedList(root, ['enrolled', 'other'], true);
    homeRootBehind(root, () => commitHomeCleanup(root));
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
    const said = `${ran.stdout}${ran.stderr}`;
    return { code: ran.status, launches: calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').length,
      paused: said.includes(FRESH_STARTS_PAUSE), said };
  };
  const observed = { ownScopeFreshStart: await ownScope(6), projectFreshStart: projectStart(), ownScopeResume: await ownScope(5) };
  const reports = Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...rest }]) => [row, rest])), {
    ownScopeFreshStart: { code: 1, launches: 0, paused: true },
    projectFreshStart: { code: 1, launches: 0, paused: true },
    ownScopeResume: { code: 0, launches: 1, paused: false },
  }, reports);
});

// new behaviour: a settled job of an enrolled project no longer holds the home's root on a non-contract change
test('coordinator home: follow-main advances past a settled enrolled-project job on a non-contract change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true });
  assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
  // A live enrolled-project job whose workflow mark names no commit leaves the home root unreadable, which no hold hides.
  const damaged = await settledJobFollow(t, { home: true, mark: 'no-commit' });
  assert.deepStrictEqual({ code: damaged.code, line: damaged.line, tip: damaged.tip }, { code: 1, tip: 'local',
    line: 'Root update unavailable: its record t5 carries the workflow root mark /not/a/commit, which names no commit.' }, damaged.line);
});

// new behaviour: a live enrolled job's Claude stays at the Home root, so once its Home-owned store and capabilities pass, the
// Linux process observer holds the Home's root update on that terminal, as it holds any live job not yet settled in its worktree.
test("ANTI-REGRESSION: the Home's root update holds a live enrolled job at the Home root on its process, after its Home store and capabilities pass", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home' });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local',
    line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' });
});

// new behaviour: a per-process observation failure names its terminal, PID, stage and errno, and never a path.
const unverified = (errno) => `Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4102; errno: ${errno}).`;
/** @type {[string, SettledChild][]} */
const unavailableHome = [
  ["ANTI-REGRESSION: coordinator home: a /proc folder that is not Chromium's sandbox form stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/proc/x1/fdinfo' }],
  ["ANTI-REGRESSION: coordinator home: a /proc fdinfo path with a suffix is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/proc/4194305/fdinfo/x' }],
  ["ANTI-REGRESSION: coordinator home: a /proc fdinfo path under another folder is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/tmp/job-mount/proc/4194305/fdinfo' }],
  ["ANTI-REGRESSION: coordinator home: a non-dumpable child whose parent works outside the job's worktree leaves the home unavailable",
    { cwdError: 'EACCES', toolOutside: true }],
  ["ANTI-REGRESSION: coordinator home: a Chromium sandbox folder whose parent works outside the job's worktree leaves the home unavailable",
    { cwd: '/proc/4194305/fdinfo', toolOutside: true }],
  ["ANTI-REGRESSION: coordinator home: an enrolled-project job's child whose working folder fails with another error code stays unavailable with its terminal, PID, stage and errno",
    { cwdError: 'EPERM' }],
  ["ANTI-REGRESSION: coordinator home: a Chromium renderer under a sandboxed zygote whose parent works outside the job's worktree leaves the home unavailable",
    { cwd: '/proc/4194305/fdinfo', grandchild: { cwd: '/proc/4194305/fdinfo' }, toolOutside: true }],
];
for (const [name, child] of unavailableHome) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local', line: unverified(child.cwdError ?? 'ENOENT') });
    assert.ok(!line.includes('/proc/'), line);
  });
}

// new behaviour: a sandboxed member's walk must reach the job's terminal, so one whose parent is outside the observed tree refuses.
test("ANTI-REGRESSION: coordinator home: a sandboxed member whose parent is outside the terminal's observed tree leaves the home unavailable", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, child: { grandchild: { cwdError: 'EACCES', ppid: '1' } } });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4104; errno: EACCES).' });
});

// new behaviour: a sandboxed child of a settling enrolled-project job, whose parents up to the terminal work in that job's
// worktree, no longer holds the home's root while the home has no job worktree of its own.
/** @type {[string, SettledChild][]} */
const sandboxedHome = [
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium sandbox child',
    { cwd: '/proc/4194305/fdinfo' }],
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a non-dumpable child',
    { cwdError: 'EACCES' }],
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium renderer under its sandboxed zygote',
    { cwd: '/proc/4194305/fdinfo', grandchild: { cwd: '/proc/4194305/fdinfo' } }],
];
for (const [name, child] of sandboxedHome) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
  });
}

// new behaviour: outside the scoped home case a sandboxed child with a verified chain holds main with its PID, stage and errno.
const unverifiedFolder = 'Root update held: the live job in terminal t5 is running: process 4102 has a working folder that could not be verified (stage: working directories; errno: EACCES).';
test("ANTI-REGRESSION: a non-dumpable child of the root's own settled job holds main with its PID, stage and errno", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { child: { cwdError: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local', line: unverifiedFolder });
});

test("ANTI-REGRESSION: coordinator home: a home with a registered job worktree holds on an enrolled-project job's non-dumpable child", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, homeWorktree: true, child: { cwdError: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local', line: unverifiedFolder });
});

// new behaviour: a sandbox form that appears between the two samples names its terminal, PID, stage and errno.
test('ANTI-REGRESSION: a sandboxed child whose working folder becomes unreadable between samples names its terminal, PID, stage and errno', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, child: { cwdErrorAfter: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: sample comparison; terminal: t5; pid: 4102; errno: EACCES).' });
});

// new behaviour: the job's terminal never takes the sandbox form, so its folder failing between samples is refused as an
// unreadable working directory.
test('ANTI-REGRESSION: a job terminal whose working folder becomes unreadable between samples is refused at working directories, never as a sandbox form', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, terminalCwdErrorAfter: 'EACCES' });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4100; errno: EACCES).' });
});

// new behaviour: a sandbox form that vanishes or changes between the two samples names the second sample's errno, or the
// first sample's when the second has none.
/** @type {[string, SettledChild, string][]} */
const sampleTransitions = [
  ['ANTI-REGRESSION: a sandboxed child whose working folder becomes readable between samples names its terminal, PID, stage and errno',
    { cwdErrorFirst: 'EACCES' }, 'EACCES'],
  ["ANTI-REGRESSION: a sandboxed child whose sandbox form changes between samples names the second sample's errno",
    { cwdErrorFirst: 'EACCES', cwd: '/proc/4194305/fdinfo' }, 'ENOENT'],
];
for (const [name, child, errno] of sampleTransitions) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
      line: `Root update unavailable: terminal worktree activity could not be verified (stage: sample comparison; terminal: t5; pid: 4102; errno: ${errno}).` });
  });
}

// new behaviour: an incoming change to a coordinated project's home list entry waits for that project's jobs, and one to the home coordinator contract for every project's jobs
test('ANTI-REGRESSION: coordinator home: follow-main holds on an enrollment or home coordinator-contract change', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is live in its own space; its folder is only compared between its listing and its record.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': listed, 'get:t5:--json': record };
  // Each row's local project list, absent where null, and the commit that makes fetched main.
  /** @type {Record<string, { local: string[] | null, fetched: (root: string) => void }>} */
  const rows = {
    firstEnrollment: { local: null, fetched: (root) => {
      writeCoordinatedList(root, ['enrolled', 'other']);
      pinGit(root, 'add', '.agents/home-projects.json');
      pinGit(root, 'commit', '-m', 'Enroll the projects');
    } },
    listEdit: { local: ['enrolled', 'other'], fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }) },
    coordinatorContract: { local: ['enrolled', 'other'], fetched: commitHomeCleanup },
    // One commit changing both, the held job's own entry included: the project-list reason is the one printed.
    bothChange: { local: ['enrolled', 'other'], fetched: (root) => {
      mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
      pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
      editCoordinatedList(root, (projects) => { projects[1].board.project = 9; });
    } },
  };
  const observed = {};
  const reports = [];
  for (const [row, { local, fetched }] of Object.entries(rows)) {
    const { root, main, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
    let localOid = main;
    let fetchedOid;
    if (local) {
      writeCoordinatedList(root, local);
      ({ localOid, fetchedOid } = homeRootBehind(root, () => fetched(root)));
    } else {
      fetched(root);
      fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
      pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
      pinGit(root, 'reset', '--hard', localOid);
    }
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, report: rootReport(said), tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  assert.deepStrictEqual(observed, {
    firstEnrollment: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
    listEdit: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
    coordinatorContract: { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' },
    bothChange: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
  }, reports.join('\n'));
});

// existing behaviour: a changed resumed-label list is a coordinator-contract change, so it holds the home while a retained job of an enrolled project exists
test('ANTI-REGRESSION: coordinator home: a resumed-label change holds follow-main for a retained enrolled-project job', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is finished in its own space, so only the labelled inventory lists it.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': JSON.stringify({ terminals: [] }), 'get:t5:--json': record };
  const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
  const cleanup = readFileSync(new URL('./herdr-cleanup.mjs', import.meta.url), 'utf8');
  const labels = "'fabraik.effort'];";
  assert.equal(cleanup.split(labels).length - 1, 1, 'the resumed-label list ends in one place');
  const cleanupPath = join(root, 'scripts', 'lib', 'herdr-cleanup.mjs');
  writeCoordinatedList(root, ['enrolled', 'other']);
  mkdirSync(dirname(cleanupPath), { recursive: true });
  writeFileSync(cleanupPath, cleanup);
  pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
  const { localOid, fetchedOid } = homeRootBehind(root, () => {
    writeFileSync(cleanupPath, cleanup.replace(labels, "'fabraik.effort', 'fabraik.extra'];"));
    pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
    pinGit(root, 'commit', '-m', 'Add a resumed label');
  });
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = `${followed.stdout}${followed.stderr}`;
  const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
  assert.deepStrictEqual({ code: followed.status, report: rootReport(said), tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' },
    { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' }, said);
});

// new behaviour: a change to the home's project list holds only for the projects whose coordinated entry it adds, removes or changes in an identity field
test('ANTI-REGRESSION: coordinator home: follow-main holds a project-list change only for the projects whose entry changes', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is finished in its own space, so only the labelled inventory lists it: a retained job.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': JSON.stringify({ terminals: [] }), 'get:t5:--json': record };
  /** @type {Record<string, { local?: (projects: { path: string }[]) => void, fetched: (root: string) => void, expected: { code: number, report?: string, tip: string } }>} */
  const rows = {
    // The held job's own entry changes: the positive control.
    ownEdit: { fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }),
      expected: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' } },
    // Metadata only, in both entries.
    cardKindsRemoved: { fetched: (root) => editCoordinatedList(root, (projects) => { for (const project of projects) delete project.cardKinds; }),
      expected: { code: 0, tip: 'fetched' } },
    // Only the idle project's entry changes.
    siblingEdit: { fetched: (root) => editCoordinatedList(root, (projects) => { projects[0].board.project = 9; }),
      expected: { code: 0, tip: 'fetched' } },
    // The held job's project keeps its name and moves to the folder where its retained job lives.
    pathMove: { local: (projects) => { projects[1].path = join(dirname(projects[1].path), 'other-old'); },
      fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].path = join(dirname(root), 'other'); }),
      expected: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' } },
    // A contract change holds for every project, whichever entry the list edit touches.
    contractWithSiblingEdit: { fetched: (root) => {
      mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
      pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
      editCoordinatedList(root, (projects) => { projects[0].board.project = 9; });
    }, expected: { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' } },
  };
  const observed = {};
  const expected = {};
  const reports = [];
  for (const [row, { local, fetched, expected: want }] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
    writeCoordinatedList(root, ['enrolled', 'other']);
    if (local) {
      const listPath = join(root, '.agents', 'home-projects.json');
      const list = JSON.parse(readFileSync(listPath, 'utf8'));
      local(list.projects);
      writeFileSync(listPath, JSON.stringify(list));
    }
    const { localOid, fetchedOid } = homeRootBehind(root, () => fetched(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, ...(want.report && { report: rootReport(said) }),
      tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    expected[row] = want;
    reports.push(`${row}: ${said}`);
  }
  const mismatched = Object.keys(expected).filter((row) => !isDeepStrictEqual(observed[row], expected[row]))
    .map((row) => `${row} ${JSON.stringify(observed[row])}`);
  assert.deepStrictEqual(observed, expected, `mismatched rows: ${mismatched.join('; ')}\n${reports.join('\n')}`);
});

// new behaviour: the comparison pairs coordinated entries by name and reads only their identity fields
test('coordinator home: changedCoordinatedProjects pairs coordinated entries by name and compares only their identity', () => {
  const a = { name: 'a', path: '/p/a', repository: 'o/a', board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true, cardKinds: { labels: { epic: 'epic' } } };
  const b = { ...a, name: 'b', path: '/p/b', repository: 'o/b', board: { ...a.board, project: 2 } };
  const { cardKinds, ...bBare } = b;
  const b2 = { ...b, board: { ...b.board, project: 3 } };
  const b3 = { ...b, board: { ...b.board, owner: 'p' } };
  const b4 = { ...b, repositoryId: 'R_b' };
  const b5 = { ...b, path: '/p/moved' };
  const b6 = { ...b, repository: 'o/renamed' };
  const c = { ...b, name: 'c' };
  const cases = {
    unchanged: [[a, b], [a, b], []],
    'cardKinds removed': [[a, b], [a, bBare], []],
    'extra fields': [[a, b], [a, { ...b, note: 'kept', board: { ...b.board, view: 'table' } }], []],
    'board project changed': [[a, b], [a, b2], [b, b2]],
    'board owner changed': [[a, b], [a, b3], [b, b3]],
    'repository changed': [[a, b], [a, b6], [b, b6]],
    'repositoryId recorded': [[a, b], [a, b4], [b, b4]],
    'same-name path move': [[a, b], [a, b5], [b, b5]],
    added: [[a], [a, b], [b]],
    'removed or marked uncoordinated': [[a, b], [a], [b]],
    renamed: [[a, b], [a, c], [b, c]],
  };
  for (const [name, [from, to, expected]] of Object.entries(cases)) {
    assert.deepStrictEqual(changedCoordinatedProjects(from, to), expected, name);
  }
});

// new behaviour: a fetched project list the home cannot trust stops its root update before any write
test('ANTI-REGRESSION: coordinator home: a malformed or symlinked fetched project list leaves the home root untouched', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Local main holds a valid list coordinating `enrolled`; each row's fetched main replaces it. No job runs.
  const listPath = (root) => join(root, '.agents', 'home-projects.json');
  /** @type {Record<string, (root: string) => void>} */
  const rows = {
    malformed: (root) => {
      writeFileSync(listPath(root), '{');
      pinGit(root, 'commit', '-am', 'Break the home project list');
    },
    // The link's stored target text is itself a valid list, so only its kind can refuse it.
    symlinked: (root) => {
      const target = readFileSync(listPath(root), 'utf8');
      rmSync(listPath(root));
      symlinkSync(target, listPath(root));
      pinGit(root, 'add', '-A', '.agents');
      pinGit(root, 'commit', '-m', 'Link the home project list');
    },
    // A second coordinated clone whose folder name gives the same project key as `enrolled`.
    collidingCoordinatedKey: (root) => editCoordinatedList(root, (projects) => {
      mkdirSync(join(dirname(root), 'elsewhere', 'enrolled'), { recursive: true });
      projects.push({ name: 'enrolled-elsewhere', path: join(dirname(root), 'elsewhere', 'enrolled'),
        repository: `${ENROLLED_OWNER}/enrolled-elsewhere`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 9 }, coordinated: true });
    }),
  };
  const observed = {};
  const reports = [];
  for (const [row, fetched] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
    writeCoordinatedList(root, ['enrolled']);
    const { localOid, fetchedOid } = homeRootBehind(root, () => fetched(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, unavailable: said.startsWith('Root update unavailable:'),
      tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  const untouched = { code: 1, unavailable: true, tip: 'local' };
  assert.deepStrictEqual(observed, { malformed: untouched, symlinked: untouched, collidingCoordinatedKey: untouched }, reports.join('\n'));
});

// new behaviour: a home whose fetched tree lists no project file has no projects, and only a coordinated entry enrolls one
test('coordinator home: follow-main reads an absent list as no projects and an uncoordinated entry as no enrollment', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': listed, 'get:t5:--json': record };
  const rows = {
    // Local main has an `.agents` folder without the list; fetched main adds it.
    absentList: (root) => {
      mkdirSync(join(root, '.agents'), { recursive: true });
      writeFileSync(join(root, '.agents', 'notes.txt'), 'notes\n');
      pinGit(root, 'add', '.agents/notes.txt');
      pinGit(root, 'commit', '-m', 'Add an agents folder');
      const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
      writeCoordinatedList(root, ['enrolled']);
      pinGit(root, 'add', '.agents/home-projects.json');
      pinGit(root, 'commit', '-m', 'Add the home project list');
      return { localOid, fetchedOid: pinGit(root, 'rev-parse', 'refs/heads/main') };
    },
    // `other` has a live job but is not coordinated, so a change to its entry waits for no one.
    uncoordinatedEntry: (root) => {
      writeCoordinatedList(root, ['enrolled', 'other']);
      const path = join(root, '.agents', 'home-projects.json');
      const list = JSON.parse(readFileSync(path, 'utf8'));
      delete list.projects[1].coordinated;
      writeFileSync(path, JSON.stringify(list));
      return homeRootBehind(root, () => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }));
    },
  };
  const observed = {};
  const reports = [];
  for (const [row, arrange] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
    const { localOid, fetchedOid } = arrange(root);
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
    pinGit(root, 'reset', '--hard', localOid);
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  const advanced = { code: 0, tip: 'fetched' };
  assert.deepStrictEqual(observed, { absentList: advanced, uncoordinatedEntry: advanced }, reports.join('\n'));
});

// new behaviour
test('coordinator home: --project with a flag-like name is a usage error before any read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  // The second form would parse as a start of card 5 were its flag-like name taken as the project.
  for (const args of [['start', '--project', '--login', 'x', '5'], ['start', '--project', '-enrolled', '5', '--login', 'owner']]) {
    const refused = run(args, { HC_TERMINAL_ID: 't0' });
    const said = `${args.join(' ')}: ${refused.stdout}${refused.stderr}`;
    assert.equal(refused.status, 2, said);
    assert.ok(refused.stderr.includes('start [--project <name>] <card> --login <GitHub login>'), said);
    assert.deepEqual(calls().filter(({ tool }) => ['gh', 'hc', 'herdr-app'].includes(tool)), [], said);
  }
});

// new behaviour: the Coordinator is verified in the integration checkout, so the project it acts for comes from that checkout's
// list too; a linked worktree of the home holding its own list must not widen what the home coordinates.
test("coordinator home: start --project resolves the project from the integration checkout's list, not a linked worktree's", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled', 'idle'], linked: ['home-worktree'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  // The worktree's own list marks `idle` coordinated; the integration checkout's does not.
  const worktree = join(dirname(root), 'home-worktree');
  const idle = { name: 'idle', path: join(dirname(root), 'idle'), repository: `${ENROLLED_OWNER}/idle`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project: 8 }, coordinated: true };
  mkdirSync(join(worktree, '.agents'), { recursive: true });
  writeFileSync(join(worktree, '.agents', 'home-projects.json'), JSON.stringify({ projects: [idle] }));
  const refused = run(['start', '--project', 'idle', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' }, worktree);
  const said = refused.stdout + refused.stderr;
  assert.notEqual(refused.status, 0, said);
  assert.ok(said.includes(`${join(root, '.agents', 'home-projects.json')}: project "idle" is not marked "coordinated": true`), said);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc' || tool === 'herdr-app'), []);
});

// new behaviour: a forwarder and a root update read no board, so they make no GitHub read at all.
test('coordinator home: forward --project and follow-main --project make no GitHub read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The home's Coordinator is t1, since a forwarder's parent must be an address Herdr gives, which t0 is not.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home), ['t1']),
    space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, join(dirname(home), 'enrolled'))] });
  const hc = { 'get:t1:--json': JSON.stringify({ ...liveRecord({ foregroundPid: 100 }), address: 't1' }), ls: NO_TERMINALS };
  const { root, calls, run } = wireFixture(t, { projects: ['enrolled'], hc, listing: (name, home) => {
    const watcher = forwardWatcherRecord('t10', 't1', home, 'spenrolled',
      ['forward-watch', '--project', 'enrolled', '--coordinator', 't1', '--space', 'spenrolled']);
    Object.assign(hc, { 'get:watch-eacd2eb81a3869882b1681e593:--json': JSON.stringify(watcher),
      'get:t10:--json': JSON.stringify(watcher), 'read:t10:--lines:5': 'forward-ready\n' });
    return listing(name, home);
  } });
  writeHomeList(root);
  const forwarded = run(['forward', '--project', 'enrolled'], { HC_TERMINAL_ID: 't1' });
  assert.equal(forwarded.status, 0, forwarded.stdout + forwarded.stderr);
  assert.match(forwarded.stdout, /t10 is already running/);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'forward');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'forward');

  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't1' });
  assert.equal(followed.status, 0, followed.stdout + followed.stderr);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'follow-main');
});

// new behaviour
test('coordinator home: a GitHub quota refusal while resolving the project ends cards, unfinished and start with the reset and exit 6', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const line = `GitHub refused a coordinator tracker read for quota; repeat it after ${new Date(RESET_SECONDS * 1000).toISOString()}.`;
  for (const args of [['cards', '--project', 'enrolled', '--login', 'owner'], ['unfinished', '--project', 'enrolled', '--login', 'owner'],
    ['start', '--project', 'enrolled', '5', '--login', 'owner']]) {
    const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true, ownerQuota: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
    writeHomeList(root, true);
    const held = run(args, { HC_TERMINAL_ID: 't0' });
    const said = `${args[0]}: ${held.stdout}${held.stderr}`;
    assert.equal(held.status, 6, said);
    assert.equal(held.stdout.trim(), line, said);
    assert.deepEqual(calls().filter(({ tool, args: called }) => tool === 'hc' && called[0] === 'run'), [], said);
  }
});

// new behaviour: the home's Coordinator runs under the home's own settings, and the home's installed runtimes judge only the job.
test('coordinator home: a home Coordinator runtime the project does not install still starts a job of a runtime it does', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home', 'projects', 'enrolled'));
  const home = committedRoot(dirname(dirname(enrolled)), pinGit, { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'] }),
    [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled,
    repository: `${ENROLLED_OWNER}/enrolled`, repositoryId: 'R_enrolled', board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
  for (const { label, record, runtimeOverride } of [
    { label: 'an Antigravity Coordinator', record: agyRecord('idle'), runtimeOverride: undefined },
    { label: 'a Codex Coordinator asked for a Claude Code job', record: { ...codex, status: { app: 'codex', state: 'working' } }, runtimeOverride: /** @type {const} */ ('claude') },
  ]) {
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    job.details.t0 = { ...record, address: 't0', cwd: home };
    const status = await job.start(5, { coordinatorRoot: home, runtimeOverride, repository: `${ENROLLED_OWNER}/enrolled`,
      git: gitFor(settingsText({ runtimes: ['claude'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${ENROLLED_OWNER}/enrolled.git` }) });
    assert.equal(status, 0, `${label}: ${job.lines.join('\n')}`);
    const runs = job.runs();
    assert.equal(runs.length, 1, label);
    assert.equal(nativeArgv(runs[0]).slice(1).find((word) => !/^\w+=/.test(word)), 'claude', `${label}: ${runs[0].join(' ')}`);
  }
});

// new behaviour: an enrolled job runs under the Home's policy, so its runtimes and Coordinator model come from the Home's fetched
// main, and it launches only for an entry the Home's list binds to the repository ID GitHub gives the clone's origin.
test("ANTI-REGRESSION: coordinator home: an enrolled start takes runtimes and coordinator settings from the Home's fetched main and refuses a legacy entry or an origin whose ID is not the entry's", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  // The clone at <home>/projects/enrolled, whose origin GitHub names R_enrolled, under a Home naming only Claude Code with Sonnet at
  // medium on its fetched main, listing the clone with `recorded`; the clone's own fetched main names only Codex, with Opus at high.
  const homeStart = (recorded) => {
    const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home', 'projects', 'enrolled'));
    const home = committedRoot(dirname(dirname(enrolled)), pinGit,
      { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'], coordinator: { model: 'sonnet', effort: 'medium' } }),
        [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
    writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled, repository,
      board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true, ...recorded }] }));
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    const git = gitFor(settingsText({ runtimes: ['codex'], coordinator: { model: 'opus', effort: 'high' } }), [],
      { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` });
    return { job, start: () => job.start(5, { coordinatorRoot: home, repository, git }) };
  };

  const bound = homeStart({ repositoryId: 'R_enrolled' });
  assert.equal(await bound.start(), 0, bound.job.lines.join('\n'));
  const [run, ...more] = bound.job.runs();
  assert.deepEqual(more, [], bound.job.lines.join('\n'));
  assert.equal(nativeArgv(run).slice(1).find((word) => !/^\w+=/.test(word)), 'claude', run.join(' '));
  assert.ok(run.includes('ANTHROPIC_MODEL=sonnet') && run.includes('CLAUDE_CODE_EFFORT_LEVEL=medium'), run.join(' '));
  const labels = runLabels(run);
  assert.ok(labels.includes('fabraik.model=sonnet') && labels.includes('fabraik.effort=medium'), labels.join(' '));
  assert.ok(labels.includes('fabraik.repository=R_enrolled'), labels.join(' '));

  // The right slug and checkout, with an ID GitHub does not give the origin: refused after the one origin lookup.
  const mismatched = homeStart({ repositoryId: 'R_other' });
  assert.equal(await mismatched.start(), 1, mismatched.job.lines.join('\n'));
  assert.equal(repoLookups(mismatched.job), 1, `repo view calls; ${mismatched.job.lines.join('\n')}`);
  assert.ok(mismatched.job.lines.at(-1)?.startsWith('Card 5 not started: '), mismatched.job.lines.join('\n'));
  assert.deepEqual(changingCalls(mismatched.job), [], 'no label, send or run');

  const legacy = homeStart({});
  assert.equal(await legacy.start(), 1, legacy.job.lines.join('\n'));
  assert.ok(legacy.job.lines.at(-1)?.startsWith('Card 5 not started: '), legacy.job.lines.join('\n'));
  assert.deepEqual([...legacy.job.app, ...legacy.job.calls], [], 'no Herdr call');
});

// Copied, not imported: every open job pins the lane contract file, so editing it would drain root updates.
// One live Claude job of a fixed repository with the real lane, lock and record code beneath runDelivery('hold').
function waitRecordJob(t) {
  const repositoryId = 'R_kgDO/fabraik-947';
  const origin = 'https://github.com/example/one.git';
  const laneKey = '683c0e8bf0d96e4a52ac6df91d99f17cc0e0cc5a233dc106aad1d1685513f8b0';
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-wait-')));
  t.after(() => rmSync(scratch, { force: true, recursive: true }));
  const accountHome = join(scratch, 'account');
  const lockRoot = join(scratch, 'lanes');
  const root = join(scratch, 'one');
  const worktree = join(root, 'jobs', '7');
  const watchStateDir = join(accountHome, 'xdg', 'fabraik-merge-watch');
  for (const folder of [worktree, watchStateDir]) mkdirSync(folder, { mode: 0o700, recursive: true });
  const terminal = {
    address: 't7', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't1', pid: process.pid,
    foreground: { name: 'claude', cwd: worktree }, status: { state: 'idle' },
    labels: { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-19T12:00:00Z',
      'fabraik.session': '3f2b8c1e-5d4a-4b7c-9e1f-2a6d8b0c4e7f' },
  };
  const git = new Map([
    ['rev-parse --show-toplevel', `${worktree}\n`],
    ['worktree list --porcelain -z',
      `worktree ${root}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/main\0\0worktree ${worktree}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/job/7\0\0`],
    ['remote get-url --push --all origin', `${origin}\n`],
    ['remote get-url origin', `${origin}\n`],
  ]);
  // The test sets the clock, so the expected times do not depend on how often the code reads it.
  let clock = 1000;
  const stop = Promise.withResolvers();
  const output = /** @type {string[]} */ ([]);
  const result = runDelivery({ mode: 'hold' }, {
    cwd: worktree, accountHome, lockRoot, watchStateDir, pid: process.pid, env: { HC_TERMINAL_ID: terminal.address },
    hc: async (args) => {
      if (args[0] === 'label') {
        const [name, value] = args[2].split(/=(.*)/s);
        if (value) terminal.labels[name] = value;
        else delete terminal.labels[name];
      }
      return { code: 0, stdout: args[0] === 'get' ? JSON.stringify(terminal) : '', stderr: '' };
    },
    gitExec: (args) => {
      assert.ok(git.has(args.join(' ')), `unexpected git call: ${args.join(' ')}`);
      return git.get(args.join(' '));
    },
    ghExec: (args) => {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin]);
      return JSON.stringify({ id: repositoryId, nameWithOwner: 'example/one', defaultBranchRef: { name: 'main' } });
    },
    readProcessTable: () => [],
    now: () => clock,
    sleep: (_ms, _value, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
    untilSignal: () => stop.promise,
    output: { log: (line) => output.push(line), error: (line) => output.push(line) },
  });
  // A failed assertion must not leave the hold running.
  t.after(async () => {
    stop.resolve('SIGTERM');
    await result.catch(() => {});
  });
  const laneFolder = join(lockRoot, laneKey);
  const record = join(accountHome, '.local', 'state', 'fabraik-merge-watch', `delivery-waits-${laneKey}.jsonl`);
  return { terminal, result, output, setClock: (value) => { clock = value; }, stop: () => stop.resolve('SIGTERM'), laneFolder, lockPath: join(laneFolder, 'delivery.lock'), record };
}

// Resolves once `ready` holds, or when the hold ends first; rejects after 10 seconds so a stuck hold fails the test.
async function untilHoldReaches(job, ready) {
  const reached = Promise.withResolvers();
  const watcher = setInterval(() => ready() && reached.resolve(undefined), 10);
  const limit = setTimeout(() => reached.reject(new Error(`the hold did not reach the awaited state in 10 seconds: ${job.output.join('\n')}`)), 10_000);
  try {
    await Promise.race([reached.promise, job.result]);
  } finally {
    clearInterval(watcher);
    clearTimeout(limit);
  }
}

function waitRecordLines(job) {
  const lines = readFileSync(job.record, 'utf8').split('\n');
  assert.equal(lines.pop(), '', 'the record ends with a newline');
  return lines.map((line) => JSON.parse(line));
}

// new behaviour
test('delivery hold records when it asked for, took and released the lock', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  mkdirSync(job.laneFolder, { mode: 0o700, recursive: true });
  const other = await lockLeadFile(job.lockPath);
  try {
    await untilHoldReaches(job, () => (job.terminal.labels['fabraik.delivery'] ?? '').includes('Waiting for another delivery'));
    job.setClock(5000);
  } finally {
    other?.release();
  }
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  job.setClock(9000);
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.deepEqual(waitRecordLines(job), [{
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: '1970-01-01T00:00:05.000Z',
    released: '1970-01-01T00:00:09.000Z', ended: 'released',
  }]);
});

// new behaviour
test('delivery hold stopped while waiting records that it never took the lock', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  mkdirSync(job.laneFolder, { mode: 0o700, recursive: true });
  const prior = { repo: 'example/two', card: 3, requested: '1970-01-01T00:00:00.500Z', acquired: null, released: '1970-01-01T00:00:00.700Z', ended: 'stopped' };
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  writeFileSync(job.record, `${JSON.stringify(prior)}\n`, { mode: 0o600 });
  const other = await lockLeadFile(job.lockPath);
  try {
    await untilHoldReaches(job, () => (job.terminal.labels['fabraik.delivery'] ?? '').includes('Waiting for another delivery'));
    job.setClock(4000);
    job.stop();
    assert.equal(await job.result, 1, job.output.join('\n'));
  } finally {
    other?.release();
  }
  assert.deepEqual(waitRecordLines(job), [prior, {
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: null,
    released: '1970-01-01T00:00:04.000Z', ended: 'stopped',
  }]);
});

// new behaviour
test('delivery hold reports an unwritable wait record and still releases cleanly', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  // A directory at the record's path makes the append fail with EISDIR; its private parent keeps the state folder check passing.
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  mkdirSync(job.record);
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.equal(existsSync(join(job.laneFolder, 'ready.json')), false, 'the reservation is withdrawn');
  const lock = await lockLeadFile(job.lockPath);
  assert.ok(lock, 'the lane lock is free');
  lock.release();
  assert.equal(job.output.filter((line) => line.startsWith('Delivery wait not recorded: ')).length, 1, job.output.join('\n'));
});

// new behaviour
test('delivery hold that fails to clean up after a requested release records that it stopped', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  const readyPath = join(job.laneFolder, 'ready.json');
  await untilHoldReaches(job, () => existsSync(readyPath));
  // The lane's cleanup refuses a reservation that is no longer an owned private file.
  chmodSync(readyPath, 0o644);
  job.setClock(3000);
  job.stop();
  assert.equal(await job.result, 1, job.output.join('\n'));
  assert.deepEqual(waitRecordLines(job), [{
    repo: 'example/one', card: 7, requested: '1970-01-01T00:00:01.000Z', acquired: '1970-01-01T00:00:01.000Z',
    released: '1970-01-01T00:00:03.000Z', ended: 'stopped',
  }]);
});

// new behaviour
test('delivery hold reports a wait record path that is a named pipe and still ends with its own result', async (t) => {
  if (process.platform !== 'linux') return t.skip('requires the Linux delivery lane');
  const job = waitRecordJob(t);
  await untilHoldReaches(job, () => existsSync(join(job.laneFolder, 'ready.json')));
  mkdirSync(dirname(job.record), { mode: 0o700, recursive: true });
  assert.equal(spawnSync('mkfifo', ['-m', '600', job.record]).status, 0, 'the named pipe is made');
  job.stop();
  assert.equal(await job.result, 0, job.output.join('\n'));
  assert.equal(job.output.filter((line) => line.startsWith('Delivery wait not recorded: ')).length, 1, job.output.join('\n'));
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

// The bound hook finds a job's registered checkout through a real Git run: the inventory holds a prunable sibling whose
// folder is gone, and Git prints its own spelling of the paths (forward slashes on native Windows) while the root and the
// expected worktree are native paths. This checks the registered-checkout lookup against a real Git worktree inventory.
test('a bound job\'s registered checkout is found in Git\'s own path spelling beside a prunable sibling worktree', (t) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-registered-')));
  t.after(() => {
    writable(root);
    rmSync(root, { recursive: true, force: true });
  });
  pinGit(root, 'init', '-b', 'main');
  writeFileSync(join(root, 'notes.txt'), 'M1\n');
  pinGit(root, 'add', '.');
  pinGit(root, 'commit', '-m', 'M1');
  const worktrees = join(root, '.claude', 'worktrees');
  mkdirSync(worktrees, { recursive: true });
  for (const card of [5, 6]) pinGit(root, 'worktree', 'add', '-b', `job/${card}`, join(worktrees, `job-${card}`));
  rmSync(join(worktrees, 'job-6'), { recursive: true, force: true });
  const env = gitEnvironment(5000);
  const executable = gitExecutable({ env });
  assert.ok(executable, 'local Git is available');
  const git = (args) => execFileSync(executable, args, { cwd: root, env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(git(['worktree', 'list', '--porcelain']), /prunable/, 'Git reports the deleted sibling as prunable');
  assert.equal(checkedJobCheckout(root, 5, git).worktree, realpathSync.native(join(worktrees, 'job-5')));
  assert.throws(() => checkedJobCheckout(root, 7, git), /job worktree inventory is ambiguous/);
});
