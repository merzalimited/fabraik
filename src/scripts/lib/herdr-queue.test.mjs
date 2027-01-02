// herdr-queue.test.mjs — the queue panel's machine aggregator (.agents/herdr/fabraik-queue/queue.mjs): refresh, ranking, reports, settings reads and the command line.
// Run: node --test scripts/lib/herdr-queue.test.mjs
//
// The expected orders, keys, problem lines and file contents are written by hand from the queue panel plan's ranking,
// rebuild, screenshot and honesty rules, never read off the aggregator's own output. Where a problem line carries a
// thrown message, that message is the platform's (JSON.parse, the file system), worked out here from the same input.
// Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync,
  utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import { COLLECTOR_FORMAT, main as queueMain, rank, refresh } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { FORMAT } from './owner-queue.mjs';
import { QUEUE, QUEUE_USAGE, A, B, RELEASE, sha256, releaseReceipt, writePanelFiles, temporaryFolder, temporaryHome, releasedHome, collectorDocument,
  terminal, terminalList, NO_TERMINALS, PULLS_REPOSITORY, pullUrl, pullDoc, MERGE_SHA, reportDocument, fnv1a32, keptNameOf, ENROLLED, ENROLLED_CARD,
  HOME_OWN_TITLE, ENROLLED_TITLE, PRODUCT_TITLE, OTHER_TITLE, homeRoute, recordingReader, loadPanel, textOf, buttonsIn, DECISIONS, blockedAt,
  writeAsk, askFolder, askIdOf, menuItem, codexAnswerCommand, DELIVER_VERSION, MENU_START } from './herdr-queue-fixtures.mjs';

const merge = (sha, at) => ({ sha, at, subject: `merge ${sha}` });

// The same receipt in format 2, which also hashes the tab bar and layout the install derives from Herdr's own.
const derivedReceipt = () => ({
  ...releaseReceipt(),
  format: 2,
  derived: { 'mods/fabraik-tabs/main.js': sha256('derived tab bar bytes'), 'layouts/fabraik.json': sha256('derived layout bytes') },
});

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

