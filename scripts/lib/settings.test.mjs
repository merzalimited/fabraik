// settings.test.mjs — the cap writer and the cap parser of settings-state.mjs, and the cap command scripts/settings.mjs.
// Refusal texts and file bytes are written out by hand from the card and the plan, never taken from the module.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, constants, cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isHerdrPath } from './runtimes.mjs';
import * as settingsState from './settings-state.mjs';
import { main } from '../settings.mjs';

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
// a push gate and pre-push hook that admit every push, with its own committer, so a save can land on it.
function checkoutWith(waitForOwner) {
  const base = folder();
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeFileSync(join(base, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@test.dev\n[commit]\n\tgpgsign = false\n');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const origin = join(base, 'origin.git');
  const root = join(base, 'clone');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'init', '-q', '-b', 'main', root);
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, waitForOwner }));
  writeFileSync(join(root, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical: 'example/workflow', entries: [] }));
  const gates = [join('scripts', 'gates', 'pre-push-main'), join('.githooks', 'pre-push')];
  for (const gate of gates) {
    mkdirSync(dirname(join(root, gate)), { recursive: true });
    writeFileSync(join(root, gate), '#!/bin/sh\nexit 0\n');
  }
  git(root, 'add', '-A');
  git(root, 'update-index', '--chmod=+x', ...gates);
  git(root, 'commit', '-q', '-m', 'main');
  // The save commits from the process's own environment, so the checkout carries the committer itself.
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@test.dev'], ['commit.gpgsign', 'false']]) git(root, 'config', key, value);
  git(root, 'remote', 'add', 'origin', origin);
  git(root, 'push', '-q', 'origin', 'HEAD:main');
  return { root, oid: git(root, 'rev-parse', 'HEAD'), env };
}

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
