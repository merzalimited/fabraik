// herdr-queue-menus.test.mjs: the queue's notifications and menu answers: answer-menu parity with the owner-menu hook and delivery states. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync,
  writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import { refresh, waitingMenu as waitingMenuIn } from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { ownerMenu } from './owner-menu.mjs';
import { QUEUE, QUEUE_USAGE, A, B, sha256, temporaryFolder, releasedHome, collectorDocument, terminal, terminalList, ENROLLED, textOf, labelOf, OK,
  queueItem, nodesOf, queueCall, ran, itemButtons, buttonOf, itemNames, cardOf, selectCard, itemScene, DELIVER_VERSION, DELIVER_QUESTION,
  decisionCards, MENU_START, COLOUR, askIdOf, askFolder, GONE_PID, blockedAt, writeAsk, PERMISSION, TAKEN, DELIVERED, TAB, menuItem, strings,
  panelCache, waitingMenu as waitingMenuItem, inboxScene, herdrAgent, READ_IN_DECISIONS, viewSpec, CODEX, HOME, ASKS_FOLDER, COLOUR_QUESTION,
  menusPrint, commandsRun, refreshesOf, heldReads, nextTurn, controlName, sendName, called, decisionsScene } from './herdr-queue-fixtures.mjs';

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
  const merge = queueItem('merge', 5, { title: 'Release the marker panel', decisionCard: 'Ship the marker panel.', visual: undefined, screenshots: ['/shots/marker.png'] });
  const agents = [herdrAgent('t1', 'blocked', 1)];
  const printed = () => ({ items: [ask], problems: [] });

  const saved = await inboxScene({ agents, printed, cache: panelCache([merge]) });
  const card = cardOf(saved.render(), ask.key);
  assert.ok(strings(card).includes('Release the marker panel'), `the card is titled with its merge's title: ${strings(card).join(' | ')}`);
  assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], "the card draws its merge's decision card");
  assert.deepEqual(nodesOf(card, 'image').map((node) => node.path), ['/shots/marker.png'], "the card draws its merge's screenshot");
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
test("a Codex job's held marker question draws its card's merge title, decision card and screenshot in Needs you", async () => {
  const MARKER = { id: 'marker', question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
    options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
  // Held as the Codex hook holds it: the Inbox lists it under Needs you only while its terminal, of this generation, reports Codex working.
  const ask = waitingMenuItem(1, { toolName: 'request_user_input', role: 'job', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000, questions: [MARKER] });
  const merge = queueItem('merge', 5, { title: 'Release the marker panel', decisionCard: 'Ship the marker panel.', visual: undefined, screenshots: ['/shots/marker.png'] });
  const agents = [{ ...herdrAgent('t1', 'working', 1), app: 'codex', program: CODEX }];
  const printed = () => ({ items: [ask], problems: [] });

  const saved = await inboxScene({ agents, printed, cache: panelCache([merge]) });
  saved.terminalList = [{ ...terminal('t1', { state: 'working', app: 'codex' }, '/repos/a'), pid: 2401, created_ms: 1_794_999_999_000 }];
  await saved.task(() => saved.render());
  const card = cardOf(saved.render(), ask.key);
  assert.ok(strings(card).includes('Release the marker panel'), `the card is titled with its merge's title: ${strings(card).join(' | ')}`);
  assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], "the card draws its merge's decision card");
  assert.deepEqual(nodesOf(card, 'image').map((node) => node.path), [CODEX.icon, '/shots/marker.png'], "the card draws its runtime's icon, then its merge's screenshot");
});

// Card #605: the Inbox reads the queue once for a review question, a deliver ask or a marker question. The expected lines,
// controls and commands are written by hand from the card's acceptance criteria and the approved plan's Behaviour section.
const MARKER_QUESTION = { question: 'Card 5 is marked show-me-first. Did you remove the marker?', header: 'Show me first', multiSelect: false,
  options: [{ label: 'I removed the marker' }, { label: 'Park the card' }] };
