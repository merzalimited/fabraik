import { spawnSync } from 'node:child_process';
import childProcess from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { gitEnvironment } from './factory-sync.mjs';
import * as pin from './workflow-pin.mjs';

const env = { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' };
const OFF_LINUX = process.platform === 'linux' ? undefined : `the suite builds its fixtures with POSIX execute bits and symbolic links, so it runs on Linux only, not ${process.platform}`;

const run = (cwd, args, options) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.safecrlf=false', ...args], { cwd, env, ...options });
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout;
};
const git = (cwd, ...args) => run(cwd, args, { encoding: 'utf8' }).trim();
// Git's output as a Buffer, never decoded; without an encoding spawnSync returns a Buffer, which its typings cannot see here.
const runBytes = (cwd, args) => /** @type {Buffer} */ (/** @type {unknown} */ (run(cwd, args, {})));
// A blob's literal bytes as a Buffer, never decoded.
const blob = (cwd, id) => runBytes(cwd, ['cat-file', 'blob', id]);

// Stages one index entry with exactly these bytes and mode, so no filter, checkout or file system shapes the object.
const stage = (cwd, path, mode, content) => {
  const id = run(cwd, ['hash-object', '-w', '--no-filters', '--stdin'], { encoding: 'utf8', input: content }).trim();
  git(cwd, 'update-index', '--add', '--cacheinfo', `${mode},${id},${path}`);
};

// The oracle is git's own ancestry relation, never the module under test.
const onOriginMain = (cwd) => spawnSync('git', ['merge-base', '--is-ancestor', 'main', 'origin/main'], { cwd, env }).status === 0;

const commit = (cwd, name) => {
  writeFileSync(join(cwd, name), `${name}\n`);
  git(cwd, 'add', name);
  git(cwd, 'commit', '-m', name);
};

// A bare origin and a clone whose main is pushed and fetched; the real path so a message naming it matches.
const repository = (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-pin-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const origin = join(base, 'origin.git');
  const clone = join(base, 'clone');
  git(base, 'init', '--bare', '-b', 'main', origin);
  git(base, 'init', '-b', 'main', clone);
  git(clone, 'remote', 'add', 'origin', origin);
  commit(clone, 'first');
  git(clone, 'push', 'origin', 'main');
  git(clone, 'fetch', 'origin');
  return clone;
};

// A commit holding bytes a text read or a checkout would change, and a replace object standing in for it with other
// content.
const literalCommit = (cwd) => {
  stage(cwd, 'binary.bin', '100644', Buffer.from([0x00, 0xff, 0xfe, 0x0a, 0xc3, 0x28, 0x00, 0x80]));
  stage(cwd, '.gitattributes', '100644', 'crlf.txt eol=crlf\n');
  stage(cwd, 'crlf.txt', '100644', 'one\ntwo\n');
  stage(cwd, 'run.sh', '100755', '#!/bin/sh\necho run\n');
  stage(cwd, 'link', '120000', 'run.sh');
  git(cwd, 'commit', '-m', 'literal');
  const literal = git(cwd, 'rev-parse', 'HEAD');
  stage(cwd, 'binary.bin', '100644', 'REPLACEMENT\n');
  stage(cwd, 'replaced.txt', '100644', 'REPLACEMENT\n');
  const replacement = git(cwd, 'commit-tree', git(cwd, 'write-tree'), '-p', literal, '-m', 'replacement');
  git(cwd, 'replace', literal, replacement);
  return literal;
};

// The literal tree as git's own object store lists it, ignoring replace objects.
const literalTree = (cwd, id) => git(cwd, 'ls-tree', '-r', '-z', id).split('\0').filter(Boolean).map((line) => {
  const [meta, path] = line.split('\t');
  const [mode, , object] = meta.split(' ');
  return { mode, object, path };
});

// One entry of the literal tree, which the fixture always holds.
const entryOf = (tree, path) => {
  const entry = tree.find((candidate) => candidate.path === path);
  assert.ok(entry, `${path} is in the literal tree`);
  return entry;
};

const writtenPaths = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory())
  .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();

test('workflow pin: selects only an ancestor of origin/main', (t) => {
  const cwd = repository(t);
  assert.equal(onOriginMain(cwd), true);
  assert.equal(pin.selectWorkflowVersion({ cwd }), git(cwd, 'rev-parse', 'refs/heads/main'));
  assert.match(pin.selectWorkflowVersion({ cwd }), /^[0-9a-f]{40}$/);

  commit(cwd, 'second');
  git(cwd, 'push', 'origin', 'main');
  git(cwd, 'fetch', 'origin');
  git(cwd, 'reset', '--hard', 'HEAD~1');
  const behind = git(cwd, 'rev-parse', 'refs/heads/main');
  assert.notEqual(behind, git(cwd, 'rev-parse', 'refs/remotes/origin/main'));
  assert.equal(onOriginMain(cwd), true);
  assert.equal(pin.selectWorkflowVersion({ cwd }), behind);

  commit(cwd, 'local');
  assert.equal(onOriginMain(cwd), false);
  assert.throws(() => pin.selectWorkflowVersion({ cwd }), (error) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes(cwd), error.message);
    assert.match(error.message, /not on origin\/main/);
    return true;
  });
});

test('workflow pin: writes literal bytes and objects', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const replaced = spawnSync('git', ['ls-tree', '-r', '--name-only', commitId], { cwd, encoding: 'utf8', env: gitEnvironment() });
  assert.match(replaced.stdout, /replaced\.txt/, 'the replace object stands in for the commit when replace objects are honoured');
  const tree = literalTree(cwd, commitId);
  assert.deepEqual(tree.map((entry) => entry.mode).sort(), ['100644', '100644', '100644', '100644', '100755', '120000']);

  const into = join(dirname(cwd), 'snapshot');
  mkdirSync(into);
  pin.workflowSnapshot({ cwd, commit: commitId, into });

  assert.deepEqual(writtenPaths(into), tree.map((entry) => entry.path).sort());
  for (const { mode, object, path } of tree) {
    const written = join(into, path);
    const expected = blob(cwd, object);
    if (mode === '120000') {
      assert.ok(lstatSync(written).isSymbolicLink(), `${path} is a symbolic link`);
      assert.deepEqual(readlinkSync(written, { encoding: 'buffer' }), expected, path);
      continue;
    }
    assert.ok(lstatSync(written).isFile(), `${path} is a regular file`);
    const bytes = readFileSync(written);
    assert.deepEqual(bytes, expected, path);
    assert.equal(bytes.includes('REPLACEMENT'), false, path);
    if (mode === '100755') assert.notEqual(lstatSync(written).mode & 0o100, 0, `${path} keeps its execute bit`);
  }
  assert.deepEqual(readFileSync(join(into, 'crlf.txt')), Buffer.from('one\ntwo\n'));
});

// A fresh, intact snapshot of the commit in its own directory beside the clone.
let copies = 0;
const intact = (cwd, commitId) => {
  const dir = join(dirname(cwd), `snapshot-${++copies}`);
  mkdirSync(dir);
  pin.workflowSnapshot({ cwd, commit: commitId, into: dir });
  pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir });
  return dir;
};
const refuses = (cwd, commitId, dir, path) => assert.throws(() => pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir }), (error) => {
  assert.ok(error instanceof Error);
  assert.ok(error.message.includes(path), error.message);
  return true;
});
// The ID git gives these bytes as a blob, with no filter applied.
const blobId = (cwd, bytes) => run(cwd, ['hash-object', '--no-filters', '--stdin'], { encoding: 'utf8', input: bytes }).trim();

test('workflow pin: refuses a changed path set', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const paths = literalTree(cwd, commitId).map((entry) => entry.path);

  const extended = intact(cwd, commitId);
  assert.equal(paths.includes('extra.txt'), false);
  writeFileSync(join(extended, 'extra.txt'), 'extra\n');
  refuses(cwd, commitId, extended, 'extra.txt');

  const reduced = intact(cwd, commitId);
  assert.ok(paths.includes('crlf.txt'));
  rmSync(join(reduced, 'crlf.txt'));
  refuses(cwd, commitId, reduced, 'crlf.txt');
});