// Card #414, final review repair F1. New behaviour for the replaced bytes and the wrong counts; the rest is existing
// behaviour. Each blob id is git's, `sha1` of `blob <length>\0` and the bytes, taken here.
test('a screenshot that is not the one its version names is never shown under that version', async (t) => {
  const blob = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');
  const [body, head] = ['d'.repeat(40), '1'.repeat(40)];
  const [one, two] = [blob('png-one'), blob('png-two')];
  const changed = { fact: 'a saved screenshot changed while it was read', next: 'Refresh the queue.' };
  const rows = [
    { why: 'the bytes its identity names', identity: `${body},${one},${two}`, kept: true },
    { why: 'a screenshot replaced', identity: `${body},${one},${two}`, second: 'png-other', kept: false },
    { why: 'one id too few', identity: `${body},${one}`, column: 'In review', kept: false },
    { why: 'one id too many', identity: `${body},${one},${two},${two}`, kept: false },
    { why: 'no identity', kept: true },
    { why: 'an identity of another shape', identity: 'legacy', second: 'png-other', kept: true },
  ];
  const observed = [];
  const expected = [];
  for (const { why, identity, second = 'png-two', column, kept } of rows) {
    const repository = temporaryFolder(t, 'herdr-queue-repo-');
    const review = temporaryFolder(t, 'herdr-queue-review-');
    const { home, state, cache } = releasedHome(t, [repository]);
    const bytes = ['png-one', second];
    const screenshots = bytes.map((text, index) => {
      const path = join(review, `screenshot-${index + 1}.png`);
      writeFileSync(path, text);
      return path;
    });
    const item = { card: 5, title: 'a5', category: 'merge', ...(column !== undefined && { column }), decisionCard: 'Ship it.',
      ...(identity !== undefined && { head, identity }), screenshots };

    await refresh({ home, runCollector: () => collectorDocument({ items: [item] }) });

    const shots = join(state, 'shots');
    const copies = bytes.map((text) => `${sha256(text)}.png`);
    observed.push({ why, items: cache().items, stored: existsSync(shots) ? readdirSync(shots).sort() : [] });
    const whole = { ...item, screenshots: copies.map((name) => `fabraik-queue/shots/${name}`), repository, key: `${repository}#5` };
    const missing = { card: 5, title: 'a5', category: 'merge', ...(column !== undefined && { column }), missing: changed,
      repository, key: `${repository}#5` };
    expected.push({ why, items: [kept ? whole : missing], stored: kept ? [...copies].sort() : [] });
  }
  assert.deepEqual(observed, expected);

  // Card #414, owner-chosen last repair R3 (new behaviour): only a text identity names a version. Another value is an item
  // with no version, and neither its sibling nor another project's item is lost with it.
  const read = [];
  const whole = [];
  for (const [why, identity] of /** @type {[string, unknown][]} */ ([
    ['a list holding a valid id', [body]],
    ['an object that cannot be made text', { toString: null }],
  ])) {
    const [first, other] = [temporaryFolder(t, 'herdr-queue-repo-'), temporaryFolder(t, 'herdr-queue-repo-')];
    const review = temporaryFolder(t, 'herdr-queue-review-');
    const screenshot = join(review, 'screenshot-1.png');
    writeFileSync(screenshot, 'png-one');
    const item = (card, fields) => ({ card, title: `a${card}`, category: 'merge', decisionCard: 'Ship it.', screenshots: [screenshot], ...fields });
    const items = { [first]: [item(5, { head, identity }), item(6)], [other]: [item(7)] };
    const { home, state, cache } = releasedHome(t, [first, other]);

    const failed = await refresh({ home, runCollector: (repository) => collectorDocument({ items: items[repository] }) })
      .then(() => null, (error) => error.message);

    const saved = existsSync(join(state, 'queue.json')) ? cache().items : [];
    read.push({ why, failed, items: saved.map(({ key, identity: named, screenshots }) => ({ key, identity: named, screenshots }))
      .sort((a, b) => a.key.localeCompare(b.key)) });
    const copy = [`fabraik-queue/shots/${sha256('png-one')}.png`];
    whole.push({ why, failed: null, items: [{ key: `${first}#5`, identity, screenshots: copy }, { key: `${first}#6`, identity: undefined, screenshots: copy },
      { key: `${other}#7`, identity: undefined, screenshots: copy }].sort((a, b) => a.key.localeCompare(b.key)) });
  }
  assert.deepEqual(read, whole);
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
  assert.deepEqual(cache().unboarded, [
    { repository: readerless, problems: ['no queue reader: the Herdr add-on is off there or its release predates the panel'] },
  ]);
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
    "newer: reports release v9.0.0, newer than this panel's release v1.0.0: confirm it with the Herdr add-on's check, then rerun the Herdr add-on's setup at this repository's root checkout to refresh the panel; until then the panel refuses any approval option it does not know; its items are not shown",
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
      unreadable: "reports release v9.0.0, newer than this panel's release v1.0.0: confirm it with the Herdr add-on's check, then rerun the Herdr add-on's setup at this repository's root checkout to refresh the panel; until then the panel refuses any approval option it does not know; its items are not shown",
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

  // card #414, slice 6 repair R1: a cut entry keeps its Home, and a withheld one why it has none.
  const route = homeRoute(t);
  const shared = join(route.homeRepository, 'projects', 'shared');
  mkdirSync(shared);
  const hub = join(route.base, 'hub');
  mkdirSync(join(hub, '.agents'), { recursive: true });
  writeFileSync(join(hub, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  const homes = releasedHome(t, [route.homeRepository, hub, route.other]);
  const big = { cards: [{ card: 1, title: 'x'.repeat(1024 * 1024), column: null, blockers: [], claim: null, waitsOn: null }] };

  await refresh({
    home: homes.home,
    runCollector: (repository) => collectorDocument(repository === route.other ? { board: big } : {}),
    runRoster: (repository) => ({ format: 1,
      projects: repository === hub ? [{ name: 'shared', path: shared }] : [...route.roster.projects, { name: 'shared', path: shared }] }),
  });

  const unreadable = 'too large to show';
  assert.deepEqual(withoutProblems(homes.cache().boards), [
    { repository: route.homeRepository, unreadable },
    { repository: route.clone, unreadable, home: route.homeRepository },
    { repository: shared, unreadable, homeUnread: `not read, as more than one Home enrolls it: ${route.homeRepository}, ${hub}` },
    { repository: hub, unreadable },
    { repository: route.other, unreadable },
  ]);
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

// new behaviour (card #515, review repair 1): the panel tells an In review merge, which waits on Show me first, from an
// Awaiting push one by its column, so the missing item an unreadable screenshot leaves keeps that column.
test('an In review merge item whose screenshot is unreadable keeps its column', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const review = temporaryFolder(t, 'herdr-queue-review-');
  const { home, cache } = releasedHome(t, [repository]);
  const oversized = join(review, 'screenshot-1.png');
  writeFileSync(oversized, Buffer.alloc(8 * 1024 * 1024 + 1));
  const items = [{ card: 5, title: 'a5', category: 'merge', column: 'In review', decisionCard: 'Ship it.', screenshots: [oversized] }];

  await refresh({ home, runCollector: () => collectorDocument({ items }) });

  assert.deepEqual(cache().items, [{
    card: 5,
    title: 'a5',
    category: 'merge',
    column: 'In review',
    missing: { fact: 'screenshot unreadable', next: "Reopen the job's session on this machine." },
    repository,
    key: `${repository}#5`,
  }]);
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

// new behaviour: a repository on a newer release than the panel's, in the panel's own format, still shows its items
// and is reported with both releases and the remedy; an equal, older or equally ordered release is quiet.
test('ANTI-REGRESSION: a repository on a newer release than the panel is reported with both releases and the setup remedy', async (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const item = { card: 7, title: 'n7', category: 'merge', decisionCard: 'Ship it.', visual: 'none' };
  const warning = (name, release, panel, checkout = "this repository's root checkout") => `${name}: reports release ${release}, newer than this panel's release ${panel}: confirm it with the Herdr add-on's check, then rerun the Herdr add-on's setup at ${checkout} to refresh the panel; until then the panel refuses any approval option it does not know`;
  const rows = [
    { panel: 'v1.0.0', release: 'v1.1.0', warns: true },
    { panel: 'v1.9.0', release: 'v1.10.0', warns: true },
    { panel: 'v1.0.0', release: 'v1.0.0', warns: false },
    { panel: 'v1.0.0', release: 'v0.9.0', warns: false },
    { panel: 'v1.0.0', release: '1.0.0', warns: false },
    { panel: 'v1.0.0-rc.1', release: 'v1.0.0', warns: true },
    { panel: 'v1.0.0', release: 'v1.0.0-rc.1', warns: false },
  ];
  for (const { panel, release, warns } of rows) {
    const repository = join(root, 'newer');
    mkdirSync(repository, { recursive: true });
    const { home, cache } = releasedHome(t, [repository], { release: { ...RELEASE, tag: panel } });
    await refresh({ home, runCollector: () => collectorDocument({ release, items: [item] }), terminals: NO_TERMINALS });
    assert.deepEqual(cache().problems, warns ? [warning('newer', release, panel)] : [], `${release} against ${panel}`);
    assert.deepEqual(cache().items.map((shown) => shown.key), [`${repository}#7`], `${release} against ${panel}: items still show`);
  }

  // The Home is a source like any repository.
  const route = homeRoute(t);
  const { home, cache } = releasedHome(t, [route.homeRepository]);
  await refresh({
    home,
    runCollector: (repository, via) => (repository === route.homeRepository && via === undefined
      ? { ...route.documents.own, release: 'v1.1.0' }
      : route.runCollector(repository, via)),
    runRoster: () => structuredClone(route.roster),
  });
  assert.deepEqual(cache().problems, [warning('home', 'v1.1.0', 'v1.0.0')]);

  // An enrolled clone, read through its Home, is refreshed at its Home's root checkout.
  const enrolled = homeRoute(t);
  const read = releasedHome(t, [enrolled.homeRepository]);
  await refresh({
    home: read.home,
    runCollector: (repository, via) => (via?.name === ENROLLED ? { ...enrolled.documents.enrolled, release: 'v1.1.0' } : enrolled.runCollector(repository, via)),
    runRoster: () => structuredClone(enrolled.roster),
  });
  assert.deepEqual(read.cache().problems, [warning(ENROLLED, 'v1.1.0', 'v1.0.0', "its Home's root checkout")]);
});

// new behaviour: a release the panel cannot read as a short release tag is never shown, only reported in fixed words.
test('a repository whose release is missing, not a release tag or over 64 characters is reported and its text is never shown', async (t) => {
  const repository = join(temporaryFolder(t, 'herdr-queue-repos-'), 'odd');
  mkdirSync(repository);
  const rows = [null, 42, {}, 'v9.0.0\nForged', `v1.0.${'9'.repeat(80)}`];
  for (const release of rows) {
    const { home, cache } = releasedHome(t, [repository]);
    await refresh({ home, runCollector: () => collectorDocument({ release }), terminals: NO_TERMINALS });
    const { problems } = cache();
    assert.deepEqual(problems, ['odd: its release is missing or is not a release tag, so the panel cannot tell whether it is newer than its own v1.0.0'], JSON.stringify(release));
    for (const shown of [typeof release === 'string' ? release : JSON.stringify(release), 'Forged', '9'.repeat(80)]) {
      assert.ok(!problems.join('\n').includes(shown), `${JSON.stringify(release)} is never shown`);
    }
  }

  // A release with no usable string form never breaks the refresh: the other repository is still read.
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const [first, second] = ['first', 'second'].map((name) => join(root, name));
  for (const folder of [first, second]) mkdirSync(folder);
  const item = { card: 7, title: 'n7', category: 'merge', decisionCard: 'Ship it.', visual: 'none' };
  const { home, cache } = releasedHome(t, [first, second]);
  await refresh({
    home,
    runCollector: (repository) => collectorDocument(repository === first ? { release: JSON.parse('{"toString":null}'), items: [item] } : { items: [item] }),
    terminals: NO_TERMINALS,
  });
  assert.deepEqual(cache().problems, ['first: its release is missing or is not a release tag, so the panel cannot tell whether it is newer than its own v1.0.0']);
  assert.deepEqual(cache().items.map((shown) => shown.key), [`${first}#7`, `${second}#7`]);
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
    elsewherenumber: { items: [{ card: 4, title: 'b4', category: 'question', question: 'Which one?', elsewhere: 7 }] },
    elsewhereblank: { items: [{ card: 4, title: 'b4', category: 'question', question: 'Which one?', elsewhere: '   ' }] },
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

// `show-first <key> on` and `show-first <key> off <terminals>` hand a card's Show me first state to the repository's own
// queue reader, never the terminal list; `on` prints nothing and `off` its one wake line, here with no ask store.
test("queue show-first forwards its card and state to the listed repository's reader, printing nothing for on and its wake line for off", (t) => {
  const { repository, queue, forwarded } = moveReaders(t);

  for (const { card, state, list, stdout } of [{ card: 5, state: 'on', list: [], stdout: '' }, { card: 6, state: 'off', list: [NO_TERMINALS], stdout: 'wake: none waiting\n' }]) {
    const marked = queue('show-first', `${repository}#${card}`, state, ...list);
    assert.deepEqual({ status: marked.status, stdout: marked.stdout }, { status: 0, stdout }, `${state}: ${marked.stderr}`);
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
    ['show-first', key, 'off'],
    ['show-first', key, 'off', NO_TERMINALS, 'extra'],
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

// The marker question owner-answer.md names, its panel answer, and the ask a scene answers where it answers one.
const MARKER = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
  options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
const MARKER_REMOVED = { [MARKER.question]: { choices: ['I removed the marker'] } };
const CURRENT = { at: 't1', n: 2 };
// A Home listing one repository whose stand-in reader records each run with whether the current question already holds
// an answer, and refuses the label write where `refuse` is set; then `asks` are written, each a marker question of
// card 5 of that repository unless its fields say otherwise, and `show-first off` runs against `terminals` under `env`.
function markerScene(t, asks, { refuse = false, terminals = blockedAt('t1', 't2', 't3'), env = process.env } = {}) {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'marks.jsonl');
  const { home } = releasedHome(t, [repository]);
  const answerOf = ({ at, n }) => join(askFolder(home, at, askIdOf(n)), 'answer.json');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), [
    "import { appendFileSync, existsSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), answered: existsSync(${JSON.stringify(answerOf(CURRENT))}) }) + '\\n');`,
    refuse ? "process.stderr.write('card 5: show-me-first was not turned off: label not found\\n'); process.exit(1);"
      : "process.stdout.write('owner-queue: card 5: show-me-first off written\\n');",
    '',
  ].join('\n'));
  for (const { at, n, fields = {}, files } of asks) writeAsk(home, at, n, { fields: { repository, card: '5', questions: [MARKER], ...fields }, files });
  const run = spawnSync(process.execPath, [QUEUE, 'show-first', `${repository}#5`, 'off', terminals, '--home', home], { encoding: 'utf8', env });
  const lines = run.stdout.split('\n').filter(Boolean);
  const answer = (ask) => (existsSync(answerOf(ask)) ? JSON.parse(readFileSync(answerOf(ask), 'utf8')) : undefined);
  const marks = existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  return { home, repository, run, lines, wakes: lines.filter((line) => line.startsWith('wake:')), answer, marks };
}
const MARKER_WRITTEN = [{ args: ['show-first', '--card=5', '--state=off'], answered: false }];

// new behaviour: the owner's Show me first off is the marker question's answer (owner-answer.md, "The marker question"):
// only once the label write succeeded, the command answers, by panel, the one current answerable question of the key's
// repository and card offering `I removed the marker`, and prints one final `wake:` line saying what it did.
test('show-first off answers the one current marker question of its repository and card after the label is written, and answers none where the write fails, none waits, or two compete', (t) => {
  const removed = MARKER_REMOVED;
  const scene = (asks, options) => markerScene(t, asks, options);
  const WRITTEN = MARKER_WRITTEN;
  const earlier = { format: 1, askId: askIdOf(1), by: 'panel', answers: removed };
  // The older question of the same job holds an answer the job never took, so a newer ask replaced it undelivered; the
  // other card's question waits at its own terminal.
  const OLDER = { at: 't1', n: 1, files: { answer: earlier } };
  const OTHER_CARD = { at: 't2', n: 3, fields: { card: '6' } };

  const answered = scene([OLDER, CURRENT, OTHER_CARD]);
  assert.equal(answered.run.status, 0, answered.run.stderr);
  assert.deepEqual(answered.marks, WRITTEN, 'the label was written once, before any answer');
  assert.deepEqual(answered.wakes, [`wake: answered t1/${askIdOf(2)}`], 'one wake line names the answered question');
  assert.equal(answered.lines.at(-1), `wake: answered t1/${askIdOf(2)}`, 'the wake line is the last line printed');
  assert.deepEqual(answered.answer(CURRENT), { format: 1, askId: askIdOf(2), by: 'panel', answers: removed }, 'the current marker question is answered by panel');
  assert.equal(answered.answer(OTHER_CARD), undefined, "another card's question is not answered");
  assert.deepEqual(answered.answer(OLDER), earlier, 'the older undelivered question keeps its own answer');

  const failed = scene([OLDER, CURRENT, OTHER_CARD], { refuse: true });
  assert.equal(failed.run.status, 1, 'a refused label write fails the command');
  assert.match(failed.run.stderr, /label not found/, "the reader's refusal is named");
  assert.deepEqual(failed.marks, WRITTEN, 'the refused write ran once');
  assert.deepEqual(failed.wakes, [], 'a refused write prints no wake line');
  assert.equal(failed.answer(CURRENT), undefined, 'a refused write answers nothing');
  assert.equal(failed.answer(OTHER_CARD), undefined, "a refused write answers no other card's question");

  const none = scene([OTHER_CARD]);
  assert.equal(none.run.status, 0, none.run.stderr);
  assert.deepEqual(none.marks, WRITTEN, 'the label was written');
  assert.deepEqual(none.wakes, ['wake: none waiting'], 'one wake line says no question of the card waits');
  assert.equal(none.lines.at(-1), 'wake: none waiting', 'the wake line is the last line printed');
  assert.equal(none.answer(OTHER_CARD), undefined, "another card's question is not answered");

  const RIVAL = { at: 't3', n: 4 };
  const compete = scene([CURRENT, RIVAL]);
  assert.equal(compete.run.status, 0, `the marker is off, so the command succeeds: ${compete.run.stderr}`);
  assert.deepEqual(compete.marks, WRITTEN, 'the label was written');
  assert.equal(compete.wakes.length, 1, 'one wake line');
  assert.match(compete.lines.at(-1) ?? '', /^wake: not answered: \S/, 'the last line says no question was answered, and why');
  assert.equal(compete.answer(CURRENT), undefined, 'neither competing question is answered');
  assert.equal(compete.answer(RIVAL), undefined, 'neither competing question is answered');
});

// new behaviour (card #515, review repair 1): a Codex job asks the marker question through request_user_input, which its
// hook holds; Show me first off answers that held question too, keyed by its question id as the held route records it.
test("show-first off answers a Codex job's held marker question by its question id", {
  skip: process.platform === 'win32' && 'the stand-in hc that a held question reads its terminal through is a shebang script',
}, (t) => {
  const home = temporaryFolder(t, 'herdr-queue-hc-');
  const { showTerminal, env } = codexAnswerCommand(t, home);
  showTerminal({ address: 't1', state: 'live', pid: 2401, created_ms: 1_794_999_999_000, foreground: { name: 'codex', pid: 2401 }, status: { state: 'working', app: 'codex' } });
  const terminals = terminalList([{ ...terminal('t1', { state: 'working', app: 'codex' }, '/jobs/job-5'), pid: 2401, created_ms: 1_794_999_999_000 }]);
  const now = Date.now();
  const HELD = { ...CURRENT, fields: { role: 'job', toolName: 'request_user_input', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000,
    askedAt: now - 1000, deadline: now + 60_000, questions: [{ id: 'marker', ...MARKER }] } };

  const held = markerScene(t, [HELD], { terminals, env });
  assert.equal(held.run.status, 0, held.run.stderr);
  assert.deepEqual(held.marks, MARKER_WRITTEN, 'the label was written once, before any answer');
  assert.equal(held.lines.at(-1), `wake: answered t1/${askIdOf(2)}`, 'the wake line names the answered held question');
  assert.deepEqual(held.answer(HELD), { format: 1, askId: askIdOf(2), by: 'panel', answers: { marker: { choices: ['I removed the marker'] } } },
    'the held question is answered by panel under its question id');
});

// new behaviour (card #515, review repair 1): a wake that cannot answer the marker question alone says why, and never
// that none waits: the question is asked beside other choices, its one question is multi-select, its answer was set aside
// undelivered, or an ask of the store could not be read.
test('show-first off answers no marker question it cannot answer alone, and says why: asked with other choices, set aside, or an unreadable ask', (t) => {
  const OTHER = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
  const withOthers = (key) => `wake: not answered: the marker question of ${key} is asked with other choices; answer in the job's tab`;
  const PREFIX = 'wake: not answered: the waiting menus were not all read: ';
  // Each scene's ask and the last line expected of it; an unreadable ask's line ends with the read's own problem, so only
  // its prefix is fixed.
  const rows = [
    { scene: 'asked beside another question', ask: { ...CURRENT, fields: { questions: [MARKER, OTHER] } },
      last: withOthers },
    { scene: 'asked as a multi-select', ask: { ...CURRENT, fields: { questions: [{ ...MARKER, multiSelect: true }] } },
      last: withOthers },
    // The job's hook set the card's only marker answer aside as rejected.json and wrote no answer.json, so the question is
    // still answerable and reads undelivered; a wake must not send it, and says the owner answers it in the job's tab.
    { scene: 'set aside', ask: { ...CURRENT, files: { rejected: { format: 1, reason: 'the answer names another ask' } } },
      last: (key) => `wake: not answered: the marker question of ${key} was set aside undelivered; answer in the job's tab` },
    // An ask record cut short cannot be read, so the wake cannot tell whether it was the card's marker question.
    { scene: 'an unreadable ask', ask: { ...CURRENT, files: { ask: '{"format": 1,' } }, last: () => PREFIX },
  ];
  const observed = [];
  const expected = [];
  for (const { scene, ask, last } of rows) {
    const ran = markerScene(t, [ask]);
    if (scene === 'set aside') {
      const listed = JSON.parse(spawnSync(process.execPath, [QUEUE, 'menus', blockedAt('t1', 't2', 't3'), '--home', ran.home], { encoding: 'utf8' }).stdout);
      const item = menuItem(listed, askIdOf(2));
      assert.equal(item?.answerable, true, 'the set-aside question is answerable');
      assert.equal(item?.delivery, 'undelivered', 'and reads undelivered');
    }
    const printed = ran.lines.at(-1);
    observed.push({ scene, status: ran.run.status, marks: ran.marks, last: scene === 'an unreadable ask' && printed?.startsWith(PREFIX) ? PREFIX : printed,
      answered: ran.answer(ask) });
    expected.push({ scene, status: 0, marks: MARKER_WRITTEN, last: last(`${ran.repository}#5`), answered: undefined });
  }
  assert.deepEqual(observed, expected);
});

// The version a release names: the head and the saved files' identity the panel drew.
const RELEASED = DELIVER_VERSION;
const RELEASE_ARGS = ['show-first', '--card=5', '--state=off', `--head=${RELEASED.head}`, `--identity=${RELEASED.identity}`];

// new behaviour: a marker release uses the enrolled reader route and wakes the named product question alone.
test('ANTI-REGRESSION: marker removal wakes only the enrolled Codex job', {
  skip: process.platform === 'win32' && 'the stand-in hc that a held question reads its terminal through is a shebang script',
}, (t) => {
  const { base, homeRepository, clone, roster } = homeRoute(t);
  const calls = join(base, 'home-calls.jsonl');
  writeFileSync(join(homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(calls, { projects: roster, enrolled: {} }));
  const writes = () => recordedCalls(calls).filter(({ args }) => args[0] !== '--projects');
  const { home } = releasedHome(t, [homeRepository]);
  const { showTerminal, run } = codexAnswerCommand(t, home);
  const now = Date.now();
  const status = { state: 'working', app: 'codex' };
  const generation = { pid: 2401, created_ms: now - 2000 };
  showTerminal({ address: 't1', state: 'live', ...generation, foreground: { name: 'codex', pid: generation.pid }, status });
  const terminals = terminalList([{ ...terminal('t1', status, homeRepository), ...generation },
    terminal('t2', { state: 'blocked', app: 'claude-code' }, homeRepository)]);
  const shared = { repository: homeRepository, card: '5', version: RELEASED };
  const id = writeAsk(home, 't1', 1, { fields: { ...shared, toolName: 'request_user_input', role: 'job', productRepository: clone,
    worktree: join(homeRepository, 'worktrees', ENROLLED, 'job-5'), terminalPid: generation.pid, terminalCreatedMs: generation.created_ms,
    askedAt: now - 1000, deadline: now + 60_000, questions: [{ ...MARKER, id: 'release-product' }] } });
  const decoy = writeAsk(home, 't2', 2, { fields: { ...shared, worktree: join(homeRepository, 'job-5'), questions: [MARKER] } });
  const answer = join(askFolder(home, 't1', id), 'answer.json');
  const other = join(askFolder(home, 't2', decoy), 'answer.json');
  const release = (identity) => run('show-first', `${clone}#5`, 'off', terminals, RELEASED.head, identity, 't1', id);
  const stale = release('3'.repeat(40));
  assert.equal(stale.status, 1, stale.stderr);
  assert.deepEqual(writes(), [], 'a stale review cannot remove the marker');
  assert.ok(!existsSync(answer) && !existsSync(other), 'a stale release answers neither job');

  const current = release(RELEASED.identity);
  assert.equal(current.status, 0, `the matching enrolled marker should be released: ${current.stderr}`);
  assert.match(stale.stderr, /does not ask about the version the panel drew/);
  assert.deepEqual(writes(), [{ cwd: homeRepository, args: [...RELEASE_ARGS, `--project=${ENROLLED}`, `--clone=${clone}`] }]);
  assert.equal(current.stdout.trim().split('\n').at(-1), `wake: answered t1/${id}`);
  assert.deepEqual(JSON.parse(readFileSync(answer, 'utf8')), {
    format: 1, askId: id, by: 'panel', answers: { 'release-product': { choices: ['I removed the marker'] } },
  });
  assert.ok(!existsSync(other), 'the same-number Home question still waits');
});

// A Home listing one repository whose stand-in reader records each run's arguments, writes the ask `replacing`, where
// given, as the job asking again during the write, and ends with status `exit`; `asks` are written as `markerScene`
// writes them. `run(...operands)` is the real `show-first <key> off` with `operands` after the state.
/** @param {import('node:test').TestContext} t @param {Parameters<typeof writeAsk>[2][]} asks @param {{ exit?: number, replacing?: Parameters<typeof writeAsk>[2] }} [reader] */
function releaseScene(t, asks, { exit = 0, replacing } = {}) {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const record = join(repository, 'releases.jsonl');
  const { home } = releasedHome(t, [repository]);
  for (const { at, n, fields = {}, files } of asks) writeAsk(home, at, n, { fields: { repository, card: '5', questions: [MARKER], ...fields }, files });
  const again = replacing && {
    folder: askFolder(home, replacing.at, askIdOf(replacing.n)),
    text: JSON.stringify({ format: 1, id: askIdOf(replacing.n), terminal: replacing.at, pid: process.pid, worktree: '/jobs/job-857', repository, card: '5', kind: 'question',
      toolName: 'AskUserQuestion', questions: [MARKER], askedAt: MENU_START + replacing.n * 1000, version: RELEASED }),
  };
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), [
    "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
    again ? `mkdirSync(${JSON.stringify(again.folder)}, { recursive: true });\nwriteFileSync(${JSON.stringify(join(again.folder, 'ask.json'))}, ${JSON.stringify(again.text)});` : '',
    exit === 0 ? "process.stdout.write('owner-queue: card 5: show-me-first off written\\n');"
      : `process.stderr.write(${JSON.stringify(exit === 1 ? 'owner-queue: card 5 changed while Show me first was being turned off, so it was put back on: refresh the queue\n' : 'owner-queue: stand-in failure\n')});\nprocess.exitCode = ${exit};`,
    '',
  ].join('\n'));
  const run = (terminals, ...operands) => spawnSync(process.execPath, [QUEUE, 'show-first', `${repository}#5`, 'off', terminals, ...operands, '--home', home], { encoding: 'utf8' });
  const ran = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const written = [...asks, ...(replacing ? [replacing] : [])];
  // The asks holding a queued answer, as `<terminal>/<number>`.
  const answered = () => written.filter(({ at, n }) => existsSync(join(askFolder(home, at, askIdOf(n)), 'answer.json'))).map(({ at, n }) => `${at}/${n}`);
  return { home, repository, run, ran, answered };
}

// new behaviour: card #414 claim 4.2. The exits, lines and answers are the plan's "Every way a versioned release ends"
// table and its finder rules, from criterion 3 "version-fenced" and Owner answer C.
test('show-first off with the version shown removes the marker then answers the drawn marker question alone, and one it cannot answer refuses before any write', async (t) => {
  const OTHER = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
  const TERMINALS = blockedAt('t1', 't2', 't3');
  const at = (fields = {}) => ({ ...CURRENT, fields: { version: RELEASED, ...fields } });
  const OTHER_CARD = { at: 't2', n: 3, fields: { card: '6' } };
  const drawn = (n = CURRENT.n) => ['t1', askIdOf(n)];
  const answeredLine = { is: `wake: answered t1/${askIdOf(2)}` };
  // A refusal's words are the finder's cause, so only that the command itself refused is fixed.
  const refusal = { starts: 'queue: ' };
  const notTold = { starts: 'wake: not answered: ' };
  const leftOff = { ends: 'card 5: show-me-first left off' };
  const unconfirmed = { ends: 'card 5: show-me-first not confirmed' };
  const putBack = { ends: 'card 5 changed while Show me first was being turned off, so it was put back on: refresh the queue' };
  // Each row: the asks and the question the panel drew, then the exit, the last line, whether the reader ran and which
  // ask holds an answer.
  const rows = [
    { row: 'the drawn question at the shown version', asks: [at(), OTHER_CARD], named: drawn(), code: 0, line: answeredLine, wrote: true, answers: ['t1/2'] },
    { row: 'the drawn question records no version', asks: [CURRENT], named: drawn(), code: 0, line: answeredLine, wrote: true, answers: ['t1/2'] },
    { row: 'no question named, one at the shown version', asks: [at()], code: 0, line: answeredLine, wrote: true, answers: ['t1/2'] },
    { row: 'no question named, none waiting', asks: [OTHER_CARD], code: 0, line: { is: 'wake: none waiting' }, wrote: true, answers: [] },
    { row: "another question in the drawn one's place", asks: [at()], named: drawn(1), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'the drawn question is missing', asks: [OTHER_CARD], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'an unread version', asks: [{ ...CURRENT, fields: { versionUnread: 'the worktree could not be read' } }], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a recorded head that differs', asks: [at({ version: { ...RELEASED, head: '3'.repeat(40) } })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a recorded identity that differs', asks: [at({ version: { ...RELEASED, identity: '3'.repeat(40) } })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'no question named, a recorded version that differs', asks: [at({ version: { ...RELEASED, head: '3'.repeat(40) } })], code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'no question named, one that records no version', asks: [CURRENT], code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'two questions compete', asks: [at(), { at: 't3', n: 4, fields: { version: RELEASED } }], code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a question asked with others', asks: [at({ questions: [MARKER, OTHER] })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'an unread terminal list', asks: [at()], named: drawn(), terminals: 'unread', code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'the question replaced during the write', asks: [at()], named: drawn(), replacing: { at: 't1', n: 5 }, code: 6, line: notTold, wrote: true, answers: [] },
    { row: 'the marker put back', asks: [at()], named: drawn(), exit: 1, code: 1, line: putBack, wrote: true, answers: [] },
    { row: 'the marker left off', asks: [at()], named: drawn(), exit: 7, code: 7, line: leftOff, wrote: true, answers: [] },
    { row: 'the reader not confirming', asks: [at()], named: drawn(), exit: 8, code: 8, line: unconfirmed, wrote: true, answers: [] },
    { row: 'the reader ending with another status', asks: [at()], named: drawn(), exit: 3, code: 8, line: unconfirmed, wrote: true, answers: [] },
    // new behaviour: card #414 claim 4.6
    { row: 'a recorded version that is null', asks: [at({ version: null })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a recorded version holding only a head', asks: [at({ version: { head: RELEASED.head } })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a recorded version that is a string', asks: [at({ version: RELEASED.head })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a whole matching version beside an unread one', asks: [at({ versionUnread: 'the worktree could not be read' })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    // new behaviour (card #616, repair 1)
    { row: 'an unread cause that is null', asks: [{ ...CURRENT, fields: { versionUnread: null } }], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
    { row: 'a whole matching version beside a null unread cause', asks: [at({ versionUnread: null })], named: drawn(), code: 1, line: refusal, wrote: false, answers: [] },
  ];
  // `printed` as the row's expectation words it where it meets it, and as it is where it does not.
  const worded = (line, printed = '') => {
    const meets = line.is !== undefined ? printed === line.is : line.starts !== undefined ? printed.startsWith(line.starts) : printed.endsWith(line.ends);
    return meets ? line : printed;
  };
  const lines = [];
  t.mock.method(console, 'log', (line) => lines.push(line));
  t.mock.method(console, 'error', (line) => lines.push(line));
  const observed = [];
  const expected = [];
  // A refusal before any write runs through the script's own `main` in this process, except the first; every row that
  // reaches the reader runs as its own process.
  const spawnedRefusal = rows.find(({ wrote }) => !wrote);
  for (const each of rows) {
    const { row, asks, named = [], terminals = TERMINALS, exit, replacing, code, line, wrote, answers } = each;
    const scene = releaseScene(t, asks, { exit, replacing });
    const operands = [RELEASED.head, RELEASED.identity, ...named];
    let status;
    let output;
    if (wrote || each === spawnedRefusal) {
      const run = scene.run(terminals, ...operands);
      status = run.status;
      output = `${run.stdout}${run.stderr}`;
    } else {
      lines.length = 0;
      status = await queueMain(['show-first', `${scene.repository}#5`, 'off', terminals, ...operands, '--home', scene.home]);
      output = lines.join('\n');
    }
    const printed = output.split('\n').filter(Boolean).at(-1);
    observed.push({ row, code: status, line: worded(line, printed), ran: scene.ran(), answers: scene.answered() });
    expected.push({ row, code, line, ran: wrote ? [RELEASE_ARGS] : [], answers });
  }

  // A reader stopped before it ends is the one case no process can act out here: a freshly loaded queue module whose
  // `execFile` ends the reader's run at once as a killed child, recording the deadline it was given.
  const scene = releaseScene(t, [at()]);
  const realExecFile = childProcess.execFile;
  const deadlines = [];
  childProcess.execFile = /** @type {typeof realExecFile} */ (/** @type {unknown} */ (Object.assign((...args) => Reflect.apply(realExecFile, undefined, args), {
    [promisify.custom]: (file, argv, options) => {
      if (!argv.includes('show-first')) return realExecFile[promisify.custom](file, argv, options);
      deadlines.push(options.timeout);
      return Promise.reject(Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM', code: null, stderr: '' }));
    },
  })));
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.execFile = realExecFile;
    syncBuiltinESMExports();
  });
  // @ts-expect-error the query string loads a fresh module instance, which the checker cannot resolve
  const { main: stoppedQueueMain } = await import('../../.agents/herdr/fabraik-queue/queue.mjs?show-first-stopped');
  const stopped = async (...version) => {
    lines.length = 0;
    deadlines.length = 0;
    const code = await stoppedQueueMain(['show-first', `${scene.repository}#5`, 'off', TERMINALS, ...version, '--home', scene.home]);
    return { code, printed: lines.at(-1), deadlines: [...deadlines], answers: scene.answered() };
  };
  const versioned = await stopped(RELEASED.head, RELEASED.identity, ...drawn());
  observed.push({ row: 'the reader stopped', ...versioned, printed: worded(unconfirmed, versioned.printed) });
  expected.push({ row: 'the reader stopped', code: 8, printed: unconfirmed, deadlines: [0], answers: [] });
  observed.push({ row: 'the reader stopped without a version', ...await stopped() });
  expected.push({ row: 'the reader stopped without a version', code: 1, printed: 'queue: the queue reader timed out after 120 s', deadlines: [120_000], answers: [] });
  assert.deepEqual(observed, expected);
});

// new behaviour: card #414 claim 4.3, the plan's command shape `show-first <key> off <terminals> [<head> <identity>
// [<terminal> <askId>]]`.
test('queue show-first takes a version whole and a question only with a version, and refuses any other shape before any reader runs', async (t) => {
  const { head, identity } = RELEASED;
  const TERMINALS = blockedAt('t1');
  const askId = askIdOf(2);
  const scene = releaseScene(t, [{ ...CURRENT, fields: { version: RELEASED } }]);
  const key = `${scene.repository}#5`;
  const off = (...operands) => ['show-first', key, 'off', TERMINALS, ...operands];
  const refused = [
    off(head),
    off(head, identity, 't1'),
    off('t1', askId),
    off(head, identity, 't1', askId, 'extra'),
    off(head.slice(1), identity),
    off(`${head}1`, identity),
    off('A'.repeat(40), identity),
    off(head, identity.slice(1)),
    off(head, `${identity},`),
    off(head, 'B'.repeat(40)),
    off(head, identity, 't 1', askId),
    off(head, identity, 't1', askId.slice(1)),
    off(head, identity, 't1', 'A'.repeat(32)),
    ['show-first', key, 'on', head, identity],
    ['show-first', key, 'on', TERMINALS, head, identity],
    ['show-first', key, 'on', head, identity, 't1', askId],
  ];
  const spawned = spawnSync(process.execPath, [QUEUE, ...refused[0], '--home', scene.home], { encoding: 'utf8' });
  /** @type {object[]} */
  const observed = [{ args: refused[0], status: spawned.status, usage: spawned.stderr.startsWith('usage: node queue.mjs'), ran: scene.ran() }];
  /** @type {object[]} */
  const expected = [{ args: refused[0], status: 2, usage: true, ran: [] }];
  // The other shapes run in process through `main`; the spawned refusal above proves the entry reaches it.
  const printed = t.mock.method(console, 'error', () => {});
  const drawn = t.mock.method(console, 'log', () => {});
  for (const args of refused.slice(1)) {
    printed.mock.resetCalls();
    const status = await queueMain([...args, '--home', scene.home]);
    observed.push({ args, status, usage: String(printed.mock.calls[0]?.arguments[0]).startsWith('usage: node queue.mjs'), ran: scene.ran() });
    expected.push({ args, status: 2, usage: true, ran: [] });
  }
  printed.mock.restore();
  drawn.mock.restore();
  assert.deepEqual(scene.ran(), [], 'no refused shape ran the reader');
  // The accepted shapes, each on its own Home so one's answer never changes another's waiting questions. An identity of
  // two ids is well formed; no question waits there to differ from it.
  const accepted = [
    { shape: 'on', asks: [], args: (at) => ['show-first', at, 'on'] },
    { shape: 'off without a version', asks: [], args: (at) => ['show-first', at, 'off', TERMINALS] },
    { shape: 'off with a version of two ids', asks: [], args: (at) => ['show-first', at, 'off', TERMINALS, head, `${identity},${identity}`] },
    { shape: 'off with a version and the drawn question', asks: [{ ...CURRENT, fields: { version: RELEASED } }],
      args: (at) => ['show-first', at, 'off', TERMINALS, head, identity, 't1', askId] },
  ];
  for (const { shape, asks, args } of accepted) {
    const each = releaseScene(t, asks);
    const run = spawnSync(process.execPath, [QUEUE, ...args(`${each.repository}#5`), '--home', each.home], { encoding: 'utf8' });
    observed.push({ shape, status: run.status, stderr: run.stderr, ran: each.ran().length });
    expected.push({ shape, status: 0, stderr: '', ran: 1 });
  }
  assert.deepEqual(observed, expected);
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
const stubState = ({ cap, seats = stubSeats(60), runtimes = ['claude', 'codex'], schema = STUB_SCHEMA, oid = 'a'.repeat(40) }) => JSON.stringify({
  readAt: '2026-11-09T12:00:00.000Z', cap, schema, project: { oid, runtimes, settings: { planApproval: false }, seats },
});

function settingsReader(record, replies) {
  return [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
    `const replies = ${JSON.stringify(replies)};`,
    'const reply = replies.find(({ command, arg }) => args[0] === command && (arg === undefined || args.includes(arg)));',
    "if (reply === undefined) { process.stderr.write('this stub takes no ' + args.join(' ')); process.exit(3); }",
    'await new Promise((resolve) => setTimeout(resolve, reply.delay ?? 0));',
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

// new behaviour: #736. The roster supplies the Home's path. A project cannot name its own governor.
test('ANTI-REGRESSION: settings-read accepts Home governance only through the roster', (t) => {
  const { base, homeRepository, clone, other } = homeRoute(t);
  const record = join(base, 'settings.jsonl');
  const owned = join(homeRepository, 'projects', 'owned');
  const conflict = join(homeRepository, 'projects', 'conflict');
  for (const folder of [owned, conflict]) mkdirSync(folder);
  const projects = [{ name: 'widgets', path: clone }, { name: 'owned', path: owned }, { name: 'conflict', path: conflict }];
  writeFileSync(join(homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'),
    { projects: { format: 1, projects } }));
  const installed = JSON.parse(stubState({ cap: 7 }));
  const marker = { readAt: installed.readAt, cap: 7, project: { homeGoverned: true } };
  installSettingsReader(homeRepository, record, [
    { command: 'state', arg: '--project=widgets', stdout: JSON.stringify(marker) },
    { command: 'state', arg: '--project=owned', stdout: stubState({ cap: 7, seats: stubSeats(45) }) },
    { command: 'state', arg: '--project=conflict', stdout: JSON.stringify({ ...installed, project: { ...installed.project, homeGoverned: true } }) },
    { command: 'state', stdout: JSON.stringify(installed) },
  ]);
  installSettingsReader(other, record, [{ command: 'state', stdout: JSON.stringify(marker) }]);
  const broken = join(base, 'broken');
  const cause = 'settings: the settings on fetched main cannot be read; repair .agents/factory-settings.json there through a pull request';
  installSettingsReader(broken, record, [{ command: 'state', status: 1, stdout: '{"cap":7}', stderr: cause }]);
  const { home } = releasedHome(t, [homeRepository, other, broken]);
  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const document = JSON.parse(read.stdout);
  assert.deepEqual(document.cap, { value: 7 });
  const byRepository = (path) => document.projects.find(({ repository }) => repository === path);
  assert.deepEqual(byRepository(clone), {
    repository: clone, folder: 'widgets', clone, governingHome: homeRepository, seats: [], runtimes: [],
  });
  assert.ok(settingsCalls(record).includes(settingsCall(['state', '--project=widgets', `--clone=${clone}`], homeRepository)));
  assert.deepEqual(byRepository(homeRepository).seats, stubSeats(60));
  assert.deepEqual(byRepository(owned).seats, stubSeats(45));
  assert.equal(byRepository(owned).governingHome, undefined);
  for (const repository of [other, conflict]) {
    assert.equal(byRepository(repository).problem, NO_DOCUMENT, repository);
    assert.equal(byRepository(repository).governingHome, undefined);
  }
  assert.equal(byRepository(broken).problem, cause);
});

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

// Card #104 review repair, claim D: a document every field of which has the right shape, but whose parts do not agree,
// is refused as the wrong-shaped ones are. The cases are the reviewers' probes, which the panel drew and then threw on.
// new behaviour
test('queue settings-read refuses an incoherent reader document as that project\'s problem line, keeping the other projects', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const withProject = (change) => JSON.stringify({ ...document, project: { ...document.project, ...change } });
  const oracle = (shipped, fields = {}) => ({ ...claudeStubSeat('oracle', { model: 'opus', effort: 'high', maxTurns: 90, ...shipped }, {}, [], 90), ...fields });
  const incoherent = {
    constructorRuntime: withProject({ runtimes: ['constructor'], seats: [{ runtime: 'constructor', seat: 'evil', shipped: { model: 'x' }, override: {}, changed: [] }] }),
    projectRuntimeNotInSchema: withProject({ runtimes: ['claude', 'codex', 'antigravity'] }),
    seatRuntimeNotInSchema: withProject({ seats: [...stubSeats(60), { runtime: 'antigravity', seat: 'builder', shipped: { model: 'x' }, override: {}, changed: [] }] }),
    noRuntimes: withProject({ runtimes: [], seats: [] }),
    sameSeatTwice: withProject({ seats: [...stubSeats(60), codexStubSeat('builder', { model: 'gpt-6-sol', model_reasoning_effort: 'medium' }, {}, [])] }),
    capZero: JSON.stringify({ ...document, cap: 0 }),
    maxTurnsZero: withProject({ seats: [oracle({ maxTurns: 0 })] }),
    overrideTurnsNegative: withProject({ seats: [oracle({}, { override: { maxTurns: -1 }, changed: ['maxTurns'] })] }),
    turnCapZero: withProject({ seats: [oracle({}, { turnCap: 0 })] }),
    schemaTurnCapZero: JSON.stringify({ ...document, schema: { ...STUB_SCHEMA, seats: { ...STUB_SCHEMA.seats,
      claude: { ...STUB_SCHEMA.seats.claude, turnCaps: { oracle: 0, 'security-reviewer': 150 } } } } }),
    // Claim V: a seat outside the project's runtimes, a runtime listed twice, and shipped values the schema refuses.
    seatRuntimeNotInProject: withProject({ runtimes: ['claude'] }),
    projectRuntimeTwice: withProject({ runtimes: ['claude', 'codex', 'codex'] }),
    claudeSeatNoShippedTurns: withProject({ seats: [claudeStubSeat('oracle', { model: 'opus', effort: 'high' }, {}, [], 90), stubSeats(60)[1]] }),
    shippedModelOutsideSchema: withProject({ seats: [oracle({ model: 'gpt-6-sol' }), stubSeats(60)[1]] }),
  };
  const good = join(base, 'good');
  installSettingsReader(good, record, [{ command: 'state', stdout: stubState({ cap: 3 }) }]);
  const folders = Object.entries(incoherent).map(([name, stdout]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout }]);
    return [name, folder];
  });
  const { home } = releasedHome(t, [good, ...folders.map(([, folder]) => folder)]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const projects = JSON.parse(read.stdout).projects;
  assert.deepEqual(projects.find(({ repository }) => repository === good).seats, stubSeats(60), 'the other project is still drawn');
  const outcomes = (problem) => Object.fromEntries(folders.map(([name, folder]) => {
    const entry = projects.find(({ repository }) => repository === folder);
    return [name, problem === undefined ? { problem: entry.problem, seats: entry.seats } : { problem, seats: undefined }];
  }));
  assert.deepEqual(outcomes(undefined), outcomes(NO_DOCUMENT), 'each incoherent document is its project\'s problem line');
});

// Card #104 review repair, claim H: the lead repository's reader prints the cap apart from its project, as
// `{"cap": <value>}` on stdout when its fetch fails, or as `cap: { problem }` beside the seats when the cap cannot be read.
// new behaviour
test('queue settings-read takes the cap from a lead repository whose project read failed', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const FETCH_FAILED = 'settings: main could not be fetched from origin';
  const CAP_PROBLEM = 'the cap in lead.json cannot be read; set it again from This machine';
  const [offline, broken, second] = ['offline', 'broken', 'second'].map((name) => join(base, name));
  installSettingsReader(offline, record, [{ command: 'state', status: 1, stdout: `${JSON.stringify({ cap: 4 })}\n`, stderr: `${FETCH_FAILED}\n` }]);
  installSettingsReader(broken, record, [{ command: 'state', stdout: stubState({ cap: { problem: CAP_PROBLEM } }) }]);
  installSettingsReader(second, record, [{ command: 'state', stdout: stubState({ cap: 9 }) }]);
  const settingsRead = (repositories) => {
    const { home } = releasedHome(t, repositories);
    const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
    assert.equal(read.status, 0, read.stderr);
    return JSON.parse(read.stdout);
  };

  const unreachable = settingsRead([offline, second]);
  assert.deepEqual(unreachable.cap, { value: 4 }, 'the cap the lead printed though its fetch failed');
  const lead = unreachable.projects.find(({ repository }) => repository === offline);
  assert.ok(lead.problem?.includes('main could not be fetched from origin'), `the lead project is its problem line: ${JSON.stringify(lead)}`);
  assert.equal(lead.seats, undefined);

  const unreadable = settingsRead([broken, second]);
  assert.deepEqual(unreadable.cap, { problem: CAP_PROBLEM }, "the lead's cap problem is the cap's");
  assert.deepEqual(unreadable.projects.find(({ repository }) => repository === broken).seats, stubSeats(60), "the lead's seats are still drawn");
});

// Card #104 review repair, claim J: each project is named by its folder's last part, an enrolled clone by the name its
// Home's roster gives it, here one that is not its folder's.
// new behaviour
test('queue settings-read names each project by its folder, an enrolled clone by its roster name', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const ROSTER_NAME = 'flowgauge';
  const standalone = join(base, 'standalone');
  installSettingsReader(standalone, record, [{ command: 'state', stdout: stubState({ cap: 3 }) }]);
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'),
    { projects: { format: 1, projects: [{ name: ROSTER_NAME, path: route.clone }] } }));
  installSettingsReader(route.homeRepository, record, [
    { command: 'state', arg: `--project=${ROSTER_NAME}`, stdout: stubState({ cap: 7, runtimes: ['codex'], seats: [codexStubSeat('builder', { model: 'gpt-6.1-sol', model_reasoning_effort: 'medium' }, {}, [])] }) },
    { command: 'state', stdout: stubState({ cap: 7 }) },
  ]);
  const { home } = releasedHome(t, [standalone, route.homeRepository]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const names = Object.fromEntries(JSON.parse(read.stdout).projects.map(({ repository, folder }) => [repository, folder]));
  assert.deepEqual(names, { [standalone]: 'standalone', [route.homeRepository]: 'home', [route.clone]: ROSTER_NAME });
  assert.ok(settingsCalls(record).includes(settingsCall(['state', `--project=${ROSTER_NAME}`, `--clone=${route.clone}`], route.homeRepository)),
    "the clone is still read through its Home, in the Home's folder");
});

// Card #104 simplify, claim R: a registered Home whose roster cannot be read is still read for its own settings, and carries
// the cause the queue gives every other read of that Home as `rosterProblem`.
// new behaviour
test('queue settings-read names a Home whose project roster cannot be read', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'),
    { projects: { format: 1, projects: 'not a list' } }));
  installSettingsReader(route.homeRepository, record, [{ command: 'state', stdout: stubState({ cap: 7 }) }]);
  installSettingsReader(route.clone, productRecord, [{ command: 'state', stdout: stubState({ cap: 9 }) }]);
  const { home } = releasedHome(t, [route.homeRepository]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const [project, ...others] = JSON.parse(read.stdout).projects;
  assert.deepEqual(others, [], 'the clone the roster would enroll is not read');
  assert.deepEqual({ repository: project.repository, seats: project.seats, rosterProblem: project.rosterProblem }, {
    repository: route.homeRepository,
    seats: stubSeats(60),
    rosterProblem: 'its project roster could not be read: its output is not a project roster',
  }, "the Home's own settings are drawn beside its roster's cause");
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");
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
  const pair = [`--project=${ENROLLED}`, `--clone=${route.clone}`];
  assert.deepEqual(settingsCalls(record), [
    settingsCall(['main', OPUS, 'seat.claude.oracle.effort=default'], listed),
    settingsCall(['main', HIGH], listed),
    settingsCall(['main', TURNS], listed),
    settingsCall(['main', OPUS, ...pair], route.homeRepository),
    ...Array(3).fill(settingsCall(['state'], listed)),
    settingsCall(['state', ...pair], route.homeRepository),
  ].sort(), 'each seat save reads main first, and a reader that prints no settings stops none');
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");

  const before = recordedCalls(record).length;
  const elsewhere = save(unlisted, OPUS);
  assert.equal(elsewhere.status, 1, elsewhere.stderr);
  assert.equal(elsewhere.stdout, '');
  assert.ok(elsewhere.stderr.includes(`the machine record does not list ${unlisted}`), elsewhere.stderr);
  assert.equal(recordedCalls(record).length, before, 'an unlisted repository runs no settings reader');
});

// Card #104 simplify, claim W: a writer that confirmed its save on main and then failed its cleanup printed its receipt and
// exited 1; the save landed, so the queue reports it saved, with the first line of the writer's stderr as its warning.
// new behaviour
test('queue settings-save reports a save the writer confirmed before a cleanup failure, with its warning', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  const COMMIT = 'c3'.repeat(20);
  const WARNING = 'settings: the private ref refs/fabraik/settings-save could not be removed';
  installSettingsReader(listed, record, [
    { command: 'main', status: 1, stdout: `Saved to main as ${COMMIT}\n`, stderr: `${WARNING}\nsettings: remove it by hand\n` },
  ]);
  const { home } = releasedHome(t, [listed]);

  const saved = spawnSync(process.execPath, [QUEUE, 'settings-save', listed, 'seat.claude.oracle.model=opus', '--home', home], { encoding: 'utf8' });
  assert.deepEqual({ status: saved.status, saved: saved.stdout === '' ? undefined : JSON.parse(saved.stdout) },
    { status: 0, saved: { saved: COMMIT, warning: WARNING } }, saved.stderr);
});

// The clone's `.git` is real, as the commit saved says there which main it replaced; the reader is the Home's stub.
// new behaviour
test('queue settings-save names the values a seat save replaced only where the main read before it is the one it replaced', (t) => {
  const route = homeRoute(t);
  const { git } = isolatedGit(route.base);
  git('init', '-q', route.clone);
  const commit = () => git('-C', route.clone, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'main');
  const head = () => git('-C', route.clone, 'rev-parse', 'HEAD').trim();
  commit();
  const older = head();
  commit();
  const replacedMain = head();
  commit();
  const saved = head();
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(route.base, 'owner-calls.jsonl'), { projects: route.roster }));
  const { home } = releasedHome(t, [route.homeRepository]);
  const LANDED = { stdout: `Saved to main as ${saved}\n` };
  const save = (state, main = LANDED) => {
    installSettingsReader(route.homeRepository, join(route.base, 'settings.jsonl'), [{ command: 'state', ...state }, { command: 'main', ...main }]);
    const done = spawnSync(process.execPath, [QUEUE, 'settings-save', route.clone, 'seat.claude.oracle.effort=low', 'seat.claude.oracle.maxTurns=70',
      'seat.codex.builder.model_reasoning_effort=high', '--home', home], { encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout);
  };
  const replaced = { 'seat.claude.oracle.effort': 'high', 'seat.claude.oracle.maxTurns': 60, 'seat.codex.builder.model_reasoning_effort': 'medium' };
  const read = { stdout: stubState({ cap: 3, oid: replacedMain }) };
  assert.deepEqual({
    replacedMain: save(read),
    landedWithWarning: save(read, { ...LANDED, status: 1, stderr: 'settings: cleanup failed\n' }),
    movedBetween: save({ stdout: stubState({ cap: 3, oid: older }) }),
    unread: save({ status: 1, stderr: 'settings: main could not be fetched\n' }),
    nothingSaved: save(read, { stdout: 'Nothing to save\n' }),
  }, {
    replacedMain: { saved, replaced },
    landedWithWarning: { saved, replaced, warning: 'settings: cleanup failed' },
    movedBetween: { saved },
    unread: { saved },
    nothingSaved: { saved: null },
  });
});

// Card #104 claim B, queue half: a settings read is cut off at the settings deadline, so one that outruns it is that
// project's problem, while a save runs its writer with no deadline and prints its receipt however long it takes.
// Limits repair R1 and R4: the read's problem names the deadline it used, and the writer is started with timeout 0, seen
// in the options a recording `execFile` receives at the child-process boundary of a freshly loaded queue module.
// new behaviour
test('queue settings-save runs past the settings deadline that cuts off a settings read', async (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  const COMMIT = 'd4'.repeat(20);
  const SLOW = 1000;
  installSettingsReader(listed, record, [
    { command: 'state', delay: SLOW, stdout: stubState({ cap: 3 }) },
    { command: 'main', delay: SLOW, stdout: `Saved to main as ${COMMIT}\n` },
  ]);
  const { home } = releasedHome(t, [listed]);
  const printed = t.mock.method(console, 'log', () => {});
  const options = { settingsDeadlineMs: 300 };

  // Every process the queue starts through `execFile` is recorded with its arguments, then started by the real one.
  const realExecFile = childProcess.execFile;
  const started = [];
  childProcess.execFile = /** @type {typeof realExecFile} */ (/** @type {unknown} */ (Object.assign((...args) => {
    started.push(args);
    return Reflect.apply(realExecFile, undefined, args);
  }, {
    [promisify.custom]: (...args) => {
      started.push(args);
      return realExecFile[promisify.custom](...args);
    },
  })));
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.execFile = realExecFile;
    syncBuiltinESMExports();
  });
  // @ts-expect-error the query string loads a fresh module instance, which the checker cannot resolve
  const { main: recordedQueueMain } = await import('../../.agents/herdr/fabraik-queue/queue.mjs?settings-deadline');

  const readCode = await recordedQueueMain(['settings-read', '--home', home], options);
  assert.equal(readCode, 0);
  const [project, ...others] = JSON.parse(printed.mock.calls[0].arguments[0]).projects;
  assert.deepEqual(others, []);
  assert.ok(project.problem.includes('the queue reader timed out after 0.3 s'), `the read the deadline cut off is that project's problem, naming that deadline: ${project.problem}`);

  printed.mock.resetCalls();
  const saveCode = await recordedQueueMain(['settings-save', listed, 'seat.claude.oracle.model=opus', '--home', home], options);
  assert.equal(saveCode, 0);
  assert.deepEqual(printed.mock.calls.map(({ arguments: args }) => JSON.parse(args[0])), [{ saved: COMMIT }], 'the save outlasts the deadline');
  const writer = join(listed, 'scripts', 'settings.mjs');
  const writes = started.filter(([file, argv]) => file === process.execPath && argv[0] === writer && argv[1] === 'main');
  assert.deepEqual(writes.map(([, , startOptions]) => startOptions.timeout), [0], 'the writer is started with no deadline');
});

// Card #104 simplify, claim C: the cap is saved through the reader that serves the first registered repository, so a
// clone a Home enrolls has its cap saved by the Home's own script, never by a script in the clone.
// new behaviour
test('queue settings-cap saves the cap through the Home that enrolls the first registered repository', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  const replies = [{ command: 'machine', arg: 'cap=4', stdout: 'The cap is saved and applies at once.\n' }];
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  installSettingsReader(route.homeRepository, record, replies);
  installSettingsReader(route.clone, productRecord, replies);
  const { home } = releasedHome(t, [route.clone, route.homeRepository]);

  const set = spawnSync(process.execPath, [QUEUE, 'settings-cap', '4', '--home', home], { encoding: 'utf8' });
  assert.deepEqual({ status: set.status, stdout: set.stdout }, { status: 0, stdout: 'The cap is saved and applies at once.\n' }, set.stderr);
  assert.deepEqual(settingsCalls(record), [settingsCall(['machine', 'cap=4'], route.homeRepository)], "the Home's script saves the cap");
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled clone's own script is never run");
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

// --- Settings routes for the panel: project choices, pull requests, undo ---
//
// The stubs' output and the recorded arguments are written by hand from the queue contracts: the operand table, the
// outcome lines `settings.mjs pull` and `undo` print, and the documents `settings.mjs state` and `status --json` print.

const OUTCOME_COMMIT = 'e5'.repeat(20);
// The line `settings.mjs` prints when the pull request's branch needs the update guide, written out by hand.
const UPDATE_GUIDE_LINE = "This draft holds only the settings change. Before CI can pass, follow 'Settings chosen at install' in Fabraik's Update an install guide on this branch, then approve the head that results.";
const openedOutput = (number, ...tail) => [
  'Settings change for owner/project:', '- planApproval: false -> true', '  Plan approval is required again',
  `Opened draft pull request #${number} at ${OUTCOME_COMMIT}`, `node scripts/settings.mjs status --pull=${number}`, ...tail, '',
].join('\n');

// new behaviour
test("queue settings-read passes each project's choices and values, keeps an older reader's seats and refuses malformed choices", (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const PANEL_SETTINGS = {
    waitForOwner: 'on-screen', planApproval: true, claudeReviewFallback: { runtime: 'antigravity', model: 'claude-sonnet-5-5-high' },
    supplementalReviewer: null, greptile: true, herdr: false, docsSite: 'local', crossFamilyReview: true,
  };
  const PRIVATE = 'PRIVATE-NOTE-4821';
  const CHOICES = [
    { key: 'waitForOwner', value: 'always', tier: 2, direction: 'tighten' },
    { key: 'waitForOwner', value: 'when-needed', tier: 3, direction: 'loosen' },
    { key: 'planApproval', value: false, tier: 3, direction: 'loosen' },
    { key: 'claudeReviewFallback', value: null, tier: 2, direction: 'tighten' },
    { key: 'claudeReviewFallback', value: 'claude-opus-5-5-high', tier: 3, direction: 'change' },
    { key: 'supplementalReviewer', value: 'antigravity', tier: 2, direction: null },
  ];
  const withProject = (change) => JSON.stringify({ ...document, project: { ...document.project, ...change } });
  const full = (change = {}) => withProject({ settings: { ...PANEL_SETTINGS, coordinator: 'claude', jobHistory: PRIVATE }, choices: CHOICES, ...change });
  const [good, older, sweeping] = ['good', 'older', 'sweeping'].map((name) => join(base, name));
  installSettingsReader(good, record, [{ command: 'state', stdout: full() }]);
  installSettingsReader(older, record, [{ command: 'state', stdout: stubState({ cap: 3 }) }]);
  // A reader from a release before the sweep's retirement still prints its retired docSweep setting.
  installSettingsReader(sweeping, record, [{ command: 'state', stdout: full({ settings: { ...PANEL_SETTINGS, docSweep: true, coordinator: 'claude', jobHistory: PRIVATE } }) }]);
  const bad = (entry) => ({ choices: [{ ...CHOICES[0], ...entry }] });
  const malformed = {
    choicesString: { choices: 'x' },
    choiceNull: { choices: [null] },
    tierText: bad({ tier: '2' }),
    directionUnknown: bad({ direction: 'sideways' }),
    keyNotOffered: bad({ key: 'jobHistory' }),
    valueMissing: bad({ value: undefined }),
    valueObject: bad({ value: {} }),
    settingsArray: { settings: [] },
    settingsString: { settings: 'x' },
  };
  const folders = Object.entries(malformed).map(([name, change]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout: full(change) }]);
    return [name, folder];
  });
  const { home } = releasedHome(t, [good, older, sweeping, ...folders.map(([, folder]) => folder)]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  assert.ok(!read.stdout.includes(PRIVATE), 'a setting outside the panel keys is never printed');
  const projects = JSON.parse(read.stdout).projects;
  const byRepository = (repository) => projects.find((project) => project.repository === repository);
  const retired = byRepository(sweeping);
  assert.deepEqual({ problem: retired.problem, values: retired.values, choices: retired.choices }, { problem: undefined, values: { ...PANEL_SETTINGS, runtimes: ['claude', 'codex'] }, choices: CHOICES },
    "an older reader's retired docSweep is dropped and every other setting kept");
  const shown = byRepository(good);
  assert.deepEqual({ choices: shown.choices, values: shown.values, settings: shown.settings, seats: shown.seats },
    { choices: CHOICES, values: { ...PANEL_SETTINGS, runtimes: ['claude', 'codex'] }, settings: undefined, seats: stubSeats(60) });
  const former = byRepository(older);
  assert.deepEqual({ choices: former.choices, values: former.values, problem: former.problem, seats: former.seats },
    { choices: undefined, values: undefined, problem: undefined, seats: stubSeats(60) }, "an older reader's project still reads");
  for (const [name, folder] of folders) {
    const entry = byRepository(folder);
    assert.deepEqual({ name, problem: entry.problem, seats: entry.seats, choices: entry.choices, values: entry.values },
      { name, problem: NO_DOCUMENT, seats: undefined, choices: undefined, values: undefined });
  }
});

// Card #105 review repair R2b: a project whose reader prints choices has every panel value present and well formed and no
// choice twice; any other is that project's problem line, the others still read, and no `choices` still reads whatever its
// `settings` hold.
// new behaviour
test('queue settings-read refuses a panel value that is missing or malformed and a choice offered twice, keeping the other projects', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const PANEL_SETTINGS = {
    waitForOwner: 'on-screen', planApproval: true, claudeReviewFallback: { runtime: 'antigravity', model: 'claude-sonnet-5-5-high' },
    supplementalReviewer: null, greptile: true, herdr: false, docsSite: 'local', crossFamilyReview: true,
  };
  const CHOICES = [
    { key: 'waitForOwner', value: 'always', tier: 2, direction: 'tighten' },
    { key: 'planApproval', value: false, tier: 3, direction: 'loosen' },
    { key: 'claudeReviewFallback', value: null, tier: 2, direction: 'tighten' },
  ];
  const withProject = (change) => JSON.stringify({ ...document, project: { ...document.project, ...change } });
  const full = (change = {}) => withProject({ settings: PANEL_SETTINGS, choices: CHOICES, ...change });
  const [good, older] = ['good', 'older'].map((name) => join(base, name));
  installSettingsReader(good, record, [{ command: 'state', stdout: full() }]);
  // No `choices`: the project reads, whatever its `settings` hold.
  installSettingsReader(older, record, [{ command: 'state', stdout: withProject({ settings: { waitForOwner: 'sometimes', herdr: 'yes' } }) }]);
  const settingsWith = (change) => ({ settings: { ...PANEL_SETTINGS, ...change } });
  const without = (key) => ({ settings: Object.fromEntries(Object.entries(PANEL_SETTINGS).filter(([name]) => name !== key)) });
  const MODEL_NUMBER = { runtime: 'antigravity', model: 5 };
  const malformed = {
    settingsLeftOut: { settings: undefined },
    ...Object.fromEntries(Object.keys(PANEL_SETTINGS).map((key) => [`${key}Missing`, without(key)])),
    waitForOwnerUnknown: settingsWith({ waitForOwner: 'sometimes' }),
    planApprovalText: settingsWith({ planApproval: 'true' }),
    claudeReviewFallbackNumericModel: settingsWith({ claudeReviewFallback: MODEL_NUMBER }),
    claudeReviewFallbackText: settingsWith({ claudeReviewFallback: 'claude-opus-5-5-high' }),
    supplementalReviewerText: settingsWith({ supplementalReviewer: 'antigravity' }),
    supplementalReviewerNumericModel: settingsWith({ supplementalReviewer: MODEL_NUMBER }),
    greptileText: settingsWith({ greptile: 'yes' }),
    herdrNull: settingsWith({ herdr: null }),
    docsSiteUnknown: settingsWith({ docsSite: 'remote' }),
    crossFamilyReviewText: settingsWith({ crossFamilyReview: 'true' }),
    choiceTwice: { choices: [...CHOICES, { ...CHOICES[0], tier: 3 }] },
    planApprovalChoiceText: { choices: [{ key: 'planApproval', value: 'true', tier: 3, direction: 'loosen' }] },
    waitForOwnerChoiceTrue: { choices: [{ key: 'waitForOwner', value: true, tier: 2, direction: 'tighten' }] },
  };
  const folders = Object.entries(malformed).map(([name, change]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout: full(change) }]);
    return [name, folder];
  });
  const { home } = releasedHome(t, [good, older, ...folders.map(([, folder]) => folder)]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const projects = JSON.parse(read.stdout).projects;
  const byRepository = (repository) => projects.find((project) => project.repository === repository);
  const shownOf = ({ problem, seats, choices, values }) => ({ problem, seats, choices, values });
  assert.deepEqual(shownOf(byRepository(good)), { problem: undefined, seats: stubSeats(60), choices: CHOICES, values: { ...PANEL_SETTINGS, runtimes: ['claude', 'codex'] } },
    'the good project still prints all');
  assert.deepEqual({ problem: byRepository(older).problem, choices: byRepository(older).choices, values: byRepository(older).values }, { problem: undefined, choices: undefined, values: undefined },
    "a reader that prints no choices still reads, whatever its settings hold");
  const refused = { problem: NO_DOCUMENT, seats: undefined, choices: undefined, values: undefined };
  assert.deepEqual(Object.fromEntries(folders.map(([name, folder]) => [name, shownOf(byRepository(folder))])),
    Object.fromEntries(folders.map(([name]) => [name, refused])), 'each bad project is its problem line with no seats, choices or values');
});

