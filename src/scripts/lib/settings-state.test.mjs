// settings-state.test.mjs — the settings schema and the project snapshot read from fetched main.
// Seat texts, hashes and refusal messages are written out by hand from the card and the plan, never taken from the module.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as checkAgents from './check-agents.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { settingsChangeTiers } from './runtimes.mjs';
import { SETTING_NAMES } from './seat-settings.mjs';
import { readLead, readSettingsState, SETTINGS_SCHEMA } from './settings-state.mjs';

const OID = '0123456789abcdef0123456789abcdef01234567';
const SETTINGS = '.agents/factory-settings.json';
const MANIFEST = '.agents/factory-manifest.json';
const RECOVERY = 'if a newer copy of the shared workflow admits this, undo the edit, apply the release update that installs that copy, then make the edit again';
const CLAUDE_BUILDER = '.claude/agents/builder.md';
const CLAUDE_ORACLE = '.claude/agents/oracle.md';
const CLAUDE_SECURITY = '.claude/agents/security-reviewer.md';
const CODEX_BUILDER = '.codex/agents/builder.toml';

const sandbox = mkdtempSync(join(tmpdir(), 'settings-state-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));
const folder = () => mkdtempSync(join(sandbox, 'dir-'));

// Whether this machine lets an unprivileged process create a file symlink. Only Windows without Developer Mode or
// administrator rights refuses, with EPERM; any other failure, and any failure elsewhere, is thrown.
// A second copy of the probe in scripts/lib/factory-sync.test.mjs, which exports none.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(sandbox, 'probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  }
}

const NEEDS_FILE_SYMLINK = { skip: !fileSymlinksAvailable() && 'creating a file symlink on Windows needs Developer Mode or administrator rights' };

// Whether this machine's Git can disable lazy fetching. `--no-lazy-fetch` arrived in Git 2.45; an older Git refuses it with
// a non-zero exit. A Git that does not start at all is thrown, as the other probes do.
function lazyFetchDisableable() {
  try {
    execFileSync('git', ['--no-lazy-fetch', 'version'], { env: gitEnvironment(), stdio: 'ignore' });
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException & { status?: number }} */ (error).status !== undefined) return false;
    throw error;
  }
}

const NEEDS_LAZY_FETCH_OFF = { skip: !lazyFetchDisableable() && 'this Git cannot disable lazy fetching (needs Git 2.45 or later)' };

const sha = (text) => createHash('sha256').update(text).digest('hex');

const claudeSeat = (name, model, effort, maxTurns) => `---
name: ${name}
description: A seat.
model: ${model}
effort: ${effort}
maxTurns: ${maxTurns}
---
The charter body.
`;

const codexSeat = (name, model, effort) => `name = "${name}"
description = "A seat."
model = "${model}"
model_reasoning_effort = "${effort}"
sandbox_mode = "workspace-write"
developer_instructions = """
The charter body.
"""
`;

// What a settings file with none of the optional keys means.
const DEFAULT_SETTINGS = {
  waitForOwner: 'always',
  planApproval: false,
  claudeReviewFallback: null,
  autoReviewFallback: false,
  supplementalReviewer: null,
  greptile: false,
  herdr: false,
  deliveryLane: true,
  docsSite: 'off',
  crossFamilyReview: false,
  coordinator: { runtime: 'claude', model: 'opus', effort: 'medium' },
  defaultJobRuntime: null,
  externalReviewUnavailable: null,
  jobHistory: false,
  securityProfile: 'customer-product',
  securityProfiles: {},
};

// Fetched main as a map from path to { mode, text }. Each seat is { path, canonical, rendered }: the manifest records
// the hash of `canonical`, and the file at main holds `rendered`, which differs only where a seat has an override.
/** @param {{ settings: object, seats: { path: string, canonical: string, rendered?: string }[], seatDefaults?: object }} spec */
function tree({ settings, seats, seatDefaults }) {
  const entries = [...seats.map(({ path, canonical }) => ({ path, sha256: sha(canonical) })), { path: 'fixture-notes.md', sha256: sha('A readme.\n') }];
  return new Map([
    [MANIFEST, { mode: '100644', text: JSON.stringify({ canonical: 'example/workflow', ...(seatDefaults ? { seatDefaults } : {}), entries }) }],
    [SETTINGS, { mode: '100644', text: JSON.stringify(settings) }],
    ...seats.map(({ path, canonical, rendered = canonical }) => /** @type {[string, { mode: string, text: string }]} */ ([path, { mode: '100644', text: rendered }])),
  ]);
}

// A git that answers the three calls the snapshot makes and records each argv. `unreadable` paths fail their `show`.
function fakeGit(files, unreadable = []) {
  const calls = [];
  const git = (args, captureBytes) => {
    calls.push(args);
    const [command] = args;
    if (command === 'rev-parse') return `${OID}\n`;
    const last = args[args.length - 1];
    if (command === 'ls-tree') return files.has(last) ? `${files.get(last).mode}\n` : '';
    if (command === 'show') {
      const path = last.slice(`${OID}:`.length);
      if (unreadable.includes(path)) throw new Error('fatal: could not read https://user:secret-token@example.com');
      const { text } = files.get(path);
      captureBytes?.(Buffer.from(text));
      return text;
    }
    throw new Error(`unexpected git call ${command}`);
  };
  return { git, calls };
}

const snapshotOf = (git, configHome = folder()) => readSettingsState({ root: folder(), git, configHome, now: () => 0 });

const claudeEntry = (seat, shipped, override, changed, turnCap) =>
  ({ runtime: 'claude', seat, path: `.claude/agents/${seat}.md`, shipped, override, changed, turnCap });

test('settings state: the schema names each runtime\'s models, efforts and settings, the Claude fallback models and the turn caps', () => {
  assert.ok(Object.isFrozen(SETTINGS_SCHEMA));
  assert.deepEqual(SETTINGS_SCHEMA, {
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    waitLevels: ['always', 'on-screen', 'when-needed'],
    claudeFallbackModels: [
      'claude-opus-5-5-low', 'claude-opus-5-5-medium', 'claude-opus-5-5-high',
      'claude-sonnet-5-5-low', 'claude-sonnet-5-5-medium', 'claude-sonnet-5-5-high',
    ],
    seats: {
      claude: {
        models: ['opus', 'sonnet', 'haiku', 'fable'],
        settings: ['model', 'effort', 'maxTurns'],
        turnCaps: { oracle: 90, 'security-reviewer': 150 },
      },
      codex: {
        models: ['gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'],
        settings: ['model', 'model_reasoning_effort'],
      },
    },
  });
});

