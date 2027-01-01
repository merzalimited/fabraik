// herdr-queue-menus.test.mjs: the queue's notifications and menu answers: answer-menu parity with the owner-menu hook and delivery states. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync,
  writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join } from 'node:path';
import { ReadableStream } from 'node:stream/web';
import { isDeepStrictEqual } from 'node:util';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import * as queueCommand from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { herdrTerminals, refresh, stoppedJobs, waitingMenu as waitingMenuIn } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { ownerMenu } from './owner-menu.mjs';
import { QUEUE, QUEUE_USAGE, A, B, sha256, temporaryFolder, releasedHome, collectorDocument, terminal, terminalList, ENROLLED, textOf, labelOf, OK,
  queueItem, nodesOf, queueCall, ran, itemButtons, buttonOf, itemNames, cardOf, selectCard, itemScene, DELIVER_VERSION, DELIVER_QUESTION,
  decisionCards, MENU_START, COLOUR, askIdOf, askFolder, GONE_PID, blockedAt, writeAsk, PERMISSION, TAKEN, DELIVERED, TAB, menuItem, strings,
  panelCache, waitingMenu as waitingMenuItem, inboxScene, herdrAgent, READ_IN_DECISIONS, viewSpec, CODEX,
  controlName, sendName, storedShot, jobTerminal, homeRoute, nodeWithId, flatText, bytesUnder, SYNTHETIC_CREDENTIAL, DEFER_LABEL, SETTINGS_LABEL,
  workerRun, herdrRun, herdrReply, standInHerdr, leadFolder, floorCard, localTime, NOON_12TH } from './herdr-queue-fixtures.mjs';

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

const LETTERS = {
  question: 'Which letters go in?', header: 'Letters', multiSelect: true,
  options: ['A', 'B', 'C'].map((label) => ({ label, description: `The letter ${label}` })),
};

// Writes ask number `n` of `terminalName` as a bare record: only what the hook counts as an ask (format, id, terminal, askedAt).
const writeBareAsk = (home, terminalName, n) => writeAsk(home, terminalName, n, { fields: {
  card: undefined, kind: undefined, pid: undefined, repository: undefined, worktree: undefined, toolName: undefined, questions: undefined,
} });

const colourAnswer = (id, text) => ({ format: 1, askId: id, by: 'panel', answers: { [COLOUR.question]: { text } } });
const permissionAnswer = (id) => ({ format: 1, askId: id, by: 'panel', choice: 'Allow once' });

const DELIVERY_STATES = ['sent', 'delivered', 'undelivered'];

// The `stopped` of a call whose terminal list is missing or unreadable.
const UNLISTED = { items: [], problems: ["Stopped jobs: Herdr's terminal list could not be read, so a stopped or parked job may be missing"] };

