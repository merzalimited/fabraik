// settings-state.test.mjs — the settings schema and the project snapshot read from fetched main.
// Seat texts, hashes and refusal messages are written out by hand from the card and the plan, never taken from the module.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnvironment } from './factory-sync.mjs';
import { readSettingsState, SETTINGS_SCHEMA } from './settings-state.mjs';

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
  supplementalReviewer: null,
  greptile: false,
  herdr: false,
  deliveryLane: true,
  docSweep: true,
  workflowGuides: true,
  docsSite: 'off',
  crossFamilyReview: false,
  coordinator: { runtime: 'claude', model: 'opus', effort: 'medium' },
  externalReviewUnavailable: null,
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
        models: ['gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra'],
        settings: ['model', 'model_reasoning_effort'],
      },
    },
  });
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
  assert.deepEqual((await machineOf(absent.configHome, { settings })).snapshot.machine.cap, { value: 4, path: absent.path });
});

test('settings state: a corrupt lead file fails the snapshot with its cause', async () => {
  const notJson = leadFile('{ "cap": ');
  await assert.rejects(machineOf(notJson.configHome), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.startsWith(`${notJson.path} is not JSON: `), message);
    return true;
  });

  const tooMany = leadFile('{ "cap": 17 }');
  await assert.rejects(machineOf(tooMany.configHome), { message: `${tooMany.path} must set cap to a whole number from 1 to 16, not 17` });
});

test('settings state: a lead file that is not a regular file fails the snapshot with its cause', async () => {
  const dangling = leadFile();
  symlinkSync('no-such-file.json', dangling.path);
  await assert.rejects(machineOf(dangling.configHome), { message: `${dangling.path} is not a regular file (a symlink)` });

  const directory = leadFile();
  mkdirSync(directory.path);
  await assert.rejects(machineOf(directory.configHome), { message: `${directory.path} is not a regular file (a directory)` });

  // The nearest allowed case: a symlink to a valid lead file reads its cap.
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
