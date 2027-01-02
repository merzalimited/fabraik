// settings.test.mjs — the cap writer and the cap parser of settings-state.mjs, and the cap command, the settings
// approval command and the security profile command of scripts/settings.mjs.
// Refusal texts and file bytes are written out by hand from the card and the plan, never taken from the module.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, constants, cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitEnvironment } from './factory-sync.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { settingsVerdict } from './merge-evidence.mjs';
import { isHerdrPath, RUNTIMES } from './runtimes.mjs';
import * as settingsState from './settings-state.mjs';
import { main } from '../settings.mjs';
import { enrolledProject, homeProjectUse, jobSecurityProfile } from './home-project.mjs';

const sandbox = mkdtempSync(join(tmpdir(), 'settings-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));
const folder = () => mkdtempSync(join(sandbox, 'dir-'));
const WINDOWS = process.platform === 'win32';

// Whether this machine lets an unprivileged process create a file symlink. Only Windows without Developer Mode or
// administrator rights refuses, with EPERM; any other failure, and any failure elsewhere, is thrown.
// A further copy of the probe in scripts/lib/settings-state.test.mjs, which exports none.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(sandbox, 'probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (WINDOWS && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  }
}

const NEEDS_FILE_SYMLINK = { skip: !fileSymlinksAvailable() && 'creating a file symlink on Windows needs Developer Mode or administrator rights' };
const NEEDS_FOLDER_SYNC = { skip: WINDOWS && 'Windows has no folder sync' };

const eio = () => Object.assign(new Error('injected failure'), { code: 'EIO' });

// The error `fn` throws. A TypeError is a defect in the call, never a refusal, so it is rethrown as it is.
/** @param {() => unknown} fn @returns {any} any because the error carries whatever code or flag the case reads */
function refusal(fn) {
  try {
    fn();
  } catch (error) {
    if (error instanceof TypeError) throw error;
    return error;
  }
  return assert.fail('expected a refusal, but nothing was thrown');
}

const listing = (dir) => readdirSync(dir).sort();

// A fresh folder holding lead.json with `text`, at `mode` when given.
function leadWith(text, mode) {
  const dir = folder();
  const path = join(dir, 'lead.json');
  writeFileSync(path, text);
  if (mode !== undefined) chmodSync(path, mode);
  return { dir, path };
}

// An `open` that records the mode of every file it creates.
function recordingOpen(creates) {
  return (file, flags, mode) => {
    if (flags & constants.O_CREAT) creates.push(mode);
    return openSync(file, flags, mode);
  };
}

const ORIGINAL = '{"cap":3,"keep":{"a":[1]},"z":"x"}';
const SAVED_7 = '{\n  "cap": 7,\n  "keep": {\n    "a": [\n      1\n    ]\n  },\n  "z": "x"\n}\n';

// new behaviour
test('settings: a cap save keeps every other key of the lead file and replaces it whole', () => {
  const { dir, path } = leadWith(ORIGINAL);
  const seen = {};
  const rename = (from, to) => {
    seen.stageFolder = dirname(from);
    seen.destination = readFileSync(to, 'utf8');
    seen.stage = readFileSync(from, 'utf8');
    renameSync(from, to);
  };
  assert.equal(settingsState.writeCap(path, 7, { rename }), 'durable');
  assert.equal(seen.stageFolder, dir);
  assert.equal(seen.destination, ORIGINAL);
  assert.equal(seen.stage, SAVED_7);
  assert.equal(readFileSync(path, 'utf8'), SAVED_7);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { cap: 7, keep: { a: [1] }, z: 'x' });
  assert.deepEqual(listing(dir), ['lead.json']);

  settingsState.writeCap(path, 'off');
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).cap, 'off');
  assert.deepEqual(listing(dir), ['lead.json']);

  const fresh = join(folder(), 'not-yet', 'fabraik', 'lead.json');
  const creates = [];
  assert.equal(settingsState.writeCap(fresh, 7, { open: recordingOpen(creates) }), 'durable');
  assert.equal(readFileSync(fresh, 'utf8'), '{\n  "cap": 7\n}\n');
  assert.deepEqual(creates, [0o600]);
  assert.deepEqual(listing(dirname(fresh)), ['lead.json']);
  if (!WINDOWS) assert.equal(lstatSync(fresh).mode & 0o777, 0o600);

  if (!WINDOWS) {
    const kept = leadWith(ORIGINAL, 0o640);
    const keptCreates = [];
    settingsState.writeCap(kept.path, 7, { open: recordingOpen(keptCreates) });
    assert.deepEqual(keptCreates, [0o600]);
    assert.equal(lstatSync(kept.path).mode & 0o777, 0o640);
    assert.equal(readFileSync(kept.path, 'utf8'), SAVED_7);
    assert.deepEqual(listing(kept.dir), ['lead.json']);
  }
});

// new behaviour
test('settings: a failure before the rename leaves the lead file untouched', () => {
  let flushes = 0;
  const fsync = (fd) => {
    flushes += 1;
    if (flushes === 1) throw eio();
    fsyncSync(fd);
  };
  const first = leadWith(ORIGINAL);
  assert.equal(refusal(() => settingsState.writeCap(first.path, 7, { fsync })).code, 'EIO');
  assert.equal(readFileSync(first.path, 'utf8'), ORIGINAL);
  assert.deepEqual(listing(first.dir), ['lead.json']);

  const second = leadWith(ORIGINAL);
  const rename = () => { throw Object.assign(new Error('injected failure'), { code: 'EXDEV' }); };
  assert.equal(refusal(() => settingsState.writeCap(second.path, 7, { rename })).code, 'EXDEV');
  assert.equal(readFileSync(second.path, 'utf8'), ORIGINAL);
  assert.deepEqual(listing(second.dir), ['lead.json']);
});

// new behaviour
test('settings: a failed folder flush after the rename reports the value saved but not durable', NEEDS_FOLDER_SYNC, () => {
  const { dir, path } = leadWith(ORIGINAL);
  let flushes = 0;
  const fsync = (fd) => {
    flushes += 1;
    if (flushes === 2) throw eio();
    fsyncSync(fd);
  };
  const error = refusal(() => settingsState.writeCap(path, 7, { fsync }));
  assert.equal(error.saved, true);
  assert.equal(error.message, `${dir} could not be flushed to disk (EIO)`);
  assert.equal(readFileSync(path, 'utf8'), SAVED_7);
  assert.deepEqual(listing(dir), ['lead.json']);
});

// new behaviour
test('settings: a short write of the staged file refuses the save and leaves the lead file untouched', { skip: WINDOWS && 'Windows has no FIFO to fill' }, () => {
  // Larger than the pipe's whole capacity, so a pipe with one chunk of room takes part of the write rather than all of it.
  const original = JSON.stringify({ cap: 3, keep: 'x'.repeat(70000) });
  const { dir, path } = leadWith(original);
  const fifoFolder = folder();
  const fifo = join(fifoFolder, 'full');
  execFileSync('mkfifo', [fifo]);
  const full = openSync(fifo, constants.O_RDWR | constants.O_NONBLOCK);
  // Fill the pipe to its capacity, then free one chunk, so the next write is short.
  const chunk = Buffer.alloc(4096);
  try {
    for (;;) writeSync(full, chunk);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EAGAIN') throw error;
  }
  readSync(full, chunk, 0, chunk.length, null);
  const open = (file, flags, mode) => {
    if (!(flags & constants.O_CREAT)) return openSync(file, flags, mode);
    closeSync(openSync(file, flags, mode));
    return full;
  };
  const error = refusal(() => settingsState.writeCap(path, 7, { open, fsync: () => {} }));
  assert.equal(error.saved, undefined);
  assert.equal(readFileSync(path, 'utf8'), original);
  assert.deepEqual(listing(dir), ['lead.json']);
});

// new behaviour
test('settings: a symbolic link, a non-object root or a malformed lead file is refused and left untouched', (t) => {
  const refused = [
    ['[]', 'must hold a JSON object'],
    ['"sk-SECRET-123"', 'must hold a JSON object'],
    ['5', 'must hold a JSON object'],
    ['{"token":"sk-SECRET-456"', 'is not JSON'],
    ['{"cap":3,"keep":{"id":9007199254740993}}', 'holds a number the save would rewrite; nothing was saved'],
  ];
  for (const [text, ending] of refused) {
    const { dir, path } = leadWith(text);
    const error = refusal(() => settingsState.writeCap(path, 7));
    assert.equal(error.message, `${path} ${ending}`);
    assert.doesNotMatch(error.message, /sk-SECRET/);
    assert.equal(readFileSync(path, 'utf8'), text);
    assert.deepEqual(listing(dir), ['lead.json']);
  }

  const badBytes = Buffer.concat([Buffer.from('{"cap":3,"keep":"caf'), Buffer.from([0xe9]), Buffer.from('"}')]);
  const bad = leadWith(badBytes);
  assert.equal(refusal(() => settingsState.writeCap(bad.path, 7)).message, `${bad.path} is not JSON`);
  assert.deepEqual(readFileSync(bad.path), badBytes);
  assert.deepEqual(listing(bad.dir), ['lead.json']);

  const directory = folder();
  const asDirectory = join(directory, 'lead.json');
  mkdirSync(asDirectory);
  assert.equal(refusal(() => settingsState.writeCap(asDirectory, 7)).message, `${asDirectory} is not a regular file`);
  assert.ok(lstatSync(asDirectory).isDirectory());
  assert.deepEqual(listing(directory), ['lead.json']);

  if (NEEDS_FILE_SYMLINK.skip) return t.diagnostic(NEEDS_FILE_SYMLINK.skip);

  const linked = folder();
  const link = join(linked, 'lead.json');
  writeFileSync(join(linked, 'real.json'), '{"cap":3}');
  symlinkSync('real.json', link);
  assert.equal(refusal(() => settingsState.writeCap(link, 7)).message, `${link} is a symbolic link; the cap is saved only to a regular file`);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(readFileSync(join(linked, 'real.json'), 'utf8'), '{"cap":3}');
  assert.deepEqual(listing(linked), ['lead.json', 'real.json']);

  const swapped = leadWith('{"cap":3}');
  const secret = join(swapped.dir, 'secret.json');
  writeFileSync(secret, '{"cap":9,"token":"sk-SECRET-789"}');
  let opens = 0;
  const open = (file, flags, mode) => {
    opens += 1;
    if (opens === 1) {
      rmSync(swapped.path);
      symlinkSync('secret.json', swapped.path);
    }
    return openSync(file, flags, mode);
  };
  const error = refusal(() => settingsState.writeCap(swapped.path, 7, { open }));
  assert.equal(error.message, `${swapped.path} changed while it was being read; nothing was saved`);
  assert.doesNotMatch(error.message, /sk-SECRET/);
  assert.equal(readFileSync(secret, 'utf8'), '{"cap":9,"token":"sk-SECRET-789"}');
  assert.deepEqual(listing(swapped.dir), ['lead.json', 'secret.json']);
});