// The fixtures hold no saved queue folder to share; the Decisions tests declare their own.
const QUEUE_FOLDER = `${HOME}/fabraik-queue`;
const READING_LINE = 'Reading the decision card';
const SPINNER_ICON = 'mods/workspace-chrome/spinner.svg';
const deliverAsk = (n = 1, fields = {}) => waitingMenuItem(n, { version: DELIVER_VERSION, ...fields });
const markerAsk = (n = 1) => waitingMenuItem(n, { questions: [MARKER_QUESTION] });
const reviewMerge = (fields) => queueItem('merge', 5, { ...DELIVER_VERSION, title: 'Release the marker panel', decisionCard: 'Ship the marker panel.',
  visual: undefined, screenshots: ['/shots/z-after.png', '/shots/a-before.png'], ...fields });
const earlierMerge = () => reviewMerge({ title: 'The earlier read', decisionCard: 'The earlier card.', screenshots: ['/shots/earlier.png'] });
const blockedAgents = (count) => Array.from({ length: count }, (_, n) => herdrAgent(`t${n + 1}`, 'blocked', n + 1));
const namesOf = (host, ask) => itemButtons(cardOf(host.render(), ask.key), ask.key).map(controlName).sort();
const imagePaths = (card) => nodesOf(card, 'image').map((node) => node.path);
const arriveBatch = (host) => host.batch(ASKS_FOLDER, [`${ASKS_FOLDER}/t1`]);

// An inbox opened with no waiting ask, whose refreshes the test holds. `arrive` puts `asks` in the waiting menus and gives the
// ask folder's batch, which settles only once every refresh it started is ended.
async function heldInbox(cache = panelCache([])) {
  let items = [];
  /** @type {import('./herdr-queue-fixtures.mjs').PanelHost} */
  let host;
  const reads = heldReads((saved) => host.setCache(saved));
  const menus = menusPrint(() => ({ items, problems: [] }));
  host = await inboxScene({ agents: blockedAgents(3), cache,
    execResult: (program, args) => (args[1] === 'refresh' ? reads.exec(program, args) : menus(program, args)) });
  const arrive = (...asks) => {
    items = [...items, ...asks];
    return arriveBatch(host);
  };
  return { host, reads, arrive };
}

test('a review question arriving in the Inbox, or waiting as it opens, runs one refresh, and no other question runs any', async () => {
  for (const [name, ask] of [['deliver', deliverAsk()], ['marker', markerAsk()]]) {
    const host = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }) });
    assert.deepEqual(commandsRun(host), ['menus', 'refresh'], `a ${name} question waiting as the Inbox opens runs one refresh`);
  }

  const colour = waitingMenuItem(3, { card: '6', questions: [COLOUR_QUESTION] });
  let items = [colour];
  let failing = false;
  const menus = menusPrint(() => ({ items, problems: [] }));
  const host = await inboxScene({ agents: blockedAgents(3), execResult: (program, args) => (failing && args[1] === 'menus'
    ? { code: 1, stdout: '', stderr: 'menus unread\n' } : menus(program, args)) });
  assert.deepEqual(commandsRun(host), ['menus'], 'a colour question runs no refresh');
  items = [colour, deliverAsk(1), markerAsk(2)];
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'two review questions arriving together share one refresh');
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'a later batch of the same questions runs none');
  failing = true;
  await arriveBatch(host);
  failing = false;
  await arriveBatch(host);
  assert.equal(refreshesOf(host).length, 1, 'a failed menus read followed by a good one runs none');
  const reread = commandsRun(host).length;
  host.agentList = blockedAgents(4);
  await host.task(() => host.render());
  assert.deepEqual(commandsRun(host).slice(reread), ['menus'], 'a changed set of blocked sessions reads the menus and runs no refresh');

  const held = await heldInbox();
  const first = held.arrive(deliverAsk(1));
  await held.reads.reached(1);
  await held.arrive(markerAsk(2));
  await held.arrive(deliverAsk(3));
  assert.equal(refreshesOf(held.host).length, 1, 'no refresh begins beside the running one');
  held.reads.release(1, panelCache([]));
  await held.reads.reached(2);
  held.reads.release(2, panelCache([]));
  await first;
  assert.equal(refreshesOf(held.host).length, 2, 'two arriving while a refresh runs queue exactly one more');

  const others = [
    waitingMenuItem(1, { questions: [COLOUR_QUESTION] }),
    waitingMenuItem(2, PERMISSION),
    waitingMenuItem(3, { kind: 'plan', toolName: 'ExitPlanMode', questions: undefined, plan: 'Ship it.' }),
    waitingMenuItem(4, { role: 'coordinator', card: undefined }),
    deliverAsk(5, { delivery: 'sent' }),
  ];
  const quiet = await inboxScene({ agents: blockedAgents(5), printed: () => ({ items: others, problems: [] }) });
  assert.deepEqual(commandsRun(quiet), ['menus'], 'a colour question, a permission, a plan, a Coordinator question and a sent deliver ask run no refresh');
});

