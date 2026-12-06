import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { gitEnvironment } from './factory-sync.mjs';

const NO_OWNER_CHECKS = typeof process.getuid !== 'function' && 'the archive refuses a platform without owner and mode checks';

function readRecords(path) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return database.prepare('SELECT runtime, session, send_id, body FROM records').all();
  } finally {
    database.close();
  }
}

test('local child capture follows explicit project selection across worktrees', { skip: NO_OWNER_CHECKS }, async (t) => {
  const archiveUrl = new URL('../../src/scripts/lib/child-dispatch-archive.mjs', import.meta.url).href;
  const { captureChildDispatch, deleteProject, selectProject, statusProject } = await import(archiveUrl);
  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'child-dispatch-archive-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const project = join(fixture, 'project');
  const linked = join(fixture, 'linked');
  const sibling = join(fixture, 'sibling');
  const stateRoot = join(fixture, 'local-state');
  const options = { stateRoot };
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(fixture, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1' };
  /** @param {string[]} args */
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();

  for (const cwd of [project, sibling]) {
    git(fixture, 'init', '--template=', cwd);
    const tree = git(cwd, 'write-tree');
    const commit = git(cwd, '-c', 'user.name=Archive Fixture', '-c', 'user.email=archive@example.invalid',
      'commit-tree', tree, '-m', 'Synthetic archive fixture');
    git(cwd, 'update-ref', 'HEAD', commit);
  }
  git(project, 'worktree', 'add', '--detach', linked, 'HEAD');
  const commonDir = (cwd) => realpathSync.native(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  assert.equal(commonDir(linked), commonDir(project));
  assert.notEqual(commonDir(sibling), commonDir(project));

  const occurrence = {
    runtime: 'codex',
    session: 'fixture-parent',
    sendId: 'fixture-selected-send',
    operation: 'follow',
    target: '/root/fixture_child',
    body: 'Revoir le café\r\nPuis vérifier 🪁  ',
  };
  const exactBytes = Buffer.from('5265766f6972206c6520636166c3a90d0a507569732076c3a972696669657220f09faa812020', 'hex');
  const otherOccurrence = { ...occurrence, sendId: 'fixture-sibling-send', body: 'Keep the sibling draft.' };

  assert.equal(statusProject(project, options).state, 'unselected');
  assert.equal(captureChildDispatch(linked, occurrence, options).state, 'unselected');
  assert.equal(existsSync(stateRoot), false, 'unselected access must leave the state root absent');

  assert.equal(selectProject(project, options).state, 'selected');
  assert.equal(captureChildDispatch(linked, occurrence, options).state, 'recorded');
  const status = statusProject(project, options);
  assert.equal(status.state, 'selected');
  assert.equal(status.retained, 1);
  assert.equal(status.pending, 0);
  assert.equal(statusProject(sibling, options).state, 'unselected');
  assert.equal(captureChildDispatch(sibling, otherOccurrence, options).state, 'unselected');

  const stateFiles = () => readdirSync(stateRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const projections = () => stateFiles().filter((path) => basename(path) === 'records.sqlite');
  const databases = projections();
  assert.equal(databases.length, 1, 'only the selected project has a projection');
  const rows = readRecords(databases[0]);
  assert.equal(rows.length, 1, 'only the selected send was recorded');
  const row = rows[0];
  assert.equal(row.runtime, 'codex');
  assert.equal(row.session, 'fixture-parent');
  assert.equal(row.send_id, 'fixture-selected-send');
  assert.ok(row.body instanceof Uint8Array && Buffer.from(row.body).equals(exactBytes), 'exact stored body BLOB');

  assert.equal(selectProject(sibling, options).state, 'selected');
  assert.equal(captureChildDispatch(sibling, otherOccurrence, options).state, 'recorded');
  // A write interrupted as it began leaves an empty journal, which deletion clears with its store.
  writeFileSync(databases[0] + '-journal', '', { mode: 0o600 });
  assert.equal(deleteProject(project, options).state, 'deleted');
  for (const path of stateFiles()) {
    assert.ok(!readFileSync(path).includes(exactBytes), 'deleted body bytes are absent from archive files and sidecars');
  }
  assert.equal(captureChildDispatch(linked, occurrence, options).state, 'unselected');
  assert.equal(statusProject(project, options).state, 'unselected');
  const siblingStatus = statusProject(sibling, options);
  assert.equal(siblingStatus.state, 'selected');
  assert.equal(siblingStatus.retained, 1);
  assert.deepEqual(projections().flatMap(readRecords).map((record) => record.send_id), ['fixture-sibling-send']);

  // A selection interrupted before it committed leaves an archive directory the control record never named.
  const [siblingArchive] = projections().map(dirname);
  const projectState = readdirSync(stateRoot).map((entry) => join(stateRoot, entry))
    .find((directory) => directory !== dirname(siblingArchive));
  assert.ok(projectState, 'the deleted project keeps its control record');
  const interrupted = join(projectState, 'archive');
  mkdirSync(interrupted, { mode: 0o700 });
  const stores = ['queue.sqlite', 'records.sqlite'];
  for (const filled of stores) {
    for (const store of stores) writeFileSync(join(interrupted, store), store === filled ? 'unexplained bytes' : '', { mode: 0o600 });
    assert.equal(selectProject(project, options).state, 'failed', 'a leftover store with content stays refused');
    assert.deepEqual(readdirSync(interrupted).sort(), stores, 'a refused leftover keeps every entry');
  }
  writeFileSync(join(interrupted, 'records.sqlite'), '');
  assert.equal(selectProject(project, options).state, 'selected', 'selection recovers from its own interruption');
  assert.equal(captureChildDispatch(linked, occurrence, options).state, 'recorded');

  // Another repository that later takes the selected path inherits neither the selection nor the archive.
  renameSync(project, join(fixture, 'moved'));
  git(fixture, 'init', '--template=', project);
  assert.equal(captureChildDispatch(project, otherOccurrence, options).state, 'failed');
  assert.equal(statusProject(project, options).state, 'failed');
  assert.equal(selectProject(project, options).state, 'failed');
  assert.deepEqual(projections().flatMap(readRecords).map((record) => record.send_id).sort(),
    ['fixture-selected-send', 'fixture-sibling-send'], 'the replacement repository adds nothing to the archive');
  assert.equal(deleteProject(project, options).state, 'deleted');
  assert.equal(selectProject(project, options).state, 'selected', 'the replacement is selected in its own right');
  assert.equal(captureChildDispatch(project, otherOccurrence, options).state, 'recorded');
});

test('a child dispatch record is kept however old it is', { skip: NO_OWNER_CHECKS }, async (t) => {
  const archiveUrl = new URL('../../src/scripts/lib/child-dispatch-archive.mjs', import.meta.url).href;
  const { captureChildDispatch, selectProject, statusProject } = await import(archiveUrl);
  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'child-dispatch-archive-age-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const project = join(fixture, 'project');
  const options = { stateRoot: join(fixture, 'local-state') };
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(fixture, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('git', ['init', '--quiet', '--template=', project], { cwd: fixture, env });

  const body = Buffer.from('Retain the café assignment.\r\nKeep the kite 🪁 here.  ', 'utf8');
  const send = (sendId) => ({
    runtime: 'codex', session: 'fixture-parent', sendId, operation: 'start', target: null, body: body.toString('utf8'),
  });
  const [first, second, third, fourth] = ['fixture-a-send', 'fixture-b-send', 'fixture-c-send', 'fixture-d-send'].map(send);

  assert.equal(selectProject(project, options).state, 'selected');
  assert.deepEqual(captureChildDispatch(project, first, options), { state: 'recorded', inserted: 1 });
  const files = readdirSync(options.stateRoot, { recursive: true, withFileTypes: true });
  const projections = files.filter((entry) => entry.isFile() && entry.name === 'records.sqlite');
  assert.equal(projections.length, 1);
  const path = join(projections[0].parentPath, projections[0].name);
  const queuePath = join(projections[0].parentPath, 'queue.sqlite');

  const longAgo = Date.now() - 400 * 24 * 60 * 60 * 1000;
  const age = (file, table, sendId) => {
    const database = new DatabaseSync(file);
    try {
      const aged = database.prepare(`UPDATE ${table} SET created_at = ? WHERE send_id = ?`).run(longAgo, sendId);
      assert.equal(aged.changes, 1);
    } finally {
      database.close();
    }
  };
  // A send the reporting database cannot take waits in pending storage.
  const holdOld = (occurrence) => {
    const lock = new DatabaseSync(path);
    try {
      lock.exec('BEGIN IMMEDIATE');
      assert.equal(captureChildDispatch(project, occurrence, options).state, 'pending');
    } finally {
      lock.close();
    }
    age(queuePath, 'pending', occurrence.sendId);
  };
  const readProjection = () => {
    const database = new DatabaseSync(path, { readOnly: true });
    try {
      return database.prepare('SELECT send_id, body, created_at FROM records ORDER BY send_id').all();
    } finally {
      database.close();
    }
  };

  age(path, 'records', first.sendId);
  assert.deepEqual(statusProject(project, options), { state: 'selected', retained: 1, pending: 0 }, 'status keeps an old record');
  holdOld(second);
  assert.deepEqual(statusProject(project, options), { state: 'selected', retained: 2, pending: 0 },
    'status stores an old waiting send beside the old record');
  holdOld(third);
  assert.deepEqual(captureChildDispatch(project, fourth, options), { state: 'recorded', inserted: 1 });

  const rows = readProjection();
  assert.deepEqual(rows.map((row) => row.send_id), [first, second, third, fourth].map((occurrence) => occurrence.sendId),
    'a new send keeps every old record and stores the old waiting send');
  assert.deepEqual(rows.slice(0, 3).map((row) => row.created_at), [longAgo, longAgo, longAgo], 'old records keep their dates');
  assert.ok(rows.every((row) => row.body instanceof Uint8Array && Buffer.from(row.body).equals(body)), 'exact stored body bytes');

  assert.deepEqual(captureChildDispatch(project, first, options), { state: 'recorded', inserted: 0 },
    'a send delivered again matches its old record');
  assert.deepEqual(statusProject(project, options), { state: 'selected', retained: 4, pending: 0 });
  assert.deepEqual(readProjection(), rows, 'nothing is rewritten or removed');
});

test('child archive status undoes a write that stopped midway', { skip: NO_OWNER_CHECKS }, async (t) => {
  const archiveUrl = new URL('../../src/scripts/lib/child-dispatch-archive.mjs', import.meta.url).href;
  const { captureChildDispatch, selectProject, statusProject } = await import(archiveUrl);
  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'child-dispatch-archive-crash-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const project = join(fixture, 'project');
  const options = { stateRoot: join(fixture, 'local-state') };
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(fixture, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('git', ['init', '--quiet', '--template=', project], { cwd: fixture, env });

  assert.equal(selectProject(project, options).state, 'selected');
  assert.equal(captureChildDispatch(project, {
    runtime: 'codex', session: 'fixture-parent', sendId: 'fixture-kept-send', operation: 'start', target: null,
    body: 'Keep the synthetic draft.',
  }, options).state, 'recorded');
  const archive = join(options.stateRoot, readdirSync(options.stateRoot)[0], 'archive');

  for (const [file, table] of [['records.sqlite', 'records'], ['queue.sqlite', 'pending']]) {
    const path = join(archive, file);
    const settled = statSync(path).size;
    // The writer stops after part of its transaction has reached the file, leaving the journal that undoes it.
    const writer = spawnSync(process.execPath, ['--input-type=module', '--eval', `
      import { DatabaseSync } from 'node:sqlite';
      const database = new DatabaseSync(process.argv[1]);
      database.exec('PRAGMA cache_size = 1; BEGIN IMMEDIATE');
      const add = database.prepare('INSERT INTO ${table} VALUES (?, ?, ?, ?, NULL, ?, ?, ?)');
      for (let index = 0; index < 40; index++) {
        add.run('codex', 'fixture-stopped', 'fixture-' + index, 'start', Buffer.alloc(60_000, 65), 'exact', Date.now());
      }
      process.kill(process.pid, 'SIGKILL');
    `, path]);
    assert.equal(writer.signal, 'SIGKILL', 'the fixture writer stops without committing');
    assert.ok(statSync(path).size > settled && statSync(path + '-journal').size > 0, file + ' is left partly written');

    assert.deepEqual(statusProject(project, options), { state: 'selected', retained: 1, pending: 0 },
      'status counts ' + file + ' as it stood before the stopped write');
    assert.deepEqual([statSync(path).size, existsSync(path + '-journal')], [settled, false], file + ' is put back');
  }
});

test('child archive status exposes an unresolved unsafe queued row', { skip: NO_OWNER_CHECKS }, async (t) => {
  const archiveUrl = new URL('../../src/scripts/lib/child-dispatch-archive.mjs', import.meta.url).href;
  const { captureChildDispatch, selectProject, statusProject } = await import(archiveUrl);
  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'child-dispatch-archive-conflict-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const project = join(fixture, 'project');
  const options = { stateRoot: join(fixture, 'local-state') };
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(fixture, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('git', ['init', '--quiet', '--template=', project], { cwd: fixture, env });

  const initial = {
    runtime: 'codex', session: 'fixture-parent', sendId: 'fixture-launch',
    operation: 'start', target: null, body: 'Initialize the synthetic store.',
  };
  const pending = { ...initial, sendId: 'fixture-pending', body: 'Keep the synthetic draft.' };
  assert.equal(selectProject(project, options).state, 'selected');
  assert.equal(captureChildDispatch(project, initial, options).state, 'recorded');
  const projection = readdirSync(options.stateRoot, { recursive: true, withFileTypes: true })
    .find((entry) => entry.isFile() && entry.name === 'records.sqlite');
  assert.ok(projection, 'fixture has a projection');
  const path = join(projection.parentPath, projection.name);
  const lock = new DatabaseSync(path);
  try {
    lock.exec('BEGIN IMMEDIATE');
    assert.equal(captureChildDispatch(project, pending, options).state, 'pending');
  } finally {
    lock.close();
  }

  const canary = 'DispatchArchiveConflictFixture1E49';
  const queue = new DatabaseSync(join(projection.parentPath, 'queue.sqlite'));
  try {
    const result = queue.prepare('UPDATE pending SET body = ? WHERE send_id = ?')
      .run(Buffer.from(`Review the synthetic credential: Bearer ${canary}`), pending.sendId);
    assert.equal(result.changes, 1, 'corruption fixture updated one known pending row');
  } finally {
    queue.close();
  }

  const status = statusProject(project, options);
  assert.deepEqual(status, { state: 'failed', reason: 'unavailable' }, 'status identifies the unresolved archive failure');
  assert.ok(!JSON.stringify(status).includes(canary), 'status keeps the unsafe queued content private');
  assert.deepEqual(readRecords(path).map((row) => row.send_id), [initial.sendId], 'status never projects the unsafe row');
});