test('settings state: the shared setting names, the schema arrays and the turn caps cannot be changed by a caller', () => {
  assert.ok(Object.isFrozen(SETTING_NAMES), 'SETTING_NAMES');
  assert.ok(Object.isFrozen(SETTING_NAMES.claude), 'SETTING_NAMES.claude');
  assert.ok(Object.isFrozen(SETTING_NAMES.codex), 'SETTING_NAMES.codex');
  const { seats } = SETTINGS_SCHEMA;
  const arrays = {
    efforts: SETTINGS_SCHEMA.efforts,
    waitLevels: SETTINGS_SCHEMA.waitLevels,
    claudeFallbackModels: SETTINGS_SCHEMA.claudeFallbackModels,
    'claude.models': seats.claude.models,
    'claude.settings': seats.claude.settings,
    'codex.models': seats.codex.models,
    'codex.settings': seats.codex.settings,
  };
  for (const [name, array] of Object.entries(arrays)) assert.ok(Object.isFrozen(array), `schema ${name}`);
  assert.ok(Object.isFrozen(seats.claude.turnCaps), 'schema claude.turnCaps');
  // The turn caps are exported as a frozen plain object, or not exported (a lookup is exported instead); never a mutable Map.
  const { TURN_LIMITS } = /** @type {Record<string, unknown>} */ (checkAgents);
  assert.ok(TURN_LIMITS === undefined || (!(TURN_LIMITS instanceof Map) && Object.isFrozen(TURN_LIMITS)), 'the exported turn caps are mutable');
});

test('settings state: the project snapshot reads fetched main\'s shipped seat values, saved overrides, changed settings, turn caps, runtimes, settings and read time', async () => {
  const seats = [
    { path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150), rendered: claudeSeat('builder', 'opus', 'high', 150) },
    { path: CLAUDE_ORACLE, canonical: claudeSeat('oracle', 'opus', 'high', 90) },
    { path: CLAUDE_SECURITY, canonical: claudeSeat('security-reviewer', 'opus', 'high', 120) },
    { path: CODEX_BUILDER, canonical: codexSeat('builder', 'gpt-6.1-sol', 'medium'), rendered: codexSeat('builder', 'gpt-6.1-sol', 'high') },
  ];
  const seatDefaults = { claude: { builder: { model: 'sonnet' } }, codex: { builder: { model_reasoning_effort: 'medium' } } };
  const settings = { version: 1, planApproval: true, seats: { claude: { builder: { model: 'opus' } }, codex: { builder: { model_reasoning_effort: 'high' } } } };
  const configHome = folder();
  const fake = fakeGit(tree({ settings, seats, seatDefaults }));

  const { snapshot } = await snapshotOf(fake.git, configHome);

  assert.deepEqual({ readAt: snapshot.readAt, project: snapshot.project }, {
    readAt: '1970-01-01T00:00:00.000Z',
    project: {
      oid: OID,
      runtimes: ['claude', 'codex'],
      settings: { ...DEFAULT_SETTINGS, planApproval: true },
      seats: [
        claudeEntry('builder', { model: 'sonnet', effort: 'high', maxTurns: 150 }, { model: 'opus' }, ['model'], null),
        claudeEntry('oracle', { model: 'opus', effort: 'high', maxTurns: 90 }, {}, [], 90),
        claudeEntry('security-reviewer', { model: 'opus', effort: 'high', maxTurns: 120 }, {}, [], 120),
        {
          runtime: 'codex', seat: 'builder', path: CODEX_BUILDER,
          shipped: { model: 'gpt-6.1-sol', model_reasoning_effort: 'medium' },
          override: { model_reasoning_effort: 'high' },
          changed: ['model_reasoning_effort'],
        },
      ],
    },
  });
  assert.deepEqual([...new Set(fake.calls.map((args) => args[0]))].sort(), ['ls-tree', 'rev-parse', 'show']);
  assert.deepEqual(readdirSync(configHome), [], 'taking the snapshot wrote into the config home');

  const unset = await snapshotOf(fakeGit(tree({ settings: { version: 1, seats: {} }, seats: [], seatDefaults: undefined })).git);
  assert.equal(unset.snapshot.project.settings.planApproval, false);
});

test('settings state: the snapshot reports jobHistory at its effective value', async () => {
  const fake = fakeGit(tree({ settings: { version: 1, seats: {}, jobHistory: true }, seats: [] }));

  const { snapshot } = await snapshotOf(fake.git);

  assert.equal(snapshot.project.settings.jobHistory, true);
});

test('settings state: a seat the manifest records defaults for reports those defaults as shipped', async () => {
  const seats = [
    { path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150), rendered: claudeSeat('builder', 'opus', 'high', 150) },
    { path: CLAUDE_ORACLE, canonical: claudeSeat('oracle', 'opus', 'high', 90), rendered: claudeSeat('oracle', 'opus', 'high', 80) },
    { path: CLAUDE_SECURITY, canonical: claudeSeat('security-reviewer', 'opus', 'high', 120), rendered: claudeSeat('security-reviewer', 'opus', 'high', 100) },
  ];
  const seatDefaults = {
    claude: { builder: { model: 'sonnet', effort: 'high' }, oracle: { maxTurns: 90 }, 'security-reviewer': { maxTurns: 120 } },
  };
  const settings = {
    version: 1,
    runtimes: ['claude'],
    seats: { claude: { builder: { model: 'opus', effort: 'high' }, oracle: { maxTurns: 80 }, 'security-reviewer': { maxTurns: 100 } } },
  };

  const { snapshot } = await snapshotOf(fakeGit(tree({ settings, seats, seatDefaults })).git);

  assert.deepEqual(snapshot.project.seats, [
    claudeEntry('builder', { model: 'sonnet', effort: 'high', maxTurns: 150 }, { model: 'opus', effort: 'high' }, ['model'], null),
    claudeEntry('oracle', { model: 'opus', effort: 'high', maxTurns: 90 }, { maxTurns: 80 }, ['maxTurns'], 90),
    claudeEntry('security-reviewer', { model: 'opus', effort: 'high', maxTurns: 120 }, { maxTurns: 100 }, ['maxTurns'], 120),
  ]);
});