test('workflow pin: refuses a changed mode', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const modes = new Map(literalTree(cwd, commitId).map((entry) => [entry.path, entry.mode]));

  const cleared = intact(cwd, commitId);
  assert.equal(modes.get('run.sh'), '100755');
  chmodSync(join(cleared, 'run.sh'), 0o644);
  assert.equal(lstatSync(join(cleared, 'run.sh')).mode & 0o111, 0);
  refuses(cwd, commitId, cleared, 'run.sh');

  const set = intact(cwd, commitId);
  assert.equal(modes.get('binary.bin'), '100644');
  chmodSync(join(set, 'binary.bin'), 0o755);
  assert.notEqual(lstatSync(join(set, 'binary.bin')).mode & 0o100, 0);
  refuses(cwd, commitId, set, 'binary.bin');
});

test('workflow pin: refuses changed content', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const tree = literalTree(cwd, commitId);

  const edited = intact(cwd, commitId);
  const file = join(edited, 'crlf.txt');
  assert.equal(entryOf(tree, 'crlf.txt').mode, '100644');
  const before = lstatSync(file);
  const bytes = readFileSync(file);
  bytes[0] ^= 0x01;
  writeFileSync(file, bytes);
  const after = lstatSync(file);
  assert.equal(after.size, before.size);
  assert.equal(after.mode, before.mode);
  assert.notEqual(blobId(cwd, readFileSync(file)), entryOf(tree, 'crlf.txt').object);
  refuses(cwd, commitId, edited, 'crlf.txt');

  const repointed = intact(cwd, commitId);
  const link = join(repointed, 'link');
  assert.equal(entryOf(tree, 'link').mode, '120000');
  rmSync(link);
  symlinkSync('crlf.txt', link);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.notEqual(blobId(cwd, readlinkSync(link, { encoding: 'buffer' })), entryOf(tree, 'link').object);
  refuses(cwd, commitId, repointed, 'link');
});

test('ANTI-REGRESSION: on Windows the workflow snapshot accepts a regular file for an executable entry and still refuses changed bytes or another kind', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const verify = (dir) => pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir, platform: 'win32' });
  const refusesOnWindows = (dir, message) => assert.throws(() => verify(dir), (error) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, message);
    return true;
  });
  assert.equal(entryOf(literalTree(cwd, commitId), 'run.sh').mode, '100755');

  const plain = intact(cwd, commitId);
  chmodSync(join(plain, 'run.sh'), 0o644);
  assert.equal(lstatSync(join(plain, 'run.sh')).mode & 0o111, 0);
  verify(plain);

  const edited = intact(cwd, commitId);
  chmodSync(join(edited, 'run.sh'), 0o644);
  const bytes = readFileSync(join(edited, 'run.sh'));
  bytes[0] ^= 0x01;
  writeFileSync(join(edited, 'run.sh'), bytes);
  refusesOnWindows(edited, /run\.sh: content \w+ differs from \w+ in /);

  const linked = intact(cwd, commitId);
  rmSync(join(linked, 'run.sh'));
  symlinkSync('crlf.txt', join(linked, 'run.sh'));
  assert.ok(lstatSync(join(linked, 'run.sh')).isSymbolicLink());
  refusesOnWindows(linked, /run\.sh: mode 120000 differs from 100755/);

  const regular = intact(cwd, commitId);
  rmSync(join(regular, 'link'));
  writeFileSync(join(regular, 'link'), 'run.sh');
  assert.ok(lstatSync(join(regular, 'link')).isFile());
  refusesOnWindows(regular, /link: mode 100644 differs from 120000/);
});

// Every regular file's bytes under a snapshot directory, keyed by its relative path.
const fileBytes = (dir) => new Map(writtenPaths(dir).filter((path) => lstatSync(join(dir, path)).isFile()).map((path) => [path, readFileSync(join(dir, path))]));
// Flips one byte of a snapshot file, first adding only the owner's write bit should the store have made it read-only.
const damage = (file, at) => {
  chmodSync(file, lstatSync(file).mode | 0o200);
  const bytes = readFileSync(file);
  bytes[at] ^= 0x01;
  writeFileSync(file, bytes);
};
// Restores the owner's access to every directory, so the fixture's removal can empty a read-only store.
const writable = (dir) => {
  if (!existsSync(dir)) return;
  chmodSync(dir, lstatSync(dir).mode | 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) writable(join(dir, entry.name));
};

test('workflow pin: repairs a snapshot of the same commit', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const other = git(cwd, 'rev-parse', 'HEAD~1');
  assert.notEqual(other, commitId);
  const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const canonical = join(store, commitId);
  const damaged = (n) => join(store, `${commitId}.damaged-${n}`);
  const original = blob(cwd, entryOf(literalTree(cwd, commitId), 'crlf.txt').object);
  // Only canonical copies and kept damaged copies remain once a repair returns; a staging directory left behind fails.
  const holds = (...names) => assert.deepEqual(readdirSync(store).sort(), names.sort());
  try {
    assert.equal(existsSync(canonical), false);
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir: canonical });
    holds(commitId);

    const first = lstatSync(canonical).ino;
    damage(join(canonical, 'crlf.txt'), 0);
    const firstDamage = readFileSync(join(canonical, 'crlf.txt'));
    assert.notDeepEqual(firstDamage, original);
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    assert.equal(lstatSync(damaged(1)).ino, first, 'the damaged copy is moved, not rewritten');
    assert.deepEqual(readFileSync(join(damaged(1), 'crlf.txt')), firstDamage);
    pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir: canonical });
    assert.deepEqual(readFileSync(join(canonical, 'crlf.txt')), original);
    holds(commitId, `${commitId}.damaged-1`);

    const kept = fileBytes(damaged(1));
    const second = lstatSync(canonical).ino;
    damage(join(canonical, 'crlf.txt'), 1);
    const secondDamage = readFileSync(join(canonical, 'crlf.txt'));
    assert.notDeepEqual(secondDamage, firstDamage);
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    assert.equal(lstatSync(damaged(2)).ino, second, 'the second damaged copy takes the next unused name');
    assert.deepEqual(readFileSync(join(damaged(2), 'crlf.txt')), secondDamage);
    assert.equal(lstatSync(damaged(1)).ino, first);
    assert.deepEqual(fileBytes(damaged(1)), kept);
    pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir: canonical });
    holds(commitId, `${commitId}.damaged-1`, `${commitId}.damaged-2`);

    pin.repairWorkflowSnapshot({ cwd, commit: other });
    pin.verifyWorkflowSnapshot({ cwd, commit: other, dir: join(store, other) });
    holds(commitId, `${commitId}.damaged-1`, `${commitId}.damaged-2`, other);

    const missing = 'a'.repeat(40);
    assert.notEqual(spawnSync('git', ['cat-file', '-e', `${missing}^{commit}`], { cwd, env }).status, 0, 'the id is absent from the object store');
    const otherCopy = lstatSync(join(store, other)).ino;
    const otherBytes = fileBytes(join(store, other));
    assert.throws(() => pin.repairWorkflowSnapshot({ cwd, commit: missing }), (error) => {
      assert.ok(error instanceof Error);
      assert.ok(error.message.includes(join(store, missing)), error.message);
      assert.ok(error.message.length > join(store, missing).length, `the message names a cause: ${error.message}`);
      return true;
    });
    holds(commitId, `${commitId}.damaged-1`, `${commitId}.damaged-2`, other);
    assert.equal(lstatSync(join(store, other)).ino, otherCopy);
    assert.deepEqual(fileBytes(join(store, other)), otherBytes);
    pin.verifyWorkflowSnapshot({ cwd, commit: other, dir: join(store, other) });
  } finally {
    writable(store);
  }
});

// Replaces a loose blob's stored object with another's, so git still lists the old ID but reads the other bytes.
const substitute = (cwd, id, other) => {
  const objects = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'objects');
  const stored = (object) => join(objects, object.slice(0, 2), object.slice(2));
  chmodSync(stored(id), 0o644);
  writeFileSync(stored(id), readFileSync(stored(other)));
};