test("while a review question's refresh runs, the Inbox says it is reading and hides the earlier decision card and its approval", async () => {
  const colour = waitingMenuItem(2, { card: '6', questions: [COLOUR_QUESTION] });
  const cases = [
    { name: 'deliver', ask: deliverAsk(), controls: ['No, put aside'], after: ['No, put aside', sendName(5), 'Yes, deliver'] },
    { name: 'marker', ask: markerAsk(), controls: ['I removed the marker', 'Park the card', sendName(5)],
      after: ['I removed the marker', 'Park the card', sendName(5)] },
  ];
  for (const { name, ask, controls, after } of cases) {
    const { host, reads, arrive } = await heldInbox(panelCache([earlierMerge()]));
    const arrival = arrive(ask, colour);
    await reads.reached(1);
    const assertReading = (when) => {
      const card = cardOf(host.render(), ask.key);
      assert.ok(strings(card).includes(READING_LINE), `${name}, ${when}: the card says it is reading: ${strings(card).join(' | ')}`);
      const spinner = nodesOf(card, 'svg').filter((node) => node.path === SPINNER_ICON);
      assert.equal(spinner.length, 1, `${name}, ${when}: one spinner`);
      assert.deepEqual([called(spinner[0], 'size'), called(spinner[0], 'spin')], [[[13]], [[900]]], `${name}, ${when}: 13 wide, turning every 900 ms`);
      assert.ok(!strings(card).includes('The earlier read'), `${name}, ${when}: no earlier merge title`);
      assert.deepEqual(decisionCards(card), [], `${name}, ${when}: no earlier decision card`);
      assert.deepEqual(imagePaths(card), [], `${name}, ${when}: no earlier screenshot`);
      assert.deepEqual(namesOf(host, ask), controls, `${name}, ${when}: no approval, Retry or Read it in Decisions`);
      if (name === 'deliver') assert.deepEqual(nodesOf(card, 'input'), [], `${name}, ${when}: no chat box`);
    };
    assertReading('as the refresh begins');

    await host.click(buttonOf(host.render(), colour.key, 'Red'));
    assert.deepEqual(ran(host).filter(({ args }) => args[1] === 'answer-menu'), [queueCall('answer-menu', 't2', colour.askId, '--answer',
      JSON.stringify({ format: 1, askId: colour.askId, by: 'panel', answers: { [COLOUR_QUESTION.question]: { choices: ['Red'] } } }))],
    `${name}: the colour question beside it still sends`);

    host.setCache(panelCache([earlierMerge()]));
    await host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
    assertReading('after a write of the saved queue');

    let open;
    host.cacheGate = new Promise((resolve) => { open = resolve; });
    reads.release(1, panelCache([reviewMerge()]));
    await nextTurn();
    assertReading('while the refresh loads its result');
    // Each load waits on the gate set as it reads, so a write of the saved queue starts a later load held apart from it.
    let openLater;
    host.cacheGate = new Promise((resolve) => { openLater = resolve; });
    const written = host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
    await nextTurn();
    open();
    await nextTurn();
    assertReading('once a later load overtook the one the refresh began');
    host.cacheGate = null;
    openLater();
    await written;
    await arrival;
    const card = cardOf(host.render(), ask.key);
    assert.ok(!strings(card).includes(READING_LINE), `${name}: the reading line goes once the read is loaded`);
    assert.deepEqual(decisionCards(card), ['Ship the marker panel.'], `${name}: then the card read is drawn`);
    assert.deepEqual(namesOf(host, ask), after, `${name}: with its controls`);
  }
});