// `queue.mjs menus [<terminals>] --home <dir>` prints what a refresh lists of the waiting menus, `{ items, problems }`, and
// beside them `stopped`, as JSON, and writes nothing; any other argument shape exits 2 with the usage line. Written by hand from the plan's S3b.
test('queue menus prints the waiting menus as JSON, writes nothing and refuses any other argument shape', (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const id = writeAsk(home, 't1', 1);
  // No lead file of this computer's may name a worker in what is printed.
  const env = { ...process.env, XDG_CONFIG_HOME: leadFolder(t, undefined) };
  const menus = (...args) => spawnSync(process.execPath, [QUEUE, 'menus', ...args], { encoding: 'utf8', env });
  const files = () => readdirSync(home, { recursive: true }).sort();
  const before = files();

  const read = menus(blockedAt('t1'), '--home', home);
  assert.equal(read.status, 0, read.stderr);
  const printed = JSON.parse(read.stdout);
  assert.deepEqual(printed.problems, [], 'the ask is well formed');
  assert.deepEqual(printed.items.map((item) => [item.category, item.terminal, item.askId, item.answerable]), [['menu', 't1', id, true]],
    'the ask of the blocked terminal is listed, answerable');
  // An empty folder as the whole PATH holds no hc, so the listless run never asks this computer's Herdr.
  const listless = spawnSync(process.execPath, [QUEUE, 'menus', '--home', home],
    { encoding: 'utf8', env: { ...env, PATH: temporaryFolder(t, 'herdr-queue-bin-') } });
  assert.equal(listless.status, 0, listless.stderr);
  const unlisted = JSON.parse(listless.stdout);
  assert.ok(unlisted.items.every((item) => item.answerable !== true), 'without a terminal list no ask is answerable');
  assert.equal(unlisted.problems.length, 1, 'and one problem line says the terminal list was not read');
  assert.deepEqual(unlisted.stopped, UNLISTED, 'and the stopped jobs say so too');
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
    const piped = spawnSync(process.execPath, [QUEUE, 'menus', blockedAt('t7'), '--home', home], { encoding: 'utf8', timeout: 10_000, env });
    assert.equal(piped.status, 0, `menus returns with a named pipe as a newer ask: ${piped.stderr}`);
    const listed = JSON.parse(piped.stdout);
    assert.ok(listed.items.every((item) => item.terminal !== 't7' || item.answerable !== true), "no ask of the terminal is answerable");
    const stuckLines = listed.problems.filter((problem) => problem.startsWith(`Waiting menu t7/${askIdOf(2)}:`));
    assert.deepEqual(stuckLines, [`Waiting menu t7/${askIdOf(2)}: ask.json is no regular file, so the job's hook may be stuck`],
      'the panel says the record is no regular file, in exactly one line');
    const refused = spawnSync(process.execPath, [QUEUE, 'waiting-menu', 't7', '--home', home], { encoding: 'utf8', timeout: 10_000, env });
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

// A job's terminal as the panel passes it to `menus`, reporting `state`, or no status where it is null.
const stoppedTerminal = (address, state, labels) => ({ ...jobTerminal(address, labels), report: state === null ? null : { state, app: 'claude-code' } });

// new behaviour: `menus` prints beside its items `stopped`, `{ items, problems }`: one item for each live job terminal of this
// computer labelled unknown, report or parked, whether or not any ask folder exists. Written by hand from card #562's rules.
test('queue menus lists each live job labelled unknown, report or parked as a stopped job', (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const id = writeAsk(home, 't6', 1);
  const list = terminalList([
    { ...stoppedTerminal('t1', 'idle', { 'fabraik.card': '21', 'fabraik.stopped': 'unknown' }), project: '/projects/widgets' },
    stoppedTerminal('t2', 'error', { 'fabraik.card': '22', 'fabraik.stopped': 'report' }),
    // Herdr's record may leave out `state`, which counts as live.
    { ...stoppedTerminal('t3', 'done', { 'fabraik.card': '23', 'fabraik.stopped': 'parked' }), state: undefined },
    stoppedTerminal('t4', null, { 'fabraik.card': '24', 'fabraik.stopped': 'parked' }),
    // Reading blocked is by itself no reason to leave a job out: only t6 has an ask that waits for an answer.
    stoppedTerminal('t5', 'blocked', { 'fabraik.card': '25', 'fabraik.stopped': 'report' }),
    stoppedTerminal('t6', 'blocked', { 'fabraik.card': '26', 'fabraik.stopped': 'report' }),
  ]);

  const read = spawnSync(process.execPath, [QUEUE, 'menus', list, '--home', home], { encoding: 'utf8' });

  assert.equal(read.status, 0, read.stderr);
  assert.equal(read.stderr, '');
  const printed = JSON.parse(read.stdout);
  assert.deepEqual(printed.stopped, { items: [
    { key: 'stopped:t1', terminal: 't1', project: '/projects/widgets', card: '21', kind: 'unknown',
      summary: 'The Coordinator could not tell why it stopped. Herdr shows it as idle.' },
    { key: 'stopped:t2', terminal: 't2', project: null, card: '22', kind: 'report',
      summary: 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit. Herdr shows it as error.' },
    { key: 'stopped:t3', terminal: 't3', project: null, card: '23', kind: 'parked',
      summary: 'It parked its card in Backlog and ended without merging. Herdr shows it as done.' },
    { key: 'stopped:t4', terminal: 't4', project: null, card: '24', kind: 'parked',
      summary: 'It parked its card in Backlog and ended without merging. Herdr reports no status for it.' },
    { key: 'stopped:t5', terminal: 't5', project: null, card: '25', kind: 'report',
      summary: 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit. Herdr shows it as blocked.' },
  ], problems: [] });
  assert.equal(menuItem(printed, id)?.answerable, true, "t6's ask is its own answerable menu");
});

// new behaviour: a job that works, waits at a native prompt, is cleared or retired, runs elsewhere, is not coordinated or is
// the Coordinator's to handle is no stopped item, nor is one whose answer is on its way. An ask that was not delivered and
// cannot be answered hides nothing. A plain `report` job stays listed, so an empty result cannot pass.
test('queue menus lists no stopped job that works, waits at an ask, is cleared, retired, remote or handled by the Coordinator', () => {
  const listed = (control) => terminalList([
    stoppedTerminal('t1', 'working', { 'fabraik.stopped': 'report' }),
    stoppedTerminal('t2', 'blocked', { 'fabraik.stopped': 'report' }),
    stoppedTerminal('t3', 'idle', { 'fabraik.stopped': '' }),
    stoppedTerminal('t4', 'idle', {}),
    { ...stoppedTerminal('t5', 'idle', { 'fabraik.stopped': 'report' }), state: 'retired' },
    stoppedTerminal('macbook/t6', 'idle', { 'fabraik.stopped': 'report' }),
    stoppedTerminal('t7', 'idle', { 'fabraik.role': 'coordinator', 'fabraik.stopped': 'report' }),
    { ...stoppedTerminal('t8', 'idle', {}), labels: { 'fabraik.card': '7', 'fabraik.stopped': 'report' } },
    ...['limit', 'tracker', 'overload', 'question'].map((kind, index) => stoppedTerminal(`t${9 + index}`, 'idle', { 'fabraik.stopped': kind })),
    stoppedTerminal('t13', 'idle', { 'fabraik.stopped': control }),
    stoppedTerminal('t14', 'idle', { 'fabraik.stopped': 'report' }),
    stoppedTerminal('t15', 'idle', { 'fabraik.stopped': 'report' }),
    stoppedTerminal('t16', 'idle', { 'fabraik.stopped': control }),
  ]);
  const asks = [
    { terminal: 't2', answerable: true },
    { terminal: 't14', answerable: false, delivery: 'sent' },
    { terminal: 't15', answerable: false, delivery: 'queued' },
    { terminal: 't16', answerable: false, delivery: 'undelivered' },
  ];

  assert.deepEqual(stoppedJobs(listed('report'), asks), { items: [
    { key: 'stopped:t13', terminal: 't13', project: null, card: '7', kind: 'report',
      summary: 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit. Herdr shows it as idle.' },
    { key: 'stopped:t16', terminal: 't16', project: null, card: '7', kind: 'report',
      summary: 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit. Herdr shows it as idle.' },
  ], problems: [] });
  assert.deepEqual(stoppedJobs(listed(''), asks), { items: [], problems: [] });
});

// new behaviour: what cannot be read is a problem line of `stopped`, never an item, and no line repeats a label's text.
test('ANTI-REGRESSION: queue menus says when a stopped job or the terminal list cannot be read, and repeats no label', (t) => {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  assert.deepEqual(stoppedJobs(undefined, []), UNLISTED, 'no list argument');
  assert.deepEqual(stoppedJobs('not a list', []), UNLISTED, 'a list that is not JSON');

  const list = terminalList([
    stoppedTerminal('t1', 'idle', { 'fabraik.stopped': 'sk-ant-abc123' }),
    stoppedTerminal('t2', 'idle', { 'fabraik.stopped': 5 }),
    stoppedTerminal('t3', 'idle', { 'fabraik.card': '04', 'fabraik.stopped': 'report' }),
    stoppedTerminal('t4', 'idle', { 'fabraik.card': '7; rm', 'fabraik.stopped': 'parked' }),
  ]);
  const read = spawnSync(process.execPath, [QUEUE, 'menus', list, '--home', home], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  assert.equal(read.stderr, '');
  const { stdout } = read;
  assert.deepEqual(JSON.parse(stdout).stopped, { items: [], problems: [
    'Stopped job at t1: its stopped label cannot be read',
    'Stopped job at t2: its stopped label cannot be read',
    'Stopped job at t3: its card label cannot be read',
    'Stopped job at t4: its card label cannot be read',
  ] });
  assert.ok(!stdout.includes('sk-ant-abc123'), `no stopped label is repeated: ${stdout}`);
  assert.ok(!stdout.includes('rm'), `no card label is repeated: ${stdout}`);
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
// could not read it. A menu item carries each as its ask holds it, for the panel to match against the merge it shows. A
// cause that is not text is carried as a malformed version, whatever version stands beside it.
test('a deliver menu item carries the version its ask records, or why the job could not read it', async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const VERSION = { head: '1'.repeat(40), identity: ['2'.repeat(40), '3'.repeat(40)].join(',') };
  const UNREAD = 'fatal: ambiguous argument HEAD';
  const MALFORMED = 'its recorded version is malformed';
  const asks = {
    1: { fields: { version: VERSION }, expect: { version: VERSION } },
    2: { fields: { versionUnread: UNREAD }, expect: { versionUnread: UNREAD } },
    // new behaviour (card #616, repair 1)
    3: { fields: { versionUnread: null }, expect: { versionUnread: MALFORMED } },
    4: { fields: { versionUnread: 7 }, expect: { versionUnread: MALFORMED } },
    5: { fields: { version: VERSION, versionUnread: null }, expect: { versionUnread: MALFORMED } },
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
    const merge = { card: 857, title: 'a857', category: 'merge', decisionCard: 'Ship card 857.', changed: 'Ship card 857.', rest: '',
      visual: 'none', version: 'e'.repeat(64) };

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
  // This held colour question offers no marker removal, so it cannot carry a review version.
  const held = (n, fields) => askText(n, {
    toolName: 'request_user_input', role: 'job', terminalPid: 2401, terminalCreatedMs: MENU_START - 1000,
    deadline: MENU_START + 60_000, questions: [{ ...COLOUR, id: 'colour' }], ...fields,
  });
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
    10: { why: 'the Codex ask holds keys it may not: version', ask: held(10, { version: DELIVER_VERSION }), exact: true },
    11: { why: 'the Codex ask holds keys it may not: versionUnread', ask: held(11, { versionUnread: 'a version read failed' }), exact: true },
  };
  for (const [n, { ask, answer: answerText }] of Object.entries(bad)) {
    const folder = askFolder(home, `t${n}`, askIdOf(Number(n)));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'ask.json'), ask);
    if (answerText !== undefined) writeFileSync(join(folder, 'answer.json'), answerText);
  }

  await refresh({ home, runCollector: () => collectorDocument(), terminals: blockedAt(...Object.keys(bad).map((n) => `t${n}`)) });
  const queue = cache();

  for (const [n, { why, exact }] of Object.entries(bad)) {
    const id = askIdOf(Number(n));
    assert.ok(queue.problems.some((problem) => problem.includes(id)), `${why}: a problem line names the ask ${id}: ${JSON.stringify(queue.problems)}`);
    if (exact) assert.ok(queue.problems.some((problem) => problem.includes(id) && problem.endsWith(why)), `${why}: the line says so: ${JSON.stringify(queue.problems)}`);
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
  // answer's or Chief's, through one shell-free hc get, and reaches worker machines through one shell-free wrapper, whose
  // calls are checked below. Every other terminal program reference is refused except the name of Herdr's default home
  // folder, a path the queue reads and no program. Parsing both files lets the check inspect each Herdr exec or run call and
  // program literal regardless of its quotes or spacing. The parser is a development package, which an installed copy may
  // lack: there this check skips and the rest still runs.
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
  for (const { imported } of herdr) {
    if (imported.name !== 'writeTextFile') assert.doesNotMatch(imported.name, /send|input|key|paste|type|write/i, `the panel imports Herdr's ${imported.name}`);
  }
  const local = (name) => herdr.find((specifier) => specifier.imported.name === name)?.local.name;
  // `writeTextFile` writes a file and reaches no terminal, but a write under the ask folder could answer a waiting question. So
  // its one use is the call that creates each file of an answer to the companion, which replaces none.
  assert.equal(herdr.filter(({ imported }) => imported.name === 'writeTextFile').length, 1, "the panel imports Herdr's writeTextFile once");
  const within = (nodes, test) => nodes.flatMap((node) => [...syntaxNodes(node)]).filter(test);
  const body = panel.body.filter((node) => node.type !== 'ImportDeclaration');
  const uses = within(body, (node) => node.type === 'Identifier' && node.name === local('writeTextFile'));
  assert.equal(uses.length, 1, 'the panel uses writeTextFile once');
  const [write] = within(body, (node) => node.type === 'CallExpression' && node.callee === uses[0]);
  assert.ok(write, 'that use is a direct call');
  assert.equal(write.arguments.length, 3);
  const [path, , expected] = write.arguments;
  const templateParts = (node) => [node?.type, node?.quasis?.map(({ value }) => value.cooked), node?.expressions?.map(({ type, name }) => name ?? type)];
  assert.deepEqual(templateParts(path), ['TemplateLiteral', ['', '/answer-', '', '.json'], ['folder', 'value', 'suffix']], "the one write is to the companion's answer files");
  const methods = within(body, (node) => node.type === 'MethodDefinition' && within([node], (inner) => inner === write).length === 1);
  const folders = within(methods, (node) => node.type === 'VariableDeclaration' && node.declarations.some(({ id }) => id.name === 'folder'));
  assert.deepEqual(folders.map(({ kind, declarations }) => [kind, declarations.length]), [['const', 1]], 'its folder has one fixed declaration in the same method');
  const folder = folders[0].declarations[0].init;
  assert.deepEqual(templateParts(folder), ['TemplateLiteral', ['', '/fabraik-companion'], ['MemberExpression']], "the one write is in the companion's folder");
  const [root] = folder.expressions;
  assert.deepEqual([root.object.type, root.computed, root.property.name], ['ThisExpression', false, 'home'], "that folder is in the panel's own Herdr home");
  assert.ok(expected.type === 'Literal' && expected.raw === 'null', 'the one write creates a file and replaces none');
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
  assertNoShell(options, 'the terminal read');
  const relayPrograms = assertRelayReach(aggregator, terminalReads[0]);
  const homeFolders = [...syntaxNodes(aggregator)].filter((node) => node.type === 'CallExpression'
    && node.callee.type === 'Identifier' && node.callee.name === 'join' && node.arguments.length === 3
    && node.arguments[0].type === 'CallExpression' && node.arguments[0].callee.type === 'Identifier'
    && node.arguments[0].callee.name === 'homedir' && node.arguments[0].arguments.length === 0
    && fixedText(node.arguments[1]) === '.config' && fixedText(node.arguments[2]) === 'herdr-app');
  assert.equal(homeFolders.length, 1, 'the queue names the default Herdr home folder once');
  const folderName = homeFolders[0].arguments[2];
  for (const [file, tree] of [['main.js', panel], ['queue.mjs', aggregator]]) {
    for (const node of syntaxNodes(tree)) {
      if (node === program || node === folderName || relayPrograms.includes(node)) continue;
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

function assertNoShell(options, what) {
  assert.equal(options?.type, 'ObjectExpression', what + ' names its options in place');
  assert.ok(options.properties.every((property) => property.type === 'Property' && !property.computed
    && (property.key.type === 'Identifier' ? property.key.name : fixedText(property.key)) !== 'shell'),
  what + ' uses a fixed options object without a shell');
}

// Checks how the parsed queue script `tree` reaches worker machines, and returns the two `hc` words it may hold for that. One
// function starts `hc` with the argument list it is given. That function, and the seam named `hc` it is the default of, is only
// ever called, with a list that starts in place with one of four reading commands, or handed on under the name `hc`, so no
// other list can reach it. A worker runs only its own job list or the queue's two worker commands, and a connection is asked
// only to subscribe, to read a document and to list terminals. `terminalRead` is the script's one other `hc` call.
function assertRelayReach(tree, terminalRead) {
  const nodes = [...syntaxNodes(tree)];
  const calls = nodes.filter((node) => node.type === 'CallExpression');
  const functions = new Map(nodes.flatMap((node) => {
    const made = node.type === 'FunctionDeclaration' ? node : node.type === 'VariableDeclarator' && /Function/.test(node.init?.type) ? node.init : undefined;
    return made ? [[node.id.name, { id: node.id, made }]] : [];
  }));
  // The innermost named function around `node`.
  const functionAround = (node) => [...functions].findLast(([, { made }]) => made.start <= node.start && node.end <= made.end) ?? [];
  const isNamed = (node, name) => node?.type === 'Identifier' && node.name === name;

  const starts = calls.filter((node) => node !== terminalRead && fixedText(node.arguments[0]) === 'hc');
  assert.equal(starts.length, 1, 'the queue reaches worker machines through one wrapper that starts hc');
  const [program, argv, options] = starts[0].arguments;
  const [wrapper, { id, made } = /** @type {any} */ ({})] = functionAround(starts[0]); // any because espree's nodes are untyped
  assert.ok(argv?.type === 'Identifier' && isNamed(made?.params[0], argv.name), 'the wrapper starts hc with the argument list it is given');
  assertNoShell(options, 'the wrapper');

  const runs = calls.filter((node) => isNamed(node.callee, wrapper) || isNamed(node.callee, 'hc'));
  const allowed = new Set([id, ...runs.map((node) => node.callee)]);
  for (const node of nodes) {
    if (node.type === 'Property' && node.shorthand && isNamed(node.key, 'hc')) [node.key, node.value, node.value.left].forEach((each) => allowed.add(each));
    if (node.type === 'AssignmentPattern' && isNamed(node.left, 'hc')) [node.left, node.right].forEach((each) => allowed.add(each));
    if (/Function/.test(node.type)) node.params.filter((parameter) => isNamed(parameter, 'hc')).forEach((each) => allowed.add(each));
    if (node.type === 'CallExpression') {
      const parameters = functions.get(node.callee.name)?.made.params ?? [];
      node.arguments.filter((argument, index) => isNamed(argument, 'hc') && isNamed(parameters[index], 'hc')).forEach((each) => allowed.add(each));
    }
  }
  for (const node of nodes.filter((each) => isNamed(each, wrapper) || isNamed(each, 'hc'))) {
    assert.ok(allowed.has(node), 'queue.mjs line ' + node.loc.start.line + ' hands the hc wrapper on under another name');
  }

  const execs = [];
  for (const { arguments: [list], loc } of runs) {
    const words = list?.type === 'ArrayExpression' ? list.elements.map(fixedText) : [];
    const whole = words.join(' ');
    if (words[0] === 'exec') execs.push(list);
    else assert.ok(['machine ls --json', 'connect'].includes(whole) || (words.length === 3 && words[0] === 'get' && words[2] === '--json' && list.elements[1].type !== 'SpreadElement'),
      'queue.mjs line ' + loc.start.line + ' runs hc with other words than machine ls, connect, exec or get');
  }
  assert.equal(execs.length, 1, 'one place runs a command on a worker');
  const [separator, last] = execs[0].elements.slice(-2);
  assert.ok(fixedText(separator) === '--' && last.type === 'SpreadElement' && last.argument.type === 'Identifier', 'it ends with the command it is given');
  const [runner, { made: running } = /** @type {any} */ ({})] = functionAround(execs[0]); // any because espree's nodes are untyped
  const at = running?.params.findIndex((parameter) => isNamed(parameter, last.argument.name));
  assert.ok(at >= 0, 'the command is a parameter of the function that runs it');
  const commands = calls.filter((node) => isNamed(node.callee, runner)).map((node) => node.arguments[at]);
  assert.equal(nodes.filter((node) => isNamed(node, runner)).length, commands.length + 1, 'that function is only ever called');
  const listing = commands.filter((command) => command?.type === 'ArrayExpression' && command.elements.map(fixedText).join(' ') === 'hc ls --label fabraik.role=job --json');
  assert.equal(listing.length, 1, "a worker's jobs are listed in one place");
  for (const command of commands.filter((each) => each !== listing[0])) {
    const words = command?.type === 'ArrayExpression' ? command.elements.map(fixedText) : [];
    assert.ok(words[0] === 'node' && words[1] === null && command.elements[1].type !== 'SpreadElement' && ['worker-menus', 'worker-answer'].includes(words[2]),
      'a worker runs only its job list and the two worker commands of a queue script');
  }
  const methods = nodes.map(fixedText).filter((text) => /^(server|templates|terminal|machine|file|doc|events|rpc)\.(?!json$)[a-z_]+$/.test(text ?? ''));
  assert.deepEqual([...new Set(methods)].sort(), ['doc.get', 'events.subscribe', 'terminal.list'], 'a connection only subscribes, reads a document and lists terminals');
  return [program, listing[0].elements[0]];
}

// `answer-menu` repeats the hook's answer checks, because the queue runs outside any repository. The same answers go to both and
// each must give the same verdict: the wrong shapes are the owner-menu test's, the valid ones a multi-question answer whose second
// question is multi-select and an answer whose text is at the 500 character limit. A permission prompt takes an allow only where
// the panel showed its call whole: an uncut Bash command is, a Write call is not; each side reads the same call, the hook as
// Claude Code gives it and the queue as the hook records it.
test('answer-menu accepts and refuses exactly the answers the owner-menu hook accepts and refuses', async (t) => {
  const queueHome = temporaryFolder(t, 'herdr-queue-parity-');
  const hookHome = temporaryFolder(t, 'herdr-hook-parity-');
  const questions = [COLOUR, LETTERS].map((q) => ({ ...q, header: 'Owner' }));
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
      root: hookHome, env: { FABRAIK_COORDINATED_JOB: '1', PRE_APPROVED_RUN_CARD: '857', HC_TERMINAL_ID: 't1', HERDR_APP_HOME: hookHome },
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

// new behaviour: the marker question asks the owner to release a card he has not yet seen, so its Needs you card shows
// what a deliver ask shows (the existing deliver-ask rendering): the merge title, decision card and screenshots the saved
// queue holds for its repository and card, or, where that queue was read before the merge, the line saying none is shown
// here with its cause, Retry and the control that opens Decisions to read it.
test('a Needs you marker question draws its card\'s merge title, decision card and screenshot from the saved queue, and Read it in Decisions where that queue predates it', async () => {
  const MARKER = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
    options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
  const ask = waitingMenuItem(1, { questions: [MARKER] });
  const merge = queueItem('merge', 5, { title: 'Release the marker panel', decisionCard: 'Ship the marker panel.', visual: undefined, screenshots: [storedShot('a')] });
  const agents = [herdrAgent('t1', 'blocked', 1)];
  const printed = () => ({ items: [ask], problems: [] });

  const saved = await inboxScene({ agents, printed, cache: panelCache([merge]) });
  const card = cardOf(saved.render(), ask.key);
  assert.ok(strings(card).includes('Release the marker panel'), `the card is titled with its merge's title: ${strings(card).join(' | ')}`);
  assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], "the card draws its merge's decision card");
  assert.deepEqual(nodesOf(card, 'image').map((node) => node.path), [storedShot('a')], "the card draws its merge's screenshot");
  assert.ok(!strings(card).includes(READ_IN_DECISIONS), 'with the merge drawn, nothing sends the owner to Decisions');

  const older = await inboxScene({ agents, printed, cache: panelCache([queueItem('merge', 6, { title: 'Another card' })]) });
  const before = cardOf(older.render(), ask.key);
  assert.ok(strings(before).includes('No decision card is shown here for card 5: the saved queue holds none for it'),
    `the card says no decision card is shown, and why: ${strings(before).join(' | ')}`);
  assert.deepEqual(decisionCards(before), [], "no other card's decision card is drawn");
  assert.deepEqual(itemButtons(before, ask.key).map(controlName).sort(),
    ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)], 'Retry joins the choices and Read it in Decisions');
  await older.click(buttonOf(older.render(), ask.key, READ_IN_DECISIONS));
  assert.deepEqual(older.overlays, [viewSpec('decisions', undefined, { fresh: true })], 'Read it in Decisions opens Decisions over the window');
});

// new behaviour (card #515, review repair 1): a Codex job asks the marker question through request_user_input, which its
// hook holds, so its Needs you card shows the same merge a Claude Code job's marker question shows.
// Card #414, claim 8.6: the marker cards' screenshots are stored copies, the only paths drawn.
test("a Codex job's held marker question draws its card's merge title, decision card and screenshot in Needs you", async () => {
  const MARKER = { id: 'marker', question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
    options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
  // Held as the Codex hook holds it: the Inbox lists it under Needs you only while its terminal, of this generation, reports Codex working.
  const ask = waitingMenuItem(1, { toolName: 'request_user_input', role: 'job', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, questions: [MARKER] });
  const merge = queueItem('merge', 5, { title: 'Release the marker panel', decisionCard: 'Ship the marker panel.', visual: undefined, screenshots: [storedShot('a')] });
  const agents = [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX }];
  const printed = () => ({ items: [ask], problems: [] });

  const saved = await inboxScene({ agents, printed, cache: panelCache([merge]) });
  saved.terminalList = [{ ...terminal('t1', { state: 'working', app: 'codex' }, '/repos/a'), pid: 2401, created_ms: 1_794_999_999_000 }];
  await saved.task(() => saved.render());
  const card = cardOf(saved.render(), ask.key);
  assert.ok(strings(card).includes('Release the marker panel'), `the card is titled with its merge's title: ${strings(card).join(' | ')}`);
  assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], "the card draws its merge's decision card");
  assert.deepEqual(nodesOf(card, 'image').map((node) => node.path), [CODEX.icon, storedShot('a')], "the card draws its runtime's icon, then its merge's screenshot");
});

// new behaviour: the Home's own card has the same number and version, so even a matching version cannot pick the repository.
test('ANTI-REGRESSION: held Codex reviews show only their product version in Inbox and Decisions', async (t) => {
  const { homeRepository, clone } = homeRoute(t);
  const { home } = releasedHome(t, [homeRepository]);
  const worktree = join(homeRepository, 'worktrees', ENROLLED, 'job-5');
  const marker = { id: 'removed', question: 'Did you remove the marker?', header: 'Review', multiSelect: false,
    options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
  const version = { head: DELIVER_VERSION.head, identity: `${DELIVER_VERSION.identity},${'3'.repeat(40)}` };
  const changed = 'The saved decision card is not the version the job asked about';
  const unread = 'the saved review could not be read';
  const reviews = [
    { fields: { version } },
    { fields: { version: { ...version, head: '4'.repeat(40) } }, cause: changed },
    { fields: { version: { ...version, identity: `${DELIVER_VERSION.identity},${'5'.repeat(40)}` } }, cause: changed },
    { fields: { versionUnread: unread }, cause: `The job could not read the version it asked about: ${unread}` },
  ];
  const coordinator = { role: 'coordinator', card: undefined, worktree: homeRepository };
  const invalid = [
    { productRepository: ENROLLED },
    { productRepository: join(homeRepository, 'projects', 'other') },
    { productRepository: clone, worktree: join(homeRepository, 'worktrees', ENROLLED, 'job-6') },
    { ...coordinator, productRepository: clone },
    { ...coordinator, version },
    { ...coordinator, versionUnread: unread },
    { productRepository: clone, questions: [{ ...DELIVER_QUESTION, id: 'deliver', header: marker.header }], version },
  ];
  const now = Date.now();
  const terminals = [];
  const ask = (fields) => {
    const n = terminals.length + 1;
    const address = `t${n}`;
    const pid = 2400 + n;
    const created = now - 2000;
    terminals.push({ ...terminal(address, { state: 'working', app: 'codex' }, homeRepository), pid, created_ms: created, foreground: { pid } });
    return writeAsk(home, address, n, { fields: { toolName: 'request_user_input', role: 'job', card: '5', repository: homeRepository,
      worktree, terminalPid: pid, terminalCreatedMs: created, askedAt: now - 1000, deadline: now + 60_000, questions: [marker], ...fields } });
  };
  const ids = reviews.map(({ fields }) => ask({ productRepository: clone, ...fields }));
  const plain = ask({ worktree: join(homeRepository, 'job-5'), version });
  const rejected = invalid.map(ask);
  const listed = spawnSync(process.execPath, [QUEUE, 'menus', terminalList(terminals), '--home', home], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const menus = JSON.parse(listed.stdout);
  const problem = (id) => menus.problems.find((line) => line.includes(id));
  assert.partialDeepStrictEqual(menuItem(menus, plain), { repository: homeRepository, version, answerable: true },
    `a marker can carry its version without an enrolled product: ${problem(plain)}`);
  for (const id of rejected) {
    assert.ok(problem(id), `the invalid held record ${id} has a problem line`);
    assert.equal(menuItem(menus, id), undefined);
  }
  for (const [index, id] of ids.entries()) {
    assert.partialDeepStrictEqual(menuItem(menus, id), { repository: clone, answerable: true, ...reviews[index].fields },
      `the held question names its product and review: ${problem(id)}`);
  }

  const merge = (repository, title, decisionCard, shot) => queueItem('merge', 5, {
    key: `${repository}#5`, repository, ...version, title, decisionCard, visual: undefined, screenshots: [storedShot(shot)],
  });
  const decoy = merge(homeRepository, 'Home release', 'Ship the Home.', 'b');
  const product = merge(clone, 'Product release', 'Ship the product.', 'a');
  const agents = terminals.map(({ address }, index) => ({ ...herdrAgent(address, 'working', index + 1), app: 'codex', program: CODEX }));
  const inbox = await inboxScene({ agents, printed: () => menus, cache: panelCache([decoy, product]) });
  inbox.terminalList = terminals;
  await inbox.task(() => inbox.render());
  const decisions = await itemScene([decoy, product, ...menus.items]);
  decisions.terminalList = terminals;
  for (const [index, id] of ids.entries()) {
    const { key } = menuItem(menus, id);
    const { cause } = reviews[index];
    await selectCard(decisions, key);
    const tree = decisions.render();
    const reading = nodeWithId(tree, `fabraik-queue-reading:${key}`);
    const proof = nodeWithId(tree, `fabraik-queue-proof:${key}`);
    const card = cardOf(inbox.render(), key);
    for (const [text, images] of [[card, card], [reading, proof]]) {
      assert.ok(flatText(text).includes(cause ?? product.decisionCard), `${id}: ${strings(text).join(' | ')}`);
      assert.ok(!flatText(text).includes(decoy.decisionCard));
      if (cause) assert.ok(!flatText(text).includes(product.decisionCard));
      const shots = nodesOf(images, 'image').map((node) => node.path).filter((path) => path !== CODEX.icon);
      assert.deepEqual([...new Set(shots)], cause ? [] : [storedShot('a')]);
    }
  }
});

// new behaviour (card #414, claim 6.9): when the job recorded an answer's end is when the owner's answer was handled.
test("an answered menu carries when its end was recorded, and today's stays listed after its terminal asks again", async (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  const { home, cache } = releasedHome(t, [repository]);
  const today = Math.floor(Date.now() / 1000) * 1000;
  // Each answered ask of the one terminal, by its number: when its end was recorded.
  for (const [n, endedAt] of [[1, today], [2, today - 24 * 3600_000]]) {
    writeAsk(home, 't1', n, { fields: { pid: GONE_PID }, files: { answer: colourAnswer(askIdOf(n), 'Blue'), taken: TAKEN, end: DELIVERED } });
    utimesSync(join(askFolder(home, 't1', askIdOf(n)), 'end.json'), endedAt / 1000, endedAt / 1000);
  }
  writeAsk(home, 't1', 3);

  await refresh({ home, runCollector: () => collectorDocument(), terminals: blockedAt('t1') });

  const menus = cache().items.filter((item) => item.category === 'menu').sort((a, b) => a.askId.localeCompare(b.askId));
  assert.deepEqual(menus.map((item) => [item.askId, item.delivery, item.answerable === true, item.handledAt]), [
    [askIdOf(1), 'delivered', false, today],
    [askIdOf(3), undefined, true, undefined],
  ], "today's answered ask stays listed beside the waiting one, and yesterday's does not");

  // card #414, slice 6 repair R3: an answered question kept for today holds none of his words; an undelivered one keeps them.
  const later = releasedHome(t, [repository]);
  writeAsk(later.home, 't1', 1, { fields: { pid: GONE_PID }, files: { answer: colourAnswer(askIdOf(1), 'QUOKKAVELVET'), taken: TAKEN, end: DELIVERED } });
  writeAsk(later.home, 't1', 2);
  writeAsk(later.home, 't2', 1, { fields: { pid: GONE_PID }, files: { answer: colourAnswer(askIdOf(1), 'AXOLOTLPRISM') } });
  writeAsk(later.home, 't2', 2);

  await refresh({ home: later.home, runCollector: () => collectorDocument(), terminals: blockedAt('t1', 't2') });

  const superseded = (name) => later.cache().items.find((item) => item.category === 'menu' && item.terminal === name && item.askId === askIdOf(1));
  const undelivered = superseded('t2');
  assert.deepEqual([undelivered?.delivery, undelivered?.words], ['undelivered', 'AXOLOTLPRISM'], 'an undelivered answer keeps its words');
  const answered = superseded('t1');
  assert.equal(answered?.delivery, 'delivered', "today's answered ask stays listed");
  assert.equal(answered.words, undefined, 'and carries no words');
  assert.ok(!JSON.stringify(answered).includes('QUOKKAVELVET'), 'the reply is nowhere in it');
});

test('a refresh keeps every board and current menu when old terminal receipts would overflow the cache', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOON_12TH });
  const repositories = [temporaryFolder(t, 'herdr-first-'), temporaryFolder(t, 'herdr-second-')];
  const { home, state, cache } = releasedHome(t, repositories);
  const path = join(state, 'queue.json');
  const stale = repositories.map((repository) => ({ repository, unreadable: 'too large to show', problems: [] }));
  writeFileSync(path, JSON.stringify({ ...panelCache([]), refreshedAt: localTime(11, 23), boards: stale }));

  // Four final receipts of 192 KiB each fit alone, as do the two 160 KiB boards. Together they exceed 1 MiB.
  const padded = { ...COLOUR, options: COLOUR.options.map((option) => ({ ...option, description: 'x'.repeat(96 * 1024) })) };
  const cards = repositories.map((_, index) => [floorCard(index + 1, 'a'.repeat(160 * 1024), 'Ready')]);
  const askedAt = Date.parse(localTime(11, 18));
  const yesterday = Date.parse(localTime(11, 23, 59));
  const today = Date.parse(localTime(12, 0, 1));
  const waiting = writeAsk(home, 'waiting', 1, { fields: { askedAt } });
  const sent = writeAsk(home, 'sending', 2, { fields: { askedAt }, files: { answer: colourAnswer(askIdOf(2), 'Blue') } });
  const endedAsk = (n, question, end, endedAt) => {
    const terminalName = `t${n}`;
    const answer = colourAnswer(askIdOf(n), 'the green one, please');
    const fields = { askedAt, pid: GONE_PID, questions: [question] };
    const files = { answer, end, ...(end === DELIVERED && { taken: { takenAt: endedAt - 1000 } }) };
    const id = writeAsk(home, terminalName, n, { fields, files });
    utimesSync(join(askFolder(home, terminalName, id), 'end.json'), endedAt / 1000, endedAt / 1000);
    return id;
  };
  const interruptedId = endedAsk(3, COLOUR, TAB, yesterday);
  const handledId = endedAsk(4, COLOUR, DELIVERED, today);
  for (const n of [5, 6, 7, 8]) endedAsk(n, padded, DELIVERED, yesterday);
  const store = join(home, 'data', 'fabraik-asks');
  const before = bytesUnder(store);

  await refresh({ home, terminals: blockedAt('waiting', 'sending'),
    runCollector: (repository) => collectorDocument({ board: { cards: cards[repositories.indexOf(repository)] } }) });
  const saved = cache();
  assert.deepEqual(saved.problems, []);
  assert.deepEqual(saved.boards.map((board) => board.unreadable), [undefined, undefined]);
  assert.deepEqual(saved.boards.map((board) => [board.repository, board.cards]), repositories.map((repo, i) => [repo, cards[i]]));
  assert.ok(statSync(path).size < 1024 * 1024);
  assert.deepEqual(saved.items.map((item) => item.askId).sort(), [waiting, sent, interruptedId, handledId]);
  assert.equal(menuItem(saved, waiting).answerable, true);
  assert.equal(menuItem(saved, sent).delivery, 'sent');
  const interrupted = menuItem(saved, interruptedId);
  assert.deepEqual([interrupted.delivery, interrupted.words], ['undelivered', 'the green one, please']);
  const handled = menuItem(saved, handledId);
  assert.deepEqual([handled.delivery, handled.handledAt], ['delivered', today]);
  assert.deepEqual(bytesUnder(store), before);
});

// --- A worker's asks, read and answered from another computer (card #578) ---
//
// On the computer that holds the asks, workerMenus lists the named terminals' asks for another computer's Inbox, and
// workerAnswer publishes that Inbox's answer only for the exact ask it drew. The terminal is Herdr's own "hc get" record,
// which carries status and no report. The words, the item fields and which asks are left out are the approved plan's; each
// digest is computed here from the ask's file.

/** @typedef {any} WorkerQueue any because a queue module without these exports must fail their own tests, not the type check */
const GENERATION = '4107:1798416000007';
const jobRecord = (address, fields = {}) => ({
  address, state: 'live', status: { state: 'blocked', app: 'claude-code' }, pid: 4107, created_ms: 1_798_416_000_007,
  labels: { 'fabraik.role': 'job', 'fabraik.workflow': 'a'.repeat(40) }, ...fields,
});
const askDigest = (home, address, id) => sha256(readFileSync(join(askFolder(home, address, id), 'ask.json'), 'utf8'));
const offering = (header, ...labels) => ({ question: header + ' for card 857?', header, multiSelect: false,
  options: labels.map((label) => ({ label, description: 'What ' + label + ' does' })) });
// Each question the Inbox leaves to the job's tab, by what it offers. Every one also offers the declining choice "Park the card".
const LEFT_OUT = {
  'a delivery question': offering('Deliver', 'Yes, deliver', 'Park the card'),
  'a marker question': offering('Marker', 'I removed the marker', 'Park the card'),
  'a deferral approval': offering('Deferral', DEFER_LABEL, 'Park the card'),
  'a testing gaps approval': offering('Testing gaps', 'Merge and accept these testing gaps', 'Park the card'),
  'a settings approval': offering('Settings', SETTINGS_LABEL, 'Park the card'),
};
const HELD_CODEX = { role: 'job', worktree: join(A, 'job-857'), toolName: 'request_user_input', terminalPid: 4107,
  terminalCreatedMs: 1_798_416_000_007, deadline: Date.now() + 3600_000, questions: [{ ...COLOUR, id: 'colour' }] };
const PLAN = { kind: 'plan', toolName: 'ExitPlanMode', questions: undefined, plan: '1. Read the store.\n2. Write the test.' };
const WITHHELD = { ...PERMISSION, input: 'Not shown here: it looks like it holds a credential', whole: false };
// A question and a plan that look like they hold a credential, each with words of its own that must not leave the computer.
const LEAKY_QUESTION = { questions: [{ ...COLOUR, question: 'Which QUOKKAVELVET colour?',
  options: [{ label: 'Red', description: 'Uses ' + SYNTHETIC_CREDENTIAL }, { label: 'Blue', description: 'The cool one' }] }] };
const LEAKY_PLAN = { ...PLAN, plan: 'AXOLOTLPRISM\n1. Export ' + SYNTHETIC_CREDENTIAL + '.' };
// Synthetic credentials `redact` has no pattern for, built from pieces so that no secret scanner reads one here.
const BASIC_VALUE = Buffer.from(['made-up-user', 'made-up-pass-1'].join(':')).toString('base64');
const BASIC_HEADER = ['Authorization:', 'Basic', BASIC_VALUE].join(' ');
const LABELLED_VALUE = ['Zq7', 'madeUpValue'].join('');
const PASSPHRASE = ['made', 'up', 'words', 'then4'].join(' ');
const byTerminal = (items) => items.toSorted((a, b) => a.terminal.localeCompare(b.terminal));

test("578 worker-menus lists a native job record's asks with digest and generation, leaves out delivery, marker and approval questions, and names an unreadable terminal", async (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  const records = {};
  let n = 0;
  const ask = (address, fields, files, record) => {
    n += 1;
    records[address] = jobRecord(address, record);
    return { n, id: writeAsk(home, address, n, { fields, files }) };
  };
  // What every listed ask carries, with its content and its state.
  const listed = (address, made, content) => ({
    terminal: address, askId: made.id, card: '857', kind: 'question', toolName: 'AskUserQuestion', askedAt: MENU_START + made.n * 1000, answerable: true,
    digest: askDigest(home, address, made.id), generation: GENERATION, ...content,
  });
  const question = ask('question');
  const permission = ask('permission', PERMISSION);
  const plan = ask('plan', PLAN);
  const handled = ask('handled', { pid: GONE_PID }, { answer: colourAnswer(askIdOf(n + 1), 'QUOKKAVELVET'), taken: TAKEN, end: DELIVERED });
  const expected = [
    listed('question', question, { questions: [COLOUR] }),
    listed('permission', permission, { kind: 'permission', toolName: 'Bash', input: 'npm test', whole: true }),
    listed('plan', plan, { kind: 'plan', toolName: 'ExitPlanMode', plan: PLAN.plan }),
    listed('handled', handled, { questions: [COLOUR], answerable: false, delivery: 'delivered',
      handledAt: Math.floor(statSync(join(askFolder(home, 'handled', handled.id), 'end.json')).mtimeMs) }),
  ];
  // Terminals read whole that list nothing: each question left out, a held Codex question whatever its
  // terminal reports, a record that is no job's, one Herdr has no status for, and one with no ask.
  Object.values(LEFT_OUT).forEach((left, index) => { ask('left-' + index, { questions: [left] }); });
  ask('held', HELD_CODEX);
  ask('held-working', HELD_CODEX, {}, { status: { state: 'working', app: 'codex' } });
  ask('coordinator', {}, {}, { labels: { 'fabraik.role': 'coordinator' } });
  ask('statusless', {}, {}, { status: undefined });
  records.idle = jobRecord('idle');
  // Terminals that cannot be read: Herdr fails, the session ended, or the ask's file is damaged.
  ask('unreachable');
  ask('ended', {}, {}, { state: 'finished' });
  const damaged = ask('damaged');
  writeFileSync(join(askFolder(home, 'damaged', damaged.id), 'ask.json'), '{"format": 1, "id": ');

  const result = await /** @type {WorkerQueue} */ (queueCommand).workerMenus({ home, terminals: Object.keys(records), readTerminal: (address) => {
    if (address === 'unreachable') throw new Error('hc get failed');
    return records[address];
  } });

  assert.deepEqual(Object.keys(result).sort(), ['items', 'unread']);
  assert.deepEqual(byTerminal(JSON.parse(JSON.stringify(result.items))), byTerminal(expected), 'only the asks the Inbox can answer or show are listed, each whole');
  assert.deepEqual(result.unread.toSorted(), ['damaged', 'ended', 'unreachable'], 'a terminal that could not be read is named, and no other is');
});

// The queue command as another computer runs it on this one: no --home, the Herdr home from its environment and a stand-in
// hc that serves records by address.
function workerQueue(t, home, records, timeout) {
  const bin = temporaryFolder(t, 'herdr-worker-bin-');
  writeFileSync(join(bin, 'hc'), [
    '#!' + process.execPath,
    'const records = ' + JSON.stringify(records) + ';',
    'const [verb, address, flag, ...extra] = process.argv.slice(2);',
    'if (verb !== "get" || !Object.hasOwn(records, address) || flag !== "--json" || extra.length > 0) process.exit(2);',
    'console.log(JSON.stringify(records[address]));',
  ].join('\n'), { mode: 0o755 });
  return queueOutsideHerdr({ HERDR_APP_HOME: home, PATH: bin + delimiter + process.env.PATH }, timeout);
}

// The queue command run outside any Herdr terminal or job, with `env` and each run's own `extra` set.
function queueOutsideHerdr(env, timeout = 60_000) {
  const { HC_TERMINAL_ID: _terminal, FABRAIK_COORDINATED_JOB: _job, ...outside } = process.env;
  return (args, extra = {}) => spawnSync(process.execPath, [QUEUE, ...args], { encoding: 'utf8', timeout, maxBuffer: 4 * 1024 * 1024, env: { ...outside, ...env, ...extra } });
}
const withoutShebang = process.platform === 'win32' && 'the controlled PATH uses extensionless executable scripts';

test('ANTI-REGRESSION: worker-menus prints a clean ask whole and nothing of a question or plan that looks like it holds a credential', { skip: withoutShebang }, (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  const asks = { t1: {}, t2: PLAN, t3: WITHHELD, t4: LEAKY_QUESTION, t5: LEAKY_PLAN,
    t6: { ...PLAN, plan: 'NARWHALQUARTZ\n1. Call it with ' + BASIC_HEADER }, t7: { ...PLAN, plan: 'PANGOLINOPAL\n1. Unlock with passphrase: ' + PASSPHRASE } };
  const ids = Object.entries(asks).map(([address, fields], index) => writeAsk(home, address, index + 1, { fields }));
  const queue = workerQueue(t, home, Object.fromEntries(Object.keys(asks).map((address) => [address, jobRecord(address)])));

  const run = queue(['worker-menus', ...Object.keys(asks)]);

  assert.deepEqual({ status: run.status, stderr: run.stderr }, { status: 0, stderr: '' });
  for (const kept of [SYNTHETIC_CREDENTIAL, 'QUOKKAVELVET', 'AXOLOTLPRISM', ids[3], ids[4], BASIC_VALUE, 'NARWHALQUARTZ', ids[5], PASSPHRASE, 'PANGOLINOPAL', ids[6]]) {
    assert.ok(!run.stdout.includes(kept), 'nothing of an ask that looks like it holds a credential is printed: ' + kept);
  }
  const { items, unread } = JSON.parse(run.stdout);
  const common = (address, index) => ({ terminal: address, askId: ids[index], card: '857', askedAt: MENU_START + (index + 1) * 1000, answerable: true,
    digest: askDigest(home, address, ids[index]), generation: GENERATION });
  assert.deepEqual(byTerminal(items), [
    { ...common('t1', 0), kind: 'question', toolName: 'AskUserQuestion', questions: [COLOUR] },
    { ...common('t2', 1), kind: 'plan', toolName: 'ExitPlanMode', plan: PLAN.plan },
    { ...common('t3', 2), kind: 'permission', toolName: 'Bash', input: WITHHELD.input, whole: false },
  ], 'a clean ask, and a permission whose text the hook withheld, is printed whole');
  assert.deepEqual(unread.toSorted(), ['t4', 't5', 't6', 't7'], 'the terminal of a withheld ask is named as unread');
});

// new behaviour: the relay reads an ask file of the largest size the queue reads within its time limit. The process is
// stopped after the time the relay gives the worker's command (WORKER_COMMAND_SECONDS in queue.mjs), so no time is
// measured, and no message holds the plan's text. The relay's own 1 MiB limit on a whole reply is checked by the reply
// test, so a worker whose asks print more than that is shown as not read.
test('ANTI-REGRESSION: worker-menus prints a clean ask of the largest size whole, within the relay\'s time', { skip: withoutShebang }, (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  const write = (text) => writeAsk(home, 't1', 1, { fields: { ...PLAN, plan: text } });
  const fileSize = (ask) => statSync(join(askFolder(home, 't1', ask), 'ask.json')).size;
  // Each letter adds one byte to the file an empty plan makes.
  const plan = 'a'.repeat(1024 * 1024 - fileSize(write('')));
  const id = write(plan);
  assert.equal(fileSize(id), 1024 * 1024, 'the ask file has the largest size the queue reads');
  const queue = workerQueue(t, home, { t1: jobRecord('t1') }, 20_000);

  const run = queue(['worker-menus', 't1']);

  assert.equal(run.status, 0, 'worker-menus ends with status 0 within the process limit');
  const { items, unread } = JSON.parse(run.stdout);
  const expected = [{ terminal: 't1', askId: id, card: '857', askedAt: MENU_START + 1000, answerable: true,
    digest: askDigest(home, 't1', id), generation: GENERATION, kind: 'plan', toolName: 'ExitPlanMode', plan }];
  assert.ok(isDeepStrictEqual(items, expected), 'the one plan is printed whole');
  assert.deepEqual(unread, [], 'nothing is unread');
});

const pickOf = (question, label) => (id) => ({ format: 1, askId: id, by: 'panel', answers: { [question.question]: { choices: [label] } } });
const blueOf = pickOf(COLOUR, 'Blue');
const choiceOf = (choice) => (id) => ({ format: 1, askId: id, by: 'panel', choice });

test('ANTI-REGRESSION: worker-answer takes only the exact ask the panel showed', async (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  // Changes the ask's file as a fresh ask under the same id would: every answer that fitted it still fits.
  const reword = (folder) => {
    const file = join(folder, 'ask.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('The cool one', 'The cold one'));
  };
  /** @type {Record<string, { word: string, fields?: object, files?: object, record?: object, unreadable?: boolean, env?: object, answer?: (id: string) => unknown, digest?: string, generation?: string, askId?: string, newer?: boolean, before?: (folder: string) => void, during?: (folder: string) => void }>} */
  const rows = {
    'the exact question': { word: 'saved' },
    'the exact permission': { word: 'saved', fields: PERMISSION, answer: choiceOf('Allow once') },
    'the exact plan': { word: 'saved', fields: PLAN, answer: choiceOf('Approve plan') },
    'a permission the hook withheld, denied': { word: 'saved', fields: WITHHELD, answer: choiceOf('Deny') },
    'bytes changed since the panel drew it': { word: 'changed', before: reword },
    'bytes changed during the terminal read': { word: 'changed', during: reword },
    'another digest': { word: 'changed', digest: 'b'.repeat(64) },
    'the generation of another process': { word: 'changed', record: { pid: 4108 } },
    'the generation of another start': { word: 'changed', record: { created_ms: 1_798_416_000_008 } },
    'an ended terminal': { word: 'changed', record: { state: 'finished' } },
    'a terminal that cannot be read': { word: 'elsewhere', unreadable: true },
    'another ask than the one that waits': { word: 'changed', askId: 'f'.repeat(32) },
    'an ask a newer one replaced': { word: 'changed', newer: true },
    'an ask whose hook has ended': { word: 'changed', fields: { pid: GONE_PID } },
    'an ask answered in its tab': { word: 'changed', files: { end: TAB } },
    ...Object.fromEntries(Object.entries(LEFT_OUT).map(([kind, question]) => [kind,
      { word: 'elsewhere', fields: { questions: [question] }, answer: pickOf(question, 'Park the card') }])),
    'a delivery choice on the second question': { word: 'elsewhere', fields: { questions: [COLOUR, LEFT_OUT['a delivery question']] },
      answer: (id) => ({ format: 1, askId: id, by: 'panel', answers: { ...blueOf(id).answers, ...pickOf(LEFT_OUT['a delivery question'], 'Park the card')(id).answers } }) },
    'a held Codex question': { word: 'elsewhere', fields: HELD_CODEX, answer: (id) => ({ format: 1, askId: id, by: 'panel', answers: { colour: { choices: ['Blue'] } } }) },
    'a terminal that is no job': { word: 'elsewhere', record: { labels: { 'fabraik.role': 'coordinator' } } },
    'a question that looks like it holds a credential': { word: 'elsewhere', fields: LEAKY_QUESTION, answer: pickOf(LEAKY_QUESTION.questions[0], 'Blue') },
    'a plan that looks like it holds a credential': { word: 'elsewhere', fields: LEAKY_PLAN, answer: choiceOf('Approve plan') },
    'an answer by Chief': { word: 'caller', answer: (id) => ({ ...blueOf(id), by: 'chief', window: 'c'.repeat(32), rationale: 'Blue fits.' }) },
    'an answer by the Coordinator': { word: 'caller', answer: (id) => ({ ...blueOf(id), by: 'coordinator' }) },
    'a caller in a Herdr terminal': { word: 'caller', env: { HC_TERMINAL_ID: 't3' } },
    'a caller in a coordinated job': { word: 'caller', env: { FABRAIK_COORDINATED_JOB: '1' } },
    'a caller in a Herdr terminal, for a changed ask': { word: 'caller', env: { HC_TERMINAL_ID: 't3' }, digest: 'b'.repeat(64) },
    'an allow on a call not shown whole': { word: 'invalid', fields: { ...PERMISSION, whole: false }, answer: choiceOf('Allow once') },
    'an answer that is not JSON': { word: 'invalid', answer: () => '{"format": 1,' },
    'an answer that is not JSON, for a changed ask': { word: 'invalid', answer: () => '{"format": 1,', digest: 'b'.repeat(64) },
    'an answer over 64 KiB': { word: 'invalid', answer: (id) => JSON.stringify(blueOf(id)) + ' '.repeat(64 * 1024) },
    'an answer that names another ask': { word: 'invalid', answer: () => blueOf('f'.repeat(32)) },
    'a choice the ask does not offer': { word: 'invalid', answer: pickOf(COLOUR, 'Green') },
    'an answer that looks like it holds a credential': { word: 'invalid', answer: (id) => colourAnswer(id, 'use ' + SYNTHETIC_CREDENTIAL) },
  };

  const outcomes = {};
  for (const [index, [name, row]] of Object.entries(rows).entries()) {
    const address = 't' + (index + 1);
    const n = index * 2 + 1;
    const id = writeAsk(home, address, n, { fields: row.fields, files: row.files });
    const digest = row.digest ?? askDigest(home, address, id);
    if (row.newer) writeAsk(home, address, n + 1);
    const folder = askFolder(home, address, id);
    row.before?.(folder);
    let before = bytesUnder(dirname(folder));
    const answer = (row.answer ?? blueOf)(id);
    const word = await /** @type {WorkerQueue} */ (queueCommand).workerAnswer({
      home, terminal: address, askId: row.askId ?? id, digest, generation: GENERATION, env: row.env ?? {},
      answer: typeof answer === 'string' ? answer : JSON.stringify(row.askId ? blueOf(row.askId) : answer),
      readTerminal: (asked) => {
        assert.equal(asked, address, name + ': the ask\'s own terminal is read');
        if (row.unreadable) throw new Error('hc get timed out');
        row.during?.(folder);
        before = bytesUnder(dirname(folder));
        return jobRecord(address, row.record);
      },
    });
    const after = bytesUnder(dirname(folder));
    const wrote = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => !isDeepStrictEqual(before[path], after[path]));
    outcomes[name] = { word, wrote: wrote.map((path) => basename(path)) };
    if (word === 'saved') assert.deepEqual(JSON.parse(readFileSync(join(folder, 'answer.json'), 'utf8')), answer, name + ': the answer saved is the one sent');
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.entries(rows).map(([name, { word }]) => [name, { word, wrote: word === 'saved' ? ['answer.json'] : [] }])),
    'each row gives its word, and only an exact ask gains a file');
});

test('ANTI-REGRESSION: worker-answer refuses any second answer, the same one included, changes no file, and checks the binding first', async (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  const send = (address, id, fields = {}) => /** @type {WorkerQueue} */ (queueCommand).workerAnswer({ home, terminal: address, askId: id,
    digest: askDigest(home, address, id), generation: GENERATION, answer: JSON.stringify(blueOf(id)), env: {}, readTerminal: () => jobRecord(address), ...fields });
  const first = writeAsk(home, 't1', 1);
  assert.equal(await send('t1', first), 'saved');
  const damaged = writeAsk(home, 't2', 2, { files: { answer: 'an earlier answer, kept as it is' } });
  const left = LEFT_OUT['a delivery question'];
  const delivery = writeAsk(home, 't3', 3, { fields: { questions: [left] }, files: { answer: pickOf(left, 'Park the card')(askIdOf(3)) } });
  const saved = bytesUnder(home);

  const again = {
    'the same answer': await send('t1', first),
    'another answer': await send('t1', first, { answer: JSON.stringify(pickOf(COLOUR, 'Red')(first)) }),
    'an answer beside a damaged one': await send('t2', damaged),
    'another digest': await send('t1', first, { digest: 'b'.repeat(64) }),
    'another generation': await send('t1', first, { generation: '4108:1798416000007' }),
    'a question left out': await send('t3', delivery, { answer: JSON.stringify(pickOf(left, 'Park the card')(delivery)) }),
  };

  assert.deepEqual(again, {
    'the same answer': 'answered', 'another answer': 'answered', 'an answer beside a damaged one': 'answered',
    'another digest': 'changed', 'another generation': 'changed', 'a question left out': 'elsewhere',
  }, 'a saved answer is told only to a caller that names the exact ask');
  assert.deepEqual(bytesUnder(home), saved, 'no refused answer changes a file');
});

test('578 the worker-answer command publishes one answer and exits 0 with a refusal from a Herdr terminal', { skip: withoutShebang }, (t) => {
  const home = temporaryFolder(t, 'herdr-worker-home-');
  const queue = workerQueue(t, home, { t1: jobRecord('t1'), t2: jobRecord('t2') });
  const command = (address, id) => ['worker-answer', address, id, askDigest(home, address, id), GENERATION, '--answer', JSON.stringify(blueOf(id))];
  const outcome = ({ status, stdout, stderr }) => ({ status, stderr, printed: status === 0 ? JSON.parse(stdout) : stdout });
  const [open, refused] = [writeAsk(home, 't1', 1), writeAsk(home, 't2', 2)];

  assert.deepEqual(outcome(queue(command('t1', open))), { status: 0, stderr: '', printed: { result: 'saved' } });
  assert.deepEqual(JSON.parse(readFileSync(join(askFolder(home, 't1', open), 'answer.json'), 'utf8')), blueOf(open));

  const before = bytesUnder(home);
  assert.deepEqual(outcome(queue(command('t1', open))), { status: 0, stderr: '', printed: { result: 'answered' } }, 'the ask takes one answer');
  assert.deepEqual(outcome(queue(command('t2', refused), { HC_TERMINAL_ID: 't9' })), { status: 0, stderr: '', printed: { result: 'caller' } });
  assert.deepEqual(bytesUnder(home), before, 'a refusal writes nothing');
});

// --- The relay to a worker's asks (card #578) ---
//
// On the computer that draws the Inbox, remoteWait waits for a worker's doorbell, remoteMenus reads the workers' asks and
// remoteAnswer relays one answer. Each takes `readWorkers`, which gives the lead file's workers as a map from machine name to Home path,
// or to undefined where it sets none; `hc(args)`, which resolves to the finished run `{ code, stdout, stderr }` and rejects where
// hc could not start or was stopped; and `connect()`, one held `hc connect` as `{ send(request), messages, close() }`, whose
// `messages` yields each parsed line and ends with the connection. The words, lines and argument lists are the approved
// plan's, written out here.

/** @typedef {any} Relay any because a queue module without these exports must fail their own tests, not the type check */
const MACBOOK_HOME = '/Users/owner/home';
const LAUNCHED = 'a'.repeat(40);
const LAUNCHED_LATER = 'b'.repeat(40);
const pinnedRoot = (commit) => MACBOOK_HOME + '/.git/fabraik-workflow/' + commit;
const pinnedQueue = (commit) => pinnedRoot(commit) + '/.agents/herdr/fabraik-queue/queue.mjs';
const launchedFrom = (root) => ['/usr/bin/env', 'FABRAIK_COORDINATED_JOB=1', 'FABRAIK_WORKFLOW_ROOT=' + root, 'claude'];
const remoteJob = (fields = {}) => jobRecord('', { argv: launchedFrom(pinnedRoot(LAUNCHED)), ...fields });
const machineRow = (name, fields = {}) => ({ host: name + '-host', id: name + '-core', name, state: 'connected', target: name, version: '0.1.23', ...fields });
const onWorker = (machine, ...words) => ['exec', '--on', machine, '--json', '--timeout', '20', '--env', 'NODE_NO_WARNINGS=1', '--env', 'NODE_OPTIONS=',
  '--env', 'NODE_PATH=', '--env', 'NODE_COMPILE_CACHE=', '--env', 'NODE_V8_COVERAGE=', '--env', 'NODE_REDIRECT_WARNINGS=', '--', ...words];
const jobList = (machine) => onWorker(machine, 'hc', 'ls', '--label', 'fabraik.role=job', '--json');
// Ask `n` as worker-menus prints it.
const remoteItem = (terminal, n, fields = {}) => ({ terminal, askId: askIdOf(n), card: '857', kind: 'question', toolName: 'AskUserQuestion',
  askedAt: MENU_START + n * 1000, questions: [COLOUR], answerable: true, digest: 'd'.repeat(64), generation: GENERATION, ...fields });
const printedMenus = (items, unread = []) => workerRun(JSON.stringify({ items, unread }));
const asPrinted = (value) => JSON.parse(JSON.stringify(value));

// The seams over the stand-in Herdr `world`. `calls` holds each hc argument list and each connection request in the order they
// came. `after`, given the connection, runs once `replies` requests were answered, and `stopped` names the hc runs that never finish.
function relay(world, { replies = 0, after = () => {}, stopped = () => false } = /** @type {{ replies?: number, after?: (line: { push: (message: object) => void, end: () => void }) => void, stopped?: (args: string[]) => boolean }} */ ({})) {
  const calls = [];
  const held = { opened: 0, closed: 0 };
  const hc = async (args) => {
    calls.push(args);
    if (stopped(args)) throw new Error('hc was stopped at its time limit');
    return herdrRun(world, args);
  };
  const connect = () => {
    held.opened += 1;
    let open = true;
    let closed = false;
    /** @type {import('node:stream/web').ReadableStreamDefaultController} */
    let line;
    const messages = new ReadableStream({ start: (controller) => { line = controller; }, cancel: () => { open = false; } });
    const push = (message) => { if (open) line.enqueue(message); };
    const end = () => {
      if (open) line.close();
      open = false;
    };
    let answered = 0;
    const send = (request) => {
      calls.push(request);
      setImmediate(() => {
        push(herdrReply(world, request));
        answered += 1;
        if (answered === replies) after({ push, end });
      });
    };
    const close = () => {
      if (!closed) held.closed += 1;
      closed = true;
      end();
    };
    return { send, messages, close };
  };
  return { hc, connect, calls, held };
}
const DOORBELL = 'fabraik.inbox';
const ringOf = (machine, name = DOORBELL) => ({ jsonrpc: '2.0', method: 'event', params: { data: { name, version: 9 }, ...(machine && { machine }), seq: 7, type: 'doc' } });
const versionRead = (machine) => ({ jsonrpc: '2.0', method: 'doc.get', params: { name: DOORBELL, on: machine } });
const withoutId = ({ id: _id, ...request }) => request;

test('578 remote-wait names the worker whose version already changed or that rings, every worker on missed events and none at its limit, and fails when its own connection ends', async () => {
  const readWorkers = () => new Map([['macbook', MACBOOK_HOME], ['studio', '/home/owner/home'], ['spare', undefined]]);
  const FAILED = 'failed';
  const seen = { macbook: 4, studio: 9 };
  const versions = { macbook: 4, studio: 9, spare: 2 };
  const missed = { jsonrpc: '2.0', method: 'missed', params: { seq: 12, terminals: [] } };
  /** @type {Record<string, { seen?: object, versions?: object, replies?: number, after?: (line: { push: (message: object) => void, end: () => void }) => void, ends: string[] | string }>} */
  const rows = {
    'a version that already changed': { versions: { ...versions, macbook: 5 }, ends: ['macbook'] },
    'two versions that already changed': { versions: { ...versions, macbook: 5, studio: 1 }, ends: ['macbook', 'studio'] },
    'a version that cannot be read': { versions: { ...versions, studio: 'unavailable' }, ends: ['studio'] },
    'a ring': { after: ({ push }) => push(ringOf('studio')), ends: ['studio'] },
    'the first of two rings': { after: ({ push }) => { push(ringOf('macbook')); push(ringOf('studio')); }, ends: ['macbook'] },
    'a ring of a worker missing from seen': { after: ({ push }) => push(ringOf('spare')), ends: ['spare'] },
    'a ring with nothing seen yet': { seen: {}, after: ({ push }) => push(ringOf('macbook')), ends: ['macbook'] },
    'no ring but this computer\'s, another machine\'s, another document\'s and a heartbeat': { after: ({ push }) => {
      for (const message of [ringOf(undefined), ringOf('laptop'), ringOf('macbook', 'other.document'), { jsonrpc: '2.0', method: 'heartbeat', params: {} }]) push(message);
      push(ringOf('studio'));
    }, ends: ['studio'] },
    'missed events': { after: ({ push }) => push(missed), ends: ['macbook', 'studio', 'spare'] },
    'its limit': { ends: [] },
    'the end of its own connection': { after: ({ end }) => end(), ends: FAILED },
    // Two replies are the subscription's and macbook's version, so the ring comes before studio's version.
    'a ring after a changed version': { versions: { ...versions, macbook: 5 }, replies: 2, after: ({ push }) => push(ringOf('studio')), ends: ['macbook', 'studio'] },
  };

  for (const [name, row] of Object.entries(rows)) {
    const asked = row.seen ?? seen;
    const limit = new AbortController();
    const limits = [];
    // A wait nothing else ends reaches its limit, so a missed ring fails its row instead of hanging.
    const after = (line) => {
      row.after?.(line);
      setImmediate(() => limit.abort());
    };
    const { connect, calls, held } = relay({ versions: row.versions ?? versions }, { replies: row.replies ?? 1 + Object.keys(asked).length, after });
    const waiting = /** @type {Relay} */ (queueCommand).remoteWait({ readWorkers, seen: asked, connect, timeout: (ms) => {
      limits.push(ms);
      return limit.signal;
    } });
    const outcome = await waiting.then((result) => result, () => FAILED);

    assert.deepEqual(outcome, row.ends === FAILED ? FAILED : { changed: row.ends }, name);
    assert.deepEqual(limits, [540_000], name + ': a wait lasts 540 seconds at most');
    assert.deepEqual(calls.map(withoutId), [{ jsonrpc: '2.0', method: 'events.subscribe', params: { docs: [DOORBELL] } }, ...Object.keys(asked).map(versionRead)],
      name + ': it subscribes first, then reads the version of each worker it was given one for, and of no other');
    assert.equal(new Set(calls.map(({ id }) => id)).size, calls.length, name + ': each request has its own id');
    assert.deepEqual(held, { opened: 1, closed: 1 }, name + ': the one connection is closed');
  }
});

test("578 remote-menus gives each worker's asks with its machine, and tells an unreachable worker from one with unread questions", async () => {
  const homes = new Map([['macbook', MACBOOK_HOME], ['studio', MACBOOK_HOME], ['homeless', undefined],
    ...['gone', 'cut', 'twin', 'mute', 'blind'].map((name) => /** @type {[string, string]} */ ([name, MACBOOK_HOME]))]);
  const later = { labels: { 'fabraik.role': 'job', 'fabraik.workflow': LAUNCHED_LATER }, argv: launchedFrom(pinnedRoot(LAUNCHED_LATER)) };
  const [colour, permission, handled] = [remoteItem('t1', 1), remoteItem('t2', 2, PERMISSION),
    remoteItem('t1', 3, { answerable: false, delivery: 'delivered', handledAt: MENU_START + 9000 })];
  const world = {
    machines: [machineRow('macbook'), machineRow('studio'), machineRow('homeless'), machineRow('cut', { state: 'unreachable' }),
      machineRow('twin'), machineRow('twin', { id: 'other-core' }), machineRow('mute'), machineRow('blind')],
    versions: { macbook: 4, studio: 0, homeless: 1, cut: 1, twin: 1, mute: 'unavailable', blind: 1 },
    jobs: {
      macbook: {
        t1: remoteJob(), t2: remoteJob(), t3: remoteJob(later),
        // Copies that are not the one the lead file's Home gives, none of which is run.
        t4: remoteJob({ argv: undefined }),
        t5: remoteJob({ argv: launchedFrom('/tmp/other/.git/fabraik-workflow/' + LAUNCHED) }),
        t6: remoteJob({ argv: launchedFrom(pinnedRoot(LAUNCHED_LATER)) }),
        t7: remoteJob({ argv: ['/usr/bin/env', 'FABRAIK_WORKFLOW_ROOT=' + pinnedRoot(LAUNCHED), 'FABRAIK_WORKFLOW_ROOT=' + pinnedRoot(LAUNCHED), 'claude'] }),
        t8: remoteJob({ argv: ['env', 'FABRAIK_WORKFLOW_ROOT=' + pinnedRoot(LAUNCHED), 'claude'] }),
        t9: remoteJob({ argv: ['/usr/bin/env', 'claude', 'FABRAIK_WORKFLOW_ROOT=' + pinnedRoot(LAUNCHED)] }),
        t10: remoteJob({ labels: { 'fabraik.role': 'job', 'fabraik.workflow': 'main' }, argv: launchedFrom(pinnedRoot('main')) }),
        t11: 'unavailable', t12: 'not_found', 'laptop/t1': remoteJob(),
      },
      studio: { t1: remoteJob() },
      homeless: { t1: remoteJob() }, cut: { t1: remoteJob() }, twin: { t1: remoteJob() }, mute: { t1: remoteJob() },
    },
    runs: {
      macbook: { 'worker-menus t1 t2': printedMenus([colour, permission, handled], ['t2']) },
      studio: { 'worker-menus t1': printedMenus([]) },
    },
  };
  const read = relay(world);
  const all = await /** @type {Relay} */ (queueCommand).remoteMenus({ names: [], readWorkers: () => homes, hc: read.hc, connect: read.connect });

  assert.deepEqual(Object.keys(all), ['machines']);
  assert.deepEqual(all.machines.map(({ name }) => name).toSorted(), [...homes.keys()].toSorted(), 'every worker is named, whatever could be read');
  const machine = (name) => asPrinted(all.machines.find((entry) => entry.name === name));
  const { items, unread, ...macbook } = machine('macbook');
  assert.deepEqual(macbook, { name: 'macbook', id: 'macbook-core', version: 4, reached: true });
  assert.deepEqual(items, asPrinted([colour, permission, handled]), 'the asks that could be read are given whole');
  assert.deepEqual(unread.toSorted(), ['t10', 't11', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'],
    'a failed run, a failed read, a copy that is not the Home\'s and a terminal the worker names are unread; an ended terminal is not');
  assert.deepEqual(machine('studio'), { name: 'studio', id: 'studio-core', version: 0, reached: true, unread: [], items: [] }, 'a worker read whole with no ask');
  const state = ({ reached, unread: missing, items: found }) => ({ reached, unread: missing, items: found });
  assert.deepEqual(state(machine('homeless')), { reached: true, unread: 'all', items: [] }, 'a worker without a Home path was reached, and nothing on it was read');
  for (const name of ['gone', 'cut', 'twin', 'mute', 'blind']) assert.deepEqual(state(machine(name)), { reached: false, unread: 'all', items: [] }, name + ' was not reached');

  const position = (call) => read.calls.findIndex((made) => isDeepStrictEqual(Array.isArray(made) ? made : withoutId(made), call));
  const listed = read.calls.filter((call) => call[0] === 'machine');
  assert.deepEqual(listed, [['machine', 'ls', '--json']]);
  const runsOn = (name) => read.calls.filter((call) => call[0] === 'exec' && call[2] === name);
  const asks = [onWorker('macbook', 'node', pinnedQueue(LAUNCHED), 'worker-menus', 't1', 't2'), onWorker('macbook', 'node', pinnedQueue(LAUNCHED_LATER), 'worker-menus', 't3')];
  assert.deepEqual(runsOn('macbook'), [jobList('macbook'), ...asks], 'the worker lists its jobs, then each verified copy runs once for its own jobs');
  assert.ok(position(versionRead('macbook')) !== -1 && position(versionRead('macbook')) < position(asks[0]), 'the version is read before the asks');
  assert.ok(read.calls.some((call) => isDeepStrictEqual(call, ['get', 'macbook/t1', '--json'])), 'a job is read through its machine');
  assert.ok(!read.calls.some((call) => call[0] === 'get' && call[1].includes('laptop')), "a terminal of the worker's own machines is not read");
  for (const name of ['gone', 'cut', 'twin']) assert.deepEqual(runsOn(name), [], 'nothing runs on ' + name);
  assert.ok(!runsOn('homeless').some((call) => call.includes('node')), 'no copy runs without a Home path');
  assert.equal(read.held.opened, read.held.closed, 'no connection stays open');

  const alone = relay(world);
  const one = await /** @type {Relay} */ (queueCommand).remoteMenus({ names: ['studio'], readWorkers: () => homes, hc: alone.hc, connect: alone.connect });
  assert.deepEqual(asPrinted(one), { machines: [machine('studio')] }, 'a named worker is read alone');
  assert.deepEqual(alone.calls.filter((call) => Array.isArray(call)), [['machine', 'ls', '--json'], jobList('studio'), ['get', 'studio/t1', '--json'],
    onWorker('studio', 'node', pinnedQueue(LAUNCHED), 'worker-menus', 't1')]);
  assert.deepEqual(alone.calls.filter((call) => !Array.isArray(call)).map(withoutId), [versionRead('studio')]);
});

test('ANTI-REGRESSION: a worker reply that is truncated, oversized, malformed or credential-bearing gives no item and none of its text', () => {
  const generations = new Map([['t7', GENERATION], ['t8', GENERATION]]);
  const read = (run) => asPrinted(/** @type {Relay} */ (queueCommand).readWorkerItems({ run, generations }));
  const WORDS = 'QUOKKAVELVET';
  const asked = [{ ...COLOUR, question: 'Which ' + WORDS + ' colour?' }];
  const seven = remoteItem('t7', 1, { questions: asked });
  const eight = remoteItem('t8', 2, { questions: asked });
  const text = JSON.stringify({ items: [seven, eight], unread: [] });
  const MIB = 1024 * 1024;

  // The largest reply taken: 50 items in exactly 1 MiB, each kind and state among them, fields the Inbox does not know dropped.
  const most = [eight, remoteItem('t7', 3, WITHHELD), remoteItem('t7', 4, PLAN), remoteItem('t7', 5, { answerable: false, delivery: 'undelivered', handledAt: MENU_START }),
    ...Array.from({ length: 46 }, (_, index) => remoteItem('t7', 10 + index))];
  const largest = JSON.stringify({ items: most.map((item) => ({ ...item, cause: WORDS, words: WORDS, category: WORDS })), unread: ['t8'] }).padEnd(MIB);
  assert.equal(Buffer.byteLength(largest), MIB);
  assert.deepEqual(read(workerRun(largest)), { items: asPrinted(most), unread: ['t8'] });

  const items = (...list) => workerRun(JSON.stringify({ items: list, unread: [] }));
  const changed = (fields) => items({ ...seven, ...fields }, eight);
  const rows = {
    'hc fails': { ...workerRun(text), code: 1 },
    'hc prints no JSON': { code: 0, stdout: WORDS, stderr: '' },
    'the command fails': workerRun(text, { code: 1 }),
    'the command times out': workerRun(text, { timed_out: true }),
    'a signal ends the command': workerRun(text, { code: null, signal: 9 }),
    'the output is truncated': workerRun(text, { truncated: true }),
    'the output is no base64': workerRun(text, { stdout: '!' + Buffer.from(text).toString('base64') }),
    'the output is no UTF-8': workerRun(text, { stdout: Buffer.concat([Buffer.from(text), Buffer.from([0x20, 0xff])]).toString('base64') }),
    'the output is over 1 MiB': workerRun(text.padEnd(MIB + 1)),
    'the output is no JSON': workerRun(text + WORDS),
    'the output is no object': workerRun('null'),
    'over 50 items': items(...Array.from({ length: 51 }, (_, index) => ({ ...seven, askId: askIdOf(index + 1) }))),
    'no list of items': workerRun(JSON.stringify({ items: { 0: seven }, unread: [] })),
    'no list of unread terminals': workerRun(JSON.stringify({ items: [seven, eight] })),
    'an unread terminal that was not asked for': workerRun(JSON.stringify({ items: [seven, eight], unread: ['t9'] })),
    'an item that is no object': items(seven, null),
    'a terminal that was not asked for': changed({ terminal: 't9' }),
    'another generation': changed({ generation: '4108:1798416000007' }),
    'an ask id of another shape': changed({ askId: 'f'.repeat(31) }),
    'a digest of another shape': changed({ digest: 'd'.repeat(63) }),
    'a card that is no text': changed({ card: 857 }),
    'a card that is no number': changed({ card: WORDS }),
    'an unknown kind': changed({ kind: WORDS }),
    'a tool name that is no text': changed({ toolName: 7 }),
    'a time that is no number': changed({ askedAt: WORDS }),
    'a question without questions': changed({ questions: undefined }),
    'a question without options': changed({ questions: [{ question: WORDS }] }),
    'a permission without its call': changed({ ...PERMISSION, input: undefined }),
    'a permission whose whole is no flag': changed({ ...PERMISSION, whole: WORDS }),
    'a plan without its text': changed({ ...PLAN, plan: undefined }),
    'an answerable that is no flag': changed({ answerable: WORDS }),
    'an unknown delivery': changed({ answerable: false, delivery: WORDS }),
    'a handled time that is no number': changed({ answerable: false, delivery: 'sent', handledAt: WORDS }),
    'a held question': changed({ toolName: 'request_user_input' }),
    ...Object.fromEntries(Object.entries(LEFT_OUT).map(([kind, question]) => [kind, changed({ questions: [...asked, question] })])),
  };
  for (const [name, run] of Object.entries(rows)) {
    const result = read(run);
    assert.deepEqual({ ...result, unread: result.unread.toSorted() }, { items: [], unread: ['t7', 't8'] }, name + ': no item, and every terminal asked for is unread');
  }

  for (const [name, content] of Object.entries({ question: LEAKY_QUESTION, plan: LEAKY_PLAN })) {
    const result = read(items(remoteItem('t7', 1, content), eight));
    assert.deepEqual(result, { items: [asPrinted(eight)], unread: ['t7'] }, 'a ' + name + ' that looks like it holds a credential leaves its own terminal unread');
  }

  const clean = ['Use basic authorization for this page?', 'The key: 3 cards']
    .map((question, index) => remoteItem('t7', index + 1, { questions: [{ ...COLOUR, question }] }));
  const labelled = {
    'a Basic Authorization header': BASIC_HEADER,
    'the header written as JSON': JSON.stringify({ Authorization: ['Basic', BASIC_VALUE].join(' ') }, null, 1),
    'another scheme': ['Authorization:', 'Digest', LABELLED_VALUE].join(' '),
    'a password with a colon': 'password: ' + LABELLED_VALUE,
    'a quoted api_key with a colon': '"api_key": "' + LABELLED_VALUE + '"',
    'a client_secret with a colon': 'client_secret: ' + LABELLED_VALUE,
    'a token followed by words': 'Which token: blue or green?',
    'a token followed by digits': 'Which token: 3 or 4?',
    'a password followed by a type name': 'password: string',
    'a password followed by a stand-in word': 'password: placeholder',
    'a passphrase of several words': JSON.stringify({ passphrase: PASSPHRASE }),
    'a Basic header of one short group': ['Authorization:', 'Basic', Buffer.from(['u', 'p'].join(':')).toString('base64')].join(' '),
    'a heading with an empty line and a sentence after it': 'Authorization:\n\nReview deployment settings before applying.',
    'a label and a colon that end the text': 'Enter the password:',
    'a passwd with a colon': 'passwd: ' + LABELLED_VALUE,
    'a space before the colon': 'token : ' + LABELLED_VALUE,
    'JSON text nested in JSON text': JSON.stringify({ command: JSON.stringify({ password: LABELLED_VALUE }) }),
    'a URL that holds a user and a password': ['https://', 'made-up-user', ':', LABELLED_VALUE, '@example.test/'].join(''),
    'a joined name that ends in a label': 'clientSecret: ' + LABELLED_VALUE,
    'a longer word that ends in a label': 'Reauthorization:\n\nReview deployment settings before applying.',
  };
  const given = Object.fromEntries(Object.entries(labelled).map(([name, input]) => {
    const { items: shown, unread } = read(items(remoteItem('t7', 1, { ...PERMISSION, input }), eight));
    return [name, { shown: shown.map(({ terminal }) => terminal), unread }];
  }));
  // One comparison, so that a clean text that is withheld does not hide a labelled one that is shown.
  assert.deepEqual({ clean: read(items(...clean)), given },
    { clean: { items: asPrinted(clean), unread: [] }, given: Object.fromEntries(Object.keys(labelled).map((name) => [name, { shown: ['t8'], unread: ['t7'] }])) },
    'a clean text is shown whole, and an ask with a URL password, or with a label followed by a colon whatever follows it, is withheld, with only its own terminal unread');
});

test('ANTI-REGRESSION: remote-answer reaches only the machine, job and workflow copy it was shown, never from a Herdr terminal or for another answerer, and reports a lost reply as unconfirmed', async (t) => {
  const id = askIdOf(1);
  const digest = 'd'.repeat(64);
  const sent = JSON.stringify(blueOf(id));
  const reply = (result) => workerRun(JSON.stringify({ result }));
  // Every call one relayed answer makes, in order; a refusal stops after the first few, as its row counts.
  const whole = [['machine', 'ls', '--json'], ['get', 'macbook-core/t7', '--json'],
    onWorker('macbook-core', 'node', pinnedQueue(LAUNCHED), 'worker-answer', 't7', id, digest, GENERATION, '--answer', sent)];
  const [NONE, MACHINE, RECORD, ALL] = [0, 1, 2, 3];
  /** @type {Record<string, { word: string, calls: number, machines?: object[], record?: object | string, run?: object, home?: string | null, machineId?: string, env?: object, answer?: string, stopped?: string }>} */
  const rows = {
    ...Object.fromEntries(['saved', 'changed', 'answered', 'elsewhere', 'invalid', 'caller'].map((word) => ['the worker answers ' + word, { word, calls: ALL, run: reply(word) }])),
    'another machine id': { word: 'machine', calls: MACHINE, machineId: 'studio-core' },
    'a machine that is not connected': { word: 'machine', calls: MACHINE, machines: [machineRow('macbook', { state: 'unreachable' })] },
    'a machine that is not listed': { word: 'machine', calls: MACHINE, machines: [machineRow('studio')] },
    'a machine listed twice': { word: 'machine', calls: MACHINE, machines: [machineRow('macbook'), machineRow('macbook', { id: 'other-core' })] },
    'an ended terminal': { word: 'changed', calls: RECORD, record: remoteJob({ state: 'finished' }) },
    'a missing terminal': { word: 'changed', calls: RECORD, record: 'not_found' },
    'the generation of another process': { word: 'changed', calls: RECORD, record: remoteJob({ pid: 4108 }) },
    'the generation of another start': { word: 'changed', calls: RECORD, record: remoteJob({ created_ms: 1_798_416_000_008 }) },
    'a record that cannot be read': { word: 'elsewhere', calls: RECORD, record: 'unavailable' },
    'a record read that never ends': { word: 'elsewhere', calls: RECORD, stopped: 'get' },
    'a copy under another root': { word: 'elsewhere', calls: RECORD, record: remoteJob({ argv: launchedFrom('/tmp/other/.git/fabraik-workflow/' + LAUNCHED) }) },
    'a copy of another commit than its label': { word: 'elsewhere', calls: RECORD, record: remoteJob({ argv: launchedFrom(pinnedRoot(LAUNCHED_LATER)) }) },
    'a label without launch arguments': { word: 'elsewhere', calls: RECORD, record: remoteJob({ argv: undefined }) },
    'a worker without a Home path': { word: 'elsewhere', calls: RECORD, home: null },
    'a caller in a Herdr terminal': { word: 'caller', calls: NONE, env: { HC_TERMINAL_ID: 't3' } },
    'a caller in a coordinated job': { word: 'caller', calls: NONE, env: { FABRAIK_COORDINATED_JOB: '1' } },
    'an answer by Chief': { word: 'caller', calls: NONE, answer: JSON.stringify({ ...blueOf(id), by: 'chief', window: 'c'.repeat(32), rationale: 'Blue fits.' }) },
    'an answer by the Coordinator': { word: 'caller', calls: NONE, answer: JSON.stringify({ ...blueOf(id), by: 'coordinator' }) },
    'an answer that is not JSON': { word: 'invalid', calls: NONE, answer: '{"format": 1,' },
    'an answer over 64 KiB': { word: 'invalid', calls: NONE, answer: sent + ' '.repeat(64 * 1024) },
    'an answer that names another ask': { word: 'invalid', calls: NONE, answer: JSON.stringify(blueOf('f'.repeat(32))) },
    'an answer that looks like it holds a credential': { word: 'invalid', calls: NONE, answer: JSON.stringify(colourAnswer(id, 'use ' + SYNTHETIC_CREDENTIAL)) },
    'a relay run that hc fails': { word: 'unconfirmed', calls: ALL, run: { ...reply('saved'), code: 1 } },
    'a relay run that never ends': { word: 'unconfirmed', calls: ALL, run: reply('saved'), stopped: 'exec' },
    'a worker command that fails': { word: 'unconfirmed', calls: ALL, run: workerRun(JSON.stringify({ result: 'saved' }), { code: 1 }) },
    'a worker command that times out': { word: 'unconfirmed', calls: ALL, run: workerRun(JSON.stringify({ result: 'saved' }), { timed_out: true }) },
    'a truncated reply': { word: 'unconfirmed', calls: ALL, run: workerRun(JSON.stringify({ result: 'saved' }), { truncated: true }) },
    'a reply that is no JSON': { word: 'unconfirmed', calls: ALL, run: workerRun('saved') },
    'an unknown word': { word: 'unconfirmed', calls: ALL, run: reply('constructor') },
    'a word only this computer gives': { word: 'unconfirmed', calls: ALL, run: reply('machine') },
  };

  const send = (hc, row = /** @type {{ machineId?: string, answer?: string, env?: object, home?: string | null }} */ ({})) => /** @type {Relay} */ (queueCommand)
    .remoteAnswer({ machine: 'macbook', machineId: row.machineId ?? 'macbook-core', terminal: 't7', askId: id, digest, generation: GENERATION,
      answer: row.answer ?? sent, env: row.env ?? {}, readWorkers: () => new Map([['macbook', row.home === null ? undefined : MACBOOK_HOME]]), hc });

  await t.test('an answer that holds an Authorization header is invalid and reaches no hc', async () => {
    const { hc, calls } = relay({ machines: [machineRow('macbook')], jobs: { macbook: { t7: remoteJob() } },
      runs: { macbook: { 'worker-answer': reply('saved') } } });
    const word = await send(hc, { answer: JSON.stringify(colourAnswer(id, BASIC_HEADER)) });
    assert.deepEqual({ word, calls }, { word: 'invalid', calls: [] });
  });

  await t.test('an answer that holds a passphrase of several words is invalid and reaches no hc', async () => {
    const { hc, calls } = relay({ machines: [machineRow('macbook')], jobs: { macbook: { t7: remoteJob() } },
      runs: { macbook: { 'worker-answer': reply('saved') } } });
    const word = await send(hc, { answer: JSON.stringify(colourAnswer(id, 'passphrase: ' + PASSPHRASE)) });
    assert.deepEqual({ word, calls }, { word: 'invalid', calls: [] });
  });

  await t.test('an answer whose question text holds a label and a colon is invalid and reaches no hc', async () => {
    const { hc, calls } = relay({ machines: [machineRow('macbook')], jobs: { macbook: { t7: remoteJob() } },
      runs: { macbook: { 'worker-answer': reply('saved') } } });
    const word = await send(hc, { answer: JSON.stringify(pickOf({ question: 'Which token: blue or green?' }, 'Blue')(id)) });
    assert.deepEqual({ word, calls }, { word: 'invalid', calls: [] });
  });

  await t.test('a name that moves to another machine after the machine list was read takes nothing with it', async () => {
    const jobs = { t7: remoteJob() };
    const run = { 'worker-answer': reply('saved') };
    const world = { machines: [machineRow('macbook')], jobs: { macbook: jobs, 'macbook-was': jobs }, runs: { macbook: run, 'macbook-was': run } };
    const { hc, calls } = relay(world);
    const word = await send(async (args) => {
      const listed = await hc(args);
      if (args[0] === 'machine') world.machines = [machineRow('macbook-was', { id: 'macbook-core' }), machineRow('macbook', { id: 'other-core' })];
      return listed;
    });
    const toNew = calls.filter(([verb, target, machine]) => (verb === 'get' && /^(macbook|other-core)\//.test(target))
      || (verb === 'exec' && ['macbook', 'other-core'].includes(machine)));
    assert.deepEqual(toNew, [], 'nothing, the answer text included, is addressed to the machine that now has the name');
    assert.deepEqual({ word, calls }, { word: 'saved', calls: whole }, 'the machine that was checked is read and answered');
  });

  const outcomes = {};
  for (const [name, row] of Object.entries(rows)) {
    const { hc, calls } = relay({ machines: row.machines ?? [machineRow('studio'), machineRow('macbook')], jobs: { macbook: { t7: row.record ?? remoteJob() } },
      runs: { macbook: { 'worker-answer': row.run ?? reply('saved') } } }, { stopped: ([verb]) => verb === row.stopped });
    outcomes[name] = { word: await send(hc, row), calls };
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.entries(rows).map(([name, { word, calls }]) => [name, { word, calls: whole.slice(0, calls) }])),
    'each row gives its word, and an answer leaves only for the exact machine, job and copy');
});

// The queue command on the computer that draws the Inbox: its lead file holds `lead` and `bin` is first on its PATH.
const inboxQueue = (t, lead, bin) => {
  const home = temporaryFolder(t, 'herdr-relay-home-');
  const queue = queueOutsideHerdr({ XDG_CONFIG_HOME: leadFolder(t, lead), PATH: bin + delimiter + process.env.PATH });
  return (args, extra) => queue([...args, '--home', home], extra);
};

test("578 the remote commands reach a worker through hc, pass on a worker's refusal and fail loudly when hc cannot run", { skip: withoutShebang }, (t) => {
  const lead = { workers: { macbook: { home: MACBOOK_HOME } } };
  const ask = remoteItem('t7', 1);
  const herdr = standInHerdr(t, { machines: [machineRow('macbook')], versions: { macbook: 4 }, jobs: { macbook: { t7: remoteJob() } },
    runs: { macbook: { 'worker-menus t7': printedMenus([ask]), 'worker-answer': workerRun('{"result":"changed"}\n') } } });
  const queue = inboxQueue(t, lead, herdr.bin);
  const sent = JSON.stringify(blueOf(ask.askId));
  const wait = ['remote-wait', '{"macbook":3}'];
  const answer = ['remote-answer', 'macbook', 'macbook-core', 't7', ask.askId, ask.digest, GENERATION, '--answer', sent];
  const outcome = ({ status, stdout, stderr }) => ({ status, stderr, printed: status === 0 ? JSON.parse(stdout) : stdout });

  assert.deepEqual(outcome(queue(['remote-menus'])), { status: 0, stderr: '', printed: { machines: [
    { name: 'macbook', id: 'macbook-core', version: 4, reached: true, unread: [], items: [ask] }] } });
  const menuRuns = [jobList('macbook'), onWorker('macbook', 'node', pinnedQueue(LAUNCHED), 'worker-menus', 't7')];
  assert.deepEqual(herdr.calls().filter(([verb]) => verb === 'exec'), menuRuns);
  assert.deepEqual(outcome(queue(wait)), { status: 0, stderr: '', printed: { changed: ['macbook'] } });
  assert.deepEqual(outcome(queue(answer)), { status: 0, stderr: '', printed: { result: 'changed' } }, "a worker's refusal is a result");
  const answered = herdr.calls().filter(([verb]) => verb === 'exec');
  const made = herdr.calls().length;
  assert.deepEqual(outcome(queue(answer, { HC_TERMINAL_ID: 't9' })), { status: 0, stderr: '', printed: { result: 'caller' } });
  assert.equal(herdr.calls().length, made, 'a refused caller runs no hc');

  const failing = temporaryFolder(t, 'herdr-relay-bin-');
  writeFileSync(join(failing, 'hc'), '#!/bin/sh\necho QUOKKAVELVET >&2\nexit 1\n', { mode: 0o755 });
  const missing = temporaryFolder(t, 'herdr-relay-bin-');
  for (const [why, command, PATH] of /** @type {[string, string[], string][]} */ ([['hc is missing', wait, missing],
    ['hc fails', ['remote-menus'], failing], ['hc fails', answer, failing]])) {
    const run = queue(command, { PATH });
    assert.deepEqual({ status: run.status, stdout: run.stdout }, { status: 1, stdout: '' }, why + ': ' + command[0] + ' fails and prints no result');
    assert.match(run.stderr, /^queue: [^\n]+\n$/, why + ': ' + command[0] + ' says so in one line');
    assert.doesNotMatch(run.stderr, /QUOKKAVELVET/, 'without what hc printed');
  }
  // Compared last, so that a relay addressed wrongly hides none of the runs above.
  const relayed = [...menuRuns, onWorker('macbook-core', 'node', pinnedQueue(LAUNCHED), 'worker-answer', 't7', ask.askId, ask.digest, GENERATION, '--answer', sent)];
  assert.deepEqual(answered, relayed);
});

test("578 menus names the lead file's workers, and without one names none and calls no Herdr command", { skip: withoutShebang }, (t) => {
  const herdr = standInHerdr(t, { machines: [machineRow('macbook')], versions: { macbook: 4 }, jobs: { macbook: {} }, runs: {} });
  const menus = (lead) => {
    const run = inboxQueue(t, lead, herdr.bin)(['menus', blockedAt('t1')]);
    assert.deepEqual({ status: run.status, stderr: run.stderr }, { status: 0, stderr: '' }, JSON.stringify(lead));
    const { workers, problems } = JSON.parse(run.stdout);
    return { workers, problems };
  };
  assert.deepEqual(menus({ cap: 3, workers: { macbook: { home: MACBOOK_HOME, cap: 2 }, studio: {} } }), { workers: ['macbook', 'studio'], problems: [] });
  assert.deepEqual(menus(undefined), { workers: undefined, problems: [] }, 'no worker is named where there is no lead file');
  const { workers, problems } = menus('{"workers": QUOKKAVELVET');
  assert.equal(workers, null, 'the workers are unknown for a lead file that is no JSON');
  assert.equal(problems.length, 1, 'and one line says so');
  assert.doesNotMatch(problems[0], /QUOKKA/, 'without what the file holds');
  assert.ok(problems[0].endsWith('so their questions were not read'), 'and says they were not read: ' + problems[0]);
  assert.deepEqual(herdr.calls(), [], 'the local menus call no Herdr command');

  // Every other lead file goes to the reader the command uses.
  const read = (lead) => /** @type {Relay} */ (queueCommand).readLeadWorkers(join(leadFolder(t, lead), 'fabraik', 'lead.json'));
  for (const lead of [{}, { cap: 'off' }, { workers: {} }]) {
    assert.deepEqual(read(lead), new Map(), 'no worker is named for the lead file ' + JSON.stringify(lead));
  }
  const refused = [[], { workers: ['macbook'] }, { workers: { local: {} } }, { workers: { 'QUOKKAVELVET/1': {} } },
    { workers: { macbook: 'QUOKKAVELVET' } }, ...['QUOKKAVELVET', '/', '/home/owner/', '/home/../QUOKKAVELVET', '/home/QUOKKA\nVELVET', 7].map((home) => ({ workers: { macbook: { home } } }))];
  for (const lead of refused) {
    assert.throws(() => read(lead), (error) => !/QUOKKA/.test(/** @type {Error} */ (error).message),
      'refused without what the file holds: ' + JSON.stringify(lead));
  }
});

// A stand-in hc first on the PATH that records each argument list and answers only `connect` carrying one `terminal.list`
// request with `reply` under the request's id, then exits `code`.
function standInList(t, /** @type {{ code?: number, result?: object }} */ { code = 0, ...reply }) {
  const bin = temporaryFolder(t, 'herdr-queue-list-bin-');
  const record = join(bin, 'calls');
  writeFileSync(record, '');
  writeFileSync(join(bin, 'hc'), [
    '#!' + process.execPath,
    'const args = process.argv.slice(2);',
    'require("node:fs").appendFileSync(' + JSON.stringify(record) + ', JSON.stringify(args) + "\\n");',
    'if (args.join(" ") !== "connect") process.exit(2);',
    'let input = "";',
    'process.stdin.setEncoding("utf8").on("data", (chunk) => { input += chunk; }).on("end", () => {',
    '  const lines = input.split("\\n").filter(Boolean);',
    '  const request = lines.length === 1 ? JSON.parse(lines[0]) : {};',
    '  if (request.jsonrpc !== "2.0" || request.method !== "terminal.list") process.exit(2);',
    '  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, ...' + JSON.stringify(reply) + ' }) + "\\n");',
    '  process.exitCode = ' + code + ';',
    '});',
  ].join('\n'), { mode: 0o755 });
  return { PATH: bin + delimiter + process.env.PATH, calls: () => readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}
// Herdr's own record of one local terminal, `status` null where it reports none; the reply that lists `terminals`.
const herdrRecord = (address, status, labels = {}) => ({ address, pid: 4107, foreground: { name: 'node', pid: 4108 },
  created_ms: 1_798_416_000_007, state: 'live', labels, status: status && { ...status, msg: '' } });
const listed = (terminals) => ({ result: { terminals, hidden_finished: 0, machines: [] } });
const answerableOf = (items) => items.filter((item) => item.answerable === true).map((item) => item.terminal).sort();
// A released home whose one repository collects nothing, so that a refresh reads the ask store.
const askHome = (t) => {
  const repository = temporaryFolder(t, 'herdr-queue-repo-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'owner-queue.mjs'), `process.stdout.write(${JSON.stringify(JSON.stringify(collectorDocument()))});\n`);
  return releasedHome(t, [repository]);
};
const UNANSWERABLE = "Waiting menus: Herdr's terminal list could not be read, so pending questions cannot be answered";

// new behaviour: the expected answerable questions are written by hand from card #639 and `menuTerminalReports` in main.js.
test("639 a queue read given no terminal list marks each question as the panel's own list does, and a passed list never reaches Herdr", { skip: withoutShebang }, (t) => {
  const { home, cache } = askHome(t);
  for (const [index, address] of ['t1', 't2', 't3', 't4'].entries()) writeAsk(home, address, index + 1);
  writeAsk(home, 't5', 5, { fields: HELD_CODEX });
  writeAsk(home, 't6', 6, { fields: HELD_CODEX });
  writeAsk(home, 't8', 8, { fields: HELD_CODEX });
  const claude = (state) => ({ state, app: 'claude-code' });
  const codex = { state: 'working', app: 'codex' };
  const parked = { 'fabraik.role': 'job', 'fabraik.card': '31', 'fabraik.stopped': 'parked' };
  const herdr = standInList(t, listed([
    herdrRecord('t1', claude('blocked')), herdrRecord('t2', claude('working')), herdrRecord('t3', null),
    herdrRecord('macbook/t4', claude('blocked')), herdrRecord('t5', codex), { ...herdrRecord('t6', codex), pid: 9999 },
    { ...herdrRecord('t8', codex), created_ms: 1_798_416_000_008 }, herdrRecord('t7', claude('idle'), parked),
  ]));
  const heldReport = (address, pid) => ({ address, report: codex, pid, foreground: { pid: 4108 }, created_ms: 1_798_416_000_007, state: 'live' });
  const panel = terminalList([
    terminal('t1', { state: 'blocked' }), terminal('t2', { state: 'working' }), terminal('t3', null),
    terminal('macbook/t4', { state: 'blocked' }), heldReport('t5', 4107), heldReport('t6', 9999),
    { ...heldReport('t8', 4107), created_ms: 1_798_416_000_008 },
    { ...terminal('t7', { state: 'idle' }), state: 'live', project: null, labels: parked },
  ]);
  const queue = queueOutsideHerdr({ XDG_CONFIG_HOME: leadFolder(t, undefined), PATH: herdr.PATH });
  const run = (...args) => {
    const done = queue([...args, '--home', home]);
    assert.equal(done.status, 0, done.stderr);
    return done.stdout;
  };
  const refreshed = (...args) => {
    run('refresh', ...args);
    const { items, problems } = cache();
    return { items: items.filter((item) => item.category === 'menu'), problems: problems.filter((line) => line.startsWith('Waiting menu')) };
  };

  const passed = JSON.parse(run('menus', panel));
  assert.deepEqual(answerableOf(passed.items), ['t1', 't5']);
  assert.deepEqual(passed.stopped.items.map((item) => [item.terminal, item.card, item.project]), [['t7', '31', null]]);
  const passedRefresh = refreshed(panel);
  assert.deepEqual(answerableOf(passedRefresh.items), ['t1', 't5']);
  const unread = JSON.parse(run('menus', 'not a list'));
  assert.deepEqual(answerableOf(unread.items), [], 'a passed list that is not JSON stays unread');
  assert.ok(unread.problems.includes(UNANSWERABLE), JSON.stringify(unread.problems));
  const unreadRefresh = refreshed('not a list');
  assert.deepEqual(answerableOf(unreadRefresh.items), [], 'a passed list that is not JSON stays unread on a refresh');
  assert.ok(unreadRefresh.problems.includes(UNANSWERABLE), JSON.stringify(unreadRefresh.problems));
  const empty = queue(['refresh', '--home', askHome(t).home]);
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(herdr.calls(), [], 'neither a passed list nor an empty ask store reaches Herdr');

  const listless = JSON.parse(run('menus'));
  assert.deepEqual(answerableOf(listless.items), ['t1', 't5'], 'a live question is marked answerable');
  assert.deepEqual(listless, passed);
  assert.deepEqual(refreshed(), passedRefresh);
  assert.deepEqual(herdr.calls(), [['connect'], ['connect']]);
});

// new behaviour: each refusal is of the question the control's good reply makes answerable.
test('ANTI-REGRESSION: 639 a queue read given no terminal list names the problem and marks no question answerable where Herdr cannot be reached or its reply is not recognised', { skip: withoutShebang }, (t) => {
  const { home, cache } = askHome(t);
  writeAsk(home, 't1', 1);
  const queue = queueOutsideHerdr({ XDG_CONFIG_HOME: leadFolder(t, undefined) });
  const run = (command, PATH) => {
    const done = queue([command, '--home', home], { PATH });
    assert.equal(done.status, 0, done.stderr);
    return command === 'menus' ? JSON.parse(done.stdout) : cache();
  };
  const blocked = herdrRecord('t1', { state: 'blocked', app: 'claude-code' });
  const good = listed([blocked]);
  const control = run('menus', standInList(t, good).PATH);
  assert.deepEqual(answerableOf(control.items), ['t1'], 'a live question is marked answerable');
  assert.deepEqual(control.problems, []);

  const { status: _status, ...noStatus } = blocked;
  const missing = temporaryFolder(t, 'herdr-queue-bin-');
  const unrecognised = standInList(t, listed([noStatus])).PATH;
  const rows = /** @type {[string, string][]} */ ([
    ['hc is not on the PATH', missing],
    ['hc fails after a good reply', standInList(t, { ...good, code: 1 }).PATH],
    ['a record with no status field', unrecognised],
  ]);
  for (const [why, PATH] of rows) {
    const read = run('menus', PATH);
    assert.deepEqual(answerableOf(read.items), [], why);
    assert.deepEqual(read.problems, [UNANSWERABLE], why);
    assert.deepEqual(read.stopped, UNLISTED, why);
  }
  const saved = run('refresh', unrecognised);
  assert.deepEqual(answerableOf(saved.items.filter((item) => item.category === 'menu')), [], 'a record with no status field');
  assert.deepEqual(saved.problems, [UNANSWERABLE], 'a record with no status field');
});

const read = async (stdout) => stoppedJobs(await herdrTerminals(async () => ({ code: 0, stdout, stderr: '' })), []);
// new behaviour: each unlisted reply differs from the control's, which is read with no problem.
test('639 a reply from Herdr that holds no whole terminal list leaves the list unread', async () => {
  const reply = (body) => JSON.stringify({ jsonrpc: '2.0', id: 1, ...body });
  const good = reply(listed([herdrRecord('t1', { state: 'blocked', app: 'claude-code' })]));
  assert.deepEqual((await read(good)).problems, [], 'the good reply is read');
  for (const [why, stdout] of [
    ['an error reply', reply({ error: { code: -32601, message: 'unknown method' } })],
    ['a reply that is not JSON', 'not JSON\n'],
    ['no output', ''],
    ['no terminals', reply({ result: { hidden_finished: 0, machines: [] } })],
    ['terminals that are no list', reply(listed({}))],
    ['a list holding null', reply(listed([null]))],
    ['an unknown status state', reply(listed([herdrRecord('t1', { state: 'asleep', app: 'claude-code' })]))],
  ]) assert.deepEqual(await read(stdout), UNLISTED, why);
});

// new behaviour: a reply that is not the answer to its own request, or that lists a terminal twice, leaves the list unread.
test('ANTI-REGRESSION: 639 a reply to another request, or one that lists a terminal twice, leaves the list unread', async () => {
  const blocked = herdrRecord('t1', { state: 'blocked', app: 'claude-code' });
  const working = herdrRecord('t1', { state: 'working', app: 'claude-code' });
  const good = listed([blocked]);
  assert.deepEqual((await read(JSON.stringify({ jsonrpc: '2.0', id: 1, ...good }))).problems, [], 'the good reply is read');
  assert.deepEqual((await read(JSON.stringify({ jsonrpc: '2.0', id: 1, ...listed([blocked, herdrRecord('macbook/t1', { state: 'blocked', app: 'claude-code' })]) }))).problems, [], 'two addresses are read');
  const refused = {
    'a reply to another request': await read(JSON.stringify({ jsonrpc: '2.0', id: 2, ...good })),
    'a reply with no id': await read(JSON.stringify({ jsonrpc: '2.0', ...good })),
    'a reply that is not JSON-RPC 2.0': await read(JSON.stringify({ id: 1, ...good })),
    'a terminal listed twice': await read(JSON.stringify({ jsonrpc: '2.0', id: 1, ...listed([working, blocked]) })),
  };
  assert.deepEqual(refused, {
    'a reply to another request': UNLISTED,
    'a reply with no id': UNLISTED,
    'a reply that is not JSON-RPC 2.0': UNLISTED,
    'a terminal listed twice': UNLISTED,
  });
});