test('workflow pin: keeps the canonical copy when the staged copy fails verification', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = literalCommit(cwd);
  const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const canonical = join(store, commitId);
  try {
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    const copy = lstatSync(canonical).ino;
    const bytes = fileBytes(canonical);

    const tree = literalTree(cwd, commitId);
    const crlf = entryOf(tree, 'crlf.txt').object;
    substitute(cwd, crlf, entryOf(tree, 'run.sh').object);
    assert.notEqual(blobId(cwd, blob(cwd, crlf)), crlf, 'git now reads bytes that do not hash to the listed ID');
    assert.throws(() => pin.repairWorkflowSnapshot({ cwd, commit: commitId }), (error) => {
      assert.ok(error instanceof Error);
      assert.ok(error.message.includes(canonical), error.message);
      assert.ok(error.message.includes('crlf.txt'), error.message);
      return true;
    });
    assert.deepEqual(readdirSync(store), [commitId], 'no staging directory or damaged copy remains');
    assert.equal(lstatSync(canonical).ino, copy, 'the canonical copy is not moved');
    assert.deepEqual(fileBytes(canonical), bytes);
    pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir: canonical });
  } finally {
    writable(store);
  }
});

test('ANTI-REGRESSION: a failed snapshot install puts the moved copy back at the canonical path', { skip: OFF_LINUX }, (t) => {
  // Each row repairs a fresh fixture once, then repairs again while chosen renames, the staging cleanup, or the check that
  // the staging copy exists fail; the oracle is the store on disk.
  const attempt = (failRestore, failCleanup = false, failStagingCheck = false) => {
    const cwd = repository(t);
    const commitId = literalCommit(cwd);
    const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
    const canonical = join(store, commitId);
    const kept = `${canonical}.damaged-1`;
    try {
      pin.repairWorkflowSnapshot({ cwd, commit: commitId });
      const copy = lstatSync(canonical).ino;
      const bytes = fileBytes(canonical);

      const rename = fs.renameSync;
      const mocked = t.mock.method(fs, 'renameSync', (from, to) => {
        if (String(from).includes('.staging-') || (failRestore && String(from) === kept)) throw Object.assign(new Error(`EACCES: ${from}`), { code: 'EACCES' });
        return rename(from, to);
      });
      const remove = fs.rmSync;
      const cleanup = t.mock.method(fs, 'rmSync', (path, options) => {
        if (failCleanup && String(path).includes('.staging-')) throw Object.assign(new Error(`EBUSY: ${path}`), { code: 'EBUSY' });
        return remove(path, options);
      });
      syncBuiltinESMExports();
      // Once the install has failed, the staging copy's own metadata cannot be read.
      const stat = fs.lstatSync;
      const metadata = t.mock.method(fs, 'lstatSync', (path, options) => {
        if (failStagingCheck && mocked.mock.callCount() > 0 && /\.staging-[^/]*$/.test(String(path))) throw Object.assign(new Error(`EIO: ${path}`), { code: 'EIO' });
        return stat(path, options);
      });
      syncBuiltinESMExports();
      let message;
      try {
        pin.repairWorkflowSnapshot({ cwd, commit: commitId });
      } catch (error) {
        message = /** @type {Error} */ (error).message;
      } finally {
        mocked.mock.restore();
        cleanup.mock.restore();
        metadata.mock.restore();
        syncBuiltinESMExports();
      }
      return {
        store: readdirSync(store).map((name) => name.replace(commitId, '<commit>').replace(/\.staging-.*$/, '.staging')).sort(),
        canonicalIsTheSameCopy: existsSync(canonical) && lstatSync(canonical).ino === copy && isDeepStrictEqual(fileBytes(canonical), bytes),
        errorNamesCanonical: message?.includes(canonical),
        errorNamesInstallFailure: message?.includes('EACCES'),
        errorNamesKeptPath: message?.includes(kept),
      };
    } finally {
      writable(store);
    }
  };

  assert.deepStrictEqual({ installFails: attempt(false), installAndRestoreFail: attempt(true), installAndCleanupFail: attempt(false, true),
    installAndStagingCheckFail: attempt(false, false, true) }, {
    installFails: { store: ['<commit>'], canonicalIsTheSameCopy: true, errorNamesCanonical: true, errorNamesInstallFailure: true, errorNamesKeptPath: false },
    installAndRestoreFail: { store: ['<commit>.damaged-1'], canonicalIsTheSameCopy: false, errorNamesCanonical: true, errorNamesInstallFailure: true, errorNamesKeptPath: true },
    // A staging copy that cannot be removed stays behind, but never in place of the restored copy or the install's error.
    installAndCleanupFail: { store: ['<commit>', '<commit>.staging'], canonicalIsTheSameCopy: true, errorNamesCanonical: true, errorNamesInstallFailure: true, errorNamesKeptPath: false },
    // A staging copy whose existence cannot be checked is left alone, and the install's error is still the one thrown.
    installAndStagingCheckFail: { store: ['<commit>', '<commit>.staging'], canonicalIsTheSameCopy: true, errorNamesCanonical: true, errorNamesInstallFailure: true, errorNamesKeptPath: false },
  });
});

test('ANTI-REGRESSION: the workflow snapshot refuses a symlink that resolves outside the pin and keeps one inside it', { skip: OFF_LINUX }, (t) => {
  // Each row is its own commit of real tracked links; the oracle is where each link resolves on disk, not the module. A
  // `win32` row is verified as Windows reads a link target, where `\` also separates and a drive or UNC prefix is rooted.
  const rows = {
    absolute: { escapes: true, links: { escape: '/etc/hostname' } },
    relative: { escapes: true, links: { escape: '../outside' } },
    // sub/up is inside the pin, but `sub/up/..` resolves through it to the parent of the snapshot.
    chained: { escapes: true, links: { 'sub/up': '..', chain: 'sub/up/..' } },
    inside: { escapes: false, links: { 'sub/up': '..', inside: 'sub/file' } },
    windowsBackslashParent: { platform: 'win32', escapes: true, links: { escape: '..\\outside' } },
    windowsDrive: { platform: 'win32', escapes: true, links: { escape: 'C:\\x' } },
    windowsDriveSlash: { platform: 'win32', escapes: true, links: { escape: 'C:/x' } },
    windowsUnc: { platform: 'win32', escapes: true, links: { escape: '\\\\server\\x' } },
    windowsRooted: { platform: 'win32', escapes: true, links: { escape: '\\x' } },
    windowsInside: { platform: 'win32', escapes: false, links: { 'sub/up': '..', inside: 'sub\\file' } },
  };
  const outcome = (row, call) => {
    try {
      call();
    } catch (error) {
      assert.ok(error instanceof Error);
      return 'refused';
    }
    return row.escapes ? 'accepted' : 'kept';
  };
  const observed = {};
  for (const [name, row] of Object.entries(rows)) {
    const cwd = repository(t);
    stage(cwd, 'sub/file', '100644', 'file\n');
    for (const [path, target] of Object.entries(row.links)) stage(cwd, path, '120000', target);
    git(cwd, 'commit', '-m', name);
    const commitId = git(cwd, 'rev-parse', 'HEAD');
    const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
    const dir = join(dirname(cwd), `snapshot-${++copies}`);
    mkdirSync(dir);
    pin.workflowSnapshot({ cwd, commit: commitId, into: dir });
    try {
      // Repair reads links as this host does, so a `win32` row is judged by verification alone.
      observed[name] = row.platform
        ? { verify: outcome(row, () => pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir, platform: row.platform })) }
        : {
          verify: outcome(row, () => pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir })),
          repair: outcome(row, () => pin.repairWorkflowSnapshot({ cwd, commit: commitId })),
        };
    } finally {
      writable(store);
    }
  }
  assert.deepStrictEqual(observed, {
    absolute: { verify: 'refused', repair: 'refused' },
    relative: { verify: 'refused', repair: 'refused' },
    chained: { verify: 'refused', repair: 'refused' },
    inside: { verify: 'kept', repair: 'kept' },
    windowsBackslashParent: { verify: 'refused' },
    windowsDrive: { verify: 'refused' },
    windowsDriveSlash: { verify: 'refused' },
    windowsUnc: { verify: 'refused' },
    windowsRooted: { verify: 'refused' },
    windowsInside: { verify: 'kept' },
  });
});