test('settings state: a capped seat whose shipped charter has no maxTurns line fails the snapshot with its cause', async () => {
  const noTurns = `---
name: oracle
description: A seat.
model: opus
effort: high
---
The charter body.
`;
  // The manifest fingerprints these very bytes, so only the missing turn limit can refuse them.
  const files = tree({ settings: { version: 1, runtimes: ['claude'], seats: {} }, seats: [{ path: CLAUDE_ORACLE, canonical: noTurns }] });
  await assert.rejects(
    snapshotOf(fakeGit(files).git),
    { message: `${CLAUDE_ORACLE} at fetched main ${OID}: maxTurns is missing, so its turn cap cannot be read` },
  );
});

test('settings state: a single-runtime repository\'s snapshot holds only that runtime\'s seats', async () => {
  // The manifest lists both runtimes' seats, as the shared one does; a runtime the settings leave out has no files.
  const seats = [
    { path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150) },
    { path: CODEX_BUILDER, canonical: codexSeat('builder', 'gpt-6.1-sol', 'medium') },
  ];
  const claudeOnly = tree({ settings: { version: 1, runtimes: ['claude'], seats: {} }, seats });
  claudeOnly.delete(CODEX_BUILDER);
  const codexOnly = tree({ settings: { version: 1, runtimes: ['codex'], seats: {} }, seats });
  codexOnly.delete(CLAUDE_BUILDER);

  const claude = (await snapshotOf(fakeGit(claudeOnly).git)).snapshot.project;
  assert.deepEqual(claude.runtimes, ['claude']);
  assert.deepEqual(claude.seats, [claudeEntry('builder', { model: 'sonnet', effort: 'high', maxTurns: 150 }, {}, [], null)]);

  const codex = (await snapshotOf(fakeGit(codexOnly).git)).snapshot.project;
  assert.deepEqual(codex.runtimes, ['codex']);
  assert.deepEqual(codex.seats, [{
    runtime: 'codex', seat: 'builder', path: CODEX_BUILDER,
    shipped: { model: 'gpt-6.1-sol', model_reasoning_effort: 'medium' }, override: {}, changed: [],
  }]);
});

test('settings state: a corrupt or unreadable fetched-main file fails the snapshot with its cause', async () => {
  const seats = [
    { path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150) },
    { path: CODEX_BUILDER, canonical: codexSeat('builder', 'gpt-6.1-sol', 'medium') },
  ];
  const base = () => tree({ settings: { version: 1, seats: {} }, seats });
  const refused = async (files, message, unreadable) => {
    await assert.rejects(snapshotOf(fakeGit(files, unreadable).git), { message });
  };

  const notJson = base();
  notJson.set(SETTINGS, { mode: '100644', text: '{"version": 1,' });
  await refused(notJson, `${SETTINGS}: is not valid JSON`);

  const symlinked = base();
  symlinked.set(SETTINGS, { mode: '120000', text: 'elsewhere.json' });
  await refused(symlinked, `${SETTINGS} at fetched main ${OID} is not a regular file (mode 120000)`);

  const noManifest = base();
  noManifest.delete(MANIFEST);
  await refused(noManifest, `${MANIFEST} is missing at fetched main ${OID}`);

  const noSeat = base();
  noSeat.delete(CLAUDE_BUILDER);
  await refused(noSeat, `${CLAUDE_BUILDER} is listed by the manifest but missing at fetched main ${OID}`);

  const noBlock = tree({ settings: { version: 1, runtimes: ['claude'], seats: {} }, seats: [{ path: CLAUDE_BUILDER, canonical: 'The charter body.\n' }] });
  await refused(noBlock, `${CLAUDE_BUILDER}: no settings block found`);

  const codexTurns = tree({ settings: { version: 1, seats: { codex: { builder: { maxTurns: 60 } } } }, seats });
  await refused(
    codexTurns,
    `${SETTINGS}: seats.codex.builder: is not a setting of the codex runtime (known: model, model_reasoning_effort); found "maxTurns"; ${RECOVERY}`,
  );

  // The cause names the file and the commit, never git's own output, which can hold a credential.
  await refused(base(), `settings state unavailable: ${MANIFEST} cannot be read at fetched main ${OID}`, [MANIFEST]);
});

test('settings state: saved seat settings that are unrendered, over the cap or off their fingerprint fail the snapshot with their cause', async () => {
  const claudeOnly = { version: 1, runtimes: ['claude'] };
  const refused = async (files, message) => {
    await assert.rejects(snapshotOf(fakeGit(files).git), { message });
  };
  const notRendered = `${CLAUDE_BUILDER} at fetched main ${OID}: seat settings not rendered`;
  const builder = [{ path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150) }];

  // The override says opus, the manifest records sonnet, and the file still says sonnet.
  await refused(
    tree({ settings: { ...claudeOnly, seats: { claude: { builder: { model: 'opus' } } } }, seats: builder, seatDefaults: { claude: { builder: { model: 'sonnet' } } } }),
    notRendered,
  );
  // The override has no recorded default, though the file carries it.
  await refused(
    tree({
      settings: { ...claudeOnly, seats: { claude: { builder: { model: 'opus' } } } },
      seats: [{ path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150), rendered: claudeSeat('builder', 'opus', 'high', 150) }],
    }),
    notRendered,
  );

  // Saved and rendered, but above the oracle's cap of 90.
  await refused(
    tree({
      settings: { ...claudeOnly, seats: { claude: { oracle: { maxTurns: 91 } } } },
      seats: [{ path: CLAUDE_ORACLE, canonical: claudeSeat('oracle', 'opus', 'high', 90), rendered: claudeSeat('oracle', 'opus', 'high', 91) }],
      seatDefaults: { claude: { oracle: { maxTurns: 90 } } },
    }),
    `${CLAUDE_ORACLE} at fetched main ${OID}: oracle.md: the turn limit of this seat must be one line maxTurns: N with N a whole number from 1 to 90; found ["maxTurns: 91"]`,
  );

  // No override, and the bytes are not the bytes the manifest fingerprints.
  const drifted = tree({ settings: { ...claudeOnly, seats: {} }, seats: builder });
  drifted.set(CLAUDE_BUILDER, { mode: '100644', text: claudeSeat('builder', 'sonnet', 'high', 149) });
  await refused(drifted, `${CLAUDE_BUILDER} at fetched main ${OID} does not match its manifest fingerprint`);
});

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8' });