// new behaviour
test('776 queue settings-read passes the default job runtime, reads a project without it, and refuses an unknown or uninstalled one', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const PANEL_SETTINGS = {
    waitForOwner: 'on-screen', planApproval: true, claudeReviewFallback: null, supplementalReviewer: null, greptile: true,
    herdr: false, docsSite: 'local', crossFamilyReview: true,
  };
  const CHOICES = [{ key: 'planApproval', value: false, tier: 3, direction: 'loosen' }];
  const offer = (value) => ({ key: 'defaultJobRuntime', value, tier: 2, direction: null });
  const CLAUDE_ONLY = { runtimes: ['claude'], seats: stubSeats(60).filter(({ runtime }) => runtime === 'claude') };
  // A document whose project holds `held` for the setting, where given, and is offered each of `offered` for it.
  /** @param {{ held?: unknown, offered?: unknown[], project?: object }} change */
  const state = ({ held, offered = [], project = {} }) => JSON.stringify({
    ...document, project: {
      ...document.project, ...project, settings: { ...PANEL_SETTINGS, ...(held === undefined ? {} : { defaultJobRuntime: held }) },
      choices: [...CHOICES, ...offered.map(offer)],
    },
  });
  const read = {
    unset: { held: null, offered: ['claude', 'codex'] },
    set: { held: 'codex', offered: [null, 'claude'] },
    older: {},
    claudeOnly: { project: CLAUDE_ONLY },
  };
  const unsupported = {
    heldAntigravity: { held: 'antigravity' },
    heldEmpty: { held: '' },
    heldTrue: { held: true },
    heldList: { held: ['codex'] },
    offeredAntigravity: { held: null, offered: ['antigravity'] },
    offeredTrue: { held: null, offered: [true] },
    heldUninstalled: { held: 'codex', project: CLAUDE_ONLY },
    offeredUninstalled: { held: null, offered: ['codex'], project: CLAUDE_ONLY },
  };
  const folders = Object.entries({ ...read, ...unsupported }).map(([name, change]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout: state(change) }]);
    return [name, folder];
  });
  const pulls = join(base, 'pulls');
  const change = (number, to) => pullDoc(number, { changes: [{ key: 'defaultJobRuntime', from: null, to }] });
  const rows = [change(1, 'codex'), change(2, 'antigravity')];
  mkdirSync(join(pulls, 'scripts'), { recursive: true });
  writeFileSync(join(pulls, 'scripts', 'settings.mjs'), pullsReader({
    record: join(base, 'pulls.jsonl'), events: join(base, 'events.log'), list: pullList([]), gate: null,
    reads: Object.fromEntries(rows.map((row) => [row.number, pullReply(row)])),
  }));
  const { home } = releasedHome(t, folders.map(([, folder]) => folder));
  const { home: pullsHome } = releasedHome(t, [pulls]);

  const done = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  const projects = JSON.parse(done.stdout).projects;
  const shown = Object.fromEntries(folders.map(([name, folder]) => {
    const { problem, seats, choices, values } = projects.find(({ repository }) => repository === folder);
    return [name, { problem, seats, choices, values }];
  }));
  const whole = (values, offered, seats = stubSeats(60)) => ({ problem: undefined, seats, choices: [...CHOICES, ...offered.map(offer)], values });
  const VALUES = { ...PANEL_SETTINGS, runtimes: ['claude', 'codex'] };
  assert.deepEqual({ unset: shown.unset, set: shown.set }, {
    unset: whole({ ...VALUES, defaultJobRuntime: null }, ['claude', 'codex']),
    set: whole({ ...VALUES, defaultJobRuntime: 'codex' }, [null, 'claude']),
  }, 'the value and its choices are passed through');
  assert.deepEqual(shown.older, whole(VALUES, []), 'a project without the setting still reads every other value');
  assert.ok(!Object.hasOwn(shown.older.values, 'defaultJobRuntime'), 'and its values hold none');
  assert.deepEqual(shown.claudeOnly, whole({ ...PANEL_SETTINGS, runtimes: ['claude'] }, [], CLAUDE_ONLY.seats),
    'the one-runtime project reads without the setting');
  const refused = { problem: NO_DOCUMENT, seats: undefined, choices: undefined, values: undefined };
  assert.deepEqual(Object.fromEntries(Object.keys(unsupported).map((name) => [name, shown[name]])),
    Object.fromEntries(Object.keys(unsupported).map((name) => [name, refused])), 'each unsupported runtime is its problem line');

  const run = spawnSync(process.execPath, [QUEUE, 'settings-pulls', pulls, '1', '2', '--home', pullsHome], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout).pulls, [rows[0], { number: 2, problem: NO_DOCUMENT }],
    'a pull request proposing an installed runtime is passed on, and any other value refused');
});