test('workflow pin: refuses a path it cannot write byte-exactly',{ skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const name = Buffer.concat([Buffer.from('bad-'), Buffer.from([0xff]), Buffer.from('.txt')]);
  const id = run(cwd, ['hash-object', '-w', '--no-filters', '--stdin'], { encoding: 'utf8', input: 'bad\n' }).trim();
  run(cwd, ['update-index', '--add', '-z', '--index-info'], { input: Buffer.concat([Buffer.from(`100644 ${id}\t`), name, Buffer.from([0])]) });
  git(cwd, 'commit', '-m', 'bad name');
  const commitId = git(cwd, 'rev-parse', 'HEAD');
  assert.ok(runBytes(cwd, ['ls-tree', '-r', '-z', '--name-only', commitId]).includes(name), 'the tree holds the raw byte');
  const lossy = name.toString('utf8');
  assert.notDeepEqual(Buffer.from(lossy), name, 'a UTF-8 decode cannot keep the name');
  const namesProblem = (error) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes('bad-'), error.message);
    assert.match(error.message, /UTF-8/i);
    return true;
  };

  const into = join(dirname(cwd), 'snapshot');
  mkdirSync(into);
  assert.throws(() => pin.workflowSnapshot({ cwd, commit: commitId, into }), namesProblem);
  assert.deepEqual(readdirSync(into), [], 'nothing is written under a lossy name');

  // The lossy translation of the tree: every other path intact, the bad name decoded with its replacement character.
  const translated = join(dirname(cwd), 'translated');
  mkdirSync(translated);
  writeFileSync(join(translated, 'first'), blob(cwd, `${commitId}:first`));
  writeFileSync(join(translated, lossy), blob(cwd, id));
  assert.throws(() => pin.verifyWorkflowSnapshot({ cwd, commit: commitId, dir: translated }), namesProblem);
});

test('workflow pin: refuses an extra entry whose name only decodes like a tracked one', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const tracked = Buffer.from('bad-�.txt');
  const twin = Buffer.concat([Buffer.from('bad-'), Buffer.from([0xff]), Buffer.from('.txt')]);
  assert.equal(twin.toString('utf8'), tracked.toString('utf8'), 'both names decode to the same string');
  assert.notDeepEqual(twin, tracked);
  const id = run(cwd, ['hash-object', '-w', '--no-filters', '--stdin'], { encoding: 'utf8', input: 'bad\n' }).trim();
  run(cwd, ['update-index', '--add', '-z', '--index-info'], { input: Buffer.concat([Buffer.from(`100644 ${id}\t`), tracked, Buffer.from([0])]) });
  git(cwd, 'commit', '-m', 'replacement-character name');
  const commitId = git(cwd, 'rev-parse', 'HEAD');

  const dir = intact(cwd, commitId);
  writeFileSync(Buffer.concat([Buffer.from(`${dir}/`), twin]), 'extra\n');
  assert.ok(readdirSync(dir, { encoding: 'buffer' }).some((entry) => entry.equals(twin)), 'the invalid-byte twin sits on disk');
  refuses(cwd, commitId, dir, 'bad-');
});

// The blob read is bounded by `readBlobs(cwd, objects, maxOutput)`; a tree's blobs together exceed one read's bound.
test('workflow pin: reads more blob bytes than one read holds', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const bound = 4096;
  for (const [i, fill] of ['a', 'b', 'c'].entries()) stage(cwd, `large-${i}.bin`, '100644', Buffer.alloc(3000, fill));
  git(cwd, 'commit', '-m', 'large');
  const commitId = git(cwd, 'rev-parse', 'HEAD');
  const objects = literalTree(cwd, commitId).map((entry) => entry.object);
  const expected = new Map(objects.map((object) => [object, blob(cwd, object)]));
  for (const bytes of expected.values()) assert.ok(bytes.length < bound);
  assert.ok([...expected.values()].reduce((sum, bytes) => sum + bytes.length, 0) > bound);

  assert.deepEqual(pin.readBlobs(cwd, objects, bound), expected);
  intact(cwd, commitId);
});

const SETTINGS = '.claude/settings.json';
const PIN_MODULE = 'scripts/lib/workflow-pin.mjs';
const LANE_TEST = 'scripts/lib/delivery-lane-contract.test.mjs';

const CONTRACT_FILES = {
  [SETTINGS]: `${JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'stop' }] }] } }, null, 2)}\n`,
  [PIN_MODULE]: 'export const pin = 1;\nexport const second = 2;\n',
  [LANE_TEST]: 'export const lane = 1;\n',
};
// Commits the three Claude shared contracts at the root and returns the commit.
const contracts = (root) => {
  for (const [path, content] of Object.entries(CONTRACT_FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, 'add', ...Object.keys(CONTRACT_FILES));
  git(root, 'commit', '-m', 'contracts');
  return git(root, 'rev-parse', 'HEAD');
};

test('workflow pin: names drift', (t) => {
  const root = repository(t);
  const commitId = contracts(root);
  const drift = () => pin.workflowDrift({ cwd: root, commit: commitId, root });
  // The committed bytes as git reads them, so a clean root never depends on the module under test.
  const committed = (path) => blob(root, `${commitId}:${path}`);
  const restore = () => {
    for (const path of Object.keys(CONTRACT_FILES)) writeFileSync(join(root, path), committed(path));
  };
  const settings = () => JSON.parse(committed(SETTINGS).toString('utf8'));

  assert.deepEqual(drift(), []);

  const otherKey = settings();
  otherKey.permissions.allow.push('Bash(pwd)');
  writeFileSync(join(root, SETTINGS), JSON.stringify(otherKey));
  assert.notDeepEqual(readFileSync(join(root, SETTINGS)), committed(SETTINGS));
  assert.deepEqual(drift(), [], 'another key and the formatting are not the hooks contract');
  restore();

  const hooks = settings();
  hooks.hooks.Stop[0].hooks[0].command = 'changed';
  writeFileSync(join(root, SETTINGS), `${JSON.stringify(hooks, null, 2)}\n`);
  assert.deepEqual(drift(), [SETTINGS]);
  restore();

  for (const path of [PIN_MODULE, LANE_TEST]) {
    writeFileSync(join(root, path), Buffer.concat([committed(path), Buffer.from('// changed\n')]));
    assert.deepEqual(drift(), [path]);
    restore();
  }

  rmSync(join(root, LANE_TEST));
  assert.deepEqual(drift(), [LANE_TEST], 'a contract the root cannot read is drift');
  restore();
  assert.deepEqual(drift(), []);

  writeFileSync(join(root, SETTINGS), '{ "hooks": ');
  assert.throws(drift, (error) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes(join(root, SETTINGS)), error.message);
    return true;
  });
});