function repositoryWithMain(waitForOwner) {
  const root = folder();
  git(root, 'init', '-q');
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, SETTINGS), JSON.stringify({ version: 1, seats: {}, waitForOwner }));
  writeFileSync(join(root, MANIFEST), JSON.stringify({ canonical: 'example/workflow', entries: [] }));
  git(root, 'add', '.');
  git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'main');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

test('settings state: the default git reader takes the snapshot from the requested repository\'s fetched main', async (t) => {
  const requested = repositoryWithMain('when-needed');
  const other = repositoryWithMain('on-screen');
  // HEAD and the working tree both move on past fetched main; the snapshot must still read fetched main.
  writeFileSync(join(requested, SETTINGS), JSON.stringify({ version: 1, seats: {}, waitForOwner: 'always' }));
  git(requested, 'add', SETTINGS);
  git(requested, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'owner change');
  writeFileSync(join(requested, SETTINGS), JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen' }));
  const observe = () => [git(requested, 'status', '--porcelain'), git(requested, 'for-each-ref')];
  const before = observe();

  const previous = process.env.GIT_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previous;
  });
  process.env.GIT_DIR = join(other, '.git');

  const { snapshot } = await readSettingsState({ root: requested, configHome: folder(), now: () => 0 });

  assert.equal(snapshot.project.settings.waitForOwner, 'when-needed');
  assert.equal(snapshot.project.oid, git(requested, 'rev-parse', 'refs/remotes/origin/main').trim());
  assert.deepEqual(observe(), before, 'taking the snapshot changed the repository');
});

test('settings state: a repository with no fetched main fails the snapshot with its cause', async () => {
  const root = folder();
  git(root, 'init', '-q');
  const configHome = folder();

  await assert.rejects(
    readSettingsState({ root, configHome, now: () => 0 }),
    { message: 'settings state unavailable: no fetched main (refs/remotes/origin/main); fetch origin and retry' },
  );
  await assert.rejects(
    readSettingsState({ root, configHome, now: () => 0, git: () => { throw Object.assign(new Error('fatal: not a git repository'), { status: 128 }); } }),
    { message: `settings state unavailable: git could not read the repository at ${root} (exit status 128)` },
  );
  await assert.rejects(
    readSettingsState({ root, configHome, now: () => 0, git: () => { throw new Error('spawn git ENOENT'); } }),
    { message: `settings state unavailable: git could not read the repository at ${root} (git did not start)` },
  );
});

// A snapshot whose fetched main holds the given settings and no seats, over the given config home and home.
/** @param {string} configHome @param {{ home?: string, settings?: object }} [options] */
function machineOf(configHome, { home, settings = { version: 1, seats: {} } } = {}) {
  const options = { root: folder(), git: fakeGit(tree({ settings, seats: [] })).git, configHome, home, now: () => 0 };
  return readSettingsState(options);
}

// A config home whose lead file holds `text`, and that file's path.
function leadFile(text) {
  const configHome = folder();
  const path = join(configHome, 'fabraik', 'lead.json');
  mkdirSync(join(configHome, 'fabraik'));
  if (text !== undefined) writeFileSync(path, text);
  return { configHome, path };
}

test('settings state: the machine snapshot reads the lead file\'s cap whatever the project\'s Herdr setting', async () => {
  const settings = { version: 1, seats: {}, herdr: false };
  const set = leadFile('{ "cap": 6 }');
  assert.deepEqual((await machineOf(set.configHome, { settings })).snapshot.machine.cap, { value: 6, path: set.path });

  const absent = leadFile();
  assert.deepEqual((await machineOf(absent.configHome, { settings })).snapshot.machine.cap, { value: 5, path: absent.path });

  const off = leadFile('{ "cap": "off" }');
  assert.deepEqual((await machineOf(off.configHome, { settings })).snapshot.machine.cap, { value: 'off', path: off.path });
});

test('settings state: a corrupt lead file fails the snapshot with its cause', async () => {
  const notJson = leadFile('{ "cap": ');
  await assert.rejects(machineOf(notJson.configHome), (error) => {
    assert.equal(/** @type {Error} */ (error).message, `${notJson.path} is not JSON`);
    return true;
  });

  const zero = leadFile('{ "cap": 0 }');
  await assert.rejects(machineOf(zero.configHome), { message: `${zero.path} must set cap to a whole number from 1, or "off", not 0` });
});

test('settings state: a lead file that is a directory fails the snapshot with its cause', async () => {
  const directory = leadFile();
  mkdirSync(directory.path);
  await assert.rejects(machineOf(directory.configHome), { message: `${directory.path} is not a regular file (a directory)` });
});

test('settings state: a dangling or looping symlink as the lead file fails the snapshot with its cause', NEEDS_FILE_SYMLINK, async () => {
  const dangling = leadFile();
  symlinkSync('no-such-file.json', dangling.path);
  await assert.rejects(machineOf(dangling.configHome), { message: `${dangling.path} is not a regular file (a symlink)` });

  const looping = leadFile();
  symlinkSync('lead.json', looping.path);
  await assert.rejects(machineOf(looping.configHome), { message: `${looping.path} cannot be read: ELOOP` });
});

test('settings state: a symlink to a valid lead file reads its cap', NEEDS_FILE_SYMLINK, async () => {
  const linked = leadFile();
  writeFileSync(join(linked.configHome, 'fabraik', 'real.json'), '{ "cap": 7 }');
  symlinkSync('real.json', linked.path);
  assert.deepEqual((await machineOf(linked.configHome)).snapshot.machine.cap, { value: 7, path: linked.path });
});

// A home whose list holds `text`, and that list's path.
function homeWithList(text) {
  const home = folder();
  mkdirSync(join(home, '.agents'));
  const listPath = join(home, '.agents', 'home-projects.json');
  writeFileSync(listPath, text);
  return { home, listPath };
}