// new behaviour
test('queue settings-save and settings-pull map each project choice and refuse any other operand before running anything', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  installSettingsReader(listed, record, [
    { command: 'main', stdout: 'Nothing to save\n' },
    { command: 'pull', stdout: openedOutput(7) },
  ]);
  const { home } = releasedHome(t, [listed]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const OPUS_FALLBACK = 'claudeReviewFallback={"runtime":"antigravity","model":"claude-opus-5-5-high"}';
  const SEAT = 'seat.claude.oracle.model=opus';

  // [operands typed, arguments sent after the command]
  /** @type {[string[], string[]?][]} */
  const saves = [
    [['waitForOwner=always']], [['waitForOwner=on-screen']], [['waitForOwner=when-needed']],
    [['planApproval=true']], [['planApproval=false']],
    [['claudeReviewFallback=off'], ['claudeReviewFallback=default']],
    [['claudeReviewFallback=claude-opus-5-5-high'], [OPUS_FALLBACK]],
    [['claudeReviewFallback=claude-sonnet-5-5-low'], ['claudeReviewFallback={"runtime":"antigravity","model":"claude-sonnet-5-5-low"}']],
    [['supplementalReviewer=default']],
    [['supplementalReviewer=antigravity'], ['supplementalReviewer={"runtime":"antigravity"}']],
    [[SEAT, 'planApproval=false']],
    [['waitForOwner=always', 'claudeReviewFallback=off'], ['waitForOwner=always', 'claudeReviewFallback=default']],
  ];
  /** @type {[string[], string[]?][]} */
  const pulls = [
    ...saves.filter(([typed]) => !typed.includes(SEAT)),
    [['runtimes=claude'], ['runtimes=["claude"]']], [['runtimes=codex'], ['runtimes=["codex"]']],
    [['runtimes=claude,codex'], ['runtimes=["claude","codex"]']],
    [['herdr=true']], [['herdr=false']], [['greptile=true']], [['greptile=false']],
    [['docsSite=off']], [['docsSite=local']], [['docsSite=online']],
    [['crossFamilyReview=true']], [['crossFamilyReview=false'], ['crossFamilyReview=default']],
    [['waitForOwner=always', 'herdr=true', 'docsSite=local']],
  ];
  const expected = [];
  for (const [command, cases] of /** @type {[string, [string[], string[]?][]][]} */ ([['settings-save', saves], ['settings-pull', pulls]])) {
    for (const [typed, sent = typed] of cases) {
      const done = queue(command, listed, ...typed);
      assert.equal(done.status, 0, `${command} ${typed.join(' ')}: ${done.stderr}`);
      expected.push(settingsCall([command === 'settings-save' ? 'main' : 'pull', ...sent], listed));
      if (command === 'settings-save' && typed.includes(SEAT)) expected.push(settingsCall(['state'], listed));
    }
  }
  assert.deepEqual(settingsCalls(record), expected.sort(), 'each operand is sent as the table says');

  const refusedSaves = [
    ['jobHistory=true'], ['coordinator=x'], ['herdr=true'], ['runtimes=claude'], ['docsSite=off'], ['crossFamilyReview=true'],
    ['waitForOwner=-always'], ['waitForOwner=sometimes'], ['waitForOwner=default'], ['waitForOwner'],
    ['planApproval=yes'], ['planApproval=True'],
    ['claudeReviewFallback='], ['claudeReviewFallback=-opus'], ['claudeReviewFallback=op us'], ['claudeReviewFallback=--clone=/x'],
    ['supplementalReviewer=off'], ['supplementalReviewer=gemini'],
    ['planApproval=true', 'jobHistory=true'], ['--project=x'], ['planApproval=true', '--project=x'],
  ];
  const refusedPulls = [
    [], ['jobHistory=true'], ['coordinator=x'], ['version=2'], ['deliveryLane=x'], [SEAT], ['planApproval=true', SEAT],
    ['herdr=yes'], ['herdr=1'], ['greptile=-true'], ['runtimes=antigravity'], ['runtimes=claude,'], ['runtimes=Claude'],
    ['docsSite=on'], ['docsSite=ONLINE'], ['crossFamilyReview=default'], ['crossFamilyReview=yes'],
    ['waitForOwner=-always'], ['planApproval=true', '--clone=/x'],
  ];
  for (const [command, shapes] of [['settings-save', refusedSaves], ['settings-pull', refusedPulls]]) {
    for (const operands of shapes) {
      const refused = queue(command, listed, ...operands);
      assert.deepEqual({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr },
        { status: 2, stdout: '', stderr: QUEUE_USAGE }, JSON.stringify([command, ...operands]));
    }
  }
  assert.equal(settingsCalls(record).length, expected.length, 'a refused shape runs no settings reader');
});

