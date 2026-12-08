// settings.test.mjs — the cap writer and the cap parser of settings-state.mjs.
// Refusal texts and file bytes are written out by hand from the card and the plan, never taken from the module.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, constants, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as settingsStateModule from './settings-state.mjs';

const sandbox = mkdtempSync(join(tmpdir(), 'settings-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));
const folder = () => mkdtempSync(join(sandbox, 'dir-'));
const WINDOWS = process.platform === 'win32';
// Typed loosely so the file type-checks before the writer and the parser exist.
const settingsState = /** @type {any} */ (settingsStateModule); // any because the writer and the parser do not exist yet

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
});