const listed = (name, coordinated) => ({
  name, path: join(sandbox, 'clones', name), repository: `example/${name}`, board: { tracker: 'github', owner: 'example', project: 1 }, coordinated,
});

test('settings state: the machine snapshot lists a home\'s enrolled projects and reports them not applicable without a home', async () => {
  const { home } = homeWithList(JSON.stringify({ projects: [listed('alpha', true), listed('beta', false), listed('gamma', true)] }));
  const configHome = folder();

  const withHome = await machineOf(configHome, { home });
  assert.deepEqual(withHome.snapshot.machine.enrolledProjects, { state: 'read', names: ['alpha', 'gamma'] });

  const withoutHome = await machineOf(configHome);
  assert.deepEqual(withoutHome.snapshot.machine.enrolledProjects, { state: 'not-applicable', cause: 'no home given' });
});

test('settings state: a corrupt home project list fails the snapshot with its cause', async () => {
  const { home, listPath } = homeWithList('{"projects": [');
  await assert.rejects(machineOf(folder(), { home }), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.startsWith(`${listPath}: the list is not JSON`), message);
    return true;
  });
});

// Fetched main with the four shipped seats (oracle at its cap of 90, security-reviewer at its cap of 150) and the given
// settings, read into a state whose `classify` judges a proposed change against them.
const shippedSeats = (security = 150) => [
  { path: CLAUDE_BUILDER, canonical: claudeSeat('builder', 'sonnet', 'high', 150) },
  { path: CLAUDE_ORACLE, canonical: claudeSeat('oracle', 'opus', 'high', 90) },
  { path: CLAUDE_SECURITY, canonical: claudeSeat('security-reviewer', 'opus', 'high', security) },
  { path: CODEX_BUILDER, canonical: codexSeat('builder', 'gpt-6.1-sol', 'medium') },
];

/** @param {{ runtimes?: string[] }} settings @param {{ seats?: ReturnType<typeof shippedSeats>, home?: string }} [options] */
function stateOf(settings, { seats = shippedSeats(), home } = {}) {
  const files = tree({ settings: { version: 1, seats: {}, ...settings }, seats });
  if (Array.isArray(settings.runtimes) && !settings.runtimes.includes('codex')) files.delete(CODEX_BUILDER);
  return readSettingsState({ root: folder(), git: fakeGit(files).git, configHome: folder(), home, now: () => 0 });
}

// The result of classifying `proposed` against `settings` at fetched main. A refusal may be thrown or rejected.
const classified = async (settings, proposed, options) => (await stateOf(settings, options)).classify(proposed);
const refusedChange = (settings, proposed, message, options) =>
  assert.rejects(async () => classified(settings, proposed, options), { message });

const projectChange = (key, value) => ({ scope: 'project', key, value });
const seatChange = (runtime, seat, setting, value) => ({ scope: 'project', key: 'seats', runtime, seat, setting, value });
/** @param {number} tier @param {string | null} [direction] */
const changed = (tier, direction = null) => ({ outcome: 'change', tier, direction });

test('settings state: a machine setting change is tier 1', async () => {
  const { home } = homeWithList(JSON.stringify({ projects: [listed('alpha', true), listed('beta', true), listed('gamma', true)] }));
  assert.deepEqual(await classified({}, { scope: 'machine', key: 'cap', value: 6 }), changed(1));
  assert.deepEqual(await classified({}, { scope: 'machine', key: 'cap', value: 17 }), changed(1));
  assert.deepEqual(await classified({}, { scope: 'machine', key: 'cap', value: 9007199254740991 }), changed(1));
  assert.deepEqual(await classified({}, { scope: 'machine', key: 'cap', value: 'off' }), changed(1));
  assert.deepEqual(await classified({}, { scope: 'machine', key: 'enrolledProjects', value: ['alpha', 'beta'] }, { home }), changed(1));

  await refusedChange({}, { scope: 'machine', key: 'cap', value: 0 }, 'cap must be a whole number from 1, or "off", not 0');
  await refusedChange({}, { scope: 'machine', key: 'cap', value: 2.5 }, 'cap must be a whole number from 1, or "off", not 2.5');
  await refusedChange({}, { scope: 'machine', key: 'cap', value: 'OFF' }, 'cap must be a whole number from 1, or "off", not "OFF"');
  await refusedChange({}, { scope: 'machine', key: 'cap', value: 9007199254740992 }, 'cap is too large to store exactly; the largest is 9007199254740991');
  await refusedChange({}, { scope: 'machine', key: 'enrolledProjects', value: ['alpha', 'alpha'] }, 'enrolledProjects must be a list of distinct project names');
});

test('settings state: an unknown machine setting is refused whatever its value', async () => {
  await refusedChange({}, { scope: 'machine', key: 'notifications', value: ['alpha'] }, 'unknown machine setting "notifications"');
  await refusedChange({}, { scope: 'machine', key: 'notifications', value: true }, 'unknown machine setting "notifications"');
});

test('settings state: seat overrides and the supplemental reviewer are tier 2', async () => {
  assert.deepEqual(await classified({}, seatChange('claude', 'builder', 'model', 'opus')), changed(2));
  assert.deepEqual(await classified({}, seatChange('codex', 'builder', 'model_reasoning_effort', 'high')), changed(2));
  assert.deepEqual(await classified({}, projectChange('supplementalReviewer', { runtime: 'antigravity', model: 'model-a' })), changed(2));
  // Replacing or removing a supplemental reviewer is the same tier.
  const set = { supplementalReviewer: { runtime: 'antigravity', model: 'model-a' } };
  assert.deepEqual(await classified(set, projectChange('supplementalReviewer', { runtime: 'antigravity', model: 'model-b' })), changed(2));
  assert.deepEqual(await classified(set, projectChange('supplementalReviewer', undefined)), changed(2));
});