test("once a review question's refresh ends, the Inbox and Decisions draw the same decision card and ordered screenshots from the one saved queue", async () => {
  const ask = deliverAsk();
  const saved = panelCache([reviewMerge()]);
  const { host, reads, arrive } = await heldInbox();
  const arrival = arrive(ask);
  await reads.reached(1);
  reads.release(1, saved);
  await arrival;
  const inbox = cardOf(host.render(), ask.key);
  assert.ok(strings(inbox).includes('Release the marker panel'), `the Inbox card is titled with its merge's title: ${strings(inbox).join(' | ')}`);
  assert.deepEqual(decisionCards(inbox), ['Ship the marker panel.']);
  assert.deepEqual(imagePaths(inbox), ['/shots/z-after.png', '/shots/a-before.png'], 'the screenshots keep the saved order');

  const view = await decisionsScene(saved);
  await selectCard(view, saved.items[0].key);
  const decisions = cardOf(view.render(), saved.items[0].key);
  assert.deepEqual(decisionCards(decisions), ['Ship the marker panel.']);
  assert.deepEqual(imagePaths(decisions), ['/shots/z-after.png', '/shots/a-before.png']);
  assert.deepEqual(commandsRun(host), ['menus', 'menus', 'refresh'], 'the Inbox runs only menus and the one refresh');
});

