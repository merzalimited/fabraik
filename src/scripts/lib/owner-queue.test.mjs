// owner-queue.test.mjs — the owner-queue collector (scripts/lib/owner-queue.mjs).
// Run: node --test scripts/lib/owner-queue.test.mjs
//
// `collect` is called with a recording board executor, a scripted `git` and saved files, in a toolkit copy wired to
// a literal configuration. The wire fixture uses the actual standalone panel commands and a fake GitHub command.
// Expected items come from the resume batch review, the queue panel plan and the retirement contract.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { hostname, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { GITHUB_TEST_CONFIG, copyToolkit } from './board-toolkit-copy.mjs';
import { NO_TERMINALS, pinnedRoot, writable } from './coordinator-fixtures.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { refresh } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { appendChiefAudit, askFolder, CHIEF_WINDOW, chiefAuditFile, collectorDocument, DELIVERED, openChiefWindow, RELEASE, releasedHome, TAB, writeAsk } from './herdr-queue-fixtures.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { jobWorklogDir, readJobPolicy } from './home-project.mjs';
import { repairWorkflowSnapshot, verifyWorkflowSnapshot, workflowStore } from './workflow-pin.mjs';

// The collector entry, its run/body helpers and the coordinator relay it sends a merge answer through are outside the
// shipped board toolkit.
function copyOwnerQueueToolkit(config = GITHUB_TEST_CONFIG) {
  const copied = copyToolkit(config);
  for (const file of [
    'pre-approved-run.mjs', 'closeout-cleanup.mjs', 'run-folder.mjs', 'coordinator.mjs', 'job-cards.mjs', 'home-project.mjs', 'tracker.mjs',
    'cap-lock.mjs', 'merge-watch.mjs', 'owner-menu.mjs', 'checkout-context.mjs', 'herdr-cleanup.mjs', 'herdr-roster.mjs',
    'herdr-checkout.mjs', 'herdr-binding.mjs', 'settings-state.mjs', 'check-agents.mjs',
  ]) {
    copyFileSync(new URL(`./${file}`, import.meta.url), copied.script(`lib/${file}`));
  }
  copyFileSync(new URL('./owner-queue.mjs', import.meta.url), copied.script('lib/owner-queue.mjs'));
  cpSync(new URL('./lane/', import.meta.url), copied.script('lib/lane'), { recursive: true });
  copyFileSync(new URL('../owner-queue.mjs', import.meta.url), copied.script('owner-queue.mjs'));
  return copied;
}

const toolkit = copyOwnerQueueToolkit();
after(() => toolkit.cleanup());
const { act, approveDeferral, collect, markShowFirst, moveOnBoard, relayAnswer, report, testReceipts, undo, versionProof } = await toolkit.load('lib/owner-queue.mjs');
const { main: readerMain } = await toolkit.load('owner-queue.mjs');
const {
  boardReadExec, boardRequestKind, hydratedItem, issueItemReply, issuesPage, leanBoardPage, leanNode, membership, pullsPage, walkedIssue,
} = await toolkit.load('lib/board-fixtures.mjs');
const { BOARD_OWNER, BOARD_OWNER_TYPE, BOARD_PROJECT_NUMBER, BOARD_REPOSITORY, ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } = await toolkit.load('lib/board-config.mjs');
const { CONFIGURED_BOARD, DETAIL_BATCH_SIZE } = await toolkit.load('lib/board.mjs');

const QUEUE = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/queue.mjs', import.meta.url));

const HOST = 'machine-a';
const OWNED_HISTORY_SKIP = typeof process.getuid === 'function' ? false : 'owned private lead history requires process.getuid';
const OFF_LINUX = process.platform === 'linux' ? false : `the coordinator relay runs on Linux only as Herdr does, not ${process.platform}`;
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-model-root-')));
mkdirSync(join(ROOT, '.git'));
after(() => rmSync(ROOT, { recursive: true, force: true }));
const worktreeOf = (card) => join(ROOT, '.claude', 'worktrees', `job-${card}`);
const reviewFolder = (card, head) => join(worktreeOf(card), '.claude', 'worklog', `job_${card}-review-${head}`);

const card = (number, title, status, labels = []) => leanNode({
  id: `PVTI_${number}`,
  content: { __typename: 'Issue', number, title, labels },
  status,
  routing: 'Platform',
});

// One comment as the card detail read returns it: its text, its address and the account that posted it.
const commentNode = (body, index = 0) => ({ body, url: `https://github.com/example-owner/example/issues/1#issuecomment-${index + 1}`, author: { login: 'example-owner' } });

const detail = (number, body, comments) => ({
  number,
  body,
  parent: null,
  comments: {
    totalCount: comments.length,
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: comments.map(commentNode),
  },
});

// The identity a scripted `git hash-object` gives a saved file: the sha1 hex of its path inside the worktree, written
// with `/`, so a file's identity changes with its name and folder.
const pathIdentity = (path) => createHash('sha1').update(path).digest('hex');
const RUN_MARK = '2026-11-08T19:00:00Z';

// The identity of card's saved write-up at `head`: the identities of `names` in that review folder (body.md, then each
// screenshot in numeric order), comma-separated.
const ids = (card, head, names) => names.map((name) => pathIdentity(`.claude/worklog/job_${card}-review-${head}/${name}`)).join(',');

// The waiting line a stop leaves for card's saved write-up at `head`: its identity and a run mark.
const waitingLine = (card, head, names) => `Waiting version: job/${card} ${head} ${ids(card, head, names)} run ${RUN_MARK}`;

// A git whose answers are scripted per job: the worktree list, and each worktree's head, status (empty unless the job
// is listed as dirty) and `hash-object` identities, then where FETCH_HEAD lives and the last day's merges (`digest`, one
// line per merge), and the fetched-main settings reads, which `settingsGit` answers with its when-needed file.
function scriptedGit(jobs, dirty = [], digest = '') {
  const answers = new Map([['worktree list --porcelain', [
    `worktree ${ROOT}\nHEAD 0000000\nbranch refs/heads/main`,
    ...Object.entries(jobs).map(([number, head]) => `worktree ${worktreeOf(number)}\nHEAD ${head}\nbranch refs/heads/job/${number}`),
  ].join('\n\n') + '\n'],
  [`-C ${ROOT} rev-parse --path-format=absolute --git-common-dir`, `${join(ROOT, '.git')}\n`],
  ['rev-parse --git-path FETCH_HEAD', '.git/FETCH_HEAD\n'],
  ['log --first-parent --since=24.hours --format=%H%x09%cI%x09%s origin/main', digest]]);
  for (const [number, head] of Object.entries(jobs)) {
    answers.set(`-C ${worktreeOf(number)} rev-parse HEAD`, `${head}\n`);
    answers.set(`-C ${worktreeOf(number)} status --porcelain --untracked-files=normal`, dirty.includes(Number(number)) ? ' M notes.md\n' : '');
  }
  return (args) => {
    const [flag, worktree, command, noFilters, separator, ...paths] = args;
    if (flag === '-C' && Object.keys(jobs).some((number) => worktreeOf(number) === worktree)
      && `${command} ${noFilters} ${separator}` === 'hash-object --no-filters --' && paths.length > 0) {
      return paths.map((path) => `${pathIdentity((isAbsolute(path) ? relative(worktree, path) : path).split(sep).join('/'))}\n`).join('');
    }
    const answer = answers.get(args.join(' '));
    if (answer !== undefined) return answer;
    try {
      return settingsGit()(args);
    } catch {
      throw new Error(`unexpected git ${args.join(' ')}`);
    }
  };
}

// `run`, with the settings verdict's reads in a job worktree answered in front of it as fetched main and every head
// holding one unchanged settings file.
const withUnchangedSettings = (run) => (args) => {
  const [flag, , global, command] = args;
  if (flag === '-C' && global === '--no-replace-objects') {
    if (command === 'rev-parse') return `${'a'.repeat(40)}\n`;
    if (command === 'ls-tree') return `100644 ${'b'.repeat(40)} .agents/factory-settings.json\n`;
  }
  return run(args);
};

// Saved files by path; a folder lists the files and folders directly inside it, and a missing file or a folder holding
// none fails as the filesystem does.
function folder(files) {
  return {
    readFile: (path) => {
      if (!(path in files)) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
      return files[path];
    },
    listFolder: (path) => {
      const names = [...new Set(Object.keys(files).filter((file) => file.startsWith(`${path}${sep}`))
        .map((file) => file.slice(path.length + 1).split(sep)[0]))];
      if (names.length === 0) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
      return names;
    },
  };
}

const notFound = () => {
  throw Object.assign(new Error('ENOENT: FETCH_HEAD'), { code: 'ENOENT' });
};

/** @param {{ page: unknown, details?: unknown, jobs: Record<string, string>, files?: Record<string, string>, dirty?: number[], digest?: string, fileTime?: (path: string) => string, issues?: unknown, items?: unknown, pulls?: unknown, other?: unknown, run?: (args: string[]) => string }} options */
const read = async ({
  page, details, jobs, files = {}, dirty, digest, fileTime = notFound, issues, items, pulls,
  other = { data: { repository: details } }, run = withUnchangedSettings(scriptedGit(jobs, dirty, digest)),
}) => {
  const { exec, calls } = boardReadExec({ board: [page], other, issues, items, pulls });
  const document = await collect({
    root: ROOT, executor: exec, run, hostname: HOST, login: 'owner', fileTime, ...folder(files),
  });
  return { document, calls };
};

// A real git command in `cwd` under a test committer, its exit asserted 0; its output, trimmed.
const realGit = (cwd, ...args) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnvironment() });
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout.trim();
};

// Each item's `version`, checked as 64 lowercase hex and taken off, so an expected list names what the panel shows.
const shown = (items) => items.map(({ version, ...item }) => {
  assert.ok(typeof version === 'string' && /^[0-9a-f]{64}$/.test(version), `no version on ${JSON.stringify(item)}: ${version}`);
  return item;
});

// The board with each card's `version` checked and taken off, so an expected board names what the panel shows: 64
// lowercase hex on each read card, and absent on an unread card.
const unversioned = (board) => ({ ...board, cards: board.cards.map((entry) => {
  const { version, ...shownCard } = entry;
  if (entry.unread === undefined) assert.ok(typeof version === 'string' && /^[0-9a-f]{64}$/.test(version), `no version on ${JSON.stringify(entry)}`);
  else assert.ok(!('version' in entry), `a version on ${JSON.stringify(entry)}`);
  return shownCard;
}) });

// One run-log receipt line, as `scripts/run-log.mjs` wrote it: the proof of tests a clear write-up carries.
const RECEIPT = '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=cleared-1 | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
// The lines a saved write-up carries for the judge of finished work: nothing failed or untested, an easy undo, nothing
// left undone and one settled review. A write-up ending in them waits for no reason.
const CLEAR_PROOF = [
  RECEIPT,
  'Failed: none',
  'Untested: none',
  'Undo: easy',
  '',
  '## Not done',
  '',
  'Nothing',
  '',
  '## Review',
  '',
  'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0',
  '',
].join('\n');

test('an awaiting card with a saved write-up becomes a merge item', async () => {
  const body7 = [
    '## Summary',
    '',
    'Closes #7',
    '',
    '## Evidence',
    '',
    '<!-- Say "no visual change" when true. -->',
    '',
    '- **Before:** no panel',
    '  **After:** the panel',
    '',
    '<details>',
    '',
    '<summary>Decision card</summary>',
    '',
    '<!-- Blocks 1 to 5 of the card. -->',
    '',
    'The panel now lists what waits on you.',
    '',
    '<!-- A comment between two paragraphs. -->',
    '',
    '**Risk:** Undo: revert the commit.',
    '',
    '</details>',
    '',
    CLEAR_PROOF,
  ].join('\n');
  const body12 = [
    '## Evidence',
    '',
    'No visual change.',
    '',
    '<details>',
    '',
    '<summary>Decision card</summary>',
    '',
    'The collector now reads the board once.',
    '',
    '</details>',
    '',
    CLEAR_PROOF,
  ].join('\n');
  const page = leanBoardPage([
    card(7, 'The queue panel', 'Awaiting push'),
    card(9, 'A shipped card', 'Done'),
    card(10, 'A card still being picked', 'Ready'),
    card(12, 'The collector reads once', 'Awaiting push'),
  ]);
  const details = {
    i7: detail(7, waitingLine(7, 'aaa7', ['body.md', 'screenshot-2.png', 'screenshot-10.jpg']),
      ['Claim: machine-b, Codex, 2026-11-01T09:00Z', 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z']),
    i10: detail(10, '', []),
    i12: detail(12, waitingLine(12, 'bbb12', ['body.md']), ['Claim: machine-a, Codex, 2026-11-03T09:00Z']),
  };
  const files = {
    [join(reviewFolder(7, 'aaa7'), 'body.md')]: body7,
    [join(reviewFolder(7, 'aaa7'), 'screenshot-2.png')]: '',
    [join(reviewFolder(7, 'aaa7'), 'screenshot-10.jpg')]: '',
    [join(reviewFolder(7, 'aaa7'), 'shown-hash')]: '',
    [join(reviewFolder(12, 'bbb12'), 'body.md')]: body12,
  };

  const { document, calls } = await read({ page, details, jobs: { 7: 'aaa7', 12: 'bbb12' }, files });

  assert.deepEqual(shown(document.items), [
    {
      card: 7,
      title: 'The queue panel',
      category: 'merge',
      decisionCard: 'The panel now lists what waits on you.\n\n**Risk:** Undo: revert the commit.',
      screenshots: [join(reviewFolder(7, 'aaa7'), 'screenshot-2.png'), join(reviewFolder(7, 'aaa7'), 'screenshot-10.jpg')],
      lookAt: [null, null],
      pairs: [],
      changed: 'The panel now lists what waits on you.',
      rest: '**Risk:** Undo: revert the commit.',
      head: 'aaa7',
      identity: ids(7, 'aaa7', ['body.md', 'screenshot-2.png', 'screenshot-10.jpg']),
    },
    {
      card: 12,
      title: 'The collector reads once',
      category: 'merge',
      decisionCard: 'The collector now reads the board once.',
      visual: 'none',
      lookAt: [],
      pairs: [],
      changed: 'The collector now reads the board once.',
      rest: '',
      head: 'bbb12',
      identity: ids(12, 'bbb12', ['body.md']),
    },
  ]);
  assert.equal(document.format, 1);
  assert.equal(document.host, HOST);
  const detailQuery = calls.flat().find((arg) => arg.startsWith('query=') && arg.includes('CardDetails'));
  assert.deepEqual([7, 9, 10, 12].map((number) => detailQuery.includes(`i${number}:`)), [true, false, true, true]);
});

test('a held card shows its question even when awaiting push', async () => {
  const page = leanBoardPage([
    card(21, 'A parked job', 'Awaiting push'),
    card(22, 'A backlog card', 'Backlog'),
    card(23, 'A card that only mentions it', 'Backlog'),
  ]);
  const details = {
    i21: detail(21, '', ['Claim: machine-a, Claude Code, 2026-11-02T09:00Z', '  Needs owner: Pick the panel colours. Job: job/21 on machine-a.']),
    i22: detail(22, '', ['Needs owner: Which tracker should this use?']),
    i23: detail(23, '', ['See the Needs owner: note on card 22.']),
  };
  // A complete saved write-up for 21, so only the held comment keeps it from being a merge item.
  const files = {
    [join(reviewFolder(21, 'ccc21'), 'body.md')]: '## Evidence\n\nno visual change\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n',
  };

  const { document } = await read({ page, details, jobs: { 21: 'ccc21' }, files });

  assert.deepEqual(shown(document.items), [
    { card: 21, title: 'A parked job', category: 'question', question: 'Needs owner: Pick the panel colours. Job: job/21 on machine-a.', heldOn: 'machine-a' },
    { card: 22, title: 'A backlog card', category: 'question', question: 'Needs owner: Which tracker should this use?' },
  ]);
});

test('a question item names only the first line of its comment', async () => {
  const page = leanBoardPage([card(63, 'A question with a link', 'Backlog')]);
  const details = { i63: detail(63, '', ['Needs owner: Which colour?\n[click](https://example.com)']) };

  const { document } = await read({ page, details, jobs: {} });

  assert.deepEqual(shown(document.items), [
    { card: 63, title: 'A question with a link', category: 'question', question: 'Needs owner: Which colour?' },
  ]);
});

test('an awaiting card names the first batch-review fact that fails', async () => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const complete = '## Evidence\n\nno visual change\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n';
  const noDecisionCard = '## Evidence\n\nno visual change\n';
  const noScreenshot = '## Evidence\n\nBefore and after, in words.\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n';
  const saved = (number, head, body) => ({ [join(reviewFolder(number, head), 'body.md')]: body });

  const page = leanBoardPage([31, 32, 33, 34, 35, 36, 37, 38, 39].map((number) => card(number, `Card ${number}`, 'Awaiting push')));
  const details = {
    i31: detail(31, '', ['Claim: machine-a, Claude Code cloud, 2026-11-02T09:00Z']),
    i32: detail(32, '', ['Claim: machine-b, Claude Code, 2026-11-02T09:00Z']),
    i33: detail(33, '', []),
    i34: detail(34, '', [HERE]),
    i35: detail(35, '', [HERE]),
    i36: detail(36, '', [HERE]),
    i37: detail(37, '', [HERE]),
    i38: detail(38, '', [HERE]),
    // Fails the claim and has no worktree: only the first fact is named.
    i39: detail(39, '', ['Claim: machine-b, Claude Code, 2026-11-02T09:00Z']),
  };
  const files = {
    ...saved(31, 'h31', complete),
    ...saved(32, 'h32', complete),
    ...saved(35, 'h35', complete),
    ...saved(37, 'h37', noDecisionCard),
    ...saved(38, 'h38', noScreenshot),
  };
  const jobs = { 31: 'h31', 32: 'h32', 33: 'h33', 35: 'h35', 36: 'h36', 37: 'h37', 38: 'h38' };

  const { document } = await read({ page, details, jobs, files, dirty: [35] });

  const missing = (number, fact, next) => ({ card: number, title: `Card ${number}`, category: 'merge', missing: { fact, next } });
  const reopen = 'Reopen the job\'s session on this machine.';
  const notHere = ['its newest claim does not name this machine', 'Review it on the machine that built it.'];
  assert.deepEqual(shown(document.items), [
    missing(31, 'it is claimed for a cloud build', 'Open its pull request.'),
    { ...missing(32, ...notHere), elsewhere: 'machine-b' },
    missing(33, ...notHere),
    missing(34, 'no job worktree for it on this machine', reopen),
    missing(35, 'its job worktree has uncommitted changes', reopen),
    missing(36, 'no saved write-up for its worktree\'s head', reopen),
    missing(37, 'its saved write-up has no decision card', reopen),
    missing(38, 'its write-up has no screenshot and does not say no visual change', reopen),
    { ...missing(39, ...notHere), elsewhere: 'machine-b' },
  ]);
});

test('an Evidence section that only mentions visual change still needs a screenshot', async () => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const pending = '## Evidence\n\nNo visual change evidence yet; screenshots are pending.\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n';
  const page = leanBoardPage([card(64, 'Screenshots still pending', 'Awaiting push')]);
  const details = { i64: detail(64, '', [HERE]) };
  const files = { [join(reviewFolder(64, 'ddd64'), 'body.md')]: pending };

  const { document } = await read({ page, details, jobs: { 64: 'ddd64' }, files });

  assert.deepEqual(shown(document.items), [
    {
      card: 64,
      title: 'Screenshots still pending',
      category: 'merge',
      missing: { fact: 'its write-up has no screenshot and does not say no visual change', next: 'Reopen the job\'s session on this machine.' },
    },
  ]);
});

test('an Evidence line that reads exactly No visual change. still counts as no visual change', async () => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const exact = `## Evidence\n\nNo visual change.\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n${CLEAR_PROOF}`;
  const page = leanBoardPage([card(65, 'Exactly no visual change', 'Awaiting push')]);
  const details = { i65: detail(65, waitingLine(65, 'eee65', ['body.md']), [HERE]) };
  const files = { [join(reviewFolder(65, 'eee65'), 'body.md')]: exact };

  const { document } = await read({ page, details, jobs: { 65: 'eee65' }, files });

  assert.deepEqual(shown(document.items), [
    { card: 65, title: 'Exactly no visual change', category: 'merge', decisionCard: 'A card.', visual: 'none', lookAt: [], pairs: [], changed: 'A card.', rest: '',
      head: 'eee65', identity: ids(65, 'eee65', ['body.md']) },
  ]);
});

test('each card takes its first matching category', async () => {
  const page = leanBoardPage([
    card(51, 'Held and waiting', 'Awaiting push'),
    card(52, 'Waiting for approval', 'Awaiting push'),
    card(53, 'Proposed: Waiting for approval', 'Awaiting push'),
    card(54, 'Proposed: Held for a question', 'Backlog'),
    card(56, 'Ready and plain', 'Ready'),
    card(57, 'Ready and held', 'Ready'),
    card(58, 'Ready and claimed', 'Ready'),
    card(59, 'Proposed: Ready and proposed', 'Ready'),
  ]);
  const details = {
    i51: detail(51, '', ['Needs owner: Which colour?']),
    i52: detail(52, '', []),
    i53: detail(53, '', []),
    i54: detail(54, '', ['Needs owner: Which size?']),
    i56: detail(56, '', []),
    i57: detail(57, '', ['Needs owner: Which tracker?']),
    i58: detail(58, '', ['Claim: machine-b, Codex, 2026-11-02T09:00Z']),
    i59: detail(59, '', []),
  };

  const { document } = await read({ page, details, jobs: {} });

  const missing = { fact: 'its newest claim does not name this machine', next: 'Review it on the machine that built it.' };
  assert.deepEqual(shown(document.items), [
    { card: 51, title: 'Held and waiting', category: 'question', question: 'Needs owner: Which colour?' },
    { card: 52, title: 'Waiting for approval', category: 'merge', missing },
    { card: 53, title: 'Proposed: Waiting for approval', category: 'merge', missing },
    { card: 54, title: 'Proposed: Held for a question', category: 'question', question: 'Needs owner: Which size?' },
    { card: 57, title: 'Ready and held', category: 'question', question: 'Needs owner: Which tracker?' },
    { card: 59, title: 'Proposed: Ready and proposed', category: 'suggested' },
  ]);
});

// The `git` that answers the fetched-main settings reads, `settings.settingText` being the text of
// `.agents/factory-settings.json` on fetched main; any other read is unexpected.
function settingsGit(settings = {}) {
  const {
    settingOid = 'a'.repeat(40),
    settingMode = '100644\n',
    settingText = '{"version":1,"waitForOwner":"when-needed"}',
  } = settings;
  return (callArgs) => {
    const command = JSON.stringify(callArgs);
    if (command === JSON.stringify(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}'])) return `${settingOid}\n`;
    if (command === JSON.stringify(['ls-tree', '--full-tree', '--format=%(objectmode)', settingOid, '--', '.agents/factory-settings.json'])) return settingMode;
    if (command === JSON.stringify(['show', `${settingOid}:.agents/factory-settings.json`])) return settingText;
    throw new Error(`unexpected settings git read: ${callArgs.join(' ')}`);
  };
}

test('an unclaimed Ready card is never a queue item of its own', async () => {
  const page = leanBoardPage([
    card(56, 'Ready and plain', 'Ready'),
    card(57, 'Ready and plain too', 'Ready'),
    card(58, 'Ready and claimed', 'Ready'),
    card(59, 'Proposed: Ready and proposed', 'Ready'),
  ]);
  const details = {
    i56: detail(56, '', []),
    i57: detail(57, '', []),
    i58: detail(58, '', ['Claim: machine-b, Codex, 2026-11-02T09:00Z']),
    i59: detail(59, '', []),
  };
  const { document } = await read({ page, details, jobs: {} });

  assert.deepEqual(shown(document.items), [{ card: 59, title: 'Proposed: Ready and proposed', category: 'suggested' }]);
  assert.deepEqual(document.sources, [{ name: 'board', ok: true }, { name: 'details', ok: true }]);
});

test('the digest lists the last day\'s first-parent merges newest first', async () => {
  const page = leanBoardPage([]);
  const digest = [
    'c3c3c3\t2026-11-09T09:30:00+00:00\tThe queue panel shows the digest (#600)',
    'b2b2b2\t2026-11-09T01:15:00+00:00\tFix a typo\twith a tab',
    'a1a1a1\t2026-11-08T22:00:00+01:00\tMerge pull request #599',
  ].join('\n') + '\n';
  const fetchedHead = (path) => {
    if (path !== resolve(ROOT, '.git', 'FETCH_HEAD')) throw new Error(`unexpected file time ${path}`);
    return '2026-11-09T10:00:00.000Z';
  };

  const withFetch = await read({ page, details: {}, jobs: {}, digest, fileTime: fetchedHead });

  assert.deepEqual(withFetch.document.digest, [
    { sha: 'c3c3c3', at: '2026-11-09T09:30:00+00:00', subject: 'The queue panel shows the digest (#600)' },
    { sha: 'b2b2b2', at: '2026-11-09T01:15:00+00:00', subject: 'Fix a typo\twith a tab' },
    { sha: 'a1a1a1', at: '2026-11-08T22:00:00+01:00', subject: 'Merge pull request #599' },
  ]);
  assert.equal(withFetch.document.fetchedAt, '2026-11-09T10:00:00.000Z');

  const neverFetched = await read({ page, details: {}, jobs: {} });
  assert.deepEqual(neverFetched.document.digest, []);
  assert.equal(neverFetched.document.fetchedAt, null);
});

// The sources that failed, whatever else was read.
const failedSources = (document) => document.sources.filter((source) => !source.ok);

test('a failed source is reported with its cause', async (t) => {
  const unresolved = leanNode({ id: 'PVTI_unresolved', content: { __typename: 'Issue', title: 'Content that did not resolve' }, status: 'Backlog', routing: 'Platform' });
  const page = leanBoardPage([card(7, 'A ready card', 'Ready'), card(8, 'A waiting card', 'Awaiting push'), unresolved]);
  const other = (args) => {
    if (args.includes('before=c8')) throw new Error('older page offline');
    return {
      data: {
        repository: {
          i7: { ...detail(7, '', []), body: null },
          i8: {
            number: 8,
            body: '',
            parent: null,
            comments: {
              totalCount: 150,
              pageInfo: { hasPreviousPage: true, startCursor: 'c8' },
              nodes: Array.from({ length: 100 }, (_, index) => commentNode(`comment ${index}`, index)),
            },
          },
        },
      },
    };
  };

  const unread = await read({ page, other, jobs: {} });

  assert.deepEqual(failedSources(unread.document), [
    { name: 'board', ok: false, error: '1 card(s) could not be read on this scan: their content did not resolve' },
    { name: 'details', ok: false, error: 'card 7: malformed detail: body; card 8: older page offline' },
  ]);
  assert.deepEqual(shown(unread.document.items), []);

  // A GitHub board that exists and lists nothing is an empty board, not a failed source.
  const empty = await read({ page: leanBoardPage([]), details: {}, jobs: {} });
  assert.deepEqual(failedSources(empty.document), []);
  assert.deepEqual(shown(empty.document.items), []);

  // A merge digest that cannot be read is null, never the empty list that reads as "nothing merged".
  const waiting = leanBoardPage([card(12, 'A backlog card', 'Backlog')]);
  const waitingDetails = { i12: detail(12, '', []) };
  const unreadableDigest = await read({
    page: waiting,
    details: waitingDetails,
    jobs: {},
    run: (args) => {
      if (args[0] === 'log') throw new Error("fatal: bad revision 'origin/main'");
      return scriptedGit({})(args);
    },
  });
  const [digestSource] = failedSources(unreadableDigest.document);
  assert.equal(failedSources(unreadableDigest.document).length, 1);
  assert.equal(digestSource.name, 'digest');
  assert.equal(digestSource.ok, false);
  assert.ok(digestSource.error.includes("fatal: bad revision 'origin/main'"), digestSource.error);
  assert.equal(unreadableDigest.document.digest, null);

  // Without the worktree list no waiting card can be judged, so none is shown as a merge.
  const here = detail(13, '', ['Claim: machine-a, Claude Code, 2026-11-02T09:00Z']);
  const noWorktrees = await read({
    page: leanBoardPage([card(13, 'A waiting card', 'Awaiting push')]),
    details: { i13: here },
    jobs: {},
    run: (args) => {
      if (args[0] === 'worktree') throw new Error('fatal: not a git repository');
      return scriptedGit({})(args);
    },
  });
  assert.deepEqual(failedSources(noWorktrees.document), [{ name: 'worktrees', ok: false, error: 'fatal: not a git repository' }]);
  assert.deepEqual(shown(noWorktrees.document.items), []);

  // The entry point reports a failed board read as a document, not a crash.
  const offline = installFakeGh('owner-queue-offline-', "process.stderr.write('fake gh: offline'); process.exitCode = 1;");
  t.after(() => offline.cleanup());
  const entry = toolkit.script('owner-queue.mjs');
  const printed = spawnSync(process.execPath, [entry], { cwd: toolkit.root, encoding: 'utf8', timeout: 30_000, env: offline.env() });
  assert.equal(printed.status, 0, printed.stderr);
  const document = JSON.parse(printed.stdout);
  assert.equal(document.format, 1);
  const board = document.sources.find((source) => source.name === 'board');
  assert.equal(board.ok, false);
  assert.ok(board.error.includes('fake gh: offline'), board.error);

  // An argument is refused before any read.
  const refused = spawnSync(process.execPath, [entry, '--all'], { cwd: toolkit.root, encoding: 'utf8', timeout: 30_000, env: offline.env() });
  assert.equal(refused.status, 2);
  assert.ok(refused.stderr.startsWith('usage: node scripts/owner-queue.mjs'), refused.stderr);
  assert.equal(refused.stdout, '');
});

test('a card whose comments were not all read is reported and never classified', async () => {
  const page = leanBoardPage([card(7, 'A ready card', 'Ready'), card(8, 'A ready card with an older page', 'Ready')]);
  // Card 8's loaded comment is a held question, so a reader that classified partial evidence would emit it.
  const other = (args) => {
    if (args.includes('before=c8')) throw new Error('older page offline');
    return {
      data: {
        repository: {
          i7: detail(7, '', ['Needs owner: Which colour?']),
          i8: {
            number: 8,
            body: '',
            parent: null,
            comments: {
              totalCount: 3,
              pageInfo: { hasPreviousPage: true, startCursor: 'c8' },
              nodes: ['Needs owner: Which tracker?', 'A later comment'].map(commentNode),
            },
          },
        },
      },
    };
  };

  const { document } = await read({ page, other, jobs: {} });

  assert.deepEqual(failedSources(document), [{ name: 'details', ok: false, error: 'card 8: older page offline' }]);
  assert.deepEqual(shown(document.items), [
    { card: 7, title: 'A ready card', category: 'question', question: 'Needs owner: Which colour?' },
  ]);
});

const NO_WAITING_VERSION = {
  fact: 'its card names no waiting version matching its job\'s current version',
  next: 'Finish any change request in chat, or reopen the job\'s session on this machine.',
};

test('a merge item is missing only where its card ends with a waiting version that does not match its worktree', async () => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const head = '6'.repeat(40);
  const names = ['body.md', 'screenshot-1.png'];
  const files = {
    [join(reviewFolder(66, head), 'body.md')]: `## Evidence\n\nBefore and after.\n\n<details>\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n${CLEAR_PROOF}`,
    [join(reviewFolder(66, head), 'screenshot-1.png')]: '',
  };
  const complete = {
    card: 66, title: 'A waiting card', category: 'merge', decisionCard: 'A card.', screenshots: [join(reviewFolder(66, head), 'screenshot-1.png')],
    lookAt: [null], pairs: [], changed: 'A card.', rest: '', head, identity: ids(66, head, names),
  };
  const missing = { card: 66, title: 'A waiting card', category: 'merge', missing: NO_WAITING_VERSION };
  const rows = [
    ['no state line', 'Scope of card 66.', complete],
    ['a line naming another head', `Scope of card 66.\n${waitingLine(66, '7'.repeat(40), names)}`, missing],
    ['a line naming another identity', `Scope of card 66.\n${waitingLine(66, head, ['body.md'])}`, missing],
    ['a line naming another card', `Scope of card 66.\n${waitingLine(66, head, names).replace('job/66 ', 'job/67 ')}`, missing],
    ['a line that is not the last line', `Scope of card 66.\n${waitingLine(66, head, names)}\nA later note.`, complete],
    ['a parked line', 'Scope of card 66.\nParked: from the queue panel', complete],
    ['a matching line', `Scope of card 66.\n${waitingLine(66, head, names)}`, complete],
  ];
  const observed = await Promise.all(rows.map(async ([row, body]) => {
    const page = leanBoardPage([card(66, 'A waiting card', 'Awaiting push')]);
    const { document } = await read({ page, details: { i66: detail(66, body, [HERE]) }, jobs: { 66: head }, files });
    return { row, items: shown(document.items) };
  }));
  assert.deepEqual(observed, rows.map(([row, , item]) => ({ row, items: [item] })));
});

// A deliver menu draws its Yes only where the version its job asked about is the version its merge shows, so a complete
// merge item carries the proof it was judged on: its worktree's head and the identities of its saved write-up and
// screenshots, as a waiting line names them.
test('a complete merge item carries the head and identity of the proof it was judged on', async () => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const head = '5'.repeat(40);
  const names = ['body.md', 'screenshot-1.png', 'screenshot-2.png'];
  const files = {
    [join(reviewFolder(67, head), 'body.md')]: `## Evidence\n\nBefore and after.\n\n<details>\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n${CLEAR_PROOF}`,
    [join(reviewFolder(67, head), 'screenshot-1.png')]: '',
    [join(reviewFolder(67, head), 'screenshot-2.png')]: '',
  };
  for (const body of ['Scope of card 67.', `Scope of card 67.\n${waitingLine(67, head, names)}`]) {
    const page = leanBoardPage([card(67, 'A card with a proof', 'Awaiting push')]);
    const { document } = await read({ page, details: { i67: detail(67, body, [HERE]) }, jobs: { 67: head }, files });
    const [item] = shown(document.items);
    assert.equal(item.missing, undefined, `the merge is complete: ${JSON.stringify(item)}`);
    assert.deepEqual({ head: item.head, identity: item.identity }, { head, identity: ids(67, head, names) }, `its proof, under the card body ${JSON.stringify(body)}`);
  }
});

// The merge item of card 70, claimed here, whose saved write-up holds `evidence` and then `decision` in its collapsed
// Decision card, with the named screenshots saved beside it.
/** @param {{ evidence: string, screenshots?: string[], decision?: string }} writeUp */
const provenMerge = async ({ evidence, screenshots = ['screenshot-1.png', 'screenshot-2.png'], decision = 'A card.' }) => {
  const saved = (name) => join(reviewFolder(70, 'fff70'), name);
  const files = {
    [saved('body.md')]: `## Evidence\n\n${evidence}\n\n<details>\n\n<summary>Decision card</summary>\n\n${decision}\n\n</details>\n${CLEAR_PROOF}`,
    ...Object.fromEntries(screenshots.map((name) => [saved(name), ''])),
  };
  const page = leanBoardPage([card(70, 'A card with proof lines', 'Awaiting push')]);
  const details = { i70: detail(70, '', ['Claim: machine-a, Claude Code, 2026-11-02T09:00Z']) };
  const { document } = await read({ page, details, jobs: { 70: 'fff70' }, files });
  return shown(document.items)[0];
};

// What an item records from its write-up's optional lines; `recommendation` is a key only where the item has one.
const proofLines = (item) => ({
  missing: item.missing,
  ...'recommendation' in item && { recommendation: item.recommendation },
  lookAt: item.lookAt,
  pairs: item.pairs,
});

test('a waiting merge carries the recommendation, what to look at and pairs its write-up records', async () => {
  const item = await provenMerge({
    screenshots: ['screenshot-2.png', 'screenshot-3.jpg', 'screenshot-10.webp', 'screenshot-11.gif'],
    evidence: [
      'Before: a narrow card. After: three columns.',
      '',
      'Recommendation: Release it. The drive passed in all three themes.',
      'Look at: screenshot-10 | The footer stays pinned',
      'Look at: screenshot-2 | The rail order',
      'Before and after: screenshot-2 | screenshot-10 | Decisions width',
      'Before and after: screenshot-11 | screenshot-3 | Rail card',
    ].join('\n'),
  });

  assert.deepEqual(proofLines(item), {
    missing: undefined,
    recommendation: 'Release it. The drive passed in all three themes.',
    lookAt: ['The rail order', null, 'The footer stays pinned', null],
    pairs: [{ before: 0, after: 2, label: 'Decisions width' }, { before: 3, after: 1, label: 'Rail card' }],
  });
});

test('a write-up line that is absent, repeated, too long, outside Evidence or names no saved screenshot is not recorded and leaves the merge complete', async () => {
  const three = ['screenshot-1.png', 'screenshot-2.png', 'screenshot-3.png'];
  const four = [...three, 'screenshot-4.png'];
  const pairLine = (before, after, label) => `Before and after: screenshot-${before} | screenshot-${after} | ${label}`;
  // Eleven ordered pairs of four screenshots, no two alike.
  const elevenPairs = [[1, 2], [1, 3], [1, 4], [2, 1], [2, 3], [2, 4], [3, 1], [3, 2], [3, 4], [4, 1], [4, 2]]
    .map(([before, after]) => pairLine(before, after, `View ${before} to ${after}`));
  const tenRecorded = [
    { before: 0, after: 1, label: 'View 1 to 2' }, { before: 0, after: 2, label: 'View 1 to 3' },
    { before: 0, after: 3, label: 'View 1 to 4' }, { before: 1, after: 0, label: 'View 2 to 1' },
    { before: 1, after: 2, label: 'View 2 to 3' }, { before: 1, after: 3, label: 'View 2 to 4' },
    { before: 2, after: 0, label: 'View 3 to 1' }, { before: 2, after: 1, label: 'View 3 to 2' },
    { before: 2, after: 3, label: 'View 3 to 4' }, { before: 3, after: 0, label: 'View 4 to 1' },
  ];
  const release = 'Recommendation: Release it.';
  /** @type {[string, Parameters<typeof provenMerge>[0], Record<string, unknown>][]} */
  const rows = [
    ['no note and no pair line', { evidence: release },
      { recommendation: 'Release it.', lookAt: [null, null], pairs: [] }],
    ['a repeated recommendation', { evidence: `${release}\nRecommendation: Hold it.\nLook at: screenshot-1 | First` },
      { lookAt: ['First', null], pairs: [] }],
    ['a repeated note for one screenshot', { evidence: `${release}\nLook at: screenshot-1 | One\nLook at: screenshot-1 | Another\nLook at: screenshot-2 | Two` },
      { recommendation: 'Release it.', lookAt: [null, 'Two'], pairs: [] }],
    ['a repeated ordered pair under two labels, beside its reverse', { evidence: [pairLine(1, 2, 'Width'), pairLine(1, 2, 'Height'), pairLine(2, 1, 'Reversed')].join('\n') },
      { lookAt: [null, null], pairs: [{ before: 1, after: 0, label: 'Reversed' }] }],
    ['unknown and repeated screenshots, beside one screenshot in two pairs', {
      screenshots: three,
      evidence: ['Look at: screenshot-9 | Nowhere', 'Look at: screenshot-2 | Two', pairLine(9, 1, 'From nowhere'), pairLine(1, 9, 'To nowhere'),
        pairLine(2, 2, 'Itself'), pairLine(1, 2, 'Kept'), pairLine(1, 3, 'Also kept')].join('\n'),
    }, { lookAt: [null, 'Two', null], pairs: [{ before: 0, after: 1, label: 'Kept' }, { before: 0, after: 2, label: 'Also kept' }] }],
    ['a recommendation of 600 characters', { evidence: `Recommendation: ${'r'.repeat(600)}` },
      { recommendation: 'r'.repeat(600), lookAt: [null, null], pairs: [] }],
    ['a recommendation of 601 characters', { evidence: `Recommendation: ${'r'.repeat(601)}\nLook at: screenshot-1 | One` },
      { lookAt: ['One', null], pairs: [] }],
    ['notes of 200 and 201 characters', { evidence: `Look at: screenshot-1 | ${'n'.repeat(200)}\nLook at: screenshot-2 | ${'n'.repeat(201)}` },
      { lookAt: ['n'.repeat(200), null], pairs: [] }],
    ['labels of 80 and 81 characters', { evidence: `${pairLine(1, 2, 'l'.repeat(80))}\n${pairLine(2, 1, 'l'.repeat(81))}` },
      { lookAt: [null, null], pairs: [{ before: 0, after: 1, label: 'l'.repeat(80) }] }],
    ['ten pair lines', { screenshots: four, evidence: elevenPairs.slice(0, 10).join('\n') },
      { lookAt: [null, null, null, null], pairs: tenRecorded }],
    ['eleven pair lines', { screenshots: four, evidence: [release, ...elevenPairs].join('\n') },
      { recommendation: 'Release it.', lookAt: [null, null, null, null], pairs: [] }],
    ['lines in another section', { evidence: `${release}\n\n## Notes\n\nRecommendation: Hold it.\nLook at: screenshot-1 | Elsewhere\n${pairLine(1, 2, 'Elsewhere')}` },
      { recommendation: 'Release it.', lookAt: [null, null], pairs: [] }],
    ['lines inside a collapsed block', {
      evidence: `Look at: screenshot-1 | Shown\n\n<details>\n\nRecommendation: Folded.\nLook at: screenshot-2 | Folded\n${pairLine(1, 2, 'Folded')}\n\n</details>`,
    }, { lookAt: ['Shown', null], pairs: [] }],
    ['lines below a collapsed block', {
      evidence: `Look at: screenshot-1 | Shown\n\n<details>\n\nFolded.\n\n</details>\n\nRecommendation: Below.\nLook at: screenshot-2 | Below\n${pairLine(1, 2, 'Below')}`,
    }, { lookAt: ['Shown', null], pairs: [] }],
    ['an empty recommendation, note and label', {
      evidence: `Recommendation:\nLook at: screenshot-1 |\nLook at: screenshot-2 | Two\n${pairLine(1, 2, '')}`,
    }, { lookAt: [null, 'Two'], pairs: [] }],
    ['a recommendation of spaces alone', { evidence: 'Recommendation:   \nLook at: screenshot-1 | One' },
      { lookAt: ['One', null], pairs: [] }],
    ['lines inside a comment and a fence', {
      evidence: `${release}\n\n<!--\nLook at: screenshot-2 | Commented\n-->\n\n\`\`\`\nRecommendation: Fenced.\nLook at: screenshot-1 | Fenced\n\`\`\``,
    }, { recommendation: 'Release it.', lookAt: [null, null], pairs: [] }],
    ['a note on a write-up with no screenshot', { screenshots: [], evidence: `No visual change.\n\n${release}\nLook at: screenshot-1 | Nothing saved` },
      { recommendation: 'Release it.', lookAt: [], pairs: [] }],
    // Card #414, final review repair F5 (new behaviour): a name two saved files share names neither.
    ['a note and pairs naming a stem two files share, beside a note for the third', {
      screenshots: ['screenshot-1.jpg', 'screenshot-1.png', 'screenshot-2.png'],
      evidence: ['Look at: screenshot-1 | Which one', 'Look at: screenshot-2 | Two', pairLine(1, 2, 'From either'), pairLine(2, 1, 'To either')].join('\n'),
    }, { lookAt: [null, null, 'Two'], pairs: [] }],
  ];

  const observed = await Promise.all(rows.map(async ([row, writeUp]) => ({ row, ...proofLines(await provenMerge(writeUp)) })));

  assert.deepEqual(observed, rows.map(([row, , recorded]) => ({ row, missing: undefined, ...recorded })));
});

test('a waiting merge\'s what changed and the rest of its card together lose no paragraph', async () => {
  const later = '**Risk:** Undo: revert the commit.\n\nPassed: lint.\nFailed: none\nUntested: none';
  /** @type {[string, string, Record<string, unknown>][]} */
  const rows = [
    ['two summary paragraphs before the later blocks', `What changes: The panel is wider.\n\nThe rail keeps its order.\n\n${later}`,
      { changed: 'The panel is wider.\n\nThe rail keeps its order.', rest: later }],
    ['a summary alone', 'The panel is wider.',
      { changed: 'The panel is wider.', rest: '' }],
    ['an image among the later paragraphs', 'The panel is wider.\n\n![screenshot-1](screenshot-1.png)\n\n**Risk:** none.',
      { changed: 'The panel is wider.', rest: { plain: '![screenshot-1](screenshot-1.png)\n\n**Risk:** none.' } }],
    ['raw HTML among the later paragraphs', 'The panel is wider.\n\nRisk: a <b>bold</b> claim.',
      { changed: 'The panel is wider.', rest: { plain: 'Risk: a <b>bold</b> claim.' } }],
    ['raw HTML in the summary', 'The panel is <b>wider</b>.\n\n**Risk:** none.',
      { changed: { plain: 'The panel is <b>wider</b>.' }, rest: '**Risk:** none.' }],
    ['no summary before the first later block', '**Risk:** none.\n\nReach: the panel.',
      { changed: { unread: 'card #70\'s decision card opens with no summary' }, rest: '**Risk:** none.\n\nReach: the panel.' }],
    ['a bare label before the first later block', 'What changes:\n\n**Risk:** none.',
      { changed: { unread: 'card #70\'s decision card opens with no summary' }, rest: 'What changes:\n\n**Risk:** none.' }],
  ];

  const observed = await Promise.all(rows.map(async ([row, decision]) => {
    const { missing, changed, rest } = await provenMerge({ evidence: 'No visual change.', screenshots: [], decision });
    return { row, missing, changed, rest };
  }));

  assert.deepEqual(observed, rows.map(([row, , parts]) => ({ row, missing: undefined, ...parts })));
});

// The board the collector shows beside its queue, expected as written by hand: each open card in the order the board
// listed it, its column, its place within that column, the open blockers, the newest claim and the first queue item it
// waits on. A Done card is left out, and a card whose comments were not all read says so and shows no claim or wait. A
// GitHub board says it moves and places cards, and each card it read carries a version.
test('every open card of a fixed board carries its column, place, open blockers, claim, what it waits on, its outcome and its job worktree', async () => {
  const claimed = leanNode({
    id: 'PVTI_11',
    content: { __typename: 'Issue', number: 11, title: 'A claimed job', blockers: [{ number: 3, state: 'OPEN' }, { number: 4, state: 'CLOSED', stateReason: 'COMPLETED' }] },
    status: 'In progress',
    routing: 'Platform',
  });
  const page = leanBoardPage([
    card(10, 'A plain ready card', 'Ready'),
    claimed,
    card(12, 'A shipped card', 'Done'),
    card(13, 'A ready card with a question', 'Ready'),
    card(14, 'A card whose comments were not all read', 'In progress'),
  ]);
  const other = (args) => {
    if (args.includes('before=c14')) throw new Error('older page offline');
    return {
      data: {
        repository: {
          i10: detail(10, ['## Problem', '', 'Why.', '', '## What to build', '', 'Show the sheet', 'from the right.', '', 'Then more.', '', '## Acceptance criteria', '', '- [ ] It opens.', ''].join('\n'), []),
          i11: detail(11, '## What to build\n\nOne paragraph only.\n', ['Claim: machine-a, Claude Code, 2026-11-01T09:00Z', 'Claim: machine-b, Codex, 2026-11-02T09:00Z']),
          i13: detail(13, '```\n## What to build\n', ['Needs owner: Which colour?']),
          i14: {
            number: 14,
            body: '',
            parent: null,
            comments: { totalCount: 3, pageInfo: { hasPreviousPage: true, startCursor: 'c14' }, nodes: ['A later comment', 'Another comment'].map(commentNode) },
          },
        },
      },
    };
  };

  const { document } = await read({ page, other, jobs: { 11: 'a'.repeat(40) } });

  assert.deepEqual(unversioned(document.board), {
    moves: true,
    places: true,
    releases: true,
    pullsFrom: BOARD_SLUG,
    cards: [
      { card: 10, title: 'A plain ready card', column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: null, outcome: { text: 'Show the sheet from the right.', more: true }, showFirst: false, worktree: null },
      { card: 11, title: 'A claimed job', column: 'In progress', order: 1, blockers: [3], claim: { machine: 'machine-b', runtime: 'Codex' }, waitsOn: null, outcome: { text: 'One paragraph only.', more: false }, showFirst: false, worktree: worktreeOf(11) },
      { card: 13, title: 'A ready card with a question', column: 'Ready', order: 2, blockers: [], claim: null, waitsOn: 'question', outcome: { unread: 'a code fence is left open' }, showFirst: false, worktree: null },
      { card: 14, title: 'A card whose comments were not all read', column: 'In progress', order: 2, blockers: [], unread: 'older page offline', showFirst: false, worktree: null },
    ],
  });
});

test('a board that cannot be read is null, never empty', async () => {
  const offline = await collect({
    root: ROOT, executor: () => { throw new Error('gh: offline'); }, run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });
  // A GitHub board that exists and lists nothing is an empty board: available, with no cards.
  const { document: empty } = await read({ page: leanBoardPage([]), details: {}, jobs: {} });

  assert.deepEqual(failedSources(offline), [{ name: 'board', ok: false, error: 'gh: offline' }]);
  assert.deepEqual(failedSources(empty), []);
  assert.deepEqual(empty.sources.find((source) => source.name === 'board'), { name: 'board', ok: true });
  assert.equal(offline.board, null);
  assert.deepEqual(empty.board.cards, []);
});

test('a board that stays unavailable is reported in plain words with no raw command', async () => {
  const pauses = [];
  // A failed `gh` call as Node's execFileSync throws it when GitHub's error body is not JSON.
  const unavailable = () => Object.assign(new Error('Command failed: gh api graphql --paginate --slurp -f query=...\ngh: HTTP 503\n'), { status: 1, stderr: 'gh: HTTP 503\n' });

  const document = await collect({
    root: ROOT, executor: () => { throw unavailable(); }, pause: (ms) => pauses.push(ms), run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });

  const board = document.sources.find((source) => source.name === 'board');
  assert.equal(board.error, 'GitHub is temporarily unavailable (HTTP 503), still after 3 retries. Nothing retries on its own: try again in a minute.');
  assert.doesNotMatch(board.error, /query=/);
  assert.deepEqual(pauses, [1000, 4000, 9000]);
});

test('a board read refused for an expired sign-in is reported in plain words, with the raw failure as its details', async () => {
  const refused = Object.assign(new Error('Command failed: gh api graphql -f query=q\ngh: Bad credentials (HTTP 401)\n'), { status: 1, stderr: 'gh: Bad credentials (HTTP 401)\n' });

  const document = await collect({
    root: ROOT, executor: () => { throw refused; }, pause: () => {}, run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });

  assert.deepEqual(document.sources.find((source) => source.name === 'board'), {
    name: 'board',
    ok: false,
    error: 'GitHub did not accept the saved sign-in (HTTP 401). Sign in again with gh auth login, then read again.',
    details: 'Command failed: gh api graphql -f query=q gh: Bad credentials (HTTP 401)',
  });
});

// A `start` as `ghStart` gives one: it records each request it starts and resolves it to its outcome, a function that
// returns `answer`'s reply or throws its failure. A request `holds` picks stays pending until the test releases it,
// with the failure it should settle with, if any; every other request settles at once. `peak.pending` is the largest
// number of requests held at one time.
/** @param {(args: string[]) => string} answer @param {(args: string[]) => boolean} holds */
function heldStart(answer, holds) {
  /** @type {string[][]} */
  const started = [];
  /** @type {{ request: string[], release: (failure?: Error) => void }[]} */
  const held = [];
  const peak = { pending: 0 };
  /** @param {string[]} request @param {Error} [failure] */
  const outcome = (request, failure) => {
    if (failure !== undefined) return () => { throw failure; };
    try {
      const reply = answer(request);
      return () => reply;
    } catch (error) {
      return () => { throw error; };
    }
  };
  const start = (/** @type {string[]} */ request) => {
    started.push(request);
    if (!holds(request)) return Promise.resolve(outcome(request));
    return new Promise((resolve) => {
      const entry = { request, release: (/** @type {Error | undefined} */ failure) => {
        held.splice(held.indexOf(entry), 1);
        resolve(outcome(request, failure));
      } };
      held.push(entry);
      peak.pending = Math.max(peak.pending, held.length);
    });
  };
  return { start, started, held, peak };
}

// One turn of the event loop: every promise a settled read resolved has run on by the end of it. The tests wait on
// it, never on a held read, so a collector that starts nothing ends at an assertion instead of hanging.
const turn = () => new Promise((resolve) => setImmediate(resolve));

const IDENTITY_READ = 'api user --jq .login';
const requestKind = (args) => (args.join(' ') === IDENTITY_READ ? 'identity' : boardRequestKind(args));

// new behaviour: the queue's opening reads need no reply of one another, so they are in flight together: the gh
// login, the project listing without its Done cards, the open issue walk and the open pull request walk. The recently updated walk is read after
// the open walk answered, as fetchBoard reads it, and the login the queue reports is the one the identity read printed.
test('collect starts the identity, the Done-filtered listing and the open issue walk together, and the recently updated walk only after', async () => {
  const replies = {
    board: [leanBoardPage([card(10, 'A ready card', 'Ready')])],
    other: (/** @type {string[]} */ args) => (args.join(' ') === IDENTITY_READ ? 'signed-in-owner\n' : { data: { repository: { i10: detail(10, '', []) } } }),
  };
  const answers = boardReadExec(replies);
  const { exec, calls } = boardReadExec(replies);
  let holding = true;
  const reads = heldStart(answers.exec, () => holding);

  const collecting = collect({
    root: ROOT, executor: exec, start: reads.start, run: scriptedGit({}), hostname: HOST, fileTime: notFound, ...folder({}),
  });
  await turn();

  assert.deepEqual(reads.started.map(requestKind).sort(), ['board', 'identity', 'issues', 'pulls']);
  const listing = reads.started.find((args) => boardRequestKind(args) === 'board');
  assert.match(/** @type {string[]} */ (listing).join(' '), /-status:Done/);
  assert.deepEqual(reads.started.find((args) => requestKind(args) === 'identity'), ['api', 'user', '--jq', '.login']);
  assert.ok(!calls.some((args) => boardRequestKind(args) === 'closedIssues'), calls.map((args) => args.join(' ')).join('\n'));

  holding = false;
  for (const entry of [...reads.held]) entry.release();
  await turn();
  const document = await collecting;

  assert.ok(calls.some((args) => boardRequestKind(args) === 'closedIssues'), calls.map((args) => args.join(' ')).join('\n'));
  assert.equal(document.notifications.login, 'signed-in-owner');
});

// new behaviour: card details are read in batches of DETAIL_BATCH_SIZE cards, at most four batches in flight, the
// next starting as one settles; a batch that fails leaves exactly its own cards unread, whatever order batches settle in.
test('collect reads card details at most four batches at a time and attributes each card', async () => {
  const numbers = Array.from({ length: 5 * DETAIL_BATCH_SIZE }, (_, index) => index + 1);
  const isDetailRead = (/** @type {string[]} */ args) => (args.find((arg) => arg.startsWith('query=')) ?? '').includes('CardDetails');
  const replies = {
    board: [leanBoardPage(numbers.map((number) => card(number, `Card ${number}`, 'Ready')))],
    other: (/** @type {string[]} */ args) => {
      const query = args.find((arg) => arg.startsWith('query=')) ?? '';
      const asked = [...query.matchAll(/\bi(\d+): issue\(number:/g)].map(([, number]) => Number(number));
      return { data: { repository: Object.fromEntries(asked.map((number) => [`i${number}`, detail(number, '', [])])) } };
    },
  };
  const answers = boardReadExec(replies);
  const { exec } = boardReadExec(replies);
  const reads = heldStart(answers.exec, isDetailRead);
  const detailsStarted = () => reads.started.filter(isDetailRead);

  const collecting = collect({
    root: ROOT, executor: exec, start: reads.start, run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });
  await turn();

  assert.equal(detailsStarted().length, 4);
  assert.equal(reads.held.length, 4);

  // The second batch settles first and fails.
  /** @type {{ release: (failure?: Error) => void }} */ (reads.held[1]).release(new Error('gh: batch offline'));
  await turn();

  assert.equal(detailsStarted().length, 5);
  for (const entry of [...reads.held]) entry.release();
  await turn();
  const document = await collecting;

  assert.equal(reads.peak.pending, 4);
  const failedCards = Array.from({ length: DETAIL_BATCH_SIZE }, (_, index) => DETAIL_BATCH_SIZE + 1 + index);
  assert.deepEqual(document.sources.find((source) => source.name === 'details'), {
    name: 'details', ok: false, error: failedCards.map((number) => `card ${number}: gh: batch offline`).join('; '),
  });
  assert.deepEqual(document.board.cards.filter((entry) => entry.unread !== undefined).map((entry) => entry.card), failedCards);
});

// new behaviour: card #326, review repair R2. Oracle: card AC4 and the job base's attribution, where a batch whose
// request cannot be built is that batch's failure. A malformed board reply gives card 11 its number as text: the cards of
// 11's batch are unread, the next batch is still read, and the collection finishes.
test('a card number that cannot build its detail request fails only its own batch', async () => {
  const first = Array.from({ length: DETAIL_BATCH_SIZE }, (_, index) => index + 1);
  const second = [DETAIL_BATCH_SIZE + 1, DETAIL_BATCH_SIZE + 2];
  const { exec } = boardReadExec({
    board: [leanBoardPage([...first, ...second].map((number) => card(number === 11 ? '11' : number, `Card ${number}`, 'Ready')))],
    other: (/** @type {string[]} */ args) => {
      const query = args.find((arg) => arg.startsWith('query=')) ?? '';
      const asked = [...query.matchAll(/\bi(\d+): issue\(number:/g)].map(([, number]) => Number(number));
      return { data: { repository: Object.fromEntries(asked.map((number) => [`i${number}`, detail(number, '', [])])) } };
    },
  });

  let document;
  await assert.doesNotReject(async () => {
    document = await collect({
      root: ROOT, executor: exec, run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
    });
  });

  const details = document.sources.find((source) => source.name === 'details');
  assert.equal(details?.ok, false, JSON.stringify(details));
  assert.deepEqual(details.error.split('; ').map((entry) => /^card (\S+): ./.exec(entry)?.[1]), first.map(String));
  assert.deepEqual(document.board.cards.filter((entry) => entry.unread !== undefined).map((entry) => String(entry.card)), first.map(String));
  assert.deepEqual(document.board.cards.filter((entry) => entry.unread === undefined).map((entry) => entry.card), second);
});

// new behaviour: card #326, review repair R3. Oracle: retryTransient's admission rule, that a retry starts only if its
// wait plus a repeat of the failed attempt's own length still ends within the 90 s budget. The listing fails with HTTP 503
// 100 ms after it started while the open issue walk settles 50 s in: 50 s, the 1 s wait and 100 ms end well inside the
// budget, so the listing is asked once more and the board is read whole. Time spent waiting on the sibling is not the
// listing's attempt. The clock is Date's, which the read's retry budget keeps time by.
test('an opening read that failed quickly keeps its own retry room while a sibling read is still running', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  /** @type {number[]} */
  const pauses = [];
  const unavailable = Object.assign(new Error('Command failed: gh api graphql --paginate --slurp -f query=...\ngh: HTTP 503\n'), { status: 1, stderr: 'gh: HTTP 503\n' });
  const replies = { board: [leanBoardPage([card(10, 'A ready card', 'Ready')])], other: { data: { repository: { i10: detail(10, '', []) } } } };
  const answers = boardReadExec(replies);
  const { exec, calls } = boardReadExec(replies);
  const reads = heldStart(answers.exec, (args) => ['board', 'issues'].includes(boardRequestKind(args)));
  const heldRead = (/** @type {string} */ kind) => {
    const entry = reads.held.find(({ request }) => boardRequestKind(request) === kind);
    assert.ok(entry, `the ${kind} read is in flight`);
    return entry;
  };

  const collecting = collect({
    root: ROOT, executor: exec, start: reads.start, pause: (ms) => pauses.push(ms), run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });
  await turn();
  t.mock.timers.setTime(100);
  heldRead('board').release(unavailable);
  await turn();
  t.mock.timers.setTime(50_000);
  heldRead('issues').release();
  const document = await collecting;

  assert.deepEqual({
    pauses,
    retries: calls.filter((args) => boardRequestKind(args) === 'board').length,
    board: document.sources.find((source) => source.name === 'board'),
  }, { pauses: [1000], retries: 1, board: { name: 'board', ok: true } });
});

// A board read that is whole keeps the board's own order, and a recovered read has none to keep: a card GitHub's
// listing left out is read back after the listed ones. The board still moves and places cards.
test('a board read that recovered omitted cards carries no order and says why', async () => {
  const omitted = { id: 'PVTI_12', content: { __typename: 'Issue', number: 12, title: 'An omitted card' }, status: 'Ready', routing: 'Platform' };
  const recovered = await read({
    page: leanBoardPage([card(10, 'A listed card', 'Ready')]),
    details: { i10: detail(10, '', []), i12: detail(12, '', []) },
    jobs: {},
    issues: [issuesPage([walkedIssue(10, [membership('PVTI_10')]), walkedIssue(12, [membership('PVTI_12')])])],
    items: [hydratedItem(omitted)],
  });

  assert.deepEqual(unversioned(recovered.document.board), {
    moves: true,
    places: true,
    releases: true,
    pullsFrom: BOARD_SLUG,
    cards: [
      { card: 10, title: 'A listed card', column: 'Ready', blockers: [], claim: null, waitsOn: null, outcome: null, showFirst: false, worktree: null },
      { card: 12, title: 'An omitted card', column: 'Ready', blockers: [], claim: null, waitsOn: null, outcome: null, showFirst: false, worktree: null },
    ],
    orderUnread: 'GitHub\'s project listing left out 1 card(s) that are on the board, read from their issues instead: #12 (PVTI_12). They are already on the board, so do not add them again.',
  });
});

test('a board whose worktrees could not be read explains why its waits are unreadable', async () => {
  const { exec } = boardReadExec({ board: [leanBoardPage([card(8, 'A ready card', 'Ready')])], other: { data: { repository: { i8: detail(8, '', []) } } } });
  const run = (args) => {
    if (args[0] === 'worktree') throw new Error('fatal: not a git repository');
    return scriptedGit({})(args);
  };
  const document = await collect({
    root: ROOT, executor: exec, run, hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
  });

  assert.deepEqual(failedSources(document).map((source) => source.name), ['worktrees']);
  assert.deepEqual(unversioned(document.board), {
    moves: true,
    places: true,
    releases: true,
    pullsFrom: BOARD_SLUG,
    cards: [{ card: 8, title: 'A ready card', column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: null, outcome: null, showFirst: false }],
    waitsOnUnread: ['worktrees'],
  });
});

// The queue reader's walk of a repository with no open pull request, as the private fakes below answer it.
const NO_PULLS = JSON.stringify([pullsPage([])]);

// One open pull request as the queue reader's walk answers it: ready, and from the repository itself, unless `over` says.
const openPull = (number, branch, over = {}) => ({ number, isDraft: false, headRefName: branch, isCrossRepository: false, ...over });

// The walk's pages in order, each but the last saying another follows.
const pullWalk = (...pages) => pages.map(([nodes, totalCount], at) => pullsPage(nodes, {
  totalCount, pageInfo: at + 1 < pages.length ? { hasNextPage: true, endCursor: `p${at + 1}` } : { hasNextPage: false, endCursor: null },
}));

// Each board card with its pull requests, a card holding none carrying no field.
const cardPulls = (board) => board.cards.map(({ card: number, pulls }) => (pulls === undefined ? { card: number } : { card: number, pulls }));

// new behaviour: card #414, claim 2.1. Oracle: the card's criterion, a link whenever an open or draft pull request
// exists, and the plan's `pulls: [{ number, draft }]`, lowest number first, for the card's own `job/<card>` branch.
test('a board card carries each open pull request of its job branch, and none from a fork or another branch', async () => {
  const page = leanBoardPage([10, 11, 12, 13].map((number) => card(number, `Card ${number}`, number === 13 ? 'Ready' : 'In progress')));
  const details = Object.fromEntries([10, 11, 12, 13].map((number) => [`i${number}`, detail(number, '', [])]));
  // Card 10 holds two, listed highest first; card 11's branch name is used by a fork, and two other branches carry it
  // inside theirs; card 13 has none.
  const pulls = pullWalk([[
    openPull(31, 'job/10', { isDraft: true }),
    openPull(12, 'job/10'),
    openPull(40, 'job/11', { isCrossRepository: true }),
    openPull(41, 'job/11-followup'),
    openPull(42, 'feature/job/11'),
    openPull(50, 'job/12', { isDraft: true }),
    openPull(51, 'main'),
  ], 7]);

  const { document, calls } = await read({ page, details, jobs: {}, pulls });

  assert.deepEqual(cardPulls(document.board), [
    { card: 10, pulls: [{ number: 12, draft: false }, { number: 31, draft: true }] },
    { card: 11 },
    { card: 12, pulls: [{ number: 50, draft: true }] },
    { card: 13 },
  ]);
  assert.equal(document.board.pullsFrom, BOARD_SLUG);
  assert.equal(document.board.pullsUnread, undefined);
  const walks = calls.filter((args) => boardRequestKind(args) === 'pulls');
  assert.equal(walks.length, 1, 'one walk for the repository, none per card or branch');
  assert.deepEqual(walks[0].slice(0, 4), ['api', 'graphql', '--paginate', '--slurp']);
  assert.deepEqual(readSources(walks).repositories, [BOARD_SLUG]);
  const query = /** @type {string} */ (walks[0].find((arg) => arg.startsWith('query=')));
  assert.match(query, /states:\s*\[?\s*OPEN\b/);
  assert.doesNotMatch(query, /\burl\b/, 'no address is asked for');

  // An enrolled project: its own board, and the walk and `pullsFrom` name the repository the Home lists.
  const enrolled = boardReadExec({
    board: [enrolledPage([leanNode({ id: 'PVTI_27', status: 'In progress', routing: 'Platform',
      content: { __typename: 'Issue', number: 27, title: 'An enrolled card', repository: { nameWithOwner: ENROLLED_REPOSITORY } } })])],
    other: { data: { repository: { i27: detail(27, '', []) } } },
    pulls: pullWalk([[openPull(9, 'job/27', { isDraft: true })], 1]),
  });
  const home = await collect({
    root: ROOT, executor: enrolled.exec, run: scriptedGit({}), hostname: HOST, login: 'owner', fileTime: notFound, ...folder({}),
    board: { owner: ENROLLED_OWNER, ownerType: 'organization', project: ENROLLED_PROJECT, repository: 'enrolled' },
    repositoryName: ENROLLED_REPOSITORY,
  });

  assert.deepEqual(cardPulls(home.board), [{ card: 27, pulls: [{ number: 9, draft: true }] }]);
  assert.equal(home.board.pullsFrom, ENROLLED_REPOSITORY);
  assert.deepEqual(readSources(enrolled.calls.filter((args) => boardRequestKind(args) === 'pulls')).repositories, [ENROLLED_REPOSITORY]);
});

// new behaviour: card #414, claim 2.2. Oracle: the card's criterion, the specific holding machine named and never a
// generic one, so only another machine, under a name that is a host name, gives the field.
test('a merge or question another machine holds carries that machine\'s name, and one held here or by no known machine carries none', async () => {
  const claimBy = (machine) => `Claim: ${machine}, Claude Code, 2026-11-02T09:00Z`;
  const held = (number, machine) => `Needs owner: Which colour? Job: job/${number} on ${machine}.`;
  // Each card as [number, column, comments, the machine it must name].
  const rows = /** @type {[number, string, string[], string | undefined][]} */ ([
    [40, 'Awaiting push', [claimBy('machine-b')], 'machine-b'],
    [41, 'Awaiting push', [claimBy('machine-a')], undefined],
    [42, 'Awaiting push', [claimBy('machine-b'), claimBy('machine-a')], undefined],
    [43, 'Awaiting push', [claimBy('machine-a'), claimBy('build-01.example.com')], 'build-01.example.com'],
    [44, 'Awaiting push', [], undefined],
    [45, 'Awaiting push', [claimBy('machine b')], undefined],
    [46, 'Awaiting push', [claimBy('<b>machine-b</b>')], undefined],
    [50, 'Backlog', [held(50, 'machine-b')], 'machine-b'],
    [51, 'Backlog', [claimBy('machine-b'), held(51, 'machine-a')], undefined],
    [52, 'Backlog', ['Needs owner: Which colour?'], undefined],
    [53, 'Backlog', [claimBy('machine-b'), 'Needs owner: Which colour?'], undefined],
    [54, 'Backlog', [held(54, 'machine b')], undefined],
  ]);
  const page = leanBoardPage(rows.map(([number, column]) => card(number, `Card ${number}`, column)));
  const details = Object.fromEntries(rows.map(([number, , comments]) => [`i${number}`, detail(number, '', comments)]));

  const { document } = await read({ page, details, jobs: {} });

  assert.deepEqual(document.items.map((item) => [item.card, Object.hasOwn(item, 'elsewhere') ? item.elsewhere : 'none']),
    rows.map(([number, , , machine]) => [number, machine ?? 'none']));
  assert.equal(document.items.find((item) => item.card === 50).heldOn, 'machine-b');
  assert.equal(document.items.find((item) => item.card === 51).heldOn, 'machine-a');
});

// new behaviour: card #414, claim 2.3. Oracle: the plan's three fixed texts, the first that applies, the links of the
// well-formed entries kept beside them, and the list never a source, so every count stays readable.
test('an unread pull request list is named on the board and leaves every count readable, and a list of several pages is read to its end', async () => {
  const page = leanBoardPage([card(10, 'Card 10', 'In progress'), card(11, 'Card 11', 'Ready')]);
  const details = { i10: detail(10, '', []), i11: detail(11, '', []) };
  const listed = async (pulls) => {
    const { document } = await read({ page, details, jobs: {}, pulls });
    return {
      pullsFrom: document.board.pullsFrom,
      pullsUnread: document.board.pullsUnread,
      cards: cardPulls(document.board),
      failed: failedSources(document),
      unreadCards: document.board.cards.filter((entry) => entry.unread !== undefined),
    };
  };
  const expected = (pullsUnread, ...numbers) => ({
    pullsFrom: BOARD_SLUG,
    pullsUnread,
    cards: [numbers.length === 0 ? { card: 10 } : { card: 10, pulls: numbers.map((number) => ({ number, draft: false })) }, { card: 11 }],
    failed: [],
    unreadCards: [],
  });
  const failed = 'the read failed';
  const malformed = 'GitHub reported an error, or a page or entry could not be read';
  const changed = 'GitHub\'s list changed or ended early while it was read';
  const one = openPull(12, 'job/10');
  const two = openPull(31, 'job/10');
  const more = { hasNextPage: true, endCursor: 'p9' };

  // Two pull requests of one branch on either side of a page boundary are both on the card.
  assert.deepEqual(await listed(pullWalk([[one], 2], [[two], 2])), expected(undefined, 12, 31), 'two pages');

  for (const [why, pulls, cause, ...numbers] of /** @type {[string, unknown, string, ...number[]][]} */ ([
    ['the command fails', () => { throw new Error('gh: HTTP 502'); }, failed],
    ['the reply is not JSON', 'gh said no', failed],
    ['the reply is no list of pages', pullsPage([one]), failed],
    ['an empty list of pages', [], failed],
    ['the last page says more follow', [pullsPage([one], { pageInfo: more })], changed, 12],
    ['the total differs from the entries read', [pullsPage([one], { totalCount: 5 })], changed, 12],
    ['the total differs between pages', pullWalk([[one], 3], [[two], 2]), changed, 12, 31],
    ['a number repeats', [pullsPage([one, one])], changed, 12],
    ['the total changes and a number repeats across pages', pullWalk([[one], 2], [[one], 3]), changed, 12],
    ['a page with errors', [{ ...pullsPage([one]), errors: [{ message: 'timeout' }] }], malformed, 12],
    ['a page without that shape', [...pullWalk([[one], 1], [[], 1]).slice(0, 1), { data: { repository: null } }], malformed, 12],
    ['a null entry', [pullsPage([null, one])], malformed, 12],
    ['an entry whose number is text', [pullsPage([one, openPull('31', 'job/10')])], malformed, 12],
    ['an entry that does not name its branch', [pullsPage([one, openPull(31, 'job/10', { headRefName: undefined })])], malformed, 12],
    ['an entry that does not say whether it is a draft', [pullsPage([one, openPull(31, 'job/10', { isDraft: undefined })])], malformed, 12],
    ['an entry that does not say whether it is a fork\'s', [pullsPage([one, openPull(31, 'job/10', { isCrossRepository: undefined })])], malformed, 12],
    ['an error and a list that ends early', [{ ...pullsPage([one], { pageInfo: more }), errors: [{ message: 'timeout' }] }], malformed, 12],
  ])) assert.deepEqual(await listed(pulls), expected(cause, ...numbers), why);
});

// A GitHub board card carries whether the tracker holds the show-me-first marker on it, read with the board and so
// present on a card whose details were not read; labels that are not text give the cause, never an absent marker.
test('ANTI-REGRESSION: each GitHub board card carries its show-me-first marker as the tracker holds it, and a card whose labels are not text as unread, never off', async () => {
  const page = leanBoardPage([
    card(10, 'A card marked in lower case', 'Ready', ['bug', 'show-me-first']),
    card(11, 'A card marked in another case with spaces', 'In progress', [' Show-Me-First ']),
    card(12, 'A card with other labels only', 'Ready', ['bug']),
    card(13, 'A card with no labels', 'Ready'),
    card(14, 'A card whose labels are not text', 'Ready', [7]),
    card(15, 'A marked card whose comments were not all read', 'In progress', ['show-me-first']),
  ]);
  const other = (args) => {
    if (args.includes('before=c15')) throw new Error('older page offline');
    return {
      data: {
        repository: {
          ...Object.fromEntries([10, 11, 12, 13, 14].map((number) => [`i${number}`, detail(number, '', [])])),
          i15: { number: 15, body: '', parent: null, comments: { totalCount: 2, pageInfo: { hasPreviousPage: true, startCursor: 'c15' }, nodes: [commentNode('A later comment')] } },
        },
      },
    };
  };

  const { document } = await read({ page, other, jobs: {} });

  assert.deepEqual(document.board.cards.map((entry) => [entry.card, entry.showFirst]), [
    [10, true],
    [11, true],
    [12, false],
    [13, false],
    [14, { unread: 'unreadable labels on card 14' }],
    [15, true],
  ]);
  assert.equal(document.board.cards.find((entry) => entry.card === 15).unread, 'older page offline');
});

// A card's version binds a board move to the card as the panel drew it: what the owner approves and where it lands.
test('a card version is fixed by its number, title, column, place and body and by nothing else the board shows', async () => {
  // Card `number` as a board read draws it: listed after card 9, which is in `before`, with its own title, column, open
  // blockers and body and comments, read beside the job heads `jobs`.
  /** @param {{ number?: number, title?: string, column?: string, before?: string, blockers?: { number: number, state: string }[], body?: string, comments?: string[], jobs?: Record<string, string> }} [options] */
  const drawn = async ({
    number = 11, title = 'A versioned card', column = 'Ready', before = 'In progress', blockers = [], body = 'Scope of the card.', comments = [], jobs = {},
  } = {}) => {
    const page = leanBoardPage([
      card(9, 'A card listed first', before),
      leanNode({ id: `PVTI_${number}`, content: { __typename: 'Issue', number, title, blockers }, status: column, routing: 'Platform' }),
    ]);
    const { document } = await read({ page, details: { i9: detail(9, '', []), [`i${number}`]: detail(number, body, comments) }, jobs });
    return document.board.cards.find((entry) => entry.card === number);
  };
  const base = await drawn();
  assert.match(String(base.version), /^[0-9a-f]{64}$/);
  assert.equal((await drawn()).version, base.version, 'the same card read again keeps its version');

  const changed = {
    number: await drawn({ number: 12 }),
    title: await drawn({ title: 'A renamed card' }),
    column: await drawn({ column: 'Backlog' }),
    place: await drawn({ before: 'Ready' }),
    body: await drawn({ body: 'Another scope.' }),
  };
  assert.deepEqual([base, changed.column, changed.place].map((entry) => [entry.column, entry.order]), [['Ready', 1], ['Backlog', 1], ['Ready', 2]]);
  assert.deepEqual(Object.entries(changed).filter(([, entry]) => entry.version === base.version).map(([name]) => name), []);

  const kept = {
    claim: await drawn({ comments: ['Claim: machine-a, Claude Code, 2026-11-01T09:00Z'] }),
    waitsOn: await drawn({ comments: ['Needs owner: Which colour?'] }),
    worktree: await drawn({ jobs: { 11: 'a'.repeat(40) } }),
    blockers: await drawn({ blockers: [{ number: 3, state: 'OPEN' }] }),
  };
  assert.deepEqual([kept.claim.claim, kept.waitsOn.waitsOn, kept.worktree.worktree, kept.blockers.blockers],
    [{ machine: 'machine-a', runtime: 'Claude Code' }, 'question', worktreeOf(11), [3]]);
  assert.deepEqual(Object.entries(kept).filter(([, entry]) => entry.version !== base.version).map(([name]) => name), []);
});

// What the panel and `act` read in one repository: a board of cards with their bodies and comments, the job heads and
// dirty worktrees, saved files, and `login`: the text the login read prints, or a function
// that prints or throws instead.
const H7 = '7'.repeat(40);
const H8 = '8'.repeat(40);
const H9 = '9'.repeat(40);
const H9B = 'b'.repeat(40);
const commentUrl = (number, id) => `https://github.com/${BOARD_OWNER}/${BOARD_REPOSITORY}/issues/${number}#issuecomment-${id}`;
const comment = (number, id, body, login = 'owner') => ({
  author: { login }, body, createdAt: new Date(Date.parse('2026-11-08T18:00:00Z') + id * 1000).toISOString(), url: commentUrl(number, id),
});
const writeUp = (decision, evidence, proof = CLEAR_PROOF) => `## Evidence\n\n${evidence}\n\n<details>\n\n<summary>Decision card</summary>\n\n${decision}\n\n</details>\n${proof}`;
const SCOPED = ['## Why', '', 'The panel needs it.', '', '## What to build', '', 'A Keep control.', '', '## Acceptance criteria', '', '- [ ] Keep files it.', ''].join('\n');

/**
 * @typedef {ReturnType<typeof comment> & { lastEditedAt?: string, editor?: { login: string } | null }} ModelComment
 * @typedef {{ title: string, status: string | null, body: string, comments: ModelComment[], closed?: boolean, unlisted?: boolean,
 *   offBoard?: boolean, labels?: string[], history?: string[], lastEditedAt?: string | null }} ModelCard
 * @typedef {{ login: string | null | (() => string), heads: Record<number, string>, dirty: number[], files: Record<string, string>,
 *   cards: Record<number, ModelCard>, order?: number[], filed?: Record<string, unknown[]>, issues?: unknown, items?: unknown,
 *   positionReply?: unknown, removedColumn?: string, settingText?: string, settingOid?: string, duringAct?: (args: string[]) => void,
 *   foreignLaterPage?: boolean, boardFails?: string }} Model
 * @typedef {(model: Model) => void} Edit
 * @typedef {[string, { card: number | string, action: string, reply?: string, item?: number }, (Edit | null)?, (Edit | null)?, (string | null)?]} ActRow
 */

/** @returns {Model} */
function actModel() {
  return {
    login: 'owner',
    heads: { 7: H7, 8: H8, 9: H9 },
    dirty: [],
    files: {
      [join(reviewFolder(7, H7), 'body.md')]: writeUp('Card 7 ships the panel.', 'Before and after.'),
      [join(reviewFolder(7, H7), 'screenshot-1.png')]: '',
      [join(reviewFolder(8, H8), 'body.md')]: writeUp('Card 8 reads once.', 'No visual change.'),
      [join(reviewFolder(9, H9), 'body.md')]: writeUp('Card 9 waits.', 'Before and after.'),
      [join(reviewFolder(9, H9), 'screenshot-1.png')]: '',
      [join(reviewFolder(9, H9B), 'body.md')]: writeUp('Card 9 waits.', 'Before and after.'),
      [join(reviewFolder(9, H9B), 'screenshot-1.png')]: '',
    },
    cards: {
      7: { title: 'A built merge', status: 'Awaiting push', body: `Scope of card 7.\n${waitingLine(7, H7, ['body.md', 'screenshot-1.png'])}`,
        comments: [comment(7, 3007, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z')] },
      8: { title: 'A merge with no visual change', status: 'Awaiting push', body: `Scope of card 8.\n${waitingLine(8, H8, ['body.md'])}`,
        comments: [comment(8, 3008, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z')] },
      9: { title: 'A merge whose card names another version', status: 'Awaiting push', body: `Scope of card 9.\n${waitingLine(9, '6'.repeat(40), ['body.md', 'screenshot-1.png'])}`,
        comments: [comment(9, 3009, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z')] },
      // An earlier Park left an answered return before the latest question.
      21: { title: 'A question after a return', status: 'Backlog', body: 'Scope of card 21.', comments: [
        comment(21, 3021, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z'),
        comment(21, 3022, 'Returned: Pick one. Job: job/21 on machine-a.'),
        comment(21, 3023, 'Needs owner: Which colour? Job: job/21 on machine-a.\nBlue or green.'),
      ] },
      22: { title: 'A question with no machine', status: 'Backlog', body: 'Scope of card 22.',
        comments: [comment(22, 3122, 'Needs owner: Which tracker should this use?')] },
      // An ordinary local job's hold names its job and machine.
      23: { title: 'A local job\'s question', status: 'Backlog', body: 'Scope of card 23.', comments: [
        comment(23, 3231, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z'),
        comment(23, 3232, 'Needs owner: Which size? Job: job/23 on machine-a.'),
      ] },
      41: { title: 'Work in progress', status: 'In progress', body: 'Scope of card 41.', comments: [] },
      54: { title: 'Proposed: A scoped suggestion', status: 'Backlog', body: SCOPED, comments: [] },
      55: { title: 'Proposed: An unscoped suggestion', status: 'Backlog', body: '## Why\n\nThe panel needs it.', comments: [] },
    },
  };
}

const commentId = (url) => Number(/** @type {RegExpExecArray} */ (/#issuecomment-(\d+)$/.exec(url))[1]);

// The executor `collect`, `act` and `undo` read and write the model through: the board read, every other read they
// make, and each write, which changes the model as GitHub would and is recorded in order as its arguments, a body file's
// path written `<file>`, and the text it carries, read at call time. An `issue` call is matched without its `--repo`
// pair and recorded with it, so what the call names is the test's to assert. The card read names `owner` as the
// signed-in account, a comment a write posts is by `owner`, and the item lookup finds no board item for a card marked
// `offBoard`. The issues listing a filing reads answers `model.filed`'s issues for the repository it names; an issue
// create is numbered from 900, joins that list and is recorded with its body file's text, and one in the board
// repository becomes a card off the board that the board read does not list; the add-item and field-value mutations a
// placement makes are recorded as `{ board: { card, added } }` and `{ board: { card, field, value } }`. The card detail
// read names each comment's own author. After recording any write it calls `model.duringAct` with the write's arguments, where the model has one,
// so a row can edit the card while an action writes. A `show-me-first` label edit adds the label to the card's labels or
// removes it whatever its case, as `gh` matches a label name. Its Status field offers every configured column but the model's
// `removedColumn`, where it names one. A card read answers 100 comments at most, as GitHub does; the whole card read
// pages on from the cursor `c<n>`, n the comments before the page; a model's `foreignLaterPage` answers those later pages
// for another repository. The board lists the open cards in `model.order` where the model has one, else by number, and
// `model.issues` and `model.items`, where given, are the issue walk and item hydration a recovering read makes. A
// position write, as GitHub's `updateProjectV2ItemPosition` takes it, sends `afterId` exactly when it names an after
// item; it is recorded as `{ position: { item, after } }`, `after` null for first, and moves the card in `model.order`
// after that item or first, unless the model's `positionReply` answers it instead and nothing moves.
const BOARD_SLUG = `${BOARD_OWNER}/${BOARD_REPOSITORY}`;
// The option id the fake Status fields give the column `name`.
const optionId = (name) => `opt-${name.toLowerCase().replaceAll(' ', '-')}`;

/** @param {Model} model */
function actExec(model) {
  const writes = [];
  const bodyFiles = [];
  const options = STATUS_OPTIONS.filter((name) => name !== model.removedColumn).map((name) => ({ id: optionId(name), name }));
  const routes = ROUTING_OPTIONS.map((name) => ({ id: `route-${name.toLowerCase()}`, name }));
  const cardOf = (number) => {
    const entry = model.cards[number];
    assert.ok(entry, `unexpected card ${number}`);
    return entry;
  };
  const fileText = (path) => {
    bodyFiles.push(path);
    return readFileSync(path, 'utf8');
  };
  const respond = (args) => {
    const call = args.join(' ');
    const repoAt = args.indexOf('--repo');
    const bare = args[0] === 'issue' && repoAt > 0 ? args.filter((_, at) => at !== repoAt && at !== repoAt + 1) : args;
    const bareCall = bare.join(' ');
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (call === 'api user --jq .login') return typeof model.login === 'function' ? model.login() : `${model.login}\n`;
    if (call === `repo view ${BOARD_SLUG} --json id,nameWithOwner`) return { id: 'R_act', nameWithOwner: BOARD_SLUG };
    if (query.includes('CardDetails')) {
      const asked = [...query.matchAll(/\bi(\d+): issue\(number:/g)].map(([, number]) => Number(number));
      return { data: { repository: Object.fromEntries(asked.map((number) => {
        const { body, comments } = cardOf(number);
        const read = detail(number, body, comments.map((each) => each.body));
        read.comments.nodes.forEach((node, index) => { node.author = { login: comments[index].author.login }; });
        return [`i${number}`, read];
      })) } };
    }
    // The whole card read, which Undo and the state line writer make: 100 comments to a page, from the comment the
    // cursor `c<n>` names.
    if (query.includes('comments(first: 100, after: $after)')) {
      const entry = cardOf(Number(args.find((arg) => arg.startsWith('number=')).slice('number='.length)));
      const start = Number(args.find((arg) => arg.startsWith('after='))?.slice('after=c'.length) ?? 0);
      const nodes = entry.comments.slice(start, start + 100).map((node) => ({ lastEditedAt: null, ...node }));
      return { data: { repository: { id: model.foreignLaterPage && start > 0 ? 'R_other' : 'R_act', issue: {
        state: entry.closed ? 'CLOSED' : 'OPEN', title: entry.title, body: entry.body,
        comments: { pageInfo: { hasNextPage: start + nodes.length < entry.comments.length, endCursor: `c${start + nodes.length}` }, nodes },
      } } } };
    }
    if (query.includes('comments(first: 100)')) {
      const entry = cardOf(Number(args.find((arg) => arg.startsWith('number=')).slice('number='.length)));
      return { data: { viewer: { login: 'owner' }, repository: { id: 'R_act', issue: {
        state: entry.closed ? 'CLOSED' : 'OPEN', title: entry.title, body: entry.body, lastEditedAt: entry.lastEditedAt ?? null,
        comments: { pageInfo: { hasNextPage: entry.comments.length > 100 }, nodes: entry.comments.slice(0, 100).map((node) => ({ lastEditedAt: null, ...node })) },
      } } } };
    }
    // A card's two newest revisions after a body edit: the edit's text and the body it replaced.
    if (query.includes('userContentEdits(first: 2)')) {
      const entry = cardOf(Number(args.find((arg) => arg.startsWith('number=')).slice('number='.length)));
      assert.ok(entry.history, `unexpected edit history read: ${call}`);
      return { data: { repository: { id: 'R_act', issue: { userContentEdits: { nodes: entry.history.map((diff) => ({ diff })) } } } } };
    }
    if (query.includes('field(name:"Status")')) {
      return { data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_act', field: { id: 'PVTSSF_status', options } } } } };
    }
    if (query.includes('projectItems(first:20)')) {
      const number = Number(/** @type {RegExpExecArray} */ (/issue\(number:(\d+)\)/.exec(query))[1]);
      const entry = cardOf(number);
      return issueItemReply(entry.offBoard ? [] : [{ ...membership(`PVTI_${number}`), value: { name: entry.status } }], { issueId: `I_${number}` });
    }
    const edit = new RegExp(`^api -X PATCH repos/${BOARD_SLUG}/issues/(\\d+) -f body=`).exec(call);
    if (edit && args.length === 6) {
      const entry = cardOf(Number(edit[1]));
      const text = args[5].slice('body='.length);
      entry.history = [text, entry.body];
      entry.body = text;
      entry.lastEditedAt = '2026-11-09T09:00:00Z';
      writes.push({ args: [...args.slice(0, 5), 'body=<text>'], text: entry.body });
      return { number: Number(edit[1]), body: entry.body };
    }
    if (bare[0] === 'issue' && bare[1] === 'comment' && bare[3] === '--body-file' && bare.length === 5) {
      const id = 5000 + writes.length;
      const text = fileText(bare[4]);
      cardOf(Number(bare[2])).comments.push(comment(Number(bare[2]), id, text));
      writes.push({ args: [...args.slice(0, -1), '<file>'], text });
      return `${commentUrl(Number(bare[2]), id)}\n`;
    }
    if (bare[0] === 'issue' && bare[1] === 'edit' && bare[3] === '--title' && bare.length === 5) {
      cardOf(Number(bare[2])).title = bare[4];
      writes.push({ args });
      return {};
    }
    if (bare.length === 5 && bare[0] === 'issue' && bare[1] === 'edit' && ['--add-label', '--remove-label'].includes(bare[3]) && bare[4] === 'show-me-first') {
      const entry = cardOf(Number(bare[2]));
      const labels = entry.labels ?? [];
      entry.labels = bare[3] === '--add-label' ? [...labels, bare[4]] : labels.filter((name) => name.toLowerCase() !== bare[4]);
      writes.push({ args });
      return '';
    }
    if (bare.length === 5 && bareCall === `issue close ${bare[2]} --reason not planned`) {
      cardOf(Number(bare[2])).closed = true;
      writes.push({ args });
      return '';
    }
    const move = /^project item-edit --id PVTI_(\d+) --project-id PVT_act --field-id PVTSSF_status --single-select-option-id (\S+)$/.exec(call);
    if (move) {
      const option = options.find(({ id }) => id === move[2]);
      assert.ok(option, `unexpected option ${move[2]}`);
      cardOf(Number(move[1])).status = option.name;
      writes.push({ args });
      return '';
    }
    if (bare.length === 3 && bareCall === `issue reopen ${bare[2]}`) {
      cardOf(Number(bare[2])).closed = false;
      writes.push({ args });
      return '';
    }
    const removal = new RegExp(`^api -X DELETE repos/${BOARD_SLUG}/issues/comments/(\\d+)$`).exec(call);
    if (removal) {
      const holder = Object.values(model.cards).find((entry) => entry.comments.some(({ url }) => commentId(url) === Number(removal[1])));
      assert.ok(holder, `unexpected comment ${removal[1]}`);
      holder.comments.splice(holder.comments.findIndex(({ url }) => commentId(url) === Number(removal[1])), 1);
      writes.push({ args });
      return '';
    }
    const cleared = /^project item-edit --id PVTI_(\d+) --project-id PVT_act --field-id PVTSSF_status --clear$/.exec(call);
    if (cleared) {
      cardOf(Number(cleared[1])).status = null;
      writes.push({ args });
      return '';
    }
    if (args[0] === 'api' && args[1] === 'graphql' && query.includes('updateProjectV2ItemPosition')) {
      const field = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
      const [item, after] = [field('item'), field('after') ?? null];
      assert.equal(field('project'), 'PVT_act', `unexpected project: ${call}`);
      assert.equal(query.includes('afterId: $after'), after !== null, `afterId travels exactly when an after item is sent: ${call}`);
      const { order } = model;
      assert.ok(order, 'a position write needs the model\'s order');
      const itemOf = (id) => {
        const number = Number(/^PVTI_(\d+)$/.exec(id)?.[1]);
        assert.ok(order.includes(number), `unexpected item ${id}`);
        return number;
      };
      const [moved, anchor] = [itemOf(item), after === null ? null : itemOf(after)];
      writes.push({ position: { item, after } });
      if (model.positionReply !== undefined) return model.positionReply;
      order.splice(order.indexOf(moved), 1);
      order.splice(anchor === null ? 0 : order.indexOf(anchor) + 1, 0, moved);
      return { data: { updateProjectV2ItemPosition: { clientMutationId: null } } };
    }
    const listed = /^api repos\/([^/]+\/[^/?]+)\/issues\?creator=owner&state=all&since=[^&]+&per_page=100 --paginate --slurp$/.exec(call);
    if (listed) return JSON.stringify([model.filed?.[listed[1]] ?? []]);
    if (args.length === 10 && call.startsWith('issue create --repo ') && args[4] === '--title' && args[6] === '--body-file' && ['--label', '--type'].includes(args[8])) {
      const number = 900 + writes.filter((write) => write.args?.[1] === 'create').length;
      const text = fileText(args[7]);
      const issue = { number, title: args[5], body: text, state: 'open', html_url: `https://github.com/${args[3]}/issues/${number}` };
      ((model.filed ??= {})[args[3]] ??= []).push(issue);
      if (args[3] === BOARD_SLUG) model.cards[number] = { title: args[5], status: null, body: text, comments: [], offBoard: true, unlisted: true };
      writes.push({ args: [...args.slice(0, 7), '<file>', ...args.slice(8)], text });
      return `${issue.html_url}\n`;
    }
    const added = /addProjectV2ItemById\(input:\{projectId:"PVT_act", contentId:"I_(\d+)"\}/.exec(query);
    if (added) {
      cardOf(Number(added[1])).offBoard = false;
      writes.push({ board: { card: Number(added[1]), added: true } });
      return { data: { addProjectV2ItemById: { item: { id: `PVTI_${added[1]}` } } } };
    }
    const set = /updateProjectV2ItemFieldValue\(input:\{projectId:"PVT_act", itemId:"PVTI_(\d+)", fieldId:"(PVTSSF_status|PVTSSF_routing)", value:\{singleSelectOptionId:"([^"]+)"\}\}/.exec(query);
    if (set) {
      const [field, offered, key] = set[2] === 'PVTSSF_status' ? ['Status', options, 'status'] : [ROUTING_FIELD, routes, 'routing'];
      const option = offered.find(({ id }) => id === set[3]);
      assert.ok(option, `unexpected option ${set[3]}`);
      cardOf(Number(set[1]))[key] = option.name;
      writes.push({ board: { card: Number(set[1]), field, value: option.name } });
      return { data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: `PVTI_${set[1]}` } } } };
    }
    if (query.includes(`field(name:"${ROUTING_FIELD}")`)) {
      return { data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_act', field: { id: 'PVTSSF_routing', options: routes } } } } };
    }
    throw new Error(`unexpected gh ${call}`);
  };
  const other = (args) => {
    const recorded = writes.length;
    const reply = respond(args);
    if (writes.length > recorded) model.duringAct?.(args);
    return reply;
  };
  const board = () => {
    if (model.boardFails !== undefined) throw new Error(model.boardFails);
    return [leanBoardPage((model.order ?? Object.keys(model.cards).map(Number)).filter((number) => !cardOf(number).closed && !cardOf(number).unlisted)
      .map((number) => card(number, model.cards[number].title, model.cards[number].status, model.cards[number].labels)))];
  };
  const { exec, calls } = boardReadExec({ board, other, issues: model.issues, items: model.items });
  return { exec, calls, writes, bodyFiles };
}

// The readers `collect` and `act` share over the model, as the entry point passes them. Its git answers the three
// fetched-main settings reads from `model.settingText` and `model.settingOid` as `settingsGit` does, the settings verdict's
// as `withUnchangedSettings` does, and every other read from the jobs.
/** @param {Model} model */
const modelReaders = (model) => {
  const settings = settingsGit({ settingText: model.settingText, settingOid: model.settingOid });
  const jobs = withUnchangedSettings(scriptedGit(model.heads, model.dirty));
  const run = (args) => {
    try {
      return settings(args);
    } catch (error) {
      if (!(/** @type {Error} */ (error)).message.startsWith('unexpected settings git read')) throw error;
      return jobs(args);
    }
  };
  return { root: ROOT, run, hostname: HOST, fileTime: notFound, ...folder(model.files) };
};

// The model's queue as `collect` reads it for `login` on `host`, with the calls it made.
/**
 * @param {Model} model
 * @param {{ login?: string | null, host?: string }} [options]
 */
async function collectModel(model, { login = 'owner', host = HOST } = {}) {
  const { exec, calls } = actExec(model);
  return { document: await collect({ ...modelReaders(model), hostname: host, executor: exec, login }), calls };
}

const versionsOf = async (model, options) => new Map((await collectModel(model, options)).document.items.map((item) => [item.card, item.version]));

// `act` over the model: the writes it made, the body files it named, the lines it logged, and the line it refused with
// where it refused. The login it is given is what the model's login read prints, or null where that read cannot be
// used, as the entry point gives it.
async function acting(model, request) {
  const { exec, calls, writes, bodyFiles } = actExec(model);
  const logged = [];
  const login = typeof model.login === 'string' ? model.login : null;
  try {
    await act({ ...modelReaders(model), executor: exec, login, output: { log: (line) => logged.push(line), error: () => {} }, ...request });
    return { calls, writes, bodyFiles, logged };
  } catch (error) {
    return { calls, writes, bodyFiles, logged, refused: /** @type {Error} */ (error).message };
  }
}

// `undo` over the model as `acting` runs `act`, on a fresh executor: its calls, its writes, the lines it logged, and the
// line it refused with where it refused.
async function undoing(model, request) {
  const { exec, calls, writes } = actExec(model);
  const logged = [];
  const login = typeof model.login === 'string' ? model.login : null;
  try {
    await undo({ ...modelReaders(model), executor: exec, login, output: { log: (line) => logged.push(line), error: () => {} }, ...request });
    return { calls, writes, logged };
  } catch (error) {
    return { calls, writes, logged, refused: /** @type {Error} */ (error).message };
  }
}

// The undo record an action logged: the text after its prefix on the last logged line, or undefined where that line
// holds none.
const RECORD_PREFIX = 'owner-queue: undo record ';
const recordOf = (logged) => {
  const last = logged.at(-1) ?? '';
  return last.startsWith(RECORD_PREFIX) ? last.slice(RECORD_PREFIX.length) : undefined;
};

// The proof lines of a saved write-up, as the judge of finished work reads them, each holding nothing unless it is given.
const proofOf = ({
  failed = 'none', untested = 'none', undo = 'easy', notDone = 'Nothing', review = 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0',
}) => `${RECEIPT}\nFailed: ${failed}\nUntested: ${untested}\nUndo: ${undo}\n\n## Not done\n\n${notDone}\n\n## Review\n\n${review}\n`;

const SIGN_OFF_REVIEW = 'Review: tier=sign-off rounds=1 raised=0 fixed=0 dismissed=0 deferred=0';
const SIGN_OFF_ADD_ON_REVIEW = SIGN_OFF_REVIEW + ' greptile_rounds=0 greptile_raised=0 greptile_true=0';
const SIGN_OFF_FALLBACK = 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.';
const SIGN_OFF_FALLBACK_REVIEW = [SIGN_OFF_ADD_ON_REVIEW, SIGN_OFF_FALLBACK, 'Greptile review: skipped by owner'].join('\n');
const SIGN_OFF_DISABLED_REVIEW = [SIGN_OFF_REVIEW, SIGN_OFF_FALLBACK].join('\n');
const SIGN_OFF_ANTIGRAVITY_REVIEW = [SIGN_OFF_REVIEW, SIGN_OFF_FALLBACK.replace('completed=codex', 'completed=antigravity model=claude-opus-5-5-high')].join('\n');
const SETTING_APPROVED_REVIEW = [SIGN_OFF_REVIEW.replace('tier=sign-off', 'tier=code'),
  'Primary review fallback: completed=claude-code unavailable=codex cause=setting-approved evidence=Codex reported its usage limit on dispatch; fetched main pre-approves this stand-in.'].join('\n');
const AUTO_REVIEW_FALLBACK = { runtimes: ['claude', 'codex'], crossFamilyReview: true, autoReviewFallback: true };
const CLAUDE_REVIEW_FALLBACK = { runtime: 'antigravity', model: 'claude-opus-5-5-high' };
/** @param {boolean} greptile @param {typeof CLAUDE_REVIEW_FALLBACK} [claudeReviewFallback] */
const greptileSettings = (greptile, claudeReviewFallback = undefined) => JSON.stringify({
  version: 1, waitForOwner: 'when-needed', greptile, claudeReviewFallback,
  ...(claudeReviewFallback && { runtimes: ['claude', 'codex'], crossFamilyReview: true }),
});

// new behaviour: current fallback without an owner skip clears the queue's reviewer hold with Greptile off.
test('ANTI-REGRESSION: owner queue judges saved sign-off fallback against fetched settings and its job head', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-28T18:12:42.000Z') });
  /** @param {typeof CLAUDE_REVIEW_FALLBACK} [claudeReviewFallback] */
  const collectReview = async (greptile, head, review, prose = '', claudeReviewFallback = undefined) => {
    const model = actModel();
    model.settingText = greptileSettings(greptile, claudeReviewFallback);
    model.files[join(reviewFolder(8, H8), 'body.md')] = writeUp('Card 8 reads once.',
      `No visual change.\n\n${prose}Reviewed commit: ${head}`, proofOf({ review }));
    const { document, calls } = await collectModel(model);
    const item = shown(document.items).find((each) => each.card === 8 && each.category === 'merge');
    assert.ok(item);
    return { item, calls };
  };
  const signOff = 'outside a Herdr job also: sign-off';
  const current = await collectReview(true, H8, SIGN_OFF_FALLBACK_REVIEW);
  assert.equal(current.item.reason, signOff, 'current review with Greptile enabled');

  const control = await collectReview(true, H8, SIGN_OFF_ADD_ON_REVIEW);
  assert.equal(control.item.reason, signOff, 'ordinary settled sign-off control');
  const literal = await collectReview(true, H8, SIGN_OFF_FALLBACK_REVIEW, 'Review context: \uFFFD\n\n');
  assert.equal(literal.item.reason, signOff, 'valid UTF-8 containing a literal replacement character');
  assert.deepEqual(current.calls, control.calls);
  const cardEightOptionReads = control.calls.filter((args) => args.at(-1) === 'number=8');
  assert.equal(cardEightOptionReads.length, 1, 'ordinary control has exactly one card 8 options lookup');
  assert.deepEqual(literal.calls, control.calls);

  const check = `check; ${signOff}`;
  /** @type {[string, Awaited<ReturnType<typeof collectReview>>, string][]} */
  const rows = [
    ['owner-skip review with Greptile disabled', await collectReview(false, H8, SIGN_OFF_FALLBACK_REVIEW), check],
    ['stale review with Greptile enabled', await collectReview(true, H7, SIGN_OFF_FALLBACK_REVIEW), check],
    ['current fallback with Greptile disabled', await collectReview(false, H8, SIGN_OFF_DISABLED_REVIEW), signOff],
    ['stale fallback with Greptile disabled', await collectReview(false, H7, SIGN_OFF_DISABLED_REVIEW), check],
    ['current Antigravity fallback with its model set and Greptile disabled', await collectReview(false, H8, SIGN_OFF_ANTIGRAVITY_REVIEW, '', CLAUDE_REVIEW_FALLBACK), signOff],
    ['current Antigravity fallback with no model set and Greptile disabled', await collectReview(false, H8, SIGN_OFF_ANTIGRAVITY_REVIEW), check],
  ];
  assert.deepEqual(rows.map(([label, row]) => ({ label, reason: row.item.reason, calls: row.calls })),
    rows.map(([label, , reason]) => ({ label, reason, calls: control.calls })));
});

test('ANTI-REGRESSION: a held merge names each reason its saved write-up holds, and one the judge cannot read is a missing-proof item, never a clear one', async (t) => {
  // Each card is claimed here and ends in its waiting line, so only its saved write-up differs. The reasons are written
  // by hand in the order the owner reads them: check, screenshot, beyond-card, sign-off, hard-to-undo.
  const signOff = 'Review: tier=sign-off rounds=1 raised=0 fixed=0 dismissed=0 deferred=0';
  const writeUps = {
    11: proofOf({ failed: 'the lint step' }),
    12: proofOf({ undo: 'hard, the release cannot be recalled', notDone: '- the second panel', review: signOff }),
    13: proofOf({ failed: 'two tests', untested: 'npm run lint:docs', undo: 'hard', notDone: '- the second panel', review: signOff }),
    14: '',
    15: proofOf({ undo: 'maybe' }),
  };
  const heldModel = (settings = {}) => {
    const model = Object.assign(actModel(), settings);
    for (const [number, proof] of Object.entries(writeUps)) {
      const head = `held${number}`;
      model.heads[number] = head;
      model.files[join(reviewFolder(number, head), 'body.md')] = writeUp(`Card ${number} waits.`, 'No visual change.', proof);
      model.cards[number] = { title: `A merge ${number}`, status: 'Awaiting push', body: `Scope of card ${number}.\n${waitingLine(number, head, ['body.md'])}`,
        comments: [comment(number, 3000 + Number(number), 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z')] };
    }
    return model;
  };
  const mergesOf = (document) => shown(document.items).filter((item) => item.category === 'merge' && item.card >= 8);
  const held = (number, reason) => ({
    card: number, title: `A merge ${number}`, category: 'merge', decisionCard: `Card ${number} waits.`, visual: 'none', reason,
    lookAt: [], pairs: [], changed: `Card ${number} waits.`, rest: '',
    head: `held${number}`, identity: ids(number, `held${number}`, ['body.md']),
  });
  const proof8 = { lookAt: [], pairs: [], changed: 'Card 8 reads once.', rest: '', head: H8, identity: ids(8, H8, ['body.md']) };
  const everyCardWaits = 'every card waits for you: waitForOwner is always';
  const outsideHerdr = (holds) => `outside a Herdr job also: ${holds}`;

  // The wait level is read from fetched main's settings; at `always` every card waits, whatever its write-up holds.
  await t.test('at always every merge also waits on the level, after the reasons its write-up holds', async () => {
    const { document } = await collectModel(heldModel({ settingText: '{"version":1,"waitForOwner":"always"}' }));
    const items = mergesOf(document);
    const named = (number) => items.find((item) => item.card === number);
    assert.deepEqual(named(8), { card: 8, title: 'A merge with no visual change', category: 'merge', decisionCard: 'Card 8 reads once.', visual: 'none', reason: outsideHerdr(everyCardWaits), ...proof8 });
    assert.deepEqual(named(11), held(11, `check; ${outsideHerdr(everyCardWaits)}`));
    assert.deepEqual(named(13), held(13, `check; ${outsideHerdr(`beyond-card, sign-off, hard-to-undo, ${everyCardWaits}`)}`));
  });
  await t.test('at when-needed a merge holds only its write-up reasons', async () => {
    const { document } = await collectModel(heldModel({ settingText: '{"version":1,"waitForOwner":"when-needed"}' }));
    const items = mergesOf(document);
    assert.deepEqual(items.find((item) => item.card === 8), { card: 8, title: 'A merge with no visual change', category: 'merge', decisionCard: 'Card 8 reads once.', visual: 'none', ...proof8 });
    assert.deepEqual(items.find((item) => item.card === 11), held(11, 'check'));
  });
  await t.test('a level that cannot be read is a failed source and leaves no merge clear', async () => {
    const { document } = await collectModel(heldModel({ settingOid: 'not-an-object' }));
    assert.equal(document.sources.filter((source) => !source.ok).length, 1, `one failed source: ${JSON.stringify(document.sources)}`);
    const merges = mergesOf(document);
    assert.ok(merges.length >= 2);
    for (const merge of merges) assert.ok(merge.reason !== undefined || merge.missing !== undefined, `card ${merge.card} is not shown as clear: ${JSON.stringify(merge)}`);
  });

  const model = heldModel();
  const items = shown((await collectModel(model)).document.items).filter((item) => item.category === 'merge' && item.card >= 8);
  const named = (number) => items.find((item) => item.card === number);

  assert.deepEqual([named(8), named(11), named(12), named(13)], [
    { card: 8, title: 'A merge with no visual change', category: 'merge', decisionCard: 'Card 8 reads once.', visual: 'none', ...proof8 },
    held(11, 'check'),
    held(12, outsideHerdr('beyond-card, sign-off, hard-to-undo')),
    held(13, `check; ${outsideHerdr('beyond-card, sign-off, hard-to-undo')}`),
  ]);
  // A write-up the judge cannot read names what is missing and is no decision card: never a merge with no reason.
  for (const [number, cause] of /** @type {[number, RegExp][]} */ ([[14, /Failed/], [15, /Undo/]])) {
    assert.deepEqual(Object.keys(named(number)).sort(), ['card', 'category', 'missing', 'title'], `card ${number} is a missing-proof item`);
    assert.match(named(number).missing.fact, cause, `card ${number} names the line the judge could not read`);
    assert.equal(typeof named(number).missing.next, 'string');
  }
});

test('ANTI-REGRESSION: a merge card carrying show-me-first waits naming it, and work on screen waits at on-screen', async () => {
  const model = (settingText, marked = []) => {
    const built = Object.assign(actModel(), { settingText });
    for (const number of marked) built.cards[number].labels = ['show-me-first'];
    return built;
  };
  const reasonOf = (document, number) => document.items.find((item) => item.card === number && item.category === 'merge').reason;
  const level = (name) => `{"version":1,"waitForOwner":"${name}"}`;
  const everyCardWaits = 'every card waits for you: waitForOwner is always';
  const outsideHerdr = (holds) => `outside a Herdr job also: ${holds}`;

  // A card with no visual change still shows its decision card and says so, and the label alone holds it.
  const { document } = await collectModel(model(level('when-needed'), [8]));
  assert.deepEqual(shown(document.items).find((item) => item.card === 8),
    { card: 8, title: 'A merge with no visual change', category: 'merge', decisionCard: 'Card 8 reads once.', visual: 'none', reason: 'show-me-first',
      lookAt: [], pairs: [], changed: 'Card 8 reads once.', rest: '', head: H8, identity: ids(8, H8, ['body.md']) });
  assert.equal(reasonOf(document, 7), undefined, 'a card without the label is not held by it');
  assert.equal(reasonOf((await collectModel(model(level('when-needed')))).document, 8), undefined);
  assert.equal(reasonOf((await collectModel(model(level('always'), [8]))).document, 8), `show-me-first; ${outsideHerdr(everyCardWaits)}`);

  // At on-screen the work on screen waits and work with no visual change merges, so a marked card is held only by its label.
  const onScreen = (await collectModel(model(level('on-screen')))).document;
  assert.equal(reasonOf(onScreen, 7), outsideHerdr('on-screen'));
  assert.equal(reasonOf(onScreen, 8), undefined);
  assert.equal(reasonOf((await collectModel(model(level('on-screen'), [7, 8]))).document, 7), `show-me-first; ${outsideHerdr('on-screen')}`);
  assert.equal(reasonOf((await collectModel(model(level('on-screen'), [8]))).document, 8), 'show-me-first');

  // A "no visual change" line quoted in a fenced code block is not the write-up saying it, as the guard reads it, and
  // the label is matched by its name trimmed and lower-cased, so a near-miss spelling still holds the card.
  const quoted = model(level('on-screen'));
  quoted.files[join(reviewFolder(7, H7), 'body.md')] = writeUp('Card 7 ships the panel.', 'Before and after.\n\n```\nno visual change\n```');
  const nearMiss = model(level('when-needed'));
  nearMiss.cards[8].labels = [' Show-Me-First '];
  assert.deepEqual({
    'on-screen, no visual change quoted in a fence': reasonOf((await collectModel(quoted)).document, 7),
    'when-needed, a card labelled " Show-Me-First "': reasonOf((await collectModel(nearMiss)).document, 8),
  }, {
    'on-screen, no visual change quoted in a fence': outsideHerdr('on-screen'),
    'when-needed, a card labelled " Show-Me-First "': 'show-me-first',
  });
});

// An In review card's queue: the model's card 7 sits in In review carrying show-me-first with its saved write-up naming
// H7 as the reviewed commit, and card 10, the same without the label. `pulls` answers the open pull request read of a
// branch by its own nodes, and no pull request for a branch it does not hold.
const H10 = 'a'.repeat(40);
const pullOf = (number, head, over = {}) => ({
  number: 700 + number, url: `https://github.com/${BOARD_SLUG}/pull/${700 + number}`, body: '', state: 'OPEN', headRefName: `job/${number}`,
  headRefOid: head, baseRefName: 'main', isCrossRepository: false, headRepository: { id: 'R_act' }, isInMergeQueue: false, autoMergeRequest: null, ...over,
});
const inReviewModel = ({ reviewed = H7, comments = /** @type {ModelComment[]} */ ([]) } = {}) => {
  const model = actModel();
  const claim = (number, id) => comment(number, id, 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z');
  model.heads[10] = H10;
  model.cards[7] = { title: 'A draft in review', status: 'In review', body: 'Scope of card 7.', labels: ['show-me-first'],
    comments: [claim(7, 3007), ...comments] };
  model.cards[10] = { title: 'An unmarked draft in review', status: 'In review', body: 'Scope of card 10.', comments: [claim(10, 3010)] };
  model.files[join(reviewFolder(7, H7), 'body.md')] = writeUp('Card 7 ships the panel.', `Before and after.\n\nReviewed commit: ${reviewed}`);
  model.files[join(reviewFolder(10, H10), 'body.md')] = writeUp('Card 10 ships the panel.', `Before and after.\n\nReviewed commit: ${H10}`);
  model.files[join(reviewFolder(10, H10), 'screenshot-1.png')] = '';
  return model;
};
const inReviewExec = (model, pulls) => {
  const { exec, writes } = actExec(model);
  const executor = (args) => {
    if (boardRequestKind(args) === 'pulls') return NO_PULLS;
    if (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => arg.startsWith('query=') && /\bpullRequests\(/.test(arg))) {
      const nodes = pulls[args.find((arg) => arg.startsWith('branch='))?.slice('branch='.length)] ?? [];
      return JSON.stringify({ data: { repository: { id: 'R_act', pullRequests: { totalCount: nodes.length, nodes } } } });
    }
    return exec(args);
  };
  return { executor, writes };
};
const inReviewQueue = async (model, pulls) => ({
  document: await collect({ ...modelReaders(model), hostname: HOST, executor: inReviewExec(model, pulls).executor, login: 'owner' }),
});
const bothPulls = { 'job/7': [pullOf(7, H7)], 'job/10': [pullOf(10, H10)] };

// new behaviour: an In review card is a display-only merge item for a card carrying show-me-first whose one open pull
// request and settled saved review both name the worktree head; park refuses it and the card without the marker has none.
test('an In review card carrying show-me-first whose open pull request and settled review name its worktree head becomes a merge item that park refuses, and one without the marker none', async () => {
  const model = inReviewModel();
  const { document } = await inReviewQueue(model, bothPulls);

  assert.deepEqual(shown(document.items).filter((item) => [7, 10].includes(item.card)), [
    { card: 7, title: 'A draft in review', category: 'merge', column: 'In review', decisionCard: 'Card 7 ships the panel.',
      screenshots: [join(reviewFolder(7, H7), 'screenshot-1.png')], lookAt: [null], pairs: [], changed: 'Card 7 ships the panel.', rest: '',
      reason: 'show-me-first', head: H7, identity: ids(7, H7, ['body.md', 'screenshot-1.png']) },
  ]);

  const { executor, writes } = inReviewExec(model, bothPulls);
  const version = document.items.find((item) => item.card === 7)?.version;
  await assert.rejects(async () => act({ ...modelReaders(model), executor, login: 'owner', output: { log: () => {}, error: () => {} },
    card: 7, action: 'park', version }), /^Error: park does not answer card 7's merge item: answer in chat$/);
  assert.deepEqual(writes, []);
});

// new behaviour: each fact that fails leaves a merge item naming it in place of the write-up, never a decision card.
test('an In review show-me-first card is a missing merge item where its pull request is closed, its open pull request\'s head differs, or its saved review names another commit', async () => {
  const rows = [
    { label: 'its pull request is closed', model: inReviewModel(), pulls: { 'job/7': [] }, named: /0 open pull requests/ },
    { label: 'its open pull request\'s head differs', model: inReviewModel(), pulls: { 'job/7': [pullOf(7, 'd'.repeat(40))] }, named: /pull request's head is not/ },
    { label: 'its saved review names another commit', model: inReviewModel({ reviewed: H8 }), pulls: { 'job/7': [pullOf(7, H7)] }, named: /does not settle a review/ },
  ];
  const outcomes = [];
  for (const { label, model, pulls } of rows) {
    const item = (await inReviewQueue(model, pulls)).document.items.find((each) => each.card === 7);
    outcomes.push({ label, category: item?.category, shows: item && 'decisionCard' in item, fact: item?.missing?.fact });
  }
  assert.deepEqual(outcomes.map(({ label, category, shows }) => ({ label, category, shows })), rows.map(({ label }) => ({ label, category: 'merge', shows: false })));
  assert.deepEqual(outcomes.map(({ fact }, at) => typeof fact === 'string' && rows[at].named.test(fact)), rows.map(() => true));
});

// existing behaviour: a `Needs owner:` comment keeps its precedence over the merge item, as it does for Awaiting push.
test('an In review show-me-first card with a Needs owner comment shows its question', async () => {
  const question = 'Needs owner: Pick the panel colours. Job: job/7 on machine-a.';
  const model = inReviewModel({ comments: [comment(7, 3107, question)] });
  const { document } = await inReviewQueue(model, bothPulls);

  assert.deepEqual(shown(document.items).filter((item) => item.card === 7),
    [{ card: 7, title: 'A draft in review', category: 'question', question, heldOn: 'machine-a' }]);
});

// new behaviour (card #515, review repair 1): a merge already in the merge queue, or set to merge automatically, goes
// ahead whatever Show me first says, so its In review card is missing proof naming that, never a held merge item.
test('an In review show-me-first card whose pull request\'s merge is already queued is a missing merge item naming it', async () => {
  const QUEUED = 'its merge is already queued, and Show me first does not stop it';
  const rows = [
    { label: 'in the merge queue', pull: pullOf(7, H7, { isInMergeQueue: true }) },
    { label: 'set to merge automatically', pull: pullOf(7, H7, { autoMergeRequest: { enabledAt: '2026-11-02T10:00:00Z' } }) },
  ];
  const outcomes = [];
  for (const { label, pull } of rows) {
    const item = (await inReviewQueue(inReviewModel(), { 'job/7': [pull] })).document.items.find((each) => each.card === 7);
    outcomes.push({ label, category: item?.category, fact: item?.missing?.fact });
  }
  assert.deepEqual(outcomes, rows.map(({ label }) => ({ label, category: 'merge', fact: QUEUED })));
});

// new behaviour: a job whose head changes the settings file past Tier 2 against fetched main, with no owner approval at
// that head, waits naming settings among the holds of every route, as show-me-first does; a Tier 2 tightening holds
// nothing. Both jobs are real worktrees of one throwaway repository whose main waits only when needed and holds the
// job base's `runtimes.mjs`; the scripted git answers the queue's own reads and real git every other.
test('ANTI-REGRESSION: a merge item whose settings change past Tier 2 is unapproved waits naming settings on every route', async (t) => {
  const HERE = 'Claim: machine-a, Claude Code, 2026-11-02T09:00Z';
  const main = mkdtempSync(join(tmpdir(), 'owner-queue-settings-main-'));
  t.after(() => rmSync(main, { recursive: true, force: true }));
  const settings = '.agents/factory-settings.json';
  realGit(main, 'init', '-q', '-b', 'main');
  mkdirSync(join(main, '.agents'));
  mkdirSync(join(main, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(main, settings), '{"version":1,"waitForOwner":"when-needed"}');
  writeFileSync(join(main, 'scripts', 'lib', 'runtimes.mjs'), readFileSync(new URL('./runtimes.mjs', import.meta.url)));
  realGit(main, 'add', '.');
  realGit(main, 'commit', '-q', '-m', 'main');
  realGit(main, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  // Card `number`'s job worktree, its head changing the settings file to `extra` over main's.
  const job = (number, extra) => {
    const worktree = worktreeOf(number);
    realGit(main, 'worktree', 'add', '-q', '-b', `job/${number}`, worktree);
    t.after(() => rmSync(worktree, { recursive: true, force: true }));
    writeFileSync(join(worktree, settings), JSON.stringify({ version: 1, waitForOwner: 'when-needed', ...extra }));
    realGit(worktree, 'commit', '-q', '-am', 'settings');
    return realGit(worktree, 'rev-parse', 'HEAD');
  };
  const heads = { 275: job(275, { greptile: true }), 276: job(276, { planApproval: true }) };
  const scripted = scriptedGit(heads);
  const run = (args) => {
    try {
      return scripted(args);
    } catch {
      const done = spawnSync('git', args, { cwd: main, encoding: 'utf8', env: gitEnvironment() });
      if (done.status !== 0) throw new Error(done.stderr);
      return done.stdout;
    }
  };
  const writeUp = `## Evidence\n\nNo visual change.\n\n<details>\n\n<summary>Decision card</summary>\n\nA card.\n\n</details>\n${CLEAR_PROOF}`;
  const files = Object.fromEntries(Object.entries(heads).map(([number, head]) => [join(reviewFolder(number, head), 'body.md'), writeUp]));
  const details = { i275: detail(275, 'Scope of card 275.', [HERE]), i276: detail(276, 'Scope of card 276.', [HERE]) };
  // No status at either head approves a settings change.
  const other = (args) => {
    if (args.join(' ') === `repo view ${BOARD_SLUG} --json id,nameWithOwner`) return { id: 'R_board', nameWithOwner: BOARD_SLUG };
    const sha = args.map((arg) => /\/commits\/([0-9a-f]{40})\/status\b/.exec(arg)?.[1]).find(Boolean);
    if (sha !== undefined) return { sha, total_count: 0, statuses: [] };
    return { data: { repository: details } };
  };
  const page = leanBoardPage([card(275, 'A settings change past Tier 2', 'Awaiting push'), card(276, 'A Tier 2 settings tightening', 'Awaiting push')]);

  const { document } = await read({ page, other, jobs: heads, files, run });

  const item = (number, title) => ({ card: number, title, category: 'merge', decisionCard: 'A card.', visual: 'none', lookAt: [], pairs: [], changed: 'A card.', rest: '',
    head: heads[number], identity: ids(number, heads[number], ['body.md']) });
  assert.deepEqual(shown(document.items), [
    { ...item(275, 'A settings change past Tier 2'), reason: 'settings' },
    item(276, 'A Tier 2 settings tightening'),
  ]);
});

// A Home that waits only when needed and its coordinated clone at projects/enrolled, whose queue this is, that waits for
// every card, with card 7's job worktree at the Home's worktrees/enrolled/job-7 and its clear write-up in the Home worklog.
// `read` collects the clone's queue from a board holding card 7, Awaiting push, and the cards and details it is given.
// `homeSettings` and `cloneSettings` add their keys to the Home's and the clone's settings files.
function homeJobQueue(t, homeSettings = {}, cloneSettings = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-home-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  // A repository whose fetched main sets `waitForOwner` to `level` and holds the keys of `extra`.
  const repository = (path, level, extra) => {
    realGit(base, 'init', '-q', '-b', 'main', path);
    mkdirSync(join(path, '.agents'));
    writeFileSync(join(path, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner: level, ...extra }));
    realGit(path, 'add', '.agents/factory-settings.json');
    realGit(path, 'commit', '-q', '-m', 'settings');
    realGit(path, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  };
  const home = join(base, 'home');
  repository(home, 'when-needed', homeSettings);
  const clone = join(home, 'projects', 'enrolled');
  repository(clone, 'always', cloneSettings);
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  // Card 7's job worktree at the Home's worktrees/enrolled/job-7, its clear write-up saved in the Home worklog.
  const worktree = join(home, 'worktrees', 'enrolled', 'job-7');
  realGit(clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  const head = realGit(worktree, 'rev-parse', 'HEAD');
  const review = join(home, '.claude', 'worklog', 'enrolled', `job_7-review-${head}`);
  mkdirSync(review, { recursive: true });
  writeFileSync(join(review, 'body.md'), writeUp('Card 7 ships from the Home.', 'No visual change.'));

  const read = (cards = [], details = {}) => {
    const { exec } = boardReadExec({
      board: [leanBoardPage([card(7, 'A Home merge', 'Awaiting push'), ...cards])],
      other: { data: { repository: { i7: detail(7, 'Scope of card 7.', ['Claim: machine-a, Claude Code, 2026-11-02T09:00Z']), ...details } } },
    });
    return collect({
      root: clone, executor: exec, run: (args) => realGit(clone, ...args), hostname: HOST, login: 'owner',
      fileTime: notFound, readFile: (path) => readFileSync(path), listFolder: (path) => readdirSync(path),
    });
  };
  return { home, head, read };
}

// A Home job's policy is its Home's fetched main, so an item judged on the clone's own fetched main would wait.
test("ANTI-REGRESSION: a Home job's queue item takes the Home's wait level, not its clone's", async (t) => {
  const { head, read } = homeJobQueue(t);
  const document = await read();

  assert.deepEqual(failedSources(document), []);
  const merge = shown(document.items).find((item) => item.card === 7);
  assert.equal(merge?.category, 'merge', JSON.stringify(document.items));
  assert.equal(merge.missing, undefined, JSON.stringify(merge));
  assert.equal(merge.reason, undefined, 'the Home waits only when needed, so a clear write-up holds nothing');
  assert.equal(merge.head, head);
});

// new behaviour: card #406 review repair RF1: a Home job's setting-approved stand-in holds check whatever autoReviewFallback
// the Home's or the clone's fetched main holds. Oracle: verifyInstalledReviewer in review-pair.mjs, where a Home job's
// runner reads the Home's own charter or its snapshot's, so a product charter change never causes the refusal
// and the standing approval never applies.
test("ANTI-REGRESSION: a Home job's setting-approved stand-in holds check whatever the Home's or the clone's policy says", async (t) => {
  const rows = /** @type {[string, object, object, { category: string, reason: string | undefined, missing: undefined }][]} */ ([
    ['the Home authorized, the clone not', AUTO_REVIEW_FALLBACK, {}, { category: 'merge', reason: 'check', missing: undefined }],
    ['the clone authorized, the Home not', {}, AUTO_REVIEW_FALLBACK, { category: 'merge', reason: 'check', missing: undefined }],
    ['both authorized', AUTO_REVIEW_FALLBACK, AUTO_REVIEW_FALLBACK, { category: 'merge', reason: 'check', missing: undefined }],
  ]);
  const observed = [];
  for (const [label, homeSettings, cloneSettings] of rows) {
    const { home, head, read } = homeJobQueue(t, homeSettings, cloneSettings);
    writeFileSync(join(home, '.claude', 'worklog', 'enrolled', `job_7-review-${head}`, 'body.md'), writeUp('Card 7 ships from the Home.',
      `No visual change.\n\nReviewed commit: ${head}`, proofOf({ review: SETTING_APPROVED_REVIEW })));
    const merge = shown((await read()).items).find((item) => item.card === 7);
    observed.push({ label, category: merge?.category, reason: merge?.reason, missing: merge?.missing });
  }
  assert.deepEqual(observed, rows.map(([label, , , expected]) => ({ label, ...expected })));
});

// new behaviour: card #250's review repair R11. A Home job whose coordinated entry keeps its repositoryId but records a
// clone outside the Home's projects/<name> fails the Home's placement check, so its worklog and policy reads refuse with
// that cause rather than falling back to the product worktree's worklog and the product's settings. Oracle: the Home job
// reference's rule that a Home job's worklog and policy are the Home's and a refused entry refuses.
test("ANTI-REGRESSION: a Home job whose entry records a clone outside the Home's projects folder reads neither the product's worklog nor its policy", (t) => {
  const { home } = homeJobQueue(t);
  const worktree = join(home, 'worktrees', 'enrolled', 'job-7');
  const list = join(home, '.agents', 'home-projects.json');
  const [entry] = JSON.parse(readFileSync(list, 'utf8')).projects;
  writeFileSync(list, JSON.stringify({ projects: [{ ...entry, path: join(home, 'archive', 'enrolled') }] }));
  const refused = (error) => error instanceof Error && error.message.includes(list) && /is not the home's/.test(error.message);
  assert.throws(() => jobWorklogDir(worktree), refused, "the worklog read is refused, not the product worktree's");
  assert.throws(() => readJobPolicy({ cwd: worktree }), refused, "the policy read is refused, not the product's settings");
});

// new behaviour: a Home whose fetched main or project list cannot be read is one failed source, so the queue keeps every
// other item and fails only the Home job's.
test("ANTI-REGRESSION: an unreadable Home fails only its own job's queue item and keeps the healthy siblings", async (t) => {
  const question = 'Needs owner: Which tracker should this use?';
  for (const [row, unreadable, cause] of /** @type {[string, (home: string) => void, RegExp][]} */ ([
    ['no fetched main', (home) => realGit(home, 'update-ref', '-d', 'refs/remotes/origin/main'), /fetched main/],
    ['an unparseable project list', (home) => writeFileSync(join(home, '.agents', 'home-projects.json'), '{'), /home-projects\.json/],
  ])) {
    const { home, read } = homeJobQueue(t);
    // A second merge item of the same Home, card 8 at the Home's worktrees/enrolled/job-8.
    realGit(join(home, 'projects', 'enrolled'), 'worktree', 'add', '-q', '-b', 'job/8', join(home, 'worktrees', 'enrolled', 'job-8'));
    unreadable(home);
    let document;
    await assert.doesNotReject(async () => {
      document = await read([card(8, 'A second Home merge', 'Awaiting push'), card(22, 'A backlog card', 'Backlog')], {
        i8: detail(8, 'Scope of card 8.', ['Claim: machine-a, Claude Code, 2026-11-02T09:00Z']),
        i22: detail(22, '', [question]),
      });
    }, row);
    const items = shown(document.items);
    assert.deepEqual(items.find((item) => item.card === 22), { card: 22, title: 'A backlog card', category: 'question', question }, `${row}: ${JSON.stringify(items)}`);
    assert.ok(failedSources(document).some((source) => cause.test(source.error)), `${row}: ${JSON.stringify(document.sources)}`);
    const merge = items.find((item) => item.card === 7);
    assert.equal(merge?.category, 'merge', `${row}: ${JSON.stringify(items)}`);
    assert.notEqual(merge.missing, undefined, `${row}: the Home job's item is not a healthy waiting merge: ${JSON.stringify(merge)}`);
    // The cause is reported once, as one failed `wait level` source, however many merge items the Home governs.
    const waitLevel = document.sources.filter((source) => source.name === 'wait level');
    assert.equal(waitLevel.length, 1, `${row}: ${JSON.stringify(document.sources)}`);
    assert.equal(waitLevel[0].ok, false, row);
    assert.match(waitLevel[0].error, cause, row);
    for (const number of [7, 8]) {
      const item = items.find((entry) => entry.card === number);
      assert.equal(item?.category, 'merge', `${row}: ${JSON.stringify(items)}`);
      assert.match(item.missing?.fact ?? '', cause, `${row}: card ${number}: ${JSON.stringify(item)}`);
    }
  }
});

test('ANTI-REGRESSION: a merge card whose labels are not text is reported unreadable on its own, and its sibling still reads', async () => {
  // Card 7's board answer gives a label that is not text; card 8 is healthy and carries show-me-first.
  const model = Object.assign(actModel(), { settingText: '{"version":1,"waitForOwner":"when-needed"}' });
  // @ts-expect-error a number among the labels, passed on purpose to prove the label read refuses it
  model.cards[7].labels = [7];
  model.cards[8].labels = ['show-me-first'];

  const { document } = await collectModel(model);
  const merge = (number) => document.items.find((item) => item.card === number && item.category === 'merge');
  assert.equal(merge(8)?.reason, 'show-me-first', 'the healthy sibling keeps its own hold');
  assert.deepEqual(merge(7)?.missing, {
    fact: 'unreadable labels on card 7',
    next: 'Check the card\'s labels on the board, then refresh the queue.',
  });
});

test('every queue item carries a version bound to what the panel shows, the account and the local proof', async () => {
  const baseline = await versionsOf(actModel());
  assert.deepEqual([...baseline.keys()], [7, 8, 9, 21, 22, 23, 54, 55]);
  for (const [number, version] of baseline) assert.match(String(version), /^[0-9a-f]{64}$/, `card ${number}'s version`);
  assert.deepEqual(await versionsOf(actModel()), baseline, 'the same inputs give the same versions');
  /** @type {[string, Edit, number[]][]} */
  const rows = [
    ['the title', (model) => { model.cards[23].title = 'A local job\'s renamed question'; }, [23]],
    ['the held comment past its first line', (model) => { model.cards[21].comments[2].body = 'Needs owner: Which colour? Job: job/21 on machine-a.\nRed or green.'; }, [21]],
    ['the decision card', (model) => { model.files[join(reviewFolder(8, H8), 'body.md')] = writeUp('Card 8 reads twice.', 'No visual change.'); }, [8]],
    ['the screenshots', (model) => {
      model.files[join(reviewFolder(7, H7), 'screenshot-2.png')] = '';
      model.cards[7].body = `Scope of card 7.\n${waitingLine(7, H7, ['body.md', 'screenshot-1.png', 'screenshot-2.png'])}`;
    }, [7]],
    ['the missing fact', (model) => { model.dirty.push(9); }, [9]],
    ['the scope', (model) => { model.cards[54].body = SCOPED.replace('- [ ] Keep files it.', '- [ ] Keep files it at once.'); }, [54]],
    ['the status', (model) => { model.cards[22].status = 'Ready'; }, [22]],
    ['the body', (model) => { model.cards[55].body = '## Why\n\nThe panel needs it now.'; }, [55]],
    ['the worktree head', (model) => { model.heads[9] = H9B; }, [9]],
    ['the saved identity', (model) => { model.files[join(reviewFolder(9, H9), 'screenshot-2.png')] = ''; }, [9]],
  ];
  const changed = (versions) => [...baseline].filter(([number, version]) => versions.get(number) !== version).map(([number]) => number);
  const observed = await Promise.all(rows.map(async ([row, change]) => {
    const model = actModel();
    change(model);
    return { row, changed: changed(await versionsOf(model)) };
  }));
  observed.push({ row: 'the account', changed: changed(await versionsOf(actModel(), { login: 'someone' })) });
  assert.deepEqual(observed, [...rows.map(([row, , cards]) => ({ row, changed: cards })), { row: 'the account', changed: [...baseline.keys()] }]);

  const items = shown((await collectModel(actModel())).document.items);
  const scoped = items.find((item) => item.card === 54);
  assert.equal(typeof scoped.scope, 'string', 'a suggestion with both sections carries its scope');
  for (const line of ['## What to build', 'A Keep control.', '## Acceptance criteria', '- [ ] Keep files it.']) assert.ok(scoped.scope.includes(line), `its scope holds ${line}`);
  assert.equal(scoped.scope.includes('The panel needs it.'), false, 'its scope holds only those two sections');
  assert.equal(Object.hasOwn(items.find((item) => item.card === 55), 'scope'), false, 'a suggestion lacking a section has no scope');
});

test('ANTI-REGRESSION: a question names the computer its hold\'s Job sentence names, and names none where that sentence cannot be read', async () => {
  // Card 22's one comment is its hold; the reader runs on machine-a.
  const questionOf = async (body) => {
    const model = actModel();
    model.cards[22].comments[0].body = body;
    return (await collectModel(model)).document.items.find((item) => item.card === 22);
  };
  for (const [why, body, machine] of [
    ['another computer', 'Needs owner: Which tracker? Job: job/22 on machine-b.', 'machine-b'],
    ['this computer', 'Needs owner: Which tracker? Job: job/22 on machine-a.', 'machine-a'],
    ['a dotted name', 'Needs owner: Which tracker? Job: job/22 on build-01.example.com.', 'build-01.example.com'],
    ['the sentence that ends the line, past one the question quotes', 'Needs owner: Is "Job: job/22 on machine-c." right? Job: job/22 on machine-b.', 'machine-b'],
    ['the first line alone', 'Needs owner: Which tracker? Job: job/22 on machine-b.\nMore words. Job: job/22 on machine-c.', 'machine-b'],
    ['spaces after the sentence', 'Needs owner: Which tracker? Job: job/22 on machine-b.  \nMore words.', 'machine-b'],
  ]) assert.equal((await questionOf(body)).heldOn, machine, `${why}: the question names ${machine}`);
  for (const [why, body] of [
    ['no Job sentence', 'Needs owner: Which tracker should this use?'],
    ['another card\'s Job sentence', 'Needs owner: Which tracker? Job: job/24 on machine-b.'],
    ['a Job sentence the line does not end with', 'Needs owner: Which tracker? Job: job/22 on machine-b. Thanks'],
    ['a Job sentence on a later line', 'Needs owner: Which tracker?\nJob: job/22 on machine-b.'],
    ['a name with a space', 'Needs owner: Which tracker? Job: job/22 on machine b.'],
    ['a name with markup', 'Needs owner: Which tracker? Job: job/22 on <b>machine-b</b>.'],
    ['a name ending in a dot', 'Needs owner: Which tracker? Job: job/22 on machine-b..'],
    ['an empty name', 'Needs owner: Which tracker? Job: job/22 on .'],
    ['a name of 254 characters', `Needs owner: Which tracker? Job: job/22 on ${'m'.repeat(254)}.`],
  ]) {
    const item = await questionOf(body);
    assert.equal(item.category, 'question', `${why}: the card is still a question`);
    assert.equal(Object.hasOwn(item, 'heldOn'), false, `${why}: the question names no computer, got ${item.heldOn}`);
  }
});

// new behaviour: a merge answer goes to the coordinator chat, so no card comment shapes the merge item.
test('ANTI-REGRESSION: a waiting merge item carries no answer read from its card comments', async () => {
  const answerLine = (head, names, words) => `Owner answer: job/7 at ${head} ${ids(7, head, names)}: ${words}`;
  const answer = answerLine(H7, ['body.md', 'screenshot-1.png'], 'yes');
  // The editor-aware card read of card 7, by which an answer was once read.
  const cardRead = (args) => args.some((arg) => arg.startsWith('query=') && arg.includes('comments(first: 100)')) && args.includes('number=7');
  // Card 7's item with its version left out, since the version binds every comment.
  const unversioned = (document) => Object.fromEntries(Object.entries(document.items.find((item) => item.card === 7)).filter(([key]) => key !== 'version'));
  const expected = unversioned((await collectModel(actModel())).document);
  // Each row: card 7 with one more comment, by `login`, and an executor that fails the card read where `failing`.
  /** @type {[string, string, string, boolean?][]} */
  const rows = [
    ['an answer for the displayed version', answer, 'owner'],
    ['an answer by another account', answer, 'someone'],
    ['an answer quoted after other text', `Quote: ${answer}`, 'owner'],
    ['an answer whose card read fails', answer, 'owner', true],
  ];
  const observed = await Promise.all(rows.map(async ([row, body, login, failing]) => {
    const model = actModel();
    model.cards[7].comments.push(comment(7, 3100, body, login));
    const { exec } = actExec(model);
    const executor = (args) => {
      if (failing && cardRead(args)) throw new Error('gh: comments unreadable');
      return exec(args);
    };
    const document = await collect({ ...modelReaders(model), hostname: HOST, executor, login: 'owner' });
    return { row, item: unversioned(document), commentSource: document.sources.some((source) => source.name === 'card 7 comments') };
  }));
  assert.deepEqual(observed, rows.map(([row]) => ({ row, item: expected, commentSource: false })));
  assert.equal(Object.hasOwn(expected, 'actedOnBy') || Object.hasOwn(expected, 'answered'), false, 'the item names no one who acts and no answer');
});

// new behaviour: a merge answer goes to the coordinator chat, so no card comment marks a board card answered, whether
// its merge item is complete or misses a fact.
test('ANTI-REGRESSION: a board card never carries answered whatever its card comments record', async () => {
  const names = ['body.md', 'screenshot-1.png'];
  const answerLine = (head, words, identity = names) => `Owner answer: job/7 at ${head} ${ids(7, head, identity)}: ${words}`;
  /** @param {{ body?: string | null, login?: string }} [options] */
  const modelWith = ({ body = answerLine(H7, 'yes'), login = 'owner' } = {}) => {
    const model = actModel();
    if (body !== null) model.cards[7].comments.push(comment(7, 3100, body, login));
    return model;
  };
  // Card 7's worktree is being rebuilt: dirty at its head, or moved to a head with no saved write-up. Its body still
  // records the waiting version of H7 unless `body` says otherwise.
  /** @param {{ reply?: string, login?: string, dirty?: boolean, moved?: boolean, body?: string }} [options] */
  const rebuilding = ({ reply = answerLine(H7, 'fix it'), login = 'owner', dirty = true, moved = false, body } = {}) => {
    const model = modelWith({ body: reply, login });
    if (dirty) model.dirty.push(7);
    if (moved) model.heads[7] = H8;
    if (body !== undefined) model.cards[7].body = body;
    return model;
  };
  const boardCard7 = (document) => document.board.cards.find((entry) => entry.card === 7);
  const cardRead = (args) => args.some((arg) => arg.startsWith('query=') && arg.includes('comments(first: 100)')) && args.includes('number=7');
  // The model's documents with the card 7 comment read throwing, as the failed read of the merge-route test does.
  const unreadable = (model) => {
    const { exec } = actExec(model);
    const executor = (args) => {
      if (cardRead(args)) throw new Error('gh: comments unreadable');
      return exec(args);
    };
    return collect({ ...modelReaders(model), hostname: HOST, executor, login: 'owner' });
  };
  const of = async (model) => (await collectModel(model)).document;

  const dirtyAnswered = await of(rebuilding());
  const rows = [
    ['an answer for the shown head and identity by the owner', await of(modelWith())],
    ['no answer', await of(modelWith({ body: null }))],
    ['an answer for another head', await of(modelWith({ body: answerLine(H8, 'yes') }))],
    ['an answer with another identity', await of(modelWith({ body: answerLine(H7, 'yes', ['body.md']) }))],
    ['an answer by another account', await of(modelWith({ login: 'someone' }))],
    ['a comment read that fails', await unreadable(modelWith())],
    ['a dirty worktree, its recorded waiting version answered by the owner', dirtyAnswered],
    ['a moved head with no saved write-up, the recorded waiting version answered by the owner', await of(rebuilding({ dirty: false, moved: true }))],
    ['a dirty worktree, an answer for another head', await of(rebuilding({ reply: answerLine(H8, 'fix it') }))],
    ['a dirty worktree, an answer by another account', await of(rebuilding({ login: 'someone' }))],
    ['a dirty worktree, a card body with no waiting version', await of(rebuilding({ body: 'Scope of card 7.' }))],
    ['a dirty worktree, a comment read that fails', await unreadable(rebuilding())],
  ];
  assert.deepEqual(
    rows.map(([row, document]) => {
      const card = boardCard7(document);
      return { row, waitsOn: card.waitsOn, answered: Object.hasOwn(card, 'answered') ? card.answered : 'absent' };
    }),
    rows.map(([row]) => ({ row, waitsOn: 'merge', answered: 'absent' })),
  );
  // The Decisions view and the panel's list are unchanged: the card is still a merge item with its missing fact.
  assert.equal(dirtyAnswered.items.find((item) => item.card === 7).missing.fact, 'its job worktree has uncommitted changes');
});

const TOKEN = `ghp_${'A1b2C3d4'.repeat(5)}`;
const UNREAD_LOGIN = 'the gh login cannot be read';
const CREDENTIAL_REPLY = 'it looks like it holds a credential: answer in chat and describe it instead';

test('ANTI-REGRESSION: a panel answer on a changed, foreign or impersonated item writes nothing', async () => {
  const answer = { card: 7, action: 'answer', reply: 'Shorter.' };
  // Each row: the request (`item` names the card whose version it carries, where that is not its own), a change made
  // before the panel draws the item, a change made after, and the line it must refuse with where that line is fixed.
  /** @type {ActRow[]} */
  const rows = [
    ['a new comment', answer, null, (model) => { model.cards[7].comments.push(comment(7, 3024, 'A later note.')); }],
    ['a status move', { card: 54, action: 'keep' }, null, (model) => { model.cards[54].status = 'Ready'; }],
    ['a body edit', { card: 7, action: 'park' }, null, (model) => { model.cards[7].body = model.cards[7].body.replace('Scope of card 7.', 'Scope of card 7, revised.'); }],
    ['an account switch', { card: 7, action: 'park' }, null, (model) => { model.login = 'someone'; }],
    ['a failed login read', { card: 7, action: 'park' }, null, (model) => { model.login = () => { throw new Error('gh: HTTP 401: Bad credentials'); }; }, UNREAD_LOGIN],
    ['a login read that is not one login', { card: 7, action: 'park' }, null, (model) => { model.login = () => 'owner\nsomeone\n'; }, UNREAD_LOGIN],
    ['a changed worktree head', { card: 7, action: 'park' }, null, (model) => { model.heads[7] = 'c'.repeat(40); }],
    ['a changed category', { card: 55, action: 'drop' }, null, (model) => { model.cards[55].comments.push(comment(55, 3551, 'Needs owner: Keep it?')); }],
    ['keep without a scope', { card: 55, action: 'keep' }],
    ['park on a question', { card: 21, action: 'park' }],
    ['answer on an unanswerable question', { card: 22, action: 'answer', reply: 'Blue.' }, null, null, 'does not answer card 22'],
    ['yes', { card: 7, action: 'yes' }, null, null, 'is not a queue panel action'],
    ['fix', { card: 7, action: 'fix', reply: 'Shorter.' }],
    ['a reply holding a token', { ...answer, reply: `Use ${TOKEN} for it.` }, null, null, CREDENTIAL_REPLY],
    ['an empty reply', { ...answer, reply: '' }],
    ['a reply of 501 characters', { ...answer, reply: 'x'.repeat(501) }],
    ['an answer to the current merge', answer, null, null, 'a merge answer goes to the coordinator: refresh the panel'],
    ...[0, -21, 21.5, '21'].map((number) => /** @type {ActRow} */ ([`card ${JSON.stringify(number)}`, { ...answer, card: number, item: 21 }])),
  ];
  // A refusal is one line naming no fixture failure and no credential; a fixed line is matched within it.
  const refusal = (message, fixed) => {
    if (typeof message !== 'string' || message === '' || /[\r\n]/.test(message) || /^unexpected (?:gh|git) /.test(message) || message.includes(TOKEN)) return message;
    if (!fixed) return 'one line';
    return message.includes(fixed) ? fixed : message;
  };
  // The positive control: the unchanged merge is put aside by its ordinary tracker route.
  const control = actModel();
  const controlled = await acting(control, { card: 7, action: 'park', version: (await versionsOf(control)).get(7) });
  const observed = [{ row: 'the current put-aside', writes: controlled.writes.length, refused: controlled.refused }];
  for (const [row, { item, ...request }, before, after, fixed] of rows) {
    const model = actModel();
    before?.(model);
    const version = (await versionsOf(model)).get(item ?? request.card);
    after?.(model);
    const { writes, refused } = await acting(model, { ...request, version });
    observed.push({ row, writes: writes.length, refused: refusal(refused, fixed) });
  }
  assert.deepEqual(observed, [
    { row: 'the current put-aside', writes: 3, refused: undefined },
    ...rows.map(([row, , , , fixed]) => ({ row, writes: 0, refused: fixed ?? 'one line' })),
  ]);
});

test('each panel action writes exactly its existing route', async () => {
  const parked = (number, body) => [
    { args: ['api', '-X', 'PATCH', `repos/${BOARD_OWNER}/${BOARD_REPOSITORY}/issues/${number}`, '-f', 'body=<text>'], text: `${body}\nParked: from the queue panel` },
    { args: ['issue', 'comment', String(number), '--repo', BOARD_SLUG, '--body-file', '<file>'],
      text: `Needs owner: Parked from the queue panel: what should change? Job: job/${number} on ${HOST}.` },
    { args: ['project', 'item-edit', '--id', `PVTI_${number}`, '--project-id', 'PVT_act', '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-backlog'] },
  ];
  /** @type {[string, { card: number, action: string }, { args?: string[], text?: string }[]][]} */
  const rows = [
    ['park a complete merge', { card: 7, action: 'park' }, parked(7, 'Scope of card 7.')],
    ['park a missing merge', { card: 9, action: 'park' }, parked(9, 'Scope of card 9.')],
    ['keep a scoped suggestion', { card: 54, action: 'keep' }, [{ args: ['issue', 'edit', '54', '--repo', BOARD_SLUG, '--title', 'A scoped suggestion'] }]],
    ['drop a suggestion', { card: 55, action: 'drop' }, [
      { args: ['issue', 'close', '55', '--repo', BOARD_SLUG, '--reason', 'not planned'] },
      { args: ['project', 'item-edit', '--id', 'PVTI_55', '--project-id', 'PVT_act', '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-done'] },
    ]],
  ];
  assert.deepEqual(shown((await collectModel(actModel())).document.items).find((item) => item.card === 9), {
    card: 9, title: 'A merge whose card names another version', category: 'merge', missing: NO_WAITING_VERSION,
  });
  const observed = [];
  const placeholders = [];
  for (const [row, request] of rows) {
    const model = actModel();
    const { calls, writes, bodyFiles, refused } = await acting(model, { ...request, version: (await versionsOf(model)).get(request.card) });
    observed.push({ row, writes, refused, left: bodyFiles.filter((path) => existsSync(path)) });
    placeholders.push(...calls.filter((args) => args.some((arg) => /\{owner\}|\{repo\}/.test(arg))));
  }
  assert.deepEqual(observed, rows.map(([row, , writes]) => ({ row, writes, refused: undefined, left: [] })));
  assert.deepEqual(placeholders, [], 'no call leaves the repository to gh\'s placeholders');
});

// A relay as the coordinator relay answers: `code` and `message`, the line it was handed recorded as sent only where
// `code` is 0.
const relayer = (code = 0, message = '') => {
  const sends = [];
  return { sends, relay: async (line) => {
    if (code === 0) sends.push(line);
    return { code, message };
  } };
};
const QUIET = { log: () => {}, error: () => {} };
const panelLine = (ref, key, head, identity, words) => `Queue panel answer for card ${ref}: job/${key} at ${head} ${identity}: ${words}`;
test('ANTI-REGRESSION: a merge answer relays the panel line and writes nothing to the card', async () => {
  const reply = 'shorten the title, then merge it';
  const observed = [];

  // GitHub: card 7 of the act model, with its screenshot.
  const model = actModel();
  const version = (await versionsOf(model)).get(7);
  const github = actExec(model);
  const toGitHub = relayer();
  await relayAnswer({ ...modelReaders(model), executor: github.exec, login: 'owner', card: 7, version, reply, relay: toGitHub.relay, output: QUIET });
  observed.push({ row: 'GitHub', sends: toGitHub.sends, writes: github.writes.length });


  // Each refusal, on the GitHub act model: the request, a change made after the panel drew the item, the relay, and the
  // line it refuses with where that line is fixed, otherwise any one line naming no fixture failure.
  const NOT_RECEIVED = 'no coordinator terminal can take the answer';
  /** @type {[string, { card: number, reply: string }, (Edit | null)?, ReturnType<typeof relayer>?, string?][]} */
  const rows = [
    ['a missing merge', { card: 9, reply }],
    ['a question item', { card: 21, reply: 'Blue.' }],
    ['a reply holding a token', { card: 7, reply: `Merge it with ${TOKEN}.` }, null, relayer(), CREDENTIAL_REPLY],
    ['a changed version', { card: 7, reply }, (changed) => { changed.cards[7].comments.push(comment(7, 3024, 'A later note.')); }],
    ['a relay that sends nothing', { card: 7, reply }, null, relayer(4, NOT_RECEIVED), NOT_RECEIVED],
  ];
  const refusal = (message, fixed) => {
    if (typeof message !== 'string' || message === '' || /[\r\n]/.test(message) || /^unexpected (?:gh|git) /.test(message) || message.includes(TOKEN)) return message;
    if (!fixed) return 'one line';
    return message.includes(fixed) ? fixed : message;
  };
  for (const [row, request, after, sent = relayer(), fixed] of rows) {
    const refusing = actModel();
    const shownVersion = (await versionsOf(refusing)).get(request.card);
    after?.(refusing);
    const { exec, writes } = actExec(refusing);
    let refused;
    try {
      await relayAnswer({ ...modelReaders(refusing), executor: exec, login: 'owner', ...request, version: shownVersion, relay: sent.relay, output: QUIET });
    } catch (error) {
      refused = /** @type {Error} */ (error).message;
    }
    observed.push({ row, sends: sent.sends, writes: writes.length, refused: refusal(refused, fixed) });
  }

  assert.deepEqual(observed, [
    { row: 'GitHub', sends: [panelLine('#7', 7, H7, ids(7, H7, ['body.md', 'screenshot-1.png']), reply)], writes: 0 },
    ...rows.map(([row, , , , fixed]) => ({ row, sends: [], writes: 0, refused: fixed ?? 'one line' })),
  ]);
});

// new behaviour (card #515, review repair 1): an In review merge waits on Show me first, which only the Board turns off,
// so the panel's answer to it is refused before anything reaches the coordinator.
test('a panel answer to an In review merge item is refused and relays nothing', async () => {
  const model = inReviewModel();
  const { document } = await inReviewQueue(model, bothPulls);
  const version = document.items.find((item) => item.card === 7)?.version;
  const { executor, writes } = inReviewExec(model, bothPulls);
  const sent = relayer();
  let refused;
  try {
    await relayAnswer({ ...modelReaders(model), hostname: HOST, executor, login: 'owner', card: 7, version, reply: 'merge it', relay: sent.relay, output: QUIET });
  } catch (error) {
    refused = /** @type {Error} */ (error).message;
  }
  assert.deepEqual({ refused, sends: sent.sends, writes }, { refused: "card 7's merge waits on Show me first: turn it off on the Board", sends: [], writes: [] });
});

test('ANTI-REGRESSION: Undo takes back park, keep and drop while the card is as the action left it, and names what moved', async () => {
  const moved = (args) => ({ args });
  const statusTo = (number, option) => moved(['project', 'item-edit', '--id', `PVTI_${number}`, '--project-id', 'PVT_act', '--field-id', 'PVTSSF_status', '--single-select-option-id', option]);
  const bodyTo = (text) => ({ args: ['api', '-X', 'PATCH', `repos/${BOARD_SLUG}/issues/7`, '-f', 'body=<text>'], text });
  const holdRemoved = (id) => moved(['api', '-X', 'DELETE', `repos/${BOARD_SLUG}/issues/comments/${id}`]);
  const titleTo = (title) => moved(['issue', 'edit', '54', '--repo', BOARD_SLUG, '--title', title]);
  const reopened = moved(['issue', 'reopen', '55', '--repo', BOARD_SLUG]);
  /**
   * @param {number} number
   * @param {Partial<ModelCard>} fields
   * @returns {Edit}
   */
  const set = (number, fields) => (model) => { Object.assign(model.cards[number], fields); };
  // A hook that edits the card once, on the action's first write of the `issue` verb the row names.
  /**
   * @param {string} verb
   * @param {Edit} change
   * @returns {Edit}
   */
  const during = (verb, change) => (model) => {
    model.duringAct = (args) => {
      if (args[0] !== 'issue' || args[1] !== verb) return;
      delete model.duringAct;
      change(model);
    };
  };
  // Ninety-nine comments before card 7's claim, so park's hold is its 101st and Undo reads it on a second page.
  /** @type {Edit} */
  const pastOnePage = (model) => { model.cards[7].comments.unshift(...Array.from({ length: 99 }, (_, at) => comment(7, 2000 + at, `Earlier comment ${at + 1}.`))); };
  const PARKED_BODY = 'Scope of card 7.\nParked: from the queue panel';
  // Each row: the card and action, a change made before the action, an edit made after it, and either the writes Undo
  // makes or the line it refuses with.
  /** @typedef {[string, number, string, Edit | null, Edit | null, { args: string[], text?: string }[] | string]} UndoRow */
  /** @type {UndoRow[]} */
  const controls = [
    ['C1 park', 7, 'park', null, null, [statusTo(7, 'opt-awaiting-push'), bodyTo(`Scope of card 7.\n${waitingLine(7, H7, ['body.md', 'screenshot-1.png'])}`), holdRemoved(5001)]],
    ['C2 park a body with no state line', 7, 'park', set(7, { body: 'Scope of card 7.' }), null, [statusTo(7, 'opt-awaiting-push'), bodyTo('Scope of card 7.'), holdRemoved(5001)]],
    ['C3 park a body already parked', 7, 'park', set(7, { body: PARKED_BODY }), null, [statusTo(7, 'opt-awaiting-push'), holdRemoved(5000)]],
    ['C4 keep', 54, 'keep', null, null, [titleTo('Proposed: A scoped suggestion')]],
    ['C5 keep a doubled prefix', 54, 'keep', set(54, { title: 'Proposed: Proposed: A scoped suggestion' }), null, [titleTo('Proposed: Proposed: A scoped suggestion')]],
    ['C6 drop from Ready', 55, 'drop', set(55, { status: 'Ready' }), null, [reopened, statusTo(55, 'opt-ready')]],
    ['C7 drop from no Status', 55, 'drop', set(55, { status: null }), null,
      [reopened, moved(['project', 'item-edit', '--id', 'PVTI_55', '--project-id', 'PVT_act', '--field-id', 'PVTSSF_status', '--clear'])]],
    ['C8 park a card whose comments run past one page', 7, 'park', pastOnePage, null,
      [statusTo(7, 'opt-awaiting-push'), bodyTo(`Scope of card 7.\n${waitingLine(7, H7, ['body.md', 'screenshot-1.png'])}`), holdRemoved(5001)]],
  ];
  const commentMoved = 'a comment was added, edited or removed';
  /** @type {UndoRow[]} */
  const movedRows = [
    ['M1 park, then Ready', 7, 'park', null, set(7, { status: 'Ready' }), 'card 7 moved since it was put aside: it is now in Ready'],
    ['M2 park, then off the board', 7, 'park', null, set(7, { offBoard: true }), 'card 7 moved since it was put aside: it is no longer on the board'],
    ['M3 keep, then In progress', 54, 'keep', null, set(54, { status: 'In progress' }), 'card 54 moved since it was accepted: it is now in In progress'],
    ['M4 drop, then Backlog', 55, 'drop', null, set(55, { status: 'Backlog' }), 'card 55 moved since it was rejected: it is now in Backlog'],
    ['M5 drop, then reopened', 55, 'drop', null, set(55, { closed: false }), 'card 55 moved since it was rejected: it was reopened'],
    ['M6 keep, the title edited during the action', 54, 'keep', during('edit', set(54, { title: 'A scoped suggestion, renamed' })), null,
      'card 54 moved since it was accepted: its title was edited'],
    ['M7 park, then a comment', 7, 'park', null, (model) => { model.cards[7].comments.push(comment(7, 5100, 'Still there?')); },
      `card 7 moved since it was put aside: ${commentMoved}`],
    ['M8 park, a comment posted during the action', 7, 'park', during('comment', (model) => { model.cards[7].comments.push(comment(7, 5100, 'Me too.', 'someone')); }), null,
      `card 7 moved since it was put aside: ${commentMoved}`],
    ['M9 keep, then the body edited', 54, 'keep', null, set(54, { body: `${SCOPED}Edited after the answer.` }), 'card 54 moved since it was accepted: its text was edited'],
    ['M10 park, then the replaced revision edited', 7, 'park', null, (model) => { /** @type {string[]} */ (model.cards[7].history)[1] = 'Something else.'; },
      'card 7 moved since it was put aside: its text was edited'],
    ['M11 drop from Ready, then Ready removed from the board', 55, 'drop', set(55, { status: 'Ready' }), (model) => { model.removedColumn = 'Ready'; },
      `unknown Status "Ready" — valid options: ${STATUS_OPTIONS.filter((name) => name !== 'Ready').join(', ')}`],
    ['M12 park, then the hold reposted word for word by another account', 7, 'park', null,
      (model) => { const [hold] = model.cards[7].comments.splice(-1); model.cards[7].comments.push(comment(7, 5101, hold.body, 'someone')); },
      `card 7 moved since it was put aside: ${commentMoved}`],
    ['M13 park, then the hold edited', 7, 'park', null, (model) => { /** @type {ModelComment} */ (model.cards[7].comments.at(-1)).lastEditedAt = '2026-11-09T10:00:00Z'; },
      `card 7 moved since it was put aside: ${commentMoved}`],
    ['M14 park past one page, then an unreadable hold address', 7, 'park', pastOnePage, (model) => {
      // @ts-expect-error a null hold address, set on purpose to prove the card read refuses it
      /** @type {ModelComment} */ (model.cards[7].comments.at(-1)).url = null;
    },
      `unreadable card read for card 7 in ${BOARD_SLUG}`],
    ['M15 park past one page, then a later page answered for another repository', 7, 'park', pastOnePage, (model) => { model.foreignLaterPage = true; },
      `the card read answered for repository "R_other", not origin's ${BOARD_SLUG}`],
  ];
  /** @param {ModelCard} card */
  const cardState = ({ status, closed, title, body, comments }) => structuredClone({ status, closed, title, body, comments });
  const observed = [];
  const expected = [];
  for (const [row, number, action, before, after, outcome] of [...controls, ...movedRows]) {
    const model = actModel();
    model.cards[number].closed = false;
    before?.(model);
    const snapshot = cardState(model.cards[number]);
    const acted = await acting(model, { card: number, action, version: (await versionsOf(model)).get(number) });
    after?.(model);
    const { writes, refused } = await undoing(model, { card: number, action, record: recordOf(acted.logged) });
    if (Array.isArray(outcome)) {
      observed.push({ row, acted: acted.refused, refused, writes, card: cardState(model.cards[number]) });
      expected.push({ row, acted: undefined, refused: undefined, writes: outcome, card: snapshot });
    } else {
      observed.push({ row, acted: acted.refused, refused, writes });
      expected.push({ row, acted: undefined, refused: outcome, writes: [] });
    }
  }
  assert.deepEqual(observed, expected);
});

// What the entry prints for any argument shape it refuses.
const READER_USAGE = 'usage: node scripts/owner-queue.mjs [act --card=<n> --action=<park|answer|keep|drop|pick> --version=<v> [--reply=<text>] [--proposal=<k>] [--project=<name> --clone=<path>] | relay --card=<key> --version=<v> --reply=<text> [--project=<name> --clone=<path>] | undo --card=<n> --action=<park|keep|drop> --record=<json> [--project=<name> --clone=<path>] | move --card=<n> --move=<ready|backlog|up|place> --version=<v> [--to=<k>] [--project=<name> --clone=<path>] | show-first --card=<n> --state=<on|off> [--head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...]] [--project=<name> --clone=<path>] | approve-deferral --card=<n> --head=<40 lowercase hex> --review=<64 lowercase hex> --pull=<url> [--project=<name> --clone=<path>]]';

test('ANTI-REGRESSION: Undo refuses a record the panel did not write and any other request shape, before any read', async () => {
  const hex = (digit) => digit.repeat(64);
  const park = { column: 'Awaiting push', open: true, title: 'A built merge', body: hex('a'), comments: hex('b') };
  const keep = { column: 'Backlog', open: true, title: 'Proposed: A scoped suggestion', body: hex('c'), comments: hex('d') };
  const drop = { column: 'Backlog', open: true, title: 'Proposed: An unscoped suggestion', body: hex('e'), comments: hex('f') };
  const noComments = { ...park };
  delete noComments.comments;
  const notWritten = 'the undo record is not one the queue panel wrote';
  // Each row: the request, a change to the model, and the line Undo refuses with.
  /** @type {[string, { card: number | string, action: string, record: string }, (Edit | null)?, (string | undefined)?][]} */
  const rows = [
    ['record {', { card: 7, action: 'park', record: '{' }, null, notWritten],
    ['record []', { card: 7, action: 'park', record: '[]' }, null, notWritten],
    ['record null', { card: 7, action: 'park', record: 'null' }, null, notWritten],
    ['a record missing comments', { card: 7, action: 'park', record: JSON.stringify(noComments) }, null, notWritten],
    ['a record with an extra from', { card: 7, action: 'park', record: JSON.stringify({ ...park, from: 'elsewhere' }) }, null, notWritten],
    ['open yes', { card: 7, action: 'park', record: JSON.stringify({ ...park, open: 'yes' }) }, null, notWritten],
    ['a park record in Backlog', { card: 7, action: 'park', record: JSON.stringify({ ...park, column: 'Backlog' }) }, null, notWritten],
    ['a keep record without Proposed', { card: 54, action: 'keep', record: JSON.stringify({ ...keep, title: 'A scoped suggestion' }) }, null, notWritten],
    ['a drop record in Done', { card: 55, action: 'drop', record: JSON.stringify({ ...drop, column: 'Done' }) }, null, notWritten],
    ['a drop record without Proposed', { card: 55, action: 'drop', record: JSON.stringify({ ...drop, title: 'An unscoped suggestion' }) }, null, notWritten],
    ['a body of 64 X', { card: 7, action: 'park', record: JSON.stringify({ ...park, body: 'X'.repeat(64) }) }, null, notWritten],
    ['action answer', { card: 7, action: 'answer', record: JSON.stringify(park) }, null, '"answer" has no Undo: correct it in chat'],
    ['card 0', { card: 0, action: 'park', record: JSON.stringify(park) }, null, '0 is not a card number'],
    ['card "7"', { card: '7', action: 'park', record: JSON.stringify(park) }, null, '"7" is not a card number'],
  ];
  // The login row's line is the one `act` refuses an unreadable login with.
  const unread = actModel();
  unread.login = null;
  const actRefusal = (await acting(unread, { card: 7, action: 'park', version: hex('c') })).refused;
  assert.match(String(actRefusal), new RegExp(`^${UNREAD_LOGIN}`));
  rows.push(['login unreadable', { card: 7, action: 'park', record: JSON.stringify(park) }, (model) => { model.login = null; }, actRefusal]);
  const observed = [];
  for (const [row, request, change] of rows) {
    const model = actModel();
    change?.(model);
    const { calls, refused } = await undoing(model, request);
    observed.push({ row, calls: calls.length, refused });
  }
  assert.deepEqual(observed, rows.map(([row, , , refused]) => ({ row, calls: 0, refused })));

  // The entry refuses any other argument shape with its usage, before any read.
  const shapes = [
    ['undo'],
    ['undo', '--card=7', '--action=park'],
    ['undo', '--card=7', '--action=answer', '--record={}'],
    ['undo', '--card=0', '--action=park', '--record={}'],
    ['undo', '--card=7', '--action=park', '--record={}', `--version=${'c'.repeat(64)}`],
  ];
  const entered = shapes.map((args) => {
    const logged = [];
    const errors = [];
    const code = readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    return { args, code, errors, logged };
  });
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, errors: [READER_USAGE], logged: [] })));
});

// A board for the move tests, listed in `order`: card 31 in Backlog; Ready holding 32, the suggestion 33, 34 and 35, so
// the build order ranks 32, 34 and 35; then 36 in progress, 37 with no column and the suggestion 38 in Backlog.
function moveModel() {
  const entry = (title, status) => ({ title, status, body: `Scope: ${title}.`, comments: [] });
  return {
    login: 'owner',
    heads: {},
    dirty: [],
    files: {},
    order: [31, 32, 33, 34, 35, 36, 37, 38],
    cards: {
      31: entry('A backlog card', 'Backlog'),
      32: entry('The first card to build', 'Ready'),
      33: entry('Proposed: A suggestion in Ready', 'Ready'),
      34: entry('The second card to build', 'Ready'),
      35: entry('The third card to build', 'Ready'),
      36: entry('A card in progress', 'In progress'),
      37: entry('A card with no column', null),
      38: entry('Proposed: A suggestion in Backlog', 'Backlog'),
    },
  };
}

// The move board read back with a card GitHub's listing left out: card 40, in Ready, which the issue walk finds.
function omittedModel() {
  const model = moveModel();
  model.cards[40] = { title: 'An omitted card', status: 'Ready', body: 'Scope: An omitted card.', comments: [] };
  model.issues = [issuesPage([...model.order, 40].map((number) => walkedIssue(number, [membership(`PVTI_${number}`)])))];
  model.items = [hydratedItem({ id: 'PVTI_40', content: { __typename: 'Issue', number: 40, title: 'An omitted card' }, status: 'Ready', routing: 'Platform' })];
  return model;
}

// Card `number` as the model's board read draws it, or undefined where the read has no board or no such card.
const boardCard = async (model, number) => (await collectModel(model)).document.board?.cards.find((entry) => entry.card === number);

// The cards of the model's Ready column, read back in board order.
const readyCards = async (model) => (await collectModel(model)).document.board.cards.filter((entry) => entry.column === 'Ready').map((entry) => entry.card);

// The writes a move makes, as `actExec` records them: card `number`'s Status set to `column`, and its position write
// after card `after`'s item, or first where `after` is null.
const statusWrite = (number, column) => ({ args: ['project', 'item-edit', '--id', `PVTI_${number}`, '--project-id', 'PVT_act', '--field-id', 'PVTSSF_status', '--single-select-option-id', optionId(column)] });
const positionWrite = (number, after) => ({ position: { item: `PVTI_${number}`, after: after === null ? null : `PVTI_${after}` } });

// `moveOnBoard` over the model as `acting` runs `act`, with the version the model's board read drew for the card unless
// the request names one, and `change` made to the model after that read: its writes, the lines it logged, and the line
// it refused with where it refused. A TypeError is a defect of the code under test, never a refusal, so it fails the
// test as itself.
/**
 * @param {Model} model
 * @param {{ card: number | string, move: string, version?: string, to?: number }} request
 * @param {{ change?: Edit }} [options]
 */
async function moving(model, request, { change } = {}) {
  const version = 'version' in request ? request.version : (await boardCard(model, request.card))?.version;
  change?.(model);
  const { exec, writes } = actExec(model);
  const logged = [];
  try {
    await moveOnBoard({ ...modelReaders(model), executor: exec, login: model.login, output: { log: (line) => logged.push(line), error: () => {} }, ...request, version });
    return { writes, logged };
  } catch (error) {
    if (error instanceof TypeError) throw error;
    return { writes, logged, refused: /** @type {Error} */ (error).message };
  }
}

// The writes list records each write as it is made, so its order is the order the Status write met the position write in.
test('Move to Ready places the card after the last ranked Ready card, then writes Ready', async () => {
  const observed = [];
  for (const number of [31, 37]) {
    const model = moveModel();
    const { writes, logged, refused } = await moving(model, { card: number, move: 'ready' });
    observed.push({ number, writes, refused, last: logged.at(-1), ready: await readyCards(model) });
  }
  assert.deepEqual(observed, [31, 37].map((number) => ({
    number, writes: [positionWrite(number, 35), statusWrite(number, 'Ready')], refused: undefined, last: `owner-queue: card ${number}: ready written`, ready: [32, 33, 34, 35, number],
  })));
});

test('the first card moved to an empty build order makes no position write', async () => {
  const model = moveModel();
  for (const number of [32, 33, 34, 35]) model.cards[number].status = 'Backlog';

  const { writes, logged, refused } = await moving(model, { card: 31, move: 'ready' });

  assert.deepEqual({ writes, refused, last: logged.at(-1), ready: await readyCards(model) },
    { writes: [statusWrite(31, 'Ready')], refused: undefined, last: 'owner-queue: card 31: ready written', ready: [31] });
});

test('Back to Backlog writes Backlog and makes no position write', async () => {
  const model = moveModel();

  const { writes, logged, refused } = await moving(model, { card: 34, move: 'backlog' });

  assert.deepEqual({ writes, refused, last: logged.at(-1), ready: await readyCards(model) },
    { writes: [statusWrite(34, 'Backlog')], refused: undefined, last: 'owner-queue: card 34: backlog written', ready: [32, 33, 35] });
});

test('Move up places the card after the card two ranks above it, and first from rank 2', async () => {
  // Each row: the card moved up, the card it is placed after (null for first) and the Ready column read back.
  /** @type {[number, number | null, number[]][]} */
  const rows = [[35, 32, [32, 35, 33, 34]], [34, null, [34, 32, 33, 35]]];
  const observed = [];
  for (const [number] of rows) {
    const model = moveModel();
    const { writes, logged, refused } = await moving(model, { card: number, move: 'up' });
    observed.push({ number, writes, refused, last: logged.at(-1), ready: await readyCards(model) });
  }
  assert.deepEqual(observed, rows.map(([number, after, ready]) => ({
    number, writes: [positionWrite(number, after)], refused: undefined, last: `owner-queue: card ${number}: up written`, ready,
  })));
});

test('a place move puts a Ready card at the place it names in the build order, place 1 first', async () => {
  // Each row: the card, the place it takes, the card it is placed after (null for first) and the Ready column read back.
  /** @type {[number, number, number | null, number[]][]} */
  const rows = [[32, 3, 35, [33, 34, 35, 32]], [35, 1, null, [35, 32, 33, 34]], [32, 2, 34, [33, 34, 32, 35]], [35, 2, 32, [32, 35, 33, 34]]];
  const observed = [];
  for (const [number, to] of rows) {
    const model = moveModel();
    const { writes, logged, refused } = await moving(model, { card: number, move: 'place', to });
    observed.push({ number, to, writes, refused, last: logged.at(-1), ready: await readyCards(model) });
  }
  assert.deepEqual(observed, rows.map(([number, to, after, ready]) => ({
    number, to, writes: [positionWrite(number, after)], refused: undefined, last: `owner-queue: card ${number}: place written`, ready,
  })));
});

test('the build order ranks only cards whose titles are not proposals', async () => {
  // Ready lists the suggestion 33, then 32 and 34, then the suggestion 39: the build order is 32, then 34.
  const ranked = () => {
    const model = moveModel();
    /** @type {Record<number, ModelCard>} */
    const cards = Object.fromEntries(Object.entries(model.cards).filter(([number]) => number !== '35'));
    cards[39] = { title: 'Proposed: A late suggestion', status: 'Ready', body: 'Scope: A late suggestion.', comments: [] };
    return { ...model, cards, order: [31, 33, 32, 34, 39, 36, 37, 38] };
  };
  // Each row: the request, its writes, and the words its refusal holds where it refuses.
  /** @type {[string, { card: number, move: string }, object[], string?][]} */
  const rows = [
    ['up from rank 1 behind a suggestion', { card: 32, move: 'up' }, [], 'first in the build order already'],
    ['up from rank 2', { card: 34, move: 'up' }, [positionWrite(34, null)]],
    ['ready after the last ranked card', { card: 31, move: 'ready' }, [positionWrite(31, 34), statusWrite(31, 'Ready')]],
  ];
  const observed = [];
  for (const [row, request, , words] of rows) {
    const { writes, refused } = await moving(ranked(), request);
    observed.push({ row, writes, refused: words !== undefined && refused?.includes(words) && !/[\r\n]/.test(refused) ? words : refused });
  }
  assert.deepEqual(observed, rows.map(([row, , writes, words]) => ({ row, writes, refused: words })));
});

test('ANTI-REGRESSION: a board move writes nothing where the card, details, version, column, proposal, order or rank refuses it', async () => {
  const hex = 'a'.repeat(64);
  const { orderUnread } = (await collectModel(omittedModel())).document.board;
  assert.match(String(orderUnread), /^GitHub's project listing left out 1 card/);
  // A refusal the plan words only in part is one line holding `includes`; ONE_LINE is any one line naming no fixture
  // failure.
  const ONE_LINE = { includes: '' };
  const refusedAs = (message, expected) => (typeof expected === 'string' || typeof message !== 'string' || message === ''
    || /[\r\n]/.test(message) || /^unexpected /.test(message) || !message.includes(expected.includes) ? message : expected);
  const unreadOrder = { includes: `the build order was not read: ${orderUnread}` };
  // Each row: the request, the model it runs on, a change made after the panel drew the board, and the line it
  // refuses with.
  const rows = [
    { row: 'card 0', request: { card: 0, move: 'ready', version: hex }, refused: ONE_LINE },
    { row: 'move down', request: { card: 31, move: 'down' }, refused: ONE_LINE },
    { row: 'an empty board', request: { card: 31, move: 'ready' }, change: (model) => { model.cards = {}; model.order = []; }, refused: 'card 31 is not on the board now: refresh the queue' },
    { row: 'a board that cannot be read', request: { card: 31, move: 'ready' }, change: (model) => { model.boardFails = 'gh: board listing failed'; }, refused: 'the board was not read: gh: board listing failed' },
    { row: 'a card not on the board', request: { card: 99, move: 'ready', version: hex }, refused: 'card 99 is not on the board now: refresh the queue' },
    { row: 'a card whose details were not read', request: { card: 31, move: 'ready' }, change: (model) => { model.cards[31].body = null; },
      refused: 'the details of card 31 were not read: malformed detail: body' },
    { row: 'a card changed since it was drawn', request: { card: 31, move: 'ready' }, change: (model) => { model.cards[31].title = 'A renamed backlog card'; },
      refused: 'card 31 changed since the panel drew it: refresh the queue' },
    { row: 'ready from In progress', request: { card: 36, move: 'ready' }, refused: ONE_LINE },
    { row: 'ready on a suggestion', request: { card: 38, move: 'ready' }, refused: { includes: 'accept it first' } },
    { row: 'ready with the build order unread', request: { card: 31, move: 'ready' }, model: omittedModel, refused: unreadOrder },
    { row: 'backlog from Backlog', request: { card: 31, move: 'backlog' }, refused: ONE_LINE },
    { row: 'up from Backlog', request: { card: 31, move: 'up' }, refused: ONE_LINE },
    { row: 'up on a suggestion in Ready', request: { card: 33, move: 'up' }, refused: ONE_LINE },
    { row: 'up with the build order unread', request: { card: 34, move: 'up' }, model: omittedModel, refused: unreadOrder },
    { row: 'up from rank 1', request: { card: 32, move: 'up' }, refused: { includes: 'first in the build order already' } },
    { row: 'place from Backlog', request: { card: 31, move: 'place', to: 1 }, refused: ONE_LINE },
    { row: 'place on a suggestion in Ready', request: { card: 33, move: 'place', to: 1 }, refused: ONE_LINE },
    { row: 'place with the build order unread', request: { card: 34, move: 'place', to: 1 }, model: omittedModel, refused: unreadOrder },
    { row: 'place at its own place', request: { card: 34, move: 'place', to: 2 }, refused: 'card 34 is at place 2 already' },
    { row: 'place past the last', request: { card: 32, move: 'place', to: 4 }, refused: 'card 32 cannot take place 4: the build order ends at place 3' },
    { row: 'place 0', request: { card: 32, move: 'place', to: 0 }, refused: '0 is not a place in the build order' },
  ];
  const observed = [];
  for (const { row, request, model = moveModel, change, refused: expected } of rows) {
    const { writes, refused } = await moving(model(), request, { change });
    observed.push({ row, writes, refused: refusedAs(refused, expected) });
  }
  assert.deepEqual(observed, rows.map(({ row, refused }) => ({ row, writes: [], refused })));
});

test('a Move to Ready whose placement fails writes no Status and names the card as not moved', async () => {
  const model = moveModel();
  model.positionReply = { data: {} };

  const { writes, logged, refused } = await moving(model, { card: 31, move: 'ready' });

  assert.deepEqual({ writes, refused, written: logged.includes('owner-queue: card 31: ready written') }, {
    writes: [positionWrite(31, 35)],
    refused: 'card 31 was not moved to Ready: its place last in the build order could not be set: position write GraphQL response has no updateProjectV2ItemPosition object',
    written: false,
  });
});

// new behaviour: card #326, review repair R1. Oracle: card AC4 and both reviews' failure scenarios. A Done card is never
// shown, so a closed Done card GitHub's listing leaves out, which the recently updated walk would recover, or a Done card
// whose content does not resolve changes nothing the panel drew: an unchanged card's drawn version still holds when a
// write reads the queue again, and the write reaches GitHub.
test('a write route reads the same Done-filtered board the collection drew, so an omitted or unresolved Done card does not stale an unchanged card', async () => {
  const finished = { id: 'PVTI_99', content: { __typename: 'Issue', number: 99, title: 'A finished card', state: 'CLOSED' }, status: 'Done' };
  // Each scene's Done card: `recent` is the recently updated walk and `unresolved` a node only the listing without the
  // Done filter carries; `items` is the model's item hydration.
  const scenes = {
    omitted: { recent: [issuesPage([walkedIssue(99, [membership('PVTI_99', { status: { name: 'Done' } })])])], items: [hydratedItem(finished)] },
    unresolved: { unresolved: leanNode({ id: 'PVTI_98', content: null, status: 'Done' }) },
  };
  // The model's executor with the scene's Done card added, and the writes it records.
  const sceneExec = (/** @type {Model} */ model, /** @type {{ recent?: unknown, unresolved?: unknown }} */ { recent, unresolved }) => {
    const { exec, writes } = actExec(model);
    const executor = (/** @type {string[]} */ args) => {
      const kind = boardRequestKind(args);
      if (kind === 'closedIssues' && recent !== undefined) return JSON.stringify(recent);
      const reply = exec(args);
      if (kind !== 'board' || unresolved === undefined || args.some((arg) => arg.includes('-status:Done'))) return reply;
      const pages = JSON.parse(reply);
      const { items } = pages[0].data[BOARD_OWNER_TYPE].projectV2;
      items.nodes.push(unresolved);
      items.totalCount += 1;
      return JSON.stringify(pages);
    };
    return { executor, writes };
  };
  const observed = {};
  for (const [scene, done] of Object.entries(scenes)) {
    const entry = (title, status) => ({ title, status, body: `Scope: ${title}.`, comments: [] });
    /** @type {Model} */
    const model = { login: 'owner', heads: {}, dirty: [], files: {}, items: done.items, cards: {
      31: entry('An unchanged ready card', 'Ready'),
      38: entry('Proposed: A suggestion in Backlog', 'Backlog'),
      99: { ...entry('A finished card', 'Done'), closed: true },
    } };
    const readers = (executor) => ({ ...modelReaders(model), executor, login: 'owner', hostname: HOST, output: QUIET });
    const drawn = await collect(readers(sceneExec(model, done).executor));
    const cardVersion = drawn.board?.cards.find((shownCard) => shownCard.card === 31)?.version;
    const itemVersion = drawn.items.find((item) => item.card === 38)?.version;
    assert.ok(cardVersion !== undefined && itemVersion !== undefined, `${scene}: the panel drew card 31 and item 38`);
    const outcome = async (write) => {
      const { executor, writes } = sceneExec(model, done);
      try {
        await write(readers(executor));
        return { writes, refused: undefined };
      } catch (error) {
        if (error instanceof TypeError) throw error;
        return { writes, refused: /** @type {Error} */ (error).message };
      }
    };
    observed[scene] = {
      moved: await outcome((written) => moveOnBoard({ ...written, card: 31, move: 'backlog', version: cardVersion })),
      dropped: await outcome((written) => act({ ...written, card: 38, action: 'drop', version: itemVersion })),
    };
  }

  const accepted = {
    moved: { writes: [statusWrite(31, 'Backlog')], refused: undefined },
    dropped: { writes: [{ args: ['issue', 'close', '38', '--repo', BOARD_SLUG, '--reason', 'not planned'] }, statusWrite(38, 'Done')], refused: undefined },
  };
  assert.deepEqual(observed, { omitted: accepted, unresolved: accepted });
});

test('the move command refuses any other argument shape with exit 2 before any read', () => {
  const hex = 'c'.repeat(64);
  const shapes = [
    ['move'],
    ['move', '--card=31', '--move=ready'],
    ['move', '--card=0', '--move=ready', `--version=${hex}`],
    ['move', '--card=31', '--move=down', `--version=${hex}`],
    ['move', '--card=31', '--move=ready', `--version=${'C'.repeat(64)}`],
    ['move', '--card=31', '--move=ready', `--version=${'c'.repeat(63)}`],
    ['move', '--card=31', '--move=ready', `--version=${hex}`, '--reply=yes'],
    ['move', '--card=31', '--move=ready', `--version=${hex}`, 'extra'],
    ['move', '--card=32', '--move=place', `--version=${hex}`],
    ['move', '--card=32', '--move=place', `--version=${hex}`, '--to=0'],
    ['move', '--card=32', '--move=place', `--version=${hex}`, '--to=two'],
    ['move', '--card=32', '--move=up', `--version=${hex}`, '--to=1'],
  ];
  const entered = shapes.map((args) => {
    const logged = [];
    const errors = [];
    const code = readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    return { args, code, errors, logged };
  });
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, errors: [READER_USAGE], logged: [] })));
});

// The move board with an In review card, 41, and an Awaiting push card, 42, added.
function showFirstModel() {
  const model = moveModel();
  const entry = (title, status) => ({ title, status, body: `Scope: ${title}.`, comments: [] });
  Object.assign(model.cards, { 41: entry('A card in review', 'In review'), 42: entry('A card awaiting its push', 'Awaiting push') });
  model.order.push(41, 42);
  return model;
}

// The label write `gh` is asked for to set or remove card `number`'s marker, as `actExec` records it.
const labelWrite = (number, flag) => ({ args: ['issue', 'edit', String(number), '--repo', BOARD_SLUG, flag, 'show-me-first'] });

// `markShowFirst` over the model as `moving` runs `moveOnBoard`, with `change` made to the model first and, where
// `failing` is given, every label write failing with that text: its writes, the lines it logged and the line it refused
// with where it refused. A TypeError is a defect of the code under test, never a refusal, so it fails the test as itself.
/**
 * @param {Model} model
 * @param {{ card: number | string, state: string }} request
 * @param {{ change?: Edit, failing?: string }} [options]
 */
function marking(model, request, { change, failing } = {}) {
  change?.(model);
  const { exec, writes } = actExec(model);
  const executor = failing === undefined ? exec : (args) => {
    if (args[0] === 'issue' && args[1] === 'edit') throw new Error(failing);
    return exec(args);
  };
  const logged = [];
  try {
    markShowFirst({ ...modelReaders(model), executor, login: model.login, output: { log: (line) => logged.push(line), error: () => {} }, ...request });
    return { writes, logged };
  } catch (error) {
    if (error instanceof TypeError) throw error;
    return { writes, logged, refused: /** @type {Error} */ (error).message };
  }
}

test('ANTI-REGRESSION: show-first writes only where the card is in Ready, In progress, In review or Awaiting push', () => {
  const ADD = '--add-label';
  const REMOVE = '--remove-label';
  const MARKER = 'show-me-first';
  // Each row: the request, the labels its card holds first, a change made to the model, the writes it makes, the last
  // line it logs or the line it refuses with, and the labels the card holds after.
  const rows = [
    { row: 'on in Ready', request: { card: 32, state: 'on' }, writes: [labelWrite(32, ADD)], last: 'owner-queue: card 32: show-me-first on written', after: [MARKER] },
    { row: 'on in In progress', request: { card: 36, state: 'on' }, writes: [labelWrite(36, ADD)], last: 'owner-queue: card 36: show-me-first on written', after: [MARKER] },
    { row: 'on in In review', request: { card: 41, state: 'on' }, writes: [labelWrite(41, ADD)], last: 'owner-queue: card 41: show-me-first on written', after: [MARKER] },
    { row: 'on in Awaiting push', request: { card: 42, state: 'on' }, writes: [labelWrite(42, ADD)], last: 'owner-queue: card 42: show-me-first on written', after: [MARKER] },
    { row: 'on beside another label', request: { card: 32, state: 'on' }, labels: ['bug'], writes: [labelWrite(32, ADD)], last: 'owner-queue: card 32: show-me-first on written', after: ['bug', MARKER] },
    { row: 'off in Ready', request: { card: 34, state: 'off' }, labels: [MARKER], writes: [labelWrite(34, REMOVE)], last: 'owner-queue: card 34: show-me-first off written', after: [] },
    { row: 'off on a case variant, keeping another label', request: { card: 35, state: 'off' }, labels: ['Show-Me-First', 'bug'], writes: [labelWrite(35, REMOVE)], last: 'owner-queue: card 35: show-me-first off written', after: ['bug'] },
    { row: 'on where it is on already', request: { card: 34, state: 'on' }, labels: [MARKER], last: 'owner-queue: card 34: show-me-first already on', after: [MARKER] },
    { row: 'on where a case variant with spaces is on already', request: { card: 34, state: 'on' }, labels: [' Show-Me-First '], last: 'owner-queue: card 34: show-me-first already on', after: [' Show-Me-First '] },
    { row: 'off where it is off already', request: { card: 32, state: 'off' }, last: 'owner-queue: card 32: show-me-first already off', after: [] },
    { row: 'card 0', request: { card: 0, state: 'on' }, refused: '0 is not a card number' },
    { row: 'card "32"', request: { card: '32', state: 'on' }, refused: '"32" is not a card number' },
    { row: 'state toggle', request: { card: 32, state: 'toggle' }, refused: '"toggle" is not a Show me first state' },
    { row: 'an empty board', request: { card: 32, state: 'on' }, change: (model) => { model.cards = {}; model.order = []; }, refused: 'card 32 is not on the board now: refresh the queue' },
    { row: 'a board that cannot be read', request: { card: 32, state: 'on' }, change: (model) => { model.boardFails = 'gh: board listing failed'; }, refused: 'the board was not read: gh: board listing failed' },
    { row: 'a card not on the board', request: { card: 99, state: 'on' }, refused: 'card 99 is not on the board now: refresh the queue' },
    { row: 'a suggestion in Ready', request: { card: 33, state: 'on' }, refused: 'card 33 is a suggestion: accept it first' },
    { row: 'a suggestion in Backlog', request: { card: 38, state: 'off' }, refused: 'card 38 is a suggestion: accept it first' },
    { row: 'Backlog', request: { card: 31, state: 'on' }, refused: 'card 31 is in Backlog, not Ready, In progress, In review or Awaiting push' },
    { row: 'no column', request: { card: 37, state: 'off' }, refused: 'card 37 is in no column, not Ready, In progress, In review or Awaiting push' },
    { row: 'labels that are not text', request: { card: 32, state: 'on' }, labels: [7], refused: 'the labels of card 32 were not read: unreadable labels on card 32' },
    { row: 'Backlog with labels that are not text', request: { card: 31, state: 'off' }, labels: [7], refused: 'card 31 is in Backlog, not Ready, In progress, In review or Awaiting push' },
  ];
  const observed = [];
  for (const { row, request, labels = [], change } of rows) {
    const model = showFirstModel();
    if (model.cards[request.card]) model.cards[request.card].labels = labels;
    const { writes, logged, refused } = marking(model, request, { change });
    observed.push({ row, writes, refused, last: logged.at(-1), labels: model.cards[request.card]?.labels ?? [] });
  }
  assert.deepEqual(observed, rows.map(({ row, writes = [], refused, last, labels = [], after = labels }) => ({
    row, writes, refused, last, labels: after,
  })));

  // A label write that fails names the card and its cause, with the one-time fix where the label may be missing, and
  // leaves the card as it was.
  const failed = ['on', 'off'].map((state) => {
    const model = showFirstModel();
    model.cards[32].labels = state === 'on' ? [] : [MARKER];
    const { writes, refused } = marking(model, { card: 32, state }, { failing: 'label not found' });
    return { state, writes, refused, labels: model.cards[32].labels };
  });
  assert.deepEqual(failed, [
    { state: 'on', writes: [], labels: [],
      refused: 'card 32: show-me-first was not turned on: label not found; where this repository has no show-me-first label, create it once with gh label create show-me-first' },
    { state: 'off', writes: [], labels: [MARKER], refused: 'card 32: show-me-first was not turned off: label not found' },
  ]);
});

test('a card switched on while it is built is held at its merge by show-me-first, and switched off is not', async () => {
  const model = Object.assign(actModel(), { settingText: '{"version":1,"waitForOwner":"when-needed"}' });
  // Card 8 is switched while it is in progress, then reaches its merge, where the queue reads whether it waits.
  const atMerge = async (state) => {
    model.cards[8].status = 'In progress';
    const { writes, refused } = marking(model, { card: 8, state });
    model.cards[8].status = 'Awaiting push';
    const merge = (await collectModel(model)).document.items.find((item) => item.card === 8 && item.category === 'merge');
    return { writes: writes.length, refused, reason: merge.reason };
  };

  assert.deepEqual([await atMerge('on'), await atMerge('off')], [
    { writes: 1, refused: undefined, reason: 'show-me-first' },
    { writes: 1, refused: undefined, reason: undefined },
  ]);
});

test('the show-first command refuses any other argument shape with exit 2 before any read', () => {
  const shapes = [
    ['show-first'],
    ['show-first', '--card=32'],
    ['show-first', '--state=on'],
    ['show-first', '--card=0', '--state=on'],
    ['show-first', '--card=032', '--state=on'],
    ['show-first', '--card=32', '--state=ON'],
    ['show-first', '--card=32', '--state=toggle'],
    ['show-first', '--card=32', '--state=on', `--version=${'c'.repeat(64)}`],
    ['show-first', '--card=32', '--state=on', '--reply=yes'],
    ['show-first', '--card=32', '--state=on', 'extra'],
    ['relay', `--version=${'c'.repeat(64)}`, '--reply=yes'],
    ['relay', '--card=ENG-7', `--version=${'c'.repeat(64)}`, '--reply=yes'],
    ['relay', '--card=32', '--reply=yes'],
    ['relay', '--card=32', `--version=${'c'.repeat(64)}`, '--reply=yes', 'extra'],
  ];
  const entered = shapes.map((args) => {
    const logged = [];
    const errors = [];
    const code = readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    return { args, code, errors, logged };
  });
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, errors: [READER_USAGE], logged: [] })));
});

// A real repository whose job/7 worktree holds a clean saved write-up at its head, so the version a release names is
// read from real git and real files: `head` and `identity` are that version, `gh` is card 7's board in Awaiting push
// holding the marker, and `saveWriteUp` saves the write-up for the worktree's head at that time. `released` says whether
// the worktree is at that version now.
function releaseRepository(t) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-release-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const repository = join(folder, 'repository');
  realGit(folder, 'init', '-q', '-b', 'main', repository);
  realGit(repository, 'remote', 'add', 'origin', `https://github.com/${BOARD_SLUG}.git`);
  mkdirSync(join(repository, '.agents'));
  writeFileSync(join(repository, '.gitignore'), '.claude/worklog/\n');
  writeFileSync(join(repository, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"waitForOwner":"when-needed"}');
  realGit(repository, 'add', '--', '.gitignore', '.agents/factory-settings.json');
  realGit(repository, 'commit', '-qm', 'settings');
  realGit(repository, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const worktree = join(folder, 'job-7');
  realGit(repository, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  const head = realGit(worktree, 'rev-parse', 'HEAD');
  const review = (at) => join(worktree, '.claude', 'worklog', `job_7-review-${at}`);
  const saveWriteUp = (decision) => {
    const at = realGit(worktree, 'rev-parse', 'HEAD');
    mkdirSync(review(at), { recursive: true });
    writeFileSync(join(review(at), 'body.md'), writeUp(decision, 'No visual change.'));
    return join(review(at), 'body.md');
  };
  const decision = 'Card 7 ships the release.';
  const identity = realGit(worktree, 'hash-object', '--no-filters', '--', saveWriteUp(decision));
  const model = { login: 'owner', heads: {}, dirty: [], files: {}, cards: {
    7: { title: 'A held merge', status: 'Awaiting push', body: 'Scope of card 7.', labels: ['show-me-first'],
      comments: [comment(7, 3007, `Claim: ${hostname()}, Claude Code, 2026-11-02T09:00Z`)] },
  } };
  // The ways the job moves on from the released version: a new commit with the same saved files, the same head with
  // another write-up, an untracked file, no write-up at all, and a column the queue holds no merge item for; `back`
  // saves the released write-up again.
  const moves = {
    head: () => {
      realGit(worktree, 'commit', '-q', '--allow-empty', '-m', 'later');
      saveWriteUp(decision);
    },
    writeUp: () => saveWriteUp('Card 7 ships another release.'),
    dirty: () => writeFileSync(join(worktree, 'notes.md'), 'unsaved\n'),
    gone: () => rmSync(review(head), { recursive: true }),
    back: () => saveWriteUp(decision),
    column: () => {
      model.cards[7].status = 'In progress';
    },
    headAndColumn: () => {
      moves.head();
      model.cards[7].status = 'Backlog';
    },
  };
  const released = () => realGit(worktree, 'rev-parse', 'HEAD') === head && realGit(worktree, 'status', '--porcelain', '--untracked-files=normal') === ''
    && realGit(worktree, 'hash-object', '--no-filters', '--', join(review(head), 'body.md')) === identity;
  return { repository, head, identity, model, moves, released };
}

const RELEASE_GH = 'owner-queue-release-gh';

// The script loaded from a toolkit copy of its own while `execFile` is replaced, as gh-exec keeps the `execFile` it
// loads with: each `gh` read it starts is answered in process by `started.answer`, which `releaseRun` sets.
/** @param {import('node:test').TestContext} t */
async function startedReader(t) {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  /** @type {{ answer: (ghArgs: string[]) => string }} */
  const started = { answer: (ghArgs) => assert.fail(`unexpected started gh ${ghArgs.join(' ')}`) };
  const realExecFile = childProcess.execFile;
  childProcess.execFile = /** @type {typeof realExecFile} */ (/** @type {unknown} */ (Object.assign((...args) => Reflect.apply(realExecFile, undefined, args), {
    [promisify.custom]: async (file, argv, options) => (file === RELEASE_GH ? { stdout: started.answer(argv), stderr: '' } : realExecFile[promisify.custom](file, argv, options)),
  })));
  syncBuiltinESMExports();
  try {
    const { main } = await copied.load('owner-queue.mjs');
    return { main, started };
  } finally {
    childProcess.execFile = realExecFile;
    syncBuiltinESMExports();
  }
}

// `args` through the script's own `main` in the scene's repository, `gh` answered in process by the model: its exit, its
// output lines, the label writes attempted in order, the label reads, the gh calls made and the card's labels after.
// `beforeWrite` runs at the second repository read, the write's own, the queue read having made the first. `remove` and
// `add` fail that label write, after it took effect (`landed`) or without it (`lost` for a timeout, `refused`), `during`
// runs inside the removal, and `marker` answers the label read with a failure (`fails`), with more labels to follow and
// no marker among those given (`more`), or with GraphQL errors beside whole labels without the marker (`errors`). `git`
// sees each git call the script makes, with its options and the label writes attempted so far, and answers it, by `next`
// for git's own answer. `reader` is a `startedReader`, for `args` whose `gh` reads are started rather than run in turn.
// Every fake throws at once.
/** @param {ReturnType<typeof releaseRepository>} scene @param {string[]} args @param {{ beforeWrite?: () => void, during?: () => void, remove?: string, add?: string, marker?: string, git?: GitHook, reader?: Awaited<ReturnType<typeof startedReader>> }} [faults] */
async function releaseRun(scene, args, { beforeWrite, during, remove, add, marker, git, reader } = {}) {
  const gh = actExec(scene.model);
  const writes = [];
  let reads = 0;
  let calls = 0;
  let repositoryReads = 0;
  const timeout = () => Object.assign(new Error('spawnSync gh ETIMEDOUT'), { code: 'ETIMEDOUT' });
  const answer = (ghArgs) => {
    calls += 1;
    const query = ghArgs.find((arg) => arg.startsWith('query=')) ?? '';
    if (ghArgs[0] === 'repo' && ++repositoryReads === 2) beforeWrite?.();
    if (query.includes('issue(number: $number)') && query.includes('labels(') && !query.includes('comments(')) {
      reads += 1;
      if (marker === 'fails') throw new Error('gh: HTTP 502');
      const names = marker === 'more' || marker === 'errors' ? [] : scene.model.cards[7].labels;
      return JSON.stringify({ ...(marker === 'errors' && { errors: [{ message: 'Something went wrong' }] }), data: { repository: { id: 'R_act', issue: { number: 7, labels: { pageInfo: { hasNextPage: marker === 'more' }, nodes: names.map((name) => ({ name })) } } } } });
    }
    if (ghArgs[0] !== 'issue' || ghArgs[1] !== 'edit') return gh.exec(ghArgs);
    const flag = ['--remove-label', '--add-label'].find((each) => isDeepStrictEqual(ghArgs, labelWrite(7, each).args));
    writes.push(flag === '--remove-label' ? 'remove' : flag === '--add-label' ? 'add' : ghArgs.join(' '));
    const fault = flag === '--add-label' ? add : remove;
    if (flag === '--remove-label') during?.();
    if (fault === 'lost') throw timeout();
    if (fault === 'refused') throw new Error('gh: Resource not accessible (HTTP 403)');
    const reply = gh.exec(ghArgs);
    if (fault === 'landed') throw timeout();
    return reply;
  };
  if (reader) reader.started.answer = answer;
  const realExecFileSync = childProcess.execFileSync;
  const override = process.env.BOARD_TOOLKIT_GH;
  const back = process.cwd();
  const logged = [];
  const errors = [];
  childProcess.execFileSync = /** @type {typeof realExecFileSync} */ (/** @type {unknown} */ ((command, ...rest) => {
    if (command === RELEASE_GH) return answer(rest[0]);
    const next = () => Reflect.apply(realExecFileSync, undefined, [command, ...rest]);
    return git ? git({ args: rest[0], options: rest[1], writes, next }) : next();
  }));
  syncBuiltinESMExports();
  process.env.BOARD_TOOLKIT_GH = JSON.stringify([RELEASE_GH]);
  process.chdir(scene.repository);
  try {
    const code = await (reader?.main ?? readerMain)(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    return { code, logged, errors, writes, reads, calls, labels: scene.model.cards[7].labels };
  } finally {
    process.chdir(back);
    childProcess.execFileSync = realExecFileSync;
    syncBuiltinESMExports();
    if (override === undefined) delete process.env.BOARD_TOOLKIT_GH;
    else process.env.BOARD_TOOLKIT_GH = override;
  }
}

/** @typedef {(call: { args: string[], options: { timeout?: number }, writes: string[], next: () => unknown }) => unknown} GitHook */

const releaseArgs = (scene, state = 'off') => ['show-first', '--card=7', `--state=${state}`, `--head=${scene.head}`, `--identity=${scene.identity}`];

// new behaviour: card #414 claim 4.1. The exits, writes, reads and final markers are the plan's "Every way a versioned
// release ends" and label read tables, from criterion 3 "version-fenced" and Owner answer C.
test('ANTI-REGRESSION: a version-fenced show-first off writes nothing where the head or the write-up changed or the proof is missing, and puts the marker back where the job moved during the write', async (t) => {
  const ON = ['show-me-first'];
  const OFF = [];
  const REFUSED = 'owner-queue: card 7 changed since the panel drew it: refresh the queue';
  const PUT_BACK = 'owner-queue: card 7 changed while Show me first was being turned off, so it was put back on: refresh the queue';
  const REMOVED = ['remove'];
  const RESTORED = ['remove', 'add'];
  // Each row: what happens, the fake's fault or the move it makes, and the exit, label writes, label reads, last line
  // where the plan fixes one, and the marker the card holds after. `off` rows start with the marker already off. A row
  // with a `git` hook also names what the hook `noted`, which proves the row reached the moment it names.
  // The head moves inside the check made after the removal, just before that check reads the status.
  const headMovedAtStatus = ({ args, writes, next }, { moves }, note) => {
    if (!note.noted && writes.includes('remove') && args.includes('status')) {
      moves.head();
      note.noted = 'moved before the status read after the removal';
    }
    return next();
  };
  // The head moves once the queue read has the card's merge item, whose last read hashes the saved files.
  const headMovedAfterHash = ({ args, next }, { moves }, note) => {
    const answered = next();
    if (!note.noted && args.includes('hash-object')) {
      moves.head();
      note.noted = 'moved after the queue read hashed the saved files';
    }
    return answered;
  };
  // A git call after the removal that never answers, named by the words its command starts with, after any `-C <folder>`:
  // a call with a time limit is stopped by it at once, and one without would have hung. Card #414, claim K5: only a limit
  // of exactly 30000 milliseconds is the release check's. `rev-parse` is named with `HEAD`, the head read, since the
  // worktree registration reads before it use the same subcommand.
  const stalls = (...command) => ({ args, options, writes, next }, scene, note) => {
    const words = args[0] === '-C' ? args.slice(2) : args;
    if (!writes.includes('remove') || !command.every((word, at) => words[at] === word)) return next();
    const limited = Number.isFinite(options.timeout) && /** @type {number} */ (options.timeout) > 0;
    const other = limited ? 'another time limit' : 'would have hung';
    note.noted = options.timeout === 30000 ? 'stopped by its time limit' : other;
    throw Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' });
  };
  // Card #414, claim K1: the write-up changes after the check after the removal has hashed it, just before that check
  // reads the head.
  const writeUpChangedBeforeHead = ({ args, writes, next }, { moves }, note) => {
    const words = args[0] === '-C' ? args.slice(2) : args;
    if (!note.noted && writes.includes('remove') && words[0] === 'rev-parse' && words[1] === 'HEAD') {
      moves.writeUp();
      note.noted = 'changed before the head read after the removal';
    }
    return next();
  };
  // Card #414, claim K1: the write-up is another from the first git call after the removal, and the released one is saved
  // back once the check has its head read, so only an identity read before the head read sees the other.
  const writeUpAnotherUntilHeadRead = ({ args, writes, next }, { moves }, note) => {
    if (!writes.includes('remove')) return next();
    if (!note.noted) {
      moves.writeUp();
      note.noted = 'changed at the first git call after the removal';
    }
    const answered = next();
    const words = args[0] === '-C' ? args.slice(2) : args;
    if (words[0] === 'rev-parse' && words[1] === 'HEAD') moves.back();
    return answered;
  };
  // The released write-up is saved again at the queue read's last git call, after it has judged the card.
  const restoredAfterQueueRead = ({ args, next }, { moves, released }, note) => {
    if (args.includes('--git-path')) {
      moves.back();
      if (released()) note.noted = 'at the released version after the queue judged the card';
    }
    return next();
  };
  const rows = [
    { row: 'the head moved before the queue read', before: 'head', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the write-up changed before the queue read', before: 'writeUp', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the worktree was dirtied before the queue read', before: 'dirty', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the write-up is missing', before: 'gone', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the head moved between the queue read and the write', beforeWrite: 'head', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the write-up changed between the queue read and the write', beforeWrite: 'writeUp', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the head moved during the write', during: 'head', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the write-up changed during the write', during: 'writeUp', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the worktree was dirtied during the write', during: 'dirty', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the read after the write failed', during: 'gone', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the removal timed out after taking effect', remove: 'landed', code: 0, writes: REMOVED, reads: 1, labels: OFF },
    { row: 'the removal timed out without taking effect', remove: 'lost', code: 8, writes: REMOVED, reads: 1, labels: ON },
    { row: 'the removal was refused', remove: 'refused', code: 8, writes: REMOVED, reads: 1, labels: ON },
    { row: 'the put-back timed out after taking effect', during: 'head', add: 'landed', code: 1, writes: RESTORED, reads: 1, last: PUT_BACK, labels: ON },
    { row: 'the put-back timed out without taking effect', during: 'head', add: 'lost', code: 7, writes: RESTORED, reads: 1, labels: OFF },
    { row: 'the put-back was refused', during: 'head', add: 'refused', code: 7, writes: RESTORED, reads: 1, labels: OFF },
    { row: 'the removal landed and failed, and the label read failed', remove: 'landed', marker: 'fails', code: 8, writes: REMOVED, reads: 1, labels: OFF },
    { row: 'the removal failed, and the label read failed', remove: 'lost', marker: 'fails', code: 8, writes: REMOVED, reads: 1, labels: ON },
    { row: 'the removal failed, and the label read has more labels to follow', remove: 'lost', marker: 'more', code: 8, writes: REMOVED, reads: 1, labels: ON },
    { row: 'the put-back failed, and the label read failed', during: 'head', add: 'lost', marker: 'fails', code: 8, writes: RESTORED, reads: 1, labels: OFF },
    { row: 'the put-back failed, and the label read has more labels to follow', during: 'head', add: 'lost', marker: 'more', code: 8, writes: RESTORED, reads: 1, labels: OFF },
    { row: 'the removal timed out after taking effect while the head moved', during: 'head', remove: 'landed', code: 1, writes: RESTORED, reads: 1, last: PUT_BACK, labels: ON },
    { row: 'the head moved and the card left the four columns during the write', during: 'headAndColumn', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'an unchanged release', code: 0, writes: REMOVED, reads: 0, labels: OFF },
    { row: 'the marker already off and the head moved before the queue read', off: true, before: 'head', code: 1, writes: [], reads: 0, last: REFUSED, labels: OFF },
    { row: 'the marker already off at the released version', off: true, code: 0, writes: [], reads: 0, labels: OFF },
    // new behaviour: card #414 claim 4.5
    { row: 'the head moved inside the check after the removal, before its status read', git: headMovedAtStatus, noted: 'moved before the status read after the removal', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the marker already off and the head moved after the queue read had the merge item', off: true, git: headMovedAfterHash, noted: 'moved after the queue read hashed the saved files', code: 1, writes: [], reads: 0, last: REFUSED, labels: OFF },
    { row: 'the status read after the removal never answered', git: stalls('status'), noted: 'stopped by its time limit', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the worktree list after the removal never answered', git: stalls('worktree', 'list'), noted: 'stopped by its time limit', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the hash of the saved files after the removal never answered', git: stalls('hash-object'), noted: 'stopped by its time limit', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    { row: 'the head read after the removal never answered', git: stalls('rev-parse', 'HEAD'), noted: 'stopped by its time limit', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    // new behaviour: card #414 claim K1
    { row: 'the write-up changed after the check hashed it, before its head read', git: writeUpChangedBeforeHead, noted: 'changed before the head read after the removal', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    // existing behaviour: card #414 claim K1
    { row: 'the write-up was another when the check after the removal hashed it, and was saved back after its head read', git: writeUpAnotherUntilHeadRead, noted: 'changed at the first git call after the removal', code: 1, writes: RESTORED, reads: 0, last: PUT_BACK, labels: ON },
    // existing behaviour: card #414 claim 4.5
    { row: 'the queue read found no write-up and the worktree is at the released version by the check', before: 'gone', git: restoredAfterQueueRead, noted: 'at the released version after the queue judged the card', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the queue read found another write-up and the worktree is at the released version by the check', before: 'writeUp', git: restoredAfterQueueRead, noted: 'at the released version after the queue judged the card', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the queue read found no merge item, the card back In progress with its worktree still at the released version', before: 'column', code: 1, writes: [], reads: 0, last: REFUSED, labels: ON },
    { row: 'the removal failed, and the label read carries errors beside whole labels', remove: 'lost', marker: 'errors', code: 8, writes: REMOVED, reads: 1, labels: ON },
  ];
  const observed = [];
  const expected = [];
  for (const { row, off, before, beforeWrite, during, remove, add, marker, git, ...outcome } of rows) {
    const scene = releaseRepository(t);
    if (off) scene.model.cards[7].labels = [];
    if (before) scene.moves[before]();
    let moved = false;
    const move = (name) => name && (() => {
      moved = true;
      scene.moves[name]();
    });
    const note = {};
    const ran = await releaseRun(scene, releaseArgs(scene), { beforeWrite: move(beforeWrite), during: move(during), remove, add, marker,
      git: git && ((call) => git(call, scene, note)) });
    observed.push({ row, code: ran.code, writes: ran.writes, reads: ran.reads, labels: ran.labels, moved,
      ...(git && { noted: note.noted }),
      ...(outcome.last !== undefined && { last: ran.errors.at(-1) ?? ran.logged.at(-1) }) });
    expected.push({ row, ...outcome, moved: Boolean(beforeWrite || during) });
  }
  assert.deepEqual(observed, expected);
});

// new behaviour: card #414 claim 4.5. The fact and the next step are the plan's "Slice 4 repair" words.
test("a waiting merge whose write-up changes while the queue reads it is missing, never one version's decision under another's identity", async (t) => {
  const reader = await startedReader(t);
  // The queue read of a fresh scene, `change` made after body.md was read and just before the saved files are hashed:
  // its exit, whether the change was made, and card 7's merge items.
  const read = async (change) => {
    const scene = releaseRepository(t);
    let changed = false;
    const git = ({ args, next }) => {
      if (change && !changed && args.includes('hash-object')) {
        changed = true;
        scene.moves[change]();
      }
      return next();
    };
    const ran = await releaseRun(scene, [], { git, reader });
    const items = ran.code === 0 ? JSON.parse(ran.logged.join('\n')).items.filter((item) => item.card === 7 && item.category === 'merge') : [];
    const seen = items.map(({ missing, head, identity, decisionCard }) => ({ missing, head, identity, decisionCard }));
    return { scene, code: ran.code, changed, items: seen };
  };
  const [unchanged, rewritten, removed] = [await read(), await read('writeUp'), await read('gone')];
  const MISSING = { fact: 'its saved write-up changed while it was read', next: 'Refresh the queue.' };
  assert.deepEqual({
    unchanged: { code: unchanged.code, items: unchanged.items },
    rewritten: { code: rewritten.code, changed: rewritten.changed, items: rewritten.items },
    removed: { changed: removed.changed, identified: removed.items.filter((item) => item.identity !== undefined) },
  }, {
    unchanged: { code: 0, items: [{ missing: undefined, head: unchanged.scene.head, identity: unchanged.scene.identity, decisionCard: 'Card 7 ships the release.' }] },
    rewritten: { code: 0, changed: true, items: [{ missing: MISSING, head: undefined, identity: undefined, decisionCard: undefined }] },
    removed: { changed: true, identified: [] },
  });
});

// new behaviour: card #414 claim 4.3, the plan's "Head and identity: both or neither; never with `on`. Head: 40
// lowercase hex. Identity: comma-separated 40-hex ids."
test('show-first takes a head and an identity together, only for off, and refuses any other shape before any read', async (t) => {
  const HEAD = 'a'.repeat(40);
  const ID = 'b'.repeat(40);
  const base = ['show-first', '--card=7', '--state=off'];
  const versioned = (head, identity, state = 'off') => ['show-first', '--card=7', `--state=${state}`, `--head=${head}`, `--identity=${identity}`];
  const refused = [
    [...base, `--head=${HEAD}`],
    [...base, `--identity=${ID}`],
    versioned(HEAD, ID, 'on'),
    ['show-first', '--card=7', '--state=on', `--head=${HEAD}`],
    versioned(HEAD.slice(1), ID),
    versioned(`${HEAD}a`, ID),
    versioned(HEAD.toUpperCase(), ID),
    versioned('', ID),
    versioned(HEAD, ''),
    versioned(HEAD, ID.slice(1)),
    versioned(HEAD, ID.toUpperCase()),
    versioned(HEAD, `${ID},`),
    versioned(HEAD, `${ID} ${ID}`),
    [...versioned(HEAD, ID), 'extra'],
  ];
  const scene = releaseRepository(t);
  const observed = [];
  const expected = [];
  for (const args of refused) {
    const ran = await releaseRun(scene, args);
    observed.push({ args, code: ran.code, calls: ran.calls, writes: ran.writes, usage: ran.errors.length === 1 && ran.errors[0].startsWith('usage: node scripts/owner-queue.mjs') });
    expected.push({ args, code: 2, calls: 0, writes: [], usage: true });
  }
  // The accepted shapes: a version whole, of one or more ids, and either state without one. An identity of two ids is
  // well formed and names another version than this one-file write-up, so it is refused after the reads, not as usage.
  const accepted = [
    { args: (at) => releaseArgs(at), code: 0, writes: ['remove'] },
    { args: (at) => versioned(at.head, `${at.identity},${at.identity}`), code: 1, writes: [] },
    { args: () => base, code: 0, writes: ['remove'] },
    { args: () => ['show-first', '--card=7', '--state=on'], code: 0, writes: [] },
  ];
  for (const [at, { args, code, writes }] of accepted.entries()) {
    const each = releaseRepository(t);
    const ran = await releaseRun(each, args(each));
    observed.push({ accepted: at, code: ran.code, writes: ran.writes });
    expected.push({ accepted: at, code, writes });
  }
  assert.deepEqual(observed, expected);
});

// The fake `gh` the approve-deferral test reaches through BOARD_TOOLKIT_GH. It answers the open pull request read
// of `job/<card>` in the configured repository, the GraphQL read of the branch's open pull requests naming the
// repository's owner and name, from the pull requests with the connection's `totalCount`, and the commit status read
// of the pull request's head from the DEFERRAL_REPLIES JSON, answers a status write to that repository, refuses any
// other call, a login read included, and records each call in DEFERRAL_CALLS as a read or a write.
const DEFERRAL_GH = String.raw`
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
const { slug, repositoryId, card, head, pulls, totalCount, status } = JSON.parse(process.env.DEFERRAL_REPLIES);
const query = args.find((arg) => arg.startsWith('query=')) || '';
const field = (name) => (args.find((arg) => arg.startsWith(name + '=')) || '').slice(name.length + 1);
let reply;
if (/\bpullRequests\(/.test(query) && query.includes('$endCursor')) reply = '${NO_PULLS}';
else if (args[0] === 'api' && args[1] === 'graphql' && /\bpullRequests\(/.test(query) && query.includes('totalCount')
  && field('owner') + '/' + field('name') === slug && field('branch') === 'job/' + card) {
  reply = JSON.stringify({ data: { repository: { id: repositoryId, pullRequests: { totalCount, nodes: pulls } } } });
} else if (args.length === 2 && args[0] === 'api' && args[1] === 'repos/' + slug + '/commits/' + head + '/status?per_page=100') reply = JSON.stringify(status);
const kind = reply === undefined ? 'write' : 'read';
if (args[0] === 'api' && args.some((arg) => arg.startsWith('repos/' + slug + '/statuses/'))) reply = '{}';
appendFileSync(process.env.DEFERRAL_CALLS, JSON.stringify({ kind, args }) + '\n');
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + args.join(' '));
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// The variables a job hands its children, which a run standing for another job must not inherit.
const inheritedJobKeys = () => Object.keys(process.env).filter((name) => /^(?:FABRAIK|HC)_/.test(name));

// The fake `gh` of DEFERRAL_GH installed for test `t`, a repository whose origin is BOARD_SLUG with its settings committed
// on fetched main and a worktree on job/7, the worktree's head, which the pull request answers as its head, the pull
// request's URL for card 7, a status that is not the owner's approval, and `run`, which saves `saved` (the published body
// unless given) as the write-up in the worktree's worklog review folder for that head and enters `args` from the
// worktree with a pull request of `body`, changed by `delivery`, the connection's `totalCount` and the head's
// `statuses` on `base`, with `others` as the connection's further nodes, and reports the exit code, output, the number of
// calls and each status write as its endpoint and fields. `wire(script, args, fixture)` runs the file `script` as a
// command from the worktree over the same fixture, with no inherited job variable, and reports the exit code, output and
// number of calls.
// With `settingsChange`, fetched main also holds a classifier judging every settings change Tier 3, and job/7 holds one
// commit changing the settings file, so the worktree's head carries a settings change held for the owner; `repository`
// is the checkout whose fetched main gives that change's policy. `settingsKeys` are set in the settings file on fetched
// main and at job/7's head alike.
/** @param {import('node:test').TestContext} t @param {{ settingsChange?: boolean, settingsKeys?: object }} [options] */
function deferralHarness(t, { settingsChange = false, settingsKeys = {} } = {}) {
  const fake = installFakeGh('owner-queue-deferral-', DEFERRAL_GH);
  t.after(() => fake.cleanup());
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-deferral-repository-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const repository = join(folder, 'repository');
  realGit(folder, 'init', '-q', '-b', 'main', repository);
  realGit(repository, 'remote', 'add', 'origin', `https://github.com/${BOARD_SLUG}.git`);
  mkdirSync(join(repository, '.agents'));
  writeFileSync(join(repository, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner: 'when-needed', ...settingsKeys }));
  realGit(repository, 'add', '.agents/factory-settings.json');
  if (settingsChange) {
    mkdirSync(join(repository, 'scripts', 'lib'), { recursive: true });
    writeFileSync(join(repository, 'scripts', 'lib', 'runtimes.mjs'), 'export const settingsChangeTiers = () => [{ tier: 3 }];\n');
    realGit(repository, 'add', 'scripts/lib/runtimes.mjs');
  }
  realGit(repository, 'commit', '-q', '-m', 'settings');
  realGit(repository, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const worktree = join(folder, 'job-7');
  realGit(repository, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  if (settingsChange) {
    writeFileSync(join(worktree, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner: 'always', ...settingsKeys }));
    realGit(worktree, 'commit', '-q', '-a', '-m', 'settings change');
  }
  const HEAD = realGit(worktree, 'rev-parse', 'HEAD');
  const review = join(worktree, '.claude', 'worklog', `job_7-review-${HEAD}`);
  mkdirSync(review, { recursive: true });
  const PULL_URL = `https://github.com/${BOARD_SLUG}/pull/913`;
  const otherStatus = { context: 'ci/tests', state: 'success', description: 'All tests passed', target_url: null };
  const FIELD_FLAGS = ['-f', '-F', '--field', '--raw-field'];
  // A status write as its endpoint and the fields it sends, whatever flags order it.
  const statusWrite = (args) => ({
    endpoint: args.find((arg) => arg.startsWith('repos/')),
    fields: Object.fromEntries(args.flatMap((arg, at) => (FIELD_FLAGS.includes(args[at - 1]) ? [arg.split(/=(.*)/s, 2)] : []))),
  });
  /** @typedef {{ body: string, saved?: string, statuses?: object[], base?: string, delivery?: object, totalCount?: number, others?: unknown[] }} DeferralFixture */
  // Saves the fixture's write-up and gives the calls file and the environment that answers with its pull request.
  /** @param {DeferralFixture} fixture */
  const arrange = ({ body, saved = body, statuses = [otherStatus], base = 'main', delivery = {}, totalCount = 1, others = [] }) => {
    const calls = fake.newCallsFile();
    writeFileSync(join(review, 'body.md'), saved);
    const pull = {
      number: 913, url: PULL_URL, state: 'OPEN', isDraft: true, isCrossRepository: false, headRepository: { id: 'R_board' },
      headRefName: 'job/7', headRefOid: HEAD, baseRefName: base, body, isInMergeQueue: false, autoMergeRequest: null, ...delivery,
    };
    const replies = { slug: BOARD_SLUG, repositoryId: 'R_board', card: 7, head: HEAD, pulls: [pull, ...others], totalCount, status: { sha: HEAD, total_count: statuses.length, statuses } };
    return { calls, set: { BOARD_TOOLKIT_GH: fake.env().BOARD_TOOLKIT_GH, DEFERRAL_REPLIES: JSON.stringify(replies), DEFERRAL_CALLS: calls } };
  };
  const recordedIn = (calls) => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  /** @param {string[]} args @param {DeferralFixture} fixture */
  const run = async (args, fixture) => {
    const { calls, set } = arrange(fixture);
    const environment = Object.fromEntries(Object.keys(set).map((key) => [key, process.env[key]]));
    const back = process.cwd();
    Object.assign(process.env, set);
    process.chdir(worktree);
    const logged = [];
    const errors = [];
    try {
      const code = await readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
      const recorded = recordedIn(calls);
      return { code, logged, errors, calls: recorded.length, writes: recorded.filter(({ kind }) => kind === 'write').map(({ args: written }) => statusWrite(written)) };
    } finally {
      process.chdir(back);
      for (const [key, value] of Object.entries(environment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };
  /** @param {string} script @param {string[]} args @param {DeferralFixture} fixture */
  const wire = (script, args, fixture) => {
    const { calls, set } = arrange(fixture);
    const done = spawnSync(process.execPath, [script, ...args],
      { cwd: worktree, encoding: 'utf8', timeout: 30_000, env: fake.env(set, inheritedJobKeys()) });
    return { code: done.status, stdout: done.stdout, stderr: done.stderr, calls: recordedIn(calls).length };
  };
  // #490 needs the last status read to be able to change the queue before it returns. Use the writer's
  // executor in process and real Git in this worktree or the enrolled Home's job.
  const chief = (options) => {
    const { enrolled, failed, deferred, shownGap, marked, existing, duringRead, uncertain, readback, coordinated } = options;
    const root = enrolled?.clone ?? repository;
    const job = enrolled?.worktree ?? worktree;
    const card = enrolled ? 27 : 7;
    const slug = enrolled ? ENROLLED_REPOSITORY : BOARD_SLUG;
    const id = enrolled ? 'R_enrolled' : 'R_board';
    const url = enrolled ? ENROLLED_PULL_URL : PULL_URL;
    const head = realGit(job, 'rev-parse', 'HEAD');
    const gap = 'Untested: Windows smoke';
    const { tracked } = options;
    const section = tracked ?? `## Review\n\n${deferred ? DEFERRED_LINE : SIGN_OFF_REVIEW}\n`;
    const lines = [...(failed ? ['Failed: lint'] : []), ...(!tracked || options.mixed ? [gap] : [])];
    const fingerprint = digestOf([...lines, section].join('\n'));
    const body = ['## Summary', '', `Card ${card} ships the retry.`, '', '## Evidence', '', 'Passed: focused tests.', RECEIPT,
      `Reviewed commit: ${head}`, ...(failed ? [] : ['Failed: none']), ...lines, ...(lines.includes(gap) ? [] : ['Untested: none']),
      'Undo: easy', '', '## Not done', '', 'Nothing', '', section].join('\n');
    const saved = join(...(enrolled ? [enrolled.home, '.claude', 'worklog', 'enrolled'] : [job, '.claude', 'worklog']), `job_${card}-review-${head}`);
    mkdirSync(saved, { recursive: true });
    writeFileSync(join(saved, 'body.md'), options.savedSection ? body.replace(section, options.savedSection) : body);
    const open = { number: enrolled ? 9 : 913, url, state: 'OPEN', isDraft: true, isCrossRepository: false, headRepository: { id },
      headRefName: `job/${card}`, headRefOid: head, baseRefName: 'main', body, isInMergeQueue: false, autoMergeRequest: null };
    const { home, state } = releasedHome(t, [enrolled?.home ?? root]);
    const window = openChiefWindow(state, { now: Date.now(), ...(options.expiring && { until: Date.now() + 10_000 }) });
    const terminal = 't1';
    const at = Date.now();
    const shown = [`Card ${card} is ready.`, ...lines.map((line) => line === gap ? shownGap ?? gap : line),
      `Approval covers card ${card}, ${url}, commit ${head} and review ${fingerprint}.`].join('\n');
    const deferral = tracked && !options.gapReceipt;
    const label = deferral ? 'Merge and defer these findings' : 'Merge and accept these testing gaps';
    const choices = deferral ? [label, 'Run one more pass', 'Park the card'] : [label, 'Park the card'];
    const question = { header: deferral ? 'Deferral' : 'Testing gaps', question: shown, multiSelect: false,
      options: choices.map((choice) => ({ label: choice, description: `Choose ${choice}` })) };
    const subject = { repository: root, worktree: job, card: String(card) };
    const fields = { ...subject, questions: [question], askedAt: at - 2 };
    const rationale = options.rationale ?? (tracked ? 'The retry and cache findings each have a follow-up.' : 'The Windows smoke test is disclosed.');
    const askId = writeAsk(home, terminal, 1, { fields, files: { taken: { takenAt: at }, end: DELIVERED } });
    const folder = askFolder(home, terminal, askId);
    const bytes = JSON.stringify({ format: 1, askId, by: 'chief', window: CHIEF_WINDOW, rationale, answers: { [shown]: { choices: [label] } } }) + '\n';
    writeFileSync(join(folder, 'answer.json'), bytes);
    appendChiefAudit(state, { event: 'answered', window: CHIEF_WINDOW, at: at - 1, terminal, askId, ...subject, rationale,
      decisions: [{ header: question.header, options: question.options, choice: label }], answer: digestOf(bytes) });
    const expected = { endpoint: `repos/${slug}/statuses/${head}`, fields: { context: 'fabraik/owner-deferral', state: 'success',
      description: tracked ? `Chief approved ${options.expectedDeferrals ?? '2 tracked deferrals'} at review ${fingerprint}` : `Chief accepted disclosed testing gaps at review ${fingerprint}`,
      target_url: url } };
    const written = /** @type {ReturnType<typeof statusWrite>[]} */ ([]);
    const calls = /** @type {string[]} */ ([]);
    const locked = /** @type {string[][]} */ ([]);
    const lock = join(state, 'write.lock');
    const executor = (args) => {
      if (existsSync(lock)) locked.push(args);
      const query = args.find((arg) => arg.startsWith('query=')) ?? '';
      if (query.includes('pullRequests(')) {
        calls.push('pull');
        return JSON.stringify({ data: { repository: { id, pullRequests: { totalCount: 1, nodes: [open] } } } });
      }
      if (query.includes('projectItems(')) {
        assert.deepEqual(args.slice(0, 2), ['api', 'graphql']);
        const compact = query.replace(/\s+/g, '');
        assert.ok(compact.includes('repository(owner:"' + BOARD_OWNER + '",name:"' + BOARD_REPOSITORY + '")'), query);
        const number = Number(/issue\(number:(\d+)\)/.exec(compact)?.[1]);
        assert.ok(Number.isSafeInteger(number), query);
        assert.match(query, /repository\s*\{(?=[^}]*\bid\b)(?=[^}]*\bnameWithOwner\b)/);
        const issueFields = query.replace(/project\s*\{[^}]*\}/g, '');
        assert.match(issueFields, /issue\([^)]*\)\s*\{(?=[\s\S]*?\bnumber\b)(?=[\s\S]*?\bstate\b)/);
        assert.match(compact, /projectItems\((?=[^)]*first:20)(?=[^)]*includeArchived:true)/);
        for (const field of ['totalCount', 'isArchived', 'value:fieldValueByName(name:"Status")', 'ProjectV2ItemFieldSingleSelectValue{name}']) {
          assert.ok(compact.includes(field), field);
        }
        calls.push('issue ' + number);
        const item = { ...membership('PVTI_' + number), value: { name: 'Backlog' } };
        const reply = issueItemReply([item], { issueId: 'I_' + number });
        const issue = Object.assign(reply.data.repository.issue, { number, state: 'OPEN', repository: { id, nameWithOwner: slug } });
        if (number === 215 && options.second) reply.data.repository.issue = options.second(issue);
        return JSON.stringify(reply);
      }
      if (query.includes('issue(number:')) {
        calls.push('marker');
        return JSON.stringify({ data: { repository: { id, issue: { number: card, labels: {
          pageInfo: { hasNextPage: false }, nodes: marked ? [{ name: 'show-me-first' }] : [],
        } } } } });
      }
      if (args.includes(`repos/${slug}/commits/${head}/status?per_page=100`)) {
        calls.push(written.length ? 'readback' : 'status');
        if (!written.length) duringRead?.({ state, home, folder, askId, window, fields, at });
        const status = written.length ? (typeof readback === 'function' ? readback(written[0].fields) : readback ?? written[0].fields)
          : existing === 'owner' ? { ...expected.fields, description: tracked ? `Owner approved 2 deferred findings at review ${fingerprint}` : gapsAt(fingerprint) }
            : existing === 'chief' ? expected.fields : existing;
        if (status === 'unreadable') return 'not JSON';
        const statuses = status && status !== 'absent' ? [status] : [];
        return JSON.stringify({ sha: head, total_count: statuses.length, statuses });
      }
      if (args.some((arg) => arg.includes('/statuses/'))) {
        calls.push('write');
        written.push(statusWrite(args));
        if (uncertain) throw new Error('lost response');
        return '{}';
      }
      assert.fail(`unexpected GitHub call: ${args.join(' ')}`);
    };
    const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: gitEnvironment() });
    const before = { HERDR_APP_HOME: process.env.HERDR_APP_HOME, FABRAIK_COORDINATED_JOB: process.env.FABRAIK_COORDINATED_JOB };
    process.env.HERDR_APP_HOME = realpathSync(home);
    if (coordinated) process.env.FABRAIK_COORDINATED_JOB = '1';
    else delete process.env.FABRAIK_COORDINATED_JOB;
    let error;
    try {
      approveDeferral({ root, run: git, card, head, review: fingerprint, pull: url, kind: tracked ? 'deferral' : 'testing-gaps', shown,
        terminal, askId, window: CHIEF_WINDOW, ...options.coordinates, executor, readBoard: options.readBoard, repositoryName: enrolled && slug, output: { log() {} } });
    } catch (caught) {
      error = caught;
    } finally {
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    if (error instanceof assert.AssertionError) throw error;
    assert.deepEqual(locked, [], 'all GitHub calls run outside the queue write lock');
    return { written, calls, error, expected };
  };
  const commit = (cwd, path, text) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
    realGit(cwd, 'add', '--', path);
    realGit(cwd, 'commit', '-q', '-m', path);
  };
  return { HEAD, PULL_URL, otherStatus, run, wire, repository, worktree, chief, commit };
}

// new behaviour: #701. Change only the second reply so checking the first finding alone cannot pass.
test('701 ANTI-REGRESSION: Chief verifies every tracked follow-up', (t) => {
  const { chief, commit, worktree } = deferralHarness(t);
  const record = ['```json fabraik-review-findings',
    '{"format":1,"findings":[{"id":"F1","disposition":"deferred","followUp":214},{"id":"F2","disposition":"deferred","followUp":215}]}', '```'].join('\n');
  const tracked = ['## Review', '', 'Review: tier=code rounds=1 raised=2 fixed=0 dismissed=0 deferred=2', '',
    '<details>', '', '<summary>Review findings</summary>', '', record, '', '- F1 deferred: retry cause, see #214.',
    '- F2 deferred: cache locale, see #215.', '', '</details>', ''].join('\n');
  const valid = chief({ tracked });
  assert.ifError(valid.error);
  assert.deepEqual(valid.written, [valid.expected], 'one Chief status covers both deferrals');
  assert.deepEqual(valid.calls.filter((call) => call.startsWith('issue ')).sort(), ['issue 214', 'issue 215']);
  assert.deepEqual(valid.calls.slice(-3), ['status', 'write', 'readback']);
  for (const existing of ['owner', 'chief']) {
    const covered = chief({ tracked, existing });
    assert.ifError(covered.error);
    assert.deepEqual(covered.written, [], `preserve a covering ${existing} status`);
  }

  const refuses = (label, options, run = chief) => {
    const { error, written, calls } = run({ tracked, ...options });
    assert.deepEqual(written, [], label);
    assert.ok(error instanceof Error && error.message.length > 0, label);
    if (options.second) assert.ok(calls.includes('issue 215'), label);
  };
  const item = (change) => (issue) => {
    change(issue.projectItems.nodes[0]);
    return issue;
  };
  const replies = {
    'closed but still in Backlog': (issue) => ({ ...issue, state: 'CLOSED' }),
    'archived in Backlog': item((node) => { node.isArchived = true; }),
    'wrong owner': item((node) => { node.project.owner.login = 'another-owner'; }),
    'wrong project': item((node) => { node.project.number += 1; }),
    'missing follow-up': () => null,
    'absent from the board': (issue) => ({ ...issue, projectItems: { totalCount: 0, nodes: [] } }),
    'wrong column': item((node) => { node.value.name = 'Ready'; }),
    'missing Status': item((node) => { node.value = null; }),
    'malformed archive flag': item((node) => { node.isArchived = 'false'; }),
    'partial item list': (issue) => ({ ...issue, projectItems: { ...issue.projectItems, totalCount: 2 } }),
    'two matching items': (issue) => ({ ...issue, projectItems: { totalCount: 2, nodes: [...issue.projectItems.nodes, ...issue.projectItems.nodes] } }),
    'wrong repository id': (issue) => ({ ...issue, repository: { ...issue.repository, id: 'R_other' } }),
    'wrong repository name': (issue) => ({ ...issue, repository: { ...issue.repository, nameWithOwner: 'other/project' } }),
    'wrong issue number': (issue) => ({ ...issue, number: 214 }),
  };
  for (const [label, second] of Object.entries(replies)) refuses(`follow-up #215: ${label}`, { second });

  refuses('self reference', { tracked: tracked.replace('"followUp":215', '"followUp":7') });
  refuses('repeated follow-up', { tracked: tracked.replace('"followUp":215', '"followUp":214') });
  refuses('duplicate record', { tracked: tracked.replace(record, `${record}\n\n${record}`) });
  refuses('legacy prose only', { tracked: tracked.replace(record, '') });
  refuses('failed checks', { failed: true });
  refuses('mixed deferrals and testing gaps', { mixed: true });
  refuses('a testing-gaps receipt for the same text', { gapReceipt: true });
  refuses('missing window', { coordinates: { window: undefined } });
  refuses('invalid ask id', { coordinates: { askId: 'not-an-id' } });
  refuses('show-me-first', { marked: true });
  refuses('the delegation window closes during reads', { duringRead: ({ state, window }) => {
    writeFileSync(join(state, 'delegation.json'), JSON.stringify({ ...window, state: 'off', closedAt: Date.now() }));
  } });
  for (const [label, replacement] of [['wrong kind', 'Chief accepted disclosed testing gaps'], ['wrong count', 'Chief approved 1 tracked deferral']]) {
    const result = chief({ tracked, readback: (status) => ({ ...status, description: status.description.replace('Chief approved 2 tracked deferrals', replacement) }) });
    assert.deepEqual(result.written, [result.expected], label);
    assert.ok(result.error instanceof Error, label);
    assert.equal(result.calls.at(-1), 'readback', label);
  }
  commit(worktree, 'src/.claude/hooks/check.mjs', 'guard\n');
  refuses('guard change', {});
  const settings = deferralHarness(t, { settingsChange: true, settingsKeys: { planApproval: true } });
  commit(settings.worktree, '.agents/factory-settings.json', JSON.stringify({ version: 1, seats: {}, waitForOwner: 'when-needed', planApproval: false }));
  refuses('unapproved Tier 3 settings change', {}, settings.chief);
});

// new behaviour: #762. Resolving the project is itself a board read, even if no issue query follows.
test('762 ANTI-REGRESSION: Chief checks only numbered follow-ups', (t) => {
  const { chief } = deferralHarness(t);
  let resolutions = 0;
  const readBoard = () => { resolutions++; return CONFIGURED_BOARD; };
  const section = (...followUps) => ['## Review', '',
    `Review: tier=code rounds=1 raised=${followUps.length} fixed=0 dismissed=0 deferred=${followUps.length}`, '',
    '<details>', '', '<summary>Review findings</summary>', '', '```json fabraik-review-findings',
    JSON.stringify({ format: 1, findings: followUps.map((followUp, at) => ({ id: `F${at + 1}`, disposition: 'deferred', followUp })) }),
    '```', '', '- Findings deferred as recorded above.', '', '</details>', ''].join('\n');
  const accepted = 'accepted-wont-fix';
  const rationale = 'F1 only affects spacing in debug output.';
  const single = { tracked: section(accepted), rationale, expectedDeferrals: '1 structured deferral', readBoard };
  const both = { tracked: section(accepted, accepted), rationale: `${rationale} F2 is a harmless label variation.`,
    expectedDeferrals: '2 structured deferrals', readBoard };
  const mixed = { ...both, tracked: section(accepted, 214), rationale: `${rationale} F2 is tracked in #214.` };
  const issues = (result) => result.calls.filter((call) => call.startsWith('issue ')).sort();
  for (const [request, expectedIssues] of [[single, []], [both, []], [mixed, ['issue 214']]]) {
    resolutions = 0;
    const result = chief(request);
    assert.ifError(result.error);
    assert.deepEqual(result.written, [result.expected]);
    assert.deepEqual(result.calls.slice(-3), ['status', 'write', 'readback']);
    assert.deepEqual(issues(result), expectedIssues);
    assert.equal(resolutions, request === mixed ? 1 : 0);
  }
  const closed = chief({ ...mixed, tracked: section(accepted, 214, 215), rationale: `${mixed.rationale} F3 is tracked in #215.`,
    second: (issue) => ({ ...issue, state: 'CLOSED' }) });
  assert.deepEqual(closed.written, []);
  assert.deepEqual(issues(closed), ['issue 214', 'issue 215']);
  assert.ok(closed.error instanceof Error);
  assert.match(closed.error.message, /follow-up #215/);

  const drift = chief({ ...mixed, savedSection: both.tracked });
  assert.deepEqual(drift.written, []);
  assert.ok(drift.error instanceof Error);
  assert.match(drift.error.message, /differ in their Review/);
  const wrongKind = chief({ ...both, readback: (status) => ({ ...status, description: status.description.replace('structured', 'tracked') }) });
  assert.deepEqual(wrongKind.written, [wrongKind.expected]);
  assert.equal(wrongKind.calls.at(-1), 'readback');
  assert.ok(wrongKind.error instanceof Error);
});

// new behaviour: #490. An ordinary sign-off review is eligible. The comparison is with the fetched
// main itself, including a guard added only there, and a Home judges settings without loading product code.
test('490 ANTI-REGRESSION: Chief writer eligibility', (t) => {
  const { chief, repository, worktree, commit } = deferralHarness(t);
  const accepts = (options) => {
    const { written, expected, error } = chief(options);
    assert.ifError(error);
    assert.deepEqual(written, [expected], 'one Chief status at the approved head');
  };
  const refuses = (options, label) => {
    const { written, error } = chief(options);
    assert.deepEqual(written, [], label);
    assert.ok(error instanceof Error, label);
  };
  commit(worktree, 'src/feature.mjs', 'export const enabled = true;\n');
  accepts({});
  for (const options of [{ failed: true }, { deferred: true }, { shownGap: 'Untested: macOS' }, { marked: true },
    { existing: 'unreadable' }, { coordinated: true }]) refuses(options, JSON.stringify(options));
  for (const existing of ['owner', 'chief']) {
    const { written, error } = chief({ existing });
    assert.ifError(error);
    assert.deepEqual(written, [], `covering ${existing} approval stays in place`);
  }
  const main = realGit(repository, 'rev-parse', 'origin/main');
  const manifest = (paths) => JSON.stringify({ canonical: BOARD_SLUG, entries: paths.map((path) => ({ path, sha256: 'a'.repeat(64) })) });
  const file = '.agents/factory-manifest.json';
  commit(worktree, file, manifest([]));
  commit(repository, file, manifest([]));
  const common = realGit(repository, 'rev-parse', 'HEAD');
  for (const path of ['src/.claude/hooks/check.mjs', 'docs/THREAT-MODEL.md', '.agents/Guard-Loosenings.md',
    '.agents/guard-loosenings/fixture.md', file]) {
    commit(repository, path, path === file ? manifest(['scripts/gates/check']) : 'guard\n');
    realGit(repository, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    refuses({}, path);
    realGit(repository, 'revert', '--no-edit', 'HEAD');
  }
  realGit(repository, 'update-ref', 'refs/remotes/origin/main', common);
  accepts({});

  const marker = join(repository, 'classifier-ran');
  const classifier = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'ran'); export const settingsChangeTiers = () => [];`;
  const enrolled = enrolledHome(t, undefined, { approving: true, classifier });
  const blob = (path) => realGit(enrolled.clone, 'rev-parse', `origin/main:${path}`);
  const policy = digestOf(`${ENROLLED_REPOSITORY.toLowerCase()}\n${blob('.agents/factory-settings.json')}\n${blob('scripts/lib/runtimes.mjs')}`);
  const settings = (hash) => ({ context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${hash}` });
  refuses({ enrolled }, 'unapproved Tier 3');
  refuses({ enrolled, existing: settings('0'.repeat(64)) }, 'another settings policy');
  accepts({ enrolled, existing: settings(policy) });
  commit(enrolled.worktree, '.agents/factory-settings.json', JSON.stringify({ version: 1, seats: {}, planApproval: true, waitForOwner: 'always' }));
  commit(enrolled.clone, '.agents/factory-settings.json', JSON.stringify({ version: 1, seats: {}, planApproval: true, waitForOwner: 'when-needed' }));
  realGit(enrolled.clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  accepts({ enrolled });
  assert.equal(existsSync(marker), false, 'the product classifier never ran');

  // The policy blob must be read, even for a code-only diff. Keep the upload program local.
  const oid = realGit(repository, 'rev-parse', `${main}:.agents/factory-settings.json`);
  const upload = join(repository, 'upload.sh').replaceAll('\\', '/');
  const fetched = join(repository, 'attempted-fetch').replaceAll('\\', '/');
  writeFileSync(upload, `: > '${fetched}'\nexit 1\n`);
  for (const [key, value] of [['remote.planted.url', repository], ['remote.planted.promisor', 'true'],
    ['remote.planted.uploadpack', `sh '${upload}'`], ['core.repositoryformatversion', '1'], ['extensions.partialClone', 'planted']]) {
    realGit(repository, 'config', key, value);
  }
  rmSync(join(repository, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
  for (const root of [repository, worktree]) rmSync(join(root, '.agents', 'factory-settings.json'));
  spawnSync('git', ['cat-file', 'blob', oid], { cwd: repository, env: gitEnvironment() });
  assert.ok(existsSync(fetched), 'the missing-object trap is live');
  rmSync(fetched);
  refuses({}, 'missing policy object');
  assert.equal(existsSync(fetched), false, 'no lazy fetch');
});

// new behaviour: #490. Each change happens during the last slow read, after any earlier proof.
test('490 ANTI-REGRESSION: Chief writer final authority', (t) => {
  const { chief } = deferralHarness(t);
  const success = (options) => {
    const { written, expected, calls, error } = chief(options);
    assert.ifError(error);
    assert.deepEqual(written, [expected], 'one Chief write, including after a lost response');
    assert.deepEqual(calls.slice(-3), ['status', 'write', 'readback']);
    assert.ok(calls.includes('pull') && calls.includes('marker'));
  };
  success({});
  const changeWindow = ({ state, window }, patch) => writeFileSync(join(state, 'delegation.json'), JSON.stringify({ ...window, ...patch }));
  const newer = ({ home, fields }, patch, ended = false) => writeAsk(home, 't4', 2, {
    fields: { ...fields, askedAt: fields.askedAt + 1, ...patch }, files: ended ? { end: TAB } : {},
  });
  const clock = Date.now();
  let now = clock;
  t.mock.method(Date, 'now', () => now);
  const changes = {
    closed: (fx) => changeWindow(fx, { state: 'off', closedAt: now }),
    expired: (fx) => { now = fx.window.until; },
    cutoff: (fx) => { now = fx.at + 20_001; },
    withdrawn: ({ state, askId }) => appendChiefAudit(state, { event: 'withdrawn', window: CHIEF_WINDOW, askId, at: now }),
    corrupt: ({ state }) => appendFileSync(chiefAuditFile(state), 'not JSON\n'),
    'wrong hash': ({ folder }) => appendFileSync(join(folder, 'answer.json'), ' '),
    'missing take': ({ folder }) => rmSync(join(folder, 'taken.json')),
    'missing end': ({ folder }) => rmSync(join(folder, 'end.json')),
    'another receipt': ({ folder }) => writeFileSync(join(folder, 'end.json'), JSON.stringify({ reason: 'delivered', via: 'tab' })),
    newer: (fx) => newer(fx, {}),
    ended: (fx) => newer(fx, {}, true),
    tied: (fx) => newer(fx, { askedAt: fx.fields.askedAt }),
  };
  for (const [name, duringRead] of Object.entries(changes)) {
    now = clock;
    const { error, written, calls } = chief({ duringRead, expiring: name === 'expired' });
    assert.equal(calls.at(-1), 'status', name);
    assert.ok(error instanceof Error, name);
    assert.deepEqual(written, [], name);
  }
  success({ duringRead: (fx) => newer(fx, { card: '8' }) });
  success({ uncertain: true });
  for (const readback of ['absent', 'unreadable']) {
    const { written, expected, calls, error } = chief({ uncertain: true, readback });
    assert.ok(error instanceof Error, readback);
    assert.deepEqual(written, [expected]);
    assert.deepEqual(calls.slice(-3), ['status', 'write', 'readback']);
  }
});

// new behaviour: the owner's approval of a job's deferred findings is the commit status `fabraik/owner-deferral` that
// `approve-deferral` writes on the pull request head he was shown, its description naming the deferred count and the
// review fingerprint: the SHA-256 of the published body from its one `## Review` line through its last non-empty line,
// each line followed by a line feed, computed here over the literal suffix the fixture ends with. A stale head, a
// fingerprint that differs, a write-up deferring nothing that discloses no testing gap, and one with a second `## Review`
// line each exit 1 writing nothing; a repeat whose approval is already the latest writes nothing; a malformed argument
// exits 2 before any read. The expected outcomes come from card #213's acceptance criteria 1 and 2 and the owner's answer
// that the approval stamps the exact commit and review he was shown. The fixture fixes the pull request read as the
// repository's open-branch read, the GraphQL read of the open pull requests of `job/<card>` naming its owner and name.
test("ANTI-REGRESSION: approve-deferral writes the owner's approval only for the exact head and review he was shown", async (t) => {
  const { HEAD, PULL_URL, otherStatus, run: runHarness } = deferralHarness(t);
  const STALE = 'e'.repeat(40);
  const reviewSection = (review) => ['', review, '', '<details>', '<summary>Review findings</summary>', '',
    '- The retry message names no cause; deferred to #214.', '', '</details>', ''].join('\n');
  const deferredSection = reviewSection('Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1');
  const settledSection = reviewSection('Review: tier=code rounds=1 raised=1 fixed=1 dismissed=0 deferred=0');
  // The fingerprint of a body that ends with `## Review` and then `section`, as `bodyWith` writes it.
  const fingerprintOf = (section) => createHash('sha256').update(`## Review\n${section}`).digest('hex');
  const bodyWith = (section) => `## Summary\n\nCard 7 ships the retry.\n\n## Evidence\n\n${RECEIPT}\nReviewed commit: ${HEAD}\nFailed: none\nUntested: none\nUndo: easy\n\n## Not done\n\nNothing\n\n## Review\n${section}`;
  // A second `## Review` line inside a fence after the findings, so the body's readers see one Review section.
  const fencedSecondSection = `${deferredSection}\n\`\`\`text\n## Review\n\`\`\`\n`;
  const description = `Owner approved 1 deferred finding at review ${fingerprintOf(deferredSection)}`;
  const approvalStatus = { context: 'fabraik/owner-deferral', state: 'success', description, target_url: PULL_URL };
  const olderApprovalStatus = { ...approvalStatus, target_url: null };
  /** @param {string[]} args @param {{ body?: string, statuses?: object[], base?: string }} [fixture] */
  const run = (args, fixture) => runHarness(args, { body: bodyWith(deferredSection), ...fixture });
  const approve = (head, review, pull = PULL_URL) => ['approve-deferral', '--card=7', `--head=${head}`, `--review=${review}`, `--pull=${pull}`];

  // Each row: its label, the command, the pull request body and head statuses, and the exit code, the writes and, on
  // exit 0, what it says. A refusal is one `owner-queue: ` line on stderr, matching the row's `stderr` where it has one.
  const rows = [
    { row: 'the exact head and review', args: approve(HEAD, fingerprintOf(deferredSection)), code: 0,
      writes: [{ endpoint: `repos/${BOARD_SLUG}/statuses/${HEAD}`, fields: { state: 'success', context: 'fabraik/owner-deferral', description, target_url: PULL_URL } }],
      said: `owner-queue: card 7: deferral approved at ${HEAD}` },
    { row: 'a pull request URL that is not the one open for the job', args: approve(HEAD, fingerprintOf(deferredSection), `https://github.com/${BOARD_SLUG}/pull/914`), code: 1 },
    { row: 'a pull request on a base other than main', args: approve(HEAD, fingerprintOf(deferredSection)), fixture: { base: 'develop' }, code: 1 },
    { row: 'an older approval at the head that names no pull request is written again', args: approve(HEAD, fingerprintOf(deferredSection)),
      fixture: { statuses: [otherStatus, olderApprovalStatus] }, code: 0,
      writes: [{ endpoint: `repos/${BOARD_SLUG}/statuses/${HEAD}`, fields: { state: 'success', context: 'fabraik/owner-deferral', description, target_url: PULL_URL } }],
      said: `owner-queue: card 7: deferral approved at ${HEAD}` },
    { row: 'a stale head', args: approve(STALE, fingerprintOf(deferredSection)), code: 1 },
    { row: 'a review fingerprint that differs', args: approve(HEAD, 'f'.repeat(64)), code: 1 },
    { row: 'a write-up deferring nothing', args: approve(HEAD, fingerprintOf(settledSection)), fixture: { body: bodyWith(settledSection) }, code: 1 },
    { row: 'a repeat whose approval is already the latest', args: approve(HEAD, fingerprintOf(deferredSection)),
      fixture: { statuses: [otherStatus, approvalStatus] }, code: 0, said: 'already approved' },
    { row: 'a second `## Review` line inside a fence after the findings', args: approve(HEAD, fingerprintOf(fencedSecondSection)),
      fixture: { body: bodyWith(fencedSecondSection) }, code: 1, stderr: /needs exactly one ## Review line/ },
  ];
  const observed = [];
  for (const { row, args, fixture, code: expectedCode, stderr } of rows) {
    const { code, logged, errors, writes } = await run(args, fixture);
    const last = logged.at(-1) ?? '';
    observed.push({
      row, code, writes,
      said: code === 0 ? (/already approved/.test(last) ? 'already approved' : last) : undefined,
      refused: expectedCode === 1 ? errors.length === 1 && errors[0].startsWith('owner-queue: ') && (stderr?.test(errors[0]) ?? true) : errors,
    });
  }
  assert.deepEqual(observed, rows.map(({ row, code, writes = [], said }) => ({ row, code, writes, said, refused: code === 1 ? true : [] })));

  // A malformed argument exits 2 with the usage line before any read.
  const shapes = [
    approve(HEAD.slice(1), fingerprintOf(deferredSection)),
    approve(HEAD.toUpperCase(), fingerprintOf(deferredSection)),
    approve(HEAD, fingerprintOf(deferredSection).slice(1)),
    approve(HEAD, fingerprintOf(deferredSection).toUpperCase()),
    ['approve-deferral', '--card=7', `--head=${HEAD}`],
    ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(deferredSection)}`],
    approve(HEAD, fingerprintOf(deferredSection), 'not a url'),
    approve(HEAD, fingerprintOf(deferredSection), `https://github.com/${BOARD_SLUG}/pull/913 x`),
    approve(HEAD, fingerprintOf(deferredSection), `https://github.com/${BOARD_SLUG}/issues/913`),
    ['approve-deferral', '--card=0', `--head=${HEAD}`, `--review=${fingerprintOf(deferredSection)}`, `--pull=${PULL_URL}`],
    [...approve(HEAD, fingerprintOf(deferredSection)), 'extra'],
  ];
  const entered = [];
  for (const args of shapes) {
    const { code, logged, errors, calls } = await run(args);
    entered.push({ args, code, logged, usage: errors.length === 1 && errors[0].startsWith('usage: node scripts/owner-queue.mjs'), calls });
  }
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, logged: [], usage: true, calls: 0 })));
});

// new behaviour: with `--kind=testing-gaps` and the question text as `--shown`, `approve-deferral` writes the owner's
// approval of a review that defers nothing but discloses Failed or Untested lines, the description
// `Owner accepted disclosed testing gaps at review <fingerprint>` with the pull request URL, only where the head and
// the fingerprint are the live ones, the write-up is a plain review deferring nothing with no fallback declaration and
// both labels, and the disclosed lines of the question equal those of the pull request body one for one in order. Every
// other row exits 1 writing nothing; a repeat writes nothing; an unknown kind or a missing question exits 2 before any
// read. The expected outcomes come from the plan's C3a table over card #522's acceptance criteria, and each
// fingerprint is the SHA-256 of the disclosed lines and the Review suffix, computed here by hand.
test("ANTI-REGRESSION: approve-deferral records a zero-deferred review's testing gaps only for the exact head, review, disclosed lines and kind shown", async (t) => {
  const { HEAD, PULL_URL, otherStatus, run } = deferralHarness(t);
  const FAILED = 'Failed: the retry race test fails on slow disks';
  const UNTESTED = 'Untested: the Windows runner';
  const DISCLOSED = [FAILED, UNTESTED];
  const reviewLine = (counts) => `Review: tier=code rounds=1 ${counts}`;
  const ZERO = reviewLine('raised=1 fixed=1 dismissed=0 deferred=0');
  const findings = ['<details>', '<summary>Review findings</summary>', '', '- The retry message names no cause; fixed.', '', '</details>', ''];
  const section = (...lines) => ['', ...lines].join('\n');
  const plain = section(ZERO, '', ...findings);
  const declaration = 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.';
  const bodyOf = (reviewSection, lines = DISCLOSED) => `## Summary\n\nCard 7 ships the retry.\n\n## Evidence\n\nPassed: focused tests.\n${lines.join('\n')}\n${RECEIPT}\nReviewed commit: ${HEAD}\nUndo: easy\n\n## Not done\n\nNothing\n\n## Review\n${reviewSection}`;
  // The SHA-256 of the disclosed lines, each then a line feed, and the body from its `## Review` line through its last
  // non-empty line, each line followed by a line feed.
  const fingerprintOf = (reviewSection, lines = DISCLOSED) => createHash('sha256').update(`${[...lines, `## Review\n${reviewSection}`].join('\n')}`).digest('hex');
  const shownOf = (lines) => ['Card 7 is ready to merge, with these testing gaps accepted:', '', ...lines, '', 'Approval covers the review shown.'].join('\n');
  const descriptionOf = (reviewSection, lines) => `Owner accepted disclosed testing gaps at review ${fingerprintOf(reviewSection, lines)}`;
  const gaps = (reviewSection, lines = DISCLOSED, shown = lines) => ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(reviewSection, lines)}`,
    `--pull=${PULL_URL}`, '--kind=testing-gaps', `--shown=${shownOf(shown)}`];
  const written = (reviewSection, lines = DISCLOSED) => [{ endpoint: `repos/${BOARD_SLUG}/statuses/${HEAD}`,
    fields: { state: 'success', context: 'fabraik/owner-deferral', description: descriptionOf(reviewSection, lines), target_url: PULL_URL } }];
  const fixtureOf = (reviewSection, lines = DISCLOSED, statuses) => ({ body: bodyOf(reviewSection, lines), statuses });
  const unbalanced = section(reviewLine('raised=2 fixed=1 dismissed=0 deferred=0'), '', ...findings);
  const unreadable = section(reviewLine('raised=one fixed=1 dismissed=0 deferred=0'), '', ...findings);
  const noRounds = section('Review: tier=code rounds=0 raised=0 fixed=0 dismissed=0 deferred=0', '', ...findings);
  const collapsed = section('<details>', '<summary>Review</summary>', '', ZERO, '', '</details>', '');
  const fallback = section(ZERO, '', declaration, '', ...findings);
  const deferring = section(reviewLine('raised=1 fixed=0 dismissed=0 deferred=1'), '', ...findings);
  const NOTHING = ['Failed: none', 'Untested: none'];
  const BLANK = ['Failed: none', 'Untested:'];
  const approvedStatus = { context: 'fabraik/owner-deferral', state: 'success', description: descriptionOf(plain), target_url: PULL_URL };

  // Each row: its label, the command, the pull request body and head statuses, and the exit code, the writes and, on
  // exit 0, what it says. A refusal is one `owner-queue: ` line on stderr.
  const rows = [
    { row: 'exact', args: gaps(plain), fixture: fixtureOf(plain), code: 0, writes: written(plain), said: 'approved at the head' },
    { row: 'shown omits a line', args: gaps(plain, DISCLOSED, [FAILED]), fixture: fixtureOf(plain), code: 1 },
    { row: 'shown adds an extra Untested line', args: gaps(plain, DISCLOSED, [FAILED, UNTESTED, 'Untested: the macOS runner']), fixture: fixtureOf(plain), code: 1 },
    { row: 'edited line', args: gaps(plain, DISCLOSED, [FAILED, 'Untested: the Linux runner']), fixture: fixtureOf(plain), code: 1 },
    { row: 'unbalanced', args: gaps(unbalanced), fixture: fixtureOf(unbalanced), code: 1 },
    { row: 'unreadable', args: gaps(unreadable), fixture: fixtureOf(unreadable), code: 1 },
    { row: 'rounds=0', args: gaps(noRounds), fixture: fixtureOf(noRounds), code: 1 },
    { row: 'collapsed Review line', args: gaps(collapsed), fixture: fixtureOf(collapsed), code: 1 },
    { row: 'fallback-declared', args: gaps(fallback), fixture: fixtureOf(fallback), code: 1 },
    { row: 'nothing disclosed', args: gaps(plain, NOTHING), fixture: fixtureOf(plain, NOTHING), code: 1 },
    { row: 'blank-only disclosure', args: gaps(plain, BLANK), fixture: fixtureOf(plain, BLANK), code: 1 },
    { row: 'testing-gaps on a deferring body', args: gaps(deferring), fixture: fixtureOf(deferring), code: 1 },
    { row: 'deferral on an eligible zero body', args: ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(plain)}`, `--pull=${PULL_URL}`],
      fixture: fixtureOf(plain), code: 1 },
    { row: 'repeat', args: gaps(plain), fixture: fixtureOf(plain, DISCLOSED, [otherStatus, approvedStatus]), code: 0, said: 'already approved' },
  ];
  const observed = [];
  for (const { row, args, fixture, code: expectedCode } of rows) {
    const { code, logged, errors, writes } = await run(args, fixture);
    const last = logged.at(-1) ?? '';
    observed.push({
      row, code, writes,
      said: code === 0 ? (/already approved/.test(last) ? 'already approved' : last.includes(HEAD) ? 'approved at the head' : last) : undefined,
      refused: expectedCode === 1 ? errors.length === 1 && errors[0].startsWith('owner-queue: ') : errors,
    });
  }
  assert.deepEqual(observed, rows.map(({ row, code, writes = [], said }) => ({ row, code, writes, said, refused: code === 1 ? true : [] })));

  // An unknown kind, the testing-gaps kind without the question, and the deferral kind, named or default, with one, exit 2 with the usage line before any read.
  const base = ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(plain)}`, `--pull=${PULL_URL}`];
  const shapes = [
    [...base, '--kind=testing-gaps'],
    [...base, '--kind=other', `--shown=${shownOf(DISCLOSED)}`],
    [...base, '--kind=deferral', `--shown=${shownOf(DISCLOSED)}`],
    [...base, `--shown=${shownOf(DISCLOSED)}`],
  ];
  const entered = [];
  for (const args of shapes) {
    const { code, logged, errors, calls } = await run(args, fixtureOf(plain));
    entered.push({ args, code, logged, usage: errors.length === 1 && errors[0].startsWith('usage: node scripts/owner-queue.mjs'), calls });
  }
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, logged: [], usage: true, calls: 0 })));
});

// new behaviour: card #522, repair of the testing-gaps writer. A body with an unclosed HTML comment, a raw label line the
// guard reads differently, or a code-tier review naming the Greptile owner skip in a collapsed block takes no approval; a
// template-shaped body whose collapsed Decision card repeats the Evidence section's Failed and Untested lines
// word for word does, where the question lists each disclosed line once in body order. Each fingerprint is the SHA-256 of
// the body's disclosed lines in body order, repeats included, and its Review suffix, computed here by hand. Oracle: the
// owner's answer of the label-line rule.
test('ANTI-REGRESSION: approve-deferral for testing gaps refuses an unclosed comment, a label line read differently or an owner skip, and accepts a Decision card that mirrors the disclosed lines', async (t) => {
  const { HEAD, PULL_URL, run } = deferralHarness(t);
  const FAILED = 'Failed: the retry race test fails on slow disks';
  const UNTESTED = 'Untested: the Windows runner';
  const ZERO = 'Review: tier=code rounds=1 raised=1 fixed=1 dismissed=0 deferred=0';
  const findings = ['<details>', '<summary>Review findings</summary>', '', '- The retry message names no cause; fixed.', '', '</details>', ''];
  const plain = ['', ZERO, '', ...findings].join('\n');
  const shownOf = (lines) => ['Card 7 is ready to merge, with these testing gaps accepted:', '', ...lines, '', 'Approval covers the review shown.'].join('\n');
  const fingerprintOf = (reviewSection, lines) => createHash('sha256').update([...lines, `## Review\n${reviewSection}`].join('\n')).digest('hex');
  const bodyOf = (evidence, reviewSection) => `## Summary\n\nCard 7 ships the retry.\n\n## Evidence\n\n${evidence}\n${RECEIPT}\nReviewed commit: ${HEAD}\nUndo: easy\n\n## Not done\n\nNothing\n\n## Review\n${reviewSection}`;
  const mirrored = bodyOf(['Passed: focused tests.', FAILED, UNTESTED, '', '<details>', '', '<summary>Decision card</summary>', '', '**Checks:**',
    'Passed: focused tests.', FAILED, UNTESTED, '', '</details>'].join('\n'), plain);
  const unclosed = `${plain}<!-- trailing\n`;
  const skipped = ['', ZERO, '', '<details>', '<summary>Notes</summary>', '', 'Greptile review: skipped by owner', '', '</details>', ''].join('\n');
  const gaps = (reviewSection, lines) => ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(reviewSection, lines)}`,
    `--pull=${PULL_URL}`, '--kind=testing-gaps', `--shown=${shownOf([FAILED, UNTESTED])}`];
  const fencedExample = bodyOf(`Passed: focused tests.\n${FAILED}\n${UNTESTED}\n\n\`\`\`\nUntested: example\n\`\`\``, plain);
  const fencedShown = shownOf([FAILED, UNTESTED, '', '```', 'Untested: the macOS runner', '```']);
  const written = (reviewSection, lines) => [{ endpoint: `repos/${BOARD_SLUG}/statuses/${HEAD}`, fields: { state: 'success', context: 'fabraik/owner-deferral',
    description: `Owner accepted disclosed testing gaps at review ${fingerprintOf(reviewSection, lines)}`, target_url: PULL_URL } }];
  const rows = [
    { row: 'an unclosed comment after the review', body: bodyOf(`Passed: focused tests.\n${FAILED}\n${UNTESTED}`, unclosed), args: gaps(unclosed, [FAILED, UNTESTED]), code: 1, writes: [] },
    { row: 'a code-tier owner skip in a collapsed block', body: bodyOf(`Passed: focused tests.\n${FAILED}\n${UNTESTED}`, skipped), args: gaps(skipped, [FAILED, UNTESTED]), code: 1, writes: [] },
    { row: 'a fenced Untested example in Evidence', body: fencedExample, args: gaps(plain, [FAILED, UNTESTED]), code: 1, writes: [] },
    { row: 'a Decision card repeating the disclosed lines', body: mirrored, args: gaps(plain, [FAILED, UNTESTED, FAILED, UNTESTED]), code: 0, writes: written(plain, [FAILED, UNTESTED, FAILED, UNTESTED]) },
    { row: 'a question showing a fenced extra Untested line', body: bodyOf(`Passed: focused tests.\n${FAILED}\n${UNTESTED}`, plain), args: [...gaps(plain, [FAILED, UNTESTED]).slice(0, -1), `--shown=${fencedShown}`], code: 1, writes: [] },
  ];
  const observed = [];
  const refusals = {};
  for (const { row, body, args } of rows) {
    const { code, writes, errors } = await run(args, { body });
    observed.push({ row, code, writes });
    refusals[row] = errors.join('\n');
  }
  assert.deepEqual(observed, rows.map(({ row, code, writes }) => ({ row, code, writes })));
  // The refusal names the fenced line by its label and its 1-based number counting every line break, never its text.
  const number = fencedExample.split(/\r\n|[\n\r\p{Zl}\p{Zp}]/u).indexOf('Untested: example') + 1;
  const refused = refusals['a fenced Untested example in Evidence'];
  assert.ok(number > 0 && refused.includes(`shows the Untested label at line ${number},`) && !refused.includes('example'), refused);
  const askedNumber = fencedShown.split(/\r\n|[\n\r\p{Zl}\p{Zp}]/u).indexOf('Untested: the macOS runner') + 1;
  const askedRefusal = refusals['a question showing a fenced extra Untested line'];
  assert.ok(askedNumber > 0 && askedRefusal.includes(`the question shown shows the Untested label at line ${askedNumber},`) && !askedRefusal.includes('macOS'), askedRefusal);
});

// new behaviour: card #541 acceptance criterion 3. approve-deferral passes the same approval readiness on the saved
// write-up, the published body and the pull request's delivery state before it writes: a saved write-up whose only
// difference is trailing empty lines, and a valid pending Run-before-merge record identical in both bodies, are written;
// a saved Review that differs, a published body without a run-log receipt, a review naming a stale commit, an armed
// auto-merge request or a merge-queue entry, prose after the Review block, a run-before-merge sentinel with no record and
// an incomplete open pull request connection each exit 1 with one refusal and write nothing. `--review` is always the
// published body's fingerprint, computed here by hand over its Review suffix, which discloses nothing. Oracle: the
// plan's fixed sentences, today's head and receipt texts of publishCheck, and the `owner-queue: ` refusal prefix of
// scripts/owner-queue.mjs; the record's form is merge-on-evidence.md's Pending evidence block. new behaviour: card #700
// claim C3, a deferral whose review findings record is whole in both bodies is written, and one damaged in both by one
// space writes nothing; oracle: the plan's literal record and message.
test("ANTI-REGRESSION: approve-deferral writes nothing where the shared approval readiness fails on the saved write-up, the published body or the pull request's delivery state", async (t) => {
  const { HEAD, PULL_URL, run } = deferralHarness(t);
  const STALE = 'e'.repeat(40);
  const reviewSection = (finding, after = '') => ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', '<details>', '<summary>Review findings</summary>', '',
    `- ${finding}`, '', '</details>', after].join('\n');
  const SECTION = reviewSection('The retry message names no cause; deferred to #214.');
  const OTHER_SECTION = reviewSection('The retry message names no cause; deferred to #215.');
  const PROSE_SECTION = reviewSection('The retry message names no cause; deferred to #214.', '\nThe retry note sits outside the block.\n');
  const UNCLOSED_SECTION = SECTION.replace('\n</details>', '');
  // A Review section in the renderer's layout, its review findings record holding `json`.
  const recordSection = (json) => ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', '<details>', '', '<summary>Review findings</summary>', '',
    '```json fabraik-review-findings', json, '```', '', '- F1 The retry message names no cause; deferred to #214.', '', '</details>', ''].join('\n');
  const RECORDED_SECTION = recordSection('{"format":1,"findings":[{"id":"F1","disposition":"deferred","followUp":214}]}');
  const DAMAGED_SECTION = recordSection('{"format":1,"findings":[ {"id":"F1","disposition":"deferred","followUp":214}]}');
  // The SHA-256 of `## Review` and `section` through its last non-empty line, each line followed by a line feed.
  const fingerprintOf = (section) => createHash('sha256').update(`## Review\n${section.replace(/\n+$/, '')}\n`).digest('hex');
  /** @param {{ section?: string, receipt?: boolean, reviewed?: string, passed?: string, untested?: string, record?: string[] }} [fields] */
  const bodyOf = ({ section = SECTION, receipt = true, reviewed = HEAD, passed, untested = 'none', record = [] } = {}) => [
    '## Summary', '', 'Card 7 ships the retry.', '', '## Evidence', '', ...(receipt ? [RECEIPT] : []), `Reviewed commit: ${reviewed}`,
    ...(passed ? [passed] : []), 'Failed: none', `Untested: ${untested}`, ...record, 'Undo: easy', '', '## Not done', '', 'Nothing', '', '## Review',
  ].join('\n') + '\n' + section;
  const approve = (section = SECTION) => ['approve-deferral', '--card=7', `--head=${HEAD}`, `--review=${fingerprintOf(section)}`, `--pull=${PULL_URL}`];
  const PENDING = ['Run-before-merge: Windows comparison | pending'];
  const STRAY_UNCLOSED_SECTION = `\n</details>\n${UNCLOSED_SECTION}`;
  const PASSED = 'Passed: focused tests and Windows comparison.';
  const PASSED_RECORD = `Run-before-merge: Windows comparison | passed | ${HEAD} | https://github.com/example/project/actions/runs/123`;
  const OTHER_URL = 'https://github.com/other-owner/other-repo/pull/913';
  const UNPARSED_HOST_URL = `https://256.256.256.256/${BOARD_SLUG}/pull/913`;
  const QUEUED = 'owner-queue: acts only on a pull request with no auto-merge request or merge-queue entry: #913 has one; disable it first';

  // Each row: its label, the command, the fixture, and the exit code, the number of status writes and the stderr lines.
  const rows = [
    { row: 'a saved write-up ending in empty lines the published body lacks', args: approve(),
      fixture: { body: bodyOf().replace(/\n+$/, ''), saved: `${bodyOf().replace(/\n+$/, '')}\n\n\n` }, code: 0, writes: 1, errors: [] },
    { row: 'a valid pending Run-before-merge record identical in both bodies', args: approve(),
      fixture: { body: bodyOf({ passed: 'Passed: focused tests.', untested: 'run-before-merge', record: PENDING }) }, code: 0, writes: 1, errors: [] },
    { row: 'a saved Review that differs', args: approve(), fixture: { body: bodyOf(), saved: bodyOf({ section: OTHER_SECTION }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up and the pull request body of job/7 differ in their Review or disclosed Failed and Untested lines: publish the saved write-up again'] },
    { row: 'a published body without a run-log receipt', args: approve(), fixture: { body: bodyOf({ receipt: false }), saved: bodyOf() }, code: 1, writes: 0,
      errors: ['owner-queue: publishes nothing: the pull request body of job/7 carries no run-log receipt'] },
    { row: 'both bodies naming a stale reviewed commit', args: approve(), fixture: { body: bodyOf({ reviewed: STALE }) }, code: 1, writes: 0,
      errors: [`owner-queue: publishes only the head its review named: the review covered ${STALE}, not ${HEAD}. Check the saved write-up.`] },
    { row: 'an armed auto-merge request', args: approve(), fixture: { body: bodyOf(), delivery: { autoMergeRequest: { enabledAt: '2026-11-04T12:00:00Z' } } },
      code: 1, writes: 0, errors: [QUEUED] },
    { row: 'a merge-queue entry', args: approve(), fixture: { body: bodyOf(), delivery: { isInMergeQueue: true } }, code: 1, writes: 0, errors: [QUEUED] },
    { row: 'both bodies with prose after the Review block', args: approve(PROSE_SECTION), fixture: { body: bodyOf({ section: PROSE_SECTION }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up has text after the first <details> of its ## Review section outside a collapsed block: move it inside the block'] },
    { row: 'both bodies reading run-before-merge with no record', args: approve(), fixture: { body: bodyOf({ untested: 'run-before-merge' }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up reads Untested: run-before-merge without one valid pending Run-before-merge record matching the other body under ## Evidence'] },
    { row: 'an open pull request connection counting two with one node', args: approve(), fixture: { body: bodyOf(), totalCount: 2 }, code: 1, writes: 0,
      errors: ['owner-queue: the open pull requests of job/7 are unreadable'] },
    { row: 'both bodies with an unclosed details block in the Review section', args: approve(UNCLOSED_SECTION), fixture: { body: bodyOf({ section: UNCLOSED_SECTION }) },
      code: 1, writes: 0, errors: ['owner-queue: the saved write-up leaves a <details> block of its ## Review section unclosed: close it'] },
    { row: 'both bodies with a record that has not passed and no sentinel', args: approve(),
      fixture: { body: bodyOf({ passed: 'Passed: focused tests.', record: ['Run-before-merge: Windows comparison | maybe'] }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up carries a Run-before-merge record that has not passed while its Untested line does not read run-before-merge'] },
    // Card #541 review repair R2: a stray </details> before an unclosed block, a passed record the published body drops,
    // and a pull request whose URL names another repository, given as `--pull` too.
    { row: 'both bodies with a stray closing details tag before an unclosed block', args: approve(STRAY_UNCLOSED_SECTION),
      fixture: { body: bodyOf({ section: STRAY_UNCLOSED_SECTION }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up closes a <details> block of its ## Review section that it never opened: remove the stray </details>'] },
    { row: 'a saved passed Run-before-merge record the published body drops', args: approve(),
      fixture: { body: bodyOf({ passed: PASSED }), saved: bodyOf({ passed: PASSED, record: [PASSED_RECORD] }) }, code: 1, writes: 0,
      errors: ['owner-queue: the saved write-up and the pull request body of job/7 carry different Run-before-merge records: publish the saved write-up again'] },
    { row: 'a pull request whose URL names another repository', args: [...approve().slice(0, -1), `--pull=${OTHER_URL}`],
      fixture: { body: bodyOf(), delivery: { url: OTHER_URL } }, code: 1, writes: 0, errors: ['owner-queue: the pull request of job/7 is malformed'] },
    // Card #541 review repair pass 3: a pull request whose URL host no URL parser accepts, given as `--pull` too.
    { row: 'a pull request whose URL host no URL parser accepts', args: [...approve().slice(0, -1), `--pull=${UNPARSED_HOST_URL}`],
      fixture: { body: bodyOf(), delivery: { url: UNPARSED_HOST_URL } }, code: 1, writes: 0, errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { row: 'both bodies carrying a whole review findings record', args: approve(RECORDED_SECTION), fixture: { body: bodyOf({ section: RECORDED_SECTION }) },
      code: 0, writes: 1, errors: [] },
    { row: 'both bodies carrying a review findings record damaged by one space', args: approve(DAMAGED_SECTION), fixture: { body: bodyOf({ section: DAMAGED_SECTION }) },
      code: 1, writes: 0, errors: ['owner-queue: the saved write-up has a damaged review findings record: it is not in the form the renderer writes. Render it again with node scripts/job-evidence.mjs and copy the whole block'] },
  ];
  const actual = {};
  const expected = {};
  for (const { row, args, fixture, code, writes, errors } of rows) {
    const outcome = await run(args, fixture);
    actual[row] = { code: outcome.code, writes: outcome.writes.length, errors: outcome.errors };
    expected[row] = { code, writes, errors };
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: card #541 acceptance criteria 2 and 4. `prepare-approval` reads what the writer reads and prints one JSON
// line: `ready-to-ask` (exit 0) with the `Approval covers` line the question ends on, for a deferral, testing gaps and a
// settings change past Tier 2, and for a valid pending Run-before-merge record; `already-approved` (exit 3, no `covers`)
// where the head's status already covers that review or settings policy; and `repair-required` (exit 4) naming every
// cause, each with the reason and detail the approval readiness gives. A malformed argument exits 2 with the usage line
// before any read, and no row writes a status. Each fingerprint is the SHA-256 of the disclosed lines and the Review
// suffix, and the settings policy the SHA-256 of the repository's lower-cased name and fetched main's settings and
// classifier blob ids, computed here by hand. Oracle: the plan's Design for prepare-approval's verdicts, keys and exit
// codes, its fixed finding sentences and the slice 1 settled wording, and the Approval covers line of merge-on-evidence.md
// as queue.mjs's APPROVAL_LINE reads it.
test("ANTI-REGRESSION: prepare-approval prints ready-to-ask with the Approval covers line, already-approved where the head's status covers it, and repair-required naming each cause", async (t) => {
  const { HEAD, PULL_URL, otherStatus, run } = deferralHarness(t);
  const settings = deferralHarness(t, { settingsChange: true });
  const SAVED = 'the saved write-up';
  const PUBLISHED = 'the pull request body of job/7';
  const DEFERRED = 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1';
  const ZERO = 'Review: tier=code rounds=1 raised=1 fixed=1 dismissed=0 deferred=0';
  const reviewSection = (finding, after = '', review = DEFERRED) => ['', review, '', '<details>', '<summary>Review findings</summary>', '',
    `- ${finding}`, '', '</details>', after].join('\n');
  const SECTION = reviewSection('The retry message names no cause; deferred to #214.');
  const OTHER_SECTION = reviewSection('The retry message names no cause; deferred to #215.');
  const PROSE_SECTION = reviewSection('The retry message names no cause; deferred to #214.', '\nThe retry note sits outside the block.\n');
  const UNSETTLED_SECTION = reviewSection('The retry message names no cause; deferred to #214.', '', 'Review: tier=code rounds=0 raised=1 fixed=0 dismissed=0 deferred=1');
  const SETTLED_SECTION = reviewSection('The retry message names no cause; fixed.', '', ZERO);
  const FAILED = 'Failed: the retry race test fails on slow disks';
  const UNTESTED = 'Untested: the Windows runner';
  // The SHA-256 of the disclosed `lines` and `## Review` with `section` through its last non-empty line, each line followed by a line feed.
  const fingerprintOf = (section, lines = []) => createHash('sha256').update(`${[...lines, `## Review\n${section.replace(/\n+$/, '')}`].join('\n')}\n`).digest('hex');
  /** @param {{ section?: string, receipt?: boolean, head?: string, passed?: string, failed?: string, untested?: string | null, record?: string[] }} [fields] */
  const bodyOf = ({ section = SECTION, receipt = true, head = HEAD, passed, failed = 'Failed: none', untested = 'Untested: none', record = [] } = {}) => [
    '## Summary', '', 'Card 7 ships the retry.', '', '## Evidence', '', ...(receipt ? [RECEIPT] : []), `Reviewed commit: ${head}`,
    ...(passed ? [passed] : []), failed, ...(untested === null ? [] : [untested]), ...record, 'Undo: easy', '', '## Not done', '', 'Nothing', '', '## Review',
  ].join('\n') + '\n' + section;
  const GAPS_BODY = bodyOf({ section: SETTLED_SECTION, passed: 'Passed: focused tests.', failed: FAILED, untested: UNTESTED });
  const PENDING_BODY = bodyOf({ passed: 'Passed: focused tests.', untested: 'Untested: run-before-merge', record: ['Run-before-merge: Windows comparison | pending'] });
  const MALFORMED_BODY = bodyOf({ passed: 'Passed: focused tests.', untested: 'Untested: run-before-merge', record: ['Run-before-merge: Windows comparison | maybe'] });
  const SETTINGS_BODY = bodyOf({ section: SETTLED_SECTION, head: settings.HEAD });
  // The settings policy of the checkout `repository`, from its fetched main's settings and classifier blob ids.
  const policyOf = (repository) => {
    const blob = (path) => realGit(repository, 'rev-parse', `refs/remotes/origin/main:${path}`);
    return createHash('sha256').update(`${BOARD_SLUG.toLowerCase()}\n${blob('.agents/factory-settings.json')}\n${blob('scripts/lib/runtimes.mjs')}`).digest('hex');
  };
  const POLICY = policyOf(settings.repository);
  const coversReview = (fingerprint) => `Approval covers card 7, ${PULL_URL}, commit ${HEAD} and review ${fingerprint}.`;
  // Card #541 review repair R1 fixtures. A body with no Review section; a published body holding a second Review section;
  // bodies holding a reference link definition in their Summary; a Review section whose details block is never closed;
  // a Run-before-merge record that has not passed beside `Untested: none`; a code-tier fallback declaration whose line
  // only reads whole once an HTML comment between its two lines is removed; and a settings body quoting a second Review
  // line under Evidence.
  const NO_REVIEW_BODY = bodyOf().slice(0, bodyOf().indexOf('\n## Review')) + '\n';
  const TWO_REVIEWS_BODY = `${bodyOf()}\n## Review\n${SECTION}`;
  const REFERENCE_BODY = bodyOf().replace('Card 7 ships the retry.\n', 'Card 7 ships the retry.\n\n[ref]: https://example.com/r\n');
  const UNCLOSED_SECTION = SECTION.replace('\n</details>', '');
  const NOT_PASSED_BODY = bodyOf({ passed: 'Passed: focused tests.', record: ['Run-before-merge: Windows comparison | maybe'] });
  const JOINED_FALLBACK = 'Primary review fallback: completed=codex unavailable=claude-code <!--\n-->cause=quota evidence=Claude Code reported its usage limit on dispatch.';
  const JOINED_SECTION = reviewSection('The retry message names no cause; deferred to #214.', '', `${DEFERRED}\n${JOINED_FALLBACK}`);
  const SECOND_REVIEW_BODY = SETTINGS_BODY.replace('Undo: easy', `${SIGN_OFF_REVIEW}\nUndo: easy`);
  // A settings change whose fetched main and head set Greptile off, under a sign-off review with a primary review fallback.
  const greptileOff = deferralHarness(t, { settingsChange: true, settingsKeys: { greptile: false } });
  const FALLBACK_SECTION = reviewSection('The retry message names no cause; fixed.', '', SIGN_OFF_DISABLED_REVIEW);
  const FALLBACK_BODY = bodyOf({ section: FALLBACK_SECTION, head: greptileOff.HEAD });
  // Card #541 review repair R2 fixtures. A Review section opening with a stray `</details>` before its Review line, its
  // findings block closed or left open; passed Run-before-merge records, in merge-on-evidence.md's settled form, that
  // one body drops or that name different checks; a fallback settings body disclosing a failure; and a body holding
  // two Evidence sections.
  const STRAY_CLOSED_SECTION = `\n</details>\n${SECTION}`;
  const STRAY_UNCLOSED_SECTION = `\n</details>\n${UNCLOSED_SECTION}`;
  const passedRecord = (check) => `Run-before-merge: ${check} | passed | ${HEAD} | https://github.com/example/project/actions/runs/123`;
  const BOTH_PASSED = 'Passed: focused tests, Windows comparison and macOS comparison.';
  const FALLBACK_FAILED_BODY = bodyOf({ section: FALLBACK_SECTION, head: greptileOff.HEAD, failed: 'Failed: the Windows comparison failed' });
  const TWO_EVIDENCE_BODY = bodyOf().replace('\n## Not done', '\n## Evidence\n\nNo visual change.\n\n## Not done');
  // Card #541 review repair pass 3 fixtures. A pull request URL on a host no URL parser accepts, one on a GitHub
  // Enterprise host, and a held settings body deferring nothing that discloses one Failed line testingGapsEligible accepts.
  const UNPARSED_HOST_URL = `https://256.256.256.256/${BOARD_SLUG}/pull/913`;
  const ENTERPRISE_URL = `https://gh.example.test/${BOARD_SLUG}/pull/913`;
  const GAPS_SETTINGS_BODY = bodyOf({ section: SETTLED_SECTION, head: settings.HEAD, passed: 'Passed: focused tests.', failed: FAILED });
  const prepare = (kind) => ['prepare-approval', '--card=7', `--kind=${kind}`];
  const deferralStatus = { context: 'fabraik/owner-deferral', state: 'success', description: `Owner approved 1 deferred finding at review ${fingerprintOf(SECTION)}`, target_url: PULL_URL };
  const gapsStatus = { context: 'fabraik/owner-deferral', state: 'success', description: `Owner accepted disclosed testing gaps at review ${fingerprintOf(SETTLED_SECTION, [FAILED, UNTESTED])}`, target_url: PULL_URL };
  const settingsStatus = { context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${POLICY}`, target_url: PULL_URL };
  const READY = ['format', 'verdict', 'card', 'kind', 'pull', 'head', 'approval', 'covers'];
  const APPROVED = READY.slice(0, -1);
  const REPAIR = ['format', 'verdict', 'card', 'kind', 'head', 'causes'];
  const QUEUED = 'acts only on a pull request with no auto-merge request or merge-queue entry: #913 has one; disable it first';
  const causeOf = (reason, detail) => ({ reason, detail });

  // Each row: its label, the harness, the kind, the fixture, and the exit code and printed fields it must give; `keys` is
  // the printed line's key order, whose `pull` and `approval` values the Design leaves to the implementation.
  const rows = [
    { row: 'a deferral', kind: 'deferral', fixture: { body: bodyOf() }, code: 0, keys: READY,
      fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: coversReview(fingerprintOf(SECTION)) } },
    { row: 'testing gaps', kind: 'testing-gaps', fixture: { body: GAPS_BODY }, code: 0, keys: READY,
      fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'testing-gaps', head: HEAD, covers: coversReview(fingerprintOf(SETTLED_SECTION, [FAILED, UNTESTED])) } },
    { row: 'a settings change past Tier 2', harness: settings, kind: 'settings', fixture: { body: SETTINGS_BODY }, code: 0, keys: READY,
      fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'settings', head: settings.HEAD,
        covers: `Approval covers card 7, ${PULL_URL}, commit ${settings.HEAD} and settings policy ${POLICY}.` } },
    { row: 'a valid pending Run-before-merge record identical in both bodies', kind: 'deferral', fixture: { body: PENDING_BODY }, code: 0, keys: READY,
      fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: coversReview(fingerprintOf(SECTION)) } },
    { row: 'a deferral the head\'s status approves', kind: 'deferral', fixture: { body: bodyOf(), statuses: [otherStatus, deferralStatus] }, code: 3, keys: APPROVED,
      fields: { format: 1, verdict: 'already-approved', card: 7, kind: 'deferral', head: HEAD } },
    { row: 'testing gaps the head\'s status accepts', kind: 'testing-gaps', fixture: { body: GAPS_BODY, statuses: [otherStatus, gapsStatus] }, code: 3, keys: APPROVED,
      fields: { format: 1, verdict: 'already-approved', card: 7, kind: 'testing-gaps', head: HEAD } },
    { row: 'a settings change the head\'s status approves', harness: settings, kind: 'settings', fixture: { body: SETTINGS_BODY, statuses: [otherStatus, settingsStatus] },
      code: 3, keys: APPROVED, fields: { format: 1, verdict: 'already-approved', card: 7, kind: 'settings', head: settings.HEAD } },
    { row: 'a saved Review that differs', kind: 'deferral', fixture: { body: bodyOf(), saved: bodyOf({ section: OTHER_SECTION }) }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('body-drift', `${SAVED} and ${PUBLISHED} differ in their Review or disclosed Failed and Untested lines: publish the saved write-up again`)] } },
    { row: 'a published body without a run-log receipt', kind: 'deferral', fixture: { body: bodyOf({ receipt: false }), saved: bodyOf() }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('receipt', `publishes nothing: ${PUBLISHED} carries no run-log receipt`)] } },
    { row: 'an armed auto-merge request', kind: 'deferral', fixture: { body: bodyOf(), delivery: { autoMergeRequest: { enabledAt: '2026-11-04T12:00:00Z' } } }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [causeOf('queued-delivery', QUEUED)] } },
    { row: 'both bodies with an unsettled review', kind: 'deferral', fixture: { body: bodyOf({ section: UNSETTLED_SECTION }) }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unsettled', `${source} has a Review block that is unreadable, unbalanced or unsettled`)) } },
    { row: 'both bodies with prose after the Review block', kind: 'deferral', fixture: { body: bodyOf({ section: PROSE_SECTION }) }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-layout', `${source} has text after the first <details> of its ## Review section outside a collapsed block: move it inside the block`)) } },
    { row: 'both bodies reading run-before-merge with a malformed record', kind: 'deferral', fixture: { body: MALFORMED_BODY }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [causeOf('run-before-merge',
        `${SAVED} reads Untested: run-before-merge without one valid pending Run-before-merge record matching the other body under ## Evidence`)] } },
    { row: 'a settings change whose bodies lack the Untested line', harness: settings, kind: 'settings', fixture: { body: bodyOf({ section: SETTLED_SECTION, head: settings.HEAD, untested: null }) },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'settings', head: settings.HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unreadable', `${source} has no Untested: line`)) } },
    // Card #541 review repair R1. reviewFingerprint's throws (merge-evidence.mjs:708 and :711) and sectionLines' throw
    // for a second section (merge-evidence.mjs:558) are review-unreadable causes; an unreadable body is read no further.
    { row: 'a body with no Review section', kind: 'deferral', fixture: { body: NO_REVIEW_BODY }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unreadable', `${source} needs exactly one ## Review line, the heading its Review section is read from`)) } },
    { row: 'a published body with two Review sections', kind: 'deferral', fixture: { body: TWO_REVIEWS_BODY, saved: bodyOf() }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('review-unreadable', `${PUBLISHED} has more than one Review section`)] } },
    { row: 'a reference link above the Review section', kind: 'deferral', fixture: { body: REFERENCE_BODY }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unreadable', `${source} holds \`]:\` above its ## Review line, as a link or footnote definition does, which an approval cannot cover`)) } },
    { row: 'a pull request on another base', kind: 'deferral', fixture: { body: bodyOf(), delivery: { baseRefName: 'release' } }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('pull-request', 'acts only on an open pull request from job/7 of origin into main: #913 is not one')] } },
    { row: 'both bodies with an unclosed details block in the Review section', kind: 'deferral', fixture: { body: bodyOf({ section: UNCLOSED_SECTION }) }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-layout', `${source} leaves a <details> block of its ## Review section unclosed: close it`)) } },
    { row: 'both bodies with a record that has not passed and no sentinel', kind: 'deferral', fixture: { body: NOT_PASSED_BODY }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('run-before-merge', `${source} carries a Run-before-merge record that has not passed while its Untested line does not read run-before-merge`)) } },
    // board.mjs:156-164 passes the setting's greptile to reviewHolds, which settles this review as the row 'current
    // fallback with Greptile disabled' of 'ANTI-REGRESSION: owner queue judges saved sign-off fallback against fetched
    // settings and its job head' shows.
    { row: 'a sign-off settings change under an authorized primary review fallback with Greptile off', harness: greptileOff, kind: 'settings',
      fixture: { body: FALLBACK_BODY }, code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'settings', head: greptileOff.HEAD,
        covers: `Approval covers card 7, ${PULL_URL}, commit ${greptileOff.HEAD} and settings policy ${policyOf(greptileOff.repository)}.` } },
    // assessReviewBody's literalEvidence check (merge-evidence.mjs:1325-1328) refuses a declaration a comment joins.
    { row: 'a fallback declaration joined across an HTML comment', kind: 'deferral', fixture: { body: bodyOf({ section: JOINED_SECTION }) }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unsettled', `${source} has a Review block that is unreadable, unbalanced or unsettled`)) } },
    // publicationFinding's zeroDeferredReview refusal at merge (merge-evidence.mjs:1839).
    { row: 'a settings change whose bodies quote a second Review line under Evidence', harness: settings, kind: 'settings', fixture: { body: SECOND_REVIEW_BODY },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'settings', head: settings.HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unsettled', `${source} has a Review block that is unreadable, unbalanced or unsettled`)) } },
    // Card #541 review repair R4: a status at the head that does not cover this review, pull request or policy.
    { row: 'a deferral whose head status names another review', kind: 'deferral',
      fixture: { body: bodyOf(), statuses: [otherStatus, { ...deferralStatus, description: `Owner approved 1 deferred finding at review ${fingerprintOf(OTHER_SECTION)}` }] },
      code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: coversReview(fingerprintOf(SECTION)) } },
    { row: 'a deferral whose head status names another pull request', kind: 'deferral',
      fixture: { body: bodyOf(), statuses: [otherStatus, { ...deferralStatus, target_url: `https://github.com/${BOARD_SLUG}/pull/914` }] },
      code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: coversReview(fingerprintOf(SECTION)) } },
    { row: 'a settings change whose head status names another policy', harness: settings, kind: 'settings',
      fixture: { body: SETTINGS_BODY, statuses: [otherStatus, { ...settingsStatus, description: `Owner approved settings change at policy ${'0'.repeat(64)}` }] },
      code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'settings', head: settings.HEAD,
        covers: `Approval covers card 7, ${PULL_URL}, commit ${settings.HEAD} and settings policy ${POLICY}.` } },
    // Card #541 review repair R2. R6: a stray </details> neither cancels an unclosed block nor passes.
    { row: 'both bodies with a stray closing details tag before an unclosed block', kind: 'deferral', fixture: { body: bodyOf({ section: STRAY_UNCLOSED_SECTION }) },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        ...[SAVED, PUBLISHED].map((source) => causeOf('review-layout', `${source} closes a <details> block of its ## Review section that it never opened: remove the stray </details>`)),
        ...[SAVED, PUBLISHED].map((source) => causeOf('review-layout', `${source} leaves a <details> block of its ## Review section unclosed: close it`))] } },
    { row: 'both bodies with a stray closing details tag and every block closed', kind: 'deferral', fixture: { body: bodyOf({ section: STRAY_CLOSED_SECTION }) },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-layout', `${source} closes a <details> block of its ## Review section that it never opened: remove the stray </details>`)) } },
    // R8: pullReviewHolds's before-merge comparison of the two bodies' records (merge-evidence.mjs:1480).
    { row: 'a saved passed Run-before-merge record the published body drops', kind: 'deferral',
      fixture: { body: bodyOf({ passed: BOTH_PASSED }), saved: bodyOf({ passed: BOTH_PASSED, record: [passedRecord('Windows comparison')] }) },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('run-before-merge', `${SAVED} and ${PUBLISHED} carry different Run-before-merge records: publish the saved write-up again`)] } },
    { row: 'two different passed Run-before-merge records', kind: 'deferral',
      fixture: { body: bodyOf({ passed: BOTH_PASSED, record: [passedRecord('macOS comparison')] }), saved: bodyOf({ passed: BOTH_PASSED, record: [passedRecord('Windows comparison')] }) },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [
        causeOf('run-before-merge', `${SAVED} and ${PUBLISHED} carry different Run-before-merge records: publish the saved write-up again`)] } },
    // R9: publicationFinding's merge-stage disclosure branch needs an approval of testing gaps for this body, which
    // testingGapsEligible refuses for any fallback declaration.
    { row: 'a sign-off settings change under the fallback whose bodies disclose a failure', harness: greptileOff, kind: 'settings', fixture: { body: FALLBACK_FAILED_BODY },
      code: 4, keys: REPAIR, fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'settings', head: greptileOff.HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('not-approvable', `${source} discloses Failed or Untested lines that no approval of testing gaps can cover`)) } },
    // R10: sectionLines' throw for a second section (merge-evidence.mjs:558) is a review-unreadable cause.
    { row: 'both bodies with two Evidence sections', kind: 'deferral', fixture: { body: TWO_EVIDENCE_BODY }, code: 4, keys: REPAIR,
      fields: { format: 1, verdict: 'repair-required', card: 7, kind: 'deferral', head: HEAD, causes: [SAVED, PUBLISHED].map((source) =>
        causeOf('review-unreadable', `${source} has more than one Evidence section`)) } },
    // Card #541 review repair pass 3. T1c: a project that is not enrolled keeps a GitHub Enterprise host. T2: the same
    // passed Run-before-merge record in both bodies stays approvable. T3: a held settings change whose bodies defer
    // nothing and disclose gaps an approval of testing gaps can cover stays approvable.
    { row: 'a pull request on a GitHub Enterprise host', kind: 'deferral', fixture: { body: bodyOf(), delivery: { url: ENTERPRISE_URL } }, code: 0, keys: READY,
      fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: `Approval covers card 7, ${ENTERPRISE_URL}, commit ${HEAD} and review ${fingerprintOf(SECTION)}.` } },
    { row: 'both bodies with the same passed Run-before-merge record', kind: 'deferral', fixture: { body: bodyOf({ passed: BOTH_PASSED, record: [passedRecord('Windows comparison')] }) },
      code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'deferral', head: HEAD, covers: coversReview(fingerprintOf(SECTION)) } },
    { row: 'a held settings change whose bodies disclose gaps an approval of testing gaps can cover', harness: settings, kind: 'settings', fixture: { body: GAPS_SETTINGS_BODY },
      code: 0, keys: READY, fields: { format: 1, verdict: 'ready-to-ask', card: 7, kind: 'settings', head: settings.HEAD,
        covers: `Approval covers card 7, ${PULL_URL}, commit ${settings.HEAD} and settings policy ${POLICY}.` } },
  ];
  const actual = {};
  const expected = {};
  let writes = 0;
  for (const { row, harness, kind, fixture, code, keys, fields } of rows) {
    const outcome = await (harness?.run ?? run)(prepare(kind), fixture);
    writes += outcome.writes.length;
    const printed = outcome.code === code && outcome.logged.length === 1 ? JSON.parse(outcome.logged[0]) : undefined;
    actual[row] = { code: outcome.code, errors: outcome.errors, lines: outcome.logged.length, keys: printed && Object.keys(printed),
      fields: printed && Object.fromEntries(Object.keys(fields).map((key) => [key, printed[key]])) };
    expected[row] = { code, errors: [], lines: 1, keys, fields };
  }

  // Card #541 review repair R3: a reply whose connection holds a node that is not a pull request, and one whose pull
  // request's URL names another number, exit 1 with the one line naming the malformed reply, printing nothing; review
  // repair R7 adds a URL naming another repository and one whose host carries user information, and review repair pass 3
  // a URL whose host no URL parser accepts, a URL field that is a JSON object, not a string, and URLs whose host is an IPv6 literal or holds an underscore, which the parser keeps but a plain hostname is not.
  const replies = [
    { reply: 'a connection counting two with the own pull request and a null node', fixture: { body: bodyOf(), totalCount: 2, others: [null] },
      errors: ['owner-queue: the pull-request list for job/7 is malformed'] },
    { reply: 'a pull request whose URL names another number', fixture: { body: bodyOf(), delivery: { url: `https://github.com/${BOARD_SLUG}/pull/914` } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL names another repository', fixture: { body: bodyOf(), delivery: { url: 'https://github.com/other-owner/other-repo/pull/913' } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL carries user information in its host', fixture: { body: bodyOf(), delivery: { url: `https://user@github.com/${BOARD_SLUG}/pull/913` } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL host no URL parser accepts', fixture: { body: bodyOf(), delivery: { url: UNPARSED_HOST_URL } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL is not a string', fixture: { body: bodyOf(), delivery: { url: JSON.parse('{ "toString": null }') } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL host is an IPv6 literal', fixture: { body: bodyOf(), delivery: { url: `https://[::1]/${BOARD_SLUG}/pull/913` } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
    { reply: 'a pull request whose URL host holds an underscore', fixture: { body: bodyOf(), delivery: { url: `https://gh_example.test/${BOARD_SLUG}/pull/913` } },
      errors: ['owner-queue: the pull request of job/7 is malformed'] },
  ];
  const malformed = [];
  for (const { reply, fixture } of replies) {
    const outcome = await run(prepare('deferral'), fixture);
    writes += outcome.writes.length;
    malformed.push({ reply, code: outcome.code, logged: outcome.logged, errors: outcome.errors });
  }
  // The rows and the replies are compared together, so a failure of either shows every row and reply that differs.
  assert.deepEqual({ rows: actual, replies: malformed }, { rows: expected, replies: replies.map(({ reply, errors }) => ({ reply, code: 1, logged: [], errors })) });

  // A malformed argument exits 2 with the usage line before any read.
  const shapes = [
    ['prepare-approval'],
    ['prepare-approval', '--card=7'],
    ['prepare-approval', '--kind=deferral'],
    ['prepare-approval', '--card=0', '--kind=deferral'],
    ['prepare-approval', '--card=7', '--kind=other'],
    ['prepare-approval', '--card=7', '--kind=deferral', `--head=${HEAD}`],
    ['prepare-approval', '--card=7', '--kind=deferral', '--project=enrolled'],
    [...prepare('deferral'), 'extra'],
  ];
  const entered = [];
  for (const args of shapes) {
    const { code, logged, errors, calls, writes: written } = await run(args, { body: bodyOf() });
    writes += written.length;
    entered.push({ args, code, logged, usage: errors.length === 1 && errors[0].startsWith('usage: node scripts/owner-queue.mjs'), calls });
  }
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, logged: [], usage: true, calls: 0 })));

  assert.equal(writes, 0, 'no row writes a status');
});

// new behaviour (card #541, review repair R2): `prepare-approval` for an enrolled project judges its settings change with
// the Home's own classifier, so none of the project's code runs. The enrolled clone's fetched main carries a classifier
// that writes a marker file when imported and otherwise is the real one; the change turns plan approval off, past Tier 2.
// The policy is the SHA-256 of the enrolled repository's lower-cased name and its fetched main's settings and classifier
// blob ids, computed here by hand. Oracle: settings-state.mjs:450 and settings-save.mjs:427 pass `judge: enrolled &&
// settingsChangeTiers` for an enrolled project, and the comment above settingsVerdict says a read that decides no merge
// and records no approval passes it.
test("ANTI-REGRESSION: prepare-approval judges an enrolled project's settings change with the Home's own classifier and runs none of the project's code", (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-classifier-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const marker = join(folder, 'classifier-ran');
  const classifier = `import { writeFileSync as writeMarker } from 'node:fs';\nwriteMarker(${JSON.stringify(marker)}, 'ran');\n${readFileSync(new URL('./runtimes.mjs', import.meta.url), 'utf8')}`;
  const { clone, head, wire, answerPullAt } = enrolledHome(t, copied.root, { approving: true, classifier });
  const blob = (path) => realGit(clone, 'rev-parse', `refs/remotes/origin/main:${path}`);
  const policy = createHash('sha256').update(`${ENROLLED_REPOSITORY.toLowerCase()}\n${blob('.agents/factory-settings.json')}\n${blob('scripts/lib/runtimes.mjs')}`).digest('hex');

  const prepared = wire(['prepare-approval', '--card=27', '--kind=settings', '--project=enrolled', `--clone=${clone}`]);
  const printed = prepared.code === 0 ? JSON.parse(prepared.stdout) : undefined;
  assert.deepEqual({ code: prepared.code, stderr: prepared.stderr, verdict: printed?.verdict, covers: printed?.covers, classifierRan: existsSync(marker) }, {
    code: 0, stderr: '', verdict: 'ready-to-ask', covers: `Approval covers card 27, ${ENROLLED_PULL_URL}, commit ${head} and settings policy ${policy}.`, classifierRan: false,
  });

  // Card #541 review repair pass 3: enrollment verifies the clone's origin on github.com, so the enrolled pull request
  // answered on another host is malformed and nothing is printed.
  answerPullAt(`https://gh.example.test/${ENROLLED_REPOSITORY}/pull/9`);
  const hosted = wire(['prepare-approval', '--card=27', '--kind=settings', '--project=enrolled', `--clone=${clone}`]);
  assert.deepEqual({ code: hosted.code, stdout: hosted.stdout, stderr: hosted.stderr, classifierRan: existsSync(marker) },
    { code: 1, stdout: '', stderr: 'owner-queue: the pull request of job/27 is malformed\n', classifierRan: false });
});

// A deferral's approval check run from a job's pinned workflow snapshot, in each placement: the Home, whose store pins its
// enrolled project's job/27, and a standalone repository, whose store pins its own job/7. Each row's `root` owns the store
// and holds the toolkit's scripts in one commit on fetched main, `snapshot` is that commit's verified copy, `prepare()`
// runs the snapshot's scripts/owner-queue.mjs as a command from the job's worktree, and `covers` is the Approval covers
// line it must print, whose review fingerprint is the SHA-256 the test takes of the write-up's own Review section.
/** @param {import('node:test').TestContext} t */
function pinnedApprovals(t) {
  /** @type {string[]} */
  const roots = [];
  // Registered before the fixtures' own removals, which cannot remove a read-only snapshot.
  t.after(() => roots.forEach(writable));
  const pin = (root) => {
    roots.push(root);
    realGit(root, 'add', 'scripts');
    realGit(root, 'commit', '-q', '-m', 'workflow');
    realGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const commit = realGit(root, 'rev-parse', 'HEAD');
    const log = t.mock.method(console, 'log', () => {});
    repairWorkflowSnapshot({ cwd: root, commit });
    log.mock.restore();
    const snapshot = pinnedRoot(root, commit);
    return { root, commit, snapshot, script: join(snapshot, 'scripts', 'owner-queue.mjs') };
  };

  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const enrolled = enrolledHome(t, copied.root, { approving: true });
  const home = pin(copied.root);

  const alone = deferralHarness(t);
  cpSync(join(toolkit.root, 'scripts'), join(alone.repository, 'scripts'), { recursive: true });
  const standalone = pin(alone.repository);
  const body = enrolledApprovalBody(alone.HEAD);

  return [
    { row: 'Home', ...home,
      prepare: () => enrolled.wire(['prepare-approval', '--card=27', '--kind=deferral', '--project=enrolled', `--clone=${enrolled.clone}`], home.script),
      covers: `Approval covers card 27, ${ENROLLED_PULL_URL}, commit ${enrolled.head} and review ${ENROLLED_REVIEW}.` },
    { row: 'standalone', ...standalone,
      prepare: () => alone.wire(standalone.script, ['prepare-approval', '--card=7', '--kind=deferral'], { body }),
      covers: `Approval covers card 7, ${alone.PULL_URL}, commit ${alone.HEAD} and review ${ENROLLED_REVIEW}.` },
  ];
}

// new behaviour on the Home row; the standalone row is existing behaviour. Oracle: card #25's criterion that a job's
// approval checks run from its pinned snapshot after main advances, shown by a root library that throws when imported, and
// the Approval covers line pinnedApprovals gives. The run leaves the store as it was.
// Recurring cost: two real Git repositories with a snapshot each and two command runs over a fake gh, no network.
test("ANTI-REGRESSION: 25 prepare-approval runs from a job's pinned snapshot after main advances", { skip: OFF_LINUX }, (t) => {
  const placements = pinnedApprovals(t);
  const ran = placements.map(({ row, root, commit, snapshot, prepare }) => {
    writeFileSync(join(root, 'scripts', 'lib', 'owner-queue.mjs'), "throw new Error('the root library was imported');\n");
    const { code, stdout, stderr } = prepare();
    const printed = code === 0 ? JSON.parse(stdout) : undefined;
    verifyWorkflowSnapshot({ cwd: root, commit, dir: snapshot });
    return { row, code, stderr, verdict: printed?.verdict, covers: printed?.covers, store: readdirSync(workflowStore(root)) };
  });
  assert.deepEqual(ran, placements.map(({ row, commit, covers }) => ({ row, code: 0, stderr: '', verdict: 'ready-to-ask', covers, store: [commit] })));
});

// new behaviour. Oracle: card #25's rule that a job whose pinned version cannot be verified stops, here before the approval
// check reads anything: exit 1 naming the changed file, with no verdict and no gh call. The changed file is one the
// command never imports, so only a verification of the snapshot can notice it.
// Recurring cost: two real Git repositories with a snapshot each and two command runs over a fake gh, no network.
test('ANTI-REGRESSION: 25 prepare-approval refuses a changed snapshot before any read', { skip: OFF_LINUX }, (t) => {
  const refused = pinnedApprovals(t).map(({ row, snapshot, prepare }) => {
    const changed = join(snapshot, 'scripts', 'lib', 'board-fixtures.mjs');
    chmodSync(changed, 0o644);
    appendFileSync(changed, '// changed\n');
    const { code, stdout, stderr, calls } = prepare();
    return { row, code, stdout, namesFile: stderr.includes(changed) || stderr, calls };
  });
  assert.deepEqual(refused, ['Home', 'standalone'].map((row) => ({ row, code: 1, stdout: '', namesFile: true, calls: 0 })));
});

// new behaviour (card #541, review repair R5): a verb naming only an inherited object property, such as `constructor`,
// is an unknown verb, so the entry prints the general usage and exits 2 before any read. Oracle: READER_USAGE, the
// usage the entry prints for any argument shape it refuses.
test('the owner queue prints its usage for a verb that only names an object property', async (t) => {
  const { run } = deferralHarness(t);
  const verbs = ['constructor', 'toString', '__proto__'];
  const entered = [];
  for (const verb of verbs) {
    const { code, logged, errors, calls } = await run([verb], { body: '' });
    entered.push({ verb, code, logged, errors, calls });
  }
  assert.deepEqual(entered, verbs.map((verb) => ({ verb, code: 2, logged: [], errors: [READER_USAGE], calls: 0 })));
});

// The wire pair runs the panel's real commands,`queue.mjs refresh` and then `queue.mjs act`, on a Herdr home whose
// machine record lists the toolkit copy, whose `scripts/owner-queue.mjs` reads through a fake `gh`. The fake answers
// the reads, both card reads, the Status field read, the item lookup by card number and the pull requests associated
// with a commit among them, from a replies file
// the test may rewrite between the commands, answers a comment edit and a title edit of the replies' card, a Status
// write, a position write and the card's show-me-first label edit, refuses any other call, and records each call with
// the text of the body file it names, read at call time.
const WIRE_GH = String.raw`
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const replies = JSON.parse(readFileSync(process.env.WIRE_REPLIES, 'utf8'));
const call = args.join(' ');
const query = args.find((arg) => arg.startsWith('query=')) || '';
const file = args.includes('--body-file') ? args[args.indexOf('--body-file') + 1] : (args.find((arg) => arg.startsWith('body=@')) || '').slice('body=@'.length);
let reply;
if (call === 'api user --jq .login') reply = 'owner\n';
else if (/\bpullRequests\(/.test(query) && query.includes('$endCursor')) reply = '${NO_PULLS}';
else if (query.includes('associatedPullRequests')) reply = JSON.stringify(replies.pulls);
else if (/\bprojectV2\(number:/.test(query) && /\bitems\(first:/.test(query)) reply = JSON.stringify(replies.board);
else if (/\bissues\(/.test(query)) reply = JSON.stringify(replies.issues);
else if (query.includes('CardDetails')) reply = JSON.stringify(replies.details);
else if (query.includes('comments(first: 100')) reply = JSON.stringify(replies.issue);
else if (query.includes('projectItems(first:20)')) reply = JSON.stringify(replies.items[/issue\(number:(\d+)\)/.exec(query)[1]]);
else if (query.includes('field(name:"Status")')) reply = JSON.stringify(replies.field);
else if (call === 'repo view ${BOARD_SLUG} --json id,nameWithOwner') reply = JSON.stringify({ id: 'R_wire', nameWithOwner: '${BOARD_SLUG}' });
else if (call === 'issue view ' + replies.card + ' --repo ${BOARD_SLUG} --json comments') reply = JSON.stringify(replies.comments);
const kind = reply === undefined ? 'write' : 'read';
if (/^api -X PATCH repos\/${BOARD_SLUG.replace('/', '\\/')}\/issues\/comments\/\d+ -F body=@/.test(call)) reply = '{}';
if (args.length === 7 && call.startsWith('issue edit ' + replies.card + ' --repo ${BOARD_SLUG} --title ')) reply = '';
if (args.length === 7 && ['--add-label', '--remove-label'].some((flag) => call === 'issue edit ' + replies.card + ' --repo ${BOARD_SLUG} ' + flag + ' show-me-first')) reply = '';
if (/^project item-edit --id PVTI_\d+ --project-id PVT_wire --field-id PVTSSF_wire --single-select-option-id opt-[a-z-]+$/.test(call)) reply = '';
if (args[0] === 'api' && args[1] === 'graphql' && query.includes('updateProjectV2ItemPosition')) reply = JSON.stringify({ data: { updateProjectV2ItemPosition: { clientMutationId: null } } });
appendFileSync(process.env.WIRE_CALLS, JSON.stringify({ kind, args, text: file ? readFileSync(file, 'utf8') : undefined }) + '\n');
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + call);
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// Card 27 has a genuine chat question and matching legacy lead evidence in the toolkit copy. `selection` is the
// fixture-private selection file, `answer(title)` writes the replies with that title, `suggest(title)` writes them
// for card 27 as a scoped suggestion in Backlog whose only comment
// is the claim, `ranked(title)` writes them for card 27 in Backlog with no comment, listed after card 28, the one card in
// Ready, `building(labels)` writes them for card 27 in In progress holding `labels`, `merged(pulls, issue)` writes the
// replies a merge's report reads, the pull requests associated with its commit and the read of its card, `waiting()` sets
// up the merge scene: card 27 in Awaiting push claimed for this machine, a real `job/27` worktree off the toolkit root
// with a saved write-up at its head and fetched main's settings, and returns the saved body path, head and panel line
// function that accepts the relayed answer's words,
// `queue(...args)` runs a queue command on the Herdr home with `extraEnv` added, `reader(...args)` runs the toolkit copy's
// `scripts/owner-queue.mjs` from its root, `writes()` lists the recorded writes with each body file's path written
// `<file>`, and `cached()` reads the card's cached item.
function wireRepository(t, copied = toolkit, extraEnv = {}) {
  const { root } = copied;
  if (!existsSync(join(root, '.git'))) realGit(root, 'init', '-q', '-b', 'main');
  const host = hostname();
  const number = 27;
  const fake = installFakeGh('owner-queue-wire-', WIRE_GH);
  t.after(() => fake.cleanup());
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-wire-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const home = join(scratch, 'herdr');
  mkdirSync(join(home, 'fabraik-queue'), { recursive: true });
  writeFileSync(join(home, 'fabraik-queue', 'machine.json'), JSON.stringify({ format: 1, release: null, files: {}, repositories: [root] }));
  const xdgState = join(scratch, 'xdg');
  const runs = join(xdgState, 'fabraik-lead', 'runs', '2026-11-08T190000Z-wire27');
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const selection = join(runs, `select-${number}.selected.json`);
  writeFileSync(selection, JSON.stringify({
    runStart: RUN_MARK, card: number, claimUrl: commentUrl(number, 3271), priorClaimUrls: [], branch: `job/${number}`, worktree: join(scratch, `job-${number}`), base: 'f'.repeat(40),
  }), { mode: 0o600 });
  const phaseId = randomBytes(16).toString('hex');
  const directory = join(runs, 'units', phaseId);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(join(directory, 'intent.json'), JSON.stringify({ phaseId, phase: `select-${number}`,
    unit: `fabraik-lead-${createHash('sha256').update(join(xdgState, 'fabraik-lead')).digest('hex').slice(0, 8)}-slot1-${phaseId}.service`,
    bootId: '00000000-0000-4000-8000-000000000001', root, runStart: RUN_MARK,
    controllerPid: process.pid, controllerStartTicks: '1' }), { flag: 'wx', mode: 0o600 });
  const comments = [
    comment(number, 3271, `Claim: ${host}, Claude Code, 2026-11-02T09:00Z`),
    comment(number, 3272, `Needs owner: Which colour? Job: job/${number} on ${host}.`),
  ];
  const replies = join(scratch, 'replies.json');
  const calls = join(scratch, 'calls.jsonl');
  const answer = (title) => writeFileSync(replies, JSON.stringify({
    card: number,
    board: [leanBoardPage([card(number, title, 'Backlog')])],
    issues: [issuesPage([])],
    details: { data: { repository: { [`i${number}`]: detail(number, `Scope of card ${number}.`, comments.map(({ body }) => body)) } } },
    comments: { comments },
    issue: { data: { viewer: { login: 'owner' }, repository: { id: 'R_wire', issue: {
      state: 'OPEN', title, body: `Scope of card ${number}.`, lastEditedAt: null,
      comments: { pageInfo: { hasNextPage: false }, nodes: comments.map((entry) => ({ lastEditedAt: null, ...entry })) },
    } } } },
  }));
  answer('A held wire question');
  const claim = comments[0];
  const suggest = (title) => writeFileSync(replies, JSON.stringify({
    card: number,
    board: [leanBoardPage([card(number, title, 'Backlog')])],
    issues: [issuesPage([])],
    details: { data: { repository: { [`i${number}`]: detail(number, SCOPED, [claim.body]) } } },
    comments: { comments: [claim] },
    issue: { data: { viewer: { login: 'owner' }, repository: { id: 'R_wire', issue: {
      state: 'OPEN', title, body: SCOPED, lastEditedAt: null,
      comments: { pageInfo: { hasNextPage: false }, nodes: [{ lastEditedAt: null, ...claim }] },
    } } } },
    items: { [number]: issueItemReply([{ ...membership(`PVTI_${number}`), value: { name: 'Backlog' } }], { issueId: `I_${number}` }) },
  }));
  const ranked = (title, column = 'Backlog') => writeFileSync(replies, JSON.stringify({
    card: number,
    board: [leanBoardPage([card(28, 'A wire card to build', 'Ready'), card(number, title, column)])],
    issues: [issuesPage([])],
    details: { data: { repository: { i28: detail(28, 'Scope of card 28.', []), [`i${number}`]: detail(number, `Scope of card ${number}.`, []) } } },
    field: { data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_wire', field: { id: 'PVTSSF_wire', options: STATUS_OPTIONS.map((name) => ({ id: optionId(name), name })) } } } } },
    items: Object.fromEntries([[28, 'Ready'], [number, column]].map(([at, column]) => [at, issueItemReply([{ ...membership(`PVTI_${at}`), value: { name: column } }], { issueId: `I_${at}` })])),
  }));
  const building = (labels) => writeFileSync(replies, JSON.stringify({
    card: number,
    board: [leanBoardPage([card(number, 'A wire card in build', 'In progress', labels)])],
    issues: [issuesPage([])],
    details: { data: { repository: { [`i${number}`]: detail(number, `Scope of card ${number}.`, [claim.body]) } } },
  }));
  const merged = (pulls, issue) => writeFileSync(replies, JSON.stringify({ card: number, pulls, issue }));
  const waiting = (settingText = '{"version":1,"waitForOwner":"when-needed"}') => {
    const seeded = ['.gitignore', '.agents/factory-settings.json'];
    mkdirSync(join(root, '.agents'), { recursive: true });
    writeFileSync(join(root, '.gitignore'), '.claude/worklog/\n');
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingText);
    realGit(root, 'add', '--', ...seeded);
    realGit(root, 'commit', '-qm', 'Seed main');
    realGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const worktree = join(scratch, `job-${number}`);
    realGit(root, 'worktree', 'add', '-q', '-b', `job/${number}`, worktree);
    const head = realGit(worktree, 'rev-parse', 'HEAD');
    const review = `.claude/worklog/job_${number}-review-${head}`;
    mkdirSync(join(worktree, review), { recursive: true });
    const bodyPath = join(worktree, review, 'body.md');
    writeFileSync(bodyPath, writeUp('Card 27 ships the wire.', 'No visual change.'));
    const identity = realGit(worktree, 'hash-object', '--no-filters', '--', `${review}/body.md`);
    const title = 'A wire merge';
    writeFileSync(replies, JSON.stringify({
      card: number,
      board: [leanBoardPage([card(number, title, 'Awaiting push')])],
      issues: [issuesPage([])],
      details: { data: { repository: { [`i${number}`]: detail(number, `Scope of card ${number}.`, [claim.body]) } } },
      comments: { comments: [claim] },
      issue: { data: { viewer: { login: 'owner' }, repository: { id: 'R_wire', issue: {
        state: 'OPEN', title, body: `Scope of card ${number}.`, lastEditedAt: null,
        comments: { pageInfo: { hasNextPage: false }, nodes: [{ lastEditedAt: null, ...claim }] },
      } } } },
    }));
    const panelLine = (words) => `Queue panel answer for card #${number}: job/${number} at ${head} ${identity}: ${words}`;
    return { bodyPath, head, panelLine };
  };
  const env = fake.env({ WIRE_REPLIES: replies, WIRE_CALLS: calls, XDG_STATE_HOME: xdgState, ...extraEnv });
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', timeout: 30_000, env });
  const reader = (...args) => spawnSync(process.execPath, [copied.script('owner-queue.mjs'), ...args], { cwd: root, encoding: 'utf8', timeout: 30_000, env });
  const writes = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])
    .filter(({ kind }) => kind === 'write')
    .map(({ args, text }) => ({ args: args.map((arg) => (arg.startsWith('body=@') ? 'body=@<file>' : arg)), text }));
  const cached = () => JSON.parse(readFileSync(join(home, 'fabraik-queue', 'queue.json'), 'utf8')).items.find((item) => item.key === `${root}#${number}`);
  return { host, number, selection, answer, suggest, ranked, building, merged, waiting, queue, reader, writes, cached };
}

// A bin folder of a fake `hc` and `herdr-app` for the search path, as the coordinator wire cases put them there, in the
// listing and record shapes of the coordinator tests: `herdr-app ls` lists the project space of `folder` with one
// Coordinator tab holding terminal t9, `hc get t9 --json` answers that it is an idle Claude Code terminal, `hc send t9
// <line>` succeeds, and any other call fails. `env` puts the folder first on the search path and `sends()` lists each
// send's address and line.
function fakeHerdr(t, folder) {
  const bin = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-herdr-')));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const calls = join(bin, 'calls.jsonl');
  const senders = join(bin, 'senders.jsonl');
  const listing = { spaces: [{ id: 'spproject1', name: 'fabraik', folder, machine: null, active: false,
    tabs: [{ id: 'tb1', name: '1', terminals: [] }, { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9' }] }] }] };
  const idle = { address: 't9', state: 'live', pid: 100, argv: ['/usr/bin/env', 'claude'], foreground: { name: 'claude', pid: 101 }, status: { state: 'idle' } };
  const fake = (name, answers, succeeds) => {
    writeFileSync(join(bin, name), [`#!${process.execPath}`, 'const args = process.argv.slice(2);',
      `require('node:fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify([${JSON.stringify(name)}, ...args]) + '\\n');`,
      `require('node:fs').appendFileSync(${JSON.stringify(senders)}, JSON.stringify(process.env.HC_TERMINAL_ID ?? null) + '\\n');`,
      `const reply = ${JSON.stringify(answers)}[args.join(' ')];`,
      'if (reply !== undefined) process.stdout.write(reply);',
      `else if (!(${succeeds})) { process.stderr.write('fake ${name}: unexpected call ' + args.join(' ')); process.exitCode = 1; }`, ''].join('\n'));
    chmodSync(join(bin, name), 0o755);
  };
  fake('herdr-app', { ls: JSON.stringify(listing) }, 'false');
  fake('hc', { 'get t9 --json': JSON.stringify(idle) }, "args.length === 3 && args[0] === 'send' && args[1] === 't9'");
  const sends = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])
    .filter(([name, verb]) => name === 'hc' && verb === 'send').map(([, , ...rest]) => rest);
  // The HC_TERMINAL_ID each `hc send` ran with, null where it had none.
  const senderOfSends = () => {
    const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
    const senderOf = lines(senders);
    return lines(calls).flatMap(([name, verb], at) => (name === 'hc' && verb === 'send' ? [senderOf[at]] : []));
  };
  return { env: { PATH: `${bin}${delimiter}${process.env.PATH}` }, sends, senderOfSends };
}

test('ANTI-REGRESSION: the real panel command relays a merge answer to the coordinator and writes nothing', { skip: OFF_LINUX }, (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const herdr = fakeHerdr(t, realpathSync(copied.root));
  const wire = wireRepository(t, copied, herdr.env);
  const { panelLine } = wire.waiting();
  const refreshed = wire.queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const item = wire.cached();
  assert.deepEqual({ category: item?.category, missing: item?.missing }, { category: 'merge', missing: undefined }, JSON.stringify(item));

  const acted = wire.queue('act', item.key, 'answer', item.version, 'yes');

  assert.deepEqual({ status: acted.status, sends: herdr.sends(), writes: wire.writes() },
    { status: 0, sends: [['t9', panelLine('yes')]], writes: [] }, acted.stderr);
});

test('the real panel command relays with no HC_TERMINAL_ID even when the caller has one', { skip: OFF_LINUX }, (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const herdr = fakeHerdr(t, realpathSync(copied.root));
  const wire = wireRepository(t, copied, { ...herdr.env, HC_TERMINAL_ID: 't-caller' });
  wire.waiting();
  const refreshed = wire.queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const item = wire.cached();

  const acted = wire.queue('act', item.key, 'answer', item.version, 'yes');

  assert.deepEqual({ status: acted.status, senders: herdr.senderOfSends() }, { status: 0, senders: [null] }, acted.stderr);
});

test('929 reads the saved coordinator choice from fetched main', (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const wire = wireRepository(t, copied);
  const settings = '.agents/factory-settings.json';
  mkdirSync(dirname(join(copied.root, settings)), { recursive: true });
  const textFor = (runtime, runtimes) => JSON.stringify({ version: 1, herdr: true, coordinator: { runtime }, runtimes });
  const dirty = textFor('claude', ['claude']);
  const readWith = (text) => {
    writeFileSync(join(copied.root, settings), text);
    realGit(copied.root, 'add', '--', settings);
    realGit(copied.root, 'commit', '-qm', 'Seed main settings');
    realGit(copied.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(copied.root, settings), dirty);
    const read = wire.reader();
    assert.equal(read.status, 0, read.stdout + read.stderr);
    const document = JSON.parse(read.stdout);
    assert.ok(document.sources.some(({ name, ok }) => name === 'board' && ok), 'the board read succeeds');
    assert.ok(document.board?.cards.some(({ card }) => card === wire.number), 'the board contains the offline fixture card');
    assert.equal(readFileSync(join(copied.root, settings), 'utf8'), dirty, 'the read leaves the dirty settings untouched');
    return document.board.coordinator;
  };

  assert.deepEqual(readWith(textFor('codex', ['claude', 'codex'])), { runtime: 'codex', installed: ['claude', 'codex'] });
  assert.deepEqual(readWith(textFor('codex', ['codex'])), { runtime: 'codex', installed: ['codex'] });
  const corrupt = readWith('{"corrupt-contents-marker":');
  assert.deepEqual(Object.keys(corrupt), ['unread']);
  assert.match(corrupt.unread, /setting/i);
  assert.doesNotMatch(corrupt.unread, /corrupt-contents-marker/);
});

test('1211 the saved Antigravity coordinator choice is read from fetched main with Antigravity among the runtimes it may open', (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const wire = wireRepository(t, copied);
  const settings = '.agents/factory-settings.json';
  mkdirSync(dirname(join(copied.root, settings)), { recursive: true });
  const textFor = (runtime, runtimes) => JSON.stringify({ version: 1, herdr: true, coordinator: { runtime }, runtimes });
  const readWith = (text) => {
    writeFileSync(join(copied.root, settings), text);
    realGit(copied.root, 'add', '--', settings);
    realGit(copied.root, 'commit', '-qm', 'Seed main settings');
    realGit(copied.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const read = wire.reader();
    assert.equal(read.status, 0, read.stdout + read.stderr);
    return JSON.parse(read.stdout).board.coordinator;
  };

  assert.deepEqual(readWith(textFor('antigravity', ['claude', 'codex'])), { runtime: 'antigravity', installed: ['claude', 'codex', 'antigravity'] });
  assert.deepEqual(readWith(textFor('antigravity', ['codex'])), { runtime: 'antigravity', installed: ['codex', 'antigravity'] });
  assert.deepEqual(readWith(textFor('codex', ['claude', 'codex'])), { runtime: 'codex', installed: ['claude', 'codex'] }, 'a Codex choice offers no Antigravity');
});

test('ANTI-REGRESSION: retired lead evidence grants no queue authority', { skip: OWNED_HISTORY_SKIP }, (t) => {
  const wire = wireRepository(t);
  const refreshed = wire.queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const item = wire.cached();
  const question = {
    category: 'question',
    question: `Needs owner: Which colour? Job: job/27 on ${wire.host}.`,
    heldOn: wire.host,
  };
  const shownQuestion = (entry) => ({ category: entry?.category, question: entry?.question, heldOn: entry?.heldOn });
  assert.deepEqual(shownQuestion(item), question);
  assert.match(String(item.version), /^[0-9a-f]{64}$/, JSON.stringify(item));

  const acted = wire.reader('act', '--card=27', '--action=answer', `--version=${item.version}`, '--reply=Use the blue one.');
  const writes = wire.writes();

  writeFileSync(wire.selection, '{');
  const read = wire.reader();
  assert.equal(read.status, 0, read.stdout + read.stderr);
  const document = JSON.parse(read.stdout);
  const corrupt = document.items.find(({ card }) => card === 27);
  const retiredSources = document.sources.filter(({ name }) => name === 'lead selections' || name === 'lead records');

  assert.deepEqual({
    valid: { ...shownQuestion(item), answerable: item.answerable },
    action: {
      status: acted.status,
      diagnostic: /answer in chat/i.test(acted.stderr) ? 'answer in chat' : (acted.stderr || acted.stdout).trim(),
      writes,
    },
    corrupt: { ...shownQuestion(corrupt), answerable: corrupt?.answerable, retiredSources },
  }, {
    valid: { ...question, answerable: undefined },
    action: { status: 1, diagnostic: 'answer in chat', writes: [] },
    corrupt: { ...question, answerable: undefined, retiredSources: [] },
  });
});

test('the real undo command takes back an accepted card and refuses one whose title was edited since', (t) => {
  const wire = wireRepository(t);
  wire.suggest('Proposed: A wire suggestion');
  const refreshed = wire.queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const item = wire.cached();
  assert.equal(item?.category, 'suggested', JSON.stringify(item));
  assert.match(String(item.version), /^[0-9a-f]{64}$/, JSON.stringify(item));

  const acted = wire.reader('act', '--card=27', '--action=keep', `--version=${item.version}`);
  assert.equal(acted.status, 0, acted.stderr);
  const recorded = /** @type {string} */ (acted.stdout.trimEnd().split('\n').at(-1));
  assert.ok(recorded.startsWith(RECORD_PREFIX), `the act's last line holds no undo record: ${acted.stdout}`);
  const undoArgs = ['undo', '--card=27', '--action=keep', `--record=${recorded.slice(RECORD_PREFIX.length)}`];
  const titled = (title) => ({ args: ['issue', 'edit', '27', '--repo', BOARD_SLUG, '--title', title], text: undefined });

  wire.suggest('A wire suggestion');
  const undone = wire.reader(...undoArgs);
  assert.equal(undone.status, 0, undone.stderr);
  assert.equal(undone.stdout.trimEnd().split('\n').at(-1), 'owner-queue: card 27: keep taken back');
  const written = [titled('A wire suggestion'), titled('Proposed: A wire suggestion')];
  assert.deepEqual(wire.writes(), written);

  wire.suggest('A wire suggestion, renamed');
  const refused = wire.reader(...undoArgs);
  assert.equal(refused.status, 1, refused.stderr);
  assert.equal(refused.stderr, 'owner-queue: card 27 moved since it was accepted: its title was edited\n');
  assert.deepEqual(wire.writes(), written);
});

test('ANTI-REGRESSION: owner queue distinguishes corrupt and valid saved review bytes', (t) => {
  for (const greptile of [true, false]) {
    const copied = copyOwnerQueueToolkit();
    t.after(() => copied.cleanup());
    const wire = wireRepository(t, copied);
    const { bodyPath, head } = wire.waiting(greptileSettings(greptile));
    const body = writeUp('Card 27 ships the wire.', `No visual change.\n\nReviewed commit: ${head}`,
      proofOf({ review: greptile ? SIGN_OFF_FALLBACK_REVIEW : SIGN_OFF_DISABLED_REVIEW }));
    const read = (bytes) => {
      writeFileSync(bodyPath, Buffer.concat([Buffer.from('Review context: '), bytes, Buffer.from(`\n\n${body}`)]));
      const result = wire.reader();
      assert.equal(result.status, 0, result.stderr);
      const item = shown(JSON.parse(result.stdout).items).find((entry) => entry.card === wire.number && entry.category === 'merge');
      assert.ok(item, result.stdout);
      return item;
    };

    const literal = read(Buffer.from('\uFFFD'));
    const corrupt = read(Buffer.from([0xff]));
    assert.equal(literal.reason, 'outside a Herdr job also: sign-off', 'valid UTF-8 containing a literal replacement character');
    assert.equal(literal.head, head);
    assert.deepEqual(Object.keys(corrupt).sort(), ['card', 'category', 'missing', 'title']);
    assert.match(corrupt.missing.fact, /\b(?:invalid UTF-8|not valid UTF-8)\b/i);
    assert.equal(corrupt.missing.next, "Reopen the job's session on this machine.");
  }
});

test("the real show-first command chain turns a building card's marker on and off", (t) => {
  const wire = wireRepository(t);
  const key = `${toolkit.root}#${wire.number}`;
  const labelled = (flag) => ({ args: ['issue', 'edit', String(wire.number), '--repo', BOARD_SLUG, flag, 'show-me-first'], text: undefined });

  wire.building([]);
  const on = wire.queue('show-first', key, 'on');
  assert.deepEqual({ status: on.status, stdout: on.stdout }, { status: 0, stdout: '' }, on.stderr);
  assert.deepEqual(wire.writes(), [labelled('--add-label')]);

  wire.building(['show-me-first']);
  const off = wire.queue('show-first', key, 'off', NO_TERMINALS);
  assert.deepEqual({ status: off.status, stdout: off.stdout }, { status: 0, stdout: 'wake: none waiting\n' }, off.stderr);
  assert.deepEqual(wire.writes(), [labelled('--add-label'), labelled('--remove-label')]);
});

// Card 27's version as the real reader's document draws it, the board read through the fake.
function wireVersion(wire) {
  const read = wire.reader();
  assert.equal(read.status, 0, read.stderr);
  return JSON.parse(read.stdout).board.cards.find((entry) => entry.card === wire.number)?.version;
}

test('the real move command chain moves a card to Ready and places it last', (t) => {
  const wire = wireRepository(t);
  wire.ranked('A wire card');
  const version = wireVersion(wire);

  const moved = wire.reader('move', `--card=${wire.number}`, '--move=ready', `--version=${version}`);

  assert.equal(moved.status, 0, moved.stderr);
  assert.equal(moved.stdout.trimEnd().split('\n').at(-1), `owner-queue: card ${wire.number}: ready written`);
  // The position write as GitHub's updateProjectV2ItemPosition takes it, with afterId naming card 28's item.
  const placeAfter = 'mutation($project: ID!, $item: ID!, $after: ID!) { updateProjectV2ItemPosition(input: {projectId: $project, itemId: $item, afterId: $after}) { clientMutationId } }';
  assert.deepEqual(wire.writes(), [
    { args: ['api', 'graphql', '-f', `query=${placeAfter}`, '-f', 'project=PVT_wire', '-f', `item=PVTI_${wire.number}`, '-f', 'after=PVTI_28'], text: undefined },
    { args: ['project', 'item-edit', '--id', `PVTI_${wire.number}`, '--project-id', 'PVT_wire', '--field-id', 'PVTSSF_wire', '--single-select-option-id', optionId('Ready')], text: undefined },
  ]);
});

test('the real move command chain places a Ready card at the place it names', (t) => {
  const wire = wireRepository(t);
  wire.ranked('A wire card', 'Ready');
  const version = wireVersion(wire);

  const moved = wire.reader('move', `--card=${wire.number}`, '--move=place', `--version=${version}`, '--to=1');

  assert.equal(moved.status, 0, moved.stderr);
  assert.equal(moved.stdout.trimEnd().split('\n').at(-1), `owner-queue: card ${wire.number}: place written`);
  // The position write as GitHub's updateProjectV2ItemPosition takes it for first place: no afterId.
  const placeFirst = 'mutation($project: ID!, $item: ID!) { updateProjectV2ItemPosition(input: {projectId: $project, itemId: $item}) { clientMutationId } }';
  assert.deepEqual(wire.writes(), [
    { args: ['api', 'graphql', '-f', `query=${placeFirst}`, '-f', 'project=PVT_wire', '-f', `item=PVTI_${wire.number}`], text: undefined },
  ]);
});

test('the real move command chain refuses a card changed since it was drawn and writes nothing', (t) => {
  const wire = wireRepository(t);
  wire.ranked('A wire card');
  const version = wireVersion(wire);
  wire.ranked('A wire card, renamed');

  const moved = wire.reader('move', `--card=${wire.number}`, '--move=ready', `--version=${version}`);

  assert.equal(moved.status, 1, moved.stderr);
  assert.equal(moved.stderr, `owner-queue: card ${wire.number} changed since the panel drew it: refresh the queue\n`);
  assert.deepEqual(wire.writes(), []);
});

// A merge's report reads the merged pull request GitHub associates with the merge commit, its card, the wait level at
// the merge's first parent and its screenshots, each through a fake. The pull request bodies are synthetic text in the
// three Decision card shapes the resume skill's chat presentation (review-and-push.md, blocks 1 to 5) has produced:
// labelled blocks, heading paragraphs and unlabelled paragraphs. The expected reports are written by hand from that
// presentation, the `Waiting for you:` comment the deliver step posts and the wait judgement of merge-evidence.mjs.
// A weekly retro as the local job files it: the write-up the owner reads, then the card drafts as one line of JSON in
// a fenced block. Draft 1 is for another repository, draft 2 for the board's own, and proposal 3 carries no draft.
const OTHER_SLUG = 'example-owner/other-repo';
const RETRO = 60;
const RETRO_WEEK = '2026-11-02';
const RETRO_MARKER = 'PRIVATE_RETRO_584';
const RETRO_DRAFTS = [
  { n: 1, repository: OTHER_SLUG, title: 'Shorter refusals in the queue panel', problem: 'A refusal runs past the width of the panel.',
    build: 'One short line for each refusal.', criteria: ['Every refusal fits one line.', 'No refusal names a credential.'], kind: 'feature', label: 'enhancement', workstream: 'Platform' },
  { n: 2, repository: BOARD_SLUG, title: 'A plainer name for the build order', problem: 'The build order is named two ways.',
    build: 'One name on every screen.', criteria: ['Each screen uses the one name.'], kind: 'task', label: 'task', workstream: 'Product' },
];
const RETRO_WRITE_UP = [
  'This is the weekly retro written on your laptop from your own chats.', '',
  '## Proposals', '',
  `### Proposal 1 for ${OTHER_SLUG}`, '', 'Summary: Refusals are too long to read.', '', `> make the refusals shorter ${RETRO_MARKER}`, '', 'other-repo, Claude Code, 3 November, owner', '',
  `### Proposal 2 for ${BOARD_SLUG}`, '', 'Summary: The build order has two names.', '', '> call it one thing', '', 'example-repo, Codex, 4 November, owner', '',
  `### Proposal 3 for ${BOARD_SLUG}`, '', 'Summary: Fewer status words.', '', '> too many words', '', 'example-repo, Codex, 5 November, owner', '', 'No card offered: none was drafted.', '',
  '## Where I think you were wrong', '', '### Point 1', '', 'Claim: The panel should stay as it is.', '', 'Why: You asked for the opposite a day later.', '', '> leave the panel alone', '', 'example-repo, Claude Code, 6 November, owner', '',
  '## Left out', '', 'Nothing was left out.',
].join('\n');
const retroBody = (proposals, writeUp) => `${writeUp}\n\n## Card drafts\n\n\`\`\`json fabraik-retro\n${JSON.stringify({ format: 1, week: RETRO_WEEK, proposals })}\n\`\`\`\n`;

// The act model with the weekly retro as card RETRO, a suggestion in Backlog.
function retroModel(proposals = RETRO_DRAFTS, writeUp = RETRO_WRITE_UP) {
  const model = actModel();
  model.cards[RETRO] = { title: `Proposed: Weekly retro for the week of ${RETRO_WEEK}`, status: 'Backlog', body: retroBody(proposals, writeUp), comments: [] };
  return model;
}

const retroItem = async (model) => (await collectModel(model)).document.items.find((item) => item.card === RETRO);

// The card a picked draft is filed as: its three sections, its routing line where it goes to another repository, and
// the week of the retro it came from. Nothing else.
const pickedCard = (draft) => ['## Problem', '', draft.problem, '', '## What to build', '', draft.build, '', '## Acceptance criteria', '',
  ...draft.criteria.map((line) => `- [ ] ${line}`), '',
  ...(draft.repository !== BOARD_SLUG && draft.workstream !== undefined ? [`Workstream: ${draft.workstream}`, ''] : []),
  `Local retro: ${RETRO_WEEK}`, ''].join('\n');
const pickedLine = (proposal, number, repository) => ({ args: ['issue', 'comment', String(RETRO), '--repo', BOARD_SLUG, '--body-file', '<file>'],
  text: `Picked: proposal ${proposal} became card ${number} in ${repository}.` });

test('ANTI-REGRESSION: picking a retro proposal posts only its stored draft to the repository the draft names', async () => {
  const pick = async (model, proposal, version) => acting(model, { card: RETRO, action: 'pick', proposal, version: version ?? (await versionsOf(model)).get(RETRO) });
  const created = (draft) => ({ args: ['issue', 'create', '--repo', draft.repository, '--title', draft.title, '--body-file', '<file>', '--label', draft.label], text: pickedCard(draft) });

  const [elsewhere, own] = RETRO_DRAFTS;
  const sent = await pick(retroModel(), 1);
  assert.equal(sent.refused, undefined, 'a draft for another repository is picked');
  assert.deepEqual(sent.writes, [created(elsewhere), pickedLine(1, 900, OTHER_SLUG)], 'one card in the repository the draft names, then the note on the retro');
  assert.equal(sent.logged.at(-1), `owner-queue: card ${RETRO}: pick written`);
  assert.deepEqual(sent.bodyFiles.filter((path) => existsSync(path)), [], 'no body file is left');

  const kept = await pick(retroModel(), 2);
  assert.equal(kept.refused, undefined, 'a draft for the board\'s own repository is picked');
  assert.deepEqual(kept.writes, [
    created(own),
    { board: { card: 900, added: true } },
    { board: { card: 900, field: 'Status', value: 'Backlog' } },
    { board: { card: 900, field: ROUTING_FIELD, value: 'Product' } },
    pickedLine(2, 900, BOARD_SLUG),
  ], 'one card in the own repository, placed in Backlog with its routing value, then the note on the retro');

  for (const { calls, writes } of [sent, kept]) {
    assert.equal(JSON.stringify([calls, writes]).includes(RETRO_MARKER), false, 'nothing of the write-up is in any call or write');
  }

  // Each row: the model, the proposal picked, and a change made after the panel drew the item.
  const edited = (change) => RETRO_DRAFTS.map((draft) => ({ ...draft, ...change(draft) }));
  /** @type {[string, Model, number, (Edit | null)?, string?][]} */
  const rows = [
    ['a proposal with no draft', retroModel(), 3],
    ['a proposal already picked', (() => { const model = retroModel(); model.cards[RETRO].comments.push(comment(RETRO, 3601, `Picked: proposal 1 became card 77 in ${OTHER_SLUG}.`)); return model; })(), 1],
    ['a retro edited since the panel drew it', retroModel(), 1, (model) => { model.cards[RETRO].body = retroBody(edited((draft) => ({ build: `${draft.build} And more.` })), RETRO_WRITE_UP); }],
    ['a draft holding a web address', retroModel(edited((draft) => (draft.n === 1 ? { problem: 'See https://example.com/page for it.' } : {}))), 1],
    ['an own-repository draft with a label the board lacks', retroModel(edited((draft) => (draft.n === 2 ? { label: 'chore' } : {}))), 2],
    ['a card of that title with another body', Object.assign(retroModel(), { filed: { [OTHER_SLUG]: [
      { number: 31, title: elsewhere.title, body: 'Another card.', state: 'open', html_url: `https://github.com/${OTHER_SLUG}/issues/31` }] } }), 1,
    null, `card 31 in ${OTHER_SLUG} already has this title and is not this draft: answer in chat`],
  ];
  const refusal = (message, fixed) => {
    if (typeof message !== 'string' || message === '' || /[\r\n]/.test(message) || /^unexpected (?:gh|git) /.test(message) || message.includes(RETRO_MARKER)) return message;
    return fixed === undefined || message === fixed ? fixed ?? 'one line' : message;
  };
  const observed = [];
  for (const [row, model, proposal, after, fixed] of rows) {
    const version = (await versionsOf(model)).get(RETRO);
    after?.(model);
    const { writes, refused } = await pick(model, proposal, version);
    observed.push({ row, writes, refused: refusal(refused, fixed) });
  }
  assert.deepEqual(observed, rows.map(([row, , , , fixed]) => ({ row, writes: [], refused: fixed ?? 'one line' })));
});

test('ANTI-REGRESSION: a weekly retro write-up holding an image or raw HTML is carried as plain text', async () => {
  const image = `${RETRO_WRITE_UP}\n\n![shot](https://example.com/a.png)`;
  const html = `${RETRO_WRITE_UP}\n\n<img src="https://example.com/a.png">`;
  assert.deepEqual(await Promise.all([image, html, RETRO_WRITE_UP].map(async (writeUp) => (await retroItem(retroModel(RETRO_DRAFTS, writeUp))).writeUp)), [{ plain: image }, { plain: html }, RETRO_WRITE_UP]);
});

test('a retro proposal already picked is marked with its card', async () => {
  const cardsOf = async (login) => {
    const model = retroModel();
    model.cards[RETRO].comments.push(comment(RETRO, 3601, `Picked: proposal 2 became card 77 in ${BOARD_SLUG}.`, login));
    const { proposals } = await retroItem(model);
    assert.ok(Array.isArray(proposals), 'the retro item carries its proposals');
    return proposals.map(({ n, card: made }) => ({ n, card: made ?? null }));
  };
  assert.deepEqual(await cardsOf('owner'), [{ n: 1, card: null }, { n: 2, card: { repository: BOARD_SLUG, number: 77 } }]);
  assert.deepEqual(await cardsOf('someone'), [{ n: 1, card: null }, { n: 2, card: null }], 'the same words from another account mark nothing');
});

test('a weekly retro issue reads as a suggested item with its write-up and proposals', async () => {
  const item = await retroItem(retroModel());
  assert.equal(item.category, 'suggested');
  assert.equal(item.writeUp, RETRO_WRITE_UP, 'the write-up is the body before the card drafts');
  assert.deepEqual(item.proposals, RETRO_DRAFTS.map((draft) => Object.fromEntries(Object.entries(draft).filter(([name]) => name !== 'kind'))));
  const section = (heading, count) => Array.from({ length: count }, (_, index) => `### ${heading} ${index + 1}\n\nSummary: One line.`).join('\n\n');
  const reasonOf = async (proposals, points) => (await retroItem(retroModel([], `Opening line.\n\n## Proposals\n\n${section('Proposal', proposals)}\n\n## Where I think you were wrong\n\n${section('Point', points)}`))).reason;
  assert.deepEqual([item.reason, await reasonOf(1, 2), await reasonOf(0, 0)],
    ['3 proposals and 1 place I think you were wrong', '1 proposal and 2 places I think you were wrong', 'Nothing to report this week']);

  const unread = (await collectModel(retroModel(), { login: null })).document.items.find((each) => each.card === RETRO);
  assert.deepEqual([unread.category, unread.writeUp, unread.proposals], ['suggested', undefined, undefined], 'read with no login it is an ordinary suggested card');
});

test('a retro issue with a malformed drafts block reads as a plain suggested card', async () => {
  const [first] = RETRO_DRAFTS;
  const lines = [
    ['a block that is not JSON', '{"format": 1, "week":'],
    ['another format number', JSON.stringify({ format: 2, week: RETRO_WEEK, proposals: RETRO_DRAFTS })],
    ['a draft holding a web address', JSON.stringify({ format: 1, week: RETRO_WEEK, proposals: [{ ...first, problem: 'See https://example.com/page for it.' }] })],
    ['two drafts of one number', JSON.stringify({ format: 1, week: RETRO_WEEK, proposals: [first, first] })],
  ];
  const observed = await Promise.all(lines.map(async ([row, line]) => {
    const model = retroModel();
    model.cards[RETRO].body = `${RETRO_WRITE_UP}\n\n## Card drafts\n\n\`\`\`json fabraik-retro\n${line}\n\`\`\`\n`;
    const { category, writeUp, proposals } = await retroItem(model);
    return { row, category, writeUp, proposals };
  }));
  assert.deepEqual(observed, lines.map(([row]) => ({ row, category: 'suggested', writeUp: undefined, proposals: undefined })));
});

test('a pick finishes a card an earlier pick created and closes a racing twin', async () => {
  const [, own] = RETRO_DRAFTS;
  const twin = { number: 31, title: own.title, body: pickedCard(own), state: 'open', html_url: `https://github.com/${BOARD_SLUG}/issues/31` };
  const standing = (entry) => ({ title: own.title, body: pickedCard(own), comments: [], ...entry });
  const pick = async (model) => acting(model, { card: RETRO, action: 'pick', proposal: 2, version: (await versionsOf(model)).get(RETRO) });
  const placed = [
    { board: { card: 31, added: true } },
    { board: { card: 31, field: 'Status', value: 'Backlog' } },
    { board: { card: 31, field: ROUTING_FIELD, value: 'Product' } },
  ];

  const created = Object.assign(retroModel(), { filed: { [BOARD_SLUG]: [twin] } });
  created.cards[31] = standing({ status: null, offBoard: true, unlisted: true });
  const finished = await pick(created);
  assert.equal(finished.refused, undefined);
  assert.deepEqual(finished.writes, [...placed, pickedLine(2, 31, BOARD_SLUG)], 'a card an earlier pick created is placed and noted, never created again');

  const moved = Object.assign(retroModel(), { filed: { [BOARD_SLUG]: [twin] } });
  moved.cards[31] = standing({ status: 'Ready' });
  const noted = await pick(moved);
  assert.equal(noted.refused, undefined);
  assert.deepEqual(noted.writes, [pickedLine(2, 31, BOARD_SLUG)], 'a card the owner has since moved keeps its column and routing value');
  assert.equal(moved.cards[31].status, 'Ready');

  const racing = retroModel();
  racing.duringAct = (args) => {
    if (args[1] !== 'create') return;
    /** @type {Record<string, unknown[]>} */ (racing.filed)[BOARD_SLUG].unshift(twin);
    racing.cards[31] = standing({ status: null, offBoard: true, unlisted: true });
  };
  const raced = await pick(racing);
  assert.equal(raced.refused, undefined);
  assert.deepEqual(raced.writes, [
    { args: ['issue', 'create', '--repo', BOARD_SLUG, '--title', own.title, '--body-file', '<file>', '--label', own.label], text: pickedCard(own) },
    { args: ['issue', 'close', '900', '--repo', BOARD_SLUG, '--reason', 'not planned'] },
    ...placed,
    pickedLine(2, 31, BOARD_SLUG),
  ], 'the card created beside a lower-numbered twin is closed, and the twin is the one placed and named');
});

test('picking a retro proposal works on a board with no routing field', async (t) => {
  const unrouted = copyToolkit(GITHUB_TEST_CONFIG
    .replace("export const ROUTING_FIELD = 'Workstream';", 'export const ROUTING_FIELD = null;')
    .replace("export const ROUTING_OPTIONS = ['Go-to-market', 'Product', 'Platform'];", 'export const ROUTING_OPTIONS = [];'));
  t.after(() => unrouted.cleanup());
  for (const name of ['lib/pre-approved-run.mjs', 'lib/closeout-cleanup.mjs', 'lib/run-folder.mjs', 'lib/owner-queue.mjs']) {
    mkdirSync(dirname(unrouted.script(name)), { recursive: true });
    copyFileSync(toolkit.script(name), unrouted.script(name));
  }
  const held = await unrouted.load('lib/board-config.mjs');
  assert.equal(held.ROUTING_FIELD, null, 'the copy has no routing field');
  const reader = await unrouted.load('lib/owner-queue.mjs');
  const [, own] = RETRO_DRAFTS;
  const plain = Object.fromEntries(Object.entries(own).filter(([name]) => name !== 'workstream'));
  const pick = async (draft) => {
    const model = retroModel([draft]);
    const readers = { ...modelReaders(model), login: 'owner' };
    const version = (await reader.collect({ ...readers, hostname: HOST, executor: actExec(model).exec })).items.find((item) => item.card === RETRO).version;
    const { exec, writes } = actExec(model);
    try {
      await reader.act({ ...readers, executor: exec, output: { log: () => {}, error: () => {} }, card: RETRO, action: 'pick', proposal: 2, version });
      return { writes };
    } catch (error) {
      return { writes, refused: /** @type {Error} */ (error).message };
    }
  };
  assert.deepEqual(await pick(plain), { writes: [
    { args: ['issue', 'create', '--repo', BOARD_SLUG, '--title', own.title, '--body-file', '<file>', '--label', own.label], text: pickedCard(plain) },
    { board: { card: 900, added: true } },
    { board: { card: 900, field: 'Status', value: 'Backlog' } },
    pickedLine(2, 900, BOARD_SLUG),
  ] }, 'a draft with no routing value is filed and placed with a column alone');
  assert.deepEqual(await pick(own), { writes: [], refused: 'proposal 2\'s routing value is not one this board takes: answer in chat' });
});

test('the act command takes a proposal for a pick and for no other action, refusing any other shape with exit 2 before any read', () => {
  const hex = 'c'.repeat(64);
  const shapes = [
    ['act', '--card=60', '--action=pick', `--version=${hex}`],
    ['act', '--card=60', '--action=pick', `--version=${hex}`, '--proposal=0'],
    ['act', '--card=60', '--action=pick', `--version=${hex}`, '--proposal=one'],
    ['act', '--card=60', '--action=keep', `--version=${hex}`, '--proposal=1'],
    ['act', '--card=60', '--action=answer', `--version=${hex}`, '--reply=yes', '--proposal=1'],
  ];
  const entered = shapes.map((args) => {
    const logged = [];
    const errors = [];
    const code = readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    return { args, code, errors, logged };
  });
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, errors: [READER_USAGE], logged: [] })));
});

const MERGE = '5d41402abc4b2a76b9719d911017c592ae2f9b1e';
const MERGE_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const FIRST_PARENT = '7c4a8d09ca3762af61e59520943dc26494f8941b';
const OTHER_MERGE = 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3';
const FETCHED_MAIN = 'de9f2c7fd25e1b3afad3e85a0bd17d9b100db4b3';
const PULL = 812;
const PULL_TITLE = 'Each merged line opens its report';
const PULL_URL = `https://github.com/${BOARD_SLUG}/pull/${PULL}`;
const MERGED_CARD = 801;
const MERGED_CARD_TITLE = 'Merged work shows its report';
// The merged pull request's last head, one it had before a force push, and one it had before that.
const MERGED_HEAD = 'c'.repeat(40);
const EARLIER_HEAD = 'e'.repeat(40);
const OLDER_HEAD = 'a1'.repeat(20);
const OPENED = '2026-11-14T09:00:00Z';
const MERGED_AT = '2026-11-14T12:00:00Z';
const CLAIM = { body: 'Claim: machine-a, Claude Code, 2026-11-14T08:00Z', createdAt: '2026-11-14T08:00:00Z' };
const levelText = (level) => JSON.stringify({ version: 1, waitForOwner: level });

const CHECK_LINES = ['Passed: lint and the script suite on the final commit; the focused tests of every slice.', 'Failed: none', 'Untested: none'];
const RISK_LINES = ['Undo: easy. A later release corrects a wrong shared file.', 'Reach: wide. Every adopter running Herdr receives it.'];

// Screenshot k: its alt text as the deliver step writes it, its markdown image in the body, the signed address GitHub's
// bodyHTML gives its `<img>` on `host`, and that `<img>` with its attributes in either order.
const shotAlt = (k) => `screenshot-${k} ${createHash('sha1').update(`synthetic screenshot ${k}`).digest('hex')}`;
const shotUuid = (k) => `0b5e1a2c-4d3f-4e6a-9b7c-${String(k).padStart(12, '0')}`;
const shotImage = (k) => `![${shotAlt(k)}](https://github.com/user-attachments/assets/${shotUuid(k)})`;
const shotSrc = (k, host = 'private-user-images.githubusercontent.com') => `https://${host}/90001/41700${k}-${shotUuid(k)}.png?jwt=FAKE.signed.${k}`;
const imgTag = (alt, src, altFirst = false) => `<p><a target="_blank" rel="noopener noreferrer" href="${src}">${altFirst
  ? `<img alt="${alt}" src="${src}" style="max-width: 100%;">` : `<img src="${src}" alt="${alt}" style="max-width: 100%;">`}</a></p>`;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('first screenshot')]);
const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from('second screenshot')]);
// A download's reply, made afresh for each fetch.
const imageReply = (bytes, type) => () => new Response(bytes, { status: 200, headers: { 'content-type': type, 'content-length': String(bytes.length) } });

// The three Decision card shapes, each with block 1, a screenshot block, a yes, the risk and the check lines.
const LABELLED_CHANGED = 'Opening a merged line shows what it changed and why it did not wait.\n\nPicked: the side sheet the Floor already uses.';
const LABELLED_OPENING = `**What changes for you:** ${LABELLED_CHANGED}`;
const labelledCard = (screenshot = 'screenshots under Evidence') => [
  '<!-- Block 1: the Summary\'s opening sentences. -->',
  '',
  LABELLED_OPENING,
  '',
  `**Screenshot:** ${screenshot}`,
  '',
  '**What a yes accepts:** Nothing',
  '',
  '**Risk:**',
  ...RISK_LINES,
  '',
  '**Checks:**',
  ...CHECK_LINES,
].join('\n');
const HEADING_CHANGED = 'Each merged line in the queue panel opens a report of what it changed and why it did not wait.';
const headingCard = (screenshot = ['no visual change']) => [
  '**What changes**', '', HEADING_CHANGED, '',
  '**Screenshot**', '', ...screenshot.flatMap((line) => [line, '']),
  '**What a yes accepts**', '', '- Nothing beyond the card.', '',
  '**Risk**', '', ...RISK_LINES, '',
  '**Checks**', '', ...CHECK_LINES,
].join('\n');
const UNLABELLED_CHANGED = 'A merged line on the Floor opens its report.\nThe report names its pull request.';
const unlabelledCard = () => [
  UNLABELLED_CHANGED, '',
  'Screenshots: none, the work has no visual change.', '',
  'What a yes accepts:', '- Nothing beyond the card.', '',
  ...RISK_LINES, '',
  ...CHECK_LINES,
].join('\n');

// A merged pull request's body as the pull request template lays it out, its Evidence holding `evidence` and its
// Decision card `decision` (none where it is null), with a settled review. `undo` false leaves out every Undo: line
// outside the Decision card.
function pullBody({ decision, evidence = ['No visual change.'], undo = true }) {
  return [
    '## Summary', '', 'Each merged line opens its report.', '', `Closes #${MERGED_CARD}`, '',
    '## Not done', '', 'Nothing', '',
    '## Merge Danger', '', ...(undo ? RISK_LINES : RISK_LINES.slice(1)), '',
    '## Evidence', '', ...evidence.flatMap((line) => [line, '']), ...CHECK_LINES, RECEIPT, '',
    ...(decision === null ? [] : ['<details>', '', '<summary>Decision card</summary>', '', decision, '', '</details>', '']),
    '## Review', '', 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0', '',
  ].join('\n');
}

// A pull request as GitHub's associatedPullRequests lists it, merged by default into `main` as MERGE, closing card
// `closes` titled `closesTitle`.
const pullNode = ({ number = PULL, oid = MERGE, merged = true, body, bodyHTML = '', closes = MERGED_CARD, closesTitle = MERGED_CARD_TITLE }) => ({
  number, title: PULL_TITLE, url: `https://github.com/${BOARD_SLUG}/pull/${number}`, body, bodyHTML,
  createdAt: OPENED, mergedAt: merged ? MERGED_AT : null, merged, baseRefName: 'main', mergeCommit: merged ? { oid } : null, headRefOid: MERGED_HEAD,
  closingIssuesReferences: { nodes: [{ number: closes, title: closesTitle }] },
});

// The pull requests GitHub associates with MERGE: an earlier one merged as another commit and an open one, listed ahead
// of the one MERGE merged, which has `body` and `bodyHTML`.
const associated = (body, bodyHTML = '') => [
  pullNode({ number: 790, oid: OTHER_MERGE, body: pullBody({ decision: unlabelledCard() }) }),
  pullNode({ number: 811, merged: false, body: pullBody({ decision: unlabelledCard() }) }),
  pullNode({ body, bodyHTML }),
];

// The GraphQL reply of the associated pull request read: `nodes` where the query names the commit, no commit otherwise.
const pullsRead = (repositoryId, nodes, named = true) => ({ data: { repository: {
  id: repositoryId, nameWithOwner: BOARD_SLUG, defaultBranchRef: { name: 'main' }, object: named ? { associatedPullRequests: { nodes } } : null,
} } });

// readCard's reply for card `number`: its `comments` ({ body, createdAt }) by `owner`, unedited, and its `labels`.
const cardRead = (repositoryId, number, title, comments, labels = []) => ({ data: { viewer: { login: 'owner' }, repository: { id: repositoryId, issue: {
  state: 'CLOSED', title, body: `Scope of card ${number}.`, lastEditedAt: null,
  comments: { pageInfo: { hasNextPage: false }, nodes: comments.map(({ body, createdAt }, at) => ({
    author: { login: 'owner' }, editor: null, createdAt, lastEditedAt: null, url: commentUrl(number, 4000 + at), body,
  })) },
  labels: { pageInfo: { hasNextPage: false }, nodes: labels.map((name) => ({ name })) },
} } } });

// The GraphQL reply of a card's label history: its label `events` ({ __typename, createdAt, label }), oldest first as
// GitHub's timeline lists them, on one page with no earlier page.
const labelHistory = (repositoryId, events) => ({ data: { repository: { id: repositoryId, issue: {
  timelineItems: { pageInfo: { hasPreviousPage: false }, nodes: events },
} } } });

const PULL_FAILURE = 'gh: HTTP 502 Bad Gateway on the pull request read';
const CARD_FAILURE = 'gh: HTTP 504 Gateway Timeout on the card read';

// The gh `report` reads through, each call recorded: the board repository as configuredRepository reads it, the pull
// requests associated with a commit, card MERGED_CARD's read and its label history, which holds `events`, the commit
// status history of MERGED_HEAD, EARLIER_HEAD and OLDER_HEAD, `statuses` holding a head's history newest first, and the
// pull request's force pushes `pushes`, with earlier pages where `hasPreviousPage`. `fail` names the read that fails:
// `pull`, `card` and `statusHistory` throw, and `history`, the label history's, and `pushes` answer text that is
// not JSON. A second read of one head's status history throws too.
/** @param {{ nodes?: unknown[], comments?: unknown[], labels?: unknown[], events?: unknown[], fail?: string,
 *   statuses?: Record<string, unknown[]>, pushes?: unknown[], hasPreviousPage?: boolean }} options */
function reportExec({ nodes, comments, labels, events = [], fail, statuses = {}, pushes = [], hasPreviousPage = false }) {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    const call = args.join(' ');
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (call === `repo view ${BOARD_SLUG} --json id,nameWithOwner`) return JSON.stringify({ id: 'R_report', nameWithOwner: BOARD_SLUG });
    if (query.includes('associatedPullRequests')) {
      if (fail === 'pull') throw new Error(PULL_FAILURE);
      return JSON.stringify(pullsRead('R_report', nodes, args.some((arg) => arg.includes(MERGE))));
    }
    if (query.includes('comments(first: 100)')) {
      if (fail === 'card') throw new Error(CARD_FAILURE);
      assert.ok(args.includes(`number=${MERGED_CARD}`), `unexpected card read: ${call}`);
      return JSON.stringify(cardRead('R_report', MERGED_CARD, MERGED_CARD_TITLE, comments, labels));
    }
    const listed = [MERGED_HEAD, EARLIER_HEAD, OLDER_HEAD].find((sha) => call === `api repos/${BOARD_SLUG}/commits/${sha}/statuses?per_page=100`);
    if (listed !== undefined) {
      if (fail === 'statusHistory' || calls.filter((made) => made.join(' ') === call).length > 1) throw new Error('gh: HTTP 502 Bad Gateway on the status history read');
      return JSON.stringify(statuses[listed] ?? []);
    }
    if (query.includes('HeadRefForcePushedEvent')) {
      if (fail === 'pushes') return 'not json';
      return JSON.stringify({ data: { repository: { id: 'R_report', pullRequest: { timelineItems: { pageInfo: { hasPreviousPage }, nodes: pushes } } } } });
    }
    if (query.includes('timelineItems')) {
      if (fail === 'history') return 'not json';
      return JSON.stringify(labelHistory('R_report', events));
    }
    throw new Error(`unexpected gh ${call}`);
  };
  return { exec, calls };
}

// A git where fetched main's settings file holds `fetchedText` and the merge's first parent's holds `parentText`, or
// none where it is undefined. It answers readWaitLevel's three reads at fetched main, and the same reads at the first
// parent however git is asked to name it: `<merge>^`, `<merge>^1`, `<merge>~1` or its sha; the merge leaves the
// settings file as its first parent holds it.
function mergeGit({ parentText, fetchedText }) {
  const fetched = settingsGit({ settingOid: FETCHED_MAIN, settingText: fetchedText });
  const settings = '.agents/factory-settings.json';
  const names = [`${MERGE}^`, `${MERGE}^1`, `${MERGE}~1`, FIRST_PARENT];
  return (args) => {
    const command = JSON.stringify(args);
    if (command === JSON.stringify(['--no-replace-objects', 'diff-tree', '-r', '--name-only', `${MERGE}^1`, MERGE, '--', settings])) return '';
    for (const name of names) {
      if (command === JSON.stringify(['rev-parse', '--verify', '--quiet', `${name}^{commit}`])) return `${FIRST_PARENT}\n`;
      if (command === JSON.stringify(['ls-tree', '--full-tree', '--format=%(objectmode)', name, '--', settings])) return parentText === undefined ? '' : '100644\n';
      if (command === JSON.stringify(['show', `${name}:${settings}`]) && parentText !== undefined) return parentText;
    }
    return fetched(args);
  };
}

const WHEN_NEEDED_AT_PARENT = mergeGit({ parentText: levelText('when-needed'), fetchedText: levelText('on-screen') });

// The merge's report, read with the level when-needed at its first parent and on-screen on fetched main unless `git`
// says otherwise, the card's label history holding no event unless `events` says otherwise, and `shots` answering the
// downloads by address: the report, the gh calls, the addresses fetched and the `redirect` and `signal` each download was
// made with.
// `alter` is `[query, change]`: the reply to each gh call whose query holds `query` is parsed and its repository edited by
// `change` before the report reads it.
/**
 * @typedef {[string, (repository: Record<string, any>) => void]} Alter any because a typed repository fails tsc where `nodes.at(-1)` is read (TS2532 'possibly undefined' at the closing-card edit, TS2345 at `lastEvent`) and `timelineItems.nodes` is both set to null and read (TS18047), without changing the assertions
 * @typedef {{ nodes: unknown[], comments?: unknown[], labels?: unknown[], events?: unknown[], fail?: string, shots?: Record<string, () => unknown>,
 *   git?: (args: string[]) => string, alter?: Alter, statuses?: Record<string, unknown[]>, pushes?: unknown[],
 *   hasPreviousPage?: boolean }} ReportOptions
 * @param {ReportOptions} options
 */
async function reporting({ nodes, comments = [CLAIM], labels = [], events, fail, shots = {}, git = WHEN_NEEDED_AT_PARENT, alter, statuses, pushes, hasPreviousPage }) {
  const { exec: read, calls } = reportExec({ nodes, comments, labels, events, fail, statuses, pushes, hasPreviousPage });
  const exec = alter === undefined ? read : (args) => {
    const reply = read(args);
    if (!args.some((arg) => arg.startsWith('query=') && arg.includes(alter[0]))) return reply;
    const parsed = JSON.parse(reply);
    alter[1](parsed.data.repository);
    return JSON.stringify(parsed);
  };
  const fetched = [];
  const settings = [];
  const fetch = async (url, init) => {
    fetched.push(String(url));
    settings.push({ redirect: init?.redirect, signal: init?.signal instanceof AbortSignal });
    const reply = shots[String(url)];
    if (reply === undefined) throw new Error('unexpected download');
    return reply();
  };
  const document = await report({ sha: MERGE, executor: exec, run: git, fetch });
  return { document, calls, fetched, settings };
}

// A merge that shows its work: the Evidence shows screenshots 1 and 2, the second `<img>` writing alt before src, and
// the heading-paragraph Decision card repeats screenshot 1, whose repeat GitHub signs at another address.
const REPEAT_SRC = shotSrc(1).replace('FAKE.signed.1', 'FAKE.signed.1.repeat');
const ON_SCREEN_BODY = pullBody({ decision: headingCard([shotImage(1)]), evidence: [shotImage(1), shotImage(2)] });
const ON_SCREEN_HTML = ['<h2>Evidence</h2>', imgTag(shotAlt(1), shotSrc(1)), imgTag(shotAlt(2), shotSrc(2), true),
  '<details><summary>Decision card</summary>', imgTag(shotAlt(1), REPEAT_SRC), '</details>'].join('\n');
const ON_SCREEN_SHOTS = { [shotSrc(1)]: imageReply(PNG, 'image/png'), [shotSrc(2)]: imageReply(JPEG, 'image/jpeg') };

// The outcome fields a report carries, each only where it carries it.
const outcomeFields = (document) => Object.fromEntries(['outcome', 'level', 'waiting', 'holds', 'cause', 'lasting'].filter((key) => key in document).map((key) => [key, document[key]]));

test('the report of a merge that did not wait says what changed, why nothing needed the owner and carries its screenshots', async () => {
  const { document, fetched, settings } = await reporting({ nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS });

  assert.deepEqual(document, {
    format: 1,
    sha: MERGE,
    pull: { number: PULL, title: PULL_TITLE, url: PULL_URL },
    card: { number: MERGED_CARD, title: MERGED_CARD_TITLE },
    changed: HEADING_CHANGED,
    checks: CHECK_LINES,
    receipts: { unread: 'the saved write-up has no test receipts' },
    noScreen: false,
    outcome: 'nothing',
    level: 'when-needed',
    screenshots: [
      { alt: shotAlt(1), type: 'png', data: PNG.toString('base64') },
      { alt: shotAlt(2), type: 'jpeg', data: JPEG.toString('base64') },
    ],
  });
  assert.deepEqual(fetched.sort(), [shotSrc(1), shotSrc(2)].sort(), 'each screenshot is downloaded once, from its first <img>');
  assert.deepEqual(settings, fetched.map(() => ({ redirect: 'manual', signal: true })), 'each download follows no redirect itself and carries a timeout signal');
});

// new behaviour: card #415 claim 1.1. Oracle: the card's criterion 3 and the block each write-up below holds, its expected
// text and line counts worked out by hand.
test('a merge\'s report carries its write-up\'s test receipts, or why they cannot be read', async () => {
  const block = ['<details>', '<summary>Test receipts</summary>', '', '- receipt one<!-- never shown -->', '- receipt two', '', '</details>'].join('\n');
  /** @type {[string, string[], object][]} */
  const rows = [
    ['a readable block', [block], { text: '- receipt one\n- receipt two', lines: 2, shown: 2 }],
    ['no block', [], { unread: 'the saved write-up has no test receipts' }],
    ['two blocks', [block, block], { unread: "the saved write-up's test receipts cannot be told from its other text" }],
  ];
  const observed = [];
  for (const [row, blocks] of rows) {
    const body = pullBody({ decision: headingCard(), evidence: ['No visual change.', ...blocks] });
    const { document } = await reporting({ nodes: associated(body) });
    observed.push([row, document.receipts]);
  }
  assert.deepEqual(observed, rows.map(([row, , receipts]) => [row, receipts]));
});

test('ANTI-REGRESSION: merge report judges post-ready evidence against its reviewed commit', async () => {
  const head = '5ca1ab1e'.repeat(5);
  const settlement = `Run-before-merge: Windows comparison | passed | ${head} | https://github.com/example/project/actions/runs/123`;
  const body = pullBody({ decision: headingCard(), evidence: ['No visual change.', `Reviewed commit: ${head}`, settlement] })
    .replaceAll(CHECK_LINES[0], 'Passed: lint, the script suite, focused tests and Windows comparison.');
  const { document: coherent } = await reporting({ nodes: associated(body) });
  assert.deepEqual(outcomeFields(coherent), { outcome: 'nothing', level: 'when-needed' });

  const stale = body.replace(settlement, settlement.replace(head, H8));
  const { document } = await reporting({ nodes: associated(stale) });
  assert.deepEqual(outcomeFields(document), { outcome: 'disagrees', level: 'when-needed', holds: ['check'] });
});

test('the report names why a merge waited, or that its record does not add up', async () => {
  const fetchedWhenNeeded = (parentText) => mergeGit({ parentText, fetchedText: levelText('when-needed') });
  // Each row: what differs from the merge of the test above (the card's comments, its labels or the git) and the
  // outcome fields its report carries. A waiting record counts only from the card's newest claim before the merge (or from
  // the pull request opening where the card has no claim) up to the merge, and the newest one's first line is quoted; the
  // level is read at the merge's first parent.
  /** @type {[string, Partial<ReportOptions>, Record<string, unknown>][]} */
  const rows = [
    ['waited', {
      comments: [
        CLAIM,
        { body: 'Waiting for you: check', createdAt: '2026-11-14T08:30:00Z' },
        { body: 'Waiting for you: screenshot', createdAt: '2026-11-14T10:00:00Z' },
        { body: 'Waiting for you: on-screen; show-me-first\nThe owner sees the sheet first.', createdAt: '2026-11-14T11:00:00Z' },
        { body: 'Waiting for you: hard-to-undo', createdAt: '2026-11-14T13:00:00Z' },
      ],
    }, { outcome: 'waited', waiting: 'Waiting for you: on-screen; show-me-first' }],
    ['on-screen at the first parent, marked show me first', {
      comments: [{ body: 'Waiting for you: check', createdAt: '2026-11-14T07:30:00Z' }, CLAIM],
      labels: ['show-me-first'],
      git: fetchedWhenNeeded(levelText('on-screen')),
    }, { outcome: 'disagrees', level: 'on-screen', holds: ['on-screen', 'show-me-first'] }],
    ['no settings file at the first parent', { git: fetchedWhenNeeded(undefined) },
      { outcome: 'unread', cause: 'this merge\'s route cannot be read: a Herdr job merges past every card waits for you: waitForOwner is always, other routes wait for them', lasting: true }],
  ];
  const observed = [];
  for (const [row, given] of rows) {
    const { document } = await reporting({ nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, ...given });
    observed.push({ row, ...outcomeFields(document) });
  }
  assert.deepEqual(observed, rows.map(([row, , fields]) => ({ row, ...fields })));
});

// The report cannot tell which route a merge took, so a hold only the route decides is unread, never a disagreement.
test('967 a merge report says when only its route decides', async () => {
  const reviewed = `Reviewed commit: ${FIRST_PARENT}`;
  const clean = pullBody({ decision: headingCard(), evidence: ['No visual change.', reviewed] });
  const outcomeAt = async (level, body) => outcomeFields((await reporting({ nodes: associated(body), git: mergeGit({ parentText: levelText(level), fetchedText: levelText(level) }) })).document);

  assert.deepEqual(await outcomeAt('always', clean.replace('tier=code', 'tier=sign-off')), {
    outcome: 'unread',
    cause: 'this merge\'s route cannot be read: a Herdr job merges past sign-off, every card waits for you: waitForOwner is always, other routes wait for them',
    lasting: true,
  });
  const failing = clean.replaceAll('Failed: none', 'Failed: the lint step');
  assert.deepEqual(await outcomeAt('when-needed', failing), { outcome: 'disagrees', level: 'when-needed', holds: ['check'] });
  assert.deepEqual(await outcomeAt('when-needed', clean), { outcome: 'nothing', level: 'when-needed' });
});

// #702: write-ups whose held check an owner approval could cover. DEFERRED_BODY defers one finding and LINT_FAILED_BODY discloses
// a failed check. Each digest is SHA-256 over literal text, never the reader's own fingerprint.
const DEFERRED_LINE = 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1';
const ZERO_LINE = 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0';
const DEFERRED_BODY = pullBody({ decision: headingCard() }).replace(ZERO_LINE, DEFERRED_LINE);
const LINT_FAILED_BODY = pullBody({ decision: headingCard() }).replaceAll('Failed: none', 'Failed: the lint step');
const digestOf = (text) => createHash('sha256').update(text).digest('hex');
const DEFERRED_DIGEST = digestOf(`## Review\n\n${DEFERRED_LINE}\n`);
const GAPS_DIGEST = digestOf(`Failed: the lint step\nFailed: the lint step\n## Review\n\n${ZERO_LINE}\n`);
const ONE_DEFERRED = `Owner approved 1 deferred finding at review ${DEFERRED_DIGEST}`;
const TWO_DEFERRED = `Owner approved 2 deferred findings at review ${DEFERRED_DIGEST}`;
const MALFORMED = 'Owner approved 1 deferred findings at review x';
const gapsAt = (digest) => `Owner accepted disclosed testing gaps at review ${digest}`;
const OTHER_PULL_URL = `https://github.com/${BOARD_SLUG}/pull/813`;
// An approval status recorded an hour before the merge, naming this pull request unless `changes` says otherwise.
const approvalEntry = (description, changes = {}) => ({ context: 'fabraik/owner-deferral', state: 'success', description, target_url: PULL_URL,
  created_at: '2026-11-14T11:00:00Z', ...changes });
const atMergedHead = (...entries) => ({ statuses: { [MERGED_HEAD]: entries } });
// The force push that replaced head `oid`, its deferral context in `state`, or showing no status where `state` is null.
const forcePush = (oid, /** @type {string | null} */ state = 'SUCCESS', targetUrl = PULL_URL) => ({ beforeCommit: { oid,
  status: state === null ? null : { context: { state, targetUrl } } } });
// The earlier head's `entry`, any `older` ones behind it, and the one force push that replaced that head, its context in
// `state`.
const atEarlierHead = (entry, state = 'SUCCESS', ...older) => ({ statuses: { [EARLIER_HEAD]: [entry, ...older] },
  pushes: [forcePush(EARLIER_HEAD, state, entry.target_url)] });
/** @type {(fields: Record<string, unknown>) => Alter} */
const mergedPullWith = (fields) => ['associatedPullRequests', (repository) => { Object.assign(repository.object.associatedPullRequests.nodes.at(-1), fields); }];

// new behaviour: card #702. Oracle: its first acceptance criterion, a merge whose held check an owner approval could
// cover, and is not verified, reads as unread and never as a disagreement.
test('ANTI-REGRESSION: a merge report is unread where an owner approval could cover its held check and is not verified', async () => {
  const statusOf = (head) => `the fabraik/owner-deferral status of ${head}`;
  const covering = (head) => `${statusOf(head)} records an approval of this review, which this report does not verify`;
  const untimed = `${statusOf(MERGED_HEAD)} is not shown to be recorded before the merge`;
  const gone = `an earlier head of pull request #${PULL} cannot be read, with any owner approval it held`;
  const unreadHistory = (head) => `the status history of ${head} is unreadable`;
  const longHistory = (head) => `the status history of ${head} is longer than one read, so an earlier owner approval cannot be ruled out`;
  const lasting = (cause) => ({ outcome: 'unread', cause, lasting: true });
  const retried = (cause) => ({ outcome: 'unread', cause });
  const failureAfterMerge = approvalEntry(ONE_DEFERRED, { state: 'failure', created_at: '2026-11-14T12:00:01Z' });
  const failure = approvalEntry(ONE_DEFERRED, { state: 'failure', created_at: '2026-11-14T11:30:00Z' });
  const otherChecks = Array.from({ length: 99 }, () => approvalEntry('Passed', { context: 'ci/other' }));
  /** @type {[string, string, Partial<ReportOptions>, Record<string, unknown>][]} */
  const rows = [
    ['a covering approval', DEFERRED_BODY, atMergedHead(approvalEntry(ONE_DEFERRED)), lasting(covering(MERGED_HEAD))],
    ['a covering testing-gaps approval', LINT_FAILED_BODY, atMergedHead(approvalEntry(gapsAt(GAPS_DIGEST))), lasting(covering(MERGED_HEAD))],
    ['a covering approval with a null URL', DEFERRED_BODY, atMergedHead(approvalEntry(ONE_DEFERRED, { target_url: null })), lasting(covering(MERGED_HEAD))],
    ['a covering approval of a hard-to-undo merge', DEFERRED_BODY.replaceAll('Undo: easy', 'Undo: hard'), atMergedHead(approvalEntry(ONE_DEFERRED)), lasting(covering(MERGED_HEAD))],
    ['a covering earlier approval', DEFERRED_BODY, atEarlierHead(approvalEntry(ONE_DEFERRED)), lasting(covering(EARLIER_HEAD))],
    ['a malformed description', DEFERRED_BODY, atMergedHead(approvalEntry(MALFORMED)), lasting(`${statusOf(MERGED_HEAD)} has a malformed description`)],
    ['an Actions run URL', DEFERRED_BODY, atMergedHead(approvalEntry(ONE_DEFERRED, { target_url: 'https://github.com/example/project/actions/runs/123' })),
      lasting(`${statusOf(MERGED_HEAD)} has a malformed URL`)],
    ['testing gaps naming no pull request', LINT_FAILED_BODY, atMergedHead(approvalEntry(gapsAt(GAPS_DIGEST), { target_url: null })),
      lasting(`${statusOf(MERGED_HEAD)} is malformed: its approval of testing gaps names no pull request`)],
    // A time row approving 2 findings would disagree were its time trusted.
    ['recorded at the merge', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: MERGED_AT })), lasting(untimed)],
    ['a failure recorded after the merge', DEFERRED_BODY, atMergedHead(failureAfterMerge), lasting(untimed)],
    ['no status time', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: undefined })), retried(untimed)],
    ['no merge time', DEFERRED_BODY, { ...atMergedHead(approvalEntry(TWO_DEFERRED)), alter: mergedPullWith({ mergedAt: 'not a time' }) }, retried(untimed)],
    ['an earlier failure recorded after the merge', DEFERRED_BODY, atEarlierHead(failureAfterMerge, 'FAILURE'),
      lasting(`${statusOf(EARLIER_HEAD)} is not shown to be recorded before the merge`)],
    ['an earlier head that is gone', DEFERRED_BODY, { pushes: [{ beforeCommit: null }] }, lasting(gone)],
    ['earlier pages of force pushes', DEFERRED_BODY, { hasPreviousPage: true }, lasting(gone)],
    ['unreadable force pushes', DEFERRED_BODY, { fail: 'pushes' }, retried(`the force pushes of pull request #${PULL} are unreadable`)],
    ['unreadable force pushes beside a covering approval', DEFERRED_BODY, { ...atMergedHead(approvalEntry(ONE_DEFERRED)), fail: 'pushes' },
      retried(`the force pushes of pull request #${PULL} are unreadable`)],
    ['no merged head', DEFERRED_BODY, { alter: mergedPullWith({ headRefOid: null }) }, retried(`the merged head of pull request #${PULL} is unreadable`)],
    ['a malformed description on a show-me-first card', DEFERRED_BODY, { ...atMergedHead(approvalEntry(MALFORMED)), labels: ['show-me-first'] },
      { outcome: 'disagrees', level: 'when-needed', holds: ['show-me-first'] }],
    ['a covering approval replaced before the merge', DEFERRED_BODY, atMergedHead(failure, approvalEntry(ONE_DEFERRED)), lasting(covering(MERGED_HEAD))],
    ['a covering approval replaced by one of 2 findings', DEFERRED_BODY,
      atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: '2026-11-14T11:30:00Z' }), approvalEntry(ONE_DEFERRED)), lasting(covering(MERGED_HEAD))],
    ['an earlier covering approval replaced before the merge', DEFERRED_BODY, atEarlierHead(failure, 'FAILURE', approvalEntry(ONE_DEFERRED)),
      lasting(covering(EARLIER_HEAD))],
    ['a malformed approval replaced before the merge', DEFERRED_BODY, atMergedHead(failure, approvalEntry(MALFORMED)),
      lasting(`${statusOf(MERGED_HEAD)} has a malformed description`)],
    ['a failed status history read', DEFERRED_BODY, { ...atMergedHead(failure), fail: 'statusHistory' }, retried(unreadHistory(MERGED_HEAD))],
    ['a status history of 100 entries', DEFERRED_BODY, atMergedHead(failure, ...otherChecks), lasting(longHistory(MERGED_HEAD))],
    ['an earlier status only the force pushes show', DEFERRED_BODY,
      { pushes: [{ beforeCommit: { oid: EARLIER_HEAD, status: { context: { state: 'SUCCESS', targetUrl: PULL_URL } } } }] },
      retried(unreadHistory(EARLIER_HEAD))],
    ['a truncated status time', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: '2026' })), retried(untimed)],
    ['an impossible status date', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: '2026-02-30T11:00:00Z' })), retried(untimed)],
    ['a truncated merge time', DEFERRED_BODY, { ...atMergedHead(approvalEntry(TWO_DEFERRED)), alter: mergedPullWith({ mergedAt: '2027' }) }, retried(untimed)],
    ['an earlier covering approval behind a merged-head approval of 2 findings', DEFERRED_BODY, { ...atEarlierHead(approvalEntry(ONE_DEFERRED)),
      statuses: { ...atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: '2026-11-14T11:30:00Z' })).statuses,
        ...atEarlierHead(approvalEntry(ONE_DEFERRED)).statuses } }, lasting(covering(EARLIER_HEAD))],
    ['a covering approval two heads back', DEFERRED_BODY,
      { statuses: { [EARLIER_HEAD]: [approvalEntry(TWO_DEFERRED)], [OLDER_HEAD]: [approvalEntry(ONE_DEFERRED)] },
        pushes: [forcePush(OLDER_HEAD), forcePush(EARLIER_HEAD)] }, lasting(covering(OLDER_HEAD))],
    ['an earlier covering approval the force pushes do not show', DEFERRED_BODY,
      { ...atEarlierHead(approvalEntry(ONE_DEFERRED)), pushes: [forcePush(EARLIER_HEAD, null)] }, lasting(covering(EARLIER_HEAD))],
    ['earlier pages of force pushes behind an approval of 2 findings', DEFERRED_BODY,
      { ...atMergedHead(approvalEntry(TWO_DEFERRED)), hasPreviousPage: true }, lasting(gone)],
    ['an earlier status history of 100 entries of other checks', DEFERRED_BODY,
      { statuses: { [EARLIER_HEAD]: [...otherChecks, approvalEntry('Passed', { context: 'ci/other' })] },
        pushes: [forcePush(EARLIER_HEAD, 'FAILURE')] }, lasting(longHistory(EARLIER_HEAD))],
    ['an earlier approval with an Actions run URL', DEFERRED_BODY,
      atEarlierHead(approvalEntry(ONE_DEFERRED, { target_url: 'https://github.com/example/project/actions/runs/123' })),
      lasting(`${statusOf(EARLIER_HEAD)} has a malformed URL`)],
    ['a merged-head status only the force pushes show', DEFERRED_BODY, { pushes: [forcePush(MERGED_HEAD), forcePush(EARLIER_HEAD, null)] },
      retried(unreadHistory(MERGED_HEAD))],
    ['an earlier status only the older of two force pushes shows', DEFERRED_BODY,
      { pushes: [forcePush(EARLIER_HEAD), forcePush(OLDER_HEAD, null), forcePush(EARLIER_HEAD, null)] }, retried(unreadHistory(EARLIER_HEAD))],
  ];
  const observed = [];
  for (const [row, body, given] of rows) {
    const { document } = await reporting({ nodes: associated(body), ...given });
    observed.push({ row, ...outcomeFields(document) });
  }
  assert.deepEqual(observed, rows.map(([row, , , fields]) => ({ row, ...fields })));
});

// existing behaviour: card #702. Oracle: its first acceptance criterion, a genuine unapproved check failure still
// disagrees, and the live carry rule for what an earlier head's approval covers.
test('ANTI-REGRESSION: a merge report still disagrees where no owner approval covers a held check', async () => {
  /** @type {[string, string, Partial<ReportOptions>][]} */
  const rows = [
    ['no status and no force push', DEFERRED_BODY, {}],
    ['an approval of 2 findings', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED))],
    ['an approval of another review', DEFERRED_BODY, atMergedHead(approvalEntry(`Owner approved 1 deferred finding at review ${'0'.repeat(64)}`))],
    ['an approval naming another pull request', DEFERRED_BODY, atMergedHead(approvalEntry(ONE_DEFERRED, { target_url: OTHER_PULL_URL }))],
    ['an earlier approval naming another pull request', DEFERRED_BODY, atEarlierHead(approvalEntry(ONE_DEFERRED, { target_url: OTHER_PULL_URL }))],
    ['an earlier approval naming no pull request', DEFERRED_BODY, atEarlierHead(approvalEntry(ONE_DEFERRED, { target_url: null }))],
    ['an earlier approval of testing gaps', DEFERRED_BODY, atEarlierHead(approvalEntry(gapsAt(DEFERRED_DIGEST)))],
    ['an earlier approval covering testing gaps', LINT_FAILED_BODY, atEarlierHead(approvalEntry(gapsAt(GAPS_DIGEST)))],
    ['an earlier failure recorded before the merge', DEFERRED_BODY, atEarlierHead(approvalEntry(ONE_DEFERRED, { state: 'failure' }), 'FAILURE')],
    ['replaced approvals that never covered this review', DEFERRED_BODY, atMergedHead(approvalEntry(TWO_DEFERRED, { created_at: '2026-11-14T11:30:00Z' }),
      approvalEntry(`Owner approved 1 deferred finding at review ${'0'.repeat(64)}`))],
    ['an earlier head that never held an approval', DEFERRED_BODY, { pushes: [forcePush(EARLIER_HEAD, null)] }],
    ['an earlier head two force pushes name', DEFERRED_BODY,
      { pushes: [forcePush(EARLIER_HEAD, null), forcePush(OLDER_HEAD, null), forcePush(EARLIER_HEAD, null)] }],
  ];
  // Checks no approval lifts, so no status is read: unsettled counts and a blank Failed: line.
  /** @type {[string, string, Partial<ReportOptions>][]} */
  const unliftable = [
    ['unsettled counts', DEFERRED_BODY.replace('raised=1', 'raised=2'), atMergedHead(approvalEntry(MALFORMED))],
    ['a blank Failed: line', DEFERRED_BODY.replaceAll('Failed: none', 'Failed:'), atMergedHead(approvalEntry(MALFORMED))],
  ];
  const observed = [];
  for (const [row, body, given] of [...rows, ...unliftable]) {
    const { document, calls } = await reporting({ nodes: associated(body), ...given });
    observed.push({ row, ...outcomeFields(document), ...(unliftable.some(([name]) => name === row)
      && { statusReads: calls.filter((args) => args.some((arg) => arg.includes('/status?') || arg.includes('/statuses?'))) }) });
  }
  const disagrees = { outcome: 'disagrees', level: 'when-needed', holds: ['check'] };
  assert.deepEqual(observed, [...rows.map(([row]) => ({ row, ...disagrees })), ...unliftable.map(([row]) => ({ row, ...disagrees, statusReads: [] }))]);
});

// new behaviour: the report cannot read the owner's settings approval a merge needed, so a merge that changed the
// settings file against its first parent is unread, never `nothing`. Each merge is a real `--no-ff` merge in a
// throwaway repository whose first parent waits only when needed, read through a git that answers the report's MERGE
// as that merge's sha; the second merges a change to another file.
test('a merge report reads as unread where the merge changed the settings file', async (t) => {
  const settings = '.agents/factory-settings.json';
  const reportOf = async (path, text) => {
    const cwd = mkdtempSync(join(tmpdir(), 'owner-queue-report-settings-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    realGit(cwd, 'init', '-q', '-b', 'main');
    mkdirSync(join(cwd, '.agents'));
    writeFileSync(join(cwd, settings), levelText('when-needed'));
    realGit(cwd, 'add', '.');
    realGit(cwd, 'commit', '-q', '-m', 'first parent');
    realGit(cwd, 'switch', '-q', '-c', 'job/801');
    writeFileSync(join(cwd, path), text);
    realGit(cwd, 'add', '.');
    realGit(cwd, 'commit', '-q', '-m', 'the merged change');
    realGit(cwd, 'switch', '-q', 'main');
    realGit(cwd, 'merge', '-q', '--no-ff', '-m', 'merge', 'job/801');
    realGit(cwd, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const merge = realGit(cwd, 'rev-parse', 'HEAD');
    const git = (args) => {
      const done = spawnSync('git', args.map((arg) => arg.replaceAll(MERGE, merge)), { cwd, encoding: 'utf8', env: gitEnvironment() });
      if (done.status !== 0) throw new Error(done.stderr);
      return done.stdout;
    };
    return outcomeFields((await reporting({ nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, git })).document);
  };

  const { outcome, cause } = await reportOf(settings, JSON.stringify({ version: 1, waitForOwner: 'when-needed', planApproval: true }));
  assert.deepEqual({ outcome, cause }, { outcome: 'unread', cause: 'this merge changed the settings file, whose owner approval this report does not read' });
  assert.deepEqual(await reportOf('notes.md', 'A note.\n'), { outcome: 'nothing', level: 'when-needed' }, 'a merge leaving the settings file alone');
});

// The workflow posts `Waiting for you:` at push, which can be before the draft pull request opens (OPENED is 09:00).
const waitingAt = (line, createdAt) => ({ body: line, createdAt });
const outcomeOf = async (comments) => outcomeFields((await reporting({ nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, comments })).document);

// new behaviour: a merge with Greptile off at its first parent can have unverifiable sign-off fallback.
test('ANTI-REGRESSION: merge report leaves unprovable sign-off fallback unread', async () => {
  const fallbackBody = (review) => pullBody({ decision: headingCard(), evidence: ['No visual change.', `Reviewed commit: ${H8}`] })
    .replace('Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0', review);
  const body = fallbackBody(SIGN_OFF_FALLBACK_REVIEW);
  const disabled = associated(fallbackBody(SIGN_OFF_DISABLED_REVIEW));
  const settings = (atMerge) => mergeGit({ parentText: greptileSettings(atMerge), fetchedText: greptileSettings(!atMerge) });
  const antigravity = associated(fallbackBody(SIGN_OFF_ANTIGRAVITY_REVIEW));
  const modelSet = (atMerge) => mergeGit({
    parentText: greptileSettings(false, atMerge ? CLAUDE_REVIEW_FALLBACK : undefined),
    fetchedText: greptileSettings(false, atMerge ? undefined : CLAUDE_REVIEW_FALLBACK),
  });
  const unread = {
    outcome: 'unread', lasting: true,
    cause: 'the saved sign-off fallback and the reviewed pull request head at delivery cannot be verified from this merge report',
  };
  const disagrees = { outcome: 'disagrees', level: 'when-needed', holds: ['check', 'sign-off'] };
  const waiting = 'Waiting for you: check';
  const reads = [
    `repo view ${BOARD_SLUG} --json id,nameWithOwner`, 'associated pull requests', 'card', 'label history',
  ];
  /** @type {[string, Partial<ReportOptions>, Record<string, unknown>, string[]][]} */
  const rows = [
    ['owner-skip review with Greptile enabled at the merge parent', { git: settings(true) }, unread, reads],
    ['owner-skip review with Greptile enabled only on current main', { git: settings(false) }, disagrees, reads],
    ['fallback with Greptile enabled only on current main', { nodes: disabled, git: settings(false) }, unread, reads],
    ['fallback with Greptile enabled at the merge parent', { nodes: disabled, git: settings(true) }, disagrees, reads],
    ['Antigravity fallback with its model set at the merge parent', { nodes: antigravity, git: modelSet(true) }, unread, reads],
    ['Antigravity fallback with its model set only on current main', { nodes: antigravity, git: modelSet(false) }, disagrees, reads],
    ['waiting record', { git: settings(true), comments: [CLAIM, waitingAt(waiting, '2026-11-14T10:00:00Z')] },
      { outcome: 'waited', waiting }, reads.slice(0, -1)],
    ['explicit failed check', {
      git: settings(true), nodes: associated(body.replaceAll('Failed: none', 'Failed: the lint step')),
    }, disagrees, reads],
  ];
  const observed = [];
  for (const [label, options, , expectedReads] of rows) {
    const { document, calls, fetched } = await reporting({ nodes: associated(body), ...options });
    observed.push({ label, ...outcomeFields(document) });
    assert.deepEqual(calls.map((args) => {
      if (args.some((arg) => arg.includes('associatedPullRequests'))) return 'associated pull requests';
      if (args.some((arg) => arg.includes('comments(first: 100)'))) return 'card';
      if (args.some((arg) => arg.includes('timelineItems'))) return 'label history';
      return args.join(' ');
    }), expectedReads, label);
    assert.equal(document.noScreen, true, label);
    assert.deepEqual(fetched, [], label);
  }
  assert.deepEqual(observed, rows.map(([label, , expected]) => ({ label, ...expected })));
});

// new behaviour: card #406: the queue judges a setting-approved stand-in by fetched main's autoReviewFallback, and the
// merge report by the setting at the merge's first parent, never by current main.
test('ANTI-REGRESSION: owner queue and merge report judge a setting-approved stand-in by the settings they read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-28T18:12:42.000Z') });
  const authorized = JSON.stringify({ ...JSON.parse(greptileSettings(false)), ...AUTO_REVIEW_FALLBACK });
  const unauthorized = greptileSettings(false);
  const queueItem = async (settingText) => {
    const model = actModel();
    model.settingText = settingText;
    model.files[join(reviewFolder(8, H8), 'body.md')] = writeUp('Card 8 reads once.',
      `No visual change.\n\nReviewed commit: ${H8}`, proofOf({ review: SETTING_APPROVED_REVIEW }));
    const item = shown((await collectModel(model)).document.items).find((each) => each.card === 8 && each.category === 'merge');
    return { reason: item?.reason, missing: item?.missing };
  };
  const body = pullBody({ decision: headingCard(), evidence: ['No visual change.', `Reviewed commit: ${H8}`] })
    .replace('Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0', SETTING_APPROVED_REVIEW);
  const report = async (parentText, fetchedText) => outcomeFields((await reporting({ nodes: associated(body), git: mergeGit({ parentText, fetchedText }) })).document);

  const rows = [
    ['queue item, fetched main authorized', await queueItem(authorized), { reason: undefined, missing: undefined }],
    ['queue item, autoReviewFallback absent', await queueItem(unauthorized), { reason: 'check', missing: undefined }],
    ['merge report, authorized at the merge parent only', await report(authorized, unauthorized), { outcome: 'nothing', level: 'when-needed' }],
    ['merge report, authorized on current main only', await report(unauthorized, authorized), { outcome: 'disagrees', level: 'when-needed', holds: ['check'] }],
  ];
  assert.deepEqual(rows.map(([label, observed]) => ({ label, observed })), rows.map(([label, , expected]) => ({ label, observed: expected })));
});

test('a waiting record posted after the newest claim and before the pull request opened is the merge\'s waiting record', async () => {
  const comments = [CLAIM, waitingAt('Waiting for you: check; beyond-card', '2026-11-14T08:49:00Z'), { body: 'Owner answer: Yes', createdAt: '2026-11-14T08:50:00Z' }];
  assert.deepEqual(await outcomeOf(comments), { outcome: 'waited', waiting: 'Waiting for you: check; beyond-card' });
});

test('a waiting record from an earlier job, before the newest claim, is not counted', async () => {
  // The earlier job posted it after its own claim and before the newest one.
  const comments = [{ body: 'Claim: machine-b, Codex, 2026-11-13T06:00Z', createdAt: '2026-11-13T06:00:00Z' },
    waitingAt('Waiting for you: check', '2026-11-13T07:00:00Z'), CLAIM];
  assert.deepEqual(await outcomeOf(comments), { outcome: 'nothing', level: 'when-needed' });
});

test('with no claim comment, a waiting record posted before the pull request opened is not counted', async () => {
  assert.deepEqual(await outcomeOf([waitingAt('Waiting for you: check', '2026-11-14T08:30:00Z')]), { outcome: 'nothing', level: 'when-needed' });
});

// A card can be claimed again after a merge, and that later claim opens no window for this merge.
test('a claim made after the merge does not hide that merge\'s waiting record', async () => {
  const comments = [CLAIM, waitingAt('Waiting for you: check; beyond-card', '2026-11-14T08:49:00Z'),
    { body: 'Claim: machine-b, Codex, 2026-11-14T13:00Z', createdAt: '2026-11-14T13:00:00Z' }];
  assert.deepEqual(await outcomeOf(comments), { outcome: 'waited', waiting: 'Waiting for you: check; beyond-card' });
});

test('a report it cannot read says why, and a screenshot it cannot fetch names its cause without its address', async () => {
  // Every message and report this test reads, none of which may hold a signed address.
  const printed = [];
  // No merged pull request has the merge commit: an earlier merge and an open pull request only.
  const direct = await reporting({ nodes: associated(ON_SCREEN_BODY).slice(0, 2) });
  assert.deepEqual(direct.document, { format: 1, sha: MERGE, direct: true });

  // A pull request read that fails is refused with gh's cause.
  const { exec } = reportExec({ fail: 'pull' });
  const noDownload = async () => {
    throw new Error('unexpected download');
  };
  await assert.rejects(report({ sha: MERGE, executor: exec, run: WHEN_NEEDED_AT_PARENT, fetch: noDownload }), (error) => {
    printed.push(/** @type {Error} */ (error).message);
    return /** @type {Error} */ (error).message.includes(PULL_FAILURE);
  });

  // A card read that fails and a write-up the judge refuses each leave the outcome unread.
  const noUndo = pullBody({ decision: unlabelledCard().replace(`${RISK_LINES[0]}\n`, ''), undo: false });
  const unread = [];
  for (const given of [
    { nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, fail: 'card' },
    { nodes: associated(noUndo) },
  ]) {
    const { document } = await reporting(given);
    printed.push(JSON.stringify(document));
    unread.push({ document });
  }
  const [cardFails, refused] = unread;
  assert.ok(String(cardFails.document.card?.unread).includes(CARD_FAILURE), JSON.stringify(cardFails.document.card));
  assert.deepEqual(Object.keys(outcomeFields(cardFails.document)).sort(), ['cause', 'outcome']);
  assert.equal(cardFails.document.outcome, 'unread');
  assert.ok(String(cardFails.document.cause).includes(CARD_FAILURE), cardFails.document.cause);
  assert.deepEqual(outcomeFields(refused.document), { outcome: 'unread', cause: `pull request #${PULL} has no Undo: line` });

  // Screenshot 1 downloads; 2 is on a host off the list, 3 is 9 MiB, 4 is a web page and 5's download fails naming its
  // address.
  const hostile = pullBody({ decision: headingCard(), evidence: [1, 2, 3, 4, 5].map(shotImage) });
  const offList = shotSrc(2, 'private-user-images.githubusercontent.com.example.net');
  const hostileHtml = [imgTag(shotAlt(1), shotSrc(1)), imgTag(shotAlt(2), offList), imgTag(shotAlt(3), shotSrc(3)),
    imgTag(shotAlt(4), shotSrc(4)), imgTag(shotAlt(5), shotSrc(5))].join('\n');
  const huge = Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)]);
  const { document, fetched } = await reporting({ nodes: associated(hostile, hostileHtml), shots: {
    [shotSrc(1)]: imageReply(PNG, 'image/png'),
    [offList]: imageReply(PNG, 'image/png'),
    [shotSrc(3)]: imageReply(huge, 'image/png'),
    [shotSrc(4)]: imageReply(Buffer.from('<!doctype html><title>Sign in</title>'), 'text/html; charset=utf-8'),
    [shotSrc(5)]: () => Promise.reject(new TypeError(`fetch failed: ${shotSrc(5)}`)),
  } });
  printed.push(JSON.stringify(document));
  assert.deepEqual(fetched.sort(), [shotSrc(1), shotSrc(3), shotSrc(4), shotSrc(5)].sort(), 'a host off the list is never fetched');
  assert.deepEqual(document.screenshots[0], { alt: shotAlt(1), type: 'png', data: PNG.toString('base64') });
  const failed = document.screenshots.slice(1);
  assert.deepEqual(failed.map((shot) => ({ alt: shot.alt, keys: Object.keys(shot).sort(), oneLine: /^[^\r\n]+$/.test(String(shot.unread)) })),
    [2, 3, 4, 5].map((k) => ({ alt: shotAlt(k), keys: ['alt', 'unread'], oneLine: true })));
  assert.equal(new Set(failed.map((shot) => shot.unread)).size, 4, `each failure names its own cause: ${JSON.stringify(failed)}`);

  for (const text of printed) {
    assert.ok(!text.includes('jwt'), `a signed address leaked: ${text}`);
    for (const src of [shotSrc(1), offList, shotSrc(3), shotSrc(4), shotSrc(5), REPEAT_SRC]) assert.ok(!text.includes(src), `an address leaked: ${text}`);
  }
});

test('the reader\'s report command takes one commit, prints its report and refuses any other shape', async (t) => {
  const wire = wireRepository(t);
  const title = 'A wire merge';
  const body = pullBody({ decision: labelledCard('no visual change') });
  wire.merged(pullsRead('R_wire', [pullNode({ body, closes: wire.number, closesTitle: title })]),
    cardRead('R_wire', wire.number, title, [CLAIM, { body: 'Waiting for you: check', createdAt: '2026-11-14T10:00:00Z' }]));

  const read = wire.reader('report', `--sha=${MERGE}`);
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(JSON.parse(read.stdout), {
    format: 1,
    sha: MERGE,
    pull: { number: PULL, title: PULL_TITLE, url: PULL_URL },
    card: { number: wire.number, title },
    changed: LABELLED_CHANGED,
    checks: CHECK_LINES,
    receipts: { unread: 'the saved write-up has no test receipts' },
    noScreen: true,
    outcome: 'waited',
    waiting: 'Waiting for you: check',
    screenshots: [],
  });
  const direct = wire.reader('report', `--sha=${MERGE_SHA256}`);
  assert.equal(direct.status, 0, direct.stderr);
  assert.deepEqual(JSON.parse(direct.stdout), { format: 1, sha: MERGE_SHA256, direct: true });
  assert.deepEqual(wire.writes(), []);

  // Any other shape is refused with the usage line and exit 2, before any read.
  const shapes = [
    ['report'],
    ['report', `--sha=${MERGE.slice(1)}`],
    ['report', `--sha=${MERGE}a`],
    ['report', `--sha=${MERGE.toUpperCase()}`],
    ['report', `--sha=${'g'.repeat(40)}`],
    ['report', `--sha=${MERGE}`, `--card=${MERGED_CARD}`],
    ['report', `--sha=${MERGE}`, 'extra'],
    ['report', MERGE],
  ];
  const entered = [];
  for (const args of shapes) {
    const logged = [];
    const errors = [];
    const code = await readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) });
    entered.push({ args, code, usage: errors.length === 1 && errors[0].startsWith('usage: node scripts/owner-queue.mjs '), logged });
  }
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, usage: true, logged: [] })));
});

test('the report reads what changed and its checks from each decision card shape', async () => {
  const noCard = { unread: `pull request #${PULL} has no decision card` };
  const noSummary = { unread: `pull request #${PULL}'s decision card opens with no summary` };
  // Each row: the Decision card (null for none), and what the report reads from it.
  /** @type {[string, string | null, { changed: unknown, checks: unknown }][]} */
  const rows = [
    ['labelled', labelledCard('no visual change'), { changed: LABELLED_CHANGED, checks: CHECK_LINES }],
    ['heading paragraphs', headingCard(), { changed: HEADING_CHANGED, checks: CHECK_LINES }],
    ['unlabelled', unlabelledCard(), { changed: UNLABELLED_CHANGED, checks: CHECK_LINES }],
    ['no decision card', null, { changed: noCard, checks: noCard }],
    ['opens with a later block', labelledCard('no visual change').replace(`${LABELLED_OPENING}\n\n`, ''), { changed: noSummary, checks: CHECK_LINES }],
    ['opens with an empty label', labelledCard('no visual change').replace(LABELLED_OPENING, '**What changes for you:**'), { changed: noSummary, checks: CHECK_LINES }],
    ['no Untested: line', unlabelledCard().replace('\nUntested: none', ''),
      { changed: UNLABELLED_CHANGED, checks: { unread: `pull request #${PULL}'s decision card has no Untested: line` } }],
  ];
  const observed = [];
  for (const [row, decision] of rows) {
    const { document } = await reporting({ nodes: associated(pullBody({ decision })) });
    observed.push({ row, changed: document.changed, checks: document.checks });
  }
  assert.deepEqual(observed, rows.map(([row, , read]) => ({ row, ...read })));
});

test('the report reads what changed whole where its opening words only begin like a block label', async () => {
  const standard = ['**Screenshot:** no visual change', '', '**What a yes accepts:** Nothing', '', '**Risk:**', ...RISK_LINES, '', '**Checks:**', ...CHECK_LINES];
  const card = (opening, after = standard) => [opening, '', ...after].join('\n');
  // Each row: the Decision card and the sentence the report reads as what changed.
  const rows = [
    ['opening words that begin Checks', card('Checksums now protect downloads.'), 'Checksums now protect downloads.'],
    ['opening words that begin Risk', card('Risky downloads are refused.'), 'Risky downloads are refused.'],
    ['opening words that begin What changes', card('What changes after restart is preserved.'), 'What changes after restart is preserved.'],
    ['labelled opening with words that begin Checks', card('**What changes for you:** Checksums now protect downloads.'), 'Checksums now protect downloads.'],
    ['bold Risk label ends the first block', card('Each merged line opens its report.', ['**Risk:**', ...RISK_LINES, '', ...CHECK_LINES]), 'Each merged line opens its report.'],
    ['bare Undo line ends the first block', card('Each merged line opens its report.', [...RISK_LINES, '', ...CHECK_LINES]), 'Each merged line opens its report.'],
    ['bare Passed line ends the first block', card('Each merged line opens its report.', CHECK_LINES), 'Each merged line opens its report.'],
  ];
  const observed = [];
  for (const [row, decision] of rows) {
    const { document } = await reporting({ nodes: associated(pullBody({ decision })) });
    observed.push({ row, changed: document.changed });
  }
  assert.deepEqual(observed, rows.map(([row, , changed]) => ({ row, changed })));
});

test('a summary holding an image is shown as plain text as written, and an ordinary link stays markdown', async () => {
  const link = '[preview](https://example.com/a)';
  const standard = ['**Screenshot:** no visual change', '', '**What a yes accepts:** Nothing', '', '**Risk:**', ...RISK_LINES, '', '**Checks:**', ...CHECK_LINES];
  // Each row: the opening of the Decision card, which anyone with write access can edit, and what the report reads from it.
  // Plain text loads nothing, so a plain row's text is the opening as written, the image and all.
  const plainRow = (row, opening) => [row, opening, { plain: opening }];
  const rows = [
    plainRow('a markdown image', `Each merged line opens its report ![x](https://attacker.example/p.png?u=1) in the sheet, with a ${link} beside it.`),
    plainRow('an HTML image', `Each merged line opens its report <img src="https://attacker.example/q.png" alt="y"> in the sheet, with a ${link} beside it.`),
    plainRow('a reference image', `Each merged line opens its report ![x][img] in the sheet, with a ${link} beside it.\n\n[img]: https://attacker.example/r.png`),
    plainRow('a collapsed reference image', `Each merged line opens its report ![x][] in the sheet, with a ${link} beside it.\n\n[x]: https://attacker.example/c.png`),
    plainRow('a shortcut reference image', `Each merged line opens its report ![x] in the sheet, with a ${link} beside it.\n\n[x]: https://attacker.example/s.png`),
    plainRow('an HTML image followed by a link', `Each merged line opens its report !<img src="https://example.com/removed.png">[x](https://attacker.example/loaded.png) in the sheet, with a ${link} beside it.`),
    plainRow('a markdown image followed by a link', `Each merged line opens its report !![y](https://example.com/removed.png)[x](https://attacker.example/nested.png) in the sheet, with a ${link} beside it.`),
    plainRow('an HTML image tag spelled image', `Each merged line opens its report <image src="https://attacker.example/i.png"> in the sheet, with a ${link} beside it.`),
    plainRow('an upper-case HTML image tag spelled image', `Each merged line opens its report <IMAGE SRC="https://attacker.example/u.png"> in the sheet, with a ${link} beside it.`),
    plainRow('an HTML image split around another', `Each merged line opens its report <im<img src="https://example.com/removed.png">g src="https://attacker.example/split.png"> in the sheet, with a ${link} beside it.`),
    ['an ordinary link and no image', `Each merged line opens its report in the sheet, with a ${link} beside it.`,
      `Each merged line opens its report in the sheet, with a ${link} beside it.`],
  ];
  const observed = [];
  for (const [row, opening] of rows) {
    const { document } = await reporting({ nodes: associated(pullBody({ decision: [opening, '', ...standard].join('\n') })) });
    observed.push({ row, changed: document.changed });
  }
  assert.deepEqual(observed, rows.map(([row, , changed]) => ({ row, changed })));
});

test('a summary the panel cannot render safely is carried as plain text as written, and an autolink or a less-than sign stays markdown', async () => {
  const noSummary = { unread: `pull request #${PULL}'s decision card opens with no summary` };
  const autolink = 'Each merged line opens its report, as <https://example.com/guide> shows.';
  const lessThan = 'Each merged line opens its report in under 2 s when 3 < 4.';
  const standard = ['**Screenshot:** no visual change', '', '**What a yes accepts:** Nothing', '', '**Risk:**', ...RISK_LINES, '', '**Checks:**', ...CHECK_LINES];
  // Each row: the opening of the Decision card, which anyone with write access can edit, and what the report reads from it.
  // A plain row's text is the opening as written, an image and all, because plain text loads nothing.
  const plainRow = (row, opening, written = opening) => [row, opening, { plain: written }];
  const rows = [
    plainRow('a command with a placeholder in a code span', 'Run `node scripts/board-move.mjs --top <card> <status>` now.'),
    plainRow('an HTML image split by a blank line in a processing instruction', '<?a><img\n\nsrc="https://attacker.example/pi.png"> ?>'),
    plainRow('an HTML image split by a blank line in a pre block', '<pre><img\n\nsrc="https://attacker.example/pre.png"></pre>'),
    plainRow('an HTML image split by a blank line in a CDATA section', '<![CDATA[><img\n\nsrc="https://attacker.example/cd2.png"> ]]>'),
    plainRow('an escaped image tag in a pre block', '<pre>&lt;img src="https://attacker.example/ent.png"&gt;</pre>'),
    plainRow('a numerically escaped image tag in a pre block', '<pre>&#60;img src=https://attacker.example/num.png></pre>'),
    plainRow('a line break tag', 'Each merged line opens its report.<br>It names its card.'),
    plainRow('markdown images nested five deep', 'Each merged line opens its report !!!!![a](https://example.com/1.png)[b](https://example.com/2.png)[c](https://example.com/3.png)[d](https://example.com/4.png)[e](https://attacker.example/deep.png) in the sheet.'),
    plainRow('a tag between two backticks that no code span holds', '[a](b`c) <i> `d` e'),
    plainRow('a tag after an escaped backtick', '\\`<b>`'),
    plainRow('code spans over three lines with a tag between them', '``see `a``,\n`<div>`,\n``b` end``'),
    plainRow('a label over a code span holding a placeholder', '**What changes:** Run `x <card>`.', 'Run `x <card>`.'),
    ['an autolink', autolink, autolink],
    ['a less-than sign in prose', lessThan, lessThan],
    plainRow('only an HTML image', '<img src="https://attacker.example/a.png">'),
    plainRow('a sentence naming img tags', 'Strips `<img>` tags from the summary.'),
    plainRow('a sentence naming markdown images', 'Drops `![alt](url)` images.'),
    plainRow('only a markdown image in a code span', '`![alt](url)`'),
    ['an opening image, read as the screenshot block', '![a]', noSummary],
    plainRow('only a file name in angle brackets', '<image.png>'),
    plainRow('a shortcut image in a sentence', 'Shows ![the screenshot] inline.'),
    plainRow('an image label across a line break', 'Shows ![the\nscreenshot](u) inline.'),
    ['only a label', '**What changes:**', noSummary],
  ];
  const observed = [];
  for (const [row, opening] of rows) {
    const { document } = await reporting({ nodes: associated(pullBody({ decision: [opening, '', ...standard].join('\n') })) });
    observed.push({ row, changed: document.changed });
  }
  assert.deepEqual(observed, rows.map(([row, , changed]) => ({ row, changed })));
});

// The reader's screenshot and pull request safeguards. A redirect, a stream and a failure are made by the fake fetch; the
// altered gh replies are those `reporting` edits through its `alter`.
const redirectTo = (address) => () => new Response(null, { status: 302, headers: { location: address } });
const uploadAddress = (k, hop) => `https://objects.githubusercontent.com/github-production-user-asset/${k}/${hop}?X-Amz-Signature=FAKE.redirect.${k}.${hop}`;
// The downloads of screenshot k: its address redirects `hops` times through upload addresses, the last answering `last`.
const redirected = (k, hops, last) => ({
  ...Object.fromEntries(Array.from({ length: hops }, (_, hop) => [hop === 0 ? shotSrc(k) : uploadAddress(k, hop), redirectTo(uploadAddress(k, hop + 1))])),
  [uploadAddress(k, hops)]: last,
});
// A PNG download of `megabytes` MiB streamed with no declared length, made afresh for each fetch.
const unsizedReply = (megabytes) => () => {
  let left = megabytes;
  return new Response(new ReadableStream({ pull(controller) {
    if (left-- > 0) controller.enqueue(new Uint8Array(1024 * 1024));
    else controller.close();
  } }), { status: 200, headers: { 'content-type': 'image/png' } });
};
const failedReply = (status, type) => () => new Response('not an image', { status, headers: { 'content-type': type } });
const screenshotBody = (count) => ({
  body: pullBody({ decision: headingCard(), evidence: Array.from({ length: count }, (_, at) => shotImage(at + 1)) }),
  html: Array.from({ length: count }, (_, at) => imgTag(shotAlt(at + 1), shotSrc(at + 1))).join('\n'),
});
// Asserts that no text holds a signed address: a signed query, or any of `addresses`.
function assertNoAddress(printed, addresses) {
  for (const text of printed) {
    assert.ok(!/jwt|X-Amz-Signature|FAKE/.test(text), `a signed address leaked: ${text}`);
    for (const address of addresses) assert.ok(!text.includes(address), `an address leaked: ${text}`);
  }
}

test('a screenshot download follows at most three redirects and re-checks the https upload hosts on each hop', async () => {
  const evil = 'https://evil.example.net/steal?token=FAKE.redirect.evil';
  const plain = 'http://objects.githubusercontent.com/github-production-user-asset/4/2?X-Amz-Signature=FAKE.redirect.http';
  const { body, html } = screenshotBody(4);
  // Screenshot 1 redirects three times and downloads; 2 redirects four times; 3 redirects once on the list, then off it;
  // 4 redirects once, then to a plain-http address on the upload host.
  const shots = {
    ...redirected(1, 3, imageReply(PNG, 'image/png')),
    ...redirected(2, 4, imageReply(PNG, 'image/png')),
    ...redirected(3, 1, redirectTo(evil)),
    ...redirected(4, 1, redirectTo(plain)),
  };
  const { document, fetched } = await reporting({ nodes: associated(body, html), shots });

  assert.deepEqual(document.screenshots, [
    { alt: shotAlt(1), type: 'png', data: PNG.toString('base64') },
    { alt: shotAlt(2), unread: 'its download redirects more than 3 times' },
    { alt: shotAlt(3), unread: 'its download redirects off GitHub\'s upload hosts' },
    { alt: shotAlt(4), unread: 'its download redirects off GitHub\'s upload hosts' },
  ]);
  const chain = (k, length) => [shotSrc(k), ...Array.from({ length: length - 1 }, (_, at) => uploadAddress(k, at + 1))];
  assert.deepEqual(fetched.sort(), [...chain(1, 4), ...chain(2, 4), ...chain(3, 2), ...chain(4, 2)].sort(), 'a fourth redirect and a host off the list are never fetched');
  assertNoAddress([JSON.stringify(document)], [evil, plain, ...[1, 2, 3, 4].flatMap((k) => [shotSrc(k), ...[1, 2, 3, 4].map((hop) => uploadAddress(k, hop))])]);
});

test('a screenshot that times out, answers an error, or streams or declares past 8 MiB names its cause without its address', async () => {
  const { body, html } = screenshotBody(6);
  const timeout = () => Promise.reject(new DOMException(`The operation timed out fetching ${shotSrc(1)}`, 'TimeoutError'));
  // Screenshot 6 declares 9 MiB with a small body, so only its declared length is over the cap.
  const { document } = await reporting({ nodes: associated(body, html), shots: {
    [shotSrc(1)]: timeout,
    [shotSrc(2)]: failedReply(403, 'application/xml'),
    [shotSrc(3)]: failedReply(500, 'image/png'),
    [shotSrc(4)]: unsizedReply(9),
    [shotSrc(5)]: unsizedReply(8),
    [shotSrc(6)]: () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(9 * 1024 * 1024) } }),
  } });

  assert.deepEqual(document.screenshots.map(({ alt, unread, type }) => ({ alt, unread, type })), [
    { alt: shotAlt(1), unread: 'its download took over 15 s', type: undefined },
    { alt: shotAlt(2), unread: 'its download answered HTTP 403', type: undefined },
    { alt: shotAlt(3), unread: 'its download answered HTTP 500', type: undefined },
    { alt: shotAlt(4), unread: 'its download is larger than 8 MiB', type: undefined },
    { alt: shotAlt(5), unread: undefined, type: 'png' },
    { alt: shotAlt(6), unread: 'its download is larger than 8 MiB', type: undefined },
  ]);
  assertNoAddress([JSON.stringify(document)], [1, 2, 3, 4, 5, 6].map((k) => shotSrc(k)));
});

test('a report names why it cannot read its card, or refuses a pull request another repository answered', async () => {
  /** @type {(change: Alter[1]) => Alter} */
  const alter = (change) => ['associatedPullRequests', change];
  /** @type {(numbers: number[]) => Alter} */
  const closing = (numbers) => alter((repository) => {
    repository.object.associatedPullRequests.nodes.at(-1).closingIssuesReferences.nodes = numbers.map((number) => ({ number }));
  });
  /** @type {(change: (issue: Record<string, any>) => void) => Alter} any because `labels` must be required for `issue.labels.pageInfo` (TS18048 if optional) yet optional for `delete issue.labels` (TS2790 if required) */
  const labelsOf = (change) => ['comments(first: 100)', (repository) => change(repository.issue)];
  const nodes = associated(ON_SCREEN_BODY, ON_SCREEN_HTML);
  const cardReads = (calls) => calls.some((args) => args.some((arg) => arg.includes('comments(first: 100)')));
  const printed = [];
  // Each row: what the gh replies change, the card the report names, and its outcome fields.
  /** @type {[string, Alter, { unread: string } | { number: number, title: string }, Record<string, unknown>, boolean][]} */
  const rows = [
    ['closes no card', closing([]), { unread: `pull request #${PULL} closes no card` },
      { outcome: 'unread', cause: `pull request #${PULL} closes no card`, lasting: true }, false],
    ['closes two cards', closing([MERGED_CARD, MERGED_CARD + 1]), { unread: `pull request #${PULL} closes more than one card` },
      { outcome: 'unread', cause: `pull request #${PULL} closes more than one card`, lasting: true }, false],
    ['more labels than one read holds', labelsOf((issue) => { issue.labels.pageInfo.hasNextPage = true; }),
      { number: MERGED_CARD, title: MERGED_CARD_TITLE }, { outcome: 'unread', cause: `card ${MERGED_CARD}'s labels cannot all be read` }, true],
    ['no label list', labelsOf((issue) => { issue.labels.nodes = null; }),
      { number: MERGED_CARD, title: MERGED_CARD_TITLE }, { outcome: 'unread', cause: `card ${MERGED_CARD}'s labels cannot all be read` }, true],
    ['no labels at all', labelsOf((issue) => { delete issue.labels; }),
      { number: MERGED_CARD, title: MERGED_CARD_TITLE }, { outcome: 'unread', cause: `card ${MERGED_CARD}'s labels cannot all be read` }, true],
  ];
  const observed = [];
  for (const [row, alterReply] of rows) {
    const { document, calls } = await reporting({ nodes, shots: ON_SCREEN_SHOTS, alter: alterReply });
    printed.push(JSON.stringify(document));
    observed.push({ row, card: document.card, ...outcomeFields(document), cardRead: cardReads(calls) });
  }
  assert.deepEqual(observed, rows.map(([row, , card, fields, cardRead]) => ({ row, card, ...fields, cardRead })));

  // A reply for another repository's id is refused, however well formed its pull request is.
  await assert.rejects(reporting({ nodes, shots: ON_SCREEN_SHOTS, alter: alter((repository) => { repository.id = 'R_other'; }) }), (error) => {
    printed.push(/** @type {Error} */ (error).message);
    return /** @type {Error} */ (error).message === `the pull requests of commit ${MERGE} in ${BOARD_SLUG} could not be read`;
  });
  assertNoAddress(printed, [shotSrc(1), shotSrc(2), REPEAT_SRC]);
});

// The deliver step judged the merge by the card's labels at MERGED_AT (12:00), so the report reads them there: today's
// labels with each label event after the merge undone, newest first. An event at or before the merge stands.
const BEFORE_MERGE = '2026-11-14T11:00:00Z';
const AFTER_MERGE = '2026-11-14T13:00:00Z';
const LATER_AFTER_MERGE = '2026-11-14T14:00:00Z';
const labelEvent = (typename, createdAt) => ({ __typename: typename, createdAt, label: { name: 'show-me-first' } });
const added = (createdAt) => labelEvent('LabeledEvent', createdAt);
const removed = (createdAt) => labelEvent('UnlabeledEvent', createdAt);
/** @type {(change: Alter[1]) => Alter} */
const timeline = (change) => ['timelineItems', change];
const earlierPages = timeline((repository) => { repository.issue.timelineItems.pageInfo.hasPreviousPage = true; });
const MARKED_AT_MERGE = { outcome: 'disagrees', level: 'when-needed', holds: ['show-me-first'] };
const UNMARKED_AT_MERGE = { outcome: 'nothing', level: 'when-needed' };
// Each row's name and outcome fields, the row's `given` changing the merge of the first report test.
/** @param {[string, Partial<ReportOptions>, Record<string, unknown>][]} rows */
const labelOutcomes = async (rows) => {
  const observed = [];
  for (const [row, given] of rows) {
    const { document } = await reporting({ nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, ...given });
    observed.push({ row, ...outcomeFields(document) });
  }
  return observed;
};

test('a show-me-first label added after the merge does not make a merge that needed nothing disagree', async () => {
  /** @type {[string, Partial<ReportOptions>, Record<string, unknown>][]} */
  const rows = [['added after the merge', { labels: ['show-me-first'], events: [added(AFTER_MERGE)] }, UNMARKED_AT_MERGE]];
  assert.deepEqual(await labelOutcomes(rows), rows.map(([row, , fields]) => ({ row, ...fields })));
});

test('a show-me-first label removed after the merge disagrees as a card still marked does', async () => {
  /** @type {[string, Partial<ReportOptions>, Record<string, unknown>][]} */
  const rows = [
    ['still marked', { labels: ['show-me-first'] }, MARKED_AT_MERGE],
    ['removed after the merge', { labels: [], events: [added(BEFORE_MERGE), removed(AFTER_MERGE)] }, MARKED_AT_MERGE],
    ['removed and added again after the merge',
      { labels: ['show-me-first'], events: [added(BEFORE_MERGE), removed(AFTER_MERGE), added(LATER_AFTER_MERGE)] }, MARKED_AT_MERGE],
  ];
  assert.deepEqual(await labelOutcomes(rows), rows.map(([row, , fields]) => ({ row, ...fields })));
});

test('a label event at or before the merge counts as it stands', async () => {
  /** @type {[string, Partial<ReportOptions>, Record<string, unknown>][]} */
  const rows = [
    ['added before the merge', { labels: ['show-me-first'], events: [added(BEFORE_MERGE)] }, MARKED_AT_MERGE],
    ['added at the merge', { labels: ['show-me-first'], events: [added(MERGED_AT)] }, MARKED_AT_MERGE],
    ['removed at the merge', { labels: [], events: [added(BEFORE_MERGE), removed(MERGED_AT)] }, UNMARKED_AT_MERGE],
    ['earlier pages, with this page reaching back past the merge',
      { labels: ['show-me-first'], events: [added(BEFORE_MERGE)], alter: earlierPages }, MARKED_AT_MERGE],
  ];
  assert.deepEqual(await labelOutcomes(rows), rows.map(([row, , fields]) => ({ row, ...fields })));
});

test('a label history since the merge that cannot all be read leaves the outcome unread, guessing no label', async () => {
  const unread = { outcome: 'unread', cause: `card ${MERGED_CARD}'s label history since the merge cannot all be read` };
  /** @type {(change: (event: Record<string, unknown>) => void) => Alter} */
  const lastEvent = (change) => timeline((repository) => change(repository.issue.timelineItems.nodes.at(-1)));
  const rows = [
    ['another repository\'s id', { alter: timeline((repository) => { repository.id = 'R_other'; }) }],
    ['no event list', { alter: timeline((repository) => { repository.issue.timelineItems.nodes = null; }) }],
    ['an event of another type', { alter: lastEvent((event) => { event.__typename = 'AssignedEvent'; }) }],
    ['an event with no time', { alter: lastEvent((event) => { delete event.createdAt; }) }],
    ['an event with no label name', { alter: lastEvent((event) => { event.label = null; }) }],
    ['earlier pages, with every event on this page after the merge', { alter: earlierPages }],
    ['page information that is not a yes or no',
      { alter: timeline((repository) => { repository.issue.timelineItems.pageInfo.hasPreviousPage = null; }) }],
    ['a reply that is not JSON', { fail: 'history' }],
  ].map(([row, extra]) => /** @type {[string, Partial<ReportOptions>, Record<string, unknown>]} */ ([row, { labels: ['show-me-first'], events: [added(AFTER_MERGE)], ...(/** @type {Partial<ReportOptions>} */ (extra)) }, unread]));
  assert.deepEqual(await labelOutcomes(rows), rows.map(([row, , fields]) => ({ row, ...fields })));
});

test('only a merge no waiting record answers reads the card\'s label history, once', async () => {
  const historyReads = (calls) => calls.filter((args) => args.some((arg) => arg.startsWith('query=') && arg.includes('timelineItems')))
    .map((args) => args.map((arg) => (arg.startsWith('query=') ? 'query=<label history>' : arg)));
  const given = { nodes: associated(ON_SCREEN_BODY, ON_SCREEN_HTML), shots: ON_SCREEN_SHOTS, labels: ['show-me-first'], events: [added(AFTER_MERGE)] };
  const waited = await reporting({ ...given, comments: [CLAIM, waitingAt('Waiting for you: check', '2026-11-14T10:00:00Z')] });
  const judged = await reporting(given);
  assert.deepEqual({ outcome: waited.document.outcome, reads: historyReads(waited.calls) }, { outcome: 'waited', reads: [] });
  assert.deepEqual(historyReads(judged.calls),
    [['api', 'graphql', '-f', 'query=<label history>', '-f', `owner=${BOARD_OWNER}`, '-f', `name=${BOARD_REPOSITORY}`, '-F', `number=${MERGED_CARD}`]]);
});

// Existing card models supply editor-aware GitHub reads for in-process notification attribution. Card 7 alone, a merge
// whose saved proof holds it for the owner's review.
const heldReview = () => {
  const model = actModel();
  model.cards = { 7: model.cards[7] };
  model.files[join(reviewFolder(7, H7), 'body.md')] = writeUp('A private review decision.', 'Before and after.', proofOf({ failed: 'one required check' }));
  return model;
};
const reviewAnswer = (head = H7, names = ['body.md', 'screenshot-1.png']) => `Owner answer: job/7 at ${head} ${ids(7, head, names)}: yes`;
/**
 * @param {Model} model
 * @param {{ login?: string | null, change?: (reply: { data?: { viewer?: { login: unknown } } }, args: string[]) => void, fail?: (args: string[]) => boolean }} [options]
 */
const readNotifications = (model, { login = 'owner', change, fail } = {}) => {
  const { exec } = actExec(model);
  const executor = (args) => {
    if (fail?.(args)) throw new Error('PRIVATE_SOURCE_ERROR_583');
    const reply = exec(args);
    if (!change) return reply;
    const parsed = JSON.parse(reply);
    change(parsed, args);
    return JSON.stringify(parsed);
  };
  return collect({ ...modelReaders(model), login, hostname: HOST, executor });
};

// new behaviour: a merge answer goes to the coordinator chat, so no card comment stops a held merge waiting on the phone.
test('phone notifications count a waiting merge as unanswered whatever its card comments record', async () => {
  /** @type {[string, string | null, string?][]} */
  const rows = [
    ['no answer', null],
    ['an answer for the shown head and identity', reviewAnswer()],
    ['an answer for another head', reviewAnswer(H8)],
    ['an answer with another identity', reviewAnswer(H7, ['body.md'])],
    ['an answer by another account', reviewAnswer(), 'someone'],
    ['an answer quoted after other text', `Quoted: ${reviewAnswer()}`],
  ];
  const observed = await Promise.all(rows.map(async ([row, body, login = 'owner']) => {
    const model = heldReview();
    if (body !== null) model.cards[7].comments.push(comment(7, 3100, body, login));
    return { row, notifications: (await readNotifications(model)).notifications };
  }));
  assert.deepEqual(observed, rows.map(([row]) => ({ row, notifications: { login: 'owner', waits: [{ card: 7, kind: 'review' }], unavailable: null } })));
});

test('phone notifications classify only unanswered owner waits', async (t) => {
  /** @param {number} [number] */
  const question = (number = 23) => {
    const model = actModel();
    model.cards = { [number]: model.cards[number] };
    return model;
  };
  /**
   * @param {unknown[]} waits
   * @param {string | null} [unavailable]
   * @param {string | null} [login]
   */
  const expected = (waits, unavailable = null, login = 'owner') => ({ login, waits, unavailable });
  const q = (card = 23) => [{ card, kind: 'question' }];
  const r = [{ card: 7, kind: 'review' }];
  const cardQuery = (args) => args.some((arg) => arg.startsWith('query=') && arg.includes('comments(first: 100)'));
  for (const [name, number] of /** @type {[string, number][]} */ ([['question after a return', 21], ['local job question', 23]])) {
    await t.test(name, async () => {
      const document = await readNotifications(question(number));
      assert.deepEqual(document.notifications, expected(q(number)));
      assert.equal(document.items.find((item) => item.card === number).category, 'question');
      assert.equal(document.items.find((item) => item.card === number).answerable, undefined,
        'notification attribution keeps the question in chat');
    });
  }
  await t.test('held review', async () => {
    const document = await readNotifications(heldReview());
    assert.deepEqual(document.notifications, expected(r));
    assert.equal(document.items.find((item) => item.card === 7).category, 'merge');
    assert.ok(document.items.find((item) => item.card === 7).reason.trim(), 'the saved proof actually holds for owner review');
  });
  /** @type {[string, () => Model, unknown[], string?][]} */
  const cases = [
    ['clear merge does not wait', () => { const model = heldReview(); model.files[join(reviewFolder(7, H7), 'body.md')] = writeUp('Clear.', 'Before and after.'); return model; }, []],
    ['incomplete merge does not wait', () => { const model = heldReview(); delete model.files[join(reviewFolder(7, H7), 'body.md')]; return model; }, []],
    ['Returned hold is resolved', () => { const model = question(); model.cards[23].comments[1].body = 'Returned: Use blue. Job: job/23 on machine-a.'; return model; }, []],
    ['hold before current claim is excluded', () => { const model = question(); model.cards[23].comments.reverse(); return model; }, []],
    ['two own unresolved holds are unavailable', () => { const model = question(); model.cards[23].comments.push(comment(23, 3233, 'Needs owner: Which colour? Job: job/23 on machine-a.')); return model; }, [], 'ownership-unavailable'],
    ['unscoped hold is excluded', () => { const model = question(); model.cards[23].comments[1].body = 'Needs owner: Which size?'; return model; }, []],
    ['foreign-machine hold is excluded', () => { const model = question(); model.cards[23].comments[1].body = 'Needs owner: Which size? Job: job/23 on machine-b.'; return model; }, []],
    ['foreign-card hold is excluded', () => { const model = question(); model.cards[23].comments[1].body = 'Needs owner: Which size? Job: job/24 on machine-a.'; return model; }, []],
    ['foreign-authored hold is excluded', () => { const model = question(); model.cards[23].comments[1].author.login = 'someone'; return model; }, []],
    ['foreign-account claim is excluded', () => { const model = question(); model.cards[23].comments[0].author.login = 'someone'; return model; }, []],
    ['foreign-machine latest claim is excluded', () => { const model = question(); model.cards[23].comments.push(comment(23, 3234, 'Claim: machine-b, Codex, 2026-11-08T20:00Z')); return model; }, []],
    ['missing claim is unavailable', () => { const model = question(); model.cards[23].comments.shift(); return model; }, [], 'ownership-unavailable'],
    ['malformed latest claim is unavailable', () => { const model = question(); model.cards[23].comments.push(comment(23, 3234, 'Claim:')); return model; }, [], 'ownership-unavailable'],
    ['foreign editor of own claim is unavailable', () => { const model = question(); model.cards[23].comments[0].editor = { login: 'someone' }; return model; }, [], 'ownership-unavailable'],
    ['unknown editor of own hold is unavailable', () => { const model = question(); Object.assign(model.cards[23].comments[1], { lastEditedAt: '2026-11-08T20:00:00Z', editor: null }); return model; }, [], 'ownership-unavailable'],
    ['foreign editor of own hold is unavailable', () => { const model = question(); model.cards[23].comments[1].editor = { login: 'someone' }; return model; }, [], 'ownership-unavailable'],
    ['foreign editor of own answer is unavailable', () => { const model = heldReview(); model.cards[7].comments.push({ ...comment(7, 3100, reviewAnswer()), editor: { login: 'someone' } }); return model; }, [], 'ownership-unavailable'],
    ['work without an owner wait is excluded', () => { const model = actModel(); model.cards = { 41: model.cards[41] }; return model; }, []],
    ['suggestions are excluded', () => { const model = actModel(); model.cards = { 54: model.cards[54] }; return model; }, []],
    ['a weekly retro is excluded', () => { const model = retroModel(); model.cards = { [RETRO]: model.cards[RETRO] }; return model; }, []],
    ['closed work is excluded', () => { const model = question(); model.cards[23].closed = true; model.cards[99] = { title: 'Plain card', status: 'Ready', body: '', comments: [] }; return model; }, []],
  ];
  for (const [name, make, waits, unavailable = null] of cases) {
    await t.test(name, async () => {
      const document = await readNotifications(make());
      assert.deepEqual(document.notifications, expected(waits, unavailable));
      assert.equal(JSON.stringify(document.notifications).includes('PRIVATE'), false, 'metadata contains only its fixed safe schema');
    });
  }
  /** @type {[string, NonNullable<Parameters<typeof readNotifications>[1]>, string, (string | null)?][]} */
  const unavailable = [
    ['missing input login', { login: null }, 'login-unavailable', null],
    ['malformed input login', { login: 'bad login' }, 'login-unavailable', 'bad login'],
    ['viewer differs from input', { login: 'someone' }, 'ownership-unavailable', 'someone'],
    ['viewer absent', { change: (reply) => { if (reply.data?.viewer) delete reply.data.viewer; } }, 'login-unavailable'],
    ['viewer malformed', { change: (reply) => { if (reply.data?.viewer) reply.data.viewer.login = 7; } }, 'login-unavailable'],
    ['attribution unreadable', { fail: cardQuery }, 'source-unavailable'],
    ['board unreadable', { fail: (args) => args.some((arg) => arg.includes('projectV2(')) }, 'source-unavailable'],
    ['details unreadable', { fail: (args) => args.some((arg) => arg.includes('CardDetails')) }, 'source-unavailable'],
    ['login has priority over source', { login: null, fail: () => true }, 'login-unavailable', null],
    ['source has priority over ownership', { login: 'someone', fail: (args) => args.some((arg) => arg.includes('CardDetails')) }, 'source-unavailable', 'someone'],
  ];
  for (const [name, options, code, login = 'owner'] of unavailable) {
    await t.test(name, async () => {
      const document = await readNotifications(question(), options);
      assert.deepEqual(document.notifications, expected([], code, login));
      assert.equal(JSON.stringify(document.notifications).includes('PRIVATE_SOURCE_ERROR_583'), false);
    });
  }
});

// The enrolled project a Home's owner queue answers for, each value distinct from the Home's own configured board
// (BOARD_OWNER's project BOARD_PROJECT_NUMBER and repository BOARD_REPOSITORY), so a read from the wrong source shows.
const ENROLLED_OWNER = 'enrolled-owner';
const ENROLLED_PROJECT = 7;
const ENROLLED_REPOSITORY = `${ENROLLED_OWNER}/enrolled`;
const ENROLLED_TITLE = 'Enrolled card 27 read from its own board';
const HOME_BOARD_TITLE = 'Home board card 27 the enrolled queue never shows';

// The fake `gh` of a Home's owner queue: it records each call's arguments, a body file's path written `<file>` and its
// text recorded beside them, answers card 27's open pull request read in the deferral's repository, the GraphQL read of
// the branch's open pull requests, the status read and write of
// its head, the account read, each board owner's type, each repository view, and the board
// walk, issue walk, card details, merge pull requests, card read, edit history, Status field and item lookup of each
// board or repository the replies file holds by its identity, answers every issue, item, REST and position write, and
// refuses any other call.
const HOME_GH = String.raw`
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const bodyFile = args.indexOf('--body-file') + 1;
appendFileSync(process.env.HOME_QUEUE_CALLS, JSON.stringify(args.map((arg, at) => (bodyFile > 0 && at === bodyFile ? '<file>' : arg))) + '\n');
if (bodyFile > 0) appendFileSync(process.env.HOME_QUEUE_CALLS + '-bodies', JSON.stringify(readFileSync(args[bodyFile], 'utf8')) + '\n');
const replies = JSON.parse(readFileSync(process.env.HOME_QUEUE_REPLIES, 'utf8'));
const call = args.join(' ');
const query = args.find((arg) => arg.startsWith('query=')) || '';
const field = (name) => (args.find((arg) => arg.startsWith(name + '=')) || '').slice(name.length + 1);
const board = /\b(user|organization)\(login:"([^"]+)"\) \{ login projectV2\(number:(\d+)\)/.exec(query);
const statusField = /\b(user|organization)\(login:"([^"]+)"\) \{ projectV2\(number:(\d+)\) \{ id field\(name:"Status"\)/.exec(query);
const repository = /repository\(owner:"([^"]+)",? name:"([^"]+)"\)/.exec(query);
const issue = /issue\(number:(\d+)\)/.exec(query);
const deferral = replies.deferral;
let reply;
if (/\bpullRequests\(/.test(query) && query.includes('$endCursor')) reply = '${NO_PULLS}';
else if (deferral && args[0] === 'api' && args[1] === 'graphql' && /\bpullRequests\(/.test(query) && query.includes('totalCount')
  && field('owner') + '/' + field('name') === deferral.repository && field('branch') === 'job/27') {
  reply = { data: { repository: { id: deferral.repositoryId, pullRequests: { totalCount: deferral.pulls.length, nodes: deferral.pulls } } } };
} else if (deferral && args.length === 2 && args[0] === 'api' && args[1] === 'repos/' + deferral.repository + '/commits/' + deferral.head + '/status?per_page=100') reply = deferral.status;
else if (deferral && args[0] === 'api' && args[1] === 'repos/' + deferral.repository + '/statuses/' + deferral.head) reply = {};
else if (/^(?:issue (?:comment|close|edit|reopen)|project item-edit|api -X) /.test(call)) reply = '';
else if (query.includes('updateProjectV2ItemPosition')) reply = { data: { updateProjectV2ItemPosition: { clientMutationId: null } } };
else if (statusField) reply = replies.fields[statusField[1] + ':' + statusField[2] + '#' + statusField[3]];
else if (repository && issue && query.includes('projectItems(first:20)')) reply = replies.items[repository[1] + '/' + repository[2] + '#' + issue[1]];
else if (query.includes('userContentEdits')) reply = replies.edits[field('owner') + '/' + field('name') + '#' + field('number')];
else if (call === 'api user --jq .login') reply = 'owner\n';
else if (/^api users\/[^ ]+ --jq \.type$/.test(call)) reply = replies.types[args[1].slice('users/'.length)];
else if (call === 'repo view ' + args[2] + ' --json id,nameWithOwner') reply = replies.repositories[args[2]];
else if (board && /\bitems\(first:/.test(query)) reply = replies.boards[board[1] + ':' + board[2] + '#' + board[3]];
else if (repository && /\bissues\(/.test(query)) reply = replies.issues[repository[1] + '/' + repository[2]];
else if (repository && query.includes('CardDetails')) reply = replies.details[repository[1] + '/' + repository[2]];
else if (query.includes('associatedPullRequests')) reply = replies.pulls[field('owner') + '/' + field('name')];
else if (query.includes('comments(first: 100')) reply = replies.cards[field('owner') + '/' + field('name') + '#' + field('number')];
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + call);
  process.exitCode = 1;
} else process.stdout.write(typeof reply === 'string' ? reply : JSON.stringify(reply));
`;

// The enrolled board's page: leanBoardPage's project, answered by the organization ENROLLED_OWNER as project ENROLLED_PROJECT.
const enrolledPage = (nodes) => {
  const project = leanBoardPage(nodes).data[BOARD_OWNER_TYPE];
  return { data: { organization: { ...project, login: ENROLLED_OWNER, projectV2: { ...project.projectV2, number: ENROLLED_PROJECT } } } };
};

// The enrolled board's cards beside card 27, each with its title, column and body: 28 and 29 ranked first and second in
// Ready, 30 a suggestion in Backlog, 31 a merge in Awaiting push with no job worktree, and ENROLLED_RETRO a weekly
// retro whose proposal 1 is unpicked. Card 32 is off the board's page: an accepted suggestion an Undo of Keep reads.
const ENROLLED_RETRO = 60;
const ENROLLED_CARDS = [
  [28, 'Enrolled card 28 first in the build order', 'Ready', 'Scope of enrolled card 28.'],
  [29, 'Enrolled card 29 second in the build order', 'Ready', 'Scope of enrolled card 29.'],
  [30, 'Proposed: An enrolled suggestion', 'Backlog', 'Scope of enrolled card 30.'],
  [31, 'Enrolled card 31 waiting to merge', 'Awaiting push', 'Scope of enrolled card 31.'],
  [33, 'Enrolled card 33 waiting in Backlog', 'Backlog', 'Scope of enrolled card 33.'],
  [ENROLLED_RETRO, `Proposed: Weekly retro for the week of ${RETRO_WEEK}`, 'Backlog', retroBody(RETRO_DRAFTS, RETRO_WRITE_UP)],
];
const ENROLLED_KEPT = { number: 32, title: 'An accepted enrolled suggestion', body: 'Scope of enrolled card 32.' };
// Two more cards off the board's page, as card 32 is: 34 a suggestion rejected from the queue panel, closed in Done, which
// an Undo of Drop reopens, and 35 a merge parked from it, in Backlog with a body already holding the parked line and the
// panel's hold as its last comment, which an Undo of Park takes back.
const ENROLLED_DROPPED = { number: 34, title: 'Proposed: A rejected enrolled suggestion', body: 'Scope of enrolled card 34.' };
const ENROLLED_PARKED = { number: 35, title: 'Enrolled card 35 put aside', body: 'Scope of enrolled card 35.\nParked: from the queue panel' };
const enrolledHold = (number) => `Needs owner: Parked from the queue panel: what should change? Job: job/${number} on ${hostname()}.`;
// The claim this machine's jobs post, which the reader run here takes as its own.
const OWN_CLAIM = `Claim: ${hostname()}, Claude Code, 2026-11-14T08:00Z`;
// The Status field of the enrolled board, its project and field ids and each column's option id distinct from the
// configured board's fakes.
const ENROLLED_BOARD_ID = 'PVT_enrolled';
const ENROLLED_STATUS_FIELD = 'PVTSSF_enrolled_status';
const enrolledOption = (name) => `enrolled-${name.toLowerCase().replaceAll(' ', '-')}`;
const enrolledItem = (number) => `PVTI_enrolled_${number}`;
// Card 27's write-up when its merge waits, saved in the Home's worklog.
const ENROLLED_WRITE_UP = writeUp('Card 27 ships from the Home.', 'No visual change.');
// Card 27's open pull request in the enrolled repository, whose body defers one finding, and the fingerprint of that review.
const ENROLLED_PULL_URL = `https://github.com/${ENROLLED_REPOSITORY}/pull/9`;
const ENROLLED_DEFERRED_SECTION = ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', '<details>', '<summary>Review findings</summary>', '',
  '- The retry message names no cause; deferred to #214.', '', '</details>', ''].join('\n');
const ENROLLED_DEFERRED_BODY = `## Summary\n\nCard 27 ships the retry.\n\n## Review\n${ENROLLED_DEFERRED_SECTION}`;
const ENROLLED_REVIEW = createHash('sha256').update(`## Review\n${ENROLLED_DEFERRED_SECTION}`).digest('hex');
// The same review with its finding fixed, deferring nothing.
const ENROLLED_SETTLED_SECTION = ENROLLED_DEFERRED_SECTION.replace('fixed=0 dismissed=0 deferred=1', 'fixed=1 dismissed=0 deferred=0').replace('deferred to #214.', 'fixed.');
// Card 27's write-up deferring that finding at `head`, or carrying `section`, saved and published alike when the owner
// approves it: its run-log receipt, reviewed commit, clear Failed and Untested lines, undo and Not done section, and the review.
const enrolledApprovalBody = (head, section = ENROLLED_DEFERRED_SECTION) => ['## Summary', '', 'Card 27 ships the retry.', '', '## Evidence', '', RECEIPT, `Reviewed commit: ${head}`, 'Failed: none',
  'Untested: none', 'Undo: easy', '', '## Not done', '', 'Nothing', '', '## Review'].join('\n') + '\n' + section;

// A Home at `root` (a fresh folder unless given) whose list enrolls `enrolled`, a clone at projects/enrolled with no
// scripts folder whose origin is ENROLLED_REPOSITORY and whose job/27 worktree is at worktrees/enrolled/job-27, and lists
// `listed-only`, a clone at projects/listed-only it does not coordinate. The fake `gh` answers both the enrolled board
// and repository and the Home's own configured ones, each with its own card 27; the enrolled board also holds
// ENROLLED_CARDS, and its Status field and the item lookup of each of those cards and card 32 are answered for the
// enrolled board alone. `read(args, relay)` runs the toolkit's reader in this process from the Home, relaying through
// `relay` where given, `wire(args, pinned)` runs `root`'s scripts/owner-queue.mjs as a command from the Home, or, given
// `pinned`, the file it names from the job/27 worktree with no inherited job variable; each gives the exit
// code, what it printed and refused with, and every `gh` call but the account read as `reads`, `read` also each body
// file's text as `bodies` and every `gh` call, the account read included, as `calls`, and `wire` the number of them all
// as `calls`; `answerPullAt(url)` makes later reads answer card 27's open pull request 9 at `url`.
/** @param {import('node:test').TestContext} t @param {string} [root] @param {{ waiting?: boolean, merging?: boolean, approving?: boolean, classifier?: string }} [options] `waiting: false` leaves card 27 with no `Waiting for you:` comment; `merging: true` makes card 27 a complete merge in Awaiting push, claimed by this machine, its clear write-up saved in the Home's worklog for its worktree's head and the Home's fetched main waiting only when needed; `approving: true` saves enrolledApprovalBody at that head there instead, publishes it as pull request 9's body and sets the same fetched main; `classifier`, with `approving`, commits on the clone's fetched main a settings file requiring plan approval and `classifier` as its scripts/lib/runtimes.mjs, makes job/27's head one commit turning plan approval off, a settings change past Tier 2, and approves a write-up deferring nothing. */
function enrolledHome(t, root, { waiting = true, merging = false, approving = false, classifier = undefined } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-enrolled-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = root ?? join(base, 'home');
  realGit(base, 'init', '-q', '-b', 'main', home);
  mkdirSync(join(home, '.agents'), { recursive: true });
  if (merging || approving) {
    writeFileSync(join(home, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner: 'when-needed' }));
    realGit(home, 'add', '.agents/factory-settings.json');
    realGit(home, 'commit', '-q', '-m', 'settings');
    realGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  const clone = join(home, 'projects', 'enrolled');
  const listed = join(home, 'projects', 'listed-only');
  for (const [path, slug] of [[clone, ENROLLED_REPOSITORY], [listed, 'listed-owner/listed']]) {
    realGit(base, 'init', '-q', '-b', 'main', path);
    realGit(path, 'remote', 'add', 'origin', `https://github.com/${slug}.git`);
    realGit(path, 'commit', '-q', '--allow-empty', '-m', 'main');
    realGit(path, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  if (classifier !== undefined) {
    mkdirSync(join(clone, '.agents'));
    mkdirSync(join(clone, 'scripts', 'lib'), { recursive: true });
    writeFileSync(join(clone, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, planApproval: true }));
    writeFileSync(join(clone, 'scripts', 'lib', 'runtimes.mjs'), classifier);
    realGit(clone, 'add', '.agents/factory-settings.json', 'scripts/lib/runtimes.mjs');
    realGit(clone, 'commit', '-q', '-m', 'settings');
    realGit(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  const worktree = join(home, 'worktrees', 'enrolled', 'job-27');
  realGit(clone, 'worktree', 'add', '-q', '-b', 'job/27', worktree);
  if (classifier !== undefined) {
    writeFileSync(join(worktree, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, planApproval: false }));
    realGit(worktree, 'commit', '-q', '-a', '-m', 'settings change');
  }
  const head = realGit(worktree, 'rev-parse', 'HEAD');
  const approvalBody = enrolledApprovalBody(head, classifier === undefined ? ENROLLED_DEFERRED_SECTION : ENROLLED_SETTLED_SECTION);
  if (merging || approving) {
    const review = join(home, '.claude', 'worklog', 'enrolled', `job_27-review-${head}`);
    mkdirSync(review, { recursive: true });
    writeFileSync(join(review, 'body.md'), approving ? approvalBody : ENROLLED_WRITE_UP);
  }
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [
    { name: 'enrolled', path: clone, repository: ENROLLED_REPOSITORY, repositoryId: 'R_enrolled',
      board: { tracker: 'github', owner: ENROLLED_OWNER, project: ENROLLED_PROJECT }, coordinated: true },
    { name: 'listed-only', path: listed, repository: 'listed-owner/listed', board: { tracker: 'github', owner: 'listed-owner', project: 3 }, coordinated: false },
  ] }));

  const fake = installFakeGh('owner-queue-enrolled-', HOME_GH);
  t.after(() => fake.cleanup());
  const replies = join(base, 'replies.json');
  const enrolledNode = (number, title, status) => leanNode({ id: `PVTI_${number}`, status, routing: 'Platform',
    content: { __typename: 'Issue', number, title, repository: { nameWithOwner: ENROLLED_REPOSITORY } } });
  const enrolledCard = enrolledNode(27, ENROLLED_TITLE, merging ? 'Awaiting push' : 'In progress');
  // An item lookup's reply: card `number`'s one item on the enrolled board, in `column`.
  const lookup = (number, column) => issueItemReply([{ ...membership(enrolledItem(number), { project: ENROLLED_PROJECT, owner: ENROLLED_OWNER }),
    value: { name: column } }], { issueId: `I_enrolled_${number}` });
  // A whole card read's reply: card `number` open with `title`, `body` and `comments`, each by `owner` and unedited.
  const wholeCard = (number, title, body, comments, state = 'OPEN') => ({ data: { repository: { id: 'R_enrolled', issue: { state, title, body,
    comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: comments.map((text, at) => ({
      author: { login: 'owner' }, lastEditedAt: null, url: `https://github.com/${ENROLLED_REPOSITORY}/issues/${number}#issuecomment-${5000 + at}`, body: text,
    })) } } } } });
  const [, parkedTitle, , parkedBody] = /** @type {[number, string, string, string]} */ (ENROLLED_CARDS.find(([number]) => number === 31));
  const merged = { ...pullNode({ body: pullBody({ decision: labelledCard('no visual change') }), closes: 27, closesTitle: ENROLLED_TITLE }),
    url: `https://github.com/${ENROLLED_REPOSITORY}/pull/${PULL}` };
  const enrolledPulls = pullsRead('R_enrolled', [merged]);
  enrolledPulls.data.repository.nameWithOwner = ENROLLED_REPOSITORY;
  writeFileSync(replies, JSON.stringify({
    deferral: { repository: ENROLLED_REPOSITORY, repositoryId: 'R_enrolled', head, status: { sha: head, total_count: 0, statuses: [], },
      pulls: [{ number: 9, url: ENROLLED_PULL_URL, state: 'OPEN', isDraft: true, isCrossRepository: false, headRepository: { id: 'R_enrolled' }, headRefName: 'job/27',
        headRefOid: head, baseRefName: 'main', body: approving ? approvalBody : ENROLLED_DEFERRED_BODY, isInMergeQueue: false, autoMergeRequest: null }] },
    types: { [ENROLLED_OWNER]: 'Organization\n', [BOARD_OWNER]: 'User\n' },
    repositories: {
      [ENROLLED_REPOSITORY]: { id: 'R_enrolled', nameWithOwner: ENROLLED_REPOSITORY },
      [BOARD_SLUG]: { id: 'R_home', nameWithOwner: BOARD_SLUG },
    },
    boards: {
      [`organization:${ENROLLED_OWNER}#${ENROLLED_PROJECT}`]: [enrolledPage([enrolledCard, ...ENROLLED_CARDS.map(([number, title, status]) => enrolledNode(number, title, status))])],
      [`${BOARD_OWNER_TYPE}:${BOARD_OWNER}#${BOARD_PROJECT_NUMBER}`]: [leanBoardPage([card(27, HOME_BOARD_TITLE, 'In progress')])],
    },
    issues: { [ENROLLED_REPOSITORY]: [issuesPage([])], [BOARD_SLUG]: [issuesPage([])] },
    details: {
      [ENROLLED_REPOSITORY]: { data: { repository: {
        i27: detail(27, 'Scope of enrolled card 27.', merging ? [OWN_CLAIM] : []),
        ...Object.fromEntries(ENROLLED_CARDS.map(([number, , , body]) => [`i${number}`, detail(number, body, number === 31 ? [OWN_CLAIM] : [])])),
      } } },
      [BOARD_SLUG]: { data: { repository: { i27: detail(27, 'Scope of the Home card 27.', []) } } },
    },
    pulls: { [ENROLLED_REPOSITORY]: enrolledPulls, [BOARD_SLUG]: pullsRead('R_home', [], false) },
    cards: {
      [`${ENROLLED_REPOSITORY}#27`]: cardRead('R_enrolled', 27, ENROLLED_TITLE, [CLAIM, ...(waiting ? [{ body: 'Waiting for you: check', createdAt: '2026-11-14T10:00:00Z' }] : [])]),
      [`${ENROLLED_REPOSITORY}#31`]: wholeCard(31, parkedTitle, parkedBody, [OWN_CLAIM]),
      [`${ENROLLED_REPOSITORY}#${ENROLLED_KEPT.number}`]: wholeCard(ENROLLED_KEPT.number, ENROLLED_KEPT.title, ENROLLED_KEPT.body, []),
      [`${ENROLLED_REPOSITORY}#${ENROLLED_DROPPED.number}`]: wholeCard(ENROLLED_DROPPED.number, ENROLLED_DROPPED.title, ENROLLED_DROPPED.body, [], 'CLOSED'),
      [`${ENROLLED_REPOSITORY}#${ENROLLED_PARKED.number}`]: wholeCard(ENROLLED_PARKED.number, ENROLLED_PARKED.title, ENROLLED_PARKED.body,
        [enrolledHold(ENROLLED_PARKED.number)]),
    },
    // Card 31's two newest revisions once its parked line is written: that write, then the body it replaced.
    edits: { [`${ENROLLED_REPOSITORY}#31`]: { data: { repository: { id: 'R_enrolled', issue: { userContentEdits: { nodes: [
      { diff: `${parkedBody}\nParked: from the queue panel` }, { diff: parkedBody },
    ] } } } } } },
    fields: { [`organization:${ENROLLED_OWNER}#${ENROLLED_PROJECT}`]: { data: { organization: { projectV2: { id: ENROLLED_BOARD_ID,
      field: { id: ENROLLED_STATUS_FIELD, options: STATUS_OPTIONS.map((name) => ({ id: enrolledOption(name), name })) } } } } } },
    items: Object.fromEntries([...ENROLLED_CARDS.map(([number, , status]) => [number, status]), [ENROLLED_KEPT.number, 'Backlog'],
      [ENROLLED_DROPPED.number, 'Done'], [ENROLLED_PARKED.number, 'Backlog']]
      .map(([number, column]) => [`${ENROLLED_REPOSITORY}#${number}`, lookup(number, column)])),
  }));
  const callsOf = (calls) => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const readsOf = (calls) => callsOf(calls).filter((args) => args.join(' ') !== 'api user --jq .login');
  /** @param {string[]} args @param {(line: string) => Promise<{ code: number, message: string }>} [relay] */
  const read = async (args, relay) => {
    const calls = fake.newCallsFile();
    const bodies = `${calls}-bodies`;
    const trace = `${calls}-git-trace`;
    const set = { BOARD_TOOLKIT_GH: fake.env().BOARD_TOOLKIT_GH, HOME_QUEUE_REPLIES: replies, HOME_QUEUE_CALLS: calls, GIT_TRACE: trace };
    const saved = Object.fromEntries(Object.keys(set).map((key) => [key, process.env[key]]));
    const back = process.cwd();
    const logged = [];
    const errors = [];
    Object.assign(process.env, set);
    process.chdir(home);
    try {
      const code = await readerMain(args, { log: (line) => logged.push(line), error: (line) => errors.push(line) }, relay);
      return { code, stdout: logged.join('\n'), errors, reads: readsOf(calls), calls: callsOf(calls), gitTrace: existsSync(trace) ? readFileSync(trace, 'utf8') : '',
        bodies: existsSync(bodies) ? readFileSync(bodies, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [] };
    } finally {
      process.chdir(back);
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };
  /** @param {string[]} args @param {string} [pinned] */
  const wire = (args, pinned) => {
    const calls = fake.newCallsFile();
    const done = spawnSync(process.execPath, [pinned ?? join(home, 'scripts', 'owner-queue.mjs'), ...args],
      { cwd: pinned === undefined ? home : worktree, encoding: 'utf8', timeout: 30_000,
        env: fake.env({ HOME_QUEUE_REPLIES: replies, HOME_QUEUE_CALLS: calls }, pinned === undefined ? [] : inheritedJobKeys()) });
    return { code: done.status, stdout: done.stdout, stderr: done.stderr, reads: readsOf(calls), calls: callsOf(calls).length };
  };
  const answerPullAt = (url) => {
    const answered = JSON.parse(readFileSync(replies, 'utf8'));
    answered.deferral.pulls[0].url = url;
    writeFileSync(replies, JSON.stringify(answered));
  };
  return { home, clone, listed, worktree, head, read, wire, answerPullAt };
}

// The boards and the repositories the recorded `gh` calls read, each once in the order first read: a board as
// `<owner type>:<owner>#<project>`, a repository as `<owner>/<name>`.
const readSources = (reads) => {
  const boards = new Set();
  const repositories = new Set();
  for (const args of reads) {
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    const board = /\b(user|organization)\(login:"([^"]+)"\) \{ login projectV2\(number:(\d+)\)/.exec(query);
    if (board) boards.add(`${board[1]}:${board[2]}#${board[3]}`);
    const repository = /repository\(owner:"([^"]+)",? name:"([^"]+)"\)/.exec(query);
    if (repository) repositories.add(`${repository[1]}/${repository[2]}`);
    const owner = args.find((arg) => arg.startsWith('owner='));
    const name = args.find((arg) => arg.startsWith('name='));
    if (owner && name) repositories.add(`${owner.slice('owner='.length)}/${name.slice('name='.length)}`);
    if (args[0] === 'repo' && args[1] === 'view') repositories.add(args[2]);
  }
  return { boards: [...boards], repositories: [...repositories] };
};

// The writes among the recorded `gh` calls, in order: a position write as `{ position: { project, item, after } }`,
// `after` null for first, and every issue, item and REST write as its arguments.
const writesOf = (calls) => calls.flatMap((args) => {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  if (query.includes('updateProjectV2ItemPosition')) {
    const value = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
    return [{ position: { project: value('project'), item: value('item'), after: value('after') } }];
  }
  return /^(?:issue (?:comment|close|edit|reopen)|project item-edit|api -X) /.test(args.join(' ')) ? [args] : [];
});

// The lines the owner queue itself logged, in order, out of everything a run printed.
const ownerLines = (stdout) => stdout.split('\n').filter((line) => line.startsWith('owner-queue: '));

// new behaviour: card #249. Oracle: the plan's `--projects` shape, `{"format":1,"projects":[{name,path}]}` from the
// Home's coordinated entries, so the uncoordinated entry is left out.
test('home owner queue: --projects lists the Home\'s coordinated projects by name and clone path and no other', async (t) => {
  const { clone, read } = enrolledHome(t);
  const listed = await read(['--projects']);
  assert.deepEqual(listed.errors, []);
  assert.equal(listed.code, 0);
  assert.deepEqual(JSON.parse(listed.stdout), { format: 1, projects: [{ name: 'enrolled', path: clone }] });
});

// new behaviour: card #249. Oracle: the enrolled entry's hand-written board (organization enrolled-owner, project 7) and
// repository, distinct from the Home's own configured ones, and the clone's own job/27 worktree, which only git run in
// the clone lists. new behaviour: card #249, review repair G. Oracle: the repair plan's unread text for the board's
// coordinator choice.
test('home owner queue: --project with --clone collects the enrolled project from its own board and repository, running git in its clone', async (t) => {
  const { clone, worktree, read } = enrolledHome(t);
  const collected = await read(['--project=enrolled', `--clone=${clone}`]);
  assert.deepEqual(collected.errors, []);
  assert.equal(collected.code, 0);
  const document = JSON.parse(collected.stdout);
  assert.equal(document.format, 1);
  assert.deepEqual(document.sources.filter((source) => ['board', 'details', 'worktrees'].includes(source.name)),
    [{ name: 'board', ok: true }, { name: 'details', ok: true }]);
  const shownCard = document.board?.cards.find((entry) => entry.card === 27);
  assert.equal(shownCard?.title, ENROLLED_TITLE, JSON.stringify(document.board));
  assert.equal(shownCard.worktree, worktree, 'git listed the clone\'s worktrees, not the Home\'s');
  assert.deepEqual(readSources(collected.reads), { boards: [`organization:${ENROLLED_OWNER}#${ENROLLED_PROJECT}`], repositories: [ENROLLED_REPOSITORY] });
  assert.deepEqual(collected.reads.filter((args) => args.join(' ').includes(BOARD_OWNER)), [], 'no read names the Home\'s own board');
  assert.deepEqual(document.board.coordinator, { unread: 'this project is enrolled in a Home, which runs its coordinator' });
});

// new behaviour: card #249. Oracle: the merge report the existing report command prints for a waited merge, here for the
// enrolled repository's pull request closing card 27; the Home's own repository answers that no pull request merged.
test('home owner queue: report with --project and --clone reads the merge report from the enrolled project\'s repository', async (t) => {
  const { clone, read } = enrolledHome(t);
  const reported = await read(['report', `--sha=${MERGE}`, '--project=enrolled', `--clone=${clone}`]);
  assert.deepEqual(reported.errors, []);
  assert.equal(reported.code, 0);
  assert.deepEqual(JSON.parse(reported.stdout), {
    format: 1,
    sha: MERGE,
    pull: { number: PULL, title: PULL_TITLE, url: `https://github.com/${ENROLLED_REPOSITORY}/pull/${PULL}` },
    card: { number: 27, title: ENROLLED_TITLE },
    changed: LABELLED_CHANGED,
    checks: CHECK_LINES,
    receipts: { unread: 'the saved write-up has no test receipts' },
    noScreen: true,
    outcome: 'waited',
    waiting: 'Waiting for you: check',
    screenshots: [],
  });
  assert.deepEqual(readSources(reported.reads).repositories, [ENROLLED_REPOSITORY]);
  assert.deepEqual(reported.reads.filter((args) => args.join(' ').includes(BOARD_OWNER)), [], 'no read names the Home\'s own repository');
});

// new behaviour: card #249 (repair C). Oracle: the repair plan's Repair C, and a Home's jobs being judged under the Home's
// settings (herdr-home.md), which a report run in the enrolled clone cannot read; GIT_TRACE records every git command run.
test('home owner queue: an enrolled merge with no waiting record reports unread, naming its Home, and never reads the product\'s settings', async (t) => {
  const { clone, read } = enrolledHome(t, undefined, { waiting: false });
  const reported = await read(['report', `--sha=${MERGE}`, '--project=enrolled', `--clone=${clone}`]);
  assert.deepEqual(reported.errors, []);
  assert.equal(reported.code, 0);
  const document = JSON.parse(reported.stdout);
  assert.equal(document.outcome, 'unread', JSON.stringify(document));
  assert.equal(document.lasting, true);
  assert.match(document.cause, /Home/);
  assert.equal(document.cause.includes(clone), false, 'the cause names no local path');
  assert.equal(reported.gitTrace.includes('factory-settings.json'), false, 'the product\'s settings are never read');
  assert.equal(reported.gitTrace.includes(`${MERGE}^1`), false, 'the merge\'s first parent, where the settings would be read, is never looked up');
});

// new behaviour: card #249. Oracle: the plan's refusals, each exit 1 with one plain cause and no board read, for the
// queue and the report alike; a swapped origin names both repositories. new behaviour: card #296. Oracle: the plan's
// refusal of the same projects for each write verb given --project and --clone, with the same cause and no read.
test('home owner queue: an unknown, uncoordinated, mismatched or swapped-origin project is refused with exit 1 and its cause before any board read', async (t) => {
  const { clone, listed, read } = enrolledHome(t);
  const hex = 'c'.repeat(64);
  const shapes = [
    [], ['report', `--sha=${MERGE}`],
    ['act', '--card=27', '--action=park', `--version=${hex}`],
    ['relay', '--card=27', `--version=${hex}`, '--reply=yes'],
    ['undo', '--card=27', '--action=park', '--record={}'],
    ['move', '--card=27', '--move=ready', `--version=${hex}`],
    ['show-first', '--card=27', '--state=on'],
    ['approve-deferral', '--card=27', `--head=${'d'.repeat(40)}`, `--review=${hex}`, `--pull=https://github.com/${ENROLLED_REPOSITORY}/pull/9`],
  ];
  const rows = /** @type {[string, string, string, RegExp[], (() => void)?][]} */ ([
    ['an unknown project', 'missing', clone, [/missing/]],
    ['an uncoordinated entry', 'listed-only', listed, [/listed-only/, /coordinated/]],
    ['a clone that is not the entry\'s folder', 'enrolled', listed, [new RegExp(listed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))]],
    ['a swapped origin', 'enrolled', clone, [/listed-owner\/listed/, /enrolled-owner\/enrolled/],
      () => realGit(clone, 'remote', 'set-url', 'origin', 'https://github.com/listed-owner/listed.git')],
  ]);
  const outcomes = [];
  for (const [row, name, folder, causes, change] of rows) {
    change?.();
    for (const shape of shapes) {
      const refused = await read([...shape, `--project=${name}`, `--clone=${folder}`]);
      const [line = ''] = refused.errors;
      outcomes.push({ row, shape: shape[0] ?? 'queue', code: refused.code, stdout: refused.stdout, lines: refused.errors.length,
        refusal: line.startsWith('owner-queue: '), cause: causes.every((cause) => cause.test(line)), reads: refused.reads });
    }
  }
  assert.deepEqual(outcomes, rows.flatMap(([row]) => ['queue', 'report', 'act', 'relay', 'undo', 'move', 'show-first', 'approve-deferral'].map((shape) => ({
    row, shape, code: 1, stdout: '', lines: 1, refusal: true, cause: true, reads: [],
  }))));
});

// existing behaviour: card #296 acceptance criterion 1 lets the write verbs take --project with --clone, so this guard
// keeps only the shape still refused: --project alone names no clone, for every write verb, approve-deferral included.
// Oracle: the plan's refusal of those shapes, exit 2 with the usage line before any read.
test('home owner queue: every write verb given --project without --clone is refused with exit 2 before any read', async (t) => {
  const { read } = enrolledHome(t);
  const hex = 'c'.repeat(64);
  const project = ['--project=enrolled'];
  const shapes = [
    ['act', '--card=27', '--action=park', `--version=${hex}`, ...project],
    ['relay', '--card=27', `--version=${hex}`, '--reply=yes', ...project],
    ['undo', '--card=27', '--action=park', '--record={}', ...project],
    ['move', '--card=27', '--move=ready', `--version=${hex}`, ...project],
    ['show-first', '--card=27', '--state=on', ...project],
    ['approve-deferral', '--card=27', `--head=${'d'.repeat(40)}`, `--review=${hex}`, `--pull=https://github.com/${ENROLLED_REPOSITORY}/pull/9`, ...project],
  ];
  const entered = [];
  for (const args of shapes) {
    const refused = await read(args);
    entered.push({ args, code: refused.code, stdout: refused.stdout,
      usage: refused.errors.length === 1 && refused.errors[0].startsWith('usage: node scripts/owner-queue.mjs'), reads: refused.reads });
  }
  assert.deepEqual(entered, shapes.map((args) => ({ args, code: 2, stdout: '', usage: true, reads: [] })));
});

// new behaviour: card #296. Oracle: each verb's logged lines and writes as its docblock in scripts/lib/owner-queue.mjs
// names them: park writes the card's `Parked:` line, posts the panel's hold and moves the card to Backlog; drop closes
// the card as not planned and moves it to Done; an Undo of Keep writes `Proposed: <title>`; Back to Backlog writes
// Backlog; Move up from rank 2 places the card first; Show me first adds the label. Each is addressed to the enrolled
// project's repository ENROLLED_REPOSITORY and board, whose project, Status field, option and item ids only the enrolled
// board's fakes give, and no call names BOARD_OWNER, whose configured board and repository the Home's own commands use.
// An undo record holds the sha256 hex of the card's body and of the JSON of its comment texts. Review repair Q3 (oracle:
// the repair-r1 plan's R3, an enrolled Ready move wakes the coordinator after the move, as board-move's Ready move does):
// the fake Herdr shows the Home's coordinator, the `move ready` row sends exactly one wake to it and every other row none.
test("home owner queue: each write verb given --project with --clone writes only to the enrolled project's repository and board", async (t) => {
  const { home, clone, read } = enrolledHome(t);
  // A move to Ready wakes the coordinator: the fake Herdr lists the Home's project space with its idle coordinator terminal.
  const herdr = fakeHerdr(t, home);
  const savedPath = process.env.PATH;
  process.env.PATH = herdr.env.PATH;
  t.after(() => { process.env.PATH = savedPath; });
  // The toolkit copy carries no coordinator entry, so board-move's wake would run nothing: link the real one in for this test.
  const entry = toolkit.script('coordinator.mjs');
  symlinkSync(fileURLToPath(new URL('../coordinator.mjs', import.meta.url)), entry);
  t.after(() => rmSync(entry));
  const project = ['--project=enrolled', `--clone=${clone}`];
  const queue = await read(project);
  assert.equal(queue.code, 0, queue.errors.join('\n'));
  const document = JSON.parse(queue.stdout);
  const item = (number) => document.items.find((entry) => entry.card === number);
  const boardCard = (number) => document.board.cards.find((entry) => entry.card === number);
  // The cards as the panel drew them, so each request fails only where the write route does.
  assert.deepEqual({
    park: item(31)?.category, drop: item(30)?.category, ready: [boardCard(28)?.order, boardCard(29)?.order], showFirst: boardCard(27)?.showFirst,
    versions: [item(31), item(30), boardCard(28), boardCard(29)].every((entry) => /^[0-9a-f]{64}$/.test(entry?.version ?? '')),
  }, { park: 'merge', drop: 'suggested', ready: [1, 2], showFirst: false, versions: true }, JSON.stringify(document));

  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  const statusWrite = (number, column) => ['project', 'item-edit', '--id', enrolledItem(number), '--project-id', ENROLLED_BOARD_ID,
    '--field-id', ENROLLED_STATUS_FIELD, '--single-select-option-id', enrolledOption(column)];
  const titleOf = (number) => /** @type {[number, string, string, string]} */ (ENROLLED_CARDS.find(([at]) => at === number))[1];
  const bodyOf = (number) => /** @type {[number, string, string, string]} */ (ENROLLED_CARDS.find(([at]) => at === number))[3];
  const rows = [
    ['act park', ['act', '--card=31', '--action=park', `--version=${item(31).version}`], {
      lines: ['owner-queue: card 31: park written'],
      record: { column: 'Awaiting push', open: true, title: titleOf(31), body: sha256(bodyOf(31)), comments: sha256(JSON.stringify([OWN_CLAIM])) },
      writes: [
        ['api', '-X', 'PATCH', `repos/${ENROLLED_REPOSITORY}/issues/31`, '-f', `body=${bodyOf(31)}\nParked: from the queue panel`],
        ['issue', 'comment', '31', '--repo', ENROLLED_REPOSITORY, '--body-file', '<file>'],
        statusWrite(31, 'Backlog'),
      ],
      bodies: [`Needs owner: Parked from the queue panel: what should change? Job: job/31 on ${hostname()}.`],
    }],
    ['act drop', ['act', '--card=30', '--action=drop', `--version=${item(30).version}`], {
      lines: ['owner-queue: card 30: drop written'],
      record: { column: 'Backlog', open: true, title: titleOf(30), body: sha256(bodyOf(30)), comments: sha256('[]') },
      writes: [['issue', 'close', '30', '--repo', ENROLLED_REPOSITORY, '--reason', 'not planned'], statusWrite(30, 'Done')],
      bodies: [],
    }],
    ['undo keep', ['undo', `--card=${ENROLLED_KEPT.number}`, '--action=keep', `--record=${JSON.stringify({
      column: 'Backlog', open: true, title: `Proposed: ${ENROLLED_KEPT.title}`, body: sha256(ENROLLED_KEPT.body), comments: sha256('[]'),
    })}`], {
      lines: [`owner-queue: card ${ENROLLED_KEPT.number}: keep taken back`],
      record: undefined,
      writes: [['issue', 'edit', String(ENROLLED_KEPT.number), '--repo', ENROLLED_REPOSITORY, '--title', `Proposed: ${ENROLLED_KEPT.title}`]],
      bodies: [],
    }],
    ['undo drop', ['undo', `--card=${ENROLLED_DROPPED.number}`, '--action=drop', `--record=${JSON.stringify({
      column: 'Backlog', open: true, title: ENROLLED_DROPPED.title, body: sha256(ENROLLED_DROPPED.body), comments: sha256('[]'),
    })}`], {
      lines: [`owner-queue: card ${ENROLLED_DROPPED.number}: drop taken back`],
      record: undefined,
      writes: [['issue', 'reopen', String(ENROLLED_DROPPED.number), '--repo', ENROLLED_REPOSITORY], statusWrite(ENROLLED_DROPPED.number, 'Backlog')],
      bodies: [],
    }],
    ['undo park', ['undo', `--card=${ENROLLED_PARKED.number}`, '--action=park', `--record=${JSON.stringify({
      column: 'Awaiting push', open: true, title: ENROLLED_PARKED.title, body: sha256(ENROLLED_PARKED.body), comments: sha256('[]'),
    })}`], {
      lines: [`owner-queue: card ${ENROLLED_PARKED.number}: park taken back`],
      record: undefined,
      writes: [
        statusWrite(ENROLLED_PARKED.number, 'Awaiting push'),
        ['api', '-X', 'DELETE', `repos/${ENROLLED_REPOSITORY}/issues/comments/5000`],
      ],
      bodies: [],
    }],
    ['move backlog', ['move', '--card=28', '--move=backlog', `--version=${boardCard(28).version}`], {
      lines: ['owner-queue: card 28: backlog written'], record: undefined, writes: [statusWrite(28, 'Backlog')], bodies: [],
    }],
    ['move ready', ['move', '--card=33', '--move=ready', `--version=${boardCard(33).version}`], {
      lines: ['owner-queue: card 33: ready written'], record: undefined,
      writes: [{ position: { project: ENROLLED_BOARD_ID, item: enrolledItem(33), after: enrolledItem(29) } }, statusWrite(33, 'Ready')], bodies: [],
    }],
    ['move up', ['move', '--card=29', '--move=up', `--version=${boardCard(29).version}`], {
      lines: ['owner-queue: card 29: up written'], record: undefined,
      writes: [{ position: { project: ENROLLED_BOARD_ID, item: enrolledItem(29), after: null } }], bodies: [],
    }],
    ['show-first on', ['show-first', '--card=27', '--state=on'], {
      lines: ['owner-queue: card 27: show-me-first on written'], record: undefined,
      writes: [['issue', 'edit', '27', '--repo', ENROLLED_REPOSITORY, '--add-label', 'show-me-first']], bodies: [],
    }],
  ];
  const woken = [];
  for (const [row, args, expected] of /** @type {[string, string[], object][]} */ (rows)) {
    await t.test(row, async () => {
      const sent = herdr.sends().length;
      const done = await read([...args, ...project]);
      const lines = ownerLines(done.stdout);
      const record = recordOf(lines);
      assert.deepEqual({
        code: done.code, errors: done.errors, lines: lines.filter((line) => !line.startsWith(RECORD_PREFIX)),
        record: record === undefined ? undefined : JSON.parse(record), writes: writesOf(done.reads), bodies: done.bodies,
      }, { code: 0, errors: [], ...expected });
      assert.deepEqual(done.reads.filter((call) => call.join(' ').includes(BOARD_OWNER)), [], 'no call names the Home\'s own board or repository');
      woken.push([row, herdr.sends().length - sent]);
    });
  }
  assert.deepEqual(woken, rows.map(([row]) => [row, row === 'move ready' ? 1 : 0]), 'only the Ready move woke the Home\'s coordinator, once');
  assert.deepEqual(herdr.sends().map(([address]) => address), ['t9'], 'the one wake reached the coordinator terminal');
});

// new behaviour: AC3, a retired tracker is refused with the archive tag. Oracle: AC3's wording and the sibling CLIs' idiom,
// `<cli>: <message>` on stderr and exit 1; a legacy card key under a retired tracker is that refusal, not a usage error.
test('owner queue relay with a legacy card key under a retired tracker names the archive tag and sends nothing', async (t) => {
  const copied = copyOwnerQueueToolkit(`${GITHUB_TEST_CONFIG}export const TRACKER = 'linear';\n`);
  t.after(() => copied.cleanup());
  const { main } = await copied.load('owner-queue.mjs');
  const errors = [];
  const sent = [];
  const code = await main(['relay', '--card=ENG-7', `--version=${'a'.repeat(64)}`, '--reply=yes'],
    { log: () => {}, error: (line) => errors.push(line) }, async (line) => { sent.push(line); return { code: 0, message: '' }; });
  assert.equal(code, 1, errors.join('\n'));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^owner-queue: .*archive\/multi-tracker-2026-12/);
  assert.deepEqual(sent, []);
});

// new behaviour: card #296 review repair R3. Oracle: the repair plan's R3, a Home whose own tracker is not GitHub (its
// toolkit copy configured for a retired tracker) writing to an enrolled GitHub board: Park's Backlog move and Move to Backlog both
// exit 0 and every Status item-edit names the enrolled board's project id and Status field, none another board.
test('home owner queue: an enrolled park and status move land on the board the write validated whatever the home\'s own tracker', (t) => {
  const copied = copyOwnerQueueToolkit(`${GITHUB_TEST_CONFIG}export const TRACKER = 'jira';\n`);
  t.after(() => copied.cleanup());
  const { clone, wire } = enrolledHome(t, copied.root);
  const project = ['--project=enrolled', `--clone=${clone}`];
  const queue = wire(project);
  assert.equal(queue.code, 0, queue.stderr);
  const document = JSON.parse(queue.stdout);
  const parked = document.items.find((entry) => entry.card === 31);
  const moved = document.board.cards.find((entry) => entry.card === 28);

  const writes = [
    wire(['act', '--card=31', '--action=park', `--version=${parked.version}`, ...project]),
    wire(['move', '--card=28', '--move=backlog', `--version=${moved.version}`, ...project]),
  ];
  assert.deepEqual(writes.map(({ code, stderr }) => ({ code, stderr })), [{ code: 0, stderr: '' }, { code: 0, stderr: '' }]);
  const statusWrite = (number, column) => ['project', 'item-edit', '--id', enrolledItem(number), '--project-id', ENROLLED_BOARD_ID,
    '--field-id', ENROLLED_STATUS_FIELD, '--single-select-option-id', enrolledOption(column)];
  assert.deepEqual(writes.map(({ reads }) => writesOf(reads).filter((call) => call[1] === 'item-edit')), [[statusWrite(31, 'Backlog')], [statusWrite(28, 'Backlog')]]);
});

// new behaviour: card #296. Oracle: the plan's relay line for a project a Home enrolls, `Queue panel answer for card
// <ref> of <name>: job/<key> at <head> <identity>: <words>`, for card 27 at its job worktree's head and the git blob id
// of its saved write-up, the sha1 of `blob <length>\0<text>`; relayAnswer's docblock for the logged line and for writing
// nothing to the card. Every read names the enrolled board or repository and none the Home's own.
test("home owner queue: relay given --project with --clone reads the enrolled board and sends the line naming its project to the Home's coordinator", async (t) => {
  const { clone, head, read } = enrolledHome(t, undefined, { merging: true });
  const project = ['--project=enrolled', `--clone=${clone}`];
  const queue = await read(project);
  assert.equal(queue.code, 0, queue.errors.join('\n'));
  const merge = JSON.parse(queue.stdout).items.find((entry) => entry.card === 27);
  // The merge as the panel drew it, complete at its worktree's head, so the relay fails only where its route does.
  assert.deepEqual({ category: merge?.category, missing: merge?.missing, head: merge?.head }, { category: 'merge', missing: undefined, head }, JSON.stringify(merge));
  const identity = createHash('sha1').update(`blob ${Buffer.byteLength(ENROLLED_WRITE_UP)}\0${ENROLLED_WRITE_UP}`).digest('hex');

  const { sends, relay } = relayer();
  const relayed = await read(['relay', '--card=27', `--version=${merge.version}`, '--reply=yes', ...project], relay);
  assert.deepEqual({ code: relayed.code, errors: relayed.errors, lines: ownerLines(relayed.stdout), sends, writes: writesOf(relayed.reads) }, {
    code: 0, errors: [], lines: ['owner-queue: card #27: answer sent to the coordinator'],
    sends: [`Queue panel answer for card #27 of enrolled: job/27 at ${head} ${identity}: yes`], writes: [],
  });
  assert.deepEqual(readSources(relayed.reads), { boards: [`organization:${ENROLLED_OWNER}#${ENROLLED_PROJECT}`], repositories: [ENROLLED_REPOSITORY] });
  assert.deepEqual(relayed.reads.filter((call) => call.join(' ').includes(BOARD_OWNER)), [], 'no read names the Home\'s own board or repository');
});

// new behaviour: card #393 claim E. Oracle: the plan's writer given --project with --clone, whose open pull request read,
// status read and status write all name the enrolled repository and never the Home's own; a --pull naming another
// repository's pull request is refused with nothing written. Card #541 moves the open pull request read to the GraphQL
// read naming the repository's owner and name, the write-up saved and published alike.
test("ANTI-REGRESSION: approve-deferral given --project with --clone approves only in the enrolled project's repository", (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const { clone, head, wire, answerPullAt } = enrolledHome(t, copied.root, { approving: true });
  const [enrolledOwner, enrolledName] = ENROLLED_REPOSITORY.split('/');
  const statusWrites = (reads) => reads.filter((args) => args[0] === 'api' && String(args[1]).includes('/statuses/'));
  const approve = (pull) => ['approve-deferral', '--card=27', `--head=${head}`, `--review=${ENROLLED_REVIEW}`, `--pull=${pull}`, '--project=enrolled', `--clone=${clone}`];

  const approved = wire(approve(ENROLLED_PULL_URL));
  assert.deepEqual({ code: approved.code, stderr: approved.stderr, lines: ownerLines(approved.stdout) },
    { code: 0, stderr: '', lines: [`owner-queue: card 27: deferral approved at ${head}`] }, 'E: the enrolled approval exits 0 and says it approved');
  assert.deepEqual(statusWrites(approved.reads), [['api', `repos/${ENROLLED_REPOSITORY}/statuses/${head}`, '-f', 'state=success', '-f', 'context=fabraik/owner-deferral',
    '-f', `description=Owner approved 1 deferred finding at review ${ENROLLED_REVIEW}`, '-f', `target_url=${ENROLLED_PULL_URL}`]], 'E: the one write names the enrolled repository, the review and the pull request shown');
  assert.deepEqual(approved.reads.filter((args) => args.join(' ').includes(BOARD_OWNER)), [], 'E: no call names the Home\'s own repository');
  assert.equal(approved.reads.some((args) => args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => arg.startsWith('query=') && /\bpullRequests\(/.test(arg))
    && args.includes(`owner=${enrolledOwner}`) && args.includes(`name=${enrolledName}`)), true, 'E: the open pull request read names the enrolled repository');

  const other = wire(approve(`https://github.com/${BOARD_SLUG}/pull/9`));
  assert.deepEqual({ code: other.code, writes: statusWrites(other.reads) }, { code: 1, writes: [] }, 'E: another repository\'s pull request is refused with nothing written');

  // Card #541 review repair pass 3: enrollment verifies the clone's origin on github.com, so the enrolled pull request
  // answered on another host is malformed, given as `--pull` too, and nothing is written.
  const elsewhere = `https://gh.example.test/${ENROLLED_REPOSITORY}/pull/9`;
  answerPullAt(elsewhere);
  const hosted = wire(approve(elsewhere));
  assert.deepEqual({ code: hosted.code, stderr: hosted.stderr, writes: statusWrites(hosted.reads) },
    { code: 1, stderr: 'owner-queue: the pull request of job/27 is malformed\n', writes: [] }, 'the enrolled pull request on another host is refused with nothing written');
});

// new behaviour: card #296, owner decision 2. Oracle: the plan's refusal of a pick for an enrolled project, exit 1 with
// the cause `pick an enrolled project's proposal in chat`, on a weekly retro whose proposal 1 is unpicked so that only the
// project refuses it, and no write.
test('home owner queue: pick on an enrolled project is refused before any write', async (t) => {
  const { clone, read } = enrolledHome(t);
  const project = ['--project=enrolled', `--clone=${clone}`];
  const queue = await read(project);
  assert.equal(queue.code, 0, queue.errors.join('\n'));
  const retro = JSON.parse(queue.stdout).items.find((entry) => entry.card === ENROLLED_RETRO);
  assert.equal(retro?.proposals?.some(({ n, card: picked }) => n === 1 && picked === undefined), true, JSON.stringify(retro));

  const picked = await read(['act', `--card=${ENROLLED_RETRO}`, '--action=pick', `--version=${retro.version}`, '--proposal=1', ...project]);
  assert.deepEqual({ code: picked.code, stdout: picked.stdout, lines: picked.errors.length, writes: writesOf(picked.reads) },
    { code: 1, stdout: '', lines: 1, writes: [] }, picked.errors.join('\n'));
  assert.match(picked.errors[0], /^owner-queue: .*pick an enrolled project's proposal in chat$/);
});

// new behaviour: card #249, the positive wire. Oracle: the literal title of card 27 on the enrolled board, which only a
// read of that board prints; the Home's own board holds a card 27 of another title.
test('home owner queue: the real command run from a Home reads a script-free enrolled clone from its own board', (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const { clone, wire } = enrolledHome(t, copied.root);
  assert.equal(existsSync(join(clone, 'scripts')), false, 'the enrolled clone holds no scripts');
  const collected = wire(['--project=enrolled', `--clone=${clone}`]);
  assert.equal(collected.code, 0, collected.stderr);
  assert.ok(collected.stdout.includes(ENROLLED_TITLE), collected.stdout);
  assert.equal(collected.stdout.includes(HOME_BOARD_TITLE), false, 'the Home\'s own board was read');
  assert.deepEqual(readSources(collected.reads).boards, [`organization:${ENROLLED_OWNER}#${ENROLLED_PROJECT}`]);
});

// new behaviour: #736 and the installed release record in INSTALL-RELEASE-REFERENCE.md.
test("ANTI-REGRESSION: Decisions uses the enrolled project's governing release", async (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const { home, clone, wire } = enrolledHome(t, copied.root);
  const manifest = (release) => JSON.stringify({ canonical: 'example/workflow', entries: [], release });
  const file = (root) => join(root, '.agents', 'factory-manifest.json');
  const args = ['--project=enrolled', `--clone=${clone}`];
  writeFileSync(file(home), manifest(RELEASE));
  const read = wire(args);
  assert.equal(read.code, 0, read.stderr);
  const enrolled = JSON.parse(read.stdout);
  assert.equal(enrolled.release, 'v1.0.0');

  const panel = releasedHome(t, [home]);
  const decisions = async (document) => {
    await refresh({
      home: panel.home,
      runRoster: () => ({ format: 1, projects: [{ name: 'enrolled', path: clone }] }),
      runCollector: (repository) => repository === clone ? document : collectorDocument({}),
    });
    const { problems, items } = panel.cache();
    assert.ok(items.some((item) => item.repository === clone), JSON.stringify(problems));
    return problems.filter((line) => line.startsWith('enrolled: ') && line.includes('release'));
  };
  assert.deepEqual(await decisions(enrolled), []);

  const privateText = 'PRIVATE';
  const malformed = (message) => {
    assert.match(message, /manifest/i);
    assert.match(message, /invalid|malformed|not valid|cannot|could not|unreadable|corrupt|failed|bad/i);
    assert.ok(!message.includes(privateText));
  };
  writeFileSync(file(home), privateText);
  const refused = wire(args);
  assert.equal(refused.code, 1);
  assert.equal(refused.stdout, '');
  malformed(refused.stderr);

  const collected = async (local, governing, standalone = false) => {
    const model = actModel();
    if (local !== undefined) model.files[file(ROOT)] = local;
    if (governing !== undefined) model.files[file(home)] = governing;
    return collect({ ...modelReaders(model), executor: actExec(model).exec, login: 'owner', ...(!standalone && { home }) });
  };
  const newer = await collected(undefined, manifest({ ...RELEASE, tag: 'v1.1.0' }));
  assert.equal(newer.release, 'v1.1.0');
  assert.match((await decisions(newer)).join('\n'), /enrolled: reports release v1\.1\.0, newer than this panel's release v1\.0\.0/);
  const local = manifest({ ...RELEASE, tag: 'v0.9.0' });
  assert.equal((await collected(local, manifest(RELEASE))).release, 'v0.9.0');

  const missing = 'enrolled: its release is missing or is not a release tag, so the panel cannot tell whether it is newer than its own v1.0.0';
  for (const governing of [undefined, manifest(undefined), manifest({ ...RELEASE, digest: 'bad' })]) {
    const document = await collected(undefined, governing);
    assert.equal(document.release, null);
    assert.deepEqual(await decisions(document), [missing]);
  }
  assert.equal((await collected(undefined, manifest(RELEASE), true)).release, null);
  for (const receipt of [undefined, { ...RELEASE, extra: 1 }, { ...RELEASE, id: 0 }, { ...RELEASE, assetId: 2 ** 53 },
    { ...RELEASE, digest: 'bad' }, { ...RELEASE, tag: 'latest' }, { ...RELEASE, tag: `v1.0.${'9'.repeat(60)}` }]) {
    assert.equal((await collected(manifest(receipt), manifest(RELEASE))).release, null, JSON.stringify(receipt));
  }
  for (const bad of [privateText, JSON.stringify({ canonical: privateText, release: RELEASE })]) {
    for (const result of [() => collected(bad, manifest(RELEASE)), () => collected(undefined, bad), () => collected(bad, undefined, true)]) {
      await assert.rejects(result, (error) => {
        assert.ok(error instanceof Error);
        malformed(error.message);
        return true;
      });
    }
  }
});

// new behaviour: card #249, the negative wire. Oracle: the plan's refusal of a clone whose origin is not the entry's
// repository, exit 1 with its cause before any board read.
test('home owner queue: the real command refuses an enrolled clone whose origin names another repository, before any board read', (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const { clone, wire } = enrolledHome(t, copied.root);
  realGit(clone, 'remote', 'set-url', 'origin', 'https://github.com/listed-owner/listed.git');
  const refused = wire(['--project=enrolled', `--clone=${clone}`]);
  assert.equal(refused.code, 1, refused.stderr);
  assert.equal(refused.stdout, '');
  assert.match(refused.stderr, /^owner-queue: .*listed-owner\/listed/);
  assert.match(refused.stderr, /enrolled-owner\/enrolled/);
  assert.deepEqual(refused.reads, []);
});

// The ownership evidence reads among `gh` calls: the repository view and the card read that names the signed-in viewer.
const ownershipReads = (/** @type {string[][]} */ requests) => requests.filter((args) => (args[0] === 'repo' && args[1] === 'view')
  || (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => arg.startsWith('query=') && arg.includes('viewer'))));

// new behaviour: card #326. The panel's refresh never shows notification evidence, so a collection asked to omit it
// reads none. Oracle: the plan's S3 design; the default collection over the same board proves the fixture reads it.
test('a collection asked to omit notifications reads no ownership evidence and carries no notifications field', async () => {
  const collected = async (extra) => {
    const model = actModel();
    model.cards = { 23: model.cards[23] };
    const { exec } = actExec(model);
    const requests = [];
    const executor = (args) => {
      requests.push(args);
      return exec(args);
    };
    const document = await collect({ ...modelReaders(model), login: 'owner', hostname: HOST, executor, ...extra });
    return { document, requests };
  };

  const kept = await collected({});
  assert.ok(kept.document.notifications, 'the default collection carries notifications');
  assert.ok(ownershipReads(kept.requests).length > 0, 'the fixture reads ownership evidence by default');

  const omitted = await collected({ notifications: false });
  assert.equal('notifications' in omitted.document, false);
  assert.deepEqual(ownershipReads(omitted.requests), []);
});

// new behaviour: card #326. An environment value an older or newer panel could not mean is refused, never guessed.
test('the collector refuses an unknown notifications setting before any read', (t) => {
  const recording = installFakeGh('owner-queue-notifications-', `
require('node:fs').appendFileSync(process.env.QUEUE_CALLS, process.argv.slice(2).join(' ') + '\\n');
process.stderr.write('fake gh: offline'); process.exitCode = 1;`);
  t.after(() => recording.cleanup());
  const calls = recording.newCallsFile();
  const refused = spawnSync(process.execPath, [toolkit.script('owner-queue.mjs')], {
    cwd: toolkit.root, encoding: 'utf8', timeout: 30_000,
    env: recording.env({ FABRAIK_QUEUE_NOTIFICATIONS: 'bogus', QUEUE_CALLS: calls }),
  });
  assert.equal(refused.status, 2, refused.stderr);
  assert.ok(refused.stderr.includes('FABRAIK_QUEUE_NOTIFICATIONS'), refused.stderr);
  assert.equal(refused.stdout, '');
  assert.equal(existsSync(calls), false, 'no gh call was made');
});

// new behaviour: card #326, review repair R4. Oracle: the plan's S3 design, where the setting steers only queue document
// collection: the Home's roster read and a merge report collect no queue document, so they run as with the setting unset.
test("the collector's other commands ignore the notifications setting", async (t) => {
  const { clone, read } = enrolledHome(t);
  const saved = process.env.FABRAIK_QUEUE_NOTIFICATIONS;
  process.env.FABRAIK_QUEUE_NOTIFICATIONS = 'bogus';
  let listed;
  let reported;
  try {
    listed = await read(['--projects']);
    reported = await read(['report', `--sha=${MERGE}`, '--project=enrolled', `--clone=${clone}`]);
  } finally {
    if (saved === undefined) delete process.env.FABRAIK_QUEUE_NOTIFICATIONS;
    else process.env.FABRAIK_QUEUE_NOTIFICATIONS = saved;
  }

  assert.deepEqual([listed, reported].map(({ code, errors }) => ({ code, errors })), [{ code: 0, errors: [] }, { code: 0, errors: [] }]);
  assert.deepEqual(JSON.parse(listed.stdout), { format: 1, projects: [{ name: 'enrolled', path: clone }] });
});

// The fake `gh` of the collector command's opening reads. It records each call's arguments in OPENING_CALLS, answers the
// account read, the project listing, both issue walks and the card details from OPENING_REPLIES, and fails every other
// call as an offline `gh` does. Where OPENING_MARKERS names a folder, each opening read, the account read, the listing
// and the open issue walk, leaves its marker there, waits until all three markers exist and records whether it saw them
// all. One that has waited 10 s leaves `gave-up`, so the rest stop waiting too and a command that makes them one at a
// time ends at the test's assertion instead of hanging.
const OPENING_GH = String.raw`
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const call = args.join(' ');
const query = args.find((arg) => arg.startsWith('query=')) || '';
appendFileSync(process.env.OPENING_CALLS, JSON.stringify(args) + '\n');
const replies = JSON.parse(readFileSync(process.env.OPENING_REPLIES, 'utf8'));
const listing = /\bprojectV2\(number:/.test(query) && /\bitems\(first:/.test(query);
const walk = /\bissues\(/.test(query);
const opening = call === 'api user --jq .login' ? 'identity' : listing ? 'listing' : walk && !/filterBy:/.test(query) ? 'openIssues' : null;
const markers = process.env.OPENING_MARKERS;
if (markers && opening) {
  const all = () => ['identity', 'listing', 'openIssues'].every((name) => existsSync(join(markers, name)));
  writeFileSync(join(markers, opening), '');
  const tick = new Int32Array(new SharedArrayBuffer(4));
  const ends = Date.now() + 10000;
  while (!all() && !existsSync(join(markers, 'gave-up'))) {
    if (Date.now() > ends) writeFileSync(join(markers, 'gave-up'), opening);
    else Atomics.wait(tick, 0, 0, 10);
  }
  appendFileSync(join(markers, 'seen'), JSON.stringify({ opening, all: all() }) + '\n');
}
let reply;
if (opening === 'identity') reply = 'owner\n';
else if (/\bpullRequests\(/.test(query) && query.includes('$endCursor')) reply = '${NO_PULLS}';
else if (listing) reply = JSON.stringify(replies.board);
else if (walk) reply = JSON.stringify(replies.issues);
else if (query.includes('CardDetails')) reply = JSON.stringify(replies.details);
if (reply === undefined) {
  process.stderr.write('fake gh: offline');
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// The toolkit copy's collector command run from its root against OPENING_GH, over a board whose one card, 61, holds a
// question this machine's job asked. `run(extra, removed)` runs it with `extra` added to and `removed` taken from its
// environment, and gives its exit status, what it printed and every `gh` call it made.
function openingCommand(t) {
  const fake = installFakeGh('owner-queue-opening-', OPENING_GH);
  t.after(() => fake.cleanup());
  const replies = join(dirname(fake.newCallsFile()), 'replies.json');
  writeFileSync(replies, JSON.stringify({
    board: [leanBoardPage([card(61, 'A held question', 'Backlog')])],
    issues: [issuesPage([])],
    details: { data: { repository: { i61: detail(61, 'Scope of card 61.', [`Claim: ${hostname()}, Claude Code, 2026-11-02T09:00Z`,
      `Needs owner: Which colour? Job: job/61 on ${hostname()}.`]) } } },
  }));
  const run = (extra = {}, removed = []) => {
    const calls = fake.newCallsFile();
    const done = spawnSync(process.execPath, [toolkit.script('owner-queue.mjs')], {
      cwd: toolkit.root, encoding: 'utf8', timeout: 30_000, env: fake.env({ OPENING_REPLIES: replies, OPENING_CALLS: calls, ...extra }, removed),
    });
    const made = existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
    return { status: done.status, stdout: done.stdout, stderr: done.stderr, calls: made };
  };
  return { run };
}

// new behaviour: card #326, review repair R5. Oracle: card AC1, that the account identity, the project listing and the
// open issue walk are read together. The real command's own `gh` calls are observed: each opening read waits until the
// other two have started, so each sees all three only where the command has them in flight at once.
test('the collector command starts its opening GitHub reads together', (t) => {
  const markers = realpathSync(mkdtempSync(join(tmpdir(), 'owner-queue-opening-markers-')));
  t.after(() => rmSync(markers, { recursive: true, force: true }));

  const done = openingCommand(t).run({ OPENING_MARKERS: markers }, ['FABRAIK_QUEUE_NOTIFICATIONS']);

  assert.equal(done.status, 0, done.stderr);
  const seen = readFileSync(join(markers, 'seen'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    .sort((a, b) => a.opening.localeCompare(b.opening));
  assert.deepEqual(seen, [{ opening: 'identity', all: true }, { opening: 'listing', all: true }, { opening: 'openIssues', all: true }]);
});

// new behaviour: card #326, review repair R6. Oracle: the plan's S3 design, the positive wire of the setting: `omit`
// reaches the collection through the real command. The default run over the same board proves the fixture reads
// ownership evidence and prints it.
test('the collector command asked to omit notifications prints no notifications field and reads no ownership evidence', (t) => {
  const command = openingCommand(t);

  const kept = command.run({}, ['FABRAIK_QUEUE_NOTIFICATIONS']);
  assert.equal(kept.status, 0, kept.stderr);
  assert.ok('notifications' in JSON.parse(kept.stdout), 'the default collection prints notifications');
  assert.ok(ownershipReads(kept.calls).length > 0, 'the fixture reads ownership evidence by default');

  const omitted = command.run({ FABRAIK_QUEUE_NOTIFICATIONS: 'omit' });
  assert.equal(omitted.status, 0, omitted.stderr);
  assert.equal('notifications' in JSON.parse(omitted.stdout), false);
  assert.deepEqual(ownershipReads(omitted.calls), []);
});

// Card 27's job in an enrolled Home (`enrolledHome`), for the proof read: job/27 starts at the clone's fetched main,
// `base`, and the Home has the fetched main a Home job's worklog is found by. `change(files)` puts job/27 back on `base`,
// commits `files` there and returns that head. `save(head, body)` saves the write-up `body` and two screenshots in the
// Home's worklog for `head` and returns the identity real git gives them, body.md first and then the screenshots in
// numeric order. `args(head, identity)` is the script's `proof` call.
function proofJob(t, root) {
  const made = enrolledHome(t, root, { merging: true });
  const { home, clone, worktree, head: base } = made;
  const reviewOf = (head) => join(home, '.claude', 'worklog', 'enrolled', `job_27-review-${head}`);
  const change = (files) => {
    realGit(worktree, 'reset', '-q', '--hard', base);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(worktree, name), text);
    realGit(worktree, 'add', '--all');
    realGit(worktree, 'commit', '-q', '-m', 'work');
    return realGit(worktree, 'rev-parse', 'HEAD');
  };
  const save = (head, body) => {
    const saved = [['body.md', body], ['screenshot-2.png', 'the second screenshot'], ['screenshot-10.png', 'the tenth screenshot']];
    mkdirSync(reviewOf(head), { recursive: true });
    for (const [name, text] of saved) writeFileSync(join(reviewOf(head), name), text);
    return realGit(worktree, 'hash-object', '--no-filters', '--', ...saved.map(([name]) => join(reviewOf(head), name))).split('\n').join(',');
  };
  const args = (head, identity) => ['proof', '--card=27', `--head=${head}`, `--identity=${identity}`, '--project=enrolled', `--clone=${clone}`];
  return { ...made, base, reviewOf, change, save, args };
}

// A clear write-up whose Test receipts block holds `lines`.
const receiptedWriteUp = (lines) => writeUp('Card 27 is proven.', 'No visual change.',
  `<details>\n<summary>Test receipts</summary>\n\n${lines.join('\n')}\n\n</details>\n`);
const RECEIPT_LINES = ['- receipt one<!-- never shown -->', '- receipt two'];
const SHOWN_RECEIPTS = { text: '- receipt one\n- receipt two', lines: 2, shown: 2 };

// The lines of the diff from `base` to `head` as the test's own git prints it, by the plan's fixed command.
const diffLines = (worktree, base, head) => {
  const done = spawnSync('git', ['-C', worktree, '--no-replace-objects', 'diff', '--patch-with-stat', '--no-color', '--no-ext-diff',
    '--no-textconv', '--submodule=short', '--ignore-submodules=none', base, head], { encoding: 'utf8', env: gitEnvironment(), maxBuffer: 64 * 1024 * 1024 });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.replace(/\n$/, '').split('\n');
};

// The part that shows the first `shown` of `lines`.
const partOf = (lines, shown = lines.length) => ({ text: lines.slice(0, shown).join('\n'), lines: lines.length, shown });

// new behaviour: card #414 claim 3.1. Oracle: the plan's Exact shapes, the write-up and files the test writes, and the
// test's own `git diff` and `git hash-object --no-filters`.
test('the proof read gives the test receipts and the diff of the version named, and refuses another head or write-up', async (t) => {
  const { clone, worktree, base, reviewOf, change, save, args, read } = proofJob(t);
  const head = change({ 'notes.txt': 'first note\nsecond note\n' });
  const body = receiptedWriteUp(RECEIPT_LINES);
  const identity = save(head, body);
  const proof = async (at, named) => {
    const done = await read(args(at, named));
    assert.deepEqual(done.calls, [], 'the proof read makes no GitHub call');
    return done;
  };
  const printed = async (at, named) => {
    const done = await proof(at, named);
    assert.deepEqual({ code: done.code, errors: done.errors }, { code: 0, errors: [] });
    return JSON.parse(done.stdout);
  };

  const first = await read(args(head, identity));
  assert.equal(first.code, 0, first.errors.join('\n'));
  assert.deepEqual(first.calls, [], 'the proof read makes no GitHub call');
  const patch = diffLines(worktree, base, head);
  assert.ok(patch.includes('+second note'), patch.join('\n'));
  assert.deepEqual({ errors: first.errors, document: JSON.parse(first.stdout) },
    { errors: [], document: { format: 1, receipts: SHOWN_RECEIPTS, diff: partOf(patch) } });

  // A commit whose own `.gitmodules` asks git to leave its submodule's change out of a diff.
  realGit(worktree, 'reset', '-q', '--hard', base);
  writeFileSync(join(worktree, '.gitmodules'), '[submodule "lib"]\n\tpath = lib\n\turl = ./lib\n\tignore = all\n');
  realGit(worktree, 'add', '.gitmodules');
  realGit(worktree, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},lib`);
  realGit(worktree, 'commit', '-q', '-m', 'submodule');
  const linked = realGit(worktree, 'rev-parse', 'HEAD');
  const gitlinkLine = `+Subproject commit ${'1'.repeat(40)}`;
  // The plant is live: the same diff without `--ignore-submodules=none` leaves the line out.
  assert.ok(!realGit(worktree, '--no-replace-objects', 'diff', '--patch-with-stat', '--no-color', '--no-ext-diff', '--no-textconv',
    '--submodule=short', base, linked).split('\n').includes(gitlinkLine));
  const { diff } = await printed(linked, save(linked, body));
  assert.ok(diff.text?.split('\n').includes(gitlinkLine), diff.text);
  assert.deepEqual(diff, partOf(diffLines(worktree, base, linked)));
  realGit(clone, 'config', 'diff.submodule', 'log');
  // The plant is live: the same diff without `--submodule=short` leaves the line out.
  assert.ok(!realGit(worktree, '--no-replace-objects', 'diff', '--patch-with-stat', '--no-color', '--no-ext-diff', '--no-textconv',
    '--ignore-submodules=none', base, linked).split('\n').includes(gitlinkLine));
  assert.deepEqual((await printed(linked, save(linked, body))).diff, partOf(diffLines(worktree, base, linked)), 'the short gitlink form');
  realGit(clone, 'config', '--unset', 'diff.submodule');
  realGit(worktree, 'reset', '-q', '--hard', head);

  // A replace ref on the head commit, which a diff that reads replacement objects shows in its place.
  assert.equal(save(head, body), identity);
  writeFileSync(join(worktree, 'notes.txt'), 'replaced note\n');
  realGit(worktree, 'add', 'notes.txt');
  const otherTree = realGit(worktree, 'write-tree');
  realGit(worktree, 'reset', '-q', '--hard', head);
  realGit(clone, 'replace', head, realGit(clone, 'commit-tree', otherTree, '-p', base, '-m', 'replacement'));
  assert.ok(realGit(worktree, 'diff', base, head).includes('+replaced note'), 'the plant is live');
  assert.deepEqual((await printed(head, identity)).diff, partOf(patch), 'a replaced head');
  realGit(clone, 'replace', '-d', head);

  // A replace ref on main's side that would make the head itself the merge base.
  const main = realGit(clone, 'commit-tree', `${base}^{tree}`, '-p', base, '-m', 'main moved on');
  realGit(clone, 'update-ref', 'refs/remotes/origin/main', main);
  realGit(clone, 'replace', main, realGit(clone, 'commit-tree', `${base}^{tree}`, '-p', head, '-m', 'replacement'));
  assert.equal(realGit(worktree, 'merge-base', '--all', 'refs/remotes/origin/main', head), head, 'the plant is live');
  assert.deepEqual((await printed(head, identity)).diff, partOf(patch), 'a replaced commit of main');
  realGit(clone, 'replace', '-d', main);
  realGit(clone, 'update-ref', 'refs/remotes/origin/main', base);

  const refused = async (name, at, named) => {
    const done = await proof(at, named);
    assert.deepEqual({ code: done.code, stdout: done.stdout, errors: done.errors },
      { code: 1, stdout: '', errors: ['owner-queue: job/27 is not at the version named: refresh the queue'] }, name);
  };
  // The same write-up saved for main's commit, so only the worktree's head differs.
  assert.equal(save(base, body), identity);
  await refused('another head', base, identity);
  await refused('another identity', head, `${identity.slice(0, -40)}${'f'.repeat(40)}`);
  writeFileSync(join(reviewOf(head), 'body.md'), `${body}\nOne more line.\n`);
  await refused('a write-up changed after its identity was taken', head, identity);

  const unreceipted = save(head, writeUp('Card 27 is proven.', 'No visual change.', ''));
  assert.deepEqual(await printed(head, unreceipted),
    { format: 1, receipts: { unread: 'the saved write-up has no test receipts' }, diff: partOf(patch) });
  const emptied = save(head, receiptedWriteUp([]));
  assert.deepEqual(await printed(head, emptied),
    { format: 1, receipts: { unread: 'the saved write-up has no test receipts' }, diff: partOf(patch) }, 'an empty receipts block');

  const noCommonCommit = { format: 1, receipts: SHOWN_RECEIPTS, diff: { unread: 'its branch and main have no single common commit' } };
  // A commit of the empty tree with no parent, which shares no history with job/27.
  realGit(clone, 'update-ref', 'refs/remotes/origin/main', realGit(clone, 'commit-tree', realGit(clone, 'write-tree'), '-m', 'unrelated'));
  assert.deepEqual(await printed(head, save(head, body)), noCommonCommit, 'no merge base');

  // A criss-cross: each side merges the other's parent, so the two have both as merge bases.
  const tree = realGit(worktree, 'rev-parse', `${head}^{tree}`);
  const commitOf = (message, ...parents) => realGit(worktree, 'commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent]), '-m', message);
  const left = commitOf('left', base);
  const right = commitOf('right', base);
  const ours = commitOf('ours', left, right);
  realGit(worktree, 'reset', '-q', '--hard', ours);
  realGit(clone, 'update-ref', 'refs/remotes/origin/main', commitOf('theirs', right, left));
  assert.equal(realGit(worktree, 'merge-base', '--all', 'refs/remotes/origin/main', ours).split('\n').length, 2);
  assert.deepEqual(await printed(ours, save(ours, body)), noCommonCommit, 'several merge bases');

  const usage = 'usage: node scripts/owner-queue.mjs proof --card=<n> --head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...] [--project=<name> --clone=<path>]';
  const id = 'a'.repeat(40);
  const enrolled = ['--project=enrolled', `--clone=${clone}`];
  const shape = ({ card: number = '27', at = id, named = id } = {}) => [`--card=${number}`, `--head=${at}`, `--identity=${named}`];
  for (const [name, operands] of /** @type {[string, string[]][]} */ ([
    ['a short head', [...shape({ at: id.slice(1) }), ...enrolled]],
    ['an uppercase head', [...shape({ at: id.toUpperCase() }), ...enrolled]],
    ['a long head', [...shape({ at: `${id}a` }), ...enrolled]],
    ['an empty identity', [...shape({ named: '' }), ...enrolled]],
    ['a short identity', [...shape({ named: id.slice(1) }), ...enrolled]],
    ['a trailing comma', [...shape({ named: `${id},` }), ...enrolled]],
    ['card 0', [...shape({ card: '0' }), ...enrolled]],
    ['no card', [...shape().slice(1), ...enrolled]],
    ['no head', [shape()[0], shape()[2], ...enrolled]],
    ['no identity', [...shape().slice(0, 2), ...enrolled]],
    ['an extra operand', [...shape(), ...enrolled, 'extra']],
    ['--project without --clone', [...shape(), enrolled[0]]],
  ])) {
    const done = await read(['proof', ...operands]);
    assert.deepEqual({ code: done.code, stdout: done.stdout, errors: done.errors, calls: done.calls, git: done.gitTrace },
      { code: 2, stdout: '', errors: [usage], calls: [], git: '' }, name);
  }
});

// new behaviour: card #414, owner-chosen last repair R2. Oracle: the Test receipts block of
// `.github/pull_request_template.md`. The rows of final review repair F2 are existing behaviour. The indented rows are new
// behaviour of the owner-chosen final repair N2: the template's three tags start their lines.
test('the test receipts are the one block the template writes, and a write-up that leaves them in doubt says so', () => {
  const quoted = 'The `<summary>Test receipts</summary>` block holds them.';
  const summary = (text) => `## Summary\n\n${text}\n\n`;
  const block = (title, lines) => `<details>\n<summary>${title}</summary>\n\n${lines}\n\n</details>\n`;
  const none = { unread: 'the saved write-up has no test receipts' };
  const doubtful = { unread: "the saved write-up's test receipts cannot be told from its other text" };
  const unblocked = writeUp('Card 27 is proven.', 'No visual change.', block('Construction claims', '- a claim'));
  const headed = ['- receipt one', '## not a new section', '- receipt two'];
  // A write-up whose Evidence section holds `text` where the receipts block goes.
  const holding = (text) => writeUp('Card 27 is proven.', 'No visual change.', text);
  const real = block('Test receipts', RECEIPT_LINES.join('\n'));
  const example = `\`\`\`md\n${block('Test receipts', '- an example receipt')}\`\`\`\n\n`;
  const logged = ['```', '## a heading in a log', '</details>', '```', '- receipt two'];
  const tag = '<summary>Test receipts</summary>';
  /** @type {[string, string, object][]} */
  const rows = [
    ['a Summary line quoting the tag', summary(quoted) + receiptedWriteUp(RECEIPT_LINES), SHOWN_RECEIPTS],
    ['an Evidence line quoting the tag', writeUp('Card 27 is proven.', quoted, real), SHOWN_RECEIPTS],
    ['a block in an earlier section', summary(block('Test receipts', '- an earlier receipt')) + receiptedWriteUp(RECEIPT_LINES), SHOWN_RECEIPTS],
    ['a receipt line that begins ##', receiptedWriteUp(headed), partOf(headed)],
    ['a Summary line quoting the tag over no receipts block', summary(quoted) + unblocked, none],
    ['an Evidence line quoting the tag over no receipts block',
      writeUp('Card 27 is proven.', quoted, block('Construction claims', '- a claim')), none],
    ['a fenced example above the block', holding(example + real), SHOWN_RECEIPTS],
    ['a fenced example and no block', holding(example), none],
    ['a fenced heading above the block', holding(`\`\`\`\n## Example\n\`\`\`\n\n${real}`), SHOWN_RECEIPTS],
    ['a fenced log inside the block', receiptedWriteUp(logged), partOf(logged)],
    ['two blocks', holding(real + real), doubtful],
    ['words after the tag', holding(`<details>\n${tag} (raw)\n\n- receipt one\n\n</details>\n`), doubtful],
    ['the tag on the line of its details tag', holding(`<details>${tag}\n\n- receipt one\n\n</details>\n`), doubtful],
    ['words between the details tag and the tag', holding(`<details>\nThe receipts follow.\n${tag}\n\n- receipt one\n\n</details>\n`), doubtful],
    ['another details block before the close', receiptedWriteUp(['<details>', '- receipt one', '</details>']), doubtful],
    ['a close tag after words', holding(`<details>\n${tag}\n\n- receipt one </details>\n`), doubtful],
    ['no close tag', holding(`<details>\n${tag}\n\n- receipt one\n`), doubtful],
    ['the whole block indented as an example', holding(real.replace(/^(?=.)/gm, '    ')), doubtful],
    ['only the details line indented', holding(real.replace('<details>', '    <details>')), doubtful],
    ['only the tag line indented', holding(real.replace(tag, `    ${tag}`)), doubtful],
    ['only the close line indented', holding(real.replace('</details>', '    </details>')), doubtful],
    ['spaces after each tag', holding(real.replace(/^<.*>$/gm, '$&  ')), SHOWN_RECEIPTS],
  ];
  const drawn = rows.map(([why, text]) => [why, testReceipts(text)]);
  assert.deepEqual(drawn, rows.map(([why, , receipts]) => [why, receipts]));
});

// new behaviour: card #414 claim 3.2. Oracle: the plan's fixed `git diff` flags, the marker each planted program writes,
// and the test's own `git diff` of the content it wrote.
test('ANTI-REGRESSION: the proof diff runs no external diff or text conversion a repository configures', (t) => {
  const copied = copyOwnerQueueToolkit();
  t.after(() => copied.cleanup());
  const { clone, worktree, base, change, save, args, wire } = proofJob(t, copied.root);
  const planted = mkdtempSync(join(tmpdir(), 'owner-queue-planted-'));
  t.after(() => rmSync(planted, { recursive: true, force: true }));
  // Git runs each program through a shell, which reads a path written with `/` on every platform.
  const shellPath = (name) => join(planted, name).replaceAll('\\', '/');
  writeFileSync(join(planted, 'external.sh'), `: > '${shellPath('external-ran')}'\n`);
  writeFileSync(join(planted, 'textconv.sh'), `: > '${shellPath('textconv-ran')}'\ncat "$1"\n`);
  realGit(clone, 'config', 'diff.external', `sh '${shellPath('external.sh')}'`);
  realGit(clone, 'config', 'diff.planted.textconv', `sh '${shellPath('textconv.sh')}'`);
  mkdirSync(join(clone, '.git', 'info'), { recursive: true });
  writeFileSync(join(clone, '.git', 'info', 'attributes'), '*.conv diff=planted\n');
  const head = change({ 'big.txt': `${'y'.repeat(49)}\n`.repeat(40_000), 'planted.conv': 'converted\n' });
  const identity = save(head, receiptedWriteUp(RECEIPT_LINES));

  const markers = () => ['external-ran', 'textconv-ran'].filter((name) => existsSync(join(planted, name)));
  // The plant is live. An external diff takes the place of the text conversion, so the second run turns it off.
  realGit(worktree, 'diff', base, head);
  assert.deepEqual(markers(), ['external-ran']);
  realGit(worktree, 'diff', '--no-ext-diff', base, head, '--', 'planted.conv');
  assert.deepEqual(markers(), ['external-ran', 'textconv-ran']);
  for (const name of markers()) rmSync(join(planted, name));

  const done = wire(args(head, identity));
  assert.equal(done.code, 0, done.stderr);
  assert.deepEqual(markers(), [], 'the proof read ran no configured program');
  const patch = diffLines(worktree, base, head);
  assert.ok(patch.length > 40_000, `${patch.length} lines`);
  const { diff } = JSON.parse(done.stdout);
  assert.ok(diff.text?.includes(`\n+${'y'.repeat(49)}\n`), 'the large file is shown as text');
  assert.deepEqual(diff, partOf(patch, 1500));
});

// new behaviour: card #414 claim 3.3. Oracle: the plan's limits and counting rule, applied to the lines the test wrote
// and to the test's own `git diff`.
test('a diff over the limit is cut and counts all its lines', async (t) => {
  const { worktree, base, change, save, args, read } = proofJob(t);
  const printed = async (head, body) => {
    const done = await read(args(head, save(head, body)));
    assert.equal(done.code, 0, done.errors.join('\n'));
    return JSON.parse(done.stdout);
  };
  // How many whole leading lines, joined by a newline, fit 200 KB of UTF-8.
  const fitting = (lines) => {
    let bytes = -1;
    const over = lines.findIndex((line) => (bytes += Buffer.byteLength(line) + 1) > 200 * 1024);
    return over === -1 ? lines.length : over;
  };
  const receipted = receiptedWriteUp(RECEIPT_LINES);

  const many = change({ 'short.txt': Array.from({ length: 3000 }, (_, at) => `line ${at}\n`).join('') });
  const shortLines = await printed(many, receipted);
  const manyPatch = diffLines(worktree, base, many);
  assert.ok(manyPatch.length > 3000 && fitting(manyPatch) > 1500, 'only the line limit cuts it');
  assert.deepEqual(shortLines.diff, partOf(manyPatch, 1500), 'the line limit');

  const wide = change({ 'long.txt': `${'é'.repeat(3000)}\n`.repeat(100) });
  const longLines = await printed(wide, receipted);
  const widePatch = diffLines(worktree, base, wide);
  const wideShown = fitting(widePatch);
  assert.ok(wideShown > 0 && wideShown < widePatch.length && widePatch.length < 1500, 'only the byte limit cuts it');
  assert.deepEqual(longLines.diff, partOf(widePatch, wideShown), 'the byte limit');

  const receipts = Array.from({ length: 3000 }, (_, at) => `- receipt ${at} ${'é'.repeat(50)}`);
  const receiptsShown = fitting(receipts);
  assert.ok(receiptsShown > 1500 && receiptsShown < receipts.length, 'receipts have a byte limit and no line limit');
  assert.deepEqual((await printed(wide, receiptedWriteUp(receipts))).receipts, partOf(receipts, receiptsShown), 'the receipts byte limit');

  // 199 lines of 1023 bytes, one of 1024 and the 199 newlines between them are 200 KB to the byte.
  const exact = [...Array.from({ length: 199 }, () => 'r'.repeat(1023)), 's'.repeat(1024)];
  assert.equal(Buffer.byteLength(exact.join('\n')), 200 * 1024);
  assert.deepEqual((await printed(wide, receiptedWriteUp(exact))).receipts, partOf(exact), 'exactly the byte limit');
  const oneOver = [...exact.slice(0, -1), `${exact.at(-1)}s`];
  assert.deepEqual((await printed(wide, receiptedWriteUp(oneOver))).receipts, partOf(oneOver, 199), 'one byte over the limit');

  realGit(worktree, 'reset', '-q', '--hard', base);
  realGit(worktree, 'commit', '-q', '--allow-empty', '-m', 'no change');
  const unchanged = realGit(worktree, 'rev-parse', 'HEAD');
  assert.deepEqual((await printed(unchanged, receipted)).diff, { text: '', lines: 0, shown: 0 }, 'no change from the merge base');

  const huge = change({ 'huge.txt': `${'x'.repeat(999)}\n`.repeat(17_000) });
  assert.deepEqual(await printed(huge, receipted), { format: 1, receipts: SHOWN_RECEIPTS, diff: { unread: 'the diff is over 16 MB' } });
});

// new behaviour: card #414 claim 3.5. Oracle: the plan's claim 3.5, and git's own run of the same diff, which starts the
// upload program a promisor remote names to fetch an object the clone does not hold.
test('ANTI-REGRESSION: the proof diff fetches no missing object from a remote a repository configures', async (t) => {
  const { clone, worktree, base, change, save, args, read } = proofJob(t);
  const planted = mkdtempSync(join(tmpdir(), 'owner-queue-promisor-'));
  t.after(() => rmSync(planted, { recursive: true, force: true }));
  // Git runs the upload program through a shell, which reads a path written with `/` on every platform.
  const shellPath = (name) => join(planted, name).replaceAll('\\', '/');
  writeFileSync(join(planted, 'upload.sh'), `: > '${shellPath('upload-ran')}'\nexit 1\n`);
  const head = change({ 'missing.txt': 'a blob the clone does not hold\n' });
  const identity = save(head, receiptedWriteUp(RECEIPT_LINES));
  const blob = realGit(worktree, 'rev-parse', `${head}:missing.txt`);
  rmSync(join(clone, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
  // Git reads an unchanged checked-out file in place of its loose blob.
  rmSync(join(worktree, 'missing.txt'));
  // A remote of its own name, since `origin` must keep naming the board's repository.
  for (const [key, value] of [
    ['remote.planted.url', shellPath('remote')],
    ['remote.planted.promisor', 'true'],
    ['remote.planted.uploadpack', `sh '${shellPath('upload.sh')}'`],
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'planted'],
  ]) realGit(clone, 'config', key, value);

  const marker = join(planted, 'upload-ran');
  assert.ok(!existsSync(marker), 'the fixture starts no fetch');
  // The plant is live: the same diff, allowed to fetch, starts the upload program.
  spawnSync('git', ['-C', worktree, '--no-replace-objects', 'diff', '--patch-with-stat', '--no-color', '--no-ext-diff',
    '--no-textconv', '--submodule=short', '--ignore-submodules=none', base, head], { encoding: 'utf8', env: gitEnvironment() });
  assert.ok(existsSync(marker), 'git fetches the missing object');
  rmSync(marker);

  const done = await read(args(head, identity));
  assert.deepEqual({ code: done.code, errors: done.errors }, { code: 0, errors: [] });
  const { receipts, diff } = JSON.parse(done.stdout);
  assert.deepEqual(receipts, SHOWN_RECEIPTS);
  assert.deepEqual(Object.keys(diff), ['unread']);
  assert.ok(typeof diff.unread === 'string' && diff.unread !== '', 'the unread diff names its cause');
  assert.ok(!existsSync(marker), 'the proof read started no program to fetch the object');
});

// new behaviour: card #414 claim 3.6. Oracle: the plan's claim 3.6 and Exact shapes, and the diff the same job gives
// before anything is planted, checked against the test's own `git diff`.
test("the proof diff is the named version's whatever the worktree's attributes, the order file or a tag named like fetched main say", async (t) => {
  const { clone, worktree, base, change, save, args, read } = proofJob(t);
  const planted = mkdtempSync(join(tmpdir(), 'owner-queue-order-'));
  t.after(() => rmSync(planted, { recursive: true, force: true }));
  const head = change({ 'a.txt': 'first file\n', 'b.txt': 'second file\n' });
  const identity = save(head, receiptedWriteUp(RECEIPT_LINES));
  const proof = async () => {
    const done = await read(args(head, identity));
    const { receipts, diff } = done.stdout === '' ? {} : JSON.parse(done.stdout);
    return { code: done.code, errors: done.errors, receipts, diff };
  };
  const plain = await proof();
  assert.deepEqual(plain, { code: 0, errors: [], receipts: SHOWN_RECEIPTS, diff: partOf(diffLines(worktree, base, head)) });
  // Git's own diff with none of the protection, so each plant is shown to change it.
  const unprotected = () => spawnSync('git', ['-C', worktree, 'diff', '--patch-with-stat', '--no-color', base, head], { encoding: 'utf8', env: gitEnvironment() });
  const found = {};

  writeFileSync(join(worktree, '.gitattributes'), 'a.txt binary\n');
  assert.match(unprotected().stdout, /^Binary files .*a\.txt differ$/m, 'the attribute is live');
  found.attributes = await proof();
  rmSync(join(worktree, '.gitattributes'));

  // Git reads a path written with `/` on every platform.
  const orderFile = (name) => join(planted, name).replaceAll('\\', '/');
  realGit(clone, 'config', 'diff.orderFile', orderFile('absent'));
  assert.notEqual(unprotected().status, 0, 'the missing order file is live');
  found.missingOrderFile = await proof();
  writeFileSync(join(planted, 'reversed'), 'b.txt\na.txt\n');
  realGit(clone, 'config', 'diff.orderFile', orderFile('reversed'));
  const reordered = unprotected().stdout;
  assert.ok(reordered.indexOf('+second file') < reordered.indexOf('+first file'), 'the reversing order file is live');
  found.reversedOrderFile = await proof();
  realGit(clone, 'config', '--unset', 'diff.orderFile');

  realGit(clone, 'tag', 'refs/remotes/origin/main', head);
  found.tagBesideFetchedMain = await proof();
  realGit(clone, 'update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal(realGit(worktree, 'rev-parse', 'refs/remotes/origin/main'), head, 'the tag is live');
  found.tagWithNoFetchedMain = await proof();

  assert.deepEqual(found, {
    attributes: plain,
    missingOrderFile: plain,
    reversedOrderFile: plain,
    tagBesideFetchedMain: plain,
    tagWithNoFetchedMain: { ...plain, diff: { unread: 'this clone has no fetched main' } },
  });
});

// new behaviour: card #414 claim 3.6. Oracle: the plan's claim 3.6 and Exact shapes, and the write-ups the test writes.
test('the proof read refuses a write-up swapped for the named one while it was read', (t) => {
  const { clone, reviewOf, change, save } = proofJob(t);
  const head = change({ 'notes.txt': 'a note\n' });
  const bodyFile = join(reviewOf(head), 'body.md');
  // The proof of the version `identity` names, its saved body.md becoming `swapped`, where given, only as the identity
  // is taken, after the write-up's text was read.
  const proof = (identity, swapped) => {
    let hashed = 0;
    const run = (gitArgs, /** @type {{ maxBuffer?: number }} */ { maxBuffer } = {}) => {
      if (gitArgs.includes('hash-object')) {
        hashed += 1;
        if (swapped !== undefined) writeFileSync(bodyFile, swapped);
      }
      return execFileSync('git', gitArgs, { cwd: clone, encoding: 'utf8', env: gitEnvironment(), stdio: ['ignore', 'pipe', 'pipe'],
        ...(maxBuffer === undefined ? {} : { maxBuffer }) });
    };
    try {
      const { receipts } = versionProof({ card: 27, head, identity, root: clone, run });
      return { receipts };
    } catch (error) {
      return { error: /** @type {Error} */ (error).message };
    } finally {
      assert.equal(hashed, 1, 'the identity is taken once');
    }
  };

  const named = receiptedWriteUp(RECEIPT_LINES);
  const identity = save(head, named);
  assert.deepEqual(proof(identity), { receipts: SHOWN_RECEIPTS });
  const marked = `\ufeff${receiptedWriteUp(['- reçu ✓ 証拠'])}`;
  assert.deepEqual(proof(save(head, marked)), { receipts: partOf(['- reçu ✓ 証拠']) }, 'a byte order mark and non-ASCII text');

  assert.equal(save(head, named), identity);
  writeFileSync(bodyFile, receiptedWriteUp(['- a receipt of another write-up']));
  assert.deepEqual(proof(identity, named), { error: 'job/27 is not at the version named: refresh the queue' });
});