test("ANTI-REGRESSION: drift ignores CRLF line endings from Git's checkout and still names every content change", (t) => {
  const root = repository(t);
  git(root, 'config', 'core.autocrlf', 'true');
  // The repository's own settings and attributes override a developer's global file, so core.autocrlf alone decides the checkout.
  const attributes = join(root, git(root, 'rev-parse', '--git-path', 'info/attributes'));
  mkdirSync(dirname(attributes), { recursive: true });
  writeFileSync(attributes, '* !text !eol !crlf !working-tree-encoding !filter\n');
  const commitId = contracts(root);
  const drift = (commit = commitId) => pin.workflowDrift({ cwd: root, commit, root });

  for (const path of Object.keys(CONTRACT_FILES)) rmSync(join(root, path));
  git(root, 'checkout', 'HEAD', '--', ...Object.keys(CONTRACT_FILES));
  assert.equal(readFileSync(join(root, PIN_MODULE), 'latin1').split('\r\n').length - 1, 2, `${PIN_MODULE} is checked out with two CRLF pairs`);
  assert.ok(readFileSync(join(root, LANE_TEST)).includes('\r\n'), `${LANE_TEST} is checked out with CRLF`);
  for (const path of [PIN_MODULE, LANE_TEST]) {
    assert.ok(!blob(root, `${commitId}:${path}`).includes('\r'), `${path} holds no CR in its blob`);
  }
  assert.deepEqual(drift(), [], 'a CRLF checkout of the same content is no drift');

  writeFileSync(join(root, LANE_TEST), Buffer.concat([readFileSync(join(root, LANE_TEST)), Buffer.from([0])]));
  assert.deepEqual(drift(), [LANE_TEST], 'an appended zero byte is drift');
  git(root, 'checkout', 'HEAD', '--', LANE_TEST);

  const laneTest = readFileSync(join(root, LANE_TEST));
  writeFileSync(join(root, LANE_TEST), laneTest.subarray(0, -2));
  assert.deepEqual(drift(), [LANE_TEST], 'a removed final line ending is drift');
  git(root, 'checkout', 'HEAD', '--', LANE_TEST);

  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\rexport const second = 2;\r\n');
  assert.deepEqual(drift(), [PIN_MODULE], 'a lone carriage return is drift');

  writeFileSync(join(root, PIN_MODULE), 'export const \rpin = 1;\r\nexport const second = 2;\r\n');
  assert.deepEqual(drift(), [PIN_MODULE], 'a carriage return inside a line is drift');

  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\r\r\nexport const second = 2;\r\n');
  assert.deepEqual(drift(), [PIN_MODULE], 'an extra carriage return before CRLF is drift');

  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\r\nexport const second = 2;\r\n\r');
  assert.deepEqual(drift(), [PIN_MODULE], 'a trailing lone carriage return is drift');

  git(root, 'config', 'core.autocrlf', 'false');
  // The leading CRLF line is shared by every builder call, so the blob and each copy carry a CR at the same place.
  const mixedEndingContract = (firstEnding, lastEnding, byte) => Buffer.concat([Buffer.from(`export const zero = 0;\r\nexport const pin = 1;${firstEnding}export const second = 2; // `), Buffer.from([byte]), Buffer.from(lastEnding)]);
  stage(root, PIN_MODULE, '100644', mixedEndingContract('\r\n', '\n', 0xff));
  git(root, 'commit', '-m', 'crlf contract');
  const crlfCommit = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), mixedEndingContract('\n', '\r\n', 0xff));
  assert.deepEqual(drift(crlfCommit), [], 'a copy with its CRLF on a different line from the blob is no drift');
  writeFileSync(join(root, PIN_MODULE), mixedEndingContract('\n', '\r\n', 0xfe));
  assert.deepEqual(drift(crlfCommit), [PIN_MODULE], 'a changed non-UTF-8 byte is drift');

  stage(root, PIN_MODULE, '100644', Buffer.from('export const pin = 1;\r\nexport const second = 2'));
  git(root, 'commit', '-m', 'no final newline');
  const noFinalNewline = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\nexport const second = 2');
  assert.deepEqual(drift(noFinalNewline), [], 'an LF copy with no final newline is no drift');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\nexport const second = 3');
  assert.deepEqual(drift(noFinalNewline), [PIN_MODULE], 'a changed last byte is drift');

  stage(root, PIN_MODULE, '100644', Buffer.from('export const \rpin = 1;\nexport const second = 2;\n'));
  git(root, 'commit', '-m', 'lone CR in the pinned blob');
  const loneCarriageReturn = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\nexport const second = 2;\n');
  assert.deepEqual(drift(loneCarriageReturn), [PIN_MODULE], 'a lone carriage return in the pinned blob is drift');

  stage(root, PIN_MODULE, '100644', Buffer.from('export const pin = 1;\nexport const second = 2;\r'));
  git(root, 'commit', '-m', 'final lone CR in the pinned blob');
  const finalLoneCarriageReturn = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\nexport const second = 2;');
  assert.deepEqual(drift(finalLoneCarriageReturn), [PIN_MODULE], 'a final lone carriage return in the pinned blob is drift');

  stage(root, PIN_MODULE, '100644', Buffer.from('export const pin = 1;\rexport const second = 2;\n'));
  git(root, 'commit', '-m', 'lone CR line ending in the pinned blob');
  const loneCarriageReturnLineEnding = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\nexport const second = 2;\n');
  assert.deepEqual(drift(loneCarriageReturnLineEnding), [PIN_MODULE], 'a lone carriage return line ending in the pinned blob is drift');

  stage(root, PIN_MODULE, '100644', Buffer.from('export const pin = 1;\r\r\nexport const second = 2;\n'));
  git(root, 'commit', '-m', 'extra CR before CRLF in the pinned blob');
  const extraCarriageReturn = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, PIN_MODULE), 'export const pin = 1;\r\nexport const second = 2;\n');
  assert.deepEqual(drift(extraCarriageReturn), [PIN_MODULE], 'an extra carriage return before CRLF in the pinned blob is drift');
});

// new behaviour: each runtime's jobs share their own files with the root checkout. The paths are written out by hand, so a
// member dropped from or added to the module's set fails here. Drift takes each change alone; the drain takes them all in
// one commit, since it reads git several times per path. Cost: one repository, two commits and a few hundred short git reads.
test('25 Codex drift and the drain follow CODEX_SHARED_CONTRACTS and leave the Claude set unchanged', { skip: OFF_LINUX }, (t) => {
  const codex = [
    '.codex/hooks.json',
    '.codex/hooks/block-unsafe-git.mjs',
    '.codex/hooks/check-builder-handoff.mjs',
    '.codex/hooks/owner-menu.mjs',
    '.codex/hooks/record-factory-dispatch.mjs',
    '.codex/hooks/verify-green.mjs',
    '.codex/hooks/verify-green.sh',
    'scripts/lib/workflow-pin.mjs',
    'scripts/lib/process-inspection.mjs',
    'scripts/lib/posix-shell.mjs',
    'scripts/lib/delivery-lane-contract.test.mjs',
  ];
  const claude = ['.claude/settings.json', 'scripts/lib/workflow-pin.mjs', 'scripts/lib/delivery-lane-contract.test.mjs'];
  // The marker counts for the drain alone, and the guard's own module for neither.
  const marker = 'scripts/lib/workflow-capabilities.json';
  const paths = [...new Set([...codex, ...claude, marker, 'scripts/lib/unsafe-git.mjs'])];

  const root = repository(t);
  const write = (path, changed) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    if (path.endsWith('.json')) writeFileSync(join(root, path), JSON.stringify({ hooks: changed ? { Stop: [] } : {} }));
    else writeFileSync(join(root, path), changed ? 'two\n' : 'one\n');
  };
  const committed = (name, changed) => {
    for (const path of paths) write(path, changed);
    git(root, 'add', '--all');
    git(root, 'commit', '-m', name);
    return git(root, 'rev-parse', 'HEAD');
  };
  const before = committed('before', false);

  const drift = (runtime) => {
    const options = { cwd: root, commit: before, root, runtime };
    return pin.workflowDrift(options);
  };
  assert.deepEqual({ codex: drift('codex'), claude: drift('claude') }, { codex: [], claude: [] });
  const drifted = {};
  for (const path of paths) {
    write(path, true);
    drifted[path] = { codex: drift('codex'), claude: drift('claude') };
    write(path, false);
  }

  const after = committed('after', true);
  const drain = (to, runtimes) => {
    const options = { cwd: root, from: before, to, runtimes };
    return pin.contractChanges(options).sort();
  };
  const drained = { unchanged: drain(before, ['claude', 'codex']), codex: drain(after, ['codex']), claude: drain(after, ['claude']), both: drain(after, ['claude', 'codex']) };

  const named = (path, set) => (set.includes(path) ? [path] : []);
  assert.deepStrictEqual({ drifted, drained }, {
    drifted: Object.fromEntries(paths.map((path) => [path, { codex: named(path, codex), claude: named(path, claude) }])),
    drained: {
      unchanged: [],
      codex: [...codex, marker].sort(),
      claude: [...claude, marker].sort(),
      both: [...codex, '.claude/settings.json', marker].sort(),
    },
  });
});

test('workflow pin: allows drift only for the exact one-argument watcher cleanup', () => {
  assert.equal(pin.watchDriftAllowed(['962']), true);
  for (const args of [['--hold-delivery'], ['--delivery-ready'], ['--delivery-pr'], ['962', '--held-delivery'], ['962', 'extra'], []]) {
    assert.equal(pin.watchDriftAllowed(args), false, JSON.stringify(args));
  }
});

test('workflow pin: separates code and operating roots', () => {
  const root = join(tmpdir(), 'workflow-roots', 'repository');
  const commitId = '0123456789abcdef0123456789abcdef01234567';
  const code = join(root, '.git', 'fabraik-workflow', commitId);
  assert.deepEqual(pin.workflowRoots(pathToFileURL(join(code, 'scripts', 'lib', 'x.mjs')).href), { code, operating: root });
  assert.deepEqual(pin.workflowRoots(pathToFileURL(join(root, '.claude', 'hooks', 'x.mjs')).href), { code: root, operating: root });
});

const NO_PIN = 'this job has no recorded workflow version; resume it through the coordinator';
const refusesPin = (options, ...parts) => assert.throws(() => pin.verifyJobPin(options), (error) => {
  assert.ok(error instanceof Error);
  for (const part of parts) assert.ok(error.message.includes(part), error.message);
  return true;
});