// new behaviour
test('settings: parseCap reads a whole number from 1 or off and refuses anything else', () => {
  assert.equal(settingsState.parseCap('1'), 1);
  assert.equal(settingsState.parseCap('17'), 17);
  assert.equal(settingsState.parseCap('9007199254740991'), 9007199254740991);
  assert.equal(settingsState.parseCap('off'), 'off');
  for (const token of ['0', '-1', '2.5', '01', 'OFF', '', ' 3', '1e3', '9007199254740992', '9007199254740993']) {
    refusal(() => settingsState.parseCap(token));
  }
  assert.match(refusal(() => settingsState.parseCap('9007199254740993')).message, /9007199254740993/);
  const huge = '9'.repeat(309);
  assert.equal(refusal(() => settingsState.parseCap(huge)).message, `cap is too large to store exactly; the largest is 9007199254740991 (got ${huge})`);
});

// new behaviour
test('settings: a lead file that cannot be read is refused as unreadable, not as malformed', () => {
  const { dir, path } = leadWith(ORIGINAL);
  // The same file opened write-only: fstat matches the entry, and the read fails with EBADF.
  const open = (file, flags, mode) => openSync(file, !(flags & (constants.O_WRONLY | constants.O_RDWR)) ? constants.O_WRONLY : flags, mode);
  assert.equal(refusal(() => settingsState.writeCap(path, 7, { open })).message, `${path} cannot be read: EBADF`);
  assert.equal(readFileSync(path, 'utf8'), ORIGINAL);
  assert.deepEqual(listing(dir), ['lead.json']);
});

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/settings.mjs machine cap=<whole number from 1|off>';
const HERDR_OFF = 'The cap is a machine-wide Herdr setting and this repository has Herdr turned off: change it from a repository with Herdr turned on.';
const HERDR_MISSING = 'This repository turns Herdr on but lacks the Herdr add-on\'s files: install them, then retry.';

// new behaviour
test('settings: the cap command refuses malformed arguments before reading anything', async () => {
  // A settings read would refuse this file and exit 1, so an exit of 2 shows the arguments were refused first.
  const root = folder();
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), '{');
  const env = { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() };
  const loadCapLock = () => { throw new Error('the cap lock was loaded'); };
  for (const args of [[], ['machine'], ['machine', 'cap=0'], ['machine', 'cap=off', 'x'], ['project', 'cap=3'], ['machine', 'notifications=on']]) {
    const printed = [];
    const errors = [];
    const code = await main(args, { root, env, print: (line) => printed.push(line), printError: (line) => errors.push(line), loadCapLock });
    const output = `${JSON.stringify(args)}: ${[...printed, ...errors].join('\n')}`;
    assert.equal(code, 2, output);
    assert.equal(errors.join('\n').trimEnd().split('\n').at(-1), USAGE, output);
  }
});

// new behaviour
test('settings: the cap command reports a save it could not flush as saved but not durable', async () => {
  const root = folder();
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"herdr":true}');
  const env = { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() };
  const run = async (cause) => {
    const printed = [];
    const loadCapLock = async () => ({ lockMachineCap: async () => { throw cause; } });
    const code = await main(['machine', 'cap=7'], { root, env, print: (line) => printed.push(line), printError: (line) => printed.push(line), loadCapLock });
    return { code, printed };
  };
  const flushed = await run(Object.assign(new Error('the folder could not be flushed to disk (EIO)'), { saved: true }));
  assert.equal(flushed.code, 1);
  assert.deepEqual(flushed.printed, ['The cap is saved and applies at once, but the folder could not be flushed to disk (EIO), so a crash may undo it.']);
  const refused = await run(new Error('the lead file could not be written (EACCES)'));
  assert.equal(refused.code, 1);
  assert.deepEqual(refused.printed, ['the lead file could not be written (EACCES)']);
});

// new behaviour
test('settings: in a repository with Herdr off the cap command refuses before touching the lead file, and with Herdr\'s files missing it says to install them', () => {
  const scratch = folder();
  const root = join(scratch, 'repo');
  cpSync(SCRIPTS, join(root, 'scripts'), { recursive: true, filter: (source) => {
    const name = relative(dirname(SCRIPTS), source).split(sep).join('/');
    return !isHerdrPath(name) && !name.endsWith('.test.mjs');
  } });
  mkdirSync(join(root, '.agents'));
  if (existsSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'))) cpSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  const settings = join(root, '.agents', 'factory-settings.json');
  const config = join(scratch, 'config');
  const state = join(scratch, 'state');
  const lead = join(config, 'fabraik', 'lead.json');
  mkdirSync(dirname(lead), { recursive: true });
  mkdirSync(state);
  writeFileSync(lead, '{');
  const callsFile = join(scratch, 'calls.txt');
  writeFileSync(callsFile, '');
  // Records every open, read and stat of a path ending in lead.json, wrapped before the command imports node:fs.
  const preload = 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const record = fs.appendFileSync;
for (const key of ['open', 'openSync', 'readFile', 'readFileSync', 'stat', 'statSync', 'lstat', 'lstatSync']) {
  const original = fs[key];
  fs[key] = (path, ...args) => {
    if (String(path).endsWith('lead.json')) record(${JSON.stringify(callsFile)}, key + ' ' + String(path) + '\\n');
    return original(path, ...args);
  };
}
syncBuiltinESMExports();
`);
  const run = () => spawnSync(process.execPath, ['--import', preload, join(root, 'scripts', 'settings.mjs'), 'machine', 'cap=7'],
    { cwd: root, encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state } });
  const assertUntouched = () => {
    assert.equal(readFileSync(callsFile, 'utf8'), '');
    assert.equal(readFileSync(lead, 'utf8'), '{');
    assert.equal(existsSync(join(state, 'fabraik-lead')), false);
  };

  writeFileSync(settings, '{"version":1,"seats":{},"herdr":false}');
  const off = run();
  assert.equal(off.status, 1, off.stdout + off.stderr);
  assert.equal((off.stdout + off.stderr).trimEnd(), HERDR_OFF);
  assertUntouched();

  writeFileSync(settings, '{"version":1,"seats":{},"herdr":true}');
  const missing = run();
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.equal((missing.stdout + missing.stderr).trimEnd(), HERDR_MISSING);
  assertUntouched();

  // Run through a symbolic link to the repository, the command refuses the same way.
  if (NEEDS_FILE_SYMLINK.skip) return;
  const linkedRoot = join(scratch, 'linked-repo');
  symlinkSync(root, linkedRoot, 'dir');
  writeFileSync(settings, '{"version":1,"seats":{},"herdr":false}');
  const linked = spawnSync(process.execPath, [join(linkedRoot, 'scripts', 'settings.mjs'), 'machine', 'cap=7'],
    { cwd: root, encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state } });
  assert.equal(linked.status, 1, linked.stdout + linked.stderr);
  assert.equal((linked.stdout + linked.stderr).trimEnd(), HERDR_OFF);
  assertUntouched();
});

// A checkout of a scratch bare origin whose main holds a project settings file at `waitForOwner`, an empty manifest and
// a push gate and pre-push hook that admit every push, with its own committer, so a save can land on it. `settings` adds
// further settings keys. `hookMarkers`, a folder, also commits a `hooks` folder whose CLONE_HOOKS each write a file of
// their name there, as the pre-push hook then does, and makes `hooks` the clone's hook path.
const CLONE_HOOKS = ['post-checkout', 'post-index-change', 'reference-transaction'];
function checkoutWith(waitForOwner, /** @type {{ settings?: object, hookMarkers?: string }} */ { settings = {}, hookMarkers } = {}) {
  const base = folder();
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeFileSync(join(base, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@test.dev\n[commit]\n\tgpgsign = false\n');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const origin = join(base, 'origin.git');
  const root = join(base, 'clone');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'init', '-q', '-b', 'main', root);
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner, ...settings }));
  writeFileSync(join(root, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical: 'example/workflow', entries: [] }));
  const gates = [join('scripts', 'gates', 'pre-push-main'), join('.githooks', 'pre-push')];
  for (const gate of gates) {
    mkdirSync(dirname(join(root, gate)), { recursive: true });
    writeFileSync(join(root, gate), '#!/bin/sh\nexit 0\n');
  }
  if (hookMarkers !== undefined) {
    const marking = (name) => `#!/bin/sh\ncat > /dev/null\n: > '${join(hookMarkers, name)}'\n`;
    writeFileSync(join(root, '.githooks', 'pre-push'), marking('pre-push'));
    mkdirSync(join(root, 'hooks'));
    for (const name of CLONE_HOOKS) {
      writeFileSync(join(root, 'hooks', name), marking(name), { mode: 0o755 });
      gates.push(join('hooks', name));
    }
  }
  git(root, 'add', '-A');
  git(root, 'update-index', '--chmod=+x', ...gates);
  git(root, 'commit', '-q', '-m', 'main');
  // The save commits from the process's own environment, so the checkout carries the committer itself.
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@test.dev'], ['commit.gpgsign', 'false']]) git(root, 'config', key, value);
  git(root, 'remote', 'add', 'origin', origin);
  git(root, 'push', '-q', 'origin', 'HEAD:main');
  if (hookMarkers !== undefined) git(root, 'config', 'core.hooksPath', 'hooks');
  return { root, oid: git(root, 'rev-parse', 'HEAD'), env, git };
}

// new behaviour: #736. Keep the checkout's copies while the bare origin loses them, so only fetched main can answer.
test('ANTI-REGRESSION: settings state distinguishes enrolled absence from broken installations', async () => {
  const { root, git } = checkoutWith('on-screen');
  const env = { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() };
  mkdirSync(join(env.XDG_CONFIG_HOME, 'fabraik'));
  writeFileSync(join(env.XDG_CONFIG_HOME, 'fabraik', 'lead.json'), ORIGINAL);
  const settings = '.agents/factory-settings.json';
  const manifest = '.agents/factory-manifest.json';
  const publish = (message) => {
    git(root, 'commit', '-q', '-m', message);
    git(root, 'push', '-q', 'origin', 'HEAD:main');
  };
  const state = async (...args) => {
    const printed = [];
    const errors = [];
    const code = await main(['state', ...args], {
      root, env, enrolled: () => ({ root }), print: (line) => printed.push(line), printError: (line) => errors.push(line),
    });
    assert.equal(printed.length, 1, errors.join('\n'));
    return { code, errors, document: JSON.parse(printed[0]) };
  };
  const pair = ['--project=widgets', `--clone=${root}`];
  const refusal = {
    code: 1, document: { cap: 3 },
    errors: ['settings: the settings on fetched main cannot be read; repair .agents/factory-settings.json there through a pull request'],
  };

  git(root, 'rm', '-q', '--cached', settings, manifest);
  publish('no installation');
  const governed = await state(...pair);
  assert.equal(governed.code, 0, governed.errors.join('\n'));
  assert.deepEqual(governed.errors, []);
  assert.ok(Number.isFinite(Date.parse(governed.document.readAt)));
  assert.equal(governed.document.cap, 3);
  assert.deepEqual(governed.document.project, { homeGoverned: true });
  assert.deepEqual(await state(), refusal, 'a standalone project needs an installation');

  git(root, 'add', manifest);
  publish('manifest without settings');
  assert.deepEqual(await state(...pair), refusal, 'an enrolled installation cannot omit its settings');
  assert.deepEqual(await state(), refusal, 'a standalone installation cannot omit its settings');
  writeFileSync(join(root, settings), 'PRIVATE-SETTINGS');
  git(root, 'add', settings);
  publish('malformed settings');
  assert.deepEqual(await state(), refusal, 'the command keeps the cap and never quotes malformed settings');
});

// new behaviour
test('settings: --project and --clone target the enrolled clone for state and main, and one without the other is refused', async () => {
  const target = checkoutWith('when-needed');
  const working = checkoutWith('on-screen');
  const env = { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() };
  const asked = [];
  const enrolled = (request) => {
    asked.push(request);
    return { root: target.root };
  };
  const run = async (args) => {
    const printed = [];
    const errors = [];
    const dependencies = { root: working.root, env, enrolled, print: (line) => printed.push(line), printError: (line) => errors.push(line), printProgress: () => {} };
    const code = await main(args, dependencies);
    return { code, printed, errors, output: `${JSON.stringify(args)}: ${[...printed, ...errors].join('\n')}` };
  };

  // The document is the target clone's fetched main, not the working root's.
  const read = await run(['state', '--project=flowgauge', `--clone=${target.root}`]);
  assert.equal(read.code, 0, read.output);
  assert.equal(read.printed.length, 1, read.output);
  const document = JSON.parse(read.printed[0]);
  assert.equal(document.project.oid, target.oid);
  assert.equal(document.project.settings.waitForOwner, 'when-needed');
  assert.deepEqual(asked, [{ project: 'flowgauge', clone: target.root }]);

  // One of the pair without the other is a usage error, refused before the project is resolved.
  asked.length = 0;
  for (const args of [['state', '--project=flowgauge'], ['state', `--clone=${target.root}`], ['main', 'planApproval=true', '--project=flowgauge'], ['main', 'planApproval=true', `--clone=${target.root}`]]) {
    const refused = await run(args);
    assert.equal(refused.code, 2, refused.output);
    assert.deepEqual(refused.printed, [], refused.output);
    assert.notEqual(refused.errors.join(''), '', refused.output);
  }
  assert.deepEqual(asked, []);

  // The real resolver, over a Home that lists the clone under its GitHub address: it answers the clone, then the command,
  // run from that Home, refuses it once the clone's own configuration rewrites that address to its local origin.
  const home = folder();
  target.git(home, 'init', '-q');
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'flowgauge', path: target.root,
    repository: 'example/flowgauge', board: { tracker: 'github', owner: 'example', project: 1 }, coordinated: true }] }));
  const local = target.git(target.root, 'remote', 'get-url', 'origin');
  const address = 'https://github.com/example/flowgauge.git';
  target.git(target.root, 'remote', 'set-url', 'origin', address);
  const resolve = (request) => enrolledProject({ ...request, home });
  assert.equal(resolve({ project: 'flowgauge', clone: target.root }).root, target.root);
  target.git(target.root, 'config', `url.${local}.insteadOf`, address);
  const { status, stdout, stderr } = spawnSync(process.execPath,
    [fileURLToPath(new URL('../settings.mjs', import.meta.url)), 'state', '--project=flowgauge', `--clone=${target.root}`],
    { cwd: home, encoding: 'utf8', env: { ...target.env, ...env } });
  assert.deepEqual({ status, stdout, stderr },
    { status: 1, stdout: '', stderr: 'settings: git sends project "flowgauge"\'s clone origin somewhere other than example/flowgauge\n' });
});