// new behaviour
test('776 queue settings-save and settings-pull map the default job runtime and refuse any other value', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  installSettingsReader(listed, record, [
    { command: 'main', stdout: 'Nothing to save\n' },
    { command: 'pull', stdout: openedOutput(7) },
  ]);
  const { home } = releasedHome(t, [listed]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const COMMANDS = [['settings-save', 'main'], ['settings-pull', 'pull']];

  const expected = [];
  for (const [command, sent] of COMMANDS) {
    for (const value of ['claude', 'codex', 'default']) {
      const done = queue(command, listed, `defaultJobRuntime=${value}`);
      assert.equal(done.status, 0, `${command} ${value}: ${done.stderr}`);
      expected.push(settingsCall([sent, `defaultJobRuntime=${value}`], listed));
    }
  }
  assert.deepEqual(settingsCalls(record), expected.sort(), 'each runtime is sent as typed');

  const refusedOperands = ['defaultJobRuntime=antigravity', 'defaultJobRuntime=null', 'defaultJobRuntime=', 'defaultJobRuntime=Codex',
    'defaultJobRuntime=-codex', 'defaultJobRuntime'];
  for (const [command] of COMMANDS) {
    for (const operand of refusedOperands) {
      const refused = queue(command, listed, operand);
      assert.deepEqual({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr },
        { status: 2, stdout: '', stderr: QUEUE_USAGE }, `${command} ${operand}`);
    }
  }
  assert.equal(settingsCalls(record).length, expected.length, 'a refused value runs no settings reader');
});