test('workflow pin: refuses a non-canonical or missing pin', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = contracts(cwd);
  // The canonical path from the fixture's own common directory, never the module under test.
  const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const canonical = join(store, commitId);
  const pinned = { env: { FABRAIK_WORKFLOW_ROOT: canonical }, cwd };
  try {
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    pin.verifyJobPin({ ...pinned, drift: false });
    pin.verifyJobPin({ ...pinned, drift: true });
    refusesPin({ env: {}, cwd, drift: false }, NO_PIN);
    refusesPin({ env: { FABRAIK_WORKFLOW_ROOT: join(store, '1123456789abcdef0123456789abcdef01234567') }, cwd, drift: false }, 'cannot resolve the workflow root');

    const copy = intact(cwd, commitId);
    assert.equal(copy.startsWith(store), false);
    refusesPin({ env: { FABRAIK_WORKFLOW_ROOT: copy }, cwd, drift: false }, copy);

    damage(join(canonical, PIN_MODULE), 0);
    refusesPin({ ...pinned, drift: false });

    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    pin.verifyJobPin({ ...pinned, drift: true });
    writeFileSync(join(cwd, PIN_MODULE), Buffer.concat([blob(cwd, `${commitId}:${PIN_MODULE}`), Buffer.from('// changed\n')]));
    refusesPin({ ...pinned, drift: true }, PIN_MODULE);
    pin.verifyJobPin({ ...pinned, drift: false });
  } finally {
    writable(store);
  }
});

// new behaviour: every row names the same intact snapshot, which the Claude column proves, so a Codex refusal can only come
// from how the path is spelled or from a link standing at it or at its store folder. Cost: one repository, one snapshot and
// twelve verifications.
test('ANTI-REGRESSION: 25 a Codex pin is accepted only at its exact canonical path', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = contracts(cwd);
  const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const canonical = join(store, commitId);
  const outcome = (root, runtime) => {
    const options = { env: { FABRAIK_WORKFLOW_ROOT: root }, cwd, drift: false, runtime };
    try {
      pin.verifyJobPin(options);
      return 'accepted';
    } catch (error) {
      const { message } = /** @type {Error} */ (error);
      return message.includes(root) ? 'refused' : message;
    }
  };
  const outcomes = (root) => ({ codex: outcome(root, 'codex'), claude: outcome(root, 'claude') });
  try {
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    // The alias keeps the commit as its last component, so only the link tells it from the canonical path.
    const alias = join(dirname(cwd), 'alias', commitId);
    mkdirSync(dirname(alias));
    symlinkSync(canonical, alias);
    /** @type {Record<string, { codex: string, claude: string }>} */
    const observed = {
      canonical: outcomes(canonical),
      linkAlias: outcomes(alias),
      parentComponent: outcomes(`${store}/../fabraik-workflow/${commitId}`),
      doubledSlash: outcomes(`${store}//${commitId}`),
    };
    // The store folder moves back at once, so the cleanup finds the read-only files at their own path.
    renameSync(store, `${store}.moved`);
    symlinkSync(`${store}.moved`, store);
    observed.linkedStore = outcomes(canonical);
    rmSync(store);
    renameSync(`${store}.moved`, store);
    renameSync(canonical, `${canonical}.moved`);
    symlinkSync(`${canonical}.moved`, canonical);
    observed.linkAtCanonical = outcomes(canonical);
    assert.deepStrictEqual(observed, {
      canonical: { codex: 'accepted', claude: 'accepted' },
      linkAlias: { codex: 'refused', claude: 'accepted' },
      parentComponent: { codex: 'refused', claude: 'accepted' },
      doubledSlash: { codex: 'refused', claude: 'accepted' },
      linkedStore: { codex: 'refused', claude: 'accepted' },
      linkAtCanonical: { codex: 'refused', claude: 'accepted' },
    });
  } finally {
    writable(store);
  }
});