// new behaviour
test('settings state: defaultJobRuntime is tier 2 whether it is set, changed or cleared', async () => {
  const text = (defaultJobRuntime) => JSON.stringify({ version: 1, defaultJobRuntime });
  for (const [from, to] of [[undefined, 'claude'], [undefined, 'codex'], ['claude', 'codex'], ['codex', 'claude'], ['claude', undefined], ['codex', undefined]]) {
    const label = `${from} to ${to}`;
    assert.deepEqual(await classified({ defaultJobRuntime: from }, projectChange('defaultJobRuntime', to)), changed(2), label);
    assert.deepEqual(settingsChangeTiers(text(from), text(to)), [{ key: 'defaultJobRuntime', tier: 2, direction: null }], label);
  }
  for (const same of ['claude', 'codex', undefined]) {
    assert.deepEqual(await classified({ defaultJobRuntime: same }, projectChange('defaultJobRuntime', same)), { outcome: 'unchanged' }, `${same} kept`);
  }
});

test('settings state: tightening waitForOwner, planApproval or claudeReviewFallback is tier 2 and loosening is tier 3', async () => {
  const waits = [
    ['when-needed', 'on-screen', changed(2, 'tighten')],
    ['on-screen', 'always', changed(2, 'tighten')],
    ['when-needed', 'always', changed(2, 'tighten')],
    ['always', 'on-screen', changed(3, 'loosen')],
    ['on-screen', 'when-needed', changed(3, 'loosen')],
    ['always', 'when-needed', changed(3, 'loosen')],
  ];
  for (const [from, to, expected] of waits) {
    assert.deepEqual(await classified({ waitForOwner: from }, projectChange('waitForOwner', to)), expected, `${from} to ${to}`);
  }
  // Removing the key sets its effective default, always; the key absent means always.
  assert.deepEqual(await classified({ waitForOwner: 'on-screen' }, projectChange('waitForOwner', undefined)), changed(2, 'tighten'));
  assert.deepEqual(await classified({}, projectChange('waitForOwner', 'when-needed')), changed(3, 'loosen'));

  assert.deepEqual(await classified({ planApproval: false }, projectChange('planApproval', true)), changed(2, 'tighten'));
  assert.deepEqual(await classified({}, projectChange('planApproval', true)), changed(2, 'tighten'));
  assert.deepEqual(await classified({ planApproval: true }, projectChange('planApproval', false)), changed(3, 'loosen'));
  assert.deepEqual(await classified({ planApproval: true }, projectChange('planApproval', undefined)), changed(3, 'loosen'));

  const fallback = { runtime: 'antigravity', model: 'claude-opus-5-5-high' };
  const other = { runtime: 'antigravity', model: 'claude-sonnet-5-5-low' };
  assert.deepEqual(await classified({ claudeReviewFallback: fallback }, projectChange('claudeReviewFallback', undefined)), changed(2, 'tighten'));
  assert.deepEqual(await classified({}, projectChange('claudeReviewFallback', fallback)), changed(3, 'loosen'));
  assert.deepEqual(await classified({ claudeReviewFallback: fallback }, projectChange('claudeReviewFallback', other)), changed(3, 'change'));
});

test('settings state: structural keys are tier 4', async () => {
  /** @type {[string, unknown][]} */
  const structural = [
    ['runtimes', ['claude']],
    ['herdr', true],
    ['greptile', true],
    ['docsSite', 'local'],
    ['crossFamilyReview', true],
  ];
  for (const [key, value] of structural) {
    assert.deepEqual(await classified({}, projectChange(key, value)), changed(4), key);
  }
});

test('settings state: a change to a key with no tier is classified untiered', async () => {
  const untiered = { outcome: 'untiered' };
  assert.deepEqual(await classified({}, projectChange('deliveryLane', false)), untiered);
  assert.deepEqual(await classified({}, projectChange('coordinator', { runtime: 'codex', model: 'gpt-6-sol', effort: 'high' })), untiered);
  assert.deepEqual(await classified({}, projectChange('externalReviewUnavailable', true)), untiered);
  assert.deepEqual(await classified({}, projectChange('jobHistory', true)), untiered);
  // An equal value is unchanged, so version=1 reaches the comparison.
  assert.deepEqual(await classified({}, projectChange('version', 1)), { outcome: 'unchanged' });

  // An invalid value keeps the settings reader's own refusal.
  await refusedChange({}, projectChange('jobHistory', 'yes'), /jobHistory.*must be true or false/);

  // The settings reader's own causes: an unknown key, and a retired one.
  await refusedChange({}, projectChange('foo', 1), UNKNOWN_KEY);
  await refusedChange(
    {},
    projectChange('preApprovedRun', true),
    `${SETTINGS}: preApprovedRun is retired: remove it; waitForOwner sets when finished work waits for you`,
  );
  await refusedChange({}, { scope: 'cluster', key: 'cap', value: 6 }, 'unknown settings scope "cluster"');
});

// new behaviour
test('ANTI-REGRESSION: securityProfile changes require owner approval', async () => {
  const customer = 'customer-product';
  const personal = 'personal-tool';
  const text = (securityProfile) => JSON.stringify({ version: 1, securityProfile });
  for (const [from, to] of [[undefined, customer], [customer, undefined]]) {
    assert.deepEqual(await classified({ securityProfile: from }, projectChange('securityProfile', to)), { outcome: 'unchanged' });
    assert.deepEqual(settingsChangeTiers(text(from), text(to)), []);
  }
  for (const [from, to] of [[undefined, personal], [customer, personal], [personal, customer], [personal, undefined]]) {
    assert.deepEqual(await classified({ securityProfile: from }, projectChange('securityProfile', to)), { outcome: 'untiered' });
    assert.throws(() => settingsChangeTiers(text(from), text(to)), {
      message: 'the tier of securityProfile is not defined, so this change cannot be classified',
    });
  }
});

// new behaviour
test('ANTI-REGRESSION: securityProfiles has no tier, so no automatic save takes it', async () => {
  const customer = 'customer-product';
  const personal = 'personal-tool';
  const text = (securityProfiles) => JSON.stringify({ version: 1, securityProfiles });
  for (const [from, to] of [[undefined, {}], [{}, undefined], [{ R_alpha: customer, R_beta: personal }, { R_beta: personal, R_alpha: customer }]]) {
    assert.deepEqual(await classified({ securityProfiles: from }, projectChange('securityProfiles', to)), { outcome: 'unchanged' });
    assert.deepEqual(settingsChangeTiers(text(from), text(to)), []);
  }
  for (const [from, to] of [[undefined, { R_alpha: personal }], [{ R_alpha: customer }, { R_alpha: personal }], [{ R_alpha: personal }, { R_alpha: customer }], [{ R_alpha: customer }, {}]]) {
    assert.deepEqual(await classified({ securityProfiles: from }, projectChange('securityProfiles', to)), { outcome: 'untiered' });
    assert.throws(() => settingsChangeTiers(text(from), text(to)), {
      message: 'the tier of securityProfiles is not defined, so this change cannot be classified',
    });
  }
});