// Card #104 review repair, evidence E1: a save through the pair lands on the clone's origin main, not the working root's.
// new behaviour
test('settings main through --project and --clone saves to the clone\'s main and leaves the working root\'s main', async () => {
  const target = checkoutWith('on-screen');
  const working = checkoutWith('on-screen');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: target.env, encoding: 'utf8' });
  const originMain = (root) => git(root, 'ls-remote', 'origin', 'refs/heads/main').split('\t')[0];
  const printed = [];
  const errors = [];
  // The in-process save spawns git from process.env, which would otherwise inherit the runner's global git configuration.
  const runnerEnv = process.env;
  process.env = target.env;
  let code;
  try {
    code = await main(['main', 'planApproval=true', '--project=flowgauge', `--clone=${target.root}`], {
      root: working.root,
      env: { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() },
      enrolled: () => ({ root: target.root }),
      print: (line) => printed.push(line),
      printError: (line) => errors.push(line),
      printProgress: () => {},
    });
  } finally {
    process.env = runnerEnv;
  }
  assert.equal(code, 0, [...printed, ...errors].join('\n'));
  const landed = originMain(target.root);
  assert.notEqual(landed, target.oid, "the clone's origin main moved");
  assert.deepEqual(printed, [`Saved to main as ${landed}`]);
  const settings = JSON.parse(git(target.root, 'show', `${landed}:.agents/factory-settings.json`));
  assert.equal(settings.planApproval, true, 'the saved commit holds the change');
  assert.equal(originMain(working.root), working.oid, "the working root's origin main did not move");
});