test('a review question whose refresh fails or finds no card names the cause with Retry and Read it in Decisions, and other questions stay answerable', async () => {
  const ask = deliverAsk();
  const colour = waitingMenuItem(2, { card: '6', questions: [COLOUR_QUESTION] });
  const assertNotRead = (host, line, why) => {
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(line), `${why}: the card names the cause: ${strings(card).join(' | ')}`);
    assert.ok(!strings(card).includes('The earlier read'), `${why}: no earlier merge title`);
    assert.deepEqual(decisionCards(card), [], `${why}: no earlier decision card`);
    assert.deepEqual(imagePaths(card), [], `${why}: no earlier screenshot`);
    assert.deepEqual(nodesOf(card, 'input'), [], `${why}: no chat box`);
    assert.deepEqual(namesOf(host, ask), ['No, put aside', READ_IN_DECISIONS, 'Retry'], `${why}: no approval`);
  };
  const failedInbox = async () => {
    const scene = await heldInbox(panelCache([earlierMerge()]));
    const arrival = scene.arrive(ask, colour);
    await scene.reads.reached(1);
    scene.reads.fail(1, 'no network');
    await arrival;
    assertNotRead(scene.host, 'Decision card not read: no network', 'a failed refresh');
    return scene;
  };

  const { host, reads } = await failedInbox();
  await host.click(buttonOf(host.render(), colour.key, 'Red'));
  assert.equal(ran(host).filter(({ args }) => args[1] === 'answer-menu').length, 1, 'the colour question beside it still sends');
  const controls = itemButtons(cardOf(host.render(), ask.key), ask.key).map(controlName);
  assert.deepEqual(controls.filter((name) => name === 'Retry' || name === READ_IN_DECISIONS), ['Retry', READ_IN_DECISIONS], 'Retry comes first');
  await host.click(buttonOf(host.render(), ask.key, READ_IN_DECISIONS));
  assert.deepEqual(host.overlays, [viewSpec('decisions', undefined, { fresh: true })], 'Read it in Decisions opens Decisions over the window');
  const retry = buttonOf(host.render(), ask.key, 'Retry');
  assert.equal(retry.elementId, `fabraik-queue-retry-${ask.key}`);
  assert.equal(labelOf(retry), 'Retry for card 5');
  const retried = host.click(retry);
  await reads.reached(2);
  assert.ok(strings(cardOf(host.render(), ask.key)).includes(READING_LINE), 'Retry reads again');
  assert.deepEqual(namesOf(host, ask), ['No, put aside'], 'with no Retry while it reads');
  reads.release(2, panelCache([reviewMerge()]));
  await retried;
  assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], 'the retried read draws the card');
  assert.deepEqual(namesOf(host, ask), ['No, put aside', sendName(5), 'Yes, deliver']);

  const later = await failedInbox();
  const asked = Date.now();
  const writeSaved = async (startedAt) => {
    later.host.setCache({ ...panelCache([reviewMerge()]), readStartedAt: new Date(startedAt).toISOString() });
    await later.host.batch(QUEUE_FOLDER, [`${QUEUE_FOLDER}/queue.json`]);
  };
  await writeSaved(Date.now() - 60_000);
  assertNotRead(later.host, 'Decision card not read: no network', 'a saved read begun before the ask arrived');
  // The panel takes no start later than now, so the later read begins once the clock has passed the ask.
  while (Date.now() <= asked) await nextTurn();
  await writeSaved(Date.now());
  assert.deepEqual(decisionCards(cardOf(later.host.render(), ask.key)), ['Ship the marker panel.'], 'a saved read begun later elsewhere draws its card');

  const problem = (repository, text) => ({ category: 'problem', repository, problem: text });
  const none = 'No decision card is shown here for card 5';
  const cases = [
    { why: 'a read without the merge', cache: panelCache([]), line: `${none}: the saved queue holds none for it` },
    { why: "a read with its repository's problems", cache: panelCache([problem('/repos/a', 'corrupt record'), problem('/repos/b', 'other project'),
      problem('/repos/a', 'no board')]), line: `${none}: corrupt record; no board` },
    { why: 'no saved queue', cache: null, line: 'Decision card not read: no saved queue was found' },
    { why: 'an unreadable saved queue', cache: { format: 1 }, line: 'Decision card not read: it is not a format 2 queue cache' },
  ];
  for (const { why, cache, line } of cases) {
    const scene = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache });
    assertNotRead(scene, line, why);
  }

  const marker = markerAsk();
  const missing = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [marker], problems: [] }),
    cache: panelCache([reviewMerge({ missing: { fact: 'No screenshot', next: 'Add one.' } })]) });
  assert.ok(strings(cardOf(missing.render(), marker.key)).includes('Proof missing: No screenshot. Add one.'));
  assert.deepEqual(namesOf(missing, marker), ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)],
    'a card with proof missing keeps its choices and offers Retry and Read it in Decisions');
});