test('settings state: a change that leaves the effective value as it is is unchanged', async () => {
  const unchanged = { outcome: 'unchanged' };
  // An absent key means its default, so naming the default, or removing a key that holds it, changes nothing.
  assert.deepEqual(await classified({}, projectChange('planApproval', false)), unchanged);
  assert.deepEqual(await classified({ waitForOwner: 'always' }, projectChange('waitForOwner', undefined)), unchanged);
  assert.deepEqual(await classified({}, projectChange('waitForOwner', 'always')), unchanged);
  assert.deepEqual(await classified({ waitForOwner: 'on-screen' }, projectChange('waitForOwner', 'on-screen')), unchanged);
  assert.deepEqual(await classified({}, projectChange('claudeReviewFallback', undefined)), unchanged);
  assert.deepEqual(await classified({ planApproval: true }, projectChange('planApproval', true)), unchanged);
  assert.deepEqual(await classified({}, projectChange('docsSite', 'off')), unchanged);
});

test('settings state: a maxTurns override is refused under Codex and above the oracle and security-reviewer caps, with its cause', async () => {
  await refusedChange(
    {},
    seatChange('codex', 'builder', 'maxTurns', 60),
    `${SETTINGS}: seats.codex.builder: is not a setting of the codex runtime (known: model, model_reasoning_effort); found "maxTurns"; ${RECOVERY}`,
  );
  const above = (path, file, cap, value) =>
    `${path}: ${file}: the turn limit of this seat must be one line maxTurns: N with N a whole number from 1 to ${cap}; found ["maxTurns: ${value}"]`;

  await refusedChange({}, seatChange('claude', 'oracle', 'maxTurns', 91), above(CLAUDE_ORACLE, 'oracle.md', 90, 91));
  await refusedChange({}, seatChange('claude', 'security-reviewer', 'maxTurns', 151), above(CLAUDE_SECURITY, 'security-reviewer.md', 150, 151));
  // A seat shipped below its policy cap is held to the lower shipped value.
  await refusedChange({}, seatChange('claude', 'security-reviewer', 'maxTurns', 121), above(CLAUDE_SECURITY, 'security-reviewer.md', 120, 121), { seats: shippedSeats(120) });

  // The nearest allowed values classify.
  assert.deepEqual(await classified({}, seatChange('claude', 'oracle', 'maxTurns', 89)), changed(2));
  assert.deepEqual(await classified({}, seatChange('claude', 'security-reviewer', 'maxTurns', 120)), changed(2));
});

test('settings state: a seat change under a runtime the repository leaves out is refused', async () => {
  const claudeOnly = { runtimes: ['claude'] };
  await refusedChange(
    claudeOnly,
    seatChange('codex', 'builder', 'model_reasoning_effort', 'high'),
    `${SETTINGS}: seats.codex: names a seat although runtimes leaves codex out; found "builder"`,
  );
  await refusedChange(
    claudeOnly,
    projectChange('crossFamilyReview', true),
    `${SETTINGS}: crossFamilyReview: is refused where runtimes names one runtime; found true`,
  );
  // The nearest allowed case: the runtime the repository keeps.
  assert.deepEqual(await classified(claudeOnly, seatChange('claude', 'builder', 'model', 'opus')), changed(2));
});

// The messages of an address the readers do not judge are the implementation's: these assert the refusal and the name it
// gives the address, never an internal error.
const refusedNaming = (settings, proposed, name, options) => assert.rejects(async () => classified(settings, proposed, options), (error) => {
  const { message } = /** @type {Error} */ (error);
  assert.ok(!(error instanceof TypeError), `an internal error, not a refusal: ${message}`);
  assert.match(message, name);
  return true;
});

const UNKNOWN_KEY = `${SETTINGS}: file: holds a key besides version, runtimes, seats, planApproval, greptile, herdr, deliveryLane, docsSite, crossFamilyReview, waitForOwner, coordinator, defaultJobRuntime, externalReviewUnavailable, supplementalReviewer, claudeReviewFallback, autoReviewFallback, jobHistory, securityProfile and securityProfiles; found "foo"; ${RECOVERY}`;

/** @type {[string, object, object, string][]} */
const REMOVALS = [
  ['an unknown project key', {}, projectChange('foo', undefined), UNKNOWN_KEY],
  ['a retired project key', {}, projectChange('preApprovedRun', undefined), `${SETTINGS}: preApprovedRun is retired: remove it; waitForOwner sets when finished work waits for you`],
  [
    'a Codex maxTurns setting',
    {},
    seatChange('codex', 'builder', 'maxTurns', undefined),
    `${SETTINGS}: seats.codex.builder: is not a setting of the codex runtime (known: model, model_reasoning_effort); found "maxTurns"; ${RECOVERY}`,
  ],
  [
    'a setting of a seat under a runtime the repository leaves out',
    { runtimes: ['claude'] },
    seatChange('codex', 'builder', 'model_reasoning_effort', undefined),
    `${SETTINGS}: seats.codex: names a seat although runtimes leaves codex out; found "builder"`,
  ],
];
for (const [title, settings, proposed, message] of REMOVALS) {
  test(`settings state: removing ${title} is refused with the readers' own cause, never unchanged`, () => refusedChange(settings, proposed, message));
}

test('settings state: a setting of a seat the manifest does not list is refused with a cause, never an internal error', async () => {
  await refusedNaming({}, seatChange('claude', 'nonexistent', 'model', undefined), /nonexistent/);
  await refusedNaming({}, seatChange('claude', 'nonexistent', 'model', 'opus'), /nonexistent/);
});