// new behaviour
test('queue settings-pull and settings-undo run through the Home that enrolls the clone and report opened, unconfirmed and unseen pull requests', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  const listed = join(base, 'listed');
  const unlisted = join(base, 'unlisted');
  const COMMIT = 'a1'.repeat(20);
  const WARNING = 'settings: the private ref refs/fabraik/settings-pull could not be removed';
  const replies = [
    { command: 'pull', arg: 'planApproval=true', stdout: openedOutput(7) },
    { command: 'pull', arg: 'planApproval=false', status: 1, stdout: 'Opened #8, but its head could not be confirmed: node scripts/settings.mjs status --pull=8\n' },
    { command: 'pull', arg: 'waitForOwner=always', status: 1,
      stdout: 'Pushed settings/0123456789abcdef to owner/project, but no pull request was confirmed: check that branch for a draft before running pull again\n' },
    { command: 'pull', arg: 'waitForOwner=on-screen', status: 1, stdout: openedOutput(9),
      stderr: `Checking main\nOpening the draft pull request\n${WARNING}\nsettings: remove it by hand\n` },
    { command: 'pull', arg: 'herdr=true', stdout: openedOutput(10, UPDATE_GUIDE_LINE) },
    { command: 'pull', arg: 'greptile=true', status: 1, stderr: 'Checking main\nsettings: refused one\nsettings: refused two\n' },
    { command: 'undo', arg: COMMIT, stdout: openedOutput(11) },
  ];
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  installSettingsReader(route.homeRepository, record, replies);
  installSettingsReader(route.clone, productRecord, replies);
  installSettingsReader(listed, record, replies);
  const { home } = releasedHome(t, [listed, route.homeRepository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const outcome = ({ status, stdout }) => ({ status, printed: stdout === '' ? undefined : JSON.parse(stdout) });
  const PAIR = [`--project=${ENROLLED}`, `--clone=${route.clone}`];

  const opened = queue('settings-pull', route.clone, 'planApproval=true');
  assert.deepEqual(outcome(opened), { status: 0, printed: { pull: 7 } }, opened.stderr);
  assert.equal(opened.stdout.trim(), '{"pull":7}', 'one JSON line');
  const unconfirmed = queue('settings-pull', route.clone, 'planApproval=false');
  assert.deepEqual(outcome(unconfirmed), { status: 0, printed: { pull: 8, unconfirmed: true } }, unconfirmed.stderr);
  const unseen = queue('settings-pull', route.clone, 'waitForOwner=always');
  assert.deepEqual(outcome(unseen), { status: 0, printed: { pull: null } }, unseen.stderr);
  const warned = queue('settings-pull', route.clone, 'waitForOwner=on-screen');
  assert.deepEqual(outcome(warned), { status: 0, printed: { pull: 9, warning: WARNING } }, warned.stderr);
  const guided = queue('settings-pull', route.clone, 'herdr=true');
  assert.deepEqual(outcome(guided), { status: 0, printed: { pull: 10, branchWork: true } }, guided.stderr);
  const undone = queue('settings-undo', route.clone, COMMIT);
  assert.deepEqual(outcome(undone), { status: 0, printed: { pull: 11 } }, undone.stderr);
  const failed = queue('settings-pull', route.clone, 'greptile=true');
  assert.deepEqual({ status: failed.status, stdout: failed.stdout }, { status: 1, stdout: '' });
  assert.ok(failed.stderr.includes('settings: refused one settings: refused two'), failed.stderr);
  const standalone = queue('settings-pull', listed, 'planApproval=true');
  assert.deepEqual(outcome(standalone), { status: 0, printed: { pull: 7 } }, standalone.stderr);

  assert.deepEqual(settingsCalls(record), [
    settingsCall(['pull', 'planApproval=true', ...PAIR], route.homeRepository),
    settingsCall(['pull', 'planApproval=false', ...PAIR], route.homeRepository),
    settingsCall(['pull', 'waitForOwner=always', ...PAIR], route.homeRepository),
    settingsCall(['pull', 'waitForOwner=on-screen', ...PAIR], route.homeRepository),
    settingsCall(['pull', 'herdr=true', ...PAIR], route.homeRepository),
    settingsCall(['undo', COMMIT, ...PAIR], route.homeRepository),
    settingsCall(['pull', 'greptile=true', ...PAIR], route.homeRepository),
    settingsCall(['pull', 'planApproval=true'], listed),
  ].sort());
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");

  const before = recordedCalls(record).length;
  for (const shape of [['settings-undo', listed], ['settings-undo', listed, 'abc123'], ['settings-undo', listed, COMMIT.toUpperCase()],
    ['settings-undo', listed, `${COMMIT}a`], ['settings-undo', listed, 'b2'.repeat(32)], ['settings-undo', listed, COMMIT, 'x'],
    ['settings-undo', listed, '--x']]) {
    const refused = queue(...shape);
    assert.deepEqual({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr }, { status: 2, stdout: '', stderr: QUEUE_USAGE }, JSON.stringify(shape));
  }
  for (const shape of [['settings-pull', unlisted, 'planApproval=true'], ['settings-undo', unlisted, COMMIT]]) {
    const elsewhere = queue(...shape);
    assert.equal(elsewhere.status, 1, elsewhere.stderr);
    assert.equal(elsewhere.stdout, '');
    assert.ok(elsewhere.stderr.includes(`the machine record does not list ${unlisted}`), elsewhere.stderr);
  }
  assert.equal(recordedCalls(record).length, before, 'a refused shape and an unlisted repository run no settings reader');
});

// A reader stub for `status --json` (no `--pull`: the list) and `status --json --pull=<n>`, which records each call to
// `record`. Where `gate` lists the numbers in the order they must be read, each read logs `start <n>` to `events`, waits
// until every read of its batch of four has started (at most 10 s, so a reader that starts fewer fails by assertion and
// cannot hang), then logs `end <n>`.
function pullsReader({ record, events, list, reads, gate }) {
  return [
    "import { appendFileSync, readFileSync } from 'node:fs';",
    "import { setTimeout as sleep } from 'node:timers/promises';",
    'const args = process.argv.slice(2);',
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');`,
    `const list = ${JSON.stringify(list)};`,
    `const reads = ${JSON.stringify(reads)};`,
    `const gate = ${JSON.stringify(gate)};`,
    `const events = ${JSON.stringify(events)};`,
    "const pull = args.find((arg) => arg.startsWith('--pull='))?.slice('--pull='.length);",
    'const reply = pull === undefined ? list : reads[pull] ?? reads.default;',
    "if (args[0] !== 'status' || !args.includes('--json') || reply === undefined) { process.stderr.write('this stub takes no ' + args.join(' ')); process.exit(3); }",
    'if (pull !== undefined && gate !== null) {',
    '  const at = gate.indexOf(Number(pull));',
    '  const batch = gate.slice(at - (at % 4), at - (at % 4) + 4);',
    "  appendFileSync(events, `start ${pull}\\n`);",
    "  const started = () => { const seen = readFileSync(events, 'utf8').split('\\n'); return batch.every((number) => seen.includes(`start ${number}`)); };",
    '  for (let waited = 0; waited < 10000 && !started(); waited += 10) await sleep(10);',
    "  appendFileSync(events, `end ${pull}\\n`);",
    '}',
    'process.stderr.write(reply.stderr ?? "");',
    'process.stdout.write(reply.stdout ?? "");',
    'process.exitCode = reply.status ?? 0;',
    '',
  ].join('\n');
}

const pullList = (pulls) => ({ stdout: `${JSON.stringify({ repository: PULLS_REPOSITORY, pulls })}\n` });

const pullReply = (document, fields = {}) => ({ stdout: `${JSON.stringify(document)}\n`, ...fields });

// new behaviour
test('queue settings-pulls reads named then listed pull requests four at a time, and one failed or hostile read leaves the others', (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const productRecord = join(base, 'product-settings.jsonl');
  const events = join(base, 'events.log');
  const listed = join(base, 'listed');
  const unlisted = join(base, 'unlisted');
  const FALLBACK_TO = { runtime: 'antigravity', model: 'claude-opus-5-5-high' };
  const install = (folder, recorded, options) => {
    mkdirSync(join(folder, 'scripts'), { recursive: true });
    writeFileSync(join(folder, 'scripts', 'settings.mjs'), pullsReader({ record: recorded, events, list: pullList([]), gate: null, ...options }));
  };
  const reads = {
    1: pullReply(pullDoc(1, { changes: [{ key: 'waitForOwner', from: 'always', to: 'when-needed' },
      { key: 'claudeReviewFallback', from: null, to: FALLBACK_TO }, { key: 'runtimes', from: ['claude'], to: ['claude', 'codex'] }] })),
    2: pullReply(pullDoc(2, { changes: [{ key: 'planApproval', from: false, to: true }, { key: 'jobHistory', from: 'a', to: 'b' }] })),
    3: pullReply(pullDoc(3, { state: 'no-settings-change', hold: null, changes: [] }), { status: 1 }),
    4: pullReply(pullDoc(4, { state: 'applied', hold: null })),
    5: pullReply(pullDoc(5, { state: 'merged-not-read-back', hold: null })),
    6: pullReply(pullDoc(6, { state: 'closed', hold: null })),
    7: pullReply(pullDoc(7, { hold: 'approved' })),
    8: pullReply(pullDoc(8, { hold: 'none' })),
    9: pullReply({ ...pullDoc(9), number: '9' }),
    10: pullReply(pullDoc(10, { state: 5 })),
    11: pullReply(pullDoc(11, { changes: 'all' })),
    12: pullReply(pullDoc(12, { url: 'javascript:alert(1)' })),
    13: pullReply(pullDoc(13, { url: 'https://example.com/pull/13/login' })),
    14: pullReply(pullDoc(14, { url: pullUrl(15) })),
    15: { stdout: 'this is not json\n' },
    16: { status: 1, stderr: 'Fetching\nsettings: pull request #16 is not from standin/settings\n' },
    17: pullReply(pullDoc(17, { url: 'http://github.com/standin/settings/pull/17' })),
    18: pullReply(pullDoc(18, { url: `${pullUrl(18)}/files` })),
    19: pullReply(pullDoc(19, { hold: 'maybe' })),
    20: pullReply(pullDoc(20, { state: 'exploded' })),
  };
  install(listed, record, { reads });
  const { home } = releasedHome(t, [listed, route.homeRepository]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, 'settings-pulls', ...args, '--home', home], { encoding: 'utf8' });
  const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => String(from + index));
  const callShape = (args) => [...args].sort();

  const named = queue(listed, ...numbers(1, 8));
  assert.equal(named.status, 0, named.stderr);
  assert.deepEqual(JSON.parse(named.stdout), { pulls: [
    pullDoc(1, { changes: [{ key: 'waitForOwner', from: 'always', to: 'when-needed' },
      { key: 'claudeReviewFallback', from: null, to: FALLBACK_TO }, { key: 'runtimes', from: ['claude'], to: ['claude', 'codex'] }] }),
    pullDoc(2, { changes: [{ key: 'planApproval', from: false, to: true }], other: true }),
    pullDoc(4, { state: 'applied', hold: null }),
    pullDoc(5, { state: 'merged-not-read-back', hold: null }),
    pullDoc(6, { state: 'closed', hold: null }),
    pullDoc(7, { hold: 'approved' }),
    pullDoc(8, { hold: 'none' }),
  ] }, 'each read keeps its fields and panel changes, and a pull request with no settings change is left out');

  const hostile = queue(listed, ...numbers(9, 20));
  assert.equal(hostile.status, 0, hostile.stderr);
  const problems = JSON.parse(hostile.stdout);
  assert.deepEqual(Object.keys(problems), ['pulls'], 'twelve reads leave nothing unread');
  assert.deepEqual(problems.pulls.map((entry) => Object.keys(entry).sort()), numbers(9, 20).map(() => ['number', 'problem']),
    'a failed or hostile read is its number and a problem, with no link');
  assert.deepEqual(problems.pulls.map(({ number }) => number), numbers(9, 20).map(Number));
  assert.ok(problems.pulls.every(({ problem }) => typeof problem === 'string' && problem !== ''), hostile.stdout);
  assert.ok(problems.pulls[7].problem.includes('settings: pull request #16 is not from standin/settings'), 'the reader\'s own line is the cause');
  for (const hidden of ['javascript:', 'example.com', 'this is not json']) assert.ok(!hostile.stdout.includes(hidden), `${hidden} is never echoed`);

  // Twelve reads fill three batches of four exactly: the named 20 first and once, then the newest listed.
  const LISTED = Array.from({ length: 14 }, (_, index) => 30 - index);
  const ORDER = [20, ...LISTED.filter((number) => number !== 20).slice(0, 11)];
  const gated = join(base, 'gated');
  // Each read answers with its own number's document.
  const gatedReads = Object.fromEntries(ORDER.map((number) => [number, pullReply(pullDoc(number))]));
  install(gated, join(base, 'gated.jsonl'), { list: pullList(LISTED), gate: ORDER, reads: gatedReads });
  const { home: gatedHome } = releasedHome(t, [gated]);
  const many = spawnSync(process.execPath, [QUEUE, 'settings-pulls', gated, '20', '--home', gatedHome], { encoding: 'utf8' });
  assert.equal(many.status, 0, many.stderr);
  assert.deepEqual(JSON.parse(many.stdout), { pulls: ORDER.map((number) => pullDoc(number)), more: 2 });
  const log = readFileSync(events, 'utf8').split('\n').filter(Boolean).map((line) => line.split(' '));
  const started = log.filter(([kind]) => kind === 'start').map(([, number]) => Number(number));
  assert.deepEqual([...started].sort((a, b) => a - b), [...ORDER].sort((a, b) => a - b), 'twelve reads, each once, the named one among them');
  assert.deepEqual(started.slice(0, 4).sort((a, b) => a - b), ORDER.slice(0, 4).sort((a, b) => a - b), 'the named number is read in the first batch');
  let open = 0;
  let mostOpen = 0;
  for (const [kind] of log) {
    open += kind === 'start' ? 1 : -1;
    mostOpen = Math.max(mostOpen, open);
  }
  assert.equal(mostOpen, 4, 'exactly four reads are open at once');
  const gatedCalls = recordedCalls(join(base, 'gated.jsonl')).map(({ args }) => callShape(args));
  assert.deepEqual(gatedCalls.sort(), [['--json', 'status'], ...ORDER.map((number) => ['--json', `--pull=${number}`, 'status'])].sort(),
    'one list and each read once');

  // Through the Home that enrolls the clone, with the pair on every call; a failed list is the command's failure.
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  install(route.homeRepository, record, { list: pullList([7, 6, 5]), reads: Object.fromEntries([5, 6, 7].map((number) => [number, pullReply(pullDoc(number))])) });
  install(route.clone, productRecord, { reads });
  const before = recordedCalls(record).length;
  const enrolled = queue(route.clone, '5');
  assert.equal(enrolled.status, 0, enrolled.stderr);
  assert.deepEqual(JSON.parse(enrolled.stdout).pulls.map(({ number }) => number), [5, 7, 6]);
  const PAIR = [`--project=${ENROLLED}`, `--clone=${route.clone}`];
  assert.deepEqual(recordedCalls(record).slice(before).map(({ args, cwd }) => JSON.stringify({ args: callShape(args), cwd })).sort(),
    [['--json', 'status'], ['--json', '--pull=5', 'status'], ['--json', '--pull=6', 'status'], ['--json', '--pull=7', 'status']]
      .map((args) => JSON.stringify({ args: callShape([...args, ...PAIR]), cwd: route.homeRepository })).sort());
  assert.deepEqual(recordedCalls(productRecord), [], "the enrolled product's own script is never run");

  install(listed, record, { list: { status: 1, stderr: 'settings: the open list is not whole\n' }, reads });
  const failedList = queue(listed);
  assert.deepEqual({ status: failedList.status, stdout: failedList.stdout }, { status: 1, stdout: '' });
  assert.ok(failedList.stderr.includes('settings: the open list is not whole'), failedList.stderr);
  const afterList = recordedCalls(record).length;
  for (const operands of [[listed, '0'], [listed, '01'], [listed, '-1'], [listed, 'x'], [listed, '1.5'], [listed, '--pull=1'], []]) {
    const refused = queue(...operands);
    assert.deepEqual({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr }, { status: 2, stdout: '', stderr: QUEUE_USAGE }, JSON.stringify(operands));
  }
  const elsewhere = queue(unlisted);
  assert.equal(elsewhere.status, 1, elsewhere.stderr);
  assert.ok(elsewhere.stderr.includes(`the machine record does not list ${unlisted}`), elsewhere.stderr);
  assert.equal(recordedCalls(record).length, afterList, 'a refused shape and an unlisted repository run no settings reader');
});

// Card #105 review repair R2a: each link lies under the repository address the list names and each value and hold is one its
// setting and state can have; one bad row is its number and the no-document sentence, its siblings printed whole.
// new behaviour
test('queue settings-pulls ties each link to the listed repository and refuses a value or hold its setting cannot have, keeping the valid rows', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  const FALLBACK = { runtime: 'antigravity', model: 'claude-opus-5-5-high' };
  const REVIEWER = { runtime: 'antigravity', model: 'gemini-3-pro' };
  const change = (key, from, to) => ({ changes: [{ key, from, to }] });
  const own = (number) => pullUrl(number);
  // Valid rows: all ten keys with a right value, the fallback and reviewer null and set, and hold `unknown`.
  /** @type {Record<number, object>} */
  const valid = {
    1: { hold: 'unknown', changes: [{ key: 'waitForOwner', from: 'always', to: 'on-screen' }, { key: 'planApproval', from: false, to: true }] },
    2: { changes: [{ key: 'claudeReviewFallback', from: null, to: FALLBACK }, { key: 'supplementalReviewer', from: null, to: REVIEWER }] },
    3: { changes: [{ key: 'claudeReviewFallback', from: FALLBACK, to: null }, { key: 'supplementalReviewer', from: REVIEWER, to: null }] },
    4: { changes: [{ key: 'greptile', from: false, to: true }, { key: 'herdr', from: true, to: false }] },
    5: { changes: [{ key: 'docsSite', from: 'off', to: 'online' }, { key: 'crossFamilyReview', from: false, to: true }, { key: 'runtimes', from: ['claude'], to: ['claude', 'codex'] }] },
    6: { state: 'applied', hold: null, ...change('docsSite', 'local', 'off') },
  };
  /** @type {Record<number, object>} */
  const bad = {
    7: { url: [own(7)] }, 8: { url: `${own(8)}/files` }, 9: { url: 9 }, 10: { url: undefined },
    11: { url: `https://example.com/standin/settings/pull/11` }, 12: { url: 'https://github.com/other/settings/pull/12' },
    13: { url: 'https://github.com/standin/other/pull/13' }, 14: { url: 'https://github.com:8443/standin/settings/pull/14' },
    15: { hold: null }, 16: { state: 'applied', hold: 'owed' },
    17: change('waitForOwner', 'sometimes', 'always'), 18: change('planApproval', false, 'true'),
    19: change('claudeReviewFallback', { runtime: 'antigravity', model: 5 }, null), 20: change('supplementalReviewer', null, 'antigravity'),
    21: change('greptile', 'true', true), 22: change('herdr', true, 1),
    24: change('docsSite', 'off', 'remote'), 25: change('crossFamilyReview', 'yes', true),
    26: change('runtimes', ['claude'], []), 27: change('runtimes', ['claude'], ['claude', 'claude']),
    28: change('runtimes', ['claude', 'gemini'], ['claude']), 29: change('runtimes', ['claude'], 'claude'),
    30: { changes: [{ key: 'planApproval', from: false, to: true }, { key: 'planApproval', from: true, to: false }] },
    // Last, so that the command failing on it hides only its own batch.
    31: { url: { toString: 1 } },
  };
  const rows = { ...valid, ...bad };
  const reads = Object.fromEntries(Object.entries(rows).map(([number, fields]) => [number, pullReply(pullDoc(Number(number), fields))]));
  const install = (folder, recorded, list) => {
    mkdirSync(join(folder, 'scripts'), { recursive: true });
    writeFileSync(join(folder, 'scripts', 'settings.mjs'), pullsReader({ record: recorded, events: join(base, 'events.log'), list, reads, gate: null }));
  };
  install(listed, record, pullList([]));
  const { home } = releasedHome(t, [listed]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, 'settings-pulls', ...args, '--home', home], { encoding: 'utf8' });

  const numbers = Object.keys(rows);
  const seen = {};
  for (let at = 0; at < numbers.length; at += 12) {
    const batch = numbers.slice(at, at + 12);
    const run = queue(listed, ...batch);
    const printed = run.status === 0 ? Object.fromEntries(JSON.parse(run.stdout).pulls.map((row) => [row.number, row])) : {};
    for (const number of batch) seen[number] = run.status === 0 ? printed[number] : `the command failed: ${run.stderr.trim().split('\n')[0]}`;
  }
  const expected = Object.fromEntries(numbers.map((number) => [number, Object.hasOwn(valid, number)
    ? pullDoc(Number(number), valid[number]) : { number: Number(number), problem: NO_DOCUMENT }]));
  assert.deepEqual(seen, expected, 'each bad row is its number and the no-document sentence, each valid row of its batch printed whole');

  // A list without a valid address is the command's failure, and no pull request is read.
  const lists = {
    noRepository: { pulls: [] }, repositoryArray: { repository: [PULLS_REPOSITORY], pulls: [] }, http: { repository: 'http://github.com/standin/settings', pulls: [] },
    thirdPart: { repository: `${PULLS_REPOSITORY}/extra`, pulls: [] }, script: { repository: 'javascript:alert(1)', pulls: [] },
  };
  const outcomes = {};
  for (const [name, list] of Object.entries(lists)) {
    const folder = join(base, name);
    const recorded = join(base, `${name}.jsonl`);
    install(folder, recorded, { stdout: `${JSON.stringify(list)}\n` });
    const { home: listHome } = releasedHome(t, [folder]);
    const run = spawnSync(process.execPath, [QUEUE, 'settings-pulls', folder, '1', '--home', listHome], { encoding: 'utf8' });
    outcomes[name] = { status: run.status, stdout: run.stdout, said: run.stderr.includes(NO_DOCUMENT), calls: recordedCalls(recorded).length };
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.keys(lists).map((name) => [name, { status: 1, stdout: '', said: true, calls: 1 }])),
    'each list without a valid repository fails with the no-document sentence after the one list read');
});