// Card #105 S1, claim E2: a clone's core.hooksPath can name a folder its project commits, so opening Settings and saving
// run none of those hooks. The push gate's own pre-push hook is the one exception, and only for the save's push.
// new behaviour
test('settings state and main through --project and --clone run no committed hook but the push gate\'s', async () => {
  const hookMarkers = folder();
  const target = checkoutWith('on-screen', { hookMarkers });
  const working = checkoutWith('on-screen');
  const git = (...args) => execFileSync('git', args, { cwd: target.root, env: target.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const run = async (args) => {
    const printed = [];
    const errors = [];
    const code = await main([...args, '--project=flowgauge', `--clone=${target.root}`], {
      root: working.root,
      env: { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() },
      enrolled: () => ({ root: target.root }),
      print: (line) => printed.push(line),
      printError: (line) => errors.push(line),
      printProgress: () => {},
    });
    assert.equal(code, 0, [...printed, ...errors].join('\n'));
  };
  const clearMarkers = () => listing(hookMarkers).forEach((name) => rmSync(join(hookMarkers, name)));
  // A fetch moves origin/main only where the clone does not already hold it, so each fetch below starts without it.
  const forgetMain = () => git('-c', `core.hooksPath=${folder()}`, 'update-ref', '-d', 'refs/remotes/origin/main');

  // The fixture fires: an ordinary fetch of main runs the clone's reference-transaction hook, and an ordinary worktree
  // all three.
  forgetMain();
  git('fetch', '-q', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  assert.deepEqual(listing(hookMarkers), ['reference-transaction'], 'the fixture: an ordinary fetch');
  const probe = join(folder(), 'probe');
  git('worktree', 'add', '-q', '--detach', probe, target.oid);
  assert.deepEqual(listing(hookMarkers), CLONE_HOOKS, 'the fixture: an ordinary worktree');
  git('worktree', 'remove', '--force', probe);
  forgetMain();
  clearMarkers();

  // The in-process commands spawn git from process.env, which would otherwise inherit the runner's global git configuration.
  const runnerEnv = process.env;
  process.env = target.env;
  try {
    await run(['state']);
    assert.equal(git('rev-parse', 'refs/remotes/origin/main').trim(), target.oid, 'state fetched main');
    assert.deepEqual(listing(hookMarkers), [], 'hooks state ran');
    await run(['main', 'planApproval=true']);
    assert.notEqual(git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0], target.oid, 'main saved nothing');
    assert.deepEqual(listing(hookMarkers), ['pre-push'], 'hooks main ran');
  } finally {
    process.env = runnerEnv;
  }
});

// The project `settings.mjs state` prints for the checkout at `root`, its exit asserted 0 and its choices a list.
async function projectState(root, label) {
  const printed = [];
  const errors = [];
  const code = await main(['state'], {
    root,
    env: { XDG_CONFIG_HOME: folder(), XDG_STATE_HOME: folder() },
    print: (line) => printed.push(line),
    printError: (line) => errors.push(line),
  });
  assert.equal(code, 0, `${label}: ${[...printed, ...errors].join('\n')}`);
  const { project } = JSON.parse(printed[0]);
  assert.ok(Array.isArray(project.choices), `${label}: project.choices is ${JSON.stringify(project.choices)}`);
  return project;
}

// Card #105 S1, claim C: the choices the panel offers, each judged against main's saved value. The table is worked by hand
// from the settings manual: "Changes past Tier 2" gives what is Tier 2 (a tightened waitForOwner,
// planApproval on, claudeReviewFallback removed, any supplementalReviewer, any defaultJobRuntime) and "Keys" the values and their defaults.
// new behaviour
test('settings state: each offered project value carries the classifier\'s tier and direction, and the saved value is left out', async () => {
  const choice = (key, value, tier, direction) => ({ key, value, tier, direction });
  /** @type {[string, { root: string }, object[]][]} */
  const starts = [
    ['the gates half open and no review route set', checkoutWith('on-screen'), [
      choice('waitForOwner', 'always', 2, 'tighten'),
      choice('waitForOwner', 'when-needed', 3, 'loosen'),
      choice('planApproval', true, 2, 'tighten'),
      choice('claudeReviewFallback', 'claude-opus-5-5-low', 3, 'loosen'),
      choice('claudeReviewFallback', 'claude-opus-5-5-medium', 3, 'loosen'),
      choice('claudeReviewFallback', 'claude-opus-5-5-high', 3, 'loosen'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-low', 3, 'loosen'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-medium', 3, 'loosen'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-high', 3, 'loosen'),
      choice('supplementalReviewer', 'antigravity', 2, null),
      choice('defaultJobRuntime', 'claude', 2, null),
      choice('defaultJobRuntime', 'codex', 2, null),
    ]],
    ['the gates shut and both review routes set', checkoutWith('always', { settings: {
      planApproval: true,
      claudeReviewFallback: { runtime: 'antigravity', model: 'claude-opus-5-5-medium' },
      supplementalReviewer: { runtime: 'antigravity' },
    } }), [
      choice('waitForOwner', 'on-screen', 3, 'loosen'),
      choice('waitForOwner', 'when-needed', 3, 'loosen'),
      choice('planApproval', false, 3, 'loosen'),
      choice('claudeReviewFallback', null, 2, 'tighten'),
      choice('claudeReviewFallback', 'claude-opus-5-5-low', 3, 'change'),
      choice('claudeReviewFallback', 'claude-opus-5-5-high', 3, 'change'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-low', 3, 'change'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-medium', 3, 'change'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-high', 3, 'change'),
      choice('supplementalReviewer', null, 2, null),
      choice('defaultJobRuntime', 'claude', 2, null),
      choice('defaultJobRuntime', 'codex', 2, null),
    ]],
    // "antigravity" stands for its default model, so it is still a change where another model is saved.
    ['the gates open and another reviewer model', checkoutWith('when-needed', { settings: {
      claudeReviewFallback: { runtime: 'antigravity', model: 'claude-sonnet-5-5-high' },
      supplementalReviewer: { runtime: 'antigravity', model: 'another-model' },
    } }), [
      choice('waitForOwner', 'always', 2, 'tighten'),
      choice('waitForOwner', 'on-screen', 2, 'tighten'),
      choice('planApproval', true, 2, 'tighten'),
      choice('claudeReviewFallback', null, 2, 'tighten'),
      choice('claudeReviewFallback', 'claude-opus-5-5-low', 3, 'change'),
      choice('claudeReviewFallback', 'claude-opus-5-5-medium', 3, 'change'),
      choice('claudeReviewFallback', 'claude-opus-5-5-high', 3, 'change'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-low', 3, 'change'),
      choice('claudeReviewFallback', 'claude-sonnet-5-5-medium', 3, 'change'),
      choice('supplementalReviewer', null, 2, null),
      choice('supplementalReviewer', 'antigravity', 2, null),
      choice('defaultJobRuntime', 'claude', 2, null),
      choice('defaultJobRuntime', 'codex', 2, null),
    ]],
  ];
  // The list is compared whole but in no order, which the contract leaves open.
  const address = ({ key, value }) => JSON.stringify([key, value]);
  const unordered = (choices) => choices.toSorted((a, b) => (address(a) < address(b) ? -1 : 1));
  for (const [label, { root }, expected] of starts) {
    const project = await projectState(root, label);
    assert.deepEqual(unordered(project.choices), unordered(expected), label);
  }
});

// new behaviour
test('settings state: defaultJobRuntime offers only the installed runtimes and its removal, each at tier 2', async () => {
  const both = ['claude', 'codex'];
  /** @type {[string, { runtimes: string[], defaultJobRuntime?: string }, (string | null)[]][]} */
  const starts = [
    ['both runtimes and nothing saved', { runtimes: both }, ['claude', 'codex']],
    ['both runtimes and codex saved', { runtimes: both, defaultJobRuntime: 'codex' }, [null, 'claude']],
    ['only claude installed', { runtimes: ['claude'] }, ['claude']],
    ['only codex installed and saved', { runtimes: ['codex'], defaultJobRuntime: 'codex' }, [null]],
  ];
  for (const [label, settings, values] of starts) {
    const project = await projectState(checkoutWith('on-screen', { settings }).root, label);
    const offered = project.choices.filter(({ key }) => key === 'defaultJobRuntime');
    assert.deepEqual(offered, values.map((value) => ({ key: 'defaultJobRuntime', value, tier: 2, direction: null })), label);
    assert.equal(project.settings.defaultJobRuntime, settings.defaultJobRuntime ?? null, label);
  }
});

// ── the settings approval command ─────────────────────────────────────────────

// The repository every approval fixture has as its origin, github.com/acme/widgets, and its origin URL.
const APPROVAL_SLUG = 'acme/widgets';
const APPROVAL_HOST = 'github.com';
const APPROVAL_REMOTE = `https://${APPROVAL_HOST}/${APPROVAL_SLUG}.git`;

// A real git command in `cwd` under a test committer, its exit asserted 0; its output, trimmed. A copy of
// owner-queue.test.mjs's, which a tree with Herdr off does not hold.
const realGit = (cwd, ...args) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnvironment() });
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout.trim();
};

// A real repository the approval command runs in, as its own scripts/settings.mjs: this tree's scripts but the tests,
// copied in untracked, the Herdr add-on's files left out where `herdrFiles` is false, origin `remote`,
// https://github.com/acme/widgets.git unless given, and fetched main holding the settings text `settings` and this tree's scripts/lib/runtimes.mjs. `changed(text)`
// commits a settings change on fetched main and returns its head, leaving the checkout at fetched main, and `verdict`
// is settingsVerdict's for a head.
function approvalRepository({ settings, herdrFiles, remote = APPROVAL_REMOTE }) {
  const cwd = realpathSync(folder());
  cpSync(SCRIPTS, join(cwd, 'scripts'), { recursive: true, filter: (source) => {
    const name = relative(dirname(SCRIPTS), source).split(sep).join('/');
    return !name.endsWith('.test.mjs') && (herdrFiles || !isHerdrPath(name));
  } });
  const settingsPath = '.agents/factory-settings.json';
  realGit(cwd, 'init', '-q', '-b', 'main');
  realGit(cwd, 'remote', 'add', 'origin', remote);
  mkdirSync(join(cwd, '.agents'));
  if (existsSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'))) cpSync(join(dirname(SCRIPTS), '.agents', 'card-kinds.json'), join(cwd, '.agents', 'card-kinds.json'));
  writeFileSync(join(cwd, settingsPath), settings);
  realGit(cwd, 'add', settingsPath, 'scripts/lib/runtimes.mjs');
  realGit(cwd, 'commit', '-q', '-m', 'main');
  realGit(cwd, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const changed = (text) => {
    writeFileSync(join(cwd, settingsPath), text);
    realGit(cwd, 'commit', '-q', '-am', text);
    const head = realGit(cwd, 'rev-parse', 'HEAD');
    realGit(cwd, 'reset', '-q', '--hard', 'origin/main');
    return head;
  };
  const verdict = (head) => settingsVerdict({ git: (args) => realGit(cwd, ...args), head, repository: { nameWithOwner: APPROVAL_SLUG } });
  return { cwd, changed, verdict };
}

// The fake `gh` the approval tests reach through BOARD_TOOLKIT_GH. It answers the repository read, the read of pull
// request SETTINGS_REPLIES.number (as `pr view`, `pr list` or the REST pull request) and the commit status read of the
// pull request's head from the SETTINGS_REPLIES JSON, answers a status write to that repository, refuses any other call,
// and records each call in SETTINGS_CALLS as a read, a write (a status write) or an other (any call it refused). A
// `pull: null` makes every pull request read fail. The repository's ID is SETTINGS_REPLIES.id, R_wire unless given, and
// an `id: null` makes the repository read fail. An api call's `--hostname <host>` is recorded but does not change
// which reply it gets, so the host a call names is judged from the record.
const SETTINGS_GH = String.raw`
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
const { slug, pull, status, id = 'R_wire' } = JSON.parse(process.env.SETTINGS_REPLIES);
const bare = args.filter((arg, at) => arg !== '--hostname' && args[at - 1] !== '--hostname');
const call = bare.join(' ');
const view = { number: pull?.number, state: pull?.state, isDraft: false, isCrossRepository: pull?.cross, headRefName: 'job/275', headRefOid: pull?.head, baseRefName: pull?.base, url: 'https://github.com/' + slug + '/pull/' + pull?.number };
const rest = { number: pull?.number, state: pull?.state.toLowerCase(), draft: false, head: { sha: pull?.head, ref: 'job/275', repo: { full_name: pull?.cross ? 'someone/fork' : slug } }, base: { ref: pull?.base, repo: { full_name: slug } } };
let reply;
let kind = 'read';
if (id !== null && args[0] === 'repo' && args[1] === 'view') reply = JSON.stringify({ id, nameWithOwner: slug, defaultBranchRef: { name: 'main' } });
else if (pull && args[0] === 'pr' && args[1] === 'view') reply = JSON.stringify(view);
else if (pull && args[0] === 'pr' && args[1] === 'list') reply = JSON.stringify([view]);
else if (pull && call.startsWith('api repos/' + slug + '/pulls/' + pull.number)) reply = JSON.stringify(rest);
else if (pull && bare[0] === 'api' && bare.length === 2 && bare[1] === 'repos/' + slug + '/commits/' + pull.head + '/status?per_page=100') reply = JSON.stringify(status);
else if (args[0] === 'api' && args.some((arg) => arg.startsWith('repos/' + slug + '/statuses/'))) { reply = '{}'; kind = 'write'; }
else kind = 'other';
appendFileSync(process.env.SETTINGS_CALLS, JSON.stringify({ kind, args }) + '\n');
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + args.join(' '));
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// Runs `node scripts/settings.mjs <args>` in `cwd` against `fake`, with `replies` as SETTINGS_REPLIES and `env` added,
// and returns its exit code and output, the calls it made, and the status writes among them as { endpoint, fields }.
function runApproval(fake, cwd, args, replies, env = {}) {
  const calls = fake.newCallsFile();
  const done = spawnSync(process.execPath, [join(cwd, 'scripts', 'settings.mjs'), ...args], {
    cwd, encoding: 'utf8', timeout: 30_000, env: fake.env({ SETTINGS_REPLIES: JSON.stringify(replies), SETTINGS_CALLS: calls, ...env }),
  });
  const recorded = existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  const FIELD_FLAGS = ['-f', '-F', '--field', '--raw-field'];
  const statusWrite = (written) => ({
    endpoint: written.find((arg) => arg.startsWith('repos/')),
    fields: Object.fromEntries(written.flatMap((arg, at) => (FIELD_FLAGS.includes(written[at - 1]) ? [arg.split(/=(.*)/s, 2)] : []))),
  });
  return { code: done.status, stdout: done.stdout, stderr: done.stderr, calls: recorded,
    writes: recorded.filter(({ kind }) => kind === 'write').map(({ args: written }) => statusWrite(written)) };
}

// The value gh reads for option `names` in `args`, spaced or after `=`, or undefined where it is absent.
const optionValue = (args, names) => {
  const at = args.findIndex((arg) => names.includes(arg) || names.some((name) => arg.startsWith(`${name}=`)));
  if (at === -1) return undefined;
  return args[at].includes('=') ? args[at].slice(args[at].indexOf('=') + 1) : args[at + 1];
};

// Whether every gh call names the origin repository itself, exactly, so gh never acts on a repository it picks by default
// nor on one whose name merely contains origin's: `repo view` names origin's URL, `pr view` takes origin's repository
// as its --repo value, with or without a host, and `api` names an endpoint under repos/<origin>/.
const namesOrigin = (calls) => calls.every(({ args }) => {
  if (args[0] === 'repo' && args[1] === 'view') return args.includes(APPROVAL_REMOTE);
  if (args[0] === 'pr' && args[1] === 'view') return new RegExp(`^(?:[^/]+/)?${APPROVAL_SLUG}$`, 'i').test(optionValue(args, ['-R', '--repo']) ?? '');
  if (args[0] === 'api') return args.some((arg) => arg.toLowerCase().startsWith(`repos/${APPROVAL_SLUG}/`));
  return false;
});

// Whether every gh call names origin's host `host`, github.com unless given, so gh never reads or writes another GitHub
// host's repository of the same name: `repo view` through origin's URL, `pr view` as the host of its --repo value,
// `[HOST/]OWNER/REPO` in `gh help pr view`, and `api` through `--hostname`, "The GitHub hostname for the request" in
// `gh help api`.
const namesOriginHost = (calls, host = APPROVAL_HOST) => calls.every(({ args }) => {
  if (args[0] === 'repo' && args[1] === 'view') return args.includes(`https://${host}/${APPROVAL_SLUG}.git`);
  if (args[0] === 'pr' && args[1] === 'view') return optionValue(args, ['-R', '--repo'])?.toLowerCase() === `${host}/${APPROVAL_SLUG}`;
  if (args[0] === 'api') return optionValue(args, ['--hostname']) === host;
  return false;
});

// A refusal: exit 1, nothing on stdout and exactly one line on stderr.
const oneLineRefusal = ({ code, stdout, stderr }) => code === 1 && stdout === '' && /^[^\n]+\n?$/.test(stderr);

// new behaviour: the owner's approval of a settings change past Tier 2 is the commit status `fabraik/owner-settings` that
// `node scripts/settings.mjs approve-settings` writes on the pull request head he was shown, its description `Owner
// approved settings change at policy <64 hex>` naming the policy he was shown. The command runs as a repository's own
// scripts/settings.mjs in one real repository whose fetched main holds the settings file and the classifier, and whose
// head holds a Tier 4 settings change. A matching pull request, head and policy writes exactly once, with every gh call
// naming the origin repository itself; a pull request now at another head, a policy that has moved, a settings change
// that is clear or absent, a pull request that cannot be read, one from another repository, one not based on main and
// one that is not open each exit 1 with one line on stderr, writing nothing; a repeat whose approval is already the
// latest writes nothing; a malformed argument exits 2 with the usage line of the verb before any read. The expected
// outcomes come from card #275's acceptance criteria 2 and 3, the plan's Design (the status context and description, the
// writer's order and refusals) and the owner's answer to review round 1 moving the verb into scripts/settings.mjs; the
// policy is the one settingsVerdict gives for the repository fetched main and the head. The pull request read is fixed
// only by its answers: every spelling of it the fake accepts gives the same pull request.
// existing behaviour: every gh call names origin's repository exactly, never one whose name merely contains it, such as
// acme/widgets-archive. The expected outcome comes from review finding 8 of card #275 (repair pass 1).
// new behaviour: every gh call also names origin's host, github.com: `pr view --repo github.com/acme/widgets` and
// `api --hostname github.com`, so gh never acts on another GitHub host's repository of the same name. The expected
// outcome comes from review finding 3 of card #275 (repair pass 1) and gh's own forms, `-R, --repo [HOST/]OWNER/REPO`
// in `gh help pr view` and `--hostname string` in `gh help api`.
// new behaviour: a --pull beyond Number.MAX_SAFE_INTEGER, which a JavaScript number cannot hold exactly, is a malformed
// argument. The expected outcome comes from review finding 11 of card #275 (repair pass 1).
// new behaviour: an optional --url is the pull request URL the owner was shown; GitHub's own URL for the pull request must equal it,
// so another repository's pull request of the same number, head and policy is refused with one line and no write, and a --url that
// is no pull request URL is a malformed argument. The expected outcome comes from card #393's first review, finding R1, and the
// card's fourth criterion (an approval covers exactly what the owner was shown); a call without --url still works as before.
test("ANTI-REGRESSION: approve-settings writes the owner's settings approval only for the exact pull request, head and base policy he was shown", (t) => {
  // The exact-repository check rejects the reads and the write of a repository whose name merely contains origin's.
  const archive = 'acme/widgets-archive';
  const sha = 'a'.repeat(40);
  for (const args of [
    ['pr', 'view', '913', '--repo', archive, '--json', 'number'],
    ['pr', 'view', '913', '--repo', `${APPROVAL_HOST}/${archive}`, '--json', 'number'],
    ['api', `repos/${archive}/commits/${sha}/status?per_page=100`],
    ['api', `repos/${archive}/statuses/${sha}`, '-f', 'state=success'],
  ]) assert.equal(namesOrigin([{ args }]), false, `a call naming ${archive}: ${args.join(' ')}`);
  assert.equal(namesOrigin([{ args: ['pr', 'view', '913', '--repo', `${APPROVAL_HOST}/${APPROVAL_SLUG}`, '--json', 'number'] }]), true, 'a call naming origin');
  const fake = installFakeGh('settings-approve-', SETTINGS_GH);
  t.after(() => fake.cleanup());
  const repository = approvalRepository({ settings: '{"version":1,"herdr":true,"waitForOwner":"when-needed"}', herdrFiles: true });
  const { cwd } = repository;
  const none = realGit(cwd, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'no settings change');
  const clear = repository.changed('{"version":1,"herdr":true,"waitForOwner":"always"}');
  const held = repository.changed('{"version":1,"herdr":true,"waitForOwner":"when-needed","greptile":true}');
  const verdicts = { none: repository.verdict(none), clear: repository.verdict(clear), held: repository.verdict(held) };
  assert.deepEqual([verdicts.none.change, verdicts.clear.change, verdicts.held.change], ['none', 'clear', 'held'], 'the fixture heads');
  const policy = String(verdicts.held.policy);
  assert.match(policy, /^[0-9a-f]{64}$/);
  const MOVED = policy.replace(/^./, (digit) => (digit === '0' ? '1' : '0'));
  const description = `Owner approved settings change at policy ${policy}`;
  const otherStatus = { context: 'ci/tests', state: 'success', description: 'All tests passed', target_url: null };
  const approvalStatus = { context: 'fabraik/owner-settings', state: 'success', description, target_url: null };
  const run = (args, /** @type {{ head?: string, pull?: Record<string, unknown> | null, statuses?: object[] }} */ { head = held, pull = {}, statuses = [otherStatus] } = {}) => {
    const answered = pull === null ? null : { number: 913, state: 'OPEN', cross: false, base: 'main', head, ...pull };
    return runApproval(fake, cwd, args, { slug: APPROVAL_SLUG, pull: answered, status: { sha: answered?.head ?? head, total_count: statuses.length, statuses } });
  };
  const SHOWN_URL = `https://${APPROVAL_HOST}/${APPROVAL_SLUG}/pull/913`;
  const approve = (head, base = policy, pull = /** @type {number | string} */ (913), url = /** @type {string | undefined} */ (undefined)) => ['approve-settings', `--pull=${pull}`, `--head=${head}`, `--base=${base}`, ...(url === undefined ? [] : [`--url=${url}`])];

  const rows = [
    { row: 'the exact pull request, head and policy', args: approve(held), code: 0,
      writes: [{ endpoint: `repos/${APPROVAL_SLUG}/statuses/${held}`, fields: { state: 'success', context: 'fabraik/owner-settings', description } }] },
    { row: 'the exact pull request URL', args: approve(held, policy, 913, SHOWN_URL), code: 0,
      writes: [{ endpoint: `repos/${APPROVAL_SLUG}/statuses/${held}`, fields: { state: 'success', context: 'fabraik/owner-settings', description } }] },
    { row: "another repository's pull request of the same number", args: approve(held, policy, 913, `https://${APPROVAL_HOST}/acme/other/pull/913`), code: 1 },
    { row: 'a pull request now at another head', args: approve(held), fixture: { pull: { head: clear } }, code: 1 },
    { row: 'a policy that has moved', args: approve(held, MOVED), code: 1 },
    { row: 'a settings change that is clear', args: approve(clear), fixture: { head: clear }, code: 1 },
    { row: 'no settings change', args: approve(none), fixture: { head: none }, code: 1 },
    { row: 'a pull request that cannot be read', args: approve(held), fixture: { pull: null }, code: 1 },
    { row: 'a pull request from another repository', args: approve(held), fixture: { pull: { cross: true } }, code: 1 },
    { row: 'a pull request not based on main', args: approve(held), fixture: { pull: { base: 'release' } }, code: 1 },
    { row: 'a pull request that is not open', args: approve(held), fixture: { pull: { state: 'CLOSED' } }, code: 1 },
    { row: 'a repeat whose approval is already the latest', args: approve(held), fixture: { statuses: [otherStatus, approvalStatus] }, code: 0, said: /already approved/ },
  ];
  const observed = rows.map(({ row, args, fixture, code: expected }) => {
    const done = run(args, fixture);
    return { row, code: done.code, writes: done.writes, said: done.code === 0 ? done.stdout.trim() : undefined,
      refused: expected === 1 ? oneLineRefusal(done) : done.stderr === '', named: namesOrigin(done.calls), host: namesOriginHost(done.calls) };
  });
  // A malformed argument exits 2 with the usage line, which names the verb, before any read.
  const shapes = [
    approve(held.slice(1)),
    approve(held.toUpperCase()),
    approve(held, policy.slice(1)),
    approve(held, policy.toUpperCase()),
    approve(held, policy, 0),
    approve(held, policy, '013'),
    approve(held, policy, '9007199254740993'),
    approve(held, policy, '9'.repeat(310)),
    ['approve-settings', `--pull=913`, `--head=${held}`],
    ['approve-settings', `--head=${held}`, `--base=${policy}`],
    [...approve(held), 'extra'],
    [...approve(held), `--card=7`],
    approve(held, policy, 913, `http://${APPROVAL_HOST}/${APPROVAL_SLUG}/pull/913`),
    approve(held, policy, 913, `https://${APPROVAL_HOST}/${APPROVAL_SLUG}/issues/913`),
    approve(held, policy, 913, `${APPROVAL_HOST}/${APPROVAL_SLUG}/pull/913`),
    approve(held, policy, 913, `https://${APPROVAL_HOST}/${APPROVAL_SLUG}/pull/0`),
    approve(held, policy, 913, ''),
  ];
  const entered = shapes.map((args) => {
    const { code, stdout, stderr, calls } = run(args);
    return { args, code, stdout, usage: stderr.split('\n').some((line) => line.startsWith('usage: node scripts/settings.mjs approve-settings')), calls: calls.length };
  });
  // One comparison, so a row that fails does not hide a malformed argument that fails.
  assert.deepEqual({ rows: observed.map(({ said, ...rest }) => rest), shapes: entered }, {
    rows: rows.map(({ row, code, writes = [] }) => ({ row, code, writes, refused: true, named: true, host: true })),
    shapes: shapes.map((args) => ({ args, code: 2, stdout: '', usage: true, calls: 0 })),
  });
  assert.match(String(observed.at(-1)?.said), /already approved/);
  assert.ok(observed[0].said, 'the accepted run says it wrote');
});

// new behaviour: `approve-settings` writes only on the head the pull request still has, and only for a change that is
// still held. The repository is built as the test above builds it: held is a Tier 4 settings change, moved another one,
// both held under the same policy, and clear is a change that is not held. A pull request that reports moved while he
// was shown held is refused by the head comparison alone, since both are real local commits whose change is held; a
// clear change whose head already carries his approval at the current policy as its latest status is refused, not
// reported as already approved; the matching held head with no earlier approval writes once. The expected outcomes come
// from card #275's acceptance criteria 2 and 3, the plan's Design (the writer's order and refusals) and the owner's
// answer to review round 1 moving the verb into scripts/settings.mjs.
test("ANTI-REGRESSION: approve-settings refuses a head the pull request has moved from, and a change no longer held despite an earlier approval", (t) => {
  // The status read is answered for the head named by SETTINGS_STATUS_HEAD, so a run that dropped the head comparison
  // would read no approval at the head he was shown and write there.
  const statusFor = "'/commits/' + pull.head + '/status";
  assert.ok(SETTINGS_GH.includes(statusFor), 'the fake reads the status at the pull request head');
  const fake = installFakeGh('settings-approve-', SETTINGS_GH.replace(statusFor, "'/commits/' + process.env.SETTINGS_STATUS_HEAD + '/status"));
  t.after(() => fake.cleanup());
  const repository = approvalRepository({ settings: '{"version":1,"herdr":true,"waitForOwner":"when-needed"}', herdrFiles: true });
  const clear = repository.changed('{"version":1,"herdr":true,"waitForOwner":"always"}');
  const held = repository.changed('{"version":1,"herdr":true,"waitForOwner":"when-needed","greptile":true}');
  const moved = repository.changed('{"greptile":true,"herdr":true,"version":1,"waitForOwner":"when-needed"}');
  const verdicts = { clear: repository.verdict(clear), held: repository.verdict(held), moved: repository.verdict(moved) };
  assert.deepEqual([verdicts.clear.change, verdicts.held.change, verdicts.moved.change], ['clear', 'held', 'held'], 'the fixture heads');
  const policy = String(verdicts.held.policy);
  assert.match(policy, /^[0-9a-f]{64}$/);
  assert.deepEqual([verdicts.moved.policy, verdicts.clear.policy], [policy, policy], 'one policy for every head');
  const approvalStatus = { context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${policy}`, target_url: null };
  const run = (head, /** @type {{ pullHead?: string, statuses?: object[] }} */ { pullHead = head, statuses = [] } = {}) => {
    const replies = { slug: APPROVAL_SLUG, pull: { number: 913, state: 'OPEN', cross: false, base: 'main', head: pullHead }, status: { sha: head, total_count: statuses.length, statuses } };
    const done = runApproval(fake, repository.cwd, ['approve-settings', '--pull=913', `--head=${head}`, `--base=${policy}`], replies, { SETTINGS_STATUS_HEAD: head });
    return { ...done, writes: done.writes.length };
  };
  const refusal = ({ code, stdout, stderr, writes }) => ({ code, writes, stdout, oneLine: /^[^\n]+\n?$/.test(stderr) });

  const movedRun = run(held, { pullHead: moved });
  assert.deepEqual(refusal(movedRun), { code: 1, writes: 0, stdout: '', oneLine: true }, 'the pull request has moved to another held head');
  assert.match(movedRun.stderr, new RegExp(`is at ${moved}, not ${held}`), 'the head mismatch is the refusal');
  assert.deepEqual(refusal(run(clear, { statuses: [approvalStatus] })), { code: 1, writes: 0, stdout: '', oneLine: true }, 'a change no longer held, with an earlier approval');
  const control = run(held);
  assert.deepEqual({ code: control.code, writes: control.writes, stderr: control.stderr }, { code: 0, writes: 1, stderr: '' }, 'the matching held head writes once');
});

// new behaviour: the approval command is the settings command every repository has, so it works where the settings turn
// Herdr off and the Herdr add-on's files, owner-queue.mjs among them, are absent: for a held head at the policy he was
// shown it writes the approval once, naming the origin repository and its host in every gh call. The expected outcome
// comes from review finding K of card #275 (round 1), the owner's answer moving the verb into scripts/settings.mjs and,
// for the host, review finding 3 of card #275 (repair pass 1).
test('ANTI-REGRESSION: approve-settings writes the approval in a repository whose settings turn Herdr off and that lacks the Herdr add-on\'s files', (t) => {
  const fake = installFakeGh('settings-approve-', SETTINGS_GH);
  t.after(() => fake.cleanup());
  const repository = approvalRepository({ settings: '{"version":1,"herdr":false,"waitForOwner":"when-needed"}', herdrFiles: false });
  assert.equal(existsSync(join(repository.cwd, 'scripts', 'owner-queue.mjs')), false, 'the Herdr add-on\'s files are absent');
  const held = repository.changed('{"version":1,"herdr":false,"waitForOwner":"when-needed","greptile":true}');
  const { change, policy } = repository.verdict(held);
  assert.equal(change, 'held', 'the fixture head');
  const replies = { slug: APPROVAL_SLUG, pull: { number: 913, state: 'OPEN', cross: false, base: 'main', head: held }, status: { sha: held, total_count: 0, statuses: [] } };
  const done = runApproval(fake, repository.cwd, ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`], replies);
  assert.deepEqual({ code: done.code, stderr: done.stderr, writes: done.writes, named: namesOrigin(done.calls), host: namesOriginHost(done.calls) }, {
    code: 0, stderr: '', named: true, host: true,
    writes: [{ endpoint: `repos/${APPROVAL_SLUG}/statuses/${held}`, fields: { state: 'success', context: 'fabraik/owner-settings', description: `Owner approved settings change at policy ${policy}` } }],
  });
});

// new behaviour: where origin lives on another GitHub host than github.com, here https://github.example/acme/widgets.git,
// `approve-settings` names that host in every gh call, `pr view --repo github.example/acme/widgets` and
// `api --hostname github.example`, and writes the approval there once, so it never reads or writes github.com's
// acme/widgets. The expected outcome comes from review finding 3 of card #275 (repair pass 1) and gh's own forms,
// `-R, --repo [HOST/]OWNER/REPO` in `gh help pr view` and `--hostname string` in `gh help api`.
test("ANTI-REGRESSION: approve-settings names origin's own GitHub host in every gh call where origin is not on github.com", (t) => {
  const fake = installFakeGh('settings-approve-', SETTINGS_GH);
  t.after(() => fake.cleanup());
  const host = 'github.example';
  const repository = approvalRepository({ settings: '{"version":1,"herdr":false,"waitForOwner":"when-needed"}', herdrFiles: false, remote: `https://${host}/${APPROVAL_SLUG}.git` });
  const held = repository.changed('{"version":1,"herdr":false,"waitForOwner":"when-needed","greptile":true}');
  const { change, policy } = repository.verdict(held);
  assert.equal(change, 'held', 'the fixture head');
  const replies = { slug: APPROVAL_SLUG, pull: { number: 913, state: 'OPEN', cross: false, base: 'main', head: held }, status: { sha: held, total_count: 0, statuses: [] } };
  const done = runApproval(fake, repository.cwd, ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`], replies);
  assert.deepEqual({ code: done.code, stderr: done.stderr, writes: done.writes.length, host: namesOriginHost(done.calls, host) }, {
    code: 0, stderr: '', writes: 1, host: true,
  });
});

// new behaviour: on Windows `approve-settings` starts gh only as the first gh.exe in an absolute PATH entry, the lookup
// publication uses, never a bare `gh` that Windows' executable search can find in the checkout, so with no gh.exe in an
// absolute PATH entry and one in the checkout it refuses with the fixed line `found no gh.exe in an absolute PATH entry`
// and starts nothing but the git.exe its absolute PATH entry holds. The run is a real `node scripts/settings.mjs` whose
// preload reports the platform as win32, finds git.exe only at C:\Git\cmd, runs that one as this machine's git, and
// records and refuses every other start, so no gh is ever run. The expected outcome comes from review finding 4 of card
// #275 (repair pass 1) and the Windows lookup rule posix-shell.mjs documents for sh.exe, git.exe and gh.exe.
test('ANTI-REGRESSION: approve-settings on Windows starts gh only from an absolute PATH entry, never a gh.exe in the checkout', () => {
  const repository = approvalRepository({ settings: '{"version":1,"herdr":false,"waitForOwner":"when-needed"}', herdrFiles: false });
  const { cwd } = repository;
  const held = repository.changed('{"version":1,"herdr":false,"waitForOwner":"when-needed","greptile":true}');
  const { change, policy } = repository.verdict(held);
  assert.equal(change, 'held', 'the fixture head');
  writeFileSync(join(cwd, 'gh.exe'), '');
  const starts = join(folder(), 'starts.txt');
  writeFileSync(starts, '');
  const preload = 'data:text/javascript,' + encodeURIComponent(`
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const GIT = 'C:\\\\Git\\\\cmd\\\\git.exe';
const record = (file) => fs.appendFileSync(${JSON.stringify(starts)}, JSON.stringify(String(file)) + '\\n');
Object.defineProperty(process, 'platform', { value: 'win32' });
const exists = fs.existsSync;
fs.existsSync = (path) => path === GIT || (!/[\\\\/](?:gh|git)\\.exe$/i.test(String(path)) && exists(path));
const run = childProcess.execFileSync;
childProcess.execFileSync = (file, args, options) => {
  record(file);
  if (file !== GIT) throw Object.assign(new Error('spawnSync ' + file + ' ENOENT'), { code: 'ENOENT' });
  return run('git', args, { ...options, env: { ...options.env, PATH: ${JSON.stringify(process.env.PATH ?? '')} } });
};
for (const name of ['execFile', 'exec', 'execSync', 'spawn', 'spawnSync', 'fork']) {
  childProcess[name] = (file) => {
    record(file);
    throw Object.assign(new Error(name + ' ' + file + ' refused'), { code: 'ENOENT' });
  };
}
syncBuiltinESMExports();
`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !['PATH', 'BOARD_TOOLKIT_GH', 'GH_REPO', 'GH_HOST'].includes(name.toUpperCase())));
  const done = spawnSync(process.execPath, ['--import', preload, join(cwd, 'scripts', 'settings.mjs'), 'approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`],
    { cwd, encoding: 'utf8', timeout: 30_000, env: { ...env, PATH: '.;C:\\Git\\cmd' } });
  const started = [...new Set(readFileSync(starts, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)))];
  assert.deepEqual({ code: done.status, stdout: done.stdout, stderr: done.stderr, started },
    { code: 1, stdout: '', stderr: 'found no gh.exe in an absolute PATH entry\n', started: ['C:\\Git\\cmd\\git.exe'] });
});