// `__proto__` is an ordinary unknown name: it is refused, and nothing is written to a prototype. Whatever a proposal leaks
// into Object.prototype is removed again so that later tests are unaffected.
async function withoutPrototypeWrites(run) {
  const before = new Set(Object.getOwnPropertyNames(Object.prototype));
  const leaked = [];
  try {
    await run();
  } finally {
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      if (before.has(name)) continue;
      leaked.push(name);
      delete Object.prototype[name];
    }
  }
  assert.deepEqual(leaked, [], 'the proposal wrote to Object.prototype');
}

for (const [title, proposed] of [
  ['a seat', seatChange('claude', '__proto__', 'revPolluted', 'pwned')],
  ['a runtime', seatChange('__proto__', 'revPolluted', 'model', 'opus')],
  ['a project key', projectChange('__proto__', { revPolluted: 'pwned' })],
]) {
  test(`settings state: __proto__ as ${title} is refused and writes to no prototype`, () =>
    withoutPrototypeWrites(() => refusedNaming({}, proposed, /__proto__/)));
}

test('settings state: editing a returned snapshot does not change what the classifier compares against', async () => {
  const { snapshot, classify } = await stateOf({});
  const builder = snapshot.project.seats.find(({ runtime, seat }) => runtime === 'claude' && seat === 'builder');
  /** @type {NonNullable<typeof builder>} */ (builder).override.model = 'opus';
  // The saved override is still none, so naming opus is a real change.
  assert.deepEqual(classify(seatChange('claude', 'builder', 'model', 'opus')), changed(2));
});

test('settings state: the snapshot never fetches an object the clone does not hold', NEEDS_LAZY_FETCH_OFF, async () => {
  const source = repositoryWithMain('when-needed');
  const bare = folder();
  git(source, 'clone', '-q', '--bare', source, bare);
  git(bare, 'config', 'uploadpack.allowFilter', 'true');
  const clone = folder();
  git(clone, 'clone', '-q', '--filter=blob:none', '--no-checkout', `file://${bare}`, clone);
  git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const objects = () => git(clone, 'count-objects', '-v');
  const before = objects();

  await assert.rejects(
    readSettingsState({ root: clone, configHome: folder(), now: () => 0 }),
    { message: `settings state unavailable: ${SETTINGS} cannot be read at fetched main ${git(clone, 'rev-parse', 'refs/remotes/origin/main').trim()}` },
  );
  assert.equal(objects(), before, 'taking the snapshot fetched an object');
});

// new behaviour: card #406: turning autoReviewFallback on loosens the review fallback, turning it off tightens it.
test('settings state: turning autoReviewFallback on is tier 3 and off is tier 2', () => {
  const settingsText = (extra) => JSON.stringify({ version: 1, ...extra });
  assert.deepEqual(settingsChangeTiers(settingsText({}), settingsText({ autoReviewFallback: true })), [{ key: 'autoReviewFallback', tier: 3, direction: 'loosen' }]);
  assert.deepEqual(settingsChangeTiers(settingsText({ autoReviewFallback: true }), settingsText({ autoReviewFallback: false })), [{ key: 'autoReviewFallback', tier: 2, direction: 'tighten' }]);
});

// new behaviour: card #609. Oracle: the rules the install manual gives for lead.json under "Place projects on worker
// machines", in the words of fleetOf's refusals, each written out here after the file's path. In process: one lead file,
// rewritten for each row.
test('609 settings state: readLead names the setting to fix for each misconfigured fleet', () => {
  const { path } = leadFile();
  const worker = { cap: 2 };
  const rows = {
    'placed on a machine that is no worker': { lead: { workers: { worker }, placement: { enrolled: 'absent' } },
      said: 'places project enrolled on a machine that is neither local nor one of its workers' },
    'a worker cap of 0': { lead: { workers: { worker: { cap: 0 } } },
      said: 'must set the cap of worker worker to a whole number from 1 to 9007199254740991, or "off"' },
    'a worker named local': { lead: { workers: { local: worker } }, said: 'names a worker local, which means this machine' },
    'a placement that is a list': { lead: { workers: { worker }, placement: [] }, said: 'must set placement to a JSON object' },
    'a valid fleet': { lead: { cap: 3, workers: { worker, spare: {} }, placement: { enrolled: 'worker' } },
      read: { cap: 3, workers: new Map([['worker', 2], ['spare', 5]]), placement: new Map([['enrolled', 'worker']]), homes: new Map() } },
  };
  const outcomes = {};
  const expected = {};
  for (const [row, { lead, said, read }] of Object.entries(rows)) {
    writeFileSync(path, JSON.stringify(lead));
    try {
      outcomes[row] = { read: readLead(path) };
    } catch (error) {
      outcomes[row] = { said: /** @type {Error} */ (error).message };
    }
    expected[row] = read ? { read } : { said: `${path} ${said}` };
  }
  assert.deepEqual(outcomes, expected);
});

// new behaviour: card #676. Oracle: the rule for a worker's optional Home path, a normalized absolute path below / with no
// trailing slash or control character, and its refusal, written out here after the file's path; comparing the whole message
// shows it does not quote the value. In process: one lead file, rewritten for each row.
test('676 settings state: an optional worker Home path is read, and a malformed one is refused without being quoted', () => {
  const { path } = leadFile();
  const refusal = 'must set the home of worker worker to a normalized absolute path below /, with no trailing slash or control character';
  const rows = {
    'no home': { home: undefined, homes: new Map() },
    'a home beside a worker with none': { home: '/Users/me/home', homes: new Map([['worker', '/Users/me/home']]) },
    'a relative path': { home: 'Users/me/home' },
    'a .. segment': { home: '/Users/me/../home' },
    'a trailing slash': { home: '/Users/me/home/' },
    'the root': { home: '/' },
    'a control character': { home: '/Users/me/ho\nme' },
    'a number': { home: 5 },
  };
  const outcomes = {};
  const expected = {};
  for (const [row, { home, homes }] of Object.entries(rows)) {
    writeFileSync(path, JSON.stringify({ workers: { worker: { cap: 2, home }, spare: {} } }));
    try {
      outcomes[row] = { homes: /** @type {{ homes?: Map<string, string> }} */ (readLead(path)).homes };
    } catch (error) {
      outcomes[row] = { said: /** @type {Error} */ (error).message };
    }
    expected[row] = homes ? { homes } : { said: `${path} ${refusal}` };
  }
  assert.deepEqual(outcomes, expected);
});