// Card #105 review repair R5e: a pull request is left out as changing no setting, or shown, only on a whole reply; only one
// merged but not read back may name no change.
// new behaviour
test('queue settings-pulls shows a pull request or leaves it out only on a whole reply', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const listed = join(base, 'listed');
  const LEFT_OUT = 'left out';
  const nothing = (number, fields = {}) => pullReply(pullDoc(number, { state: 'no-settings-change', hold: null, changes: [], ...fields }), { status: 1 });
  const refused = (number) => ({ number, problem: NO_DOCUMENT });
  const unread = pullDoc(16, { state: 'merged-not-read-back', hold: null, changes: [] });
  /** @type {Record<number, [object, unknown]>} */
  const rows = {
    1: [nothing(1), LEFT_OUT],
    2: [pullReply({ state: 'no-settings-change' }, { status: 1 }), refused(2)],
    3: [nothing(3, { number: 99 }), refused(3)],
    4: [nothing(4, { number: undefined }), refused(4)],
    5: [nothing(5, { url: 'https://github.com/standin/other/pull/5' }), refused(5)],
    6: [nothing(6, { url: undefined }), refused(6)],
    7: [nothing(7, { hold: 'owed' }), refused(7)],
    8: [nothing(8, { hold: undefined }), refused(8)],
    9: [nothing(9, { changes: [{ key: 'planApproval', from: false, to: true }] }), refused(9)],
    10: [nothing(10, { changes: undefined }), refused(10)],
    11: [nothing(11, { changes: {} }), refused(11)],
    12: [nothing(12, { url: pullUrl(13) }), refused(12)],
    13: [pullReply(pullDoc(13, { changes: [] })), refused(13)],
    14: [pullReply(pullDoc(14, { state: 'applied', hold: null, changes: [] })), refused(14)],
    15: [pullReply(pullDoc(15, { state: 'closed', hold: null, changes: [] })), refused(15)],
    16: [pullReply(unread), unread],
    17: [pullReply(pullDoc(17, { state: 'no-settings-change', hold: null, changes: [] })), refused(17)],
  };
  const reads = Object.fromEntries(Object.entries(rows).map(([number, [reply]]) => [number, reply]));
  mkdirSync(join(listed, 'scripts'), { recursive: true });
  writeFileSync(join(listed, 'scripts', 'settings.mjs'), pullsReader({ record: join(base, 'settings.jsonl'), events: join(base, 'events.log'), list: pullList([]), reads, gate: null }));
  const { home } = releasedHome(t, [listed]);

  const numbers = Object.keys(rows);
  const seen = {};
  for (let at = 0; at < numbers.length; at += 12) {
    const batch = numbers.slice(at, at + 12);
    const run = spawnSync(process.execPath, [QUEUE, 'settings-pulls', listed, ...batch, '--home', home], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const printed = new Map(JSON.parse(run.stdout).pulls.map((row) => [String(row.number), row]));
    for (const number of batch) seen[number] = printed.get(number) ?? LEFT_OUT;
  }
  assert.deepEqual(seen, Object.fromEntries(Object.entries(rows).map(([number, [, expected]]) => [number, expected])),
    'only a whole reply with no change is left out, and only one merged but not read back is shown with none');
});

// Card #105 review repair R5f: a reviewer runs on Antigravity, the Claude fallback on a model its own schema lists, so the
// queue command refuses any other, held, offered or proposed.
// new behaviour
test('queue settings-read and settings-pulls refuse a reviewer the reader does not support', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const document = JSON.parse(stubState({ cap: 3 }));
  const LISTED = 'claude-opus-5-5-high';
  const FALLBACK = { runtime: 'antigravity', model: LISTED };
  const REVIEWER = { runtime: 'antigravity', model: 'a-model-in-no-list' };
  const SETTINGS = {
    waitForOwner: 'on-screen', planApproval: true, claudeReviewFallback: FALLBACK, supplementalReviewer: REVIEWER,
    greptile: true, herdr: false, docsSite: 'local', crossFamilyReview: true,
  };
  const offer = (key, value) => ({ key, value, tier: 3, direction: null });
  const CHOICES = [
    { ...offer('claudeReviewFallback', null), direction: 'tighten' }, { ...offer('claudeReviewFallback', 'claude-sonnet-5-5-low'), direction: 'change' },
    offer('supplementalReviewer', null), offer('supplementalReviewer', 'antigravity'),
  ];
  const state = ({ settings = {}, choices = CHOICES, schema = {} }) => JSON.stringify({
    ...document, schema: { ...document.schema, ...schema }, project: { ...document.project, settings: { ...SETTINGS, ...settings }, choices },
  });
  const unsupported = {
    fallbackOnCodex: { settings: { claudeReviewFallback: { ...FALLBACK, runtime: 'codex' } } },
    reviewerOnCodex: { settings: { supplementalReviewer: { ...REVIEWER, runtime: 'codex' } } },
    // A model another project's schema lists, but not this one's.
    fallbackModelNotListed: { schema: { claudeFallbackModels: STUB_SCHEMA.claudeFallbackModels.filter((model) => model !== LISTED) } },
    fallbackOfferedNotListed: { choices: [offer('claudeReviewFallback', 'claude-haiku-5-5-low')] },
    reviewerOfferedOnCodex: { choices: [offer('supplementalReviewer', 'codex')] },
  };
  const folders = Object.entries({ good: {}, ...unsupported }).map(([name, change]) => {
    const folder = join(base, name);
    installSettingsReader(folder, record, [{ command: 'state', stdout: state(change) }]);
    return [name, folder];
  });
  const pulls = join(base, 'pulls');
  const change = (number, key, to) => pullDoc(number, { changes: [{ key, from: null, to }] });
  const onCodex = [change(1, 'claudeReviewFallback', { ...FALLBACK, runtime: 'codex' }), change(2, 'supplementalReviewer', { ...REVIEWER, runtime: 'codex' })];
  const onAntigravity = [change(3, 'claudeReviewFallback', FALLBACK), change(4, 'supplementalReviewer', REVIEWER)];
  mkdirSync(join(pulls, 'scripts'), { recursive: true });
  writeFileSync(join(pulls, 'scripts', 'settings.mjs'), pullsReader({
    record: join(base, 'pulls.jsonl'), events: join(base, 'events.log'), list: pullList([]), gate: null,
    reads: Object.fromEntries([...onCodex, ...onAntigravity].map((row) => [row.number, pullReply(row)])),
  }));
  const { home } = releasedHome(t, folders.map(([, folder]) => folder));
  const { home: pullsHome } = releasedHome(t, [pulls]);

  const read = spawnSync(process.execPath, [QUEUE, 'settings-read', '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const projects = JSON.parse(read.stdout).projects;
  const shown = Object.fromEntries(folders.map(([name, folder]) => {
    const { problem, choices, values } = projects.find(({ repository }) => repository === folder);
    return [name, { problem, choices, values }];
  }));
  const run = spawnSync(process.execPath, [QUEUE, 'settings-pulls', pulls, '1', '2', '3', '4', '--home', pullsHome], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual({ projects: shown, pulls: JSON.parse(run.stdout).pulls }, {
    projects: {
      good: { problem: undefined, choices: CHOICES, values: { ...SETTINGS, runtimes: ['claude', 'codex'] } },
      ...Object.fromEntries(Object.keys(unsupported).map((name) => [name, { problem: NO_DOCUMENT, choices: undefined, values: undefined }])),
    },
    pulls: [{ number: 1, problem: NO_DOCUMENT }, { number: 2, problem: NO_DOCUMENT }, ...onAntigravity],
  }, 'a reviewer outside what the reader supports is the no-document problem, and a supported one is printed whole');
});

// Card #105 review repair R2c: nothing a broken reader printed is shown for pull, undo or the pull list, and a push that may
// have landed is told apart from a refusal.
// new behaviour
test('queue settings-pull, settings-undo and settings-pulls never show what a broken reader printed, and tell a push that may have landed from a refusal', (t) => {
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-settings-'));
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  const failing = join(base, 'failing');
  const MARKER = 'PRIVATE-MARKER-7316';
  const [BROKEN, PUSHED, REFUSED, USAGE_EXIT] = ['a1', 'b2', 'c3', 'd4'].map((pair) => pair.repeat(20));
  const NOT_PUSHED = 'settings: settings/0123456789abcdef could not be pushed to owner/project, so no pull request was opened; check for that branch before running pull again.';
  const REFUSAL = 'settings: refused for a stated reason';
  const USAGE_TEXT = 'usage: node scripts/settings.mjs pull <key>=<value>...';
  const refusal = { status: 1, stdout: `${MARKER} raw out\n`, stderr: `${MARKER} before\n${REFUSAL}\n${MARKER} after\n` };
  const replies = [
    { command: 'pull', arg: 'planApproval=true', status: 1, stdout: `${MARKER}\n`, stderr: `${MARKER}\n` },
    { command: 'undo', arg: BROKEN, status: 1, stdout: `${MARKER}\n`, stderr: `${MARKER}\n` },
    { command: 'pull', arg: 'planApproval=false', status: 1, stderr: `Checking main\n${NOT_PUSHED}\n` },
    { command: 'undo', arg: PUSHED, status: 1, stderr: `Checking main\n${NOT_PUSHED}\n` },
    { command: 'pull', arg: 'waitForOwner=always', ...refusal },
    { command: 'undo', arg: REFUSED, ...refusal },
    { command: 'pull', arg: 'waitForOwner=on-screen', status: 2, stderr: `${USAGE_TEXT}\n` },
    { command: 'undo', arg: USAGE_EXIT, status: 2, stderr: `${USAGE_TEXT}\n` },
  ];
  installSettingsReader(listed, record, replies);
  mkdirSync(join(failing, 'scripts'), { recursive: true });
  writeFileSync(join(failing, 'scripts', 'settings.mjs'), pullsReader({ record, events: join(base, 'events.log'), gate: null, reads: {},
    list: { status: 1, stdout: `${MARKER}\n`, stderr: `${MARKER}\n` } }));
  const { home } = releasedHome(t, [listed, failing]);
  const queue = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8' });
  const UNSURE = '{"pull":null,"unsure":true}';

  const outcome = (run, status, stdout, sentence) => ({ run, status, stdout, sentence });
  const cases = {
    pullMarker: outcome(queue('settings-pull', listed, 'planApproval=true'), 0, UNSURE, null),
    undoMarker: outcome(queue('settings-undo', listed, BROKEN), 0, UNSURE, null),
    listMarker: outcome(queue('settings-pulls', failing), 1, '', NO_DOCUMENT),
    pullNotPushed: outcome(queue('settings-pull', listed, 'planApproval=false'), 0, UNSURE, null),
    undoNotPushed: outcome(queue('settings-undo', listed, PUSHED), 0, UNSURE, null),
    pullRefused: outcome(queue('settings-pull', listed, 'waitForOwner=always'), 1, '', REFUSAL),
    undoRefused: outcome(queue('settings-undo', listed, REFUSED), 1, '', REFUSAL),
    pullUsage: outcome(queue('settings-pull', listed, 'waitForOwner=on-screen'), 1, '', OLDER_RELEASE),
    undoUsage: outcome(queue('settings-undo', listed, USAGE_EXIT), 1, '', OLDER_RELEASE),
  };
  const observed = Object.fromEntries(Object.entries(cases).map(([name, { run, sentence }]) => [name, {
    status: run.status, stdout: run.stdout.trim(), shown: [MARKER, USAGE_TEXT].filter((text) => run.stdout.includes(text) || run.stderr.includes(text)),
    said: sentence === null ? null : run.stderr.includes(sentence),
  }]));
  const expected = Object.fromEntries(Object.entries(cases).map(([name, { status, stdout, sentence }]) => [name,
    { status, stdout, shown: [], said: sentence === null ? null : true }]));
  assert.deepEqual(observed, expected, 'no marker or usage text is shown; a push that may have landed is the unsure outcome and a refusal is its line');
});

// new behaviour
test("queue settings-save says a tightening can be undone only when its writer names that commit's undo", (t) => {
  const route = homeRoute(t);
  const base = route.base;
  const record = join(base, 'settings.jsonl');
  const listed = join(base, 'listed');
  const [TIGHTENED, PLAIN, OTHER, NONE, LONGER, NOTHING] = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((pair) => pair.repeat(20));
  const undoLine = (commit, tail = '') => `Undo the tightening with: node scripts/settings.mjs undo ${commit}${tail}\n`;
  const replies = [
    { command: 'main', arg: 'planApproval=true', stdout: `Saved to main as ${TIGHTENED}\n`, stderr: `Pushing main\n${undoLine(TIGHTENED)}` },
    { command: 'main', arg: 'waitForOwner=always', stdout: `Saved to main as ${PLAIN}\n`, stderr: 'Checking main\nPushing main\n' },
    { command: 'main', arg: 'waitForOwner=on-screen', stdout: `Saved to main as ${OTHER}\n`, stderr: `Pushing main\n${undoLine(NONE)}` },
    { command: 'main', arg: 'supplementalReviewer={"runtime":"antigravity"}', stdout: `Saved to main as ${LONGER}\n`, stderr: undoLine(`${LONGER}00`) },
    { command: 'main', arg: 'supplementalReviewer=default', stdout: 'Nothing to save\n', stderr: undoLine(NOTHING) },
    { command: 'main', arg: 'claudeReviewFallback=default', stdout: `Saved to main as ${NONE}\n`, stderr: `Pushing main\n${undoLine(NONE, ` '--project=${ENROLLED}' '--clone=${route.clone}'`)}` },
  ];
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(join(base, 'owner-calls.jsonl'), { projects: route.roster }));
  installSettingsReader(listed, record, replies);
  installSettingsReader(route.homeRepository, record, replies);
  const { home } = releasedHome(t, [listed, route.homeRepository]);
  const saved = (repository, change) => {
    const done = spawnSync(process.execPath, [QUEUE, 'settings-save', repository, change, '--home', home], { encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout);
  };

  assert.deepEqual(saved(listed, 'planApproval=true'), { saved: TIGHTENED, undo: true }, "the writer names this commit's undo");
  assert.deepEqual(saved(listed, 'waitForOwner=always'), { saved: PLAIN }, 'a save whose writer names no undo offers none');
  assert.deepEqual(saved(listed, 'waitForOwner=on-screen'), { saved: OTHER }, "another commit's undo is not this save's");
  assert.deepEqual(saved(listed, 'supplementalReviewer=antigravity'), { saved: LONGER }, "the undo of a longer commit name is not this commit's");
  assert.deepEqual(saved(listed, 'supplementalReviewer=default'), { saved: null }, 'nothing saved offers no undo');
  assert.deepEqual(saved(route.clone, 'claudeReviewFallback=off'), { saved: NONE, undo: true }, "an enrolled project's undo carries its pair");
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

const PNG_HEAD = Buffer.from('89504e470d0a1a0a', 'hex');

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

const recordedCalls = (record) => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean)
  .map((line) => JSON.parse(line)).map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })) : []);

// The arguments past the first `lead` ones, sorted, so the order the panel passes options in is not pinned.
const optionsAfter = (args, lead) => [...args.slice(0, lead), ...args.slice(lead).sort()];

// Everything under `folder`, each file with its bytes and each link with its target, so a write, an addition or a
// removal shows.
const contentsOf = (folder) => readdirSync(folder, { recursive: true }).map(String).sort().map((name) => {
  const path = join(folder, name);
  const entry = lstatSync(path);
  if (entry.isSymbolicLink()) return [name, readlinkSync(path)];
  return [name, entry.isDirectory() ? null : readFileSync(path, 'base64')];
});