// Oracle: the pin selection table of card #25, one row per line, observed on pinnedCodexHook as the Bash guard calls it. A
// second intact snapshot holds other hook bytes, so code chosen from the environment shows itself.
// Cost: one repository, five snapshots and one in-process call per row, each reading Herdr's record through a stand-in, no
// network.
test("ANTI-REGRESSION: 25 a Codex hook takes its version only from Herdr's record of the job", { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const bin = join(dirname(cwd), 'bin');
  const calls = join(bin, 'hc-calls');
  const reply = join(bin, 'hc-reply');
  mkdirSync(bin);
  writeFileSync(join(bin, 'hc'), `#!/bin/sh\necho "$*" >> '${calls}'\ncat '${reply}'\n`, { mode: 0o755 });
  const GUARD = '.codex/hooks/block-unsafe-git.mjs';
  const store = pin.workflowStore(cwd);
  const version = (marker, { capabilities = ['codex-hook-dispatch'], guarded = true } = {}) => {
    if (guarded) stage(cwd, GUARD, '100644', `// ${marker}\n`);
    else git(cwd, 'update-index', '--force-remove', GUARD);
    stage(cwd, 'scripts/lib/workflow-capabilities.json', '100644', JSON.stringify({ capabilities }));
    git(cwd, 'commit', '-m', marker);
    const id = git(cwd, 'rev-parse', 'HEAD');
    pin.repairWorkflowSnapshot({ cwd, commit: id });
    return { id, path: join(store, id) };
  };
  try {
    const pinnedVersion = version('pinned');
    const second = version('second');
    const linked = version('linked');
    const incapable = version('incapable', { capabilities: [] });
    const guardless = version('guardless', { guarded: false });
    renameSync(linked.path, `${linked.path}.moved`);
    symlinkSync(`${linked.path}.moved`, linked.path);

    // The launch Herdr records for a standalone Codex job; a version 1 job's names no workflow root.
    const codexLaunch = (claim) => ['/usr/bin/env', 'PRE_APPROVED_RUN_SESSION=2026-11-04T12:00:00Z', 'PRE_APPROVED_RUN_CARD=7',
      'FABRAIK_COORDINATED_JOB=1', ...(claim ? [`FABRAIK_WORKFLOW_ROOT=${claim}`] : []),
      'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'fixture job'];
    const JOB_LABELS = { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-04T12:00:00Z' };
    const terminal = ({ argv, labels = {}, ...fields }) => ({ address: 't14g', state: 'live', cwd, argv, labels, ...fields });
    const mark = { FABRAIK_COORDINATED_JOB: '1' };
    const marked = (workflow) => ({ ...mark, FABRAIK_WORKFLOW_ROOT: workflow.path });
    const launched = (claim, labels = {}) => terminal({ argv: codexLaunch(claim), labels: { ...JOB_LABELS, ...labels } });
    const pinned = launched(pinnedVersion.path, { 'fabraik.workflow': pinnedVersion.id });
    const ordinary = terminal({ argv: ['codex', '--no-daemon'] });
    const claude = ['claude', '--permission-mode', 'auto', '--', 'fixture job'];
    const insideClaude = terminal({
      argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${pinnedVersion.path}`, ...claude],
      labels: { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.workflow': pinnedVersion.id },
      foreground: { name: 'claude', pid: 2147483647, cwd, argv: claude },
    });
    /** @type {[string, { answer: object | string | null, marks?: Record<string, string | undefined> }, string][]} */
    const rows = [
      // new behaviour: the version cannot be verified.
      ['hc fails', { answer: null, marks: marked(second) }, 'refused, Herdr asked'],
      ['hc answers malformed text', { answer: '{', marks: marked(second) }, 'refused, Herdr asked'],
      ['the terminal is not live', { answer: { ...pinned, state: 'finished' }, marks: marked(second) }, 'refused, Herdr asked'],
      ['the record is at another address', { answer: { ...pinned, address: 't8y' }, marks: marked(second) }, 'refused, Herdr asked'],
      ['the terminal is not live, with no environment root', { answer: { ...pinned, state: 'finished' }, marks: mark }, 'refused, Herdr asked'],
      ['the record is at another address, with no environment root', { answer: { ...pinned, address: 't8y' }, marks: mark }, 'refused, Herdr asked'],
      ['an unreadable launch on a labelled job', { answer: terminal({ argv: ['codex', '--no-daemon'], labels: JOB_LABELS }) }, 'refused, Herdr asked'],
      ['an unreadable launch holding the job mark and codex', { answer: terminal({ argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_JOB=1', '/opt/codex'] }) }, 'refused, Herdr asked'],
      ['a label naming another version', { answer: launched(pinnedVersion.path, { 'fabraik.workflow': second.id }), marks: marked(pinnedVersion) }, 'refused, Herdr asked'],
      ['an environment root naming another version', { answer: pinned, marks: marked(second) }, 'refused, Herdr asked'],
      ['a version 1 launch with a workflow label', { answer: launched('', { 'fabraik.workflow': pinnedVersion.id }), marks: mark }, 'refused, Herdr asked'],
      ['a version 1 launch with an environment root', { answer: launched(''), marks: marked(pinnedVersion) }, 'refused, Herdr asked'],
      ['a claim with a parent component', { answer: launched(`${dirname(pinnedVersion.path)}/../fabraik-workflow/${pinnedVersion.id}`), marks: mark }, 'refused, Herdr asked'],
      ['a relative claim', { answer: launched(relative(cwd, pinnedVersion.path)), marks: mark }, 'refused, Herdr asked'],
      ['a claim that is a symbolic link', { answer: launched(linked.path), marks: mark }, 'refused, Herdr asked'],
      ['a claim with a parent component to a version without the capability', { answer: launched(`${dirname(incapable.path)}/../fabraik-workflow/${incapable.id}`), marks: mark }, 'refused, Herdr asked'],
      // existing behaviour: the root checkout's code runs.
      ['outside Herdr', { answer: null, marks: { HC_TERMINAL_ID: undefined } }, 'root code, Herdr not asked'],
      ['an ordinary session', { answer: ordinary }, 'root code, Herdr asked'],
      ['an ordinary session while hc fails', { answer: null }, 'root code, Herdr asked'],
      ['an ordinary session whose environment names a version', { answer: ordinary, marks: marked(second) }, 'root code, Herdr asked'],
      ['a read-only seat', { answer: pinned, marks: { ...marked(pinnedVersion), FABRAIK_SEAT_ROLE: 'reviewer' } }, 'root code, Herdr not asked'],
      ['Codex inside a Claude job', { answer: insideClaude, marks: marked(pinnedVersion) }, 'root code, Herdr asked'],
      ['a version 1 job', { answer: launched(''), marks: mark }, 'root code, Herdr asked'],
      ['a version without the capability', { answer: launched(incapable.path, { 'fabraik.workflow': incapable.id }), marks: marked(incapable) }, 'root code, Herdr asked'],
      ['a version that never had the hook', { answer: launched(guardless.path, { 'fabraik.workflow': guardless.id }), marks: marked(guardless) }, 'root code, Herdr asked'],
      // positive control: the record, label and environment agree, so the pin's own hook is chosen.
      ['a pinned job', { answer: pinned, marks: marked(pinnedVersion) }, `${join(pinnedVersion.path, GUARD)}, Herdr asked`],
    ];
    const guardUrl = pathToFileURL(join(cwd, GUARD)).href;
    const outcome = ({ answer, marks = {} }) => {
      rmSync(calls, { force: true });
      rmSync(reply, { force: true });
      if (answer !== null) writeFileSync(reply, typeof answer === 'string' ? answer : JSON.stringify(answer));
      // Built from nothing, so none of the runner's own Herdr or job marks reach the call.
      const callEnv = { PATH: `${bin}${delimiter}${process.env.PATH}`, HC_TERMINAL_ID: 't14g', ...marks };
      let ran;
      try {
        ran = pin.pinnedCodexHook(guardUrl, { env: callEnv }) ?? 'root code';
      } catch (error) {
        const refusal = /** @type {Error} */ (error);
        ran = refusal.constructor === Error ? 'refused' : String(refusal);
      }
      const asked = existsSync(calls) && readFileSync(calls, 'utf8').split('\n').includes('get t14g --json');
      return `${ran}, Herdr ${asked ? 'asked' : 'not asked'}`;
    };
    assert.deepEqual(Object.fromEntries(rows.map(([name, options]) => [name, outcome(options)])),
      Object.fromEntries(rows.map(([name, , expected]) => [name, expected])));
  } finally {
    writable(store);
  }
});

// Oracle: the hook selection rule of card #606, one row per line. A direct reviewer's launch names its snapshot in
// FABRAIK_REVIEW_WORKFLOW_ROOT, which counts only beside the mark that makes the session a direct reviewer, and only for
// the two guards and the dispatch recorder. The names are spelled out here, not imported from the code under test.
// Cost: one repository, three snapshots and one intact copy outside the store, and one in-process call per row, no network.
test("ANTI-REGRESSION: 606 a direct reviewer's Codex hook takes its version only from the launch that marks it a reviewer", { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const bin = join(dirname(cwd), 'bin');
  const calls = join(bin, 'hc-calls');
  mkdirSync(bin);
  // Herdr would answer that this is an ordinary session, so a hook that asks it runs the root checkout's code.
  const ordinary = JSON.stringify({ address: 't14g', state: 'live', cwd, argv: ['codex', '--no-daemon'], labels: {} });
  writeFileSync(join(bin, 'hc'), `#!/bin/sh\necho "$*" >> '${calls}'\necho '${ordinary}'\n`, { mode: 0o755 });
  const GUARD = 'block-unsafe-git.mjs';
  // Spelled from the clone's own common directory, never the module under test.
  const store = join(cwd, '.git', 'fabraik-workflow');
  // Commits what is staged and writes its snapshot. Card #25's test keeps its own form, which varies the capabilities.
  const version = (message) => {
    git(cwd, 'commit', '-m', message);
    const id = git(cwd, 'rev-parse', 'HEAD');
    pin.repairWorkflowSnapshot({ cwd, commit: id });
    return { id, path: join(store, id) };
  };
  try {
    for (const hook of [GUARD, 'check-builder-handoff.mjs', 'record-factory-dispatch.mjs', 'owner-menu.mjs']) {
      stage(cwd, `.codex/hooks/${hook}`, '100644', `// ${hook}\n`);
    }
    stage(cwd, 'scripts/lib/workflow-capabilities.json', '100644', JSON.stringify({ capabilities: ['codex-hook-dispatch'] }));
    const valid = version('valid');
    stage(cwd, 'second.txt', '100644', 'second\n');
    const second = version('second');
    git(cwd, 'update-index', '--force-remove', `.codex/hooks/${GUARD}`);
    const guardless = version('guardless');
    // It keeps the commit as its last component, so only its place tells it from the canonical snapshot.
    const outside = join(dirname(cwd), 'elsewhere', valid.id);
    mkdirSync(outside, { recursive: true });
    pin.workflowSnapshot({ cwd, commit: valid.id, into: outside });

    // Which code the hook runs in a direct reviewer launched on `root`, and whether Herdr was asked for the terminal.
    /** @type {(root: string, options?: { hook?: string, [mark: string]: string | undefined }) => string} */
    const outcome = (root, { hook = GUARD, ...marks } = {}) => {
      rmSync(calls, { force: true });
      // Built from nothing, so none of the runner's own Herdr or job marks reach the call.
      const callEnv = { PATH: `${bin}${delimiter}${process.env.PATH}`, HC_TERMINAL_ID: 't14g', FABRAIK_SEAT_ROLE: 'reviewer',
        FABRAIK_CODEX_DIRECT_REVIEWER: '1', FABRAIK_REVIEW_WORKFLOW_ROOT: root, ...marks };
      let ran;
      try {
        ran = pin.pinnedCodexHook(pathToFileURL(join(cwd, '.codex', 'hooks', hook)).href, { env: callEnv }) ?? 'root code';
      } catch (error) {
        const refusal = /** @type {Error} */ (error);
        ran = refusal.constructor === Error ? 'refused' : String(refusal);
      }
      return `${ran}, Herdr ${existsSync(calls) ? 'asked' : 'not asked'}`;
    };
    /** @type {Record<string, string>} */
    const observed = {
      // new behaviour
      'a valid snapshot': outcome(valid.path),
      'a valid snapshot, with no seat role': outcome(valid.path, { FABRAIK_SEAT_ROLE: undefined }),
      'a valid snapshot, the handoff guard': outcome(valid.path, { hook: 'check-builder-handoff.mjs' }),
      'a valid snapshot, the dispatch recorder': outcome(valid.path, { hook: 'record-factory-dispatch.mjs' }),
      'an empty name': outcome(''),
      'a relative path': outcome(relative(cwd, valid.path)),
      'an intact snapshot outside the store': outcome(outside),
      'a snapshot without the hook': outcome(guardless.path),
      'an inherited workflow root naming a second valid snapshot': outcome(valid.path, { FABRAIK_WORKFLOW_ROOT: second.path }),
      // existing behaviour
      'no reviewer mark': outcome(valid.path, { FABRAIK_CODEX_DIRECT_REVIEWER: undefined, FABRAIK_SEAT_ROLE: undefined }),
      'the owner-menu hook': outcome(valid.path, { hook: 'owner-menu.mjs' }),
    };
    // new behaviour: the changed file is not the hook, so only a check of the whole snapshot refuses it.
    damage(join(second.path, 'second.txt'), 0);
    observed['a changed snapshot'] = outcome(second.path);
    assert.deepEqual(observed, {
      'a valid snapshot': `${store}/${valid.id}/.codex/hooks/block-unsafe-git.mjs, Herdr not asked`,
      'a valid snapshot, with no seat role': `${store}/${valid.id}/.codex/hooks/block-unsafe-git.mjs, Herdr not asked`,
      'a valid snapshot, the handoff guard': `${store}/${valid.id}/.codex/hooks/check-builder-handoff.mjs, Herdr not asked`,
      'a valid snapshot, the dispatch recorder': `${store}/${valid.id}/.codex/hooks/record-factory-dispatch.mjs, Herdr not asked`,
      'an empty name': 'refused, Herdr not asked',
      'a relative path': 'refused, Herdr not asked',
      'an intact snapshot outside the store': 'refused, Herdr not asked',
      'a snapshot without the hook': 'refused, Herdr not asked',
      'an inherited workflow root naming a second valid snapshot': 'refused, Herdr not asked',
      'no reviewer mark': 'root code, Herdr asked',
      'the owner-menu hook': 'root code, Herdr not asked',
      'a changed snapshot': 'refused, Herdr not asked',
    });
  } finally {
    writable(store);
  }
});

// Oracle: the launch record decision table of card #606, one row per line, observed on launchedWorkflow. A record with no
// readable launch words is one that cannot be read. Cost: one in-process call per row, Herdr's record answered by an
// in-memory double of spawnSync, no file, subprocess or network.
test('ANTI-REGRESSION: 606 a launch record is readable only with launch words, and names at most one workflow root', (t) => {
  const cwd = '/synthetic/job';
  let record = '';
  const herdr = t.mock.method(childProcess, 'spawnSync', (file, args) => {
    assert.deepStrictEqual([file, args], ['hc', ['get', 't14g', '--json']]);
    return { status: 0, stdout: record };
  });
  const outcome = (fields) => {
    record = JSON.stringify({ address: 't14g', state: 'live', cwd, labels: {}, ...fields });
    return pin.launchedWorkflow({ env: { HC_TERMINAL_ID: 't14g' }, cwd });
  };
  const launch = (...roots) => ({ argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_JOB=1',
    ...roots.map((root) => `FABRAIK_WORKFLOW_ROOT=${root}`), 'codex'] });
  try {
    syncBuiltinESMExports();
    assert.deepStrictEqual({
      'no launch words': outcome({}),
      // new behaviour
      'an empty list': outcome({ argv: [] }),
      'a null word': outcome({ argv: [null] }),
      'a number word': outcome({ argv: ['codex', 7] }),
      // existing behaviour
      'a hand-started launch': outcome({ argv: ['codex'] }),
      'only the job label': outcome({ argv: ['codex'], labels: { 'fabraik.role': 'job' } }),
      'one root': outcome(launch('/pins/one')),
      'two roots': outcome(launch('/pins/one', '/pins/two')),
      'an empty root': outcome(launch('')),
    }, {
      'no launch words': undefined,
      'an empty list': undefined,
      'a null word': undefined,
      'a number word': undefined,
      'a hand-started launch': { coordinated: false, root: undefined },
      'only the job label': { coordinated: true, root: undefined },
      'one root': { coordinated: true, root: '/pins/one' },
      'two roots': { coordinated: true, root: undefined },
      'an empty root': { coordinated: true, root: undefined },
    });
  } finally {
    herdr.mock.restore();
    syncBuiltinESMExports();
  }
});

test('workflow pin: verifies from a subfolder of the checkout', { skip: OFF_LINUX }, (t) => {
  const cwd = repository(t);
  const commitId = contracts(cwd);
  const sub = join(cwd, 'scripts', 'lib');
  assert.ok(lstatSync(sub).isDirectory());
  const store = join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const canonical = join(store, commitId);
  try {
    const copy = intact(cwd, commitId);
    pin.verifyWorkflowSnapshot({ cwd: sub, commit: commitId, dir: copy });
    pin.repairWorkflowSnapshot({ cwd, commit: commitId });
    pin.verifyJobPin({ env: { FABRAIK_WORKFLOW_ROOT: canonical }, cwd: sub, drift: false });

    damage(join(copy, PIN_MODULE), 0);
    refuses(sub, commitId, copy, PIN_MODULE);
    damage(join(canonical, PIN_MODULE), 0);
    refusesPin({ env: { FABRAIK_WORKFLOW_ROOT: canonical }, cwd: sub, drift: false });
  } finally {
    writable(store);
  }
});

// A Home whose fetched main is its contracts commit, listing the clone at its projects/enrolled with `marking`, card 5's
// job worktree of the clone and a pin repaired in each repository's own store.
/** @param {import('node:test').TestContext} t @param {{ coordinated?: boolean }} [marking] */
function homeJobPins(t, marking = { coordinated: true }) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-pin-home-')));
  t.after(() => {
    writable(base);
    rmSync(base, { recursive: true, force: true });
  });
  const home = join(base, 'home');
  git(base, 'init', '-b', 'main', home);
  const homeCommit = contracts(home);
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const clone = join(home, 'projects', 'enrolled');
  git(base, 'init', '-b', 'main', clone);
  commit(clone, 'clone');
  const cloneCommit = contracts(clone);
  assert.notEqual(cloneCommit, homeCommit);
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, ...marking }] }));
  // Card 5's job worktree of the clone, at the Home's worktrees/enrolled/job-5.
  const worktree = join(home, 'worktrees', 'enrolled', 'job-5');
  mkdirSync(dirname(worktree), { recursive: true });
  git(clone, 'worktree', 'add', '-b', 'job/5', worktree);
  // The canonical paths from each repository's own common directory, never the module under test.
  const homeStore = join(git(home, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow');
  const homePin = join(homeStore, homeCommit);
  const clonePin = join(git(clone, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'fabraik-workflow', cloneCommit);
  pin.repairWorkflowSnapshot({ cwd: home, commit: homeCommit });
  pin.repairWorkflowSnapshot({ cwd: clone, commit: cloneCommit });
  return { worktree, homeStore, homeCommit, homePin, cloneCommit, clonePin };
}

// new behaviour: a Home job's worktree belongs to its enrolled clone, but the Home owns the job's workflow, so its pin is
// the canonical path in the Home's store and a pin in the clone's own store is refused.
test("ANTI-REGRESSION: workflow pin: a Home job worktree verifies against the Home's store and refuses a pin in the clone's store", { skip: OFF_LINUX }, (t) => {
  const { worktree, homeStore, homeCommit, homePin, cloneCommit, clonePin } = homeJobPins(t);
  const fromHome = { env: { FABRAIK_WORKFLOW_ROOT: homePin }, cwd: worktree };
  assert.doesNotThrow(() => pin.verifyJobPin({ ...fromHome, drift: false }));
  assert.deepEqual(pin.verifyJobPin({ ...fromHome, drift: true }), { commit: homeCommit, root: homePin });
  // The refusal names the clone's pin and the canonical path it is checked against, in the Home's store.
  refusesPin({ env: { FABRAIK_WORKFLOW_ROOT: clonePin }, cwd: worktree, drift: false }, clonePin, join(homeStore, cloneCommit));
});

// existing behaviour: a worktree whose Home no longer marks its entry coordinated is the clone's own job, so the Home's pin
// is refused against the clone's store. Oracle: the card #821 plan's caller table and the clone's own common directory.
// Recurring cost: the fixture above, no network.
test("ANTI-REGRESSION: workflow pin: a refused Home job is checked against its clone's store", { skip: OFF_LINUX }, (t) => {
  const { worktree, homeCommit, homePin, clonePin } = homeJobPins(t, {});
  refusesPin({ env: { FABRAIK_WORKFLOW_ROOT: homePin }, cwd: worktree, drift: false }, homePin, join(dirname(clonePin), homeCommit));
});