// The boards and problem lines are written as queue.mjs saves them: a project's own lines unprefixed in its board entry and
// under its folder's name in `problems`, a project with no queue reader having no board entry.
test("a review question whose project could not be read names that project's own cause where its card would stand", async () => {
  const none = 'No decision card is shown here for card 5';
  const failure = 'the queue reader failed: owner-queue: the board did not answer';
  const failureLines = [failure, 'queue reader raw failure: Command failed: node scripts/owner-queue.mjs owner-queue: the board did not answer'];
  const sourceLines = ['pull requests could not be read: no network', 'pull requests raw failure: gh exited 1'];
  const noReader = 'no queue reader: the Herdr add-on is off there or its release predates the panel';
  const prefixed = (folder, lines) => lines.map((text) => `${folder}: ${text}`);
  const readableBoard = (problems) => ({ repository: '/repos/a', folder: '/repos/a', merged: [], problems, cards: [] });
  const unreadBoard = (folder, unreadable, problems) => ({ repository: `/repos/${folder}`, folder: `/repos/${folder}`, merged: null, problems, unreadable });
  const saved = (boards, problems, items = []) => ({ ...panelCache(items), boards, problems });
  const cases = [
    { why: 'its reader failed', cache: saved([unreadBoard('a', failure, failureLines)], prefixed('a', failureLines)),
      line: `${none}: ${failure}` },
    { why: 'one source failed on a readable board', cache: saved([readableBoard(sourceLines)], prefixed('a', sourceLines)),
      line: `${none}: pull requests could not be read: no network` },
    { why: 'its project has no queue reader', cache: saved([], [`a: ${noReader}`, 'b: other project']),
      line: `${none}: ${noReader}` },
    { why: 'its board is unreadable with no problem line', cache: saved([unreadBoard('a', 'too large to show', [])], []),
      line: `${none}: too large to show` },
    { why: 'only another project failed', cache: saved([readableBoard([]), unreadBoard('b', failure, failureLines)], prefixed('b', failureLines)),
      line: `${none}: the saved queue holds none for it` },
    { why: 'both a board problem and a problem item', cache: saved([readableBoard(sourceLines)], prefixed('a', sourceLines),
      [{ category: 'problem', repository: '/repos/a', problem: 'corrupt record' }]),
    line: `${none}: pull requests could not be read: no network; corrupt record` },
  ];
  const deliver = { ask: deliverAsk(), controls: ['No, put aside', READ_IN_DECISIONS, 'Retry'] };
  const marker = { ask: markerAsk(), controls: ['I removed the marker', 'Park the card', READ_IN_DECISIONS, 'Retry', sendName(5)] };
  for (const { why, cache, line, ask, controls } of [{ ...cases[0], ...marker }, ...cases.map((entry) => ({ ...entry, ...deliver }))]) {
    const host = await inboxScene({ agents: blockedAgents(1), printed: () => ({ items: [ask], problems: [] }), cache });
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(line), `${why}: the card names the cause: ${strings(card).join(' | ')}`);
    assert.deepEqual(decisionCards(card), [], `${why}: no decision card`);
    assert.deepEqual(namesOf(host, ask), controls, `${why}: Retry and Read it in Decisions`);
  }
});

test('Retry on a review question whose read found no card says it is reading and hides what the last read gave until the new read ends', async () => {
  const cases = [
    { name: 'deliver', ask: deliverAsk(), first: panelCache([]), gave: 'No decision card is shown here for card 5: the saved queue holds none for it' },
    { name: 'marker', ask: markerAsk(), first: panelCache([reviewMerge({ missing: { fact: 'No screenshot', next: 'Add one.' } })]),
      gave: 'Proof missing: No screenshot. Add one.' },
  ];
  for (const { name, ask, first, gave } of cases) {
    const { host, reads, arrive } = await heldInbox();
    const arrival = arrive(ask);
    await reads.reached(1);
    reads.release(1, first);
    await arrival;
    const before = cardOf(host.render(), ask.key);
    assert.ok(strings(before).includes(gave), `${name}: the first read's line is drawn: ${strings(before).join(' | ')}`);
    const retried = host.click(buttonOf(host.render(), ask.key, 'Retry'));
    await reads.reached(2);
    const card = cardOf(host.render(), ask.key);
    assert.ok(strings(card).includes(READING_LINE), `${name}: the card says it is reading: ${strings(card).join(' | ')}`);
    assert.ok(!strings(card).includes(gave), `${name}: what the last read gave is hidden`);
    assert.ok(!namesOf(host, ask).includes('Retry'), `${name}: no Retry while it reads`);
    reads.release(2, panelCache([reviewMerge()]));
    await retried;
    assert.deepEqual(decisionCards(cardOf(host.render(), ask.key)), ['Ship the marker panel.'], `${name}: the new read's card is drawn`);
  }
});