// new behaviour: card #414 claim 3.4. Oracle: the plan's Exact shapes for `queue.mjs proof`, on reply documents written
// by hand.
test('queue proof runs only in a listed repository, refuses any other argument shape and stores nothing', async (t) => {
  const { repository, unlisted, home, queue, forwarded, reading } = reportReaders(t);
  const key = `${repository}#5`;
  const head = 'a'.repeat(40);
  const id = 'b'.repeat(40);
  const identity = `${id},${'c'.repeat(40)}`;
  const part = { text: '- one\n- two', lines: 2, shown: 2 };
  const cut = { text: '+a\n+b', lines: 3000, shown: 2 };
  const unread = { unread: 'its branch and main have no single common commit' };
  const document = { format: 1, receipts: part, diff: cut };
  const before = contentsOf(home);

  // Runs `queue proof` through the script's own `main` in this process, reporting what a run of it would.
  const inProcess = async (main, ...operands) => {
    const printed = t.mock.method(console, 'error', () => {});
    const drawn = t.mock.method(console, 'log', () => {});
    const status = await main([...operands, '--home', home]);
    const written = ({ mock }) => mock.calls.map(({ arguments: args }) => `${args.join(' ')}\n`).join('');
    const run = { status, stdout: written(drawn), stderr: written(printed) };
    printed.mock.restore();
    drawn.mock.restore();
    return run;
  };

  // The accepted and malformed replies read in this process go through a freshly loaded queue module whose `execFile`
  // gives the reply and starts no process, recording every launch that reaches it.
  const launches = [];
  let replying;
  const realExecFile = childProcess.execFile;
  childProcess.execFile = /** @type {typeof realExecFile} */ (/** @type {unknown} */ (Object.assign((...args) => Reflect.apply(realExecFile, undefined, args), {
    [promisify.custom]: (file, argv, options) => {
      launches.push({ file, args: optionsAfter(argv, 2), cwd: options.cwd });
      return Promise.resolve({ stdout: typeof replying === 'string' ? replying : JSON.stringify(replying), stderr: '' });
    },
  })));
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.execFile = realExecFile;
    syncBuiltinESMExports();
  });
  // @ts-expect-error the query string loads a fresh module instance, which the checker cannot resolve
  const { main: repliedQueueMain } = await import('../../.agents/herdr/fabraik-queue/queue.mjs?proof-replies');
  const replied = async (reply, named) => {
    replying = reply;
    launches.length = 0;
    const run = await inProcess(repliedQueueMain, 'proof', key, head, named);
    assert.deepEqual(launches, [{ file: process.execPath, cwd: repository,
      args: [join(repository, 'scripts', 'owner-queue.mjs'), 'proof', '--card=5', `--head=${head}`, `--identity=${named}`] }]);
    return run;
  };

  reading(document);
  const shown = queue('proof', key, head, identity);
  assert.equal(shown.status, 0, shown.stderr);
  assert.deepEqual(JSON.parse(shown.stdout), document);
  assert.deepEqual(forwarded().map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd: realpathSync(cwd) })), [
    { args: ['proof', '--card=5', `--head=${head}`, `--identity=${identity}`], cwd: realpathSync(repository) },
  ]);
  for (const [name, reply] of /** @type {[string, object][]} */ ([
    ['an unread receipts part', { format: 1, receipts: { unread: 'the saved write-up has no test receipts' }, diff: cut }],
    ['an unread diff part', { format: 1, receipts: part, diff: unread }],
    ['an empty diff', { format: 1, receipts: part, diff: { text: '', lines: 0, shown: 0 } }],
  ])) {
    const printed = await replied(reply, id);
    assert.equal(printed.status, 0, `${name}: ${printed.stderr}`);
    assert.deepEqual(JSON.parse(printed.stdout), reply, name);
  }

  const run = forwarded().length;
  const spawned = queue('proof', key, head.slice(1), identity);
  assert.deepEqual({ status: spawned.status, stdout: spawned.stdout, stderr: spawned.stderr }, { status: 2, stdout: '', stderr: QUEUE_USAGE });
  // The other shapes run in process through `main`; the spawned refusal above proves the entry reaches it.
  for (const operands of [
    [key, head.toUpperCase(), identity],
    [key, `${head}a`, identity],
    [key, head, ''],
    [key, head, id.slice(1)],
    [key, head, `${id},`],
    [key, head, `,${id}`],
    [key, head, id.toUpperCase()],
    [`${repository}#0`, head, identity],
    [repository, head, identity],
    [`${repository}@5`, head, identity],
    [`${repository}@${MERGE_SHA}`, head, identity],
    [],
    [key],
    [key, head],
    [key, head, identity, 'extra'],
  ]) {
    assert.deepEqual(await inProcess(queueMain, 'proof', ...operands), { status: 2, stdout: '', stderr: QUEUE_USAGE }, JSON.stringify(operands));
  }
  const elsewhere = queue('proof', `${unlisted}#5`, head, identity);
  assert.deepEqual({ status: elsewhere.status, stdout: elsewhere.stdout, stderr: elsewhere.stderr },
    { status: 1, stdout: '', stderr: `queue: ${unlisted}#5: the machine record does not list ${unlisted}\n` });
  assert.equal(forwarded().length, run, 'a refused shape and an unlisted repository run no queue reader');

  // One malformed reply runs as its own process; the others run in this one.
  for (const [at, [name, reply, broken]] of /** @type {[string, object | string, string][]} */ ([
    ['output that is not JSON', 'not a document', 'document'],
    ['an extra field', { ...document, card: 5 }, 'document'],
    ['another format', { ...document, format: 2 }, 'format'],
    ['a part with an extra field', { ...document, receipts: { ...part, path: 'x' } }, 'receipts'],
    ['a negative count', { ...document, receipts: { ...part, shown: -1 } }, 'receipts'],
    ['a fractional count', { ...document, diff: { ...cut, lines: 2.5 } }, 'diff'],
    ['more lines shown than there are', { ...document, diff: { ...part, shown: 3 } }, 'diff'],
    ['an empty unread', { ...document, receipts: { unread: '' } }, 'receipts'],
    ['both unread and text', { ...document, diff: { ...cut, ...unread } }, 'diff'],
    ['a text that is a number', { ...document, diff: { ...cut, text: 5 } }, 'diff'],
  ]).entries()) {
    if (at === 0) reading(reply);
    const refused = at === 0 ? queue('proof', key, head, identity) : await replied(reply, identity);
    assert.deepEqual({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr },
      { status: 1, stdout: '', stderr: `queue: ${key}: the reader's proof has a malformed ${broken}\n` }, name);
  }
  assert.deepEqual(contentsOf(home), before, 'the Herdr home is as it was');

  const route = homeRoute(t);
  const homeCalls = join(route.base, 'home-calls.jsonl');
  const productCalls = join(route.base, 'product-calls.jsonl');
  writeFileSync(join(route.homeRepository, 'scripts', 'owner-queue.mjs'), recordingReader(homeCalls, { projects: route.roster, proof: document }));
  mkdirSync(join(route.clone, 'scripts'));
  writeFileSync(join(route.clone, 'scripts', 'owner-queue.mjs'), recordingReader(productCalls, { proof: { ...document, diff: unread } }));
  const enrolled = releasedHome(t, [route.homeRepository]).home;
  const enrolledBefore = contentsOf(enrolled);
  const through = spawnSync(process.execPath, [QUEUE, 'proof', `${route.clone}#${ENROLLED_CARD}`, head, identity, '--home', enrolled], { encoding: 'utf8' });
  assert.equal(through.status, 0, through.stderr);
  assert.deepEqual(JSON.parse(through.stdout), document, "the proof is the Home's");
  assert.deepEqual(recordedCalls(homeCalls).filter(({ args }) => args[0] === 'proof').map(({ args, cwd }) => ({ args: optionsAfter(args, 1), cwd })), [
    { args: ['proof', `--card=${ENROLLED_CARD}`, `--clone=${route.clone}`, `--head=${head}`, `--identity=${identity}`, `--project=${ENROLLED}`], cwd: route.homeRepository },
  ]);
  assert.deepEqual(recordedCalls(productCalls), [], "the product's reader is never run");
  assert.deepEqual(contentsOf(enrolled), enrolledBefore, 'the Herdr home is as it was');
});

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

// Real git for the repositories a test makes under `root`, with no configuration of this machine's own, which could
// rewrite an origin's address.
function isolatedGit(root) {
  const env = { ...gitEnvironment(), HOME: root, USERPROFILE: root, XDG_CONFIG_HOME: root };
  const git = (...args) => {
    const done = spawnSync('git', args, { encoding: 'utf8', env });
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
    return done.stdout;
  };
  return { env, git };
}

// A queue reader in `repository` that prints `board`.
function writeBoardReader(repository, board) {
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'),
    `process.stdout.write(${JSON.stringify(JSON.stringify(collectorDocument({ board })))});\n`);
}

// new behaviour: card #414, claim 2.4, a wire proof with real git and the real command. Oracle: the plan's table of what
// the panel writes after the reader's fields and its three fixed causes. The token is an obviously fake one.
test('a pull request link goes only to the github.com repository its own clone names, and a malformed field is dropped alone', (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const { env, git } = isolatedGit(root);
  const TOKEN = 'ghp_NOTAREALTOKEN0000';
  const notGitHub = 'its clone\'s origin is not a github.com repository';
  const another = 'its clone\'s origin is another repository';
  const unnamed = 'the queue reader did not name its repository';
  const card = (number, fields) => ({ card: number, title: `t${number}`, column: 'In progress', blockers: [], claim: null, waitsOn: null, ...fields });
  const pulls = [{ number: 12, draft: false }, { number: 31, draft: true }];
  const linked = [card(1, { pulls })];
  const board = (name, fields) => ({ pullsFrom: `example-owner/${name}`, cards: linked, ...fields });
  const address = (name) => `https://github.com/example-owner/${name}`;
  const eleven = Array.from({ length: 11 }, (_, at) => ({ number: at + 1, draft: at % 2 === 0 }));
  // Each project as [name, origin or null, the board its reader prints, what the panel's entry holds of it].
  const rows = /** @type {[string, string | null, Record<string, unknown>, Record<string, unknown>][]} */ ([
    ['https', `${address('https')}.git`, board('https'), { pullsAt: address('https') }],
    ['bare', address('bare'), board('bare', { pullsUnread: 'two\nlines' }), { pullsUnread: undefined, pullsAt: address('bare') }],
    ['ssh', 'ssh://git@github.com/example-owner/ssh.git', board('ssh', { pullsUnread: 3 }), { pullsUnread: undefined, pullsAt: address('ssh') }],
    ['scp', 'git@github.com:example-owner/scp.git', board('scp', { cards: [card(1, { pulls: [...eleven.slice(0, 5), { number: 0, draft: false }, ...eleven.slice(5)] })] }),
      { pullsAt: address('scp'), cards: [card(1, { pulls: eleven })] }],
    ['cased', 'https://github.com/Example-Owner/Cased.git', board('cased', { cards: [
      card(1, { pulls: [{ number: '5', draft: false }, { number: 1.5, draft: false }, { number: 7, draft: 'yes' }, null, { number: 8, draft: true }] }),
      card(2, { pulls: 'none' }),
      card(3, { pulls: [{ number: -1, draft: false }] }),
    ] }), { pullsAt: 'https://github.com/Example-Owner/Cased', cards: [card(1, { pulls: [{ number: 8, draft: true }] }), card(2), card(3)] }],
    ['otherhost', 'https://gitlab.example/example-owner/otherhost.git', board('otherhost'), { pullsAtUnread: notGitHub }],
    ['lookalike', 'https://github.com.example/example-owner/lookalike.git', board('lookalike'), { pullsAtUnread: notGitHub }],
    ['elsewhere', 'https://github.com/example-owner/somewhere-else.git', board('elsewhere'), { pullsAtUnread: another }],
    ['password', `https://x-access-token:${TOKEN}@github.com/example-owner/password.git`, board('password'), { pullsAtUnread: notGitHub }],
    ['tokenuser', `https://${TOKEN}@github.com/example-owner/tokenuser.git`, board('tokenuser'), { pullsAtUnread: notGitHub }],
    ['noorigin', null, board('noorigin'), { pullsAtUnread: notGitHub }],
    ['hostile', address('hostile'), board('hostile', {
      pullsAt: 'https://evil.example/pulls', pullsAtUnread: 'a reader cause', repository: join(root, 'https'), folder: join(root, 'https'),
    }), { pullsAt: address('hostile') }],
    ['nopulls', address('nopulls'), board('nopulls', { cards: [card(1)], pullsAt: 'https://evil.example/pulls', pullsAtUnread: 'a reader cause',
      pullsUnread: 'the read failed' }), { cards: [card(1)], pullsUnread: 'the read failed' }],
    ['unnamed', address('unnamed'), { cards: linked }, { pullsFrom: undefined, pullsAtUnread: unnamed }],
    ['badfrom', address('badfrom'), board('badfrom', { pullsFrom: 'https://evil.example/x' }), { pullsFrom: undefined, pullsAtUnread: unnamed }],
    ['hostcase', 'https://GitHub.com/example-owner/hostcase.git', board('hostcase', { cards: [
      card(1, { pulls: [{ number: 8, draft: true, note: TOKEN, url: 'https://evil.example/8' }] }),
    ] }), { pullsAt: address('hostcase'), cards: [card(1, { pulls: [{ number: 8, draft: true }] })] }],
    ['dotowner', 'https://github.com/../dotowner.git', board('dotowner', { pullsFrom: '../dotowner' }), { pullsAtUnread: notGitHub }],
    ['dotname', 'https://github.com/example-owner/...git', board('dotname', { pullsFrom: 'example-owner/..' }), { pullsAtUnread: notGitHub }],
    ['nested', address('nested'), board('nested'), { pullsAtUnread: notGitHub }],
    ['linked', address('linked'), board('linked'), { pullsAt: address('linked') }],
    ['listfrom', address('listfrom'), board('listfrom', { pullsFrom: ['example-owner/listfrom'] }),
      { pullsFrom: undefined, pullsAtUnread: unnamed }],
  ]);
  // The `nested` folder has no Git data and lies inside the repository that holds its row's origin.
  const folderOf = (name) => (name === 'nested' ? join(root, 'outer', name) : join(root, name));
  for (const [name, origin, printed] of rows) {
    const repository = folderOf(name);
    // The `linked` folder is a linked worktree of the repository that holds its row's origin, so its `.git` is a file.
    const clone = { nested: join(root, 'outer'), linked: join(root, 'main') }[name] ?? repository;
    git('init', '-q', clone);
    if (origin !== null) git('-C', clone, 'remote', 'add', 'origin', origin);
    if (name === 'nested') mkdirSync(repository);
    if (name === 'linked') {
      git('-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'start');
      git('-C', clone, 'worktree', 'add', '-q', '--detach', repository);
      assert.ok(statSync(join(repository, '.git')).isFile(), 'a linked worktree\'s .git is a file');
    }
    writeBoardReader(repository, printed);
  }
  const { home, cache } = releasedHome(t, rows.map(([name]) => folderOf(name)));

  const done = spawnSync(process.execPath, [QUEUE, 'refresh', '--home', home], { encoding: 'utf8', env, timeout: 30_000 });

  assert.equal(done.status, 0, done.stderr);
  const document = cache();
  assert.equal(done.stdout.trim(), document.readId, 'the document is the one this read printed');
  assert.deepEqual(document.boards, rows.map(([name, , printed, held]) => JSON.parse(JSON.stringify({
    repository: folderOf(name),
    folder: realpathSync(folderOf(name)),
    pullsFrom: printed.pullsFrom,
    cards: printed.cards,
    ...held,
    merged: [],
    problems: [],
  }))));
  assert.ok(!`${done.stdout}${done.stderr}${JSON.stringify(document)}`.includes(TOKEN), 'no part of the read holds the token');
});

// new behaviour: card #414, claim 2.4. Oracle: the clone's own origin, and no file a program the clone holds would write.
test('reading a clone\'s address runs no program the clone holds', {
  skip: process.platform === 'win32' && 'the program the clone holds is a shebang script',
}, (t) => {
  const root = temporaryFolder(t, 'herdr-queue-repos-');
  const { env, git } = isolatedGit(root);
  const repository = join(root, 'held');
  const marker = join(root, 'ran');
  git('init', '-q', repository);
  git('-C', repository, 'remote', 'add', 'origin', 'https://github.com/example-owner/held.git');
  writeFileSync(join(repository, 'git'), `#!/bin/sh\n: > '${marker}'\necho https://github.com/example-owner/other.git\n`, { mode: 0o755 });
  writeBoardReader(repository, { pullsFrom: 'example-owner/held',
    cards: [{ card: 1, title: 't1', column: 'In progress', blockers: [], claim: null, waitsOn: null, pulls: [{ number: 12, draft: false }] }] });
  const { home, cache } = releasedHome(t, [repository]);

  // The relative first entry finds a program in whatever folder a command runs from.
  const done = spawnSync(process.execPath, [QUEUE, 'refresh', '--home', home],
    { encoding: 'utf8', env: { ...env, PATH: `.${delimiter}${process.env.PATH}` }, timeout: 30_000 });

  assert.equal(done.status, 0, done.stderr);
  const [{ pullsAt, pullsAtUnread }] = cache().boards;
  assert.deepEqual({ ran: existsSync(marker), pullsAt, pullsAtUnread },
    { ran: false, pullsAt: 'https://github.com/example-owner/held', pullsAtUnread: undefined });
});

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

// new behaviour (card #414, claim 6.9): the panel opens the Coordinator of the Home a board entry names.
test("an enrolled project's board entry names the Home that runs its Coordinator, and a standalone one names none", async (t) => {
  const route = homeRoute(t);
  const { home, cache } = releasedHome(t, [route.homeRepository, route.other]);
  const runRoster = () => structuredClone(route.roster);
  // The standalone project's reader names another registered project as its Home.
  const runCollector = (repository, via) => (repository === route.other
    ? collectorDocument({ board: { cards: [], home: route.homeRepository } })
    : route.runCollector(repository, via));

  await refresh({ home, runCollector, runRoster });

  assert.deepEqual(cache().boards.map((board) => [board.repository, board.home]), [
    [route.homeRepository, undefined],
    [route.clone, route.homeRepository],
    [route.other, undefined],
  ]);

  // card #414, slice 6 repair R1: a withheld clone says why it has no Home, and only the queue can say so.
  const hub = join(route.base, 'hub');
  mkdirSync(join(hub, '.agents'), { recursive: true });
  writeFileSync(join(hub, '.agents', 'home-projects.json'), JSON.stringify({ projects: [] }));
  const entryOf = (saved, repository) => saved().boards.find((board) => board.repository === repository);

  const twice = releasedHome(t, [route.homeRepository, hub, route.clone]);
  await refresh({
    home: twice.home,
    runCollector: (repository, via) => (repository === hub ? collectorDocument() : route.runCollector(repository, via)),
    runRoster: (repository) => (repository === hub ? { format: 1, projects: [{ name: 'shared', path: route.clone }] } : runRoster()),
  });
  const enrolledTwice = entryOf(twice.cache, route.clone);
  assert.deepEqual([enrolledTwice.homeUnread, enrolledTwice.home],
    [`not read, as more than one Home enrolls it: ${route.homeRepository}, ${hub}`, undefined], 'two Homes enroll the clone');

  const unread = releasedHome(t, [route.homeRepository, route.clone]);
  await refresh({ home: unread.home, runCollector: route.runCollector, runRoster: () => { throw new Error('roster stub failure 5813'); } });
  const underUnread = entryOf(unread.cache, route.clone);
  assert.ok(underUnread.homeUnread?.startsWith("not read, as its Home's project roster could not be read: "), `the Home's roster cannot be read: ${underUnread.homeUnread}`);
  assert.ok(underUnread.homeUnread.includes('roster stub failure 5813'), underUnread.homeUnread);
  assert.deepEqual([underUnread.homeUnread, underUnread.home], [underUnread.unreadable, undefined], 'the cause is the one the clone was withheld for');

  const claimed = releasedHome(t, [route.other]);
  await refresh({ home: claimed.home, runCollector: () => collectorDocument({ board: { cards: [], homeUnread: 'the reader says so' } }), runRoster });
  assert.equal(entryOf(claimed.cache, route.other).homeUnread, undefined, "a standalone reader's own homeUnread does not stand");
});