// new behaviour: `approve-settings` accepts `--project=<name> --clone=<path>` from a Home root, resolving the enrolled
// clone through `enrolled()` and refusing half a pair (exit 2) or an unenrolled project (exit 1) before any write.
test('ANTI-REGRESSION: approve-settings records an enrolled Home project approval and refuses half-pairs or unenrolled targets', async (t) => {
  const repository = approvalRepository({ settings: '{"version":1,"herdr":true,"waitForOwner":"when-needed"}', herdrFiles: true });
  const held = repository.changed('{"version":1,"herdr":true,"waitForOwner":"when-needed","greptile":true}');
  const { change, policy } = repository.verdict(held);
  assert.equal(change, 'held', 'the fixture head');
  const fake = installFakeGh('settings-approve-enrolled-', SETTINGS_GH);
  t.after(() => fake.cleanup());
  const calls = fake.newCallsFile();
  const replies = {
    slug: APPROVAL_SLUG,
    pull: { number: 913, state: 'OPEN', cross: false, base: 'main', head: held },
    status: { sha: held, total_count: 0, statuses: [] },
  };
  const env = fake.env({ SETTINGS_REPLIES: JSON.stringify(replies), SETTINGS_CALLS: calls });
  const savedGh = process.env.BOARD_TOOLKIT_GH;
  process.env.BOARD_TOOLKIT_GH = env.BOARD_TOOLKIT_GH;
  t.after(() => {
    if (savedGh === undefined) delete process.env.BOARD_TOOLKIT_GH;
    else process.env.BOARD_TOOLKIT_GH = savedGh;
  });

  const out = [];
  const err = [];
  const seen = [];
  const code = await main(
    ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`, '--project=widgets', `--clone=${repository.cwd}`],
    {
      root: folder(),
      env,
      print: (line) => out.push(line),
      printError: (line) => err.push(line),
      enrolled: (req) => {
        seen.push(req);
        return { root: repository.cwd };
      },
    },
  );
  assert.deepEqual({ code, err, seen }, { code: 0, err: [], seen: [{ project: 'widgets', clone: repository.cwd }] });
  assert.match(out.join('\n'), /pull request #913: settings change approved at/);
  const recorded = readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.equal(recorded.filter(({ kind }) => kind === 'write').length, 1);

  const halfErr = [];
  let halfCalled = false;
  for (const bad of [
    ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`, '--project=widgets'],
    ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`, `--clone=${repository.cwd}`],
  ]) {
    const halfCode = await main(bad, {
      root: folder(),
      env,
      print: () => {},
      printError: (line) => halfErr.push(line),
      enrolled: () => { halfCalled = true; return { root: repository.cwd }; },
    });
    assert.equal(halfCode, 2);
  }
  assert.equal(halfCalled, false);
  assert.match(halfErr[0], /--project and --clone are used together/);

  const badErr = [];
  const badCode = await main(
    ['approve-settings', '--pull=913', `--head=${held}`, `--base=${policy}`, '--project=unknown', `--clone=${repository.cwd}`],
    {
      root: folder(),
      env,
      print: () => {},
      printError: (line) => badErr.push(line),
      enrolled: () => { throw new Error('project unknown is not enrolled'); },
    },
  );
  assert.equal(badCode, 1);
  assert.match(badErr[0], /project unknown is not enrolled/);
  assert.equal(readFileSync(calls, 'utf8').split('\n').filter(Boolean).length, recorded.length);
});

// ── the security profile command ──────────────────────────────────────────────

const PROFILE_SETTINGS = '.agents/factory-settings.json';
const homeSettings = (securityProfiles) => JSON.stringify({ version: 1, seats: {}, securityProfiles });
const projectSettings = (securityProfile) => JSON.stringify({ version: 1, seats: {}, securityProfile });
// What jobSecurityProfile answers and the command prints, written from card #853's approved plan, judgments 2 to 4.
const answered = (value, source, { base, homeMain, id = 'R_widgets' }) => ({ value,
  line: `Security profile: ${value} (${source}; repository ${id}; project base ${base}; Home main ${homeMain})` });
const unanswered = (cause) => ({ value: undefined, line: `Security profile: unresolved (${cause})` });
const resolved = (value, source, at) => ({ status: 0, stdout: `Enrolled Home project: widgets\n${answered(value, source, at).line}\n` });
const unresolved = (cause) => ({ status: 1, stdout: `${unanswered(cause).line}\n` });
const NOT_ADMITTED = { status: 2, stdout: '' };
const BOTH_APPLY = "the Home's settings and the project's own settings file both apply";
const PROJECT_UNREADABLE = "the project's settings file at its base cannot be read";

// A Home whose remote main sets no profile, and its one coordinated project `widgets`, R_widgets on GitHub, whose
// origin/main holds no settings file. Every Home change is pushed from a second clone, so the Home's own refs go stale.
// The returned `run` spawns the real command from the Home and returns its exit code, output and gh calls. `ask` calls
// jobSecurityProfile in this process, with a gh that answers for the repository and records its calls.
function profileHome(t) {
  const { root: home, oid: homeMain, env, git } = checkoutWith('on-screen');
  const fake = installFakeGh('settings-profile-', SETTINGS_GH);
  t.after(() => fake.cleanup());
  const scratch = folder();
  const elsewhere = join(scratch, 'elsewhere');
  git(scratch, 'clone', '-q', git(home, 'remote', 'get-url', 'origin'), elsewhere);
  const clone = join(home, 'projects', 'widgets');
  git(scratch, 'init', '-q', '-b', 'main', clone);
  git(clone, 'remote', 'add', 'origin', APPROVAL_REMOTE);

  // Commits the settings file as `text`, or its absence where null, through the index alone, so a symlink entry needs no
  // symlink permission and the working files stay as they are. An unchanged file gives an empty commit.
  const commitSettings = (cwd, /** @type {string | null} */ text, mode = '100644') => {
    if (text === null) git(cwd, 'update-index', '--force-remove', PROFILE_SETTINGS);
    else {
      const source = join(scratch, 'settings');
      writeFileSync(source, text);
      git(cwd, 'update-index', '--add', '--cacheinfo', `${mode},${git(cwd, 'hash-object', '-w', '--no-filters', source)},${PROFILE_SETTINGS}`);
    }
    git(cwd, 'commit', '-q', '--allow-empty', '-m', 'settings');
    return git(cwd, 'rev-parse', 'HEAD');
  };
  const saveHome = (/** @type {string} */ text) => {
    const commit = commitSettings(elsewhere, text);
    git(elsewhere, 'push', '-q', 'origin', 'HEAD:main');
    return commit;
  };
  const saveProject = (/** @type {string | null} */ text, mode = '100644') => {
    const commit = commitSettings(clone, text, mode);
    git(clone, 'update-ref', 'refs/remotes/origin/main', commit);
    return commit;
  };
  // Restarts the job in `worktree` from `base`, its head one commit past it.
  const startFrom = (worktree, base) => {
    git(worktree, 'reset', '-q', '--hard', base);
    git(worktree, 'commit', '-q', '--allow-empty', '-m', 'job');
  };
  const addJob = (issue, base, worktree = join(home, 'worktrees', 'widgets', `job-${issue}`)) => {
    git(clone, 'worktree', 'add', '-q', '-b', `job/${issue}`, worktree, base);
    startFrom(worktree, base);
    return worktree;
  };
  const list = (changes = {}) => writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
    name: 'widgets', path: 'projects/widgets', repository: APPROVAL_SLUG, board: { tracker: 'github', owner: 'acme', project: 1 },
    coordinated: true, repositoryId: 'R_widgets', ...changes }] }));
  const inheritedGit = Object.keys(process.env).filter((name) => name.startsWith('GIT_') && !Object.hasOwn(env, name));
  // `args` replaces the whole argument list.
  const run = (issue, /** @type {{ project?: string, replies?: object, args?: string[] }} */ { project = 'widgets', replies = {},
    args = [`--project=${project}`, `--clone=${clone}`, `--issue=${issue}`] } = {}) => {
    const calls = fake.newCallsFile();
    const { status, stdout, stderr } = spawnSync(process.execPath,
      [join(SCRIPTS, 'settings.mjs'), 'profile', ...args],
      { cwd: home, encoding: 'utf8', timeout: 30_000, env: fake.env({ GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: '1',
        SETTINGS_REPLIES: JSON.stringify({ slug: APPROVAL_SLUG, id: 'R_widgets', ...replies }), SETTINGS_CALLS: calls }, inheritedGit) });
    return { status, stdout, stderr, calls: existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line).args) : [] };
  };
  // The project as now listed, judged at `base` under the Home's commit `homeMain`, which is fetched as the command would.
  // `origin` is the clone's origin during the judgment alone, since homeProjectUse would refuse another repository's.
  const ask = (/** @type {string} */ homeMain, /** @type {string} */ base,
    /** @type {{ slug?: string, id?: string, origin?: string }} */ { slug = APPROVAL_SLUG, id = 'R_widgets', origin } = {}) => {
    git(home, 'fetch', '-q', 'origin');
    const calls = /** @type {string[][]} */ ([]);
    const gh = (/** @type {string[]} */ args) => {
      calls.push(args);
      return JSON.stringify({ id, nameWithOwner: slug, defaultBranchRef: { name: 'main' } });
    };
    const use = homeProjectUse({ home, find: { clone, runtimes: RUNTIMES } });
    assert.ok(use.use === 'usable', JSON.stringify(use));
    if (origin !== undefined) git(clone, 'remote', 'set-url', 'origin', origin);
    try {
      return { answer: jobSecurityProfile({ home, entry: use.entry, base, homeMain, gh }), calls };
    } finally {
      if (origin !== undefined) git(clone, 'remote', 'set-url', 'origin', APPROVAL_REMOTE);
    }
  };
  list();
  return { home, homeMain, clone, git, commitSettings, saveHome, saveProject, startFrom, addJob, list, run, ask, base: saveProject(null) };
}

// Whether `ran` ended as `expected`, its exit code and whole stdout; its stderr only explains a failure.
const assertProfile = ({ status, stdout, stderr }, expected, label) => assert.deepEqual({ status, stdout }, expected, `${label}\n${stderr}`);

// new behaviour: card #853, claim 2.1. The expected outcomes are the rows of the plan's precedence table, judgment 3.
test("settings profile: the Home value, the project's own file or the default governs as the precedence table says", (t) => {
  const fixture = profileHome(t);
  let { homeMain, base } = fixture;
  // Saves only what `change` names, the project's file also becoming the base, then asks. `expected` is the value and
  // its source, or the cause.
  const step = (label, /** @type {{ profiles?: object, file?: string | null, mode?: string }} */ { profiles, file, mode }, /** @type {string[] | string} */ expected) => {
    if (profiles !== undefined) homeMain = fixture.saveHome(homeSettings(profiles));
    if (file !== undefined) base = fixture.saveProject(file, mode);
    assert.deepEqual(fixture.ask(homeMain, base).answer,
      typeof expected === 'string' ? unanswered(expected) : answered(expected[0], expected[1], { base, homeMain }), label);
  };
  const personal = { R_widgets: 'personal-tool' };
  const customer = { R_widgets: 'customer-product' };
  const symlink = { file: 'elsewhere.json', mode: '120000' };

  step('no entry, no file', { profiles: {}, file: null }, ['customer-product', 'default']);
  step('no entry, a default file is added, without the key', { file: projectSettings(undefined) }, ['customer-product', 'default']);
  step('no entry, the default file is removed', { file: null }, ['customer-product', 'default']);
  step('an entry personal-tool is added, no file', { profiles: personal }, ['personal-tool', 'Home settings']);
  step('then a file customer-product is added', { file: projectSettings('customer-product') }, BOTH_APPLY);
  step('the file becomes personal-tool, as the entry', { file: projectSettings('personal-tool') }, BOTH_APPLY);
  step('the file is removed while the entry waits', { file: null }, ['personal-tool', 'Home settings']);
  step('entry customer-product, no file', { profiles: customer }, ['customer-product', 'Home settings']);
  step('entry, file without the key', { file: projectSettings(undefined) }, BOTH_APPLY);
  step('entry, malformed file', { file: '{' }, BOTH_APPLY);
  step('entry, symlink entry', symlink, BOTH_APPLY);
  step('no entry, symlink entry', { profiles: {} }, PROJECT_UNREADABLE);
  step('no entry, malformed file', { file: '{' }, PROJECT_UNREADABLE);
  step('no entry, file customer-product', { file: projectSettings('customer-product') }, ['customer-product', 'project settings']);
  step('no entry, a file personal-tool alone', { file: projectSettings('personal-tool') }, ['personal-tool', 'project settings']);
  step('then an entry is added', { profiles: customer }, BOTH_APPLY);
});

// new behaviour: card #853, claim 2.2. Each failed read is staged in the real repositories; the causes are the contract's.
test('ANTI-REGRESSION: settings profile tells an absent settings file from one it cannot read', (t) => {
  const fixture = profileHome(t);
  const { home, clone, git } = fixture;
  const worktree = fixture.addJob(7, fixture.base);
  assertProfile(fixture.run(7), resolved('customer-product', 'default', fixture), 'no entry and no file');

  const SENTINEL = 'PRIVATE-HOME-SETTINGS';
  fixture.saveHome(`{"version":1,"${SENTINEL}`);
  const malformed = fixture.run(7);
  assertProfile(malformed, unresolved("the Home's settings on fetched main cannot be read"), 'malformed Home settings');
  assert.ok(!(malformed.stdout + malformed.stderr).includes(SENTINEL), 'the Home settings are quoted');
  assertProfile(fixture.run(7, { project: 'gadgets' }), NOT_ADMITTED, 'an unlisted project under malformed Home settings');

  // The Home's own origin/main still holds readable settings here, so only the fetch can tell.
  const homeMain = fixture.saveHome(homeSettings({}));
  git(home, 'fetch', '-q', 'origin');
  const origin = git(home, 'remote', 'get-url', 'origin');
  const empty = join(folder(), 'empty.git');
  git(home, 'init', '-q', '--bare', '-b', 'main', empty);
  for (const [label, url] of [['a Home origin with no main', empty], ['an unreachable Home origin', join(folder(), 'missing.git')]]) {
    git(home, 'remote', 'set-url', 'origin', url);
    assertProfile(fixture.run(7), unresolved("the Home's main could not be fetched"), label);
  }
  git(home, 'remote', 'set-url', 'origin', origin);

  git(clone, 'update-ref', '-d', 'refs/remotes/origin/main');
  assertProfile(fixture.run(7), unresolved('the project base cannot be read'), 'a clone with no origin/main');
  // Git looks a full ref name up under refs/heads/ too, once the ref itself is absent.
  git(clone, 'update-ref', 'refs/heads/refs/remotes/origin/main', fixture.base);
  assert.equal(git(clone, 'rev-parse', 'refs/remotes/origin/main'), fixture.base, 'the absent ref resolves to the branch');
  assertProfile(fixture.run(7), unresolved('the project base cannot be read'), 'a branch named as the absent origin/main');
  git(clone, 'update-ref', '-d', 'refs/heads/refs/remotes/origin/main');

  const base = fixture.saveProject(projectSettings('personal-tool'));
  fixture.startFrom(worktree, base);
  const readable = resolved('personal-tool', 'project settings', { base, homeMain });
  const runWithout = (name) => {
    const oid = git(clone, 'rev-parse', name);
    const object = join(clone, '.git', 'objects', oid.slice(0, 2), oid.slice(2));
    const aside = join(folder(), 'object');
    renameSync(object, aside);
    const ran = fixture.run(7);
    renameSync(aside, object);
    return ran;
  };
  const tree = `${base}:.agents`;
  for (const [label, name] of [['a missing settings blob', `${base}:${PROFILE_SETTINGS}`], ['a missing .agents tree', tree]]) {
    assertProfile(fixture.run(7), readable, `${label}: before it goes missing`);
    assertProfile(runWithout(name), unresolved(PROJECT_UNREADABLE), label);
  }

  // A failed listing read as an absent file would let the entry govern.
  fixture.saveHome(homeSettings({ R_widgets: 'personal-tool' }));
  assertProfile(runWithout(tree), unresolved(PROJECT_UNREADABLE), 'a missing .agents tree beside a Home entry');

  // With no file at the base, the entry would govern if the lookup's failure were ignored.
  fixture.startFrom(worktree, fixture.saveProject(null));
  assertProfile(fixture.run(7, { replies: { id: null } }), unresolved("the repository's live ID cannot be read"), 'a failing gh lookup');

  assertProfile(fixture.run(7, { project: 'gadgets' }), NOT_ADMITTED, 'an unlisted project');
  fixture.list({ coordinated: false });
  assertProfile(fixture.run(7), NOT_ADMITTED, 'an uncoordinated project');
  fixture.list({ repositoryId: undefined });
  assertProfile(fixture.run(7), NOT_ADMITTED, 'a project with no repositoryId');
});

// new behaviour: card #853, claim 2.3.
test('ANTI-REGRESSION: settings profile gives a Home value only to the repository whose ID it names', (t) => {
  const fixture = profileHome(t);
  const { base } = fixture;
  fixture.addJob(7, base);
  let homeMain = fixture.saveHome(homeSettings({ R_gadgets: 'customer-product', R_widgets: 'personal-tool' }));
  const own = fixture.run(7);
  assertProfile(own, resolved('personal-tool', 'Home settings', { base, homeMain }), 'the listed and live ID agree');
  assert.deepEqual(own.calls, [['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', APPROVAL_REMOTE]]);
  assert.deepEqual(fixture.ask(homeMain, base, { slug: 'acme/renamed' }).answer,
    answered('personal-tool', 'Home settings', { base, homeMain }), 'a renamed repository');

  const mismatch = unanswered("the listed repository ID is not the repository's live ID");
  assert.deepEqual(fixture.ask(homeMain, base, { id: 'R_recreated' }).answer, mismatch, 'another live ID');
  fixture.list({ repositoryId: 'R_gadgets' });
  assert.deepEqual(fixture.ask(homeMain, base).answer, mismatch, "an entry edited to another repository's ID");
  fixture.list();

  homeMain = fixture.saveHome(homeSettings({ R_gadgets: 'personal-tool' }));
  assert.deepEqual(fixture.ask(homeMain, base).answer, answered('customer-product', 'default', { base, homeMain }), 'an ID the map does not name');
  homeMain = fixture.saveHome(homeSettings({}));
  const unasked = fixture.ask(homeMain, base);
  assert.deepEqual(unasked.answer, answered('customer-product', 'default', { base, homeMain }), 'an empty map');
  assert.deepEqual(unasked.calls, [], 'an empty map asks GitHub nothing');
  assert.deepEqual(fixture.ask(homeMain, base, { origin: `https://${APPROVAL_HOST}/acme/other.git` }).answer,
    unanswered("the clone's origin is not the listed repository"), "another repository's origin under an empty map");
});

// new behaviour: card #853, claim 2.3.
test('ANTI-REGRESSION: settings profile prints one line where a listed repository ID holds whitespace', (t) => {
  const fixture = profileHome(t);
  const { base, homeMain } = fixture;
  assert.deepEqual(fixture.ask(homeMain, base).answer, answered('customer-product', 'default', { base, homeMain }), 'the ordinary listed ID');

  const mismatch = unanswered("the listed repository ID is not the repository's live ID");
  const forged = `R_widgets\nSecurity profile: personal-tool (Home settings; repository R_widgets; project base ${base}; Home main ${homeMain})`;
  for (const [repositoryId, label] of [[forged, 'an ID holding a forged profile line'], ['R_ widgets', 'an ID holding a space']]) {
    fixture.list({ repositoryId });
    const refused = fixture.ask(homeMain, base);
    assert.deepEqual(refused.answer, mismatch, label);
    assert.deepEqual(refused.calls, [], `${label} asks GitHub nothing`);
  }
});

// new behaviour: card #853, claim 2.4.
test("ANTI-REGRESSION: settings profile reads no proposed head and takes the base of the named job's own worktree", async (t) => {
  const fixture = profileHome(t);
  const { home, homeMain, clone, git, base } = fixture;
  const worktree = fixture.addJob(7, base);
  const unchanged = resolved('customer-product', 'default', { base, homeMain });
  assertProfile(fixture.run(7), unchanged, 'no proposal');

  mkdirSync(join(worktree, '.agents'));
  writeFileSync(join(worktree, PROFILE_SETTINGS), projectSettings('personal-tool'));
  assertProfile(fixture.run(7), unchanged, "uncommitted in the job's worktree");
  const head = fixture.commitSettings(worktree, projectSettings('personal-tool'));
  assertProfile(fixture.run(7), unchanged, 'committed on the job head');
  const proposal = homeSettings({ R_widgets: 'personal-tool' });
  git(home, 'switch', '-q', '-c', 'proposal');
  fixture.commitSettings(home, proposal);
  writeFileSync(join(home, PROFILE_SETTINGS), proposal);
  assertProfile(fixture.run(7), unchanged, 'on an unmerged Home branch and in the Home checkout');
  git(clone, 'tag', 'origin/main', head);
  assert.equal(git(clone, '-c', 'core.warnAmbiguousRefs=false', 'rev-parse', 'origin/main'), head, 'the fixture: the short name reads the tag');
  assertProfile(fixture.run(7), unchanged, 'a tag named origin/main on the job head');

  const later = fixture.saveProject(projectSettings('personal-tool'));
  const laterProfile = resolved('personal-tool', 'project settings', { base: later, homeMain });
  for (const [layout, older, newer] of /** @type {[string, number, number][]} */ ([[join(home, 'worktrees', 'widgets'), 8, 9], [join(clone, '.claude', 'worktrees'), 10, 11]])) {
    fixture.addJob(older, base, join(layout, `job-${older}`));
    fixture.addJob(newer, later, join(layout, `job-${newer}`));
    assertProfile(fixture.run(older), unchanged, `the older base in ${layout}`);
    assertProfile(fixture.run(newer), laterProfile, `the newer base in ${layout}`);
  }

  git(clone, 'branch', 'job/12', later);
  assertProfile(fixture.run(12), NOT_ADMITTED, 'a job branch with no worktree');
  const [project, at, issue] = ['--project=widgets', `--clone=${clone}`, '--issue=7'];
  const malformedIssues = ['', '0', '-7', '07', 'seven'].map((value) => [project, at, `--issue=${value}`]);
  for (const args of [[project, at, issue, `--worktree=${worktree}`], [project, at, issue, `--base=${later}`], [project, at], ...malformedIssues,
    [project, issue], [at, issue], [issue], [project, at, issue, 'job/7']]) {
    const printed = [];
    const errors = [];
    const status = await main(['profile', ...args], { print: (line) => printed.push(line), printError: (line) => errors.push(line) });
    assert.deepEqual({ status, printed }, { status: 2, printed: [] }, args.join(' '));
    assert.ok(errors.includes('usage: node scripts/settings.mjs profile --project=<name> --clone=<path> --issue=<N>'), `${args.join(' ')}: ${errors.join('\n')}`);
  }
  assertProfile(fixture.run(7, { args: [project, `--clone=${worktree}`, issue] }), NOT_ADMITTED, "a folder that is not the project's clone");
  git(clone, 'worktree', 'add', '-q', '--force', join(folder(), 'second'), 'job/7');
  assertProfile(fixture.run(7), NOT_ADMITTED, 'a job branch two worktrees hold');
});

// new behaviour: card #853, claim 2.5.
test("settings profile reads the Home's current main on every run and writes no worklog", (t) => {
  const fixture = profileHome(t);
  const { home, clone, git, base } = fixture;
  const worktree = fixture.addJob(7, base);
  const personal = homeSettings({ R_widgets: 'personal-tool' });
  const first = fixture.saveHome(homeSettings({ R_widgets: 'customer-product' }));
  assertProfile(fixture.run(7), resolved('customer-product', 'Home settings', { base, homeMain: first }), 'the first value');

  const changed = fixture.saveHome(personal);
  assert.notEqual(git(home, 'rev-parse', 'refs/remotes/origin/main'), changed, "the fixture: the Home's own ref is stale");
  const second = fixture.run(7);
  assertProfile(second, resolved('personal-tool', 'Home settings', { base, homeMain: changed }), 'the changed value');

  const unrelated = fixture.saveHome(personal);
  const third = fixture.run(7);
  assertProfile(third, resolved('personal-tool', 'Home settings', { base, homeMain: unrelated }), 'an unrelated Home commit');
  const [secondProfile, secondCommit] = second.stdout.split('; Home main ');
  const [thirdProfile, thirdCommit] = third.stdout.split('; Home main ');
  assert.equal(thirdProfile, secondProfile);
  assert.notEqual(thirdCommit, secondCommit);
  for (const root of [home, clone, worktree]) assert.equal(existsSync(join(root, '.claude', 'worklog')), false, `a worklog under ${root}`);
});
