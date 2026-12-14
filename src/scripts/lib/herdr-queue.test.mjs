// herdr-queue.test.mjs — the queue panel's machine aggregator (.agents/herdr/fabraik-queue/queue.mjs).
// Run: node --test scripts/lib/herdr-queue.test.mjs
//
// The expected orders, keys, problem lines and file contents are written by hand from the queue panel plan's ranking,
// rebuild, screenshot and honesty rules, never read off the aggregator's own output. Where a problem line carries a
// thrown message, that message is the platform's (JSON.parse, the file system), worked out here from the same input.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTOR_FORMAT, main as queueMain, rank, refresh, waitingMenu as waitingMenuIn } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import * as queueModule from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { ownerMenu } from './owner-menu.mjs';
import { FORMAT } from './owner-queue.mjs';

const QUEUE = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/queue.mjs', import.meta.url));
// What `queue.mjs` prints on stderr, with exit 2, for any argument shape it does not take.
const QUEUE_USAGE = 'usage: node queue.mjs refresh [<terminals>] --home <dir> | menus [<terminals>] --home <dir> | clear-digest --home <dir> | act <key> <action> <version> [<reply>|<proposal>] --home <dir> | undo <key> <action> <record> --home <dir> | move <key> <move> <version> [<place>] --home <dir> | report <key> --home <dir> | show-first <key> <on|off> --home <dir> | waiting-menu <terminal> --home <dir> | answer-menu <terminal> <askId> --answer <json> --home <dir> | notify [--initialize] --home <dir> | open-coordinator <repository> <claude|codex|antigravity> --home <dir> | delegate on <terminal> <until> --home <dir> | delegate <off|status> --home <dir> | delegate check <terminal> --home <dir> | delegate digest [<window>] --home <dir> | settings-read --home <dir> | settings-cap <off|n> --home <dir> | settings-save <repository> <change>... --home <dir>\n';

const A = join('/', 'repos', 'a');
const B = join('/', 'repos', 'b');

const RELEASE = { tag: 'v1.0.0', id: 1, assetId: 2, digest: `sha256:${'a'.repeat(64)}` };
const merge = (sha, at) => ({ sha, at, subject: `merge ${sha}` });

// The panel files a release installs under <home>/mods/fabraik-queue/, which the machine record's `files` hash.
const PANEL_FILES = { 'main.js': 'panel drawing bytes', 'queue.mjs': 'panel aggregator bytes' };
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// The release part of a machine record that matches PANEL_FILES.
const releaseReceipt = () => ({
  format: 1,
  release: RELEASE,
  files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, bytes]) => [name, sha256(bytes)])),
});

// The same receipt in format 2, which also hashes the tab bar and layout the install derives from Herdr's own.
const derivedReceipt = () => ({
  ...releaseReceipt(),
  format: 2,
  derived: { 'mods/fabraik-tabs/main.js': sha256('derived tab bar bytes'), 'layouts/fabraik.json': sha256('derived layout bytes') },
});

function writePanelFiles(home) {
  const panel = join(home, 'mods', 'fabraik-queue');
  mkdirSync(panel, { recursive: true });
  for (const [name, bytes] of Object.entries(PANEL_FILES)) writeFileSync(join(panel, name), bytes);
}

function temporaryFolder(t, prefix) {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

// A temporary Herdr home with its state folder and, unless `record` is undefined, the machine record: `record` is
// written as JSON unless it is already text.
function temporaryHome(t, record) {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const state = join(home, 'fabraik-queue');
  mkdirSync(state);
  if (record !== undefined) {
    writeFileSync(join(state, 'machine.json'), typeof record === 'string' ? record : JSON.stringify(record));
  }
  return { home, state, cache: () => JSON.parse(readFileSync(join(state, 'queue.json'), 'utf8')) };
}

// A temporary home installed from a release: the record lists `repositories` and its receipt matches the panel files
// written there; `fields` override the record.
function releasedHome(t, repositories, fields) {
  const made = temporaryHome(t, { ...releaseReceipt(), repositories, ...fields });
  writePanelFiles(made.home);
  return made;
}

const collectorDocument = (fields) => ({
  format: 1,
  release: 'v1.0.0',
  host: 'this-machine',
  readAt: '2026-11-09T12:00:00Z',
  fetchedAt: null,
  sources: [{ name: 'board', ok: true }],
  items: [],
  digest: [],
  board: { cards: [] },
  ...fields,
});

// One herdr-core terminal as the panel passes it to a refresh: its address, its status report (`{ state, app }` or null)
// and the folder of its running program, left out where `folder` is undefined; and the list text a refresh is given.
const terminal = (address, report, folder) => ({ address, report, folder });
const terminalList = (list) => JSON.stringify(list);
const NO_TERMINALS = terminalList([]);

// Board entries without their own problem lines, which the board problems test owns, so a test of other fields holds
// whatever lines its repositories gave.
const withoutProblems = (boards) => boards.map(({ problems, ...entry }) => entry);

// The message JSON.parse throws for `text`, which is not JSON.
function parseMessage(text) {
  try {
    JSON.parse(text);
  } catch (error) {
    return /** @type {Error} */ (error).message;
  }
}

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('items rank by tier, then category, then repository and card', () => {
  // Both repositories are given shuffled: categories out of order, cards out of order, digest oldest first.
  const repositories = [
    {
      repository: A,
      items: [
        { card: 12, title: 'a12', category: 'merge', decisionCard: 'Ship it.', visual: 'none' },
        { card: 6, title: 'a6', category: 'failure', reason: 'tests red' },
        { card: 7, title: 'a7', category: 'question', question: 'Which one?' },
        { category: 'problem', problem: 'corrupt lead record 7.txt' },
        { card: 2, title: 'Proposed: a2', category: 'suggested' },
        { card: 3, title: 'a3', category: 'merge', decisionCard: 'Ship it.', visual: 'none' },
        { card: 4, title: 'a4', category: 'usage-limit', reason: 'limit' },
      ],
      digest: [
        { sha: 'a1', at: '2026-11-09T08:00:00Z', subject: 'older' },
        { sha: 'a2', at: '2026-11-09T09:00:00Z', subject: 'newer' },
      ],
    },
    {
      repository: B,
      items: [
        { card: 3, title: 'b3', category: 'usage-limit', reason: 'limit' },
        { card: 5, title: 'b5', category: 'failure', reason: 'crash' },
        { card: 7, title: 'Proposed: b7', category: 'suggested' },
        { card: 2, title: 'b2', category: 'question', question: 'Why?' },
        { card: 1, title: 'b1', category: 'merge', decisionCard: 'Ship it.', visual: 'none' },
      ],
      digest: [{ sha: 'b1', at: '2026-11-09T10:00:00Z', subject: 'newest' }],
    },
  ];
  const before = JSON.stringify(repositories);

  assert.deepEqual(rank(repositories).map((entry) => entry.key), [
    `${A}!corrupt lead record 7.txt`,
    `${A}#3`, `${A}#12`, `${B}#1`,
    `${A}#7`, `${B}#2`,
    `${A}#4`, `${B}#3`,
    `${A}#2`, `${B}#7`,
    `${A}#6`, `${B}#5`,
    `${A}@a2`, `${A}@a1`, `${B}@b1`,
  ]);
  assert.equal(JSON.stringify(repositories), before, 'rank leaves its input as it was');
});

test('a rebuild after restart gives the same items once each and keeps cleared digest entries cleared', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'herdr-queue-home-'));
  const repository = mkdtempSync(join(tmpdir(), 'herdr-queue-repo-'));
  const review = mkdtempSync(join(tmpdir(), 'herdr-queue-review-'));
  t.after(() => [home, repository, review].forEach((folder) => rmSync(folder, { recursive: true, force: true })));
  const state = join(home, 'fabraik-queue');
  mkdirSync(state);
  writeFileSync(join(state, 'machine.json'), JSON.stringify({ format: 1, release: null, files: {}, repositories: [repository] }));
  const screenshot = join(review, 'screenshot-1.png');
  writeFileSync(screenshot, 'png-fixture');
  // sha256 of the bytes `png-fixture`.
  const shot = 'fabraik-queue/shots/81c281b564f9924d4646d3df236882e9575ee7cbc084ef4d573327046194f28c.png';
  const merge = (sha, at) => ({ sha, at, subject: `merge ${sha}` });
  const c1 = merge('c1', '2026-11-09T08:00:00Z');
  const c2 = merge('c2', '2026-11-09T09:00:00Z');
  const c3 = merge('c3', '2026-11-09T10:00:00Z');
  const c4 = merge('c4', '2026-11-09T11:00:00Z');
  const collector = (digest) => () => ({
    format: 1,
    release: null,
    host: 'this-machine',
    readAt: '2026-11-09T12:00:00Z',
    fetchedAt: null,
    sources: [{ name: 'board', ok: true }],
    items: [{ card: 5, title: 'a5', category: 'merge', decisionCard: 'Ship it.', screenshots: [screenshot] }],
    digest,
  });
  const cache = () => JSON.parse(readFileSync(join(state, 'queue.json'), 'utf8'));
  const keys = () => cache().items.map((item) => item.key);

  for (let run = 0; run < 2; run += 1) {
    await refresh({ home, runCollector: collector([c3, c2, c1]) });
    assert.deepEqual(keys(), [`${repository}#5`, `${repository}@c3`, `${repository}@c2`, `${repository}@c1`]);
    assert.deepEqual(cache().items[0].screenshots, [shot]);
    assert.equal(readFileSync(join(home, ...shot.split('/')), 'utf8'), 'png-fixture');
  }

  const cleared = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home], { encoding: 'utf8' });
  assert.equal(cleared.status, 0, cleared.stderr);
  const dismissed = join(state, 'dismissed.json');
  assert.deepEqual(JSON.parse(readFileSync(dismissed, 'utf8')), { format: 1, marks: { [repository]: 'c3' } });
  const marks = readFileSync(dismissed);

  const refused = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home, '--all'], { encoding: 'utf8' });
  assert.equal(refused.status, 2);
  assert.equal(refused.stderr, QUEUE_USAGE);
  assert.deepEqual(readFileSync(dismissed), marks);

  rmSync(join(state, 'queue.json'));
  // @ts-expect-error the query string loads a fresh module instance, which the checker cannot resolve
  const restarted = await import('../../.agents/herdr/fabraik-queue/queue.mjs?after-clear');
  await restarted.refresh({ home, runCollector: collector([c4, c3, c2, c1]) });
  assert.deepEqual(keys(), [`${repository}#5`, `${repository}@c4`]);
});

test('a refresh records when its read began, before any collector ran', async (t) => {
  const repository = join(temporaryFolder(t, 'herdr-queue-repos-'), 'a');
  mkdirSync(repository);
  const { home, cache } = releasedHome(t, [repository]);
  const before = Date.now();
  let calledAt;
  await refresh({
    home,
    terminals: NO_TERMINALS,
    runCollector: async () => {
      calledAt = Date.now();
      // The clock must move past calledAt, so the read's start and the collector's call can be told apart.
      while (Date.now() <= calledAt) await new Promise((resolve) => setImmediate(resolve));
      return collectorDocument();
    },
  });
  const { readStartedAt, refreshedAt } = cache();
  assert.equal(typeof readStartedAt, 'string', 'the cache records when its read began');
  assert.ok(before <= Date.parse(readStartedAt), 'the read began no earlier than the refresh was asked');
  assert.ok(Date.parse(readStartedAt) <= calledAt, 'the read began before its collector ran');
  assert.ok(calledAt < Date.parse(refreshedAt), 'the collector ran before the cache was written');

  const empty = releasedHome(t, []);
  const emptyBefore = Date.now();
  await refresh({ home: empty.home, terminals: NO_TERMINALS });
  const emptyCache = empty.cache();
  assert.equal(typeof emptyCache.readStartedAt, 'string', 'the cache records when its read began with no repositories');
  assert.ok(emptyBefore <= Date.parse(emptyCache.readStartedAt), 'the read began no earlier than the refresh was asked');
  assert.ok(Date.parse(emptyCache.readStartedAt) <= Date.parse(emptyCache.refreshedAt), 'the read began no later than the cache was written');
});

test('unreferenced shots older than a day are pruned', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'herdr-queue-home-'));
  const repository = mkdtempSync(join(tmpdir(), 'herdr-queue-repo-'));
  const review = mkdtempSync(join(tmpdir(), 'herdr-queue-review-'));
  t.after(() => [home, repository, review].forEach((folder) => rmSync(folder, { recursive: true, force: true })));
  const state = join(home, 'fabraik-queue');
  const shots = join(state, 'shots');
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(state, 'machine.json'), JSON.stringify({ format: 1, release: null, files: {}, repositories: [repository] }));
  const screenshot = join(review, 'screenshot-1.png');
  writeFileSync(screenshot, 'png-fixture');
  // The copy of `png-fixture`, named by its sha256, is the one referenced shot; it starts two days old.
  const referenced = '81c281b564f9924d4646d3df236882e9575ee7cbc084ef4d573327046194f28c.png';
  const oldUnreferenced = 'a'.repeat(64) + '.png';
  const youngUnreferenced = 'b'.repeat(64) + '.png';
  const setAge = (name, hours) => {
    writeFileSync(join(shots, name), 'x');
    const then = new Date(Date.now() - hours * 3_600_000);
    utimesSync(join(shots, name), then, then);
  };
  setAge(referenced, 48);
  setAge(oldUnreferenced, 48);
  setAge(youngUnreferenced, 1);

  await refresh({
    home,
    runCollector: () => ({
      format: 1,
      release: null,
      host: 'this-machine',
      readAt: '2026-11-09T12:00:00Z',
      fetchedAt: null,
      sources: [{ name: 'board', ok: true }],
      items: [{ card: 5, title: 'a5', category: 'merge', decisionCard: 'Ship it.', screenshots: [screenshot] }],
      digest: [],
    }),
  });

  assert.deepEqual(readdirSync(shots).sort(), [youngUnreferenced, referenced].sort());
});

test('an unreadable, readerless or incompatible repository is reported, adds no items, and its board is unreadable or, readerless, left out untouched', async (t) => {
  const readerless = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [readerless]);
  const listing = () => readdirSync(home, { recursive: true }).sort();
  const before = listing();
  const readerlessBefore = readdirSync(readerless);

  const homeless = spawnSync(process.execPath, [QUEUE, 'refresh'], { cwd: home, encoding: 'utf8' });
  assert.equal(homeless.status, 2);
  assert.equal(homeless.stderr, QUEUE_USAGE);
  assert.deepEqual(listing(), before);

  const refreshed = spawnSync(process.execPath, [QUEUE, 'refresh', '--home', home], { encoding: 'utf8' });
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.deepEqual(cache().problems, [
    `${basename(readerless)}: no queue reader: the Herdr add-on is off there or its release predates the panel`,
  ]);
  assert.deepEqual(cache().items, []);
  // A repository without a queue reader has no board entry, and nothing ran or was written in it.
  assert.deepEqual(cache().boards, []);
  assert.deepEqual(readdirSync(readerless), readerlessBefore);

  // One refresh over every way a repository can fail, beside a good repository and one whose details read only in
  // part: each failure is its own problem line and the other repositories' items still show.
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['good', 'absent', 'slow', 'broken', 'garbled', 'newer', 'partial'];
  for (const name of names) if (name !== 'absent') mkdirSync(join(root, name));
  const collectors = {
    good: () => collectorDocument({
      items: [{ card: 3, title: 'g3', category: 'question', question: 'Which one?' }],
      digest: [merge('g1', '2026-11-09T09:00:00Z')],
      board: { cards: [{ card: 3, title: 'g3', column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: 'question' }] },
    }),
    absent: () => collectorDocument({ items: [{ card: 9, title: 'x9', category: 'merge', decisionCard: 'Ship it.', visual: 'none' }] }),
    slow: () => Promise.reject(Object.assign(new Error('Command failed: node scripts/owner-queue.mjs'), {
      killed: true, signal: 'SIGTERM',
    })),
    broken: () => Promise.reject(Object.assign(
      new Error('Command failed: node scripts/owner-queue.mjs\nowner-queue: board exploded'),
      { killed: false, code: 1 },
    )),
    garbled: async () => JSON.parse('queue reader crashed'),
    newer: () => collectorDocument({
      format: 2,
      release: 'v9.0.0',
      items: [{ card: 7, title: 'n7', category: 'merge', decisionCard: 'Ship it.', visual: 'none' }],
      digest: [merge('n1', '2026-11-09T10:00:00Z')],
    }),
    partial: () => collectorDocument({
      sources: [{ name: 'board', ok: true }, { name: 'details', ok: false, error: 'card 4: comments unavailable' }],
      items: [{ card: 2, title: 'Proposed: p2', category: 'suggested' }],
      digest: [merge('p1', '2026-11-09T08:00:00Z')],
    }),
  };
  const many = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home: many.home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS });

  const { problems, items } = many.cache();
  const boards = withoutProblems(many.cache().boards);
  assert.equal(problems.length, 7, problems.join('\n'));
  assert.match(problems[0], new RegExp(
    `^absent: folder unreadable: ENOENT: no such file or directory, \\w+ '${literal(join(root, 'absent'))}'$`,
  ));
  assert.deepEqual(problems.slice(1), [
    'slow: the queue reader timed out after 120 s',
    'broken: the queue reader failed: owner-queue: board exploded',
    'broken: queue reader raw failure: Command failed: node scripts/owner-queue.mjs owner-queue: board exploded',
    `garbled: the queue reader failed: ${parseMessage('queue reader crashed')}`,
    'newer: on release v9.0.0, panel on release v1.0.0: its items are not shown',
    'partial: details could not be read: card 4: comments unavailable',
  ]);
  const good = join(root, 'good');
  const partial = join(root, 'partial');
  assert.deepEqual(items.map((item) => item.key), [`${good}#3`, `${partial}#2`, `${good}@g1`, `${partial}@p1`]);

  // Each failing repository's board is unreadable with its problem text, in record order; the ones that were read
  // (the good one, and the one whose details only partly read) show their cards.
  assert.equal(boards.length, 7);
  assert.deepEqual(boards[0], {
    repository: good,
    folder: realpathSync(good),
    cards: [{ card: 3, title: 'g3', column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: 'question' }],
    merged: [merge('g1', '2026-11-09T09:00:00Z')],
  });
  assert.equal(boards[1].repository, join(root, 'absent'));
  assert.match(boards[1].unreadable, new RegExp(
    `^folder unreadable: ENOENT: no such file or directory, \\w+ '${literal(join(root, 'absent'))}'$`,
  ));
  assert.deepEqual(boards.slice(2), [
    {
      repository: join(root, 'slow'),
      folder: realpathSync(join(root, 'slow')),
      unreadable: 'the queue reader timed out after 120 s',
      merged: null,
    },
    {
      repository: join(root, 'broken'),
      folder: realpathSync(join(root, 'broken')),
      unreadable: 'the queue reader failed: owner-queue: board exploded',
      merged: null,
    },
    {
      repository: join(root, 'garbled'),
      folder: realpathSync(join(root, 'garbled')),
      unreadable: `the queue reader failed: ${parseMessage('queue reader crashed')}`,
      merged: null,
    },
    {
      repository: join(root, 'newer'),
      folder: realpathSync(join(root, 'newer')),
      unreadable: 'on release v9.0.0, panel on release v1.0.0: its items are not shown',
      merged: null,
    },
    {
      repository: partial,
      folder: realpathSync(partial),
      cards: [],
      merged: [merge('p1', '2026-11-09T08:00:00Z')],
    },
  ]);

  // A Herdr home may itself be a link, so the panel's queue.mjs may run through one and must still act.
  const links = temporaryFolder(t, 'herdr-queue-links-');
  const linked = join(links, 'fabraik-queue');
  symlinkSync(dirname(QUEUE), linked, 'junction');
  const throughLink = spawnSync(process.execPath, [join(linked, 'queue.mjs'), '--all'], { encoding: 'utf8' });
  assert.equal(throughLink.status, 2);
  assert.equal(throughLink.stderr, QUEUE_USAGE);
});

test("each readable repository's board is gathered in record order, and a null, missing or malformed board is unreadable while its items still show", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['placed', 'unplaced', 'failed', 'old', 'notlist', 'badcard', 'text', 'badoutcome'];
  for (const name of names) mkdirSync(join(root, name));
  const itemFor = (card) => ({ card, title: `t${card}`, category: 'question', question: 'Which one?' });
  const placedCards = [
    { card: 1, title: 't1', column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: 'question', outcome: { text: 'Show the sheet.', more: false } },
    { card: 2, title: 't2', column: null, order: 1, blockers: [1], claim: { machine: 'other-host', runtime: 'Claude Code' }, waitsOn: null, outcome: { unread: 'a code fence is left open' } },
    { card: 3, title: 't3', column: 'Ready', order: 2, blockers: [], unread: 'comments unavailable' },
  ];
  const unplacedCards = [{ card: 4, title: 't4', column: 'In progress', blockers: [], claim: null, waitsOn: null, outcome: null }];
  const collectors = {
    placed: () => collectorDocument({ items: [itemFor(1)], board: { cards: placedCards } }),
    unplaced: () => collectorDocument({
      items: [itemFor(4)],
      board: { cards: unplacedCards, orderUnread: 'a card was recovered from the issue list', waitsOnUnread: ['approvals'] },
    }),
    failed: () => collectorDocument({
      sources: [{ name: 'board', ok: false, error: 'board exploded' }],
      items: [itemFor(5)],
      board: null,
    }),
    old: () => collectorDocument({ items: [itemFor(6)], board: undefined }),
    notlist: () => collectorDocument({ items: [itemFor(7)], board: { cards: 'none' } }),
    badcard: () => collectorDocument({
      items: [itemFor(8)],
      board: { cards: [{ card: '8', title: 't8', column: null, blockers: [], claim: null, waitsOn: null }] },
    }),
    text: () => collectorDocument({ items: [itemFor(9)], board: 'not a board' }),
    badoutcome: () => collectorDocument({
      items: [itemFor(10)],
      board: { cards: [{ card: 10, title: 't10', column: 'Ready', blockers: [], claim: null, waitsOn: null, outcome: { text: 'x' } }] },
    }),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS });

  const notBoard = 'its board is not a board document';
  const entry = (name) => ({ repository: join(root, name), folder: realpathSync(join(root, name)), merged: [] });
  assert.deepEqual(withoutProblems(cache().boards), [
    {
      ...entry('placed'),
      cards: placedCards,
    },
    {
      ...entry('unplaced'),
      cards: unplacedCards,
      orderUnread: 'a card was recovered from the issue list',
      waitsOnUnread: ['approvals'],
    },
    { ...entry('failed'), unreadable: 'board exploded' },
    {
      ...entry('old'),
      unreadable: "its queue reader's release predates the board read",
    },
    { ...entry('notlist'), unreadable: notBoard },
    { ...entry('badcard'), unreadable: notBoard },
    { ...entry('text'), unreadable: notBoard },
    { ...entry('badoutcome'), unreadable: notBoard },
  ]);
  // Every repository's queue items still show beside its unreadable board.
  const itemCards = { placed: 1, unplaced: 4, failed: 5, old: 6, notlist: 7, badcard: 8, text: 9, badoutcome: 10 };
  assert.deepEqual(
    cache().items.map((item) => item.key).sort(),
    names.map((name) => `${join(root, name)}#${itemCards[name]}`).sort(),
  );
});

// A board entry carries what the Floor needs to draw it: its repository's real folder, the merges of its last day whole
// (the Clear marks hide them from the queue's digest, not from the board), and each card's job worktree as a real path.
test("each board carries its repository's real folder, its last-day merges whatever the Clear marks and its cards' job worktrees as real paths, and null for each it could not read", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const [ok, odd, broken] = ['ok', 'odd', 'broken'].map((name) => join(root, name));
  for (const folder of [ok, odd, broken]) mkdirSync(folder);
  const m1 = merge('m1', '2026-11-09T08:00:00Z');
  const m2 = merge('m2', '2026-11-09T09:00:00Z');
  const { home, state, cache } = releasedHome(t, [ok, odd, broken]);
  // A job worktree named through a link, one that is gone, one that is null and one that is not named.
  const real = join(home, 'real-21');
  const link = join(home, 'link-21');
  mkdirSync(real);
  symlinkSync(real, link, 'junction');
  const card = (number, fields) => ({ card: number, title: `t${number}`, column: 'In progress', blockers: [], claim: null, waitsOn: null, ...fields });
  const cards = [
    card(21, { worktree: link }),
    card(22, { worktree: join(home, 'gone-22') }),
    card(23, { worktree: null }),
    card(24),
  ];
  const collectors = {
    ok: () => collectorDocument({ board: { cards }, digest: [m2, m1] }),
    odd: () => collectorDocument({ board: { cards: [card(25, { worktree: 7 })] } }),
    broken: () => { throw new Error('collector blew up'); },
  };
  const options = { home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS };

  await refresh(options);
  const cleared = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home], { encoding: 'utf8' });
  assert.equal(cleared.status, 0, cleared.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(state, 'dismissed.json'), 'utf8')), { format: 1, marks: { [ok]: 'm2' } });
  await refresh(options);

  // The marks leave no digest item for `ok`, yet its board keeps both merges.
  assert.deepEqual(cache().items.filter((item) => item.category === 'digest'), []);
  assert.deepEqual(withoutProblems(cache().boards), [
    {
      repository: ok,
      folder: realpathSync(ok),
      cards: [
        card(21, { worktree: realpathSync(real) }),
        card(22, { worktree: null }),
        card(23, { worktree: null }),
        card(24),
      ],
      merged: [m2, m1],
    },
    {
      repository: odd,
      folder: realpathSync(odd),
      unreadable: 'its board is not a board document',
      merged: [],
    },
    {
      repository: broken,
      folder: realpathSync(broken),
      unreadable: 'the queue reader failed: collector blew up',
      merged: null,
    },
  ]);
});

// A board's cards and their blockers are GitHub issue numbers, positive integers; a board holding any other card or
// blocker, an issue key such as `ENG-12` included, is unreadable on its own, and a card's place in the column stays a number.
test("a board whose card or blocker is not a positive integer is unreadable on its own, and a card's place stays a number", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['numbered', 'keyedcard', 'keyedblocker', 'emptycard', 'objectcard', 'emptyblocker', 'textplace',
    'zerocard', 'negativeblocker'];
  for (const name of names) mkdirSync(join(root, name));
  const boardEntry = (card, fields) => ({
    card, title: `title ${card}`, column: 'Ready', order: 1, blockers: [], claim: null, waitsOn: null, ...fields,
  });
  const numberedCards = [
    boardEntry(12, { blockers: [3], claim: { machine: 'other-host', runtime: 'Claude Code' }, waitsOn: 'question' }),
    { card: 13, title: 'title 13', column: 'Ready', order: 2, blockers: [], unread: 'comments unavailable' },
  ];
  const boards = {
    numbered: { cards: numberedCards },
    keyedcard: { cards: [boardEntry('ENG-12')] },
    keyedblocker: { cards: [boardEntry(7, { blockers: ['PROJ-2'] })] },
    emptycard: { cards: [boardEntry('')] },
    objectcard: { cards: [boardEntry({ key: 'ENG-1' })] },
    emptyblocker: { cards: [boardEntry(1, { blockers: [''] })] },
    textplace: { cards: [boardEntry(1, { order: '1' })] },
    zerocard: { cards: [boardEntry(0)] },
    negativeblocker: { cards: [boardEntry(1, { blockers: [-2] })] },
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({
    home,
    runCollector: (repository) => collectorDocument({ board: boards[basename(repository)] }),
    terminals: NO_TERMINALS,
  });

  const notBoard = 'its board is not a board document';
  const entry = (name) => ({ repository: join(root, name), folder: realpathSync(join(root, name)), merged: [] });
  assert.deepEqual(withoutProblems(cache().boards), [
    { ...entry('numbered'), cards: numberedCards },
    { ...entry('keyedcard'), unreadable: notBoard },
    { ...entry('keyedblocker'), unreadable: notBoard },
    { ...entry('emptycard'), unreadable: notBoard },
    { ...entry('objectcard'), unreadable: notBoard },
    { ...entry('emptyblocker'), unreadable: notBoard },
    { ...entry('textplace'), unreadable: notBoard },
    { ...entry('zerocard'), unreadable: notBoard },
    { ...entry('negativeblocker'), unreadable: notBoard },
  ]);
});

test("a queue item whose card is not a positive integer makes its repository's queue unreadable", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['numbered', 'keyed', 'emptycard', 'objectcard', 'zerocard'];
  for (const name of names) mkdirSync(join(root, name));
  const items = {
    numbered: [{ card: 12, title: 'numbered', category: 'question', question: 'Which one?' }],
    keyed: [{ card: 'ENG-12', title: 'eng', category: 'question', question: 'Which one?' }],
    emptycard: [{ card: '', title: 'empty', category: 'question', question: 'Which one?' }],
    objectcard: [{ card: { key: 'ENG-1' }, title: 'object', category: 'question', question: 'Which one?' }],
    zerocard: [{ card: 0, title: 'zero', category: 'question', question: 'Which one?' }],
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({
    home,
    runCollector: (repository) => collectorDocument({ items: items[basename(repository)] }),
    terminals: NO_TERMINALS,
  });

  assert.deepEqual(
    cache().items.map(({ key, card, title, category }) => ({ key, card, title, category })),
    [{ key: `${join(root, 'numbered')}#12`, card: 12, title: 'numbered', category: 'question' }],
  );
  // A card that is not a positive integer, an issue key such as `ENG-12` included, makes its repository's queue unreadable.
  assert.deepEqual(
    cache().problems,
    ['keyed', 'emptycard', 'objectcard', 'zerocard'].map((name) => `${name}: the queue reader failed: its output is not a queue document`),
  );
});

test('a cache too large with boards drops the boards first and keeps the queue', async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['big', 'small'];
  for (const name of names) mkdirSync(join(root, name));
  const itemFor = (card) => ({ card, title: `t${card}`, category: 'question', question: 'Which one?' });
  const collectors = {
    // The board alone is over the cache limit; the queue is small.
    big: () => collectorDocument({
      items: [itemFor(1)],
      board: { cards: [{ card: 1, title: 'x'.repeat(1024 * 1024), column: null, blockers: [], claim: null, waitsOn: 'question' }] },
    }),
    small: () => collectorDocument({
      items: [itemFor(2)],
      board: { cards: [{ card: 2, title: 't2', column: null, blockers: [], claim: null, waitsOn: 'question' }] },
    }),
  };
  const { home, state, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS });

  assert.ok(statSync(join(state, 'queue.json')).size < 1024 * 1024);
  // Every board is replaced, the small one too; the items and the problems are the ones a small cache has.
  assert.deepEqual(withoutProblems(cache().boards), [
    { repository: join(root, 'big'), unreadable: 'too large to show' },
    { repository: join(root, 'small'), unreadable: 'too large to show' },
  ]);
  assert.deepEqual(cache().items.map((item) => item.key), [`${join(root, 'big')}#1`, `${join(root, 'small')}#2`]);
  assert.deepEqual(cache().problems, []);
});

// The panel reads herdr-core's terminal list as a refresh begins and runs `queue.mjs refresh` with that list as its one
// operand, so this runs the command as the panel does, over a queue reader that prints an empty document. The list reaches
// the refresh where the waiting menu of its blocked terminal is answerable and no line says the list was not read.
test("the panel's terminal list reaches a refresh as its one argument", (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), `process.stdout.write(${JSON.stringify(JSON.stringify(collectorDocument()))});\n`);
  const { home, state, cache } = releasedHome(t, [repository]);
  const refreshWith = (...lists) => spawnSync(process.execPath, [QUEUE, 'refresh', ...lists, '--home', home], { encoding: 'utf8' });

  const id = writeAsk(home, 't1', 1);

  const answerable = () => cache().items.filter((item) => item.category === 'menu').map((item) => [item.terminal, item.askId, item.answerable]);
  const refreshed = refreshWith(blockedAt('t1'));
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.deepEqual(cache().problems, [], 'no line says the terminal list was not read');
  assert.deepEqual(answerable(), [['t1', id, true]], "the blocked terminal's waiting menu is answerable");

  // A report's app and a terminal's folder are fields no reader takes, so a sibling's malformed ones refuse nothing.
  const sibling = refreshWith(terminalList([terminal('t1', { state: 'blocked' }), terminal('t2', { state: 'working', app: 7 }, 9)]));
  assert.equal(sibling.status, 0, sibling.stderr);
  assert.deepEqual(cache().problems, [], "a sibling's malformed app and folder do not refuse the terminal list");
  assert.deepEqual(answerable(), [['t1', id, true]], "a sibling's malformed app and folder leave the blocked terminal's waiting menu answerable");

  const listing = () => readdirSync(home, { recursive: true }).sort();
  const before = listing();
  const written = readFileSync(join(state, 'queue.json'));
  const refused = refreshWith(NO_TERMINALS, NO_TERMINALS);
  assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE });
  assert.deepEqual(listing(), before);
  assert.deepEqual(readFileSync(join(state, 'queue.json')), written);

  // An operand that begins with `-` is an option the command does not know, not a terminal list.
  const optioned = refreshWith('--all');
  assert.deepEqual({ status: optioned.status, stderr: optioned.stderr }, { status: 2, stderr: QUEUE_USAGE });
  assert.deepEqual(listing(), before);
  assert.deepEqual(readFileSync(join(state, 'queue.json')), written);
});

test('a queue reader whose output is JSON but not a queue document is reported and adds no items', async (t) => {
  // The default runner returns what JSON.parse makes of the reader's output, so each stub does the same with the text
  // `null`, `[]` or `"x"`: valid JSON, but not an object.
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['good', 'nothing', 'list', 'text'];
  for (const name of names) mkdirSync(join(root, name));
  const collectors = {
    good: () => collectorDocument({ items: [{ card: 3, title: 'g3', category: 'question', question: 'Which one?' }] }),
    nothing: async () => JSON.parse('null'),
    list: async () => JSON.parse('[]'),
    text: async () => JSON.parse('"x"'),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)]() });

  const { problems, items } = cache();
  assert.deepEqual(problems, [
    'nothing: the queue reader failed: its output is not a queue document',
    'list: the queue reader failed: its output is not a queue document',
    'text: the queue reader failed: its output is not a queue document',
  ]);
  assert.deepEqual(items.map((item) => item.key), [`${join(root, 'good')}#3`]);
});

test('the collector and panel formats are equal', () => {
  assert.equal(COLLECTOR_FORMAT, FORMAT);
});

test('a corrupt machine record or marks file is reported', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const collector = () => collectorDocument({
    items: [{ card: 3, title: 'a3', category: 'question', question: 'Which one?' }],
    digest: [merge('c2', '2026-11-09T09:00:00Z'), merge('c1', '2026-11-09T08:00:00Z')],
  });
  const record = (fields) => ({ ...releaseReceipt(), repositories: [repository], ...fields });
  // Refreshes a fresh home holding `machine` (no record where undefined), after `prepare(home, state)`.
  const outcome = async (machine, /** @type {(home: string, state: string) => unknown} */ prepare = () => {}) => {
    const { home, state, cache } = temporaryHome(t, machine);
    writePanelFiles(home);
    prepare(home, state);
    await refresh({ home, runCollector: collector });
    const { problems, items } = cache();
    return { problems, keys: items.map((item) => item.key) };
  };
  const allKeys = [`${repository}#3`, `${repository}@c2`, `${repository}@c1`];

  assert.deepEqual(await outcome(undefined), {
    problems: ['No machine record: install the queue panel with node <fabraik distribution>/scripts/fabraik.mjs herdr <tag> --repository <dir>'],
    keys: [],
  });

  assert.deepEqual(await outcome('not json'), {
    problems: [`Machine record unreadable: ${parseMessage('not json')}`],
    keys: [],
  });

  // The rulings fix this line's opening only; the cause after it is the aggregator's own wording.
  const { problems } = await outcome(record({ repositories: [] }));
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /^Machine record unreadable: \S[^\n]*$/);

  assert.deepEqual(await outcome(record({ release: null })), {
    problems: ['not installed from a release'],
    keys: allKeys,
  });

  assert.deepEqual(await outcome(record(), (home) => {
    writeFileSync(join(home, 'mods', 'fabraik-queue', 'queue.mjs'), 'changed aggregator bytes');
  }), {
    problems: ['files differ from release v1.0.0'],
    keys: allKeys,
  });

  assert.deepEqual(await outcome(record(), (home, state) => writeFileSync(join(state, 'dismissed.json'), 'not json')), {
    problems: [`Clear marks unreadable: ${parseMessage('not json')}; the digest is shown whole`],
    keys: allKeys,
  });
});

// The Board draws its own project's lines and the machine's, so each board entry carries its repository's lines without
// the folder prefix the cache's `problems` gives them, and the cache keeps the machine record's lines apart.
test("each board entry carries its own repository's problem lines and the cache its machine-wide ones, beside the whole list", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const [good, partial] = ['good', 'partial'].map((name) => join(root, name));
  for (const folder of [good, partial]) mkdirSync(folder);
  const collectors = {
    good: () => collectorDocument(),
    partial: () => collectorDocument({ sources: [{ name: 'board', ok: true }, { name: 'details', ok: false, error: 'card 4: comments unavailable' }] }),
  };
  const { home, cache } = releasedHome(t, [good, partial], { release: null });

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS });

  assert.deepEqual(cache().boards.map(({ repository, problems }) => ({ repository, problems })), [
    { repository: good, problems: [] },
    { repository: partial, problems: ['details could not be read: card 4: comments unavailable'] },
  ]);
  assert.deepEqual(cache().machineProblems, ['not installed from a release']);
  assert.deepEqual(cache().problems, ['not installed from a release', 'partial: details could not be read: card 4: comments unavailable']);

  // A machine with no record reads no repository, so its one line is machine-wide and no board carries it.
  const unrecorded = temporaryHome(t, undefined);
  writePanelFiles(unrecorded.home);
  await refresh({ home: unrecorded.home, runCollector: collectors.good, terminals: NO_TERMINALS });
  const noRecord = 'No machine record: install the queue panel with node <fabraik distribution>/scripts/fabraik.mjs herdr <tag> --repository <dir>';
  assert.deepEqual(unrecorded.cache().machineProblems, [noRecord]);
  assert.deepEqual(unrecorded.cache().boards, []);
});

test('an unreadable screenshot is named on its card', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const review = temporaryFolder(t, 'herdr-queue-review-');
  const { home, state, cache } = releasedHome(t, [repository]);
  const oversized = join(review, 'screenshot-1.png');
  writeFileSync(oversized, Buffer.alloc(8 * 1024 * 1024 + 1));
  const items = [{ card: 5, title: 'a5', category: 'merge', decisionCard: 'Ship it.', screenshots: [oversized] }];
  const target = join(review, 'outside.png');
  writeFileSync(target, 'png-fixture');
  const linked = join(review, 'screenshot-2.png');
  try {
    symlinkSync(target, linked, 'file');
    items.push({ card: 6, title: 'a6', category: 'merge', decisionCard: 'Ship it.', screenshots: [linked] });
  } catch (error) {
    // Windows without Developer Mode or administrator rights refuses an unprivileged file symlink with EPERM.
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.diagnostic('this account cannot create a file symlink, so the linked screenshot case is left out');
  }

  await refresh({ home, runCollector: () => collectorDocument({ items }) });

  assert.deepEqual(cache().items, items.map(({ card, title }) => ({
    card,
    title,
    category: 'merge',
    missing: { fact: 'screenshot unreadable', next: "Reopen the job's session on this machine." },
    repository,
    key: `${repository}#${card}`,
  })));
  const shots = join(state, 'shots');
  assert.deepEqual(existsSync(shots) ? readdirSync(shots) : [], []);
});

test('a cache too large to show is replaced by a problem', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, state, cache } = temporaryHome(t, { format: 1, release: null, files: {}, repositories: [repository] });

  await refresh({
    home,
    runCollector: () => collectorDocument({
      items: [{ card: 4, title: 'x'.repeat(1024 * 1024), category: 'question', question: 'Which one?' }],
    }),
  });

  assert.ok(statSync(join(state, 'queue.json')).size < 1024 * 1024);
  assert.deepEqual(cache().problems, [
    'not installed from a release',
    'The queue is too large to show: its cache would be over 1 MiB.',
  ]);
  assert.deepEqual(cache().items, []);
});

// The cache's `fetchedAt` is the oldest fetch time among the repositories whose collector document was read and
// accepted, so the panel can say how stale the merge digest may be; null where any of them reports null or none was read.
test('the cache carries the oldest fetch time of the repositories that were read', async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const fetchedAt = {
    fresh: '2026-11-09T11:00:00Z',
    oldest: '2026-11-08T07:30:00Z',
    older: '2026-11-07T01:00:00Z',
    never: null,
  };
  const names = [...Object.keys(fetchedAt), 'broken', 'newer', 'absent'];
  for (const name of names) if (name !== 'absent') mkdirSync(join(root, name));
  const collectors = {
    ...Object.fromEntries(Object.keys(fetchedAt).map((name) => [name, () => collectorDocument({ fetchedAt: fetchedAt[name] })])),
    broken: () => Promise.reject(Object.assign(new Error('Command failed: node scripts/owner-queue.mjs'), { killed: false, code: 1 })),
    newer: () => collectorDocument({ format: 2, release: 'v9.0.0', fetchedAt: '2026-01-01T00:00:00Z' }),
    absent: () => collectorDocument({ fetchedAt: '2026-01-02T00:00:00Z' }),
  };
  // The cache `fetchedAt` after refreshing a fresh home over the named repositories only.
  const fetchedAtOf = async (...read) => {
    const { home, cache } = releasedHome(t, names.filter((name) => read.includes(name)).map((name) => join(root, name)));
    await refresh({ home, runCollector: (repository) => collectors[basename(repository)]() });
    return cache().fetchedAt;
  };

  assert.equal(await fetchedAtOf('fresh', 'oldest', 'older'), '2026-11-07T01:00:00Z');
  assert.equal(await fetchedAtOf('older', 'fresh'), '2026-11-07T01:00:00Z');
  assert.equal(await fetchedAtOf('fresh', 'never', 'oldest'), null);
  assert.equal(await fetchedAtOf('never'), null);
  // A repository that failed, whatever the cause, does not count: neither its older time nor its absence of one.
  assert.equal(await fetchedAtOf('fresh', 'broken', 'newer', 'absent'), '2026-11-09T11:00:00Z');
  assert.equal(await fetchedAtOf('broken', 'newer', 'absent'), null);
});

test('clear-digest keeps the cache fetch time', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);

  await refresh({
    home,
    runCollector: () => collectorDocument({
      fetchedAt: '2026-11-08T07:30:00Z',
      digest: [merge('c2', '2026-11-09T09:00:00Z'), merge('c1', '2026-11-09T08:00:00Z')],
    }),
  });
  assert.equal(cache().fetchedAt, '2026-11-08T07:30:00Z');
  assert.deepEqual(cache().items.map((item) => item.key), [`${repository}@c2`, `${repository}@c1`]);

  const cleared = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home], { encoding: 'utf8' });
  assert.equal(cleared.status, 0, cleared.stderr);
  assert.deepEqual(cache().items, []);
  assert.equal(cache().fetchedAt, '2026-11-08T07:30:00Z');
});

test('a queue reader whose document is malformed is reported alone and the other repositories still show', async (t) => {
  // Each bad document is valid JSON with the right format, but a shape the aggregator cannot rank: sources that are not a
  // list, a screenshots list that is a string, a digest entry with no sha.
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['good', 'nullsources', 'stringshot', 'nosha'];
  for (const name of names) mkdirSync(join(root, name));
  const collectors = {
    good: () => collectorDocument({ items: [{ card: 3, title: 'g3', category: 'question', question: 'Which one?' }] }),
    nullsources: () => collectorDocument({ sources: null, items: [{ card: 4, title: 'n4', category: 'merge' }] }),
    stringshot: () => collectorDocument({ items: [{ card: 5, title: 's5', category: 'merge', screenshots: 'shot.png' }] }),
    nosha: () => collectorDocument({ digest: [{ at: '2026-11-09T09:00:00Z', subject: 'no sha' }] }),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)]() });

  const { problems, items } = cache();
  assert.deepEqual(problems, [
    'nullsources: the queue reader failed: its output is not a queue document',
    'stringshot: the queue reader failed: its output is not a queue document',
    'nosha: the queue reader failed: its output is not a queue document',
  ]);
  assert.deepEqual(items.map((item) => item.key), [`${join(root, 'good')}#3`]);
});

test("a board source's raw failure reaches the Board view as its own problem line, and a raw failure that is not text is refused", async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['signedout', 'notext'];
  for (const name of names) mkdirSync(join(root, name));
  const headline = 'GitHub did not accept the saved sign-in (HTTP 401). Sign in again with gh auth login, then read again.';
  const raw = 'Command failed: gh api graphql gh: Bad credentials (HTTP 401)';
  const collectors = {
    signedout: () => collectorDocument({ sources: [{ name: 'board', ok: false, error: headline, details: raw }], board: null }),
    notext: () => collectorDocument({ sources: [{ name: 'board', ok: false, error: headline, details: 42 }], board: null }),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)](), terminals: NO_TERMINALS });

  const [signedout, notext] = cache().boards;
  assert.equal(signedout.unreadable, headline);
  assert.deepEqual(signedout.problems, [`board could not be read: ${headline}`, `board raw failure: ${raw}`]);
  assert.equal(notext.unreadable, 'the queue reader failed: its output is not a queue document');
});

test('a queue reader document that breaks the item contract is reported alone and the other repositories still show', async (t) => {
  // Each bad document is valid JSON with the right format and the right outer shape, but one part of it breaks the item
  // contract the panel draws from: a source that failed with no readable error, an unknown category, an item missing a
  // field its category needs, a card that is text, a screenshots field of the wrong shape, a digest entry with no
  // subject or a time that is not a date, a weekly retro's write-up that is neither text nor `{ plain }`, or card drafts
  // that are no list of drafts.
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const draft = { n: 1, repository: 'example-owner/a', title: 'A draft', label: 'enhancement', problem: 'p', build: 'b', criteria: ['c'] };
  const retro = (fields) => ({ items: [{ card: 4, title: 'b4', category: 'suggested', writeUp: 'Nothing else.', proposals: [draft], ...fields }] });
  const bad = {
    writeupnumber: retro({ writeUp: 4 }),
    writeupplain: retro({ writeUp: { plain: 4 } }),
    proposalsobject: retro({ proposals: {} }),
    proposaltext: retro({ proposals: ['Proposal 1'] }),
    proposalzero: retro({ proposals: [{ ...draft, n: 0 }] }),
    proposalnotitle: retro({ proposals: [{ ...draft, title: undefined }] }),
    proposalcriteria: retro({ proposals: [{ ...draft, criteria: 'c' }] }),
    proposalboth: retro({ proposals: [{ ...draft, type: 'Task' }] }),
    proposalneither: retro({ proposals: [{ ...draft, label: undefined }] }),
    proposalworkstream: retro({ proposals: [{ ...draft, workstream: 4 }] }),
    proposalcard: retro({ proposals: [{ ...draft, card: { repository: 'example-owner/a', number: '7' } }] }),
    errorobject: { sources: [{ name: 'board', ok: false, error: { toString: null } }] },
    noerror: { sources: [{ name: 'board', ok: false }] },
    bogus: { items: [{ card: 4, title: 'b4', category: 'bogus' }] },
    bare: { items: [{ card: 4, title: 'b4', category: 'merge' }] },
    novisual: { items: [{ card: 4, title: 'b4', category: 'merge', decisionCard: 'Ship it.' }] },
    noshots: { items: [{ card: 4, title: 'b4', category: 'merge', decisionCard: 'Ship it.', screenshots: [] }] },
    halfmissing: { items: [{ card: 4, title: 'b4', category: 'merge', missing: { fact: 'no worktree' } }] },
    noquestion: { items: [{ card: 4, title: 'b4', category: 'question' }] },
    noreason: { items: [{ card: 4, title: 'b4', category: 'usage-limit' }] },
    textcard: { items: [{ card: '4', title: 'b4', category: 'question', question: 'Which one?' }] },
    heldnumber: { items: [{ card: 4, title: 'b4', category: 'question', question: 'Which one?', heldOn: 7 }] },
    heldblank: { items: [{ card: 4, title: 'b4', category: 'question', question: 'Which one?', heldOn: '   ' }] },
    noproblem: { items: [{ category: 'problem' }] },
    shotstext: { items: [{ card: 4, title: 'b4', category: 'question', question: 'Which one?', screenshots: 'shot.png' }] },
    shotsnull: { items: [{ card: 4, title: 'b4', category: 'merge', decisionCard: 'Ship it.', visual: 'none', screenshots: null }] },
    shotsobject: {
      items: [{ card: 4, title: 'b4', category: 'merge', missing: { fact: 'no worktree', next: 'make one' }, screenshots: {} }],
    },
    shotsnumbers: { items: [{ card: 4, title: 'b4', category: 'merge', decisionCard: 'Ship it.', screenshots: [1] }] },
    problemshots: { items: [{ category: 'problem', problem: 'broken', screenshots: 'shot.png' }] },
    nosubject: { digest: [{ sha: 'c1', at: '2026-11-09T09:00:00Z' }] },
    badtime: { digest: [{ sha: 'c1', at: 'yesterday', subject: 'merge c1' }] },
    badfetch: { fetchedAt: 'soon' },
  };
  const names = ['good', ...Object.keys(bad)];
  for (const name of names) mkdirSync(join(root, name));
  const collectors = {
    good: () => collectorDocument({ items: [{ card: 3, title: 'g3', category: 'question', question: 'Which one?' }] }),
    ...Object.fromEntries(Object.entries(bad).map(([name, fields]) => [name, () => collectorDocument(fields)])),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)]() });

  const { problems, items } = cache();
  assert.deepEqual(problems, Object.keys(bad).map(
    (name) => `${name}: the queue reader failed: its output is not a queue document`,
  ));
  assert.deepEqual(items.map((item) => item.key), [`${join(root, 'good')}#3`]);
});

test('an incomplete release receipt is reported and the repositories are still read', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const damaged = 'Machine record damaged: its release receipt is incomplete, so the panel files cannot be checked';
  const receipt = releaseReceipt();
  const damages = {
    'a tag with no files': { files: {} },
    'no tag': { release: {} },
    'a format other than 1 or 2': { format: 3 },
    'a file hash that is not a sha256': { files: { ...receipt.files, 'main.js': 'not-a-hash' } },
    'a derived hash that is not a sha256': { ...derivedReceipt(), derived: { 'layouts/fabraik.json': 'not-a-hash' } },
    'a release with only a tag': { release: { tag: 'v1.0.0' } },
    'an extra receipt key': { release: { ...RELEASE, note: 'x' } },
    'an id that is not a positive integer': { release: { ...RELEASE, id: 0 } },
    'an asset id that is text': { release: { ...RELEASE, assetId: '2' } },
    'a digest without its sha256 prefix': { release: { ...RELEASE, digest: 'a'.repeat(64) } },
    'a tag that is not a version': { release: { ...RELEASE, tag: 'latest' } },
  };

  for (const [damage, fields] of Object.entries(damages)) {
    const { home, cache } = releasedHome(t, [repository], fields);

    await refresh({
      home,
      runCollector: () => collectorDocument({ items: [{ card: 3, title: 'a3', category: 'question', question: 'Which one?' }] }),
    });

    assert.deepEqual(cache().problems, [damaged], damage);
    assert.deepEqual(cache().items.map((item) => item.key), [`${repository}#3`], damage);
  }
});

test('a format 1 and a format 2 machine record each read with no problem', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  for (const [format, receipt] of /** @type {[string, object][]} */ ([['format 1', releaseReceipt()], ['format 2', derivedReceipt()]])) {
    const { home, cache } = releasedHome(t, [repository], receipt);

    await refresh({
      home,
      runCollector: () => collectorDocument({ items: [{ card: 3, title: 'a3', category: 'question', question: 'Which one?' }] }),
    });

    assert.deepEqual(cache().problems, [], format);
    assert.deepEqual(cache().items.map((item) => item.key), [`${repository}#3`], format);
  }
});

test('a repository the machine record lists twice gives each item and problem once', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository, repository]);

  await refresh({
    home,
    runCollector: () => collectorDocument({
      sources: [{ name: 'board', ok: true }, { name: 'details', ok: false, error: 'card 4: comments unavailable' }],
      items: [{ card: 3, title: 'a3', category: 'question', question: 'Which one?' }],
      digest: [merge('c1', '2026-11-09T08:00:00Z')],
    }),
  });

  assert.deepEqual(cache().items.map((item) => item.key), [`${repository}#3`, `${repository}@c1`]);
  assert.deepEqual(cache().problems, [`${basename(repository)}: details could not be read: card 4: comments unavailable`]);
});

test('the cache is format 2 and names, in record order, the repositories whose digest was not read', async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const names = ['failed', 'good', 'nodigest'];
  for (const name of names) mkdirSync(join(root, name));
  const collectors = {
    failed: () => Promise.reject(Object.assign(new Error('Command failed: node scripts/owner-queue.mjs'), { killed: false, code: 1 })),
    good: () => collectorDocument({ digest: [merge('g1', '2026-11-09T09:00:00Z')] }),
    nodigest: () => collectorDocument({ items: [{ card: 2, title: 'n2', category: 'merge', decisionCard: 'Ship it.', visual: 'none' }], digest: null }),
  };
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({ home, runCollector: (repository) => collectors[basename(repository)]() });

  assert.equal(cache().format, 2);
  assert.deepEqual(cache().digestUnread, [join(root, 'failed'), join(root, 'nodigest')]);

  const healthy = releasedHome(t, [join(root, 'good')]);
  await refresh({ home: healthy.home, runCollector: collectors.good });
  assert.deepEqual(healthy.cache().digestUnread, []);
});

// A home whose cache holds a digest and whose Clear marks are empty, with the write lock directory present. `files()`
// reads the marks and the cache, which a refused write leaves as `before` has them.
async function lockedHome(t) {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const made = releasedHome(t, [repository]);
  const marks = join(made.state, 'dismissed.json');
  writeFileSync(marks, JSON.stringify({ format: 1, marks: {} }));
  await refresh({
    home: made.home,
    runCollector: () => collectorDocument({ digest: [merge('c2', '2026-11-09T09:00:00Z'), merge('c1', '2026-11-09T08:00:00Z')] }),
  });
  const lock = join(made.state, 'write.lock');
  mkdirSync(lock);
  const files = () => [readFileSync(marks, 'utf8'), readFileSync(join(made.state, 'queue.json'), 'utf8')];
  return { ...made, repository, marks, lock, files, before: files() };
}

test('clear-digest refuses while another write holds the lock and changes nothing', async (t) => {
  const { home, files, before } = await lockedHome(t);

  const cleared = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home], { encoding: 'utf8' });

  assert.equal(cleared.status, 1, 'clear-digest should fail while the lock is held');
  assert.match(cleared.stderr, /the queue is busy/);
  assert.deepEqual(files(), before);
});

test('refresh refuses while another write holds the lock and changes nothing', async (t) => {
  const { home, files, before } = await lockedHome(t);

  await assert.rejects(
    refresh({ home, runCollector: () => collectorDocument({ items: [{ card: 9, title: 'x9', category: 'merge', decisionCard: 'Ship it.', visual: 'none' }] }) }),
    /the queue is busy/,
  );

  assert.deepEqual(files(), before);
});

test('clear-digest removes a write lock older than a minute and proceeds', async (t) => {
  const { home, repository, marks, lock } = await lockedHome(t);
  const stale = new Date(Date.now() - 120_000);
  utimesSync(lock, stale, stale);

  const cleared = spawnSync(process.execPath, [QUEUE, 'clear-digest', '--home', home], { encoding: 'utf8' });

  assert.equal(cleared.status, 0, cleared.stderr);
  assert.deepEqual(JSON.parse(readFileSync(marks, 'utf8')), { format: 1, marks: { [repository]: 'c2' } });
  assert.equal(existsSync(lock), false, 'the lock is released once clear-digest is done');
});

test('a screenshots folder that is a link fails the refresh and nothing outside is removed', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const outside = temporaryFolder(t, 'herdr-queue-outside-');
  const { home, state } = releasedHome(t, [repository]);
  const shots = join(state, 'shots');
  symlinkSync(outside, shots, 'junction');
  // Named like a copy and two days old, so a prune that follows the link would remove it.
  const old = join(outside, `${'a'.repeat(64)}.png`);
  writeFileSync(old, 'x');
  const then = new Date(Date.now() - 48 * 3_600_000);
  utimesSync(old, then, then);

  await assert.rejects(
    refresh({ home, runCollector: () => collectorDocument() }),
    new RegExp(`${literal(shots)} is not a real folder`),
  );

  assert.equal(existsSync(old), true, 'the file outside the Herdr home is untouched');
  assert.equal(existsSync(join(state, 'queue.json')), false, 'a refused refresh writes no cache');
});

// A failed refresh names its cause to views opened later through the saved queue's `failedRead`, which only queue.mjs
// writes. Expectations from card #327's narrowed criterion 3, "a failed read stays visible until a read succeeds, also in
// a view opened during the retry", and the plan's `recordFailedRead` rules. A `shots` that is a file fails the refresh
// before it reads anything, so each test fails a refresh the same way.
const failShots = (state) => {
  const shots = join(state, 'shots');
  rmSync(shots, { recursive: true, force: true });
  writeFileSync(shots, 'not a folder');
  return shots;
};

// new behaviour
test('a failed refresh records its cause in the saved queue for views opened later, and the next successful refresh drops it', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, state, cache } = releasedHome(t, [repository]);
  const runCollector = () => collectorDocument();
  await refresh({ home, runCollector });
  const before = cache();
  const shots = failShots(state);

  let failure;
  await assert.rejects(refresh({ home, runCollector }), (error) => { failure = /** @type {Error} */ (error); return true; });
  assert.match(failure.message, new RegExp(`^${literal(shots)} is not a real folder`), 'the refresh fails with its own cause');
  assert.ok(!failure.message.includes('other views'), `a recorded failure says nothing of other views: ${failure.message}`);
  assert.deepEqual(cache(), { ...before, failedRead: failure.message }, 'the saved queue is the earlier read with the failure recorded');
  assert.equal(existsSync(join(state, 'write.lock')), false, 'the record leaves no lock behind');

  rmSync(shots);
  mkdirSync(shots);
  await refresh({ home, runCollector });
  assert.equal(Object.hasOwn(cache(), 'failedRead'), false, 'the next successful refresh drops the failure');

  // A read whose item title brings the saved queue to 50 bytes below the 1 MiB limit, the title's length found from a
  // first read's size.
  const titled = (length) => () => collectorDocument({ items: [{ card: 1, title: 'x'.repeat(length), category: 'question', question: 'Which one?' }] });
  await refresh({ home, runCollector: titled(1000) });
  const room = 1024 * 1024 - 50 - statSync(join(state, 'queue.json')).size;
  await refresh({ home, runCollector: titled(1000 + room) });
  failShots(state);
  let nearLimit;
  await assert.rejects(refresh({ home, runCollector }), (error) => { nearLimit = /** @type {Error} */ (error); return true; });
  assert.equal(cache().failedRead, nearLimit.message.slice(0, 500), 'a failure is recorded in a saved queue the writer saved near its size limit');
});

// new behaviour: the recorder never follows a link, never reads past the cache limit, never takes over a lock, and writes
// nothing it cannot read back as a format 2 queue; each refusal is named after the refresh's own cause.
test('a failed refresh keeps its own cause and records nothing in a saved queue that is absent, linked, oversized, unreadable, of another format or locked, and says why', async (t) => {
  const UNREADABLE = 'the saved queue is not one the panel can read';
  const runCollector = () => collectorDocument();
  // What a path holds: absent, a link and where it points, a folder and its time, or a file's text.
  const held = (path) => {
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info === undefined) return 'absent';
    if (info.isSymbolicLink()) return `a link to ${readlinkSync(path)}`;
    if (info.isDirectory()) return `a folder of ${info.mtimeMs}`;
    return readFileSync(path, 'utf8');
  };
  const padded = () => {
    const head = '{"format":2,"pad":"';
    const tail = '"}';
    return `${head}${'x'.repeat(1024 * 1024 + 1 - head.length - tail.length)}${tail}`;
  };
  // Each row: why, what it makes of the home before the failing refresh, returning any other path it must leave as is, and
  // the reason the failure gives for recording nothing; null leaves the row out.
  /** @type {[string, (made: { home: string, queue: string, lock: string }) => string[] | null | Promise<string[] | null>, string][]} */
  const rows = [
    ['absent', () => [], 'there is no saved queue to carry it'],
    ['a link to an outside format 2 queue', async ({ home, queue }) => {
      await refresh({ home, runCollector });
      const outside = join(temporaryFolder(t, 'herdr-queue-outside-'), 'queue.json');
      writeFileSync(outside, readFileSync(queue));
      rmSync(queue);
      try {
        symlinkSync(outside, queue, 'file');
      } catch (error) {
        // Windows without Developer Mode or administrator rights refuses an unprivileged file symlink with EPERM.
        if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
        t.diagnostic('this account cannot create a file symlink, so the linked queue case is left out');
        return null;
      }
      return [outside];
    }, UNREADABLE],
    ['1 048 577 bytes', ({ queue }) => { writeFileSync(queue, padded()); return []; }, UNREADABLE],
    ['not JSON', ({ queue }) => { writeFileSync(queue, '{'); return []; }, UNREADABLE],
    ['format 1', async ({ home, queue }) => {
      await refresh({ home, runCollector });
      writeFileSync(queue, JSON.stringify({ ...JSON.parse(readFileSync(queue, 'utf8')), format: 1 }));
      return [];
    }, UNREADABLE],
    ['locked by a write lock two minutes old', async ({ home, lock }) => {
      await refresh({ home, runCollector });
      mkdirSync(lock);
      const stale = new Date(Date.now() - 120_000);
      utimesSync(lock, stale, stale);
      return [];
    }, 'another write held the queue'],
  ];
  for (const [why, prepare, reason] of rows) {
    const repository = temporaryFolder(t, 'herdr-queue-repo-');
    const { home, state } = releasedHome(t, [repository]);
    const queue = join(state, 'queue.json');
    const lock = join(state, 'write.lock');
    const others = await prepare({ home, queue, lock });
    if (others === null) continue;
    const paths = [queue, lock, ...others];
    const shots = failShots(state);
    const before = paths.map(held);

    await assert.rejects(
      refresh({ home, runCollector }),
      new RegExp(`^Error: ${literal(shots)} is not a real folder.*; other views were not told: ${literal(reason)}$`),
      `${why}: the refresh fails with its own cause, then why nothing was recorded`,
    );
    assert.deepEqual(paths.map(held), before, `${why}: the saved queue, any link and its target, and any lock are unchanged`);
  }
});

// new behaviour: the read identifier a refresh prints is the one it saved, so a view can tell its own read from another's
// begun in the same millisecond. Expectation from the plan's Read identifier rule.
test('refresh prints the identifier it saved as the cache\'s readId, and each refresh saves a new one', (t) => {
  const { home, cache } = releasedHome(t, []);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args], { encoding: 'utf8' });
  const ids = [1, 2].map((run) => {
    const refreshed = queue('refresh', '--home', home);
    assert.equal(refreshed.status, 0, refreshed.stderr);
    const printed = refreshed.stdout.trim();
    assert.notEqual(printed, '', `refresh ${run} prints an identifier`);
    assert.equal(printed, cache().readId, `refresh ${run} prints the readId it saved`);
    return printed;
  });
  assert.notEqual(ids[0], ids[1], 'each refresh saves a new identifier');

  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'),
    `process.stdout.write(${JSON.stringify(JSON.stringify(collectorDocument({})))});\n`);
  const reading = releasedHome(t, [repository]);
  const read = queue('refresh', '--home', reading.home);
  assert.equal(read.status, 0, read.stderr);
  assert.notEqual(read.stdout.trim(), '', 'a refresh that reads a repository prints an identifier');
  assert.equal(read.stdout.trim(), reading.cache().readId, 'a refresh that reads a repository prints the readId it saved');
});

// `act <key> <action> <version> [<reply>]` hands a panel answer to the repository's own queue reader. The stub reader
// prints its document when run with no argument and, with arguments, records them and the folder it ran in, so a
// refusal is seen as nothing recorded.
test('queue act refuses an unknown key, an item without a version, an item whose card is not a positive integer and any other argument shape', (t) => {
  const version = 'c'.repeat(64);
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'acts.jsonl');
  mkdirSync(join(repository, 'scripts'));
  const document = collectorDocument({ items: [
    { card: 5, title: 'a5', category: 'merge', decisionCard: 'Ship it.', visual: 'none', version },
    { card: 6, title: 'a6', category: 'merge', decisionCard: 'Ship it.', visual: 'none' },
  ] });
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `if (args.length > 0) appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
    `else process.stdout.write(${JSON.stringify(JSON.stringify(document))});`,
    '',
  ].join('\n'));
  const { home, state } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args], { encoding: 'utf8' });
  const forwarded = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const refreshed = queue('refresh', '--home', home);
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const key = `${repository}#5`;

  for (const shape of [
    ['act', '--home', home],
    ['act', key, 'park', '--home', home],
    ['act', key, 'answer', version, 'Blue.', 'extra', '--home', home],
    ['act', key, 'park', version],
    ['act', key, 'park', version, '--home', home, '--all'],
    ['act', key, 'park', '--home', join(repository, 'no-such-home')],
    ['act', key, 'pick', version, '--home', home],
    ['act', key, 'pick', version, '0', '--home', home],
    ['act', key, 'pick', version, 'one', '--home', home],
    ['act', key, 'pick', version, '1', '2', '--home', home],
  ]) {
    const refused = queue(...shape);
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  assert.deepEqual(forwarded(), [], 'a refused shape runs no queue reader');

  for (const [why, other] of [['an unknown key', `${repository}#9`], ['an item without a version', `${repository}#6`]]) {
    const refused = queue('act', other, 'park', version, '--home', home);
    assert.equal(refused.status, 1, `${why}: ${refused.stderr}`);
    assert.deepEqual(forwarded(), [], `${why} runs no queue reader`);
  }

  // The positive control: the cached item with its version reaches the reader, run in its repository.
  const acted = queue('act', key, 'park', version, '--home', home);
  assert.equal(acted.status, 0, acted.stderr);
  assert.deepEqual(forwarded().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })),
    [{ args: ['act', '--card=5', '--action=park', `--version=${version}`], cwd: realpathSync(repository) }]);
  // Yes is no panel action: it is refused as any other word is, and runs no queue reader.
  const yes = queue('act', key, 'yes', version, '--home', home);
  assert.deepEqual({ status: yes.status, stderr: yes.stderr }, { status: 2, stderr: QUEUE_USAGE }, 'yes is not an act action');
  assert.equal(forwarded().length, 1, 'a refused yes runs no queue reader');

  // A saved cache whose item names a card that is not a positive GitHub issue number is refused before any reader runs.
  const cachePath = join(state, 'queue.json');
  const saved = JSON.parse(readFileSync(cachePath, 'utf8'));
  for (const card of ['ENG-7', 0, -7]) {
    const label = JSON.stringify(card);
    const items = saved.items.map((item) => (item.key === key ? { ...item, card } : item));
    writeFileSync(cachePath, JSON.stringify({ ...saved, items }));
    const keyed = queue('act', key, 'park', version, '--home', home);
    const refusal = `${key}: the cached item's card is not a GitHub issue number`;
    assert.equal(keyed.status, 1, `${label}: ${keyed.stderr}`);
    assert.ok(keyed.stderr.includes(refusal), `${label}: ${keyed.stderr}`);
    assert.equal(forwarded().length, 1, `an item whose card is ${label} runs no queue reader`);
  }
});

// A merge answer goes to the coordinator, so its reader verb is `relay`; a question answer and a merge put aside keep `act`.
test('queue act hands a merge answer to its reader as relay and a question answer as act', (t) => {
  const [mergeVersion, questionVersion] = ['c'.repeat(64), 'd'.repeat(64)];
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'acts.jsonl');
  mkdirSync(join(repository, 'scripts'));
  const document = collectorDocument({ items: [
    { card: 5, title: 'a5', category: 'merge', decisionCard: 'Ship it.', visual: 'none', version: mergeVersion },
    { card: 6, title: 'a6', category: 'question', question: 'Which colour?', answerable: true, version: questionVersion },
  ] });
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `if (args.length > 0) appendFileSync(${JSON.stringify(record)}, JSON.stringify(args) + '\\n');`,
    `else process.stdout.write(${JSON.stringify(JSON.stringify(document))});`,
    '',
  ].join('\n'));
  const { home } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args], { encoding: 'utf8' });
  const forwarded = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const refreshed = queue('refresh', '--home', home);
  assert.equal(refreshed.status, 0, refreshed.stderr);

  for (const shape of [
    ['act', `${repository}#5`, 'answer', mergeVersion, 'yes'],
    ['act', `${repository}#6`, 'answer', questionVersion, 'Blue.'],
    ['act', `${repository}#5`, 'park', mergeVersion],
  ]) {
    const acted = queue(...shape, '--home', home);
    assert.equal(acted.status, 0, `${JSON.stringify(shape)}: ${acted.stderr}`);
  }
  assert.deepEqual(forwarded(), [
    ['relay', '--card=5', `--version=${mergeVersion}`, '--reply=yes'],
    ['act', '--card=6', '--action=answer', `--version=${questionVersion}`, '--reply=Blue.'],
    ['act', '--card=5', '--action=park', `--version=${mergeVersion}`],
  ]);
});

test('queue act forwards a pick with its proposal number', (t) => {
  const version = 'c'.repeat(64);
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'acts.jsonl');
  mkdirSync(join(repository, 'scripts'));
  const proposals = [1, 2].map((n) => ({ n, repository: 'example-owner/a', title: `Proposal ${n}`, label: 'enhancement', problem: 'p', build: 'b', criteria: ['c'] }));
  const document = collectorDocument({ items: [{ card: 5, title: 'a5', category: 'suggested', version, writeUp: 'Nothing else.', proposals }] });
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `if (args.length > 0) appendFileSync(${JSON.stringify(record)}, JSON.stringify(args) + '\\n');`,
    `else process.stdout.write(${JSON.stringify(JSON.stringify(document))});`,
    '',
  ].join('\n'));
  const { home } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args], { encoding: 'utf8' });
  const refreshed = queue('refresh', '--home', home);
  assert.equal(refreshed.status, 0, refreshed.stderr);

  const picked = queue('act', `${repository}#5`, 'pick', version, '2', '--home', home);
  assert.equal(picked.status, 0, picked.stderr);
  assert.deepEqual(readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)),
    [['act', '--card=5', '--action=pick', `--version=${version}`, '--proposal=2']]);
});

// `act` hands the reader's undo record, the text after `owner-queue: undo record ` on its last line, to the panel on
// stdout, and `undo <key> <action> <record>` runs the reader's `undo` in a repository the machine record lists. Two
// folders hold the same stub reader, which records its arguments and folder to the one acts.jsonl and answers as the
// reader's entry does; only `repository` is listed.
test("queue act passes on its reader's undo record, and queue undo runs only in a listed repository with a well-formed request", (t) => {
  const versions = { 5: 'c'.repeat(64), 7: 'd'.repeat(64) };
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const unlisted = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'acts.jsonl');
  const document = collectorDocument({ items: [5, 7].map((card) => (
    { card, title: `a${card}`, category: 'merge', decisionCard: 'Ship it.', visual: 'none', version: versions[card] }
  )) });
  for (const folder of [repository, unlisted]) {
    mkdirSync(join(folder, 'scripts'));
    writeFileSync(join(folder, 'scripts', 'owner-queue.mjs'), [
      "import { appendFileSync } from 'node:fs';",
      'const args = process.argv.slice(2);',
      `if (args.length === 0) process.stdout.write(${JSON.stringify(JSON.stringify(document))});`,
      'else {',
      `  appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
      "  if (args[0] === 'act' && args[1] === '--card=5') process.stdout.write('owner-queue: card 5: park written\\nowner-queue: undo record {\"r\":5}\\n');",
      "  else if (args[0] === 'act') process.stdout.write('owner-queue: card 7: park written\\n');",
      "  else if (args.includes('--record={\"r\":\"moved\"}')) {",
      "    process.stderr.write('owner-queue: card 5 moved since it was put aside: it is now in Ready\\n');",
      '    process.exitCode = 1;',
      "  } else process.stdout.write('owner-queue: card 5: park taken back\\n');",
      '}',
      '',
    ].join('\n'));
  }
  const { home } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const forwarded = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const refreshed = queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const key = `${repository}#5`;

  const parked = queue('act', key, 'park', versions[5]);
  assert.deepEqual({ status: parked.status, stdout: parked.stdout }, { status: 0, stdout: '{"r":5}\n' }, parked.stderr);
  const unrecorded = queue('act', `${repository}#7`, 'park', versions[7]);
  assert.deepEqual({ status: unrecorded.status, stdout: unrecorded.stdout }, { status: 0, stdout: '' }, unrecorded.stderr);

  const taken = queue('undo', key, 'park', '{"r":5}');
  assert.equal(taken.status, 0, taken.stderr);
  assert.deepEqual(forwarded().at(-1), { args: ['undo', '--card=5', '--action=park', '--record={"r":5}'], cwd: realpathSync(repository) });
  const moved = queue('undo', key, 'park', '{"r":"moved"}');
  assert.equal(moved.status, 1, moved.stderr);
  assert.ok(moved.stderr.includes('card 5 moved since it was put aside: it is now in Ready'), moved.stderr);

  const before = forwarded().length;
  const elsewhere = queue('undo', `${unlisted}#5`, 'park', '{"r":5}');
  assert.equal(elsewhere.status, 1, elsewhere.stderr);
  assert.equal(forwarded().length, before, 'an unlisted repository runs no queue reader');
  assert.ok(forwarded().every(({ cwd }) => realpathSync(cwd) !== realpathSync(unlisted)));

  for (const shape of [['undo', key, 'answer', 'x'], ['undo', 'nokey', 'park', 'x']]) {
    const refused = queue(...shape);
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  assert.equal(forwarded().length, before, 'a refused shape runs no queue reader');
});

// Two folders hold the same stub reader, which records its arguments and folder to the one moves.jsonl and, as the
// reader's `move` does, writes its log line to standard output; only `repository` is listed in the machine record.
function moveReaders(t) {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const unlisted = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'moves.jsonl');
  for (const folder of [repository, unlisted]) {
    mkdirSync(join(folder, 'scripts'));
    writeFileSync(join(folder, 'scripts', 'owner-queue.mjs'), [
      "import { appendFileSync } from 'node:fs';",
      'const args = process.argv.slice(2);',
      `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
      "process.stdout.write('owner-queue: card 5: move written\\n');",
      '',
    ].join('\n'));
  }
  const { home } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const forwarded = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  return { repository, unlisted, home, queue, forwarded };
}

// `move <key> <move> <version> [<place>]` hands a Board move to the repository's own queue reader and prints nothing.
test("queue move forwards its card, move, version and any place to the listed repository's reader and prints nothing", (t) => {
  const { repository, queue, forwarded } = moveReaders(t);
  const versions = { ready: 'a'.repeat(64), backlog: 'b'.repeat(64), up: '0123456789abcdef'.repeat(4), place: 'e'.repeat(64) };

  for (const [card, move, ...place] of [[5, 'ready'], [6, 'backlog'], [7, 'up'], [8, 'place', '3']]) {
    const moved = queue('move', `${repository}#${card}`, move, versions[move], ...place);
    assert.deepEqual({ status: moved.status, stdout: moved.stdout }, { status: 0, stdout: '' }, `${move}: ${moved.stderr}`);
  }
  assert.deepEqual(forwarded().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })), [
    { args: ['move', '--card=5', '--move=ready', `--version=${versions.ready}`], cwd: realpathSync(repository) },
    { args: ['move', '--card=6', '--move=backlog', `--version=${versions.backlog}`], cwd: realpathSync(repository) },
    { args: ['move', '--card=7', '--move=up', `--version=${versions.up}`], cwd: realpathSync(repository) },
    { args: ['move', '--card=8', '--move=place', `--version=${versions.place}`, '--to=3'], cwd: realpathSync(repository) },
  ]);
});

test('queue move runs only in a listed repository and refuses any other argument shape', async (t) => {
  const version = 'c'.repeat(64);
  const { repository, unlisted, home, queue, forwarded } = moveReaders(t);
  const key = `${repository}#5`;
  const printed = t.mock.method(console, 'error', () => {});

  const elsewhere = queue('move', `${unlisted}#5`, 'ready', version);
  assert.deepEqual(
    { status: elsewhere.status, stdout: elsewhere.stdout, stderr: elsewhere.stderr },
    { status: 1, stdout: '', stderr: `queue: ${unlisted}#5: the machine record does not list ${unlisted}\n` },
  );
  assert.deepEqual(forwarded(), [], 'an unlisted repository runs no queue reader');

  const spawned = queue('move', key, 'ready');
  assert.deepEqual({ status: spawned.status, stderr: spawned.stderr }, { status: 2, stderr: QUEUE_USAGE });
  // The other shapes run in process through `main`; the spawned refusal above proves the entry reaches it.
  const refusedIn = async (shape) => {
    printed.mock.resetCalls();
    const code = await queueMain(shape);
    assert.deepEqual({ code, printed: printed.mock.calls.map(({ arguments: args }) => args) }, { code: 2, printed: [[QUEUE_USAGE.trimEnd()]] }, JSON.stringify(shape));
  };
  for (const shape of [
    ['move', key, 'ready', 'c'.repeat(63)],
    ['move', key, 'ready', 'c'.repeat(65)],
    ['move', key, 'ready', 'C'.repeat(64)],
    ['move', key, 'ready', 'g'.repeat(64)],
    ['move', key, 'sideways', version],
    ['move', key, 'park', version],
    ['move', 'nokey', 'ready', version],
    ['move', key, 'ready', version, 'extra'],
    ['move', key, 'place', version],
    ['move', key, 'place', version, '0'],
    ['move', key, 'place', version, 'x'],
    ['move', key, 'up', version, '2'],
    ['move', key, 'place', version, '2', 'extra'],
  ]) await refusedIn([...shape, '--home', home]);
  for (const shape of [
    ['move', key, 'ready', version],
    ['move', key, 'ready', version, '--home', home, '--all'],
  ]) await refusedIn(shape);
  assert.deepEqual(forwarded(), [], 'a refused shape runs no queue reader');
});

// `show-first <key> <on|off>` hands a card's Show me first state to the repository's own queue reader and prints nothing.
test("queue show-first forwards its card and state to the listed repository's reader and prints nothing", (t) => {
  const { repository, queue, forwarded } = moveReaders(t);

  for (const [card, state] of [[5, 'on'], [6, 'off']]) {
    const marked = queue('show-first', `${repository}#${card}`, state);
    assert.deepEqual({ status: marked.status, stdout: marked.stdout }, { status: 0, stdout: '' }, `${state}: ${marked.stderr}`);
  }
  assert.deepEqual(forwarded().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })), [
    { args: ['show-first', '--card=5', '--state=on'], cwd: realpathSync(repository) },
    { args: ['show-first', '--card=6', '--state=off'], cwd: realpathSync(repository) },
  ]);
});

test('queue show-first runs only in a listed repository and refuses any other argument shape', (t) => {
  const { repository, unlisted, home, queue, forwarded } = moveReaders(t);
  const key = `${repository}#5`;

  const elsewhere = queue('show-first', `${unlisted}#5`, 'on');
  assert.deepEqual(
    { status: elsewhere.status, stdout: elsewhere.stdout, stderr: elsewhere.stderr },
    { status: 1, stdout: '', stderr: `queue: ${unlisted}#5: the machine record does not list ${unlisted}\n` },
  );
  assert.deepEqual(forwarded(), [], 'an unlisted repository runs no queue reader');

  for (const shape of [
    ['show-first'],
    ['show-first', key],
    ['show-first', 'on'],
    ['show-first', key, 'toggle'],
    ['show-first', key, 'ON'],
    ['show-first', key, 'ready'],
    ['show-first', 'nokey', 'on'],
    ['show-first', key, 'on', 'extra'],
  ]) {
    const refused = queue(...shape);
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  for (const shape of [
    ['show-first', key, 'on'],
    ['show-first', key, 'on', '--home', home, '--all'],
  ]) {
    const refused = spawnSync(process.execPath, [QUEUE, ...shape], { encoding: 'utf8' });
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  assert.deepEqual(forwarded(), [], 'a refused shape runs no queue reader');
});

// --- Settings routes: `settings-read`, `settings-cap` and `settings-save` ---
//
// Each registered repository's `scripts/settings.mjs` is a stub that records its arguments and folder to one
// settings.jsonl and prints the first of its `replies` whose `command` is its first argument and whose `arg`, where it has
// one, is among the others. The stub's output and the recorded arguments are written by hand from the plan's routes.

// The schema and seats a reader's `state` prints, as `SETTINGS_SCHEMA` and a snapshot hold them, less each seat's `path`.
const STUB_SCHEMA = {
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  waitLevels: ['always', 'on-screen', 'when-needed'],
  claudeFallbackModels: ['claude-opus-5-5-low', 'claude-opus-5-5-medium', 'claude-opus-5-5-high', 'claude-sonnet-5-5-low', 'claude-sonnet-5-5-medium', 'claude-sonnet-5-5-high'],
  seats: {
    claude: { models: ['opus', 'sonnet', 'haiku', 'fable'], settings: ['model', 'effort', 'maxTurns'], turnCaps: { oracle: 90, 'security-reviewer': 150 } },
    codex: { models: ['gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol'], settings: ['model', 'model_reasoning_effort'] },
  },
};
const claudeStubSeat = (seat, shipped, override, changed, turnCap) => ({ runtime: 'claude', seat, shipped, override, changed, turnCap });
const codexStubSeat = (seat, shipped, override, changed) => ({ runtime: 'codex', seat, shipped, override, changed });
const stubSeats = (oracleTurns) => [
  claudeStubSeat('oracle', { model: 'opus', effort: 'high', maxTurns: 90 }, { maxTurns: oracleTurns }, ['maxTurns'], 90),
  codexStubSeat('builder', { model: 'gpt-6.1-sol', model_reasoning_effort: 'medium' }, {}, []),
];
const stubState = ({ cap, seats = stubSeats(60), runtimes = ['claude', 'codex'], schema = STUB_SCHEMA }) => JSON.stringify({
  readAt: '2026-11-09T12:00:00.000Z', cap, schema, project: { oid: 'a'.repeat(40), runtimes, settings: { planApproval: false }, seats },
});

function settingsReader(record, replies) {
  return [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
    `const replies = ${JSON.stringify(replies)};`,
    'const reply = replies.find(({ command, arg }) => args[0] === command && (arg === undefined || args.includes(arg)));',
    "if (reply === undefined) { process.stderr.write('this stub takes no ' + args.join(' ')); process.exit(3); }",
    'process.stderr.write(reply.stderr ?? "");',
    'process.stdout.write(reply.stdout ?? "");',
    'process.exitCode = reply.status ?? 0;',
    '',
  ].join('\n');
}

function installSettingsReader(folder, record, replies) {
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  writeFileSync(join(folder, 'scripts', 'settings.mjs'), settingsReader(record, replies));
}

const settingsCalls = (record) => recordedCalls(record).map(({ args, cwd }) => JSON.stringify({ args, cwd })).sort();
const settingsCall = (args, cwd) => JSON.stringify({ args, cwd });

const OLDER_RELEASE = 'its Fabraik release has no settings reader; update it to read its settings here';
const NO_DOCUMENT = 'its settings reader printed no settings document';

test("queue settings-read gathers each listed project's settings and names an older or failing reader as a problem", (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  const [first, older, exit2, fails] = ['first', 'older', 'exit2', 'fails'].map((name) => {
    const folder = join(base, name);
    mkdirSync(folder);
    return folder;
  });
  const homeSeats = [claudeStubSeat('oracle', { model: 'opus', effort: 'high', maxTurns: 90 }, {}, [], 90)];
  const cloneSeats = [codexStubSeat('builder', { model: 'gpt-6.1-sol', model_reasoning_effort: 'medium' }, { model_reasoning_effort: 'high' }, ['model_reasoning_effort'])];
  // The real reader prints each seat with its `path`, which the queue drops unread.
  const pathed = stubSeats(60).map((seat) => ({ ...seat, path: seat.runtime === 'claude' ? `.claude/agents/${seat.seat}.md` : `.codex/agents/${seat.seat}.toml` }));
  installSettingsReader(first, record, [{ command: 'state', stdout: stubState({ cap: 3, seats: pathed }) }]);
  // `older` has no `scripts/settings.mjs` at all.
  installSettingsReader(exit2, record, [{ command: 'state', status: 2, stderr: 'usage: node scripts/settings.mjs main <key>=<value>\n' }]);
  installSettingsReader(fails, record, [{ command: 'state', status: 1, stderr: 'settings: main could not be fetched from origin\n' }]);
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  installSettingsReader(route.homeRepository, record, [
    { command: 'state', arg: `--project=${ENROLLED}`, stdout: stubState({ cap: 7, seats: cloneSeats, runtimes: ['codex'] }) },
    { command: 'state', stdout: stubState({ cap: 7, seats: homeSeats, runtimes: ['claude'] }) },
  ]);
  installSettingsReader(route.clone, productRecord, [{ command: 'state', stdout: stubState({ cap: 9 }) }]);
  const { home } = releasedHome(t, [first, older, exit2, fails, route.homeRepository]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const document = JSON.parse(read.stdout);
  assert.ok(!Number.isNaN(Date.parse(document.readAt)), 'it carries the time it read');
  assert.deepEqual(document.cap, { value: 3 }, "the cap is the first registered repository's");
  const byRepository = (repository) => document.projects.find((project) => project.repository === repository);
  assert.deepEqual(document.projects.map(({ repository }) => repository).sort(),
    [first, older, exit2, fails, route.homeRepository, route.clone].sort());
  const settingsOf = ({ runtimes, schema, seats }) => ({ runtimes, schema, seats });
  assert.deepEqual(settingsOf(byRepository(first)), { runtimes: ['claude', 'codex'], schema: STUB_SCHEMA, seats: stubSeats(60) });
  assert.deepEqual(settingsOf(byRepository(route.homeRepository)), { runtimes: ['claude'], schema: STUB_SCHEMA, seats: homeSeats });
  assert.deepEqual(settingsOf(byRepository(route.clone)), { runtimes: ['codex'], schema: STUB_SCHEMA, seats: cloneSeats }, "an enrolled clone is read through its Home");
  for (const repository of [older, exit2]) {
    const entry = byRepository(repository);
    assert.deepEqual({ problem: entry.problem, seats: entry.seats }, { problem: OLDER_RELEASE, seats: undefined }, repository);
  }
  assert.ok(byRepository(fails).problem.includes('main could not be fetched from origin'), JSON.stringify(byRepository(fails)));
  assert.equal(byRepository(fails).seats, undefined);
  assert.deepEqual(settingsCalls(record), [
    settingsCall(['state'], first),
    settingsCall(['state'], exit2),
    settingsCall(['state'], fails),
    settingsCall(['state'], route.homeRepository),
    settingsCall(['state', `--project=${ENROLLED}`, `--clone=${route.clone}`], route.homeRepository),
  ].sort());
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");
});

test('queue settings-read refuses a reader document of the wrong shape as a problem line, keeping the other projects', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const withProject = (change) => JSON.stringify({ ...document, project: { ...document.project, ...change } });
  const hostile = {
    notJson: 'this is not a settings document',
    noProject: JSON.stringify({ readAt: document.readAt, cap: 3, schema: STUB_SCHEMA }),
    dashedValue: withProject({ seats: [claudeStubSeat('oracle', { model: '--project=x', effort: 'high', maxTurns: 90 }, {}, [], 90)] }),
    badSeatName: withProject({ seats: [claudeStubSeat('../oracle', { model: 'opus', effort: 'high', maxTurns: 90 }, {}, [], 90)] }),
    badRuntime: withProject({ runtimes: ['Claude Code'] }),
    badNumber: withProject({ seats: [claudeStubSeat('oracle', { model: 'opus', effort: 'high', maxTurns: 1.5 }, {}, [], 90)] }),
  };
  const good = join(base, 'good');
  installSettingsReader(good, record, [{ command: 'state', stdout: stubState({ cap: 3 }) }]);
  const folders = Object.entries(hostile).map(([name, stdout]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout }]);
    return [name, folder];
  });
  const { home } = releasedHome(t, [good, ...folders.map(([, folder]) => folder)]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const projects = JSON.parse(read.stdout).projects;
  assert.deepEqual(projects.find(({ repository }) => repository === good).seats, stubSeats(60), 'the other project is still drawn');
  for (const [name, folder] of folders) {
    const entry = projects.find(({ repository }) => repository === folder);
    assert.deepEqual({ name, problem: entry.problem, seats: entry.seats }, { name, problem: NO_DOCUMENT, seats: undefined });
  }
});

test('queue settings-save runs only in a listed repository, routes an enrolled clone through its Home, and returns the commit', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  const listed = join(base, 'listed');
  const unlisted = join(base, 'unlisted');
  const COMMIT = 'a1'.repeat(20);
  const LONG_COMMIT = 'b2'.repeat(32);
  const OPUS = 'seat.claude.oracle.model=opus';
  const HIGH = 'seat.codex.builder.model_reasoning_effort=high';
  const TURNS = 'seat.claude.oracle.maxTurns=60';
  const replies = (commit) => [
    { command: 'main', arg: TURNS, status: 1, stderr: 'settings: refused one\nsettings: refused two\n' },
    { command: 'main', arg: HIGH, stdout: 'Nothing to save\n', stderr: 'Checking main\n' },
    { command: 'main', arg: OPUS, stdout: `Saved to main as ${commit}\n`, stderr: 'Checking main\nPushing main\n' },
  ];
  installSettingsReader(listed, record, replies(COMMIT));
  installSettingsReader(unlisted, record, replies(COMMIT));
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  installSettingsReader(route.homeRepository, record, replies(LONG_COMMIT));
  installSettingsReader(route.clone, productRecord, replies(COMMIT));
  const { home } = releasedHome(t, [listed, route.homeRepository]);
  const save = (...args) => spawnSync(process.execPath, [QUEUE, 'settings-save', ...args, '--home', home], { encoding: 'utf8' });
  const outcome = ({ status, stdout }) => ({ status, saved: stdout === '' ? undefined : JSON.parse(stdout) });

  const saved = save(listed, OPUS, 'seat.claude.oracle.effort=default');
  assert.deepEqual(outcome(saved), { status: 0, saved: { saved: COMMIT } }, saved.stderr);
  assert.equal(saved.stdout.trim(), JSON.stringify({ saved: COMMIT }), 'one JSON line');
  const nothing = save(listed, HIGH);
  assert.deepEqual(outcome(nothing), { status: 0, saved: { saved: null } }, nothing.stderr);
  const refused = save(listed, TURNS);
  assert.deepEqual({ status: refused.status, stdout: refused.stdout }, { status: 1, stdout: '' });
  assert.ok(refused.stderr.includes('settings: refused one settings: refused two'), refused.stderr);

  const enrolled = save(route.clone, OPUS);
  assert.deepEqual(outcome(enrolled), { status: 0, saved: { saved: LONG_COMMIT } }, enrolled.stderr);
  assert.deepEqual(settingsCalls(record), [
    settingsCall(['main', OPUS, 'seat.claude.oracle.effort=default'], listed),
    settingsCall(['main', HIGH], listed),
    settingsCall(['main', TURNS], listed),
    settingsCall(['main', OPUS, `--project=${ENROLLED}`, `--clone=${route.clone}`], route.homeRepository),
  ].sort());
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");

  const before = recordedCalls(record).length;
  const elsewhere = save(unlisted, OPUS);
  assert.equal(elsewhere.status, 1, elsewhere.stderr);
  assert.equal(elsewhere.stdout, '');
  assert.ok(elsewhere.stderr.includes(`the machine record does not list ${unlisted}`), elsewhere.stderr);
  assert.equal(recordedCalls(record).length, before, 'an unlisted repository runs no settings reader');
});

test('queue settings-cap and settings-save refuse malformed operands with the usage before running anything', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const [first, second] = ['first', 'second'].map((name) => join(base, name));
  const replies = [
    { command: 'machine', arg: 'cap=off', stdout: 'The cap is saved and applies at once.\n' },
    { command: 'machine', arg: 'cap=1', status: 1, stdout: 'This repository has Herdr turned off.\n' },
  ];
  for (const folder of [first, second]) installSettingsReader(folder, record, replies);
  const { home } = releasedHome(t, [first, second]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });

  // The valid forms run in the first registered repository, so the refusals below are the only thing keeping a stub quiet.
  const set = queue('settings-cap', 'off');
  assert.deepEqual({ status: set.status, stdout: set.stdout }, { status: 0, stdout: 'The cap is saved and applies at once.\n' }, set.stderr);
  const failed = queue('settings-cap', '1');
  assert.equal(failed.status, 1);
  assert.ok(failed.stderr.includes('This repository has Herdr turned off.'), failed.stderr);
  assert.deepEqual(settingsCalls(record), [
    settingsCall(['machine', 'cap=off'], first),
    settingsCall(['machine', 'cap=1'], first),
  ].sort());

  const SAVE = 'seat.claude.oracle.model=opus';
  const refusals = [
    ['settings-cap'], ['settings-cap', 'on'], ['settings-cap', '0'], ['settings-cap', '01'], ['settings-cap', '-1'],
    ['settings-cap', '--cap=off'], ['settings-cap', '1.5'], ['settings-cap', 'OFF'], ['settings-cap', ''], ['settings-cap', 'off', '3'],
    ['settings-save'], ['settings-save', first],
    ['settings-save', first, 'model=opus'],
    ['settings-save', first, 'seat.claude.oracle.model'],
    ['settings-save', first, 'seat.claude.oracle.model='],
    ['settings-save', first, 'seat.claude.oracle=opus'],
    ['settings-save', first, 'seat.Claude.oracle.model=opus'],
    ['settings-save', first, 'seat.claude.oracle.model=-opus'],
    ['settings-save', first, 'seat.claude.oracle.model=--clone=/x'],
    ['settings-save', first, 'seat.claude.oracle.model=op us'],
    ['settings-save', first, SAVE, '--project=x'],
    ['settings-save', first, SAVE, 'seat.claude.oracle.effort=--x'],
  ];
  for (const shape of refusals) {
    const refused = queue(...shape);
    assert.equal(refused.status, 2, JSON.stringify(shape));
    assert.equal(refused.stdout, '', JSON.stringify(shape));
    const [usage, ...rest] = refused.stderr.split('\n');
    assert.deepEqual(rest, [''], `${JSON.stringify(shape)}: the usage is one line`);
    assert.ok(usage.startsWith('usage: node queue.mjs refresh'), JSON.stringify(shape));
    for (const command of ['settings-read', 'settings-cap', 'settings-save']) assert.ok(usage.includes(command), `the usage names ${command}`);
  }
  assert.equal(settingsCalls(record).length, 2, 'a refused shape runs no settings reader');
});

// Two folders hold the same stub reader, which records its arguments and folder to the one reports.jsonl and prints the
// text of the `report.txt` beside its `scripts/` folder, as the reader's `report` prints its document; only `repository`
// is listed in the machine record. `reading(document)` sets what both readers print, a document as JSON or text.
function reportReaders(t) {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const unlisted = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'reports.jsonl');
  for (const folder of [repository, unlisted]) {
    mkdirSync(join(folder, 'scripts'));
    writeFileSync(join(folder, 'scripts', 'owner-queue.mjs'), [
      "import { appendFileSync, readFileSync } from 'node:fs';",
      'const args = process.argv.slice(2);',
      `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
      "process.stdout.write(readFileSync(new URL('../report.txt', import.meta.url), 'utf8'));",
      '',
    ].join('\n'));
  }
  const { home } = releasedHome(t, [repository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const forwarded = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const reading = (document) => {
    for (const folder of [repository, unlisted]) {
      writeFileSync(join(folder, 'report.txt'), typeof document === 'string' ? document : JSON.stringify(document));
    }
  };
  const shots = join(home, 'fabraik-queue', 'shots');
  const stored = () => (existsSync(shots) ? readdirSync(shots).sort() : []);
  return { repository, unlisted, home, shots, queue, forwarded, reading, stored };
}

const MERGE_SHA = 'd'.repeat(40);
const PNG_HEAD = Buffer.from('89504e470d0a1a0a', 'hex');
const reportDocument = (fields) => ({
  format: 1,
  sha: MERGE_SHA,
  pull: { number: 12, title: 'Show the report', url: 'https://github.com/o/r/pull/12' },
  card: { number: 9, title: 'Merged work shows its report' },
  changed: 'The queue panel shows a report.',
  checks: ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'],
  noScreen: false,
  outcome: 'nothing',
  level: 'when-needed',
  screenshots: [],
  ...fields,
});

// `report <key>` hands one merge's report, `<repository>@<sha>`, to the repository's reader, keeps each screenshot's
// bytes in `shots/` as `withShotCopies` does, and prints the reader's document with each `{alt, type, data}` replaced by
// `{alt, path}`: the copy's place, which Herdr's image() draws, and never the bytes.
test("queue report stores a merge's screenshots in shots and prints its report with their paths", (t) => {
  const { repository, home, shots, queue, forwarded, reading, stored } = reportReaders(t);
  const key = `${repository}@${MERGE_SHA}`;
  const first = Buffer.concat([PNG_HEAD, Buffer.from('first screenshot')]);
  const second = Buffer.concat([PNG_HEAD, Buffer.from('second screenshot')]);
  const document = reportDocument({
    screenshots: [
      { alt: 'screenshot-1 aaa', type: 'png', data: first.toString('base64') },
      { alt: 'screenshot-2 bbb', unread: 'its download answered HTTP 404' },
      { alt: 'screenshot-3 ccc', type: 'png', data: second.toString('base64') },
    ],
  });
  reading(document);

  const shown = queue('report', key);
  assert.equal(shown.status, 0, shown.stderr);
  assert.deepEqual(forwarded().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })), [
    { args: ['report', `--sha=${MERGE_SHA}`], cwd: realpathSync(repository) },
  ]);
  const { screenshots, ...rest } = JSON.parse(shown.stdout);
  const { screenshots: sent, ...sentRest } = document;
  assert.deepEqual(rest, sentRest, 'every other field passes through as the reader printed it');
  assert.deepEqual(screenshots.map(({ alt }) => alt), sent.map(({ alt }) => alt));
  assert.deepEqual(screenshots[1], sent[1], 'a screenshot the reader could not read passes through unchanged');
  assert.ok(!shown.stdout.includes('"data"') && !shown.stdout.includes(first.toString('base64')), 'no bytes are printed');
  assert.deepEqual(Object.keys(screenshots[0]).sort(), ['alt', 'path']);
  assert.deepEqual(Object.keys(screenshots[2]).sort(), ['alt', 'path']);

  // Each copy is named by the sha256 of its bytes (with the type's extension, as the item copies are), in `shots/`.
  for (const [shot, bytes] of [[screenshots[0], first], [screenshots[2], second]]) {
    const copy = resolve(home, shot.path);
    assert.equal(dirname(copy), shots, shot.path);
    assert.ok([sha256(bytes), `${sha256(bytes)}.png`].includes(basename(copy)), shot.path);
    assert.ok(readFileSync(copy).equals(bytes), 'the copy holds the decoded bytes');
  }
  assert.equal(stored().length, 2);

  // The same bytes again keep the one copy and refresh its time, so the prune that follows a refresh keeps it a day.
  const copy = resolve(home, screenshots[0].path);
  const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  utimesSync(copy, old, old);
  const again = queue('report', key);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, shown.stdout);
  assert.equal(stored().length, 2, 'a repeat store writes no second copy');
  assert.ok(statSync(copy).mtimeMs > old.getTime(), "a repeat store refreshes the copy's time");

  // A merge with no pull request has no screenshots and passes through.
  const direct = { format: 1, sha: MERGE_SHA, direct: true };
  reading(direct);
  const pushed = queue('report', key);
  assert.deepEqual({ status: pushed.status, document: JSON.parse(pushed.stdout) }, { status: 0, document: direct }, pushed.stderr);

  // A summary the reader could not make safe markdown of is carried as plain text, and the runner passes it through.
  const plain = reportDocument({ changed: { plain: 'Run `x <card>` now.' } });
  reading(plain);
  const plainShown = queue('report', key);
  assert.deepEqual({ status: plainShown.status, document: JSON.parse(plainShown.stdout) }, { status: 0, document: plain }, plainShown.stderr);
});

test('queue report refuses a malformed key, an unlisted project and a malformed report by name', (t) => {
  const { repository, unlisted, queue, forwarded, reading, stored } = reportReaders(t);
  const key = `${repository}@${MERGE_SHA}`;
  const good = { alt: 'screenshot-1 aaa', type: 'png', data: Buffer.concat([PNG_HEAD, Buffer.from('good')]).toString('base64') };
  reading(reportDocument({ screenshots: [good] }));

  for (const shape of [
    'nokey',
    `${repository}#5`,
    `${repository}@${'d'.repeat(39)}`,
    `${repository}@${'d'.repeat(41)}`,
    `${repository}@${'D'.repeat(40)}`,
    `${repository}@${'g'.repeat(40)}`,
    `@${MERGE_SHA}`,
  ]) {
    const refused = queue('report', shape);
    assert.ok(refused.status !== 0 && refused.stdout === '' && refused.stderr !== '', `${shape}: ${refused.status} ${refused.stderr}`);
  }
  assert.deepEqual(forwarded(), [], 'a malformed key runs no queue reader');

  const elsewhere = queue('report', `${unlisted}@${MERGE_SHA}`);
  assert.deepEqual(
    { status: elsewhere.status, stdout: elsewhere.stdout, stderr: elsewhere.stderr },
    { status: 1, stdout: '', stderr: `queue: ${unlisted}@${MERGE_SHA}: the machine record does not list ${unlisted}\n` },
  );
  assert.deepEqual(forwarded(), [], 'an unlisted repository runs no queue reader');

  // Each malformed document is refused naming what it breaks, after `good`, which is valid, and nothing is stored.
  const tooLarge = Buffer.alloc(8 * 1024 * 1024 + 1, 1).toString('base64');
  const second = (fields) => ({ ...good, alt: 'screenshot-2 bbb', ...fields });
  for (const [name, document, names] of [
    ['output that is not JSON', 'not a document', /./],
    ['another format', reportDocument({ format: 2 }), /format/],
    ['another merge', reportDocument({ sha: 'e'.repeat(40) }), /sha/],
    ['a changed that is a number', reportDocument({ changed: 5 }), /changed/],
    ['a changed unread that is not text', reportDocument({ changed: { unread: 7 } }), /changed/],
    ['a changed plain that is not text', reportDocument({ changed: { plain: 7 } }), /changed/],
    ['a changed plain with another key', reportDocument({ changed: { plain: 'x', unread: 'y' } }), /changed/],
    ['checks that are not a list', reportDocument({ checks: 'Passed: all' }), /checks/],
    ['a noScreen that is text', reportDocument({ noScreen: 'no' }), /noScreen/],
    ['an unknown outcome', reportDocument({ outcome: 'maybe' }), /outcome/],
    ['holds on a waited outcome', reportDocument({ outcome: 'waited', waiting: 'Waiting for you: sign-off', level: undefined, holds: ['sign-off'] }), /holds/],
    ['a waited outcome with no waiting line', reportDocument({ outcome: 'waited', level: undefined }), /waiting/],
    ['a waiting line on a nothing outcome', reportDocument({ waiting: 'Waiting for you: x' }), /waiting/],
    ['a level of always on a nothing outcome', reportDocument({ level: 'always' }), /level/],
    ['holds that are not a list', reportDocument({ outcome: 'disagrees', level: 'always', holds: 'sign-off' }), /holds/],
    ['an unread outcome with no cause', reportDocument({ outcome: 'unread', level: undefined }), /cause/],
    ['lasting beside a nothing outcome', reportDocument({ lasting: true }), /malformed lasting/],
    ['lasting false beside an unread outcome', reportDocument({ outcome: 'unread', level: undefined, cause: 'x', lasting: false }), /malformed lasting/],
    ['a screenshot of an unknown type', reportDocument({ screenshots: [good, second({ type: 'svg' })] }), /screenshot/i],
    ['a screenshot whose data is a number', reportDocument({ screenshots: [good, second({ data: 5 })] }), /screenshot/i],
    ['a screenshot of over 8 MiB', reportDocument({ screenshots: [good, second({ data: tooLarge })] }), /screenshot/i],
    ['a screenshot with no alt', reportDocument({ screenshots: [good, { type: 'png', data: good.data }] }), /screenshot/i],
    ['a direct document of another merge', { format: 1, sha: 'e'.repeat(40), direct: true }, /sha/],
  ]) {
    reading(document);
    const refused = queue('report', key);
    assert.equal(refused.status, 1, `${name}: ${refused.stdout}`);
    assert.equal(refused.stdout, '', name);
    assert.match(refused.stderr, /^queue: /, name);
    assert.match(refused.stderr, names, name);
    assert.deepEqual(stored(), [], `${name}: nothing is stored`);
  }
});

// FNV-1a, 32 bits, as published (offset basis 0x811c9dc5, prime 0x01000193) over the UTF-16 code units of `text`, in BigInt
// so it shares nothing with the product's `Math.imul` form, as eight lowercase hex characters. The product names a kept
// report `<sha>-<digest of its repository>.json`; "a" hashes to e40c292c.
function fnv1a32(text) {
  let hash = 0x811c9dc5n;
  for (let at = 0; at < text.length; at += 1) hash = ((hash ^ BigInt(text.charCodeAt(at))) * 0x01000193n) & 0xffffffffn;
  return hash.toString(16).padStart(8, '0');
}
const keptNameOf = (repository, sha) => `${sha}-${fnv1a32(repository)}.json`;

test('the kept report name rule reads the published FNV-1a value', () => {
  assert.equal(fnv1a32('a'), 'e40c292c');
});

// `report` keeps the report it read in `reports/<sha>-<digest>.json`, the digest being eight hex characters of the repository, as
// `{ format, key, report }`, `report` being the printed document, unless a part of it may read differently later: an unread outcome that is not `lasting`, or a screenshot
// the reader could not download. The print is the same either way.
test('queue report keeps a report it read whole and never one with a part it may read later', (t) => {
  const { repository, home, queue, reading } = reportReaders(t);
  const key = `${repository}@${MERGE_SHA}`;
  const kept = join(home, 'fabraik-queue', 'reports', keptNameOf(repository, MERGE_SHA));
  const withShot = Buffer.concat([PNG_HEAD, Buffer.from('kept screenshot')]).toString('base64');
  const unread = { outcome: 'unread', level: undefined, cause: 'it closes no card' };

  for (const [name, document, keeps] of [
    ['a whole nothing report with a screenshot', reportDocument({ screenshots: [{ alt: 'screenshot-1 aaa', type: 'png', data: withShot }] }), true],
    ['a merge with no pull request', { format: 1, sha: MERGE_SHA, direct: true }, true],
    ['an unread outcome that is lasting', reportDocument({ ...unread, lasting: true }), true],
    ['an unread outcome that may read differently later', reportDocument(unread), false],
    ['a screenshot that could not be downloaded', reportDocument({ screenshots: [{ alt: 'screenshot-1 aaa', unread: 'its download answered HTTP 404' }] }), false],
  ]) {
    rmSync(kept, { force: true });
    reading(document);
    const shown = queue('report', key);
    assert.equal(shown.status, 0, `${name}: ${shown.stderr}`);
    if (!document.screenshots?.some((shot) => Object.hasOwn(shot, 'data'))) {
      assert.equal(shown.stdout, `${JSON.stringify(document)}\n`, `${name}: the print is the reader's document`);
    }
    assert.equal(existsSync(kept), keeps, `${name}: ${keeps ? 'kept' : 'not kept'}`);
    if (keeps) {
      assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { format: 1, key, report: JSON.parse(shown.stdout) }, name);
    }
  }
});

// A kept report is named `<sha>-<digest>.json`, the digest of its repository: two listed repositories holding the same merge
// commit keep two files, so reading the second leaves the first's kept report as it was, and a repository whose path stays
// under 240 characters keeps its file too when its percent-encoded key (each '€' becoming nine bytes) passes the 255-byte file name limit.
test("queue report keeps the reports of two repositories' same merge commit apart", (t) => {
  const deep = join(temporaryFolder(t, 'herdr-queue-repo-'), '€'.repeat(30));
  mkdirSync(deep, { recursive: true });
  const encodedKey = Buffer.byteLength(encodeURIComponent(`${deep}@${MERGE_SHA}`));
  assert.ok(encodedKey > 255, `the deep repository's encoded key is ${encodedKey} bytes`);
  assert.ok(deep.length < 240, `the deep repository's path is ${deep.length} characters`);
  const repositories = [temporaryFolder(t, 'herdr-queue-repo-'), deep];
  for (const [at, folder] of repositories.entries()) {
    mkdirSync(join(folder, 'scripts'));
    writeFileSync(join(folder, 'scripts', 'owner-queue.mjs'), "import { readFileSync } from 'node:fs';\nprocess.stdout.write(readFileSync(new URL('../report.txt', import.meta.url), 'utf8'));\n");
    writeFileSync(join(folder, 'report.txt'), JSON.stringify(reportDocument({ card: { number: 9, title: `Merged work of repository ${at}` } })));
  }
  const { home } = releasedHome(t, repositories);
  const keptFiles = () => readdirSync(join(home, 'fabraik-queue', 'reports'));

  for (const [at, folder] of repositories.entries()) {
    const key = `${folder}@${MERGE_SHA}`;
    const shown = spawnSync(process.execPath, [QUEUE, 'report', key, '--home', home], { encoding: 'utf8' });
    assert.equal(shown.status, 0, `repository ${at}: ${shown.stderr}`);
    assert.equal(keptFiles().length, at + 1, `repository ${at}: its report adds a file and overwrites none`);
  }
  assert.deepEqual(keptFiles().sort(), repositories.map((folder) => keptNameOf(folder, MERGE_SHA)).sort(), 'each file is named <sha>-<digest>.json');
  for (const [at, folder] of repositories.entries()) {
    const key = `${folder}@${MERGE_SHA}`;
    const kept = JSON.parse(readFileSync(join(home, 'fabraik-queue', 'reports', keptNameOf(folder, MERGE_SHA)), 'utf8'));
    assert.equal(kept.key, key, `repository ${at}: its file holds its own key`);
    assert.equal(kept.report.card.title, `Merged work of repository ${at}`, `repository ${at}: its file holds its own report`);
  }
});

// --- Enrolled projects read through their Home ---
//
// A registered repository holding `.agents/home-projects.json` is a Home: the panel reads its roster, `--projects`, and
// reads each enrolled clone through the Home's reader with `--project=<name> --clone=<clone>`, never through a script
// inside the product. The doubles record `(repository, via)`; a call for the clone with no `via` is a product read. Each
// source's titles are its own, so a product read shows in what the panel draws.

const ENROLLED = 'enrolled';
const ENROLLED_CARD = 27;
const HOME_OWN_TITLE = "The Home's own card";
const ENROLLED_TITLE = 'Enrolled card read through the Home';
const PRODUCT_TITLE = "Card the product's own reader printed";
const OTHER_TITLE = 'Card of a repository outside the Home';

// A Home repository with its project list, the enrolled clone under its `projects/`, and the documents each source gives.
function homeRoute(t) {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-home-route-'));
  const homeRepository = join(base, 'home');
  const clone = join(homeRepository, 'projects', ENROLLED);
  const other = join(base, 'other');
  for (const folder of [join(homeRepository, '.agents'), join(homeRepository, 'scripts'), clone, other]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(homeRepository, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: ENROLLED, path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  const version = 'c'.repeat(64);
  const card = (title) => ({ card: ENROLLED_CARD, title, category: 'merge', decisionCard: 'Ship it.', visual: 'none', version });
  const documents = {
    own: collectorDocument({ items: [{ card: 3, title: HOME_OWN_TITLE, category: 'question', question: 'Which one?' }] }),
    enrolled: collectorDocument({ items: [card(ENROLLED_TITLE)] }),
    product: collectorDocument({ items: [card(PRODUCT_TITLE)] }),
    other: collectorDocument({ items: [{ card: 4, title: OTHER_TITLE, category: 'question', question: 'Which other?' }] }),
  };
  const roster = { format: 1, projects: [{ name: ENROLLED, path: clone }] };
  const calls = [];
  const rosters = [];
  // `via` is optional so the double also takes the one-argument call a panel that never routes through the Home makes.
  /** @type {(repository: string, via?: { home: string, name: string }) => unknown} */
  const runCollector = (repository, via) => {
    calls.push({ repository, via });
    if (repository === homeRepository && via === undefined) return structuredClone(documents.own);
    if (repository === other && via === undefined) return structuredClone(documents.other);
    if (repository === clone && via === undefined) return structuredClone(documents.product);
    if (repository === clone && via?.home === homeRepository && via?.name === ENROLLED) return structuredClone(documents.enrolled);
    throw new Error(`no document for ${repository} ${JSON.stringify(via)}`);
  };
  const productReads = () => calls.filter(({ repository, via }) => repository === clone && via === undefined);
  const titles = (cache) => cache.items.map((item) => item.title).filter(Boolean);
  return { base, homeRepository, clone, other, version, documents, roster, calls, rosters, runCollector, productReads, titles };
}

// A stub reader that records each call's arguments and folder in `record` and prints `replies.own` with no argument, the
// roster for `--projects`, `replies.report` for `report` and `replies.enrolled` for an enrolled read; any other call fails.
function recordingReader(record, replies) {
  return [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd(), notifications: process.env.FABRAIK_QUEUE_NOTIFICATIONS ?? null }) + '\\n');`,
    `const replies = ${JSON.stringify(replies)};`,
    "const reply = args.length === 0 ? replies.own : args[0] === '--projects' ? replies.projects"
      + " : args[0] === 'report' ? replies.report : args.some((arg) => arg.startsWith('--project=')) ? replies.enrolled : undefined;",
    "if (reply === undefined) { process.stderr.write('this stub takes no ' + args.join(' ')); process.exit(1); }",
    'process.stdout.write(JSON.stringify(reply));',
    '',
  ].join('\n');
}

const recordedCalls = (record) => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean)
  .map((line) => JSON.parse(line)).map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })) : []);

// The `FABRAIK_QUEUE_NOTIFICATIONS` value each recorded run held, `null` where it was unset.
const recordedSettings = (record) => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean)
  .map((line) => JSON.parse(line)).filter(({ args }) => !args.includes('--projects')).map(({ notifications }) => notifications) : []);

// The arguments past the first `lead` ones, sorted, so the order the panel passes options in is not pinned.
const optionsAfter = (args, lead) => [...args.slice(0, lead), ...args.slice(lead).sort()];

// new behaviour: the default runners read an enrolled clone and its merge report through the Home's own reader, run in
// the Home, so a product with a reader of its own is never asked.
test("an enrolled clone's title and merge report reach the panel through home, never through the product's reader", (t) => {
  const route = homeRoute(t);
  const homeCalls = join(route.base, 'home-calls.jsonl');
  const productCalls = join(route.base, 'product-calls.jsonl');
  const report = reportDocument({ card: { number: ENROLLED_CARD, title: 'Merge report read through the Home' } });
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(homeCalls,
    { own: route.documents.own, projects: route.roster, enrolled: route.documents.enrolled, report }));
  mkdirSync(join(route.clone, 'scripts'));
  writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(productCalls,
    { own: route.documents.product, report: reportDocument({ card: { number: ENROLLED_CARD, title: "The product's own report" } }) }));
  const { home, cache } = releasedHome(t, [route.homeRepository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });

  const refreshed = queue('refresh');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const enrolled = cache().items.filter((item) => item.key === `${route.clone}#${ENROLLED_CARD}`);
  assert.deepEqual(enrolled.map((item) => item.title), [ENROLLED_TITLE], "the clone's card is keyed by its clone and drawn from the Home's read");
  assert.ok(route.titles(cache()).includes(HOME_OWN_TITLE), "the Home's own queue still shows");
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE), "the product's reader is never drawn");
  assert.deepEqual(recordedCalls(homeCalls).filter(({ args }) => args.length > 0).map(({ args, cwd }) => ({ args: optionsAfter(args, 0), cwd })), [
    { args: ['--projects'], cwd: route.homeRepository },
    { args: [`--clone=${route.clone}`, `--project=${ENROLLED}`], cwd: route.homeRepository },
  ]);

  const key = `${route.clone}@${MERGE_SHA}`;
  const shown = queue('report', key);
  assert.equal(shown.status, 0, shown.stderr);
  assert.deepEqual(JSON.parse(shown.stdout), report, "the report is the Home's, passed through whole");
  assert.deepEqual(recordedCalls(homeCalls).filter(({ args }) => args[0] === 'report').map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd })), [
    { args: ['report', `--clone=${route.clone}`, `--project=${ENROLLED}`, `--sha=${MERGE_SHA}`], cwd: route.homeRepository },
  ]);
  assert.deepEqual(recordedCalls(productCalls), [], "the product's reader is never run");
});

// new behaviour: a clone the machine record lists itself and the Home enrolls is one source, read through the Home.
test('a clone registered directly and enrolled is read once, through home', async (t) => {
  const route = homeRoute(t);
  const { home, cache } = releasedHome(t, [route.homeRepository, route.clone]);
  const runRoster = (repository) => {
    route.rosters.push(repository);
    return structuredClone(route.roster);
  };
  const options = { home, runCollector: route.runCollector, runRoster };
  await refresh(options);

  assert.deepEqual(route.rosters, [route.homeRepository], "the Home's roster is read once");
  assert.deepEqual(route.calls.filter(({ repository }) => repository === route.clone),
    [{ repository: route.clone, via: { home: route.homeRepository, name: ENROLLED } }], 'the clone is read once, through the Home');
  assert.deepEqual(cache().items.filter((item) => item.key === `${route.clone}#${ENROLLED_CARD}`).map((item) => item.title), [ENROLLED_TITLE]);
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE));
});

// new behaviour: listed ahead of its Home, the clone is met before the Home's clones are, so only the clone match keeps
// it from a direct read.
test('a clone registered before its home is read once, through home', async (t) => {
  const route = homeRoute(t);
  const { home, cache } = releasedHome(t, [route.clone, route.homeRepository]);
  const runRoster = (repository) => {
    route.rosters.push(repository);
    return structuredClone(route.roster);
  };
  const options = { home, runCollector: route.runCollector, runRoster };
  await refresh(options);

  assert.deepEqual(route.rosters, [route.homeRepository], "the Home's roster is read once");
  assert.deepEqual(route.calls.filter(({ repository }) => repository === route.clone),
    [{ repository: route.clone, via: { home: route.homeRepository, name: ENROLLED } }], 'the clone is read once, through the Home');
  assert.deepEqual(cache().items.filter((item) => item.key === `${route.clone}#${ENROLLED_CARD}`).map((item) => item.title), [ENROLLED_TITLE]);
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE));
});

// new behaviour: a roster that cannot be read is said on the Home's own problem line, and every registered folder under
// its `projects/` is withheld with that cause rather than read through the product; a folder outside it is still read.
test("a roster that cannot be read through home names its cause and withholds the folders under the home's projects", async (t) => {
  const cause = 'roster stub failure 5813';
  for (const [name, runRoster, said] of /** @type {[string, () => unknown, string | undefined][]} */ ([
    ['a failing roster', () => { throw new Error(cause); }, cause],
    ['a corrupt roster', () => ({ format: 1, projects: 'not a list of projects' }), undefined],
  ])) {
    await t.test(name, async () => {
      const route = homeRoute(t);
      const { home, cache } = releasedHome(t, [route.homeRepository, route.clone, route.other]);
      const options = { home, runCollector: route.runCollector, runRoster };
      await refresh(options);

      assert.deepEqual(route.calls.filter(({ repository }) => repository === route.clone), [], 'the clone is never read');
      const lines = (folder) => cache().problems.filter((line) => line.startsWith(`${basename(folder)}: `));
      const [homeLine] = lines(route.homeRepository);
      const [cloneLine] = lines(route.clone);
      assert.ok(homeLine, `the Home has a problem line: ${JSON.stringify(cache().problems)}`);
      assert.ok(cloneLine, `the withheld clone has a problem line: ${JSON.stringify(cache().problems)}`);
      if (said !== undefined) {
        assert.ok(homeLine.includes(said), `the Home's line names the cause: ${homeLine}`);
        assert.ok(cloneLine.includes(said), `the clone's line names the same cause: ${cloneLine}`);
      }
      assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE) && !route.titles(cache()).includes(ENROLLED_TITLE), 'nothing of the clone is drawn');
      assert.ok(route.titles(cache()).includes(HOME_OWN_TITLE), "the Home's own queue still shows");
      assert.ok(route.titles(cache()).includes(OTHER_TITLE), 'a folder outside the Home is still read');
    });
  }
});

// new behaviour (repair D2): a Home whose roster entry is a dangling link is still a Home whose roster cannot be read.
test('a home whose roster is a dangling link is still a home: its folders under projects are withheld', async (t) => {
  const route = homeRoute(t);
  const roster = join(route.homeRepository, '.agents', 'home-projects.json');
  rmSync(roster, { force: true });
  try { symlinkSync(join(route.base, 'missing-roster.json'), roster, 'file'); } catch { return t.skip("the platform cannot create a symbolic link"); }
  const { home, cache } = releasedHome(t, [route.homeRepository, route.clone, route.other]);
  // reads the roster file as the real roster reader does, so a dangling link throws
  const options = { home, runCollector: route.runCollector, runRoster: () => { readFileSync(roster, 'utf8'); return structuredClone(route.roster); } };
  await refresh(options);

  assert.deepEqual(route.calls.filter(({ repository }) => repository === route.clone), [], 'the clone is never read');
  const lines = (folder) => cache().problems.filter((line) => line.startsWith(`${basename(folder)}: `));
  assert.ok(lines(route.homeRepository)[0], `the Home has a problem line: ${JSON.stringify(cache().problems)}`);
  assert.ok(lines(route.clone)[0], `the withheld clone has a problem line: ${JSON.stringify(cache().problems)}`);
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE) && !route.titles(cache()).includes(ENROLLED_TITLE), 'nothing of the clone is drawn');
  assert.ok(route.titles(cache()).includes(HOME_OWN_TITLE), "the Home's own queue still shows");
});

// new behaviour: card #249, review repair H1. Oracle: the repair plan's H1, a path that cannot hold the roster being no
// Home, and the folder-unreadable problem line a registered file gave before any Home check.
test('a registered file or a folder whose .agents is a file is no home, and a healthy sibling is still read', async (t) => {
  const route = homeRoute(t);
  const file = join(route.base, 'plain-file');
  writeFileSync(file, 'not a folder');
  const dotted = join(route.base, 'dotted');
  mkdirSync(dotted);
  writeFileSync(join(dotted, '.agents'), 'not a folder');
  const DOTTED_TITLE = 'Card of a folder whose .agents is a file';
  const { home, cache } = releasedHome(t, [file, dotted, route.other]);
  const runCollector = (repository, via) => (repository === dotted && via === undefined
    ? collectorDocument({ items: [{ card: 5, title: DOTTED_TITLE, category: 'question', question: 'Which dotted?' }] })
    : route.runCollector(repository, via));
  const runRoster = (repository) => {
    route.rosters.push(repository);
    return structuredClone(route.roster);
  };
  await assert.doesNotReject(refresh({ home, runCollector, runRoster }));

  assert.deepEqual(route.rosters, [], 'no roster is read');
  assert.ok(route.titles(cache()).includes(OTHER_TITLE), 'the healthy sibling is still read');
  assert.ok(route.titles(cache()).includes(DOTTED_TITLE), 'the folder whose .agents is a file is read as a plain repository');
  const fileLines = cache().problems.filter((line) => line.startsWith('plain-file: '));
  assert.equal(fileLines.length, 1, JSON.stringify(cache().problems));
  assert.match(fileLines[0], new RegExp(`^plain-file: folder unreadable: ENOTDIR: not a directory, \\w+ '${literal(file)}'$`));
});

// new behaviour: card #249, review repair H2. Oracle: the repair plan's H2, the machine record's own spelling of the clone
// being its card key, which `act` checks against that record.
test('a clone registered through another spelling of its path keeps that spelling as its key while read through home', async (t) => {
  const route = homeRoute(t);
  const alias = join(route.base, 'alias');
  try { symlinkSync(route.clone, alias, 'junction'); } catch { return t.skip("the platform cannot create a symbolic link"); }
  const { home, cache } = releasedHome(t, [route.homeRepository, alias]);
  const reads = [];
  const runCollector = (repository, via) => {
    reads.push({ repository, via });
    return route.runCollector(repository === alias ? route.clone : repository, via);
  };
  const runRoster = (repository) => {
    route.rosters.push(repository);
    return structuredClone(route.roster);
  };
  await refresh({ home, runCollector, runRoster });

  assert.deepEqual(route.rosters, [route.homeRepository], "the Home's roster is read once");
  assert.deepEqual(reads.filter(({ repository }) => repository === alias || repository === route.clone),
    [{ repository: alias, via: { home: route.homeRepository, name: ENROLLED } }], 'the clone is read once, through the Home, by its registered spelling');
  const key = `${alias}#${ENROLLED_CARD}`;
  assert.deepEqual(cache().items.filter((item) => item.title === ENROLLED_TITLE).map((item) => item.key), [key], 'the card is keyed by the registered spelling');
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE));

  const acted = spawnSync(process.execPath, [QUEUE, 'act', key, 'park', route.version, '--home', home], { encoding: 'utf8' });
  assert.doesNotMatch(acted.stderr, /no cached item|machine record does not list/, `act finds the item and its listed repository: ${acted.stderr}`);
});

// new behaviour: card #249, review repair H3. Oracle: the repair plan's H3 withheld cause, naming the two Homes in record
// order, written by hand.
test('a clone two homes enroll is read through neither and names both', async (t) => {
  const route = homeRoute(t);
  const hub = join(route.base, 'hub');
  mkdirSync(join(hub, '.agents'), { recursive: true });
  writeFileSync(join(hub, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  const HUB_TITLE = "The second Home's own card";
  const { home, cache } = releasedHome(t, [route.homeRepository, hub, route.other]);
  const runCollector = (repository, via) => (repository === hub && via === undefined
    ? collectorDocument({ items: [{ card: 6, title: HUB_TITLE, category: 'question', question: 'Which hub?' }] })
    : route.runCollector(repository, via));
  const runRoster = (repository) => {
    route.rosters.push(repository);
    return repository === hub ? { format: 1, projects: [{ name: 'shared', path: route.clone }] } : structuredClone(route.roster);
  };
  await refresh({ home, runCollector, runRoster });

  assert.deepEqual(route.calls.filter(({ repository }) => repository === route.clone), [], 'the clone is read through no Home');
  assert.deepEqual(cache().problems.filter((line) => line.startsWith(`${ENROLLED}: `)),
    [`${ENROLLED}: not read, as more than one Home enrolls it: ${route.homeRepository}, ${hub}`]);
  assert.ok(!route.titles(cache()).includes(PRODUCT_TITLE) && !route.titles(cache()).includes(ENROLLED_TITLE), 'nothing of the clone is drawn');
  for (const title of [HOME_OWN_TITLE, HUB_TITLE, OTHER_TITLE]) assert.ok(route.titles(cache()).includes(title), `${title} still shows`);
});

// The five write shapes on a cached key and the arguments each gives the Home's reader before the enrolled pair.
const REPLY_WORDS = 'ship it';
function enrolledWriteShapes(route, key) {
  return [
    { shape: ['act', key, 'park', route.version], own: ['act', `--card=${ENROLLED_CARD}`, '--action=park', `--version=${route.version}`] },
    { shape: ['act', key, 'answer', route.version, REPLY_WORDS], own: ['relay', `--card=${ENROLLED_CARD}`, `--version=${route.version}`, `--reply=${REPLY_WORDS}`] },
    { shape: ['undo', key, 'park', '{}'], own: ['undo', `--card=${ENROLLED_CARD}`, '--action=park', '--record={}'] },
    { shape: ['move', key, 'ready', route.version], own: ['move', `--card=${ENROLLED_CARD}`, '--move=ready', `--version=${route.version}`] },
    { shape: ['show-first', key, 'on'], own: ['show-first', `--card=${ENROLLED_CARD}`, '--state=on'] },
  ];
}

// new behaviour (card #296, replaces the refusal of a write on a key read through home): each write on a card of an enrolled
// clone runs the Home's reader in the Home with the verb's own arguments and `--project` and `--clone`, so neither a script
// in the product nor the clone's own registered reader is run. Oracle: the Home CLI argument contract written by hand.
test("a write on a key read through home runs the home's reader in the home with --project and --clone, never a script in the product", async (t) => {
  for (const [name, registered] of /** @type {[string, boolean][]} */ ([['clone unregistered', false], ['clone also registered with its own reader', true]])) {
    await t.test(name, async (t) => {
      const route = homeRoute(t);
      const homeCalls = join(route.base, 'home-calls.jsonl');
      writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(homeCalls, { projects: route.roster, enrolled: {} }));
      const cloneCalls = join(route.base, 'clone-calls.jsonl');
      mkdirSync(join(route.clone, 'scripts'));
      writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(cloneCalls, {}));
      const { home, cache } = releasedHome(t, registered ? [route.homeRepository, route.clone] : [route.homeRepository]);
      await refresh({ home, runCollector: route.runCollector, runRoster: () => structuredClone(route.roster) });
      const key = `${route.clone}#${ENROLLED_CARD}`;
      assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');

      for (const { shape, own } of enrolledWriteShapes(route, key)) {
        const before = recordedCalls(homeCalls).filter(({ args }) => args[0] !== '--projects').length;
        const done = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
        assert.equal(done.status, 0, `${shape[0]} ${shape[1 + (shape[0] === 'act' ? 1 : 0)]}: ${done.stderr}`);
        const writes = recordedCalls(homeCalls).filter(({ args }) => args[0] !== '--projects');
        assert.deepEqual(writes.slice(before).map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd })),
          [{ args: optionsAfter([...own, `--project=${ENROLLED}`, `--clone=${route.clone}`], 1), cwd: route.homeRepository }],
          `${own[0]} runs once in the Home with the enrolled pair`);
      }
      assert.deepEqual(recordedCalls(cloneCalls), [], "no write runs a script in the clone");
    });
  }
});

// new behaviour (card #296): a write on a clone the panel withholds is refused with the withheld cause before any reader
// runs, the cause being the one a refresh gives the clone. The refresh drew the key while the Home's roster read healthy.
test('a write on a clone two homes enroll, or under a home whose roster cannot be read, is refused with its cause before any reader runs', async (t) => {
  for (const [name, cause] of /** @type {[string, (route: ReturnType<typeof homeRoute>, hub: string) => string][]} */ ([
    ['two homes enroll the clone', (route, hub) => `not read, as more than one Home enrolls it: ${route.homeRepository}, ${hub}`],
    ["the home's roster cannot be read", () => "not read, as its Home's project roster could not be read"],
  ])) {
    await t.test(name, async (t) => {
      const route = homeRoute(t);
      const hub = join(route.base, 'hub');
      mkdirSync(join(hub, 'scripts'), { recursive: true });
      mkdirSync(join(hub, '.agents'), { recursive: true });
      writeFileSync(join(hub, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
      const unreadable = name !== 'two homes enroll the clone';
      const calls = { home: join(route.base, 'home-calls.jsonl'), hub: join(route.base, 'hub-calls.jsonl'), clone: join(route.base, 'clone-calls.jsonl') };
      writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(calls.home, unreadable ? {} : { projects: route.roster, enrolled: {} }));
      writeFileSync(join(hub, 'scripts', 'owner-queue.mjs'), recordingReader(calls.hub,
        { projects: { format: 1, projects: unreadable ? [] : [{ name: 'shared', path: route.clone }] }, enrolled: {} }));
      mkdirSync(join(route.clone, 'scripts'));
      writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(calls.clone, {}));
      const { home, cache } = releasedHome(t, [route.homeRepository, hub, route.clone]);
      // The refresh reads the roster as healthy so the cache holds the key; the commands below read it as it really is.
      const runCollector = (repository, via) => (repository === hub && via === undefined ? collectorDocument() : route.runCollector(repository, via));
      const runRoster = (repository) => (repository === hub ? { format: 1, projects: [] } : structuredClone(route.roster));
      await refresh({ home, runCollector, runRoster });
      const key = `${route.clone}#${ENROLLED_CARD}`;
      assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');

      for (const { shape } of enrolledWriteShapes(route, key)) {
        const refused = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
        assert.deepEqual({ status: refused.status, stdout: refused.stdout }, { status: 1, stdout: '' }, `${shape[0]}: ${refused.stderr}`);
        assert.ok(refused.stderr.includes(cause(route, hub)), `${shape[0]} names the withheld cause: ${refused.stderr}`);
      }
      for (const [source, record] of Object.entries(calls)) {
        assert.deepEqual(recordedCalls(record).filter(({ args }) => args[0] !== '--projects'), [], `${source}: no reader runs a write`);
      }
    });
  }
});

// new behaviour (card #296 review repair R1): a write on a clone a home enrolls never runs the clone's own reader, not even
// to read its project roster, so a clone that is itself a home with a reader of its own is asked nothing. Oracle: the repair
// plan's R1, the Home's calls as the show-first shape of the route above and the clone's recorded calls `[]`.
test("a write on a clone a home enrolls never runs the clone's own reader, even for its roster, where the clone also holds a project roster", async (t) => {
  const route = homeRoute(t);
  const homeCalls = join(route.base, 'home-calls.jsonl');
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(homeCalls, { projects: route.roster, enrolled: {} }));
  const cloneCalls = join(route.base, 'clone-calls.jsonl');
  mkdirSync(join(route.clone, 'scripts'));
  mkdirSync(join(route.clone, '.agents'));
  writeFileSync(join(route.clone, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(cloneCalls, { projects: { format: 1, projects: [] }, enrolled: {} }));
  const { home, cache } = releasedHome(t, [route.homeRepository, route.clone]);
  const runRoster = (repository) => (repository === route.clone ? { format: 1, projects: [] } : structuredClone(route.roster));
  await refresh({ home, runCollector: route.runCollector, runRoster });
  const key = `${route.clone}#${ENROLLED_CARD}`;
  assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');

  const { shape, own } = /** @type {{ shape: string[], own: string[] }} */ (enrolledWriteShapes(route, key).find(({ shape: [verb] }) => verb === 'show-first'));
  const done = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  const writes = recordedCalls(homeCalls).filter(({ args }) => args[0] !== '--projects');
  assert.deepEqual(writes.map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd })),
    [{ args: optionsAfter([...own, `--project=${ENROLLED}`, `--clone=${route.clone}`], 1), cwd: route.homeRepository }]);
  assert.deepEqual(recordedCalls(cloneCalls), [], "no call, not even for the roster, runs a script in the clone");
});

// new behaviour (card #296 review repair R2): a write on a clone the machine record does not list, under a home whose
// roster cannot be read, is refused with that Home's cause whether or not a second registered Home lists it. Oracle: the
// repair plan's R2, exit 1 with the cause and no call but `--projects` recorded anywhere.
test("a write on a clone listed only through its home is refused with the home's unreadable roster cause before any reader runs", async (t) => {
  for (const [name, secondHomeLists] of /** @type {[string, boolean][]} */ ([
    ['no other home lists the clone', false],
    ['a second registered home whose roster is readable lists the clone', true],
  ])) {
    await t.test(name, async (t) => {
      const route = homeRoute(t);
      const hub = join(route.base, 'hub');
      mkdirSync(join(hub, 'scripts'), { recursive: true });
      mkdirSync(join(hub, '.agents'), { recursive: true });
      writeFileSync(join(hub, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
      const calls = { home: join(route.base, 'home-calls.jsonl'), hub: join(route.base, 'hub-calls.jsonl'), clone: join(route.base, 'clone-calls.jsonl') };
      writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(calls.home, {}));
      writeFileSync(join(hub, 'scripts', 'owner-queue.mjs'), recordingReader(calls.hub,
        { projects: { format: 1, projects: secondHomeLists ? [{ name: 'shared', path: route.clone }] : [] }, enrolled: {} }));
      mkdirSync(join(route.clone, 'scripts'));
      writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(calls.clone, {}));
      const { home, cache } = releasedHome(t, [route.homeRepository, hub]);
      // The refresh reads the roster as healthy so the cache holds the key; the commands below read it as it really is.
      const runCollector = (repository, via) => (repository === hub && via === undefined ? collectorDocument() : route.runCollector(repository, via));
      const runRoster = (repository) => (repository === hub ? { format: 1, projects: [] } : structuredClone(route.roster));
      await refresh({ home, runCollector, runRoster });
      const key = `${route.clone}#${ENROLLED_CARD}`;
      assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');

      for (const { shape } of enrolledWriteShapes(route, key)) {
        const refused = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
        assert.deepEqual({ status: refused.status, stdout: refused.stdout }, { status: 1, stdout: '' }, `${shape[0]}: ${refused.stderr}`);
        assert.ok(refused.stderr.includes("not read, as its Home's project roster could not be read"), `${shape[0]} names the withheld cause: ${refused.stderr}`);
      }
      for (const [source, record] of Object.entries(calls)) {
        assert.deepEqual(recordedCalls(record).filter(({ args }) => args[0] !== '--projects'), [], `${source}: no reader runs a write`);
      }
    });
  }
});

// new behaviour (card #296 review repair Q1): a write on a clone listed under an unreadable Home's projects folder is refused
// with that Home's cause where a readable Home enrolls that Home or the listed path resolves elsewhere, and where the machine
// record lists the clone under its resolved path while a readable Home lists it through a link under the unreadable Home.
// Oracle: card #296 acceptance criterion 3 and the R2 cause text, every write shape exit 1 with the cause and no call but
// `--projects` anywhere.
test("a write on a clone under an unreadable home's projects folder is refused with that home's cause where a readable home enrolls that home or the listed path resolves elsewhere", async (t) => {
  for (const name of ['the unreadable home is itself enrolled by a readable outer home', "the clone's listed path lies under the unreadable home but resolves elsewhere",
    'the machine record lists the clone under its resolved path while a readable home lists it through a link under the unreadable home']) {
    await t.test(name, async (t) => {
      const route = homeRoute(t);
      const outer = join(route.base, 'outer');
      const second = join(route.base, 'second');
      const nested = name.startsWith('the unreadable');
      const resolved = name.startsWith('the machine record');
      const unreadable = nested ? join(outer, 'projects', 'inner') : join(route.base, 'unreadable');
      const listed = join(unreadable, 'projects', 'p');
      const real = join(route.base, 'real-clone');
      const clone = nested ? listed : real;
      for (const folder of [unreadable, second, clone, ...(nested ? [outer] : [])]) mkdirSync(folder, { recursive: true });
      for (const folder of [unreadable, second, ...(nested ? [outer] : [])]) {
        mkdirSync(join(folder, 'scripts'), { recursive: true });
        mkdirSync(join(folder, '.agents'), { recursive: true });
        writeFileSync(join(folder, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
      }
      mkdirSync(join(unreadable, 'projects'), { recursive: true });
      if (!nested) symlinkSync(real, listed, 'junction');
      mkdirSync(join(clone, 'scripts'), { recursive: true });
      const calls = { unreadable: join(route.base, 'unreadable-calls.jsonl'), second: join(route.base, 'second-calls.jsonl'), outer: join(route.base, 'outer-calls.jsonl'), clone: join(route.base, 'clone-calls.jsonl') };
      writeFileSync(join(unreadable, 'scripts', 'owner-queue.mjs'), recordingReader(calls.unreadable, {}));
      writeFileSync(join(second, 'scripts', 'owner-queue.mjs'), recordingReader(calls.second,
        { projects: { format: 1, projects: [{ name: 'shared', path: listed }] }, enrolled: {} }));
      writeFileSync(join(clone, 'scripts', 'owner-queue.mjs'), recordingReader(calls.clone, {}));
      if (nested) {
        writeFileSync(join(outer, 'scripts', 'owner-queue.mjs'), recordingReader(calls.outer,
          { projects: { format: 1, projects: [{ name: 'inner', path: unreadable }] }, enrolled: {} }));
      }
      const { home, cache } = releasedHome(t, nested ? [outer, unreadable, second] : resolved ? [unreadable, second, real] : [unreadable, second]);
      // The refresh reads every roster as healthy and the second Home's as listing the clone so the cache holds the key; the commands below read them as they really are.
      const runCollector = (repository, via) => (via?.home === second ? route.documents.enrolled : collectorDocument());
      const runRoster = (repository) => (repository === second ? { format: 1, projects: [{ name: 'shared', path: listed }] }
        : repository === outer ? { format: 1, projects: [{ name: 'inner', path: unreadable }] } : { format: 1, projects: [] });
      await refresh({ home, runCollector, runRoster });
      const key = `${resolved ? real : listed}#${ENROLLED_CARD}`;
      assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');

      for (const { shape } of enrolledWriteShapes(route, key)) {
        const refused = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
        assert.deepEqual({ status: refused.status, stdout: refused.stdout }, { status: 1, stdout: '' }, `${shape[0]}: ${refused.stderr}`);
        assert.ok(refused.stderr.includes("not read, as its Home's project roster could not be read"), `${shape[0]} names the unreadable roster cause: ${refused.stderr}`);
      }
      for (const [source, record] of Object.entries(calls)) {
        assert.deepEqual(recordedCalls(record).filter(({ args }) => args[0] !== '--projects'), [], `${source}: no reader runs a write`);
      }
    });
  }
});

// new behaviour (card #296 review repair Q2): a merge report on a clone a readable Home enrolls inside an unreadable Home's
// projects folder is read through the readable Home, as a refresh reads it. Oracle: `report`'s header ("as a refresh reads
// it") and `selectSources`, which routes that clone through the readable Home: exit 0 and the readable Home's `report` call.
test("a merge report on a clone a readable home enrolls inside an unreadable home's projects folder is read through that home, as a refresh reads it", (t) => {
  const route = homeRoute(t);
  const unreadable = join(route.base, 'unreadable');
  const second = join(route.base, 'second');
  const clone = join(unreadable, 'projects', 'p');
  for (const folder of [unreadable, second]) {
    mkdirSync(join(folder, 'scripts'), { recursive: true });
    mkdirSync(join(folder, '.agents'), { recursive: true });
    writeFileSync(join(folder, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  }
  mkdirSync(clone, { recursive: true });
  const calls = { unreadable: join(route.base, 'unreadable-calls.jsonl'), second: join(route.base, 'second-calls.jsonl') };
  const report = reportDocument({ card: { number: ENROLLED_CARD, title: 'Merge report read through the readable Home' } });
  writeFileSync(join(unreadable, 'scripts', 'owner-queue.mjs'), recordingReader(calls.unreadable, {}));
  writeFileSync(join(second, 'scripts', 'owner-queue.mjs'), recordingReader(calls.second,
    { projects: { format: 1, projects: [{ name: 'shared', path: clone }] }, enrolled: {}, report }));
  const { home } = releasedHome(t, [unreadable, second]);

  const shown = spawnSync(process.execPath, [QUEUE, 'report', `${clone}@${MERGE_SHA}`, '--home', home], { encoding: 'utf8' });
  assert.equal(shown.status, 0, shown.stderr);
  assert.deepEqual(JSON.parse(shown.stdout), report, "the report is the readable Home's, passed through whole");
  assert.deepEqual(recordedCalls(calls.second).filter(({ args }) => args[0] === 'report').map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd })),
    [{ args: ['report', `--clone=${clone}`, '--project=shared', `--sha=${MERGE_SHA}`], cwd: second }]);
  assert.deepEqual(recordedCalls(calls.unreadable).filter(({ args }) => args[0] !== '--projects'), [], 'the unreadable Home runs no report');
});

// existing behaviour: a write on a clone the machine record does not list and no registered home enrolls is refused naming
// the clone before any reader runs. Oracle: card #296 acceptance criterion 3 (refused with its cause, before any write).
test('a write on a clone the machine record neither lists nor reaches through a home is refused before any reader runs', async (t) => {
  const route = homeRoute(t);
  const calls = { home: join(route.base, 'home-calls.jsonl'), unlisted: join(route.base, 'unlisted-calls.jsonl') };
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(calls.home, { projects: route.roster, enrolled: {} }));
  mkdirSync(join(route.other, 'scripts'));
  writeFileSync(join(route.other, 'scripts', 'owner-queue.mjs'), recordingReader(calls.unlisted, {}));
  const { home, state, cache } = releasedHome(t, [route.homeRepository, route.other]);
  // The refresh draws the key while the record lists the clone; the record then drops it, as an unlisted clone's key stays cached.
  const runCollector = (repository, via) => (repository === route.other && via === undefined
    ? collectorDocument({ items: [{ card: ENROLLED_CARD, title: OTHER_TITLE, category: 'merge', decisionCard: 'Ship it.', visual: 'none', version: route.version }] })
    : route.runCollector(repository, via));
  await refresh({ home, runCollector, runRoster: () => structuredClone(route.roster) });
  const key = `${route.other}#${ENROLLED_CARD}`;
  assert.deepEqual(cache().items.filter((item) => item.key === key).map((item) => item.version), [route.version], 'the key is drawn');
  writeFileSync(join(state, 'machine.json'), JSON.stringify({ ...releaseReceipt(), repositories: [route.homeRepository] }));

  for (const { shape } of enrolledWriteShapes(route, key)) {
    const refused = spawnSync(process.execPath, [QUEUE, ...shape, '--home', home], { encoding: 'utf8' });
    assert.deepEqual({ status: refused.status, stdout: refused.stdout }, { status: 1, stdout: '' }, `${shape[0]}: ${refused.stderr}`);
    assert.ok(refused.stderr.includes(`the machine record does not list ${route.other}`), `${shape[0]} names the clone: ${refused.stderr}`);
  }
  for (const [source, record] of Object.entries(calls)) {
    assert.deepEqual(recordedCalls(record).filter(({ args }) => args[0] !== '--projects'), [], `${source}: no reader runs a write`);
  }
});

test('a refresh removes kept reports over a day old and keeps the screenshots the others name', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, state } = releasedHome(t, [repository]);
  const shots = join(state, 'shots');
  const reports = join(state, 'reports');
  mkdirSync(shots);
  mkdirSync(reports);
  const aged = (folder, name, content, hours) => {
    writeFileSync(join(folder, name), content);
    const then = new Date(Date.now() - hours * 3_600_000);
    utimesSync(join(folder, name), then, then);
  };
  const [shotA, shotB, shotC] = ['a', 'b', 'c'].map((letter) => `${letter.repeat(64)}.png`);
  const keptNaming = (sha, shot) => JSON.stringify({
    format: 1,
    key: `${repository}@${sha}`,
    report: reportDocument({ sha, screenshots: [{ alt: 'screenshot-1 aaa', path: `fabraik-queue/shots/${shot}` }] }),
  });
  const [fresh, old, garbled] = ['e', 'f', '1'].map((letter) => keptNameOf(repository, letter.repeat(40)));
  for (const shot of [shotA, shotB, shotC]) aged(shots, shot, 'x', 48);
  aged(reports, fresh, keptNaming('e'.repeat(40), shotA), 1);
  aged(reports, old, keptNaming('f'.repeat(40), shotB), 25);
  aged(reports, garbled, 'not json', 1);

  await refresh({ home, runCollector: () => collectorDocument() });

  assert.deepEqual(readdirSync(shots).sort(), [shotA], 'a screenshot a kept report names stays; the others a day old go');
  assert.deepEqual(readdirSync(reports).sort(), [fresh, garbled].sort(), 'a kept report over a day old goes, a fresh one stays');
});

test('a kept reports folder that is a link fails the refresh and the report and nothing outside is removed', async (t) => {
  const { repository, home, queue, reading } = reportReaders(t);
  const outside = temporaryFolder(t, 'herdr-queue-outside-');
  const reports = join(home, 'fabraik-queue', 'reports');
  symlinkSync(outside, reports, 'junction');
  // Named like a kept report and two days old, so a prune that follows the link would remove it.
  const old = join(outside, keptNameOf(repository, MERGE_SHA));
  writeFileSync(old, 'x');
  const then = new Date(Date.now() - 48 * 3_600_000);
  utimesSync(old, then, then);

  await assert.rejects(
    refresh({ home, runCollector: () => collectorDocument() }),
    new RegExp(`${literal(reports)} is not a real folder`),
  );
  assert.equal(existsSync(old), true, 'the file outside the Herdr home is untouched by the refresh');

  reading(reportDocument());
  const shown = queue('report', `${repository}@${MERGE_SHA}`);
  assert.deepEqual({ status: shown.status, stdout: shown.stdout }, { status: 1, stdout: '' });
  assert.match(shown.stderr, new RegExp(`${literal(reports)} is not a real folder`));
  assert.equal(existsSync(old), true, 'the file outside the Herdr home is untouched by the report');
});

// The cache keeps a board whose cards' `version` is 64 lowercase hex or absent, whose cards' `showFirst` is absent, a boolean or exactly `{ unread: <text> }`, whose `moves` is true or absent
// and whose `places` is a boolean or absent; a board with any other value in any is unreadable on its own, and its repository's items
// still show. A card's `answered` key, which older readers still send, is ignored whatever its value.
test('a board whose card version, answered marker, moves or places flag or show-me-first marker is malformed is unreadable while its items still show', async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const version = 'a'.repeat(64);
  const card = (number, fields) => ({ card: number, title: `t${number}`, column: 'Backlog', blockers: [], claim: null, waitsOn: null, ...fields });
  const boards = {
    versioned: { cards: [card(1, { version }), card(2)], moves: true },
    plain: { cards: [card(3)], moves: false },
    shortversion: { cards: [card(4, { version: 'a'.repeat(63) })] },
    upperversion: { cards: [card(5, { version: 'A'.repeat(64) })] },
    numberversion: { cards: [card(6, { version: 6 })] },
    textmoves: { cards: [card(7)], moves: 'yes' },
    numbermoves: { cards: [card(8)], moves: 1 },
    placed: { cards: [card(16)], moves: true, places: true },
    textplaces: { cards: [card(17)], places: 'yes' },
    numberplaces: { cards: [card(18)], places: 1 },
    marked: { cards: [card(9, { showFirst: true }), card(10, { showFirst: false }), card(11, { showFirst: { unread: 'unreadable labels on card 11' } })], moves: true },
    textfirst: { cards: [card(12, { showFirst: 'on' })] },
    nullfirst: { cards: [card(13, { showFirst: null })] },
    numberunreadfirst: { cards: [card(14, { showFirst: { unread: 3 } })] },
    morefirst: { cards: [card(15, { showFirst: { unread: 'x', more: true } })] },
    answeredtrue: { cards: [card(16, { answered: true })], moves: true },
    answeredyes: { cards: [card(17, { answered: 'yes' })] },
    answeredfalse: { cards: [card(18, { answered: false })] },
  };
  const names = Object.keys(boards);
  for (const name of names) mkdirSync(join(root, name));
  const { home, cache } = releasedHome(t, names.map((name) => join(root, name)));

  await refresh({
    home,
    runCollector: (repository) => {
      const board = boards[basename(repository)];
      return collectorDocument({ items: [{ card: board.cards[0].card, title: 'q', category: 'question', question: 'Which one?' }], board });
    },
    terminals: NO_TERMINALS,
  });

  const notBoard = 'its board is not a board document';
  const entries = cache().boards.map(({ repository, cards, moves, places, unreadable }) => (
    { name: basename(repository), ...(unreadable === undefined ? { cards, moves, places } : { unreadable }) }
  ));
  assert.deepEqual(entries, names.map((name) => (
    ['versioned', 'marked', 'answeredtrue', 'answeredyes', 'answeredfalse', 'placed'].includes(name)
      ? { name, cards: boards[name].cards, moves: boards[name].moves, places: boards[name].places }
      : { name, unreadable: notBoard }
  )));
  assert.deepEqual(
    cache().items.map((item) => item.key).sort(),
    names.map((name) => `${join(root, name)}#${boards[name].cards[0].card}`).sort(),
  );
});

// The panel (.agents/herdr/fabraik-queue/main.js) imports modules only Herdr's host provides. The test loads its text
// with the three host imports replaced by one line that takes the same names from a stub on `globalThis`, so the
// panel's own render() and click handlers run. The stub kit follows the kit's own types (gpui-kit.d.ts): its elements
// record their children, calls, click and key handlers, and a table row, head or cell its one-based `index`; a switch
// records its `checked` and `on_change` as calls; `InputState` holds a value the test types; `cx` records the focus
// handles made; a disabled button ignores a click.
const PANEL = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/main.js', import.meta.url));
const HOST_IMPORT = /^import \{ ([^}]*) \} from "(gpui-kit|gpui-base|herdr)";\n/gm;
let panelLoads = 0;

function element(kind, elementId, fields) {
  const record = { kind, elementId, kids: [], click: null, keyDown: null, linkClick: null, calls: [], ...fields };
  const self = new Proxy(record, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      // An element is not a promise, so awaiting a tree returns it.
      if (name === 'then') return undefined;
      if (Object.hasOwn(target, name)) return target[name];
      if (name === 'child') return (kid) => { target.kids.push(kid); return self; };
      if (name === 'children') return (kids) => { target.kids.push(...kids); return self; };
      if (name === 'when') return (condition, build) => { if (condition) build(self); return self; };
      if (name === 'id') return (value) => { target.elementId = value; return self; };
      if (name === 'on_click') return (handler) => { target.click = handler; return self; };
      if (name === 'on_key_down') return (handler) => { target.keyDown = handler; return self; };
      if (name === 'on_link_click') return (handler) => { target.linkClick = handler; return self; };
      return (...args) => { target.calls.push([name, args]); return self; };
    },
  });
  return self;
}

const called = (node, name) => node.calls.filter(([found]) => found === name).map(([, args]) => args);
const isDisabled = (node) => called(node, 'disabled').at(-1)?.[0] === true;

// Loads a fresh copy of the panel against a stub host whose `exec` records its calls and resolves `execResult`, or, when it is a
// function, what it returns given the call's arguments.
// `props()` gives the panel `props`, as Herdr gives a mod the props it was opened with; `run` records each Herdr command
// in `runs` and returns null, as Herdr's does, so a panel that imports it shows each command it ran; `openOverlay` records
// each spec in `overlays` and returns `overlay-<n>`, and `closeOverlay` records each id in `closedOverlays` and returns null.
// `shared()` reads `sharedState` and `setShared()` writes it, each write recorded in `sets`. `settings()` gives `settingsValue`,
// live, as Herdr's gives the person's settings, such as `zoom`; none unless a test sets it. `theme()` gives `theme`, live,
// or each role's own name unless a test sets it, and `themes()` gives `themes`, live, or no preset.
// `timers` records each `cx.timer.every` as `{ ms, handler, cancelled, cancel }`, which a test runs through `host.cx`.
// `terminals()` gives `terminalList` and `knownAgents()` resolves `agentPrograms`, each an empty list unless a test sets it,
// and each throws or rejects with it when it is an Error, as Herdr's do; `agents()` gives `agentList`, live, as Herdr's
// does, and `setAgentOrder` records each order in `agentOrders`. `panes()`, `spaces()` and `machines()` give `paneList`,
// `spaceList` and `machineList`, live: no pane or space, and this computer's layout read. `watchFolder` records each watch in `watches` as
// `{ path, settled, cancelled }`: it rejects at once where `refusedWatches` maps its path to a cause, `batch(path, paths)`
// resolves the open watch of `path` with that batch and settles what the panel started from it, and its `cancel()` resolves
// it with [], as Herdr's do. A task whose start opens a watch keeps watching for good, so no settle waits for it; `svg` and `image` record the path they draw.
// `setCache` sets the text `readTextFile` gives the panel's own `load()`, none where it is null; while `cacheGate` holds a
// promise, that read takes the text set at its call and resolves only once the promise does, as a slow read would. `files` maps any other path to its text, null where unset; `render` is the panel's render, which fails the
// test if it makes an `InputState`, as the kit forbids; `type` types into a drawn input and fires its change handlers, and
// `emit` fires the handlers of one of its other events, such as `focus`, `blur` and `submit`, which Enter fires.
// Focus handles hold focus one at a time, as a window does; `notified` counts `cx.notify` calls; `stopped` counts `cx.stop_propagation` calls; `opened` lists the
// address of each `cx.open_url`; a host import renamed
// with `as` keeps its new name. `bindings` records `cx.bind_keys`; `clipboard` is the text, or undefined, that `cx.read_from_clipboard` gives, and `clipboardReads` counts those reads.
// By default `init` runs at load with a `spawn` that starts nothing, so no start-up work runs. With `lifecycle`, `init` waits
// for `started()`, which runs it with the recording `cx`, so a test sets the cache first, and settles every task it started.
/**
 * @typedef {{ code: number, stdout: string, stderr: string }} ExecResult
 * @typedef {ExecResult | ((program: string, args: string[], options?: { timeout?: number }) => ExecResult | Promise<ExecResult>)} Exec what the stub `exec` resolves
 * @typedef {any} PanelHost any because typing the host as an object with named members, or an index of unknown, fails tsc at about 700 uses (TS18046 'host.render' is of type 'unknown') across tests that set and read its fields freely
 */
/**
 * @param {Exec} execResult
 * @param {object} [props]
 * @param {{ lifecycle?: boolean }} [options]
 * @returns {Promise<PanelHost>}
 */
async function loadPanel(execResult, props = {}, { lifecycle = false } = {}) {
  const source = readFileSync(PANEL, 'utf8');
  const imports = [...source.matchAll(HOST_IMPORT)];
  assert.deepEqual(imports.map((found) => found[2]), ['gpui-kit', 'gpui-base', 'herdr'], 'the panel imports the three host modules once each');
  const key = `fabraikQueuePanelStub${(panelLoads += 1)}`;
  const calls = [];
  const runs = [];
  const timers = [];
  const handles = [];
  const bindings = [];
  const madeWhileRendering = [];
  let cacheText;
  let rendering = false;
  // The task whose start is running, which a watch opened during it marks as a watcher.
  /** @type {{ watcher?: boolean } | null} */
  let starting = null;
  let host;
  globalThis[key] = {
    View: class {},
    div: () => element('div'),
    svg: (path) => element('svg', undefined, { path }),
    image: (path) => element('image', undefined, { path }),
    v_flex: () => element('v_flex'),
    h_flex: () => element('h_flex'),
    TextView: { markdown: (id, text) => element('markdown', id).child(text) },
    Button: { new: (id) => element('button', id) },
    Switch: { new: (id) => element('switch', id) },
    Toggle: { new: (id) => element('toggle', id) },
    Input: { new: (state) => element('input', undefined, { state }) },
    InputState: {
      new: (options = {}) => {
        if (rendering) madeWhileRendering.push(options);
        const handlers = { change: [], focus: [], blur: [], submit: [], paste_other: [] };
        return {
          placeholder: options.placeholder,
          text: options.value ?? '',
          /** @type {{ start: number, end: number } | null} */
          selection: null,
          focused: false,
          handlers,
          value() { return this.text; },
          set_value(next) { this.text = typeof next === 'string' ? next : next.text; },
          // Typing and `replace` put the cursor after the text; a selection a test sets holds until then. Like the host's
          // documented minimum, `replace` fires no handler.
          replace(text) {
            const { start, end } = this.selected_range();
            this.text = this.text.slice(0, start) + text + this.text.slice(end);
            this.selection = { start: start + text.length, end: start + text.length };
          },
          selected_range() { return this.selection ?? { start: this.text.length, end: this.text.length }; },
          set_selected_range(range) { this.selection = range; },
          on(event, handler) { handlers[event].push(handler); return true; },
          focus() { this.focused = true; },
          release() { return true; },
        };
      },
    },
    Progress: { new: (id) => element('progress', id) },
    ProgressTrack: { new: () => element('progress-track') },
    ProgressIndicator: { new: () => element('progress-indicator') },
    Table: { new: (id) => element('table', id) },
    TableHeader: { new: (id) => element('table-header', id) },
    TableBody: { new: (id) => element('table-body', id) },
    TableRow: { new: (id, index) => element('table-row', id, { index }) },
    TableHead: { new: (id, index) => element('table-head', id, { index }) },
    TableCell: { new: (id, index) => element('table-cell', id, { index }) },
    exec: async (/** @type {[string, string[], { timeout?: number }?]} */ ...call) => { calls.push(call); return typeof execResult === 'function' ? execResult(...call) : execResult; },
    appHome: () => '/herdr/home',
    props: () => props,
    settings: () => host.settingsValue,
    run: (name, args) => { runs.push([name, args]); return null; },
    openOverlay: (spec) => { host.overlays.push(spec); return `overlay-${host.overlays.length}`; },
    closeOverlay: (id) => { host.closedOverlays.push(id); return null; },
    shared: (key) => host.sharedState[key],
    setShared: (key, value) => { host.sets.push([key, value]); host.sharedState[key] = value; },
    terminals: () => {
      if (host.terminalList instanceof Error) throw host.terminalList;
      return host.terminalList;
    },
    knownAgents: async () => {
      if (host.agentPrograms instanceof Error) throw host.agentPrograms;
      return host.agentPrograms;
    },
    agents: () => host.agentList,
    panes: () => host.paneList,
    spaces: () => host.spaceList,
    machines: () => host.machineList,
    setAgentOrder: (addresses) => { host.agentOrders.push(addresses); return null; },
    watchFolder: (path) => {
      if (starting !== null) starting.watcher = true;
      const entry = { path, settled: false, cancelled: false };
      /** @type {Promise<unknown> & { cancel?: () => void }} */
      const watch = new Promise((resolve, reject) => {
        entry.resolve = (paths) => { entry.settled = true; resolve(paths); };
        entry.reject = (error) => { entry.settled = true; reject(error); };
      });
      watch.cancel = () => { entry.cancelled = true; entry.resolve([]); };
      host.watches.push(entry);
      if (host.refusedWatches.has(path)) entry.reject(new Error(host.refusedWatches.get(path)));
      return watch;
    },
    theme: () => host.theme ?? new Proxy({}, { get: (_target, name) => String(name) }),
    themes: () => host.themes ?? [],
    readTextFile: async (path) => {
      if (path !== '/herdr/home/fabraik-queue/queue.json') return host.files[path] ?? null;
      assert.notEqual(cacheText, undefined, 'the test set no cache for the panel to read');
      const text = cacheText;
      if (host.cacheGate) await host.cacheGate;
      return text;
    },
  };
  let mod;
  try {
    const names = imports.map((found) => found[1]).join(', ').replaceAll(' as ', ': ');
    let first = true;
    const loaded = source.replace(HOST_IMPORT, () => { const line = first ? `const { ${names} } = globalThis.${key};\n` : ''; first = false; return line; });
    mod = await import(`data:text/javascript,${encodeURIComponent(loaded)}`);
  } finally {
    delete globalThis[key];
  }
  const pending = [];
  const cx = {
    spawn: (run) => {
      const outer = starting;
      const task = {};
      starting = task;
      let done;
      try {
        done = run(cx);
      } finally {
        starting = outer;
      }
      if (!task.watcher) pending.push(done);
      return done;
    },
    notify() { host.notified += 1; },
    sleep: async () => {},
    timer: { every: (ms, handler) => { const timer = { ms, handler, cancelled: false, cancel() { this.cancelled = true; } }; timers.push(timer); return timer; } },
    focus_handle: () => {
      const handle = { focused: false, focus() { for (const other of handles) other.focused = false; this.focused = true; }, is_focused() { return this.focused; }, release: () => true };
      handles.push(handle);
      return handle;
    },
    stop_propagation: () => { host.stopped += 1; },
    open_url: (url) => { host.opened.push(url); },
    bind_keys: (list) => { bindings.push(...list); return list.length; },
    read_from_clipboard: () => { host.clipboardReads += 1; return host.clipboard; },
  };
  const panel = new mod.default();
  if (!lifecycle) panel.init({}, { ...cx, spawn() {} });
  // What the tasks a handler started are still doing, from the handler's own start.
  const settled = (before) => Promise.all(pending.slice(before));
  // Settles every task started since `before`, those the tasks started in turn included.
  const drain = async (before) => {
    for (let seen = 0; pending.length - before > seen;) {
      seen = pending.length - before;
      await settled(before);
    }
  };
  // Settles every task a start started.
  const task = async (start) => {
    const before = pending.length;
    start(cx);
    await drain(before);
  };
  const render = () => {
    rendering = true;
    let tree;
    try {
      tree = panel.render(cx);
    } finally {
      rendering = false;
    }
    assert.deepEqual(madeWhileRendering, [], 'the panel makes no InputState while it renders');
    return tree;
  };
  host = {
    panel,
    calls,
    runs,
    cx,
    timers,
    overlays: [],
    closedOverlays: [],
    sharedState: {},
    settingsValue: {},
    files: {},
    cacheGate: null,
    sets: [],
    terminalList: [],
    agentPrograms: [],
    agentList: [],
    paneList: [],
    spaceList: [],
    machineList: [{ name: null, layout: 'ready' }],
    agentOrders: [],
    watches: [],
    refusedWatches: new Map(),
    handles,
    bindings,
    notified: 0,
    stopped: 0,
    clipboard: undefined,
    clipboardReads: 0,
    opened: [],
    render,
    task,
    started: () => task((recording) => panel.init({}, recording)),
    setCache: (cache) => { cacheText = cache === null ? null : JSON.stringify(cache); },
    batch: async (path, paths) => {
      const open = host.watches.filter((watch) => watch.path === path && !watch.settled);
      assert.equal(open.length, 1, `one watch of ${path} is open, found ${open.length}`);
      const before = pending.length;
      open[0].resolve(paths);
      // The watching task runs on to its next watch, and starts what the batch asks for, before the next turn.
      await new Promise((resolve) => { setImmediate(resolve); });
      await drain(before);
    },
    click: (button) => {
      const before = pending.length;
      if (!isDisabled(button)) button.click({}, cx);
      return settled(before);
    },
    emit: (input, event) => { for (const handler of input.state.handlers[event]) handler({}, cx); },
    type: (input, text) => {
      input.state.text = text;
      for (const handler of input.state.handlers.change) handler({}, cx);
    },
    press: (keyName) => {
      const before = pending.length;
      const found = [...walk(render())].find(([node]) => node.keyDown);
      assert.ok(found, 'the panel root handles key presses');
      found[0].keyDown({ key: keyName, keystroke: keyName, key_char: keyName, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }, cx);
      return settled(before);
    },
  };
  return host;
}

// What a read of the cache does for a view with no queue command: loads the cache the test set, then reads the Board's
// merge reports, as the end of a refresh does.
const readCache = (host) => host.task((cx) => cx.spawn(async (cx) => { await host.panel.load(); host.panel.readMerges(cx); }));

const textOf = (node) => (typeof node === 'string' ? node : node.kids.map(textOf).join(' '));
// A node's text as drawn on one line, its spans joined with no separator.
const flatText = (node) => (typeof node === 'string' ? node : node.kids.map(flatText).join(''));
function* walk(node, parent = null) {
  if (typeof node === 'string') return;
  yield [node, parent];
  for (const kid of node.kids) yield* walk(kid, node);
}
const buttonsIn = (node) => [...walk(node)].map(([found]) => found).filter((found) => found.kind === 'button');
const labelOf = (node) => called(node, 'accessibility_label').at(-1)?.[0];
// The Open log controls a tree draws.
const openLogButtons = (tree) => buttonsIn(tree).filter((button) => textOf(button).trim() === 'Open log');

// new behaviour: the panel reads no failure log, so an item's `log`, wherever it points, is dropped from the cache,
// adds no problem line, draws no Open log, and `open-log` is a command `queue.mjs` does not take.
test('a failure item with a log outside any runs folder adds no problem line, draws no Open log and has no open-log command', async (t) => {
  const log = join(temporaryFolder(t, 'herdr-queue-log-'), 'session.jsonl');
  writeFileSync(log, '{}\n');
  const reason = 'Card 81 stopped while building: tests red';
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);

  await refresh({ home, runCollector: () => collectorDocument({
    items: [{ card: 81, title: 'a81', category: 'failure', reason, log }],
  }) });

  assert.deepEqual(cache().problems, [], 'a log adds no problem line');
  assert.deepEqual(cache().items, [{ card: 81, title: 'a81', category: 'failure', reason, repository, key: `${repository}#81` }]);
  const host = await loadPanel({ code: 0, stdout: '', stderr: '' }, DECISIONS);
  host.panel.home = '/herdr/home';
  host.panel.state = { kind: 'read', cache: cache() };
  const drawn = host.render();
  assert.ok(textOf(drawn).includes(reason), `the item shows its reason: ${textOf(drawn)}`);
  assert.deepEqual(openLogButtons(drawn), [], 'an item with a log has no Open log');

  const opened = spawnSync(process.execPath, [QUEUE, 'open-log', `${repository}#81`, '--home', home], { encoding: 'utf8' });
  assert.deepEqual({ status: opened.status, stderr: opened.stderr }, { status: 2, stderr: QUEUE_USAGE });
});

test('a failure log over the cache limit is dropped and its item and a sibling both reach the cache', async (t) => {
  const reason = 'Card 81 stopped while building: tests red';
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);

  await refresh({ home, runCollector: () => collectorDocument({
    items: [
      { card: 81, title: 'a81', category: 'failure', reason, log: `/${'l'.repeat(1024 * 1024 + 1)}` },
      { card: 82, title: 'a82', category: 'question', question: 'Which one?' },
    ],
  }) });

  assert.deepEqual(cache().problems, [], 'no line says the queue is too large');
  // The cache ranks a question above a failure.
  assert.deepEqual(cache().items, [
    { card: 82, title: 'a82', category: 'question', question: 'Which one?', repository, key: `${repository}#82` },
    { card: 81, title: 'a81', category: 'failure', reason, repository, key: `${repository}#81` },
  ], 'both items reach the cache and neither carries a log');
});

// An item's controls: its response buttons hand the item's key, version and action to `queue.mjs act`. The expected
// buttons, texts and commands are written by hand from the plan's Responses, Marks, Progress and Drafts rules, never read
// off the panel.
const OK = { code: 0, stdout: '', stderr: '' };
const HOME = '/herdr/home';
const CHANGED = 'f'.repeat(64);
const BODY = {
  merge: { decisionCard: 'Ship it.', visual: 'none' },
  question: { question: 'Which colour?' },
  suggested: { reason: 'The lead proposes it.' },
  failure: { reason: 'stopped' },
  'usage-limit': { reason: 'limit' },
};
const digestEntry = { category: 'digest', repository: '/repos/a', sha: 's1', at: '2026-11-09T08:00:00Z', subject: 'merged s1' };

const keyOf = (card) => `/repos/a#${card}`;
const versionOf = (card) => card.toString(16).padStart(2, '0').repeat(32);
const queueItem = (category, card, fields) => ({
  category, key: keyOf(card), card, repository: '/repos/a', title: `a${card}`, version: versionOf(card), ...BODY[category], ...fields,
});
const panelCache = (items) => ({ format: 2, refreshedAt: new Date().toISOString(), fetchedAt: null, problems: [], digestUnread: [], items });

async function reload(host, items) {
  host.setCache(panelCache(items));
  await host.panel.load();
}

const nameOf = (button) => textOf(button).trim();
// The panel's controls that open the Decisions view, the Floor and the Settings view over the window.
const VIEW_BUTTONS = ['fabraik-queue-open-decisions', 'fabraik-queue-open-floor', 'fabraik-queue-open-settings'];
const strings = (tree) => [...walk(tree)].flatMap(([node]) => node.kids.filter((kid) => typeof kid === 'string'));
const nodesOf = (tree, kind) => [...walk(tree)].map(([node]) => node).filter((node) => node.kind === kind);
// What the stub exec was asked to run: queue.mjs with `args`, then `--home`.
const queueCall = (...args) => ({ program: 'node', args: [`${HOME}/mods/fabraik-queue/queue.mjs`, ...args, '--home', HOME] });
const ran = (host) => host.calls.map(([program, args]) => ({ program, args }));

function named(tree, name) {
  const found = buttonsIn(tree).filter((button) => nameOf(button) === name || labelOf(button) === name);
  assert.equal(found.length, 1, `exactly one ${name} button is drawn, found ${found.length}`);
  return found[0];
}

// A control's name: its text, or its accessible label where it draws an icon only, as the send control does.
const controlName = (button) => nameOf(button) || labelOf(button);
const sendName = (card) => `Send answer for card ${card}`;
const iconPaths = (button) => nodesOf(button, 'svg').map((icon) => icon.path);
const SEND_ICON = 'mods/workspace-chrome/chevron-right.svg';
const SPINNER_ICON = 'mods/workspace-chrome/spinner.svg';
const MERGE_PLACEHOLDER = 'Your answer: yes, what to change, or no';
const NO_RECORD_PHRASE = 'records answers only on a GitHub board';
// The line under a merge's answer box, and the line of a merge whose waiting version the panel cannot read.
const CARRY_LINE = 'Your coordinator chat gets this answer and carries it to the job.';
const UNREAD_VERSION_LINE = "The panel cannot read this card's waiting version, so answer in your coordinator chat.";
const RECORDED = 'Answer recorded on the card; the queue confirms on its next read';
const RELAYED = 'Sent to your coordinator chat';
const heldLine = (/** @type {string} */ machine) => `This question is waiting on ${machine}. Answer it in chat.`;
const HELD_UNREAD_LINE = 'Answer this question in chat. The holding computer could not be read.';
const undoOf = (tree, card) => buttonsIn(tree).find((button) => button.elementId === `fabraik-queue-undo-${keyOf(card)}`);

test("panel controls match each item's category and send its key, version and action", async () => {
  const suggested = queueItem('suggested', 8, { scope: 'Build the thing.' });
  const merge = (fields) => queueItem('merge', 5, fields);
  const parkMerge = { press: 'Put aside', expected: ['act', keyOf(5), 'park', versionOf(5)] };
  // The Decisions send is the solid button whose word is Send (plan S3 `answerBox`, frozen test 4); it is pressed by its label.
  const boxed = { responses: ['Put aside', 'Send'], boxes: [MERGE_PLACEHOLDER] };
  const unboxed = { responses: ['Put aside'], boxes: [] };
  /** @type {{ why: string, item: ReturnType<typeof queueItem>, responses: string[], boxes: string[], texts?: string[], answerLabel?: string, answer?: string, press?: string, expected?: string[] }[]} */
  const rows = [
    { why: 'a merge answered by the send control', item: merge(), ...boxed, answerLabel: 'Answer to card 5', answer: 'yes',
      texts: [CARRY_LINE], press: sendName(5), expected: ['act', keyOf(5), 'answer', versionOf(5), 'yes'] },
    { why: 'a merge put aside', item: merge(), ...boxed, texts: [CARRY_LINE], ...parkMerge },
    { why: 'a merge missing its proof', item: merge({ decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), ...unboxed,
      texts: ['Proof missing: screenshot unreadable. Reopen the job session.', UNREAD_VERSION_LINE], ...parkMerge },
    { why: 'a question explicitly answerable by an older queue reader', item: queueItem('question', 6, { answerable: true }), responses: ['Send'], boxes: ['Your answer for a'],
      answerLabel: 'Answer to card 6', answer: 'Blue.', texts: ['Which colour?'], press: sendName(6), expected: ['act', keyOf(6), 'answer', versionOf(6), 'Blue.'] },
    { why: 'a question waiting on another computer', item: queueItem('question', 7, { heldOn: 'machine-b' }), responses: [], boxes: [], texts: [heldLine('machine-b')] },
    { why: 'a question whose holding computer was not read', item: queueItem('question', 7), responses: [], boxes: [], texts: [HELD_UNREAD_LINE] },
    { why: 'a suggested card with a scope, accepted', item: suggested, responses: ['Accept card', 'Reject'], boxes: [],
      texts: ['Build the thing.'], press: 'Accept card', expected: ['act', keyOf(8), 'keep', versionOf(8)] },
    { why: 'a suggested card with a scope, rejected', item: suggested, responses: ['Accept card', 'Reject'], boxes: [],
      press: 'Reject', expected: ['act', keyOf(8), 'drop', versionOf(8)] },
    { why: 'a suggested card without a scope', item: queueItem('suggested', 9), responses: ['Reject'], boxes: [],
      texts: ['Accept needs its What to build and acceptance criteria: answer it in chat'], press: 'Reject', expected: ['act', keyOf(9), 'drop', versionOf(9)] },
    { why: 'a failure without a log', item: queueItem('failure', 13), responses: ['Dismiss'], boxes: [] },
    { why: 'a usage-limit stop', item: queueItem('usage-limit', 11), responses: [], boxes: [] },
  ];
  for (const row of rows) {
    const host = await itemScene([row.item]);
    const tree = host.render();
    assert.ok(!strings(tree).some((text) => text.includes(NO_RECORD_PHRASE)), `${row.why}: no line says the panel records answers only on a GitHub board`);
    assert.deepEqual(itemNames(tree, row.item.key), row.responses, `${row.why}: its buttons`);
    assert.deepEqual(nodesOf(tree, 'input').map((input) => input.state.placeholder), row.boxes, `${row.why}: its boxes`);
    for (const text of row.texts ?? []) assert.ok(strings(tree).includes(text), `${row.why} draws "${text}"`);
    if (row.answer !== undefined) {
      const [box] = nodesOf(tree, 'input');
      assert.equal(labelOf(box), row.answerLabel, `${row.why}: the answer box is labelled`);
      assert.deepEqual([nameOf(named(tree, row.press)), iconPaths(named(tree, row.press))], ['Send', []], `${row.why}: the send control is the word Send`);
      assert.ok(isDisabled(named(tree, row.press)), `${row.why}: the send control is off while the box is empty`);
      host.type(box, row.answer);
      assert.ok(!isDisabled(named(host.render(), row.press)), `${row.why}: the send control is on once the box holds words`);
    }
    if (row.press !== undefined) await host.click(named(host.render(), row.press));
    assert.deepEqual(ran(host), row.press === undefined ? [] : [queueCall(.../** @type {string[]} */ (row.expected))], `${row.why}: the commands run`);
  }

  // While a command of the item runs, the pressed button reads Working or the send control shows the spinner, and the
  // item's other controls are off.
  for (const [press, receipt] of [['Put aside', 'Put aside; the queue confirms on its next read'], [sendName(5), 'Sent to your coordinator chat']]) {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const working = await itemScene([merge()], () => held);
    working.type(nodesOf(working.render(), 'input')[0], 'yes');
    const pressed = working.click(named(working.render(), press));
    const during = working.render();
    const parking = press === 'Put aside';
    // The Decisions send is the word Send, with no arrow (plan S3 `answerBox`, frozen test 4), and the spinner beside it while it sends.
    assert.deepEqual(iconPaths(named(during, sendName(5))), parking ? [] : [SPINNER_ICON], `${press}: the send control shows the spinner only while it sends`);
    assert.ok(isDisabled(named(during, sendName(5))), `${press}: the send control is off while a command runs`);
    assert.ok(isDisabled(named(during, parking ? 'Working' : 'Put aside')), `${press}: the item's other control is off`);
    if (parking) assert.ok(!buttonsIn(during).some((button) => nameOf(button) === 'Put aside'), 'the pressed button no longer reads Put aside');
    await working.click(named(during, parking ? 'Working' : 'Put aside'));
    await working.click(named(during, sendName(5)));
    working.emit(nodesOf(during, 'input')[0], 'submit');
    assert.equal(working.calls.length, 1, `${press}: no second command starts while one runs, Enter included`);
    release(OK);
    await pressed;
    assert.ok(strings(working.render()).includes(receipt), `${press}: the receipt is drawn`);
  }

  // A refusal leaves the item open with one line naming the button and the reason.
  const refused = await itemScene([suggested], { code: 1, stdout: '', stderr: 'the item changed\n' });
  await refused.click(named(refused.render(), 'Accept card'));
  const after = refused.render();
  assert.ok(strings(after).includes('Accept card failed: the item changed'), `the refusal is shown: ${strings(after).join(' | ')}`);
  assert.deepEqual(itemNames(after, keyOf(8)), ['Accept card', 'Reject'], 'a refused item stays open');
  assert.ok(!strings(after).includes('Accepted; the queue confirms on its next read'), 'a refused answer leaves no receipt');

  // An empty answer or one over 500 characters runs nothing, from the send control or Enter; 500 characters go on Enter.
  const answers = await itemScene([queueItem('question', 6, { answerable: true })]);
  const [box] = nodesOf(answers.render(), 'input');
  for (const bad of ['', 'x'.repeat(501)]) {
    answers.type(box, bad);
    await answers.click(named(answers.render(), sendName(6)));
    answers.emit(box, 'submit');
  }
  assert.deepEqual(ran(answers), [], 'an empty answer and a 501-character answer run nothing');
  assert.ok(strings(answers.render()).includes('Send answer failed: the answer is 501 characters, over the 500 limit'), 'Enter on a long answer says why');
  answers.type(box, 'x'.repeat(500));
  await answers.task(() => answers.emit(box, 'submit'));
  assert.deepEqual(ran(answers), [queueCall('act', keyOf(6), 'answer', versionOf(6), 'x'.repeat(500))], 'Enter sends 500 characters');
});

// A weekly retro as the queue carries it: a suggested item with its write-up and its card drafts. Draft 1's problem is
// Markdown that would hide what it holds, a link whose address is the private text.
const RETRO_DRAFT = { n: 1, repository: 'example-owner/a', title: 'Shorter refusals in the panel', label: 'enhancement', workstream: 'Platform',
  problem: '[Queue issue](PRIVATE_CLIENT_584)', build: 'One short line for each refusal.', criteria: ['Every refusal fits one line.', 'No refusal names a credential.'] };
const RETRO_WRITE_UP = '## Proposals\n\n### Proposal 1 for example-owner/a\n\nSummary: Refusals are too long to read.';
const retroItem = (fields) => queueItem('suggested', 60, { reason: '1 proposal and 0 places I think you were wrong', writeUp: RETRO_WRITE_UP, proposals: [RETRO_DRAFT], ...fields });

test('ANTI-REGRESSION: a weekly retro draws each card draft and a plain write-up as written, never as Markdown', async () => {
  const drawn = (await itemScene([retroItem()])).render();
  const plainTexts = [...walk(drawn)].filter(([node]) => node.kind !== 'markdown').flatMap(([node]) => node.kids.filter((kid) => typeof kid === 'string'));
  const markdownTexts = nodesOf(drawn, 'markdown').map(textOf);
  assert.deepEqual(markdownTexts, [RETRO_WRITE_UP], 'the write-up is the one Markdown view');
  const { title, label, workstream, problem, build, criteria } = RETRO_DRAFT;
  for (const value of [title, label, workstream, problem, build, ...criteria]) {
    assert.ok(plainTexts.some((text) => text.includes(value)), `${value} is drawn whole as plain text: ${JSON.stringify(plainTexts)}`);
    assert.ok(!markdownTexts.some((text) => text.includes(value)), `${value} is in no Markdown view`);
  }

  const lines = ['See [docs](https://example.com/d).', '![x](https://attacker.example/x.png)', '<img src="https://attacker.example/y.png">'];
  const note = 'Shown as written, without formatting or links.';
  const plain = (await itemScene([retroItem({ writeUp: { plain: lines.join('\n') } })])).render();
  assertInOrder(flowOf(plain), [note, ...lines], 'the plain write-up follows its note, line by line');
  const noted = [...walk(plain)].map(([node]) => node).find((node) => node.kids.includes(note));
  assert.equal(called(noted, 'text_color').at(-1)?.[0], 'muted', 'the note is a muted line');
  assert.deepEqual(nodesOf(plain, 'markdown'), [], 'no Markdown view is drawn');
  assert.deepEqual(nodesOf(plain, 'image'), [], 'no image is drawn');
  assert.equal([...walk(plain)].filter(([node]) => node.linkClick !== null).length, 0, 'no node handles a link');
});

test('a weekly retro item offers one control per proposal a card can be made from and Close retro', async () => {
  const second = { ...RETRO_DRAFT, n: 2, title: 'A second card draft' };
  const made = { ...RETRO_DRAFT, n: 3, title: 'A card already made', card: { repository: 'example-owner/a', number: 71 } };
  const item = retroItem({ proposals: [RETRO_DRAFT, second, made] });
  const controls = ['Close retro', 'Make proposal 1 a card', 'Make proposal 2 a card'];
  const host = await itemScene([item]);
  const tree = host.render();
  assert.ok(strings(tree).includes('Weekly retro') && !strings(tree).includes('Suggested card'), 'the chip reads Weekly retro');
  assert.deepEqual(itemNames(tree, keyOf(60)), controls, 'one control per unmade proposal, and Close retro');
  assert.equal(labelOf(named(tree, 'Make proposal 2 a card')), 'Make proposal 2 a card: A second card draft');
  assert.ok(strings(tree).includes('Proposal 3 is now a card 71'), 'a made proposal shows its card');

  // A pick sends the key, version, action and number, keeps the item open and starts a refresh.
  const making = 'Proposal 2 is being made a card; the queue confirms on its next read';
  await host.click(named(tree, 'Make proposal 2 a card'));
  assert.deepEqual(ran(host)[0], queueCall('act', keyOf(60), 'pick', versionOf(60), '2'));
  assert.ok(ran(host).slice(1).some(({ args }) => args[1] === 'refresh'), 'a made card starts a refresh');
  const after = host.render();
  assert.deepEqual(itemNames(after, keyOf(60)), ['Close retro', 'Make proposal 1 a card'], 'the item stays open without the pressed control');
  assert.ok(strings(after).includes(making), 'the made proposal says the queue confirms it');
  await reload(host, [retroItem({ proposals: [RETRO_DRAFT, { ...second, card: { repository: 'example-owner/b', number: 9 } }, made] })]);
  const read = host.render();
  assert.ok(strings(read).includes('Proposal 2 is now b card 9') && !strings(read).includes(making), 'the next read names the card it became');
  assert.deepEqual(itemNames(read, keyOf(60)), ['Close retro', 'Make proposal 1 a card']);

  // A refusal leaves the item open with one line naming the control and the reason.
  const refused = await itemScene([item], { code: 1, stdout: '', stderr: 'the item changed\n' });
  await refused.click(named(refused.render(), 'Make proposal 1 a card'));
  assert.ok(strings(refused.render()).includes('Make proposal 1 a card failed: the item changed'), strings(refused.render()).join(' | '));
  assert.deepEqual(itemNames(refused.render(), keyOf(60)), controls, 'a refused pick keeps every control');

  const closing = await itemScene([item]);
  await closing.click(named(closing.render(), 'Close retro'));
  assert.deepEqual(ran(closing), [queueCall('act', keyOf(60), 'drop', versionOf(60))]);
  assert.ok(strings(closing.render()).includes('Closed; the queue confirms on its next read'), 'a closed retro leaves its receipt');

  const empty = (await itemScene([retroItem({ reason: 'Nothing to report this week', proposals: [] })])).render();
  assert.deepEqual(itemNames(empty, keyOf(60)), ['Close retro'], 'a retro with no draft offers only Close retro');
  assert.ok(strings(empty).includes('No card can be made from this retro.') && !strings(empty).includes('Cards you can make'));
});

test('an answer draft is cleared when its question changes', async () => {
  const notice = 'This question changed; your draft was cleared.';
  const asked = (version, question) => queueItem('question', 6, { answerable: true, version, question });
  const host = await itemScene([asked(versionOf(6), 'Which colour?')]);
  const drawn = async () => host.render();
  const boxNow = async () => nodesOf(await drawn(), 'input')[0];

  host.type(await boxNow(), 'Blue.');
  await reload(host, [asked(versionOf(6), 'Which colour?')]);
  assert.equal((await boxNow()).state.value(), 'Blue.', 'a load of the same question keeps the draft');

  await reload(host, [asked(CHANGED, 'Which colour now?')]);
  assert.ok(strings(await drawn()).includes(notice), 'the changed question says its draft was cleared');
  assert.equal((await boxNow()).state.value(), '', 'the old draft is gone');
  host.type(await boxNow(), 'Green.');

  await reload(host, []);
  await reload(host, [asked(CHANGED, 'Which colour now?')]);
  assert.equal((await boxNow()).state.value(), '', 'a draft whose question left the cache is dropped');
  host.type(await boxNow(), 'Green.');
  await host.click(named(await drawn(), sendName(6)));
  assert.deepEqual(ran(host), [queueCall('act', keyOf(6), 'answer', CHANGED, 'Green.')], 'Send passes the version its draft is keyed by');
});

test('one key clears the digest', async () => {
  const host = await itemScene([queueItem('merge', 5), digestEntry]);
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  assert.equal(host.handles.length, 1, 'init makes one focus handle and render makes none');
  assert.deepEqual(called(root, 'track_focus'), [[host.handles[0]]], 'the root that takes the key tracks that handle');

  await host.press('x');
  assert.deepEqual(ran(host), [], 'another key runs nothing');

  // An input that has emitted focus and not blur holds the keyboard, so c is typed text and clears nothing.
  const [box] = nodesOf(host.render(), 'input');
  host.emit(box, 'focus');
  await host.press('c');
  assert.deepEqual(ran(host), [], 'c runs nothing while an input holds the keyboard');
  host.emit(box, 'blur');
  await host.press('c');
  assert.deepEqual(ran(host), [queueCall('clear-digest')], 'c clears the digest again after blur');

  const bare = await itemScene([queueItem('merge', 5)]);
  await bare.press('c');
  assert.deepEqual(ran(bare), [], 'c runs nothing while the digest is empty');
});

test("a handled item becomes a receipt whose Undo takes back the panel's own record and names a refusal", async () => {
  const parked = 'Put aside; the queue confirms on its next read';
  const record = { code: 0, stdout: '{"r":5}\n', stderr: '' };
  const moved = 'queue: x: card 5 moved since it was put aside: it is now in Ready';
  const noUndoCoordinator = 'No Undo: your coordinator may already have read this answer, so correct it in chat';
  const items = [queueItem('merge', 5), queueItem('merge', 6), queueItem('failure', 10),
    queueItem('question', 12, { answerable: true }), queueItem('merge', 7)];
  const results = [];
  const host = await itemScene(items, () => results.shift() ?? OK);

  // A written action leaves a receipt with Undo, which passes the queue's record back and reopens the card.
  results.push(record);
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  let tree = host.render();
  assert.deepEqual(ran(host), [queueCall('act', keyOf(5), 'park', versionOf(5))], 'the act starts no refresh');
  assert.ok(!hasCard(tree, 5), 'the handled item is no longer a card');
  assert.ok(strings(tree).includes(parked) && strings(tree).includes('a card 5, a5'), `the receipt is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(undoOf(tree, 5), 'a written action has Undo');
  assert.equal(labelOf(undoOf(tree, 5)), 'Undo for card 5', 'Undo is named for its card');

  results.push(OK);
  await host.click(undoOf(tree, 5));
  tree = host.render();
  assert.deepEqual(ran(host).at(-1), queueCall('undo', keyOf(5), 'park', '{"r":5}'), 'Undo passes the record the act returned');
  assert.ok(!strings(tree).includes(parked), 'the receipt is gone');
  buttonOf(tree, keyOf(5), 'Put aside');

  // A refusal keeps the receipt and Undo, and says why.
  results.push(record, { code: 1, stdout: '', stderr: `${moved}\n` });
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  await host.click(undoOf(host.render(), 5));
  tree = host.render();
  assert.ok(strings(tree).includes(parked), 'the receipt stays');
  assert.ok(strings(tree).includes(`Undo failed: ${moved}`), `the refusal is shown: ${strings(tree).join(' | ')}`);
  assert.ok(!hasCard(tree, 5), 'the item stays handled');
  assert.ok(undoOf(tree, 5), 'Undo stays offered');

  // A write the queue returned no record for cannot be undone, and says why.
  results.push(OK);
  await selectCard(host, keyOf(7));
  await host.click(buttonOf(host.render(), keyOf(7), 'Put aside'));
  tree = host.render();
  assert.equal(undoOf(tree, 7), undefined, 'an act without a record has no Undo');
  assert.ok(strings(tree).includes("No Undo: a's queue reader predates it"), `the reason is shown: ${strings(tree).join(' | ')}`);

  // A sent merge answer is a written action too, with no Undo: its receipt says it went to the coordinator chat, and
  // the line saying why it has no Undo follows.
  await selectCard(host, keyOf(6));
  host.type(boxOf(host.render(), 'Answer to card 6'), 'yes');
  await host.click(named(host.render(), sendName(6)));
  tree = host.render();
  const lines = strings(tree);
  assert.ok(!hasCard(tree, 6) && lines.includes(RELAYED) && lines.includes('a card 6, a6'), `card 6: the answer's receipt is drawn: ${lines.join(' | ')}`);
  assert.equal(lines[lines.indexOf(RELAYED) + 1], noUndoCoordinator, 'card 6: the no-Undo line follows the receipt line');
  assert.equal(undoOf(tree, 6), undefined, 'card 6: a sent answer has no Undo');
  // A question's receipt says it was recorded, and why it has no Undo.
  await selectCard(host, keyOf(12));
  host.type(boxOf(host.render(), 'Answer to card 12'), 'Blue.');
  await host.click(named(host.render(), sendName(12)));
  tree = host.render();
  assert.deepEqual(ran(host).at(-1), queueCall('act', keyOf(12), 'answer', versionOf(12), 'Blue.'));
  const receipts = strings(tree);
  assert.deepEqual([RELAYED, RECORDED, noUndoCoordinator].map((line) => receipts.filter((found) => found === line).length), [1, 1, 2], 'the question adds its receipt and no-Undo lines');
  assert.equal(receipts[receipts.indexOf(RECORDED) + 1], noUndoCoordinator, 'the no-Undo line follows the question receipt line');
  assert.equal(undoOf(tree, 12), undefined, 'an answer has no Undo');

  // A local mark has Undo, which reopens the card and runs nothing.
  await selectCard(host, keyOf(10));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  tree = host.render();
  assert.ok(strings(tree).includes('Dismissed'));
  const callsBefore = host.calls.length;
  assert.equal(labelOf(undoOf(tree, 10)), 'Undo for card 10', 'Undo is named for its card');
  await host.click(undoOf(tree, 10));
  tree = host.render();
  assert.ok(!strings(tree).includes('Dismissed'), 'the receipt is gone');
  buttonOf(tree, keyOf(10), 'Dismiss');
  assert.equal(host.calls.length, callsBefore, 'Undo of a local mark runs nothing');

  // A load that still holds the item keeps its mark; one without its key and version drops the mark.
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  await reload(host, items);
  assert.ok(!hasCard(host.render(), 10), 'a load that still holds the item keeps its mark');
  await reload(host, [items[0], items[1], queueItem('failure', 10, { version: CHANGED })]);
  assert.ok(hasCard(host.render(), 10), 'the card at another version is an item');
  await reload(host, items);
  tree = host.render();
  assert.ok(hasCard(tree, 10) && !strings(tree).includes('Dismissed'), 'the dropped mark does not return with its old version');
  assert.ok(!hasCard(tree, 5) && !hasCard(tree, 6), 'the other marks are kept');
});

// Card #858, criterion 5: the queue reads its tracker only when opened or refreshed, so no view starts a timer. The panel
// reads only the waiting menus and runs no `refresh` or `report`; an overlay view runs one `refresh` as it starts, over a
// saved read that is not young and clean, and one more at each press of its Refresh control.
const LIFECYCLE_VIEWS = [
  { name: 'Decisions', props: { view: 'decisions' } },
  { name: 'the Floor', props: { view: 'floor' } },
  { name: 'the Board', props: { view: 'board', repository: '/repos/a' } },
];
const refreshesOf = (host) => ran(host).filter(({ args }) => args[1] === 'refresh');

test('no view starts a timer once it has started, and the panel runs no refresh or report', async () => {
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, view.props, { lifecycle: true });
    host.setCache(panelCache([queueItem('merge', 5)]));
    await host.started();
    assert.deepEqual(host.timers, [], `${view.name} starts no timer`);
    assert.equal(refreshesOf(host).length, 1, `${view.name} runs one refresh as it starts`);
    assert.ok(ran(host).every(({ args }) => args[1] !== 'report'), `${view.name} runs no report as it starts`);
  }
  const panel = await loadPanel(OK, {}, { lifecycle: true });
  panel.setCache(panelCache([queueItem('merge', 5)]));
  await panel.started();
  assert.deepEqual(panel.timers, [], 'the panel starts no timer');
  assert.deepEqual(ran(panel), [queueCall('menus', '[]')], 'the panel runs only its read of the waiting menus as it starts');
});

// Card #327: each view keeps its own read. A read the test holds is one refresh the stub keeps waiting: `reached(n)` waits
// for refresh n to arrive, at most 100 turns of the event loop, then fails with "refresh n never arrived" so a missing read
// fails the test and does not hang it; the refresh waits until `release(n, cache)` has `write` set `cache`, as queue.mjs
// writes its read, and succeeds, or until `fail(n, cause)` fails it with `cause` as its last line; every other command
// succeeds at once. Ending a refresh that has not arrived fails the test.
function heldReads(write) {
  const reads = [];
  const readOf = (n) => {
    while (reads.length < n) {
      const read = { arrived: false };
      read.result = new Promise((resolve) => { read.end = resolve; });
      reads.push(read);
    }
    return reads[n - 1];
  };
  const arrived = (n) => {
    const read = readOf(n);
    assert.ok(read.arrived, `refresh ${n} has arrived before the test ends it`);
    return read;
  };
  let made = 0;
  return {
    exec: (/** @type {string} */ _program, /** @type {string[]} */ args) => {
      if (args[1] !== 'refresh') return OK;
      const read = readOf((made += 1));
      read.arrived = true;
      return read.result;
    },
    reached: async (n) => {
      const read = readOf(n);
      for (let turns = 0; !read.arrived; turns += 1) {
        assert.ok(turns < 100, `refresh ${n} never arrived`);
        await nextTurn();
      }
    },
    release: (n, cache) => {
      const read = arrived(n);
      write(cache);
      read.end(OK);
    },
    fail: (n, cause) => { arrived(n).end({ code: 1, stdout: '', stderr: `${cause}\n` }); },
  };
}
// Waits one turn of the event loop, by which every promise already settling has run on, a held read's included.
const nextTurn = () => new Promise((resolve) => { setImmediate(resolve); });
// A read of board a, card 5 in progress at the first place of its column, begun `age` ms before now, or giving no start
// where `age` is null.
const readOfAge = (age, fields = {}) => ({
  ...panelCache([]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })] })],
  ...(age === null ? {} : { readStartedAt: new Date(Date.now() - age).toISOString() }), ...fields,
});
// A view header's Refresh control, found by its icon whatever its label says.
const REFRESH_ICON = 'mods/fabraik-queue/refresh.svg';
function refreshControl(tree) {
  const found = buttonsIn(tree).filter((button) => iconPaths(button).includes(REFRESH_ICON));
  assert.equal(found.length, 1, `exactly one Refresh control is drawn, found ${found.length}`);
  return found[0];
}
// What a view header draws of its read: the texts before Refresh in its row, in order, the row itself, the colour its
// icon is drawn in (the last one set on the way down from the control to the icon), its label and whether it is off.
function readHeader(tree) {
  const button = refreshControl(tree);
  const row = [...walk(tree)].find(([node]) => node === button)?.[1];
  const parents = new Map();
  for (const [node, parent] of walk(button)) parents.set(node, parent);
  const path = [];
  for (let node = nodesOf(button, 'svg')[0]; node; node = parents.get(node)) path.unshift(node);
  return {
    before: row.kids.slice(0, row.kids.indexOf(button)).map(flatText),
    row,
    icon: path.flatMap((node) => called(node, 'text_color')).at(-1)?.[0],
    label: labelOf(button),
    off: isDisabled(button),
  };
}

// new behaviour: Refresh is never off for a running read; a press while one runs queues one more in that view, which
// begins only once the running read ends, and the header says so at once; a view closed first starts no queued read.
// Expectations from card #327's narrowed criterion 1, "the Refresh button stays clickable while that view's read runs,
// and a press queues one follow-up read in that view however often it is pressed", and the plan's Design; the panel part
// is carried from card #858.
test('Refresh stays on during a read, shows it at once, and any number of presses queue exactly one more read in that view, which a view closed first never starts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  for (const view of LIFECYCLE_VIEWS) {
    let holding = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => (holding ? reads.exec(program, args) : OK), view.props, { lifecycle: true });
    host.setCache(readOfAge(1000));
    await host.started();
    const before = refreshesOf(host).length;
    const begun = () => refreshesOf(host).length - before;

    holding = true;
    const idle = host.notified;
    const presses = [host.click(refreshControl(host.render()))];
    assert.equal(readHeader(host.render()).off, false, `${view.name}: Refresh stays on while the read its press began runs`);
    assert.ok(host.notified > idle, `${view.name}: the press redraws the view at once`);
    assert.equal(readHeader(host.render()).before[0], 'Reading', `${view.name}: the header says Reading at once`);
    await reads.reached(1);

    const running = host.notified;
    presses.push(host.click(refreshControl(host.render())), host.click(refreshControl(host.render())));
    assert.ok(host.notified > running, `${view.name}: a press during the read redraws the view`);
    assert.equal(readHeader(host.render()).before[0], 'Reading, one more queued', `${view.name}: the header says one more read is queued`);
    assert.equal(begun(), 1, `${view.name}: presses during a read begin no read while it runs`);

    reads.release(1, readOfAge(0));
    await nextTurn();
    assert.equal(begun(), 2, `${view.name}: the queued read begins once the first ends`);
    await reads.reached(2);
    reads.release(2, readOfAge(0));
    await Promise.all(presses);
    assert.equal(begun(), 2, `${view.name}: three presses during one read queue exactly one more`);
    assert.equal(readHeader(host.render()).off, false, `${view.name}: Refresh is on once the reads end`);
    assert.deepEqual(host.timers, [], `${view.name} starts no timer`);

    // A view closed while its read runs and one more is queued starts the queued read never.
    /** @type {PanelHost} */
    let closing;
    const closingReads = heldReads((cache) => closing.setCache(cache));
    let holdingClosing = false;
    closing = await loadPanel((program, args) => (holdingClosing ? closingReads.exec(program, args) : OK), view.props, { lifecycle: true });
    closing.setCache(readOfAge(1000));
    await closing.started();
    const opened = refreshesOf(closing).length;
    holdingClosing = true;
    const closingPresses = [closing.click(refreshControl(closing.render()))];
    await closingReads.reached(1);
    closingPresses.push(closing.click(refreshControl(closing.render())));
    await closing.panel.close();
    closingReads.release(1, readOfAge(0));
    await Promise.all(closingPresses);
    await nextTurn();
    assert.equal(refreshesOf(closing).length - opened, 1, `${view.name}: a view closed with one read queued runs one refresh in all`);
  }
  const panel = await loadPanel(OK, {}, { lifecycle: true });
  panel.setCache(panelCache([queueItem('merge', 5)]));
  await panel.started();
  assert.ok(!buttonsIn(panel.render()).some((button) => controlName(button) === 'Refresh' || iconPaths(button).includes(REFRESH_ICON)),
    'the panel draws no Refresh control');
});

// new behaviour: a view closed after its read ended, while it loads that read's result, starts no read it queued.
// Expectation from the plan's Design, "a closed view starts nothing further".
test('a view closed while its read\'s result loads never starts the read it queued', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merged = [{ sha: 'a'.repeat(40), at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  for (const view of LIFECYCLE_VIEWS) {
    let holding = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => (holding ? reads.exec(program, args) : OK), view.props, { lifecycle: true });
    host.setCache(readOfAge(1000));
    await host.started();
    holding = true;
    const presses = [host.click(refreshControl(host.render()))];
    await reads.reached(1);
    presses.push(host.click(refreshControl(host.render())));
    assert.equal(readHeader(host.render()).before[0], 'Reading, one more queued', `${view.name}: one more read is queued`);
    // The load of read 1's result waits at the cache gate, a thenable that records the load reached it.
    let gateReached = false;
    let openLoad = () => {};
    host.cacheGate = { then: (resolve) => { gateReached = true; openLoad = () => resolve(undefined); } };
    // Read 1 carries a merge, and saves one second after the opening cache, so a Board would read its report once the
    // result loads.
    reads.release(1, readOfAge(0, {
      refreshedAt: new Date(Date.now() + 1000).toISOString(),
      boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })], merged })],
    }));
    for (let turns = 0; !gateReached; turns += 1) {
      assert.ok(turns < 100, `${view.name}: read 1's result was never loaded`);
      await nextTurn();
    }
    await host.panel.close();
    const closed = ran(host);
    host.cacheGate = null;
    openLoad();
    await Promise.all(presses);
    await nextTurn();
    assert.deepEqual(ran(host), closed, `${view.name}: the view closed during the load runs nothing more, its queued read and any merge report included`);
  }
});

test('a view shows when it read as a clock time, with the date when that was not today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const read = (at) => ({ ...panelCache([queueItem('merge', 5)]), refreshedAt: new Date(at).toISOString() });
  // The lines of text a tree draws, each with its spans joined.
  const lines = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((kid) => typeof kid === 'string'));
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, view.props);
    host.settingsValue = { font_family: 'Fira Code' };
    host.setCache(read(new Date(2026, 10, 19, 14, 2).getTime()));
    await host.panel.load();
    const today = lines(host.render()).find((node) => flatText(node) === 'Read at 14:02');
    assert.ok(today, `${view.name}: a read today shows its clock time: ${strings(host.render()).join(' | ')}`);
    // new behaviour: the clock time is its own span, set in the monospace face Herdr names.
    const clockSpan = [...walk(today)].map(([node]) => node).filter((node) => node.kids.length === 1 && node.kids[0] === '14:02');
    assert.equal(clockSpan.length, 1, `${view.name}: the clock time is its own span`);
    assert.deepEqual(called(clockSpan[0], 'font_family').at(-1), ['Fira Code'], `${view.name}: the clock time is set in the monospace face`);
    host.setCache(read(new Date(2026, 10, 18, 14, 2).getTime()));
    await host.panel.load();
    assert.ok(lines(host.render()).some((node) => flatText(node) === 'Read 18 Nov, 14:02'), `${view.name}: an earlier day's read shows its date and time`);
  }
});

// The shared header (card #112, plan S2): every view draws the Decisions, Floor and Board tabs, and a tab opens its view in
// the one overlay. The expected overlay calls are the owner's decision 1 and the plan's shared-header paragraph: the key
// `fabraik-queue-view`, the tab's name as `props.view`, and for the Board the Board's own project, else the selected card's
// project (the first waiting card is selected as Decisions opens), else the first project the read lists.
const VIEW_TABS = ['Decisions', 'Floor', 'Board', 'Settings'];
const tabsOf = (tree) => VIEW_TABS.map((name) => {
  const found = buttonsIn(tree).filter((button) => nameOf(button).split(' ')[0] === name || labelOf(button)?.split(',')[0] === name);
  assert.equal(found.length, 1, `one ${name} tab is drawn, found ${found.length}`);
  return found[0];
});

// new behaviour
test("every view's header carries the Decisions, Floor and Board tabs, the current one marked, and a tab opens its view in the one overlay", async () => {
  const items = [inRepository('acme/api', 'merge', 1), inRepository('other/web', 'merge', 2)];
  const boards = [floorBoard('other/web'), floorBoard('acme/api')];
  const cache = { ...panelCache(items), boards };
  const scenes = [
    { name: 'Decisions', current: 'Decisions', props: { view: 'decisions' }, board: '/repos/acme/api' },
    { name: 'the Floor', current: 'Floor', props: { view: 'floor' }, board: '/repos/other/web' },
    { name: 'the Board', current: 'Board', props: { view: 'board', repository: '/repos/acme/api' }, board: '/repos/acme/api' },
    { name: 'Settings', current: 'Settings', props: { view: 'settings' }, board: '/repos/other/web' },
  ];
  for (const scene of scenes) {
    const host = await loadPanel(OK, scene.props);
    host.setCache(cache);
    await host.panel.load();
    const tabs = tabsOf(host.render());
    for (const [index, name] of VIEW_TABS.entries()) {
      if (name === scene.current) {
        assert.equal(tabs[index].click, null, `${scene.name}: the current tab, ${name}, takes no press`);
        assert.ok(labelOf(tabs[index])?.endsWith('current view'), `${scene.name}: the current tab is marked: ${labelOf(tabs[index])}`);
        continue;
      }
      host.overlays.length = 0;
      await host.click(tabsOf(host.render())[index]);
      const expected = name === 'Board' ? viewSpec('board', scene.board) : viewSpec(name.toLowerCase(), undefined);
      assert.deepEqual(host.overlays, [expected], `${scene.name}: the ${name} tab opens ${name} in the one keyed overlay`);
    }
    assert.deepEqual(host.runs.filter(([run]) => SPACE_COMMANDS.includes(run)), [], `${scene.name}: a tab makes no space or tab`);
  }

  // A fixture with no read has no project for the Board to open, so its Board tab is off while the others stay on.
  const unread = await loadPanel(OK, { view: 'decisions' });
  unread.setCache(null);
  await unread.panel.load();
  const [decisions, floor, board] = tabsOf(unread.render());
  assert.ok(isDisabled(board), 'the Board tab is off while no project has been read');
  assert.ok(!isDisabled(floor), 'the Floor tab stays on');
  assert.equal(decisions.click, null, 'the current tab takes no press');
  await unread.click(board);
  assert.deepEqual(unread.overlays, [], 'a press on the off Board tab opens nothing');
});

// new behaviour
test("a view's Close is the x icon labelled Close overlay, with the tooltip Close (Esc)", async () => {
  for (const view of LIFECYCLE_VIEWS) {
    const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
    host.setCache(panelCache([queueItem('merge', 5)]));
    await host.panel.load();
    const tree = host.render();
    const close = buttonsIn(tree).filter((button) => labelOf(button) === 'Close overlay');
    assert.equal(close.length, 1, `${view.name}: one control is labelled Close overlay`);
    assert.deepEqual([...walk(close[0])].map(([node]) => node).filter((node) => node.kind === 'svg').map((node) => node.path),
      ['mods/workspace-chrome/x.svg'], `${view.name}: Close is the x icon`);
    assert.equal(nameOf(close[0]), '', `${view.name}: Close shows no word`);
    assert.equal(tooltipOf(close[0]), 'Close (Esc)', `${view.name}: Close carries the tooltip Close (Esc)`);
  }
});

// new behaviour
test('the Decisions progress fills in ansi2 and sets its counts in monospace', async () => {
  const host = await loadPanel(OK, { view: 'decisions' });
  host.settingsValue = { font_family: 'Fira Code' };
  host.setCache(panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]));
  await host.panel.load();
  const tree = host.render();
  const flat = (node) => (typeof node === 'string' ? node : node.kids.map(flat).join(''));
  const label = [...walk(tree)].map(([node]) => node).find((node) => node.kids.some((kid) => typeof kid === 'string') && flat(node) === '2 waiting, 0 handled');
  assert.ok(label, 'the label still reads "2 waiting, 0 handled"');
  const indicators = nodesOf(tree, 'progress-indicator');
  assert.equal(indicators.length, 1, 'one progress fill is drawn');
  assert.equal(called(indicators[0], 'bg').at(-1)?.[0], 'ansi2', 'the fill is ansi2');
  const counts = [...walk(label)].map(([node]) => node).filter((node) => node.kids.length === 1 && ['2', '0'].includes(node.kids[0])
    && called(node, 'font_family').length > 0);
  assert.deepEqual(counts.map((node) => node.kids[0]), ['2', '0'], 'the waiting and handled counts are their own spans');
  for (const count of counts) assert.deepEqual(called(count, 'font_family').at(-1), ['Fira Code'], 'a count is set in the monospace face Herdr names');
  // new behaviour: the Decisions tab's count is a header count too, so it is set in the monospace face.
  const [decisionsTab] = tabsOf(tree);
  const tabCount = [...walk(decisionsTab)].map(([node]) => node).filter((node) => node.kids.length === 1 && node.kids[0] === '2');
  assert.equal(tabCount.length, 1, `the Decisions tab ends with its waiting count: ${flat(decisionsTab)}`);
  assert.deepEqual(called(tabCount[0], 'font_family').at(-1), ['Fira Code'], "the Decisions tab's count is set in the monospace face Herdr names");
});

// The Decisions view: the same mod in a tab made with the props `{ view: 'decisions' }`. It draws each waiting item as a
// whole card, without a row to open, in one group per project. The expected controls, commands, group order and counts
// are written by hand from the plan's Decisions view rules, `owner-queue.mjs` ROUTES (the only actions `act` writes:
// park, answer, keep, drop and pick) and each fixture's own order, never read off the panel.
const DECISIONS = { view: 'decisions' };
const QUEUE_COMMANDS = ['refresh', 'act', 'clear-digest', 'report'];
const ROUTE_ACTIONS = ['answer', 'drop', 'keep', 'park', 'pick'];
// The Herdr commands that make, show or close a space or tab, none of which a view control runs (card #858, criteria 1 and 5).
const SPACE_COMMANDS = ['space.new', 'space.select', 'tab.new', 'tab.select', 'tab.close'];
// The one window overlay Herdr's overlay contract (herdr.d.ts, OverlaySpec) gives a view: keyed, so a second view replaces
// the first in place, and 0.94 by 0.9 of the window.
const viewSpec = (view, repository, fields = {}) => ({ mod: 'fabraik-queue', props: { view, repository, ...fields }, kind: 'window', key: 'fabraik-queue-view', width: 0.94, height: 0.9 });
const inRepository = (folder, category, card, fields) => queueItem(category, card, {
  repository: `/repos/${folder}`, key: `/repos/${folder}#${card}`, title: `${folder}${card}`, ...fields,
});
// The progress label: the line of text, its counts' spans included, that reads "<n> waiting, <m> handled".
const progressText = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((kid) => typeof kid === 'string'))
  .map(flatText).filter((line) => /^\d+ waiting, \d+ handled$/.test(line)).join();

async function decisionsScene(cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, DECISIONS);
  host.setCache(cache);
  await host.panel.load();
  return host;
}

// The controls drawn for one item, which carry its key.
const itemButtons = (tree, key) => buttonsIn(tree).filter((button) => button.elementId?.endsWith(`-${key}`));

function buttonOf(tree, key, name) {
  const found = itemButtons(tree, key).filter((button) => controlName(button) === name);
  assert.equal(found.length, 1, `exactly one ${name} button is drawn for ${key}, found ${found.length}`);
  return found[0];
}

function boxOf(tree, label) {
  const found = nodesOf(tree, 'input').filter((input) => labelOf(input) === label);
  assert.equal(found.length, 1, `exactly one box labelled ${label} is drawn, found ${found.length}`);
  return found[0];
}

const itemNames = (tree, key) => itemButtons(tree, key).map(controlName).sort();
// Whether the view draws card `card` as a waiting item: it has a rail row, which a receipt has not.
const hasCard = (tree, card) => railRowOf(tree, keyOf(card)) !== undefined;
// The card of one item drawn whole, as the Decisions pane draws the selected one: the nearest element above its controls that holds the card.
function cardOf(tree, key) {
  const parents = new Map(walk(tree));
  let node = itemButtons(tree, key)[0];
  assert.ok(node, `a control of ${key} is drawn`);
  while (node !== undefined && called(node, 'overflow_hidden').length === 0) node = parents.get(node);
  assert.ok(node, `the card of ${key} is drawn`);
  return node;
}
// The Decisions rail row of the card `key`, and a press on it, which selects the card so the detail pane draws it whole.
const railRowOf = (tree, key) => buttonsIn(tree).find((button) => button.elementId === `fabraik-queue-row:${key}`);
async function selectCard(host, key) {
  const row = railRowOf(host.render(), key);
  assert.ok(row, `the rail row of ${key} is drawn`);
  await host.click(row);
}
// The Decisions detail pane, which draws the selected card whole.
const paneOf = (tree) => nodeWithId(tree, 'fabraik-queue-list');
// The card of `key` as the detail pane draws it once its rail row is pressed.
async function selectedCardOf(host, key) {
  await selectCard(host, key);
  return cardOf(host.render(), key);
}
const itemScene = (items, /** @type {Exec} */ execResult = OK) => decisionsScene(panelCache(items), execResult);
// The Decisions view of these items with the item of `key` selected, so its detail pane draws it whole.
async function selectedScene(items, key, /** @type {Exec} */ execResult = OK) {
  const host = await itemScene(items, execResult);
  await selectCard(host, key);
  return host;
}

// Scope: items that are not `menu` items. A waiting menu offers its job's own choices, an approving one such as Yes, deliver
// included, and its press runs `answer-menu`, which is no queue command of this test's list; the waiting-menu test below pins it.
test('no control approves, pushes, merges or marks ready: every press runs a panel command, and only typed words answer', async () => {
  const merge = ['Put aside', 'Send'];
  const kinds = [
    { why: 'a complete merge', item: queueItem('merge', 5), controls: merge },
    { why: 'a merge missing its proof', item: queueItem('merge', 5, { decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), controls: ['Put aside'] },
    { why: 'an answerable question', item: queueItem('question', 6, { answerable: true }), controls: ['Send'] },
    { why: 'a question waiting on another computer', item: queueItem('question', 7), controls: [] },
    { why: 'a suggested card with a scope', item: queueItem('suggested', 8, { scope: 'Build the thing.' }), controls: ['Accept card', 'Reject'] },
    { why: 'a suggested card without a scope', item: queueItem('suggested', 9), controls: ['Reject'] },
    { why: 'a weekly retro', item: retroItem(), controls: ['Close retro', 'Make proposal 1 a card'] },
    { why: 'a failure without a log', item: queueItem('failure', 13), controls: ['Dismiss'] },
    { why: 'a usage-limit stop', item: queueItem('usage-limit', 11), controls: [] },
  ];
  // The owner's words, typed into each box so a send has words to carry; they stay free of the names scanned below.
  const TYPED = 'Make the title shorter';
  const hosts = [];
  // A fresh scene of the item and a digest line, as the owner meets its controls: the Decisions card as drawn, each box
  // typed into.
  const reach = async (props, item) => {
    const host = await loadPanel(OK, props);
    hosts.push(host);
    await reload(host, [item, digestEntry]);
    for (const box of nodesOf(host.render(), 'input')) host.type(box, TYPED);
    return host;
  };
  for (const [view, props] of [['the Decisions view', DECISIONS]]) {
    const before = hosts.length;
    for (const { why, item, controls } of kinds) {
      const tree = (await reach(props, item)).render();
      assert.deepEqual(itemButtons(tree, item.key).map(controlName).sort(), controls, `${why}: ${view} draws the panel's controls`);
      // Every drawn button is pressed, each in a fresh scene, then the Undo the press left, if any.
      for (const { elementId } of buttonsIn(tree)) {
        const host = await reach(props, item);
        const button = buttonsIn(host.render()).find((found) => found.elementId === elementId);
        assert.ok(button, `${why}: ${view} draws ${elementId} again`);
        await host.click(button);
        const undo = buttonsIn(host.render()).find((found) => nameOf(found) === 'Undo');
        if (undo) await host.click(undo);
      }
      // Enter in every drawn box is a press too, each in a fresh scene.
      for (const index of nodesOf(tree, 'input').keys()) {
        const host = await reach(props, item);
        await host.task(() => host.emit(nodesOf(host.render(), 'input')[index], 'submit'));
      }
    }
    // The positive control: the presses reached every command and answer the view offers.
    const executed = hosts.slice(before).flatMap((host) => host.calls.map(([, args]) => args));
    assert.deepEqual([...new Set(executed.filter((args) => args[1] === 'act').map((args) => args[3]))].sort(), ROUTE_ACTIONS, `${view}: its presses reached each answer`);
    assert.ok(executed.some((args) => args[1] === 'clear-digest'), `${view}: its presses reached Clear`);
    assert.ok(executed.some((args) => args[3] === 'answer' && args[5] === TYPED), `${view}: an answer carried the typed words`);
  }

  for (const host of hosts) {
    for (const [program, args] of host.calls) {
      assert.equal(program, 'node', 'every command is node');
      assert.equal(args[0], `${HOME}/mods/fabraik-queue/queue.mjs`, 'every command runs queue.mjs');
      assert.ok(QUEUE_COMMANDS.includes(args[1]), `queue.mjs ${args[1]} is a panel command`);
      if (args[1] === 'act') assert.ok(ROUTE_ACTIONS.includes(args[3]), `act ${args[3]} is an action ROUTES answers`);
      // The reply of an answer is the owner's words, not a name of the panel's.
      const reply = args[1] === 'act' && args[3] === 'answer' ? 5 : -1;
      args.forEach((arg, index) => {
        if (index === reply) assert.equal(arg, TYPED, 'the reply is the typed words');
        else assert.doesNotMatch(arg, /merge|push|ready|approve/i, `no argument names a merge, push, ready or approval: ${arg}`);
      });
    }
    for (const [name] of host.runs) assert.ok(!SPACE_COMMANDS.includes(name), `a press runs no Herdr ${name}`);
  }
});

// Scope: merge items, and so items that are not `menu` items. A deliver `menu` item draws a Yes, deliver button for the version its job asked about, as
// the waiting-menu test below pins; a merge item itself still offers no Yes.
test('every waiting merge offers one answer box with a send control and no Yes button in the Decisions view', async () => {
  const reason = 'check; beyond-card';
  const merges = [
    // A cache an older collector wrote may still mark a merge Yes open; no button comes of it.
    { why: 'a merge an older collector marked Yes open', item: queueItem('merge', 8, { yes: 'open' }), who: CARRY_LINE },
    { why: 'a merge holding reasons', item: queueItem('merge', 5, { reason }), reason, who: CARRY_LINE },
    { why: 'a merge holding none', item: queueItem('merge', 6), who: CARRY_LINE },
    { why: 'a merge missing its proof', item: queueItem('merge', 7, { decisionCard: undefined, missing: { fact: 'screenshot unreadable', next: 'Reopen the job session.' } }), nothing: UNREAD_VERSION_LINE },
  ];
  const noYesButton = (tree) => buttonsIn(tree).every((button) => nameOf(button) !== 'Yes' && !labelOf(button)?.startsWith('Yes to card'));

  for (const { why, item, reason: held, who, nothing } of merges) {
    const decisions = await decisionsScene(panelCache([item]));
    for (const [view, host, tree, names] of [
      ['the Decisions view', decisions, decisions.render(), (found) => itemButtons(found, item.key).map((button) => labelOf(button) ?? nameOf(button)).sort()],
    ]) {
      assert.ok(noYesButton(tree), `${why}, ${view}: no Yes button`);
      assert.ok(!strings(tree).some((line) => line.startsWith('Yes approves') || line.startsWith('Your yes and any change')), `${why}, ${view}: no line promises a press approves`);
      if (held !== undefined) {
        const text = textOf(tree);
        assert.ok(strings(tree).includes(held) && text.indexOf(held) < text.indexOf('Ship it.'), `${why}, ${view}: the reasons open the detail, above the decision card`);
      }
      if (nothing !== undefined) {
        assert.deepEqual(names(tree), ['Put aside'], `${why}, ${view}: only Put aside`);
        assert.deepEqual(nodesOf(tree, 'input'), [], `${why}, ${view}: no box`);
        assert.ok(strings(tree).includes(nothing), `${why}, ${view}: it says to answer in the coordinator chat`);
        continue;
      }
      assert.deepEqual(names(tree), ['Put aside', sendName(item.card)], `${why}, ${view}: one send control beside Put aside`);
      assert.deepEqual(nodesOf(tree, 'input').map((box) => box.state.placeholder), [MERGE_PLACEHOLDER], `${why}, ${view}: one answer box`);
      assert.ok(strings(tree).includes(who), `${why}, ${view}: the line says the coordinator chat carries the answer`);
      assert.deepEqual([nameOf(named(tree, sendName(item.card))), iconPaths(named(tree, sendName(item.card)))], ['Send', []], `${why}, ${view}: the send control is the word Send`);
      assert.ok(isDisabled(named(tree, sendName(item.card))), `${why}, ${view}: the send control is off while the box is empty`);
      host.type(nodesOf(tree, 'input')[0], 'yes');
      await host.task(() => host.emit(nodesOf(host.render(), 'input')[0], 'submit'));
      assert.deepEqual(ran(host), [queueCall('act', item.key, 'answer', item.version, 'yes')], `${why}, ${view}: Enter sends the answer`);
      const receipt = strings(host.render());
      assert.ok(receipt.includes(RELAYED) && !receipt.includes(who), `${why}, ${view}: the receipt says the answer went to the coordinator chat`);
    }
  }
});

// A waiting menu is a `menu` item queue.mjs lists for a job at one of Claude's menus. Each choice is a button, the approving one
// solid, beside the usual answer box; a menu of several questions or a multi-select draws toggles and a box for each question
// and one Send answers. Every send is one `queue.mjs answer-menu` call carrying one answer keyed by question text, and nothing
// types into a terminal. The expected labels, lines and records are written by hand from the plan's Visual direction and the
// answer record shape, never read off the panel.
// The version a deliver menu's job asked about, the head and identity a complete merge of its card carries as its proof.
const DELIVER_VERSION = { head: '1'.repeat(40), identity: '2'.repeat(40) };
test('a waiting menu shows each choice as a button beside its answer box, and a multi-question ask sends one question-keyed answer', async () => {
  const askId = (n) => n.toString(16).padStart(32, '0');
  const deliverQuestion = {
    question: 'Deliver card 5 now?', header: 'Deliver', multiSelect: false,
    options: [{ label: 'Yes, deliver', description: 'Merge it' }, { label: 'No, put aside', description: 'Hold it' }],
  };
  const colour = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
  const letters = { question: 'Which letters go in?', header: 'Letters', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] };
  // Shaped as queue.mjs lists a hook's ask: the card is the string the job's mark holds, beside its repository.
  const menu = (n, card, terminalName, questions) => ({
    category: 'menu', key: `menu:${terminalName}/${askId(n)}`, terminal: terminalName, askId: askId(n), card: String(card), repository: '/repos/a',
    kind: 'question', toolName: 'AskUserQuestion', askedAt: 1_795_000_000_000, questions, answerable: true,
  });
  // The job asked about the version its merge shows, which is what draws Yes, deliver and the answer box.
  const deliver = { ...menu(1, 5, 't1', [deliverQuestion]), version: DELIVER_VERSION };
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const several = menu(2, 6, 't2', [colour, letters]);
  const answerCalls = (host) => ran(host).filter(({ args }) => args[1] === 'answer-menu');
  const record = (id, answers) => ({ format: 1, askId: id, by: 'panel', answers });
  const solid = (button) => called(button, 'bg').some(([role]) => role === 'solid');

  // A deliver item: its chip, the decision card of its merge, each choice a button with the approving one solid, one answer box.
  const host = await itemScene([merge, deliver]);
  await selectCard(host, deliver.key);
  const tree = host.render();
  const choices = itemButtons(tree, deliver.key);
  assert.deepEqual(choices.map(controlName).sort(), ['No, put aside', 'Send', 'Yes, deliver']);
  assert.deepEqual(choices.map(labelOf).filter((label) => label?.endsWith('for card 5')).sort(), ['No, put aside for card 5', sendName(5), 'Yes, deliver for card 5']);
  assert.ok(solid(named(tree, 'Yes, deliver for card 5')), 'the approving choice is the one solid button');
  assert.ok(!solid(named(tree, 'No, put aside for card 5')), 'the other choice is outlined');
  assert.deepEqual(nodesOf(tree, 'input').map((box) => box.state.placeholder), ['Or type your own answer'], 'one answer box beside the buttons');
  assert.ok(textOf(tree).includes('Ship it.'), 'the item shows the merge its card holds, decision card included');

  // Put aside on a deliver item sends the declining choice, which is what deletes the job's note; it never just hides the item.
  await host.click(named(tree, 'No, put aside for card 5'));
  assert.deepEqual(answerCalls(host), [queueCall('answer-menu', 't1', askId(1), '--answer', JSON.stringify(record(askId(1), { [deliverQuestion.question]: { choices: ['No, put aside'] } })))]);
  assert.ok(strings(host.render()).includes('Sent; waiting for the job to take it'), 'a sent answer says it waits for the job');

  // Typed words are the answer, as a text beside no choice.
  const typed = await itemScene([merge, deliver]);
  await selectCard(typed, deliver.key);
  typed.type(nodesOf(typed.render(), 'input')[0], 'not yet');
  await typed.click(named(typed.render(), sendName(5)));
  assert.deepEqual(answerCalls(typed).map(({ args }) => JSON.parse(args[5])), [record(askId(1), { [deliverQuestion.question]: { text: 'not yet' } })]);

  // Two questions, the second multi-select: toggles and a box for each, one Send answers, off until every question is answered.
  const group = await itemScene([several]);
  let shown = group.render();
  assert.deepEqual(nodesOf(shown, 'toggle').map(labelOf), ['Red', 'Blue', 'A', 'B', 'C'].map((label) => `${label} for card 6`));
  assert.deepEqual(nodesOf(shown, 'input').map(labelOf), ['Other answer to Colour', 'Other answer to Letters']);
  assert.deepEqual(nodesOf(shown, 'input').map((box) => box.state.placeholder), ['Or type your own answer', 'Or type your own answer']);
  assert.ok(isDisabled(named(shown, 'Send answers')), 'Send answers is off while no question is answered');
  const toggle = (label) => nodesOf(group.render(), 'toggle').find((found) => labelOf(found) === `${label} for card 6`);
  const press = (label, on) => group.task((cx) => called(toggle(label), 'on_change').at(-1)[0](on, cx));
  await press('Blue', true);
  await press('A', true);
  await press('C', true);
  shown = group.render();
  assert.ok(called(toggle('Blue'), 'pressed').at(-1)[0] && !called(toggle('Red'), 'pressed').at(-1)[0], 'a picked choice reads as pressed');
  assert.ok(!isDisabled(named(shown, 'Send answers')), 'Send answers is on once every question has a choice');
  group.type(nodesOf(shown, 'input')[1], 'also D');
  await group.click(named(group.render(), 'Send answers'));
  const sent = answerCalls(group);
  assert.equal(sent.length, 1, 'one send for both questions');
  assert.deepEqual(sent[0].args.slice(0, 5), [`${HOME}/mods/fabraik-queue/queue.mjs`, 'answer-menu', 't2', askId(2), '--answer']);
  assert.deepEqual(JSON.parse(sent[0].args[5]), record(askId(2), { [colour.question]: { choices: ['Blue'] }, [letters.question]: { choices: ['A', 'C'], text: 'also D' } }),
    'one answer covers every question, each keyed by its text');
  assert.ok(ran(group).every(({ program, args }) => program === 'node' && args[0] === `${HOME}/mods/fabraik-queue/queue.mjs`), 'only queue.mjs runs');
});

// Waiting menus as queue.mjs lists a hook's ask: the card is the string the job's mark holds, beside the repository of the
// job's main checkout (or why it could not be read) and, for a permission prompt, whether the panel shows its call whole.
// The expected lines and controls are the approved plan's shared ask contract and its queue and panel repairs.
const menuAskId = (n) => n.toString(16).padStart(32, '0');
const DELIVER_QUESTION = {
  question: 'Deliver card 5 now?', header: 'Deliver', multiSelect: false,
  options: [{ label: 'Yes, deliver', description: 'Merge it' }, { label: 'No, put aside', description: 'Hold it' }],
};
const waitingMenu = (n, fields) => ({
  category: 'menu', key: `menu:t${n}/${menuAskId(n)}`, terminal: `t${n}`, askId: menuAskId(n), card: '5', repository: '/repos/a',
  kind: 'question', toolName: 'AskUserQuestion', askedAt: 1_795_000_000_000, questions: [DELIVER_QUESTION], answerable: true, ...fields,
});
test('a Decisions card shows when its agent asked it, as a clock time, with the date when that was not today', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const today = waitingMenu(1, { askedAt: new Date(2026, 10, 19, 14, 2).getTime() });
  const earlier = waitingMenu(2, { askedAt: new Date(2026, 10, 18, 14, 2).getTime() });
  const tree = (await decisionsScene(panelCache([today, earlier]))).render();
  const drawn = strings(tree);
  // The wait time is on each card's rail row, its clock time a monospace span.
  const todays = flatText(railRowOf(tree, today.key));
  const earliers = flatText(railRowOf(tree, earlier.key));
  assert.ok(drawn.includes('card 5'), `a waiting menu draws its card: ${drawn.join(' | ')}`);
  assert.ok(todays.includes('waiting since 14:02'), `a menu asked today shows its clock time: ${todays}`);
  assert.ok(!todays.includes('waiting since 18 Nov, 14:02'), `a menu asked today shows no date: ${todays}`);
  assert.ok(earliers.includes('waiting since 18 Nov, 14:02'), `a menu asked on another day shows its date and time: ${earliers}`);
  assert.ok(!earliers.includes('waiting since 14:02'), `a menu asked on another day shows its date: ${earliers}`);
});

test('a Decisions card that no agent ask times says its wait time is not recorded', async () => {
  const items = [queueItem('merge', 5), queueItem('question', 6), queueItem('usage-limit', 11), queueItem('suggested', 8), queueItem('failure', 10)];
  // Each card in turn, as the detail pane draws it once selected.
  const host = await decisionsScene(panelCache(items));
  const drawn = [];
  for (const item of items) {
    await selectCard(host, item.key);
    drawn.push(...strings(paneOf(host.render())));
  }
  assert.equal(drawn.filter((line) => line === ', wait time not recorded').length, 5, `each of the five cards says so: ${drawn.join(' | ')}`);
  assert.ok(!drawn.some((line) => line.startsWith(', waiting since')), 'no card claims a time it does not have');
});

test('a waiting menu whose ask time is not a past time says its wait time is unreadable and still draws its card', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  const asked = ['abc', null, undefined, Date.now() + 60000, -1e20];
  const menus = asked.map((askedAt, i) => waitingMenu(i + 1, { askedAt }));
  // Each menu in turn, as the detail pane draws it once selected.
  const host = await decisionsScene(panelCache(menus));
  const drawn = [];
  for (const menu of menus) {
    await selectCard(host, menu.key);
    drawn.push(...strings(paneOf(host.render())));
  }
  assert.equal(drawn.filter((line) => line === ', wait time unreadable').length, 5, `each menu says its wait time is unreadable: ${drawn.join(' | ')}`);
  assert.equal(drawn.filter((line) => line === 'Deliver').length, 5, `each menu still draws its title: ${drawn.join(' | ')}`);
  assert.ok(!drawn.some((line) => line.includes('cannot be read')), 'nothing is drawn as a problem line');
});

// The decision cards a tree draws as Markdown.
const decisionCards = (tree) => nodesOf(tree, 'markdown').map(textOf);

test("a deliver menu shows the decision card of the merge of its own repository and numeric card, or says why it shows none", async () => {
  const mergeA = queueItem('merge', 5, { decisionCard: 'Ship card 5 of a.' });
  const mergeB = inRepository('b', 'merge', 5, { decisionCard: 'Ship card 5 of b.' });
  const menuB = waitingMenu(1, { repository: '/repos/b' });

  // The merge of the menu's own repository and numeric card, never one of another repository with the same number.
  const host = await itemScene([mergeA, mergeB, menuB]);
  await selectCard(host, menuB.key);
  assert.deepEqual(decisionCards(cardOf(host.render(), menuB.key)), ['Ship card 5 of b.'], 'the deliver menu shows its own merge');
  const elsewhere = await itemScene([mergeA, menuB]);
  await selectCard(elsewhere, menuB.key);
  const alone = cardOf(elsewhere.render(), menuB.key);
  assert.deepEqual(decisionCards(alone), [], 'a merge of another repository with the same card is never shown');

  // An ask whose repository was not read shows no decision card and says why.
  const UNREAD = 'fatal: not a repository';
  const unreadMenu = waitingMenu(2, { repository: undefined, repositoryUnread: UNREAD });
  const unplaced = await itemScene([mergeA, unreadMenu]);
  await selectCard(unplaced, unreadMenu.key);
  const blind = cardOf(unplaced.render(), unreadMenu.key);
  assert.deepEqual(decisionCards(blind), [], 'an ask without its repository shows no decision card');
  assert.ok(textOf(blind).includes(UNREAD), `it says why no decision card is shown: ${strings(blind).join(' | ')}`);
});

test('a merge whose repository and card have a waiting menu draws no answer box and no Put aside, so the menu is the one place to answer', async () => {
  const mergeA = queueItem('merge', 5);
  const mergeB = inRepository('b', 'merge', 5);
  const menuB = waitingMenu(1, { repository: '/repos/b' });
  const decisions = (await decisionsScene(panelCache([mergeA, mergeB, menuB]))).render();
  assert.deepEqual(itemButtons(decisions, mergeB.key), [], 'the Decisions view draws no control for the merge of the waiting menu');
  assert.deepEqual(itemButtons(decisions, mergeA.key).map(controlName).sort(), ['Put aside', 'Send'], 'the other merge keeps its controls there');
});

test('the Decisions view counts and lists waiting menus', async () => {
  const menu = waitingMenu(3, { card: '9' });
  const decisions = (await decisionsScene(panelCache([menu, queueItem('failure', 10)]))).render();
  const lines = strings(decisions);
  assert.equal(progressText(decisions), '2 waiting, 0 handled', `the Decisions header counts the menu: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => line.startsWith('Nothing') && line.includes('waiting on you')), 'the Decisions view does not say nothing waits');
  assert.equal(flatText(dockRowOf(decisions, 'a').kids.at(-1)), '2 need you', `the project's tile counts the menu: ${lines.join(' | ')}`);
  assert.ok(itemButtons(decisions, menu.key).some((button) => labelOf(button) === 'No, put aside for card 9'), 'the Decisions view lists the menu, answerable');
});

// Waiting menus by card, each with how many of its questions are multi-select and the items drawn beside it: the deliver
// menu beside the merge at the version it asked about, so it draws its answer box.
const SINGLE_QUESTION = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
const MULTI_QUESTION = { question: 'Which letters go in?', header: 'Letters', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] };
const FORM_MENUS = [
  { item: waitingMenu(4, { card: '6', questions: [SINGLE_QUESTION, MULTI_QUESTION] }), card: 6, multiple: 1 },
  { item: waitingMenu(5, { card: '7', questions: [SINGLE_QUESTION] }), card: 7, multiple: 0 },
  { item: waitingMenu(6, { card: '8', questions: [MULTI_QUESTION] }), card: 8, multiple: 1 },
  { item: waitingMenu(1, { version: DELIVER_VERSION }), card: 5, multiple: 0, beside: [queueItem('merge', 5, { ...DELIVER_VERSION })] },
];

test('a multi-select question says in words that more than one choice may be picked', async () => {
  for (const { item, card, multiple, beside = [] } of FORM_MENUS) {
    const lines = strings(cardOf((await selectedScene([...beside, item], item.key)).render(), item.key));
    assert.equal(lines.filter((line) => /more than one/i.test(line)).length, multiple, `card ${card}: one line for each multi-select question: ${lines.join(' | ')}`);
  }
});

test('every answer box of a waiting menu shows its name as a visible label', async () => {
  for (const { item, card, beside = [] } of FORM_MENUS) {
    const tree = cardOf((await selectedScene([...beside, item], item.key)).render(), item.key);
    const lines = strings(tree);
    const boxes = nodesOf(tree, 'input');
    assert.ok(boxes.length > 0, `card ${card} draws an answer box`);
    for (const box of boxes) assert.ok(lines.includes(labelOf(box)), `card ${card}: the box named ${labelOf(box)} shows that name: ${lines.join(' | ')}`);
  }
});

test('a permission menu offers Allow once only where the panel shows its call whole, and says so where it does not', async () => {
  const permission = (n, fields) => waitingMenu(n, { card: '7', kind: 'permission', questions: undefined, ...fields });
  const shown = permission(7, { toolName: 'Bash', input: 'npm test', whole: true });
  const notWhole = [
    { why: 'a Write call', item: permission(8, { toolName: 'Write', input: '/jobs/job-857/notes.txt', whole: false }) },
    { why: 'a command that looks like it holds a credential', item: permission(9, { input: 'Not shown here: it looks like it holds a credential', toolName: 'Bash', whole: false }) },
    { why: 'an ask that records no whole flag', item: permission(10, { toolName: 'Bash', input: 'npm test', whole: undefined }) },
  ];
  const choices = (tree, item) => itemButtons(tree, item.key).map(controlName).filter((name) => name !== 'Send').sort();
  const wholeLines = (tree) => strings(tree).filter((line) => /\bwhole\b/i.test(line));

  const open = cardOf((await selectedScene([shown], shown.key)).render(), shown.key);
  assert.deepEqual(choices(open, shown), ['Allow once', 'Deny'], 'a call shown whole offers Allow once');
  assert.deepEqual(wholeLines(open), [], 'a call shown whole needs no line about it');
  for (const { why, item } of notWhole) {
    const tree = cardOf((await selectedScene([item], item.key)).render(), item.key);
    assert.deepEqual(choices(tree, item), ['Deny'], `${why}: Deny and no Allow once`);
    assert.equal(wholeLines(tree).length, 1, `${why}: one line says the call is not shown whole: ${strings(tree).join(' | ')}`);
  }
});

const SHIP_QUESTION = { question: 'Ship it?', header: 'Ship it', multiSelect: false, options: [{ label: 'No, put aside' }, { label: 'Fix the title first' }, { label: 'Yes, deliver' }] };
const COLOUR_QUESTION = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
// A deliver menu's Yes merges the version the owner sees, so it is drawn only where the version the job asked about, its
// head and identity, is the version of the merge whose decision card the menu shows. Anywhere else a menu with one
// question offers its other choices and says why, and a menu with several questions has no answer control. The expected
// controls and lines are the approved plan's version repair.
test('a deliver menu offers Yes, deliver only where the version its job asked about is the version of the decision card it shows', async () => {
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const choices = (tree, item) => itemButtons(tree, item.key).map(controlName).sort();
  const versionLines = (tree) => strings(tree).filter((line) => /\bversion\b/i.test(line));

  const matching = waitingMenu(1, { version: DELIVER_VERSION });
  const open = cardOf((await selectedScene([merge, matching], matching.key)).render(), matching.key);
  assert.deepEqual(choices(open, matching), ['No, put aside', 'Send', 'Yes, deliver'], 'the version asked about is shown: Yes, deliver beside the answer box');
  assert.equal(nodesOf(open, 'input').length, 1, 'one answer box');
  assert.deepEqual(versionLines(open), [], 'a matching version needs no line about it');

  const VERSION_UNREAD = 'fatal: ambiguous argument HEAD';
  const notAskedAbout = (line) => /not the version the job asked about/i.test(line);
  const refused = [
    { why: 'another head, in the Ship it layout', item: waitingMenu(2, { questions: [SHIP_QUESTION], version: { ...DELIVER_VERSION, head: '3'.repeat(40) } }), says: notAskedAbout,
      offers: ['Fix the title first', 'No, put aside'] },
    { why: 'another identity', item: waitingMenu(3, { version: { ...DELIVER_VERSION, identity: '4'.repeat(40) } }), says: notAskedAbout },
    { why: 'a version the job could not read', item: waitingMenu(4, { versionUnread: VERSION_UNREAD }),
      says: (line) => /\bversion\b/i.test(line) && line.includes(VERSION_UNREAD) },
    { why: 'an ask that records no version, beside a merge that carries none', item: waitingMenu(5), beside: [queueItem('merge', 5)] },
    { why: 'no merge of its repository and card', item: waitingMenu(6, { version: DELIVER_VERSION, repository: '/repos/b' }) },
  ];
  for (const { why, item, says, offers = ['No, put aside'], beside = [merge] } of refused) {
    const tree = cardOf((await selectedScene([...beside, item], item.key)).render(), item.key);
    assert.deepEqual(choices(tree, item), offers, `${why}: ${offers.join(', ')} only`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${why}: no answer box`);
    if (says) assert.equal(strings(tree).filter(says).length, 1, `${why}: one line says why: ${strings(tree).join(' | ')}`);
  }

  const ship = waitingMenu(7, { questions: [SHIP_QUESTION], version: DELIVER_VERSION });
  const shipOpen = cardOf((await selectedScene([merge, ship], ship.key)).render(), ship.key);
  assert.deepEqual(choices(shipOpen, ship), ['Fix the title first', 'No, put aside', 'Send', 'Yes, deliver'], 'the Ship it layout at the version asked about: Yes, deliver beside the answer box');
  assert.equal(nodesOf(shipOpen, 'input').length, 1, 'the Ship it layout draws one answer box');

  const two = waitingMenu(8, { questions: [COLOUR_QUESTION, SHIP_QUESTION], version: { ...DELIVER_VERSION, head: '3'.repeat(40) } });
  const twoTree = (await selectedScene([merge, two], two.key)).render();
  assert.deepEqual(itemButtons(twoTree, two.key).map(controlName), [], 'two questions at another head: no answer control');
  assert.deepEqual(nodesOf(twoTree, 'input'), [], 'two questions at another head: no answer box');
  assert.equal(strings(twoTree).filter(notAskedAbout).length, 1, `two questions at another head: one line says why: ${strings(twoTree).join(' | ')}`);
});

// The hook records a deliver ask's version only for a menu with one single-select question offering Yes, deliver; any other
// menu offering it carries the hook's cause as versionUnread, so the panel offers no yes there and says it could not read
// the version, whatever the layout.
test('a deliver menu the hook could not record offers no yes and says why', async () => {
  const CAUSE = 'the menu must hold exactly one single-choice question offering "Yes, deliver"';
  const merge = queueItem('merge', 5, { ...DELIVER_VERSION });
  const unreadLines = (tree) => strings(tree).filter((line) => line === `The job could not read the version it asked about: ${CAUSE}`);
  const offersNothing = (tree, item, why) => {
    assert.deepEqual(itemButtons(tree, item.key).map(controlName), [], `${why}: no button, so no Yes, deliver and no send`);
    assert.deepEqual(nodesOf(tree, 'toggle').map(labelOf), [], `${why}: no toggle`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${why}: no answer box`);
    assert.equal(unreadLines(tree).length, 1, `${why}: one line says why: ${strings(tree).join(' | ')}`);
  };
  const MULTI_DELIVER = { ...DELIVER_QUESTION, multiSelect: true };

  const two = waitingMenu(1, { questions: [DELIVER_QUESTION, { ...DELIVER_QUESTION, question: 'Really ship it?' }], versionUnread: CAUSE });
  offersNothing((await selectedScene([merge, two], two.key)).render(), two, 'two questions offering Yes, deliver');

  const multi = waitingMenu(2, { questions: [MULTI_DELIVER], versionUnread: CAUSE });
  offersNothing((await selectedScene([merge, multi], multi.key)).render(), multi, 'a multi-select question offering Yes, deliver');
});

// The inbox: the panel view, drawn live from Herdr's agent list (herdr.d.ts `agents()`), whose waiting menus come from
// `queue.mjs menus` at start-up, at each batch of a `watchFolder` of the ask folder and at each change in the blocked
// sessions, never on a timer and never from the tracker. The expected cards, lines, commands and Herdr commands are written
// by hand from card #858's criteria 2, 3 and 4, the plan's S3b and Visual direction and herdr.d.ts's live-read and
// watchFolder contract; the deliver safeguard is the Decisions view's, as the test above pins it.
const ASKS_FOLDER = `${HOME}/data/fabraik-asks`;
const QUEUE_FOLDER = `${HOME}/fabraik-queue`;
const CLAUDE_CODE = { key: 'claude', name: 'Claude Code', icon: null, tint: false, tile: null, color: null, shell: false, agent: true };
// Herdr's record of the session at `address`: in space `space-<n>` named `project<n>`, tab `tab-<n>` named `job <n>`.
const herdrAgent = (address, status, n) => ({
  address, pane: `pane-${n}`, space: `space-${n}`, space_name: `project${n}`, tab: `tab-${n}`, tab_index: 1, tab_name: `job ${n}`,
  status, app: 'claude-code', program: CLAUDE_CODE, title: `job ${n}`, seq: n, pinned: false, focused: false,
});
const READ_IN_DECISIONS = "Read it in Decisions";
// A queue whose `menus` prints `printed()`, a document or raw text, as it stands at each run; every other command succeeds.
const menusPrint = (/** @type {() => unknown} */ printed) => (/** @type {string} */ _program, /** @type {string[]} */ args) => {
  if (args[1] !== 'menus') return OK;
  const now = printed();
  return { code: 0, stdout: typeof now === 'string' ? now : `${JSON.stringify(now)}\n`, stderr: '' };
};
const commandsRun = (host) => ran(host).map(({ args }) => args[1]);

/** @param {{ agents: object[], printed?: () => unknown, cache?: object | null, execResult?: Exec }} options */
async function inboxScene({ agents, printed = () => ({ items: [], problems: [] }), cache = panelCache([]), execResult = menusPrint(printed) }) {
  const host = await loadPanel(execResult, {}, { lifecycle: true });
  host.agentList = agents;
  host.setCache(cache);
  await host.started();
  return host;
}

test('a blocked session is a Needs you card on the next render, with its waiting menu, and leaves it once it works', async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
  let tree = host.render();
  // The plan's Visual direction: the header's hero is the count, and the tool name is an anchor apart from the command.
  assert.ok(strings(tree).includes('1 need you'), `the header counts who needs you: ${strings(tree).join(' | ')}`);
  const card = cardOf(tree, ask.key);
  assert.ok(['Claude Code', 'project1, job 1'].every((line) => strings(card).includes(line)), `the card names its program, project and tab: ${strings(card).join(' | ')}`);
  assert.ok(['Bash', 'npm test'].every((line) => strings(card).includes(line)), 'the permission ask shows its tool and command');
  assert.equal(strings(card).filter((line) => /\bwhole\b/i.test(line)).length, 1, 'and one line says the call is not shown whole');
  assert.deepEqual(itemButtons(card, ask.key).map(controlName).sort(), ['Deny', sendName(7)], 'its answers are the menu\'s');
  const runningRow = new Map(walk(tree)).get(nodeWithId(tree, 'fabraik-queue-go-t2'));
  assert.ok(strings(tree).includes('Running') && ['project2, job 2', 'Claude Code'].every((line) => strings(runningRow).includes(line)),
    `the working session is a Running line: ${strings(tree).join(' | ')}`);
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2'], "Herdr's next and previous agent follow the drawn order");

  host.agentList = [herdrAgent('t1', 'working', 1), herdrAgent('t2', 'working', 2)];
  tree = host.render();
  assert.deepEqual(itemButtons(tree, ask.key), [], 'no card once the session works');
  assert.ok(strings(tree).includes('Nobody needs you. 2 running.'), `the empty state counts the running sessions: ${strings(tree).join(' | ')}`);
  assert.deepEqual(host.timers, [], 'the inbox starts no timer');
  assert.ok(commandsRun(host).every((command) => command === 'menus'), `the inbox runs only menus: ${commandsRun(host).join(' ')}`);
});

test('an answer from the inbox runs answer-menu and then reads the waiting menus again, never a refresh', async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  assert.deepEqual(commandsRun(host), ['menus', 'answer-menu', 'menus'], 'the answer is sent, then the menus are read again');
  assert.deepEqual(ran(host)[1].args.slice(1, 4), ['answer-menu', 't1', ask.askId], 'the answer names its terminal and ask');
  assert.deepEqual(itemButtons(host.render(), ask.key), [], 'the sent ask offers no answer again');
});

// new behaviour: an answered ask is Handled, not Needs you (owner decision 1: it leaves the count and Herdr's order). The Handled
// count is asserted inside the Handled heading's own row, a tightened existing assertion that passed before.
test("an answered inbox ask leaves Needs you for Handled, and Herdr's order leaves it", async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
  assert.ok(strings(host.render()).includes('1 need you'), 'before the answer, the ask needs the owner');
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  const tree = host.render();
  const drawn = strings(tree);
  assert.ok(!drawn.includes('1 need you'), `the answered ask is no longer counted: ${drawn.join(' | ')}`);
  assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, 'no Needs you card for the answered session');
  const heading = new Map(walk(tree)).get(pathTo(tree, 'Handled').at(-1));
  assert.deepEqual(strings(heading), ['Handled', '1'], `the Handled heading holds its count of the answered ask: ${drawn.join(' | ')}`);
  assert.ok(drawn.includes('Sent; waiting for the job to take it'), 'its receipt is drawn');
  assert.ok(drawn.includes('No Undo: the job may already have acted, so correct it in its tab'), 'with the reason it has no Undo');
  assert.deepEqual(host.agentOrders.at(-1), ['t2'], "Herdr's next and previous agent leave the answered session out");
});

// new behaviour / regression: one unreadable ask is one problem line on its own card or Handled row, never a throw out of render(),
// as at the job base, where every read of an ask ran inside the card's own guard. A menu item with kind 'question' whose question has no
// options passes the panel's own item check, so it reaches the card.
const MALFORMED_QUESTION = { card: '7', questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false }] };
const problemLinesOf = (tree) => strings(tree).filter((line) => line.startsWith('card 7 cannot be read: '));

test('a malformed question in Needs you is one problem line and a valid sibling card still draws', async () => {
  const bad = waitingMenu(1, MALFORMED_QUESTION);
  const good = waitingMenu(2, { card: '8', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2)], printed: () => ({ items: [bad, good], problems: [] }) });
  let tree;
  assert.doesNotThrow(() => { tree = host.render(); }, 'one malformed ask does not stop the Inbox rendering');
  assert.equal(problemLinesOf(tree).length, 1, `the bad card draws one problem line: ${strings(tree).join(' | ')}`);
  assert.ok(buttonOf(tree, good.key, 'Allow once'), "the valid sibling's Allow control is drawn");
});

test('a malformed answered question in Handled is one problem line and the Running rows still draw', async () => {
  // An answered ask is not a draft, so its missing `questions` reaches the Handled row's title read, as at the base.
  const bad = waitingMenu(1, { card: '7', questions: undefined, delivery: 'sent', answerable: false });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [bad], problems: [] }) });
  let tree;
  assert.doesNotThrow(() => { tree = host.render(); }, 'one malformed answered ask does not stop the Inbox rendering');
  assert.equal(problemLinesOf(tree).length, 1, `the answered ask draws one problem line: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('Running') && nodeWithId(tree, 'fabraik-queue-go-t2'), 'the Running rows still draw');
});

// The nodes below `node` that are neither text nor an element: Herdr's child API takes text or an element, never a bare object.
const undrawableKids = (node) => node.kids.flatMap((kid) => (typeof kid === 'string' ? [] : typeof kid.kind === 'string' ? undrawableKids(kid) : [kid]));

test('a cached merge whose title is not text draws no title and keeps the deliver controls', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const cache = panelCache([queueItem('merge', 5, { ...DELIVER_VERSION, title: {} })]);
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache });
  const tree = host.render();
  assert.deepEqual(undrawableKids(tree), [], 'no object is drawn as a title or anything else');
  assert.ok(itemButtons(cardOf(tree, deliver.key), deliver.key).length > 0, 'the card keeps its controls');
});

test('an option description that is not text is not drawn and the tile and answer box stay', async () => {
  const question = { ...COLOUR_QUESTION, options: [{ label: 'Red', description: {} }, { label: 'Blue' }] };
  const ask = waitingMenu(1, { card: '7', questions: [question] });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  const tree = host.render();
  assert.deepEqual(undrawableKids(tree), [], 'no description object is drawn');
  assert.ok(strings(tree).includes('Red') && strings(tree).includes('Blue'), 'both tiles keep their labels');
  assert.equal(nodesOf(tree, 'input').length, 1, 'the answer box stays');
});

// new behaviour: an ask the queue already holds as queued or sent, never answered in this panel, is Handled (owner decision 1).
test('an ask the queue already holds as queued or sent is Handled, not Needs you', async () => {
  for (const [delivery, receipt] of [['queued', 'Sent; waiting for the job to take it'], ['sent', 'Sent; waiting for the job to take it']]) {
    const ask = waitingMenu(1, { card: '7', delivery, answerable: false });
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
    const tree = host.render();
    const drawn = strings(tree);
    assert.ok(!drawn.includes('1 need you'), `${delivery}: the ask is not counted: ${drawn.join(' | ')}`);
    assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, `${delivery}: no Needs you card`);
    assert.ok(drawn.includes('Handled') && drawn.includes(receipt), `${delivery}: Handled holds its receipt: ${drawn.join(' | ')}`);
    assert.deepEqual(host.agentOrders.at(-1), ['t2'], `${delivery}: Herdr's order leaves the session out`);
  }
});

// new behaviour: a dismissed undelivered handoff is Handled with Undo, and Undo returns it to Needs you.
test('a dismissed undelivered handoff is a Handled row with Undo, and Undo returns it to Needs you', async () => {
  const ask = waitingMenu(1, { card: '7', delivery: 'undelivered', answerable: false, cause: 'the job did not read it', words: 'yes please' });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)], printed: () => ({ items: [ask], problems: [] }) });
  let tree = host.render();
  assert.ok(strings(tree).includes('1 need you'), 'the undelivered handoff needs the owner');
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2']);
  await host.click(buttonOf(tree, ask.key, 'Dismiss'));
  tree = host.render();
  assert.ok(!strings(tree).includes('1 need you'), `the dismissed handoff is no longer counted: ${strings(tree).join(' | ')}`);
  assert.equal(nodeWithId(tree, 'fabraik-queue-go-t1'), undefined, 'no Needs you card for the dismissed handoff');
  assert.ok(strings(tree).includes('Handled') && strings(tree).includes('Dismissed'), `a Handled row holds its receipt: ${strings(tree).join(' | ')}`);
  assert.deepEqual(itemNames(tree, ask.key), ['Undo'], 'the Handled row offers Undo');
  assert.deepEqual(host.agentOrders.at(-1), ['t2'], "Herdr's order omits the dismissed handoff");
  await host.click(buttonOf(tree, ask.key, 'Undo'));
  tree = host.render();
  assert.ok(strings(tree).includes('1 need you'), 'Undo returns it to Needs you');
  assert.ok(buttonOf(tree, ask.key, 'Dismiss'), 'with its Dismiss control');
  assert.deepEqual(host.agentOrders.at(-1), ['t1', 't2'], "and to Herdr's order");
});

// The Needs you card of the session at `address`: the nearest element above its Open control that holds the card.
function needsCardAt(tree, address) {
  const parents = new Map(walk(tree));
  let node = nodeWithId(tree, `fabraik-queue-go-${address}`);
  assert.ok(node, `the Open control of ${address} is drawn`);
  while (node !== undefined && called(node, 'overflow_hidden').length === 0) node = parents.get(node);
  assert.ok(node, `the card of ${address} is drawn`);
  return node;
}

// new behaviour: each kind's bar and pill take the locked role and label of the plan's Kinds table (card 111's mapping:
// Awaiting your yes green `ansi2` (Herdr's `done` is blue in every theme), Permission amber `working`, Plan and Question purple `ansi5`, Blocked red `blocked`).
test("each inbox ask draws its kind's role on its bar and pill", async () => {
  const kinds = [
    { why: 'a deliver ask', ask: waitingMenu(1), label: 'Awaiting your yes', role: 'ansi2' },
    { why: 'a permission ask', ask: waitingMenu(1, { kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true }), label: 'Permission', role: 'working' },
    { why: 'a plan ask', ask: waitingMenu(1, { kind: 'plan', questions: undefined, toolName: 'ExitPlanMode', plan: '# The plan' }), label: 'Plan', role: 'ansi5' },
    { why: 'any other question', ask: waitingMenu(1, { questions: [COLOUR_QUESTION] }), label: 'Question', role: 'ansi5' },
    { why: 'an undelivered handoff', ask: waitingMenu(1, { questions: [COLOUR_QUESTION], delivery: 'undelivered', answerable: false, cause: 'the job did not read it' }), label: 'Blocked', role: 'blocked' },
    { why: 'a session with no ask', ask: undefined, label: 'Blocked', role: 'blocked' },
  ];
  for (const { why, ask, label, role } of kinds) {
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: ask ? [ask] : [], problems: [] }) });
    const card = needsCardAt(host.render(), 't1');
    const nodes = [...walk(card)].map(([node]) => node);
    const bar = nodes.find((node) => called(node, 'w').some(([width]) => width === 3));
    assert.ok(bar, `${why}: the card has its 3 wide bar`);
    assert.equal(called(bar, 'bg').at(-1)?.[0], role, `${why}: the bar is ${role}`);
    // The pill is a chipBox() (20 high, 7 at the sides) holding the label, led by a 6 wide dot.
    const pill = nodes.find((node) => called(node, 'h').some(([height]) => height === 20) && called(node, 'px').some(([side]) => side === 7)
      && strings(node).includes(label));
    assert.ok(pill, `${why}: a pill reads ${label}: ${strings(card).join(' | ')}`);
    const dot = [...walk(pill)].map(([node]) => node)
      .find((node) => node !== pill && (called(node, 'size').some(([size]) => size === 6) || called(node, 'w').some(([width]) => width === 6)));
    assert.ok(dot, `${why}: the pill leads with its dot`);
    assert.equal(called(dot, 'bg').at(-1)?.[0], role, `${why}: the dot is ${role}`);
  }
});

// new behaviour: a Handled row's check is green, as the Awaiting your yes bar is, in `ansi2` and not Herdr's blue `done`.
test("a Handled row's check icon is drawn in ansi2", async () => {
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  await host.click(buttonOf(host.render(), ask.key, 'Allow once'));
  const checks = nodesOf(host.render(), 'svg').filter((icon) => icon.path === 'mods/workspace-chrome/check.svg');
  assert.equal(checks.length, 1, 'the Handled row draws one check');
  assert.equal(called(checks[0], 'text_color').at(-1)?.[0], 'ansi2', "the check is the theme's ansi2");
});

// new behaviour: the mockup draws the Inbox's wait times and No Undo line `dim`, the command's "$" in the `working` text shade
// and the Handled and Running headings `muted`, in each mockup theme.
test("the Inbox draws its wait times and No Undo line dim, its command prompt in the working text shade and its section headings muted, in the mockup's colours under graphite and paper", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'paper', scene: PAPER_SCENE }]) {
    const asks = [1, 2].map((n) => waitingMenu(n, { card: String(6 + n), kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true }));
    const host = await loadPanel(menusPrint(() => ({ items: asks, problems: [] })), {}, { lifecycle: true });
    Object.assign(host, scene);
    host.agentList = [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2), herdrAgent('t3', 'working', 3)];
    host.setCache(panelCache([]));
    await host.started();
    await host.click(buttonOf(host.render(), asks[1].key, 'Allow once'));
    const tree = host.render();
    const mockup = MOCKUP[name];
    const waited = strings(cardOf(tree, asks[0].key)).find((line) => line.startsWith('waiting since'));
    assert.ok(waited, `${name}: the card draws its wait time`);
    assert.equal(colourOf(tree, waited), mockup.dim, `${name}: the wait time is dim`);
    assert.equal(colourOf(tree, '$ '), MOCKUP_SHADES[name].working, `${name}: the command prompt is working's text shade`);
    assert.equal(colourOf(tree, 'Handled'), mockup.muted, `${name}: the Handled heading is muted`);
    assert.equal(colourOf(tree, 'Running'), mockup.muted, `${name}: the Running heading is muted`);
    assert.equal(colourOf(tree, 'No Undo: the job may already have acted, so correct it in its tab'), mockup.dim, `${name}: the No Undo line is dim`);
  }
});

// new behaviour: a preferred option tile draws its description in `muted`, as a plain tile does, on the mockup's fainter tint.
test("a preferred option tile's description is muted, as a plain tile's is", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [waitingMenu(1, { questions: [COLOUR] })], problems: [] }) });
  const tree = host.render();
  // The first option is the preferred tile, Red; Blue is a plain tile.
  assert.equal(colourOf(tree, 'The warm one'), 'muted', 'the preferred tile draws its description in muted');
  assert.equal(colourOf(tree, 'The cool one'), 'muted', 'a plain tile draws its description in muted');
});

// new behaviour: the Inbox list sits on `canvas`, under the raised cards. A test-order gap: it passed before this test.
test('the Inbox list has its background on canvas', async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)] });
  const list = nodeWithId(host.render(), 'fabraik-queue-list');
  assert.ok(list, 'the Inbox list is drawn');
  assert.equal(called(list, 'bg').at(-1)?.[0], 'canvas', 'the list is on canvas');
});

// new behaviour: an answer box's outline is `muted`, not the mockup's `input`: `input` measured 1.45:1 against the card, below
// the 3:1 non-text contrast of WCAG 1.4.11. Its background stays `background`.
test("an answer box's outline is muted on a background fill, so its edge passes non-text contrast", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [waitingMenu(1, { questions: [COLOUR_QUESTION] })], problems: [] }) });
  const boxes = nodesOf(host.render(), 'input');
  assert.ok(boxes.length > 0, 'an answer box is drawn');
  for (const box of boxes) {
    assert.equal(called(box, 'border_color').at(-1)?.[0], 'muted', 'the outline is muted');
    assert.equal(called(box, 'bg').at(-1)?.[0], 'background', 'the background is background');
  }
});

// new behaviour: a Needs you card sets its own text size of 12.5, which its outlined answers, answer box and problem line and
// a compact card's outlined Open inherit; the solid main answer keeps its own 13 (prototype: .btn-sec 12, .input-box 12.5,
// .btn-solid 12.5; the plan picks one card size of 12.5).
test('a Needs you card sets text size 12.5 that its outlined answers, answer box and problem line inherit', async () => {
  // The size `node` is drawn at: the innermost text_size set from the node up to the card.
  const inheritedSize = (card, node) => {
    const parents = new Map(walk(card));
    for (let up = node; up; up = parents.get(up)) {
      const set = called(up, 'text_size').at(-1);
      if (set) return set[0];
    }
    return undefined;
  };
  const permission = waitingMenu(1, { kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: true });
  const question = waitingMenu(2, { card: '7', questions: [COLOUR_QUESTION] });
  const host = await inboxScene({
    agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'blocked', 2), herdrAgent('t3', 'blocked', 3)],
    printed: () => ({ items: [permission, question], problems: [] }),
  });
  const [box] = nodesOf(needsCardAt(host.render(), 't2'), 'input');
  host.emit(box, 'submit');
  const tree = host.render();
  const permissionCard = needsCardAt(tree, 't1');
  assert.equal(inheritedSize(permissionCard, buttonOf(permissionCard, permission.key, 'Deny')), 12.5, 'the outlined Deny is 12.5');
  assert.equal(inheritedSize(permissionCard, buttonOf(permissionCard, permission.key, 'Allow once')), 13, 'the solid main answer keeps its 13');
  const questionCard = needsCardAt(tree, 't2');
  assert.equal(inheritedSize(questionCard, nodesOf(questionCard, 'input')[0]), 12.5, 'the answer box is 12.5');
  assert.equal(sizeOf(questionCard, 'Send answer failed: choose or type an answer for every question'), 12.5, 'the problem line is 12.5');
  const compact = needsCardAt(tree, 't3');
  assert.equal(inheritedSize(compact, nodeWithId(compact, 'fabraik-queue-go-t3')), 12.5, "a compact card's outlined Open is 12.5");
});

// new behaviour: the anchors take Herdr's mono setting where it is a name, else JetBrains Mono, as mods/changes/main.js does.
test("the anchors use Herdr's mono setting and fall back when it is not a name", async () => {
  const ask = waitingMenu(1, { card: '7', questions: [COLOUR_QUESTION] });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  // The face `text` is drawn in: the innermost set on the path from `node`, none where `text` is not drawn.
  const faceOf = (node, text) => (strings(node).includes(text) ? pathTo(node, text).flatMap((found) => called(found, 'font_family')).at(-1)?.[0] : undefined);
  for (const [setting, face] of [['Geist Mono', 'Geist Mono'], [42, 'JetBrains Mono'], ['', 'JetBrains Mono']]) {
    host.settingsValue = { font_family: setting };
    assert.equal(faceOf(needsCardAt(host.render(), 't1'), 'card 7'), face, `with the setting ${JSON.stringify(setting)}, the card reference is in ${face}`);
  }
});

// existing behaviour (preservation): only the Inbox pill gained a dot; a Decisions kind chip is drawn without one, as before.
test('a Decisions kind chip carries no dot, as before the Inbox pill gained one', async () => {
  const tree = (await itemScene([retroItem()])).render();
  const nodes = [...walk(tree)].map(([node]) => node);
  const chip = nodes.find((node) => called(node, 'h').some(([height]) => height === 20) && called(node, 'px').some(([side]) => side === 7)
    && strings(node).includes('Weekly retro'));
  assert.ok(chip, `a chip reads Weekly retro: ${strings(tree).join(' | ')}`);
  const dot = [...walk(chip)].map(([node]) => node)
    .find((node) => node !== chip && (called(node, 'size').some(([size]) => size === 6) || called(node, 'w').some(([width]) => width === 6)));
  assert.equal(dot, undefined, 'the chip holds no 6 wide dot');
  assert.equal(called(chip, 'gap').some(([gap]) => gap === 5), false, 'the chip has no gap(5)');
});

test("Open selects the session's space, tab and pane, from a Needs you card and from a Running line", async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), herdrAgent('t2', 'working', 2)] });
  await host.click(named(host.render(), 'Open Claude Code in project1, job 1'));
  await host.click(named(host.render(), 'Open Claude Code in project2, job 2'));
  assert.deepEqual(host.runs, [
    ['space.select', { id: 'space-1' }], ['tab.select', { id: 'tab-1' }], ['pane.focus', { terminal: 't1' }],
    ['space.select', { id: 'space-2' }], ['tab.select', { id: 'tab-2' }], ['pane.focus', { terminal: 't2' }],
  ]);
  assert.ok(strings(nodeWithId(host.render(), 'fabraik-queue-go-t1')).includes('Open'), 'the control reads Open');
});

test('each batch of changes under the ask folder reads the waiting menus once, and close cancels the watches', async () => {
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)] });
  assert.deepEqual(commandsRun(host), ['menus'], 'one read at start-up');
  assert.deepEqual(host.watches.map(({ path }) => path).sort(), [ASKS_FOLDER, QUEUE_FOLDER], 'the inbox watches the ask folder and the saved queue');
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`, `${ASKS_FOLDER}/t1/${menuAskId(1)}`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'one batch, one more read');
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/answer.json`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'the next batch, one more read');
  await host.panel.close();
  assert.ok(host.watches.filter((watch) => !watch.settled).length === 0 && host.watches.some((watch) => watch.cancelled), 'close cancels every open watch');
  assert.deepEqual(host.timers, [], 'no timer stands in for a watch');
});

test('an ask written while its session works is answerable once the session turns blocked, which reads the menus again', async () => {
  const ask = waitingMenu(1, { card: '7', questions: [{ ...COLOUR_QUESTION, question: 'Which colour?' }] });
  let written = false;
  let host;
  // As `readMenus` does, the ask is answerable only where the terminal list it was given says its session is blocked.
  host = await inboxScene({
    agents: [herdrAgent('t1', 'working', 1)],
    printed: () => ({ items: written ? [{ ...ask, answerable: host.agentList[0].status === 'blocked' }] : [], problems: [] }),
  });
  written = true;
  await host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1/${menuAskId(1)}/ask.json`]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'the batch reads the menus while the session works');
  host.agentList = [herdrAgent('t1', 'blocked', 1)];
  await host.task(() => host.render());
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'the session turning blocked reads the menus again');
  const tree = host.render();
  assert.deepEqual(itemButtons(cardOf(tree, ask.key), ask.key).map(controlName).sort(), ['Blue', 'Red', sendName(7)], 'the card offers the ask\'s answers');
  host.render();
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'menus'], 'a render with the same blocked sessions reads nothing');
});

test('waiting menus the queue cannot print are a problem line, and the blocked sessions still show', async () => {
  for (const [why, printed] of [['text that is not JSON', 'not json'], ['a document of another shape', { items: 'none', problems: [] }],
    ['an item that is no waiting menu', { items: [{ category: 'merge' }], problems: [] }]]) {
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => printed });
    const lines = strings(host.render());
    assert.equal(lines.filter((line) => line.startsWith('Waiting menus unread: ')).length, 1, `${why}: one problem line: ${lines.join(' | ')}`);
    assert.ok(lines.includes('Claude Code') && lines.includes('Answer in its tab'), `${why}: the blocked session shows, with no answers`);
  }
  const failed = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], execResult: { code: 1, stdout: '', stderr: 'no home\n' } });
  assert.ok(strings(failed.render()).includes('Waiting menus unread: no home'), 'a failed run names its cause');
});

test('a session record Herdr gives without its address or status is not drawn and is counted', async () => {
  const { address: _address, ...addressless } = herdrAgent('t2', 'blocked', 2);
  const { status: _status, ...statusless } = herdrAgent('t3', 'blocked', 3);
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1), addressless, statusless] });
  const lines = strings(host.render());
  assert.ok(lines.includes('Herdr reported 2 sessions this panel cannot read'), `the skipped records are counted: ${lines.join(' | ')}`);
  assert.ok(lines.includes('1 need you') && !lines.includes('project2, job 2') && !lines.includes('project3, job 3'), 'only the whole record is drawn');
});

test('while Herdr reports a session the panel cannot read, the inbox claims neither that nobody needs you nor a zero count', async () => {
  const { status: _status, ...statusless } = herdrAgent('t1', 'blocked', 1);
  const host = await inboxScene({ agents: [statusless] });
  const lines = strings(host.render());
  assert.ok(lines.includes('Herdr reported 1 session this panel cannot read'), `the unreadable session is counted: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => line.startsWith('Nobody needs you')), `no empty Needs you is claimed: ${lines.join(' | ')}`);
  assert.ok(!lines.some((line) => /(^|\s)0 (need you|running)\b/.test(line)), `no zero total is claimed: ${lines.join(' | ')}`);
});

test('the ask folder is watched through the data folder until it exists, and a refused watch is a problem line', async () => {
  const host = await loadPanel(menusPrint(() => ({ items: [], problems: [] })), {}, { lifecycle: true });
  host.agentList = [];
  host.setCache(null);
  host.refusedWatches.set(ASKS_FOLDER, 'no such folder');
  await host.started();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.ok(host.watches.some((watch) => watch.path === `${HOME}/data` && !watch.settled), 'the data folder is watched while the ask folder cannot be');
  await host.batch(`${HOME}/data`, [`${HOME}/data/other`]);
  assert.deepEqual(commandsRun(host), ['menus'], 'a batch that does not name the ask folder reads nothing');
  host.refusedWatches.delete(ASKS_FOLDER);
  await host.batch(`${HOME}/data`, [ASKS_FOLDER]);
  assert.deepEqual(commandsRun(host), ['menus', 'menus'], 'the batch naming the ask folder reads the menus');
  assert.ok(host.watches.some((watch) => watch.path === ASKS_FOLDER && !watch.settled), 'and the ask folder is watched again');

  const refused = await loadPanel(menusPrint(() => ({ items: [], problems: [] })), {}, { lifecycle: true });
  refused.agentList = [];
  refused.setCache(null);
  refused.refusedWatches.set(ASKS_FOLDER, 'no such folder');
  refused.refusedWatches.set(`${HOME}/data`, 'too many folders');
  await refused.started();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.ok(strings(refused.render()).includes('Waiting menus unread: too many folders'), 'a refused watch is a problem line');
});

// D2 a: the inbox's deliver ask keeps the Decisions view's safeguard, reading the decision card from the saved queue: Yes
// only where the saved merge is the version the job asked about, else the decline and the control that opens Decisions.
test('a deliver ask in the inbox offers Yes only where the saved queue holds the asked version, else Read it in Decisions', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const printed = () => ({ items: [deliver], problems: [] });
  const agents = [herdrAgent('t1', 'blocked', 1)];
  const choices = (host) => itemButtons(cardOf(host.render(), deliver.key), deliver.key).map(controlName).sort();
  const cases = [
    { why: 'no saved queue', cache: null },
    { why: 'a saved card of another version', cache: panelCache([queueItem('merge', 5, { version: CHANGED, head: '3'.repeat(40), identity: '4'.repeat(40) })]), line: (found) => /not the version the job asked about/i.test(found) },
    { why: 'an unreadable saved queue', cache: { format: 1 }, line: (line) => line.startsWith('Queue cache unreadable') },
  ];
  for (const { why, cache, line } of cases) {
    const host = await inboxScene({ agents, printed, cache });
    assert.deepEqual(choices(host), ['No, put aside', READ_IN_DECISIONS], `${why}: the decline and Read it in Decisions, no Yes`);
    assert.deepEqual(nodesOf(cardOf(host.render(), deliver.key), 'input'), [], `${why}: no chat field`);
    if (line) assert.equal(strings(host.render()).filter(line).length, 1, `${why}: one line says why`);
    await host.click(buttonOf(host.render(), deliver.key, READ_IN_DECISIONS));
    assert.deepEqual(host.overlays, [viewSpec('decisions', undefined, { fresh: true })], `${why}: the control opens Decisions over the window`);
  }
  const matching = panelCache([queueItem('merge', 5, { ...DELIVER_VERSION })]);
  const host = await inboxScene({ agents, printed, cache: null });
  host.setCache(matching);
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  assert.deepEqual(choices(host), ['No, put aside', sendName(5), 'Yes, deliver'], 'a saved card of the asked version, read at its batch, offers Yes and the chat field');
  assert.equal(nodesOf(cardOf(host.render(), deliver.key), 'input').length, 1, 'one chat field');
  assert.deepEqual(commandsRun(host), ['menus'], 'reading the saved queue runs no command');
});

test('the saved queue folder is watched again before each load of it, so a write during that load reaches the deliver menus', async () => {
  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache: null });
  let release;
  host.cacheGate = new Promise((resolve) => { release = resolve; });
  host.setCache(panelCache([]));
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  assert.ok(host.watches.some((watch) => watch.path === QUEUE_FOLDER && !watch.settled), 'while the load a batch started is pending, the saved queue folder is watched');
  host.setCache(panelCache([queueItem('merge', 5, { ...DELIVER_VERSION })]));
  await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  host.cacheGate = null;
  release();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(itemButtons(cardOf(host.render(), deliver.key), deliver.key).map(controlName).sort(), ['No, put aside', sendName(5), 'Yes, deliver'],
    'the write made during that load is read by a later one');
});

test('the Decisions rail draws every waiting item once, in queue order within its section', async () => {
  const items = [
    inRepository('a', 'suggested', 7, { scope: 'Build the thing.' }),
    inRepository('b', 'question', 3),
    inRepository('d', 'failure', 2),
    inRepository('a', 'merge', 5),
    inRepository('b', 'usage-limit', 9),
    { category: 'problem', repository: '/repos/c', problem: 'corrupt record' },
    digestEntry,
  ];
  const boards = ['b', 'c', 'a'].map((folder) => ({ repository: `/repos/${folder}`, cards: [] }));
  // Each rail section heading and each rail row's folder and card, in drawn order.
  const drawnOrder = (tree) => [...walk(tree)].flatMap(([node]) => {
    const heading = ['Holding up work', 'When you can', 'Handled'].find((name) => node.kids.includes(name));
    if (heading !== undefined) return [heading];
    return node.elementId?.startsWith('fabraik-queue-row:') ? [flatText(node).match(/[a-d] card \d+/)?.[0]] : [];
  });
  const expected = ['Holding up work', 'b card 3', 'a card 5', 'b card 9', 'When you can', 'a card 7', 'd card 2'];

  const host = await decisionsScene({ ...panelCache(items), boards });
  assert.deepEqual(drawnOrder(host.render()), expected, 'each section holds its kinds in queue order, each card once; c waits on nothing so draws no row');

  await selectCard(host, '/repos/d#2');
  await host.click(buttonOf(host.render(), '/repos/d#2', 'Dismiss'));
  assert.deepEqual(drawnOrder(host.render()), ['Holding up work', 'b card 3', 'a card 5', 'b card 9', 'When you can', 'a card 7', 'Handled'],
    'a handled card leaves its section for Handled');

  const unboarded = await decisionsScene(panelCache(items));
  assert.deepEqual(drawnOrder(unboarded.render()), expected, 'without boards the rail keeps the same order');
});

test('a Decisions card answers through its command and names a refusal', async () => {
  const suggested = queueItem('suggested', 8, { scope: 'Build the thing.' });
  const presses = [
    { item: queueItem('merge', 5), press: 'Put aside', expected: ['act', keyOf(5), 'park', versionOf(5)] },
    { item: queueItem('merge', 5), answer: 'yes', press: sendName(5), expected: ['act', keyOf(5), 'answer', versionOf(5), 'yes'] },
    { item: queueItem('question', 6, { answerable: true }), answer: 'Blue.', press: sendName(6), expected: ['act', keyOf(6), 'answer', versionOf(6), 'Blue.'] },
    { item: suggested, press: 'Accept card', expected: ['act', keyOf(8), 'keep', versionOf(8)] },
    { item: suggested, press: 'Reject', expected: ['act', keyOf(8), 'drop', versionOf(8)] },
  ];
  for (const { item, answer, press, expected } of presses) {
    const decisions = await decisionsScene(panelCache([item]));
    if (answer !== undefined) decisions.type(boxOf(decisions.render(), `Answer to card ${item.card}`), answer);
    // A send is found by its label, which names its card; each scene holds the one item.
    await decisions.click(named(decisions.render(), press));
    assert.deepEqual(ran(decisions), [queueCall(...expected)], `${press}: the Decisions card runs its command`);
  }

  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  const refusedWith = { code: 1, stdout: '', stderr: `${refusal}\n` };
  const refused = await decisionsScene(panelCache([queueItem('merge', 5)]), refusedWith);
  await refused.click(buttonOf(refused.render(), keyOf(5), 'Put aside'));
  const tree = refused.render();
  assert.ok(strings(tree).includes(`Put aside failed: ${refusal}`), `the refusal names its button: ${strings(tree).join(' | ')}`);
  assert.ok(!strings(tree).includes('Put aside; the queue confirms on its next read'), 'a refused answer leaves no receipt');
  buttonOf(tree, keyOf(5), 'Put aside');

  const unsent = await decisionsScene(panelCache([queueItem('merge', 5)]), refusedWith);
  unsent.type(boxOf(unsent.render(), 'Answer to card 5'), 'yes');
  await unsent.click(named(unsent.render(), sendName(5)));
  const kept = unsent.render();
  assert.ok(strings(kept).includes(`Send answer failed: ${refusal}`), `the refused answer names the send: ${strings(kept).join(' | ')}`);
  assert.ok(!strings(kept).includes(RELAYED), 'a refused answer leaves no receipt');
  assert.equal(boxOf(kept, 'Answer to card 5').state.value(), 'yes', 'a refused answer keeps its words');
});

test('a handled Decisions card stays a receipt in its place until the read confirms it', async () => {
  const parked = 'Put aside; the queue confirms on its next read';
  const items = [queueItem('merge', 5), queueItem('merge', 6), queueItem('failure', 10)];
  // Each card in drawn order: its rail row's folder and card, or its receipt's card and title under Handled.
  const places = (tree) => [...walk(tree)].flatMap(([node]) => (node.elementId?.startsWith('fabraik-queue-row:')
    ? [flatText(node).match(/a card \d+/)?.[0]]
    : node.kids.filter((kid) => typeof kid === 'string' && /^a card \d+, a\d+$/.test(kid))));
  const undos = (tree) => buttonsIn(tree).filter((button) => nameOf(button) === 'Undo');
  const host = await decisionsScene(panelCache(items));
  assert.deepEqual(places(host.render()), ['a card 5', 'a card 6', 'a card 10']);

  await selectCard(host, keyOf(6));
  await host.click(buttonOf(host.render(), keyOf(6), 'Put aside'));
  let tree = host.render();
  assert.deepEqual(places(tree), ['a card 5', 'a card 10', 'a card 6, a6'], 'the handled card is its receipt, under Handled');
  assert.ok(strings(tree).includes(parked), `the receipt says what was done: ${strings(tree).join(' | ')}`);
  assert.deepEqual(itemButtons(tree, keyOf(6)), [], 'a written answer leaves no control, Undo included');

  await selectCard(host, keyOf(10));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  tree = host.render();
  assert.deepEqual(places(tree), ['a card 5', 'a card 6, a6', 'a card 10, a10']);
  assert.equal(undos(tree).length, 1, 'only the local mark has Undo');
  await host.click(buttonOf(tree, keyOf(10), 'Undo'));
  assert.deepEqual(places(host.render()), ['a card 5', 'a card 10', 'a card 6, a6'], 'Undo restores the card to its section');

  host.setCache(panelCache(items));
  await readCache(host);
  tree = host.render();
  assert.deepEqual(places(tree), ['a card 5', 'a card 10', 'a card 6, a6'], 'a reread of the same cache keeps the receipt');
  assert.ok(strings(tree).includes(parked));

  await reload(host, [items[0], items[2]]);
  tree = host.render();
  assert.deepEqual(places(tree), ['a card 5', 'a card 10'], 'a read without the card drops its receipt');
  assert.ok(!strings(tree).includes(parked));
});

test("the Decisions progress counts the day's handled decisions after the read confirms them", async (t) => {
  const yesterday = new Date(2026, 10, 11, 12).getTime();
  const today = new Date(2026, 10, 12, 12).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: yesterday });
  const left = [queueItem('question', 7), queueItem('failure', 10)];
  const host = await decisionsScene(panelCache([queueItem('merge', 5), ...left]));
  assert.equal(progressText(host.render()), '3 waiting, 0 handled');

  await selectCard(host, keyOf(5));
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  assert.equal(progressText(host.render()), '2 waiting, 1 handled');
  await reload(host, left);
  assert.equal(progressText(host.render()), '2 waiting, 1 handled', 'the handled card stays counted after the read confirms it');

  await selectCard(host, keyOf(10));
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  assert.equal(progressText(host.render()), '1 waiting, 2 handled');
  await host.click(buttonOf(host.render(), keyOf(10), 'Undo'));
  assert.equal(progressText(host.render()), '2 waiting, 1 handled', 'Undo uncounts it');

  t.mock.timers.setTime(today);
  await reload(host, left);
  assert.equal(progressText(host.render()), '2 waiting, 0 handled', "a load on a later day drops the earlier day's handled card");
});

// The Decisions rail, selection, chips and detail pane (card #112, plan S3). The expectations are written by hand from the
// card's criteria, owner decisions 1 and 2 and the Decisions section of DESIGN-SYSTEM-VIEWS.md, never read off the panel: the
// rail has two sections, "Holding up work" (merges, questions, usage-limit stops and waiting menus) and "When you can"
// (suggested cards and failed runs), each in queue order; a kind chip takes the Inbox's role for its kind; one card is
// selected and drawn whole in the pane, its title at 18; j and k move the selection.
const RAIL_NAMES = ['Holding up work', 'When you can', 'Handled'];
const HOLDING = 'Holding up work';
const WHEN_YOU_CAN = 'When you can';
const RAIL_TITLES = ['Plan the thing', 'Which database', 'Build broke', 'Ship the report', 'Colour', 'Limit hit'];
// A card of the project `folder`, whose title is its own words.
const titled = (folder, category, card, title, fields) => inRepository(folder, category, card, { title, ...fields });
// The six kinds across two projects, in queue order.
const railItems = () => [
  titled('a', 'suggested', 7, 'Plan the thing', { scope: 'Build the thing.' }),
  titled('b', 'question', 3, 'Which database'),
  titled('b', 'failure', 2, 'Build broke'),
  titled('a', 'merge', 5, 'Ship the report'),
  waitingMenu(1, { card: '4', questions: [SINGLE_QUESTION] }),
  titled('b', 'usage-limit', 9, 'Limit hit'),
];

// The rail's rows by section, in drawn order: a button holding one of `titles` is a row of the section whose heading
// came last before it.
function railOf(tree, titles = RAIL_TITLES) {
  /** @type {Record<string, string[]>} */
  const rail = {};
  let section = /** @type {string | null} */ (null);
  for (const [node] of walk(tree)) {
    const heading = RAIL_NAMES.find((name) => node.kids.includes(name));
    if (heading !== undefined) {
      section = heading;
      rail[section] = [];
      continue;
    }
    const title = node.kind === 'button' ? titles.find((found) => flatText(node).includes(found)) : undefined;
    if (title !== undefined && section !== null) rail[section].push(title);
  }
  return rail;
}

// Each title the tree draws outside every button, which is where the detail pane draws it, since a rail row is a button,
// with the size and weight it is drawn in.
function paneTitles(tree, titles = RAIL_TITLES) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  return [...parents.keys()].filter((node) => !inButtons.has(node)).flatMap((node) => node.kids.filter((kid) => titles.includes(kid)).map((title) => {
    const chain = [];
    for (let up = node; up; up = parents.get(up)) chain.unshift(up);
    return {
      title,
      size: chain.flatMap((found) => called(found, 'text_size')).at(-1)?.[0],
      semibold: chain.some((found) => called(found, 'font_semibold').length > 0),
    };
  }));
}
// The title of the card the pane draws.
function selectedTitle(tree, titles = RAIL_TITLES) {
  const drawn = paneTitles(tree, titles);
  assert.equal(drawn.length, 1, `the pane draws one card's title, found ${JSON.stringify(drawn)}`);
  return drawn[0].title;
}
// A key press with the modifiers held, delivered to the view's root as the host does.
const pressWith = (host, key, modifiers = {}) => host.task((cx) => {
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  root.keyDown({ key, keystroke: key, key_char: key, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...modifiers } }, cx);
});

// new behaviour
test('the Decisions rail splits the waiting cards into Holding up work and When you can, each in queue order', async () => {
  const host = await decisionsScene(panelCache(railItems()));
  assert.deepEqual(railOf(host.render()), {
    [HOLDING]: ['Which database', 'Ship the report', 'Colour', 'Limit hit'],
    [WHEN_YOU_CAN]: ['Plan the thing', 'Build broke'],
  }, 'merges, questions, usage-limit stops and menus hold up work; suggested cards and failures wait; each section keeps queue order');

  const onlyMerge = await decisionsScene(panelCache([titled('a', 'merge', 5, 'Ship the report')]));
  assert.deepEqual(railOf(onlyMerge.render()), { [HOLDING]: ['Ship the report'] }, 'a section with no card is not drawn');
  const onlySuggested = await decisionsScene(panelCache([titled('a', 'suggested', 7, 'Plan the thing', { scope: 'Build the thing.' })]));
  assert.deepEqual(railOf(onlySuggested.render()), { [WHEN_YOU_CAN]: ['Plan the thing'] }, 'a section with no card is not drawn');
});

// new behaviour: muted on selected falls under 4.5:1 in Paper, so the selected row's secondary text is foreground.
test('the selected rail row draws its meta line and wait time in foreground, and other rows keep them muted', async () => {
  const host = await decisionsScene(panelCache(railItems()));
  await selectCard(host, keyOf(7));
  const tree = host.render();
  const secondaryColours = (key) => {
    const row = railRowOf(tree, key);
    assert.ok(row, `the rail row of ${key} is drawn`);
    const [top, , meta] = row.kids;
    const wait = top?.kids[1];
    assert.ok(wait && meta, `the wait time and meta line of ${key} are found`);
    return [called(wait, 'text_color').at(-1)?.[0], called(meta, 'text_color').at(-1)?.[0]];
  };
  assert.deepEqual(secondaryColours(keyOf(7)), ['foreground', 'foreground'], 'the selected row draws its wait time and meta line in the foreground');
  assert.deepEqual(secondaryColours(keyOf(5)), ['muted', 'muted'], 'an unselected row keeps them muted');
});

// new behaviour: the mockup draws an unselected rail row on `raised` with a `border` outline and a 3 wide rule in its kind's role,
// tinting it `hover` under the pointer, on a `surface` rail whose section headings are `dim`. Roles by name: the stub gives no known theme.
test("a Decisions rail row rests on raised with its kind's 3 wide rule and goes hover under the pointer, on a surface rail", async () => {
  const host = await decisionsScene(panelCache(railItems()));
  await selectCard(host, keyOf(7));
  const tree = host.render();
  const rail = [...walk(tree)].find(([node]) => node.elementId === 'fabraik-queue-rail')?.[1];
  assert.ok(rail, 'the rail is drawn');
  assert.equal(called(rail, 'bg').at(-1)?.[0], 'surface', 'the rail is on surface');
  // The stub's dim is muted, as Herdr draws it where no known theme is shown.
  assert.equal(colourOf(tree, WHEN_YOU_CAN), 'muted', 'the section heading is dim');
  const hovered = (node) => called(node, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  for (const [card, role] of [[3, 'ansi5'], [2, 'blocked'], [5, 'ansi2'], [9, 'working']]) {
    const row = railRowOf(tree, railItems().find((item) => item.card === card).key);
    assert.ok(row, `the rail row of card ${card} is drawn`);
    assert.equal(called(row, 'bg').at(-1)?.[0], 'raised', `card ${card}: the row rests on raised`);
    assert.equal(called(row, 'border_color').at(-1)?.[0], 'border', `card ${card}: the row is outlined in border`);
    const rule = [...walk(row)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));
    assert.ok(rule, `card ${card}: the row has its 3 wide rule`);
    assert.equal(called(rule, 'bg').at(-1)?.[0], role, `card ${card}: the rule is ${role}`);
    assert.ok(hovered(row).some(([name, args]) => name === 'bg' && args[0] === 'hover'), `card ${card}: the row goes hover under the pointer`);
  }
});

// new behaviour: the mockup draws the digest on `surface`, its times `dim`, its list rule 2 wide in `done` and a New chip in `done`.
// Roles by name: the stub's done is ansi2 and its dim is muted.
test('the Decisions digest sits on surface with dim times and a 2 wide done rule, and its New chip is done', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await decisionsScene(mergeCache());
  const tree = host.render();
  const [list, strip] = [...walk(tree)].find(([node]) => node.elementId === 'fabraik-queue-merged-lines') ?? [];
  assert.ok(list && strip, 'the digest list is drawn');
  assert.equal(called(strip, 'bg').at(-1)?.[0], 'surface', 'the digest is on surface');
  assert.deepEqual([called(list, 'border_l').at(-1), called(list, 'border_color').at(-1)], [[2], ['ansi2']], 'the list rule is 2 wide in done');
  for (const merge of MERGES) {
    const opener = digestOpener(tree, merge);
    assert.ok(opener, `${merge.subject} is drawn`);
    assert.equal(colourOf(opener, merge.time), 'muted', `${merge.subject}: its time is dim`);
    const chip = [...walk(opener)].map(([node]) => node).find((node) => node.kids.includes('New'));
    assert.ok(chip, `${merge.subject}: the New chip is drawn`);
    assert.equal(called(chip, 'border_color').at(-1)?.[0], 'ansi226', `${merge.subject}: the New chip is outlined in done`);
  }
});

// new behaviour: a role's ink on the selected row's tint measured 4.07 to 4.92:1 in the mockup themes, under the 4.5:1 of WCAG 2.1
// success criterion 1.4.3, so the selected row's kind chip reads in `foreground`; an unselected row keeps the role's ink shade.
test("a selected Decisions rail row draws its kind chip's label in foreground, in every mockup theme", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'ink', scene: presetScene('ink', '20') }, { name: 'paper', scene: PAPER_SCENE }]) {
    const host = await loadPanel(OK, DECISIONS);
    Object.assign(host, scene);
    host.setCache(panelCache(railItems()));
    await host.panel.load();
    await selectCard(host, keyOf(7));
    const tree = host.render();
    const chipLabel = (key, label) => {
      const row = railRowOf(tree, key);
      assert.ok(row, `${name}: the rail row of ${key} is drawn`);
      const chip = [...walk(row)].map(([node]) => node).find((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
      assert.ok(chip, `${name}: ${key} draws its ${label} chip`);
      return lastCall(chip, 'text_color');
    };
    assert.equal(chipLabel(keyOf(7), 'Suggested card'), MOCKUP[name].foreground, `${name}: the selected row's chip label is foreground`);
    assert.equal(chipLabel('/repos/b#3', 'Blocking question'), MOCKUP_SHADES[name].ansi5, `${name}: an unselected row's chip label keeps its role's ink shade`);
  }
});

// new behaviour: `dim` on `hover` measured 4.26 to 4.30:1, under 4.5:1 (WCAG 2.1 success criterion 1.4.3); `muted` passes at 5.16:1 or better.
test("a Decisions digest line's time reads in muted, which keeps AA contrast on hover", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  // The stub's dim is muted, so the graphite scene, whose dim and muted differ, tells the two apart.
  const host = await loadPanel(OK, DECISIONS);
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache(mergeCache());
  await host.panel.load();
  const tree = host.render();
  for (const merge of MERGES) {
    const opener = digestOpener(tree, merge);
    assert.ok(opener, `${merge.subject} is drawn`);
    const time = [...walk(opener)].map(([node]) => node).find((node) => node.kids.includes(merge.time));
    assert.ok(time, `${merge.subject}: its time is drawn`);
    assert.equal(lastCall(time, 'text_color'), MOCKUP.graphite.muted, `${merge.subject}: its time is drawn in muted, not dim`);
  }
});

// new behaviour: the rail sits on `surface`, so a `canvas` outline shows as a box; the dock heading is a ghost control,
// outlined clear at rest and in the foreground on focus, as the design system's ghost outline says.
test('the Projects & Coordinators dock heading is outlined in the ghost outline', async () => {
  const host = await dockScene();
  const heading = dockHeadings(host.render())[0];
  assert.ok(heading, 'the dock heading is drawn');
  assert.equal(lastCall(heading, 'border_color'), 'foreground00', 'the heading rests in the ghost outline, the foreground at the ghost alpha');
  assert.equal(declared(heading).filter(([call]) => call === 'border_color').at(-1)?.[1][0], 'foreground', 'the heading is outlined in foreground on focus');
});

// new behaviour
test("a Decisions chip and a Floor tile take the Inbox's role for their kind", async () => {
  const host = await decisionsScene(panelCache(railItems()));
  const tree = host.render();
  const roles = {
    'Merge awaiting your yes': 'ansi2',
    'Blocking question': 'ansi5',
    'Stopped at a usage limit': 'working',
    'Suggested card': 'accent',
    'Run failed': 'blocked',
    'Waiting at a menu': 'blocked',
  };
  for (const [label, role] of Object.entries(roles)) {
    const chips = [...walk(tree)].map(([node]) => node).filter((node) => node.kids.includes(label) && called(node, 'border_color').length > 0);
    assert.ok(chips.length > 0, `a ${label} chip is drawn`);
    for (const chip of chips) {
      assert.deepEqual([called(chip, 'border_color').at(-1)?.[0], called(chip, 'bg').at(-1)?.[0], called(chip, 'text_color').at(-1)?.[0]],
        [`${role}26`, `${role}26`, 'foreground'], `the ${label} chip is outlined and tinted in ${role}, its label in the foreground`);
    }
  }

  // The Floor lights its tiles from the same table, so a merge there is done and a question ansi5, each on its faint fill.
  const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a', { cards: [
    floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }),
    floorCard(3, 'Asks', 'In progress', { waitsOn: 'question' }),
  ] })] });
  for (const [card, role] of [[5, 'ansi2'], [3, 'ansi5']]) {
    const tile = floorTiles(floor.render()).find((found) => found.elementId === `${FLOOR_ID}/repos/a#${card}`);
    assert.ok(tile, `the Floor draws the tile of card ${card}`);
    assert.deepEqual([called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]], [role, `${role}14`], `the Floor tile of card ${card} is lit in ${role}`);
  }
});

// new behaviour
test('j and k move the Decisions selection and stop at each end, and do nothing while typing, with a modifier or under the sheet', async () => {
  const titles = ['Ship alpha', 'Ask beta', 'Plan gamma'];
  const items = [titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true }),
    titled('a', 'suggested', 8, titles[2], { scope: 'Build the thing.' })];
  const host = await decisionsScene(mergeCache(MERGES, items), () => reportRead(MERGES[0]));
  const at = () => selectedTitle(host.render(), titles);
  assert.equal(at(), titles[0], 'the first waiting card is selected as the view opens');
  await pressWith(host, 'k');
  assert.equal(at(), titles[0], 'k stops at the first card');
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j selects the next card');
  await pressWith(host, 'j');
  assert.equal(at(), titles[2], 'j selects the next card, across the sections');
  await pressWith(host, 'j');
  assert.equal(at(), titles[2], 'j stops at the last card');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k selects the card before');

  // An input that has emitted focus and not blur holds the keyboard, so j is typed text.
  const [box] = nodesOf(host.render(), 'input');
  host.emit(box, 'focus');
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j moves nothing while an input holds the keyboard');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k moves nothing while an input holds the keyboard');
  host.emit(box, 'blur');

  for (const modifier of ['control', 'alt', 'platform']) {
    await pressWith(host, 'j', { [modifier]: true });
    assert.equal(at(), titles[1], `j moves nothing with ${modifier} held`);
    await pressWith(host, 'k', { [modifier]: true });
    assert.equal(at(), titles[1], `k moves nothing with ${modifier} held`);
  }

  await host.click(digestOpener(host.render(), MERGES[0]));
  await pressWith(host, 'j');
  assert.equal(at(), titles[1], 'j moves nothing while the sheet is open');
  await pressWith(host, 'k');
  assert.equal(at(), titles[1], 'k moves nothing while the sheet is open');
  await keyIn(host, 'escape');
  await pressWith(host, 'k');
  assert.equal(at(), titles[0], 'k moves again once the sheet is closed');
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'act'), [], 'selecting runs no queue action');
});

// new behaviour
test('the Decisions detail pane draws the selected card with its title at 18 and a solid Send in its answer box', async () => {
  // The Inbox's send control stays the square arrow: a 28 wide button drawing the chevron, with no word.
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  const square = named(inbox.render(), sendName(7));
  assert.deepEqual([nameOf(square), iconPaths(square), called(square, 'w').at(-1)], ['', [SEND_ICON], [28]], "the Inbox's send control is still the square arrow");

  const titles = ['Ship alpha', 'Ask beta'];
  const host = await decisionsScene(panelCache([titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true })]));
  for (const [title, card] of [[titles[0], 5], [titles[1], 6]]) {
    const tree = host.render();
    assert.deepEqual(paneTitles(tree, titles), [{ title, size: 18, semibold: true }], `the pane draws only the selected card, its title at 18 in semibold`);
    assertDetailReferenceMonospace(tree, title, `a card ${card}`);
    assert.equal(detailBarOf(tree, title)?.role, card === 5 ? 'ansi2' : 'ansi5', `card ${card}: the card leads with a 3 wide bar in its kind role`);
    const send = named(tree, sendName(card));
    assert.deepEqual([nameOf(send), iconPaths(send), labelOf(send)], ['Send', [], sendName(card)], `card ${card}: Send is a word, labelled with its card`);
    assert.deepEqual([called(send, 'bg').at(-1)?.[0], called(send, 'text_color').at(-1)?.[0]], ['solid', 'solid_foreground'], `card ${card}: Send is solid`);
    assert.ok(isDisabled(send), `card ${card}: Send is off while the box is empty`);
    host.type(boxOf(tree, `Answer to card ${card}`), 'yes');
    assert.ok(!isDisabled(named(host.render(), sendName(card))), `card ${card}: Send is on once the box holds words`);
    await pressWith(host, 'j');
  }

  // A failure's bar takes its own kind role, not the merge's.
  const failure = await decisionsScene(panelCache([titled('a', 'failure', 10, 'Broke gamma')]));
  assert.equal(detailBarOf(failure.render(), 'Broke gamma')?.role, 'blocked', 'a failure card leads with a 3 wide bar in blocked');
});

// The nodes from the pane's drawn title up to the root, not counting the rail's copy of the title inside a button.
function detailChainOf(tree, title) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  const holder = [...parents.keys()].find((node) => !inButtons.has(node) && node.kids.includes(title));
  assert.ok(holder, `the pane draws ${title}`);
  const chain = [];
  for (let up = holder; up; up = parents.get(up)) chain.push(up);
  return chain;
}
// The card's 3 wide bar, its first child, and the role it takes: the card is the nearest ancestor of the title that leads with one.
function detailBarOf(tree, title) {
  const card = detailChainOf(tree, title).find((node) => typeof node.kids[0] !== 'string' && node.kids[0] && called(node.kids[0], 'w').some(([width]) => width === 3));
  return card && { role: called(card.kids[0], 'bg').at(-1)?.[0] };
}
// The card's reference text, outside any button, is set in the monospace face: on its own element or the one around it.
function assertDetailReferenceMonospace(tree, title, reference) {
  const inButtons = new Set(buttonsIn(tree).flatMap((button) => [...walk(button)].map(([node]) => node)));
  const parents = new Map(walk(tree));
  const holder = [...parents.keys()].find((node) => !inButtons.has(node) && node.kids.includes(reference));
  assert.ok(holder, `the pane draws the reference ${reference} of ${title}`);
  const faces = [holder, parents.get(holder)].flatMap((node) => called(node, 'font_family'));
  assert.deepEqual(faces.at(-1), ['JetBrains Mono'], `the reference ${reference} is set in the monospace face`);
}

// new behaviour
test('a handled Decisions card moves to the Handled section and the next card is selected', async () => {
  const parked = 'Put aside; the queue confirms on its next read';
  const titles = ['Ship alpha', 'Ask beta', 'Broke gamma'];
  const items = [titled('a', 'merge', 5, titles[0]), titled('a', 'question', 6, titles[1], { answerable: true }), titled('a', 'failure', 10, titles[2])];
  const host = await decisionsScene(panelCache(items));
  assert.equal(selectedTitle(host.render(), titles), titles[0]);
  assert.ok(!strings(host.render()).includes('Handled'), 'no Handled section is drawn while no card is handled');

  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  let tree = host.render();
  const { Handled: first, ...waiting } = railOf(tree, titles);
  assert.ok(first, 'a Handled section is drawn');
  assert.deepEqual(waiting, { [HOLDING]: [titles[1]], [WHEN_YOU_CAN]: [titles[2]] }, 'the handled card leaves its section');
  const text = flatText(tree);
  assert.ok(text.indexOf('Handled') < text.indexOf(parked), `the receipt stands under the Handled heading: ${strings(tree).join(' | ')}`);
  assert.equal(selectedTitle(tree, titles), titles[1], 'the card now in its place is selected');

  await pressWith(host, 'j');
  assert.equal(selectedTitle(host.render(), titles), titles[2]);
  await host.click(buttonOf(host.render(), keyOf(10), 'Dismiss'));
  tree = host.render();
  const { Handled: second, ...left } = railOf(tree, titles);
  assert.ok(second, 'the Handled section stays drawn');
  assert.deepEqual(left, { [HOLDING]: [titles[1]] }, 'the second handled card leaves its section too');
  assert.equal(selectedTitle(tree, titles), titles[1], 'with no card after it, the last card is selected');
});

// One card the view cannot read is a problem line in its place; the cards beside it draw in full and the view still stands.
test('a card the view cannot read is a problem line in its place, beside the cards it can', async () => {
  const valid = inRepository('a', 'merge', 5, { decisionCard: 'Ship the valid card.' });
  const broken = inRepository('b', 'merge', 6, { decisionCard: 'Ship the broken card.', visual: undefined, screenshots: null });
  const unreadableCard = (tree) => strings(tree).filter((line) => line.includes('b card 6') && line.includes('cannot be read'));
  const failed = (tree) => strings(tree).filter((line) => line.startsWith('Queue cache unreadable'));

  const decisions = await decisionsScene(panelCache([valid, broken]));
  let tree = decisions.render();
  assert.deepEqual(failed(tree), [], 'one card the Decisions view cannot read does not fail the view');
  assert.ok(strings(tree).includes('a5') && strings(tree).includes('Ship the valid card.'), 'the valid card still draws in full');
  await selectCard(decisions, broken.key);
  tree = decisions.render();
  assert.equal(unreadableCard(tree).length, 1, 'the card it cannot read is one problem line naming its card and saying it cannot be read');

  // A waiting menu with no questions cannot be drawn as a rail row: one problem line in its place, the merge's row beside it.
  const menu = waitingMenu(9, { card: '6', repository: '/repos/c', questions: [] });
  const withMenu = await decisionsScene(panelCache([valid, menu]));
  tree = withMenu.render();
  assert.deepEqual(failed(tree), [], 'a menu the rail cannot read does not fail the view');
  assert.ok(railRowOf(tree, valid.key), 'the merge beside it still has its rail row');
  assert.equal(strings(tree).filter((line) => line.includes('cannot be read')).length, 1, `the menu is one problem line saying it cannot be read: ${strings(tree).join(' | ')}`);
});

test('a card key the read repeats draws its first card once, with one problem line naming the key', async () => {
  const titles = ['First', 'Other'];
  const first = titled('a', 'merge', 5, 'First');
  const copy = { ...titled('a', 'merge', 6, 'Copy'), key: first.key };
  const other = titled('a', 'merge', 7, 'Other');
  const host = await decisionsScene(panelCache([first, copy, other]));
  const tree = host.render();
  const line = `Problem: ${first.key} appears more than once in the read; only its first copy is drawn`;
  assert.equal(strings(tree).filter((text) => text === line).length, 1, `one problem line names the repeated key: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('First'), 'the first card is drawn');
  assert.ok(!flatText(tree).includes('Copy'), 'the copy is drawn nowhere');
  assert.equal(buttonsIn(tree).filter((button) => button.elementId?.startsWith('fabraik-queue-row:')).length, 2, 'the rail holds the first card and Other only');
  const at = () => selectedTitle(host.render(), titles);
  assert.equal(at(), 'First', 'the first card is selected');
  await pressWith(host, 'j');
  assert.equal(at(), 'Other', 'j steps past the hidden copy to the next drawn card');
  await pressWith(host, 'k');
  assert.equal(at(), 'First', 'k steps back to the first card');
});

// The Board's Needs you withholds its count while the read has a problem; the Decisions tab does the same.
test('the Decisions tab draws no count while the read has a problem', async () => {
  const tabLabel = (host) => labelOf(tabsOf(host.render())[0]);
  const card = inRepository('a', 'merge', 5);
  const clean = await decisionsScene(panelCache([card]));
  assert.equal(flatText(tabsOf(clean.render())[0]), 'Decisions1', 'with no problem the tab shows the count 1');
  const troubled = await decisionsScene({ ...panelCache([card]), problems: ['could not be read'] });
  assert.equal(flatText(tabsOf(troubled.render())[0]), 'Decisions', `with a problem the tab draws no count: ${tabLabel(troubled)}`);
});

// VIEWS: "When the selected card is handled or leaves the read, the card now in its place is selected, else the last."
test('after a read drops the selected card, the card now in its place is selected', async () => {
  const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
  const card = (title, n) => titled('a', 'merge', n, title);
  const [alpha, bravo, charlie, delta] = titles.map((title, index) => card(title, index + 1));
  const host = await decisionsScene(panelCache([alpha, bravo, charlie]));
  await selectCard(host, bravo.key);
  assert.equal(selectedTitle(host.render(), titles), 'Bravo');
  host.setCache(panelCache([alpha, delta, charlie]));
  await host.panel.load();
  assert.equal(selectedTitle(host.render(), titles), 'Delta', 'the card now in the dropped card\'s place is selected');
});

test('a project tile shows its waiting count and Coordinator line, and a board entry the view cannot read fails nothing', async () => {
  // A tile is a dock row: its folder, its count, its Coordinator line, its outline.
  const tiles = (tree) => dockTexts(tree).map(({ texts, entry }) => [...texts, called(entry, 'border_color').at(-1)[0]]);
  const board = (folder) => ({ repository: `/repos/${folder}`, cards: [] });
  const noSpace = 'No Herdr space for this project';
  const boards = [board('empty'), board('one'), board('waits'), null, 'not an entry', board('neither')];
  const items = [
    inRepository('one', 'merge', 5),
    inRepository('one', 'failure', 6),
    inRepository('waits', 'question', 3),
    inRepository('neither', 'merge', 8),
    inRepository('elsewhere', 'merge', 4),
  ];
  const expected = (counts) => [
    ['empty', 'Nothing for you', noSpace, 'border'],
    ['one', counts.one, noSpace, 'border'],
    ['waits', '1 need you', noSpace, 'border'],
    ['neither', '1 need you', noSpace, 'border'],
    ['elsewhere', '1 need you', 'Coordinator state not in this read', 'border'],
  ];

  const host = await decisionsScene({ ...panelCache(items), boards });
  let tree = host.render();
  assert.deepEqual(tiles(tree), expected({ one: '2 need you' }), 'a tile for every boarded project then the others, each with its Coordinator line');
  assert.ok(!strings(tree).some((line) => line.startsWith('Queue cache unreadable')), 'a board entry the view cannot read does not fail the view');
  // A card is drawn by its rail row, which names its folder and card.
  const drawsCard = (found, folder, card) => flatText(railRowOf(found, `/repos/${folder}#${card}`) ?? { kids: [] }).includes(`${folder} card ${card}`);
  for (const [folder, card] of [['one', 5], ['neither', 8], ['elsewhere', 4]]) {
    assert.ok(drawsCard(tree, folder, card), `${folder} card ${card} is still drawn beside the unreadable entries`);
  }

  await selectCard(host, '/repos/one#6');
  await host.click(buttonOf(host.render(), '/repos/one#6', 'Dismiss'));
  tree = host.render();
  assert.deepEqual(tiles(tree), expected({ one: '1 need you' }), 'a handled card no longer needs the owner');

  for (const [why, shape] of [['absent', undefined], ['null', null], ['an object', { one: 1 }], ['text', 'boards']]) {
    const unread = await decisionsScene({ ...panelCache(items), boards: shape });
    assert.deepEqual(tiles(unread.render()).map((tile) => tile.slice(0, 1).concat(tile.slice(2))), [
      ['one', 'Coordinator state not in this read', 'border'],
      ['waits', 'Coordinator state not in this read', 'border'],
      ['neither', 'Coordinator state not in this read', 'border'],
      ['elsewhere', 'Coordinator state not in this read', 'border'],
    ], `boards ${why}: a tile for each project with a waiting card`);
    assert.ok(drawsCard(unread.render(), 'one', 5), `boards ${why}: the cards still draw`);
  }
});

// new behaviour: the panel knows no lead, so a project tile whose board is not in the read names its Coordinator.
test('a project tile whose board is not in the read says the Coordinator state is not in this read', async () => {
  // A tile is a dock row; the test above keeps its own selector, which adds the outline.
  const tiles = (tree) => dockTexts(tree).map(({ texts }) => texts);
  const host = await decisionsScene({ ...panelCache([inRepository('one', 'merge', 5)]), boards: [] });
  const tree = host.render();
  assert.deepEqual(tiles(tree).map((tile) => [tile[0], tile.at(-1)]), [['one', 'Coordinator state not in this read']]);
  assert.ok(strings(tree).includes('one card 5'), 'the card still draws');
});

// The Projects & Coordinators dock at the rail's foot. Project `a` has a Coordinator tab whose agent waits on the owner;
// project `b` has no Herdr space, so its line reads "No Herdr space for this project".
const DOCK = 'Projects & Coordinators';
const DOCK_RULES = { moves: true, places: true, coordinator: { runtime: 'claude', installed: ['claude', 'codex'] } };
async function dockScene() {
  const host = await decisionsAgentScene([inRepository('a', 'merge', 5)], [floorBoard('a', DOCK_RULES), floorBoard('b', DOCK_RULES)]);
  return Object.assign(host, {
    spaceList: [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])],
    paneList: [herdrPane('p1', 's1-coordinator', 'blocked')],
    machineList: [{ name: null, layout: 'ready' }],
  });
}
const dockHeadings = (tree) => buttonsIn(tree).filter((button) => labelOf(button)?.startsWith(`${DOCK},`));
const dockRowsOf = (tree) => buttonsIn(tree).filter((button) => /^\w+, (show|hide) Coordinator controls$/.test(labelOf(button) ?? ''));
const dockRowOf = (tree, folder) => dockRowsOf(tree).find((button) => labelOf(button).startsWith(`${folder}, `));
const alertsOf = (tree, folder) => [...walk(tree)].map(([node]) => node).filter((node) => node.kind === 'div' && flatText(node) === `${folder}: Coordinator waiting on you`);
// A dock row with the line and controls under it: the highest element above the row that holds no other project's row.
function dockEntryOf(tree, folder) {
  const parents = new Map(walk(tree));
  let entry = dockRowOf(tree, folder);
  assert.ok(entry, `the dock row of ${folder} is drawn`);
  for (let up = parents.get(entry); up && dockRowsOf(up).length === 1; up = parents.get(up)) entry = up;
  return entry;
}
// A host whose dock row for `folder` has been pressed open.
async function expandDockRow(host, folder) {
  await host.click(buttonsIn(host.render()).find((button) => labelOf(button) === `${folder}, show Coordinator controls`));
  return host;
}
// Each closed dock row's texts, its folder, its count, then its Coordinator line, and the element holding the row, which
// carries its outline.
const dockTexts = (tree) => {
  const parents = new Map(walk(tree));
  return dockRowsOf(tree).map((row) => {
    const entry = parents.get(row);
    return { texts: [...row.kids, ...entry.kids.slice(1)].map(flatText).filter(Boolean), entry };
  });
};
const dockOpeners = (tree, folder) => buttonsIn(dockEntryOf(tree, folder)).map(controlName).filter((name) => name?.startsWith('Open '));

// new behaviour: the dock is one control at its heading, whose label reports its state; closed, it keeps a waiting Coordinator's line.
test("the Decisions dock closes from its heading, names its state, and keeps a waiting Coordinator's line in view", async () => {
  const host = await dockScene();
  let tree = host.render();
  assert.deepEqual(dockHeadings(tree).map(labelOf), [`${DOCK}, open`], 'the dock opens showing its state');
  assert.equal(flatText(dockHeadings(tree)[0]), `${DOCK}2`, 'the heading names the dock and counts exactly its two projects');
  assert.deepEqual(dockRowsOf(tree).map(labelOf), ['a, show Coordinator controls', 'b, show Coordinator controls'], 'an open dock lists a row per project');
  assert.deepEqual(alertsOf(tree, 'a'), [], 'an open dock shows its waiting Coordinator on the row, with no extra line');

  await host.click(dockHeadings(tree)[0]);
  tree = host.render();
  assert.deepEqual(dockHeadings(tree).map(labelOf), [`${DOCK}, closed`], 'the label reports the closed state');
  assert.deepEqual(dockRowsOf(tree), [], 'a closed dock draws no rows');
  assert.equal(alertsOf(tree, 'a').length, 1, 'the waiting Coordinator keeps its line under the heading');
  assert.deepEqual(alertsOf(tree, 'b'), [], 'a Coordinator that does not wait on the owner has no line');

  await host.click(dockHeadings(tree)[0]);
  tree = host.render();
  assert.deepEqual(dockHeadings(tree).map(labelOf), [`${DOCK}, open`], 'the heading opens the dock again');
  assert.equal(dockRowsOf(tree).length, 2, 'the rows return');
  assert.deepEqual(alertsOf(tree, 'a'), [], 'the line under the heading goes with the dock open');
});

// Card #112 criterion 1: "a centered waiting · handled progress bar". The Floor's middle part is centred too, as the
// header centres every view's middle slot between a left and a right part of equal basis.
test("the Decisions progress block is centred in the header, and so is the Floor's middle part", async () => {
  // The header's middle slot is its second child; its first child is the middle part itself.
  const middleOf = (tree, text) => {
    const parents = new Map(walk(tree));
    const holder = [...parents.keys()].find((node) => node.kids.some((kid) => typeof kid === 'string') && text.test(flatText(node)));
    assert.ok(holder, `${text} is drawn`);
    let header = holder;
    while (header && called(header, 'border_b').length === 0) header = parents.get(header);
    assert.ok(header, 'the header is drawn above it');
    const [slot] = header.kids.filter((kid) => typeof kid !== 'string').slice(1);
    return { block: slot.kids[0], slot, header };
  };
  const centred = (node) => called(node, 'mx_auto').length > 0 || called(node, 'justify_center').length > 0;

  const decisions = await decisionsScene(panelCache([inRepository('a', 'merge', 1)]));
  const { block, slot, header } = middleOf(decisions.render(), /^\d+ waiting, \d+ handled$/);
  assert.ok([block, slot, header].some(centred), 'the progress block, its slot or the header centres the progress block');

  const floor = await floorScene(panelCache([inRepository('a', 'merge', 1)]));
  const middle = middleOf(floor.render(), /^Coloured cards need you\.$/);
  const parts = middle.header.kids.filter((kid) => typeof kid !== 'string');
  assert.ok(called(middle.slot, 'flex_none').length > 0 && [parts[0], parts.at(-1)].every((part) => called(part, 'flex_1').length > 0),
    "the Floor's middle slot keeps its size between a left and a right part that grow from the same basis");
});

// new behaviour: each row opens its own Coordinator controls, which still open a Coordinator, and its line wraps on its own row.
test('a dock row opens to its Coordinator controls and draws its whole Coordinator line on its own row', async () => {
  const host = await dockScene();
  const rowLabels = (tree) => dockRowsOf(tree).map(labelOf);
  let tree = host.render();
  assert.deepEqual([dockOpeners(tree, 'a'), dockOpeners(tree, 'b')], [[], []], 'no row shows controls at first');

  await host.click(dockRowOf(tree, 'b'));
  tree = host.render();
  assert.deepEqual(rowLabels(tree), ['a, show Coordinator controls', 'b, hide Coordinator controls'], 'the pressed row reports its state');
  assert.deepEqual(dockOpeners(tree, 'b'), ['Open Claude Code once', 'Open Codex once'], 'the pressed row shows its controls');
  assert.deepEqual(dockOpeners(tree, 'a'), [], 'the other row stays closed');

  await host.click(dockRowOf(tree, 'a'));
  tree = host.render();
  assert.deepEqual(rowLabels(tree), ['a, hide Coordinator controls', 'b, hide Coordinator controls'], 'a second row opens beside the first');
  assert.equal(dockOpeners(tree, 'a').length, 2, 'the second row shows its controls');
  assert.equal(dockOpeners(tree, 'b').length, 2, 'the first row keeps its controls');

  await host.click(dockRowOf(tree, 'b'));
  tree = host.render();
  assert.deepEqual(dockOpeners(tree, 'b'), [], 'the row closes its own controls');
  assert.equal(dockOpeners(tree, 'a').length, 2, 'the other row keeps its controls');

  await host.click(dockRowOf(tree, 'b'));
  tree = host.render();
  const opener = buttonsIn(dockEntryOf(tree, 'b')).find((button) => controlName(button) === 'Open Claude Code once');
  await host.click(opener);
  assert.deepEqual(ran(host), [queueCall('open-coordinator', '/repos/b', 'claude')], 'a control in an opened row still opens a Coordinator');

  // Each whole line sits alone under its row's heading, and no element on the way down to it cuts it short.
  tree = host.render();
  for (const [folder, text] of [['a', 'waiting on you'], ['b', 'No Herdr space for this project']]) {
    const entry = dockEntryOf(tree, folder);
    for (const [why, path] of [['the view', pathTo(tree, text)], ['its row', pathTo(entry, text)]]) {
      assert.deepEqual(path.filter((node) => called(node, 'truncate').length > 0), [], `${folder}: nothing from ${why} down to the Coordinator line truncates it`);
    }
    const below = pathTo(entry, text).slice(1);
    assert.ok(below.length > 0 && below.every((node) => !/need you|Nothing for you/.test(flatText(node))), `${folder}: the line is not on the row of its folder and count`);
  }
});

// new behaviour: the dock heading and its rows meet the 24 by 24 target bar.
test('the dock heading and each dock row are targets at least 24 high', async () => {
  const host = await dockScene();
  let tree = host.render();
  assert.equal(called(dockHeadings(tree)[0], 'min_h').at(-1)?.[0], 24, 'the open heading is 24 high at least');
  for (const row of dockRowsOf(tree)) {
    assert.equal(called(row, 'min_h').at(-1)?.[0], 24, `${labelOf(row)}: the row is 24 high at least`);
  }

  await host.click(dockHeadings(tree)[0]);
  tree = host.render();
  assert.equal(called(dockHeadings(tree)[0], 'min_h').at(-1)?.[0], 24, 'the closed heading is 24 high at least');
});

// The Floor view: the same mod in a tab made with the props `{ view: 'floor' }`. It draws every project's open cards as a
// grid, one row per project and one column per stage. The expected cells, ids, tooltips, roles and lines are written by
// hand from the plan's Stage mapping and Project cell rules for each fixture, never read off the panel. Each board
// carries its folder and each card a null worktree, so no card shows an agent.
const FLOOR = { view: 'floor' };
const FLOOR_ID = 'fabraik-queue-floor-';
const STAGE_NAMES = ['Suggested', 'Ready to build', 'Building', 'Awaiting your yes', 'Merged today'];
const UNREADABLE_ENTRY = 'Board unreadable: its board entry is not one this view can read';
const TILE_ID = /^fabraik-queue-floor-\/repos\/[a-z0-9]+[#@]/;
// A board entry and a card as queue.mjs gives them, with the folder read and no job worktree.
const floorBoard = (folder, fields) => ({ repository: `/repos/${folder}`, folder: `/repos/${folder}`, cards: [], merged: [], ...fields });
const floorCard = (card, title, column, fields) => ({ card, title, column, blockers: [], claim: null, waitsOn: null, worktree: null, ...fields });
// This computer's spaces, their tabs and the panes in them, as Herdr's `spaces()` and `panes()` give them (herdr.d.ts).
const herdrTab = (id, name) => ({
  id, index: 1, name, named: true, active: true, status: null, panes: 1, zoomed: false, settled: false, settled_at: null, changed_at: null, working_since: null,
});
const herdrSpace = (id, folder, tabs) => ({ id, index: 1, name: basename(folder), named: false, folder, machine: null, branch: null, active: false, status: null, tabs });
const SHELL_PROGRAM = { key: 'shell', name: 'zsh', icon: null, tint: false, tile: null, color: null, shell: true, agent: false };
const herdrPane = (pane, tab, status, program = CLAUDE_CODE) => ({
  pane, terminal: `term-${pane}`, tab, title: program.name, cwd: null, branch: null, status, app: program.agent ? 'claude-code' : null, program,
  focused: false, zoomed: false, movable: false,
});
// A local time on a day of November 2026, as the cache writes it.
const localTime = (day, hours, minutes = 0) => new Date(2026, 10, day, hours, minutes).toISOString();
const NOON_12TH = new Date(2026, 10, 12, 12).getTime();

async function floorScene(cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, FLOOR);
  host.setCache(cache);
  await host.panel.load();
  return host;
}

const inColumnOrder = (parts) => parts.sort((first, second) => first.index - second.index);
const floorHeads = (tree) => inColumnOrder(nodesOf(tree, 'table-header').flatMap((header) => nodesOf(header, 'table-head')));
// Each body row of the grid as its cells in column order, and as those cells' strings.
const floorRows = (tree) => nodesOf(tree, 'table-body').flatMap((body) => nodesOf(body, 'table-row'))
  .map((row) => inColumnOrder(nodesOf(row, 'table-cell')));
const floorGrid = (tree) => floorRows(tree).map((cells) => cells.map(strings));
const floorTileFace = (tile) => tile.kids[0];
// The tiles: the elements, outside the table's own parts, whose id names a project's card or merge.
const floorTiles = (tree) => [...walk(tree)].map(([node]) => node)
  .filter((node) => !node.kind.startsWith('table') && TILE_ID.test(node.elementId ?? ''));
const tooltipOf = (node) => called(node, 'tooltip').at(-1)?.[0];

// The elements from `node` down to the one holding `text`, which must be drawn.
function pathTo(node, text) {
  const below = (from) => {
    if (from.kids.includes(text)) return [from];
    for (const kid of from.kids.filter((found) => typeof found !== 'string')) {
      const path = below(kid);
      if (path) return [from, ...path];
    }
    return null;
  };
  const path = below(node);
  assert.ok(path, `${text} is drawn`);
  return path;
}

// The colour and the size `text` is drawn in: the innermost of each set on the path from `node` to the element holding it.
const colourOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'text_color')).at(-1)?.[0];
const sizeOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'text_size')).at(-1)?.[0];

function floorStageBoards() {
  return [
    floorBoard('a', {
      cards: [
        floorCard(1, 'Proposed: Add a thing', 'Backlog', { waitsOn: 'suggested' }),
        floorCard(2, 'Build it', 'Ready', { blockers: [1] }),
        floorCard(3, 'Running', 'In progress', { waitsOn: 'usage-limit' }),
        floorCard(4, 'Merging one', 'In review'),
        floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }),
        floorCard(6, 'Later', 'Backlog'),
        floorCard(7, 'Unsorted', null),
        floorCard(8, 'Ready two', 'Ready'),
        floorCard(9, 'Asked', 'In progress', { blockers: [2, 3], waitsOn: 'question' }),
      ],
      merged: [
        { sha: 'm2', at: localTime(12, 0, 1), subject: 'Merged one (#10)' },
        { sha: 'm1', at: localTime(11, 23, 59), subject: 'Old one (#11)' },
      ],
    }),
    floorBoard('b', { cards: [floorCard(4, 'Keyed', 'Ready', { blockers: [2] })] }),
  ];
}

const staleFloorCache = () => ({
  ...panelCache([]),
  refreshedAt: localTime(11, 12),
  boards: [floorBoard('k', { merged: [{ sha: 'k1', at: localTime(11, 8), subject: 'Merged yesterday (#3)' }] })],
});

test('the Floor places every card of every project in the cell of its stage', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene({ ...panelCache([]), boards: floorStageBoards() });
  const tree = host.render();
  assert.deepEqual(floorGrid(tree), [
    [
      ['a', '4 need you', 'Open board →'],
      ['Suggested card', '#1', 'Add a thing'],
      ['#2', 'Build it', 'Blocked: waits for 1', '#8', 'Ready two'],
      ['Stopped at a usage limit', '#3', 'Running', '#4', 'Merging one', 'Merging', 'Blocking question', '#9', 'Asked', 'Blocked: waits for 2, 3'],
      ['Merge awaiting your yes', '#5', 'Ship it'],
      ['New', '00:01', 'Merged one (#10)'],
    ],
    [['b', 'Nothing for you', 'Open board →'], [], ['#4', 'Keyed', 'Blocked: waits for 2'], [], [], []],
  ], "each card in its project's row and its stage's cell in board order; Backlog, a null column and yesterday's merge are not drawn");

  const tiles = floorTiles(tree);
  const ids = ['/repos/a#1', '/repos/a#2', '/repos/a#8', '/repos/a#3', '/repos/a#4', '/repos/a#9', '/repos/a#5', '/repos/a@m2', '/repos/b#4'];
  assert.deepEqual(tiles.map((tile) => tile.elementId).sort(), ids.map((id) => `${FLOOR_ID}${id}`).sort(), 'every tile has its id, once');
  const tileOf = (id) => tiles.find((tile) => tile.elementId === `${FLOOR_ID}${id}`);
  for (const [id, tooltip] of [
    ['/repos/a#1', '#1 Add a thing'],
    ['/repos/a#2', '#2 Build it. Blocked: waits for 1'],
    ['/repos/a#9', '#9 Asked. Blocked: waits for 2, 3'],
    ['/repos/a@m2', '00:01 Merged one (#10)'],
  ]) {
    assert.equal(tooltipOf(tileOf(id)), tooltip, `${id} carries its tooltip`);
  }
  const [projectA] = floorRows(tree)[0];
  assert.ok([...walk(projectA)].some(([node]) => tooltipOf(node) === 'a'), "the project's name carries its full name as a tooltip");
  const lit = { '/repos/a#1': 'accent', '/repos/a#3': 'working', '/repos/a#9': 'ansi5', '/repos/a#5': 'ansi2' };
  for (const tile of tiles) {
    const role = lit[tile.elementId.slice(FLOOR_ID.length)];
    assert.deepEqual([called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]], role ? [role, `${role}14`] : ['border', 'raised'],
      `${tile.elementId} is ${role ? `lit in ${role}` : 'plain'}`);
  }

  const tables = nodesOf(tree, 'table');
  assert.equal(tables.length, 1, 'the Floor is one table');
  assert.equal(labelOf(tables[0]), 'Floor', 'the table root is named Floor');
  const heads = floorHeads(tree);
  assert.deepEqual(heads.map((head) => head.index), [1, 2, 3, 4, 5, 6], 'six header columns');
  assert.equal(labelOf(heads[0]), 'Project', 'column 1 is labelled Project');
  assert.deepEqual(heads.slice(1).map((head) => strings(head)[0]), STAGE_NAMES.map((name) => name.toUpperCase()),
    'columns 2 to 6 hold the five stage names');
  assert.deepEqual(buttonsIn(tree).map((button) => button.elementId).sort(),
    [...ids.map((id) => `${FLOOR_ID}${id}`), `${FLOOR_ID}open-0`, `${FLOOR_ID}open-1`, 'fabraik-queue-view-refresh',
      ...['decisions', 'floor', 'board', 'settings'].map((view) => `fabraik-queue-view-tab-${view}`)].sort(),
    "the Floor's buttons are exactly its card and merged tiles, each project's Open board control and its header's tabs and Refresh");
  assert.equal(tileOf('/repos/a@m2').kind, 'button', 'a merged tile is a button');
  assert.deepEqual([...walk(tree)].filter(([node]) => node.keyDown).map(([node]) => node), [tree], "the Floor's one key handler is its root's");
  assert.deepEqual(host.runs, [], 'the Floor runs no Herdr command');
  assert.deepEqual(host.calls, [], 'the Floor runs no queue command');
});

test('Floor stage chips count the displayed tiles and expose incomplete reads', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = floorStageBoards();
  const stageChips = (tree) => floorHeads(tree).slice(1).map((head) => strings(head).slice(1));

  const complete = await floorScene({ ...panelCache([]), boards });
  assert.deepEqual(stageChips(complete.render()), [1, 3, 3, 1, 1].map((count) => [String(count)]),
    'the five stage headings show the hand-counted totals from both projects');

  const unread = await floorScene({
    ...panelCache([]),
    boards: [boards[0], { repository: '/repos/b', folder: '/repos/b', unreadable: 'the board read failed' }],
  });
  const unreadTree = unread.render();
  assert.ok(floorGrid(unreadTree)[1].flat().includes('Board unreadable: the board read failed'),
    'the second project names its board read failure');
  assert.deepEqual(stageChips(unreadTree), [[], [], [], [], []], 'an unread project leaves all five stage totals unknown');

  const malformed = await floorScene({ ...panelCache([]), boards: [...boards, null] });
  const malformedTree = malformed.render();
  assert.ok(strings(malformedTree).includes('Problem: board entry 3 is not one this view can read'),
    'the unreadable entry is named');
  assert.deepEqual(stageChips(malformedTree), [[], [], [], [], []], 'an unreadable entry leaves all five stage totals unknown');

  const stale = await floorScene(staleFloorCache());
  const staleTree = stale.render();
  assert.ok(floorGrid(staleTree)[0][5].includes('Not read today'), 'the merge cell names the stale read');
  assert.deepEqual(stageChips(staleTree).slice(0, 4), [['0'], ['0'], ['0'], ['0']], 'the four known empty stages show zero');
  assert.deepEqual(stageChips(staleTree).at(-1), [], 'the Merged today heading omits the stale total');
});

// The sheet tests' expectations are written by hand from the plan's S4 section and card #668's AC 2: a card tile opens
// a dialog named "<folder> card <ref>" over a chrome shade at a 99 alpha; Esc, Close and a press outside close it, and
// focus goes back to the opening tile, or to the Floor where that tile is no longer drawn.
const SHEET_ID = `${FLOOR_ID}sheet`;
const SHEET_CLOSE_ID = `${FLOOR_ID}sheet-close`;
const SHEET_PANEL_ID = `${FLOOR_ID}sheet-panel`;
const SHEET_SHOTS_ID = `${FLOOR_ID}sheet-shots`;
const SHEET_CARDS = [floorCard(2, 'Build it', 'Ready'), floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })];
const sheetCache = (cards) => ({ ...panelCache([]), boards: [floorBoard('a', { cards, merged: [{ sha: 'm2', at: localTime(12, 0, 1), subject: 'Merged one (#10)' }] })] });
const nodeWithId = (tree, id) => [...walk(tree)].map(([node]) => node).find((node) => node.elementId === id);
const cardTileOf = (tree, card) => floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}/repos/a#${card}`);
const hasShade = (tree) => [...walk(tree)].some(([node]) => called(node, 'bg').some(([colour]) => colour === 'chromea6'));
const trackedFocused = (node) => called(node, 'track_focus').at(-1)?.[0]?.is_focused() === true;
const onlyRefreshes = (host) => ran(host).every(({ args }) => args[1] === 'refresh');
const pressOutsideSheet = (host) => host.task((cx) => {
  const outside = handlerOf(nodeWithId(host.render(), SHEET_ID), 'on_mouse_down_out');
  assert.ok(outside, 'the sheet takes a press outside it');
  outside({ button: 'left', click_count: 1, position: { x: 0, y: 0 } }, cx);
});

test('a Floor card is a button that opens its sheet over a shade', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  const tree = host.render();
  const sheet = nodeWithId(tree, SHEET_ID);
  assert.ok(sheet, 'a click on a card tile draws its sheet');
  assert.equal(called(sheet, 'role').at(-1)?.[0], 'dialog', 'the sheet is a dialog');
  assert.equal(labelOf(sheet), 'a card #2', 'the sheet is named by its folder and card');
  assert.ok(hasShade(tree), 'a chrome shade at a 99 alpha is drawn behind the sheet');
  assert.ok(trackedFocused(sheet), 'focus moves into the sheet');
  assert.equal(called(sheet, 'bg').length, 0, 'the clipping sheet itself has no fill');
  assert.equal(lastCall(nodeWithId(tree, SHEET_BODY_ID), 'bg'), 'canvas', 'the sheet body fill is canvas');
  const cardTiles = floorTiles(tree).filter((tile) => tile.elementId.includes('#'));
  assert.equal(cardTiles.length, 2, 'both card tiles are drawn');
  for (const tile of cardTiles) {
    assert.equal(tile.click, null, `${tile.elementId} takes no press while the sheet is open`);
    assert.equal(called(tile, 'tab_stop').at(-1)?.[0], false, `${tile.elementId} is no tab stop while the sheet is open`);
  }
  assert.ok(called(cardTileOf(tree, 2), 'track_focus').at(-1)?.[0], 'the opening tile tracks a handle');
  assert.deepEqual(host.runs, [], 'opening runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'opening runs no queue command but a refresh');
});

test('Esc, Close and a press outside each close the Floor sheet and give focus back to the card that opened it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  const closers = /** @type {[string, () => unknown][]} */ ([
    ['Esc', () => host.press('escape')],
    ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))],
    ['a press outside', () => pressOutsideSheet(host)],
  ]);
  for (const [name, close] of closers) {
    await host.click(cardTileOf(host.render(), 2));
    await host.press('c');
    assert.ok(nodeWithId(host.render(), SHEET_ID), `before ${name}, c leaves the sheet open`);
    await close();
    const tree = host.render();
    assert.equal(nodeWithId(tree, SHEET_ID), undefined, `${name} closes the sheet`);
    assert.ok(!hasShade(tree), `${name} removes the shade`);
    assert.ok(trackedFocused(cardTileOf(tree, 2)), `${name} gives focus back to the card that opened the sheet`);
  }
  assert.deepEqual(host.runs, [], 'the sheet runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'the sheet runs no queue command but a refresh');
});

test('a Floor sheet whose card is no longer drawn gives focus back to the Floor when it closes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  host.setCache(sheetCache(SHEET_CARDS.filter((card) => card.card !== 2)));
  await host.panel.load();
  await host.press('escape');
  assert.ok(trackedFocused(host.render()), 'the handle the Floor page tracks is focused');
});

// The sheet's content tests: every expected line is written by hand from the plan's S6 "Lines" list for each fixture,
// never read off the panel, and each is read from the sheet's own strings. Opening a sheet clicks its card's tile.
const sheetKey = (card, project = 'a') => `/repos/${project}#${card}`;
const sheetTileOf = (host, key) => floorTiles(host.render()).find((tile) => tile.elementId === `${FLOOR_ID}${key}`);
const sheetLines = (host) => strings(nodeWithId(host.render(), SHEET_ID));
const putAside = (host, card) => itemButtons(host.render(), keyOf(card)).filter((button) => nameOf(button) === 'Put aside');

function assertLines(shown, expected, absent, why) {
  for (const line of expected) assert.ok(shown.includes(line), `${why}: ${line} is drawn: ${shown.join(' | ')}`);
  for (const line of absent) assert.ok(!shown.includes(line), `${why}: ${line} is not drawn: ${shown.join(' | ')}`);
}

// existing behaviour: a view reads when a press, a card sheet or Read it in Decisions asks, however young and clean the saved read.
test('a Refresh press, a card sheet opening and Read it in Decisions each run a read even over a young clean snapshot', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const young = () => ({ ...panelCache([]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })] })], readStartedAt: new Date(Date.now() - 1000).toISOString() });
  const refreshes = (host) => commandsRun(host).filter((command) => command === 'refresh');

  const pressed = await floorScene(young());
  await pressed.click(named(pressed.render(), 'Refresh'));
  assert.deepEqual(refreshes(pressed), ['refresh'], 'a Refresh press runs one refresh');

  const opened = await floorScene(young());
  await opened.click(sheetTileOf(opened, sheetKey(5)));
  assert.deepEqual(refreshes(opened), ['refresh'], "a card's sheet opening runs one refresh");

  const deliver = waitingMenu(1, { version: DELIVER_VERSION });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [deliver], problems: [] }), cache: null });
  await inbox.click(buttonOf(inbox.render(), deliver.key, READ_IN_DECISIONS));
  assert.equal(inbox.overlays.length, 1, 'Read it in Decisions opens the view');
  const decisions = await loadPanel(OK, inbox.overlays[0].props, { lifecycle: true });
  decisions.setCache(young());
  await decisions.started();
  assert.deepEqual(refreshes(decisions), ['refresh'], 'the view Read it in Decisions opens runs one refresh');
});

// new behaviour: a view reuses a clean read begun under 30 seconds ago, and a Board so opened still reads its merge
// reports. Expectations from card #327's narrowed criterion 2, "reuses a clean snapshot whose read began under 30 seconds
// ago and shows its read time".
test('a view opening within 30 seconds of a clean read draws it with its read time and reads nothing, and a Board so opened still reads its merge reports', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const sha = 'a'.repeat(40);
  const merged = [{ sha, at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  const read = (age) => readOfAge(age, { boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })], merged })] });
  for (const view of LIFECYCLE_VIEWS) {
    const young = await loadPanel(OK, view.props, { lifecycle: true });
    young.setCache(read(29_999));
    await young.started();
    assert.equal(refreshesOf(young).length, 0, `${view.name}: a clean read begun 29 999 ms ago is drawn and nothing is read`);
    assert.ok([...walk(young.render())].some(([node]) => flatText(node) === 'Read at 12:00'), `${view.name}: the read time is drawn`);
    if (view.props.view === 'board') {
      assert.deepEqual(ran(young).filter(({ args }) => args[1] === 'report'), [queueCall('report', `/repos/a@${sha}`)], `${view.name}: its merge's report is read`);
    }
    const old = await loadPanel(OK, view.props, { lifecycle: true });
    old.setCache(read(30_000));
    await old.started();
    assert.equal(refreshesOf(old).length, 1, `${view.name}: a clean read begun 30 000 ms ago is read again`);
  }
});

// new behaviour: only a read with nothing unread, repeated or failed since is reused, and any order not read is unread.
// Expectations from card #327's narrowed criterion 2, "a snapshot with any problem is
// never treated as clean", and the plan's clean-read rules.
test('a read with any problem, unread or repeated part, malformed boards, a recorded failure, or no trusted start is read again on opening', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const BOARD_A = { view: 'board', repository: '/repos/a' };
  const ready = (orders) => orders.map((order, index) => boardCard(index + 4, `Work ${index + 1}`, 'Ready', order));
  const building = () => floorCard(5, 'Ship it', 'In progress', { order: 1 });
  const withBoard = (fields) => readOfAge(1000, { boards: [floorBoard('a', { cards: [building()], ...fields })] });
  const withCard = (fields) => withBoard({ cards: [floorCard(5, 'Ship it', 'In progress', { order: 1, ...fields })] });
  const ORDER_UNREAD = 'the order file was not readable';
  const { worktree, ...unmatched } = building();
  const { merged, ...unmerged } = floorBoard('a', { cards: [building()] });
  for (const [why, cache, reads, unreadable = false] of [
    ['nothing unread', withBoard({}), 0],
    ['a problem line', readOfAge(1000, { problems: ['the machine record is unreadable'] }), 1],
    ['a machine-wide problem alone', readOfAge(1000, { machineProblems: ['Machine record unreadable'] }), 1],
    ['a problem entry with no repository', readOfAge(1000, { items: [{ category: 'problem', problem: 'Collector failed' }] }), 1, true],
    ['a digest it could not read', readOfAge(1000, { digestUnread: ['/repos/a'] }), 1],
    ['boards that are not a list', readOfAge(1000, { boards: {} }), 1],
    ['an unreadable board', withBoard({ unreadable: 'the board read failed' }), 1],
    ['a repeated card', withBoard({ cards: [floorCard(1, 'Twice', 'Ready', { order: 1 }), floorCard(1, 'Twice', 'Ready', { order: 2 })] }), 1],
    ['Ready orders that skip a place where cards take places', withBoard({ cards: ready([1, 3]), places: true }), 1],
    ['Ready orders that skip a place from a reader that writes no places', withBoard({ cards: ready([1, 3]) }), 1],
    ['Ready orders that skip a place where cards take no places', withBoard({ cards: ready([1, 3]), places: false }), 1],
    ['an order it could not read where cards take places', withBoard({ cards: ready([1, 2]), places: true, orderUnread: ORDER_UNREAD }), 1],
    ['an order it could not read where cards take no places', withBoard({ cards: ready([1, 2]), places: false, orderUnread: ORDER_UNREAD }), 1],
    ['a card outcome it could not read', withCard({ outcome: { unread: 'a code fence is left open' } }), 1],
    ['a card it could not read', withCard({ unread: 'its labels are not text' }), 1],
    ['a Show me first marker it could not read', withCard({ showFirst: { unread: 'its labels are not text' } }), 1],
    ['a card with no worktree field', withBoard({ cards: [unmatched] }), 1],
    ['a card in a column the Board does not draw', withBoard({ cards: [floorCard(5, 'Ship it', 'Elsewhere', { order: 1 })] }), 1],
    ['waits it could not read', withBoard({ waitsOnUnread: ['approvals'] }), 1],
    ['a merge entry that is not a merge', withBoard({ merged: [{ sha: 'a'.repeat(40) }] }), 1],
    ['no merges in the read', readOfAge(1000, { boards: [unmerged] }), 1],
    ['two boards for one project', readOfAge(1000, { boards: [floorBoard('a', { cards: [building()] }), floorBoard('a')] }), 1],
    ['a waiting key repeated in its items', readOfAge(1000, { items: [queueItem('merge', 5), queueItem('merge', 5)] }), 1],
    ['a board that takes moves with no Coordinator setting', withBoard({ moves: true }), 1],
    ['a board problem line', withBoard({ problems: ['x'] }), 1],
    ['a recorded failed read', readOfAge(1000, { failedRead: 'x' }), 1],
    ['a recorded failed read that is not text', readOfAge(1000, { failedRead: 5 }), 1, true],
    ['a read identifier that is not text', readOfAge(1000, { readId: 5 }), 1, true],
    ['no read start', readOfAge(null), 1],
    ['a read start later than now', readOfAge(-1000), 1],
  ]) {
    const host = await loadPanel(OK, BOARD_A, { lifecycle: true });
    host.setCache(cache);
    await host.started();
    assert.equal(refreshesOf(host).length, reads, `a young read with ${why}: ${reads} read as the view opens`);
    if (unreadable) {
      assert.ok(strings(host.render()).some((line) => line.startsWith('Queue cache unreadable')), `a young read with ${why}: the view says the saved queue is unreadable`);
    }
  }
});

// new behaviour: a card sheet or a Board write is confirmed only by a read begun after it, or by its own read begun in the
// same millisecond, which the read identifier its refresh printed names; a read that began beside it, or another view's
// read saved last, confirms nothing. Expectations from card #327's narrowed criterion 2, "card sheets and post-write
// confirmations still take a fresh read", and the plan's `load()` and `readLine` rules.
test('a sheet opened or a Board write made during or beside a read is confirmed only by a read begun after it or by its own read, and says so if that read fails', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = new Date(NOON_12TH).toISOString();
  const CAUSE = 'the tracker could not be reached';
  const reading = "Reading this card's current state. Until that read lands, this is the earlier read.";
  const BOARD_A = { view: 'board', repository: '/repos/a' };
  const earlier = (fields) => ({
    ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })], ...fields,
  });
  const drawn = ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
  const assertOff = (tree, off, why) => {
    for (const name of drawn) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
  };
  const shows = (host, line) => strings(host.render()).includes(line);
  // A view whose opening read the test holds as read 1.
  const heldScene = async (props, cache) => {
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((written) => host.setCache(written));
    host = await loadPanel((program, args) => reads.exec(program, args), props, { lifecycle: true });
    host.setCache(cache);
    const tasks = [host.started()];
    await reads.reached(1);
    return { host, reads, tasks };
  };

  // (a) Read 1 is held as the sheet opens or the write ends, and lands begun in that same millisecond: it began first.
  const floor = await heldScene(FLOOR, earlier());
  floor.tasks.push(floor.host.click(sheetTileOf(floor.host, sheetKey(5))));
  await nextTurn();
  floor.reads.release(1, earlier({ readStartedAt: at }));
  await nextTurn();
  assertLines(sheetLines(floor.host), [reading, 'Awaiting your yes'], [], '(a) Floor: read 1, begun in the millisecond the sheet opened, leaves the sheet reading');
  await floor.reads.reached(2);
  floor.reads.release(2, earlier({ readStartedAt: at }));
  await Promise.all(floor.tasks);

  const board = await heldScene(BOARD_A, moveCache());
  board.tasks.push(board.host.click(named(board.host.render(), 'Move card 1 to Ready')));
  await nextTurn();
  assert.ok(shows(board.host, MOVED_TO_READY), "(a) Board: the write's receipt shows");
  board.reads.release(1, { ...moveCache(), readStartedAt: at });
  await nextTurn();
  assert.ok(shows(board.host, MOVED_TO_READY), "(a) Board: read 1, begun in the millisecond the write ended, keeps the receipt");
  assertOff(board.host.render(), true, '(a) Board: with the receipt');
  await board.reads.reached(2);
  board.reads.release(2, { ...moveCache(), readStartedAt: at });
  await Promise.all(board.tasks);

  // (b) Each refresh saves this view's read, `own`, then another view's read begun in the same millisecond replaces it,
  // and the refresh prints `own`.
  const replacedBy = (scene, own) => (/** @type {string} */ _program, /** @type {string[]} */ args) => {
    if (args[1] !== 'refresh') return OK;
    const begun = new Date().toISOString();
    scene.host.setCache({ ...scene.read, readStartedAt: begun, readId: own });
    scene.host.setCache({ ...scene.read, readStartedAt: begun, readId: 'other' });
    return { ...OK, stdout: `${own}\n` };
  };
  const sheetScene = { read: earlier(), host: /** @type {PanelHost} */ (null) };
  sheetScene.host = await loadPanel(replacedBy(sheetScene, 'own'), FLOOR, { lifecycle: true });
  sheetScene.host.setCache(earlier());
  await sheetScene.host.started();
  await sheetScene.host.click(sheetTileOf(sheetScene.host, sheetKey(5)));
  assert.ok(sheetLines(sheetScene.host).includes('Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read.'),
    `(b) Floor: another view's read saved last says so: ${sheetLines(sheetScene.host).join(' | ')}`);

  const writeScene = { read: moveCache(), host: /** @type {PanelHost} */ (null) };
  let stub = replacedBy(writeScene, 'own');
  writeScene.host = await loadPanel((program, args) => stub(program, args), BOARD_A, { lifecycle: true });
  writeScene.host.setCache(moveCache());
  await writeScene.host.started();
  const opened = refreshesOf(writeScene.host).length;
  await writeScene.host.click(named(writeScene.host.render(), 'Move card 1 to Ready'));
  for (let turns = 0; readHeader(writeScene.host.render()).before[0] === 'Reading'; turns += 1) {
    assert.ok(turns < 100, "(b) Board: the write's read never landed");
    await nextTurn();
  }
  assert.equal(refreshesOf(writeScene.host).length - opened, 1, "(b) Board: the write's own read ran and landed");
  assert.ok(shows(writeScene.host, MOVED_TO_READY), "(b) Board: another view's read saved last keeps the receipt");
  assertOff(writeScene.host.render(), true, "(b) Board: another view's read saved last");
  stub = (_program, args) => {
    if (args[1] !== 'refresh') return OK;
    writeScene.host.setCache({ ...moveCache(), readStartedAt: new Date().toISOString(), readId: 'own-2' });
    return { ...OK, stdout: 'own-2\n' };
  };
  await nextTurn();
  await writeScene.host.click(refreshControl(writeScene.host.render()));
  assert.ok(!shows(writeScene.host, MOVED_TO_READY), "(b) Board: a Refresh whose own read is saved clears the receipt");
  assertOff(writeScene.host.render(), false, '(b) Board: once its own read landed');

  // (c) Read 1 fails while the write's read is queued, then the write's own read fails.
  const failing = await heldScene(BOARD_A, moveCache());
  failing.tasks.push(failing.host.click(named(failing.host.render(), 'Move card 1 to Ready')));
  await nextTurn();
  failing.reads.fail(1, CAUSE);
  await nextTurn();
  assert.ok(shows(failing.host, MOVED_TO_READY), "(c) Board: read 1 fails while the write's read is queued, and the receipt stays");
  await failing.reads.reached(2);
  failing.reads.fail(2, CAUSE);
  await nextTurn();
  assert.ok(!shows(failing.host, MOVED_TO_READY), "(c) Board: the write's own read fails, and the receipt clears");
  assert.ok(shows(failing.host, `Refresh failed: ${CAUSE}`), `(c) Board: the failure shows: ${strings(failing.host.render()).join(' | ')}`);
  await Promise.all(failing.tasks);
});

// new behaviour: every view's header shows a running, queued or failed read beside its read time, and a failure stays
// until a read succeeds, also in a view opened over a failure the saved queue recorded. Expectations from card #327's
// narrowed criteria 1 and 3, "clear active and failed states" and "a failed read stays visible until a read succeeds,
// also in a view opened during the retry", and the plan's Visual direction, drawn on the graphite scene.
test('every view shows a running, queued or failed read beside the read time and keeps Refresh failed until a read succeeds, also when it opens over a recorded failure or meets a host rejection', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const STAMP = 'Read at 12:00';
  const CAUSE = 'the tracker could not be reached';
  const REJECTION = 'spawn node ENOENT';
  const shades = MOCKUP_SHADES.graphite;
  const RUNNING = { icon: shades.working, label: 'Refresh, reading now' };
  const QUEUED = { icon: shades.working, label: 'Refresh, one more read queued' };
  const FAILED = { icon: shades.blocked, label: 'Refresh, the last read failed' };
  const IDLE = { icon: MOCKUP.graphite.muted, label: 'Refresh' };
  const assertHeader = (view, before, state, failure, why) => {
    const tree = view.render();
    const header = readHeader(tree);
    assert.deepEqual(header.before, before, `${why}: the texts before Refresh`);
    if (before.length > 0 && before[0] !== STAMP) assert.equal(colourOf(header.row, before[0]), shades.working, `${why}: ${before[0]} is in working's text shade`);
    assert.deepEqual({ icon: header.icon, label: header.label }, state, `${why}: the Refresh icon's colour and label`);
    assert.equal(header.off, false, `${why}: Refresh is on`);
    assert.deepEqual(strings(tree).filter((line) => line.startsWith('Refresh failed: ')), failure === null ? [] : [`Refresh failed: ${failure}`],
      `${why}: the Refresh failed line`);
  };
  for (const view of LIFECYCLE_VIEWS) {
    let rejecting = false;
    /** @type {PanelHost} */
    let host;
    const reads = heldReads((cache) => host.setCache(cache));
    host = await loadPanel((program, args) => {
      if (rejecting && args[1] === 'refresh') throw new Error(REJECTION);
      return reads.exec(program, args);
    }, view.props, { lifecycle: true });
    Object.assign(host, GRAPHITE_SCENE);
    host.setCache(readOfAge(null));
    const tasks = [host.started()];
    await reads.reached(1);
    assertHeader(host, ['Reading', STAMP], RUNNING, null, `${view.name}, running`);
    tasks.push(host.click(refreshControl(host.render())));
    assertHeader(host, ['Reading, one more queued', STAMP], QUEUED, null, `${view.name}, one more queued`);
    reads.release(1, readOfAge(0));
    await nextTurn();
    await reads.reached(2);
    assertHeader(host, ['Reading', STAMP], RUNNING, null, `${view.name}, the queued read running`);
    reads.fail(2, CAUSE);
    await nextTurn();
    assertHeader(host, [STAMP], FAILED, CAUSE, `${view.name}, its own read failed`);
    await Promise.all(tasks);
    rejecting = true;
    await host.click(refreshControl(host.render()));
    assertHeader(host, [STAMP], FAILED, REJECTION, `${view.name}, Herdr rejected the refresh`);

    // A view opened over a failure the saved queue recorded shows it while its own read runs, until that read lands.
    /** @type {PanelHost} */
    let opened;
    const openedReads = heldReads((cache) => opened.setCache(cache));
    opened = await loadPanel((program, args) => openedReads.exec(program, args), view.props, { lifecycle: true });
    Object.assign(opened, GRAPHITE_SCENE);
    opened.setCache(readOfAge(1000, { failedRead: CAUSE }));
    const opening = opened.started();
    await openedReads.reached(1);
    assertHeader(opened, ['Reading', STAMP], RUNNING, CAUSE, `${view.name}, opened over a recorded failure, its read running`);
    openedReads.release(1, readOfAge(0));
    await opening;
    assertHeader(opened, [STAMP], IDLE, null, `${view.name}, opened over a recorded failure, its read landed`);
  }
});

// new behaviour: a view's loads of the saved queue can end out of order, and the one begun last is the one drawn.
// Expectation from the plan's `load()` rule: a load begun before a later one assigns nothing once that later one began.
test('a load begun before a later one never replaces what the later one drew', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {PanelHost} */
  let host;
  const reads = heldReads((cache) => host.setCache(cache));
  host = await loadPanel((program, args) => reads.exec(program, args), DECISIONS, { lifecycle: true });
  // The opening load's cache gate: a thenable that records the load reached it and holds that load until `openLoad` runs.
  let gateReached = false;
  let openLoad = () => {};
  host.cacheGate = { then: (resolve) => { gateReached = true; openLoad = () => resolve(undefined); } };
  host.setCache(readOfAge(null, { items: [queueItem('merge', 5)] }));
  const tasks = [host.started()];
  for (let turns = 0; !gateReached; turns += 1) {
    assert.ok(turns < 100, 'the opening load never read the saved queue');
    await nextTurn();
  }
  host.cacheGate = null;
  // A read with no trusted start, which an opening never reuses.
  const later = readOfAge(null, { items: [queueItem('merge', 6)] });
  host.setCache(later);
  tasks.push(host.click(refreshControl(host.render())));
  await reads.reached(1);
  reads.release(1, later);
  await nextTurn();
  assert.ok(hasCard(host.render(), 6), 'the load after the Refresh draws card 6');
  openLoad();
  await nextTurn();
  assert.equal(refreshesOf(host).length, 1, "the press's read, ended before the opening load, answers the opening, which starts no read of its own");
  const tree = host.render();
  assert.ok(hasCard(tree, 6) && !hasCard(tree, 5), 'the opening load, ending last, leaves the later load drawn and not the old card 5');
  await Promise.all(tasks);
});

test('ANTI-REGRESSION: a question names its holding computer when readable and routes its answer to chat', async () => {
  const views = {
    'the Decisions view': async (item) => {
      const panel = await loadPanel(OK);
      await panel.click(named(panel.render(), 'Decisions'));
      const host = await loadPanel(OK, panel.overlays[0].props);
      await reload(host, [item]);
      return host.render();
    },
    'the Floor side sheet': async (item) => {
      const host = await floorScene({ ...panelCache([item]), boards: [floorBoard('a', { cards: [floorCard(item.card, 'Held card', 'In progress')] })] });
      await host.click(sheetTileOf(host, sheetKey(item.card)));
      return nodeWithId(host.render(), SHEET_ID);
    },
  };
  const holder = 'machine-b';
  const sentences = new Set([
    heldLine(holder),
    HELD_UNREAD_LINE,
    `This question is held by the lead on ${holder}, so it is answered in chat, not here.`,
    'The computer whose lead holds this question could not be read, so it is answered in chat, not here.',
  ]);
  const questionLines = (tree) => strings(tree).filter((line) => sentences.has(line));
  for (const [view, render] of Object.entries(views)) {
    for (const [why, fields, line] of [
      ['waiting on another computer', { heldOn: holder }, heldLine(holder)],
      ['whose holding computer was not read', undefined, HELD_UNREAD_LINE],
      ['whose saved computer name is blank', { heldOn: '   ' }, HELD_UNREAD_LINE],
      ['whose saved computer name is not text', { heldOn: {} }, HELD_UNREAD_LINE],
    ]) {
      const tree = await render(queueItem('question', 7, fields));
      assert.deepEqual(questionLines(tree), [line], `a question ${why}, in ${view}`);
      assert.deepEqual(nodesOf(tree, 'input'), [], `a question ${why} is answered in chat, in ${view}`);
    }
    const answerable = await render(queueItem('question', 6, { answerable: true, heldOn: holder }));
    assert.deepEqual(questionLines(answerable), [], `a legacy answerable question, in ${view}`);
    assert.deepEqual(nodesOf(answerable, 'input').map((box) => box.state.placeholder), ['Your answer for a'],
      `the legacy answer box, in ${view}`);
    assert.ok(buttonsIn(answerable).some((button) => labelOf(button) === sendName(6)), `Send answer, in ${view}`);
  }
});

test('a Floor sheet shows its card outcome, stage, blockers, lead, agent and what it waits on from the latest read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = [
    floorBoard('a', {
      cards: [
        floorCard(2, 'Build it', 'Ready', { blockers: [1], outcome: { text: 'Show the sheet.', more: true } }),
        floorCard(3, 'Review it', 'In review', { claim: { machine: 'omarchy', runtime: 'Codex' }, outcome: null }),
        floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge', outcome: { unread: 'a code fence is left open' } }),
        floorCard(9, 'Plain card', 'In progress'),
        floorCard(4, 'Unsure', 'Ready', { unread: 'comments unavailable' }),
      ],
    }),
    floorBoard('b', { waitsOnUnread: ['worktrees'], cards: [floorCard(7, 'Partly read', 'In progress', { worktree: undefined })] }),
  ];
  const host = await floorScene({ ...panelCache([queueItem('merge', 5)]), boards });
  const predates = "Outcome not read: this project's queue reader predates it";
  for (const { key, lines, absent = [] } of [
    { key: sheetKey(2), lines: ['Build it', 'Show the sheet.', 'The card text goes on past this paragraph.', 'Ready to build', 'Blocked: waits for 1',
      'No Herdr space for this project', 'Not claimed', 'Nothing here waits on you'], absent: [predates] },
    { key: sheetKey(3), lines: ['Review it', 'No What to build section in the card text', 'Building, merging', 'No open blockers',
      'No Herdr space for this project', 'Claimed on omarchy in Codex', 'Nothing here waits on you'], absent: [predates, 'Not claimed'] },
    { key: sheetKey(5), lines: ['Ship it', 'Outcome not read: a code fence is left open', 'Awaiting your yes', 'No open blockers',
      'No Herdr space for this project', 'Not claimed', 'Merge awaiting your yes'], absent: ['Nothing here waits on you'] },
    { key: sheetKey(9), lines: ['Plain card', predates, 'Building', 'No open blockers', 'No Herdr space for this project', 'Not claimed', 'Nothing here waits on you'] },
    { key: sheetKey(4), lines: ['Unsure', 'Details not read: comments unavailable', 'Ready to build', 'No open blockers', 'No Herdr space for this project'],
      absent: [predates, 'Not claimed', 'Nothing here waits on you'] },
    { key: sheetKey(7, 'b'), lines: ['Partly read', 'Building', 'What cards wait on not read: worktrees', 'Agent not matched: the worktree list was not read'],
      absent: ['Nothing here waits on you'] },
  ]) {
    await host.click(sheetTileOf(host, key));
    assertLines(sheetLines(host), lines, absent, key);
    if (key === sheetKey(5)) buttonOf(host.render(), keyOf(5), 'Put aside');
    await host.press('escape');
  }

  const worktree = worktreeIn('a', 6);
  const working = await agentScene([floorBoard('a', { cards: [floorCard(6, 'Building card', 'In progress', { worktree })] })],
    [agentTerminal('t1', { live: worktree, state: 'working' })]);
  await working.click(sheetTileOf(working, sheetKey(6)));
  assertLines(sheetLines(working), ['Building card', 'Building', 'Claude: Building now', 'Nothing here waits on you'], ['Not claimed'], 'card 6');
});

test('a Floor sheet follows its card to the latest read and names a card that left the Floor or the board', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const read = (cards, items = [], fields) => ({ ...panelCache(items), boards: [floorBoard('a', { cards, ...fields })] });
  const host = await floorScene(read([floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })], [queueItem('merge', 5)]));
  await host.click(sheetTileOf(host, sheetKey(5)));
  assertLines(sheetLines(host), ['Awaiting your yes', 'Merge awaiting your yes'], ['Nothing here waits on you'], 'at the opening read');
  assert.equal(putAside(host, 5).length, 1, 'at the opening read the sheet draws Put aside');

  const hasStage = () => sheetLines(host).includes('Stage');
  host.setCache(read([floorCard(5, 'Ship it', 'In progress')]));
  await host.panel.load();
  assertLines(sheetLines(host), ['Building', 'Nothing here waits on you'], ['Awaiting your yes', 'Merge awaiting your yes'], 'in progress with no item');
  assert.equal(putAside(host, 5).length, 0, 'a card with no item has no Put aside');

  const quiet = 'Nothing here waits on you';
  for (const [why, cache, line, waitsOnNothing = false] of [
    ['in Backlog', read([floorCard(5, 'Ship it', 'Backlog')]), 'Not on the Floor now: the card is in Backlog', true],
    ['gone from the board', read([floorCard(2, 'Build it', 'Ready')]), 'Not on the board now: this read lists no open card #5 in a, so it has closed or left the board'],
    ['on an unreadable board', read([], [], { unreadable: 'the board read failed' }), 'Board unreadable: the board read failed'],
    ['in a format 1 cache', { ...read([floorCard(5, 'Ship it', 'Awaiting push')]), format: 1 }, 'Card not shown: the queue cache is unreadable: it is not a format 2 queue cache'],
  ]) {
    host.setCache(cache);
    await host.panel.load();
    assertLines(sheetLines(host), waitsOnNothing ? [line, quiet] : [line], waitsOnNothing ? [] : [quiet], why);
    assert.equal(hasStage(), waitsOnNothing, `${why}: only a card still on the board names its unavailable stage`);
    assert.equal(putAside(host, 5).length, 0, `${why}: no Put aside is drawn`);
  }

  // Opening a sheet reads the card's current state: the loaded read counts as current only where it began at or after the
  // opening. EARLIER is before any run of the suite; a newer cache arrives only from the exec stub standing in for the
  // queue.mjs refresh, never from the test once the Floor is drawn.
  const EARLIER = '2026-11-01T00:00:00.000Z';
  const reading = "Reading this card's current state. Until that read lands, this is the earlier read.";
  const refreshCall = queueCall('refresh', terminalList([]));
  const cacheA = { ...read([floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })], [queueItem('merge', 5)]), readStartedAt: EARLIER };
  const cacheB = (fields) => ({ ...read([floorCard(5, 'Ship it', 'In progress')]), readStartedAt: new Date().toISOString(), readId: 'own', ...fields });
  const openCard5 = (scene) => scene.click(sheetTileOf(scene, sheetKey(5)));

  // 1. The read lands after the opening: the sheet says it is reading over the earlier read, then follows the new one.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const changed = await floorScene(cacheA, async () => { await gate; changed.setCache(cacheB()); return { ...OK, stdout: 'own\n' }; });
  const opening = openCard5(changed);
  assertLines(sheetLines(changed), [reading, 'Awaiting your yes'], [], 'changed before opening, while it reads');
  release();
  await opening;
  assertLines(sheetLines(changed), ['Building', quiet], [reading, 'Awaiting your yes'], 'changed before opening, once it landed');
  assert.equal(putAside(changed, 5).length, 0, 'changed before opening: no Put aside is drawn');
  assert.deepEqual(ran(changed), [refreshCall], 'changed before opening: opening runs one refresh');

  // 2. A refresh already running at the opening is not the read that was asked for, so one more runs.
  let calls = 0;
  const running = await floorScene(cacheA, async () => {
    calls += 1;
    if (calls === 2) running.setCache(cacheB());
    return { ...OK, stdout: 'own\n' };
  });
  await running.task((cx) => {
    running.panel.refresh(cx);
    sheetTileOf(running, sheetKey(5)).click({}, cx);
  });
  assert.deepEqual(ran(running), [refreshCall, refreshCall], 'a refresh running at opening: a second refresh runs');
  assertLines(sheetLines(running), ['Building', quiet], [reading], 'a refresh running at opening');

  // 3. A failed read says so, above the earlier read.
  const failed = await floorScene(cacheA, { code: 1, stdout: '', stderr: 'the tracker could not be reached\n' });
  await openCard5(failed);
  assertLines(sheetLines(failed), ['Current state not read: the tracker could not be reached. This is the earlier read.', 'Awaiting your yes'], [reading], 'a failed read');

  // 4. A read begun before the opening and written after this copy's is not current.
  const older = await floorScene(cacheA, async () => {
    older.setCache(cacheB());
    older.setCache(cacheA);
    return OK;
  });
  await openCard5(older);
  assertLines(sheetLines(older), [
    'Current state not confirmed: the read that finished last may have begun before this sheet opened. Reopen the sheet to read again; this is the earlier read.',
    'Awaiting your yes',
  ], [reading], 'an older read lands last');
  assert.deepEqual(ran(older), [refreshCall], 'an older read lands last: one refresh runs');

  // 5. A read time the panel cannot trust: none, or one later than now.
  for (const [why, fields] of [['with no read start', { readStartedAt: undefined }], ['with a read start later than now', { readStartedAt: '2999-01-01T00:00:00.000Z' }]]) {
    const untrusted = await floorScene(cacheA, async () => { untrusted.setCache(cacheB(fields)); return OK; });
    await openCard5(untrusted);
    assertLines(sheetLines(untrusted), ['Current state not confirmed: this read gives no start time the panel can trust.', 'Building'], [reading], `a read ${why}`);
  }
});

test('a Floor sheet answers through the same command as the queue and names a refusal', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const cache = { ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })] };
  const host = await floorScene(cache, () => answer);
  await host.click(sheetTileOf(host, sheetKey(5)));
  answer = { code: 1, stdout: '', stderr: `${refusal}\n` };
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'act'), [queueCall('act', keyOf(5), 'park', versionOf(5))], 'the sheet runs the queue command');
  const shown = sheetLines(host);
  assert.ok(shown.includes(`Put aside failed: ${refusal}`), `the refusal names its button: ${shown.join(' | ')}`);
  assert.ok(!shown.includes('Put aside; the queue confirms on its next read'), 'a refused answer leaves no receipt');
});

// The Tab test's steps are written by hand from the plan's S10 section and card #668's AC 2 and AC 4: with the sheet open,
// Tab and Shift+Tab go through its controls in Herdr's order, Close first, and wrap at both ends whatever its body draws. The
// scripted window stands in for Herdr's order, which the plan's probes checked live.
const SHEET_END_ID = `${FLOOR_ID}sheet-end`;

test('the open Floor sheet keeps Tab and Shift-Tab inside itself, wrapping at its ends, whatever its body', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const cache = { ...panelCache([queueItem('merge', 5)]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })] })] };
  const host = await floorScene(cache, () => answer);

  // The scripted window: each move records its direction and where focus was, then focus goes where `lands` says.
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev') };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });

  await host.click(sheetTileOf(host, sheetKey(5)));
  const opened = host.render();
  const handleOf = (node, why) => {
    const handle = called(node, 'track_focus').at(-1)?.[0];
    assert.ok(handle && typeof handle.focus === 'function', `${why} tracks a focus handle`);
    return handle;
  };
  const sheet = handleOf(nodeWithId(opened, SHEET_ID), 'the sheet');
  const close = handleOf(nodeWithId(opened, SHEET_CLOSE_ID), 'Close');
  const end = handleOf(nodeWithId(opened, SHEET_END_ID), 'the end stop');
  const control = host.cx.focus_handle();
  const handleNames = new Map([[sheet, 'sheet'], [close, 'Close'], [end, 'end stop'], [control, 'control']]);
  assert.equal(handleNames.size, 4, 'the sheet, Close, the end stop and a body control are four handles');
  const focusedName = () => {
    const focused = host.handles.filter((handle) => handle.is_focused());
    assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
    return focused.length === 0 ? 'none' : handleNames.get(focused[0]) ?? 'another handle';
  };

  // The end stop is the last child of the panel, drawn after whatever the body draws, and Close tracks its handle.
  const ends = (why) => {
    const tree = host.render();
    assert.equal(called(nodeWithId(tree, SHEET_CLOSE_ID), 'track_focus').at(-1)?.[0], close, `${why}: Close tracks its handle`);
    const last = nodeWithId(tree, SHEET_PANEL_ID).kids.at(-1);
    assert.equal(last?.elementId, SHEET_END_ID, `${why}: the last child of the panel is the end stop`);
    assert.equal(called(last, 'track_focus').at(-1)?.[0], end, `${why}: the end stop tracks its handle`);
    assert.deepEqual(called(last, 'tab_stop').at(-1), [true], `${why}: the end stop is a tab stop`);
    assert.deepEqual(last.kids, [], `${why}: the end stop draws nothing`);
  };

  // A press of Tab or Shift+Tab reaches the sheet as the action its binding names.
  const tab = (keystroke) => {
    const action = keystroke === 'shift-tab' ? 'fabraik-queue-sheet-prev' : 'fabraik-queue-sheet-next';
    const found = called(nodeWithId(host.render(), SHEET_ID), 'on_action').find(([name]) => name === action);
    assert.ok(found, `the sheet handles ${action}`);
    found[1]({ action }, host.cx);
  };
  const press = (start, landsOn, keystroke) => {
    start.focus();
    moves.length = 0;
    lands = landsOn;
    tab(keystroke);
    return { moves: [...moves], focused: focusedName() };
  };

  // 1. Body one, the decision card.
  buttonOf(host.render(), keyOf(5), 'Put aside');
  ends('the decision card');
  assert.equal(focusedName(), 'sheet', 'opening puts focus on the sheet');
  for (const [number, start, landsOn, keystroke, asked, after] of [
    [1, sheet, close, 'tab', [['next', 'sheet']], 'Close'],
    [2, close, control, 'tab', [['next', 'Close']], 'control'],
    [3, control, end, 'tab', [['next', 'control']], 'Close'],
    [4, close, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [5, control, close, 'shift-tab', [['prev', 'control']], 'Close'],
    [6, sheet, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [7, end, control, 'tab', [], 'Close'],
  ]) {
    assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `step ${number}: ${keystroke} from ${handleNames.get(start)}`);
  }
  assert.equal(host.stopped, 7, 'each press stops there, so Herdr takes no step of its own');
  assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueSheet'), [
    { keystroke: 'tab', action: 'fabraik-queue-sheet-next', context: 'FabraikQueueSheet' },
    { keystroke: 'shift-tab', action: 'fabraik-queue-sheet-prev', context: 'FabraikQueueSheet' },
  ], 'the sheet binds Tab and Shift+Tab to its own actions');
  assert.deepEqual(called(nodeWithId(host.render(), SHEET_ID), 'key_context').at(-1), ['FabraikQueueSheet'], 'the sheet is the context those bindings name');

  // 2 to 6. Each later body draws its line and the same end stop.
  const lineIs = (line, why) => assert.ok(sheetLines(host).includes(line), `${why}: ${line} is drawn: ${sheetLines(host).join(' | ')}`);
  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  answer = { code: 1, stdout: '', stderr: `${refusal}\n` };
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  lineIs(`Put aside failed: ${refusal}`, 'a refusal');
  ends('a refusal');

  answer = OK;
  await host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
  lineIs('Put aside; the queue confirms on its next read', 'a receipt');
  ends('a receipt');

  const read = (cards, fields) => ({ ...panelCache([]), boards: [floorBoard('a', { cards })], ...fields });
  host.setCache(read([floorCard(5, 'Ship it', 'In progress')]));
  await host.panel.load();
  lineIs('Building', 'no decision card');
  assert.equal(putAside(host, 5).length, 0, 'no decision card: no Put aside is drawn');
  ends('no decision card');

  // Close is the only control of a card that is gone or not shown, so each press leaves focus on it.
  const gone = 'Not on the board now: this read lists no open card #5 in a, so it has closed or left the board';
  const notShown = 'Card not shown: the queue cache is unreadable: it is not a format 2 queue cache';
  for (const [why, shown, line] of [['gone', read([]), gone], ['not shown', read([], { format: 1 }), notShown]]) {
    host.setCache(shown);
    await host.panel.load();
    lineIs(line, why);
    ends(why);
    assert.deepEqual(press(close, close, 'shift-tab'), { moves: [['prev', 'end stop']], focused: 'Close' }, `${why}: Shift+Tab from Close`);
    assert.deepEqual(press(close, end, 'tab'), { moves: [['next', 'Close']], focused: 'Close' }, `${why}: Tab from Close`);
  }
});

// A press of a paste shortcut reaches the view's root as the action its binding names, in the context the root draws; with no
// binding for it the press does nothing, as the host's own Input takes it.
const PASTE_KEYS = ['ctrl-shift-v', 'shift-insert'];
function pasteWith(host, keystroke) {
  const binding = host.bindings.find((found) => found.keystroke === keystroke);
  if (!binding) return;
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  assert.equal(called(root, 'key_context').at(-1)?.[0], binding.context, `${keystroke}: the root is the context its binding names`);
  const handler = called(root, 'on_action').find(([action]) => action === binding.action)?.[1];
  assert.ok(handler, `${keystroke}: the root handles ${binding.action}`);
  handler({ action: binding.action }, host.cx);
}

// The steps and strings are written by hand from card #334's criteria: a paste shortcut puts the clipboard's text where the
// cursor or selection of the box holding the keyboard is, as typing would, and is taken so Herdr does nothing else with it.
// new behaviour
test('Ctrl+Shift+V and Shift+Insert paste the clipboard text into the focused answer box at its cursor or selection, as typing does', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const menu = waitingMenu(1, { card: '7', questions: [SINGLE_QUESTION] });
  const several = waitingMenu(4, { card: '6', questions: [SINGLE_QUESTION, MULTI_QUESTION] });
  for (const keystroke of PASTE_KEYS) {
    // Presses the shortcut and gives the check that it was taken, run once the draft's text is checked.
    const press = (host, clipboard) => {
      host.clipboard = clipboard;
      const before = host.stopped;
      pasteWith(host, keystroke);
      return () => {
        assert.equal(host.stopped, before + 1, `${keystroke}: the press is taken`);
        assert.ok(!host.bindings.some((binding) => binding.keystroke === 'ctrl-v'), 'plain Ctrl+V stays the host Input\'s');
      };
    };

    // The Inbox's live waiting menu: the text goes in at the cursor.
    const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    const [box] = nodesOf(inbox.render(), 'input');
    assert.ok(box, `${keystroke}: the Inbox draws the menu's answer box`);
    inbox.emit(box, 'focus');
    inbox.type(box, 'ab');
    box.state.set_selected_range({ start: 1, end: 1 });
    const pastedInbox = press(inbox, 'XY');
    assert.equal(box.state.value(), 'aXYb', `${keystroke}: the Inbox box takes the text at its cursor`);
    pastedInbox();

    // The Decisions view: the paste runs the draft's change, which takes the picked choice of a single-select question back.
    const decisions = await selectedScene([several], several.key);
    const toggle = (label) => nodesOf(decisions.render(), 'toggle').find((found) => labelOf(found) === `${label} for card 6`);
    await decisions.task((cx) => called(toggle('Red'), 'on_change').at(-1)[0](true, cx));
    assert.equal(called(toggle('Red'), 'pressed').at(-1)[0], true, `${keystroke}: Red is picked`);
    const other = boxOf(decisions.render(), 'Other answer to Colour');
    decisions.emit(other, 'focus');
    const pastedDecisions = press(decisions, 'Green');
    assert.equal(other.state.value(), 'Green', `${keystroke}: the Decisions box takes the text`);
    assert.equal(called(toggle('Red'), 'pressed').at(-1)[0], false, `${keystroke}: the paste took the picked choice back, as typing does`);
    pastedDecisions();

    // The open Floor sheet's draft: a selected range is replaced.
    const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
    await floor.click(sheetTileOf(floor, sheetKey(5)));
    const [draft] = nodesOf(nodeWithId(floor.render(), SHEET_ID), 'input');
    assert.ok(draft, `${keystroke}: the open sheet draws the card's draft`);
    floor.emit(draft, 'focus');
    floor.type(draft, 'abcd');
    draft.state.set_selected_range({ start: 1, end: 3 });
    const pastedSheet = press(floor, 'XY');
    assert.equal(draft.state.value(), 'aXYd', `${keystroke}: the sheet's draft has its selection replaced`);
    pastedSheet();

    // An eligible press is taken even where the clipboard holds no text, and leaves the draft as it was.
    const empty = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    const [kept] = nodesOf(empty.render(), 'input');
    empty.emit(kept, 'focus');
    empty.type(kept, 'ab');
    for (const clipboard of [undefined, '']) {
      const pasted = press(empty, clipboard);
      assert.equal(kept.state.value(), 'ab', `${keystroke}: a clipboard of ${JSON.stringify(clipboard)} leaves the draft`);
      pasted();
    }
  }
});

// existing behaviour: every case already leaves the draft unchanged where nothing is bound, so each passes first; each keeps
// its draft focused, so that only the one guard named holds the press.
test('Ctrl+Shift+V and Shift+Insert leave the answer box untouched on an empty or non-text clipboard, with no box focused, under an open sheet or while its answer sends', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const menu = waitingMenu(1, { card: '7', questions: [SINGLE_QUESTION] });
  const inboxBox = async () => {
    const host = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [menu], problems: [] }) });
    return { host, box: nodesOf(host.render(), 'input')[0] };
  };
  for (const keystroke of PASTE_KEYS) {
    const leaves = (host, box, text, why) => {
      host.clipboard = 'X';
      const before = host.stopped;
      const reads = host.clipboardReads;
      pasteWith(host, keystroke);
      assert.equal(host.clipboardReads, reads, `${keystroke}, ${why}: the clipboard is not read`);
      assert.equal(box.state.value(), text, `${keystroke}, ${why}: the draft is untouched`);
      assert.equal(host.stopped, before, `${keystroke}, ${why}: the press is not taken`);
    };

    // No box focused.
    const blurred = await inboxBox();
    blurred.host.emit(blurred.box, 'focus');
    blurred.host.type(blurred.box, 'ab');
    blurred.host.emit(blurred.box, 'blur');
    leaves(blurred.host, blurred.box, 'ab', 'no box focused');

    // Beneath the open Decisions sheet.
    const decisions = await decisionsScene(mergeCache(MERGES, [queueItem('merge', 5)]), () => reportRead(MERGES[0]));
    const [beneath] = nodesOf(decisions.render(), 'input');
    decisions.emit(beneath, 'focus');
    decisions.type(beneath, 'abc');
    await decisions.click(digestOpener(decisions.render(), MERGES[0]));
    assert.ok(nodeWithId(decisions.render(), SHEET_ID), `${keystroke}: the Decisions sheet is open`);
    leaves(decisions, beneath, 'abc', 'under the open sheet');

    // During a Floor sheet's exit.
    const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
    /** @type {(() => void)[]} */
    const releases = [];
    floor.cx.sleep = () => new Promise((resolve) => { releases.push(() => resolve(undefined)); });
    const opening = floor.click(cardTileOf(floor.render(), 5));
    releases.shift()?.();
    await opening;
    const [exiting] = nodesOf(nodeWithId(floor.render(), SHEET_ID), 'input');
    floor.emit(exiting, 'focus');
    floor.type(exiting, 'Not yet');
    const closing = floor.click(nodeWithId(floor.render(), SHEET_CLOSE_ID));
    assert.ok(nodeWithId(floor.render(), SHEET_ID), `${keystroke}: the sheet is still drawn while it exits`);
    leaves(floor, exiting, 'Not yet', 'during the sheet exit');
    releases.shift()?.();
    await closing;

    // While its answer sends.
    /** @type {(result: ExecResult) => void} */
    let release = () => {};
    const held = new Promise((resolve) => { release = resolve; });
    const sending = await itemScene([queueItem('merge', 5)], () => held);
    const [sent] = nodesOf(sending.render(), 'input');
    sending.emit(sent, 'focus');
    sending.type(sent, 'yes');
    const pressed = sending.click(named(sending.render(), sendName(5)));
    leaves(sending, sent, 'yes', 'while its answer sends');
    release(OK);
    await pressed;

    // An empty or non-text clipboard.
    const { host, box } = await inboxBox();
    host.emit(box, 'focus');
    host.type(box, 'abc');
    box.state.set_selected_range({ start: 0, end: 3 });
    for (const clipboard of [undefined, '']) {
      host.clipboard = clipboard;
      pasteWith(host, keystroke);
      assert.equal(box.state.value(), 'abc', `${keystroke}: a clipboard of ${JSON.stringify(clipboard)} leaves the draft`);
    }
  }
});

// The steps are written by hand from the plan's S11 section, card #668's AC 2 and AC 4 and the drive in which Undo
// stranded the keyboard. The stand-in handle is the control a press replaces; the sheet's own handle is where opening
// leaves the keyboard, from which the drives showed Esc and Tab work.
test('the open Floor sheet takes the keyboard when a press replaces the control holding it, unless Close holds it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  /** @type {ExecResult | Promise<ExecResult>} */
  let answer = OK;
  const waiting = (version) => ({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5, { version })] });
  const host = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('failure', 5)] }, () => answer);
  await host.click(cardTileOf(host.render(), 5));
  const close = called(nodeWithId(host.render(), SHEET_CLOSE_ID), 'track_focus').at(-1)[0];
  const control = host.cx.focus_handle();
  const holder = () => {
    const tree = host.render();
    const holds = [['sheet', trackedFocused(nodeWithId(tree, SHEET_ID))], ['Close', trackedFocused(nodeWithId(tree, SHEET_CLOSE_ID))], ['control', control.is_focused()]];
    return holds.find(([, held]) => held)?.[0] ?? 'none';
  };

  const refusal = 'card 5 changed since the panel drew it: refresh the queue';
  const refused = { code: 1, stdout: '', stderr: `${refusal}\n` };
  const line = (text) => () => assert.ok(sheetLines(host).includes(text), `${text} is drawn: ${sheetLines(host).join(' | ')}`);
  const button = (name) => () => buttonOf(host.render(), keyOf(5), name);
  const starts = { control, Close: close };

  // 1 to 6. Each press starts with the keyboard on one handle and ends with it where the press leaves it. Steps 1 to 4
  // press a failure's Dismiss, whose receipt replaces it with Undo; a read then swaps the failure for a merge, whose
  // Put aside steps 5 and 6 press.
  const pressFrom = async (/** @type {[number, 'control' | 'Close', string, ExecResult, string, () => void]} */ [number, start, name, result, after, drawn]) => {
    answer = result;
    starts[start].focus();
    await host.click(buttonOf(host.render(), keyOf(5), name));
    assert.equal(holder(), after, `step ${number}: ${name} with the keyboard on ${start}`);
    drawn();
  };
  for (const step of /** @type {Parameters<typeof pressFrom>[0][]} */ ([
    [1, 'control', 'Dismiss', OK, 'sheet', line('Dismissed')],
    [2, 'control', 'Undo', OK, 'sheet', button('Dismiss')],
    [3, 'Close', 'Dismiss', OK, 'Close', line('Dismissed')],
    [4, 'Close', 'Undo', OK, 'Close', button('Dismiss')],
  ])) await pressFrom(step);
  host.setCache(waiting(versionOf(5)));
  await host.panel.load();
  for (const step of /** @type {Parameters<typeof pressFrom>[0][]} */ ([
    [5, 'control', 'Put aside', refused, 'sheet', line(`Put aside failed: ${refusal}`)],
    [6, 'control', 'Put aside', OK, 'sheet', line('Put aside; the queue confirms on its next read')],
  ])) await pressFrom(step);

  // An answer that lands after its press: `meanwhile` runs between the press and the answer.
  const lands = async (meanwhile) => {
    let land;
    answer = new Promise((resolve) => { land = resolve; });
    const pressed = host.click(buttonOf(host.render(), keyOf(5), 'Put aside'));
    answer = OK;
    await meanwhile();
    land(OK);
    await pressed;
  };

  // 7. The sheet is closed when the answer lands: the keyboard stays on the tile Esc gave it to.
  host.setCache(waiting(CHANGED));
  await host.panel.load();
  await lands(() => host.press('escape'));
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 7: an answer landing after the sheet closed leaves the keyboard on the tile');

  // 8. The sheet shows another card when the answer lands: the keyboard stays where the test put it.
  host.setCache(waiting('e'.repeat(64)));
  await host.panel.load();
  await host.click(cardTileOf(host.render(), 5));
  await lands(async () => {
    await host.press('escape');
    await host.click(cardTileOf(host.render(), 2));
    control.focus();
  });
  assert.equal(holder(), 'control', 'step 8: an answer landing after the sheet moved to another card leaves the keyboard alone');

  // The Decisions view has no sheet: a press there moves no keyboard.
  const decisions = await decisionsScene(panelCache([queueItem('failure', 5)]));
  await decisions.click(buttonOf(decisions.render(), keyOf(5), 'Dismiss'));
  assert.ok(strings(decisions.render()).includes('Dismissed'), 'the Decisions view draws the receipt');
  await decisions.click(buttonOf(decisions.render(), keyOf(5), 'Undo'));
  buttonOf(decisions.render(), keyOf(5), 'Dismiss');
  assert.ok(decisions.handles.every((handle) => !handle.is_focused()), 'the Decisions view gives the keyboard to no handle');
});

// The steps are written by hand from the plan's S12 section and card #668's AC 2. A read replaces the controls of the
// sheet's card exactly as a press does, without a press: a version that left the cache releases the change box, and a
// removed item drops every body control, so the keyboard is stranded unless the sheet takes it.
test('the open Floor sheet takes the keyboard when a read changes or removes the answers of its card, unless Close holds it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const waiting = (version, ...others) => ({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5, { version }), ...others] });
  const host = await floorScene(waiting(versionOf(5)));
  await host.click(cardTileOf(host.render(), 5));
  const close = called(nodeWithId(host.render(), SHEET_CLOSE_ID), 'track_focus').at(-1)[0];
  const control = host.cx.focus_handle();
  const holder = () => {
    const tree = host.render();
    const holds = [['sheet', trackedFocused(nodeWithId(tree, SHEET_ID))], ['Close', trackedFocused(nodeWithId(tree, SHEET_CLOSE_ID))], ['control', control.is_focused()]];
    return holds.find(([, held]) => held)?.[0] ?? 'none';
  };
  const second = 'e'.repeat(64);
  const third = 'd'.repeat(64);

  // 1 to 5. Each read starts with the keyboard on one handle and ends with it where the read leaves it.
  for (const [number, start, cache, after, why] of [
    [1, control, waiting(CHANGED), 'sheet', 'a new version of the sheet card item'],
    [2, close, waiting(second), 'Close', 'a new version of the sheet card item, with Close holding'],
    [3, control, waiting(second), 'control', 'the same cache again'],
    [4, control, waiting(second, queueItem('merge', 2, { version: versionOf(2) })), 'control', 'an item added for another card'],
    [5, control, { ...sheetCache(SHEET_CARDS), items: [] }, 'sheet', 'no item for the sheet card'],
  ]) {
    start.focus();
    host.setCache(cache);
    await host.panel.load();
    assert.equal(holder(), after, `step ${number}: ${why}`);
  }

  // 6. A read while the sheet is closed leaves the keyboard on the tile Esc gave it to.
  host.setCache(waiting(second));
  await host.panel.load();
  await host.press('escape');
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 6: Esc gives the keyboard to the tile');
  host.setCache(waiting(third));
  await host.panel.load();
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'step 6: the closed sheet is not drawn again by a read');
  assert.ok(trackedFocused(cardTileOf(host.render(), 5)), 'step 6: a read while the sheet is closed leaves the keyboard on the tile');
});

test('a focused tile or outlined control gains a foreground border and a focused solid button turns to the accent fill', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const sets =(calls, name, value) => calls.some(([found, args]) => found === name && args[0] === value);
  const host = await floorScene(sheetCache(SHEET_CARDS));
  await host.click(cardTileOf(host.render(), 2));
  const tree = host.render();
  // The Inbox's send control is the outlined square; the Decisions view's is a solid button (plan S3, `solidButton`), checked below.
  const ask = waitingMenu(1, { card: '7', kind: 'permission', questions: undefined, toolName: 'Bash', input: 'npm test', whole: false });
  const inbox = await inboxScene({ agents: [herdrAgent('t1', 'blocked', 1)], printed: () => ({ items: [ask], problems: [] }) });
  for (const [name, node] of [['the tile of card 2', cardTileOf(tree, 2)], ["the sheet's Close", nodeWithId(tree, SHEET_CLOSE_ID)], ['the send control', named(inbox.render(), sendName(7))]]) {
    assert.ok(sets(declared(node), 'border_color', 'foreground'), `${name} gains a foreground border when focused`);
    assert.notEqual(called(node, 'border_color').at(-1)?.[0], 'foreground', `${name} rests without a foreground border`);
  }

  // Show me first is a kit Toggle, which honours state styles: its focus border draws, and its hover tint only while the
  // control is off and enabled.
  const board = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  const boardTree = board.render();
  const hovered = (node) => called(node, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  await board.click(titleOf(boardTree, 6));
  for (const [name, node] of [["card 6's Board control", switchOf(boardTree, 6)], ["card 6's sheet control", sheetSwitchOf(board.render())]]) {
    assert.ok(sets(declared(node), 'border_color', 'foreground'), `${name} gains a foreground border when focused`);
    assert.notEqual(called(node, 'border_color').at(-1)?.[0], 'foreground', `${name} rests without a foreground border`);
  }
  assert.ok(sets(hovered(switchOf(boardTree, 6)), 'bg', 'hover'), "card 6's control, off and enabled, tints to the hover fill");
  assert.deepEqual(hovered(switchOf(boardTree, 4)), [], "card 4's control, on, declares no hover");

  const decisions = await decisionsScene(panelCache([queueItem('failure', 5)]));
  const answers = await decisionsScene(panelCache([queueItem('merge', 5)]));
  for (const [name, solid] of [['Dismiss', buttonOf(decisions.render(), keyOf(5), 'Dismiss')], ['the Decisions Send', named(answers.render(), sendName(5))]]) {
    assert.deepEqual([called(solid, 'bg').at(-1)?.[0], called(solid, 'border_color').at(-1)?.[0]], ['solid', 'solid'], `${name} rests solid, its outline included`);
    const focused = declared(solid);
    for (const [style, value] of [['bg', 'accent'], ['border_color', 'accent'], ['text_color', 'accent_foreground']]) {
      assert.ok(sets(focused, style, value), `${name}, focused, sets ${style} to ${value}`);
    }
  }
});

test('the Floor draws an unreadable project as its own row with its cause, never an empty row, and names each part it could not read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const boards = [
    { repository: '/repos/c', folder: '/repos/c', unreadable: 'the board read failed' },
    floorBoard('d', { cards: 'none' }),
    floorBoard('e', { cards: [floorCard(1, 5, 'Ready')] }),
    null,
    floorBoard('f', {
      orderUnread: 'a card was recovered from the issue list',
      waitsOnUnread: ['approvals'],
      merged: null,
      cards: [
        floorCard(1, 'Odd', 'Triage'),
        { card: 2, title: 'Half', column: 'Ready', blockers: [], worktree: null, unread: 'comments unavailable' },
        floorCard(3, 'Asked', 'In progress', { waitsOn: 'question' }),
      ],
    }),
    // The cache text leaves an undefined key out, so g has no `merged`.
    floorBoard('g', { merged: undefined }),
    floorBoard('h', { merged: [{ sha: 5 }] }),
    // A repeated card identity, as a number or as its text, makes the board unreadable rather than counting one card twice.
    floorBoard('i', { cards: [floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' }), floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' })] }),
    floorBoard('j', { cards: [floorCard(1, 'Twice', 'Ready', { waitsOn: 'question' }), floorCard('1', 'Twice', 'Ready', { waitsOn: 'question' })] }),
    floorBoard('k', { cards: [floorCard(1, 'Odd outcome', 'Ready', { outcome: { text: 7, more: false } })] }),
  ];
  const host = await floorScene({ ...panelCache([]), boards });
  const tree = host.render();
  assert.deepEqual(floorGrid(tree), [
    [['c', 'Open board →'], ['Board unreadable: the board read failed']],
    [['d', 'Open board →'], [UNREADABLE_ENTRY]],
    [['e', 'Open board →'], [UNREADABLE_ENTRY]],
    [
      ['f', 'At least 1 need you', 'Order not read: a card was recovered from the issue list', 'What cards wait on not read: approvals',
        'Details not read: cards #2', 'Card #1 is in Triage, which has no stage here', 'Open board →'],
      [],
      ['#2', 'Half'],
      ['Blocking question', '#3', 'Asked'],
      [],
      ['Merges not read'],
    ],
    [['g', 'Nothing for you', 'Open board →'], [], [], [], [], ['Merges not in this read']],
    [['h', 'Nothing for you', 'Open board →'], [], [], [], [], ['Merges unreadable: an entry is not one this view can read']],
    [['i', 'Open board →'], [UNREADABLE_ENTRY]],
    [['j', 'Open board →'], [UNREADABLE_ENTRY]],
    [['k', 'Open board →'], [UNREADABLE_ENTRY]],
  ], 'an unreadable project is its name and its cause, and a readable one names each part it could not read');
  const entryProblem = 'Problem: board entry 4 is not one this view can read';
  assert.ok(strings(tree).includes(entryProblem), `an entry with no project is a problem line: ${strings(tree).join(' | ')}`);
  assert.ok(!nodesOf(tree, 'table').some((table) => strings(table).includes(entryProblem)), 'the problem line is above the grid, not in it');

  const stale = await floorScene(staleFloorCache());
  assert.deepEqual(floorGrid(stale.render()), [[['k', 'Nothing for you', 'Open board →'], [], [], [], [], ['Not read today']]], 'a read from another day does not say what merged today');
  const none = await floorScene({ ...panelCache([]), boards: [] });
  assert.ok(strings(none.render()).includes('No projects in this read'), 'a read with no projects says so');
  for (const [why, shape] of [['absent', undefined], ['null', null], ['text', 'boards']]) {
    const unread = await floorScene({ ...panelCache([]), boards: shape });
    assert.ok(strings(unread.render()).includes('Problem: this read has no boards this view can read'), `boards ${why}: the read's boards are a problem line`);
  }
  const formatOne = await floorScene({ ...panelCache([]), format: 1, boards });
  assert.ok(strings(formatOne.render()).some((line) => line.startsWith('Queue cache unreadable:')), 'a format 1 cache is unreadable');
});

test("the Floor names a project's Coordinator only where its state is not read", async () => {
  const boards = [
    floorBoard('p1'),
    // Two of Herdr's spaces open p6's folder, so whose Coordinator it is cannot be read.
    floorBoard('p6'),
  ];
  const host = await floorScene({ ...panelCache([]), boards });
  host.spaceList = [herdrSpace('s1', '/repos/p6', [herdrTab('s1-coordinator', 'Coordinator')]), herdrSpace('s2', '/repos/p6', [])];
  host.paneList = [herdrPane('p1', 's1-coordinator', 'working')];
  const tree = host.render();
  const unread = 'Coordinator state unread: two spaces open this folder';
  assert.deepEqual(floorGrid(tree).map(([project]) => project), [
    ['p1', 'Nothing for you', 'Open board →'],
    ['p6', unread, 'Nothing for you', 'Open board →'],
  ], 'a project with no Herdr space has no line; a Coordinator not read has one, between the name and the count');
  const [project] = floorRows(tree)[1];
  assert.equal(colourOf(project, unread), 'muted', 'a Coordinator line not read is muted');
});

test("a board card's answered is ignored whatever its value, and nothing draws You answered this version", async () => {
  const answered = (value) => floorBoard('a', { cards: [floorCard(1, 'Answered merge', 'Awaiting push', { waitsOn: 'merge', answered: value })] });
  for (const value of [true, 'yes', false]) {
    const tree = (await floorScene({ ...panelCache([]), boards: [answered(value)] })).render();
    assert.deepEqual(floorGrid(tree), [[['a', '1 need you', 'Open board →'], [], [], [], ['Merge awaiting your yes', '#1', 'Answered merge'], []]],
      `answered: ${JSON.stringify(value)} is ignored and the merge still awaits the owner's yes`);
    assert.ok(!strings(tree).includes('You answered this version'), `answered: ${JSON.stringify(value)} draws no answered line`);
  }
});

// The agent on a Floor card: Herdr's live terminal list ties an agent to a card by the card's job worktree holding the
// terminal's live folder, then its launch folder; a card no terminal ties shows the program its claim's runtime names. The expected marks, lines, colours and counts are worked
// by hand from the plan's "Agent on a card" table and lighting rule for each fixture, never read off the panel.
const SPINNER = 'mods/workspace-chrome/spinner.svg';
const CLAUDE = { key: 'claude', name: 'Claude', icon: 'icons/claude.svg', tint: true, agent: true };
const CODEX = { key: 'codex', name: 'Codex', icon: 'icons/codex.svg', tint: false, agent: true };
const SHELL = { key: 'shell', name: 'zsh', icon: 'icons/shell.svg', tint: true, agent: false };
// The agents Herdr's knownAgents() gives, each with the menu fields it adds to a program.
const KNOWN_AGENTS = [{ ...CLAUDE, run: ['claude'], installed: true }, { ...CODEX, run: ['codex'], installed: true }];
const CLAUDE_MARK = { kind: 'svg', path: 'icons/claude.svg', label: 'Claude' };
const CODEX_MARK = { kind: 'image', path: 'icons/codex.svg', label: 'Codex' };
// A Decisions card's icon is unlabelled because its name stands beside it.
const CLAUDE_ICON = { ...CLAUDE_MARK, label: undefined };
const CODEX_ICON = { ...CODEX_MARK, label: undefined };
const PLAIN = ['border', 'raised'];
const litIn = (role) => [role, `${role}14`];
const worktreeIn = (project, card) => `/repos/${project}/.claude/worktrees/job-${card}`;
// A terminal as Herdr's terminals() gives it: `cwd` is the folder it was launched in, `live` its running program's folder,
// and a null `state` is no report.
const agentTerminal = (address, /** @type {{ name?: string | null, cwd?: string | null, live?: string | null, state?: string | null, app?: string, program?: typeof CLAUDE }} */ { name = null, cwd = null, live = null, state = null, app = 'claude-code', program = CLAUDE } = {}) => ({
  address, name, cwd, foreground: live === null ? null : { cwd: live }, report: state === null ? null : { state, app }, program,
});

// floorScene loads at once, and the Floor asks knownAgents() as it loads, so Herdr's two lists are set first here.
async function agentScene(boards, terminalList, /** @type {unknown} */ agentPrograms = KNOWN_AGENTS) {
  const host = await loadPanel(OK, FLOOR);
  host.terminalList = terminalList;
  host.agentPrograms = agentPrograms;
  host.setCache({ ...panelCache([]), boards });
  await host.panel.load();
  return host;
}

// Each mark under a node: an svg or image other than the spinner, with the label on it or around it.
function marksIn(node) {
  const marks = [];
  const visit = (found, label) => {
    const own = labelOf(found) ?? label;
    if (['svg', 'image'].includes(found.kind) && found.path !== SPINNER) marks.push({ kind: found.kind, path: found.path, label: own });
    for (const kid of found.kids.filter((part) => typeof part !== 'string')) visit(kid, own);
  };
  visit(node, undefined);
  return marks;
}

// What a card's tile shows: its strings in order; its marks; the turn time of each spinner; and its border and fill.
function tileView(tree, id) {
  const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}${id}`);
  assert.ok(tile, `${id} is drawn`);
  const marks = marksIn(tile);
  const spins = nodesOf(tile, 'svg').filter((node) => node.path === SPINNER).map((node) => called(node, 'spin').at(-1)?.[0]);
  return { strings: strings(tile), marks, spins, lit: [called(floorTileFace(tile), 'border_color').at(-1)?.[0], called(floorTileFace(tile), 'bg').at(-1)?.[0]] };
}

// The agent mark of a Decisions card: the runtime its card's newest claim names, joined through the cache's boards. The
// expected marks, sizes and words are worked by hand from card 689's acceptance text and the design handoff's DecisionCard
// (agent icon 18px + title), never read off the panel.
// A card's agent marks: Herdr's program icons, not the glyphs of its controls.
const agentMarksIn = (node) => marksIn(node).filter((mark) => mark.path.startsWith('icons/'));

async function decisionsAgentScene(items, boards, agentPrograms = KNOWN_AGENTS) {
  const host = await loadPanel(OK, DECISIONS);
  host.agentPrograms = agentPrograms;
  host.setCache({ ...panelCache(items), boards });
  await host.panel.load();
  return host;
}

test("a Decisions card leads its title with the icon of the runtime its card's claim names", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [floorBoard('a', { cards: [
    floorCard(5, 'Claude card', 'In review', { claim: claimed('Claude Code') }),
    floorCard(6, 'Codex card', 'In review', { claim: claimed('Codex') }),
    floorCard(7, 'Gemini card', 'In review', { claim: claimed('Gemini') }),
    floorCard(8, 'Menu card', 'In review', { claim: claimed('Claude Code') }),
  ] })];
  const merge = queueItem('merge', 5);
  const codex = queueItem('question', 6, { answerable: true });
  const gemini = queueItem('question', 7, { answerable: true });
  const menu = waitingMenu(1, { card: '8' });
  const host = await decisionsAgentScene([merge, codex, gemini, menu], boards);
  // Each card as the detail pane draws it once selected.
  const cards = new Map();
  for (const item of [merge, codex, gemini, menu]) cards.set(item, await selectedCardOf(host, item.key));
  const marks = (item) => agentMarksIn(cards.get(item));
  assert.deepEqual(marks(merge), [CLAUDE_ICON], 'the merge of card 5 shows the Claude mark alone');
  assert.deepEqual(marks(codex), [CODEX_ICON], 'the question of card 6 shows the Codex mark alone');
  assert.deepEqual(marks(menu), [CLAUDE_ICON], 'the menu, whose card is the text 8, shows the Claude mark alone');
  assert.deepEqual(marks(gemini), [], 'Herdr gives Gemini no icon, so no mark is drawn');
  assert.ok(strings(cards.get(gemini)).includes('Gemini'), `the Gemini card says its runtime: ${strings(cards.get(gemini)).join(' | ')}`);
  assert.ok(![...cards.values()].some((card) => strings(card).includes('Agent unknown')), 'no card says its agent is unknown');
  const svg = nodesOf(cards.get(merge), 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.deepEqual(svg && called(svg, 'size'), [[18]], 'the Claude icon is 18');
  const image = nodesOf(cards.get(codex), 'image').find((node) => node.path === CODEX_MARK.path);
  assert.deepEqual(image && [called(image, 'w'), called(image, 'h')], [[[18]], [[18]]], 'the Codex icon is 18 by 18');

  host.agentPrograms = new Error('herdr is starting');
  await host.panel.load();
  const unread = await selectedCardOf(host, codex.key);
  assert.deepEqual(agentMarksIn(unread), [], 'with Herdr unread, the Codex card draws no icon');
  assert.ok(strings(unread).includes('Codex'), 'with Herdr unread, the Codex card says its runtime by name');
});

test("a Decisions card names its agent beside the agent's icon", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [floorBoard('a', { cards: [
    floorCard(5, 'Claude card', 'In review', { claim: claimed('Claude Code') }),
    floorCard(6, 'Codex card', 'In review', { claim: claimed('Codex') }),
  ] })];
  const merge = queueItem('merge', 5);
  const codex = queueItem('question', 6, { answerable: true });
  const host = await decisionsAgentScene([merge, codex], boards);
  for (const [item, mark, name] of [[merge, CLAUDE_ICON, 'Claude'], [codex, CODEX_ICON, 'Codex']]) {
    const card = await selectedCardOf(host, item.key);
    assert.deepEqual(agentMarksIn(card), [mark], `${name}: the icon is still drawn`);
    assert.equal(strings(card).filter((line) => line === name).length, 1, `${name}: the card names its agent once: ${strings(card).join(' | ')}`);
    assert.ok(![...walk(card)].some(([node]) => labelOf(node) === name), `${name}: no node is labelled with the name, which the word already gives`);
    const [titleNode, row] = [...walk(card)].find(([node]) => node.kids.includes(item.title));
    const within = (kid) => [...walk(kid)].map(([node]) => node);
    const place = (found) => row.kids.findIndex((kid) => typeof kid !== 'string' && within(kid).includes(found));
    const markNode = within(row).find((node) => node.kind === 'svg' || node.kind === 'image');
    assert.ok(place(markNode) < place(titleNode), `${name}: the agent mark comes before the title in its row`);
  }
  const unnamed = KNOWN_AGENTS.map((program) => (program.key === 'claude' ? { ...program, name: '' } : program));
  const blank = cardOf((await decisionsAgentScene([merge], boards, unnamed)).render(), merge.key);
  assert.deepEqual(agentMarksIn(blank), [CLAUDE_ICON], 'a program with no name still draws its icon');
  assert.equal(strings(blank).filter((line) => line === 'Claude Code').length, 1, `a program with no name is named by its runtime: ${strings(blank).join(' | ')}`);
});

test('a Decisions card says its agent is unknown where its board is ambiguous or its card unread', async () => {
  const claim = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [
    floorBoard('d', { cards: [floorCard(30, 'Twice read', 'In progress', { claim: claim('Claude Code') })] }),
    floorBoard('d', { cards: [floorCard(30, 'Twice read', 'In progress', { claim: claim('Codex') })] }),
    floorBoard('e', { cards: [floorCard(31, 'Details unread', 'In progress', { unread: 'a code fence is left open', claim: claim('Claude Code') })] }),
    floorBoard('f', { cards: [floorCard(32, 'Blank runtime', 'In progress', { claim: claim('  ') })] }),
  ];
  const items = [30, 31, 32].map((card, at) => inRepository(['d', 'e', 'f'][at], 'question', card, { answerable: true }));
  const host = await decisionsAgentScene(items, boards);
  for (const item of items) {
    const card = await selectedCardOf(host, item.key);
    assert.ok(strings(card).includes('Agent unknown'), `${item.key} says its agent is unknown: ${strings(card).join(' | ')}`);
    assert.deepEqual(agentMarksIn(card), [], `${item.key} draws no agent mark`);
  }
});

test('a Decisions card says its agent is unknown where the read gives no runtime for it, and still draws', async () => {
  const boards = [
    floorBoard('a', { cards: [
      floorCard(10, 'No claim', 'Ready', { claim: null }),
      floorCard(11, 'Claim without runtime', 'In progress', { claim: { machine: 'omarchy' } }),
      floorCard(12, 'Claim with empty runtime', 'In progress', { claim: { machine: 'omarchy', runtime: '' } }),
      { ...floorCard(14, 'Details unread', 'In progress', { unread: 'a code fence is left open' }), claim: undefined },
    ] }),
    floorBoard('u', { unreadable: 'folder unreadable' }),
    floorBoard('x', { cards: 'not a list' }),
  ];
  const items = [10, 11, 12, 13, 14].map((card) => queueItem('question', card, { answerable: true }));
  items.push(
    inRepository('u', 'question', 20, { answerable: true }),
    inRepository('x', 'question', 21, { answerable: true }),
    inRepository('none', 'question', 22, { answerable: true }),
    waitingMenu(2, { repository: undefined }),
  );
  const host = await decisionsAgentScene(items, boards);
  // Each card as the detail pane draws it once selected.
  const drawn = [];
  for (const item of items) {
    const card = await selectedCardOf(host, item.key);
    drawn.push(...strings(host.render()));
    assert.ok(strings(card).includes('Agent unknown'), `${item.key} says its agent is unknown: ${strings(card).join(' | ')}`);
    if (item.title !== undefined) assert.ok(strings(card).includes(item.title), `${item.key} still draws its title: ${strings(card).join(' | ')}`);
    assert.deepEqual(agentMarksIn(card), [],`${item.key} draws no agent mark`);
  }
  assert.ok(!drawn.some((line) => line.includes('cannot be read')), `no card falls back to its problem line: ${drawn.join(' | ')}`);
});

test("a Decisions card takes its agent from its own project's board, not another project's card of the same number", async () => {
  const claimed = (runtime) => ({ machine: 'omarchy', runtime });
  const boards = [
    floorBoard('b', { cards: [floorCard(5, 'Codex card of b', 'In review', { claim: claimed('Codex') })] }),
    floorBoard('a', { cards: [floorCard(5, 'Claude card of a', 'In review', { claim: claimed('Claude Code') })] }),
  ];
  const ofA = queueItem('question', 5, { answerable: true });
  const ofB = inRepository('b', 'question', 5, { answerable: true });
  const host = await decisionsAgentScene([ofA, ofB], boards);
  const cardA = await selectedCardOf(host, ofA.key);
  assert.deepEqual(agentMarksIn(cardA), [CLAUDE_ICON], "a's card 5 shows the Claude mark, though b's card 5 is listed first");
  assert.deepEqual(agentMarksIn(await selectedCardOf(host, ofB.key)), [CODEX_ICON], "b's card 5 shows the Codex mark");
  const svg = nodesOf(cardA, 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.equal(svg && called(svg, 'text_color').at(-1)?.[0], 'muted', 'the Claude mark is drawn in the muted colour');
});

test('a Floor tile draws its agent mark at 13', async () => {
  const boards = [floorBoard('p', { cards: [floorCard(20, 'Card 20', 'In progress', { claim: { machine: 'omarchy', runtime: 'Claude Code' } })] })];
  const tree = (await agentScene(boards, [])).render();
  const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}/repos/p#20`);
  assert.ok(tile, 'the tile of card 20 is drawn');
  const svg = nodesOf(tile, 'svg').find((node) => node.path === CLAUDE_MARK.path);
  assert.deepEqual(svg && called(svg, 'size'), [[13]], 'the Claude mark on a tile is 13');
});

// A line above the grid: drawn, and not inside the table.
function assertProblemLine(tree, line) {
  assert.ok(strings(tree).includes(line), `${line} is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(!nodesOf(tree, 'table').some((table) => strings(table).includes(line)), `${line} is above the grid, not in it`);
}

// Test D's projects p and q and Herdr's terminals beside them.
function agentFloor() {
  const W = (card) => worktreeIn('p', card);
  const card = (id, column, fields) => floorCard(id, `Card ${id}`, column, fields);
  const boards = [
    floorBoard('p', {
      cards: [
        card(20, 'In progress', { worktree: W(20), claim: { machine: 'vps', runtime: 'Codex' } }),
        card(21, 'Awaiting push', { waitsOn: 'merge', worktree: '/jobs/21' }),
        card(22, 'In progress', { worktree: W(22) }),
        card(23, 'In progress', { worktree: W(23) }),
        card(24, 'Ready', { worktree: W(24), claim: { machine: 'vps', runtime: 'Codex' } }),
        card(25, 'Ready', { claim: { machine: 'vps', runtime: 'Claude Code cloud' } }),
        card(26, 'In progress', { claim: { machine: 'm' } }),
        card(27, 'In progress', { worktree: W(27) }),
        card(28, 'In progress', { claim: { machine: 'vps', runtime: 'Claude Code' }, unread: 'comments unavailable' }),
        card(29, 'In review', { worktree: W(29) }),
        card(30, 'In progress', { claim: { machine: 'vps', runtime: 'Gemini CLI' } }),
        floorCard(31, 'Proposed: Idea', 'Backlog', { waitsOn: 'suggested', worktree: W(31), claim: { machine: 'vps', runtime: 'Claude Code' } }),
      ],
    }),
    floorBoard('q', { cards: [card(22, 'In progress', { worktree: worktreeIn('q', 22) })] }),
  ];
  const terminals = [
    agentTerminal('t1', { cwd: '/jobs/21', live: `${W(20)}/src`, state: 'working' }),
    agentTerminal('t2', { cwd: '/jobs/21', live: '/srv/o', state: 'idle', app: 'codex', program: CODEX }),
    agentTerminal('t3', { live: W(22), state: 'blocked' }),
    agentTerminal('t4', { live: W(23), state: 'done' }),
    agentTerminal('t5', { cwd: W(23), state: 'working' }),
    agentTerminal('t6', { live: W(23), state: 'error' }),
    agentTerminal('t7', { live: W(27), program: SHELL }),
    agentTerminal('remote/t8', { live: W(27), state: 'working' }),
    agentTerminal('t9', { live: W(270), state: 'working' }),
    agentTerminal('t10', { cwd: worktreeIn('q', 22), state: 'working' }),
    agentTerminal('t12', { live: W(29) }),
    agentTerminal('t13', { live: W(31), state: 'working' }),
  ];
  return { boards, terminals };
}

const AGENT_PROBLEMS = /^(Problem:|Agent state not read|Agent icons not read|Sessions not matched|Agents in job worktrees not matched)/;

test('each Floor card shows the agent Herdr shows on it and whether it works now, else the agent its claim names, and no agent it cannot read', async () => {
  const { boards, terminals } = agentFloor();
  const host = await agentScene(boards, terminals);
  const tree = host.render();
  const shows = (lines, marks, spins, lit) => ({ strings: lines, marks, spins, lit });
  for (const [id, expected, why] of [
    ['/repos/p#20', shows(['#20', 'Card 20', 'Building now'], [CLAUDE_MARK], [900], PLAIN), "its live folder under the worktree ties t1 before its launch folder in #21's, and Herdr beats the claim"],
    ['/repos/p#21', shows(['Merge awaiting your yes', '#21', 'Card 21', 'Agent idle'], [CODEX_MARK], [], litIn('ansi2')), 'its launch folder ties t2 where its live folder does not'],
    ['/repos/p#22', shows(['Agent waiting on you', '#22', 'Card 22'], [CLAUDE_MARK], [], litIn('blocked')), 'its live folder in the worktree ties t3'],
    ['/repos/p#23', shows(['#23', 'Card 23', 'Building now'], [CLAUDE_MARK], [900], PLAIN), 'working outranks done and error'],
    ['/repos/p#24', shows(['#24', 'Card 24'], [CODEX_MARK], [], PLAIN), "no terminal is in its worktree, so its claim names Codex"],
    ['/repos/p#25', shows(['#25', 'Card 25'], [CLAUDE_MARK], [], PLAIN), 'Claude Code cloud is the Claude program'],
    ['/repos/p#26', shows(['#26', 'Card 26'], [], [], PLAIN), 'a claim without a runtime names no agent'],
    ['/repos/p#27', shows(['#27', 'Card 27'], [], [], PLAIN), "a shell, another machine's terminal and a folder beside the worktree tie nothing"],
    ['/repos/p#28', shows(['#28', 'Card 28'], [], [], PLAIN), 'an unread card shows no agent'],
    ['/repos/p#29', shows(['#29', 'Card 29', 'Merging', 'Agent state not reported'], [CLAUDE_MARK], [], PLAIN), 'a terminal with no report'],
    ['/repos/p#30', shows(['Gemini CLI', '#30', 'Card 30'], [], [], PLAIN), 'a runtime Herdr has no program for is its name'],
    ['/repos/p#31', shows(['Suggested card', '#31', 'Idea'], [], [], litIn('accent')), 'a Suggested card shows no agent'],
    ['/repos/q#22', shows(['#22', 'Card 22', 'Building now'], [CLAUDE_MARK], [900], PLAIN), "its launch folder in q's worktree ties t10, never t3 in p's"],
  ]) {
    assert.deepEqual(tileView(tree, id), expected, `${id}: ${why}`);
  }
  assert.equal(sizeOf(floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}/repos/p#30`), 'Gemini CLI'), 11, 'a runtime word is 11 px');
  assert.deepEqual(strings(tree).filter((line) => AGENT_PROBLEMS.test(line)), [], 'every agent fact was read, so no line names one unread');
});

test('the Floor names every agent fact it could not read instead of showing a card without one', async () => {
  const { boards, terminals } = agentFloor();
  for (const [why, list, line] of [
    ['a terminal list that throws', new Error('herdr is starting'), 'Agent state not read: herdr is starting'],
    ['a terminal list holding a state it does not know', [...terminals, agentTerminal('t99', { live: '/srv/o', state: 'busy' })],
      'Agent state not read: the terminal list is not one this view can read'],
  ]) {
    const tree = (await agentScene(boards, list)).render();
    assertProblemLine(tree, line);
    assert.deepEqual(tileView(tree, '/repos/p#20'), { strings: ['#20', 'Card 20'], marks: [CODEX_MARK], spins: [], lit: PLAIN }, `${why}: #20 falls back to its claim`);
  }
  for (const [why, programs, line] of [
    ['a program table that rejects', new Error('shell timed out'), 'Agent icons not read: shell timed out'],
    ['a program table that is not a list', {}, 'Agent icons not read: it is not a program list'],
  ]) {
    const tree = (await agentScene(boards, terminals, programs)).render();
    assertProblemLine(tree, line);
    assert.deepEqual(tileView(tree, '/repos/p#24'), { strings: ['Codex', '#24', 'Card 24'], marks: [], spins: [], lit: PLAIN }, `${why}: #24 shows its claim's runtime word`);
  }
  // A report's app is a field no tie reads, so a sibling's malformed one leaves the terminal list readable.
  const odd = { ...agentTerminal('t14', { live: '/srv/o', state: 'idle' }), report: { state: 'idle', app: 7 } };
  const oddTree = (await agentScene(boards, [...terminals, odd])).render();
  assert.ok(!strings(oddTree).some((line) => line.startsWith('Agent state not read')), `a malformed app is not an unread terminal list: ${strings(oddTree).join(' | ')}`);
  assert.deepEqual(tileView(oddTree, '/repos/p#20'), { strings: ['#20', 'Card 20', 'Building now'], marks: [CLAUDE_MARK], spins: [900], lit: PLAIN },
    "a sibling's malformed app leaves #20 tied to t1");

  const asked = (card, fields) => [floorCard(card, 'Asks', 'In progress', { waitsOn: 'question', ...fields })];
  // The cache text leaves an undefined key out, so w1's and w2's cards have no `worktree` key.
  const rows = [
    floorBoard('w1', { waitsOnUnread: ['worktrees'], cards: asked(51, { worktree: undefined }) }),
    floorBoard('w2', { cards: asked(52, { worktree: undefined }) }),
    floorBoard('x1', { cards: [floorCard(53, 'Odd', 'In progress', { worktree: 7 })] }),
    floorBoard('x2', { cards: [floorCard(54, 'Odd', 'In progress', { claim: 'omarchy' })] }),
  ];
  const tree = (await agentScene(rows, [])).render();
  const building = (card) => [[], [], ['Blocking question', `#${card}`, 'Asks'], [], []];
  assert.deepEqual(floorGrid(tree), [
    [['w1', 'At least 1 need you', 'What cards wait on not read: worktrees', 'Agents in job worktrees not matched to cards: the worktree list was not read', 'Open board →'], ...building(51)],
    [['w2', 'At least 1 need you', "Agents in job worktrees not matched to cards: its queue reader's release predates worktree reading", 'Open board →'], ...building(52)],
    [['x1', 'Open board →'], [UNREADABLE_ENTRY]],
    [['x2', 'Open board →'], [UNREADABLE_ENTRY]],
  ], 'a worktree list not read is named and makes the count a floor; a worktree or claim the view cannot read makes the board unreadable');
});

test('the Floor lights a card whose agent waits on you and counts it once', async () => {
  const R = (card) => worktreeIn('r', card);
  const cards = [
    floorCard(40, 'Waits alone', 'In progress', { worktree: R(40) }),
    floorCard(41, 'Asks too', 'In progress', { waitsOn: 'question', worktree: R(41) }),
    floorCard(42, 'Builds', 'In progress', { worktree: R(42) }),
    floorCard(43, 'Paused', 'In progress', { waitsOn: 'usage-limit', worktree: R(43) }),
  ];
  // t19 comes first, so a card whose first tied terminal wins would read as building.
  const terminals = [
    agentTerminal('t19', { cwd: R(40), state: 'working' }),
    agentTerminal('t15', { live: R(40), state: 'blocked' }),
    agentTerminal('t16', { live: R(41), state: 'blocked' }),
    agentTerminal('t17', { live: R(42), state: 'working' }),
    agentTerminal('t18', { live: R(43), state: 'blocked' }),
  ];
  const tilesOf = (tree) => [40, 41, 42, 43].map((card) => tileView(tree, `/repos/r#${card}`));
  const view = (lines, spins, lit, marks) => ({ strings: lines, marks, spins, lit });
  const read = [
    view(['Agent waiting on you', '#40', 'Waits alone'], [], litIn('blocked'), [CLAUDE_MARK]),
    view(['Blocking question', '#41', 'Asks too', 'Agent waiting on you'], [], litIn('ansi5'), [CLAUDE_MARK]),
    view(['#42', 'Builds', 'Building now'], [900], PLAIN, [CLAUDE_MARK]),
    view(['Stopped at a usage limit', '#43', 'Paused', 'Agent waiting on you'], [], litIn('working'), [CLAUDE_MARK]),
  ];
  const projectCell = (tree) => floorGrid(tree)[0][0];

  const tree = (await agentScene([floorBoard('r', { cards })], terminals)).render();
  assert.deepEqual(tilesOf(tree), read, 'blocked outranks working; an agent waiting lights an unlit card in blocked and adds its line to a lit one, which keeps its kind');
  assert.deepEqual(projectCell(tree), ['r', '3 need you', 'Open board →'], 'three lit tiles, each counted once');

  const unread = (await agentScene([floorBoard('r', { cards })], new Error('herdr is starting'))).render();
  assert.deepEqual(tilesOf(unread), [
    view(['#40', 'Waits alone'], [], PLAIN, []),
    view(['Blocking question', '#41', 'Asks too'], [], litIn('ansi5'), []),
    view(['#42', 'Builds'], [], PLAIN, []),
    view(['Stopped at a usage limit', '#43', 'Paused'], [], litIn('working'), []),
  ], 'with no terminal list each card shows only its own kind, and no claim names an agent');
  assert.deepEqual(projectCell(unread), ['r', 'At least 2 need you', 'Open board →'], 'a terminal list not read makes the count a floor');

  const folderless = (await agentScene([floorBoard('r', { folder: null, cards })], terminals)).render();
  assert.deepEqual(tilesOf(folderless), read, 'the worktree ties hold without the folder');
  assert.deepEqual(projectCell(folderless), ['r', '3 need you', 'Open board →'],
    'no tie rule reads the folder, so a folder not read leaves the count exact and adds no line');
});

// new behaviour: a merge answer goes to the coordinator chat, so a merge awaiting push waits on the owner until it merges.
// Card 60 carries `answered: true`, the marker an older reader still sends where a card comment recorded the answer.
test('the Floor lights and counts a waiting merge whose answer was relayed', async () => {
  const cards = [
    floorCard(60, 'Relayed merge', 'Awaiting push', { waitsOn: 'merge', answered: true, worktree: worktreeIn('r', 60) }),
    floorCard(61, 'Waiting merge', 'Awaiting push', { waitsOn: 'merge' }),
  ];
  const terminals = [agentTerminal('t1', { live: worktreeIn('r', 60), state: 'working' })];
  const tree = (await agentScene([floorBoard('r', { cards })], terminals)).render();
  assert.deepEqual(floorGrid(tree), [[
    ['r', '2 need you', 'Open board →'],
    [],
    [],
    [],
    ['Merge awaiting your yes', '#60', 'Relayed merge', 'Building now', 'Merge awaiting your yes', '#61', 'Waiting merge'],
    [],
  ]], 'both merges stay in Awaiting your yes and both are counted');
  assert.deepEqual(tileView(tree, '/repos/r#60'), {
    strings: ['Merge awaiting your yes', '#60', 'Relayed merge', 'Building now'], marks: [CLAUDE_MARK], spins: [900], lit: litIn('ansi2'),
  }, 'the relayed merge is lit as a merge and keeps its agent line');
  assert.deepEqual(tileView(tree, '/repos/r#61'), {
    strings: ['Merge awaiting your yes', '#61', 'Waiting merge'], marks: [], spins: [], lit: litIn('ansi2'),
  }, 'the other merge is lit as before');
});

const BOARD_ID = 'fabraik-queue-board-';
const BOARD_COLUMN_IDS = ['needs', 'backlog', 'ready', 'progress', 'merged'].map((column) => `${BOARD_ID}column-${column}`);
const boardOf = (folder, cards, fields) => floorBoard(folder, { cards, ...fields });
const boardCard = (card, title, column, order, fields) => floorCard(card, title, column, { order, ...fields });
const boardColumnOf = (tree, column) => nodeWithId(tree, `${BOARD_ID}column-${column}`);
const boardColumns = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => BOARD_COLUMN_IDS.includes(node.elementId));
const titleOf = (tree, card) => nodeWithId(tree, `${BOARD_ID}title-${card}`);
const titlesIn = (node) => buttonsIn(node).filter((button) => button.elementId?.startsWith(`${BOARD_ID}title-`)).map(nameOf);
const boardCardOf = (tree, card) => nodeWithId(tree, `${BOARD_ID}card-${card}`);
const BADGE = /^(Next, card|Card) /;

async function boardScene(repository, cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, { view: 'board', repository });
  host.setCache(cache);
  await host.panel.load();
  return host;
}

test('the Board heads its project and places each card in its column, a proposal and an unknown column included', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(3, 'Unsorted', null, 1),
    boardCard(4, 'Build it', 'Ready', 1),
    boardCard(5, 'Proposed: Ready idea', 'Ready', 2),
    boardCard(6, 'Running', 'In progress', 1),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
    boardCard(9, 'Odd', 'Triage', 1),
  ];
  const boards = [boardOf('b', [boardCard(1, 'Elsewhere', 'Ready', 1)]), boardOf('a', cards)];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards })).render();
  const shown = strings(tree);
  assert.ok(shown.includes('a'), `the header shows a: ${shown.join(' | ')}`);
  assert.ok([...walk(tree)].some(([node]) => /^Read at \d\d:\d\d$/.test(flatText(node))), 'the header shows when the queue was read');
  assert.equal(sizeOf(tree, 'a'), 14, 'the folder name is 14');

  assert.deepEqual(boardColumns(tree).map((column) => strings(column).slice(0, 2)),
    [['NEEDS YOU', '0'], ['BACKLOG', '4'], ['READY TO BUILD', '1'], ['IN PROGRESS', '3'], ['MERGED', '0 new']], 'five columns in order, each with its count');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'backlog')), ['Later', 'Add a thing', 'Unsorted', 'Ready idea'],
    'Backlog holds Backlog, no column and every proposal, in board order');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'ready')), ['Build it'], 'Ready holds the Ready card that is no proposal');
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'progress')), ['Running', 'Merging one', 'Ship it'], 'In progress holds In progress, In review and Awaiting push');
  const suggested = 'Suggested card: accept or reject it in Needs you';
  assert.equal(strings(boardColumnOf(tree, 'backlog')).filter((line) => line === suggested).length, 2, 'each proposal says where it is answered');
  for (const line of ['Merging', 'Awaiting your yes']) assert.ok(strings(boardColumnOf(tree, 'progress')).includes(line), `In progress says ${line}`);
  assert.ok(strings(boardColumnOf(tree, 'needs')).includes('Nothing waiting on you'), 'an empty Needs you says so');
  const unknown = 'Card #9 is in Triage, which has no column here';
  assert.ok(shown.includes(unknown), 'a card in a column with no place is a problem line');
  assert.equal(colourOf(tree, unknown), 'foreground', 'the problem line is in the foreground');
  assert.ok(!boardColumns(tree).some((column) => strings(column).includes(unknown)), 'the problem line is in no column');
  assert.ok(!titlesIn(tree).includes('Odd') && !titlesIn(tree).includes('Elsewhere'), "neither that card nor another project's is drawn");
});

// new behaviour: the Board's columns are wells, each under a 2 high rule in its role, with an uppercase muted title and a tinted monospace count.
test("the Board's columns are five equal-width wells on surface, each under a 2 high rule in its role, with an uppercase muted title named in sentence case and a tinted monospace count", async () => {
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [boardCard(1, 'Later', 'Backlog', 1)])] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const expected = [
    ['needs', 'blocked', 'Needs you', '0'], ['backlog', 'idle', 'Backlog', '1'], ['ready', 'ansi5', 'Ready to build', '0'],
    ['progress', 'working', 'In progress', '0'], ['merged', 'ansi2', 'Merged', '0 new'],
  ];
  assert.equal(boardColumns(tree).length, 5, 'five columns');
  for (const [id, role, label, count] of expected) {
    const column = boardColumnOf(tree, id);
    assert.equal(called(column, 'flex_1').length, 1, `${label}: the well shares the width equally`);
    assert.deepEqual(called(column, 'flex_basis').at(-1), [0], `${label}: the well starts from no width, so its content never widens it`);
    assert.equal(lastCall(column, 'min_w'), 214, `${label}: the well is at least 214 wide`);
    assert.equal(lastCall(column, 'bg'), 'surface', `${label}: the well is on surface`);
    assert.equal(lastCall(column, 'rounded'), 8, `${label}: the well is rounded 8`);
    assert.equal(called(column, 'w').length, 0, `${label}: the well has no fixed width`);
    const rule = column.kids[0];
    assert.equal(lastCall(rule, 'h'), 2, `${label}: the first kid is a 2 high rule`);
    assert.equal(lastCall(rule, 'bg'), role, `${label}: the rule is in the ${role} role`);

    const title = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === label.toUpperCase());
    assert.ok(title, `${label}: the title is drawn in capitals: ${strings(column).join(' | ')}`);
    assert.equal(lastCall(title, 'text_size'), 11, `${label}: the title is 11`);
    assert.equal(called(title, 'font_semibold').length, 1, `${label}: the title is semibold`);
    assert.equal(lastCall(title, 'text_color'), 'muted', `${label}: the title is muted`);
    assert.equal(lastCall(title, 'accessibility_label'), label, `${label}: the title is named in sentence case`);

    const chip = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === count);
    assert.ok(chip, `${label}: the count ${count} is drawn alone`);
    assert.equal(lastCall(chip, 'bg'), `${role}26`, `${label}: the count is tinted in the role`);
    assert.equal(lastCall(chip, 'text_color'), 'foreground', `${label}: the count is in the foreground`);
    assert.equal(lastCall(chip, 'h'), 16, `${label}: the count is a 16 high compact chip`);
    assert.deepEqual(called(chip, 'font_family').at(-1), ['Fira Code'], `${label}: the count is monospace`);
  }
  const kanban = [...walk(tree)].map(([node]) => node).find((node) => node.kids.includes(boardColumnOf(tree, 'needs')));
  assert.equal(lastCall(kanban, 'p'), 10, 'the columns sit in 10 of padding');
  assert.equal(lastCall(kanban, 'gap'), 8, 'the columns are 8 apart');
});

// new behaviour: a column narrowed to its minimum keeps its header action whole by wrapping it to a second line.
test('a Board column header lets its action wrap below its title and count, so a narrow column never clips it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(), OK, {});
  const column = boardColumnOf(host.render(), 'merged');
  const action = nodeWithId(column, `${BOARD_ID}merged-seen-all`);
  assert.ok(action, 'the Merged column draws Mark all seen');
  const title = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === 'MERGED');
  assert.ok(title, 'the Merged column draws its title');
  const row = [...walk(column)].map(([node]) => node).filter((node) => drawnIn(node, title) && drawnIn(node, action)).at(-1);
  assert.ok(row && row !== column, 'the title and Mark all seen share a header row inside the column');
  assert.equal(lastCall(column, 'min_w'), 214, 'the column is at least 214 wide');
  assert.equal(called(row, 'flex_wrap').length, 1, 'the header row wraps, so Mark all seen drops below the title and count instead of being clipped');
});

// new behaviour: the mockup's unseen Merged card (.brd-card.l-done) leads its body with the "New" chip, the bare time in `dim`
// monospace and a ghost "✓" named for its merge and tooltipped "Mark as seen", under a `done` rule at its left; a seen card
// holds "merged at hh:mm" in `dim` and a muted title (`.brd-tbtn.muted`). Run on the graphite scene, where `dim` and `muted`
// differ; the 24 by 24 size of the check stays as the existing mark-seen test holds it.
test('a Merged entry not yet seen carries a done rule, a New chip, its time and a check to mark it seen, and a seen one its merge time and a muted title', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [unseen, seen] = MERGES;
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(), OK, { [SEEN_KEY]: { [mergeKey(seen)]: SEEN_NOW } });
  Object.assign(host, GRAPHITE_SCENE);
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  const entryOf = (merge) => nodeWithId(tree, `${BOARD_ID}merged-entry-${merge.sha}`);
  const ruleOf = (entry) => [...walk(entry)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));

  const open = entryOf(unseen);
  assert.ok(open, 'the unseen merge is drawn');
  const rule = ruleOf(open);
  assert.ok(rule, 'an unseen entry has a 3 wide rule');
  assert.equal(lastCall(rule, 'bg'), mockup.done, 'the rule is done');
  const chip = [...walk(open)].map(([node]) => node).find((node) => node.kids.includes('New'));
  assert.ok(chip, 'an unseen entry draws its New chip');
  const check = nodeWithId(tree, `${BOARD_ID}merged-seen-${unseen.sha}`);
  assert.ok(check, 'an unseen entry draws its check');
  assert.deepEqual(flowOf(nodeWithId(tree, `${BOARD_ID}merged-line-${unseen.sha}`)), ['New', unseen.time, '✓'],
    'the line reads the chip, the bare time, then the check');
  assert.equal(colourOf(open, unseen.time), mockup.dim, 'the time is dim');
  assert.equal(sizeOf(open, unseen.time), 11, 'the time is 11');
  assert.equal(pathTo(open, unseen.time).flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', 'the time is monospace');
  assert.deepEqual(strings(check), ['✓'], 'the check holds the glyph alone');
  assert.equal(labelOf(check), `Mark ${unseen.subject} as seen`, 'the check is named for its merge');
  assert.equal(tooltipOf(check), 'Mark as seen', 'the check is tooltipped Mark as seen');
  assert.equal(lastCall(check, 'border_color'), `${mockup.foreground}00`, 'the check is a ghost control, its outline clear at rest');
  assert.equal(colourOf(open, unseen.subject), mockup.foreground, 'an unseen title is in foreground');

  const done = entryOf(seen);
  assert.ok(done, 'the seen merge is drawn');
  assert.equal(ruleOf(done), undefined, 'a seen entry has no rule');
  assert.ok(![...walk(done)].some(([node]) => node.kids.includes('New')), 'a seen entry has no New chip');
  assert.equal(colourOf(done, `merged at ${seen.time}`), mockup.dim, 'a seen entry holds its merge time in dim');
  assert.equal(colourOf(done, seen.subject), mockup.muted, 'a seen title is muted');
});

// new behaviour: the mockup's Merged column ends in a footer slot (.brd-cfoot: 8 by 6 padding, a top border) holding a
// full-width outlined "Show all n merges" of at least 26 high; the control no longer sits in the list.
test("the Merged column's Show all control fills a footer below its list", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = [...MERGES, mergeOf('a'.repeat(40), 'Third merge (#14)', '09:30'), mergeOf('b'.repeat(40), 'Fourth merge (#15)', '09:40')];
  const host = await seenScene(MERGE_VIEW_PROPS[2], mergeCache(merges), OK, {});
  Object.assign(host, GRAPHITE_SCENE);
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  const column = boardColumnOf(tree, 'merged');
  const list = nodeWithId(tree, `${BOARD_ID}list-merged`);
  const more = nodeWithId(tree, `${BOARD_ID}merged-more`);
  assert.ok(list && more, 'the column draws its list and its Show all control');
  assert.equal(nameOf(more), 'Show all 4 merges', 'the control names the whole count');
  assert.ok(!drawnIn(list, more), 'the control is not in the list');
  const footer = column.kids.find((kid) => typeof kid !== 'string' && drawnIn(kid, more));
  assert.ok(footer, 'the control sits in a footer of the column');
  assert.ok(column.kids.indexOf(footer) > column.kids.indexOf(list), 'the footer follows the list');
  assert.deepEqual(called(footer, 'border_t').at(-1), [1], 'the footer has a 1 high top border');
  assert.equal(lastCall(footer, 'border_color'), mockup.border, 'the footer border is in border');
  assert.deepEqual([lastCall(footer, 'px'), lastCall(footer, 'py')], [8, 6], 'the footer pads 8 across and 6 down');
  assert.equal(lastCall(more, 'min_h'), 26, 'the control is at least 26 high');
  assert.equal(called(more, 'w_full').length, 1, 'the control fills the footer');
  assert.equal(lastCall(more, 'border_color'), mockup.border, 'the control is outlined in border');
});

// Every Coordinator line card 858's plan writes, so a test can see that a view draws exactly one of them.
const COORDINATOR_LINES = ['Coordinator working', 'Coordinator waiting on you', 'Coordinator done', 'Coordinator idle', 'Coordinator starting',
  "No Coordinator tab in this project's space", 'Coordinator not running', 'No Herdr space for this project',
  "Coordinator state unread: Herdr is still loading this computer's spaces", "Coordinator state unread: Herdr reports this computer's layout unavailable",
  'Coordinator state unread: two spaces open this folder'];
// The strings a tree shows as lines: a Coordinator line's muted label is drawn apart from its state word, so the two join.
const shownLines = (shown) => shown.flatMap((text, index) => {
  if (text === 'Coordinator ') return [`${text}${shown[index + 1]}`];
  return shown[index - 1] === 'Coordinator ' ? [] : [text];
});

test("ANTI-REGRESSION: a project with no lead shows its own Coordinator's state from Herdr's live panes, never no lead running, and says why where it cannot be read", async () => {
  const project = (tabs) => herdrSpace('s1', '/repos/a', tabs);
  const jobs = herdrTab('s1-jobs', 'Jobs');
  const coordinator = herdrTab('s1-coordinator', 'Coordinator');
  // Another project's space, whose Coordinator works, and another computer whose layout is not read: neither is this
  // project's.
  const other = herdrSpace('s9', '/repos/other', [herdrTab('s9-coordinator', 'Coordinator')]);
  const machines = (layout) => [{ name: null, layout }, { name: 'mac', layout: layout === 'ready' ? 'unavailable' : 'ready' }];
  const scene = (status) => {
    // An agent in another tab of the space, and the other project's Coordinator, each in a state this case does not show.
    const elsewhere = status === 'blocked' ? 'done' : 'blocked';
    return { spaces: [other, project([jobs, coordinator])], machines: machines('ready'), panes: [
      herdrPane('p9', 's9-coordinator', elsewhere), herdrPane('p2', 's1-jobs', elsewhere),
      herdrPane('p0', 's1-coordinator', null, SHELL_PROGRAM), herdrPane('p1', 's1-coordinator', status),
    ] };
  };
  /** @type {[string, { spaces: object[], machines: object[], panes: object[] }, string][]} */
  const cases = [
    ['a working Coordinator', scene('working'), 'Coordinator working'],
    ['a Coordinator waiting on you', scene('blocked'), 'Coordinator waiting on you'],
    ['a Coordinator that finished', scene('done'), 'Coordinator done'],
    ['an idle Coordinator', scene('idle'), 'Coordinator idle'],
    ['a Coordinator that reports no state yet', scene(null), 'Coordinator starting'],
    ['a space with no Coordinator tab', { spaces: [other, project([jobs])], machines: machines('ready'),
      panes: [herdrPane('p9', 's9-coordinator', 'working'), herdrPane('p2', 's1-jobs', 'working')] }, "No Coordinator tab in this project's space"],
    ['a Coordinator tab holding only a shell', { spaces: [other, project([jobs, coordinator])], machines: machines('ready'),
      panes: [herdrPane('p9', 's9-coordinator', 'working'), herdrPane('p2', 's1-jobs', 'working'), herdrPane('p0', 's1-coordinator', null, SHELL_PROGRAM)] },
    'Coordinator not running'],
    ['an empty Coordinator tab', { spaces: [other, project([coordinator])], machines: machines('ready'), panes: [herdrPane('p9', 's9-coordinator', 'working')] },
      'Coordinator not running'],
    ['no space for the project', { spaces: [other], machines: machines('ready'), panes: [herdrPane('p9', 's9-coordinator', 'working')] },
      'No Herdr space for this project'],
    ["this computer's spaces still loading", { spaces: [], machines: machines('loading'), panes: [] },
      "Coordinator state unread: Herdr is still loading this computer's spaces"],
    ["this computer's layout unavailable", { spaces: [], machines: machines('unavailable'), panes: [] },
      "Coordinator state unread: Herdr reports this computer's layout unavailable"],
    ['two spaces on its folder', { spaces: [project([coordinator]), herdrSpace('s2', '/repos/a', [jobs])], machines: machines('ready'),
      panes: [herdrPane('p1', 's1-coordinator', 'working')] }, 'Coordinator state unread: two spaces open this folder'],
  ];
  for (const [why, { spaces, panes, machines: layouts }, line] of cases) {
    const board = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] });
    Object.assign(board, { spaceList: spaces, paneList: panes, machineList: layouts });
    const shown = strings(board.render());
    assert.deepEqual(shownLines(shown).filter((text) => COORDINATOR_LINES.includes(text)), [line], `${why}: the Board header says ${line}: ${shown.join(' | ')}`);
    assert.ok(!shown.some((text) => text.includes('No lead running here')), `${why}: the Board never says no lead runs here`);

    const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a')] });
    Object.assign(floor, { spaceList: spaces, paneList: panes, machineList: layouts });
    const row = floorGrid(floor.render())[0][0];
    assert.ok(!row.some((text) => text.includes('No lead running here')), `${why}: the Floor never says no lead runs here`);
    if (line.startsWith('Coordinator state unread: ')) assert.ok(row.includes(line), `${why}: the Floor names why it was not read: ${row.join(' | ')}`);
  }
});

test('ANTI-REGRESSION: a Coordinator tab holding agents in several states says working over done, and waiting on you over both', async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  for (const [states, line] of /** @type {[string[], string][]} */ ([
    [['done', 'working'], 'Coordinator working'],
    [['working', 'done'], 'Coordinator working'],
    [['idle', 'done', 'working'], 'Coordinator working'],
    [['working', 'blocked'], 'Coordinator waiting on you'],
    [['done', 'working', 'blocked'], 'Coordinator waiting on you'],
  ])) {
    const board = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] });
    Object.assign(board, { spaceList: spaces, paneList: states.map((status, n) => herdrPane(`p${n}`, 's1-coordinator', status)) });
    const shown = strings(board.render());
    assert.deepEqual(shownLines(shown).filter((text) => COORDINATOR_LINES.includes(text)), [line], `panes ${states.join(', ')}: the Board header says ${line}: ${shown.join(' | ')}`);
  }
});

test('1211 the Decisions tile saves Antigravity and offers Open Antigravity once only where Herdr lists it installed', async () => {
  const repository = '/repos/a';
  const ANTIGRAVITY = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true, run: ['agy'], installed: true };
  const listed = [...KNOWN_AGENTS, ANTIGRAVITY];
  const missing = [...KNOWN_AGENTS, { ...ANTIGRAVITY, installed: false }];
  const optedIn = { runtime: 'antigravity', installed: ['claude', 'codex', 'antigravity'] };
  const button = 'Open Antigravity once';
  // The row is expanded first, so its Coordinator controls are drawn.
  const sceneOf = async (coordinator, programs) => expandDockRow(await decisionsAgentScene([], [{ repository, folder: repository, cards: [], moves: true, places: true, coordinator }], programs), 'a');
  const openers = (tree) => buttonsIn(tree).filter((found) => controlName(found) === button);
  const opens = (tree) => buttonsIn(tree).map(controlName).filter((name) => name?.startsWith('Open ')).sort();

  const host = await sceneOf(optedIn, listed);
  const tree = host.render();
  assert.ok(strings(tree).includes('Saved default: Antigravity'), `the saved Antigravity default is drawn: ${strings(tree).join(' | ')}`);
  assert.equal(colourOf(tree, 'Saved default: Antigravity'), 'muted');
  assert.deepEqual(openers(tree).map(isDisabled), [false], 'one enabled Open Antigravity once control is drawn');
  assert.deepEqual(opens(tree), ['Open Antigravity once', 'Open Claude Code once', 'Open Codex once'], 'Claude and Codex keep their controls');
  await host.click(openers(tree)[0]);
  assert.deepEqual(ran(host), [queueCall('open-coordinator', repository, 'antigravity')]);
  assert.ok(strings(host.render()).includes('Requested Antigravity for this session.'));

  const absent = (await sceneOf(optedIn, missing)).render();
  assert.deepEqual(openers(absent), [], 'no control where Herdr lists Antigravity as not installed');
  assert.ok(strings(absent).includes('Antigravity is not installed on this machine.'), strings(absent).join(' | '));
  assert.equal(colourOf(absent, 'Antigravity is not installed on this machine.'), 'muted');

  const unread = (await sceneOf(optedIn, new Error('herdr is starting'))).render();
  assert.deepEqual(openers(unread), [], 'no control where the program list is unread');
  assert.ok(strings(unread).includes('Antigravity availability not read: herdr is starting'), strings(unread).join(' | '));

  const unsaved = (await sceneOf({ runtime: 'claude', installed: ['claude', 'codex'] }, listed)).render();
  assert.deepEqual(openers(unsaved), [], 'no control without the opt-in');
  assert.doesNotMatch(strings(unsaved).join('\n'), /Antigravity/, 'no Antigravity line without the opt-in');
  assert.deepEqual(opens(unsaved), ['Open Claude Code once', 'Open Codex once']);

  const tab = herdrTab('s1-coordinator', 'Coordinator');
  const running = await sceneOf(optedIn, listed);
  Object.assign(running, { spaceList: [herdrSpace('s1', repository, [tab])], paneList: [herdrPane('p1', tab.id, 'idle', { ...CLAUDE_CODE, key: 'antigravity', name: 'Antigravity' })] });
  const busy = running.render();
  assert.deepEqual(openers(busy).map(isDisabled), [true], 'a running agy pane disables opening');
  assert.ok(strings(busy).includes('Coordinator is already open.'), strings(busy).join(' | '));
});

test('1211 the Decisions tile offers Antigravity only from a consistent saved choice and one readable program entry', async (t) => {
  const repository = '/repos/a';
  const ANTIGRAVITY = { key: 'antigravity', name: 'Antigravity', icon: 'icons/antigravity.svg', tint: false, agent: true, run: ['agy'], installed: true };
  const button = 'Open Antigravity once';
  // The row is expanded first, so its Coordinator controls are drawn.
  const sceneOf = async (coordinator, programs) => expandDockRow(await decisionsAgentScene([], [{ repository, folder: repository, cards: [], moves: true, places: true, coordinator }], programs), 'a');
  const opens = (tree) => buttonsIn(tree).map(controlName).filter((name) => name?.startsWith('Open '));
  const inconsistentChoices = [{ runtime: 'claude', installed: ['claude', 'antigravity'] }, { runtime: 'antigravity', installed: ['claude'] }];

  for (const inconsistent of inconsistentChoices) {
    const tree = (await sceneOf(inconsistent, [...KNOWN_AGENTS, ANTIGRAVITY])).render();
    assert.ok(strings(tree).join('\n').includes('invalid coordinator settings'), `${JSON.stringify(inconsistent)}: ${strings(tree).join(' | ')}`);
    assert.ok(!opens(tree).includes(button), `${JSON.stringify(inconsistent)} draws no ${button}`);
  }

  const saved = { runtime: 'antigravity', installed: ['claude', 'antigravity'] };
  const { installed, ...withoutInstalled } = ANTIGRAVITY;
  for (const programs of [[...KNOWN_AGENTS, withoutInstalled], [...KNOWN_AGENTS, ANTIGRAVITY, { ...ANTIGRAVITY, installed: false }]]) {
    const tree = (await sceneOf(saved, programs)).render();
    const note = strings(tree).find((line) => line.startsWith('Antigravity availability not read:'));
    assert.ok(note, strings(tree).join(' | '));
    assert.equal(colourOf(tree, note), 'muted');
    assert.ok(!opens(tree).includes(button), `no ${button} control`);
    assert.ok(opens(tree).includes('Open Claude Code once'), 'Claude keeps its control');
  }

  const root = realpathSync(temporaryFolder(t, 'herdr-coordinator-'));
  const { home, cache } = releasedHome(t, [root]);
  for (const coordinator of inconsistentChoices) {
    await refresh({ home, runCollector: () => collectorDocument({ board: { cards: [], moves: true, places: true, coordinator } }), terminals: NO_TERMINALS });
    assert.deepEqual(cache().boards[0].coordinator, { unread: 'the queue reader returned invalid coordinator settings' }, JSON.stringify(coordinator));
  }
});

test('a coordinator line draws its label muted and its state word in the foreground on the Decisions dock row, which draws a Coordinator not waiting on you wholly muted, and the Board header and the Floor row draw it as one pill', async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  // A blocked Coordinator, since the Floor row draws a coordinator line only when it waits on the owner.
  const scene = (host) => Object.assign(host, { spaceList: spaces, paneList: [herdrPane('p1', 's1-coordinator', 'blocked')], machineList: [{ name: null, layout: 'ready' }] });
  const board = scene(await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [])] })).render();
  const floor = scene(await floorScene({ ...panelCache([]), boards: [floorBoard('a')] })).render();
  const decisions = scene(await decisionsScene({ ...panelCache([]), boards: [boardOf('a', [])] })).render();
  assert.equal(colourOf(decisions, 'Coordinator '), 'muted', 'the Decisions dock row: the label is muted');
  assert.equal(colourOf(decisions, 'waiting on you'), 'foreground', 'the Decisions dock row: the state word is in the foreground');
  // The Board header's and the Floor row's pill read in their role's text shade, which is the foreground on Herdr's own colours.
  for (const [why, tree] of [['the Board header', board], ['the Floor row', floorRows(floor)[0][0]]]) {
    assert.equal(colourOf(tree, 'Coordinator waiting on you'), 'foreground', `${why}: the pill reads label and state as one`);
  }
  // The Decisions dock row draws a Coordinator that is not waiting on the owner wholly muted.
  const working = Object.assign(await decisionsScene({ ...panelCache([]), boards: [boardOf('a', [])] }),
    { spaceList: spaces, paneList: [herdrPane('p1', 's1-coordinator', 'working')], machineList: [{ name: null, layout: 'ready' }] }).render();
  assert.equal(colourOf(working, 'Coordinator working'), 'muted', 'the Decisions dock row: a working Coordinator is muted');
});

test('929 dispatches one coordinator open from a registered project', async (t) => {
  const scratch = realpathSync(temporaryFolder(t, 'herdr-coordinator-'));
  const repository = join(scratch, 'Project With Spaces');
  const unlisted = join(scratch, 'Unlisted');
  const escaped = join(scratch, 'Escaped');
  const alias = join(scratch, 'Alias');
  const record = join(scratch, 'calls.jsonl');
  const stub = `import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(record)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2), input: readFileSync(0, 'utf8') }) + '\\n');
if (process.argv.at(-1) === 'claude') {
  console.log('Coordinator is already open.');
  process.exitCode = 5;
}`;
  for (const root of [repository, unlisted]) {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'scripts', 'coordinator.mjs'), stub);
  }
  mkdirSync(escaped);
  symlinkSync(join(unlisted, 'scripts'), join(escaped, 'scripts'), 'junction');
  symlinkSync(repository, alias, 'junction');
  const { home } = releasedHome(t, [repository, alias, escaped]);
  rmSync(alias, { recursive: true });
  symlinkSync(unlisted, alias, 'junction');
  const cli = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], {
    encoding: 'utf8', input: 'this must not reach the opener', timeout: 10_000,
  });
  const opened = cli('open-coordinator', repository, 'codex');
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  const antigravity = cli('open-coordinator', repository, 'antigravity');
  assert.equal(antigravity.status, 0, antigravity.stdout + antigravity.stderr);
  const already = cli('open-coordinator', repository, 'claude');
  assert.equal(already.status, 5, already.stdout + already.stderr);
  assert.match(already.stdout + already.stderr, /already open/i);
  for (const [root, reason] of /** @type {[string, RegExp][]} */ ([[unlisted, /machine record does not list/], [alias, /Register the project's real root to open its Coordinator\./],
    [escaped, /coordinator\.mjs|opener/i]])) {
    const fail = cli('open-coordinator', root, 'codex');
    assert.equal(fail.status, 1, fail.stdout + fail.stderr);
    assert.match(fail.stdout + fail.stderr, reason);
  }
  for (const args of [[], [repository], [repository, 'other'], [repository, 'codex', '--login', 'octocat']]) {
    const bad = cli('open-coordinator', ...args);
    assert.deepEqual({ status: bad.status, stderr: bad.stderr }, { status: 2, stderr: QUEUE_USAGE });
  }
  assert.deepEqual(readFileSync(record, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), [
    { cwd: repository, args: ['open', '--runtime', 'codex'], input: '' },
    { cwd: repository, args: ['open', '--runtime', 'antigravity'], input: '' },
    { cwd: repository, args: ['open', '--runtime', 'claude'], input: '' },
  ], 'each allowed press starts one opener with fixed arguments, and refusals start none');

  const { home: panelHome, cache: panelCacheRead } = releasedHome(t, [repository]);
  // The project's dock row is expanded first, so its Coordinator controls are drawn.
  const expandedScene = async (/** @type {Parameters<typeof decisionsScene>} */ ...args) => expandDockRow(await decisionsScene(...args), 'Project With Spaces');
  const claude = 'Open Claude Code once';
  const codex = 'Open Codex once';
  const saved = { runtime: 'claude', installed: ['claude', 'codex'] };
  const github = { cards: [], moves: true, places: true, coordinator: saved };
  const refreshWith = async (runCollector) => {
    await refresh({ home: panelHome, runCollector, terminals: NO_TERMINALS });
    return panelCacheRead();
  };
  const scene = (/** @type {{ runtime?: string, installed?: string[], unread?: string }} */ coordinator = saved, /** @type {Exec} */ execResult = OK) => expandedScene({ ...panelCache([]), boards: [
    { ...github, repository, folder: repository, coordinator },
  ] }, execResult);
  const controls = (tree) => buttonsIn(tree).filter((button) => [claude, codex].includes(controlName(button)));
  const enabled = (tree) => controls(tree).filter((button) => !isDisabled(button)).map(controlName);
  const refuses = async (host, reason) => {
    const tree = host.render();
    if (reason) assert.match(strings(tree).join('\n'), reason);
    assert.deepEqual(enabled(tree), []);
    for (const button of controls(tree)) await host.click(button);
    assert.deepEqual(ran(host), []);
    assert.deepEqual(host.runs, []);
  };

  const cacheWithBoth = await refreshWith(() => collectorDocument({ board: github }));
  assert.deepEqual(cacheWithBoth.boards[0].coordinator, saved, 'refresh keeps the valid optional field');
  const replies = [];
  const host = await expandedScene(cacheWithBoth, () => new Promise((resolve) => replies.push(resolve)));
  const tree = host.render();
  for (const line of ['Nothing for you', 'Saved default: Claude Code', 'Choose for this session']) {
    assert.ok(strings(tree).includes(line), line);
  }
  assert.equal(colourOf(tree, 'Saved default: Claude Code'), 'muted');
  assert.deepEqual(enabled(tree), [claude, codex]);
  for (const button of controls(tree)) {
    assert.deepEqual([called(button, 'h').at(-1), called(button, 'px').at(-1), called(button, 'border_1').length], [[24], [8], 1]);
  }
  assert.deepEqual(ran(host), [], 'render starts no executor');
  const opening = host.click(named(tree, codex));
  await new Promise(setImmediate);
  const pending = host.render();
  assert.ok(strings(pending).includes('Opening…'));
  assert.deepEqual(enabled(pending), []);
  await host.click(named(pending, claude));
  const duplicate = host.click(named(tree, codex)); // A second click using the previous rendered control also refuses.
  assert.deepEqual(ran(host), [queueCall('open-coordinator', repository, 'codex')]);
  assert.deepEqual(host.runs, [], 'the mod uses no direct Herdr command');
  replies[0](OK);
  await Promise.all([opening, duplicate]);
  const requestText = strings(host.render());
  assert.ok(requestText.includes('Requested Codex for this session.'));
  assert.ok(requestText.includes('Saved default: Claude Code'));
  assert.ok(!requestText.includes('Opening…'));

  const single = await scene({ runtime: 'codex', installed: ['codex'] });
  assert.ok(strings(single.render()).includes('Saved default: Codex'));
  assert.deepEqual(enabled(single.render()), [codex]);

  const legacy = await expandedScene(await refreshWith(() => collectorDocument({ board: { ...github, coordinator: undefined } })));
  await refuses(legacy, /Saved default unavailable\. Refresh after updating this project's Fabraik release\./);
  await refuses(await scene({ unread: 'settings could not be read' }), /settings could not be read/);
  for (const [runtime, savedLabel, installed, installedLabel, button] of [
    ['codex', 'Codex', 'claude', 'Claude Code', claude],
    ['claude', 'Claude Code', 'codex', 'Codex', codex],
  ]) {
    const unavailable = { runtime, installed: [installed] };
    const cache = await refreshWith(() => collectorDocument({ board: { ...github, coordinator: unavailable } }));
    assert.deepEqual(cache.boards[0].coordinator, unavailable, 'refresh keeps the unavailable saved default');
    for (const fallback of [await expandedScene(cache), await scene(unavailable)]) {
      const view = fallback.render();
      assert.ok(strings(view).includes(`Saved default: ${savedLabel}`));
      assert.ok(strings(view).includes('The saved default is unavailable because it is not installed.'));
      assert.deepEqual(controls(view).map(controlName), [button]);
      assert.deepEqual(enabled(view), [button]);
      await fallback.click(named(view, button));
      assert.deepEqual(ran(fallback), [queueCall('open-coordinator', repository, installed)]);
      assert.ok(strings(fallback.render()).includes(`Requested ${installedLabel} for this session.`));
    }
  }
  const unknown = { runtime: 'other', installed: ['claude'] };
  const corrupt = await refreshWith(() => collectorDocument({ board: { ...github, coordinator: unknown } }));
  assert.deepEqual(corrupt.boards[0].coordinator, { unread: 'the queue reader returned invalid coordinator settings' });
  await refuses(await expandedScene(corrupt), /invalid coordinator settings/);
  await refuses(await scene(unknown), /invalid coordinator settings/);
  const boardOutage = await refreshWith(() => collectorDocument({ board: null,
    sources: [{ name: 'board', ok: false, error: 'board access denied' }] }));
  await refuses(await expandedScene(boardOutage), /board access denied/);
  const collectorOutage = await refreshWith(() => { throw new Error('collector stopped'); });
  await refuses(await expandedScene(collectorOutage), /the queue reader failed: collector stopped/);

  const project = (tabs) => herdrSpace('s1', repository, tabs);
  const tab = herdrTab('s1-coordinator', 'Coordinator');
  const shell = herdrPane('p1', tab.id, null, SHELL_PROGRAM);
  for (const [spaces, panes] of [[[project([herdrTab('jobs', 'Jobs')])], []], [[project([tab])], [shell]]]) {
    const available = await scene();
    Object.assign(available, { spaceList: spaces, paneList: panes });
    assert.deepEqual(enabled(available.render()), [claude, codex]);
    assert.deepEqual(ran(available), []);
  }
  for (const state of ['working', 'idle', 'done', 'blocked', null]) {
    const live = await scene();
    Object.assign(live, { spaceList: [project([tab])], paneList: [herdrPane('p1', tab.id, state)] });
    await refuses(live, /Coordinator is already open\./);
  }
  for (const [spaces, panes] of [
    [[project([tab])], []],
    [[project([tab, tab])], [shell]],
    [[project([tab, herdrTab('s1-duplicate', 'Coordinator')])], [shell]],
    [[project([tab])], [shell, shell]],
    [[project([{ ...tab, id: null }])], [shell]],
    [[project([tab])], [{ ...shell, program: null }]],
    [[project([tab])], [herdrPane('p1', tab.id, null, { ...SHELL_PROGRAM, shell: false })]],
    [[project([tab])], [herdrPane('p1', tab.id, 'working', SHELL_PROGRAM)]],
  ]) {
    const unread = await scene();
    Object.assign(unread, { spaceList: spaces, paneList: panes });
    await refuses(unread, /Coordinator state unread: \S/);
  }
  const loading = await scene();
  loading.machineList = [{ name: null, layout: 'loading' }];
  await refuses(loading, /Coordinator state unread: Herdr is still loading/);

  for (const [code, cause] of /** @type {[number, string][]} */ ([[1, 'opener could not fetch settings'], [5, 'Coordinator is already open.']])) {
    const failed = await scene(saved, () => ({ code, stdout: code === 5 ? cause : '', stderr: code === 1 ? cause : '' }));
    const buttons = failed.render();
    if (code === 5) assert.deepEqual(enabled(buttons), [claude, codex]);
    await failed.click(named(buttons, claude));
    const result = failed.render();
    const lines = strings(result);
    const text = lines.join('\n');
    if (code === 5) {
      assert.ok(lines.includes(cause), text);
      assert.equal(colourOf(result, cause), 'muted');
    } else {
      assert.ok(text.includes(cause), text);
    }
    assert.doesNotMatch(text, /Requested Claude Code for this session|Opening…/);
    assert.deepEqual(ran(failed), [queueCall('open-coordinator', repository, 'claude')]);
    assert.deepEqual(failed.runs, []);
  }
});

// The cache's lines as a refresh writes them: the machine's first, then each repository's under its folder name.
const RECORD_LINE = 'not installed from a release';
const A_LINE = 'details could not be read: card 4: comments unavailable';
const B_LINE = 'details could not be read: card 9: comments unavailable';
const PROBLEMS_UNREADABLE = 'Project problems unreadable: the queue entry is not a list';
const projectProblemsCache = (fields = {}, boardFields = {}) => ({
  ...panelCache([]),
  problems: [RECORD_LINE, `a: ${A_LINE}`, `b: ${B_LINE}`],
  machineProblems: [RECORD_LINE],
  boards: [boardOf('a', [boardCard(1, 'Build it', 'Ready', 1)], { problems: [A_LINE], ...boardFields }), boardOf('b', [], { problems: [B_LINE] })],
  ...fields,
});

test("ANTI-REGRESSION: a Board draws its own project's problems and every machine-wide one, never another project's", async () => {
  for (const [project, own, others] of [['a', A_LINE, B_LINE], ['b', B_LINE, A_LINE]]) {
    const shown = strings((await boardScene(`/repos/${project}`, projectProblemsCache())).render());
    assert.ok(shown.some((text) => text.includes(own)), `Board ${project} draws its own problem: ${shown.join(' | ')}`);
    assert.ok(shown.some((text) => text.includes(RECORD_LINE)), `Board ${project} draws the machine's problem: ${shown.join(' | ')}`);
    assert.ok(!shown.some((text) => text.includes(others)), `Board ${project} draws no other project's problem: ${shown.join(' | ')}`);
  }
});

test('a Board with no board entry for its project because the machine record was not read says so, then the cause', async () => {
  const cause = 'Machine record unreadable: Unexpected end of JSON input';
  const tree = (await boardScene('/repos/a', { ...panelCache([]), problems: [cause], machineProblems: [cause], boards: [] })).render();
  const text = textOf(tree);
  const missing = text.indexOf('No board read for this project');
  assert.ok(missing >= 0, `the Board says no board was read for its project: ${strings(tree).join(' | ')}`);
  assert.ok(text.lastIndexOf(cause) > missing, `the record's cause follows it: ${strings(tree).join(' | ')}`);
  assert.deepEqual(boardColumns(tree), [], 'no column is drawn');
});

test('a Board with no board entry for its project because it has no queue reader says so, then its own cause and no other project\'s', async () => {
  const NO_READER = 'no queue reader: the Herdr add-on is off there or its release predates the panel';
  // As a refresh writes them: a readerless project has no board entry, and its cause is only in the whole list.
  const cache = {
    ...panelCache([]),
    problems: [RECORD_LINE, `a: ${NO_READER}`, `b: ${B_LINE}`, `c: ${NO_READER}`],
    machineProblems: [RECORD_LINE],
    boards: [boardOf('b', [], { problems: [B_LINE] })],
  };
  for (const [project, other] of [['a', 'c'], ['c', 'a']]) {
    const tree = (await boardScene(`/repos/${project}`, cache)).render();
    const text = textOf(tree);
    const shown = strings(tree).join(' | ');
    const missing = text.indexOf('No board read for this project');
    assert.ok(missing >= 0, `Board ${project} says no board was read for its project: ${shown}`);
    assert.ok(text.indexOf(NO_READER, missing) > missing, `Board ${project}'s own cause follows it: ${shown}`);
    assert.equal(text.split(NO_READER).length - 1, 1, `Board ${project} draws one no-reader cause, its own: ${shown}`);
    assert.ok(!text.includes(`${other}: ${NO_READER}`) && !text.includes(B_LINE), `Board ${project} draws no other project's cause: ${shown}`);
  }
});

test("a Board names its project's or the machine's problem list that is not a list instead of drawing none", async () => {
  for (const [why, cache] of [
    ['a board problems text', projectProblemsCache({}, { problems: 'details failed' })],
    ['a board problems object', projectProblemsCache({}, { problems: { 0: A_LINE } })],
    ['a machine problems text', projectProblemsCache({ machineProblems: RECORD_LINE })],
    ['a null machine problems', projectProblemsCache({ machineProblems: null })],
  ]) {
    const shown = strings((await boardScene('/repos/a', cache)).render());
    assert.ok(shown.some((text) => text.includes(PROBLEMS_UNREADABLE)), `${why}: ${PROBLEMS_UNREADABLE} is drawn: ${shown.join(' | ')}`);
  }
});

// new behaviour: a merge answer goes to the coordinator chat, so a card awaiting push says so until it merges. Card 60
// carries `answered: true`, the marker an older reader still sends where a card comment recorded the answer.
test('a Board card awaiting push says Awaiting your yes', async () => {
  const cards = [
    boardCard(60, 'Relayed merge', 'Awaiting push', 1, { waitsOn: 'merge', answered: true }),
    boardCard(61, 'Waiting merge', 'Awaiting push', 2, { waitsOn: 'merge' }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const lines = (card) => strings(boardCardOf(tree, card)).filter((line) => line === 'You answered this version' || line === 'Awaiting your yes');
  assert.deepEqual(lines(60), ['Awaiting your yes'], 'the relayed card still awaits your yes');
  assert.deepEqual(lines(61), ['Awaiting your yes'], 'the other card says what it said before');
});

test('the Board badges Ready cards by build rank, proposals unranked, and marks the first as next', async () => {
  const cards = [
    boardCard(5, 'Proposed: First idea', 'Ready', 1),
    boardCard(4, 'Top work', 'Ready', 2),
    boardCard(2, 'Second work', 'Ready', 3),
    boardCard(6, 'Third work', 'Ready', 4),
    boardCard(7, 'Not ready', 'Backlog', 1),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const ready = boardColumnOf(tree, 'ready');
  assert.deepEqual(titlesIn(ready), ['Top work', 'Second work', 'Third work'], 'Ready holds its cards in build order');
  assert.deepEqual([4, 2, 6].map((card) => strings(boardCardOf(tree, card)).includes('Next')), [true, false, false], 'the first ranked card alone is next');
  assert.deepEqual(strings(ready).filter((line) => BADGE.test(line)), [], 'no card carries a Card <n> label');
  for (const [card, rank, fill, text] of [[4, '1', 'ansi526', 'foreground'], [2, '2', 'surface', 'foreground'], [6, '3', 'surface', 'foreground']]) {
    const badge = pathTo(boardCardOf(tree, card), rank).at(-1);
    assert.deepEqual([called(badge, 'bg').at(-1)?.[0], called(badge, 'text_color').at(-1)?.[0]], [fill, text], `card ${card} carries rank ${rank} in ${fill}`);
  }
  assert.equal(colourOf(boardCardOf(tree, 4), 'Next'), 'foreground', 'the next label is in the foreground');
  assert.deepEqual(strings(boardColumnOf(tree, 'backlog')).filter((line) => BADGE.test(line) || /^\d+$/.test(line)), ['2'],
    'no card outside Ready carries a rank, the proposal included: the one number in Backlog is its count');
});

const lastCall = (node, name) => called(node, name).at(-1)?.[0];
// Each focus declare applied to a fresh element, as the kit applies it while the element has focus.
const declared = (node) => called(node, 'focus').flatMap(([declare]) => {
  const style = element('div');
  declare(style);
  return style.calls;
});
// The chip in `node` reading `label`: its label in the foreground on a tint of `role`, outlined in that tint and led by a dot in `role`.
function assertDottedChip(node, label, role, what) {
  const chip = pathTo(node, label).at(-1);
  assert.equal(lastCall(chip, 'bg'), `${role}26`, `${what}: the ${label} chip is tinted in the ${role} role`);
  assert.equal(lastCall(chip, 'border_color'), `${role}26`, `${what}: the ${label} chip is outlined in the ${role} role`);
  assert.equal(lastCall(chip, 'text_color'), 'foreground', `${what}: the ${label} chip reads in the foreground`);
  const dot = chip.kids.find((kid) => typeof kid !== 'string' && kid.kids.length === 0 && lastCall(kid, 'bg') === role);
  assert.ok(dot, `${what}: the ${label} chip is led by a dot in the ${role} role`);
}

// new behaviour: a Board card's meta row leads with its monospace reference, after a Ready card's rank badge, and names
// a blocked, merging or awaiting card's state as a dotted chip in its role.
test('a Board card leads with its monospace reference, a Ready card after its rank badge, the first in the Ready role and labelled Next, a blocked one ending in a Blocked chip and a card in review or awaiting push with its state as a chip', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(4, 'Top work', 'Ready', 1),
    boardCard(2, 'Second work', 'Ready', 2, { blockers: [4] }),
    boardCard(6, 'Third work', 'Ready', 3),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
  ];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const faceOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'font_family')).at(-1)?.[0];
  const assertReference = (card) => {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    const ref = `#${card}`;
    assert.equal(faceOf(node, ref), 'Fira Code', `card ${card}: ${ref} is monospace`);
    assert.equal(sizeOf(node, ref), 11, `card ${card}: ${ref} is 11`);
    assert.equal(colourOf(node, ref), 'muted', `card ${card}: ${ref} is muted`);
    return node;
  };

  for (const { card, rank, fill, outline, lead } of [{ card: 4, rank: '1', fill: 'ansi526', outline: 'ansi5', lead: ['1', 'Next', '#4'] },
    { card: 2, rank: '2', fill: 'surface', outline: 'border', lead: ['2', '#2', 'Blocked'] }, { card: 6, rank: '3', fill: 'surface', outline: 'border', lead: ['3', '#6'] }]) {
    const node = assertReference(card);
    assert.deepEqual(strings(node).slice(0, lead.length), lead, `card ${card}: the meta row reads ${lead.join(' ')}`);
    const badge = pathTo(node, rank).at(-1);
    const side = lastCall(badge, 'size') ?? (lastCall(badge, 'w') === lastCall(badge, 'h') ? lastCall(badge, 'w') : undefined);
    assert.equal(side, 20, `card ${card}: the badge is 20 x 20`);
    assert.equal(lastCall(badge, 'rounded'), 5, `card ${card}: the badge is rounded 5`);
    assert.equal(faceOf(node, rank), 'Fira Code', `card ${card}: the rank digit is monospace`);
    assert.equal(sizeOf(node, rank), 11, `card ${card}: the rank digit is 11`);
    assert.ok(pathTo(node, rank).some((found) => called(found, 'font_semibold').length > 0), `card ${card}: the rank digit is semibold`);
    assert.equal(colourOf(node, rank), 'foreground', `card ${card}: the rank digit is in the foreground`);
    assert.equal(lastCall(badge, 'bg'), fill, `card ${card}: the badge is on ${fill}`);
    assert.ok(called(badge, 'border_1').length > 0, `card ${card}: the badge is outlined`);
    assert.equal(lastCall(badge, 'border_color'), outline, `card ${card}: the badge is outlined in ${outline}`);
    assert.equal(strings(node).includes('Next'), card === 4, `card ${card}: only the first ranked card says Next`);
  }
  const next = boardCardOf(tree, 4);
  assert.equal(sizeOf(next, 'Next'), 10, 'Next is 10');
  assert.ok(pathTo(next, 'Next').some((found) => called(found, 'font_bold').length > 0), 'Next is bold');
  assert.equal(colourOf(next, 'Next'), 'foreground', 'Next is in the foreground');
  const blocked = boardCardOf(tree, 2);
  assertDottedChip(blocked, 'Blocked', 'blocked', 'card 2');
  assert.ok(pathTo(blocked, 'Blocked').some((found) => called(found, 'ml_auto').length > 0), 'card 2: the Blocked chip ends the meta row');

  for (const { card, lead } of [{ card: 1, lead: ['#1', 'Later'] }, { card: 7, lead: ['#7', 'Merging'] }, { card: 8, lead: ['#8', 'Awaiting your yes'] }]) {
    const node = assertReference(card);
    assert.deepEqual(strings(node).slice(0, 2), lead, `card ${card}: the card leads with ${lead.join(' ')}`);
  }
  assertDottedChip(boardCardOf(tree, 7), 'Merging', 'working', 'card 7');
  assertDottedChip(boardCardOf(tree, 8), 'Awaiting your yes', 'ansi2', 'card 8');
});

// new behaviour: a Board card marks its state with a 3 wide rule at its left, a proposal is dashed on surface, and a
// blocked note is a tinted box.
test('a Board card marks its state with a 3 wide rule at its left, a proposal is a dashed card on surface, and a blocked note is a tinted box', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(3, 'Proposed: Blocked idea', 'Backlog', 3, { blockers: [1] }),
    boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
    boardCard(6, 'Second work', 'Ready', 2),
    boardCard(5, 'Running', 'In progress', 1),
    boardCard(7, 'Merging one', 'In review', 1),
    boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
    boardCard(9, 'Stuck merge', 'In review', 2, { blockers: [6] }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const suggested = 'Suggested card: accept or reject it in Needs you';
  for (const [card, rule, proposal] of [[1, null, false], [2, 'accent26', true], [3, 'accent26', true], [4, 'blocked', false],
    [6, null, false], [5, null, false], [7, 'working', false], [8, 'ansi2', false], [9, 'blocked', false]]) {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    assert.equal(lastCall(node, 'rounded'), 6, `card ${card}: the card is rounded 6`);
    assert.ok(called(node, 'border_1').length > 0, `card ${card}: the card is outlined`);
    assert.equal(lastCall(node, 'border_color'), 'border', `card ${card}: the card is outlined in border`);
    assert.equal(lastCall(node, 'bg'), proposal ? 'surface' : 'raised', `card ${card}: the card is on ${proposal ? 'surface' : 'raised'}`);
    assert.equal(called(node, 'border_dashed').length > 0, proposal, `card ${card}: ${proposal ? 'a proposal is dashed' : 'the card is not dashed'}`);
    const first = node.kids[0];
    const ruled = typeof first !== 'string' && lastCall(first, 'w') === 3;
    if (rule === null) {
      assert.ok(!ruled, `card ${card}: the card carries no left rule`);
      continue;
    }
    assert.ok(ruled, `card ${card}: the first kid is a 3 wide rule`);
    assert.equal(lastCall(first, 'bg'), rule, `card ${card}: the rule is in ${rule}`);
    assert.ok(called(node, 'border_l').some(([width]) => width === 0), `card ${card}: the card draws no left outline beside its rule`);
  }
  for (const card of [2, 3]) {
    const node = boardCardOf(tree, card);
    assert.equal(colourOf(node, suggested), 'accent', `card ${card}: the proposal line is in accent`);
    assert.equal(sizeOf(node, suggested), 12, `card ${card}: the proposal line is 12`);
  }

  const next = boardCardOf(tree, 4);
  const box = [...walk(next)].map(([node]) => node).find((node) => lastCall(node, 'bg') === 'blocked14');
  assert.ok(box, `card 4: the blocked note is a box tinted blocked14: ${strings(next).join(' | ')}`);
  assert.equal(lastCall(box, 'px'), 7, 'the blocked note box is px 7');
  assert.equal(lastCall(box, 'py'), 6, 'the blocked note box is py 6');
  assert.equal(lastCall(box, 'rounded'), 5, 'the blocked note box is rounded 5');
  assert.ok(called(box, 'border_1').length > 0, 'the blocked note box is outlined');
  assert.equal(lastCall(box, 'border_color'), 'blocked26', 'the blocked note box is outlined in blocked26');
  assert.ok(flatText(box).includes('Blocked: waits for card '), 'the blocked note box holds its blocker line');
  assert.ok(strings(box).includes('Skipped until these blockers merge.'), 'the blocked note box holds its skipped line');
});

// existing behaviour: a proposal names itself a suggested card and never takes a column's state, as the Board did before the redesign.
test('a Board proposal carries no column state chip, whatever its tracker column', async () => {
  const cards = [
    boardCard(1, 'Proposed: Review idea', 'In review', 1, { waitsOn: 'suggested' }),
    boardCard(2, 'Proposed: Push idea', 'Awaiting push', 1, { waitsOn: 'suggested' }),
    boardCard(3, 'Merging one', 'In review', 1),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  for (const card of [1, 2]) {
    const lines = strings(boardCardOf(tree, card));
    assert.ok(lines.includes('Suggested card: accept or reject it in Needs you'), `card ${card} is a suggested card`);
    assert.ok(!lines.includes('Merging') && !lines.includes('Awaiting your yes'), `card ${card}: a proposal carries no column state chip`);
  }
  assert.ok(strings(boardCardOf(tree, 3)).includes('Merging'), 'card 3: an In review card still carries its state chip');
});

// new behaviour: a Board card's title and its blocker link rest with a clear outline and take a foreground outline on
// keyboard focus, so no box shows around them on a proposal's surface or inside a blocked note's tinted box.
test("a Board card's title and blocker link rest with a clear outline and outline in the foreground on focus", async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1),
    boardCard(2, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
    boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
  ];
  const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const blockerLink = buttonsIn(boardCardOf(tree, 4)).find((button) => button.elementId === `${BOARD_ID}blocker-4-1`);
  for (const [name, node] of [["card 2's title", titleOf(tree, 2)], ["card 4's title", titleOf(tree, 4)], ["card 4's blocker link", blockerLink]]) {
    assert.ok(node, `${name} is found`);
    assert.equal(called(node, 'border_color').at(-1)?.[0], 'foreground00', `${name} rests with a clear outline`);
    assert.ok(declared(node).some(([found, args]) => found === 'border_color' && args[0] === 'foreground'), `${name} outlines in the foreground on focus`);
  }
});

test('a Board blocker on the board links to its sheet, and one off the board is named without a link', async () => {
  const long = 'Base work '.repeat(12).trim();
  const cards = [boardCard(11, 'Needs both', 'Ready', 1, { blockers: [12, 3] }), boardCard(12, long, 'In progress', 1)];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const card = boardCardOf(tree, 11);
  const offBoard = 'Blocked: waits for card #3 to merge first. It is not on this board, so the panel cannot open it.';
  const shown = strings(card);
  for (const line of [offBoard, 'Blocked', 'Skipped until these blockers merge.']) assert.ok(shown.includes(line), `card 11 shows ${line}: ${shown.join(' | ')}`);
  const onBoard = `Blocked: waits for card #12, ${long} to merge first.`;
  assert.ok(flatText(card).replace(/\s+/g, ' ').includes(onBoard), `card 11 shows ${onBoard}: ${flatText(card)}`);
  const links = buttonsIn(card).filter((button) => button.elementId !== `${BOARD_ID}title-11`);
  assert.deepEqual(links.map(nameOf), ['#12'], 'one link, to the blocker on the board, covering only its number');
  assert.equal(colourOf(card, '#12'), 'foreground', 'the link reads in the blocked role text shade');
  assert.ok(pathTo(card, '#12').some((found) => called(found, 'font_semibold').length > 0), 'the link is semibold');
  assert.equal(pathTo(card, '#12').flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', 'the link is monospace');
  assert.ok(!buttonsIn(tree).some((button) => textOf(button).includes(offBoard)), 'the blocker off the board is no control');
  assert.equal(labelOf(titleOf(tree, 11)), '#11 Needs both. Blocked: waits for 12, 3', "the card's title names what it waits for");
  await host.click(links[0]);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #12', "the link opens the blocker's own sheet");
});

// The expectation is written by hand from card #850's third criterion and the Needs you title seen cramped in the drive:
// a Board card's title, a Needs you entry's title and a merged entry's title all wrap at the card title's 19px line height.
test("every title on the Board wraps at the card title's line height", async () => {
  const merged = [{ sha: 'm2', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }];
  const cards = [boardCard(4, 'Top work', 'Ready', 1), boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('merge', 5)]), boards: [boardOf('a', cards, { merged })] });
  const tree = host.render();
  const titles = [
    ['a Board card', nodeWithId(tree, `${BOARD_ID}title-4`), 'Top work', '17px'],
    ['a Needs you entry', nodeWithId(tree, `${BOARD_ID}needs-${keyOf(5)}`), 'a5', '19px'],
    ['a merged entry', nodeWithId(tree, `${BOARD_ID}merged-m2`), 'Merged one (#10)', '19px'],
  ];
  for (const [what, opener, text, height] of titles) {
    assert.ok(opener, `${what} is drawn`);
    assert.deepEqual(called(pathTo(opener, text).at(-1), 'line_height').at(-1), [height], `${what} wraps at the card title's line height`);
  }
});

// new behaviour: the strip sits on canvas under a blocked count chip, and each pill is round, led by a dot in its kind's role and ending in its monospace card number.
test('the Board strip sits on canvas with a blocked count chip and round pills, each led by a dot in its kind\'s role and ending in its monospace card number', async () => {
  const items = [
    inRepository('a', 'merge', 1),
    inRepository('b', 'merge', 5),
    inRepository('b', 'question', 6),
    inRepository('c', 'usage-limit', 2),
    inRepository('c', 'failure', 3),
  ];
  const boards = [
    boardOf('a', [boardCard(1, 'Ship a', 'Awaiting push', 1, { waitsOn: 'merge' })]),
    boardOf('b', [boardCard(5, 'Ship b', 'Awaiting push', 1, { waitsOn: 'merge' }), boardCard(6, 'Ask b', 'In progress', 1, { waitsOn: 'question' })]),
    boardOf('c', [boardCard(2, 'Stopped c', 'In progress', 1, { waitsOn: 'usage-limit' }), boardCard(3, 'Broke c', 'In progress', 2, { waitsOn: 'failure' })]),
  ];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  const strip = [...walk(tree)].find(([node]) => node.elementId?.startsWith(`${BOARD_ID}strip-`))?.[1];
  assert.ok(strip, `the strip is drawn: ${strings(tree).join(' | ')}`);
  assert.equal(lastCall(strip, 'bg'), 'canvas', 'the strip is on canvas');
  assert.ok(!called(strip, 'bg').some(([role]) => role === 'blocked14'), 'the strip is not tinted blocked');
  assert.deepEqual([lastCall(strip, 'h'), lastCall(strip, 'px'), lastCall(strip, 'gap')], [38, 12, 6], 'the strip is 38 high, pads 12 across and sets its parts 6 apart');
  assert.equal(called(strip, 'overflow_x_scrollbar').length, 1, 'the strip scrolls across');
  const lead = pathTo(strip, 'Also waiting on you').at(-1);
  assert.deepEqual([lastCall(lead, 'text_size'), called(lead, 'font_medium').length, called(lead, 'font_semibold').length], [11.5, 1, 0], 'the lead is 11.5 and medium, not semibold');
  assert.ok(pathTo(strip, 'Also waiting on you').some((found) => lastCall(found, 'text_color') === 'muted'), 'the lead is in the muted role');
  const chip = [...walk(strip)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === '4');
  assert.ok(chip, 'the count 4 is drawn alone');
  assert.equal(lastCall(chip, 'bg'), 'blocked26', 'the count chip is tinted in the blocked role');
  const pills = buttonsIn(strip).filter((button) => button.elementId?.startsWith(`${BOARD_ID}strip-`));
  assert.equal(pills.length, 3, 'three pills');
  for (const [pill, role, ref] of [[pills[0], 'ansi2', '#5'], [pills[1], 'ansi5', '#6'], [pills[2], 'working', '#2']]) {
    const name = nameOf(pill);
    assert.equal(lastCall(pill, 'rounded'), 12, `${name}: the pill is round`);
    assert.equal(lastCall(pill, 'h'), 24, `${name}: the pill is 24 high`);
    assert.equal(lastCall(pill, 'px'), 9, `${name}: the pill pads 9 across`);
    assert.equal(lastCall(pill, 'bg'), 'surface', `${name}: the pill is on surface`);
    assert.deepEqual([called(pill, 'border_1').length, lastCall(pill, 'border_color')], [1, 'border'], `${name}: the pill has a border`);
    assert.equal(lastCall(pill, 'text_size'), 11.5, `${name}: the pill text is 11.5`);
    const dot = pill.kids.find((kid) => typeof kid !== 'string' && kid.kids.length === 0);
    assert.ok(dot, `${name}: the pill leads with a dot`);
    assert.equal(lastCall(dot, 'bg'), role, `${name}: the dot is in the ${role} role`);
    assert.equal(lastCall(dot, 'size'), 6, `${name}: the dot is 6`);
    assert.deepEqual(called(pathTo(pill, ref).at(-1), 'font_family').at(-1), ['Fira Code'], `${name}: the card number is monospace`);
    assert.equal(pill.kids.at(-1) === ref || textOf(pill.kids.at(-1)).trim() === ref, true, `${name}: the card number ends the pill`);
  }
  assert.equal(called(named(tree, '1 more →'), 'border_color')[0]?.[0], 'foreground00', 'the 1 more control is a ghost control');
});

test("the Board strip counts other projects' waiting items and opens each in place", async () => {
  const items = [
    inRepository('a', 'merge', 1),
    inRepository('b', 'merge', 5),
    inRepository('b', 'question', 6),
    inRepository('c', 'usage-limit', 2),
    inRepository('c', 'failure', 3),
    { ...digestEntry, repository: '/repos/b' },
  ];
  const boards = [
    boardOf('a', [boardCard(1, 'Ship a', 'Awaiting push', 1, { waitsOn: 'merge' })]),
    boardOf('b', [boardCard(5, 'Ship b', 'Awaiting push', 1, { waitsOn: 'merge' }), boardCard(6, 'Ask b', 'In progress', 1, { waitsOn: 'question' })]),
    boardOf('c', [boardCard(2, 'Stopped c', 'In progress', 1, { waitsOn: 'usage-limit' }), boardCard(3, 'Broke c', 'In progress', 2, { waitsOn: 'failure' })]),
  ];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  const tree = host.render();
  assert.ok(strings(tree).includes('Also waiting on you'), `the strip leads with its words: ${strings(tree).join(' | ')}`);
  assert.ok(strings(tree).includes('4'), `the strip counts the other projects' waiting items apart from its words: ${strings(tree).join(' | ')}`);
  const chips = (drawn) => buttonsIn(drawn).filter((button) => button.elementId?.startsWith(`${BOARD_ID}strip-`));
  assert.deepEqual(chips(tree).map(nameOf), ['b: merge #5', 'b: question #6', 'c: stopped #2'], 'three chips, by short kind');
  assert.deepEqual(chips(tree).map(tooltipOf), ['Merge awaiting your yes, b card 5, b5', 'Blocking question, b card 6, b6', 'Stopped at a usage limit, c card 2, c2'],
    'each chip carries its full label as its tooltip');
  named(tree, '1 more');
  await host.click(chips(tree)[0]);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'b card #5', 'a chip opens its card in a sheet');
  assert.deepEqual(host.runs, [], 'in place, with no Herdr command');
  await host.press('escape');
  await host.click(named(host.render(), '1 more'));
  assert.deepEqual(host.overlays, [viewSpec('decisions', undefined)], 'the rest are in Decisions, over the window');
  assert.deepEqual(host.runs, [], 'which makes no space or tab');

  const alone = await boardScene('/repos/a', { ...panelCache([inRepository('a', 'merge', 1)]), boards });
  assert.ok(!strings(alone.render()).some((line) => line.startsWith('Also waiting on you')), 'no strip while nothing else waits');
});

// new behaviour: the plan's Header section follows the Also waiting lead with a compact blocked count, the compact count chip
// outlined in its tint, 6 sides and 10.5 text, where the plain chip has no outline, 5 sides and 11.
test("the Board's Also waiting strip counts its items in the compact count chip", async () => {
  const items = [inRepository('a', 'merge', 1), inRepository('b', 'merge', 5)];
  const boards = [
    boardOf('a', [boardCard(1, 'Ship a', 'Awaiting push', 1, { waitsOn: 'merge' })]),
    boardOf('b', [boardCard(5, 'Ship b', 'Awaiting push', 1, { waitsOn: 'merge' })]),
  ];
  const strip = [...walk((await boardScene('/repos/a', { ...panelCache(items), boards })).render())]
    .find(([node]) => node.elementId?.startsWith(`${BOARD_ID}strip-`))?.[1];
  assert.ok(strip, 'the strip is drawn');
  const chip = [...walk(strip)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === '1');
  assert.ok(chip, 'the count 1 is drawn alone');
  assert.equal(lastCall(chip, 'border_color'), 'blocked26', 'the count chip is outlined in the blocked tint');
  assert.equal(lastCall(chip, 'px'), 6, 'the compact count chip has 6 at its sides');
  assert.equal(lastCall(chip, 'text_size'), 10.5, 'the compact count chip text is 10.5');
});

// new behaviour: the plan's "Every interactive target is at least 24x24" and WCAG 2.2 target size minimum (2.5.8): each Board
// card title, Needs you entry title and Full scope link is at least 24 high, and a blocker link at least 24 wide as well.
test('every Board text control is at least 24 high, and a blocker link at least 24 wide', async () => {
  const cards = [boardCard(1, 'Stand-in in review', 'In review', 1), boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] })];
  const host = await boardScene('/repos/a', { ...needsCache([queueItem('suggested', 8, { scope: 'Scope one' })]), boards: [boardOf('a', cards)] });
  const tree = host.render();
  const size = (node, axis) => Math.max(0, ...[axis, `min_${axis}`].flatMap((name) => called(node, name).map(([value]) => value)));
  const controls = [
    ['a card title', nodeWithId(tree, `${BOARD_ID}title-4`)],
    ['a Needs you entry title', nodeWithId(tree, `${BOARD_ID}needs-${keyOf(8)}`)],
    ['the Full scope link', nodeWithId(tree, `${BOARD_ID}scope-${keyOf(8)}`)],
    ['a blocker link', nodeWithId(tree, `${BOARD_ID}blocker-4-1`)],
  ];
  for (const [what, node] of controls) {
    assert.ok(node, `${what} is drawn`);
    assert.ok(size(node, 'h') >= 24, `${what} is at least 24 high`);
  }
  assert.ok(size(controls[3][1], 'w') >= 24, 'a blocker link is at least 24 wide');
});

// new behaviour: the plan's Card body title rule underlines a Board card's title on hover.
test("a Board card's title is underlined on hover", async () => {
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [boardCard(4, 'Top work', 'Ready', 1)])] });
  const title = nodeWithId(host.render(), `${BOARD_ID}title-4`);
  assert.ok(title, 'the card title is drawn');
  const hovered = called(title, 'hover').flatMap(([declare]) => {
    const style = element('div');
    declare(style);
    return style.calls;
  });
  assert.ok(hovered.some(([name]) => name === 'underline'), `the hover style underlines: ${JSON.stringify(hovered.map(([name]) => name))}`);
});

test("the Board Needs you column lists this project's waiting items and their receipts", async () => {
  const items = [queueItem('merge', 5), queueItem('failure', 7), inRepository('b', 'question', 3)];
  const boards = [
    boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' }), boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })]),
    boardOf('b', [boardCard(3, 'Asked', 'In progress', 1, { waitsOn: 'question' })]),
  ];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  const needs = () => boardColumnOf(host.render(), 'needs');
  const entries = (column) => buttonsIn(column).filter((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`));
  assert.deepEqual(entries(needs()).map(labelOf), ['Merge awaiting your yes, card 5, a5', 'Run failed, card 7, a7'], "this project's items, in queue order");
  assert.deepEqual(strings(needs()).slice(0, 2), ['NEEDS YOU', '2'], 'the column counts them');
  for (const line of ['Ship it.', 'stopped']) assert.ok(strings(needs()).includes(line), `an item shows its summary ${line}`);

  await host.click(entries(needs())[1]);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #7', 'an item opens its card in the sheet');
  await host.click(buttonOf(host.render(), keyOf(7), 'Dismiss'));
  await host.press('escape');
  assert.deepEqual(entries(needs()).map(labelOf), ['Merge awaiting your yes, card 5, a5'], 'a handled item is no longer an entry');
  for (const line of ['a card 7, a7', 'Dismissed']) assert.ok(strings(needs()).includes(line), `its receipt shows ${line}`);
  assert.deepEqual(strings(needs()).slice(0, 2), ['NEEDS YOU', '1'], 'the count leaves the handled item out');

  const empty = await boardScene('/repos/a', { ...panelCache([inRepository('b', 'question', 3)]), boards });
  assert.ok(strings(boardColumnOf(empty.render(), 'needs')).includes('Nothing waiting on you'), 'a project with nothing waiting says so');
});

// new behaviour: a Needs you entry carries a 3 wide rule and a dotted kind chip in its kind's role, led by its card number in
// monospace `dim`, as the mockup's Needs you cards lead with "#n"; its title, which opens its sheet, keeps the entry's name.
test("a Needs you entry carries a 3 wide rule and a dotted kind chip in its kind's role, led by its card number in monospace", async () => {
  const items = [queueItem('merge', 5), queueItem('failure', 7)];
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' }), boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })])];
  const host = await boardScene('/repos/a', { ...panelCache(items), boards });
  host.settingsValue = { font_family: 'Fira Code' };
  const tree = host.render();
  for (const [card, kind, role, text] of [[5, 'Merge awaiting your yes', 'ansi2', 'Ship it.'], [7, 'Run failed', 'blocked', 'stopped']]) {
    const entry = nodeWithId(tree, `${BOARD_ID}needs-entry-${keyOf(card)}`);
    assert.ok(entry, `the entry for card ${card} is drawn`);
    assert.ok(entry.kind === 'h_flex' || (called(entry, 'flex').length > 0 && called(entry, 'flex_col').length === 0),
      `card ${card}: the entry lays out in a row`);
    const first = entry.kids[0];
    assert.ok(typeof first !== 'string' && lastCall(first, 'w') === 3, `card ${card}: the entry's first kid is a 3 wide rule`);
    assert.equal(lastCall(first, 'bg'), role, `card ${card}: the rule is in the ${role} role`);
    assertDottedChip(entry, kind, role, `card ${card}`);
    const ref = `#${card}`;
    assert.equal(pathTo(entry, ref).flatMap((found) => called(found, 'font_family')).at(-1)?.[0], 'Fira Code', `card ${card}: ${ref} is monospace`);
    assert.equal(sizeOf(entry, ref), 11, `card ${card}: ${ref} is 11`);
    assert.ok(!strings(entry).includes(`card ${card}`), `card ${card}: ${ref} replaces card ${card}`);
    const shown = strings(entry);
    assert.ok(shown.indexOf(ref) < shown.indexOf(kind), `card ${card}: ${ref} comes before the kind chip: ${shown.join(' | ')}`);
    assert.equal(labelOf(nodeWithId(tree, `${BOARD_ID}needs-${keyOf(card)}`)), `${kind}, card ${card}, a${card}`, `card ${card}: the title keeps the entry's name`);
    for (const line of [`a${card}`, text]) assert.ok(strings(entry).includes(line), `card ${card}: the entry shows ${line}`);
  }
  // The mockup draws "#n" in `dim`, which Herdr's own colours draw as `muted`; the graphite scene tells the two apart.
  Object.assign(host, GRAPHITE_SCENE);
  const graphite = host.render();
  for (const card of [5, 7]) {
    assert.equal(colourOf(nodeWithId(graphite, `${BOARD_ID}needs-entry-${keyOf(card)}`), `#${card}`), MOCKUP.graphite.dim, `card ${card}: #${card} is dim`);
  }
});

// new behaviour: an entry in a column narrowed to its minimum keeps its card number and kind chip whole by wrapping the
// chip under the number.
test('a Needs you entry lets its kind chip wrap below its card number, so a narrow column never clips either', async () => {
  const boards = [boardOf('a', [boardCard(5, 'Ship it', 'Awaiting push', 2, { waitsOn: 'merge' })])];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('merge', 5)]), boards });
  const entry = nodeWithId(host.render(), `${BOARD_ID}needs-entry-${keyOf(5)}`);
  assert.ok(entry, 'the entry for card 5 is drawn');
  const chipPath = pathTo(entry, 'Merge awaiting your yes');
  const refPath = pathTo(entry, '#5');
  const row = chipPath.filter((node, at) => refPath[at] === node).at(-1);
  assert.notEqual(row, entry, 'the card number and the kind chip sit in a row inside the entry');
  assert.equal(called(row, 'flex_wrap').length, 1, 'the row holding the card number and the kind chip wraps');
});

test("the Board's Needs you claims no count and nothing waiting while some cards were not read", async () => {
  const incomplete = 'Not every card was read, so more may be waiting on you';
  const unreadCard = boardCard(3, 'Unread one', 'In progress', 1, { unread: 'its details were not read' });
  const readCard = boardCard(3, 'Read one', 'In progress', 1);
  for (const [why, items, cards, fields, cacheFields] of /** @type {[string, object[], object[], object?, object?][]} */ ([
    ['a card whose details were not read', [], [unreadCard]],
    ["its own project's problem item", [{ category: 'problem', repository: '/repos/a', problem: 'could not be read' }], [readCard]],
    ["its own project's problem line", [], [readCard], { problems: [A_LINE] }],
    ['a machine-wide problem line', [], [readCard], {}, { machineProblems: [RECORD_LINE] }],
    ['a source of what cards wait on that was not read', [], [readCard], { waitsOnUnread: ['worktrees'] }],
  ])) {
    const needs = boardColumnOf((await boardScene('/repos/a', { ...panelCache(items), ...cacheFields, boards: [boardOf('a', cards, fields)] })).render(), 'needs');
    const shown = strings(needs);
    assert.deepEqual(shown.slice(0, 2), ['NEEDS YOU', incomplete], `${why}: no count is drawn, the notice follows the header: ${shown.join(' | ')}`);
    assert.equal(colourOf(needs, incomplete), 'foreground', `${why}: the notice is a problem line`);
    assert.ok(!shown.includes('Nothing waiting on you'), `${why}: no column says nothing waits`);
  }

  const others = [{ category: 'problem', repository: '/repos/b', problem: 'could not be read' }];
  const shown = strings(boardColumnOf((await boardScene('/repos/a', { ...panelCache(others), boards: [boardOf('a', [readCard])] })).render(), 'needs'));
  assert.ok(!shown.includes(incomplete), `another project's problem item leaves the count: ${shown.join(' | ')}`);

  const waiting = await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7)]), boards: [boardOf('a', [unreadCard])] });
  const column = boardColumnOf(waiting.render(), 'needs');
  assert.deepEqual(strings(column).slice(0, 2), ['NEEDS YOU', incomplete], 'with an item waiting the count is still left out');
  assert.equal(buttonsIn(column).filter((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`)).length, 1, 'the waiting item still draws');
});

test('closing a sheet opened from a Needs you entry that became a receipt gives the keyboard to the view', async () => {
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' })])];
  const host = await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7)]), boards });
  const entry = () => buttonsIn(boardColumnOf(host.render(), 'needs')).find((button) => button.elementId?.startsWith(`${BOARD_ID}needs-`));
  await host.click(entry());
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #7', 'the entry opens its card in the sheet');
  await host.click(buttonOf(host.render(), keyOf(7), 'Dismiss'));
  assert.equal(entry(), undefined, 'the handled item is a receipt, no longer an entry that tracks the sheet\'s return handle');
  await host.press('escape');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Esc closes the sheet');
  assert.ok(host.handles[0].is_focused(), 'the view holds the keyboard');
});

// The Needs you action tests' expectations are written by hand from the plan's S5 section and Visual direction Needs you
// entry, after the mockup's Needs you cards (a .btn-solid "Review merge"; an outlined Accept and a ghost Reject) and the
// owner's scope excerpt. Every scope line these tests draw begins "Scope", which tells an excerpt line from the summary.
const NO_SCOPE = 'Accept needs its What to build and acceptance criteria: answer it in chat';
const NEEDS_CARDS = [boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
  ...[8, 9, 10].map((card) => boardCard(card, `Proposed: Idea ${card}`, 'Backlog', card, { waitsOn: 'suggested' }))];
const needsCache = (items) => ({ ...panelCache(items), boards: [boardOf('a', NEEDS_CARDS)] });
const needsScene = (items, /** @type {Exec} */ execResult = OK) => boardScene('/repos/a', needsCache(items), execResult);
// The elements of `node` drawn as one clipped line of a scope excerpt.
const excerptLines = (node) => [...walk(node)].map(([found]) => found).filter((found) => flatText(found).startsWith('Scope')
  && ['whitespace_nowrap', 'overflow_hidden', 'text_ellipsis'].every((name) => called(found, name).length > 0));
// The Needs you entry `control` belongs to: the innermost element above it that also holds the entry's title `title`.
function entryHolding(tree, control, title) {
  const parents = new Map(walk(tree));
  let node = parents.get(control);
  while (node && !strings(node).includes(title)) node = parents.get(node);
  assert.ok(node, `the entry titled ${title} holds its control`);
  return node;
}

// new behaviour: a merge entry's footer is the mockup's solid "Review merge", which opens the card's sheet in place.
test("a Needs you merge offers Review merge, which opens its card's sheet and runs only the sheet's read", async () => {
  const host = await needsScene([queueItem('merge', 5)]);
  const column = boardColumnOf(host.render(), 'needs');
  const review = named(column, 'Review merge');
  assert.ok(called(review, 'bg').some(([role]) => role === 'solid'), 'Review merge is solid');
  assert.ok(!buttonsIn(column).some((button) => ['Full scope', 'Accept', 'Reject'].includes(nameOf(button))), 'a merge offers no suggestion control');
  await host.click(review);
  assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #5', "Review merge opens its card's sheet");
  assert.deepEqual(host.runs, [], 'it runs no Herdr command');
  assert.ok(onlyRefreshes(host), `it runs no queue command but a refresh: ${JSON.stringify(ran(host))}`);
});

// new behaviour: the owner's scope excerpt, up to three of the scope's non-blank lines, each one clipped visual line, the
// third ending in "…" where more follows, then the accent "Full scope" link to the sheet.
test('a Needs you suggestion shows its scope\'s first three lines, each held to one line with an ellipsis, the third ending in an ellipsis where more follows, and a Full scope link that opens its sheet', async () => {
  const long = `Scope ${'x'.repeat(594)}`;
  for (const [why, scope, lines, more] of /** @type {[string, string, string[], boolean][]} */ ([
    ['a five-line scope', 'Scope one\n\n  Scope   two\nScope three\nScope four\nScope five', ['Scope one', 'Scope two', 'Scope three'], true],
    ['a two-line scope', 'Scope one\nScope two', ['Scope one', 'Scope two'], false],
    ['a scope of one 600-character line', long, [long], false],
  ])) {
    const host = await needsScene([queueItem('suggested', 8, { scope })]);
    const column = boardColumnOf(host.render(), 'needs');
    const drawn = excerptLines(column).map(flatText);
    assert.deepEqual(drawn.map((text) => text.replace(/\s*…$/, '')), lines, `${why}: its first non-blank lines, one clipped line each: ${strings(column).join(' | ')}`);
    assert.deepEqual(drawn.map((text) => text.endsWith('…')), lines.map((_line, at) => more && at === 2), `${why}: only a third line with more after it ends in an ellipsis`);
    const link = named(column, 'Full scope');
    assert.equal(colourOf(link, 'Full scope'), 'accent', `${why}: Full scope is an accent link`);
    await host.click(link);
    assert.equal(labelOf(nodeWithId(host.render(), SHEET_ID)), 'a card #8', `${why}: Full scope opens its card's sheet`);
    assert.deepEqual(host.runs, [], `${why}: Full scope runs no Herdr command`);
    assert.ok(onlyRefreshes(host), `${why}: Full scope runs no queue command but a refresh`);
  }
});

// new behaviour: Accept is drawn only beside a scope's excerpt, from the same read, so it accepts the version shown;
// Reject is always offered, and a scope that is absent, not text or blank says why there is no Accept, in Decisions too.
test('Accept on a scoped Needs you suggestion runs keep for the version whose excerpt it shows, and one with no scope or a blank one offers Reject and says why', async () => {
  const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope old' })]);
  assert.deepEqual(excerptLines(boardColumnOf(host.render(), 'needs')).map(flatText), ['Scope old'], 'the first read shows its scope');
  host.setCache(needsCache([queueItem('suggested', 8, { scope: 'Scope new', version: CHANGED })]));
  await host.panel.load();
  const column = boardColumnOf(host.render(), 'needs');
  assert.deepEqual(excerptLines(column).map(flatText), ['Scope new'], 'the re-read shows its new scope');
  const accept = named(column, 'Accept card 8');
  assert.equal(lastCall(accept, 'border_color'), 'border', 'Accept is outlined in border');
  assert.ok(!called(accept, 'bg').some(([role]) => role === 'solid'), 'Accept is not solid');
  named(column, 'Reject card 8');
  await host.click(accept);
  assert.deepEqual(ran(host), [queueCall('act', keyOf(8), 'keep', CHANGED)], 'Accept keeps the version whose scope it shows');
  assert.ok(strings(boardColumnOf(host.render(), 'needs')).includes('Accepted; the queue confirms on its next read'), 'the entry becomes its receipt');

  for (const [why, fields] of [['no scope', {}], ['a scope that is not text', { scope: 7 }], ['a blank scope', { scope: ' \n\t\n ' }]]) {
    const unscoped = await needsScene([queueItem('suggested', 9, fields)]);
    const needs = boardColumnOf(unscoped.render(), 'needs');
    assert.ok(!buttonsIn(needs).some((button) => labelOf(button) === 'Accept card 9' || nameOf(button) === 'Accept'), `${why}: no Accept`);
    const reject = named(needs, 'Reject card 9');
    assert.equal(lastCall(reject, 'border_color'), 'foreground00', `${why}: Reject is a ghost control`);
    assert.ok(strings(needs).includes(NO_SCOPE), `${why}: the entry says why there is no Accept: ${strings(needs).join(' | ')}`);
    await unscoped.click(reject);
    assert.deepEqual(ran(unscoped), [queueCall('act', keyOf(9), 'drop', versionOf(9))], `${why}: Reject drops the item`);
  }

  const decisions = (await itemScene([queueItem('suggested', 10, { scope: ' \n\t\n ' })])).render();
  assert.deepEqual(itemNames(decisions, keyOf(10)), ['Reject'], 'Decisions offers only Reject for a blank scope');
  assert.ok(strings(decisions).includes(NO_SCOPE), 'Decisions says why there is no Accept for a blank scope');
});

// new behaviour: a weekly retro is a suggested item that carries card drafts; the design system gives a retro no footer on the
// Board, as it gives a question, a usage-limit stop and a failure none, and the plan's S5 keeps its actions in its side sheet.
test("a weekly retro in the Board's Needs you has no scope lines and no footer, so it is answered only in its sheet", async () => {
  const cards = [boardCard(60, 'Weekly retro', 'Backlog', 1, { waitsOn: 'suggested' })];
  const host = await boardScene('/repos/a', { ...panelCache([retroItem()]), boards: [boardOf('a', cards)] });
  const column = boardColumnOf(host.render(), 'needs');
  const entry = nodeWithId(column, `${BOARD_ID}needs-entry-${keyOf(60)}`);
  assert.ok(entry, 'the retro is drawn as a Needs you entry');
  assert.ok(strings(entry).includes('Weekly retro'), `the entry names its kind: ${strings(entry).join(' | ')}`);
  const title = nodeWithId(entry, `${BOARD_ID}needs-${keyOf(60)}`);
  assert.ok(title, 'its title is the control that opens its sheet');
  assert.ok(!strings(entry).includes(NO_SCOPE), `the retro does not say a scope is missing: ${strings(entry).join(' | ')}`);
  assert.deepEqual(buttonsIn(entry).filter((button) => button !== title).map(controlName), [], 'the retro offers no Accept, Reject or other footer control');
  assert.equal([...walk(entry)].filter(([node]) => called(node, 'bg').some(([role]) => role === 'popover')).length, 0, 'the retro draws no footer row');
  await host.click(title);
  assert.ok(nodeWithId(host.render(), SHEET_ID), 'its title opens its sheet');
});

// new behaviour: the Board's chips are the compact chip, 19 high with 6 sides, 4 radius and 10.5 text (the plan's Compact chip
// section and the Board's design system page), and a kind chip keeps its dot.
test("a Board Needs you entry's kind chip is the compact chip, 19 high with 6 sides, 4 radius and 10.5 text", async () => {
  const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope one' })]);
  const entry = nodeWithId(boardColumnOf(host.render(), 'needs'), `${BOARD_ID}needs-entry-${keyOf(8)}`);
  const chip = pathTo(entry, 'Suggested card').at(-1);
  assert.ok([...walk(chip)].some(([node]) => called(node, 'size').some(([size]) => size === 6)), 'the kind chip keeps its dot');
  assert.equal(lastCall(chip, 'h'), 19, 'the chip is 19 high');
  assert.equal(lastCall(chip, 'px'), 6, 'the chip has 6 at its sides');
  assert.equal(lastCall(chip, 'rounded'), 4, 'the chip has a 4 radius');
  assert.equal(lastCall(chip, 'text_size'), 10.5, 'the chip text is 10.5');
});

// new behaviour: a pressed button disables while its command runs and drops the keyboard, as a Board move's does, which keeps
// it on the card's title; with the sheet closed the entry's title holds it, and the view takes it once a success replaces
// the entry with its receipt.
test("an inline Accept or Reject on a Board Needs you entry keeps the keyboard on its entry's title, and gives it to the view once the entry becomes a receipt", async () => {
  const titleId = `${BOARD_ID}needs-${keyOf(8)}`;
  for (const [button, refused] of [['Accept', false], ['Reject', false], ['Accept', true], ['Reject', true]]) {
    const name = `${button} ${refused ? 'refused' : 'accepted'}`;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await needsScene([queueItem('suggested', 8, { scope: 'Scope one' })], async () => {
      if (lastCommand(host) !== 'act') return OK;
      await gate;
      return refused ? { code: 1, stdout: '', stderr: 'the item changed\n' } : OK;
    });
    const held = () => trackedFocused(nodeWithId(host.render(), titleId));
    assert.ok(nodeWithId(host.render(), titleId), `${name}: the entry's title is drawn`);
    assert.ok(!held(), `${name}: before the press the title does not hold the keyboard`);
    const pressing = host.click(named(boardColumnOf(host.render(), 'needs'), `${button} card 8`));
    assert.ok(held(), `${name}: the press gives the title the keyboard while the command runs`);
    release();
    await pressing;
    if (refused) {
      assert.ok(strings(host.render()).some((text) => text.includes(`${button} failed`)), `${name}: the refusal is named on the entry`);
      assert.ok(held(), `${name}: the title keeps the keyboard after the refusal`);
    } else {
      assert.equal(nodeWithId(host.render(), titleId), undefined, `${name}: the entry has become its receipt`);
      assert.ok(host.handles[0].is_focused(), `${name}: the view holds the keyboard`);
    }
  }
});

// new behaviour: an entry's own controls lie beneath the open sheet, taking no press and no Tab, while the sheet's work.
test("a Needs you entry's buttons are off and out of the Tab order while a sheet is open, and the sheet's own stay live", async () => {
  const host = await needsScene([queueItem('merge', 5), queueItem('suggested', 8, { scope: 'Scope one' })]);
  await host.click(titleOf(host.render(), 8));
  const tree = host.render();
  const sheet = nodeWithId(tree, SHEET_ID);
  assert.equal(labelOf(sheet), 'a card #8', "card 8's sheet is open");
  const column = boardColumnOf(tree, 'needs');
  for (const name of ['Review merge', 'Full scope', 'Accept card 8', 'Reject card 8']) {
    const control = named(column, name);
    assert.equal(control.click, null, `${name} takes no press while the sheet is open`);
    assert.equal(lastCall(control, 'tab_stop'), false, `${name} is no tab stop while the sheet is open`);
  }
  const reject = named(sheet, 'Reject');
  assert.ok(reject.click !== null && !isDisabled(reject) && lastCall(reject, 'tab_stop') !== false, "the sheet's Reject is live");
  await host.click(reject);
  assert.deepEqual(ran(host).filter(({ args }) => args[1] !== 'refresh'), [queueCall('act', keyOf(8), 'drop', versionOf(8))],
    "the sheet's Reject drops the item, beside the sheet's own read");
});

// new behaviour: a refused Accept or Reject leaves the entry open, its reason drawn on that entry and on no other.
test('a refused Needs you action names its reason on its entry', async () => {
  const items = [queueItem('suggested', 8, { scope: 'Scope one' }), queueItem('suggested', 9, { scope: 'Scope two' })];
  const host = await needsScene(items, { code: 1, stdout: '', stderr: 'the item changed\n' });
  await host.click(named(boardColumnOf(host.render(), 'needs'), 'Accept card 8'));
  const column = boardColumnOf(host.render(), 'needs');
  assert.deepEqual(ran(host), [queueCall('act', keyOf(8), 'keep', versionOf(8))], 'Accept ran once');
  const entry = entryHolding(column, named(column, 'Accept card 8'), 'a8');
  assert.ok(strings(entry).some((text) => text.includes('the item changed')), `the refusal is on its entry: ${strings(entry).join(' | ')}`);
  const other = entryHolding(column, named(column, 'Accept card 9'), 'a9');
  assert.ok(!strings(other).some((text) => text.includes('the item changed')), 'the refusal is on no other entry');
  named(column, 'Reject card 8');
  assert.ok(!strings(column).includes('Accepted; the queue confirms on its next read'), 'a refused action leaves no receipt');
});

test("the Board Merged column lists the last day's merges and names a merge list it cannot read", async () => {
  const merged = [{ sha: 'm2', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }, { sha: 'm1', at: localTime(11, 23, 59), subject: 'Old one (#11)' }];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [], { merged })] });
  assert.deepEqual(strings(boardColumnOf(host.render(), 'merged')),
    ['MERGED', '2 new', '✓✓ Mark all', 'New', '09:05', '✓', 'Merged one (#10)', 'New', '23:59', '✓', 'Old one (#11)'],
    'each merge of the last day with its time, the count of those still New and the controls that mark them seen');
  const titles = merged.map(({ sha }) => nodeWithId(host.render(), `${BOARD_ID}merged-${sha}`));
  assert.equal(titles.length, 2, 'the Merged column draws a title button for each merge');
  for (const [at, { subject }] of merged.entries()) {
    assert.equal(titles[at]?.kind, 'button', `the title of ${subject} is a button`);
    assert.deepEqual(strings(titles[at]), [subject], `the title of ${subject} holds only its subject`);
  }
  for (const [why, shape, line, colour] of [
    ['not read', null, 'Merges not read', 'foreground'],
    ['absent', undefined, 'Merges not in this read', 'foreground'],
    ['holding an entry it cannot read', [{ sha: 5 }], 'Merges unreadable: an entry is not one this view can read', 'foreground'],
    ['empty', [], 'Nothing merged in the last day', 'muted'],
  ]) {
    const tree = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', [], { merged: shape })] })).render();
    const column = boardColumnOf(tree, 'merged');
    assert.ok(strings(column).includes(line), `a merge list ${why}: ${strings(column).join(' | ')}`);
    assert.equal(colourOf(column, line), colour, `a merge list ${why} is in ${colour}`);
  }
});

test('a Board sheet opens from a card and gives focus back to it when it closes', async () => {
  const cards = [boardCard(2, 'Build it', 'Ready', 1), boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })];
  const host = await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] });
  for (const [name, close] of /** @type {[string, () => unknown][]} */ ([['Esc', () => host.press('escape')], ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))]])) {
    await host.click(titleOf(host.render(), 2));
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    assert.equal(labelOf(sheet), 'a card #2', `${name}: the title opens its card's sheet`);
    assert.ok(trackedFocused(sheet), `${name}: focus moves into the sheet`);
    assert.deepEqual(strings(pathTo(sheet, 'Column').at(-2)), ['Column', 'Ready'], `${name}: the sheet names the card's column`);
    for (const card of [2, 5]) {
      assert.equal(titleOf(tree, card).click, null, `${name}: card ${card} takes no press while the sheet is open`);
      assert.equal(called(titleOf(tree, card), 'tab_stop').at(-1)?.[0], false, `${name}: card ${card} is no tab stop while the sheet is open`);
    }
    await close();
    const closed = host.render();
    assert.equal(nodeWithId(closed, SHEET_ID), undefined, `${name} closes the sheet`);
    assert.ok(trackedFocused(titleOf(closed, 2)), `${name} gives focus back to the card's title`);
  }
  assert.deepEqual(host.runs, [], 'the sheet runs no Herdr command');
  assert.ok(onlyRefreshes(host), 'the sheet runs no queue command but a refresh');
});

test('the Board names a tab without a project, a project the read lacks and an unreadable board instead of drawing one', async () => {
  const cards = [boardCard(2, 'Build it', 'Ready', 1)];
  const noProject = 'Board not shown: this tab names no project';
  for (const [why, repository, boards, line] of [
    ['a tab with no project', undefined, [boardOf('a', cards)], noProject],
    ['a tab whose project is not text', 7, [boardOf('a', cards)], noProject],
    ['a project the read lacks', '/repos/z', [boardOf('a', cards)], 'No board read for this project'],
    ['an unreadable board', '/repos/a', [boardOf('a', [], { unreadable: 'the board read failed' })], 'Board unreadable: the board read failed'],
    ['a card version that is not 64 hex', '/repos/a', [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: 'abc' })])], UNREADABLE_ENTRY],
    ['a card version in capitals', '/repos/a', [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: 'A'.repeat(64) })])], UNREADABLE_ENTRY],
    ['a moves flag that is not true or false', '/repos/a', [boardOf('a', cards, { moves: 'yes' })], UNREADABLE_ENTRY],
    ['a places flag that is not true or false', '/repos/a', [boardOf('a', cards, { places: 'yes' })], UNREADABLE_ENTRY],
  ]) {
    const tree = (await boardScene(repository, { ...panelCache([]), boards })).render();
    assert.ok(strings(tree).includes(line), `${why}: ${line} is drawn: ${strings(tree).join(' | ')}`);
    assert.equal(colourOf(tree, line), 'foreground', `${why}: the line is in the foreground`);
    assert.deepEqual(boardColumns(tree), [], `${why}: no column is drawn`);
  }
  const versioned = [boardOf('a', [boardCard(2, 'Build it', 'Ready', 1, { version: versionOf(2) })], { moves: true })];
  const readable = (await boardScene('/repos/a', { ...panelCache([]), boards: versioned })).render();
  assert.deepEqual(titlesIn(boardColumnOf(readable, 'ready')), ['Build it'], 'a card with a 64 hex version on a board with moves is drawn');
});

test("the Board shows the build order as not read, with no badge, where the cache's order is missing or malformed", async () => {
  const MALFORMED = "the cache's build order is malformed";
  const ready = (orders) => orders.map((order, index) => boardCard(index + 4, `Work ${index + 1}`, 'Ready', order));
  for (const [why, cards, fields, cause] of [
    ['a Ready order that is not a number', ready(['invalid']), {}, MALFORMED],
    ['a Ready card with no order', ready([undefined]), {}, MALFORMED],
    ['Ready orders that skip a place', ready([1, 3]), {}, MALFORMED],
    ['an order the cache says it could not read', ready([1, 2]), { orderUnread: 'the order file was not readable' }, 'the order file was not readable'],
  ]) {
    const column = boardColumnOf((await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards, fields)] })).render(), 'ready');
    const shown = strings(column);
    const line = `Order not read: ${cause}`;
    assert.ok(shown.includes(line), `${why}: ${line} is drawn under the Ready note: ${shown.join(' | ')}`);
    const note = shown.indexOf('Cards start from the top.');
    assert.ok(note >= 0, `${why}: the Ready note is drawn`);
    assert.equal(shown[note + 1], line, `${why}: the line follows the Ready note`);
    assert.deepEqual(shown.filter((text) => BADGE.test(text) || /^\d+$/.test(text)), [String(cards.length)],
      `${why}: no card carries a rank, the one number in Ready is its count`);
  }
});

// Board moves: the controls a GitHub board's cards carry and what a press runs and draws. The expected names, commands,
// lines and guards are written by hand from the plan's Moves and Move run contract and each fixture's own columns and
// places, never read off the panel. Each card carries its own version, so a neighbour's sent in its place would show.
const MOVED_TO_READY = 'Moved to Ready; the board confirms on its next read';
const OLD_READER = "Moves and Show me first not offered: this project's queue reader predates them";
const PLACES_OLD_READER = "Dragging a card within Ready to build not offered: this project's queue reader predates it";
const MOVE_NAME = /^Move card \S+ (to Ready|back to Backlog|up to place \d+)$/;
// Card 1 in Backlog, the proposal 2 beside it, cards 4 and 6 ranked 1 and 2 in Ready, card 8 in progress.
const MOVE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1) }),
  boardCard(2, 'Proposed: An idea', 'Backlog', 2, { version: versionOf(2) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8) }),
];
// The board a read gives once card 1 is in Ready, last in the build order.
const READIED_CARDS = [
  boardCard(2, 'Proposed: An idea', 'Backlog', 1, { version: versionOf(2) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(1, 'Later', 'Ready', 3, { version: CHANGED }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8) }),
];
const moveCache = (cards = MOVE_CARDS, fields = {}, items = []) => ({ ...panelCache(items), boards: [boardOf('a', cards, { moves: true, places: true, ...fields })] });
// A control's accessible name: its label, else its text.
const accessibleName = (button) => labelOf(button) ?? nameOf(button);
const moveNames = (tree) => buttonsIn(tree).map(accessibleName).filter((name) => MOVE_NAME.test(name)).sort();
// The queue.mjs command the stub exec was last asked to run.
const lastCommand = (host) => host.calls.at(-1)[1][1];
// Presses a drawn move control and settles what the press started, the refresh after it included.
function pressMove(host, name) {
  const button = named(host.render(), name);
  return host.task((cx) => button.click({}, cx));
}

test("a Board move press runs queue move with the card's key, its move and its drawn version, then refreshes", async () => {
  for (const [name, card, move] of [['Move card 1 to Ready', 1, 'ready'], ['Move card 4 back to Backlog', 4, 'backlog'], ['Move card 6 up to place 1', 6, 'up']]) {
    const host = await boardScene('/repos/a', moveCache());
    await pressMove(host, name);
    assert.deepEqual(ran(host), [queueCall('move', keyOf(card), move, versionOf(card)), queueCall('refresh', terminalList([]))],
      `${name} runs its move with card ${card}'s own version, then a refresh`);
  }
});

test('while a Board move runs or its line shows every Board move control is off, and the line clears once a later read lands', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = (ms) => new Date(ms).toISOString();
  const others = ['Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
  const drawn = ['Move card 1 to Ready', ...others];
  const assertOff = (tree, names, off, why) => {
    for (const name of names) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
  };

  // 1. The move runs from noon to a minute past. The read after it began half a minute past, before the move's end, so
  // the line stays; a read begun at the move's end clears it.
  const end = NOON_12TH + 60_000;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const reads = [{ ...moveCache(), readStartedAt: at(NOON_12TH + 30_000) }, { ...moveCache(READIED_CARDS), readStartedAt: at(end), readId: 'own' }];
  const host = await boardScene('/repos/a', { ...moveCache(), readStartedAt: at(NOON_12TH - 60_000) }, async () => {
    if (lastCommand(host) === 'move') {
      await gate;
      return OK;
    }
    const read = /** @type {{ readId?: string }} */ (reads.shift());
    host.setCache(read);
    return { ...OK, stdout: `${read.readId ?? ''}\n` };
  });
  const pressing = pressMove(host, 'Move card 1 to Ready');
  const during = host.render();
  assert.ok(isDisabled(named(during, 'Working')), 'the pressed control reads Working and is off');
  assertOff(during, others, true, 'while the move runs');
  t.mock.timers.tick(60_000);
  release();
  await pressing;
  const stale = host.render();
  assert.ok(strings(stale).includes(MOVED_TO_READY), `the success line shows: ${strings(stale).join(' | ')}`);
  assertOff(stale, drawn, true, 'through a read begun before the move ended');
  await host.task((cx) => host.panel.refresh(cx));
  const landed = host.render();
  assert.ok(!strings(landed).includes(MOVED_TO_READY), "a read begun at the move's end clears the line");
  const moved = ['Move card 1 back to Backlog', 'Move card 1 up to place 2', ...others].sort();
  assert.deepEqual(moveNames(landed), moved, 'the landed read draws card 1 in Ready, third');
  assertOff(landed, moved, false, 'once a later read landed');
  assert.equal(ran(host).filter(({ args }) => args[1] === 'move').length, 1, 'one move ran');

  // 2. A refresh that fails clears the line too, though the read loaded is still the one begun before the move ended.
  const outcomes = [
    (scene) => { scene.setCache({ ...moveCache(), readStartedAt: at(end - 1000) }); return OK; },
    () => ({ code: 1, stdout: '', stderr: 'the tracker could not be reached\n' }),
  ];
  const failing = await boardScene('/repos/a', { ...moveCache(), readStartedAt: at(NOON_12TH) }, async () => (
    lastCommand(failing) === 'move' ? OK : /** @type {(scene: PanelHost) => ExecResult} */ (outcomes.shift())(failing)));
  await pressMove(failing, 'Move card 1 to Ready');
  assert.ok(strings(failing.render()).includes(MOVED_TO_READY), 'the success line shows after the move');
  assertOff(failing.render(), drawn, true, 'while the line shows');
  await failing.task((cx) => failing.panel.refresh(cx));
  const cleared = failing.render();
  assert.ok(!strings(cleared).includes(MOVED_TO_READY), 'a failed refresh clears the line');
  assertOff(cleared, drawn, false, 'once a refresh failed');
});

test('a queue cache whose waiting item names no repository is unreadable, so the Board says so instead of failing', async () => {
  const boards = [boardOf('a', [boardCard(7, 'Broke', 'In progress', 1, { waitsOn: 'failure' })])];
  const tree = (await boardScene('/repos/a', { ...panelCache([queueItem('failure', 7, { repository: null })]), boards })).render();
  const line = 'Queue cache unreadable: an entry is not one this view can read';
  assert.ok(strings(tree).includes(line), `the Board says the cache is unreadable: ${strings(tree).join(' | ')}`);
  assert.deepEqual(boardColumns(tree), [], 'no column is drawn');
});

test('a queue cache whose waiting card is not a positive integer is unreadable, so the Board says so instead of drawing it', async () => {
  for (const card of ['ENG-7', 0, -7]) {
    const boards = [boardOf('a', [boardCard(7, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' })])];
    const cache = { ...panelCache([queueItem('merge', card, { version: versionOf(7) })]), boards };
    const tree = (await boardScene('/repos/a', cache)).render();
    const line = 'Queue cache unreadable: an entry is not one this view can read';
    const label = JSON.stringify(card);
    const drawn = strings(tree).join(' | ');
    assert.ok(strings(tree).includes(line), `${label}: the Board says the cache is unreadable: ${drawn}`);
    assert.deepEqual(boardColumns(tree), [], `${label}: no column is drawn`);
  }
});

test('a refused Board move names its reason on its card', async () => {
  for (const [name, card, label] of [['Move card 1 to Ready', 1, 'Move to Ready'], ['Move card 4 back to Backlog', 4, 'Back to Backlog'], ['Move card 6 up to place 1', 6, 'Move up']]) {
    const refusal = `card ${card} changed since the panel drew it: refresh the queue`;
    const host = await boardScene('/repos/a', moveCache(), () => (lastCommand(host) === 'move' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
    await pressMove(host, name);
    const tree = host.render();
    const line = `${label} failed: ${refusal}`;
    assert.ok(strings(boardCardOf(tree, card)).includes(line), `${name}: card ${card} names the refusal: ${strings(tree).join(' | ')}`);
    assert.equal(strings(tree).filter((text) => text === line).length, 1, `${name}: the refusal is drawn once, on its card`);
    assert.ok(!strings(tree).some((text) => text.startsWith('Moved ')), `${name}: a refused move draws no success line`);
  }
});

test("the Board offers no move where its project's moves, order or card details are not read, draws a board whose moves flag is false as unreadable, and still offers Back to Backlog where only the order is not", async () => {
  // Every card carries a version, so each refusal below stands on its own guard.
  const offered = async (cards, fields) => (await boardScene('/repos/a', moveCache(cards, fields))).render();
  const full = await offered(MOVE_CARDS);
  named(full, 'Move card 1 to Ready');
  assert.deepEqual(moveNames(full), ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'],
    'a GitHub board offers its moves, none on the proposal or the card in progress, and no Move up on rank 1');
  assert.ok(!strings(full).includes(OLD_READER), `a GitHub board draws no "${OLD_READER}"`);

  const oldReader = await offered(MOVE_CARDS, { moves: undefined });
  assert.ok(strings(oldReader).includes(OLD_READER), `a board from a reader that predates moves: ${OLD_READER} is drawn: ${strings(oldReader).join(' | ')}`);
  assert.deepEqual(moveNames(oldReader), [], 'a board from a reader that predates moves: no move is offered');
  const movesFalse = await offered(MOVE_CARDS, { moves: false });
  assert.ok(strings(movesFalse).includes(UNREADABLE_ENTRY), `a board whose moves flag is false: ${UNREADABLE_ENTRY} is drawn: ${strings(movesFalse).join(' | ')}`);
  assert.deepEqual(boardColumns(movesFalse), [], 'a board whose moves flag is false: no column is drawn');
  assert.deepEqual(moveNames(movesFalse), [], 'a board whose moves flag is false: no move is offered');
  assert.deepEqual(moveNames(await offered(MOVE_CARDS, { orderUnread: 'the order file was not readable' })),
    ['Move card 4 back to Backlog', 'Move card 6 back to Backlog'], 'an order not read: no Move to Ready and no Move up, Back to Backlog stays');
  const unread = MOVE_CARDS.map((card) => (card.card === 4 ? { ...card, unread: 'its details were not read' } : card));
  assert.deepEqual(moveNames(await offered(unread)), ['Move card 1 to Ready', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'],
    'a card whose details were not read carries no control; the others keep theirs');
});

test("a GitHub board from a reader that predates places says once that dragging within Ready to build is not offered", async () => {
  const tree = (await boardScene('/repos/a', moveCache(MOVE_CARDS, { places: undefined }))).render();
  const drawn = strings(tree).filter((line) => line === PLACES_OLD_READER);
  assert.equal(drawn.length, 1, `the line is drawn once: ${strings(tree).join(' | ')}`);
  assert.equal(colourOf(tree, PLACES_OLD_READER), 'muted', 'the line is muted');
  for (const [why, cache] of [
    ['a default board', moveCache()],
    ['a board from a reader that predates moves', moveCache(MOVE_CARDS, { moves: undefined, places: undefined })],
  ]) {
    const other = (await boardScene('/repos/a', cache)).render();
    assert.ok(!strings(other).includes(PLACES_OLD_READER), `${why} draws no "${PLACES_OLD_READER}"`);
  }
});

test('a card with no column, drawn in Backlog, offers Move to Ready', async () => {
  const unsorted = boardCard(3, 'Unsorted', null, 1, { version: versionOf(3) });
  const tree = (await boardScene('/repos/a', moveCache([unsorted]))).render();
  assert.deepEqual(titlesIn(boardColumnOf(tree, 'backlog')), ['Unsorted'], 'the card is drawn in Backlog');
  assert.deepEqual(moveNames(tree), ['Move card 3 to Ready'], 'it offers Move to Ready like a Backlog card');
});

test("a Board move press keeps the keyboard on the moved card's title", async () => {
  const raised = [MOVE_CARDS[0], MOVE_CARDS[1], { ...MOVE_CARDS[3], order: 1 }, { ...MOVE_CARDS[2], order: 2 }, MOVE_CARDS[4]];
  for (const [name, card, after, ready] of /** @type {[string, number, object[], string[]][]} */ ([
    ['Move card 1 to Ready', 1, READIED_CARDS, ['Top work', 'Second work', 'Later']],
    ['Move card 6 up to place 1', 6, raised, ['Second work', 'Top work']],
  ])) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await boardScene('/repos/a', moveCache(), async () => {
      if (lastCommand(host) === 'move') {
        await gate;
        return OK;
      }
      host.setCache(moveCache(after));
      return OK;
    });
    assert.ok(!trackedFocused(titleOf(host.render(), card)), `${name}: before the press card ${card}'s title does not hold the keyboard`);
    const pressing = pressMove(host, name);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `${name}: the press moves the keyboard to card ${card}'s title`);
    release();
    await pressing;
    const tree = host.render();
    assert.deepEqual(titlesIn(boardColumnOf(tree, 'ready')), ready, `${name}: the read after the move draws the card in its new place`);
    assert.ok(trackedFocused(titleOf(tree, card)), `${name}: card ${card}'s title keeps the keyboard in its new place`);
  }
});

test("the Board's move controls are off while the side sheet is open", async () => {
  const host = await boardScene('/repos/a', moveCache());
  const names = ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
  for (const name of names) assert.ok(!isDisabled(named(host.render(), name)), `${name} is on while no sheet is open`);
  await host.click(titleOf(host.render(), 4));
  const open = host.render();
  assert.ok(nodeWithId(open, SHEET_ID), 'the title opens the sheet');
  for (const name of names) {
    assert.ok(isDisabled(named(open, name)), `${name} is off while the sheet is open`);
    await host.click(named(open, name));
  }
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'move'), [], 'pressing a move control while the sheet is open runs no move');
  await host.press('escape');
  for (const name of names) assert.ok(!isDisabled(named(host.render(), name)), `${name} is on again once the sheet closed`);
});

// Board drags. The kit has no drag API, so the Board follows a drag through its cards', its columns' and its root's
// mouse handlers, which a test fires as the window does: a press fires the card's on_mouse_down, then the root's; a move
// fires the card under the pointer, then its column, then the root; a release fires the column's on_mouse_up, then the
// root's. Each event carries its position and the receiving element's own bounds, each handler gets the stub's cx with a
// notify that records the redraw it asks for, and the tree is drawn again only after a step that asked for one. The
// bounds, positions, places, marks and commands are written by hand from the plan's event model and gap rule, never read
// off the panel: Ready cards are 72 high with the list's 8 between them.
const DRAG_COLUMNS = { backlog: { x: 300, y: 100, width: 280, height: 600 }, ready: { x: 590, y: 100, width: 280, height: 600 } };
const readyAt = (rank) => ({ x: 598, y: 160 + 80 * (rank - 1), width: 264, height: 72 });
// Card 1 first in Backlog; cards 4, 6 and 7 at Ready ranks 1, 2 and 3.
const DRAG_CARDS = { 1: { x: 308, y: 160, width: 264, height: 72 }, 4: readyAt(1), 6: readyAt(2), 7: readyAt(3) };
const WINDOW_BOUNDS = { x: 0, y: 0, width: 1600, height: 900 };
const centreOf = (card) => ({ x: DRAG_CARDS[card].x + 132, y: DRAG_CARDS[card].y + 36 });
const topHalf = (card) => ({ x: 700, y: DRAG_CARDS[card].y + 18 });
const bottomHalf = (card) => ({ x: 700, y: DRAG_CARDS[card].y + 54 });
const BELOW_7 = { x: 700, y: 420 };
const BETWEEN_6_AND_7 = { x: 700, y: 316 };
// Between Backlog and Ready to build, in no column.
const OUTSIDE = { x: 585, y: 300 };
// Each column below its cards, and a point past the Board.
const IN_READY = { x: 700, y: 500 };
const IN_BACKLOG = { x: 440, y: 400 };
const PAST_BOARD = { x: 1700, y: 50 };
const PLACE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(7, 'Third work', 'Ready', 3, { version: versionOf(7) }),
];
const NO_MARKS = { outlined: [], filled: [], dim: [], marks: [] };
const inside = (point, box) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
const handlerOf = (node, name) => called(node, name).at(-1)?.at(-1);
const boardCardsIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.elementId?.startsWith(`${BOARD_ID}card-`));
const cardNumber = (node) => Number(node.elementId.slice(`${BOARD_ID}card-`.length));

// What a drag shows: the columns outlined in `accent`, the lists under the 8 percent `accent` fill, the cards drawn at
// 60 percent opacity, and each 2 high mark as its card and the edge it sits on.
function marked(tree) {
  const nodes = [...walk(tree)].map(([node]) => node);
  const ids = (prefix, test) => nodes.filter((node) => node.elementId?.startsWith(prefix) && test(node)).map((node) => node.elementId.slice(prefix.length));
  const edgeOf = (kid) => (typeof kid === 'string' || called(kid, 'absolute').length === 0 || called(kid, 'h').at(-1)?.[0] !== 2 ? null
    : called(kid, 'top').at(-1)?.[0] === 0 ? 'top' : called(kid, 'bottom').at(-1)?.[0] === 0 ? 'bottom' : null);
  return {
    outlined: ids(`${BOARD_ID}column-`, (node) => called(node, 'border_color').at(-1)?.[0] === 'accent'),
    filled: ids(`${BOARD_ID}list-`, (node) => called(node, 'bg').at(-1)?.[0] === 'accent14'),
    dim: boardCardsIn(tree).filter((node) => called(node, 'opacity').at(-1)?.[0] === 0.6).map(cardNumber),
    marks: boardCardsIn(tree).flatMap((node) => node.kids.map(edgeOf).filter((edge) => edge !== null).map((edge) => [cardNumber(node), edge])),
  };
}

// Fires a drag's events at a Board as the window does; `columnFirst` fires a move's column before its card. `asked` says
// whether the last step asked for a redraw, and `tree` is the tree drawn after the last step that did.
function dragOn(host, { columnFirst = false } = {}) {
  let asked = false;
  const cx = { ...host.cx, notify: () => { asked = true; } };
  const drag = { tree: host.render(), asked: false };
  const fire = (node, name, position, bounds) => handlerOf(node, name)?.({ button: 'left', click_count: 1, position, bounds }, cx);
  const settle = () => {
    drag.asked = asked;
    if (asked) drag.tree = host.render();
    asked = false;
  };
  const cardUnder = (position) => Object.keys(DRAG_CARDS).map(Number)
    .find((card) => inside(position, DRAG_CARDS[card]) && boardCardOf(drag.tree, card) !== undefined);
  const columnUnder = (position) => Object.keys(DRAG_COLUMNS).find((column) => inside(position, DRAG_COLUMNS[column]));
  drag.press = (card, position) => {
    if (card !== null) fire(boardCardOf(drag.tree, card), 'on_mouse_down', position, DRAG_CARDS[card]);
    fire(drag.tree, 'on_mouse_down', position, WINDOW_BOUNDS);
    settle();
  };
  drag.move = (position) => {
    const card = cardUnder(position);
    const column = columnUnder(position);
    const steps = [
      ...(card === undefined ? [] : [() => fire(boardCardOf(drag.tree, card), 'on_mouse_move', position, DRAG_CARDS[card])]),
      ...(column === undefined ? [] : [() => fire(boardColumnOf(drag.tree, column), 'on_mouse_move', position, DRAG_COLUMNS[column])]),
    ];
    for (const step of columnFirst ? steps.reverse() : steps) step();
    fire(drag.tree, 'on_mouse_move', position, WINDOW_BOUNDS);
    settle();
  };
  drag.release = async (position) => {
    const column = columnUnder(position);
    await host.task(() => {
      if (column !== undefined) fire(boardColumnOf(drag.tree, column), 'on_mouse_up', position, DRAG_COLUMNS[column]);
      fire(drag.tree, 'on_mouse_up', position, WINDOW_BOUNDS);
    });
    settle();
  };
  drag.pressOutside = (position) => {
    fire(drag.tree, 'on_mouse_down_out', position, WINDOW_BOUNDS);
    settle();
  };
  return drag;
}

// Presses `card` at its centre, moves it through `path` and releases it at the path's end.
async function dragCard(host, card, path, options) {
  const drag = dragOn(host, options);
  drag.press(card, centreOf(card));
  for (const point of path) drag.move(point);
  await drag.release(path.at(-1));
}

test('dropping a Backlog card on Ready to build or a Ready card on Backlog runs the queue move its button runs, then refreshes, and keeps the keyboard on its title', async () => {
  for (const [card, move, over] of [[1, 'ready', IN_READY], [4, 'backlog', IN_BACKLOG], [6, 'backlog', IN_BACKLOG]]) {
    const host = await boardScene('/repos/a', moveCache());
    await dragCard(host, card, [over]);
    assert.deepEqual(ran(host), [queueCall('move', keyOf(card), move, versionOf(card)), queueCall('refresh', terminalList([]))],
      `card ${card} dropped on ${move} runs its ${move} move with its own version, then a refresh`);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}'s title holds the keyboard after the drop`);
  }
});

test('dropping a Ready card among the others runs queue move place with the place it takes, and a drop at its own place runs nothing', async () => {
  for (const columnFirst of [false, true]) {
    for (const [card, path, place] of [
      [4, [bottomHalf(7)], '3'],
      [4, [topHalf(7)], '2'],
      [7, [topHalf(4)], '1'],
      [7, [bottomHalf(4)], '2'],
      [6, [topHalf(6)], null],
      [6, [topHalf(7)], null],
      [4, [topHalf(7), BELOW_7], '3'],
      [4, [topHalf(6), BETWEEN_6_AND_7], '2'],
    ]) {
      const host = await boardScene('/repos/a', moveCache(PLACE_CARDS));
      await dragCard(host, card, path, { columnFirst });
      const expected = place === null ? [] : [queueCall('move', keyOf(card), 'place', versionOf(card), place), queueCall('refresh', terminalList([]))];
      assert.deepEqual(ran(host), expected,
        `${columnFirst ? 'column first' : 'card first'}: card ${card} through ${JSON.stringify(path)} runs ${place === null ? 'nothing' : `place ${place}`}`);
    }
  }
});

test('a refused place drop names Move to place and its reason on its card', async () => {
  const refusal = 'card 4 changed since the panel drew it: refresh the queue';
  const host = await boardScene('/repos/a', moveCache(PLACE_CARDS), () => (lastCommand(host) === 'move' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
  await dragCard(host, 4, [bottomHalf(7)]);
  const tree = host.render();
  const line = `Move to place 3 failed: ${refusal}`;
  assert.ok(strings(boardCardOf(tree, 4)).includes(line), `card 4 names the refusal: ${strings(tree).join(' | ')}`);
  assert.equal(strings(tree).filter((text) => text === line).length, 1, 'the refusal is drawn once, on its card');
  assert.ok(!strings(tree).some((text) => text.startsWith('Moved ')), 'a refused drop draws no success line');
});

test('while a card is dragged over a column that would take it the column is outlined and filled, the card dims and Ready marks where it goes, and anywhere else nothing is marked', async () => {
  const host = await boardScene('/repos/a', moveCache());
  const drag = dragOn(host);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'nothing is marked before a drag');
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.deepEqual(marked(drag.tree), { outlined: ['ready'], filled: ['ready'], dim: [1], marks: [[6, 'bottom']] },
    'card 1 over Ready: Ready outlined and filled, card 1 dim, the mark under the last card');
  drag.move(OUTSIDE);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'card 1 outside every column marks nothing');
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'card 1 over its own Backlog marks nothing');
  await drag.release(IN_BACKLOG);
  drag.press(6, centreOf(6));
  drag.move(topHalf(4));
  assert.deepEqual(marked(drag.tree), { outlined: ['ready'], filled: ['ready'], dim: [6], marks: [[4, 'top']] },
    "card 6 over card 4's top half: Ready outlined and filled, card 6 dim, the mark over card 4");
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree), { outlined: ['backlog'], filled: ['backlog'], dim: [6], marks: [] },
    'card 6 over Backlog: Backlog outlined and filled, card 6 dim, no mark');
  assert.deepEqual(ran(host), [], 'a release over a column that would not take the card runs nothing');
});

// The mockup's colours for each theme, written by hand from the theme variables of the Queue panel's master prototype
// under Herdr's role names, never read off the panel: `ansi2` is the theme's `done`, and `dim` is its passing shade from
// the Herdr design system page's text shade table.
const MOCKUP = {
  graphite: {
    surface: '#1b1d21', canvas: '#14161a', raised: '#22252b', popover: '#262a31', chrome: '#16181c', selected: '#2c313a',
    hover: '#2a2e36', background: '#121417', foreground: '#e6e8ec', muted: '#98a0ad', dim: '#89919e', border: '#313640',
    input: '#3c4350', accent: '#6aa6ff', accent_foreground: '#0d131d', blocked: '#f06a6a', working: '#e6b450', done: '#56c288',
    idle: '#7b8494', ansi5: '#b48ef7', solid: '#e6e8ec', solid_foreground: '#14161a', ansi2: '#56c288',
  },
  ink: {
    surface: '#151c27', canvas: '#0f151e', raised: '#1c2533', popover: '#212c3c', chrome: '#111722', selected: '#253347',
    hover: '#233043', background: '#0c1118', foreground: '#e7eef8', muted: '#93a6be', dim: '#8393a9', border: '#2a394e',
    input: '#374a64', accent: '#7cc4fa', accent_foreground: '#0c1520', blocked: '#f27474', working: '#f0be67', done: '#58c996',
    idle: '#7c90aa', ansi5: '#c19bf8', solid: '#e7eef8', solid_foreground: '#0f151e', ansi2: '#58c996',
  },
  paper: {
    surface: '#ffffff', canvas: '#f4f6f9', raised: '#ffffff', popover: '#f8f9fb', chrome: '#eef1f5', selected: '#e5eaf1',
    hover: '#edf0f5', background: '#ffffff', foreground: '#182230', muted: '#556375', dim: '#637284', border: '#d5dce6',
    input: '#bcc6d4', accent: '#1864ab', accent_foreground: '#ffffff', blocked: '#c92a2a', working: '#b4690e', done: '#1f7a4c',
    idle: '#68778a', ansi5: '#7048e8', solid: '#182230', solid_foreground: '#ffffff', ansi2: '#1f7a4c',
  },
};
// Each role's passing text shade, from the plan's text shade table.
const MOCKUP_SHADES = {
  graphite: { blocked: '#f28181', working: '#e6b450', done: '#56c288', accent: '#6fa9ff', idle: '#9ba2ae', ansi5: '#b995f8' },
  ink: { blocked: '#f48484', working: '#f0be67', done: '#58c996', accent: '#7cc4fa', idle: '#96a6bb', ansi5: '#c19bf8' },
  paper: { blocked: '#bc2727', working: '#93560b', done: '#1d7247', accent: '#1864ab', idle: '#596576', ansi5: '#6b41e7' },
};
// Every colour role Herdr's `theme()` names (gpui-kit.d.ts).
const HERDR_ROLES = ['background', 'surface', 'canvas', 'chrome', 'popover', 'raised', 'hover', 'selected', 'border', 'input',
  'foreground', 'muted', 'dim', 'accent', 'accent_foreground', 'solid', 'solid_foreground', 'selection', 'working', 'blocked',
  'done', 'idle', 'unknown', ...Array.from({ length: 16 }, (_, index) => `ansi${index}`)];
// Herdr made to show its preset `name`: `theme()` gives that preset's colours and `themes()` lists it. Each role has its
// own hex led by `lead`, which no mockup colour or shade uses, so a drawn colour names the role and its source.
const presetScene = (name, lead) => {
  const colors = Object.fromEntries(HERDR_ROLES.map((role, index) => [role, `#${lead}00${index.toString(16).padStart(2, '0')}`]));
  return { theme: { ...colors }, themes: [{ name, light: name === 'paper', colors }] };
};
const GRAPHITE_SCENE = presetScene('graphite', '10');
const PAPER_SCENE = presetScene('paper', '30');
// Each role's own name, which the stub's `theme()` gives by default, as a preset's colours.
const ROLE_NAMES = Object.fromEntries(HERDR_ROLES.map((role) => [role, role]));

// new behaviour: the mockup lights a merge awaiting your yes in `done` and a question in `ansi5`, each on its role's faint fill
// with its ref in `muted`, and draws a merged tile with a 3 wide `done` rule. Run on the graphite scene: faint is `1f` there.
test('a Floor tile lights merge in done and a question in ansi5 on a faint fill, and a merged tile carries a 3 wide done rule', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await loadPanel(OK, FLOOR);
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache({ ...panelCache([]), boards: [floorBoard('a', {
    cards: [floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' }), floorCard(3, 'Asks', 'In progress', { waitsOn: 'question' })],
    merged: [{ sha: 'm1', at: localTime(12, 9, 5), subject: 'Merged one (#10)' }],
  })] });
  await host.panel.load();
  const tree = host.render();
  const mockup = MOCKUP.graphite;
  for (const [card, role] of [[5, 'done'], [3, 'ansi5']]) {
    const tile = floorTiles(tree).find((found) => found.elementId === `${FLOOR_ID}/repos/a#${card}`);
    assert.ok(tile, `the Floor draws the tile of card ${card}`);
    assert.deepEqual([lastCall(floorTileFace(tile), 'border_color'), lastCall(floorTileFace(tile), 'bg')], [mockup[role], `${mockup[role]}1f`], `card ${card}: the tile is outlined in ${role} on its faint fill`);
    assert.equal(colourOf(tile, `#${card}`), mockup.muted, `card ${card}: the ref reads in muted`);
  }
  const merged = floorTiles(tree).find((found) => found.elementId?.startsWith(`${FLOOR_ID}/repos/a@`));
  assert.ok(merged, 'the Floor draws the merged tile');
  const rule = [...walk(merged)].map(([node]) => node).find((node) => called(node, 'w').some(([width]) => width === 3));
  assert.ok(rule, 'the merged tile has a 3 wide rule');
  assert.equal(lastCall(rule, 'bg'), mockup.done, 'the merged tile rule is done');
});

// new behaviour: the mockup's side sheet sits its body on `canvas` under a `surface` head, draws "merged at" and the "Read at"
// stamp in `dim`, and sits a merge sheet's footer on `popover`. Run on the graphite scene, whose colours are the mockup's.
test("a side sheet's body sits on canvas under a surface head, its times dim and its footer on popover", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const mockup = MOCKUP.graphite;
  // The fill a part is drawn on: the innermost bg on the path from the sheet's panel down to it, within one tree.
  const fillOf = (tree, part) => {
    assert.ok(part, 'the sheet part is drawn');
    return [...walk(nodeWithId(tree, SHEET_PANEL_ID))].map(([node]) => node)
      .filter((node) => node === part || [...walk(node)].some(([kid]) => kid === part)).flatMap((node) => called(node, 'bg')).at(-1)?.[0];
  };
  const headIn = (tree) => nodeWithId(tree, SHEET_PANEL_ID).kids.find((kid) => typeof kid !== 'string' && called(kid, 'border_b').length > 0);

  const card = await floorScene(sheetCache(SHEET_CARDS));
  Object.assign(card, GRAPHITE_SCENE);
  await card.panel.load();
  await card.click(cardTileOf(card.render(), 2));
  const cardTree = card.render();
  const cardHead = headIn(cardTree);
  assert.equal(fillOf(cardTree, cardHead), mockup.surface, 'a card sheet head sits on surface');
  assert.equal(fillOf(cardTree, nodeWithId(cardTree, SHEET_BODY_ID)), mockup.canvas, 'a card sheet body sits on canvas');
  const readAt = strings(cardHead).find((line) => /^Read\b/.test(line));
  const readClock = strings(cardHead).find((line) => /^\d{1,2}:\d{2}$/.test(line));
  assert.ok(readAt && readClock, `the card sheet head draws a Read at stamp: ${strings(cardHead).join(' | ')}`);
  assert.equal(colourOf(cardHead, readAt), mockup.dim, 'the Read at words are dim');
  assert.equal(colourOf(cardHead, readClock), mockup.dim, 'the Read at time is dim');

  const [merge] = MERGES;
  const merged = await floorScene(mergeCache(), () => reportRead(merge));
  Object.assign(merged, GRAPHITE_SCENE);
  await merged.panel.load();
  await merged.click(floorTileOf(merged.render(), merge));
  const mergedTree = merged.render();
  const mergedHead = headIn(mergedTree);
  assert.equal(fillOf(mergedTree, mergedHead), mockup.surface, 'a merge sheet head sits on surface');
  assert.equal(fillOf(mergedTree, nodeWithId(mergedTree, SHEET_BODY_ID)), mockup.canvas, 'a merge sheet body sits on canvas');
  assert.equal(colourOf(mergedHead, 'merged at '), mockup.dim, 'the merged at words are dim');
  assert.equal(colourOf(mergedHead, '09:05'), mockup.dim, 'the merged at time is dim');
  const footer = nodeWithId(mergedTree, SHEET_PULL_ID);
  assert.ok(footer, 'a merge sheet draws its seen control in its footer');
  const footerRow = [...walk(nodeWithId(mergedTree, SHEET_PANEL_ID))].map(([node]) => node)
    .find((node) => called(node, 'border_t').length > 0 && [...walk(node)].some(([kid]) => kid === footer));
  assert.ok(footerRow, 'a merge sheet draws its footer row');
  assert.equal(lastCall(footerRow, 'bg'), mockup.popover, 'a merge sheet footer sits on popover');
});

// Every colour a tree draws, its focus and hover styles included.
const coloursDrawn = (tree) => [...walk(tree)].map(([node]) => node).flatMap((node) => [node,
  ...['focus', 'hover'].flatMap((name) => called(node, name).filter(([declare]) => typeof declare === 'function').map(([declare]) => {
    const style = element('div');
    declare(style);
    return style;
  }))])
  .flatMap((node) => ['bg', 'text_color', 'border_color'].flatMap((name) => called(node, name).map(([colour]) => colour)));
// A hex colour without its alpha.
const opaque = (colour) => (/^#[0-9a-f]{8}$/i.test(colour) ? colour.slice(0, 7) : colour);
const PALETTE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1),
  boardCard(3, 'Proposed: Add a thing', 'Backlog', 2, { waitsOn: 'suggested' }),
  boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] }),
  boardCard(2, 'Second work', 'Ready', 2, { blockers: [4] }),
  boardCard(5, 'Running', 'In progress', 1),
  boardCard(7, 'Merging one', 'In review', 1),
  boardCard(8, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge' }),
];
// The trees `apply` draws, run on each host before it loads: a Board of every card state, Decisions with two waiting
// merges, which draws the progress, and Decisions with nothing read, whose Board tab is off.
async function paletteTrees(apply) {
  const board = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  const decisions = await loadPanel(OK, { view: 'decisions' });
  const empty = await loadPanel(OK, { view: 'decisions' });
  for (const host of [board, decisions, empty]) apply(host);
  board.setCache({ ...panelCache([]), boards: [boardOf('a', PALETTE_CARDS)] });
  decisions.setCache(panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]));
  empty.setCache(panelCache([]));
  for (const host of [board, decisions, empty]) await host.panel.load();
  return { board: board.render(), decisions: decisions.render(), empty: empty.render() };
}
// The panel on Herdr's own colours, each a role's name in these scenes or `override` where the theme sets it: `done` drawn as
// `ansi2`, `dim` as `muted`, a chip's label in the foreground, and no mockup colour.
function assertHerdrColours({ board, decisions, empty }, why, override) {
  const drawn = [board, decisions, empty].flatMap(coloursDrawn);
  assert.deepEqual(drawn.filter((colour) => colour.startsWith('done') || colour.startsWith('dim')), [],
    `${why}: done reads as ansi2 and dim as muted`);
  assert.equal(lastCall(nodeWithId(empty, 'fabraik-queue-view-tab-board'), 'text_color'), 'muted', `${why}: the off Board tab is muted`);
  assert.equal(lastCall(nodesOf(decisions, 'progress-indicator')[0], 'bg'), 'ansi2', `${why}: the progress fills in ansi2`);
  for (const [card, label] of [[2, 'Blocked'], [7, 'Merging'], [8, 'Awaiting your yes']]) {
    assert.equal(colourOf(boardCardOf(board, card), label), 'foreground', `${why}: card ${card}'s ${label} chip reads in the foreground`);
  }
  assert.deepEqual([...new Set(drawn.filter((colour) => colour.startsWith('#')).map(opaque))], override === undefined ? [] : [override],
    `${why}: the only hex drawn is the theme's own`);
}

// new behaviour: a theme that is a mockup theme's preset draws the mockup's colours in place of Herdr's.
test("under a theme named graphite, ink or paper whose colours match its preset, the panel draws the mockup's colour for every role, green for done and ansi2, and its passing shade for dim", async () => {
  for (const { name, scene } of [{ name: 'graphite', scene: GRAPHITE_SCENE }, { name: 'ink', scene: presetScene('ink', '20') },
    { name: 'paper', scene: PAPER_SCENE }]) {
    const mockup = MOCKUP[name];
    const { board, decisions, empty } = await paletteTrees((host) => Object.assign(host, scene));
    const drawn = new Set([board, decisions, empty].flatMap(coloursDrawn).map(opaque));
    const replaced = Object.keys(mockup);
    const herdrDrawn = replaced.filter((role) => drawn.has(scene.theme[role]));
    assert.deepEqual(herdrDrawn, [], `${name}: no role the mockup names is drawn in Herdr's colour`);
    const allowed = new Set([...Object.values(mockup), ...Object.values(MOCKUP_SHADES[name]),
      ...HERDR_ROLES.filter((role) => !replaced.includes(role)).map((role) => scene.theme[role])]);
    assert.deepEqual([...drawn].filter((colour) => !allowed.has(colour)), [], `${name}: every colour drawn is the mockup's, a shade or a role it leaves`);
    const boardDrawn = new Set(coloursDrawn(board).map(opaque));
    const inReview = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
    Object.assign(inReview, scene);
    inReview.setCache(moveCache(SHOW_CARDS));
    await inReview.panel.load();
    const queuedDrawn = new Set(coloursDrawn(inReview.render()).map(opaque));
    for (const role of ['canvas', 'raised', 'surface', 'popover', 'border', 'foreground', 'muted', 'blocked', 'working', 'done', 'idle', 'ansi5', 'accent']) {
      assert.ok((role === 'popover' ? queuedDrawn : boardDrawn).has(mockup[role]), `${name}: the Board draws ${role} as the mockup's ${mockup[role]}`);
    }
    assert.equal(lastCall(nodesOf(decisions, 'progress-indicator')[0], 'bg'), mockup.done, `${name}: ansi2 is the mockup's green done`);
    assert.equal(lastCall(nodesOf(decisions, 'progress-track')[0], 'bg'), mockup.selected, `${name}: the track is the mockup's selected`);
    assert.equal(lastCall(nodeWithId(empty, 'fabraik-queue-view-tab-board'), 'text_color'), mockup.dim,
      `${name}: the off Board tab is dim's passing shade`);
  }
});

// new behaviour: in a known theme a chip, a blocker note and a drag target take the mockup's tints, and a chip's label
// its role's passing shade.
test("a chip, a Board blocker note and a drag target in a known theme take their role's mockup tints, and a chip its passing shade for text", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  for (const [card, label, role] of [[2, 'Blocked', 'blocked'], [7, 'Merging', 'working'], [8, 'Awaiting your yes', 'done']]) {
    const chip = pathTo(boardCardOf(board, card), label).at(-1);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `card ${card}: the ${label} chip is tinted ${role} at 29`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `card ${card}: the ${label} chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[role], `card ${card}: the ${label} chip reads in ${role}'s passing shade`);
  }
  const note = [...walk(boardCardOf(board, 4))].map(([node]) => node).filter((node) => flatText(node).includes('Blocked: waits for card ')
    && called(node, 'border_1').length > 0).at(-1);
  assert.ok(note, 'card 4 draws its blocker note box');
  assert.equal(lastCall(note, 'bg'), `${mockup.blocked}1f`, 'the blocker note is tinted blocked at 1f');
  assert.equal(lastCall(note, 'border_color'), `${mockup.blocked}29`, 'the blocker note is outlined in blocked at 29');

  const host = await boardScene('/repos/a', moveCache());
  Object.assign(host, GRAPHITE_SCENE);
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.equal(lastCall(nodeWithId(drag.tree, `${BOARD_ID}list-ready`), 'bg'), `${mockup.accent}1f`, 'the drag target is tinted accent at 1f');
});

// new behaviour: the mockup's compact chip on the Board is 19 high and its column count 16 high, each tinted in its role for fill and
// outline with its passing shade for text. Run on the graphite scene, whose colours are the mockup's.
test("a Board chip is 19 high and a Board count chip 16 high, with its role's tint for fill and outline and its passing shade for text", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  for (const [card, label, role] of [[2, 'Blocked', 'blocked'], [7, 'Merging', 'working'], [8, 'Awaiting your yes', 'done']]) {
    const chip = pathTo(boardCardOf(board, card), label).at(-1);
    assert.equal(lastCall(chip, 'h'), 19, `card ${card}: the ${label} chip is 19 high`);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `card ${card}: the ${label} chip is filled with ${role}'s tint`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `card ${card}: the ${label} chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[role], `card ${card}: the ${label} chip reads in ${role}'s passing shade`);
  }
  for (const [id, role, shade] of [['needs', 'blocked', 'blocked'], ['backlog', 'idle', 'idle'], ['ready', 'ansi5', 'ansi5'],
    ['progress', 'working', 'working'], ['merged', 'ansi2', 'done']]) {
    const column = boardColumnOf(board, id);
    const count = strings(column)[1];
    const chip = [...walk(column)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === count);
    assert.ok(chip, `${id}: the count ${count} is drawn alone`);
    assert.equal(lastCall(chip, 'h'), 16, `${id}: the count chip is 16 high`);
    assert.equal(lastCall(chip, 'bg'), `${mockup[role]}29`, `${id}: the count chip is filled with ${role}'s tint`);
    assert.equal(lastCall(chip, 'border_color'), `${mockup[role]}29`, `${id}: the count chip is outlined in its tint`);
    assert.equal(lastCall(chip, 'text_color'), shades[shade], `${id}: the count chip reads in ${shade}'s passing shade`);
  }
});

// new behaviour: a Board card's body is its title at 13 medium on raised with no hover fill, and the first Ready card's rank
// badge is tinted in the Ready role (ansi5) beside a NEXT mark in its passing shade, 10 bold and named Next. Run on the
// graphite scene, whose colours are the mockup's.
test("a Board card's body is a 13 medium title on raised with no hover fill, and its first Ready badge is tinted in the Ready role beside a NEXT mark named Next", async () => {
  const mockup = MOCKUP.graphite;
  const shades = MOCKUP_SHADES.graphite;
  const { board } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE));
  const card = boardCardOf(board, 4);
  assert.equal(lastCall(card, 'bg'), mockup.raised, 'the card sits on raised');
  assert.equal(called(card, 'hover').length, 0, 'the card has no hover fill');
  const title = pathTo(card, 'Top work');
  assert.equal(sizeOf(card, 'Top work'), 13, 'the title is 13');
  assert.ok(title.some((found) => called(found, 'font_medium').length > 0), 'the title is medium');
  assert.ok(!title.some((found) => called(found, 'font_semibold').length > 0), 'the title is not semibold');

  const badge = pathTo(card, '1').at(-1);
  assert.equal(lastCall(badge, 'bg'), `${mockup.ansi5}29`, 'the first Ready badge is tinted ansi5');
  assert.equal(lastCall(badge, 'border_color'), mockup.ansi5, 'the badge is outlined in ansi5');
  assert.equal(colourOf(card, '1'), shades.ansi5, "the badge digit reads in ansi5's passing shade");
  assert.ok(strings(card).includes('Next'), 'the card draws a Next mark');
  assert.equal(colourOf(card, 'Next'), shades.ansi5, "the Next mark reads in ansi5's passing shade");
  assert.equal(sizeOf(card, 'Next'), 10, 'the Next mark is 10');
  assert.ok(pathTo(card, 'Next').some((found) => called(found, 'font_bold').length > 0), 'the Next mark is bold');
  assert.ok(pathTo(card, 'Next').some((found) => labelOf(found) === 'Next'), 'the Next mark is named Next');
});

// new behaviour: the note that a queued merge is not stopped sits in the card's body as a box on popover with a border,
// rounded 5, in 11 muted with Disable auto-merge in semibold, in place of a line in the card's footer.
test('a card in review carries its queued-merge note as a muted box in its body, naming Disable auto-merge', async () => {
  const mockup = MOCKUP.graphite;
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  Object.assign(host, GRAPHITE_SCENE);
  host.setCache(moveCache(SHOW_CARDS));
  await host.panel.load();
  const card = boardCardOf(host.render(), 7);
  const nodes = [...walk(card)].map(([node]) => node);
  const note = nodes.filter((node) => called(node, 'border_1').length > 0 && textOf(node).replace(/\s+/g, ' ').includes('Disable auto-merge')).at(-1);
  assert.ok(note, 'the card draws its queued-merge note as an outlined box');
  const footer = nodes.find((node) => called(node, 'border_t').length > 0 && [...walk(node)].some(([kid]) => kid === note));
  assert.equal(footer, undefined, 'the note is in the card body, not its footer');
  assert.equal(lastCall(note, 'bg'), mockup.popover, 'the note is on popover');
  assert.equal(lastCall(note, 'border_color'), mockup.border, 'the note is outlined in border');
  assert.equal(lastCall(note, 'rounded'), 5, 'the note is rounded 5');
  assert.equal(lastCall(note, 'text_size'), 11, 'the note is 11');
  assert.equal(lastCall(note, 'text_color'), mockup.muted, 'the note is muted');
  for (const word of ['Disable', 'auto-merge']) assert.ok(drawnSemibold(note, word), `${word} is semibold`);
});

// Whether the node of `root` holding a string with `word` in it, or one of its ancestors below `root`, is drawn semibold.
function drawnSemibold(root, word) {
  const parents = new Map([...walk(root)].map(([node, parent]) => [node, parent]));
  let node = [...parents.keys()].find((found) => found.kids.some((kid) => typeof kid === 'string' && kid.includes(word)));
  assert.ok(node, `${word} is drawn`);
  for (; node !== root; node = parents.get(node)) if (called(node, 'font_semibold').length > 0) return true;
  return false;
}

// new behaviour: Herdr wraps a row only between its children, so the Board's blocker line and the queued-merge note hold each
// plain run as one child per word, and the blocker link keeps the comma after it in one unit no line can break inside.
test('a Board blocker line and a queued-merge note wrap between words: each plain run is one word per child, and a blocker link keeps its comma', async () => {
  const cards = [boardCard(1, 'Stand-in in review', 'In review', 1), boardCard(4, 'Top work', 'Ready', 1, { blockers: [1] })];
  const board = (await boardScene('/repos/a', { ...panelCache([]), boards: [boardOf('a', cards)] })).render();
  const link = buttonsIn(boardCardOf(board, 4)).find((button) => button.elementId === `${BOARD_ID}blocker-4-1`);
  assert.ok(link, 'card 4 draws its blocker link');
  const row = [...walk(boardCardOf(board, 4))].map(([node]) => node)
    .find((node) => called(node, 'flex_wrap').length > 0 && flatText(node).startsWith('Blocked: waits for card '));
  assert.ok(row, 'card 4 draws its blocker line as a wrapping row');
  assert.equal(flatText(row), 'Blocked: waits for card #1, Stand-in in review to merge first.', 'the blocker line reads as it did');
  const wordsOf = (node) => [...walk(node)].flatMap(([found]) => found.kids.filter((kid) => typeof kid === 'string'));
  for (const text of wordsOf(row)) assert.ok(!/\s/.test(text.trim()), `the blocker line holds one word per child, not ${JSON.stringify(text)}`);
  const unit = [...walk(row)].find(([node]) => node.kids.includes(link))?.[0];
  assert.ok(unit && unit !== row && called(unit, 'flex_wrap').length === 0, 'the blocker link sits in a unit that is neither the wrapping row nor wraps itself');
  assert.equal(flatText(unit).trim(), '#1,', 'the unit holds the link and the comma after it');

  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a' });
  host.setCache(moveCache(SHOW_CARDS));
  await host.panel.load();
  const note = [...walk(boardCardOf(host.render(), 7))].map(([node]) => node)
    .filter((node) => called(node, 'border_1').length > 0 && flatText(node).replace(/\s+/g, ' ').trim() === SHOW_FIRST_QUEUED).at(-1);
  assert.ok(note, 'card 7 draws its queued-merge note');
  assert.equal(flatText(note), SHOW_FIRST_QUEUED, 'the queued-merge note reads as it did');
  for (const text of wordsOf(note)) assert.ok(!/\s/.test(text.trim()), `the queued-merge note holds one word per child, not ${JSON.stringify(text)}`);
  for (const word of ['Disable', 'auto-merge']) assert.ok(drawnSemibold(note, word), `${word} is semibold`);
});

// new behaviour: a theme the mockup does not draw, or one whose replaced roles the person changed, keeps Herdr's colours.
test("a theme that matches no mockup theme, or a mockup theme with a role it replaces overridden, draws Herdr's colours with done as ansi2, dim as muted and role text in the foreground", async () => {
  const mockupPresets = [GRAPHITE_SCENE, presetScene('ink', '20'), PAPER_SCENE].flatMap((scene) => scene.themes);
  // Herdr's documented layout override of Graphite's accent: every other role as the Graphite preset has it.
  const accent = '#a7b4c6';
  const overridden = (host) => {
    host.theme = new Proxy({}, { get: (_target, name) => (name === 'accent' ? accent : String(name)) });
    host.themes = [{ name: 'graphite', light: false, colors: ROLE_NAMES }];
  };
  for (const [why, apply, override] of [
    ['Moss', (host) => { host.themes = [{ name: 'moss', light: false, colors: ROLE_NAMES }, ...mockupPresets]; }, undefined],
    ['a custom theme', (host) => { host.themes = mockupPresets; }, undefined],
    ['Graphite with its accent overridden', overridden, accent],
  ]) {
    const trees = await paletteTrees(apply);
    assertHerdrColours(trees, why, override);
    if (override !== undefined) assert.ok(coloursDrawn(trees.board).map(opaque).includes(accent), `${why}: the Board draws ${accent}`);
  }
});

// new behaviour: a themes list the panel cannot read leaves it on Herdr's colours and never stops a view drawing.
test("a themes list that throws, is not a list or holds an entry without colours leaves the panel on Herdr's colours", async () => {
  for (const [why, apply] of [
    ['a list that throws', (host) => { Object.defineProperty(host, 'themes', { get() { throw new Error('no themes'); } }); }],
    ['a list that is not a list', (host) => { host.themes = { name: 'graphite', light: false, colors: ROLE_NAMES }; }],
    ['an entry without colours', (host) => { host.themes = [{ name: 'graphite', light: false }]; }],
  ]) {
    assertHerdrColours(await paletteTrees(apply), why);
  }
});

// The shared header (S1), from the mockup's header and its compact chip: the bar, its tabs, its Board middle and its Refresh.
const headerOf = (tree) => {
  const bars = [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 48);
  assert.equal(bars.length, 1, `one 48 high header is drawn, found ${bars.length}`);
  return bars[0];
};
const partsOf = (header) => header.kids.filter((kid) => typeof kid !== 'string');
const padded = (node, size) => lastCall(node, 'p') === size || (lastCall(node, 'px') === size && lastCall(node, 'py') === size);
const squared = (node, size) => lastCall(node, 'size') === size || (lastCall(node, 'w') === size && lastCall(node, 'h') === size);
// What a node or any element under it sets by `name`.
const setBelow = (node, name) => [...walk(node)].flatMap(([found]) => called(found, name));
const HEADER_VIEWS = [
  { name: 'Decisions', props: { view: 'decisions' }, tab: 0 },
  { name: 'the Floor', props: { view: 'floor' }, tab: 1 },
  { name: 'the Board', props: { view: 'board', repository: '/repos/a' }, tab: 2 },
];
const headerScene = async (view, /** @type {(host: PanelHost) => unknown} */ apply = () => {}) => {
  const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
  apply(host);
  host.setCache({ ...panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]), boards: [boardOf('a', [])] });
  await host.panel.load();
  return host;
};

// new behaviour
test("every view's header draws its Read at stamp wholly in monospace at 11, in dim", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 19, 15, 30).getTime() });
  for (const view of HEADER_VIEWS) {
    const host = await loadPanel(OK, { ...view.props, overlay: 'overlay-7' });
    Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' } });
    host.setCache({ ...panelCache([inRepository('a', 'merge', 1), inRepository('b', 'merge', 2)]), boards: [boardOf('a', [])],
      refreshedAt: new Date(2026, 10, 19, 14, 2).toISOString() });
    await host.panel.load();
    const stamps = [...walk(headerOf(host.render()))].map(([node]) => node)
      .filter((node) => node.kids.some((kid) => typeof kid === 'string') && flatText(node) === 'Read at 14:02');
    assert.equal(stamps.length, 1, `${view.name}: the header holds one Read at stamp, found ${stamps.length}`);
    const [stamp] = stamps;
    assert.equal(lastCall(stamp, 'text_size'), 11, `${view.name}: the stamp is set at 11`);
    assert.equal(lastCall(stamp, 'text_color'), MOCKUP.graphite.dim, `${view.name}: the stamp reads in dim`);
    assert.deepEqual(called(stamp, 'font_family').at(-1), ['Fira Code'], `${view.name}: the stamp, its words included, is set in the monospace face`);
  }
});

// new behaviour
test("every view's header is a 48 high surface bar whose middle part sits between a left and a right part of equal basis", async () => {
  for (const view of HEADER_VIEWS) {
    const header = headerOf((await headerScene(view)).render());
    assert.equal(lastCall(header, 'bg'), 'surface', `${view.name}: the bar is on surface`);
    assert.equal(called(header, 'border_b').length, 1, `${view.name}: the bar has a bottom border`);
    assert.equal(lastCall(header, 'px'), 12, `${view.name}: the bar pads 12 across`);
    assert.equal(lastCall(header, 'gap'), 14, `${view.name}: the bar's parts are 14 apart`);
    const parts = partsOf(header);
    assert.equal(parts.length, 3, `${view.name}: the bar holds a left, a middle and a right part`);
    const [left, middle, right] = parts;
    assert.equal(called(left, 'flex_1').length, 1, `${view.name}: the left part grows from basis 0`);
    assert.equal(called(right, 'flex_1').length, 1, `${view.name}: the right part grows from basis 0, as the left does`);
    assert.equal(called(right, 'justify_end').length, 1, `${view.name}: the right part is justified to the end`);
    assert.equal(called(middle, 'flex_none').length, 1, `${view.name}: the middle part keeps its own size`);
    assert.equal(called(middle, 'flex_1').length, 0, `${view.name}: the middle part does not grow`);
  }
});

// new behaviour
test("the view tabs are a segmented control on canvas, the current tab raised, and the Decisions count a monospace done chip", async () => {
  for (const view of HEADER_VIEWS) {
    const tree = (await headerScene(view)).render();
    const tabs = tabsOf(tree);
    const control = [...walk(tree)].map(([node]) => node).find((node) => node.kids.includes(tabs[0]));
    assert.ok(control, `${view.name}: the tabs share one control`);
    assert.equal(lastCall(control, 'bg'), 'canvas', `${view.name}: the control is on canvas`);
    assert.ok(padded(control, 2), `${view.name}: the control pads 2`);
    assert.equal(lastCall(control, 'gap'), 2, `${view.name}: its tabs are 2 apart`);
    assert.equal(called(control, 'border_1').length, 1, `${view.name}: the control has an outline`);
    assert.equal(lastCall(control, 'border_color'), 'border', `${view.name}: the control is outlined in border`);
    assert.equal(lastCall(control, 'rounded'), 7, `${view.name}: the control is rounded 7`);
    for (const [index, tab] of tabs.entries()) {
      assert.equal(lastCall(tab, 'h'), 26, `${view.name}: tab ${index} is 26 high`);
      assert.equal(lastCall(tab, 'px'), 11, `${view.name}: tab ${index} pads 11`);
      assert.equal(lastCall(tab, 'rounded'), 5, `${view.name}: tab ${index} is rounded 5`);
      assert.equal(lastCall(tab, 'text_size'), 12, `${view.name}: tab ${index} is set at 12`);
      if (index === view.tab) {
        assert.equal(lastCall(tab, 'bg'), 'raised', `${view.name}: the current tab is raised`);
        assert.equal(lastCall(tab, 'border_color'), 'border', `${view.name}: the current tab is outlined in border`);
        assert.equal(lastCall(tab, 'text_color'), 'foreground', `${view.name}: the current tab reads in the foreground`);
        assert.equal(called(tab, 'font_semibold').length, 1, `${view.name}: the current tab is semibold`);
      } else {
        assert.equal(called(tab, 'font_medium').length, 1, `${view.name}: tab ${index} is medium`);
        assert.equal(lastCall(tab, 'text_color'), isDisabled(tab) ? 'dim' : 'muted', `${view.name}: tab ${index} reads muted`);
      }
    }
  }

  const { decisions } = await paletteTrees((host) => Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' } }));
  const [tab] = tabsOf(decisions);
  const chip = [...walk(tab)].map(([node]) => node).find((node) => node.kids.length === 1 && node.kids[0] === '2');
  assert.ok(chip, 'the Decisions tab ends with its waiting count');
  assert.deepEqual(called(chip, 'font_family').at(-1), ['Fira Code'], 'the count is set in the monospace face Herdr names');
  assert.equal(lastCall(chip, 'px'), 5, 'the count chip pads 5');
  assert.equal(lastCall(chip, 'rounded'), 8, 'the count chip is rounded 8');
  assert.equal(lastCall(chip, 'text_size'), 10.5, 'the count is set at 10.5');
  assert.equal(called(chip, 'font_semibold').length, 1, 'the count is semibold');
  assert.equal(lastCall(chip, 'bg'), `${MOCKUP.graphite.done}29`, 'the count chip is tinted done');
  assert.deepEqual([called(chip, 'border_1'), called(chip, 'border_color')], [[], []], 'the count chip has no outline');
  assert.equal(lastCall(chip, 'text_color'), MOCKUP_SHADES.graphite.done, "the count reads in done's passing shade");
});

// new behaviour
test("the Board header names its project and draws its Coordinator state as a pill in its role, and a line with no state as muted words", async () => {
  const spaces = [herdrSpace('s1', '/repos/a', [herdrTab('s1-coordinator', 'Coordinator')])];
  const withState = (state) => (host) => Object.assign(host, { spaceList: spaces, paneList: [herdrPane('p1', 's1-coordinator', state)],
    machineList: [{ name: null, layout: 'ready' }] });
  const board = HEADER_VIEWS[2];
  const pillsOf = (middle) => [...walk(middle)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 24 && lastCall(node, 'rounded') === 12);

  for (const [state, word, role] of [['blocked', 'waiting on you', 'blocked'], ['working', 'working', 'working'], ['done', 'done', 'done'],
    ['idle', 'idle', 'idle'], [null, 'starting', 'idle']]) {
    const host = await headerScene(board, (found) => { Object.assign(found, GRAPHITE_SCENE); withState(state)(found); });
    const pills = pillsOf(partsOf(headerOf(host.render()))[1]);
    assert.equal(pills.length, 1, `${state}: one pill is drawn, found ${pills.length}`);
    const [pill] = pills;
    assert.ok(flatText(pill).includes(word), `${state}: the pill says ${word}: ${flatText(pill)}`);
    assert.equal(lastCall(pill, 'px'), 9, `${state}: the pill pads 9`);
    assert.equal(lastCall(pill, 'bg'), `${MOCKUP.graphite[role]}29`, `${state}: the pill is tinted ${role}`);
    assert.equal(lastCall(pill, 'border_color'), `${MOCKUP.graphite[role]}29`, `${state}: the pill is outlined in its tint`);
    assert.deepEqual([...new Set(setBelow(pill, 'text_color').map(([colour]) => colour))], [MOCKUP_SHADES.graphite[role]],
      `${state}: the pill reads in ${role}'s shade`);
    assert.ok([...walk(pill)].some(([node]) => lastCall(node, 'size') === 6 && lastCall(node, 'bg') === MOCKUP.graphite[role]),
      `${state}: the pill leads with a 6 dot in ${role}`);
    assert.ok(setBelow(pill, 'text_size').some(([size]) => size === 10.5), `${state}: the pill text is 10.5`);
    assert.ok(setBelow(pill, 'font_semibold').length > 0, `${state}: the pill text is semibold`);
  }

  const middleOf = async (apply) => partsOf(headerOf((await headerScene(board, apply)).render()))[1];
  const working = await middleOf(withState('working'));
  const name = [...walk(working)].map(([node]) => node).find((node) => node.kids.includes('a'));
  assert.ok(name, 'the project is named by its folder');
  assert.equal(lastCall(name, 'text_size'), 14, "the project's name is set at 14");
  assert.equal(called(name, 'font_semibold').length, 1, "the project's name is semibold");
  const bar = [...walk(working)].map(([node]) => node).find((node) => node.kids.includes('|'));
  assert.ok(bar, 'a bar follows the name');
  assert.equal(lastCall(bar, 'text_color'), 'muted', 'the bar is dim, which is muted on Herdr\'s own colours');

  const none = await middleOf((found) => Object.assign(found, { spaceList: [], paneList: [], machineList: [{ name: null, layout: 'ready' }] }));
  assert.deepEqual(pillsOf(none), [], 'a line with no state draws no pill');
  assert.equal(colourOf(none, 'No Herdr space for this project'), 'muted', 'a line with no state is muted words');
});

// new behaviour
test("a view's Refresh is the refresh icon named Refresh, 26 square, and the panel's icon files include it", async () => {
  for (const view of HEADER_VIEWS) {
    const refresh = nodeWithId((await headerScene(view)).render(), 'fabraik-queue-view-refresh');
    assert.ok(refresh, `${view.name}: Refresh is drawn`);
    assert.equal(controlName(refresh), 'Refresh', `${view.name}: the control is named Refresh`);
    assert.equal(nameOf(refresh), '', `${view.name}: Refresh shows no word`);
    assert.deepEqual(iconPaths(refresh), ['mods/fabraik-queue/refresh.svg'], `${view.name}: Refresh is the refresh icon`);
    assert.equal(lastCall(nodesOf(refresh, 'svg')[0], 'size'), 14, `${view.name}: the icon is 14`);
    assert.ok(squared(refresh, 26), `${view.name}: Refresh is 26 square`);
    assert.equal(lastCall(refresh, 'rounded'), 5, `${view.name}: Refresh is rounded 5`);
  }
  const icon = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/refresh.svg', import.meta.url));
  assert.ok(existsSync(icon), "the panel's icon folder holds refresh.svg");
  assert.ok(readFileSync(icon, 'utf8').includes('M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5'), 'refresh.svg draws the mockup refresh path');
});

test('a release away from a column that takes the card, Esc from the press on, or a press after a release the Board never saw ends the drag with no move', async () => {
  for (const [why, end, drop] of /** @type {[string, (drag: ReturnType<typeof dragOn>, host: PanelHost) => unknown, boolean][]} */ ([
    ['a release outside every column', async (drag) => { drag.move(OUTSIDE); await drag.release(OUTSIDE); }, false],
    ['Esc', (_drag, host) => host.press('escape'), true],
    ['a press elsewhere on the Board', (drag) => drag.press(null, IN_READY), true],
    ['a press outside the Board', (drag) => drag.pressOutside(PAST_BOARD), true],
  ])) {
    const host = await boardScene('/repos/a', moveCache());
    const drag = dragOn(host);
    drag.press(1, centreOf(1));
    drag.move(IN_READY);
    assert.deepEqual(marked(drag.tree).outlined, ['ready'], `${why}: card 1 over Ready is taken first`);
    await end(drag, host);
    if (drop) {
      await drag.release(IN_READY);
    } else {
      drag.move(IN_READY);
      assert.deepEqual(marked(drag.tree), NO_MARKS, `${why}: over Ready afterwards nothing is marked`);
    }
    assert.deepEqual(ran(host), [], `${why}: no move runs`);
  }

  const host = await boardScene('/repos/a', moveCache());
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  assert.ok(drag.asked, "the press asks for a redraw, which draws the Board's Esc");
  assert.ok(trackedFocused(drag.tree), 'the press gives the keyboard to the Board');
  drag.move(IN_BACKLOG);
  await host.press('escape');
  drag.move(IN_READY);
  assert.deepEqual(marked(drag.tree), NO_MARKS, 'Esc before any target: over Ready afterwards nothing is marked');
  await drag.release(IN_READY);
  assert.deepEqual(ran(host), [], 'Esc before any target: the drop on Ready runs no move');
});

test('only a card with a move control that is on drags', async () => {
  const draggable = (tree) => boardCardsIn(tree)
    .filter((node) => called(node, 'cursor_grab').length > 0 && called(node, 'on_mouse_down').length > 0).map(cardNumber).sort((a, b) => a - b);
  const drawn = async (cards, fields) => (await boardScene('/repos/a', moveCache(cards, fields))).render();
  const unread = MOVE_CARDS.map((card) => (card.card === 4 ? { ...card, unread: 'its details were not read' } : card));
  for (const [why, tree, cards] of [
    ['a GitHub board', await drawn(MOVE_CARDS), [1, 4, 6]],
    ['an order not read', await drawn(MOVE_CARDS, { orderUnread: 'the order file was not readable' }), [4, 6]],
    ['card 4 not read', await drawn(unread), [1, 6]],
  ]) assert.deepEqual(draggable(tree), cards, `${why}: the cards that drag`);

  const sheet = await boardScene('/repos/a', moveCache());
  await sheet.click(titleOf(sheet.render(), 4));
  assert.deepEqual(draggable(sheet.render()), [], 'no card drags while the side sheet is open');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const running = await boardScene('/repos/a', moveCache(), async () => {
    if (lastCommand(running) === 'move') await gate;
    return OK;
  });
  const pressing = pressMove(running, 'Move card 1 to Ready');
  assert.deepEqual(draggable(running.render()), [], 'no card drags while a move runs');
  release();
  await pressing;
});

test("a press on a card's move button or Show me first switch stops there, starts no drag and ends one in progress", async () => {
  const host = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  const press = (node) => handlerOf(node, 'on_mouse_down')({ button: 'left', click_count: 1, position: centreOf(4) }, host.cx);
  const tree = host.render();
  const controls = [['move button', named(tree, 'Move card 4 back to Backlog')], ['Show me first switch', switchOf(tree, 4)]];
  for (const [what, control] of controls) {
    const before = host.stopped;
    press(control);
    assert.equal(host.stopped, before + 1, `a press on the ${what} stops there`);
    const drag = dragOn(host);
    drag.move(IN_BACKLOG);
    assert.deepEqual(marked(host.render()), NO_MARKS, `a press on the ${what} holds no drag`);
  }

  const drag = dragOn(host);
  drag.press(4, centreOf(4));
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree).outlined, ['backlog'], "card 4's own press holds a drag over Backlog");
  press(controls[0][1]);
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(host.render()), NO_MARKS, "a press on a card's move button ends the drag in progress");
  assert.deepEqual(ran(host), [], 'no move runs');
});

test('on a board whose reader predates places a Ready card drags only to Backlog', async () => {
  const host = await boardScene('/repos/a', moveCache(MOVE_CARDS, { places: undefined }));
  const drag = dragOn(host);
  drag.press(6, centreOf(6));
  drag.move(topHalf(4));
  assert.deepEqual(marked(drag.tree), NO_MARKS, "card 6 over card 4's top half marks nothing");
  await drag.release(topHalf(4));
  assert.deepEqual(ran(host), [], 'a drop within Ready to build runs nothing');
  drag.press(6, centreOf(6));
  drag.move(IN_BACKLOG);
  assert.deepEqual(marked(drag.tree).outlined, ['backlog'], 'card 6 over Backlog is outlined');
});

// Show me first: the switch a GitHub board's Ready to build and In progress cards, and their Board sheets, carry. The
// expected lines, names, ids, commands and states are written by hand from the plan's S3 section, its S4 pattern bullet
// and its Visual direction, never read off the panel: the switch draws the marker its read gives, a press writes the
// opposite state, and an unread marker is a line in its place, never a switch drawn off.
const SHOW_FIRST_OLD_READER = "Show me first not offered: this project's queue reader predates it";
const SHOW_FIRST_QUEUED = 'If its merge is already queued, Show me first does not stop it: use Disable auto-merge on its pull request';
const TURNED_ON = 'Show me first turned on; the board confirms on its next read';
const SHOW_FIRST_NOT_READ = 'Show me first not read: its labels are not text';
const SHEET_SHOW_FIRST_ID = `${FLOOR_ID}sheet-show-first`;
// Card 1, marked, in Backlog; the proposal 2 in the Ready column, which the Board draws in Backlog; cards 4, marked, and
// 6 ranked 1 and 2 in Ready; card 8, marked, in progress; card 7 merging; card 5 awaiting a yes, its labels not read.
const SHOW_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1), showFirst: true }),
  boardCard(2, 'Proposed: An idea', 'Ready', 1, { version: versionOf(2), showFirst: false }),
  boardCard(4, 'Top work', 'Ready', 2, { version: versionOf(4), showFirst: true }),
  boardCard(6, 'Second work', 'Ready', 3, { version: versionOf(6), showFirst: false }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8), showFirst: true }),
  boardCard(7, 'Merging one', 'In review', 1, { version: versionOf(7), showFirst: false }),
  boardCard(5, 'Ship it', 'Awaiting push', 1, { version: versionOf(5), showFirst: { unread: 'its labels are not text' } }),
];
const SWITCH_CARDS = [4, 6, 7, 8];
const SHOW_MOVES = ['Move card 1 to Ready', 'Move card 4 back to Backlog', 'Move card 6 back to Backlog', 'Move card 6 up to place 1'];
// SHOW_CARDS with one card's marker replaced; undefined leaves the field out of the cache, as a reader that predates it does.
const markedAs = (number, showFirst) => SHOW_CARDS.map((card) => (card.card === number ? { ...card, showFirst } : card));
const switchesIn = (node) => nodesOf(node, 'toggle');
const checkedOf = (toggle) => called(toggle, 'pressed').at(-1)?.[0];
// A switch's words, its parts joined: "Show me first" or "Working"; its state is in its name and its pressed state.
const switchText = (toggle) => strings(toggle).join(' ').replace(/\s+/g, ' ').trim();
const drawOrder = (tree, node) => [...walk(tree)].findIndex(([found]) => found === node);
const showFirstCalls = (host) => ran(host).filter(({ args }) => args[1] === 'show-first');

function switchOf(tree, card) {
  const found = nodeWithId(tree, `${BOARD_ID}show-first-${card}`);
  assert.equal(found?.kind, 'toggle', `card ${card} draws a Show me first toggle`);
  return found;
}

function sheetSwitchOf(tree) {
  const found = nodeWithId(nodeWithId(tree, SHEET_ID), SHEET_SHOW_FIRST_ID);
  assert.equal(found?.kind, 'toggle', 'the sheet draws a Show me first toggle');
  return found;
}

// Presses a drawn switch as the kit does, handing its change handler the opposite of the state it draws, unless it is
// off, and settles what the press started, the refresh after it included.
function pressSwitch(host, toggle) {
  const change = called(toggle, 'on_change').at(-1)?.[0];
  return host.task((cx) => { if (!isDisabled(toggle)) change(!checkedOf(toggle), cx); });
}

test('ANTI-REGRESSION: a Board card shows Show me first as its read holds it, says when its marker was not read and never draws that as off', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false], [8, true], [7, false]]) {
    const toggle = switchOf(tree, card);
    const word = on ? 'on' : 'off';
    assert.equal(checkedOf(toggle), on, `card ${card}'s switch is ${word}, as its read gives`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch shows its words`);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${word}`, `card ${card}'s switch is named for its card and state`);
    assert.ok(!isDisabled(toggle), `card ${card}'s switch is on while nothing runs`);
    const [, row] = [...walk(boardCardOf(tree, card))].find(([node]) => node === toggle);
    assert.equal(row.kids.at(-1), toggle, `card ${card}'s switch is last in its control row`);
    assert.ok(called(row, 'flex_wrap').length > 0 && called(row, 'gap').at(-1)?.[0] === 6, `card ${card}'s control row wraps with a gap of 6`);
  }
  const [, row6] = [...walk(boardCardOf(tree, 6))].find(([node]) => node === switchOf(tree, 6));
  assert.deepEqual(buttonsIn(row6).map(accessibleName), ['Move card 6 up to place 1', 'Move card 6 back to Backlog'], "card 6's switch shares the row of its moves");
  assert.deepEqual(switchesIn(tree).map(labelOf).sort(), SWITCH_CARDS.map((card) => `Show me first for card ${card}, ${[4, 8].includes(card) ? 'on' : 'off'}`),
    'only the Ready to build and In progress cards whose marker was read carry a switch: none on Backlog, the proposal or card 5');

  const unread = boardCardOf(tree, 5);
  assert.ok(strings(unread).includes(SHOW_FIRST_NOT_READ), `card 5 says its marker was not read: ${strings(unread).join(' | ')}`);
  assert.equal(colourOf(unread, SHOW_FIRST_NOT_READ), 'foreground', 'the not-read line is a problem line');
  assert.equal(sizeOf(unread, SHOW_FIRST_NOT_READ), 12, 'the not-read line is 12');
  assert.ok(!strings(unread).some((text) => /^(on|off)$/.test(text.trim()) || text.includes('Show me first:')), 'card 5 draws no state, never off');
  assert.equal(strings(tree).filter((text) => text.startsWith('Show me first not read')).length, 1, 'only card 5 says its marker was not read');

  const merging = boardCardOf(tree, 7);
  const queuedNotes = (node) => [...walk(node)].map(([found]) => found)
    .filter((found) => called(found, 'border_1').length > 0 && textOf(found).replace(/\s+/g, ' ').trim() === SHOW_FIRST_QUEUED);
  const [queued] = queuedNotes(merging);
  assert.ok(queued, 'the In review card draws the queued-merge note, its text whole across its nodes');
  assert.equal(lastCall(queued, 'text_color'), 'muted', 'the In review note is muted');
  assert.equal(lastCall(queued, 'text_size'), 11, 'the In review note is 11');
  assert.ok(![...walk(merging)].some(([found]) => called(found, 'border_t').length > 0 && [...walk(found)].some(([kid]) => kid === queued)),
    'the In review note is in the card body, not its footer');
  assert.equal(queuedNotes(tree).length, 1, 'only the In review card says a queued merge is not stopped');
  for (const line of [OLD_READER, SHOW_FIRST_OLD_READER]) assert.ok(!strings(tree).includes(line), `a board whose cards all carry their marker draws no "${line}"`);

  for (const [why, cards, fields, line, switches] of /** @type {[string, object[], object, string, number[]][]} */ ([
    ['a reader that predates moves', SHOW_CARDS, { moves: undefined }, OLD_READER, []],
    ['a reader that predates Show me first on one card', markedAs(4, undefined), {}, SHOW_FIRST_OLD_READER, [6, 7, 8]],
  ])) {
    const notes = (await boardScene('/repos/a', moveCache(cards, fields))).render();
    assert.ok(strings(notes).includes(line), `${why}: ${line} is drawn: ${strings(notes).join(' | ')}`);
    assert.equal(colourOf(notes, line), 'muted', `${why}: the line is muted`);
    for (const other of [OLD_READER, SHOW_FIRST_OLD_READER].filter((text) => text !== line)) {
      assert.ok(!strings(notes).includes(other), `${why}: no "${other}"`);
    }
    assert.deepEqual(switchesIn(notes).map(labelOf).sort(), switches.map((card) => `Show me first for card ${card}, ${card === 6 || card === 7 ? 'off' : 'on'}`), `${why}: the switches drawn`);
  }

  for (const showFirst of ['on', null, { unread: 3 }, { unread: 'x', more: true }]) {
    const malformed = (await boardScene('/repos/a', moveCache(markedAs(4, showFirst)))).render();
    assert.ok(strings(malformed).includes(UNREADABLE_ENTRY), `a marker of ${JSON.stringify(showFirst)} makes the board unreadable: ${strings(malformed).join(' | ')}`);
    assert.deepEqual(boardColumns(malformed), [], `a marker of ${JSON.stringify(showFirst)}: no column is drawn`);
  }
});

// The element that holds `node` in `tree`, which must be drawn there.
function holderOf(tree, node, what) {
  const found = [...walk(tree)].find(([kid]) => kid === node);
  assert.ok(found?.[1], `${what} is drawn inside the tree`);
  return found[1];
}

// new behaviour: a Board card's moves sit on a popover footer, Move to Ready outlined with its words and an arrow, Move up
// and Back to Backlog ghost glyphs. The expected roles, sizes and glyphs are written by hand from the plan's Visual
// direction Card footer and Moves bullets; the names and tooltips are the existing `cardMoves` ones.
test("a Board card's move controls sit on its popover footer, Move to Ready outlined with its words, Back to Backlog and Move up ghost glyphs, each named and tooltipped", async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  // Card 1 in Backlog, then cards 4 and 6 ranked 1 and 2 in Ready, each Ready card ending its row with its switch.
  for (const { card, moves, toggle } of [{ card: 1, moves: [['Move card 1 to Ready', 'Move to Ready']], toggle: false },
    { card: 4, moves: [['Move card 4 back to Backlog', 'Back to Backlog']], toggle: true },
    { card: 6, moves: [['Move card 6 up to place 1', 'Move up'], ['Move card 6 back to Backlog', 'Back to Backlog']], toggle: true }]) {
    const node = boardCardOf(tree, card);
    assert.ok(node, `card ${card} is drawn`);
    const buttons = moves.map(([name]) => named(node, name));
    const row = holderOf(node, buttons[0], `card ${card}'s first move`);
    const expected = toggle ? [...buttons, switchOf(tree, card)] : buttons;
    assert.deepEqual(row.kids, expected, `card ${card}'s control row holds its moves in order${toggle ? ', then its switch' : ''}`);
    if (toggle) assert.ok(called(switchOf(tree, card), 'ml_auto').length > 0, `card ${card}'s switch is pushed to the row's end`);
    const footer = holderOf(node, row, `card ${card}'s control row`);
    assert.equal(footer.kind, 'v_flex', `card ${card}'s control row sits in a column footer`);
    assert.equal(lastCall(footer, 'bg'), 'popover', `card ${card}'s footer is on popover`);
    assert.deepEqual(called(footer, 'border_t').at(-1), [1], `card ${card}'s footer has a 1 high top border`);
    assert.equal(lastCall(footer, 'border_color'), 'border', `card ${card}'s footer border is in border`);

    for (const [index, [name, label]] of moves.entries()) {
      const button = buttons[index];
      assert.equal(labelOf(button), name, `${name}: named for its card and move`);
      assert.equal(tooltipOf(button), label, `${name}: tooltipped ${label}`);
      assert.deepEqual(nodesOf(button, 'svg'), [], `${name}: draws no icon`);
      if (label === 'Move to Ready') {
        assert.equal(lastCall(button, 'border_color'), 'border', `${name}: outlined in border`);
        assert.deepEqual(strings(button).map((text) => text.trim()), ['Move to Ready →'], `${name}: holds its words and arrow`);
      } else {
        const glyph = label === 'Back to Backlog' ? '↶' : '↑';
        assert.equal(lastCall(button, 'border_color'), 'foreground00', `${name}: a ghost control, its outline clear at rest`);
        assert.deepEqual(strings(button), [glyph], `${name}: the ${glyph} glyph`);
        assert.equal(sizeOf(button, glyph), 14, `${name}: the glyph is 14`);
        assert.equal(lastCall(button, 'w'), 24, `${name}: 24 wide`);
      }
    }
  }
});

// new behaviour: the mockup's footer (.btn-sec "Move to Ready →"; ghost "↑" and "↶" before the switch). Herdr's own role
// names stand for the mockup's colours: the outlined button is outlined in `border`, a ghost one is clear at rest.
test("a Backlog card's footer holds the outlined Move to Ready, and a rank-two Ready card's holds Move up then Back to Backlog before its switch", async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  const ready = named(boardCardOf(tree, 1), 'Move card 1 to Ready');
  assert.equal(lastCall(ready, 'border_color'), 'border', 'Move to Ready is outlined in border');
  assert.ok(!called(ready, 'bg').some(([role]) => role === 'solid'), 'Move to Ready is not solid');
  assert.deepEqual(nodesOf(ready, 'svg'), [], 'Move to Ready draws no icon');
  assert.deepEqual(strings(ready).map((text) => text.trim()).filter(Boolean), ['Move to Ready →'], 'Move to Ready reads with its arrow');

  const node = boardCardOf(tree, 6);
  const up = named(node, 'Move card 6 up to place 1');
  const back = named(node, 'Move card 6 back to Backlog');
  assert.equal(lastCall(up, 'border_color'), 'foreground00', 'Move up is a ghost control');
  assert.equal(lastCall(back, 'border_color'), 'foreground00', 'Back to Backlog is a ghost control');
  assert.deepEqual(strings(up).map((text) => text.trim()), ['↑'], 'Move up is the up arrow');
  assert.deepEqual([strings(back).map((text) => text.trim()), nodesOf(back, 'svg')], [['↶'], []], 'Back to Backlog is the undo glyph, no icon');
  assert.deepEqual(holderOf(node, up, 'its first move').kids, [up, back, switchOf(tree, 6)], 'the row holds Move up, then Back to Backlog, then the switch');
});

// new behaviour: the mockup's switch shows only "Show me first"; its state is the accessible name's ", on|off" and its pressed state.
test('the Show me first switch shows only its words, and its name and pressed state say on or off', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false]]) {
    const toggle = switchOf(tree, card);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch shows only its words`);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${on ? 'on' : 'off'}`, `card ${card}'s switch is named with its state`);
    assert.equal(checkedOf(toggle), on, `card ${card}'s switch is ${on ? 'pressed' : 'not pressed'}`);
  }
});

// new behaviour: the Show me first switch is a sliding knob on a track. The expected roles, sizes, offsets and
// transition are written by hand from the plan's Visual direction Switch bullet, which transcribes the driven preview's
// CSS and card criterion 4; the words are the ones the ANTI-REGRESSION test above pins.
test('the Show me first switch slides its knob right on an accent track while on, rests left on a muted track while off, and keeps its words', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  for (const [card, on] of [[4, true], [6, false]]) {
    const word = on ? 'on' : 'off';
    const toggle = switchOf(tree, card);
    assert.equal(lastCall(toggle, 'h'), 24, `card ${card}'s switch is 24 high`);
    assert.equal(lastCall(toggle, 'rounded'), 12, `card ${card}'s switch is rounded 12`);
    assert.equal(lastCall(toggle, 'border_color'), 'foreground00', `card ${card}'s switch outline is clear at rest`);
    const track = [...walk(toggle)].map(([node]) => node).find((node) => lastCall(node, 'w') === 26 && lastCall(node, 'h') === 16);
    assert.ok(track, `card ${card}'s switch holds a 26 x 16 track`);
    assert.equal(lastCall(track, 'rounded'), 8, `card ${card}'s track is rounded 8`);
    assert.ok(called(track, 'border_1').length > 0, `card ${card}'s track is outlined`);
    assert.equal(lastCall(track, 'border_color'), on ? 'accent' : 'muted', `card ${card}'s track, ${word}, is outlined in ${on ? 'accent' : 'muted'}`);
    assert.equal(lastCall(track, 'bg'), on ? 'accent' : 'input', `card ${card}'s track, ${word}, is filled ${on ? 'accent' : 'input'}`);
    const knob = nodeWithId(track, `${BOARD_ID}show-first-${card}-knob`);
    assert.ok(knob, `card ${card}'s track holds a knob with its own id`);
    assert.ok(called(knob, 'absolute').length > 0, `card ${card}'s knob is placed absolutely`);
    assert.equal(lastCall(knob, 'size'), 10, `card ${card}'s knob is 10`);
    assert.equal(lastCall(knob, 'left'), on ? 12 : 2, `card ${card}'s knob, ${word}, sits ${on ? 'right' : 'left'}`);
    assert.equal(lastCall(knob, 'bg'), on ? 'accent_foreground' : 'muted', `card ${card}'s knob, ${word}, is ${on ? 'accent_foreground' : 'muted'}`);
    assert.deepEqual(called(knob, 'transition'), [['left', 120]], `card ${card}'s knob slides its left over 120`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}'s switch keeps its words`);
  }
});

// new behaviour: the switch's words sit together in one label beside its track.
test('a Board Show me first switch keeps its words together beside its track', async () => {
  const tree = (await boardScene('/repos/a', moveCache(SHOW_CARDS))).render();
  const toggle = switchOf(tree, 6);
  assert.equal(toggle.kids.length, 2, 'the switch holds its track and one label');
  const [track, label] = toggle.kids;
  assert.equal(label, 'Show me first', 'the label is its words in one string');
  assert.equal(lastCall(track, 'w'), 26, 'the switch track is 26 wide');
});

test("a Show me first press runs queue show-first with the card's key and the state pressed, keeps the keyboard on its title, then refreshes", async () => {
  for (const [card, state] of [[4, 'off'], [6, 'on'], [8, 'off'], [7, 'on']]) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const host = await boardScene('/repos/a', moveCache(SHOW_CARDS), async () => {
      if (lastCommand(host) === 'show-first') await gate;
      return OK;
    });
    assert.ok(!trackedFocused(titleOf(host.render(), card)), `card ${card}: before the press its title does not hold the keyboard`);
    const pressing = pressSwitch(host, switchOf(host.render(), card));
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}: the press moves the keyboard to its title`);
    release();
    await pressing;
    assert.deepEqual(ran(host), [queueCall('show-first', keyOf(card), state), queueCall('refresh', terminalList([]))],
      `card ${card}: the press writes ${state} with its own key, then a refresh`);
    assert.ok(trackedFocused(titleOf(host.render(), card)), `card ${card}: its title keeps the keyboard through the refresh`);
  }
});

test('while Show me first runs or its line shows every Board control is off and the switch draws the written state, until a later read lands', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const at = (ms) => new Date(ms).toISOString();
  const assertOff = (tree, off, why) => {
    for (const name of SHOW_MOVES) assert.equal(isDisabled(named(tree, name)), off, `${why}: ${name} is ${off ? 'off' : 'on'}`);
    for (const card of SWITCH_CARDS) assert.equal(isDisabled(switchOf(tree, card)), off, `${why}: card ${card}'s switch is ${off ? 'off' : 'on'}`);
  };
  const turnedOn = markedAs(6, true);

  // 1. Card 6 is turned on from noon to a minute past. The read after it began half a minute past, before the write's
  // end, and still gives off; a read begun at the write's end clears the line.
  const end = NOON_12TH + 60_000;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const reads = [{ ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH + 30_000) }, { ...moveCache(turnedOn), readStartedAt: at(end), readId: 'own' }];
  const host = await boardScene('/repos/a', { ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH - 60_000) }, async () => {
    if (lastCommand(host) === 'show-first') {
      await gate;
      return OK;
    }
    const read = /** @type {{ readId?: string }} */ (reads.shift());
    host.setCache(read);
    return { ...OK, stdout: `${read.readId ?? ''}\n` };
  });
  const pressing = pressSwitch(host, switchOf(host.render(), 6));
  const during = host.render();
  assert.equal(switchText(switchOf(during, 6)), 'Working', 'the pressed switch reads Working');
  assertOff(during, true, 'while Show me first runs');
  t.mock.timers.tick(60_000);
  release();
  await pressing;
  const stale = host.render();
  assert.ok(strings(boardCardOf(stale, 6)).includes(TURNED_ON), `the success line shows on card 6: ${strings(stale).join(' | ')}`);
  assert.equal(checkedOf(switchOf(stale, 6)), true, 'the switch draws the written state, on, though the read still gives off');
  assert.equal(labelOf(switchOf(stale, 6)), 'Show me first for card 6, on', 'the switch is named for the written state');
  assertOff(stale, true, 'through a read begun before the write ended');
  await host.task((cx) => host.panel.refresh(cx));
  const landed = host.render();
  assert.ok(!strings(landed).includes(TURNED_ON), "a read begun at the write's end clears the line");
  assert.equal(checkedOf(switchOf(landed, 6)), true, 'the landed read gives on');
  assertOff(landed, false, 'once a later read landed');
  assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(6), 'on')], 'one write ran');

  // 2. A refresh that fails clears the line too, and the switch draws the read loaded, begun before the write ended.
  const outcomes = [
    (scene) => { scene.setCache({ ...moveCache(SHOW_CARDS), readStartedAt: at(end - 1000) }); return OK; },
    () => ({ code: 1, stdout: '', stderr: 'the tracker could not be reached\n' }),
  ];
  const failing = await boardScene('/repos/a', { ...moveCache(SHOW_CARDS), readStartedAt: at(NOON_12TH) }, async () => (
    lastCommand(failing) === 'show-first' ? OK : /** @type {(scene: PanelHost) => ExecResult} */ (outcomes.shift())(failing)));
  await pressSwitch(failing, switchOf(failing.render(), 6));
  assert.ok(strings(failing.render()).includes(TURNED_ON), 'the success line shows after the write');
  assert.equal(checkedOf(switchOf(failing.render(), 6)), true, 'the switch draws the written state while the line shows');
  assertOff(failing.render(), true, 'while the line shows');
  await failing.task((cx) => failing.panel.refresh(cx));
  const cleared = failing.render();
  assert.ok(!strings(cleared).includes(TURNED_ON), 'a failed refresh clears the line');
  assert.equal(checkedOf(switchOf(cleared, 6)), false, 'once nothing confirms the write the switch draws the read it has, off');
  assertOff(cleared, false, 'once a refresh failed');

  // 3. A move of a marked card leaves its switch on its read state: Move up on card 6, marked, runs and succeeds, and
  // its switch says on throughout, never Working.
  let releaseMove;
  const moveGate = new Promise((resolve) => { releaseMove = resolve; });
  const marked = await boardScene('/repos/a', { ...moveCache(turnedOn), readStartedAt: at(end - 60_000) }, async () => {
    if (lastCommand(marked) === 'move') {
      await moveGate;
      return OK;
    }
    marked.setCache({ ...moveCache(turnedOn), readStartedAt: at(end - 1000) });
    return OK;
  });
  const moving = pressMove(marked, 'Move card 6 up to place 1');
  const running = marked.render();
  assert.equal(switchText(switchOf(running, 6)), 'Show me first', 'a move of card 6 leaves its switch showing its words, not Working');
  assert.ok(isDisabled(switchOf(running, 6)), "card 6's switch is off while its move runs");
  releaseMove();
  await moving;
  const moved = marked.render();
  assert.ok(strings(moved).includes('Moved up; the board confirms on its next read'), `the move's line shows: ${strings(moved).join(' | ')}`);
  assert.equal(checkedOf(switchOf(moved, 6)), true, "through the move's success line card 6's switch still draws on");
  assert.equal(labelOf(switchOf(moved, 6)), 'Show me first for card 6, on', "through the move's success line card 6's switch is still named on");
});

test('a refused Show me first names its reason on its card', async () => {
  for (const [card, state] of [[6, 'on'], [8, 'off']]) {
    const refusal = `card ${card} is in Backlog, not Ready or In progress`;
    const host = await boardScene('/repos/a', moveCache(SHOW_CARDS), () => (lastCommand(host) === 'show-first' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
    await pressSwitch(host, switchOf(host.render(), card));
    const tree = host.render();
    const line = `Show me first failed: ${refusal}`;
    assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(card), state)], `card ${card}: the press wrote ${state}`);
    assert.ok(strings(boardCardOf(tree, card)).includes(line), `card ${card} names the refusal: ${strings(tree).join(' | ')}`);
    assert.equal(colourOf(boardCardOf(tree, card), line), 'foreground', `card ${card}: the refusal is a problem line`);
    assert.equal(strings(tree).filter((text) => text === line).length, 1, `card ${card}: the refusal is drawn once, on its card`);
    assert.ok(!strings(tree).some((text) => text.startsWith('Show me first turned ')), `card ${card}: a refused write draws no success line`);
    assert.equal(checkedOf(switchOf(tree, card)), state === 'off', `card ${card}: the switch keeps the state its read gives`);
    assert.ok(!isDisabled(switchOf(tree, card)), `card ${card}: the switch is on again after the refusal`);
  }
});

test("the side sheet of a Board card in Ready or In progress offers Show me first and keeps the keyboard in the sheet, while the Board's switches are off", async () => {
  const host = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  for (const [card, on, column] of [[6, false, 'Ready'], [8, true, 'In progress'], [7, false, 'In review']]) {
    await host.click(titleOf(host.render(), card));
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    const toggle = sheetSwitchOf(tree);
    assert.equal(labelOf(toggle), `Show me first for card ${card}, ${on ? 'on' : 'off'}`, `card ${card}: the sheet's switch is named for its card and state`);
    assert.equal(checkedOf(toggle), on, `card ${card}: the sheet's switch draws the read state`);
    assert.equal(switchText(toggle), 'Show me first', `card ${card}: the sheet's switch shows its words`);
    assert.ok(!isDisabled(toggle), `card ${card}: the sheet's switch is on while its sheet is open`);
    const columnFact = pathTo(sheet, 'Column').at(-2);
    const blockers = pathTo(sheet, 'No open blockers').at(-1);
    assert.deepEqual(strings(columnFact), ['Column', column], `card ${card}: the sheet names its column`);
    assert.ok(drawOrder(sheet, columnFact) < drawOrder(sheet, blockers) && drawOrder(sheet, blockers) < drawOrder(sheet, toggle),
      `card ${card}: the sheet's switch sits below its facts`);
    assert.equal(strings(sheet).includes(SHOW_FIRST_QUEUED), column === 'In review', `card ${card}: the queued-merge line shows only for In review`);
    for (const other of SWITCH_CARDS) assert.ok(isDisabled(switchOf(tree, other)), `card ${card}: card ${other}'s Board switch is off while the sheet is open`);
    await host.press('escape');
  }
  for (const card of [1, 5]) {
    await host.click(titleOf(host.render(), card));
    assert.deepEqual(switchesIn(nodeWithId(host.render(), SHEET_ID)), [], `card ${card}'s sheet offers no switch`);
    await host.press('escape');
  }

  await host.click(titleOf(host.render(), 6));
  await pressSwitch(host, switchOf(host.render(), 4));
  assert.deepEqual(showFirstCalls(host), [], 'a Board switch pressed while the sheet is open writes nothing');
  await pressSwitch(host, sheetSwitchOf(host.render()));
  const pressed = host.render();
  assert.deepEqual(showFirstCalls(host), [queueCall('show-first', keyOf(6), 'on')], "the sheet's switch writes its card's state pressed");
  assert.deepEqual(ran(host).at(-1), queueCall('refresh', terminalList([])), 'then a refresh');
  assert.ok(trackedFocused(nodeWithId(pressed, SHEET_ID)), 'the keyboard stays in the sheet');
  assert.ok(!trackedFocused(titleOf(pressed, 6)), "the keyboard does not go to the Board card's title");
  assert.ok(strings(nodeWithId(pressed, SHEET_ID)).includes(TURNED_ON), `the sheet shows the success line: ${strings(pressed).join(' | ')}`);
  assert.equal(checkedOf(sheetSwitchOf(pressed)), true, "the sheet's switch draws the written state");
  assert.ok(isDisabled(sheetSwitchOf(pressed)), "the sheet's switch is off while its line shows");
  for (const other of SWITCH_CARDS) assert.ok(isDisabled(switchOf(pressed, other)), `card ${other}'s Board switch stays off`);

  const refusal = 'card 8 is in Backlog, not Ready or In progress';
  const refused = await boardScene('/repos/a', moveCache(SHOW_CARDS), () => (lastCommand(refused) === 'show-first' ? { code: 1, stdout: '', stderr: `${refusal}\n` } : OK));
  await refused.click(titleOf(refused.render(), 8));
  await pressSwitch(refused, sheetSwitchOf(refused.render()));
  assert.ok(strings(nodeWithId(refused.render(), SHEET_ID)).includes(`Show me first failed: ${refusal}`), 'the sheet names a refused write');

  const floor = await floorScene(moveCache(SHOW_CARDS));
  await floor.click(cardTileOf(floor.render(), 6));
  const floorSheet = nodeWithId(floor.render(), SHEET_ID);
  assert.ok(floorSheet, 'the Floor tile opens its sheet');
  assert.deepEqual(switchesIn(floorSheet), [], "the Floor's sheet offers no Show me first");
});

test('ANTI-REGRESSION: on the Board only Move to Ready on a Backlog card marks a card ready, and no control approves ahead, merges or pushes', async () => {
  const cards = [
    boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1), showFirst: false }),
    boardCard(2, 'Proposed: An idea', 'Backlog', 2, { waitsOn: 'suggested', version: versionOf(2), showFirst: false }),
    boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4), showFirst: true }),
    boardCard(6, 'Second work', 'Ready', 2, { blockers: [8, 3], version: versionOf(6), showFirst: false }),
    boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8), showFirst: true }),
    boardCard(5, 'Ship it', 'Awaiting push', 1, { waitsOn: 'merge', version: versionOf(5), showFirst: false }),
  ];
  const items = [
    queueItem('merge', 5), queueItem('suggested', 2, { scope: 'Build the idea.' }),
    inRepository('b', 'merge', 5), inRepository('b', 'question', 6), inRepository('c', 'failure', 3), inRepository('c', 'usage-limit', 2),
  ];
  const scene = () => boardScene('/repos/a', moveCache(cards, {}, items));
  const first = (await scene()).render();
  named(first, 'Move card 1 to Ready');

  // Every control the Board draws is pressed, each in a fresh scene, and what the press started is settled.
  const presses = [];
  for (const [index, name] of buttonsIn(first).map(accessibleName).entries()) {
    const host = await scene();
    const button = buttonsIn(host.render())[index];
    assert.equal(accessibleName(button), name, `${name} is drawn again in its place`);
    await host.task((cx) => { if (button.click !== null && !isDisabled(button)) button.click({}, cx); });
    presses.push({ name, host });
  }
  // Every switch the Board draws is pressed too, each in a fresh scene, as the kit presses it.
  for (const [index, name] of switchesIn(first).map(labelOf).entries()) {
    const host = await scene();
    const toggle = switchesIn(host.render())[index];
    assert.equal(labelOf(toggle), name, `${name} is drawn again in its place`);
    await pressSwitch(host, toggle);
    presses.push({ name, host });
  }
  // The positive control: the presses reached every move the Board offers.
  const moves = presses.flatMap(({ host }) => ran(host).filter(({ args }) => args[1] === 'move').map(({ args }) => args[3]));
  assert.deepEqual([...new Set(moves)].sort(), ['backlog', 'ready', 'up'], 'the presses reached each move');
  // The positive control: the presses reached Show me first on and off, each with its own card's key.
  const marks = presses.flatMap(({ host }) => showFirstCalls(host).map(({ args }) => `${args[2]} ${args[3]}`));
  assert.deepEqual(marks.sort(), [`${keyOf(4)} off`, `${keyOf(5)} on`, `${keyOf(6)} on`, `${keyOf(8)} off`], 'the presses reached Show me first on and off');
  // The one item action the Board admits (owner decision point 1): a suggestion's Accept or Reject, each at its drawn version.
  const acts = presses.flatMap(({ name, host }) => ran(host).filter(({ args }) => args[1] === 'act').map(({ args }) => ({ name, act: args.slice(2, 5) })));
  assert.deepEqual(acts, [
    { name: 'Accept card 2', act: [keyOf(2), 'keep', versionOf(2)] },
    { name: 'Reject card 2', act: [keyOf(2), 'drop', versionOf(2)] },
  ], 'the only item actions are the suggestion\'s Accept and Reject');

  const marksReady = (host) => ran(host).filter(({ args }) => args.some((arg) => /ready/i.test(arg)));
  const readying = presses.filter(({ host }) => marksReady(host).length > 0);
  assert.deepEqual(readying.map(({ name }) => name), ['Move card 1 to Ready'], 'only Move to Ready on the Backlog card sends ready');
  assert.deepEqual(marksReady(readying[0].host), [queueCall('move', keyOf(1), 'ready', versionOf(1))], 'it marks only its own card ready, at its drawn version');
  for (const { name, host } of presses) {
    for (const [program, args] of host.calls) {
      assert.equal(program, 'node', `${name}: every command is node`);
      assert.equal(args[0], `${HOME}/mods/fabraik-queue/queue.mjs`, `${name}: every command runs queue.mjs`);
      assert.ok([...QUEUE_COMMANDS, 'move', 'show-first'].includes(args[1]), `${name}: queue.mjs ${args[1]} is a panel command`);
      for (const arg of args) assert.doesNotMatch(arg, /merge|push|approve/i, `${name}: no argument names a merge, push or approval: ${arg}`);
    }
    for (const [run] of host.runs) assert.ok(!SPACE_COMMANDS.includes(run), `${name}: a press runs no Herdr ${run}`);
  }
  assert.ok(presses.some(({ host }) => host.overlays.length > 0), 'the presses reached the strip control that opens Decisions');
});

// The merge sheet's expectations are written by hand from card #759's acceptance criterion 2, the sheet rules in
// docs/DESIGN-SYSTEM.md and the plan's Shade safety and Visual direction: each merged digest line, Floor tile and Board
// entry is a button that opens a dialog named "<folder> merge <sha7>" and runs `queue.mjs report <repository>@<sha>`,
// never a refresh; while the sheet is open no control beneath takes a press or Tab and no key reaches the view; Esc, Close
// and a press outside give focus back to the opener, or to the view where it is gone; a failed run reads "Report not read:
// <cause>" with Try again and Mark as seen. The reading line's words are not fixed, so only its "Reading" start is.
const mergeOf = (sha, subject, time) => ({ sha, at: localTime(12, 9, Number(time.slice(3))), subject, time });
const MERGES = [
  mergeOf('1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d', 'Show the report (#12)', '09:05'),
  mergeOf('fedcba9876543210fedcba9876543210fedcba98', 'Mark it seen (#13)', '09:20'),
];
const mergeCache = (merges = MERGES, items = []) => ({
  ...panelCache([...items, ...merges.map(({ sha, at, subject }) => ({ category: 'digest', repository: '/repos/a', sha, at, subject }))]),
  boards: [floorBoard('a', { merged: merges.map(({ sha, at, subject }) => ({ sha, at, subject })) })],
});
const mergeKey = (merge) => `/repos/a@${merge.sha}`;
// Where the queue keeps the report of the merge whose key is `key`, `<repository>@<sha>`: the file is named by its sha and a digest of its repository.
const keptFileOf = (key) => `${HOME}/fabraik-queue/reports/${keptNameOf(key.slice(0, key.lastIndexOf('@')), key.slice(key.lastIndexOf('@') + 1))}`;
const mergeSheetName = (merge) => `a merge ${merge.sha.slice(0, 7)}`;
const reportRead = (merge) => ({ code: 0, stdout: `${JSON.stringify(reportDocument({ sha: merge.sha }))}\n`, stderr: '' });
const digestOpener = (tree, merge) => buttonsIn(tree).find((button) => flatText(button).includes(`a: ${merge.subject}, ${merge.time}`));
// Each view with its scene from a whole cache and the button that opens a merge in it, undefined where none is drawn.
// `chipRow` is the element whose first child is the New chip while the merge is unseen: the opener, or on the Board the
// merged entry's bottom line.
const floorTileOf = (tree, merge) => floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}${mergeKey(merge)}` && tile.kind === 'button');
const MERGE_VIEWS = [
  { name: 'the Decisions view', scene: decisionsScene, opener: digestOpener, chipRow: digestOpener },
  { name: 'the Floor', scene: floorScene, opener: floorTileOf, chipRow: floorTileOf },
  {
    name: 'the Board',
    scene: (cache, execResult) => boardScene('/repos/a', cache, execResult),
    opener: (tree, merge) => buttonsIn(boardColumnOf(tree, 'merged')).find((button) => strings(button).includes(merge.subject)),
    chipRow: (tree, merge) => nodeWithId(tree, `${BOARD_ID}merged-line-${merge.sha}`),
  },
];
// A key as the kit delivers it while focus is in the sheet: to each key handler drawn, innermost first, as it bubbles
// from the sheet out to the view's root, until a handler stops it.
const keyIn = (host, keyName) => host.task((cx) => {
  const modifiers = { shift: false, control: false, alt: false, platform: false, function: false };
  const stopped = host.stopped;
  for (const [node] of [...walk(host.render())].reverse()) {
    if (host.stopped > stopped) break;
    node.keyDown?.({ key: keyName, keystroke: keyName, key_char: keyName, modifiers }, cx);
  }
});
const REPORT_READING = "Reading this merge's report";
const sheetButtons = (host, name) => buttonsIn(nodeWithId(host.render(), SHEET_ID)).filter((button) => nameOf(button) === name);

test('the shared sheet slides out inert and ignores stale motion callbacks', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [first, second] = MERGES;
  const url = 'https://example.com/preview';
  const firstReport = `The first report links to its [preview](${url}).`;
  const secondReport = 'The second report has its own evidence.';
  let reportFails = false;
  const host = await loadPanel((_program, args) => {
    if (reportFails) return { code: 1, stdout: '', stderr: 'The report reader is unavailable.\n' };
    const merge = args[2] === mergeKey(first) ? first : second;
    const report = reportDocument({ sha: merge.sha, changed: merge === first ? firstReport : secondReport });
    return { code: 0, stdout: JSON.stringify(report), stderr: '' };
  }, { ...DECISIONS, overlay: 'overlay-7' });
  host.setCache(mergeCache());
  await host.panel.load();

  /** @type {{ ms: number, release: () => void }[]} */
  const waits = [];
  host.cx.sleep = (ms) => new Promise((resolve) => waits.push({ ms, release: () => resolve(undefined) }));
  const waitFor = (ms, why) => {
    assert.deepEqual(waits.map((wait) => wait.ms), [ms], `${why}: one scheduled motion callback`);
    return waits.splice(0)[0].release;
  };
  const open = (merge) => host.click(digestOpener(host.render(), merge));
  const closeButton = () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const backdrop = () => {
    const tree = host.render();
    const shade = [...walk(tree)].find(([node]) => lastCall(node, 'bg') === 'chromea6')?.[0];
    const outside = (shade && handlerOf(shade, 'on_mouse_down')) ?? handlerOf(nodeWithId(tree, SHEET_ID), 'on_mouse_down_out');
    assert.ok(outside, 'the backdrop takes a press outside the sheet');
    return host.task((cx) => outside({ button: 'left', click_count: 1, position: { x: 0, y: 0 } }, cx));
  };
  const escape = () => keyIn(host, 'escape');
  const transition = ['left', { duration: 150, easing: 'ease-out' }];
  const offEdge = (tree, panel, why) => {
    const sheet = nodeWithId(tree, SHEET_ID);
    assert.ok(sheet && panel, `${why}: the sheet and panel remain mounted`);
    const width = lastCall(sheet, 'w');
    assert.ok(width > 0 && lastCall(panel, 'left') >= width, `${why}: panel targets beyond the right edge of its clip`);
    assert.deepEqual(called(panel, 'transition').at(-1), transition, `${why}: native 150 ms ease-out on the left offset`);
  };
  const cleaned = (why) => {
    const tree = host.render();
    assert.equal(nodeWithId(tree, SHEET_PANEL_ID), undefined, `${why}: the current cleanup unmounts the panel`);
    assert.ok(!hasShade(tree), `${why}: the current cleanup removes the shade`);
    assert.deepEqual(waits, [], `${why}: cleanup schedules no second callback`);
  };

  for (const [route, close] of /** @type {[string, () => Promise<unknown>][]} */ ([
    ['Close', closeButton], ['backdrop', backdrop], ['Escape', escape],
  ])) {
    reportFails = route === 'backdrop';
    const opening = open(first);
    waitFor(32, route)();
    await opening;
    const opened = host.render();
    const sheet = nodeWithId(opened, SHEET_ID);
    assert.ok(trackedFocused(sheet), `${route}: the open sheet holds focus`);
    assert.equal(lastCall(nodeWithId(opened, SHEET_PANEL_ID), 'left'), 0, `${route}: the entry callback moves its panel into view`);
    const action = reportFails ? 'Try again' : 'Open pull request #12';
    const openAction = named(sheet, action);
    assert.ok(openAction.click && !isDisabled(openAction), `${route}: ${action} takes a press on the open sheet`);
    if (!reportFails) assert.ok(nodesOf(sheet, 'markdown').some((node) => node.linkClick), `${route}: the open report has a live link`);

    const commands = [...host.calls];
    const closing = close();
    const exiting = host.render();
    const panel = nodeWithId(exiting, SHEET_PANEL_ID);
    assert.ok(panel, `${route}: the open panel unmounted immediately instead of staying mounted for its exit`);
    offEdge(exiting, panel, route);
    assert.ok(hasShade(exiting), `${route}: the shade remains during exit`);
    assert.ok(trackedFocused(digestOpener(exiting, first)), `${route}: focus returns to the opener immediately`);

    const exitingSheet = nodeWithId(exiting, SHEET_ID);
    const control = buttonsIn(exitingSheet).find((button) => nameOf(button) === action);
    if (control?.click) await host.click(control);
    for (const node of nodesOf(exitingSheet, 'markdown')) node.linkClick?.(url, host.cx);
    assert.deepEqual(host.calls, commands, `${route}: dispatching a closing sheet control starts no queue command`);
    assert.deepEqual(host.runs, [], `${route}: dispatching a closing sheet control starts no Herdr command`);
    assert.deepEqual(host.opened, [], `${route}: dispatching a closing sheet link opens no URL`);
    assert.deepEqual(called(exitingSheet, 'key_context'), [], `${route}: the sheet key context is removed immediately`);
    assert.deepEqual(called(exitingSheet, 'on_action'), [], `${route}: the sheet has no keyboard actions during exit`);
    for (const [node] of walk(exitingSheet)) {
      const tabStop = lastCall(node, 'tab_stop');
      assert.equal(tabStop === true || (node.kind === 'button' && tabStop !== false && !isDisabled(node)), false,
        `${route}: no sheet control is in the Tab path during exit`);
      assert.ok(!node.click || isDisabled(node), `${route}: no sheet control takes a press during exit`);
    }
    const repeatedEscape = route === 'Escape' ? escape() : undefined;
    assert.deepEqual(host.closedOverlays, [], `${route}: closing the sheet leaves the overlay open, including repeated Escape`);
    waitFor(182, route)();
    await Promise.all([closing, repeatedEscape]);
    cleaned(route);
  }

  const interrupted = open(first);
  const staleEntry = waitFor(32, 'interrupted opening');
  const exitBeforeEntry = closeButton();
  waitFor(182, 'exit before entry')();
  await exitBeforeEntry;
  cleaned('exit before entry');

  const fresh = open(second);
  const currentEntry = waitFor(32, 'fresh opening');
  const assertFreshOffEdge = (why) => {
    const tree = host.render();
    offEdge(tree, nodeWithId(tree, SHEET_PANEL_ID), why);
  };
  assertFreshOffEdge('fresh opening starts off-edge');
  staleEntry();
  await interrupted;
  assertFreshOffEdge('stale entry must leave the newly mounted panel off-edge');
  currentEntry();
  await fresh;
  assert.equal(lastCall(nodeWithId(host.render(), SHEET_PANEL_ID), 'left'), 0, 'the current entry callback moves its own panel into view');

  const supersededExit = closeButton();
  const staleExit = waitFor(182, 'superseded exit');
  const reopened = open(first);
  const assertReopened = (why) => {
    const tree = host.render();
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    assert.ok(panel, `${why}: the reopened panel stays mounted`);
    assert.equal(lastCall(panel, 'left'), 0, `${why}: the reopened panel targets zero`);
    assert.ok(trackedFocused(nodeWithId(tree, SHEET_ID)), `${why}: the reopened sheet holds focus`);
    assert.ok(!trackedFocused(digestOpener(tree, second)), `${why}: the previous opener does not take focus`);
    return strings(panel);
  };
  assertReopened('reopening reverses the exit immediately');
  assert.deepEqual(waits, [], 'reopening a mounted panel needs no first-paint wait');
  await reopened;
  assertLines(assertReopened('reopened report before stale cleanup'), [firstReport], [secondReport], 'reopened report before stale cleanup');
  staleExit();
  await supersededExit;
  assertLines(assertReopened('stale exit cleanup'), [firstReport], [secondReport], 'stale exit cleanup preserves the reopened report');

  const currentExit = closeButton();
  waitFor(182, 'current exit after reopening')();
  await currentExit;
  cleaned('current exit after reopening');
});

test('a previous Side Sheet exit cannot end a newer exit', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const host = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
  /** @type {{ ms: number, release: () => void }[]} */
  const waits = [];
  host.cx.sleep = (ms) => new Promise((resolve) => waits.push({ ms, release: () => resolve(undefined) }));
  const takeWait = (ms) => {
    const wait = waits.shift();
    assert.ok(wait, 'a motion callback is scheduled');
    assert.equal(wait.ms, ms);
    return wait.release;
  };
  const first = host.click(cardTileOf(host.render(), 2));
  takeWait(32)();
  await first;
  const firstClose = host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const releaseFirst = takeWait(182);
  await host.click(cardTileOf(host.render(), 5));
  const openSheet = nodeWithId(host.render(), SHEET_ID);
  const draft = nodesOf(openSheet, 'input')[0];
  host.type(draft, 'Not yet');
  const openActions = [sendName(5), 'Put aside'].map((name) => named(nodeWithId(host.render(), SHEET_ID), name));
  for (const action of openActions) assert.ok(action.click && !isDisabled(action), `${controlName(action)} is active while open`);
  const secondClose = host.click(nodeWithId(host.render(), SHEET_CLOSE_ID));
  const releaseSecond = takeWait(182);
  assert.deepEqual(waits, []);

  releaseFirst();
  await firstClose;
  const exiting = host.render();
  const sheet = nodeWithId(exiting, SHEET_ID);
  const panel = nodeWithId(exiting, SHEET_PANEL_ID);
  assert.ok(sheet && panel, 'the newer exit remains mounted after the previous cleanup');
  assert.ok(lastCall(sheet, 'w') > 0 && lastCall(panel, 'left') >= lastCall(sheet, 'w'), 'the newer exit remains off-edge');
  assert.ok(hasShade(exiting), 'the shade remains during the newer exit');
  assert.ok(trackedFocused(cardTileOf(exiting, 5)), 'focus remains on the newer opener');
  for (const name of [sendName(5), 'Put aside']) {
    const action = named(sheet, name);
    assert.equal(action.click, null, `${name} has no handler during exit`);
    assert.equal(lastCall(action, 'tab_stop'), false, `${name} is no tab stop during exit`);
  }
  const exitingDraft = nodesOf(sheet, 'input')[0];
  assert.ok(isDisabled(exitingDraft), 'the answer input is disabled during exit');
  assert.equal(lastCall(exitingDraft, 'tab_stop'), false, 'the answer input is no tab stop during exit');
  const callsBeforeStaleEvents = [...ran(host)];
  await host.task((cx) => {
    for (const action of openActions) action.click({}, cx);
    host.emit(draft, 'submit');
  });
  assert.deepEqual(ran(host), callsBeforeStaleEvents, 'stale actions and draft submit run no queue command during exit');

  releaseSecond();
  await secondClose;
  const cleaned = host.render();
  assert.equal(nodeWithId(cleaned, SHEET_ID), undefined, 'the newer cleanup removes the sheet');
  assert.ok(!hasShade(cleaned), 'the newer cleanup removes the shade');
});

// Settings view (card #104, plan S3). The stub exec prints what `queue.mjs settings-read`, `settings-cap` and `settings-save`
// print, written by hand from the plan: the read is `{ readAt, cap: {value}|{problem}, projects: [...] }` and a cap save
// prints its line on success or fails with its text on stderr. The copy is the plan's Visual direction and the Settings
// section of DESIGN-SYSTEM-VIEWS.md.
const SETTINGS_VIEW = { view: 'settings' };
const SETTINGS_OLDER = 'its Fabraik release has no settings reader; update it to read its settings here';
const SETTINGS_SCHEMA = { efforts: ['low', 'medium', 'high', 'xhigh', 'max'], waitLevels: [], claudeFallbackModels: [], seats: { claude: { models: ['opus'], settings: ['model', 'effort', 'maxTurns'] } } };
const settingsProject = (folder, fields) => ({ repository: `/repos/${folder}`, folder, clone: null, runtimes: ['claude', 'codex'], schema: SETTINGS_SCHEMA, seats: [], ...fields });
const settingsReadOf = (fields) => ({ readAt: '2026-12-14T14:02:00.000Z', cap: { value: 'off' }, projects: [settingsProject('flowgauge')], ...fields });

// A Settings view that has started, its exec printing `read` for settings-read, `cap` for settings-cap (a function of the
// value, so a test changes the reply between presses) and `save` for settings-save, opened with `props`.
async function settingsScene(read, /** @type {(value: string) => ExecResult} */ cap = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' }),
  /** @type {() => ExecResult | Promise<ExecResult>} */ save = () => OK, props = SETTINGS_VIEW) {
  const host = await loadPanel((program, args) => {
    if (args[1] === 'settings-read') return { code: 0, stdout: JSON.stringify(read), stderr: '' };
    if (args[1] === 'settings-cap') return cap(args[2]);
    if (args[1] === 'settings-save') return save();
    return OK;
  }, props, { lifecycle: true });
  host.setCache(panelCache([]));
  await host.started();
  return host;
}
const commandsOf = (host, name) => ran(host).filter(({ args }) => args[1] === name);
// Every drawn line of text, its spans joined.
const linesOf = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((kid) => typeof kid === 'string')).map(flatText);
const problemLines = (tree) => linesOf(tree).filter((line) => line.startsWith('Problem:'));

// new behaviour
test("the Inbox's Settings control and the Settings tab open the settings view in the one overlay", async () => {
  const inbox = await loadPanel(OK);
  await inbox.click(named(inbox.render(), 'Settings'));
  assert.deepEqual(inbox.overlays, [viewSpec('settings', undefined)], "the Inbox's Settings control opens the Settings view in the one keyed overlay");
  assert.deepEqual(inbox.runs.filter(([run]) => SPACE_COMMANDS.includes(run)), [], 'the control makes no space or tab');

  const host = await settingsScene(settingsReadOf());
  const tabs = tabsOf(host.render());
  assert.equal(tabs[3].click, null, 'the current tab, Settings, takes no press');
  assert.ok(labelOf(tabs[3])?.endsWith('current view'), `the Settings tab is marked current: ${labelOf(tabs[3])}`);
  assert.equal(commandsOf(host, 'settings-read').length, 1, 'opening the view reads the settings once');
  assert.deepEqual(commandsOf(host, 'settings-read')[0], queueCall('settings-read'), 'the read is settings-read with the home');
  assert.ok(strings(host.render()).includes('Everything is saved'), 'with no draft staged the header middle reads Everything is saved');

  // Refresh reads again, with no 30 second reuse of the read just made.
  await host.click(named(host.render(), 'Refresh'));
  assert.equal(commandsOf(host, 'settings-read').length, 2, 'a Refresh press reads the settings again');

  await host.click(tabsOf(host.render())[1]);
  assert.deepEqual(host.overlays, [viewSpec('floor', undefined)], 'the Floor tab opens the Floor in the same overlay');
});

// new behaviour
test('the machine scope saves the cap at once with its receipt, refuses a bad cap inline and offers Retry after a failed save', async () => {
  /** @type {() => ExecResult} */
  let reply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  const host = await settingsScene(settingsReadOf({ cap: { value: 3 } }), () => reply());
  const [box] = nodesOf(host.render(), 'input');
  assert.ok(box, 'the machine scope draws the cap box');
  assert.equal(box.state.value(), '3', 'the cap box holds the cap that was read');
  assert.ok(!buttonsIn(host.render()).some((button) => /^Save\b/.test(nameOf(button))), 'the cap has no Save button');

  // A value that is neither `off` nor a whole number from 1 writes nothing and shows an inline problem.
  for (const bad of ['0', 'on', '01', '1.5', '']) {
    host.type(box, bad);
    await host.task(() => host.emit(box, 'submit'));
    assert.deepEqual(commandsOf(host, 'settings-cap'), [], `Enter on "${bad}" runs no settings-cap`);
    assert.equal(problemLines(host.render()).length, 1, `Enter on "${bad}" shows one inline Problem: note`);
  }

  // Enter saves at once and the receipt reads as the plan says.
  host.type(box, '5');
  await host.task(() => host.emit(box, 'submit'));
  assert.deepEqual(commandsOf(host, 'settings-cap'), [queueCall('settings-cap', '5')], 'Enter alone saves the cap through settings-cap');
  assert.ok(strings(host.render()).includes('Saved on this machine. Applies at once.'), 'the receipt is drawn');
  assert.deepEqual(problemLines(host.render()), [], 'a saved cap leaves no problem note');

  // A failed save names the writer's text and offers Retry, which runs the same save again.
  reply = () => ({ code: 1, stdout: '', stderr: 'This repository has Herdr turned off.\n' });
  host.type(box, 'off');
  await host.task(() => host.emit(box, 'submit'));
  assert.ok(strings(host.render()).includes('Save failed: This repository has Herdr turned off.'), `the failure is drawn: ${strings(host.render()).join(' | ')}`);
  assert.ok(!strings(host.render()).includes('Saved on this machine. Applies at once.'), 'a failed save leaves no receipt');
  reply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  await host.click(named(host.render(), 'Retry'));
  assert.deepEqual(commandsOf(host, 'settings-cap').slice(1), [queueCall('settings-cap', 'off'), queueCall('settings-cap', 'off')], 'Retry saves the same cap again');
  assert.ok(strings(host.render()).includes('Saved on this machine. Applies at once.'), 'the retried save draws the receipt');
});

// new behaviour
test("Enrolled projects show each clone path and Open settings switches to that project's scope", async () => {
  const host = await settingsScene(settingsReadOf({ projects: [
    settingsProject('flowgauge', { clone: '/clones/flowgauge' }),
    settingsProject('RentCottage', { runtimes: ['codex'] }),
  ] }));
  const tree = host.render();
  assert.ok(linesOf(tree).some((line) => line.includes('/clones/flowgauge')), 'the enrolled clone path is drawn');
  assert.ok(linesOf(tree).includes('Runs Codex only.'), 'a project with one runtime says so');
  const opens = buttonsIn(tree).filter((button) => nameOf(button) === 'Open settings');
  assert.equal(opens.length, 2, 'each project has an Open settings control');
  assert.ok(buttonsIn(tree).find((button) => nameOf(button) === 'This machine')?.click === null, 'the machine scope is current at first');

  await host.click(opens[0]);
  const after = host.render();
  assert.equal(buttonsIn(after).find((button) => nameOf(button) === 'flowgauge')?.click, null, "the project's pill is now the current scope");
  assert.notEqual(buttonsIn(after).find((button) => nameOf(button) === 'This machine')?.click, null, 'the machine pill takes a press again');
  assert.ok(linesOf(after).includes('Saves to main in one commit.'), "the project's scope opens on Seats");
  assert.deepEqual(nodesOf(after, 'input'), [], "the machine scope's cap box is not drawn in a project's scope");
});

// new behaviour
test('the Settings view names each unread project, an older release and an unreadable cap as problem lines', async () => {
  const host = await settingsScene(settingsReadOf({
    cap: { problem: 'the first registered repository is not read as a project of its own' },
    projects: [
      settingsProject('flowgauge'),
      { repository: '/repos/oldie', folder: 'oldie', problem: SETTINGS_OLDER },
      { repository: '/repos/broken', folder: 'broken', problem: 'settings: the reader failed' },
    ],
  }));
  const tree = host.render();
  const lines = problemLines(tree);
  assert.equal(lines.length, 3, `one problem line each for the cap and the two unread projects: ${lines.join(' | ')}`);
  assert.ok(lines.some((line) => line.includes('the first registered repository is not read as a project of its own')), 'the unreadable cap is a problem line');
  assert.ok(lines.some((line) => line.includes('oldie') && line.includes(SETTINGS_OLDER)), 'an older release is a problem line naming the project');
  assert.ok(lines.some((line) => line.includes('broken') && line.includes('settings: the reader failed')), 'an unread project is a problem line naming the project');
  assert.deepEqual(nodesOf(tree, 'input'), [], 'no cap box is drawn for a cap that was not read');
});

// Seats editor (card #104, plan S4). Each seat's shipped values are the discovery's shipped-defaults table and its
// `turnCap` the card's caps (oracle 90, security-reviewer 150), null for a seat with none, as the reader prints them; only
// oracle's saved override, 60 turns, differs from its release default. The copy is the plan's and the Settings section of
// DESIGN-SYSTEM-VIEWS.md. A save is `queue.mjs settings-save <repository> <change>...`, which prints `{"saved":"<commit>"}`
// or fails with its text.
const SEAT_SCHEMA = {
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  waitLevels: ['always', 'on-screen', 'when-needed'],
  claudeFallbackModels: [],
  seats: {
    claude: { models: ['opus', 'sonnet', 'haiku', 'fable'], settings: ['model', 'effort', 'maxTurns'], turnCaps: { oracle: 90, 'security-reviewer': 150 } },
    codex: { models: ['gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'], settings: ['model', 'model_reasoning_effort'] },
  },
};
const claudeSeat = (seat, model, effort, maxTurns, turnCap, override = {}, changed = []) => (
  { runtime: 'claude', seat, shipped: { model, effort, maxTurns }, override, changed, turnCap });
const codexSeat = (seat, model, effort) => ({ runtime: 'codex', seat, shipped: { model, model_reasoning_effort: effort }, override: {}, changed: [] });
const CLAUDE_SEATS = [
  claudeSeat('architect', 'opus', 'high', 150, null),
  claudeSeat('builder', 'sonnet', 'high', 150, null),
  claudeSeat('explorer', 'haiku', 'medium', 80, null),
  claudeSeat('oracle', 'fable', 'high', 90, 90, { maxTurns: 60 }, ['maxTurns']),
  claudeSeat('security-reviewer', 'opus', 'xhigh', 150, 150),
];
const CODEX_SEATS = [
  codexSeat('architect', 'gpt-6.2-sol', 'high'),
  codexSeat('builder', 'gpt-6.1-terra', 'high'),
  codexSeat('oracle', 'gpt-6.3-astra', 'high'),
  codexSeat('security-reviewer', 'gpt-6.2-sol', 'xhigh'),
];
const SEAT_NAMES = CLAUDE_SEATS.map(({ seat }) => seat);
const EFFORT_LABELS = ['Low', 'Medium', 'High', 'Extra high', 'Max'];
const seatProject = (folder, fields) => settingsProject(folder, { schema: SEAT_SCHEMA, seats: [...CLAUDE_SEATS, ...CODEX_SEATS], ...fields });
const seatRead = (projects = [seatProject('flowgauge')]) => settingsReadOf({ projects });

// A control the owner presses: a button, or a toggle, which takes its press through `on_change`.
const controlsIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kind === 'button' || node.kind === 'toggle');
const spoken = (node) => textOf(node).replace(/\s+/g, ' ').trim();
function control(tree, name) {
  const found = controlsIn(tree).filter((node) => spoken(node) === name);
  assert.equal(found.length, 1, `exactly one ${name} control is drawn, found ${found.length}`);
  return found[0];
}
const isCurrent = (node) => (node.kind === 'toggle' ? called(node, 'pressed').at(-1)?.[0] === true : node.click === null);
// Presses a control and settles every task the press started.
const press = (host, node) => host.task((cx) => {
  if (isDisabled(node)) return;
  if (node.kind === 'toggle') called(node, 'on_change').at(-1)[0](!isCurrent(node), cx);
  else node.click({}, cx);
});
// Whether some drawn node reads `text` as one line, its spans joined.
const draws = (tree, text) => [...walk(tree)].some(([node]) => flatText(node) === text);
const contains = (node, target) => [...walk(node)].some(([found]) => found === target);
// The footer's Save, whose count the plan's copy carries: "Save <n> changes to main".
function saveControl(tree) {
  const found = controlsIn(tree).filter((node) => /^Save \d+ changes? to main$/.test(spoken(node)));
  assert.equal(found.length, 1, `exactly one Save control is drawn, found ${found.length}`);
  return found[0];
}
const turnsBox = (tree) => {
  const boxes = nodesOf(tree, 'input');
  assert.equal(boxes.length, 1, `the open editor draws one Turns box, found ${boxes.length}`);
  return boxes[0];
};
const effortsIn = (tree) => controlsIn(tree).map(spoken).filter((name) => EFFORT_LABELS.includes(name));
const collapsesIn = (tree) => controlsIn(tree).filter((node) => spoken(node) === 'Collapse');

// Each drawn seat's row, keyed by seat: the nearest ancestor of its Edit or Collapse control that names a seat.
function seatRows(tree) {
  const parents = new Map([...walk(tree)].map(([node, parent]) => [node, parent]));
  const rows = new Map();
  for (const button of controlsIn(tree).filter((node) => ['Edit', 'Collapse'].includes(spoken(node)))) {
    let row = parents.get(button);
    while (row && !strings(row).some((text) => SEAT_NAMES.includes(text))) row = parents.get(row);
    assert.ok(row, 'an Edit or Collapse control sits in a row naming its seat');
    rows.set(strings(row).find((text) => SEAT_NAMES.includes(text)), { row, button });
  }
  return rows;
}
const chipsOf = (host, seat) => strings(seatRows(host.render()).get(seat).row).filter((text) => text === 'Changed' || text === 'Not saved yet');

async function openProject(host, folder) {
  const found = controlsIn(host.render()).filter((node) => labelOf(node) === `Open settings for ${folder}`);
  assert.equal(found.length, 1, `one Open settings control for ${folder}`);
  await press(host, found[0]);
}
// A runtime's segment, which reads "<n> not saved" while it holds a draft.
function runtimeControl(tree, name) {
  const found = controlsIn(tree).filter((node) => spoken(node) === name || new RegExp(`^${name} \\d+ not saved$`).test(spoken(node)));
  assert.equal(found.length, 1, `exactly one ${name} runtime control is drawn, found ${found.length}`);
  return found[0];
}
async function showRuntime(host, name) {
  const found = runtimeControl(host.render(), name);
  if (!isCurrent(found)) await press(host, found);
}
async function openSeat(host, seat) {
  const found = seatRows(host.render()).get(seat);
  assert.ok(found, `the ${seat} seat's row is drawn`);
  if (spoken(found.button) === 'Edit') await press(host, found.button);
}

// new behaviour
test('seat edits across both runtimes batch into one settings-save and show working, saved and failed with Retry', async () => {
  const COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const SAVED = () => ({ code: 0, stdout: `${JSON.stringify({ saved: COMMIT })}\n`, stderr: '' });
  const FAILED = 'settings: main moved on while saving; nothing was saved';
  const NAMING = '2 seat changes not saved: oracle on Claude Code and builder on Codex.';
  const CHANGES = ['seat.claude.oracle.effort=medium', 'seat.codex.builder.model_reasoning_effort=low'];
  /** @type {Promise<void> | null} */
  let gate = null;
  let reply = SAVED;
  const host = await settingsScene(seatRead(), undefined, async () => {
    if (gate !== null) await gate;
    return reply();
  });
  const stage = async (scene) => {
    await openProject(scene, 'flowgauge');
    await showRuntime(scene, 'Claude Code');
    await openSeat(scene, 'oracle');
    await press(scene, control(scene.render(), 'Medium'));
    await showRuntime(scene, 'Codex');
    await openSeat(scene, 'builder');
    await press(scene, control(scene.render(), 'Low'));
  };
  const saveCalls = (scene) => commandsOf(scene, 'settings-save');
  const changesOf = ({ program, args }) => {
    assert.deepEqual([program, ...args.slice(0, 3), ...args.slice(-2)],
      ['node', `${HOME}/mods/fabraik-queue/queue.mjs`, 'settings-save', '/repos/flowgauge', '--home', HOME], 'the save names the project and the home');
    return args.slice(3, -2).sort();
  };

  await stage(host);
  let tree = host.render();
  assert.equal(spoken(runtimeControl(tree, 'Claude Code')), 'Claude Code 1 not saved', 'the Claude Code segment counts its draft');
  assert.equal(spoken(runtimeControl(tree, 'Codex')), 'Codex 1 not saved', 'the Codex segment counts its draft');
  assert.ok(draws(tree, '2 not saved in flowgauge'), 'the header middle counts the staged seats and names their project');
  assert.ok(!draws(tree, 'Everything is saved'), 'with drafts staged the header does not read Everything is saved');
  assert.ok(draws(tree, NAMING), 'the footer names the staged seats');
  assert.ok(draws(tree, 'Applies to next jobs; running jobs stay pinned.'), 'the footer carries the pinning note');
  assert.ok(!isDisabled(control(tree, 'Save 2 changes to main')), 'Save is on');
  assert.ok(!isDisabled(control(tree, 'Discard')), 'Discard is on');
  assert.deepEqual(saveCalls(host), [], 'nothing is saved before Save');

  // While the save runs the footer says so and both controls are off.
  /** @type {() => void} */
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  const reads = commandsOf(host, 'settings-read').length;
  const saving = press(host, control(tree, 'Save 2 changes to main'));
  await new Promise((resolve) => { setImmediate(resolve); });
  tree = host.render();
  assert.ok(draws(tree, 'Saving to main'), 'the footer reads Saving to main while the save runs');
  assert.ok(isDisabled(saveControl(tree)) && isDisabled(control(tree, 'Discard')), 'Save and Discard are off while the save runs');
  gate = null;
  open();
  await saving;
  assert.equal(saveCalls(host).length, 1, 'one settings-save for the project, not one per runtime');
  assert.deepEqual(changesOf(saveCalls(host)[0]), CHANGES, 'the one save carries the seat of each runtime');
  tree = host.render();
  assert.ok(draws(tree, 'Saved to main as a1b2c3d'), 'the receipt names the first 7 of the commit');
  assert.ok(draws(tree, 'Everything is saved') && !draws(tree, '2 not saved in flowgauge'), 'after the save the header middle reads Everything is saved');
  assert.equal(commandsOf(host, 'settings-read').length, reads + 1, 'a read follows the save');

  // A failed save names the writer's text, keeps the drafts, and Retry runs the same save again.
  reply = () => ({ code: 1, stdout: '', stderr: `${FAILED}\n` });
  const failing = await settingsScene(seatRead(), undefined, () => reply());
  await stage(failing);
  await press(failing, saveControl(failing.render()));
  tree = failing.render();
  assert.ok(draws(tree, `Save failed: ${FAILED}`), `the failure is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(draws(tree, NAMING), 'a failed save keeps the drafts');
  assert.ok(!draws(tree, 'Saved to main as a1b2c3d'), 'a failed save draws no receipt');
  reply = SAVED;
  await press(failing, control(tree, 'Retry'));
  assert.equal(saveCalls(failing).length, 2, 'Retry runs one more save');
  assert.deepEqual(saveCalls(failing).map(changesOf), [CHANGES, CHANGES], 'Retry saves the same changes again');
  assert.ok(draws(failing.render(), 'Saved to main as a1b2c3d'), 'the retried save draws the receipt');
});

// new behaviour
test('a Codex seat has no Turns input and says Codex seats carry no turn limit', async () => {
  const host = await settingsScene(seatRead([
    seatProject('flowgauge'),
    seatProject('RentCottage', { runtimes: ['codex'], seats: CODEX_SEATS }),
  ]));
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  for (const { seat } of CLAUDE_SEATS) {
    await openSeat(host, seat);
    const tree = host.render();
    assert.equal(collapsesIn(tree).length, 1, `${seat}: one seat is open at a time`);
    assert.equal(nodesOf(tree, 'input').length, 1, `${seat} on Claude Code has a Turns box`);
    assert.deepEqual(effortsIn(tree), EFFORT_LABELS, `${seat}: all five efforts on its model`);
    assert.ok(!draws(tree, 'Codex seats carry no turn limit.'), `${seat} on Claude Code has a turn limit`);
  }

  await showRuntime(host, 'Codex');
  for (const { seat } of CODEX_SEATS) {
    await openSeat(host, seat);
    const tree = host.render();
    assert.equal(collapsesIn(tree).length, 1, `${seat}: one seat is open at a time`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${seat} on Codex has no Turns box`);
    assert.ok(draws(tree, 'Codex seats carry no turn limit.'), `${seat} on Codex says it carries no turn limit`);
    assert.deepEqual(effortsIn(tree), EFFORT_LABELS, `${seat}: all five efforts on its model`);
    assert.ok([...walk(tree)].some(([node]) => flatText(node).startsWith('Release default: ')), `${seat}: the editor reads its release default`);
    assert.deepEqual(strings(tree).filter((text) => /\bturns\b/i.test(text)), [], `${seat}: no Codex line or label counts turns`);
  }

  await press(host, control(host.render(), 'RentCottage'));
  const tree = host.render();
  assert.ok(draws(tree, 'RentCottage runs Codex only.'), 'a project with one runtime says so in place of the runtime control');
  assert.deepEqual(controlsIn(tree).filter((node) => spoken(node).startsWith('Claude Code')), [], 'a Codex-only project draws no Claude Code control');
});

// new behaviour
test('oracle above 90 and security-reviewer above 150 refuse inline and turn Save off until fixed', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  // Types `value` into the open seat's Turns box and says whether it is refused: a Problem: note stands and Save is off.
  const refused = (value) => {
    host.type(turnsBox(host.render()), value);
    const tree = host.render();
    const problems = problemLines(tree).length;
    assert.equal(problems > 0, isDisabled(saveControl(tree)), `"${value}": Save is off exactly while a Problem: note stands`);
    return problems === 1;
  };

  await openSeat(host, 'oracle');
  assert.equal(turnsBox(host.render()).state.value(), '60', "the box holds oracle's saved turns");
  assert.ok(flatText(host.render()).includes('From 1 to 90.'), "oracle's range is its cap");
  assert.equal(refused('91'), true, 'oracle refuses 91');
  assert.equal(refused('90'), false, 'oracle takes 90');
  assert.equal(refused('0'), true, 'oracle refuses 0');
  assert.equal(refused('1'), false, 'oracle takes 1');

  await openSeat(host, 'security-reviewer');
  assert.ok(flatText(host.render()).includes('From 1 to 150.'), "security-reviewer's range is its cap");
  assert.equal(refused('151'), true, 'security-reviewer refuses 151');
  assert.equal(refused('91'), false, 'security-reviewer takes 91, so its cap is its own');
  assert.equal(refused('0'), true, 'security-reviewer refuses 0');
  assert.equal(refused('150'), false, 'security-reviewer takes 150');

  await openSeat(host, 'architect');
  assert.equal(refused('91'), false, 'a seat with no cap of its own takes 91');

  // A refusal left in a collapsed seat keeps Save off until it is fixed.
  await openSeat(host, 'oracle');
  assert.equal(refused('91'), true, 'oracle refuses 91 again');
  await openSeat(host, 'architect');
  assert.ok(isDisabled(saveControl(host.render())), "Save stays off while oracle's refusal stands");
  await openSeat(host, 'oracle');
  assert.equal(refused('90'), false, 'oracle takes 90');
  assert.ok(!isDisabled(saveControl(host.render())), 'Save is on once every refusal is fixed');
});

// new behaviour
test('a collapsed seat whose turns are refused keeps Save off and the footer names it', async () => {
  const SENTENCE = 'Save is off until the turns on oracle on Claude Code are fixed.';
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  // The footer is the sibling after the scroll area, as the footer test finds it.
  const footerStrings = (tree) => {
    const [[scroll, parent]] = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
    return parent.kids.slice(parent.kids.indexOf(scroll) + 1).filter((kid) => typeof kid !== 'string').flatMap((kid) => strings(kid));
  };

  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '91');
  await press(host, collapsesIn(host.render())[0]);
  let tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'oracle is collapsed');
  assert.ok(isDisabled(saveControl(tree)), 'Save is off while the collapsed seat is refused');
  assert.equal(footerStrings(tree).filter((text) => text === SENTENCE).length, 1, `the footer names the seat: ${footerStrings(tree).join(' | ')}`);
  assert.deepEqual(problemLines(tree), [], 'no Problem: line is drawn while the editor is collapsed');

  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '90');
  tree = host.render();
  assert.ok(!footerStrings(tree).includes(SENTENCE), 'the footer no longer holds the sentence once the turns are fixed');
  assert.ok(!isDisabled(saveControl(tree)), 'Save is on once the turns are fixed');
});

// new behaviour
test('Changed marks a seat that differs from its shipped default and Changed only reads Changed only (n) with no spaces', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  assert.deepEqual([...seatRows(host.render()).keys()], SEAT_NAMES, 'every Claude seat is drawn, as the read lists them');
  for (const seat of SEAT_NAMES) {
    assert.deepEqual(chipsOf(host, seat), seat === 'oracle' ? ['Changed'] : [], `${seat}: Changed only where the read says it differs`);
  }

  // The filter's label is one run of text: no space and no gap between "(", the count and ")".
  const filterOf = (tree) => {
    const found = controlsIn(tree).filter((node) => spoken(node).startsWith('Changed only'));
    assert.equal(found.length, 1, `one Changed only control, found ${found.length}`);
    return found[0];
  };
  const filter = filterOf(host.render());
  assert.equal(flatText(filter), 'Changed only (1)', 'the filter reads Changed only (1) with no spaces');
  const label = [...walk(filter)].map(([node]) => node).filter((node) => flatText(node) === 'Changed only (1)').at(-1);
  assert.deepEqual(called(label, 'gap').filter(([size]) => size !== 0), [], 'no gap separates the label from its count');
  await press(host, filter);
  assert.deepEqual([...seatRows(host.render()).keys()], ['oracle'], 'Changed only lists only the changed seat');
  await press(host, filterOf(host.render()));
  assert.deepEqual([...seatRows(host.render()).keys()], SEAT_NAMES, 'pressed again, every seat is listed');

  // Not saved yet marks a draft that differs from what was read, and leaves once the draft matches it again.
  await openSeat(host, 'architect');
  await press(host, control(host.render(), 'Medium'));
  assert.deepEqual(chipsOf(host, 'architect'), ['Not saved yet'], 'a staged seat is Not saved yet, not Changed');
  await press(host, control(host.render(), 'High'));
  assert.deepEqual(chipsOf(host, 'architect'), [], 'a draft back at its saved value is not staged');

  // The open seat reads its release default, and Reset to default stages it.
  await openSeat(host, 'oracle');
  let tree = host.render();
  const release = [...walk(tree)].map(([node]) => flatText(node)).filter((text) => text.startsWith('Release default: '));
  assert.ok(release.some((text) => /fable/i.test(text) && text.includes('90 turns')), `oracle's release default is Fable at 90 turns: ${release.join(' | ')}`);
  assert.ok(!isDisabled(control(tree, 'Reset to default')), 'Reset is on while the seat differs from its default');
  await press(host, control(tree, 'Reset to default'));
  tree = host.render();
  assert.equal(turnsBox(tree).state.value(), '90', 'Reset puts the default turns in the box');
  assert.ok(isDisabled(control(tree, 'Reset to default')), 'Reset is off once the draft equals the default');
  assert.deepEqual(chipsOf(host, 'oracle').sort(), ['Changed', 'Not saved yet'], 'the reset seat is still Changed as read and now Not saved yet');

  await press(host, collapsesIn(host.render())[0]);
  tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'Collapse closes the open seat');
  assert.deepEqual(nodesOf(tree, 'input'), [], 'with no seat open no Turns box is drawn');
});

// new behaviour
test('the save footer is drawn outside the settings scroll area', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '91');
  const tree = host.render();
  const scrolls = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
  assert.equal(scrolls.length, 1, `the Settings view has one scroll area, found ${scrolls.length}`);
  const [[scroll, parent]] = scrolls;
  const problem = [...walk(tree)].map(([node]) => node).find((node) => flatText(node).startsWith('Problem:'));
  assert.ok(contains(scroll, collapsesIn(tree)[0]) && problem && contains(scroll, problem), 'the open editor and its inline problem scroll');
  const save = saveControl(tree);
  const discard = control(tree, 'Discard');
  assert.ok(!contains(scroll, save) && !contains(scroll, discard), 'Save and Discard are not inside the scroll area');
  const below = parent.kids.slice(parent.kids.indexOf(scroll) + 1);
  assert.ok(below.some((kid) => typeof kid !== 'string' && contains(kid, save) && contains(kid, discard)),
    'the footer holding Save and Discard is a sibling below the scroll area');
});

// Keys and focus (card #104, plan S5). The expectations are written by hand from the card's "Esc collapses open seat then
// closes overlay returning focus to opener" and "Tab focus trap", the preview observations, and, for Tab, the Floor sheet
// test's step table: the Decisions tab is the view's first control and an empty end stop closes the view.
const SETTINGS_OVERLAY = { view: 'settings', overlay: 'overlay-3' };
const SETTINGS_TRAP_ID = 'fabraik-queue-settings-view';
const SETTINGS_END_ID = 'fabraik-queue-settings-end';
const SETTINGS_CLOSED_KEY = 'fabraik-queue.settings-closed';

// new behaviour
test('Esc collapses the open seat, then closes the settings overlay', async () => {
  const host = await settingsScene(seatRead(), undefined, undefined, SETTINGS_OVERLAY);
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  assert.equal(collapsesIn(host.render()).length, 1, 'oracle is open');

  await host.press('escape');
  const tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'the first Esc collapses the open seat');
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');
  const { button } = seatRows(tree).get('oracle');
  assert.equal(spoken(button), 'Edit', "the oracle row's control reads Edit again");
  assert.ok(trackedFocused(button), "the oracle row's Edit holds the keyboard");

  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-3'], 'the next Esc closes the overlay');
});

// new behaviour
test('Tab and Shift-Tab wrap inside the settings view', async (t) => {
  const host = await settingsScene(settingsReadOf(), undefined, undefined, SETTINGS_OVERLAY);

  // The Floor sheet test's scripted window, repeated here so that test stays as it is: each move records its direction
  // and where focus was, then focus goes where `lands` says.
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev') };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });

  const opened = host.render();
  const handleOf = (node, why) => {
    assert.ok(node, `${why} is drawn`);
    const handle = called(node, 'track_focus').at(-1)?.[0];
    assert.ok(handle && typeof handle.focus === 'function', `${why} tracks a focus handle`);
    return handle;
  };
  const container = handleOf(nodeWithId(opened, SETTINGS_TRAP_ID), 'the settings view');
  const first = handleOf(tabsOf(opened)[0], 'the Decisions tab');
  const end = handleOf(nodeWithId(opened, SETTINGS_END_ID), 'the end stop');
  const control = host.cx.focus_handle();
  const handleNames = new Map([[container, 'view'], [first, 'Decisions'], [end, 'end stop'], [control, 'control']]);
  assert.equal(handleNames.size, 4, 'the view, the Decisions tab, the end stop and a body control are four handles');
  const focusedName = () => {
    const focused = host.handles.filter((handle) => handle.is_focused());
    assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
    return focused.length === 0 ? 'none' : handleNames.get(focused[0]) ?? 'another handle';
  };

  // The end stop is the last child of the view, drawn after whatever its body and footer draw.
  const last = nodeWithId(opened, SETTINGS_TRAP_ID).kids.at(-1);
  assert.equal(last?.elementId, SETTINGS_END_ID, 'the last child of the view is the end stop');
  assert.deepEqual(called(last, 'tab_stop').at(-1), [true], 'the end stop is a tab stop');
  assert.deepEqual(last.kids, [], 'the end stop draws nothing');

  // A press of Tab or Shift+Tab reaches the view as the action its binding names.
  const press = (start, landsOn, keystroke) => {
    start.focus();
    moves.length = 0;
    lands = landsOn;
    const action = keystroke === 'shift-tab' ? 'fabraik-queue-settings-prev' : 'fabraik-queue-settings-next';
    const found = called(nodeWithId(host.render(), SETTINGS_TRAP_ID), 'on_action').find(([name]) => name === action);
    assert.ok(found, `the settings view handles ${action}`);
    found[1]({ action }, host.cx);
    return { moves: [...moves], focused: focusedName() };
  };

  assert.equal(focusedName(), 'view', 'opening puts focus on the settings view');
  const before = host.stopped;
  for (const [number, start, landsOn, keystroke, asked, after] of [
    [1, container, first, 'tab', [['next', 'view']], 'Decisions'],
    [2, first, control, 'tab', [['next', 'Decisions']], 'control'],
    [3, control, end, 'tab', [['next', 'control']], 'Decisions'],
    [4, first, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [5, control, first, 'shift-tab', [['prev', 'control']], 'Decisions'],
    [6, container, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [7, end, control, 'tab', [], 'Decisions'],
  ]) {
    assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `step ${number}: ${keystroke} from ${handleNames.get(start)}`);
  }
  assert.equal(host.stopped, before + 7, 'each press stops there, so Herdr takes no step of its own');
  assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueSettings'), [
    { keystroke: 'tab', action: 'fabraik-queue-settings-next', context: 'FabraikQueueSettings' },
    { keystroke: 'shift-tab', action: 'fabraik-queue-settings-prev', context: 'FabraikQueueSettings' },
  ], 'the settings view binds Tab and Shift+Tab to its own actions');
  assert.deepEqual(called(nodeWithId(host.render(), SETTINGS_TRAP_ID), 'key_context').at(-1), ['FabraikQueueSettings'], 'the settings view is the context those bindings name');
});

// new behaviour
test("closing the Settings overlay by Esc or Close gives the keyboard back to the Inbox's Settings control, and a close before the Inbox started moves nothing", async () => {
  const inbox = await loadPanel(OK, {}, { lifecycle: true });
  inbox.sharedState = { [SETTINGS_CLOSED_KEY]: 4 };
  inbox.setCache(panelCache([]));
  await inbox.started();
  assert.ok(!trackedFocused(named(inbox.render(), 'Settings')), 'a close from before the Inbox started moves nothing');

  const closers = /** @type {[string, (host: PanelHost) => unknown][]} */ ([
    ['Esc', (host) => host.press('escape')],
    ['Close', (host) => host.click(nodeWithId(host.render(), 'fabraik-queue-view-close'))],
  ]);
  for (const [name, close] of closers) {
    const host = await settingsScene(settingsReadOf(), undefined, undefined, SETTINGS_OVERLAY);
    await close(host);
    assert.deepEqual(host.closedOverlays, ['overlay-3'], `${name} closes the overlay`);
    assert.deepEqual(host.sets.filter(([key]) => key === SETTINGS_CLOSED_KEY), [[SETTINGS_CLOSED_KEY, 1]], `${name} records one more Settings close`);
  }

  // Another copy's close reaches the Inbox as the shared value, and Herdr renders every mod again.
  inbox.sharedState[SETTINGS_CLOSED_KEY] = 5;
  assert.ok(trackedFocused(named(inbox.render(), 'Settings')), "the Inbox's Settings control takes the keyboard");
});

// Views over the window. The expectations are written by hand from card #858's criteria 1 and 5 (the workflow makes no
// space; a view opens over the window and closes with Esc, leaving sessions as they were) and Herdr's overlay contract in
// herdr.d.ts: a window overlay is dragged by any press its mod does not stop, takes no keyboard unless the mod focuses
// itself, and closes through closeOverlay(props().overlay).
test("the panel's Decisions and Floor controls and the Floor's Open board open one overlay over the window and make no space or tab", async () => {
  const panel = await loadPanel(OK);
  const controls = buttonsIn(panel.render()).filter((button) => VIEW_BUTTONS.includes(button.elementId));
  assert.deepEqual(controls.map(nameOf), ['Decisions', 'Floor', 'Settings'], 'the panel draws a Decisions, a Floor and a Settings control');
  // The plan's Visual direction makes both ghost controls: a 1 px outline in foreground plus the clear alpha "00" at rest.
  for (const control of controls) {
    assert.deepEqual([called(control, 'h').at(-1), called(control, 'border_1').length, called(control, 'border_color').at(-1)], [[24], 1, ['foreground00']],
      `${nameOf(control)} is a ghost control 24 high`);
  }
  await panel.click(named(panel.render(), 'Decisions'));
  await panel.click(named(panel.render(), 'Floor'));
  await panel.click(named(panel.render(), 'Settings'));
  assert.deepEqual(panel.overlays, [viewSpec('decisions', undefined), viewSpec('floor', undefined), viewSpec('settings', undefined)],
    'each opens its view in the one keyed window overlay, so Floor takes the place of Decisions and Settings the place of Floor');

  const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a'), floorBoard('b')] });
  await floor.click(named(floor.render(), 'Open the b board'));
  assert.deepEqual(floor.overlays, [viewSpec('board', '/repos/b')], "Open board opens that project's Board in the same overlay");

  for (const host of [panel, floor]) {
    assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'no press makes, shows or closes a space or tab');
    assert.deepEqual(host.closedOverlays, [], 'no press closes an overlay');
  }
});

test('a view in an overlay takes the keyboard, keeps presses from dragging the window, and Esc ends a drag, then closes the sheet, then the overlay', async () => {
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a', overlay: 'overlay-7' }, { lifecycle: true });
  host.setCache(moveCache());
  await host.started();
  assert.ok(host.panel.focusHandle.is_focused(), 'the overlay copy holds the keyboard from its start');
  assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'its start makes, shows or closes no space or tab');
  const tree = host.render();
  assert.deepEqual(called(tree, 'track_focus'), [[host.panel.focusHandle]], 'its root tracks the handle it focused');
  const before = host.stopped;
  handlerOf(tree, 'on_mouse_down')({ button: 'left', click_count: 1, position: IN_READY }, host.cx);
  assert.equal(host.stopped, before + 1, 'a press that reaches its root stops there, so it drags no window');

  // Esc during a drag ends the drag only.
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.notEqual(host.panel.drag, null, 'the drag is under way');
  await host.press('escape');
  assert.equal(host.panel.drag, null, 'Esc ends the drag');
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');

  // Esc with the sheet open closes the sheet only, whether it reaches the sheet first or the root.
  for (const [why, esc] of /** @type {[string, () => unknown][]} */ ([['in the sheet', () => keyIn(host, 'escape')], ['at the root', () => host.press('escape')]])) {
    await host.click(titleOf(host.render(), 1));
    assert.ok(nodeWithId(host.render(), SHEET_ID), `${why}: the sheet is open`);
    assert.equal(nodeWithId(host.render(), 'fabraik-queue-view-close').click, null, `${why}: Close lies inert beneath the sheet`);
    await esc();
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${why}: Esc closes the sheet`);
    assert.deepEqual(host.closedOverlays, [], `${why}: and leaves the overlay open`);
  }

  // A second Esc, with no drag or sheet, closes the overlay, as its header's Close does.
  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-7'], 'the next Esc closes the overlay');
  const close = nodeWithId(host.render(), 'fabraik-queue-view-close');
  assert.equal(controlName(close), 'Close overlay', 'the header draws Close');
  await host.click(close);
  assert.deepEqual(host.closedOverlays, ['overlay-7', 'overlay-7'], 'Close closes the overlay');
  assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'closing makes, shows or closes no space or tab');

  // A copy in its place in the layout keeps its keyboard as the owner left it, lets presses through and draws no Close.
  const placed = await boardScene('/repos/a', moveCache());
  assert.equal(placed.panel.focusHandle.is_focused(), false, 'a copy outside an overlay takes no keyboard');
  handlerOf(placed.render(), 'on_mouse_down')({ button: 'left', click_count: 1, position: IN_READY }, placed.cx);
  assert.equal(placed.stopped, 0, 'and stops no press');
  assert.equal(nodeWithId(placed.render(), 'fabraik-queue-view-close'), undefined, 'and draws no Close');
  await placed.press('escape');
  assert.deepEqual(placed.closedOverlays, [], 'and Esc closes no overlay');
});

test("a merged line, tile or entry is a button that opens its merge's sheet in every view", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  for (const { name, scene, opener } of MERGE_VIEWS) {
    for (const merge of MERGES) {
      const host = await scene(mergeCache(), () => reportRead(merge));
      const button = opener(host.render(), merge);
      assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
      assert.ok(button.click !== null && !isDisabled(button), `${name}: ${merge.subject} takes a press`);
      await host.click(button);
      const tree = host.render();
      const sheet = nodeWithId(tree, SHEET_ID);
      assert.ok(sheet, `${name}: a press on ${merge.subject} draws the sheet`);
      assert.equal(called(sheet, 'role').at(-1)?.[0], 'dialog', `${name}: the sheet is a dialog`);
      assert.equal(labelOf(sheet), mergeSheetName(merge), `${name}: the sheet is named by its folder and merge`);
      assert.ok(hasShade(tree), `${name}: a chrome shade is drawn behind the sheet`);
      assert.ok(trackedFocused(sheet), `${name}: focus moves into the sheet`);
      assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${name}: opening runs the queue's report of that merge and no refresh`);
      assert.deepEqual(host.runs, [], `${name}: opening runs no Herdr command`);
    }
  }
});

test('the merge sheet keeps the keyboard, leaves the view beneath inert and gives focus back to its opener', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const reply = () => reportRead(merge);

  // 1. In the Decisions view, drawn in an overlay so its Close is drawn, every button beneath the sheet takes no press or
  // Tab, and those buttons include a rail row, the three view tabs, Refresh, Close and the selected merge's controls; c
  // clears nothing while the sheet is open, and clears the digest once it is closed.
  const items = [queueItem('merge', 5), queueItem('suggested', 8, { scope: 'Build the thing.' }),
    queueItem('failure', 10), queueItem('failure', 13)];
  for (const { name, opener } of MERGE_VIEWS.slice(0, 1)) {
    const host = await loadPanel(reply, { ...DECISIONS, overlay: 'overlay-7' });
    host.setCache(mergeCache(MERGES, items));
    await host.panel.load();
    await selectCard(host, keyOf(13));
    await host.click(buttonOf(host.render(), keyOf(13), 'Dismiss'));
    await selectCard(host, keyOf(5));
    const mergeControls = itemButtons(host.render(), keyOf(5)).map((found) => found.elementId);
    assert.equal(mergeControls.length, 2, `${name}: the selected merge draws Put aside and its send`);
    const button = opener(host.render(), merge);
    assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
    await host.click(button);
    const tree = host.render();
    const inSheet = new Set(buttonsIn(nodeWithId(tree, SHEET_ID)));
    const beneath = buttonsIn(tree).filter((found) => !inSheet.has(found));
    const ids = beneath.map((found) => found.elementId);
    assert.ok(ids.some((id) => id?.startsWith('fabraik-queue-row:')), `${name}: a rail row is beneath the sheet: ${ids.join(' | ')}`);
    for (const id of [...['decisions', 'floor', 'board'].map((view) => `fabraik-queue-view-tab-${view}`), 'fabraik-queue-view-refresh', 'fabraik-queue-view-close', ...mergeControls]) {
      assert.ok(ids.includes(id), `${name}: ${id} is beneath the sheet: ${ids.join(' | ')}`);
    }
    for (const drawn of MERGES) assert.ok(beneath.includes(opener(tree, drawn)), `${name}: the line of ${drawn.subject} is beneath the sheet`);
    for (const found of beneath) {
      assert.equal(found.click, null, `${name}: ${controlName(found)} takes no press while the sheet is open`);
      assert.equal(called(found, 'tab_stop').at(-1)?.[0], false, `${name}: ${controlName(found)} is no tab stop while the sheet is open`);
    }
    const answer = nodesOf(tree, 'input').find((box) => labelOf(box) === 'Answer to card 5');
    assert.ok(answer, `${name}: the answer box for card 5 is drawn beneath the sheet`);
    assert.equal(called(answer, 'tab_stop').at(-1)?.[0], false, `${name}: the answer box is no tab stop while the sheet is open`);
    assert.ok(isDisabled(answer), `${name}: the answer box is disabled while the sheet is open`);
    await keyIn(host, 'c');
    assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${name}: c runs nothing while the sheet is open`);
    await keyIn(host, 'escape');
    await keyIn(host, 'c');
    assert.deepEqual(ran(host).at(-1), queueCall('clear-digest'), `${name}: c clears the digest once the sheet is closed`);
  }

  // 2. In every view Tab and Shift+Tab stay in the sheet, the merge openers beneath take no press or Tab, and Esc, Close and
  // a press outside give focus back to the opener, or to the view once the opener is gone.
  /** @type {PanelHost | null} */
  let shown = null;
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveFrom = (direction) => () => {
    assert.ok(shown && lands, 'the test says which view is open and where focus lands');
    moves.push([direction, shown.handles.find((handle) => handle.is_focused())]);
    lands.focus();
  };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveFrom('next'), focus_prev: moveFrom('prev') };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });
  for (const { name, scene, opener } of MERGE_VIEWS) {
    const host = await scene(mergeCache(), reply);
    shown = host;
    const closers = /** @type {[string, () => unknown][]} */ ([
      ['Esc', () => keyIn(host, 'escape')],
      ['Close', () => host.click(nodeWithId(host.render(), SHEET_CLOSE_ID))],
      ['a press outside', () => pressOutsideSheet(host)],
    ]);
    for (const [closer, close] of closers) {
      const button = opener(host.render(), merge);
      assert.ok(button, `${name}: ${merge.subject} is drawn as a button`);
      await host.click(button);
      const tree = host.render();
      assert.deepEqual(called(nodeWithId(tree, SHEET_ID), 'key_context').at(-1), ['FabraikQueueSheet'], `${name}: the sheet is the context of its Tab bindings`);
      for (const beneath of MERGES.map((drawn) => opener(tree, drawn))) {
        assert.equal(beneath.click, null, `${name}: a merge opener takes no press while the sheet is open`);
        assert.equal(called(beneath, 'tab_stop').at(-1)?.[0], false, `${name}: a merge opener is no tab stop while the sheet is open`);
      }
      const handleOf = (id) => called(nodeWithId(tree, id), 'track_focus').at(-1)?.[0];
      const [closeHandle, end, body] = [handleOf(SHEET_CLOSE_ID), handleOf(SHEET_END_ID), host.cx.focus_handle()];
      const step = (from, to, action) => {
        from.focus();
        lands = to;
        moves.length = 0;
        const found = called(nodeWithId(host.render(), SHEET_ID), 'on_action').find(([actionName]) => actionName === action);
        assert.ok(found, `${name}: the sheet handles ${action}`);
        found[1]({ action }, host.cx);
      };
      step(body, end, 'fabraik-queue-sheet-next');
      assert.ok(closeHandle.is_focused(), `${name}: Tab past the sheet's last control wraps to Close`);
      step(closeHandle, body, 'fabraik-queue-sheet-prev');
      assert.deepEqual(moves, [['prev', end]], `${name}: Shift+Tab from Close steps back from the sheet's end`);
      assert.ok(body.is_focused(), `${name}: Shift+Tab from Close lands inside the sheet`);
      await close();
      const closed = host.render();
      assert.equal(nodeWithId(closed, SHEET_ID), undefined, `${name}: ${closer} closes the sheet`);
      assert.ok(!hasShade(closed), `${name}: ${closer} removes the shade`);
      assert.ok(trackedFocused(opener(closed, merge)), `${name}: ${closer} gives focus back to the merge's opener`);
    }
    await host.click(opener(host.render(), merge));
    host.setCache(mergeCache([other]));
    await host.panel.load();
    await keyIn(host, 'escape');
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${name}: Esc closes the sheet whose opener is gone`);
    assert.ok(host.handles[0].is_focused(), `${name}: with its opener gone, the view holds the keyboard`);
  }
});

test('the merge sheet says it is reading, names a failed read and reads again on Try again', async () => {
  const [merge, other] = MERGES;
  const replies = [];
  const pending = () => new Promise((resolve) => replies.push(resolve));
  const failedRun = (cause) => ({ code: 1, stdout: '', stderr: `${cause}\n` });
  const host = await decisionsScene(mergeCache(), pending);
  const reading = () => sheetLines(host).filter((line) => line === REPORT_READING);
  const failures = () => sheetLines(host).filter((line) => line.startsWith('Report not read'));

  const button = digestOpener(host.render(), merge);
  assert.ok(button, `${merge.subject} is drawn as a button`);
  const opening = host.click(button);
  await new Promise(setImmediate);
  assert.equal(reading().length, 1, `while the queue runs, the sheet says it is reading: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual([failures(), sheetButtons(host, 'Try again')], [[], []], 'no failure and no Try again while it reads');
  const cause = `${mergeKey(merge)}: the reader could not reach its tracker`;
  replies[0](failedRun(cause));
  await opening;
  assert.deepEqual(failures(), [`Report not read: ${cause}`], `a failed run names its cause: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual(reading(), [], 'the reading line is gone once the run ends');
  assert.equal(sheetButtons(host, 'Try again').length, 1, 'a failed read offers Try again');
  assert.equal(sheetButtons(host, 'Mark as seen').length, 1, 'a failed read offers Mark as seen');

  const again = host.click(sheetButtons(host, 'Try again')[0]);
  await new Promise(setImmediate);
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge)), queueCall('report', mergeKey(merge))], 'Try again runs the report again, and nothing else ran');
  assert.equal(reading().length, 1, `Try again says it is reading again: ${sheetLines(host).join(' | ')}`);
  assert.deepEqual(failures(), [], 'the failed read is not shown while it reads again');
  replies[1](reportRead(merge));
  await again;
  assert.deepEqual([reading(), failures(), sheetButtons(host, 'Try again')], [[], [], []], 'a report read ends the reading and the failure');

  // A reply to an earlier opening is not this sheet's, whether it lands before or after the later opening's own.
  for (const staleFirst of [true, false]) {
    replies.length = 0;
    const scene = await decisionsScene(mergeCache(), pending);
    const first = scene.click(digestOpener(scene.render(), merge));
    await new Promise(setImmediate);
    await keyIn(scene, 'escape');
    const second = scene.click(digestOpener(scene.render(), other));
    await new Promise(setImmediate);
    assert.equal(labelOf(nodeWithId(scene.render(), SHEET_ID)), mergeSheetName(other), 'the later opening shows its own merge');
    const stale = 'the earlier opening failed';
    const fresh = 'the later opening failed';
    if (staleFirst) {
      replies[0](failedRun(stale));
      await first;
      assert.ok(!sheetLines(scene).includes(`Report not read: ${stale}`), `an earlier reply landing first is not drawn: ${sheetLines(scene).join(' | ')}`);
      assert.ok(sheetLines(scene).includes(REPORT_READING), 'the later opening still says it is reading');
      replies[1](failedRun(fresh));
      await second;
    } else {
      replies[1](failedRun(fresh));
      await second;
      replies[0](failedRun(stale));
      await first;
    }
    const drawn = sheetLines(scene).filter((line) => line.startsWith('Report not read'));
    assert.deepEqual(drawn, [`Report not read: ${fresh}`], `${staleFirst ? 'stale first' : 'stale last'}: only the later opening's reply is drawn`);
  }
});

// A report the queue kept, <home>/fabraik-queue/reports/<sha>-<digest of its repository>.json = { format: 1, key: "<repository>@<sha>", report }, opens at
// once in every view: no reading line, no run of the queue, and the merge marked seen, as card #849's first criterion says
// ("shows the report with no reading state and no new request to GitHub"). A kept file that is not that merge's valid report
// is ignored and the report is read by a run. The expectations are written by hand from the criterion.
test('a merge whose report the queue kept opens at once in every view and a kept file that is not its report is read again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const kept = { format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, card: { number: 9, title: 'Kept report' } }) };
  const keptPath = keptFileOf(mergeKey(merge));
  const READ_AGAIN = {
    'text that is not json': 'not json',
    'a key for another repository': { ...kept, key: `/repos/b@${merge.sha}` },
    'another format': { ...kept, format: 2 },
    "another merge's report": { ...kept, report: { ...kept.report, sha: other.sha } },
    'an outcome the panel does not know': { ...kept, report: { ...kept.report, outcome: 'maybe' } },
  };
  for (const view of MERGE_VIEWS) {
    const keptHost = await view.scene(mergeCache(), () => reportRead(merge));
    keptHost.files[keptPath] = JSON.stringify(kept);
    const opening = keptHost.click(openerOf(view, keptHost, merge));
    assert.ok(nodeWithId(keptHost.render(), SHEET_ID), `${view.name}: the press draws the sheet`);
    assert.deepEqual(sheetLines(keptHost).filter((line) => line === REPORT_READING), [], `${view.name}: a kept report shows no reading line at the press: ${sheetLines(keptHost).join(' | ')}`);
    await opening;
    const shown = sheetLines(keptHost);
    assert.ok(shown.includes('Kept report') && shown.includes('Merged, nothing needed you'), `${view.name}: the kept report is drawn: ${shown.join(' | ')}`);
    assert.deepEqual(ran(keptHost), [], `${view.name}: a kept report runs no queue command`);
    assert.deepEqual(seenWrites(keptHost).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: a kept report marks its merge seen`);

    for (const [what, file] of Object.entries(READ_AGAIN)) {
      const host = await view.scene(mergeCache(), () => reportRead(merge));
      host.files[keptPath] = typeof file === 'string' ? file : JSON.stringify(file);
      await host.click(openerOf(view, host, merge));
      const lines = sheetLines(host);
      assert.deepEqual(ran(host), [queueCall('report', mergeKey(merge))], `${view.name}: ${what} in the kept file runs the report once`);
      assert.ok(lines.includes('Merged work shows its report') && !lines.includes('Kept report'), `${view.name}: ${what} in the kept file is not drawn: ${lines.join(' | ')}`);
    }
  }
});

// Two listed repositories holding the one merge commit keep two files, so opening a merge shows the report of its own
// repository, which is read from its file with no run, whatever the other repository's file holds.
test('an open shows a kept report of the same merge commit for its own repository with no new run', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge] = MERGES;
  const keptFor = (key, title) => JSON.stringify({ format: 1, key, report: reportDocument({ sha: merge.sha, card: { number: 9, title } }) });
  for (const view of MERGE_VIEWS) {
    const host = await view.scene(mergeCache(), () => reportRead(merge));
    host.files[keptFileOf(`/repos/b@${merge.sha}`)] = keptFor(`/repos/b@${merge.sha}`, 'Report of repository b');
    host.files[keptFileOf(mergeKey(merge))] = keptFor(mergeKey(merge), 'Report of repository a');
    await host.click(openerOf(view, host, merge));
    const shown = sheetLines(host);
    assert.ok(shown.includes('Report of repository a') && !shown.includes('Report of repository b'), `${view.name}: the open shows its own repository's report: ${shown.join(' | ')}`);
    assert.deepEqual(ran(host), [], `${view.name}: its own repository's kept report runs no queue command`);
  }
});

// The Board's background read is written by hand from card #849's criteria 1 and 4 and the plan's Decisions item 4: after
// a queue read the Board alone runs `queue.mjs report` for each merge its board lists, in the list's order (newest first),
// one at a time and skipping one already noted; an open of the merge being read joins that run; the first failed run starts
// no further run in the pass and only a read with a new refreshedAt starts another, which begins just after the merge whose
// run failed; the pass marks no merge seen. The fake queue keeps the report it prints, as `queue.mjs report` keeps a whole one.
test('the Board reads the reports of its merges in the background one at a time and an open joins the read in flight', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [older, newest] = MERGES;
  const cache = mergeCache([newest, older]);
  const board = MERGE_VIEWS[2];
  const replies = [];
  const host = await boardScene('/repos/a', cache, (_program, args) => new Promise((resolve) => replies.push({ sha: args[2].split('@')[1], resolve })));
  // Answers the oldest run still waiting with its merge's report, keeping it first.
  const answer = () => {
    const { sha, resolve } = replies.shift();
    host.files[keptFileOf(mergeKey({ sha }))] = JSON.stringify({ format: 1, key: mergeKey({ sha }), report: reportDocument({ sha }) });
    resolve(reportRead({ sha }));
  };
  const reportShown = (scene) => sheetLines(scene).includes('Merged work shows its report');
  const turn = () => new Promise(setImmediate);

  const rereading = readCache(host);
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest))], 'a queue read starts one report run, for the newest merge');
  const opening = host.click(openerOf(board, host, newest));
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest))], 'opening the merge being read joins its run');
  assert.equal(sheetLines(host).filter((line) => line === REPORT_READING).length, 1, `the sheet says it is reading: ${sheetLines(host).join(' | ')}`);
  answer();
  await opening;
  assert.ok(reportShown(host), `the joined run's report is drawn: ${sheetLines(host).join(' | ')}`);
  await turn();
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(newest)), queueCall('report', mergeKey(older))], 'the next merge is read once the first read ends');
  answer();
  await rereading;
  assert.deepEqual(seenWrites(host), [{ [mergeKey(newest)]: SEEN_NOW }], 'only the opening marked its merge seen, the background reads none');
  await keyIn(host, 'escape');
  await host.click(openerOf(board, host, older));
  assert.ok(reportShown(host), `the merge the background read opens with its report: ${sheetLines(host).join(' | ')}`);
  await readCache(host);
  assert.equal(ran(host).length, 2, 'opening a merge already read and rereading the same read run nothing');

  const failing = await boardScene('/repos/a', cache, () => UNREACHABLE);
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest))], 'the first failed read ends the pass');
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest))], 'a reread of the same read starts no pass');
  failing.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(failing);
  assert.deepEqual(ran(failing), [queueCall('report', mergeKey(newest)), queueCall('report', mergeKey(older))],
    'a read with a new refreshedAt reads again, starting just after the merge whose run failed');
  assert.deepEqual(seenWrites(failing), [], 'a background read marks no merge seen');

  // The panel is given the Board's project, so only its view, not a missing project, keeps it from reading.
  const panel = await loadPanel(() => reportRead(newest), { repository: '/repos/a' });
  panel.setCache(cache);
  await readCache(panel);
  assert.deepEqual(ran(panel), [], 'the queue panel reads no report in the background');
});

// The pass's carrying on past a failed run is written by hand from the plan's revised decision 4: a pass looks at every kept
// report, starts no run once one has failed, and the next pass starts just after the merge whose run failed, so a merge whose
// run always fails blocks no other. Five merges newest first; the run of the second fails, the first and fourth are kept
// (the fourth `disagrees`) and the third and fifth are not.
test("the Board's background read looks at kept reports past a failed run and starts its next pass after the merge whose run failed", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = ['5', '4', '3', '2', '1'].map((digit, at) => mergeOf(digit.repeat(40), `Merge number ${at + 1} (#${20 + at})`, `09:${digit}0`));
  const [m1, m2, m3, m4, m5] = merges;
  const cache = mergeCache(merges);
  const host = await boardScene('/repos/a', cache, (_program, args) => {
    const sha = args[2].split('@')[1];
    return sha === m2.sha ? UNREACHABLE : reportRead({ sha });
  });
  const keepReport = (merge, fields) => {
    host.files[keptFileOf(mergeKey(merge))] = JSON.stringify({ format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, ...fields }) });
  };
  keepReport(m1, {});
  keepReport(m4, { outcome: 'disagrees', level: 'always', holds: ['a change'] });
  const titles = () => {
    const prefix = `${BOARD_ID}merged-`;
    return buttonsIn(boardColumnOf(host.render(), 'merged'))
      .map((button) => merges.find((merge) => button.elementId === `${prefix}${merge.sha}`)?.subject)
      .filter((subject) => subject !== undefined);
  };

  await readCache(host);
  assert.deepEqual(ran(host), [queueCall('report', mergeKey(m2))], 'the pass makes the one failing run and starts none after it');
  assert.deepEqual(titles(), [m1, m2, m3, m4].map((merge) => merge.subject), 'the fourth merge was noted from its kept report past the failed run and shows with the newest three');

  host.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(host);
  assert.deepEqual(ran(host), [m2, m3, m5, m2].map((merge) => queueCall('report', mergeKey(merge))),
    'the next pass runs the third and the fifth merge before the second, whose run failed');
});

// A run's report that is unread for a passing reason (no `lasting: true`) is not noted, as the queue keeps no file of it, so
// the next pass on a new read runs it again and it can show its real outcome; a lasting unread is noted like any other outcome.
test("the Board's background read runs a merge again on a new read when its report was unread for a passing reason and not when it was lasting", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [newer, older] = MERGES;
  const cache = mergeCache([newer, older]);
  const unread = { outcome: 'unread', level: undefined, cause: 'its card could not be read' };
  const host = await boardScene('/repos/a', cache, (_program, args) => {
    const sha = args[2].split('@')[1];
    const fields = sha === newer.sha ? unread : { ...unread, lasting: true };
    return { code: 0, stdout: `${JSON.stringify(reportDocument({ sha, ...fields }))}\n`, stderr: '' };
  });

  await readCache(host);
  assert.deepEqual(ran(host), [newer, older].map((merge) => queueCall('report', mergeKey(merge))), 'the first pass runs both merges');
  host.setCache({ ...cache, refreshedAt: new Date(NOON_12TH + 60000).toISOString() });
  await readCache(host);
  assert.deepEqual(ran(host).slice(2), [queueCall('report', mergeKey(newer))],
    'a new read runs only the merge whose unread report was for a passing reason');
});

// The merge report's body is written by hand from the order the owner set on card #759 and the plan's Visual direction:
// the outcome chip, the card's title, "What changed", "Why it did not wait" (or "Why it waited"), the screenshots, or with
// no screen the test results, then the muted word Seen (the report is read, so it is seen) and the pull request link; a field the reader sent as `{unread}` says
// "<group heading> not read: <why>", and a report the panel cannot read says so, never an empty sheet (criterion 1).
const REPORT_MERGE = MERGES[0];
const reportOf = (fields) => reportDocument({ sha: REPORT_MERGE.sha, ...fields });
const shotOf = (k, path) => ({ alt: `screenshot-${k} ${String(k).repeat(3)}`, path });
const WHEN_NEEDED = 'This project merges finished work on its evidence unless something needs you.';
const ON_SCREEN = 'This project merges finished work on its evidence unless it changes what you see.';
const SAYS_NO_SCREEN = 'It says it has no visual change.';
const SHOWS_SCREEN = 'It shows its screenshots.';
const NOTHING_NEEDED = [
  'Its checks passed with nothing failed or untested, and its review settled every finding.',
  'It finished everything its card asked.',
  'It needed no sign-off and is easy to undo.',
  'Its card had no Show me first label when it merged.',
];
const CANNOT_READ = 'Report not read: the queue printed a report this panel cannot read';
// Opens the merge's sheet in the Decisions view with `reply` as what the queue printed: a document, or raw text.
const openedReport = async (reply) => {
  const stdout = typeof reply === 'string' ? reply : `${JSON.stringify(reply)}\n`;
  const host = await decisionsScene(mergeCache(), () => ({ code: 0, stdout, stderr: '' }));
  await host.click(digestOpener(host.render(), REPORT_MERGE));
  return host;
};
// What the sheet draws, top to bottom: its strings and, for each image, `image <path>`.
const flowOf = (node) => (typeof node === 'string' ? [node] : node.kind === 'image' ? [`image ${node.path}`] : node.kids.flatMap(flowOf));
const sheetFlow = (host) => flowOf(nodeWithId(host.render(), SHEET_ID));
const assertInOrder = (flow, expected, message) => {
  const text = flow.join('\n');
  const places = expected.map((line) => text.indexOf(line));
  const astray = expected.filter((_line, at) => places[at] < 0 || (at > 0 && places[at] <= places[at - 1]));
  assert.deepEqual(astray, [], `${message}: missing or out of order in ${JSON.stringify(flow)}`);
};
const chipRole = (host, text) => {
  const chip = [...walk(nodeWithId(host.render(), SHEET_ID))].map(([node]) => node).find((node) => node.kids.includes(text));
  return chip && called(chip, 'border_color').at(-1)?.[0];
};

test('the merge report shows its chip, title, what changed, why it did not wait, screenshots and pull request in order', async () => {
  const [first, second] = [shotOf(1, 'fabraik-queue/shots/one.png'), shotOf(2, 'fabraik-queue/shots/two.png')];
  const host = await openedReport(reportOf({ changed: 'The panel now shows each merge as a report.', screenshots: [first, second] }));
  const flow = sheetFlow(host);

  assertInOrder(flow, [
    'Merged, nothing needed you',
    'Merged work shows its report',
    'What changed',
    'The panel now shows each merge as a report.',
    'Why it did not wait',
    WHEN_NEEDED,
    SHOWS_SCREEN,
    ...NOTHING_NEEDED,
    'Screenshot 1',
    `image ${first.path}`,
    'Screenshot 2',
    `image ${second.path}`,
    'Seen',
    'Open pull request #12',
  ], "the report is laid out in the owner's order");
  assert.equal(chipRole(host, 'Merged, nothing needed you'), 'ansi226', 'the chip is outlined in done');
  const text = flow.join('\n');
  assert.ok(!text.includes('Show the report'), "the card was read, so its title leads, not the pull request's");
  assert.ok(!text.includes('Test results') && !text.includes('No visual change'), 'a merge with a screen shows no test results');
  assert.ok(!text.includes('Why it waited'), 'a merge that did not wait is not told why it waited');
  assertSeenWord(host, 'a report that loaded');
  assert.equal(sheetButtons(host, 'Open pull request #12').length, 1, 'the pull request link is a control of the sheet');
});

// GPUI gives an image whose width is a share, such as w_full, its picture's own pixel height, and an image whose width is
// in pixels the height its proportions give, so a screenshot drawn at its column's measured width has no band (#800).
test('a merge report draws each screenshot at the measured width of its column, never at a share of it, and at most 360 high', async () => {
  const shots = [shotOf(1, 'fabraik-queue/shots/wide.png'), shotOf(2, 'fabraik-queue/shots/tall.png')];
  const host = await openedReport(reportOf({ screenshots: shots }));
  const images = () => nodesOf(nodeWithId(host.render(), SHEET_ID), 'image');
  // Gives the screenshots' column `width`, as Herdr does after layout, and says whether a redraw was asked.
  const measure = (width) => {
    let asked = false;
    const cx = { ...host.cx, notify: () => { asked = true; } };
    for (const [handler] of called(nodeWithId(host.render(), SHEET_SHOTS_ID), 'on_size_change')) handler({ width, height: 400 }, cx);
    return asked;
  };
  const asked = measure(387);
  assert.equal(images().length, 2, 'both screenshots are drawn');
  for (const picture of images()) {
    assert.deepEqual(called(picture, 'w'), [[387]], `${picture.path}: the screenshot takes its column's measured width in pixels`);
    assert.deepEqual(called(picture, 'w_full'), [], `${picture.path}: no share of the width, which gives the picture's own pixel height`);
    assert.deepEqual(called(picture, 'max_h'), [[360]], `${picture.path}: a tall screenshot is held to 360 high`);
    for (const set of ['h', 'h_full', 'min_h', 'size']) assert.deepEqual(called(picture, set), [], `${picture.path}: no ${set} bands or crops it`);
  }
  assert.ok(asked, 'a new width asks for a redraw');
  assert.ok(!measure(387), 'the same width again asks for no redraw');
  measure(300);
  for (const picture of images()) assert.deepEqual(called(picture, 'w'), [[300]], `${picture.path}: a narrower sheet narrows its screenshots`);
});

test('a merge report divides the measured width of its screenshots by the person\'s zoom, since Herdr scales the width it draws', async () => {
  const shots = [shotOf(1, 'fabraik-queue/shots/wide.png'), shotOf(2, 'fabraik-queue/shots/tall.png')];
  const host = await openedReport(reportOf({ screenshots: shots }));
  const images = () => nodesOf(nodeWithId(host.render(), SHEET_ID), 'image');
  const measure = (width) => {
    for (const [handler] of called(nodeWithId(host.render(), SHEET_SHOTS_ID), 'on_size_change')) handler({ width, height: 400 }, host.cx);
  };
  const tenths = (calls) => calls.map(([width]) => [Math.round(width * 10) / 10]);
  host.settingsValue = { zoom: 0.9 };
  measure(348.3);
  assert.equal(images().length, 2, 'both screenshots are drawn');
  for (const picture of images()) {
    assert.deepEqual(tenths(called(picture, 'w')), [[387]], `${picture.path}: at zoom 0.9 a measured 348.3 is drawn at 387`);
    assert.deepEqual(called(picture, 'max_h'), [[360]], `${picture.path}: a tall screenshot is held to 360 high`);
  }
  host.settingsValue = { zoom: 1.25 };
  measure(400);
  for (const picture of images()) assert.deepEqual(tenths(called(picture, 'w')), [[320]], `${picture.path}: at zoom 1.25 a measured 400 is drawn at 320`);
  host.settingsValue = {};
  measure(300);
  for (const picture of images()) assert.deepEqual(tenths(called(picture, 'w')), [[300]], `${picture.path}: with no zoom a measured 300 is drawn at 300`);
});

test('a merge with no screen shows its test results, and each report state says what it is', async () => {
  // Nothing needed the owner: each level and each screen state picks its own sentences.
  const checks = ['Passed: the focused tests', 'Failed: none', 'Untested: the owner drive'];
  for (const level of ['when-needed', 'on-screen']) {
    for (const noScreen of [false, true]) {
      const name = `${level}, ${noScreen ? 'no screen' : 'a screen'}`;
      const path = 'fabraik-queue/shots/only.png';
      const host = await openedReport(reportOf({ level, noScreen, checks, screenshots: noScreen ? [] : [shotOf(1, path)] }));
      const flow = sheetFlow(host);
      const text = flow.join('\n');
      assertSeenWord(host, name);
      assert.ok(text.includes(level === 'on-screen' ? ON_SCREEN : WHEN_NEEDED), `${name}: the level sentence follows level`);
      assert.ok(!text.includes(level === 'on-screen' ? WHEN_NEEDED : ON_SCREEN), `${name}: the other level's sentence is not drawn`);
      assert.ok(text.includes(noScreen ? SAYS_NO_SCREEN : SHOWS_SCREEN), `${name}: the screen sentence follows noScreen`);
      assert.ok(!text.includes(noScreen ? SHOWS_SCREEN : SAYS_NO_SCREEN), `${name}: the other screen sentence is not drawn`);
      for (const sentence of NOTHING_NEEDED) assert.ok(text.includes(sentence), `${name}: ${sentence}`);
      if (noScreen) {
        assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, 'No visual change', 'Test results', ...checks, 'Seen', 'Open pull request #12'], `${name}: the test results take the screenshots' place`);
        assert.ok(!flow.some((line) => line.startsWith('image ')) && !/Screenshot \d/.test(text), `${name}: no screenshot is drawn`);
      } else {
        assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, 'Screenshot 1', `image ${path}`, 'Seen'], `${name}: the screenshot follows the reasons`);
        assert.ok(!text.includes('Test results') && !text.includes('No visual change'), `${name}: a merge with a screen shows no test results`);
      }
    }
  }

  // It waited: the record, as it was written, under its own heading.
  const waiting = 'Waiting for you: the change needs your sign-off';
  let host = await openedReport(reportOf({ outcome: 'waited', level: undefined, waiting }));
  let flow = sheetFlow(host);
  assertInOrder(flow, ['Merged after it waited for you', 'Merged work shows its report', 'What changed', 'Why it waited', waiting, 'Seen', 'Open pull request #12'], 'a merge that waited shows the record');
  assert.equal(chipRole(host, 'Merged after it waited for you'), 'ansi226', 'the waited chip is outlined in done');
  assert.ok(!flow.join('\n').includes('Why it did not wait') && !flow.join('\n').includes('unless something needs you'), 'a merge that waited is given no reason it did not');

  // The record does not add up: its holds are named, and the chip is blocked.
  host = await openedReport(reportOf({ outcome: 'disagrees', level: 'always', holds: ['sign-off', 'no screenshot'] }));
  flow = sheetFlow(host);
  assertInOrder(flow, ['Merged, but its record does not add up', 'Why it did not wait', 'Not known: its write-up holds sign-off; no screenshot and its card has no Waiting for you comment.'], 'a merge whose record disagrees names its holds');
  assert.equal(chipRole(host, 'Merged, but its record does not add up'), 'blocked26', 'the disagreeing chip is outlined in blocked');

  // Its reasons could not be read: the cause under the heading, and no chip says how it went.
  const cause = 'its card could not be read: the tracker answered HTTP 502';
  host = await openedReport(reportOf({ outcome: 'unread', level: undefined, cause }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`Why it did not wait not read: ${cause}`), `the cause is shown: ${JSON.stringify(flow)}`);
  assert.ok(!/Merged(,| after)/.test(flow.join('\n')), 'an unread outcome draws no chip');

  // A field the reader could not read says so under its own heading, and draws no empty group.
  const unreadChanged = 'pull request #12 has no decision card';
  host = await openedReport(reportOf({ changed: { unread: unreadChanged } }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`What changed not read: ${unreadChanged}`), `an unread changed says why: ${JSON.stringify(flow)}`);
  assert.deepEqual(nodesOf(nodeWithId(host.render(), SHEET_ID), 'markdown'), [], 'no empty what-changed text is drawn beside it');
  const unreadChecks = "pull request #12's decision card has no Untested: line";
  host = await openedReport(reportOf({ noScreen: true, checks: { unread: unreadChecks } }));
  flow = sheetFlow(host);
  assert.ok(flow.includes(`Test results not read: ${unreadChecks}`), `unread checks say why: ${JSON.stringify(flow)}`);

  // A screenshot the reader could not fetch is a problem line, and the others are still drawn.
  const good = shotOf(1, 'fabraik-queue/shots/good.png');
  host = await openedReport(reportOf({ screenshots: [good, { alt: 'screenshot-2 bbb', unread: 'its download answered HTTP 404' }] }));
  flow = sheetFlow(host);
  assertInOrder(flow, ['Screenshot 1', `image ${good.path}`, 'Screenshot 2 not read: its download answered HTTP 404', 'Seen'], 'an unread screenshot keeps its place');

  // A change that went to main with no pull request has no report to show.
  host = await openedReport({ format: 1, sha: REPORT_MERGE.sha, direct: true });
  flow = sheetFlow(host);
  assert.ok(flow.includes('No report: this change went to main without a pull request.'), `a direct push says so: ${JSON.stringify(flow)}`);
  assert.ok(!flow.join('\n').includes('What changed'), 'a direct push draws no report body');
});

test('a merge report with neither screenshots nor a no-visual-change line names its missing screenshots', async () => {
  const missing = 'Screenshots not read: it shows no screenshot, and its Evidence section has no line saying no visual change';
  let host = await openedReport(reportOf({ noScreen: false, screenshots: [] }));
  let flow = sheetFlow(host);
  assert.equal(flow.filter((line) => line === missing).length, 1, `the missing screenshots are named once: ${JSON.stringify(flow)}`);
  assertInOrder(flow, ['Why it did not wait', ...NOTHING_NEEDED, missing, 'Seen', 'Open pull request #12'], 'the problem line takes the screenshots\' place');

  host = await openedReport(reportOf({ noScreen: false, screenshots: [shotOf(1, 'fabraik-queue/shots/one.png')] }));
  flow = sheetFlow(host);
  assert.ok(!flow.some((line) => line.startsWith('Screenshots not read')), `a report that shows a screenshot names none missing: ${JSON.stringify(flow)}`);
});

test('a link in what changed opens only through Herdr\'s open_url, never the text view\'s own opening', async () => {
  const host = await openedReport(reportOf({ changed: 'Each merge opens its [preview](https://example.com/a).' }));
  const changed = nodeWithId(host.render(), `queue-report-changed-${REPORT_MERGE.sha}`);
  assert.equal(typeof changed?.linkClick, 'function', 'the what-changed text sets its own link handler');
  changed.linkClick('https://example.com/a', host.cx);
  assert.deepEqual(host.opened, ['https://example.com/a'], 'the link is handed to cx.open_url as written');
});

test('a plain what changed is drawn as its own lines, with no markdown, image or link handler', async () => {
  const lines = ['See [docs](https://example.com/d).', '![x](https://attacker.example/x.png)', '<img src="https://attacker.example/y.png">'];
  const note = 'Shown as written, without formatting or links.';
  const host = await openedReport(reportOf({ changed: { plain: lines.join('\n') } }));
  const sheet = nodeWithId(host.render(), SHEET_ID);
  const flow = flowOf(sheet);
  assertInOrder(flow, ['What changed', note, ...lines, 'Why it did not wait'], 'the plain summary follows its heading and note');
  for (const line of lines) assert.ok(flow.includes(line), `${line} is drawn as its own text: ${JSON.stringify(flow)}`);
  const noted = [...walk(sheet)].map(([node]) => node).find((node) => node.kids.includes(note));
  assert.equal(called(noted, 'text_color').at(-1)?.[0], 'muted', 'the note is a muted line');
  assert.deepEqual(nodesOf(sheet, 'markdown'), [], 'no markdown text is drawn');
  assert.deepEqual(nodesOf(sheet, 'image'), [], 'no image is drawn');
  assert.equal([...walk(sheet)].filter(([node]) => node.linkClick !== null).length, 0, 'no node handles a link');
});

test('a malformed report from the queue is named, never drawn as an empty report', async () => {
  const whole = reportOf({});
  const without = (field) => Object.fromEntries(Object.entries(whole).filter(([name]) => name !== field));
  const malformed = [
    ['output that is not JSON', 'queue: the reader printed this instead\n'],
    ['output that is empty', ''],
    ['a wrong format', reportOf({ format: 2 })],
    ['a pull request address that is not https', reportOf({ pull: { ...whole.pull, url: 'http://github.com/o/r/pull/12' } })],
    ['a pull request address that is a file', reportOf({ pull: { ...whole.pull, url: 'file:///etc/passwd' } })],
    ['a changed plain that is not text', reportOf({ changed: { plain: 7 } })],
    ...['pull', 'card', 'changed', 'checks', 'noScreen', 'outcome', 'screenshots'].map((field) => [`a report with no ${field}`, without(field)]),
  ];
  for (const [name, reply] of malformed) {
    const host = await openedReport(reply);
    const flow = sheetFlow(host);
    assert.deepEqual(flow.filter((line) => line.startsWith('Report not read')), [CANNOT_READ], `${name}: the sheet names it: ${JSON.stringify(flow)}`);
    assert.equal(sheetButtons(host, 'Try again').length, 1, `${name}: it offers Try again`);
    assert.equal(sheetButtons(host, 'Mark as seen').length, 1, `${name}: it offers Mark as seen`);
    const text = flow.filter((line) => line !== 'Merged at').join('\n');
    assert.ok(!text.includes('What changed') && !text.includes('Why it') && !text.includes('Merged'), `${name}: no report body is drawn`);
    assert.deepEqual(host.opened, [], `${name}: nothing is opened`);
  }

  // The positive control: the same harness reads a whole report.
  const control = sheetFlow(await openedReport(whole));
  assert.ok(control.includes('What changed') && !control.some((line) => line.startsWith('Report not read')), `a whole report is read: ${JSON.stringify(control)}`);
});

// The New mark's expectations are written by hand from card #759's acceptance criterion 3, the owner's answer to when a
// merge stops being New ("Once its report is read"), the plan's D1 and seen store, and Herdr's documented persistence of
// `shared()`: an unseen merge carries the chip in every view; a report that loaded clears it and its sheet then says "Seen";
// a failed report stays New until Mark as seen; the marks live in `shared("fabraik-queue.seen")` as
// { "<repository>@<sha>": "<ISO time>" }, so a restarted copy and every other view find them, and each write drops marks older
// than 48 hours; a store the panel cannot read is named and shows every merge as New. The unreadable-store line's words are
// not fixed, so only that it says "seen" and "not read" is.
const SEEN_KEY = 'fabraik-queue.seen';
const SEEN_NOW = new Date(NOON_12TH).toISOString();
const hoursBefore = (hours) => new Date(NOON_12TH - hours * 3600000).toISOString();
// Each view's props, in MERGE_VIEWS order.
const MERGE_VIEW_PROPS = [DECISIONS, FLOOR, { view: 'board', repository: '/repos/a' }];
const REPORT_URL = 'https://github.com/o/r/pull/12';
const UNREACHABLE = { code: 1, stdout: '', stderr: 'the reader could not reach its tracker\n' };
// A scene as `MERGE_VIEWS` makes one, with `sharedState` in place before the panel reads, as a restarted copy finds it.
async function seenScene(props, cache, /** @type {Exec} */ execResult, sharedState) {
  const host = await loadPanel(execResult, props);
  host.sharedState = sharedState;
  host.setCache(cache);
  await host.panel.load();
  return host;
}
function openerOf(view, host, merge) {
  const found = view.opener(host.render(), merge);
  assert.ok(found, `${view.name}: ${merge.subject} is drawn as a button`);
  return found;
}
function chipRowOf(view, host, merge) {
  const found = view.chipRow(host.render(), merge);
  assert.ok(found, `${view.name}: ${merge.subject} draws its chip row`);
  return found;
}
// The chip is the one element holding the word New, outlined in done's tint and leading its chip row.
function assertNew(row, marked, message) {
  const chips = [...walk(row)].map(([node]) => node).filter((node) => node.kids.includes('New'));
  assert.equal(chips.length, marked ? 1 : 0, `${message}: ${marked ? 'marked New' : 'not marked New'}`);
  if (!marked) return;
  assert.equal(called(chips[0], 'border_color').at(-1)?.[0], 'ansi226', `${message}: the chip is outlined in done`);
  assert.equal(flowOf(row)[0], 'New', `${message}: the chip leads its row`);
}
const seenWrites = (host) => host.sets.filter(([key]) => key === SEEN_KEY).map(([, value]) => value);
// The sheet's control once its merge is seen: the muted word, in place of the Mark as seen button.
function assertSeenWord(host, message) {
  assert.deepEqual(sheetButtons(host, 'Mark as seen'), [], `${message}: Mark as seen is gone`);
  const word = [...walk(nodeWithId(host.render(), SHEET_ID))].map(([node]) => node).find((node) => node.kids.includes('Seen'));
  assert.ok(word, `${message}: the sheet says Seen: ${sheetLines(host).join(' | ')}`);
  assert.equal(called(word, 'text_color').at(-1)?.[0], 'muted', `${message}: the word is muted`);
}

test('an unopened merge is marked New in every view until its report is read or marked seen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  for (const [at, view] of MERGE_VIEWS.entries()) {
    /** @type {ExecResult | Promise<ExecResult>} */
    let reply = UNREACHABLE;
    const host = await seenScene(MERGE_VIEW_PROPS[at], mergeCache(), () => reply, {});
    const chip = (drawn, marked, when) => assertNew(chipRowOf(view, host, drawn), marked, `${view.name}: ${drawn.subject} ${when}`);

    for (const drawn of MERGES) chip(drawn, true, 'before it is opened');
    assert.deepEqual(seenWrites(host), [], `${view.name}: drawing the merges marks none seen`);

    // A report that did not load, whether the run failed or printed what the panel cannot read, leaves the merge New.
    for (const failed of [UNREACHABLE, { code: 0, stdout: 'the queue printed this instead\n', stderr: '' }]) {
      reply = failed;
      await host.click(openerOf(view, host, merge));
      assert.ok(sheetLines(host).some((line) => line.startsWith('Report not read')), `${view.name}: the read failed: ${sheetLines(host).join(' | ')}`);
      await keyIn(host, 'escape');
      chip(merge, true, 'after a report that did not load');
      chip(other, true, 'beside a report that did not load');
    }
    assert.deepEqual(seenWrites(host), [], `${view.name}: a report that did not load marks none seen`);

    // A report that loaded clears its merge, says Seen in place of the button, and leaves the other merge New.
    reply = reportRead(merge);
    await host.click(openerOf(view, host, merge));
    assertSeenWord(host, `${view.name}: a loaded report`);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the loaded report is marked seen in the shared store`);
    assert.equal(sheetButtons(host, 'Open pull request #12').length, 1, `${view.name}: the pull request link stays`);
    await host.click(sheetButtons(host, 'Open pull request #12')[0]);
    assert.deepEqual(host.opened, [REPORT_URL], `${view.name}: Open pull request opens that report's pull request address`);
    await keyIn(host, 'escape');
    chip(merge, false, 'after its report was read');
    chip(other, true, 'beside a merge whose report was read');

    // Another view reads the same store, now and after the next mark.
    const [next, nextProps] = [MERGE_VIEWS[(at + 1) % MERGE_VIEWS.length], MERGE_VIEW_PROPS[(at + 1) % MERGE_VIEWS.length]];
    const beside = await seenScene(nextProps, mergeCache(), OK, host.sharedState);
    assertNew(chipRowOf(next, beside, merge), false, `${next.name}: ${merge.subject} read in ${view.name}`);
    assertNew(chipRowOf(next, beside, other), true, `${next.name}: ${other.subject} unread in ${view.name}`);

    // Mark as seen on a report that failed to load clears the merge, and the sheet says Seen in place of the button.
    reply = UNREACHABLE;
    await host.click(openerOf(view, host, other));
    await host.click(sheetButtons(host, 'Mark as seen')[0]);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW, [mergeKey(other)]: SEEN_NOW }, `${view.name}: Mark as seen writes the merge beside the earlier mark`);
    assertSeenWord(host, `${view.name}: a failed report marked seen`);
    await keyIn(host, 'escape');
    chip(other, false, 'after Mark as seen');
    assertNew(chipRowOf(next, beside, other), false, `${next.name}: ${other.subject} marked seen in ${view.name}, drawn again`);
  }
});

test('the seen mark survives a restart and marks older than two days are dropped', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const [stale, recent] = [`/repos/b@${'c'.repeat(40)}`, `/repos/b@${'e'.repeat(40)}`];
  for (const [at, view] of MERGE_VIEWS.entries()) {
    const props = MERGE_VIEW_PROPS[at];

    // Herdr keeps shared values in shared.json, so a restarted copy finds what that file would hold.
    const first = await seenScene(props, mergeCache(), () => reportRead(merge), {});
    await first.click(openerOf(view, first, merge));
    const stored = JSON.parse(JSON.stringify(first.sharedState));
    assert.deepEqual(stored[SEEN_KEY], { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the mark is in the shared store`);
    const restarted = await seenScene(props, mergeCache(), OK, stored);
    assertNew(chipRowOf(view, restarted, merge), false, `${view.name}: ${merge.subject} after a restart`);
    assertNew(chipRowOf(view, restarted, other), true, `${view.name}: ${other.subject} after a restart`);

    // Each write keeps the marks of the last two days and drops the older.
    const aged = await seenScene(props, mergeCache(), () => reportRead(merge), { [SEEN_KEY]: { [stale]: hoursBefore(49), [recent]: hoursBefore(47) } });
    await aged.click(openerOf(view, aged, merge));
    assert.deepEqual(seenWrites(aged).at(-1), { [recent]: hoursBefore(47), [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the write drops the mark of 49 hours ago and keeps the rest`);
  }
});

test('an unreadable seen store is named and every merge shows as New', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge] = MERGES;
  const unreadable = [
    ['a string', 'seen it'],
    ['an array', [mergeKey(merge)]],
    ['a value that is not a time', { [mergeKey(merge)]: 'yesterday' }],
  ];
  const namesStore = (host) => strings(host.render()).filter((line) => /seen/i.test(line) && /not read/i.test(line));
  for (const [at, view] of MERGE_VIEWS.entries()) {
    const props = MERGE_VIEW_PROPS[at];

    // The positive controls: no store yet, and a readable one, name nothing, and the readable one's mark clears its merge.
    const unwritten = await seenScene(props, mergeCache(), OK, {});
    assert.deepEqual(namesStore(unwritten), [], `${view.name}: a store never written is not unreadable`);
    for (const drawn of MERGES) assertNew(chipRowOf(view, unwritten, drawn), true, `${view.name}: ${drawn.subject} with no store`);
    const readable = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: { [mergeKey(merge)]: SEEN_NOW } });
    assert.deepEqual(namesStore(readable), [], `${view.name}: a readable store is not named`);
    assertNew(chipRowOf(view, readable, merge), false, `${view.name}: ${merge.subject} with a readable store`);

    for (const [what, value] of unreadable) {
      const host = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: value });
      assert.ok(namesStore(host).length > 0, `${view.name}: ${what} is named: ${JSON.stringify(strings(host.render()))}`);
      for (const drawn of MERGES) assertNew(chipRowOf(view, host, drawn), true, `${view.name}: ${drawn.subject} with ${what} in the store`);
    }
  }
});

test('a report that loads after its sheet is closed leaves the merge New until it is opened and read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  for (const [at, view] of MERGE_VIEWS.entries()) {
    /** @type {ExecResult | Promise<ExecResult>} */
    let reply = OK;
    const host = await seenScene(MERGE_VIEW_PROPS[at], mergeCache(), () => reply, {});
    const chip = (drawn, marked, when) => assertNew(chipRowOf(view, host, drawn), marked, `${view.name}: ${drawn.subject} ${when}`);

    // The sheet is closed while the queue still reads; the report's reply lands afterwards and is read by no one.
    let release;
    reply = new Promise((resolve) => { release = resolve; });
    const opening = host.click(openerOf(view, host, merge));
    await keyIn(host, 'escape');
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${view.name}: Esc closes the sheet while its report is still read`);
    release(reportRead(merge));
    await opening;
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${view.name}: a reply landing after the close does not draw the sheet again`);
    assert.deepEqual(seenWrites(host), [], `${view.name}: a report that loaded into a closed sheet marks none seen`);
    chip(merge, true, 'after its report loaded into a closed sheet');
    chip(other, true, 'beside it');

    // Opened again, its report loads into the open sheet, and that marks it seen.
    reply = reportRead(merge);
    await host.click(openerOf(view, host, merge));
    assertSeenWord(host, `${view.name}: a report that loaded into the open sheet`);
    assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(merge)]: SEEN_NOW }, `${view.name}: the report read in the open sheet is marked seen`);
    await keyIn(host, 'escape');
    chip(merge, false, 'after it was opened and read');
    chip(other, true, 'beside a merge that was read');
  }
});

// The real-window drive of card #759 found two layout defects the tests above never looked at. Each digest line is a button
// whose content Herdr centres unless it is told to start at the left, so lines of different length began at different
// indents; and in a long report the sheet's footer sat inside the scrolling body, so Tab moved focus to a control that was
// off screen. The expectations are written by hand from the drive's screenshots: every digest line starts at the left, and
// the footer is a row of the sheet's panel below the scrolling body.
const DIGEST_ID = 'fabraik-queue-digest-';
const SHEET_BODY_ID = `${FLOOR_ID}sheet-body`;
const SHEET_SEEN_ID = `${FLOOR_ID}sheet-seen`;
const SHEET_PULL_ID = `${FLOOR_ID}sheet-pull`;

test('every merged digest line in the Decisions view starts at the left of its box', async () => {
  for (const { name, scene } of MERGE_VIEWS.slice(0, 1)) {
    const host = await scene(mergeCache(), OK);
    const lines = buttonsIn(host.render()).filter((button) => button.elementId?.startsWith(DIGEST_ID));
    assert.equal(lines.length, MERGES.length, `${name}: each merge is drawn as a digest line`);
    for (const line of lines) assert.equal(called(line, 'justify_start').length, 1, `${name}: ${line.elementId} is told to start at the left`);
  }
});

// Whether `inner` is `outer` or drawn beneath it.
const drawnIn = (outer, inner) => [...walk(outer)].some(([node]) => node === inner);

test('Card and Merge sheets show four live facts and keep evidence above their action footer', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const rendered = (host, label, content) => {
    const tree = host.render();
    const sheet = nodeWithId(tree, SHEET_ID);
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    const body = nodeWithId(tree, SHEET_BODY_ID);
    assert.ok(sheet && panel && body, `${label}: the opener draws the shared sheet and body`);
    assert.equal(labelOf(sheet), label);
    assert.ok(called(body, 'overflow_y_scrollbar').length > 0, `${label}: the body scrolls`);
    const flow = flowOf(body);
    assert.ok(flow.includes(content), `${label}: the body draws ${content}`);
    return { tree, sheet, panel, body, flow, label };
  };
  const assertFacts = ({ body, flow, label }, facts) => {
    const labels = facts.map(([name]) => name);
    assert.deepEqual(flow.filter((line) => labels.includes(line)), labels,
      `${label}: the body is drawn but its ordered fact labels differ: ${JSON.stringify(flow)}`);
    const pairs = labels.map((name) => {
      const group = pathTo(body, name).findLast((node) => flowOf(node).length > 1);
      return flowOf(group);
    });
    assert.deepEqual(pairs, facts, `${label}: each fact groups its label and fixture value`);
  };
  const actionFooter = ({ panel, body, label }) => {
    const footers = panel.kids.filter((kid) => typeof kid !== 'string' && called(kid, 'border_t').length > 0);
    assert.equal(footers.length, 1, `${label}: the panel draws one action footer`);
    const [footer] = footers;
    assert.ok(panel.kids.indexOf(body) >= 0 && panel.kids.indexOf(footer) > panel.kids.indexOf(body),
      `${label}: the action footer is a separate panel row below the scrolling body`);
    return footer;
  };

  const floor = await floorScene({ ...sheetCache(SHEET_CARDS), items: [queueItem('merge', 5)] });
  await floor.click(cardTileOf(floor.render(), 5));
  const floorCardSheet = rendered(floor, 'a card #5', 'Ship it');
  const board = await boardScene('/repos/a', moveCache(SHOW_CARDS));
  await board.click(titleOf(board.render(), 6));
  const boardCardSheet = rendered(board, 'a card #6', 'Second work');
  const mergeReportHost = await openedReport(reportOf({ noScreen: true }));
  mergeReportHost.settingsValue = { font_family: 'Fira Code' };
  const mergeSheet = rendered(mergeReportHost, 'a merge 1a2b3c4', 'What changed');
  const malformedSheet = rendered(await openedReport('queue: the reader printed this instead\n'), 'a merge 1a2b3c4', CANNOT_READ);

  assertFacts(floorCardSheet, [['Stage', 'Awaiting your yes'], ['Agent', 'Not claimed'],
    ['Blockers', 'No open blockers'], ['Coordinator', 'No Herdr space for this project']]);
  const floorFooter = actionFooter(floorCardSheet);
  assert.deepEqual(nodesOf(floorCardSheet.sheet, 'input').map((box) => box.state.placeholder), [MERGE_PLACEHOLDER],
    'the Floor Card draws one answer input');
  assert.ok(drawnIn(floorFooter, nodesOf(floorCardSheet.sheet, 'input')[0]), 'the answer input is in the action footer');
  for (const name of [sendName(5), 'Put aside']) {
    assert.ok(drawnIn(floorFooter, named(floorCardSheet.sheet, name)), `${name} is in the Floor Card action footer`);
  }

  assertFacts(boardCardSheet, [['Column', 'Ready'], ['Agent', 'Not claimed'],
    ['Blockers', 'No open blockers'], ['Coordinator', 'No Herdr space for this project']]);
  const toggle = sheetSwitchOf(boardCardSheet.tree);
  assert.deepEqual(switchesIn(boardCardSheet.sheet), [toggle], 'the Board Card draws one Show me first control');
  assert.ok(drawnIn(actionFooter(boardCardSheet), toggle), 'Show me first is in the Board Card action footer');

  assertFacts(mergeSheet, [['Commit', '1a2b3c4'], ['Merged at', '09:05'], ['Pull request', '#12'], ['Outcome', 'Nothing needed you']]);
  const checks = ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'];
  assertInOrder(mergeSheet.flow, ['Test results', ...checks], 'the scrolling merge body draws the saved check lines');
  for (const check of checks) {
    const font = pathTo(mergeSheet.body, check).flatMap((node) => called(node, 'font_family')).at(-1)?.[0];
    assert.equal(font, 'Fira Code', `${check} is in the monospace face`);
  }
  const mergeFooter = actionFooter(mergeSheet);
  assert.ok(drawnIn(mergeFooter, named(mergeSheet.sheet, 'Open pull request #12')), 'the pull request is in the Merge action footer');
  assert.ok(strings(mergeFooter).includes('Seen'), 'the read receipt is in the Merge action footer');

  assertFacts(malformedSheet, [['Commit', '1a2b3c4'], ['Merged at', '09:05'], ['Pull request', 'Not read'], ['Outcome', 'Not read']]);
});

test("the merge sheet's footer is a row of its panel below the scrolling body, for a loaded report and a failed read", async () => {
  const loaded = await openedReport(reportOf({}));
  const failed = await openedReport('queue: the reader printed this instead\n');
  for (const [name, host, footer] of [
    ['a loaded report', loaded, [SHEET_PULL_ID, 'Seen']],
    ['a failed read', failed, [SHEET_SEEN_ID]],
  ]) {
    const tree = host.render();
    const panel = nodeWithId(tree, SHEET_PANEL_ID);
    const body = nodeWithId(tree, SHEET_BODY_ID);
    assert.ok(panel && body, `${name}: the sheet draws its panel and its scrolling body`);
    for (const control of footer) {
      const node = nodeWithId(tree, control) ?? [...walk(panel)].map(([found]) => found).find((found) => found.kids.includes(control));
      assert.ok(node, `${name}: ${control} is drawn`);
      assert.ok(drawnIn(panel, node), `${name}: ${control} is in the sheet panel`);
      assert.ok(!drawnIn(body, node), `${name}: ${control} is outside the scrolling body, so it is always on screen`);
    }
  }
  const content = [...walk(nodeWithId(loaded.render(), SHEET_BODY_ID))].map(([node]) => node);
  for (const text of ['Merged work shows its report', 'What changed']) {
    assert.ok(content.some((node) => node.kids.includes(text)), `a loaded report: ${text} stays in the scrolling body`);
  }
});

// The same drive found the Merged column cutting an unseen merge's chip off at the left edge and drawing its title past the
// right edge: the row holding the chip had no width limit and its first line could not shrink below its text. The
// expectations are written by hand from the drive's screenshot: the row is bounded by its opener, the chip keeps its size
// and the first line may shrink and wrap. The Board's entry no longer holds the chip in its title, so only the Floor does.
test("an unseen merge's New chip row stays inside its opener on the Floor", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const long = mergeOf('1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d', `${'Keep a long merge subject inside its box '.repeat(4)}(#12)`, '09:05');
  const view = MERGE_VIEWS[1];
  const host = await view.scene(mergeCache([long]), OK);
  const opener = openerOf(view, host, long);
  const chips = [...walk(opener)].filter(([node]) => node.kids.includes('New'));
  assert.equal(chips.length, 1, `${view.name}: the unseen merge is marked New`);
  const [[chip, row]] = chips;
  assert.equal(row.kids.length, 2, `${view.name}: the chip and the first line are the row's two children`);
  const first = row.kids.find((kid) => kid !== chip);
  assert.equal(called(row, 'max_w_full').length, 1, `${view.name}: the row is bounded by its opener's width`);
  assert.equal(called(chip, 'flex_none').length, 1, `${view.name}: the chip keeps its size`);
  assert.equal(called(first, 'min_w_0').length, 1, `${view.name}: the first line may shrink and wrap`);
});

// The Board's merged entry and Merged column controls are written by hand from card #849's acceptance criteria 2, 3 and 5,
// the plan's decisions 5 and 6 and its Visual direction: the title button holds the subject alone at the entry's full
// width; the bottom line holds the New chip, the time and an outlined Mark as seen of at least 24 by 24 that marks the merge
// seen in one shared-store write, opens no sheet, runs no command and moves focus to that title; the column's Mark all seen
// marks every unseen listed merge in one write, keeps the marks of the last two days only, and moves focus to the first
// title; while the sheet is open none of them takes a press or Tab; and a restarted copy shows no New and no control.
test('a Board merged entry and the Merged column mark merges seen without opening a report and the marks survive a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const [merge, other] = MERGES;
  const [view, props] = [MERGE_VIEWS[2], MERGE_VIEW_PROPS[2]];
  const [stale, recent] = [`/repos/b@${'c'.repeat(40)}`, `/repos/b@${'e'.repeat(40)}`];
  const idOf = (what, drawn) => `${BOARD_ID}merged-${what}-${drawn.sha}`;
  const all = (host) => nodeWithId(host.render(), `${BOARD_ID}merged-seen-all`);
  const controls = (host) => [...MERGES.map((drawn) => nodeWithId(host.render(), idOf('seen', drawn))), all(host)].filter(Boolean);
  const header = (host) => {
    const column = strings(boardColumnOf(host.render(), 'merged'));
    return column.slice(0, column.findIndex((text) => text === 'New' || text.startsWith('merged at') || text === merge.subject));
  };

  // 1. The card: the title alone on the top row at full width, then the bottom line with the chip, the time and the control.
  const host = await seenScene(props, mergeCache(), OK, {});
  for (const drawn of MERGES) {
    const tree = host.render();
    const entry = nodeWithId(tree, idOf('entry', drawn));
    const title = nodeWithId(tree, `${BOARD_ID}merged-${drawn.sha}`);
    const line = nodeWithId(tree, idOf('line', drawn));
    const seen = nodeWithId(tree, idOf('seen', drawn));
    assert.ok(entry && title && line && seen, `${drawn.subject}: the entry, its title, its bottom line and its Mark as seen are drawn`);
    assert.ok(drawnIn(entry, title) && drawnIn(entry, line), `${drawn.subject}: the title and the bottom line are the entry's rows`);
    assert.ok(!drawnIn(title, seen) && !drawnIn(title, line) && !drawnIn(line, title), `${drawn.subject}: no button holds another`);
    assert.equal(title.elementId, `${BOARD_ID}merged-${drawn.sha}`, `${drawn.subject}: the title keeps its id`);
    assert.equal(called(title, 'w_full').length, 1, `${drawn.subject}: the title takes the entry's full width`);
    assert.deepEqual(strings(title), [drawn.subject], `${drawn.subject}: the title holds the subject alone`);
    assert.equal(labelOf(title), `New, ${drawn.subject}, merged at ${drawn.time}`, `${drawn.subject}: the title is named for the screen reader, New first`);
    assert.deepEqual(flowOf(line), ['New', drawn.time, '✓'], `${drawn.subject}: the bottom line reads chip, time, control`);
    assert.equal(called(line, 'flex_wrap').length, 1, `${drawn.subject}: the bottom line wraps on a narrow column`);
    const chip = [...walk(line)].map(([node]) => node).find((node) => node.kids.includes('New'));
    assert.equal(called(chip, 'flex_none').length, 1, `${drawn.subject}: the chip keeps its size`);
    assert.equal(called(seen, 'h').at(-1)?.[0], 24, `${drawn.subject}: Mark as seen is 24 high`);
    assert.equal(called(seen, 'min_w').at(-1)?.[0], 24, `${drawn.subject}: Mark as seen is 24 wide at least`);
    assert.equal(labelOf(seen), `Mark ${drawn.subject} as seen`, `${drawn.subject}: Mark as seen names its merge`);
  }
  assert.deepEqual(header(host), ['MERGED', '2 new', '✓✓ Mark all'], 'the header counts the merges still New and offers Mark all seen');
  assert.equal(called(all(host), 'h').at(-1)?.[0], 24, 'Mark all seen is 24 high');
  assert.equal(called(all(host), 'min_w').at(-1)?.[0], 24, 'Mark all seen is 24 wide at least');

  // 2. Mark as seen on the second merge: one write, no sheet, no command, focus on that title, the rest untouched.
  await host.click(nodeWithId(host.render(), idOf('seen', other)));
  assert.deepEqual(seenWrites(host), [{ [mergeKey(other)]: SEEN_NOW }], 'Mark as seen writes that merge once');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Mark as seen opens no sheet');
  assert.deepEqual(ran(host), [], 'Mark as seen runs no command, so no report is read');
  assert.deepEqual(host.runs, [], 'Mark as seen runs no Herdr command');
  assert.ok(trackedFocused(openerOf(view, host, other)), 'focus moves to that merge title');
  assertNew(chipRowOf(view, host, other), false, 'the merge marked seen');
  assertNew(chipRowOf(view, host, merge), true, 'the merge beside it');
  assert.deepEqual(flowOf(chipRowOf(view, host, other)), [`merged at ${other.time}`], 'a seen merge keeps its time alone');
  assert.equal(nodeWithId(host.render(), idOf('seen', other)), undefined, 'a seen merge offers no Mark as seen');
  assert.equal(labelOf(openerOf(view, host, other)), `${other.subject}, merged at ${other.time}`, 'a seen merge title no longer leads with New');
  assert.deepEqual(header(host), ['MERGED', '1 new', '✓✓ Mark all'], 'the count falls to the merges still New');

  // 3. Mark all seen: one write for the unseen merge, focus on the first title, then no New and no control remain.
  await host.click(all(host));
  assert.equal(seenWrites(host).length, 2, 'Mark all seen is one more write');
  assert.deepEqual(seenWrites(host).at(-1), { [mergeKey(other)]: SEEN_NOW, [mergeKey(merge)]: SEEN_NOW }, 'it keeps the earlier mark and adds the unseen merge');
  assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, 'Mark all seen opens no sheet');
  assert.deepEqual(ran(host), [], 'Mark all seen runs no command');
  assert.ok(trackedFocused(openerOf(view, host, merge)), 'focus moves to the first title');
  assert.deepEqual(header(host), ['MERGED', '0 new'], 'the header counts none and offers no Mark all seen');
  assert.deepEqual(controls(host), [], 'no Mark as seen is drawn once every merge is seen');
  for (const drawn of MERGES) assertNew(chipRowOf(view, host, drawn), false, `${drawn.subject} after Mark all seen`);

  // 4. A restarted copy finds the marks in the shared store: no New, no control.
  const restarted = await seenScene(props, mergeCache(), OK, JSON.parse(JSON.stringify(host.sharedState)));
  for (const drawn of MERGES) assertNew(chipRowOf(view, restarted, drawn), false, `${drawn.subject} after a restart`);
  assert.deepEqual(controls(restarted), [], 'a restarted copy draws no control');
  assert.deepEqual(header(restarted), ['MERGED', '0 new'], 'a restarted copy counts none');

  // 5. Mark all seen writes once, marks every unseen listed merge, drops a mark of 49 hours and keeps one of 47.
  const aged = await seenScene(props, mergeCache(), OK, { [SEEN_KEY]: { [stale]: hoursBefore(49), [recent]: hoursBefore(47) } });
  await aged.click(all(aged));
  assert.deepEqual(seenWrites(aged), [{ [recent]: hoursBefore(47), [mergeKey(merge)]: SEEN_NOW, [mergeKey(other)]: SEEN_NOW }],
    'one write holds every listed merge and the mark of 47 hours, and not the mark of 49');
  assert.ok(trackedFocused(openerOf(view, aged, merge)), 'focus is on the first title');

  // 6. While the sheet is open no control takes a press or Tab, and the failed read leaves the merges New.
  const open = await seenScene(props, mergeCache(), () => UNREACHABLE, {});
  await open.click(openerOf(view, open, merge));
  assert.ok(nodeWithId(open.render(), SHEET_ID), 'the sheet is open');
  assert.equal(controls(open).length, MERGES.length + 1, 'every Mark as seen and Mark all seen is drawn beneath the sheet');
  for (const control of controls(open)) {
    assert.equal(control.click, null, `${controlName(control)} takes no press while the sheet is open`);
    assert.equal(called(control, 'tab_stop').at(-1)?.[0], false, `${controlName(control)} is no tab stop while the sheet is open`);
  }
  assert.deepEqual(seenWrites(open), [], 'nothing is marked seen beneath the open sheet');
});

// The Merged column's collapse is written by hand from card #849's criteria 3 and 4 and the plan's decision 5: with more than
// three merges the column shows the newest three and every merge a report says does not add up (`disagrees`), in the list's
// order, then one control naming the whole count, which shows every merge and reads "Show fewer" until pressed again; while
// collapsed and a hidden merge is not noted, or noted `unread`, the column's notice says not every hidden merge was checked.
// The merges' outcomes are known from the reports the queue kept, which the Board's background read notes after a read.
test('the Merged column shows the newest three and every merge whose record does not add up and says when a hidden merge was not checked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const merges = ['5', '4', '3', '2', '1'].map((digit, at) => mergeOf(digit.repeat(40), `Merge number ${at + 1} (#${20 + at})`, `09:${digit}0`));
  const [m1, m2, m3, m4, m5] = merges;
  const NOTICE = 'Not every hidden merge has been checked, so one whose record does not add up may be among them';
  const keepReport = (host, merge, fields) => {
    host.files[keptFileOf(mergeKey(merge))] = JSON.stringify({ format: 1, key: mergeKey(merge), report: reportDocument({ sha: merge.sha, ...fields }) });
  };
  const DISAGREES = { outcome: 'disagrees', level: 'always', holds: ['a change'] };
  // A scene whose kept reports are `kept`, each `nothing` unless `fields` gives its merge's own fields.
  const sceneOf = async (listed, /** @type {Exec} */ execResult, kept, /** @type {Map<object, object>} */ fields = new Map([[m5, DISAGREES]])) => {
    const host = await boardScene('/repos/a', mergeCache(listed), execResult);
    for (const merge of kept) keepReport(host, merge, fields.get(merge) ?? {});
    return host;
  };
  // The merges the column lists, in the order it draws their title buttons.
  const titles = (host) => {
    const prefix = `${BOARD_ID}merged-`;
    return buttonsIn(boardColumnOf(host.render(), 'merged'))
      .map((button) => merges.find((merge) => button.elementId === `${prefix}${merge.sha}`)?.subject)
      .filter((subject) => subject !== undefined);
  };
  const more = (host) => nodeWithId(host.render(), `${BOARD_ID}merged-more`);
  const noticed = (host) => strings(boardColumnOf(host.render(), 'merged')).includes(NOTICE);
  const subjects = (...shown) => shown.map((merge) => merge.subject);

  // 1. Before any background read has landed nothing is noted, so the newest three show and the notice says so.
  const host = await sceneOf(merges, () => UNREACHABLE, merges);
  assert.deepEqual(titles(host), subjects(m1, m2, m3), 'collapsed, the column lists the newest three');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control names the whole count');
  assert.ok(noticed(host), 'a hidden merge not yet checked is named in the notice');

  // 2. Once the read has noted all five, the one that disagrees shows beside the newest three and no notice remains.
  await readCache(host);
  assert.deepEqual(ran(host), [], 'every report was the kept one, so no report was run');
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m5), 'the merge whose record does not add up shows with the newest three, in list order');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control still names the whole count');
  assert.ok(!noticed(host), 'every hidden merge was checked, so there is no notice');

  // 3. Show all lists every merge and reads Show fewer, with no notice; Show fewer restores the collapsed column.
  await host.click(more(host));
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m4, m5), 'expanded, the column lists every merge');
  assert.equal(nameOf(more(host)), 'Show fewer', 'the expanded control offers Show fewer');
  assert.ok(!noticed(host), 'the expanded column shows no notice');
  await host.click(more(host));
  assert.deepEqual(titles(host), subjects(m1, m2, m3, m5), 'Show fewer restores the collapsed column');
  assert.equal(nameOf(more(host)), 'Show all 5 merges', 'the control names the whole count again');
  assert.ok(!noticed(host), 'the restored column shows no notice');

  // 4. A merge whose report cannot be read stays unchecked, though the kept report beyond it is noted, so the notice stays.
  const stopped = await sceneOf(merges, () => UNREACHABLE, [m1, m2, m3, m5]);
  await readCache(stopped);
  assert.deepEqual(titles(stopped), subjects(m1, m2, m3, m5), 'a merge never checked is not known to disagree, but the kept report beyond it is noted and shows');
  assert.equal(nameOf(more(stopped)), 'Show all 5 merges', 'the control names the whole count');
  assert.ok(noticed(stopped), 'a hidden merge that was not checked is named in the notice');

  // 5. With exactly three merges collapsing hides none, so there is no control and no notice, read or not.
  const three = await sceneOf([m1, m2, m3], () => UNREACHABLE, [m1, m2, m3]);
  for (const when of ['before the read', 'after the read']) {
    if (when === 'after the read') await readCache(three);
    assert.deepEqual(titles(three), subjects(m1, m2, m3), `three merges are all listed ${when}`);
    assert.equal(more(three), undefined, `three merges draw no control ${when}`);
    assert.ok(!noticed(three), `three merges draw no notice ${when}`);
  }

  // 6. A hidden merge noted unread has not been checked either, so the notice stays though every merge is noted.
  const unread = await sceneOf(merges, () => UNREACHABLE, merges, new Map(/** @type {[object, object][]} */ ([[m4, { outcome: 'unread', level: undefined, cause: 'its card could not be read', lasting: true }], [m5, DISAGREES]])));
  await readCache(unread);
  assert.deepEqual(ran(unread), [], 'every report was the kept one, so no report was run');
  assert.deepEqual(titles(unread), subjects(m1, m2, m3, m5), 'a merge noted unread is hidden, and the one that disagrees shows');
  assert.ok(noticed(unread), 'a hidden merge noted unread is named in the notice');

  // 7. While a merge's sheet is open the control takes no press and no Tab, and the column keeps its merges.
  const open = await sceneOf(merges, () => UNREACHABLE, merges);
  await readCache(open);
  const before = titles(open);
  await open.click(nodeWithId(open.render(), `${BOARD_ID}merged-${m1.sha}`));
  assert.ok(nodeWithId(open.render(), SHEET_ID), 'the sheet is open');
  assert.ok(more(open), 'the control is drawn beneath the sheet');
  assert.equal(more(open).click, null, 'the control takes no press while the sheet is open');
  assert.equal(called(more(open), 'tab_stop').at(-1)?.[0], false, 'the control is no tab stop while the sheet is open');
  assert.deepEqual(titles(open), before, 'opening the sheet changes no merge listed');
});


// One public initialization per group supplies the opaque source fingerprint; the remaining cases clone its
// valid journal and inject only the clock, collectors and native command boundary. No account or network is used.
/** @typedef {any} NotificationBox any because a typed record fails tsc where `box.options`, `box.tick` and `box.prompt` are added after the literal (TS2722 'possibly undefined' if optional, a missing-property error at the literal if required) and `read()` returns the journal as JSON.parse reads it */
function notificationFixture(t, notificationTick) {
  const folder = realpathSync(temporaryFolder(t, 'herdr-notification-'));
  const roots = [join(folder, 'first'), join(folder, 'second')];
  const account = join(folder, 'account');
  const trustedDirectory = join(folder, 'sender');
  const configHome = join(folder, 'config');
  const stateHome = join(folder, 'state');
  for (const path of [...roots, account, trustedDirectory, join(configHome, 'fabraik'), stateHome]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  const { home } = releasedHome(t, roots);
  const configuration = { format: 1, login: 'owner', claudeConfigDir: account, trustedDirectory,
    morning: { time: '08:00', timeZone: 'Europe/London' } };
  const configPath = join(configHome, 'fabraik', 'notifications.json');
  const writeConfiguration = (value = configuration) => writeFileSync(configPath, JSON.stringify(value), { mode: 0o600 });
  writeConfiguration();
  const env = { ...process.env, XDG_CONFIG_HOME: configHome, XDG_STATE_HOME: stateHome };
  const initialize = () => spawnSync(process.execPath, [QUEUE, 'notify', '--initialize', '--home', home], { env, encoding: 'utf8' });
  const initialized = initialize();
  assert.equal(initialized.status, 0, initialized.stderr);
  assert.equal(initialized.stdout, 'notification: initialized\n');
  assert.equal(initialized.stderr, '');
  const initialState = join(stateHome, 'fabraik-lead');
  const initializedJournal = join(initialState, 'notifications', 'journal.json');
  const seed = JSON.parse(readFileSync(initializedJournal, 'utf8'));
  assert.deepEqual(Object.keys(seed).sort(), ['format', 'profile', 'morning', 'sourcesKey', 'recordingStartedAt',
    'lastAttemptAt', 'morningKey', 'pending', 'events'].sort());
  assert.deepEqual(seed.profile, { login: 'owner', account });
  assert.deepEqual(seed.morning, configuration.morning);
  assert.match(seed.sourcesKey, /^[0-9a-f]{64}$/);
  assert.equal(seed.lastAttemptAt, null);
  assert.equal(seed.morningKey, null);
  assert.equal(seed.pending, null);
  assert.deepEqual(seed.events, []);
  const before = readFileSync(initializedJournal);
  const repeated = initialize();
  assert.equal(repeated.status, 1, 'initialization cannot replace established reservations');
  assert.equal(repeated.stderr, 'queue: notification unavailable: state-unavailable\n');
  assert.deepEqual(readFileSync(initializedJournal), before);
  let serial = 0;
  const make = (/** @type {{ at?: string, started?: string, morningKey?: string | null, lastAttemptAt?: string | number | null, events?: object[], waits?: object[], morning?: { time: string, timeZone: string } }} */ {
    at = '2026-11-06T03:00:00Z', started = '2026-11-05T14:00:00Z', morningKey = null,
    lastAttemptAt = null, events = [], waits = [{ card: 1, kind: 'question' }], morning = configuration.morning } = {}) => {
    writeConfiguration({ ...configuration, morning });
    const state = join(folder, `case-${++serial}`);
    const directory = join(state, 'notifications');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const journal = join(directory, 'journal.json');
    const lock = join(directory, 'journal.lock');
    const initial = { ...seed, morning, recordingStartedAt: new Date(started).toISOString(), morningKey,
      lastAttemptAt: lastAttemptAt === null ? null : new Date(lastAttemptAt).toISOString(), pending: null, events };
    const save = (value) => writeFileSync(journal, JSON.stringify(value), { mode: 0o600 });
    save(initial);
    writeFileSync(lock, '', { mode: 0o600 });
    /** @type {NotificationBox} */
    const box = { state, directory, journal, lock, initial, save, epoch: Date.parse(at), calls: [], logs: [], collected: [],
      read: () => JSON.parse(readFileSync(journal, 'utf8')) };
    const document = collectorDocument({ notifications: { login: 'owner', waits, unavailable: null } });
    const native = async (file, argv, options) => {
      box.calls.push({ file, argv, options });
      assert.equal(file, 'claude');
      assert.equal(options.cwd, trustedDirectory);
      assert.equal(options.windowsHide, true);
      assert.ok(Number.isInteger(options.timeout) && options.timeout > 0 && options.timeout <= 30_000);
      if (argv[0] === '--bg') {
        const pending = box.read().pending;
        assert.ok(pending, 'reservation is durable before launch');
        assert.equal(box.read().lastAttemptAt, new Date(box.epoch).toISOString());
        assert.deepEqual(argv.slice(0, -1), ['--bg', '--remote-control', pending.name, '--name', pending.name,
          '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--']);
        assert.deepEqual(pending, { name: pending.name, cwd: trustedDirectory, id: null });
        assert.match(pending.name, /^fabraik-notify-[0-9a-f-]{36}$/);
        return { stdout: 'launch prose is ignored', stderr: '' };
      }
      if (argv[0] === 'agents') {
        assert.deepEqual(argv, ['agents', '--json', '--all', '--cwd', trustedDirectory]);
        const pending = box.read().pending;
        return { stdout: JSON.stringify([{ id: '7a4c17cf', name: pending.name, cwd: trustedDirectory,
          kind: 'background', startedAt: 1793923200000, state: 'done' }]), stderr: '' };
      }
      assert.deepEqual(argv, ['stop', '7a4c17cf']);
      assert.equal(box.read().pending.id, '7a4c17cf', 'owned identity is persisted before cleanup');
      return { stdout: '', stderr: '' };
    };
    box.options = { home, configHome, state, now: () => new Date(box.epoch),
      runCollector: async (root) => {
        box.collected.push(root);
        return structuredClone(root === roots[0] ? document : { ...document, notifications: { ...document.notifications, waits: [] } });
      },
      exec: { run: native, wait: async (ms) => {
        assert.ok(Number.isInteger(ms) && ms > 0 && ms <= 5000);
        box.epoch += ms;
      } }, output: { log: (line) => { assert.equal(typeof line, 'string'); box.logs.push(line); } } };
    box.tick = async (overrides = {}) => {
      box.logs.length = 0;
      const result = await notificationTick({ ...box.options, ...overrides });
      assert.equal(result, undefined);
      return box.logs;
    };
    box.prompt = () => box.calls.filter(({ argv }) => argv[0] === '--bg').at(-1)?.argv.at(-1);
    return box;
  };
  const event = (card, at, /** @type {object} */ fields = {}) => ({ format: 1, root: roots[0], login: 'owner', account,
    card, phase: 'build', disposition: 'built', at: new Date(at).toISOString(), id: sha256(`${card}/${at}/${JSON.stringify(fields)}`), ...fields });
  return { folder, roots, home, account, trustedDirectory, configuration, configHome, configPath, writeConfiguration,
    stateHome, initialState, initializedJournal, env, make, event };
}

function notificationSentence(box, expected) {
  assert.equal(box.prompt(), `Reply with exactly this sentence and nothing else: ${expected}`);
  assert.deepEqual(box.logs, ['notification: completed']);
  assert.equal(box.read().pending, null);
}

async function notificationRefusal(box, code, overrides) {
  await assert.rejects(() => box.tick(overrides), (/** @type {Error} */ error) => {
    assert.equal(error.constructor, Error);
    assert.equal(error.message, `notification unavailable: ${code}`);
    assert.deepEqual(Object.keys(error), [], 'private native causes and fields are not retained');
    return true;
  });
  assert.deepEqual(box.logs, []);
}

function notificationPlatformRefusal() {
  const result = spawnSync(process.execPath, [QUEUE, 'notify', '--home', '/unavailable-notification-home'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'queue: notification unavailable: unsupported-platform\n');
}

test('phone notifications enforce daily morning summaries and shared durable rolling cap', async (t) => {
  const notificationModule = await import('../../.agents/herdr/fabraik-queue/queue.mjs');
  assert.equal(typeof notificationModule.notificationTick, 'function',
    'notificationTick is absent before implementation');
  if (process.platform !== 'linux') {
    notificationPlatformRefusal();
    await t.test('Linux notification evidence', {
      skip: 'notification flock, private modes, directory sync and shell wire require Linux',
    }, () => {});
    return;
  }
  const fixture = notificationFixture(t, notificationModule.notificationTick);
  const { make, event, roots } = fixture;
  const ordinary = 'Waiting: 2 questions and 1 reviews. Check Herdr for full status.';
  const morning = (n, q = 0, m = 0) => `Saved work records cover ${n} items. Waiting: ${q} questions and ${m} reviews. Check Herdr for full status.`;
  const waits = [{ card: 1, kind: 'question' }, { card: 2, kind: 'question' }, { card: 3, kind: 'review' }];
  for (const at of ['2026-11-06T00:00:00Z', '2026-11-06T03:00:00Z', '2026-11-06T07:59:00Z', '2026-11-06T23:45:00Z']) {
    await t.test(`owner waits and empty queues at ${at}`, async () => {
      const box = make({ at, waits, morningKey: '2026-11-06' });
      await box.tick();
      notificationSentence(box, ordinary);
      const empty = make({ at, waits: [], morningKey: '2026-11-06' });
      assert.deepEqual(await empty.tick(), ['notification: empty']);
      assert.equal(empty.calls.length, 0);
    });
  }
  await t.test('elapsed cap survives restart and is shared by both roots and the morning', async () => {
    const box = make({ at: '2026-11-06T03:00:00Z', waits });
    await box.tick();
    assert.deepEqual(box.collected, roots);
    box.epoch = Date.parse('2026-11-06T03:59:59Z');
    const collected = box.collected.length;
    const called = box.calls.length;
    assert.deepEqual(await box.tick(), ['notification: capped']);
    assert.equal(box.collected.length, collected);
    assert.equal(box.calls.length, called);
    box.epoch = Date.parse('2026-11-06T04:00:00Z');
    await box.tick();
    assert.equal(box.calls.filter(({ argv }) => argv[0] === '--bg').length, 2);
    assert.equal(box.read().lastAttemptAt, '2026-11-06T04:00:00.000Z');
    // A separate invocation has no in-memory scheduler state to reuse.
    await notificationModule.notificationTick({ ...box.options, output: { log: (line) => assert.equal(line, 'notification: capped') } });
    assert.equal(box.calls.filter(({ argv }) => argv[0] === '--bg').length, 2);
  });
  await t.test('07:45 send defers the due 08 morning until 08:45 without losing its date', async () => {
    const box = make({ at: '2026-11-06T07:45:00Z', waits });
    await box.tick();
    notificationSentence(box, ordinary);
    box.epoch = Date.parse('2026-11-06T08:00:00Z');
    assert.deepEqual(await box.tick(), ['notification: capped']);
    assert.equal(box.read().morningKey, null);
    box.epoch = Date.parse('2026-11-06T08:45:00Z');
    await box.tick();
    notificationSentence(box, morning(0, 2, 1));
    assert.equal(box.read().morningKey, '2026-11-06');
  });
  await t.test('first morning after midday setup uses saved records since setup, deduplicated by root and card', async () => {
    const box = make({ at: '2026-11-06T08:00:00Z', waits: [], events: [
      event(10, '2026-11-05T13:59:59Z'), event(11, '2026-11-05T14:00:00Z'),
      event(11, '2026-11-05T15:00:00Z', { phase: 'deliver', disposition: 'merged' }),
      event(11, '2026-11-05T16:00:00Z', { root: roots[1] }), event(12, '2026-11-06T07:59:59Z'),
      event(13, '2026-11-06T08:00:00Z'),
    ] });
    await box.tick();
    notificationSentence(box, morning(3));
    assert.equal(box.read().morningKey, '2026-11-06');
    box.epoch += 3600_000;
    assert.deepEqual(await box.tick(), ['notification: empty']);
    const setupAtTarget = make({ at: '2026-11-06T08:00:00Z', started: '2026-11-06T08:00:00Z', waits: [] });
    assert.deepEqual(await setupAtTarget.tick(), ['notification: empty']);
  });
  for (const [name, start, target] of [
    ['23-hour spring day', '2026-03-28T08:00:00Z', '2026-03-29T07:00:00Z'],
    ['25-hour autumn day', '2026-10-24T07:00:00Z', '2026-10-25T08:00:00Z'],
  ]) {
    await t.test(name, async () => {
      const box = make({ at: target, started: '2026-03-01T00:00:00Z', waits: [], events: [
        event(1, new Date(Date.parse(start) - 1000).toISOString()), event(2, start),
        event(3, new Date(Date.parse(target) - 1000).toISOString()), event(4, target),
      ] });
      await box.tick();
      notificationSentence(box, morning(2));
    });
  }
  for (const [name, configured, before, target, key] of /** @type {[string, { time: string, timeZone: string }, string, string, string][]} */ ([
    ['configured 08:07 first quarter-hour tick', { time: '08:07', timeZone: 'Europe/London' }, '2026-11-06T08:00:00Z', '2026-11-06T08:15:00Z', '2026-11-06'],
    ['fold uses earlier 01:30', { time: '01:30', timeZone: 'Europe/London' }, '2026-10-25T00:29:00Z', '2026-10-25T00:30:00Z', '2026-10-25'],
    ['gap advances to first valid local minute', { time: '01:30', timeZone: 'Europe/London' }, '2026-03-29T00:59:00Z', '2026-03-29T01:00:00Z', '2026-03-29'],
  ])) {
    await t.test(name, async () => {
      const box = make({ at: before, started: new Date(Date.parse(before) - 12 * 3600_000).toISOString(), waits: [], morning: configured });
      assert.deepEqual(await box.tick(), ['notification: empty']);
      box.epoch = Date.parse(target);
      await box.tick();
      notificationSentence(box, morning(0));
      assert.equal(box.read().morningKey, key);
      if (name.startsWith('fold')) {
        box.epoch = Date.parse('2026-10-25T01:30:00Z');
        assert.deepEqual(await box.tick(), ['notification: empty']);
      }
    });
  }
  await t.test('collection crossing the target chooses the newly due morning', async () => {
    const box = make({ at: '2026-11-06T07:59:00Z', waits: [] });
    const collector = box.options.runCollector;
    await box.tick({ runCollector: async (root) => { const result = await collector(root); box.epoch = Date.parse('2026-11-06T08:00:00Z'); return result; } });
    notificationSentence(box, morning(0));
    assert.equal(box.read().morningKey, '2026-11-06');
  });
  await t.test('multi-day restart sends only latest morning', async () => {
    const box = make({ at: '2026-11-09T09:00:00Z', started: '2026-11-05T14:00:00Z', waits: [], events: [
      event(1, '2026-11-07T15:00:00Z'), event(2, '2026-11-08T08:00:00Z'), event(3, '2026-11-09T08:00:00Z'),
    ] });
    await box.tick();
    notificationSentence(box, morning(1));
    assert.equal(box.read().morningKey, '2026-11-09');
    assert.equal(box.calls.filter(({ argv }) => argv[0] === '--bg').length, 1);
  });
  await t.test('simultaneous invocations share one durable reservation', async () => {
    const box = make();
    await Promise.all([notificationModule.notificationTick(box.options), notificationModule.notificationTick(box.options)]);
    assert.equal(box.calls.filter(({ argv }) => argv[0] === '--bg').length, 1);
    assert.deepEqual([...box.logs].sort(), ['notification: capped', 'notification: completed']);
  });
  await t.test('morning configuration and source-set changes reset coverage but retain cap and pending', async () => {
    for (const change of ['morning', 'sources']) {
      const box = make({ at: '2026-11-06T14:00:00Z', lastAttemptAt: '2026-11-06T12:00:00Z', morningKey: '2026-11-06', waits: [] });
      const pending = { name: 'fabraik-notify-11111111-1111-4111-8111-111111111111', cwd: fixture.trustedDirectory, id: '7a4c17cf' };
      box.save({ ...box.initial, pending });
      if (change === 'morning') fixture.writeConfiguration({ ...fixture.configuration, morning: { time: '08:07', timeZone: 'Europe/London' } });
      const machinePath = join(fixture.home, 'fabraik-queue', 'machine.json');
      const machine = readFileSync(machinePath);
      if (change === 'sources') {
        const third = join(fixture.folder, 'third');
        mkdirSync(third, { recursive: true });
        writeFileSync(machinePath, JSON.stringify({ ...JSON.parse(machine.toString()), repositories: [...roots, third] }));
      }
      const original = box.options.exec.run;
      try {
        await box.tick({ exec: { ...box.options.exec, run: async (file, argv, options) => {
          assert.equal(box.read().lastAttemptAt, '2026-11-06T12:00:00.000Z');
          assert.deepEqual(box.read().pending, pending, 'coverage reset cannot erase pending cleanup');
          return original(file, argv, options);
        } } });
        assert.equal(box.read().recordingStartedAt, '2026-11-06T14:00:00.000Z');
        assert.equal(box.read().lastAttemptAt, '2026-11-06T12:00:00.000Z');
        box.epoch = Date.parse('2026-11-07T08:15:00Z');
        await box.tick();
        notificationSentence(box, morning(0));
      } finally { writeFileSync(machinePath, machine); }
    }
  });
  for (const variant of ['missing', 'corrupt', 'oversized', 'journal symlink', 'journal hardlink', 'lock symlink', 'lock hardlink', 'directory symlink', 'unwritable']) {
    await t.test(`hostile ${variant} state fails closed`, async () => {
      const box = make();
      if (variant === 'missing') rmSync(box.journal);
      if (variant === 'corrupt') writeFileSync(box.journal, '{');
      if (variant === 'oversized') writeFileSync(box.journal, 'x'.repeat(1024 * 1024 + 1));
      if (variant.includes('link')) {
        const path = variant.startsWith('lock') ? box.lock : variant.startsWith('directory') ? box.directory : box.journal;
        const target = `${path}-target`;
        if (variant.endsWith('hardlink')) linkSync(path, target);
        else { const bytes = variant.startsWith('directory') ? null : readFileSync(path); rmSync(path, { recursive: true });
          if (bytes === null) { mkdirSync(target, { mode: 0o700 }); writeFileSync(join(target, 'journal.json'), JSON.stringify(box.initial), { mode: 0o600 }); }
          else writeFileSync(target, bytes, { mode: 0o600 });
          symlinkSync(target, path); }
      }
      const before = existsSync(box.journal) ? readFileSync(box.journal) : null;
      if (variant === 'unwritable') chmodSync(box.directory, 0o500);
      try { await notificationRefusal(box, 'state-unavailable'); }
      finally { if (variant === 'unwritable') chmodSync(box.directory, 0o700); }
      assert.equal(box.calls.length, 0);
      if (before !== null) assert.deepEqual(readFileSync(box.journal), before);
      else assert.equal(existsSync(box.journal), false);
    });
  }
  await t.test('failed reservation never launches and invalid or backward clocks preserve reservations', async () => {
    for (const clock of ['2026-11-06T02:59:59Z', 'invalid']) {
      const box = make({ lastAttemptAt: '2026-11-06T03:00:00Z' });
      const before = readFileSync(box.journal);
      box.epoch = Date.parse(clock);
      await notificationRefusal(box, 'clock-unavailable');
      assert.deepEqual(readFileSync(box.journal), before);
      assert.equal(box.calls.length, 0);
      assert.equal(box.collected.length, 0);
    }
  });
  await t.test('off configuration and invalid CLI shapes perform no effects', async () => {
    const box = make();
    rmSync(fixture.configPath);
    assert.deepEqual(await box.tick(), ['notification: off']);
    assert.equal(box.calls.length + box.collected.length, 0);
    for (const args of [['notify', '--unknown'], ['notify', '--initialize', '--initialize'], ['notify', 'extra'], ['notify', '--initialize', 'extra']]) {
      const result = spawnSync(process.execPath, [QUEUE, ...args, '--home', fixture.home], { env: fixture.env, encoding: 'utf8' });
      assert.equal(result.status, 2);
      assert.equal(result.stderr, QUEUE_USAGE);
      assert.equal(result.stdout, '');
    }
  });
});


test('phone notifications exclude private and foreign-account evidence', async (t) => {
  const notificationModule = await import('../../.agents/herdr/fabraik-queue/queue.mjs');
  assert.equal(typeof notificationModule.notificationTick, 'function',
    'notificationTick is absent before implementation');
  if (process.platform !== 'linux') {
    notificationPlatformRefusal();
    await t.test('Linux notification evidence', {
      skip: 'notification flock, private modes, directory sync and shell wire require Linux',
    }, () => {});
    return;
  }
  const fixture = notificationFixture(t, notificationModule.notificationTick);
  const { make, event, roots } = fixture;
  const markers = ['QUESTION_PRIVATE_583', 'SCREENSHOT_PRIVATE_583', 'RETRO_NOTIFICATION_PRIVATE_583', 'ERROR_PRIVATE_583', 'AUTH_PRIVATE_583'];
  const screenshot = join(fixture.folder, `${markers[1]}.png`);
  writeFileSync(screenshot, markers[1]);
  const privateDocument = () => collectorDocument({
    items: [{ card: 11, category: 'question', title: markers[0], question: markers[0], screenshots: [screenshot] },
      { card: 12, category: 'failure', reason: markers[3] }, { card: 13, category: 'suggested', title: markers[2] }],
    digest: [{ sha: 'a'.repeat(40), at: '2026-11-05T15:00:00Z', subject: markers[2] }],
    sources: [{ name: 'private', ok: false, error: markers[3] }],
    notifications: { login: 'owner', waits: [{ card: 11, kind: 'question' }, { card: 14, kind: 'review' }], unavailable: null },
  });
  const clean = (value) => {
    const bytes = JSON.stringify(value);
    for (const marker of markers) assert.equal(bytes.includes(marker), false, `${marker} must not cross a native or logging boundary`);
  };
  await t.test('only current-account count projection crosses every native boundary', async () => {
    const box = make();
    const old = {};
    for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'GITHUB_TOKEN', 'FABRAIK_PRIVATE']) {
      old[key] = process.env[key]; process.env[key] = markers[4];
    }
    try {
      await box.tick({ runCollector: async (root) => root === roots[0] ? privateDocument()
        : collectorDocument({ notifications: { login: 'owner', waits: [], unavailable: null } }) });
    } finally {
      for (const [key, value] of Object.entries(old)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
    notificationSentence(box, 'Waiting: 1 questions and 1 reviews. Check Herdr for full status.');
    const allowed = ['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'CLAUDE_CONFIG_DIR'];
    for (const { options } of box.calls) {
      assert.ok(Object.keys(options.env).every((key) => allowed.includes(key)));
      assert.equal(options.env.CLAUDE_CONFIG_DIR, fixture.account);
      assert.deepEqual(readdirSync(options.cwd), [], 'sender runs in a neutral empty directory');
    }
    clean([box.calls, box.logs, box.read()]);
  });
  for (const [name, document, code] of [
    ['foreign metadata login', collectorDocument({ notifications: { login: 'foreign', waits: [{ card: 1, kind: 'question' }], unavailable: null } }), 'ownership-unavailable'],
    ['missing metadata', collectorDocument({}), 'source-unavailable'],
    ['invalid wait', collectorDocument({ notifications: { login: 'owner', waits: [{ card: 1, kind: 'failure' }], unavailable: null } }), 'source-unavailable'],
    ...['login-unavailable', 'source-unavailable', 'ownership-unavailable'].map((code) => [code,
      collectorDocument({ notifications: { login: 'owner', waits: [], unavailable: code } }), code]),
  ]) {
    await t.test(`refuse ${name} before reservation or native work`, async () => {
      const box = make();
      const before = readFileSync(box.journal);
      await notificationRefusal(box, code, { runCollector: async () => document });
      assert.deepEqual(readFileSync(box.journal), before);
      assert.equal(box.calls.length, 0);
      clean(box.logs);
    });
  }
  await t.test('one incompatible registered source refuses the entire tick', async () => {
    const box = make();
    const before = readFileSync(box.journal);
    await notificationRefusal(box, 'source-unavailable', { runCollector: async (root) => root === roots[0] ? privateDocument() : collectorDocument({}) });
    assert.deepEqual(readFileSync(box.journal), before);
    assert.equal(box.calls.length, 0);
  });
  await t.test('collector rejection discards its private cause', async () => {
    const box = make();
    const before = readFileSync(box.journal);
    await notificationRefusal(box, 'source-unavailable', { runCollector: async () => { throw new Error(markers[3]); } });
    assert.deepEqual(readFileSync(box.journal), before);
    assert.equal(box.calls.length, 0);
  });
  await t.test('foreign journal profile refuses without repair', async () => {
    const box = make();
    box.save({ ...box.initial, profile: { login: 'foreign', account: fixture.account } });
    const before = readFileSync(box.journal);
    await notificationRefusal(box, 'ownership-unavailable');
    assert.deepEqual(readFileSync(box.journal), before);
    assert.equal(box.calls.length, 0);
  });
  await t.test('failed launch burns the morning key and shared slot across restart', async () => {
    const box = make({ at: '2026-11-06T08:00:00Z', waits: [], events: [event(10, '2026-11-05T15:00:00Z')] });
    await notificationRefusal(box, 'native-launch-unavailable', { exec: { ...box.options.exec, run: async () => {
      assert.equal(box.read().lastAttemptAt, '2026-11-06T08:00:00.000Z');
      assert.equal(box.read().morningKey, '2026-11-06');
      assert.ok(box.read().pending);
      throw Object.assign(new Error(markers[3]), { stdout: markers[0], stderr: markers[3] });
    } } });
    const reserved = box.read();
    const reservedBytes = readFileSync(box.journal, 'utf8');
    assert.deepEqual(reserved.pending, { name: reserved.pending.name, cwd: fixture.trustedDirectory, id: null });
    const collected = box.collected.length;
    box.epoch = Date.parse('2026-11-06T08:59:59Z');
    assert.deepEqual(await box.tick(), ['notification: capped']);
    assert.equal(readFileSync(box.journal, 'utf8'), reservedBytes);
    assert.equal(box.collected.length, collected);
    assert.equal(box.calls.length, 0);
    box.epoch = Date.parse('2026-11-06T09:00:00Z');
    const recoveryCalls = [];
    await box.tick({ exec: { ...box.options.exec, run: async (file, argv) => {
      recoveryCalls.push({ file, argv });
      assert.equal(file, 'claude');
      assert.deepEqual(argv, ['agents', '--json', '--all', '--cwd', fixture.trustedDirectory]);
      return { stdout: JSON.stringify([{ id: 'deadbeef', name: 'unrelated', cwd: fixture.trustedDirectory,
        kind: 'background', startedAt: 1793923200000, state: 'working', futureField: 'ignored' }]), stderr: '' };
    } } });
    assert.deepEqual(box.logs, ['notification: cleanup-completed']);
    assert.deepEqual(recoveryCalls.map(({ argv }) => argv), [['agents', '--json', '--all', '--cwd', fixture.trustedDirectory]]);
    assert.deepEqual(box.read(), { ...reserved, pending: null });
    assert.equal(readFileSync(box.journal, 'utf8'), reservedBytes.replace(/"pending": \{[^}]+\}/, '"pending": null'));
    assert.equal(box.calls.length, 0);
    box.epoch = Date.parse('2026-11-06T09:00:01Z');
    const collector = box.options.runCollector;
    await box.tick({ runCollector: async (root) => {
      const document = await collector(root);
      if (root === roots[0]) document.notifications.waits = [{ card: 1, kind: 'question' }];
      return document;
    } });
    notificationSentence(box, 'Waiting: 1 questions and 0 reviews. Check Herdr for full status.');
    assert.equal(box.read().lastAttemptAt, '2026-11-06T09:00:01.000Z');
    assert.equal(box.read().morningKey, '2026-11-06');
    assert.equal(box.calls.filter(({ argv }) => argv[0] === '--bg').length, 1);
    clean([reserved, recoveryCalls, box.calls, box.logs]);
  });
  const entry = (box, fields = {}) => ({ id: '7a4c17cf', name: box.read().pending.name, cwd: fixture.trustedDirectory,
    kind: 'background', startedAt: 1793923200000, state: 'done', ...fields });
  for (const [name, response] of /** @type {[string, (box: NotificationBox) => string][]} */ ([
    ['invalid JSON', () => markers[3]],
    ['object instead of array', () => '{}'],
    ['missing identity', () => '[]'],
    ['unrelated identity', (box) => JSON.stringify([entry(box, { name: 'someone-else', id: 'deadbeef' })])],
    ['duplicate identity', (box) => JSON.stringify([entry(box), entry(box, { id: 'deadbeef' })])],
    ['invalid short ID', (box) => JSON.stringify([entry(box, { id: '../private' })])],
    ['invalid native timestamp', (box) => JSON.stringify([entry(box, { startedAt: '2026-11-06T00:00:00Z' })])],
    ['invalid status', (box) => JSON.stringify([entry(box, { state: 'invented' })])],
    ['foreign cwd', (box) => JSON.stringify([entry(box, { cwd: roots[0] })])],
  ])) {
    await t.test(`native ${name} never authorizes an unrelated stop`, async () => {
      const box = make();
      const native = box.options.exec.run;
      await notificationRefusal(box, 'native-status-unavailable', { exec: { ...box.options.exec, run: async (file, argv, options) => {
        if (argv[0] === 'agents') {
          assert.deepEqual(argv, ['agents', '--json', '--all', '--cwd', fixture.trustedDirectory]);
          return { stdout: response(box), stderr: markers[3] };
        }
        return native(file, argv, options);
      } } });
      assert.ok(box.read().pending, 'uncertain identity remains reserved for recovery');
      assert.equal(box.read().lastAttemptAt, '2026-11-06T03:00:00.000Z');
      assert.equal(box.calls.some(({ argv }) => argv.includes('stop')), false);
      clean([box.logs, box.read()]);
    });
  }
  for (const [name, response, id = null] of /** @type {[string, (box: NotificationBox) => string, string?][]} */ ([
    ['invalid JSON', () => markers[3]],
    ['object instead of array', () => '{}'],
    ['null unrelated entry', () => '[null]'],
    ['array unrelated entry', () => '[[]]'],
    ['relative unrelated cwd', (box) => JSON.stringify([entry(box, { name: 'unrelated', cwd: 'relative' })])],
    ['unnormalized unrelated cwd', (box) => JSON.stringify([entry(box, { name: 'unrelated', cwd: `${fixture.trustedDirectory}/..` })])],
    ['invalid unrelated kind', (box) => JSON.stringify([entry(box, { name: 'unrelated', kind: 'invented' })])],
    ['invalid unrelated timestamp', (box) => JSON.stringify([entry(box, { name: 'unrelated', startedAt: '2026-11-06T00:00:00Z' })])],
    ['invalid unrelated name', (box) => JSON.stringify([entry(box, { name: 7 })])],
    ['invalid unrelated short ID', (box) => JSON.stringify([entry(box, { name: 'unrelated', id: '../private' })])],
    ['invalid unrelated status', (box) => JSON.stringify([entry(box, { name: 'unrelated', state: 'invented' })])],
    ['duplicate unrelated IDs', (box) => JSON.stringify([entry(box, { name: 'unrelated' }), entry(box, { name: 'another' })])],
    ['duplicate reserved name', (box) => JSON.stringify([entry(box), entry(box, { id: 'deadbeef' })])],
    ['reserved name directory conflict', (box) => JSON.stringify([entry(box), entry(box, { id: 'deadbeef', cwd: roots[0] })])],
    ['reserved name kind conflict', (box) => JSON.stringify([entry(box), entry(box, { id: 'deadbeef', kind: 'interactive' })])],
    ['known-ID absence', (box) => JSON.stringify([entry(box, { name: 'unrelated', id: 'deadbeef' })]), '7a4c17cf'],
  ])) {
    await t.test(`recovery ${name} retains pending and reservations without launch or stop`, async () => {
      const box = make({ at: '2026-11-06T09:00:00Z', lastAttemptAt: '2026-11-06T08:00:00Z',
        morningKey: '2026-11-06', waits: [], events: [event(10, '2026-11-05T15:00:00Z')] });
      const pending = { name: 'fabraik-notify-11111111-1111-4111-8111-111111111111', cwd: fixture.trustedDirectory, id };
      box.save({ ...box.initial, pending });
      const before = readFileSync(box.journal);
      const calls = [];
      await notificationRefusal(box, 'native-status-unavailable', { exec: { ...box.options.exec, run: async (file, argv) => {
        calls.push({ file, argv });
        return { stdout: response(box), stderr: markers[3] };
      } } });
      assert.deepEqual(readFileSync(box.journal), before);
      assert.deepEqual(calls, [{ file: 'claude', argv: ['agents', '--json', '--all', '--cwd', fixture.trustedDirectory] }]);
      assert.equal(box.calls.length, 0);
      clean([calls, box.logs, box.read()]);
    });
  }
  for (const status of ['failed', 'stopped']) {
    await t.test(`identified ${status} status burns the slot with scoped cleanup`, async () => {
      const box = make();
      const native = box.options.exec.run;
      const stops = [];
      await notificationRefusal(box, 'native-failed', { exec: { ...box.options.exec, run: async (file, argv, options) => {
        if (argv[0] === 'agents') return { stdout: JSON.stringify([entry(box, { state: status }),
          entry(box, { id: 'deadbeef', name: 'unrelated', state: 'working' })]), stderr: markers[3] };
        if (argv[0] === 'stop') stops.push(argv);
        return native(file, argv, options);
      } } });
      assert.deepEqual(stops, status === 'stopped' ? [] : [['stop', '7a4c17cf']]);
      assert.equal(box.read().pending, null);
      assert.equal(box.read().lastAttemptAt, '2026-11-06T03:00:00.000Z');
      clean(box.logs);
    });
  }
  await t.test('bounded polling times out and stops only the owned ID', async () => {
    const box = make();
    const native = box.options.exec.run;
    let waited = 0;
    const stops = [];
    await notificationRefusal(box, 'native-timeout', { exec: {
      run: async (file, argv, options) => {
        assert.ok(box.epoch - Date.parse('2026-11-06T03:00:00Z') <= 180_000);
        if (argv[0] === 'agents') {
          assert.ok(waited <= 120_000, 'polling stays within the existing 120-second bound');
          return { stdout: JSON.stringify([entry(box, { state: 'working' })]), stderr: markers[3] };
        }
        if (argv[0] === 'stop') stops.push(argv);
        return native(file, argv, options);
      },
      wait: async (ms) => {
        assert.ok(Number.isInteger(ms) && ms > 0 && ms <= 5000);
        waited += ms; box.epoch += ms;
        assert.ok(waited <= 120_000);
      },
    } });
    assert.ok(waited > 0);
    assert.deepEqual(stops, [['stop', '7a4c17cf']]);
    assert.equal(box.read().pending, null);
  });
  await t.test('poll-wait and agents errors are safely bounded after reservation', async () => {
    for (const stage of ['wait', 'agents']) {
      const box = make();
      const native = box.options.exec.run;
      await notificationRefusal(box, stage === 'wait' ? 'native-timeout' : 'native-status-unavailable', { exec: {
        run: async (file, argv, options) => {
          if (argv[0] === 'agents') {
            if (stage === 'agents') throw Object.assign(new Error(markers[3]), { stderr: markers[3] });
            return { stdout: JSON.stringify([entry(box, { state: 'working' })]), stderr: markers[3] };
          }
          return native(file, argv, options);
        },
        wait: async () => { throw new Error(markers[3]); },
      } });
      assert.equal(box.read().lastAttemptAt, '2026-11-06T03:00:00.000Z');
      clean([box.calls, box.logs, box.read()]);
    }
  });
  for (const id of [null, '7a4c17cf']) {
    await t.test(`crash recovery ${id === null ? 'identifies' : 'revalidates'} only the persisted owned session`, async () => {
      const box = make({ at: '2026-11-06T04:00:00Z', lastAttemptAt: '2026-11-06T03:00:00Z', waits: [] });
      const pending = { name: 'fabraik-notify-11111111-1111-4111-8111-111111111111', cwd: fixture.trustedDirectory, id };
      box.save({ ...box.initial, pending });
      const calls = [];
      const run = async (file, argv) => {
        calls.push({ file, argv });
        if (argv[0] === 'stop') {
          assert.deepEqual(argv, ['stop', '7a4c17cf']);
          assert.equal(box.read().pending.id, '7a4c17cf');
          throw new Error(markers[3]);
        }
        assert.deepEqual(argv, ['agents', '--json', '--all', '--cwd', fixture.trustedDirectory]);
        return { stdout: JSON.stringify([entry(box), entry(box, { id: 'deadbeef', name: 'unrelated', state: 'working' })]), stderr: markers[3] };
      };
      await notificationRefusal(box, 'cleanup-unavailable', { exec: { ...box.options.exec, run } });
      assert.equal(box.read().pending.id, '7a4c17cf');
      assert.equal(box.read().lastAttemptAt, '2026-11-06T03:00:00.000Z');
      assert.equal(calls.some(({ argv }) => argv[0] === '--bg'), false);
      await box.tick();
      assert.deepEqual(box.logs, ['notification: cleanup-completed']);
      assert.equal(box.read().pending, null);
      assert.equal(box.read().lastAttemptAt, '2026-11-06T03:00:00.000Z');
      assert.equal(box.calls.some(({ argv }) => argv[0] === '--bg'), false);
      clean([calls, box.calls, box.logs]);
    });
  }
  await t.test('real default native CLI wire accepts counts and safely refuses failed launch', () => {
    const bin = join(fixture.folder, 'bin');
    mkdirSync(bin);
    const captured = join(fixture.folder, 'native-calls.jsonl');
    const identity = join(fixture.folder, 'native-name');
    const failure = join(fixture.folder, 'fail-launch');
    // This disposable executable implements only the official launch/list/owned-stop wire used here.
    writeFileSync(join(bin, 'claude'), `#!${process.execPath}\nconst fs = require('node:fs');\n` +
      `const args = process.argv.slice(2);\nfs.appendFileSync(${JSON.stringify(captured)}, JSON.stringify({args,cwd:process.cwd(),env:process.env})+'\\n');\n` +
      `if(args[0]==='--bg'){if(fs.existsSync(${JSON.stringify(failure)})){console.error(${JSON.stringify(markers[3])});process.exit(1);}fs.writeFileSync(${JSON.stringify(identity)},args[2]);console.log(${JSON.stringify(markers[2])});}\n` +
      `else if(args[1]==='--json')console.log(JSON.stringify([{id:'7a4c17cf',name:fs.readFileSync(${JSON.stringify(identity)},'utf8'),cwd:${JSON.stringify(fixture.trustedDirectory)},kind:'background',startedAt:1793923200000,state:'done'}]));\n` +
      `else if(args.join(' ')!=='stop 7a4c17cf')process.exit(7);\n`, { mode: 0o755 });
    for (const root of roots) {
      mkdirSync(join(root, 'scripts'), { recursive: true });
      const document = root === roots[0] ? privateDocument() : collectorDocument({ notifications: { login: 'owner', waits: [], unavailable: null } });
      writeFileSync(join(root, 'scripts', 'owner-queue.mjs'), `console.log(${JSON.stringify(JSON.stringify(document))});\n`);
    }
    const env = { ...fixture.env, PATH: `${bin}${delimiter}${process.env.PATH}`, ANTHROPIC_API_KEY: markers[4],
      CLAUDE_CODE_OAUTH_TOKEN: markers[4], FABRAIK_PRIVATE: markers[4] };
    const run = () => spawnSync(process.execPath, [QUEUE, 'notify', '--home', fixture.home], { env, encoding: 'utf8' });
    const positive = run();
    assert.equal(positive.status, 0, positive.stderr);
    assert.equal(positive.stdout, 'notification: completed\n');
    assert.equal(positive.stderr, '');
    const requests = readFileSync(captured, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(requests.filter(({ args }) => args[0] === '--bg').length, 1);
    assert.equal(requests[0].args.at(-1),
      'Reply with exactly this sentence and nothing else: Waiting: 1 questions and 1 reviews. Check Herdr for full status.');
    assert.deepEqual(requests[0].args.slice(0, -1), ['--bg', '--remote-control', requests[0].args[2], '--name', requests[0].args[2],
      '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--']);
    for (const request of requests) {
      assert.equal(request.cwd, fixture.trustedDirectory);
      assert.equal(request.env.CLAUDE_CONFIG_DIR, fixture.account);
      assert.equal(request.env.ANTHROPIC_API_KEY, undefined);
      assert.equal(request.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    }
    clean([requests, positive.stdout, positive.stderr]);
    const saved = JSON.parse(readFileSync(fixture.initializedJournal, 'utf8'));
    writeFileSync(fixture.initializedJournal, JSON.stringify({ ...saved, lastAttemptAt: null, pending: null }));
    writeFileSync(failure, 'fail');
    const negative = run();
    assert.equal(negative.status, 1);
    assert.equal(negative.stdout, '');
    assert.equal(negative.stderr, 'queue: notification unavailable: native-launch-unavailable\n');
    const reserved = JSON.parse(readFileSync(fixture.initializedJournal, 'utf8'));
    assert.ok(reserved.lastAttemptAt);
    assert.ok(reserved.pending);
    clean([negative.stdout, negative.stderr, reserved]);
  });
});

// new behaviour: the notification tick counts an enrolled clone's waits from its read through the Home, and its sources
// are the Home's roster as a refresh reads it, so the product's own reader never adds a count.
test('phone notifications count the waits of an enrolled clone read through home', async (t) => {
  const notificationModule = await import('../../.agents/herdr/fabraik-queue/queue.mjs');
  if (process.platform !== 'linux') {
    notificationPlatformRefusal();
    await t.test('Linux notification evidence', {
      skip: 'notification flock, private modes, directory sync and shell wire require Linux',
    }, () => {});
    return;
  }
  const fixture = notificationFixture(t, notificationModule.notificationTick);
  const [homeRepository, second] = fixture.roots;
  const clone = join(homeRepository, 'projects', ENROLLED);
  mkdirSync(clone, { recursive: true });
  mkdirSync(join(homeRepository, '.agents'));
  writeFileSync(join(homeRepository, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: ENROLLED, path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  const waiting = (waits) => collectorDocument({ notifications: { login: 'owner', waits, unavailable: null } });
  const calls = [];
  /** @type {(repository: string, via?: { home: string, name: string }) => Promise<unknown>} */
  const runCollector = async (repository, via) => {
    calls.push({ repository, via });
    if (repository === homeRepository && via === undefined) return waiting([{ card: 1, kind: 'question' }]);
    if (repository === second && via === undefined) return waiting([]);
    if (repository === clone && via?.home === homeRepository && via?.name === ENROLLED) {
      return waiting([{ card: 5, kind: 'review' }, { card: 6, kind: 'review' }]);
    }
    if (repository === clone && via === undefined) return waiting([7, 8, 9, 10].map((card) => ({ card, kind: 'question' })));
    throw new Error(`no document for ${repository} ${JSON.stringify(via)}`);
  };
  const box = fixture.make();
  await box.tick({ runCollector, runRoster: async () => ({ format: 1, projects: [{ name: ENROLLED, path: clone }] }) });

  notificationSentence(box, 'Waiting: 1 questions and 2 reviews. Check Herdr for full status.');
  assert.deepEqual(calls.filter(({ repository }) => repository === clone),
    [{ repository: clone, via: { home: homeRepository, name: ENROLLED } }], 'the clone is counted once, through the Home');
});

// --- Waiting menus: the delivery states the queue reports ---
//
// A coordinated job that waits at one of Claude's menus records its ask under
// <home>/data/fabraik-asks/<terminal>/<askId>/ (ask.json, then answer.json, taken.json, rejected.json and end.json, in the
// shapes scripts/lib/owner-menu.mjs writes), and `refresh` lists each as a `menu` item among the cache's items: `terminal`,
// `askId`, `answerable` (true only where it can be answered now), `delivery` (`sent`, `delivered` or `undelivered`) and, for an
// undelivered one, its `cause`. The expected states are the approved plan's delivery-state table, never read off the
// aggregator.

const MENU_START = 1_795_000_000_000;
const COLOUR = {
  question: 'Which colour do you pick?', header: 'Colour', multiSelect: false,
  options: [{ label: 'Red', description: 'The warm one' }, { label: 'Blue', description: 'The cool one' }],
};
const LETTERS = {
  question: 'Which letters go in?', header: 'Letters', multiSelect: true,
  options: ['A', 'B', 'C'].map((label) => ({ label, description: `The letter ${label}` })),
};
const askIdOf = (n) => n.toString(16).padStart(32, '0');
const askFolder = (home, terminalName, id) => join(home, 'data', 'fabraik-asks', terminalName, id);
// The pid of a program that has ended, so the hook that held it is gone.
const GONE_PID = spawnSync(process.execPath, ['-e', '']).pid;
const blockedAt = (...addresses) => terminalList(addresses.map((address) => terminal(address, { state: 'blocked', app: 'claude-code' })));

// Writes ask number `n` of `terminalName` under `home` with the files named in `files` (a record is written as JSON, text as
// it is), and returns its id. The ask is shaped as the hook writes it: its card the string the job's mark holds, and the
// repository of the job's main checkout. `fields` override the ask record; a field set to undefined is left out.
function writeAsk(home, terminalName, n, { fields = {}, files = {} } = {}) {
  const id = askIdOf(n);
  const folder = askFolder(home, terminalName, id);
  mkdirSync(folder, { recursive: true });
  const ask = {
    format: 1, id, terminal: terminalName, pid: process.pid, worktree: '/jobs/job-857', repository: A, card: '857', kind: 'question',
    toolName: 'AskUserQuestion', questions: [COLOUR], askedAt: MENU_START + n * 1000, ...fields,
  };
  const text = (content) => (typeof content === 'string' ? content : `${JSON.stringify(content)}\n`);
  writeFileSync(join(folder, 'ask.json'), text(ask));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, `${name}.json`), text(content));
  return id;
}

// Writes ask number `n` of `terminalName` as a bare record: only what the hook counts as an ask (format, id, terminal, askedAt).
const writeBareAsk = (home, terminalName, n) => writeAsk(home, terminalName, n, { fields: {
  card: undefined, kind: undefined, pid: undefined, repository: undefined, worktree: undefined, toolName: undefined, questions: undefined,
} });

const colourAnswer = (id, text) => ({ format: 1, askId: id, by: 'panel', answers: { [COLOUR.question]: { text } } });
const permissionAnswer = (id) => ({ format: 1, askId: id, by: 'panel', choice: 'Allow once' });
const PERMISSION = { kind: 'permission', toolName: 'Bash', questions: undefined, input: 'npm test', whole: true };
const TAKEN = { takenAt: MENU_START + 5000 };
const DELIVERED = { reason: 'delivered', via: 'panel' };
const TAB = { reason: "answered in the job's tab" };
const DELIVERY_STATES = ['sent', 'delivered', 'undelivered'];

const menuItem = (queue, id) => queue.items.find((item) => item.category === 'menu' && item.askId === id);

// `queue.mjs menus [<terminals>] --home <dir>` prints what a refresh lists of the waiting menus, `{ items, problems }`, as JSON,
// and writes nothing; any other argument shape exits 2 with the usage line. Written by hand from the plan's S3b.
test('queue menus prints the waiting menus as JSON, writes nothing and refuses any other argument shape', (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const id = writeAsk(home, 't1', 1);
  const menus = (...args) => spawnSync(process.execPath, [QUEUE, 'menus', ...args], { encoding: 'utf8' });
  const files = () => readdirSync(home, { recursive: true }).sort();
  const before = files();

  const read = menus(blockedAt('t1'), '--home', home);
  assert.equal(read.status, 0, read.stderr);
  const printed = JSON.parse(read.stdout);
  assert.deepEqual(printed.problems, [], 'the ask is well formed');
  assert.deepEqual(printed.items.map((item) => [item.category, item.terminal, item.askId, item.answerable]), [['menu', 't1', id, true]],
    'the ask of the blocked terminal is listed, answerable');
  const listless = menus('--home', home);
  assert.equal(listless.status, 0, listless.stderr);
  const unlisted = JSON.parse(listless.stdout);
  assert.ok(unlisted.items.every((item) => item.answerable !== true), 'without a terminal list no ask is answerable');
  assert.equal(unlisted.problems.length, 1, 'and one problem line says the terminal list was not read');
  assert.deepEqual(files(), before, 'menus writes nothing');

  for (const shape of [[blockedAt('t1'), 'more', '--home', home], ['--terminals', '--home', home], [blockedAt('t1')], ['--home'], ['--home', home, '--all']]) {
    const refused = menus(...shape);
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  // A newer record the panel cannot list but the hook counts still supersedes the older waiting question.
  const older = writeAsk(home, 't9', 31, { fields: { askedAt: MENU_START + 1000 } });
  writeAsk(home, 't9', 32, { fields: { ...PERMISSION, input: undefined, askedAt: MENU_START + 2000 } });
  const superseded = JSON.parse(menus(blockedAt('t1', 't9'), '--home', home).stdout);
  assert.ok(superseded.items.every((item) => item.askId !== older || item.answerable !== true), 'an ask a newer record has superseded is not answerable');
  assert.ok(superseded.items.some((item) => item.terminal === 't1' && item.askId === id && item.answerable === true), 't1 stays listed as answerable');
  assert.ok(superseded.problems.some((problem) => problem.startsWith(`Waiting menu t9/${askIdOf(32)}:`)), 'the malformed newer record of t9 is an advisory');

  // A newer ask.json that is a named pipe is never opened: the command returns, no ask of the job is answerable and the panel
  // and waiting-menu say why.
  const pipeId = writeAsk(home, 't7', 1);
  const pipeFolder = askFolder(home, 't7', askIdOf(2));
  mkdirSync(pipeFolder, { recursive: true });
  const made = process.platform === 'win32' ? undefined : spawnSync('mkfifo', [join(pipeFolder, 'ask.json')]);
  if (made !== undefined && /** @type {NodeJS.ErrnoException | undefined} */ (made.error)?.code !== 'ENOENT') {
    assert.equal(made.error, undefined, 'mkfifo starts');
    assert.equal(made.status, 0, `the named pipe is made: ${made.stderr}`);
    const piped = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt('t7'), '--home', home], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(piped.status, 0, `menus returns with a named pipe as a newer ask: ${piped.stderr}`);
    const listed = JSON.parse(piped.stdout);
    assert.ok(listed.items.every((item) => item.terminal !== 't7' || item.answerable !== true), "no ask of the terminal is answerable");
    const stuckLines = listed.problems.filter((problem) => problem.startsWith(`Waiting menu t7/${askIdOf(2)}:`));
    assert.deepEqual(stuckLines, [`Waiting menu t7/${askIdOf(2)}: ask.json is no regular file, so the job's hook may be stuck`],
      'the panel says the record is no regular file, in exactly one line');
    const refused = spawnSync(process.execPath, [QUEUE, 'waiting-menu', 't7', '--home', home], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(refused.status, 1, `waiting-menu refuses: ${refused.stderr}`);
    assert.ok(refused.stderr.includes(`t7/${pipeId}: no waiting ask: a record of the job is no regular file`), refused.stderr);
  }

  // A newer record behind a directory link, which the panel cannot show, replaces the older ask and the panel says so.
  const hidden = writeAsk(home, 't17', 1);
  const outside = temporaryFolder(t, 'herdr-queue-linked-dir-');
  writeBareAsk(outside, 't17', 2);
  let linked = true;
  try {
    symlinkSync(askFolder(outside, 't17', askIdOf(2)), askFolder(home, 't17', askIdOf(2)), 'dir');
  } catch (error) {
    // Windows without Developer Mode or administrator rights refuses an unprivileged symlink with EPERM.
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    linked = false;
  }
  if (linked) {
    const replaced = JSON.parse(menus(blockedAt('t17'), '--home', home).stdout);
    assert.ok(replaced.items.every((item) => item.askId !== hidden || item.answerable !== true), 'the replaced ask is not answerable');
    const replacedLines = replaced.problems.filter((problem) => problem.startsWith(`Waiting menu t17/${hidden}:`));
    assert.deepStrictEqual(replacedLines, [`Waiting menu t17/${hidden}: a newer ask record of the job replaced it`],
      'the panel says a newer record replaced it, in exactly one line');
  }
});

test("a menu answer reads delivered only once the job's own hook signal shows it, and an interrupted or superseded one stays listed as not delivered with its words", async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const WORDS = 'the green one, please';
  const rejection = 'the choices are not distinct labels it offers';
  const answered = (id) => ({ answer: colourAnswer(id, WORDS) });
  const taken = (id) => ({ answer: colourAnswer(id, WORDS), taken: TAKEN });
  const undelivered = { answerable: false, delivery: 'undelivered', words: WORDS };
  // Each ask by its number: its terminal, that terminal's state (null: not in the list), the files it holds, and what the
  // queue must show. `answerable` is checked where given; `delivery` undefined means none of the three states.
  /** @type {Record<number, { at: string, state: string | null, pid?: number, fields?: object, files?: (id: string) => object, expect: { answerable?: boolean, delivery?: string, words?: any, optional?: boolean, unlisted?: boolean } }>} any because `words` is read as a string only where `delivery` is 'undelivered', which `string | undefined` fails to type (TS2345 at `includes(expect.words)`) without changing the assertion */
  const asks = {
    1: { at: 't1', state: 'blocked', expect: { answerable: true } },
    2: { at: 't2', state: 'blocked', files: answered, expect: { answerable: false, delivery: 'sent' } },
    3: { at: 't3', state: 'blocked', files: taken, expect: { answerable: false, delivery: 'sent' } },
    4: { at: 't4', state: 'working', pid: GONE_PID, files: (id) => ({ ...taken(id), end: DELIVERED }), expect: { answerable: false, delivery: 'delivered' } },
    5: { at: 't5', state: 'working', pid: GONE_PID, files: (id) => ({ ...answered(id), end: TAB }), expect: undelivered },
    6: { at: 't6', state: 'blocked', pid: GONE_PID, files: taken, expect: undelivered },
    7: { at: 't7', state: null, pid: GONE_PID, files: answered, expect: undelivered },
    8: { at: 't8', state: 'blocked', files: () => ({ rejected: { format: 1, reason: rejection } }), expect: { delivery: 'undelivered', words: rejection } },
    // A permission answer reads delivered only from the end.json its hook writes as it decides: a taken one whose hook is gone
    // reads undelivered whether its terminal moved on, still waits, or asked again.
    9: { at: 't9', state: 'working', pid: GONE_PID, fields: PERMISSION, files: (id) => ({ answer: permissionAnswer(id), taken: TAKEN }), expect: { ...undelivered, words: 'Allow once' } },
    10: { at: 't10', state: 'blocked', pid: GONE_PID, fields: PERMISSION, files: (id) => ({ answer: permissionAnswer(id), taken: TAKEN }), expect: { ...undelivered, words: 'Allow once' } },
    13: { at: 't13', state: 'working', pid: GONE_PID, fields: PERMISSION, files: (id) => ({ answer: permissionAnswer(id), taken: TAKEN, end: DELIVERED }), expect: { answerable: false, delivery: 'delivered' } },
    23: { at: 't23', state: 'blocked', pid: GONE_PID, fields: PERMISSION, files: (id) => ({ answer: permissionAnswer(id), taken: TAKEN }), expect: { ...undelivered, words: 'Allow once' } },
    24: { at: 't23', state: 'blocked', expect: { answerable: true } },
    // A terminal that is not blocked, and a hook that is gone, each leave an unanswered ask unanswerable.
    11: { at: 't11', state: 'working', expect: { answerable: false, optional: true } },
    12: { at: 't12', state: 'blocked', pid: GONE_PID, expect: { answerable: false, optional: true } },
    // Three asks of one terminal: the oldest holds no answer and is not listed, the next holds an answer its superseded hook
    // took and stays listed as not delivered, and the newest waits.
    20: { at: 't20', state: 'blocked', pid: GONE_PID, expect: { unlisted: true } },
    21: { at: 't20', state: 'blocked', pid: GONE_PID, files: taken, expect: undelivered },
    22: { at: 't20', state: 'blocked', expect: { answerable: true } },
  };
  for (const [n, ask] of Object.entries(asks)) {
    writeAsk(home, ask.at, Number(n), { fields: { ...(ask.pid && { pid: ask.pid }), ...ask.fields }, files: ask.files?.(askIdOf(Number(n))) });
  }
  const states = new Map(Object.values(asks).map((ask) => [ask.at, ask.state]));
  const list = terminalList([...states].filter(([, state]) => state !== null)
    .map(([address, state]) => terminal(address, { state, app: 'claude-code' })));

  await refresh({ home, runCollector: () => collectorDocument(), terminals: list });
  const queue = cache();

  for (const [n, { expect }] of Object.entries(asks)) {
    const item = menuItem(queue, askIdOf(Number(n)));
    if (expect.unlisted) {
      assert.equal(item, undefined, `ask ${n} holds no answer and is not listed`);
      continue;
    }
    if (expect.optional && item === undefined) continue;
    assert.ok(item, `ask ${n} is listed`);
    if (expect.answerable === true) assert.equal(item.answerable, true, `ask ${n} is answerable`);
    if (expect.answerable === false) assert.notEqual(item.answerable, true, `ask ${n} is not answerable`);
    if (expect.delivery === undefined) assert.ok(!DELIVERY_STATES.includes(item.delivery), `ask ${n} has no answer to read as sent, delivered or undelivered`);
    else assert.equal(item.delivery, expect.delivery, `ask ${n} delivery`);
    if (expect.delivery === 'undelivered') {
      assert.equal(typeof item.cause, 'string', `ask ${n} names its cause`);
      assert.notEqual(item.cause, '', `ask ${n} names its cause`);
      assert.ok(JSON.stringify(item).includes(expect.words), `ask ${n} keeps its words: ${JSON.stringify(item)}`);
    }
  }
  assert.deepEqual(queue.problems, [], 'every ask and answer file above is well formed');
});

// The shared ask contract: every ask records the repository of the job's main checkout, or why it could not be read, and a
// permission ask records whether the panel can show its call whole. A menu item carries each as its ask holds it.
test("a menu item carries its ask's repository, or why that was not read, and whether a permission call is shown whole", async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const UNREAD = 'fatal: not a git repository';
  const asks = {
    1: { fields: { repository: B }, expect: { repository: B } },
    2: { fields: { repository: undefined, repositoryUnread: UNREAD }, expect: { repositoryUnread: UNREAD } },
    3: { fields: PERMISSION, expect: { repository: A, whole: true } },
    4: { fields: { ...PERMISSION, toolName: 'Write', input: '/jobs/job-857/notes.txt', whole: false }, expect: { repository: A, whole: false } },
  };
  for (const [n, { fields }] of Object.entries(asks)) writeAsk(home, `t${n}`, Number(n), { fields });

  await refresh({ home, runCollector: () => collectorDocument(), terminals: blockedAt(...Object.keys(asks).map((n) => `t${n}`)) });
  const queue = cache();

  for (const [n, { expect }] of Object.entries(asks)) {
    const item = menuItem(queue, askIdOf(Number(n)));
    assert.ok(item, `ask ${n} is listed`);
    assert.equal(item.card, '857', `ask ${n} keeps the card its hook recorded`);
    for (const [field, value] of Object.entries(expect)) assert.equal(item[field], value, `ask ${n} ${field}: ${JSON.stringify(item)}`);
    if (expect.repositoryUnread !== undefined) assert.equal(item.repository, undefined, `ask ${n} names no repository it did not read`);
  }
  assert.deepEqual(queue.problems, []);
});

// A deliver ask records the version its job asked about, the head and the identity of its saved write-up, or why the job
// could not read it. A menu item carries each as its ask holds it, for the panel to match against the merge it shows.
test('a deliver menu item carries the version its ask records, or why the job could not read it', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const VERSION = { head: '1'.repeat(40), identity: ['2'.repeat(40), '3'.repeat(40)].join(',') };
  const UNREAD = 'fatal: ambiguous argument HEAD';
  const asks = {
    1: { fields: { version: VERSION }, expect: { version: VERSION } },
    2: { fields: { versionUnread: UNREAD }, expect: { versionUnread: UNREAD } },
  };
  for (const [n, { fields }] of Object.entries(asks)) writeAsk(home, `t${n}`, Number(n), { fields: { questions: [DELIVER_QUESTION], ...fields } });

  await refresh({ home, runCollector: () => collectorDocument(), terminals: blockedAt(...Object.keys(asks).map((n) => `t${n}`)) });
  const queue = cache();

  for (const [n, { expect }] of Object.entries(asks)) {
    const item = menuItem(queue, askIdOf(Number(n)));
    assert.ok(item, `ask ${n} is listed`);
    assert.deepEqual({ version: item.version, versionUnread: item.versionUnread }, { version: undefined, versionUnread: undefined, ...expect },
      `ask ${n}: ${JSON.stringify(item)}`);
  }
  assert.deepEqual(queue.problems, []);
});

// The hook records a card as the string the job's mark holds, a positive whole number. An ask holding any other card is a
// problem line, so it never stands in for the merge of a like number and takes that merge's controls from it.
test('an ask whose card is not a positive whole number as text is a problem line, and the merge of its repository keeps its controls', async (t) => {
  const cards = { 'a list holding the number': [857], 'a record holding the number': { number: 857 } };
  for (const [why, card] of Object.entries(cards)) {
    const repository = temporaryFolder(t, 'herdr-queue-repo-');
    const { home, cache } = releasedHome(t, [repository]);
    const id = writeAsk(home, 't1', 1, { fields: { repository, card } });
    const merge = { card: 857, title: 'a857', category: 'merge', decisionCard: 'Ship card 857.', visual: 'none', version: 'e'.repeat(64) };

    await refresh({ home, runCollector: () => collectorDocument({ items: [merge] }), terminals: blockedAt('t1') });
    const queue = cache();

    assert.ok(queue.problems.some((problem) => problem.includes(id)), `${why}: a problem line names the ask ${id}: ${JSON.stringify(queue.problems)}`);
    assert.equal(menuItem(queue, id), undefined, `${why}: no waiting menu is listed for it`);
    const tree = (await itemScene(queue.items)).render();
    assert.deepEqual(itemNames(tree, `${repository}#857`), ['Put aside', 'Send'], `${why}: the merge keeps its own controls`);
    assert.deepEqual(decisionCards(tree), ['Ship card 857.'], `${why}: the merge shows its decision card`);
  }
});

test('a corrupt, oversized or foreign ask or answer file is a problem line, never buttons', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const ASK_CAP = 1024 * 1024;
  const ANSWER_CAP = 64 * 1024;
  const askText = (n, fields) => JSON.stringify({
    format: 1, id: askIdOf(n), terminal: `t${n}`, pid: process.pid, worktree: '/jobs/job-857', repository: A, card: '857', kind: 'question',
    toolName: 'AskUserQuestion', questions: [COLOUR], askedAt: MENU_START + n * 1000, ...fields,
  });
  const answer = (n) => colourAnswer(askIdOf(n), 'the green one, please');
  // Each folder by its ask number (at the terminal `t<n>`), with the ask file text, any answer file text, and why it is refused.
  const bad = {
    1: { why: 'ask.json is not JSON', ask: '{"format": 1, "id": ' },
    2: { why: 'ask.json is over the size cap', ask: `${askText(2)}${' '.repeat(ASK_CAP + 1)}` },
    3: { why: 'ask.json names another id than its folder', ask: askText(3, { id: askIdOf(99) }) },
    4: { why: 'ask.json names another terminal than its folder', ask: askText(4, { terminal: 'elsewhere' }) },
    5: { why: 'ask.json is another format', ask: askText(5, { format: 2 }) },
    6: { why: 'answer.json is not JSON', ask: askText(6), answer: '{"format": 1, "askId": ' },
    7: { why: 'answer.json is over the size cap', ask: askText(7), answer: `${JSON.stringify(answer(7))}${' '.repeat(ANSWER_CAP + 1)}` },
    8: { why: 'answer.json names another ask', ask: askText(8), answer: JSON.stringify({ ...answer(8), askId: askIdOf(98) }) },
    9: { why: 'answer.json is another format', ask: askText(9), answer: JSON.stringify({ ...answer(9), format: 2 }) },
  };
  for (const [n, { ask, answer: answerText }] of Object.entries(bad)) {
    const folder = askFolder(home, `t${n}`, askIdOf(Number(n)));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'ask.json'), ask);
    if (answerText !== undefined) writeFileSync(join(folder, 'answer.json'), answerText);
  }

  await refresh({ home, runCollector: () => collectorDocument(), terminals: blockedAt(...Object.keys(bad).map((n) => `t${n}`)) });
  const queue = cache();

  for (const [n, { why }] of Object.entries(bad)) {
    const id = askIdOf(Number(n));
    assert.ok(queue.problems.some((problem) => problem.includes(id)), `${why}: a problem line names the ask ${id}: ${JSON.stringify(queue.problems)}`);
    const item = menuItem(queue, id);
    assert.notEqual(item?.answerable, true, `${why}: no buttons`);
    assert.ok(!['sent', 'delivered'].includes(item?.delivery), `${why}: not read as sent or delivered`);
  }
});

// `answer-menu <terminal> <askId> --answer <json> --home <dir>` writes the answer record its payload holds into that ask's
// folder, only where that exact ask still waits, and prints nothing; every refusal is a `queue: ` line with exit 1.
test("answer-menu writes only the named ask's answer and refuses a changed, answered or no longer waiting ask", (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home } = releasedHome(t, [repository]);
  const answerMenu = (terminalName, id, payload) => spawnSync(process.execPath, [QUEUE, 'answer-menu', terminalName, id, '--answer',
    typeof payload === 'string' ? payload : JSON.stringify(payload), '--home', home], { encoding: 'utf8' });
  // Every file under the asks store with its bytes.
  const tree = () => {
    const root = join(home, 'data', 'fabraik-asks');
    return Object.fromEntries(readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()
      .filter((name) => statSync(join(root, name)).isFile()).map((name) => [name, readFileSync(join(root, name), 'utf8')]));
  };
  const reply = (n, answers) => ({ format: 1, askId: askIdOf(n), by: 'panel', answers });
  const blue = { [COLOUR.question]: { choices: ['Blue'] } };
  const text = (value) => ({ [COLOUR.question]: { text: value } });

  // Two projects run card 5 at once, and their asks share one id: only the named terminal's ask may take the answer.
  const open = writeAsk(home, 't1', 1, { fields: { repository: 'acme/alpha', card: '5', worktree: '/projects/alpha/.claude/worktrees/job-5' } });
  writeAsk(home, 't2', 1, { fields: { repository: 'acme/beta', card: '5', worktree: '/projects/beta/.claude/worktrees/job-5', askedAt: MENU_START + 9000 } });
  // Each refusal by why: the terminal and ask named, and the payload that would otherwise be taken.
  const refusals = {
    'an ask that is not there': { at: 't3', id: askIdOf(90), payload: reply(90, blue) },
    'a payload that names another ask': { at: 't4', id: writeAsk(home, 't4', 4), payload: reply(2, blue) },
    'a payload that is not JSON': { at: 't5', id: writeAsk(home, 't5', 5), payload: '{"format": 1,' },
    // Three-byte characters pass the 64 KiB cap in bytes while the command line stays under Windows' 32,767 characters.
    'a payload over the size cap': { at: 't6', id: writeAsk(home, 't6', 6), payload: `${JSON.stringify(reply(6, blue))}${'€'.repeat(21_846)}` },
    'a choice the ask does not offer': { at: 't7', id: writeAsk(home, 't7', 7), payload: reply(7, { [COLOUR.question]: { choices: ['Green'] } }) },
    'two choices for a single-select question': { at: 't8', id: writeAsk(home, 't8', 8), payload: reply(8, { [COLOUR.question]: { choices: ['Red', 'Blue'] } }) },
    'a question left out': { at: 't9', id: writeAsk(home, 't9', 9, { fields: { questions: [COLOUR, LETTERS] } }), payload: reply(9, blue) },
    'a key the record may not hold': { at: 't10', id: writeAsk(home, 't10', 10), payload: { ...reply(10, blue), choice: 'Blue' } },
    'text over 500 characters': { at: 't11', id: writeAsk(home, 't11', 11), payload: reply(11, text('x'.repeat(501))) },
    'text that looks like a credential': { at: 't12', id: writeAsk(home, 't12', 12), payload: reply(12, text('use ghp_abcdefghijklmnopqrstuvwxyz0123456789')) },
    'an ask that already holds an answer': { at: 't13', id: writeAsk(home, 't13', 13, { files: { answer: 'an earlier answer, kept as it is' } }), payload: reply(13, blue) },
    'an ask whose hook already took an answer': { at: 't14', id: writeAsk(home, 't14', 14, { files: { taken: TAKEN } }), payload: reply(14, blue) },
    'an ask that has ended': { at: 't15', id: writeAsk(home, 't15', 15, { files: { end: TAB } }), payload: reply(15, blue) },
    'an ask whose hook is gone': { at: 't16', id: writeAsk(home, 't16', 16, { fields: { pid: GONE_PID } }), payload: reply(16, blue) },
    'an ask a newer ask of its terminal has superseded': { at: 't17', id: writeAsk(home, 't17', 17), payload: reply(17, blue), newer: writeAsk(home, 't17', 18) },
    'an ask a newer bare record of its terminal has superseded': { at: 't21', id: writeAsk(home, 't21', 21), payload: reply(21, blue), newer: writeBareAsk(home, 't21', 22) },
    'an ask whose file names another id': { at: 't19', id: writeAsk(home, 't19', 19, { fields: { id: askIdOf(97) } }), payload: reply(19, blue) },
    'an ask whose file is corrupt': { at: 't20', id: writeAsk(home, 't20', 20, { files: {} }), payload: reply(20, blue) },
  };
  writeFileSync(join(askFolder(home, 't20', askIdOf(20)), 'ask.json'), '{"format": 1, "id": ');

  for (const [why, { at, id, payload }] of Object.entries(refusals)) {
    const before = tree();
    const result = answerMenu(at, id, payload);
    assert.equal(result.status, 1, `${why}: exits 1, stderr: ${result.stderr}`);
    assert.match(result.stderr, /^queue: /, `${why}: stderr is a queue refusal`);
    if (why === 'a payload over the size cap') assert.match(result.stderr, /the answer is over 65536 bytes/, `${why}: stderr names why`);
    if (why === 'an ask a newer bare record of its terminal has superseded') assert.match(result.stderr, /a newer ask of the job has replaced it/, `${why}: stderr names why`);
    assert.equal(result.stdout, '', `${why}: prints nothing`);
    assert.deepEqual(tree(), before, `${why}: writes nothing`);
  }

  const before = tree();
  const payload = reply(1, blue);
  const taken = answerMenu('t1', open, payload);
  assert.equal(taken.status, 0, taken.stderr);
  assert.equal(taken.stdout, '');
  assert.deepEqual(JSON.parse(readFileSync(join(askFolder(home, 't1', open), 'answer.json'), 'utf8')), payload);
  const after = tree();
  assert.deepEqual(Object.keys(after).filter((name) => !Object.hasOwn(before, name)), [join('t1', open, 'answer.json')],
    'only the named ask gains a file, and no staging file is left');
  assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([name]) => Object.hasOwn(before, name))), before, 'no file already there changes');

  const again = answerMenu('t1', open, payload);
  assert.equal(again.status, 1, 'a second answer to the same ask is refused');
  assert.deepEqual(tree(), after);
});

test("waiting-menu prints a terminal's one waiting ask and refuses loudly where none can be answered", (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const waitingMenu = (...args) => spawnSync(process.execPath, [QUEUE, 'waiting-menu', ...args], { encoding: 'utf8' });
  // Every file under the asks store with its bytes.
  const tree = () => {
    const root = join(home, 'data', 'fabraik-asks');
    return Object.fromEntries(readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()
      .filter((name) => statSync(join(root, name)).isFile()).map((name) => [name, readFileSync(join(root, name), 'utf8')]));
  };
  const corrupt = (terminalName, n) => writeFileSync(join(askFolder(home, terminalName, askIdOf(n)), 'ask.json'), '{"format": 1,');

  writeAsk(home, 't1', 1, { files: { end: TAB } });
  writeAsk(home, 't1', 3, { files: {} });
  corrupt('t1', 3);
  writeAsk(home, 't1', 2);
  writeAsk(home, 't2', 1, { fields: PERMISSION });
  /** @type {Record<string, { phrase: string, clear: boolean, make?: () => unknown }>} */
  const refusals = {
    t3: { phrase: 'has asked nothing', clear: true },
    t4: { phrase: 'no ask of the job can be read', clear: false, make: () => { writeAsk(home, 't4', 1, { files: {} }); corrupt('t4', 1); } },
    t5: { phrase: 'already answered or ended', clear: false, make: () => writeAsk(home, 't5', 1, { files: { answer: colourAnswer(askIdOf(1), 'Blue') } }) },
    t6: { phrase: 'already answered or ended', clear: false, make: () => writeAsk(home, 't6', 1, { files: { taken: TAKEN } }) },
    t7: { phrase: 'already answered or ended', clear: false, make: () => writeAsk(home, 't7', 1, { files: { end: TAB } }) },
    t8: { phrase: 'its hook has ended', clear: true, make: () => writeAsk(home, 't8', 1, { fields: { pid: GONE_PID } }) },
    t9: { phrase: '2 asks of the job wait at once', clear: false, make: () => { writeAsk(home, 't9', 1); writeAsk(home, 't9', 2); } },
    // A newer record the hook counts as an ask replaces the waiting one, whatever else it lacks.
    t10: {
      phrase: 'a newer ask of the job has replaced it',
      clear: false,
      make: () => {
        writeAsk(home, 't10', 1);
        writeBareAsk(home, 't10', 2);
      },
    },
    // A permission ask that records no visible tool or input cannot be printed or answered.
    t11: {
      phrase: 'holds no tool or input',
      clear: false,
      make: () => writeAsk(home, 't11', 1, { fields: { ...PERMISSION, toolName: undefined } }),
    },
    t14: {
      phrase: 'holds no tool or input',
      clear: false,
      make: () => writeAsk(home, 't14', 1, { fields: { ...PERMISSION, input: ' ' } }),
    },
    t16: {
      phrase: 'holds no tool or input',
      clear: false,
      make: () => writeAsk(home, 't16', 1, { fields: { ...PERMISSION, toolName: ' ' } }),
    },
    // A newer ask folder that is a directory symbolic link still replaces the waiting ask, as the hook lists it.
    t17: {
      phrase: 'a newer ask of the job has replaced it',
      clear: false,
      make: () => {
        writeAsk(home, 't17', 1);
        const outside = temporaryFolder(t, 'herdr-queue-linked-dir-');
        writeBareAsk(outside, 't17', 2);
        try {
          symlinkSync(askFolder(outside, 't17', askIdOf(2)), askFolder(home, 't17', askIdOf(2)), 'dir');
        } catch (error) {
          // Windows without Developer Mode or administrator rights refuses an unprivileged symlink with EPERM.
          if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
          delete refusals.t17;
        }
      },
    },
    // A newer record the hook reads through a symbolic link still replaces the waiting ask.
    t15: {
      phrase: 'a newer ask of the job has replaced it',
      clear: false,
      make: () => {
        writeAsk(home, 't15', 1);
        const outside = temporaryFolder(t, 'herdr-queue-linked-');
        writeBareAsk(outside, 't15', 2);
        const target = join(askFolder(outside, 't15', askIdOf(2)), 'ask.json');
        const folder = askFolder(home, 't15', askIdOf(2));
        mkdirSync(folder, { recursive: true });
        try {
          symlinkSync(target, join(folder, 'ask.json'), 'file');
        } catch (error) {
          // Windows without Developer Mode or administrator rights refuses an unprivileged file symlink with EPERM.
          if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
          rmSync(join(home, 'data', 'fabraik-asks', 't15'), { recursive: true });
          delete refusals.t15;
        }
      },
    },
  };
  for (const { make } of Object.values(refusals)) make?.();
  writeAsk(home, 't12', 1, { fields: { askedAt: MENU_START + 1000 }, files: { end: TAB } });
  writeAsk(home, 't12', 2, { fields: { askedAt: MENU_START + 1000 } });
  writeAsk(home, 't13', 1, { fields: { kind: 'plan', toolName: 'ExitPlanMode', plan: 'Build it.', questions: undefined } });

  const first = waitingMenu('t1', '--home', home);
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), {
    terminal: 't1', askId: askIdOf(2), card: '857', kind: 'question', toolName: 'AskUserQuestion', askedAt: MENU_START + 2000, questions: [COLOUR],
  }, 'the newest readable ask that waits, with its questions');
  const permission = waitingMenu('t2', '--home', home);
  assert.equal(permission.status, 0, permission.stderr);
  assert.deepEqual(JSON.parse(permission.stdout), {
    terminal: 't2', askId: askIdOf(1), card: '857', kind: 'permission', toolName: 'Bash', askedAt: MENU_START + 1000, input: 'npm test', whole: true,
  }, 'a permission ask prints its input and whole, and no questions');
  const tied = waitingMenu('t12', '--home', home);
  assert.equal(tied.status, 0, tied.stderr);
  assert.equal(JSON.parse(tied.stdout).askId, askIdOf(2), 'of asks asked at the same time, the one that still waits');
  const plan = waitingMenu('t13', '--home', home);
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout), {
    terminal: 't13', askId: askIdOf(1), card: '857', kind: 'plan', toolName: 'ExitPlanMode', askedAt: MENU_START + 1000, plan: 'Build it.',
  }, 'a plan ask prints its plan and no questions');

  // A refusal ends with this clause exactly where the terminal's ask store is clear, so the job waits on nothing the relay can
  // answer and the owner's words may be typed into it. Every entry's mismatch is collected, and the test fails once listing them.
  const CLEAR = '; the relay allows typing into the job';
  const mismatches = [];
  const judge = (label, message, clear) => {
    if (message.endsWith(CLEAR) !== clear) mismatches.push(`${label}: ${clear ? 'misses' : 'carries'} the clause: ${message}`);
  };
  // The refusal of an in-process lookup, judged for the clause.
  const judgeIn = (label, args, clear) => {
    let message;
    try {
      waitingMenuIn({ home, ...args });
    } catch (error) {
      message = /** @type {Error} */ (error).message;
    }
    if (message === undefined) mismatches.push(`${label}: did not refuse`);
    else judge(label, message, clear);
  };

  for (const [at, { phrase, clear }] of Object.entries(refusals)) {
    const before = tree();
    const result = waitingMenu(at, '--home', home);
    assert.equal(result.status, 1, `${at}: exits 1, stderr: ${result.stderr}`);
    assert.match(result.stderr, /^queue: /, `${at}: stderr is a queue refusal`);
    assert.ok(result.stderr.includes(phrase), `${at}: stderr names why: ${result.stderr}`);
    assert.equal(result.stdout, '', `${at}: prints nothing`);
    assert.deepEqual(tree(), before, `${at}: writes nothing`);
    judge(at, result.stderr.replace(/\n$/, ''), clear);
  }

  // Each of these holds a take or an end, or has a hook that is gone, so the clause depends on the ask store alone.
  const T = MENU_START;
  const setTime = (terminalName, n, file, ms) => utimesSync(join(askFolder(home, terminalName, askIdOf(n)), file), ms / 1000, ms / 1000);
  const goneWith = (files, fields = {}) => ({ fields: { pid: GONE_PID, ...fields }, files });
  const blue = (n) => colourAnswer(askIdOf(n), 'Blue');
  const PLAN = { kind: 'plan', toolName: 'ExitPlanMode', plan: 'Build it.', questions: undefined };

  writeAsk(home, 't18', 1, goneWith({ answer: blue(1) }));
  judgeIn('t18', { terminal: 't18' }, true);

  writeAsk(home, 't19', 1, { fields: PERMISSION, files: { answer: permissionAnswer(askIdOf(1)), taken: TAKEN } });
  setTime('t19', 1, 'taken.json', Date.now() - 60_000);
  writeAsk(home, 't19', 2, { fields: { pid: GONE_PID } });
  judgeIn('t19', { terminal: 't19' }, false);

  writeAsk(home, 't21', 1, goneWith({ answer: permissionAnswer(askIdOf(1)), taken: TAKEN, end: DELIVERED }, PERMISSION));
  setTime('t21', 1, 'taken.json', T);
  judgeIn('t21 at T + 9_999', { terminal: 't21', now: () => T + 9_999 }, false);
  judgeIn('t21 at T + 10_000', { terminal: 't21', now: () => T + 10_000 }, true);

  writeAsk(home, 't23', 1, goneWith({ answer: blue(1), taken: TAKEN, end: DELIVERED }));
  setTime('t23', 1, 'taken.json', T);
  judgeIn('t23', { terminal: 't23', now: () => T }, true);

  writeAsk(home, 't24', 1, goneWith({ answer: { format: 1, askId: askIdOf(1), by: 'panel', choice: 'Keep planning' }, taken: TAKEN }, PLAN));
  setTime('t24', 1, 'taken.json', T);
  judgeIn('t24 at T + 9_999', { terminal: 't24', now: () => T + 9_999 }, false);

  writeAsk(home, 't25', 1, goneWith({ answer: blue(1), taken: TAKEN, end: {} }));
  setTime('t25', 1, 'taken.json', T);
  judgeIn('t25', { terminal: 't25', now: () => T }, false);

  // A pid Node rejects is not shown gone.
  writeAsk(home, 't26', 1, { fields: { pid: 2147483648 } });
  judgeIn('t26', { terminal: 't26' }, false);

  // A newer ask folder that is a directory link still counts, so a scan that followed it would find the settled ask alone.
  writeAsk(home, 't20', 1, goneWith({ end: TAB }));
  const linkedOutside = temporaryFolder(t, 'herdr-queue-linked-dir-');
  writeAsk(linkedOutside, 't20', 2, { fields: { pid: GONE_PID } });
  // A taken.json that is a dangling link is no regular file, so the take counts as in flight.
  writeAsk(home, 't22', 1, goneWith({ answer: permissionAnswer(askIdOf(1)), end: TAB }, PERMISSION));
  try {
    symlinkSync(askFolder(linkedOutside, 't20', askIdOf(2)), askFolder(home, 't20', askIdOf(2)), 'dir');
    judgeIn('t20', { terminal: 't20' }, false);
    symlinkSync(join(linkedOutside, 'missing'), join(askFolder(home, 't22', askIdOf(1)), 'taken.json'), 'file');
    judgeIn('t22', { terminal: 't22' }, false);
  } catch (error) {
    // Windows without Developer Mode or administrator rights refuses an unprivileged symlink with EPERM.
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
  }

  assert.deepEqual(mismatches, [], 'the clause ends exactly the refusals of a clear ask store');

  for (const shape of [['--home', home], ['a/b', '--home', home], ['t1', 'x', '--home', home], ['--unknown', '--home', home]]) {
    const refused = waitingMenu(...shape);
    assert.deepEqual({ status: refused.status, stderr: refused.stderr }, { status: 2, stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
});

test('1126 the native fallback trusts only the matching Codex handoff', (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const id = askIdOf(1);
  const fields = {
    role: 'job', worktree: join(A, 'job-857'), toolName: 'request_user_input', terminalPid: 2401,
    terminalCreatedMs: MENU_START - 1000, deadline: MENU_START + 60_000,
    questions: [{ ...COLOUR, id: 'colour' }],
  };
  const answer = { format: 1, askId: id, by: 'panel', answers: { colour: { choices: ['Blue'] } } };
  const end = { reason: 'sent-to-codex', via: 'panel' };
  const cases = [
    { name: 'panel' },
    { name: 'coordinator', answer: { ...answer, by: 'coordinator' }, end: { ...end, via: 'coordinator' } },
    { name: 'different source', end: { ...end, via: 'coordinator' } },
    { name: 'missing answer', missingAnswer: true },
    { name: 'another ask', answer: { ...answer, askId: askIdOf(2) } },
    { name: 'multiply linked answer', linkedAnswer: true },
    { name: 'live waiter', pid: process.pid },
  ];
  const observed = {};
  const at = TAKEN.takenAt;
  for (const [index, scenario] of cases.entries()) {
    const terminal = 't' + (index + 1);
    writeAsk(home, terminal, 1, {
      fields: { ...fields, pid: scenario.pid ?? GONE_PID },
      files: { ...(!scenario.missingAnswer && { answer: scenario.answer ?? answer }), taken: TAKEN, end: scenario.end ?? end },
    });
    const folder = askFolder(home, terminal, id);
    if (scenario.linkedAnswer) linkSync(join(folder, 'answer.json'), join(folder, 'staged-answer.json'));
    utimesSync(join(folder, 'taken.json'), at / 1000, at / 1000);
    assert.throws(() => waitingMenuIn({ home, terminal, now: () => at }), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /already answered or ended/);
      observed[scenario.name] = error.message.endsWith('; the relay allows typing into the job');
      return true;
    }, scenario.name);
  }
  assert.deepEqual(observed, {
    panel: true,
    coordinator: true,
    'different source': false,
    'missing answer': false,
    'another ask': false,
    'multiply linked answer': false,
    'live waiter': false,
  });
});

test('no panel or queue path writes input to a job terminal', {
  skip: process.platform === 'win32' && 'the stand-in commands are shell scripts',
}, async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), `process.stdout.write(${JSON.stringify(JSON.stringify(collectorDocument()))});\n`);
  const { home } = releasedHome(t, [repository]);
  const open = writeAsk(home, 't1', 1);
  // Stand-ins for the commands that reach a terminal, each recording its arguments.
  const bin = temporaryFolder(t, 'herdr-queue-bin-');
  const record = join(bin, 'calls');
  for (const program of ['hc', 'herdr-app']) {
    writeFileSync(join(bin, program), `#!/bin/sh\n{ printf '${program}'; printf ' %s' "$@"; printf '\\n'; } >> '${record}'\n`, { mode: 0o755 });
  }
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', env });

  const refreshed = queue('refresh', blockedAt('t1'));
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const answered = queue('answer-menu', 't1', open, '--answer', JSON.stringify({ format: 1, askId: open, by: 'panel', answers: { [COLOUR.question]: { choices: ['Blue'] } } }));
  assert.equal(answered.status, 0, answered.stderr);
  assert.ok(existsSync(join(askFolder(home, 't1', open), 'answer.json')), 'the answer is a file the job hook reads');
  const calls = existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean) : [];
  for (const call of calls) assert.doesNotMatch(call, /\b(send|keys|interrupt|put|paste|type)\b/, `a queue path reached a terminal: ${call}`);

  // The panel runs only the queue script and no Herdr action that sends input. The queue reads a live terminal, a Codex
  // answer's or Chief's, only through one shell-free hc get, with all other terminal program references refused. Parsing both files
  // lets the check inspect each Herdr exec or run call and program literal regardless of its quotes or spacing.
  // The parser is a development package, which an installed copy may lack: there this check skips and the rest still runs.
  let espree;
  try {
    espree = await import('espree');
  } catch {
    t.skip('espree is not installed, so the source structure check cannot run here');
    return;
  }
  const parsed = (name) => espree.parse(readFileSync(join(dirname(QUEUE), name), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', loc: true });
  const panel = parsed('main.js');
  const aggregator = parsed('queue.mjs');
  const imports = (tree, from) => tree.body.filter((node) => node.type === 'ImportDeclaration' && from.includes(node.source.value)).flatMap((node) => node.specifiers);
  const herdr = imports(panel, ['herdr']);
  assert.ok(herdr.length > 0 && herdr.every((specifier) => specifier.type === 'ImportSpecifier'), 'the panel imports Herdr by name');
  for (const { imported } of herdr) assert.doesNotMatch(imported.name, /send|input|key|paste|type|write/i, `the panel imports Herdr's ${imported.name}`);
  const local = (name) => herdr.find((specifier) => specifier.imported.name === name)?.local.name;
  const firstArguments = (name) => [...syntaxNodes(panel)]
    .filter((node) => node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === local(name))
    .map((node) => fixedText(node.arguments[0]));
  assert.deepEqual([...new Set(firstArguments('exec'))], ['node'], 'the panel execs only node');
  // The panel may run no Herdr action at all; the exec check above proves the call search finds calls.
  for (const action of firstArguments('run')) {
    assert.equal(typeof action, 'string', 'every Herdr action the panel runs is a fixed name');
    assert.doesNotMatch(action, /send|input|key|paste|type|text/, `the panel runs ${action}`);
  }
  assert.deepEqual(imports(panel, ['child_process', 'node:child_process']), [], 'the panel starts no process of its own');
  const childProcesses = imports(aggregator, ['child_process', 'node:child_process']);
  for (const { imported } of childProcesses) {
    assert.ok(['execFile', 'execFileSync'].includes(imported.name), `queue.mjs starts processes only without a shell, not by ${imported.name}`);
  }
  const execFileSync = childProcesses.find(({ imported }) => imported.name === 'execFileSync')?.local.name;
  const terminalReads = [...syntaxNodes(aggregator)].filter((node) => node.type === 'CallExpression'
    && node.callee.type === 'Identifier' && node.callee.name === execFileSync && fixedText(node.arguments[0]) === 'hc');
  assert.equal(terminalReads.length, 1, 'the queue has one bounded terminal read');
  const [program, argv, options] = terminalReads[0].arguments;
  assert.equal(terminalReads[0].arguments.length, 3);
  assert.equal(program.type, 'Literal');
  assert.equal(argv.type, 'ArrayExpression');
  assert.equal(argv.elements.length, 3);
  const [verb, terminal, format] = argv.elements;
  assert.equal(fixedText(verb), 'get');
  assert.equal(terminal?.type === 'Identifier' && terminal.name, 'address', 'the read takes one terminal address and nothing else');
  assert.equal(fixedText(format), '--json');
  assert.equal(options.type, 'ObjectExpression');
  assert.ok(options.properties.every((property) => property.type === 'Property' && !property.computed
    && (property.key.type === 'Identifier' ? property.key.name : fixedText(property.key)) !== 'shell'),
  'the terminal read uses a fixed options object without a shell');
  for (const [file, tree] of [['main.js', panel], ['queue.mjs', aggregator]]) {
    for (const node of syntaxNodes(tree)) {
      if (node === program) continue;
      const text = node.type === 'Literal' ? node.value : node.type === 'TemplateElement' ? node.value.cooked : null;
      if (typeof text === 'string') assert.doesNotMatch(text, /(^|[\\/])(hc|herdr-app)(\s|$)/, `${file} line ${node.loc.start.line} names a terminal program`);
    }
  }
});

// Every syntax node under `node`, `node` included, in source order.
function* syntaxNodes(node) {
  yield node;
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child !== null && typeof child === 'object' && typeof child.type === 'string') yield* syntaxNodes(child);
    }
  }
}

// The string `node` holds whatever its quotes: a string literal, or a template without substitutions; null where it is computed.
const fixedText = (node) => (node?.type === 'Literal' && typeof node.value === 'string' ? node.value
  : node?.type === 'TemplateLiteral' && node.expressions.length === 0 ? node.quasis[0].value.cooked : null);

// `answer-menu` repeats the hook's answer checks, because the queue runs outside any repository. The same answers go to both and
// each must give the same verdict: the wrong shapes are the owner-menu test's, the valid ones a multi-question answer whose second
// question is multi-select and an answer whose text is at the 500 character limit. A permission prompt takes an allow only where
// the panel showed its call whole: an uncut Bash command is, a Write call is not; each side reads the same call, the hook as
// Claude Code gives it and the queue as the hook records it.
test('answer-menu accepts and refuses exactly the answers the owner-menu hook accepts and refuses', async (t) => {
  const queueHome = temporaryFolder(t, 'herdr-queue-parity-');
  const hookHome = temporaryFolder(t, 'herdr-hook-parity-');
  const questions = [COLOUR, LETTERS];
  const valid = { [COLOUR.question]: { choices: ['Red'] }, [LETTERS.question]: { choices: ['A', 'C'], text: 'also D' } };
  const record = (id, answers = valid, askId = id) => ({ format: 1, askId, by: 'panel', answers });
  const colour = (id, entry) => record(id, { ...valid, [COLOUR.question]: entry });
  const QUESTIONS = { call: { tool_name: 'AskUserQuestion', tool_input: { questions } }, ask: { questions } };
  const BASH = { call: { tool_name: 'Bash', tool_input: { command: 'npm test' } }, ask: PERMISSION };
  const WRITE = {
    call: { tool_name: 'Write', tool_input: { file_path: '/jobs/job-857/notes.txt', content: 'notes' } },
    ask: { ...PERMISSION, toolName: 'Write', input: '/jobs/job-857/notes.txt', whole: false },
  };
  const answers = {
    'an allow on a permission call shown whole': { accepted: true, on: BASH, make: permissionAnswer },
    'an allow on a permission call not shown whole': { on: WRITE, make: permissionAnswer },
    'a valid multi-question answer': { accepted: true, make: (id) => record(id) },
    'text of exactly 500 characters': { accepted: true, make: (id) => colour(id, { text: 'x'.repeat(500) }) },
    'a wrong askId': { make: (id) => record(id, valid, '0'.repeat(32)) },
    'a label not offered': { make: (id) => colour(id, { choices: ['Green'] }) },
    'two choices for a single-select question': { make: (id) => colour(id, { choices: ['Red', 'Blue'] }) },
    'a missing question': { make: (id) => record(id, { [LETTERS.question]: { choices: ['B'] } }) },
    'an extra key': { make: (id) => record(id, { ...valid, 'Which shape?': { choices: ['Square'] } }) },
    'text over 500 characters': { make: (id) => colour(id, { text: 'x'.repeat(501) }) },
    'text holding a credential': { make: (id) => colour(id, { text: 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789' }) },
  };

  // The verdict of the hook: it takes an answer file written at its first look, or sets it aside and waits, and the second look
  // ends it as if the job's tab had answered.
  let clock = MENU_START;
  const hookVerdict = async (make, on) => {
    const store = join(hookHome, 'data', 'fabraik-asks', 't1');
    const before = new Set(existsSync(store) ? readdirSync(store) : []);
    let looks = 0;
    const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: hookHome, ...on.call }, {
      env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hookHome },
      git: () => { throw new Error('the parity folder is no checkout'); },
      hc: async () => ({ code: 0, stdout: JSON.stringify({ status: { state: 'blocked' } }), stderr: '' }),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        looks += 1;
        assert.ok(looks <= 2, 'the hook looked a third time');
        const id = readdirSync(store).find((name) => !before.has(name));
        assert.ok(id, 'the hook made its ask');
        if (looks === 1) writeFileSync(join(store, id, 'answer.json'), JSON.stringify(make(id)));
        else writeFileSync(join(store, id, 'end.json'), `${JSON.stringify(TAB)}\n`);
      },
    });
    return result === undefined ? 'refused' : 'accepted';
  };
  const queueVerdict = (make, on, n) => {
    const id = writeAsk(queueHome, `p${n}`, n, { fields: on.ask });
    const result = spawnSync(process.execPath, [QUEUE, 'answer-menu', `p${n}`, id, '--answer', JSON.stringify(make(id)), '--home', queueHome], { encoding: 'utf8' });
    if (result.status === 0) return 'accepted';
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^queue: /);
    return 'refused';
  };

  const expected = Object.values(answers).map(({ accepted }) => (accepted ? 'accepted' : 'refused'));
  const hook = [];
  for (const { make, on = QUESTIONS } of Object.values(answers)) hook.push(await hookVerdict(make, on));
  const queue = Object.values(answers).map(({ make, on = QUESTIONS }, index) => queueVerdict(make, on, index + 1));
  assert.deepEqual(hook, expected, 'the hook gives the verdicts the plan states');
  assert.deepEqual(queue, hook, `answer-menu and the hook differ over ${Object.keys(answers).join(' | ')}`);
});

test('1126 the queue answers a cardless Claude Coordinator question without delivery controls', async (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const repository = join('/', 'repos', 'palette');
  const question = {
    question: 'Which colour do you pick?', header: 'Colour', multiSelect: false,
    options: [{ label: 'Blue', description: 'The cool one' }, { label: 'Yes, deliver', description: 'Use these words as an answer' }],
  };
  const coordinator = {
    role: 'coordinator', repository, worktree: repository, card: undefined, terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000,
    questions: [question],
  };
  const id = writeAsk(home, 't1', 1, { fields: coordinator });
  const run = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const invalid = [
    { role: 'job' },
    { kind: 'permission', toolName: 'Bash', input: 'npm test', whole: true },
    { kind: 'plan', toolName: 'ExitPlanMode', plan: 'Ship it.' },
    { toolName: 'Bash' },
    { card: '5' },
    { version: DELIVER_VERSION },
    { versionUnread: 'a version read failed' },
    { terminalPid: 0 },
    { terminalCreatedMs: '1794999999000' },
  ].map((fields, index) => {
    const number = index + 2;
    const at = 't' + number;
    return { at, id: writeAsk(home, at, number, { fields: { ...coordinator, ...fields } }) };
  });
  const listed = run('menus', blockedAt('t1', ...invalid.map(({ at }) => at)));
  assert.equal(listed.status, 0, listed.stderr);
  const menus = JSON.parse(listed.stdout);
  const item = menuItem(menus, id);
  assert.ok(item, 'the queue lists the valid cardless Coordinator ask: ' + menus.problems.join(' | '));
  assert.deepEqual({ role: item.role, repository: item.repository, kind: item.kind, toolName: item.toolName, answerable: item.answerable },
    { role: 'coordinator', repository, kind: 'question', toolName: 'AskUserQuestion', answerable: true });
  for (const field of ['card', 'version', 'versionUnread']) assert.ok(!Object.hasOwn(item, field), field);

  const answer = (askId) => ({ format: 1, askId, by: 'panel', answers: { 'Which colour do you pick?': { choices: ['Blue'] } } });
  for (const { at, id: invalidId } of invalid) {
    assert.equal(menuItem(menus, invalidId), undefined, invalidId);
    assert.ok(menus.problems.some((line) => line.startsWith('Waiting menu ' + at + '/' + invalidId + ':')), invalidId);
    const refused = run('answer-menu', at, invalidId, '--answer', JSON.stringify(answer(invalidId)));
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /no such waiting ask/);
    assert.ok(!existsSync(join(askFolder(home, at, invalidId), 'answer.json')), invalidId);
  }

  const merge = queueItem('merge', 5, { repository, decisionCard: 'Ship card 5.' });
  const host = await itemScene([merge, item], (_program, args) => {
    if (args[1] !== 'answer-menu') return OK;
    const result = run(...args.slice(1, -2));
    return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  });
  // The merge's controls as the pane draws them once it is selected, then the question's.
  await selectCard(host, merge.key);
  const mergeTree = host.render();
  await selectCard(host, item.key);
  const tree = host.render();
  const card = cardOf(tree, item.key);
  assert.match(textOf(card), /\bpalette\b/);
  assert.match(textOf(card), /\bCoordinator\b/);
  assert.match(textOf(card), /Which colour do you pick\?/);
  assert.deepEqual(decisionCards(card), []);
  assert.ok(itemNames(mergeTree, merge.key).includes('Put aside'), 'the merge still has its own controls');
  assert.equal(nodesOf(card, 'input').length, 1);
  for (const choice of ['Blue', 'Yes, deliver']) {
    const accessible = labelOf(buttonOf(tree, item.key, choice));
    assert.match(accessible, /\bCoordinator\b/);
    assert.doesNotMatch(accessible, /\bcard\b/i);
  }

  await host.click(buttonOf(tree, item.key, 'Blue'));
  assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'answer-menu'), [queueCall('answer-menu', 't1', id, '--answer', JSON.stringify(answer(id)))]);
  assert.deepEqual(JSON.parse(readFileSync(join(askFolder(home, 't1', id), 'answer.json'), 'utf8')), answer(id));
  assert.deepEqual(itemButtons(host.render(), item.key), [], 'the question no longer offers answer controls');
});

function codexAnswerCommand(t, home) {
  const env = { ...process.env };
  const commandCanReadTerminal = process.platform !== 'win32';
  const terminalFile = join(home, 'terminal.json');
  const showTerminal = (record) => writeFileSync(terminalFile, JSON.stringify(record));
  const chiefFile = join(home, 'chief-terminal.json');
  const showChief = (record) => writeFileSync(chiefFile, JSON.stringify(record));
  showChief(CHIEF_TERMINAL);
  if (commandCanReadTerminal) {
    const bin = temporaryFolder(t, 'herdr-queue-bin-');
    const files = { t1: terminalFile, t3: chiefFile };
    const executable = [
      '#!' + process.execPath,
      'const files = ' + JSON.stringify(files) + ';',
      'const [verb, address, flag, ...extra] = process.argv.slice(2);',
      "if (verb !== 'get' || !Object.hasOwn(files, address) || flag !== '--json' || extra.length > 0) process.exit(2);",
      'process.stdout.write(require("node:fs").readFileSync(files[address]));',
    ].join('\n');
    writeFileSync(join(bin, 'hc'), executable, { mode: 0o755 });
    env.PATH = bin + delimiter + (env.PATH ?? '');
  }
  const run = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', env });
  return { commandCanReadTerminal, showTerminal, showChief, run, env };
}

// The home's Chief terminal `t3` as the stand-in hc serves it: live, its process this test's parent and its foreground
// runtime this test, so a queue command this test spawns descends from Chief's foreground process.
const CHIEF_TERMINAL = { state: 'live', created_ms: 1_794_999_999_000, pid: process.ppid, foreground: { pid: process.pid, name: 'node' } };

// Expectations from card #368's plan, slice 1 and decisions 3, 5 and 6: the record and audit files, the printed shapes
// and the frozen messages. The process start is the kernel's Linux proc stat field 22, read here.
// new behaviour
test("ANTI-REGRESSION: Chief delegation is off until the owner opens a window bound to Chief's running process, and off again once it expires, is turned off or cannot be read", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = temporaryHome(t);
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
    'a linked folder': () => {
      const real = join(home, 'queue-real');
      mkdirSync(real);
      writeFileSync(join(real, 'delegation.json'), JSON.stringify(onRecord));
      rmSync(state, { recursive: true });
      symlinkSync(real, state);
    },
  };
  for (const [name, make] of Object.entries(corrupt)) {
    make();
    assert.match(refused(run('delegate', 'status')), unreadable, name);
  }
});

// --- Chief delegation: the Chief answer path ---
//
// Expectations from card #368's plan, slice 2, its decisions 1 to 7 and its threat boundary: the three Class-B templates, the
// Chief answer record, the audit lines and the frozen messages. In process, the relay reads Chief's terminal and processes
// through its `readTerminal` and `readProcess` seams and the hook runs on a fake clock; the CLI cases read Linux /proc.

const CHIEF = { address: 't3', createdMs: CHIEF_TERMINAL.created_ms, pid: 4242, start: '777' };
const CHIEF_WINDOW = 'c4'.repeat(16);
const HOUR_MS = 60 * 60 * 1000;
const QUEUE_BUSY = 'the queue is busy: another refresh or Clear held its write lock for 2 s';
const CALLER_NOT_CHIEF = "only the delegation window's Chief terminal answers as chief";
const CHIEF_PROCESS_GONE = 'the Chief process that opened the window is no longer running in its terminal';
const CHIEF_TERMINAL_CHANGED = "Chief's terminal is not the one the window was opened with";
const EXTRA_PASS_SPENT = "the job's one extra pass is spent";
// The queue's exports, looked up when a test calls one, so a test of one the queue does not export fails on its own assertion.
const queueExports = /** @type {Record<string, (options: object) => unknown>} */ (/** @type {unknown} */ (queueModule));

const chiefQuestion = (header, labels, question = `${header}: which way does the job go?`) => ({
  question, header, multiSelect: false, options: labels.map((label) => ({ label, description: `The job goes with ${label}` })),
});
const EXTRA_PASS = chiefQuestion('B extra pass', ['Run one more pass', 'Park the card']);
const SIMPLIFY = chiefQuestion('B simplify', ['Remove as proposed', 'Park the card']);
const TRADE_OFF = chiefQuestion('B trade-off', ['Option A', 'Option B']);
const choose = (q, label) => ({ answers: { [q.question]: { choices: [label] } } });
const chiefRecord = (askId, body, window = CHIEF_WINDOW) => ({ format: 1, askId, by: 'chief', window, ...body });
const chiefAllow = (q, label) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest',
  decision: { behavior: 'allow', updatedInput: { questions: [q], answers: { [q.question]: `Chief, under Class-B delegation: ${label}` } } } } });

const chiefAuditFile = (state) => join(state, 'delegation-audit.jsonl');
const chiefAuditText = (state) => (existsSync(chiefAuditFile(state)) ? readFileSync(chiefAuditFile(state), 'utf8') : 'no audit');
const chiefAudit = (state) => readFileSync(chiefAuditFile(state), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const appendChiefAudit = (state, line) => appendFileSync(chiefAuditFile(state), `${JSON.stringify({ format: 1, ...line })}\n`);

// Opens Chief's window in the queue folder `state` by hand, as `delegate on` writes it: from an hour before `now` to eight
// hours after; `fields` override the record.
function openChiefWindow(state, { now = Date.now(), ...fields } = {}) {
  const record = { format: 1, window: CHIEF_WINDOW, state: 'on', chief: CHIEF, openedAt: now - HOUR_MS, until: now + 8 * HOUR_MS, ...fields };
  writeFileSync(join(state, 'delegation.json'), JSON.stringify(record));
  appendChiefAudit(state, { event: 'opened', window: record.window, chief: CHIEF, openedAt: record.openedAt, until: record.until });
  return record;
}

// A queue home, with Chief's window open unless `window` is null; `window` overrides the record.
function chiefHome(t, window = {}) {
  const { home, state } = temporaryHome(t);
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
function relay({ home, terminal = 't1', askId, record, caller = /** @type {string | null} */ ('t3'), chiefTerminal = CHIEF_HC, tree = CHIEF_TREE, seams = {} }) {
  const options = {
    home, terminal, askId, payload: JSON.stringify(record), seams, ...(caller !== null && { caller }),
    readTerminal: (address) => {
      if (address !== CHIEF.address) throw new Error(`the stand-in has no record of terminal ${address}`);
      return chiefTerminal;
    },
    readProcess: (pid) => tree[pid],
  };
  return queueExports.answerMenu(options);
}

// Asserts that relaying `body` from Chief to the ask `at` publishes it as answer.json after its exact `answered` line.
function relaysChief(at, q, label, body = choose(q, label)) {
  const before = chiefAudit(at.state).length;
  const from = Date.now();
  assert.doesNotThrow(() => relay({ home: at.home, terminal: at.terminal, askId: at.id, record: chiefRecord(at.id, body) }),
    `Chief's ${q.header} answer is relayed`);
  const to = Date.now();
  const bytes = readFileSync(join(at.folder, 'answer.json'), 'utf8');
  assert.equal(bytes, `${JSON.stringify(chiefRecord(at.id, body))}\n`);
  const ask = JSON.parse(readFileSync(join(at.folder, 'ask.json'), 'utf8'));
  const lines = chiefAudit(at.state).slice(before);
  const auditedAt = lines[0]?.at;
  assert.deepEqual(lines, [{ format: 1, event: 'answered', window: CHIEF_WINDOW, at: auditedAt, askId: at.id, terminal: at.terminal,
    repository: ask.repository, worktree: ask.worktree, card: ask.card, checkpoint: q.header, label, answer: sha256(bytes) }]);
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
  mkdirSync(state);
  openChiefWindow(state, { now: MENU_START, ...window });
  return { home, state };
}

// Publishes Chief's answer to `ask` in its folder as the relay does: its `answered` line first, then answer.json. `line`
// overrides the line.
function publishChief(state, folder, ask, { record, checkpoint, label, line = {} }) {
  const bytes = `${JSON.stringify(record)}\n`;
  appendChiefAudit(state, { event: 'answered', window: record.window, at: ask.askedAt, askId: ask.id, terminal: ask.terminal,
    repository: ask.repository, worktree: ask.worktree, card: ask.card, checkpoint, label, answer: sha256(bytes), ...line });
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
    env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hook.home },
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

// new behaviour
test("ANTI-REGRESSION: the relay and the job's hook take a Chief answer only for one fixed Class-B checkpoint and leave every Class-A ask waiting", async (t) => {
  for (const [q, label] of /** @type {const} */ ([[EXTRA_PASS, 'Run one more pass'], [SIMPLIFY, 'Remove as proposed'], [TRADE_OFF, 'Option B']])) {
    relaysChief(chiefAsk(chiefHome(t), 't1', 1, { questions: [q] }), q, label);
    const hook = chiefHookHome(t);
    const taken = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [q] } },
      (ask) => ({ record: chiefRecord(ask.id, choose(q, label)), checkpoint: q.header, label }));
    assert.deepEqual(taken.result, chiefAllow(q, label), `the hook takes Chief's ${q.header} answer; set aside: ${taken.setAside}`);
    assert.ok(taken.taken, `the ${q.header} answer is taken`);
  }

  // Each Class-A ask: the fields the relay reads, the call the hook holds and the answer Chief gives.
  const questionCall = (questions) => ({ fields: { questions }, call: { tool_name: 'AskUserQuestion', tool_input: { questions } } });
  const single = (q, body = /** @type {object} */ (choose(q, q.options[0].label))) => ({ ...questionCall([q]), body });
  const passLabels = EXTRA_PASS.options.map(({ label }) => label);
  const credential = 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  const coordinatorRoot = (hook) => join(hook.home, 'coordinator');
  /** @type {Record<string, { fields: object, call: object, body: object, coordinator?: boolean, unread?: boolean }>} */
  const classA = {
    'an Approve purchase checkpoint': single(chiefQuestion('Purchase', ['Approve purchase', 'Park the card'])),
    'an untagged Budget question': single(chiefQuestion('Budget', passLabels)),
    'the header B extra-pass': single(chiefQuestion('B extra-pass', passLabels)),
    'the label Run two more passes': single(chiefQuestion('B extra pass', ['Run two more passes', 'Park the card'])),
    'the label I removed the marker': single(chiefQuestion('B simplify', ['I removed the marker', 'Park the card'])),
    'a Yes, deliver choice': single(chiefQuestion('B trade-off', ['Option A', 'Option B', 'Yes, deliver'])),
    'two questions': { ...questionCall([EXTRA_PASS, TRADE_OFF]),
      body: { answers: { ...choose(EXTRA_PASS, 'Run one more pass').answers, ...choose(TRADE_OFF, 'Option A').answers } } },
    'a multi-select question': single({ ...EXTRA_PASS, multiSelect: true }),
    'a permission ask': { fields: PERMISSION, call: { tool_name: 'Bash', tool_input: { command: 'npm test' } }, body: { choice: 'Allow once' } },
    'a plan ask': { fields: { kind: 'plan', toolName: 'ExitPlanMode', questions: undefined, plan: 'Ship it.' },
      call: { tool_name: 'ExitPlanMode', tool_input: { plan: 'Ship it.' } }, body: { choice: 'Approve plan' } },
    'a Coordinator ask': { ...single(EXTRA_PASS), coordinator: true,
      fields: { role: 'coordinator', repository: A, worktree: A, card: undefined, terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, questions: [EXTRA_PASS] } },
    'free text': single(EXTRA_PASS, { answers: { [EXTRA_PASS.question]: { text: 'Run one more pass' } } }),
    'an unread repository': { ...single(EXTRA_PASS), unread: true,
      fields: { questions: [EXTRA_PASS], repository: undefined, repositoryUnread: 'the job folder is no git checkout' } },
    'a credential in an option description': single({ ...EXTRA_PASS, options: [{ label: 'Run one more pass', description: credential }, EXTRA_PASS.options[1]] }),
    'a terminal control in a question': single({ ...EXTRA_PASS, question: 'Run one more pass?\u001b[2J' }),
  };
  for (const [name, { fields, call, body, coordinator = false, unread = false }] of Object.entries(classA)) {
    // The same ask takes an owner's answer from the queue panel, so only Chief's source and the ask's class refuse Chief's.
    const owner = chiefAsk(chiefHome(t), 't1', 1, fields);
    assert.doesNotThrow(() => relay({ home: owner.home, askId: owner.id, record: { format: 1, askId: owner.id, by: 'panel', ...body }, caller: 't9' }),
      `the panel answers ${name}`);
    const at = chiefAsk(chiefHome(t), 't1', 1, fields);
    refusesUnwritten(at, refusedAtAll(at), () => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, body) }), name);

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
      (ask) => ({ record: chiefRecord(ask.id, body), checkpoint: 'B trade-off', label: 'Option A', line: { card: '857' } }), seams);
    assert.deepEqual({ result: held.result, taken: held.taken, setAside: typeof held.setAside }, { result: undefined, taken: false, setAside: 'string' },
      `the hook sets Chief's answer to ${name} aside and the ask waits`);
  }
});

// new behaviour
test("ANTI-REGRESSION: answer-menu takes a Chief answer only from inside the open window's own Chief process and never relays an owner or Coordinator answer from it", (t) => {
  relaysChief(chiefAsk(chiefHome(t), 't1', 1), EXTRA_PASS, 'Run one more pass');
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
test('ANTI-REGRESSION: a Chief answer is audited before it is published and buys at most one extra pass per job', (t) => {
  const W1 = join('/', 'jobs', 'one', 'job-5');
  const W2 = join('/', 'jobs', 'two', 'job-5');
  const job = { card: '5', worktree: W1 };
  const home = chiefHome(t);
  const first = chiefAsk(home, 't1', 1, job);
  relaysChief(first, EXTRA_PASS, 'Run one more pass');
  const [line] = chiefAudit(home.state).filter(({ event }) => event === 'answered');
  assert.match(line.window, /^[0-9a-f]{32}$/);
  assert.match(line.askId, /^[0-9a-f]{32}$/);
  assert.equal(line.answer, sha256(readFileSync(join(first.folder, 'answer.json'))), 'the audit holds the hash of answer.json');

  const second = chiefAsk(home, 't2', 2, job);
  refusesUnwritten(second, EXTRA_PASS_SPENT, () => relay({ home: home.home, terminal: 't2', askId: second.id, record: chiefRecord(second.id, choose(EXTRA_PASS, 'Run one more pass')) }));
  appendChiefAudit(home.state, { event: 'withdrawn', window: CHIEF_WINDOW, askId: first.id, at: Date.now() });
  relaysChief(chiefAsk(home, 't4', 4, job), EXTRA_PASS, 'Run one more pass');
  relaysChief(chiefAsk(home, 't5', 5, { ...job, worktree: W2 }), EXTRA_PASS, 'Run one more pass');
  relaysChief(chiefAsk(home, 't6', 6, { ...job, questions: [SIMPLIFY] }), SIMPLIFY, 'Remove as proposed');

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
    const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [TRADE_OFF] });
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
    assert.throws(() => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, choose(TRADE_OFF, 'Option A')), seams: { beforeAppend } }),
      { message: refusedAtAll(at) }, name);
    assert.ok(swapped, `the relay swapped the audit for ${name} before its append`);
    assert.equal(readFileSync(unrelated, 'utf8'), 'unrelated bytes\n', `${name}: the other file keeps its bytes`);
    assert.ok(!existsSync(join(at.folder, 'answer.json')), `${name}: no answer is published`);
  }

  // An answer already there is refused before anything is audited.
  const answered = chiefAsk(chiefHome(t), 't1', 1, { questions: [TRADE_OFF] });
  const ownerBytes = `${JSON.stringify({ format: 1, askId: answered.id, by: 'panel', ...choose(TRADE_OFF, 'Option A') })}\n`;
  writeFileSync(join(answered.folder, 'answer.json'), ownerBytes);
  const answeredAudit = chiefAuditText(answered.state);
  assert.throws(() => relay({ home: answered.home, askId: answered.id, record: chiefRecord(answered.id, choose(TRADE_OFF, 'Option B')) }),
    { message: new RegExp(`^t1/${answered.id}: it is already answered`) });
  assert.equal(readFileSync(join(answered.folder, 'answer.json'), 'utf8'), ownerBytes);
  assert.equal(chiefAuditText(answered.state), answeredAudit, 'the refused answer is not audited');

  // An answer published between the audit line and the link withdraws the audited answer and keeps the one there.
  const lost = chiefAsk(chiefHome(t), 't1', 1, { questions: [TRADE_OFF] });
  const before = chiefAudit(lost.state).length;
  let landed = false;
  const beforeLink = () => {
    writeFileSync(join(lost.folder, 'answer.json'), ownerBytes.replace(answered.id, lost.id));
    landed = true;
  };
  const lostRecord = chiefRecord(lost.id, choose(TRADE_OFF, 'Option B'));
  assert.throws(() => relay({ home: lost.home, askId: lost.id, record: lostRecord, seams: { beforeLink } }), { message: `t1/${lost.id}: it is already answered` });
  assert.ok(landed, 'the relay reached its link');
  assert.equal(readFileSync(join(lost.folder, 'answer.json'), 'utf8'), ownerBytes.replace(answered.id, lost.id), 'the answer already there stays');
  const lostLines = chiefAudit(lost.state).slice(before);
  assert.deepEqual(lostLines.map(({ event, window, askId }) => ({ event, window, askId })),
    [{ event: 'answered', window: CHIEF_WINDOW, askId: lost.id }, { event: 'withdrawn', window: CHIEF_WINDOW, askId: lost.id }]);
  assert.equal(lostLines[0].answer, sha256(`${JSON.stringify(lostRecord)}\n`));
  assert.deepEqual(Object.keys(lostLines[1]).sort(), ['askId', 'at', 'event', 'format', 'window']);
});

// new behaviour
test("ANTI-REGRESSION: turning delegation off between the relay's unlocked checks and its lock leaves the ask unanswered", (t) => {
  const at = chiefAsk(chiefHome(t), 't1', 1, { questions: [TRADE_OFF] });
  let off;
  const beforeLock = () => {
    off = spawnSync(process.execPath, [QUEUE, 'delegate', 'off', '--home', at.home], { encoding: 'utf8' });
  };
  assert.throws(() => relay({ home: at.home, askId: at.id, record: chiefRecord(at.id, choose(TRADE_OFF, 'Option A')), seams: { beforeLock } }),
    { message: `t1/${at.id}: delegation is off` });
  assert.equal(off?.status, 0, off?.stderr);
  assert.equal(JSON.parse(readFileSync(join(at.state, 'delegation.json'), 'utf8')).state, 'off');
  assert.ok(!existsSync(join(at.folder, 'answer.json')), 'no answer is published');
  assert.deepEqual(chiefAudit(at.state).map(({ event }) => event), ['opened', 'closed'], 'no answer is audited');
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
  const taken = await hookOnChief(hook, { tool_name: 'AskUserQuestion', tool_input: { questions: [TRADE_OFF] } },
    (ask) => ({ record: chiefRecord(ask.id, choose(TRADE_OFF, 'Option A')), checkpoint: 'B trade-off', label: 'Option A' }), { duringTake });
  assert.deepEqual(taken.result, chiefAllow(TRADE_OFF, 'Option A'), `the hook takes Chief's answer; set aside: ${taken.setAside}`);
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
test("a Chief relay through waiting-menu and answer-menu reaches the job's waiting hook as Chief's answer", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, async (t) => {
  const home = realpathSync(temporaryHome(t).home);
  const { env, run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  const { window } = JSON.parse(opened.stdout);
  // The relay runs as a child of this test's process, which the stand-in hc names as Chief's foreground process.
  const fromChief = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', env: { ...env, HC_TERMINAL_ID: 't3' } });
  const store = join(home, 'data', 'fabraik-asks', 't1');
  let looks = 0;
  let relayed;
  const options = {
    env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: home },
    git: chiefJobGitAtTop, hc: chiefBlockedHc, now: () => Date.now(),
    sleep: async () => {
      looks += 1;
      assert.ok(looks <= 2, 'the hook looked a third time');
      if (looks === 2) {
        writeFileSync(join(store, readdirSync(store)[0], 'end.json'), `${JSON.stringify(TAB)}\n`);
        return;
      }
      const waiting = fromChief('waiting-menu', 't1');
      assert.equal(waiting.status, 0, waiting.stderr);
      const { askId } = JSON.parse(waiting.stdout);
      relayed = fromChief('answer-menu', 't1', askId, '--answer', JSON.stringify(chiefRecord(askId, choose(EXTRA_PASS, 'Run one more pass'), window)));
    },
  };
  const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: home, tool_name: 'AskUserQuestion', tool_input: { questions: [EXTRA_PASS] } }, options);
  assert.equal(relayed?.status, 0, relayed?.stderr);
  assert.deepEqual(result, chiefAllow(EXTRA_PASS, 'Run one more pass'));
});

// new behaviour
test("answer-menu refuses a Chief answer from a terminal other than the window's Chief", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = temporaryHome(t);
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
  const { commandCanReadTerminal, showTerminal, run } = codexAnswerCommand(t, home);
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
  return { home, repository, raw, terminals, commandCanReadTerminal, showTerminal, run, answer, submit, now, ask, file, menus };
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
  const tree = host.render();
  const drawn = strings(tree);
  assert.ok(drawn.includes('Running') && drawn.includes('Handled'), `the session runs and its receipt is Handled: ${drawn.join(' | ')}`);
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
  assert.ok(['Antigravity', 'palette Coordinator'].every((line) => strings(card).includes(line)), `the card names its program and the repository's Coordinator: ${strings(card).join(' | ')}`);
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
    const lines = item === undefined ? [] : strings((await itemScene([item])).render());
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
  const WORDS = "it's the green one, please";
  let clock = MENU_START;
  let looks = 0;
  const result = await ownerMenu({ hook_event_name: 'PermissionRequest', cwd: home, tool_name: 'AskUserQuestion', tool_input: { questions: [COLOUR] } }, {
    env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: home },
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
      decision: { behavior: 'allow', updatedInput: { questions: [COLOUR], answers: { [COLOUR.question]: WORDS } } },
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
  const { home, state } = temporaryHome(t);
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

// Expectations from card #368's plan, slice 4 and decision 9, as the coordinator settled them: the digest's header (the count
// pluralised, withdrawn attempts counted, every time as an ISO string of the stored milliseconds) and one line per answered
// ask in audit order, each with what the runtime's own receipt proves. Audit lines are written as `delegate on` and the
// relay write them; the answers' bytes are the ones their audited hash covers.
// new behaviour
test("the morning digest reports each window's Chief answers with their runtime delivery receipt, keeps an earlier window reportable and fails loudly on an invalid audit", {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const { home, state } = temporaryHome(t);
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

  const line = (n, checkpoint, label, delivery) => `${iso(minute(n))} ${A} card #857 ${checkpoint}: ${label} (${delivery})`;
  const printed = (result, lines) => {
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, `${lines.join('\n')}\n`);
  };

  // The newest window by default.
  printed(run('delegate', 'digest'), [
    `Chief delegation window ${W2} from ${iso(minute(400))} to ${iso(minute(900))}: 1 delegated decision`,
    line(410, 'B extra pass', 'Run one more pass', 'delivered'),
  ]);
  // An earlier window by its id: its answers in audit order, its withdrawn attempt, and no line for the ask it left waiting.
  printed(run('delegate', 'digest', W1), [
    `Chief delegation window ${W1} from ${iso(minute(100))} to ${iso(minute(700))}, closed at ${iso(minute(300))}: 6 delegated decisions`,
    line(110, 'B extra pass', 'Run one more pass', 'delivered'),
    line(120, 'B simplify', 'Remove as proposed', 'delivered'),
    line(130, 'B trade-off', 'Option A', 'taken, delivery unconfirmed'),
    line(131, 'B simplify', 'Remove as proposed', 'taken, delivery unconfirmed'),
    line(132, 'B simplify', 'Remove as proposed', 'taken, delivery unconfirmed'),
    line(140, 'B extra pass', 'Run one more pass', 'withdrawn'),
  ]);
  // A window that answered nothing.
  printed(run('delegate', 'digest', W0), [
    `Chief delegation window ${W0} from ${iso(minute(0))} to ${iso(minute(60))}, closed at ${iso(minute(30))}: no delegated decisions`,
  ]);

  // An invalid audit line is refused whole, naming its line and what is wrong, and prints nothing.
  const valid = { event: 'answered', window: W2, at: minute(410), askId: waiting, terminal: 't1', repository: A, worktree: join(A, 'job-857'),
    card: '857', checkpoint: 'B extra pass', label: 'Run one more pass', answer: sha256(lateBytes) };
  const { label: _label, ...unlabelled } = valid;
  const invalid = { 'a repository holding a control sequence': [{ ...valid, repository: '\u001b[2J' }, 'its repository is missing or invalid'],
    'a line lacking a field': [unlabelled, 'its label is missing or invalid'],
    // existing behaviour
    'a label of another checkpoint': [{ ...valid, label: 'Remove as proposed' }, 'its label is not one of its checkpoint'] };
  for (const [why, [entry, cause]] of Object.entries(invalid)) {
    const { home: badHome, state: badState } = temporaryHome(t);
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
// `delegate check`'s Class-A reason, `delegate on` and `off` on a home with no queue folder, a set-aside answer leaving its ask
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
      env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hook.home },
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
          publishChief(hook.state, folder, ask, { record: pick(ask.id), checkpoint: EXTRA_PASS.header, label: 'Run one more pass' });
        }
      },
    });
    const rejected = join(folder, 'rejected.json');
    return { ask: JSON.parse(readFileSync(join(folder, 'ask.json'), 'utf8')), result, refused, taken: existsSync(join(folder, 'taken.json')),
      setAside: existsSync(rejected) ? JSON.parse(readFileSync(rejected, 'utf8')).reason : undefined };
  };

  const first = await askFrom(worktree);
  assert.equal(first.ask.worktree, worktree, 'the ask from the checkout names the checkout');
  assert.deepEqual({ refused: first.refused, result: first.result }, { refused: undefined, result: chiefAllow(EXTRA_PASS, 'Run one more pass') },
    `the job's first extra pass is relayed and taken; set aside: ${first.setAside}`);

  const second = await askFrom(join(worktree, 'src'));
  assert.equal(second.ask.worktree, worktree, "the ask from a subfolder names the checkout's top level, not the subfolder");
  assert.equal(second.refused, `t1/${second.ask.id}: ${EXTRA_PASS_SPENT}`, 'the relay refuses the second extra pass');
  assert.deepEqual({ result: second.result, taken: second.taken, setAside: second.setAside }, { result: undefined, taken: false, setAside: EXTRA_PASS_SPENT },
    'the hook sets the second extra pass aside and the ask waits');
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
  const { home } = temporaryHome(t);
  const { run } = codexAnswerCommand(t, home);
  const opened = run('delegate', 'on', 't3', new Date(Date.now() + 8 * HOUR_MS).toISOString());
  assert.equal(opened.status, 0, opened.stderr);
  writeAsk(home, 't5', 1, { fields: PERMISSION });
  const result = run('delegate', 'check', 't5');
  assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr },
    { status: 1, stdout: '', stderr: 'queue: Chief answers only a Class-B checkpoint, and this is no job question\n' });
});

// new behaviour
test('review repair: Sp4 delegate on and off work on a Herdr home whose queue folder was never made', {
  skip: process.platform !== 'linux' && 'Chief delegation proves its process through Linux /proc, and the stand-in hc is a shebang script',
}, (t) => {
  const fresh = temporaryFolder(t, 'herdr-queue-fresh-');
  const until = new Date(Date.now() + 8 * HOUR_MS).toISOString();
  const opened = codexAnswerCommand(t, fresh).run('delegate', 'on', 't3', until);
  assert.equal(opened.status, 0, opened.stderr);
  const shown = JSON.parse(opened.stdout);
  assert.deepEqual(shown, { on: true, window: shown.window, chief: 't3', until });
  assert.match(shown.window, /^[0-9a-f]{32}$/);
  assert.ok(lstatSync(join(fresh, 'fabraik-queue')).isDirectory(), 'delegate on makes the queue folder as a real folder');

  const never = codexAnswerCommand(t, temporaryFolder(t, 'herdr-queue-fresh-'));
  const off = never.run('delegate', 'off');
  const status = never.run('delegate', 'status');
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
  const { home, state } = temporaryHome(t);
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
  const line = (n, delivery) => `${iso(at + n * 60_000)} ${A} card #857 B simplify: Remove as proposed (${delivery})`;
  assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr }, { status: 0, stderr: '', stdout: [
    `Chief delegation window ${W} from ${iso(at)} to ${iso(at + HOUR_MS)}: 3 delegated decisions`,
    line(1, 'delivered'),
    line(2, 'delivered'),
    line(3, 'delivery unknown'),
  ].join('\n') + '\n' });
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
